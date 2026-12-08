// A check that reads a variable the definition does not have: the error names the key and suggests the right one.
import { parseEnv } from '@kldzj/env';

parseEnv(
  { NODE_ENV: { type: 'string' }, SITE_URL: { type: 'url', optional: true } },
  {
    checks: [
      // expect: Property 'SITE_ULR' does not exist on type
      // expect: Did you mean 'SITE_URL'?
      (env) => env.NODE_ENV === 'production' && !env.SITE_ULR && { name: 'SITE_URL', message: 'is required' },
    ],
  },
);
