// 「セットを組む」の画面 — 全体の描き直しと、起動のときの準備 (欄の中身、ボタンの動き)。
(function (app) {
  'use strict';

  const {
    $, ACCESSORIES, applyPins, ARMOR, changed, data, db, dropPins, el, fromUrl, getItem, initMenu, INNATE, isPinned, openMenu, ownedReset, P, persist,
    placeEditor, profile, renderCompare, renderConditions, renderFixedSave, renderFixedView, renderSaved, renderSide, run, state, store, ui,
    usable } = app;

  function render() {
    renderConditions();
    renderSide();
    renderFixedView();
    renderSaved();
    renderFixedSave();
  }

  // いつもの装備はキャラクターごと。ほかの画面 (設定・ダメージ) でキャラクターを切り替えていたら、
  // 固定に残っている前のキャラクターのいつもの装備を抜いて、いまのキャラクターの分を入れる
  function syncChara() {
    if (state.chara && state.chara !== store.activeChar) {
      const before = store.chars.find((c) => c.id === state.chara);
      const pins = (before && before.pins && before.pins[state.job]) || {};
      for (const [slot, id] of Object.entries(pins)) if (state.fixed[slot] === id) delete state.fixed[slot];
      applyPins();
    }
    if (state.chara !== store.activeChar) {
      state.chara = store.activeChar;
      persist();
    }
  }

  // ---- 初期化 ----

  function init() {
    $('meta').textContent = `装備 ${data.items.length} 件 / データ ${data.generated}`;
    for (const job of data.jobs) $('job').append(el('option', { value: job.id, textContent: job.ja }));
    for (const job of data.jobs) $('sub').append(el('option', { value: job.id, textContent: job.ja }));
    for (const group of new Set(data.foods.map((f) => f.group))) {
      $('food').append(el('optgroup', { label: group }, ...data.foods.filter((f) => f.group === group).map((f) => el('option', { value: f.ja, textContent: f.ja }))));
    }
    for (const source of INNATE) {
      const toggle = el('button', { type: 'button', className: 'toggle', id: 'innate-' + source.id, title: source.title || '' });
      toggle.addEventListener('click', () => {
        state.innate[source.id] = !state.innate[source.id];
        changed();
      });
      $('innate').append(toggle);
    }
    initMenu();

    $('job').addEventListener('change', () => {
      // いつもの装備は、ジョブごとに入れ替える。今回だけの固定は、装備できるものを残す
      dropPins();
      state.job = Number($('job').value);
      state.tieType = ''; // 重みの型は、そのジョブの設定に戻す
      for (const [slot, id] of Object.entries(state.fixed)) if (!usable(getItem(id))) delete state.fixed[slot];
      applyPins();
      changed();
    });
    $('food').addEventListener('change', () => {
      state.food = $('food').value;
      changed();
    });
    $('sub').addEventListener('change', () => {
      state.sub = Number($('sub').value);
      changed();
    });
    $('sub-level').addEventListener('change', () => {
      // 空にすると、設定のマスターレベルから決まる値に戻る
      const typed = $('sub-level').value.trim();
      state.subLevel = typed === '' ? null : Math.max(1, Math.min(99, Math.round(Number(typed))));
      changed();
    });
    $('sub-level').title = 'サポートジョブのレベル。空にすると、設定の「ジョブの育成」に入れたマスターレベルから決まる値 (49 + マスターレベル ÷ 5、最大 59) を使います';
    $('chara').addEventListener('change', () => {
      dropPins(); // いつもの装備は、キャラクターごと
      store.activeChar = $('chara').value;
      state.chara = store.activeChar;
      ui.activePreset = ''; // 保存した条件は、キャラクターごと
      // キャラクターごとに、手入力のオーグメントと、持っている装備が違う
      window.VanaAugment.apply(db, P.character(store).augments, P.character(store).unity);
      ownedReset();
      applyPins();
      ui.compare = ui.compare.filter((k) => k.startsWith('c'));
      changed();
      renderCompare();
    });
    $('profile').addEventListener('change', () => {
      P.character(store).active = $('profile').value;
      changed();
    });
    $('add').addEventListener('click', () => openMenu($('goal-adder'), (key) => {
      state.targets.push({ k: key, goal: null, base: null });
      changed();
      // 追加したらすぐ目標値を打てるようにする
      [...$('goals').querySelectorAll('.goal')].find((g) => g.dataset.key === key)?.querySelector('input')?.focus();
    }, (key) => state.targets.some((t) => t.k === key), (kindId) => {
      state.tp[kindId].goal = 5;
      changed();
      [...$('goals').querySelectorAll('.goal')].find((g) => g.dataset.key === 'swings-' + kindId)?.querySelector('input')?.focus();
    }));
    $('maximize').addEventListener('click', () => openMenu($('maximize-adder'), (key) => {
      // レベル (飛竜:Lv など) は 1 の価値が大きいので、初めの重みを大きくしておく
      state.maximize.push({ k: key, weight: /:Lv$/.test(key) ? 100 : 1 });
      changed();
    }, (key) => state.maximize.some((m) => m.k === key)));
    for (const b of $('objective').children) {
      b.addEventListener('click', () => {
        state.objective = b.dataset.value;
        changed();
      });
    }
    // 外す: いつもの装備は残す
    const unfix = (slots) => {
      for (const slot of Object.keys(state.fixed)) if ((!slots || slots.includes(slot)) && !isPinned(slot)) delete state.fixed[slot];
      ui.editing = null;
      changed();
    };
    $('fixed-clear').addEventListener('click', () => unfix(null));
    $('unfix-armor').addEventListener('click', () => unfix(ARMOR));
    $('unfix-acc').addEventListener('click', () => unfix(ACCESSORIES));
    // 装備を選ぶ欄: 外を押すか Esc で閉じる。画面を動かしたら、位置を合わせ直す
    document.addEventListener('mousedown', (event) => {
      if (!ui.editing || $('editor').contains(event.target) || $('mine').contains(event.target)) return;
      ui.editing = null;
      renderSide();
    });
    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || !ui.editing || event.isComposing) return;
      ui.editing = null;
      renderSide();
    });
    window.addEventListener('scroll', placeEditor, true);
    window.addEventListener('resize', placeEditor);
    $('excluded-clear').addEventListener('click', () => {
      profile().excluded = [];
      changed();
    });
    $('solve').addEventListener('click', run);
    $('fixed-view').addEventListener('click', () => {
      if (!app.leaveDraft()) return;
      ui.viewing = ui.viewing === 'fixed' ? null : 'fixed';
      renderFixedView();
      renderSaved();
    });
    $('avoid-minus').addEventListener('change', () => {
      state.avoidMinus = $('avoid-minus').checked;
      changed();
    });
    $('save-fixed').addEventListener('click', () => {
      ui.savingFixed = !ui.savingFixed;
      renderFixedSave();
      document.querySelector('#fixed-save input')?.focus();
    });
    $('share').addEventListener('click', () => {
      const url = location.href.split('#')[0] + '#' + encodeURIComponent(JSON.stringify(state));
      navigator.clipboard.writeText(url).then(
        () => ($('status').textContent = '条件の URL をコピーしました。'),
        () => ($('status').textContent = 'コピーできませんでした。'));
    });

    syncChara();
    render();
    // ほかのタブ (設定の画面など) で変えた内容を取り込む
    P.watch(window, localStorage, store, () => {
      window.VanaAugment.apply(db, P.character(store).augments, P.character(store).unity);
      ownedReset();
      syncChara();
      render();
    });
    $('cards').append(el('p', { className: 'empty', textContent: 'ジョブと目標を選んで「セットを探す」を押すと、目標を満たす装備セットの候補を並べます。' }));
    // 数値を打った直後 (欄から出る前) にページを更新したり閉じたりしても、打った値を保存する。
    // 欄の値は、欄から出たときの change で条件に入るので、ページを離れる前にそれを起こす
    const flush = () => {
      const field = document.activeElement;
      if (field && field.matches('.conditions input, .conditions select')) field.dispatchEvent(new Event('change', { bubbles: true }));
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flush();
    });
    if (fromUrl) {
      // 「条件の URL」で開いた条件も保存する (保存しないと、ページを更新したときに前の条件に戻ってしまう)
      persist();
      history.replaceState(null, '', ' ');
      run();
    }
  }

  init();

  Object.assign(app, { render });
})(window.VanaBuilder);
