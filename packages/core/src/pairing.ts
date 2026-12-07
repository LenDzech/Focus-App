/**
 * Phone <-> desktop pairing and the encrypted Wi-Fi link (used by packages/desktop/src/phoneLink.ts and packages/android).
 *
 * Pairing: the desktop shows a one-time code (20 characters, about 100 bits), as text and inside a QR code. Both sides derive a
 * pairing key from it. Over a connection encrypted with that key, the desktop hands the phone a fresh random 256-bit key, which
 * every later connection uses; the code is then spent. Nothing about the code or keys ever leaves the two devices.
 *
 * Finding each other: the phone broadcasts a small "hello" on the local network with an HMAC under its key; only a desktop that
 * holds the same key answers (with its own HMAC), so neither side reveals anything to other devices.
 *
 * Link: newline-separated JSON over TCP. The desktop opens with a random challenge; every frame after that is AES-256-GCM with the
 * phone's id, the challenge, the direction and a running counter as associated data, so frames cannot be read, changed, replayed,
 * reordered or reflected. Inside, the phone speaks the same messages as the browser extension's native link.
 *
 * Uses Web Crypto, which exists in Node (desktop), the Android WebView and the test runner alike.
 */
export const PAIR_CODE_LENGTH = 20;
export const PAIR_CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // Crockford base32: no I, L, O, U
export const PAIR_CODE_TTL_MS = 10 * 60_000;
export const PAIR_TCP_PORT = 47615;
export const PAIR_UDP_PORT = 47616;
/** Largest frame either side accepts (a sync state with a big question bank fits comfortably). */
export const LINK_MAX_FRAME = 8_000_000;
const QR_PREFIX = 'FOCUS1';

const subtle = (): any => { const c = (globalThis as any).crypto; if (!c?.subtle) throw new Error('Web Crypto is not available'); return c.subtle; };
const rand = (n: number): Uint8Array => { const a = new Uint8Array(n); (globalThis as any).crypto.getRandomValues(a); return a; };
const enc = (s: string) => new TextEncoder().encode(s), dec = (b: ArrayBuffer | Uint8Array) => new TextDecoder().decode(b);
export const toB64 = (b: Uint8Array | ArrayBuffer): string => { const u = b instanceof Uint8Array ? b : new Uint8Array(b); let s = ''; for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]); return btoa(s); };
export const fromB64 = (s: string): Uint8Array => { const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };
export const randomB64 = (n: number) => toB64(rand(n));

/** A new one-time pairing code (unbiased: 32 symbols from 256-value bytes). */
export function newPairCode(): string { let s = ''; for (const b of rand(PAIR_CODE_LENGTH)) s += PAIR_CODE_ALPHABET[b & 31]; return s; }
/** Accepts what a person types: any case, spaces or dashes, and the usual look-alikes (O for 0, I and L for 1). Null if it cannot be a code. */
export function normalizePairCode(input: string): string | null {
  const s = input.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return s.length === PAIR_CODE_LENGTH && [...s].every(ch => PAIR_CODE_ALPHABET.includes(ch)) ? s : null;
}
/** For display: XXXX-XXXX-XXXX-XXXX-XXXX. */
export const formatPairCode = (code: string) => code.replace(/(.{4})(?=.)/g, '$1-');

export interface PairOffer { code: string; port: number; hosts: string[] }
/** The QR text: FOCUS1:<code>:<port>:<host>,<host>… (hosts are the desktop's local addresses, tried before broadcasting). */
export const pairQrText = (o: PairOffer) => `${QR_PREFIX}:${o.code}:${o.port}:${o.hosts.join(',')}`;
export function parsePairQr(text: string): PairOffer | null {
  const m = /^FOCUS1:([0-9A-Z]{20}):(\d{1,5}):([0-9A-Fa-f.:,%a-z]*)$/.exec(text.trim()); if (!m) return null;
  const code = normalizePairCode(m[1]), port = +m[2]; if (!code || port < 1 || port > 65535) return null;
  return { code, port, hosts: m[3] ? m[3].split(',').filter(h => isLocalAddress(h)).slice(0, 8) : [] };
}

/** True for addresses on a home or office network: private IPv4, link-local, loopback, and IPv6 unique-local or link-local. */
export function isLocalAddress(addr: string): boolean {
  const a = addr.replace(/^::ffff:/i, '').toLowerCase();
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(a);
  if (v4) { const [p, q] = [+v4[1], +v4[2]]; if ([+v4[1], +v4[2], +v4[3], +v4[4]].some(x => x > 255)) return false;
    return p === 10 || p === 127 || (p === 172 && q >= 16 && q <= 31) || (p === 192 && q === 168) || (p === 169 && q === 254); }
  if (a.includes(':')) return a === '::1' || /^f[cd][0-9a-f]{2}:/.test(a) || /^fe[89ab][0-9a-f]:/.test(a);
  return false;
}

