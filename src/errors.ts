/**
 * One problem: the variable it is about, and what is wrong. `N` narrows the name, as a check's issues have it: one of
 * the variables of the definition.
 */
export interface EnvIssue<N extends string = string> {
  readonly name: N;
  readonly message: string;
}

/**
 * What an EnvError reports: bad values (`value`), a bad definition (`definition`), parseEnv in browser code (`browser`),
 * or one variable read from the result of `parseEnv(definition, { skip: true })` (`skipped`).
 */
export type EnvErrorKind = 'value' | 'definition' | 'browser' | 'skipped';

export const BROWSER_MESSAGE =
  "parseEnv() reads server environment variables and ran in browser code. Import public variables from a module that uses parsePublicEnv() from '@kldzj/env/public' instead.";

/** The issue of a variable read from a skipped result: what follows its name. */
export const SKIPPED_ISSUE =
  'was read, but environment checking was skipped (parseEnv() ran with skip: true). Set it for this build and turn skip off, or read it only at request time.';

const MAX_VALUE_LENGTH = 40;

const SCHEME_PREFIX = /^\s*[a-z][a-z\d+.-]*:\/\//i;

/**
 * Where the credentials in `value` are: everything up to the last '@' (after `scheme://`, or from the start for a
 * scheme-less `user:pass@`). A password may itself contain '@', '/', '?' or '#', so over-masking is deliberate.
 * Runs in linear time.
 */
function userinfoSpan(value: string): { start: number; end: number } | undefined {
  const at = value.lastIndexOf('@');
  if (at < 0) return undefined;
  const scheme = SCHEME_PREFIX.exec(value);
  if (scheme && scheme[0].length <= at) return { start: scheme[0].length, end: at };
  const lead = value.length - value.trimStart().length;
  if (value.slice(lead, at).includes(':')) return { start: lead, end: at };
  return undefined;
}

/** Hide credentials before a value reaches an error message. */
function maskUserinfo(value: string): string {
  const span = userinfoSpan(value);
  return span ? `${value.slice(0, span.start)}***${value.slice(span.end)}` : value;
}

/**
 * A credential shorter than this (`git`, `app`) is likely a word elsewhere in a message, so it is not masked alone. The
 * same holds for a piece of a secret's parsed value (a `json` field, a list item).
 */
export const MIN_MASKED_ALONE = 6;

/** `text` as it appears inside a JSON string. */
function jsonEscaped(text: string): string {
  return JSON.stringify(text).slice(1, -1);
}

/** A text to hide in a message, of which the last `keep` characters stay (the '@' after a userinfo). */
interface Echo {
  readonly text: string;
  readonly keep: number;
}

/**
 * The [start, end) ranges that hide every occurrence of every echo in `message` (overlapping occurrences included),
 * merged where they overlap or touch.
 */
function echoRanges(message: string, echoes: readonly Echo[]): [number, number][] {
  const found: [number, number][] = [];
  for (const { text, keep } of echoes) {
    for (let at = message.indexOf(text); at >= 0; at = message.indexOf(text, at + 1)) {
      found.push([at, at + text.length - keep]);
    }
  }
  found.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const range of found) {
    const last = merged[merged.length - 1];
    if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
    else merged.push([range[0], range[1]]);
  }
  return merged;
}

/**
 * Hide the credentials of `raw` in a message that repeats them (schema libraries and parsers often quote the value),
 * plain or JSON-escaped. The userinfo where its '@' follows, as in an echo of the whole value, becomes `***@`. The
 * userinfo, its user part and its password (before and after the first ':') become `***` wherever else they occur,
 * but only when each is distinctive: at least 6 characters, and not found in the rest of `raw`. So
 * `ssh://git@github.com/…` keeps the "git" in "github", and `postgres://postgres:postgres@…` keeps its scheme.
 * Every occurrence of all of these is located in the message first, and occurrences that overlap or touch are masked
 * as one `***` (followed by the '@' that a userinfo's echo ends in), so a piece inside another (a user that starts the
 * password), or a password that runs into the userinfo before its '@', cannot leave part of it showing.
 * A message that repeats none of them, or a `raw` without credentials, comes back unchanged. Linear for realistic
 * values (each text costs one scan of the message).
 */
export function redactValue(message: string, raw: string): string {
  return maskEchoes(message, credentialEchoes(raw));
}

/** The echoes of `raw`'s credentials that `redactValue` hides; none for a value without credentials. */
function credentialEchoes(raw: string): Echo[] {
  const span = userinfoSpan(raw);
  if (!span) return [];
  const userinfo = raw.slice(span.start, span.end);
  if (userinfo === '') return [];
  const colon = userinfo.indexOf(':');
  const pieces = colon < 0 ? [userinfo] : [userinfo, userinfo.slice(0, colon), userinfo.slice(colon + 1)];
  const rest = [raw.slice(0, span.start), raw.slice(span.end)];
  const alone = new Set<string>();
  for (const piece of pieces) {
    if (piece.length < MIN_MASKED_ALONE || rest.some((part) => part.includes(piece))) continue;
    alone.add(piece);
    alone.add(jsonEscaped(piece));
  }
  const echoes: Echo[] = [];
  for (const text of new Set([`${userinfo}@`, jsonEscaped(`${userinfo}@`)])) echoes.push({ text, keep: 1 });
  for (const text of alone) echoes.push({ text, keep: 0 });
  return echoes;
}

