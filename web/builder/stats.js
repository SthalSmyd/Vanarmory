// 「セットを組む」の画面 — セットのステータス: 合計、攻撃・命中、得TP・振り数、ステータスの一覧。
(function (app) {
  'use strict';

  const {
    beyond, capOf, CATEGORY_ORDER, categoryOf, changed, combatValues, contextFor, currentWho, data, db, el, getItem, listedOrder, outsideFor,
    ownedReset, P, sheetValues, signed, state, store, totalOf, TP_KINDS, tpSetup, withBare } = app;

  let restOpen = false; // 候補の「そのほかのステータス」を開いているか

  // ---- セットのステータス ----
  // ゲーム内のステータス画面のように、素の値 (白) と、装備などで増える分 (緑) を分けて出す。
  // 素の値は、種族・ジョブ・サポートジョブ・マスターレベルで決まる分に、ジョブ特性とメリポの分を足したもの
  // (ゲーム内でも、メリポや HPmax アップは白い数字に入る)。緑は装備・食事・手入力の分
  const { SHEET_KEYS } = window.VanaSets;
  const ATTACK_KEYS = ['攻', '命中', '飛攻', '飛命'];
  const number = (v) => v.toLocaleString('ja-JP');
  const plus = (v, unit) => (v < 0 ? '' : '+') + number(v) + (unit || '');

  // 左の枠: HP・MP・STR〜CHR を「素の値 +増える分 合計」で並べる
  function statSheet(set, context) {
    const { job, sub, values } = sheetValues(set, context);
    const rows = SHEET_KEYS.map((key) => {
      const v = values[key];
      return el('tr', { className: key === 'STR' ? 'gap' : '', title: `種族・ジョブ・サポ・マスターレベル ${number(v.base)} / 特性・メリポ ${plus(v.extra)} / 装備・食事など ${plus(v.green)}` },
        el('td', { className: 'k', textContent: key }),
        el('td', { className: 'base', textContent: number(v.white) }),
        el('td', { className: 'plus' + (v.green < 0 ? ' minus' : ''), textContent: plus(v.green) }),
        el('td', { className: 'total', textContent: number(v.white + v.green) }));
    });
    const raceName = data.base.races[context.race] ? data.base.races[context.race].ja : '';
    return el('div', { className: 'sheet' },
      el('div', { className: 'who' }, `${job.ja} 99` + (sub ? ` / ${sub.ja} ${context.subLevel}` : ''),
        el('span', { textContent: `${raceName}・マスターレベル ${context.ml}` })),
      el('table', null, ...rows));
  }

  // 攻撃・命中 (メインの武器) と、飛攻・飛命 (レンジの武器、無ければ矢弾) の計算。
  // 武器が決まっていないと計算できないので null を返す。white は装備なしの値、total は装備込みの値
  // セットの中での、ステータスの値。合計値 (命中 (合計) など) は、武器から計算した値 (武器が無ければ 0)
  function valueAt(set, stat, context) {
    if (!stat.total) return set.totals.get(stat.i) || 0;
    const computed = combatValues(set, context, stat.total.ranged);
    return computed ? computed[stat.total.field].total : 0;
  }
  const showValue = (stat, value) => (stat.total ? number(value) : signed(value, stat.u));

  // 合計値の目標を、探すときの目標に直す。固定した装備だけの合計値 (now) から、あといくつ要るかを出し、
  // 自動で選ぶ装備の 命中・DEX・スキル などを重み付きで足した値が、それ以上になるようにする。
  //   命中 = スキルからの換算 + DEX × 0.75 (切り捨て) + 命中。スキル 1 あたりは 0.9 (スキル 600 未満なら少なめに 0.8 と見る)
  //   攻撃 = (8 + スキル + STR (格闘は × 0.75) + 攻) × スマイト
  // 切り捨てで足りなくならないように、端数の分 (命中は 1.75、格闘の攻撃は 0.75) を多めに求める
  function totalTarget(stat, goal) {
    const { flat, ranged, field } = stat.total;
    if (!state.job) return { error: `「${stat.k}」の目標は、ジョブを選ぶと使えます。` };
    const equip = fixedEquip();
    const who = currentWho();
    const set = Object.assign({ equip }, window.VanaSolver.totalsOf(equip, outsideFor(who).base, data.sets));
    const now = combatValues(set, contextFor(who), ranged);
    if (!now) return { error: `「${stat.k}」の目標は、${ranged ? 'レンジ' : 'メイン'}の武器を固定すると使えます。` };
    const index = (key) => db.statByKey.get(key).i;
    const skill = db.statByKey.get(now.kind.ja + 'スキル');
    let mix;
    let need;
    if (field === 'accuracy') {
      mix = [[index(flat), 20], [index(ranged ? 'AGI' : 'DEX'), 15]];
      if (skill) mix.push([skill.i, now.skill >= 600 ? 18 : 16]);
      need = Math.ceil(20 * (goal - now.accuracy.total + 1.75) - 1e-9);
    } else {
      const h2h = now.kind.kind === 'h2h';
      mix = [[index(flat), 4], [index('STR'), h2h ? 3 : 4]];
      if (skill) mix.push([skill.i, 4]);
      const raw = Math.ceil((goal * 256) / (256 + (now.smite || 0)) - 1e-9); // スマイトを掛ける前に要る値
      need = Math.ceil(4 * (raw - now.rawAttack + (h2h ? 0.75 : 0)) - 1e-9);
    }
    // 探す側は、装備以外の分と固定した装備の分も同じ重みで数えるので、その分を目標に足しておく
    return { mix, goal: need + window.VanaSolver.valueOf({ mix }, (i) => set.totals.get(i)), now: now[field].total, kind: now.kind };
  }

  // 下の枠: 攻撃・命中・飛攻・飛命。武器を固定していれば「装備なしの値 +増える分 合計」、
  // 固定していなければ、装備などで増える分だけを出す
  function attackTiles(set, req, context) {
    const melee = combatValues(set, context, false);
    const ranged = combatValues(set, context, true);
    const tiles = [['攻', '攻撃', melee, 'attack'], ['命中', '命中', melee, 'accuracy']];
    if (ranged) tiles.push(['飛攻', '飛攻', ranged, 'attack'], ['飛命', '飛命', ranged, 'accuracy']);
    return el('div', { className: 'tiles' }, ...tiles.map(([key, label, computed, field]) => {
      const stat = db.statByKey.get(key);
      const flat = set.totals.get(stat.i) || 0;
      const other = req.base[stat.i] || 0;
      const detail = `装備の${key} ${plus(flat - other)} / 装備以外の${key} ${plus(other)}`;
      if (!computed) {
        return el('div', { className: 'tile off', title: `${detail}\nメインの武器を固定すると、合計を計算します` },
          el('div', { className: 'k', textContent: `${label} (増える分)` }),
          el('div', { className: 'v' }, el('span', { className: 'sum plus', textContent: plus(flat) })));
      }
      const v = computed[field];
      const smiteNote = field === 'attack' && computed.smite ? `\nスマイト: 攻撃力 +${computed.smite}/256 (約 ${((computed.smite / 256) * 100).toFixed(1)}%)` : '';
      return el('div', { className: 'tile', title: `${computed.kind.ja}スキル ${number(computed.skill)} (ジョブの上限・マスターレベル・メリポ・装備の合計)\n${detail}${smiteNote}` },
        el('div', { className: 'k', textContent: `${label} (${computed.kind.ja})` }),
        el('div', { className: 'v' },
          el('span', { className: 'base', textContent: number(v.white) }),
          el('span', { className: 'plus', textContent: plus(v.total - v.white) }),
          el('span', { className: 'sum', textContent: number(v.total) })));
    }));
  }

  // ---- 得TP・振り数 ----
  const TP = window.VanaTP;
  // セットの得TP と振り数。計算できなければ null
  function tpValues(kindId, set, context) {
    const setup = tpSetup(kindId, set.equip, set.totals, context);
    if (!setup) return null;
    const setting = state.tp[kindId];
    const storeTp = totalOf(set.totals, 'ストアTP');
    const hit = TP.perHit(setup.delay, storeTp);
    const start = TP.afterWs(setting, hit);
    const swings = TP.swings(start, hit);
    const perRound = kindId === 'ranged' ? 1 : TP.hitsPerRound({
      doubleAttack: totalOf(set.totals, 'ダブルアタック'), tripleAttack: totalOf(set.totals, 'トリプルアタック'), quadAttack: totalOf(set.totals, 'クワッドアタック'), hands: setup.hands,
    });
    // 1 振り減らすのに要るストアTP
    const next = swings > 1 && Number.isFinite(swings) ? TP.storeTpFor(setup.delay, setting, swings - 1) : null;
    return { setup, setting, storeTp, hit, start, swings, perRound, rounds: TP.rounds(start, hit, perRound), next, ladder: TP.ladder(start, hit) };
  }

  // 固定した武器での、1 発ぶんの隔と手数 (近接・遠隔)。武器を固定していない側は null
  // 固定している装備 (素手の分を入れた形)
  function fixedEquip() {
    const equip = {};
    for (const [slot, id] of Object.entries(state.fixed)) if (getItem(id)) equip[slot] = getItem(id);
    return withBare(equip);
  }
  function fixedSetups() {
    const equip = fixedEquip();
    const who = currentWho();
    const totals = window.VanaSolver.totalsOf(equip, outsideFor(who).base, data.sets).totals;
    const context = contextFor(who);
    return Object.fromEntries(TP_KINDS.map((kind) => [kind.id, tpSetup(kind.id, equip, totals, context)]));
  }
  // 振り数の目標を、必要なストアTP に直す。隔が要るので、固定した武器で計算する。
  // 二刀流やマーシャルアーツは、装備以外の分と固定した装備の分だけを見る (自動で選ぶ装備の分は入らない)
  function swingTargets() {
    const out = [];
    const setups = fixedSetups();
    for (const kind of TP_KINDS) {
      const setting = state.tp[kind.id];
      if (setting.goal == null) continue;
      const setup = setups[kind.id];
      if (!setup) {
        out.push({ kind, error: kind.id === 'ranged' ? 'レンジ (と矢弾) の武器を固定すると計算できます' : 'メインの武器を固定すると計算できます' });
        continue;
      }
      const need = TP.storeTpFor(setup.delay, setting, setting.goal);
      if (need == null) {
        out.push({ kind, error: `${setting.goal} 振りには、ストアTP をいくら積んでも届きません (${setup.label})` });
        continue;
      }
      const hit = TP.perHit(setup.delay, need);
      const wsText = setting.mode === 'hits' ? `${setting.hits} 段の WS (WS後TP ${TP.afterWs(setting, hit)})` : `WS後TP ${setting.value || 0}`;
      out.push({ kind, n: setting.goal, setup, need, hit, wsText });
    }
    return out;
  }

  // 候補のカードに出す枠。武器が決まっている側だけ
  function tpBoxes(set, context) {
    const boxes = [];
    for (const kind of TP_KINDS) {
      const v = tpValues(kind.id, set, context);
      if (!v) continue;
      const reachable = Number.isFinite(v.swings);
      const pair = (k, value, note) => el('span', null, k, el('b', { textContent: value }), note || null);
      const steps = el('div', { className: 'steps' });
      v.ladder.forEach((tp, index) => {
        if (index) steps.append(el('em', { textContent: '›' }));
        steps.append(el('span', { className: tp >= 1000 ? 'hit' : '', textContent: tp, title: index ? `${index} 振り後` : 'WS後' }));
      });
      boxes.push(el('div', { className: 'tpbox' },
        el('div', { className: 'k', textContent: `${kind.label}の TP・${v.setup.label}` }),
        el('div', { className: 'head' },
          el('span', { className: 'swings' }, reachable ? String(v.swings) : '—', el('small', { textContent: ' 振り' })),
          el('span', { className: 'avg', textContent: kind.id === 'ranged' ? '1 回 1 発で数える'
            : reachable ? `平均 ${v.rounds.toFixed(1)} ラウンド (1 ラウンド ${v.perRound.toFixed(2)} 回)` : '',
            title: 'ダブルアタック・トリプルアタック・クワッドアタックを入れた、平均の攻撃ラウンド数 (命中 100% として)。二刀流・格闘は左右で 2 回ぶん' })),
        el('div', { className: 'kv' },
          pair('ストアTP', signed(v.storeTp)),
          pair(`1 ${kind.hit}の得TP`, String(v.hit)),
          pair('WS後TP', String(v.start), v.setting.mode === 'hits' ? ` (${v.setting.hits} 段の WS)` : ' (入力)'),
          v.next != null ? pair(`${v.swings - 1} 振りにするには`, `ストアTP ${signed(v.next)}`, ` (あと ${signed(v.next - v.storeTp)})`) : null),
        steps));
    }
    return boxes.length ? el('div', { className: 'tp' }, ...boxes) : null;
  }

  // そのほかのステータス。分類ごとに、0 でない値をすべて並べる
  const THIN = new Set(['スキル', 'ペット', 'その他', '条件つき', '特殊効果']); // 目標が無ければ畳んでおく分類
  // compact: 左の欄で開くとき。幅が狭いので、長い名前を縮め、上限を超えた値は上限の値で出す
  function statsPanel(set, req, wanted, compact) {
    const groups = new Map(CATEGORY_ORDER.map((name) => [name, []]));
    const shown = new Set([...SHEET_KEYS, ...ATTACK_KEYS]); // 上の枠に出したものは、ここには出さない
    for (const [i, value] of set.totals) {
      const stat = data.stats[i];
      // 武器の D と隔は、足し合わせても意味が無いので出さない
      if (!value || stat.k === 'D' || stat.k === '隔' || shown.has(stat.k)) continue;
      const other = req.base[i] || 0; // 特性・ギフト・メリポ・食事など、装備以外の分
      const cap = capOf(stat, value < 0 ? -1 : 1);
      groups.get(categoryOf(stat.k)).push({ stat, value, other, over: beyond(cap, value) ? cap : null });
    }
    // 数値を持たない特殊効果 (「リエモン範囲化」など) は、名前だけ並べる
    const effects = new Set();
    for (const item of Object.values(set.equip)) {
      for (const [i, value] of item.m) if (value === null) effects.add(data.stats[i].k);
    }
    const panel = el('div', { className: 'stats-panel' });
    const folded = [];
    const place = (name, group, hasGoal) => (THIN.has(name) && !hasGoal ? folded.push({ name, group }) : panel.append(group));
    for (const [name, list] of groups) {
      if (!list.length) continue;
      list.sort((a, b) => listedOrder(a.stat) - listedOrder(b.stat));
      const box = el('div', { className: 'stat-list' });
      // スキルは、共通のメリポだけで全種類に値が付く。装備が絡まないものは 1 つにまとめる
      const quiet = name === 'スキル' ? list.filter((entry) => entry.value === entry.other) : [];
      for (const entry of list) {
        if (quiet.includes(entry)) continue;
        const gear = entry.value - entry.other;
        const detail = entry.other ? `装備 ${signed(gear, entry.stat.u)} / 装備以外 ${signed(entry.other, entry.stat.u)}` : '装備のみ';
        const name = compact ? entry.stat.k.replace('(被ダメージ込み)', '(込)') : entry.stat.k;
        const capped = compact && entry.over; // 上限の値を出し、もとの合計は説明に回す
        box.append(el('span', { className: 'stat' + (entry.over ? ' over' : '') + (wanted.has(entry.stat.i) ? ' wanted' : ''),
          title: (compact ? `${entry.stat.k} ${signed(entry.value, entry.stat.u)}\n` : '') + detail + (entry.over ? `\n上限 ${signed(entry.over.value, entry.stat.u)} (${entry.over.note})。超えた分は効果がありません` : '') },
          name + ' ', el('b', { textContent: signed(capped ? entry.over.value : entry.value, entry.stat.u) }),
          entry.over ? el('span', { className: 'cap-mark', textContent: capped ? ' 上限' : ` 上限 ${signed(entry.over.value, entry.stat.u)}` }) : null));
      }
      if (quiet.length) {
        box.append(el('span', { className: 'stat effect', textContent: `ほか ${quiet.length} 種 (装備以外の分のみ)`, title: quiet.map((entry) => `${entry.stat.k} ${signed(entry.value, entry.stat.u)}`).join('\n') }));
      }
      place(name, el('div', { className: 'stat-group' }, el('div', { className: 'stat-title', textContent: name }), box), list.some((entry) => wanted.has(entry.stat.i)));
    }
    if (effects.size) {
      place('特殊効果', el('div', { className: 'stat-group' }, el('div', { className: 'stat-title', textContent: '特殊効果' }),
        el('div', { className: 'stat-list' }, ...[...effects].map((name) => el('span', { className: 'stat effect', textContent: name })))), false);
    }
    if (folded.length) {
      // 開け閉めは、すべての候補でそろえる
      const rest = el('details', { className: 'rest', open: restOpen },
        el('summary', { textContent: `そのほか ${folded.length} 分類 (${folded.map((f) => f.name).join('・')})` }),
        el('div', { className: 'stats-panel' }, ...folded.map((f) => f.group)));
      rest.addEventListener('toggle', () => {
        if (rest.open === restOpen) return;
        restOpen = rest.open;
        for (const other of document.querySelectorAll('details.rest')) other.open = restOpen;
      });
      panel.append(rest);
    }
    return panel;
  }

  // 手入力のオーグメント。ランダムで付くもの (ソーティの耳装備など) を、ゲーム内の表記で入力する
  function manualField(item) {
    if (String(item.id).startsWith('cape:')) return null; // マントは構成を自動で選ぶ
    // 持っている装備の候補: 実物のオーグメントが分かっていれば入力させない。分からなければ、元の装備に入力する
    const key = item.owned ? item.manualKey : item.id;
    if (key == null) return null;
    const input = el('input', { type: 'text', className: 'manual-input', placeholder: '例: STR+8 DEX+8 命中+12', value: P.character(store).augments[key] || '', spellcheck: false });
    const note = el('span', { className: 'manual-note' });
    const check = () => {
      const { unknown } = window.VanaAugment.read(db, input.value);
      note.textContent = unknown.length ? `読めない項目: ${unknown.join('、')}` : '';
    };
    input.addEventListener('input', check);
    input.addEventListener('change', () => {
      const text = input.value.trim();
      if (text) P.character(store).augments[key] = text;
      else delete P.character(store).augments[key];
      window.VanaAugment.apply(db, P.character(store).augments, P.character(store).unity);
      ownedReset();
      changed();
    });
    check();
    return el('label', { className: 'manual', title: 'ランダムで付くオーグメントなど、説明文に無い分を入力します。このキャラクターに保存され、次の計算から使われます' },
      el('span', { textContent: '手入力のオーグメント' }), input,
      item.roll ? el('span', { className: 'manual-roll', textContent: `この装備に付く幅: ${item.roll}` }) : null, note);
  }

  Object.assign(app, {
    ATTACK_KEYS, attackTiles, fixedEquip, fixedSetups, manualField, number, SHEET_KEYS, showValue, statSheet, statsPanel, swingTargets, totalTarget,
    tpBoxes, tpValues, valueAt,
  });
})(window.VanaBuilder);
