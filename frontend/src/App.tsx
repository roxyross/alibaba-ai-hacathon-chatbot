import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Zap,
  Users,
  Pin,
  Settings,
  Sun,
  Moon,
  PanelLeftOpen,
} from 'lucide-react';
import { I18nProvider } from './i18n';
import { AuthProvider, AuthGate, useAuth } from './auth';
import { ChatWindow } from './components/ChatWindow';
import { SessionSidebar, type AppView } from './session';
import { useSessions, type ChatSession, type CreateSessionInput } from './session';
import { useSessionMessages } from './chat_history';
import { type ModelSelection } from './model_provider';
import { useChat } from './hooks/useChat';
import {
  SensitiveActionConfirm,
  useSensitiveConfirm,
} from './components/SensitiveActionConfirm/SensitiveActionConfirm';
import { EmailSendPanel } from './components/EmailSendPanel/EmailSendPanel';
import { VoiceSession } from './components/VoiceSession/VoiceSession';
import { DocumentUpload } from './components/DocumentUpload';
import { Calculator } from './components/Calculator/Calculator';
import { CalendarView } from './components/Calendar/CalendarView';
import { SettingsModal } from './components/SettingsModal';
import type { TabKey } from './components/SettingsModal/SettingsModal';
import { ToastContainer, type ToastMessage } from './components/common/Toast';
import { PricingPage } from './components/PricingPage/PricingPage';
import { ImageStudio } from './components/ImageStudio/ImageStudio';
import { VideoStudio } from './components/VideoStudio/VideoStudio';
import { KnowledgeVault } from './components/KnowledgeVault/KnowledgeVault';
import { WorkspaceHub } from './components/WorkspaceHub/WorkspaceHub';
import { ScheduledJobsView } from './components/ScheduledJobsView/ScheduledJobsView';
import { FinanceView } from './components/FinanceView/FinanceView';
import { UsageView } from './components/UsageView/UsageView';
import { BillingView } from './components/BillingView/BillingView';
import { PaymentMethodView } from './components/PaymentMethodView/PaymentMethodView';
import { ResearchHub } from './components/ResearchHub/ResearchHub';
import { BrowserStudio } from './components/BrowserStudio/BrowserStudio';
import { StudyStudio } from './components/StudyStudio/StudyStudio';
import { CodingStudio } from './components/CodingStudio/CodingStudio';
import { MemoryStudio } from './components/MemoryStudio/MemoryStudio';
import { AuditStudio } from './components/AuditStudio/AuditStudio';
import { ConnectorsHub } from './components/ConnectorsHub/ConnectorsHub';
import { DeviceHub, type DeviceInfo } from './components/DeviceHub';
import { ControlCenter } from './components/ControlCenter/ControlCenter';
import { TrustCenter } from './components/TrustCenter/TrustCenter';
import { RoxyCommandBar } from './components/CommandBar';
import { NewTaskModal, type NewTaskConfig } from './components/NewTaskModal';
import { CoworkWorkspace } from './components/CoworkWorkspace';
import { ReminderAlarmToast } from './components/Reminders/ReminderAlarmToast';
import { platformBridge } from './platform';
import './App.css';
import './components/DocumentUpload/DocumentUpload.css';


const API_BASE =
  (import.meta as { env: { VITE_API_BASE?: string } }).env.VITE_API_BASE ??
  '/api/v1';

const RUNTIME_URL =
  (import.meta as { env: { VITE_RUNTIME_URL?: string } }).env.VITE_RUNTIME_URL ||
  API_BASE;

const DEFAULT_MODEL_SELECTION: ModelSelection = { provider: 'gemini', model: 'gemini-4-argon' };

function readPreferredModelSelection(): ModelSelection {
  if (typeof window === 'undefined') return DEFAULT_MODEL_SELECTION;
  try {
    const stored = localStorage.getItem('roxy_model_selection');
    if (!stored) return DEFAULT_MODEL_SELECTION;
    const parsed = JSON.parse(stored) as Partial<ModelSelection>;
    if (
      typeof parsed.provider === 'string' && parsed.provider.length > 0 && parsed.provider.length <= 80 &&
      typeof parsed.model === 'string' && parsed.model.length > 0 && parsed.model.length <= 160 &&
      parsed.provider !== 'runtime' && parsed.model !== 'coordinator'
    ) {
      return { provider: parsed.provider, model: parsed.model };
    }
  } catch {
    // A malformed local preference should fall back to the existing default model.
  }
  return DEFAULT_MODEL_SELECTION;
}

const WORKSPACE_LABELS: Record<AppView, string> = {
  chat: 'Chat',
  coding: 'Code Studio (IDE)',
  browser: 'Browser Studio',
  research: 'Deep Research',
  device_hub: 'Universal App Control',
  image_studio: 'Image Studio',
  video_studio: 'Video Studio',
  knowledge_vault: 'Knowledge Vault',
  memory: 'Memory Studio',
  documents: 'Documents & Vault',
  study: 'Study Studio',
  calendar: 'Calendar & Agendas',
  email: 'Email Hub',
  voice: 'Voice Session',
  jobs: 'Scheduled Jobs',
  calculator: 'Calculator',
  finance: 'Finance & Banking',
  billing: 'Billing & Plans',
  payment_methods: 'Payment Methods',
  pricing: 'Pricing Plans',
  usage: 'Usage & Telemetry',
  connectors: 'Connectors Hub',
  control_center: 'Control Center',
  trust_center: 'Trust & Safety',
  audit: 'Audit & Security',
  workspace_hub: 'Workspace Hub',
};

