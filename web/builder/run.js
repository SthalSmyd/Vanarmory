// 「セットを組む」の画面 — セットを探す: 条件から計算への頼み方を作り、solver に渡す。
(function (app) {
  'use strict';

  const {
    $, baseOf, capeName, capOf, contextFor, currentWho, data, db, effectiveGoal, eligible, fixedEquip, getItem, makeCape, myCapes, outside,
    ownedMode, P, profile, SLOT_LIST, solve, state, swingTargets, tieType, totalTarget, ui, wantedKeys, withBare } = app;

  // ---- アンバスケードのマント: 目標に合う構成を作る ----
  // 付与は 5 種類のアイテムにつき 1 項目ずつ。選んだ項目の番号を id に入れておき、
  // 固定や除外を保存したあとでも同じマントを作り直せるようにする (-1 は「付けない」)
  // 目標や伸ばすステータスに効く項目だけを組み合わせる。効く項目が無いアイテムは付けない
  function capeVariants(job, wanted) {
    let combos = [[]];
    for (const group of data.capes.augments) {
      const useful = [];
      group.options.forEach((option, index) => {
        for (let k = 0; k < option.s.length; k += 2) {
          const sign = wanted.get(option.s[k]);
          if (sign && sign * option.s[k + 1] > 0) return void useful.push(index);
        }
      });
      if (!useful.length) useful.push(-1);
      combos = combos.flatMap((c) => useful.map((u) => [...c, u]));
    }
    // 登録していない構成には made の印を付ける (同じ良さなら、実際にある装備のほうを選ばせる)
    return combos.filter((c) => c.some((u) => u >= 0)).map((c) => makeCape(job, c)).filter(Boolean).map((cape) => Object.assign(cape, { made: !capeName(job, cape.picks) }));
  }

  // ---- 計算 ----

  function tieWeights() {
    const type = tieType();
    return (type ? type.stats : []).filter((s) => s.w > 0 && db.statByKey.has(s.k)).map((s) => {
      const stat = db.statByKey.get(s.k);
      const sign = stat.neg ? -1 : 1;
      return { i: stat.i, weight: s.w, sign, cap: capOf(stat, sign)?.value ?? null };
    });
  }

  // generate = true のときは、登録したマントに加えて、目標に合う構成のマントも作って候補にする
  function request(generate) {
    const targets = state.targets.filter((t) => t.goal != null && t.goal !== 0).map((t) => ({ k: t.k, goal: t.goal }));
    // 振り数の目標は、必要なストアTP として足す (ストアTP の目標があれば、高いほうを使う)
    for (const goal of swingTargets()) {
      if (goal.error || goal.need <= 0) continue;
      const mine = targets.find((t) => t.k === 'ストアTP');
      if (mine) mine.goal = Math.max(mine.goal, goal.need);
      else targets.push({ k: 'ストアTP', goal: goal.need });
    }
    let fixed = {};
    for (const [slot, id] of Object.entries(state.fixed)) fixed[slot] = getItem(id);
    fixed = withBare(fixed);

    // マントは、目標と伸ばすステータスに合わせて構成を作る
    const wanted = new Map(targets.flatMap((t) => wantedKeys(t.k).map((i) => [i, t.goal < 0 ? -1 : 1])));
    const growing = state.objective === 'max' ? state.maximize.filter((m) => m.weight > 0) : [];
    for (const m of growing) {
      const stat = db.statByKey.get(m.k);
      if (!wanted.has(stat.i)) wanted.set(stat.i, stat.neg ? -1 : 1);
    }
    // 登録したマントが、この目標に「合う」か。アイテム 5 種のうち、目標や伸ばすステータスに効く項目を付けられる
    // ものの数を数え、その半分以上で実際に効く項目を付けていれば、合うとみなす
    // (TP 用のマントを、WS 向けの目標に使わないようにする。効く項目が 1 つも無い目標では、どれも合うとみなす)
    const helps = (option) => {
      if (!option) return false;
      for (let k = 0; k < option.s.length; k += 2) {
        const sign = wanted.get(option.s[k]);
        if (sign && sign * option.s[k + 1] > 0) return true;
      }
      return false;
    };
    const possible = data.capes.augments.filter((group) => group.options.some(helps)).length;
    const registered = myCapes(state.job);
    const fitting = registered
      .filter((c) => c.picks.filter((pick, g) => helps(data.capes.augments[g].options[pick])).length >= Math.ceil(possible / 2))
      .map((c) => makeCape(state.job, c.picks)).filter(Boolean);
    // 頭・胴・両手・両脚・両足は IL119 だけ。そのうえで、選んだ設定の範囲にある装備だけを使う
    // 「マイナスのある装備を使わない」: 命中-10 のように、普通は増える性能が減る装備を自動の候補から外す
    // (被ダメージや敵対心のように、もともと小さいほど良いものは対象外。条件つきの効果も見ない)
    const hasMinus = (item) => {
      for (const [i, v] of item.m) if (typeof v === 'number' && v < 0 && !data.stats[i].neg && !data.stats[i].scoped) return true;
      return false;
    };
    // 持っている装備の使い方 (設定で Moglist の書き出しを読み込んであるとき):
    //   実物のオーグメントで計算する … 持っている装備は、実物から作った候補 (item.owned) だけを使い、元の装備は使わない
    //   持っている装備だけを使う     … 持っていない装備は使わない。コンテンツとジョブ専用装束の範囲は見ない
    const own = ownedMode();
    const range = own && own.only
      ? Object.assign({}, profile(), { contents: {}, tiers: Object.fromEntries(P.JOB_SETS.map(([id, , max]) => [id, max])) })
      : profile();
    const inRange = (item) => {
      if (!own) return P.allow(range, item, data.contents);
      if (item.group === 'cape') return true; // 登録した・作ったマント。候補に入れるかどうかは、下の back で決めてある
      if (item.owned) return own.augs;
      const mine = own.mine.baseIds.has(baseOf(item));
      if (mine && own.augs) return false;
      if (own.only && !mine) return false;
      return P.allow(range, item, data.contents);
    };
    // 除外と固定は、持っている装備の写し (id が own:番号:…) と元の装備 (id が番号) を、同じ装備として見る。
    // 見ないと、片方の形で除外・固定したものが、もう片方の形で候補に戻ってくる
    const excludedOwn = new Set();
    const excludedPlain = new Set();
    for (const id of profile().excluded) {
      const item = getItem(id);
      if (!item) continue;
      (String(id).startsWith('own:') ? excludedOwn : excludedPlain).add(baseOf(item));
    }
    const fixedItems = Object.values(fixed).filter(Boolean);
    const sameAsFixed = (item) => {
      const base = baseOf(item);
      // 元の装備の形の候補: 写しの形で固定してあれば、同じもの
      if (!item.owned) return fixedItems.some((f) => f.owned && baseOf(f) === base);
      // 写しの形の候補: 元の装備の形で固定した数だけ、持っている数から引く (2 個持っていれば、もう 1 個は使える)
      const spent = fixedItems.filter((f) => !f.owned && baseOf(f) === base).length;
      if (!spent) return false;
      const free = own.mine.items.filter((i) => baseOf(i) === base && !fixedItems.includes(i));
      return free.indexOf(item) >= free.length - spent;
    };
    const otherForm = (item) => (item.owned ? excludedPlain : excludedOwn).has(baseOf(item)) || (!!own && sameAsFixed(item));
    const allow = (item) => (item.group === 'cape' || eligible(item)) && inRange(item) && !(state.avoidMinus && hasMinus(item)) && !otherForm(item);
    // 背: 持っているジョブマントを実物で計算するとき、または持っている装備だけのときは、マントの構成を作らない (登録したマントは使う)
    const capePlain = data.items.find((i) => i.ja === data.capes.names[state.job] && !i.rank);
    const realCape = !!own && (own.only || (own.augs && !!capePlain && own.mine.baseIds.has(capePlain.id)));
    // 登録したマントは「持っているマント」なので、そのときも候補に入れる。持っている実物と中身が同じものは、実物のほうを使う
    const sameStats = (a, b) => a.m.size === b.m.size && [...a.m].every(([i, v]) => b.m.get(i) === v);
    const realCapes = own && own.augs && capePlain ? own.mine.items.filter((i) => baseOf(i) === capePlain.id) : [];
    const registeredOnly = fitting.filter((cape) => !realCapes.some((real) => sameStats(real, cape)));
    const back = !profile().cape ? [] : realCape ? registeredOnly : fitting.length && !generate ? fitting : fitting.concat(capeVariants(state.job, wanted));
    const extra = back.length ? { back } : {};
    if (own && own.augs) for (const slot of SLOT_LIST) extra[slot.id] = (extra[slot.id] || []).concat(own.mine.items);
    return {
      job: state.job,
      level: 'all', // 部位ごとの条件は allow で見ている
      // 合計値の目標は、固定した武器から、元になるステータスを重み付きで足した目標に直す (武器が無ければ外す)
      targets: targets.map((t) => {
        const stat = db.statByKey.get(t.k);
        if (!stat.total) return { i: stat.i, goal: effectiveGoal(stat, t.goal) };
        const made = totalTarget(stat, t.goal);
        return made.error ? null : { mix: made.mix, goal: made.goal, k: t.k, shown: t.goal };
      }).filter(Boolean),
      objective: state.objective,
      // 伸ばすステータス: 番号、重み、上限 (あれば)
      maximize: growing.map((m) => {
        const stat = db.statByKey.get(m.k);
        return { i: stat.i, weight: m.weight, cap: capOf(stat, stat.neg ? -1 : 1)?.value ?? null };
      }),
      fixed,
      excluded: new Set(profile().excluded),
      base: outside().base,
      // 登録したマントのうち、この目標に合うものがあれば、まずその中から選ぶ。合うものが無いときと、
      // 合うマントでは目標に届かないとき (run が generate を付けて呼び直す) は、目標に合う構成を作る
      extra,
      ownCapes: !realCape && fitting.length > 0 && !generate,
      // 同じ良さの組み合わせの中から選ぶための重み
      tie: tieWeights(),
      noFit: !realCape && registered.length > 0 && !fitting.length, // 登録はあるが、合うものが無かった
      allow,
      sets: data.sets,
    };
  }

  // 計算は HiGHS (整数計画法のソルバー) に解かせる。5 MB あるので、画面を出したあとで読み込む。
  // 読み込めなかったときと、index.html?dp=1 で開いたとき (比べる用) は、以前の計算 (solver.js) を使う
  const forceOld = new URLSearchParams(location.search).has('dp');
  const loadScript = (src) => new Promise((ok, ng) => {
    document.head.append(Object.assign(document.createElement('script'), { src, onload: ok, onerror: () => ng(new Error(src)) }));
  });
  const scriptsReady = forceOld ? Promise.resolve(false)
    : Promise.all([loadScript('vendor/highs.js'), loadScript('vendor/highs-wasm.js'), loadScript('solver-ilp.js')]).then(() => true, () => false);
  // HiGHS は別のスレッド (Web Worker) で動かす。画面のスレッドで解くと、答えが出るまで画面が固まるため。
  // Worker を作れない環境では、画面のスレッドで動かす。計算に失敗した Worker は捨てて、次の計算で作り直す
  let highsPromise = null;
  function highsReady() {
    if (!highsPromise) {
      highsPromise = scriptsReady.then((ok) => {
        if (!ok) return null;
        const ILP = window.VanaSolverILP;
        return ILP.worker(window.Module, window.HIGHS_WASM_BASE64)
          .catch(() => ILP.load(window.Module, window.HIGHS_WASM_BASE64))
          .catch(() => null);
      });
    }
    return highsPromise;
  }
  highsReady();

  function run() {
    const problem = !state.job ? 'ジョブを選んでください。'
      : !state.targets.some((t) => t.goal) && !swingTargets().some((g) => !g.error) ? '目標のステータスと値を入れてください。'
      : state.objective === 'max' && !state.maximize.some((m) => m.weight > 0) ? '伸ばすステータスを選んでください。'
      : state.targets.filter((t) => t.goal && db.statByKey.get(t.k).total).map((t) => totalTarget(db.statByKey.get(t.k), t.goal).error).find(Boolean) || '';
    if (problem) {
      // 目標が無くても、固定した装備があれば、そのままカードで出す
      if (state.job && Object.keys(fixedEquip()).length && /目標のステータス/.test(problem) && app.leaveDraft()) {
        ui.viewing = 'fixed';
        app.renderFixedView();
        app.renderSaved();
        $('status').textContent = '目標が無いので、固定中の装備をそのまま出しました。';
        if (ui.viewCard) ui.viewCard.scrollIntoView({ block: 'nearest' });
        return;
      }
      $('status').textContent = problem;
      return;
    }
    $('solve').disabled = true;
    $('status').textContent = '計算中…';
    // 「計算中」を先に画面へ出してから計算する (HiGHS の読み込みがまだなら、終わるのを待つ)
    setTimeout(async () => {
      const highs = await highsReady();
      const started = performance.now();
      const startedVersion = ui.version;
      // 結果を出したときの条件 (ステータスの表示に使う)
      const who = currentWho();
      let old = false;
      const solveWith = async (request) => {
        let found = null;
        if (highs) {
          try {
            found = await window.VanaSolverILP.solve(highs, db, request, { onProgress: (count) => ($('status').textContent = `計算中… 候補 ${count} 件`) });
          } catch (error) {
            console.error(error); // 解けなかったときは、以前の計算に任せる
            if (highs.alive && !highs.alive()) highsPromise = null;
          }
        }
        if (!found) {
          old = true;
          found = solve(db, request);
        }
        return found;
      };
      let req = request(false);
      let result = await solveWith(req);
      // 登録したマントでは目標に届かないときは、目標に合う構成のマントを作って探し直す
      let madeCape = req.noFit ? '登録したマントに、この目標に合うものが無かったので' : '';
      if (req.ownCapes && !result.reached) {
        req = request(true);
        result = await solveWith(req);
        madeCape = '登録したマントでは目標に届かなかったので';
      }
      ui.lastResult = { req, who, context: contextFor(who), result, madeCape };
      // 前の候補を比較に入れていたら外す (候補の番号が変わるため)
      ui.compare = ui.compare.filter((key) => !key.startsWith('c'));
      ui.saving = null;
      ui.selected = null;
      $('solve').disabled = false;
      const sure = !result.sets.length ? '' : !result.reached ? '・目標に届かず' : result.exact ? '・最良と確認済み' : '・途中で打ち切り';
      $('status').textContent = `${result.sets.length} 件・${((performance.now() - started) / 1000).toFixed(2)} 秒${sure}` + (old ? ' (以前の計算)' : '')
        // 計算している間も画面は動くので、その間に条件を変えられる
        + (ui.version !== startedVersion ? '。計算中に条件が変わりました。「セットを探す」で更新します' : '');
      app.renderResults();
    }, 30);
  }

  Object.assign(app, { run });
})(window.VanaBuilder);
