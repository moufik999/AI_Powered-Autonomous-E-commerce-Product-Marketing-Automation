
import React from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

/**
 * Compact profile chip (synced Facebook name + avatar) shown at the top of the menu.
 */
function MenuUserChip({ onClick }) {
  const { user, selectedPage } = useAuth();
  const [imgError, setImgError] = React.useState(false);
  if (!user) return null;

  const name = user.name || (user.email ? user.email.split('@')[0] : 'Merchant');
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();

  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full flex items-center gap-3 px-3 py-3 mb-1 rounded-xl text-left bg-black/[0.04] dark:bg-white/[0.06] border border-black/[0.06] dark:border-white/10 hover:bg-black/[0.07] dark:hover:bg-white/10 transition"
    >
      {user.avatar && !imgError ? (
        <img
          src={user.avatar}
          alt=""
          onError={() => setImgError(true)}
          className="w-10 h-10 rounded-full object-cover border border-white/20 shrink-0"
        />
      ) : (
        <div className="w-10 h-10 rounded-full bg-gradient-to-tr from-cyan-500 via-blue-600 to-indigo-600 flex items-center justify-center text-white text-sm font-bold shrink-0">
          {initials || 'M'}
        </div>
      )}
      <div className="min-w-0">
        <div className="text-sm font-bold text-gray-900 dark:text-white truncate">{name}</div>
        <div className="text-[11px] text-gray-600 dark:text-gray-400 truncate">
          {selectedPage ? selectedPage.name : user.facebookId ? 'No Page selected' : user.email}
        </div>
      </div>
    </button>
  );
}

export const DEFAULT_MENU_ITEMS = [
  {
    id: 'dashboard',
    label: 'Dashboard',
    path: '/dashboard',
  },
  {
    id: 'ai-progress',
    label: 'AI Progress',
    path: '/ai-progress',
  },
  {
    id: 'generate',
    label: 'AI Post Generator',
    path: '/generate',
  },
  {
    id: 'photocards',
    label: 'Photocard',
    path: '/photocards',
  },
  {
    id: 'scheduled',
    label: 'Scheduled Posts',
    path: '/scheduled',
  },
  {
    id: 'history',
    label: 'All Posts',
    path: '/history',
  },
  {
    id: 'auto-reply',
    label: 'Auto Reply',
    path: '/auto-reply',
  },
  {
    id: 'connection-health',
    label: 'Connection Health',
    path: '/connection-health',
  },
  {
    id: 'profile',
    label: 'My Profile',
    path: '/profile',
    isProfile: true
  },
  {
    id: 'signout',
    label: 'Sign Out',
    path: '/login',
    isSignout: true
  }
];

