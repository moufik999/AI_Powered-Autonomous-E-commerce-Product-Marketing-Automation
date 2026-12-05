/**
 * SellMate AI - Login Page
 * Split layout: sign-in card on the left, short looping product showcase on the right.
 * Preserves Tuck Mascot animations, eye tracking, shake feedback, and login flow.
 * Light/Dark mode uses the same pull-string lightbulb toggle as the dashboard.
 */

import React, { useEffect, useState } from 'react';
import TuckMascot from '../components/TuckMascot';
import LoginShowcase from '../components/LoginShowcase';
import ThemeBulbToggle from '../components/ThemeBulbToggle';
import { useAuth } from '../hooks/useAuth';
import { useOAuthFlow } from '../hooks/useOAuthFlow';
import { useTheme } from '../hooks/useTheme';

const GREETINGS = ['Welcome back! 👋', 'আবার স্বাগতম! 👋', 'Good to see you again 🙌', 'চলুন বিক্রি বাড়াই 🚀'];

/** Types each greeting, pauses, erases it, then moves to the next one. */
function useTypedGreeting(words) {
  const [text, setText] = useState(words[0]);
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;
    let w = 0;
    let c = 0;
    let deleting = false;
    let timer;
    const tick = () => {
      const chars = [...words[w]];
      if (!deleting) {
        c += 1;
        setText(chars.slice(0, c).join(''));
        if (c === chars.length) {
          deleting = true;
          timer = setTimeout(tick, 1800);
          return;
        }
      } else {
        c -= 1;
        setText(chars.slice(0, c).join(''));
        if (c === 0) {
          deleting = false;
          w = (w + 1) % words.length;
        }
      }
      timer = setTimeout(tick, deleting ? 35 : 75);
    };
    tick();
    return () => clearTimeout(timer);
  }, [words]);
  return text;
}

