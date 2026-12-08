import { formatValue } from './errors';

export type BuiltinTypeName =
  | 'string'
  | 'number'
  | 'integer'
  | 'boolean'
  | 'port'
  | 'url'
  | 'enum'
  | 'list'
  | 'array'
  | 'json';

export type Check = (raw: string) => { ok: true; value: unknown } | { ok: false; message: string };

/**
 * What a built-in type says about a value: its parsed value, or why it fails. `quote` says whether the issue shows the
 * value before the reason (`"80a" is not a port (1–65535)`); `json`'s does not, as JSON often carries secrets. The
 * reason never contains the value, so a secret's issue is the reason alone.
 */
export type Verdict = { ok: true; value: unknown } | { ok: false; reason: string; quote: boolean };
export type ReasonCheck = (raw: string) => Verdict;

const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;
const INTEGER = /^[+-]?\d+$/;
const PORT = /^\d+$/;
/** A scheme name, as RFC 3986 has it: a letter, then letters, digits, `+`, `-` and `.`. */
const SCHEME_NAME = /^[a-z][a-z\d+.-]*$/i;
/** The scheme a value starts with, before its ':'. */
const SCHEME_START = /^([a-z][a-z\d+.-]*):/i;
const TRUE_WORDS = new Set(['true', '1', 'yes', 'on']);
const FALSE_WORDS = new Set(['false', '0', 'no', 'off']);

const ok = (value: unknown) => ({ ok: true, value }) as const;
const fail = (reason: string) => ({ ok: false, reason, quote: true }) as const;

const BAD_PROTOCOLS = "protocols must be a non-empty array of scheme names without ':', such as ['http', 'https']";

/**
 * The schemes the WHATWG URL parser requires a host for (`file` is special too, but needs none), with the reason a
 * URL of that scheme without one fails.
 */
const NEEDS_HOST = new Map([
  ['http', 'http and https need a host'],
  ['https', 'http and https need a host'],
  ['ws', 'ws and wss need a host'],
  ['wss', 'ws and wss need a host'],
  ['ftp', 'ftp needs a host'],
]);

/**
 * "a" or "an" before a scheme name, by how it is likely said: letter by letter when its first two letters have no vowel
 * (`an http`, `an ftp`, `an s3`, `a ws`), else as a word (`a postgres`, `an amqp`). A guess, good for common schemes.
 */
function article(scheme: string): 'a' | 'an' {
  const name = scheme.toLowerCase();
  const spelt = !/[aeiouy]/.test(name.slice(0, 2));
  return (spelt ? /^[aefhilmnorsx]/ : /^[aeio]/).test(name) ? 'an' : 'a';
}

