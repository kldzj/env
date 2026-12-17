# Changelog

All notable changes to this package are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the package uses
[Semantic Versioning](https://semver.org/).

## 2.0.0 — 2026-12-15

A rewrite. `parseEnv` checks your app's environment at startup instead of converting it, and returns a frozen, typed
object or throws one `EnvError` that lists every problem. Correct v1 definitions still compile, and the Breaking
section lists what changed. [Quick start](https://github.com/kldzj/env/blob/v2.0.0/README.md#quick-start)

### Highlights

- Built-in `string`, `number`, `integer`, `boolean`, `port`, `url`, `enum`, `json` and `list` types.
- A variable can use any Standard Schema validator instead, such as zod 4 (or 3.24 and later), valibot 1 or arktype 3.
  The package has no runtime dependencies.
- For a variable marked `secret: true`, the `EnvError` says what is wrong without showing the value.
  [Errors and secrets](https://github.com/kldzj/env/blob/v2.0.0/README.md#errors-and-secrets)
- `checks` adds rules across variables, such as "production needs `SITE_URL`", and reports their issues in the same
  error. [Rules across variables](https://github.com/kldzj/env/blob/v2.0.0/README.md#rules-across-variables)
- Browser code reads public variables with `parsePublicEnv` from `@kldzj/env/public`, in Next.js and in Vite, where it
  also takes `import.meta.env` with `strictImportMetaEnv` enabled.
  [Public variables](https://github.com/kldzj/env/blob/v2.0.0/README.md#public-variables)
- Build steps without the server's variables, such as `next build`, use the `skip` option.
  [Building without the variables](https://github.com/kldzj/env/blob/v2.0.0/README.md#building-without-the-variables-next-build)
- [Migrating from t3-env](https://github.com/kldzj/env/blob/v2.0.0/README.md#migrating-from-t3-env) maps every t3-env
  option.

### Breaking

- Requires Node.js 22 or later and, for the types, TypeScript 5.0 or later (v1: any Node.js, TypeScript 4).
- Invalid values throw instead of becoming `0`, `NaN` or `false`. `number` takes decimals only, so `'0x10'` and `' '`
  throw.
- `boolean` takes `true/false`, `1/0`, `yes/no` and `on/off` in any case, and throws for anything else (v1: `false`,
  even for `yes`).
- An empty value (`FOO=`) counts as unset. The `default` applies, an optional variable is `undefined`, and any other
  is missing.
- `list` items (v1's `array`, which still works) are trimmed, and empty items dropped.
- Problems throw one `EnvError` that lists them all in `issues` (v1: a plain `Error` for the first missing variable),
  including what a `parser` throws.
- `parseEnv` throws in browser code unless `options.env` is passed. Use `parsePublicEnv` there.
- The result is frozen with `readonly` keys, and an optional variable without a value is in it as `undefined` (v1 left
  the key out).
- Only `@kldzj/env`, `@kldzj/env/public` and `@kldzj/env/package.json` can be imported, so deep imports no longer
  work.
- `defaultParser` is removed. Give the variable a `parser` or a schema instead.
- Stricter types:
  - A misspelt or unknown key, such as `secrte: true`, is a type error.
  - A `parser`'s `default` must have the parser's return type. v1 typed `default: 'now'` as `Date` and returned the
    string. Make the default the parser's type, or widen the parser's return type.
  - A definition annotated `const definition: Env = …` gives `unknown` values. Write it in the call, or use
    `as const satisfies EnvDefinition`.
  - A variable that can be optional and has no definite default includes `undefined` in its type. That covers
    `optional: true` from a conditional spread, and annotations such as `StringVar` that allow the flag. Use
    `satisfies StringVar` to keep the literal definition's type.
  - A generic function that passes its definition on must constrain it as `<const D extends CheckedDefinition<D>>`
    (v1: `<E extends Env>`). One that merges definitions needs a cast.
    [Definitions in variables, and wrappers](https://github.com/kldzj/env/blob/v2.0.0/README.md#definitions-in-variables-and-wrappers)

### Added

- `secret: true` on any `parseEnv` variable. Its problem says what is wrong without the value. A built-in type gives
  its reason (`is not a port (1–65535)`), and a schema's or parser's message is shown after masking the value (also as
  a printed number, `123` for `00123`), quoted text and pieces of the value.
  [Secrets](https://github.com/kldzj/env/blob/v2.0.0/README.md#secrets)
- Other values in messages are quoted, cut at 40 characters, and have URL credentials masked (a `mailto:` address
  has none, unless it is `mailto:user:password@…`).
- A schema's problem says where in the parsed value it is, such as `(at [1])` for an array's item or
  `(at servers[0].port)`. [Errors and secrets](https://github.com/kldzj/env/blob/v2.0.0/README.md#errors-and-secrets)
- `url` needs a scheme and `//`, no whitespace or control characters inside, and for http and https a host. Its
  problem says which part is wrong, such as the port. `protocols: ['https']` limits the schemes.
  [URLs](https://github.com/kldzj/env/blob/v2.0.0/README.md#urls)
- `list` takes an `item`, a schema or a built-in type that each item must pass, such as
  `{ type: 'list', item: z.email() }`. [Lists](https://github.com/kldzj/env/blob/v2.0.0/README.md#lists)
- `onError: 'exit'` prints `EnvError: ` and the problems, without a stack trace, and exits with code 1 instead of
  throwing, so a server stops at startup. Where the process cannot exit (browser code, an edge runtime, a test
  runner's stub of `process.exit`), it throws.
  [Handling the error](https://github.com/kldzj/env/blob/v2.0.0/README.md#handling-the-error),
  [Next.js: stop at startup](https://github.com/kldzj/env/blob/v2.0.0/README.md#nextjs-stop-at-startup)
- Reading a value under `skip` throws an `EnvError` that names the variable and says checking was skipped.
- Mistakes in a definition, such as an unknown `type`, throw before any value is read.
- Type errors name the problem. A misspelt key reads `secrte is not an option of this variable` (and the other
  variables keep their types), a value that is not a schema names `StandardSchemaV1`, a parser that does not take a
  string names its signature, a plain definition in `parsePublicEnv` without `options.env` says
  `pass its value: [process.env.NEXT_PUBLIC_A, …], or pass options.env`, and `secret` on a public variable says why
  it is not an option.
- Exported types for definitions, results, checks and options, including `CheckedDefinition`, `EnvCheck` and
  `EnvIssue`. [Types](https://github.com/kldzj/env/blob/v2.0.0/README.md#types)
- A `LICENSE` file (MIT, as before).

### Deprecated

- `Env`: use `EnvDefinition`.
- `throwOnNaN`: ignored, since invalid numbers always throw.
- A `type` next to a `parser` still compiles and is ignored, as in v1. The parser decides the type.

## 1.0.3 and earlier

See the [commit history](https://github.com/kldzj/env/commits/main).
