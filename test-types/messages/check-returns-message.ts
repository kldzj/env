// A check that returns its message instead of an issue: the error names what a check returns.
import { parseEnv } from '@kldzj/env';

parseEnv(
  { NODE_ENV: { type: 'string' }, SITE_URL: { type: 'url', optional: true } },
  {
    checks: [
      // expect: is not assignable to type
      // expect: EnvIssue<"NODE_ENV" | "SITE_URL">
      (env) => env.NODE_ENV === 'production' && !env.SITE_URL && 'SITE_URL is required in production',
    ],
  },
);
