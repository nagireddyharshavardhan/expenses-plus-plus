import { generateText, Output } from "ai";
import { z } from "zod";
import { getPrisma } from "@/lib/prisma";
import { decryptSecret } from "@/lib/crypto";
import { isLikelyDuplicate } from "@/lib/csv";
import { toNumber } from "@/lib/finance";
import { getGeminiModel } from "@/lib/ai/model";
import { ensureUserDefaultCategories } from "@/lib/seed-user";
import { MockBankAdapter } from "@/lib/bank/providers/mock";
import { PlaidBankAdapter } from "@/lib/bank/providers/plaid";
import { IndiaAccountAggregatorAdapter } from "@/lib/bank/providers/india-aa";
import type {
  BankExternalTransaction,
  BankProviderAdapter,
  BankProviderId,
} from "@/lib/bank/types";

const adapters: Record<BankProviderId, BankProviderAdapter> = {
  mock: new MockBankAdapter(),
  plaid: new PlaidBankAdapter(),
  india_aa: new IndiaAccountAggregatorAdapter(),
};

export function getBankAdapter(provider: string): BankProviderAdapter {
  if (provider === "plaid") return adapters.plaid;
  if (provider === "india_aa") return adapters.india_aa;
  return adapters.mock;
}

export function getAllBankAdapters() {
  return Object.values(adapters);
}

function heuristicCategoryMatch(
  tx: BankExternalTransaction,
  categories: Array<{ id: string; name: string; type: string }>
): string | null {
  const text = `${tx.title} ${tx.merchant} ${tx.rawCategory || ""}`.toLowerCase();
  const pool = categories.filter((c) => c.type === tx.type);

  const matchBy = (keywords: string[], catContains: string) => {
    if (!keywords.some((k) => text.includes(k))) return null;
    return pool.find((c) => c.name.toLowerCase().includes(catContains))?.id ?? null;
  };

  if (tx.type === "income") {
    return (
      matchBy(["salary", "payroll"], "salary") ??
      matchBy(["dividend", "interest", "mutual"], "invest") ??
      matchBy(["freelance", "consulting"], "freelance") ??
      matchBy(["refund", "cashback"], "refund") ??
      pool.find((c) => c.name.toLowerCase().includes("other"))?.id ??
      null
    );
  }

  return (
    matchBy(["blinkit", "bigbasket", "whole foods", "grocery", "dmart"], "grocer") ??
    matchBy(["swiggy", "zomato", "coffee", "starbucks", "cafe", "dining", "lunch"], "food") ??
    matchBy(["uber", "ola", "metro", "fuel", "flight", "transport"], "transport") ??
    matchBy(["netflix", "spotify", "subscription", "prime"], "subscript") ??
    matchBy(["electric", "bescom", "water", "internet", "airtel", "bill"], "utilit") ??
    matchBy(["amazon", "flipkart", "myntra", "shopping"], "shopping") ??
    matchBy(["pharmacy", "apollo", "hospital", "clinic"], "health") ??
    pool.find((c) => c.name.toLowerCase().includes("other"))?.id ??
    null
  );
}

const aiCategorizationSchema = z.object({
  assignments: z.array(
    z.object({
      externalId: z.string(),
      categoryName: z.string(),
    })
  ),
});

async function autoCategorizeTransactions(
  txs: BankExternalTransaction[],
  categories: Array<{ id: string; name: string; type: string }>
): Promise<Map<string, string | null>> {
  const resultMap = new Map<string, string | null>();
  if (txs.length === 0) return resultMap;

  const model = getGeminiModel();
  if (model) {
    try {
      const { output } = await generateText({
        model,
        output: Output.object({ schema: aiCategorizationSchema }),
        prompt: `Categorize these bank transactions into the best matching category from: ${categories
          .map((c) => `${c.name} (${c.type})`)
          .join(", ")}.
Transactions: ${JSON.stringify(
          txs.map((t) => ({
            externalId: t.externalId,
            title: t.title,
            merchant: t.merchant,
            type: t.type,
            rawCategory: t.rawCategory,
          }))
        )}`,
      });

      if (output?.assignments) {
        for (const item of output.assignments) {
          const matched = categories.find(
            (c) => c.name.toLowerCase() === item.categoryName.toLowerCase()
          );
          if (matched) resultMap.set(item.externalId, matched.id);
        }
      }
    } catch (err) {
      console.warn("[Bank Sync] AI categorization fallback:", err);
    }
  }

  for (const tx of txs) {
    if (!resultMap.has(tx.externalId)) {
      resultMap.set(tx.externalId, heuristicCategoryMatch(tx, categories));
    }
  }

  return resultMap;
}

