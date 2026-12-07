"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

interface RouteEntry {
  name: string;
  href: string;
  desc: string;
}

interface RouteGroup {
  label: string;
  items: RouteEntry[];
}

const PRIMARY_NAV: RouteEntry[] = [
  { name: "Chat", href: "/", desc: "AI assistant workspace" },
  { name: "Code Studio", href: "/coding", desc: "Dedicated desktop IDE" },
  { name: "Workspaces", href: "/workspace-hub", desc: "Projects & agent tasks" },
  { name: "Memory", href: "/memory", desc: "Semantic memory vault" },
  { name: "Research", href: "/research", desc: "Grounded synthesis" },
  { name: "Audit", href: "/audit", desc: "Security & risk trail" },
];

export const ALL_ROUTE_GROUPS: RouteGroup[] = [
  {
    label: "Core & Workspaces",
    items: [
      { name: "Chat", href: "/", desc: "Conversational AI workbench" },
      { name: "Code Studio", href: "/coding", desc: "Full-screen IDE & sandbox" },
      { name: "Browser Studio", href: "/browser", desc: "Web navigation & extraction" },
      { name: "Workspace Hub", href: "/workspace-hub", desc: "Projects & tracked execution" },
      { name: "Voice Studio", href: "/voice", desc: "Speech & voice notes" },
      { name: "Image Studio", href: "/image-studio", desc: "Visual asset generation" },
    ],
  },
  {
    label: "Knowledge & Productivity",
    items: [
      { name: "Deep Research", href: "/research", desc: "Multi-source synthesis" },
      { name: "Knowledge Vault", href: "/knowledge-vault", desc: "Indexed documents" },
      { name: "Memory Studio", href: "/memory", desc: "Curated long-term context" },
      { name: "Study Studio", href: "/study", desc: "Flashcards & mastery quizzes" },
      { name: "Calendar", href: "/calendar", desc: "Events & .ics export" },
      { name: "Email", href: "/email", desc: "Drafts, templates & dispatch" },
      { name: "Scheduled Jobs", href: "/scheduled-jobs", desc: "Recurring automations" },
    ],
  },
  {
    label: "Account, Security & Billing",
    items: [
      { name: "Audit Studio", href: "/audit", desc: "Immutable compliance log" },
      { name: "Finance Hub", href: "/finance", desc: "Accounts & ledgers" },
      { name: "Usage & Credits", href: "/usage", desc: "Token telemetry & top-ups" },
      { name: "Billing", href: "/billing", desc: "Invoices & plan summary" },
      { name: "Pricing Plans", href: "/pricing", desc: "Tiers & checkout options" },
      { name: "Payment Methods", href: "/payment-methods", desc: "Saved cards & settlement" },
    ],
  },
];

const rawApiBase = process.env.NEXT_PUBLIC_API_BASE || "http://localhost:8000/api/v1";
const API_BASE = rawApiBase.endsWith("/api/v1") ? rawApiBase : `${rawApiBase.replace(/\/+$/, "")}/api/v1`;

