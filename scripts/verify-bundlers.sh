#!/usr/bin/env bash
# Verifies the packed @kldzj/env inside real Next.js and Vite production builds, served and loaded in headless
# Chromium, the public mismatch check under `next dev`, parseEnv's `skip` option in a `next build` without the
# server's environment, the README's "Next.js: stop at startup" recipe under `next start` (instrumentation hook,
# `onError: 'exit'`), and its Vite recipe that fails `vite build` (loadEnv in vite.config.ts). Manual check, not part
# of CI. Needs Node, pnpm, npm and the Playwright Chromium in
# ~/.cache/ms-playwright (nothing is downloaded: the script fails if the matching browser is missing).
#
#   bash scripts/verify-bundlers.sh
#
# Environment: KEEP=1 keeps the scratch directory; EVIDENCE_DIR=<dir> receives the screenshots, the logs and the check
# results (default: .verify-bundlers-evidence/ in the repository, git-ignored; it outlives the scratch directory);
# PLAYWRIGHT_VERSION pins playwright to a version whose Chromium revision is installed.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SCRATCH="${HOME}/.cache/claude-scratch/env-bundlers"
EVIDENCE_DIR="${EVIDENCE_DIR:-$ROOT/.verify-bundlers-evidence}"
PLAYWRIGHT_VERSION="${PLAYWRIGHT_VERSION:-1.65.2}"
NEXT_PORT=4311
VITE_PORT=4312
NEXT_DEV_PORT=4313
NEXT_SKIP_PORT=4314
NEXT_STARTUP_PORT=4315
VITE_DEV_PORT=4316
SITE_URL="https://verify.example"
SITE_LABEL="next-bundle-check-42"
API_URL="https://api.verify.example"
APP_LABEL="vite-bundle-check-42"
SECRET_DB="postgres://verify-user:verify-secret-9137@db.internal.example/app"

# Keep memory use bounded: this machine is shared with a desktop session.
if [[ -z "${VERIFY_BUNDLERS_CAPPED:-}" ]] && command -v systemd-run >/dev/null 2>&1; then
  exec systemd-run --user --scope --quiet -p MemoryMax=6G -p MemorySwapMax=0 \
    env VERIFY_BUNDLERS_CAPPED=1 bash "${BASH_SOURCE[0]}" "$@"
fi

SERVER_PGIDS=()
stop_servers() {
  for pgid in "${SERVER_PGIDS[@]:-}"; do
    [[ -n "$pgid" ]] && kill -- "-$pgid" 2>/dev/null || true
  done
  SERVER_PGIDS=()
}
cleanup() {
  local status=$?
  trap - EXIT INT TERM
  stop_servers
  sleep 0.5
  if [[ "${KEEP:-}" == 1 ]]; then
    echo "KEEP=1: scratch directory kept at $SCRATCH"
  else
    rm -rf "$SCRATCH"
  fi
  if [[ $status -ne 0 ]]; then echo "verify-bundlers: FAILED (exit $status)" >&2; fi
  exit "$status"
}
trap cleanup EXIT INT TERM

log() { printf '\n== %s\n' "$*"; }
install() { npm install --no-audit --no-fund --loglevel=error --no-progress "$@"; }

wait_for() { # url
  for _ in $(seq 1 60); do
    curl -fsS -o /dev/null "$1" 2>/dev/null && return 0
    sleep 0.5
  done
  echo "server did not come up: $1" >&2
  return 1
}

listening() { ss -ltn "sport = :$1" | grep -q LISTEN; }

launch_server() { # port, dir, log, command...: starts it in its own process group, which stop_servers kills
  local port=$1 dir=$2 logfile=$3
  shift 3
  if listening "$port"; then echo "port $port is in use" >&2; return 1; fi
  (cd "$dir" && exec setsid "$@" >"$logfile" 2>&1) &
  SERVER_PGIDS+=("$!")
}

start_server() { # port, dir, log, command...: launches it and waits until / answers with a success status
  launch_server "$@"
  wait_for "http://127.0.0.1:$1/"
}

rm -rf "$SCRATCH"
mkdir -p "$SCRATCH/tools" "$SCRATCH/next/app/server-import" "$SCRATCH/vite/src" "$EVIDENCE_DIR"
EVIDENCE_DIR="$(cd "$EVIDENCE_DIR" && pwd)"
echo "evidence: $EVIDENCE_DIR"
if [[ -n "${VERIFY_BUNDLERS_CAPPED:-}" ]]; then
  cgroup="/sys/fs/cgroup$(cut -d: -f3 /proc/self/cgroup)"
  echo "memory cap: memory.max $(cat "$cgroup/memory.max"), memory.swap.max $(cat "$cgroup/memory.swap.max") ($cgroup)"
fi

log "Build and pack @kldzj/env"
(cd "$ROOT" && pnpm --reporter=silent run build)
TARBALL="$(cd "$ROOT" && npm pack --silent --pack-destination "$SCRATCH" | tail -n1)"
TARBALL="$SCRATCH/$TARBALL"
echo "packed $TARBALL"

# ---------------------------------------------------------------------------------------------------------------
# Next.js app: / uses env.public.ts from a client component; /server-import imports server env.ts from one.
# ---------------------------------------------------------------------------------------------------------------
cd "$SCRATCH/next"
cat > package.json <<EOF
{ "name": "bundler-next", "private": true, "version": "0.0.0" }
EOF
cat > next.config.mjs <<'EOF'
/** @type {import('next').NextConfig} */
export default { productionBrowserSourceMaps: true };
EOF
cat > tsconfig.json <<'EOF'
{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["dom", "dom.iterable", "esnext"],
    "strict": true,
    "noEmit": true,
    "esModuleInterop": true,
    "module": "esnext",
    "moduleResolution": "bundler",
    "resolveJsonModule": true,
    "isolatedModules": true,
    "jsx": "react-jsx",
    "skipLibCheck": true,
    "incremental": true,
    "plugins": [{ "name": "next" }]
  },
  "include": ["next-env.d.ts", "**/*.ts", "**/*.tsx", ".next/types/**/*.ts"],
  "exclude": ["node_modules"]
}
EOF
cat > env.public.ts <<'EOF'
// Safe to import in client components.
import { parsePublicEnv } from '@kldzj/env/public';

export const publicEnv = parsePublicEnv({
  NEXT_PUBLIC_SITE_URL: [process.env.NEXT_PUBLIC_SITE_URL, { type: 'url' }],
  NEXT_PUBLIC_LABEL: [process.env.NEXT_PUBLIC_LABEL, { type: 'string' }],
});
EOF
cat > env.ts <<'EOF'
// Server variables. Importing this from client code is the mistake the browser guard catches.
import { parseEnv } from '@kldzj/env';

export const env = parseEnv({
  DATABASE_URL: { type: 'url', secret: true },
});
EOF
cat > app/layout.tsx <<'EOF'
import type { ReactNode } from 'react';

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: 'system-ui, sans-serif', padding: 24 }}>{children}</body>
    </html>
  );
}
EOF
cat > app/public-view.tsx <<'EOF'
'use client';

import { publicEnv } from '../env.public';

export default function PublicView() {
  return (
    <dl>
      <dt>NEXT_PUBLIC_SITE_URL</dt>
      <dd id="site-url">{publicEnv.NEXT_PUBLIC_SITE_URL}</dd>
      <dt>NEXT_PUBLIC_LABEL</dt>
      <dd id="label">{publicEnv.NEXT_PUBLIC_LABEL}</dd>
    </dl>
  );
}
EOF
cat > app/page.tsx <<'EOF'
import PublicView from './public-view';

