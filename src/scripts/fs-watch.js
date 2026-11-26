// fs-watch.js — отслеживание подключённых папок через FileSystemObserver.
//
// Зачем: перечитывание папок шло только по кнопке «⟳» или перед запуском
// скрипта — добавили на диск файл, а вьювер об этом не знал (замер аудита:
// ради одного файла пересканировались все подключённые папки). FileSystemObserver
// (Chromium 129+) присылает события появления/изменения файлов от ОС: по ним
// папка перечитывается сама, фоново и только ТА, что изменилась.
//
// Где нет FileSystemObserver (Firefox/Safari) — watch() возвращает false и
// поведение прежнее (перечитывание перед запуском, кнопка «⟳»).

/** Сигнализировать, что папка `key` изменилась — один раз за окно тишины. */
export function debounceChange(timers, key, debounceMs, fire, schedule, cancel) {
  if (timers.has(key)) { cancel(timers.get(key)); timers.delete(key); }
  timers.set(key, schedule(() => { timers.delete(key); fire(key); }, debounceMs));
}

/**
 * @param {object} opts
 *   Observer  — конструктор FileSystemObserver (подставляется в тестах);
 *   debounceMs — окно тишины батча событий;
 *   onChange(key) — «папка изменилась, надо перечитать»;
 *   schedule/cancel — таймеры (подставляются в тестах).
 */
export function createFsWatch({ Observer = (typeof FileSystemObserver !== 'undefined' ? FileSystemObserver : null), debounceMs = 1200, onChange, schedule = setTimeout, cancel = clearTimeout } = {}) {
  const watched = new Map(); // key → observer
  const timers = new Map();  // key → timer окна тишины

  function fireLater(key) {
    debounceChange(timers, key, debounceMs, (k) => {
      try { onChange(k); } catch (e) { /* панель не роняет наблюдателя */ }
    }, schedule, cancel);
  }

  /** Начать наблюдение за handle; false — API нет или handle не наблюдаем. */
  function watch(key, handle) {
    if (!Observer || !handle) return false;
    unwatch(key);
    try {
      // normalize: наблюдаем за корнем папки — события приходят и из подпапок
      const obs = new Observer(() => fireLater(key));
      // recursive: события внутри вложенных папок тоже приходят
      obs.observe(handle, { recursive: true });
      watched.set(key, obs);
      return true;
    } catch (e) { return false; }
  }

  function unwatch(key) {
    const obs = watched.get(key);
    if (!obs) return;
    watched.delete(key);
    try { obs.disconnect && obs.disconnect(); } catch (e) { /* уже отсоединён */ }
    if (timers.has(key)) { cancel(timers.get(key)); timers.delete(key); }
  }

  function stopAll() {
    for (const key of [...watched.keys()]) unwatch(key);
  }

  return {
    watch,
    unwatch,
    stopAll,
    watching: (key) => watched.has(key),
    count: () => watched.size,
  };
}
