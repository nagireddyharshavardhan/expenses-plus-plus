import { inferCategoryFromReceiptText } from "@/lib/receipt-ocr";

export interface ParsedCsvRow {
  title: string;
  merchant?: string;
  amount: number;
  type: "expense" | "income";
  category?: string;
  date: string;
  paymentMethod?: string;
  notes?: string;
}

export interface DuplicateCandidate {
  id: string;
  title: string;
  amount: number;
  date: Date | string;
}

const MONTHS: Record<string, string> = {
  jan: "01",
  feb: "02",
  mar: "03",
  apr: "04",
  may: "05",
  jun: "06",
  jul: "07",
  aug: "08",
  sep: "09",
  sept: "09",
  oct: "10",
  nov: "11",
  dec: "12",
};

export function normalizeStatementDate(raw: string): string {
  const s = raw.trim();
  const named = s.match(
    /^(\d{1,2})[-/\s](jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*[-/\s](\d{2,4})$/i
  );
  if (named) {
    const dd = named[1].padStart(2, "0");
    const mm = MONTHS[named[2].toLowerCase()];
    const yyyy = named[3].length === 2 ? `20${named[3]}` : named[3];
    if (mm) return `${yyyy}-${mm}-${dd}`;
  }

  const dmy = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})$/);
  if (dmy) {
    const p1 = Number(dmy[1]);
    const p2 = Number(dmy[2]);
    const yyyy = dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3];
    const dd = p2 > 12 && p1 <= 12 ? p2 : p1;
    const mm = p2 > 12 && p1 <= 12 ? p1 : p2;
    if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) {
      return `${yyyy}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
    }
  }

  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }
  return new Date().toISOString().slice(0, 10);
}

function splitCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        current += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      result.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

export function parseTransactionsCsv(csvText: string): ParsedCsvRow[] {
  const lines = csvText
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length < 2) return [];

  // Scan top 15 lines for the actual header row (handles bank CSVs with account metadata preamble)
  let headerLineIdx = 0;
  for (let i = 0; i < Math.min(15, lines.length); i++) {
    const cols = splitCsvLine(lines[i]).map((h) => h.toLowerCase());
    const hasDate = cols.some((c) => c.includes("date"));
    const hasAmount = cols.some((c) =>
      /(amount|debit|credit|withdrawal|deposit|value)/i.test(c)
    );
    if (hasDate && hasAmount) {
      headerLineIdx = i;
      break;
    }
  }

  const headers = splitCsvLine(lines[headerLineIdx]).map((h) =>
    h.toLowerCase().replace(/[^a-z0-9]/g, "")
  );

  const findIdx = (names: string[]) =>
    headers.findIndex((h) => names.some((n) => h.includes(n)));

  const titleIdx = findIdx([
    "title",
    "description",
    "narration",
    "particular",
    "merchant",
    "memo",
    "remark",
  ]);
  const amountIdx = findIdx(["amount", "value", "total"]);
  const debitIdx = findIdx(["debit", "withdrawal", "dr"]);
  const creditIdx = findIdx(["credit", "deposit", "cr"]);
  const typeIdx = findIdx(["type", "drcr", "indicator"]);
  const dateIdx = findIdx(["txndate", "transactiondate", "date", "posted", "valuedate"]);
  const categoryIdx = findIdx(["category"]);
  const methodIdx = findIdx(["payment", "method", "mode"]);
  const notesIdx = findIdx(["note", "reference"]);

  const rows: ParsedCsvRow[] = [];

  for (let i = headerLineIdx + 1; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i]);
    if (cols.length < 2) continue;

    let rawAmount = amountIdx >= 0 ? cols[amountIdx] : "";
    let inferredType: "expense" | "income" = "expense";

    if ((!rawAmount || rawAmount === "0" || rawAmount === "0.00") && (debitIdx >= 0 || creditIdx >= 0)) {
      const debitVal = debitIdx >= 0 ? Number(cols[debitIdx]?.replace(/[^0-9.-]/g, "")) : 0;
      const creditVal = creditIdx >= 0 ? Number(cols[creditIdx]?.replace(/[^0-9.-]/g, "")) : 0;
      if (creditVal > 0) {
        rawAmount = String(creditVal);
        inferredType = "income";
      } else if (debitVal > 0) {
        rawAmount = String(debitVal);
        inferredType = "expense";
      }
    }

    const numeric = Number(String(rawAmount).replace(/[^0-9.-]/g, ""));
    if (!Number.isFinite(numeric) || numeric === 0) continue;

    if (numeric < 0) {
      inferredType = "expense";
    }
    if (typeIdx >= 0 && cols[typeIdx]) {
      const t = cols[typeIdx].toLowerCase();
      if (t.includes("inc") || t === "cr" || t.includes("cred") || t.includes("dep")) {
        inferredType = "income";
      } else if (t.includes("exp") || t === "dr" || t.includes("deb")) {
        inferredType = "expense";
      }
    }

    const title =
      (titleIdx >= 0 ? cols[titleIdx] : "") || `Imported Transaction #${i}`;
    if (/^(opening|closing)\s*balance$/i.test(title)) continue;

    const rawDate = dateIdx >= 0 ? cols[dateIdx] : "";
    const isoDate = rawDate
      ? normalizeStatementDate(rawDate)
      : new Date().toISOString().slice(0, 10);

    const inferredMethod =
      methodIdx >= 0 && cols[methodIdx]
        ? cols[methodIdx]
        : /upi/i.test(title)
          ? "UPI"
          : /pos|card|ecom/i.test(title)
            ? "Card"
            : "Bank Transfer";

    const explicitCategory = categoryIdx >= 0 ? cols[categoryIdx] : undefined;
    const autoCategory =
      explicitCategory ||
      (inferredType === "income"
        ? /salary|payroll/i.test(title)
          ? "Salary"
          : /refund|cashback/i.test(title)
            ? "Refunds & Cashback"
            : /dividend|interest/i.test(title)
              ? "Investments"
              : "Other Income"
        : inferCategoryFromReceiptText(title));

    rows.push({
      title: title.slice(0, 160),
      amount: Math.abs(numeric),
      type: inferredType,
      category: autoCategory,
      date: isoDate,
      paymentMethod: inferredMethod,
      notes: notesIdx >= 0 ? cols[notesIdx] : undefined,
    });
  }

  return rows;
}

export function escapeCsvCell(value: unknown): string {
  const str = String(value ?? "");
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function normalizeText(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 24);
}

/**
 * Checks whether an incoming transaction matches an existing one (same amount within 0.01,
 * date within 1 day, and overlapping normalized title/merchant).
 */
export function isLikelyDuplicate(
  incoming: { title: string; amount: number; date: Date | string },
  existingList: DuplicateCandidate[]
): boolean {
  const incDate = new Date(incoming.date).getTime();
  const incNorm = normalizeText(incoming.title);

  return existingList.some((ex) => {
    const amountMatch = Math.abs(ex.amount - incoming.amount) < 0.01;
    if (!amountMatch) return false;

    const exDate = new Date(ex.date).getTime();
    const diffDays = Math.abs(incDate - exDate) / 86_400_000;
    if (diffDays > 1.5) return false;

    const exNorm = normalizeText(ex.title);
    if (!incNorm || !exNorm) return diffDays <= 1;
    return incNorm.includes(exNorm.slice(0, 6)) || exNorm.includes(incNorm.slice(0, 6));
  });
}
