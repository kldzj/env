# Changelog

All notable changes to this package are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the package uses
[Semantic Versioning](https://semver.org/).

## 2.0.0 — 2026-12-15

`parseEnv` checks your app's environment at startup. It returns a frozen, typed object or throws one `EnvError`
listing every problem, including rules that depend on several variables.

- Use built-in types for ports, URLs, lists and more, or pass a Standard Schema validator such as Zod or Valibot.
- Mark a variable `secret: true` to [mask its value](https://github.com/kldzj/env/blob/v2.0.0/README.md#secrets)
  in `EnvError` reports.
- Use `parsePublicEnv` from `@kldzj/env/public` for browser code in Next.js and Vite.

Requires Node.js 22 or later and, for the types, TypeScript 5.0 or later. No runtime dependencies.
[Quick start](https://github.com/kldzj/env/blob/v2.0.0/README.md#quick-start)

### Fixed since 2.0.0-rc.3

- `parseEnv` and `parsePublicEnv` include `undefined` in the result type when a conditional spread can set
  `optional: true` and there is no definite default. This also applies to annotations such as `StringVar` that
  allow the flag. Use `satisfies StringVar` to keep the literal definition's type.
- `parsePublicEnv` accepts Vite's `import.meta.env` with `strictImportMetaEnv` enabled.

## 2.0.0-rc.3 — 2026-12-09

A rewrite. v2 checks your variables instead of converting them, reports every problem in one error, and keeps secrets
out of it. Correct v1 definitions still compile;
[Migrating from v1](https://github.com/kldzj/env/blob/v2.0.0-rc.3/README.md#migrating-from-v1) shows what to change.

### Highlights

- **Built-in types:** `string`, `number`, `integer`, `boolean`, `port`, `url`, `enum`, `json` and `list`.
- **Any Standard Schema validator** for a variable: zod 4 (or 3.24 and later), valibot 1, arktype 3. No dependencies.
- **One `EnvError` with every problem**, and `secret: true` keeps a value out of it while still saying what is wrong.
  [Errors and secrets](https://github.com/kldzj/env#errors-and-secrets)
- **Rules across variables** with `checks`, such as "production needs `SITE_URL`", reported in the same error.
  [Rules across variables](https://github.com/kldzj/env#rules-across-variables)
- **Browser code** reads public variables with `parsePublicEnv` from `@kldzj/env/public`, for Next.js and Vite.
  [Public variables](https://github.com/kldzj/env#public-variables)
- **Build steps** without the server's variables, such as `next build`, use the `skip` option.
  [Building without the variables](https://github.com/kldzj/env#building-without-the-variables-next-build)
- **Coming from t3-env?** [Migrating from t3-env](https://github.com/kldzj/env#migrating-from-t3-env) maps every option.

### Breaking

- Requires Node.js 22 or later and TypeScript 5.0 or later (v1: any Node.js, TypeScript 4).
- Invalid values throw instead of becoming `0`, `NaN` or `false`. `number` takes decimals only, so `'0x10'` and `' '`
  throw.
- `boolean` takes `true/false`, `1/0`, `yes/no` and `on/off` in any case, and throws for anything else (v1: `false`,
  even for `yes`).
- An empty value (`FOO=`) counts as unset: the `default` applies, an optional variable is `undefined`, and any other is
  missing.
- `list` items (v1's `array`, which still works) are trimmed, and empty items dropped.
- Problems throw one `EnvError` that lists them all in `issues` (v1: a plain `Error` for the first missing variable),
  including what a `parser` throws.
- `parseEnv` throws in browser code unless `options.env` is passed: use `parsePublicEnv` there.
- The result is frozen with `readonly` keys, and an optional variable without a value is in it as `undefined` (v1 left
  the key out).
- Only `@kldzj/env`, `@kldzj/env/public` and `@kldzj/env/package.json` can be imported; no more deep imports.
- `defaultParser` is removed: give the variable a `parser` or a schema.
- Stricter types:
  - a misspelt or unknown key, such as `secrte: true`, is a type error;
  - a `parser`'s `default` must have the parser's return type (v1 typed `default: 'now'` as `Date` and returned the
    string): make the default the parser's type, or widen the parser's return type;
  - a definition annotated `const definition: Env = …` gives `unknown` values: write it in the call, or use
    `as const satisfies EnvDefinition`;
  - a generic function that passes its definition on must constrain it: `<const D extends CheckedDefinition<D>>`
    (v1: `<E extends Env>`). One that merges definitions needs a cast.
    [Definitions in variables, and wrappers](https://github.com/kldzj/env#definitions-in-variables-and-wrappers)

### Added

- `secret: true` on any `parseEnv` variable. Its problem says what is wrong without the value: a built-in type's
  reason (`is not a port (1–65535)`), or a schema's or parser's message with the value (a number also as printed),
  quoted text and pieces of the value masked. [Secrets](https://github.com/kldzj/env#secrets)
- Other values in messages are quoted, cut at 40 characters, and have URL credentials masked (a `mailto:` address
  has none, unless it is `mailto:user:password@…`).
- A schema's problem says where in the parsed value it is: `(at [1])` for an array's item, `(at servers[0].port)`.
  [Errors and secrets](https://github.com/kldzj/env#errors-and-secrets)
- `url` needs a scheme and `//`, no whitespace or control characters inside, and for http and https a host; its
  problem says which part is wrong, such as the port. `protocols: ['https']` limits the schemes.
  [URLs](https://github.com/kldzj/env#urls)
- `list` takes an `item` that each item must pass, a schema or a built-in type: `{ type: 'list', item: z.email() }`.
  [Lists](https://github.com/kldzj/env#lists)
- `onError: 'exit'` prints `EnvError: ` and the problems, without a stack trace, and exits with code 1 instead of
  throwing, so a server stops at startup. Where the process cannot exit (browser code, an edge runtime, a test
  runner's stub of `process.exit`), it throws.
  [Handling the error](https://github.com/kldzj/env#handling-the-error),
  [Next.js: stop at startup](https://github.com/kldzj/env#nextjs-stop-at-startup)
- Reading a value under `skip` throws an `EnvError` that names the variable and says checking was skipped.
- Mistakes in a definition, such as an unknown `type`, throw before any value is read.
- Type errors that name what they say: a misspelt key reads `secrte is not an option of this variable` (and the other
  variables keep their types), a value that is not a schema names `StandardSchemaV1`, a parser that does not take a
  string names its signature, a plain definition in `parsePublicEnv` without `options.env` says
  `pass its value: [process.env.NEXT_PUBLIC_A, …], or pass options.env`, and `secret` on a public variable says why
  it is not an option.
- Exported types for definitions, results, checks and options, including `CheckedDefinition`, `EnvCheck` and
  `EnvIssue`. [Types](https://github.com/kldzj/env#types)
- A `LICENSE` file (MIT, as before).

### Deprecated

- `Env`: use `EnvDefinition`.
- `throwOnNaN`: ignored, since invalid numbers always throw.
- A `type` next to a `parser` still compiles and is ignored, as in v1. The parser decides the type.

## 1.0.3 and earlier

See the [commit history](https://github.com/kldzj/env/commits/main).
