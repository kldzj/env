// The definition's type given explicitly with a plain definition: options.env's type takes its default, undefined,
// so the error says to pass the value or options.env, and with explicit type arguments its type too
// (parsePublicEnv<typeof definition, typeof env> compiles: see test-types/public.ts).
import { parsePublicEnv } from '@kldzj/env/public';

const definition = { VITE_SITE_URL: { type: 'url' } } as const;
declare const env: Record<string, string>;
// expect: pass its value: [process.env.VITE_SITE_URL, …], or pass options.env (with explicit type arguments, also its type)
parsePublicEnv<typeof definition>(definition);
// expect: pass its value: [process.env.VITE_SITE_URL, …], or pass options.env (with explicit type arguments, also its type)
parsePublicEnv<typeof definition>(definition, { env });
