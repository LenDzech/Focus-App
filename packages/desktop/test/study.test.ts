import { describe, it, expect, afterAll } from 'vitest';
import * as fs from 'node:fs'; import * as os from 'node:os'; import * as path from 'node:path'; import * as http from 'node:http';
import * as C from '@focus/core';
import { createOcr } from '../src/ocr'; import { extractFile } from '../src/extract'; import { callModel, detectLocalModels } from '../src/providers';
import { StudyService, memorySecrets, emptyStudy, type BlobStore } from '../src/study'; import { handleStudyAction } from '../src/studyActions'; import { FileStore } from '../src/store';

const FX = path.join(__dirname, 'fixtures'), ocr = createOcr(); afterAll(() => ocr.close());
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'focus-study-'));
const ex = (f: string) => extractFile(path.join(FX, f), { ocr });

describe('reading study files (real libraries, fully offline)', () => {
  it('Markdown, text and code keep their structure as references', async () => {
    expect((await ex('guide.md')).chunks.map(c => c.label)).toEqual(['§ Switching', '§ Switching > Trunks', '§ Spanning tree']);
    expect(await ex('notes.txt')).toMatchObject({ kind: 'text', chunks: [{ label: 'section 1' }] }); expect(await ex('lab.py')).toMatchObject({ kind: 'code', chunks: [{ label: expect.stringMatching(/^lines 1-/) }] });
  });
  it('Word documents are split by their headings', async () => {
    const r = await ex('routing.docx'); expect(r.kind).toBe('docx'); expect(r.chunks.map(c => c.label)).toEqual(['§ Routing protocols', '§ Routing protocols > OSPF', '§ BGP']); expect(r.chunks[0].text).toContain('hop count');
  });
  it('a text PDF is read page by page with no OCR', async () => {
    const r = await ex('text.pdf'); expect(r).toMatchObject({ kind: 'pdf', pages: 3, ocrPages: 0 }); expect(r.chunks.map(c => c.label)).toEqual(['p.1', 'p.2', 'p.3']); expect(r.chunks[1].text).toContain('254 usable hosts'); expect(r.warnings).toEqual([]);
  }, 90_000);
  it('a scanned PDF and a photo of text are read with OCR on this computer, and flagged as possibly imperfect', async () => {
    const s = await ex('scanned.pdf'); expect(s).toMatchObject({ kind: 'pdf', pages: 2, ocrPages: 2 }); expect(s.chunks.map(c => c.label)).toEqual(['p.1', 'p.2']); expect(s.chunks[0].text.toLowerCase()).toContain('handshake'); expect(s.warnings.join(' ')).toContain('OCR');
    const i = await ex('notes.png'); expect(i).toMatchObject({ kind: 'image', ocrPages: 1 }); expect(i.chunks[0].text.toLowerCase()).toContain('router');
  }, 90_000);
  it('reports progress while reading', async () => { const p: string[] = []; await extractFile(path.join(FX, 'text.pdf'), { ocr, onProgress: (_a, _b, s) => p.push(s) }); expect(p[0]).toContain('Reading page 1 of 3'); expect(p.at(-1)).toBe('Done'); }, 90_000);
  it('gives clear errors for unsupported, empty, oversized, damaged and image-less files', async () => {
    const d = tmp(), w = (n: string, c: string | Buffer) => { const f = path.join(d, n); fs.writeFileSync(f, c); return f; };
    await expect(extractFile(w('a.doc', 'x'), { ocr })).rejects.toThrow(/\.doc files are not supported/); await expect(extractFile(w('a.xyz', 'x'), { ocr })).rejects.toThrow(/not supported/);
    await expect(extractFile(w('empty.txt', ''), { ocr })).rejects.toThrow(/empty/); await expect(extractFile(w('blank.md', '   \n\n'), { ocr })).rejects.toThrow(/No readable text/);
    const big = w('big.txt', 'x'); fs.truncateSync(big, 51 * 1048576); await expect(extractFile(big, { ocr })).rejects.toThrow(/larger than 50 MB/);
    await expect(extractFile(w('bad.pdf', 'this is not a pdf'), { ocr })).rejects.toThrow(/Could not read this PDF/); await expect(extractFile(w('bad.docx', 'nope'), { ocr })).rejects.toThrow(/Could not read this Word file/);
  }, 90_000);
});

