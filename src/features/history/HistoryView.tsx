import { useState } from 'react';
import { Copy, Download, Search, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import type { EngineId } from '@/engines/types';
import { deleteTranscription, type TranscriptionDto } from '@/lib/api';
import { exportTranscriptToTxt, formatDurationMs } from '@/lib/transcript-state';
import { cn } from '@/lib/utils';
import { TranscriptEditor } from '../editor/TranscriptEditor';

interface HistoryViewProps {
  transcripts: TranscriptionDto[];
  loading: boolean;
  searchQuery: string;
  engineFilter: EngineId | 'all';
  selectedId: string | null;
  onSearchChange: (q: string) => void;
  onEngineFilterChange: (engine: EngineId | 'all') => void;
  onSelectRecord: (record: TranscriptionDto | null) => void;
  onRecordUpdated: (record: TranscriptionDto) => void;
  onRecordDeleted: (id: string) => void;
  onReloadRecord: (id: string) => Promise<void>;
}

export function HistoryView({
  transcripts,
  loading,
  searchQuery,
  engineFilter,
  selectedId,
  onSearchChange,
  onEngineFilterChange,
  onSelectRecord,
  onRecordUpdated,
  onRecordDeleted,
  onReloadRecord,
}: HistoryViewProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const selectedRecord = transcripts.find((t) => t.id === selectedId) ?? null;

  async function handleQuickCopy(item: TranscriptionDto) {
    const text = item.edited_text ?? item.original_text;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(item.id);
      setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // Clipboard unavailable
    }
  }

  function handleQuickExport(item: TranscriptionDto) {
    const content = exportTranscriptToTxt({
      title: item.title,
      text: item.edited_text ?? item.original_text,
    });
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${item.title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'transcript'}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function handleQuickDelete(id: string) {
    await deleteTranscription(id);
    onRecordDeleted(id);
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
            Transcription history
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Search, edit, export, or delete your persistent Cloudflare D1 transcripts.
          </p>
        </div>
        <Badge tone="neutral" className="font-mono">
          {transcripts.length} {transcripts.length === 1 ? 'session' : 'sessions'}
        </Badge>
      </header>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <Input
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search transcripts by title or spoken words..."
            className="pl-9"
            data-testid="history-search-input"
          />
        </div>

        <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-800 dark:bg-slate-900">
          {(['all', 'gemini', 'whisper', 'self-hosted'] as const).map((opt) => (
            <button
              key={opt}
              type="button"
              onClick={() => onEngineFilterChange(opt)}
              className={cn(
                'rounded-lg px-2.5 py-1 text-xs font-medium capitalize transition-colors cursor-pointer',
                engineFilter === opt
                  ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              )}
            >
              {opt}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-3 lg:col-span-5" data-testid="history-list">
          {loading ? (
            <Card className="p-6 text-center text-sm text-slate-500">Loading history...</Card>
          ) : transcripts.length === 0 ? (
            <Card className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
              No matching transcriptions found.
            </Card>
          ) : (
            transcripts.map((item) => {
              const displayText = item.edited_text ?? item.original_text;
              const isSelected = item.id === selectedId;
              return (
                <Card
                  key={item.id}
                  data-testid={`history-item-${item.id}`}
                  className={cn(
                    'p-4 transition-colors cursor-pointer',
                    isSelected
                      ? 'border-indigo-500 ring-1 ring-indigo-500/30 dark:border-indigo-400'
                      : 'hover:border-slate-300 dark:hover:border-slate-700'
                  )}
                  onClick={() => onSelectRecord(item)}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                        {item.title}
                      </h3>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                        <span>{new Date(item.created_at).toLocaleString()}</span>
                        <span>·</span>
                        <span className="font-mono">{formatDurationMs(item.duration_ms)}</span>
                      </div>
                    </div>
                    <Badge tone={item.engine === 'gemini' ? 'indigo' : 'emerald'}>
                      {item.engine}
                    </Badge>
                  </div>

                  <p className="mt-2.5 line-clamp-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                    {displayText || '(Empty draft)'}
                  </p>

                  <div
                    className="mt-3 flex items-center justify-end gap-1 border-t border-slate-100 pt-2 dark:border-slate-800"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => void handleQuickCopy(item)}
                      aria-label={`Copy ${item.title}`}
                    >
                      <Copy className="h-3.5 w-3.5" />
                      {copiedId === item.id ? 'Copied' : 'Copy'}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleQuickExport(item)}
                      aria-label={`Export ${item.title}`}
                    >
                      <Download className="h-3.5 w-3.5" />
                      TXT
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => void handleQuickDelete(item.id)}
                      className="text-rose-600 hover:text-rose-700 dark:text-rose-400"
                      aria-label={`Delete ${item.title}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </Card>
              );
            })
          )}
        </div>

        <div className="lg:col-span-7">
          {selectedRecord ? (
            <TranscriptEditor
              record={selectedRecord}
              onUpdated={onRecordUpdated}
              onDeleted={onRecordDeleted}
              onReloadRequested={onReloadRecord}
            />
          ) : (
            <Card className="flex h-64 items-center justify-center p-6 text-center text-sm text-slate-400 dark:text-slate-500">
              Select a transcription from the list to view, edit, compare AI original output, or
              export.
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
