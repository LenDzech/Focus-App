import { describe, it, expect } from 'vitest';
import * as C from '../src';

const t0 = new Date(2026, 11, 9, 15, 0).getTime(); // Wednesday, local time
const H = C.HOUR, D = 24 * H;
function core(now = { t: t0 }) { const d = C.emptyGateData(); const c = new C.GateCore(d, { now: () => now.t, commit() {}, focus: () => false }); return { d, c, now }; }
function withSkill(goal: number | null = 3) {
  const r = core(); r.c.editBook((b, now) => { b.skills.push({ id: 'ccna', name: 'CCNA labs', toolIds: ['packettracer'], weeklyGoal: goal, archived: false, lastLengthMs: 45 * C.MIN, nextGoal: '', quizSource: null, at: now }); });
  return r;
}
const addTask = (r: ReturnType<typeof core>, x: C.TaskInput, skill = 'ccna') => r.c.editBook((b, now) => { const t = C.makeTask(x, skill, b, now); b.tasks.push(t); return t; });

const VLAN_BRIEF = `VLAN Name                             Status    Ports
---- -------------------------------- --------- -------------------------------
1    default                          active    Fa0/5, Fa0/6, Fa0/7, Fa0/8
                                                Fa0/9, Fa0/10, Gi0/1, Gi0/2
10   Sales                            active    Fa0/1, Fa0/2
20   IT                               active    Fa0/3, Fa0/4
1002 fddi-default                     act/unsup`;
const IP_BRIEF = `Interface              IP-Address      OK? Method Status                Protocol
GigabitEthernet0/0     192.168.1.1     YES manual up                    up
GigabitEthernet0/1     10.0.12.1       YES manual up                    down
Vlan1                  unassigned      YES unset  administratively down down`;
const ROUTES = `Gateway of last resort is not set

      10.0.0.0/8 is variably subnetted, 2 subnets, 2 masks
C        10.0.12.0/30 is directly connected, GigabitEthernet0/1
L        10.0.12.1/32 is directly connected, GigabitEthernet0/1
O     192.168.2.0/24 [110/2] via 10.0.12.2, 00:01:12, GigabitEthernet0/1
S     192.168.3.0/24 [1/0] via 10.0.12.2`;
const IOS_PING = `Type escape sequence to abort.
Sending 5, 100-byte ICMP Echos to 192.168.2.10, timeout is 2 seconds:
.!!!!
Success rate is 80 percent (4/5), round-trip min/avg/max = 1/1/2 ms`;
const PC_PING = `Pinging 192.168.10.12 with 32 bytes of data:
Reply from 192.168.10.12: bytes=32 time<1ms TTL=128
Ping statistics for 192.168.10.12:
    Packets: Sent = 4, Received = 3, Lost = 1 (25% loss),`;

