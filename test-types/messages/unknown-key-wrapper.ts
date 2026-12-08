// The same mistake in a generic wrapper's call, which checks its definition with CheckedDefinition.
import { parseEnv, type CheckedDefinition } from '@kldzj/env';

function loadEnv<const D extends CheckedDefinition<D>>(definition: D) {
  return parseEnv(definition);
}
loadEnv({
  // expect: Type '"x"' is not assignable to type '"defualt is not an option of this variable"'.
  NAME: { type: 'string', defualt: 'x' },
});
