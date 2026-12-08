# Changelog

All notable changes to this package are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the package uses
[Semantic Versioning](https://semver.org/).

## 2.0.0 — unreleased

A rewrite. Bad values are rejected instead of converted, any Standard Schema validator (zod, valibot, arktype) can
check a variable, one error lists every problem without printing secrets, and `parsePublicEnv` reads public variables
in browser code. Correct v1 definitions still type-check; the README's "Migrating from v1" section shows what to
change.

### Breaking

- Requires Node.js 22 or later, and TypeScript 5.0 or later for the types (v1: no minimum Node.js version;
  TypeScript 4).
- `parseEnv` throws in browser code (where `window` and `document` exist and `process.versions.node` does not), unless
  `options.env` is passed. Public variables are read with `parsePublicEnv` from `@kldzj/env/public` instead.
- Invalid values throw instead of becoming `0`, `NaN` or `false`. `number` accepts decimal numbers only: `'abc'` (v1:
  `NaN`), `'0x10'` (v1: `16`) and `' '` (v1: `0`) throw.
- An empty value (`FOO=`) counts as not set, for every kind of variable: the `default` applies, an optional variable
  is `undefined`, and any other is reported as missing. v1 returned `''`, `0`, `false` or `['']`, and passed `''` to
  `parser`.
- Errors are one `EnvError` that lists every problem, also in its `issues` (v1: a plain `Error` for the first missing
  variable). What a `parser` throws is collected into it instead of being thrown as it was.
- `throwOnNaN` has no effect: invalid numbers always throw. `defaultParser` is removed: give the variable its own
  `parser`, or a schema.
- `boolean` accepts `true/false`, `1/0`, `yes/no` and `on/off` in any case, and throws for anything else (v1: `false`,
  also for `yes`).
- `list` and `array` items are trimmed, and empty items dropped (v1: `'a, b'` became `['a', ' b']`).
- The result is frozen, and its type's keys are `readonly`. An optional variable without a value is in the result as
  `undefined` (v1 left the key out).
- The package has an `exports` map: only `@kldzj/env`, `@kldzj/env/public` and `@kldzj/env/package.json` can be
  imported (v1 users could deep-import `@kldzj/env/dist/parser`).
- A generic function that passes its definition on to `parseEnv` must constrain it with the new `CheckedDefinition`:
  `function load<const D extends CheckedDefinition<D>>(definition: D) { return parseEnv(definition); }` (v1:
  `<E extends Env>`). One that merges definitions needs a cast:
  `parseEnv({ ...common, ...definition } as EnvDefinition) as ParsedEnv<typeof common & D>`.
- The values of a definition annotated with a type (`const definition: Env = …`) are typed `unknown` (v1: `any`).
  Write the definition in the call, or declare it with `as const satisfies EnvDefinition`.
- A key that the definition's kind does not have, such as a misspelt `secrte: true` or a `separator` on a `string`, is
  a type error at that key, in `parseEnv` and `parsePublicEnv`, so a v1 definition with such a key no longer compiles
  (v1 ignored it). At runtime it is still ignored. Bare Standard Schemas are not checked for extra keys.
- A `parser`'s `default` must have the parser's return type, in `parseEnv` and `parsePublicEnv`:
  `{ parser: (value) => new Date(value), default: 'now' }` is a type error (v1 compiled it and typed the variable
  `Date`, though a default is returned as given, so the value was the string `'now'`). Fix: make the default the
  parser's type, or widen the parser's return type.

### Added

- Built-in types `integer`, `port`, `url`, `enum` (with `values`, at least one, so `values: []` is a type error; typed
  as the union of its values, and a `default` must be one of them), `json`, and `list` (with `separator`), of which v1's
  `array` is now an alias.
- Any Standard Schema v1 validator as a variable, such as zod 4 or 3.24 and later, valibot 1 or arktype 3. The package
  has no dependencies.
- `secret: true` on any variable (`{ schema, secret: true }` for a schema): its problems read only `is missing` or
  `is invalid (value hidden)` (or the async-schema issue, which says nothing about the value).
- Other values in messages are quoted and cut at 40 characters, with credentials in URLs masked
  (`postgres://***@db/app`), also where a schema's or parser's message repeats them; `json` problems never quote the
  value.
- Mistakes in a definition, such as an unknown `type` or an `enum` without `values`, throw an `EnvError` before any
  value is read.
- A key that the definition's kind does not have is a type error at that key (see Breaking). A wrong value names what
  was expected: a schema that is not a Standard Schema (a zod function not called, such as `{ schema: z.string }`, or a
  schema from a zod older than 3.24, the first to implement Standard Schema) names `StandardSchemaV1` or its
  `~standard` key, and a `parser` that does not take a string names the signature `(value: string, definition) => …`.
  One case gets a less direct message: such an old zod schema given bare, next to a `parser` with an untyped
  parameter, is reported as matching no kind of definition (TypeScript 5.9 and 7 list `StandardSchemaV1` among the
  kinds; TypeScript 5.0 does not name it).
- `parsePublicEnv` from `@kldzj/env/public`, for variables that browser code may read: one
  `[process.env.NEXT_PUBLIC_X, definition]` line per variable for Next.js, with a check outside production that each
  line passes its own variable (not another one, and not left unset while
  `process.env` has it), or `{ env: import.meta.env }` for Vite.
- The `skip` option of `parseEnv`, for build steps such as `next build` that import the server's `env.ts` without its
  variables: `parseEnv(definition, { skip: process.env.SKIP_ENV_CHECK === '1' })` checks the definitions but reads no
  variable, and reading a value of its result throws an `EnvError` that names the variable. `parsePublicEnv` has no
  `skip`.
- The `checks` option of `parseEnv` and `parsePublicEnv`, for rules across variables such as "production needs
  `SITE_URL`": each check gets the parsed variables, typed as the result, and returns an issue (`{ name, message }`),
  an array of them, or `undefined`, `null` or `false`. Checks run after every variable is read, also when some are
  invalid, and their issues follow the variables' issues in the one `EnvError`, so a bad port and a missing `SITE_URL`
  are reported together; its header counts each variable once. An issue is named after the variable to fix, one of the
  definition's: another name is a type error (names built in a loop need a list `as const` or annotated with the
  names), and at runtime a `TypeError` that names the check. A check that reads an invalid variable adds nothing. A
  check that returns a promise, an `Error` or anything else but issues throws a `TypeError` that names it. In the
  messages of the issues that checks return, the value of a `secret` variable is masked as `***` whatever its length
  (so a very short secret garbles a message: with `e`, `is required` reads `is r***quir***d`), and so is every string
  and number of 6 characters or more inside its parsed value, and every object key there of 6 or more that looks like
  a token (a digit, or 20 characters or more), while a word-like key such as `production` stays readable; an error
  that a check throws is not masked. No check runs with `skip`.
