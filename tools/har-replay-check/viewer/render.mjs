// Build a standalone file for local use. The CLI and viewer share one matcher.
import { readFileSync } from 'node:fs';
const read = name => readFileSync(new URL(name, import.meta.url), 'utf8');
export function build() {
  const core = read('../audit.mjs').replace(/^export /gm, '');
  const demo = ['cart','cart-phased'].map(name => JSON.parse(read('../examples/' + name + '.har')));
  const ui = read('ui.js');
  const code = ["'use strict';",core,'const demos = ' + JSON.stringify(demo) + ';',ui].join('\n');
  if (/<\/script/i.test(code)) throw new Error('Unexpected script terminator');
  return read('template.html').replace('/* INLINE */', () =>
    '/*\n' + read('../LICENSE') + '*/\n' + code);
}
