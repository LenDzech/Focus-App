import { startBackground } from './background';
const c = (globalThis as any).chrome, ua = (navigator as any).userAgentData?.brands?.filter((b: any) => !/Not.?A/i.test(b.brand)).pop();
startBackground({ chrome: c, now: Date.now, browser: ua ? `${ua.brand} ${ua.version}` : 'Chromium browser' });