export default function Page() {
  return (
    <main>
      <h1>Next.js: public variables</h1>
      <PublicView />
    </main>
  );
}
EOF
cat > app/server-import/server-view.tsx <<'EOF'
'use client';

import { env } from '../../env';

export default function ServerView() {
  return <p id="db-length">DATABASE_URL has {env.DATABASE_URL.length} characters</p>;
}
EOF
cat > app/server-import/page.tsx <<'EOF'
import ServerView from './server-view';

export default function Page() {
  return (
    <main>
      <h1>Next.js: client component importing server env.ts</h1>
      <ServerView />
    </main>
  );
}
EOF

log "Install Next.js app"
install "$TARBALL" next react react-dom typescript @types/react @types/react-dom @types/node
NEXT_V=$(node -p "require('next/package.json').version")
REACT_V=$(node -p "require('react/package.json').version")
TS_V=$(node -p "require('typescript/package.json').version")
echo "next $NEXT_V, react $REACT_V, typescript $TS_V"

log "next build"
NEXT_TELEMETRY_DISABLED=1 NEXT_PUBLIC_SITE_URL="$SITE_URL" NEXT_PUBLIC_LABEL="$SITE_LABEL" \
  DATABASE_URL="$SECRET_DB" npx next build 2>&1 | tee "$EVIDENCE_DIR/next-build.log"

# ---------------------------------------------------------------------------------------------------------------
# Vite app: index.html uses parsePublicEnv with import.meta.env; server.html imports server code.
# ---------------------------------------------------------------------------------------------------------------
cd "$SCRATCH/vite"
cat > package.json <<'EOF'
{ "name": "bundler-vite", "private": true, "version": "0.0.0", "type": "module" }
EOF
cat > vite.config.mjs <<'EOF'
import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    sourcemap: true,
    rollupOptions: { input: { main: 'index.html', server: 'server.html' } },
  },
});
EOF
cat > tsconfig.json <<'EOF'
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "esnext",
    "moduleResolution": "bundler",
    "lib": ["ES2022", "DOM"],
    "strict": true,
    "noEmit": true,
    "skipLibCheck": true,
    "types": ["vite/client"]
  },
  "include": ["src"]
}
EOF
cat > index.html <<'EOF'
<!doctype html>
<html lang="en">
  <head><meta charset="utf-8" /><title>Vite: public variables</title></head>
  <body style="font-family: system-ui, sans-serif; padding: 24px">
    <h1>Vite: public variables</h1>
    <dl>
      <dt>VITE_API_URL</dt><dd id="api-url">loading</dd>
      <dt>VITE_APP_LABEL</dt><dd id="label">loading</dd>
    </dl>
    <script type="module" src="/src/main.ts"></script>
  </body>
</html>
EOF
cat > server.html <<'EOF'
<!doctype html>
<html lang="en">
  <head><meta charset="utf-8" /><title>Vite: importing server code</title></head>
  <body style="font-family: system-ui, sans-serif; padding: 24px">
    <h1>Vite: module importing server env</h1>
    <p id="db-length">loading</p>
    <script type="module" src="/src/server.ts"></script>
  </body>
</html>
EOF
cat > src/env.public.ts <<'EOF'
import { parsePublicEnv } from '@kldzj/env/public';

export const publicEnv = parsePublicEnv(
  {
    VITE_API_URL: { type: 'url' },
    VITE_APP_LABEL: { type: 'string' },
  },
  { env: import.meta.env },
);
EOF
cat > src/env.server.ts <<'EOF'
import { parseEnv } from '@kldzj/env';

export const env = parseEnv({
  DATABASE_URL: { type: 'url', secret: true },
});
EOF
cat > src/main.ts <<'EOF'
import { publicEnv } from './env.public';

document.querySelector('#api-url')!.textContent = publicEnv.VITE_API_URL;
document.querySelector('#label')!.textContent = publicEnv.VITE_APP_LABEL;
EOF
cat > src/server.ts <<'EOF'
import { env } from './env.server';

document.querySelector('#db-length')!.textContent = `DATABASE_URL has ${env.DATABASE_URL.length} characters`;
EOF

log "Install Vite app"
install "$TARBALL" vite typescript zod @types/node
VITE_V=$(node -p "require('vite/package.json').version")
echo "vite $VITE_V"

log "tsc (types resolve through the package exports)"
npx tsc -p tsconfig.json
echo "tsc ok"

log "vite build"
VITE_API_URL="$API_URL" VITE_APP_LABEL="$APP_LABEL" npx vite build 2>&1 | tee "$EVIDENCE_DIR/vite-build.log"

# ---------------------------------------------------------------------------------------------------------------
# Browser checks
# ---------------------------------------------------------------------------------------------------------------
cd "$SCRATCH/tools"
cat > package.json <<'EOF'
{ "name": "bundler-tools", "private": true, "version": "0.0.0", "type": "module" }
EOF
log "Install playwright $PLAYWRIGHT_VERSION (no browser download)"
PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 install "playwright@$PLAYWRIGHT_VERSION"

cat > check.mjs <<'EOF'
import { chromium } from 'playwright';
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import path from 'node:path';

const cfg = JSON.parse(process.env.VERIFY_CONFIG);
const require = createRequire(import.meta.url);
// Absolute path: the package's exports map does not expose dist/errors.js.
const { BROWSER_MESSAGE } = require(path.join(cfg.next.dir, 'node_modules/@kldzj/env/dist/errors.js'));
if (typeof BROWSER_MESSAGE !== 'string' || !BROWSER_MESSAGE) throw new Error('BROWSER_MESSAGE not found in dist/errors.js');

