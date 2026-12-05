/**
 * SellMate AI - Login page showcase panel.
 * A short (~8s) looping "video" built in code: a product photo is uploaded,
 * the AI writes a caption, a photocard badge is added, the post goes to
 * Facebook and a customer comment gets an auto-reply.
 * Follows the light/dark theme and honours prefers-reduced-motion.
 */

import React, { useEffect, useState } from 'react';
import pageAvatar from '../assets/sk-moufik-mart-avatar.jpg';

const CAPTION = 'নতুন ঈদ কালেকশন 🌙 Soft cotton kurti, now 30% off. আজই অর্ডার করুন! #EidSale';
const LOOP_MS = 8000;

const STEPS = [
  { icon: '📸', title: 'Upload a photo', sub: 'Just one product picture' },
  { icon: '✍️', title: 'AI writes caption', sub: 'Bangla or English' },
  { icon: '🎨', title: 'Photocard design', sub: 'Offer & price added' },
  { icon: '💬', title: 'Post & auto-reply', sub: 'Customers get answers' },
];

const TICKER = ['✨ AI captions', '🎨 Auto photocards', '📅 Scheduling', '💬 Auto-reply', '📈 Performance reports', '🇧🇩 বাংলা + English'];

// Timeline of one loop, in ms from the start.
const T = { photo: 200, upload: 400, write: 1500, badge: 3500, price: 3900, post: 4500, comment: 5100, reply: 5800, toastOff: 6800 };

function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

