// 「設定」の画面 — 「ジョブの育成」のタブ: ギフト・マスターレベル・メリポ。
(function (app) {
  'use strict';

  const { $, changed, chara, data, el, P } = app;

  // ---- ジョブの育成 ----
  const signed = (v, unit) => (v > 0 ? '+' : '') + v + (unit || '');
  // そのジョブが、いまの育成で得る値 (ギフトとメリポ) を短く並べる
  function gainsOf(job, grown) {
    const info = data.innate.jobs[job];
    if (!info) return '';
    const totals = new Map();
    const add = (i, v) => totals.set(i, (totals.get(i) || 0) + v);
    for (const [i, steps] of Object.entries(info.gift)) for (const [jp, v] of steps) if (jp <= grown.jp) add(Number(i), v);
    if (grown.jp >= P.MAX_JP) for (let k = 0; k < info.jp.length; k += 2) add(info.jp[k], info.jp[k + 1]);
    if (grown.merit) for (let k = 0; k < info.merit.length; k += 2) add(info.merit[k], info.merit[k + 1]);
    // 攻・命中のような、どのジョブにもある基本の値は分けて返す (表ではそのジョブらしい値を主に見せる)
    const common = new Set(['攻', '飛攻', '命中', '飛命', '防', '回避', '魔回避', '魔命']);
    const named = [...totals].filter(([, v]) => v).map(([i, v]) => ({ key: data.stats[i].k, value: v, unit: data.stats[i].u }));
    // 値が同じ「攻と飛攻」「命中と飛命」は 1 つにまとめて短くする
    for (const [a, b] of [['攻', '飛攻'], ['命中', '飛命']]) {
      const first = named.find((n) => n.key === a);
      const second = named.find((n) => n.key === b);
      if (first && second && first.value === second.value) {
        first.label = `${a}・${b}`;
        named.splice(named.indexOf(second), 1);
      }
    }
    const order = ['攻', '命中', '防', '回避', '魔命', '魔回避', '飛攻', '飛命'];
    const text = (list) => list.map((n) => `${n.label || n.key} ${signed(n.value, n.unit)}`).join(' / ');
    return {
      main: text(named.filter((n) => !common.has(n.key))),
      basic: text(named.filter((n) => common.has(n.key)).sort((x, y) => order.indexOf(x.key) - order.indexOf(y.key))),
    };
  }

  // 共通のメリポ。項目ごとに、振った段階を入れる
  function renderShared() {
    const levelOf = (group, item) => P.sharedLevel(chara(), group, item);
    $('shared').replaceChildren(...data.innate.shared.map((group) => {
      const used = group.items.reduce((sum, item) => sum + levelOf(group, item), 0);
      const over = group.limit != null && used > group.limit;
      const head = el('div', { className: 'shared-label' }, group.label,
        group.limit != null ? el('span', { className: 'limit' + (over ? ' over' : ''), textContent: ` 合計 ${used} / ${group.limit} 段階` + (over ? ' (振れる数を超えています)' : '') }) : null);
      const fields = group.items.map((item) => {
        const input = el('input', { type: 'number', min: 0, max: item.max, step: 1, value: levelOf(group, item) });
        input.addEventListener('change', () => {
          const level = Math.max(0, Math.min(item.max, Math.round(Number(input.value) || 0)));
          chara().merits[item.id] = level; // 0 も「振っていない」として残す (初期値の最大に戻さない)
          changed();
        });
        const level = levelOf(group, item);
        const total = level * item.per;
        const gain = level ? `${total > 0 ? '+' : ''}${total}${item.i >= 0 ? data.stats[item.i].u : ''}` : '';
        return el('label', { className: 'merit-field' + (level ? ' set' : ''), title: `1 段階あたり ${item.per > 0 ? '+' : ''}${item.per}、最大 ${item.max} 段階` + (item.i < 0 ? '。装備に無いステータスのため、計算には入りません' : '') },
          el('span', { className: 'merit-name', textContent: item.label }), input, el('span', { className: 'merit-gain', textContent: gain }));
      });
      return el('div', { className: 'shared-group' }, head, el('div', { className: 'merit-fields' }, ...fields));
    }));
  }

  function renderJobs() {
    const body = $('jobs');
    body.replaceChildren();
    for (const job of data.jobs) {
      const grown = P.jobSetting(chara(), job.id);
      const update = (patch) => {
        // 保存するのは入力してある数値。マスター済みかどうかは別に持つ
        chara().jobs[job.id] = Object.assign({ jp: grown.raw, master: grown.master, ml: grown.ml, merit: grown.merit }, patch);
        changed();
      };
      const number = (value, max, step, onChange) => {
        const input = el('input', { type: 'number', min: 0, max, step, value });
        input.addEventListener('change', () => onChange(Math.max(0, Math.min(max, Math.round(Number(input.value) || 0)))));
        return input;
      };
      const master = el('input', { type: 'checkbox', checked: grown.master });
      master.addEventListener('change', () => update({ master: master.checked }));
      const merit = el('input', { type: 'checkbox', checked: grown.merit });
      merit.addEventListener('change', () => update({ merit: merit.checked }));
      const hasMerit = data.innate.jobs[job.id] && data.innate.jobs[job.id].merit.length;
      const gains = gainsOf(job.id, grown) || { main: '', basic: '' };
      // そのジョブらしい値を濃い字で、攻・命中などの基本の値を薄い字で、すべて出す。
      // 行の高さを揃えるため 2 行までにし、狭い画面で入りきらない分は「…」にしてマウスを乗せると出す
      const gainText = el('div', { className: 'gain-text', title: [gains.main, gains.basic].filter(Boolean).join(' / ') });
      if (gains.main) gainText.append(el('b', { textContent: gains.main }));
      if (gains.main && gains.basic) gainText.append(' / ');
      if (gains.basic) gainText.append(gains.basic);
      if (!gains.main && !gains.basic) gainText.textContent = '—';
      const gainCell = el('td', { className: 'gain' }, gainText);
      body.append(el('tr', { className: grown.jp || grown.ml ? '' : 'idle' },
        el('td', { className: 'name', textContent: job.ja }),
        // マスター済みのときは数値の代わりに ★ を出す。数値は裏に残してあり、チェックを外すと戻る
        el('td', { className: 'jp' },
          grown.master
            ? el('span', { className: 'stars', textContent: '★★★', title: `ジョブマスター (ジョブポイント ${P.MAX_JP} として数えます)` })
            : number(grown.raw, P.MAX_JP, 5, (jp) => update({ jp })),
          el('label', { className: 'master', title: 'ジョブマスター済みならチェック。入力した数値は消えません' }, master, ' マスター')),
        el('td', null, number(grown.ml, 50, 1, (ml) => update({ ml }))),
        el('td', { className: 'sublv', textContent: P.supportLevel(grown.ml, data.innate.support) }),
        el('td', { className: 'merit' }, hasMerit ? el('label', null, merit, ' 最大まで') : el('span', { className: 'none', textContent: '—', title: 'このジョブには、常に効くジョブ別メリポがありません' })),
        gainCell));
    }
    renderShared();
    $('race').value = chara().race;
    $('unity').value = chara().unity || 'mid';
  }

  Object.assign(app, { renderJobs });
})(window.VanaSettings);