let failures = 0;
function check(name, ok, detail) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? `\n      ${detail}` : ''}`);
  if (!ok) failures += 1;
}

const exe = chromium.executablePath();
if (!existsSync(exe)) {
  console.error(`Chromium for playwright ${cfg.playwright} is not installed (${exe}). Pin PLAYWRIGHT_VERSION to a version matching an installed revision.`);
  process.exit(2);
}

// Turbopack writes index maps (`sections`), webpack and Rollup write flat ones.
const mapSources = (map) => [...(map.sources ?? []), ...(map.sections ?? []).flatMap((s) => mapSources(s.map))];

async function visit(browser, base, route, shot) {
  const page = await browser.newPage({ viewport: { width: 900, height: 500 } });
  const errors = [];
  const consoleLines = [];
  const scripts = [];
  page.on('pageerror', (e) => errors.push(`${e.name}: ${e.message}`));
  page.on('console', (m) => consoleLines.push(`[${m.type()}] ${m.text()}`));
  // A script or source map that cannot be read is a failure, not a skip: the checks below would pass on less evidence.
  const unreadable = [];
  const reads = [];
  page.on('response', (r) => {
    if (/\.m?js(\?|$)/.test(new URL(r.url()).pathname) || (r.headers()['content-type'] ?? '').includes('javascript')) {
      reads.push(
        r.text().then(
          (text) => scripts.push({ url: r.url(), text }),
          (e) => unreadable.push(`script ${r.url()}: ${e.message}`),
        ),
      );
    }
  });
  await page.goto(base + route, { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);
  await Promise.all(reads);
  await page.screenshot({ path: path.join(cfg.evidence, `${shot}.png`), fullPage: true });
  // The sources of every loaded script's source map, read from its sourceMappingURL.
  const sources = [];
  let maps = 0;
  for (const s of scripts) {
    const m = /\/\/# sourceMappingURL=(\S+)/.exec(s.text);
    if (!m) continue;
    const url = new URL(m[1], s.url);
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
      sources.push(...mapSources(await res.json()));
      maps += 1;
    } catch (e) {
      unreadable.push(`source map ${url.href.slice(0, 160)} (of ${s.url}): ${e.message}`);
    }
  }
  const text = (sel) => page.locator(sel).first().textContent({ timeout: 2000 }).catch(() => null);
  return { page, errors, consoleLines, scripts, sources, maps, unreadable, text };
}

// Turbopack follows the package's own source maps and reports src/*.ts; Vite reports dist/*.js.
const hasEntry = (sources, entry) => sources.some((s) => new RegExp(`@kldzj/env/(dist|src)/${entry}\\.(js|ts)$`).test(s));
const browserError = (v) =>
  v.errors.some((e) => e.startsWith('EnvError') && e.includes(BROWSER_MESSAGE)) ||
  v.consoleLines.some((l) => l.includes('EnvError') && l.includes(BROWSER_MESSAGE));

const browser = await chromium.launch({ executablePath: exe });
try {
  for (const app of ['next', 'vite']) {
    const a = cfg[app];
    console.log(`\n--- ${app} (${a.base}) ---`);
    const pub = await visit(browser, a.base, a.publicRoute, `${app}-public`);
    const srv = await visit(browser, a.base, a.serverRoute, `${app}-server-import`);

    // (a) the values are in the client bundles
    for (const [name, value] of Object.entries(a.values)) {
      check(`(a) ${app}: ${name} value is in a client bundle of the public page`, pub.scripts.some((s) => s.text.includes(value)));
    }
    check(`(a) ${app}: the server secret is in no client bundle`, !pub.scripts.concat(srv.scripts).some((s) => s.text.includes(cfg.secretMarker)));

    // every script and its source map was read, so (a) and (b) see all the code the pages loaded
    check(`(b) ${app}: every script and source map of both pages was fetched and parsed (${pub.maps + srv.maps} maps)`,
      pub.unreadable.length + srv.unreadable.length === 0, pub.unreadable.concat(srv.unreadable).join('\n      '));
    // (b) server entry absent from the public page's chunks, present on the server-import page's (positive control)
    check(`(b) ${app}: public page source maps list @kldzj/env public entry (dist/public.js or src/public.ts)`, hasEntry(pub.sources, 'public'), `${pub.sources.length} sources read`);
    check(`(b) ${app}: public page source maps do not list @kldzj/env server entry (dist/index.js or src/index.ts)`, !hasEntry(pub.sources, 'index'));
    check(`(b) ${app}: control, server-import page source maps do list @kldzj/env server entry (dist/index.js or src/index.ts)`, hasEntry(srv.sources, 'index'), `${srv.sources.length} sources read`);

    // (c) served pages in a real browser
    for (const [name, value] of Object.entries(a.values)) {
      const shown = await pub.text(a.selectors[name]);
      check(`(c) ${app}: public page shows ${name}`, shown === value, `got ${JSON.stringify(shown)}`);
    }
    check(`(c) ${app}: public page raises no errors`, pub.errors.length === 0, pub.errors.join(' | '));
    check(`(c) ${app}: server-import page logs EnvError with the browser message`, browserError(srv),
      `pageerrors: ${JSON.stringify(srv.errors)}\n      console: ${JSON.stringify(srv.consoleLines)}`);
    if (srv.errors.length) console.log(`      (browser said: ${srv.errors[0].slice(0, 160)}...)`);
    await pub.page.close();
    await srv.page.close();
  }
} finally {
  await browser.close();
}
console.log(failures ? `\n${failures} check(s) FAILED` : '\nall checks passed');
process.exit(failures ? 1 : 0);
EOF

log "Serve and check in headless Chromium"
start_server "$NEXT_PORT" "$SCRATCH/next" "$SCRATCH/next-server.log" npx next start -p "$NEXT_PORT" -H 127.0.0.1
start_server "$VITE_PORT" "$SCRATCH/vite" "$SCRATCH/vite-server.log" npx vite preview --port "$VITE_PORT" --strictPort --host 127.0.0.1

# Vite's preview serves index.html at / and server.html at /server.html.
VERIFY_CONFIG=$(node -e '
const [evidence, playwright, nextDir, nextPort, vitePort, siteUrl, siteLabel, apiUrl, appLabel, secretMarker] = process.argv.slice(1);
console.log(JSON.stringify({
  evidence, playwright, secretMarker,
  next: { dir: nextDir, base: `http://127.0.0.1:${nextPort}`, publicRoute: "/", serverRoute: "/server-import",
    values: { NEXT_PUBLIC_SITE_URL: siteUrl, NEXT_PUBLIC_LABEL: siteLabel },
    selectors: { NEXT_PUBLIC_SITE_URL: "#site-url", NEXT_PUBLIC_LABEL: "#label" } },
  vite: { base: `http://127.0.0.1:${vitePort}`, publicRoute: "/", serverRoute: "/server.html",
    values: { VITE_API_URL: apiUrl, VITE_APP_LABEL: appLabel },
    selectors: { VITE_API_URL: "#api-url", VITE_APP_LABEL: "#label" } },
}));' "$EVIDENCE_DIR" "$PLAYWRIGHT_VERSION" "$SCRATCH/next" "$NEXT_PORT" "$VITE_PORT" "$SITE_URL" "$SITE_LABEL" "$API_URL" "$APP_LABEL" "verify-secret-9137")
export VERIFY_CONFIG
node check.mjs 2>&1 | tee "$EVIDENCE_DIR/checks.log"
CHECK_STATUS=${PIPESTATUS[0]}

# Stop the servers now: what follows needs the CPU, not the ports.
stop_servers
[[ $CHECK_STATUS -eq 0 ]] || exit "$CHECK_STATUS"

