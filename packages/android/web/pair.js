// Settings > Desktop app sync on the phone: pair by scanning the QR code or typing the code, see the link, forget the computer.
(() => {
  const $ = id => document.getElementById(id), box = $('pairUi'); if (!box || !window.focusPhone) return;
  const P = window.focusPhone; let scan = null, busy = false;
  const msg = (t, err) => { $('pairMsg').textContent = t || ''; $('pairMsg').className = err ? 'err' : 'muted'; };
  const setBusy = b => { busy = b; ['pairScan', 'pairTypeGo', 'pairForget'].forEach(id => { if ($(id)) $(id).disabled = b; }); };
  function render() {
    const p = P.pairing(); $('pairNone').hidden = !!p; $('pairDone').hidden = !p;
    if (p) $('pairName').textContent = p.desktopName;
  }
  async function doPair(text) {
    if (busy) return; setBusy(true); msg('Looking for your computer on this Wi-Fi…');
    try { const name = await P.pair(text); msg(`Paired with ${name}. Syncing now.`); $('pairCode').value = ''; $('pairType').hidden = true; }
    catch (e) { msg(e.message || String(e), true); }
    finally { setBusy(false); render(); }
  }
  function closeScan() { scan?.stop(); scan = null; $('scanSheet').hidden = true; $('pairScan').focus(); }
  $('pairScan').addEventListener('click', async () => {
    msg(''); $('scanSheet').hidden = false; $('scanHint').textContent = 'Point the camera at the QR code in Focus on your computer (Settings > Phone sync > Pair a phone).';
    try { scan = P.scan($('scanVideo')); const text = await scan.result; closeScan(); await doPair(text); }
    catch (e) { if (scan) { closeScan(); msg(/Permission|NotAllowed/i.test(String(e?.name || e?.message)) ? 'Focus needs camera access to scan. Allow it, or type the code instead.' : `The camera could not start (${e?.message || e}). Type the code instead.`, true); } }
  });
  $('scanCancel').addEventListener('click', closeScan);
  $('pairTypeOpen').addEventListener('click', () => { $('pairType').hidden = false; $('pairCode').focus(); });
  $('pairTypeGo').addEventListener('click', () => doPair($('pairCode').value));
  $('pairCode').addEventListener('keydown', e => { if (e.key === 'Enter') doPair($('pairCode').value); });
  $('pairForget').addEventListener('click', async () => {
    if (!confirm('Stop syncing with this computer? Nothing is deleted on either device. You can pair again any time.')) return;
    setBusy(true); try { await P.forget(); msg('This phone no longer syncs with that computer.'); } finally { setBusy(false); render(); }
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && scan) closeScan(); });
  render(); window.addEventListener('pageshow', render);
})();
