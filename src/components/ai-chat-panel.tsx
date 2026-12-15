"use client";

import React, { useEffect, useRef, useState } from "react";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { motion } from "framer-motion";
import {
  Bot,
  Check,
  Loader2,
  Send,
  Sparkles,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatCurrency } from "@/lib/format";

interface ProposedTx {
  title: string;
  amount: number;
  type: "expense" | "income";
  categoryName: string;
  categoryId: string | null;
  date: string;
  paymentMethod: string;
}

function renderFormattedInline(text: string): React.ReactNode[] {
  const tokens = text.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g);
  return tokens.map((token, idx) => {
    if (token.startsWith("**") && token.endsWith("**") && token.length > 4) {
      return <strong key={idx}>{token.slice(2, -2)}</strong>;
    }
    if (token.startsWith("*") && token.endsWith("*") && token.length > 2) {
      return (
        <em key={idx} className="opacity-80">
          {token.slice(1, -1)}
        </em>
      );
    }
    return <React.Fragment key={idx}>{token}</React.Fragment>;
  });
}

const QUICK_PROMPTS = [
  "Why did I spend more this month?",
  "Where am I overspending?",
  "Audit my recurring subscriptions",
  "How much should I save monthly to reach my goal?",
  "I spent 250 on lunch today",
];

