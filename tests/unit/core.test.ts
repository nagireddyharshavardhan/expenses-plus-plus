import { describe, it, expect } from "vitest";
import { encryptSecret, decryptSecret, maskIdentifier } from "@/lib/crypto";
import {
  formatCurrency,
  formatDateValue,
  getMonthKey,
  getWeekKey,
} from "@/lib/format";
import {
  escapeCsvCell,
  isLikelyDuplicate,
  parseTransactionsCsv,
} from "@/lib/csv";
import {
  bankConnectSchema,
  createGoalSchema,
  createTransactionSchema,
} from "@/lib/validation";
import {
  buildFallbackAssistantReply,
  type SanitizedFinancialContext,
} from "@/lib/ai/context";
import { MockBankAdapter } from "@/lib/bank/providers/mock";
import { parseReceiptText } from "@/lib/receipt-ocr";
import { parseBankStatementText } from "@/lib/pdf-statement";
import { convertCurrency, DEFAULT_USD_RATES } from "@/lib/currency";

describe("Crypto helpers", () => {
  it("encrypts and decrypts bank access tokens round-trip", () => {
    const secret = "access-sandbox-123456-abcdef";
    const cipher = encryptSecret(secret);
    expect(cipher).not.toContain(secret);
    expect(cipher.split(".")).toHaveLength(3);
    expect(decryptSecret(cipher)).toBe(secret);
  });

  it("rejects tampered ciphertext", () => {
    const cipher = encryptSecret("sensitive-token");
    const tampered = cipher.slice(0, -2) + "xx";
    expect(() => decryptSecret(tampered)).toThrow();
  });

  it("masks identifiers safely", () => {
    expect(maskIdentifier("1234567890", 4)).toBe("••••7890");
  });
});

describe("Formatting utilities", () => {
  it("formats INR, USD, EUR, GBP properly", () => {
    expect(formatCurrency(60000, "INR")).toContain("₹");
    expect(formatCurrency(1250.5, "USD")).toContain("$");
    expect(formatCurrency(500, "EUR")).toContain("€");
    expect(formatCurrency(500, "GBP")).toContain("£");
  });

  it("formats dates according to user preference", () => {
    const d = new Date("2026-11-05T12:00:00Z");
    expect(formatDateValue(d, "DD/MM/YYYY")).toBe("05/11/2026");
    expect(formatDateValue(d, "MM/DD/YYYY")).toBe("11/05/2026");
    expect(formatDateValue(d, "YYYY-MM-DD")).toBe("2026-11-05");
  });

  it("computes month and week keys", () => {
    expect(getMonthKey(new Date("2026-11-05T00:00:00Z"))).toBe("2026-11");
    expect(getWeekKey(new Date("2026-11-05T00:00:00Z"))).toMatch(/^2026-W\d{2}$/);
  });
});

describe("CSV parser & duplicate detection", () => {
  it("parses CSV statements with quoted fields", () => {
    const csv = [
      "Date,Title,Amount,Type,Category",
      '2026-11-28,"Swiggy, Dinner Order",640,expense,Food & Dining',
      "2026-11-29,Salary Credit,95000,income,Salary",
    ].join("\n");

    const rows = parseTransactionsCsv(csv);
    expect(rows).toHaveLength(2);
    expect(rows[0].title).toBe("Swiggy, Dinner Order");
    expect(rows[0].amount).toBe(640);
    expect(rows[1].type).toBe("income");
  });

  it("escapes CSV cells containing commas or quotes", () => {
    expect(escapeCsvCell('Coffee, "Hot"')).toBe('"Coffee, ""Hot"""');
  });

  it("detects near-date duplicate transactions", () => {
    const existing = [
      { id: "1", title: "Swiggy Dinner", amount: 640, date: "2026-11-28" },
    ];
    expect(
      isLikelyDuplicate(
        { title: "Swiggy Dinner Order", amount: 640, date: "2026-11-29" },
        existing
      )
    ).toBe(true);

    expect(
      isLikelyDuplicate(
        { title: "Swiggy Dinner", amount: 850, date: "2026-11-28" },
        existing
      )
    ).toBe(false);
  });
});

