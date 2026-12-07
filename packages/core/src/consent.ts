/** How the app talks to a model. Local = runs on this computer; cloud = anything else, which always needs consent. */
export interface ProviderConfig { kind: 'none' | 'local' | 'cloud'; format: 'openai' | 'anthropic'; baseUrl: string; model: string; label?: string }
export const defaultProvider = (): ProviderConfig => ({ kind: 'none', format: 'openai', baseUrl: '', model: '' });
export function hostOf(url: string): string { try { return new URL(url).host; } catch { return ''; } }
export function isLoopbackUrl(url: string): boolean { try { const h = new URL(url).hostname.replace(/^\[|\]$/g, ''); return h === 'localhost' || h === '::1' || /^127(\.\d{1,3}){3}$/.test(h); } catch { return false; } }
/** Addresses on a home or office network (10.x, 172.16-31.x, 192.168.x, *.local). Not this computer, so still treated as cloud for consent. */
export function isPrivateNetworkUrl(url: string): boolean { try { const h = new URL(url).hostname; return /^10(\.\d{1,3}){3}$/.test(h) || /^192\.168(\.\d{1,3}){2}$/.test(h) || /^172\.(1[6-9]|2\d|3[01])(\.\d{1,3}){2}$/.test(h) || h.endsWith('.local'); } catch { return false; } }
/** A provider marked "local" whose address is not this computer is treated as cloud. */
export const effectiveKind = (p: ProviderConfig): 'none' | 'local' | 'cloud' => (p.kind === 'none' ? 'none' : p.kind === 'local' && isLoopbackUrl(p.baseUrl) ? 'local' : 'cloud');
export const requiresConsent = (p: ProviderConfig) => effectiveKind(p) === 'cloud';
export interface ConsentRecord { at: number; materialHash: string; materialName: string; host: string; model: string; bytes: number; provider: 'local' | 'cloud' }
/** One consent covers one upload (or one typed topic) for one request to one host. */
export function assertConsent(p: ProviderConfig, consent: { materialHash: string; host: string } | null | undefined, materialHash: string) {
  if (effectiveKind(p) === 'none') throw new Error('No AI provider is selected. Enter questions yourself, or choose a provider first.');
  if (!requiresConsent(p)) return;
  if (!consent || consent.materialHash !== materialHash || consent.host !== hostOf(p.baseUrl)) throw new Error(`Consent is required before this is sent to ${hostOf(p.baseUrl) || 'the cloud provider'}.`);
}
