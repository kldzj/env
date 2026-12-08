# @kldzj/env

Read environment variables into a typed, checked object when your app starts. Describe each variable once, with a
built-in type such as `{ type: 'port', default: 3000 }` or with a zod, valibot or arktype schema. `parseEnv` returns a
frozen object whose types follow from that description, or throws one error that lists every problem.

- **Any schema library, and no dependency on it.** zod, valibot, arktype or any other
  [Standard Schema](https://github.com/standard-schema/standard-schema) validator can check a variable. This package
  depends on none of them.
- **Short built-in types.** Numbers, ports, URLs, booleans, enums, lists and JSON need no schema library at all.
- **Every problem at once, secrets kept out of errors.** A missing variable, a bad port, an invalid URL and a broken
  rule across variables ("production needs `SITE_URL`") are reported together. For a variable marked `secret`, the
  error says what is wrong without quoting the value, and masks it where a schema's, parser's or rule's own message
  repeats it ([what is masked](#secrets)).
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

2.0.0 is a release candidate, published under the `next` tag (stable 2.0.0 will drop the `@next`):

```sh
npm install @kldzj/env@next
pnpm add @kldzj/env@next
yarn add @kldzj/env@next
bun add @kldzj/env@next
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
([what it looks like](#errors-and-secrets)), so a misconfigured Node.js server stops at startup;
[`onError: 'exit'`](#handling-the-error) prints the list without a stack trace.

In Next.js, a module is first imported by the first request that needs it, so make the server import `env.ts` when it
starts: [Next.js: stop at startup](#nextjs-stop-at-startup). If `next build` fails with
`Failed to collect configuration` and an `EnvError`, see
[building without the variables](#building-without-the-variables-next-build).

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
| `url` | a URL with a scheme and `//`, such as `https://example.com` or `postgres://db/app`, and no whitespace inside; http and https need a host. Not `localhost:3000`. `protocols` limits the schemes ([below](#urls)) | `string`, as given |
| `enum` | one of `values`, matched exactly (case-sensitive); `values: []` is a type error | the union of `values` |
| `list` | a comma-separated list; items are trimmed and empty items dropped. `separator` changes the comma, and `item` checks each item ([below](#lists)) | `string[]`, or a list of the item's type |
| `array` | v1's name for `list` | as `list` |
| `json` | anything `JSON.parse` accepts | `unknown` |

Every built-in type also takes:

- `default`: the value when the variable is unset or empty, which makes the variable optional (with or without
  `optional: true`). It is your program's own value, so it is not checked at runtime, but its type is: a `port`'s
  default must be a number, and an `enum`'s default one of its `values`.
- `optional: true`: without a `default`, an unset or empty variable becomes `undefined`, and the type is
  `T | undefined`.
- `secret: true`: a problem says what is wrong without showing the value, such as `is not a port (1–65535)`
  ([secrets](#secrets)).

Any other key is a type error at that key that names it, such as a misspelt `secrte: true`
(`Type 'true' is not assignable to type '"secrte is not an option of this variable"'`), or a `separator` on a
`string`. The other variables keep their types meanwhile, unless the definition has a parser whose parameter is not
typed: then each value of the result reads as `unknown` until the mistake is fixed.

### URLs

`url` accepts any scheme, as `z.url()` and the other libraries' URL checks do. It needs a scheme and `//`, so
`javascript:alert(1)` fails, but `ftp://example.com` passes. To allow only some schemes, list them, without the
colon:

```ts
import { parseEnv } from '@kldzj/env';

export const env = parseEnv({
  SITE_URL: { type: 'url', protocols: ['http', 'https'] },
});
// SITE_URL=ftp://example.com fails: "ftp://example.com" is not an http or https URL
```

Schemes match in any case, and `protocols: []` is a type error.

The value is returned as given, not normalised. So the URL parser must accept it, and it must not contain whitespace
or control characters: the parser would encode a space (in a password, say) and drop a tab or a line break, while
your app gets the value as written. Percent-encode them instead (a space is `%20`), and a `/`, `?` or `#` in a user
or password too, and in http, https, ws, wss and ftp URLs also a `\`. A problem says in words which part is wrong, so
a secret's problem, which never shows the value, says it too:

```ts
import { parseEnv } from '@kldzj/env';

export const env = parseEnv({
  DATABASE_URL: { type: 'url', secret: true },
  REDIS_URL: { type: 'url', secret: true },
  SITE_URL: { type: 'url' },
});
```

With `DATABASE_URL=postgres://app:hunter 2@db/app`, `REDIS_URL=redis://default:p4ss/w0rd@cache:6379` and
`SITE_URL=https://example.com:99999`:

```text
3 environment variables are invalid:
  DATABASE_URL  is not a valid URL: it contains a space
  REDIS_URL     is not a valid URL: a /, ? or # in the password must be percent-encoded
  SITE_URL      "https://example.com:99999" is not a valid URL: the port must be a number from 0 to 65535
```

Other problems say, after `is not a valid URL:`, that

- the host contains a character that is not allowed, or the host is missing
- the host is not a valid domain name, or the host ends in a number but is not a valid IPv4 address
- an IPv6 address must be in square brackets, the IPv6 address has no closing `]`, or the host is not a valid IPv6
  address
- it contains a tab, a line break, a control character or an invisible character

A value without `scheme://` reads `is not a URL: it needs a scheme and //, as in https://example.com`. One without a
host, such as `https://` or `https://:8443/`, reads `is not a URL: http and https need a host` (likewise
`ws and wss need a host` and `ftp needs a host`).

`url` takes one host. A connection string that lists several, such as `mongodb://db1:27017,db2:27017/app`, reads
`is not a valid URL: it lists more than one host`. Give such a string, or libpq's socket form
`postgresql://user@/db?host=/var/run/postgresql`, `type: 'string'` or a [schema](#schemas-and-parsers) that checks
it.

### Lists

A `list` gives strings. To check each item, give it an `item`: a schema, or a built-in type without the list's own
options (`default`, `optional`, `secret` and `separator` go on the list).

```ts
import { parseEnv } from '@kldzj/env';
import * as z from 'zod';

export const env = parseEnv({
  ADMIN_EMAILS: { type: 'list', item: z.email() },
  PORTS: { type: 'list', item: { type: 'port' }, default: [8080] },
  ORIGINS: { type: 'list', item: { type: 'url', protocols: ['https'] }, separator: ' ' },
});
// env.ADMIN_EMAILS: string[] · env.PORTS: number[] · env.ORIGINS: string[]
// ADMIN_EMAILS=ann@example.com,nope fails: "ann@example.com,nope": item 2 "nope": Invalid email address
```

Items are counted from 1, after empty ones are dropped. One problem names up to 3 bad items, then how many more
(`; and 2 more`). For a secret list it names them by number only: `item 2 is not a port (1–65535)`. A schema can also
split the value itself, as in `z.string().transform((s) => s.split(',')).pipe(z.array(z.email()))`, but then its
problem reads `(at [1])`, counted from 0.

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
- A problem shows the schema's first message, followed by where in the parsed value it is, if the schema says:
  `(at port)` for a key, `(at [1])` for the second item of an array (indices count from 0), `(at servers[0].port)` for
  both ([errors](#errors-and-secrets)).
- Schemas must be synchronous. An async one (such as zod's `.refine(async …)`) is reported as `has a schema that
  returned a promise (an async schema, or a function in it that threw); only synchronous schemas are supported`. zod
  answers with a promise, too, when any function in a schema throws (`transform`, `refine`, `check`, `preprocess`):
  report the problem instead of throwing, with `ctx.issues.push(…)` as in [this JSON schema](#errors-and-secrets).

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

`optional: true` makes it `Date | undefined`; with `secret: true` the problem reads `is invalid: ` and the thrown
message with the value masked ([secrets](#secrets)), so don't put the value in that message. A `default`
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

Plain definitions and `[value, definition]` entries can be mixed. Without `env`, a plain definition is a type error
at that entry, `… is not assignable to type '"pass its value: [process.env.VITE_API_URL, …], or pass options.env
(with explicit type arguments, also its type)"'`, and a definition error at runtime. The mismatch check is for
Next.js: Vite does not put its variables into `process.env`.

`parsePublicEnv` runs when the page loads, in the browser, so a missing `VITE_` variable passes `vite build` and
shows up as a blank page with an `EnvError` in the browser console. To fail the build instead, check the same
definition in `vite.config.ts`, with the variables that `vite build` builds in. Keep the definition in a module of its
own, so that the page and the config share it:

```ts
// src/env.definition.ts
import type { PublicEnvDefinition } from '@kldzj/env/public';
import * as z from 'zod';

export const publicDefinition = {
  VITE_API_URL: z.url(),
  VITE_DEBUG: { type: 'boolean', default: false },
} as const satisfies PublicEnvDefinition;
```

```ts
// src/env.public.ts
import { parsePublicEnv } from '@kldzj/env/public';
import { publicDefinition } from './env.definition';

export const publicEnv = parsePublicEnv(publicDefinition, { env: import.meta.env });
```

```ts
// vite.config.ts
import { defineConfig, loadEnv } from 'vite';
import { parsePublicEnv } from '@kldzj/env/public';
import { publicDefinition } from './src/env.definition.ts';

export default defineConfig(({ mode }) => {
  // the VITE_ variables of this mode's .env files and of the environment, as Vite builds them in
  parsePublicEnv(publicDefinition, { env: loadEnv(mode, process.cwd(), 'VITE_') });
  return {};
});
```

`vite build` and the dev server then stop with the list of problems. `loadEnv` reads the `.env` files of a directory:
`process.cwd()` when you run Vite where they are; if your config sets `root` or `envDir`, pass that directory. The
config imports the definition with its `.ts` extension, as Vite asks of config imports (the `tsconfig.node.json` of
Vite's templates allows it with `allowImportingTsExtensions`).

### Rules for both

- A definition is anything `parseEnv` accepts, except `secret`: a public variable ends up in the browser bundle.
  `secret: true` is a type error that says so, and a definition error at runtime.
- The checks, the `EnvError` and the frozen result are the same as `parseEnv`'s.

### Server variables stay on the server

`parseEnv` throws when it runs in a browser, so a server `env.ts` imported into client code by mistake fails with a
clear message instead of producing `undefined` values:

```text
parseEnv() reads server environment variables and ran in browser code. Import public variables from a module that uses parsePublicEnv() from '@kldzj/env/public' instead.
```

It counts as a browser when `window` and `document` exist and `process.versions.node` does not. Tests in jsdom or
happy-dom and Electron renderers with Node integration are not affected, nor is a call that passes `options.env`.

This error shows in the browser, not in the build: in Next.js, server rendering of a client component runs on the
server, where `parseEnv` is allowed. For a build error instead, make `import 'server-only';` the first line of
`env.ts`: when a client component imports it, `next build` then fails with an error that names `server-only`.
Next.js handles the import itself (install the `server-only` package if your linter asks for it). Outside Next.js,
such as in a script run with Node.js or in a test runner, importing that `env.ts` throws, as `server-only` intends.

## Building without the variables (`next build`)

`next build` runs your server code: it imports every route to collect its settings, and it renders the pages it can
prerender. So a server `env.ts` with a top-level `parseEnv` runs during the build, and a build without the server's
variables, such as a Docker image built once and configured where it runs, fails in "Collecting page data" with
`DATABASE_URL  is missing`. A page marked `export const dynamic = 'force-dynamic'` fails the same way: Next.js still
imports it.

`skip` is for build steps like this one, which import server modules where the server's variables are not set. For
such a build, pass it:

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

Next.js loads `.env` files in the build as well: `next build` and `next start` read `.env.production.local`,
`.env.local`, `.env.production` and `.env` (a variable already in the environment wins). So if the Docker build
context holds a `.env.local` or `.env.production`, the build sees their variables after all; list them in
`.dockerignore` to build without them ([Next.js environment variables](https://nextjs.org/docs/app/guides/environment-variables)).

Tests are not a build step: give them the variables instead of `skip`, in the test runner's environment or as
`parseEnv(definition, { env: { … } })` where a test calls it, since with `skip` every read throws. Nor should a test
meet `onError: 'exit'` with a bad value: it ends the test worker, or throws where the runner replaces `process.exit`
(vitest); give tests valid variables, and use the default, `onError: 'throw'`, where a test checks a failure.

With `skip: true`, `parseEnv` still checks the definitions (a mistake there still fails the build) and still throws in
browser code, but it reads no variable. It returns an object with every defined key, and reading any of them throws
an `EnvError`:

```text
DATABASE_URL was read, but environment checking was skipped (parseEnv() ran with skip: true). Run with the variables and without skip, or read it later, inside a request handler or function.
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

## Next.js: stop at startup

`next start` reports ready before it imports your routes, so a server `env.ts` that only routes import runs at the
first request: a broken environment answers every request with a 500 and leaves the error in the log. To check the
variables when the server starts, import `env.ts` from the instrumentation hook, which Next.js runs once at startup,
and let `parseEnv` exit on a problem:

```ts
// instrumentation.ts, next to app/ (or in src/)
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    await import('./instrumentation-node');
  }
}
```

```ts
// instrumentation-node.ts: imported only in the Node.js runtime, never in the edge runtime
import './env';
```

```ts
// env.ts
import 'server-only';
import { parseEnv } from '@kldzj/env';

export const env = parseEnv(
  {
    DATABASE_URL: { type: 'url', secret: true },
    SITE_URL: { type: 'url', protocols: ['https'] },
  },
  { onError: 'exit', skip: process.env.SKIP_ENV_CHECK === '1' },
);
```

With a broken environment, `next start` prints the list right after its ready line and exits with code 1, before it
serves a request:

```text
EnvError: 2 environment variables are invalid:
  DATABASE_URL  is missing
  SITE_URL      "http://example.com" is not an https URL
```

Without `onError: 'exit'`, Next.js catches the error of the hook, logs it, and keeps serving 500s. The import goes
through `instrumentation-node.ts` so that the edge runtime never loads `env.ts`: its `process.exit` throws and it has
no `process.stderr`, so there `onError: 'exit'` throws the `EnvError`, as in browser code. Edge middleware or an edge
route that imports `env.ts` gets the same thrown error.

More for Next.js:

- Don't define `PORT`: `next start` reads it, and sets it, before your code runs, so a check of it never sees a bad
  value.
- `import 'server-only';` first in `env.ts` makes importing it into a client component a build error
  ([why](#server-variables-stay-on-the-server)).
- `skip` keeps `next build` working without the server's variables; Next.js loads `.env.local` and `.env.production`
  in the build too ([building without the variables](#building-without-the-variables-next-build)).

## Errors and secrets

Started with this environment, the [quick start](#quick-start)'s `env.ts`

```sh
DATABASE_URL=db.internal:5432/app PORT=80a LOG_LEVEL=verbose ADMIN_EMAIL=admin@localhost node server.js
```

throws an `EnvError` whose message lists every problem, in definition order:

```text
5 environment variables are invalid:
  DATABASE_URL  is not a URL: it needs a scheme and //, as in https://example.com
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

When a schema says where in the value it produced the problem is, the message ends with that path. This schema
parses JSON and checks what it holds; bad JSON is an issue of its own, since a zod transform that throws makes zod's
check async:

```ts
import { parseEnv } from '@kldzj/env';
import * as z from 'zod';

const json = z.string().transform((text, ctx) => {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    ctx.issues.push({ code: 'custom', message: 'is not valid JSON', input: text });
    return z.NEVER;
  }
});

export const env = parseEnv({
  SERVERS: json.pipe(z.array(z.object({ host: z.string(), port: z.number() }))),
});
```

With `SERVERS=[{"host":"a","port":80},{"host":"b"}]`, the problem ends with
`Invalid input: expected number, received undefined (at [1].port)`: `[1]` is the item at index 1 of the array, the
second one (indices count from 0), and `.port` its key. A `list` with an [`item`](#lists) names its bad items by
number instead, counting from 1: `"a@b.co,nope": item 2 "nope": Invalid email address`.

### Secrets

- With `secret: true`, a problem says what is wrong without the value:
  - A built-in type gives what it expects, as for other variables but without the quoted value:
    `PORT  is not a port (1–65535)`,
    `DATABASE_URL  is not a URL: it needs a scheme and //, as in https://example.com`.
  - A schema or a parser gives `is invalid: ` and its own message, made safe first. Every occurrence of the value (in
    any case, as given or JSON-escaped) and of the user and password in it, every quoted segment (`"…"`, `'…'`, `“…”`,
    `` `…` ``), every run of 6 characters or more that also occurs in the value (in any case), and a number as
    JavaScript prints it (valibot's `received 123` for `00123`) becomes `***`. The result is kept on one line and cut
    at 160 characters (`…`). Libraries quote the value they saw, often lowercased,
    trimmed or one item of a list, so quoted text goes even when it is not the value: valibot's
    `Invalid email: Received "…"` reads `is invalid: Invalid email: Received ***`, and zod's
    `must start with "whsec_"` reads `must start with ***`.
  - It reads `is invalid (value hidden)` instead when nothing but masks and punctuation would be left, when the value
    is over 4,096 characters or the message over 65,536 (not searched), or when a value under 6 characters occurs
    inside a word of the message, where a mask would give it away (`Inv***lid` for the value `a`).
  - `is missing`, `is not a string` and `has a schema that returned a promise (…)` read as for other variables: they
    say nothing about the value.
  - The value is not in the error's `message`, `issues` or `stack`, and the error has no `cause`.
- The limit: a schema's or parser's message is shown, so masking is what keeps the value out of it. It cannot catch a
  piece of the value under 6 characters that the message repeats without quotes (one short item of a list, a user or
  password under 6 characters), or the value changed beyond its case and number format (reversed, encoded, hashed);
  and a mask shows where a word of 6 characters or more of the library's own message also occurs in the value, which
  tells something about a passphrase made of words. So a parser should not put the value, or anything made from it,
  in its message: say what is wrong (`expected a key that starts with sk_`), not what it got.
- Other values are quoted, cut at 40 characters (`…`), with the credentials in a URL masked:
  `postgres://app:hunter2@db/app` shows as `"postgres://***@db/app"`, also where a schema's or parser's message repeats
  the value, or only its user, its password or all of the credentials together (each one of 6 characters or more that
  does not also occur in the rest of the value). Still mark connection strings and API keys `secret: true`: masking
  covers only the user and password in a URL, and the rest of the value is shown. A `mailto:` address has none:
  `mailto:ops@example.com` is shown as it is, unless a `:` follows `mailto:` before the last `@`
  (`mailto:user:password@host` shows as `"mailto:***@host"`).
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

An uncaught `EnvError` stops a Node.js server at startup, but Node prints it with a stack trace and the line of
`parseEnv` that threw. To print only its first lines, `EnvError: ` and the list, and exit with code 1, pass
`onError: 'exit'`:

```ts
import { parseEnv } from '@kldzj/env';

export const env = parseEnv(
  {
    DATABASE_URL: { type: 'url', secret: true },
    PORT: { type: 'port', default: 3000 },
  },
  { onError: 'exit' },
);
```

```text
$ node server.js
EnvError: 2 environment variables are invalid:
  DATABASE_URL  is missing
  PORT          "80a" is not a port (1–65535)
$ echo $?
1
```

- It exits for every `EnvError`: bad values, a [check](#rules-across-variables)'s issue, or a mistake in the
  definition. Any other error, such as one that a check throws, is thrown as usual.
- With `skip: true` nothing is read, so nothing exits. Where the process cannot exit, it throws the `EnvError`: in
  browser code (`parsePublicEnv` has no `onError`), in Next.js's edge runtime, whose `process.exit` throws, and under
  a test runner that replaces `process.exit` with a stub that throws or returns (after printing the list).
- In Next.js, import `env.ts` from the instrumentation hook, so that this happens at startup
  ([Next.js: stop at startup](#nextjs-stop-at-startup)).
- The default, `onError: 'throw'`, throws. To decide yourself, such as to log the problems elsewhere first, catch
  the error: `err instanceof EnvError`, then `err.message` or `err.issues`.

## .env files

This package reads `process.env`; it does not load files. Node.js does that itself, without `dotenv`:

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
later) ignores a missing file. Next.js and Vite load `.env` files themselves (in Next.js, `next build` too:
[building without the variables](#building-without-the-variables-next-build)).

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

### Next.js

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

### Node.js and Vite

With `@t3-oss/env-core`, a Node.js server and a Vite front end usually have one `createEnv` each:

```ts
// server/env.ts
import { createEnv } from '@t3-oss/env-core';
import * as z from 'zod';

export const env = createEnv({
  server: {
    DATABASE_URL: z.url(),
    PORT: z.coerce.number().default(3000),
  },
  runtimeEnv: process.env,
  emptyStringAsUndefined: true,
});
```

```ts
// web/src/env.ts
import { createEnv } from '@t3-oss/env-core';
import * as z from 'zod';

export const env = createEnv({
  clientPrefix: 'VITE_',
  client: {
    VITE_API_URL: z.url(),
  },
  runtimeEnv: import.meta.env,
  emptyStringAsUndefined: true,
});
```

They become:

```ts
// server/env.ts
import { parseEnv } from '@kldzj/env';
import * as z from 'zod';

export const env = parseEnv(
  {
    DATABASE_URL: { schema: z.url(), secret: true },
    PORT: z.coerce.number().default(3000),
  },
  { onError: 'exit' },
);
```

```ts
// web/src/env.ts
import { parsePublicEnv } from '@kldzj/env/public';
import * as z from 'zod';

export const env = parsePublicEnv({ VITE_API_URL: z.url() }, { env: import.meta.env });
```

Neither `createEnv` nor these check a `VITE_` variable at build time: to fail `vite build` on a missing one, see
[Vite](#vite). Browser code in Vite has no `process.env.NODE_ENV`: read `import.meta.env.MODE` (the mode, `production`
for `vite build`) or `import.meta.env.PROD` (`true` in a production build) instead.

### Option by option

What each option of `createEnv` becomes:

| t3-env | @kldzj/env |
|---|---|
| `server` | the definition of `parseEnv`, in a module that only server code imports. Schemas carry over as they are. `{ schema, secret: true }` keeps the value out of error messages: they say what is wrong, with the value masked ([secrets](#secrets)) |
| `client` | the definition of `parsePublicEnv` from `@kldzj/env/public`, in a module of its own: `[process.env.NEXT_PUBLIC_X, schema]` for each variable in Next.js, or plain entries with `{ env: import.meta.env }` in Vite ([public variables](#public-variables)) |
| `shared` | none: define the variable in both modules (see below) |
| `clientPrefix` | none: the bundler builds only its own prefixed variables (`NEXT_PUBLIC_`, `VITE_`) into browser code, and the public module lists only those |
| `runtimeEnv`, `runtimeEnvStrict`, `experimental__runtimeEnv` | the server module reads `process.env` itself (or `options.env`). In the public module, each Next.js entry passes its own `process.env.NEXT_PUBLIC_X`, as `experimental__runtimeEnv` listed them; Vite passes `{ env: import.meta.env }` |
| `skipValidation` | `skip` in `parseEnv`, for build steps such as `next build` that import server modules without the server's variables; reading a value then throws (see below). In tests, set the variables, or pass `env` to `parseEnv`, instead. `parsePublicEnv` has no `skip`: Next.js builds public values into the code, so the build needs them anyway |
| `emptyStringAsUndefined` | always on: an empty value counts as unset, so a `default` or `.default()` applies |
| `createFinalSchema` | `checks`: functions that return an issue for each broken rule across variables ([rules across variables](#rules-across-variables)). They do not transform the result: compute derived values in your own code |
| `onValidationError` | `onError: 'exit'` to print the problems and exit, or catch the `EnvError` that `parseEnv` throws; its `issues` list every problem ([handling the error](#handling-the-error)) |
| `onInvalidAccess` | none: server variables are never in browser code, and `parseEnv` throws as soon as browser code imports the server module (see below) |
| `extends`, presets such as `vercel()` | none: define the platform variables you read, such as `VERCEL_URL: { type: 'string', optional: true }`. A definition shared by several apps can be spread into each call ([definitions in variables](#definitions-in-variables-and-wrappers)) |
| `isServer` | none: `parseEnv` throws in a real browser (`window` and `document` exist, `process.versions.node` does not) unless `options.env` is passed. Tests in jsdom or happy-dom count as the server |
| loading `.env` files | neither package loads them: Next.js and Vite do, and Node.js has `--env-file` ([.env files](#env-files)) |

### Three things work differently

1. **`parseEnv` throws when browser code imports the server module, not when it reads a server variable.** With
   t3-env, one `env` object served both sides, and only reading a server variable in the browser threw. So a shared
   utility that browser code imports must not import the server module at all, not even to read a public value from
   it: move public values to the public module, and import that ([why](#server-variables-stay-on-the-server)).
2. **With `skip: true`, reading a value throws.** t3-env's `skipValidation` handed back the raw, unchecked values.
   Code that reads a variable when its module loads, such as a client created at the top of a module, fails a build
   that skips; read the variable when it is used instead
   ([building without the variables](#building-without-the-variables-next-build)).
3. **There is no shared group.** A variable that both sides need, such as `NODE_ENV`, is defined in both modules, as
   in the example above. Next.js builds `process.env.NODE_ENV` into browser code too; Vite does not (read
   `import.meta.env.MODE` there).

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
| `{ type, default?, optional?, secret? }` and `values` (`enum`), `protocols` (`url`) or `separator` and `item` (`list`) | see [Built-in types](#built-in-types) |
| a Standard Schema, such as `z.url()` | the schema's output |
| `{ schema, secret? }` | the schema's output |
| `{ parser: (value: string, definition) => T, default?, optional?, secret? }` | `T`, or `T \| undefined` with `optional: true` and no `default`. A `default` must be a `T`: it is returned as given, not passed through the parser |

A key that the definition's kind does not have, such as a misspelt `secrte`, is a type error at that key
(`secrte is not an option of this variable`); at runtime it is ignored, as in v1. A bare schema is not checked for
extra keys: it carries its own properties.

| Option | Type | Default | Meaning |
|---|---|---|---|
| `env` | `{ [name: string]: string \| undefined }` | `process.env` | where to read the variables from (its own keys only). Passing it also skips the browser check |
| `skip` | `boolean` | `false` | for build steps such as `next build`: check the definitions, read no variable. Reading a value of the result throws. Never set it where the app runs |
| `onError` | `'throw' \| 'exit'` | `'throw'` | `'exit'`: for an `EnvError`, print its message to stderr and exit with code 1 instead of throwing ([handling the error](#handling-the-error)) |
| `checks` | `EnvCheck[]` | none | rules across variables, such as "production needs `SITE_URL`": each gets the parsed variables and returns an issue named after one of them, an array of them, or `undefined`, `null` or `false`. Their issues join the variables' issues in the one `EnvError` ([rules across variables](#rules-across-variables)) |
| `throwOnNaN` | `boolean` | none | deprecated; no effect, invalid numbers always throw |

### `parsePublicEnv(definition, options?)`

From `@kldzj/env/public`, for code that runs in the browser ([public variables](#public-variables)). Each entry of
`definition` is `[value, definition]` or, with `options.env`, a plain definition read from `env` by name. Definitions
cannot be `secret`. Same checks, errors and frozen result as `parseEnv`, without the browser check. On the server,
outside production (`NODE_ENV` is not `production`), a `[value, definition]` entry whose value differs from
`process.env[key]`, or is unset while `process.env[key]` is set, is a problem. To give the definition's type
explicitly with plain definitions, give `options.env`'s type too:
`parsePublicEnv<typeof definition, typeof env>(definition, { env })`.

| Option | Type | Default | Meaning |
|---|---|---|---|
| `env` | `{ [name: string]: unknown }` | none | where plain definitions read their values (Vite: `import.meta.env`). Without it, every entry is `[value, definition]`, and a plain definition is a type error |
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
- `BuiltinVar`: one of `StringVar`, `NumberVar`, `IntegerVar`, `BooleanVar`, `PortVar`, `UrlVar`, `EnumVar`, `ListVar`,
  `ListOfVar<I>` (a list with an `item` of type `I`, a `ListItem`: a `StandardSchemaV1` or a `BuiltinItem`) and
  `JsonVar`. `SchemaVar`: `{ schema, secret? }`. `ParserVar<T>`: `{ parser, default?, optional?, secret? }`, and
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
- Schemas: zod 4, zod 3.24 or later (the first zod 3 with Standard Schema; the tests use 3.25), valibot 1 and
  arktype 3; any other validator that implements Standard Schema v1 works too.
- The package is CommonJS: `require('@kldzj/env')` and `import { parseEnv } from '@kldzj/env'` both work.

## License

[MIT](LICENSE)