describe("Zod validation schemas", () => {
  it("rejects negative transaction amounts", () => {
    const res = createTransactionSchema.safeParse({
      title: "Test",
      amount: -10,
      type: "expense",
      date: "2026-11-29",
    });
    expect(res.success).toBe(false);
  });

  it("validates savings goals and bank consent", () => {
    expect(
      createGoalSchema.safeParse({ title: "Laptop", targetAmount: 60000 }).success
    ).toBe(true);
    expect(
      bankConnectSchema.safeParse({
        provider: "mock",
        institutionId: "hdfc_sandbox",
        institutionName: "HDFC",
        consentAccepted: false,
      }).success
    ).toBe(false);
  });
});

describe("AI fallback & Bank Mock Adapter", () => {
  const baseCtx: SanitizedFinancialContext = {
    currency: "INR",
    currentMonth: "2026-11",
    previousMonth: "2026-10",
    currentMonthIncome: 95000,
    currentMonthExpense: 38000,
    previousMonthIncome: 95000,
    previousMonthExpense: 32000,
    savingsRatePercent: 60,
    topCategories: [
      { name: "Rent & Housing", currentAmount: 24000, previousAmount: 24000, changePercent: 0 },
    ],
    budgets: [],
    goals: [
      {
        title: "Laptop",
        currentAmount: 36000,
        targetAmount: 60000,
        remaining: 24000,
        targetDate: "2026-12-31",
        suggestedMonthlySaving: 12000,
      },
    ],
    recentTransactions: [
      { date: "2026-11-28", title: "Lunch", category: "Food & Dining", type: "expense", amount: 250 },
    ],
    recurringSubscriptions: [
      { title: "Netflix Ultra HD", amount: 649, frequency: "monthly", isSubscription: true },
    ],
    monthlySubscriptionCost: 649,
    availableCategories: [
      { id: "cat_food", name: "Food & Dining", type: "expense" },
      { id: "cat_other", name: "Other Expense", type: "expense" },
    ],
  };

  it("proposes a transaction from natural language", () => {
    const res = buildFallbackAssistantReply("I spent 250 on lunch today", baseCtx);
    expect(res.proposedTransaction).toBeDefined();
    expect(res.proposedTransaction?.amount).toBe(250);
    expect(res.proposedTransaction?.categoryId).toBe("cat_food");
  });

  it("handles empty transaction history gracefully", () => {
    const emptyCtx = { ...baseCtx, recentTransactions: [] };
    const res = buildFallbackAssistantReply("Why did I spend more?", emptyCtx);
    expect(res.text).toContain("don't have any transactions");
  });

  it("syncs mock bank transactions incrementally", async () => {
    const adapter = new MockBankAdapter();
    const exchanged = await adapter.exchangeToken({
      institutionId: "hdfc_sandbox",
      institutionName: "HDFC Bank (Sandbox)",
      userId: "user_1",
    });
    const first = await adapter.syncTransactions(exchanged.accessToken, null);
    expect(first.transactions.length).toBeGreaterThan(0);
    const second = await adapter.syncTransactions(exchanged.accessToken, first.nextCursor);
    expect(second.transactions.length).toBeGreaterThan(0);
  });
});

