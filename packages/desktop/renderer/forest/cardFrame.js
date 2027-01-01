// The Today card's picture: the real valley with this month's trees, in that month's season.
import { mountForest } from './forest-valley.js';
const q = new URLSearchParams(location.search), season = ['winter', 'spring', 'summer', 'autumn'].includes(q.get('season')) ? q.get('season') : 'winter';
const forest = mountForest(document.getElementById('f'), { sessions: Math.min(300, Math.max(0, +q.get('n') || 0)), season, time: q.get('time') || 'clock', label: q.get('label') || 'Your forest this month' });
// The card asks for a still picture before it pauses this page (only one forest runs at a time).
addEventListener('message', (e) => { if (e.source !== parent || !e.data || e.data.type !== 'forest-snap') return; const cv = document.querySelector('#f > div')?.shadowRoot?.querySelector('canvas'); let url = ''; try { url = cv ? cv.toDataURL('image/jpeg', 0.86) : ''; } catch {} parent.postMessage({ type: 'forest-still', url }, '*'); });
addEventListener('pagehide', () => forest.destroy());
