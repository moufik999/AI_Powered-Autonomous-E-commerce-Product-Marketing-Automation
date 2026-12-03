/**
 * OmniMarket AI - Dashboard Page
 * Home screen: reconnect warning, Facebook Page picker, last-7-days performance
 * summary (links to Analytics), recent posts, and upcoming scheduled posts.
 */

import React, { useState, useEffect } from 'react';
import { useNavigate, useOutletContext } from 'react-router-dom';
import { postService } from '../services/postService';
import { analyticsService } from '../services/analyticsService';
import { facebookService } from '../services/facebookService';
import { useAuth } from '../context/AuthContext';
import { startFacebookOAuth } from '../hooks/useOAuthFlow';
import { facebookPostUrl } from '../utils/facebookLinks';
import FacebookPagesPanel from '../components/FacebookPagesPanel';
import UpcomingScheduledWidget from '../components/UpcomingScheduledWidget';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const SPARK = { light: '#257de0', dark: '#338ced' };

const card = 'rounded-3xl bg-white shadow-sm border border-gray-200 dark:bg-white/5 dark:backdrop-blur-md dark:border-white/10';

const fmt = (n) => {
  if (n === null || n === undefined) return '–';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 10_000) return `${(n / 1000).toFixed(1)}K`;
  return Number(n).toLocaleString();
};

const fmtHour = (h) => `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? 'AM' : 'PM'}`;

const isPublished = (p) => p.status === 'published' || (!!p.facebookPostId && p.status !== 'scheduled');

function Change({ value }) {
  if (value === null || value === undefined || value === 0) return null;
  const up = value > 0;
  return (
    <span className={`text-[11px] font-bold ${up ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'}`}>
      {up ? '▲' : '▼'} {Math.abs(value)}%
    </span>
  );
}

function MiniStat({ label, value, change }) {
  return (
    <div className="min-w-0">
      <div className="text-xs font-semibold text-gray-600 dark:text-gray-400 truncate">{label}</div>
      <div className="mt-0.5 flex items-baseline gap-2">
        <span className="text-2xl font-black text-gray-900 dark:text-white tabular-nums">{value}</span>
        <Change value={change} />
      </div>
    </div>
  );
}

