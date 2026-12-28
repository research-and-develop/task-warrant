/** Writes docs/README.md: `npm run docs:index`. The guard docs-index fails while it is out of date. */
import { globSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { renderDocsIndex } from './lib/docs-index.ts';
import { ROOT } from './lib/paths.ts';

const INDEX = 'docs/README.md';

const documents = globSync(['docs/**/*.md', 'contracts/**/*.md'], { cwd: ROOT })
  .map((file) => file.split(path.sep).join('/'))
  .filter((file) => file !== INDEX)
  .map((file) => ({ path: file, text: readFileSync(path.join(ROOT, file), 'utf8') }));

writeFileSync(path.join(ROOT, INDEX), renderDocsIndex(documents));
console.log(`${INDEX}: ${documents.length} documents`);
