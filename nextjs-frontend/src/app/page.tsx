"use client";

import React, { useState, useRef, useEffect, useCallback } from "react";
import Link from "next/link";

interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: string;
  isError?: boolean;
}

interface SessionSummary {
  id: string;
  title?: string;
  updated_at?: string;
}

interface SpeechRecResult {
  results: { [index: number]: { [index: number]: { transcript: string } } };
}

interface SpeechRecInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  onresult: ((event: SpeechRecResult) => void) | null;
  start: () => void;
}

type SpeechRecConstructor = new () => SpeechRecInstance;

const rawApiBase = process.env.NEXT_PUBLIC_API_BASE || "http://localhost:8000/api/v1";
const API_BASE = rawApiBase.endsWith("/api/v1") ? rawApiBase : `${rawApiBase.replace(/\/+$/, "")}/api/v1`;

const GREETINGS_MAP: Record<string, string> = {
  hello: "Hello! Welcome to Roxy AI. How can I assist you today?",
  hi: "Hi there! Great to see you. What are we creating or solving today?",
  "assalam o alaikum": "Assalam o Alaikum! Welcome back to Roxy AI. How may I be of service today?",
  salam: "Walaikum Assalam! Roxy is ready when you are. What's on your mind?",
  hola: "¡Hola! Bienvenido a Roxy AI. ¿En qué puedo ayudarte hoy?",
  bonjour: "Bonjour! Bienvenue sur Roxy AI. Comment puis-je vous aider aujourd'hui?",
  namaste: "Namaste! Welcome to Roxy AI. How can I assist you today?",
  marhaba: "Marhaba! Welcome to Roxy AI. How can I assist you today?",
  ciao: "Ciao! Benvenuto in Roxy AI. Come posso aiutarti oggi?",
};