# ---------------------------------------------------------------------------------------------------------------
# next dev: the mismatch check catches a public line that reads the wrong variable (reason #4 for the library).
# NODE_ENV is development there, so on the server parsePublicEnv compares each [value, definition] entry with
# process.env[key]. The slip: NEXT_PUBLIC_SITE_URL's line reads process.env.NEXT_PUBLIC_LABEL; both are set, to
# different values. Then the same app with the line fixed.
# ---------------------------------------------------------------------------------------------------------------
log "next dev: the mismatch check catches a copy-paste slip"
DEV_DIR="$SCRATCH/next-dev"
mkdir "$DEV_DIR"
# copies of the app's sources (next dev rewrites some files) and hard links of its node_modules
cp -a "$SCRATCH/next/package.json" "$SCRATCH/next/next.config.mjs" "$SCRATCH/next/tsconfig.json" "$SCRATCH/next/app" "$DEV_DIR/"
cp -al "$SCRATCH/next/node_modules" "$DEV_DIR/node_modules"
rm -rf "$DEV_DIR/app/server-import"
MISMATCH_TEXT="is given a different value than process.env.NEXT_PUBLIC_SITE_URL"
DEV_CHECKS="$EVIDENCE_DIR/next-dev-checks.log"
: > "$DEV_CHECKS"
# Not a `{ …; } | tee` block: that would run in a subshell, and a dev server started there would escape the trap.
say() { printf '%s\n' "$*" | tee -a "$DEV_CHECKS"; }
DEV_FAILURES=0
dev_check() { # name, ok (true/false), detail
  if [[ $2 == true ]]; then say "PASS  $1"; else say "FAIL  $1"$'\n'"      $3"; DEV_FAILURES=$((DEV_FAILURES + 1)); fi
}
dev_request() { # label, NEXT_PUBLIC_SITE_URL line: writes env.public.ts, runs next dev, requests /, stops it
  local label=$1 line=$2
  cat > "$DEV_DIR/env.public.ts" <<EOF
// Safe to import in client components.
import { parsePublicEnv } from '@kldzj/env/public';

export const publicEnv = parsePublicEnv({
  $line
  NEXT_PUBLIC_LABEL: [process.env.NEXT_PUBLIC_LABEL, { type: 'string' }],
});
EOF
  rm -rf "$DEV_DIR/.next"
  DEV_LOG="$EVIDENCE_DIR/next-dev-$label.log"
  DEV_BODY="$EVIDENCE_DIR/next-dev-$label.html"
  launch_server "$NEXT_DEV_PORT" "$DEV_DIR" "$DEV_LOG" env -u NODE_ENV NEXT_TELEMETRY_DISABLED=1 \
    NEXT_PUBLIC_SITE_URL="$SITE_URL" NEXT_PUBLIC_LABEL="$SITE_LABEL" DATABASE_URL="$SECRET_DB" \
    npx next dev -p "$NEXT_DEV_PORT" -H 127.0.0.1
  for _ in $(seq 1 120); do listening "$NEXT_DEV_PORT" && break; sleep 0.5; done
  # any status: the slip makes the page fail to render, so wait_for (success only) does not fit
  DEV_STATUS=$(curl -sS -o "$DEV_BODY" -w '%{http_code}' --max-time 180 "http://127.0.0.1:$NEXT_DEV_PORT/" || true)
  sleep 1 # let the server finish logging the request
  stop_servers
  for _ in $(seq 1 60); do listening "$NEXT_DEV_PORT" || break; sleep 0.5; done
  DEV_IN_LOG=false
  grep -qF "$MISMATCH_TEXT" "$DEV_LOG" && DEV_IN_LOG=true
  DEV_IN_BODY=false
  grep -qF "$MISMATCH_TEXT" "$DEV_BODY" && DEV_IN_BODY=true
  say "--- $label: GET / answered HTTP $DEV_STATUS; issue text in the server log: $DEV_IN_LOG, in the response: $DEV_IN_BODY"
}

say "next dev $(cd "$DEV_DIR" && node -p "require('next/package.json').version"), started with NODE_ENV unset (next dev sets development)"
dev_request slip "NEXT_PUBLIC_SITE_URL: [process.env.NEXT_PUBLIC_LABEL, { type: 'url' }], // the slip: another variable"
slip_ok=false
[[ $DEV_IN_LOG == true || $DEV_IN_BODY == true ]] && slip_ok=true
dev_check "next dev, slip: requesting / surfaces \"$MISMATCH_TEXT\"" "$slip_ok" "HTTP $DEV_STATUS; see $DEV_LOG and $DEV_BODY"
if [[ $DEV_IN_LOG == true ]]; then say "      server log: $(grep -m1 -F "$MISMATCH_TEXT" "$DEV_LOG" | cut -c1-200)"; fi

dev_request fixed "NEXT_PUBLIC_SITE_URL: [process.env.NEXT_PUBLIC_SITE_URL, { type: 'url' }],"
fixed_ok=false
if [[ $DEV_STATUS == 200 && $DEV_IN_LOG == false && $DEV_IN_BODY == false ]] && grep -qF "$SITE_URL" "$DEV_BODY" \
  && grep -qF "$SITE_LABEL" "$DEV_BODY"; then fixed_ok=true; fi
dev_check "next dev, fixed: / renders both values (HTTP 200) and no mismatch issue is reported" "$fixed_ok" \
  "HTTP $DEV_STATUS, issue in log: $DEV_IN_LOG, in response: $DEV_IN_BODY; see $DEV_LOG and $DEV_BODY"
if [[ $DEV_FAILURES -ne 0 ]]; then say "$DEV_FAILURES next dev check(s) FAILED"; exit 1; fi
say "next dev checks passed"

# ---------------------------------------------------------------------------------------------------------------
# Observation (not a pass/fail check): does `next build` evaluate a server env.ts imported by a static page?
# ---------------------------------------------------------------------------------------------------------------
log "Observation: server env.ts with a top-level parseEnv in a statically rendered Next.js page"
cp -al "$SCRATCH/next" "$SCRATCH/next-obs"
cd "$SCRATCH/next-obs"
rm -rf .next app/server-import
write_page() { # extra line
  cat > app/page.tsx <<EOF
import { env } from '../env';
$1
export default function Page() {
  return <main>DATABASE_URL has {env.DATABASE_URL.length} characters</main>;
}
EOF
}
observe() { # label, command prefix env..., page extra
  local label=$1 extra=$2 withvar=$3
  rm -rf .next
  write_page "$extra"
  echo "--- $label"
  local rc=0
  if [[ "$withvar" == set ]]; then
    env -u DATABASE_URL NEXT_TELEMETRY_DISABLED=1 DATABASE_URL="$SECRET_DB" npx next build >"$EVIDENCE_DIR/obs-$label.log" 2>&1 || rc=$?
  else
    env -u DATABASE_URL NEXT_TELEMETRY_DISABLED=1 npx next build >"$EVIDENCE_DIR/obs-$label.log" 2>&1 || rc=$?
  fi
  echo "next build exit code: $rc"
  grep -vE '^\s*$' "$EVIDENCE_DIR/obs-$label.log" | head -40
}
observe "static-unset" "" unset
observe "static-set" "" set
observe "dynamic-unset" "export const dynamic = 'force-dynamic';" unset

# ---------------------------------------------------------------------------------------------------------------
# skip: the way out of what the observation shows. env.ts passes { skip: process.env.SKIP_ENV_CHECK === '1' }, the
# README's recipe; its two required variables, DATABASE_URL and API_URL, are unset during every build here.
#   control: without SKIP_ENV_CHECK, next build fails collecting page data, with "is missing" for both;
#   (a) SKIP_ENV_CHECK=1 next build succeeds, and next start, with both variables set and SKIP_ENV_CHECK unset, serves
#       the dynamic page (it awaits connection() before reading) with the values of the server's environment;
#   (b) with a statically prerendered page that reads env.API_URL added, SKIP_ENV_CHECK=1 next build fails, and its
#       log has the skip error for API_URL.
# ---------------------------------------------------------------------------------------------------------------
log "next build with skip: building without the server's environment"
SKIP_DIR="$SCRATCH/next-skip"
mkdir -p "$SKIP_DIR/app"
# copies of the app's config (next build rewrites tsconfig.json) and hard links of its node_modules
cp -a "$SCRATCH/next/package.json" "$SCRATCH/next/next.config.mjs" "$SCRATCH/next/tsconfig.json" "$SKIP_DIR/"
cp -a "$SCRATCH/next/app/layout.tsx" "$SKIP_DIR/app/"
cp -al "$SCRATCH/next/node_modules" "$SKIP_DIR/node_modules"
cd "$SKIP_DIR"
SKIP_API_URL="https://api.internal.example/skip-check-42"
cat > env.ts <<'EOF'
// Server variables. The app is built with `SKIP_ENV_CHECK=1 next build`, without them.
import { parseEnv } from '@kldzj/env';

