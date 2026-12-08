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
  'was read, but environment checking was skipped (parseEnv() ran with skip: true). Run with the variables and without skip, or read it later, inside a request handler or function.';

const MAX_VALUE_LENGTH = 40;

const SCHEME_PREFIX = /^\s*[a-z][a-z\d+.-]*:\/\//i;

/**
 * Where the credentials in `value` are: everything up to the last '@' (after `scheme://`, or from the start for a
 * scheme-less `user:pass@`). A password may itself contain '@', '/', '?' or '#', so over-masking is deliberate.
 * `mailto:name@host` is an address, not a user and a password, so it has none; but with a ':' between `mailto:` and
 * the last '@' (`mailto:user:pass@host`, or a list such as `mailto:a@b.c,app:pass@db`), what follows `mailto:` is
 * masked. The value is judged as a whole: a list's items are judged one by one where they are shown one by one. Runs
 * in linear time.
 */
function userinfoSpan(value: string): { start: number; end: number } | undefined {
  const at = value.lastIndexOf('@');
  if (at < 0) return undefined;
  const scheme = SCHEME_PREFIX.exec(value);
  if (scheme && scheme[0].length <= at) return { start: scheme[0].length, end: at };
  const lead = value.length - value.trimStart().length;
  const colon = value.indexOf(':', lead);
  if (colon < 0 || colon > at) return undefined;
  if (value.slice(lead, colon).toLowerCase() !== 'mailto') return { start: lead, end: at };
  const next = value.indexOf(':', colon + 1);
  return next < 0 || next > at ? undefined : { start: colon + 1, end: at };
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

/** A secret's value longer than this is not searched for in a message about it: the message is hidden instead. */
const MAX_SECRET_SEARCHED = 4096;
/** Nor is a message longer than this. */
const MAX_MESSAGE_SEARCHED = 65_536;
/** How much of a message about a secret's value is shown, in code points. */
const MAX_SECRET_MESSAGE = 160;
const MASK = '***';

const ASCII = /^[\u0000-\u007f]*$/;
/** `text` in lower case, code unit by code unit, so that every character keeps its position. */
function fold(text: string): string {
  if (ASCII.test(text)) return text.toLowerCase();
  const units: string[] = [];
  for (let i = 0; i < text.length; i++) {
    const unit = text[i] as string;
    const lower = unit.toLowerCase();
    // a character whose lower case is longer (İ) is kept as it is
    units.push(lower.length === 1 ? lower : unit);
  }
  return units.join('');
}

const WORD_CHARACTER = /[\p{L}\p{N}]/u;
const SPACE = /\s/;
const isWordCharacter = (char: string | undefined): boolean => char !== undefined && WORD_CHARACTER.test(char);
const isDigit = (char: string | undefined): boolean => char !== undefined && /\p{N}/u.test(char);
const isHighSurrogate = (code: number): boolean => code >= 0xd800 && code <= 0xdbff;
const isLowSurrogate = (code: number): boolean => code >= 0xdc00 && code <= 0xdfff;

/**
 * Calls `add(start, end)` for every quoted segment of `text`, quotes included: `"…"`, `` `…` ``, `“…”` and `'…'`. A
 * backslash escapes the character after it, so `"a \"b\""` is one segment. A `'` between letters or digits is an
 * apostrophe (`can't`), not a quote. A quote that is not closed runs to the end. Linear: each character is read once.
 */
function quotedSegments(text: string, add: (start: number, end: number) => void): void {
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    const close =
      char === '"' || char === '`' ? char : char === '“' ? '”' : char === "'" && !isWordCharacter(text[i - 1]) ? "'" : undefined;
    if (close === undefined) continue;
    let j = i + 1;
    while (j < text.length && !(text[j] === close && (close !== "'" || !isWordCharacter(text[j + 1])))) {
      j += text[j] === '\\' ? 2 : 1;
    }
    add(i, Math.min(j + 1, text.length));
    i = j;
  }
}

/** The forms in which a message can repeat `value`: as given, JSON-escaped, and either as the message's line shows it. */
function shownForms(value: string): Set<string> {
  const forms = new Set<string>();
  for (const form of [value, jsonEscaped(value)]) {
    for (const shown of [form, oneLine(form)]) if (shown !== '') forms.add(shown);
  }
  return forms;
}

/**
 * A schema's or parser's message about a secret's value `raw` (or about `items`, parts of it, such as a list's items),
 * made safe to show, on one line: every occurrence of `raw` or of an item, in any case, plain or JSON-escaped, and of
 * the credentials `redactValue` finds in `raw`; a number's form as JavaScript prints it (`123` for "00123"), where it
 * stands alone; every quoted segment (schema libraries quote the value they saw, often after a transform); and every
 * run of 6 characters or more (`MIN_MASKED_ALONE`) that is also in `raw`, in any case, become `***`, masks that
 * overlap or touch as one, and never half a surrogate pair. The result is cut to 160 code points (with `…`), never
 * inside a mask. `undefined` when it cannot be shown: `raw` is over 4096 characters or the message over 65,536
 * (searching them is not worth it), a value, item or number under 6 characters occurs inside a word (its mask would
 * show what it hides), or nothing but masks, spaces and punctuation is left. Linear: each text costs one scan of the
 * message, and each 6-character window of it one lookup.
 */
