// `parser` given something other than a function: the error shows the parser's signature.
import { parseEnv } from '@kldzj/env';

parseEnv({
  // expect: Type 'string' is not assignable to type '(value: string, definition: ParserVar<unknown>) => unknown'.
  A: { parser: 'x' },
});
