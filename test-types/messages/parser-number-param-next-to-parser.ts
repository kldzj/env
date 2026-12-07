// The same mistake next to a parser with an untyped parameter (TypeScript checks such a definition in two passes).
import { parseEnv } from '@kldzj/env';

parseEnv({
  START: { parser: (value) => new Date(value) },
  // expect: Type '(v: number) => number' is not assignable to type '(value: string, definition: ParserVar<unknown>) => unknown'.
  // expect: Types of parameters 'v' and 'value' are incompatible.
  A: { parser: (v: number) => v },
});
