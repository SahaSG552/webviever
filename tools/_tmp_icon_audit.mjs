import fs from 'node:fs';
import path from 'node:path';
import { ICON_DRAWINGS } from '../src/ui/design/icons.js';
const files=[];
function walk(d){for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=path.join(d,e.name);if(e.isDirectory()){if(e.name!=='node_modules'&&e.name!=='dist')walk(p);}else if(/\.(js|html)$/.test(e.name))files.push(p);}}
walk('src');
const missing=new Map();
for(const f of files){const s=fs.readFileSync(f,'utf8');
  for(const m of s.matchAll(/\b(?:icon|iconEl)\(\s*'([^']+)'/g)) if(!ICON_DRAWINGS[m[1]]) { if(!missing.has(m[1])) missing.set(m[1],[]); missing.get(m[1]).push(f); }
}
console.log('missing', [...missing].map(([k,v])=>k+' <- '+v.join(', ')));
