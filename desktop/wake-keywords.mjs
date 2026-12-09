/**
 * WakeKeywords — Sherpa-ONNX local keyword spotter wrapper supporting both built-in
 * presets and arbitrary user-defined Chinese/Pinyin/English custom wake words.
 *
 * CALLING SPEC:
 *   WAKE_WORDS: readonly string[] (default presets)
 *   createWakeDetector(directory: string, word?: string) -> {
 *     reset(nextWord?: string): void,
 *     accept(samples: Float32Array): string,
 *     dispose(): void,
 *   }
 *   Side effects: Writes/cleans a temporary keywords file when using custom wake words.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { compileWakeWord, DEFAULT_WAKE_WORDS, loadTokenSet, sanitizeWakeWord } from './wake-phonemes.mjs';

const require = createRequire(import.meta.url);
export const WAKE_WORDS = DEFAULT_WAKE_WORDS;

export function createWakeDetector(directory, initialWord = '') {
  const { KeywordSpotter } = require('sherpa-onnx-node');
  const tokenSet = loadTokenSet(directory);
  const model = (part) => path.join(directory, `${part}-epoch-13-avg-2-chunk-16-left-64${part === 'decoder' ? '' : '.int8'}.onnx`);

  let spotter;
  let stream;
  let activeWord = '';
  let activeLabel = '';
  let tempKeywordsFile = '';

  function cleanupTemp() {
    if (!tempKeywordsFile) return;
    try { fs.unlinkSync(tempKeywordsFile); } catch { /* ignore */ }
    tempKeywordsFile = '';
  }

  function buildSpotter(word) {
    const clean = sanitizeWakeWord(word);
    const isDefaultBundle = !clean || DEFAULT_WAKE_WORDS.includes(clean);
    let keywordsFile = path.join(directory, 'keywords.txt');
    let nextLabel = clean;

    cleanupTemp();
    if (!isDefaultBundle) {
      const compiled = compileWakeWord(clean, tokenSet);
      tempKeywordsFile = path.join(os.tmpdir(), `terpsi-kw-${process.pid}-${crypto.randomUUID()}.txt`);
      fs.writeFileSync(tempKeywordsFile, `${compiled.lines.join('\n')}\n`, 'utf8');
      keywordsFile = tempKeywordsFile;
      nextLabel = compiled.label;
    }

    spotter = new KeywordSpotter({
      featConfig: { sampleRate: 16000, featureDim: 80 },
      modelConfig: {
        tokens: path.join(directory, 'tokens.txt'),
        transducer: { encoder: model('encoder'), decoder: model('decoder'), joiner: model('joiner') },
        provider: 'cpu',
        numThreads: 1,
      },
      keywordsFile,
      keywordsThreshold: 0.35,
      keywordsScore: 1,
      numTrailingBlanks: 1,
      maxActivePaths: 4,
    });
    activeWord = clean;
    activeLabel = nextLabel;
  }

  buildSpotter(initialWord);

  return {
    reset(nextWord) {
      const target = nextWord === undefined ? activeWord : sanitizeWakeWord(nextWord);
      const bothDefault = (!target || DEFAULT_WAKE_WORDS.includes(target))
        && (!activeWord || DEFAULT_WAKE_WORDS.includes(activeWord));
      if (!bothDefault && target !== activeWord) {
        try { stream?.free?.(); } catch { /* ignore */ }
        stream = undefined;
        buildSpotter(target);
      } else if (target) {
        activeWord = target;
        activeLabel = target.replace(/\s+/g, '_');
      }
      try { stream?.free?.(); } catch { /* ignore */ }
      stream = spotter.createStream();
    },
    accept(samples) {
      if (!stream || !spotter) return '';
      stream.acceptWaveform({ samples, sampleRate: 16000 });
      while (spotter.isReady(stream)) {
        spotter.decode(stream);
        const { keyword } = spotter.getResult(stream);
        if (keyword && (!activeLabel || keyword === activeLabel || DEFAULT_WAKE_WORDS.includes(keyword))) {
          spotter.reset(stream);
          return activeWord || keyword;
        }
      }
      return '';
    },
    dispose() {
      try { stream?.free?.(); } catch { /* ignore */ }
      stream = undefined;
      cleanupTemp();
    },
  };
}
