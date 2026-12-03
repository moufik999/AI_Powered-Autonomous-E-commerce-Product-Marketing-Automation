/**
 * 24-hour date + time picker for scheduled posts.
 * Value/onChange use the same "YYYY-MM-DDTHH:mm" local-time string as <input type="datetime-local">,
 * but hours are 00–23 (no AM/PM) and any minute can be picked.
 */

import React from 'react';

const pad = (n) => String(n).padStart(2, '0');
const HOURS = Array.from({ length: 24 }, (_, i) => pad(i));
const MINUTES = Array.from({ length: 60 }, (_, i) => pad(i));

export const toLocalInputValue = (date) => {
  const d = new Date(date);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const describe = (value) => {
  const when = new Date(value);
  if (Number.isNaN(when.getTime())) return '';
  const mins = Math.round((when.getTime() - Date.now()) / 60000);
  const day = when.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  const time = `${pad(when.getHours())}:${pad(when.getMinutes())}`;
  if (mins < 0) return `${day}, ${time} (already passed)`;
  const rel = mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)} h ${mins % 60} min`;
  return `${day}, ${time} (in ${rel})`;
};

export default function ScheduleTimePicker({ value, onChange, className = '' }) {
  const [datePart = '', timePart = '00:00'] = String(value || '').split('T');
  const [hour = '00', minute = '00'] = timePart.split(':');
  const today = toLocalInputValue(new Date()).split('T')[0];

  const set = (d, h, m) => onChange(`${d}T${h}:${m}`);
  const addMinutes = (n) => onChange(toLocalInputValue(new Date(Date.now() + n * 60000)));

  const selectCls =
    'px-2 py-2 border border-indigo-300 rounded-lg text-sm text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500';

  return (
    <div className={`flex flex-col gap-2 ${className}`}>
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="date"
          value={datePart}
          min={today}
          onChange={(e) => set(e.target.value, hour, minute)}
          aria-label="Date"
          className={selectCls}
        />
        <select value={hour} onChange={(e) => set(datePart, e.target.value, minute)} aria-label="Hour (24h)" className={selectCls}>
          {HOURS.map((h) => (
            <option key={h} value={h}>{h}</option>
          ))}
        </select>
        <span className="font-bold text-gray-700">:</span>
        <select value={minute} onChange={(e) => set(datePart, hour, e.target.value)} aria-label="Minute" className={selectCls}>
          {MINUTES.map((m) => (
            <option key={m} value={m}>{m}</option>
          ))}
        </select>
        <span className="text-[11px] text-gray-500">24h</span>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {[
          ['+5 min', 5],
          ['+30 min', 30],
          ['+1 h', 60],
          ['+3 h', 180],
          ['Tomorrow', 24 * 60]
        ].map(([label, n]) => (
          <button
            key={label}
            type="button"
            onClick={() => addMinutes(n)}
            className="px-2 py-1 rounded-md bg-white border border-indigo-200 text-[11px] font-bold text-indigo-700 hover:bg-indigo-100"
          >
            {label}
          </button>
        ))}
        <span className="text-[11px] text-indigo-800 font-semibold ml-1">{describe(value)}</span>
      </div>
    </div>
  );
}
