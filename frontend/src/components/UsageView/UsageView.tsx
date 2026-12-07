import React, { useState, useEffect } from 'react';
import './UsageView.css';

interface UsageViewProps {
  accessToken: string | null;
  onBack: () => void;
  onNavigateBilling?: () => void;
}

const rawApiBase = (import.meta as { env: { VITE_API_BASE?: string } }).env.VITE_API_BASE ?? '';
const API_BASE = rawApiBase.endsWith('/api/v1') ? rawApiBase : (rawApiBase ? `${rawApiBase}/api/v1` : '/api/v1');

export const UsageView: React.FC<UsageViewProps> = ({
  accessToken,
  onBack,
  onNavigateBilling,
}) => {
  const [topUpSuccess, setTopUpSuccess] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [loadingPack, setLoadingPack] = useState<string | null>(null);
  const [usageLoading, setUsageLoading] = useState(true);
  const [usageError, setUsageError] = useState<string | null>(null);

  const [stats, setStats] = useState({
    remainingCredits: null as number | null,
    usedThisMonth: null as number | null,
    estimatedCostUsd: null as number | null,
    estimatedCostPkr: null as number | null,
  });

  const [timelinePoints, setTimelinePoints] = useState<number[]>([]);

  const [recentActivity, setRecentActivity] = useState<
    Array<{
      id: string;
      feature: string;
      model: string;
      tokens: number;
      costUsd: number;
      costPkr: number;
      time: string;
    }>
  >([]);

  const fetchUsage = React.useCallback(async () => {
    setUsageLoading(true);
    setUsageError(null);
    try {
      const headers: Record<string, string> = {};
      if (accessToken) headers['Authorization'] = `Bearer ${accessToken}`;
      const res = await fetch(`${API_BASE}/usage/stats`, { headers });
      if (!res.ok) {
        setUsageError(`Usage data could not be loaded (status ${res.status}).`);
        return;
      }
      const data = await res.json();
      const optionalNumber = (value: unknown): number | null => typeof value === 'number' && Number.isFinite(value) ? value : null;
      setStats({
        remainingCredits: optionalNumber(data.remaining_credits),
        usedThisMonth: optionalNumber(data.used_this_month),
        estimatedCostUsd: optionalNumber(data.estimated_cost_usd),
        estimatedCostPkr: optionalNumber(data.estimated_cost_pkr),
      });

      setTimelinePoints(Array.isArray(data.timeline)
        ? data.timeline.map((point: any) => optionalNumber(point.tokens)).filter((value: number | null): value is number => value !== null)
        : []);

      setRecentActivity(Array.isArray(data.recent_activity)
        ? data.recent_activity.map((activity: any) => ({
          id: activity.id,
          feature: activity.feature || 'AI Inference',
          model: activity.model || 'model',
          tokens: activity.tokens || 0,
          costUsd: activity.cost_usd || 0,
          costPkr: activity.cost_pkr || 0,
          time: activity.time ? (activity.time.includes('T') ? new Date(activity.time).toLocaleTimeString() : activity.time) : 'Recently',
        }))
        : []);
    } catch {
      setUsageError('Usage data could not be loaded. Check your connection and retry.');
    } finally {
      setUsageLoading(false);
    }
  }, [accessToken]);

  useEffect(() => {
    fetchUsage();
  }, [fetchUsage]);

  const maxTokens = timelinePoints.length > 0 ? Math.max(...timelinePoints) : 0;
  const minTokens = timelinePoints.length > 0 ? Math.min(...timelinePoints) : 0;
  const diff = maxTokens - minTokens;
  const chartHeight = 140;
  const chartWidth = 760;

  const pointsString = timelinePoints
    .map((val, idx) => {
      const x = (idx / Math.max(1, timelinePoints.length - 1)) * chartWidth;
      const y =
        diff > 0
          ? chartHeight - ((val - minTokens) / diff) * (chartHeight - 20) - 10
          : chartHeight - 20;
      return `${x},${y}`;
    })
    .join(' ');

  const formatCurrencySummary = (usd: number | null, pkr: number | null) => [
    usd === null ? null : `$${usd.toFixed(2)}`,
    pkr === null ? null : `Rs ${pkr.toLocaleString()}`,
  ].filter((value): value is string => value !== null).join(' / ') || 'Not reported';

  const topUpPacks = [
    { id: 'pack_5', name: 'Starter Boost', usd: 5, pkr: 1400, credits: '500K tokens' },
    { id: 'pack_10', name: 'Power Surge', usd: 10, pkr: 2800, credits: '1.2M tokens' },
    { id: 'pack_20', name: 'Studio Ultra', usd: 20, pkr: 5600, credits: '2.8M tokens' },
  ];

  const handleTopUp = async (packId: string) => {
    setErrorMessage(null);
    setTopUpSuccess(null);

    if (!accessToken) {
      setErrorMessage('Please sign in with your account to purchase credit top-up packs.');
      return;
    }

    setLoadingPack(packId);
    try {
      const currency = 'USD';
      const res = await fetch(`${API_BASE}/billing/topup-checkout`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          pack_id: packId,
          currency,
          provider: 'stripe',
          return_url: `${window.location.origin}/billing?payment=return`,
          cancel_url: `${window.location.origin}/usage?payment=canceled`,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        if (typeof data.checkout_url === 'string' && data.checkout_url.startsWith('https://')) {
          window.location.assign(data.checkout_url);
        } else {
          setErrorMessage('The payment provider did not return a secure checkout link. No credits were added.');
        }
      } else {
        const errData = await res.json().catch(() => ({}));
        setErrorMessage(errData.detail || 'Top-up transaction could not be completed.');
      }
    } catch {
      setErrorMessage('Network connection error while purchasing credit pack.');
    } finally {
      setLoadingPack(null);
    }
  };

  return (
    <div className="usage-view">
      <header className="usage-view__header">
        <div className="usage-view__header-left">
          <button type="button" className="usage-view__back-btn" onClick={onBack}>
            ← Back to Chat
          </button>
          <h1 className="usage-view__title">Token Usage & Credits</h1>
        </div>
        <button
          type="button"
          className="usage-view__billing-btn"
          onClick={onNavigateBilling}
        >
          💳 Billing & Invoices
        </button>
      </header>

      <div className="usage-view__body">
        {!accessToken && (
          <div className="usage-view__alert usage-view__alert--guest" role="status">
            <span>🔒</span>
            <span>Guest mode: Sign in to sync your token wallet and view real-time model usage.</span>
          </div>
        )}

        {errorMessage && (
          <div className="usage-view__alert usage-view__alert--error" role="alert">
            <span>⚠️</span>
            <span>{errorMessage}</span>
            <button
              type="button"
              onClick={() => setErrorMessage(null)}
              className="usage-view__alert-close"
              aria-label="Dismiss checkout error"
            >
              ✕
            </button>
          </div>
        )}

        {topUpSuccess && (
          <div className="usage-view__alert" role="status">
            <span>✨</span>
            <span>{topUpSuccess}</span>
          </div>
        )}

        {usageError && (
          <div className="usage-view__alert usage-view__alert--error" role="alert">
            <span>{usageError}</span>
            <button type="button" onClick={fetchUsage} disabled={usageLoading}>
              {usageLoading ? 'Retrying…' : 'Retry usage data'}
            </button>
          </div>
        )}

        {/* 3 Metric Cards */}
        <div className="usage-view__metrics-grid">
          <div className="usage-metric-card">
            <span className="metric-label">Remaining Credits</span>
            <div className="metric-val">
              {usageLoading ? 'Loading…' : usageError ? 'Unavailable' : formatCurrencySummary(stats.remainingCredits, null)}
            </div>
            <span className="metric-status">{stats.remainingCredits === null ? 'Not reported' : 'Available credit'}</span>
          </div>

          <div className="usage-metric-card">
            <span className="metric-label">Used This Month</span>
            <div className="metric-val">
              {usageLoading ? 'Loading…' : usageError ? 'Unavailable' : stats.usedThisMonth === null ? 'Not reported' : `${stats.usedThisMonth.toFixed(1)} M Tokens`}
            </div>
            <span className="metric-status">Reported for this month</span>
          </div>

          <div className="usage-metric-card">
            <span className="metric-label">Estimated Cost</span>
            <div className="metric-val">{usageLoading ? 'Loading…' : usageError ? 'Unavailable' : formatCurrencySummary(stats.estimatedCostUsd, stats.estimatedCostPkr)}</div>
            <span className="metric-status">Current billing cycle</span>
          </div>
        </div>

        {/* 30-Day Token Usage Line Chart */}
        <div className="usage-chart-card">
          <div className="usage-chart-card__header">
            <h2 className="usage-card-title">30-Day Token Consumption Trend</h2>
            <span className="usage-chart-legend">● Daily token volume</span>
          </div>
          <div className="usage-chart-container">
            {usageLoading ? <p role="status">Loading token trend…</p> : usageError ? <p>Trend unavailable.</p> : timelinePoints.length === 0 ? <p className="usage-chart-empty">No trend data is available yet.</p> : <svg
              viewBox={`0 0 ${chartWidth} ${chartHeight}`}
              className="usage-svg-chart"
              preserveAspectRatio="none"
            >
              <defs>
                <linearGradient id="usageGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#0d9488" stopOpacity="0.25" />
                  <stop offset="100%" stopColor="#0d9488" stopOpacity="0.0" />
                </linearGradient>
              </defs>
              <polygon
                points={`0,${chartHeight} ${pointsString} ${chartWidth},${chartHeight}`}
                fill="url(#usageGradient)"
              />
              <polyline
                fill="none"
                stroke="#0d9488"
                strokeWidth="2.5"
                points={pointsString}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>}
          </div>
          {timelinePoints.length > 0 && !usageError && <div className="usage-chart-dates">
            <span>30 days ago</span>
            <span>15 days ago</span>
            <span>Today</span>
          </div>}
        </div>

        {/* Quick Top-Up Packs */}
        <div className="usage-topup-section">
          <h2 className="usage-card-title">Quick Credit Top-Up</h2>
          <div className="topup-grid">
            {topUpPacks.map((pack) => (
              <div key={pack.id} className="topup-card">
                <h3 className="topup-card__name">{pack.name}</h3>
                <div className="topup-card__price">
                  ${pack.usd} <span className="topup-card__pkr">/ Rs {pack.pkr.toLocaleString()}</span>
                </div>
                <span className="topup-card__credits">{pack.credits}</span>
                <button
                  type="button"
                  className="topup-card__btn"
                  disabled={loadingPack !== null}
                  onClick={() => handleTopUp(pack.id)}
                >
                  {loadingPack === pack.id ? 'Opening secure checkout…' : `Top-Up $${pack.usd}`}
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Recent Activity Table */}
        <div className="usage-activity-section">
          <h2 className="usage-card-title">Recent Activity</h2>
          <div className="activity-table">
            <div className="activity-table__header">
              <span>Feature & Task</span>
              <span>Model</span>
              <span>Tokens</span>
              <span>Cost ($ & Rs)</span>
              <span>Time</span>
            </div>
            {usageLoading ? (
              <div className="usage-activity-empty" role="status">Loading recent activity…</div>
            ) : usageError ? (
              <div className="usage-activity-empty" role="status">Recent activity is unavailable until usage data loads.</div>
            ) : recentActivity.length === 0 ? (
              <div style={{ padding: '2.5rem 1rem', textAlign: 'center', color: 'var(--color-muted, #64748b)' }}>
                <div style={{ fontSize: '2rem', marginBottom: '0.5rem' }}>📊</div>
                <div style={{ fontWeight: 600, color: 'var(--color-text, #1e292b)', marginBottom: '0.25rem' }}>
                  No recent AI token activity
                </div>
                <div style={{ fontSize: '0.85rem' }}>
                  Start a chat session or generate media to track real-time token consumption.
                </div>
              </div>
            ) : (
              recentActivity.map((act) => (
                <div key={act.id} className="activity-table__row">
                  <span className="act-feat">{act.feature}</span>
                  <span className="act-model">{act.model}</span>
                  <span className="act-tokens">{act.tokens.toLocaleString()}</span>
                  <span className="act-cost">
                    ${act.costUsd.toFixed(3)}{' '}
                    <span className="act-pkr">/ Rs {act.costPkr.toFixed(1)}</span>
                  </span>
                  <span className="act-time">{act.time}</span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