/** `a`, `a or b`, `a, b or c`. */
function orList(items: readonly string[]): string {
  return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} or ${items[items.length - 1]}`;
}

/** Whether a value that the URL parser rejected has nothing where its host goes (`http://`, `http://user@`, `https://:443`). */
function hostless(value: string, scheme: string): boolean {
  // as the parser reads a special scheme: any slashes and backslashes, then the authority up to the path, query or hash
  const authority = /^[^/\\?#]*/.exec(value.slice(scheme.length + 1).replace(/^[/\\]*/, ''))![0];
  const host = authority.slice(authority.lastIndexOf('@') + 1);
  return /^(:\d*)?$/.test(host);
}

/** The check for `url`, limited to `protocols` (scheme names, matched in any case) when they are given. */
function urlCheck(protocols: readonly string[] | undefined): ReasonCheck {
  const allowed = protocols && new Set(protocols.map((name) => name.toLowerCase()));
  const notAllowed = protocols && `is not ${article(protocols[0]!)} ${orList(protocols)} URL`;
  return (raw) => {
    const t = raw.trim();
    const scheme = SCHEME_START.exec(t)?.[1]?.toLowerCase();
    if (allowed && (scheme === undefined || !allowed.has(scheme))) return fail(notAllowed!);
    if (scheme === undefined || !t.startsWith('//', scheme.length + 1)) return fail('is not a URL of the form scheme://…');
    let url: URL;
    try {
      url = new URL(t);
    } catch {
      const needsHost = NEEDS_HOST.get(scheme);
      return fail(needsHost !== undefined && hostless(t, scheme) ? `is not a URL: ${needsHost}` : 'is not a valid URL');
    }
    const needsHost = NEEDS_HOST.get(scheme);
    // the parser rejects these first; kept so that no http(s) URL without a host gets through
    if (needsHost !== undefined && url.host === '') return fail(`is not a URL: ${needsHost}`);
    return ok(t);
  };
}

/** `protocols` as given, checked and copied: `undefined` (any scheme), or a non-empty array of scheme names. */
function protocolList(protocols: unknown): readonly string[] | undefined {
  if (protocols === undefined) return undefined;
  if (!Array.isArray(protocols) || protocols.length === 0) throw new TypeError(BAD_PROTOCOLS);
  const list: string[] = [];
  // a for loop, so a hole is a bad name too
  for (let index = 0; index < protocols.length; index++) {
    const name: unknown = protocols[index];
    if (typeof name !== 'string' || !SCHEME_NAME.test(name)) throw new TypeError(BAD_PROTOCOLS);
    list.push(name);
  }
  return list;
}

/** A built-in type's definition, as the checks read it. */
export interface BuiltinDefinition {
  type: BuiltinTypeName;
  values?: readonly string[];
  separator?: string;
  protocols?: readonly string[];
}

/** `items` split from `raw` by `separator`, trimmed, without empty ones. */
export function splitList(raw: string, separator: string | undefined): string[] {
  return raw
    .split(separator ?? ',')
    .map((item) => item.trim())
    .filter((item) => item !== '');
}

/** The check for a built-in type, which gives reasons. Throws `TypeError` (the issue text) for a bad definition. */
export function builtinReason(def: BuiltinDefinition): ReasonCheck {
  switch (def.type) {
    case 'string':
      return (raw) => ok(raw);
    case 'number':
      return (raw) => {
        const t = raw.trim();
        return NUMBER.test(t) && Number.isFinite(Number(t)) ? ok(Number(t)) : fail('is not a number');
      };
    case 'integer':
      return (raw) => {
        const t = raw.trim();
        return INTEGER.test(t) && Number.isSafeInteger(Number(t)) ? ok(Number(t)) : fail('is not an integer');
      };
    case 'boolean':
      return (raw) => {
        const t = raw.trim().toLowerCase();
        if (TRUE_WORDS.has(t)) return ok(true);
        if (FALSE_WORDS.has(t)) return ok(false);
        return fail('is not a boolean (true/false, 1/0, yes/no, on/off)');
      };
    case 'port':
      return (raw) => {
        const t = raw.trim();
        const n = Number(t);
        return PORT.test(t) && n >= 1 && n <= 65535 ? ok(n) : fail('is not a port (1–65535)');
      };
    case 'url':
      return urlCheck(protocolList(def.protocols));
    case 'enum': {
      const values = def.values;
      if (!Array.isArray(values) || values.length === 0) throw new TypeError('enum needs a non-empty values array');
      return (raw) => {
        const t = raw.trim();
        return values.includes(t) ? ok(t) : fail(`is not one of ${values.join(', ')}`);
      };
    }
    case 'list':
    case 'array': {
      const separator = def.separator;
      return (raw) => ok(splitList(raw, separator));
    }
    case 'json':
      return (raw) => {
        try {
          return ok(JSON.parse(raw));
        } catch {
          // no value echoed: JSON often carries secrets, and JSON.parse's own message quotes input
          return { ok: false, reason: 'is not valid JSON', quote: false };
        }
      };
    default:
      throw new TypeError(`unknown type ${JSON.stringify(String(def.type))}`);
  }
}

/**
 * The check for a built-in type: an issue quotes the value before the reason, except for a secret, whose issue is the
 * reason alone. Throws `TypeError` (the issue text) for a bad definition.
 */
export function builtinCheck(def: BuiltinDefinition, secret = false): Check {
  const check = builtinReason(def);
  return (raw) => {
    const verdict = check(raw);
    if (verdict.ok) return verdict;
    return { ok: false, message: secret || !verdict.quote ? verdict.reason : `${formatValue(raw)} ${verdict.reason}` };
  };
}
