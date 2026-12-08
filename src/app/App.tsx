import { useCallback, useEffect, useMemo, useState } from 'react';
import { Sidebar, type NavTab } from '@/components/layout/Sidebar';
import type { EngineId } from '@/engines/types';
import { HistoryView } from '@/features/history/HistoryView';
import { SettingsView } from '@/features/settings/SettingsView';
import { LiveStudioView } from '@/features/studio/LiveStudioView';
import { useTranscription } from '@/hooks/useTranscription';
import {
  ensureGuestSession,
  getTranscription,
  listTranscriptions,
  type SessionStatusDto,
  type TranscriptionDto,
} from '@/lib/api';

export function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('studio');
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof window !== 'undefined') {
      const saved = window.localStorage.getItem('vaaniflow_theme');
      if (saved === 'dark' || saved === 'light') return saved;
    }
    return 'dark';
  });

  const [engine, setEngine] = useState<EngineId>('gemini');
  const [demoCode, setDemoCode] = useState('');
  const [customVocabText, setCustomVocabText] = useState('');
  const [selfHostedWsUrl, setSelfHostedWsUrl] = useState('ws://localhost:8000/asr');

  const [sessionInfo, setSessionInfo] = useState<SessionStatusDto | null>(null);
  const [connected, setConnected] = useState(false);

  const [transcripts, setTranscripts] = useState<TranscriptionDto[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [engineFilter, setEngineFilter] = useState<EngineId | 'all'>('all');
  const [selectedHistoryId, setSelectedHistoryId] = useState<string | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    window.localStorage.setItem('vaaniflow_theme', theme);
  }, [theme]);

  const loadHistory = useCallback(async (q = searchQuery, eng = engineFilter) => {
    setHistoryLoading(true);
    try {
      const res = await listTranscriptions({
        q: q.trim() || undefined,
        engine: eng === 'all' ? undefined : eng,
        limit: 50,
      });
      setTranscripts(res.transcriptions);
    } catch {
      // Handled gracefully by UI state
    } finally {
      setHistoryLoading(false);
    }
  }, [searchQuery, engineFilter]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const session = await ensureGuestSession();
        if (!active) return;
        setSessionInfo(session);
        setConnected(true);
        if (!session.cloudAvailable) {
          setEngine((prev) => (prev === 'gemini' ? 'whisper' : prev));
        }
        await loadHistory('', 'all');
      } catch {
        if (active) setConnected(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [loadHistory]);

  useEffect(() => {
    if (!connected) return;
    const timer = setTimeout(() => {
      void loadHistory(searchQuery, engineFilter);
    }, 200);
    return () => clearTimeout(timer);
  }, [searchQuery, engineFilter, connected, loadHistory]);

  const customVocabulary = useMemo(
    () =>
      customVocabText
        .split(',')
        .map((w) => w.trim())
        .filter(Boolean),
    [customVocabText]
  );

  const upsertLocalTranscript = useCallback((record: TranscriptionDto) => {
    setTranscripts((prev) => {
      const idx = prev.findIndex((item) => item.id === record.id);
      if (idx === -1) {
        return [record, ...prev];
      }
      const next = [...prev];
      next[idx] = record;
      return next;
    });
  }, []);

  const transcription = useTranscription({
    engine,
    demoCode,
    customVocabulary,
    selfHostedWsUrl,
    onSessionPersisted: upsertLocalTranscript,
  });

  const handleRecordUpdated = useCallback(
    (updated: TranscriptionDto) => {
      upsertLocalTranscript(updated);
      if (transcription.activeRecord?.id === updated.id) {
        transcription.setActiveRecord(updated);
      }
    },
    [transcription, upsertLocalTranscript]
  );

  const handleRecordDeleted = useCallback(
    (id: string) => {
      setTranscripts((prev) => prev.filter((item) => item.id !== id));
      if (selectedHistoryId === id) {
        setSelectedHistoryId(null);
      }
      if (transcription.activeRecord?.id === id) {
        void transcription.resetSession();
      }
    },
    [selectedHistoryId, transcription]
  );

  const handleReloadRecord = useCallback(
    async (id: string) => {
      const fresh = await getTranscription(id);
      upsertLocalTranscript(fresh);
      if (transcription.activeRecord?.id === fresh.id) {
        transcription.setActiveRecord(fresh);
      }
    },
    [transcription, upsertLocalTranscript]
  );

  const handleNewSession = useCallback(() => {
    void transcription.resetSession();
    setActiveTab('studio');
  }, [transcription]);

  const handleOpenFromSidebar = useCallback((record: TranscriptionDto) => {
    setSelectedHistoryId(record.id);
    setActiveTab('history');
  }, []);

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900 dark:bg-[#090d16] dark:text-slate-100 lg:flex-row">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onNewSession={handleNewSession}
        recentTranscripts={transcripts}
        selectedTranscriptId={selectedHistoryId}
        onOpenTranscript={handleOpenFromSidebar}
        connected={connected}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
      />

      <main className="flex-1 overflow-y-auto px-4 py-6 sm:px-8 lg:px-10 lg:py-8">
        <div className="mx-auto max-w-5xl">
          {activeTab === 'studio' && (
            <LiveStudioView
              status={transcription.status}
              errorMessage={transcription.errorMessage}
              engine={engine}
              cloudAvailable={sessionInfo?.cloudAvailable ?? false}
              transcript={transcription.transcript}
              activeRecord={transcription.activeRecord}
              durationMs={transcription.durationMs}
              levels={transcription.levels}
              saveState={transcription.saveState}
              engineDetail={transcription.engineDetail}
              modelProgress={transcription.modelProgress}
              metrics={transcription.metrics}
              onStart={() => void transcription.startRecording()}
              onStop={() => void transcription.stopRecording()}
              onSelectEngine={setEngine}
              onRecordUpdated={handleRecordUpdated}
              onRecordDeleted={handleRecordDeleted}
              onReloadRecord={handleReloadRecord}
            />
          )}

          {activeTab === 'history' && (
            <HistoryView
              transcripts={transcripts}
              loading={historyLoading}
              searchQuery={searchQuery}
              engineFilter={engineFilter}
              selectedId={selectedHistoryId}
              onSearchChange={setSearchQuery}
              onEngineFilterChange={setEngineFilter}
              onSelectRecord={(rec) => setSelectedHistoryId(rec?.id ?? null)}
              onRecordUpdated={handleRecordUpdated}
              onRecordDeleted={handleRecordDeleted}
              onReloadRecord={handleReloadRecord}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsView
              engine={engine}
              cloudAvailable={sessionInfo?.cloudAvailable ?? false}
              requiresDemoCode={sessionInfo?.requiresDemoCode ?? false}
              modelName={sessionInfo?.model ?? 'gemini-3.5-transcribe-live'}
              demoCode={demoCode}
              customVocabularyText={customVocabText}
              selfHostedWsUrl={selfHostedWsUrl}
              theme={theme}
              onSelectEngine={setEngine}
              onDemoCodeChange={setDemoCode}
              onCustomVocabularyChange={setCustomVocabText}
              onSelfHostedWsUrlChange={setSelfHostedWsUrl}
              onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            />
          )}
        </div>
      </main>
    </div>
  );
}
export default App;
