// Checks that common mistakes in a definition get a TypeScript error that names the real problem: the Standard Schema
// that a `schema` must be (`~standard`, `StandardSchemaV1`), the signature a `parser` must have
// (`(value: string, …)`), or, for something that is no definition at all (a parsePublicEnv line pasted into
// parseEnv), `VarDefinition`; never "is not assignable to type 'undefined'" or "… type 'never'". Mistakes in a check
// (`options.checks`) get one that names what a check returns (`EnvIssue`) or the variable it reads that the
// definition does not have. Run by `yarn test:types`, after `yarn build` (the fixtures import the built package), with
// the project's own TypeScript.
//
// Each fixture in test-types/messages/ holds one mistake. The `// expect: <text>` comments right above a line say that
// exactly one error is reported on that line and that its message, with the lines that explain it, contains each
// <text>. A fixture has no other errors. A mistake whose message can only name the types involved (a parser's default
// of another type than the parser returns: "Type 'string' is not assignable to type 'Date'") says so with a
// `// names the problem: <text>` comment, which counts as naming the problem for that fixture only. The texts are what this TypeScript prints; a new TypeScript may word them
// differently, and then they are updated here (as long as they still name the problem).
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const project = join('test-types', 'messages');
// What a message must name: the schema's interface, the parser's signature, or the definition union; an enum's values,
// at least one; for a check, the issue it returns, or the key it reads; a key that is not an option where it is; for
// a public variable without options.env, the value it needs.
const NAMES_THE_PROBLEM = [
  '~standard',
  'StandardSchemaV1',
  '(value: string',
  "type 'VarDefinition'",
  'readonly [string, ...string[]]',
  'EnvIssue',
  'does not exist on type',
  'is not an option',
  'pass its value',
];
// What it must not say: a `never` key of another kind of definition was compared instead, or the keys of something
// that is no definition (an array's `0`, `1`) were checked one by one as unknown keys.
const WRONG_KIND = ["not assignable to type 'undefined'", "not assignable to type 'never'"];

// the project's own TypeScript, run with the same Node.js as this script (works on Windows too)
const tsc = join(dirname(createRequire(import.meta.url).resolve('typescript/package.json')), 'bin', 'tsc');
const run = spawnSync(process.execPath, [tsc, '-p', project, '--pretty', 'false'], { cwd: root, encoding: 'utf8' });
if (run.error) throw run.error;
const output = `${run.stdout}${run.stderr}`;
const version = spawnSync(process.execPath, [tsc, '--version'], { cwd: root, encoding: 'utf8' })
  .stdout.trim()
  .replace(/^Version /, '');

/** tsc's output as diagnostics: `file(line,col): error TSxxxx: message`, then indented lines that explain it. */
function parseDiagnostics(text) {
  const diagnostics = [];
  for (const line of text.split(/\r?\n/)) {
    const start = /^(.+?)\((\d+),(\d+)\): error (TS\d+): (.*)$/.exec(line);
    if (start) {
      const [, file, row, , code] = start;
      diagnostics.push({ file: file.replaceAll('\\', '/'), line: Number(row), code, text: line });
    } else if (/^\s/.test(line) && diagnostics.length > 0) {
      diagnostics.at(-1).text += `\n${line}`;
    } else if (line.trim() !== '') {
      // an error without a location (a broken tsconfig, a missing file) or anything else tsc did not expect to say
      diagnostics.push({ file: undefined, line: 0, code: '', text: line });
    }
  }
  return diagnostics;
}

/** The `// expect:` texts of a fixture, by the line (1-based) they apply to. */
function expectations(source) {
  const lines = source.split(/\r?\n/);
  const byLine = new Map();
  let pending = [];
  lines.forEach((line, index) => {
    const expect = /^\s*\/\/ expect: (.+)$/.exec(line);
    if (expect) {
      pending.push(expect[1]);
    } else if (pending.length > 0) {
      byLine.set(index + 1, pending);
      pending = [];
    }
  });
  if (pending.length > 0) throw new Error('an `// expect:` comment at the end of the file applies to no line');
  return byLine;
}

const diagnostics = parseDiagnostics(output);
const failures = [];
const unplaced = diagnostics.filter((d) => d.file === undefined);
if (unplaced.length > 0) {
  failures.push(`tsc reported errors outside the fixtures:\n${unplaced.map((d) => d.text).join('\n')}`);
}

const fixtures = readdirSync(join(root, project))
  .filter((name) => name.endsWith('.ts') && !name.endsWith('.d.ts'))
  .sort();
if (fixtures.length === 0) failures.push(`no fixtures in ${project}`);

for (const name of fixtures) {
  const path = `${project.replaceAll('\\', '/')}/${name}`;
  const source = readFileSync(join(root, project, name), 'utf8');
  const expected = expectations(source);
  const ownNames = [...source.matchAll(/^\s*\/\/ names the problem: (.+)$/gm)].map((match) => match[1]);
  const found = diagnostics.filter((d) => d.file === path);
  const problems = [];
  if (expected.size === 0) problems.push('it has no `// expect:` comment');
  for (const [line, texts] of expected) {
    const here = found.filter((d) => d.line === line);
    if (here.length !== 1) {
      problems.push(`expected one error on line ${line}, got ${here.length}`);
      continue;
    }
    const [diagnostic] = here;
    for (const text of texts) {
      if (!diagnostic.text.includes(text)) problems.push(`the error on line ${line} does not contain: ${text}`);
    }
    if (![...NAMES_THE_PROBLEM, ...ownNames].some((name) => diagnostic.text.includes(name))) {
      problems.push(
        `the error on line ${line} names neither the schema, the parser's signature, VarDefinition, an enum's values, EnvIssue, a key it reads, an option nor a public variable's value`,
      );
    }
    for (const wrong of WRONG_KIND) {
      if (diagnostic.text.includes(wrong)) problems.push(`the error on line ${line} says: ${wrong}`);
    }
  }
  for (const d of found) {
    if (!expected.has(d.line)) problems.push(`unexpected error on line ${d.line}`);
  }
  if (problems.length > 0) {
    const said = found.map((d) => `    ${d.text.replaceAll('\n', '\n    ')}`).join('\n') || '    (nothing)';
    failures.push(`${path}:\n  ${problems.join('\n  ')}\n  tsc said:\n${said}`);
  } else {
    const message = found[0].text.split('\n')[0].replace(/^.*?: error /, '');
    console.log(`ok    ${name}: ${message.length > 150 ? `${message.slice(0, 149)}…` : message}`);
  }
}

if (failures.length > 0) {
  console.error(`\nType messages (TypeScript ${version}):\n\n${failures.join('\n\n')}`);
  process.exitCode = 1;
} else {
  console.log(`type messages ok: ${fixtures.length} fixtures, TypeScript ${version}`);
}
