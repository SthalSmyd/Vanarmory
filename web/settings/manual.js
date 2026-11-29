// 「設定」の画面 — 「オーグメントの手入力」のタブ。
(function (app) {
  'use strict';

  const { $, changed, chara, data, db, el, fold, itemById, nameOf } = app;

  // ---- オーグメントの手入力 ----
  let manualAdding = []; // 追加したばかりで、まだ何も入力していない装備

  function renderManual() {
    const saved = chara().augments;
    const ids = [...new Set([...Object.keys(saved), ...manualAdding.map(String)])].filter((id) => itemById.has(id) || itemById.has(Number(id)));
    $('manual-count').textContent = `${Object.keys(saved).length} 点`;
    $('manual-list').replaceChildren(...ids.map((id) => {
      const item = itemById.get(id) || itemById.get(Number(id));
      const input = el('input', { type: 'text', className: 'input', placeholder: '例: STR+8 DEX+8 命中+12', value: saved[id] || '', spellcheck: false });
      const note = el('span', { className: 'manual-note' });
      const check = () => {
        const { unknown } = window.VanaAugment.read(db, input.value);
        note.textContent = unknown.length ? `読めない項目: ${unknown.join('、')}` : '';
      };
      input.addEventListener('input', check);
      input.addEventListener('change', () => {
        const text = input.value.trim();
        if (text) chara().augments[id] = text;
        else delete chara().augments[id];
        changed();
      });
      const remove = el('button', { type: 'button', className: 'ghost', textContent: '消す' });
      remove.addEventListener('click', () => {
        delete chara().augments[id];
        manualAdding = manualAdding.filter((x) => String(x) !== String(id));
        changed();
      });
      check();
      return el('div', { className: 'manual-row' }, el('span', { className: 'manual-name', textContent: nameOf(item), title: item.desc }), input, remove,
        item.roll ? el('span', { className: 'manual-roll', textContent: `この装備に付く幅: ${item.roll}` }) : null, note);
    }));
    if (!ids.length) $('manual-list').append(el('p', { className: 'hint', textContent: 'まだありません。下の欄で装備を探して足します。' }));

    const q = fold($('manual-find').value.trim());
    const list = $('manual-found');
    list.replaceChildren();
    if (!q) return;
    const found = data.items.filter((i) => !ids.includes(String(i.id)) && i.names.includes(q))
      .sort((a, b) => b.il - a.il || b.lv - a.lv || a.ja.localeCompare(b.ja, 'ja')).slice(0, 30);
    if (!found.length) list.append(el('li', { textContent: '見つかりません' }));
    for (const item of found) {
      const li = el('li', null, el('span', { textContent: nameOf(item) }), el('span', { className: 'lv', textContent: item.il ? 'IL' + item.il : 'Lv' + item.lv }));
      li.addEventListener('click', () => {
        manualAdding.push(String(item.id));
        $('manual-find').value = '';
        renderManual();
        $('manual-list').lastElementChild.querySelector('input').focus();
      });
      list.append(li);
    }
  }

  Object.assign(app, { renderManual });
})(window.VanaSettings);