export async function syncBankConnection(
  connectionId: string,
  userId: string
): Promise<{
  addedCount: number;
  skippedDuplicateCount: number;
  lastSyncedAt: Date;
}> {
  const prisma = getPrisma();
  const connection = await prisma.bankConnection.findFirst({
    where: { id: connectionId, userId, status: "connected" },
    include: { accounts: true },
  });

  if (!connection) {
    throw new Error("Bank connection not found or disconnected");
  }

  await ensureUserDefaultCategories(userId);
  const adapter = getBankAdapter(connection.provider);
  const accessToken = decryptSecret(connection.encryptedAccessToken);

  try {
    const syncRes = await adapter.syncTransactions(accessToken, connection.cursor);

    // Upsert/update balances on synced accounts
    const accountIdMap = new Map(
      connection.accounts.map((a) => [a.externalAccountId, a.id])
    );

    for (const acc of syncRes.accounts) {
      const existingAcc = connection.accounts.find(
        (a) => a.externalAccountId === acc.externalAccountId
      );
      if (existingAcc) {
        await prisma.bankAccount.update({
          where: { id: existingAcc.id },
          data: { currentBalance: acc.currentBalance },
        });
      } else if (connection.accounts.length > 0) {
        accountIdMap.set(acc.externalAccountId, connection.accounts[0].id);
      }
    }

    const [categories, existingTxs] = await Promise.all([
      prisma.category.findMany({
        where: { userId },
        select: { id: true, name: true, type: true },
      }),
      prisma.transaction.findMany({
        where: { userId },
        select: { id: true, externalId: true, title: true, amount: true, date: true },
        orderBy: { date: "desc" },
        take: 1000,
      }),
    ]);

    const existingExtIds = new Set(
      existingTxs.map((t) => t.externalId).filter(Boolean) as string[]
    );
    const dupPool = existingTxs.map((t) => ({
      id: t.id,
      title: t.title,
      amount: toNumber(t.amount),
      date: t.date,
    }));

    const catAssignments = await autoCategorizeTransactions(
      syncRes.transactions,
      categories
    );

    let addedCount = 0;
    let skippedDuplicateCount = 0;

    for (const tx of syncRes.transactions) {
      if (
        existingExtIds.has(tx.externalId) ||
        isLikelyDuplicate(
          { title: tx.title, amount: tx.amount, date: tx.date },
          dupPool
        )
      ) {
        skippedDuplicateCount += 1;
        continue;
      }

      const bankAccountId =
        accountIdMap.get(tx.externalAccountId) ??
        connection.accounts[0]?.id ??
        null;
      const accountCurrency =
        connection.accounts.find((a) => a.id === bankAccountId)?.currency ??
        connection.accounts[0]?.currency ??
        "INR";

      const created = await prisma.transaction.create({
        data: {
          userId,
          categoryId: catAssignments.get(tx.externalId) ?? null,
          title: tx.title,
          merchant: tx.merchant,
          amount: tx.amount,
          currency: accountCurrency,
          type: tx.type,
          date: new Date(tx.date),
          paymentMethod: tx.paymentMethod,
          externalId: tx.externalId,
          bankAccountId,
          source: "bank_sync",
        },
      });

      existingExtIds.add(tx.externalId);
      dupPool.push({
        id: created.id,
        title: created.title,
        amount: toNumber(created.amount),
        date: created.date,
      });
      addedCount += 1;
    }

    const now = new Date();
    await prisma.$transaction([
      prisma.bankConnection.update({
        where: { id: connection.id },
        data: {
          cursor: syncRes.nextCursor || connection.cursor,
          lastSyncedAt: now,
          status: "connected",
        },
      }),
      prisma.bankSyncLog.create({
        data: {
          connectionId: connection.id,
          userId,
          status: "success",
          addedCount,
          skippedDuplicateCount,
        },
      }),
    ]);

    return { addedCount, skippedDuplicateCount, lastSyncedAt: now };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Sync failed";
    await prisma.bankSyncLog.create({
      data: {
        connectionId: connection.id,
        userId,
        status: "error",
        errorMessage: message.slice(0, 400),
      },
    });
    throw err;
  }
}
