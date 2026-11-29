// 「セットを組む」の画面 — ステータスを選ぶメニュー (分類 → ステータス)。
(function (app) {
  'use strict';

  const { $, categories, db, el, fold, state, suggest, TOTALS, TP_KINDS } = app;

  // ---- ステータスを選ぶメニュー: 分類 → ステータス ----
  let menuPick = null; // 選んだときに呼ぶ関数
  let menuAdded = () => false; // すでに選んであるステータスか
  let menuSwings = null; // 振り数を選んだときに呼ぶ関数 (目標を選ぶときだけ)

  function openMenu(adder, onPick, isAdded, onSwings) {
    const menu = $('menu');
    if (!menu.hidden && menu.parentNode === adder) return closeMenu();
    menuPick = onPick;
    menuSwings = onSwings || null;
    menuAdded = isAdded;
    adder.append(menu);
    menu.hidden = false;
    // 右端からはみ出すときは、収まるところまで左へずらす
    menu.style.left = '0px';
    const over = menu.getBoundingClientRect().right - (document.documentElement.clientWidth - 8);
    if (over > 0) menu.style.left = `${-over}px`;
    $('menu-find').value = '';
    showCategory(currentCategory);
    $('menu-find').focus();
  }
  function closeMenu() {
    $('menu').hidden = true;
  }

  let currentCategory = 2; // よく使う「TP・攻撃間隔」から開く
  function statButton(stat) {
    const added = menuAdded(stat.k);
    const b = el('button', { type: 'button', className: added ? 'added' : '', textContent: stat.k, title: `${stat.n} 件の装備にある` });
    if (!added) b.addEventListener('click', () => {
      closeMenu();
      menuPick(stat.k);
    });
    return b;
  }
  function showCategory(index) {
    currentCategory = index;
    [...$('cats').children].forEach((b, i) => b.classList.toggle('on', i === index));
    const category = categories[index];
    $('menu-step').textContent = '② ステータス';
    $('stats').replaceChildren(...category.stats.map(statButton));
    // 振り数は装備のステータスではないが、目標に選べる (必要なストアTP に直して探す)
    if (menuSwings && /TP/.test(category.name)) {
      $('stats').prepend(...TP_KINDS.map((kind) => {
        const added = state.tp[kind.id].goal != null;
        const b = el('button', { type: 'button', className: added ? 'added' : '', textContent: `${kind.label}の振り数`, title: 'WS後TP から TP1000 に届くまでの回数。武器の隔から、必要なストアTP を計算して探します' });
        if (!added) b.addEventListener('click', () => {
          closeMenu();
          menuSwings(kind.id);
        });
        return b;
      }));
    }
    // 合計値 (命中 (合計) など) も、目標に選べる
    if (menuSwings) {
      $('stats').prepend(...TOTALS.filter((total) => total.category === category.name).map((total) => {
        const b = statButton(db.statByKey.get(total.k));
        b.title = 'ステータス画面に出る合計の値 (スキルや DEX などの分を含む)。武器を固定すると使えます';
        return b;
      }));
    }
    if (category.more) $('stats').append(el('span', { className: 'more', textContent: `ほか ${category.more} 種は上の欄で検索` }));
  }
  function showFound(query) {
    const found = suggest(db, query, 80).filter((s) => s.num && s.n > 0).slice(0, 40);
    [...$('cats').children].forEach((b) => b.classList.remove('on'));
    $('menu-step').textContent = '検索結果';
    $('stats').replaceChildren(...found.map(statButton));
    // 合計値 (命中 (合計) など) は、目標を選ぶときだけ出す
    if (menuSwings) $('stats').prepend(...TOTALS.filter((total) => fold(total.k).includes(fold(query))).map((total) => statButton(db.statByKey.get(total.k))));
    if (!found.length) $('stats').append(el('span', { className: 'none', textContent: '見つかりません' }));
  }

  // 分類から右のステータスへ斜めにマウスを動かすと、途中で別の分類の上を通ってしまう。
  // 直前の位置と右のパネルの上端・下端を結ぶ三角形の中を進んでいる間は「右へ向かっている」
  // とみなして切り替えを待ち、同じ分類の上で止まったときだけ切り替える
  const AIM_WAIT = 300;
  let aimTimer = 0;
  let trail = []; // 直近のマウスの位置
  function headingToStats() {
    if (trail.length < 2) return false;
    const now = trail[trail.length - 1];
    const before = trail[0];
    const box = $('stats').getBoundingClientRect();
    if (now.x <= before.x) return false; // 右へ進んでいない
    // 上端への傾きが緩くなり、下端への傾きが急になっていれば、三角形の内側へ進んでいる
    const slope = (from, cornerY) => (cornerY - from.y) / (box.left - from.x);
    return slope(now, box.top) < slope(before, box.top) && slope(now, box.bottom) > slope(before, box.bottom);
  }
  function enterCategory(index) {
    clearTimeout(aimTimer);
    if ($('menu-find').value.trim()) return; // 検索中は、押したときだけ分類に戻る
    if (headingToStats()) aimTimer = setTimeout(() => showCategory(index), AIM_WAIT);
    else showCategory(index);
  }

  function initMenu() {
    categories.forEach((category, i) => {
      const b = el('button', { type: 'button' }, category.name, el('span', { textContent: '›' }));
      b.addEventListener('mouseenter', () => enterCategory(i));
      b.addEventListener('mouseleave', () => clearTimeout(aimTimer));
      b.addEventListener('click', () => {
        clearTimeout(aimTimer);
        $('menu-find').value = '';
        showCategory(i);
      });
      $('cats').append(b);
    });
    $('cats').addEventListener('mousemove', (e) => {
      trail.push({ x: e.clientX, y: e.clientY });
      if (trail.length > 3) trail.shift();
    });
    $('menu-find').addEventListener('input', () => {
      const query = $('menu-find').value.trim();
      if (query) showFound(query);
      else showCategory(currentCategory);
    });
    $('menu-find').addEventListener('keydown', (e) => {
      if (e.isComposing) return; // 変換の確定に使う Enter は拾わない
      if (e.key === 'Escape') closeMenu();
      if (e.key === 'Enter') $('stats').querySelector('button:not(.added)')?.click();
    });
    // メニューの外を押したら閉じる
    document.addEventListener('mousedown', (e) => {
      if (!$('menu').hidden && !e.target.closest('.adder')) closeMenu();
    });
  }

  Object.assign(app, { initMenu, openMenu });
})(window.VanaBuilder);
