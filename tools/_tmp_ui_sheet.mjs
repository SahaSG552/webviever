import fs from 'node:fs';
import { ICON_DRAWINGS, icon } from '../src/ui/design/icons.js';
const src = fs.readFileSync('src/sketch/ui/palette.js','utf8');
const re = /\{ id: '([^']+)', icon: '([^']+)', title: '([^']+)'/g;
const items=[]; let m;
while ((m = re.exec(src))) items.push({ id:m[1], icon:m[2], title:m[3] });
const extra = ['sun','moon','bookmark','bookmarkOn','refresh','run','folder','file','scriptFile','trash','eye','eyeOff','eyePartial','grid','snap','terminal','check','checkbox','checkboxOn','close','plus','minus','undo','redo','fit','zoomIn','zoomOut','chevronDown'];
const cell = (name,label) => `<div class="c"><div class="i">${icon(name,{size:26})||'<b>?</b>'}</div><div class="l">${label}</div><div class="k">${name}</div></div>`;
const html = `<!doctype html><meta charset="utf-8"><style>
body{margin:0;font:12px Roboto,system-ui;background:#eceff3;color:#1b1f27}
.bv-icon{width:24px;height:24px;display:block;fill:none;stroke:currentColor;stroke-width:1.35;stroke-linecap:round;stroke-linejoin:round}
.bv-icon *{vector-effect:non-scaling-stroke}
.bv-icon [data-role="sub"]{opacity:.42}
.bv-icon [data-role="guide"]{opacity:.2;stroke-dasharray:6 2.5 1 2.5}
.bv-icon [data-role="hidden"]{opacity:.38;stroke-dasharray:3 3.5}
.bv-icon [data-role="move"]{opacity:.38;stroke-dasharray:4 4.5}
.bv-icon [data-role="solid"]{fill:currentColor;stroke:none}
.bv-icon [data-fill]{fill:currentColor;fill-opacity:.16;stroke:none}
h2{margin:16px 18px 4px;font:600 14px Cal Sans,system-ui}
.grid{display:flex;flex-wrap:wrap;gap:8px;padding:6px 18px}
.c{width:132px;background:#fff;border:1px solid #dde1e7;border-radius:8px;padding:8px;text-align:center}
.i{display:flex;justify-content:center;height:32px;color:#1b1f27}
.l{font-weight:500;margin-top:4px;line-height:1.2}
.k{color:#98a1ae;font:10px ui-monospace,monospace;margin-top:2px}
.dark{background:#14161a;color:#dfe3e8}
.dark .c{background:#1b1e24;border-color:#2a2f38;color:#dfe3e8}
.dark .i{color:#dfe3e8}.dark .k{color:#78828f}
</style><h2>Палитра (светлая тема)</h2><div class="grid">${items.map(x=>cell(x.icon,x.title)).join('')}</div>
<div class="dark"><h2>Палитра (тёмная тема)</h2><div class="grid">${items.map(x=>cell(x.icon,x.title)).join('')}</div></div>
<h2>Служебные</h2><div class="grid">${extra.map(n=>cell(n,n)).join('')}</div>`;
fs.writeFileSync('tmp/icon-sheet.html', html);
console.log('items', items.length, 'missing', items.filter(x=>!ICON_DRAWINGS[x.icon]).map(x=>x.icon));
