// tools/b3d-dict.mjs — словарь имён payload'а (и поиск в нём по подстроке).
//
// Словарь — ASCII-имена полей, по которым Базис сериализует записи. Если в
// файле есть реестр классов, его имена должны быть здесь.
//
// Запуск: node tools/b3d-dict.mjs <file.b3d> [подстрока] [макс.строк]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parsePool } = await import(mod('records.js'));

const file = process.argv[2];
const filter = process.argv[3] || '';
const LIMIT = Number(process.argv[4] || 200);

const buf = fs.readFileSync(file);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const pool = parsePool(payload);

console.log(`${path.basename(file)}: имён в словаре ${pool.names.length}`);
if (!filter) {
  console.log(pool.names.slice(0, LIMIT).join('\n'));
} else {
  const re = new RegExp(filter, 'i');
  const hits = pool.names.filter((n) => re.test(n));
  console.log(`совпадений «${filter}»: ${hits.length}`);
  console.log(hits.slice(0, LIMIT).join('\n'));
}
