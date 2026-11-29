// 「ダメージ」の画面 — 条件 (選んだセット・敵・支援) の状態と保存、どの欄からも使う小道具。
// 計算は damage.js、セットの中身 (装備・装備以外の値・スキル) は sets.js にある。
// ジョブ・サポ・食事は、選んだセットが持っているものを使う。条件を変えるたびに、すぐ計算し直す。
// damage/ の下のファイルは、damage.html に書いた順に読み込む (前のファイルが用意したものを、後のファイルが使う)。
(function () {
  'use strict';

  // ほかのファイルと分け合う入れ物。それぞれのファイルが、自分の関数をここに足していく
  const app = {};

  const D = window.VanaDamage;
  const P = window.VanaProfiles;
  const B = window.VanaBase;
  const TP = window.VanaTP;
  const db = window.VanaSearch.prepare(window.VANARMORY_DATA);
  const data = db.data;
  let store = null;
  // 画面の、いまの状態 (ファイルをまたいで使う、変わる値)
  const ui = {
    enemyFind: '', // 敵を選ぶ欄に打った文字
  };
  const S = window.VanaSets.create(db, P, () => store);
  const { totalsOf } = window.VanaSolver;

  const STORAGE = 'vanarmory.damage';
  const BUILDER = 'vanarmory.builder'; // 「セットを組む」の、いまの条件 (固定中の装備を読む)
  const $ = (id) => document.getElementById(id);
  const el = (tag, props, ...children) => {
    const node = Object.assign(document.createElement(tag), props || {});
    node.append(...children.filter((c) => c != null && c !== false));
    return node;
  };
  const help = window.VanaHelp.mark;
  const number = (v) => Math.round(v).toLocaleString('ja-JP');
  const percent = (v) => `${Math.round(v * 1000) / 10}%`;
  const fixed2 = (v) => (Math.round(v * 100) / 100).toFixed(2);
  const signed = (v) => (v > 0 ? '+' : v < 0 ? '−' : '±') + number(Math.abs(v));

  // 敵の一覧。出典の確かな値が集まるまでは、手入力だけ
  const ENEMIES = data.enemies || [];
  const ENEMY_FIELDS = [
    { id: 'def', label: '防御力', value: 1300 }, { id: 'eva', label: '回避', value: 1200 },
    { id: 'vit', label: 'VIT', value: 300 }, { id: 'agi', label: 'AGI', value: 300 },
    { id: 'taken', label: '被物理ダメージ', value: 0, unit: '%', title: '敵の、物理ダメージの増減。−50 なら半分になる' },
    { id: 'slash', label: '斬', value: 100, unit: '%', kind: true, title: '敵の、斬のダメージへの弱点・耐性。100 が等倍、125 が弱点 (1.25 倍)、50 が半減。片手剣・両手剣・斧・鎌・刀の通常攻撃と WS に掛かる' },
    { id: 'pierce', label: '突', value: 100, unit: '%', kind: true, title: '敵の、突のダメージへの弱点・耐性。100 が等倍。短剣・両手槍・遠隔の通常攻撃と WS に掛かる' },
    { id: 'blunt', label: '打', value: 100, unit: '%', kind: true, title: '敵の、打のダメージへの弱点・耐性。100 が等倍。片手棍・両手棍・格闘 (蹴撃も) の通常攻撃と WS に掛かる' },
    { id: 'int', label: 'INT', value: 300, title: '魔法 WS の系統係数に使う' }, { id: 'mnd', label: 'MND', value: 300, title: '魔法 WS の系統係数に使う' },
    { id: 'mdef', label: '魔防', value: 0, title: '敵の魔法防御力。魔法 WS と、属性つきの物理 WS の属性の分に効く' },
    { id: 'mtaken', label: '被魔法ダメージ', value: 0, unit: '%', title: '敵の、魔法ダメージの増減。魔法 WS・属性の分・連携のダメージに掛かる' },
    { id: 'gap', label: 'レベル差', value: 0, title: '敵のレベル − 自分のレベル。レベル差の補正がある場所のときだけ入れる (新しいコンテンツの多くは補正が無いので 0)' },
  ];
  // 支援・弱体・アビリティ (data/buffs.json)
  const BUFFS = data.buffs || [];
  // 段階をまとめて選ぶもの。歌の楽器、ロールの出目、風水魔法+ は、ふつう全部に同じものが掛かる
  const LEVELS = {
    歌: ['歌+0', '歌+4', '歌+7'],
    ロール: ['ラッキー', '11', 'ラッキー + ジョブボーナス', '11 + ジョブボーナス'],
    風水: ['風水魔法+0', '風水魔法+5', '風水魔法+10 (イドリス)'],
  };
  // いま効く段階の効果
  const optionOf = (buff) => buff.options[Math.min(buff.by ? state.levels[buff.by] || 0 : state.buffs[buff.id] || 0, buff.options.length - 1)];

  // 選んだものの効果をまとめる。who を渡すと、そのジョブ・サポで使えるアビリティも入れる
  // main は、メインの武器。「両手武器のときだけ」の効果 (八双、ラストリゾートのヘイスト) を、片手武器や格闘で外すのに使う
  const twoHanded = (item) => !!item && (data.combat.skills.find((k) => k.id === item.skill) || {}).kind === 'two';
  function buffsFor(who, main) {
    const out = { flat: new Map(), atk: 0, ratk: 0, mh: 0, jh: 0, vel: 0, shots: 0, def: 0, eva: 0, ws: 0, wsAll: 0, names: [] };
    const slots = new Map();
    for (const buff of BUFFS) {
      if (!(buff.id in state.buffs)) continue;
      let e;
      if (buff.group === 'アビリティ') {
        e = !who ? null : who.job === buff.job ? optionOf(buff) : who.sub === buff.job ? buff.sub : null;
      } else e = optionOf(buff);
      if (!e) continue;
      // two: 'all' は効果のすべて、'jh' はアビリティのヘイストだけが、両手武器のときだけ
      const off = !!buff.two && !twoHanded(main);
      if (off && buff.two === 'all') continue;
      out.names.push(buff.ja);
      for (const [key, value] of Object.entries(e.s || {})) {
        const stat = db.statByKey.get(key);
        if (stat) out.flat.set(stat.i, (out.flat.get(stat.i) || 0) + value);
      }
      // ジョブポイントの項目で増える分 (メインジョブで、ジョブポイントを使い切っているとき)
      if (e.jp && who && who.job === buff.job) {
        const c = S.contextFor(who);
        if (c.gifts !== false && c.jp >= P.MAX_JP) {
          for (const [key, value] of Object.entries(e.jp)) {
            const stat = db.statByKey.get(key);
            if (stat) out.flat.set(stat.i, (out.flat.get(stat.i) || 0) + value);
          }
        }
      }
      out.ws += e.ws || 0; // 近接の物理 WS の全段に、別枠で掛かるダメージ + % (正正堂堂)
      out.wsAll += e.wsAll || 0; // 物理 WS (遠隔も) の全段に、別枠で掛かるダメージ + % (飛竜のステータスアップ)
      out.atk += e.atk || 0;
      out.ratk += (e.atk || 0) + (e.ratk || 0);
      out.mh += e.mh || 0;
      out.jh += off ? 0 : e.jh || 0;
      out.vel += e.vel || 0;
      out.shots += e.shots || 0;
      out.eva += e.eva || 0;
      if (e.foot) out.foot = true;
      // 敵の防御力ダウンは、枠 (slot) ごとに大きいほうだけを取り、枠どうしは足す
      if (e.def) slots.set(buff.slot || buff.id, Math.max(slots.get(buff.slot || buff.id) || 0, e.def));
    }
    for (const value of slots.values()) out.def += value;
    out.def = Math.min(100, out.def);
    return out;
  }

  // 敵の一覧を絞る、レベルの幅
  const RANGES = [[0, 99, 'Lv99 まで'], [100, 119, 'Lv100〜119'], [120, 129, 'Lv120〜129'], [130, 134, 'Lv130〜134'], [135, 139, 'Lv135〜139'], [140, 144, 'Lv140〜144'], [145, 149, 'Lv145〜149'], [150, 999, 'Lv150 以上']];
  const PAIR_NAMES = ['基準', '比較 1', '比較 2'];
  const PAIR_CLASSES = ['a', 'b', 'c'];

  const initial = () => ({
    pairs: [{ auto: 'fixed', ws: 'same' }],
    ws: 0, tp: 1000, enemy: '',
    values: Object.fromEntries(ENEMY_FIELDS.map((f) => [f.id, f.value])),
    manual: [], // 支援など: [{ k: ステータスの名前, v: 値 }]
    haste: { magic: 0, ability: 0 }, // 魔法とアビリティのヘイスト (%)
    aftermath: 0, // アフターマスの段階 (0 = 無し、1〜3)
    mode: 'melee', // 'melee' = 近接、'ranged' = 遠隔
    sc: { level: 0, every: 1 }, // 連携: 段階 (0 = 入れない、1〜3、4 = 極光・黒闇) と、WS 何回に 1 回 連携になるか
    buffs: {}, // 選んだ支援・弱体・アビリティ: { id: 選んだ段階の番号 }
    levels: { 歌: 2, ロール: 0, 風水: 1 }, // 歌・ロール・風水は、段階をまとめて選ぶ (LEVELS の番号)
    range: '', // 敵の一覧を絞るレベルの幅
    enemyView: 'lv', enemyMerge: false, enemyStd: false, // 敵を選ぶ欄の見方: 並べ方、同じ値をまとめるか、「標準の敵」も出すか
  });
  const state = initial();
  function load() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE) || 'null');
      if (saved) Object.assign(state, saved, { values: Object.assign(state.values, saved.values), haste: Object.assign(state.haste, saved.haste), sc: Object.assign(state.sc, saved.sc), levels: Object.assign(state.levels, saved.levels) });
      if (!Array.isArray(state.pairs) || !state.pairs.length) state.pairs = initial().pairs;
      state.pairs = state.pairs.slice(0, 3);
      state.manual = (state.manual || []).filter((m) => db.statByKey.has(m.k));
      state.buffs = Object.fromEntries(Object.entries(state.buffs || {}).filter(([id]) => BUFFS.some((b) => b.id === id)));
    } catch {
      for (const key of Object.keys(state)) delete state[key];
      Object.assign(state, initial());
    }
  }
  function changed() {
    try { localStorage.setItem(STORAGE, JSON.stringify(state)); } catch { /* 保存できなくても動く */ }
    app.render();
  }


  // 前回の条件と、キャラクター・設定を読み込む
  load();
  store = P.load(localStorage, null);
  window.VanaAugment.apply(db, P.character(store).augments, P.character(store).unity);

  window.VanaDamagePage = Object.assign(app, {
    $, B, BUFFS, buffsFor, BUILDER, changed, D, data, db, el, ENEMIES, ENEMY_FIELDS, fixed2, help, LEVELS, number, optionOf, P, PAIR_CLASSES, PAIR_NAMES,
    percent, RANGES, S, signed, state, STORAGE, store, totalsOf, TP, ui,
  });
})();