- Exported types: `EnvDefinition`, `VarDefinition`, `VarOutput`, `CheckedDefinition`, one type per built-in (`StringVar`
  to `JsonVar`, and `BuiltinVar`), `SchemaVar`, `ParserVar`, `EnvCheck` (with an optional second type argument for its
  issues' names, by default the keys of its `env`), `EnvIssue` (with an optional type argument for its `name`, `string`
  by default) and `StandardSchemaV1`, and the counterparts for public variables. `ParseEnvOptions` and
  `ParsePublicEnvOptions` take the definition as an optional type argument, which types their `checks`.
- A "Migrating from t3-env" section in the README: what each `createEnv` option becomes (`createFinalSchema` becomes
  `checks`), a Next.js example before and after, and the three things that work differently: `parseEnv` throws when
  browser code imports the server module, reading a value under `skip` throws, and there is no shared group.
- A `LICENSE` file (MIT, as before).

### Deprecated

- `Env`: now an alias of `EnvDefinition`; use that.
- A `type` next to a `parser`: it still compiles (with the parser's parameter typed `string`, also on TypeScript 5)
  and is ignored, as in v1; the parser decides the type.
- The `throwOnNaN` option: accepted and ignored.

## 1.0.3 and earlier

See the [commit history](https://github.com/kldzj/env/commits/main).