/** Daily engagement sparkline (single series, no axes). */
function Sparkline({ daily, color }) {
  const values = daily.map((d) => d.reactions + d.comments + d.shares);
  const max = Math.max(...values, 1);
  const W = 280;
  const H = 64;
  const x = (i) => (values.length === 1 ? W / 2 : (i / (values.length - 1)) * (W - 8) + 4);
  const y = (v) => H - 6 - (v / max) * (H - 14);
  const line = values.map((v, i) => `${i ? 'L' : 'M'}${x(i)},${y(v)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-16" role="img" aria-label="Engagement in the last 7 days">
      <path d={`${line} L${x(values.length - 1)},${H} L${x(0)},${H} Z`} fill={color} opacity="0.12" />
      <path d={line} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={x(values.length - 1)} cy={y(values[values.length - 1])} r="4" fill={color} />
    </svg>
  );
}

export default function Dashboard() {
  const navigate = useNavigate();
  const { user, refreshProfile } = useAuth();
  const { theme = 'dark' } = useOutletContext() || {};

  const [totalCount, setTotalCount] = useState(null);
  const [overview, setOverview] = useState(null);
  const [insights, setInsights] = useState(null);
  const [recent, setRecent] = useState([]);
  const [needsReconnect, setNeedsReconnect] = useState(false);
  const [connecting, setConnecting] = useState(false);

  // Sync profile + Facebook Pages as soon as the dashboard opens (e.g. right after Facebook login)
  useEffect(() => {
    refreshProfile();
  }, []);

  useEffect(() => {
    let alive = true;
    postService
      .getCount()
      .then((res) => alive && setTotalCount(res?.count ?? res?.data?.count ?? 0))
      .catch(() => alive && setTotalCount(0));
    analyticsService
      .getOverview({ days: 7 })
      .then((res) => alive && setOverview(res?.data || null))
      .catch(() => {});
    analyticsService
      .getPageInsights({ days: 7 })
      .then((res) => alive && setInsights(res?.data || null))
      .catch(() => {});
    postService
      .getHistory()
      .then((res) => {
        const posts = res?.posts || res?.data?.posts || [];
        if (alive) setRecent(posts.filter(isPublished).slice(0, 3));
      })
      .catch(() => {});
    facebookService
      .getPages()
      .then((res) => alive && setNeedsReconnect(Boolean(res?.needsReconnect ?? res?.data?.needsReconnect)))
      .catch((err) => alive && setNeedsReconnect(err?.data?.code === 'FB_TOKEN_EXPIRED'));
    return () => {
      alive = false;
    };
  }, []);

  const reconnect = async () => {
    setConnecting(true);
    try {
      await startFacebookOAuth('link');
    } catch {
      setConnecting(false);
    }
  };

  const fbConnected = Boolean(user?.facebookConnected || user?.facebookId);
  const showReconnect = fbConnected && (needsReconnect || insights?.needsPermission);
  const t = overview?.totals;
  const c = overview?.change || {};
  const best = overview?.bestSlot;

  return (
    <div className="space-y-6 animate-fadeIn max-w-5xl mx-auto">
      {/* Header: one primary action */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-gray-200 dark:border-white/[0.08]">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black text-gray-900 dark:text-white tracking-tight">
            {user?.name ? `Welcome back, ${user.name.split(' ')[0]}` : 'Dashboard'}
          </h1>
          <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">Here is how your Page did in the last 7 days.</p>
        </div>
        <button
          onClick={() => navigate('/generate')}
          className="h-10 px-5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm shadow-sm transition active:scale-95"
        >
          + Create New Post
        </button>
      </div>

      {/* Reconnect warning */}
      {showReconnect && (
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 p-4 rounded-2xl bg-amber-50 border border-amber-200 dark:bg-amber-500/10 dark:border-amber-500/30">
          <span className="text-xl" aria-hidden="true">⚠️</span>
          <div className="flex-1 text-sm text-amber-900 dark:text-amber-200">
            <b>Reconnect Facebook</b>{' '}
            {needsReconnect
              ? 'Your Facebook session has expired, so posting and stats are paused.'
              : 'to allow Page insights (views and followers) for Analytics.'}
          </div>
          <button
            type="button"
            onClick={reconnect}
            disabled={connecting}
            className="h-9 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-sm font-semibold shrink-0"
          >
            {connecting ? 'Opening Facebook…' : 'Reconnect Facebook'}
          </button>
        </div>
      )}

      <FacebookPagesPanel compact />

      {/* Last 7 days summary */}
      <section className={`${card} p-5 sm:p-6`}>
        <div className="flex items-center justify-between gap-3 mb-5">
          <h2 className="text-sm font-bold uppercase tracking-wide text-gray-800 dark:text-slate-200">Last 7 days</h2>
          <button
            type="button"
            onClick={() => navigate('/analytics')}
            className="text-sm font-semibold text-indigo-700 dark:text-indigo-300 hover:underline"
          >
            View Analytics →
          </button>
        </div>

        <div className="grid gap-6 lg:grid-cols-5">
          <div className="lg:col-span-3 grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-5">
            <MiniStat label="Posts published" value={fmt(t?.posts)} change={c.posts} />
            <MiniStat label="Reactions" value={fmt(t?.reactions)} change={c.reactions} />
            <MiniStat label="Comments" value={fmt(t?.comments)} change={c.comments} />
            <MiniStat label="Shares" value={fmt(t?.shares)} change={c.shares} />
            <MiniStat
              label="Followers"
              value={fmt(insights?.followers)}
              change={undefined}
            />
            <MiniStat label="Posts generated (all time)" value={fmt(totalCount)} />
          </div>

          <div className="lg:col-span-2 flex flex-col gap-3 min-w-0">
            <div className="rounded-2xl bg-gray-50 dark:bg-white/[0.04] border border-gray-100 dark:border-white/5 p-4">
              <div className="text-xs font-semibold text-gray-600 dark:text-gray-400">Daily engagement</div>
              {overview?.daily ? (
                <Sparkline daily={overview.daily} color={SPARK[theme === 'light' ? 'light' : 'dark']} />
              ) : (
                <div className="h-16 rounded-lg bg-gray-100 dark:bg-white/5 animate-pulse mt-1" />
              )}
            </div>
            <div className="rounded-2xl bg-indigo-50 dark:bg-indigo-500/10 border border-indigo-100 dark:border-indigo-500/20 p-4 text-sm text-gray-800 dark:text-gray-200">
              <div className="text-xs font-semibold text-gray-600 dark:text-gray-400">Best time to post</div>
              {best ? (
                <div className="mt-1 font-bold">{DAYS[best.day]}, around {fmtHour(best.hour)}</div>
              ) : (
                <div className="mt-1 text-gray-600 dark:text-gray-400">Publish a few posts to find out.</div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Recent posts */}
      <section className={`${card} p-5 sm:p-6`}>
        <div className="flex items-center justify-between gap-3 mb-4">
          <h2 className="text-sm font-bold uppercase tracking-wide text-gray-800 dark:text-slate-200">Recent posts</h2>
          <button
            type="button"
            onClick={() => navigate('/history')}
            className="text-sm font-semibold text-indigo-700 dark:text-indigo-300 hover:underline"
          >
            All posts →
          </button>
        </div>
        {recent.length ? (
          <div className="grid gap-3 sm:grid-cols-3">
            {recent.map((p) => {
              const url = facebookPostUrl(p);
              return (
                <div key={p._id} className="rounded-2xl border border-gray-200 dark:border-white/10 overflow-hidden flex flex-col">
                  {p.photocardUrl ? (
                    <img src={p.photocardUrl} alt="" className="w-full h-36 object-cover" />
                  ) : (
                    <div className="w-full h-36 bg-gray-100 dark:bg-white/5 p-3 text-xs text-gray-600 dark:text-gray-400 overflow-hidden">
                      {p.generatedCaption}
                    </div>
                  )}
                  <div className="p-3 flex-1 flex flex-col">
                    <div className="text-sm font-bold text-gray-900 dark:text-white truncate">{p.productName}</div>
                    <div className="mt-1 flex gap-3 text-xs text-gray-600 dark:text-gray-400 tabular-nums">
                      <span>👍 {fmt(p.reactionsCount || 0)}</span>
                      <span>💬 {fmt(p.commentsCount || 0)}</span>
                      <span>↗ {fmt(p.sharesCount || 0)}</span>
                    </div>
                    {url && (
                      <a
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-2 text-xs font-semibold text-indigo-700 dark:text-indigo-300 hover:underline"
                      >
                        Open on Facebook
                      </a>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="py-6 text-center text-sm text-gray-600 dark:text-gray-400">
            No published posts yet.{' '}
            <button type="button" onClick={() => navigate('/generate')} className="font-semibold text-indigo-700 dark:text-indigo-300 hover:underline">
              Create your first post
            </button>
          </div>
        )}
      </section>

      <UpcomingScheduledWidget />
    </div>
  );
}
