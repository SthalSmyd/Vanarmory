// 「設定」の画面 — タブの切り替え、全体の描き直し、起動のときの準備 (ボタンの動き)。
(function (app) {
  'use strict';

  const {
    $, changed, chara, contents, data, el, initOwned, P, profile, renderCapes, renderCharacters, renderContents, renderExcluded, renderFinder,
    renderJobs, renderJobSets, renderManual, renderOwned, renderProfiles, renderWeights, store, wiki } = app;

  // ---- タブ ----
  let tab = 'gear';
  try {
    tab = sessionStorage.getItem('vanarmory.settings.tab') || 'gear';
  } catch {
    // 覚えておけなくても支障はない
  }
  function renderTabs() {
    for (const button of document.querySelectorAll('.tab')) button.classList.toggle('on', button.dataset.tab === tab);
    $('tab-gear').hidden = tab !== 'gear';
    $('tab-jobs').hidden = tab !== 'jobs';
    $('tab-manual').hidden = tab !== 'manual';
    $('tab-capes').hidden = tab !== 'capes';
    $('tab-weights').hidden = tab !== 'weights';
  }

  function render() {
    renderTabs();
    renderManual();
    renderCapes();
    renderWeights();
    renderCharacters();
    renderJobs();
    renderProfiles();
    renderOwned();
    renderJobSets();
    renderContents();
    renderExcluded();
    renderFinder();
  }

  function init() {
    $('meta').textContent = `装備 ${data.items.length} 件 / データ ${data.generated}`;
    initOwned();
    $('odyssey-title').append(wiki((data.links || {}).odyssey, 'オデシー') || '');
    $('char-new').addEventListener('click', () => {
      const name = (prompt('新しいキャラクターの名前', '') || '').trim();
      if (!name) return;
      const created = P.createCharacter(name);
      store.chars.push(created);
      store.activeChar = created.id;
      changed();
    });
    $('char-rename').addEventListener('click', () => {
      const name = (prompt('キャラクターの名前', chara().name) || '').trim();
      if (!name) return;
      chara().name = name;
      changed();
    });
    $('char-copy').addEventListener('click', () => {
      // 育成も装備の範囲もまとめて写す
      const copy = JSON.parse(JSON.stringify(chara()));
      const fresh = P.createCharacter(chara().name + ' のコピー');
      copy.id = fresh.id;
      copy.name = fresh.name;
      store.chars.push(copy);
      store.activeChar = copy.id;
      changed();
    });
    $('char-delete').addEventListener('click', () => {
      if (store.chars.length < 2 || !confirm(`キャラクター「${chara().name}」を、育成と装備の範囲の設定ごと削除します。元に戻せません。`)) return;
      store.chars = store.chars.filter((c) => c.id !== store.activeChar);
      store.activeChar = store.chars[0].id;
      changed();
    });
    $('copy-go').addEventListener('click', () => {
      const target = store.chars.find((c) => c.id === $('copy-target').value);
      if (!target) return;
      const same = target.list.some((p) => p.name === profile().name);
      if (same && !confirm(`「${target.name}」には、同じ名前の設定「${profile().name}」があります。上書きしますか?`)) return;
      P.copyProfile(profile(), target);
      changed();
      $('saved').textContent = `「${profile().name}」を「${target.name}」へコピーしました`;
    });
    $('profile-new').addEventListener('click', () => {
      const name = (prompt('新しい設定の名前', '') || '').trim();
      if (!name) return;
      const created = P.create(name);
      chara().list.push(created);
      chara().active = created.id;
      changed();
    });
    $('profile-rename').addEventListener('click', () => {
      const name = (prompt('設定の名前', profile().name) || '').trim();
      if (!name) return;
      profile().name = name;
      changed();
    });
    $('profile-copy').addEventListener('click', () => {
      const copy = P.normalize(JSON.parse(JSON.stringify(profile())));
      copy.id = P.create('').id;
      copy.name = profile().name + ' のコピー';
      chara().list.push(copy);
      chara().active = copy.id;
      changed();
    });
    $('profile-delete').addEventListener('click', () => {
      if (chara().list.length < 2 || !confirm(`「${chara().name}」の設定「${profile().name}」を削除します。元に戻せません。`)) return;
      chara().list = chara().list.filter((p) => p.id !== chara().active);
      chara().active = chara().list[0].id;
      changed();
    });
    const setAll = (on) => {
      profile().cape = on;
      for (const content of contents) profile().contents[content.id] = Object.assign({}, P.contentSetting(profile(), content), { on });
      changed();
    };
    $('all-on').addEventListener('click', () => setAll(true));
    $('all-off').addEventListener('click', () => setAll(false));
    $('exclude-find').addEventListener('input', renderFinder);
    $('manual-find').addEventListener('input', renderManual);
    for (const [id, race] of Object.entries(data.base.races)) $('race').append(el('option', { value: id, textContent: race.ja }));
    $('race').addEventListener('change', () => {
      chara().race = $('race').value;
      changed();
    });
    $('unity').addEventListener('change', () => {
      chara().unity = $('unity').value;
      changed();
    });
    for (const button of document.querySelectorAll('.tab')) {
      button.addEventListener('click', () => {
        tab = button.dataset.tab;
        try {
          sessionStorage.setItem('vanarmory.settings.tab', tab);
        } catch {
          // 覚えておけなくても支障はない
        }
        renderTabs();
      });
    }
    $('weights-reset-jobs').addEventListener('click', () => {
      const weights = chara().weights;
      const initial = P.defaultWeights();
      // 初めの型が消されているジョブは「使わない」にする
      for (const job of Object.keys(initial.jobs)) weights.jobs[job] = weights.types.some((t) => t.id === initial.jobs[job]) ? initial.jobs[job] : 'none';
      changed();
    });
    $('weights-reset-all').addEventListener('click', () => {
      if (!confirm('型と重み、ジョブごとの型を、すべて初めの状態に戻します。足した型は消えます。')) return;
      chara().weights = P.defaultWeights();
      changed();
    });
    P.save(localStorage, store); // 引き継いだ内容を保存しておく
    // 数値を打った直後 (欄から出る前) にページを離れても、打った値を保存する
    window.addEventListener('pagehide', () => {
      const field = document.activeElement;
      if (field && field.matches('input, select')) field.dispatchEvent(new Event('change', { bubbles: true }));
    });
    render();
    // ほかのタブ (セットを組む画面など) で保存した内容を取り込む
    P.watch(window, localStorage, store, render);
  }

  init();

  Object.assign(app, { render });
})(window.VanaSettings);
