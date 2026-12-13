import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from './render.mjs';
const path = fileURLToPath(new URL('../har-replay-check.html', import.meta.url));
writeFileSync(path, build());
console.log('Built ' + path);
