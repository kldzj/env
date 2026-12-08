// A plain definition in parsePublicEnv without options.env: the bundler inlines only a literal process.env.NAME, so
// each entry needs its value, and the error says how to write it.
import { parsePublicEnv } from '@kldzj/env/public';

parsePublicEnv({
  // expect: is not assignable to type '"pass its value: [process.env.NEXT_PUBLIC_SITE_URL, …], or pass options.env (with explicit type arguments, also its type)"'.
  NEXT_PUBLIC_SITE_URL: { type: 'url' },
});
