"use client";

import React, { useState, useEffect, useCallback } from "react";

interface ScheduledJob {
  id: string;
  name: string;
  description: string;
  schedule: string;
  timezone: string;
  status: "Active" | "Paused";
  nextRun: string;
}

interface SpeechRecResult {
  results: { [index: number]: { [index: number]: { transcript: string } } };
}

interface SpeechRecInstance {
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  onresult: ((event: SpeechRecResult) => void) | null;
  start: () => void;
}

type SpeechRecConstructor = new () => SpeechRecInstance;

const rawApiBase = process.env.NEXT_PUBLIC_API_BASE || "http://localhost:8000/api/v1";
const API_BASE = rawApiBase.endsWith("/api/v1") ? rawApiBase : `${rawApiBase.replace(/\/+$/, "")}/api/v1`;

export default function ScheduledJobsPage() {
  const [jobs, setJobs] = useState<ScheduledJob[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [inputPrompt, setInputPrompt] = useState("");
  const [selectedTimezone, setSelectedTimezone] = useState("Asia/Karachi (PKT)");
  const [isListening, setIsListening] = useState(false);
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const loadJobs = useCallback(async () => {
    const token =
      typeof window !== "undefined"
        ? localStorage.getItem("roxy.access_token") ||
          localStorage.getItem("roxy_access_token") ||
          localStorage.getItem("access_token")
        : null;
    if (!token) return;
    setLoading(true);
    setErrorBanner(null);
    try {
      const res = await fetch(`${API_BASE}/scheduler/jobs`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`Scheduler service unavailable (HTTP ${res.status})`);
      const data = (await res.json()) as ScheduledJob[] | { jobs?: ScheduledJob[] };
      setJobs(Array.isArray(data) ? data : data.jobs || []);
    } catch (err: unknown) {
      setErrorBanner(err instanceof Error ? err.message : "Could not load scheduled jobs.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadJobs();
    }, 0);
    return () => window.clearTimeout(t);
  }, [loadJobs]);

  const toggleVoice = () => {
    const win = window as unknown as {
      SpeechRecognition?: SpeechRecConstructor;
      webkitSpeechRecognition?: SpeechRecConstructor;
    };
    const SpeechRec = typeof window !== "undefined" ? win.SpeechRecognition || win.webkitSpeechRecognition : undefined;

    if (!SpeechRec) {
      setNotice("Speech recognition is not supported in this browser.");
      return;
    }

    if (isListening) {
      setIsListening(false);
      return;
    }

    try {
      const recognition = new SpeechRec();
      recognition.onstart = () => setIsListening(true);
      recognition.onend = () => setIsListening(false);
      recognition.onerror = () => setIsListening(false);
      recognition.onresult = (e: SpeechRecResult) => {
        const text = e.results[0]?.[0]?.transcript || "";
        if (text) setInputPrompt((prev) => (prev ? `${prev} ${text}` : text));
      };
      recognition.start();
    } catch {
      setIsListening(false);
    }
  };

  const handleCreateJob = async () => {
    if (!inputPrompt.trim()) return;
    const token =
      typeof window !== "undefined"
        ? localStorage.getItem("roxy.access_token") ||
          localStorage.getItem("roxy_access_token") ||
          localStorage.getItem("access_token")
        : null;
    if (!token) {
      setNotice("Sign in via the header Session dialog to persist scheduled automations.");
      return;
    }

    try {
      const res = await fetch(`${API_BASE}/scheduler/jobs`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          prompt: inputPrompt.trim(),
          timezone: selectedTimezone,
        }),
      });
      if (!res.ok) throw new Error(`Failed to schedule job (HTTP ${res.status})`);
      const created = (await res.json()) as ScheduledJob;
      setJobs((prev) => [created, ...prev]);
      setInputPrompt("");
      setNotice("Scheduled automation created.");
    } catch (err: unknown) {
      setErrorBanner(err instanceof Error ? err.message : "Unable to create scheduled job.");
    }
  };

  const toggleStatus = (id: string) => {
    setJobs((prev) =>
      prev.map((j) => {
        if (j.id === id) {
          const next = j.status === "Active" ? "Paused" : "Active";
          return { ...j, status: next, nextRun: next === "Active" ? "Scheduled" : "Paused" };
        }
        return j;
      }),
    );
  };

  const deleteJob = (id: string) => {
    setJobs((prev) => prev.filter((j) => j.id !== id));
  };

  return (
    <div className="max-w-5xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-bold text-[var(--foreground)]">Scheduled Jobs</h1>
            <span className="text-xs font-semibold px-2 py-0.5 rounded bg-[var(--accent-teal-subtle)] text-[var(--accent-teal)] border border-[var(--surface-border)]">
              Automation
            </span>
          </div>
          <p className="text-xs text-[var(--muted-text)] mt-1">
            Configure recurring tasks, reports, and webhooks in any timezone.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="nx-job-tz" className="text-xs text-[var(--muted-text)] font-medium">
            Timezone:
          </label>
          <select
            id="nx-job-tz"
            value={selectedTimezone}
            onChange={(e) => setSelectedTimezone(e.target.value)}
            className="bg-[var(--surface)] border border-[var(--surface-border)] rounded-xl px-3 py-1.5 text-xs text-[var(--foreground)] focus:outline-none focus:border-[#0f766e]"
          >
            <option value="Asia/Karachi (PKT)">Asia/Karachi (PKT, UTC+5)</option>
            <option value="UTC">Universal (UTC)</option>
            <option value="America/New_York (EST)">America/New_York (EST)</option>
            <option value="Europe/London (GMT)">Europe/London (GMT)</option>
            <option value="Asia/Dubai (GST)">Asia/Dubai (GST, UTC+4)</option>
          </select>
        </div>
      </div>

      {notice && (
        <div role="status" className="rounded-xl border border-[var(--surface-border)] bg-[var(--accent-teal-subtle)] text-[var(--accent-teal)] px-4 py-2.5 text-xs flex items-center justify-between">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="px-2">✕</button>
        </div>
      )}

      {errorBanner && (
        <div role="alert" className="rounded-xl border border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-300 px-4 py-2.5 text-xs flex items-center justify-between">
          <span>{errorBanner}</span>
          <button type="button" onClick={() => void loadJobs()} className="underline font-semibold">Retry</button>
        </div>
      )}

      {/* Creation Bar */}
      <div className="bg-[var(--surface)] rounded-2xl border border-[var(--surface-border)] p-3 shadow-sm">
        <div className="relative flex items-center bg-[var(--surface-muted)] border border-[var(--surface-border)] rounded-xl focus-within:border-[#0f766e]">
          <div className="relative pl-2">
            <button
              type="button"
              onClick={() => setPlusMenuOpen(!plusMenuOpen)}
              aria-label="Job templates"
              className="w-8 h-8 rounded-lg text-[var(--muted-text)] hover:text-[var(--foreground)] flex items-center justify-center text-lg cursor-pointer"
            >
              +
            </button>
            {plusMenuOpen && (
              <div className="absolute bottom-11 left-0 w-64 bg-[var(--surface)] rounded-xl shadow-xl border border-[var(--surface-border)] p-2 z-50">
                <button
                  type="button"
                  onClick={() => {
                    setPlusMenuOpen(false);
                    setInputPrompt("Send daily market briefing at 8:30 AM");
                  }}
                  className="w-full text-left px-3 py-2 text-xs text-[var(--foreground)] hover:bg-[var(--surface-muted)] rounded-lg"
                >
                  Preset: Daily Briefing
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPlusMenuOpen(false);
                    setInputPrompt("Generate weekly document vault digest every Monday");
                  }}
                  className="w-full text-left px-3 py-2 text-xs text-[var(--foreground)] hover:bg-[var(--surface-muted)] rounded-lg"
                >
                  Preset: Weekly Digest
                </button>
              </div>
            )}
          </div>

          <input
            type="text"
            aria-label="Scheduled job instruction"
            placeholder="Describe a recurring task (e.g. 'Summarize updates every Friday at 5 PM')..."
            value={inputPrompt}
            onChange={(e) => setInputPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void handleCreateJob();
              }
            }}
            className="flex-1 py-3 px-3 text-xs sm:text-sm text-[var(--foreground)] placeholder-[var(--muted-text)] focus:outline-none bg-transparent min-w-0"
          />

          <div className="flex items-center gap-1.5 pr-2">
            <button
              type="button"
              onClick={toggleVoice}
              aria-label="Dictate schedule"
              className={`min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center text-sm ${
                isListening ? "bg-rose-500 text-white animate-pulse" : "text-[var(--muted-text)] hover:text-[var(--foreground)]"
              }`}
              title="Voice scheduling"
            >
              🎙️
            </button>
            <button
              type="button"
              onClick={() => void handleCreateJob()}
              disabled={!inputPrompt.trim()}
              aria-label="Schedule job"
              className="min-w-[36px] min-h-[36px] rounded-full bg-[#0f766e] hover:bg-[#0d9488] disabled:opacity-40 text-white flex items-center justify-center text-sm cursor-pointer"
            >
              ↑
            </button>
          </div>
        </div>
      </div>

      {/* Empty or Populated Job List */}
      {loading ? (
        <div className="rounded-2xl border border-[var(--surface-border)] bg-[var(--surface)] p-8 text-center text-xs text-[var(--muted-text)]">
          Loading scheduled jobs...
        </div>
      ) : jobs.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--surface-border)] bg-[var(--surface)] p-10 text-center space-y-2">
          <h2 className="text-sm font-bold text-[var(--foreground)]">No scheduled jobs configured</h2>
          <p className="text-xs text-[var(--muted-text)] max-w-md mx-auto">
            Sign in and submit an automation prompt above to register a scheduled job with the backend scheduler.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {jobs.map((job) => (
            <div
              key={job.id}
              className="bg-[var(--surface)] rounded-2xl border border-[var(--surface-border)] p-5 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="space-y-1 sm:max-w-xl">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm font-bold text-[var(--foreground)]">{job.name}</h3>
                  <span
                    className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${
                      job.status === "Active"
                        ? "bg-[var(--accent-teal-subtle)] text-[var(--accent-teal)] border-[var(--surface-border)]"
                        : "bg-[var(--surface-muted)] text-[var(--muted-text)] border-[var(--surface-border)]"
                    }`}
                  >
                    {job.status}
                  </span>
                </div>
                <p className="text-xs text-[var(--muted-text)] leading-relaxed">{job.description}</p>
                <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] text-[var(--muted-text)]">
                  <span>{job.schedule}</span>
                  <span>·</span>
                  <span>{job.timezone}</span>
                  <span>·</span>
                  <span>Next: {job.nextRun}</span>
                </div>
              </div>

              <div className="flex items-center gap-2 self-end sm:self-center">
                <button
                  type="button"
                  onClick={() => toggleStatus(job.id)}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-[var(--surface-border)] bg-[var(--accent-teal-subtle)] text-[var(--accent-teal)] cursor-pointer"
                >
                  {job.status === "Active" ? "Pause" : "Resume"}
                </button>
                <button
                  type="button"
                  onClick={() => deleteJob(job.id)}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold text-rose-600 bg-rose-500/10 border border-rose-500/30 cursor-pointer"
                >
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
