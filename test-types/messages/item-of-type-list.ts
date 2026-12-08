// A list as a list's item: the error lists the types an item can have.
import { parseEnv } from '@kldzj/env';

parseEnv({
  // names the problem: "boolean" | "enum" | "integer" | "json" | "number" | "port" | "string" | "url"
  // expect: Type '"list"' is not assignable to type '"boolean" | "enum" | "integer" | "json" | "number" | "port" | "string" | "url"'.
  LISTS: { type: 'list', item: { type: 'list' } },
});
