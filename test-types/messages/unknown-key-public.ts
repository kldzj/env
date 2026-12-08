// The same mistake in parsePublicEnv, in a plain definition and in a `[value, definition]` line.
import { parsePublicEnv } from '@kldzj/env/public';

parsePublicEnv(
  {
    // expect: Type '","' is not assignable to type '"separator is not an option of this variable"'.
    VITE_NAME: { type: 'string', separator: ',' },
  },
  { env: {} },
);
parsePublicEnv({
  // expect: Type 'true' is not assignable to type '"optinal is not an option of this variable"'.
  NEXT_PUBLIC_NAME: [process.env.NEXT_PUBLIC_NAME, { type: 'string', optinal: true }],
});
