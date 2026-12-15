import { getPrisma } from "@/lib/prisma";
import { getMonthKey, formatCurrency } from "@/lib/format";
import { toNumber } from "@/lib/finance";
import { convertCurrency, getExchangeRates } from "@/lib/currency";

export interface SanitizedFinancialContext {
  currency: string;
  currentMonth: string;
  previousMonth: string;
  currentMonthIncome: number;
  currentMonthExpense: number;
  previousMonthIncome: number;
  previousMonthExpense: number;
  savingsRatePercent: number;
  topCategories: Array<{
    name: string;
    currentAmount: number;
    previousAmount: number;
    changePercent: number | null;
  }>;
  budgets: Array<{
    category: string;
    spent: number;
    limit: number;
    percentage: number;
  }>;
  goals: Array<{
    title: string;
    currentAmount: number;
    targetAmount: number;
    remaining: number;
    targetDate: string | null;
    suggestedMonthlySaving: number | null;
  }>;
  recurringSubscriptions: Array<{
    title: string;
    amount: number;
    frequency: string;
    isSubscription: boolean;
  }>;
  monthlySubscriptionCost: number;
  recentTransactions: Array<{
    date: string;
    title: string;
    category: string;
    type: string;
    amount: number;
  }>;
  availableCategories: Array<{ id: string; name: string; type: string }>;
}

/**
 * Builds a sanitized, user-scoped financial snapshot for the AI assistant.
 * Contains zero secrets, zero other-user data, and zero PII (no emails/IDs/tokens).
 */
