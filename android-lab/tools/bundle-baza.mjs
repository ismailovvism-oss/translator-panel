#!/usr/bin/env node
// Формат замечаний «Базы» → один файл для WebView приложения.
//
// Источник правды — проект «Базы» (~/projects/work/notoducal), файлы src/lib/kb/remarks.ts
// (замечания в тексте: {>>…<<}, [к словам: …], %%замечания), blocks.ts (абзацы и пункты списка,
// у которых в «Базе» стоит ✎) и footnotes.ts (сноски). Здесь они только собираются в один
// классический скрипт `BazaRemarks`: второй копии разбора в этом проекте нет и быть не должно.
//
//   node tools/bundle-baza.mjs <папка notoducal> <куда положить baza-remarks.js>
//
// Зовёт Gradle (задача bundleBazaRemarks в app/build.gradle) и tests/android-article.cjs.
// Сборщик (rolldown) берётся из node_modules самой «Базы» — своих зависимостей у «Вычитки» нет.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const SOURCES = ['remarks.ts', 'blocks.ts', 'footnotes.ts'];
const fail = (text) => {
  console.error('bundle-baza: ' + text);
  process.exit(2);
};

const [bazaArg, outArg] = process.argv.slice(2);
if (!bazaArg || !outArg) fail('нужны два пути: папка проекта «Базы» и файл результата');
const baza = resolve(bazaArg);
const out = resolve(outArg);
const kb = join(baza, 'src/lib/kb');
for (const name of SOURCES) {
  if (!existsSync(join(kb, name))) fail(`нет ${join(kb, name)} — формат замечаний берётся из проекта «Базы», без него приложение не собрать`);
}

let rolldown;
try {
  const require = createRequire(join(baza, 'package.json'));
  rolldown = (await import(pathToFileURL(require.resolve('rolldown')).href)).rolldown;
} catch (e) {
  fail(`в проекте «Базы» не установлен сборщик (rolldown): выполните там «npm install». ${e.message}`);
}

const work = mkdtempSync(join(tmpdir(), 'baza-remarks-'));
try {
  const entry = join(work, 'entry.ts');
  const from = (name) => JSON.stringify(join(kb, name));
  writeFileSync(
    entry,
    [
      `export * from ${from('remarks.ts')};`,
      `export { blocksOf, bare } from ${from('blocks.ts')};`,
      `export { parseFootnotes, addFootnote, editFootnote } from ${from('footnotes.ts')};`,
      '',
    ].join('\n'),
  );
  const bundle = await rolldown({ input: entry, logLevel: 'warn' });
  const { output } = await bundle.generate({ format: 'iife', name: 'BazaRemarks', minify: false });
  await bundle.close();
  const digest = createHash('sha256');
  for (const name of SOURCES) digest.update(readFileSync(join(kb, name)));
  const head =
    '// Производный файл: собран из проекта «Базы» (src/lib/kb/remarks.ts, blocks.ts, footnotes.ts)\n' +
    '// скриптом android-lab/tools/bundle-baza.mjs. Руками не править — править в «Базе» и пересобрать.\n' +
    `// Отпечаток исходников: ${digest.digest('hex').slice(0, 16)}\n`;
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, head + output[0].code);
} finally {
  rmSync(work, { recursive: true, force: true });
}