export const env = parseEnv(
  {
    DATABASE_URL: { type: 'url', secret: true },
    API_URL: { type: 'url' },
  },
  { skip: process.env.SKIP_ENV_CHECK === '1' },
);
EOF
cat > app/page.tsx <<'EOF'
import { connection } from 'next/server';
import { env } from '../env';

export default async function Page() {
  await connection(); // rendered per request: the values are read when the server runs, never at build time
  return (
    <main>
      <h1>Next.js: built with skip, served with the variables</h1>
      <p id="api-url">{env.API_URL}</p>
      <p id="db-length">{`DATABASE_URL has ${env.DATABASE_URL.length} characters`}</p>
    </main>
  );
}
EOF
# the skip error's text, from the installed package itself
SKIP_ISSUE="$(node -p "require('./node_modules/@kldzj/env/dist/errors.js').SKIPPED_ISSUE")"
SKIP_TEXT="API_URL $SKIP_ISSUE"
SKIP_CHECKS="$EVIDENCE_DIR/next-skip-checks.log"
: > "$SKIP_CHECKS"
# As in the next dev block: not a `{ …; } | tee` block, so the server started below stays under the trap.
skip_say() { printf '%s\n' "$*" | tee -a "$SKIP_CHECKS"; }
SKIP_FAILURES=0
skip_check() { # name, ok (true/false), detail
  if [[ $2 == true ]]; then skip_say "PASS  $1"; else skip_say "FAIL  $1"$'\n'"      $3"; SKIP_FAILURES=$((SKIP_FAILURES + 1)); fi
}
skip_build() { # label, SKIP_ENV_CHECK value ('' leaves it unset): next build with DATABASE_URL and API_URL unset
  local label=$1 flag=$2
  rm -rf .next
  SKIP_LOG="$EVIDENCE_DIR/next-skip-$label.log"
  SKIP_RC=0
  if [[ -n "$flag" ]]; then
    env -u DATABASE_URL -u API_URL NEXT_TELEMETRY_DISABLED=1 SKIP_ENV_CHECK="$flag" npx next build >"$SKIP_LOG" 2>&1 || SKIP_RC=$?
  else
    env -u DATABASE_URL -u API_URL -u SKIP_ENV_CHECK NEXT_TELEMETRY_DISABLED=1 npx next build >"$SKIP_LOG" 2>&1 || SKIP_RC=$?
  fi
  skip_say "--- $label: next build exited $SKIP_RC (log: $SKIP_LOG)"
}

skip_say "next build $(node -p "require('next/package.json').version"), with DATABASE_URL and API_URL unset for every build"
skip_build control ""
control_ok=false
if [[ $SKIP_RC -ne 0 ]] && grep -qF "Collecting page data" "$SKIP_LOG" && grep -qE 'DATABASE_URL +is missing' "$SKIP_LOG" \
  && grep -qE 'API_URL +is missing' "$SKIP_LOG"; then control_ok=true; fi
skip_check "skip control: without SKIP_ENV_CHECK, next build fails collecting page data, \"is missing\" for both" \
  "$control_ok" "exit $SKIP_RC; see $SKIP_LOG"

skip_build dynamic 1
built_ok=false
if [[ $SKIP_RC -eq 0 ]] && ! grep -qF "EnvError" "$SKIP_LOG"; then built_ok=true; fi
skip_check "skip (a): SKIP_ENV_CHECK=1 next build succeeds, with no EnvError in its log" "$built_ok" "exit $SKIP_RC; see $SKIP_LOG"
# the route table marks / as dynamic (ƒ): it was not prerendered
dynamic_ok=false
grep -qE '^[^[:alnum:]]*ƒ /([[:space:]]|$)' "$SKIP_LOG" && dynamic_ok=true
skip_check "skip (a): the build's route table lists / as dynamic (ƒ)" "$dynamic_ok" "see $SKIP_LOG"

if [[ $built_ok == true ]]; then
  SKIP_BODY="$EVIDENCE_DIR/next-skip-start.html"
  launch_server "$NEXT_SKIP_PORT" "$SKIP_DIR" "$EVIDENCE_DIR/next-skip-start.log" env -u SKIP_ENV_CHECK \
    NEXT_TELEMETRY_DISABLED=1 DATABASE_URL="$SECRET_DB" API_URL="$SKIP_API_URL" npx next start -p "$NEXT_SKIP_PORT" -H 127.0.0.1
  for _ in $(seq 1 60); do listening "$NEXT_SKIP_PORT" && break; sleep 0.5; done
  # any status: a page that fails (such as one still skipped at runtime) is a failed check, not a wait
  START_STATUS=$(curl -sS -o "$SKIP_BODY" -w '%{http_code}' --max-time 60 "http://127.0.0.1:$NEXT_SKIP_PORT/" || true)
  sleep 1 # let the server finish logging the request
  stop_servers
  for _ in $(seq 1 60); do listening "$NEXT_SKIP_PORT" || break; sleep 0.5; done
  served_ok=false
  if [[ $START_STATUS == 200 ]] && grep -qF "<p id=\"api-url\">$SKIP_API_URL</p>" "$SKIP_BODY" \
    && grep -qF "DATABASE_URL has ${#SECRET_DB} characters" "$SKIP_BODY"; then served_ok=true; fi
  skip_say "--- next start (DATABASE_URL and API_URL set, SKIP_ENV_CHECK unset): GET / answered HTTP $START_STATUS (body: $SKIP_BODY)"
  skip_check "skip (a): next start serves / with API_URL's value and DATABASE_URL's length (${#SECRET_DB}) from its environment" \
    "$served_ok" "HTTP $START_STATUS; see $SKIP_BODY and $EVIDENCE_DIR/next-skip-start.log"
else
  skip_check "skip (a): next start serves / with the values from its environment" false "not run: the build failed"
fi

mkdir -p app/prerendered
cat > app/prerendered/page.tsx <<'EOF'
import { env } from '../../env';

// No request-time API: next build prerenders this page, and under skip there is no value to give it.
export default function Page() {
  return <main>API_URL is {env.API_URL}</main>;
}
EOF
skip_build prerendered 1
prerender_ok=false
if [[ $SKIP_RC -ne 0 ]] && grep -qF "$SKIP_TEXT" "$SKIP_LOG"; then prerender_ok=true; fi
skip_check "skip (b): with a prerendered page that reads env.API_URL, next build fails with the skip error for API_URL" \
  "$prerender_ok" "exit $SKIP_RC; expected \"$SKIP_TEXT\" in $SKIP_LOG"
if grep -qF "$SKIP_TEXT" "$SKIP_LOG"; then
  skip_say "      build log: $(grep -m1 -F "$SKIP_TEXT" "$SKIP_LOG" | sed 's/^[[:space:]]*//' | cut -c1-240)"
fi
if [[ $SKIP_FAILURES -ne 0 ]]; then skip_say "$SKIP_FAILURES next build skip check(s) FAILED"; exit 1; fi
skip_say "next build skip checks passed"

