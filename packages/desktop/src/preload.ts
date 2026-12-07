import { contextBridge, ipcRenderer } from 'electron';
contextBridge.exposeInMainWorld('focusApi', {
  getState: () => ipcRenderer.invoke('focus:state'),
  getCompat: () => ipcRenderer.invoke('focus:compat'),
  action: (name: string, arg?: unknown) => ipcRenderer.invoke('focus:action', name, arg),
  onOpen: (cb: (v: { view: string; site?: string }) => void) => { const h = (_: unknown, v: any) => cb(v); ipcRenderer.on('focus:open', h); return () => ipcRenderer.removeListener('focus:open', h); },
  onState: (cb: (s: unknown) => void) => { const h = (_: unknown, s: unknown) => cb(s); ipcRenderer.on('focus:state', h); return () => ipcRenderer.removeListener('focus:state', h); },
});
