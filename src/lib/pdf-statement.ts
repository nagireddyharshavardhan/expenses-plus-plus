import { normalizeStatementDate } from "@/lib/csv";
import { inferCategoryFromReceiptText } from "@/lib/receipt-ocr";

export interface ParsedStatementTx {
  title: string;
  amount: number;
  type: "expense" | "income";
  date: string;
  suggestedCategory: string;
  paymentMethod: string;
}

const DATE_PREFIX_RE =
  /^(\d{1,2}[-/]\d{1,2}[-/]\d{2,4}|\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/\s](?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*[-/\s]\d{2,4})\s+(.+)$/i;

/**
 * Extracts transaction lines from raw text extracted out of PDF bank statements
 * (supports HDFC, ICICI, SBI, Axis, Chase, and generic tabular statements).
 */
export function parseBankStatementText(rawText: string): ParsedStatementTx[] {
  const lines = rawText
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);

  const results: ParsedStatementTx[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^(opening|closing)\s*balance|statement\s*summary|page\s*\d+/i.test(line)) {
      continue;
    }

    const dateMatch = line.match(DATE_PREFIX_RE);
    if (!dateMatch) continue;

    const rawDate = dateMatch[1];
    let rest = dateMatch[2];

    // If amounts appear on the continuation line right below, join them
    if (
      !/\d+(?:\.\d{1,2})?/.test(rest) &&
      lines[i + 1] &&
      !DATE_PREFIX_RE.test(lines[i + 1])
    ) {
      rest = `${rest} ${lines[i + 1]}`;
      i++;
    }

    // Extract trailing amounts (usually [Transaction Amount, Running Balance] or [Amount])
    const amountMatches = [
      ...rest.matchAll(/([+-]?[₹$€£]?\s*\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|[+-]?[₹$€£]?\s*\d+(?:\.\d{1,2})?)(\s*(?:DR|CR))?/gi),
    ];

    if (amountMatches.length === 0) continue;

    // Pick transaction amount: if 2+ numbers at the end and the last looks like running balance, take the second-to-last
    const lastTwo = amountMatches.slice(-2);
    const chosen =
      lastTwo.length === 2 &&
      !/dr|cr/i.test(lastTwo[1][2] || "") &&
      Number(lastTwo[1][1].replace(/[^0-9.]/g, "")) >
        Number(lastTwo[0][1].replace(/[^0-9.]/g, ""))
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
        /\b(salary|credit|deposit|refund|cashback|dividend|interest\s*cr|neft\s*cr|imps\s*cr)\b/i.test(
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
    const paymentMethod = /upi/i.test(title)
      ? "UPI"
      : /pos|card|ecom|visa|master/i.test(title)
        ? "Card"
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
        : inferCategoryFromReceiptText(title);

    results.push({
      title,
      amount: amt,
      type,
      date: normalizeStatementDate(rawDate),
      suggestedCategory,
      paymentMethod,
    });
  }

  return results;
}