# ---------------------------------------------------------------------------------------------------------------
# Next.js: stop at startup, the README's recipe. instrumentation.ts imports instrumentation-node.ts in the Node.js
# runtime, which imports env.ts: `import 'server-only'` first, then parseEnv with { onError: 'exit', skip:
# SKIP_ENV_CHECK === '1' }. Built with SKIP_ENV_CHECK=1 and no variables, as in the README's Dockerfile line.
#   (a) the build succeeds;
#   (b) next start with DATABASE_URL unset and SITE_URL not https exits with code 1 by itself, before any request,
#       having printed `EnvError: ` and the list of problems once, as the README shows it, without a stack trace;
#   (c) control: next start with both variables set serves / with their values, and keeps running;
#   (d) the README's reason for onError: 'exit': with the default onError, the same broken next start keeps running
#       and answers 500;
#   (e) server-only: a client component that imports env.ts fails next build, with server-only in the log.
# ---------------------------------------------------------------------------------------------------------------
log "next start: a broken environment stops the server at startup"
STARTUP_DIR="$SCRATCH/next-startup"
mkdir -p "$STARTUP_DIR/app"
cp -a "$SCRATCH/next/package.json" "$SCRATCH/next/next.config.mjs" "$SCRATCH/next/tsconfig.json" "$STARTUP_DIR/"
cp -a "$SCRATCH/next/app/layout.tsx" "$STARTUP_DIR/app/"
cp -al "$SCRATCH/next/node_modules" "$STARTUP_DIR/node_modules"
cd "$STARTUP_DIR"
cat > instrumentation.ts <<'EOF'
// instrumentation.ts, next to app/ (or in src/)
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    await import('./instrumentation-node');
  }
}
EOF
cat > instrumentation-node.ts <<'EOF'
// instrumentation-node.ts: imported only in the Node.js runtime, never in the edge runtime
import './env';
EOF
cat > env.ts <<'EOF'
// env.ts
import 'server-only';
import { parseEnv } from '@kldzj/env';

export const env = parseEnv(
  {
    DATABASE_URL: { type: 'url', secret: true },
    SITE_URL: { type: 'url', protocols: ['https'] },
  },
  { onError: 'exit', skip: process.env.SKIP_ENV_CHECK === '1' },
);
EOF
cat > app/page.tsx <<'EOF'
import { connection } from 'next/server';
import { env } from '../env';

export default async function Page() {
  await connection(); // rendered per request, with the server's values
  return (
    <main>
      <h1>Next.js: checked at startup</h1>
      <p id="site-url">{env.SITE_URL}</p>
      <p id="db-length">{`DATABASE_URL has ${env.DATABASE_URL.length} characters`}</p>
    </main>
  );
}
EOF
STARTUP_CHECKS="$EVIDENCE_DIR/next-startup-checks.log"
: > "$STARTUP_CHECKS"
startup_say() { printf '%s\n' "$*" | tee -a "$STARTUP_CHECKS"; }
STARTUP_FAILURES=0
startup_check() { # name, ok (true/false), detail
  if [[ $2 == true ]]; then startup_say "PASS  $1"; else startup_say "FAIL  $1"$'\n'"      $3"; STARTUP_FAILURES=$((STARTUP_FAILURES + 1)); fi
}
STARTUP_SITE="https://startup.verify.example"
STARTUP_LIST=$'EnvError: 2 environment variables are invalid:\n  DATABASE_URL  is missing\n  SITE_URL      "http://startup.verify.example" is not an https URL'
startup_say "next $(node -p "require('next/package.json').version"); server-only is not installed (Next.js handles the import itself)"

STARTUP_BUILD_LOG="$EVIDENCE_DIR/next-startup-build.log"
STARTUP_RC=0
env -u DATABASE_URL -u SITE_URL NEXT_TELEMETRY_DISABLED=1 SKIP_ENV_CHECK=1 npx next build >"$STARTUP_BUILD_LOG" 2>&1 || STARTUP_RC=$?
startup_say "--- SKIP_ENV_CHECK=1 next build, DATABASE_URL and SITE_URL unset: exited $STARTUP_RC (log: $STARTUP_BUILD_LOG)"
startup_build_ok=false
if [[ $STARTUP_RC -eq 0 ]] && ! grep -qF "EnvError" "$STARTUP_BUILD_LOG"; then startup_build_ok=true; fi
startup_check "startup (a): SKIP_ENV_CHECK=1 next build succeeds with the recipe, with no EnvError in its log" \
  "$startup_build_ok" "exit $STARTUP_RC; see $STARTUP_BUILD_LOG"

if [[ $startup_build_ok == true ]]; then
  # In the foreground, without a request: a server that stops at startup exits by itself; one that does not is
  # stopped by timeout (exit 124).
  STARTUP_LOG="$EVIDENCE_DIR/next-startup-broken.log"
  STARTUP_RC=0
  if listening "$NEXT_STARTUP_PORT"; then echo "port $NEXT_STARTUP_PORT is in use" >&2; exit 1; fi
  env -u DATABASE_URL -u SKIP_ENV_CHECK NEXT_TELEMETRY_DISABLED=1 SITE_URL="http://startup.verify.example" \
    timeout --kill-after=5 60 npx next start -p "$NEXT_STARTUP_PORT" -H 127.0.0.1 >"$STARTUP_LOG" 2>&1 || STARTUP_RC=$?
  startup_say "--- next start, DATABASE_URL unset and SITE_URL=http://startup.verify.example, no request sent: exited $STARTUP_RC (log: $STARTUP_LOG)"
  sed 's/^/      | /' "$STARTUP_LOG" | tee -a "$STARTUP_CHECKS"
  startup_check "startup (b): next start exits with code 1 by itself (not stopped by the 60 s timeout)" \
    "$([[ $STARTUP_RC -eq 1 ]] && echo true || echo false)" "exit $STARTUP_RC; see $STARTUP_LOG"
  list_ok=false
  if [[ "$(grep -cF 'environment variables are invalid' "$STARTUP_LOG")" == 1 ]] \
    && [[ "$(grep -cx 'EnvError: 2 environment variables are invalid:' "$STARTUP_LOG")" == 1 ]] \
    && node -e 'process.exit(require("fs").readFileSync(process.argv[1], "utf8").includes(process.argv[2]) ? 0 : 1)' \
      "$STARTUP_LOG" "$STARTUP_LIST"; then
    list_ok=true
  fi
  startup_check "startup (b): its output has EnvError: and the README's list of problems, once, the list on lines of its own" \
    "$list_ok" "see $STARTUP_LOG"
  stack_ok=true
  # The list's first line is the one EnvError. A stack frame, an error object (Next.js's `Error [`, util.inspect's
  # `issues:`) or a second EnvError would be the error thrown or logged.
  if grep -qE '^[[:space:]]+at |Error \[|issues:' "$STARTUP_LOG" || [[ "$(grep -c 'EnvError' "$STARTUP_LOG")" != 1 ]]; then
    stack_ok=false
  fi
  startup_check "startup (b): its output has no stack trace and no error object" "$stack_ok" "see $STARTUP_LOG"

  STARTUP_BODY="$EVIDENCE_DIR/next-startup-ok.html"
  launch_server "$NEXT_STARTUP_PORT" "$STARTUP_DIR" "$EVIDENCE_DIR/next-startup-ok.log" env -u SKIP_ENV_CHECK \
    NEXT_TELEMETRY_DISABLED=1 DATABASE_URL="$SECRET_DB" SITE_URL="$STARTUP_SITE" npx next start -p "$NEXT_STARTUP_PORT" -H 127.0.0.1
  for _ in $(seq 1 60); do listening "$NEXT_STARTUP_PORT" && break; sleep 0.5; done
  STARTUP_STATUS=$(curl -sS -o "$STARTUP_BODY" -w '%{http_code}' --max-time 60 "http://127.0.0.1:$NEXT_STARTUP_PORT/" || true)
  sleep 1
  still_up=false
  listening "$NEXT_STARTUP_PORT" && still_up=true
  stop_servers
  for _ in $(seq 1 60); do listening "$NEXT_STARTUP_PORT" || break; sleep 0.5; done
  served_ok=false
  if [[ $STARTUP_STATUS == 200 && $still_up == true ]] && grep -qF "<p id=\"site-url\">$STARTUP_SITE</p>" "$STARTUP_BODY" \
    && grep -qF "DATABASE_URL has ${#SECRET_DB} characters" "$STARTUP_BODY"; then served_ok=true; fi
  startup_say "--- next start with both variables set: GET / answered HTTP $STARTUP_STATUS, still listening after it: $still_up"
  startup_check "startup (c): control, with the variables set next start serves / with their values and keeps running" \
    "$served_ok" "HTTP $STARTUP_STATUS; see $STARTUP_BODY and $EVIDENCE_DIR/next-startup-ok.log"
