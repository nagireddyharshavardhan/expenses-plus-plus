"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Loader2, Plus, Repeat, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/input";
import { Badge, Skeleton } from "@/components/ui/badge";
import { Modal } from "@/components/ui/dialog";
import { PAYMENT_METHODS, formatCurrency, formatDateValue } from "@/lib/format";
import type { CategoryOption } from "@/components/transaction-modal";
import type { AuthenticatedUser } from "@/lib/session";

interface RecurringItem {
  id: string;
  title: string;
  amount: number;
  type: string;
  frequency: string;
  paymentMethod: string;
  isSubscription: boolean;
  nextRunDate: string;
  active: boolean;
  category: CategoryOption | null;
}

export function RecurringClient({ user }: { user: AuthenticatedUser }) {
  const [rules, setRules] = useState<RecurringItem[]>([]);
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);

  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [type, setType] = useState<"expense" | "income">("expense");
  const [frequency, setFrequency] = useState<"daily" | "weekly" | "monthly" | "yearly">("monthly");
  const [categoryId, setCategoryId] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("Card");
  const [isSubscription, setIsSubscription] = useState(true);
  const [nextRunDate, setNextRunDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [saving, setSaving] = useState(false);

  const fetchRecurring = useCallback(async () => {
    const [rRes, cRes] = await Promise.all([
      fetch("/api/recurring"),
      fetch("/api/categories"),
    ]);
    const rJson = rRes.ok ? await rRes.json() : { recurringRules: [] };
    const cJson = cRes.ok ? await cRes.json() : { categories: [] };
    return {
      rules: rJson.recurringRules || [],
      categories: cJson.categories || [],
    };
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const next = await fetchRecurring();
      setRules(next.rules);
      setCategories(next.categories);
    } finally {
      setLoading(false);
    }
  }, [fetchRecurring]);

  useEffect(() => {
    let active = true;
    fetchRecurring()
      .then((next) => {
        if (!active) return;
        setRules(next.rules);
        setCategories(next.categories);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchRecurring]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || Number(amount) <= 0) return;
    setSaving(true);
    try {
      const res = await fetch("/api/recurring", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          amount: Number(amount),
          type,
          frequency,
          categoryId: categoryId || null,
          paymentMethod,
          isSubscription,
          nextRunDate,
        }),
      });
      if (!res.ok) {
        toast.error("Failed creating recurring schedule");
        return;
      }
      toast.success("Recurring bill / subscription added");
      setModalOpen(false);
      setTitle("");
      setAmount("");
      loadData();
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(rule: RecurringItem) {
    const res = await fetch(`/api/recurring/${rule.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ active: !rule.active }),
    });
    if (res.ok) {
      toast.success(rule.active ? "Paused" : "Resumed");
      loadData();
    }
  }

  async function deleteRule(id: string) {
    const res = await fetch(`/api/recurring/${id}`, { method: "DELETE" });
    if (res.ok) {
      toast.success("Recurring rule deleted");
      loadData();
    }
  }

  return (
    <AppShell user={user}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">
              Recurring Bills & Subscriptions
            </h1>
            <p className="text-sm text-muted-foreground">
              Automatically log daily, weekly, monthly, or yearly expenses and subscriptions
            </p>
          </div>
          <Button type="button" size="sm" onClick={() => setModalOpen(true)}>
            <Plus className="h-4 w-4" /> Add Recurring Rule
          </Button>
        </div>

        {loading ? (
          <div className="space-y-3">
            {[1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-20 w-full" />
            ))}
          </div>
        ) : rules.length === 0 ? (
          <Card>
            <CardContent className="p-10 text-center space-y-2">
              <Repeat className="mx-auto h-8 w-8 text-primary" />
              <p className="text-sm font-semibold">No recurring schedules yet</p>
              <p className="text-xs text-muted-foreground">
                Add rent, internet, streaming subscriptions, or recurring salary credits.
              </p>
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-3">
            {rules.map((r) => (
              <Card key={r.id}>
                <CardContent className="p-4 flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm">{r.title}</span>
                      <Badge variant="secondary" className="capitalize">
                        {r.frequency}
                      </Badge>
                      {r.isSubscription && <Badge>Subscription</Badge>}
                      {!r.active && <Badge variant="warning">Paused</Badge>}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {r.category?.name ?? "General"} • Next run:{" "}
                      {formatDateValue(r.nextRunDate, user.dateFormat)} •{" "}
                      {r.paymentMethod}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-sm font-bold tabular-nums">
                      {formatCurrency(r.amount, user.currency)}
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => toggleActive(r)}
                    >
                      {r.active ? "Pause" : "Resume"}
                    </Button>
                    <button
                      type="button"
                      aria-label={`Delete ${r.title}`}
                      onClick={() => deleteRule(r.id)}
                      className="text-muted-foreground hover:text-destructive p-1 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Add Recurring Transaction"
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="r-title">Title</Label>
              <Input
                id="r-title"
                required
                placeholder="e.g. Netflix Ultra HD"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="r-amount">Amount</Label>
              <Input
                id="r-amount"
                type="number"
                min="1"
                step="0.01"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="r-freq">Frequency</Label>
              <Select
                id="r-freq"
                value={frequency}
                onChange={(e) =>
                  setFrequency(
                    e.target.value as "daily" | "weekly" | "monthly" | "yearly"
                  )
                }
              >
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
                <option value="yearly">Yearly</option>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="r-type">Type</Label>
              <Select
                id="r-type"
                value={type}
                onChange={(e) => setType(e.target.value as "expense" | "income")}
              >
                <option value="expense">Expense</option>
                <option value="income">Income</option>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="r-next">Next Run Date</Label>
              <Input
                id="r-next"
                type="date"
                required
                value={nextRunDate}
                onChange={(e) => setNextRunDate(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="r-cat">Category</Label>
              <Select
                id="r-cat"
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
              >
                <option value="">General</option>
                {categories
                  .filter((c) => c.type === type)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="r-method">Payment Method</Label>
              <Select
                id="r-method"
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
          </div>

          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={isSubscription}
              onChange={(e) => setIsSubscription(e.target.checked)}
            />
            Track as recurring subscription
          </label>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="h-4 w-4 animate-spin" />} Save Schedule
            </Button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
