import { getPrisma } from "@/lib/prisma";
import { getMonthKey } from "@/lib/format";
import { ensureUserDefaultCategories } from "@/lib/seed-user";
import { convertCurrency, getExchangeRates } from "@/lib/currency";

export function toNumber(val: unknown): number {
  if (typeof val === "number") return Number.isFinite(val) ? val : 0;
  if (typeof val === "string") {
    const n = Number(val);
    return Number.isFinite(n) ? n : 0;
  }
  if (val && typeof val === "object" && "toNumber" in val) {
    return (val as { toNumber: () => number }).toNumber();
  }
  return Number(val) || 0;
}

export function advanceDateByFrequency(date: Date, frequency: string): Date {
  const next = new Date(date);
  if (frequency === "daily") next.setDate(next.getDate() + 1);
  else if (frequency === "weekly") next.setDate(next.getDate() + 7);
  else if (frequency === "yearly") next.setFullYear(next.getFullYear() + 1);
  else next.setMonth(next.getMonth() + 1);
  return next;
}

/**
 * Processes due recurring rules for a user idempotently (up to 12 catch-up cycles per rule).
 */
export async function processDueRecurringRules(userId: string): Promise<number> {
  const prisma = getPrisma();
  const now = new Date();
  const dueRules = await prisma.recurringRule.findMany({
    where: {
      userId,
      active: true,
      nextRunDate: { lte: now },
    },
  });

  let createdCount = 0;

  for (const rule of dueRules) {
    let cursorDate = new Date(rule.nextRunDate);
    let iterations = 0;

    while (cursorDate <= now && iterations < 12) {
      const externalId = `rec_${rule.id}_${cursorDate.toISOString().slice(0, 10)}`;
      try {
        await prisma.transaction.upsert({
          where: {
            userId_externalId: {
              userId,
              externalId,
            },
          },
          create: {
            userId,
            categoryId: rule.categoryId,
            title: rule.title,
            merchant: rule.title,
            amount: rule.amount,
            type: rule.type,
            date: new Date(cursorDate),
            paymentMethod: rule.paymentMethod,
            notes: rule.notes,
            recurringRuleId: rule.id,
            source: "recurring",
            externalId,
          },
          update: {},
        });
        createdCount += 1;
      } catch (err) {
        console.error("[Recurring] Failed creating recurring tx:", err);
      }

      const prevRun = new Date(cursorDate);
      cursorDate = advanceDateByFrequency(cursorDate, rule.frequency);
      iterations += 1;

      await prisma.recurringRule.update({
        where: { id: rule.id },
        data: {
          lastRunDate: prevRun,
          nextRunDate: cursorDate,
        },
      });
    }
  }

  return createdCount;
}

export interface BudgetAlertInfo {
  budgetId: string;
  categoryName: string;
  month: string;
  level: "80%" | "100%";
  spent: number;
  limit: number;
  percentage: number;
}

export async function evaluateBudgetAlerts(
  userId: string,
  categoryId: string | null | undefined,
  txDate: Date,
  targetCurrency: string = "INR"
): Promise<BudgetAlertInfo | null> {
  if (!categoryId) return null;
  const prisma = getPrisma();
  const month = getMonthKey(txDate);
  const budget = await prisma.budget.findUnique({
    where: {
      userId_categoryId_month: {
        userId,
        categoryId,
        month,
      },
    },
    include: { category: true },
  });

  if (!budget) return null;

  const [yearStr, monthStr] = month.split("-");
  const start = new Date(Number(yearStr), Number(monthStr) - 1, 1);
  const end = new Date(Number(yearStr), Number(monthStr), 1);

  const [txs, rates] = await Promise.all([
    prisma.transaction.findMany({
      where: {
        userId,
        categoryId,
        type: "expense",
        date: { gte: start, lt: end },
      },
      select: { amount: true, currency: true },
    }),
    getExchangeRates(),
  ]);

  const spent = txs.reduce(
    (sum, t) =>
      sum + convertCurrency(toNumber(t.amount), t.currency, targetCurrency, rates),
    0
  );
  const limit = toNumber(budget.limitAmount);
  if (limit <= 0) return null;

  const percentage = Math.round((spent / limit) * 100);

  if (percentage >= 100 && !budget.alert100Sent) {
    await prisma.budget.update({
      where: { id: budget.id },
      data: { alert100Sent: true, alert80Sent: true },
    });
    return {
      budgetId: budget.id,
      categoryName: budget.category.name,
      month,
      level: "100%",
      spent,
      limit,
      percentage,
    };
  }

  if (percentage >= 80 && !budget.alert80Sent) {
    await prisma.budget.update({
      where: { id: budget.id },
      data: { alert80Sent: true },
    });
    return {
      budgetId: budget.id,
      categoryName: budget.category.name,
      month,
      level: "80%",
      spent,
      limit,
      percentage,
    };
  }

  return null;
}

