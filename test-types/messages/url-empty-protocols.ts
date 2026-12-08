// A url limited to no scheme at all: the error says one is needed.
import { parseEnv } from '@kldzj/env';

parseEnv({
  // expect: 'readonly [string, ...string[]]'
  // expect: Source has 0 element(s) but target requires 1
  SITE_URL: { type: 'url', protocols: [] },
});
