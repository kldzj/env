// A check with a block body whose issue names a variable the definition does not have: the error is at the check, and
// its first line names the check type with the names it takes.
import { parseEnv } from '@kldzj/env';

parseEnv(
  { NODE_ENV: { type: 'string' }, SITE_URL: { type: 'url', optional: true } },
  {
    checks: [
      // expect: is not assignable to type 'EnvCheck<ParsedEnv<
      // expect: }>, "NODE_ENV" | "SITE_URL">'.
      // expect: Type '"SITE_ULR"' is not assignable to type '"NODE_ENV" | "SITE_URL"'
      (env) => {
        if (env.NODE_ENV === 'production' && !env.SITE_URL) return { name: 'SITE_ULR', message: 'is required' };
        return undefined;
      },
    ],
  },
);
