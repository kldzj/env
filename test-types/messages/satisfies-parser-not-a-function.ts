// A definition kept in a variable is checked with `satisfies EnvDefinition`: against the VarDefinition union.
import type { EnvDefinition } from '@kldzj/env';

export const definition = {
  // expect: Type 'string' is not assignable to type '(value: string, definition: ParserVar<unknown>) => unknown'.
  A: { parser: 'x' },
} as const satisfies EnvDefinition;
