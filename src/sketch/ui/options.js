/**
 * Карточка «Sketch Options» — панель опций эскиза.
 *
 * Состав — по solidcraft (crates/ui-egui/src/sketch_palette.rs: у кривой есть
 * флаги construction / centerline / infinite; в панели свойств кривой
 * переключаются варианты построения и показывается число степеней свободы):
 *  • варианты активного семейства — кнопками (тот же список, что у шеврона
 *    кнопки семейства, но сразу виден — перебор вариантов в один клик);
 *  • тип линии: обычная / вспомогательная / осевая / бесконечная
 *    (solidcraft: construction / centerline / infinite);
 *  • полоса степеней свободы: сколько свободы ещё осталось в скетче.
 */

const LINE_TYPES = [
  { id: 'normal', title: 'Обычная' },
  { id: 'aux', title: 'Вспомогательная' },
  { id: 'center', title: 'Осевая' },
  { id: 'infinite', title: 'Бесконечная' }
];

export function createOptionsCard(root, handlers = {}) {
  const card = document.createElement('div');
  card.className = 'rcad-skoptions';

  const fam = document.createElement('div');
  fam.className = 'rcad-skopt-fam';
  const famLabel = document.createElement('span');
  famLabel.className = 'rcad-skopt-label';
  famLabel.textContent = 'Семейство';
  const famBtns = document.createElement('span');
  famBtns.className = 'rcad-skopt-btns';
  fam.append(famLabel, famBtns);

  const type = document.createElement('div');
  type.className = 'rcad-skopt-type';
  const typeLabel = document.createElement('span');
  typeLabel.className = 'rcad-skopt-label';
  typeLabel.textContent = 'Тип линии';
  const typeBtns = document.createElement('span');
  typeBtns.className = 'rcad-skopt-btns';
  type.append(typeLabel, typeBtns);

  const dof = document.createElement('div');
  dof.className = 'rcad-skopt-dof';
  const dofLabel = document.createElement('span');
  dofLabel.className = 'rcad-skopt-label';
  dofLabel.textContent = 'Свободы';
  const dofBar = document.createElement('span');
  dofBar.className = 'rcad-skopt-bar';
  const dofFill = document.createElement('i');
  const dofText = document.createElement('b');
  dofBar.append(dofFill);
  dof.append(dofLabel, dofBar, dofText);

  card.append(fam, type, dof);
  root.appendChild(card);

  // кнопки типа линии — создаются один раз
  const typeButtons = LINE_TYPES.map(t => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'rcad-skopt-btn';
    b.textContent = t.title;
    b.title = 'Тип линии: ' + t.title;
    b.addEventListener('click', () => handlers.onLineType && handlers.onLineType(t.id));
    typeBtns.appendChild(b);
    return { id: t.id, el: b };
  });

  let curVariants = [];
  let curVariant = null;

  return {
    el: card,
    /**
     * Обновить содержимое.
     * @param {object} s {toolTitle, variants:[{id,title}], variant, lineType, dof, maxDof}
     */
    update(s) {
      const variants = s.variants || [];
      if (variants !== curVariants || s.variant !== curVariant) {
        famBtns.innerHTML = '';
        for (const v of variants) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'rcad-skopt-btn' + (v.id === s.variant ? ' is-on' : '');
          b.textContent = v.title;
          b.title = v.title;
          b.addEventListener('click', () => handlers.onVariant && handlers.onVariant(v.id));
          famBtns.appendChild(b);
        }
        curVariants = variants;
        curVariant = s.variant;
      }
      fam.hidden = !variants.length;
      for (const t of typeButtons) t.el.classList.toggle('is-on', t.id === s.lineType);
      const d = s.dof == null ? null : Math.max(0, s.dof);
      const max = Math.max(1, s.maxDof || 0);
      dofText.textContent = d == null ? '—' : String(d);
      dofFill.style.width = (d == null ? 0 : Math.min(100, (d / max) * 100)) + '%';
      dofFill.classList.toggle('is-zero', d === 0);
    },
    setVisible(v) { card.hidden = !v; }
  };
}
