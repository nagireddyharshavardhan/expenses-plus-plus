"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { animate, motion } from "framer-motion";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Camera,
  Landmark,
  Loader2,
  PiggyBank,
  Plus,
  RefreshCw,
  Repeat,
  Sparkles,
  Target,
  TrendingUp,
  Wallet,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";
import { AppShell } from "@/components/app-shell";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge, Progress, Skeleton } from "@/components/ui/badge";
import {
  TransactionModal,
  type CategoryOption,
} from "@/components/transaction-modal";
import { ScanBillModal } from "@/components/scan-bill-modal";
import { OnboardingModal } from "@/components/onboarding-modal";
import { formatCurrency, formatDateValue } from "@/lib/format";
import type { AuthenticatedUser } from "@/lib/session";

interface DashboardPayload {
  month: string;
  cards: {
    totalBalance: number;
    monthlyIncome: number;
    monthlyExpense: number;
    savingsRate: number;
    monthlyNet: number;
  };
  categoryBreakdown: Array<{
    categoryId: string;
    name: string;
    color: string;
    amount: number;
  }>;
  monthlyTrends: Array<{
    month: string;
    label: string;
    income: number;
    expense: number;
  }>;
  budgets: Array<{
    id: string;
    categoryId: string;
    categoryName: string;
    color: string;
    limitAmount: number;
    spentAmount: number;
    percentage: number;
    status: "ok" | "warning" | "exceeded";
  }>;
  goals: Array<{
    id: string;
    title: string;
    targetAmount: number;
    currentAmount: number;
    targetDate: string | null;
    color: string;
    status: string;
  }>;
  upcomingRecurring: Array<{
    id: string;
    title: string;
    amount: number;
    type: string;
    frequency: string;
    nextRunDate: string;
    categoryName: string;
    categoryColor: string;
  }>;
  recentTransactions: Array<{
    id: string;
    title: string;
    merchant: string | null;
    amount: number;
    currency?: string;
    convertedAmount?: number;
    type: string;
    date: string;
    paymentMethod: string;
    source: string;
    receiptUrl: string | null;
    category: { id: string; name: string; color: string } | null;
  }>;
  categories: CategoryOption[];
}

function AnimatedCurrency({
  value,
  currency,
}: {
  value: number;
  currency: string;
}) {
  const [display, setDisplay] = useState(value);

  useEffect(() => {
    const controls = animate(0, value, {
      duration: 0.65,
      ease: "easeOut",
      onUpdate: (latest) => setDisplay(Math.round(latest)),
    });
    return () => controls.stop();
  }, [value]);

  return <>{formatCurrency(display, currency)}</>;
}