describe("Smart Receipt OCR parser", () => {
  it("parses college online fees receipt accurately", () => {
    const raw = `
SRI RAMAKRISHNA COLLEGE OF ARTS AND SCIENCE
(AUTONOMOUS)
COIMBATORE - 641006
ONLINE FEES RECEIPT
Name : MAHENDRAN B Bill No : SRCAS/20-21/26344
Roll No : 19102025 Date : 06-Feb-2021
Year : 2nd year
Branch : BBA (CA) (Shift-1) 2019-2022
S.No. PARTICULARS AMOUNT (Rs.)
1 Semester Fee 23,800.00
Bank Account TOTAL 23,800.00
Rupees : Twenty Three Thousand Eight Hundred Only
    `;
    const parsed = parseReceiptText(raw);
    expect(parsed.merchant).toContain("SRI RAMAKRISHNA COLLEGE");
    expect(parsed.totalAmount).toBe(23800);
    expect(parsed.date).toBe("2021-02-06");
    expect(parsed.suggestedCategory).toBe("Education");
  });

  it("parses multi-column electronics invoice and ignores percentages & due date", () => {
    const raw = `
SAMPLE BILL
Zetran Technologies Pvt., Ltd.,
Bill Number : BIL-00160
Bill Date : 11-06-2020
Due Date : 11-07-2020
Bill From
Rakesh Enterprises
Address: 2nd Floor, 12th Main Road, Mysore, Karnataka, 570001
Phone : 7897897987
GSTIN : 33AAQCS8566E1ZW
ITEMS HSN QTY MRP RATE/ITEM DISCOUNT TAX AMOUNT
Samsung A30 463182 1 ₹17,999 ₹16,999 ₹1000 0.00 ₹15,999
5.88%
Samsung Buds 463125 1 ₹12,999 ₹12,499 ₹500 0.00 ₹11,999
4%
Boat Rockers 510 682145 1 ₹2,499 ₹500 0.00 ₹1,499
20%
Taxable Amount : ₹ 29,497..0
SGST@2.5 : ₹0.0
CGST@2.5 : ₹ 0.0
Subtotal : ₹29,497.0
Discount : ₹ 2000.0
Shipping Details : ₹ 499.0
Balance Due : F 29996.0
TOTAL AMOUNT F 29996.0
Twenty nine thousand nine hundred and ninty six only
Total amount in words
    `;
    const parsed = parseReceiptText(raw);
    expect(parsed.merchant).toBe("Rakesh Enterprises");
    expect(parsed.totalAmount).toBe(29996);
    expect(parsed.date).toBe("2020-06-11");
    expect(parsed.suggestedCategory).toBe("Shopping");
  });

  it("infers Food & Dining and Healthcare categories from OCR text", () => {
    const food = parseReceiptText("Third Wave Coffee Roasters\nDate: 2026-12-01\nGrand Total Rs. 780.00");
    expect(food.suggestedCategory).toBe("Food & Dining");
    expect(food.totalAmount).toBe(780);

    const med = parseReceiptText("Apollo Pharmacy\nDate: 05/12/2026\nTotal Amount: 1450.50");
    expect(med.suggestedCategory).toBe("Healthcare");
    expect(med.totalAmount).toBe(1450.5);
  });

  it("repairs OCR digit noise (O->0) and detects DMart groceries & HPCL fuel", () => {
    const dmart = parseReceiptText("DMART AVENUE SUPERMARTS\nBill Date: 14-12-2026\nNet Payable: Rs. 2,450.OO");
    expect(dmart.suggestedCategory).toBe("Groceries");
    expect(dmart.totalAmount).toBe(2450);

    const fuel = parseReceiptText("HPCL PETROL PUMP\nDate: 15-12-2026\nTotal Amount: 1200.00");
    expect(fuel.suggestedCategory).toBe("Transport");
    expect(fuel.totalAmount).toBe(1200);
  });
});

