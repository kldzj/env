// A parser whose parameter is not a string: the error shows the parser's signature.
import { parseEnv } from '@kldzj/env';

parseEnv({
  // expect: Type '(v: number) => number' is not assignable to type '(value: string, definition: ParserVar<unknown>) => unknown'.
  // expect: Types of parameters 'v' and 'value' are incompatible.
  A: { parser: (v: number) => v },
});