export function DashboardClient({ user }: { user: AuthenticatedUser }) {
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [insight, setInsight] = useState<{ summary: string; tips: string[] } | null>(
    null
  );
  const [refreshingInsight, setRefreshingInsight] = useState(false);

  const [txModalOpen, setTxModalOpen] = useState(false);
  const [scanModalOpen, setScanModalOpen] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState(!user.onboarded);

  const loadDashboard = useCallback(async () => {
    try {
      const res = await fetch("/api/dashboard");
      if (res.ok) {
        const json = await res.json();
        setData(json);
      }
    } catch {
      toast.error("Failed to load dashboard metrics");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/dashboard")
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (active && json) setData(json);
      })
      .catch(() => toast.error("Failed to load dashboard metrics"))
      .finally(() => {
        if (active) setLoading(false);
      });

    fetch("/api/ai/insights")
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (active && json?.insight) {
          setInsight({
            summary: json.insight.summary,
            tips: Array.isArray(json.insight.tips) ? json.insight.tips : [],
          });
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, []);

  async function refreshWeeklyInsight() {
    setRefreshingInsight(true);
    try {
      const res = await fetch("/api/ai/insights", { method: "POST" });
      const json = await res.json();
      if (res.ok && json.insight) {
        setInsight({
          summary: json.insight.summary,
          tips: Array.isArray(json.insight.tips) ? json.insight.tips : [],
        });
        toast.success("AI insights refreshed");
      }
    } catch {
      toast.error("Failed refreshing AI insights");
    } finally {
      setRefreshingInsight(false);
    }
  }

  const fmt = (val: number) => formatCurrency(val, user.currency);

  const kpiCards = data
    ? [
        {
          label: "Total Balance",
          rawValue: data.cards.totalBalance,
          isPercent: false,
          sub: "All-time net cashflow",
          icon: Wallet,
          tone: "text-primary bg-primary/10",
        },
        {
          label: "Monthly Income",
          rawValue: data.cards.monthlyIncome,
          isPercent: false,
          sub: data.month,
          icon: ArrowUpRight,
          tone: "text-emerald-500 bg-emerald-500/10",
        },
        {
          label: "Monthly Expenses",
          rawValue: data.cards.monthlyExpense,
          isPercent: false,
          sub: data.month,
          icon: ArrowDownRight,
          tone: "text-rose-500 bg-rose-500/10",
        },
        {
          label: "Savings Rate",
          rawValue: data.cards.savingsRate,
          isPercent: true,
          sub: `Net ${fmt(data.cards.monthlyNet)}`,
          icon: TrendingUp,
          tone: "text-indigo-500 bg-indigo-500/10",
        },
      ]
    : [];

  return (
    <AppShell
      user={user}
      onQuickAdd={() => setTxModalOpen(true)}
      onQuickScan={() => setScanModalOpen(true)}
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">
              Welcome back, {user.name.split(" ")[0]}
            </h1>
            <p className="text-sm text-muted-foreground">
              Your financial overview, category insights, and upcoming bills
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/bank-sync"
              className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 py-2 text-xs font-medium hover:bg-muted"
            >
              <Landmark className="h-3.5 w-3.5 text-primary" /> Sync Bank
            </Link>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setScanModalOpen(true)}
            >
              <Camera className="h-3.5 w-3.5" /> Scan Bill
            </Button>
            <Button type="button" size="sm" onClick={() => setTxModalOpen(true)}>
              <Plus className="h-3.5 w-3.5" /> Add Transaction
            </Button>
          </div>
        </div>

        {/* KPI Cards */}
        {loading ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="h-28 w-full" />
            ))}
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {kpiCards.map((card, i) => (
              <motion.div
                key={card.label}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                whileHover={{ y: -3 }}
                transition={{ delay: i * 0.06, duration: 0.25 }}
              >
                <Card className="transition-shadow hover:shadow-md">
                  <CardContent className="p-5 flex items-start justify-between">
                    <div className="space-y-1">
                      <p className="text-xs font-medium text-muted-foreground">
                        {card.label}
                      </p>
                      <p className="text-2xl font-bold font-mono tabular-nums">
                        {card.isPercent ? (
                          `${card.rawValue}%`
                        ) : (
                          <AnimatedCurrency
                            value={card.rawValue}
                            currency={user.currency}
                          />
                        )}
                      </p>
                      <p className="text-xs text-muted-foreground">{card.sub}</p>
                    </div>
                    <span
                      className={`flex h-10 w-10 items-center justify-center rounded-xl ${card.tone}`}
                    >
                      <card.icon className="h-5 w-5" />
                    </span>
                  </CardContent>
                </Card>
              </motion.div>
            ))}
          </div>
        )}

        {/* AI Weekly Insights Card */}
        <Card className="border-primary/25 bg-gradient-to-br from-primary/5 via-card to-card">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-primary/15 text-primary">
                <Sparkles className="h-4 w-4" />
              </span>
              <div>
                <CardTitle className="text-base">AI Weekly Insights</CardTitle>
                <CardDescription>
                  Automated tips based on your recent spending patterns
                </CardDescription>
              </div>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={refreshWeeklyInsight}
              disabled={refreshingInsight}
            >
              {refreshingInsight ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              Refresh
            </Button>
          </CardHeader>
          <CardContent className="space-y-3 pt-2">
            {insight ? (
              <>
                <p className="text-sm font-medium">{insight.summary}</p>
                <ul className="grid gap-2 sm:grid-cols-3">
                  {insight.tips.map((tip, idx) => (
                    <li
                      key={idx}
                      className="rounded-xl border border-border bg-background/70 p-3 text-xs text-muted-foreground leading-relaxed"
                    >
                      {tip}
                    </li>
                  ))}
                </ul>
                <p className="text-[11px] text-muted-foreground">
                  Informational only — not professional financial advice.
                </p>
              </>
            ) : (
              <Skeleton className="h-16 w-full" />
            )}
          </CardContent>
        </Card>

        {/* Charts Row */}
        <div className="grid gap-5 lg:grid-cols-5">
          <Card className="lg:col-span-3">
            <CardHeader>
              <CardTitle>Income vs Expense Trends</CardTitle>
              <CardDescription>Last 6 months comparison</CardDescription>
            </CardHeader>
            <CardContent className="h-72">
              {data ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.monthlyTrends}>
                    <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                    <XAxis dataKey="label" fontSize={12} />
                    <YAxis fontSize={12} />
                    <Tooltip
                      formatter={(val: unknown) => fmt(Number(val))}
                      contentStyle={{
                        borderRadius: "12px",
                        border: "1px solid var(--border)",
                        background: "var(--card)",
                      }}
                    />
                    <Legend />
                    <Bar
                      dataKey="income"
                      name="Income"
                      fill="#10b981"
                      radius={[6, 6, 0, 0]}
                    />
                    <Bar
                      dataKey="expense"
                      name="Expenses"
                      fill="#f97316"
                      radius={[6, 6, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <Skeleton className="h-full w-full" />
              )}
            </CardContent>
          </Card>

          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle>Spending by Category</CardTitle>
              <CardDescription>This month&apos;s expense breakdown</CardDescription>
            </CardHeader>
            <CardContent className="h-72 flex flex-col">
              {data && data.categoryBreakdown.length > 0 ? (
                <div className="flex-1 min-h-0 flex flex-col">
                  <div className="h-44">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={data.categoryBreakdown}
                          dataKey="amount"
                          nameKey="name"
                          innerRadius={45}
                          outerRadius={72}
                          paddingAngle={3}
                        >
                          {data.categoryBreakdown.map((entry) => (
                            <Cell key={entry.categoryId} fill={entry.color} />
                          ))}
                        </Pie>
                        <Tooltip formatter={(val: unknown) => fmt(Number(val))} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="space-y-1.5 overflow-y-auto pt-2 text-xs">
                    {data.categoryBreakdown.slice(0, 4).map((c) => (
                      <div key={c.categoryId} className="flex items-center justify-between">
                        <span className="flex items-center gap-2 truncate">
                          <span
                            className="h-2.5 w-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: c.color }}
                          />
                          <span className="truncate">{c.name}</span>
                        </span>
                        <span className="font-mono font-medium tabular-nums">
                          {fmt(c.amount)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center text-center text-xs text-muted-foreground">
                  No expenses logged this month yet.
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Bottom Widgets Grid */}
        <div className="grid gap-5 lg:grid-cols-3">
          {/* Recent Transactions */}
          <Card className="lg:col-span-1">
            <CardHeader className="flex flex-row items-center justify-between space-y-0">
              <div>
                <CardTitle>Recent Activity</CardTitle>
                <CardDescription>Latest recorded entries</CardDescription>
              </div>
              <Link
                href="/transactions"
                className="text-xs font-medium text-primary hover:underline"
              >
                View all
              </Link>
            </CardHeader>
            <CardContent className="space-y-3">
              {data?.recentTransactions.length ? (
                data.recentTransactions.slice(0, 5).map((tx) => (
                  <div
                    key={tx.id}
                    className="flex items-center justify-between gap-2 text-sm"
                  >
                    <div className="min-w-0">
                      <p className="font-medium truncate">{tx.title}</p>
                      <p className="text-xs text-muted-foreground">
                        {tx.category?.name ?? "Uncategorized"} •{" "}
                        {formatDateValue(tx.date, user.dateFormat)}
                      </p>
                    </div>
                    <span
                      className={`font-mono text-xs font-semibold tabular-nums shrink-0 text-right ${
                        tx.type === "income"
                          ? "text-emerald-500"
                          : "text-foreground"
                      }`}
                    >
                      <div>
                        {tx.type === "income" ? "+" : "-"}
                        {formatCurrency(tx.amount, tx.currency || user.currency)}
                      </div>
                      {tx.currency &&
                        tx.currency !== user.currency &&
                        tx.convertedAmount != null && (
                          <div className="text-[10px] font-normal text-muted-foreground">
                            ≈ {formatCurrency(tx.convertedAmount, user.currency)}
                          </div>
                        )}
                    </span>
                  </div>
                ))
              ) : (
                <p className="text-xs text-muted-foreground py-4 text-center">
                  No recent transactions yet.
                </p>
              )}
            </CardContent>
          </Card>

          {/* Budget Status */}
          <Card className="lg:col-span-1">
            <CardHeader className="flex flex-row items-center justify-between space-y-0">
              <div>
                <CardTitle className="flex items-center gap-1.5">
                  <PiggyBank className="h-4 w-4 text-primary" /> Monthly Budgets
                </CardTitle>
                <CardDescription>Alerts at 80% & 100%</CardDescription>
              </div>
              <Link
                href="/budgets"
                className="text-xs font-medium text-primary hover:underline"
              >
                Manage
              </Link>
            </CardHeader>
            <CardContent className="space-y-3.5">
              {data?.budgets.length ? (
                data.budgets.slice(0, 4).map((b) => (
                  <div key={b.id} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium flex items-center gap-1.5">
                        {b.categoryName}
                        {b.status !== "ok" && (
                          <AlertTriangle
                            className={`h-3.5 w-3.5 ${
                              b.status === "exceeded"
                                ? "text-red-500"
                                : "text-amber-500"
                            }`}
                          />
                        )}
                      </span>
                      <span className="font-mono tabular-nums text-muted-foreground">
                        {fmt(b.spentAmount)} / {fmt(b.limitAmount)} ({b.percentage}%)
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
                  </div>
                ))
              ) : (
                <p className="text-xs text-muted-foreground py-4 text-center">
                  No budgets set for this month.
                </p>
              )}
            </CardContent>
          </Card>

          {/* Goals + Upcoming Recurring */}
          <Card className="lg:col-span-1">
            <CardHeader className="flex flex-row items-center justify-between space-y-0">
              <div>
                <CardTitle className="flex items-center gap-1.5">
                  <Target className="h-4 w-4 text-primary" /> Goals & Bills
                </CardTitle>
                <CardDescription>Savings & upcoming renewals</CardDescription>
              </div>
              <Link
                href="/goals"
                className="text-xs font-medium text-primary hover:underline"
              >
                All goals
              </Link>
            </CardHeader>
            <CardContent className="space-y-4">
              {data?.goals.slice(0, 2).map((g) => {
                const pct =
                  g.targetAmount > 0
                    ? Math.round((g.currentAmount / g.targetAmount) * 100)
                    : 0;
                return (
                  <div key={g.id} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium">{g.title}</span>
                      <span className="font-mono tabular-nums text-muted-foreground">
                        {pct}%
                      </span>
                    </div>
                    <Progress value={pct} />
                  </div>
                );
              })}

              <div className="border-t border-border pt-3 space-y-2">
                <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
                  <span className="flex items-center gap-1">
                    <Repeat className="h-3.5 w-3.5" /> Upcoming Bills
                  </span>
                  <Link href="/recurring" className="text-primary hover:underline">
                    Manage
                  </Link>
                </div>
                {data?.upcomingRecurring.length ? (
                  data.upcomingRecurring.slice(0, 3).map((r) => (
                    <div
                      key={r.id}
                      className="flex items-center justify-between text-xs"
                    >
                      <span className="truncate">
                        {r.title}{" "}
                        <Badge variant="secondary" className="ml-1 text-[10px]">
                          {r.frequency}
                        </Badge>
                      </span>
                      <span className="font-mono font-medium tabular-nums">
                        {fmt(r.amount)}
                      </span>
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-muted-foreground">
                    No recurring rules scheduled.
                  </p>
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      <TransactionModal
        open={txModalOpen}
        onClose={() => setTxModalOpen(false)}
        categories={data?.categories || []}
        userCurrency={user.currency}
        onSaved={loadDashboard}
      />

      <ScanBillModal
        open={scanModalOpen}
        onClose={() => setScanModalOpen(false)}
        categories={data?.categories || []}
        currency={user.currency}
        onSaved={loadDashboard}
      />

      <OnboardingModal
        open={onboardingOpen}
        categories={data?.categories || []}
        initialCurrency={user.currency}
        initialDateFormat={user.dateFormat}
        onCompleted={() => {
          setOnboardingOpen(false);
          loadDashboard();
        }}
      />
    </AppShell>
  );
}
