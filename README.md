# @kldzj/env

Read environment variables into a typed, checked object when your app starts. Describe each variable once, with a
built-in type such as `{ type: 'port', default: 3000 }` or with a zod, valibot or arktype schema. `parseEnv` returns a
frozen object whose types follow from that description, or throws one error that lists every problem.

- **Any schema library, and no dependency on it.** zod, valibot, arktype or any other
  [Standard Schema](https://github.com/standard-schema/standard-schema) validator can check a variable. This package
  depends on none of them.
- **Short built-in types.** Numbers, ports, URLs, booleans, enums, lists and JSON need no schema library at all.
- **Every problem at once, secrets kept out of errors.** A missing variable, a bad port, an invalid URL and a broken
  rule across variables ("production needs `SITE_URL`") are reported together. The error never quotes a variable
  marked `secret`, and masks its value where a rule's own message repeats it ([what is masked](#secrets)).
- **Public variables written once.** For browser code in Next.js, each variable is one line,
  `[process.env.NEXT_PUBLIC_X, definition]`, and outside production a check catches a line that reads the wrong
  variable. In Vite, pass `import.meta.env` as a whole.

Node.js 22 or later · no dependencies · TypeScript 5.0 or later · zod, valibot, arktype or any Standard Schema
validator ([requirements](#requirements))

- [Install](#install)
- [Quick start](#quick-start)
- [Built-in types](#built-in-types)
- [Schemas and parsers](#schemas-and-parsers)
- [Rules across variables](#rules-across-variables)
- [Public variables](#public-variables)
- [Building without the variables (`next build`)](#building-without-the-variables-next-build)
- [Errors and secrets](#errors-and-secrets)
- [.env files](#env-files)
- [Migrating from v1](#migrating-from-v1)
- [Migrating from t3-env](#migrating-from-t3-env)
- [API](#api)

## Install

```sh
npm install @kldzj/env
```

Schema libraries are optional: install zod, valibot or arktype yourself if you use them.

## Quick start

```ts
// env.ts
import { parseEnv } from '@kldzj/env';
import * as z from 'zod';

export const env = parseEnv({
  DATABASE_URL: { type: 'url', secret: true },
  PORT: { type: 'port', default: 3000 },
  LOG_LEVEL: { type: 'enum', values: ['debug', 'info', 'warn'], default: 'info' },
  ALLOWED_ORIGINS: { type: 'list', optional: true },
  ADMIN_EMAIL: z.email(),
  STRIPE_KEY: { type: 'string', secret: true },
});
// env.PORT: number · env.LOG_LEVEL: 'debug' | 'info' | 'warn' · env.ALLOWED_ORIGINS: string[] | undefined
// env.DATABASE_URL, env.ADMIN_EMAIL, env.STRIPE_KEY: string
```

Import `env` wherever you need a variable. The variables are read once, when `env.ts` is first imported. If any of
them is missing or invalid, that import throws one `EnvError` listing every problem
([what it looks like](#errors-and-secrets)), so a misconfigured app stops at startup.

The examples are TypeScript, written as ES modules. For JavaScript, drop the type annotations; for CommonJS, use
`require()`.

## Built-in types

| `type` | Accepts (surrounding whitespace is ignored, except for `string`) | Result |
|---|---|---|
| `string` | any non-empty value, as given | `string` |
| `number` | a decimal number: `42`, `-1.5`, `.5`, `1e3`; not hex, `Infinity` or `NaN` | `number` |
| `integer` | a whole number such as `42` or `-7`, within the safe-integer range | `number` |
| `boolean` | `true`/`false`, `1`/`0`, `yes`/`no`, `on`/`off`, in any case | `boolean` |
| `port` | a whole number from 1 to 65535 | `number` |
| `url` | a URL with a scheme, such as `https://example.com` or `postgres://db/app`; not `localhost:3000` | `string`, not normalised |
| `enum` | one of `values`, matched exactly (case-sensitive); `values: []` is a type error | the union of `values` |
| `list` | a comma-separated list; items are trimmed and empty items dropped. `separator` changes the comma | `string[]` |
| `array` | v1's name for `list` | `string[]` |
| `json` | anything `JSON.parse` accepts | `unknown` |

Every built-in type also takes:

- `default`: the value when the variable is unset or empty, which makes the variable optional (with or without
  `optional: true`). It is your program's own value, so it is not checked at runtime, but its type is: a `port`'s
  default must be a number, and an `enum`'s default one of its `values`.
- `optional: true`: without a `default`, an unset or empty variable becomes `undefined`, and the type is
  `T | undefined`.
- `secret: true`: a problem never shows the value ([secrets](#secrets)).

Any other key is a type error at that key, such as a misspelt `secrte: true`, or a `separator` on a `string`.

An empty value (`FOO=`) counts as unset, for every kind of variable. A variable with neither `default` nor `optional`
that is unset is reported as `is missing`.

## Schemas and parsers

A variable can be any Standard Schema validator. Its output type is the variable's type.

```ts
import { parseEnv } from '@kldzj/env';
import * as z from 'zod';

export const env = parseEnv({
  SITE_URL: z.url(),
  WORKERS: z.coerce.number().int().min(1).default(4),
  SENTRY_DSN: z.url().optional(),
  WEBHOOK_SECRET: { schema: z.string().startsWith('whsec_'), secret: true },
});
// env.SITE_URL: string · env.WORKERS: number · env.SENTRY_DSN: string | undefined · env.WEBHOOK_SECRET: string
```

valibot and arktype work the same way:

```ts
import { parseEnv } from '@kldzj/env';
import * as v from 'valibot';
import { type } from 'arktype';

export const env = parseEnv({
  ADMIN_EMAIL: v.pipe(v.string(), v.email()),
  REGION: type("'eu' | 'us'"),
});
// env.ADMIN_EMAIL: string · env.REGION: 'eu' | 'us'
```

- The schema gets the value as a string. For numbers and booleans use the library's coercion (`z.coerce.number()`,
  `z.stringbool()`) or a built-in type.
- An unset or empty variable reaches the schema as `undefined`, so the schema's own `.optional()` and `.default()`
  decide. If the schema rejects `undefined`, the problem reads `is missing`.
- To mark a schema's variable secret, wrap it: `{ schema, secret: true }`. `secret` is the only option it takes:
  `default`, `optional`, `type` or `parser` next to `schema` is a type error and, at runtime, a definition error such
  as `has a default next to its schema: put the default in the schema`.
- A problem shows the schema's first message, followed by its path if it has one, such as `(at port)`.
- Schemas must be synchronous. An async one (such as zod's `.refine(async …)`) is reported as
  `uses an async schema; only synchronous schemas are supported`.

### Custom parsers

For a one-off conversion without a schema library, give a `parser`. It is called only for a value that is set and not
empty, as `parser(value, definition)`, and whatever it throws becomes the variable's problem:

```ts
import { parseEnv } from '@kldzj/env';

export const env = parseEnv({
  LAUNCH_DATE: {
    parser: (value) => {
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) throw new Error('is not a date');
      return date;
    },
  },
});
// env.LAUNCH_DATE: Date. With LAUNCH_DATE=soon, the problem reads: "soon": is not a date
```

`optional: true` makes it `Date | undefined`; `secret: true` hides both the value and the thrown message. A `default`
is used as given for an unset or empty value, without calling the parser (as in v1), so it must have the parser's
result type, such as `default: new Date(0)`: `default: 'now'` is a type error here. A `type` next to a `parser`,
which v1 accepted, still compiles and is ignored: the parser decides the type.

## Rules across variables

Some rules involve more than one variable: a live server needs its site address and a mail provider. Write each one
as a check, a function that gets the parsed variables and returns the problem it finds:

```ts
// env.ts
import { parseEnv } from '@kldzj/env';

export const env = parseEnv(
  {
    NODE_ENV: { type: 'enum', values: ['development', 'production', 'test'], default: 'development' },
    PORT: { type: 'port', default: 3000 },
    SITE_URL: { type: 'url', optional: true },
    MAIL_PROVIDER: { type: 'enum', values: ['postmark', 'ses'], optional: true },
  },
  {
    checks: [
      (env) =>
        env.NODE_ENV === 'production' && !env.SITE_URL && { name: 'SITE_URL', message: 'is required in production' },
      (env) =>
        env.NODE_ENV === 'production' &&
        !env.MAIL_PROVIDER && { name: 'MAIL_PROVIDER', message: 'is required in production' },
    ],
  },
);
```

Started with `NODE_ENV=production PORT=80a`, it reports the bad port and both rules in one `EnvError`:

```text
3 environment variables are invalid:
  PORT           "80a" is not a port (1–65535)
  SITE_URL       is required in production
  MAIL_PROVIDER  is required in production
```

- `env` has the result's type, so `env.SITE_URL` is `string | undefined` and a misspelt name is a type error. It is
  frozen, but the objects in it, such as a `json` value or a list, are the result's own: a check must not change them.
  Read `env` only while the check runs. One kept from an earlier call throws only when it reads a variable that was
  invalid in that call; its other variables silently return that call's values.
- A check returns an issue, `{ name, message }`, or an array of them, and `undefined`, `null` or `false` when the rule
  holds, so `condition && { name, message }` works. An issue is named after the variable to fix, one of the
  definition's: a misspelt `SITE_ULR` is a type error, and at runtime another name throws a `TypeError` that names the
  check.
- Checks run after every variable is read, also when some are invalid, so one start reports every problem. Their issues
  come after the variables' issues, in check order. A check that reads an invalid variable stops there and adds
  nothing, since that variable's own problem is listed. So keep one rule per check: an invalid `PORT` then silences only
  the checks that read `PORT`.
- Checks must be synchronous. A check that returns a promise, an `Error` (throw it instead) or anything else but
  issues or "no problem" throws a `TypeError` that names it (`checks[1] returned a promise; …`), also if it read an
  invalid variable. An error that a check throws is thrown as it is, unless the check read an invalid variable.
- The value of a `secret` variable is masked as `***` wherever a check's message quotes it, and so are the longer
  strings and numbers inside its parsed value, such as the token in a `json` variable, and the keys that look like
  tokens ([what is masked](#secrets)). An error that a check throws is not masked, so keep secrets out of it.
- With `skip: true`, no check runs. [`parsePublicEnv`](#parsepublicenvdefinition-options) takes `checks` too.

Names built in a loop need a type that lists them: a list `as const`, or one annotated as
`readonly ('SITE_URL' | 'MAIL_PROVIDER')[]`. A plain `string[]` could hold any name, so it does not compile. The two
rules above, as one check that reports each missing variable:

```ts
const requiredInProduction = ['SITE_URL', 'MAIL_PROVIDER'] as const;

// in checks:
(env) =>
  env.NODE_ENV === 'production' &&
  requiredInProduction.filter((name) => !env[name]).map((name) => ({ name, message: 'is required in production' })),
```

This check reads every listed variable, so one invalid variable silences all of it: a `SITE_URL` that is not a URL is
reported, but a missing `MAIL_PROVIDER` is then not. Keep rules that should be reported on their own in separate
checks, as above. To collect issues in an array, give it the names' type,
`const issues: EnvIssue<keyof typeof env & string>[] = []` (`EnvIssue` is a type from `@kldzj/env`); an
`EnvIssue[]` could hold any name, so returning it does not compile.

To write a check apart from the call, type it with `EnvCheck` and the variables it reads. It fits any definition that
has them:

```ts
import { parseEnv, type EnvCheck } from '@kldzj/env';

const needsSiteUrl: EnvCheck<{ readonly NODE_ENV: string; readonly SITE_URL: string | undefined }> = (env) =>
  env.NODE_ENV === 'production' && !env.SITE_URL && { name: 'SITE_URL', message: 'is required in production' };

export const env = parseEnv(
  {
    NODE_ENV: { type: 'string', default: 'development' },
    SITE_URL: { type: 'url', optional: true },
  },
  { checks: [needsSiteUrl] },
);
```

In the same call as a check written apart, annotate each parser's parameter, `parser: (value: string) => …`. Without
it, TypeScript reports the parser's variable as a key the definition does not have, and `value` as implicitly `any`.

## Public variables

Browser code sees only the variables the bundler builds into it. `parsePublicEnv`, from `@kldzj/env/public`, checks
them the way `parseEnv` checks server variables, and is safe to import from client code.

### Next.js

Next.js builds a `NEXT_PUBLIC_` variable into browser code only where the code spells out
`process.env.NEXT_PUBLIC_…`. So each entry passes its value next to its definition, as `[value, definition]`:

```ts
// env.public.ts: safe to import in client components
import { parsePublicEnv } from '@kldzj/env/public';
import * as z from 'zod';

export const publicEnv = parsePublicEnv({
  NEXT_PUBLIC_SITE_URL: [process.env.NEXT_PUBLIC_SITE_URL, z.url()],
  NEXT_PUBLIC_SENTRY: [process.env.NEXT_PUBLIC_SENTRY, { type: 'boolean', default: false }],
});
// publicEnv.NEXT_PUBLIC_SITE_URL: string · publicEnv.NEXT_PUBLIC_SENTRY: boolean
```

The key must be the variable's own name: outside production, `parsePublicEnv` compares the value of each
`[value, definition]` entry with `process.env[key]` on the server, which catches a line that passes the wrong
variable, or no value at all (`[undefined, …]` or `['', …]` while `process.env[key]` is set). This copy-paste slip

```ts
import { parsePublicEnv } from '@kldzj/env/public';
import * as z from 'zod';

export const publicEnv = parsePublicEnv({
  NEXT_PUBLIC_SITE_URL: [process.env.NEXT_PUBLIC_SITE_URL, z.url()],
  NEXT_PUBLIC_API_URL: [process.env.NEXT_PUBLIC_SITE_URL, z.url()], // only the key was changed
});
```

fails with:

```text
1 environment variable is invalid:
  NEXT_PUBLIC_API_URL  is given a different value than process.env.NEXT_PUBLIC_API_URL — check that the line reads [process.env.NEXT_PUBLIC_API_URL, …]
```

A line left unset while the server has the variable fails the same way:

```text
1 environment variable is invalid:
  NEXT_PUBLIC_SITE_URL  is unset, but process.env.NEXT_PUBLIC_SITE_URL is set — check that the line reads [process.env.NEXT_PUBLIC_SITE_URL, …]
```

The check runs whenever `NODE_ENV` is not `production`: under `next dev`, in tests, and when `NODE_ENV` is unset. It
is skipped in production, where the values built into the code can legitimately differ from the server's environment,
for example in a build promoted from staging. It is also skipped in the browser, and for plain definitions (see Vite
below), which read their value by name. A line is compared only when `process.env[key]` is set: when it is unset or
empty, there is nothing to compare with.

### Vite

Vite replaces `import.meta.env` with an object of its public variables (those starting with `VITE_`), so pass that
object as `env` and write plain definitions:

```ts
// env.public.ts
import { parsePublicEnv } from '@kldzj/env/public';
import * as z from 'zod';

export const publicEnv = parsePublicEnv(
  {
    VITE_API_URL: z.url(),
    VITE_DEBUG: { type: 'boolean', default: false },
  },
  { env: import.meta.env },
);
```

Plain definitions and `[value, definition]` entries can be mixed. Without `env`, a plain definition is a definition
error (`pass its value: [process.env.VITE_API_URL, …]`). The mismatch check is for Next.js: Vite does not put its
variables into `process.env`.

### Rules for both

- A definition is anything `parseEnv` accepts, except `secret`: a public variable ends up in the browser bundle.
  `secret: true` is a type error, and a definition error at runtime.
- The checks, the `EnvError` and the frozen result are the same as `parseEnv`'s.

### Server variables stay on the server

`parseEnv` throws when it runs in a browser, so a server `env.ts` imported into client code by mistake fails with a
clear message instead of producing `undefined` values:

```text
parseEnv() reads server environment variables and ran in browser code. Import public variables from a module that uses parsePublicEnv() from '@kldzj/env/public' instead.
```

It counts as a browser when `window` and `document` exist and `process.versions.node` does not. Tests in jsdom or
happy-dom and Electron renderers with Node integration are not affected, nor is a call that passes `options.env`.

## Building without the variables (`next build`)

`next build` runs your server code: it imports every route to collect its settings, and it renders the pages it can
prerender. So a server `env.ts` with a top-level `parseEnv` runs during the build, and a build without the server's
variables, such as a Docker image built once and configured where it runs, fails in "Collecting page data" with
`DATABASE_URL  is missing`. A page marked `export const dynamic = 'force-dynamic'` fails the same way: Next.js still
imports it.

For such a build, pass `skip`:

```ts
// env.ts
import { parseEnv } from '@kldzj/env';

export const env = parseEnv(
  {
    DATABASE_URL: { type: 'url', secret: true },
    PORT: { type: 'port', default: 3000 },
  },
  { skip: process.env.SKIP_ENV_CHECK === '1' },
);
```

and set the variable for the build command only, as in this Dockerfile line:

```dockerfile
RUN SKIP_ENV_CHECK=1 npm run build
```

With `skip: true`, `parseEnv` still checks the definitions (a mistake there still fails the build) and still throws in
browser code, but it reads no variable. It returns an object with every defined key, and reading any of them throws
an `EnvError`:

```text
DATABASE_URL was read, but environment checking was skipped (parseEnv() ran with skip: true). Set it for this build and turn skip off, or read it only at request time.
```

Only reading a value throws: `await`, `console.log`, `in` and `Object.keys` work on the object, while spreading it or
passing it to `JSON.stringify` reads every value and so throws.

- **A page rendered per request** reads the values when the server runs, where they are set and checked. In the App
  Router, `await connection()` from `next/server` before the first read makes a page render per request (as do
  `cookies()` and `headers()`):

  ```tsx
  // app/status/page.tsx
  import { connection } from 'next/server';
  import { env } from '../../env';

  export default async function StatusPage() {
    await connection(); // rendered per request, so env is read when the server runs
    return <p>Database host: {new URL(env.DATABASE_URL).hostname}</p>;
  }
  ```

- **A module that reads a value when it is imported fails the build**, even if every page renders per request:
  Next.js imports it with the routes that use it, so the read throws the skip error in "Collecting page data". That
  is the usual shape of a client set up at the top of a module, such as
  `export const pool = new Pool({ connectionString: env.DATABASE_URL })` or `new Stripe(env.STRIPE_KEY)`. Create
  such a client lazily, on first use:

  ```ts
  // db.ts
  import { Pool } from 'pg';
  import { env } from './env';

  let pool: Pool | undefined;

  // Created on the first call, at request time, not when next build imports this module.
  export function db(): Pool {
    pool ??= new Pool({ connectionString: env.DATABASE_URL });
    return pool;
  }
  ```

  Pages and route handlers then call `db().query(…)` when they handle a request.

- **A page that Next.js prerenders** and that reads a value gets that error during the build, so the build fails and
  names the variable. Make the page render per request, or build with the variables set and without
  `SKIP_ENV_CHECK`: a prerendered page keeps the values it was built with.
- **Never set `SKIP_ENV_CHECK` where the app runs.** With `skip`, nothing is checked at startup, and every read throws.
  In a Dockerfile, set it on the `RUN` line as above, not with `ENV`, which the running container keeps.

`parsePublicEnv` has no `skip`: Next.js builds public variables into the code, so `next build` needs them anyway.

## Errors and secrets

Started with this environment, the [quick start](#quick-start)'s `env.ts`

```sh
DATABASE_URL=db.internal:5432/app PORT=80a LOG_LEVEL=verbose ADMIN_EMAIL=admin@localhost node server.js
```

throws an `EnvError` whose message lists every problem, in definition order:

```text
5 environment variables are invalid:
  DATABASE_URL  is invalid (value hidden)
  PORT          "80a" is not a port (1–65535)
  LOG_LEVEL     "verbose" is not one of debug, info, warn
  ADMIN_EMAIL   "admin@localhost": Invalid email address
  STRIPE_KEY    is missing
```

`err.issues` has the same problems as `{ name, message }` objects, such as
`{ name: 'PORT', message: '"80a" is not a port (1–65535)' }`. Each variable has at most one problem of its own (for a
schema, the schema's first message); [checks](#rules-across-variables) can add more. Mistakes in the definition
itself, such as an unknown `type` or an `enum` without `values`, are an `EnvError` too, thrown before any value is
read.

### Secrets

- With `secret: true`, a problem reads only `is missing` or `is invalid (value hidden)`, or, for an async schema,
  `uses an async schema; only synchronous schemas are supported`, which says nothing about the value. Neither the value
  nor a schema's or parser's message (which can quote the value) appears in the error's `message`, `issues` or
  `stack`, and the error has no `cause`.
- Other values are quoted, cut at 40 characters (`…`), with the credentials in a URL masked:
  `postgres://app:hunter2@db/app` shows as `"postgres://***@db/app"`, also where a schema's or parser's message repeats
  the value, or only its user, its password or all of the credentials together (each one of 6 characters or more that does not also occur in the rest of the value).
  Still mark connection strings and API keys `secret: true`: masking covers only the user and password in a URL, and
  the rest of the value is shown.
- In the messages of the issues that [checks](#rules-across-variables) return, the value of every `secret` variable is
  masked as `***`, whatever its length: as given, as parsed (a number as its text), JSON-escaped, and its URL
  credentials alone (as above). Inside a parsed object or array, such as a `json` value or a list, every string and
  number of 6 characters or more is masked too, however deeply nested; shorter ones (`eu`, `3`) are likely words
  elsewhere in the message. An object key there is masked when it looks like a token: 6 characters or more, and a digit
  (`sk_live_51Hx…`, a UUID) or 20 characters or more. So a field name with a digit, such as `s3_bucket` or `oauth2`, is
  masked too, which is the safe direction. A key that reads like a word (`production`, `enabled`, `client_email`) stays
  readable, so a message can say "is required in production"; the cost is that a secret key without a digit and under 20
  characters is shown, so keep secrets in values, not keys. Only plain data is read: not what a getter returns, nor the
  entries of a `Map` or `Set`. Where the message's line would show a secret that a check split across lines, the message
  becomes that line, masked.
- Every occurrence is masked, so a very short secret garbles the message: with the secret `e`, `is required` reads
  `is r***quir***d`. That is the safe direction, but a dummy secret such as `x` in a test fixture does it too.
- An error that a check throws is thrown as it is, not masked: don't quote a secret in it.
- `json` problems never quote the value: they read `is not valid JSON`.

### Handling the error

`parseEnv` only throws; printing and exiting are up to you. To print just the list, without a stack trace:

```ts
import { EnvError, parseEnv } from '@kldzj/env';

function loadEnv() {
  try {
    return parseEnv({
      DATABASE_URL: { type: 'url', secret: true },
      PORT: { type: 'port', default: 3000 },
    });
  } catch (err) {
    if (!(err instanceof EnvError)) throw err;
    console.error(err.message);
    process.exit(1);
  }
}

export const env = loadEnv();
```

## .env files

This package reads `process.env`; it does not load files. Node.js does that itself:

```sh
node --env-file=.env server.js
```

or, from code, before `parseEnv` runs:

```ts
import { parseEnv } from '@kldzj/env';

process.loadEnvFile(); // .env in the working directory; throws if there is none
export const env = parseEnv({ PORT: { type: 'port', default: 3000 } });
```

Either way, variables already set in the environment win over the file. `--env-file-if-exists=.env` (Node.js 22.9 or
later) ignores a missing file. Next.js and Vite load `.env` files themselves.

## Migrating from v1

v2 keeps v1's API: `parseEnv(definition, options)`, `type`, `optional`, `default` (with or without `optional: true`),
`parser` (still called as `parser(value, definition)`), the `env` option and the `ParsedEnv` and `ParseEnvOptions`
types. Correct v1 definitions still type-check, including a `type` next to a `parser`
(`{ type: 'string', parser: (value) => new Date(value) }`): the parser decides the type, and `type` is ignored, as in
v1. What changes:

| v1 | v2 |
|---|---|
| no minimum Node.js version; TypeScript 4 | Node.js 22 or later; TypeScript 5.0 or later |
| `number`: `'abc'` became `NaN`, `'0x10'` `16`, `' '` `0` | decimal numbers only: `'abc'`, `'0x10'` and `' '` throw |
| `boolean`: `'1'` and `'true'` were `true`, anything else `false` | `true/false`, `1/0`, `yes/no`, `on/off` in any case; anything else throws |
| an empty value (`FOO=`) became `''`, `0`, `false` or `['']`, and was passed to `parser` | it counts as unset: the `default`, `undefined` if optional, else `is missing` |
| `array`: `'a, b'` became `['a', ' b']` | items are trimmed and empty items dropped: `['a', 'b']` |
| a plain `Error` for the first missing variable; a parser's error thrown as it was | one `EnvError` listing every problem, including what parsers throw |
| `throwOnNaN: true` to reject `NaN` | always on; the option is accepted and ignored |
| `defaultParser` | removed: give the variable a `parser` or a schema |
| a key that the definition's kind does not have, such as a misspelt `secrte: true`, was ignored | a type error at that key (at runtime it is still ignored) |
| a parser's `default` of another type, such as `{ parser: (value) => new Date(value), default: 'now' }`, compiled and was typed as the parser's result (here `Date`), though it is returned as given | a type error: make the default the parser's type, or widen the parser's return type |
| an optional variable without a value was left out of the result | it is there, as `undefined` |
| a plain object | frozen, with `readonly` keys in its type |
| deep imports such as `@kldzj/env/dist/parser` | only `@kldzj/env`, `@kldzj/env/public` and `@kldzj/env/package.json`; anything else fails with `ERR_PACKAGE_PATH_NOT_EXPORTED` |
| ran in browser code | `parseEnv` throws there unless `options.env` is passed ([why](#server-variables-stay-on-the-server)) |
| `Env`; values of a definition annotated `: Env` typed `any` | `Env` is a deprecated alias of `EnvDefinition`; such values are `unknown` (use [`as const satisfies`](#definitions-in-variables-and-wrappers) instead) |
| a wrapper `function load<E extends Env>(definition: E) { return parseEnv(definition); }` | `<const D extends CheckedDefinition<D>>(definition: D)`; one that merges definitions needs a cast ([wrappers](#definitions-in-variables-and-wrappers)) |

The changes are listed in full in the [changelog](CHANGELOG.md).

## Migrating from t3-env

[t3-env](https://env.t3.gg)'s `createEnv` puts server and client variables in one `env` object that works on both
sides. Here they are two modules: a server module that calls `parseEnv`, and a public module that calls
`parsePublicEnv` from `@kldzj/env/public`. Your schemas carry over unchanged: a zod, valibot or arktype schema is a
variable definition.

A typical Next.js `env.ts` for t3-env

```ts
// src/env.ts
import { createEnv } from '@t3-oss/env-nextjs';
import * as z from 'zod';

export const env = createEnv({
  server: {
    DATABASE_URL: z.url(),
    SITE_URL: z.url().optional(),
  },
  client: {
    NEXT_PUBLIC_SENTRY_DSN: z.url().optional(),
  },
  shared: {
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  },
  experimental__runtimeEnv: {
    NEXT_PUBLIC_SENTRY_DSN: process.env.NEXT_PUBLIC_SENTRY_DSN,
    NODE_ENV: process.env.NODE_ENV,
  },
  emptyStringAsUndefined: true,
  skipValidation: !!process.env.SKIP_ENV_VALIDATION,
  createFinalSchema: (shape, isServer) =>
    z.object(shape).refine((env) => !isServer || env.NODE_ENV !== 'production' || env.SITE_URL !== undefined, {
      error: 'is required in production',
      path: ['SITE_URL'],
    }),
});
```

becomes a server module

```ts
// src/env.ts: server code only
import { parseEnv } from '@kldzj/env';
import * as z from 'zod';

export const env = parseEnv(
  {
    DATABASE_URL: { schema: z.url(), secret: true },
    SITE_URL: z.url().optional(),
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  },
  {
    skip: !!process.env.SKIP_ENV_VALIDATION,
    checks: [
      (env) =>
        env.NODE_ENV === 'production' && !env.SITE_URL && { name: 'SITE_URL', message: 'is required in production' },
    ],
  },
);
```

and a public module:

```ts
// src/env.public.ts: safe to import in client components
import { parsePublicEnv } from '@kldzj/env/public';
import * as z from 'zod';

export const publicEnv = parsePublicEnv({
  NEXT_PUBLIC_SENTRY_DSN: [process.env.NEXT_PUBLIC_SENTRY_DSN, z.url().optional()],
  NODE_ENV: [process.env.NODE_ENV, z.enum(['development', 'test', 'production']).default('development')],
});
```

Code that read a public value from `env` reads it from `publicEnv`. [Public variables → Next.js](#nextjs) explains the
`[process.env.NEXT_PUBLIC_…, schema]` entries, and the check that catches an entry that passes the wrong variable.

What each option of `createEnv` becomes:

| t3-env | @kldzj/env |
|---|---|
| `server` | the definition of `parseEnv`, in a module that only server code imports. Schemas carry over as they are; `{ schema, secret: true }` keeps a value out of error messages |
| `client` | the definition of `parsePublicEnv` from `@kldzj/env/public`, in a module of its own: `[process.env.NEXT_PUBLIC_X, schema]` for each variable in Next.js, or plain entries with `{ env: import.meta.env }` in Vite ([public variables](#public-variables)) |
| `shared` | none: define the variable in both modules (see below) |
| `clientPrefix` | none: the bundler builds only its own prefixed variables (`NEXT_PUBLIC_`, `VITE_`) into browser code, and the public module lists only those |
| `runtimeEnv`, `runtimeEnvStrict`, `experimental__runtimeEnv` | the server module reads `process.env` itself (or `options.env`). In the public module, each Next.js entry passes its own `process.env.NEXT_PUBLIC_X`, as `experimental__runtimeEnv` listed them; Vite passes `{ env: import.meta.env }` |
| `skipValidation` | `skip` in `parseEnv`, but reading a value then throws (see below). `parsePublicEnv` has no `skip`: Next.js builds public values into the code, so the build needs them anyway |
| `emptyStringAsUndefined` | always on: an empty value counts as unset, so a `default` or `.default()` applies |
| `createFinalSchema` | `checks`: functions that return an issue for each broken rule across variables ([rules across variables](#rules-across-variables)). They do not transform the result: compute derived values in your own code |
| `onValidationError` | catch the `EnvError` that `parseEnv` throws; its `issues` list every problem ([handling the error](#handling-the-error)) |
| `onInvalidAccess` | none: server variables are never in browser code, and `parseEnv` throws as soon as browser code imports the server module (see below) |
| `extends`, presets such as `vercel()` | none: define the platform variables you read, such as `VERCEL_URL: { type: 'string', optional: true }`. A definition shared by several apps can be spread into each call ([definitions in variables](#definitions-in-variables-and-wrappers)) |
| `isServer` | none: `parseEnv` throws in a real browser (`window` and `document` exist, `process.versions.node` does not) unless `options.env` is passed. Tests in jsdom or happy-dom count as the server |

Three things work differently:

1. **`parseEnv` throws when browser code imports the server module, not when it reads a server variable.** With
   t3-env, one `env` object served both sides, and only reading a server variable in the browser threw. So a shared
   utility that browser code imports must not import the server module at all, not even to read a public value from
   it: move public values to the public module, and import that ([why](#server-variables-stay-on-the-server)).
2. **With `skip: true`, reading a value throws.** t3-env's `skipValidation` handed back the raw, unchecked values.
   Code that reads a variable when its module loads, such as a client created at the top of a module, fails a build
   that skips; read the variable when it is used instead
   ([building without the variables](#building-without-the-variables-next-build)).
3. **There is no shared group.** A variable that both sides need, such as `NODE_ENV`, is defined in both modules, as
   in the example above. Next.js builds `process.env.NODE_ENV` into browser code too.

## API

```ts
import { parseEnv, EnvError, type EnvDefinition, type CheckedDefinition, type ParsedEnv, type EnvCheck } from '@kldzj/env';
import { parsePublicEnv } from '@kldzj/env/public';
```

### `parseEnv(definition, options?)`

Reads every variable in `definition` from `options.env`, or from `process.env` if it is not given, and returns a frozen
object with exactly the keys of `definition` (an optional variable without a value is there as `undefined`). Throws an
`EnvError`:

- for mistakes in the definition (an unknown `type`, an `enum` without `values`, a `schema` that is not a Standard
  Schema, …), before any value is read. Its first line then reads `2 environment variable definitions are invalid:`
  (with the count);
- for every variable that is missing or invalid, and every issue that `options.checks` return
  ([rules across variables](#rules-across-variables));
- in a browser, unless `options.env` is passed ([browser check](#server-variables-stay-on-the-server)).

With `skip: true`, it checks the definitions but reads no variable, and returns an object with every key of
`definition` whose values throw an `EnvError` when read ([building without the
variables](#building-without-the-variables-next-build)).

Each key of `definition` is a variable's name, and its value one of:

| Definition | Type of the result |
|---|---|
| `{ type, default?, optional?, secret? }` and `values` (`enum`) or `separator` (`list`) | see [Built-in types](#built-in-types) |
| a Standard Schema, such as `z.url()` | the schema's output |
| `{ schema, secret? }` | the schema's output |
| `{ parser: (value: string, definition) => T, default?, optional?, secret? }` | `T`, or `T \| undefined` with `optional: true` and no `default`. A `default` must be a `T`: it is returned as given, not passed through the parser |

A key that the definition's kind does not have, such as a misspelt `secrte`, is a type error at that key; at runtime
it is ignored, as in v1. A bare schema is not checked for extra keys: it carries its own properties.

| Option | Type | Default | Meaning |
|---|---|---|---|
| `env` | `{ [name: string]: string \| undefined }` | `process.env` | where to read the variables from (its own keys only). Passing it also skips the browser check |
| `skip` | `boolean` | `false` | for build steps such as `next build`: check the definitions, read no variable. Reading a value of the result throws. Never set it where the app runs |
| `checks` | `EnvCheck[]` | none | rules across variables, such as "production needs `SITE_URL`": each gets the parsed variables and returns an issue named after one of them, an array of them, or `undefined`, `null` or `false`. Their issues join the variables' issues in the one `EnvError` ([rules across variables](#rules-across-variables)) |
| `throwOnNaN` | `boolean` | none | deprecated; no effect, invalid numbers always throw |

### `parsePublicEnv(definition, options?)`

From `@kldzj/env/public`, for code that runs in the browser ([public variables](#public-variables)). Each entry of
`definition` is `[value, definition]` or, with `options.env`, a plain definition read from `env` by name. Definitions
cannot be `secret`. Same checks, errors and frozen result as `parseEnv`, without the browser check. On the server,
outside production (`NODE_ENV` is not `production`), a `[value, definition]` entry whose value differs from
`process.env[key]`, or is unset while `process.env[key]` is set, is a problem.

| Option | Type | Default | Meaning |
|---|---|---|---|
| `env` | `{ [name: string]: unknown }` | none | where plain definitions read their values (Vite: `import.meta.env`) |
| `checks` | `EnvCheck[]` | none | rules across variables, as in `parseEnv` ([rules across variables](#rules-across-variables)) |

### `EnvError`

`class EnvError extends Error`, thrown by both functions, with `name` `'EnvError'` and
`issues: readonly { name: string; message: string }[]`: one per variable with a problem, in definition order, then
those that `options.checks` return, in check order, with secret values masked in their messages. Its `message` is a
header line and one aligned line per issue. The header counts the variables with a problem
(`2 environment variables are invalid:`). The browser check's error has no issues, only its message.
Reading a value under `skip` throws one with a single issue for that variable, and a one-line message that starts
with its name.
`@kldzj/env` and `@kldzj/env/public` export the same class, so `instanceof` works with either.

### Definitions in variables, and wrappers

`parseEnv` reads the literal types of a definition written in the call. For a definition kept in a variable, use
`as const satisfies EnvDefinition` (for one variable's definition, `as const satisfies StringVar`, `PortVar`, …): it
checks the definition and keeps those types. Without `as const`, an enum's `values` widen to `string`. A type
annotation loses them: with `const definition: EnvDefinition = …`, every value is `unknown`, and
`const name: StringVar = { type: 'string', optional: true }` drops the `| undefined`.

`parseEnv` also checks that an enum has values and that its `default` is one of them, that a parser's `default` has
the parser's type, and that no definition has a key its kind does not have. A generic function that passes its
definition on to `parseEnv` needs the same constraint, `CheckedDefinition`, which gives it these checks; one that
merges definitions needs a cast:

```ts
import { parseEnv, type CheckedDefinition, type EnvDefinition, type ParsedEnv } from '@kldzj/env';

const common = {
  NODE_ENV: { type: 'enum', values: ['development', 'production', 'test'], default: 'development' },
  LOG_LEVEL: { type: 'enum', values: ['debug', 'info', 'warn'], default: 'info' },
} as const satisfies EnvDefinition;

export function loadEnv<const D extends CheckedDefinition<D>>(definition: D) {
  return parseEnv(definition);
}

export function loadServiceEnv<const D extends CheckedDefinition<D>>(definition: D) {
  return parseEnv({ ...common, ...definition } as EnvDefinition) as ParsedEnv<typeof common & D>;
}

export const env = loadServiceEnv({ PORT: { type: 'port', default: 3000 } });
// env.NODE_ENV: 'development' | 'production' | 'test' · env.LOG_LEVEL: 'debug' | 'info' | 'warn' · env.PORT: number
```

### Types

From `@kldzj/env`:

- `EnvDefinition`: variable names mapped to `VarDefinition`s. `VarDefinition`: one variable, a `BuiltinVar`, a
  `StandardSchemaV1`, a `SchemaVar` or a `ParserVar`.
- `BuiltinVar`: one of `StringVar`, `NumberVar`, `IntegerVar`, `BooleanVar`, `PortVar`, `UrlVar`, `EnumVar`, `ListVar`
  and `JsonVar`. `SchemaVar`: `{ schema, secret? }`. `ParserVar<T>`: `{ parser, default?, optional?, secret? }`, and
  a deprecated `type`, which is ignored.
- `ParsedEnv<D>`: what `parseEnv` returns for a definition `D`; `VarOutput<V>`: the type one variable produces.
- `CheckedDefinition<D>`: the constraint `parseEnv` puts on its definition.
- `ParseEnvOptions<D>`, the options; `ParseEnvOptions` alone takes checks for any definition.
- `EnvCheck<E, N>`: a check that gets `env` of type `E`, such as `EnvCheck<ParsedEnv<typeof definition>>`, or an
  object type with only the variables it reads; its issues are named `N`, by default one of `E`'s keys.
- `EnvIssue<N>` (`{ name, message }`, with a `name` of type `N`, `string` by default) and `StandardSchemaV1` (the
  Standard Schema interface).
- `Env`: deprecated, v1's name for `EnvDefinition`.

From `@kldzj/env/public`: `PublicEnvDefinition`, `PublicEntry` (one entry), `PublicVarDefinition`,
`ParsedPublicEnv<D>`, `ParsePublicEnvOptions<D>` and `CheckedPublicDefinition<D>`, the counterparts of the above, and
`EnvCheck`, `EnvIssue` and `StandardSchemaV1`.

### Requirements

- Node.js 22 or later.
- TypeScript 5.0 or later for the types. zod 4 itself supports TypeScript 5.5 or later.
- Schemas: zod 4 and 3.25 or later, valibot 1 and arktype 3 are tested; any other validator that implements Standard
  Schema v1 works too.
- The package is CommonJS: `require('@kldzj/env')` and `import { parseEnv } from '@kldzj/env'` both work.

## License

[MIT](LICENSE)
