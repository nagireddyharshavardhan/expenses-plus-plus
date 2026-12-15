import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/session";
import { getPrisma } from "@/lib/prisma";
import { updateTransactionSchema } from "@/lib/validation";
import { evaluateBudgetAlerts, toNumber } from "@/lib/finance";
import { deletePrivateFile } from "@/lib/storage";
import { Prisma } from "@/generated/prisma/client";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const { id } = await context.params;
  const prisma = getPrisma();
  const tx = await prisma.transaction.findFirst({
    where: { id, userId: user.id },
    include: { category: true },
  });

  if (!tx) {
    return NextResponse.json({ error: "Transaction not found" }, { status: 404 });
  }

  return NextResponse.json({
    transaction: {
      ...tx,
      amount: toNumber(tx.amount),
    },
  });
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const { id } = await context.params;
  const prisma = getPrisma();
  const existing = await prisma.transaction.findFirst({
    where: { id, userId: user.id },
  });
  if (!existing) {
    return NextResponse.json({ error: "Transaction not found" }, { status: 404 });
  }

  try {
    const body = await request.json();
    const parsed = updateTransactionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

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

    const updated = await prisma.transaction.update({
      where: { id: existing.id },
      data: {
        ...parsed.data,
        receiptMetadata:
          parsed.data.receiptMetadata !== undefined
            ? (parsed.data.receiptMetadata as Prisma.InputJsonValue)
            : undefined,
      },
      include: { category: true },
    });

    const budgetAlert =
      updated.type === "expense"
        ? await evaluateBudgetAlerts(
            user.id,
            updated.categoryId,
            updated.date,
            user.currency
          )
        : null;

    return NextResponse.json({
      transaction: {
        ...updated,
        amount: toNumber(updated.amount),
      },
      budgetAlert,
    });
  } catch (error) {
    console.error("[Transaction PATCH]", error);
    return NextResponse.json(
      { error: "Failed to update transaction" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const { id } = await context.params;
  const prisma = getPrisma();
  const existing = await prisma.transaction.findFirst({
    where: { id, userId: user.id },
  });
  if (!existing) {
    return NextResponse.json({ error: "Transaction not found" }, { status: 404 });
  }

  if (existing.receiptUrl) {
    await deletePrivateFile(existing.receiptUrl);
  }

  await prisma.transaction.delete({
    where: { id: existing.id },
  });

  return NextResponse.json({ success: true });
}