describe('checking pasted device output', () => {
  it('VLANs: id, name and ports, including ports wrapped onto the next line and short or long interface names', () => {
    expect(C.evaluateExpect({ vlan: 10, name: 'Sales', ports: ['Fa0/1', 'FastEthernet0/2'] }, VLAN_BRIEF)).toMatchObject({ pass: true, line: expect.stringMatching(/^10\s+Sales/) });
    expect(C.evaluateExpect({ vlan: 1, ports: ['Gi0/2'] }, VLAN_BRIEF).pass).toBe(true); // from the wrapped line
    expect(C.evaluateExpect({ vlan: 20, name: 'Sales' }, VLAN_BRIEF)).toMatchObject({ pass: false, message: 'VLAN 20 is named IT, not Sales.' });
    expect(C.evaluateExpect({ vlan: 10, ports: ['Fa0/3'] }, VLAN_BRIEF)).toMatchObject({ pass: false, message: 'VLAN 10 is missing Fa0/3.' });
    expect(C.evaluateExpect({ vlan: 30 }, VLAN_BRIEF).pass).toBe(false);
  });
  it('interfaces must be up/up; down protocols and missing interfaces fail', () => {
    expect(C.evaluateExpect({ up: 'Gi0/0' }, IP_BRIEF)).toMatchObject({ pass: true, line: expect.stringMatching(/^GigabitEthernet0\/0/) });
    expect(C.evaluateExpect({ up: 'g0/1' }, IP_BRIEF)).toMatchObject({ pass: false, message: 'g0/1 is not up/up yet.' });
    expect(C.evaluateExpect({ up: 'Serial0/0/0' }, IP_BRIEF).pass).toBe(false);
    expect(C.ifaceKey('Gi0/1')).toBe(C.ifaceKey('GigabitEthernet0/1')); expect(C.ifaceKey('fa 0/1')).toBe('fastethernet0/1');
  });
  it('routes: present, and of the right kind when asked; a "subnetted" header alone is not a route', () => {
    expect(C.evaluateExpect({ route: '192.168.2.0/24', code: 'O' }, ROUTES)).toMatchObject({ pass: true, line: expect.stringMatching(/^O\s+192\.168\.2\.0/) });
    expect(C.evaluateExpect({ route: '192.168.3.0/24', code: 'O' }, ROUTES)).toMatchObject({ pass: false, message: 'The route to 192.168.3.0/24 is a S route, not O.' });
    expect(C.evaluateExpect({ route: '10.0.12.0/30', code: 'C' }, ROUTES).pass).toBe(true);
    expect(C.evaluateExpect({ route: '10.0.0.0/8' }, ROUTES).pass).toBe(false); // only the header mentions it
    expect(C.evaluateExpect({ route: '192.168.20.0/24' }, ROUTES).pass).toBe(false); expect(C.evaluateExpect({ route: '192.168.2.0/24' }, 'S 192.168.2.10/32 via x').pass).toBe(false); // not a prefix of another address
  });
  it('pings: IOS, Packet Tracer and Windows PCs, and Linux hosts, against a minimum success rate', () => {
    expect(C.evaluateExpect({ ping: 80 }, IOS_PING)).toMatchObject({ pass: true, message: '80% of pings succeeded (at least 80% needed).' });
    expect(C.evaluateExpect({ ping: 100 }, IOS_PING).pass).toBe(false); expect(C.evaluateExpect({ ping: 75 }, PC_PING).pass).toBe(true);
    expect(C.evaluateExpect({ ping: 50 }, '4 packets transmitted, 0 received, 100% packet loss').pass).toBe(false);
    expect(C.evaluateExpect({ ping: 80 }, 'Request timed out.')).toMatchObject({ pass: false, message: expect.stringMatching(/No ping result found/) });
  });
  it('text checks, a broken pattern, and nothing pasted', () => {
    expect(C.evaluateExpect({ contains: 'switchport mode trunk' }, ' switchport mode trunk\n').pass).toBe(true); expect(C.evaluateExpect({ notContains: 'shutdown' }, 'no shutdown').pass).toBe(false);
    expect(C.evaluateExpect({ matches: 'FULL/\\s*(DR|BDR|-)' }, '2.2.2.2  1  FULL/DR  00:00:35  10.0.12.2').pass).toBe(true);
    expect(C.evaluateExpect({ matches: '(' }, 'x').pass).toBe(false); expect(C.evaluateExpect({ contains: 'x' }, '  ')).toMatchObject({ pass: false, message: 'Paste the output of this command first.' });
  });
});

