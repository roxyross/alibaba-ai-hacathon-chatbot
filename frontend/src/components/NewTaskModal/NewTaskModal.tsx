import React, { useState, useEffect, useRef } from 'react';
import {
  Sparkles,
  Zap,
  Shield,
  X,
  Code,
  Globe,
  Monitor,
} from 'lucide-react';
import type { DeviceInfo } from '../DeviceHub';
import './NewTaskModal.css';

export interface NewTaskConfig {
  title: string;
  category: string;
  mode: 'autonomous' | 'guided';
  targetDevice?: string;
  targetApp?: string;
  initialPrompt: string;
}

export interface NewTaskModalProps {
  isOpen: boolean;
  onClose: () => void;
  devices: DeviceInfo[];
  onSubmitTask: (task: NewTaskConfig) => void | Promise<void>;
}

export const NewTaskModal: React.FC<NewTaskModalProps> = ({
  isOpen,
  onClose,
  devices,
  onSubmitTask,
}) => {
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('development');
  const [mode, setMode] = useState<'autonomous' | 'guided'>('autonomous');
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>(
    devices.find((d) => d.is_current_host)?.id || devices[0]?.id || ''
  );
  const [targetApp, setTargetApp] = useState('');
  const [initialPrompt, setInitialPrompt] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const isSubmittingRef = useRef(false);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  // Close on Escape key press
  useEffect(() => {
    if (!isOpen) return;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusFrame = window.requestAnimationFrame(() => titleInputRef.current?.focus());
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (!isSubmittingRef.current) onClose();
        return;
      }
      if (e.key === 'Tab' && dialogRef.current) {
        const focusable = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'
        ));
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      window.removeEventListener('keydown', handleKeyDown);
      previouslyFocused?.focus();
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const quickTemplates = [
    {
      title: 'Full-Stack Web App Development',
      category: 'development',
      app: 'Visual Studio Code',
      prompt: 'Scaffold a modern React + TypeScript dashboard with Vite, configure components and tests, and run dev server.',
      icon: <Code size={14} />,
    },
    {
      title: 'Cross-Device Security & Permission Audit',
      category: 'security',
      app: 'ROXY Audit Studio',
      prompt: 'Inspect target-scoped permissions across all registered devices, flag high-risk scopes, and generate security summary.',
      icon: <Shield size={14} />,
    },
    {
      title: 'Web Scraping & Competitive Intelligence',
      category: 'research',
      app: 'Browser Studio',
      prompt: 'Navigate to target technical documentation, extract key API specs, and summarize findings into Knowledge Vault.',
      icon: <Globe size={14} />,
    },
    {
      title: 'Host Process Automation & Health Check',
      category: 'system',
      app: 'Host Machine',
      prompt: 'Scan running processes on primary workstation, analyze memory usage, and report background anomalies.',
      icon: <Monitor size={14} />,
    },
  ];

  const handleApplyTemplate = (tpl: (typeof quickTemplates)[0]) => {
    setTitle(tpl.title);
    setCategory(tpl.category);
    setTargetApp(tpl.app);
    setInitialPrompt(tpl.prompt);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    if (!title.trim() && !initialPrompt.trim()) return;

    setIsSubmitting(true);
    isSubmittingRef.current = true;
    setSubmitError(null);
    try {
      await onSubmitTask({
        title: title.trim() || initialPrompt.slice(0, 40) + '...',
        category,
        mode,
        targetDevice: selectedDeviceId,
        targetApp: targetApp.trim() || undefined,
        initialPrompt: initialPrompt.trim() || title.trim(),
      });
      onClose();
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : 'Could not launch this task. Please try again.');
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <div className="new-task-modal__backdrop" onClick={() => { if (!isSubmitting) onClose(); }}>
      <div
        className="new-task-modal__window"
        ref={dialogRef}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-task-title"
        tabIndex={-1}
      >
        {/* Header */}
        <div className="new-task-modal__header">
          <div className="new-task-modal__title-wrap">
            <div className="new-task-modal__icon-badge">
              <Zap size={20} />
            </div>
            <div>
              <h2 id="new-task-title">Launch New ROXY Task</h2>
              <p className="new-task-modal__subtitle">
                Define an objective for autonomous execution, multi-agent planning, and workspace coordination.
              </p>
            </div>
          </div>
          <button
            type="button"
            className="new-task-modal__close-btn"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>

        {submitError && <div className="new-task-modal__submit-error" role="alert">{submitError}</div>}

        {/* Quick Templates Ribbon */}
        <div className="new-task-modal__templates-section">
          <span className="new-task-modal__section-label">Quick Task Templates:</span>
          <div className="new-task-modal__templates-grid">
            {quickTemplates.map((tpl) => (
              <button
                key={tpl.title}
                type="button"
                className="new-task-modal__template-chip"
                onClick={() => handleApplyTemplate(tpl)}
              >
                {tpl.icon}
                <span>{tpl.title}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="new-task-modal__form">
          <div className="new-task-modal__form-group">
            <label htmlFor="task-title">Task Title / Goal *</label>
            <input
              id="task-title"
              ref={titleInputRef}
              type="text"
              required
              placeholder="e.g. Build and verify payment reconciliation report"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="new-task-modal__input"
            />
          </div>

          <div className="new-task-modal__form-row">
            <div className="new-task-modal__form-group">
              <label htmlFor="task-category">Category</label>
              <select
                id="task-category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="new-task-modal__select"
              >
                <option value="development">Software Engineering</option>
                <option value="research">Deep Research & Insights</option>
                <option value="system">Host & System Automation</option>
                <option value="security">Security & Permissions Audit</option>
                <option value="browser">Web & Browser Navigation</option>
              </select>
            </div>

            <div className="new-task-modal__form-group">
              <label htmlFor="task-device">Target Device</label>
              <select
                id="task-device"
                value={selectedDeviceId}
                onChange={(e) => setSelectedDeviceId(e.target.value)}
                className="new-task-modal__select"
              >
                {devices.length === 0 && <option value="">Host (default)</option>}
                {devices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.device_name} ({d.os_platform.toUpperCase()})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="new-task-modal__form-group">
            <label htmlFor="task-prompt">Detailed Instructions & Constraints</label>
            <textarea
              id="task-prompt"
              rows={3}
              placeholder="Provide specific guidelines, files to inspect, or acceptance criteria..."
              value={initialPrompt}
              onChange={(e) => setInitialPrompt(e.target.value)}
              className="new-task-modal__textarea"
            />
          </div>

          {/* Execution Mode Selector */}
          <div className="new-task-modal__mode-section">
            <span className="new-task-modal__section-label">Execution Strategy:</span>
            <div className="new-task-modal__mode-cards" role="radiogroup" aria-label="Execution Strategy">
              <button
                type="button"
                role="radio"
                aria-checked={mode === 'autonomous'}
                tabIndex={mode === 'autonomous' ? 0 : -1}
                className={`new-task-modal__mode-card ${
                  mode === 'autonomous' ? 'new-task-modal__mode-card--active' : ''
                }`}
                onClick={() => setMode('autonomous')}
                onKeyDown={(event) => {
                  if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
                    event.preventDefault();
                    setMode('guided');
                    event.currentTarget.parentElement?.querySelector<HTMLElement>('[role="radio"][aria-label="Supervised / Guided"]')?.focus();
                  }
                }}
                aria-label="Autonomous Operator"
              >
                <div className="new-task-modal__mode-header">
                  <Sparkles size={16} className="new-task-modal__mode-icon" />
                  <span className="new-task-modal__mode-name">Autonomous Operator</span>
                </div>
                <p className="new-task-modal__mode-desc">
                  ROXY self-plans, inspects environment, attempts actions, and self-corrects via
                  multi-tier fallbacks without pausing for low-risk approvals.
                </p>
              </button>

              <button
                type="button"
                role="radio"
                aria-checked={mode === 'guided'}
                tabIndex={mode === 'guided' ? 0 : -1}
                className={`new-task-modal__mode-card ${
                  mode === 'guided' ? 'new-task-modal__mode-card--active' : ''
                }`}
                onClick={() => setMode('guided')}
                onKeyDown={(event) => {
                  if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
                    event.preventDefault();
                    setMode('autonomous');
                    event.currentTarget.parentElement?.querySelector<HTMLElement>('[role="radio"][aria-label="Autonomous Operator"]')?.focus();
                  }
                }}
                aria-label="Supervised / Guided"
              >
                <div className="new-task-modal__mode-header">
                  <Shield size={16} className="new-task-modal__mode-icon" />
                  <span className="new-task-modal__mode-name">Supervised / Guided</span>
                </div>
                <p className="new-task-modal__mode-desc">
                  Requires explicit user confirmation before executing file writes, process terminations,
                  or external webhooks.
                </p>
              </button>
            </div>
          </div>

          {/* Actions */}
          <div className="new-task-modal__actions">
            <button
              type="button"
              className="new-task-modal__btn new-task-modal__btn--secondary"
              onClick={onClose}
              disabled={isSubmitting}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="new-task-modal__btn new-task-modal__btn--primary"
              disabled={isSubmitting}
            >
              <Zap size={15} />
              <span>{isSubmitting ? 'Launching...' : 'Launch Autonomous Task'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default NewTaskModal;
