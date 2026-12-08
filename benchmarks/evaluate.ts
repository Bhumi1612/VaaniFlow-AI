import fs from 'node:fs';
import path from 'node:path';
import {
  computeCharacterErrorRate,
  computeRealTimeFactor,
  computeWordErrorRate,
} from './metrics.ts';

interface ReferenceSample {
  id: string;
  category: 'english' | 'hindi' | 'mixed' | 'noise' | 'numbers_tech';
  reference: string;
  audioFile: string;
}

interface PredictionEntry {
  id: string;
  engine: 'gemini' | 'whisper' | 'self-hosted';
  hypothesis: string;
  processingMs?: number;
  audioDurationMs?: number;
  firstInterimMs?: number;
  finalLatencyMs?: number;
}

function main() {
  const dir = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
  const referencesPath = path.join(dir, 'references.json');
  const predictionsPath = path.join(dir, 'predictions.json');
  const resultsPath = path.join(dir, 'results.json');

  const references = JSON.parse(fs.readFileSync(referencesPath, 'utf8')) as ReferenceSample[];

  const categoryCounts: Record<string, number> = {};
  for (const ref of references) {
    categoryCounts[ref.category] = (categoryCounts[ref.category] ?? 0) + 1;
  }

  let predictions: PredictionEntry[] = [];
  if (fs.existsSync(predictionsPath)) {
    predictions = JSON.parse(fs.readFileSync(predictionsPath, 'utf8')) as PredictionEntry[];
  }

  const refMap = new Map(references.map((r) => [r.id, r]));
  const engineGroups = new Map<string, PredictionEntry[]>();
  for (const pred of predictions) {
    const list = engineGroups.get(pred.engine) ?? [];
    list.push(pred);
    engineGroups.set(pred.engine, list);
  }

  const engineSummaries: Record<string, unknown> = {};

  for (const [engine, items] of engineGroups.entries()) {
    let totalRefWords = 0;
    let totalWordErrors = 0;
    let totalRefChars = 0;
    let totalCharErrors = 0;
    const rtfs: number[] = [];

    for (const item of items) {
      const ref = refMap.get(item.id);
      if (!ref) continue;
      const wer = computeWordErrorRate(ref.reference, item.hypothesis);
      const cer = computeCharacterErrorRate(ref.reference, item.hypothesis);
      totalRefWords += wer.referenceLength;
      totalWordErrors += wer.substitutions + wer.deletions + wer.insertions;
      totalRefChars += cer.referenceLength;
      totalCharErrors += cer.substitutions + cer.deletions + cer.insertions;
      if (item.processingMs && item.audioDurationMs) {
        rtfs.push(computeRealTimeFactor(item.processingMs, item.audioDurationMs));
      }
    }

    engineSummaries[engine] = {
      evaluatedSamples: items.length,
      overallWerPercent:
        totalRefWords > 0 ? Number(((totalWordErrors / totalRefWords) * 100).toFixed(2)) : null,
      overallCerPercent:
        totalRefChars > 0 ? Number(((totalCharErrors / totalRefChars) * 100).toFixed(2)) : null,
      meanRtf:
        rtfs.length > 0
          ? Number((rtfs.reduce((a, b) => a + b, 0) / rtfs.length).toFixed(3))
          : null,
    };
  }

  const output = {
    generatedAt: new Date().toISOString(),
    datasetCount: references.length,
    categoryCounts,
    predictionsLoaded: predictions.length,
    status:
      predictions.length === 0
        ? 'awaiting_recorded_predictions'
        : 'evaluated',
    engines: engineSummaries,
  };

  fs.writeFileSync(resultsPath, JSON.stringify(output, null, 2) + '\n', 'utf8');
  console.log('VaaniFlow Benchmark Summary');
  console.log(JSON.stringify(output, null, 2));
}

main();