describe('AI adapters (real HTTP against local mock servers)', () => {
  const serve = async (h: (req: http.IncomingMessage, body: string) => [number, unknown]) => { const hits: { url: string; headers: http.IncomingHttpHeaders; body: any }[] = [];
    const srv = http.createServer((q, r) => { let b = ''; q.on('data', c => (b += c)); q.on('end', () => { let j: any = null; try { j = JSON.parse(b); } catch {} hits.push({ url: q.url!, headers: q.headers, body: j }); const [st, out] = h(q, b); r.writeHead(st, { 'content-type': 'application/json' }); r.end(typeof out === 'string' ? out : JSON.stringify(out)); }); });
    await new Promise<void>(r => srv.listen(0, '127.0.0.1', r)); return { url: `http://127.0.0.1:${(srv.address() as any).port}`, hits, close: () => srv.close() }; };
  it('OpenAI-style: bearer key, system+user messages, answer parsed', async () => {
    const s = await serve(() => [200, { choices: [{ message: { content: '{"questions":[]}' } }] }]); const cfg: C.ProviderConfig = { kind: 'local', format: 'openai', baseUrl: s.url + '/v1', model: 'llama3' };
    expect(await callModel(cfg, 'sk-test', 'SYS', 'USER')).toBe('{"questions":[]}'); const h = s.hits[0]; expect(h.url).toBe('/v1/chat/completions'); expect(h.headers.authorization).toBe('Bearer sk-test'); expect(h.body).toMatchObject({ model: 'llama3', messages: [{ role: 'system', content: 'SYS' }, { role: 'user', content: 'USER' }] }); s.close();
  });
  it('Anthropic-style: x-api-key and version header, system prompt, text blocks joined', async () => {
    const s = await serve(() => [200, { content: [{ type: 'text', text: '{"a":' }, { type: 'text', text: '1}' }] }]); const cfg: C.ProviderConfig = { kind: 'cloud', format: 'anthropic', baseUrl: s.url, model: 'claude-x' };
    expect(await callModel(cfg, 'key-123', 'SYS', 'USER')).toBe('{"a":1}'); const h = s.hits[0]; expect(h.url).toBe('/v1/messages'); expect(h.headers['x-api-key']).toBe('key-123'); expect(h.headers['anthropic-version']).toBe('2023-06-01'); expect(h.headers.authorization).toBeUndefined(); expect(h.body).toMatchObject({ system: 'SYS', model: 'claude-x', messages: [{ role: 'user', content: 'USER' }] }); s.close();
  });
  it('errors are friendly, never echo the key, and cover timeouts, bad JSON and unreachable servers', async () => {
    const bad = await serve(() => [401, 'invalid key sk-secret-999']), cfg: C.ProviderConfig = { kind: 'cloud', format: 'openai', baseUrl: bad.url, model: 'm' };
    const err = await callModel(cfg, 'sk-secret-999', 's', 'u').catch(e => e.message); expect(err).toContain('401'); expect(err).toContain('check the API key'); expect(err).not.toContain('sk-secret-999'); bad.close();
    const junk = await serve(() => [200, 'not json']); await expect(callModel({ ...cfg, baseUrl: junk.url }, null, 's', 'u')).rejects.toThrow(/not JSON/); junk.close();
    const empty = await serve(() => [200, { choices: [] }]); await expect(callModel({ ...cfg, baseUrl: empty.url }, null, 's', 'u')).rejects.toThrow(/empty answer/); empty.close();
    const slow = http.createServer(() => {}); await new Promise<void>(r => slow.listen(0, '127.0.0.1', r)); await expect(callModel({ ...cfg, baseUrl: `http://127.0.0.1:${(slow.address() as any).port}` }, null, 's', 'u', fetch, 200)).rejects.toThrow(/took too long/); slow.closeAllConnections?.(); slow.close();
    await expect(callModel({ ...cfg, baseUrl: 'http://127.0.0.1:9' }, null, 's', 'u')).rejects.toThrow(/Could not reach/);
  });
  it('finds local models through Ollama\'s list, falls back to /v1/models, and returns nothing when none are running', async () => {
    const a = await serve(q => (q.url === '/api/tags' ? [200, { models: [{ name: 'llama3:8b' }, { name: 'qwen2:7b' }] }] : [404, {}])); expect(await detectLocalModels(a.url + '/v1')).toEqual(['llama3:8b', 'qwen2:7b']); a.close();
    const b = await serve(q => (q.url === '/v1/models' ? [200, { data: [{ id: 'local-1' }] }] : [404, {}])); expect(await detectLocalModels(b.url)).toEqual(['local-1']); b.close(); expect(await detectLocalModels('http://127.0.0.1:9')).toEqual([]);
  });
});

