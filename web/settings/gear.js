// 「設定」の画面 — 「装備の範囲」のタブ: キャラクター、設定、ジョブ専用装束、コンテンツ、除外した装備。
(function (app) {
  'use strict';

  const {
    $, changed, chara, contents, data, el, FAMILY_NOTE, fold, GAEA_OPTIONS, itemById, nameOf, ownedNow, P, plusOptions, profile, RP_OPTIONS, select,
    store, tierRow } = app;

  // 1 段目: キャラクター
  function renderCharacters() {
    $('chars').replaceChildren(...store.chars.map((c) => {
      const b = el('button', { type: 'button', className: 'profile' + (c.id === store.activeChar ? ' on' : ''), textContent: c.name });
      b.addEventListener('click', () => {
        store.activeChar = c.id;
        changed();
      });
      return b;
    }));
    $('char-delete').disabled = store.chars.length < 2;
    // 装備の範囲の設定を写す先 (ほかのキャラクター)
    const others = store.chars.filter((c) => c.id !== store.activeChar);
    $('copy-box').hidden = !others.length;
    const chosen = $('copy-target').value;
    $('copy-target').replaceChildren(...others.map((c) => el('option', { value: c.id, textContent: c.name })));
    if (others.some((c) => c.id === chosen)) $('copy-target').value = chosen;
  }

  // 2 段目: そのキャラクターの、装備の範囲の設定
  function renderProfiles() {
    $('profiles').replaceChildren(...chara().list.map((p) => {
      const b = el('button', { type: 'button', className: 'profile' + (p.id === chara().active ? ' on' : ''), textContent: p.name });
      b.addEventListener('click', () => {
        chara().active = p.id;
        changed();
      });
      return b;
    }));
    $('profile-delete').disabled = chara().list.length < 2;
  }

  function renderJobSets() {
    $('job-sets').replaceChildren(...P.JOB_SETS.map(([id, label, max]) =>
      tierRow(el('span', null, label, wiki((data.links || {})[id], label)), select(plusOptions(max), profile().tiers[id], (v) => {
        profile().tiers[id] = Number(v);
        changed();
      }))));

    // オデシー装備: 2 列に詰めて並べる
    const pair = (label, control, title) => {
      const name = el('span', { textContent: label });
      if (title) Object.assign(name, { className: 'help', title });
      return el('label', { className: 'pair' }, name, control);
    };
    const rankSelect = (options, id) => select(options, profile().odyssey[id], (v) => {
      profile().odyssey[id] = Number(v);
      changed();
    });
    const ranks = new Set(P.ODYSSEY.map(([id]) => profile().odyssey[id]));
    const all = select([['', '系統ごとに設定'], ...RP_OPTIONS], ranks.size === 1 ? [...ranks][0] : '', (v) => {
      if (v === '') return;
      for (const [id] of P.ODYSSEY) profile().odyssey[id] = Number(v);
      changed();
    });
    const together = pair('まとめて', all);
    together.classList.add('wide');
    $('odyssey').replaceChildren(
      el('div', { className: 'pairs' }, together, ...P.ODYSSEY.map(([id, label]) => pair(label, rankSelect(RP_OPTIONS, id), FAMILY_NOTE[id]))),
      // アトーンメント 1・2 の装備は、段階ごと
      el('div', { className: 'sub-head' }, el('span', { textContent: 'アトーンメント 1・2 の装備' }), el('span', { textContent: '名前に合わせると対象が出ます' })),
      el('div', { className: 'pairs' }, ...P.GAEA.map(([id, label, members]) => pair(label, rankSelect(GAEA_OPTIONS, id), members))));
  }

  // FF11用語辞典のページを開くリンクマーク
  const ICON = '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" d="M6.5 3.5H4a1.5 1.5 0 0 0-1.5 1.5v7A1.5 1.5 0 0 0 4 13.5h7a1.5 1.5 0 0 0 1.5-1.5V9.5M9.5 2.5h4v4M13.5 2.5 7.5 8.5"/></svg>';
  const wiki = (href, what) => {
    if (!href) return null;
    const a = el('a', { className: 'wiki', href, target: '_blank', rel: 'noopener', title: `${what} のページを開く (FF11用語辞典)` });
    a.innerHTML = ICON;
    a.addEventListener('click', (e) => e.stopPropagation()); // リンクを押しても、行やボタンの切り替えは起こさない
    return a;
  };

  // コンテンツ 1 行。スイッチ、名前、段階の選択、点数。入手元を選べるものは下に一覧を出す
  function contentRow({ label, note, url, count, on, tiers, tier, onToggle, onTier, boost }) {
    const sw = el('button', { type: 'button', className: 'switch' + (on ? ' on' : ''), title: on ? '使う' : '使わない' });
    sw.addEventListener('click', onToggle);
    const name = el('div', { className: 'name' }, el('b', { textContent: label }), wiki(url, label), note ? el('span', { className: 'hint', textContent: note }) : null);
    let control = el('span');
    if (tiers) {
      // 上の段階ほど先に並べる
      control = select(tiers.map((t, i) => [i, t]).reverse(), tier, (v) => onTier(Number(v)));
      control.disabled = !on;
    }
    // 強化 (ランクを選べないもの): 上限まで強化した状態を使うか、強化していない状態を使うか
    let chip = el('span');
    if (boost) {
      const [id, , detail] = boost;
      const boosted = profile().boosts[id];
      chip = el('button', { type: 'button', className: 'boost-chip' + (boosted ? ' on' : ''), textContent: boosted ? '強化 最大' : '強化 なし', disabled: !on,
        title: `${detail}\n「強化 最大」ならその状態を、「強化 なし」なら強化していない状態を使います` });
      chip.addEventListener('click', () => {
        profile().boosts[id] = !boosted;
        changed();
      });
    }
    return el('div', { className: 'row' + (on ? '' : ' off') }, sw, name, control, chip, el('div', { className: 'count', textContent: count + ' 点' }));
  }

  const openPicks = new Set(); // 入手元の一覧を開いているコンテンツ
  function renderContents() {
    const box = $('contents');
    box.replaceChildren();
    let group = '';
    const rows = [
      // アンバスマントは入手先の一覧ではなく、構成を自動で選ぶ特別な装備
      { id: 'cape', label: 'アンバスマント', group: '継続コンテンツ', note: 'オーグメントは最大で、項目は目標に合わせて自動で選びます', n: Object.keys(data.capes.names).length, cape: true },
      ...contents,
    ];
    // グループの並びは、最初に出てきた順
    const order = [...new Set(rows.map((r) => r.group))];
    rows.sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group));
    for (const content of rows) {
      if (content.group !== group) box.append(el('div', { className: 'group-title', textContent: (group = content.group) }));
      if (content.cape) {
        box.append(contentRow({ label: content.label, note: content.note, url: (data.links || {}).cape, count: content.n, on: profile().cape, onToggle: () => {
          profile().cape = !profile().cape;
          changed();
        } }));
        continue;
      }
      const setting = P.contentSetting(profile(), content);
      const update = (patch) => {
        profile().contents[content.id] = Object.assign({}, setting, patch);
        changed();
      };
      box.append(contentRow({
        label: content.label, note: content.note, url: content.url, count: content.n, on: setting.on, tiers: content.tiers, tier: setting.tier,
        onToggle: () => update({ on: !setting.on }),
        onTier: (tier) => update({ tier }),
        boost: P.BOOSTS.find((b) => b[3].includes(content.id)),
      }));
      if (content.picks && setting.on) {
        const picked = setting.picks || content.froms;
        // 一覧は畳んでおく (開け閉めは、選び直している間も保つ)
        const sub = el('div', { className: 'sub' });
        const folded = el('details', { className: 'picks-line', open: openPicks.has(content.id) },
          el('summary', { textContent: `${content.froms.length} 個のうち ${picked.length} 個を使う — 選び直す` }), sub);
        folded.addEventListener('toggle', () => (folded.open ? openPicks.add(content.id) : openPicks.delete(content.id)));
        for (const from of content.froms) {
          const pick = el('button', { type: 'button', className: 'pick' + (picked.includes(from) ? ' on' : ''), textContent: from });
          pick.addEventListener('click', () => {
            const next = picked.includes(from) ? picked.filter((f) => f !== from) : content.froms.filter((f) => f === from || picked.includes(f));
            update({ picks: next.length === content.froms.length ? null : next });
          });
          // バトルフィールド名の後ろに、そのページへのリンクマーク
          const page = wiki(content.pages[content.froms.indexOf(from)], from);
          sub.append(page ? el('span', { className: 'pick-wrap' }, pick, page) : pick);
        }
        const all = el('button', { type: 'button', className: 'ghost', textContent: 'すべて選ぶ' });
        all.addEventListener('click', () => update({ picks: null }));
        const none = el('button', { type: 'button', className: 'ghost', textContent: 'すべて外す' });
        none.addEventListener('click', () => update({ picks: [] }));
        sub.append(all, none);
        box.append(folded);
      }
    }
    if (!contents.length) box.append(el('p', { className: 'hint', textContent: 'コンテンツごとの一覧はまだありません。' }));
  }

  function renderExcluded() {
    const mine = ownedNow();
    const ownedItem = (id) => (mine && mine.byId.get(id)) || null;
    const list = profile().excluded.filter((id) => itemById.has(id) || String(id).startsWith('cape:') || ownedItem(id));
    $('excluded-count').textContent = `${list.length} 点`;
    $('excluded').replaceChildren(...list.map((id) => {
      const item = itemById.get(id) || ownedItem(id);
      const chip = el('button', { type: 'button', className: 'chip', textContent: (item ? nameOf(item) : 'アンバスマント (構成指定)') + ' ×', title: '候補に戻す' });
      chip.addEventListener('click', () => {
        profile().excluded = profile().excluded.filter((x) => x !== id);
        changed();
      });
      return chip;
    }));
  }

  function renderFinder() {
    const q = fold($('exclude-find').value.trim());
    const list = $('exclude-list');
    list.replaceChildren();
    if (!q) return;
    const found = data.items.filter((i) => !profile().excluded.includes(i.id) && i.names.includes(q))
      .sort((a, b) => b.il - a.il || b.lv - a.lv || a.ja.localeCompare(b.ja, 'ja')).slice(0, 30);
    if (!found.length) list.append(el('li', { textContent: '見つかりません' }));
    for (const item of found) {
      const li = el('li', null, el('span', { textContent: nameOf(item) }), el('span', { className: 'lv', textContent: item.il ? 'IL' + item.il : 'Lv' + item.lv }));
      li.addEventListener('click', () => {
        profile().excluded.push(item.id);
        changed();
      });
      list.append(li);
    }
  }

  Object.assign(app, { renderCharacters, renderContents, renderExcluded, renderFinder, renderJobSets, renderProfiles, wiki });
})(window.VanaSettings);
