/**
 * OmniMarket AI - Connection Health
 * Shows whether the Facebook connection still works: user token expiry and
 * days left, each Page token, granted / missing permissions, Meta Graph API
 * rate-limit usage (from X-App-Usage / X-Business-Use-Case-Usage headers),
 * when a reconnect is needed, and the most recent failed Facebook calls.
 */

import React, { useEffect, useState } from 'react';
import { facebookService } from '../services/facebookService';
import { startFacebookOAuth } from '../hooks/useOAuthFlow';
import { RECONNECT_WARN_DAYS, dataAccessDaysLeft } from '../utils/connectionHealth';

const card = 'rounded-2xl bg-white dark:bg-white/5 border border-gray-200 dark:border-white/10 shadow-sm';
const sectionTitle = 'text-sm font-bold uppercase tracking-wide text-gray-800 dark:text-slate-200';

const WARN_DAYS = RECONNECT_WARN_DAYS;
const WARN_USAGE = 80;

const PERMISSION_INFO = {
  pages_show_list: 'See the Pages you manage',
  pages_manage_posts: 'Publish and schedule posts',
  pages_read_engagement: 'Read likes, comments and shares',
  pages_manage_metadata: 'Receive comments and messages (auto reply)',
  pages_messaging: 'Send auto-reply messages',
  read_insights: 'Read Page reach and views for reports'
};

const fmtDate = (iso) =>
  iso ? new Date(iso).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }) : '–';
const fmtTime = (iso) =>
  iso ? new Date(iso).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '–';

const tone = {
  ok: {
    pill: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/30',
    bar: 'bg-emerald-600 dark:bg-emerald-400',
    text: 'text-emerald-700 dark:text-emerald-400'
  },
  warn: {
    pill: 'bg-amber-50 text-amber-900 border-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-500/30',
    bar: 'bg-amber-500 dark:bg-amber-400',
    text: 'text-amber-700 dark:text-amber-400'
  },
  bad: {
    pill: 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-500/10 dark:text-rose-300 dark:border-rose-500/30',
    bar: 'bg-rose-600 dark:bg-rose-400',
    text: 'text-rose-700 dark:text-rose-400'
  }
};

