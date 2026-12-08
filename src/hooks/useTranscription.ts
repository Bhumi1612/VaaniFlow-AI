import { useCallback, useEffect, useRef, useState } from 'react';
import { MicrophoneCapture, MicrophoneError } from '@/audio/microphone';
import { GeminiLiveEngine } from '@/engines/gemini-engine';
import { SelfHostedEngine } from '@/engines/self-hosted-engine';
import { LocalWhisperEngine } from '@/engines/whisper-engine';
import type { EngineId, TranscriptEvent, TranscriptionEngine } from '@/engines/types';
import {
  createTranscription,
  updateTranscription,
  type TranscriptionDto,
} from '@/lib/api';
import {
  INITIAL_RECORDING_MACHINE_STATE,
  transitionRecordingState,
  type RecordingStatus,
} from '@/lib/recording-machine';
import {
  appendFinalSegment,
  createEmptyTranscriptState,
  setInterimPreview,
  type TranscriptBufferState,
} from '@/lib/transcript-state';

declare global {
  interface Window {
    __VAANIFLOW_CREATE_ENGINE__?: (engineId: EngineId) => TranscriptionEngine;
  }
}

export const CLOUD_DEMO_LIMIT_MS = 120_000;

export interface LiveMetrics {
  firstInterimMs: number | null;
  finalLatencyMs: number | null;
  rtf: number | null;
  inferenceMs: number | null;
}

export interface UseTranscriptionOptions {
  engine: EngineId;
  demoCode: string;
  customVocabulary: string[];
  selfHostedWsUrl: string;
  onSessionPersisted?: (record: TranscriptionDto) => void;
}