export default function Navigation() {
  const pathname = usePathname();
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [studiosOpen, setStudiosOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authEmail, setAuthEmail] = useState("");
  const [authStatus, setAuthStatus] = useState<string | null>(null);
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [hasSessionToken, setHasSessionToken] = useState(false);

  const studiosBtnRef = useRef<HTMLButtonElement>(null);
  const mobileBtnRef = useRef<HTMLButtonElement>(null);
  const authBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const syncFromClient = () => {
      const attr = document.documentElement.getAttribute("data-theme");
      const saved = localStorage.getItem("roxy-theme");
      const nextTheme: "light" | "dark" =
        attr === "dark" || saved === "dark" ? "dark" : "light";
      document.documentElement.setAttribute("data-theme", nextTheme);
      setTheme(nextTheme);
      const token =
        localStorage.getItem("roxy.access_token") ||
        localStorage.getItem("roxy_access_token") ||
        localStorage.getItem("access_token");
      setHasSessionToken(Boolean(token));
    };
    const timer = window.setTimeout(syncFromClient, 0);
    return () => window.clearTimeout(timer);
  }, [pathname]);

  const toggleTheme = useCallback(() => {
    const current = document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
    const next: "light" | "dark" = current === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    try {
      localStorage.setItem("roxy-theme", next);
    } catch {
      // Optional storage
    }
    setTheme(next);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (authModalOpen) {
        setAuthModalOpen(false);
        authBtnRef.current?.focus();
      } else if (studiosOpen) {
        setStudiosOpen(false);
        studiosBtnRef.current?.focus();
      } else if (mobileMenuOpen) {
        setMobileMenuOpen(false);
        mobileBtnRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [authModalOpen, studiosOpen, mobileMenuOpen]);

  // Code Studio owns its standalone desktop application topbar and Back to Roxy chrome.
  if (pathname === "/coding") {
    return null;
  }

  const handleRequestSignInLink = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!authEmail.trim() || authSubmitting) return;
    setAuthSubmitting(true);
    setAuthStatus(null);
    try {
      const res = await fetch(`${API_BASE}/auth/request-link`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: authEmail.trim() }),
      });
      if (res.ok) {
        setAuthStatus("Sign-in link requested. Check your email inbox or backend logs to complete authentication.");
      } else {
        setAuthStatus(`Authentication endpoint responded with HTTP ${res.status}. Sign in requires the ROXY auth service.`);
      }
    } catch {
      setAuthStatus("Unable to reach the configured ROXY authentication service.");
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleSignOut = () => {
    try {
      localStorage.removeItem("roxy.access_token");
      localStorage.removeItem("roxy_access_token");
      localStorage.removeItem("access_token");
      localStorage.removeItem("auth_token");
    } catch {
      // ignore
    }
    setHasSessionToken(false);
    setAuthStatus("Cleared local session token.");
  };

  return (
    <>
      <nav
        aria-label="Primary application navigation"
        className="w-full border-b border-[var(--surface-border)] bg-[var(--nav-bg)] backdrop-blur-md sticky top-0 z-50 transition-colors"
      >
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-2">
          {/* Left: Brand & Primary Links */}
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href="/"
              className="flex items-center gap-2 font-bold text-base sm:text-lg tracking-tight shrink-0 whitespace-nowrap text-[var(--foreground)]"
            >
              <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-[#0f766e] text-white text-xs font-extrabold">
                R
              </span>
              <span>
                ROXY <span className="text-[#0f766e] dark:text-[#2dd4bf]">AI</span>
              </span>
            </Link>

            <div className="hidden lg:flex items-center gap-1 ml-2">
              {PRIMARY_NAV.map((item) => {
                const isActive = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                      isActive
                        ? "bg-[var(--accent-teal-subtle)] text-[var(--accent-teal)] font-semibold"
                        : "text-[var(--muted-text)] hover:text-[var(--foreground)] hover:bg-[var(--surface-muted)]"
                    }`}
                  >
                    {item.name}
                  </Link>
                );
              })}

              {/* All 19 Routes Launcher */}
              <div className="relative">
                <button
                  ref={studiosBtnRef}
                  type="button"
                  aria-expanded={studiosOpen}
                  aria-haspopup="menu"
                  onClick={() => setStudiosOpen((prev) => !prev)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors inline-flex items-center gap-1 cursor-pointer ${
                    studiosOpen
                      ? "bg-[var(--accent-teal-subtle)] text-[var(--accent-teal)] font-semibold"
                      : "text-[var(--muted-text)] hover:text-[var(--foreground)] hover:bg-[var(--surface-muted)]"
                  }`}
                >
                  <span>All Studios (19)</span>
                  <span aria-hidden="true">{studiosOpen ? "▴" : "▾"}</span>
                </button>

                {studiosOpen && (
                  <div
                    role="menu"
                    aria-label="All 19 ROXY routes"
                    className="absolute left-0 top-full mt-2 w-[660px] max-w-[calc(100vw-2rem)] rounded-2xl border border-[var(--surface-border)] bg-[var(--surface)] shadow-2xl p-4 z-50 grid grid-cols-3 gap-4"
                  >
                    {ALL_ROUTE_GROUPS.map((group) => (
                      <div key={group.label} className="space-y-1.5">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--muted-text)] px-2">
                          {group.label}
                        </p>
                        <div className="space-y-0.5">
                          {group.items.map((route) => {
                            const active = pathname === route.href;
                            return (
                              <Link
                                key={route.href}
                                href={route.href}
                                role="menuitem"
                                onClick={() => setStudiosOpen(false)}
                                className={`block px-2 py-1.5 rounded-lg text-xs transition-colors ${
                                  active
                                    ? "bg-[var(--accent-teal-subtle)] text-[var(--accent-teal)] font-semibold"
                                    : "text-[var(--foreground)] hover:bg-[var(--surface-muted)]"
                                }`}
                              >
                                <div className="font-medium leading-tight">{route.name}</div>
                                <div className="text-[10px] text-[var(--muted-text)] truncate">{route.desc}</div>
                              </Link>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Right Controls: Theme Toggle, Pricing CTA, Account Status, Mobile Drawer Button */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle theme"
              title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              className="min-w-[36px] min-h-[36px] px-2.5 rounded-lg border border-[var(--surface-border)] bg-[var(--surface)] text-[var(--foreground)] hover:bg-[var(--surface-muted)] text-xs font-medium inline-flex items-center justify-center transition-colors cursor-pointer"
            >
              {theme === "dark" ? "☀️ Light" : "🌙 Dark"}
            </button>

            <Link
              href="/pricing"
              className={`hidden sm:inline-flex items-center gap-1 text-xs font-semibold px-3 py-1.5 rounded-lg border transition-colors whitespace-nowrap ${
                pathname === "/pricing"
                  ? "bg-[#0f766e] text-white border-[#0f766e]"
                  : "border-[#0f766e]/35 text-[var(--accent-teal)] bg-[var(--accent-teal-subtle)] hover:bg-[#0f766e] hover:text-white"
              }`}
            >
              <span>Upgrade</span>
            </Link>

            <button
              ref={authBtnRef}
              type="button"
              onClick={() => setAuthModalOpen(true)}
              aria-label="Session & Account Access"
              className="hidden sm:inline-flex items-center gap-1.5 bg-[#0f766e] hover:bg-[#0d9488] text-white text-xs font-semibold px-3 py-1.5 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <span>{hasSessionToken ? "Session Active" : "Sign In"}</span>
            </button>

            <button
              ref={mobileBtnRef}
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-label="Toggle navigation menu"
              aria-expanded={mobileMenuOpen}
              className="lg:hidden min-w-[44px] min-h-[44px] px-2.5 rounded-lg border border-[var(--surface-border)] bg-[var(--surface)] text-[var(--foreground)] hover:bg-[var(--surface-muted)] text-xs font-semibold inline-flex items-center justify-center cursor-pointer"
            >
              {mobileMenuOpen ? "✕" : "☰ Menu"}
            </button>
          </div>
        </div>
      </nav>

      {/* Mobile / Tablet All-19-Routes Drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex justify-end bg-black/45 backdrop-blur-xs"
          onClick={() => setMobileMenuOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu across all 19 routes"
        >
          <div
            className="w-80 max-w-[90vw] h-full bg-[var(--surface)] border-l border-[var(--surface-border)] p-4 overflow-y-auto flex flex-col gap-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-[var(--surface-border)]">
              <span className="font-bold text-sm text-[var(--foreground)]">ROXY Navigation (19 Routes)</span>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  mobileBtnRef.current?.focus();
                }}
                aria-label="Close navigation menu"
                className="min-w-[36px] min-h-[36px] rounded-lg border border-[var(--surface-border)] text-xs text-[var(--foreground)] hover:bg-[var(--surface-muted)]"
              >
                ✕
              </button>
            </div>

            <div className="flex gap-2">
              <Link
                href="/pricing"
                onClick={() => setMobileMenuOpen(false)}
                className="flex-1 text-center py-2 px-3 rounded-lg bg-[var(--accent-teal-subtle)] text-[var(--accent-teal)] text-xs font-semibold"
              >
                Upgrade Plans
              </Link>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setAuthModalOpen(true);
                }}
                className="flex-1 py-2 px-3 rounded-lg bg-[#0f766e] text-white text-xs font-semibold"
              >
                {hasSessionToken ? "Session" : "Sign In"}
              </button>
            </div>

            {ALL_ROUTE_GROUPS.map((group) => (
              <div key={group.label} className="space-y-1">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--muted-text)] px-2">
                  {group.label}
                </p>
                <div className="space-y-1">
                  {group.items.map((route) => {
                    const active = pathname === route.href;
                    return (
                      <Link
                        key={route.href}
                        href={route.href}
                        onClick={() => setMobileMenuOpen(false)}
                        className={`block px-3 py-2 rounded-lg text-xs transition-colors ${
                          active
                            ? "bg-[var(--accent-teal-subtle)] text-[var(--accent-teal)] font-semibold"
                            : "text-[var(--foreground)] hover:bg-[var(--surface-muted)]"
                        }`}
                      >
                        {route.name}
                      </Link>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Account & Session Access Dialog */}
      {authModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setAuthModalOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="nx-auth-title"
        >
          <div
            className="w-full max-w-md rounded-2xl border border-[var(--surface-border)] bg-[var(--surface)] p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 id="nx-auth-title" className="text-base font-bold text-[var(--foreground)]">
                ROXY Session &amp; Account Access
              </h2>
              <button
                type="button"
                onClick={() => {
                  setAuthModalOpen(false);
                  authBtnRef.current?.focus();
                }}
                aria-label="Close session dialog"
                className="min-w-[32px] min-h-[32px] rounded-lg border border-[var(--surface-border)] text-xs text-[var(--muted-text)] hover:text-[var(--foreground)]"
              >
                ✕
              </button>
            </div>

            <div className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface-muted)] p-3 text-xs text-[var(--foreground)] space-y-1">
              <div className="font-semibold">
                Status: {hasSessionToken ? "Bearer session token present" : "Guest preview mode"}
              </div>
              <p className="text-[var(--muted-text)]">
                Single-session authentication applies across the workspace. Multi-account simultaneous switching requires dedicated auth backend contracts.
              </p>
            </div>

            {hasSessionToken ? (
              <button
                type="button"
                onClick={handleSignOut}
                className="w-full py-2.5 rounded-xl border border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-300 text-xs font-semibold hover:bg-rose-500/20 cursor-pointer"
              >
                Clear Local Session Token
              </button>
            ) : (
              <form onSubmit={handleRequestSignInLink} className="space-y-3">
                <label className="block text-xs font-medium text-[var(--foreground)]">
                  Request Email Sign-In Link
                  <input
                    type="email"
                    required
                    value={authEmail}
                    onChange={(e) => setAuthEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="mt-1.5 w-full rounded-xl border border-[var(--surface-border)] bg-[var(--background)] px-3 py-2 text-xs text-[var(--foreground)] focus:outline-none focus:border-[#0f766e]"
                  />
                </label>
                <button
                  type="submit"
                  disabled={authSubmitting}
                  className="w-full py-2.5 rounded-xl bg-[#0f766e] hover:bg-[#0d9488] text-white text-xs font-semibold disabled:opacity-60 cursor-pointer"
                >
                  {authSubmitting ? "Requesting link..." : "Send One-Time Sign-In Link"}
                </button>
              </form>
            )}

            {authStatus && (
              <p role="status" className="text-xs text-[var(--muted-text)] bg-[var(--surface-muted)] rounded-lg p-2.5">
                {authStatus}
              </p>
            )}
          </div>
        </div>
      )}
    </>
  );
}
