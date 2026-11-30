// 「セットを組む」の画面 — 左の欄: 固定する装備、いつもの装備、ジョブマントの欄。
(function (app) {
  'use strict';

  const {
    $, BARE, capeId, changed, data, db, el, fold, getItem, IL119_ONLY, isCapeName, isOwned, makeCape, myCapes, nameOf, NO_PICKS, ownedMode, ownedNow, P,
    profile, SLOTS, state, store, swingTargets, ui, usable } = app;

  // ---- 左: 固定する装備と、使う装備の範囲 ----

  // job を渡すと、いまのジョブではなく、そのジョブで装備できるものを探す (保存したセットを変えるとき)
  function findItems(slot, query, job) {
    const q = fold(query.trim());
    const fits = job ? (i) => Math.floor(i.jobs / 2 ** job) % 2 === 1 : usable;
    // 持っている装備を実物のオーグメントで計算するときは、その候補も探す (持っているものを先に出す)
    const own = ownedMode();
    const all = own && own.augs ? own.mine.items.concat(data.items) : data.items;
    const found = all.filter((i) => i.slots & slot.mask && fits(i) && (!IL119_ONLY.has(slot.id) || i.il === 119) && i.names.includes(q));
    // 同じ名前の段階違いは、強いほう (Ｄ の大きいほう) を先に出す
    const damage = (item) => Number(/Ｄ(\d+)/.exec(item.desc)?.[1] ?? 0);
    found.sort((a, b) => (b.owned ? 1 : 0) - (a.owned ? 1 : 0) || b.il - a.il || b.lv - a.lv || a.ja.localeCompare(b.ja, 'ja') || damage(b) - damage(a) || (b.rp || 0) - (a.rp || 0));
    return found.slice(0, 40);
  }

  // ---- いつもの装備 (ジョブごとに、いつも固定する装備) ----
  // state.fixed には、いつもの装備も今回だけの固定も入っている。いつもの装備かどうかは、キャラクターの pins と一致するかで見分ける。
  // いつもの装備は、ジョブを変えると入れ替わり、「解除」やセットの読み込みでは消えない
  const pinsOf = (job) => {
    const c = P.character(store);
    if (!c.pins) c.pins = {};
    if (!job) return {};
    if (!c.pins[job]) c.pins[job] = {};
    return c.pins[job];
  };
  const isPinned = (slotId) => !!state.job && state.fixed[slotId] != null && pinsOf(state.job)[slotId] === state.fixed[slotId];
  // いまのジョブのいつもの装備を、固定に入れる
  function applyPins() {
    if (!state.job) return;
    for (const [slot, id] of Object.entries(pinsOf(state.job))) {
      const item = getItem(id);
      if (!item || !usable(item)) {
        delete pinsOf(state.job)[slot];
        continue;
      }
      // 今回だけの固定に、同じ装備 (耳・指) や、同時に持てない組の装備があれば、そちらを外す (手で固定するときと同じ)
      for (const [other, otherId] of Object.entries(state.fixed)) {
        if (other !== slot && (otherId === id || (item.only != null && getItem(otherId)?.only === item.only))) delete state.fixed[other];
      }
      state.fixed[slot] = id;
    }
  }
  // いまのジョブのいつもの装備を、固定から抜く (ジョブを変える前に呼ぶ)
  function dropPins() {
    for (const slot of Object.keys(pinsOf(state.job))) if (isPinned(slot)) delete state.fixed[slot];
  }
  // 固定を入れ替える・外す。いつもの装備だった部位は、いつもの装備のまま中身を入れ替える (id が無ければ外す)
  function setFixed(slotId, id, pin) {
    const pinned = pin != null ? pin : isPinned(slotId);
    if (id == null) delete state.fixed[slotId];
    else state.fixed[slotId] = id;
    if (pinned && id != null && state.job) pinsOf(state.job)[slotId] = id;
    else if (state.job) delete pinsOf(state.job)[slotId];
  }
  const ARMOR = ['head', 'body', 'hands', 'legs', 'feet'];
  const ACCESSORIES = ['neck', 'ear1', 'ear2', 'ring1', 'ring2', 'back', 'waist'];
  const WEAPONS = ['main', 'sub', 'range', 'ammo'];
  let pinMode = false; // 装備を選ぶ欄で、「いつも固定」を選んでいるか

  // pin: true = いつも固定、false = 今回だけ。省くと、その部位がいつもの装備なら、いつもの装備のまま入れ替える
  function fix(slotId, picked, pin) {
    // ジョブマントを名前で選んだときは、何も付けていない構成として固定する (あとで項目を選べる)
    const chosen = getItem(picked);
    // 前のジョブで探した候補が残っているときなど、いまのジョブで装備できないものは固定しない
    if (!chosen || !usable(chosen)) {
      $('status').textContent = 'いまのジョブでは装備できないので、固定しませんでした。';
      return;
    }
    const capeJob = isCapeName(chosen) ? Number(Object.keys(data.capes.names).find((job) => data.capes.names[job] === chosen.ja)) : 0;
    const id = capeJob ? capeId(capeJob, NO_PICKS()) : picked;
    const keepOpen = !!capeJob;
    // 耳・指で、同じ装備をもう片方に固定しているときは付け替える
    for (const [other, otherId] of Object.entries(state.fixed)) if (otherId === id) setFixed(other, null);
    // 同時に持てない装備 (報酬リングなど) を固定していたら、そちらを外す
    const only = getItem(id)?.only;
    if (only != null) {
      for (const [other, otherId] of Object.entries(state.fixed)) if (other !== slotId && getItem(otherId)?.only === only) setFixed(other, null);
    }
    setFixed(slotId, id, pin);
    ui.editing = keepOpen ? slotId : null;
    changed();
  }

  // いまの目標と伸ばすステータス (ステータスの番号 -> 向き)。マントの項目に「目標」の印を付けるのに使う
  // 目標のステータスに効くステータスの番号。合計値の目標は、元になるステータス (命中・DEX など) に読み替える
  function wantedKeys(key) {
    const stat = db.statByKey.get(key);
    if (!stat.total) return [stat.i];
    const { flat, ranged, field } = stat.total;
    return [flat, field === 'attack' ? 'STR' : ranged ? 'AGI' : 'DEX'].map((k) => db.statByKey.get(k).i);
  }
  function wantedNow() {
    const wanted = new Map();
    for (const t of state.targets) if (t.goal) for (const i of wantedKeys(t.k)) wanted.set(i, t.goal < 0 ? -1 : 1);
    if (swingTargets().some((g) => !g.error)) wanted.set(db.statByKey.get('ストアTP').i, 1);
    for (const m of state.objective === 'max' ? state.maximize : []) {
      const stat = db.statByKey.get(m.k);
      if (m.weight > 0 && !wanted.has(stat.i)) wanted.set(stat.i, stat.neg ? -1 : 1);
    }
    return wanted;
  }

  // ジョブマントの構成を選ぶ欄。アイテム 5 種 (糸・金粉・染料・水油・樹脂) につき 1 項目ずつ。
  // onPick(新しい構成) は、選び直すたびに呼ばれる
  function capeEditor(cape, onPick, wide) {
    const wanted = wantedNow();
    const useful = (option) => {
      for (let k = 0; k < option.s.length; k += 2) {
        const sign = wanted.get(option.s[k]);
        if (sign && sign * option.s[k + 1] > 0) return true;
      }
      return false;
    };
    const box = el('div', { className: 'cape' + (wide ? ' wide' : '') });
    data.capes.augments.forEach((group, g) => {
      // 目標に効く項目を上に寄せる
      const order = group.options.map((option, index) => ({ option, index, hit: useful(option) })).sort((a, b) => b.hit - a.hit || a.index - b.index);
      const select = el('select', { className: cape.picks[g] < 0 ? 'none' : '' },
        el('option', { value: -1, textContent: 'なし' }),
        ...order.map(({ option, index, hit }) => el('option', { value: index, textContent: option.text + (hit ? '　← 目標' : '') })));
      select.value = cape.picks[g];
      select.addEventListener('change', () => {
        const picks = cape.picks.slice();
        picks[g] = Number(select.value);
        onPick(picks);
      });
      const picked = group.options[cape.picks[g]];
      box.append(el('label', { className: 'cape-row' + (picked && useful(picked) ? ' hit' : '') }, group.item, select));
    });
    return el('div', null, box, el('div', { className: 'cape-sum' }, '合計: ', el('b', { textContent: cape.aug || '(何も付けていない)' })));
  }

  // その構成を、名前を付けて登録する / 登録を消す
  function capeRegister(cape, after) {
    const list = P.character(store).capes;
    const found = list.find((c) => c.job === cape.capeJob && c.picks.join() === cape.picks.join());
    if (found) {
      const remove = el('button', { type: 'button', className: 'ghost', textContent: '登録を消す' });
      remove.addEventListener('click', () => {
        P.character(store).capes = list.filter((c) => c !== found);
        after();
      });
      return el('div', { className: 'cape-acts' }, el('span', { className: 'hint', textContent: `「${found.name}」として登録済み` }), remove);
    }
    const add = el('button', { type: 'button', className: 'ghost', textContent: 'この構成を登録', title: '名前を付けて登録する。登録したマントがあるジョブでは、自動で選ぶときに、登録した中から選びます' });
    add.addEventListener('click', () => {
      if (!cape.picks.some((pick) => pick >= 0)) return void ($('status').textContent = '項目を 1 つ以上選んでから登録してください。');
      const name = (prompt('マントの名前 (例: TP用、WS用)', '') || '').trim();
      if (!name) return;
      list.push({ id: P.newId(), job: cape.capeJob, name, picks: cape.picks.slice() });
      after();
    });
    return el('div', { className: 'cape-acts' }, add);
  }

  function cell(slot, item, options) {
    const c = el('div', { className: 'cell' + (slot.weapon ? ' weapon' : '') + (options.fixed ? ' fixed' : '') + (item ? '' : slot.weapon ? ' off' : ' free') + (options.selected ? ' sel' : '') + (options.diff ? ' diff' : '') });
    c.append(el('div', { className: 'slot', textContent: slot.ja }));
    // 空のマスは、言葉 (未設定・自由) があればそれを、無ければ部位の名前だけを出す
    if (item || options.empty) c.append(el('div', { className: 'name', textContent: item ? nameOf(item) : options.empty }));
    else c.classList.add('blank');
    if (item && options.gain) c.append(el('div', { className: 'gain', textContent: options.gain }));
    // 持っている装備を読み込んであるときは、持っていない装備に印を付ける (素手と、固定しただけの武器にも付く)
    if (item && item.id !== 'bare' && ownedNow() && !isOwned(item)) c.append(el('div', { className: 'unowned', textContent: '未所持' }));
    if (item) c.title = item.desc + (item.aug ? '\nオーグメント: ' + item.aug : '') + (item.manual ? '\n手入力のオーグメント: ' + item.manual : '');
    return c;
  }

  function renderSide() {
    const grid = $('mine');
    grid.replaceChildren();
    for (const slot of SLOTS) {
      const item = getItem(state.fixed[slot.id]);
      const c = cell(slot, item, { fixed: !!item, selected: ui.editing === slot.id, empty: slot.weapon ? '未設定' : '' });
      if (isPinned(slot.id)) { c.classList.remove('fixed'); c.classList.add('pinned'); c.title = `いつもの装備 (${data.jobs.find((j) => j.id === state.job).ja})`; }
      if (!item && !slot.weapon) c.title = '空 = 自動で選ぶ。押すと固定できる';
      c.dataset.slot = slot.id;
      c.addEventListener('click', () => {
        ui.editing = ui.editing === slot.id ? null : slot.id;
        pinMode = isPinned(slot.id);
        renderSide();
        $('editor').querySelector('input')?.focus();
      });
      grid.append(c);
    }

    const editor = $('editor');
    editor.hidden = !ui.editing;
    editor.replaceChildren();
    if (ui.editing) {
      const slot = SLOTS.find((s) => s.id === ui.editing);
      const item = getItem(state.fixed[slot.id]);
      const title = el('div', { className: 'title' }, item ? el('span', null, `${slot.ja}: ${nameOf(item)}`, window.VanaSearch.wikiLink(item)) : `${slot.ja} を固定する`);
      if (item) {
        const clear = el('button', { type: 'button', className: 'ghost', textContent: '固定を解除' });
        clear.addEventListener('click', () => {
          setFixed(slot.id, null);
          ui.editing = null;
          changed();
        });
        title.append(clear);
      }
      const close = el('button', { type: 'button', className: 'ghost', textContent: '閉じる' });
      close.addEventListener('click', () => { ui.editing = null; renderSide(); });
      title.append(close);
      const input = el('input', { type: 'search', autocomplete: 'off', placeholder: '装備の名前 (日本語・英語)' });
      const list = el('ul');
      const draw = () => {
        list.replaceChildren();
        if (!input.value.trim()) return;
        const found = findItems(slot, input.value);
        if (!found.length) list.append(el('li', { textContent: '見つかりません' }));
        for (const i of found) {
          const li = el('li', null,
            // 説明文の頭と、強化した装備ならオーグメントで増える分を、行を分けて出す
            el('span', null, nameOf(i), el('span', { className: 'sub', textContent: i.desc.replace(/\s+/g, ' ').slice(0, 44) }),
              i.aug ? el('span', { className: 'sub plus', textContent: '＋ ' + i.aug.replace(/\s+/g, ' ').slice(0, 44) }) : null),
            el('span', { className: 'lv' }, i.il ? 'IL' + i.il : 'Lv' + i.lv, window.VanaSearch.wikiLink(i)));
          li.addEventListener('click', () => fix(slot.id, i.id, pinMode));
          list.append(li);
        }
      };
      input.addEventListener('input', draw);
      input.addEventListener('keydown', (e) => {
        if (e.isComposing) return;
        if (e.key === 'Escape') {
          ui.editing = null;
          renderSide();
        }
      });
      // 固定のしかた: 今回だけ / いつも (このジョブ)。固定してある装備は、選び直すとその場で切り替わる
      const jobName = state.job ? data.jobs.find((j) => j.id === state.job).ja : '';
      const how = (pin, label, note) => {
        const radio = el('input', { type: 'radio', name: 'pin-mode', checked: pinMode === pin, disabled: pin && !state.job });
        radio.addEventListener('change', () => {
          pinMode = pin;
          if (item) { setFixed(slot.id, state.fixed[slot.id], pin); changed(); }
        });
        return el('label', null, radio, label, el('small', { textContent: note }));
      };
      editor.append(title, input, list, el('div', { className: 'how' },
        how(false, '今回だけ固定', 'ジョブを変えても、装備できれば残る'),
        how(true, `いつも固定${jobName ? ` (${jobName})` : ''}`, 'ジョブごとに覚える。解除や読み込みで消えない')));
      if (slot.id === 'main' && !(item && item.hands)) {
        // 武器を持たない。サブも空にする (「素手:」の効果は、メインもサブも空のときに効く扱い)
        const bare = el('button', { type: 'button', className: 'copy', textContent: '素手にする' });
        bare.addEventListener('click', () => {
          setFixed('sub', null);
          fix('main', 'bare', pinMode);
        });
        editor.append(el('div', { className: 'bare-row' }, bare, el('span', { textContent: 'サブも空になる' })));
      }
      if (slot.id === 'sub' && getItem(state.fixed.main) === BARE) {
        editor.append(el('p', { className: 'hint', textContent: 'メインが素手のときにサブを固定すると、「素手:」の効果は付きません。' }));
      }
      if (slot.id === 'back' && state.job) {
        // 固定してあるマントの構成を選び直す
        if (item && item.group === 'cape') {
          editor.append(capeEditor(item, (picks) => {
            setFixed('back', capeId(item.capeJob, picks));
            changed();
          }), capeRegister(item, changed));
        }
        // 登録したマント (このジョブの分)。押すと、その構成で固定する
        const mine = myCapes(state.job);
        if (!mine.length) editor.append(el('p', { className: 'hint' }, 'ジョブマントは、', el('a', { href: 'settings.html', textContent: '設定の「ジョブマント」' }), 'で登録できます。'));
        if (mine.length) {
          editor.append(el('div', { className: 'cape-list' }, el('span', { className: 'hint', textContent: '登録したマント' }), ...mine.map((c) => {
            const id = capeId(c.job, c.picks);
            const b = el('button', { type: 'button', className: 'chip' + (state.fixed.back === id ? ' on' : ''), textContent: c.name, title: makeCape(c.job, c.picks)?.aug || '' });
            b.addEventListener('click', () => {
              setFixed('back', id, pinMode);
              changed();
            });
            return b;
          })));
        }
      }
    }

    placeEditor();

    const excluded = profile().excluded.filter((id) => getItem(id));
    $('excluded-box').hidden = !excluded.length;
    $('excluded-title').textContent = `除外中 (${excluded.length})`;
    $('excluded').replaceChildren(...excluded.map((id) => {
      const chip = el('button', { type: 'button', className: 'chip', textContent: nameOf(getItem(id)) + ' ×', title: '候補に戻す' });
      chip.addEventListener('click', () => {
        profile().excluded = profile().excluded.filter((x) => x !== id);
        changed();
      });
      return chip;
    }));
  }

  // 装備を選ぶ欄は、押した部位の右隣に重ねて出す (左の欄の高さを変えない)。狭い画面では、画面の幅に合わせる
  function placeEditor() {
    const editor = $('editor');
    if (!ui.editing) return;
    const target = $('mine').querySelector(`[data-slot="${ui.editing}"]`);
    if (!target) return;
    const grid = $('mine').getBoundingClientRect();
    const at = target.getBoundingClientRect();
    const width = Math.min(360, window.innerWidth - 16);
    const beside = grid.right + 14 + width <= window.innerWidth;
    editor.style.width = width + 'px';
    editor.style.left = (beside ? grid.right + 14 : Math.max(8, window.innerWidth - width - 8)) + 'px';
    const height = editor.offsetHeight;
    const top = beside ? at.top - 40 : at.bottom + 6;
    editor.style.top = Math.max(8, Math.min(top, window.innerHeight - height - 8)) + 'px';
  }

  Object.assign(app, { ACCESSORIES, applyPins, ARMOR, capeEditor, capeRegister, cell, dropPins, findItems, fix, isPinned, placeEditor, renderSide, setFixed, wantedKeys, WEAPONS });
})(window.VanaBuilder);
