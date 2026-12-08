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

/**
 * The schemes the URL parser treats as special: it skips any slashes and backslashes after their ':', a backslash ends
 * their host as '/' does, and their host is a domain or an IP address. `file`'s host has no user, password or port.
 */
const SPECIAL = new Set(['ftp', 'file', 'http', 'https', 'ws', 'wss']);

const NOT_THE_FORM = 'is not a URL: it needs a scheme and //, as in https://example.com';
const INVALID = 'is not a valid URL';
const SEVERAL_HOSTS = `${INVALID}: it lists more than one host`;

/**
 * Whitespace (as `trim()` knows it) and control characters (C0, DEL, C1). A URL has none: the parser drops tabs and
 * line breaks, and percent-encodes the rest or fails on them, while the value is returned as given.
 */
const UNSEEN = /[\s\u0000-\u001f\u007f-\u009f]/;
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

/**
 * The first whitespace or control character in `value`, as an issue names it; `undefined` when it has none. The byte
 * order mark, which `trim()` counts as whitespace, has no width: it is named as invisible.
 */
function unseenIn(value: string): string | undefined {
  const char = UNSEEN.exec(value)?.[0];
  if (char === undefined) return undefined;
  if (char === '\t') return 'a tab';
  if (char === '\n' || char === '\r' || char === '\u2028' || char === '\u2029') return 'a line break';
  if (char === '\ufeff') return 'an invisible character';
  return CONTROL.test(char) ? 'a control character' : 'a space';
}

