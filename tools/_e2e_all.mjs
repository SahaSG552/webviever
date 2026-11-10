/**
 * Прогон всех 2D-e2e наборов (регрессия). Сводка по каждому файлу.
 */
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = 'E:/Работа/YandexDisk/Bazis8/Скрипты/Кабанизм/AGENTS/webviewer';
const files = readdirSync(join(root, 'tools'))
  .filter(f => /^sketch\..*\.e2e\.mjs$/.test(f))
  .sort();

let okAll = 0, failAll = 0;
const bad = [];
for (const f of files) {
  const r = spawnSync(process.execPath, [join(root, 'tools', f)], {
    encoding: 'utf8',
    env: { ...process.env, SKETCH_URL: process.env.SKETCH_URL || 'http://localhost:5181/?sample=MEBCOM1245.model.xml&sketch=577&face=top' }
  });
  const out = ((r.stdout || '') + (r.stderr || '')).replace(/\x1b\[[0-9;]*m/g, '');
  // сводка разная: «ИТОГ: N ok, M FAIL» / «N pass, M fail» / «итог: N ok / M FAIL»
  let m = out.match(/(\d+)\s+ok\s*[,/]\s*(\d+)\s+FAIL/i);
  if (!m) m = out.match(/(\d+)\s+pass\s*[,\/]\s*(\d+)\s+fail/i);
  if (!m) m = out.match(/(\d+)\s+pass,\s*(\d+)\s+fail/i);
  const ok = m ? +m[1] : -1;
  const fail = m ? +m[2] : -1;
  if (ok < 0) { bad.push(`${f}: нет строки ИТОГ`); console.log(`?? ${f}`); continue; }
  okAll += ok; failAll += fail;
  console.log(`${fail ? 'FAIL' : ' ok '} ${f}: ${ok} ok, ${fail} FAIL`);
  if (fail) {
    bad.push(f);
    for (const line of out.split('\n')) if (/^FAIL|не ok|✖/.test(line.trim())) console.log('    ' + line.trim().slice(0, 160));
  }
}
console.log(`\nИТОГО: ${okAll} ok, ${failAll} FAIL`);
if (bad.length) { console.log('проблемные наборы:', bad.join(', ')); process.exit(1); }
