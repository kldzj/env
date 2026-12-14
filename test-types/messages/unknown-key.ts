// A misspelt key: the error is at that key, and says it is not an option of the variable.
import { parseEnv } from '@kldzj/env';

const env = parseEnv({
  REQUIRED: { type: 'string', optional: false },
  DEFAULTED: { type: 'port', optional: true, default: 3000 },
  // expect: Type 'true' is not assignable to type '"secrte is not an option of this variable"'.
  DATABASE_URL: { type: 'url', secrte: true },
});
// No extra errors on variables whose values are always defined.
env.REQUIRED.toUpperCase();
env.DEFAULTED.toFixed();