export default function LoginShowcase() {
  const [elapsed, setElapsed] = useState(prefersReducedMotion() ? LOOP_MS - 1 : 0);
  const reduced = prefersReducedMotion();

  useEffect(() => {
    if (reduced) return undefined;
    const start = performance.now();
    const id = setInterval(() => setElapsed((performance.now() - start) % LOOP_MS), 40);
    return () => clearInterval(id);
  }, [reduced]);

  const after = (ms) => elapsed >= ms;
  const step = after(T.post) ? 3 : after(T.badge) ? 2 : after(T.write) ? 1 : 0;
  const chars = [...CAPTION];
  const typed = reduced
    ? CAPTION
    : chars.slice(0, Math.max(0, Math.min(chars.length, Math.floor((elapsed - T.write) / 22)))).join('');
  const uploadPct = after(T.write) ? 100 : Math.max(0, Math.min(100, ((elapsed - T.upload) / 1000) * 100));

  return (
    <section className="lsc-panel relative overflow-hidden text-white flex flex-col rounded-[26px] md:rounded-[30px] m-2.5 md:m-3.5 min-h-[440px] md:min-h-0 md:flex-1">
      <div className="lsc-dots absolute inset-0 pointer-events-none" />

      {/* Headline */}
      <div className="relative px-5 pt-5 md:px-12 md:pt-11">
        <div className="md:hidden flex items-center gap-2 font-extrabold text-[15px] mb-3">
          <span className="w-8 h-8 rounded-[10px] bg-gradient-to-br from-cyan-500 to-indigo-600 grid place-items-center">S</span>
          SellMate AI
        </div>
        <h1 className="text-[22px] md:text-[38px] font-extrabold tracking-tight leading-[1.15]">
          Your products, marketed
          <br />
          <span className="lsc-rotate inline-block h-[1.3em] leading-[1.3em] overflow-hidden align-bottom">
            <span>on autopilot.</span>
            <span>in বাংলা &amp; English.</span>
            <span>while you sleep.</span>
            <span>on autopilot.</span>
          </span>
        </h1>
        <p className="hidden md:block mt-2.5 text-[15px] text-white/75">
          Watch how one product photo becomes a Facebook post in seconds.
        </p>
      </div>

      {/* Stage */}
      <div className="relative flex-1 flex items-center justify-center gap-7 py-2">
        <div className="lsc-float hidden lg:block absolute left-[7%] top-[12%] bg-white/10 backdrop-blur border border-white/20 rounded-2xl px-3 py-2 text-xs font-semibold">⚡ Caption in seconds</div>
        <div className="lsc-float lsc-float-delay hidden lg:block absolute right-[6%] bottom-[10%] bg-white/10 backdrop-blur border border-white/20 rounded-2xl px-3 py-2 text-xs font-semibold">💬 Replies 24/7</div>

        {/* Phone */}
        <div className="relative w-[270px] h-[430px] bg-[#0b1020] rounded-[36px] p-2.5 shadow-[0_40px_80px_-20px_rgba(0,0,0,0.6)] ring-2 ring-white/10 scale-[0.62] -my-20 md:scale-100 md:my-0 shrink-0">
          <div className="relative w-full h-full rounded-[28px] overflow-hidden bg-white text-slate-900 dark:bg-zinc-900 dark:text-zinc-100 transition-colors">
            <div className={`absolute left-1/2 top-3.5 z-10 -translate-x-1/2 whitespace-nowrap rounded-full bg-emerald-500 px-3.5 py-2 text-xs font-bold text-white shadow-lg transition-transform duration-500 ${after(T.post) && !after(T.toastOff) ? 'translate-y-0' : '-translate-y-20'}`}>
              ✅ Posted to Facebook
            </div>

            <div className="flex items-center gap-2 px-3.5 py-3 border-b border-slate-100 dark:border-zinc-800 text-xs font-bold">
              <img src={pageAvatar} alt="SK Moufik Mart" className="w-[26px] h-[26px] rounded-full object-cover" />
              <div>
                SK Moufik Mart
                <small className="block font-medium text-[10px] text-slate-400">Just now · 🌐</small>
              </div>
            </div>

            <div className={`relative mx-3 my-2.5 h-[170px] rounded-2xl bg-gradient-to-br from-amber-200 to-orange-300 grid place-items-center text-7xl transition-all duration-500 ${after(T.photo) ? 'opacity-100 scale-100' : 'opacity-0 scale-75'}`}>
              👗
              <div className={`absolute inset-x-3 bottom-3 h-1.5 rounded-full bg-white/60 overflow-hidden transition-opacity ${after(T.write) ? 'opacity-0' : 'opacity-100'}`}>
                <i className="block h-full bg-indigo-600" style={{ width: `${uploadPct}%` }} />
              </div>
              <div className={`absolute left-2.5 top-2.5 rounded-[10px] bg-gradient-to-r from-red-500 to-pink-500 px-2.5 py-1.5 text-[15px] font-bold text-white transition-transform duration-500 ${after(T.badge) ? 'scale-100 -rotate-3' : 'scale-0'}`}>
                ঈদ অফার ৩০%
              </div>
              <div className={`absolute right-2.5 bottom-2.5 rounded-[10px] bg-slate-900 px-2.5 py-1.5 text-xs font-bold text-white transition-transform duration-500 ${after(T.price) ? 'scale-100 rotate-3' : 'scale-0'}`}>
                ৳850 only
              </div>
            </div>

            <div className="px-3.5 text-xs leading-relaxed min-h-[56px]">
              <span className={`inline-flex items-center gap-1 text-[10px] font-bold text-violet-600 bg-violet-100 dark:text-violet-300 dark:bg-violet-500/20 px-2 py-0.5 rounded-full mb-1 transition-opacity ${after(T.write) ? 'opacity-100' : 'opacity-0'}`}>
                ✨ {typed.length < chars.length ? 'AI writing…' : 'AI caption'}
              </span>
              <div>{typed}</div>
            </div>

            <div className="grid gap-1.5 px-3.5 py-1.5">
              <div className={`text-[11px] px-2.5 py-1.5 rounded-xl max-w-[85%] bg-slate-100 dark:bg-zinc-800 transition-all duration-300 ${after(T.comment) ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-2'}`}>
                👤 Price koto? Size ache?
              </div>
              <div className={`justify-self-end text-[11px] px-2.5 py-1.5 rounded-xl max-w-[85%] bg-indigo-600 text-white transition-all duration-300 ${after(T.reply) ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-2'}`}>
                🤖 ৳850! M, L, XL ache. Inbox e order korun 😊
              </div>
            </div>
          </div>
        </div>

        {/* Steps */}
        <div className="hidden xl:grid gap-3">
          {STEPS.map((s, i) => (
            <div
              key={s.title}
              className={`flex items-center gap-3 w-[220px] rounded-2xl border px-4 py-3 text-sm font-semibold transition-all duration-300 ${
                i === step ? 'opacity-100 bg-white/15 border-white/35 translate-x-2 shadow-xl' : 'opacity-50 bg-white/5 border-white/10'
              }`}
            >
              <b className="w-[30px] h-[30px] rounded-[10px] grid place-items-center bg-white/10 text-[15px]">{s.icon}</b>
              <div>
                {s.title}
                <small className="block text-xs font-medium opacity-70">{s.sub}</small>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Ticker */}
      <div className="lsc-ticker relative overflow-hidden py-3.5 border-t border-white/10 bg-black/15">
        <div className="lsc-track flex gap-10 w-max text-sm font-semibold text-white/90">
          {[...TICKER, ...TICKER].map((t, i) => (
            <span key={i} className="whitespace-nowrap">{t}</span>
          ))}
        </div>
      </div>
    </section>
  );
}
