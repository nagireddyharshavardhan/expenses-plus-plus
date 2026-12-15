import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/session";
import { getPrisma } from "@/lib/prisma";
import { createTransactionSchema } from "@/lib/validation";
import { evaluateBudgetAlerts, toNumber } from "@/lib/finance";
import { convertCurrency, getExchangeRates } from "@/lib/currency";
import { Prisma } from "@/generated/prisma/client";

export async function GET(request: NextRequest) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  try {
    const { searchParams } = request.nextUrl;
    const search = searchParams.get("search")?.trim();
    const categoryId = searchParams.get("categoryId")?.trim();
    const type = searchParams.get("type")?.trim();
    const startDate = searchParams.get("startDate");
    const endDate = searchParams.get("endDate");
    const minAmount = searchParams.get("minAmount");
    const maxAmount = searchParams.get("maxAmount");
    const sortBy = searchParams.get("sortBy") || "date";
    const sortOrder = searchParams.get("sortOrder") === "asc" ? "asc" : "desc";
    const page = Math.max(1, Number(searchParams.get("page")) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(searchParams.get("pageSize")) || 20));

    const where: Prisma.TransactionWhereInput = {
      userId: user.id,
    };

    if (search) {
      where.OR = [
        { title: { contains: search, mode: "insensitive" } },
        { merchant: { contains: search, mode: "insensitive" } },
        { notes: { contains: search, mode: "insensitive" } },
      ];
    }

    if (categoryId && categoryId !== "all") {
      where.categoryId = categoryId;
    }

    if (type === "expense" || type === "income") {
      where.type = type;
    }

    if (startDate || endDate) {
      where.date = {};
      if (startDate) {
        const d = new Date(startDate);
        if (!Number.isNaN(d.getTime())) where.date.gte = d;
      }
      if (endDate) {
        const d = new Date(endDate);
        if (!Number.isNaN(d.getTime())) {
          d.setHours(23, 59, 59, 999);
          where.date.lte = d;
        }
      }
    }

    if (minAmount || maxAmount) {
      where.amount = {};
      if (minAmount && Number.isFinite(Number(minAmount))) {
        where.amount.gte = Number(minAmount);
      }
      if (maxAmount && Number.isFinite(Number(maxAmount))) {
        where.amount.lte = Number(maxAmount);
      }
    }

    const orderBy: Prisma.TransactionOrderByWithRelationInput =
      sortBy === "amount"
        ? { amount: sortOrder }
        : sortBy === "title"
          ? { title: sortOrder }
          : { date: sortOrder };

    const prisma = getPrisma();
    const [total, items, rates] = await Promise.all([
      prisma.transaction.count({ where }),
      prisma.transaction.findMany({
        where,
        include: { category: true },
        orderBy: [orderBy, { createdAt: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      getExchangeRates(),
    ]);

    return NextResponse.json({
      transactions: items.map((t) => {
        const amt = toNumber(t.amount);
        return {
          ...t,
          amount: amt,
          convertedAmount: convertCurrency(amt, t.currency, user.currency, rates),
        };
      }),
      pagination: {
        total,
        page,
        pageSize,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    });
  } catch (error) {
    console.error("[Transactions GET]", error);
    return NextResponse.json(
      { error: "Failed to fetch transactions" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  try {
    const body = await request.json();
    const parsed = createTransactionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const prisma = getPrisma();

    // Ensure categoryId belongs to the logged-in user
    if (parsed.data.categoryId) {
      const cat = await prisma.category.findFirst({
        where: { id: parsed.data.categoryId, userId: user.id },
      });
      if (!cat) {
        return NextResponse.json(
          { error: "Category not found" },
          { status: 404 }
        );
      }
    }

    const created = await prisma.transaction.create({
      data: {
        userId: user.id,
        title: parsed.data.title,
        merchant: parsed.data.merchant ?? null,
        amount: parsed.data.amount,
        currency: parsed.data.currency || user.currency || "INR",
        type: parsed.data.type,
        categoryId: parsed.data.categoryId ?? null,
        date: parsed.data.date,
        paymentMethod: parsed.data.paymentMethod,
        notes: parsed.data.notes ?? null,
        receiptUrl: parsed.data.receiptUrl ?? null,
        receiptMetadata: (parsed.data.receiptMetadata as Prisma.InputJsonValue) ?? undefined,
        source: parsed.data.source,
      },
      include: { category: true },
    });

    const budgetAlert =
      created.type === "expense"
        ? await evaluateBudgetAlerts(
            user.id,
            created.categoryId,
            created.date,
            user.currency
          )
        : null;

    return NextResponse.json(
      {
        transaction: {
          ...created,
          amount: toNumber(created.amount),
        },
        budgetAlert,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("[Transactions POST]", error);
    return NextResponse.json(
      { error: "Failed to create transaction" },
      { status: 500 }
    );
  }
}
