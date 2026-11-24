// src/b3d/journal.js — запись журнала истории для Front/CuttingInfo.
// Вынесено из model-writer.js, чтобы template-save.js мог импортировать
// journalRecord без циклической зависимости model-writer → template-save.

function str(v) { return v === undefined || v === null ? '' : String(v); }

export function journalRecord(entry) {
  const undoCount = Math.max(0, Number(entry && entry.undoCount) || 0);
  const rw = undoCount ? 10 : Math.max(0, Math.min(255, Number(entry && entry.rw) || 8));
  const at = Number(entry && entry.at) || Date.now();
  const stamp = undoCount ? 0n : BigInt(Math.max(0, Math.floor(at))) * 1000000n;
  const kids = [{ name: 'Rw', type: 3, v: rw }];
  if (entry && entry.prop) kids.push({ name: 'Prop', type: 2 });
  kids.push({ name: 'name', type: 6, v: str(entry && entry.name) });
  if (!undoCount) {
    kids.push({ name: 'Radius', type: 6, v: str((entry && entry.user) || 'webviewer') });
    kids.push({ name: 'Axis', type: 6, v: str((entry && entry.author) || 'webviewer') });
  }
  kids.push({ name: 'F2649732', type: 9, v: stamp });
  if (undoCount) kids.push({ name: 'Owner', type: 3, v: undoCount & 0xff });
  if (entry && Array.isArray(entry.payload)) kids.push(...entry.payload);
  // В файле запись журнала анонимная: индекс имени 0xFFFFFFFF.
  return { name: null, nameIndex: 0xffffffff, type: 0, kids };
}