export default function HamburgerMenu({
  items = DEFAULT_MENU_ITEMS,
  onSignOut,
  onClose,
  badges = {},
  alerts = {}
}) {
  const navigate = useNavigate();
  const location = useLocation();

  const primaryItems = items.filter((item) => !item.isSignout);
  const signOutItem = items.find((item) => item.isSignout);

  const handleItemClick = (item) => {
    if (item.isSignout) {
      if (onSignOut) {
        onSignOut();
      } else {
        localStorage.clear();
        navigate('/login');
      }
    } else if (item.path) {
      navigate(item.path);
    }
    if (onClose) {
      onClose();
    }
  };

  const renderMenuButton = (item) => {
    const isActive = location.pathname === item.path;
    // Reminder colour: 'bad' = reconnect now (red), 'warn' = reconnect soon (amber)
    const alert = alerts[item.id];

    return (
      <button
        type="button"
        onClick={() => handleItemClick(item)}
        className={[
          /* ── base box ── */
          'w-full text-left px-4 py-3 rounded-xl',
          'border transition-all duration-300 cursor-pointer',
          'font-semibold text-[15px] tracking-[0.01em]',
          /* ── default colours (dark / light) ── */
          'dark:bg-[#222222]/60 dark:border-transparent dark:text-gray-200',
          'bg-black/[0.04] border-black/[0.08] text-gray-800',
          /* ── hover: lift + highlight ── */
          'hover:-translate-y-1 hover:scale-[1.02] hover:shadow-lg',
          'dark:hover:bg-[#2a2a2a] dark:hover:border-[#333]',
          'hover:bg-black/[0.07] hover:border-black/[0.14]',
          /* ── active route: amber glow ── */
          isActive
            ? 'dark:!bg-amber-500/[0.16] dark:!border-amber-400 dark:!text-amber-300 !shadow-[0_0_16px_rgba(251,191,36,0.35)] !border-amber-400/60'
            : '',
          /* ── reminder colour (overrides default and active) ── */
          alert === 'bad'
            ? '!bg-rose-600 !border-rose-600 !text-white dark:!bg-rose-600 dark:!border-rose-500 dark:!text-white !shadow-[0_0_16px_rgba(225,29,72,0.45)]'
            : alert === 'warn'
              ? '!bg-amber-100 !border-amber-400 !text-amber-900 dark:!bg-amber-500/25 dark:!border-amber-400 dark:!text-amber-200'
              : '',
          /* ── sign-out: subtle red tint on hover (dark only) ── */
          item.isSignout
            ? 'dark:hover:!bg-red-500/[0.15] dark:hover:!border-red-500 dark:hover:!text-red-400'
            : '',
        ].join(' ')}
      >
        <span className="flex items-center justify-between gap-2">
          <span>{item.label}</span>
          {badges[item.id] > 0 && (
            <span
              className="min-w-[22px] h-[22px] px-1.5 rounded-full bg-rose-600 text-white text-xs font-bold flex items-center justify-center"
              title={`${badges[item.id]} post${badges[item.id] === 1 ? '' : 's'} to repost`}
            >
              {badges[item.id]}
            </span>
          )}
        </span>
      </button>
    );
  };

  return (
    /* Permanent full-height sidebar panel — same glassmorphism/background as the original nav.zipper */
    <nav
      className="relative w-full h-full md:w-[260px] bg-[#F8F7F4] dark:bg-white/5 flex flex-col justify-between"
      style={{
        borderRadius: '20px',
        backdropFilter: 'blur(16px)',
        WebkitBackdropFilter: 'blur(16px)',
        boxShadow: `
          0 25px 50px -12px rgba(0, 0, 0, 0.9),
          0 0 0 1px rgba(255, 255, 255, 0.10),
          inset 0 2px 6px rgba(0, 0, 0, 0.5)
        `,
        overflow: 'hidden',
        padding: '18px 12px',
        gap: '8px'
      }}
    >
      {/* Inner dashed-gold stitch border (matches nav.zipper::before) */}
      <div
        style={{
          position: 'absolute',
          inset: '10px',
          border: '1.5px dashed rgba(212, 163, 89, 0.45)',
          borderRadius: '14px',
          pointerEvents: 'none',
          zIndex: 2,
          boxShadow: 'inset 0 0 8px rgba(0,0,0,0.5)'
        }}
      />

      {/* Primary Menu Items — grouped at the top of the sidebar */}
      <ul className="flex flex-col gap-2.5 relative z-[3] list-none m-0 p-1 overflow-y-auto">
        <li className="w-full">
          <MenuUserChip onClick={() => { navigate('/profile'); if (onClose) onClose(); }} />
        </li>
        {primaryItems.map((item) => (
          <li key={item.id} className="w-full">
            {renderMenuButton(item)}
          </li>
        ))}
      </ul>

      {/* Sign Out — pinned to the very bottom of the sidebar */}
      {signOutItem && (
        <div className="mt-auto pt-3 relative z-[3] p-1">
          {renderMenuButton(signOutItem)}
        </div>
      )}
    </nav>
  );
}
