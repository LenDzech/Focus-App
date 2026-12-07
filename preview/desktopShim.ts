// Browser preview of the desktop app: the real engine, study, challenge, practice and screen-check code, with browser storage
// in place of files and simulated operating-system signals (front window, idle time, screen text). Loaded before the renderer scripts.
import * as C from '@focus/core';
import { Engine, type AppState } from '../packages/desktop/src/engine';
import { handleAction } from '../packages/desktop/src/actions';
import { StudyService, memorySecrets, type BlobStore } from '../packages/desktop/src/study';
import { handleStudyAction } from '../packages/desktop/src/studyActions';
import { ChallengeService } from '../packages/desktop/src/challengeService';
import { PracticeService, emptyPractice } from '../packages/desktop/src/practiceService';
import { ScreenCheckService } from '../packages/desktop/src/screenCheckService';
import type { RunResult } from '../packages/desktop/src/codeRunner';
import { putFile } from './stubs/fs';
import { QUESTIONS, NOTES_MD, CHALLENGES, pastSessions } from './seed';

const P = 'focus-preview-desktop-';
const ls = { get(k: string) { try { const v = localStorage.getItem(P + k); return v ? JSON.parse(v) : null; } catch { return null; } },
  set(k: string, v: unknown) { try { localStorage.setItem(P + k, JSON.stringify(v)); } catch { /* storage unavailable: keep in memory */ } } };
const store = <T>(k: string) => { let mem: T | null = ls.get(k); return { load: () => mem, save: (s: T) => { mem = s; ls.set(k, s); } }; };
const blobs: BlobStore = { read: id => ls.get('blob-' + id) ?? [], write: (id, c) => ls.set('blob-' + id, c), delete: id => { try { localStorage.removeItem(P + 'blob-' + id); } catch {} }, clear() {} };

// Simulated front window, chosen in the preview bar (the installed app reads the real one).
const WINDOWS: Record<string, { process: string; title: string; text: string } | null> = {
  vscode: { process: 'code', title: 'subnet.js - Visual Studio Code', text: 'function usableHosts(prefix) { return 2 ** (32 - prefix) - 2 } subnet mask prefix hosts OSPF area network' },
  packettracer: { process: 'PacketTracer', title: 'Cisco Packet Tracer - ospf-lab3.pkt', text: 'router ospf 1 network 10.0.0.0 0.0.0.255 area 0 show ip ospf neighbor FULL DR BDR' },
  browser: { process: 'chrome', title: 'Funny cat videos - YouTube - Google Chrome', text: 'YouTube trending cats compilation subscribe like comment recommended' },
  none: null,
};
const front = () => { let k = 'vscode'; try { k = localStorage.getItem('focus-preview-window') ?? 'vscode'; } catch {} return WINDOWS[k] ?? null; };

// JavaScript challenges run in a separate worker with a time limit; Python needs the installed app.
async function runCode(spec: any, code: string): Promise<RunResult> {
  const total = spec.cases.length, none: RunResult = { ok: false, passed: 0, total, failures: [] };
  if (!code?.trim()) return { ...none, error: 'Write your solution first.' };
  if (spec.language !== 'javascript') return { ...none, unavailable: 'Python challenges run in the installed app. This preview runs JavaScript only.' };
  const src = `onmessage=e=>{const{code,fn,cases}=e.data,out={results:[]};try{const f=new Function(code+';return typeof '+fn+'==="function"?'+fn+':null')();if(!f)out.error='Function '+fn+' was not found.';else for(const c of cases){try{const v=f(...c.args);out.results.push({value:JSON.parse(JSON.stringify(v===undefined?null:v))})}catch(x){out.results.push({error:String(x&&x.message||x)})}}}catch(x){out.error=String(x&&x.message||x)}postMessage(out)}`;
  let j: any;
  try {
    const w = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    j = await new Promise((res) => { const t = setTimeout(() => { w.terminate(); res({ timeout: true }); }, 10_000); w.onmessage = e => { clearTimeout(t); w.terminate(); res(e.data); }; w.onerror = e => { clearTimeout(t); w.terminate(); res({ error: e.message || 'Your code could not run.' }); }; w.postMessage({ code, fn: spec.fn, cases: spec.cases.map((c: any) => ({ args: c.args })) }); });
  } catch { return { ...none, unavailable: 'This browser blocked the code runner. Running code works in the installed app.' }; }
  if (j.timeout) return { ...none, error: 'Your code took too long (limit: 10 seconds). Check for an endless loop.' }; if (j.error) return { ...none, error: j.error };
  const failures: RunResult['failures'] = []; let passed = 0;
  spec.cases.forEach((c: any, i: number) => { const got = j.results[i]; if (got && !('error' in got) && C.deepEqual(got.value, c.expected)) passed++; else failures.push({ index: i + 1, hidden: !!c.hidden, ...(c.hidden ? {} : { args: c.args, expected: c.expected }), got: got?.value, error: got?.error }); });
  return { ok: passed === total, passed, total, failures };
}

