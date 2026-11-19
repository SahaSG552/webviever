// src/sketch/ui/entitiespanel.js — панель «Сущности»: дерево детали.
//
// Дерево повторяет дерево 3D-стороны (features/model.js → featureCategories):
//   Деталь
//     ├ Контур детали        (contour:0)
//     ├ Вырез 1              (contour:1)
//     └ Пазы                 (группа операций)
//         ├ Прямой паз       (вид операции — категория)
//         │   └ Паз 1        (элемент)
//         └ Сверление
//             └ Отверстия сквозные
//                 └ Ø5×16
//
// Клик по элементу делает его АКТИВНОЙ СУЩНОСТЬЮ: к ней относятся новые
// построения (см. worlds.js → worldOf) и к ней сводятся операции.
// Категория (вид операции) сворачивается — как в дереве 3D: у детали бывают
// десятки отверстий, и в развёрнутом виде список нечитаем.
//
// Ниже дерева — ПАРАМЕТРЫ активной операции (по общему словарю
// src/entities.js → paramsOfKind): Ø и глубина сверления, ширина и глубина
// паза, угол, радиус, грань. Правка поля пишет в запись панели.

import { icon } from '../../ui/design/icons.js';
import { colorOfKind, ENTITY_COLORS } from '../colors.js';
import { drawSection } from './sectionpreview.js';

/* раскрытые категории (по ключу) — переживают пересборку панели.
   По умолчанию свёрнуты: у детали бывают десятки отверстий. */
const opened = new Set();

function el(tag, cls, text) {
  const d = document.createElement(tag);
  if (cls) d.className = cls;
  if (text != null) d.textContent = text;
  return d;
}

/** Заголовок раздела дерева. */
function head(text) {
  return el('div', 'rcad-tree-head', text);
}

/**
 * Строка дерева.
 * @param {string} text подпись
 * @param {number} lvl уровень вложенности (0 — корень, 1 — группа, 2 — элемент)
 * @param {boolean} active активна ли строка
 * @param {string|null} id мир строки (null — не кликабельна)
 * @param {string|null} color цвет точки-маркера
 * @param {boolean} [other] операция на другой стороне (итерация A) — бледная строка
 */
function item(text, lvl, active, id, color, onCtx, sel, other) {
  const d = el('div', 'rcad-tree-item lvl' + lvl + (active ? ' active' : '') + (sel ? ' sel' : '') + (other ? ' other-side' : ''));
  if (onCtx) {
    d.oncontextmenu = ev => onCtx(id, ev);
    d.title = 'правой кнопкой — меню';
  }
  if (color) {
    const dot = el('span', 'rcad-tree-dot');
    dot.style.background = color;
    d.appendChild(dot);
  }
  const t = el('span', 'rcad-tree-label', text);
  d.appendChild(t);
  if (id) {
    d.dataset.entity = id;
    d.title = id;
  }
  return d;
}

/** Строка параметра: подпись + поле ввода (или список).
 *  @param {boolean} [locked] поле заблокировано (операция на другой стороне) */
function paramRow(f, ctx, locked) {
  const d = el('div', 'rcad-tree-item lvl1 rcad-tree-param');
  const label = el('span', 'rcad-tree-label', f.unit ? f.label + ' (' + f.unit + ')' : f.label);
  d.appendChild(label);
  if (f.type === 'select') {
    const sel = document.createElement('select');
    sel.className = 'rcad-tree-field';
    for (const o of f.options || []) {
      const op = document.createElement('option');
      op.value = o.value;
      op.textContent = o.label;
      sel.appendChild(op);
    }
    sel.value = f.value;
    sel.disabled = !!locked;
    sel.addEventListener('change', () => ctx.setOpParam(f.key, sel.value));
    d.appendChild(sel);
    return d;
  }
  const inp = document.createElement('input');
  inp.type = 'number';
  inp.className = 'rcad-tree-field';
  inp.value = f.value == null ? '' : String(f.value);
  inp.placeholder = f.value == null ? '—' : '';
  inp.disabled = !!locked || !!f.readonly || f.value == null;
  inp.addEventListener('change', () => ctx.setOpParam(f.key, inp.value));
  d.appendChild(inp);
  return d;
}

