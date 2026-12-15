import { z } from "zod";

export const transactionTypeSchema = z.enum(["expense", "income"]);

export const createTransactionSchema = z.object({
  title: z.string().trim().min(1, "Title is required").max(160),
  merchant: z.string().trim().max(120).optional().nullable(),
  amount: z.coerce
    .number()
    .positive("Amount must be greater than zero")
    .max(100_000_000, "Amount exceeds allowed limit"),
  currency: z.enum(["INR", "USD", "EUR", "GBP"]).optional(),
  type: transactionTypeSchema.default("expense"),
  categoryId: z.string().trim().min(1).optional().nullable(),
  date: z.coerce.date(),
  paymentMethod: z.string().trim().min(1).max(40).default("UPI"),
  notes: z.string().trim().max(1000).optional().nullable(),
  receiptUrl: z.string().trim().max(500).optional().nullable(),
  receiptMetadata: z.record(z.string(), z.unknown()).optional().nullable(),
  source: z
    .enum([
      "manual",
      "receipt",
      "bank_sync",
      "csv_import",
      "ai_assistant",
      "recurring",
    ])
    .default("manual"),
});

export const updateTransactionSchema = createTransactionSchema.partial();

export const createCategorySchema = z.object({
  name: z.string().trim().min(1, "Category name is required").max(50),
  type: transactionTypeSchema.default("expense"),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, "Invalid hex color")
    .default("#6366f1"),
  icon: z.string().trim().min(1).max(40).default("tag"),
});

export const updateCategorySchema = createCategorySchema.partial();

export const upsertBudgetSchema = z.object({
  categoryId: z.string().trim().min(1, "Category is required"),
  month: z
    .string()
    .regex(/^\d{4}-\d{2}$/, "Month must be YYYY-MM")
    .optional(),
  limitAmount: z.coerce
    .number()
    .positive("Budget limit must be positive")
    .max(100_000_000),
});

export const createGoalSchema = z.object({
  title: z.string().trim().min(1, "Goal title is required").max(120),
  targetAmount: z.coerce
    .number()
    .positive("Target amount must be positive")
    .max(1_000_000_000),
  currentAmount: z.coerce.number().min(0).max(1_000_000_000).default(0),
  targetDate: z.coerce.date().optional().nullable(),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .default("#10b981"),
  icon: z.string().trim().min(1).max(40).default("target"),
});

export const updateGoalSchema = createGoalSchema.partial().extend({
  status: z.enum(["active", "completed"]).optional(),
});

export const contributeGoalSchema = z.object({
  amount: z.coerce.number().positive("Contribution must be positive").max(100_000_000),
  note: z.string().trim().max(300).optional().nullable(),
  date: z.coerce.date().optional(),
});

export const createRecurringSchema = z.object({
  title: z.string().trim().min(1, "Title is required").max(140),
  amount: z.coerce.number().positive("Amount must be positive").max(100_000_000),
  type: transactionTypeSchema.default("expense"),
  categoryId: z.string().trim().min(1).optional().nullable(),
  frequency: z.enum(["daily", "weekly", "monthly", "yearly"]).default("monthly"),
  paymentMethod: z.string().trim().min(1).max(40).default("Card"),
  notes: z.string().trim().max(500).optional().nullable(),
  isSubscription: z.boolean().default(false),
  nextRunDate: z.coerce.date(),
  active: z.boolean().default(true),
});

export const updateRecurringSchema = createRecurringSchema.partial();

export const profileUpdateSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  image: z.string().trim().max(500).optional().nullable(),
  currency: z.enum(["INR", "USD", "EUR", "GBP"]).optional(),
  dateFormat: z.enum(["DD/MM/YYYY", "MM/DD/YYYY", "YYYY-MM-DD"]).optional(),
  theme: z.enum(["light", "dark", "system"]).optional(),
  onboarded: z.boolean().optional(),
  weeklyInsightsEnabled: z.boolean().optional(),
});

export const bankConnectSchema = z.object({
  provider: z.enum(["mock", "plaid", "india_aa"]).default("mock"),
  institutionId: z.string().trim().min(1).max(80),
  institutionName: z.string().trim().min(1).max(120),
  publicToken: z.string().trim().max(500).optional(),
  consentAccepted: z.literal(true, {
    message: "Consent must be accepted to connect your bank account",
  }),
});
