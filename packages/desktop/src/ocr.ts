import * as path from 'node:path'; import { createRequire } from 'node:module';
export interface OcrEngine { recognize(img: Buffer | string): Promise<{ text: string; confidence: number }>; close(): Promise<void> }
/** Offline OCR: the English language data ships inside the app, so nothing is ever downloaded and no image leaves the computer. */
export function createOcr(): OcrEngine {
  let worker: any = null, starting: Promise<any> | null = null;
  const start = async () => {
    const req = createRequire(path.join(__dirname, 'x.js')), { createWorker } = req('tesseract.js');
    const langPath = path.dirname(req.resolve('@tesseract.js-data/eng/4.0.0/eng.traineddata.gz'));
    return createWorker('eng', 1, { langPath, gzip: true, cacheMethod: 'none', logger: () => {} });
  };
  return {
    async recognize(img) { worker ??= await (starting ??= start()); const r = await worker.recognize(img); return { text: r.data.text as string, confidence: r.data.confidence as number }; },
    async close() { if (worker) { const w = worker; worker = null; starting = null; await w.terminate(); } },
  };
}