export async function buildSanitizedFinancialContext(
  userId: string,
  currency: string = "INR"
): Promise<SanitizedFinancialContext> {
  const prisma = getPrisma();
  const now = new Date();
  const curMonth = getMonthKey(now);
  const prevDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const prevMonth = getMonthKey(prevDate);

  const curStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const curEnd = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const prevStart = new Date(prevDate.getFullYear(), prevDate.getMonth(), 1);

  const [txs, budgets, goals, categories, recurringRules, rates] = await Promise.all([
    prisma.transaction.findMany({
      where: {
        userId,
        date: { gte: prevStart, lt: curEnd },
      },
      include: { category: { select: { name: true } } },
      orderBy: { date: "desc" },
    }),
    prisma.budget.findMany({
      where: { userId, month: curMonth },
      include: { category: { select: { name: true } } },
    }),
    prisma.savingsGoal.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
    }),
    prisma.category.findMany({
      where: { userId },
      select: { id: true, name: true, type: true },
    }),
    prisma.recurringRule.findMany({
      where: { userId, active: true, type: "expense" },
      select: { title: true, amount: true, frequency: true, isSubscription: true },
    }),
    getExchangeRates(),
  ]);

  let currentMonthIncome = 0;
  let currentMonthExpense = 0;
  let previousMonthIncome = 0;
  let previousMonthExpense = 0;

  const curCatMap = new Map<string, number>();
  const prevCatMap = new Map<string, number>();

  for (const t of txs) {
    const amt = convertCurrency(toNumber(t.amount), t.currency, currency, rates);
    const catName = t.category?.name ?? "Uncategorized";
    const isCur = t.date >= curStart;

    if (t.type === "income") {
      if (isCur) currentMonthIncome += amt;
      else previousMonthIncome += amt;
    } else {
      if (isCur) {
        currentMonthExpense += amt;
        curCatMap.set(catName, (curCatMap.get(catName) ?? 0) + amt);
      } else {
        previousMonthExpense += amt;
        prevCatMap.set(catName, (prevCatMap.get(catName) ?? 0) + amt);
      }
    }
  }

  const allCatNames = new Set([...curCatMap.keys(), ...prevCatMap.keys()]);
  const topCategories = Array.from(allCatNames)
    .map((name) => {
      const cur = curCatMap.get(name) ?? 0;
      const prev = prevCatMap.get(name) ?? 0;
      const changePercent =
        prev > 0 ? Math.round(((cur - prev) / prev) * 100) : null;
      return {
        name,
        currentAmount: cur,
        previousAmount: prev,
        changePercent,
      };
    })
    .sort((a, b) => b.currentAmount - a.currentAmount)
    .slice(0, 8);

  const budgetList = budgets.map((b) => {
    const spent = curCatMap.get(b.category.name) ?? 0;
    const limit = toNumber(b.limitAmount);
    return {
      category: b.category.name,
      spent,
      limit,
      percentage: limit > 0 ? Math.round((spent / limit) * 100) : 0,
    };
  });

  const goalList = goals.map((g) => {
    const target = toNumber(g.targetAmount);
    const current = toNumber(g.currentAmount);
    const remaining = Math.max(0, target - current);
    let suggestedMonthlySaving: number | null = null;
    if (g.targetDate && remaining > 0) {
      const monthsLeft = Math.max(
        1,
        (g.targetDate.getFullYear() - now.getFullYear()) * 12 +
          (g.targetDate.getMonth() - now.getMonth()) +
          (g.targetDate.getDate() > now.getDate() ? 1 : 0)
      );
      suggestedMonthlySaving = Math.ceil(remaining / monthsLeft);
    }
    return {
      title: g.title,
      currentAmount: current,
      targetAmount: target,
      remaining,
      targetDate: g.targetDate ? g.targetDate.toISOString().slice(0, 10) : null,
      suggestedMonthlySaving,
    };
  });

  const recurringSubscriptions = recurringRules.map((r) => ({
    title: r.title,
    amount: toNumber(r.amount),
    frequency: r.frequency,
    isSubscription: r.isSubscription,
  }));

  const monthlySubscriptionCost = recurringSubscriptions.reduce((sum, r) => {
    if (r.frequency === "daily") return sum + r.amount * 30;
    if (r.frequency === "weekly") return sum + r.amount * 4.33;
    if (r.frequency === "yearly") return sum + r.amount / 12;
    return sum + r.amount;
  }, 0);

  const savingsRatePercent =
    currentMonthIncome > 0
      ? Math.max(
          0,
          Math.round(
            ((currentMonthIncome - currentMonthExpense) / currentMonthIncome) *
              100
          )
        )
      : 0;

  return {
    currency,
    currentMonth: curMonth,
    previousMonth: prevMonth,
    currentMonthIncome,
    currentMonthExpense,
    previousMonthIncome,
    previousMonthExpense,
    savingsRatePercent,
    topCategories,
    budgets: budgetList,
    goals: goalList,
    recurringSubscriptions,
    monthlySubscriptionCost: Math.round(monthlySubscriptionCost),
    recentTransactions: txs.slice(0, 25).map((t) => ({
      date: t.date.toISOString().slice(0, 10),
      title: t.title.slice(0, 80),
      category: t.category?.name ?? "Uncategorized",
      type: t.type,
      amount: convertCurrency(toNumber(t.amount), t.currency, currency, rates),
    })),
    availableCategories: categories,
  };
}

/**
 * Generates deterministic, data-grounded financial assistant replies when live LLM
 * credentials/credits aren't available.
 */
