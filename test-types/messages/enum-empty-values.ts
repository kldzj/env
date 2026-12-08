// An enum without values: the error says one is needed.
import { parseEnv } from '@kldzj/env';

parseEnv({
  // expect: 'readonly [string, ...string[]]'
  // expect: Source has 0 element(s) but target requires 1
  MODE: { type: 'enum', values: [] },
});
