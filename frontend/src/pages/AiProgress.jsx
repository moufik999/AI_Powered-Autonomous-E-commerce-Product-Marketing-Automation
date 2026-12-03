/**
 * OmniMarket AI - AI Progress
 * Gemini compares the last 7 / 30 / 90 days with the same number of days
 * before it and writes a plain-language progress report: better or worse,
 * why, before-vs-now numbers and what to do next (English or Bangla).
 */

import React, { useEffect, useState } from 'react';
import { analyticsService } from '../services/analyticsService';
import { facebookService } from '../services/facebookService';

const RANGES = [
  { days: 7, label: '7 days' },
  { days: 30, label: '1 month' },
  { days: 90, label: '3 months' }
];

const card = 'rounded-2xl bg-white dark:bg-white/5 border border-gray-200 dark:border-white/10 shadow-sm';
const sectionTitle = 'text-sm font-bold uppercase tracking-wide text-gray-800 dark:text-slate-200';

const fmt = (n) => {
  if (n === null || n === undefined || Number.isNaN(n)) return '–';
  if (Math.abs(n) >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (Math.abs(n) >= 10_000) return `${(n / 1000).toFixed(1)}K`;
  return Number(n).toLocaleString();
};
const changeCls = (v) =>
  v > 0 ? 'text-emerald-700 dark:text-emerald-400' : v < 0 ? 'text-rose-700 dark:text-rose-400' : 'text-gray-500 dark:text-gray-400';
const signed = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v)}%`;

const T = {
  en: {
    before: 'Before', now: 'Now', compare: 'Before vs now', next: 'What to do next', numbers: 'The numbers',
    metric: { 'Posts published': 'Posts published', Reactions: 'Reactions', Comments: 'Comments', Shares: 'Shares', 'Total engagement': 'Total engagement', 'Engagement per post': 'Engagement per post' }
  },
  bn: {
    before: 'আগে', now: 'এখন', compare: 'আগে বনাম এখন', next: 'এরপর কী করবেন', numbers: 'সংখ্যায় হিসাব',
    metric: { 'Posts published': 'পোস্ট', Reactions: 'রিঅ্যাকশন', Comments: 'কমেন্ট', Shares: 'শেয়ার', 'Total engagement': 'মোট এনগেজমেন্ট', 'Engagement per post': 'প্রতি পোস্টে এনগেজমেন্ট' }
  }
};

const readLang = () => {
  try { return localStorage.getItem('aiReportLang') === 'bn' ? 'bn' : 'en'; } catch { return 'en'; }
};

/** Two bars per metric: the previous period and this one, on the same scale. */
function MetricBars({ metrics, t }) {
  return (
    <div className="space-y-4">
      {metrics.map((m) => {
        const max = Math.max(m.previousPeriod, m.currentPeriod, 1);
        return (
          <div key={m.metric}>
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-sm font-semibold text-gray-800 dark:text-gray-200">{t.metric[m.metric] || m.metric}</span>
              <span className={`text-sm font-bold tabular-nums ${changeCls(m.changePercent)}`}>{signed(m.changePercent)}</span>
            </div>
            <div className="mt-1.5 grid grid-cols-[48px_1fr_56px] items-center gap-2 text-xs text-gray-600 dark:text-gray-400">
              <span>{t.before}</span>
              <div className="h-2.5 rounded-full bg-gray-100 dark:bg-white/5 overflow-hidden">
                <div className="h-full rounded-full bg-gray-400 dark:bg-gray-500" style={{ width: `${(m.previousPeriod / max) * 100}%` }} />
              </div>
              <span className="text-right tabular-nums text-gray-800 dark:text-gray-200">{fmt(m.previousPeriod)}</span>
              <span>{t.now}</span>
              <div className="h-2.5 rounded-full bg-gray-100 dark:bg-white/5 overflow-hidden">
                <div className="h-full rounded-full bg-indigo-600 dark:bg-indigo-400" style={{ width: `${(m.currentPeriod / max) * 100}%` }} />
              </div>
              <span className="text-right tabular-nums font-bold text-gray-900 dark:text-white">{fmt(m.currentPeriod)}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export default function AiProgress() {
  const [pages, setPages] = useState([]);
  const [pageId, setPageId] = useState('');
  const [days, setDays] = useState(7);
  const [lang, setLang] = useState(readLang);
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [nonce, setNonce] = useState(0);
  const t = T[lang];

  useEffect(() => {
    facebookService
      .getPages()
      .then((res) => setPages(res?.pages || res?.data?.pages || []))
      .catch(() => setPages([]));
  }, []);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    analyticsService
      .getAiReport({ pageId, days, lang, fresh: nonce > 0 })
      .then((res) => { if (alive) setReport(res?.data || null); })
      .catch((err) => { if (alive) setError(err?.message || 'Could not create the report.'); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [pageId, days, lang, nonce]);

  const pickLang = (l) => {
    setLang(l);
    try { localStorage.setItem('aiReportLang', l); } catch { /* ignore */ }
  };

  const verdictCls = report?.verdict === 'better' ? changeCls(1) : report?.verdict === 'worse' ? changeCls(-1) : changeCls(0);
  const rangeLabel = RANGES.find((r) => r.days === days)?.label || `${days} days`;
  const segBtn = (active) =>
    `px-3 text-sm font-semibold transition-colors ${active ? 'bg-indigo-600 text-white' : 'text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-white/10'}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black text-gray-900 dark:text-white tracking-tight">AI Progress</h1>
          <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
            AI compares the last {rangeLabel} with the {rangeLabel} before it and tells you how your Page is doing.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={pageId}
            onChange={(e) => setPageId(e.target.value)}
            className="h-9 rounded-xl border border-gray-300 dark:border-white/15 bg-white dark:bg-zinc-900 px-3 text-sm text-gray-800 dark:text-gray-100"
            aria-label="Facebook Page"
          >
            <option value="">All Pages</option>
            {pages.map((p) => (
              <option key={p.pageId} value={p.pageId}>{p.name || p.pageId}</option>
            ))}
          </select>
          <div className="inline-flex h-9 rounded-xl border border-gray-300 dark:border-white/15 overflow-hidden" role="group" aria-label="Compare period">
            {RANGES.map((r) => (
              <button key={r.days} type="button" onClick={() => setDays(r.days)} className={segBtn(days === r.days)}>
                {r.label}
              </button>
            ))}
          </div>
          <div className="inline-flex h-9 rounded-xl border border-gray-300 dark:border-white/15 overflow-hidden" role="group" aria-label="Language">
            <button type="button" onClick={() => pickLang('en')} className={segBtn(lang === 'en')}>English</button>
            <button type="button" onClick={() => pickLang('bn')} className={segBtn(lang === 'bn')}>বাংলা</button>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => setNonce((n) => n + 1)}
            className="h-9 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-sm font-semibold"
          >
            {loading ? 'Writing...' : 'New report'}
          </button>
        </div>
      </div>

      {error && !loading && (
        <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-sm text-rose-800 dark:text-rose-300">
          {error}
        </div>
      )}

      {loading && !report && (
        <div className={`${card} p-6 space-y-3 animate-pulse`}>
          <div className="h-6 w-2/3 rounded bg-gray-200 dark:bg-white/10" />
          <div className="h-4 w-full rounded bg-gray-100 dark:bg-white/5" />
          <div className="h-4 w-5/6 rounded bg-gray-100 dark:bg-white/5" />
        </div>
      )}

      {report && (
        <div className={`space-y-6 ${loading ? 'opacity-50 transition-opacity' : 'transition-opacity'}`}>
          <section className={`${card} p-6`}>
            <div className="text-xs text-gray-500 dark:text-gray-400">
              {report.source === 'ai'
                ? `Written by AI from your post data at ${new Date(report.generatedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
                : 'AI is not available right now, so this is an automatic summary.'}
            </div>
            <p className={`mt-2 text-lg sm:text-xl font-black leading-snug ${verdictCls}`}>{report.headline}</p>
            {report.summary && <p className="mt-3 text-base leading-relaxed text-gray-800 dark:text-gray-200">{report.summary}</p>}
          </section>

          <div className="grid gap-6 lg:grid-cols-2">
            <section className={`${card} p-6`}>
              <h2 className={sectionTitle}>{t.numbers}</h2>
              <div className="mt-4">
                <MetricBars metrics={report.metrics || []} t={t} />
              </div>
            </section>

            <div className="space-y-6">
              {report.highlights?.length > 0 && (
                <section className={`${card} p-6`}>
                  <h2 className={sectionTitle}>{t.compare}</h2>
                  <ul className="mt-3 space-y-2 text-sm text-gray-800 dark:text-gray-200 list-disc pl-5">
                    {report.highlights.map((h, i) => <li key={i}>{h}</li>)}
                  </ul>
                </section>
              )}
              {report.suggestions?.length > 0 && (
                <section className={`${card} p-6`}>
                  <h2 className={sectionTitle}>{t.next}</h2>
                  <ul className="mt-3 space-y-2 text-sm text-gray-800 dark:text-gray-200 list-disc pl-5">
                    {report.suggestions.map((h, i) => <li key={i}>{h}</li>)}
                  </ul>
                </section>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
