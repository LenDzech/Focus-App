// The phone's network access for the desktop link, through FocusLinkPlugin.java.
import { registerPlugin } from '@capacitor/core';
import type { Transport, Conn } from './phoneTunnel';

interface FocusLinkPlugin {
  discover(o: { port: number; payload: string; timeoutMs: number; alsoTo: string[] }): Promise<{ replies: { address: string; data: string }[] }>;
  open(o: { host: string; port: number; timeoutMs: number }): Promise<{ id: string }>;
  send(o: { id: string; line: string }): Promise<void>;
  close(o: { id: string }): Promise<void>;
  localNetworkStatus(): Promise<{ needed: boolean; granted: boolean }>;
  requestLocalNetwork(): Promise<{ granted: boolean }>;
  addListener(ev: 'line', f: (e: { id: string; line: string }) => void): Promise<{ remove(): void }>;
  addListener(ev: 'closed', f: (e: { id: string; reason: string }) => void): Promise<{ remove(): void }>;
}
export const FocusLink = registerPlugin<FocusLinkPlugin>('FocusLink');

/** One listener per event for all links, routed by link id (lines can arrive before open() has answered, so they wait briefly). */
const lineFns = new Map<string, (l: string) => void>(), closeFns = new Map<string, (w: string) => void>(), early = new Map<string, string[]>();
let wired: Promise<unknown> | null = null;
const wire = () => wired ??= Promise.all([
  FocusLink.addListener('line', e => { const f = lineFns.get(e.id); if (f) f(e.line); else { const q = early.get(e.id) ?? []; q.push(e.line); early.set(e.id, q); } }),
  FocusLink.addListener('closed', e => { const f = closeFns.get(e.id); lineFns.delete(e.id); closeFns.delete(e.id); early.delete(e.id); f?.(e.reason || 'closed'); }),
]);

export const nativeTransport: Transport = {
  async discover(port, payload, timeoutMs, alsoTo = []) { return (await FocusLink.discover({ port, payload, timeoutMs, alsoTo })).replies; },
  async connect(host, port, timeoutMs, onLine, onClose): Promise<Conn> {
    await wire(); const { id } = await FocusLink.open({ host, port, timeoutMs });
    lineFns.set(id, onLine); closeFns.set(id, onClose); for (const l of early.get(id) ?? []) onLine(l); early.delete(id);
    return { send: line => { FocusLink.send({ id, line }).catch(() => { /* the closed event reports it */ }); }, close: () => { FocusLink.close({ id }).catch(() => {}); } };
  },
};
/** Asks for the local network permission where Android requires it (Android 17 and newer). */
export async function ensureLocalNetwork(): Promise<boolean> { try { const s = await FocusLink.localNetworkStatus(); return s.granted || (await FocusLink.requestLocalNetwork()).granted; } catch { return true; /* older app shells and tests */ } }
