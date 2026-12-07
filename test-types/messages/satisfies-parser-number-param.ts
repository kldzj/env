// A definition kept in a variable is checked with `satisfies EnvDefinition`: against the VarDefinition union.
import type { EnvDefinition } from '@kldzj/env';

export const definition = {
  // expect: Type '(v: number) => number' is not assignable to type '(value: string, definition: ParserVar<unknown>) => unknown'.
  // expect: Types of parameters 'v' and 'value' are incompatible.
  A: { parser: (v: number) => v },
} as const satisfies EnvDefinition;
