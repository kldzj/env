// Stands in for a string schema of an older zod 3, from before Standard Schema: no `~standard`, but methods named
// like a definition's keys (`optional`, `default`), which must not make it look like a built-in type to the compiler.
export interface OldZodString {
  readonly _type: string;
  readonly _output: string;
  readonly _input: string;
  readonly _def: { readonly typeName: 'ZodString'; readonly checks: readonly unknown[] };
  readonly description: string | undefined;
  parse(data: unknown): string;
  safeParse(data: unknown): { success: true; data: string } | { success: false; error: Error };
  optional(): unknown;
  nullable(): unknown;
  default(value: string): unknown;
  describe(description: string): this;
  min(length: number): this;
  url(): this;
}
