import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Clock } from 'lucide-react';

interface ClockTimePickerProps {
  /** 24-hour time string in "HH:MM" format */
  value: string;
  onChange: (nextValue: string) => void;
  showQuickChips?: boolean;
}

const QUICK_TIMES: Array<{ label: string; value: string }> = [
  { label: '09:00 AM', value: '09:00' },
  { label: '12:00 PM', value: '12:00' },
  { label: '03:00 PM', value: '15:00' },
  { label: '06:00 PM', value: '18:00' },
  { label: '09:00 PM', value: '21:00' },
];

function parse24h(raw: string): { hour12: number; minute: number; period: 'AM' | 'PM' } {
  const parts = String(raw || '09:00').split(':');
  let h = parseInt(parts[0], 10);
  let m = parseInt(parts[1], 10);
  if (!Number.isFinite(h) || h < 0 || h > 23) h = 9;
  if (!Number.isFinite(m) || m < 0 || m > 59) m = 0;
  const period: 'AM' | 'PM' = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return { hour12, minute: m, period };
}

function format24h(hour12: number, minute: number, period: 'AM' | 'PM'): string {
  const hClamped = Math.min(12, Math.max(1, hour12));
  const mClamped = ((minute % 60) + 60) % 60;
  let h24 = hClamped % 12;
  if (period === 'PM') h24 += 12;
  return `${String(h24).padStart(2, '0')}:${String(mClamped).padStart(2, '0')}`;
}

export function ClockTimePicker({
  value,
  onChange,
  showQuickChips = false,
}: ClockTimePickerProps) {
  const { hour12, minute, period } = parse24h(value);
  const [minuteDraft, setMinuteDraft] = useState<string>(String(minute).padStart(2, '0'));

  useEffect(() => {
    setMinuteDraft(String(minute).padStart(2, '0'));
  }, [minute]);

  const commit = (nextH12: number, nextMin: number, nextPeriod: 'AM' | 'PM') => {
    onChange(format24h(nextH12, nextMin, nextPeriod));
  };

  const stepHour = (delta: number) => {
    const next = ((hour12 - 1 + delta + 12) % 12) + 1;
    commit(next, minute, period);
  };

  const stepMinute = (delta: number) => {
    const next = (minute + delta + 60) % 60;
    commit(hour12, next, period);
  };

  return (
    <div className="space-y-2">
      <div className="inline-flex items-center gap-1.5 p-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xs">
        <div className="w-7 h-7 rounded-lg bg-indigo-50 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-300 flex items-center justify-center flex-shrink-0">
          <Clock className="w-3.5 h-3.5" />
        </div>

        {/* Hour selector */}
        <div className="flex flex-col items-center">
          <button
            type="button"
            onClick={() => stepHour(1)}
            aria-label="Increase hour"
            className="text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-300 p-0.5 leading-none transition-all duration-150 active:scale-95 cursor-pointer"
          >
            <ChevronUp className="w-3 h-3" />
          </button>
          <select
            aria-label="Hour"
            value={hour12}
            onChange={(e) => commit(parseInt(e.target.value, 10) || 12, minute, period)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowUp') {
                e.preventDefault();
                stepHour(1);
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                stepHour(-1);
              }
            }}
            className="appearance-none bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-600 rounded-md px-1.5 py-0.5 font-mono text-sm font-bold text-slate-900 dark:text-white text-center tabular-nums w-10 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
          >
            {Array.from({ length: 12 }, (_, idx) => idx + 1).map((h) => (
              <option key={h} value={h}>
                {String(h).padStart(2, '0')}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => stepHour(-1)}
            aria-label="Decrease hour"
            className="text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-300 p-0.5 leading-none transition-all duration-150 active:scale-95 cursor-pointer"
          >
            <ChevronDown className="w-3 h-3" />
          </button>
        </div>

        <span className="font-mono text-base font-bold text-slate-400 dark:text-slate-500 select-none pb-0.5">
          :
        </span>

        {/* Minute selector */}
        <div className="flex flex-col items-center">
          <button
            type="button"
            onClick={() => stepMinute(5)}
            aria-label="Increase minutes by 5"
            className="text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-300 p-0.5 leading-none transition-all duration-150 active:scale-95 cursor-pointer"
          >
            <ChevronUp className="w-3 h-3" />
          </button>
          <input
            type="text"
            inputMode="numeric"
            aria-label="Minute"
            maxLength={2}
            value={minuteDraft}
            onChange={(e) => {
              const digits = e.target.value.replace(/\D/g, '').slice(0, 2);
              setMinuteDraft(digits);
              if (digits.length === 2) {
                const num = parseInt(digits, 10);
                if (Number.isFinite(num) && num >= 0 && num <= 59) {
                  commit(hour12, num, period);
                }
              }
            }}
            onBlur={() => {
              const parsed = parseInt(minuteDraft, 10);
              const clamped = Number.isFinite(parsed) ? Math.min(59, Math.max(0, parsed)) : minute;
              setMinuteDraft(String(clamped).padStart(2, '0'));
              commit(hour12, clamped, period);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowUp') {
                e.preventDefault();
                stepMinute(e.shiftKey ? 5 : 1);
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                stepMinute(e.shiftKey ? -5 : -1);
              }
            }}
            className="bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-600 rounded-md px-1.5 py-0.5 font-mono text-sm font-bold text-slate-900 dark:text-white text-center tabular-nums w-10 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
          <button
            type="button"
            onClick={() => stepMinute(-5)}
            aria-label="Decrease minutes by 5"
            className="text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-300 p-0.5 leading-none transition-all duration-150 active:scale-95 cursor-pointer"
          >
            <ChevronDown className="w-3 h-3" />
          </button>
        </div>

        {/* AM / PM Segmented Pill */}
        <div className="flex flex-col gap-0.5 ml-1 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-600">
          {(['AM', 'PM'] as const).map((p) => {
            const active = period === p;
            return (
              <button
                key={p}
                type="button"
                onClick={() => commit(hour12, minute, p)}
                className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold tracking-wide transition-all duration-150 active:scale-95 cursor-pointer ${
                  active
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {p}
              </button>
            );
          })}
        </div>
      </div>

      {showQuickChips && (
        <div className="flex flex-wrap gap-1">
          {QUICK_TIMES.map((qt) => {
            const selected = value === qt.value;
            return (
              <button
                key={qt.value}
                type="button"
                onClick={() => onChange(qt.value)}
                className={`px-2 py-1 rounded-md text-[11px] font-mono font-semibold border transition-colors cursor-pointer ${
                  selected
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-indigo-400'
                }`}
              >
                {qt.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
