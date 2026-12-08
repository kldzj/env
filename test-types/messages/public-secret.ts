// `secret` on a public variable: its value is built into the browser code, so it cannot be kept secret. The same
// message in a tuple and in a plain definition read from options.env.
import { parsePublicEnv } from '@kldzj/env/public';
import * as z from 'zod';

parsePublicEnv({
  // expect: Type 'true' is not assignable to type '"secret is not an option of a public variable: its value is built into the browser code"'.
  NEXT_PUBLIC_A: [process.env.NEXT_PUBLIC_A, { type: 'string', secret: true }],
  // expect: Type 'true' is not assignable to type '"secret is not an option of a public variable: its value is built into the browser code"'.
  NEXT_PUBLIC_B: [process.env.NEXT_PUBLIC_B, { schema: z.string(), secret: true }],
});

declare const env: Record<string, string | undefined>;
parsePublicEnv(
  {
    // expect: Type 'true' is not assignable to type '"secret is not an option of a public variable: its value is built into the browser code"'.
    VITE_A: { type: 'port', secret: true },
  },
  { env },
);
