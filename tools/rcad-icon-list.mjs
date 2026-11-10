// Список рисунков ClassCAD (поиск по имени) — вспомогательный инструмент.
import { DRAWINGS } from '../src/ui/rcad-icons.js';

const re = new RegExp(process.argv[2] || '.', 'i');
const keys = Object.keys(DRAWINGS);
console.log('всего рисунков:', keys.length);
console.log(keys.filter(k => re.test(k)).join(', '));
