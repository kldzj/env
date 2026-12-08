// A misspelt key: the error is at that key, and says it is not an option of the variable.
import { parseEnv } from '@kldzj/env';

parseEnv({
  // expect: Type 'true' is not assignable to type '"secrte is not an option of this variable"'.
  DATABASE_URL: { type: 'url', secrte: true },
});