const ocr = { recognize: async () => ({ text: front()?.text ?? '', confidence: 90 }), close: async () => {} };
const engine = new Engine(store<AppState>('state'));
const study = new StudyService({ ocr, engine, store: store('study'), blobs, secrets: memorySecrets(), fetchFn: (async () => { throw new Error('This preview cannot reach AI services. In the installed app this calls the service you set up.'); }) as any });
const challenges = new ChallengeService(study, runCode as any);
const practice = new PracticeService({ store: store('practice'), core: engine.core, onChange: () => engine.ping(),
  probe: { activeWindow: async () => { const w = front(); return w ? { process: w.process, title: w.title } : null; }, idleMs: () => (front() ? 1000 : 10 * 60_000), support: () => ({ supported: true, reason: 'Simulated in this preview: pick the window in front from the Preview button (bottom right).' }) } });
const screenChecks = new ScreenCheckService({ store: store('screen'), ocr, onChange: () => engine.ping(), support: () => ({ supported: true, reason: 'Simulated in this preview: the text comes from the window picked under the Preview button (bottom right).' }),
  capture: async () => new Uint8Array(16) as any,
  currentSession: k => (k === 'focus' ? (engine.s.timer.status !== 'idle' ? `s${engine.s.timer.startedAt}` : null) : practice.s.session?.id ?? null),
  materialText: id => { const m = study.s.materials.find(x => x.id === id); return m ? { name: m.name, text: C.materialText(blobs.read(m.id)) } : null; } });

const ready = (async () => {
  if (ls.get('seeded')) return;
  for (const d of ['youtube.com', 'reddit.com', 'instagram.com']) engine.addSite(d, true);
  engine.s.sessions = pastSessions(Date.now()); engine.tick();
  putFile('/sample/ospf-notes.md', new TextEncoder().encode(NOTES_MD)); await study.addFile('/sample/ospf-notes.md'); await study.addTopic('Subnetting: /24 to /30, network and broadcast addresses');
  engine.addQuestions(QUESTIONS, 'OSPF notes (week 3)');
  const notes = study.s.materials.find(m => m.name.includes('ospf')) ?? study.s.materials[0];
  challenges.setUse(notes.id, { enabled: true, kinds: ['code', 'networking', 'math'] }); for (const c of CHALLENGES) challenges.addManual(notes.id, c);
  challenges.readiness(); for (const a of Object.values(engine.s.achievements)) (a as any).seen = true; engine.tick(); ls.set('seeded', true);
})().catch(e => console.warn('Preview sample data:', e));

