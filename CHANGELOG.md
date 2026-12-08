# Changelog

All notable changes to this package are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the package uses
[Semantic Versioning](https://semver.org/).

## 2.0.0 — unreleased

A rewrite. v2 checks your variables instead of converting them, reports every problem in one error, and keeps secrets
out of it. Correct v1 definitions still compile;
[Migrating from v1](https://github.com/kldzj/env#migrating-from-v1) shows what to change.

### Highlights

- **Built-in types:** `string`, `number`, `integer`, `boolean`, `port`, `url`, `enum`, `json` and `list`.
- **Any Standard Schema validator** for a variable: zod 4 (or 3.24 and later), valibot 1, arktype 3. No dependencies.
- **One `EnvError` with every problem**, and `secret: true` keeps a value out of it.
  [Errors and secrets](https://github.com/kldzj/env#errors-and-secrets)
- **Rules across variables** with `checks`, such as "production needs `SITE_URL`", reported in the same error.
  [Rules across variables](https://github.com/kldzj/env#rules-across-variables)
- **Browser code** reads public variables with `parsePublicEnv` from `@kldzj/env/public`, for Next.js and Vite.
  [Public variables](https://github.com/kldzj/env#public-variables)
- **Build steps** without the server's variables, such as `next build`, use the `skip` option.
  [Building without the variables](https://github.com/kldzj/env#building-without-the-variables-next-build)
- **Coming from t3-env?** [Migrating from t3-env](https://github.com/kldzj/env#migrating-from-t3-env) maps every option.

### Breaking

- Requires Node.js 22 and TypeScript 5.0 or later (v1: any Node.js, TypeScript 4).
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
    string);
  - a definition annotated `const definition: Env = …` gives `unknown` values: write it in the call, or use
    `as const satisfies EnvDefinition`;
  - a generic function that passes its definition on constrains it with `CheckedDefinition<D>` (v1: `<E extends Env>`).
    [Definitions in variables, and wrappers](https://github.com/kldzj/env#definitions-in-variables-and-wrappers)

### Added

- `secret: true` on any variable. Other values in messages are quoted, cut at 40 characters, and have URL credentials
  masked.
- Mistakes in a definition, such as an unknown `type`, throw before any value is read, and the types point at them with
  readable messages.
- Exported types for definitions, results, checks and options, including `CheckedDefinition`, `EnvCheck` and
  `EnvIssue`. [Types](https://github.com/kldzj/env#types)
- A `LICENSE` file (MIT, as before).

### Deprecated

- `Env`: use `EnvDefinition`.
- `throwOnNaN`: ignored, since invalid numbers always throw.
- A `type` next to a `parser`: ignored, as in v1. The parser decides the type.

## 1.0.3 and earlier

See the [commit history](https://github.com/kldzj/env/commits/main).