describe('what counts as done: checked work only', () => {
  it('a lab counts once, when every check passes; partial and failing runs do not count', () => {
    const r = withSkill(), t = addTask(r, { title: 'VLANs', steps: ['a', 'b'], checks: [{ command: 'show vlan brief', expect: [{ vlan: 10, name: 'Sales' }] }, { command: 'ping 192.168.2.10', expect: [{ ping: 80 }] }] });
    const [c1, c2] = t.checks.map(c => c.id);
    const half = r.c.checkLab(t.id, { [c1]: VLAN_BRIEF, [c2]: 'Request timed out.' }); expect(half.pass).toBe(false); expect(half.newlyDone).toBeNull(); expect(r.c.book().done).toEqual([]);
    expect(r.c.book().tasks[0].lastRun).toMatchObject({ passed: 1, total: 2, how: 'checks' });
    const ok = r.c.checkLab(t.id, { [c1]: VLAN_BRIEF, [c2]: IOS_PING }); expect(ok.pass).toBe(true); expect(ok.newlyDone).toBeTruthy();
    expect(r.c.checkLab(t.id, { [c1]: VLAN_BRIEF, [c2]: IOS_PING }).newlyDone).toBeNull(); expect(r.c.book().done).toHaveLength(1); // once per task
  });
  it('Redo: a checked lab can be practised again without changing its result, time or done record', () => {
    const r = withSkill(), t = addTask(r, { title: 'VLANs', checks: [{ command: 'show vlan brief', expect: [{ vlan: 10, name: 'Sales' }] }] }); const [c1] = t.checks.map(c => c.id);
    expect(() => r.c.redoLab(t.id, { [c1]: VLAN_BRIEF })).toThrow(/already checked/); r.c.checkLab(t.id, { [c1]: VLAN_BRIEF }); const before = JSON.stringify(r.c.book());
    expect(r.c.redoLab(t.id, { [c1]: 'nothing' }).pass).toBe(false); expect(r.c.redoLab(t.id, { [c1]: VLAN_BRIEF }).pass).toBe(true); expect(JSON.stringify(r.c.book())).toBe(before);
  });
  it('labs without checks and exercises without tests never count, whatever is ticked or however long was spent', () => {
    const r = withSkill(), t = addTask(r, { title: 'Read the chapter', steps: ['x'] }); expect(C.isCheckable(r.c.book().tasks[0])).toBe(false);
    r.c.editBook((b, now) => { b.tasks[0].steps[0].ticked = true; b.tasks[0].at = now; }); r.c.recordPractice({ id: 'p1', startedAt: t0, endedAt: t0 + H, activeMs: H, targetMs: H, perTool: {}, completed: true, skillId: 'ccna', taskId: t.id });
    expect(() => r.c.checkLab(t.id, {})).toThrow(/no checks yet/); expect(r.c.book().done).toEqual([]);
  });
  it('a code exercise counts when all its tests pass, once', () => {
    const r = withSkill(), t = addTask(r, { title: 'Reverse', code: { language: 'python', fn: 'rev', tests: [{ args: [[1]], expected: [1] }] } });
    expect(r.c.recordTests(t.id, 4, 5).newlyDone).toBeNull(); expect(r.c.recordTests(t.id, 5, 5).newlyDone).toBeTruthy(); expect(r.c.recordTests(t.id, 5, 5).newlyDone).toBeNull();
    expect(r.c.book().done.map(d => d.how)).toEqual(['tests']);
  });
  it('the optional unlock is off by default, works once per checked piece of work when turned on, and only for listed sites', () => {
    const r = withSkill(); r.c.addSite('youtube.com', true); const t = addTask(r, { title: 'Ex', code: { language: 'javascript', fn: 'f', tests: [{ args: [], expected: 1 }] } }); const id = r.c.recordTests(t.id, 1, 1).newlyDone!;
    expect(() => r.c.practiceUnlock(id, 'youtube.com')).toThrow(/turned off/);
    r.c.editBook((b, now) => { b.settings.unlockOnChecked = true; b.settingsAt = now; });
    expect(() => r.c.practiceUnlock(id, 'example.com')).toThrow(/blocked sites/); r.c.practiceUnlock(id, 'youtube.com');
    expect(C.isUnlocked(r.d.unlocks, 'youtube.com', t0 + C.MIN)).toBe(true); expect(() => r.c.practiceUnlock(id, 'youtube.com')).toThrow(/already earned/);
  });
});