async function hkdf(ikm: Uint8Array, salt: string, info: string): Promise<Uint8Array> {
  const base = await subtle().importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await subtle().deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: enc(salt), info: enc(info) }, base, 256));
}
/** The keys one secret gives: AES-GCM for the link, HMAC for finding each other. */
export interface LinkKeys { aes: any; mac: any }
export async function linkKeys(secret: Uint8Array): Promise<LinkKeys> {
  const aes = await subtle().importKey('raw', await hkdf(secret, 'focus-link-v1', 'aes'), 'AES-GCM', false, ['encrypt', 'decrypt']);
  const mac = await subtle().importKey('raw', await hkdf(secret, 'focus-link-v1', 'discover'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
  return { aes, mac };
}
/** The secret a pairing code stands for (both sides compute it from the code). */
export const pairSecret = (code: string): Uint8Array => enc(`focus-pair-code:${code}`);

const sign = async (k: LinkKeys, s: string) => toB64(await subtle().sign('HMAC', k.mac, enc(s)));
const verify = async (k: LinkKeys, s: string, mac: string) => { try { return await subtle().verify('HMAC', k.mac, fromB64(mac), enc(s)); } catch { return false; } };

export interface Hello { t: 'focus-hello'; v: 1; n: string; mac: string }
export interface Here { t: 'focus-here'; v: 1; n2: string; port: number; name: string; mac: string }
export async function makeHello(k: LinkKeys): Promise<Hello> { const n = randomB64(16); return { t: 'focus-hello', v: 1, n, mac: await sign(k, `hello|${n}`) }; }
export async function checkHello(k: LinkKeys, h: unknown): Promise<boolean> { const x = h as Hello; return !!x && x.t === 'focus-hello' && typeof x.n === 'string' && x.n.length < 64 && typeof x.mac === 'string' && verify(k, `hello|${x.n}`, x.mac); }
export async function makeHere(k: LinkKeys, hello: Hello, port: number, name: string): Promise<Here> { const n2 = randomB64(16); return { t: 'focus-here', v: 1, n2, port, name, mac: await sign(k, `here|${hello.n}|${n2}|${port}|${name}`) }; }
export async function checkHere(k: LinkKeys, hello: Hello, h: unknown): Promise<boolean> {
  const x = h as Here; return !!x && x.t === 'focus-here' && typeof x.n2 === 'string' && Number.isInteger(x.port) && x.port > 0 && x.port < 65536 && typeof x.name === 'string' && typeof x.mac === 'string' && verify(k, `here|${hello.n}|${x.n2}|${x.port}|${x.name}`, x.mac);
}

export type Direction = 'p2d' | 'd2p';
export interface Frame { id: string; iv: string; ct: string }
/** One side of an open link: seals what it sends and opens what it receives, each direction with its own counter. */
export class LinkCipher {
  private sent = 0; private got = 0;
  constructor(private keys: LinkKeys, readonly id: string, private challenge: string, private me: Direction) {}
  private aad(dir: Direction, n: number) { return enc(`focus-v1|${this.id}|${this.challenge}|${dir}|${n}`); }
  async seal(body: unknown): Promise<Frame> {
    const iv = rand(12), ct = await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: this.aad(this.me, this.sent++) }, this.keys.aes, enc(JSON.stringify(body)));
    return { id: this.id, iv: toB64(iv), ct: toB64(ct) };
  }
  /** Throws on anything that is not the next frame from the other side, sealed with this key. */
  async open(f: Frame): Promise<any> {
    if (!f || f.id !== this.id || typeof f.iv !== 'string' || typeof f.ct !== 'string') throw new Error('not a frame for this link');
    const other: Direction = this.me === 'p2d' ? 'd2p' : 'p2d';
    const pt = await subtle().decrypt({ name: 'AES-GCM', iv: fromB64(f.iv), additionalData: this.aad(other, this.got) }, this.keys.aes, fromB64(f.ct));
    this.got++; return JSON.parse(dec(pt));
  }
}
/** The id a pairing connection uses before the phone has a key of its own. */
export const PAIRING_ID = 'pair';
export interface PairRequest { kind: 'pair'; phoneId: string; name: string }
export interface PairGrant { kind: 'paired'; desktopId: string; desktopName: string; key: string }
export const validPhoneId = (s: unknown): s is string => typeof s === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(s);
