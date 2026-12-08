import { cn } from '@/lib/utils';

interface AudioWaveformProps {
  levels: number[];
  active: boolean;
  className?: string;
}

export function AudioWaveform({ levels, active, className }: AudioWaveformProps) {
  const bars = levels.length > 0 ? levels : new Array(28).fill(0.08);

  return (
    <div
      aria-label="Live audio waveform"
      role="img"
      className={cn(
        'flex h-14 items-center justify-center gap-1 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 dark:border-slate-800 dark:bg-slate-950/60',
        className
      )}
    >
      {bars.map((level, idx) => {
        const clamped = Math.max(0.08, Math.min(1, active ? level : 0.08));
        const heightPercent = Math.round(clamped * 100);
        return (
          <span
            key={idx}
            style={{ height: `${heightPercent}%` }}
            className={cn(
              'w-1.5 rounded-full transition-all duration-100',
              active
                ? 'bg-gradient-to-t from-indigo-600 to-violet-400 dark:from-indigo-500 dark:to-cyan-400'
                : 'bg-slate-300 dark:bg-slate-700'
            )}
          />
        );
      })}
    </div>
  );
}
