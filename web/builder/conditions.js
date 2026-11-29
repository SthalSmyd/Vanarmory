// 「セットを組む」の画面 — 上の欄: 条件 (ジョブ・目標・伸ばすステータス) と、保存条件。
(function (app) {
  'use strict';

  const {
    $, applyPins, autoSubLevel, capOf, changed, data, db, directionOf, dropPins, effectiveGoal, el, fixedSetups, getItem, INNATE, manualOpen, number,
    outside, P, signed, state, store, swingTargets, tieType, totalTarget, TP_KINDS, ui, usable } = app;

  // ---- 上段の描画 ----

  // ---- 条件の保存 ----
  // 保存するのは、固定する装備を除いた条件 (ジョブ・サポ・装備以外・目標・WS後TP・選び方・同点のときの型)
  const PRESET_KEYS = ['job', 'sub', 'subLevel', 'targets', 'objective', 'maximize', 'avoidMinus', 'food', 'innate', 'tp', 'tieType'];
  const snapshot = () => JSON.parse(JSON.stringify(Object.fromEntries(PRESET_KEYS.map((key) => [key, state[key]]))));
  const presetSummary = (cond) => {
    const job = (id) => (data.jobs.find((j) => j.id === id) || {}).ja || '';
    const goals = (cond.targets || []).filter((t) => t.goal).map((t) => `${t.k} ${t.goal}`);
    for (const kind of TP_KINDS) if (cond.tp && cond.tp[kind.id] && cond.tp[kind.id].goal != null) goals.push(`${kind.label} ${cond.tp[kind.id].goal} 振り`);
    const grow = cond.objective === 'max' ? (cond.maximize || []).map((m) => m.k) : [];
    return `${job(cond.job)}${cond.sub ? ' / ' + job(cond.sub) : ''}\n目標: ${goals.join('、') || 'なし'}` + (grow.length ? `\n伸ばす: ${grow.join('、')}` : '\n少ない部位で満たす');
  };
  function renderPresets() {
    const list = P.character(store).searches;
    const now = JSON.stringify(snapshot());
    const active = list.find((p) => p.id === ui.activePreset);
    const edited = !!active && JSON.stringify(active.cond) !== now;
    const chips = list.map((preset) => {
      const b = el('button', { type: 'button', className: 'preset' + (preset === active ? ' on' : ''), title: presetSummary(preset.cond) + '\n(押すと、この条件を読み込む)' },
        preset.name, preset === active && edited ? el('span', { className: 'edited', textContent: ' 変更あり', title: '読み込んだあとで条件を変えています' }) : null);
      b.addEventListener('click', () => {
        // いつもの装備は、ジョブごとに入れ替える (ジョブを選び直したときと同じ)
        dropPins();
        Object.assign(state, JSON.parse(JSON.stringify(preset.cond)));
        // ジョブが変わって装備できなくなった固定は外す
        for (const [slot, id] of Object.entries(state.fixed)) if (!getItem(id) || !usable(getItem(id))) delete state.fixed[slot];
        applyPins();
        ui.activePreset = preset.id;
        changed();
      });
      return b;
    });
    const act = (label, title, onClick) => {
      const b = el('button', { type: 'button', className: 'ghost', textContent: label, title });
      b.addEventListener('click', onClick);
      return b;
    };
    const save = act('＋ いまの条件を保存', 'いまの条件に名前を付けて保存する (固定する装備は含まない)', () => {
      if (!state.job) return void ($('status').textContent = 'ジョブを選んでから保存してください。');
      const jobName = data.jobs.find((j) => j.id === state.job).ja;
      const name = (prompt('条件の名前', `${jobName} ${list.filter((p) => p.cond.job === state.job).length + 1}`) || '').trim();
      if (!name) return;
      const preset = { id: P.newId(), name, cond: snapshot() };
      list.push(preset);
      ui.activePreset = preset.id;
      changed();
      $('status').textContent = `条件「${name}」を保存しました。`;
    });
    const tools = active ? [
      edited ? act('上書き', `「${active.name}」を、いまの条件で上書きする`, () => {
        active.cond = snapshot();
        changed();
        $('status').textContent = `条件「${active.name}」を上書きしました。`;
      }) : null,
      act('名前', `「${active.name}」の名前を変える`, () => {
        const name = (prompt('条件の名前', active.name) || '').trim();
        if (!name) return;
        active.name = name;
        changed();
      }),
      act('削除', `「${active.name}」を削除する`, () => {
        if (!confirm(`保存した条件「${active.name}」を削除します。元に戻せません。`)) return;
        P.character(store).searches = list.filter((p) => p !== active);
        ui.activePreset = '';
        changed();
      }),
    ] : [];
    const empty = list.length ? [] : [el('span', { className: 'hint', textContent: 'まだありません' })];
    $('presets').replaceChildren(...chips, ...empty, el('span', { className: 'preset-tools' }, ...tools.filter(Boolean), save));
  }

  function renderConditions() {
    renderPresets();
    $('job').value = state.job;
    $('sub').value = state.sub;
    $('sub-level').value = state.subLevel ?? '';
    $('sub-level').placeholder = autoSubLevel();
    $('sub-level').disabled = !state.sub;
    $('chara').replaceChildren(...store.chars.map((c) => el('option', { value: c.id, textContent: c.name })));
    $('chara').value = store.activeChar;
    $('profile').replaceChildren(...P.character(store).list.map((p) => el('option', { value: p.id, textContent: p.name })));
    $('profile').value = P.character(store).active;
    $('food').value = state.food;
    $('food').title = data.foods.find((f) => f.ja === state.food)?.help ?? '';
    for (const source of INNATE) {
      const toggle = $('innate-' + source.id);
      toggle.classList.toggle('on', state.innate[source.id]);
      const grown = P.jobSetting(P.character(store), state.job);
      const detail = source.id === 'gift' ? (grown.master ? ' (マスター)' : ` (JP ${grown.jp})`) : '';
      toggle.textContent = (state.innate[source.id] ? '✓ ' : '') + source.label + (state.job ? detail : '');
    }

    // 目標。枠の 2 行目に、装備以外で得ている分・上限・読み替えた結果を出す
    const { parts } = outside();
    const dot = () => el('span', { className: 'dot', textContent: '・' });
    const subLine = (notes) => el('span', { className: 'sub' }, ...notes.flatMap((note, index) => (index ? [dot(), note] : [note])));
    const removeButton = (onClick) => {
      const remove = el('button', { type: 'button', className: 'x', textContent: '×', title: '外す' });
      remove.addEventListener('click', onClick);
      return remove;
    };
    for (const old of $('goals').querySelectorAll('.goal')) old.remove();
    for (const target of state.targets) {
      const stat = db.statByKey.get(target.k);
      // 負の値を入れたら「その値以下」。入れる前は、ステータスの性質から向きを示す
      const below = directionOf(stat, target.goal) < 0;
      const cap = capOf(stat, below ? -1 : 1);
      const input = el('input', { type: 'number', step: 'any', placeholder: stat.total ? '1400' : stat.neg ? '-40' : '50', title: below ? 'この値以下にする' : 'この値以上にする', value: target.goal ?? '' });
      input.addEventListener('change', () => {
        target.goal = input.value === '' ? null : Number(input.value);
        changed();
      });
      const notes = [];
      // 装備以外で得ている分 (特性・ギフト・メリポ・食事と、手で足した支援の分)
      const mine = parts.filter((part) => part.i === stat.i);
      if (mine.length) {
        const sum = mine.reduce((total, part) => total + part.value, 0);
        notes.push(el('span', { title: mine.map((part) => `${part.label} ${signed(part.value, stat.u)}`).join('\n') },
          'うち装備以外 ', el('b', { textContent: signed(sum, stat.u) }), ` (${[...new Set(mine.map((part) => part.label))].join('・')})`));
      }
      if (cap) {
        // 上限を超えた目標は、上限に合わせて計算する
        const over = target.goal != null && effectiveGoal(stat, target.goal) !== target.goal;
        notes.push(el('span', { className: over ? 'caution' : '', title: cap.note, textContent: `上限 ${signed(cap.value, stat.u)}` + (over ? ' として計算' : '') }));
      }
      if (stat.total) {
        // 合計値の目標: 固定した装備だけでの値を出す。武器が無いときは、その旨を出す
        const made = totalTarget(stat, 0);
        notes.push(made.error
          ? el('span', { className: 'caution', textContent: `${stat.total.ranged ? 'レンジ' : 'メイン'}の武器を固定すると使えます` })
          : el('span', { title: 'スキル・DEX などの分と、装備以外・固定した装備の分を含む、ステータス画面の値' }, '固定した装備で ', el('b', { textContent: number(made.now) }), ` (${made.kind.ja})`));
      }
      // ロールや歌など、上の「装備以外」に無い支援の分は手で足せる。2 行目の右端に置く
      const buffTitle = 'ロールや歌などの支援効果で得る分を足す (上の「装備以外」に無い分)';
      let buff;
      if (target.base != null || manualOpen.has(target.k)) {
        const manual = el('input', { type: 'number', step: 'any', className: 'extra', placeholder: '0', title: buffTitle, value: target.base ?? '' });
        const close = () => {
          target.base = manual.value === '' ? null : Number(manual.value);
          if (!target.base) {
            target.base = null;
            manualOpen.delete(target.k);
          }
          changed();
        };
        manual.addEventListener('change', close);
        // 何も入れずに離れたら、ボタンに戻す
        manual.addEventListener('blur', () => {
          if (manual.value === '' && target.base == null && manualOpen.delete(target.k)) renderConditions();
        });
        buff = el('label', { className: 'buff' }, '支援など ', manual, removeButton(() => {
          manual.value = '';
          close();
        }));
      } else {
        buff = el('button', { type: 'button', className: 'buff-add', textContent: '＋ 支援など', title: buffTitle });
        buff.addEventListener('click', () => {
          manualOpen.add(target.k);
          renderConditions();
          [...$('goals').querySelectorAll('.goal')].find((g) => g.dataset.key === target.k)?.querySelector('.extra')?.focus();
        });
      }
      const sub = subLine(notes);
      sub.classList.add('split');
      sub.replaceChildren(el('span', null, ...sub.childNodes), buff);
      const goal = el('span', { className: 'goal' },
        el('span', { className: 'main' }, target.k + ' ', el('span', { className: 'op', textContent: below ? '≤' : '≥' }), input,
          stat.u ? el('span', { className: 'unit', textContent: stat.u }) : null,
          removeButton(() => {
            state.targets = state.targets.filter((t) => t !== target);
            changed();
          })),
        sub);
      goal.dataset.key = target.k;
      $('goal-adder').before(goal);
    }

    // 振り数の目標。必要なストアTP に直した内容を 2 行目に出す
    const swingGoals = swingTargets();
    for (const kind of TP_KINDS) {
      const setting = state.tp[kind.id];
      if (setting.goal == null) continue;
      const input = el('input', { type: 'number', min: 1, step: 1, value: setting.goal, title: 'WS後TP から、この回数以内で TP1000 に届くようにする' });
      input.addEventListener('change', () => {
        setting.goal = Math.max(1, Math.floor(Number(input.value) || 1));
        changed();
      });
      const found = swingGoals.find((g) => g.kind === kind);
      const note = found.error
        ? el('span', { className: 'caution', textContent: found.error })
        : el('span', { title: `1 ${kind.hit} ${found.hit} 以上の得TP が要る` }, `${found.setup.label}・${found.wsText} → `, el('b', { textContent: `ストアTP ${signed(found.need)} 以上` }));
      const goal = el('span', { className: 'goal' },
        el('span', { className: 'main' }, `${kind.label}の振り数 `, el('span', { className: 'op', textContent: '≤' }), input, el('span', { className: 'unit', textContent: '振り' }),
          removeButton(() => {
            setting.goal = null;
            changed();
          })),
        subLine([note]));
      goal.dataset.key = 'swings-' + kind.id;
      $('goal-adder').before(goal);
    }

    // WS後TP の欄: 近接と遠隔で別々。数値で入れるか、WS の段数から計算するか。
    // 武器を固定している側と、振り数を目標にした側だけ出す
    const setups = fixedSetups();
    const tpRow = $('tp-row');
    tpRow.replaceChildren();
    const unused = [];
    for (const kind of TP_KINDS) {
      const setting = state.tp[kind.id];
      if (!setups[kind.id] && setting.goal == null) {
        unused.push(kind);
        continue;
      }
      const seg = el('span', { className: 'seg small' }, ...[['value', '数値'], ['hits', 'WS の段数']].map(([mode, label]) => {
        const b = el('button', { type: 'button', className: setting.mode === mode ? 'on' : '', textContent: label });
        b.addEventListener('click', () => {
          setting.mode = mode;
          changed();
        });
        return b;
      }));
      const key = setting.mode === 'hits' ? 'hits' : 'value';
      const input = el('input', { type: 'number', min: key === 'hits' ? 1 : 0, step: 1, className: 'input narrow', value: setting[key] ?? '',
        title: key === 'hits' ? 'WS の段数。初段は通常の 1 ヒットぶん、2 段目以降は 1 段につき 10 として、全段命中で計算します' : 'WS を撃った直後の TP' });
      input.addEventListener('change', () => {
        setting[key] = Math.max(key === 'hits' ? 1 : 0, Math.floor(Number(input.value) || 0));
        changed();
      });
      tpRow.append(el('span', { className: 'tp-entry' }, el('b', { textContent: kind.label }), seg, input, key === 'hits' ? '段' : null));
    }
    if (unused.length) {
      tpRow.append(el('span', { className: 'hint', textContent: unused.length === TP_KINDS.length ? 'メインの武器かレンジを固定すると、得TP と振り数を計算します'
        : unused[0].id === 'ranged' ? '遠隔は、レンジを固定するか「遠隔の振り数」を目標にすると出ます'
        : '近接は、メインの武器を固定するか「近接の振り数」を目標にすると出ます' }));
    }

    // 同じ良さのときの重み: いま使う型を見せる。型はここで選び直せる (重みの中身は設定で変える)
    const weights = P.character(store).weights;
    const usual = state.job ? weights.jobs[state.job] || 'none' : 'none';
    const typeSelect = el('select', { title: '同じ良さのときに使う重みの型。初めは、設定でこのジョブに決めた型' },
      ...weights.types.map((t) => el('option', { value: t.id, textContent: t.name + (t.id === usual ? ' (設定)' : '') })),
      el('option', { value: 'none', textContent: '使わない' + (usual === 'none' ? ' (設定)' : '') }));
    typeSelect.value = state.tieType || usual;
    typeSelect.disabled = !state.job;
    typeSelect.addEventListener('change', () => {
      state.tieType = typeSelect.value === usual ? '' : typeSelect.value;
      changed();
    });
    const type = tieType();
    $('tie-row').replaceChildren(typeSelect,
      el('span', { className: 'hint', textContent: !state.job ? 'ジョブを選ぶと決まります' : type ? type.stats.filter((s) => s.w > 0).map((s) => `${s.k} ×${s.w}`).join('・') || '重みが入っていません' : '重みを使いません' }),
      el('a', { className: 'link', href: 'settings.html', textContent: '設定で変える' }));

    for (const b of $('objective').children) b.classList.toggle('on', b.dataset.value === state.objective);
    $('avoid-minus').checked = !!state.avoidMinus;
    $('maximize-adder').hidden = state.objective !== 'max';
    $('maximize').textContent = state.maximize.length ? '＋ 伸ばすステータスを追加' : '伸ばすステータスを選ぶ';
    // 伸ばすステータスは複数選べる。「値 × 重み」の合計が最大になるように組む
    for (const old of $('objective-row').querySelectorAll('.goal')) old.remove();
    for (const m of state.objective === 'max' ? state.maximize : []) {
      const stat = db.statByKey.get(m.k);
      const weight = el('input', { type: 'number', step: 'any', min: 0, className: 'weight', value: m.weight, title: '重み。大きいほど、このステータスを優先します (ほかとの比率で効きます)' });
      weight.addEventListener('change', () => {
        m.weight = Math.max(0, Number(weight.value) || 0);
        changed();
      });
      const cap = capOf(stat, stat.neg ? -1 : 1);
      $('maximize-adder').before(el('span', { className: 'goal grow' },
        el('span', { className: 'main' }, stat.k + ' ', el('span', { className: 'op', textContent: '×' }), weight,
          removeButton(() => {
            state.maximize = state.maximize.filter((x) => x !== m);
            changed();
          })),
        // 上限に届いたら、それ以上は伸ばさない
        subLine([cap ? el('span', { title: cap.note, textContent: `重み・上限 ${signed(cap.value, stat.u)} まで` }) : el('span', { textContent: '重み' })])));
    }
  }

  Object.assign(app, { renderConditions });
})(window.VanaBuilder);