describe('pasted tasks and the chatbot format', () => {
  it('reads any lab text: title, numbered and bulleted steps, a Checks section, and notes', () => {
    const r = C.parseTaskText(`## Lab 4: VLANs between two switches
Topology: SW1 Fa0/1 to SW2 Fa0/1.
Use 192.168.10.0/24 for Sales.

1. Create VLAN 10 and 20 on both switches
2. Assign access ports
- Configure the trunk on Gi0/1

**Checks**
- \`show vlan brief\`: VLAN 10 named Sales
- \`ping 192.168.10.12\` from PC1 should succeed
- \`show ip interface brief\`: Gi0/1 up/up
- \`show running-config\` contains "switchport mode trunk"`, t0);
    expect(r.detected).toEqual({ steps: 3, checks: 4, code: false, format: 'text' });
    expect(r.task.title).toBe('Lab 4: VLANs between two switches'); expect(r.task.notes).toMatch(/^Topology: SW1/);
    expect((r.task.checks as C.Check[]).map(c => [c.command, c.expect])).toEqual([['show vlan brief', [{ vlan: 10, name: 'Sales' }]], ['ping 192.168.10.12', [{ ping: 80 }]], ['show ip interface brief', [{ up: 'Gi0/1' }]], ['show running-config', [{ contains: 'switchport mode trunk' }]]]);
  });
  it('the chatbot format fills a task exactly, checks and tests included, even inside a code fence with chatter around it', () => {
    const reply = 'Sure! Here is your lab:\n```json\n' + JSON.stringify({ focusTask: 1, title: 'OSPF', notes: 'n', steps: ['s1'], checks: [{ command: 'show ip route', expect: [{ route: '192.168.2.0/24', code: 'O' }, { bogus: 1 }] }], code: null }) + '\n```\nGood luck!';
    const r = C.parseTaskText(reply, t0); expect(r.detected).toMatchObject({ format: 'focus', checks: 1, steps: 1 }); expect((r.task.checks as C.Check[])[0].expect).toEqual([{ route: '192.168.2.0/24', code: 'O' }]);
    const code = C.parseTaskText(JSON.stringify({ focusTask: 1, title: 'Sum', checks: [], code: { language: 'javascript', fn: 'sum', tests: [{ args: [[1, 2]], expected: 3 }] } }), t0);
    expect(code.detected.code).toBe(true); expect(code.task.code).toMatchObject({ grading: 'code', language: 'javascript', fn: 'sum', cases: [{ args: [[1, 2]], expected: 3 }] });
    const prompt = C.chatbotPrompt('CCNA labs'); expect(prompt).toContain('"focusTask": 1'); expect(prompt).toContain('{"vlan": 10'); expect(prompt).toContain('"CCNA labs"');
  });
  it('task packs: export and import round trip; a non-pack file is refused with a clear message', () => {
    const r = withSkill(); addTask(r, C.STARTER_PACKS[0].tasks[0]); addTask(r, C.STARTER_PACKS[1].tasks[0]);
    const text = C.exportTasks(C.liveTasks(r.c.book(), 'ccna'), 'CCNA labs'), back = C.importTasks(text);
    expect(back.skill).toBe('CCNA labs'); expect(back.tasks.map(t => t.title)).toEqual(['Lab 1: Two VLANs on one switch', 'Reverse a list']);
    const again = withSkill(); for (const t of back.tasks) addTask(again, t); expect(again.c.book().tasks.map(t => C.isCheckable(t))).toEqual([true, true]);
    expect(() => C.importTasks('hello')).toThrow(/not a Focus task pack/); expect(() => C.importTasks('{"x":1}')).toThrow(/no tasks/);
  });
  it('every starter task can count: each lab has checks and each exercise has tests', () => {
    for (const p of C.STARTER_PACKS) for (const t of p.tasks) { const r = withSkill(); const task = addTask(r, t); expect(C.isCheckable(task), t.title).toBe(true); }
  });
});

