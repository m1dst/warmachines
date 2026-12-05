/// <reference lib="webworker" />
/** Parses ADIF off the main thread so large logs keep the page responsive. */
import { parseAdif, recordToQsoInput } from '@sdarc/radio-kit/adif';

declare const self: DedicatedWorkerGlobalScope;

self.onmessage = (e: MessageEvent<{ buffer: ArrayBuffer }>) => {
  try {
    const r = parseAdif(new Uint8Array(e.data.buffer), {
      progressEvery: 2000,
      onProgress: (p) => self.postMessage({ type: 'progress', records: p.records, bytesRead: p.bytesRead, totalBytes: p.totalBytes }),
    });
    self.postMessage({
      type: 'done',
      records: r.records.map((rec) => recordToQsoInput(rec)),
      errors: r.errors.slice(0, 50),
      errorCount: r.errors.length,
      headerText: r.headerText.slice(0, 200),
      bytes: r.bytes,
    });
  } catch (err) {
    self.postMessage({ type: 'error', message: err instanceof Error ? err.message : 'Could not parse the file' });
  }
};
