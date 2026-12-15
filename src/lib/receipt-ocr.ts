export interface ParsedReceiptLineItem {
  name: string;
  quantity: number;
  price: number;
}

export interface ParsedReceiptData {
  merchant: string;
  date: string; // YYYY-MM-DD
  totalAmount: number;
  tax: number | null;
  currency: string;
  suggestedCategory: string;
  paymentMethod: string;
  lineItems: ParsedReceiptLineItem[];
  confidence: number;
  rawTextPreview: string;
}

const MONTH_MAP: Record<string, string> = {
  jan: "01",
  january: "01",
  feb: "02",
  february: "02",
  mar: "03",
  march: "03",
  apr: "04",
  april: "04",
  may: "05",
  jun: "06",
  june: "06",
  jul: "07",
  july: "07",
  aug: "08",
  august: "08",
  sep: "09",
  sept: "09",
  september: "09",
  oct: "10",
  october: "10",
  nov: "11",
  november: "11",
  dec: "12",
  december: "12",
};

const GENERIC_HEADER_RE =
  /^(sample\s*bill|tax\s*invoice|retail\s*invoice|invoice|receipt|online\s*fees?\s*receipt|fees?\s*receipt|cash\s*memo|bill\s*of\s*supply|estimate|quotation|original|duplicate|powered\s*by|thank\s*you|welcome|customer\s*copy|merchant\s*copy)/i;

const METADATA_LINE_RE =
  /^(bill\s*(no|number|date|from|to)|due\s*date|po\s*no|e-?way|vehicle|gstin|vat\s*no|pan\s*no|cin\s*no|fssai|phone|mobile|tel|email|website|address|place\s*of|roll\s*no|year|branch|name\s*:|rupees\s*:|electronically|s\.?no|particulars|items\b|hsn\b|sac\b|qty\b|total\s*qty|mrp\b|rate\/item|discount|tax\b|amount\b|upi\s*ref|auth\s*code|terminal|card\s*no)/i;

function repairOcrNumericNoise(str: string): string {
  // Repair common OCR character confusions inside numeric sequences (e.g. "29,996.OO" -> "29,996.00")
  return str
    .replace(/(\d)[Oo](?=\d|\.|\b)/g, "$10")
    .replace(/(?<=\d|\.)[Oo]/g, "0")
    .replace(/(?<=\d)[lI](?=\d|\.)/g, "1")
    .replace(/\.\.+/g, ".");
}

function normalizeNumericString(raw: string): number {
  const cleaned = repairOcrNumericNoise(raw)
    .replace(/,/g, "")
    .trim();
  const val = Number(cleaned);
  return Number.isFinite(val) ? val : NaN;
}

function isLikelyIdOrPhone(raw: string, fullLine: string): boolean {
  const digitsOnly = raw.replace(/[^0-9]/g, "");
  if (!raw.includes(".") && digitsOnly.length >= 6 && !/,/.test(raw)) {
    if (
      /phone|mobile|tel|imei|hsn|sac|gstin|fssai|vat|pin|roll|bill\s*no|po\s*no|order\s*id|ref\s*no|utr|coimbatore|karnataka|chennai|mysore|bengaluru|bangalore|mumbai|delhi|hyderabad/i.test(
        fullLine
      )
    ) {
      return true;
    }
    if (digitsOnly.length >= 9) return true;
  }
  return false;
}

function extractAmountsFromLine(line: string): number[] {
  if (/%/.test(line) && !/total|amount|balance|payable/i.test(line)) {
    return [];
  }
  if (/in\s*words|rupees\s*:/i.test(line)) {
    return [];
  }
  if (/\btotal\s*(qty|quantity|items|units)\b/i.test(line)) {
    return [];
  }

  const repaired = repairOcrNumericNoise(line);
  const combined =
    repaired.match(
      /(?<![\d.,])\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?(?!\s*%)(?![\d.,])|(?<![\d.,])\d{1,7}(?:\.\d{1,2})?(?!\s*%)(?![\d.,])/g
    ) || [];
  const values: number[] = [];

  for (const token of combined) {
    if (isLikelyIdOrPhone(token, line)) continue;
    if (
      /^(19|20)\d{2}$/.test(token) &&
      /\b\d{1,2}[-/]\w{2,9}[-/](19|20)\d{2}\b/.test(line)
    ) {
      continue;
    }
    const num = normalizeNumericString(token);
    if (Number.isFinite(num) && num > 0 && num < 50_000_000) {
      values.push(num);
    }
  }
  return values;
}

