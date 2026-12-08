import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LiveStudioView } from '@/features/studio/LiveStudioView';
import type { TranscriptionDto } from '@/lib/api';

describe('LiveStudioView UI', () => {
  const sampleRecord: TranscriptionDto = {
    id: 'tr-1',
    session_id: 'sess-1',
    title: 'Product Sync',
    original_text: 'Actually कल हमारी client meeting है।',
    edited_text: null,
    engine: 'gemini',
    duration_ms: 5200,
    status: 'completed',
    version: 1,
    created_at: '2026-12-08T12:00:00Z',
    updated_at: '2026-12-08T12:00:05Z',
  };

  it('renders interim preview separately from finalized text and displays editor after stop', () => {
    render(
      <LiveStudioView
        status="idle"
        errorMessage={null}
        engine="gemini"
        cloudAvailable={true}
        transcript={{
          segments: [
            {
              id: 'seg-1',
              text: 'Actually कल हमारी client meeting है।',
              timestampMs: 2000,
            },
          ],
          finalizedText: 'Actually कल हमारी client meeting है।',
          interimText: 'और उसके बाद...',
        }}
        activeRecord={sampleRecord}
        durationMs={5200}
        levels={[0.1, 0.2, 0.3]}
        saveState="saved"
        engineDetail="Connected to gemini-3.5-transcribe-live"
        modelProgress={null}
        metrics={{ firstInterimMs: 420, finalLatencyMs: 610, rtf: null, inferenceMs: null }}
        onStart={vi.fn()}
        onStop={vi.fn()}
        onSelectEngine={vi.fn()}
        onRecordUpdated={vi.fn()}
        onRecordDeleted={vi.fn()}
        onReloadRecord={vi.fn()}
      />
    );

    expect(screen.getByTestId('live-transcript-box')).toHaveTextContent(
      'Actually कल हमारी client meeting है।'
    );
    expect(screen.getByTestId('interim-preview')).toHaveTextContent('और उसके बाद...');
    expect(screen.getByTestId('transcript-editor')).toBeInTheDocument();
    expect(screen.getByText('First interim 420ms')).toBeInTheDocument();
  });

  it('offers one-click fallback to Local Whisper when cloud session fails', () => {
    const onSelectEngine = vi.fn();
    render(
      <LiveStudioView
        status="error"
        errorMessage="Daily cloud demo quota has been reached."
        engine="gemini"
        cloudAvailable={true}
        transcript={{ segments: [], finalizedText: '', interimText: '' }}
        activeRecord={null}
        durationMs={0}
        levels={[0.08]}
        saveState="idle"
        engineDetail={null}
        modelProgress={null}
        metrics={{ firstInterimMs: null, finalLatencyMs: null, rtf: null, inferenceMs: null }}
        onStart={vi.fn()}
        onStop={vi.fn()}
        onSelectEngine={onSelectEngine}
        onRecordUpdated={vi.fn()}
        onRecordDeleted={vi.fn()}
        onReloadRecord={vi.fn()}
      />
    );

    expect(screen.getByTestId('recording-error-banner')).toHaveTextContent(
      'Daily cloud demo quota has been reached.'
    );
    fireEvent.click(screen.getByRole('button', { name: 'Switch to Local Whisper' }));
    expect(onSelectEngine).toHaveBeenCalledWith('whisper');
  });
});
