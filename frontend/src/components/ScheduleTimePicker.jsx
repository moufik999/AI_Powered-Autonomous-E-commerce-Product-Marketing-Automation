/**
 * Date + clock-face (watch style) time picker for scheduled posts.
 * Value/onChange use the same "YYYY-MM-DDTHH:mm" local-time string as <input type="datetime-local">.
 * Time is chosen in 12-hour form: click an hour (1–12) on the dial, then a minute (0–59), then AM/PM.
 */

import React, { useRef, useState } from 'react';

const pad = (n) => String(n).padStart(2, '0');

export const toLocalInputValue = (date) => {
  const d = new Date(date);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const fmt12 = (h24, m) => `${h24 % 12 === 0 ? 12 : h24 % 12}:${pad(m)} ${h24 < 12 ? 'AM' : 'PM'}`;

const describe = (value) => {
  const when = new Date(value);
  if (Number.isNaN(when.getTime())) return '';
  const mins = Math.round((when.getTime() - Date.now()) / 60000);
  const day = when.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  const time = fmt12(when.getHours(), when.getMinutes());
  if (mins < 0) return `${day}, ${time} (already passed)`;
  const rel = mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)} h ${mins % 60} min`;
  return `${day}, ${time} (in ${rel})`;
};

const SIZE = 220;
const C = SIZE / 2;
const R_LABEL = 84;

const pointAt = (index, total, radius) => {
  const a = (index / total) * 2 * Math.PI - Math.PI / 2;
  return { x: C + radius * Math.cos(a), y: C + radius * Math.sin(a) };
};

function ClockDial({ mode, hour12, minute, onPick, onRelease }) {
  const svgRef = useRef(null);
  const dragging = useRef(false);

  const pick = (e) => {
    const rect = svgRef.current.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * SIZE - C;
    const y = ((e.clientY - rect.top) / rect.height) * SIZE - C;
    let deg = (Math.atan2(y, x) * 180) / Math.PI + 90;
    if (deg < 0) deg += 360;
    if (mode === 'hour') {
      const h = Math.round(deg / 30) % 12;
      onPick(h === 0 ? 12 : h);
    } else {
      onPick(Math.round(deg / 6) % 60);
    }
  };

  const handIndex = mode === 'hour' ? hour12 % 12 : minute;
  const handTotal = mode === 'hour' ? 12 : 60;
  const tip = pointAt(handIndex, handTotal, R_LABEL);

  const labels =
    mode === 'hour'
      ? Array.from({ length: 12 }, (_, i) => ({ i: i + 1, total: 12, text: String(i + 1), active: hour12 === i + 1 }))
      : Array.from({ length: 12 }, (_, i) => ({ i: i * 5, total: 60, text: pad(i * 5), active: minute === i * 5 }));

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${SIZE} ${SIZE}`}
      className="w-56 h-56 select-none touch-none cursor-pointer"
      onPointerDown={(e) => {
        dragging.current = true;
        e.currentTarget.setPointerCapture?.(e.pointerId);
        pick(e);
      }}
      onPointerMove={(e) => dragging.current && pick(e)}
      onPointerUp={(e) => {
        if (!dragging.current) return;
        dragging.current = false;
        pick(e);
        onRelease();
      }}
      role="group"
      aria-label={mode === 'hour' ? 'Pick hour' : 'Pick minute'}
    >
      <circle cx={C} cy={C} r={C - 4} fill="#eef2ff" stroke="#c7d2fe" strokeWidth="2" />
      {mode === 'minute' &&
        Array.from({ length: 60 }, (_, i) => {
          const a = pointAt(i, 60, C - 10);
          const b = pointAt(i, 60, C - (i % 5 === 0 ? 18 : 14));
          return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#a5b4fc" strokeWidth={i % 5 === 0 ? 2 : 1} />;
        })}
      <line x1={C} y1={C} x2={tip.x} y2={tip.y} stroke="#4f46e5" strokeWidth="3" strokeLinecap="round" />
      <circle cx={C} cy={C} r="5" fill="#4f46e5" />
      <circle cx={tip.x} cy={tip.y} r="17" fill="#4f46e5" />
      {mode === 'minute' && minute % 5 !== 0 && (
        <text x={tip.x} y={tip.y} textAnchor="middle" dominantBaseline="central" fontSize="12" fontWeight="700" fill="#fff">
          {pad(minute)}
        </text>
      )}
      {labels.map(({ i, total, text, active }) => {
        const p = pointAt(i, total, R_LABEL);
        return (
          <text
            key={text}
            x={p.x}
            y={p.y}
            textAnchor="middle"
            dominantBaseline="central"
            fontSize="14"
            fontWeight="700"
            fill={active ? '#ffffff' : '#312e81'}
            pointerEvents="none"
          >
            {text}
          </text>
        );
      })}
    </svg>
  );
}

