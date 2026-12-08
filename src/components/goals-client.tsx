"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Calendar, CheckCircle2, Loader2, Plus, Target, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { Badge, Progress, Skeleton } from "@/components/ui/badge";
import { Modal } from "@/components/ui/dialog";
import { formatCurrency, formatDateValue } from "@/lib/format";
import type { AuthenticatedUser } from "@/lib/session";

interface GoalItem {
  id: string;
  title: string;
  targetAmount: number;
  currentAmount: number;
  targetDate: string | null;
  color: string;
  status: string;
  contributions: Array<{
    id: string;
    amount: number;
    note: string | null;
    date: string;
  }>;
}

export function GoalsClient({ user }: { user: AuthenticatedUser }) {
  const [goals, setGoals] = useState<GoalItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [createOpen, setCreateOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [targetAmount, setTargetAmount] = useState("");
  const [currentAmount, setCurrentAmount] = useState("0");
  const [targetDate, setTargetDate] = useState("");
  const [saving, setSaving] = useState(false);

  const [contribGoal, setContribGoal] = useState<GoalItem | null>(null);
  const [contribAmount, setContribAmount] = useState("");
  const [contribNote, setContribNote] = useState("");

  const loadGoals = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/goals");
      if (res.ok) {
        const json = await res.json();
        setGoals(json.goals || []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/goals")
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (active && json) setGoals(json.goals || []);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleCreateGoal(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || Number(targetAmount) <= 0) return;
    setSaving(true);
    try {
      const res = await fetch("/api/goals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          targetAmount: Number(targetAmount),
          currentAmount: Number(currentAmount) || 0,
          targetDate: targetDate || null,
        }),
      });
      if (!res.ok) {
        const err = await res.json();
        toast.error(err.error || "Failed creating goal");
        return;
      }
      toast.success("Savings goal created");
      setCreateOpen(false);
      setTitle("");
      setTargetAmount("");
      setCurrentAmount("0");
      setTargetDate("");
      loadGoals();
    } finally {
      setSaving(false);
    }
  }

  async function handleContribute(e: React.FormEvent) {
    e.preventDefault();
    if (!contribGoal || Number(contribAmount) <= 0) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/goals/${contribGoal.id}/contribute`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: Number(contribAmount),
          note: contribNote.trim() || null,
        }),
      });
      if (!res.ok) {
        toast.error("Failed recording contribution");
        return;
      }
      toast.success("Contribution added!");
      setContribGoal(null);
      setContribAmount("");
      setContribNote("");
      loadGoals();
    } finally {
      setSaving(false);
    }
  }

  async function deleteGoal(id: string) {
    const res = await fetch(`/api/goals/${id}`, { method: "DELETE" });
    if (res.ok) {
      toast.success("Goal deleted");
      loadGoals();
    }
  }

  return (
    <AppShell user={user}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Savings Goals</h1>
            <p className="text-sm text-muted-foreground">
              Track milestones like laptops, emergency funds, or vacations with contribution history
            </p>
          </div>
          <Button type="button" size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" /> New Goal
          </Button>
        </div>

        {loading ? (
          <div className="grid gap-4 sm:grid-cols-2">
            {[1, 2].map((i) => (
              <Skeleton key={i} className="h-48 w-full" />
            ))}
          </div>
        ) : goals.length === 0 ? (
          <Card>
            <CardContent className="p-10 text-center space-y-2">
              <Target className="mx-auto h-8 w-8 text-primary" />
              <p className="text-sm font-semibold">No savings goals yet</p>
              <p className="text-xs text-muted-foreground">
                Create a goal (e.g. &quot;Laptop - {formatCurrency(60000, user.currency)} by December&quot;) to track progress.
              </p>
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-5 lg:grid-cols-2">
            {goals.map((g) => {
              const pct =
                g.targetAmount > 0
                  ? Math.min(100, Math.round((g.currentAmount / g.targetAmount) * 100))
                  : 0;
              return (
                <Card key={g.id}>
                  <CardHeader className="flex flex-row items-center justify-between space-y-0">
                    <div className="space-y-1">
                      <CardTitle className="flex items-center gap-2">
                        {g.title}
                        {g.status === "completed" && (
                          <Badge>
                            <CheckCircle2 className="h-3 w-3 mr-1" /> Completed
                          </Badge>
                        )}
                      </CardTitle>
                      {g.targetDate && (
                        <p className="text-xs text-muted-foreground flex items-center gap-1">
                          <Calendar className="h-3 w-3" /> Target:{" "}
                          {formatDateValue(g.targetDate, user.dateFormat)}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setContribGoal(g)}
                      >
                        + Contribute
                      </Button>
                      <button
                        type="button"
                        aria-label={`Delete ${g.title}`}
                        onClick={() => deleteGoal(g.id)}
                        className="text-muted-foreground hover:text-destructive p-1 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="space-y-1.5">
                      <div className="flex justify-between text-xs">
                        <span className="font-mono font-semibold tabular-nums">
                          {formatCurrency(g.currentAmount, user.currency)} saved
                        </span>
                        <span className="font-mono text-muted-foreground tabular-nums">
                          Target {formatCurrency(g.targetAmount, user.currency)} ({pct}%)
                        </span>
                      </div>
                      <Progress value={pct} />
                    </div>

                    {g.contributions.length > 0 && (
                      <div className="border-t border-border pt-3 space-y-1.5">
                        <p className="text-xs font-semibold text-muted-foreground">
                          Recent Contributions
                        </p>
                        {g.contributions.slice(0, 4).map((c) => (
                          <div
                            key={c.id}
                            className="flex items-center justify-between text-xs"
                          >
                            <span className="text-muted-foreground truncate">
                              {formatDateValue(c.date, user.dateFormat)}
                              {c.note ? ` • ${c.note}` : ""}
                            </span>
                            <span className="font-mono font-medium text-emerald-500 tabular-nums">
                              +{formatCurrency(c.amount, user.currency)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </div>

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Savings Goal"
        description="Set a financial target and optional deadline."
      >
        <form onSubmit={handleCreateGoal} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="g-title">Goal Title</Label>
            <Input
              id="g-title"
              required
              placeholder="e.g. Laptop"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="g-target">Target Amount</Label>
              <Input
                id="g-target"
                type="number"
                min="1"
                required
                value={targetAmount}
                onChange={(e) => setTargetAmount(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="g-current">Initial Saved</Label>
              <Input
                id="g-current"
                type="number"
                min="0"
                value={currentAmount}
                onChange={(e) => setCurrentAmount(e.target.value)}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="g-date">Target Date (optional)</Label>
            <Input
              id="g-date"
              type="date"
              value={targetDate}
              onChange={(e) => setTargetDate(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="h-4 w-4 animate-spin" />} Create Goal
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(contribGoal)}
        onClose={() => setContribGoal(null)}
        title={`Contribute to ${contribGoal?.title || ""}`}
      >
        <form onSubmit={handleContribute} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="c-amt">Amount ({user.currency})</Label>
            <Input
              id="c-amt"
              type="number"
              min="1"
              step="0.01"
              required
              value={contribAmount}
              onChange={(e) => setContribAmount(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="c-note">Note (optional)</Label>
            <Input
              id="c-note"
              placeholder="e.g. Monthly transfer"
              value={contribNote}
              onChange={(e) => setContribNote(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setContribGoal(null)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="h-4 w-4 animate-spin" />} Add Contribution
            </Button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
