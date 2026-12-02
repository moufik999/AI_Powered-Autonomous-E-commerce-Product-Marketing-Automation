/**
 * OmniMarket AI - Auto Reply & Auto Message settings (per connected Facebook Page)
 *  - Comment on a Page post -> public reply under the comment
 *                           -> private message to the commenter in Messenger
 *  - "Get Started" / first Messenger message -> welcome message (once per person)
 *  - Later Messenger messages -> optional inbox auto reply
 * Settings are saved per Page in the database and used by the backend webhook.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { facebookService } from '../services/facebookService';

const CARDS = [
  {
    key: 'commentReply',
    icon: '💬',
    title: 'Comment auto reply (public)',
    description: 'Replies under every new comment on your Page posts. Use {name} for the commenter’s name.',
    statKey: 'commentRepliesSent',
    presets: [
      'ধন্যবাদ আপনার কমেন্টের জন্য! বিস্তারিত জানতে অনুগ্রহ করে আপনার ইনবক্স চেক করুন।',
      'ধন্যবাদ {name}! আপনার ইনবক্সে বিস্তারিত পাঠানো হয়েছে, অনুগ্রহ করে চেক করুন।',
      'Thanks for your comment, {name}! Please check your inbox for details.'
    ]
  },
  {
    key: 'privateReply',
    icon: '📩',
    title: 'Comment to inbox (private message)',
    description: 'Sends a Messenger message to the person who commented. Facebook allows one per comment, within 7 days.',
    statKey: 'privateRepliesSent',
    presets: [
      'আসসালামু আলাইকুম! আমাদের পেজে স্বাগতম। আপনার আগ্রহের জন্য ধন্যবাদ, আমাদের সাথেই থাকবেন। কীভাবে আপনাকে সাহায্য করতে পারি?',
      'আসসালামু আলাইকুম {name}! আপনার কমেন্টের জন্য ধন্যবাদ। কোন প্রোডাক্টটি সম্পর্কে জানতে চান?',
      'Hi {name}! Thanks for your comment. How can we help you today?'
    ]
  },
  {
    key: 'welcomeMessage',
    icon: '👋',
    title: 'Messenger welcome message',
    description: 'Sent when someone taps "Get Started" or messages your Page for the first time (once per person).',
    statKey: 'welcomeMessagesSent',
    presets: [
      'আসসালামু আলাইকুম! আমাদের পেজে আপনাকে স্বাগতম। আমাদের সাথেই থাকবেন, যেকোনো প্রয়োজনে এখানে মেসেজ করুন।',
      'আসসালামু আলাইকুম! স্বাগতম। অর্ডার করতে প্রোডাক্টের নাম ও আপনার ঠিকানা লিখে পাঠান।',
      'Welcome to our Page! Message us anytime and we will reply soon.'
    ]
  },
  {
    key: 'inboxReply',
    icon: '🤖',
    title: 'Inbox auto reply (every later message)',
    description: 'Optional. Replies to every later Messenger message. Leave off if a person answers the inbox.',
    statKey: 'inboxRepliesSent',
    presets: [
      'ধন্যবাদ আপনার মেসেজের জন্য! আমাদের টিম খুব শীঘ্রই আপনার সাথে যোগাযোগ করবে।',
      'Thanks for your message! Our team will reply shortly.'
    ]
  }
];

const EMPTY_FORM = CARDS.reduce((acc, c) => ({ ...acc, [`${c.key}Enabled`]: false, [`${c.key}Text`]: '' }), {});

const formFromRules = (rules = {}) =>
  CARDS.reduce(
    (acc, c) => ({
      ...acc,
      [`${c.key}Enabled`]: Boolean(rules[`${c.key}Enabled`]),
      [`${c.key}Text`]: rules[`${c.key}Text`] || ''
    }),
    {}
  );

const Toggle = ({ checked, onChange, label }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    onClick={() => onChange(!checked)}
    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition ${
      checked ? 'bg-emerald-500' : 'bg-gray-300 dark:bg-white/20'
    }`}
  >
    <span className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${checked ? 'translate-x-5' : 'translate-x-0.5'}`} />
  </button>
);

const formatTime = (value) => (value ? new Date(value).toLocaleString() : 'Never');

export default function AutoReplyRules() {
  const { facebookPages = [], selectedPage } = useAuth();
  const [pageId, setPageId] = useState(selectedPage?.pageId || '');
  const [form, setForm] = useState(EMPTY_FORM);
  const [savedForm, setSavedForm] = useState(EMPTY_FORM);
  const [stats, setStats] = useState({});
  const [pageInfo, setPageInfo] = useState(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [subscribing, setSubscribing] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [simulation, setSimulation] = useState(null);

  // Follow the selected Page until the user picks another one here
  useEffect(() => {
    if (!pageId && selectedPage?.pageId) setPageId(selectedPage.pageId);
    if (pageId && facebookPages.length && !facebookPages.some((p) => p.pageId === pageId)) {
      setPageId(selectedPage?.pageId || facebookPages[0]?.pageId || '');
    }
  }, [selectedPage, facebookPages, pageId]);

  const load = useCallback(async () => {
    if (!pageId) return;
    setLoading(true);
    setFeedback(null);
    setSimulation(null);
    try {
      const res = await facebookService.getAutoReplyRules(pageId);
      const next = formFromRules(res.rules);
      setForm(next);
      setSavedForm(next);
      setStats(res.rules?.stats || {});
      setPageInfo(res.page || null);
    } catch (err) {
      setFeedback({ type: 'error', message: err.message || 'Could not load auto-reply settings.' });
    } finally {
      setLoading(false);
    }
  }, [pageId]);

  useEffect(() => {
    load();
  }, [load]);

  const update = (field, value) => setForm((prev) => ({ ...prev, [field]: value }));
  const dirty = JSON.stringify(form) !== JSON.stringify(savedForm);

  const handleSave = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await facebookService.updateAutoReplyRules(pageId, form);
      const next = formFromRules(res.rules);
      setForm(next);
      setSavedForm(next);
      setStats(res.rules?.stats || stats);
      setFeedback({ type: 'success', message: res.message || 'Saved.' });
    } catch (err) {
      setFeedback({ type: 'error', message: err.message || 'Could not save settings.' });
    } finally {
      setSaving(false);
    }
  };

  const handleSubscribe = async () => {
    setSubscribing(true);
    setFeedback(null);
    try {
      const res = await facebookService.subscribePage(pageId);
      const page = (res.pages || []).find((p) => p.pageId === pageId);
      setPageInfo((prev) => ({ ...(prev || {}), webhookSubscribed: Boolean(page?.webhookSubscribed), webhookError: page?.webhookError || '' }));
      setFeedback({ type: page?.webhookSubscribed ? 'success' : 'error', message: res.message });
    } catch (err) {
      setFeedback({ type: 'error', message: err.message || 'Could not subscribe the Page.' });
    } finally {
      setSubscribing(false);
    }
  };

  const handleSimulate = async (type) => {
    setSimulation(null);
    try {
      const res = await facebookService.testSimulateWebhook(pageId, { type, senderName: 'Rahim' });
      setSimulation(res.simulation);
    } catch (err) {
      setFeedback({ type: 'error', message: err.message || 'Preview failed.' });
    }
  };

  const shell =
    'p-5 sm:p-6 rounded-3xl bg-white shadow-sm border border-gray-200 dark:bg-white/5 dark:backdrop-blur-md dark:border-white/10';

  if (!facebookPages.length) {
    return (
      <div className={shell}>
        <h2 className="text-lg font-bold text-gray-900 dark:text-white">Auto Reply & Auto Message</h2>
        <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
          Connect Facebook and load your Pages above to turn on comment replies and Messenger messages.
        </p>
      </div>
    );
  }

  return (
    <div className={`${shell} space-y-5`}>
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div>
          <h2 className="text-lg sm:text-xl font-black text-gray-900 dark:text-white">Auto Reply & Auto Message</h2>
          <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-400">
            Settings are saved separately for each of your Pages.
          </p>
        </div>
        <select
          value={pageId}
          onChange={(e) => setPageId(e.target.value)}
          className="px-3 py-2 rounded-xl bg-gray-50 border border-gray-200 text-sm text-gray-900 dark:bg-white/10 dark:border-white/10 dark:text-white"
          aria-label="Facebook Page"
        >
          {facebookPages.map((p) => (
            <option key={p.pageId} value={p.pageId} className="text-gray-900">
              {p.name}
            </option>
          ))}
        </select>
      </div>

      {pageInfo && (
        <div
          className={`flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs px-3 py-2 rounded-xl border ${
            pageInfo.webhookSubscribed
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
              : 'bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-300'
          }`}
        >
          <span>
            {pageInfo.webhookSubscribed
              ? `✓ ${pageInfo.name || 'This Page'} is receiving comments and messages.`
              : `⚠ ${pageInfo.name || 'This Page'} is not subscribed to webhooks${pageInfo.webhookError ? `: ${pageInfo.webhookError}` : '.'}`}
          </span>
          <button
            type="button"
            onClick={handleSubscribe}
            disabled={subscribing}
            className="px-3 py-1 rounded-lg bg-white/70 hover:bg-white border border-current/20 font-semibold dark:bg-white/10 dark:hover:bg-white/20 disabled:opacity-50"
          >
            {subscribing ? 'Subscribing…' : pageInfo.webhookSubscribed ? 'Resubscribe' : 'Subscribe now'}
          </button>
        </div>
      )}

      {feedback && (
        <div
          className={`text-xs px-3 py-2 rounded-xl border ${
            feedback.type === 'error'
              ? 'bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-300'
              : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
          }`}
        >
          {feedback.message}
        </div>
      )}

      {loading ? (
        <p className="text-sm text-gray-500">Loading settings…</p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {CARDS.map((card) => {
            const enabledKey = `${card.key}Enabled`;
            const textKey = `${card.key}Text`;
            return (
              <div key={card.key} className="p-4 rounded-2xl bg-gray-50 border border-gray-200 dark:bg-white/5 dark:border-white/10 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-gray-900 dark:text-white">
                      {card.icon} {card.title}
                    </h3>
                    <p className="text-[11px] text-gray-600 dark:text-gray-400">{card.description}</p>
                  </div>
                  <Toggle checked={form[enabledKey]} onChange={(v) => update(enabledKey, v)} label={card.title} />
                </div>
                <textarea
                  value={form[textKey]}
                  onChange={(e) => update(textKey, e.target.value)}
                  rows={3}
                  maxLength={2000}
                  className="w-full p-3 rounded-xl bg-white border border-gray-200 text-sm text-gray-900 dark:bg-black/20 dark:border-white/10 dark:text-white"
                />
                <div className="flex flex-wrap gap-1.5">
                  {card.presets.map((preset, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => update(textKey, preset)}
                      title={preset}
                      className="px-2 py-1 rounded-lg text-[11px] bg-white border border-gray-200 hover:border-gray-400 text-gray-700 dark:bg-white/10 dark:border-white/10 dark:text-gray-200 max-w-full truncate"
                    >
                      Template {i + 1}
                    </button>
                  ))}
                </div>
                <p className="text-[11px] text-gray-500">Sent: {stats[card.statKey] || 0}</p>
              </div>
            );
          })}
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="text-[11px] text-gray-500 dark:text-gray-400">
          Last event: {formatTime(stats.lastEventAt)}
          {stats.lastError && <span className="block text-rose-500">Last error: {stats.lastError}</span>}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => handleSimulate('comment')} disabled={!pageId || dirty} className="px-3 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 border border-gray-200 text-xs font-semibold text-gray-800 dark:bg-white/10 dark:hover:bg-white/20 dark:border-white/10 dark:text-white disabled:opacity-50">
            Preview comment
          </button>
          <button type="button" onClick={() => handleSimulate('welcome')} disabled={!pageId || dirty} className="px-3 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 border border-gray-200 text-xs font-semibold text-gray-800 dark:bg-white/10 dark:hover:bg-white/20 dark:border-white/10 dark:text-white disabled:opacity-50">
            Preview welcome
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={!pageId || saving || !dirty}
            className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold disabled:opacity-50"
          >
            {saving ? 'Saving…' : dirty ? 'Save settings' : 'Saved'}
          </button>
        </div>
      </div>

      {simulation && (
        <div className="p-3 rounded-xl bg-gray-50 border border-gray-200 dark:bg-white/5 dark:border-white/10 text-xs text-gray-800 dark:text-gray-200 space-y-1">
          {simulation.type === 'comment' ? (
            <>
              <div><b>Public reply:</b> {simulation.publicReply ?? 'Off'}</div>
              <div><b>Private message:</b> {simulation.privateReply ?? 'Off'}</div>
            </>
          ) : (
            <div><b>Welcome message:</b> {simulation.welcomeMessage ?? 'Off'}</div>
          )}
        </div>
      )}
    </div>
  );
}
