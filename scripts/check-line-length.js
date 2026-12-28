import { readdir, readFile } from 'node:fs/promises';
import { extname, join, relative } from 'node:path';

const limit = 80;
const extensions = new Set(['.js', '.mjs', '.vue', '.css', '.html', '.ps1']);
const excluded = new Set([
  '.git',
  '.tools',
  'node_modules',
  'dist',
  'data',
  'public',
  'test-results',
  'playwright-report',
]);

async function* sources(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const filename = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (!excluded.has(entry.name)) yield* sources(filename);
    } else if (extensions.has(extname(entry.name))) {
      yield filename;
    }
  }
}

async function check(filename) {
  const text = await readFile(filename, 'utf8');
  let errors = 0;
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    const length = [...line].length;
    if (length <= limit) continue;
    const location = `${relative(process.cwd(), filename)}:${index + 1}`;
    console.error(`${location}: ${length} characters (maximum ${limit})`);
    errors++;
  }
  return errors;
}

let errors = 0;
const requested = process.argv.slice(2);
if (requested.length) {
  for (const filename of requested) errors += await check(filename);
} else {
  for await (const filename of sources(process.cwd())) {
    errors += await check(filename);
  }
}

if (errors) {
  console.error(`${errors} source line(s) exceed ${limit} characters.`);
  process.exitCode = 1;
} else {
  console.log(`All source lines are at most ${limit} characters.`);
}
