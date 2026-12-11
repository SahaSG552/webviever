// grbl.js -- постпроцессор GRBL (фаза N4). Диалект по духу wm-cam
// (backend/app/domain/post/engine.py GRBL: G21/G90/G17/G94, M3+M30, ;/()).
// Числа детерминированы: координаты и I/J -- 3 знака после точки, подачи и
// обороты -- целые. Комментарии -- ASCII (GRBL не ест UTF-8 в программе).

const f3 = (v) => {
  const n = Number(v) || 0;
  return (Object.is(n, -0) ? 0 : n).toFixed(3);
};
const f0 = (v) => String(Math.round(Number(v) || 0));
const ascii = (s) => String(s == null ? '' : s).replace(/[^\x20-\x7e]+/g, '?').replace(/[()]/g, ' ');

/**
 * Траектории -> текст GRBL-программы.
 * @param {Array|object} toolpaths результат toolpathsForOperations (или один)
 * @param {object} [opts] {title, safeZ}
 * @returns {string}
 */
export function emitGrbl(toolpaths, opts = {}) {
  const list = (Array.isArray(toolpaths) ? toolpaths : toolpaths ? [toolpaths] : []).filter((tp) => tp && tp.moves && tp.moves.length);
  const safeZ = Number(opts.safeZ) || (list[0] && Number(list[0].safeZ)) || 5;
  const lines = [];
  if (opts.title) lines.push(`(${ascii(opts.title)})`);
  lines.push('(WebViewer CAM N4 - panel-local frame, units mm)');
  lines.push('G21', 'G90', 'G17', 'G94');

  let lastFeed = null;
  let lastRpm = null;
  let px = 0, py = 0;
  let spindleOn = false;

  for (const tp of list) {
    lines.push(`(operation ${ascii(tp.id || tp.type)} type=${ascii(tp.type)} side=${ascii(tp.side)} depth=${f3(tp.depth)})`);
    if (tp.strategy) lines.push(`(strategy ${ascii(tp.strategy)}${tp.toolKind ? ` tool=${ascii(tp.toolKind)}` : ''})`);
    if (tp.side === 'bottom') {
      lines.push('(side bottom: flip part and rezero Z at working face before this operation)');
    }
    if (tp.report && tp.report.offsetMode === 'flat-fallback') {
      lines.push('(WARNING flat-fallback offset: arcs flattened to polyline)');
    }
    for (const note of (tp.report && tp.report.notes) || []) lines.push(`(note ${ascii(note)})`);
    const rpm = Math.round(Number(tp.rpm) || 0);
    if (rpm && rpm !== lastRpm) {
      lines.push(`M3 S${f0(rpm)}`, 'G4 P2');
      lastRpm = rpm;
      spindleOn = true;
      lastFeed = null;
    }
    for (const m of tp.moves) {
      const feed = m.mode === 'FEED' && m.feed ? Math.round(Number(m.feed)) : null;
      const feedTxt = feed && feed !== lastFeed ? ` F${feed}` : '';
      if (m.arc) {
        lines.push(`${m.ccw ? 'G3' : 'G2'} X${f3(m.x)} Y${f3(m.y)} Z${f3(m.z)} I${f3(m.cx - px)} J${f3(m.cy - py)}${feedTxt}`);
      } else {
        lines.push(`${m.mode === 'RAPID' ? 'G0' : 'G1'} X${f3(m.x)} Y${f3(m.y)} Z${f3(m.z)}${feedTxt}`);
      }
      if (feed) lastFeed = feed;
      px = Number(m.x) || 0;
      py = Number(m.y) || 0;
    }
  }

  if (spindleOn) lines.push('M5');
  lines.push(`G0 Z${f3(safeZ)}`, 'M30');
  return lines.join('\n') + '\n';
}
