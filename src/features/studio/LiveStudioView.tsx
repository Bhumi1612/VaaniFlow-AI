import { AlertCircle, CheckCircle2, Cpu, ShieldCheck, Sparkles, WifiOff } from 'lucide-react';
import { AudioWaveform } from '@/components/AudioWaveform';
import { RecordingControls } from '@/components/RecordingControls';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import type { EngineId } from '@/engines/types';
import type { TranscriptionDto } from '@/lib/api';
import type { RecordingStatus } from '@/lib/recording-machine';
import { formatDurationMs, type TranscriptBufferState } from '@/lib/transcript-state';
import type { LiveMetrics } from '@/hooks/useTranscription';
import { CLOUD_DEMO_LIMIT_MS } from '@/hooks/useTranscription';
import { TranscriptEditor } from '../editor/TranscriptEditor';

interface LiveStudioViewProps {
  status: RecordingStatus;
  errorMessage: string | null;
  engine: EngineId;
  cloudAvailable: boolean;
  transcript: TranscriptBufferState;
  activeRecord: TranscriptionDto | null;
  durationMs: number;
  levels: number[];
  saveState: 'idle' | 'saving' | 'saved' | 'error';
  engineDetail: string | null;
  modelProgress: number | null;
  metrics: LiveMetrics;
  onStart: () => void;
  onStop: () => void;
  onSelectEngine: (engine: EngineId) => void;
  onRecordUpdated: (record: TranscriptionDto) => void;
  onRecordDeleted: (id: string) => void;
  onReloadRecord: (id: string) => Promise<void>;
}

