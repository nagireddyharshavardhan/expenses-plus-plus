"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Pencil,
  Plus,
  Search,
  Tags,
  Trash2,
  Upload,
} from "lucide-react";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { toast } from "sonner";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { Badge, Skeleton } from "@/components/ui/badge";
import { Modal } from "@/components/ui/dialog";
import {
  TransactionModal,
  type CategoryOption,
  type TransactionRecord,
} from "@/components/transaction-modal";
import { ScanBillModal } from "@/components/scan-bill-modal";
import { formatCurrency, formatDateValue } from "@/lib/format";
import type { AuthenticatedUser } from "@/lib/session";

interface TransactionWithCat extends TransactionRecord {
  category?: CategoryOption | null;
}

export function TransactionsClient({ user }: { user: AuthenticatedUser }) {
  const [items, setItems] = useState<TransactionWithCat[]>([]);
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState("");
  const [categoryId, setCategoryId] = useState("all");
  const [type, setType] = useState("all");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [minAmount, setMinAmount] = useState("");
  const [maxAmount, setMaxAmount] = useState("");
  const [sortBy, setSortBy] = useState("date");
  const [sortOrder, setSortOrder] = useState<"desc" | "asc">("desc");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  const [txModalOpen, setTxModalOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<TransactionWithCat | null>(null);
  const [scanModalOpen, setScanModalOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<TransactionWithCat | null>(
    null
  );

  // Category manager modal
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [newCatName, setNewCatName] = useState("");
  const [newCatType, setNewCatType] = useState<"expense" | "income">("expense");
  const [newCatColor, setNewCatColor] = useState("#6366f1");

  // CSV Import modal
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [csvText, setCsvText] = useState("");

  const buildTxParams = useCallback(() => {
    const params = new URLSearchParams({
      page: String(page),
      pageSize: "15",
      sortBy,
      sortOrder,
    });
    if (search.trim()) params.set("search", search.trim());
    if (categoryId !== "all") params.set("categoryId", categoryId);
    if (type !== "all") params.set("type", type);
    if (startDate) params.set("startDate", startDate);
    if (endDate) params.set("endDate", endDate);
    if (minAmount) params.set("minAmount", minAmount);
    if (maxAmount) params.set("maxAmount", maxAmount);
    return params.toString();
  }, [
    page,
    sortBy,
    sortOrder,
    search,
    categoryId,
    type,
    startDate,
    endDate,
    minAmount,
    maxAmount,
  ]);

  const loadCategories = useCallback(async () => {
    const res = await fetch("/api/categories");
    if (res.ok) {
      const json = await res.json();
      setCategories(json.categories || []);
    }
  }, []);

  const loadTransactions = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/transactions?${buildTxParams()}`);
      if (res.ok) {
        const json = await res.json();
        setItems(json.transactions || []);
        setTotalPages(json.pagination?.totalPages || 1);
        setTotalCount(json.pagination?.total || 0);
      }
    } catch {
      toast.error("Failed loading transactions");
    } finally {
      setLoading(false);
    }
  }, [buildTxParams]);

  useEffect(() => {
    let active = true;
    fetch("/api/categories")
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (active && json) setCategories(json.categories || []);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    fetch(`/api/transactions?${buildTxParams()}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (!active || !json) return;
        setItems(json.transactions || []);
        setTotalPages(json.pagination?.totalPages || 1);
        setTotalCount(json.pagination?.total || 0);
      })
      .catch(() => toast.error("Failed loading transactions"))
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [buildTxParams]);

  async function confirmDelete() {
    if (!deleteTarget) return;
    const res = await fetch(`/api/transactions/${deleteTarget.id}`, {
      method: "DELETE",
    });
    if (res.ok) {
      toast.success("Transaction deleted");
      setDeleteTarget(null);
      loadTransactions();
    } else {
      toast.error("Could not delete transaction");
    }
  }

  async function exportPdf() {
    try {
      const res = await fetch("/api/export?format=json");
      const json = await res.json();
      const doc = new jsPDF();
      doc.setFontSize(16);
      doc.text("Expense++ Transaction Report", 14, 18);
      doc.setFontSize(10);
      doc.text(
        `Account: ${json.userName} | Currency: ${json.currency} | Generated: ${new Date().toLocaleDateString()}`,
        14,
        25
      );
      autoTable(doc, {
        startY: 32,
        head: [["Date", "Title", "Category", "Type", "Amount", "Method"]],
        body: (json.transactions || []).map(
          (t: {
            date: string;
            title: string;
            category: string;
            type: string;
            amount: number;
            paymentMethod: string;
          }) => [
            t.date,
            t.title,
            t.category,
            t.type,
            `${t.amount}`,
            t.paymentMethod,
          ]
        ),
      });
      doc.save(`expense-plus-report-${new Date().toISOString().slice(0, 10)}.pdf`);
      toast.success("PDF report downloaded");
    } catch {
      toast.error("Failed generating PDF");
    }
  }

  async function handleCreateCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!newCatName.trim()) return;
    const res = await fetch("/api/categories", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: newCatName.trim(),
        type: newCatType,
        color: newCatColor,
        icon: "tag",
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      toast.error(json.error || "Could not create category");
      return;
    }
    toast.success("Category created");
    setNewCatName("");
    loadCategories();
  }

  async function handleCsvImport(e: React.FormEvent) {
    e.preventDefault();
    if (!csvText.trim()) {
      toast.error("Paste CSV data or select a CSV file.");
      return;
    }
    const res = await fetch("/api/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ csvText, skipDuplicates: true }),
    });
    const json = await res.json();
    if (!res.ok) {
      toast.error(json.error || "CSV import failed");
      return;
    }
    toast.success(
      `Imported ${json.importedCount} transactions (${json.skippedDuplicates} duplicates skipped).`
    );
    setCsvText("");
    setImportModalOpen(false);
    loadTransactions();
  }

  return (
    <AppShell
      user={user}
      onQuickAdd={() => {
        setEditingTx(null);
        setTxModalOpen(true);
      }}
      onQuickScan={() => setScanModalOpen(true)}
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Transactions</h1>
            <p className="text-sm text-muted-foreground">
              {totalCount} recorded entries across all accounts and receipts
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setCatModalOpen(true)}
            >
              <Tags className="h-3.5 w-3.5" /> Categories
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setImportModalOpen(true)}
            >
              <Upload className="h-3.5 w-3.5" /> Import CSV
            </Button>
            <a
              href="/api/export?format=csv"
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 h-8 text-xs font-medium hover:bg-muted"
            >
              <Download className="h-3.5 w-3.5" /> CSV
            </a>
            <Button type="button" variant="outline" size="sm" onClick={exportPdf}>
              <FileText className="h-3.5 w-3.5" /> PDF
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setScanModalOpen(true)}
            >
              <Camera className="h-3.5 w-3.5" /> Scan Bill
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setEditingTx(null);
                setTxModalOpen(true);
              }}
            >
              <Plus className="h-3.5 w-3.5" /> Add
            </Button>
          </div>
        </div>

        {/* Filters */}
        <Card>
          <CardContent className="p-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
            <div className="relative lg:col-span-2">
              <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search title, merchant, notes..."
                className="pl-9"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
              />
            </div>

            <Select
              aria-label="Filter by category"
              value={categoryId}
              onChange={(e) => {
                setCategoryId(e.target.value);
                setPage(1);
              }}
            >
              <option value="all">All Categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>

            <Select
              aria-label="Filter by type"
              value={type}
              onChange={(e) => {
                setType(e.target.value);
                setPage(1);
              }}
            >
              <option value="all">All Types</option>
              <option value="expense">Expenses</option>
              <option value="income">Income</option>
            </Select>

            <Input
              type="date"
              aria-label="Start date"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                setPage(1);
              }}
            />
            <Input
              type="date"
              aria-label="End date"
              value={endDate}
              onChange={(e) => {
                setEndDate(e.target.value);
                setPage(1);
              }}
            />

            <Input
              type="number"
              placeholder="Min amount"
              value={minAmount}
              onChange={(e) => {
                setMinAmount(e.target.value);
                setPage(1);
              }}
            />
            <Input
              type="number"
              placeholder="Max amount"
              value={maxAmount}
              onChange={(e) => {
                setMaxAmount(e.target.value);
                setPage(1);
              }}
            />

            <Select
              aria-label="Sort by"
              value={`${sortBy}:${sortOrder}`}
              onChange={(e) => {
                const [f, o] = e.target.value.split(":");
                setSortBy(f);
                setSortOrder(o as "asc" | "desc");
              }}
            >
              <option value="date:desc">Newest first</option>
              <option value="date:asc">Oldest first</option>
              <option value="amount:desc">Highest amount</option>
              <option value="amount:asc">Lowest amount</option>
              <option value="title:asc">Title A–Z</option>
            </Select>
          </CardContent>
        </Card>

        {/* Table / List */}
        <Card>
          <CardContent className="p-0 overflow-x-auto">
            {loading ? (
              <div className="p-5 space-y-3">
                {[1, 2, 3, 4, 5].map((i) => (
                  <Skeleton key={i} className="h-12 w-full" />
                ))}
              </div>
            ) : items.length === 0 ? (
              <div className="p-12 text-center space-y-3">
                <p className="text-sm font-medium">No transactions match your filters</p>
                <p className="text-xs text-muted-foreground">
                  Try clearing filters or add a new transaction.
                </p>
              </div>
            ) : (
              <table className="w-full text-sm">
                <thead className="border-b border-border bg-muted/40 text-xs text-muted-foreground">
                  <tr>
                    <th className="py-3 px-4 text-left font-medium">Date</th>
                    <th className="py-3 px-4 text-left font-medium">Title</th>
                    <th className="py-3 px-4 text-left font-medium">Category</th>
                    <th className="py-3 px-4 text-left font-medium">Method</th>
                    <th className="py-3 px-4 text-right font-medium">Amount</th>
                    <th className="py-3 px-4 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {items.map((tx) => (
                    <tr key={tx.id} className="hover:bg-muted/30 transition">
                      <td className="py-3 px-4 whitespace-nowrap text-xs text-muted-foreground">
                        {formatDateValue(tx.date, user.dateFormat)}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium">{tx.title}</div>
                        <div className="text-xs text-muted-foreground flex items-center gap-2">
                          {tx.merchant && <span>{tx.merchant}</span>}
                          {tx.source && tx.source !== "manual" && (
                            <Badge variant="secondary" className="text-[10px]">
                              {tx.source}
                            </Badge>
                          )}
                          {tx.receiptUrl && (
                            <a
                              href={`/api/receipts/file?key=${encodeURIComponent(tx.receiptUrl)}`}
                              target="_blank"
                              rel="noreferrer"
                              className="text-primary hover:underline"
                            >
                              Receipt
                            </a>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        {tx.category ? (
                          <span className="inline-flex items-center gap-1.5 text-xs">
                            <span
                              className="h-2 w-2 rounded-full"
                              style={{ backgroundColor: tx.category.color }}
                            />
                            {tx.category.name}
                          </span>
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            Uncategorized
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs text-muted-foreground">
                        {tx.paymentMethod}
                      </td>
                      <td
                        className={`py-3 px-4 text-right font-mono font-semibold tabular-nums ${
                          tx.type === "income" ? "text-emerald-500" : ""
                        }`}
                      >
                        <div>
                          {tx.type === "income" ? "+" : "-"}
                          {formatCurrency(tx.amount, tx.currency || user.currency)}
                        </div>
                        {tx.currency &&
                          tx.currency !== user.currency &&
                          tx.convertedAmount != null && (
                            <div className="text-[11px] font-normal text-muted-foreground">
                              ≈ {formatCurrency(tx.convertedAmount, user.currency)}
                            </div>
                          )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex gap-1">
                          <button
                            type="button"
                            aria-label={`Edit ${tx.title}`}
                            onClick={() => {
                              setEditingTx(tx);
                              setTxModalOpen(true);
                            }}
                            className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete ${tx.title}`}
                            onClick={() => setDeleteTarget(tx)}
                            className="rounded-lg p-1.5 text-muted-foreground hover:bg-red-500/10 hover:text-red-500 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </CardContent>
        </Card>

        {totalPages > 1 && (
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>
              Page {page} of {totalPages}
            </span>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
              >
                <ChevronLeft className="h-4 w-4" /> Prev
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        )}
      </div>

      <TransactionModal
        open={txModalOpen}
        onClose={() => setTxModalOpen(false)}
        categories={categories}
        userCurrency={user.currency}
        initialData={editingTx}
        onSaved={loadTransactions}
      />

      <ScanBillModal
        open={scanModalOpen}
        onClose={() => setScanModalOpen(false)}
        categories={categories}
        currency={user.currency}
        onSaved={loadTransactions}
      />

      {/* Delete confirmation */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Delete Transaction"
        description="This action cannot be undone."
      >
        <div className="space-y-4">
          <p className="text-sm">
            Delete <strong>{deleteTarget?.title}</strong> (
            {deleteTarget ? formatCurrency(deleteTarget.amount, user.currency) : ""})?
          </p>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeleteTarget(null)}
            >
              Cancel
            </Button>
            <Button type="button" variant="destructive" onClick={confirmDelete}>
              Delete
            </Button>
          </div>
        </div>
      </Modal>

      {/* Custom Categories Modal */}
      <Modal
        open={catModalOpen}
        onClose={() => setCatModalOpen(false)}
        title="Manage Categories"
        description="Create custom categories with colors alongside your defaults."
      >
        <div className="space-y-4">
          <form onSubmit={handleCreateCategory} className="grid gap-2 sm:grid-cols-4">
            <Input
              placeholder="Category name"
              className="sm:col-span-2"
              value={newCatName}
              onChange={(e) => setNewCatName(e.target.value)}
            />
            <Select
              value={newCatType}
              onChange={(e) => setNewCatType(e.target.value as "expense" | "income")}
            >
              <option value="expense">Expense</option>
              <option value="income">Income</option>
            </Select>
            <div className="flex gap-2">
              <input
                type="color"
                aria-label="Category color"
                value={newCatColor}
                onChange={(e) => setNewCatColor(e.target.value)}
                className="h-10 w-12 rounded-xl border border-border bg-background p-1 cursor-pointer"
              />
              <Button type="submit" className="flex-1">
                Add
              </Button>
            </div>
          </form>

          <div className="max-h-60 overflow-y-auto divide-y divide-border rounded-xl border border-border">
            {categories.map((cat) => (
              <div
                key={cat.id}
                className="flex items-center justify-between px-3 py-2 text-xs"
              >
                <span className="flex items-center gap-2">
                  <span
                    className="h-3 w-3 rounded-full"
                    style={{ backgroundColor: cat.color }}
                  />
                  <span className="font-medium">{cat.name}</span>
                  <Badge variant="secondary" className="text-[10px]">
                    {cat.type}
                  </Badge>
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    const res = await fetch(`/api/categories/${cat.id}`, {
                      method: "DELETE",
                    });
                    if (res.ok) {
                      toast.success("Category removed");
                      loadCategories();
                    }
                  }}
                  className="text-muted-foreground hover:text-destructive cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </Modal>

      {/* CSV Import Modal */}
      <Modal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        title="Import Transactions from CSV"
        description="Upload a CSV file or paste rows (headers: Date, Title, Amount, Type, Category)."
      >
        <form onSubmit={handleCsvImport} className="space-y-4">
          <Input
            type="file"
            accept=".csv,text/csv"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (file) setCsvText(await file.text());
            }}
          />
          <div className="space-y-1.5">
            <Label>CSV Content</Label>
            <Textarea
              rows={6}
              placeholder="Date,Title,Amount,Type,Category&#10;2026-11-28,Coffee,220,expense,Food & Dining"
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setImportModalOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit">Import with Duplicate Check</Button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
