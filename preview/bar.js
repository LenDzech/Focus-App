// Preview controls: a small floating panel on every preview page. Not part of the app.
{
  const ctx = document.currentScript?.dataset.ctx || 'desktop';
  const css = `
.pv-fab{position:fixed;right:max(16px,env(safe-area-inset-right,0px));bottom:max(16px,env(safe-area-inset-bottom,0px));z-index:2147483000;font:14px/1.4 "Plus Jakarta Sans",system-ui,"Segoe UI",Ubuntu,sans-serif}
.pv-fab>button.pv-open{min-height:44px;padding:0 18px;border-radius:999px;border:0;background:#22242A;color:#fff;font:600 14px/1 inherit;box-shadow:0 4px 14px rgba(29,31,36,.25);cursor:pointer}
.pv-panel{position:absolute;right:0;bottom:56px;width:min(340px,calc(100vw - 32px));max-height:calc(100vh - 96px);overflow:auto;background:#fff;color:#22242A;border:1px solid #E3E5EB;border-radius:16px;padding:14px;box-shadow:0 10px 30px rgba(29,31,36,.18)}
.pv-panel h2{font-size:15px;margin:0 0 2px}.pv-panel p{margin:0 0 10px;color:#5F6472;font-size:13px}
.pv-panel nav{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:12px}
.pv-panel nav a{display:block;padding:9px 10px;border-radius:10px;background:#EEF0F4;color:#22242A;text-decoration:none;font-weight:600;font-size:13px}
.pv-panel nav a[aria-current=page]{background:#22242A;color:#fff}
.pv-panel label{display:block;font-weight:600;font-size:13px;margin:8px 0 4px}
.pv-panel select,.pv-panel input{width:100%;font:16px system-ui,sans-serif;padding:8px 10px;border:1px solid #CDD1DA;border-radius:10px;background:#fff;color:#22242A}
.pv-row{display:flex;gap:6px}.pv-row input{flex:1}
.pv-panel button.pv-b{min-height:40px;padding:0 14px;border-radius:10px;border:1px solid #CDD1DA;background:#fff;color:#22242A;font:600 13px system-ui,sans-serif;cursor:pointer}
.pv-panel .pv-msg{min-height:1.2em;margin:6px 0 0;color:#22242A}
.pv-panel details{margin-top:12px;font-size:13px;color:#5F6472}.pv-panel summary{cursor:pointer;font-weight:600;color:#22242A}
.pv-panel ul{margin:6px 0 0;padding-left:18px}
.pv-foot{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:12px}
.pv-toast{position:fixed;left:16px;bottom:16px;z-index:2147483001;max-width:min(360px,calc(100vw - 32px));background:#22242A;color:#fff;border-radius:12px;padding:10px 14px;box-shadow:0 6px 20px rgba(0,0,0,.25);font:14px/1.4 system-ui,sans-serif;display:grid;gap:2px}
html.pv-popup{background:#E7E9EF;min-height:100%}html.pv-popup body{margin:24px auto;border-radius:14px;box-shadow:0 8px 28px rgba(29,31,36,.14);overflow:hidden}
html.pv-widget{background:#E7E9EF;min-height:100%}html.pv-widget body{width:300px;height:210px;margin:32px auto;border-radius:18px;box-shadow:0 8px 28px rgba(29,31,36,.14)}html.pv-widget.is-mini body{width:216px;height:56px;border-radius:999px}
@media (prefers-color-scheme:dark){.pv-panel{background:#20232B;color:#F3F4F7;border-color:#2E333F}.pv-panel h2,.pv-panel summary,.pv-panel .pv-msg{color:#F3F4F7}.pv-panel p,.pv-panel details{color:#A9AFBD}
.pv-panel nav a{background:#2F3440;color:#F3F4F7}.pv-panel nav a[aria-current=page]{background:#F3F4F7;color:#22242A}
.pv-panel select,.pv-panel input,.pv-panel button.pv-b{background:#181A20;color:#F3F4F7;border-color:#3A4050}.pv-fab>button.pv-open{background:#F3F4F7;color:#22242A}
html.pv-popup,html.pv-widget{background:#111216}}`;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
  if (ctx === 'ext-popup') document.documentElement.classList.add('pv-popup'); if (ctx === 'widget') document.documentElement.classList.add('pv-widget');
  const pages = [['desktop', '../app/main.html', 'Desktop app'], ['widget', '../app/widget.html', 'Floating widget'], ['ext-popup', '../ext/popup.html', 'Extension popup'], ['ext-app', '../ext/app.html', 'Extension page']];
  const isExt = ctx.startsWith('ext');
  const box = document.createElement('div'); box.className = 'pv-fab';
  box.innerHTML = `<div class="pv-panel" id="pv-panel" role="dialog" aria-label="Preview controls" hidden>
  <h2>Focus preview</h2><p>Sample data, saved only in this browser. ${isExt ? 'The desktop app is treated as closed, so the extension works on its own.' : 'The real app logic runs here; system signals are simulated.'}</p>
  <nav aria-label="Preview pages">${pages.map(([k, h, t]) => `<a href="${h}"${k === ctx ? ' aria-current="page"' : ''}>${t}</a>`).join('')}</nav>
  ${isExt ? `<form id="pv-visit"><label for="pv-site">Visit a site in this browser</label><div class="pv-row"><input id="pv-site" placeholder="youtube.com" autocomplete="off" /><button class="pv-b" type="submit">Go</button></div><p class="pv-msg" id="pv-msg" role="status"></p></form>`
    : `<label for="pv-win">Window in front (simulated)</label><select id="pv-win"><option value="vscode">VS Code: subnet.js</option><option value="packettracer">Cisco Packet Tracer: OSPF lab</option><option value="browser">Chrome: YouTube cat videos</option><option value="none">Away from the computer</option></select>
  <p class="pv-msg">Practice sessions count time in the tool in front. Screen checks read this window's text.</p>`}
  <details><summary>What only the installed app does</summary><ul><li>Blocking sites in your real browser and system notifications</li><li>Tray icon, autostart and the always-on-top widget</li><li>Reading PDF, Word and images (OCR)</li><li>Calling an AI service, running Python, real screen captures</li></ul></details>
  <div class="pv-foot"><button class="pv-b" id="pv-reset" type="button">Reset sample data</button><button class="pv-b" id="pv-close" type="button">Close</button></div></div>
  <button class="pv-open" id="pv-open" type="button" aria-expanded="false" aria-controls="pv-panel">Preview</button>`;
  const mount = () => { document.body.appendChild(box);
    const panel = box.querySelector('#pv-panel'), open = box.querySelector('#pv-open');
    const show = v => { panel.hidden = !v; open.setAttribute('aria-expanded', String(v)); open.textContent = v ? 'Hide' : 'Preview'; };
    open.addEventListener('click', () => show(panel.hidden)); box.querySelector('#pv-close').addEventListener('click', () => { show(false); open.focus(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !panel.hidden) { show(false); open.focus(); } });
    let armed = false; const reset = box.querySelector('#pv-reset');
    reset.addEventListener('click', () => { if (!armed) { armed = true; reset.textContent = 'Click again to reset'; setTimeout(() => { armed = false; reset.textContent = 'Reset sample data'; }, 4000); return; } window.__previewReset?.(); });
    const win = box.querySelector('#pv-win'); if (win) { try { win.value = localStorage.getItem('focus-preview-window') || 'vscode'; } catch {} win.addEventListener('change', () => { try { localStorage.setItem('focus-preview-window', win.value); } catch {} }); }
    const form = box.querySelector('#pv-visit'); if (form) form.addEventListener('submit', async e => { e.preventDefault(); box.querySelector('#pv-msg').textContent = await window.__previewVisit(box.querySelector('#pv-site').value); });
    let seen = false; try { seen = !!sessionStorage.getItem('pv-seen'); sessionStorage.setItem('pv-seen', '1'); } catch {} if (!seen) show(true);
  };
  if (document.body) mount(); else addEventListener('DOMContentLoaded', mount);
}
