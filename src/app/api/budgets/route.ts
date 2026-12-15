import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/session";
import { getPrisma } from "@/lib/prisma";
import { upsertBudgetSchema } from "@/lib/validation";
import { getMonthKey } from "@/lib/format";
import { toNumber } from "@/lib/finance";
import { convertCurrency, getExchangeRates } from "@/lib/currency";

export async function GET(request: NextRequest) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const month =
    request.nextUrl.searchParams.get("month") || getMonthKey(new Date());
  if (!/^\d{4}-\d{2}$/.test(month)) {
    return NextResponse.json(
      { error: "Invalid month format (expected YYYY-MM)" },
      { status: 400 }
    );
  }

  const [yStr, mStr] = month.split("-");
  const start = new Date(Number(yStr), Number(mStr) - 1, 1);
  const end = new Date(Number(yStr), Number(mStr), 1);

  const prisma = getPrisma();
  const [budgets, txs, rates] = await Promise.all([
    prisma.budget.findMany({
      where: { userId: user.id, month },
      include: { category: true },
      orderBy: { createdAt: "asc" },
    }),
    prisma.transaction.findMany({
      where: {
        userId: user.id,
        type: "expense",
        date: { gte: start, lt: end },
      },
      select: { categoryId: true, amount: true, currency: true },
    }),
    getExchangeRates(),
  ]);

  const spentByCategory = new Map<string, number>();
  for (const t of txs) {
    if (!t.categoryId) continue;
    const converted = convertCurrency(
      toNumber(t.amount),
      t.currency,
      user.currency,
      rates
    );
    spentByCategory.set(
      t.categoryId,
      (spentByCategory.get(t.categoryId) ?? 0) + converted
    );
  }

  const items = budgets.map((b) => {
    const limitAmount = toNumber(b.limitAmount);
    const spentAmount = spentByCategory.get(b.categoryId) ?? 0;
    const percentage =
      limitAmount > 0 ? Math.round((spentAmount / limitAmount) * 100) : 0;
    return {
      id: b.id,
      categoryId: b.categoryId,
      month: b.month,
      limitAmount,
      spentAmount,
      percentage,
      status: percentage >= 100 ? "exceeded" : percentage >= 80 ? "warning" : "ok",
      category: b.category,
    };
  });

  return NextResponse.json({ month, budgets: items });
}

export async function POST(request: NextRequest) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  try {
    const body = await request.json();
    const parsed = upsertBudgetSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const prisma = getPrisma();
    const cat = await prisma.category.findFirst({
      where: { id: parsed.data.categoryId, userId: user.id },
    });
    if (!cat) {
      return NextResponse.json({ error: "Category not found" }, { status: 404 });
    }

    const month = parsed.data.month || getMonthKey(new Date());
    const budget = await prisma.budget.upsert({
      where: {
        userId_categoryId_month: {
          userId: user.id,
          categoryId: parsed.data.categoryId,
          month,
        },
      },
      create: {
        userId: user.id,
        categoryId: parsed.data.categoryId,
        month,
        limitAmount: parsed.data.limitAmount,
      },
      update: {
        limitAmount: parsed.data.limitAmount,
        alert80Sent: false,
        alert100Sent: false,
      },
      include: { category: true },
    });

    return NextResponse.json(
      {
        budget: {
          ...budget,
          limitAmount: toNumber(budget.limitAmount),
        },
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("[Budgets POST]", error);
    return NextResponse.json(
      { error: "Failed to save budget" },
      { status: 500 }
    );
  }
}