describe('goals, weeks and the practice reminder', () => {
  const done = (r: ReturnType<typeof withSkill>, at: number, skill = 'ccna') => r.c.editBook(b => { b.done.push({ id: `d${at}`, skillId: skill, taskId: `t${at}`, at, how: 'checks' }); });
  it('counts checked work per skill this week (Monday to Sunday) and the weeks in a row a goal was met', () => {
    const r = withSkill(2); const mon = new Date(2026, 11, 7, 10).getTime();
    done(r, mon); done(r, mon + 2 * H); done(r, mon - 7 * D); done(r, mon - 7 * D + H); done(r, mon - 14 * D);
    expect(C.doneInWeek(r.c.book(), 'ccna', t0)).toBe(2); expect(C.weekProgress(r.c.book(), t0)).toContainEqual({ skillId: 'ccna', name: 'CCNA labs', goal: 2, done: 2, behind: 0 });
    expect(C.goalStreak(r.c.book(), 'ccna', t0)).toBe(2); // this week and last; the week before had one
  });
  it('reminds while a weekly goal is behind, naming the skill furthest behind; stops for the day, for the week, during sessions, on Sundays, when paused or off', () => {
    const r = withSkill(3); r.c.editBook((b, now) => { b.skills.push({ id: 'py', name: 'Python', toolIds: [], weeklyGoal: 1, archived: false, lastLengthMs: 25 * C.MIN, nextGoal: '', quizSource: null, at: now }); });
    const o = (x: Partial<C.PracticeReminderInput> = {}) => C.practiceReminderDecision(r.c.book(), { now: t0, enabled: true, pausedDay: null, sessionActive: false, ...x });
    expect(o({ enabled: false }).why).toBe('disabled'); expect(o().send).toMatchObject({ skill: 'CCNA labs', title: 'Time for some CCNA labs?', body: '0 of 3 this week so far. One checked lab or exercise today would move it along.' });
    expect(o({ sessionActive: true }).why).toBe('session-active'); expect(o({ pausedDay: C.dayKey(t0) }).why).toBe('paused-today');
    expect(o({ now: new Date(2026, 11, 13, 14).getTime() }).why).toBe('sunday'); expect(o({ now: new Date(2026, 11, 9, 6).getTime() }).why).toBe('outside-hours');
    done(r, t0 - H); expect(o().why).toBe('day-done'); // 1 a day (the default) reached
    r.c.editBook((b, now) => { b.settings.perDay = 2; b.settingsAt = now; }); expect(o().send).toBeTruthy();
    done(r, t0 - 2 * H); expect(o().why).toBe('day-done');
    const thu = t0 + D; done(r, t0 - 26 * H); done(r, t0 - 25 * H, 'py'); expect(C.practiceReminderDecision(r.c.book(), { now: thu, enabled: true, pausedDay: null, sessionActive: false }).why).toBe('week-done');
  });
  it('without weekly goals, only the daily number decides', () => {
    const r = withSkill(null), o = () => C.practiceReminderDecision(r.c.book(), { now: t0, enabled: true, pausedDay: null, sessionActive: false });
    expect(o().send).toMatchObject({ skill: null, title: 'Time for some practice?' }); done(r, t0 - H); expect(o().why).toBe('day-done');
  });
});