// ---------- the study service, with a mocked model ----------
const t0 = Date.UTC(2026, 10, 25, 12);
function memBlobs(): BlobStore & { map: Map<string, C.Chunk[]> } { const map = new Map<string, C.Chunk[]>(); return { map, read: id => map.get(id)!, write: (id, c) => void map.set(id, c), delete: id => void map.delete(id), clear: () => map.clear() }; }
/** A fake model: reads how many questions were asked and which sections were given, and answers with valid questions. */
function smartFetch(calls: { url: string; init: any; body: any }[], opts: { failOn?: number[]; junk?: boolean; varied?: boolean } = {}) {
  let n = 0;
  return (async (url: string, init: any) => { const body = JSON.parse(init.body), anth = url.includes('/v1/messages'), user: string = anth ? body.messages[0].content : body.messages[1].content, idx = n++; calls.push({ url, init, body });
    if (opts.failOn?.includes(idx)) throw Object.assign(new Error('boom'), { cause: { code: 'ECONNRESET' } });
    const count = Number(/exactly (\d+) questions/.exec(user)![1]), label = /\[\[(.*?)\]\]/.exec(user)?.[1] ?? 'topic';
    const qs = opts.junk ? [{ type: 'essay', prompt: 'Discuss everything about networks in detail.' }] : Array.from({ length: count }, (_, i) => ({ type: i % 2 ? 'short' : 'mc', prompt: `Generated question${opts.varied ? ` v${idx}` : ''} about ${label} item ${i}?`, options: ['one', 'two', 'three'], answer: 1, answers: [`ans${i}`], explanation: 'Because.', ref: label }));
    const text = JSON.stringify({ questions: qs }); return { ok: true, status: 200, text: async () => JSON.stringify(anth ? { content: [{ type: 'text', text }] } : { choices: [{ message: { content: text } }] }) } as any; }) as typeof fetch;
}
const manySections = (tag: string, n = 24) => Array.from({ length: n }, (_, i) => `# Part ${tag}${i}\n\n${Array.from({ length: 60 }, (_, j) => `unique${tag}${i}x${j}`).join(' ')}.`).join('\n\n');
function svc(fetchFn?: typeof fetch) {
  const clock = { t: t0 }, core = new C.GateCore(C.emptyGateData(), { now: () => clock.t, commit() {}, focus: () => false }), dir = tmp(), blobs = memBlobs(), secrets = memorySecrets(), fakeOcr = { recognize: async () => ({ text: '', confidence: 0 }), close: async () => {} };
  const s = new StudyService({ engine: { core }, store: new FileStore(path.join(dir, 'study.json')), blobs, secrets, ocr: fakeOcr, fetchFn, now: () => clock.t });
  const file = (name: string, text: string) => { const f = path.join(dir, name); fs.writeFileSync(f, text); return f; }; return { s, core, blobs, secrets, clock, dir, file };
}
const cloud = { kind: 'cloud' as const, format: 'anthropic' as const, baseUrl: 'https://api.example.com', model: 'claude-x' }, local = { kind: 'local' as const, format: 'openai' as const, baseUrl: 'http://127.0.0.1:11434/v1', model: 'llama3' };

