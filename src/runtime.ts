// Environment probes. They read the given global object (default: globalThis) only when called, never at module load.

interface Probed {
  window?: unknown;
  document?: unknown;
  process?: { versions?: { node?: unknown } };
}

/**
 * True in a real browser: `window` and `document` exist and `process.versions.node` is not a string. jsdom and
 * happy-dom test environments and Electron renderers run on Node, Bun or Deno, which all set it, so they are not.
 */
export function isRealBrowser(g: object = globalThis): boolean {
  const { window, document, process } = g as Probed;
  return window !== undefined && document !== undefined && typeof process?.versions?.node !== 'string';
}

/** True when a `window` global exists (a browser, or a DOM emulation in tests). */
export function hasWindow(g: object = globalThis): boolean {
  return (g as Probed).window !== undefined;
}