else
  startup_check "startup (b), (c): next start" false "not run: the build failed"
fi

# (d) the recipe without onError: 'exit'
THROW_DIR="$SCRATCH/next-startup-throw"
mkdir -p "$THROW_DIR"
cp -a "$STARTUP_DIR/package.json" "$STARTUP_DIR/next.config.mjs" "$STARTUP_DIR/tsconfig.json" "$STARTUP_DIR/app" \
  "$STARTUP_DIR/instrumentation.ts" "$STARTUP_DIR/instrumentation-node.ts" "$THROW_DIR/"
sed "s/{ onError: 'exit', skip/{ skip/" "$STARTUP_DIR/env.ts" > "$THROW_DIR/env.ts"
cp -al "$STARTUP_DIR/node_modules" "$THROW_DIR/node_modules"
cd "$THROW_DIR"
THROW_RC=0
env -u DATABASE_URL -u SITE_URL NEXT_TELEMETRY_DISABLED=1 SKIP_ENV_CHECK=1 npx next build \
  >"$EVIDENCE_DIR/next-startup-throw-build.log" 2>&1 || THROW_RC=$?
if [[ $THROW_RC -eq 0 ]]; then
  THROW_LOG="$EVIDENCE_DIR/next-startup-throw.log"
  launch_server "$NEXT_STARTUP_PORT" "$THROW_DIR" "$THROW_LOG" env -u DATABASE_URL -u SKIP_ENV_CHECK \
    NEXT_TELEMETRY_DISABLED=1 SITE_URL="http://startup.verify.example" npx next start -p "$NEXT_STARTUP_PORT" -H 127.0.0.1
  for _ in $(seq 1 60); do listening "$NEXT_STARTUP_PORT" && break; sleep 0.5; done
  THROW_STATUS=$(curl -sS -o /dev/null -w '%{http_code}' --max-time 60 "http://127.0.0.1:$NEXT_STARTUP_PORT/" || true)
  sleep 1
  throw_up=false
  listening "$NEXT_STARTUP_PORT" && throw_up=true
  stop_servers
  for _ in $(seq 1 60); do listening "$NEXT_STARTUP_PORT" || break; sleep 0.5; done
  startup_say "--- without onError: 'exit', the same broken environment: GET / answered HTTP $THROW_STATUS, still listening after it: $throw_up (log: $THROW_LOG)"
  throw_ok=false
  [[ $THROW_STATUS == 500 && $throw_up == true ]] && grep -qF "environment variables are invalid" "$THROW_LOG" && throw_ok=true
  startup_check "startup (d): without onError: 'exit', next start logs the error and keeps running, answering 500" \
    "$throw_ok" "HTTP $THROW_STATUS, listening: $throw_up; see $THROW_LOG"
else
  startup_check "startup (d): without onError: 'exit'" false "the build failed: see $EVIDENCE_DIR/next-startup-throw-build.log"
fi

# (e) server-only turns a client component's import of env.ts into a build error
CLIENT_DIR="$SCRATCH/next-startup-client"
mkdir -p "$CLIENT_DIR"
cp -a "$STARTUP_DIR/package.json" "$STARTUP_DIR/next.config.mjs" "$STARTUP_DIR/tsconfig.json" "$STARTUP_DIR/app" \
  "$STARTUP_DIR/instrumentation.ts" "$STARTUP_DIR/instrumentation-node.ts" "$STARTUP_DIR/env.ts" "$CLIENT_DIR/"
cp -al "$STARTUP_DIR/node_modules" "$CLIENT_DIR/node_modules"
mkdir -p "$CLIENT_DIR/app/client-import"
cat > "$CLIENT_DIR/app/client-import/server-view.tsx" <<'EOF'
'use client';

import { env } from '../../env';

export default function ServerView() {
  return <p>DATABASE_URL has {env.DATABASE_URL.length} characters</p>;
}
EOF
cat > "$CLIENT_DIR/app/client-import/page.tsx" <<'EOF'
import ServerView from './server-view';

export default function Page() {
  return <ServerView />;
}
EOF
cd "$CLIENT_DIR"
CLIENT_LOG="$EVIDENCE_DIR/next-startup-client-build.log"
CLIENT_RC=0
env -u DATABASE_URL -u SITE_URL NEXT_TELEMETRY_DISABLED=1 SKIP_ENV_CHECK=1 npx next build >"$CLIENT_LOG" 2>&1 || CLIENT_RC=$?
startup_say "--- a client component importing env.ts (server-only first): next build exited $CLIENT_RC (log: $CLIENT_LOG)"
grep -m3 -iF "server-only" "$CLIENT_LOG" | sed 's/^/      build log: /' | tee -a "$STARTUP_CHECKS" || true
client_ok=false
[[ $CLIENT_RC -ne 0 ]] && grep -qiF "server-only" "$CLIENT_LOG" && client_ok=true
startup_check "startup (e): with import 'server-only' first in env.ts, a client component importing it fails next build" \
  "$client_ok" "exit $CLIENT_RC; see $CLIENT_LOG"
if [[ $STARTUP_FAILURES -ne 0 ]]; then startup_say "$STARTUP_FAILURES next start check(s) FAILED"; exit 1; fi
startup_say "next start checks passed"

# ---------------------------------------------------------------------------------------------------------------
# Vite: fail the build, the README's recipe. src/env.definition.ts holds the definition (zod and a built-in type);
# src/env.public.ts reads it with import.meta.env, and vite.config.ts checks it with loadEnv(mode, process.cwd(),
# 'VITE_'), importing the definition with its .ts extension.
#   (types) tsc accepts the config with the tsconfig.node.json of Vite's templates (create-vite 9.4);
#   (a) vite build with VITE_API_URL missing fails, and prints the list of problems, without Vite's warning about
#       config imports;
#   (b) with an invalid VITE_API_URL in .env, it fails with that value's problem (loadEnv reads the files);
#   (c) control: with VITE_API_URL set, it succeeds, and the value is in the bundle;
#   (d) the dev server with VITE_API_URL missing exits with code 1 by itself, with the list.
# ---------------------------------------------------------------------------------------------------------------
log "vite build: the config recipe fails the build on a missing VITE_ variable"
VBUILD_DIR="$SCRATCH/vite-build"
mkdir -p "$VBUILD_DIR/src"
cp -a "$SCRATCH/vite/package.json" "$VBUILD_DIR/"
cp -al "$SCRATCH/vite/node_modules" "$VBUILD_DIR/node_modules"
cd "$VBUILD_DIR"
cat > src/env.definition.ts <<'EOF'
// src/env.definition.ts
import type { PublicEnvDefinition } from '@kldzj/env/public';
import * as z from 'zod';

