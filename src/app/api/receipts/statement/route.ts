import { NextRequest, NextResponse } from "next/server";
import { generateText, Output } from "ai";
import { extractText } from "unpdf";
import { z } from "zod";
import { requireApiUser } from "@/lib/session";
import { getPrisma } from "@/lib/prisma";
import { isLikelyDuplicate, parseTransactionsCsv } from "@/lib/csv";
import { parseBankStatementText } from "@/lib/pdf-statement";
import { toNumber } from "@/lib/finance";
import { getGeminiModel } from "@/lib/ai/model";
import {
  checkRateLimit,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";

const MAX_STATEMENT_BYTES = 10 * 1024 * 1024;

const statementSchema = z.object({
  transactions: z.array(
    z.object({
      title: z.string().min(1).max(160),
      amount: z.number().positive(),
      type: z.enum(["expense", "income"]),
      date: z.string(),
      suggestedCategory: z.string().default("Other Expense"),
      paymentMethod: z.string().default("Bank Transfer"),
    })
  ),
});

export async function POST(request: NextRequest) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const rl = await checkRateLimit({
    key: `statement-scan:${user.id}`,
    limit: 10,
    windowSeconds: 60,
  });
  if (!rl.allowed) return rateLimitExceededResponse(rl, 10);

  try {
    const formData = await request.formData();
    const file = formData.get("file");

    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "Please upload a CSV or PDF bank statement." },
        { status: 400 }
      );
    }

    if (file.size === 0 || file.size > MAX_STATEMENT_BYTES) {
      return NextResponse.json(
        { error: "Statement file must be under 10 MB." },
        { status: 400 }
      );
    }

    const isCsv =
      file.type === "text/csv" ||
      file.type === "application/vnd.ms-excel" ||
      file.name.toLowerCase().endsWith(".csv");
    const isPdf =
      file.type === "application/pdf" ||
      file.name.toLowerCase().endsWith(".pdf");

    if (!isCsv && !isPdf) {
      return NextResponse.json(
        { error: "Only CSV and PDF bank statements are supported." },
        { status: 400 }
      );
    }

    const prisma = getPrisma();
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

    let extracted: Array<{
      title: string;
      amount: number;
      currency?: "INR" | "USD" | "EUR" | "GBP";
      type: "expense" | "income";
      date: string;
      suggestedCategory: string;
      paymentMethod: string;
    }> = [];

    if (isCsv) {
      const text = await file.text();
      const parsed = parseTransactionsCsv(text);
      extracted = parsed.map((r) => ({
        title: r.title,
        amount: r.amount,
        type: r.type,
        date: r.date,
        suggestedCategory:
          r.category ||
          (r.type === "income" ? "Other Income" : "Other Expense"),
        paymentMethod: r.paymentMethod || "Bank Transfer",
      }));
    } else if (isPdf) {
      const arrayBuf = await file.arrayBuffer();
      const buffer = Buffer.from(arrayBuf);
      const model = getGeminiModel();

      if (model) {
        try {
          const catNames = categories
            .map((c) => `${c.name} (${c.type})`)
            .join(", ");
          const { output } = await generateText({
            model,
            output: Output.object({ schema: statementSchema }),
            messages: [
              {
                role: "user",
                content: [
                  {
                    type: "text",
                    text: `Extract all transactions from this bank statement PDF. For each line item, return title, positive amount, type ("expense" or "income"), date (YYYY-MM-DD), paymentMethod, and suggestedCategory chosen from: ${catNames}.`,
                  },
                  {
                    type: "file",
                    data: buffer,
                    mediaType: "application/pdf",
                  },
                ],
              },
            ],
          });
          extracted = output?.transactions ?? [];
        } catch (aiErr) {
          console.warn("[Statement PDF] AI fallback to unpdf text parser:", aiErr);
        }
      }

      if (extracted.length === 0) {
        try {
          const pdfRes = await extractText(new Uint8Array(arrayBuf), {
            mergePages: true,
          });
          const rawPdfText = Array.isArray(pdfRes.text)
            ? pdfRes.text.join("\n")
            : String(pdfRes.text || "");
          extracted = parseBankStatementText(rawPdfText);
        } catch (pdfErr) {
          console.error("[Statement PDF] unpdf extraction error:", pdfErr);
        }
      }

      if (extracted.length === 0) {
        return NextResponse.json(
          {
            error:
              "Could not find tabular transactions in this PDF (it may be a scanned image-only PDF). Export as CSV or use Upload Receipt for image scans.",
          },
          { status: 422 }
        );
      }
    }

    const candidates = extracted.map((item, idx) => {
      const matchedCat =
        categories.find(
          (c) =>
            c.type === item.type &&
            c.name.toLowerCase() === item.suggestedCategory.toLowerCase()
        ) ??
        categories.find(
          (c) => c.type === item.type && c.name.toLowerCase().includes("other")
        );

      const isDuplicate = isLikelyDuplicate(
        { title: item.title, amount: item.amount, date: item.date },
        existingList
      );

      return {
        tempId: `stmt_${idx}`,
        title: item.title,
        amount: item.amount,
        currency: item.currency || user.currency,
        type: item.type,
        date: item.date,
        categoryId: matchedCat?.id ?? null,
        categoryName: matchedCat?.name ?? item.suggestedCategory,
        paymentMethod: item.paymentMethod,
        isDuplicate,
        selected: !isDuplicate,
      };
    });

    return NextResponse.json({
      filename: file.name,
      totalFound: candidates.length,
      duplicateCount: candidates.filter((c) => c.isDuplicate).length,
      candidates,
    });
  } catch (error) {
    console.error("[Statement Scan POST]", error);
    return NextResponse.json(
      { error: "Failed to parse bank statement" },
      { status: 500 }
    );
  }
}
