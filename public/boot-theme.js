// Тема до первой отрисовки: иначе светлая тема мигает тёмным кадром.
// Вынесено из inline-скрипта index.html: CSP разрешает исполнение только
// «self»-файлов (без хэша inline), а public/ копируется и в build как есть.
try { var t = localStorage.getItem('bv.theme'); if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t; } catch (e) {}
try { if (localStorage.getItem('bv.compact') === '1') document.documentElement.dataset.density = 'compact'; } catch (e) {}
