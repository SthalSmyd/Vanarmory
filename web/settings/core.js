// 「設定」の画面 — キャラクターと設定の読み込み・保存、どのタブからも使う小道具。
// 使う装備の範囲を、名前を付けた設定ごとに決める。保存と判定は profiles.js にある。
// settings/ の下のファイルは、settings.html に書いた順に読み込む (前のファイルが用意したものを、後のファイルが使う)。
(function () {
  'use strict';

  // ほかのファイルと分け合う入れ物。それぞれのファイルが、自分の関数をここに足していく
  const app = {};

  const P = window.VanaProfiles;
  const { prepare, fold, suggest } = window.VanaSearch;
  const db = prepare(window.VANARMORY_DATA);
  const data = db.data;
  const itemById = new Map(data.items.map((i) => [i.id, i]));
  const contents = data.contents || [];

  const $ = (id) => document.getElementById(id);
  const el = (tag, props, ...children) => {
    const node = Object.assign(document.createElement(tag), props || {});
    node.append(...children.filter((c) => c != null));
    return node;
  };
  const nameOf = (item) => item.ja + (item.rank || item.tag ? ` [${item.rank || item.tag}]` : '');

  // 「セットを組む」で設定を分ける前に保存していた内容があれば、最初の設定に引き継ぐ
  let legacy = null;
  try {
    legacy = JSON.parse(localStorage.getItem('vanarmory.builder') || 'null');
  } catch {
    // 読めなければ引き継がない
  }
  const store = P.load(localStorage, legacy);
  const chara = () => P.character(store);
  const profile = () => P.active(store);

  let savedTimer = 0;
  function changed() {
    const ok = P.save(localStorage, store);
    $('saved').textContent = ok ? '保存しました' : '保存できませんでした (このブラウザでは保存が使えません)';
    clearTimeout(savedTimer);
    savedTimer = setTimeout(() => ($('saved').textContent = ''), 1500);
    app.render();
  }

  const plusOptions = (max) => [...Array(max).keys()].map((n) => [max - n, `+${max - n} まで`]).concat([[0, '無印まで'], [-1, '使わない']]);
  const RP_OPTIONS = [[30, 'RP30'], [25, 'RP25'], [20, 'RP20'], [15, 'RP15'], [10, 'RP10'], [5, 'RP5'], [0, '無強化'], [-1, '使わない']];
  // 系統に入る、名前の違う装備
  const FAMILY_NOTE = { ikenga: 'イケンガ装束・イケンガの武器と、国光', gleti: 'グレティ装束・グレティの武器と、月桂の太刀' };
  const GAEA_OPTIONS = [[30, 'R30'], [25, 'R25'], [20, 'R20'], [15, 'R15'], [10, 'R10'], [5, 'R5'], [0, '無強化'], [-1, '使わない']];
  const select = (options, value, onChange) => {
    const node = el('select', null, ...options.map(([v, label]) => el('option', { value: v, textContent: label })));
    node.value = value;
    node.addEventListener('change', () => onChange(node.value));
    return node;
  };
  const tierRow = (label, control) => el('label', { className: 'tier' }, label, control);

  window.VanaSettings = Object.assign(app, {
    $, changed, chara, contents, data, db, el, FAMILY_NOTE, fold, GAEA_OPTIONS, itemById, nameOf, P, plusOptions, profile, RP_OPTIONS, select, store,
    suggest, tierRow,
  });
})();
