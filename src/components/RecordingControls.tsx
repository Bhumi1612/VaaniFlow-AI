import { Loader2, Mic, Square } from 'lucide-react';
import { Button } from './ui/Button';
import { Badge } from './ui/Badge';
import type { EngineId } from '@/engines/types';
import type { RecordingStatus } from '@/lib/recording-machine';
import { formatDurationMs } from '@/lib/transcript-state';
import { cn } from '@/lib/utils';

interface RecordingControlsProps {
  status: RecordingStatus;
  engine: EngineId;
  durationMs: number;
  maxDurationMs: number | null;
  cloudAvailable: boolean;
  onStart: () => void;
  onStop: () => void;
  onSelectEngine: (engine: EngineId) => void;
}

export function RecordingControls({
  status,
  engine,
  durationMs,
  maxDurationMs,
  cloudAvailable,
  onStart,
  onStop,
  onSelectEngine,
}: RecordingControlsProps) {
  const isRecording = status === 'recording';
  const isBusy = status === 'connecting' || status === 'stopping';
  const isLocked = isRecording || isBusy;

  const remainingMs =
    maxDurationMs !== null ? Math.max(0, maxDurationMs - durationMs) : null;

  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div className="flex items-center gap-4">
        {isRecording ? (
          <Button
            variant="danger"
            size="lg"
            onClick={onStop}
            disabled={isBusy}
            data-testid="stop-recording-btn"
          >
            <Square className="h-4 w-4 fill-current" />
            Stop recording
          </Button>
        ) : (
          <Button
            variant="primary"
            size="lg"
            onClick={onStart}
            disabled={isBusy}
            data-testid="start-recording-btn"
          >
            {isBusy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Mic className="h-4 w-4" />
            )}
            {status === 'connecting'
              ? 'Connecting...'
              : status === 'stopping'
                ? 'Finalizing...'
                : 'Start recording'}
          </Button>
        )}

        <div className="flex flex-col">
          <div className="flex items-center gap-2">
            <span
              className={cn(
                'h-2 w-2 rounded-full',
                isRecording
                  ? 'bg-rose-500 animate-pulse'
                  : status === 'connecting'
                    ? 'bg-amber-500 animate-pulse'
                    : status === 'interrupted'
                      ? 'bg-amber-500'
                      : 'bg-slate-300 dark:bg-slate-600'
              )}
            />
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {status === 'recording'
                ? 'Recording'
                : status === 'connecting'
                  ? 'Connecting'
                  : status === 'stopping'
                    ? 'Stopping'
                    : status === 'interrupted'
                      ? 'Interrupted'
                      : status === 'error'
                        ? 'Error'
                        : 'Ready'}
            </span>
          </div>
          <div className="flex items-baseline gap-2">
            <span
              className="font-mono text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100"
              data-testid="recording-timer"
            >
              {formatDurationMs(durationMs)}
            </span>
            {remainingMs !== null && isRecording && (
              <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                ({formatDurationMs(remainingMs)} left)
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-1 dark:border-slate-800 dark:bg-slate-950">
        <button
          type="button"
          disabled={isLocked}
          onClick={() => onSelectEngine('gemini')}
          className={cn(
            'rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer disabled:opacity-50',
            engine === 'gemini'
              ? 'bg-white text-indigo-700 shadow-xs dark:bg-slate-800 dark:text-indigo-300'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
          )}
        >
          Cloud · Gemini 3.5
          {!cloudAvailable && (
            <Badge tone="amber" className="ml-1.5 px-1.5 py-0 text-[10px]">
              Key needed
            </Badge>
          )}
        </button>
        <button
          type="button"
          disabled={isLocked}
          onClick={() => onSelectEngine('whisper')}
          className={cn(
            'rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer disabled:opacity-50',
            engine === 'whisper'
              ? 'bg-white text-emerald-700 shadow-xs dark:bg-slate-800 dark:text-emerald-300'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
          )}
        >
          Local · Whisper
        </button>
        <button
          type="button"
          disabled={isLocked}
          onClick={() => onSelectEngine('self-hosted')}
          className={cn(
            'rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer disabled:opacity-50',
            engine === 'self-hosted'
              ? 'bg-white text-sky-700 shadow-xs dark:bg-slate-800 dark:text-sky-300'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
          )}
        >
          Self-Hosted
        </button>
      </div>
    </div>
  );
}