describe('checks editor text', () => {
  it('round-trips every kind of check and reports bad lines by number', () => {
    const checks = C.validChecks([{ command: 'show vlan brief', expect: [{ vlan: 10, name: 'Sales', ports: ['Fa0/1', 'Fa0/2'] }, { notContains: 'err-disabled' }] }, { command: 'show ip route', expect: [{ route: '10.0.0.0/24', code: 'O' }, { matches: 'Gateway of last resort is \\d' }] }, { command: 'ping 10.0.0.2', expect: [{ ping: 80 }, { contains: '!!!' }] }, { command: 'show ip interface brief', expect: [{ up: 'Gi0/1' }] }], t0);
    const text = C.checksToText(checks), back = C.checksFromText(text, t0, checks); expect(back.errors).toEqual([]); expect(back.checks).toEqual(checks);
    const bad = C.checksFromText('  ping: 80\nshow run\n  colour: blue', t0); expect(bad.errors).toEqual(['Line 1: put the command first, then what its output must show.', 'Line 3: "colour: blue" is not one of contains, not contains, matches, ping, up, vlan or route.', '"show run" has nothing to check yet.']); expect(bad.checks).toEqual([]);
  });
});

describe('practice reminder slots', () => {
  it('decides each slot once a day, skips slots passed while closed, and starts again the next day', () => {
    const r = withSkill(2), at = (h: number, m = 0, day = 9) => new Date(2026, 11, day, h, m).getTime(), base = { enabled: true, pausedDay: null, sessionActive: false };
    let s = C.practiceReminderStep(undefined, r.c.book(), { ...base, now: at(13, 59) }); expect(s.skipped?.why).toBe('missed'); // 8 and 11 passed before the app ran
    s = C.practiceReminderStep(s.state, r.c.book(), { ...base, now: at(14, 0) }); expect(s.send?.skill).toBe('CCNA labs');
    s = C.practiceReminderStep(s.state, r.c.book(), { ...base, now: at(14, 0, ) + 1000 }); expect(s.send).toBeNull(); expect(s.skipped).toBeNull(); // once per slot
    s = C.practiceReminderStep(s.state, r.c.book(), { ...base, now: at(16, 59) }); s = C.practiceReminderStep(s.state, r.c.book(), { ...base, now: at(17, 0), sessionActive: true }); expect(s.skipped?.why).toBe('session-active');
    s = C.practiceReminderStep(s.state, r.c.book(), { ...base, now: at(20, 5) }); expect(s.send).toBeNull(); expect(s.skipped?.why).toBe('missed'); // away for three hours, back 5 minutes after the slot
    s = C.practiceReminderStep(s.state, r.c.book(), { ...base, now: at(7, 59, 10) }); s = C.practiceReminderStep(s.state, r.c.book(), { ...base, now: at(8, 0, 10), enabled: false }); expect(s.skipped?.why).toBe('disabled');
  });
});

describe('syncing the book', () => {
  it('keeps the newest of each skill and task, deletions included; a task counts once; a spent unlock stays spent', () => {
    const a = withSkill(), b = withSkill(); const t = addTask(a, { title: 'Lab', checks: [{ command: 'x', expect: [{ contains: 'y' }] }] });
    b.c.d.practiceBook = C.mergePracticeBook(b.c.book(), a.c.book()); b.now.t = t0 + 10;
    b.c.editBook((bk, now) => { bk.skills.find(s => s.id === 'ccna')!.name = 'CCNA'; bk.skills.find(s => s.id === 'ccna')!.at = now; });
    a.now.t = t0 + 20; a.c.editBook((bk, now) => { const x = bk.tasks.find(y => y.id === t.id)!; x.deleted = true; x.at = now; });
    const m = C.mergePracticeBook(a.c.book(), b.c.book()); expect(m.skills.find(s => s.id === 'ccna')!.name).toBe('CCNA'); expect(m.tasks.find(x => x.id === t.id)!.deleted).toBe(true);
    const d1 = { id: 'd1', skillId: 'ccna', taskId: 'T', at: t0 + 5, how: 'checks' as const }, d2 = { id: 'd2', skillId: 'ccna', taskId: 'T', at: t0 + 1, how: 'checks' as const, unlockUsed: true };
    const m2 = C.mergePracticeBook({ ...C.emptyPracticeBook(), done: [d1] }, { ...C.emptyPracticeBook(), done: [d2] }); expect(m2.done).toEqual([{ ...d2 }]);
    const m3 = C.mergePracticeBook({ ...C.emptyPracticeBook(), done: [d2] }, { ...C.emptyPracticeBook(), done: [{ ...d2, unlockUsed: undefined }] }); expect(m3.done[0].unlockUsed).toBe(true);
    expect(C.SYNC_KEYS).toContain('practiceBook');
  });
  it('a book from before skills existed gets a General skill holding the previously selected tools', () => {
    const b = C.normalizeBook(undefined, t0, ['vscode', 'gns3']); expect(b.skills).toEqual([expect.objectContaining({ id: 'general', name: 'General', toolIds: ['vscode', 'gns3'], weeklyGoal: null })]);
  });
});

