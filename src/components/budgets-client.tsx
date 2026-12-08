"use client";

import React, { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/input";
import { Badge, Progress, Skeleton } from "@/components/ui/badge";
import { Modal } from "@/components/ui/dialog";
import { formatCurrency, getMonthKey } from "@/lib/format";
import type { CategoryOption } from "@/components/transaction-modal";
import type { AuthenticatedUser } from "@/lib/session";

interface BudgetItem {
  id: string;
  categoryId: string;
  month: string;
  limitAmount: number;
  spentAmount: number;
  percentage: number;
  status: "ok" | "warning" | "exceeded";
  category: CategoryOption;
}

export function BudgetsClient({ user }: { user: AuthenticatedUser }) {
  const [month, setMonth] = useState(() => getMonthKey(new Date()));
  const [budgets, setBudgets] = useState<BudgetItem[]>([]);
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [categoryId, setCategoryId] = useState("");
  const [limitAmount, setLimitAmount] = useState("");
  const [saving, setSaving] = useState(false);

  const fetchBudgets = useCallback(async () => {
    const [bRes, cRes] = await Promise.all([
      fetch(`/api/budgets?month=${month}`),
      fetch("/api/categories"),
    ]);
    const bJson = bRes.ok ? await bRes.json() : { budgets: [] };
    const cJson = cRes.ok ? await cRes.json() : { categories: [] };
    return {
      budgets: bJson.budgets || [],
      categories: (cJson.categories || []).filter(
        (c: CategoryOption) => c.type === "expense"
      ),
    };
  }, [month]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const next = await fetchBudgets();
      setBudgets(next.budgets);
      setCategories(next.categories);
    } finally {
      setLoading(false);
    }
  }, [fetchBudgets]);

  useEffect(() => {
    let active = true;
    fetchBudgets()
      .then((next) => {
        if (!active) return;
        setBudgets(next.budgets);
        setCategories(next.categories);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchBudgets]);

  async function saveBudget(e: React.FormEvent) {
    e.preventDefault();
    if (!categoryId || Number(limitAmount) <= 0) {
      toast.error("Choose a category and positive budget limit");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/budgets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          categoryId,
          month,
          limitAmount: Number(limitAmount),
        }),
      });
      if (!res.ok) {
        const err = await res.json();
        toast.error(err.error || "Failed to save budget");
        return;
      }
      toast.success("Monthly budget saved");
      setModalOpen(false);
      setLimitAmount("");
      loadData();
    } finally {
      setSaving(false);
    }
  }

  async function deleteBudget(id: string) {
    const res = await fetch(`/api/budgets/${id}`, { method: "DELETE" });
    if (res.ok) {
      toast.success("Budget removed");
      loadData();
    }
  }

  return (
    <AppShell user={user}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Monthly Budgets</h1>
            <p className="text-sm text-muted-foreground">
              Track category limits with automatic 80% warning and 100% cap alerts
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Input
              type="month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              className="w-40"
            />
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setCategoryId(categories[0]?.id || "");
                setModalOpen(true);
              }}
            >
              <Plus className="h-4 w-4" /> Set Budget
            </Button>
          </div>
        </div>

        {loading ? (
          <div className="grid gap-4 sm:grid-cols-2">
            {[1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="h-36 w-full" />
            ))}
          </div>
        ) : budgets.length === 0 ? (
          <Card>
            <CardContent className="p-10 text-center space-y-2">
              <p className="text-sm font-semibold">No budgets configured for {month}</p>
              <p className="text-xs text-muted-foreground">
                Create a monthly budget per expense category to monitor spending velocity.
              </p>
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {budgets.map((b) => (
              <Card key={b.id}>
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                  <div className="flex items-center gap-2">
                    <span
                      className="h-3 w-3 rounded-full"
                      style={{ backgroundColor: b.category.color }}
                    />
                    <CardTitle>{b.category.name}</CardTitle>
                  </div>
                  <div className="flex items-center gap-2">
                    {b.status === "exceeded" && (
                      <Badge variant="destructive">
                        <AlertTriangle className="h-3 w-3 mr-1" /> 100%+ Exceeded
                      </Badge>
                    )}
                    {b.status === "warning" && (
                      <Badge variant="warning">
                        <AlertTriangle className="h-3 w-3 mr-1" /> 80%+ Warning
                      </Badge>
                    )}
                    <button
                      type="button"
                      aria-label={`Delete ${b.category.name} budget`}
                      onClick={() => deleteBudget(b.id)}
                      className="text-muted-foreground hover:text-destructive cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3 pt-2">
                  <div className="flex items-baseline justify-between text-sm">
                    <span className="font-mono font-bold tabular-nums">
                      {formatCurrency(b.spentAmount, user.currency)}
                    </span>
                    <span className="text-xs text-muted-foreground font-mono tabular-nums">
                      of {formatCurrency(b.limitAmount, user.currency)} ({b.percentage}%)
                    </span>
                  </div>
                  <Progress
                    value={b.percentage}
                    indicatorClassName={
                      b.status === "exceeded"
                        ? "bg-red-500"
                        : b.status === "warning"
                          ? "bg-amber-500"
                          : "bg-primary"
                    }
                  />
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={`Set Monthly Budget (${month})`}
        description="Alerts trigger automatically when spending reaches 80% and 100%."
      >
        <form onSubmit={saveBudget} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="b-cat">Expense Category</Label>
            <Select
              id="b-cat"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="b-limit">Monthly Limit ({user.currency})</Label>
            <Input
              id="b-limit"
              type="number"
              min="1"
              step="1"
              required
              value={limitAmount}
              onChange={(e) => setLimitAmount(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              Save Budget
            </Button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