export function extractDateFromReceiptText(text: string): string {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

  const parseMatch = (str: string): string | null => {
    const named1 = str.match(
      /\b(\d{1,2})[-\s/](jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*[-\s/,]*(\d{2,4})\b/i
    );
    if (named1) {
      const dd = named1[1].padStart(2, "0");
      const mm = MONTH_MAP[named1[2].toLowerCase()];
      const yyyy = named1[3].length === 2 ? `20${named1[3]}` : named1[3];
      if (mm) return `${yyyy}-${mm}-${dd}`;
    }

    const iso = str.match(/\b((?:19|20)\d{2})[-/](\d{1,2})[-/](\d{1,2})\b/);
    if (iso) {
      const mm = iso[2].padStart(2, "0");
      const dd = iso[3].padStart(2, "0");
      if (Number(mm) >= 1 && Number(mm) <= 12 && Number(dd) >= 1 && Number(dd) <= 31) {
        return `${iso[1]}-${mm}-${dd}`;
      }
    }

    const dmy = str.match(/\b(\d{1,2})[-/](\d{1,2})[-/]((?:19|20)?\d{2})\b/);
    if (dmy) {
      const first = Number(dmy[1]);
      const second = Number(dmy[2]);
      const yyyy = dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3];
      let dd = first;
      let mm = second;
      if (second > 12 && first <= 12) {
        mm = first;
        dd = second;
      }
      if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) {
        return `${yyyy}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
      }
    }

    return null;
  };

  for (const line of lines) {
    if (/due\s*date/i.test(line)) continue;
    if (/bill\s*date|invoice\s*date|receipt\s*date|txn\s*date|order\s*date|\bdate\s*[:\-]/i.test(line)) {
      const parsed = parseMatch(line);
      if (parsed) return parsed;
    }
  }

  for (const line of lines) {
    if (/due\s*date/i.test(line)) continue;
    const parsed = parseMatch(line);
    if (parsed) return parsed;
  }

  return new Date().toISOString().slice(0, 10);
}

export function extractMerchantFromReceiptText(text: string): string {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter((l) => l.length >= 3);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/\bbill\s*from\b|\bsold\s*by\b|\bmerchant\s*name\b|\bfrom\s*:/i.test(line)) {
      const inline = line.replace(/^.*?(bill\s*from|sold\s*by|merchant\s*name|from)\s*:?\s*/i, "").trim();
      if (inline.length >= 3 && !METADATA_LINE_RE.test(inline)) {
        return inline.slice(0, 100);
      }
      const next = lines[i + 1];
      if (next && !METADATA_LINE_RE.test(next) && !GENERIC_HEADER_RE.test(next)) {
        const cleaned = next.replace(/\s{2,}.*$/, "").trim();
        if (cleaned.length >= 3) return cleaned.slice(0, 100);
      }
    }
  }

  for (const line of lines.slice(0, 10)) {
    if (GENERIC_HEADER_RE.test(line)) continue;
    if (METADATA_LINE_RE.test(line)) continue;
    if (/^\d[\d\s\-/:.,]+$/.test(line)) continue;
    if (/^\(.*\)$/.test(line)) continue;

    if (
      /\b(college|university|school|institute|academy|enterprises|technologies|pvt|ltd|llp|inc|corp|mart|dmart|store|pharmacy|hospital|cafe|coffee|restaurant|supermarket|traders|bistro|bakery|kitchen|petroleum|fuels|motors)\b/i.test(
        line
      )
    ) {
      return line.slice(0, 100);
    }
  }

  for (const line of lines.slice(0, 8)) {
    if (GENERIC_HEADER_RE.test(line)) continue;
    if (METADATA_LINE_RE.test(line)) continue;
    if (/^\d[\d\s\-/:.,]+$/.test(line)) continue;
    if (/[a-zA-Z]{3,}/.test(line)) {
      return line.slice(0, 100);
    }
  }

  return "Scanned Receipt";
}

export function inferCategoryFromReceiptText(text: string): string {
  const lower = text.toLowerCase();

  if (
    /\b(college|university|school|semester\s*fee|tuition|exam\s*fee|roll\s*no|student|bba|bca|btech|institute|academy|coaching)\b/.test(
      lower
    )
  ) {
    return "Education";
  }

  if (
    /\b(samsung|apple|iphone|boat|rockers|buds|electronics|imei|hsn|mrp|amazon|flipkart|myntra|fashion|apparel|enterprises|store|mall|bluetooth|garments|footwear)\b/.test(
      lower
    )
  ) {
    return "Shopping";
  }

  if (
    /\b(swiggy|zomato|restaurant|cafe|coffee|bistro|pizza|burger|biryani|bakery|dining|kitchen|tea|starbucks|third wave|mcdonald|kfc|domino|dosa|idli|thali|hotel)\b/.test(
      lower
    )
  ) {
    return "Food & Dining";
  }

  if (
    /\b(grocery|groceries|bigbasket|blinkit|zepto|dmart|d-mart|reliance\s*smart|supermarket|mart|vegetables|fruits|dairy|milk|provisions|kirana)\b/.test(
      lower
    )
  ) {
    return "Groceries";
  }

  if (
    /\b(pharmacy|apollo|medplus|hospital|clinic|medical|doctor|diagnostic|lab|health|tablet|capsule|rx|chemist)\b/.test(
      lower
    )
  ) {
    return "Healthcare";
  }

  if (
    /\b(electricity|bescom|water\s*bill|broadband|fiber|airtel|jio|wifi|recharge|gas\s*bill|utility|power\s*bill|mseb|tneb)\b/.test(
      lower
    )
  ) {
    return "Utilities & Bills";
  }

  if (
    /\b(uber|ola|rapido|petrol|diesel|fuel|hpcl|bpcl|indian\s*oil|bharat\s*petroleum|metro|irctc|flight|indigo|toll|parking|cab)\b/.test(
      lower
    )
  ) {
    return "Transport";
  }

  if (/\b(movie|cinema|pvr|inox|bookmyshow|netflix|spotify|ticket)\b/.test(lower)) {
    return "Entertainment";
  }

  return "Other Expense";
}

export function extractTotalAndTax(text: string): {
  totalAmount: number;
  tax: number | null;
} {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

  let bestTotal = 0;
  let taxSum = 0;
  let foundTax = false;

  for (const line of lines) {
    if (/in\s*words|rupees\s*:/i.test(line)) continue;

    if (
      /\b(total\s*amount|grand\s*total|net\s*total|net\s*payable|amount\s*payable|balance\s*due|bill\s*amount|total\s*due|rounded\s*total|amount\s*paid)\b/i.test(
        line
      )
    ) {
      const nums = extractAmountsFromLine(line);
      if (nums.length > 0) {
        bestTotal = Math.max(bestTotal, nums[nums.length - 1]);
      }
    }

    if (
      /\b(cgst|sgst|igst|gst|vat|tax)\b/i.test(line) &&
      !/taxable|tax\s*invoice|without\s*tax|gstin/i.test(line)
    ) {
      const nums = extractAmountsFromLine(line);
      if (nums.length > 0) {
        const last = nums[nums.length - 1];
        if (last >= 0 && last < 100_000) {
          taxSum += last;
          foundTax = true;
        }
      }
    }
  }

  if (bestTotal === 0) {
    for (const line of lines) {
      if (/subtotal|sub\s*total|taxable|in\s*words|total\s*(qty|items)/i.test(line)) {
        continue;
      }
      if (/\btotal\b/i.test(line)) {
        const nums = extractAmountsFromLine(line);
        if (nums.length > 0) {
          bestTotal = Math.max(bestTotal, nums[nums.length - 1]);
        }
      }
    }
  }

  if (bestTotal === 0) {
    for (const line of lines) {
      if (METADATA_LINE_RE.test(line)) continue;
      const nums = extractAmountsFromLine(line);
      for (const n of nums) {
        if (n > bestTotal) bestTotal = n;
      }
    }
  }

  return {
    totalAmount: Math.round(bestTotal * 100) / 100,
    tax: foundTax ? Math.round(taxSum * 100) / 100 : null,
  };
}

export function extractLineItemsFromText(text: string): ParsedReceiptLineItem[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const items: ParsedReceiptLineItem[] = [];

  for (const line of lines) {
    if (
      METADATA_LINE_RE.test(line) ||
      GENERIC_HEADER_RE.test(line) ||
      /\b(total|subtotal|sub\s*total|taxable|discount|shipping|amount\s*paid|balance|cgst|sgst|igst|rupees|round\s*off)\b/i.test(
        line
      )
    ) {
      continue;
    }

    const repaired = repairOcrNumericNoise(line);
    const m = repaired.match(
      /^(?:\d+\s+)?([A-Za-z][A-Za-z0-9\s\-./&()]{2,50}?)\s+(?:.*?)[₹$€£Rs.\s]*([\d,]+(?:\.\d{1,2})?)\s*$/i
    );
    if (m) {
      const name = m[1].trim();
      const price = normalizeNumericString(m[2]);
      if (
        name.length >= 3 &&
        !/^(page|bill|date|phone|mobile|gstin|imei|product\s*id|qty|rate)$/i.test(name) &&
        Number.isFinite(price) &&
        price > 0 &&
        price < 10_000_000
      ) {
        items.push({ name, quantity: 1, price });
      }
    }
  }

  return items.slice(0, 15);
}

/**
 * Parses raw OCR text from Indian/global receipts & invoices into structured fields.
 */
export function parseReceiptText(rawText: string): ParsedReceiptData {
  const merchant = extractMerchantFromReceiptText(rawText);
  const date = extractDateFromReceiptText(rawText);
  const { totalAmount, tax } = extractTotalAndTax(rawText);
  const suggestedCategory = inferCategoryFromReceiptText(rawText);
  const lineItems = extractLineItemsFromText(rawText);

  const lower = rawText.toLowerCase();
  const paymentMethod = lower.includes("bank")
    ? "Bank Transfer"
    : lower.includes("card") || lower.includes("visa") || lower.includes("mastercard")
      ? "Card"
      : lower.includes("cash")
        ? "Cash"
        : "UPI";

  let score = 0.45;
  if (merchant !== "Scanned Receipt") score += 0.2;
  if (totalAmount > 0) score += 0.25;
  if (date !== new Date().toISOString().slice(0, 10) || /date/i.test(rawText)) score += 0.1;

  return {
    merchant,
    date,
    totalAmount,
    tax,
    currency: /\$/.test(rawText) && !/₹|rs\.?/i.test(rawText) ? "USD" : "INR",
    suggestedCategory,
    paymentMethod,
    lineItems,
    confidence: Math.min(0.98, Math.round(score * 100) / 100),
    rawTextPreview: rawText.slice(0, 400),
  };
}
