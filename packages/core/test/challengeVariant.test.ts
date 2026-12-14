import { describe, it, expect } from 'vitest';
import * as C from '../src';

const MATH = { kind: 'math' as const, title: 'Usable hosts in a /27', prompt: 'How many usable host addresses are in a /27 network? Give just the number.', spec: { grading: 'answer' as const, answers: ['30'] } };
const NET = { kind: 'networking' as const, title: 'Sales VLAN', prompt: 'Create VLAN 10 named Sales on the switch and assign Fa0/1 to it, then paste show vlan brief.', spec: { grading: 'match' as const, patterns: ['10   Sales'] } };
const CODE = { kind: 'code' as const, title: 'Add numbers', prompt: 'Write add(a, b) that returns the sum of two numbers a and b, for any numbers.', spec: { grading: 'code' as const, language: 'javascript' as const, fn: 'add', starter: 'function add(a, b) {}', cases: [{ args: [1, 2], expected: 3 }, { args: [2, 2], expected: 4 }] } };
const wrap = (variant: object, working = 'A /26 leaves 6 host bits: 2^6 - 2 = 62.') => 'Here you go:\n```json\n' + JSON.stringify({ variant, working }) + '\n```';
const t0 = Date.UTC(2026, 11, 14, 12);

describe('make a variant (any chatbot, no AI in the app)', () => {
  it('the prompt has the original challenge, the material, and asks for the same skill with different details inside the material, with working', () => {
    const p = C.chatbotVariantPrompt({ name: 'Subnetting', chunks: [{ label: 'p1', text: 'A /27 has 32 addresses, 30 usable.' } as any], original: MATH });
    expect(p.text).toContain('"answers":["30"]'); expect(p.text).toContain('Stay strictly inside the material'); expect(p.text).toContain('"working"'); expect(p.text).toContain('A /27 has 32 addresses'); expect(p.text).toContain('use only this kind: math'); expect(p.text).not.toContain('Write exactly');
  });
  it('a valid variant is read with its working; the same answer, lines or tests are refused; broken answers give a clear error', () => {
    const v = C.parseVariant(wrap({ kind: 'math', title: 'Usable hosts in a /26', prompt: 'How many usable host addresses are in a /26 network? Give just the number.', answers: ['62'] }), MATH, 'Subnetting');
    expect(v.challenge.spec).toEqual({ grading: 'answer', answers: ['62'] }); expect(v.working).toMatch(/2\^6/);
    expect(() => C.parseVariant(wrap({ kind: 'math', title: 'Hosts again', prompt: 'How many usable hosts does a /27 subnet have? Answer with the number only.', answers: ['30'] }), MATH, 's')).toThrow(/same answer/);
    expect(() => C.parseVariant(wrap({ kind: 'networking', title: 'HR VLAN', prompt: 'Create VLAN 10 named Sales on switch 2 and assign Fa0/2 to it, then paste show vlan brief.', patterns: ['10   Sales'] }), NET, 's')).toThrow(/same output lines/);
    expect(C.parseVariant(wrap({ kind: 'networking', title: 'HR VLAN', prompt: 'Create VLAN 30 named HR on the switch and assign Fa0/5 to it, then paste show vlan brief.', patterns: ['30   HR'] }), NET, 's').challenge.title).toBe('HR VLAN');
    expect(() => C.parseVariant(wrap({ ...CODE, cases: CODE.spec.cases, language: 'javascript', fn: 'add', prompt: 'Write add(a, b) that returns the total of two numbers, including negative ones.' }), CODE, 's')).toThrow(/same test cases/);
    expect(() => C.parseVariant(wrap({ kind: 'code', title: 'Larger', prompt: 'Write max2(a, b) that returns the larger of two numbers a and b.', language: 'javascript', fn: 'max2', cases: [{ args: [1, 2], expected: 2 }, { args: [5, 3], expected: 5 }] }), MATH, 's')).toThrow(/must be a math challenge/);
    expect(() => C.parseVariant('Sorry, I can\'t do that.', MATH, 's')).toThrow(/could not find a variant/); expect(() => C.parseVariant('', MATH, 's')).toThrow(/Paste the chatbot/);
    expect(() => C.parseVariant(wrap({ kind: 'math', title: 'x', prompt: 'short', answers: [] }), MATH, 's')).toThrow(/can't be used/);
    expect(C.parseVariant(wrap({ ...{ kind: 'math', prompt: 'How many usable host addresses are in a /28 network? Give just the number.', answers: ['14'] }, title: 'Usable hosts in a /27' }), MATH, 's').challenge.title).toBe('Usable hosts in a /27 (variant)');
  });
});

describe('challenge reminder (hourly, 8 AM to 8 PM)', () => {
  const at = (h: number, m = 0, d = 14) => new Date(2026, 11, d, h, m).getTime(), W = { inSet: 0, ready: 4 }, base = { enabled: true, pausedDay: null, focusActive: false, waiting: W };
  it('every hour while challenges wait; none during focus, when paused, outside 8-20, when nothing waits, or for an hour missed while closed', () => {
    let s = C.challengeReminderStep(undefined, { ...base, now: at(7, 59) }); expect(s.send).toBeNull();
    s = C.challengeReminderStep(s.state, { ...base, now: at(8, 0) }); expect(s.send).toEqual({ title: 'Challenges are waiting', body: '4 new challenges are ready for you.' });
    s = C.challengeReminderStep(s.state, { ...base, now: at(8, 30) }); expect(s.send).toBeNull();
    s = C.challengeReminderStep(s.state, { ...base, now: at(8, 59) }); s = C.challengeReminderStep(s.state, { ...base, now: at(9, 0), waiting: { inSet: 2, ready: 4 } }); expect(s.send?.body).toBe('You have 2 challenges left in the set you started.');
    s = C.challengeReminderStep(s.state, { ...base, now: at(9, 59) }); s = C.challengeReminderStep(s.state, { ...base, now: at(10, 0), focusActive: true }); expect(s.skipped).toBe('focus');
    s = C.challengeReminderStep(s.state, { ...base, now: at(10, 59) }); s = C.challengeReminderStep(s.state, { ...base, now: at(11, 0), waiting: { inSet: 0, ready: 0 } }); expect(s.skipped).toBe('nothing-waiting');
    s = C.challengeReminderStep(s.state, { ...base, now: at(14, 20) }); expect(s.skipped).toBe('missed'); // the app was closed from 11 to 14:20
    s = C.challengeReminderStep(s.state, { ...base, now: at(14, 59) }); s = C.challengeReminderStep(s.state, { ...base, now: at(15, 0), pausedDay: C.localClock(at(15), undefined).day }); expect(s.skipped).toBe('paused');
    s = C.challengeReminderStep(s.state, { ...base, now: at(19, 59) }); s = C.challengeReminderStep(s.state, { ...base, now: at(20, 0) }); expect(s.send).not.toBeNull();
    s = C.challengeReminderStep(s.state, { ...base, now: at(21, 0) }); expect(s.send).toBeNull(); s = C.challengeReminderStep(s.state, { ...base, now: at(23, 0) }); expect(s.send).toBeNull();
    s = C.challengeReminderStep(s.state, { ...base, now: at(7, 59, 15) }); s = C.challengeReminderStep(s.state, { ...base, now: at(8, 0, 15), enabled: false }); expect(s.skipped).toBe('off');
  });
});