/** `message` with every occurrence of the echoes masked as `***`, overlapping or touching ones as one. */
function maskEchoes(message: string, echoes: readonly Echo[]): string {
  let result = '';
  let from = 0;
  for (const [start, end] of echoRanges(message, echoes)) {
    result += `${message.slice(from, start)}***`;
    from = end;
  }
  return result + message.slice(from);
}

/**
 * Hide the given secret values in a text the app wrote, such as a check's issue, which may quote them: each value,
 * plain or JSON-escaped, wherever it occurs and whatever its length, and, for a value with credentials, its userinfo,
 * user and password as `redactValue` finds them. Occurrences that overlap or touch, of one secret or of several, are
 * masked as one `***`, so no part of either is left. Empty values are ignored.
 * The error's message shows the text on one line (`oneLine`), which joins what a line break separates. So when that
 * line would still show a secret (a check split it across lines), the text becomes the line, masked: then the issue
 * and the message show the same safe text. Otherwise the text keeps its line breaks. Linear for realistic values, as
 * `redactValue` (each text costs one scan of the message, and of its line).
 */
export function redactSecrets(text: string, secrets: Iterable<string>): string {
  const echoes: Echo[] = [];
  for (const secret of secrets) {
    if (secret === '') continue;
    for (const echo of new Set([secret, jsonEscaped(secret)])) echoes.push({ text: echo, keep: 0 });
    echoes.push(...credentialEchoes(secret));
  }
  const masked = maskEchoes(text, echoes);
  const line = oneLine(masked);
  if (line === masked) return masked;
  const maskedLine = maskEchoes(line, echoes);
  return maskedLine === line ? masked : maskedLine;
}

/** Quote a raw value for an error message: mask credentials, cut to 40 characters (with `…` only when cut), then JSON-escape. */
export function formatValue(value: string): string {
  const raw = maskUserinfo(value);
  const chars = Array.from(raw); // by code point, so a cut never splits a surrogate pair
  const shown = chars.length > MAX_VALUE_LENGTH ? `${chars.slice(0, MAX_VALUE_LENGTH).join('')}…` : raw;
  return JSON.stringify(shown);
}

/** The header line: how many variables (or definitions) have a problem, each counted once however many it has. */
function header(issues: readonly EnvIssue[], kind: 'value' | 'definition'): string {
  const count = new Set(issues.map((issue) => issue.name)).size;
  const noun = kind === 'definition' ? 'environment variable definition' : 'environment variable';
  return count === 1 ? `1 ${noun} is invalid:` : `${count} ${noun}s are invalid:`;
}

const WHITESPACE_RUN = /\s+/g;
const LINE_BREAK = /[\n\r\v\f\u2028\u2029]/;
/** C0 controls (tab included), DEL and C1 controls. */
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/g;

/** For every character CONTROL matches, its escape: `\u001b` for ESC, 4 lowercase hex digits as JSON.stringify writes. */
const CONTROL_ESCAPES = new Map<string, string>();
for (let code = 0; code < 0xa0; code++) {
  if (code < 0x20 || code >= 0x7f) CONTROL_ESCAPES.set(String.fromCharCode(code), `\\u${code.toString(16).padStart(4, '0')}`);
}
const escapeControl = (char: string): string => CONTROL_ESCAPES.get(char) as string;

/**
 * Keeps a message (a parser's, schema's or check's own text) or a check's issue name on one line and free of control
 * characters: a whitespace run
 * holding a line break becomes one space, or nothing at either end; then every other control character (a tab, ESC,
 * NUL, DEL, C1) is written as its `\u` escape, so it cannot move the cursor or recolour a terminal. Other whitespace is
 * kept. Each run and each character is matched once, so this is linear.
 */
function oneLine(message: string): string {
  return message
    .replace(WHITESPACE_RUN, (run: string, at: number) => {
      if (!LINE_BREAK.test(run)) return run;
      return at === 0 || at + run.length === message.length ? '' : ' ';
    })
    .replace(CONTROL, escapeControl);
}

function describe(issues: readonly EnvIssue[], kind: EnvErrorKind): string {
  if (kind === 'browser') return BROWSER_MESSAGE;
  // one variable, read at the moment the error is thrown: a sentence that starts with its name
  if (kind === 'skipped') return issues.map((issue) => `${oneLine(issue.name)} ${oneLine(issue.message)}`).join('\n');
  // a check names its issues itself, so a name is kept on its line like a message
  const names = issues.map((issue) => oneLine(issue.name));
  const width = Math.max(0, ...names.map((name) => name.length));
  const lines = issues.map((issue, i) => `  ${names[i].padEnd(width)}  ${oneLine(issue.message)}`);
  return [header(issues, kind), ...lines].join('\n');
}

/**
 * Thrown with every problem found at once; `issues` lists the variables' problems in definition order, then those of
 * `options.checks` in check order, each name and message as given (a check's message with secret values masked). In
 * `message`, a header counts the variables with a problem, and each issue is one aligned line.
 */
export class EnvError extends Error {
  readonly issues: readonly EnvIssue[];

  constructor(issues: readonly EnvIssue[], kind: EnvErrorKind = 'value') {
    super(describe(issues, kind));
    this.name = 'EnvError';
    this.issues = Object.freeze(issues.map((issue) => Object.freeze({ name: issue.name, message: issue.message })));
  }
}