export function AiChatPanel({
  currency,
  compact = false,
  onTransactionCreated,
}: {
  currency: string;
  compact?: boolean;
  onTransactionCreated?: () => void;
}) {
  const [input, setInput] = useState("");
  const [confirmedIds, setConfirmedIds] = useState<Record<string, boolean>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const { messages, setMessages, sendMessage, status, error } = useChat({
    transport: new DefaultChatTransport({ api: "/api/ai/chat" }),
  });

  useEffect(() => {
    fetch("/api/ai/chat")
      .then((r) => r.json())
      .then((d) => {
        if (Array.isArray(d.messages) && d.messages.length > 0 && messages.length === 0) {
          setMessages(
            d.messages.map((m: { id: string; role: "user" | "assistant"; content: string; metadata?: { proposedTransaction?: ProposedTx } }) => ({
              id: m.id,
              role: m.role,
              parts: [
                { type: "text" as const, text: m.content },
                ...(m.metadata?.proposedTransaction
                  ? [
                      {
                        type: "data-proposed-transaction" as const,
                        data: m.metadata.proposedTransaction,
                      },
                    ]
                  : []),
              ],
            }))
          );
        }
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, status]);

  const busy = status === "submitted" || status === "streaming";

  async function handleClearHistory() {
    try {
      const res = await fetch("/api/ai/chat", { method: "DELETE" });
      if (res.ok) {
        setMessages([]);
        toast.success("Chat history cleared");
      }
    } catch {
      toast.error("Failed to clear chat history");
    }
  }

  async function confirmProposedTx(key: string, proposal: ProposedTx) {
    setSavingId(key);
    try {
      const res = await fetch("/api/transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: proposal.title,
          amount: proposal.amount,
          type: proposal.type,
          categoryId: proposal.categoryId,
          date: proposal.date,
          paymentMethod: proposal.paymentMethod || "UPI",
          source: "ai_assistant",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Could not save transaction");
        return;
      }
      setConfirmedIds((prev) => ({ ...prev, [key]: true }));
      toast.success(`Saved "${proposal.title}"!`);
      if (data.budgetAlert) {
        toast.warning(
          `Budget Alert (${data.budgetAlert.level}): ${data.budgetAlert.categoryName} is at ${data.budgetAlert.percentage}%!`
        );
      }
      onTransactionCreated?.();
    } catch {
      toast.error("Error saving transaction");
    } finally {
      setSavingId(null);
    }
  }

  function submitPrompt(text: string) {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    sendMessage({ text: trimmed });
    setInput("");
  }

  return (
    <div className={`flex flex-col ${compact ? "h-[460px]" : "h-[calc(100vh-11rem)]"} rounded-2xl border border-border bg-card overflow-hidden`}>
      <div className="flex items-center justify-between border-b border-border px-4 py-3 bg-muted/40">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-primary/15 text-primary">
            <Bot className="h-4 w-4" />
          </span>
          <div>
            <p className="text-sm font-semibold">AI Financial Copilot</p>
            <p className="text-[11px] text-muted-foreground">
              Uses your private spending summary only
            </p>
          </div>
        </div>
        {messages.length > 0 && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleClearHistory}
            title="Clear chat history"
          >
            <Trash2 className="h-3.5 w-3.5 mr-1" /> Clear
          </Button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {messages.length === 0 && (
          <div className="py-6 text-center space-y-4">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
              <Sparkles className="h-6 w-6" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-semibold">Ask anything about your finances</p>
              <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                Compare months, uncover savings opportunities, plan goal timelines, or log an expense in plain English.
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              {QUICK_PROMPTS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => submitPrompt(chip)}
                  className="rounded-full border border-border bg-background px-3 py-1.5 text-xs hover:border-primary/50 hover:bg-primary/5 transition cursor-pointer"
                >
                  {chip}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((m) => (
          <motion.div
            key={m.id}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2 }}
            className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}
          >
            <div
              className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed space-y-2 ${
                m.role === "user"
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-foreground"
              }`}
            >
              {m.parts.map((part, idx) => {
                if (part.type === "text") {
                  return (
                    <div key={idx} className="whitespace-pre-wrap">
                      {renderFormattedInline(part.text)}
                    </div>
                  );
                }

                // Handle AI SDK 7 tool-proposeTransaction or fallback data-proposed-transaction
                const partAny = part as unknown as {
                  type: string;
                  output?: ProposedTx;
                  data?: ProposedTx;
                };
                const proposal =
                  partAny.type === "tool-proposeTransaction"
                    ? partAny.output
                    : partAny.type === "data-proposed-transaction"
                      ? partAny.data
                      : null;

                if (proposal && proposal.amount) {
                  const key = `${m.id}_${idx}`;
                  const confirmed = confirmedIds[key];
                  return (
                    <div
                      key={idx}
                      className="rounded-xl border border-border bg-card text-card-foreground p-3 space-y-2 shadow-xs"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <p className="text-xs font-semibold">{proposal.title}</p>
                          <p className="text-[11px] text-muted-foreground">
                            {proposal.categoryName} • {proposal.date} • {proposal.paymentMethod}
                          </p>
                        </div>
                        <span className="font-mono text-sm font-semibold tabular-nums">
                          {formatCurrency(proposal.amount, currency)}
                        </span>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        className="w-full"
                        disabled={confirmed || savingId === key}
                        onClick={() => confirmProposedTx(key, proposal)}
                      >
                        {confirmed ? (
                          <>
                            <Check className="h-3.5 w-3.5" /> Saved to Transactions
                          </>
                        ) : savingId === key ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          "Confirm & Save Transaction"
                        )}
                      </Button>
                    </div>
                  );
                }

                return null;
              })}
            </div>
          </motion.div>
        ))}

        {busy && (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
            Analyzing your financial summary...
          </div>
        )}
        {error && (
          <div className="rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            Unable to generate a response right now. Please try again.
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      <div className="border-t border-border p-3 space-y-2 bg-background/60">
        {messages.length > 0 && (
          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {QUICK_PROMPTS.slice(0, 3).map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => submitPrompt(chip)}
                className="shrink-0 rounded-full border border-border px-2.5 py-1 text-[11px] text-muted-foreground hover:text-foreground cursor-pointer"
              >
                {chip}
              </button>
            ))}
          </div>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitPrompt(input);
          }}
          className="flex gap-2"
        >
          <Input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about spending, budgets, or say 'I spent 250 on lunch'..."
            disabled={busy}
          />
          <Button type="submit" size="icon" disabled={busy || !input.trim()} aria-label="Send message">
            <Send className="h-4 w-4" />
          </Button>
        </form>
        <p className="text-[11px] text-muted-foreground text-center">
          AI suggestions are informational only and do not constitute professional financial advice.
        </p>
      </div>
    </div>
  );
}