export function useTranscription(options: UseTranscriptionOptions) {
  const [machine, setMachine] = useState(INITIAL_RECORDING_MACHINE_STATE);
  const [transcript, setTranscript] = useState<TranscriptBufferState>(
    createEmptyTranscriptState
  );
  const [activeRecord, setActiveRecord] = useState<TranscriptionDto | null>(null);
  const [durationMs, setDurationMs] = useState(0);
  const [levels, setLevels] = useState<number[]>(() => new Array(28).fill(0.08));
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [engineDetail, setEngineDetail] = useState<string | null>(null);
  const [modelProgress, setModelProgress] = useState<number | null>(null);
  const [metrics, setMetrics] = useState<LiveMetrics>({
    firstInterimMs: null,
    finalLatencyMs: null,
    rtf: null,
    inferenceMs: null,
  });

  const engineRef = useRef<TranscriptionEngine | null>(null);
  const micRef = useRef<MicrophoneCapture | null>(null);
  const unsubRef = useRef<(() => void) | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startedAtRef = useRef<number>(0);
  const durationMsRef = useRef<number>(0);
  const transcriptRef = useRef<TranscriptBufferState>(transcript);
  const recordRef = useRef<TranscriptionDto | null>(null);
  const statusRef = useRef<RecordingStatus>(machine.status);
  const saveChainRef = useRef<Promise<void>>(Promise.resolve());
  const lastSavedTextRef = useRef<string>('');
  const stopInProgressRef = useRef<boolean>(false);

  transcriptRef.current = transcript;
  statusRef.current = machine.status;

  const enqueuePersist = useCallback(
    (patch: {
      original_text?: string;
      status?: 'draft' | 'completed' | 'interrupted';
      duration_ms?: number;
      title?: string;
    }) => {
      saveChainRef.current = saveChainRef.current
        .then(async () => {
          const current = recordRef.current;
          if (!current) return;
          setSaveState('saving');
          try {
            const updated = await updateTranscription(current.id, {
              ...patch,
              expected_version: current.version,
            });
            recordRef.current = updated;
            setActiveRecord(updated);
            if (patch.original_text !== undefined) {
              lastSavedTextRef.current = patch.original_text;
            }
            setSaveState('saved');
            options.onSessionPersisted?.(updated);
          } catch {
            setSaveState('error');
          }
        });
      return saveChainRef.current;
    },
    [options]
  );

  const cleanupHardwareAndEngine = useCallback(async () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (micRef.current) {
      await micRef.current.stop();
      micRef.current = null;
    }
    if (unsubRef.current) {
      unsubRef.current();
      unsubRef.current = null;
    }
    if (engineRef.current) {
      engineRef.current.dispose();
      engineRef.current = null;
    }
    setLevels(new Array(28).fill(0.08));
  }, []);

  const stopRecording = useCallback(async () => {
    if (stopInProgressRef.current) return;
    if (statusRef.current !== 'recording' && statusRef.current !== 'connecting') {
      return;
    }

    stopInProgressRef.current = true;
    setMachine((prev) => transitionRecordingState(prev, { type: 'STOP' }));

    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }

    const finalDuration = Math.max(durationMsRef.current, Date.now() - startedAtRef.current);
    durationMsRef.current = finalDuration;
    setDurationMs(finalDuration);

    try {
      if (micRef.current) {
        const tail = micRef.current.flushRemaining();
        if (tail && tail.length > 0) {
          engineRef.current?.sendAudio(tail);
        }
        await micRef.current.stop();
        micRef.current = null;
      }

      if (engineRef.current) {
        await engineRef.current.stop();
      }
    } finally {
      if (unsubRef.current) {
        unsubRef.current();
        unsubRef.current = null;
      }
      engineRef.current = null;
      setLevels(new Array(28).fill(0.08));

      const finalText = transcriptRef.current.finalizedText;
      await enqueuePersist({
        original_text: finalText,
        duration_ms: finalDuration,
        status: 'completed',
      });

      setMachine((prev) => transitionRecordingState(prev, { type: 'STOPPED' }));
      stopInProgressRef.current = false;
    }
  }, [enqueuePersist]);

  const startRecording = useCallback(
    async (customTitle?: string) => {
      if (statusRef.current === 'recording' || statusRef.current === 'connecting') {
        return;
      }

      stopInProgressRef.current = false;
      setMachine((prev) => transitionRecordingState(prev, { type: 'START' }));
      setTranscript(createEmptyTranscriptState());
      setDurationMs(0);
      durationMsRef.current = 0;
      lastSavedTextRef.current = '';
      setEngineDetail(null);
      setModelProgress(null);
      setMetrics({
        firstInterimMs: null,
        finalLatencyMs: null,
        rtf: null,
        inferenceMs: null,
      });

      const createEngine = (): TranscriptionEngine => {
        if (typeof window !== 'undefined' && window.__VAANIFLOW_CREATE_ENGINE__) {
          return window.__VAANIFLOW_CREATE_ENGINE__(options.engine);
        }
        switch (options.engine) {
          case 'gemini':
            return new GeminiLiveEngine({
              demoCode: options.demoCode || undefined,
              customVocabulary: options.customVocabulary,
            });
          case 'whisper':
            return new LocalWhisperEngine();
          case 'self-hosted':
            return new SelfHostedEngine({ wsUrl: options.selfHostedWsUrl });
        }
      };

      const engine = createEngine();
      engineRef.current = engine;

      const handleEvent = (event: TranscriptEvent) => {
        switch (event.type) {
          case 'status':
            setEngineDetail(event.detail ?? null);
            setModelProgress(typeof event.progress === 'number' ? event.progress : null);
            break;
          case 'partial':
            setTranscript((prev) => setInterimPreview(prev, event.text));
            break;
          case 'final': {
            setTranscript((prev) => {
              const next = appendFinalSegment(prev, event.text, event.timestampMs);
              if (next.finalizedText !== lastSavedTextRef.current) {
                void enqueuePersist({
                  original_text: next.finalizedText,
                  duration_ms: durationMsRef.current,
                });
              }
              return next;
            });
            break;
          }
          case 'metric':
            setMetrics((prev) => ({
              firstInterimMs: event.firstInterimMs ?? prev.firstInterimMs,
              finalLatencyMs: event.finalLatencyMs ?? prev.finalLatencyMs,
              rtf: event.rtf ?? prev.rtf,
              inferenceMs: event.inferenceMs ?? prev.inferenceMs,
            }));
            break;
          case 'error':
            if (!event.recoverable) {
              void cleanupHardwareAndEngine();
              setMachine((prev) =>
                transitionRecordingState(prev, {
                  type: 'CONNECTION_LOST',
                  message: event.message,
                })
              );
              void enqueuePersist({
                original_text: transcriptRef.current.finalizedText,
                duration_ms: durationMsRef.current,
                status: 'interrupted',
              });
            }
            break;
        }
      };

      unsubRef.current = engine.onEvent(handleEvent);

      try {
        // Create initial draft row in D1
        const defaultTitle =
          customTitle?.trim() ||
          `Session · ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
        const draft = await createTranscription({
          title: defaultTitle,
          engine: options.engine,
          status: 'draft',
          original_text: '',
        });
        recordRef.current = draft;
        setActiveRecord(draft);
        options.onSessionPersisted?.(draft);

        await engine.connect();

        const isTestHook =
          typeof window !== 'undefined' && Boolean(window.__VAANIFLOW_CREATE_ENGINE__);

        if (!isTestHook) {
          const mic = new MicrophoneCapture();
          micRef.current = mic;
          await mic.start({
            onPcmFrame: (frame) => {
              engine.sendAudio(frame);
            },
            onLevel: (rms, spectrum) => {
              const bars: number[] = [];
              const step = Math.max(1, Math.floor(spectrum.length / 28));
              for (let i = 0; i < 28; i++) {
                const bin = spectrum[Math.min(spectrum.length - 1, i * step)] ?? 0;
                const normalized = Math.max(rms * 2.2, bin / 255);
                bars.push(Math.min(1, Math.max(0.08, normalized)));
              }
              setLevels(bars);
            },
          });
        }

        startedAtRef.current = Date.now();
        setMachine((prev) => transitionRecordingState(prev, { type: 'CONNECTED' }));

        timerRef.current = setInterval(() => {
          const elapsed = Date.now() - startedAtRef.current;
          durationMsRef.current = elapsed;
          setDurationMs(elapsed);

          if (options.engine === 'gemini' && elapsed >= CLOUD_DEMO_LIMIT_MS) {
            void stopRecording();
          }
        }, 250);
      } catch (err) {
        await cleanupHardwareAndEngine();
        const message =
          err instanceof MicrophoneError
            ? err.message
            : err instanceof Error
              ? err.message
              : 'Unable to start live transcription';
        setMachine((prev) =>
          transitionRecordingState(prev, {
            type: 'FAIL',
            message,
          })
        );
      }
    },
    [cleanupHardwareAndEngine, enqueuePersist, options, stopRecording]
  );

  const resetSession = useCallback(async () => {
    await cleanupHardwareAndEngine();
    setMachine({ status: 'idle', errorMessage: null });
    setTranscript(createEmptyTranscriptState());
    setActiveRecord(null);
    recordRef.current = null;
    setDurationMs(0);
    durationMsRef.current = 0;
    setSaveState('idle');
    setEngineDetail(null);
    setModelProgress(null);
  }, [cleanupHardwareAndEngine]);

  useEffect(() => {
    return () => {
      void cleanupHardwareAndEngine();
    };
  }, [cleanupHardwareAndEngine]);

  return {
    status: machine.status,
    errorMessage: machine.errorMessage,
    transcript,
    activeRecord,
    setActiveRecord: (rec: TranscriptionDto | null) => {
      recordRef.current = rec;
      setActiveRecord(rec);
    },
    durationMs,
    levels,
    saveState,
    engineDetail,
    modelProgress,
    metrics,
    startRecording,
    stopRecording,
    resetSession,
  };
}
