import { readFileSync } from 'node:fs';

/** What the browser runs, as the build left it beside this file: by the paths under which it asks for them. */
export const pageScripts = (): ReadonlyMap<string, string> => new Map(['/page.js', '/ask.js', '/passkeys.js'].map((path) => [path, readFileSync(new URL(`browser${path}`, import.meta.url), 'utf8')]));
