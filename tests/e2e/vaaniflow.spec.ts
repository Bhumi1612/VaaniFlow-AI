import { expect, test } from '@playwright/test';
import type { TranscriptEvent } from '../../src/engines/types';

test.describe('VaaniFlow AI E2E Workspace', () => {
  test('records live Hindi-English transcript, edits, persists across reload, searches, and deletes', async ({
    page,
  }) => {
    // Inject deterministic mock engine before app boots so tests never consume live Gemini quota
    await page.addInitScript(() => {
      window.__VAANIFLOW_CREATE_ENGINE__ = (engineId) => {
        const listeners = new Set<(e: TranscriptEvent) => void>();
        const timers: number[] = [];
        return {
          id: engineId,
          onEvent(cb) {
            listeners.add(cb);
            return () => listeners.delete(cb);
          },
          async connect() {
            for (const cb of listeners) {
              cb({ type: 'status', status: 'ready', detail: 'Mock connected' });
            }
            timers.push(
              window.setTimeout(() => {
                for (const cb of listeners) {
                  cb({ type: 'partial', text: 'Actually कल हमारी', timestampMs: 100 });
                }
              }, 80)
            );
            timers.push(
              window.setTimeout(() => {
                for (const cb of listeners) {
                  cb({
                    type: 'final',
                    text: 'Actually कल हमारी client meeting है।',
                    timestampMs: 220,
                  });
                }
              }, 180)
            );
          },
          sendAudio() {},
          async stop() {
            this.dispose();
          },
          dispose() {
            for (const t of timers) clearTimeout(t);
            for (const cb of listeners) cb({ type: 'status', status: 'closed' });
          },
        };
      };
    });

    await page.goto('/');

    // Wait for guest session connection badge
    await expect(page.getByText('Connected')).toBeVisible();

    // Start live recording
    await page.getByTestId('start-recording-btn').click();
    await expect(page.getByTestId('live-transcript-box')).toContainText(
      'Actually कल हमारी client meeting है।'
    );

    // Stop recording and edit transcript
    await page.getByTestId('stop-recording-btn').click();
    await expect(page.getByTestId('transcript-editor')).toBeVisible();

    await page.getByTestId('editor-title-input').fill('Sprint Sync Notes');
    await page
      .getByTestId('editor-textarea')
      .fill('Actually कल हमारी client meeting है, और presentation ready है।');
    await page.getByTestId('editor-save-btn').click();
    await expect(page.getByTestId('editor-save-btn')).toBeDisabled();

    // Reload page and verify persistence in History
    await page.reload();
    await page.getByTestId('nav-history').click();
    await expect(page.getByTestId('history-list')).toContainText('Sprint Sync Notes');

    // Search history
    await page.getByTestId('history-search-input').fill('Sprint Sync');
    await expect(page.getByTestId('history-list')).toContainText('Sprint Sync Notes');

    // Open in editor and delete
    await page.getByText('Sprint Sync Notes').first().click();
    await page.getByTestId('editor-delete-btn').click();
    await expect(page.getByTestId('history-list')).not.toContainText('Sprint Sync Notes');
  });
});