export const publicDefinition = {
  VITE_API_URL: z.url(),
  VITE_DEBUG: { type: 'boolean', default: false },
} as const satisfies PublicEnvDefinition;
EOF
cat > src/env.public.ts <<'EOF'
// src/env.public.ts
import { parsePublicEnv } from '@kldzj/env/public';
import { publicDefinition } from './env.definition';

export const publicEnv = parsePublicEnv(publicDefinition, { env: import.meta.env });
EOF
cat > vite.config.ts <<'EOF'
// vite.config.ts
import { defineConfig, loadEnv } from 'vite';
import { parsePublicEnv } from '@kldzj/env/public';
import { publicDefinition } from './src/env.definition.ts';

export default defineConfig(({ mode }) => {
  // the VITE_ variables of this mode's .env files and of the environment, as Vite builds them in
  parsePublicEnv(publicDefinition, { env: loadEnv(mode, process.cwd(), 'VITE_') });
  return {};
});
EOF
# create-vite 9.4's template-react-ts/tsconfig.node.json, without its tsBuildInfoFile
cat > tsconfig.node.json <<'EOF'
{
  "compilerOptions": {
    "target": "es2023",
    "lib": ["ES2023"],
    "types": ["node"],
    "skipLibCheck": true,
    "module": "nodenext",
    "allowImportingTsExtensions": true,
    "verbatimModuleSyntax": true,
    "moduleDetection": "force",
    "noEmit": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "erasableSyntaxOnly": true,
    "noFallthroughCasesInSwitch": true
  },
  "include": ["vite.config.ts"]
}
EOF
cat > index.html <<'EOF'
<!doctype html>
<html lang="en">
  <head><meta charset="utf-8" /><title>Vite: checked at build time</title></head>
  <body>
    <p id="api-url">loading</p>
    <script type="module" src="/src/main.ts"></script>
  </body>
</html>
EOF
cat > src/main.ts <<'EOF'
import { publicEnv } from './env.public';

document.querySelector('#api-url')!.textContent = publicEnv.VITE_API_URL;
EOF
VBUILD_CHECKS="$EVIDENCE_DIR/vite-build-checks.log"
: > "$VBUILD_CHECKS"
vbuild_say() { printf '%s\n' "$*" | tee -a "$VBUILD_CHECKS"; }
VBUILD_FAILURES=0
vbuild_check() { # name, ok (true/false), detail
  if [[ $2 == true ]]; then vbuild_say "PASS  $1"; else vbuild_say "FAIL  $1"$'\n'"      $3"; VBUILD_FAILURES=$((VBUILD_FAILURES + 1)); fi
}
vbuild() { # label, VITE_API_URL value ('' leaves it unset)
  local label=$1 value=$2
  rm -rf dist
  VBUILD_LOG="$EVIDENCE_DIR/vite-build-$label.log"
  VBUILD_RC=0
  if [[ -n "$value" ]]; then
    env -u VITE_DEBUG VITE_API_URL="$value" npx vite build >"$VBUILD_LOG" 2>&1 || VBUILD_RC=$?
  else
    env -u VITE_API_URL -u VITE_DEBUG npx vite build >"$VBUILD_LOG" 2>&1 || VBUILD_RC=$?
  fi
  vbuild_say "--- $label: vite build exited $VBUILD_RC (log: $VBUILD_LOG)"
}
vbuild_say "vite $(node -p "require('vite/package.json').version"), zod $(node -p "require('zod/package.json').version")"
types_ok=false
npx tsc -p tsconfig.node.json >"$EVIDENCE_DIR/vite-build-tsc.log" 2>&1 && types_ok=true
vbuild_check "vite (types): tsc accepts vite.config.ts with the tsconfig.node.json of Vite's templates" "$types_ok" \
  "see $EVIDENCE_DIR/vite-build-tsc.log"

vbuild missing ""
missing_ok=false
if [[ $VBUILD_RC -ne 0 ]] && grep -qF "1 environment variable is invalid:" "$VBUILD_LOG" \
  && grep -qE 'VITE_API_URL +is missing' "$VBUILD_LOG" && [[ ! -e dist/index.html ]] \
  && ! grep -qF "configLoader" "$VBUILD_LOG"; then missing_ok=true; fi
vbuild_check "vite (a): with VITE_API_URL missing, vite build fails with \"VITE_API_URL  is missing\", writes no dist/index.html, and warns of nothing" \
  "$missing_ok" "exit $VBUILD_RC; see $VBUILD_LOG"
grep -m1 -E 'VITE_API_URL +is missing' "$VBUILD_LOG" | sed 's/^/      build log: /' | tee -a "$VBUILD_CHECKS" || true

printf 'VITE_API_URL=not-a-url\n' > .env
vbuild invalid-in-dotenv ""
rm .env
dotenv_ok=false
if [[ $VBUILD_RC -ne 0 ]] && grep -qF '"not-a-url": Invalid URL' "$VBUILD_LOG"; then dotenv_ok=true; fi
vbuild_check "vite (b): with VITE_API_URL=not-a-url in .env, vite build fails with that value's problem" \
  "$dotenv_ok" "exit $VBUILD_RC; see $VBUILD_LOG"

vbuild control "$API_URL"
control_ok=false
if [[ $VBUILD_RC -eq 0 ]] && grep -rqF "$API_URL" dist/assets; then control_ok=true; fi
vbuild_check "vite (c): control, with VITE_API_URL set vite build succeeds and the value is in the bundle" \
  "$control_ok" "exit $VBUILD_RC; see $VBUILD_LOG"

# In the foreground: a dev server that stops exits by itself; one that does not is stopped by timeout (exit 124).
VDEV_LOG="$EVIDENCE_DIR/vite-dev-missing.log"
VDEV_RC=0
if listening "$VITE_DEV_PORT"; then echo "port $VITE_DEV_PORT is in use" >&2; exit 1; fi
env -u VITE_API_URL -u VITE_DEBUG timeout --kill-after=5 60 npx vite --port "$VITE_DEV_PORT" --strictPort --host 127.0.0.1 \
  >"$VDEV_LOG" 2>&1 || VDEV_RC=$?
vbuild_say "--- dev server, VITE_API_URL missing: exited $VDEV_RC (log: $VDEV_LOG)"
dev_ok=false
if [[ $VDEV_RC -eq 1 ]] && grep -qE 'VITE_API_URL +is missing' "$VDEV_LOG"; then dev_ok=true; fi
vbuild_check "vite (d): with VITE_API_URL missing, the dev server exits with code 1 by itself, with the list" \
  "$dev_ok" "exit $VDEV_RC; see $VDEV_LOG"
if [[ $VBUILD_FAILURES -ne 0 ]]; then vbuild_say "$VBUILD_FAILURES vite build check(s) FAILED"; exit 1; fi
vbuild_say "vite build checks passed"

echo
echo "verify-bundlers: all checks passed, next dev, next build with skip, next start at startup and vite build with the config check included (next $NEXT_V, react $REACT_V, vite $VITE_V, typescript $TS_V, playwright $PLAYWRIGHT_VERSION)"