export async function getDashboardData(
  userId: string,
  month?: string,
  targetCurrency?: string
) {
  await ensureUserDefaultCategories(userId);
  await processDueRecurringRules(userId);

  const prisma = getPrisma();
  const userRow = targetCurrency
    ? null
    : await prisma.user.findUnique({
        where: { id: userId },
        select: { currency: true },
      });
  const baseCurrency = targetCurrency || userRow?.currency || "INR";
  const rates = await getExchangeRates();

  const targetMonth = month && /^\d{4}-\d{2}$/.test(month) ? month : getMonthKey();
  const [yStr, mStr] = targetMonth.split("-");
  const year = Number(yStr);
  const monthIdx = Number(mStr) - 1;
  const monthStart = new Date(year, monthIdx, 1);
  const monthEnd = new Date(year, monthIdx + 1, 1);

  // 6 months window for trends
  const sixMonthsAgo = new Date(year, monthIdx - 5, 1);

  const [allTxs, monthTxs, trendTxs, budgets, goals, recurringRules, categories] =
    await Promise.all([
      prisma.transaction.findMany({
        where: { userId },
        select: { type: true, amount: true, currency: true },
      }),
      prisma.transaction.findMany({
        where: {
          userId,
          date: { gte: monthStart, lt: monthEnd },
        },
        include: { category: true },
        orderBy: { date: "desc" },
      }),
      prisma.transaction.findMany({
        where: {
          userId,
          date: { gte: sixMonthsAgo, lt: monthEnd },
        },
        select: { type: true, amount: true, currency: true, date: true },
      }),
      prisma.budget.findMany({
        where: { userId, month: targetMonth },
        include: { category: true },
      }),
      prisma.savingsGoal.findMany({
        where: { userId },
        orderBy: { createdAt: "desc" },
        take: 4,
      }),
      prisma.recurringRule.findMany({
        where: { userId, active: true },
        include: { category: true },
        orderBy: { nextRunDate: "asc" },
        take: 5,
      }),
      prisma.category.findMany({
        where: { userId },
        orderBy: [{ type: "asc" }, { name: "asc" }],
      }),
    ]);

  let totalIncomeAll = 0;
  let totalExpenseAll = 0;
  for (const t of allTxs) {
    const amt = convertCurrency(toNumber(t.amount), t.currency, baseCurrency, rates);
    if (t.type === "income") totalIncomeAll += amt;
    else totalExpenseAll += amt;
  }

  let monthIncome = 0;
  let monthExpense = 0;
  const categoryTotals = new Map<
    string,
    { categoryId: string; name: string; color: string; amount: number }
  >();

  for (const t of monthTxs) {
    const amt = convertCurrency(toNumber(t.amount), t.currency, baseCurrency, rates);
    if (t.type === "income") {
      monthIncome += amt;
    } else {
      monthExpense += amt;
      const key = t.categoryId ?? "uncategorized";
      const prev = categoryTotals.get(key) ?? {
        categoryId: key,
        name: t.category?.name ?? "Uncategorized",
        color: t.category?.color ?? "#64748b",
        amount: 0,
      };
      prev.amount += amt;
      categoryTotals.set(key, prev);
    }
  }

  const savingsRate =
    monthIncome > 0
      ? Math.max(0, Math.round(((monthIncome - monthExpense) / monthIncome) * 100))
      : 0;

  const categoryBreakdown = Array.from(categoryTotals.values()).sort(
    (a, b) => b.amount - a.amount
  );

  // Build 6-month trend buckets
  const trendMap = new Map<
    string,
    { month: string; label: string; income: number; expense: number }
  >();
  for (let i = 5; i >= 0; i--) {
    const d = new Date(year, monthIdx - i, 1);
    const key = getMonthKey(d);
    const label = d.toLocaleDateString("en-US", { month: "short", year: "2-digit" });
    trendMap.set(key, { month: key, label, income: 0, expense: 0 });
  }
  for (const t of trendTxs) {
    const key = getMonthKey(new Date(t.date));
    const bucket = trendMap.get(key);
    if (!bucket) continue;
    const amt = convertCurrency(toNumber(t.amount), t.currency, baseCurrency, rates);
    if (t.type === "income") bucket.income += amt;
    else bucket.expense += amt;
  }

  const budgetStatuses = budgets.map((b) => {
    const spent = categoryTotals.get(b.categoryId)?.amount ?? 0;
    const limit = toNumber(b.limitAmount);
    const percentage = limit > 0 ? Math.round((spent / limit) * 100) : 0;
    return {
      id: b.id,
      categoryId: b.categoryId,
      categoryName: b.category.name,
      color: b.category.color,
      month: b.month,
      limitAmount: limit,
      spentAmount: Math.round(spent * 100) / 100,
      percentage,
      status: percentage >= 100 ? "exceeded" : percentage >= 80 ? "warning" : "ok",
    };
  });

  const recentTransactions = monthTxs.slice(0, 8).map((t) => {
    const origAmt = toNumber(t.amount);
    return {
      id: t.id,
      title: t.title,
      merchant: t.merchant,
      amount: origAmt,
      currency: t.currency,
      convertedAmount: convertCurrency(origAmt, t.currency, baseCurrency, rates),
      type: t.type,
      date: t.date.toISOString(),
      paymentMethod: t.paymentMethod,
      source: t.source,
      receiptUrl: t.receiptUrl,
      category: t.category
        ? {
            id: t.category.id,
            name: t.category.name,
            color: t.category.color,
            icon: t.category.icon,
          }
        : null,
    };
  });

  return {
    month: targetMonth,
    currency: baseCurrency,
    cards: {
      totalBalance: Math.round((totalIncomeAll - totalExpenseAll) * 100) / 100,
      monthlyIncome: Math.round(monthIncome * 100) / 100,
      monthlyExpense: Math.round(monthExpense * 100) / 100,
      savingsRate,
      monthlyNet: Math.round((monthIncome - monthExpense) * 100) / 100,
    },
    categoryBreakdown,
    monthlyTrends: Array.from(trendMap.values()),
    budgets: budgetStatuses,
    goals: goals.map((g) => ({
      id: g.id,
      title: g.title,
      targetAmount: toNumber(g.targetAmount),
      currentAmount: toNumber(g.currentAmount),
      targetDate: g.targetDate?.toISOString() ?? null,
      color: g.color,
      icon: g.icon,
      status: g.status,
    })),
    upcomingRecurring: recurringRules.map((r) => ({
      id: r.id,
      title: r.title,
      amount: toNumber(r.amount),
      type: r.type,
      frequency: r.frequency,
      isSubscription: r.isSubscription,
      nextRunDate: r.nextRunDate.toISOString(),
      categoryName: r.category?.name ?? "General",
      categoryColor: r.category?.color ?? "#6366f1",
    })),
    recentTransactions,
    categories,
  };
}