export function buildFallbackAssistantReply(
  prompt: string,
  ctx: SanitizedFinancialContext
): {
  text: string;
  proposedTransaction?: {
    title: string;
    amount: number;
    type: "expense" | "income";
    categoryName: string;
    categoryId: string | null;
    date: string;
    paymentMethod: string;
  };
} {
  const lower = prompt.toLowerCase();
  const fmt = (n: number) => formatCurrency(n, ctx.currency);

  const spentMatch = lower.match(
    /(?:spent|paid|bought|expense|cost)\s*(?:rs\.?|inr|₹|\$|€|£)?\s*(\d+(?:\.\d{1,2})?)\s*(?:on|for|at)?\s*(.+)?/i
  );
  const earnedMatch = lower.match(
    /(?:earned|received|got|income)\s*(?:rs\.?|inr|₹|\$|€|£)?\s*(\d+(?:\.\d{1,2})?)\s*(?:from|for|as)?\s*(.+)?/i
  );

  if (spentMatch || earnedMatch) {
    const isIncome = Boolean(earnedMatch && !spentMatch);
    const match = (isIncome ? earnedMatch : spentMatch)!;
    const amount = Number(match[1]);
    const rawDesc = (match[2] || (isIncome ? "Income" : "Expense"))
      .replace(/\b(today|yesterday|now)\b/gi, "")
      .trim();
    const title = rawDesc
      ? rawDesc.charAt(0).toUpperCase() + rawDesc.slice(1)
      : isIncome
        ? "Income Entry"
        : "Quick Expense";

    const dateObj = new Date();
    if (lower.includes("yesterday")) {
      dateObj.setDate(dateObj.getDate() - 1);
    }

    const guessedCat =
      ctx.availableCategories.find((c) => {
        if (c.type !== (isIncome ? "income" : "expense")) return false;
        const n = c.name.toLowerCase();
        if (lower.includes("lunch") || lower.includes("dinner") || lower.includes("coffee") || lower.includes("food"))
          return n.includes("food");
        if (lower.includes("uber") || lower.includes("ola") || lower.includes("cab") || lower.includes("bus") || lower.includes("metro"))
          return n.includes("transport");
        if (lower.includes("grocer") || lower.includes("milk") || lower.includes("veg"))
          return n.includes("grocer");
        if (lower.includes("salary")) return n.includes("salary");
        return false;
      }) ??
      ctx.availableCategories.find(
        (c) =>
          c.type === (isIncome ? "income" : "expense") &&
          c.name.toLowerCase().includes("other")
      );

    return {
      text: `I prepared ${isIncome ? "an income" : "an expense"} entry for **${title}** (${fmt(amount)}) under **${guessedCat?.name ?? "Uncategorized"}** on ${dateObj.toISOString().slice(0, 10)}. Click **Confirm & Save** below to record it.\n\n*Informational only — not professional financial advice.*`,
      proposedTransaction: {
        title,
        amount,
        type: isIncome ? "income" : "expense",
        categoryName: guessedCat?.name ?? "Uncategorized",
        categoryId: guessedCat?.id ?? null,
        date: dateObj.toISOString().slice(0, 10),
        paymentMethod: "UPI",
      },
    };
  }

  if (lower.includes("subscription") || lower.includes("recurring") || lower.includes("audit")) {
    if (ctx.recurringSubscriptions.length === 0) {
      return {
        text: `You have no active recurring bills or subscriptions tracked yet. Add your monthly subscriptions (Netflix, broadband, rent) on the **Recurring** page to monitor fixed commitments.\n\n*Informational only — not professional financial advice.*`,
      };
    }
    const list = ctx.recurringSubscriptions
      .map((r) => `- **${r.title}**: ${fmt(r.amount)} (${r.frequency})`)
      .join("\n");
    return {
      text: `Here is your active recurring & subscription audit (~**${fmt(ctx.monthlySubscriptionCost)}/month** or **${fmt(ctx.monthlySubscriptionCost * 12)}/year**):\n${list}\n\nReviewing unused plans could immediately boost your monthly savings.\n\n*Informational only — not professional financial advice.*`,
    };
  }

  if (ctx.recentTransactions.length === 0) {
    return {
      text: `You don't have any transactions recorded yet for ${ctx.currentMonth}. Add your first transaction, scan a receipt, or connect a sandbox bank account to unlock personalized spending insights!\n\n*Informational only — not professional financial advice.*`,
    };
  }

  if (lower.includes("goal") || lower.includes("reach")) {
    if (ctx.goals.length === 0) {
      return {
        text: `You currently have no active savings goals. Based on your ${fmt(ctx.currentMonthIncome)} income and ${fmt(ctx.currentMonthExpense)} spending this month, you have ${fmt(Math.max(0, ctx.currentMonthIncome - ctx.currentMonthExpense))} in monthly surplus you could allocate to a goal.\n\n*Informational only — not professional financial advice.*`,
      };
    }
    const lines = ctx.goals.map((g) => {
      const pace = g.suggestedMonthlySaving
        ? ` — save **${fmt(g.suggestedMonthlySaving)}/month** to reach it by ${g.targetDate}`
        : "";
      return `- **${g.title}**: ${fmt(g.currentAmount)} / ${fmt(g.targetAmount)} (${fmt(g.remaining)} remaining)${pace}`;
    });
    return {
      text: `Here is your savings goal breakdown:\n${lines.join("\n")}\n\nYour current savings rate is **${ctx.savingsRatePercent}%** this month.\n\n*Informational only — not professional financial advice.*`,
    };
  }

  if (lower.includes("overspend") || lower.includes("spike") || lower.includes("unusual") || lower.includes("save")) {
    const overBudgets = ctx.budgets.filter((b) => b.percentage >= 80);
    const spikes = ctx.topCategories.filter(
      (c) => c.changePercent !== null && c.changePercent > 15
    );
    const tips: string[] = [];
    if (overBudgets.length > 0) {
      tips.push(
        `**Budget Warnings**: ${overBudgets
          .map((b) => `${b.category} (${b.percentage}% of ${fmt(b.limit)})`)
          .join(", ")}`
      );
    }
    if (spikes.length > 0) {
      tips.push(
        `**Category Spikes vs ${ctx.previousMonth}**: ${spikes
          .map((s) => `${s.name} (+${s.changePercent}%)`)
          .join(", ")}`
      );
    }
    const topDiscretionary = ctx.topCategories[0];
    if (topDiscretionary) {
      const potentialSave = Math.round(topDiscretionary.currentAmount * 0.15);
      tips.push(
        `**15% Trim Opportunity**: Cutting **${topDiscretionary.name}** by 15% saves **${fmt(potentialSave)}/month** (${fmt(potentialSave * 12)}/year).`
      );
    }
    if (ctx.monthlySubscriptionCost > 0) {
      tips.push(
        `**Fixed Recurring Load**: ${fmt(ctx.monthlySubscriptionCost)}/month across ${ctx.recurringSubscriptions.length} active schedules.`
      );
    }

    return {
      text: `Here is your personalized savings & overspending breakdown for **${ctx.currentMonth}**:\n- ${tips.join("\n- ")}\n\n*Informational only — not professional financial advice.*`,
    };
  }

  const diff = ctx.currentMonthExpense - ctx.previousMonthExpense;
  const diffStr =
    diff >= 0
      ? `${fmt(diff)} more than`
      : `${fmt(Math.abs(diff))} less than`;
  const topCatText = ctx.topCategories
    .slice(0, 3)
    .map((c) => `**${c.name}** (${fmt(c.currentAmount)})`)
    .join(", ");
  const alertBudgets = ctx.budgets.filter((b) => b.percentage >= 80);
  const budgetNote =
    alertBudgets.length > 0
      ? `\n\nBudget alerts: ${alertBudgets
          .map((b) => `${b.category} is at ${b.percentage}% (${fmt(b.spent)}/${fmt(b.limit)})`)
          .join("; ")}.`
      : "";

  return {
    text: `In **${ctx.currentMonth}**, you spent **${fmt(ctx.currentMonthExpense)}** (${diffStr} ${ctx.previousMonth}'s ${fmt(ctx.previousMonthExpense)}) against **${fmt(ctx.currentMonthIncome)}** in income (${ctx.savingsRatePercent}% savings rate).\n\nTop spending categories: ${topCatText || "None yet"}.${budgetNote}\n\n*Informational only — not professional financial advice.*`,
  };
}
