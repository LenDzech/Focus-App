import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs'; import * as os from 'node:os'; import * as path from 'node:path';
import * as C from '@focus/core';
import { runCode } from '../src/codeRunner';
import { StudyService, memorySecrets, type BlobStore } from '../src/study';
import { PracticeService } from '../src/practiceService'; import { handleStudyAction } from '../src/studyActions'; import { FileStore } from '../src/store';

const t0 = new Date(2026, 11, 9, 13, 50).getTime(); // a Wednesday, local time
const VLAN = `VLAN Name                             Status    Ports
---- -------------------------------- --------- -------------------------------
1    default                          active    Fa0/3, Fa0/4
10   Sales                            active    Fa0/1, Fa0/2
20   HR                               active    Fa0/5`;
function setup(o: { fetchFn?: typeof fetch; supported?: boolean } = {}) {
  const clock = { t: t0 }, focus = { on: false }, data = C.emptyGateData(), core = new C.GateCore(data, { now: () => clock.t, commit() {}, focus: () => focus.on }), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'focus-ps-'));
  const blobs = { read: () => [], write() {}, delete() {}, clear() {} } as unknown as BlobStore;
  const st = new StudyService({ engine: { core }, store: new FileStore(path.join(dir, 's.json')), blobs, secrets: memorySecrets(), ocr: { recognize: async () => ({ text: '', confidence: 0 }), close: async () => {} }, fetchFn: o.fetchFn, now: () => clock.t });
  const win = { cur: { process: 'PacketTracer', title: 'Cisco Packet Tracer' } as { process: string; title: string } | null };
  const mk = () => new PracticeService({ store: new FileStore(path.join(dir, 'p.json')), core, now: () => clock.t, runCode: (s, c) => runCode(s, c, { timeoutMs: 8000 }),
    ai: { info: () => st.aiInfo(), ask: (w, k, s, u, c) => st.askForPractice(w, k, s, u, c) },
    probe: { activeWindow: async () => win.cur, idleMs: () => 1000, support: () => ({ supported: o.supported ?? true, reason: 'Wayland' }) } });
  const svc = mk(); return { clock, focus, core, st, svc, win, dir, mk };
}
const run = async (p: ReturnType<typeof setup>, secs: number) => { for (let i = 0; i < secs; i++) { p.clock.t += 1000; await p.svc.tick(); } };

