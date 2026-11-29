// 「ダメージ」の画面 — 起動のときの準備 (欄の中身、ボタンの動き)。
(function (app) {
  'use strict';

  const { $, changed, data, db, el, ENEMIES, P, placePicker, RANGES, render, renderPicker, S, state, STORAGE, store, ui } = app;

  function init() {
    $('meta').textContent = `装備 ${data.items.length} 件 / データ ${data.generated}`;
    const charaOptions = () => {
      $('chara').replaceChildren(...store.chars.map((c) => el('option', { value: c.id, textContent: c.name })));
      $('chara').value = store.activeChar;
    };
    charaOptions();
    // ほかのタブ (設定の画面など) で変えた内容を取り込む
    P.watch(window, localStorage, store, () => {
      window.VanaAugment.apply(db, P.character(store).augments, P.character(store).unity);
      S.ownedReset();
      charaOptions();
      render();
    });
    $('chara').addEventListener('change', () => {
      store.activeChar = $('chara').value;
      P.save(localStorage, store);
      S.ownedReset();
      window.VanaAugment.apply(db, P.character(store).augments, P.character(store).unity);
      changed();
    });
    $('ws').addEventListener('change', () => { state.ws = Number($('ws').value); changed(); });
    $('sc-level').addEventListener('change', () => { state.sc.level = Number($('sc-level').value); changed(); });
    $('sc-every').addEventListener('change', () => { state.sc.every = Number($('sc-every').value); changed(); });
    $('mode').addEventListener('change', () => { state.mode = $('mode').value; changed(); });
    $('aftermath').addEventListener('change', () => { state.aftermath = Number($('aftermath').value); changed(); });
    $('tp').addEventListener('change', () => { state.tp = Math.min(3000, Math.max(1000, Number($('tp').value) || 1000)); changed(); });
    $('enemy-range').replaceChildren(el('option', { value: '', textContent: 'すべてのレベル' }), ...RANGES.filter(([a, b]) => ENEMIES.some((e) => e.lv >= a && e.lv <= b)).map(([a, b, label]) => el('option', { value: `${a}-${b}`, textContent: label })));
    // 一覧の見方を変えたときは、保存して一覧だけ描き直す (計算はやり直さない)
    const keep = () => { try { localStorage.setItem(STORAGE, JSON.stringify(state)); } catch { /* 保存できなくても動く */ } renderPicker(); };
    $('enemy-range').addEventListener('change', () => { state.range = $('enemy-range').value; keep(); });
    $('enemy-merge').addEventListener('change', () => { state.enemyMerge = $('enemy-merge').checked; keep(); });
    $('enemy-std').addEventListener('change', () => { state.enemyStd = $('enemy-std').checked; keep(); });
    $('enemy-view').addEventListener('click', (e) => {
      const button = e.target.closest('button');
      if (!button) return;
      state.enemyView = button.dataset.view;
      keep();
    });
    $('enemy-find').addEventListener('input', () => { ui.enemyFind = $('enemy-find').value; renderPicker(); });
    // Enter で、いちばん上の敵を選ぶ
    $('enemy-find').addEventListener('keydown', (e) => {
      if (e.isComposing || e.key !== 'Enter') return;
      const first = $('enemy-rows').querySelector('tr.pickable');
      if (first) first.click();
    });
    $('enemy-pick').addEventListener('click', () => {
      const panel = $('enemy-picker');
      panel.hidden = !panel.hidden;
      if (panel.hidden) return;
      renderPicker();
      placePicker();
      $('enemy-find').focus();
      const on = $('enemy-rows').querySelector('tr.on');
      if (on) on.scrollIntoView({ block: 'nearest' });
    });
    // 欄の外を押すか、Esc で閉じる
    document.addEventListener('mousedown', (e) => {
      if (!$('enemy-picker').hidden && !e.target.closest('#enemy-picker, #enemy-pick')) $('enemy-picker').hidden = true;
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') $('enemy-picker').hidden = true; });
    window.addEventListener('resize', () => { if (!$('enemy-picker').hidden) placePicker(); });
    document.body.append(el('datalist', { id: 'stat-names' }, ...data.stats.filter((s) => s.num && s.n > 20 && !/[:(]/.test(s.k)).map((s) => el('option', { value: s.k }))));
    render();
  }

  init();
})(window.VanaDamagePage);
