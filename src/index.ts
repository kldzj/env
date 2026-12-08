import { checkList, resolveAll, runVars, type ResolvedVar } from './core';
import { EnvError, SKIPPED_ISSUE } from './errors';
import { isRealBrowser } from './runtime';
import type { CheckedDefinition, EnvDefinition, ParsedEnv, ParseEnvOptions } from './types';

/**
 * The result of `skip`: a frozen object with every defined key, each an accessor that throws when read. Accessors are
 * not invoked by `util.inspect`, `in` or `Object.keys`, and undefined keys (`then`, symbols) read as `undefined`, so
 * `await` and `console.log` work.
 */
function skippedEnv(vars: readonly ResolvedVar[]): Readonly<Record<string, unknown>> {
  const result: Record<string, unknown> = {};
  for (const { name } of vars) {
    const read = (): never => {
      throw new EnvError([{ name, message: SKIPPED_ISSUE }], 'skipped');
    };
    // defineProperty, as in runVars: a variable named __proto__ must become an own key, not the prototype
    Object.defineProperty(result, name, { get: read, enumerable: true, configurable: true });
  }
  return Object.freeze(result);
}

/**
 * Whether this process looks able to print and exit: not in browser code (even one that has a `process` shim), and with
 * a `process.exit` and a `process.stderr` to write to. Next.js's edge runtime has a `process.exit` that throws, and no
 * `process.stderr`.
 */
function canExit(): boolean {
  return (
    !isRealBrowser() &&
    typeof process === 'object' &&
    process !== null &&
    typeof process.exit === 'function' &&
    typeof process.stderr?.write === 'function'
  );
}

/**
 * Reads and checks server environment variables. Returns a frozen object with exactly the defined keys, or throws one
 * `EnvError` listing every problem, those that `options.checks` find included. Throws in browser code unless
 * `options.env` is passed. With `options.skip`, checks only the definitions and reads nothing (see
 * `ParseEnvOptions.skip`). With `onError: 'exit'`, prints the `EnvError` (`EnvError: ` and the list) and exits instead
 * of throwing it (see `ParseEnvOptions.onError`).
 */
export function parseEnv<const D extends CheckedDefinition<D>>(
  definition: D,
  options?: ParseEnvOptions<D>,
): ParsedEnv<D> {
  const onError: unknown = options?.onError;
  if (onError !== undefined && onError !== 'throw' && onError !== 'exit') {
    throw new TypeError(`onError must be 'throw' or 'exit', not ${onError === null ? 'null' : `a ${typeof onError}`}`);
  }
  if (onError !== 'exit' || options?.skip === true) return read(definition, options);
  try {
    return read(definition, options);
  } catch (err) {
    if (!(err instanceof EnvError) || !canExit()) throw err;
    try {
      // as an uncaught throw's first line: `EnvError: ` and the list
      process.stderr.write(`${err.name}: ${err.message}\n`);
      process.exit(1);
    } catch {
      // a process.exit that throws (an edge runtime's, a test runner's stub) or a write that fails: throw the EnvError
    }
    // only reached when exiting did not end the process (a throwing or mocked process.exit)
    throw err;
  }
}

function read<D extends EnvDefinition>(definition: D, options: ParseEnvOptions<D> | undefined): ParsedEnv<D> {
  const source = options?.env ?? undefined;
  // First: in a browser, importing server code is the real problem, whatever else is wrong.
  if (source === undefined && isRealBrowser()) throw new EnvError([], 'browser');
  const vars = resolveAll(definition);
  const checks = checkList(options?.checks);
  // after the definitions are checked, before the source is touched
  if (options?.skip === true) return skippedEnv(vars) as ParsedEnv<D>;
  const env = source ?? process.env;
  // own keys only: a plain object source must not yield toString, constructor or __proto__ from its prototype
  const items = vars.map((v) => ({ v, raw: Object.hasOwn(env, v.name) ? env[v.name] : undefined }));
  return runVars(items, checks) as ParsedEnv<D>;
}

export default parseEnv;
export { EnvError };
export type { EnvIssue } from './errors';
export type { StandardSchemaV1 } from './standard-schema';
export type {
  BooleanVar,
  BuiltinItem,
  BuiltinVar,
  CheckedDefinition,
  EnumVar,
  Env,
  EnvCheck,
  EnvDefinition,
  IntegerVar,
  JsonVar,
  ListItem,
  ListOfVar,
  ListVar,
  NumberVar,
  ParsedEnv,
  ParseEnvOptions,
  ParserVar,
  PortVar,
  SchemaVar,
  StringVar,
  UrlVar,
  VarDefinition,
  VarOutput,
} from './types';
