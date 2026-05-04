import { readFile, writeFile } from 'node:fs/promises';

const htmlPath = new URL('../dist/index.html', import.meta.url);
const scriptPattern = /<script type="module"\s+crossorigin\s+src="([^"]+)"><\/script>/;
const stylesheetPattern = /<link rel="stylesheet"\s+crossorigin\s+href="([^"]+)">/;

let html = await readFile(htmlPath, 'utf8');

html = html.replace(scriptPattern, '<script defer src="$1"></script>');
html = html.replace(stylesheetPattern, '<link rel="stylesheet" href="$1">');

await writeFile(htmlPath, html);