function detectGreetingMessage(text: string): string | null {
  const patterns: Record<string, { regex: RegExp; greeting: string }> = {
    urdu: {
      regex: /\b(assalam\s*o\s*alaikum|salam|kese\s*ho|kia\s*hal\s*hai|adab|khushamdeed)\b/i,
      greeting: 'Assalam o alaikum! Welcome to ROXY AI. Ready when you are — how can I assist you today?',
    },
    english: {
      regex: /\b(hello|hi|hey|good\s+morning|good\s+afternoon|good\s+evening|greetings|howdy)\b/i,
      greeting: 'Hello! Welcome back to ROXY AI. Ready when you are — how can I assist you today?',
    },
    arabic: {
      regex: /\b(marhaban|ahlan|salam\s+alaykum|sabah\s+al\s*khair)\b/i,
      greeting: 'Marhaban! Ahlan wa sahlan. ROXY AI is ready when you are. How may I help you?',
    },
    spanish: {
      regex: /\b(hola|buenos\s+dias|buenas\s+tardes|que\s+tal)\b/i,
      greeting: '¡Hola! Bienvenido a ROXY AI. Listo cuando tú lo estés. ¿En qué puedo ayudarte hoy?',
    },
    french: {
      regex: /\b(bonjour|salut|bonsoir|bienvenue)\b/i,
      greeting: "Bonjour! Bienvenue sur ROXY AI. Prêt quand vous l'êtes. Que pouvons-nous faire ensemble aujourd'hui?",
    },
    hindi: {
      regex: /\b(namaste|namaskar|kaise\s+ho)\b/i,
      greeting: 'Namaste! Welcome back to ROXY AI. Ready when you are — how can I assist you?',
    },
  };

  for (const key of Object.keys(patterns)) {
    if (patterns[key].regex.test(text)) {
      return patterns[key].greeting;
    }
  }
  return null;
}

