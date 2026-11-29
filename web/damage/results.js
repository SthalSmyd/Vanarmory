// 「ダメージ」の画面 — 結果の欄: 表と、通常攻撃・WS・攻撃力の上限・計算の途中の値。
(function (app) {
  'use strict';

  const {
    $, autoOf, build, changed, D, data, el, enemy, fixed2, handsOf, help, number, PAIR_CLASSES, PAIR_NAMES, percent, renderBuffs, renderEnemy,
    renderManual, renderPairs, signed, sourceOf, stat, state, wsOf } = app;

  function table(columns, rows, extraHead) {
    const head = el('tr', null, el('th'), ...columns.map((c, i) => el('th', { className: PAIR_CLASSES[i], textContent: `${PAIR_NAMES[i]}` })), extraHead ? el('th', { className: 'why', textContent: extraHead }) : null);
    const body = rows.filter(Boolean).map((row) => {
      if (row.head) return el('tr', { className: 'head' }, el('td', { colSpan: columns.length + (extraHead ? 2 : 1), textContent: row.head }));
      const base = row.number && columns[0] ? row.number(columns[0]) : null;
      return el('tr', { className: row.cls || '' }, el('td', { textContent: row.label }),
        ...columns.map((c, i) => {
          const cell = el('td', null, ...[].concat(row.value(c)));
          if (i > 0 && base != null && row.number) {
            const diff = row.number(c) - base;
            const rate = base ? ` (${diff > 0 ? '+' : diff < 0 ? '−' : ''}${Math.abs(Math.round((diff / base) * 1000) / 10)}%)` : '';
            const shown = row.unit === 'x' ? `${diff > 0 ? '+' : '−'}${Math.abs(Math.round(diff * 100) / 100)}` : row.unit === '%' ? `${diff > 0 ? '+' : diff < 0 ? '−' : '±'}${Math.abs(Math.round(diff * 1000) / 10)}` : signed(diff) + (row.rate && Math.round(diff) ? rate : '');
            cell.append(el('span', { className: 'd ' + (Math.abs(diff) < 1e-9 ? 'same' : diff > 0 ? 'up' : 'down'), textContent: Math.abs(diff) < 1e-9 ? '±0' : shown }));
          }
          return cell;
        }),
        extraHead ? el('td', { className: 'why', textContent: row.why || '' }) : null);
    });
    return el('table', { className: 'cmp' }, el('thead', null, head), el('tbody', null, ...body));
  }
  const range = (hit) => el('span', { className: 'range', textContent: ` ${number(hit.min)} 〜 ${number(hit.max)}` });
  // 敵の弱点・耐性の印 (等倍のときは出さない)。type: slash / pierce / blunt、scale: 倍率
  const pct = (scale) => `${Math.round(scale * 1000) / 10}%`;
  const kindMark = (type, scale) => (type && scale != null && scale !== 1 ? el('span', { className: 'kind ' + (scale > 1 ? 'weak' : 'hard'), textContent: `${D.TYPE_NAMES[type]} ${pct(scale)}`, title: '敵の弱点・耐性 (斬・突・打) を掛けたあとの値です' }) : null);
  const capMark = (on) => (on ? el('span', { className: 'cap', textContent: '上限' }) : null);

  function render() {
    renderPairs();
    renderEnemy();
    renderManual();
    renderBuffs();
    $('tp').value = state.tp;
    $('aftermath').value = String(state.aftermath || 0);
    $('mode').value = state.mode;
    $('sc-level').value = String(state.sc.level || 0);
    $('sc-every').value = String(state.sc.every || 1);
    $('sc-every').hidden = !state.sc.level;

    const problems = [];
    const columns = state.pairs.map((pair, index) => {
      const autoSource = sourceOf(pair.auto);
      if (!autoSource) { problems.push(`${PAIR_NAMES[index]}: 通常攻撃用のセットがありません (「セットを組む」でジョブを選び、装備を固定するか、セットを保存してください)`); return null; }
      const wsSource = pair.ws === 'same' ? autoSource : sourceOf(pair.ws);
      const autoBuilt = build(autoSource, autoSource.who);
      const wsBuilt = build(wsSource || autoSource, autoSource.who);
      const lack = state.mode === 'ranged' ? 'レンジ (か矢弾) に、撃つ武器がありません' : 'メインに、近接の武器がありません';
      if (!handsOf(autoBuilt)) { problems.push(`${PAIR_NAMES[index]}: 「${autoSource.name}」の${lack}`); return null; }
      if (!handsOf(wsBuilt)) { problems.push(`${PAIR_NAMES[index]}: WS 用のセットの${lack}`); return null; }
      return { autoBuilt, wsBuilt };
    });

    // WS は、基準の WS 用のセットのメインの武器で撃てるもの
    const first = columns[0];
    const skill = first ? handsOf(first.wsBuilt).main.weapon.skill : 0;
    const list = (data.ws || []).filter((w) => w.skill === skill);
    $('ws').replaceChildren(...list.map((w) => el('option', { value: w.id, textContent: w.ja })));
    // 選んだ WS がいまの武器で撃てないとき (遠隔に切り替えた、セットを変えた) は、先頭の WS で計算する。
    // 選んだ内容 (state.ws) は書き換えない: 元の武器に戻したときに、選んでいた WS に戻るように
    const ws = list.find((w) => w.id === state.ws) || list[0] || null;
    $('ws').value = ws ? ws.id : '';
    const notes = [];
    if (ws && ws.unknown) notes.push(`「${ws.unknown.join('、')}」は確かな値が分かっていません` + (ws.unknown.some((u) => !/おおよそ/.test(u)) ? ' (分からない補正は、無いものとして計算します)' : ''));
    // 比較の組の武器の種類が基準と違うと、その WS は実際には撃てない
    columns.forEach((c, index) => {
      if (index && c && ws && handsOf(c.wsBuilt).main.weapon.skill !== skill) notes.push(`${PAIR_NAMES[index]} は、WS 用のセットの武器の種類が基準と違います (実際には撃てない「${ws.ja}」で計算しています)`);
    });
    if (ws && ws.merit) notes.push('修正項目は、メリットポイントを 5 段階まで上げた値です');
    if (ws && ws.note) notes.push(ws.note);
    if (ws && ws.guess) notes.push(ws.guess);
    if (ws && ws.kind !== 'phys') notes.push((ws.kind === 'magic' ? '魔法 WS' : '属性つきの物理 WS') + `${ws.element ? ` (${ws.element})` : ''}: レジスト・天候と曜日・属性の相性は入れていません`);
    if (ws && ws.differs) notes.push(`用語辞典の値 (${ws.differs}) と BG-wiki の値が違うため、BG-wiki の値で計算しています`);
    $('ws-note').replaceChildren(...(ws ? (notes.length ? [el('span', { textContent: '注記あり' }), help(notes.join('\n'))] : []) : [first ? 'この武器で撃てる WS がありません' : '']));

    const out = [];
    for (const p of problems) out.push(el('p', { className: 'problem', textContent: p }));
    const ready = columns.filter(Boolean);
    if (ready.length === columns.length && ready.length) {
      const calc = ready.map((c) => {
        const auto = autoOf(c.autoBuilt);
        if (!ws) return { auto, ws: null, c };
        // WS で得る TP は撃つときの TP でほとんど変わらないので、まず撃つ TP で計算し、サイクルから平均の TP を出して計算し直す
        const threshold = Math.min(3000, Math.max(1000, Number(state.tp) || 1000));
        const first = wsOf(c.wsBuilt, ws, threshold);
        const loop = D.cycle({ start: first.tpBack, threshold, tpHit: auto.tpHit, hits: auto.hits });
        const shot = wsOf(c.wsBuilt, ws, loop.tp);
        const seconds = loop.rounds * auto.time + WS_SECONDS;
        const autoDamage = loop.rounds * auto.round.damage;
        // 連携のダメージ: 閉じた WS のダメージから。every 回に 1 回だけ連携になるものとして、1 回あたりにならす
        const chainBonus = stat(c.wsBuilt.set.totals, '連携ボーナス') + c.wsBuilt.effects.chain;
        const chain = state.sc.level ? D.skillchain(shot.result.mean, state.sc.level, chainBonus, enemy().mtaken) / Math.max(1, state.sc.every) : 0;
        return { auto, ws: shot, c, loop, seconds, autoDamage, chain, chainBonus, perMinute: ((autoDamage + shot.result.mean + chain) / seconds) * 60 };
      });
      if (ws) out.push(timePanel(calc, ws), wsPanel(calc, ws));
      out.push(autoPanel(calc));
      out.push(attackPanel(calc, ws));
      out.push(stepsPanel(calc, ws));
    }
    // 枠の幅の目安: 項目名 + 組の数ぶんの列
    $('out').style.setProperty('--col', `${230 + 200 * state.pairs.length}px`);
    $('out').replaceChildren(...out);
  }

  // WS を撃つのに掛かる時間 (秒)。撃っている間は通常攻撃が止まる
  const WS_SECONDS = 2;
  function timePanel(calc) {
    const all = (c) => c.autoDamage + c.ws.result.mean + c.chain;
    const bar = (c) => el('div', { className: 'bar' }, el('i', { className: 'auto', style: `width:${(c.autoDamage / all(c)) * 100}%` }), el('i', { className: 'ws', style: `width:${(c.ws.result.mean / all(c)) * 100}%` }), el('i', { className: 'sc', style: `width:${(c.chain / all(c)) * 100}%` }));
    const finite = calc.every((c) => Number.isFinite(c.loop.rounds));
    return el('div', { className: 'panel' },
      el('h3', { className: 'sec-title' }, '時間あたりのダメージ', help(`通常攻撃で TP をため、ラウンドの終わりに撃つ TP 以上なら WS 用に着替えて撃つ、を繰り返したときの平均です。WS を撃つのに ${WS_SECONDS} 秒かかるものとし、リゲインや被ダメージで得る TP は入れていません。` + (state.sc.level ? `\n連携のダメージは、閉じた WS のダメージ × ${D.SKILLCHAIN[state.sc.level]} × (1 + 連携ボーナス ${Math.min(50, calc[0].chainBonus)}%) で、敵の属性の耐性は入れていません。` : ''))),
      finite ? table(calc, [
        { label: '1 分あたり', cls: 'big', value: (c) => number(c.perMinute), number: (c) => c.perMinute, rate: true },
        { label: '内訳', value: (c) => bar(c) },
        { label: '通常攻撃', cls: 'sub', value: (c) => number((c.autoDamage / c.seconds) * 60), number: (c) => (c.autoDamage / c.seconds) * 60 },
        { label: 'WS', cls: 'sub', value: (c) => number((c.ws.result.mean / c.seconds) * 60), number: (c) => (c.ws.result.mean / c.seconds) * 60 },
        state.sc.level ? { label: '連携', cls: 'sub', value: (c) => number((c.chain / c.seconds) * 60), number: (c) => (c.chain / c.seconds) * 60 } : null,
        { label: 'WS の間隔', value: (c) => `${(Math.round(c.seconds * 10) / 10).toFixed(1)} 秒 (${(Math.round(c.loop.rounds * 10) / 10).toFixed(1)} ${c.auto.h.ranged ? '射' : 'ラウンド'})`, number: (c) => c.seconds, unit: 'x' },
        { label: state.mode === 'ranged' ? '1 射の時間' : '1 ラウンドの時間', value: (c) => (c.auto.h.ranged ? [`${fixed2(c.auto.time)} 秒 `, el('span', { className: 'range', textContent: `スナップショット ${c.auto.snapshot}%` }), capMark(c.auto.snapshot >= 70)] : [`${fixed2(c.auto.time)} 秒 `, el('span', { className: 'range', textContent: `ヘイスト ${Math.round(c.auto.haste * 1000) / 10}%` }), capMark(c.auto.haste >= 0.8)]), number: (c) => c.auto.time, unit: 'x' },
        { label: '撃つときの TP (平均)', value: (c) => number(c.loop.tp), number: (c) => c.loop.tp },
        { label: 'WS で得る TP', value: (c) => number(c.ws.tpBack), number: (c) => c.ws.tpBack },
      ]) : el('p', { className: 'problem', textContent: '通常攻撃で TP がたまりません (得 TP が 0 か、命中率が 0 です)' }),
      el('div', { className: 'keys' }, el('span', null, el('i', { className: 'auto' }), '通常攻撃'), el('span', null, el('i'), 'WS'), state.sc.level ? el('span', null, el('i', { className: 'sc' }), '連携') : null));
  }

  function wsPanel(calc, ws) {
    const r = (c) => c.ws.result;
    const only = !!state.firstHit;
    const box = el('input', { type: 'checkbox', checked: only });
    box.addEventListener('change', () => { state.firstHit = box.checked; changed(); });
    const firstBox = el('label', { className: 'first-hit', title: '1 段目がミスした回を、平均から除く (2 段目以降が当たっていても数えない)' }, box, ' 1 段目のミスを除く');
    const meanOf = (c) => (only ? r(c).meanHit : r(c).mean);
    const firstOf = (c) => (only ? r(c).parts.first.hit.mean : r(c).parts.first.mean);
    return el('div', { className: 'panel' },
      el('h3', { className: 'sec-title' }, `WS: ${ws.ja}`, firstBox, help('WS 用のセットで、撃つときの TP (平均) に TP ボーナスを足した TP で計算します。\n平均は、外れた分も入れた 1 回あたりの値です。「1 段目のミスを除く」を入れると、1 段目が当たった回だけの平均になります (1 段目がミスした回は、2 段目以降が当たっていても数えません)。実測のログと比べるときに使います。「時間あたりのダメージ」は変わりません。\n最小は、段数ぶんがすべて当たって複数回攻撃が出ず、乱数が最小のとき。最大は、複数回攻撃が最大まで出て、乱数が最大のとき。')),
      table(calc, [
        { label: only ? '平均 (1 段目が当たったとき)' : '平均', cls: 'big', value: (c) => number(meanOf(c)), number: (c) => meanOf(c), rate: true },
        { label: '最小〜最大', value: (c) => [el('span', { className: 'range', textContent: `${number(r(c).min)} 〜 ${number(r(c).max)}` }), kindMark(c.ws.type, c.ws.typeScale)] },
        { label: '命中率 (1 段目)', value: (c) => [percent(c.ws.main.firstHitRate), capMark(c.ws.main.firstHitRate * 100 >= c.ws.h.main.hitCap)], number: (c) => c.ws.main.firstHitRate, unit: '%' },
        { label: '命中率 (2 段目以降)', value: (c) => [percent(c.ws.main.hitRate), capMark(c.ws.main.hitRate * 100 >= c.ws.h.main.hitCap)], number: (c) => c.ws.main.hitRate, unit: '%' },
        ws.crit && { label: 'クリティカル率', value: (c) => percent(c.ws.crit), number: (c) => c.ws.crit, unit: '%' },
        { label: '1 段目', cls: 'sub', value: (c) => [number(firstOf(c)), range(r(c).parts.first.hit)], number: (c) => firstOf(c) },
        ws.hits > 1 && { label: `2〜${ws.hits} 段目`, cls: 'sub', value: (c) => number(r(c).parts.rest.mean), number: (c) => r(c).parts.rest.mean },
        calc.some((c) => r(c).parts.sub) && { label: 'サブ (もう片方の手)', cls: 'sub', value: (c) => (r(c).parts.sub ? number(r(c).parts.sub.mean) : '—'), number: (c) => (r(c).parts.sub ? r(c).parts.sub.mean : 0) },
        { label: '複数回攻撃の分', cls: 'sub', value: (c) => number(r(c).parts.multi.mean), number: (c) => r(c).parts.multi.mean },
      ]));
  }

  function autoPanel(calc) {
    const a = (c) => c.auto;
    const hit = (c) => a(c).hands[0].hit;
    const ranged = state.mode === 'ranged';
    return el('div', { className: 'panel' },
      el('h3', { className: 'sec-title' }, ranged ? '通常の射撃' : '通常攻撃', help('通常攻撃用のセットで計算します。' + (ranged ? '適正距離で撃つものとし、距離による飛攻・飛命の低下は入れていません。' : '1 ラウンドの平均は、外れた分と複数回攻撃を入れた値です。'))),
      table(calc, [
        { label: ranged ? '1 射の平均' : '1 ラウンドの平均', cls: 'big', value: (c) => number(a(c).round.damage), number: (c) => a(c).round.damage, rate: true },
        { label: '1 発 (当たったとき)', value: (c) => [number(hit(c).mean), range(hit(c)), kindMark(a(c).hands[0].type, a(c).hands[0].typeScale)], number: (c) => hit(c).mean },
        { label: 'クリティカルでないとき', cls: 'sub', value: (c) => [number(hit(c).normal.mean), range(hit(c).normal)], number: (c) => hit(c).normal.mean },
        { label: 'クリティカルのとき', cls: 'sub', value: (c) => [number(hit(c).critical.mean), range(hit(c).critical)], number: (c) => hit(c).critical.mean },
        calc.some((c) => a(c).hands[1]) && { label: 'サブ (もう片方の手) の 1 発', value: (c) => (a(c).hands[1] ? [number(a(c).hands[1].hit.mean), range(a(c).hands[1].hit), kindMark(a(c).hands[1].type, a(c).hands[1].typeScale)] : '—'), number: (c) => (a(c).hands[1] ? a(c).hands[1].hit.mean : 0) },
        calc.some((c) => a(c).kick) && { label: '蹴撃の 1 発', value: (c) => (a(c).kick ? [number(a(c).kick.hit.mean), range(a(c).kick.hit), kindMark(a(c).kick.type, a(c).kick.typeScale)] : '—'), number: (c) => (a(c).kick ? a(c).kick.hit.mean : 0) },
        calc.some((c) => a(c).kick) && { label: '蹴撃の発動率', cls: 'sub', value: (c) => (a(c).kick ? percent(a(c).kick.rate) : '—'), number: (c) => (a(c).kick ? a(c).kick.rate : 0), unit: '%' },
        { label: '命中率', value: (c) => [percent(a(c).hands[0].hitRate), capMark(a(c).hands[0].hitRate * 100 >= a(c).h.main.hitCap)], number: (c) => a(c).hands[0].hitRate, unit: '%' },
        { label: 'クリティカル率', value: (c) => percent(a(c).crit), number: (c) => a(c).crit, unit: '%' },
        !ranged && { label: '1 ラウンドの攻撃回数', value: (c) => fixed2(a(c).round.swings), number: (c) => a(c).round.swings, unit: 'x' },
        { label: '1 発の得 TP', value: (c) => number(a(c).tpHit), number: (c) => a(c).tpHit },
      ]));
  }

  // 攻撃力の上限: 攻撃力をどこまで上げると、ダメージが伸びなくなるか。
  //   当たり始め = 攻防関数の幅の上の端が上限に当たる攻撃力、すべて上限 = 幅がすべて上限になる攻撃力
  function attackPanel(calc, ws) {
    const foe = enemy();
    const ranged = state.mode === 'ranged';
    const perLevel = ranged ? 0.025 : 0.05;
    const gap = Math.max(0, foe.gap || 0) * perLevel;
    const lines = [];
    const add = (what, index, attack, cap, defense) => {
      const def = Math.max(1, defense);
      lines.push({ what, index, attack, cap, def, start: Math.ceil((D.capStart(cap, ranged) + gap) * def), full: Math.ceil((D.capRatio(cap, ranged) + gap) * def) });
    };
    if (ws && ws.kind !== 'magic') calc.forEach((c, i) => add('WS', i, c.ws.main.attack, c.ws.h.main.cap, c.ws.defense));
    calc.forEach((c, i) => add(ranged ? '通常の射撃' : '通常攻撃', i, c.auto.h.main.attack, c.auto.h.main.cap, foe.def));
    if (!lines.length) return null;
    // 棒の長さは、枠の中でそろえる (いちばん大きい値が右端の少し手前)
    const top = Math.max(...lines.map((l) => Math.max(l.full, l.attack))) * 1.1;
    const at = (v) => `${Math.min(100, (v / top) * 100)}%`;
    const body = el('div', { className: 'atk' });
    let last = null;
    for (const l of lines) {
      if (last && last !== l.what) body.append(el('div', { className: 'sep' }));
      last = l.what;
      const state3 = l.attack >= l.full ? 'full' : l.attack >= l.start ? 'part' : 'no';
      const zonePart = el('div', { className: 'zone part' });
      zonePart.style.left = at(l.start); zonePart.style.width = `calc(${at(l.full)} - ${at(l.start)})`;
      const zoneFull = el('div', { className: 'zone full' });
      zoneFull.style.left = at(l.full); zoneFull.style.right = '0';
      const fill = el('div', { className: 'fill ' + state3 });
      fill.style.width = at(l.attack);
      const tick = (cls, v, text) => {
        const line = el('div', { className: 'tick ' + cls });
        line.style.left = at(v);
        const label = el('div', { className: 'lab ' + cls }, text + ' ', el('b', { textContent: number(v) }));
        label.style.left = at(v);
        return [line, label];
      };
      const say = el('div', { className: 'say' }, el('span', { className: 'now', textContent: number(l.attack) }), ` / ${number(l.full)}`,
        el('span', { className: 'tag ' + state3, textContent: state3 === 'full' ? '上限' : state3 === 'part' ? '一部上限' : '上限の手前' }),
        el('small', { textContent: state3 === 'full'
          ? (l.attack > l.full ? `${number(l.attack - l.full)} 余っている (攻撃力を ${Math.floor((1 - l.full / l.attack) * 1000) / 10}% 下げても同じ)` : 'ちょうど上限')
          : state3 === 'part' ? `あと ${number(l.full - l.attack)} で、すべて上限`
          : `あと ${number(l.start - l.attack)} で当たり始め、あと ${number(l.full - l.attack)} で、すべて上限` }));
      body.append(
        el('div', { className: 'what' }, el('b', { textContent: l.what }), calc.length > 1 ? el('span', { className: 'set ' + PAIR_CLASSES[l.index], textContent: PAIR_NAMES[l.index] }) : null,
          `攻防関数の上限 ${fixed2(l.cap)}・敵の防御力 ${number(l.def)}`),
        el('div', { className: 'gauge' }, el('div', { className: 'track' }, zonePart, zoneFull), fill, ...tick('soft', l.start, '当たり始め'), ...tick('hard', l.full, 'すべて上限')),
        say);
    }
    return el('div', { className: 'panel attack-cap' },
      el('h3', null, '攻撃力の上限', help('攻撃力をどこまで上げると、ダメージが伸びなくなるかを見る枠です。\n「すべて上限」は、攻防関数 (固定ダメージに掛かる倍率) の幅がすべて上限になる攻撃力で、これより上げてもダメージは変わりません。\n「当たり始め」は、幅の上の端が上限に当たり始める攻撃力で、ここから先は、上げても伸びが鈍ります。\n敵の防御力は、弱体を入れたあとの値です。WS が防御力を下げる・無視するときは、WS の行だけその値を使います。')),
      body);
  }

  function stepsPanel(calc, ws) {
    const w = (c) => c.ws;
    const a = (c) => c.auto;
    const foe = enemy();
    const mods = ws ? Object.entries(ws.mods).map(([k, v]) => `${k} ${v}%`).join(' + ') : '';
    // セットごとに違う足し分 (ウトゥグリップなどの補正、フォシャなどの潜在能力) を、理由の文に足す
    const perSet = (text) => { const list = calc.map((c) => (c.ws ? text(c.ws) : '')); return list.some(Boolean) ? (list.every((t) => t === list[0]) ? list[0] : list.map((t, i) => (t ? `[${i + 1}] ${t}` : '')).filter(Boolean).join(' ')) : ''; };
    const plusMods = perSet((x) => Object.entries(x.modPlus).map(([k, v]) => `${k} ${v}%`).join(' + ')).replace(/^(.+)$/, '。装備の「ウェポンスキル○○補正」で + $1');
    const plusFtp = perSet((x) => (x.charms.length ? `${x.charms.join('・')} で +${fixed2(x.ftpPlus)}、WS の命中 +${x.charms.length * D.CHARM_ACC}` : '')).replace(/^(.+)$/, '。連携属性が合うので $1');
    const ranged = state.mode === 'ranged';
    const perLevel = ranged ? 0.025 : 0.05;
    // 攻防関数の幅。上限に当たっていれば印を付ける (幅の上だけ当たっているときは「一部上限」)
    const pd = (h, cap) => {
      const p = h.normal.pdif;
      const mark = p.min >= cap - 1e-9 ? capMark(true) : p.max >= cap - 1e-9 ? el('span', { className: 'cap', textContent: '一部上限' }) : null;
      return [mark, `${fixed2(p.min)} 〜 ${fixed2(p.max)}`]; // 印は数字の左。数字の右端を、ほかの行とそろえる
    };
    // 攻防関数がすべて上限に張り付く攻撃力と、そこまでの残り
    const capWhy = '武器種の上限 + 特性「ダメージ上限アップ」に、物理ダメージ上限+ を掛けたもの。' + (ranged ? 'クリティカルは、上限のあとに 1.25 倍' : 'クリティカルは +1.0');
    const needOf = (cap, defense) => Math.ceil((D.capRatio(cap, ranged) + Math.max(0, foe.gap || 0) * perLevel) * Math.max(1, defense));
    // 攻防比の上限: これより上は、攻防関数の幅がすべて上限になって変わらない
    const ratioCell = (ratio, cap) => [ratio >= D.capRatio(cap, ranged) ? capMark(true) : null, fixed2(ratio)];
    const ratioCapRow = (cap) => ({
      label: '攻防比の上限', value: (c) => fixed2(D.capRatio(cap(c), ranged)),
      why: `これより上は、攻防関数の幅がすべて上限になり、ダメージが変わらない。攻防関数の上限 ${ranged ? '× 19 ÷ 20 + 0.15' : '+ 0.375'} (BG-wiki の値。用語辞典の表は「攻防関数上限 + 0.5」)`,
    });
    const needRow = (attack, cap, defense) => ({
      label: '上限に届く攻撃力',
      value: (c) => {
        const need = needOf(cap(c), defense(c));
        return [attack(c) >= need ? capMark(true) : el('span', { className: 'range before', textContent: `あと ${number(need - attack(c))}` }), number(need)];
      },
      why: '攻防比が、攻防比の上限に届く攻撃力。これより上げても変わらない',
    });
    // 用語辞典の言葉でそろえる: 固定ダメージ = 武器の D値 + SV関数
    const fixedRows = (damage, sv, forWs) => [
      { label: '武器の D値', value: (c) => number(damage(c)), why: ranged ? '弓や銃の D値 + 矢弾の D値' : '格闘は、スキルから決まる素手の D値を足したもの' },
      { label: 'SV関数', value: (c) => fixed2(sv(c)), why: `自分の STR − 敵の VIT ${number(foe.vit)} から決まる値。上限は、近接が 8 + D値 ÷ 9、遠隔がその 2 倍` },
      { label: '固定ダメージ', value: (c) => fixed2(damage(c) + sv(c)), why: '武器の D値 + SV関数。これに攻防関数を掛ける' + (forWs ? ' (WS は、修正項目を足してダメージ倍率を掛けてから)' : '') },
    ];
    const rows = [];
    if (ws) {
      rows.push({ head: 'WS (WS 用のセット)' },
        { label: '攻撃力', value: (c) => number(w(c).main.attack), number: (c) => w(c).main.attack, why: ws.atk ? `WS の攻撃力の補正 ×${fixed2(calc[0].ws.attackRate)} を掛けたあと` : state.mode === 'ranged' ? 'スキル + STR + 飛攻' : 'スキル + STR + 攻 (両手武器・格闘はスマイトを掛ける)' },
        { label: '攻防比', value: (c) => ratioCell(w(c).main.ratio, w(c).h.main.cap), why: `攻撃力 ÷ 敵の防御力 ${number(calc[0].ws.defense)}` + (foe.down.def ? ` (弱体で −${Math.round(foe.down.def * 100) / 100}%)` : '') + (foe.gap > 0 ? ` − レベル差 ${foe.gap} × ${state.mode === 'ranged' ? 0.025 : 0.05}` : '') },
        { label: '攻防関数 (クリティカルでないとき)', value: (c) => pd(w(c).result.parts.first.hit, w(c).h.main.cap), why: state.mode === 'ranged' ? '固定ダメージに掛かる倍率。攻防比から決まる幅の中の乱数' : '固定ダメージに掛かる倍率。攻防比から決まる幅の中の乱数で、さらに 1.00〜1.05 を掛ける' },
        { label: '攻防関数の上限', value: (c) => fixed2(w(c).h.main.cap), why: capWhy },
        ratioCapRow((c) => w(c).h.main.cap),
        needRow((c) => w(c).main.attack, (c) => w(c).h.main.cap, (c) => w(c).defense),
        ...fixedRows((c) => w(c).main.damage, (c) => w(c).main.fstr, true),
        calc.some((c) => w(c).kickWs) && { label: '猫足立ち中の蹴り', value: (c) => (w(c).kickWs ? `D値 +${w(c).kickDamage}・攻撃力 +25/256` : '—'), why: '猫足立ち中の双竜脚・闘魂旋風脚は、蹴りの D値 (拳の D値 + 蹴撃攻撃力。猫足立ちの +20 と、ジョブポイントの +20 込み) で計算し、攻撃力が 25/256 上がる。上の D値と攻撃力に入っている' },
        { label: '修正項目', value: (c) => number(w(c).mod), number: (c) => w(c).mod, why: mods + plusMods },
        { label: 'ダメージ倍率', value: (c) => fixed2(w(c).ftp) + (ws.rep ? ' (全段)' : ''), why: `TP で変わる WS の倍率。TP 1000 / 2000 / 3000 で ${ws.ftp.join(' / ')}。間は直線でつなぐ` + plusFtp },
        calc.some((c) => w(c).type && w(c).typeScale !== 1) && { label: '敵の弱点・耐性', value: (c) => (w(c).type ? `${D.TYPE_NAMES[w(c).type]} ${pct(w(c).typeScale)}` : '—'), why: 'WS は、武器種の種類 (斬・突・打) で全段に掛ける。武器ごとの例外は WS には効かない。属性の分には掛けない' },
        calc.some((c) => w(c).front) && { label: 'WS のダメージ +% (全段・別枠)', value: (c) => (w(c).front ? `+${w(c).front}%` : '—'), why: '特性「WSダメージアップ」(竜騎士)' + (calc.some((c) => w(c).traitWs) ? ` +${calc[0].ws.traitWs}%` : '') + '、飛竜のステータスアップ、正正堂堂 (侍。正面から撃つ近接 WS だけ) を足したもの。全段に、装備の「ウェポンスキルのダメージ」とは別に掛ける' },
        { label: 'WS のダメージ +% (1 段目だけ)', value: (c) => `+${w(c).wsd}%`, why: '装備・特性・ギフトの「ウェポンスキルのダメージ」の合計' },
        { label: `${ws.ja} のダメージ +% (全段)`, value: (c) => `+${w(c).bonus}%` + (w(c).hidden ? ` × +${w(c).hidden}%` : ''), why: `装備の「${ws.ja}:ダメージ」と、武器の隠し効果 (レリック +40%、ミシック・エンピリアン +30%)。別々に掛ける` },
        calc.some((c) => w(c).magic) && { label: ws.kind === 'magic' ? '魔法 WS のダメージ' : '属性の分のダメージ', value: (c) => (w(c).magic ? number(w(c).magic.extra) : '—'), number: (c) => (w(c).magic ? w(c).magic.extra : 0),
          why: ws.kind === 'magic' ? `(武器の基本の値 ${calc[0].ws.magic ? calc[0].ws.magic.base : ''} + 修正項目) × ダメージ倍率 + 系統係数 + 魔法ダメージ、に魔攻 ÷ 魔防などを掛ける` : '物理の分 × 属性の倍率 + 魔法ダメージ、に魔攻 ÷ 魔防などを掛ける' },
        calc.some((c) => w(c).magic) && { label: '魔攻 / 魔法ダメージ / 系統係数', value: (c) => (w(c).magic ? `${w(c).magic.magicAttack} / ${w(c).magic.magicDamage} / ${w(c).magic.ds != null ? fixed2(w(c).magic.ds) : '—'}` : '—'), why: `敵の魔防 ${foe.mdef}、被魔法ダメージ ×${fixed2(foe.mtaken)}` + (ws.kind === 'hybrid' ? `。属性の倍率は TP で ${ws.mftp.join(' / ')}` : '') },
        { label: '複数回攻撃を入れた攻撃回数', value: (c) => fixed2(w(c).result.attempts), why: `${ws.hits} 段` + (calc[0].ws.sub ? (calc[0].ws.h.kind.kind === 'h2h' ? ' (左手の 1 発を含む)' : ' + サブの 1 発') : '') + '。全部で 8 回まで' });
    }
    rows.push({ head: '通常攻撃 (通常攻撃用のセット)' },
      { label: '攻撃力', value: (c) => number(a(c).h.main.attack), number: (c) => a(c).h.main.attack, why: 'スキル + STR + 攻 (両手武器・格闘はスマイトを掛ける)' },
      { label: '攻防比', value: (c) => ratioCell(a(c).hands[0].ratio, a(c).h.main.cap), why: `攻撃力 ÷ 敵の防御力 ${number(foe.def)}` },
      { label: '攻防関数 (クリティカルでないとき)', value: (c) => pd(a(c).hands[0].hit, a(c).h.main.cap), why: ranged ? '固定ダメージに掛かる倍率。攻防比から決まる幅の中の乱数' : '固定ダメージに掛かる倍率。攻防比から決まる幅の中の乱数で、さらに 1.00〜1.05 を掛ける' },
      { label: '攻防関数の上限', value: (c) => fixed2(a(c).h.main.cap), why: capWhy },
      ratioCapRow((c) => a(c).h.main.cap),
      needRow((c) => a(c).h.main.attack, (c) => a(c).h.main.cap, () => foe.def),
      ...fixedRows((c) => a(c).hands[0].hand.damage, (c) => a(c).hands[0].fstr),
      calc.some((c) => [...a(c).hands, a(c).kick].some((x) => x && x.typeScale !== 1)) && { label: '敵の弱点・耐性', value: (c) => a(c).hands.map((x, i) => `${a(c).hands.length > 1 ? (a(c).h.kind.kind === 'h2h' ? ['右 ', '左 '][i] : ['メイン ', 'サブ '][i]) : ''}${D.TYPE_NAMES[x.type]} ${pct(x.typeScale)}`).join(' / '), why: '手ごとに、武器の種類 (斬・突・打) で掛ける。被物理ダメージと同じところで掛かる。蹴撃は拳と同じ種類' },
      { label: '命中', value: (c) => number(a(c).h.main.accuracy), number: (c) => a(c).h.main.accuracy, why: `敵の回避 ${number(foe.eva)}。差 2 ごとに命中率 1%` },
      { label: 'スキル', value: (c) => `${a(c).h.kind.ja} ${number(a(c).h.main.skill)}`, why: 'ジョブの上限 + マスターレベル + 装備・メリポ' },
      { label: 'STR / DEX / AGI', value: (c) => `${number(a(c).h.total('STR'))} / ${number(a(c).h.total('DEX'))} / ${number(a(c).h.total('AGI'))}`, why: `敵の VIT ${number(foe.vit)}、AGI ${number(foe.agi)}` },
      state.mode === 'ranged'
        ? { label: 'トゥルーショット', value: (c) => `×${fixed2(a(c).trueShot)}`, why: '適正距離で撃ったときのダメージ+。通常の射撃に掛けている' }
        : { label: 'ダブル / トリプル / クワッド', value: (c) => `${a(c).h.multi.doubleAttack}% / ${a(c).h.multi.tripleAttack}% / ${a(c).h.multi.quadAttack}%`, why: '装備 + 特性・ギフト・メリポ + 支援' },
      { label: 'クリティカルヒットダメージ', value: (c) => `+${a(c).h.critDamage}%`, why: '+100% まで' },
      { label: '攻撃力の %', value: (c) => `+${Math.round(a(c).h.main.pct * 1000) / 10}%`, why: 'スマイト・バーサク・カオスロール・フューリーなど。足し合わせてから 1 回だけ掛ける' },
      { label: '入っている支援・アビリティ', value: (c) => c.c.autoBuilt.buffs.names.join('、') || 'なし', why: 'アビリティは、そのセットのジョブ・サポで使えるものだけが入る' },
      { label: '武器の効果', value: (c) => a(c).fx.notes.join(' / ') || 'なし', why: 'アフターマスの段階は、上の「アフターマス」で選ぶ' });
    const details = el('details', { className: 'steps', open: true }, el('summary', { textContent: '計算の途中の値' }), table(calc, rows, '計算のしかた'));
    return el('div', { className: 'panel' }, details);
  }

  Object.assign(app, { render });
})(window.VanaDamagePage);
