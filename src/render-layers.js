// render-layers.js — слой предпрохода глубины (рентген/скрытые рёбра).
// Меши-«тела» (панели, фурнитура, тела) включают этот слой; препроход
// рендерит сцену с camera.layers только по нему — без обхода сцены и
// переключения visible у линий/оверлеев на каждый кадр.
export const PREPASS_LAYER = 2;

/** Пометить меш как пишущий глубину в препроходе. */
export function markPrepassMesh(o) {
  if (o && o.isMesh && o.layers && typeof o.layers.enable === 'function') o.layers.enable(PREPASS_LAYER);
  return o;
}
