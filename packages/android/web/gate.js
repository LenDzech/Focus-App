// The gate page on the phone: apps are shown by name ("Instagram is blocked"), not by their internal key, and the routes that only work
// in the desktop app (challenges, "Prefer the desktop app?") are left out.
(() => {
  const DESKTOP_ONLY = /desktop app/i, tidy = () => document.querySelectorAll('#routes li').forEach(li => { if (DESKTOP_ONLY.test(li.textContent)) li.remove(); });
  new MutationObserver(tidy).observe(document.body, { subtree: true, childList: true }); tidy();
})();
(() => {
  const site = new URLSearchParams(location.search.split('&url=')[0]).get('site') || ''; if (!site.startsWith('app:') || !window.focusBlock) return;
  const fix = () => { const t = document.getElementById('title'), name = window.focusBlock.label(site); if (t && t.textContent.includes(site)) t.textContent = t.textContent.replace(site, name); document.title = `${name} · Focus`; };
  new MutationObserver(fix).observe(document.body, { subtree: true, childList: true, characterData: true }); window.__ready?.then(fix); fix();
})();
