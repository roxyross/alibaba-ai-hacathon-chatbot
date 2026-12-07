import React, { useState, useRef, useEffect } from 'react';
import { VoiceInputControl } from '../common/VoiceInputControl';
import './ScheduledJobsView.css';

const rawApiBase = (import.meta as { env: { VITE_API_BASE?: string } }).env.VITE_API_BASE ?? '';
const API_BASE = rawApiBase.endsWith('/api/v1') ? rawApiBase : (rawApiBase ? `${rawApiBase}/api/v1` : '/api/v1');

interface ScheduledJobItem {
  id: string;
  name: string;
  description: string;
  schedule: string;
  timezone: string;
  status: 'Active' | 'Pause';
  next_run?: string;
  last_status?: string;
}

interface JobExecutionItem {
  id: string;
  job_id: string;
  status: string;
  triggered_by: string;
  duration_ms: number;
  result_summary: string | null;
  error_message: string | null;
  created_at: string;
}

interface ScheduledJobsViewProps {
  accessToken: string | null;
  onBack: () => void;
  onNavigateView?: (view: string) => void;
}

export const ScheduledJobsView: React.FC<ScheduledJobsViewProps> = ({
  accessToken,
  onBack,
  onNavigateView,
}) => {
  const [promptText, setPromptText] = useState('');
  const [showPlusMenu, setShowPlusMenu] = useState(false);
  const [selectedModel, setSelectedModel] = useState('Google Gemini 2.0 Flash');
  const [selectedTimezone, setSelectedTimezone] = useState('Asia/Karachi (PKT, UTC+5)');
  const fileUploadRef = useRef<HTMLInputElement>(null);
  const plusMenuRef = useRef<HTMLDivElement>(null);
  const plusButtonRef = useRef<HTMLButtonElement>(null);

  const [chatMessages, setChatMessages] = useState<Array<{ sender: 'user' | 'assistant'; text: string }>>([
    {
      sender: 'assistant',
      text: 'New tasks currently repeat daily at 8:00 AM in the timezone you choose under Tools & Actions. Enter the instructions the agent should follow when the task runs.',
    },
  ]);

  const [jobs, setJobs] = useState<ScheduledJobItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [runningJobId, setRunningJobId] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // History Drawer / Modal state
  const [historyModalJob, setHistoryModalJob] = useState<ScheduledJobItem | null>(null);
  const [executions, setExecutions] = useState<JobExecutionItem[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const historyTriggerRef = useRef<HTMLButtonElement | null>(null);

  const fetchJobs = async () => {
    setIsLoading(true);
    setFetchError(null);
    try {
      const headers: Record<string, string> = {};
      if (accessToken) headers['Authorization'] = `Bearer ${accessToken}`;
      const res = await fetch(`${API_BASE}/jobs`, { headers });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ detail: `HTTP ${res.status}` }));
        throw new Error(err.detail || `Server returned status ${res.status}`);
      }
      const data = await res.json();
      if (Array.isArray(data.jobs)) {
        setJobs(
          data.jobs.map((j: any) => ({
            id: j.id,
            name: j.name,
            description: j.description || '',
            schedule: j.schedule || 'Daily',
            timezone: j.timezone || 'UTC',
            status: j.status === 'Pause' ? 'Pause' : 'Active',
            next_run: j.next_run || '',
            last_status: j.last_status,
          }))
        );
      } else {
        setFetchError('The scheduled jobs service returned an unexpected response.');
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Network error loading scheduled jobs';
      setFetchError(msg);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void fetchJobs();
  }, [accessToken]);

  useEffect(() => {
    if (!showPlusMenu) return;
    const handleKeydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setShowPlusMenu(false);
        plusButtonRef.current?.focus();
      }
    };
    const handlePointerDown = (event: PointerEvent) => {
      if (!plusMenuRef.current?.contains(event.target as Node)) setShowPlusMenu(false);
    };
    document.addEventListener('keydown', handleKeydown);
    document.addEventListener('pointerdown', handlePointerDown);
    return () => {
      document.removeEventListener('keydown', handleKeydown);
      document.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [showPlusMenu]);

  useEffect(() => {
    if (!historyModalJob) return;
    const dialog = document.querySelector<HTMLElement>('[data-scheduled-history-dialog="true"]');
    const focusable = () => Array.from(dialog?.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    ) ?? []).filter((element) => element.offsetParent !== null);
    focusable()[0]?.focus();
    const handleDialogKeydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setHistoryModalJob(null);
        window.requestAnimationFrame(() => historyTriggerRef.current?.focus());
      } else if (event.key === 'Tab') {
        const elements = focusable();
        if (elements.length === 0) return;
        if (event.shiftKey && document.activeElement === elements[0]) {
          event.preventDefault();
          elements[elements.length - 1].focus();
        } else if (!event.shiftKey && document.activeElement === elements[elements.length - 1]) {
          event.preventDefault();
          elements[0].focus();
        }
      }
    };
    document.addEventListener('keydown', handleDialogKeydown);
    return () => {
      document.removeEventListener('keydown', handleDialogKeydown);
      if (historyTriggerRef.current?.isConnected) historyTriggerRef.current.focus();
    };
  }, [historyModalJob]);

  const handleSend = async () => {
    if (!promptText.trim()) return;
    const userPrompt = promptText.trim();
    setChatMessages((prev) => [...prev, { sender: 'user', text: userPrompt }]);
    setPromptText('');

    if (!accessToken) {
      setChatMessages((prev) => [
        ...prev,
        {
          sender: 'assistant',
          text: '🔒 Authentication required: Please sign in to create persistent autonomous background jobs that run 24/7 on the server.',
        },
      ]);
      setActionNotice({
        type: 'error',
        text: 'Please sign in to configure background jobs.',
      });
      return;
    }

    const jobName = userPrompt.length > 35 ? `${userPrompt.slice(0, 35)}...` : userPrompt;
    const jobDesc = `Automated scheduled action configured via prompt: "${userPrompt}". Model: ${selectedModel}`;

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      };
      const res = await fetch(`${API_BASE}/jobs`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: jobName,
          description: jobDesc,
          schedule: 'Every day at 08:00 AM',
          timezone: selectedTimezone,
          prompt: userPrompt,
        }),
      });

      if (res.ok) {
        const data = await res.json();
        const created = data.job;
        const newJob: ScheduledJobItem = {
          id: created.id,
          name: created.name,
          description: created.description,
          schedule: created.schedule,
          timezone: created.timezone,
          status: created.status === 'Pause' ? 'Pause' : 'Active',
          next_run: created.next_run,
        };
        setJobs((prev) => [newJob, ...prev]);
        setChatMessages((prev) => [
          ...prev,
          {
            sender: 'assistant',
            text: `✅ Scheduled task created: **"${newJob.name}"** running on schedule (${selectedTimezone}). Added to your active jobs below.`,
          },
        ]);
        setActionNotice({
          type: 'success',
          text: `Scheduled job "${newJob.name}" registered successfully on server.`,
        });
        return;
      } else {
        const err = await res.json().catch(() => ({ detail: `HTTP ${res.status}` }));
        const errMsg = err.detail || 'Server error creating scheduled job';
        setChatMessages((prev) => [
          ...prev,
          {
            sender: 'assistant',
            text: `❌ Could not register task: ${errMsg}. Please verify parameters and retry.`,
          },
        ]);
        setActionNotice({
          type: 'error',
          text: `Job registration failed: ${errMsg}`,
        });
      }
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : 'Network error';
      setChatMessages((prev) => [
        ...prev,
        {
          sender: 'assistant',
          text: `❌ Network connection failed while scheduling task: ${errMsg}.`,
        },
      ]);
      setActionNotice({
        type: 'error',
        text: `Network failure: ${errMsg}`,
      });
    }
  };

  const toggleJobStatus = async (id: string) => {
    const job = jobs.find((j) => j.id === id);
    if (!job) return;
    const prevStatus = job.status;
    const newStatus: 'Active' | 'Pause' = prevStatus === 'Active' ? 'Pause' : 'Active';

    // Optimistically update
    setJobs((prev) =>
      prev.map((j) => (j.id === id ? { ...j, status: newStatus } : j))
    );

    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (accessToken) headers['Authorization'] = `Bearer ${accessToken}`;
      const res = await fetch(`${API_BASE}/jobs/${id}/status`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ status: newStatus }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.job?.next_run) {
          setJobs((prev) =>
            prev.map((j) => (j.id === id ? { ...j, next_run: data.job.next_run } : j))
          );
        }
        setActionNotice({
          type: 'success',
          text: `Task status changed to ${newStatus}.`,
        });
      } else {
        // Revert on failure
        setJobs((prev) =>
          prev.map((j) => (j.id === id ? { ...j, status: prevStatus } : j))
        );
        setActionNotice({
          type: 'error',
          text: 'Failed to update job status on server.',
        });
      }
    } catch {
      // Revert on error
      setJobs((prev) =>
        prev.map((j) => (j.id === id ? { ...j, status: prevStatus } : j))
      );
      setActionNotice({
        type: 'error',
        text: 'Network error updating job status.',
      });
    }
  };

  const handleRunNow = async (id: string, name: string) => {
    setRunningJobId(id);
    setActionNotice(null);
    try {
      const headers: Record<string, string> = {};
      if (accessToken) headers['Authorization'] = `Bearer ${accessToken}`;
      const res = await fetch(`${API_BASE}/jobs/${id}/run`, {
        method: 'POST',
        headers,
      });
      if (res.ok) {
        const data = await res.json();
        const duration = data.execution?.duration_ms ? ` (${data.execution.duration_ms}ms)` : '';
        setActionNotice({
          type: 'success',
          text: `Task "${name}" ran successfully${duration}! ${data.execution?.result_summary || ''}`,
        });
        if (data.job?.next_run) {
          setJobs((prev) =>
            prev.map((j) => (j.id === id ? { ...j, next_run: data.job.next_run } : j))
          );
        }
      } else {
        const err = await res.json().catch(() => ({}));
        setActionNotice({
          type: 'error',
          text: `Failed to run task: ${err.detail || 'Execution error'}`,
        });
      }
    } catch (err: any) {
      setActionNotice({
        type: 'error',
        text: `Execution failed: ${err.message || 'Network error'}`,
      });
    } finally {
      setRunningJobId(null);
      setTimeout(() => setActionNotice(null), 6000);
    }
  };

  const handleOpenHistory = async (job: ScheduledJobItem) => {
    setHistoryModalJob(job);
    setLoadingHistory(true);
    setExecutions([]);
    setHistoryError(null);
    try {
      const headers: Record<string, string> = {};
      if (accessToken) headers['Authorization'] = `Bearer ${accessToken}`;
      const res = await fetch(`${API_BASE}/jobs/${job.id}/history`, { headers });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.executions)) setExecutions(data.executions);
        else setHistoryError('The execution history service returned an unexpected response.');
      } else {
        setHistoryError('Failed to retrieve execution logs from server.');
      }
    } catch {
      setHistoryError('Network error retrieving history.');
    } finally {
      setLoadingHistory(false);
    }
  };

  const deleteJob = async (id: string) => {
    if (!confirm('Are you sure you want to delete this scheduled job?')) return;
    const originalJobs = [...jobs];
    setJobs((prev) => prev.filter((j) => j.id !== id));

    try {
      const headers: Record<string, string> = {};
      if (accessToken) headers['Authorization'] = `Bearer ${accessToken}`;
      const res = await fetch(`${API_BASE}/jobs/${id}`, {
        method: 'DELETE',
        headers,
      });
      if (res.ok) {
        setActionNotice({
          type: 'success',
          text: 'Scheduled job deleted successfully.',
        });
      } else {
        setJobs(originalJobs);
        setActionNotice({
          type: 'error',
          text: 'Failed to delete scheduled job from server.',
        });
      }
    } catch {
      setJobs(originalJobs);
      setActionNotice({
        type: 'error',
        text: 'Network error deleting scheduled job.',
      });
    }
  };

  return (
    <div className="sched-view">
      {/* Top Header */}
      <header className="sched-view__header">
        <div className="sched-view__header-left">
          <button type="button" className="sched-view__back-btn" onClick={onBack}>
            ← Back to Chat
          </button>
          <h1 className="sched-view__title">Scheduled Automation</h1>
        </div>
        <span className="sched-view__status-pill">Recurring jobs</span>
      </header>

      <div className="sched-view__body">
        {/* Description */}
        <p className="sched-view__desc">
          Ask Roxy-AI to schedule background tasks, set recurring reminders, or monitor APIs autonomously.
        </p>

        {/* Global Notice Toast */}
        {actionNotice && (
          <div className={`sched-notice sched-notice--${actionNotice.type}`} role={actionNotice.type === 'error' ? 'alert' : 'status'}>
            <span>{actionNotice.type === 'success' ? '⚡' : '⚠️'}</span>
            <span className="sched-notice__text">{actionNotice.text}</span>
            <button
              type="button"
              className="sched-notice__close"
              onClick={() => setActionNotice(null)}
              aria-label="Dismiss notification"
            >
              ×
            </button>
          </div>
        )}

        {/* Error Banner with Retry Button */}
        {fetchError && (
          <div className="sched-error-banner" role="alert">
            <div className="sched-error-banner__content">
              <span className="sched-error-banner__icon">⚠️</span>
              <div>
                <h4 className="sched-error-banner__title">Unable to reach Scheduled Jobs service</h4>
                <p className="sched-error-banner__msg">{fetchError}</p>
              </div>
            </div>
            <button
              type="button"
              className="sched-error-banner__retry-btn"
              onClick={() => void fetchJobs()}
              disabled={isLoading}
            >
              {isLoading ? 'Retrying…' : '↻ Retry Connection'}
            </button>
          </div>
        )}

        {/* Chat Messages area */}
        <div className="sched-view__chat-box" role="log" aria-label="Scheduling conversation" aria-live="polite" aria-relevant="additions">
          {chatMessages.map((m, idx) => (
            <div key={idx} className={`sched-bubble sched-bubble--${m.sender}`}>
              {m.text}
            </div>
          ))}
        </div>

        {/* Clean chat-style input bar */}
        <div className="sched-view__input-container">
          <div className="sched-view__input-bar">
            {/* Left: "+" button */}
            <div className="sched-view__plus-wrap" ref={plusMenuRef}>
              <button
                type="button"
                className="sched-view__plus-btn"
                ref={plusButtonRef}
                onClick={() => setShowPlusMenu((v) => !v)}
                title="Tools & Actions"
                aria-label="Tools and actions"
                aria-haspopup="dialog"
                aria-expanded={showPlusMenu}
                aria-controls="scheduled-job-tools-menu"
              >
                +
              </button>

              {/* "+" popup menu */}
              {showPlusMenu && (
                <div className="sched-view__plus-menu" id="scheduled-job-tools-menu" role="dialog" aria-label="Quick actions and scheduling options">
                  <div className="plus-menu__header">Quick Actions & Tools</div>
                  <button
                    type="button"
                    className="plus-menu__item"
                    disabled
                    title="File attachments are not available for scheduled tasks."
                    onClick={() => {
                      fileUploadRef.current?.click();
                      setShowPlusMenu(false);
                    }}
                  >
                    <span>📎</span> Add files (unavailable)
                  </button>
                  <button
                    type="button"
                    className="plus-menu__item"
                    disabled
                    title="Folder attachments are not available for scheduled tasks."
                    onClick={() => {
                      fileUploadRef.current?.click();
                      setShowPlusMenu(false);
                    }}
                  >
                    <span>📁</span> Add folder (unavailable)
                  </button>
                  <button
                    type="button"
                    className="plus-menu__item"
                    onClick={() => {
                      onNavigateView?.('calculator');
                      setShowPlusMenu(false);
                    }}
                  >
                    <span>🧮</span> Calculator (TOOL)
                  </button>
                  <button
                    type="button"
                    className="plus-menu__item"
                    onClick={() => {
                      onNavigateView?.('calendar');
                      setShowPlusMenu(false);
                    }}
                  >
                    <span>📅</span> Calendar & Schedule (EVENTS)
                  </button>
                  <button
                    type="button"
                    className="plus-menu__item"
                    onClick={() => {
                      setPromptText('Write a Python script to monitor API health and alert me');
                      setShowPlusMenu(false);
                    }}
                  >
                    <span>💻</span> Write or edit code
                  </button>
                  <button
                    type="button"
                    className="plus-menu__item"
                    onClick={() => {
                      onNavigateView?.('knowledge_vault');
                      setShowPlusMenu(false);
                    }}
                  >
                    <span>📚</span> Knowledge Vault
                  </button>
                  <button
                    type="button"
                    className="plus-menu__item"
                    onClick={() => {
                      setPromptText('Search the web daily for: ');
                      setShowPlusMenu(false);
                    }}
                  >
                    <span>🌐</span> Search the web
                  </button>
                  <button
                    type="button"
                    className="plus-menu__item"
                    onClick={() => {
                      onNavigateView?.('finance');
                      setShowPlusMenu(false);
                    }}
                  >
                    <span>💰</span> Check finances & balances
                  </button>

                  <div className="plus-menu__divider" />

                  {/* Model Picker */}
                  <div className="plus-menu__model-picker">
                    <label htmlFor="scheduled-job-model-picker">Model Picker</label>
                    <select
                      id="scheduled-job-model-picker"
                      value={selectedModel}
                      onChange={(e) => setSelectedModel(e.target.value)}
                    >
                      <option value="Google Gemini 2.0 Flash">Gemini 2.0 Flash</option>
                      <option value="Anthropic Claude 3.5 Sonnet">Claude 3.5 Sonnet</option>
                      <option value="OpenAI GPT-4o">GPT-4o</option>
                      <option value="DeepSeek R1">DeepSeek R1</option>
                      <option value="Grok 2">Grok 2</option>
                    </select>
                  </div>

                  {/* Timezone selector */}
                  <div className="plus-menu__model-picker">
                    <label htmlFor="scheduled-job-timezone">Timezone</label>
                    <select
                      id="scheduled-job-timezone"
                      value={selectedTimezone}
                      onChange={(e) => setSelectedTimezone(e.target.value)}
                    >
                      <option value="Asia/Karachi (PKT, UTC+5)">Asia/Karachi (UTC+5)</option>
                      <option value="UTC">UTC (Universal Time)</option>
                      <option value="America/New_York (EST, UTC-5)">America/New_York (UTC-5)</option>
                      <option value="Europe/London (BST, UTC+1)">Europe/London (UTC+1)</option>
                      <option value="Asia/Dubai (GST, UTC+4)">Asia/Dubai (UTC+4)</option>
                    </select>
                  </div>
                </div>
              )}
            </div>

            {/* Input Placeholder: "Schedule a task" */}
            <input
              type="text"
              className="sched-view__input"
              aria-label="Scheduled task instructions"
              placeholder="Schedule a task…"
              value={promptText}
              onChange={(e) => setPromptText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSend();
              }}
            />

            {/* Right: centralized voice control + circular send button */}
            <VoiceInputControl
              toolId="scheduled-jobs"
              size="sm"
              showReadAloud={false}
              onTranscript={(t) => setPromptText(t)}
              label="Speak task to schedule"
            />

            <button
              type="button"
              className="sched-view__send-btn"
              onClick={handleSend}
              disabled={!promptText.trim()}
              aria-label="Send scheduled prompt"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <line x1="12" y1="19" x2="12" y2="5" />
                <polyline points="5 12 12 5 19 12" />
              </svg>
            </button>
          </div>
          <input type="file" ref={fileUploadRef} style={{ display: 'none' }} />
        </div>

        {/* Scheduled Jobs in horizontal rows */}
        <div className="sched-view__jobs-section">
          <h2 className="sched-view__section-title">Active & Configured Jobs</h2>

          {isLoading && jobs.length === 0 && !fetchError && (
            <div className="sched-view__loading-state" role="status">
              <span className="sched-spinner" aria-hidden="true" />
              <span>Loading scheduled jobs…</span>
            </div>
          )}

          {jobs.length === 0 && !fetchError && !isLoading && (
            <div className="sched-view__empty-state">
              <div className="sched-view__empty-icon">⏱️</div>
              <h3 className="sched-view__empty-title">No scheduled jobs yet</h3>
              <p className="sched-view__empty-desc">
                New jobs repeat daily at 8:00 AM in your selected timezone. Enter the instructions for the task above.
              </p>
            </div>
          )}

          {jobs.length > 0 && (
            <div className="sched-view__rows">
              {jobs.map((job) => (
                <div key={job.id} className="sched-job-row">
                  <div className="sched-job-row__left">
                    <div className="sched-job-row__title-wrap">
                      <h3 className="sched-job-row__name">{job.name}</h3>
                      <span className={`sched-job-badge sched-job-badge--${job.status.toLowerCase()}`}>
                        {job.status}
                      </span>
                    </div>
                    <p className="sched-job-row__desc">{job.description}</p>
                    <div className="sched-job-row__meta">
                      <span>🕒 Schedule: {job.schedule}</span>
                      <span>•</span>
                      <span>🌐 {job.timezone}</span>
                      {job.next_run && (
                        <>
                          <span>•</span>
                          <span className="sched-job-row__next-run">⏳ Next: {new Date(job.next_run).toLocaleString()}</span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Buttons: Run Now | History | Pause/Resume | Delete */}
                  <div className="sched-job-row__actions">
                    <button
                      type="button"
                      className="job-btn job-btn--run"
                      onClick={() => handleRunNow(job.id, job.name)}
                      disabled={runningJobId === job.id}
                      title="Trigger execution immediately"
                    >
                      {runningJobId === job.id ? '⏳ Running...' : '▶ Run Now'}
                    </button>
                    <button
                      type="button"
                      className="job-btn job-btn--history"
                      onClick={(event) => {
                        historyTriggerRef.current = event.currentTarget;
                        void handleOpenHistory(job);
                      }}
                      title="View execution run logs"
                    >
                      ⏱ History
                    </button>
                    <button
                      type="button"
                      className={`job-btn ${job.status === 'Active' ? 'job-btn--active' : 'job-btn--pause'}`}
                      onClick={() => toggleJobStatus(job.id)}
                      title={job.status === 'Active' ? 'Click to Pause' : 'Click to Resume'}
                    >
                      {job.status === 'Active' ? 'Pause' : 'Resume'}
                    </button>
                    <button
                      type="button"
                      className="job-btn job-btn--delete"
                      onClick={() => deleteJob(job.id)}
                      title="Delete scheduled task"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Execution History Modal / Drawer */}
      {historyModalJob && (
        <div className="sched-modal-overlay" onClick={(event) => {
          if (event.target === event.currentTarget) setHistoryModalJob(null);
        }}>
          <section className="sched-modal" data-scheduled-history-dialog="true" role="dialog" aria-modal="true" aria-labelledby="sched-history-title" tabIndex={-1} onClick={(event) => event.stopPropagation()}>
            <div className="sched-modal__header">
              <div>
                <h3 className="sched-modal__title" id="sched-history-title">Execution History</h3>
                <p className="sched-modal__subtitle">{historyModalJob.name}</p>
              </div>
              <button
                type="button"
                className="sched-modal__close"
                onClick={() => setHistoryModalJob(null)}
                aria-label="Close execution history"
              >
                ×
              </button>
            </div>

            <div className="sched-modal__body">
              {loadingHistory ? (
                <div className="sched-modal__loading">
                  <span className="sched-spinner" />
                  <p>Loading execution history...</p>
                </div>
              ) : historyError ? (
                <div className="sched-modal__error" role="alert">{historyError}</div>
              ) : executions.length === 0 ? (
                <div className="sched-modal__empty">
                  <p>No execution records found for this job yet.</p>
                  <p className="sched-modal__hint">Click "Run Now" to trigger a manual run and generate execution logs.</p>
                </div>
              ) : (
                <div className="sched-modal__list">
                  {executions.map((item) => (
                    <div key={item.id} className="sched-history-item">
                      <div className="sched-history-item__header">
                        <span className={`sched-history-badge sched-history-badge--${item.status}`}>
                          {item.status.toUpperCase()}
                        </span>
                        <span className="sched-history-trigger">
                          Triggered by: <strong>{item.triggered_by}</strong>
                        </span>
                        <span className="sched-history-duration">
                          {item.duration_ms}ms
                        </span>
                        <span className="sched-history-time">
                          {new Date(item.created_at).toLocaleString()}
                        </span>
                      </div>
                      <div className="sched-history-item__content">
                        {item.result_summary && (
                          <div className="sched-history-result">
                            <strong>Result:</strong> {item.result_summary}
                          </div>
                        )}
                        {item.error_message && (
                          <div className="sched-history-error">
                            <strong>Error:</strong> {item.error_message}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="sched-modal__footer">
              <button
                type="button"
                className="sched-modal__btn-secondary"
                onClick={() => setHistoryModalJob(null)}
              >
                Close
              </button>
              <button
                type="button"
                className="job-btn job-btn--run"
                disabled={runningJobId === historyModalJob.id}
                onClick={async () => {
                  await handleRunNow(historyModalJob.id, historyModalJob.name);
                  await handleOpenHistory(historyModalJob);
                }}
              >
                {runningJobId === historyModalJob.id ? 'Running...' : '▶ Run Now Again'}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
