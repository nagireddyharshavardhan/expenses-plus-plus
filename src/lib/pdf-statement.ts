import { normalizeStatementDate } from "@/lib/csv";
import { inferCategoryFromReceiptText } from "@/lib/receipt-ocr";

export interface ParsedStatementTx {
  title: string;
  amount: number;
  currency: "INR" | "USD" | "EUR" | "GBP";
  type: "expense" | "income";
  date: string;
  suggestedCategory: string;
  paymentMethod: string;
}

const DATE_PREFIX_RE =
  /^(\d{1,2}[-/]\d{1,2}(?:[-/]\d{2,4})?|\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/\s](?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*[-/\s]\d{2,4})\s+(.+)$/i;

function detectStatementCurrency(rawText: string): "INR" | "USD" | "EUR" | "GBP" {
  if (/₹|\bINR\b|\bRs\.?\b/i.test(rawText)) return "INR";
  if (/€|\bEUR\b/i.test(rawText)) return "EUR";
  if (/£|\bGBP\b/i.test(rawText)) return "GBP";
  if (/\$|\bUSD\b|\bUSA\b|\bWICHITA\b|\bCHECK\s+\d+/i.test(rawText)) return "USD";
  return "INR";
}

function normalizeShortOrFullDate(rawDate: string, fallbackYear: number): string {
  const shortMd = rawDate.trim().match(/^(\d{1,2})\/(\d{1,2})$/);
  if (shortMd) {
    const mm = Number(shortMd[1]);
    const dd = Number(shortMd[2]);
    if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) {
      return `${fallbackYear}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
    }
  }
  return normalizeStatementDate(rawDate);
}

/**
 * Extracts transaction lines from raw text extracted out of PDF bank statements
 * (supports HDFC, ICICI, SBI, Axis, US Checking/Chase MM/DD statements, and generic tabular PDFs).
 */
export function parseBankStatementText(rawText: string): ParsedStatementTx[] {
  const currency = detectStatementCurrency(rawText);
  const yearMatch = rawText.match(/\b(20\d{2})\b/);
  const fallbackYear = yearMatch ? Number(yearMatch[1]) : new Date().getFullYear();

  const lines = rawText
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);

  const results: ParsedStatementTx[] = [];
  const seenKeys = new Set<string>();

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (
      /^(opening|closing|beginning|ending)\s*balance|statement\s*(summary|of)|page\s*\d+|date\s+description/i.test(
        line
      )
    ) {
      continue;
    }

    const dateMatch = line.match(DATE_PREFIX_RE);
    if (!dateMatch) continue;

    const rawDate = dateMatch[1];
    let rest = dateMatch[2];

    // If amounts appear on the continuation line right below, join them
    if (
      !/\d*(?:\.\d{1,2})/.test(rest) &&
      lines[i + 1] &&
      !DATE_PREFIX_RE.test(lines[i + 1])
    ) {
      rest = `${rest} ${lines[i + 1]}`;
      i++;
    }

    // Extract trailing amounts (supports leading-dot like .26, comma-separated, and DR/CR)
    const amountMatches = [
      ...rest.matchAll(
        /([+-]?[₹$€£]?\s*\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|[+-]?[₹$€£]?\s*(?:\d+(?:\.\d{1,2})?|\.\d{1,2}))(\s*(?:DR|CR))?/gi
      ),
    ];

    if (amountMatches.length === 0) continue;

    // Pick transaction amount: if 2+ numbers at the end and the last is running balance (not DR/CR), pick second-to-last
    const lastTwo = amountMatches.slice(-2);
    const chosen =
      lastTwo.length === 2 && !/dr|cr/i.test(lastTwo[1][2] || "")
        ? lastTwo[0]
        : lastTwo[lastTwo.length - 1];

    const rawAmtStr = chosen[1].replace(/[^0-9.-]/g, "");
    const amt = Math.abs(Number(rawAmtStr));
    if (!Number.isFinite(amt) || amt <= 0 || amt > 50_000_000) continue;

    const drcr = (chosen[2] || "").trim().toUpperCase();
    const isNegative = chosen[1].trim().startsWith("-");

    let type: "expense" | "income" = "expense";
    if (
      drcr === "CR" ||
      (!isNegative &&
        /\b(salary|payroll|preauthorized\s*credit|interest\s*credit|credit|deposit|refund|cashback|dividend|neft\s*cr|imps\s*cr)\b/i.test(
          rest
        ))
    ) {
      type = "income";
    }
    if (drcr === "DR" || isNegative) {
      type = "expense";
    }

    const descEndIdx = chosen.index ?? rest.length;
    const rawDesc = rest
      .slice(0, descEndIdx)
      .replace(/\b(DR|CR)\b/gi, "")
      .replace(/[₹$€£]/g, "")
      .trim();

    const title = (rawDesc || "Bank Statement Entry").slice(0, 160);
    const isoDate = normalizeShortOrFullDate(rawDate, fallbackYear);

    // Deduplicate across summary (Page 1) and detail (Page 2) sections in the same PDF
    const dedupKey = `${isoDate}|${amt.toFixed(2)}|${title.slice(0, 12).toLowerCase()}`;
    if (seenKeys.has(dedupKey)) continue;
    seenKeys.add(dedupKey);

    const paymentMethod = /upi/i.test(title)
      ? "UPI"
      : /pos|card|ecom|visa|master/i.test(title)
        ? "Card"
        : /atm|cash/i.test(title)
          ? "Cash"
          : "Bank Transfer";

    const suggestedCategory =
      type === "income"
        ? /salary|payroll/i.test(title)
          ? "Salary"
          : /refund|cashback/i.test(title)
            ? "Refunds & Cashback"
            : /dividend|interest/i.test(title)
              ? "Investments"
              : "Other Income"
        : /service\s*charge|bank\s*fee/i.test(title)
          ? "Utilities & Bills"
          : /wal-?mart|dillons/i.test(title)
            ? "Groceries"
            : /sports\s*bar|grill|restaurant|cafe/i.test(title)
              ? "Food & Dining"
              : /home\s*depot|check\s+\d+/i.test(title)
                ? "Shopping"
                : inferCategoryFromReceiptText(title);

    results.push({
      title,
      amount: amt,
      currency,
      type,
      date: isoDate,
      suggestedCategory,
      paymentMethod,
    });
  }

  return results;
}
