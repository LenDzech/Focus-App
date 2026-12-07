import type * as C from '@focus/core';
export type FetchFn = typeof fetch;
const clip = (s: string) => s.replace(/\s+/g, ' ').slice(0, 200);
/** One request to a model. The API key is only ever placed in the request header and never appears in errors or logs. */
export async function callModel(cfg: C.ProviderConfig, apiKey: string | null, system: string, user: string, fetchFn: FetchFn = fetch, timeoutMs = 120_000): Promise<string> {
  const base = cfg.baseUrl.replace(/\/+$/, ''), ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), timeoutMs);
  const anthropic = cfg.format === 'anthropic', url = anthropic ? `${base}/v1/messages` : `${base}/chat/completions`;
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (anthropic) { if (apiKey) headers['x-api-key'] = apiKey; headers['anthropic-version'] = '2023-06-01'; } else if (apiKey) headers.authorization = `Bearer ${apiKey}`;
  const body = anthropic ? { model: cfg.model, max_tokens: 4096, system, messages: [{ role: 'user', content: user }] } : { model: cfg.model, temperature: 0.4, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] };
  try {
    const res = await fetchFn(url, { method: 'POST', headers, body: JSON.stringify(body), signal: ctl.signal }); const text = await res.text();
    if (!res.ok) throw new Error(`The AI service answered ${res.status}${res.status === 401 || res.status === 403 ? ' (check the API key)' : res.status === 404 ? ' (check the address and model name)' : ''}: ${clip(text).replace(apiKey ?? '\u0000', '***')}`);
    let j: any; try { j = JSON.parse(text); } catch { throw new Error('The AI service returned something that is not JSON.'); }
    const out = anthropic ? (j.content ?? []).filter((b: any) => b.type === 'text').map((b: any) => b.text).join('') : j.choices?.[0]?.message?.content;
    if (typeof out !== 'string' || !out.trim()) throw new Error('The AI service returned an empty answer.'); return out;
  } catch (e: any) { throw new Error(e?.name === 'AbortError' ? 'The AI service took too long to answer.' : e.message?.startsWith('The AI service') ? e.message : `Could not reach the AI service: ${clip(String(e.cause?.code ?? e.message))}`); }
  finally { clearTimeout(timer); }
}
/** Finds models served on this computer (Ollama's tag list, or any OpenAI-compatible /models). Never leaves the loopback address. */
export async function detectLocalModels(baseUrl = 'http://127.0.0.1:11434', fetchFn: FetchFn = fetch): Promise<string[]> {
  const root = baseUrl.replace(/\/v1\/?$/, '').replace(/\/+$/, '');
  for (const [url, pick] of [[`${root}/api/tags`, (j: any) => (j.models ?? []).map((m: any) => m.name)], [`${root}/v1/models`, (j: any) => (j.data ?? []).map((m: any) => m.id)]] as const) {
    try { const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 2500); const r = await fetchFn(url, { signal: ctl.signal }); clearTimeout(t); if (r.ok) { const names: string[] = pick(await r.json()).filter(Boolean); if (names.length) return names; } } catch { /* try next */ }
  }
  return [];
}
