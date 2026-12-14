#!/usr/bin/env bash
# Checks that the published package's .d.ts files compile on TypeScript 5: on 5.0, the oldest version we support, and on
# the newest 5.9 (`pnpm test:types` checks the repo's own TypeScript). Each version compiles test-types/parse-env.ts and
# test-types/public.ts both with moduleResolution nodenext (reads `exports`) and with the old `node` resolution (reads
# `typesVersions`, which is what makes `@kldzj/env/public` resolve there). Needs a built package: run `pnpm build` first.
#
# test-types/schemas.ts is left out on purpose: zod 4 and arktype need a newer TypeScript than 5.0.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# The newest TypeScript 5.9, the last 5.x line (TypeScript 5.0, the other version checked, has no newer release).
ts59="${TS59_VERSION:-5.9.3}"
# The newest @types/node on the 22 line that passes its own checks on TypeScript 5.0 (22.20.0 and later do not). We
# deliberately do not set skipLibCheck, because that would also skip our own .d.ts files, which are what this script is here to check.
types_node="${TYPES_NODE_VERSION:-22.19.21}"
# The zod that test-types/public.ts imports: the version in pnpm-lock.yaml, so a new zod release cannot change the result.
zod="${ZOD_VERSION:-4.6.7}"

scratch="${RUNNER_TEMP:-$HOME/.cache/claude-scratch}"
mkdir -p "$scratch"
work="$(mktemp -d "$scratch/env-ts5.XXXXXX")"
trap 'rm -rf "$work"' EXIT

tarball="$(cd "$root" && npm pack --ignore-scripts --silent --pack-destination "$work")"

installed() { node -p "require('./node_modules/$1/package.json').version"; }
compile() {
  local label="$1"
  shift
  echo "-- $label"
  npx --no-install tsc --noEmit --strict --target es2022 --types node "$@" "${files[@]}"
}

checked=()
for typescript in "5.0" "$ts59"; do
  mkdir "$work/ts-$typescript"
  cd "$work/ts-$typescript"
  npm init -y > /dev/null
  npm install --ignore-scripts --no-audit --no-fund --no-package-lock --loglevel=error \
    "$work/$tarball" "typescript@$typescript" "@types/node@$types_node" "zod@$zod"
  version="$(installed typescript)"
  echo "TypeScript $version, @types/node $(installed @types/node), zod $(installed zod)"

  mkdir src
  cp "$root/test-types/parse-env.ts" "$root/test-types/public.ts" src/
  files=(src/parse-env.ts src/public.ts)
  # zod 4's own .d.ts uses NoInfer, which TypeScript added in 5.4. Declaring it for older versions keeps zod's files from
  # failing the check without skipping the check of ours (skipLibCheck would skip both).
  if node -e "const [major, minor] = process.argv[1].split('.').map(Number); process.exit(major === 5 && minor < 4 ? 0 : 1)" "$version"; then
    echo 'declare type NoInfer<T> = [T][T extends any ? 0 : never];' > src/no-infer.d.ts
    files=(src/no-infer.d.ts "${files[@]}")
  fi

  compile "moduleResolution nodenext" --module nodenext --moduleResolution nodenext
  compile "moduleResolution node (typesVersions)" --module commonjs --moduleResolution node --esModuleInterop
  checked+=("$version")
done
echo "ok: the package compiles on TypeScript ${checked[*]}"
