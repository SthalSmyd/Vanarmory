// 「セットを組む」の画面 — 状態と保存、どの欄からも使う小道具 (上限、いまの条件)。ほかのファイルは、ここで作る window.VanaBuilder を通してつながる。
// 計算は solver.js、ステータスの候補と分類は search.js、装備の引き方と装備以外の値は sets.js にある。
// builder/ の下のファイルは、index.html に書いた順に読み込む (前のファイルが用意したものを、後のファイルが使う)。
(function () {
  'use strict';

  // ほかのファイルと分け合う入れ物。それぞれのファイルが、自分の関数をここに足していく
  const app = {};

  const { prepare, suggest, fold, categorize, categoryOf, CATEGORY_ORDER, listedOrder } = window.VanaSearch;
  const { SLOTS, solve } = window.VanaSolver;
  const P = window.VanaProfiles;
  const db = prepare(window.VANARMORY_DATA);
  const data = db.data;
  // 装備の引き方や、装備以外の値・攻撃・命中の計算は sets.js (ダメージの画面と共通)
  const { capeId, NO_PICKS, myCapes, capeName, isCapeName, makeCape, BARE, withBare, getItem, ownedReset, ownedNow, outsideFor, contextFor, sheetValues, combatValues, totalOf, tpSetup } = window.VanaSets.create(db, P, () => store);

  // 合計値の目標 (命中 1400 以上 など)。ゲーム内のステータス画面に出る値で、スキルや DEX の分を含む。
  // 装備のステータスではないので、この画面でだけ、目標に選べるステータスとして足す (武器を固定すると使える)
  const TOTALS = [
    { k: '命中 (合計)', flat: '命中', ranged: false, field: 'accuracy', category: '物理攻撃' },
    { k: '攻撃 (合計)', flat: '攻', ranged: false, field: 'attack', category: '物理攻撃' },
    { k: '飛命 (合計)', flat: '飛命', ranged: true, field: 'accuracy', category: '遠隔攻撃' },
    { k: '飛攻 (合計)', flat: '飛攻', ranged: true, field: 'attack', category: '遠隔攻撃' },
  ];
  for (const total of TOTALS) {
    const stat = { k: total.k, n: 0, num: 1, neg: 0, u: '', i: data.stats.length, total, search: '' };
    data.stats.push(stat);
    db.statByKey.set(total.k, stat);
  }

  // メイン・頭・胴・両手・両脚・両足は IL119 の装備だけを扱う
  const SLOT_LIST = window.VanaSolver.SLOTS;
  const IL119_ONLY = new Set(['main', 'head', 'body', 'hands', 'legs', 'feet']);
  const IL119_MASK = SLOT_LIST.filter((slot) => IL119_ONLY.has(slot.id)).reduce((mask, slot) => mask | slot.mask, 0);

  // 候補になり得る装備か。上の部位は IL119 だけ。ほか (アクセサリなど) はレベルを問わない
  const eligible = (item) => !(item.slots & IL119_MASK) || item.il === 119;

  // 「ステータスを追加」に並べるのは、候補になり得る装備にあるステータスだけ。件数もその範囲で数える
  for (const stat of data.stats) stat.n = 0;
  for (const item of data.items) {
    if (!item.rank && eligible(item)) for (const i of item.m.keys()) data.stats[i].n++;
  }
  const categories = categorize(db);
  const STORAGE = 'vanarmory.builder';

  const $ = (id) => document.getElementById(id);
  const el = (tag, props, ...children) => {
    const node = Object.assign(document.createElement(tag), props || {});
    node.append(...children.filter((c) => c != null));
    return node;
  };
  const signed = (v, unit) => (v > 0 ? '+' : '') + v + (unit || '');

  // 装備以外で得る分の選択肢
  const INNATE = [
    { id: 'trait', label: 'ジョブ特性', short: '特性', kinds: ['trait'] },
    { id: 'gift', label: 'ギフト', short: 'ギフト', kinds: ['gift', 'jp'], title: 'ジョブポイント 2100 のギフトと、ジョブポイントの項目' },
    { id: 'merit', label: 'メリポ', short: 'メリポ', kinds: ['merit'], title: '設定の「ジョブの育成」で入れたメリポ' },
  ];

  // 候補のマスに出す、目標への寄与の短い呼び名
  const SHORT = {
    'ストアTP': 'STP', 'ダブルアタック': 'DA', 'トリプルアタック': 'TA', 'クワッドアタック': 'QA', '被ダメージ': '被ダメ',
    '被物理ダメージ': '被物', '被魔法ダメージ': '被魔', '被物理ダメージ(被ダメージ込み)': '物理カット', '被魔法ダメージ(被ダメージ込み)': '魔法カット',
    'ウェポンスキルのダメージ': 'WSD', 'クリティカルヒット': 'クリ', 'クリティカルヒットダメージ': 'クリダメ', 'ファストキャスト': 'FC',
    'マジックバーストダメージ': 'MB', 'マジックバーストダメージII': 'MB2', '物理ダメージ上限': 'PDL', 'トレジャーハンター': 'TH', '二刀流': 'DW',
  };
  const shortName = (key) => SHORT[key] || (key.length <= 5 ? key : key.slice(0, 5) + '…');

  // いまの設定での使い方。読み込んでいなければ null。
  //   augs: 持っている装備を、実物のオーグメントの候補に置き換える  only: 持っている装備だけを使う
  const ownedMode = () => {
    const mine = ownedNow();
    return mine ? { mine, augs: profile().ownedAugs !== false, only: !!profile().ownedOnly } : null;
  };
  // 装備の、元になるアイテム番号 (マントは、何も付けていないマントの番号)
  const baseOf = (item) => (item.group === 'cape' && item.capePlain != null ? item.capePlain : window.VanaOwned.baseOf(item));
  const isOwned = (item) => { const mine = ownedNow(); return !!mine && (item.owned || mine.baseIds.has(baseOf(item))); };

  const nameOf = (item) => item.ja + (item.rank || item.tag ? ` [${item.rank || item.tag}]` : '') + (item.manual ? ' ✎' : '');

  // ---- 状態 ----
  // tp: 得TP・振り数の条件。近接と遠隔で別々に持つ
  //   mode: 'value' (WS後TP を数値で入れる) | 'hits' (WS の段数から計算)、goal: 目標の振り数 (無ければ null)
  const TP_KINDS = [{ id: 'melee', label: '近接', hit: 'ヒット' }, { id: 'ranged', label: '遠隔', hit: '発' }];
  const tpInitial = () => Object.fromEntries(TP_KINDS.map((kind) => [kind.id, { mode: 'value', value: 0, hits: 1, goal: null }]));
  // targets: [{ k, goal, base }]  fixed: { 部位: 装備の id }  excluded: [装備の id]
  const initial = () => ({
    job: 0, sub: 0, subLevel: null, targets: [], objective: 'min', maximize: [], avoidMinus: false, fixed: {}, food: '',
    innate: { trait: true, gift: true, merit: true },
    tp: tpInitial(),
    tieType: '', // 同じ良さのときに使う重みの型。空なら、設定でそのジョブに決めた型
  });

  // 使う装備の範囲は「設定」として別に保存してあり、ここではどれを使うかを選ぶだけ
  // 使う装備の範囲は「設定」として別に保存してあり、ここではどれを使うかを選ぶだけ
  let store = null;
  const profile = () => P.active(store);
  const state = initial();
  // 画面の、いまの状態 (ファイルをまたいで使う、変わる値)
  const ui = {
    lastResult: null, // 最後に探した結果
    version: 0, // 条件が変わるたびに増える (計算中に条件が変わったことを知るため)
    editing: null, // 固定する装備を選んでいる部位
    selected: null, // 候補の中で選んでいるマス { set, slot }
    compare: [], // 比較に並べるもの。'c0' は候補の 1 番目、's…' は保存したセット (3 つまで)
    viewing: null, // 左の欄でステータスを開いているもの。'fixed' は固定中の装備、's…' は保存したセット
    viewCard: null, // 「見る」で右に出しているカード
    draft: null, // 「見る」のカードで変えている途中の、保存したセット { id, equip: { 部位: 装備の id } }。保存するまでセットには書かない
    saving: null, // 名前を入れて保存しようとしている候補の番号
    savingFixed: false, // 「固定する装備」の枠で、保存の欄を開いているか
    activePreset: '', // 最後に読み込んだ (か保存した) 条件の id
  };
  const COMPARE_MAX = 3;
  const manualOpen = new Set(); // 「手で足す」の欄を開いている目標

  // URL の # 以降に条件があればそれを使う (「条件の URL をコピー」で作ったもの)。無ければ前回の条件
  let fromUrl = false;
  let legacy = null;
  function load() {
    try {
      fromUrl = location.hash.length > 1;
      const saved = JSON.parse(fromUrl ? decodeURIComponent(location.hash.slice(1)) : localStorage.getItem(STORAGE) || 'null');
      if (!saved) return;
      Object.assign(state, saved, { innate: Object.assign(state.innate, saved.innate) });
      const tp = tpInitial();
      for (const kind of TP_KINDS) Object.assign(tp[kind.id], (saved.tp || {})[kind.id]);
      state.tp = tp;
      // 設定を分ける前に保存していた範囲の内容は、最初の設定に引き継ぐ
      legacy = saved;
      state.targets = state.targets.filter((t) => db.statByKey.has(t.k));
      // 伸ばすステータスは [{ k, weight }] の並び。以前は 1 つだけ (名前) を持っていた
      if (typeof state.maximize === 'string') state.maximize = [{ k: state.maximize, weight: 1 }];
      state.maximize = (Array.isArray(state.maximize) ? state.maximize : []).filter((m) => m && db.statByKey.has(m.k));
      for (const [slot, id] of Object.entries(state.fixed)) if (!getItem(id)) delete state.fixed[slot];
    } catch {
      // 保存できない環境 (プライベートウィンドウなど) や壊れた保存内容は無視する
      for (const key of Object.keys(state)) delete state[key];
      Object.assign(state, initial());
      fromUrl = false;
    }
  }

  // いまの条件を保存する (次に開いたときのため)
  function persist() {
    try {
      localStorage.setItem(STORAGE, JSON.stringify(state));
    } catch {
      // 保存できなくても動作には影響しない
    }
  }
  function changed() {
    persist();
    P.save(localStorage, store);
    ui.version++;
    app.render();
    if (ui.lastResult) $('status').textContent = '条件が変わりました。「セットを探す」で更新します。';
  }

  const usable = (item) => !state.job || Math.floor(item.jobs / 2 ** state.job) % 2 === 1;

  // ジョブ特性。サポートジョブの特性は、サポのレベルで覚えている段階までを数える。
  // メインと同じ特性は足さず、高いほうだけが効く
  // サポのレベル。入力していなければ、設定に入れたメインジョブのマスターレベルから決まる値
  const autoSubLevel = () => P.supportLevel(P.jobSetting(P.character(store), state.job).ml, data.innate.support);
  const subLevel = () => (state.subLevel != null ? state.subLevel : autoSubLevel());

  // いまの画面の条件 (ジョブ・サポ・食事・装備以外の入・切)。保存したセットは、保存したときのこれを持っている
  const currentWho = () => ({
    job: state.job, sub: state.sub === state.job ? 0 : state.sub, subLevel: subLevel(), food: state.food,
    innate: Object.assign({}, state.innate),
    // 合計値の目標に足した支援の分は、元のステータス (命中 (合計) なら命中) に足す
    manual: state.targets.filter((t) => t.base).map((t) => [(db.statByKey.get(t.k).total ? db.statByKey.get(db.statByKey.get(t.k).total.flat) : db.statByKey.get(t.k)).i, t.base]),
  });

  // 装備以外で得ている値。base は合計 (ステータスの番号 -> 値)、parts は内訳 (表示用)
  const outside = () => outsideFor(currentWho());
  // ---- 上限 ----
  // そのステータスの、向き (sign: 1 = 大きいほど良い、-1 = 小さいほど良い) に当たる上限。無ければ null。
  // 敵対心のように正負の両方に上限があるものや、ジョブで値が変わるもの (トレジャーハンター) がある
  function capOf(stat, sign) {
    const found = (stat.caps || []).find((c) => (c.cap < 0 ? -1 : 1) === sign);
    if (!found) return null;
    const value = found.jobs && found.jobs[state.job] != null ? found.jobs[state.job] : found.cap;
    return { value, note: found.note };
  }
  const directionOf = (stat, goal) => (goal != null && goal !== 0 ? (goal < 0 ? -1 : 1) : stat.neg ? -1 : 1);
  const beyond = (cap, value) => cap != null && (cap.value < 0 ? value < cap.value : value > cap.value);
  // 目標値が上限を超えていたら、上限に合わせて計算する
  const effectiveGoal = (stat, goal) => {
    const cap = capOf(stat, directionOf(stat, goal));
    return beyond(cap, goal) ? cap.value : goal;
  };

  // 同じ良さのときに使う重み。設定でそのジョブに決めた型 (この画面で選び直していれば、その型) のステータスと重み
  const tieType = () => (state.job ? P.weightType(P.character(store), state.job, state.tieType) : null);

  // 前回の条件と、キャラクター・設定を読み込む
  load();
  store = P.load(localStorage, legacy);
  P.save(localStorage, store);
  window.VanaAugment.apply(db, P.character(store).augments, P.character(store).unity);

  window.VanaBuilder = Object.assign(app, {
    $, autoSubLevel, BARE, baseOf, beyond, capeId, capeName, capOf, categories, CATEGORY_ORDER, categoryOf, changed, combatValues, COMPARE_MAX,
    contextFor, currentWho, data, db, directionOf, effectiveGoal, el, eligible, fold, fromUrl, getItem, IL119_ONLY, INNATE, isCapeName, isOwned,
    listedOrder, makeCape, manualOpen, myCapes, nameOf, NO_PICKS, outside, outsideFor, ownedMode, ownedNow, ownedReset, P, persist, profile, sheetValues,
    shortName, signed, SLOT_LIST, SLOTS, solve, state, store, suggest, tieType, totalOf, TOTALS, TP_KINDS, tpSetup, ui, usable, withBare,
  });
})();
