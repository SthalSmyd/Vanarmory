// 「ダメージ」の画面 — 条件の欄: セット、敵を選ぶ欄、支援・弱体、手で足す値。
(function (app) {
  'use strict';

  const {
    $, BUFFS, buffsFor, changed, D, data, db, el, ENEMIES, ENEMY_FIELDS, help, LEVELS, optionOf, P, PAIR_CLASSES, PAIR_NAMES, S, sourceOf,
    state, store, ui } = app;

  // ---- 画面 ----
  const setOptions = () => [
    { value: 'fixed', label: '固定中の装備 (セットを組む)' },
    ...P.character(store).sets.map((s) => ({ value: s.id, label: s.name })),
  ];
  function renderPairs() {
    const options = setOptions();
    const select = (value, onChange, extra) => {
      const node = el('select', null, ...[...(extra || []), ...options].map((o) => el('option', { value: o.value, textContent: o.label })));
      node.value = value;
      node.addEventListener('change', () => onChange(node.value));
      return node;
    };
    const boxes = state.pairs.map((pair, index) => {
      const source = sourceOf(pair.auto);
      const other = pair.ws === 'same' ? null : sourceOf(pair.ws);
      const remove = index > 0 && el('button', { type: 'button', textContent: '外す' });
      if (remove) remove.addEventListener('click', () => { state.pairs.splice(index, 1); changed(); });
      const differs = source && other && (other.who.job !== source.who.job || other.who.sub !== source.who.sub || (other.who.food || '') !== (source.who.food || ''));
      return el('div', { className: 'pair ' + PAIR_CLASSES[index] },
        el('div', { className: 'pair-head' }, el('span', { className: 'nb', textContent: PAIR_NAMES[index] }), remove),
        el('label', { className: 'field' }, '通常攻撃用 ', select(pair.auto, (v) => { pair.auto = v; changed(); })),
        el('label', { className: 'field' }, 'WS 用 ', select(pair.ws, (v) => { pair.ws = v; changed(); }, [{ value: 'same', label: '通常攻撃用と同じ' }])),
        el('div', { className: 'who' }, source ? el('b', { textContent: S.whoText ? S.whoText(source.who) : whoText(source.who) }) : 'セットを選んでください'),
        differs && el('div', { className: 'who warn', textContent: `WS 用のセットは「${whoText(other.who)}」で保存されています。通常攻撃用のジョブ・サポ・食事で計算します` }));
    });
    if (state.pairs.length < 3) {
      const add = el('button', { type: 'button', textContent: '＋ 比較を足す' });
      add.addEventListener('click', () => { state.pairs.push(Object.assign({}, state.pairs[state.pairs.length - 1])); changed(); });
      boxes.push(el('div', { className: 'pair empty' }, add));
    }
    $('pairs').replaceChildren(...boxes);
  }
  function whoText(who) {
    const job = data.jobs.find((j) => j.id === who.job);
    const sub = data.jobs.find((j) => j.id === who.sub);
    return `${job ? job.ja : '?'} 99` + (sub ? ` / ${sub.ja} ${who.subLevel}` : '') + (who.food ? `・${who.food}` : '・食事なし');
  }

  // ---- 敵を選ぶ欄 ----
  // 探す言葉は、ひらがなをカタカナに、全角の英数字を半角にそろえて比べる。空白で区切ると、すべてを含むもの
  const plain = (text) => text.normalize('NFKC').toLowerCase().replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 96));
  const findWords = () => plain(ui.enemyFind).split(/\s+/).filter(Boolean);
  const enemyMatches = () => {
    const [low, high] = state.range ? state.range.split('-').map(Number) : [0, 999];
    const words = findWords();
    return ENEMIES.filter((e) => e.lv >= low && e.lv <= high && (state.enemyStd || !e.std || e.id === state.enemy)
      && words.every((w) => plain(`${e.ja} ${e.where} ${e.group} ${e.family} lv${e.lv}`).includes(w)));
  };
  // 探す言葉に合ったところに色を付ける
  function marked(text) {
    const flat = plain(text);
    if (flat.length !== text.length) return [text];
    const hit = findWords().map((w) => [flat.indexOf(w), w.length]).filter(([i]) => i >= 0).sort((a, b) => a[0] - b[0])[0];
    return hit ? [text.slice(0, hit[0]), el('mark', { textContent: text.slice(hit[0], hit[0] + hit[1]) }), text.slice(hit[0] + hit[1])] : [text];
  }
  function pickEnemy(id) {
    state.enemy = id;
    const found = ENEMIES.find((e) => e.id === state.enemy);
    if (found) Object.assign(state.values, found.values);
    $('enemy-picker').hidden = true;
    changed();
  }
  function renderPicker() {
    const view = state.enemyView === 'where' ? 'where' : 'lv';
    for (const b of $('enemy-view').children) b.classList.toggle('on', b.dataset.view === view);
    $('enemy-merge').checked = !!state.enemyMerge;
    $('enemy-std').checked = !!state.enemyStd;
    $('enemy-range').value = state.range || '';
    const shown = enemyMatches();
    // 場所・コンテンツごと: 場所の中でいちばん低いレベルの順に、場所を並べる
    const first = new Map();
    for (const e of shown) first.set(e.where, Math.min(first.has(e.where) ? first.get(e.where) : 999, e.lv));
    shown.sort(view === 'where' ? (a, b) => first.get(a.where) - first.get(b.where) || a.where.localeCompare(b.where, 'ja') || a.lv - b.lv : (a, b) => a.lv - b.lv);
    $('enemy-count').textContent = `${shown.length} 体`;
    // まとめる: レベルと値がすべて同じ敵を 1 行に (場所・コンテンツごとのときは、同じ場所の中だけ)
    let lines = shown.map((e) => [e]);
    if (state.enemyMerge) {
      const by = new Map();
      for (const e of shown) {
        const key = e.std ? e.id : e.same + (view === 'where' ? '|' + e.where : '');
        if (!by.has(key)) by.set(key, []);
        by.get(key).push(e);
      }
      lines = [...by.values()];
    }
    const number0 = (v, est) => [v.toLocaleString(), est ? el('span', { className: 'est', textContent: '目安' }) : null];
    const out = [];
    let last = null;
    for (const line of lines) {
      const e = line[0];
      if (view === 'where' && e.where !== last) {
        last = e.where;
        out.push(el('tr', { className: 'place' }, el('td', { colSpan: 6 }, e.where || 'そのほか', el('span', { textContent: `${shown.filter((x) => x.where === e.where).length} 体` }))));
      }
      const names = el('td', { className: 'name' });
      line.forEach((x, i) => names.append(i ? el('span', { className: 'sep', textContent: ' / ' }) : '', el('b', null, ...marked(x.ja))));
      const uniq = (list) => [...new Set(list.filter(Boolean))].join(' / ');
      const row = el('tr', { className: 'pickable' + (line.some((x) => x.id === state.enemy) ? ' on' : '') },
        el('td', { className: 'lv', textContent: 'Lv' + e.lv }), names,
        el('td', { className: 'where' }, ...marked(uniq(line.map((x) => x.where)))),
        el('td', { className: 'fam' }, ...marked(uniq(line.map((x) => x.family))), ...kindsOf(e.values).map((k) => el('span', { className: 'kind ' + (k.value > 100 ? 'weak' : 'hard'), textContent: `${k.name} ${k.value}` }))),
        el('td', { className: 'n' }, ...number0(e.values.def, e.est.includes('def'))),
        el('td', { className: 'n' }, ...number0(e.values.eva, e.table || e.guess)));
      row.addEventListener('click', () => pickEnemy(e.id));
      out.push(row);
    }
    if (!out.length) out.push(el('tr', null, el('td', { colSpan: 6, className: 'none', textContent: '合う敵がありません。' })));
    $('enemy-rows').replaceChildren(...out);
  }
  function placePicker() {
    const box = $('enemy-pick').getBoundingClientRect();
    const panel = $('enemy-picker');
    panel.style.top = `${box.bottom + window.scrollY + 4}px`;
    panel.style.left = `${Math.max(8, Math.min(box.left + window.scrollX, window.scrollX + document.documentElement.clientWidth - panel.offsetWidth - 8))}px`;
  }
  function renderEnemy() {
    const current = ENEMIES.find((e) => e.id === state.enemy);
    $('enemy-pick').replaceChildren(...(current
      ? [el('span', { className: 'lv', textContent: 'Lv' + current.lv }), el('b', { textContent: current.ja }), el('span', { className: 'where', textContent: [current.where, current.family].filter(Boolean).join('・') })]
      : [el('span', { className: 'where', textContent: `自分で入れた値 (一覧 ${ENEMIES.filter((e) => !e.std).length} 体から選ぶ)` })]),
      el('span', { className: 'open', textContent: '変える ▾' }));
    if (!$('enemy-picker').hidden) renderPicker();
    const fieldOf = (f) => {
      const value = state.values[f.id] == null ? f.value : state.values[f.id];
      const input = el('input', { className: 'input narrow' + (f.kind && value > 100 ? ' weak' : f.kind && value < 100 ? ' hard' : ''), type: 'number', value, title: f.title || '' });
      if (f.kind) { input.min = 0; input.step = 12.5; }
      input.addEventListener('change', () => { state.values[f.id] = Number(input.value) || 0; state.enemy = ''; changed(); });
      return el('label', { className: 'field', title: f.title || '' }, f.label + ' ', input, f.unit ? ' ' + f.unit : null);
    };
    // 斬・突・打は、ひとまとまりにして並べる
    const cells = [];
    for (const f of ENEMY_FIELDS) {
      if (!f.kind) cells.push(fieldOf(f));
      else if (cells.length && cells[cells.length - 1].className === 'kinds') cells[cells.length - 1].append(fieldOf(f));
      else cells.push(el('span', { className: 'kinds', title: '敵の、斬・突・打への弱点と耐性。100 が等倍、125 が弱点 (1.25 倍)、50 が半減' }, fieldOf(f)));
    }
    $('enemy-values').replaceChildren(...cells);
    const picked = ENEMIES.find((e) => e.id === state.enemy);
    const LABEL = { def: '防御力', vit: 'VIT', agi: 'AGI' };
    const about = !picked ? '' : picked.guess ? `選んだ敵: ${picked.note}。\n` : `選んだ敵: 回避は${picked.table ? '、レベルから必要命中の表を引いた値 (必要命中 − 40)' : '検証値'}。`
      + (picked.est.length ? `${picked.est.map((k) => LABEL[k]).join('・')}は、検証値が無いので、Apex モンスターの値をレベルに当てはめた目安です。` : '防御力なども検証値です。')
      + (picked.note ? picked.note + '。' : '') + '\n';
    const kindWords = picked ? kindsOf(picked.values) : [];
    const kindSay = kindWords.length ? `${picked.family}: ${kindWords.map((k) => `${k.name} ${k.value}%`).join('・')}` + (picked.kindNote ? ` (${picked.kindNote})` : '') : '';
    $('enemy-note').replaceChildren(picked && picked.est.length ? el('span', { textContent: '目安の値あり' }) : '', kindSay ? el('span', { className: 'kind-say', textContent: kindSay }) : '', help(about + '斬・突・打は、種族ごとの弱点・耐性 (100 が等倍)。資料に載っていない種族は 100 です。\n' + '一覧から選ぶと値が入り、あとから手で直せます。\nレベル差は、レベル差の補正がある場所のときだけ入れます (新しいコンテンツの多くは補正が無いので 0)。'));
  }

  // 敵の値のうち、等倍でない 斬・突・打
  function kindsOf(values) {
    return ['slash', 'pierce', 'blunt'].filter((k) => values[k] != null && values[k] !== 100).map((k) => ({ type: k, name: D.TYPE_NAMES[k], value: values[k] }));
  }

  // 支援・弱体・アビリティの札。押すと入・切、入のときは段階を選べる
  function renderBuffs() {
    const chip = (buff, usable) => {
      const on = buff.id in state.buffs;
      const values = (e) => [e.atk && `攻 +${e.atk}%`, e.ratk && `飛攻 +${e.ratk}%`, e.mh && `魔法のヘイスト ${e.mh}%`, e.jh && `アビリティのヘイスト ${e.jh}%`, e.def && `敵の防御力 −${e.def}%`, e.eva && `敵の回避 −${e.eva}`, e.vel && `狙う時間 −${e.vel}%`, e.shots && `発数 +${e.shots}`,
        ...Object.entries(e.s || {}).map(([k, v]) => `${k} +${v}`)].filter(Boolean).join('、');
      const e = buff.group === 'アビリティ' ? usable : optionOf(buff);
      const button = el('button', { type: 'button', className: 'toggle' + (on ? ' on' : ''), title: [values(e), buff.note].filter(Boolean).join('\n') }, buff.ja);
      button.addEventListener('click', () => {
        if (on) delete state.buffs[buff.id];
        else {
          // 同じ種類 (ディアとディアII など) は、どれか 1 つだけ
          if (buff.x) for (const other of BUFFS) if (other.x === buff.x) delete state.buffs[other.id];
          state.buffs[buff.id] = 0;
        }
        changed();
      });
      if (!on || buff.by || buff.options.length < 2) return [button];
      const select = el('select', { title: '段階' }, ...buff.options.map((o, i) => el('option', { value: i, textContent: o.label })));
      select.value = String(Math.min(state.buffs[buff.id], buff.options.length - 1));
      select.addEventListener('change', () => { state.buffs[buff.id] = Number(select.value); changed(); });
      return [button, select];
    };
    // 段階をまとめて選ぶ欄 (歌の楽器、ロールの出目、風水魔法+)
    const level = (name) => {
      if (!LEVELS[name]) return null;
      const select = el('select', { title: `${name}の段階 (${name}のすべてに効く)` }, ...LEVELS[name].map((label, i) => el('option', { value: i, textContent: label })));
      select.value = String(state.levels[name] || 0);
      select.addEventListener('change', () => { state.levels[name] = Number(select.value); changed(); });
      return select;
    };
    const group = (name, bare) => el('div', { className: 'group' }, bare ? null : el('b', { textContent: name }), bare ? null : level(name), ...BUFFS.filter((b) => b.group === name).flatMap((b) => chip(b)));
    $('buffs').replaceChildren(...['歌', 'ロール', '風水', '魔法'].map((name) => group(name)));
    $('debuffs').replaceChildren(group('弱体', true));
    // アビリティは、基準のセットのジョブ・サポで使えるものだけ並べる
    const source = sourceOf(state.pairs[0].auto);
    const who = source && source.who;
    const usable = BUFFS.filter((b) => b.group === 'アビリティ').map((b) => [b, !who ? null : who.job === b.job ? b.options[0] : who.sub === b.job ? b.sub : null]).filter(([, e]) => e);
    // 入れたものの効果の合計 (基準のセットのジョブ・サポで)
    const sum = buffsFor(who, source && S.getItem(source.equip.main));
    const pct = (v) => Math.round(v * 100) / 100;
    const parts = [
      ...[...sum.flat].map(([i, v]) => `${data.stats[i].k} +${pct(v)}`),
      sum.atk && `攻 +${pct(sum.atk)}%`, sum.ratk !== sum.atk && sum.ratk && `飛攻 +${pct(sum.ratk)}%`,
      sum.mh && `魔法のヘイスト ${pct(Math.min(43.75, sum.mh + (Number(state.haste.magic) || 0)))}%`, sum.jh && `アビリティのヘイスト ${pct(Math.min(25, sum.jh + (Number(state.haste.ability) || 0)))}%`,
      sum.def && `敵の防御力 −${pct(sum.def)}%`, sum.eva && `敵の回避 −${sum.eva}`, sum.ws && `近接 WS のダメージ +${pct(sum.ws)}% (全段・別枠)`, sum.wsAll && `WS のダメージ +${pct(sum.wsAll)}% (全段・別枠)`, sum.vel && `狙う時間 −${sum.vel}%`, sum.shots && `発数 +${sum.shots}`,
    ].filter(Boolean);
    $('buff-sum').textContent = parts.length ? '効果の合計: ' + parts.join('、') : '';
    $('abilities').replaceChildren(...(usable.length ? [el('div', { className: 'group' }, ...usable.flatMap(([b, e]) => chip(b, e)))] : [el('span', { className: 'field', textContent: who ? 'このジョブ・サポで選べるアビリティはありません' : '' })]));
  }

  function renderManual() {
    const rows = state.manual.map((m, index) => {
      const input = el('input', { className: 'input narrow', type: 'number', value: m.v });
      input.addEventListener('change', () => { m.v = Number(input.value) || 0; changed(); });
      const remove = el('button', { type: 'button', textContent: '×', title: '外す' });
      remove.addEventListener('click', () => { state.manual.splice(index, 1); changed(); });
      return el('span', { className: 'one' }, m.k + ' ', input, remove);
    });
    const name = el('input', { className: 'input', type: 'text', placeholder: 'ステータスの名前 (攻、命中、STR、ダブルアタック…)', size: 30 });
    name.setAttribute('list', 'stat-names');
    const add = el('button', { type: 'button', className: 'add-pair', textContent: '＋ 数値で足す' });
    const push = () => {
      const key = name.value.trim();
      if (!db.statByKey.has(key)) { name.setCustomValidity('その名前のステータスはありません'); name.reportValidity(); return; }
      if (!state.manual.some((m) => m.k === key)) state.manual.push({ k: key, v: 0 });
      changed();
    };
    add.addEventListener('click', push);
    name.addEventListener('input', () => name.setCustomValidity(''));
    name.addEventListener('keydown', (event) => { if (event.key === 'Enter') push(); });
    const hasteInput = (key, label, title) => {
      const input = el('input', { className: 'input narrow', type: 'number', min: 0, step: 'any', value: state.haste[key] });
      input.addEventListener('change', () => { state.haste[key] = Math.max(0, Number(input.value) || 0); changed(); });
      return el('label', { className: 'field', title }, label + ' ', input, ' %');
    };
    $('manual').replaceChildren(
      hasteInput('magic', '魔法のヘイスト', 'ヘイストやマーチなど、魔法と歌のヘイストの合計 (43.75% まで)'),
      hasteInput('ability', 'アビリティのヘイスト', 'ヘイストサンバや八双など、アビリティのヘイストの合計 (25% まで)'),
      ...rows, name, add);
  }

  // 表を作る。columns: 組ごとの計算結果、rows: [{ label, cls, value(c) → 表示, number(c) → 差を出す値, unit }]

  Object.assign(app, { placePicker, renderBuffs, renderEnemy, renderManual, renderPairs, renderPicker });
})(window.VanaDamagePage);
