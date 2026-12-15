"use client";

import React, { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Modal } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { CURRENCY_CONFIG, PAYMENT_METHODS, formatCurrency } from "@/lib/format";
import { convertCurrency } from "@/lib/currency";

export interface CategoryOption {
  id: string;
  name: string;
  type: string;
  color: string;
  icon: string;
}

export interface TransactionRecord {
  id: string;
  title: string;
  merchant?: string | null;
  amount: number;
  currency?: string;
  convertedAmount?: number;
  type: string;
  categoryId?: string | null;
  date: string;
  paymentMethod: string;
  notes?: string | null;
  receiptUrl?: string | null;
  source?: string;
}

interface TransactionModalProps {
  open: boolean;
  onClose: () => void;
  categories: CategoryOption[];
  userCurrency?: string;
  initialData?: Partial<TransactionRecord> | null;
  onSaved: () => void;
}

function TransactionModalForm({
  onClose,
  categories,
  userCurrency = "INR",
  initialData,
  onSaved,
}: Omit<TransactionModalProps, "open">) {
  const isEditing = Boolean(initialData?.id);
  const [title, setTitle] = useState(initialData?.title || "");
  const [merchant, setMerchant] = useState(initialData?.merchant || "");
  const [amount, setAmount] = useState(
    initialData?.amount ? String(initialData.amount) : ""
  );
  const [currency, setCurrency] = useState(
    initialData?.currency || userCurrency
  );
  const [type, setType] = useState<"expense" | "income">(
    initialData?.type === "income" ? "income" : "expense"
  );
  const [categoryId, setCategoryId] = useState(initialData?.categoryId || "");
  const [date, setDate] = useState(() =>
    initialData?.date
      ? new Date(initialData.date).toISOString().slice(0, 10)
      : new Date().toISOString().slice(0, 10)
  );
  const [paymentMethod, setPaymentMethod] = useState(
    initialData?.paymentMethod || "UPI"
  );
  const [notes, setNotes] = useState(initialData?.notes || "");
  const [saving, setSaving] = useState(false);

  const filteredCategories = categories.filter((c) => c.type === type);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const numericAmount = Number(amount);
    if (!title.trim() || !Number.isFinite(numericAmount) || numericAmount <= 0) {
      toast.error("Please enter a valid title and positive amount.");
      return;
    }

    setSaving(true);
    try {
      const endpoint = isEditing
        ? `/api/transactions/${initialData!.id}`
        : "/api/transactions";
      const method = isEditing ? "PATCH" : "POST";

      const res = await fetch(endpoint, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          merchant: merchant.trim() || null,
          amount: numericAmount,
          currency,
          type,
          categoryId: categoryId || null,
          date,
          paymentMethod,
          notes: notes.trim() || null,
          receiptUrl: initialData?.receiptUrl || null,
          source: initialData?.source || "manual",
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Failed to save transaction");
        return;
      }

      toast.success(isEditing ? "Transaction updated" : "Transaction added");
      if (data.budgetAlert) {
        toast.warning(
          `Budget Alert (${data.budgetAlert.level}): ${data.budgetAlert.categoryName} reached ${data.budgetAlert.percentage}% of its monthly limit!`
        );
      }
      onSaved();
      onClose();
    } catch {
      toast.error("Network error saving transaction");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid grid-cols-2 gap-2 rounded-xl bg-muted p-1">
        {(["expense", "income"] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => {
              setType(t);
              setCategoryId("");
            }}
            className={`rounded-lg py-2 text-xs font-semibold capitalize transition cursor-pointer ${
              type === t
                ? "bg-card text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="tx-title">Title</Label>
          <Input
            id="tx-title"
            required
            placeholder="e.g. Swiggy Dinner"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="tx-amount">Amount</Label>
          <div className="flex gap-2">
            <Input
              id="tx-amount"
              type="number"
              step="0.01"
              min="0.01"
              required
              placeholder="0.00"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
            <Select
              aria-label="Transaction currency"
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
              className="w-24 shrink-0"
            >
              {Object.keys(CURRENCY_CONFIG).map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </Select>
          </div>
          {currency !== userCurrency && Number(amount) > 0 && (
            <p className="text-[11px] text-muted-foreground font-mono">
              ≈ {formatCurrency(convertCurrency(Number(amount), currency, userCurrency), userCurrency)} in {userCurrency}
            </p>
          )}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="tx-date">Date</Label>
          <Input
            id="tx-date"
            type="date"
            required
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="tx-category">Category</Label>
          <Select
            id="tx-category"
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
          >
            <option value="">Uncategorized</option>
            {filteredCategories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="tx-method">Payment Method</Label>
          <Select
            id="tx-method"
            value={paymentMethod}
            onChange={(e) => setPaymentMethod(e.target.value)}
          >
            {PAYMENT_METHODS.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </Select>
        </div>

        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="tx-merchant">Merchant (optional)</Label>
          <Input
            id="tx-merchant"
            placeholder="e.g. Swiggy, Amazon, TechCorp"
            value={merchant}
            onChange={(e) => setMerchant(e.target.value)}
          />
        </div>

        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="tx-notes">Notes (optional)</Label>
          <Textarea
            id="tx-notes"
            rows={2}
            placeholder="Any details or memo..."
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>
      </div>

      <div className="flex justify-end gap-2 pt-2">
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={saving}>
          {saving && <Loader2 className="h-4 w-4 animate-spin" />}
          {isEditing ? "Save Changes" : "Add Transaction"}
        </Button>
      </div>
    </form>
  );
}

export function TransactionModal({
  open,
  onClose,
  categories,
  userCurrency = "INR",
  initialData,
  onSaved,
}: TransactionModalProps) {
  const isEditing = Boolean(initialData?.id);
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEditing ? "Edit Transaction" : "Add Transaction"}
      description="Record an expense or income entry with category and payment details."
    >
      {open && (
        <TransactionModalForm
          key={initialData?.id || "new"}
          onClose={onClose}
          categories={categories}
          userCurrency={userCurrency}
          initialData={initialData}
          onSaved={onSaved}
        />
      )}
    </Modal>
  );
}