describe('Labs from your material', () => {
  it('builds a prompt with the material for one big lab or a series, Packet Tracer friendly, CCNA v2.0 with v1.1', () => {
    const chunks = [{ label: 'p1', text: 'VLANs and trunks: 802.1Q tagging between switches.' }, { label: 'p2', text: 'OSPF single area.' }];
    const big = C.labsPrompt({ name: 'CCNA notes', chunks, format: 'networking', kind: 'big' }).text;
    expect(big).toMatch(/ONE BIG LAB/); expect(big).toMatch(/v2\.0 topics, also using v1\.1/); expect(big).toMatch(/Packet Tracer/); expect(big).toMatch(/802\.1Q tagging/); expect(big).toMatch(/"topology"/); expect(big).not.toMatch(/focusTasks/);
    const series = C.labsPrompt({ name: 'CCNA notes', chunks, format: 'networking', kind: 'series' }).text;
    expect(series).toMatch(/A SERIES OF LABS/); expect(series).toMatch(/Do not repeat/); expect(series).toMatch(/"focusTasks": 1, "tasks"/);
    const code = C.labsPrompt({ name: 'JS', chunks, format: 'code', kind: 'series' }).text; expect(code).toMatch(/A SERIES OF EXERCISES/); expect(code).not.toMatch(/Packet Tracer/);
    const long = C.labsPrompt({ name: 'x', chunks: [{ label: 'a', text: 'word '.repeat(10_000) }], format: 'networking', kind: 'big' }); expect(long.truncated).toBe(true);
  });
  it('a pasted series becomes several tasks; topology and starting configuration go into the notes', () => {
    const lab = (n: number) => ({ title: `Lab ${n}`, notes: 'Hint', topology: { devices: ['R1 (2911)', 'SW1 (2960)'], links: [['R1 G0/0', 'SW1 G0/1']], addressing: ['R1 G0/0 10.0.0.1/24'] }, start: n > 1 ? 'vlan 10' : '', steps: ['do it'], checks: [{ command: 'show vlan brief', expect: [{ vlan: 10 }] }] });
    const pack = '```json\n' + JSON.stringify({ focusTasks: 1, tasks: [lab(1), lab(2)] }) + '\n```';
    const list = C.parseTasksText(pack, 1); expect(list).toHaveLength(2); expect(list[0].task.notes).toMatch(/Topology\nDevices:\n- R1 \(2911\)/); expect(list[0].task.notes).toMatch(/R1 G0\/0 <-> SW1 G0\/1/); expect(list[0].task.notes).not.toMatch(/Starting configuration/);
    expect(list[1].task.notes).toMatch(/Starting configuration \(paste this first\)\nvlan 10/); expect(list[1].detected.checks).toBe(1);
    expect(C.parseTasksText(JSON.stringify([lab(1), lab(2), lab(3)]), 1)).toHaveLength(3); // a bare JSON list
    expect(C.parseTasksText('Lab: Static routing\n1. Add a route', 1)).toHaveLength(1); // plain text: one task, as before
  });
});
