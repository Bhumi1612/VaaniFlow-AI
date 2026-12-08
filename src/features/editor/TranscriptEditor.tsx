import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  FileText,
  RotateCcw,
  Save,
  Trash2,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { ApiError, deleteTranscription, updateTranscription, type TranscriptionDto } from '@/lib/api';
import {
  exportSegmentsToSrt,
  exportTranscriptToTxt,
  formatDurationMs,
  type TranscriptSegment,
} from '@/lib/transcript-state';

interface TranscriptEditorProps {
  record: TranscriptionDto;
  segments?: TranscriptSegment[];
  onUpdated: (record: TranscriptionDto) => void;
  onDeleted: (id: string) => void;
  onReloadRequested?: (id: string) => Promise<void>;
}

export function TranscriptEditor({
  record,
  segments,
  onUpdated,
  onDeleted,
  onReloadRequested,
}: TranscriptEditorProps) {
  const [title, setTitle] = useState(record.title);
  const [text, setText] = useState(record.edited_text ?? record.original_text);
  const [showOriginal, setShowOriginal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [conflictVersion, setConflictVersion] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    setTitle(record.title);
    setText(record.edited_text ?? record.original_text);
    setConflictVersion(null);
    setErrorMsg(null);
  }, [record.id, record.title, record.edited_text, record.original_text, record.version]);

  const isDirty =
    title.trim() !== record.title ||
    text !== (record.edited_text ?? record.original_text);

  const hasEdits =
    record.edited_text !== null && record.edited_text !== record.original_text;

  async function handleSave() {
    setSaving(true);
    setErrorMsg(null);
    setConflictVersion(null);
    try {
      const updated = await updateTranscription(record.id, {
        title: title.trim() || 'Untitled session',
        edited_text: text === record.original_text ? null : text,
        expected_version: record.version,
      });
      onUpdated(updated);
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2000);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'VERSION_CONFLICT') {
        setConflictVersion(err.currentVersion ?? record.version + 1);
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to save changes');
      }
    } finally {
      setSaving(false);
    }
  }

  function handleRestoreOriginal() {
    setText(record.original_text);
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setErrorMsg('Clipboard access is unavailable in this browser context.');
    }
  }

  function handleExportTxt() {
    const content = exportTranscriptToTxt({
      title: title.trim() || record.title,
      text,
      segments,
    });
    downloadTextFile(
      `${slugify(title || record.title)}.txt`,
      content,
      'text/plain;charset=utf-8'
    );
  }

  function handleExportSrt() {
    if (!segments || segments.length === 0) return;
    const content = exportSegmentsToSrt(segments);
    downloadTextFile(
      `${slugify(title || record.title)}.srt`,
      content,
      'application/x-subrip;charset=utf-8'
    );
  }

  async function handleDelete() {
    setDeleting(true);
    setErrorMsg(null);
    try {
      await deleteTranscription(record.id);
      onDeleted(record.id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete transcript');
      setDeleting(false);
    }
  }

  return (
    <Card className="p-5 space-y-4" data-testid="transcript-editor">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex-1 min-w-[220px]">
          <label htmlFor="transcript-title-input" className="sr-only">
            Transcript title
          </label>
          <Input
            id="transcript-title-input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Session title"
            className="font-semibold text-base"
            data-testid="editor-title-input"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="indigo">{record.engine}</Badge>
          <Badge tone={record.status === 'completed' ? 'emerald' : 'amber'}>
            {record.status}
          </Badge>
          <Badge tone="neutral" className="font-mono">
            {formatDurationMs(record.duration_ms)}
          </Badge>
          <Badge tone="neutral" className="font-mono">
            v{record.version}
          </Badge>
        </div>
      </div>

      {conflictVersion !== null && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              Version conflict detected (server is at v{conflictVersion}). Reload the latest saved
              transcript before saving again.
            </span>
          </div>
          {onReloadRequested && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => void onReloadRequested(record.id)}
            >
              Reload latest
            </Button>
          )}
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-2.5 text-xs text-rose-800 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-200">
          {errorMsg}
        </div>
      )}

      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Editable transcript (Hindi + English preserved)
          </span>
          {(hasEdits || text !== record.original_text) && (
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setShowOriginal((v) => !v)}
                className="text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400 cursor-pointer"
              >
                {showOriginal ? 'Hide AI original' : 'Compare AI original'}
              </button>
              <button
                type="button"
                onClick={handleRestoreOriginal}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" />
                Restore original
              </button>
            </div>
          )}
        </div>

        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={6}
          data-testid="editor-textarea"
          placeholder="Transcript text..."
          className="w-full rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 text-sm leading-relaxed text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-950/60 dark:text-slate-100 dark:focus:bg-slate-950"
        />
      </div>

      {showOriginal && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs dark:border-slate-800 dark:bg-slate-950">
          <div className="mb-1 font-semibold text-slate-500 dark:text-slate-400">
            Original AI output
          </div>
          <p className="whitespace-pre-wrap leading-relaxed text-slate-700 dark:text-slate-300">
            {record.original_text || '(empty)'}
          </p>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="primary"
            size="sm"
            onClick={handleSave}
            disabled={saving || !isDirty}
            data-testid="editor-save-btn"
          >
            {savedNotice ? <Check className="h-3.5 w-3.5" /> : <Save className="h-3.5 w-3.5" />}
            {saving ? 'Saving...' : savedNotice ? 'Saved' : 'Save edits'}
          </Button>

          <Button variant="outline" size="sm" onClick={handleCopy} data-testid="editor-copy-btn">
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'Copied' : 'Copy'}
          </Button>

          <Button variant="outline" size="sm" onClick={handleExportTxt} data-testid="editor-export-txt-btn">
            <Download className="h-3.5 w-3.5" />
            Export .txt
          </Button>

          {segments && segments.length > 0 && (
            <Button variant="outline" size="sm" onClick={handleExportSrt}>
              <FileText className="h-3.5 w-3.5" />
              Export .srt
            </Button>
          )}
        </div>

        <Button
          variant="ghost"
          size="sm"
          onClick={handleDelete}
          disabled={deleting}
          className="text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:text-rose-400 dark:hover:bg-rose-500/10"
          data-testid="editor-delete-btn"
        >
          <Trash2 className="h-3.5 w-3.5" />
          {deleting ? 'Deleting...' : 'Delete'}
        </Button>
      </div>
    </Card>
  );
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'vaaniflow-transcript';
}

function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
