// 「セットを組む」の画面 — 保存したセット: 保存・上書き、比較、見る、読み込む。
(function (app) {
  'use strict';

  const {
    $, ACCESSORIES, applyPins, ATTACK_KEYS, attackTiles, BARE, capeEditor, capeId, CATEGORY_ORDER, categoryOf, cell, changed, combatValues, COMPARE_MAX, contextFor, currentWho,
    data, db, dropPins, effectiveGoal, el, findItems, fixedEquip, getItem, isCapeName, listedOrder, makeCape, myCapes, nameOf, NO_PICKS, number, outsideFor, P, SHEET_KEYS, sheetValues, shortName,
    showValue, signed, SLOTS, state, statSheet, statsPanel, store, TP_KINDS, tpBoxes, tpValues, ui, valueAt, WEAPONS, withBare } = app;

  let compareMode = 'diff'; // 'diff' = 違うところだけ、'all' = すべて

  // ---- セットの保存と比較 ----
  const savedSets = () => P.character(store).sets;

  // 比較や保存の対象を、計算できる形にする。key が 'c0' なら候補、's…' なら保存したセット
  // ids を渡すと、保存したセットの装備の代わりに、その装備で計算する (変えている途中の中身)
  function entryOf(key, ids) {
    if (key.startsWith('c')) {
      const index = Number(key.slice(1));
      const set = ui.lastResult && ui.lastResult.result.sets[index];
      if (!set) return null;
      return { key, label: `候補 ${index + 1}`, set, context: ui.lastResult.context, base: ui.lastResult.req.base, who: ui.lastResult.who };
    }
    const saved = savedSets().find((x) => x.id === key);
    if (!saved) return null;
    let equip = {};
    for (const [slot, id] of Object.entries(ids || saved.equip)) {
      const item = getItem(id);
      if (item) equip[slot] = item;
    }
    equip = withBare(equip);
    // 保存したときのジョブ・サポ・食事で、いまの育成とオーグメントを使って計算し直す
    const who = whoOf(saved.who);
    const base = outsideFor(who).base;
    const set = Object.assign({ equip }, window.VanaSolver.totalsOf(equip, base, data.sets));
    return { key, label: saved.name, set, context: contextFor(who), base, who, saved };
  }

  const whoText = (who) => {
    const job = data.jobs.find((j) => j.id === who.job);
    const sub = data.jobs.find((j) => j.id === who.sub);
    return `${job ? job.ja : '?'} 99` + (sub ? ` / ${sub.ja} ${who.subLevel}` : '') + (who.food ? `・${who.food}` : '・食事なし');
  };

  // セットが持つ条件は、ジョブ・サポ・食事・装備以外の入切だけ。「＋ 支援など」で足した値は、探すときの条件なので入れない
  // (以前は入れていたので、読むときにも外す)
  const whoOf = (who) => {
    const copy = JSON.parse(JSON.stringify(who));
    delete copy.manual;
    return copy;
  };
  function saveSet(name, who, equipItems) {
    const equip = {};
    for (const [slot, item] of Object.entries(equipItems)) if (item) equip[slot] = item.id;
    const id = 's' + P.newId();
    savedSets().push({ id, name, who: whoOf(who), equip });
    return id;
  }
  // いまあるセットの中身を入れ替える (名前と id はそのまま)
  function overwriteSet(saved, who, equipItems) {
    const equip = {};
    for (const [slot, item] of Object.entries(equipItems)) if (item) equip[slot] = item.id;
    saved.who = whoOf(who);
    saved.equip = equip;
  }

  // 保存の欄。固定中の装備と、候補のカードで同じものを使う。
  // 上に名前を入れて新しく保存、下にいまあるセットが並び、押すとそのセットに上書きする。
  // 同じジョブのセットを先に並べ、読み込んでいたセットはいちばん上に「読み込み元」と出す。
  // done(id, 文) は、保存し終わったときに呼ぶ。cancel は「やめる」を押したとき
  function saveBoxFor({ who, equip, done, cancel }) {
    const jobName = (id) => (data.jobs.find((j) => j.id === id) || {}).ja || '';
    const nameInput = el('input', { type: 'text', value: `${jobName(who.job)} ${savedSets().length + 1}`, spellcheck: false });
    const create = el('button', { type: 'button', className: 'primary small-primary', textContent: '保存' });
    const doSave = () => {
      const name = nameInput.value.trim();
      if (!name) return;
      const same = savedSets().find((x) => x.name === name);
      if (same && !confirm(`「${name}」という名前のセットが、すでにあります。同じ名前で、もう 1 つ保存しますか？ (上書きするときは、下の一覧から選びます)`)) return;
      done(saveSet(name, who, equip), `「${name}」を保存しました。`);
    };
    create.addEventListener('click', doSave);
    nameInput.addEventListener('keydown', (e) => {
      if (!e.isComposing && e.key === 'Enter') doSave();
    });
    const origin = state.loadedSet;
    const rank = (x) => (x.id === origin ? 0 : x.who.job === who.job ? 1 : 2);
    const list = savedSets().map((x, i) => [x, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(([x]) => x);
    const rows = [];
    let other = false;
    for (const saved of list) {
      if (!other && saved.who.job !== who.job && saved.id !== origin && rows.length) {
        other = true;
        rows.push(el('div', { className: 'save-sep', textContent: 'ほかのジョブ' }));
      }
      const button = el('button', { type: 'button', className: 'small', textContent: '上書き' });
      button.addEventListener('click', () => {
        if (!confirm(`保存したセット「${saved.name}」を、この装備で上書きします。元の中身には戻せません。`)) return;
        overwriteSet(saved, who, equip);
        if (ui.draft && ui.draft.id === saved.id) ui.draft = null;
        done(saved.id, `「${saved.name}」を上書きしました。`);
      });
      rows.push(el('div', { className: 'save-row' },
        el('span', { className: 'save-name', textContent: saved.name }),
        saved.id === origin ? el('span', { className: 'save-origin', textContent: '読み込み元' }) : null,
        el('span', { className: 'save-who', textContent: whoText(saved.who) }), button));
    }
    const stop = el('button', { type: 'button', className: 'small', textContent: 'やめる' });
    stop.addEventListener('click', cancel);
    return el('div', { className: 'save-box' },
      el('div', { className: 'save-new' }, el('span', { textContent: '新しく保存' }), nameInput, create),
      rows.length ? el('div', { className: 'save-over' }, el('div', { className: 'save-title', textContent: '上書きする' }), ...rows) : null,
      el('div', { className: 'save-end' }, stop));
  }

  function toggleCompare(key) {
    if (ui.compare.includes(key)) ui.compare = ui.compare.filter((k) => k !== key);
    else if (ui.compare.length < COMPARE_MAX) ui.compare.push(key);
    else $('status').textContent = `比較に並べられるのは ${COMPARE_MAX} つまでです。`;
    renderSaved();
    if (ui.lastResult) app.renderResults();
    else renderCompare();
  }

  // 比較に出す行: 分類、名前、値。値は合計 (基本ステータスと攻撃・命中はゲーム内の値)
  function rowsOf(entry) {
    const rows = [];
    const { values } = sheetValues(entry.set, entry.context);
    for (const key of SHEET_KEYS) rows.push({ group: '基本ステータス', name: key, value: values[key].white + values[key].green, unit: '' });
    const melee = combatValues(entry.set, entry.context, false);
    const ranged = combatValues(entry.set, entry.context, true);
    for (const [key, label, computed, field] of [['攻', '攻撃', melee, 'attack'], ['命中', '命中', melee, 'accuracy'], ['飛攻', '飛攻', ranged, 'attack'], ['飛命', '飛命', ranged, 'accuracy']]) {
      const flat = entry.set.totals.get(db.statByKey.get(key).i) || 0;
      if (computed) rows.push({ group: '攻撃・命中', name: `${label} (${computed.kind.ja})`, value: computed[field].total, unit: '' });
      else if (flat) rows.push({ group: '攻撃・命中', name: `${label} (増える分)`, value: flat, unit: '', signed: true });
    }
    for (const kind of TP_KINDS) {
      const v = tpValues(kind.id, entry.set, entry.context);
      if (!v) continue;
      rows.push({ group: 'TP・振り数', name: `${kind.label}の 1 ${kind.hit}の得TP`, value: v.hit, unit: '' });
      if (Number.isFinite(v.swings)) rows.push({ group: 'TP・振り数', name: `${kind.label}の振り数`, value: v.swings, unit: '' });
    }
    const shown = new Set([...SHEET_KEYS, ...ATTACK_KEYS]);
    const rest = [];
    for (const [i, value] of entry.set.totals) {
      const stat = data.stats[i];
      if (!value || stat.k === 'D' || stat.k === '隔' || shown.has(stat.k)) continue;
      rest.push({ group: categoryOf(stat.k), name: stat.k, value, unit: stat.u, signed: true, stat });
    }
    rest.sort((a, b) => CATEGORY_ORDER.indexOf(a.group) - CATEGORY_ORDER.indexOf(b.group) || listedOrder(a.stat) - listedOrder(b.stat));
    return rows.concat(rest);
  }

  function renderCompare() {
    const box = $('compare');
    const entries = ui.compare.map((key) => entryOf(key)).filter(Boolean);
    ui.compare = entries.map((e) => e.key); // 消えたもの (削除したセットなど) は外す
    box.hidden = entries.length < 2;
    box.replaceChildren();
    if (entries.length < 2) return;

    const tables = entries.map(rowsOf);
    // 行の並びは、最初に出てきた順 (基準のセットを先に、ほかにしか無い行を後ろに)
    const order = [];
    for (const rows of tables) for (const row of rows) if (!order.some((o) => o.group === row.group && o.name === row.name)) order.push(row);
    const groupOrder = ['基本ステータス', '攻撃・命中', 'TP・振り数', ...CATEGORY_ORDER];
    order.sort((a, b) => groupOrder.indexOf(a.group) - groupOrder.indexOf(b.group));
    const valueOf = (rows, row) => rows.find((r) => r.group === row.group && r.name === row.name);
    const show = (row, value) => (row.signed ? signed(value, row.unit) : number(value) + row.unit);

    const head = el('tr', null, el('th'));
    entries.forEach((entry, k) => {
      const remove = el('button', { type: 'button', className: 'x', textContent: '×', title: '比較から外す' });
      remove.addEventListener('click', () => toggleCompare(entry.key));
      head.append(el('th', null, el('b', null, entry.label, ' ', remove), (k === 0 ? '基準・' : '') + whoText(entry.who)));
      if (k > 0) head.append(el('th', { textContent: '差' }));
    });
    const body = el('tbody');
    let group = '';
    let any = false;
    for (const row of order) {
      const cells = tables.map((rows) => valueOf(rows, row));
      const values = cells.map((c) => (c ? c.value : 0));
      if (compareMode === 'diff' && values.every((v) => v === values[0])) continue;
      if (row.group !== group) body.append(el('tr', { className: 'group' }, el('td', { colSpan: entries.length * 2, textContent: (group = row.group) })));
      any = true;
      const tr = el('tr', null, el('td', { textContent: row.name }));
      values.forEach((value, k) => {
        tr.append(el('td', { className: k === 0 ? 'base' : '', textContent: cells[k] || value ? show(row, value) : '—' }));
        if (k > 0) {
          const diff = value - values[0];
          // 小さいほど良いステータス (被ダメージなど) は、減ったほうを良い色にする
          const good = row.stat && row.stat.neg ? diff < 0 : diff > 0;
          tr.append(el('td', { className: diff === 0 ? 'same' : good ? 'up' : 'down', textContent: diff === 0 ? '±0' : signed(diff, row.unit) }));
        }
      });
      body.append(tr);
    }
    // 装備の違い
    const slots = SLOTS.filter((slot) => entries.some((e) => e.set.equip[slot.id]));
    const differing = slots.filter((slot) => entries.some((e) => (e.set.equip[slot.id] || {}).id !== (entries[0].set.equip[slot.id] || {}).id));
    const listed = compareMode === 'diff' ? differing : slots;
    if (listed.length) {
      body.append(el('tr', { className: 'group' }, el('td', { colSpan: entries.length * 2, textContent: compareMode === 'diff' ? '装備の違い' : '装備' })));
      for (const slot of listed) {
        const tr = el('tr', { className: differing.includes(slot) ? 'diff' : 'eq' }, el('td', { className: 'slot', textContent: slot.ja }));
        entries.forEach((entry, k) => {
          const item = entry.set.equip[slot.id];
          tr.append(el('td', { className: 'item', textContent: item ? nameOf(item) : '—', title: item ? item.desc : '' }));
          if (k > 0) tr.append(el('td'));
        });
        body.append(tr);
      }
    }
    if (!any && !listed.length) body.append(el('tr', null, el('td', { colSpan: entries.length * 2, className: 'same', textContent: '違いはありません。' })));

    const modes = el('div', { className: 'cmp-tabs' });
    for (const [mode, label] of [['diff', '違うところだけ'], ['all', 'すべて']]) {
      const b = el('button', { type: 'button', className: 'copy' + (compareMode === mode ? ' on' : ''), textContent: label });
      b.addEventListener('click', () => {
        compareMode = mode;
        renderCompare();
      });
      modes.append(b);
    }
    const close = el('button', { type: 'button', className: 'copy', textContent: '比較を閉じる' });
    close.addEventListener('click', () => {
      ui.compare = [];
      renderSaved();
      if (ui.lastResult) app.renderResults();
      else renderCompare();
    });
    modes.append(el('span', { className: 'hint', textContent: '左を基準に、良くなった値は緑、悪くなった値は赤' }), close);
    box.append(el('div', { className: 'card compare-card' }, el('div', { className: 'card-head' }, el('h3', { textContent: '比較' })), modes,
      el('div', { className: 'cmp-wrap' }, el('table', { className: 'cmp' }, el('thead', null, head), body))));
  }

  // 左の欄で開く、セットのステータス。目標への届き具合 (いま画面で選んでいる目標と比べる)、基本ステータス、
  // 「見る」のカードの中身。候補のカードと同じ並び (目標への届き具合、基本ステータスと装備欄、攻撃・命中と TP、すべてのステータス)
  let viewSlot = null; // 「見る」のカードで説明を開いているマス
  // edit は、保存したセットを変えるときだけ渡す: { saved, draft (変えている途中の装備)、before (変える前の計算) }
  function setView(entry, edit) {
    const { set, context, base } = entry;
    const before = edit && draftCount() ? edit.before : null;
    // 変える前との差。良くなれば緑、悪くなれば赤
    const delta = (stat, value, down) => {
      if (!before) return null;
      const d = Math.round((value - valueAt(before.set, stat, before.context)) * 100) / 100;
      if (!d) return null;
      return el('span', { className: 'delta ' + ((down ? d < 0 : d > 0) ? 'up' : 'down'), textContent: (d > 0 ? '+' : '−') + Math.abs(d) + (stat.u || '') });
    };
    const columns = state.targets.filter((t) => t.goal != null && t.goal !== 0).map((t) => ({ stat: db.statByKey.get(t.k), goal: effectiveGoal(db.statByKey.get(t.k), t.goal) }));
    for (const m of state.objective === 'max' ? state.maximize.filter((x) => x.weight > 0) : []) {
      const stat = db.statByKey.get(m.k);
      if (!columns.some((c) => c.stat === stat)) columns.push({ stat });
    }
    const checks = el('div', { className: 'checks' });
    for (const c of columns) {
      const value = valueAt(set, c.stat, context);
      const shown = el('b', { textContent: showValue(c.stat, value) });
      if (c.goal == null) {
        checks.append(el('span', { className: 'chk grow', title: '伸ばすステータス' }, c.stat.k + ' ', shown, delta(c.stat, value, !!c.stat.neg)));
        continue;
      }
      const ok = c.goal < 0 ? value <= c.goal : value >= c.goal;
      checks.append(el('span', { className: 'chk' + (ok ? '' : ' short') }, c.stat.k + ' ', shown, el('span', { textContent: '/ ' + showValue(c.stat, c.goal) }),
        ok ? null : el('span', { textContent: `あと ${Math.abs(Math.round((c.goal - value) * 100) / 100)}${c.stat.u || ''}` }), delta(c.stat, value, c.goal < 0)));
    }
    const req = { base, fixed: {} };
    // 装備欄は候補と同じマス。押すと、その装備の説明を下に出す
    const grid = el('div', { className: 'grid' });
    for (const slot of SLOTS) {
      const item = set.equip[slot.id];
      const gain = item ? columns.map((c) => {
        const v = item.m.get(c.stat.i);
        return v ? shortName(c.stat.k) + signed(v) : '';
      }).filter(Boolean).join(' ') : '';
      const c = cell(slot, item, { gain, selected: viewSlot === slot.id, empty: slot.weapon ? '未設定' : '' });
      if (edit && (edit.draft[slot.id] || null) !== (edit.saved.equip[slot.id] || null)) {
        const was = getItem(edit.saved.equip[slot.id]);
        c.classList.add('changed');
        c.classList.remove('blank');
        if (!item && !slot.weapon) c.append(el('div', { className: 'name', textContent: '(外した)' }));
        c.append(el('div', { className: 'was', textContent: was ? nameOf(was) : '(空)' }));
      }
      if (!item && edit) c.title = '押すと、この部位に装備を入れられる';
      if (item || edit) c.addEventListener('click', () => {
        viewSlot = viewSlot === slot.id ? null : slot.id;
        renderFixedView();
      });
      grid.append(c);
    }
    const slot = SLOTS.find((x) => x.id === viewSlot);
    const item = slot && set.equip[slot.id];
    const detail = slot && (item || edit) ? el('div', { className: 'detail' }, el('div', null,
      item ? el('div', { className: 'title' }, `${slot.ja}: ${nameOf(item)}`, window.VanaSearch.wikiLink(item), el('span', { className: 'en', textContent: item.en }))
        : el('div', { className: 'title', textContent: `${slot.ja}: (空)` }),
      item ? el('pre', { textContent: item.desc }) : null,
      item && item.aug ? el('div', { className: 'aug', textContent: 'オーグメント: ' + item.aug.replace(/\s+/g, ' ') }) : null,
      item && item.manual ? el('div', { className: 'aug', textContent: '手入力のオーグメント: ' + item.manual }) : null,
      item && item.bareOn ? el('div', { className: 'aug', textContent: '「素手:」の分を合計に入れています' }) : null,
      edit ? swapBox(slot, edit) : null)) : null;
    const bonus = set.bonuses.map((b) => `${data.sets[b.index].label} ${b.count} 部位`).join('、');
    const tp = tpBoxes(set, context);
    return [
      edit && draftCount() ? draftBar(edit.saved) : null,
      columns.length ? checks : null,
      bonus ? el('div', { className: 'bonus', textContent: `セット効果: ${bonus} (合計に含む)` }) : null,
      el('div', { className: 'top' }, statSheet(set, context), grid),
      detail,
      el('div', { className: 'combat' + (tp ? ' with-tp' : '') }, attackTiles(set, req, context), tp),
      statsPanel(set, req, new Set(columns.map((c) => c.stat.i))),
    ];
  }

  // ---- 保存したセットを、「見る」のカードで変える ----
  // 変えた中身は ui.draft に持ち、「保存」を押すまでセットには書かない (一覧・比較・ダメージの画面は元のまま)
  const draftOf = (saved) => {
    if (!ui.draft || ui.draft.id !== saved.id) ui.draft = { id: saved.id, equip: Object.assign({}, saved.equip) };
    return ui.draft.equip;
  };
  // 変えた部位の数
  function draftCount() {
    const saved = ui.draft && savedSets().find((x) => x.id === ui.draft.id);
    if (!saved) return 0;
    return SLOTS.filter((slot) => (ui.draft.equip[slot.id] || null) !== (saved.equip[slot.id] || null)).length;
  }
  // 変えている途中のものを捨ててよいか。捨てないときは false
  function leaveDraft() {
    if (draftCount() && !confirm('セットの変更を、まだ保存していません。変更を捨てますか？')) return false;
    ui.draft = null;
    return true;
  }
  // 部位に装備を入れる (id が無ければ外す)
  function swap(saved, slotId, id) {
    const equip = draftOf(saved);
    const item = getItem(id);
    if (id != null && !item) return;
    if (item) {
      for (const [other, otherId] of Object.entries(equip)) {
        if (other === slotId) continue;
        // 耳・指で、もう片方と同じ装備を選んだら、左右を入れ替える
        if (otherId === id) {
          if (equip[slotId]) equip[other] = equip[slotId];
          else delete equip[other];
        } else if (item.only != null && getItem(otherId)?.only === item.only) delete equip[other]; // 同時に持てない装備は外す
      }
      equip[slotId] = id;
      if (slotId === 'main' && item === BARE) delete equip.sub;
    } else delete equip[slotId];
    renderFixedView();
  }
  // 説明の下の、入れ替える欄
  function swapBox(slot, edit) {
    const { saved } = edit;
    const job = saved.who.job;
    const now = edit.draft[slot.id];
    const input = el('input', { type: 'search', autocomplete: 'off', placeholder: (now ? '入れ替える' : '入れる') + '装備の名前 (日本語・英語)' });
    const list = el('ul');
    list.hidden = true;
    const draw = () => {
      list.replaceChildren();
      list.hidden = !input.value.trim();
      if (list.hidden) return;
      const found = findItems(slot, input.value, job);
      if (!found.length) list.append(el('li', { textContent: '見つかりません' }));
      for (const i of found) {
        const li = el('li', { className: i.id === now ? 'now' : '' },
          el('span', null, nameOf(i), i.owned ? el('span', { className: 'own', textContent: '持っている' }) : null,
            el('span', { className: 'sub', textContent: i.desc.replace(/\s+/g, ' ').slice(0, 60) }),
            i.aug ? el('span', { className: 'sub plus', textContent: '＋ ' + i.aug.replace(/\s+/g, ' ').slice(0, 60) }) : null),
          el('span', { className: 'lv' }, i.il ? 'IL' + i.il : 'Lv' + i.lv, window.VanaSearch.wikiLink(i)));
        li.addEventListener('click', () => {
          // ジョブマントを名前で選んだときは、何も付けていない構成にする (下の欄で項目を選べる)
          const capeJob = isCapeName(i) ? Number(Object.keys(data.capes.names).find((j) => data.capes.names[j] === i.ja)) : 0;
          swap(saved, slot.id, capeJob ? capeId(capeJob, NO_PICKS()) : i.id);
        });
        list.append(li);
      }
    };
    input.addEventListener('input', draw);
    const row = el('div', { className: 'swap-row' }, input);
    if (now) {
      const off = el('button', { type: 'button', className: 'copy', textContent: '外す' });
      off.addEventListener('click', () => swap(saved, slot.id, null));
      row.append(off);
    }
    if (slot.id === 'main' && getItem(now) !== BARE) {
      const bare = el('button', { type: 'button', className: 'copy', textContent: '素手にする', title: '武器を持たない。サブも空になる' });
      bare.addEventListener('click', () => swap(saved, 'main', 'bare'));
      row.append(bare);
    }
    const box = el('div', { className: 'swap' }, row, list);
    if (slot.id === 'back') {
      const item = getItem(now);
      if (item && item.group === 'cape') box.append(capeEditor(item, (picks) => swap(saved, 'back', capeId(item.capeJob, picks))));
      const mine = myCapes(job);
      if (mine.length) {
        box.append(el('div', { className: 'cape-list' }, el('span', { className: 'hint', textContent: '登録したマント' }), ...mine.map((c) => {
          const id = capeId(c.job, c.picks);
          const b = el('button', { type: 'button', className: 'chip' + (now === id ? ' on' : ''), textContent: c.name, title: makeCape(c.job, c.picks)?.aug || '' });
          b.addEventListener('click', () => swap(saved, 'back', id));
          return b;
        })));
      }
    }
    return box;
  }
  // 変更中の帯: 保存 (上書き)、別の名前で保存、元に戻す
  function draftBar(saved) {
    const after = (text) => { ui.draft = null; changed(); renderCompare(); renderFixedView(); $('status').textContent = text; };
    const save = el('button', { type: 'button', className: 'main', textContent: '保存', title: `「${saved.name}」を、この中身で上書きする` });
    save.addEventListener('click', () => {
      saved.equip = Object.assign({}, ui.draft.equip);
      after(`「${saved.name}」を保存しました。`);
    });
    const copy = el('button', { type: 'button', textContent: '別の名前で保存', title: '新しいセットとして保存する。元のセットはそのまま残る' });
    copy.addEventListener('click', () => {
      const name = (prompt('新しいセットの名前', saved.name + ' 2') || '').trim();
      if (!name) return;
      const id = 's' + P.newId();
      savedSets().push({ id, name, who: whoOf(saved.who), equip: Object.assign({}, ui.draft.equip) });
      ui.viewing = id;
      after(`「${name}」を保存しました。`);
    });
    const undo = el('button', { type: 'button', textContent: '元に戻す' });
    undo.addEventListener('click', () => { ui.draft = null; renderFixedView(); });
    return el('div', { className: 'edit-bar' }, el('span', null, el('b', { textContent: `${draftCount()} 部位` }), 'を変更中 (まだ保存していません)'),
      el('span', { className: 'grow' }), save, copy, undo);
  }

  // 固定中の装備のステータス (固定する装備の枠の下に開く)
  // 「見る」: 固定中の装備や保存したセットを、右の候補の並びの先頭に、候補と同じ大きさのカードで出す
  // (候補を押し下げて隠さないように、候補の隣に並べる)
  function renderFixedView() {
    const equip = fixedEquip();
    const any = Object.keys(equip).length > 0 && !!state.job;
    $('fixed-view').hidden = !any;
    if (ui.viewing === 'fixed' && !any) ui.viewing = null;
    $('fixed-view').classList.toggle('on', ui.viewing === 'fixed');
    $('fixed-view').textContent = ui.viewing === 'fixed' ? 'ステータスを閉じる' : 'ステータスを見る';
    if (ui.viewCard) ui.viewCard.remove();
    ui.viewCard = null;
    let entry = null;
    let name = '';
    let meta = '';
    let edit = null;
    // 見ているセットが変わったら、変えている途中のものは持たない (捨ててよいかは、切り替える前に聞いてある)
    if (ui.draft && ui.draft.id !== ui.viewing) ui.draft = null;
    if (ui.viewing === 'fixed') {
      const who = currentWho();
      const base = outsideFor(who).base;
      entry = { set: Object.assign({ equip }, window.VanaSolver.totalsOf(equip, base, data.sets)), context: contextFor(who), base };
      name = '固定中の装備';
      meta = whoText(who);
    } else if (ui.viewing) {
      const before = entryOf(ui.viewing);
      if (before) {
        const draft = draftOf(before.saved);
        entry = draftCount() ? entryOf(ui.viewing, draft) : before;
        edit = { saved: before.saved, draft, before };
        name = entry.label;
        meta = whoText(entry.who);
      }
    }
    if (!entry) return;
    const tag = el('span', { className: 'view-tag', textContent: ui.viewing === 'fixed' ? '固定中' : draftCount() ? '変更中' : '保存したセット' });
    const close = el('button', { type: 'button', className: 'copy', textContent: '閉じる' });
    close.addEventListener('click', () => {
      if (!leaveDraft()) return;
      ui.viewing = null;
      renderFixedView();
      renderSaved();
    });
    ui.viewCard = el('div', { className: 'card view-card' },
      el('div', { className: 'card-head' }, tag, el('h3', { textContent: name }), el('span', { className: 'used', textContent: meta }), close),
      ...setView(entry, edit));
    $('cards').prepend(ui.viewCard);
  }

  // 保存したセットの「読み込む」: どこまで固定するかを選ぶ。ジョブ・サポ・食事は、どれを選んでも合わせる。
  // いつもの装備は消えず、読み込んだセットより優先する
  let loading = null;
  function loadMenu(saved) {
    const choices = [
      ['すべて固定する', null, ''],
      ['武器だけ固定する', WEAPONS, 'メイン・サブ・レンジ・矢弾'],
      ['武器とアクセを固定する', [...WEAPONS, ...ACCESSORIES], '防具だけ探し直す'],
      ['固定しない', [], 'ジョブ・サポ・食事だけ合わせる'],
    ];
    return el('div', { className: 'load-menu' }, ...choices.map(([label, slots, note]) => {
      const button = el('button', { type: 'button' }, label, note ? el('small', { textContent: note }) : null);
      button.addEventListener('click', () => {
        dropPins();
        const fixed = {};
        for (const [slot, id] of Object.entries(saved.equip)) if ((!slots || slots.includes(slot)) && getItem(id)) fixed[slot] = id;
        // サポのレベルは、保存したときの値が、いまの育成から決まる値と同じなら、自動 (空) のままにする。
        // 数値で入れると、あとでジョブやマスターレベルを変えても、その値のまま残ってしまう
        const auto = P.supportLevel(P.jobSetting(P.character(store), saved.who.job).ml, data.innate.support);
        const subLevel = saved.who.subLevel === auto ? null : saved.who.subLevel;
        // 同点のときの型は、ジョブを選び直したときと同じく、設定でそのジョブに決めた型に戻す
        const tieType = saved.who.job === state.job ? state.tieType : '';
        Object.assign(state, { job: saved.who.job, sub: saved.who.sub, subLevel, tieType, food: saved.who.food, innate: Object.assign({}, saved.who.innate), fixed, loadedSet: saved.id });
        applyPins();
        ui.editing = null;
        loading = null;
        changed();
      });
      return button;
    }));
  }

  // 「固定する装備」の枠の、保存の欄
  function renderFixedSave() {
    const box = $('fixed-save');
    box.replaceChildren();
    $('save-fixed').classList.toggle('on', ui.savingFixed);
    if (!ui.savingFixed) return;
    const equip = {};
    for (const [slot, id] of Object.entries(state.fixed)) equip[slot] = getItem(id);
    if (!state.job || !Object.values(equip).some(Boolean)) {
      ui.savingFixed = false;
      $('save-fixed').classList.remove('on');
      $('status').textContent = 'ジョブを選び、「固定する装備」に装備を入れてから保存してください。';
      return;
    }
    box.append(saveBoxFor({
      who: currentWho(), equip,
      // 保存したセットを、次の上書きの「読み込み元」にする
      done: (id, text) => { ui.savingFixed = false; state.loadedSet = id; changed(); renderFixedSave(); renderCompare(); $('status').textContent = text; },
      cancel: () => { ui.savingFixed = false; renderFixedSave(); },
    }));
  }

  // 左の欄: 保存したセットの一覧
  function renderSaved() {
    const box = $('saved');
    box.replaceChildren();
    for (const saved of savedSets()) {
      const check = el('input', { type: 'checkbox', checked: ui.compare.includes(saved.id), title: '比較に並べる' });
      check.addEventListener('change', () => toggleCompare(saved.id));
      const names = SLOTS.map((slot) => getItem(saved.equip[slot.id])).filter(Boolean).map(nameOf).join(' / ');
      const open = ui.viewing === saved.id;
      const view = el('button', { type: 'button', className: 'small view' + (open ? ' on' : ''), textContent: open ? '閉じる' : '見る', title: 'このセットの合計・攻撃や命中・TP と、装備の説明を見る (保存したときのジョブ・サポ・食事で計算)' });
      view.addEventListener('click', () => {
        if (!leaveDraft()) return;
        ui.viewing = open ? null : saved.id;
        renderFixedView();
        renderSaved();
      });
      const load = el('button', { type: 'button', className: 'small', textContent: '読み込む', title: 'このセットを「固定する装備」に入れる (ジョブ・サポ・食事も合わせる)' });
      load.addEventListener('click', () => {
        loading = loading === saved.id ? null : saved.id;
        renderSaved();
      });
      const rename = el('button', { type: 'button', className: 'small', textContent: '名前' });
      rename.addEventListener('click', () => {
        const name = (prompt('セットの名前', saved.name) || '').trim();
        if (!name) return;
        saved.name = name;
        changed();
        renderCompare();
      });
      const remove = el('button', { type: 'button', className: 'small danger', textContent: '削除' });
      remove.addEventListener('click', () => {
        if (!confirm(`保存したセット「${saved.name}」を削除します。元に戻せません。`)) return;
        P.character(store).sets = savedSets().filter((x) => x !== saved);
        if (ui.draft && ui.draft.id === saved.id) ui.draft = null;
        ui.compare = ui.compare.filter((k) => k !== saved.id);
        changed();
        renderCompare();
      });
      box.append(el('div', { className: 'saved-set' + (ui.compare.includes(saved.id) ? ' picked' : '') + (open ? ' viewing' : '') },
        el('label', { className: 'saved-head' }, check, el('span', { className: 'saved-name', textContent: saved.name })),
        el('div', { className: 'saved-meta', textContent: whoText(saved.who) }),
        el('div', { className: 'saved-gear', textContent: names, title: names.replace(/ \/ /g, '\n') }),
        el('div', { className: 'saved-acts' }, view, load, rename, remove),
        loading === saved.id ? loadMenu(saved) : null));
    }
    if (!savedSets().length) box.append(el('p', { className: 'hint', textContent: 'まだありません。' }));
  }

  Object.assign(app, { leaveDraft, renderCompare, renderFixedSave, renderFixedView, renderSaved, saveBoxFor, toggleCompare });
})(window.VanaBuilder);
