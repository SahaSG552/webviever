// brep-watchdog.js — сторож вызовов BREP-воркера.
//
// Воркер бывает «завис» (бесконечный boolean, крэш wasm): таймаут отдельного
// вызова ничего не чинит — воркер не отвечает и все следующие вызовы будут
// ждать вечно. Watchdog отслеживает невыполненные вызовы и при истечении
// таймаута отдаёт наружу СРАЗУ ВЕСЬ набор зависших (истёкший + остальные),
// чтобы клиент мог убить воркер и пересоздать его.
//
// Чистый модуль без импортов — проверяется node-тестами (brep.js из браузера
// не импортируется: там ?worker-импорт и three.js).

/** createWatchdog({ timeoutMs, onExpire, schedule, cancel }) → { arm, settle, clear, size } */
export function createWatchdog({ timeoutMs, onExpire, schedule = setTimeout, cancel = clearTimeout }) {
  const pending = new Map(); // id → { label, timer }

  function arm(id, label) {
    settle(id); // повторный arm того же id — тихо снимаем прежний отсчёт
    const timer = schedule(() => {
      if (!pending.has(id)) return;
      const rest = [];
      pending.forEach((r, rid) => {
        cancel(r.timer); // упреждаем «повторное возгорание» остальных
        if (rid !== id) rest.push({ id: rid, label: r.label });
      });
      pending.clear();
      onExpire({ id, label, rest });
    }, timeoutMs);
    pending.set(id, { label, timer });
  }

  /** Вызов завершился (успех/ошибка) — снимаем отсчёт. */
  function settle(id) {
    const rec = pending.get(id);
    if (!rec) return false;
    cancel(rec.timer);
    pending.delete(id);
    return true;
  }

  /** Всё сбросить без события (воркер убивают руками). */
  function clear() {
    pending.forEach((r) => cancel(r.timer));
    pending.clear();
  }

  return { arm, settle, clear, get size() { return pending.size; } };
}