export default function ScheduleTimePicker({ value, onChange, className = '' }) {
  const [datePart = '', timePart = '00:00'] = String(value || '').split('T');
  const [hStr = '0', mStr = '0'] = timePart.split(':');
  const h24 = Number(hStr) || 0;
  const minute = Number(mStr) || 0;
  const isPM = h24 >= 12;
  const hour12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const today = toLocalInputValue(new Date()).split('T')[0];

  const [mode, setMode] = useState('hour');

  const emit = (d, hh24, mm) => onChange(`${d || today}T${pad(hh24)}:${pad(mm)}`);
  const to24 = (h12, pm) => (h12 % 12) + (pm ? 12 : 0);
  const addMinutes = (n) => onChange(toLocalInputValue(new Date(Date.now() + n * 60000)));
  const nudgeMinute = (delta) => emit(datePart, h24, (minute + delta + 60) % 60);

  const tabCls = (active) =>
    `px-2 py-1 rounded-lg text-3xl font-extrabold tabular-nums transition ${
      active ? 'bg-indigo-600 text-white' : 'text-indigo-900 hover:bg-indigo-100'
    }`;
  const ampmCls = (active) =>
    `px-3 py-1.5 rounded-lg text-sm font-bold border transition ${
      active ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-indigo-700 border-indigo-200 hover:bg-indigo-50'
    }`;

  return (
    <div className={`flex flex-col gap-3 ${className}`}>
      <input
        type="date"
        value={datePart}
        min={today}
        onChange={(e) => emit(e.target.value, h24, minute)}
        aria-label="Date"
        className="self-start px-3 py-2 border border-indigo-300 rounded-lg text-sm text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
      />

      <div className="flex flex-col sm:flex-row items-center gap-4 p-3 bg-white border border-indigo-200 rounded-2xl self-start">
        <div className="flex flex-col items-center gap-2">
          <div className="flex items-center gap-1">
            <button type="button" className={tabCls(mode === 'hour')} onClick={() => setMode('hour')} aria-label="Edit hour">
              {pad(hour12)}
            </button>
            <span className="text-3xl font-extrabold text-indigo-900">:</span>
            <button type="button" className={tabCls(mode === 'minute')} onClick={() => setMode('minute')} aria-label="Edit minute">
              {pad(minute)}
            </button>
          </div>
          <div className="flex gap-2">
            <button type="button" className={ampmCls(!isPM)} onClick={() => emit(datePart, to24(hour12, false), minute)}>
              AM
            </button>
            <button type="button" className={ampmCls(isPM)} onClick={() => emit(datePart, to24(hour12, true), minute)}>
              PM
            </button>
          </div>
          <p className="text-[11px] text-gray-500">{mode === 'hour' ? 'Click an hour on the clock' : 'Click or drag to any minute'}</p>
          {mode === 'minute' && (
            <div className="flex gap-1">
              <button type="button" onClick={() => nudgeMinute(-1)} className="px-2 py-0.5 rounded-md border border-indigo-200 text-xs font-bold text-indigo-700 hover:bg-indigo-50" aria-label="Minus one minute">−1</button>
              <button type="button" onClick={() => nudgeMinute(1)} className="px-2 py-0.5 rounded-md border border-indigo-200 text-xs font-bold text-indigo-700 hover:bg-indigo-50" aria-label="Plus one minute">+1</button>
            </div>
          )}
        </div>

        <ClockDial
          mode={mode}
          hour12={hour12}
          minute={minute}
          onPick={(v) => (mode === 'hour' ? emit(datePart, to24(v, isPM), minute) : emit(datePart, h24, v))}
          onRelease={() => mode === 'hour' && setMode('minute')}
        />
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
