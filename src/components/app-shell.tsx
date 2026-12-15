"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { motion } from "framer-motion";
import {
  ArrowLeftRight,
  Bot,
  Camera,
  Command,
  Landmark,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  PiggyBank,
  Plus,
  Repeat,
  Settings,
  Shield,
  Sparkles,
  Sun,
  Target,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { authClient } from "@/lib/auth-client";
import { Button } from "@/components/ui/button";
import { AiChatPanel } from "@/components/ai-chat-panel";
import type { AuthenticatedUser } from "@/lib/session";

const NAV_ITEMS = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/transactions", label: "Transactions", icon: ArrowLeftRight },
  { href: "/budgets", label: "Budgets", icon: PiggyBank },
  { href: "/goals", label: "Goals", icon: Target },
  { href: "/recurring", label: "Recurring", icon: Repeat },
  { href: "/bank-sync", label: "Bank Sync", icon: Landmark },
  { href: "/assistant", label: "AI Assistant", icon: Bot },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function AppShell({
  user,
  children,
  onQuickAdd,
  onQuickScan,
}: {
  user: AuthenticatedUser;
  children: React.ReactNode;
  onQuickAdd?: () => void;
  onQuickScan?: () => void;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { resolvedTheme, setTheme } = useTheme();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((v) => !v);
      } else if (e.key === "Escape") {
        setCmdOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const navList =
    user.role === "admin"
      ? [...NAV_ITEMS, { href: "/admin", label: "Admin Stats", icon: Shield }]
      : NAV_ITEMS;

  async function handleLogout() {
    await authClient.signOut();
    toast.success("Signed out");
    router.push("/login");
    router.refresh();
  }

  return (
    <div className="min-h-screen flex bg-background text-foreground">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col border-r border-border bg-card/70 backdrop-blur-sm sticky top-0 h-screen">
        <div className="flex h-16 items-center gap-2.5 px-5 border-b border-border">
          <Link href="/dashboard" className="flex items-center gap-2.5 font-semibold">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
              <Sparkles className="h-5 w-5" />
            </span>
            <span className="text-base tracking-tight">Expense++</span>
          </Link>
        </div>

        <nav className="flex-1 overflow-y-auto p-3 space-y-1" aria-label="Primary Navigation">
          {navList.map((item) => {
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                  active
                    ? "bg-primary/12 text-primary"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                }`}
              >
                <item.icon className="h-4 w-4 shrink-0" />
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-border p-3 space-y-2">
          <div className="flex items-center gap-2.5 px-2 py-1.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/15 text-primary text-xs font-bold uppercase">
              {user.name?.slice(0, 2) || "U"}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold truncate">{user.name}</p>
              <p className="text-[11px] text-muted-foreground truncate">
                {user.currency} • {user.role}
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="w-full justify-start text-muted-foreground"
            onClick={handleLogout}
          >
            <LogOut className="h-4 w-4" /> Sign Out
          </Button>
        </div>
      </aside>

      {/* Main content area */}
      <div className="flex-1 flex flex-col min-w-0 pb-20 lg:pb-0">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-border bg-background/85 backdrop-blur-md px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden rounded-xl p-2 hover:bg-muted cursor-pointer"
            >
              <Menu className="h-5 w-5" />
            </button>
            <span className="lg:hidden font-semibold text-sm flex items-center gap-1.5">
              <Sparkles className="h-4 w-4 text-primary" /> Expense++
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setCmdOpen(true)}
              className="hidden sm:inline-flex text-muted-foreground"
            >
              <Command className="h-3.5 w-3.5" />
              <span className="text-xs">Quick Jump</span>
              <kbd className="ml-1 rounded bg-muted px-1.5 py-0.5 text-[10px] font-mono">
                ⌘K
              </kbd>
            </Button>
            {onQuickScan && (
              <Button type="button" variant="outline" size="sm" onClick={onQuickScan}>
                <Camera className="h-4 w-4" />
                <span className="hidden sm:inline">Scan Bill</span>
              </Button>
            )}
            {onQuickAdd && (
              <Button type="button" size="sm" onClick={onQuickAdd}>
                <Plus className="h-4 w-4" />
                <span className="hidden sm:inline">Add Expense</span>
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Toggle color theme"
              onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
            >
              <Sun className="h-4 w-4 hidden dark:block" />
              <Moon className="h-4 w-4 block dark:hidden" />
            </Button>
          </div>
        </header>

        <main className="flex-1 mx-auto w-full max-w-6xl p-4 pb-24 sm:p-6 lg:pb-20">
          <motion.div
            key={pathname}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.22 }}
          >
            {children}
          </motion.div>
        </main>
      </div>

      {/* Mobile Drawer Menu */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden bg-black/50 backdrop-blur-xs"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div
            className="h-full w-72 bg-card border-r border-border p-4 flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-4 border-b border-border">
              <span className="font-semibold flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-primary" /> Expense++
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="p-1.5 rounded-lg hover:bg-muted"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <nav className="flex-1 py-3 space-y-1">
              {navList.map((item) => {
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileMenuOpen(false)}
                    className={`flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium ${
                      active
                        ? "bg-primary/12 text-primary"
                        : "text-muted-foreground hover:bg-muted"
                    }`}
                  >
                    <item.icon className="h-4 w-4" />
                    {item.label}
                  </Link>
                );
              })}
            </nav>
            <Button
              type="button"
              variant="outline"
              onClick={handleLogout}
              className="w-full"
            >
              <LogOut className="h-4 w-4" /> Sign Out
            </Button>
          </div>
        </div>
      )}

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile Bottom Navigation"
        className="fixed bottom-0 inset-x-0 z-30 flex lg:hidden items-center justify-around border-t border-border bg-card/95 backdrop-blur-md py-2 px-2"
      >
        <Link
          href="/dashboard"
          className={`flex flex-col items-center gap-0.5 text-[11px] ${
            pathname === "/dashboard" ? "text-primary font-semibold" : "text-muted-foreground"
          }`}
        >
          <LayoutDashboard className="h-4 w-4" /> Home
        </Link>
        <Link
          href="/transactions"
          className={`flex flex-col items-center gap-0.5 text-[11px] ${
            pathname === "/transactions" ? "text-primary font-semibold" : "text-muted-foreground"
          }`}
        >
          <ArrowLeftRight className="h-4 w-4" /> Ledger
        </Link>
        <Link
          href="/budgets"
          className={`flex flex-col items-center gap-0.5 text-[11px] ${
            pathname === "/budgets" ? "text-primary font-semibold" : "text-muted-foreground"
          }`}
        >
          <PiggyBank className="h-4 w-4" /> Budgets
        </Link>
        <Link
          href="/assistant"
          className={`flex flex-col items-center gap-0.5 text-[11px] ${
            pathname === "/assistant" ? "text-primary font-semibold" : "text-muted-foreground"
          }`}
        >
          <Bot className="h-4 w-4" /> AI
        </Link>
        <Link
          href="/settings"
          className={`flex flex-col items-center gap-0.5 text-[11px] ${
            pathname === "/settings" ? "text-primary font-semibold" : "text-muted-foreground"
          }`}
        >
          <Settings className="h-4 w-4" /> Settings
        </Link>
      </nav>

      {/* Command Palette (Ctrl/Cmd + K) */}
      {cmdOpen && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center pt-20 p-4 bg-black/50 backdrop-blur-xs"
          onClick={() => setCmdOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-border bg-card shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="border-b border-border px-4 py-3 flex items-center justify-between">
              <span className="text-xs font-semibold text-muted-foreground">
                Quick Navigation & Actions
              </span>
              <kbd className="text-[10px] text-muted-foreground font-mono">ESC</kbd>
            </div>
            <div className="p-2 max-h-80 overflow-y-auto space-y-1">
              {navList.map((item) => (
                <button
                  key={item.href}
                  type="button"
                  onClick={() => {
                    setCmdOpen(false);
                    router.push(item.href);
                  }}
                  className="w-full flex items-center gap-3 rounded-xl px-3 py-2 text-sm hover:bg-muted text-left cursor-pointer"
                >
                  <item.icon className="h-4 w-4 text-primary" />
                  {item.label}
                </button>
              ))}
              {onQuickAdd && (
                <button
                  type="button"
                  onClick={() => {
                    setCmdOpen(false);
                    onQuickAdd();
                  }}
                  className="w-full flex items-center gap-3 rounded-xl px-3 py-2 text-sm hover:bg-muted text-left cursor-pointer"
                >
                  <Plus className="h-4 w-4 text-emerald-500" /> Add Expense / Income
                </button>
              )}
              {onQuickScan && (
                <button
                  type="button"
                  onClick={() => {
                    setCmdOpen(false);
                    onQuickScan();
                  }}
                  className="w-full flex items-center gap-3 rounded-xl px-3 py-2 text-sm hover:bg-muted text-left cursor-pointer"
                >
                  <Camera className="h-4 w-4 text-indigo-500" /> Scan Receipt / Statement
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Floating AI Assistant Button + Drawer */}
      {pathname !== "/assistant" && (
        <>
          <button
            type="button"
            onClick={() => setAiDrawerOpen((v) => !v)}
            aria-label="Open AI Financial Assistant"
            className="fixed bottom-20 right-4 lg:bottom-6 lg:right-6 z-40 flex h-12 w-12 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg hover:scale-105 transition cursor-pointer"
          >
            {aiDrawerOpen ? <X className="h-5 w-5" /> : <Bot className="h-5 w-5" />}
          </button>

          {aiDrawerOpen && (
            <div className="fixed bottom-36 right-4 lg:bottom-22 lg:right-6 z-40 w-[calc(100vw-2rem)] max-w-md shadow-2xl rounded-2xl">
              <AiChatPanel
                currency={user.currency}
                compact
                onTransactionCreated={() => router.refresh()}
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}