/** What a special scheme's host cannot contain once percent-decoded: the parser's forbidden domain code points. */
const NOT_IN_DOMAIN = /[\u0000-\u0020#%/:<>?@[\\\]^|\u007f]/;
/** What another scheme's host cannot contain, as given: the parser's forbidden host code points. */
const NOT_IN_HOST = /[\u0000\t\n\r #/:<>?@[\\\]^|]/;

/**
 * A special scheme's host as the parser decodes it before checking it: each `%XX` of an ASCII character becomes that
 * character, and each of a byte beyond ASCII becomes `\u0080`, which marks the host as not ASCII. A `%` without two hex
 * digits after it stays, and the host cannot contain it.
 */
function decodedHost(host: string): string {
  return host.replace(/%([\da-f]{2})/gi, (_, hex: string) => {
    const code = Number.parseInt(hex, 16);
    return code < 0x80 ? String.fromCharCode(code) : '\u0080';
  });
}

/**
 * Whether the '@' after an authority that a character ended early (`rest[end]`: '/', '?', '#', or '\' in a special
 * scheme) likely ends a password that holds that character. Not when the '@' starts a path segment, a query or a
 * fragment (`/@alice`), nor when it is in a query parameter (`?email=a@b.co`).
 */
function passwordGoesOn(rest: string, end: number, special: boolean): boolean {
  const at = rest.indexOf('@', end);
  if (at < 0) return false;
  const before = rest[at - 1];
  if (before === '/' || before === '?' || before === '#' || (special && before === '\\')) return false;
  const between = rest.slice(end, at);
  const query = between.indexOf('?');
  return query < 0 || !between.includes('=', query);
}

/** Whether the parser takes `address` as an IPv6 address in brackets. */
function isIpv6(address: string): boolean {
  try {
    new URL(`http://[${address}]/`);
    return true;
  } catch {
    return false;
  }
}

/**
 * Whether a host without brackets (and with a port after it, unless `file`) is an IPv6 address, as the parser reads it
 * once in brackets: `::1`, `2001:db8::1:5432`, or `:::5432` as ss prints `[::]:5432`.
 */
function bareIpv6(hostAndPort: string, file: boolean): boolean {
  if (!/^[\da-f.:]+$/i.test(hostAndPort) || hostAndPort.split(':').length < 3) return false;
  return isIpv6(hostAndPort) || (!file && isIpv6(hostAndPort.slice(0, hostAndPort.lastIndexOf(':'))));
}

/** Whether the parser reads a host as an IPv4 address: its last label (before a final '.') is a number. */
function endsInNumber(host: string): boolean {
  const labels = host.split('.');
  if (labels.length > 1 && labels[labels.length - 1] === '') labels.pop();
  return /^(\d+|0x[\da-f]*)$/i.test(labels[labels.length - 1]!);
}

/**
 * Why the URL parser rejected `value`, which is trimmed, has no whitespace or control character, and starts with
 * `scheme://`: the part that failed, as simple scans of the value can tell, in the parser's order (the user and
 * password, then the host, then the port). Never quotes the value, so a secret's issue is the same.
 */
function invalidReason(value: string, scheme: string): string {
  const special = SPECIAL.has(scheme);
  const file = scheme === 'file';
  // as the parser reads it: after a special scheme any slashes and backslashes (file: two), after another '//'; then
  // the authority, up to the path, query or fragment
  const afterScheme = value.slice(scheme.length + 1);
  const rest = special && !file ? afterScheme.replace(/^[/\\]*/, '') : afterScheme.slice(2);
  const authority = (special ? /^[^/\\?#]*/ : /^[^/?#]*/).exec(rest)![0];
  const at = file ? -1 : authority.lastIndexOf('@');
  // A '/', '?' or '#' (in a special scheme also '\') in a password ends the authority before its '@', so the parser
  // reads the rest of the password as a port (`app:abc/def@db`), or finds no host (`:abc/def@db`). An '@' after the
  // authority gives that away, unless it is in a path or a query.
  const endsEarly = !file && at < 0 && authority.includes(':') && !authority.startsWith('[');
  if (endsEarly && passwordGoesOn(rest, authority.length, special)) {
    return `${INVALID}: a ${special ? '/, \\, ? or #' : '/, ? or #'} in the password must be percent-encoded`;
  }
  const hostAndPort = authority.slice(at + 1);
  let host = hostAndPort;
  let port: string | undefined;
  if (hostAndPort.startsWith('[')) {
    const close = hostAndPort.indexOf(']');
    if (close < 0) return `${INVALID}: the IPv6 address has no closing ]`;
    host = hostAndPort.slice(0, close + 1);
    const after = hostAndPort.slice(close + 1);
    if (after.startsWith(',')) return SEVERAL_HOSTS;
    // only a port may follow the ']' (file has none)
    if (after !== '' && (file || !after.startsWith(':'))) {
      return `${INVALID}: the host contains a character that is not allowed`;
    }
    if (after !== '') port = after.slice(1);
  } else if (bareIpv6(hostAndPort, file)) {
    return `${INVALID}: an IPv6 address must be in square brackets`;
  } else if (!file) {
    const colon = hostAndPort.indexOf(':');
    if (colon >= 0) [host, port] = [hostAndPort.slice(0, colon), hostAndPort.slice(colon + 1)];
  }
  if (host === '') {
    const needsHost = NEEDS_HOST.get(scheme);
    if (needsHost !== undefined) return `is not a URL: ${needsHost}`;
    // another scheme can do without a host, unless there is a user, a password or a port
    if (!special && (at >= 0 || port !== undefined)) return `${INVALID}: the host is missing`;
  }
  const bracketed = host.startsWith('[');
  const decoded = special ? decodedHost(host) : host;
  if (!bracketed && (special ? NOT_IN_DOMAIN : NOT_IN_HOST).test(decoded)) {
    return `${INVALID}: the host contains a character that is not allowed`;
  }
  // the hosts of a connection string with several (`h1:27017,h2:27017`): the parser reads the rest as the port
  if (port?.includes(',')) return SEVERAL_HOSTS;
  if (port !== undefined && port !== '' && !(/^\d+$/.test(port) && Number(port) <= 65535)) {
    return `${INVALID}: the port must be a number from 0 to 65535`;
  }
  // what is left is the host's own form: an IPv6 address, or a special scheme's domain or IPv4 address
  if (bracketed) return `${INVALID}: the host is not a valid IPv6 address`;
  if (!special) return INVALID;
  if (/^[\u0000-\u007f]*$/.test(decoded) && endsInNumber(decoded)) {
    return `${INVALID}: the host ends in a number but is not a valid IPv4 address`;
  }
  return `${INVALID}: the host is not a valid domain name`;
}

/** The check for `url`, limited to `protocols` (scheme names, matched in any case) when they are given. */
function urlCheck(protocols: readonly string[] | undefined): ReasonCheck {
  const allowed = protocols && new Set(protocols.map((name) => name.toLowerCase()));
  const notAllowed = protocols && `is not ${article(protocols[0]!)} ${orList(protocols)} URL`;
  return (raw) => {
    const t = raw.trim();
    const scheme = SCHEME_START.exec(t)?.[1]?.toLowerCase();
    if (allowed && (scheme === undefined || !allowed.has(scheme))) return fail(notAllowed!);
    // before the parser, which drops or encodes these (the value is returned as given), and before the form, which
    // a tab or a space can break
    const unseen = unseenIn(t);
    if (unseen !== undefined) return fail(`${INVALID}: it contains ${unseen}`);
    if (scheme === undefined || !t.startsWith('//', scheme.length + 1)) return fail(NOT_THE_FORM);
    let url: URL;
    try {
      url = new URL(t);
    } catch {
      return fail(invalidReason(t, scheme));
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
