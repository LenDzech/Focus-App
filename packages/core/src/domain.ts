/** Accepts "https://www.Example.com:8080/path" or "example.com"; returns the bare host or null if not a valid domain name. */
export function normalizeDomain(input: string): string | null {
  let s = input.trim().toLowerCase(); if (!s) return null;
  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, '').split(/[/?#]/)[0].replace(/^[^@]*@/, '').replace(/:\d+$/, '').replace(/\.$/, '');
  return /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/.test(s) ? s : null;
}
