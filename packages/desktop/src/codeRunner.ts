import { spawn } from 'node:child_process'; import * as fs from 'node:fs'; import * as os from 'node:os'; import * as path from 'node:path';
import * as C from '@focus/core';
export interface RunResult { ok: boolean; unavailable?: string; passed: number; total: number; error?: string; failures: { index: number; hidden: boolean; args?: unknown; expected?: unknown; got?: unknown; error?: string }[] }
export type CodeSpec = Extract<C.ChallengeSpec, { grading: 'code' }>;
const JS = `const fs=require('fs'),vm=require('vm');const inp=JSON.parse(fs.readFileSync(0,'utf8'));const ctx=vm.createContext({console:{log(){}}});const out={results:[]};
try{vm.runInContext(inp.code,ctx,{timeout:2000});}catch(e){out.error=String(e&&e.message||e);}
if(!out.error){const f=vm.runInContext('typeof '+inp.fn+'==="function"',ctx);if(!f)out.error='Function '+inp.fn+' was not found.';else for(const c of inp.cases){try{ctx.__a=c.args;const v=vm.runInContext(inp.fn+'(...__a)',ctx,{timeout:2000});out.results.push({value:JSON.parse(JSON.stringify(v===undefined?null:v))});}catch(e){out.results.push({error:String(e&&e.message||e)});}}}
process.stdout.write(JSON.stringify(out));`;
const PY = `import sys, json
inp = json.loads(sys.stdin.read()); ns = {}; out = {"results": []}
try:
    exec(compile(inp["code"], "<solution>", "exec"), ns)
    fn = ns.get(inp["fn"])
    if not callable(fn): out["error"] = "Function %s was not found." % inp["fn"]
    else:
        for c in inp["cases"]:
            try: out["results"].append({"value": json.loads(json.dumps(fn(*c["args"])))})
            except Exception as e: out["results"].append({"error": "%s: %s" % (type(e).__name__, e)})
except BaseException as e: out["error"] = "%s: %s" % (type(e).__name__, e)
sys.stdout.write(json.dumps(out))`;
function exec(cmd: string, args: string[], input: string, timeoutMs: number, env: NodeJS.ProcessEnv): Promise<{ stdout: string; code: number | null; timedOut: boolean; spawnError?: string }> {
  return new Promise(res => { let out = '', done = false, timedOut = false; const p = spawn(cmd, args, { env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    const fin = (code: number | null, spawnError?: string) => { if (done) return; done = true; clearTimeout(t); res({ stdout: out, code, timedOut, spawnError }); };
    const t = setTimeout(() => { timedOut = true; p.kill('SIGKILL'); }, timeoutMs); p.stdout.on('data', d => { if (out.length < 200_000) out += d; }); p.stderr.on('data', () => {});
    p.on('error', e => fin(null, e.message)); p.on('close', c => fin(c)); p.stdin.on('error', () => {}); p.stdin.end(input); });
}
const pyCache: { cmd?: string | null } = {};
export async function findPython(): Promise<string | null> { if (pyCache.cmd !== undefined) return pyCache.cmd; for (const c of process.platform === 'win32' ? ['python', 'py'] : ['python3', 'python']) { const r = await exec(c, ['--version'], '', 4000, process.env); if (!r.spawnError && r.code === 0) return (pyCache.cmd = c); } return (pyCache.cmd = null); }
/** Runs the learner's own code against the test cases in a separate process with a time limit. It runs with the learner's normal permissions: it is their own program on their own computer. */
export async function runCode(spec: CodeSpec, code: string, o: { timeoutMs?: number } = {}): Promise<RunResult> {
  const total = spec.cases.length, none: RunResult = { ok: false, passed: 0, total, failures: [] }; if (typeof code !== 'string' || !code.trim()) return { ...none, error: 'Write your solution first.' }; if (code.length > 100_000) return { ...none, error: 'The solution is too long.' };
  const input = JSON.stringify({ code, fn: spec.fn, cases: spec.cases.map(c => ({ args: c.args })) }), limit = o.timeoutMs ?? 10_000;
  let r; if (spec.language === 'javascript') r = await exec(process.execPath, ['-e', JS], input, limit, { ELECTRON_RUN_AS_NODE: '1', PATH: process.env.PATH });
  else { const py = await findPython(); if (!py) return { ...none, unavailable: 'Python is not installed on this computer. Install Python 3, or use a JavaScript challenge.' }; // The runner script goes in a private temporary file rather than on the command line: Windows rebuilds a multi-line argument with quotes
    // from one string, which is fragile, and a file has no length limit.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'focus-py-')), file = path.join(dir, 'runner.py'); fs.writeFileSync(file, PY, 'utf8');
    try { r = await exec(py, py === 'py' ? ['-3', file] : [file], input, limit, { PATH: process.env.PATH, SYSTEMROOT: process.env.SYSTEMROOT, PYTHONIOENCODING: 'utf-8' }); }
    finally { fs.rmSync(dir, { recursive: true, force: true }); } }
  if (r.spawnError) return { ...none, error: `Could not start the runner: ${r.spawnError}` }; if (r.timedOut) return { ...none, error: `Your code took too long (limit: ${Math.round(limit / 1000)} seconds). Check for an endless loop.` };
  let j: any; try { j = JSON.parse(r.stdout); } catch { return { ...none, error: 'Your code stopped before finishing (it may have exited early or crashed).' }; } if (j.error) return { ...none, error: j.error };
  const failures: RunResult['failures'] = []; let passed = 0;
  spec.cases.forEach((c, i) => { const got = j.results[i]; if (got && !('error' in got) && C.deepEqual(got.value, c.expected)) passed++; else failures.push({ index: i + 1, hidden: !!c.hidden, ...(c.hidden ? {} : { args: c.args, expected: c.expected }), got: got?.value, error: got?.error }); });
  return { ok: passed === total, passed, total, failures };
}