const subs = new Set<(s: unknown) => void>(), opens = new Set<(v: any) => void>();
// Like the installed app: windows get the state when it changes (and once a second), never in reply to a read.
// In the preview each page is its own window: session moments show on the floating timer page when that is open, else on the app page.
const snap = () => ({ ...engine.snapshot(), cheerTarget: /widget\.html$/.test(location.pathname) ? 'widget' : 'main' });
let queued = false; const broadcast = () => { if (queued) return; queued = true; setTimeout(() => { queued = false; const s = snap(); subs.forEach(f => f(s)); }, 0); };
engine.subscribe(broadcast);
let beat = 0; setInterval(() => { void practice.tick(); void screenChecks.tick(); if (++beat % 5 === 0) challenges.readiness(); engine.tick(); engine.reportIdle(front() ? 1000 : 10 * 60_000); broadcast(); }, 1000);

function pick(accept?: string): Promise<{ name: string; data: Uint8Array } | null> {
  return new Promise(res => { const i = document.createElement('input'); i.type = 'file'; if (accept) i.accept = accept;
    i.onchange = async () => { const f = i.files?.[0]; res(f ? { name: f.name, data: new Uint8Array(await f.arrayBuffer()) } : null); }; i.addEventListener('cancel', () => res(null)); i.click(); });
}
const compat = [
  { id: 'preview', label: 'Browser preview', status: 'limited', message: 'This is a preview running in your browser with sample data. Install the app for real blocking, notifications, the tray and autostart.' },
  { id: 'files', label: 'Study files', status: 'limited', message: 'Here: .txt, .md and code files. Installed app: also PDF (including scans), Word and images, read with OCR on your computer.' },
  { id: 'ai', label: 'AI helper', status: 'limited', message: 'The preview cannot reach AI services. Settings can still be explored.' },
  { id: 'frontWindow', label: 'Front window', status: 'limited', message: 'Simulated: choose it under the Preview button (bottom right).' },
  { id: 'python', label: 'Python challenges', status: 'unsupported', message: 'Installed app only. JavaScript challenges run here.' },
];

(window as any).focusApi = {
  getState: async () => { await ready; return snap(); },
  getCompat: async () => compat,
  action: async (name: string, arg?: any) => {
    await ready;
    if (name === 'hideWidget') { location.href = 'main.html'; return { ok: true }; } // the timer keeps running
    if (name === 'widgetMode') { engine.updateSettings({ widgetMode: arg }); return { ok: true }; }
    if (name === 'toggleWidget') { location.href = /widget\.html$/.test(location.pathname) ? 'main.html' : 'widget.html'; return { ok: true }; }
    if (name === 'studyPickFile') { const f = await pick('.txt,.md,.markdown,.py,.js,.ts,.java,.c,.cpp,.cs,.go,.rs,.sh,.sql,.html,.css,.json,.yaml,.yml,.xml,.pdf,.docx,.png,.jpg'); if (!f) return { ok: true, value: null }; putFile('/uploads/' + f.name, f.data); return handleStudyAction(study, 'studyAddFile', { path: '/uploads/' + f.name }); }
    if (name === 'challengePickFile') { const f = await pick(); if (!f) return { ok: true, value: null }; putFile('/uploads/' + f.name, f.data); return { ok: true, value: '/uploads/' + f.name }; }
    const extra = { sc: screenChecks, ch: challenges, pr: practice, wipeApp: () => engine.core.resetAll(), wipePractice: () => { screenChecks.reset(); practice.s = emptyPractice(); ls.set('practice', null); } };
    if (name === 'deleteAllData' || /^(study|draft|ai|challenge|practice|screen)/.test(name)) { const r = await handleStudyAction(study, name, arg, extra); if (r?.ok) challenges.readiness(); return r ?? { ok: false, error: 'Unknown action' }; }
    return handleAction(engine, name, arg);
  },
  onOpen: (cb: (v: any) => void) => { opens.add(cb); return () => opens.delete(cb); },
  onState: (cb: (s: unknown) => void) => { subs.add(cb); return () => subs.delete(cb); },
};
(window as any).__previewEngine = engine; // used only by the preview's own automated checks
(window as any).__previewReset = () => { try { Object.keys(localStorage).filter(k => k.startsWith(P)).forEach(k => localStorage.removeItem(k)); } catch {} location.reload(); };