export function maskedReason(message: string, raw: string, items: readonly string[] = []): string | undefined {
  if (raw.length > MAX_SECRET_SEARCHED || message.length > MAX_MESSAGE_SEARCHED) return undefined;
  const line = oneLine(message);
  const folded = fold(line);
  const n = line.length;
  // +1 where a mask starts, -1 where it ends: overlapping and touching masks become one run below
  const depth = new Int32Array(n + 1);
  const add = (start: number, end: number): void => {
    if (start >= end) return;
    depth[start] += 1;
    depth[end] -= 1;
  };

  const size = MIN_MASKED_ALONE;
  // Each occurrence of `text`. One that starts inside the last (`aaaa` in `aaaaa`) is skipped when `text` has 6
  // characters or more: every 6 characters of it are a piece of the value, masked below, so the skip loses nothing
  // and a long repetitive value costs one pass instead of one per character.
  const occurrences = (text: string, mask: (at: number) => void): void => {
    const step = text.length >= size ? text.length : 1;
    for (let at = folded.indexOf(text); at >= 0; at = folded.indexOf(text, at + step)) mask(at);
  };
  const wholes = new Set<string>();
  for (const value of [raw, ...items]) for (const form of shownForms(value)) wholes.add(fold(form));
  // A short value inside a word shows through its mask (`Inv***lid` for `a`): then nothing is shown.
  let inWord = false;
  for (const whole of wholes) {
    occurrences(whole, (at) => {
      add(at, at + whole.length);
      if (whole.length < size && (isWordCharacter(line[at - 1]) || isWordCharacter(line[at + whole.length]))) inWord = true;
    });
  }
  // A number also comes back as the library prints it (valibot's `received 123` for "00123"): that form is masked where
  // it stands alone. Next to a digit it is part of another number; glued to a word, a short one hides the message.
  for (const value of [raw, ...items]) {
    const text = value.trim();
    const number = text === '' ? Number.NaN : Number(text);
    if (!Number.isFinite(number)) continue;
    const token = fold(String(number));
    if (wholes.has(token)) continue;
    occurrences(token, (at) => {
      const [before, after] = [line[at - 1], line[at + token.length]];
      if (isDigit(before) || isDigit(after)) return;
      if (token.length < size && (isWordCharacter(before) || isWordCharacter(after))) inWord = true;
      else add(at, at + token.length);
    });
  }
  if (inWord) return undefined;
  for (const { text, keep } of credentialEchoes(raw)) {
    const echo = fold(text);
    occurrences(echo, (at) => add(at, at + echo.length - keep));
  }
  quotedSegments(line, add);
  const pieces = new Set<string>();
  for (const form of shownForms(raw)) {
    const lower = fold(form);
    for (let i = 0; i + size <= lower.length; i++) pieces.add(lower.slice(i, i + size));
  }
  if (pieces.size > 0) for (let i = 0; i + size <= n; i++) if (pieces.has(folded.slice(i, i + size))) add(i, i + size);

  // the masked runs without spaces at their ends (a piece of a value can start with one: the message's own space
  // stays), widened to whole surrogate pairs, then merged where that made them touch
  const runs: [number, number][] = [];
  let level = 0;
  let start = -1;
  for (let i = 0; i <= n; i++) {
    level += depth[i];
    if (level > 0 && start < 0 && i < n) start = i;
    if ((level <= 0 || i === n) && start >= 0) {
      let [from, to] = [start, i];
      start = -1;
      while (from < to && SPACE.test(line[from]!)) from += 1;
      while (to > from && SPACE.test(line[to - 1]!)) to -= 1;
      if (from === to) continue;
      if (from > 0 && isLowSurrogate(line.charCodeAt(from)) && isHighSurrogate(line.charCodeAt(from - 1))) from -= 1;
      if (to < n && isLowSurrogate(line.charCodeAt(to)) && isHighSurrogate(line.charCodeAt(to - 1))) to += 1;
      const last = runs[runs.length - 1];
      if (last && from <= last[1]) last[1] = Math.max(last[1], to);
      else runs.push([from, to]);
    }
  }

  // the text between the runs and a mask for each, up to MAX_SECRET_MESSAGE code points
  let shown = '';
  let budget = MAX_SECRET_MESSAGE;
  let cut = false;
  const show = (text: string): void => {
    if (cut || text === '') return;
    const chars = Array.from(text);
    if (chars.length <= budget) {
      shown += text;
      budget -= chars.length;
    } else {
      shown += chars.slice(0, budget).join('');
      cut = true;
    }
  };
  let from = 0;
  for (const [runStart, runEnd] of runs) {
    show(line.slice(from, runStart));
    if (!cut && budget >= MASK.length) {
      shown += MASK;
      budget -= MASK.length;
    } else {
      cut = true;
    }
    from = runEnd;
  }
  show(line.slice(from));
  if (!WORD_CHARACTER.test(shown.replaceAll(MASK, ''))) return undefined;
  return cut ? `${shown}…` : shown;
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
