/**
 * OmniMarket AI - Scheduled Posts View
 * Lists the user's scheduled Facebook posts with edit (caption + time) and cancel,
 * plus recently published / failed / cancelled ones.
 */

import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { postService } from '../services/postService';
import ScheduleTimePicker from './ScheduleTimePicker';
import { facebookPostUrl } from '../utils/facebookLinks';

const pad = (n) => String(n).padStart(2, '0');
const toLocalInputValue = (date) => {
  const d = new Date(date);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const STATUS_STYLES = {
  scheduled: 'bg-indigo-100 text-indigo-800 border-indigo-200',
  publishing: 'bg-amber-100 text-amber-800 border-amber-200',
  published: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  failed: 'bg-rose-100 text-rose-800 border-rose-200',
  cancelled: 'bg-gray-100 text-gray-600 border-gray-200'
};

function StatusBadge({ status }) {
  return (
    <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full border capitalize ${STATUS_STYLES[status] || STATUS_STYLES.cancelled}`}>
      {status}
    </span>
  );
}

function ScheduledPostCard({ post, onChanged }) {
  const [editing, setEditing] = useState(false);
  const [caption, setCaption] = useState(post.generatedCaption || '');
  const [when, setWhen] = useState(toLocalInputValue(post.scheduledAt));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const canChange = post.status === 'scheduled';

  const save = async () => {
    const date = new Date(when);
    if (Number.isNaN(date.getTime()) || date.getTime() < Date.now() + 2 * 60 * 1000) {
      setError('Pick a time at least 2 minutes from now.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await postService.updateScheduled(post._id, { caption, scheduledAt: date.toISOString() });
      setEditing(false);
      onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    if (!window.confirm('Cancel this scheduled post? It will not be published.')) return;
    setBusy(true);
    setError('');
    try {
      await postService.cancelScheduled(post._id);
      onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="p-4 rounded-2xl bg-white dark:bg-white/5 border border-gray-200 dark:border-white/10 shadow-sm flex flex-col sm:flex-row gap-4">
      {post.photocardUrl ? (
        <img src={post.photocardUrl} alt="" className="w-full sm:w-32 h-32 object-cover rounded-xl border border-gray-200 dark:border-white/10 shrink-0" />
      ) : (
        <div className="w-full sm:w-32 h-32 rounded-xl bg-gray-100 dark:bg-white/10 flex items-center justify-center text-3xl shrink-0">📝</div>
      )}

      <div className="flex-1 min-w-0 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={post.status} />
          <span className="text-xs font-bold text-gray-900 dark:text-white">
            🗓️ {new Date(post.scheduledAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short', hour12: true })}
          </span>
          <span className="text-xs text-gray-600 dark:text-slate-400">→ {post.facebookPageName || 'Facebook Page'}</span>
          {post.status === 'published' && facebookPostUrl(post) && (
            <a
              href={facebookPostUrl(post)}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs font-bold text-blue-600 dark:text-blue-300 hover:underline"
            >
              View on Facebook ↗
            </a>
          )}
          {post.status === 'scheduled' && (
            <span className="text-[10px] text-gray-500 dark:text-slate-400">
              {post.scheduleMode === 'facebook' ? '(scheduled on Facebook)' : '(auto-post by server)'}
            </span>
          )}
        </div>

        <p className="text-sm font-bold text-gray-800 dark:text-slate-100 truncate">{post.productName}</p>

        {editing ? (
          <div className="space-y-2">
            <textarea
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              rows={5}
              className="w-full p-3 border border-gray-300 rounded-xl text-sm text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <ScheduleTimePicker value={when} onChange={setWhen} />
          </div>
        ) : (
          <p className="text-xs text-gray-700 dark:text-slate-300 whitespace-pre-wrap line-clamp-4">{post.generatedCaption}</p>
        )}

        {post.status === 'failed' && post.publishError && (
          <p className="text-[11px] font-semibold text-rose-600">Reason: {post.publishError}</p>
        )}
        {error && <p className="text-[11px] font-semibold text-rose-600">{error}</p>}

        {canChange && (
          <div className="flex flex-wrap gap-2 pt-1">
            {editing ? (
              <>
                <button type="button" onClick={save} disabled={busy} className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold disabled:opacity-60">
                  {busy ? 'Saving...' : 'Save changes'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditing(false);
                    setCaption(post.generatedCaption || '');
                    setWhen(toLocalInputValue(post.scheduledAt));
                    setError('');
                  }}
                  className="px-3 py-1.5 rounded-lg bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold"
                >
                  Discard
                </button>
              </>
            ) : (
              <>
                <button type="button" onClick={() => setEditing(true)} disabled={busy} className="px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-bold">
                  ✏️ Edit
                </button>
                <button type="button" onClick={cancel} disabled={busy} className="px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold disabled:opacity-60">
                  {busy ? 'Cancelling...' : '✕ Cancel post'}
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default function ScheduledPostsView() {
  const navigate = useNavigate();
  const [posts, setPosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = async () => {
    setError('');
    try {
      const res = await postService.getScheduled();
      setPosts(res?.posts || res?.data?.posts || []);
    } catch (err) {
      setError(err.message || 'Could not load scheduled posts.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // Refresh every minute so statuses flip to "published" without a reload
    const timer = setInterval(load, 60000);
    return () => clearInterval(timer);
  }, []);

  const upcoming = posts.filter((p) => p.status === 'scheduled' || p.status === 'publishing');
  const history = posts
    .filter((p) => !upcoming.includes(p))
    .sort((a, b) => new Date(b.scheduledAt) - new Date(a.scheduledAt));

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-gray-200 dark:border-white/[0.08]">
        <div>
          <h1 className="text-2xl font-black text-gray-900 dark:text-white tracking-tight">Scheduled Posts</h1>
          <p className="text-xs text-gray-700 dark:text-slate-400 mt-1">
            Posts waiting to go out to your Facebook Page. Edit the caption or time, or cancel before they publish.
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate('/generate')}
          className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 text-white text-xs font-bold shadow-md"
        >
          🗓️ Schedule a new post
        </button>
      </div>

      {error && <div className="p-3 rounded-xl bg-rose-50 text-rose-700 border border-rose-200 text-xs font-semibold">{error}</div>}

      {loading ? (
        <div className="text-sm text-gray-600 dark:text-slate-400">Loading scheduled posts...</div>
      ) : (
        <>
          <section className="space-y-3">
            <h2 className="text-sm font-bold uppercase tracking-wide text-gray-800 dark:text-slate-200">
              Upcoming ({upcoming.length})
            </h2>
            {upcoming.length === 0 ? (
              <p className="text-sm text-gray-600 dark:text-slate-400">
                Nothing scheduled. In Generate Market Post, choose “Schedule Post” and pick a date and time.
              </p>
            ) : (
              upcoming.map((p) => <ScheduledPostCard key={p._id} post={p} onChanged={load} />)
            )}
          </section>

          {history.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-sm font-bold uppercase tracking-wide text-gray-800 dark:text-slate-200">History</h2>
              {history.map((p) => (
                <ScheduledPostCard key={p._id} post={p} onChanged={load} />
              ))}
            </section>
          )}
        </>
      )}
    </div>
  );
}
