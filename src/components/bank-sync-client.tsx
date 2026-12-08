"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Landmark,
  Loader2,
  Plus,
  RefreshCw,
  ShieldCheck,
  Unlink,
} from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge, Skeleton } from "@/components/ui/badge";
import { Modal } from "@/components/ui/dialog";
import { formatCurrency, formatDateValue } from "@/lib/format";
import type { AuthenticatedUser } from "@/lib/session";

interface ProviderInfo {
  id: "mock" | "plaid" | "india_aa";
  name: string;
  liveConfigured: boolean;
  institutions: Array<{
    id: string;
    name: string;
    country: string;
    provider: "mock" | "plaid" | "india_aa";
    badge: string;
  }>;
}

interface BankConnectionItem {
  id: string;
  provider: string;
  institutionId: string;
  institutionName: string;
  consentId: string | null;
  status: string;
  lastSyncedAt: string | null;
  accounts: Array<{
    id: string;
    name: string;
    mask: string | null;
    type: string;
    currency: string;
    currentBalance: number;
  }>;
  syncLogs: Array<{
    id: string;
    status: string;
    addedCount: number;
    skippedDuplicateCount: number;
    errorMessage: string | null;
    syncedAt: string;
  }>;
}

export function BankSyncClient({ user }: { user: AuthenticatedUser }) {
  const [providers, setProviders] = useState<ProviderInfo[]>([]);
  const [connections, setConnections] = useState<BankConnectionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncingId, setSyncingId] = useState<string | null>(null);

  // Connect modal state
  const [connectOpen, setConnectOpen] = useState(false);
  const [connectStep, setConnectStep] = useState<"choose" | "consent" | "success" | "error">("choose");
  const [selectedInst, setSelectedInst] = useState<
    ProviderInfo["institutions"][0] | null
  >(null);
  const [consentChecked, setConsentChecked] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [connectError, setConnectError] = useState("");
  const [lastAddedCount, setLastAddedCount] = useState(0);

  // Disconnect confirm modal
  const [disconnectTarget, setDisconnectTarget] =
    useState<BankConnectionItem | null>(null);

  const fetchSyncData = useCallback(async () => {
    const [pRes, cRes] = await Promise.all([
      fetch("/api/bank/providers"),
      fetch("/api/bank/connections"),
    ]);
    const pJson = pRes.ok ? await pRes.json() : { providers: [] };
    const cJson = cRes.ok ? await cRes.json() : { connections: [] };
    return {
      providers: pJson.providers || [],
      connections: cJson.connections || [],
    };
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const next = await fetchSyncData();
      setProviders(next.providers);
      setConnections(next.connections);
    } finally {
      setLoading(false);
    }
  }, [fetchSyncData]);

  useEffect(() => {
    let active = true;
    fetchSyncData()
      .then((next) => {
        if (!active) return;
        setProviders(next.providers);
        setConnections(next.connections);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchSyncData]);

  async function handleConnectSubmit() {
    if (!selectedInst || !consentChecked) return;
    setConnecting(true);
    setConnectError("");
    try {
      const res = await fetch("/api/bank/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: selectedInst.provider,
          institutionId: selectedInst.id,
          institutionName: selectedInst.name,
          consentAccepted: true,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setConnectError(json.error || "Connection failed");
        setConnectStep("error");
        return;
      }
      setLastAddedCount(json.syncResult?.addedCount ?? 0);
      setConnectStep("success");
      toast.success(`Connected ${selectedInst.name}!`);
      loadData();
    } catch {
      setConnectError("Network error connecting to bank provider");
      setConnectStep("error");
    } finally {
      setConnecting(false);
    }
  }

  async function syncConnection(connectionId: string) {
    setSyncingId(connectionId);
    try {
      const res = await fetch("/api/bank/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ connectionId }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error || "Sync failed");
        return;
      }
      const r = json.results?.[0];
      toast.success(
        `Synced: ${r?.addedCount ?? 0} new transactions, ${r?.skippedDuplicateCount ?? 0} duplicates skipped.`
      );
      loadData();
    } catch {
      toast.error("Sync failed");
    } finally {
      setSyncingId(null);
    }
  }

  async function confirmDisconnect() {
    if (!disconnectTarget) return;
    const res = await fetch(`/api/bank/connections/${disconnectTarget.id}`, {
      method: "DELETE",
    });
    if (res.ok) {
      toast.success(`Disconnected ${disconnectTarget.institutionName}`);
      setDisconnectTarget(null);
      loadData();
    } else {
      toast.error("Failed disconnecting bank");
    }
  }

  return (
    <AppShell user={user}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">
              Automatic Bank Sync
            </h1>
            <p className="text-sm text-muted-foreground">
              Connect accounts via Plaid, India Account Aggregator, or Sandbox Simulator with AI auto-categorization
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            onClick={() => {
              setConnectStep("choose");
              setSelectedInst(null);
              setConsentChecked(false);
              setConnectOpen(true);
            }}
          >
            <Plus className="h-4 w-4" /> Connect Bank
          </Button>
        </div>

        {/* Connected Accounts */}
        {loading ? (
          <div className="space-y-3">
            {[1, 2].map((i) => (
              <Skeleton key={i} className="h-36 w-full" />
            ))}
          </div>
        ) : connections.length === 0 ? (
          <Card>
            <CardContent className="p-10 text-center space-y-3">
              <Landmark className="mx-auto h-8 w-8 text-primary" />
              <p className="text-sm font-semibold">No banks connected yet</p>
              <p className="text-xs text-muted-foreground max-w-md mx-auto">
                Connect a Sandbox bank in 10 seconds to test encrypted token storage, incremental sync, AI categorization, and duplicate prevention.
              </p>
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-4">
            {connections.map((conn) => (
              <Card key={conn.id}>
                <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <CardTitle>{conn.institutionName}</CardTitle>
                      <Badge>{conn.provider.toUpperCase()}</Badge>
                      <Badge variant="outline">{conn.status}</Badge>
                    </div>
                    <CardDescription>
                      Last synced:{" "}
                      {conn.lastSyncedAt
                        ? `${formatDateValue(conn.lastSyncedAt, user.dateFormat)} ${new Date(conn.lastSyncedAt).toLocaleTimeString()}`
                        : "Never"}
                    </CardDescription>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={syncingId === conn.id}
                      onClick={() => syncConnection(conn.id)}
                    >
                      {syncingId === conn.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="h-3.5 w-3.5" />
                      )}
                      Sync now
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setDisconnectTarget(conn)}
                    >
                      <Unlink className="h-3.5 w-3.5 text-destructive" />
                      Disconnect
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-2">
                    {conn.accounts.map((acc) => (
                      <div
                        key={acc.id}
                        className="rounded-xl border border-border bg-muted/30 p-3 flex items-center justify-between"
                      >
                        <div>
                          <p className="text-sm font-medium">{acc.name}</p>
                          <p className="text-xs text-muted-foreground capitalize">
                            {acc.type} ••••{acc.mask}
                          </p>
                        </div>
                        <span className="font-mono text-sm font-bold tabular-nums">
                          {formatCurrency(acc.currentBalance, acc.currency)}
                        </span>
                      </div>
                    ))}
                  </div>

                  {conn.syncLogs.length > 0 && (
                    <div className="border-t border-border pt-3 space-y-1.5 text-xs">
                      <p className="font-semibold text-muted-foreground">Recent Sync History</p>
                      {conn.syncLogs.slice(0, 3).map((log) => (
                        <div key={log.id} className="flex justify-between text-muted-foreground">
                          <span>
                            {new Date(log.syncedAt).toLocaleString()} •{" "}
                            <span className="capitalize">{log.status}</span>
                          </span>
                          <span>
                            +{log.addedCount} added, {log.skippedDuplicateCount} duplicates skipped
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        )}

        {/* Production Readiness Documentation Card */}
        <Card className="border-border bg-muted/20">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <ShieldCheck className="h-4 w-4 text-primary" />
              Security & Going Live with Real Banks
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground space-y-2 leading-relaxed">
            <p>
              All bank access tokens are encrypted at rest with <strong>AES-256-GCM</strong> before storage in PostgreSQL and are never sent to the browser.
            </p>
            <ul className="list-disc pl-5 space-y-1">
              <li>
                <strong>Plaid (Global):</strong> Obtain Production approval in the Plaid Dashboard, set <code>PLAID_CLIENT_ID</code>, <code>PLAID_SECRET</code>, <code>PLAID_ENV=production</code>, and <code>PLAID_WEBHOOK_SECRET</code>, and register <code>/api/bank/webhook</code>.
              </li>
              <li>
                <strong>India Account Aggregator (Setu / Finvu):</strong> Complete Sahamati / RBI AA FIU onboarding, obtain FIU credentials, and configure <code>AA_CLIENT_ID</code>, <code>AA_CLIENT_SECRET</code>, and <code>AA_BASE_URL</code>.
              </li>
            </ul>
          </CardContent>
        </Card>
      </div>

      {/* Connect Bank Modal */}
      <Modal
        open={connectOpen}
        onClose={() => setConnectOpen(false)}
        title="Connect Bank Account"
        description="Read-only transaction sync via encrypted adapter layer."
        maxWidthClass="max-w-xl"
      >
        {connectStep === "choose" && (
          <div className="space-y-4">
            {providers.map((p) => (
              <div key={p.id} className="space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                    {p.name}
                  </p>
                  <Badge variant={p.liveConfigured ? "default" : "secondary"}>
                    {p.liveConfigured ? "Ready" : "Needs API Keys"}
                  </Badge>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {p.institutions.map((inst) => (
                    <button
                      key={inst.id}
                      type="button"
                      onClick={() => {
                        setSelectedInst(inst);
                        setConnectStep("consent");
                      }}
                      className="flex items-center justify-between rounded-xl border border-border p-3 text-left hover:border-primary/60 hover:bg-muted/40 transition cursor-pointer"
                    >
                      <div>
                        <p className="text-sm font-medium">{inst.name}</p>
                        <p className="text-[11px] text-muted-foreground">
                          {inst.country} • {inst.badge}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        {connectStep === "consent" && selectedInst && (
          <div className="space-y-4">
            <div className="rounded-xl border border-border bg-muted/40 p-4 space-y-2 text-xs">
              <p className="text-sm font-semibold">
                Authorize read-only access to {selectedInst.name}
              </p>
              <p className="text-muted-foreground">
                Expense++ will receive read-only access to account balances and transaction descriptions for 90 days. We never see your banking password and cannot initiate transfers.
              </p>
              <p className="text-muted-foreground">
                Access tokens are encrypted with AES-256-GCM and stored server-side only. You can revoke consent anytime via Disconnect.
              </p>
            </div>

            <label className="flex items-start gap-2.5 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={consentChecked}
                onChange={(e) => setConsentChecked(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                I consent to read-only transaction syncing and automatic AI categorization for my personal Expense++ ledger.
              </span>
            </label>

            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setConnectStep("choose")}
              >
                Back
              </Button>
              <Button
                type="button"
                disabled={!consentChecked || connecting}
                onClick={handleConnectSubmit}
              >
                {connecting && <Loader2 className="h-4 w-4 animate-spin" />}
                Approve & Connect
              </Button>
            </div>
          </div>
        )}

        {connectStep === "success" && (
          <div className="py-6 text-center space-y-3">
            <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-500" />
            <p className="text-base font-semibold">Bank Connected & Synced!</p>
            <p className="text-xs text-muted-foreground">
              Successfully linked <strong>{selectedInst?.name}</strong> and imported{" "}
              <strong>{lastAddedCount}</strong> transactions.
            </p>
            <Button type="button" onClick={() => setConnectOpen(false)}>
              Done
            </Button>
          </div>
        )}

        {connectStep === "error" && (
          <div className="py-4 space-y-3">
            <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
              {connectError}
            </div>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setConnectStep("choose")}
              >
                Choose Another Bank
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Disconnect Confirmation */}
      <Modal
        open={Boolean(disconnectTarget)}
        onClose={() => setDisconnectTarget(null)}
        title="Disconnect Bank Account"
        description="Revoke sync consent and remove encrypted access tokens."
      >
        <div className="space-y-4">
          <p className="text-sm">
            Are you sure you want to disconnect{" "}
            <strong>{disconnectTarget?.institutionName}</strong>? Previously synced transactions will remain in your ledger.
          </p>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDisconnectTarget(null)}
            >
              Cancel
            </Button>
            <Button type="button" variant="destructive" onClick={confirmDisconnect}>
              Disconnect
            </Button>
          </div>
        </div>
      </Modal>
    </AppShell>
  );
}
