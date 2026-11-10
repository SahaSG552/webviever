// camera.js — проекции камеры для скриптов: `SetCamera(p3dFront)` и `p3d*`.
//
// Замер по боевым скриптам (папка `Bazis8\Скрипты`, 261 файл):
//   * `SetCamera` зовут 26 раз, аргумент — одна из констант `p3dFront`,
//     `p3dLeft`, `p3dRight`, `p3dTop` («Двери купе.js»:1,12 — сперва вид
//     спереди, потом слева);
//   * сами `p3d*` — СВОБОДНЫЕ глобалы Базиса: в `bazis-api.d.ts` их нет, в
//     namespace'ах тоже;
//   * смысл — перевести камеру вьювера в проекцию, в которой скрипт просит
//     указать ребро (`GetEdge`): ребро выбирается в том виде, который задан.
//
// Камера живёт во вьювере, а движок скриптов — отдельный слой ⇒ вид меняет
// ПРОВАЙДЕР, который подключает `main.js` (`setView` из ./views.js). Без
// провайдера (node-тесты, боевой прогон) `SetCamera` не падает, а пишет вид в
// журнал — скрипт продолжается.

/** Константы проекций: имя глобала → вид камеры (`VIEWS` в ../views.js). */
const PROJECTIONS = {
  p3dFront: 'front',
  p3dLeft: 'left',
  p3dRight: 'right',
  p3dTop: 'top',
};

/** Виды, которые понимает `SetCamera`. */
const VIEW_NAMES = Object.values(PROJECTIONS);

/**
 * API камеры для скриптов.
 * @param {{host?:object, setView?:Function}} opts
 */
export function createCameraApi(opts = {}) {
  const host = opts.host || { log() {}, warn() {} };
  let provider = typeof opts.setView === 'function' ? opts.setView : null;

  /**
   * `SetCamera(p3dFront)` — перевести камеру в проекцию.
   * @returns {undefined} — как в Базисе (void)
   */
  function SetCamera(view) {
    const name = typeof view === 'string' && VIEW_NAMES.includes(view) ? view : null;
    if (!name) {
      host.warn(`SetCamera: неизвестный вид «${view}»`);
      return undefined;
    }
    if (!provider) {
      host.log(`SetCamera: ${name} — камера вьювера недоступна`);
      return undefined;
    }
    provider(name);
    return undefined;
  }

  return {
    /** Значения глобалов `p3dFront`/`p3dLeft`/`p3dRight`/`p3dTop`. */
    constants: Object.freeze({ ...PROJECTIONS }),

    SetCamera,

    /** Подключить вьювер: `(name) => void`, name — 'front'/'left'/'right'/'top'. */
    setProvider(fn) { provider = typeof fn === 'function' ? fn : null; },

    /** Текущий провайдер (null — камеры нет). */
    provider: () => provider,
  };
}