export function buildEntitiesPanel(box, ctx) {
  const t = ctx.entityTree();
  const active = ctx.activeEntity ? ctx.activeEntity() : 'contour:0';
  /* ПОДСВЕТКА ВЫДЕЛЕННОЙ ЕДИНИЦЫ (итерация 44): строка выделенной единицы
     подсвечена иначе, чем активная сущность (куда идут новые построения). */
  const selUnits = ctx.selUnits ? ctx.selUnits() : [];
  const isSel = id => !!id && selUnits.indexOf(id) >= 0;

  const h = el('h4', '', 'Сущности детали');
  box.appendChild(h);

  const tree = el('div', 'rcad-tree');
  box.appendChild(tree);

  tree.appendChild(item('Деталь', 0, false, null));

  const contour = item(t.contour.title, 1, active === t.contour.id, t.contour.id, ENTITY_COLORS.ink,
    ctx.onEntityContext, isSel(t.contour.id));
  if (t.contour.id) contour.onclick = () => ctx.setActiveEntity(t.contour.id);
  tree.appendChild(contour);

  for (const c of t.cutouts) {
    const row = item(c.title, 1, active === c.id, c.id, ENTITY_COLORS.inkDim, ctx.onEntityContext,
      isSel(c.id));
    row.onclick = () => ctx.setActiveEntity(c.id);
    tree.appendChild(row);
  }

  if (!t.groups.length) {
    box.appendChild(el('div', 'rcad-panel-empty', 'операций детали нет'));
  } else {
    for (const g of t.groups) {
      const n = g.categories.reduce((s, c) => s + c.items.length, 0);
      tree.appendChild(head(g.title + ' (' + n + ')'));
      for (const c of g.categories) {
        const isOpen = opened.has(c.key);
        const cat = item(c.title + ' (' + c.items.length + ')', 1, false, null, colorOfKind(c.kind),
          ctx.onEntityContext ? (ev) => ctx.onEntityContext('cat:' + c.key, ev) : null);
        cat.classList.add('rcad-tree-cat');
        cat.title = isOpen ? 'свернуть' : 'развернуть';
        cat.onclick = () => {
          if (isOpen) opened.delete(c.key); else opened.add(c.key);
          if (ctx.refresh) ctx.refresh(); else ctx.setActiveEntity(ctx.activeEntity());
        };
        tree.appendChild(cat);
        if (!isOpen) continue;
        for (const it of c.items) {
          const row = item(it.title, 2, active === it.id, it.id, colorOfKind(it.kind),
            ctx.onEntityContext, isSel(it.id), it.own === false);
          /* ПРАВИЛО СТОРОНЫ (итерация A): операция чужой стороны видна, но бледная. */
          if (it.own === false) {
            row.title = 'Операция на другой стороне — переключите сторону, чтобы править';
          }
          row.onclick = () => ctx.setActiveEntity(it.id);
          tree.appendChild(row);
        }
      }
    }
  }

  /* Параметры активной операции (итерация 43). */
  const op = ctx.activeOp ? ctx.activeOp() : null;
  if (op) {
    box.appendChild(head('Параметры: ' + op.title));
    const box2 = el('div', 'rcad-tree');
    /* ПРАВИЛО СТОРОНЫ (итерация A): операция чужой стороны — только просмотр. */
    const locked = op.own === false;
    if (locked) {
      const otherFace = op.side === 'top' ? 'bottom' : 'top';
      const note = el('div', 'rcad-tree-note other-side',
        'Операция на другой стороне (' + (ctx.sideName ? ctx.sideName(otherFace) : otherFace)
        + ') — переключите сторону, чтобы править');
      box2.appendChild(note);
    }
    for (const f of op.fields) box2.appendChild(paramRow(f, ctx, locked));
    /* РЕДАКТОР СЕЧЕНИЯ (подпроект B): кнопка открывает панель сечения справа.
       Для чужой стороны кнопка недоступна — операция только для просмотра. */
    if (op.kind === 'profileGroove' && ctx.openSectionEditor) {
      const secRow = el('div', 'rcad-tree-item lvl1 rcad-tree-actions');
      const b = el('button', 'rcad-tree-btn', 'Сечение…');
      b.type = 'button';
      b.title = 'Открыть редактор сечения (профиля) паза';
      b.disabled = locked;
      b.onclick = () => ctx.openSectionEditor(op.idx);
      secRow.appendChild(b);
      box2.appendChild(secRow);
    }
    /* ПРЕВЬЮ СЕЧЕНИЯ (итерация 44): сечение видно, когда правишь параметр */
    if (!locked && op.profile && op.profile.length) {
      const dpr = Math.max(1, Math.min(3, (typeof window !== 'undefined' && window.devicePixelRatio) || 1));
      const cv = document.createElement('canvas');
      cv.width = 180 * dpr;
      cv.height = 90 * dpr;
      cv.style.width = '180px';
      cv.style.height = '90px';
      cv.className = 'rcad-tree-section';
      cv.title = 'Сечение операции (локальная СК: X поперёк, Y по толщине)';
      box2.appendChild(cv);
      drawSection(cv, op.profile, op.thick || (ctx.thick || 16), { dpr });
      /* «Сохранить в библиотеку» (итерация 47): сечение операции становится
         именованным профилем. Библиотека — localStorage (profilelib.js), из неё
         же наполняется выпадающий список поля «Профиль», поэтому имя спрашиваем
         прямо на холсте (inline-редактор), а не отдельной панелью. */
      if (ctx.saveSectionToLibrary) {
        const row = el('div', 'rcad-tree-item lvl1 rcad-tree-actions');
        const b = el('button', 'rcad-tree-btn', 'Сохранить в библиотеку');
        b.type = 'button';
        b.title = 'Сечение операции — в библиотеку профилей (имя вводится на холсте)';
        b.onclick = () => ctx.saveSectionToLibrary(op.idx);
        row.appendChild(b);
        box2.appendChild(row);
      }
    }
    /* БИБЛИОТЕКА ПРОФИЛЕЙ (итерация 51): записи можно переименовать, удалить,
       выгрузить и загрузить. Модуль profilelib.js эти операции уже умеет — в
       интерфейсе они просто не были вызваны, и библиотеку было нельзя ни
       поправить, ни почистить, ни перенести на другую машину. */
    const pf = (op.fields || []).find(f => f.key === 'profile');
    if (!locked && pf && ctx.profileLib) {
      const libBox = el('div', 'rcad-tree');
      const headRow = el('div', 'rcad-tree-item lvl1 rcad-tree-actions');
      headRow.appendChild(el('span', 'rcad-tree-label', 'Библиотека профилей'));
      const headGrp = el('div', 'rcad-tree-btngroup');
      const bExp = el('button', 'rcad-tree-btn', 'Экспорт');
      bExp.type = 'button';
      bExp.title = 'Выгрузить библиотеку профилей в файл .json';
      bExp.onclick = () => ctx.profileLib.exportFile();
      const bImp = el('button', 'rcad-tree-btn', 'Импорт');
      bImp.type = 'button';
      bImp.title = 'Загрузить библиотеку профилей из файла .json';
      bImp.onclick = () => ctx.profileLib.importFile();
      headGrp.appendChild(bExp);
      headGrp.appendChild(bImp);
      headRow.appendChild(headGrp);
      libBox.appendChild(headRow);

      const users = ctx.profileLib.list() || [];
      if (!users.length) libBox.appendChild(el('div', 'rcad-panel-empty', 'своих профилей нет'));
      for (const u of users) {
        const row = el('div', 'rcad-tree-item lvl2 rcad-tree-actions');
        const name = el('span', 'rcad-tree-label', u.name);
        name.title = u.name;
        row.appendChild(name);
        const grp = el('div', 'rcad-tree-btngroup');

        const bRename = el('button', 'rcad-tree-btn', '');
        bRename.innerHTML = icon('pencil', { size: 12 });
        bRename.type = 'button';
        bRename.setAttribute('aria-label', 'Переименовать профиль «' + u.name + '»');
        bRename.title = 'Переименовать профиль «' + u.name + '»';
        bRename.onclick = () => {
          const inp = el('input', 'rcad-tree-field');
          inp.type = 'text';
          inp.style.width = '110px';
          inp.value = u.name;
          name.replaceWith(inp);
          inp.focus();
          if (inp.select) inp.select();
          let done = false;
          const finish = () => {
            if (done) return false;
            done = true;
            if (inp.parentNode) inp.replaceWith(name);
            return true;
          };
          const commit = () => {
            const v = inp.value.trim();
            if (!finish()) return;
            if (v && v !== u.name) ctx.profileLib.rename(u.id, v);
          };
          inp.addEventListener('keydown', ev => {
            ev.stopPropagation();
            if (ev.key === 'Enter') { ev.preventDefault(); commit(); }
            else if (ev.key === 'Escape') { ev.preventDefault(); finish(); }
          });
          inp.addEventListener('blur', commit);
        };

        const bDel = el('button', 'rcad-tree-btn', '');
        bDel.innerHTML = icon('close', { size: 12 });
        bDel.type = 'button';
        bDel.title = 'Удалить профиль «' + u.name + '»';
        let armed = false;
        bDel.onclick = () => {
          if (!armed) {
            armed = true;
            bDel.textContent = 'Удалить?';
            bDel.title = 'Нажмите ещё раз — удалить профиль «' + u.name + '»';
            return;
          }
          ctx.profileLib.remove(u.id);
        };

        grp.appendChild(bRename);
        grp.appendChild(bDel);
        row.appendChild(grp);
        libBox.appendChild(row);
      }
      box2.appendChild(libBox);
    }
    box.appendChild(box2);
  }
}
