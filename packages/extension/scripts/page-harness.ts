// Loaded into the extension's pages during the page check: the real background code with a stand-in browser API.
import { startBackground } from '../src/background';
import { fake } from '../test/fakeChrome';
const f = fake(); f.failConnect(); const c: any = f.chrome; (window as any).chrome = c; (window as any).__ready = startBackground({ chrome: c, now: Date.now }).then(() => true);