export function ChatScreen() {
  const { accessToken, signOut, user } = useAuth();
  const {
    sessions,
    loading: sessionsLoading,
    error: sessionsError,
    refresh: refreshSessions,
    create: createSession,
    rename: renameSession,
    togglePin: togglePinSession,
    toggleArchive: toggleArchiveSession,
    remove: removeSession,
  } = useSessions();

  const [activeSession, setActiveSession] = useState<ChatSession | null>(null);
  // Dual-mode workflow: 'chat' for general conversation/search, 'task' for coding tasks
  const [mode, setMode] = useState<'chat' | 'task'>('chat');

  // Default to Google Gemini 4 Argon
  const [modelSelection, setModelSelection] = useState<ModelSelection | null>(readPreferredModelSelection);
  useEffect(() => {
    try {
      if (modelSelection) localStorage.setItem('roxy_model_selection', JSON.stringify(modelSelection));
      else localStorage.removeItem('roxy_model_selection');
    } catch {
      // Model preference persistence is optional and must not interrupt chat.
    }
  }, [modelSelection]);
  const [activeView, setActiveView] = useState<AppView>(() => {
    if (typeof window !== 'undefined' && window.location.pathname.startsWith('/code-studio')) {
      return 'coding';
    }
    return 'chat';
  });

  // Sync /code-studio route with browser history
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (activeView === 'coding') {
      if (window.location.pathname !== '/code-studio') {
        window.history.pushState(null, '', '/code-studio');
      }
    } else {
      if (window.location.pathname === '/code-studio') {
        window.history.pushState(null, '', '/');
      }
    }
  }, [activeView]);

  // Handle browser back/forward buttons
  useEffect(() => {
    const handlePopState = () => {
      if (window.location.pathname.startsWith('/code-studio')) {
        setActiveView('coding');
      } else if (activeView === 'coding') {
        setActiveView('chat');
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [activeView]);

  // Global keyboard shortcut (Ctrl+Alt+I) to toggle Code Studio directly
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.altKey && (e.key === 'i' || e.key === 'I')) {
        e.preventDefault();
        setActiveView((prev) => (prev === 'coding' ? 'chat' : 'coding'));
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Auth modal state for on-demand sign in / sign up & trial limit prompts
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'signin' | 'signup'>('signin');
  const [authModalMessage, setAuthModalMessage] = useState<string | null>(null);

  const openAuth = useCallback((targetMode: 'signin' | 'signup', message?: string) => {
    setAuthModalMode(targetMode);
    setAuthModalMessage(message ?? null);
    setIsAuthModalOpen(true);
  }, []);

  // Light / Dark mode toggle with persistent state (defaulting to soft off-white light mode)
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    const saved = localStorage.getItem('roxy-theme');
    return saved === 'dark' ? 'dark' : 'light';
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('roxy-theme', theme);
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  // Desktop sidebar collapse state
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    return localStorage.getItem('roxy-sidebar-collapsed') === 'true';
  });

  // Settings Modal state
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<TabKey>('profile');

  // Warm Greeting banner state
  const [warmGreeting, setWarmGreeting] = useState<string | null>(null);

  // Interactive Pin menu state
  const [isPinnedMenuOpen, setIsPinnedMenuOpen] = useState(false);
  const [pinnedItems, setPinnedItems] = useState<Array<{ id: string; title: string; type: string }>>(() => {
    try {
      const saved = localStorage.getItem('roxy_pinned_items');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // Authenticated enrolled devices
  const [devices, setDevices] = useState<DeviceInfo[]>([]);

  useEffect(() => {
    if (!accessToken) {
      setDevices([]);
      return;
    }
    fetch(`${API_BASE}/devices`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    })
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => {
        if (Array.isArray(data)) {
          setDevices(data);
        }
      })
      .catch(() => setDevices([]));
  }, [accessToken]);

  const unpinItem = useCallback((id: string) => {
    setPinnedItems((prev) => {
      const next = prev.filter((p) => p.id !== id);
      localStorage.setItem('roxy_pinned_items', JSON.stringify(next));
      window.dispatchEvent(new Event('roxy-pins-updated'));
      return next;
    });
  }, []);

  // Sync pinned items across sidebar and header menu bar
  useEffect(() => {
    const handlePinsSync = () => {
      try {
        const saved = localStorage.getItem('roxy_pinned_items');
        if (saved) {
          setPinnedItems(JSON.parse(saved));
        }
      } catch {
        // ignore JSON parse error
      }
    };
    window.addEventListener('storage', handlePinsSync);
    window.addEventListener('roxy-pins-updated', handlePinsSync);
    return () => {
      window.removeEventListener('storage', handlePinsSync);
      window.removeEventListener('roxy-pins-updated', handlePinsSync);
    };
  }, []);

  // Global Toast state
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const addToast = useCallback((type: 'success' | 'info' | 'warning' | 'error', message: string) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`;
    setToasts((prev) => [...prev, { id, type, message }]);
  }, []);

  // Universal Command Bar & Omnibar (Ctrl+K)
  const [isCommandBarOpen, setIsCommandBarOpen] = useState(false);

  // New Task Configuration Modal (Ctrl+N)
  const [isNewTaskModalOpen, setIsNewTaskModalOpen] = useState(false);

  // Cowork Split-Screen Workspace Mode
  const [isCoworkMode, setIsCoworkMode] = useState(false);

  // Platform client device registration and deep link routing
  useEffect(() => {
    if (accessToken) {
      platformBridge.registerDeviceWithBackend(API_BASE, accessToken).catch((err) => {
        console.warn('Device registration skipped/failed:', err);
      });
    }
  }, [accessToken]);

  useEffect(() => {
    return platformBridge.onDeepLink((route) => {
      const v = (route.view || '').toLowerCase();
      if (v === 'coding' || v === 'code' || v === 'ide') {
        setActiveView('coding');
      } else if (v === 'chat') {
        setActiveView('chat');
        if (route.params?.openTask === 'true' || route.taskId) {
          setIsNewTaskModalOpen(true);
        }
      } else if (v === 'calendar') {
        setActiveView('calendar');
      } else if (v === 'billing') {
        setActiveView('billing');
      } else if (v === 'device_hub' || v === 'device' || v === 'devices') {
        setActiveView('device_hub');
      } else if (v === 'workspace_hub' || v === 'project') {
        setActiveView('workspace_hub');
      } else if (v === 'settings') {
        setIsSettingsOpen(true);
      }
    });
  }, []);

  // Global shortcuts: Ctrl+K (Command Bar), Ctrl+N (New Task), Ctrl+, (settings), ? (help/shortcuts)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const isInput = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA';

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsCommandBarOpen((v) => !v);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        setIsNewTaskModalOpen(true);
      } else if ((e.metaKey || e.ctrlKey) && e.key === ',') {
        e.preventDefault();
        setIsSettingsOpen(true);
      } else if (!isInput && e.key === '?') {
        e.preventDefault();
        setIsSettingsOpen(true);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // History for the active session, if any.
  const history = useSessionMessages(activeSession?.id ?? null);

  // Live chat state with fast token-by-token SSE streaming.
  const isRuntime = modelSelection?.provider === 'runtime';
  const chat = useChat({
    apiBase: isRuntime ? undefined : API_BASE,
    runtimeUrl: isRuntime ? RUNTIME_URL : undefined,
    provider: modelSelection?.provider,
    model: modelSelection?.model,
    sessionId: activeSession?.id ?? undefined,
    accessToken,
    agentOverride: mode === 'task' ? 'coding' : undefined,
    streaming: true,
  });

  // Sensitive action confirmation
  const {
    pendingConfirmation,
    triggerConfirmation,
    clearConfirmation,
    confirm: confirmSensitive,
  } = useSensitiveConfirm({ accessToken });

  // Mobile sidebar visibility
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // Close mobile sidebar on Escape key
  useEffect(() => {
    if (!sidebarOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        setSidebarOpen(false);
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [sidebarOpen]);

  // Rehydrate active session across page refresh and browser reopen
  useEffect(() => {
    if (!activeSession && sessions.length > 0) {
      const savedSessionId = localStorage.getItem('roxy_active_session_id');
      if (savedSessionId) {
        const found = sessions.find((s) => s.id === savedSessionId);
        if (found) {
          setActiveSession(found);
          const sessType = found.session_type === 'task' || found.title?.startsWith('[Task]') || found.model === 'code_generation' ? 'task' : 'chat';
          setMode(sessType);
          setModelSelection({ provider: found.provider, model: found.model });
        }
      }
    }
  }, [sessions, activeSession]);

  // When switching between Chat and Task modes via sidebar toggle
  const handleModeChange = useCallback(
    (newMode: 'chat' | 'task') => {
      setMode(newMode);
      chat.clearMessages();
      setActiveSession(null);
      localStorage.removeItem('roxy_active_session_id');
      setModelSelection((prev) => prev ?? { provider: 'runtime', model: 'coordinator' });
      setActiveView('chat');
      void refreshSessions();
    },
    [chat, refreshSessions],
  );

  // When the user clicks a past session, adopt its model and mode.
  const handleSelectSession = useCallback(
    (s: ChatSession) => {
      chat.clearMessages();
      setActiveSession(s);
      localStorage.setItem('roxy_active_session_id', s.id);
      const sessType = s.session_type === 'task' || s.title?.startsWith('[Task]') || s.model === 'code_generation' ? 'task' : 'chat';
      setMode(sessType);
      setModelSelection({ provider: s.provider, model: s.model });
      setActiveView('chat');
    },
    [chat],
  );

  // "New chat" — clear active session, set mode to 'chat', and switch back to chat view.
  const handleNewChat = useCallback(() => {
    setMode('chat');
    chat.clearMessages();
    setActiveSession(null);
    localStorage.removeItem('roxy_active_session_id');
    setModelSelection((prev) => prev ?? { provider: 'runtime', model: 'coordinator' });
    setActiveView('chat');
    void history.reload();
    void refreshSessions();
  }, [chat, history, refreshSessions]);

  // Immediate persistent deletion of session with active-session cleanup
  const handleDeleteSession = useCallback(
    async (id: string) => {
      if (activeSession?.id === id) {
        setActiveSession(null);
        chat.clearMessages();
        localStorage.removeItem('roxy_active_session_id');
      }
      await removeSession(id);
      void refreshSessions();
    },
    [activeSession, chat, removeSession, refreshSessions],
  );

  // "New task" — clear active session, set mode to 'task' (for coding), and switch back to chat view.
  const handleNewTask = useCallback(() => {
    if (!accessToken && !user) {
      openAuth('signin', 'Please sign in to use Task & Code Generation mode.');
      return;
    }
    setMode('task');
    chat.clearMessages();
    setActiveSession(null);
    localStorage.removeItem('roxy_active_session_id');
    setModelSelection((prev) => prev ?? { provider: 'runtime', model: 'coordinator' });
    setActiveView('chat');
    void history.reload();
    void refreshSessions();
  }, [accessToken, user, openAuth, chat, history, refreshSessions]);

  // After a turn completes in a brand-new session, adopt it
  // Immediate optimistic turn state: ensures user message appears instantaneously
  // upon submit (0ms), before createSession network round-trip, and remains visible
  // throughout Thinking, Planning, Synthesizing, Streaming, and Final Persisted state.
  const [optimisticTurn, setOptimisticTurn] = useState<{ id: string; role: 'user'; content: string } | null>(null);

  // After a turn completes in a brand-new session, adopt it
  // as the active session so the sidebar highlights it.
  const handleSend = useCallback(
    async (text: string, sessionOverride?: ChatSession) => {
      // Free 1-prompt preview check for unauthenticated guests
      if (!accessToken && !user) {
        const GUEST_PROMPT_KEY = 'roxy_guest_prompt_count';
        const count = parseInt(localStorage.getItem(GUEST_PROMPT_KEY) || '0', 10);
        if (count >= 1) {
          openAuth(
            'signin',
            "You have used your 1 free preview prompt! Sign in with Google, GitHub, or Email to continue chatting with ROXY AI.",
          );
          return;
        }
        localStorage.setItem(GUEST_PROMPT_KEY, String(count + 1));
      }

      // 0ms Optimistic render: user prompt appears immediately before any network calls
      const optId = `opt-user-${Date.now()}`;
      setOptimisticTurn({ id: optId, role: 'user', content: text });

      // Detect greeting in any language and convert to warm personalized greeting
      const detected = detectGreetingMessage(text);
      if (detected) {
        setWarmGreeting(detected);
      }

      const activeModel = modelSelection ?? { provider: 'runtime', model: 'coordinator' };
      let session = sessionOverride ?? activeSession;
      if (!session && (accessToken || user)) {
        try {
          const isPureGreeting = Boolean(detected) && text.trim().split(/\s+/).length <= 5;
          const initialTitle = mode === 'task'
            ? `[Task] ${text.trim().slice(0, 32)}`
            : isPureGreeting
              ? 'New Conversation'
              : (text.trim().slice(0, 36) || 'New chat');
          session = await createSession({
            provider: activeModel.provider,
            model: activeModel.model,
            session_type: mode,
            title: initialTitle,
          } satisfies CreateSessionInput);
          setActiveSession(session);
          localStorage.setItem('roxy_active_session_id', session.id);
          void refreshSessions();
        } catch {
          // If session creation fails, proceed with ephemeral chat
        }
      }

      try {
        await chat.sendMessage(text, session?.id);
      } finally {
        setOptimisticTurn(null);
      }

      // Refresh history and sessions once the server has persisted the turn.
      if (session?.id) {
        window.setTimeout(() => {
          void history.reload();
          void refreshSessions();
        }, 400);
        window.setTimeout(() => {
          void history.reload();
          void refreshSessions();
        }, 2000);
      }
    },
    [activeSession, modelSelection, createSession, chat, history, mode, accessToken, user, openAuth, refreshSessions],
  );

  // Phase 20: Launch structured autonomous / guided task session
  const handleLaunchNewTask = useCallback(
    async (taskConfig: NewTaskConfig) => {
      try {
        const title = `[Task] ${taskConfig.title}`;
        const newSession = await createSession({
          provider: modelSelection?.provider || 'gemini',
          model: modelSelection?.model || 'gemini-4-argon',
          title,
          session_type: 'task',
        });
        setActiveSession(newSession);
        setMode('task');
        setActiveView('chat');
        localStorage.setItem('roxy_active_session_id', newSession.id);
        addToast('success', `Task session "${taskConfig.title}" initiated`);

        const promptText = `Initiating Task: ${taskConfig.title}\nCategory: ${taskConfig.category}\nExecution Strategy: ${taskConfig.mode}\nTarget Device: ${taskConfig.targetDevice || 'host'}\n\nObjective & Instructions:\n${taskConfig.initialPrompt}`;
        setTimeout(() => {
          void handleSend(promptText, newSession);
        }, 120);
      } catch (err) {
        addToast('error', `Failed to initialize task: ${(err as Error).message}`);
        throw err;
      }
    },
    [addToast, createSession, handleSend, modelSelection],
  );

  // Message pinning persistent state (survives refresh and logout/login)
  const [pinnedMessageIds, setPinnedMessageIds] = useState<Set<string>>(() => {
    try {
      const saved = localStorage.getItem('roxy_pinned_message_ids');
      return new Set(saved ? JSON.parse(saved) : []);
    } catch {
      return new Set();
    }
  });

  const handlePinMessage = useCallback((id: string, pinned: boolean) => {
    setPinnedMessageIds((prev) => {
      const next = new Set(prev);
      if (pinned) {
        next.add(id);
      } else {
        next.delete(id);
      }
      try {
        localStorage.setItem('roxy_pinned_message_ids', JSON.stringify([...next]));
      } catch {
        /* ignore storage error */
      }
      return next;
    });
  }, []);

  const handleDeleteMessage = useCallback(
    async (id: string) => {
      try {
        await history.deleteMessage(id);
      } catch {
        chat.clearMessages();
      }
    },
    [history, chat],
  );

  const handleShareSession = useCallback((session: ChatSession) => {
    const url = `${window.location.origin}?session=${session.id}`;
    if (navigator.clipboard) {
      void navigator.clipboard.writeText(url);
      addToast('success', 'Conversation link copied to clipboard!');
    }
  }, [addToast]);

  // The messages the chat window renders: combines persisted history + in-flight
  // streaming message. When streaming or before DB refresh, live turns are rendered
  // immediately so responses never vanish.
  const renderedMessages = useMemo(() => {
    const toUi = (m: { role: 'user' | 'assistant' | 'system'; content: string; id?: string }) => ({
      id: m.id,
      role: m.role as 'user' | 'assistant',
      content: m.content,
      isPinned: m.id ? pinnedMessageIds.has(m.id) : false,
    });

    const historyUi = activeSession ? history.messages.map(toUi) : [];
    const chatUi = chat.messages.map(toUi);

    // If optimistic turn is active and not yet present in chat.messages or history, display it immediately
    const optList = optimisticTurn &&
      !chatUi.some((m) => m.content === optimisticTurn.content) &&
      !historyUi.some((m) => m.content === optimisticTurn.content)
        ? [toUi(optimisticTurn)]
        : [];

    if (!activeSession) {
      return [...optList, ...chatUi];
    }

    if (chat.messages.length === 0) {
      return [...historyUi, ...optList];
    }

    // Check if the chat.messages turn is already in history
    if (chat.isStreaming) {
      // Find in-flight streaming assistant message
      const liveUser = chat.messages.find((m) => m.role === 'user');
      const liveAssistant = [...chat.messages].reverse().find((m) => m.role === 'assistant');

      const historyHasUser = liveUser && historyUi.some(
        (hm) => (hm.id && (liveUser as any)?.id && hm.id === (liveUser as any).id) ||
                (hm.role === 'user' && hm.content === liveUser.content)
      );

      if (historyHasUser) {
        return liveAssistant ? [...historyUi, toUi(liveAssistant)] : historyUi;
      }
      return [...historyUi, ...optList, ...chatUi];
    }

    // Not streaming: check if any chat.messages are not yet persisted in historyUi
    const unpersisted: typeof chat.messages = [];
    for (const m of chat.messages) {
      const exists = historyUi.some(
        (hm) => (hm.id && (m as any)?.id && hm.id === (m as any).id) ||
                (hm.role === m.role && hm.content === m.content && hm.content.length > 0)
      );
      if (!exists) {
        unpersisted.push(m);
      }
    }

    return unpersisted.length > 0
      ? [...historyUi, ...unpersisted.map(toUi)]
      : historyUi;
  }, [activeSession, history.messages, chat.messages, chat.isStreaming, pinnedMessageIds, optimisticTurn]);

  return (
    <div className={`app${sidebarOpen ? ' app--sidebar-open' : ''}${activeView === 'coding' ? ' app--code-studio' : ''}${activeView === 'device_hub' ? ' app--device-hub' : ''}`}>
      {/* Mobile overlay behind sidebar */}
      {sidebarOpen && (
        <div
          className="app__sidebar-overlay"
          aria-hidden="true"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <SessionSidebar
        isCollapsed={sidebarCollapsed}
        onCloseSidebar={() => {
          setSidebarOpen(false);
          setSidebarCollapsed(true);
          localStorage.setItem('roxy-sidebar-collapsed', 'true');
        }}
        onOpenSidebar={() => {
          setSidebarCollapsed(false);
          localStorage.setItem('roxy-sidebar-collapsed', 'false');
        }}
        isAuthenticated={!!(accessToken || user)}
        onOpenAuth={openAuth}
        onOpenSettings={(tab) => {
          setSettingsInitialTab(tab ?? 'profile');
          setIsSettingsOpen(true);
        }}
        activeSessionId={activeSession?.id ?? null}
        activeView={activeView}
        mode={mode}
        sessions={sessions}
        loading={sessionsLoading}
        error={sessionsError}
        onRetrySessions={() => void refreshSessions()}
        onRename={renameSession}
        onRemove={handleDeleteSession}
        onTogglePin={(id, pinned) => togglePinSession(id, pinned)}
        onToggleArchive={(id, archived) => toggleArchiveSession(id, archived)}
        onShare={handleShareSession}
        onModeChange={handleModeChange}
        onSelect={(s) => { handleSelectSession(s); setSidebarOpen(false); }}
        onNewChat={() => { handleNewChat(); setSidebarOpen(false); }}
        onNewTask={() => { handleNewTask(); setIsNewTaskModalOpen(true); setSidebarOpen(false); }}
        onViewChange={(view) => {
          if (!accessToken && !user && view !== 'chat') {
            const viewLabels: Record<AppView, string> = {
              chat: 'Chat',
              pricing: 'Pricing Plans',
              image_studio: 'Image Studio',
              video_studio: 'Video Studio',
              knowledge_vault: 'Knowledge Vault',
              workspace_hub: 'Workspace Hub',
              jobs: 'Scheduled Jobs',
              finance: 'Finance Dashboard',
              usage: 'Usage & Credits',
              billing: 'Billing & Subscriptions',
              payment_methods: 'Payment Methods',
              email: 'Email Sending',
              voice: 'Voice Mode',
              documents: 'Document Upload',
              calculator: 'Calculator',
              calendar: 'Calendar View',
              research: 'Deep Research',
              browser: 'Browser Studio',
              study: 'Study Studio',
              coding: 'Coding Studio',
              memory: 'Memory Studio',
              audit: 'Audit & Security Studio',
              connectors: 'Connectors & MCP Hub',
              device_hub: 'Device & App Control',
              control_center: 'Control Center',
              trust_center: 'Trust & Safety Center',
            };
            openAuth('signin', `Please sign in to access ${viewLabels[view] || 'this feature'}.`);
            return;
          }
          setActiveView(view);
          setSidebarOpen(false);
        }}
      />

      <div className="app__main">
        <header className="app__header">
          <div className="app__header-left">
            <button
              type="button"
              className="app__hamburger"
              aria-label="Toggle sidebar"
              onClick={() => setSidebarOpen((v) => !v)}
            >
              {sidebarOpen ? (
                /* X mark */
                <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                  <path d="M4 4l12 12M16 4L4 16" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
                </svg>
              ) : (
                /* Hamburger */
                <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                  <path d="M3 5h14M3 10h14M3 15h14" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
                </svg>
              )}
            </button>

            {/* Clear Open Sidebar button when closed/collapsed */}
            {sidebarCollapsed && (
              <button
                type="button"
                className="app__open-sidebar-btn"
                onClick={() => {
                  setSidebarCollapsed(false);
                  localStorage.setItem('roxy-sidebar-collapsed', 'false');
                }}
                title="Open Sidebar"
                aria-label="Open Sidebar"
                data-tooltip="Open Sidebar"
              >
                <PanelLeftOpen size={16} strokeWidth={2} />
              </button>
            )}

            <h1 className="app__title">
              ROXY <span>AI</span>
            </h1>

            {activeView !== 'chat' && (
              <div className="app__workspace-title-badge" title={`Current Workspace: ${WORKSPACE_LABELS[activeView] || activeView}`}>
                <span className="app__workspace-title-dot" />
                <span className="app__workspace-title-text">{WORKSPACE_LABELS[activeView] || activeView}</span>
              </div>
            )}

            {mode === 'task' && activeView === 'chat' && (
              <div className="app__task-title-badge" title="Active Developer Task">
                <span className="app__task-title-dot" />
                <span className="app__task-title-text">
                  {activeSession?.title ? activeSession.title.replace(/^\[Task\]\s*/, '') : 'New Task'}
                </span>
                <span className="app__task-branch-pill">main</span>
              </div>
            )}

            {/* Prominent Command Omnibar trigger button in top bar */}
            <button
              type="button"
              className="app__header-search-btn"
              onClick={() => setIsCommandBarOpen(true)}
              title="Open ROXY Command Omnibar (Ctrl+K)"
              aria-label="Roxy Command Omnibar"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="11" cy="11" r="8"/>
                <line x1="21" y1="21" x2="16.65" y2="16.65"/>
              </svg>
              <span className="app__header-search-text">Command / Search…</span>
              <kbd className="app__header-search-kbd">Ctrl+K</kbd>
            </button>

            {/* Quick Action: New Task */}
            <button
              type="button"
              className="app__header-quick-action app__header-quick-action--task"
              onClick={() => setIsNewTaskModalOpen(true)}
              title="Launch Autonomous / Guided Task (Ctrl+N)"
              aria-label="New Task"
            >
              <Zap size={14} className="app__header-quick-icon" strokeWidth={2.2} />
              <span>New Task</span>
            </button>

            {/* Quick Action: Cowork Mode Toggle */}
            <button
              type="button"
              className={`app__header-quick-action app__header-quick-action--cowork ${isCoworkMode ? 'app__header-quick-action--active' : ''}`}
              onClick={() => setIsCoworkMode((prev) => !prev)}
              title={isCoworkMode ? 'Exit Cowork Mode' : 'Enter Cowork Pair Copilot Mode'}
              aria-label={isCoworkMode ? 'Exit Cowork Mode' : 'Enter Cowork Mode'}
            >
              <Users size={14} className="app__header-quick-icon" strokeWidth={2.2} />
              <span>{isCoworkMode ? 'Exit Cowork' : 'Cowork'}</span>
            </button>
          </div>
          <div className="app__header-right">
            {/* Interactive Pin Icon in Menu Bar with Hover Tooltip */}
            <div className="app__pin-menu-wrap">
              <button
                type="button"
                className={`app__pin-btn ${isPinnedMenuOpen ? 'app__pin-btn--active' : ''}`}
                onClick={() => setIsPinnedMenuOpen((v) => !v)}
                title="Pinned Chats & Statements"
                aria-label="Pinned Items"
              >
                <Pin size={15} strokeWidth={2} />
                {pinnedItems.length > 0 && (
                  <span className="app__pin-count">{pinnedItems.length}</span>
                )}
              </button>

              {isPinnedMenuOpen && (
                <div className="app__pinned-dropdown">
                  <div className="app__pinned-header">
                    <span>Pinned Items</span>
                    <button
                      type="button"
                      className="app__pinned-close"
                      onClick={() => setIsPinnedMenuOpen(false)}
                    >
                      ✕
                    </button>
                  </div>
                  {pinnedItems.length === 0 ? (
                    <p className="app__pinned-empty">No pinned chats or statements yet.</p>
                  ) : (
                    <div className="app__pinned-list">
                      {pinnedItems.map((item) => (
                        <div key={item.id} className="app__pinned-item">
                          <span className="app__pinned-type">{item.type}</span>
                          <span className="app__pinned-title">{item.title}</span>
                          <button
                            type="button"
                            className="app__pinned-unpin"
                            onClick={() => unpinItem(item.id)}
                            title="Unpin item"
                          >
                            ✕
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Settings & Preferences button */}
            <button
              type="button"
              className="app__settings-btn"
              onClick={() => setIsSettingsOpen(true)}
              title="Settings & Preferences (Ctrl+,)"
              aria-label="Settings"
            >
              <Settings size={16} strokeWidth={2} />
            </button>

            {/* Light / Dark Mode Toggle */}
            <button
              type="button"
              className="theme-toggle-btn"
              onClick={toggleTheme}
              title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
              aria-label="Toggle theme"
            >
              {theme === 'dark' ? (
                <Sun size={16} strokeWidth={2} className="theme-toggle-icon" />
              ) : (
                <Moon size={16} strokeWidth={2} className="theme-toggle-icon" />
              )}
            </button>

            {/* Clear Upgrade Button placed immediately before Sign In / User */}
            <button
              type="button"
              className="app__upgrade-btn"
              onClick={() => setActiveView('pricing')}
              title="Choose Your Roxy-AI Plan"
              aria-label="Upgrade Plan"
            >
              <Zap size={14} strokeWidth={2.4} />
              <span className="app__upgrade-text"> Upgrade</span>
            </button>

            {user ? (
              <div className="app__user-pill" title={user.email}>
                <div className="app__user-avatar">
                  {user.email ? user.email.slice(0, 2).toUpperCase() : 'AI'}
                </div>
                <span className="app__user-name">
                  {user.email ? user.email.split('@')[0] : 'Account'}
                </span>
                <button
                  type="button"
                  className="app__signout-btn"
                  onClick={() => {
                    signOut();
                    handleNewChat();
                  }}
                  title="Sign out"
                >
                  Sign out
                </button>
              </div>
            ) : (
              <div className="app__auth-actions">
                <button
                  type="button"
                  className="app__signin-btn"
                  onClick={() => openAuth('signin')}
                  title="Sign in to your account"
                >
                  Sign In
                </button>
                <button
                  type="button"
                  className="app__signup-btn"
                  onClick={() => openAuth('signup')}
                  title="Create a free account"
                >
                  Sign Up
                </button>
              </div>
            )}
          </div>
        </header>

        {activeView === 'pricing' ? (
          <PricingPage
            accessToken={accessToken}
            onBack={() => setActiveView('chat')}
            onSelectPlan={(plan) => {
              addToast('success', `Plan ${plan} selected!`);
              if (plan !== 'free') setActiveView('billing');
            }}
          />
        ) : activeView === 'image_studio' ? (
          <ImageStudio accessToken={accessToken} onBack={() => setActiveView('chat')} />
        ) : activeView === 'video_studio' ? (
          <VideoStudio accessToken={accessToken} onBack={() => setActiveView('chat')} />
        ) : activeView === 'knowledge_vault' ? (
          <KnowledgeVault accessToken={accessToken} onBack={() => setActiveView('chat')} />
        ) : activeView === 'workspace_hub' ? (
          <WorkspaceHub
            accessToken={accessToken}
            onBack={() => setActiveView('chat')}
            onOpenProject={() => setActiveView('chat')}
          />
        ) : activeView === 'jobs' ? (
          <ScheduledJobsView
            accessToken={accessToken}
            onBack={() => setActiveView('chat')}
            onNavigateView={(v) => setActiveView(v as AppView)}
          />
        ) : activeView === 'finance' ? (
          <FinanceView
            accessToken={accessToken}
            onBack={() => setActiveView('chat')}
            onNavigateView={(v) => setActiveView(v as AppView)}
          />
        ) : activeView === 'usage' ? (
          <UsageView
            accessToken={accessToken}
            onBack={() => setActiveView('chat')}
            onNavigateBilling={() => setActiveView('billing')}
          />
        ) : activeView === 'billing' ? (
          <BillingView
            accessToken={accessToken}
            onBack={() => setActiveView('chat')}
            onNavigatePricing={() => setActiveView('pricing')}
            onNavigateUsage={() => setActiveView('usage')}
            onNavigatePaymentMethods={() => setActiveView('payment_methods')}
          />
        ) : activeView === 'payment_methods' ? (
          <PaymentMethodView accessToken={accessToken} onBack={() => setActiveView('billing')} />
        ) : activeView === 'email' ? (
          <EmailSendPanel
            accessToken={accessToken}
            onBack={() => setActiveView('chat')}
            onConfirmRequired={(token, skill, action) => {
              triggerConfirmation(token, skill, action);
            }}
          />
        ) : activeView === 'voice' ? (
          <VoiceSession accessToken={accessToken} onBack={() => setActiveView('chat')} />
        ) : activeView === 'documents' ? (
          <DocumentUpload
            accessToken={accessToken}
            runtimeUrl={isRuntime ? RUNTIME_URL : undefined}
            onBack={() => setActiveView('chat')}
            onUploadDone={(_result) => {
              setActiveView('chat');
            }}
          />
        ) : activeView === 'calculator' ? (
          <Calculator
            accessToken={accessToken}
            onBack={() => setActiveView('chat')}
            onSendToChat={(text) => handleSend(text)}
          />
        ) : activeView === 'calendar' ? (
          <CalendarView
            accessToken={accessToken}
            onBack={() => setActiveView('chat')}
            onScheduleWithAI={(prompt) => {
              setActiveView('chat');
              handleSend(prompt);
            }}
          />
        ) : activeView === 'research' ? (
          <ResearchHub
            accessToken={accessToken}
            onBack={() => setActiveView('chat')}
            onSendToChat={(text) => handleSend(text)}
          />
        ) : activeView === 'browser' ? (
          <BrowserStudio
            accessToken={accessToken}
            onBack={() => setActiveView('chat')}
            onSendToChat={(text) => handleSend(text)}
          />
        ) : activeView === 'study' ? (
          <StudyStudio
            accessToken={accessToken}
            onBack={() => setActiveView('chat')}
            onSendToChat={(text) => handleSend(text)}
          />
        ) : activeView === 'coding' ? (
          <CodingStudio
            accessToken={accessToken}
            onBack={() => setActiveView('chat')}
            onSendToChat={(text) => handleSend(text)}
            theme={theme}
            onToggleTheme={toggleTheme}
          />
        ) : activeView === 'memory' ? (
          <MemoryStudio
            accessToken={accessToken}
            onBack={() => setActiveView('chat')}
            onSendToChat={(text) => handleSend(text)}
          />
        ) : activeView === 'audit' ? (
          <AuditStudio
            accessToken={accessToken}
            onBack={() => setActiveView('chat')}
          />
        ) : activeView === 'connectors' ? (
          <ConnectorsHub
            accessToken={accessToken}
            onBack={() => setActiveView('chat')}
            onSendToChat={(text) => handleSend(text)}
          />
        ) : activeView === 'device_hub' ? (
          <DeviceHub
            accessToken={accessToken}
            onBack={() => setActiveView('chat')}
            onSendToChat={(text) => handleSend(text)}
            theme={theme}
            onToggleTheme={toggleTheme}
          />
        ) : activeView === 'control_center' ? (
          <ControlCenter
            accessToken={accessToken}
            onBack={() => setActiveView('chat')}
            onNavigate={(view) => setActiveView(view)}
          />
        ) : activeView === 'trust_center' ? (
          <TrustCenter
            accessToken={accessToken}
            onBack={() => setActiveView('chat')}
          />
        ) : isCoworkMode ? (
          <CoworkWorkspace
            accessToken={accessToken}
            onExitCowork={() => setIsCoworkMode(false)}
            onSendToChat={(text) => handleSend(text)}
            chatChildren={
              <div className="app__chat app__chat--cowork">
                {warmGreeting && (
                  <div className="app__warm-greeting-banner" role="status">
                    <span className="app__warm-greeting-icon">👋</span>
                    <span className="app__warm-greeting-text">{warmGreeting}</span>
                    <button
                      type="button"
                      className="app__warm-greeting-close"
                      onClick={() => setWarmGreeting(null)}
                      aria-label="Dismiss greeting"
                    >
                      ✕
                    </button>
                  </div>
                )}
                <ChatWindow
                  messages={renderedMessages}
                  attribution={chat.attribution}
                  isStreaming={chat.isStreaming}
                  error={chat.error}
                  needsClarification={chat.needsClarification}
                  nextActions={chat.nextActions}
                  onSend={handleSend}
                  onStop={chat.abort}
                  onPinMessage={handlePinMessage}
                  onDeleteMessage={handleDeleteMessage}
                  modelSelection={modelSelection}
                  onModelChange={setModelSelection}
                  onVoiceClick={() => {
                    if (!accessToken && !user) {
                      openAuth('signin', 'Please sign in to access Voice Mode.');
                      return;
                    }
                    setActiveView('voice');
                  }}
                  onAttachmentClick={() => {
                    if (!accessToken && !user) {
                      openAuth('signin', 'Please sign in to upload and analyze documents.');
                      return;
                    }
                    setActiveView('documents');
                  }}
                  disabledNoModel={!modelSelection}
                  mode={mode}
                  accessToken={accessToken}
                  activeSessionId={activeSession?.id ?? null}
                  loadedHistorySessionId={history.loadedSessionId}
                  taskTitle={activeSession?.title ? activeSession.title.replace(/^\[Task\]\s*/, '') : undefined}
                  onNavigateView={setActiveView}
                  onClearConversation={handleNewChat}
                />
              </div>
            }
          />
        ) : (
          <div className="app__chat">
            {warmGreeting && (
              <div className="app__warm-greeting-banner" role="status">
                <span className="app__warm-greeting-icon">👋</span>
                <span className="app__warm-greeting-text">{warmGreeting}</span>
                <button
                  type="button"
                  className="app__warm-greeting-close"
                  onClick={() => setWarmGreeting(null)}
                  aria-label="Dismiss greeting"
                >
                  ✕
                </button>
              </div>
            )}
            <ChatWindow
              messages={renderedMessages}
              attribution={chat.attribution}
              isStreaming={chat.isStreaming}
              error={chat.error}
              needsClarification={chat.needsClarification}
              nextActions={chat.nextActions}
              onSend={handleSend}
              onStop={chat.abort}
              onPinMessage={handlePinMessage}
              onDeleteMessage={handleDeleteMessage}
              modelSelection={modelSelection}
              onModelChange={setModelSelection}
              onVoiceClick={() => {
                if (!accessToken && !user) {
                  openAuth('signin', 'Please sign in to access Voice Mode.');
                  return;
                }
                setActiveView('voice');
              }}
              onAttachmentClick={() => {
                if (!accessToken && !user) {
                  openAuth('signin', 'Please sign in to upload and analyze documents.');
                  return;
                }
                setActiveView('documents');
              }}
              disabledNoModel={!modelSelection}
              mode={mode}
              accessToken={accessToken}
              activeSessionId={activeSession?.id ?? null}
              loadedHistorySessionId={history.loadedSessionId}
              taskTitle={activeSession?.title ? activeSession.title.replace(/^\[Task\]\s*/, '') : undefined}
              onNavigateView={setActiveView}
              onClearConversation={handleNewChat}
            />
          </div>
        )}
      </div>

      {/* Sensitive action confirmation modal */}
      <SensitiveActionConfirm
        pending={pendingConfirmation}
        onConfirm={async (token: string) => {
          await confirmSensitive(token);
        }}
        onCancel={clearConfirmation}
      />

      {/* On-demand Authentication Modal */}
      <AuthGate
        isModal={true}
        isOpen={isAuthModalOpen}
        onClose={() => setIsAuthModalOpen(false)}
        bannerMessage={authModalMessage}
        mode={authModalMode}
      />

      {/* Settings & Preferences Modal */}
      <SettingsModal
        isOpen={isSettingsOpen}
        initialTab={settingsInitialTab}
        onClose={() => setIsSettingsOpen(false)}
        userEmail={user?.email}
        accessToken={accessToken}
        currentTheme={theme}
        onToggleTheme={toggleTheme}
        onNavigateView={(view) => {
          setActiveView(view as any);
          setIsSettingsOpen(false);
        }}
        onClearAllHistory={() => {
          localStorage.removeItem('roxy-sidebar-collapsed');
          localStorage.removeItem('roxy-custom-persona');
          chat.clearMessages();
          handleNewChat();
          addToast('info', 'Local chat and settings cache cleared');
        }}
      />

      {/* Roxy Universal Command Bar & Omnibar (Ctrl+K) */}
      <RoxyCommandBar
        isOpen={isCommandBarOpen}
        onClose={() => setIsCommandBarOpen(false)}
        onNavigateView={(view) => {
          setActiveView(view as any);
        }}
        onSendChatQuery={(query) => {
          setActiveView('chat');
          void handleSend(query);
        }}
        onOpenNewTask={() => {
          setIsNewTaskModalOpen(true);
        }}
        onEnterCowork={() => {
          setIsCoworkMode(true);
          setActiveView('chat');
          addToast('info', 'Entered Cowork Mode (Pair Copilot Workspace)');
        }}
        onStartVoice={() => {
          if (!accessToken && !user) {
            openAuth('signin', 'Please sign in to access Voice Mode.');
            return;
          }
          setActiveView('voice');
        }}
        onToggleTheme={toggleTheme}
        currentTheme={theme}
        onClearChat={() => {
          chat.clearMessages();
          handleNewChat();
          addToast('info', 'Chat conversation reset');
        }}
      />

      {/* New Task Configuration Modal (Ctrl+N) */}
      <NewTaskModal
        isOpen={isNewTaskModalOpen}
        onClose={() => setIsNewTaskModalOpen(false)}
        devices={devices}
        onSubmitTask={handleLaunchNewTask}
      />

      {/* Universal Reminder & Alarm Notification System */}
      <ReminderAlarmToast accessToken={accessToken} />

      {/* Global Toast Notification System */}
      <ToastContainer
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </div>
  );
}


export function App() {
  return (
    <I18nProvider>
      <AuthProvider>
        <ChatScreen />
      </AuthProvider>
    </I18nProvider>
  );
}
