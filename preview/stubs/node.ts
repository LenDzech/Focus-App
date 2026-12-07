// Stand-ins for Node modules the browser preview cannot use. Anything that reaches them reports plainly what only the installed app can do.
const only = (what: string) => () => { throw new Error(`${what} works in the installed app. This browser preview reads .txt, .md and code files.`); };
export function createRequire() { return Object.assign(only('Reading PDF, Word and image files'), { resolve: only('Reading PDF, Word and image files') }); }
export const spawn = only('Running programs'), execFile = only('Running programs');
export default { createRequire, spawn, execFile };