export function LiveStudioView({
  status,
  errorMessage,
  engine,
  cloudAvailable,
  transcript,
  activeRecord,
  durationMs,
  levels,
  saveState,
  engineDetail,
  modelProgress,
  metrics,
  onStart,
  onStop,
  onSelectEngine,
  onRecordUpdated,
  onRecordDeleted,
  onReloadRecord,
}: LiveStudioViewProps) {
  const isRecording = status === 'recording';
  const showEditor =
    activeRecord !== null &&
    (status === 'idle' || status === 'interrupted' || status === 'error');

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
            Live transcription
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Speak naturally. Switch between Hindi and English mid-sentence anytime.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="indigo">
            <Sparkles className="h-3.5 w-3.5" />
            Auto · Hindi + English
          </Badge>
          <Badge tone={engine === 'gemini' ? 'indigo' : 'emerald'}>
            <Cpu className="h-3.5 w-3.5" />
            {engine === 'gemini'
              ? 'Cloud engine · Gemini 3.5'
              : engine === 'whisper'
                ? 'Local engine · Whisper'
                : 'Self-Hosted · WhisperLiveKit'}
          </Badge>
          {metrics.firstInterimMs !== null && (
            <Badge tone="neutral" className="font-mono">
              First interim {metrics.firstInterimMs}ms
            </Badge>
          )}
          {metrics.rtf !== null && (
            <Badge tone={metrics.rtf < 1 ? 'emerald' : 'amber'} className="font-mono">
              RTF {metrics.rtf}x
            </Badge>
          )}
        </div>
      </header>

      {/* Privacy & Data Handling Disclosure */}
      <div className="flex items-start gap-3 rounded-2xl border border-slate-200 bg-slate-50/80 px-4 py-3 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-300">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
        <div>
          {engine === 'gemini' ? (
            <span>
              <strong>Cloud mode notice:</strong> Audio streams directly from your browser to
              Google Gemini Live using a temporary ephemeral token (2-minute demo cap). Under
              Google&apos;s free tier terms, submitted content may be used by Google to improve its
              products. Switch to <strong>Local · Whisper</strong> for 100% on-device audio
              inference; saved transcript text is stored in your Cloudflare D1 session history.
            </span>
          ) : engine === 'whisper' ? (
            <span>
              <strong>Privacy-first local mode:</strong> Audio never leaves your device. Whisper
              runs inside a browser Web Worker via WebGPU/WASM. Only saved transcript text is
              persisted to your Cloudflare D1 session history.
            </span>
          ) : (
            <span>
              <strong>Self-hosted mode:</strong> Audio streams directly to your configured local
              WhisperLiveKit WebSocket endpoint.
            </span>
          )}
        </div>
      </div>

      {/* Main Controls + Waveform */}
      <Card className="p-5 space-y-4">
        <RecordingControls
          status={status}
          engine={engine}
          durationMs={durationMs}
          maxDurationMs={engine === 'gemini' ? CLOUD_DEMO_LIMIT_MS : null}
          cloudAvailable={cloudAvailable}
          onStart={onStart}
          onStop={onStop}
          onSelectEngine={onSelectEngine}
        />

        <AudioWaveform levels={levels} active={isRecording} />

        {(engineDetail || modelProgress !== null) && (
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>{engineDetail}</span>
            {modelProgress !== null && (
              <span className="font-mono font-medium">{modelProgress}%</span>
            )}
          </div>
        )}
      </Card>

      {/* Error / Interruption Banner */}
      {(status === 'error' || status === 'interrupted') && errorMessage && (
        <div
          role="alert"
          data-testid="recording-error-banner"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3.5 text-sm text-rose-900 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-200"
        >
          <div className="flex items-start gap-2.5">
            {status === 'interrupted' ? (
              <WifiOff className="mt-0.5 h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            )}
            <div>
              <div className="font-medium">
                {status === 'interrupted'
                  ? 'Connection interrupted — confirmed transcript preserved'
                  : 'Recording error'}
              </div>
              <p className="mt-0.5 text-xs opacity-90">{errorMessage}</p>
            </div>
          </div>

          {engine === 'gemini' && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => onSelectEngine('whisper')}
            >
              Switch to Local Whisper
            </Button>
          )}
        </div>
      )}

      {/* Live Transcript Canvas */}
      <Card className="p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Live transcript
          </h2>
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            {saveState === 'saving' && <span>Auto-saving...</span>}
            {saveState === 'saved' && (
              <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Saved to D1
              </span>
            )}
            {saveState === 'error' && (
              <span className="text-rose-600 dark:text-rose-400">Autosave failed</span>
            )}
          </div>
        </div>

        <div
          className="min-h-[180px] space-y-3 text-[15px] leading-relaxed"
          data-testid="live-transcript-box"
        >
          {transcript.segments.length === 0 && !transcript.interimText ? (
            <div className="flex flex-col items-center justify-center py-10 text-center text-sm text-slate-400 dark:text-slate-500">
              <p className="max-w-md">
                Press <strong>Start recording</strong> and try saying:
              </p>
              <p className="mt-2 rounded-xl bg-slate-100 px-3.5 py-2 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                &ldquo;Actually कल हमारी client meeting है, so please presentation ready रखना।&rdquo;
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {transcript.segments.map((seg) => (
                <div key={seg.id} className="flex items-baseline gap-3">
                  <span className="shrink-0 font-mono text-xs text-slate-400 dark:text-slate-500">
                    {formatDurationMs(seg.timestampMs)}
                  </span>
                  <p className="text-slate-900 dark:text-slate-100">{seg.text}</p>
                </div>
              ))}

              {transcript.interimText && (
                <div className="flex items-baseline gap-3">
                  <span className="shrink-0 font-mono text-xs text-indigo-400">live</span>
                  <p
                    className="italic text-slate-500 dark:text-slate-400"
                    data-testid="interim-preview"
                  >
                    {transcript.interimText}
                    <span className="ml-1 inline-block h-4 w-0.5 animate-pulse bg-indigo-500 align-middle" />
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      </Card>

      {/* Post-recording Editable Workspace */}
      {showEditor && activeRecord && (
        <div className="space-y-2">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
            Workspace editor
          </div>
          <TranscriptEditor
            record={activeRecord}
            segments={transcript.segments}
            onUpdated={onRecordUpdated}
            onDeleted={onRecordDeleted}
            onReloadRequested={onReloadRecord}
          />
        </div>
      )}
    </div>
  );
}
