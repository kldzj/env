// A parser's default of another type than the parser returns: the error is at the default and names both types.
import { parseEnv } from '@kldzj/env';

parseEnv({
  // names the problem: type 'Date'
  // expect: Type 'string' is not assignable to type 'Date'
  AT: { parser: (value) => new Date(value), default: 'now' },
});