export default function ChatPage() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [greetingBanner, setGreetingBanner] = useState<string | null>(null);
  const [inputPrompt, setInputPrompt] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const [selectedModel, setSelectedModel] = useState("gemini-2.5-flash");
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isGenerating]);

  const loadSessions = useCallback(async () => {
    if (typeof window === "undefined") return;
    const token =
      localStorage.getItem("roxy.access_token") ||
      localStorage.getItem("roxy_access_token") ||
      localStorage.getItem("access_token");
    if (!token) return;
    try {
      const res = await fetch(`${API_BASE}/sessions`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = (await res.json()) as SessionSummary[] | { sessions?: SessionSummary[] };
        setSessions(Array.isArray(data) ? data : data.sessions || []);
      }
    } catch {
      // Offline preview state leaves sessions empty honestly
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      if (window.innerWidth >= 1024) setSidebarOpen(true);
      void loadSessions();
    }, 0);
    return () => window.clearTimeout(t);
  }, [loadSessions]);

  const toggleVoiceInput = () => {
    const win = window as unknown as {
      SpeechRecognition?: SpeechRecConstructor;
      webkitSpeechRecognition?: SpeechRecConstructor;
    };
    const SpeechRec = typeof window !== "undefined" ? win.SpeechRecognition || win.webkitSpeechRecognition : undefined;

    if (!SpeechRec) {
      setStatusNotice("Speech recognition is not supported in this browser. Type your prompt below instead.");
      return;
    }

    if (isListening) {
      setIsListening(false);
      return;
    }

    try {
      const recognition = new SpeechRec();
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.lang = "en-US";
      recognition.onstart = () => setIsListening(true);
      recognition.onend = () => setIsListening(false);
      recognition.onerror = () => setIsListening(false);
      recognition.onresult = (event: SpeechRecResult) => {
        const transcript = event.results[0]?.[0]?.transcript || "";
        if (transcript) {
          setInputPrompt((prev) => (prev ? `${prev} ${transcript}` : transcript));
        }
      };
      recognition.start();
    } catch {
      setIsListening(false);
    }
  };

  const handleSend = async () => {
    const text = inputPrompt.trim();
    if (!text || isGenerating) return;

    const lower = text.toLowerCase();
    for (const [key, greetingText] of Object.entries(GREETINGS_MAP)) {
      if (lower.startsWith(key) || lower.includes(key)) {
        setGreetingBanner(greetingText);
        break;
      }
    }

    const userMsg: Message = {
      id: `u-${Date.now()}`,
      role: "user",
      content: text,
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    };

    setMessages((prev) => [...prev, userMsg]);
    setInputPrompt("");
    setStatusNotice(null);
    setIsGenerating(true);

    const token =
      typeof window !== "undefined"
        ? localStorage.getItem("roxy.access_token") ||
          localStorage.getItem("roxy_access_token") ||
          localStorage.getItem("access_token")
        : null;

    if (!token) {
      setIsGenerating(false);
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: "assistant",
          content: "Sign in via the header Session dialog to send messages to the live ROXY AI backend.",
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          isError: true,
        },
      ]);
      return;
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const res = await fetch(`${API_BASE}/chat/send`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          message: text,
          model: selectedModel,
          session_id: activeSessionId,
        }),
      });

      if (!res.ok) {
        throw new Error(`ROXY chat service returned HTTP ${res.status}.`);
      }

      const data = (await res.json()) as { reply?: string; content?: string; session_id?: string };
      if (data.session_id) setActiveSessionId(data.session_id);
      const replyText = data.reply || data.content || "Received empty response from server.";
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          content: replyText,
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        },
      ]);
    } catch (err: unknown) {
      const aborted = err instanceof Error && err.name === "AbortError";
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: "assistant",
          content: aborted
            ? "Generation stopped."
            : err instanceof Error
              ? err.message
              : "Unable to reach ROXY chat backend.",
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          isError: true,
        },
      ]);
    } finally {
      abortControllerRef.current = null;
      setIsGenerating(false);
    }
  };

  const handleStop = () => {
    abortControllerRef.current?.abort();
    setIsGenerating(false);
  };

  const handleReplyNow = () => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    textareaRef.current?.focus();
  };

  const filteredSessions = sessions.filter((c) =>
    (c.title || "Untitled conversation").toLowerCase().includes(searchQuery.toLowerCase()),
  );

  return (
    <div className="flex-1 flex min-h-[calc(100dvh-4rem)] relative bg-[var(--background)] text-[var(--foreground)]">
      {/* Collapsible Responsive Sidebar Drawer */}
      {sidebarOpen ? (
        <aside
          aria-label="Conversation history sidebar"
          className="fixed md:static inset-y-16 left-0 z-40 w-64 shrink-0 border-r border-[var(--surface-border)] bg-[var(--surface)] flex flex-col shadow-xl md:shadow-none"
        >
          <div className="p-3 border-b border-[var(--surface-border)] flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-[var(--foreground)]">
              Conversations
            </span>
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              className="text-xs text-[var(--muted-text)] hover:text-[var(--foreground)] px-2 py-1 rounded hover:bg-[var(--surface-muted)] transition-colors cursor-pointer"
              title="Close Sidebar"
            >
              ✕ Close
            </button>
          </div>

          <div className="p-3 border-b border-[var(--surface-border)]">
            <input
              type="search"
              placeholder="Search history..."
              aria-label="Search conversations"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full px-3 py-1.5 bg-[var(--surface-muted)] border border-[var(--surface-border)] rounded-lg text-xs text-[var(--foreground)] placeholder-[var(--muted-text)] focus:outline-none focus:border-[#0f766e]"
            />
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-1">
            <button
              type="button"
              onClick={() => {
                setActiveSessionId(null);
                setMessages([]);
                setGreetingBanner(null);
              }}
              className="w-full text-left px-3 py-2 text-xs font-semibold text-[#0f766e] dark:text-[#2dd4bf] bg-[var(--accent-teal-subtle)] rounded-lg transition-colors flex items-center gap-2 mb-2 cursor-pointer"
            >
              <span>+</span>
              <span>New Conversation</span>
            </button>

            {filteredSessions.length === 0 ? (
              <p className="px-3 py-4 text-[11px] text-[var(--muted-text)] leading-relaxed">
                No saved conversations loaded yet.
              </p>
            ) : (
              filteredSessions.map((conv) => (
                <button
                  type="button"
                  key={conv.id}
                  onClick={() => setActiveSessionId(conv.id)}
                  className={`w-full text-left px-3 py-2 rounded-lg text-xs transition-colors truncate ${
                    activeSessionId === conv.id
                      ? "bg-[var(--accent-teal-subtle)] text-[var(--accent-teal)] font-semibold"
                      : "text-[var(--foreground)] hover:bg-[var(--surface-muted)]"
                  }`}
                >
                  <p className="font-medium truncate">{conv.title || "Untitled conversation"}</p>
                  {conv.updated_at && (
                    <p className="text-[10px] text-[var(--muted-text)]">{conv.updated_at}</p>
                  )}
                </button>
              ))
            )}
          </div>

          <div className="p-3 border-t border-[var(--surface-border)] flex items-center justify-between text-xs text-[var(--muted-text)]">
            <span className="text-[11px]">ROXY Companion</span>
            <Link href="/usage" className="text-[var(--accent-teal)] font-medium text-[11px] hover:underline">
              View Stats →
            </Link>
          </div>
        </aside>
      ) : (
        <button
          type="button"
          onClick={() => setSidebarOpen(true)}
          className="fixed left-3 top-20 z-30 bg-[var(--surface)] border border-[var(--surface-border)] shadow-md px-2.5 py-2 rounded-lg text-xs text-[var(--foreground)] hover:border-[#0f766e] transition-all flex items-center gap-1.5 cursor-pointer"
          title="Open Sidebar"
          aria-label="Open conversations sidebar"
        >
          <span>📂</span>
          <span className="hidden sm:inline">History</span>
        </button>
      )}

      {/* Main Chat Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {greetingBanner && (
          <div className="bg-[var(--accent-teal-subtle)] border-b border-[var(--surface-border)] px-4 sm:px-6 py-3 flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--accent-teal)]">{greetingBanner}</span>
            <button
              type="button"
              onClick={() => setGreetingBanner(null)}
              aria-label="Dismiss greeting"
              className="text-xs text-[var(--accent-teal)] p-1"
            >
              ✕
            </button>
          </div>
        )}

        {statusNotice && (
          <div role="status" className="bg-[var(--surface-muted)] border-b border-[var(--surface-border)] px-4 sm:px-6 py-2.5 flex items-center justify-between text-xs text-[var(--foreground)]">
            <span>{statusNotice}</span>
            <button type="button" onClick={() => setStatusNotice(null)} aria-label="Dismiss notice" className="p-1">
              ✕
            </button>
          </div>
        )}

        {/* Messages or Empty Hero State */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-6">
          <div className="max-w-3xl mx-auto space-y-4">
            {messages.length === 0 ? (
              <div className="py-10 sm:py-16 text-center space-y-6">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[var(--accent-teal-subtle)] text-[var(--accent-teal)] text-xs font-semibold">
                  Next-Gen Personal AI Workbench
                </div>
                <h1 className="text-2xl sm:text-4xl font-bold tracking-tight text-[var(--foreground)]">
                  What would you like to accomplish?
                </h1>
                <p className="text-xs sm:text-sm text-[var(--muted-text)] max-w-xl mx-auto leading-relaxed">
                  Launch a live chat, open the dedicated Code Studio IDE, search your Knowledge Vault, or manage financial and scheduled automations.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-left max-w-2xl mx-auto pt-2">
                  <Link
                    href="/coding"
                    className="p-4 rounded-xl border border-[var(--surface-border)] bg-[var(--surface)] hover:border-[#0f766e] transition-colors"
                  >
                    <div className="text-xs font-bold text-[var(--accent-teal)] uppercase">Code &amp; Architecture</div>
                    <p className="text-xs text-[var(--muted-text)] mt-1">Open standalone Code Studio IDE &amp; sandbox runner</p>
                  </Link>
                  <Link
                    href="/research"
                    className="p-4 rounded-xl border border-[var(--surface-border)] bg-[var(--surface)] hover:border-[#0f766e] transition-colors"
                  >
                    <div className="text-xs font-bold text-[var(--accent-teal)] uppercase">Deep Research</div>
                    <p className="text-xs text-[var(--muted-text)] mt-1">Synthesize cited reports from live web sources</p>
                  </Link>
                  <Link
                    href="/workspace-hub"
                    className="p-4 rounded-xl border border-[var(--surface-border)] bg-[var(--surface)] hover:border-[#0f766e] transition-colors"
                  >
                    <div className="text-xs font-bold text-[var(--accent-teal)] uppercase">Workspace Hub</div>
                    <p className="text-xs text-[var(--muted-text)] mt-1">Manage projects, agent task queues, and files</p>
                  </Link>
                  <Link
                    href="/memory"
                    className="p-4 rounded-xl border border-[var(--surface-border)] bg-[var(--surface)] hover:border-[#0f766e] transition-colors"
                  >
                    <div className="text-xs font-bold text-[var(--accent-teal)] uppercase">Memory Studio</div>
                    <p className="text-xs text-[var(--muted-text)] mt-1">Inspect semantic memories and curator policies</p>
                  </Link>
                </div>
              </div>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex gap-3 ${msg.role === "user" ? "justify-end" : "justify-start"}`}
                >
                  {msg.role === "assistant" && (
                    <div className="w-8 h-8 rounded-full bg-[var(--accent-teal-subtle)] border border-[var(--surface-border)] flex items-center justify-center text-xs font-bold text-[var(--accent-teal)] shrink-0">
                      R
                    </div>
                  )}
                  <div
                    className={`max-w-[85%] sm:max-w-[75%] rounded-2xl p-4 text-xs sm:text-sm leading-relaxed ${
                      msg.role === "user"
                        ? "bg-[#0f766e] text-white rounded-br-sm shadow-sm"
                        : msg.isError
                          ? "bg-amber-500/10 border border-amber-500/40 text-[var(--foreground)] rounded-bl-sm"
                          : "bg-[var(--surface)] border border-[var(--surface-border)] text-[var(--foreground)] rounded-bl-sm shadow-sm"
                    }`}
                  >
                    <p className="whitespace-pre-wrap">{msg.content}</p>
                    <span className={`block text-[10px] mt-1.5 text-right ${msg.role === "user" ? "text-teal-100" : "text-[var(--muted-text)]"}`}>
                      {msg.timestamp}
                    </span>
                  </div>
                </div>
              ))
            )}

            {isGenerating && (
              <div className="flex gap-3 items-center">
                <div className="w-8 h-8 rounded-full bg-[var(--accent-teal-subtle)] border border-[var(--surface-border)] flex items-center justify-center text-xs font-bold text-[var(--accent-teal)] animate-pulse">
                  R
                </div>
                <div className="bg-[var(--surface)] border border-[var(--surface-border)] rounded-2xl p-3 shadow-sm flex items-center gap-3">
                  <span className="text-xs text-[var(--muted-text)] font-medium">Awaiting response...</span>
                  <button
                    type="button"
                    onClick={handleStop}
                    className="px-2 py-1 text-[11px] font-semibold text-rose-600 bg-rose-500/10 rounded border border-rose-500/30"
                  >
                    Stop
                  </button>
                  <button
                    type="button"
                    onClick={handleReplyNow}
                    className="px-2 py-1 text-[11px] font-semibold text-[var(--accent-teal)] bg-[var(--accent-teal-subtle)] rounded"
                  >
                    Focus input
                  </button>
                </div>
              </div>
            )}
            <div ref={bottomRef} />
          </div>
        </div>

        {/* Composer */}
        <div className="border-t border-[var(--surface-border)] bg-[var(--nav-bg)] backdrop-blur-md p-3 sm:p-4">
          <div className="max-w-3xl mx-auto space-y-2">
            <div className="flex items-center justify-between text-xs text-[var(--muted-text)]">
              <div className="flex items-center gap-2">
                <label htmlFor="nx-chat-model" className="font-semibold text-[var(--foreground)]">
                  Model:
                </label>
                <select
                  id="nx-chat-model"
                  value={selectedModel}
                  onChange={(e) => setSelectedModel(e.target.value)}
                  className="bg-[var(--surface)] border border-[var(--surface-border)] rounded-md px-2 py-1 text-xs text-[var(--foreground)] focus:outline-none focus:border-[#0f766e]"
                >
                  <option value="gemini-2.5-flash">Gemini 2.5 Flash</option>
                  <option value="gemini-2.5-pro">Gemini 2.5 Pro</option>
                  <option value="grok-beta">Grok Beta</option>
                  <option value="qwen-2.5-72b">Qwen 2.5 72B</option>
                </select>
              </div>
              <div className="hidden sm:flex items-center gap-1.5 text-[11px]">
                <span>Enter to send</span>
                <span>·</span>
                <span>Shift+Enter new line</span>
              </div>
            </div>

            <div className="relative flex items-center bg-[var(--surface)] border border-[var(--surface-border)] rounded-xl shadow-sm focus-within:border-[#0f766e] focus-within:ring-1 focus-within:ring-[#0f766e]">
              <div className="relative pl-2">
                <button
                  type="button"
                  onClick={() => setPlusMenuOpen(!plusMenuOpen)}
                  className="w-8 h-8 rounded-lg text-[var(--muted-text)] hover:text-[var(--foreground)] hover:bg-[var(--surface-muted)] flex items-center justify-center text-lg transition-colors cursor-pointer"
                  title="Quick Studio Links"
                  aria-label="Open tool shortcuts"
                >
                  +
                </button>

                {plusMenuOpen && (
                  <div className="absolute bottom-11 left-0 w-52 bg-[var(--surface)] rounded-xl shadow-xl border border-[var(--surface-border)] p-2 z-50">
                    <Link
                      href="/image-studio"
                      onClick={() => setPlusMenuOpen(false)}
                      className="w-full text-left px-3 py-2 text-xs text-[var(--foreground)] hover:bg-[var(--surface-muted)] rounded-lg flex items-center gap-2"
                    >
                      <span>🎨</span>
                      <span>Generate Image</span>
                    </Link>
                    <Link
                      href="/knowledge-vault"
                      onClick={() => setPlusMenuOpen(false)}
                      className="w-full text-left px-3 py-2 text-xs text-[var(--foreground)] hover:bg-[var(--surface-muted)] rounded-lg flex items-center gap-2"
                    >
                      <span>📁</span>
                      <span>Upload Document</span>
                    </Link>
                    <Link
                      href="/scheduled-jobs"
                      onClick={() => setPlusMenuOpen(false)}
                      className="w-full text-left px-3 py-2 text-xs text-[var(--foreground)] hover:bg-[var(--surface-muted)] rounded-lg flex items-center gap-2"
                    >
                      <span>⏰</span>
                      <span>Scheduled Jobs</span>
                    </Link>
                    <Link
                      href="/finance"
                      onClick={() => setPlusMenuOpen(false)}
                      className="w-full text-left px-3 py-2 text-xs text-[var(--foreground)] hover:bg-[var(--surface-muted)] rounded-lg flex items-center gap-2"
                    >
                      <span>💳</span>
                      <span>Finance Hub</span>
                    </Link>
                  </div>
                )}
              </div>

              <textarea
                ref={textareaRef}
                rows={1}
                aria-label="Message ROXY"
                placeholder="Ask ROXY anything..."
                value={inputPrompt}
                onChange={(e) => setInputPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void handleSend();
                  }
                }}
                className="flex-1 py-3 px-3 text-xs sm:text-sm text-[var(--foreground)] placeholder-[var(--muted-text)] focus:outline-none resize-none bg-transparent min-w-0"
              />

              <div className="flex items-center gap-1.5 pr-2">
                <button
                  type="button"
                  onClick={toggleVoiceInput}
                  aria-label="Dictate message"
                  className={`min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center transition-all cursor-pointer ${
                    isListening
                      ? "bg-rose-500 text-white animate-pulse"
                      : "text-[var(--muted-text)] hover:text-[var(--foreground)] hover:bg-[var(--surface-muted)]"
                  }`}
                >
                  🎙️
                </button>
                <button
                  type="button"
                  onClick={() => void handleSend()}
                  disabled={!inputPrompt.trim() || isGenerating}
                  className="bg-[#0f766e] hover:bg-[#0d9488] text-white font-semibold px-3.5 py-2 rounded-lg text-xs transition-colors disabled:opacity-40 cursor-pointer"
                >
                  Send
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
