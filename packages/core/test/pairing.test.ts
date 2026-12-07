import { describe, it, expect } from 'vitest';
import { newPairCode, normalizePairCode, formatPairCode, pairQrText, parsePairQr, isLocalAddress, linkKeys, pairSecret, makeHello, checkHello, makeHere, checkHere, LinkCipher, fromB64, randomB64, PAIR_CODE_ALPHABET } from '../src/pairing';

describe('pairing codes', () => {
  it('are 20 characters from the unambiguous alphabet, and differ every time', () => {
    const a = newPairCode(), b = newPairCode(); expect(a).toMatch(/^[0-9A-HJKMNP-TV-Z]{20}$/); expect(a).not.toBe(b);
    const seen = new Set<string>(); for (let i = 0; i < 400; i++) for (const ch of newPairCode()) seen.add(ch); expect(seen.size).toBe(PAIR_CODE_ALPHABET.length); // every symbol used
  });
  it('accept what people type: lower case, spaces, dashes, O for 0, I or L for 1; refuse anything else', () => {
    const c = '7K3Q0M1ZXW9R2T4V8B5N'; expect(normalizePairCode(formatPairCode(c).toLowerCase())).toBe(c); expect(formatPairCode(c)).toBe('7K3Q-0M1Z-XW9R-2T4V-8B5N');
    expect(normalizePairCode('7k3q oM iz xw9r 2t4v 8b5n')).toBe(c); expect(normalizePairCode('7K3Q0M1ZXW9R2T4V8B5')).toBeNull(); expect(normalizePairCode('7K3Q0M1ZXW9R2T4V8B5U')).toBeNull();
  });
  it('travel in a QR code with the port and the desktop\'s local addresses only', () => {
    const t = pairQrText({ code: '7K3Q0M1ZXW9R2T4V8B5N', port: 47615, hosts: ['192.168.1.20', 'fe80::1%12'] }); expect(t).toBe('FOCUS1:7K3Q0M1ZXW9R2T4V8B5N:47615:192.168.1.20,fe80::1%12');
    expect(parsePairQr(t)).toEqual({ code: '7K3Q0M1ZXW9R2T4V8B5N', port: 47615, hosts: ['192.168.1.20', 'fe80::1%12'] });
    expect(parsePairQr('FOCUS1:7K3Q0M1ZXW9R2T4V8B5N:47615:8.8.8.8,10.0.0.5')!.hosts).toEqual(['10.0.0.5']); // never sends the phone off the local network
    expect(parsePairQr('https://example.com')).toBeNull(); expect(parsePairQr('FOCUS1:7K3Q0M1ZXW9R2T4V8B5N:99999:')).toBeNull();
  });
  it('local addresses: private, link-local and loopback only', () => {
    for (const a of ['10.1.2.3', '172.16.0.9', '172.31.255.1', '192.168.0.4', '169.254.3.3', '127.0.0.1', '::ffff:192.168.1.7', 'fd12:3456::1', 'fe80::abcd', '::1']) expect(isLocalAddress(a), a).toBe(true);
    for (const a of ['8.8.8.8', '172.32.0.1', '192.169.0.1', '100.64.0.1', '2001:db8::1', 'example.com', '300.1.1.1']) expect(isLocalAddress(a), a).toBe(false);
  });
});

describe('finding each other', () => {
  it('a desktop answers only a hello made with its own key, and the phone accepts only that answer', async () => {
    const k = await linkKeys(pairSecret('7K3Q0M1ZXW9R2T4V8B5N')), other = await linkKeys(pairSecret('8K3Q0M1ZXW9R2T4V8B5N'));
    const hello = await makeHello(k); expect(await checkHello(k, hello)).toBe(true); expect(await checkHello(other, hello)).toBe(false);
    expect(await checkHello(k, { ...hello, n: randomB64(16) })).toBe(false); expect(await checkHello(k, 'junk')).toBe(false);
    const here = await makeHere(k, hello, 47615, 'Desk'); expect(await checkHere(k, hello, here)).toBe(true);
    expect(await checkHere(k, hello, { ...here, port: 1234 })).toBe(false); expect(await checkHere(other, hello, here)).toBe(false);
    expect(await checkHere(k, await makeHello(k), here)).toBe(false); // an answer to a different hello
  });
});

describe('the encrypted link', () => {
  it('carries messages both ways, in order, and refuses replays, reordering, reflection, tampering and other keys', async () => {
    const secret = fromB64(randomB64(32)), k = await linkKeys(secret), ch = randomB64(16);
    const phone = new LinkCipher(k, 'phone-0123456789abcdef', ch, 'p2d'), desk = new LinkCipher(k, 'phone-0123456789abcdef', ch, 'd2p');
    const f1 = await phone.seal({ type: 'hello', browser: 'Android phone' }), f2 = await phone.seal({ type: 'sync', state: { a: 1 } });
    expect(f1.ct).not.toContain('hello'); expect(await desk.open(f1)).toEqual({ type: 'hello', browser: 'Android phone' });
    await expect(desk.open(f1)).rejects.toThrow(); // replayed
    expect(await desk.open(f2)).toEqual({ type: 'sync', state: { a: 1 } });
    const r1 = await desk.seal({ type: 'state' }); expect(await phone.open(r1)).toEqual({ type: 'state' });
    const p3 = await phone.seal({ n: 3 }), p4 = await phone.seal({ n: 4 }); await expect(desk.open(p4)).rejects.toThrow(); // out of order
    const back = await desk.seal({ x: 1 }); await expect(desk.open(back as any)).rejects.toThrow(); // its own frame reflected back
    const bad = { ...p3, ct: p3.ct.slice(0, -4) + (p3.ct.endsWith('AAAA') ? 'BBBB' : 'AAAA') }; await expect(desk.open(bad)).rejects.toThrow(); // changed in transit
    const otherKey = new LinkCipher(await linkKeys(fromB64(randomB64(32))), 'phone-0123456789abcdef', ch, 'd2p'); await expect(otherKey.open(await new LinkCipher(k, 'phone-0123456789abcdef', ch, 'p2d').seal({}))).rejects.toThrow();
    const otherChallenge = new LinkCipher(k, 'phone-0123456789abcdef', randomB64(16), 'd2p'); await expect(otherChallenge.open(await new LinkCipher(k, 'phone-0123456789abcdef', ch, 'p2d').seal({}))).rejects.toThrow(); // an earlier connection's frame
  });
});