describe('study material list', () => {
  it('adds a file, refuses an exact repeat and a near-copy, and accepts different material', async () => {
    const { s, file } = svc(); const m = await s.addFile(file('a.md', manySections('a'))); expect(m).toMatchObject({ kind: 'markdown', sections: 24, activated: 0 });
    await expect(s.addFile(file('b.md', manySections('a')))).rejects.toThrow(/already in your list/); await expect(s.addTopic('x')).rejects.toThrow(/at least a few letters/);
    await s.addFile(file('c.md', manySections('c'))); expect(s.view().materials).toHaveLength(2);
  });
  it('typed topics are materials too, and de-duplicate', async () => { const { s } = svc(); const t = await s.addTopic('  TCP three-way handshake  '); expect(t).toMatchObject({ kind: 'topic', name: 'Topic: TCP three-way handshake' }); await expect(s.addTopic('tcp three-way handshake')).rejects.toThrow(/already/); });
});

describe('nothing is sent without permission', () => {
  it('no provider chosen: refuses and sends nothing', async () => { const calls: any[] = [], { s, file } = svc(smartFetch(calls)); const m = await s.addFile(file('a.md', manySections('a'))); await expect(s.generate(m.id, { count: 10 })).rejects.toThrow(/No AI provider/); expect(calls).toHaveLength(0); });
  it('cloud: refused without consent (nothing sent, nothing logged); with consent it is sent once per request and logged', async () => {
    const calls: any[] = [], { s, file } = svc(smartFetch(calls)); s.setProvider(cloud, 'KEY-ABC'); const m = await s.addFile(file('a.md', manySections('a')));
    await expect(s.generate(m.id, { count: 10 })).rejects.toThrow(/Consent is required before this is sent to api.example.com/); await expect(s.generate(m.id, { count: 10, consent: false })).rejects.toThrow(/Consent/); expect(calls).toHaveLength(0); expect(s.view().consentLog).toHaveLength(0);
    const d = await s.generate(m.id, { count: 10, consent: true }); expect(calls.length).toBeGreaterThan(0); expect(calls[0].url).toBe('https://api.example.com/v1/messages'); expect(calls[0].init.headers['x-api-key']).toBe('KEY-ABC');
    const log = s.view().consentLog; expect(log).toHaveLength(1); expect(log[0]).toMatchObject({ materialName: 'a.md', host: 'api.example.com', provider: 'cloud', model: 'claude-x' }); expect(log[0].bytes).toBeGreaterThan(1000); expect(d.provider).toMatchObject({ kind: 'cloud', host: 'api.example.com' });
    await expect(s.generate(m.id, { count: 10 })).rejects.toThrow(/Consent/); // consent does not carry over to the next request
  });
  it('the API key is never stored in state, drafts, the log or what the view returns', async () => {
    const calls: any[] = [], { s, file, dir } = svc(smartFetch(calls)); s.setProvider(cloud, 'SECRET-KEY-777'); const m = await s.addFile(file('a.md', manySections('a'))); await s.generate(m.id, { count: 10, consent: true });
    const all = JSON.stringify(s.s) + JSON.stringify(s.view()) + fs.readFileSync(path.join(dir, 'study.json'), 'utf8'); expect(all).not.toContain('SECRET-KEY-777'); expect(s.view().ai).toMatchObject({ hasKey: true });
  });
  it('a "local" provider that is not on this computer is treated as cloud and needs consent', async () => {
    const calls: any[] = [], { s, file } = svc(smartFetch(calls)); s.setProvider({ ...local, baseUrl: 'http://192.168.1.50:11434/v1' }); const m = await s.addFile(file('a.md', manySections('a'))); await expect(s.generate(m.id, { count: 10 })).rejects.toThrow(/Consent/); expect(calls).toHaveLength(0);
  });
  it('a model on this computer needs no consent, is logged as local, and the typed topic path sends only the topic', async () => {
    const calls: any[] = [], { s, file } = svc(smartFetch(calls)); s.setProvider(local); const m = await s.addFile(file('a.md', manySections('a'))); await s.generate(m.id, { count: 10 }); expect(s.view().consentLog[0]).toMatchObject({ provider: 'local', host: '127.0.0.1:11434' });
    calls.length = 0; const t = await s.addTopic('OSPF areas'); await s.generate(t.id, { count: 5 }); expect(calls).toHaveLength(1); expect(calls[0].body.messages[1].content).toContain('Topic: OSPF areas'); expect(calls[0].body.messages[0].content).toContain('do not browse'); expect(calls[0].url).toBe('http://127.0.0.1:11434/v1/chat/completions');
  });
  it('provider settings are validated: cloud must use https, a model is required, the key can be removed', () => {
    const { s, secrets } = svc(); expect(() => s.setProvider({ ...cloud, baseUrl: 'http://api.example.com' })).toThrow(/https/); expect(() => s.setProvider({ ...local, baseUrl: 'http://192.168.1.50:11434/v1' })).not.toThrow(); expect(() => s.setProvider({ ...cloud, model: ' ' })).toThrow(/model/); expect(() => s.setProvider({ ...cloud, baseUrl: 'ftp://x' })).toThrow(/http/); expect(() => s.setProvider({ ...cloud, baseUrl: 'nope' })).toThrow(/address/);
    s.setProvider(cloud, 'k'); expect(secrets.get()).toBe('k'); s.setProvider({ kind: 'none' }, null); expect(secrets.get()).toBeNull(); expect(s.view().ai.kind).toBe('none');
  });
});