export default function LoginPage({ onLoginSuccess, onNavigateRegister }) {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [mascotState, setMascotState] = useState('default');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const { theme, toggleTheme } = useTheme();
  const greeting = useTypedGreeting(GREETINGS);

  const { socialLoading, startOAuth } = useOAuthFlow({
    onSuccess: onLoginSuccess,
    setError,
    setMascotState
  });

  const handlePasswordFocus = () => {
    setMascotState(showPassword ? 'peeking' : 'hiding');
  };

  const handleTogglePassword = () => {
    const next = !showPassword;
    setShowPassword(next);
    setMascotState(next ? 'peeking' : 'hiding');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!email || !emailRegex.test(email)) {
      setError('Please provide a valid store email address.');
      setMascotState('error');
      return;
    }
    if (!password) {
      setError('Password cannot be empty.');
      setMascotState('error');
      return;
    }

    setLoading(true);
    try {
      const data = await login(email, password);
      setMascotState('success');
      setTimeout(() => {
        if (onLoginSuccess) {
          onLoginSuccess(data?.user?.email || email);
        }
      }, 500);
    } catch (err) {
      setError(err.message || 'Invalid email or password credentials');
      setMascotState('error');
    } finally {
      setLoading(false);
    }
  };

  const inputClass =
    'w-full pl-11 py-3 rounded-xl text-sm outline-none transition border ' +
    'bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400 focus:bg-white focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10 ' +
    'dark:bg-black/40 dark:border-white/10 dark:text-white dark:placeholder-zinc-500 dark:focus:border-cyan-400 dark:focus:ring-cyan-400/15';

  return (
    <div className="min-h-screen grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] font-sans bg-[#F8F7F4] text-slate-900 dark:bg-gradient-to-br dark:from-zinc-900 dark:to-black dark:text-white transition-colors duration-300">
      {/* ── Left: sign-in ─────────────────────────────────────────────── */}
      <section className="login-dots relative flex flex-col px-4 pb-5 md:px-10 md:pt-6">
        <ThemeBulbToggle theme={theme} onToggle={toggleTheme} className="absolute top-0 right-5 md:right-8 z-30" />

        <div className="hidden md:flex items-center gap-2.5 font-extrabold text-lg tracking-tight">
          <span className="w-[34px] h-[34px] rounded-[10px] bg-gradient-to-br from-cyan-500 to-indigo-600 grid place-items-center text-white">S</span>
          SellMate AI
        </div>

        <div className="flex-1 flex items-center justify-center pt-24 md:pt-16">
          <div className="w-full max-w-[410px] relative">
            <TuckMascot mascotState={mascotState} showThumbsUp={false} />

            <div
              className={`rounded-3xl p-6 sm:p-8 border bg-white border-slate-200 shadow-[0_24px_50px_-20px_rgba(15,23,42,0.18)] dark:bg-white/5 dark:backdrop-blur-xl dark:border-white/10 dark:shadow-2xl ${
                mascotState === 'error' ? 'shake-anim' : ''
              }`}
            >
              <h2 className="text-2xl font-extrabold tracking-tight text-center min-h-[34px]" aria-label="Welcome back">
                {greeting}
                <span className="login-caret inline-block w-[3px] h-6 ml-1 align-[-4px] bg-indigo-600 dark:bg-cyan-400" />
              </h2>
              <p className="text-sm text-center text-slate-500 dark:text-zinc-400 mt-1.5 mb-6">
                Sign in to manage your store&apos;s marketing.
              </p>

              {error && (
                <div className="mb-4 p-3 rounded-xl text-xs font-medium border bg-rose-50 border-rose-200 text-rose-700 dark:bg-rose-500/20 dark:border-rose-500/30 dark:text-rose-300">
                  {error}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <label className="block text-[13px] font-semibold mb-1.5 text-slate-700 dark:text-zinc-300">Store email</label>
                  <div className="relative">
                    <svg className="absolute left-3.5 top-1/2 -translate-y-1/2 w-[18px] h-[18px] text-slate-400 dark:text-zinc-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                      <rect x="3" y="5" width="18" height="14" rx="2" />
                      <path d="m3 7 9 6 9-6" />
                    </svg>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      onFocus={() => setMascotState('email')}
                      onBlur={() => setMascotState('default')}
                      placeholder="you@yourstore.com"
                      className={`${inputClass} pr-4`}
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[13px] font-semibold mb-1.5 text-slate-700 dark:text-zinc-300">Password</label>
                  <div className="relative">
                    <svg className="absolute left-3.5 top-1/2 -translate-y-1/2 w-[18px] h-[18px] text-slate-400 dark:text-zinc-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                      <rect x="4" y="11" width="16" height="10" rx="2" />
                      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
                    </svg>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      onFocus={handlePasswordFocus}
                      onBlur={() => !showPassword && setMascotState('default')}
                      placeholder="••••••••••••"
                      className={`${inputClass} pr-14`}
                    />
                    <button
                      type="button"
                      onClick={handleTogglePassword}
                      className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-xs font-semibold text-indigo-600 hover:text-indigo-500 dark:text-cyan-400 dark:hover:text-cyan-300"
                    >
                      {showPassword ? 'Hide' : 'Show'}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading || Boolean(socialLoading)}
                  className="w-full py-3.5 rounded-xl text-sm font-bold text-white transition active:scale-[0.99] disabled:opacity-60 flex items-center justify-center gap-2 bg-slate-900 hover:bg-slate-800 shadow-[0_10px_24px_-12px_rgba(15,23,42,0.6)] dark:bg-gradient-to-r dark:from-cyan-500 dark:to-indigo-600 dark:hover:from-cyan-400 dark:hover:to-indigo-500 dark:shadow-lg"
                >
                  {loading ? 'Authenticating...' : 'Sign in'}
                </button>
              </form>

              <div className="relative my-5 flex items-center">
                <div className="flex-1 border-t border-slate-200 dark:border-white/10" />
                <span className="px-3 text-xs font-semibold text-slate-400 dark:text-zinc-500">or</span>
                <div className="flex-1 border-t border-slate-200 dark:border-white/10" />
              </div>

              <button
                type="button"
                onClick={() => startOAuth('facebook')}
                disabled={loading || Boolean(socialLoading)}
                className="w-full py-3.5 px-4 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white font-bold text-sm shadow-lg shadow-[#1877F2]/25 transition active:scale-[0.99] disabled:opacity-60 cursor-pointer flex items-center justify-center gap-2.5"
              >
                <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
                </svg>
                <span>{socialLoading === 'facebook' ? 'Connecting to Facebook...' : 'Continue with Facebook'}</span>
              </button>

              <p className="text-center text-[13px] text-slate-500 dark:text-zinc-400 mt-5">
                Don&apos;t have an account?{' '}
                <button onClick={onNavigateRegister} className="font-semibold text-indigo-600 hover:underline dark:text-cyan-400">
                  Create an account
                </button>
              </p>
              <p className="text-center text-xs text-slate-500 dark:text-zinc-500 mt-3">🔒 Your login is kept secure</p>
            </div>
          </div>
        </div>

        <p className="text-center text-xs text-slate-400 dark:text-zinc-600 pt-4">© {new Date().getFullYear()} SellMate AI</p>
      </section>

      {/* ── Right: short looping showcase (on top on mobile) ──────────── */}
      <div className="order-first md:order-none min-w-0 md:flex md:flex-col">
        <LoginShowcase />
      </div>
    </div>
  );
}
