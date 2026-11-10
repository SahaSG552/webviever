// Мутационная проверка T9 (подпроект B): M1–M4.
//
//   node tools/_mutT9.mjs <M1|M2|M3|M4> apply    — внести мутацию (бэкап в tools/_mutT9_backup)
//   node tools/_mutT9.mjs <M1|M2|M3|M4> restore   — откатить по бэкапу, сверить SHA-256
//   node tools/_mutT9.mjs <M1|M2|M3|M4> status    — только хэши
//
// Мутации:
//   M1 — не зеркалить сечение на верхней грани     (section-editor.js) → ждём провала e2e
//   M2 — потерять позицию по X при применении        (opassign.js)      → ждём провала e2e
//   M3 — разрешить «Применить» для чужой стороны     (ui.js)            → ждём провала e2e
//   M4 — не обновлять w/d из габарита               (opassign.js)      → ждём провала юнитов
import { readFileSync, writeFileSync, existsSync, copyFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';

const ROOT = 'E:/Работа/YandexDisk/Bazis8/Скрипты/Кабанизм/AGENTS/webviewer';
const BACK = ROOT + '/tools/_mutT9_backup';

const MUT = {
  M1: {
    file: 'src/sketch/section-editor.js',
    old: `export function mirrorForFace(prof, front, thk) {
  if (!elemsOf(prof).length) return null;
  return front ? mirrorProfileY(prof, thk) : prof;
}`,
    neu: `export function mirrorForFace(prof, front, thk) {
  if (!elemsOf(prof).length) return null;
  return prof;   // МУТАЦИЯ M1: зеркало сечения на верхней грани отключено
}`
  },
  M2: {
    file: 'src/sketch/opassign.js',
    old: `  if (opts && opts.keep) {
    const bb = sectionBounds(src);
    if (!bb) return null;
    return { prof: src, anchor: { x: bb.x0, y: bb.y0 }, bb };
  }`,
    neu: `  // МУТАЦИЯ M2: ветка keep убрана — сечение всегда привязывается к началу,
  // позиция по X (смещение от траектории) теряется.`
  },
  M3: {
    file: 'src/sketch/ui.js',
    old: `    if (!sideState(cutSide(cut, t), face).own) {
      fail('Операция на другой стороне — переключите сторону, чтобы править');
      return false;
    }`,
    neu: `    if (false) {   // МУТАЦИЯ M3: гейт стороны отключён
      fail('Операция на другой стороне — переключите сторону, чтобы править');
      return false;
    }`
  },
  M4: {
    file: 'src/sketch/opassign.js',
    old: `  rec.prof = sec.prof;
  rec.w = r3(sec.bb.w);
  rec.d = r3(sec.bb.h);`,
    neu: `  rec.prof = sec.prof;
  // МУТАЦИЯ M4: ширина/глубина не обновляются из габарита сечения`
  }
};

const id = process.argv[2];
const mode = process.argv[3] || 'status';
const m = MUT[id];
if (!m) {
  console.error('Неизвестная мутация: ' + id + ' (доступны M1–M4)');
  process.exit(1);
}
const path = ROOT + '/' + m.file;
const bak = BACK + '/' + m.file.replace(/[\\/]/g, '__');
const sha = s => createHash('sha256').update(s).digest('hex');

if (mode === 'apply') {
  const raw = readFileSync(path, 'utf8');
  const crlf = /\r\n/.test(raw);
  const text = raw.replace(/\r\n/g, '\n');
  if (text.includes(m.neu)) { console.log('уже применена: ' + id); process.exit(0); }
  const i = text.indexOf(m.old);
  if (i < 0) { console.error('фрагмент не найден в ' + m.file); process.exit(1); }
  mkdirSync(BACK, { recursive: true });
  if (!existsSync(bak)) copyFileSync(path, bak);
  const out = text.slice(0, i) + m.neu + text.slice(i + m.old.length);
  writeFileSync(path, crlf ? out.replace(/\n/g, '\r\n') : out, 'utf8');
  console.log(`${id} применена: ${m.file}  sha(before)=${sha(raw)}  sha(after)=${sha(readFileSync(path, 'utf8'))}`);
  process.exit(0);
}

if (mode === 'restore') {
  if (!existsSync(bak)) { console.error('нет бэкапа: ' + bak); process.exit(1); }
  const before = sha(readFileSync(path, 'utf8'));
  copyFileSync(bak, path);
  const after = sha(readFileSync(path, 'utf8'));
  console.log(`${id} откат: ${m.file}  sha(мутация)=${before}  sha(чист)=${after}  ${before === after ? 'НЕ СОВПАДАЕТ (ожидаемо)' : ''}`);
  console.log('sha чистого файла=' + after);
  process.exit(0);
}

/* status */
const raw = readFileSync(path, 'utf8');
console.log(`${id} ${m.file} sha=${sha(raw)} backup=${existsSync(bak) ? sha(readFileSync(bak, 'utf8')) : '—'}`);
