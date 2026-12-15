import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/session";
import { getPrisma } from "@/lib/prisma";
import { isLikelyDuplicate, parseTransactionsCsv } from "@/lib/csv";
import { ensureUserDefaultCategories } from "@/lib/seed-user";
import { toNumber } from "@/lib/finance";
import { z } from "zod";

const importBodySchema = z.object({
  csvText: z.string().max(2_000_000).optional(),
  skipDuplicates: z.boolean().default(true),
  rows: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(160),
        merchant: z.string().trim().max(120).optional().nullable(),
        amount: z.coerce.number().positive().max(100_000_000),
        currency: z.enum(["INR", "USD", "EUR", "GBP"]).optional(),
        type: z.enum(["expense", "income"]).default("expense"),
        category: z.string().trim().optional(),
        categoryId: z.string().trim().optional().nullable(),
        date: z.coerce.date(),
        paymentMethod: z.string().trim().max(40).default("Bank Transfer"),
        notes: z.string().trim().max(500).optional().nullable(),
      })
    )
    .optional(),
});

export async function POST(request: NextRequest) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  try {
    const body = await request.json();
    const parsed = importBodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid import payload", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    await ensureUserDefaultCategories(user.id);
    const prisma = getPrisma();

    const candidateRows = parsed.data.rows
      ? parsed.data.rows.map((r) => ({
          ...r,
          date: r.date.toISOString().slice(0, 10),
        }))
      : parsed.data.csvText
        ? parseTransactionsCsv(parsed.data.csvText)
        : [];

    if (candidateRows.length === 0) {
      return NextResponse.json(
        { error: "No valid transactions found to import." },
        { status: 400 }
      );
    }

    const [categories, existingTxs] = await Promise.all([
      prisma.category.findMany({ where: { userId: user.id } }),
      prisma.transaction.findMany({
        where: { userId: user.id },
        select: { id: true, title: true, amount: true, date: true },
        orderBy: { date: "desc" },
        take: 1000,
      }),
    ]);

    const existingList = existingTxs.map((t) => ({
      id: t.id,
      title: t.title,
      amount: toNumber(t.amount),
      date: t.date,
    }));

    const catMap = new Map(
      categories.map((c) => [`${c.type}:${c.name.toLowerCase()}`, c.id])
    );

    let importedCount = 0;
    let skippedDuplicates = 0;

    for (const row of candidateRows.slice(0, 500)) {
      const dup = isLikelyDuplicate(
        { title: row.title, amount: row.amount, date: row.date },
        existingList
      );
      if (dup && parsed.data.skipDuplicates) {
        skippedDuplicates += 1;
        continue;
      }

      const explicitCatId =
        "categoryId" in row && row.categoryId ? row.categoryId : null;
      const matchedCatId =
        explicitCatId ??
        (row.category
          ? catMap.get(`${row.type}:${row.category.toLowerCase()}`) ??
            categories.find((c) =>
              c.type === row.type &&
              c.name.toLowerCase().includes(row.category!.toLowerCase())
            )?.id
          : undefined) ??
        catMap.get(
          row.type === "income" ? "income:other income" : "expense:other expense"
        ) ??
        null;

      const rowCurrency =
        "currency" in row && row.currency ? row.currency : user.currency;

      const created = await prisma.transaction.create({
        data: {
          userId: user.id,
          categoryId: matchedCatId,
          title: row.title,
          merchant: "merchant" in row ? (row.merchant ?? null) : null,
          amount: row.amount,
          currency: rowCurrency,
          type: row.type,
          date: new Date(row.date),
          paymentMethod: row.paymentMethod || "Bank Transfer",
          notes: row.notes ?? null,
          source: "csv_import",
        },
      });

      existingList.push({
        id: created.id,
        title: created.title,
        amount: toNumber(created.amount),
        date: created.date,
      });
      importedCount += 1;
    }

    return NextResponse.json(
      {
        importedCount,
        skippedDuplicates,
        totalProcessed: Math.min(500, candidateRows.length),
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("[Import POST]", error);
    return NextResponse.json(
      { error: "Failed to import transactions" },
      { status: 500 }
    );
  }
}