describe('drafts: preview, edit, remove, then activate', () => {
  it('generated questions carry file/section references, bad ones are reported, and nothing enters the quiz bank until activation', async () => {
    const calls: any[] = [], { s, core, file } = svc(smartFetch(calls)); s.setProvider(local); const m = await s.addFile(file('notes.md', manySections('a')));
    const d = await s.generate(m.id, { count: 20 }); expect(d.questions).toHaveLength(20); expect(d.questions.every(q => /^notes\.md, § Part a\d+/.test(q.source!))).toBe(true); expect(core.d.bank).toHaveLength(0); expect(core.d.materials.lastFreshAt).toBeNull();
    s.updateDraftQuestion(d.id, 0, { type: 'short', prompt: 'Edited question about the draft here', answers: ['x'] }); s.removeDraftQuestion(d.id, 1); expect(s.view().drafts[0].questions).toHaveLength(19); expect(() => s.updateDraftQuestion(d.id, 0, { type: 'mc', prompt: 'x' })).toThrow();
    const r = s.activateDraft(d.id); expect(r.added).toBe(19); expect(core.d.bank).toHaveLength(19); expect(core.d.bank[0].sourceHashes).toEqual([m.hash]); expect(core.d.materials.seen[m.hash].kind).toBe('upload'); expect(s.view().drafts).toHaveLength(0); expect(s.view().materials[0].activated).toBe(19);
  });
  it('questions the model got wrong are dropped with reasons; if nothing usable remains it says so', async () => {
    const calls: any[] = [], { s, file } = svc(smartFetch(calls, { junk: true })); s.setProvider(local); const m = await s.addFile(file('a.md', manySections('a'))); await expect(s.generate(m.id, { count: 10 })).rejects.toThrow(/did not produce any usable questions/);
  });
  it('skips questions you already have, and warns when the material only supports a few', async () => {
    const calls: any[] = [], { s, core, file } = svc(smartFetch(calls)); s.setProvider(local); const m = await s.addFile(file('tiny.md', '# Tiny\n\nRouters forward packets between networks using tables of routes.')); const d = await s.generate(m.id, { count: 40 });
    expect(d.questions.length).toBeLessThan(10); expect(d.warnings.join(' ')).toMatch(/Limited to \d+ questions/); core.addQuestions([d.questions[0]]); const d2 = await s.generate(m.id, { count: 40 }); expect(d2.warnings.join(' ')).toMatch(/already have/);
  });
  it('activation counts the upload as fresh material; similar material added afterwards is accepted as new', async () => {
    const calls: any[] = [], { s, core, file } = svc(smartFetch(calls)); s.setProvider(local); const m = await s.addFile(file('a.md', manySections('a'))); s.activateDraft((await s.generate(m.id, { count: 10 })).id); expect(C.freshness(core.d.materials, t0).status).toBe('fresh');
    await expect(s.addFile(file('a2.md', manySections('a') + '\n\n# Extra\n\nA little more text.'))).resolves.toMatchObject({ name: 'a2.md' });
  });
  it('a failed part keeps the good parts with a warning; a busy service refuses a second job', async () => {
    const calls: any[] = [], { s, file } = svc(smartFetch(calls, { failOn: [0] })); s.setProvider(local); const m = await s.addFile(file('a.md', manySections('a'))); const p = s.generate(m.id, { count: 30 });
    await expect(s.generate(m.id, { count: 5 })).rejects.toThrow(/still running/); const d = await p; expect(d.warnings.join(' ')).toMatch(/Part 1 failed/); expect(d.questions.length).toBeGreaterThan(0);
  });
  it('discarding or deleting removes drafts; deleting the material keeps questions you already activated', async () => {
    const calls: any[] = [], { s, core, file, blobs } = svc(smartFetch(calls, { varied: true })); s.setProvider(local); const m = await s.addFile(file('a.md', manySections('a'))); const d1 = await s.generate(m.id, { count: 6 }); s.activateDraft(d1.id); const d2 = await s.generate(m.id, { count: 6 });
    s.discardDraft(d2.id); expect(s.view().drafts).toHaveLength(0); const d3 = await s.generate(m.id, { count: 6 }); s.deleteMaterial(m.id); expect(s.view().drafts).toHaveLength(0); expect(blobs.map.size).toBe(0); expect(core.d.bank.length).toBeGreaterThan(0); expect(d3.id).toBeTruthy();
  });
});

