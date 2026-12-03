/**
 * OmniMarket AI - Dashboard (home + analytics in one page)
 * Welcome header, Facebook reconnect warning + Page picker, then per-user
 * (and per-Page) performance of published Facebook posts:
 * KPI tiles with period-over-period change, daily engagement, Page insights
 * (followers, views, follows), best posting time heatmap, top posts,
 * status + category breakdowns, and upcoming scheduled posts.
 * Charts are plain SVG (no chart library).
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useOutletContext } from 'react-router-dom';
import { analyticsService } from '../services/analyticsService';
import { facebookService } from '../services/facebookService';
import { facebookPostUrl } from '../utils/facebookLinks';
import { useAuth } from '../context/AuthContext';
import { startFacebookOAuth } from '../hooks/useOAuthFlow';
import FacebookPagesPanel from '../components/FacebookPagesPanel';
import UpcomingScheduledWidget from '../components/UpcomingScheduledWidget';

const RANGES = [7, 30, 90];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// Validated categorical slots 1-3 + one sequential hue, stepped per theme
const PALETTE = {
  light: {
    reactions: '#257de0',
    comments: '#f47230',
    shares: '#00b894',
    seqLow: '#e8f1fc',
    seqHigh: '#1a5fb0',
    grid: '#e5e7eb',
    axis: '#6b7280',
    empty: '#f3f4f6',
    surface: '#ffffff'
  },
  dark: {
    reactions: '#338ced',
    comments: '#e76624',
    shares: '#00a888',
    seqLow: '#1c2a3d',
    seqHigh: '#5fa8f5',
    grid: 'rgba(255,255,255,0.08)',
    axis: '#9ca3af',
    empty: 'rgba(255,255,255,0.04)',
    surface: '#18181b'
  }
};

const SERIES = [
  { key: 'reactions', label: 'Reactions' },
  { key: 'comments', label: 'Comments' },
  { key: 'shares', label: 'Shares' }
];

const fmt = (n) => {
  if (n === null || n === undefined || Number.isNaN(n)) return '–';
  if (Math.abs(n) >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (Math.abs(n) >= 10_000) return `${(n / 1000).toFixed(1)}K`;
  return Number(n).toLocaleString();
};

const fmtHour = (h) => {
  const suffix = h < 12 ? 'AM' : 'PM';
  const hr = h % 12 === 0 ? 12 : h % 12;
  return `${hr} ${suffix}`;
};

const fmtDay = (iso, opts = { month: 'short', day: 'numeric' }) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, opts);

const mix = (a, b, t) => {
  const pa = a.match(/\w\w/g).map((x) => parseInt(x, 16));
  const pb = b.match(/\w\w/g).map((x) => parseInt(x, 16));
  return `#${pa.map((v, i) => Math.round(v + (pb[i] - v) * t).toString(16).padStart(2, '0')).join('')}`;
};

const niceMax = (v) => {
  if (v <= 0) return 4;
  const pow = 10 ** Math.floor(Math.log10(v));
  const n = v / pow;
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10;
  return step * pow;
};

const card = 'rounded-2xl bg-white dark:bg-white/5 border border-gray-200 dark:border-white/10 shadow-sm';
const sectionTitle = 'text-sm font-bold uppercase tracking-wide text-gray-800 dark:text-slate-200';

// ---------------------------------------------------------------------------
// Small building blocks
// ---------------------------------------------------------------------------

// Always show a % change vs the previous period. With nothing in the previous
// period, any activity now counts as +100%.
const pctVs = (current = 0, previous = 0) => {
  if (!previous) return current ? 100 : 0;
  return Math.round(((current - previous) / previous) * 1000) / 10;
};

const changeCls = (value) =>
  value > 0
    ? 'text-emerald-700 dark:text-emerald-400'
    : value < 0
      ? 'text-rose-700 dark:text-rose-400'
      : 'text-gray-500 dark:text-gray-400';

const signed = (value) => `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value)}%`;

function ChangeBadge({ value, before }) {
  return (
    <span className="text-xs whitespace-nowrap">
      <span className={`font-bold ${changeCls(value)}`}>{signed(value)}</span>
      {before !== undefined && <span className="text-gray-500 dark:text-gray-400"> (was {fmt(before)})</span>}
    </span>
  );
}

function StatTile({ label, value, change, before, hint }) {
  return (
    <div className={`${card} p-4 min-w-0`}>
      <div className="text-sm sm:text-base font-semibold leading-snug text-gray-700 dark:text-gray-300">{label}</div>
      <div className="mt-1 text-2xl sm:text-3xl font-black text-gray-900 dark:text-white tabular-nums">{value}</div>
      <div className="mt-1 flex items-center gap-1.5 min-h-[18px]">
        {change !== undefined && <ChangeBadge value={change} before={before} />}
        {hint && <span className="text-xs text-gray-500 dark:text-gray-400 truncate">{hint}</span>}
      </div>
    </div>
  );
}


const readLang = () => {
  try { return localStorage.getItem('aiReportLang') === 'bn' ? 'bn' : 'en'; } catch { return 'en'; }
};

/** AI-written comparison of this period with the one before it. */
function PeriodReport({ totals, previous, days, pageId, reloadKey }) {
  const [lang, setLang] = useState(readLang);
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [nonce, setNonce] = useState(0);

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
  }, [pageId, days, lang, nonce, reloadKey]);

  const pickLang = (l) => {
    setLang(l);
    try { localStorage.setItem('aiReportLang', l); } catch { /* ignore */ }
  };

  const overall = pctVs(totals.engagement, previous.engagement);
  const verdictCls =
    report?.verdict === 'better' ? changeCls(1) : report?.verdict === 'worse' ? changeCls(-1) : changeCls(overall);
  const langBtn = (l, label) => (
    <button
      type="button"
      onClick={() => pickLang(l)}
      className={`px-2.5 py-1 text-xs font-semibold rounded-md ${lang === l ? 'bg-indigo-600 text-white' : 'text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-white/10'}`}
    >
      {label}
    </button>
  );

  return (
    <section className={`${card} p-5`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className={sectionTitle}>AI report: last {days} days vs the {days} days before</h2>
          <div className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
            {loading
              ? 'Analysing your Page...'
              : report?.source === 'ai'
                ? `Written by AI from your post data${report.generatedAt ? `, ${new Date(report.generatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}`
                : report
                  ? 'AI is not available right now, showing an automatic summary'
                  : ''}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border border-gray-200 dark:border-white/10 p-0.5">
            {langBtn('en', 'English')}
            {langBtn('bn', 'বাংলা')}
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => setNonce((n) => n + 1)}
            className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-gray-200 dark:border-white/10 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-white/5 disabled:opacity-50"
          >
            {loading ? 'Writing...' : 'New report'}
          </button>
        </div>
      </div>

      {loading && !report && (
        <div className="mt-4 space-y-2 animate-pulse">
          <div className="h-5 w-3/4 rounded bg-gray-200 dark:bg-white/10" />
          <div className="h-4 w-full rounded bg-gray-100 dark:bg-white/5" />
          <div className="h-4 w-5/6 rounded bg-gray-100 dark:bg-white/5" />
        </div>
      )}
      {error && !loading && <p className="mt-3 text-sm text-rose-700 dark:text-rose-400">{error}</p>}

      {report && (
        <div className={loading ? 'opacity-50 transition-opacity' : 'transition-opacity'}>
          <p className={`mt-3 text-base font-bold ${verdictCls}`}>{report.headline}</p>
          {report.summary && <p className="mt-2 text-sm leading-relaxed text-gray-800 dark:text-gray-200">{report.summary}</p>}
          <div className="mt-4 grid gap-5 md:grid-cols-2">
            {report.highlights?.length > 0 && (
              <div>
                <h3 className="text-sm font-bold text-gray-900 dark:text-white">{lang === 'bn' ? 'আগে বনাম এখন' : 'Before vs now'}</h3>
                <ul className="mt-2 space-y-1.5 text-sm text-gray-800 dark:text-gray-200 list-disc pl-5">
                  {report.highlights.map((h, i) => <li key={i}>{h}</li>)}
                </ul>
              </div>
            )}
            {report.suggestions?.length > 0 && (
              <div>
                <h3 className="text-sm font-bold text-gray-900 dark:text-white">{lang === 'bn' ? 'এরপর কী করবেন' : 'What to do next'}</h3>
                <ul className="mt-2 space-y-1.5 text-sm text-gray-800 dark:text-gray-200 list-disc pl-5">
                  {report.suggestions.map((h, i) => <li key={i}>{h}</li>)}
                </ul>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

const METRIC_NAMES = { reactions: 'reactions', comments: 'comments', shares: 'shares' };
const plural = (n, word) => `${fmt(n)} ${n === 1 ? word : `${word}s`}`;

/** Published posts that got far less response than usual, with a one-click repost. */
function RepostSuggestions({ pageId, reloadKey, onRepost }) {
  const [data, setData] = useState(null);
  const [busyId, setBusyId] = useState('');

  useEffect(() => {
    let alive = true;
    analyticsService
      .getRepostSuggestions({ pageId })
      .then((res) => { if (alive) setData(res?.data || null); })
      .catch(() => { if (alive) setData(null); });
    return () => { alive = false; };
  }, [pageId, reloadKey]);

  const dismiss = async (id) => {
    setBusyId(id);
    try {
      await analyticsService.dismissRepost(id);
      setData((d) => d && { ...d, posts: d.posts.filter((p) => p._id !== id), total: Math.max(0, d.total - 1) });
      window.dispatchEvent(new Event('repost-suggestions-changed'));
    } catch { /* keep it in the list */ } finally {
      setBusyId('');
    }
  };

  if (!data || !data.posts?.length) return null;
  const base = data.baseline || {};

  return (
    <section className={`${card} p-5 border-rose-200 dark:border-rose-500/30`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className={sectionTitle}>Posts to repost ({data.total})</h2>
        <span className="text-xs text-gray-500 dark:text-gray-400">
          Usual post: {fmt(base.reactions)} reactions, {fmt(base.comments)} comments, {fmt(base.shares)} shares
        </span>
      </div>
      <p className="mt-1 text-sm text-gray-700 dark:text-gray-300">
        These posts got less than half the response your posts usually get. Repost them with a new AI caption and a new photocard.
      </p>
      <ul className="mt-4 divide-y divide-gray-100 dark:divide-white/5">
        {data.posts.map((p) => {
          const weak = p.weakMetrics?.length ? p.weakMetrics.map((m) => METRIC_NAMES[m]).join(', ') : 'overall response';
          return (
            <li key={p._id} className="py-3 flex flex-col sm:flex-row sm:items-center gap-3">
              <div className="flex items-center gap-3 min-w-0 flex-1">
                {p.photocardUrl ? (
                  <img src={p.photocardUrl} alt="" className="w-14 h-14 rounded-lg object-cover shrink-0 bg-gray-100 dark:bg-white/10" />
                ) : (
                  <div className="w-14 h-14 rounded-lg shrink-0 bg-gray-100 dark:bg-white/10" />
                )}
                <div className="min-w-0">
                  <div className="font-semibold text-gray-900 dark:text-white truncate">{p.productName}</div>
                  <div className="text-xs text-gray-500 dark:text-gray-400">
                    {p.daysAgo} days ago{p.facebookPageName ? ` on ${p.facebookPageName}` : ''}
                  </div>
                  <div className="text-sm text-gray-800 dark:text-gray-200 tabular-nums">
                    {plural(p.stats.reactions, 'reaction')}, {plural(p.stats.comments, 'comment')}, {plural(p.stats.shares, 'share')}
                    <span className="font-bold text-rose-700 dark:text-rose-400"> ({p.percentOfUsual}% of usual)</span>
                  </div>
                  <div className="text-xs text-gray-600 dark:text-gray-400">Low: {weak}</div>
                </div>
              </div>
              <div className="flex gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onRepost(p)}
                  className="px-3.5 py-2 text-sm font-semibold rounded-lg bg-indigo-600 text-white hover:bg-indigo-700"
                >
                  Repost with new design
                </button>
                <button
                  type="button"
                  disabled={busyId === p._id}
                  onClick={() => dismiss(p._id)}
                  className="px-3 py-2 text-sm font-semibold rounded-lg border border-gray-200 dark:border-white/10 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-white/5 disabled:opacity-50"
                >
                  Dismiss
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Legend({ colors }) {
  return (
    <div className="flex flex-wrap gap-4 text-xs text-gray-700 dark:text-gray-300">
      {SERIES.map((s) => (
        <span key={s.key} className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-sm" style={{ background: colors[s.key] }} />
          {s.label}
        </span>
      ))}
    </div>
  );
}

function Tooltip({ x, y, children }) {
  return (
    <div
      className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full rounded-lg bg-gray-900 text-white dark:bg-white dark:text-gray-900 px-3 py-2 text-xs shadow-lg whitespace-nowrap"
      style={{ left: x, top: y - 8 }}
    >
      {children}
    </div>
  );
}

function EmptyNote({ children }) {
  return <div className="py-10 text-center text-sm text-gray-500 dark:text-gray-400">{children}</div>;
}

// ---------------------------------------------------------------------------
// Charts
// ---------------------------------------------------------------------------

/** Stacked daily engagement bars (reactions / comments / shares). */
function EngagementChart({ daily, colors }) {
  const [hover, setHover] = useState(null);
  const W = 760;
  const H = 240;
  const pad = { l: 36, r: 8, t: 10, b: 26 };
  const plotW = W - pad.l - pad.r;
  const plotH = H - pad.t - pad.b;
  const totals = daily.map((d) => d.reactions + d.comments + d.shares);
  const max = niceMax(Math.max(...totals, 0));
  const slot = plotW / Math.max(daily.length, 1);
  const barW = Math.max(2, Math.min(28, slot - 2));
  const y = (v) => pad.t + plotH - (v / max) * plotH;
  const labelEvery = Math.ceil(daily.length / 8);
  const ticks = [0, max / 2, max];

  return (
    <div className="overflow-x-auto">
    <div className="relative min-w-[560px]" onMouseLeave={() => setHover(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label="Daily engagement chart">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke={colors.grid} strokeWidth="1" />
            <text x={pad.l - 6} y={y(t) + 4} textAnchor="end" fontSize="10" fill={colors.axis}>{fmt(t)}</text>
          </g>
        ))}
        {daily.map((d, i) => {
          const cx = pad.l + slot * i + slot / 2;
          let acc = 0;
          const segs = SERIES.map((s) => {
            const v = d[s.key];
            const seg = { key: s.key, v, y0: acc, y1: acc + v };
            acc += v;
            return seg;
          }).filter((s) => s.v > 0);
          return (
            <g key={d.date}>
              {segs.map((s, si) => {
                const top = y(s.y1);
                // 2px surface gap between stacked segments
                const h = Math.max(0, y(s.y0) - top - (si > 0 ? 2 : 0));
                const isTop = si === segs.length - 1;
                return (
                  <rect
                    key={s.key}
                    x={cx - barW / 2}
                    y={top}
                    width={barW}
                    height={h}
                    rx={isTop ? Math.min(4, barW / 2) : 0}
                    fill={colors[s.key]}
                    opacity={hover === null || hover === i ? 1 : 0.45}
                  />
                );
              })}
              {i % labelEvery === 0 && (
                <text x={cx} y={H - 8} textAnchor="middle" fontSize="10" fill={colors.axis}>{fmtDay(d.date)}</text>
              )}
              {/* Hit target: full column, larger than the bar */}
              <rect
                x={pad.l + slot * i}
                y={pad.t}
                width={slot}
                height={plotH}
                fill="transparent"
                onMouseEnter={() => setHover(i)}
                onFocus={() => setHover(i)}
                tabIndex={-1}
              />
            </g>
          );
        })}
      </svg>
      {hover !== null && daily[hover] && (
        <Tooltip x={`${((pad.l + slot * hover + slot / 2) / W) * 100}%`} y={0}>
          <div className="font-bold mb-1">{fmtDay(daily[hover].date, { weekday: 'short', month: 'short', day: 'numeric' })}</div>
          {SERIES.map((s) => (
            <div key={s.key} className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-sm" style={{ background: colors[s.key] }} />
              <span className="flex-1">{s.label}</span>
              <span className="font-semibold tabular-nums">{fmt(daily[hover][s.key])}</span>
            </div>
          ))}
          <div className="mt-1 opacity-75">{daily[hover].posts} post{daily[hover].posts === 1 ? '' : 's'} published</div>
        </Tooltip>
      )}
    </div>
    </div>
  );
}

/** Single-series line with area + crosshair tooltip. */
function TrendLine({ series, color, gridColor, axisColor, label }) {
  const [hover, setHover] = useState(null);
  if (!series || !series.length) return <EmptyNote>No data for this period.</EmptyNote>;
  const W = 360;
  const H = 120;
  const pad = { l: 4, r: 4, t: 8, b: 18 };
  const plotW = W - pad.l - pad.r;
  const plotH = H - pad.t - pad.b;
  const max = niceMax(Math.max(...series.map((s) => s.value), 0));
  const x = (i) => pad.l + (series.length === 1 ? plotW / 2 : (i / (series.length - 1)) * plotW);
  const y = (v) => pad.t + plotH - (v / max) * plotH;
  const line = series.map((s, i) => `${i ? 'L' : 'M'}${x(i)},${y(s.value)}`).join(' ');
  const area = `${line} L${x(series.length - 1)},${pad.t + plotH} L${x(0)},${pad.t + plotH} Z`;

  const onMove = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * W;
    const i = Math.round(((px - pad.l) / plotW) * (series.length - 1));
    setHover(Math.max(0, Math.min(series.length - 1, i)));
  };

  return (
    <div className="relative">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full h-auto"
        role="img"
        aria-label={label}
        onMouseMove={onMove}
        onMouseLeave={() => setHover(null)}
      >
        <line x1={pad.l} x2={W - pad.r} y1={pad.t + plotH} y2={pad.t + plotH} stroke={gridColor} />
        <path d={area} fill={color} opacity="0.12" />
        <path d={line} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        <text x={pad.l} y={H - 4} fontSize="10" fill={axisColor}>{fmtDay(series[0].date)}</text>
        <text x={W - pad.r} y={H - 4} fontSize="10" fill={axisColor} textAnchor="end">{fmtDay(series[series.length - 1].date)}</text>
        {hover !== null && (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={pad.t + plotH} stroke={axisColor} strokeDasharray="3 3" />
            <circle cx={x(hover)} cy={y(series[hover].value)} r="4" fill={color} stroke="currentColor" strokeWidth="0" />
          </g>
        )}
      </svg>
      {hover !== null && (
        <Tooltip x={`${(x(hover) / W) * 100}%`} y={0}>
          <span className="font-bold">{fmt(series[hover].value)}</span>
          <span className="opacity-75"> · {fmtDay(series[hover].date)}</span>
        </Tooltip>
      )}
    </div>
  );
}

/** Weekday x hour heatmap of average engagement per post. */
function BestTimeHeatmap({ heatmap, colors }) {
  const [hover, setHover] = useState(null);
  const lookup = useMemo(() => {
    const m = new Map();
    heatmap.forEach((c) => m.set(`${c.day}-${c.hour}`, c));
    return m;
  }, [heatmap]);
  const max = Math.max(...heatmap.map((c) => c.avgEngagement), 0);

  return (
    <div className="relative overflow-x-auto">
      <div className="min-w-[560px]">
        <div className="grid gap-[2px]" style={{ gridTemplateColumns: '36px repeat(24, minmax(0, 1fr))' }}>
          <div />
          {Array.from({ length: 24 }, (_, h) => (
            <div key={h} className="text-[9px] text-center text-gray-500 dark:text-gray-400">
              {h % 3 === 0 ? fmtHour(h).replace(' ', '') : ''}
            </div>
          ))}
          {DAYS.map((dayName, d) => (
            <React.Fragment key={dayName}>
              <div className="text-[11px] text-gray-600 dark:text-gray-400 flex items-center">{dayName}</div>
              {Array.from({ length: 24 }, (_, h) => {
                const c = lookup.get(`${d}-${h}`);
                const t = c && max ? c.avgEngagement / max : 0;
                const bg = c ? mix(colors.seqLow, colors.seqHigh, 0.15 + t * 0.85) : colors.empty;
                const active = hover && hover.day === d && hover.hour === h;
                return (
                  <div
                    key={h}
                    className={`h-6 rounded-[3px] ${active ? 'ring-2 ring-gray-900 dark:ring-white' : ''}`}
                    style={{ background: bg }}
                    onMouseEnter={() => setHover({ day: d, hour: h, cell: c })}
                    onMouseLeave={() => setHover(null)}
                    aria-label={c ? `${dayName} ${fmtHour(h)}: ${c.avgEngagement} avg engagement over ${c.posts} posts` : undefined}
                  />
                );
              })}
            </React.Fragment>
          ))}
        </div>
        <div className="mt-3 flex items-center gap-2 text-[11px] text-gray-600 dark:text-gray-400">
          <span>Less</span>
          <span
            className="h-2 w-28 rounded-full"
            style={{ background: `linear-gradient(90deg, ${mix(colors.seqLow, colors.seqHigh, 0.15)}, ${colors.seqHigh})` }}
          />
          <span>More engagement per post</span>
        </div>
      </div>
      {hover && (
        <div className="mt-2 text-xs text-gray-700 dark:text-gray-300">
          <span className="font-bold">{DAYS[hover.day]} {fmtHour(hover.hour)}</span>
          {hover.cell
            ? ` · ${hover.cell.avgEngagement} avg engagement · ${hover.cell.posts} post${hover.cell.posts === 1 ? '' : 's'}`
            : ' · no posts at this time yet'}
        </div>
      )}
    </div>
  );
}

/** Horizontal bars for a ranked list (single hue). */
function HBarList({ rows, color, valueKey, labelKey, sub }) {
  const max = Math.max(...rows.map((r) => r[valueKey]), 1);
  return (
    <div className="space-y-3">
      {rows.map((r) => (
        <div key={r[labelKey]}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="font-semibold text-gray-800 dark:text-gray-200 truncate">{r[labelKey]}</span>
            <span className="tabular-nums text-gray-900 dark:text-white font-bold shrink-0">{fmt(r[valueKey])}</span>
          </div>
          <div className="mt-1 h-2 rounded-full bg-gray-100 dark:bg-white/5 overflow-hidden">
            <div className="h-full rounded-full" style={{ width: `${(r[valueKey] / max) * 100}%`, background: color }} />
          </div>
          {sub && <div className="mt-0.5 text-[11px] text-gray-500 dark:text-gray-400">{sub(r)}</div>}
        </div>
      ))}
    </div>
  );
}

const STATUS_ROWS = [
  { key: 'published', label: 'Published', cls: 'bg-emerald-600 dark:bg-emerald-500' },
  { key: 'scheduled', label: 'Scheduled', cls: 'bg-indigo-600 dark:bg-indigo-400' },
  { key: 'failed', label: 'Failed', cls: 'bg-rose-600 dark:bg-rose-500' },
  { key: 'draft', label: 'Drafts', cls: 'bg-gray-400 dark:bg-gray-500' }
];

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function Dashboard() {
  const navigate = useNavigate();
  const { user, refreshProfile } = useAuth();
  const { theme = 'dark' } = useOutletContext() || {};
  const colors = PALETTE[theme === 'light' ? 'light' : 'dark'];

  const [pages, setPages] = useState([]);
  const [pageId, setPageId] = useState('');
  const [days, setDays] = useState(30);
  const [overview, setOverview] = useState(null);
  const [insights, setInsights] = useState(null);
  const [insightsError, setInsightsError] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [refreshMsg, setRefreshMsg] = useState('');
  const [showTable, setShowTable] = useState(false);
  const [needsReconnect, setNeedsReconnect] = useState(false);
  const [connecting, setConnecting] = useState(false);

  useEffect(() => {
    // Sync profile + Facebook Pages as soon as the dashboard opens (e.g. right after Facebook login)
    refreshProfile();
    facebookService
      .getPages()
      .then((res) => {
        setPages(res?.pages || res?.data?.pages || []);
        setNeedsReconnect(Boolean(res?.needsReconnect ?? res?.data?.needsReconnect));
      })
      .catch((err) => {
        setPages([]);
        setNeedsReconnect(err?.data?.code === 'FB_TOKEN_EXPIRED');
      });
  }, []);

  const reconnect = async () => {
    setConnecting(true);
    try {
      await startFacebookOAuth('link');
    } catch {
      setConnecting(false);
    }
  };

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    setInsightsError('');
    try {
      const res = await analyticsService.getOverview({ pageId, days });
      setOverview(res?.data || null);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
    try {
      const res = await analyticsService.getPageInsights({ pageId, days });
      setInsights(res?.data || null);
    } catch (err) {
      setInsights(null);
      setInsightsError(err.message);
    }
  }, [pageId, days]);

  useEffect(() => {
    load();
  }, [load]);

  const refresh = async () => {
    setRefreshing(true);
    setRefreshMsg('');
    try {
      const res = await analyticsService.refreshStats({ pageId });
      setRefreshMsg(res?.message || 'Stats updated.');
      await load();
    } catch (err) {
      setRefreshMsg(err.message);
    } finally {
      setRefreshing(false);
    }
  };

  const t = overview?.totals;
  const prev = overview?.previousTotals || {};
  const hasPosts = (t?.posts || 0) > 0;
  const statusTotal = overview ? STATUS_ROWS.reduce((s, r) => s + (overview.statusCounts[r.key] || 0), 0) : 0;
  const best = overview?.bestSlot;
  const fbConnected = Boolean(user?.facebookConnected || user?.facebookId);
  const showReconnect = fbConnected && (needsReconnect || insights?.needsPermission);

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* Header: one primary action */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-gray-200 dark:border-white/[0.08]">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black text-gray-900 dark:text-white tracking-tight">
            {user?.name ? `Welcome back, ${user.name.split(' ')[0]}` : 'Dashboard'}
          </h1>
          <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">Your Facebook Pages and how your posts are performing.</p>
        </div>
        <button
          type="button"
          onClick={() => navigate('/generate')}
          className="h-10 px-5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm shadow-sm transition active:scale-95 shrink-0"
        >
          + Create New Post
        </button>
      </div>

      {/* Reconnect warning */}
      {showReconnect && (
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 p-4 rounded-2xl bg-amber-50 border border-amber-200 dark:bg-amber-500/10 dark:border-amber-500/30">
                    <div className="flex-1 text-sm text-amber-900 dark:text-amber-200">
            <b>Reconnect Facebook</b>{' '}
            {needsReconnect
              ? 'Your Facebook session has expired, so posting and stats are paused.'
              : 'to allow Page insights (views and followers) on this dashboard.'}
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

      {/* Performance: filters in one row above the charts */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pt-2">
        <div>
          <h2 className="text-xl font-black text-gray-900 dark:text-white tracking-tight">Performance</h2>
          <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
            {overview?.lastSyncedAt
              ? `Stats updated ${new Date(overview.lastSyncedAt).toLocaleString()}.`
              : 'Press Refresh stats to pull the latest numbers from Facebook.'}
          </p>
        </div>

        {/* Filters: one row above the charts */}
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
          <div className="inline-flex h-9 rounded-xl border border-gray-300 dark:border-white/15 overflow-hidden" role="group" aria-label="Date range">
            {RANGES.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setDays(r)}
                className={`px-3 text-sm font-semibold transition-colors ${
                  days === r
                    ? 'bg-indigo-600 text-white'
                    : 'text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-white/10'
                }`}
              >
                {r}d
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={refresh}
            disabled={refreshing}
            className="h-9 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-sm font-semibold"
          >
            {refreshing ? 'Refreshing…' : 'Refresh stats'}
          </button>
        </div>
      </div>

      {refreshMsg && <div className="text-sm text-gray-700 dark:text-gray-300">{refreshMsg}</div>}
      {error && (
        <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-sm text-rose-800 dark:text-rose-300">
          {error}
        </div>
      )}

      {loading && !overview ? (
        <EmptyNote>Loading analytics…</EmptyNote>
      ) : overview ? (
        <>
          {/* KPI tiles */}
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
            <StatTile label="Posts" value={fmt(t.posts)} change={pctVs(t.posts, prev.posts)} before={prev.posts || 0} />
            <StatTile label="Reactions" value={fmt(t.reactions)} change={pctVs(t.reactions, prev.reactions)} before={prev.reactions || 0} />
            <StatTile label="Comments" value={fmt(t.comments)} change={pctVs(t.comments, prev.comments)} before={prev.comments || 0} />
            <StatTile label="Shares" value={fmt(t.shares)} change={pctVs(t.shares, prev.shares)} before={prev.shares || 0} />
            <StatTile label="Avg / post" value={fmt(t.avgEngagement)} change={pctVs(t.avgEngagement, prev.avgEngagement)} before={prev.avgEngagement || 0} />
            <StatTile
              label="Followers"
              value={insights?.followers !== null && insights?.followers !== undefined ? fmt(insights.followers) : '–'}
              hint={
                insights?.totals?.netFollows !== undefined
                  ? `${insights.totals.netFollows >= 0 ? '+' : ''}${fmt(insights.totals.netFollows)} in ${days}d`
                  : pageId || pages.length ? 'selected Page' : 'connect a Page'
              }
            />
          </div>
          <PeriodReport totals={t} previous={prev} days={days} pageId={pageId} reloadKey={overview?.to} />
          <RepostSuggestions pageId={pageId} reloadKey={overview?.to} onRepost={(p) => navigate('/generate', { state: { repost: p } })} />

          {!hasPosts && (
            <div className={`${card} p-6 text-center`}>
              <div className="text-sm text-gray-700 dark:text-gray-300">
                No published posts in the last {days} days{pageId ? ' for this Page' : ''}.
              </div>
              <button
                type="button"
                onClick={() => navigate('/generate')}
                className="mt-3 h-9 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold"
              >
                Create a post
              </button>
            </div>
          )}

          {/* Engagement over time */}
          <section className={`${card} p-5`}>
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div>
                <h2 className={sectionTitle}>Engagement by publish day</h2>
                <p className="text-xs text-gray-500 dark:text-gray-400">Current totals of the posts published each day</p>
              </div>
              <div className="flex items-center gap-4">
                <Legend colors={colors} />
                <button
                  type="button"
                  onClick={() => setShowTable((v) => !v)}
                  className="text-xs font-semibold text-indigo-700 dark:text-indigo-300 hover:underline"
                >
                  {showTable ? 'Show chart' : 'Show table'}
                </button>
              </div>
            </div>
            {showTable ? (
              <div className="max-h-72 overflow-auto">
                <table className="w-full text-sm">
                  <thead className="text-left text-xs text-gray-600 dark:text-gray-400">
                    <tr>
                      <th className="py-1 pr-3">Date</th>
                      <th className="py-1 pr-3 text-right">Posts</th>
                      {SERIES.map((s) => <th key={s.key} className="py-1 pr-3 text-right">{s.label}</th>)}
                    </tr>
                  </thead>
                  <tbody className="text-gray-800 dark:text-gray-200 tabular-nums">
                    {[...overview.daily].reverse().map((d) => (
                      <tr key={d.date} className="border-t border-gray-100 dark:border-white/5">
                        <td className="py-1 pr-3">{fmtDay(d.date, { weekday: 'short', month: 'short', day: 'numeric' })}</td>
                        <td className="py-1 pr-3 text-right">{d.posts}</td>
                        {SERIES.map((s) => <td key={s.key} className="py-1 pr-3 text-right">{fmt(d[s.key])}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EngagementChart daily={overview.daily} colors={colors} />
            )}
          </section>

          {/* Page insights */}
          <section className={`${card} p-5`}>
            <div className="mb-4">
              <h2 className={sectionTitle}>Page insights{insights?.pageName ? ` · ${insights.pageName}` : ''}</h2>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                From Facebook{!pageId && insights?.pageName ? ' (your selected Page; pick a Page above to switch)' : ''}
              </p>
            </div>
            {insightsError ? (
              <EmptyNote>{insightsError}</EmptyNote>
            ) : insights ? (
              <>
                <div className="grid gap-5 md:grid-cols-2">
                  <div>
                    <div className="flex items-baseline justify-between">
                      <span className="text-sm font-semibold text-gray-800 dark:text-gray-200">Daily views</span>
                      <span className="text-lg font-black text-gray-900 dark:text-white tabular-nums">{fmt(insights.totals.views)}</span>
                    </div>
                    {insights.series.views ? (
                      <TrendLine series={insights.series.views} color={colors.reactions} gridColor={colors.grid} axisColor={colors.axis} label="Daily Page views" />
                    ) : (
                      <EmptyNote>Views are not available for this Page.</EmptyNote>
                    )}
                    {insights.totals.viewers !== undefined && (
                      <div className="text-[11px] text-gray-500 dark:text-gray-400">
                        {fmt(insights.totals.viewers)} viewers (summed per day)
                      </div>
                    )}
                  </div>
                  <div>
                    <div className="flex items-baseline justify-between">
                      <span className="text-sm font-semibold text-gray-800 dark:text-gray-200">New followers</span>
                      <span className="text-lg font-black text-gray-900 dark:text-white tabular-nums">{fmt(insights.totals.newFollows)}</span>
                    </div>
                    {insights.series.newFollows ? (
                      <TrendLine series={insights.series.newFollows} color={colors.shares} gridColor={colors.grid} axisColor={colors.axis} label="Daily new followers" />
                    ) : (
                      <EmptyNote>Follower data is not available for this Page.</EmptyNote>
                    )}
                    {insights.totals.unfollows !== undefined && (
                      <div className="text-[11px] text-gray-500 dark:text-gray-400">{fmt(insights.totals.unfollows)} unfollows</div>
                    )}
                  </div>
                </div>
              </>
            ) : (
              <EmptyNote>Loading Page insights…</EmptyNote>
            )}
          </section>

          <div className="grid gap-6 xl:grid-cols-5">
            {/* Best time */}
            <section className={`${card} p-5 xl:col-span-3 min-w-0`}>
              <h2 className={sectionTitle}>Best time to post</h2>
              <p className="text-xs text-gray-500 dark:text-gray-400 mb-4">
                Average engagement per post by weekday and hour (your local time, all published posts)
              </p>
              {overview.heatmap.length ? (
                <>
                  {best && (
                    <div className="mb-4 p-3 rounded-xl bg-indigo-50 dark:bg-indigo-500/10 border border-indigo-100 dark:border-indigo-500/20 text-sm text-gray-800 dark:text-gray-200">
                      Best so far: <b>{DAYS[best.day]} around {fmtHour(best.hour)}</b> · {best.avgEngagement} avg engagement
                      {best.posts < 3 && <span className="text-gray-500 dark:text-gray-400"> (only {best.posts} post{best.posts === 1 ? '' : 's'}; post more to confirm)</span>}
                    </div>
                  )}
                  <BestTimeHeatmap heatmap={overview.heatmap} colors={colors} />
                </>
              ) : (
                <EmptyNote>Publish a few posts to see your best posting time.</EmptyNote>
              )}
            </section>

            {/* Status + categories */}
            <div className="xl:col-span-2 space-y-6 min-w-0">
              <section className={`${card} p-5`}>
                <h2 className={`${sectionTitle} mb-4`}>Post status · {days}d</h2>
                {statusTotal ? (
                  <>
                    <div className="flex h-3 rounded-full overflow-hidden gap-[2px] mb-4">
                      {STATUS_ROWS.filter((r) => overview.statusCounts[r.key]).map((r) => (
                        <div key={r.key} className={r.cls} style={{ width: `${(overview.statusCounts[r.key] / statusTotal) * 100}%` }} />
                      ))}
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {STATUS_ROWS.map((r) => (
                        <div key={r.key} className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                          <span className={`w-2.5 h-2.5 rounded-full ${r.cls}`} />
                          <span className="flex-1">{r.label}</span>
                          <span className="font-bold tabular-nums text-gray-900 dark:text-white">{overview.statusCounts[r.key] || 0}</span>
                        </div>
                      ))}
                    </div>
                  </>
                ) : (
                  <EmptyNote>No posts in this period.</EmptyNote>
                )}
              </section>

              <section className={`${card} p-5`}>
                <h2 className={`${sectionTitle} mb-4`}>Top categories</h2>
                {overview.categories.length ? (
                  <HBarList
                    rows={overview.categories}
                    color={colors.reactions}
                    valueKey="engagement"
                    labelKey="category"
                    sub={(r) => `${r.posts} post${r.posts === 1 ? '' : 's'} · ${r.avgEngagement} avg`}
                  />
                ) : (
                  <EmptyNote>No published posts in this period.</EmptyNote>
                )}
              </section>
            </div>
          </div>

          {/* Top posts */}
          <section className={`${card} p-5`}>
            <h2 className={`${sectionTitle} mb-4`}>Top posts · {days}d</h2>
            {overview.topPosts.length ? (
              <div className="divide-y divide-gray-100 dark:divide-white/5">
                {overview.topPosts.map((p, i) => {
                  const url = facebookPostUrl(p);
                  return (
                    <div key={p._id} className="py-3 flex items-center gap-3 sm:gap-4">
                      <div className="w-6 text-center text-sm font-black text-gray-500 dark:text-gray-400">{i + 1}</div>
                      {p.photocardUrl ? (
                        <img src={p.photocardUrl} alt="" className="hidden sm:block w-14 h-14 rounded-xl object-cover border border-gray-200 dark:border-white/10 shrink-0" />
                      ) : (
                        <div className="hidden sm:block w-14 h-14 rounded-xl bg-gray-100 dark:bg-white/5 shrink-0" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-bold text-gray-900 dark:text-white truncate">{p.productName}</div>
                        <div className="text-xs text-gray-600 dark:text-gray-400 truncate">{p.generatedCaption}</div>
                        <div className="mt-1 flex flex-wrap gap-x-3 text-[11px] text-gray-600 dark:text-gray-400 tabular-nums">
                          <span>{fmt(p.reactionsCount)} reactions</span>
                          <span>{fmt(p.commentsCount)} comments</span>
                          <span>{fmt(p.sharesCount)} shares</span>
                          {p.viewsCount > 0 && <span>{fmt(p.viewsCount)} views</span>}
                          <span>{new Date(p.publishedAt).toLocaleDateString()}</span>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-lg font-black text-gray-900 dark:text-white tabular-nums">{fmt(p.engagement)}</div>
                        {url && (
                          <a href={url} target="_blank" rel="noopener noreferrer" className="text-xs font-semibold text-indigo-700 dark:text-indigo-300 hover:underline">
                            Open on Facebook
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <EmptyNote>No published posts in this period.</EmptyNote>
            )}
          </section>
        </>
      ) : null}

      <UpcomingScheduledWidget />
    </div>
  );
}
