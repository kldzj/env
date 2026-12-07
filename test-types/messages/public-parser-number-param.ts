// parsePublicEnv, in a tuple: a parser whose parameter is not a string.
import { parsePublicEnv } from '@kldzj/env/public';

parsePublicEnv({
  // expect: Type '(v: number) => number' is not assignable to type '(value: string, definition: ParserVar<unknown>) => unknown'.
  // expect: Types of parameters 'v' and 'value' are incompatible.
  A: [process.env.A, { parser: (v: number) => v }],
});
