// A check whose issue names a variable the definition does not have: the error names the issue type and the names it
// takes.
import { parseEnv } from '@kldzj/env';

parseEnv(
  { NODE_ENV: { type: 'string' }, SITE_URL: { type: 'url', optional: true } },
  {
    checks: [
      // expect: EnvIssue<"NODE_ENV" | "SITE_URL">
      // expect: Type '"SITE_ULR"' is not assignable to type '"NODE_ENV" | "SITE_URL"'
      // expect: Did you mean '"SITE_URL"'?
      (env) => env.NODE_ENV === 'production' && !env.SITE_URL && { name: 'SITE_ULR', message: 'is required' },
    ],
  },
);