function Pill({ kind, children }) {
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full border text-xs font-bold ${tone[kind].pill}`}>
      {children}
    </span>
  );
}

const usageKind = (pct) => (pct >= 95 ? 'bad' : pct >= WARN_USAGE ? 'warn' : 'ok');

/** One horizontal meter: label, percent and a bar. */
function UsageBar({ label, pct }) {
  const kind = usageKind(pct);
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm text-gray-700 dark:text-gray-300">{label}</span>
        <span className={`text-sm font-bold tabular-nums ${tone[kind].text}`}>{pct}%</span>
      </div>
      <div className="mt-1.5 h-2.5 rounded-full bg-gray-100 dark:bg-white/5 overflow-hidden">
        <div className={`h-full rounded-full ${tone[kind].bar}`} style={{ width: `${Math.min(pct, 100)}%` }} />
      </div>
    </div>
  );
}

function Stat({ label, value, sub, kind }) {
  return (
    <div className={`${card} p-5`}>
      <div className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">{label}</div>
      <div className={`mt-2 text-2xl font-black tabular-nums ${kind ? tone[kind].text : 'text-gray-900 dark:text-white'}`}>{value}</div>
      {sub && <div className="mt-1 text-xs text-gray-600 dark:text-gray-400">{sub}</div>}
    </div>
  );
}

export default function ConnectionHealth() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [nonce, setNonce] = useState(0);
  const [reconnecting, setReconnecting] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    facebookService
      .getConnectionHealth({ fresh: nonce > 0 })
      .then((res) => { if (alive) setData(res?.data || null); })
      .catch((err) => { if (alive) setError(err?.message || 'Could not check the Facebook connection.'); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [nonce]);

  const reconnect = async () => {
    setReconnecting(true);
    try {
      await startFacebookOAuth('link');
    } catch (err) {
      setError(err?.message || 'Could not start Facebook login.');
      setReconnecting(false);
    }
  };

  const tok = data?.userToken;
  const daysLeft = tok?.daysLeft;
  const tokenKind = !tok ? 'ok' : !tok.valid ? 'bad' : daysLeft !== null && daysLeft <= WARN_DAYS ? 'warn' : 'ok';
  const missing = data?.permissions?.missing || [];
  const appPct = data?.usage?.app ? Math.max(data.usage.app.callCount, data.usage.app.totalTime, data.usage.app.totalCputime) : 0;
  const pagePctMax = Math.max(0, ...(data?.usage?.pages || []).map((p) => Math.max(p.callCount, p.totalTime, p.totalCputime)));
  const limitPct = Math.max(appPct, pagePctMax);
  const brokenPages = (data?.pages || []).filter((p) => !p.valid);

  const dataLeft = dataAccessDaysLeft(tok);
  let banner = null;
  if (data && data.connected === false) {
    banner = {
      kind: 'warn',
      title: 'Facebook is not connected',
      text: 'Connect Facebook to publish, schedule posts and use auto reply.',
      button: 'Connect Facebook'
    };
  } else if (tok && !tok.valid) {
    banner = {
      kind: 'bad',
      title: 'Facebook login has stopped working',
      text: brokenPages.length
        ? `${tok.invalidReason || 'Your Facebook login was cancelled or has expired.'} Posting, scheduling and auto reply are paused until you reconnect.`
        : `${tok.invalidReason || 'Your Facebook login was cancelled or has expired.'} Your Pages can still post for now, but loading Pages and reports need a fresh login.`
    };
  } else if (brokenPages.length) {
    banner = {
      kind: 'bad',
      title: `${brokenPages.length} Page${brokenPages.length === 1 ? '' : 's'} can no longer be used`,
      text: `${brokenPages.map((p) => p.name).join(', ')}: the Page access was removed. Reconnect and tick the Page again.`
    };
  } else if (daysLeft !== null && daysLeft !== undefined && daysLeft <= WARN_DAYS) {
    banner = {
      kind: 'warn',
      title: `Reconnect Facebook within ${daysLeft} day${daysLeft === 1 ? '' : 's'}`,
      text: `Your Facebook login ends on ${fmtDate(tok.expiresAt)}. Reconnecting takes under a minute and gives you another 60 days.`
    };
  } else if (dataLeft !== null && dataLeft <= WARN_DAYS) {
    banner = {
      kind: dataLeft <= 0 ? 'bad' : 'warn',
      title: dataLeft <= 0 ? 'Facebook data access has ended' : `Reconnect Facebook within ${dataLeft} day${dataLeft === 1 ? '' : 's'}`,
      text: `Facebook stops data access 90 days after your last login (${fmtDate(tok.dataAccessExpiresAt)}). Reconnect to renew it.`
    };
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black text-gray-900 dark:text-white tracking-tight">Connection Health</h1>
          <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
            Is your Facebook connection working, how long it lasts and how much of the Meta API limit is used.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {data?.checkedAt && (
            <span className="text-xs text-gray-500 dark:text-gray-400 mr-1">Checked {fmtTime(data.checkedAt)}</span>
          )}
          <button
            type="button"
            disabled={loading}
            onClick={() => setNonce((n) => n + 1)}
            className="h-9 px-4 rounded-xl border border-gray-300 dark:border-white/15 text-sm font-semibold text-gray-800 dark:text-gray-100 hover:bg-gray-100 dark:hover:bg-white/10 disabled:opacity-60"
          >
            {loading ? 'Checking...' : 'Check now'}
          </button>
          <button
            type="button"
            disabled={reconnecting}
            onClick={reconnect}
            className="h-9 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-sm font-semibold"
          >
            {reconnecting ? 'Redirecting...' : 'Reconnect Facebook'}
          </button>
        </div>
      </div>

      {error && !loading && (
        <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-sm text-rose-800 dark:text-rose-300">
          {error}
        </div>
      )}

      {loading && !data && (
        <div className={`${card} p-6 space-y-3 animate-pulse`}>
          <div className="h-6 w-1/2 rounded bg-gray-200 dark:bg-white/10" />
          <div className="h-4 w-full rounded bg-gray-100 dark:bg-white/5" />
          <div className="h-4 w-4/6 rounded bg-gray-100 dark:bg-white/5" />
        </div>
      )}

      {data && (
        <div className={`space-y-6 ${loading ? 'opacity-50' : ''} transition-opacity`}>
          {banner && (
            <div className={`rounded-2xl border p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${tone[banner.kind].pill}`}>
              <div>
                <div className="text-base font-black">{banner.title}</div>
                <p className="mt-1 text-sm leading-relaxed opacity-90">{banner.text}</p>
              </div>
              <button
                type="button"
                onClick={reconnect}
                disabled={reconnecting}
                className={`shrink-0 h-10 px-5 rounded-xl text-white text-sm font-bold disabled:opacity-60 ${
                  banner.kind === 'bad' ? 'bg-rose-600 hover:bg-rose-700' : 'bg-amber-600 hover:bg-amber-700'
                }`}
              >
                {banner.button || 'Reconnect now'}
              </button>
            </div>
          )}

          {data.connected !== false && (<>
          {/* Summary tiles */}
          <div className="grid gap-4 grid-cols-2 lg:grid-cols-4">
            <Stat
              label="Login token"
              value={!tok?.valid ? 'Not working' : daysLeft === null ? 'No expiry' : `${daysLeft} days left`}
              sub={tok?.valid && tok?.expiresAt ? `Ends ${fmtDate(tok.expiresAt)}` : tok?.valid ? '' : 'Reconnect needed'}
              kind={tokenKind}
            />
            <Stat
              label="Pages"
              value={`${(data.pages || []).length - brokenPages.length} of ${(data.pages || []).length}`}
              sub={brokenPages.length ? `${brokenPages.length} not working` : 'All working'}
              kind={brokenPages.length ? 'bad' : 'ok'}
            />
            <Stat
              label="Permissions"
              value={`${(data.permissions?.granted || []).length} of ${(data.permissions?.granted || []).length + missing.length}`}
              sub={missing.length ? `${missing.length} missing` : 'All given'}
              kind={missing.length ? 'warn' : 'ok'}
            />
            <Stat
              label="API limit used"
              value={`${limitPct}%`}
              sub={limitPct >= 95 ? 'Paused, resets within an hour' : limitPct >= WARN_USAGE ? 'Slow down, near the limit' : 'Plenty left'}
              kind={usageKind(limitPct)}
            />
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            {/* Token details */}
            <section className={`${card} p-6`}>
              <div className="flex items-center justify-between gap-3">
                <h2 className={sectionTitle}>Facebook login</h2>
                <Pill kind={tokenKind}>{!tok?.valid ? 'Not working' : tokenKind === 'warn' ? 'Ending soon' : 'Working'}</Pill>
              </div>
              <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2.5 text-sm">
                <dt className="text-gray-500 dark:text-gray-400">Account</dt>
                <dd className="text-gray-900 dark:text-white font-semibold text-right">{tok?.name || '–'}</dd>
                <dt className="text-gray-500 dark:text-gray-400">Connected on</dt>
                <dd className="text-gray-900 dark:text-white text-right">{fmtDate(tok?.issuedAt)}</dd>
                <dt className="text-gray-500 dark:text-gray-400">Ends on</dt>
                <dd className={`text-right font-semibold ${tone[tokenKind].text}`}>
                  {tok?.expiresAt ? fmtDate(tok.expiresAt) : 'Never'}
                </dd>
                <dt className="text-gray-500 dark:text-gray-400">Data access until</dt>
                <dd className="text-gray-900 dark:text-white text-right">{fmtDate(tok?.dataAccessExpiresAt)}</dd>
              </dl>
              {tok?.valid && tok?.expiresAt && tok?.issuedAt && (
                <div className="mt-5">
                  <div className="h-2.5 rounded-full bg-gray-100 dark:bg-white/5 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${tone[tokenKind].bar}`}
                      style={{ width: `${Math.max(2, Math.min(100, (daysLeft / 60) * 100))}%` }}
                    />
                  </div>
                  <div className="mt-1.5 text-xs text-gray-600 dark:text-gray-400">
                    {daysLeft} of 60 days left. You will see a warning here {WARN_DAYS} days before it ends.
                  </div>
                </div>
              )}

              <h3 className="mt-6 text-xs font-bold uppercase tracking-wide text-gray-500 dark:text-gray-400">Pages</h3>
              <ul className="mt-2 divide-y divide-gray-100 dark:divide-white/10">
                {(data.pages || []).map((p) => (
                  <li key={p.pageId} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-gray-900 dark:text-white truncate">{p.name}</div>
                      <div className="text-xs text-gray-500 dark:text-gray-400">
                        {p.valid ? (p.expiresAt ? `Page token ends ${fmtDate(p.expiresAt)}` : 'Page token does not expire') : p.reason}
                      </div>
                    </div>
                    <Pill kind={p.valid ? 'ok' : 'bad'}>{p.valid ? 'Working' : 'Not working'}</Pill>
                  </li>
                ))}
              </ul>
            </section>

            {/* API usage */}
            <section className={`${card} p-6`}>
              <div className="flex items-center justify-between gap-3">
                <h2 className={sectionTitle}>Meta API limit</h2>
                <Pill kind={usageKind(limitPct)}>
                  {limitPct >= 95 ? 'Limit reached' : limitPct >= WARN_USAGE ? 'Near limit' : 'Normal'}
                </Pill>
              </div>
              <p className="mt-2 text-sm text-gray-600 dark:text-gray-400">
                Meta counts calls over the last hour. When a bar reaches 100%, Facebook pauses calls for a while. It resets on its own, no reconnect needed.
              </p>

              <h3 className="mt-5 text-xs font-bold uppercase tracking-wide text-gray-500 dark:text-gray-400">Whole app</h3>
              <div className="mt-3 space-y-3">
                <UsageBar label="Calls" pct={data.usage?.app?.callCount ?? 0} />
                <UsageBar label="Server time" pct={data.usage?.app?.totalTime ?? 0} />
                <UsageBar label="CPU time" pct={data.usage?.app?.totalCputime ?? 0} />
              </div>

              {(data.usage?.pages || []).map((p) => {
                const pct = Math.max(p.callCount, p.totalTime, p.totalCputime);
                return (
                  <div key={p.pageId} className="mt-5">
                    <h3 className="text-xs font-bold uppercase tracking-wide text-gray-500 dark:text-gray-400">{p.name}</h3>
                    <div className="mt-3">
                      <UsageBar label="Page calls" pct={pct} />
                    </div>
                    {p.minutesToRegain > 0 && (
                      <div className={`mt-1.5 text-xs font-semibold ${tone.bad.text}`}>
                        Paused by Facebook. Back in about {p.minutesToRegain} minutes.
                      </div>
                    )}
                  </div>
                );
              })}
              <div className="mt-4 text-xs text-gray-500 dark:text-gray-400">
                Read from Facebook's reply to the last call at {fmtTime(data.usage?.updatedAt)}.
              </div>
            </section>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            {/* Permissions */}
            <section className={`${card} p-6`}>
              <h2 className={sectionTitle}>Permissions</h2>
              <ul className="mt-3 divide-y divide-gray-100 dark:divide-white/10">
                {[...missing.map((s) => ({ s, ok: false })), ...(data.permissions?.granted || []).map((s) => ({ s, ok: true }))].map(({ s, ok }) => (
                  <li key={s} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-gray-900 dark:text-white">{PERMISSION_INFO[s] || s}</div>
                      <div className="text-xs font-mono text-gray-500 dark:text-gray-400">{s}</div>
                    </div>
                    <Pill kind={ok ? 'ok' : 'warn'}>{ok ? 'Given' : 'Missing'}</Pill>
                  </li>
                ))}
              </ul>
              {missing.length > 0 && (
                <p className="mt-3 text-xs text-gray-600 dark:text-gray-400">
                  To add a missing permission, click Reconnect Facebook and allow it on the Facebook screen.
                </p>
              )}
            </section>

            {/* Recent problems */}
            <section className={`${card} p-6`}>
              <h2 className={sectionTitle}>Recent problems</h2>
              {(data.recentErrors || []).length === 0 ? (
                <p className="mt-3 text-sm text-gray-600 dark:text-gray-400">No failed Facebook calls in the last 7 days.</p>
              ) : (
                <ul className="mt-3 space-y-3">
                  {data.recentErrors.map((e, i) => (
                    <li key={i} className="rounded-xl border border-gray-200 dark:border-white/10 p-3.5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="text-sm font-semibold text-gray-900 dark:text-white">{e.action}</div>
                        <span className="shrink-0 text-xs text-gray-500 dark:text-gray-400">{fmtTime(e.at)}</span>
                      </div>
                      <div className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                        {e.pageName} · Facebook error {e.code}
                      </div>
                      <p className="mt-1.5 text-sm text-gray-800 dark:text-gray-200">{e.message}</p>
                      {e.fix && <p className={`mt-1 text-xs font-semibold ${tone.warn.text}`}>{e.fix}</p>}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
          </>)}
        </div>
      )}
    </div>
  );
}
