// Scans a QR code with the phone's back camera: the browser's own BarcodeDetector where the WebView has it, jsQR otherwise.
import jsQR from 'jsqr';

export interface Scan { result: Promise<string>; stop(): void }
export function scanQr(video: HTMLVideoElement): Scan {
  let stream: MediaStream | null = null, stopped = false, timer: ReturnType<typeof setTimeout> | null = null;
  const stop = () => { stopped = true; if (timer) clearTimeout(timer); stream?.getTracks().forEach(t => t.stop()); video.srcObject = null; };
  const result = (async () => {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    if (stopped) { stop(); throw new Error('stopped'); }
    video.srcObject = stream; video.setAttribute('playsinline', ''); video.muted = true; await video.play();
    const BD = (window as any).BarcodeDetector; let detector: any = null;
    try { if (BD && (await BD.getSupportedFormats?.())?.includes('qr_code')) detector = new BD({ formats: ['qr_code'] }); } catch { detector = null; }
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    return await new Promise<string>((resolve, reject) => {
      const look = async () => {
        if (stopped) return reject(new Error('stopped'));
        try {
          if (video.readyState >= 2 && video.videoWidth) {
            if (detector) { const codes = await detector.detect(video); if (codes?.[0]?.rawValue) return resolve(codes[0].rawValue); }
            else { const w = Math.min(960, video.videoWidth), h = Math.round(w * video.videoHeight / video.videoWidth); canvas.width = w; canvas.height = h; ctx.drawImage(video, 0, 0, w, h);
              const code = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'dontInvert' }); if (code?.data) return resolve(code.data); }
          }
        } catch { /* keep looking */ }
        timer = setTimeout(look, 180);
      };
      look();
    });
  })();
  result.finally(stop).catch(() => {});
  return { result, stop };
}