describe('practice by skill (desktop service)', () => {
  it('existing selected tools and history go to General; new skills pick their own tools, goal and length', async () => {
    const p = setup(); const g = p.svc.view().skills.find(s => s.id === 'general')!; expect(g.name).toBe('General'); expect(g.toolIds).toEqual(['vscode', 'packettracer', 'gns3']);
    const s = p.svc.addSkill({ name: 'CCNA labs', weeklyGoal: 3, toolIds: ['packettracer'] }); expect(() => p.svc.addSkill({ name: 'ccna LABS' })).toThrow();
    expect(() => p.svc.start({ skillId: s.id, lengthMs: 2 * C.MIN })).toThrow(/5 minutes/);
    p.svc.start({ skillId: s.id, lengthMs: 25 * C.MIN, goal: 'Finish VLAN lab' }); await run(p, 30); p.win.cur = { process: 'code', title: '' }; await run(p, 10);
    expect(p.svc.view().session).toMatchObject({ activeMs: 30_000, paused: 'outside', target: 25 * C.MIN, goal: 'Finish VLAN lab' }); // VS Code is not one of this skill's tools
    p.svc.stop(); expect(p.core.d.practiceSessions[0]).toMatchObject({ skillId: s.id, goal: 'Finish VLAN lab', activeMs: 30_000 }); expect(p.svc.view().skills.find(k => k.id === s.id)!.lastLengthMs).toBe(25 * C.MIN);
    expect(p.svc.view().wrap).toMatchObject({ skillId: s.id, activeMs: 30_000 }); expect(p.core.d.practiceBook.done).toHaveLength(0); // time alone never counts as done
  });
  it('a lab counts only when all its checks pass on pasted output; each check shows the deciding line; labs without checks stay notes', () => {
    const p = setup(), s = p.svc.addSkill({ name: 'CCNA labs', weeklyGoal: 2 });
    const t = p.svc.addTask(s.id, { title: 'VLANs', checks: [{ command: 'show vlan brief', expect: [{ vlan: 10, name: 'Sales', ports: ['Fa0/1', 'Fa0/2'] }, { vlan: 20, name: 'HR' }] }] });
    const note = p.svc.addTask(s.id, { title: 'Read chapter 3' }); expect(() => p.svc.checkLab(note.id, {})).toThrow(/Add checks to count it/);
    const bad = p.svc.checkLab(t.id, { [t.checks[0].id]: VLAN.replace('HR  ', 'Ops ') }); expect(bad.pass).toBe(false); expect(bad.newlyDone).toBeNull();
    const ok = p.svc.checkLab(t.id, { [t.checks[0].id]: VLAN }); expect(ok.pass).toBe(true); expect(ok.results[0].results[0].line).toMatch(/^10\s+Sales/); expect(ok.newlyDone).toBeTruthy();
    expect(p.svc.checkLab(t.id, { [t.checks[0].id]: VLAN }).newlyDone).toBeNull(); // once per task
    expect(p.svc.view().skills.find(k => k.id === s.id)!.doneThisWeek).toBe(1);
  });
  it('a code exercise counts when its tests pass on this computer', async () => {
    const p = setup(), s = p.svc.addSkill({ name: 'JS' });
    const t = p.svc.addTask(s.id, { title: 'Add', code: { language: 'javascript', fn: 'add', starter: 'function add(a,b){}', tests: [{ args: [1, 2], expected: 3 }, { args: [2, 2], expected: 4 }] } });
    const r1 = await p.svc.runTests(t.id, 'function add(a,b){ return a - b + 2 * b - 0 * 1 + (a === 2 ? 1 : 0) }'); expect(r1).toMatchObject({ passed: 1, total: 2, newlyDone: null });
    const r2 = await p.svc.runTests(t.id, 'function add(a,b){ return a + b }'); expect(r2.passed).toBe(2); expect(r2.newlyDone).toBeTruthy();
  });
  it('tasks: paste (no AI), reorder, steps, export and import, starter packs (all checkable)', () => {
    const p = setup(), s = p.svc.addSkill({ name: 'Net' });
    const [parsed] = p.svc.parse('Lab: Static routing\n1. Add a static route\n2. Ping PC2\nChecks:\n- `ping 192.168.2.10` should succeed\n- `show ip route` shows 192.168.2.0/24');
    expect(parsed.detected).toMatchObject({ steps: 2, checks: 2 }); const a = p.svc.addTask(s.id, parsed.task), b = p.svc.addTask(s.id, { title: 'Second' });
    p.svc.moveTask(b.id, -1); expect(p.svc.view().skills.find(k => k.id === s.id)!.tasks.map(t => t.title)).toEqual(['Second', 'Lab: Static routing']);
    p.svc.tickStep(a.id, 1, true); expect(p.core.book().tasks.find(t => t.id === a.id)!.steps[1].ticked).toBe(true);
    const ex = p.svc.exportTasks(s.id); expect(ex.name).toBe('Net tasks.json'); const s2 = p.svc.addSkill({ name: 'Copy' }); expect(p.svc.importTasks(s2.id, ex.text)).toEqual({ added: 2, skipped: 0 });
    expect(p.svc.chatbotPrompt(s.id)).toContain('"Net"');
    const pack = p.svc.addPack('net-basics'); expect(pack.added).toBe(5); expect(p.svc.addPack('net-basics').added).toBe(0);
    expect(p.svc.view().skills.find(k => k.id === pack.skillId)!.tasks.every(t => t.checkable)).toBe(true);
    p.svc.deleteSkill(s2.id); expect(p.svc.view().skills.some(k => k.id === s2.id)).toBe(false); expect(() => p.svc.deleteSkill('general')).toThrow();
  });
  it('wrap-up: "What\'s next" becomes the next goal and the wrap-up is saved in the history', () => {
    const p = setup(); p.svc.start({}); p.clock.t += 5000; p.svc.stop(); p.svc.saveWrap({ did: 'Did VLANs', next: 'Trunking' });
    expect(p.svc.view().skills.find(k => k.id === 'general')!.nextGoal).toBe('Trunking'); expect(p.svc.view().wraps[0]).toMatchObject({ did: 'Did VLANs', next: 'Trunking', skill: 'General' }); expect(p.svc.view().wrap).toBeNull();
  });
  it('practice reminder: off by default; on, it names the skill furthest behind at the focus reminder slots; never during focus or practice; pause for today', async () => {
    const p = setup(); p.svc.addSkill({ name: 'CCNA labs', weeklyGoal: 3 }); expect(p.svc.view().reminder.on).toBe(false);
    p.clock.t = new Date(2026, 11, 9, 14, 0).getTime(); expect(p.svc.reminderTick(false)).toBeNull(); // off
    p.svc.setReminder(true); p.clock.t = new Date(2026, 11, 9, 16, 59).getTime(); p.svc.reminderTick(false); p.clock.t += 60_000; expect(p.svc.reminderTick(true)).toBeNull(); // 17:00 during focus
    p.clock.t = new Date(2026, 11, 9, 19, 59).getTime(); p.svc.reminderTick(false); p.clock.t += 60_000; expect(p.svc.reminderTick(false)).toMatchObject({ skill: 'CCNA labs' });
    p.clock.t = new Date(2026, 11, 10, 7, 59).getTime(); p.svc.reminderTick(false); p.svc.pauseReminderToday(true); p.clock.t += 60_000; expect(p.svc.reminderTick(false)).toBeNull();
  });
  it('quiz link: missed questions are suggested only for a linked material', () => {
    const p = setup(), s = p.svc.addSkill({ name: 'Net' }); p.core.addQuestions([{ type: 'short', prompt: 'What does VLAN stand for here?', answers: ['virtual lan'] }], 'CCNA ch1', { hash: 'h1', text: 'x '.repeat(200), kind: 'upload' });
    const q = p.core.d.bank[0]; p.core.d.qstate[C.matchKey(q)] = { cleared: false, missed: true, coolUntil: null, at: t0 };
    expect(p.svc.view().skills.find(k => k.id === s.id)!.missed).toEqual([]); p.svc.updateSkill(s.id, { quizSource: 'CCNA ch1' }); expect(p.svc.view().skills.find(k => k.id === s.id)!.missed).toEqual(['What does VLAN stand for here?']);
  });
  it('optional unlock from checked work: off by default, one unlock per checked lab', () => {
    const p = setup(), s = p.svc.addSkill({ name: 'Net' }); p.core.addSite('social.com', true);
    const t = p.svc.addTask(s.id, { title: 'Ping', checks: [{ command: 'ping 1.1.1.1', expect: [{ contains: 'Success rate is 100' }] }] }); const d = p.svc.checkLab(t.id, { [t.checks[0].id]: 'Success rate is 100 percent (5/5)' }).newlyDone!;
    expect(() => p.svc.unlock(d, 'social.com')).toThrow(/turned off/); p.svc.setBookSettings({ unlockOnChecked: true }); p.svc.unlock(d, 'social.com'); expect(() => p.svc.unlock(d, 'social.com')).toThrow(/already/);
  });
  it('AI "Suggest tasks": needs consent for a cloud provider, keeps only checkable drafts, adds what you keep', async () => {
    const reply = { focusTasks: 1, tasks: [{ title: 'OSPF lab', checks: [{ command: 'show ip route', expect: [{ route: '10.0.0.0/24', code: 'O' }] }] }, { title: 'No checks here' }, { title: 'Sum', code: { language: 'python', fn: 's', starter: '', tests: [{ args: [1], expected: 1 }] } }] };
    const fetchFn = (async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: '```json\n' + JSON.stringify(reply) + '\n```' } }] }) })) as unknown as typeof fetch;
    const p = setup({ fetchFn }), s = p.svc.addSkill({ name: 'Net' }); await expect(p.svc.suggest(s.id, {})).rejects.toThrow(/No AI provider/);
    p.st.setProvider({ kind: 'cloud', format: 'openai', baseUrl: 'https://api.example.com/v1', model: 'm' }, 'K'); await expect(p.svc.suggest(s.id, {})).rejects.toThrow(/Consent/);
    const d = await p.svc.suggest(s.id, { consent: true }); expect(d.tasks.map(t => t.title)).toEqual(['OSPF lab', 'Sum']); expect(d.dropped).toBe(1);
    expect(p.svc.acceptSuggested([0])).toEqual({ added: 1 }); expect(p.svc.view().skills.find(k => k.id === s.id)!.tasks.map(t => t.title)).toEqual(['OSPF lab']);
  });
  it('insights: checked work and active time per skill per week, and weeks in a row', async () => {
    const p = setup(), s = p.svc.addSkill({ name: 'Net', weeklyGoal: 1, toolIds: ['packettracer'] }); p.svc.start({ skillId: s.id, lengthMs: 25 * C.MIN }); await run(p, 60); p.svc.stop();
    const t = p.svc.addTask(s.id, { title: 'Ping', checks: [{ command: 'ping x', expect: [{ ping: 80 }] }] }); p.svc.checkLab(t.id, { [t.checks[0].id]: 'Success rate is 100 percent (5/5)' });
    const i = p.svc.insights().find(x => x.skillId === s.id)!; expect(i.weeks).toHaveLength(6); expect(i.weeks[5]).toMatchObject({ done: 1, activeMs: 60_000 }); expect(i.streak).toBe(1);
  });
  it('router: practice actions', async () => {
    const p = setup(), extra = { pr: p.svc }; const add = await handleStudyAction(p.st, 'practiceSkillAdd', { name: 'Net', weeklyGoal: 2 }, extra) as any; expect(add.ok).toBe(true);
    expect(await handleStudyAction(p.st, 'practiceStart', { skillId: add.value.id }, extra)).toMatchObject({ ok: false, error: expect.stringContaining('Choose at least one tool') });
    expect(await handleStudyAction(p.st, 'practiceSkillTool', { skillId: add.value.id, toolId: 'gns3', on: true }, extra)).toEqual({ ok: true });
    expect(await handleStudyAction(p.st, 'practiceStart', { skillId: add.value.id, lengthMs: 45 * C.MIN }, extra)).toEqual({ ok: true });
    expect(await handleStudyAction(p.st, 'practiceBookSettings', { perDay: 3 }, extra)).toMatchObject({ ok: false }); expect(await handleStudyAction(p.st, 'practiceReminder', true, extra)).toEqual({ ok: true });
  });
});