describe('actions and "delete all my data"', () => {
  it('routes study actions, returns errors instead of throwing, and leaves unknown names to other handlers', async () => {
    const { s, file } = svc(); expect(await handleStudyAction(s, 'studyAddFile', { path: file('a.md', manySections('a')) })).toMatchObject({ ok: true }); expect(await handleStudyAction(s, 'studyGenerate', { id: 'nope' })).toMatchObject({ ok: false, error: 'Material not found.' });
    expect(await handleStudyAction(s, 'studyAddFile', { path: '/does/not/exist.md' })).toMatchObject({ ok: false }); expect(await handleStudyAction(s, 'start', {})).toBeNull();
    expect((await handleStudyAction(s, 'studyState', null) as any).value.materials).toHaveLength(1);
  });
  it('wipes material text, drafts, the log, AI settings and the saved key; the quiz data is reset and a stale browser copy cannot restore it', async () => {
    const calls: any[] = [], { s, core, file, blobs, secrets, clock } = svc(smartFetch(calls)); s.setProvider(cloud, 'K'); const m = await s.addFile(file('a.md', manySections('a'))); await s.generate(m.id, { count: 6, consent: true }); core.addSite('a.com', true);
    const stale = new C.GateCore(C.emptyGateData(), { now: () => clock.t, commit() {}, focus: () => false }); stale.applySync(core.toSync()); clock.t += 1000;
    let wiped = false; expect(await handleStudyAction(s, 'deleteAllData', null, { wipeApp: () => { core.resetAll(); wiped = true; } })).toEqual({ ok: true }); expect(wiped).toBe(true);
    expect(s.s).toEqual(emptyStudy()); expect(blobs.map.size).toBe(0); expect(secrets.get()).toBeNull(); expect(core.d.sites).toHaveLength(0); stale.applySync(core.toSync()); expect(stale.d.sites).toHaveLength(0); core.applySync(stale.toSync()); expect(core.d.sites).toHaveLength(0);
  });
});
