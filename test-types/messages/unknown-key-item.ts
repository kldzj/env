// A list's option on its item: the error says it is not an option of the item.
import { parseEnv } from '@kldzj/env';

parseEnv({
  // expect: Type 'true' is not assignable to type '"secret is not an option of a list's item"'.
  PORTS: { type: 'list', item: { type: 'port', secret: true } },
});
