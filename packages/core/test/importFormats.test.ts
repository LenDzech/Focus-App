import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import * as C from '../src';
const norm = (x: any) => C.validateQuestionInput(C.normalizeQuestionInput(x));
describe('importing quiz files from other tools', () => {
  it('reads the question/answerOptions/isCorrect layout', () => {
    const data = JSON.parse(readFileSync(new URL('./fixtures/answerOptions-quiz.json', import.meta.url), 'utf8'));
    const list = C.questionListFrom(data) as any[]; expect(list).toHaveLength(10);
    const out = list.map(norm); expect(out.every(r => r.ok)).toBe(true);
    const q2 = (out[1] as any).value; expect(q2.type).toBe('mc'); expect(q2.answer).toBe(3); expect(q2.prompt).toMatch(/IPv6 introduced/);
    expect(q2.explanation).toMatch(/2\^32/); expect(q2.explanation).not.toMatch(/\$/); expect(q2.explanation).toMatch(/Hint:/);
    expect((out[2] as any).value.options[0]).toBe('2^128 unique addresses, calculating to a 39-digit number.');
  });
  it('reads letters, option text, indexes, wrappers and short answers', () => {
    expect(norm({ question: 'Which layer is IP?', choices: ['Transport', 'Network'], correctAnswer: 'B' })).toMatchObject({ ok: true, value: { answer: 1 } });
    expect(norm({ q: 'Which layer is TCP?', options: ['Transport', 'Network'], answer: 'Transport' })).toMatchObject({ ok: true, value: { answer: 0 } });
    expect(norm({ text: 'Port of HTTPS?', choices: [{ label: '80' }, { label: '443', correct: true }] })).toMatchObject({ ok: true, value: { answer: 1 } });
    expect(norm({ question: 'Port of SSH?', answer: '22' })).toMatchObject({ ok: true, value: { type: 'short', answers: ['22'] } });
    expect(C.questionListFrom({ quiz: [{ question: 'x' }] })).toHaveLength(1);
    expect(norm({ type: 'mc', prompt: 'What is TCP?', options: ['a', 'b'], answer: 1 }).ok).toBe(true);
  });
  it('still refuses questions it cannot grade, with a clear reason', () => {
    expect(norm({ question: 'Pick one', answerOptions: [{ text: 'a', isCorrect: true }, { text: 'b', isCorrect: true }] })).toMatchObject({ ok: false, error: /more than one/i });
    expect(norm({ question: 'Pick one', options: ['a', 'b'] })).toMatchObject({ ok: false, error: /out of range/ });
    expect(norm({ foo: 'bar' })).toMatchObject({ ok: false, error: /No question text/ });
  });
});
