import { checkList, resolveAll, runVars, type ResolvedVar } from './core';
import { EnvError, SKIPPED_ISSUE } from './errors';
import { isRealBrowser } from './runtime';
import type { CheckedDefinition, ParsedEnv, ParseEnvOptions } from './types';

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
 * Reads and checks server environment variables. Returns a frozen object with exactly the defined keys, or throws one
 * `EnvError` listing every problem, those that `options.checks` find included. Throws in browser code unless
 * `options.env` is passed. With `options.skip`, checks only the definitions and reads nothing (see
 * `ParseEnvOptions.skip`).
 */
export function parseEnv<const D extends CheckedDefinition<D>>(
  definition: D,
  options?: ParseEnvOptions<D>,
): ParsedEnv<D> {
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
  BuiltinVar,
  CheckedDefinition,
  EnumVar,
  Env,
  EnvCheck,
  EnvDefinition,
  IntegerVar,
  JsonVar,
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
