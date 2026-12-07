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

const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;
const INTEGER = /^[+-]?\d+$/;
const PORT = /^\d+$/;
const SCHEME = /^[a-z][a-z\d+.-]*:\/\//i;
const TRUE_WORDS = new Set(['true', '1', 'yes', 'on']);
const FALSE_WORDS = new Set(['false', '0', 'no', 'off']);

const ok = (value: unknown) => ({ ok: true, value }) as const;
const fail = (raw: string, what: string) => ({ ok: false, message: `${formatValue(raw)} ${what}` }) as const;

function isUrl(trimmed: string): boolean {
  if (!SCHEME.test(trimmed)) return false;
  try {
    const url = new URL(trimmed);
    return !/^https?:$/.test(url.protocol) || url.host !== '';
  } catch {
    return false;
  }
}

/** Build the checker for a built-in type. Throws `TypeError` for a bad definition. */
export function builtinCheck(def: {
  type: BuiltinTypeName;
  values?: readonly string[];
  separator?: string;
}): Check {
  switch (def.type) {
    case 'string':
      return (raw) => ok(raw);
    case 'number':
      return (raw) => {
        const t = raw.trim();
        return NUMBER.test(t) && Number.isFinite(Number(t)) ? ok(Number(t)) : fail(raw, 'is not a number');
      };
    case 'integer':
      return (raw) => {
        const t = raw.trim();
        return INTEGER.test(t) && Number.isSafeInteger(Number(t)) ? ok(Number(t)) : fail(raw, 'is not an integer');
      };
    case 'boolean':
      return (raw) => {
        const t = raw.trim().toLowerCase();
        if (TRUE_WORDS.has(t)) return ok(true);
        if (FALSE_WORDS.has(t)) return ok(false);
        return fail(raw, 'is not a boolean (true/false, 1/0, yes/no, on/off)');
      };
    case 'port':
      return (raw) => {
        const t = raw.trim();
        const n = Number(t);
        return PORT.test(t) && n >= 1 && n <= 65535 ? ok(n) : fail(raw, 'is not a port (1–65535)');
      };
    case 'url':
      return (raw) => {
        const t = raw.trim();
        return isUrl(t) ? ok(t) : fail(raw, 'is not a URL with a scheme (like https://)');
      };
    case 'enum': {
      const values = def.values;
      if (!Array.isArray(values) || values.length === 0) throw new TypeError('enum needs a non-empty values array');
      return (raw) => {
        const t = raw.trim();
        return values.includes(t) ? ok(t) : fail(raw, `is not one of ${values.join(', ')}`);
      };
    }
    case 'list':
    case 'array': {
      const separator = def.separator ?? ',';
      return (raw) =>
        ok(
          raw
            .split(separator)
            .map((item) => item.trim())
            .filter((item) => item !== ''),
        );
    }
    case 'json':
      return (raw) => {
        try {
          return ok(JSON.parse(raw));
        } catch {
          // no value echoed: JSON often carries secrets, and JSON.parse's own message quotes input
          return { ok: false, message: 'is not valid JSON' };
        }
      };
    default:
      throw new TypeError(`unknown type ${JSON.stringify(String(def.type))}`);
  }
}
