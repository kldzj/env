import { spawn } from 'node:child_process';
import * as path from 'node:path';
import { inspect } from 'node:util';
import * as assert from 'node:assert/strict';
import { EnvError } from '../src/errors';

/**
 * Asserts that `value` appears nowhere a thrown EnvError can show it: its message, stack, issues, cause, or what
 * console.log / util.inspect would print (every own property, hidden ones included).
 */
export function assertHidden(err: EnvError, value: string): void {
  const places: Record<string, string> = {
    message: err.message,
    stack: String(err.stack),
    issues: JSON.stringify(err.issues),
    cause: String(err.cause),
    inspect: inspect(err, { depth: Infinity, showHidden: true }),
  };
  for (const [place, text] of Object.entries(places)) {
    assert.ok(!text.includes(value), `the value appears in the error's ${place}: ${text}`);
  }
}

/** A stack's or util.inspect's text without its `at …` frames: they name the test's own files, not the error's text. */
function withoutFrames(text: string): string {
  return text
    .split('\n')
    .filter((line) => !/^\s+at /.test(line))
    .join('\n');
}

/**
 * Asserts that neither `value` nor any `size`-character piece of it appears, in any case, as given or JSON-escaped,
 * anywhere a thrown EnvError can show it: its message, stack, issues, cause, or what util.inspect would print (stack
 * frames left out). A value shorter than `size` is searched as a whole.
 */
export function assertNoPiece(err: EnvError, value: string, size = 6): void {
  const places: Record<string, string> = {
    message: err.message,
    stack: withoutFrames(String(err.stack)),
    issues: JSON.stringify(err.issues),
    cause: String(err.cause),
    inspect: withoutFrames(inspect(err, { depth: Infinity, showHidden: true })),
  };
  for (const form of new Set([value, JSON.stringify(value).slice(1, -1)])) {
    const lower = form.toLowerCase();
    const pieces = new Set<string>();
    if (lower.length <= size) pieces.add(lower);
    for (let i = 0; i + size <= lower.length; i++) pieces.add(lower.slice(i, i + size));
    for (const [place, text] of Object.entries(places)) {
      const shown = text.toLowerCase();
      for (const piece of pieces) {
        assert.ok(!shown.includes(piece), `${JSON.stringify(piece)} of ${JSON.stringify(value)} appears in the error's ${place}: ${text}`);
      }
    }
  }
}

/** Calls `fn`, which must throw an EnvError, and returns that error. */
export function envError(fn: () => unknown): EnvError {
  try {
    fn();
  } catch (err) {
    assert.ok(err instanceof EnvError, `expected an EnvError, got ${String(err)}`);
    return err;
  }
  assert.fail('expected an EnvError, nothing was thrown');
}

export interface RunNodeResult {
  code: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
}

/** Runs `node -e code` in a child process (killed after `timeout` ms) and collects its output. */
export function runNode(code: string, timeout = 20_000): Promise<RunNodeResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['-e', code], {
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout,
      killSignal: 'SIGKILL',
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (d: string) => (stdout += d));
    child.stderr.setEncoding('utf8').on('data', (d: string) => (stderr += d));
    child.once('error', reject);
    child.once('close', (c, signal) => resolve({ code: c, signal, stdout, stderr }));
  });
}

/**
 * Runs `call` (an expression using `parseEnv`) in a child Node process made to look like a real browser, and returns
 * `{ result }` or, for a thrown error, `{ envError, message, issues }`.
 */
export async function inBrowser(call: string): Promise<unknown> {
  const entry = path.resolve(__dirname, '../src/index');
  const code = `
    globalThis.window = {};
    globalThis.document = {};
    Object.defineProperty(process, 'versions', { value: {} });
    const { parseEnv, EnvError } = require(${JSON.stringify(entry)});
    let out;
    try {
      out = { result: ${call} };
    } catch (e) {
      out = { envError: e instanceof EnvError, message: e.message, issues: e.issues };
    }
    process.stdout.write(JSON.stringify(out));
  `;
  const { code: exit, signal, stdout, stderr } = await runNode(code);
  assert.deepEqual({ exit, signal, stderr }, { exit: 0, signal: null, stderr: '' });
  return JSON.parse(stdout);
}
