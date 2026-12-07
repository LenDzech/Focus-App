import * as fs from 'node:fs'; import * as path from 'node:path'; import { createRequire } from 'node:module';
import * as C from '@focus/core';
import type { OcrEngine } from './ocr';
export interface Extracted { name: string; kind: C.SourceKind; chunks: C.Chunk[]; pages?: number; ocrPages: number; warnings: string[]; truncated: boolean }
export const MAX_BYTES = 50 * 1024 * 1024, MAX_PDF_PAGES = 600, MAX_OCR_PAGES = 60, SCANNED_BELOW_CHARS = 25;
const CODE = new Set('py js mjs cjs ts tsx jsx java c h cpp hpp cc cs go rs rb php sh bash ps1 sql html htm css scss json yaml yml toml xml kt swift lua r m pl scala dart vb asm cfg conf ini'.split(' '));
const IMAGES = new Set('png jpg jpeg bmp gif webp tif tiff'.split(' ')), TEXT = new Set(['txt', 'text', 'log', 'rst', 'csv', 'tsv']), MD = new Set(['md', 'markdown']);
export type Progress = (done: number, total: number, stage: string) => void;
/** Reads a study file into labelled sections. Text and code are read directly; scanned PDFs and images go through offline OCR. */
export async function extractFile(file: string, o: { ocr: OcrEngine; onProgress?: Progress }): Promise<Extracted> {
  const name = path.basename(file), ext = path.extname(file).slice(1).toLowerCase(), st = fs.statSync(file); const warnings: string[] = [];
  if (!st.isFile()) throw new Error('That is not a file.'); if (st.size > MAX_BYTES) throw new Error(`File is larger than ${MAX_BYTES / 1048576} MB.`); if (st.size === 0) throw new Error('The file is empty.');
  const finish = (kind: C.SourceKind, chunks: C.Chunk[], extra: Partial<Extracted> = {}): Extracted => {
    const cap = C.capChunks(chunks.filter(c => c.text.trim())); if (!cap.chunks.length) throw new Error('No readable text was found in this file.');
    if (cap.truncated) warnings.push(`Only the first ${C.MAX_MATERIAL_CHARS / 1000}k characters are used.`); return { name, kind, chunks: cap.chunks, ocrPages: 0, warnings, truncated: cap.truncated, ...extra };
  };
  if (MD.has(ext)) return finish('markdown', C.chunkMarkdown(fs.readFileSync(file, 'utf8')));
  if (CODE.has(ext)) return finish('code', C.chunkCode(fs.readFileSync(file, 'utf8')));
  if (TEXT.has(ext)) return finish('text', C.chunkPlain(fs.readFileSync(file, 'utf8')));
  if (ext === 'docx') {
    const mammoth = createRequire(path.join(__dirname, 'x.js'))('mammoth');
    try { const r = await mammoth.convertToHtml({ path: file }, { convertImage: mammoth.images.imgElement(async () => ({ src: '' })) }); return finish('docx', C.chunkHtml(r.value)); }
    catch (e: any) { if (/No readable|Not a/.test(e.message)) throw e; throw new Error('Could not read this Word file. Save it again as .docx.'); }
  }
  if (ext === 'doc' || ext === 'odt' || ext === 'rtf' || ext === 'pptx') throw new Error(`.${ext} files are not supported. Save it as .docx, PDF or text first.`);
  if (IMAGES.has(ext)) { o.onProgress?.(0, 1, 'Reading text from the image'); const r = await o.ocr.recognize(fs.readFileSync(file)); o.onProgress?.(1, 1, 'Done');
    if (r.confidence < 60) warnings.push('The image text was hard to read. Check the questions carefully.'); return finish('image', C.splitLong('image', r.text), { ocrPages: 1 }); }
  if (ext === 'pdf') return extractPdf(file, name, o, warnings, finish);
  throw new Error(`.${ext || '(none)'} files are not supported. Supported: PDF, DOCX, TXT, Markdown, source code and images.`);
}
async function extractPdf(file: string, name: string, o: { ocr: OcrEngine; onProgress?: Progress }, warnings: string[], finish: (k: C.SourceKind, c: C.Chunk[], e?: Partial<Extracted>) => Extracted): Promise<Extracted> {
  const base = path.join(path.dirname(createRequire(path.join(__dirname, 'x.js')).resolve('pdfjs-dist/package.json')), 'legacy', 'build', 'pdf.mjs');
  const pdfjs = await import(/* @vite-ignore */ base), req = createRequire(path.join(__dirname, 'x.js'));
  let doc: any; try { doc = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(file)), useSystemFonts: true, disableFontFace: true, isEvalSupported: false, verbosity: 0 }).promise; }
  catch (e: any) { throw new Error(e?.name === 'PasswordException' ? 'This PDF is password protected. Remove the password and try again.' : 'Could not read this PDF. It may be damaged.'); }
  const total = Math.min(doc.numPages, MAX_PDF_PAGES); if (doc.numPages > MAX_PDF_PAGES) warnings.push(`Only the first ${MAX_PDF_PAGES} pages are used.`);
  const pages: { page: number; text: string }[] = []; let ocrPages = 0, ocrSkipped = 0, confSum = 0, canvasMod: any = null;
  for (let n = 1; n <= total; n++) {
    o.onProgress?.(n - 1, total, `Reading page ${n} of ${total}`); const page = await doc.getPage(n), tc = await page.getTextContent();
    let text = tc.items.map((i: any) => i.str + (i.hasEOL ? '\n' : ' ')).join('').replace(/[ \t]+/g, ' ').trim();
    if (text.replace(/\s/g, '').length < SCANNED_BELOW_CHARS) {
      if (ocrPages >= MAX_OCR_PAGES) { ocrSkipped++; continue; }
      canvasMod ??= req('@napi-rs/canvas'); const v1 = page.getViewport({ scale: 1 }), vp = page.getViewport({ scale: Math.min(3, Math.max(1, 1800 / v1.width)) });
      const cv = canvasMod.createCanvas(Math.ceil(vp.width), Math.ceil(vp.height)); await page.render({ canvasContext: cv.getContext('2d'), viewport: vp, canvas: cv }).promise;
      o.onProgress?.(n - 1, total, `Reading scanned page ${n} of ${total} (OCR)`); const r = await o.ocr.recognize(cv.toBuffer('image/png')); text = r.text.trim(); ocrPages++; confSum += r.confidence;
    }
    pages.push({ page: n, text });
  }
  await doc.destroy?.(); o.onProgress?.(total, total, 'Done');
  if (ocrSkipped) warnings.push(`${ocrSkipped} scanned page(s) were skipped: OCR is limited to ${MAX_OCR_PAGES} pages per file.`);
  if (ocrPages && confSum / ocrPages < 60) warnings.push('Some scanned pages were hard to read. Check the questions carefully.');
  if (ocrPages) warnings.push(`${ocrPages} page(s) were read with OCR on this computer and may contain mistakes.`);
  return finish('pdf', C.chunkPages(pages), { pages: doc.numPages, ocrPages });
}
