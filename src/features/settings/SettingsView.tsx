import { KeyRound, Server, Shield, Sparkles } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Badge } from '@/components/ui/Badge';
import type { EngineId } from '@/engines/types';

interface SettingsViewProps {
  engine: EngineId;
  cloudAvailable: boolean;
  requiresDemoCode: boolean;
  modelName: string;
  demoCode: string;
  customVocabularyText: string;
  selfHostedWsUrl: string;
  theme: 'light' | 'dark';
  onSelectEngine: (engine: EngineId) => void;
  onDemoCodeChange: (code: string) => void;
  onCustomVocabularyChange: (text: string) => void;
  onSelfHostedWsUrlChange: (url: string) => void;
  onToggleTheme: () => void;
}

export function SettingsView({
  engine,
  cloudAvailable,
  requiresDemoCode,
  modelName,
  demoCode,
  customVocabularyText,
  selfHostedWsUrl,
  theme,
  onSelectEngine,
  onDemoCodeChange,
  onCustomVocabularyChange,
  onSelfHostedWsUrlChange,
  onToggleTheme,
}: SettingsViewProps) {
  return (
    <div className="space-y-6 max-w-3xl">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
          Engine & workspace settings
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Configure speech recognition engines, custom domain vocabulary, and privacy preferences.
        </p>
      </header>

      <Card className="p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 font-semibold text-sm text-slate-900 dark:text-white">
            <Sparkles className="h-4 w-4 text-indigo-500" />
            Active Speech Recognition Engine
          </div>
          <Badge tone={cloudAvailable ? 'emerald' : 'amber'}>
            {cloudAvailable ? `Cloud Ready (${modelName})` : 'Cloud API key not set'}
          </Badge>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <EngineOptionCard
            title="Cloud · Gemini 3.5"
            description="Native WebSocket streaming with Hindi-English code-switching."
            active={engine === 'gemini'}
            onClick={() => onSelectEngine('gemini')}
          />
          <EngineOptionCard
            title="Local · Whisper"
            description="Privacy-first on-device inference via Transformers.js WebGPU/WASM."
            active={engine === 'whisper'}
            onClick={() => onSelectEngine('whisper')}
          />
          <EngineOptionCard
            title="Self-Hosted · WLK"
            description="Connect to your own local WhisperLiveKit Python ASR server."
            active={engine === 'self-hosted'}
            onClick={() => onSelectEngine('self-hosted')}
          />
        </div>
      </Card>

      <Card className="p-5 space-y-4">
        <div className="flex items-center gap-2 font-semibold text-sm text-slate-900 dark:text-white">
          <KeyRound className="h-4 w-4 text-indigo-500" />
          Cloud Demo Protection & Custom Vocabulary
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="demo-code-input"
            className="text-xs font-medium text-slate-600 dark:text-slate-300"
          >
            Demo Access Code {requiresDemoCode ? '(Required by server)' : '(Optional)'}
          </label>
          <Input
            id="demo-code-input"
            type="password"
            value={demoCode}
            onChange={(e) => onDemoCodeChange(e.target.value)}
            placeholder="Enter recruiter demo access code if enabled"
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="custom-vocab-input"
            className="text-xs font-medium text-slate-600 dark:text-slate-300"
          >
            Custom Vocabulary Biasing (comma-separated)
          </label>
          <Input
            id="custom-vocab-input"
            value={customVocabularyText}
            onChange={(e) => onCustomVocabularyChange(e.target.value)}
            placeholder="VaaniFlow, Cloudflare D1, sprint planning, Kubernetes"
          />
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Passed as domain terminology hints in Cloud Gemini Live sessions.
          </p>
        </div>
      </Card>

      <Card className="p-5 space-y-4">
        <div className="flex items-center gap-2 font-semibold text-sm text-slate-900 dark:text-white">
          <Server className="h-4 w-4 text-indigo-500" />
          Self-Hosted WhisperLiveKit Endpoint
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="wlk-url-input"
            className="text-xs font-medium text-slate-600 dark:text-slate-300"
          >
            WebSocket URL
          </label>
          <Input
            id="wlk-url-input"
            value={selfHostedWsUrl}
            onChange={(e) => onSelfHostedWsUrlChange(e.target.value)}
            placeholder="ws://localhost:8000/asr"
          />
        </div>

        <pre className="overflow-x-auto rounded-xl bg-slate-950 p-3 font-mono text-xs text-slate-200">
          {`pip install whisperlivekit faster-whisper\nwlk --model base --backend faster-whisper --backend-policy localagreement --language auto`}
        </pre>
      </Card>

      <Card className="p-5 flex items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <Shield className="mt-0.5 h-4 w-4 text-emerald-500" />
          <div className="text-xs text-slate-600 dark:text-slate-300">
            <div className="font-semibold text-slate-900 dark:text-white">
              Appearance & Security
            </div>
            <p className="mt-0.5">
              Guest sessions use HttpOnly SameSite cookies. Raw microphone audio is never saved to
              Cloudflare D1.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onToggleTheme}
          className="shrink-0 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
        >
          Switch to {theme === 'dark' ? 'Light' : 'Dark'}
        </button>
      </Card>
    </div>
  );
}

function EngineOptionCard({
  title,
  description,
  active,
  onClick,
}: {
  title: string;
  description: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-xl border p-3.5 text-left transition-all cursor-pointer ${
        active
          ? 'border-indigo-500 bg-indigo-50/70 ring-1 ring-indigo-500/30 dark:border-indigo-400 dark:bg-indigo-500/10'
          : 'border-slate-200 hover:border-slate-300 dark:border-slate-800 dark:hover:border-slate-700'
      }`}
    >
      <div className="text-xs font-semibold text-slate-900 dark:text-white">{title}</div>
      <p className="mt-1 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
        {description}
      </p>
    </button>
  );
}