describe("PDF & Indian Bank CSV statement parsers", () => {
  it("parses Indian bank CSV with metadata preamble and Withdrawal/Deposit columns", () => {
    const csv = [
      "Account Name,Aarav Sharma",
      "Account Number,XXXX4821",
      "Date,Narration,Withdrawal Amt.,Deposit Amt.",
      "05/12/2026,UPI/SWIGGY/ORDER123,540.00,",
      "06/12/2026,NEFT SALARY TECHCORP,,95000.00",
    ].join("\n");

    const rows = parseTransactionsCsv(csv);
    expect(rows).toHaveLength(2);
    expect(rows[0].type).toBe("expense");
    expect(rows[0].amount).toBe(540);
    expect(rows[0].category).toBe("Food & Dining");
    expect(rows[1].type).toBe("income");
    expect(rows[1].amount).toBe(95000);
    expect(rows[1].category).toBe("Salary");
  });

  it("parses PDF bank statement text lines with running balances", () => {
    const pdfText = `
      Statement of Account
      04/12/2026 UPI-UBER INDIA RIDES 340.00 DR 184250.00
      05/12/2026 IMPS SALARY CREDIT 95000.00 CR 279250.00
    `;
    const rows = parseBankStatementText(pdfText);
    expect(rows).toHaveLength(2);
    expect(rows[0].amount).toBe(340);
    expect(rows[0].type).toBe("expense");
    expect(rows[0].suggestedCategory).toBe("Transport");
    expect(rows[1].amount).toBe(95000);
    expect(rows[1].type).toBe("income");
  });

  it("answers subscription audit and overspending queries in AI fallback", () => {
    const ctx = {
      currency: "INR",
      currentMonth: "2026-12",
      previousMonth: "2026-11",
      currentMonthIncome: 95000,
      currentMonthExpense: 42000,
      previousMonthIncome: 95000,
      previousMonthExpense: 30000,
      savingsRatePercent: 56,
      topCategories: [
        { name: "Shopping", currentAmount: 18000, previousAmount: 5000, changePercent: 260 },
      ],
      budgets: [{ category: "Shopping", spent: 18000, limit: 10000, percentage: 180 }],
      goals: [],
      recurringSubscriptions: [
        { title: "Netflix Ultra HD", amount: 649, frequency: "monthly", isSubscription: true },
      ],
      monthlySubscriptionCost: 649,
      recentTransactions: [
        { date: "2026-12-05", title: "Laptop Bag", category: "Shopping", type: "expense", amount: 18000 },
      ],
      availableCategories: [],
    };
    const subReply = buildFallbackAssistantReply("Audit my recurring subscriptions", ctx);
    expect(subReply.text).toContain("Netflix Ultra HD");
    const overReply = buildFallbackAssistantReply("Where am I overspending?", ctx);
    expect(overReply.text).toContain("Shopping");
    expect(overReply.text).toContain("180%");
  });
});

describe("Multi-currency conversion", () => {
  it("converts USD, EUR, GBP into INR accurately for mixed-currency totals", () => {
    expect(convertCurrency(100, "INR", "INR", DEFAULT_USD_RATES)).toBe(100);
    expect(convertCurrency(10, "USD", "INR", DEFAULT_USD_RATES)).toBe(845);
    const eurToInr = convertCurrency(50, "EUR", "INR", DEFAULT_USD_RATES);
    expect(eurToInr).toBeCloseTo(4592.39, 1);
    const gbpToUsd = convertCurrency(79, "GBP", "USD", DEFAULT_USD_RATES);
    expect(gbpToUsd).toBe(100);
  });

  it("parses US bank statement PDFs with MM/DD dates, .26 decimals, USD currency, and Page 1/2 dedup", () => {
    const sampleUsPdf = `
      SAMPLE Statement of Account 12345678
      JAMES C. MORRISON
      YOUR CITY, USA 03087
      Beginning balance on October 10 $69.96
      10/02 POS PURCHASE 4.23 65.73
      10/03 PREAUTHORIZED CREDIT 763.01 828.74
      10/22 ATM WITHDRAWAL 140.00 1076.92
      11/09 INTEREST CREDIT .26 598.71
      11/09 SERVICE CHARGE 12.00 586.71
      Page 2 of 2
      10/03 PREAUTHORIZED CREDIT PAYROLL 0987654678990 763.01
    `;
    const rows = parseBankStatementText(sampleUsPdf);
    expect(rows).toHaveLength(5);
    expect(rows[0].currency).toBe("USD");
    expect(rows[0].amount).toBe(4.23);
    expect(rows[1].type).toBe("income");
    expect(rows[1].amount).toBe(763.01);
    expect(rows[3].type).toBe("income");
    expect(rows[3].amount).toBe(0.26);
    expect(rows[4].type).toBe("expense");
    expect(rows[4].amount).toBe(12);
  });
});
