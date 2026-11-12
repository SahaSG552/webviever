// api/requests.js — интерактивные запросы пользователя (`GetObject`, `GetVector`,
// `GetEdge`) и свободный глобал `GetObject`.
//
// Замер по боевым скриптам (папка `Bazis8\Скрипты`): `GetObject` — 6 скриптов.
//   * «Переименовать материал панели.js»:1 — `GetObject('Укажите материал панели')`;
//   * «Угловые полки со скосом.js»:2 — `panel = GetObject('Укажите панель')`;
//   * «Выделение объекта с блоком родителем.js»:4 — `obj = GetObject('Укажите объект')`;
//   * «Скрипты от БазисЦентра\Примеры\Работа с информацией о фурнитуре.js»:10 —
//     `interaction.getRequest.GetObject('Укажите панель 1', objectTypeChecker.ObjectTypeValue.panel)`.
//
// В Базисе запрос ПРИОСТАНАВЛИВАЕТ скрипт, пока пользователь не выберет объект
// в окне модели (bazis-api.d.ts:11471-11475). Движок СИНХРОННЫЙ и в браузере
// — остановить скрипт и дождаться клика нельзя (скрипт ждёт обычного
// значения, а не Promise — см. шапку runtime.js).
//
// Поэтому запрос отдаёт ВЫДЕЛЕНИЕ вьювера: пользователь выделяет объект в
// дереве/на холсте ДО запуска скрипта, и запрос возвращает его. Это честный
// аналог «указать объект» для синхронного движка; если ничего не выделено —
// возвращается `null` (боевые скрипты это проверяют: `if (obj != undefined)`).
//
// `GetVector` в модели выбирать нечего (точек как объектов модели нет) ⇒
// возвращает `null` и пишет в журнал, что запрос не поддержан.
//
// `GetEdge` — другое дело: рёбра У ЕСТЬ (это рёбра контуров панелей), и в
// Базисе скрипт просит выбрать ребро кликом по 3D («Двери купе.js»:8-13).
// Движок синхронный, поэтому выбор сделан так: скрипт ОСТАНАВЛИВАЕТСЯ на
// `GetEdge`, вьювер ждёт клика и зовёт `rt.resumePick(edge)`, после чего
// скрипт перезапускается с записанным ответом (см. сессию выбора в runtime.js
// и форму `T3DEdge` в ./edges.js).

/**
 * @param {object} o
 * @param {object} o.model  API модели (Ф1) — выделение и типы объектов
 * @param {object} o.host   журнал движка (`log`/`warn`)
 * @param {Function} [o.pick] выбор ребра: `(hint, axis) => T3DEdge`; если
 *   выбор недоступен — движок сам отдаёт пустое ребро
 * @returns {{getRequest:object, GetObject:Function, GetVector:Function, GetEdge:Function}}
 */
export function createRequestApi({ model, host, pick } = {}) {
  const log = (text) => { if (host && host.log) host.log(text); };

  /** Типы из аргумента скрипта (массив/Set/одно значение) → множество строк. */
  function typeFilter(types) {
    if (types === undefined || types === null) return null;
    const list = types instanceof Set ? [...types]
      : (Array.isArray(types) ? types : [types]);
    const set = new Set(list.map((t) => String(t)));
    return set.size ? set : null;
  }

  /**
   * Выделенный объект (или null), если его тип подходит.
   * @param {string} hint подсказка пользователю
   * @param {Set<string>|string[]|string} [types] допустимые типы
   */
  function GetObject(hint, types) {
    const nodes = model.selectionItems ? model.selectionItems() : [];
    if (!nodes.length) {
      log(`GetObject(${hint || ''}) — ничего не выделено, возвращаю null`);
      return null;
    }
    const allowed = typeFilter(types);
    for (const n of nodes) {
      const obj = model.objectOf(n);
      if (!obj) continue;
      if (allowed) {
        const t = model.typeOfObject(obj);
        if (!t || !allowed.has(String(t))) continue;
      }
      return obj;
    }
    log(`GetObject(${hint || ''}) — выделенный объект не подходит по типу, возвращаю null`);
    return null;
  }

  /** Точка — в модели выбирать нечего. */
  function GetVector(hint) {
    log(`GetVector(${hint || ''}) — выбор точки недоступен (движок синхронный), возвращаю null`);
    return null;
  }

  /**
   * Ребро — выбор кликом по 3D (см. ./edges.js). `pick` живёт в runtime.js:
   * он спрашивает провайдера выбора и либо отдаёт `T3DEdge`, либо останавливает
   * скрипт (пауза — пользователь кликает по ребру).
   */
  function GetEdge(hint, axis) {
    if (typeof pick === 'function') return pick(hint, axis);
    log(`GetEdge(${hint || ''}) — выбор ребра недоступен, возвращаю null`);
    return null;
  }

  /**
   * `GetPanel(hint)` — СВОБОДНЫЙ глобал Базиса: выбрать панель.
   * Замер: «ДОВОДЧИК.js»:13, «ПЕТЛЯ.js» (`DVR = GetPanel("Деталь панели")`).
   * Как и `GetObject`, отдаёт ВЫДЕЛЕНИЕ вьювера; ничего не выделено ⇒ `null`
   * (скрипт это проверяет).
   */
  function GetPanel(hint) {
    const nodes = model.selectionItems ? model.selectionItems() : [];
    for (const n of nodes) {
      if (n.type !== 'panel') continue;
      const obj = model.objectOf(n);
      if (obj) return obj;
    }
    log(`GetPanel(${hint || ''}) — панель не выделена, возвращаю null`);
    return null;
  }

  /**
   * `GetPoint(hint)` — СВОБОДНЫЙ глобал Базиса: запрос точки у пользователя
   * («Панель по 3 точкам в цикле.js»:2 — `p1 = GetPoint("Укажите точку 1")`).
   * В Базисе скрипт при этом ПРИОСТАНАВЛИВАЕТСЯ; движок синхронный и точек
   * выбирать негде ⇒ `null` + запись в журнал.
   */
  function GetPoint(hint) {
    log(`GetPoint(${hint || ''}) — выбор точки недоступен (движок синхронный), возвращаю null`);
    return null;
  }

  const getRequest = { GetObject, GetVector, GetEdge };

  return { getRequest, GetObject, GetVector, GetEdge, GetPanel, GetPoint };
}
