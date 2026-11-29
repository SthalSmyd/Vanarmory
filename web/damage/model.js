// 「ダメージ」の画面 — セットを計算できる形にして、通常攻撃・遠隔・WS のダメージを出す (式そのものは damage.js)。
(function (app) {
  'use strict';

  const { B, buffsFor, BUILDER, D, data, db, P, S, state, store, totalsOf, TP } = app;

  // ---- セットを、計算できる形にする ----
  // key: 'fixed' = 「セットを組む」で固定中の装備、そのほか = 保存したセットの id
  function builderState() {
    try { return JSON.parse(localStorage.getItem(BUILDER) || 'null'); } catch { return null; }
  }
  function sourceOf(key) {
    if (key === 'fixed') {
      const b = builderState();
      if (!b || !b.job) return null;
      const ml = P.jobSetting(P.character(store), b.job).ml;
      const who = {
        job: b.job, sub: b.sub === b.job ? 0 : b.sub || 0,
        subLevel: b.subLevel != null ? b.subLevel : P.supportLevel(ml, data.innate.support),
        food: b.food || '', innate: Object.assign({ trait: true, gift: true, merit: true }, b.innate),
      };
      return { name: '固定中の装備', who, equip: b.fixed || {} };
    }
    const saved = P.character(store).sets.find((x) => x.id === key);
    return saved ? { name: saved.name, who: saved.who, equip: saved.equip } : null;
  }
  // ---- 武器の効果 (アフターマス、倍撃、隠しの WS ダメージ) ----
  // 出典: FF11用語辞典「アフターマス」https://wiki.ffo.jp/html/15869.html 、「ミシックウェポン」https://wiki.ffo.jp/html/15876.html 、
  //       BG-wiki の Relic / Empyrean / Mythic / Prime Aftermath と、各武器 (Level 119 III) のページ
  const ERGON = new Set(['エピオラトリー', 'イドリス']); // アフターマスはミシックと同じ形だが、WS の隠し効果は無い
  function weaponEffects(item, level) {
    // atk・ratk は攻撃力・飛攻の + %、jh はアビリティのヘイスト (支援・アビリティの分と同じ枠に足す)
    const none = { family: null, flat: [], atk: 0, ratk: 0, jh: 0, scale: 1, first: 0, twice: 0, thrice: 0, limit: 0, hidden: 0, chain: 0, notes: [] };
    if (!item) return none;
    const keys = [...item.m.keys()].map((i) => data.stats[i].k).filter((k) => k.startsWith('アフターマス'));
    // プライムウェポンは、強化の段階を別の装備として持つ (group は空)。そのほかは、強化した状態 (group が ultimate) のときだけ
    if (!keys.length || (item.group !== 'ultimate' && !keys.some((k) => /物理ダメージ上限/.test(k)))) return none;
    const has = (re) => keys.some((k) => re.test(k));
    const out = Object.assign({}, none, { flat: [], notes: [] });
    out.family = has(/飛命\+\/飛攻\+\/時々/) ? 'mythic-ranged' : has(/時々[23]倍撃$/) ? 'empyrean' : has(/時々2(-3)?回攻撃/) ? 'mythic' : has(/連携ボーナス|究極連携/) ? 'aeonic' : has(/物理ダメージ上限/) ? 'prime' : 'relic';
    // 対応する WS のダメージ+ (隠し効果)。武器の強化で付く「WS 名:ダメージ」とは別に掛かる
    out.hidden = out.family === 'relic' ? 40 : (out.family === 'mythic' && !ERGON.has(item.ja)) || out.family === 'mythic-ranged' || out.family === 'empyrean' ? 30 : 0;
    // レリックウェポン: メインの 1 発目が 13% で 3 倍撃 (アフターマスに関係なく出る)
    if (out.family === 'relic') { out.first = 0.13 * 2; out.notes.push('レリックウェポン: 13% で 3 倍撃 (近接はメインの 1 発目だけ。WS には乗らない)'); }
    if (!level) return out;
    if (out.family === 'relic') {
      // 「アフターマス:命中+15」のように、値が書いてあるものを足す。「アフターマス(ペット含む):攻+10%」(ガトラー) も同じ。
      // 「攻+5%」「飛攻+10%」は攻撃力の割合 (支援の 攻 + % と同じ枠)、「ヘイスト+10%」(アポカリプス) はアビリティのヘイストの枠
      // (BG-wiki の各武器 Level 119 III のページ。アポカリプスは「10% Job Ability Haste」)
      const shown = [];
      for (const [i, value] of item.m) {
        const stat = data.stats[i];
        const found = /^アフターマス(?:\(ペット含む\))?:(.+)$/.exec(stat.k);
        if (!found || typeof value !== 'number') continue;
        const name = found[1] === 'クリティカルダメージ' ? 'クリティカルヒットダメージ' : found[1];
        const percent = stat.u === '%';
        if (percent && name === '攻') out.atk += value;
        else if (percent && name === '飛攻') out.ratk += value;
        else if (name === 'ヘイスト') out.jh += value;
        else {
          const target = db.statByKey.get(name);
          if (!target) continue;
          out.flat.push([target.i, value]);
        }
        shown.push(`${name}${value < 0 ? '' : '+'}${value}${percent ? '%' : ''}` + (name === 'ヘイスト' ? ' (アビリティの枠)' : ''));
      }
      out.notes.push('アフターマス: ' + shown.join(' '));
    } else if (out.family === 'empyrean') {
      const rate = [0.3, 0.4, 0.5][level - 1];
      const times = has(/時々3倍撃/) ? 3 : 2;
      out.scale = 1 + rate * (times - 1);
      out.notes.push(`アフターマス Lv${level}: 通常攻撃が ${rate * 100}% で ${times} 倍撃 (WS には乗らない)`);
    } else if (out.family === 'mythic') {
      // 「アフターマス:魔命+/命中+/時々2-3回攻撃」の並びが、左から Lv1・Lv2・Lv3 の効果 (武器ごとに違う)。
      // 命中+・魔命+ は 30〜49、攻+ は 40〜99 (その段階の中で、撃ったときの TP に比例)。魔命・魔攻は、物理の計算に関係しない
      if (level < 3) {
        const order = (keys.find((k) => k.includes('/')) || '').replace(/^アフターマス[^:]*:/, '').split('/').map((name) => name.replace(/\+$/, ''));
        const name = order[level - 1] || '';
        const value = name === '攻' ? 40 : 30;
        if (name === '命中' || name === '攻') {
          out.flat.push([db.statByKey.get(name).i, value]);
          out.notes.push(`アフターマス Lv${level}: ${name}+${value} (TP ${level}000 で撃ったときの値。TP ${level}999 で +${name === '攻' ? 99 : 49})`);
        } else out.notes.push(`アフターマス Lv${level}: ${name}+ (物理の計算に関係しないので、入れていません)`);
      }
      if (level === 3) {
        if (has(/時々2-3回攻撃/)) { out.twice = 40; out.thrice = 20; } else out.twice = 60;
        out.notes.push(`アフターマス Lv3: 時々 2 回攻撃 ${out.twice}%` + (out.thrice ? `、3 回攻撃 ${out.thrice}%` : '') + ' (WS の 1 段目にも乗る)');
      }
    } else if (out.family === 'mythic-ranged') {
      if (level === 1) { out.flat.push([db.statByKey.get('飛命').i, 30]); out.notes.push('アフターマス Lv1: 飛命+30 (TP 1000 で撃ったときの値)'); }
      if (level === 2) { out.flat.push([db.statByKey.get('飛攻').i, 40]); out.notes.push('アフターマス Lv2: 飛攻+40 (TP 2000 で撃ったときの値)'); }
      if (level === 3) {
        const triple = has(/時々2-3倍撃/);
        out.scale = triple ? 1 + 0.4 * 1 + 0.2 * 2 : 1 + 0.4;
        out.notes.push(`アフターマス Lv3: 通常の射撃が 40% で 2 倍撃` + (triple ? '、20% で 3 倍撃' : '') + ' (WS には乗らない)');
      }
    } else if (out.family === 'aeonic') {
      out.chain = [3, 5, 10][level - 1];
      out.notes.push(`アフターマス Lv${level}: 連携ボーナス+${out.chain}%`);
    } else if (out.family === 'prime') {
      // 物理ダメージ上限+ は、武器の強化の段階で決まり、撃ったときの TP 1000〜3000 に比例して上がる:
      // 第 3 段階 2〜8%、第 4 段階 4〜10%、第 5 段階 6〜12% (BG-wiki https://www.bg-wiki.com/ffxi/Aftermath 。武器の説明文には値が無い)。
      // Lv1・2・3 は、TP 1000・2000・3000 で撃ったときの値。段階は、データの prime (tools/build-data.mjs が入手元の資料から付ける)
      const stage = item.prime || 0;
      const top = { 3: 8, 4: 10, 5: 12 }[stage] || 0;
      out.limit = top ? top - 3 * (3 - level) : 0;
      out.notes.push(top ? `アフターマス Lv${level}: 物理ダメージ上限+${out.limit}% (第 ${stage} 段階。TP ${level}000 で撃ったときの値)` : 'アフターマスの物理ダメージ上限+ は、武器の段階が分からないため、入れていません');
    }
    return out;
  }

  // who は、通常攻撃用のセットのもの (WS 用のセットも、同じジョブ・サポ・食事で計算する)
  function build(source, who) {
    let equip = {};
    for (const [slot, id] of Object.entries(source.equip)) {
      const item = S.getItem(id);
      if (item) equip[slot] = item;
    }
    equip = S.withBare(equip);
    const effects = weaponEffects(state.mode === 'ranged' ? equip.range : equip.main, Number(state.aftermath) || 0);
    const buffs = buffsFor(who, equip.main);
    // 武器のアフターマスの、攻撃力の + % とアビリティのヘイストは、支援・アビリティの分と同じ枠に足す
    buffs.atk += effects.atk;
    buffs.ratk += effects.ratk;
    buffs.jh += effects.jh;
    const person = Object.assign({}, who, { manual: [...state.manual.map((m) => [db.statByKey.get(m.k).i, Number(m.v) || 0]), ...effects.flat, ...buffs.flat] });
    const set = Object.assign({ equip }, totalsOf(equip, S.outsideFor(person).base, data.sets));
    return { set, context: S.contextFor(person), who: person, name: source.name, effects, buffs };
  }

  // モンクのジョブポイントの項目 (使い切っているときだけ数える)。
  //   蹴撃効果アップ: 蹴撃の攻 +2・命中 +1 × 20 段階。猫足立ち効果アップ: 猫足立ち中の蹴りの D値 +1 × 20 段階 (双竜脚・闘魂旋風脚にも効く)
  // 出典: FF11用語辞典 https://wiki.ffo.jp/html/3265.html https://wiki.ffo.jp/html/15342.html 、BG-wiki https://www.bg-wiki.com/ffxi/Monk
  const kickPoints = (built) => {
    const c = built.context;
    const full = c.job === 2 && c.gifts !== false && c.jp >= P.MAX_JP;
    return { attack: full ? 40 : 0, accuracy: full ? 20 : 0, foot: full && built.buffs.foot ? 20 : 0 };
  };

  // ---- 手ごとの値 ----
  const stat = (totals, key) => S.totalOf(totals, key);
  const kindOf = (item) => item && data.combat.skills.find((k) => k.id === item.skill);
  const capKind = (kind) => (kind.kind === 'h2h' ? 'h2h' : kind.ja === '両手刀' ? 'gkt' : kind.ja === '両手鎌' ? 'scythe' : kind.kind === 'two' ? 'two' : 'one');

  // セットの、近接の手 (メインと、二刀流のサブ・格闘のもう片方)。メインが近接の武器でなければ null
  // 遠隔: レンジの武器 (無ければ投てきの矢弾) で撃つ。形は近接の handsOf と同じで、ranged の印を付ける
  function shooterOf(built) {
    const { set, context } = built;
    const values = S.combatValues(set, context, true);
    if (!values) return null;
    const sheet = S.sheetValues(set, context);
    const total = (key) => sheet.values[key].white + sheet.values[key].green;
    const range = kindOf(set.equip.range) && kindOf(set.equip.range).kind === 'ranged' ? set.equip.range : null;
    const ammo = set.equip.ammo || null;
    const weapon = range || ammo;
    const trait = context.traits ? D.limitTrait(context.job, context.sub, context.subLevel) : 0;
    const limitPercent = stat(set.totals, '物理ダメージ上限') + built.effects.limit;
    const ammoDamage = ammo && ammo !== weapon ? stat(ammo.m, 'D') : 0;
    const main = {
      weapon, kind: values.kind, skill: values.skill, isSub: false, ranged: true,
      damage: stat(weapon.m, 'D') + ammoDamage, rankDamage: stat(weapon.m, 'D'),
      raw: values.rawAttack, pct: built.buffs.ratk / 100, attack: Math.floor(values.rawAttack * (1 + built.buffs.ratk / 100)), accuracy: values.accuracy.total,
      cap: D.limitOf(values.kind.ja === '射撃' ? 'gun' : 'bow', trait, limitPercent), hitCap: 95,
      // 撃つ速さは武器の隔だけで決まり、得 TP は武器 + 矢弾の隔で決まる
      shotDelay: S.delayOf(weapon), tpDelay: S.delayOf(weapon) + (ammo && ammo !== weapon ? S.delayOf(ammo) : 0),
    };
    return {
      ranged: true, kind: values.kind, main, sub: null, sheet, total, trait, limitPercent,
      crit: stat(set.totals, 'クリティカルヒット'),
      critDamage: stat(set.totals, 'クリティカルヒットダメージ') + stat(set.totals, 'クリティカルヒットダメージアップ'),
      multi: {},
    };
  }

  function handsOf(built) {
    if (state.mode === 'ranged') return shooterOf(built);
    const { set, context } = built;
    const main = set.equip.main;
    const kind = kindOf(main);
    if (!kind || kind.kind === 'ranged') return null;
    const sheet = S.sheetValues(set, context);
    const total = (key) => sheet.values[key].white + sheet.values[key].green;
    const job = sheet.job;
    const smiteOf = (jobId, level) => ((data.innate.smite || {})[jobId] || []).reduce((n, [at, value]) => (at <= level ? value : n), 0);
    const off = kind.kind !== 'h2h' && set.equip.sub && set.equip.sub.skill > 0 && kindOf(set.equip.sub) && kindOf(set.equip.sub).kind === 'one' ? set.equip.sub : null;
    const trait = context.traits ? D.limitTrait(context.job, context.sub, context.subLevel) : 0;
    const limitPercent = stat(set.totals, '物理ダメージ上限') + built.effects.limit;
    const hand = (weapon, other, isSub) => {
      const k = kindOf(weapon);
      const skillStat = db.statByKey.get(k.ja + 'スキル');
      const rating = (data.combat.ratings[job.en] || {})[k.ja];
      // スキル: ジョブの上限 + マスターレベル + 装備・メリポなど。もう片方の手の武器に付いているスキルは除く
      let skill = (rating ? data.combat.caps[rating] + context.ml : 0) + (skillStat ? set.totals.get(skillStat.i) || 0 : 0);
      if (other && other !== weapon && skillStat) skill -= other.m.get(skillStat.i) || 0;
      const weaponDamage = stat(weapon.m, 'D');
      const h2h = k.kind === 'h2h';
      const smite = !isSub && (k.kind === 'two' || h2h) && context.traits
        ? Math.max(smiteOf(context.job, 99), context.sub ? smiteOf(context.sub, context.subLevel) : 0) : 0;
      const raw = B.attack({ skill, str: total('STR'), flat: stat(set.totals, '攻'), hands: h2h ? 'h2h' : isSub ? 'off' : k.kind });
      return {
        weapon, kind: k, skill, isSub,
        damage: h2h ? D.bareDamage(skill) + weaponDamage : weaponDamage,
        rankDamage: h2h ? weaponDamage + 3 : weaponDamage,
        // 攻撃力の % (スマイト、バーサク、カオスロールなど) は、足し合わせてから 1 回だけ掛ける
        raw, pct: smite / 256 + built.buffs.atk / 100, attack: Math.floor(raw * (1 + smite / 256 + built.buffs.atk / 100)),
        accuracy: B.accuracy({ skill, dex: total('DEX'), flat: stat(set.totals, '命中') }),
        cap: D.limitOf(capKind(k), trait, limitPercent),
        hitCap: !isSub && (k.kind === 'one' || h2h) ? 99 : 95,
      };
    };
    const first = hand(main, off, false);
    // 格闘は、左右とも同じ武器・同じ値で殴る
    const second = kind.kind === 'h2h' ? Object.assign({}, first, { isSub: true }) : off ? hand(off, main, true) : null;
    return {
      kind, main: first, sub: second, sheet, total, trait, limitPercent,
      crit: stat(set.totals, 'クリティカルヒット'),
      critDamage: stat(set.totals, 'クリティカルヒットダメージ') + stat(set.totals, 'クリティカルヒットダメージアップ'),
      multi: { doubleAttack: stat(set.totals, 'ダブルアタック'), tripleAttack: stat(set.totals, 'トリプルアタック'), quadAttack: stat(set.totals, 'クワッドアタック') },
    };
  }

  const enemy = () => {
    const v = state.values;
    const n = (id) => Number(v[id]) || 0;
    const down = buffsFor(null);
    return { def: Math.max(1, n('def') * (1 - down.def / 100)), eva: n('eva') - down.eva, down, vit: n('vit'), agi: n('agi'), taken: Math.max(0, 1 + n('taken') / 100), gap: n('gap'), int: n('int'), mnd: n('mnd'), mdef: n('mdef'), mtaken: Math.max(0, 1 + n('mtaken') / 100),
      // 斬・突・打への弱点と耐性 (倍率)。欄が空 (古い保存) のときは等倍
      kinds: Object.fromEntries(['slash', 'pierce', 'blunt'].map((k) => [k, v[k] == null || v[k] === '' ? 1 : Math.max(0, n(k) / 100)])) };
  };

  // 通常攻撃 (通常攻撃用のセット)
  function autoOf(built) {
    const h = handsOf(built);
    if (!h) return null;
    if (h.ranged) return shotsOf(built, h);
    const foe = enemy();
    const crit = D.critRate(h.total('DEX') - foe.agi, h.crit);
    const one = (hand) => {
      const fstr = D.fstr(h.total('STR') - foe.vit, hand.rankDamage);
      const ratio = D.ratioOf(hand.attack, foe.def, foe.gap);
      // 敵の弱点・耐性は、その手の武器の種類で掛ける
      const type = D.damageType(hand.kind.ja, hand.weapon.ja);
      return {
        hand, fstr, ratio, type, typeScale: foe.kinds[type],
        hitRate: D.hitRate(hand.accuracy, foe.eva, hand.hitCap, foe.gap),
        hit: D.hit({ base: hand.damage + fstr, ratio, cap: hand.cap, crit, critDamage: h.critDamage, taken: foe.taken * foe.kinds[type] }),
      };
    };
    const fx = built.effects;
    const hands = [one(h.main), h.sub && one(h.sub)].filter(Boolean);
    // 武器の効果は、その武器で殴る手だけ (格闘は左右とも)
    hands.forEach((hand, i) => {
      if (i > 0 && h.kind.kind !== 'h2h') return;
      hand.scale = fx.scale;
      if (fx.twice || fx.thrice) hand.multi = Object.assign({}, h.multi, { twice: fx.twice, thrice: fx.thrice });
    });
    // 蹴撃 (格闘だけ)。両手のあとに 1 ラウンド 1 回の判定。蹴りの D値は 素手の D値 + 蹴撃攻撃力 で、武器の D値は入らない。
    // 猫足立ち中は、武器の D値も入り、蹴りの攻撃力が 25/256 上がる (発動率 +20% と D値 +20 は、支援の値として合計に入っている)
    let kick = null;
    const kickRate = h.kind.kind === 'h2h' ? Math.min(100, Math.max(0, stat(built.set.totals, '蹴撃'))) / 100 : 0;
    if (kickRate > 0) {
      const m = h.main;
      const foot = !!built.buffs.foot;
      const jp = kickPoints(built);
      const damage = D.bareDamage(m.skill) + stat(built.set.totals, '蹴撃攻撃力') + jp.foot + (foot ? m.damage - D.bareDamage(m.skill) : 0);
      const attack = Math.floor((m.raw + jp.attack) * (1 + m.pct + (foot ? 25 / 256 : 0)));
      const fstr = D.fstr(h.total('STR') - foe.vit, m.rankDamage);
      const ratio = D.ratioOf(attack, foe.def, foe.gap);
      const type = hands[0].type; // 蹴撃は、拳と同じ種類 (例外の武器なら、その種類)
      kick = { rate: kickRate, damage, attack, fstr, ratio, foot, type, typeScale: foe.kinds[type], hitRate: D.hitRate(m.accuracy + jp.accuracy, foe.eva, m.hitCap, foe.gap), hit: D.hit({ base: damage + fstr, ratio, cap: m.cap, crit, critDamage: h.critDamage, taken: foe.taken * foe.kinds[type] }) };
    }
    const round = D.round({ hands, multi: h.multi, first: fx.first, kick });
    const setup = S.tpSetup('melee', built.set.equip, built.set.totals, built.context);
    const storeTp = stat(built.set.totals, 'ストアTP');
    const haste = D.hasteOf({ gear: stat(built.set.totals, 'ヘイスト'), magic: (Number(state.haste.magic) || 0) + built.buffs.mh, ability: (Number(state.haste.ability) || 0) + built.buffs.jh });
    // 縮める前の隔: 二刀流はメイン + サブ、格闘は 480 + 武器、そのほかは武器の隔
    const raw = setup.mode === 'dual' ? S.delayOf(built.set.equip.main) + S.delayOf(built.set.equip.sub) : setup.mode === 'h2h' ? 480 + S.delayOf(built.set.equip.main) : setup.total;
    return {
      h, hands, round, crit, setup, storeTp, haste, tpHit: TP.perHit(setup.delay, storeTp),
      time: D.roundTime(setup.total, raw, haste), hits: D.roundHits(hands, h.multi, kick), fx, kick,
    };
  }

  // 通常の射撃。適正距離で撃つものとする (距離による飛攻・飛命の低下は入れず、トゥルーショットは入れる)
  function shotsOf(built, h) {
    const foe = enemy();
    const totals = built.set.totals;
    const fx = built.effects;
    const crit = D.critRateRanged(h.total('AGI') - foe.agi, h.crit);
    const fstr = D.fstr2(h.total('STR') - foe.vit, h.main.rankDamage);
    const ratio = D.ratioOf(h.main.attack, foe.def, foe.gap, 0.025);
    const trueShot = 1 + stat(totals, 'トゥルーショット') / 100;
    const type = D.damageType(h.main.kind.ja);
    const hand = {
      hand: h.main, fstr, ratio, type, typeScale: foe.kinds[type],
      hitRate: D.hitRate(h.main.accuracy, foe.eva, h.main.hitCap, foe.gap),
      hit: D.hit({ base: h.main.damage + fstr, ratio, cap: h.main.cap, crit, critDamage: h.critDamage, taken: foe.taken * foe.kinds[type], ranged: true }),
      // 倍撃は 1 射ごとに判定する (レリックの 3 倍撃 13% も、遠隔では毎回)
      scale: fx.scale * (1 + fx.first) * trueShot,
    };
    // ダブルショット・トリプルショット: 40% で、増える発数ぶんだけ多く撃つ
    const more = built.buffs.shots > 0 ? Math.round(built.buffs.shots / 0.4) : 0;
    hand.scale *= 1 + built.buffs.shots;
    const round = D.round({ hands: [hand], multi: {} });
    const p = hand.hitRate;
    const hits = new Array(more + 2).fill(0);
    for (let k = 0, c = 1; k <= 1 + more; k++) { hits[k] += (more ? 0.4 : 0) * c * p ** k * (1 - p) ** (1 + more - k); c = (c * (1 + more - k)) / (k + 1); }
    hits[0] += (more ? 0.6 : 1) * (1 - p);
    hits[1] += (more ? 0.6 : 1) * p;
    const storeTp = stat(totals, 'ストアTP');
    const snapshot = stat(totals, 'スナップショット') + stat(totals, 'スナップショット効果アップ');
    const rapid = stat(totals, 'ラピッドショット') + stat(totals, 'ラピッドショット発動率アップ');
    return {
      h, hands: [hand], round, crit, storeTp, fx, trueShot, snapshot, rapid,
      tpHit: TP.perHit(h.main.tpDelay, storeTp),
      time: D.shotTime(h.main.shotDelay, { snapshot, rapid, velocity: built.buffs.vel }), hits,
    };
  }

  // WS (WS 用のセット)。ws: data.ws の 1 件
  function wsOf(built, ws, atTp) {
    const h = handsOf(built);
    if (!h || !ws) return null;
    const foe = enemy();
    const totals = built.set.totals;
    const tp = Math.min(3000, Math.max(1000, atTp || Number(state.tp) || 1000) + stat(totals, 'TPボーナス'));
    const stats = Object.fromEntries(window.VanaSets.SHEET_KEYS.map((key) => [key, h.total(key)]));
    // 装備の「ウェポンスキル○○補正+N%」は、修正項目にそのステータスの N% を足す (ウトゥグリップなど)
    const modPlus = {};
    for (const key of Object.keys(stats)) { const v = stat(totals, `ウェポンスキル${key}補正`); if (v) modPlus[key] = v; }
    const mod = D.wsc(stats, Object.fromEntries(Object.keys(Object.assign({}, ws.mods, modPlus)).map((key) => [key, (ws.mods[key] || 0) + (modPlus[key] || 0)])));
    // フォシャ・属性ゴルゲット / ベルトの潜在能力。WS の連携属性が合うものだけ数える
    const charms = Object.values(built.set.equip).filter((item) => item && /潜在能力:\n?ウェポンスキルの命中/.test(item.desc || '') && D.charmFits(item.ja, ws.sc)).map((item) => item.ja);
    const ftpPlus = charms.length * D.CHARM_FTP;
    const ftp = D.byTp(tp, ws.ftp) + ftpPlus;
    const attackRate = ws.atk ? D.byTp(tp, ws.atk) : 1;
    const defense = foe.def * (1 - (ws.def ? D.byTp(tp, ws.def) : 0) / 100);
    const canCrit = !!ws.crit;
    const natural = h.ranged ? D.critRateRanged(h.total('AGI') - foe.agi, h.crit) : D.critRate(h.total('DEX') - foe.agi, h.crit);
    const crit = canCrit ? Math.min(1, natural + D.byTp(tp, ws.crit) / 100) : 0;
    const wsAccuracy = stat(totals, 'ウェポンスキルの命中') + (ws.acc ? D.byTp(tp, ws.acc) : 0) + charms.length * D.CHARM_ACC;
    // 猫足立ち中の蹴りの WS (双竜脚・闘魂旋風脚) は、蹴りの D値で計算する: 拳の D値に、蹴撃攻撃力 (猫足立ちの +20 込み) を足し、
    // 攻撃力が 25/256 上がる。出典: BG-wiki https://www.bg-wiki.com/ffxi/Footwork 、FF11用語辞典 https://wiki.ffo.jp/html/2423.html https://wiki.ffo.jp/html/20199.html
    const kickWs = !!built.buffs.foot && h.kind.kind === 'h2h' && (ws.ja === '双竜脚' || ws.ja === '闘魂旋風脚');
    const kickDamage = kickWs ? stat(totals, '蹴撃攻撃力') + kickPoints(built).foot : 0;
    const kickAttack = kickWs ? 25 / 256 : 0;
    const one = (hand) => ({
      damage: hand.damage + kickDamage, fstr: (h.ranged ? D.fstr2 : D.fstr)(h.total('STR') - foe.vit, hand.rankDamage), ranged: h.ranged,
      // WS の攻撃力の補正も、ほかの % と足してから掛ける
      attack: Math.floor(hand.raw * (hand.pct + attackRate + kickAttack)),
      ratio: D.ratioOf(Math.floor(hand.raw * (hand.pct + attackRate + kickAttack)), defense, foe.gap, h.ranged ? 0.025 : 0.05), cap: hand.cap,
      // 近接の WS は 1 段目の命中 +100。遠隔の WS には無い
      firstHitRate: D.hitRate(hand.accuracy + wsAccuracy + (h.ranged ? 0 : 100), foe.eva, hand.hitCap, foe.gap),
      hitRate: D.hitRate(hand.accuracy + wsAccuracy, foe.eva, hand.hitCap, foe.gap),
      crit, critDamage: h.critDamage,
    });
    const main = one(h.main);
    const sub = h.sub ? one(h.sub) : null;
    const wsd = stat(totals, 'ウェポンスキルのダメージ') + stat(totals, 'ウェポンスキルのダメージアップ');
    const bonus = stat(totals, `${ws.ja}:ダメージ`);
    const fx = built.effects;
    const hidden = fx.hidden && h.main.weapon.desc.includes(ws.ja) ? fx.hidden : 0;
    const firstMulti = !h.ranged && (fx.twice || fx.thrice) ? Object.assign({}, h.multi, { twice: fx.twice, thrice: fx.thrice }) : null;
    const storeTp = stat(totals, 'ストアTP');
    const tpDelay = h.ranged ? h.main.tpDelay : S.tpSetup('melee', built.set.equip, totals, built.context).delay;
    const magicOf = { magicDamage: stat(totals, '魔法ダメージ'), magicAttack: stat(totals, '魔攻'), magicDefense: foe.mdef, taken: foe.mtaken, wsd, bonus, hidden };
    if (ws.kind === 'magic') {
      // 魔法 WS: 1 回だけ計算し、外れない (レジストは入れていない)。得 TP は 1 発ぶん
      const weapon = h.main.weapon;
      const base = D.magicBase(weapon.lv, weapon.il);
      const diff = ws.dstat ? h.total(ws.dstat.a) - (ws.dstat.b === 'MND' ? foe.mnd : foe.int) : 0;
      const ds = ws.dstat ? D.dstat(diff, ws.dstat.n) : 0;
      const damage = D.magicSkill(Object.assign({ base, wsc: mod, ftp, dstat: ds }, magicOf));
      const hitLike = { min: damage, max: damage, mean: damage, normal: { pdif: { min: 0, max: 0 } } };
      const part = (count) => ({ count, hitRate: 1, hit: hitLike, mean: count * damage });
      const flat = { mean: damage, meanHit: damage, min: damage, max: damage, attempts: 1, parts: { first: part(1), rest: part(0), multi: part(0), sub: null } };
      return { h, ws, tp, mod, modPlus, charms, ftpPlus, ftp, attackRate: 1, defense: foe.def, crit: 0, main: Object.assign(main, { firstHitRate: 1, hitRate: 1 }), sub: null, wsd, bonus, hidden, result: flat, tpBack: TP.perHit(tpDelay, storeTp), magic: Object.assign({ base, ds, extra: damage }, magicOf) };
    }
    // 敵の弱点・耐性: WS は、武器種の種類で全段に掛ける (武器ごとの例外は WS には効かない)
    const type = D.wsDamageType(h.main.kind.ja, ws);
    const typeScale = type ? foe.kinds[type] : 1;
    // 正正堂堂 (侍のメリットポイント): 近接の WS の全段に、ほかの WS ダメージ + とは別に掛かる
    // 特性「WSダメージアップ」(竜騎士) と飛竜の分も、同じ枠に足す (こちらは遠隔 WS にも掛ける)
    const c = built.context;
    const traitWs = c.traits ? D.wsTrait(c.job, c.sub, c.subLevel) : 0;
    const front = (h.ranged ? 0 : built.buffs.ws || 0) + traitWs + (built.buffs.wsAll || 0);
    const result = D.weaponSkill({ main, sub, wsc: mod, ftp, replicate: ws.rep, hits: ws.hits, wsd, bonus, hidden, multi: h.multi, firstMulti, canCrit, taken: foe.taken * typeScale * (1 + front / 100), subInHits: h.kind.kind === 'h2h' });
    // WS で得る TP: メインの 1 段目とサブの 1 発目は通常の得 TP、そのほかの当たった分は 1 発 10 (ストアTP が掛かる)
    // 属性つきの物理 WS: 物理の分に、属性の分 (物理のダメージ × 属性の倍率に、魔攻などを掛けたもの) を足す
    // 1 段目が当たったときだけの平均 (1 段目がミスした回を、2 段目以降が当たっていても丸ごと除く)
    result.meanHit = result.mean - result.parts.first.mean + result.parts.first.hit.mean;
    let magic = null;
    if (ws.kind === 'hybrid' && ws.mftp) {
      // 属性の分には、斬・突・打の倍率を掛けない (物理の分から倍率を外して計算する)
      const of = (physical) => D.hybridMagic(Object.assign({ physical: typeScale > 0 ? physical / typeScale : 0, mftp: D.byTp(tp, ws.mftp) }, magicOf));
      magic = Object.assign({ mftp: D.byTp(tp, ws.mftp), extra: of(result.mean), physical: result.mean }, magicOf);
      result.max += of(result.max);
      result.min += of(result.min);
      result.meanHit += of(result.meanHit);
      result.mean += magic.extra;
    }
    const parts = result.parts;
    const small = Math.floor((10 * (100 + storeTp)) / 100);
    const others = parts.rest.count * main.hitRate + parts.multi.count * main.hitRate + (parts.sub ? (parts.sub.count - 1) * sub.hitRate : 0);
    const tpBack = TP.perHit(tpDelay, storeTp) * (main.firstHitRate + (sub ? sub.hitRate : 0)) + small * others;
    return { h, ws, tp, mod, modPlus, charms, ftpPlus, ftp, attackRate, defense, crit, main, sub, wsd, bonus, hidden, result, tpBack, magic, kickWs, kickDamage, type, typeScale, front, traitWs };
  }

  Object.assign(app, { autoOf, build, enemy, handsOf, sourceOf, stat, wsOf });
})(window.VanaDamagePage);
