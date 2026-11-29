// 「セットを組む」の画面 — 右の欄: 候補のカード。
(function (app) {
  'use strict';

  const {
    $, attackTiles, beyond, capeEditor, capeRegister, capOf, cell, changed, data, db, directionOf, el, fix, makeCape, manualField, nameOf, P, profile,
    renderCompare, saveBoxFor, setFixed, shortName, showValue, signed, SLOTS, state, statSheet, statsPanel, store, toggleCompare, TP_KINDS, tpBoxes,
    tpValues, ui, valueAt } = app;

  // 候補を、部位と装備名の文字にする (「テキストでコピー」)
  function setText(set) {
    return SLOTS.filter((s) => set.equip[s.id]).map((s) => `${s.ja}: ${nameOf(set.equip[s.id])}`).join('\n');
  }

  function renderResults() {
    const { req, result, context } = ui.lastResult;
    const cards = $('cards');
    cards.replaceChildren();
    if (ui.viewCard) cards.append(ui.viewCard);
    $('notice').replaceChildren();
    $('overview').replaceChildren();
    $('overview').hidden = true;
    renderCompare();
    $('results-title').textContent = `候補 ${result.sets.length} 件`;
    $('results-hint').textContent = result.sets.length ? 'マスを押すと、説明と「固定」「除外」' : '';
    if (!result.sets.length) {
      cards.append(el('p', { className: 'empty', textContent: '候補を作れませんでした。' }));
      return;
    }
    if (!result.exact && result.reached) {
      $('notice').append(el('p', { className: 'warn', textContent: '計算に時間がかかるため、途中で打ち切りました。ここに出ている候補は目標を満たしますが、いちばん良い組み合わせとは限りません。部位を固定するか、目標を減らすと確実になります。' }));
    }
    if (ui.lastResult.madeCape) {
      $('notice').append(el('p', { className: 'warn', textContent: `${ui.lastResult.madeCape}、目標に合う構成のマントを作って探しました (候補の背に [オグメ最大] と出ているものが、作った構成です)。` }));
    }
    if (!result.reached) {
      $('notice').append(el('p', { className: 'warn', textContent: '目標のすべてには届きませんでした。いちばん近い組み合わせを表示しています。目標を下げるか、固定・除外・装備の範囲を緩めてください。' }));
    }

    // 達成度と寄与を出す列: 目標のステータスと、伸ばすステータス
    const columns = req.targets.map((t) => (t.mix ? { stat: db.statByKey.get(t.k), goal: t.shown } : { stat: data.stats[t.i], goal: t.goal }));
    for (const m of req.objective === 'max' ? req.maximize : []) if (!columns.some((c) => c.stat.i === m.i)) columns.push({ stat: data.stats[m.i], weight: m.weight });
    const wanted = new Set(columns.map((c) => c.stat.i));
    // 目標や伸ばすステータスの向きに当たる上限。超えた分は効果が無いので、比べるときは上限までで見る
    const capFor = (c) => capOf(c.stat, c.goal != null ? directionOf(c.stat, c.goal) : c.stat.neg ? -1 : 1);
    const lower = (c) => (c.goal != null ? c.goal < 0 : !!c.stat.neg); // 小さいほど良いか
    const effective = (c, value) => {
      const cap = capFor(c);
      return beyond(cap, value) ? cap.value : value;
    };
    // 振り数: 目標にしている側と、武器が決まっている側
    const swingColumns = TP_KINDS.filter((kind) => tpValues(kind.id, result.sets[0], context)).map((kind) => ({ kind, goal: state.tp[kind.id].goal }));
    const swingsOf = (kind, set) => (tpValues(kind.id, set, context) || {}).swings;
    const differing = (set) => SLOTS.filter((slot) => (set.equip[slot.id] || {}).id !== (result.sets[0].equip[slot.id] || {}).id);

    // 見比べの表: 候補を 1 行ずつ。列ごとにいちばん良い値に色を付け、候補 1 と違う部位を言葉で出す
    if (result.sets.length > 1) {
      const head = el('tr', null, el('th', { textContent: '見比べ' }));
      for (const c of columns) head.append(el('th', null, c.stat.k, el('small', { textContent: c.goal != null ? `${c.goal < 0 ? '≤' : '≥'} ${showValue(c.stat, c.goal)}` : `伸ばす ×${c.weight}` })));
      for (const c of swingColumns) head.append(el('th', null, c.kind.label, el('small', { textContent: c.goal != null ? `≤ ${c.goal} 振り` : '振り数' })));
      head.append(el('th', { className: 'changed', textContent: '候補 1 と違う部位' }), el('th'));
      const bestOf = (values, low) => {
        const usable = values.filter((v) => Number.isFinite(v));
        if (!usable.length || usable.every((v) => v === usable[0])) return null; // みな同じなら色を付けない
        return low ? Math.min(...usable) : Math.max(...usable);
      };
      const best = columns.map((c) => bestOf(result.sets.map((set) => effective(c, valueAt(set, c.stat, context))), lower(c)));
      const bestSwings = swingColumns.map((c) => bestOf(result.sets.map((set) => swingsOf(c.kind, set)), true));
      const body = el('tbody');
      result.sets.forEach((set, index) => {
        const tr = el('tr', { title: 'この候補へ移動' }, el('td', { textContent: '候補 ' + (index + 1) }));
        columns.forEach((c, k) => {
          const value = valueAt(set, c.stat, context);
          const short = c.goal != null && (c.goal < 0 ? value > c.goal : value < c.goal);
          tr.append(el('td', { className: short ? 'short' : effective(c, value) === best[k] ? 'best' : '', textContent: showValue(c.stat, value) }));
        });
        swingColumns.forEach((c, k) => {
          const swings = swingsOf(c.kind, set);
          const short = c.goal != null && !(swings <= c.goal);
          tr.append(el('td', { className: short ? 'short' : swings === bestSwings[k] ? 'best' : '', textContent: Number.isFinite(swings) ? `${swings} 振り` : '—' }));
        });
        tr.append(el('td', { className: 'changed', textContent: index ? differing(set).map((slot) => slot.ja).join('・') || '同じ' : '—' }),
          el('td', { className: 'go', textContent: '見る ↓' }));
        tr.addEventListener('click', () => document.getElementById('candidate-' + index)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
        body.append(tr);
      });
      $('overview').append(el('div', { className: 'panel overview' }, el('table', { className: 'ov' }, el('thead', null, head), body)));
      $('overview').hidden = false;
    }

    result.sets.forEach((set, index) => {
      const auto = SLOTS.filter((s) => set.equip[s.id] && !req.fixed[s.id]).length;
      const free = SLOTS.filter((s) => !s.weapon && !set.equip[s.id]).length;
      const copy = el('button', { type: 'button', className: 'copy', textContent: 'テキストでコピー', title: '部位と装備名の一覧をコピーする' });
      copy.addEventListener('click', () => navigator.clipboard.writeText(setText(set)).then(
        () => (copy.textContent = 'コピーしました'),
        () => (copy.textContent = 'コピーできませんでした')));

      // 比較に並べる / 名前を付けて保存する
      const key = 'c' + index;
      const compareButton = el('button', { type: 'button', className: 'copy stats-toggle' + (ui.compare.includes(key) ? ' on' : ''), textContent: ui.compare.includes(key) ? '比較中' : '比較', title: 'この候補を比較に並べる (保存したセットと合わせて 3 つまで)' });
      compareButton.addEventListener('click', () => toggleCompare(key));
      const saveButton = el('button', { type: 'button', className: 'copy' + (ui.saving === index ? ' on' : ''), textContent: '保存', title: 'この候補に名前を付けて保存する' });
      saveButton.addEventListener('click', () => {
        ui.saving = ui.saving === index ? null : index;
        renderResults();
        document.querySelector('.save-box input')?.focus();
      });
      const saveBox = ui.saving === index ? saveBoxFor({
        who: ui.lastResult.who, equip: set.equip,
        done: (id, text) => { ui.saving = null; changed(); $('status').textContent = text; renderResults(); },
        cancel: () => { ui.saving = null; renderResults(); },
      }) : null;

      // 目標の達成: 届いていれば 1 行の札。届かないものだけ、棒で不足を見せる
      const checks = el('div', { className: 'checks' });
      const growing = []; // 伸ばすステータスは、目標のあとに並べる
      for (const c of columns) {
        const value = valueAt(set, c.stat, context);
        const cap = capFor(c);
        const over = beyond(cap, value); // 上限を超えて積んでいる分は効果が無い
        const overNote = over ? el('span', { title: `${cap.note}。超えた分は効果がありません`, textContent: `上限 (合計は ${signed(value, c.stat.u)})` }) : null;
        const shown = el('b', { textContent: showValue(c.stat, over ? cap.value : value) });
        if (c.goal == null) {
          growing.push(el('span', { className: 'chk grow', title: '伸ばすステータス' }, c.stat.k + ' ', shown, overNote));
          continue;
        }
        const ok = c.goal < 0 ? value <= c.goal : value >= c.goal;
        const fill = el('i');
        fill.style.width = Math.max(0, Math.min(100, (value / c.goal) * 100)) + '%';
        checks.append(el('span', { className: 'chk' + (ok ? '' : ' short') }, c.stat.k + ' ', shown, el('span', { textContent: '/ ' + showValue(c.stat, c.goal) }), overNote,
          ok ? null : el('span', { className: 'bar' }, fill),
          ok ? null : el('span', { textContent: `あと ${Math.abs(Math.round((c.goal - value) * 100) / 100)}${c.stat.u || ''}` })));
      }
      for (const c of swingColumns) {
        if (c.goal == null) continue;
        const swings = swingsOf(c.kind, set);
        checks.append(el('span', { className: 'chk' + (swings <= c.goal ? '' : ' short') }, c.kind.label + ' ',
          el('b', { textContent: Number.isFinite(swings) ? `${swings} 振り` : '届かない' }), el('span', { textContent: `/ ${c.goal} 振り` })));
      }
      checks.append(...growing);
      // 候補 1 と違うマスに印を付ける
      const changedSlots = index ? differing(set) : [];

      const grid = el('div', { className: 'grid' });
      for (const slot of SLOTS) {
        const item = set.equip[slot.id];
        const gain = item ? columns.map((c) => {
          const v = item.m.get(c.stat.i);
          return v ? shortName(c.stat.k) + signed(v) : '';
        }).filter(Boolean).join(' ') : '';
        const isSelected = ui.selected && ui.selected.set === index && ui.selected.slot === slot.id;
        const c = cell(slot, item, { fixed: !!req.fixed[slot.id], gain, selected: isSelected, diff: changedSlots.includes(slot), empty: slot.weapon ? '未設定' : '自由' });
        if (item) c.addEventListener('click', () => {
          ui.selected = isSelected ? null : { set: index, slot: slot.id };
          renderResults();
        });
        grid.append(c);
      }

      const bonus = set.bonuses.map((b) => `${data.sets[b.index].label} ${b.count} 部位`).join('、');
      const card = el('div', { className: 'card', id: 'candidate-' + index },
        el('div', { className: 'card-head' },
          el('h3', { textContent: '候補 ' + (index + 1) }),
          el('span', { className: 'used' }, `${auto} 部位を自動で選択` + (free ? `・自由枠 ${free}` : ''),
            changedSlots.length ? el('b', { textContent: `・候補 1 と ${changedSlots.length} 部位が違う` }) : null),
          compareButton, saveButton, copy),
        ui.saving === index ? saveBox : null,
        checks,
        bonus ? el('div', { className: 'bonus', textContent: `セット効果: ${bonus} (合計に含む)` }) : null,
        // 装備欄の左に、基本ステータスの枠を並べる
        el('div', { className: 'top' }, statSheet(set, context), grid));

      if (ui.selected && ui.selected.set === index) {
        const slot = SLOTS.find((s) => s.id === ui.selected.slot);
        const item = set.equip[slot.id];
        const info = el('div', null,
          el('div', { className: 'title' }, `${slot.ja}: ${nameOf(item)}`, window.VanaSearch.wikiLink(item), el('span', { className: 'en', textContent: item.en })),
          el('pre', { textContent: item.desc }),
          item.group === 'cape' ? null : item.aug ? el('div', { className: 'aug', textContent: 'オーグメント: ' + item.aug.replace(/\s+/g, ' ') }) : null,
          // ジョブマントは、構成を選び直せる。選び直すと、この候補の合計も変わる
          item.group === 'cape' ? capeEditor(item, (picks) => {
            set.equip[slot.id] = makeCape(item.capeJob, picks);
            Object.assign(set, window.VanaSolver.totalsOf(set.equip, req.base, data.sets));
            renderResults();
          }, true) : null,
          item.group === 'cape' ? capeRegister(item, () => {
            P.save(localStorage, store);
            set.equip[slot.id] = makeCape(item.capeJob, item.picks); // 名前の表示を直す
            app.render();
            renderResults();
          }) : null,
          manualField(item));
        const acts = el('div', { className: 'acts' });
        if (req.fixed[slot.id]) {
          const release = el('button', { type: 'button', className: 'plain', textContent: '固定を解除' });
          release.addEventListener('click', () => {
            setFixed(slot.id, null);
            changed();
          });
          acts.append(release);
        } else {
          const keep = el('button', { type: 'button', textContent: 'この装備で固定' });
          keep.addEventListener('click', () => fix(slot.id, item.id));
          const drop = el('button', { type: 'button', textContent: '候補から除外', title: '持っていない装備など' });
          drop.addEventListener('click', () => {
            if (!profile().excluded.includes(item.id)) profile().excluded.push(item.id);
            changed();
          });
          acts.append(keep, drop);
        }
        card.append(el('div', { className: 'detail' }, info, acts));
      }
      // 攻撃・命中と TP を 1 段に並べる
      const tp = tpBoxes(set, context);
      card.append(el('div', { className: 'combat' + (tp ? ' with-tp' : '') }, attackTiles(set, req, context), tp), statsPanel(set, req, wanted));
      cards.append(card);
    });
  }

  Object.assign(app, { renderResults });
})(window.VanaBuilder);
