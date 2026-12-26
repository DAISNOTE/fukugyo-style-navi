/* 副業スタイルナビ v2 — 画面(フェーズ1)。
   入力内容は端末の外に送信しない。データの持ち方は data.js、計算は calc.js を参照。 */
(function () {
  "use strict";
  var N = window.NAVI, C = N.calc, D = N.data;

  /* ---------- 保存先 ---------- */
  var storage = (function () {
    try { var s = window.localStorage; s.getItem("__t"); return s; } catch (e) { return null; }
  })();
  var memory = (function () { var m = {}; return { getItem: function (k) { return k in m ? m[k] : null; }, setItem: function (k, v) { m[k] = String(v); }, removeItem: function (k) { delete m[k]; } }; })();
  var store = storage || memory;

  var L = NAVI.lock;
  var LOCKPREF = D.KEY2 + "-lockprefs";
  var loaded = D.loadAll(store);
  var state = {
    locked: !!loaded.locked, lockOn: !!loaded.locked, envelope: loaded.envelope || null, session: null, lockErr: "", lockMode: "pass", lockBusy: false, lockWhy: "", writing: false, writeDirty: false, writeJson: null, drain: null, lastActive: Date.now(),
    data: loaded.data, source: loaded.source, report: loaded.report, loadErrors: loaded.errors || [],
    route: "home", ym: C.ymOf(C.todayLocal()), selDate: C.todayLocal(), logTab: "work",
    homeYm: null, lastGood: D.clone(loaded.data), readOnly: !!loaded.readOnly, saveError: null, modal: null, sim: null, diag: null, onb: { step: 1, form: {} }, saveFailed: !storage, bannerOff: false, pending: null, copyText: null
  };
  state.knownRaw = D.getRaw(store);                 // このタブが最後に読んだ・書いた保存データ。別のタブが変更したかどうかの確認に使う
  var NAV = [["home", "ホーム"], ["log", "記録"], ["analysis", "分析"], ["settings", "設定"]];
  var PARENT = { home: "home", log: "log", analysis: "analysis", clients: "analysis", jobs: "analysis", sim: "analysis", diagnosis: "analysis", review: "analysis", report: "analysis", settings: "settings", style: "settings", efficiency: "settings", skills: "settings", ideas: "settings", actions: "settings", chapters: "settings", guide: "settings" };
  var ANTABS = [["analysis", "概要"], ["clients", "取引先"], ["jobs", "仕事別"], ["sim", "試算"], ["diagnosis", "課題診断"], ["report", "月間レポート"]];

  /* ---------- 小さな道具 ---------- */
  function $(s, r) { return (r || document).querySelector(s); }
  function esc(s) { return String(s === null || s === undefined ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function today() { return C.todayLocal(); }
  function isNum(v) { return typeof v === "number" && isFinite(v); }
  /* お知らせ欄だけを更新する(入力中の画面を作り直さない) */
  function refreshBanners() { var el = $("#banners"); if (el) el.innerHTML = banners(); }
  function saveErrorText(code) {
    if (code === "QuotaExceededError" || code === "NS_ERROR_DOM_QUOTA_REACHED") return "保存容量がいっぱいで、保存できませんでした。先にバックアップを保存してから、不要な記録を整理してください。";
    if (code === "Conflict") return "別のタブやウィンドウで、保存データが変更されています。上書きを防ぐため、このタブでは保存していません。ページを再読み込みしてください(必要なら、先にバックアップを保存してください)。";
    if (code === "VerifyFailed") return "保存できたか確認できませんでした。先にバックアップを保存してください。";
    return "保存できませんでした。このブラウザでは保存が制限されている可能性があります。先にバックアップを保存してください。";
  }
  /* 別のタブ・ウィンドウが保存データを変えていないか確認する(古いタブが、新しい状態や暗号化済みのデータを上書きしないため) */
  function storageConflict() { return !!storage && D.getRaw(store) !== state.knownRaw; }
  function markConflict() { state.conflict = true; refreshBanners(); }
  function plainSave() { var r = D.save(store, state.data); if (r.ok) state.knownRaw = r.raw; return r; }        // 書き込んだ文字列そのものを控える(読み直さない)
  function markSaved() { state.saveFailed = false; state.saveError = null; state.writeDirty = false; state.writeJson = null; state.pendingToast = null; state.conflict = false; }       // 最新のデータを書き込めたあと:未保存の警告を消す
  function guardedWrite(text) {
    if (storageConflict()) { markConflict(); return { ok: false, error: "Conflict" }; }
    var r = D.writeRaw(store, text); if (r.ok) state.knownRaw = text; return r;
  }
  /* 保存する。保存できたときだけ true を返す。
     保存に失敗したときは、画面のデータを「最後に保存できた状態」に戻し(保存されていない変更が画面にだけ残らないように)、その場で必ず知らせる。
     opts.keepView:画面を作り直さない(入力フォームの内容を残したいとき) */
  function persist(opts) {
    opts = opts || {};
    if (state.readOnly) { toast("保存済みのデータを守るため、今は保存していません。"); return false; }
    if (state.locked || state.lockBusy) { toast(state.locked ? "ロック中のため、保存していません。" : "ロックの設定中です。完了してからもう一度お試しください。"); return false; }
    D.syncClients(state.data);
    if (storageConflict()) {                                  // 別のタブが先に保存した:上書きしない
      state.data = D.clone(state.lastGood); markConflict(); toast(saveErrorText("Conflict"));
      if (!opts.keepView) render();
      return false;
    }
    var chk = D.validateData(state.data, { strictRefs: false });      // 保存する前に検証する(次の起動で読み込めなくなるデータを保存しない)
    if (!chk.ok) {
      state.data = D.clone(state.lastGood);
      toast("入力内容に問題があるため、保存しませんでした:" + chk.errors[0]);
      if (!opts.keepView) render();
      return false;
    }
    var r = state.session ? encSave() : plainSave();
    if (!r.ok) {
      state.saveFailed = true; state.saveError = r.error;
      state.data = D.clone(state.lastGood);
      toast(saveErrorText(r.error)); refreshBanners();
      if (!opts.keepView) render();
      return false;
    }
    state.lastGood = D.clone(state.data);
    state.storageSize = r.size || 0;
    state.saveError = null;
    if (!storage) { state.saveFailed = true; refreshBanners(); return true; }      // この画面を閉じると消える(お知らせ欄とメッセージで知らせる)
    state.saveFailed = false; refreshBanners();
    return true;
  }
  var SUCCESS_RE = /(保存しました|記録しました|削除しました|復元しました|変更しました|設定しました|解除しました)/;
  function toast(msg) {
    // 暗号化した保存が終わるまでは、「保存しました」系のメッセージを出さない(失敗したときに、成功と表示しないため)
    if (state.session && (state.writing || state.writeDirty) && SUCCESS_RE.test(msg)) { state.pendingToast = msg; return; }
    if (!storage && /(保存しました|記録しました|削除しました|復元しました)/.test(msg)) msg += "(この端末では保存できません。この画面を閉じると消えます)";
    var t = $("#toast"); t.textContent = msg; t.hidden = false;
    clearTimeout(toast._t); toast._t = setTimeout(function () { t.hidden = true; }, 2600);
  }
  function opt(v, label, sel) { return '<option value="' + esc(v) + '"' + (sel ? " selected" : "") + ">" + esc(label) + "</option>"; }
  function ymLabel(ym) { var p = ym.split("-"); return p[0] + "年" + Number(p[1]) + "月"; }
  function dateLabel(s) { var p = s.split("-"); return Number(p[1]) + "月" + Number(p[2]) + "日"; }
  function chRef(n) { return '<span class="ref">参考:副業スタイル 第' + n + "章</span>"; }
  function numFrom(str) { if (str === "" || str == null) return null; var n = D.toNum(String(str)); return n === null ? NaN : n; }
  function getPath(o, p) { return p.split(".").reduce(function (a, k) { return a == null ? a : a[k]; }, o); }
  function setPath(o, p, v) { var k = p.split("."), last = k.pop(); var t = k.reduce(function (a, x) { return a[x]; }, o); t[last] = v; }
  function workTypes() { return state.data.settings.workTypes; }
  function typeDef(name) { return workTypes().filter(function (t) { return t.name === name; })[0]; }
  function clientOptions(sel) {
    return opt("", "(未設定)", !sel) + state.data.clients.map(function (c) { return opt(c.id, c.name, c.id === sel); }).join("") + opt("__new", "+ 新しい取引先を追加", false);
  }
  function newClient(name) { return D.makeClient(name); }
  function goalLabel(k) { var g = N.GOALS.filter(function (x) { return x.key === k; })[0]; return g ? g.label : "未設定"; }

  /* ---------- 画面の枠 ---------- */
  /* ---------- 画面の枠(主要ナビ4つ) ---------- */
  function subNav() {
    var r = state.route, par = PARENT[r];
    if (par === "analysis") return '<nav class="tabsbar" aria-label="分析の画面">' + ANTABS.map(function (t) { return '<a href="#' + t[0] + '"' + (r === t[0] ? ' aria-current="page"' : "") + ">" + t[1] + "</a>"; }).join("") + "</nav>";
    if (par === "settings" && r !== "settings") return '<a class="backlink" href="#settings">‹ 設定へ戻る</a>';
    return "";
  }
  function shell(inner) {
    var par = PARENT[state.route] || "home";
    var side = '<nav class="side" aria-label="メニュー"><div class="brand">副業スタイルナビ<small>記録する。気づく。副業を育てる。</small></div>' + NAV.map(function (n) {
      return '<a href="#' + n[0] + '"' + (par === n[0] ? ' aria-current="page"' : "") + ">" + n[1] + "</a>";
    }).join("") + "</nav>";
    function cell(n) { return '<a href="#' + n[0] + '"' + (par === n[0] ? ' aria-current="page"' : "") + ">" + n[1] + "</a>"; }
    var bottom = '<nav class="bottom" aria-label="メニュー">' + cell(NAV[0]) + cell(NAV[1]) + '<span class="fabcell"><button type="button" class="fab" data-act="openEntry" aria-label="作業・売上を記録する">+</button></span>' + cell(NAV[2]) + cell(NAV[3]) + "</nav>";
    var brand = '<div class="brandbar"><b>副業スタイルナビ</b><span>記録する。気づく。副業を育てる。</span></div>';
    return '<div class="app">' + side + '<main><div id="banners">' + banners() + "</div>" + brand + subNav() + inner + "</main>" + bottom + "</div>" + modalHTML();
  }

  function banners() {
    var h = "";
    if (state.recurringNotice && !state.recNoticeOff) h += '<div class="banner" role="status">固定経費を ' + state.recurringNotice + ' 件、自動で計上しました。設定にもとづく計上で、実際の支払いを確認したものではありません。 <a href="#settings">固定経費を見る</a> <button class="link" data-act="recNoticeOff">閉じる</button></div>';
    if (state.storageSize > 4000000) h += '<div class="banner" role="status">保存しているデータが大きくなっています(約' + (Math.round(state.storageSize / 100000) / 10) + 'MB)。ブラウザの保存上限(約5MB)に近づいています。バックアップを保存して、古い記録の整理を検討してください。 <button class="btn small" data-act="backup">バックアップを保存する</button></div>';
    if (state.conflict) h += '<div class="banner warn" role="alert"><b>別のタブやウィンドウで、保存データが変更されています。</b>上書きを防ぐため、このタブでは保存していません。再読み込みすると、最新の保存データを開きます。 <button class="btn small" data-act="reloadPage">再読み込みする</button>' + (state.locked ? "" : ' <button class="btn small" data-act="backup">このタブの内容をバックアップ保存</button>') + '</div>';
    else if (state.session && (state.writing || state.writeDirty) && !state.saveFailed) h += '<div class="banner" role="status">保存中です…</div>';
    if (state.session && state.saveFailed && !state.conflict) h += '<div class="banner warn" role="alert"><b>保存できていません。</b>最後の変更は、この画面にだけ残っています。ページを閉じると失われます。' + (state.saveError ? esc(saveErrorText(state.saveError)) : "") + ' <button class="btn small" data-act="retrySave">もう一度保存する</button> <button class="btn small" data-act="backup">バックアップを保存する</button></div>';
    else if (state.saveFailed) h += '<div class="banner warn" role="alert">' + (state.saveError ? esc(saveErrorText(state.saveError)) : "このブラウザでは保存できません(プライベートモードや保存の制限など)。入力内容は、このページを閉じると消えます。") + ' <button class="btn small" data-act="backup">今すぐバックアップを保存する</button></div>';
    if (!state.bannerOff) {
      if (state.source === "migrated") h += '<div class="banner">旧版の記録を引き継ぎました(作業時間 ' + C.duration(state.report.v2Minutes) + "、収入 " + C.yen(state.report.v2Income) + '。旧版のデータは削除していません)。引き継いだ収入は取引先が未設定なので、「記録」から確認してください。 <button class="link" data-act="bannerOff">閉じる</button></div>';
      if (state.source === "migration-failed") h += '<div class="banner warn" role="alert"><b>旧版の記録を引き継ぎませんでした。</b>記録の欠落を防ぐため、自動の引き継ぎを中止しています(' + esc(D.migrationProblems(state.report || {})) + ')。旧版のデータは、削除も変更もしていません。 <button class="btn small" data-act="v1Download">旧版のデータを書き出す</button> <button class="link" data-act="bannerOff">閉じる</button></div>';
      if (state.source === "broken") h += '<div class="banner warn" role="alert">保存されていたデータを読み込めませんでした(' + esc(state.loadErrors.join(" / ")) + ')。元のデータは消さずにブラウザ内に控えを残しています。新しく始めるか、「設定・データ管理」からバックアップを復元してください。 <button class="link" data-act="bannerOff">閉じる</button></div>';
    }
    return h;
  }

  /* ---------- 保護モード(壊れた・新しい版のデータは、上書きしない) ---------- */
  function protectView() {
    var future = state.source === "future";
    return '<div class="app solo"><main style="padding-bottom:40px"><h1>' + (future ? "新しい版で保存されたデータがあります" : "保存されているデータを読み込めませんでした") + "</h1>" +
      '<div class="banner warn" role="alert"><b>保存されているデータは、削除も上書きもしていません。</b>データを守るため、この画面では記録を保存しない状態にしています。</div>' +
      '<div class="card"><h2>状況</h2><ul style="margin:0;padding-left:20px;font-size:14px">' + (state.loadErrors.length ? state.loadErrors.map(function (e) { return "<li>" + esc(e) + "</li>"; }).join("") : "<li>原因は確認できませんでした。</li>") + "</ul>" +
      (future ? '<p class="note">このツールより新しい版で保存されたデータです。ページを再読み込みするか、最新の版を開いてください。</p>' : '<p class="note">データの一部が壊れている可能性があります。書き出したファイルがあれば、内容を確認して復旧できる場合があります。</p>') + "</div>" +
      '<div class="card"><h2>1. データを書き出す(おすすめ)</h2><p class="note" style="margin-top:0">今保存されているデータを、そのままファイルに書き出します。</p><div class="actions"><button class="btn primary" data-act="rawDownload">データを書き出す(JSON)</button></div></div>' +
      '<div class="card"><h2>2. バックアップから復元する</h2><p class="note" style="margin-top:0">以前に保存したバックアップファイルを選びます。今のデータは、ブラウザ内に控えとして残します。</p><label class="f">バックアップファイル<input type="file" id="restoreFile" accept="application/json,.json"></label></div>' +
      '<div class="card"><h2>3. 新しく始める</h2><p class="note" style="margin-top:0">空の状態から始めます。今保存されているデータは、ブラウザ内に控えとして残しますが、このツールには表示されなくなります。</p><div class="actions"><button class="btn danger" data-act="freshStart">新しく始める</button></div></div></main></div>';
  }
  /* 今保存されているデータを、消す前に控えとして残す。残せなければ false */
  function archiveRaw() {
    var raw = D.getRaw(store);
    if (!raw) return true;
    try { store.setItem(D.KEY2 + "-backup-" + Date.now(), raw); return true; } catch (e) { return false; }
  }

  /* ---------- 初回設定 ---------- */
  function onboardingView() {
    var f = state.onb.form, step = state.onb.step;
    var steps = '<div class="steps" aria-hidden="true"><span class="on"></span><span' + (step === 2 ? ' class="on"' : "") + "></span></div>";
    if (step === 1) {
      return '<div class="app solo"><main style="padding-bottom:40px"><div id="banners">' + banners() + "</div>" + steps +
        "<h1>はじめに、今の状況を教えてください</h1>" +
        '<p class="lead">入力は3つだけです(1分ほど)。数字は概算で大丈夫です。取引先・固定経費・過去の売上は、あとから必要なときに設定できます。</p>' +
        '<form class="card" data-form="onb" novalidate>' +
        '<label class="f">今取り組んでいる副業<input type="text" name="job" value="' + esc(f.job || "") + '" maxlength="80" placeholder="例:動画編集"></label>' +
        '<div class="row2"><label class="f">目標の月間売上(円)<span class="hint">目標であり、達成の保証ではありません</span><input type="text" inputmode="numeric" name="target" value="' + esc(f.target || "") + '" placeholder="例:80000"></label>' +
        '<label class="f">月に使える副業時間(時間)<span class="hint">理想ではなく、実際に使える時間</span><input type="text" inputmode="decimal" name="avail" value="' + esc(f.avail || "") + '" placeholder="例:40"></label></div>' +
        '<details class="more"' + (f.sales || f.hours || f.worry ? " open" : "") + '><summary>もっと詳しく入力する(任意・あとからでもOK)</summary>' +
        '<div class="row2"><label class="f">今の月間売上(概算・円)<span class="hint">経費や税金を引く前の金額</span><input type="text" inputmode="numeric" name="sales" value="' + esc(f.sales || "") + '" placeholder="例:20000"></label>' +
        '<label class="f">今の月間の作業時間(概算・時間)<span class="hint">営業や連絡も含めた時間</span><input type="text" inputmode="decimal" name="hours" value="' + esc(f.hours || "") + '" placeholder="例:25"></label></div>' +
        '<label class="f">今いちばん近い悩み(任意)<select name="worry">' + opt("", "選ばない", !f.worry) + N.ISSUES.map(function (i) { return opt(i.key, i.label, f.worry === i.key); }).join("") + "</select></label></details>" +
        '<div id="onbErr" class="err" role="alert">' + esc(f.err || "") + "</div>" +
        '<div class="actions"><button class="btn primary" type="submit">分析結果を見る</button></div></form>' +
        '<div class="skip"><button class="link" data-act="onbSkip">あとで設定する(スキップ)</button></div>' +
        '<p class="note">入力した内容は、この端末のブラウザの中にだけ保存されます。外部には送信されません。</p></main></div>';
    }
    var sales = numFrom(f.sales), min = C.hoursToMinutes(numFrom(f.hours)), target = numFrom(f.target), avail = C.hoursToMinutes(numFrom(f.avail));
    sales = isNum(sales) ? sales : null; target = isNum(target) ? target : null;
    var rate = C.actualRate(sales, min), req = C.requiredRate(target, avail), proj = C.projectedSales(sales, min, avail);
    var need = C.minutesNeededAtCurrentRate(target, sales, min);
    var worry = N.ISSUES.filter(function (i) { return i.key === f.worry; })[0];
    return '<div class="app solo"><main style="padding-bottom:40px">' + steps + "<h1>簡易分析の結果</h1>" +
      '<p class="lead">入力いただいた概算にもとづく試算です。<span class="tag est">概算</span></p>' +
      '<div class="cards two">' +
      kpi("今の時間あたり売上", rate === null ? "—" : C.yen(rate), "概算の売上 ÷ 副業に使った時間。契約上の時給ではありません") +
      kpi("目標に必要な時間あたり売上", req === null ? "—" : C.yen(req), "目標売上 ÷ 使える時間(円未満切り上げ)") +
      kpi("今の働き方のままの想定月間売上", proj === null ? "—" : C.yen(proj), "試算です。将来の収入予測ではありません") +
      kpi("目標までの差額", target === null || sales === null ? "—" : C.yen(target - sales), "") + "</div>" +
      (need !== null && avail !== null ? '<div class="card"><p style="margin:0">今の時間あたり売上のままで目標に届くには、月に約 <b class="num">' + C.duration(need) + "</b> かかる計算です(使える時間:" + C.duration(avail) + ")。作業時間を増やすだけでなく、単価・進め方・仕事の幅の見直しも考えられます。</p>" + chRef(2) + "</div>" : "") +
      (worry ? '<div class="card"><h2>気になっている悩み</h2><p style="margin:0">' + esc(worry.label) + " " + chRef(worry.chapter) + '</p><p class="note">記事の該当章を読み返しながら、ツールで現状を数字にしていきましょう。</p></div>' : "") +
      '<div class="card"><h2>毎月の固定経費を登録しますか(あとでOK)</h2><p style="margin:0 0 8px">ソフトの月額料金など、毎月かかる経費は、一度登録すると毎月自動で計上されます。</p><button class="btn small" data-act="onbFinish" data-go="settings">設定で登録する</button></div>' +
      '<div class="card"><h2>次にできること</h2><ul style="margin:0;padding-left:20px"><li>今日の作業時間や売上を「記録」に付けてみる</li><li>「自分の副業スタイル」で、譲れない条件を決める ' + chRef(2) + "</li></ul></div>" +
      '<div class="actions"><button class="btn primary" data-act="onbFinish" data-go="log">記録を始める</button><button class="btn" data-act="onbFinish" data-go="home">ホームへ</button><button class="btn ghost" data-act="onbBack">入力に戻る</button></div>' +
      '<p class="note">月10万〜20万円は目標であり、達成を保証するものではありません。</p></main></div>';
  }
  function kpi(label, value, sub, extra) {
    return '<div class="card kpi"><span class="label">' + esc(label) + '</span><span class="value num">' + value + "</span>" + (sub ? '<span class="sub">' + esc(sub) + "</span>" : "") + (extra || "") + "</div>";
  }

  function submitOnboarding(form) {
    var g = function (n) { return form.elements[n].value.trim(); };
    var f = { job: g("job"), sales: g("sales"), hours: g("hours"), target: g("target"), avail: g("avail"), worry: g("worry") };
    var bad = ["sales", "hours", "target", "avail"].filter(function (k) { var n = numFrom(f[k]); var max = k === "sales" || k === "target" ? D.LIMITS.maxAmount : D.LIMITS.maxMinutes / 60; return f[k] !== "" && (!isNum(n) || n < 0 || n > max); });
    if (bad.length) { f.err = "数字だけで入力してください(例:20000)。金額は10億円以下、時間は744時間以下です。空欄のままでも進めます。"; state.onb.form = f; render(); return; }
    state.onb.form = f; state.onb.step = 2; window.scrollTo(0, 0); render();
  }
  function finishOnboarding(go) {
    var f = state.onb.form, d = state.data;
    var sales = numFrom(f.sales), hours = numFrom(f.hours), target = numFrom(f.target), avail = numFrom(f.avail);
    d.profile.currentSideJob = f.job || "";
    d.profile.targetMonthlySales = isNum(target) ? Math.round(target) : null;
    d.profile.availableMinutesPerMonth = isNum(avail) ? C.hoursToMinutes(avail) : null;
    d.baseline = (isNum(sales) || isNum(hours)) ? { sales: isNum(sales) ? Math.round(sales) : null, minutes: isNum(hours) ? C.hoursToMinutes(hours) : null, enteredAt: today() } : null;
    d.diagnosis = f.worry ? { worry: f.worry, answeredAt: today() } : d.diagnosis;
    d.settings.onboardingDone = true;
    persist(); state.onb = { step: 1, form: {} }; go_(go || "home");
  }

  /* ---------- ホーム ---------- */
  /* ---------- ホーム ---------- */
  function sectionHead(no, title, help) { return '<div class="sechead"><h2><span class="no">' + no + ".</span> " + esc(title) + "</h2><p>" + esc(help) + "</p></div>"; }
  function manLabel(n) { var v = Math.round(n / 1000) / 10; return (v % 1 === 0 ? String(v) : v.toFixed(1)) + "万"; }
  function homeChartHTML(ym, target) {
    var cols = [], max = 1, i;
    for (i = 5; i >= 0; i--) { var y = C.addMonthsYM(ym, -i), ms = C.monthSummary(state.data, y); cols.push({ ym: y, s: ms.sales }); max = Math.max(max, ms.sales || 0); }
    return '<div class="cols" role="img" aria-label="月間売上の推移(6か月)">' + cols.map(function (c) {
      return '<div class="col' + (c.ym === ym ? " cur" : "") + '"><span class="num">' + (c.s === null ? "—" : manLabel(c.s)) + '</span><i style="height:' + Math.round(((c.s || 0) / max) * 100) + '%"></i><span class="t">' + Number(c.ym.split("-")[1]) + "月</span></div>";
    }).join("") + '</div><p class="note">金額の単位は万円です(例:35万=350,000円)。「—」は記録なしです。' + (target ? "目標:" + C.yen(target) + "。" : "") + "</p>";
  }
  function compareHTML(ym) {
    var d = state.data, cp = C.comparePeriods(ym, today()), cur = C.rangeSummary(d, cp.cur.from, cp.cur.to), prev = C.rangeSummary(d, cp.prev.from, cp.prev.to);
    function lbl(r) { return dateLabel(r.from) + "〜" + dateLabel(r.to); }
    var title = cp.mode === "sameDay" ? "前月の同日時点との比較" : ymLabel(ym) + "と前の月の比較";
    var head = '<p class="note" style="margin:8px 0 4px"><b>比較期間</b>:' + lbl(cp.prev) + "(" + (cp.mode === "sameDay" ? "前月の同日時点" : "前の月全体") + ")と " + lbl(cp.cur) + "</p>";
    if (cur.source === "なし" || prev.source === "なし") return head + '<p class="muted" style="margin:0">' + (cur.source === "なし" ? "この期間の記録がまだありません。" : "比較する前の期間の記録がないため、比較は表示しません。") + "</p>";
    function row(name, a, b, f) { var diff = isNum(a) && isNum(b) ? b - a : null; return "<tr><td>" + name + '</td><td class="r num">' + f(a) + '</td><td class="r num">' + f(b) + '</td><td class="r num">' + (diff === null ? "—" : diff > 0 ? "▲ " + f(diff) : diff < 0 ? "▼ " + f(-diff) : "±0") + "</td></tr>"; }
    return head + '<div class="tw"><table class="t cmp"><tr><th></th><th class="r">' + (cp.mode === "sameDay" ? "前月同日時点" : "前の月") + '</th><th class="r">' + (cp.mode === "sameDay" ? "今月" : "この月") + '</th><th class="r">差</th></tr>' +
      row("売上", prev.sales, cur.sales, C.yen) + row("作業時間", prev.minutes, cur.minutes, C.duration) + row("時間あたり売上", prev.rateAll, cur.rateAll, C.yen) + "</table></div>";
  }
  function homeView() {
    var d = state.data, now = today(), nowYm = C.ymOf(now), ym = state.homeYm || nowYm, isNow = ym === nowYm;
    var lab = isNow ? "今月" : ymLabel(ym);
    var m = C.monthViewWithBaseline(d, ym, nowYm), g = C.goalMetrics(d.profile, m);
    var est = m.source === "概算" ? ' <span class="tag est">概算(初回設定)</span>' : "";
    var target = d.profile.targetMonthlySales, avail = d.profile.availableMinutesPerMonth;
    var h = '<div class="pagehead"><div><h1>ホーム</h1><p class="sub">今の副業の状況を知る</p></div><div class="monthnav" role="group" aria-label="表示する月"><button class="btn small ghost" data-act="hymPrev" aria-label="前の月">‹ 前月</button><b class="num">' + ymLabel(ym) + '</b><button class="btn small ghost" data-act="hymNext" aria-label="次の月">翌月 ›</button></div></div>';
    var pym = C.addMonthsYM(nowYm, -1);
    if (Number(now.slice(8, 10)) <= 7 && C.monthSummary(d, pym).source !== "なし") h += '<div class="banner" role="status">先月(' + ymLabel(pym) + ')のレポートができました。 <button class="link" data-act="openReport" data-ym="' + pym + '">月間レポートを見る</button></div>';
    h += '<div class="card"><h2>今日の副業を記録する</h2><p class="help">' + (isNow ? "日付は、いつも今日が初期値です。" : "表示している月に関係なく、今日(" + dateLabel(now) + ")の日付で記録します。") + '</p><div class="actions" style="margin-top:6px"><button class="btn primary" data-act="openEntry">+ 作業・売上を記録</button><button class="btn" data-act="openExp">+ 経費を記録</button></div></div>';

    // セクション1:収入
    var pct = g.achievement === null ? null : Math.min(100, Math.max(0, g.achievement));
    h += sectionHead(1, lab + "の収入", "どれくらい稼げているかを確認する");
    h += '<div class="card hero"><div class="kpi big"><span class="label">月間売上(経費・税金を引く前)' + est + '</span><span class="value num">' + (m.sales === null ? "未記録" : C.yen(m.sales)) + "</span></div>";
    if (target) h += '<p style="margin:6px 0 0">目標 <b class="num">' + C.yen(target) + "</b> ・ 達成率 <b class=\"num\">" + C.percent(g.achievement) + '</b> ・ ' + (g.gap === null ? "目標までの差額 —" : g.gap > 0 ? "目標まで <b class=\"num\">" + C.yen(g.gap) + "</b>" : "目標を超えています") + '</p><div class="bar" role="img" aria-label="目標達成率 ' + (g.achievement === null ? "未計算" : g.achievement + "パーセント") + '"><i style="width:' + (pct === null ? 0 : pct) + '%"></i></div>';
    else h += '<p class="note">目標売上が未設定です。<a href="#settings">設定</a>で入力できます。</p>';
    h += '<div class="cols2"><div><span class="small">経費</span><div class="mid num">' + (m.expense === null ? "未記録" : C.yen(m.expense)) + '</div>' + (function () { var up = isNow ? D.upcomingRecurring(d, now) : []; return up.length ? '<span class="note">予定の固定経費 ' + C.yen(up.reduce(function (s, u) { return s + u.amount; }, 0)) + '(計上日前のため、利益には含めていません)</span>' : ""; })() + '</div><div><span class="small">利益(税引前)</span><div class="mid num">' + (m.profit === null ? "—" : C.yen(m.profit)) + "</div>" +
      (m.sales !== null && m.source !== "概算" && !m.expenseRecorded ? '<span class="note">経費が未記録のため、売上と同額です(暫定)</span>' : "") + "</div></div></div>";

    // セクション2:働き方
    h += sectionHead(2, lab + "の働き方", "時間をどれだけ有効に使えているか");
    h += '<div class="card">';
    if (m.minutes === null) h += '<p class="muted" style="margin:0">' + lab + "の作業時間は、まだ記録されていません。</p>";
    else {
      var over = isNum(avail) && m.minutes > avail, tp = avail ? Math.min(100, Math.round((m.minutes / avail) * 100)) : 0;
      h += '<div class="small">副業に使った時間' + (avail ? " / 月に使える時間" : "") + est + '</div><div class="mid num">' + C.duration(m.minutes) + (avail ? ' <span class="small">/ ' + C.duration(avail) + "(" + (Math.round((m.minutes / avail) * 1000) / 10) + "%)</span>" : "") + "</div>" +
        (avail ? '<div class="bar growth' + (over ? " over" : "") + '" role="img" aria-label="使える時間の ' + tp + 'パーセントを使用"><i style="width:' + tp + '%"></i></div><div class="small">' + (over ? '<span class="tag warn">超過</span> 使える時間を ' + C.duration(m.minutes - avail) + " 超えています" : "残りの作業可能時間 " + C.duration(avail - m.minutes)) + "</div>" : '<p class="note">月に使える副業時間は<a href="#settings">設定</a>で入力できます。</p>');
    }
    h += '<div class="cols2" style="margin-top:10px"><div><span class="small">時間あたり売上(この月の目安)</span><div class="mid num">' + C.yen(m.rateAll) + '</div></div><div><span class="small">目標に必要な時間あたり売上</span><div class="mid num">' + C.yen(g.required) + '</div></div></div><p class="note">時間あたり売上は契約上の時給ではなく、この月の売上÷この月の作業時間です。月をまたぐ仕事では、案件の採算とは一致しません。' + chRef(5) + "</p></div>";

    // セクション3:成長
    h += sectionHead(3, "副業の成長", "これまでの変化を確認する");
    h += '<div class="card"><h3>月間売上の推移</h3>' + homeChartHTML(ym, target) + '<h3>' + (C.comparePeriods(ym, now).mode === "sameDay" ? "前月の同日時点との比較" : "前の月との比較") + "</h3>" + compareHTML(ym) + "</div>";

    // セクション4:気づき
    var ins = G.insights(d, ym, now);
    h += sectionHead(4, lab + "の気づき", "記録した数字から自動で分析(重要なもの3件まで)");
    h += '<div class="card">' + (ins.length ? ins.map(function (x) { return '<div class="ins"><small>' + esc(x.label) + "</small>" + esc(x.text) + (x.link ? ' <a href="#' + x.link + '">' + esc(x.linkLabel) + "</a>" : "") + "</div>"; }).join("") : '<p class="muted" style="margin:0">記録が増えると、ここに気づきが表示されます。数字だけで原因を決めつけることはしません。</p>') + "</div>";

    // 改善メモ
    var focus = d.actions.filter(function (a) { return a.isFocus && a.status !== "完了"; })[0];
    h += '<div class="card"><h3>改善メモ(任意)</h3>' + (focus ? '<p style="margin:0 0 6px"><span class="tag ok">優先中</span> <b>' + esc(focus.action) + "</b>" + (focus.next ? '<br><span class="small">次の行動:' + esc(focus.next) + "</span>" : "") + ' <a href="#actions">行動計画</a></p>' : "") +
      '<label class="f" style="margin-top:0">次に改善したいことを、1行で<input type="text" data-bind="profile.improveNote" data-type="text" maxlength="200" value="' + esc(d.profile.improveNote || "") + '"></label></div>';

    // お知らせ(重要なものだけ)
    var notes = homeNotices(m);
    if (notes.length) h += '<div class="card"><h3>お知らせ</h3><ul class="list">' + notes.map(function (n) { return "<li><div class=\"main\">" + esc(n[0]) + '</div><a class="btn small" href="#' + n[1] + '">開く</a></li>'; }).join("") + "</ul></div>";
    h += '<p class="note">月10万〜20万円は目標であり、達成を保証するものではありません。</p>';
    return h;
  }
  function homeNotices(m) {
    var d = state.data, out = [];
    if (!d.profile.targetMonthlySales || !d.profile.availableMinutesPerMonth) out.push(["目標売上と、月に使える副業時間を設定する", "settings"]);
    var act = C.monthSummary(d, C.ymOf(today()));
    var has = d.workLogs.length + d.revenues.length + d.expenses.length > 0, lb = d.meta.lastBackupAt ? (Date.now() - Date.parse(d.meta.lastBackupAt)) / 86400000 : null;
    if (has && (lb === null || lb > 30)) out.push(["バックアップを保存する(この端末が壊れたときに備えて)", "settings"]);
    return out.slice(0, 2);
  }

  /* ---------- 統合入力(作業時間と売上を、1つのフォームで) ---------- */
  function clientNameOf(id) { var c = state.data.clients.filter(function (x) { return x.id === id; })[0]; return c ? c.name : ""; }
  function recentClients() {
    var d = state.data, last = Object.create(null);
    d.workLogs.concat(d.revenues).forEach(function (x) { if (x.clientId && (!last[x.clientId] || x.date > last[x.clientId])) last[x.clientId] = x.date; });
    return d.clients.filter(function (c) { return !c.archived; }).sort(function (a, b) { return (last[b.id] || "").localeCompare(last[a.id] || "") || a.name.localeCompare(b.name); });
  }
  function recentTitles(clientId) {
    var seen = Object.create(null), out = [];
    state.data.workLogs.slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; }).forEach(function (w) {
      if (!w.title || seen[w.title]) return;
      if (clientId && w.clientId !== clientId && out.length >= 3) return;
      seen[w.title] = true; out.push(w.title);
    });
    return out.slice(0, 6);
  }
  function jobStatsLabel(job) {
    var d = state.data, ws = d.workLogs.filter(function (x) { return x.jobId === job.id; }), rs = d.revenues.filter(function (x) { return x.jobId === job.id; });
    var dates = ws.concat(rs).map(function (x) { return x.date; }).sort();
    return dateLabel(dates[0]) + "〜 の依頼(" + C.duration(ws.reduce(function (s, x) { return s + x.minutes; }, 0)) + "・売上" + (rs.length ? C.yen(rs.reduce(function (s, x) { return s + x.amount; }, 0)) : "未入力") + ")";
  }
  /* 同じ取引先・同じ作業内容の「進行中の依頼」があるときだけ、続きか新しい依頼かを選んでもらう */
  function jobChoiceHTML(clientId, title, curJobId, selected) {
    var d = state.data, cands = D.openJobsFor(d, clientId || null, title);
    if (!title.trim() || !cands.length) return "";
    if (curJobId && cands.length === 1 && cands[0].id === curJobId) return "";
    var sel = selected && (selected === "new" || cands.some(function (j) { return j.id === selected; })) ? selected : (curJobId && cands.some(function (j) { return j.id === curJobId; }) ? curJobId : cands[0].id);
    return '<fieldset class="jobchoice"><legend>同じ取引先・作業内容の「進行中の依頼」があります</legend>' + cands.map(function (j) {
      return '<label class="check"><input type="radio" name="job" value="' + esc(j.id) + '"' + (sel === j.id ? " checked" : "") + "> 続き:" + esc(jobStatsLabel(j)) + "</label>";
    }).join("") + '<label class="check"><input type="radio" name="job" value="new"' + (sel === "new" ? " checked" : "") + "> 新しい依頼として始める</label></fieldset>";
  }
  function entryInit(m) {
    var rec = m.rec, pre = m.prefill || {}, d = state.data, last = d.settings.last || {};
    var w = rec && rec.work, r = rec && rec.revenue, base = w || r || {};
    var clientId = rec ? (base.clientId || "") : (pre.clientId !== undefined ? pre.clientId || "" : last.clientId || "");
    if (clientId && !d.clients.some(function (c) { return c.id === clientId && !c.archived; })) clientId = rec ? clientId : "";
    var minutes = rec ? (w ? w.minutes : null) : (pre.minutes || null);
    var job = base.jobId ? d.jobs.filter(function (j) { return j.id === base.jobId; })[0] : null;
    return {
      id: rec ? rec.entryId : "", date: rec ? base.date : (pre.date || today()), clientId: clientId, title: rec ? (base.title || "") : (pre.title || ""),
      hours: minutes ? Math.floor(minutes / 60) : "", mins: minutes ? minutes % 60 : "", amount: r ? r.amount : "",
      type: w ? w.type : (pre.type || last.type || workTypes()[0].name), goal: w ? (w.goal || "") : "",
      countedOn: r ? r.date : "", memo: base.memo || "",
      jobId: base.jobId || "", keepOpen: !!(job && job.keepOpen), editing: !!rec
    };
  }
  function entryFormHTML(m) {
    var v = entryInit(m), cl = recentClients(), shown = cl.slice(0, 5);
    if (v.clientId && !shown.some(function (c) { return c.id === v.clientId; })) { var sc = state.data.clients.filter(function (c) { return c.id === v.clientId; })[0]; if (sc) shown.push(sc); }
    var chips = '<button type="button" class="chip" data-act="clientChip" data-v="" aria-pressed="' + (v.clientId === "") + '">未設定</button>' + shown.map(function (c) { return '<button type="button" class="chip" data-act="clientChip" data-v="' + esc(c.id) + '" aria-pressed="' + (v.clientId === c.id) + '">' + esc(c.name) + "</button>"; }).join("") + '<button type="button" class="chip" data-act="clientChip" data-v="__new" aria-pressed="false">+ 新しい取引先</button>';
    var titles = recentTitles(v.clientId).map(function (t) { return '<button type="button" class="chip" data-act="titleChip" data-t="' + esc(t) + '">' + esc(t) + "</button>"; }).join("");
    var f = '<form data-form="entry" id="entryForm" novalidate><input type="hidden" name="entryId" value="' + esc(v.id) + '"><input type="hidden" name="client" value="' + esc(v.clientId) + '">' +
      '<label class="f" style="margin-top:0">日付<input type="date" name="date" value="' + esc(v.date) + '"></label>' +
      '<div class="f">取引先(任意)</div><div class="chips" role="group" aria-label="取引先">' + chips + '</div><div data-newclient hidden><label class="f">新しい取引先の名前<span class="hint">ニックネームで構いません。実名は不要です</span><input type="text" name="newClient" maxlength="40"></label></div>' +
      '<label class="f">作業内容<input type="text" name="title" maxlength="100" value="' + esc(v.title) + '" placeholder="例:SEO記事制作" autocomplete="off"></label>' + (titles ? '<div class="chips" role="group" aria-label="よく使う作業内容">' + titles + "</div>" : "") +
      '<div class="f" id="timeLabel">作業時間</div><div class="stepper" role="group" aria-labelledby="timeLabel"><button type="button" class="pm" data-act="timeStep" data-d="-60" aria-label="1時間減らす">−</button><input type="text" inputmode="numeric" name="hours" value="' + esc(v.hours) + '" aria-label="時間" placeholder="0"><span>時間</span><input type="text" inputmode="numeric" name="mins" value="' + esc(v.mins) + '" aria-label="分" placeholder="0"><span>分</span><button type="button" class="pm" data-act="timeStep" data-d="60" aria-label="1時間増やす">+</button></div>' +
      '<div class="chips" role="group" aria-label="時間の目安"><button type="button" class="chip" data-act="timeStep" data-d="-5">−5分</button><button type="button" class="chip" data-act="timeStep" data-d="5">+5分</button>' + [30, 60, 120, 180].map(function (x) { return '<button type="button" class="chip" data-act="timeSet" data-min="' + x + '">' + (x < 60 ? x + "分" : x / 60 + "時間") + "</button>"; }).join("") + '</div>' +
      '<label class="f">売上(任意)<span class="hint">納品した金額。経費・税金を引く前の金額です</span><input type="text" inputmode="numeric" name="amount" value="' + esc(v.amount) + '" placeholder="例:6000"></label>' +
      '<div data-jobchoice data-curjob="' + esc(v.jobId) + '">' + jobChoiceHTML(v.clientId, v.title, v.jobId, v.jobId) + "</div>" +
      '<div class="hint" data-ratehint hidden></div>' +
      '<details class="more"><summary>詳細(種類・目的・メモ・売上の計上日)</summary>' +
      '<div class="row2"><label class="f">作業の種類<select name="type">' + workTypes().map(function (t) { return opt(t.name, t.name, t.name === v.type); }).join("") + '</select></label><label class="f">作業の目的' + goalSelect(v.goal).replace(opt("", "未設定", !v.goal), opt("", "種類にあわせる", !v.goal)) + "</label></div>" +
      '<div class="row2"><label class="f">売上の計上日<span class="hint">売上を数える日です(納品した日など、ご自身で決めた日)。空欄なら、上の日付です</span><input type="date" name="countedOn" value="' + esc(v.countedOn) + '"></label></div>' +
      '<label class="check"><input type="checkbox" name="keepOpen"' + (v.keepOpen ? " checked" : "") + '> この依頼はまだ続く(売上を記録しても「納品済」にしません)</label>' +
      '<label class="f">メモ(任意)<textarea name="memo" maxlength="500">' + esc(v.memo) + "</textarea></label></details>" +
      '<div class="err" role="alert"></div><div class="actions"><button class="btn primary" type="submit">' + (v.editing ? "保存する" : "記録する") + "</button>" + (v.editing ? '<button class="btn" type="button" data-act="closeModal">やめる</button><button class="btn ghost" type="button" data-act="delEntry" data-eid="' + esc(v.id) + '">削除</button>' : (m.inline ? "" : '<button class="btn" type="button" data-act="closeModal">やめる</button>') + '<button class="btn" type="button" data-act="entryCopyLast">前回と同じ内容</button>') + "</div></form>";
    return f;
  }
  /* フォームの入力を読み取る。解釈できない入力は、保存せずにエラーにする */
  function readEntryForm(form) {
    var g = function (n) { return form.elements[n] ? String(form.elements[n].value).trim() : ""; }, errs = [], minutes = null, amount = null;
    var hs = g("hours"), ms = g("mins");
    if (hs !== "" || ms !== "") {
      var h = hs === "" ? 0 : D.toNum(hs), mi = ms === "" ? 0 : D.toNum(ms);
      if (!isNum(h) || !isNum(mi) || Math.floor(h) !== h || Math.floor(mi) !== mi || h < 0 || mi < 0 || mi > 59) errs.push("作業時間は、時間(整数)と分(0〜59)で入力してください");
      else { minutes = h * 60 + mi; if (minutes === 0) minutes = null; }
    }
    var as = g("amount");
    if (as !== "") { var a = D.toNum(as); if (!isNum(a) || Math.floor(a) !== a || a < 1) errs.push("売上は1円以上の整数で入力してください(例:6000)"); else amount = a; }
    var cv = g("client");
    if (cv === "__new" && !g("newClient")) errs.push("新しい取引先の名前を入力してください");
    var jr = form.querySelector("input[name=job]:checked");
    return { errs: errs, input: {
      entryId: g("entryId") || undefined, date: g("date"), clientId: cv && cv !== "__new" ? cv : null, newClientName: cv === "__new" ? g("newClient") : "",
      title: g("title"), minutes: minutes, amount: amount, type: g("type") || undefined, goal: g("goal") || undefined, memo: g("memo"),
      countedOn: g("countedOn") || undefined, jobChoice: jr ? jr.value : undefined,
      keepOpen: form.elements.keepOpen ? form.elements.keepOpen.checked : undefined
    } };
  }
  function formErrIn(form, msg) { var e = form.querySelector(".err"); if (e) e.textContent = msg; }
  /* 保存まで1つの処理にする。保存に失敗したら、追加・変更した分を元に戻す(片方だけ残らない) */
  function transact(fn) {
    var d = state.data, snap = D.clone({ clients: d.clients, jobs: d.jobs, workLogs: d.workLogs, revenues: d.revenues, expenses: d.expenses, settings: d.settings, recurringExpenses: d.recurringExpenses, recurringSkips: d.recurringSkips });
    var res = fn();
    if (!res.ok) return res;
    if (!persist({ keepView: true })) { d.clients = snap.clients; d.jobs = snap.jobs; d.workLogs = snap.workLogs; d.revenues = snap.revenues; d.expenses = snap.expenses; d.settings = snap.settings; d.recurringExpenses = snap.recurringExpenses; d.recurringSkips = snap.recurringSkips; return { ok: false, errors: ["保存できなかったため、記録は追加・変更されていません"] }; }
    return res;
  }
  function saveEntryForm(form) {
    var rd = readEntryForm(form);
    if (rd.errs.length) return formErrIn(form, rd.errs[0]);
    var res = transact(function () {
      var r = D.applyEntry(state.data, rd.input);
      if (r.ok) state.data.settings.last = { type: rd.input.type || (state.data.settings.last || {}).type, clientId: r.clientId };
      return r;
    });
    if (!res.ok) return formErrIn(form, res.errors[0]);
    state.selDate = rd.input.date; state.ym = C.ymOf(rd.input.date); state.modal = null;
    toast(rd.input.entryId ? "保存しました" : "記録しました"); render();
  }
  /* 入力中に、時間あたりの目安と、依頼の選択肢を更新する(画面全体は作り直さない) */
  function refreshEntryLive(form) {
    var rd = readEntryForm(form), i = rd.input, hint = form.querySelector("[data-ratehint]");
    if (hint) {
      if (i.minutes && i.amount) { hint.hidden = false; hint.innerHTML = "この記録だけの目安:時間あたり <b>" + C.yen(C.actualRate(i.amount, i.minutes)) + '</b><br><span class="note">案件全体の時間あたり売上ではありません。複数日の仕事は、分析の「仕事別」で合計を確認できます。</span>'; }
      else hint.hidden = true;
    }
    var box = form.querySelector("[data-jobchoice]");
    if (box) {
      var cur = box.getAttribute("data-curjob") || "", chk = form.querySelector("input[name=job]:checked");
      var html = jobChoiceHTML(i.clientId, i.title, cur, chk ? chk.value : undefined);
      if (box.innerHTML !== html) box.innerHTML = html;
    }
    var nc = form.querySelector("[data-newclient]"); if (nc) nc.hidden = form.elements.client.value !== "__new";
  }
  function setEntryMinutes(form, total) {
    total = Math.max(0, Math.min(D.LIMITS.maxMinutes, total));
    form.elements.hours.value = total ? Math.floor(total / 60) : ""; form.elements.mins.value = total ? total % 60 : "";
  }
  function currentEntryMinutes(form) { var h = D.toNum(form.elements.hours.value || "0"), m = D.toNum(form.elements.mins.value || "0"); return (isNum(h) ? h : 0) * 60 + (isNum(m) ? m : 0); }
  function lastEntry() {
    var rows = C.entryRows(state.data, "2000-01-01", "2100-12-31").filter(function (r) { return r.kind === "entry" && r.work; });
    return rows[0] || null;
  }

  /* ---------- 記録画面 ---------- */
  function rowHTML(row) {
    if (row.kind === "expense") {
      var e = row.rec;
      return '<li><div class="main"><div class="ttl"><span class="tag">経費</span> ' + esc(e.title || e.category || "経費") + (e.auto ? ' <span class="tag est">自動計上</span>' : "") + '</div><div class="meta">' + dateLabel(e.date) + (e.category ? " ・ " + esc(e.category) : "") + '</div></div><div class="num"><b>' + C.yen(e.amount) + '</b></div><button class="btn small ghost" data-act="edit" data-kind="exp" data-id="' + esc(e.id) + '">編集</button></li>';
    }
    if (row.kind === "entry") {
      var w = row.work, r = row.revenue, b = w || r, job = b.jobId ? state.data.jobs.filter(function (j) { return j.id === b.jobId; })[0] : null;
      var parts = [dateLabel(b.date)];
      if (b.clientId) parts.push(esc(clientNameOf(b.clientId)));
      if (w) parts.push(C.duration(w.minutes));
      if (r) parts.push("売上 " + C.yen(r.amount) + (r.date !== (w ? w.date : r.date) ? "(計上日 " + dateLabel(r.date) + ")" : ""));
      return '<li><div class="main"><div class="ttl"><span class="tag">記録</span> ' + esc(b.title || (w ? w.type : "売上")) + (job ? ' <span class="tag">' + esc(C.jobStatus(state.data, job)) + "</span>" : "") + '</div><div class="meta">' + parts.join(" ・ ") + '</div></div><button class="btn small ghost" data-act="editEntry" data-eid="' + esc(row.entryId) + '" aria-label="編集">編集</button></li>';
    }
    var k = row.kind === "work" ? "work" : "rev", x = row.rec, lab = row.kind === "work" ? "作業" : "売上";
    return '<li><div class="main"><div class="ttl"><span class="tag">' + lab + '(旧)</span> ' + esc(x.title || (row.kind === "work" ? x.type : "売上")) + '</div><div class="meta">' + dateLabel(x.date) + (x.clientId ? " ・ " + esc(clientNameOf(x.clientId)) : "") + '</div></div><div class="num"><b>' + (row.kind === "work" ? C.duration(x.minutes) : C.yen(x.amount)) + '</b></div><button class="btn small ghost" data-act="edit" data-kind="' + k + '" data-id="' + esc(x.id) + '">編集</button></li>';
  }
  function allRows(from, to) {
    var rows = C.entryRows(state.data, from, to);
    state.data.expenses.filter(function (e) { return e.date >= from && e.date <= to; }).forEach(function (e) { rows.push({ kind: "expense", date: e.date, rec: e }); });
    return rows.sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
  }
  function logView() {
    var d = state.data, ym = state.ym;
    var h = '<div class="pagehead"><div><h1>記録</h1><p class="sub">日々の仕事を残す</p></div></div>';
    h += '<div class="card hero" id="entryCard"><h2>今日の副業を記録する</h2><p class="help">作業時間と売上を、まとめて記録します。どちらか一方だけでも保存できます。</p>' + entryFormHTML({ rec: null, prefill: null, inline: true }) + "</div>";
    h += '<div class="card"><h2>経費を記録する</h2><p class="help">その都度かかった経費を登録します。毎月かかる経費は、<a href="#settings">設定の固定経費</a>に登録すると、自動で計上されます。</p><div class="actions" style="margin-top:0"><button class="btn" data-act="openExp">+ 経費を記録</button></div></div>';
    var rows = allRows(ym + "-01", ym + "-31");
    h += '<div class="card"><h2>これまでの記録</h2>' + ymNav() + (rows.length ? '<ul class="list">' + rows.map(rowHTML).join("") + "</ul>" : '<p class="muted">この月の記録はありません。</p>');
    var legacy = rows.some(function (r) { return r.kind === "work" || r.kind === "revenue"; });
    if (legacy) h += '<p class="note">「(旧)」は、統合入力の前に付けた記録です。作業と売上を自動では組み合わせず、別の行で表示しています。</p>';
    h += "</div>";
    // カレンダー
    var has = {};
    d.workLogs.concat(d.revenues, d.expenses).forEach(function (r) { if (C.ymOf(r.date) === ym) has[r.date] = true; });
    var cells = '<div class="dow">日</div><div class="dow">月</div><div class="dow">火</div><div class="dow">水</div><div class="dow">木</div><div class="dow">金</div><div class="dow">土</div>';
    for (var i = 0; i < C.firstDow(ym); i++) cells += '<button class="empty" disabled aria-hidden="true"></button>';
    for (var day = 1; day <= C.daysInMonth(ym); day++) {
      var ds = ym + "-" + (day < 10 ? "0" : "") + day;
      cells += '<button data-act="selDay" data-date="' + ds + '" class="' + (ds === today() ? "today " : "") + (ds === state.selDate ? "sel" : "") + '" aria-label="' + day + "日" + (has[ds] ? " 記録あり" : "") + '"' + (ds === state.selDate ? ' aria-pressed="true"' : "") + ">" + day + '<span class="dot">' + (has[ds] ? "●" : "") + "</span></button>";
    }
    var dayRows = allRows(state.selDate, state.selDate);
    h += '<div class="card"><h2>カレンダー</h2><div class="cal">' + cells + '</div><h3>' + dateLabel(state.selDate) + "の記録</h3>" + (dayRows.length ? '<ul class="list">' + dayRows.map(rowHTML).join("") + "</ul>" : '<p class="muted" style="margin:0">この日の記録はありません。</p>') + "</div>";
    return h;
  }

  function analysisView() {
    var d = state.data, ym = state.ym;
    var m = C.monthViewWithBaseline(d, ym), g = C.goalMetrics(d.profile, m);
    var est = m.source === "概算" ? ' <span class="tag est">概算(初回設定)</span>' : "";
    var h = '<div class="pagehead"><div><h1>分析</h1><p class="sub">副業の変化や改善点を知る</p></div></div><p class="lead">記録した数字から、今の現在地と、目標に必要な働き方を確認します。' + chRef(2) + "</p>";
    h += '<div class="calhead"><button class="btn small ghost" data-act="ymPrev">‹ 前の月</button><span class="ttl">' + ymLabel(ym) + est + '</span><button class="btn small ghost" data-act="ymNext">次の月 ›</button></div>';
    if (m.source === "なし") return h + '<div class="card"><p style="margin:0">この月の記録はまだありません。<button class="link" data-act="go" data-go="log">記録</button>から作業・売上・経費を追加すると、ここに集計されます。</p></div>';

    h += '<div class="cards three">' + kpi("売上", C.yen(m.sales), "経費・税金を引く前") + kpi("経費", C.yen(m.expense), "") + kpi("利益(税引前)", C.yen(m.profit), m.sales !== null && m.source !== "概算" && !m.expenseRecorded ? "経費が未記録のため、売上と同額です(暫定)" : "記録済みの経費を引いた利益です。売上と利益は別の数字です") + "</div>";
    h += '<div class="card"><h2>時間あたり売上</h2><div class="cards two">' +
      kpi("副業全体の時間で計算", C.yen(m.rateAll), "合計 " + C.duration(m.minutes) + "(営業・連絡・事務なども含む)") +
      kpi("実作業の時間で計算", C.yen(m.rateActual), m.minutesActual === null ? "" : "実作業 " + C.duration(m.minutesActual) + "(設定で変更できます)") + "</div>" +
      '<p class="note">「時間あたり売上」は契約上の時給ではなく、副業に使った時間に対して得られた売上です。報酬が発生しない時間にも目を向けるために、2通りで表示しています。' + chRef(2) + "</p></div>";

    h += '<div class="card"><h2>目標との比較</h2>';
    if (!d.profile.targetMonthlySales || !d.profile.availableMinutesPerMonth) h += '<p class="muted" style="margin:0">目標売上と月に使える時間を<a href="#style">自分の副業スタイル</a>で設定すると、ここに比較が表示されます。</p>';
    else {
      h += '<table class="t"><tr><th>目標の月間売上</th><td class="r num">' + C.yen(d.profile.targetMonthlySales) + "</td></tr>" +
        "<tr><th>月に使える時間</th><td class=\"r num\">" + C.duration(d.profile.availableMinutesPerMonth) + "</td></tr>" +
        "<tr><th>目標達成率</th><td class=\"r num\">" + C.percent(g.achievement) + "</td></tr>" +
        "<tr><th>目標までの差額</th><td class=\"r num\">" + (g.gap === null ? "—" : g.gap > 0 ? C.yen(g.gap) : "目標を超えています") + "</td></tr>" +
        "<tr><th>目標に必要な時間あたり売上(円未満切り上げ)</th><td class=\"r num\"><b>" + C.yen(g.required) + "</b></td></tr>" +
        "<tr><th>今の時間あたり売上(副業全体)</th><td class=\"r num\"><b>" + C.yen(m.rateAll) + "</b></td></tr>" +
        "<tr><th>今の時間あたり売上のまま目標に届く時間</th><td class=\"r num\">" + C.duration(g.neededMinutes) + "</td></tr>" +
        "<tr><th>今の働き方のままの想定月間売上</th><td class=\"r num\">" + C.yen(g.projected) + "</td></tr>" +
        "<tr><th>使える時間の残り</th><td class=\"r num\">" + (g.remainingMinutes === null ? "—" : g.remainingMinutes >= 0 ? C.duration(g.remainingMinutes) : "超過 " + C.duration(-g.remainingMinutes)) + "</td></tr></table>" +
        '<p class="note">想定月間売上は、現在の働き方や仕事の需要が変わらないと仮定した試算であり、将来の収入予測ではありません。目標は保証ではありません。</p>';
    }
    h += "</div>";
    h += expenseBreakdownHTML(ym);
    h += improveLinksHTML();

    var types = C.minutesByType(d, ym);
    if (types.length) {
      var tot = types.reduce(function (s, t) { return s + t.minutes; }, 0);
      h += '<div class="card"><h2>時間の内訳(作業の種類)</h2><div class="rows">' + types.map(function (t) {
        return '<div class="rowbar"><span class="nm">' + esc(t.type) + '</span><div class="bar growth"><i style="width:' + Math.round((t.minutes / tot) * 100) + '%"></i></div><span class="v num">' + C.duration(t.minutes) + "</span></div>";
      }).join("") + "</div>" + chRef(5);
      var goals = C.minutesByGoal(d, ym);
      h += "<h3>時間の使い道(作業の目的)</h3><div class=\"rows\">" + N.GOALS.map(function (gl) {
        return '<div class="rowbar"><span class="nm">' + esc(gl.label) + '</span><div class="bar accent"><i style="width:' + (tot ? Math.round((goals[gl.key] / tot) * 100) : 0) + '%"></i></div><span class="v num">' + C.duration(goals[gl.key]) + "</span></div>";
      }).join("") + (goals.none ? '<div class="rowbar"><span class="nm">未設定</span><div class="bar"><i style="width:' + Math.round((goals.none / tot) * 100) + '%"></i></div><span class="v num">' + C.duration(goals.none) + "</span></div>" : "") + '</div><p class="note">どの目的にどれだけ使うかは自由です。理想の配分はありません。' + chRef(8) + "</p>" +
        '<details><summary>自分で目標の時間配分を決める(任意)</summary><p class="note" style="margin-top:0">決めたい場合だけ入力します。空欄の目的には、目標を設けません。</p>' +
        N.GOALS.map(function (gl) { return bindField(gl.label + "(月・時間)", "profile.goalTargetMinutes." + gl.key, "hours", isNum(d.profile.goalTargetMinutes[gl.key]) ? "今月の実績:" + C.duration(goals[gl.key]) : ""); }).join("") + "</details></div>";
    }


    var cols = [];
    for (var i = 5; i >= 0; i--) { var y = C.addMonthsYM(ym, -i); cols.push({ ym: y, s: C.monthSummary(d, y) }); }
    var max = Math.max.apply(null, cols.map(function (c) { return c.s.sales || 0; }).concat([d.profile.targetMonthlySales || 0, 1]));
    h += '<div class="card"><h2>売上の推移(6か月)</h2><div class="cols">' + cols.map(function (c) {
      return '<div class="col' + (c.ym === ym ? " cur" : "") + '"><span class="num">' + (c.s.sales === null ? "—" : manLabel(c.s.sales)) + '</span><i style="height:' + Math.round(((c.s.sales || 0) / max) * 100) + '%"></i><span class="t">' + Number(c.ym.split("-")[1]) + "月</span></div>";
    }).join("") + '</div><p class="note">金額の単位は万円です(例:35万=350,000円)。「—」は記録なしです。' + (d.profile.targetMonthlySales ? "目標:" + C.yen(d.profile.targetMonthlySales) + "。" : "") + "</p></div>";
    return h;
  }

  /* 分析の結果から、改善のための機能へ移動できるようにする */
  function improveLinksHTML() {
    var d = state.data, res = G.diagnose(d, {}, state.ym), flagged = res.items.filter(function (x) { return x.flagged; }).slice(0, 3);
    var h = '<div class="card"><h2>この結果から、次に何をする?</h2>';
    if (!flagged.length) return h + '<p style="margin:0">数字だけでは課題を決めつけられません。<a href="#diagnosis">課題診断</a>で、自分の状況に近いものを選んでみましょう。</p><p class="note">関連する機能:<a href="#sim">売上改善シミュレーション</a> / <a href="#efficiency">仕事の効率化</a> / <a href="#clients">取引先・収入源</a></p></div>';
    h += '<p class="note" style="margin-top:0">記録の数字から、検討する価値がありそうな課題です(目安です。課題を決めるのは自分です)。</p><ul class="list">' + flagged.map(function (x) {
      return '<li><div class="main"><div class="ttl">' + esc(x.label) + " " + chRef(x.chapter) + '</div><div class="meta">' + esc(x.evidence[0] || "") + '</div><div class="meta">' + relLinks(x.related) + '</div></div><button class="btn small" data-act="diagAdd" data-key="' + x.key + '">行動計画に追加</button></li>';
    }).join("") + '</ul><div class="actions"><a class="btn small" href="#diagnosis">課題診断で整理する</a></div></div>';
    return h;
  }

  /* ---------- 自分の副業スタイル ---------- */
  var AXES = [
    ["time", "時間", "副業に使える時間についてのメモ。時間の数字は上の「月に使える副業時間」に入力します"],
    ["money", "お金", "副業に使える予算"],
    ["speed", "スピード", "いつまでに収入を増やしたいか"],
    ["skill", "スキル", "今ある知識や経験、新しく学びたいこと"],
    ["workRelation", "本業との相性", "本業への影響、体力や集中力"],
    ["people", "人との関わり", "自分に合う仕事の進め方"],
    ["purpose", "目的", "副業で何を実現したいか"],
    ["future", "将来", "今後どんな働き方をしたいか(上の「将来実現したい働き方」にあたります)"]
  ];
  function styleView() {
    var p = state.data.profile, d = state.data, m = C.monthSummary(d, C.ymOf(today()));
    var h = "<h1>自分の副業スタイル</h1><p class=\"lead\">ここで決めた条件は、新しい仕事を検討するときや、月ごとの振り返りの判断基準になります。入力した内容は自動で保存されます。" + chRef(2) + "</p>";
    h += '<div class="card"><h2>基本の設定</h2>' +
      bindField("今の副業内容", "profile.currentSideJob", "text", "") +
      bindField("副業の経験年数・期間", "profile.experience", "text", "例:2年") +
      '<div class="row2">' + bindField("目標の月間売上(円)", "profile.targetMonthlySales", "yen", "目標であり、保証ではありません") + bindField("最低限確保したい月間売上(円・任意)", "profile.minMonthlySales", "yen", "") + "</div>" +
      bindField("月に使える副業時間(時間)", "profile.availableMinutesPerMonth", "hours", "実際に使える時間") +
      bindArea("大切にしたい生活上の条件", "profile.valuedConditions", "") +
      bindArea("将来実現したい働き方(8つの軸の「将来」にあたります)", "profile.wishFuture", "") + "</div>";

    h += '<div class="card"><h2>8つの軸</h2><p class="note" style="margin-top:0">考えるためのメモです。入力は任意で、いつでも書き換えられます。</p>' +
      AXES.filter(function (a) { return a[0] !== "future"; }).map(function (a) {
        return bindArea(a[1] + "(" + a[2] + ")", "profile.axes." + a[0], "");
      }).join("") + "</div>";

    var conds = p.mustConditions;
    h += '<div class="card"><h2>絶対に譲れない条件</h2><p class="note" style="margin-top:0">例:家族との予定を優先する/睡眠時間を確保する/本業に支障を出さない。時間や経費の上限を決めると、今月の記録と照らして参考表示します(判定は目安で、守れているかは自分で判断してください)。</p>';
    h += conds.length ? '<ul class="list">' + conds.map(function (c, i) {
      var st = "";
      if (c.limitType === "hours" && isNum(c.limitValue)) st = m.minutes === null ? "今月:未記録" : m.minutes <= c.limitValue * 60 ? '<span class="tag ok">今月:上限内(' + C.duration(m.minutes) + ")</span>" : '<span class="tag warn">今月:上限を超過(' + C.duration(m.minutes) + ")</span>";
      if (c.limitType === "expense" && isNum(c.limitValue)) st = m.expense === null ? "今月:経費未記録" : m.expense <= c.limitValue ? '<span class="tag ok">今月:上限内(' + C.yen(m.expense) + ")</span>" : '<span class="tag warn">今月:上限を超過(' + C.yen(m.expense) + ")</span>";
      return '<li><div class="main"><div class="ttl">' + (c.active ? "" : '<span class="tag">一時停止中</span> ') + esc(c.text) + '</div><div class="meta">' + (c.limitType === "hours" ? "上限:月 " + c.limitValue + "時間 " : c.limitType === "expense" ? "上限:月 " + C.yen(c.limitValue) + " " : "") + st + '</div></div><button class="btn small ghost" data-act="condToggle" data-i="' + i + '">' + (c.active ? "一時停止" : "再開") + '</button><button class="btn small ghost" data-act="condDel" data-i="' + i + '">削除</button></li>';
    }).join("") + "</ul>" : '<p class="muted">まだ登録されていません。</p>';
    h += '<form data-form="cond" style="margin-top:10px"><label class="f">条件を追加<input type="text" name="text" maxlength="100" placeholder="例:家族との予定を優先する"></label>' +
      '<div class="row2"><label class="f">上限の種類(任意)<select name="limitType">' + opt("none", "上限なし", true) + opt("hours", "月間の副業時間(時間)", false) + opt("expense", "月間の経費(円)", false) + '</select></label><label class="f">上限の値<input type="text" inputmode="decimal" name="limitValue" placeholder="例:60"></label></div><div id="condErr" class="err" role="alert"></div><div class="actions"><button class="btn" type="submit">追加する</button></div></form></div>';

    h += '<div class="card"><h2>設計書として見る</h2><p class="note" style="margin-top:0">今の設定を1つの文章にまとめます。コピーして保存・共有できます。</p><div class="actions"><button class="btn" data-act="sheet">設計書を表示する</button></div></div>';
    return h;
  }
  function bindField(label, path, type, hint) {
    var v = getPath(state.data, path);
    var show = type === "hours" ? C.minutesToHours(v) : v;
    return '<label class="f">' + esc(label) + (hint ? '<span class="hint">' + esc(hint) + "</span>" : "") + '<input type="text" ' + (type === "text" ? "" : 'inputmode="decimal" ') + 'data-bind="' + path + '" data-type="' + type + '" value="' + esc(show === null || show === undefined ? "" : show) + '" maxlength="120"></label>';
  }
  function bindArea(label, path, hint) {
    return '<label class="f">' + esc(label) + '<textarea data-bind="' + path + '" data-type="text" maxlength="1000">' + esc(getPath(state.data, path) || "") + "</textarea></label>";
  }
  function sheetText() {
    var d = state.data, p = d.profile, m = C.monthSummary(d, C.ymOf(today()));
    var L = ["【副業の設計書】" + today(), "", "今の副業:" + (p.currentSideJob || "未入力") + "(" + (p.experience || "期間未入力") + ")",
      "目標の月間売上:" + (p.targetMonthlySales ? C.yen(p.targetMonthlySales) : "未入力") + " / 最低限確保したい売上:" + (p.minMonthlySales ? C.yen(p.minMonthlySales) : "未入力"),
      "月に使える副業時間:" + (p.availableMinutesPerMonth ? C.duration(p.availableMinutesPerMonth) : "未入力"),
      "目標に必要な時間あたり売上:" + C.yen(C.requiredRate(p.targetMonthlySales, p.availableMinutesPerMonth)) + "(円未満切り上げ。契約上の時給ではありません)", "",
      "大切にしたい生活上の条件:" + (p.valuedConditions || "未入力"), "将来実現したい働き方:" + (p.wishFuture || "未入力"), "", "譲れない条件:"];
    var act = p.mustConditions.filter(function (c) { return c.active; });
    L = L.concat(act.length ? act.map(function (c) { return "・" + c.text; }) : ["・未設定"]);
    L.push("", "8つの軸:");
    AXES.filter(function (a) { return a[0] !== "future"; }).forEach(function (a) { L.push("・" + a[1] + ":" + (p.axes[a[0]] || "未入力")); });
    L.push("", "※月10万〜20万円は目標であり、達成を保証するものではありません。");
    return L.join("\n");
  }

  /* ---------- 設定・データ管理 ---------- */
  /* ---------- 分析:仕事別(1つの依頼ごと) ---------- */
  function jobsView() {
    var d = state.data, ym = state.ym, list = C.jobsOverview(d, ym);
    var h = '<div class="pagehead"><div><h1>仕事別</h1><p class="sub">1つの依頼ごとに、期間全体で集計します</p></div></div>';
    h += '<p class="lead">同じ取引先・同じ作業内容でも、納品したあとの記録は「新しい依頼」として分けて集計します。月をまたぐ依頼は、分割せず1行で表示し、この月の分を併記します。' + chRef(3) + "</p>" + ymNav();
    if (!list.length) h += '<div class="card"><p class="muted" style="margin:0">この月に記録のある依頼は、ありません。記録で「作業内容」を入力すると、依頼ごとに集計されます。</p></div>';
    else h += '<div class="card"><ul class="list">' + list.map(function (j) {
      var part = j.minutes !== j.monthMinutes || j.sales !== j.monthSales ? '<div class="meta">' + ymLabel(ym) + "の分:" + C.duration(j.monthMinutes) + " ・ 売上 " + C.yen(j.monthSales) + "</div>" : "";
      return '<li class="jobrow"><div class="main"><div class="ttl">' + esc(j.title || "(作業内容なし)") + ' <span class="tag ' + (j.status === "納品済" ? "ok" : "") + '">' + j.status + '</span></div><div class="meta">' + (j.clientName ? esc(j.clientName) + " ・ " : "") + dateLabel(j.firstDate) + "〜" + dateLabel(j.lastDate) + "</div>" + part + '</div><div class="jobnum"><div class="num"><b>' + C.duration(j.minutes) + '</b></div><div class="num">' + (j.hasSales ? C.yen(j.sales) : "売上未入力") + '</div><div class="num small">' + (j.rate !== null ? C.yen(j.rate) + "/時間" : (j.hasSales ? "—" : "納品後に計算")) + "</div></div></li>";
    }).join("") + '</ul><p class="note">売上のない依頼は、時間あたり売上を計算しません。時間あたり売上は契約上の時給ではありません。</p></div>';
    var noJob = d.workLogs.filter(function (w) { return C.ymOf(w.date) === ym && !w.jobId; }).length;
    if (noJob) h += '<p class="note">依頼が設定されていない作業記録が ' + noJob + " 件あります(統合入力の前の記録など)。この一覧には含まれません。</p>";
    return h;
  }

  /* ---------- 設定 ---------- */
  function settingsView() {
    var d = state.data, s = d.settings;
    var h = '<div class="pagehead"><div><h1>設定</h1><p class="sub">自分に合った利用条件を設定する</p></div></div>';
    h += '<div class="card"><h2>目標設定</h2><p class="help">入力した内容は自動で保存されます。目標は、達成を保証するものではありません。</p>' +
      bindField("目標の月間売上(円)", "profile.targetMonthlySales", "yen", "") + bindField("月に使える副業時間(時間)", "profile.availableMinutesPerMonth", "hours", "実際に使える時間") + bindField("最低限確保したい月間売上(円・任意)", "profile.minMonthlySales", "yen", "") + "</div>";
    h += recurringCardHTML();
    h += '<div class="card"><h2>取引先・自分の条件</h2><ul class="list"><li><div class="main"><b>取引先・収入源</b><div class="meta">追加・編集・アーカイブ、収入源の分類</div></div><a class="btn small" href="#clients">開く</a></li><li><div class="main"><b>自分の副業スタイル</b><div class="meta">大切にしたい生活の条件、譲れない条件、8つの軸</div></div><a class="btn small" href="#style">開く</a></li></ul></div>';
    h += '<div class="card"><h2>記録の設定</h2><p class="note" style="margin-top:0">「実作業」にチェックした種類だけで、実作業ベースの時間あたり売上を計算します。目的は、記録時の初期値になります。<b>ここでの変更は、これから付ける記録に適用されます。</b>過去の記録の集計は変わりません。</p><ul class="list">' + s.workTypes.map(function (t, i) {
      return '<li><div class="main"><div class="ttl">' + esc(t.name) + '</div><div class="meta"><label><input type="checkbox" data-wt="' + i + '" data-f="actual"' + (t.actual ? " checked" : "") + "> 実作業</label> ・ 目的 <select data-wt=\"" + i + "\" data-f=\"goal\" aria-label=\"" + esc(t.name) + "の目的\" style=\"display:inline;width:auto;min-height:36px;margin:0\">" + N.GOALS.map(function (g) { return opt(g.key, g.label, t.goal === g.key); }).join("") + '</select></div></div><button class="btn small ghost" data-act="wtDel" data-i="' + i + '">削除</button></li>';
    }).join("") + '</ul><form data-form="wt" style="margin-top:8px"><label class="f">作業の種類を追加<input type="text" name="name" maxlength="40"></label><div class="actions"><button class="btn small" type="submit">追加</button></div></form>' +
      '<h3>経費の分類</h3><ul class="list">' + s.expenseCategories.map(function (c, i) { return '<li><div class="main">' + esc(c) + '</div><button class="btn small ghost" data-act="ecDel" data-i="' + i + '">削除</button></li>'; }).join("") + '</ul><form data-form="ec"><label class="f">経費の分類を追加<input type="text" name="name" maxlength="40"></label><div class="actions"><button class="btn small" type="submit">追加</button></div></form></div>';
    h += '<div class="card"><h2>補助機能</h2><p class="help">日常の記録には必要ありません。必要なときに使います。入力済みのデータは、そのまま使えます。</p><ul class="list">' + [
      ["efficiency", "仕事の効率化", "工程ごとの時間を見直す"], ["skills", "知識・経験の棚卸し", "今ある力を整理する"], ["ideas", "新しい仕事の可能性", "相談の記録、新しい仕事の検討"],
      ["actions", "行動計画", "改善の行動を決める"], ["review", "週間・任意期間の振り返り", "自動の月間レポートとは別に、必要なときに使う"], ["chapters", "章から探す", "悩みに合わせて、読み返す章を探す"], ["guide", "使い方ガイド", "基本の流れ、数字の見方"]
    ].map(function (x) { return '<li><div class="main"><b>' + x[1] + '</b><div class="meta">' + x[2] + '</div></div><a class="btn small" href="#' + x[0] + '">開く</a></li>'; }).join("") + "</ul></div>";
    h += lockCardHTML();
    h += '<div class="card"><h2>データ管理</h2><h3>データの保存について</h3><ul style="margin:0;padding-left:20px;font-size:14px"><li>入力内容は<b>この端末のこのブラウザの中だけ</b>に自動で保存されます。外部には送信されません。</li><li>端末やブラウザを変えると引き継げません。<b>端末間の自動同期はありません。</b>別の端末で使うときは、バックアップを保存して読み込んでください。</li><li>ブラウザのデータ削除や、長期間使わないことで、記録が消える場合があります。定期的にバックアップを保存してください。</li></ul>' +
      '<h3>バックアップ</h3><p class="note" style="margin:0 0 8px">最後に保存した日時:' + (d.meta.lastBackupAt ? esc(new Date(d.meta.lastBackupAt).toLocaleString("ja-JP")) : "まだ保存していません") + '</p><div class="actions" style="margin-top:0"><button class="btn primary" data-act="backup">バックアップを保存する(JSON)</button></div>' +
      '<label class="f" style="margin-top:16px">バックアップから復元する<span class="hint">現在のデータは上書きされます(旧版のバックアップは、今のデータに追加します)。復元の前に、現在のデータのバックアップ保存をおすすめします。</span><input type="file" id="restoreFile" accept="application/json,.json"></label>' +
      '<h3>CSVで書き出す</h3><div class="actions" style="margin-top:0"><button class="btn" data-act="csv" data-k="work">作業記録</button><button class="btn" data-act="csv" data-k="rev">売上記録</button><button class="btn" data-act="csv" data-k="exp">経費記録</button></div><p class="note">会計ソフトや確定申告ソフトの代わりではありません。集計の参考としてご利用ください。</p>';
    if (d.legacy && d.legacy.v1) {
      var lr = d.legacy.v1.raw || {}, rp = d.legacy.v1.report || {};
      h += '<h3>旧版(v1)の記録</h3><p style="margin:0">旧版から引き継いだ時間と収入は、記録に反映済みです(' + (rp.entries || 0) + "件、時間 " + C.duration(rp.minutes) + "、収入 " + C.yen(rp.income) + '。引き継ぎ前後の合計は一致を確認済みです)。</p><p class="note">旧版の回答は、旧データとして保存しています(閲覧・保存のみ)。</p><details><summary>旧版の回答を見る</summary><pre class="copy">' + esc(legacySummary(lr)) + '</pre></details><div class="actions"><button class="btn small" data-act="legacySave">旧版の記録を保存(JSON)</button></div>';
    }
    h += '<h3>全データの削除</h3><p class="note" style="margin-top:0">このツールに入力した記録・設定をすべて削除します。元に戻せません。</p><div class="actions" style="margin-top:0"><button class="btn danger" data-act="wipe">全データを削除する</button></div></div>';
    h += '<p class="note">副業スタイルナビは購入者特典です。URLを知っている人は誰でも開けますが、入力内容は各自のブラウザの中にだけ保存され、他の人と共有されることはありません。</p>';
    return h;
  }
    function legacySummary(v1) {
    var L = ["【旧版の回答】"];
    if (v1.pick) L.push("選んだ副業:" + (v1.pick));
    if (Array.isArray(v1.shortlist)) L.push("候補:" + v1.shortlist.map(function (c) { return c.name || c.key; }).join("、"));
    if (v1.why) L.push("選んだ理由:" + v1.why);
    if (v1.verify) L.push("確かめたいこと:" + v1.verify);
    if (v1.backup) L.push("控え:" + v1.backup);
    if (v1.todayFree || v1.today) L.push("今日やること:" + (v1.todayFree || v1.today));
    if (v1.start) L.push("始めた日:" + v1.start);
    if (Array.isArray(v1.journal)) L.push("日記:" + v1.journal.length + "件(時間・収入は記録に反映済み)");
    if (v1.reviewNote) L.push("振り返りメモ:" + v1.reviewNote);
    return L.join("\n");
  }

  function chaptersView() {
    var h = "<h1>章から探す</h1><p class=\"lead\">記事「副業スタイル」の各章と、このツールの機能の対応です。今の悩みに合わせて、読み返す章とあわせて使ってください。</p>";
    h += '<div class="card"><h2>悩みから探す</h2><ul class="list">' + N.ISSUES.map(function (i) { return '<li><div class="main">' + esc(i.label) + "</div>" + chRef(i.chapter) + "</li>"; }).join("") + "</ul></div>";
    h += N.CHAPTERS.map(function (c) {
      return '<div class="card"><h2>第' + c.n + "章 " + esc(c.title) + "</h2>" + (c.features.length ? '<div class="actions" style="margin-top:6px">' + c.features.map(function (f) { return '<a class="btn small" href="#' + f[0] + '">' + esc(f[1]) + "</a>"; }).join("") + "</div>" : '<p class="note" style="margin:0">この章に対応するツールの機能は、今後追加していきます。</p>') + "</div>";
    }).join("");
    return h;
  }
  function moreView() {
    return "<h1>その他</h1>" + '<div class="card"><ul class="list"><li><a href="#clients">取引先・収入源</a></li><li><a href="#diagnosis">課題診断</a></li><li><a href="#sim">売上改善シミュレーション</a></li><li><a href="#efficiency">仕事の効率化</a></li><li><a href="#skills">知識・経験の棚卸し</a></li><li><a href="#ideas">新しい仕事の可能性</a></li><li><a href="#style">自分の副業スタイル</a></li><li><a href="#review">振り返り</a></li><li><a href="#chapters">章から探す</a></li><li><a href="#guide">使い方ガイド</a></li><li><a href="#settings">設定・データ管理</a></li></ul></div>';
  }

  /* ---------- モーダル ---------- */
  function modalHTML() {
    var m = state.modal;
    if (!m) return "";
    var inner = "";
    if (m.kind === "work") inner = workForm(m); else if (m.kind === "rev") inner = revForm(m); else if (m.kind === "exp") inner = expForm(m);
    else if (m.kind === "confirm") inner = '<h2>' + esc(m.title) + "</h2><p>" + esc(m.text) + "</p>" + (m.extra || "") + '<div class="actions"><button class="btn danger" data-act="confirmYes">' + esc(m.yes || "削除する") + '</button><button class="btn" data-act="closeModal">やめる</button></div>';
    else if (m.kind === "text") inner = "<h2>" + esc(m.title) + '</h2><pre class="copy" id="copyBody">' + esc(m.text) + '</pre><div class="actions"><button class="btn primary" data-act="copyText">コピーする</button><button class="btn" data-act="closeModal">閉じる</button></div>';
    else if (m.kind === "restore") inner = restoreModal(m);
    else if (m.kind === "client") inner = clientForm(m); else if (m.kind === "action") inner = actionForm(m);
    else if (m.kind === "lockSetup") inner = lockSetupForm(m); else if (m.kind === "lockCode") inner = lockCodeForm(m); else if (m.kind === "lockChange") inner = lockChangeForm(m); else if (m.kind === "lockOff") inner = lockOffForm(m);
    else if (m.kind === "recurring") inner = recurringForm(m); else if (m.kind === "recAmount") inner = recAmountForm(m); else if (m.kind === "recStop") inner = recStopForm(m); else if (m.kind === "recResume") inner = recResumeForm(m);
    else if (m.kind === "entry") inner = "<h2>" + (m.rec ? "記録を編集" : "今日の副業を記録する") + "</h2>" + entryFormHTML(m);
    else if (m.kind === "eff") inner = effForm(m); else if (m.kind === "skill") inner = skillForm(m); else if (m.kind === "idea") inner = ideaForm(m);
    return '<div class="modal-bg" data-act="bg"><div class="modal" role="dialog" aria-modal="true" aria-label="' + esc(m.title || "入力") + '">' + inner + "</div></div>";
  }
  function goalSelect(sel) { return '<select name="goal">' + opt("", "未設定", !sel) + N.GOALS.map(function (g) { return opt(g.key, g.label, g.key === sel); }).join("") + "</select>"; }
  function clientBlock(sel) {
    return '<label class="f">取引先(任意)<span class="hint">ニックネームで構いません。実名は不要です</span><select name="client" data-act-change="client">' + clientOptions(sel) + '</select></label><div id="newClientRow" hidden><label class="f">新しい取引先の名前<input type="text" name="newClient" maxlength="40"></label><div class="row2"><label class="f">区分(任意)<select name="newKind">' + opt("", "あとで決める", true) + opt("単発", "単発", false) + opt("継続", "継続", false) + '</select></label><label class="f">収入源の種類<select name="newSource">' + N.SOURCE_TYPES.map(function (x) { return opt(x, x, x === "受託"); }).join("") + '</select></label></div><p class="note">単価・取引開始時期・月間の件数などは、記録から自動で取引先に反映されます。</p></div>';
  }
  function workForm(m) {
    var r = m.rec || {}, last = state.data.settings.last || {};
    var type = r.type || last.type || workTypes()[0].name;
    var td = typeDef(type), goal = r.goal !== undefined ? r.goal : td ? td.goal : "";
    var sel = r.clientId !== undefined ? r.clientId : (m.rec ? r.clientId : last.clientId) || "";
    return "<h2>" + (m.rec ? "作業記録を編集" : "作業を記録") + '</h2><form data-form="work" novalidate>' +
      '<div class="row2"><label class="f">日付<input type="date" name="date" value="' + esc(r.date || state.selDate) + '"></label><label class="f">作業時間(時間)<input type="text" inputmode="decimal" name="hours" value="' + esc(r.minutes !== undefined ? C.minutesToHours(r.minutes) : "") + '" placeholder="例:1.5"></label></div>' +
      '<div class="chips" role="group" aria-label="時間の目安">' + [0.5, 1, 2, 3, 4].map(function (x) { return '<button type="button" class="chip" data-act="hoursChip" data-h="' + x + '">' + x + "時間</button>"; }).join("") + "</div>" +
      '<label class="f">作業内容(任意)<input type="text" name="title" maxlength="100" value="' + esc(r.title || "") + '"></label>' +
      '<div class="row2"><label class="f">作業の種類<select name="type" data-act-change="type">' + workTypes().map(function (t) { return opt(t.name, t.name, t.name === type); }).join("") + '</select></label><label class="f">作業の目的' + goalSelect(goal) + "</label></div>" +
      clientBlock(sel) +
      '<label class="f">入力の単位<span class="hint">日ごとに記録しづらい場合は、週や月のまとめで1件にできます(日付はその期間の最後の日)</span><select name="granularity">' + opt("entry", "日別の記録", !r.granularity || r.granularity === "entry") + opt("week", "週のまとめ", r.granularity === "week") + opt("month", "月のまとめ", r.granularity === "month") + "</select></label>" +
      '<label class="f">メモ(任意)<textarea name="memo" maxlength="500">' + esc(r.memo || "") + "</textarea></label>" +
      '<div class="err" id="formErr" role="alert"></div><div class="actions"><button class="btn primary" type="submit">保存する</button><button class="btn" type="button" data-act="closeModal">やめる</button>' + (m.rec ? '<button class="btn ghost" type="button" data-act="delRec" data-kind="work" data-id="' + esc(r.id) + '">削除</button>' : "") + "</div></form>";
  }
  function revForm(m) {
    var r = m.rec || m.prefill || {}, last = state.data.settings.last || {};
    var sel = m.rec || m.prefill ? r.clientId || "" : last.clientId || "";
    return "<h2>" + (m.rec ? "売上記録を編集" : "売上を記録") + '</h2><form data-form="rev" novalidate>' +
      '<p class="note" style="margin-top:0">売上は納品ごとに1件で登録します。複数日かけた仕事も売上は1件です。金額は経費や税金を引く前の金額です。</p>' +
      '<div class="row2"><label class="f">売上の計上日(納品した日など)<input type="date" name="date" value="' + esc(r.date || state.selDate) + '"></label><label class="f">金額(円)<input type="text" inputmode="numeric" name="amount" value="' + esc(r.amount !== undefined ? r.amount : "") + '" placeholder="例:12000"></label></div>' +
      clientBlock(sel) +
      '<label class="f">仕事内容(任意)<input type="text" name="title" maxlength="100" value="' + esc(r.title || "") + '"></label>' +
      '<label class="f">メモ(任意)<textarea name="memo" maxlength="500">' + esc(r.memo || "") + "</textarea></label>" +
      '<div class="err" id="formErr" role="alert"></div><div class="actions"><button class="btn primary" type="submit">保存する</button><button class="btn" type="button" data-act="closeModal">やめる</button>' + (m.rec ? '<button class="btn ghost" type="button" data-act="delRec" data-kind="rev" data-id="' + esc(r.id) + '">削除</button>' : "") + "</div></form>";
  }
  function expForm(m) {
    var r = m.rec || {};
    return "<h2>" + (m.rec ? "経費記録を編集" : "経費を記録") + '</h2><form data-form="exp" novalidate>' + (r.recurringId ? '<p class="banner" style="margin-top:0">固定経費として、自動で計上された経費です。設定にもとづく計上で、実際の支払いを確認したものではありません。削除しても、この月は再び自動計上されません。</p>' : "") +
      '<div class="row2"><label class="f">日付<input type="date" name="date" value="' + esc(r.date || state.selDate) + '"></label><label class="f">金額(円)<input type="text" inputmode="numeric" name="amount" value="' + esc(r.amount !== undefined ? r.amount : "") + '"></label></div>' +
      '<label class="f">内容<input type="text" name="title" maxlength="100" value="' + esc(r.title || "") + '"></label>' +
      '<label class="f">分類<select name="category">' + opt("", "未設定", !r.category) + state.data.settings.expenseCategories.map(function (c) { return opt(c, c, c === r.category); }).join("") + "</select></label>" +
      '<label class="f">メモ(任意)<textarea name="memo" maxlength="500">' + esc(r.memo || "") + "</textarea></label>" +
      '<div class="err" id="formErr" role="alert"></div><div class="actions"><button class="btn primary" type="submit">保存する</button><button class="btn" type="button" data-act="closeModal">やめる</button>' + (m.rec ? '<button class="btn ghost" type="button" data-act="delRec" data-kind="exp" data-id="' + esc(r.id) + '">削除</button>' : "") + "</div></form>";
  }
  function restoreModal(m) {
    var res = m.result, d = res.data;
    return "<h2>バックアップから復元</h2><p>ファイルの内容:" + (res.kind === "v1" ? "旧版(v1)のバックアップ。旧版の時間・収入を新しい記録として取り込みます。" : "このツールのバックアップ") + '</p><ul style="font-size:14px"><li>作業記録 ' + d.workLogs.length + " 件 / 売上記録 " + d.revenues.length + " 件 / 経費記録 " + d.expenses.length + " 件 / 取引先 " + d.clients.length + " 件</li></ul>" +
      (m.error ? '<div class="banner warn" role="alert">' + esc(m.error) + '</div>' : '') + (res.kind === "v1" ? '<div class="banner"><b>今のデータは消えません。</b>旧版の作業時間と収入を、新しい記録として追加します(同じ記録を二重に追加することはありません)。</div>' : '<div class="banner warn"><b>現在のデータは、この内容で上書きされます。</b>先に、現在のデータのバックアップを保存することをおすすめします。</div>') +
      '<div class="actions"><button class="btn" data-act="backup">現在のデータを先に保存する</button></div>' +
      '<div class="actions"><button class="btn danger" data-act="restoreYes">' + (res.kind === "v1" ? "追加する" : "上書きして復元する") + '</button><button class="btn" data-act="closeModal">やめる</button></div>';
  }

  /* ---------- 保存処理(フォーム) ---------- */
  function resolveClient(form) {
    var v = form.elements.client ? form.elements.client.value : "";
    if (v === "__new") {
      var name = form.elements.newClient.value.trim();
      if (!name) return { error: "新しい取引先の名前を入力してください" };
      var ex = state.data.clients.filter(function (c) { return c.name === name; })[0];
      if (ex) return { id: ex.id };
      var c = newClient(name); c.kind = form.elements.newKind.value; c.sourceType = form.elements.newSource.value; return { id: c.id, created: c };
    }
    return { id: v || null };
  }
  function saveWork(form) {
    var g = function (n) { return form.elements[n].value; };
    var date = g("date"), hours = numFrom(g("hours")), err = "";
    if (!C.isValidDate(date)) err = "日付を入力してください";
    else if (!isNum(hours) || hours <= 0 || hours * 60 > D.LIMITS.maxMinutes) err = "作業時間は0より大きい数字(時間)で入力してください(最大 " + Math.floor(D.LIMITS.maxMinutes / 60) + " 時間)。例:1.5";
    var cl = resolveClient(form); if (!err && cl.error) err = cl.error;
    if (err) return formErr(err);
    var td0 = typeDef(g("type")), rec = { actual: td0 ? !!td0.actual : false, id: state.modal.rec ? state.modal.rec.id : D.uid("w"), date: date, title: g("title").trim(), minutes: C.hoursToMinutes(hours), type: g("type"), goal: g("goal"), clientId: cl.id, jobId: null, granularity: g("granularity"), memo: g("memo").trim() };
    var rw = D.rules.workLog(rec); if (rw.length) return formErr(rw[0]);
    if (cl.created) state.data.clients.push(cl.created);
    upsert(state.data.workLogs, Object.assign({}, state.modal.rec || {}, rec));
    state.data.settings.last = { type: rec.type, clientId: rec.clientId };
    done(rec.date);
  }
  function saveRev(form) {
    var g = function (n) { return form.elements[n].value; };
    var date = g("date"), amount = numFrom(g("amount")), err = "";
    if (!C.isValidDate(date)) err = "計上日を入力してください";
    else if (!isNum(amount) || amount <= 0 || amount > D.LIMITS.maxAmount || Math.floor(amount) !== amount) err = "金額は1円以上、" + D.LIMITS.maxAmount.toLocaleString("ja-JP") + "円以下の整数で入力してください。例:12000";
    var cl = resolveClient(form); if (!err && cl.error) err = cl.error;
    if (err) return formErr(err);
    var rec = { id: state.modal.rec ? state.modal.rec.id : D.uid("r"), date: date, title: g("title").trim(), amount: amount, clientId: cl.id, jobId: null, memo: g("memo").trim() };
    var rr = D.rules.revenue(rec); if (rr.length) return formErr(rr[0]);
    if (cl.created) state.data.clients.push(cl.created);
    upsert(state.data.revenues, Object.assign({}, state.modal.rec || {}, rec));
    state.data.settings.last = Object.assign({}, state.data.settings.last, { clientId: rec.clientId });
    done(rec.date);
  }
  function saveExp(form) {
    var g = function (n) { return form.elements[n].value; };
    var date = g("date"), amount = numFrom(g("amount")), err = "";
    if (!C.isValidDate(date)) err = "日付を入力してください";
    else if (!isNum(amount) || amount <= 0 || amount > D.LIMITS.maxAmount || Math.floor(amount) !== amount) err = "金額は1円以上、" + D.LIMITS.maxAmount.toLocaleString("ja-JP") + "円以下の整数で入力してください";
    var recE = { id: state.modal.rec ? state.modal.rec.id : D.uid("e"), date: date, title: g("title").trim(), amount: amount, category: g("category"), memo: g("memo").trim() };
    if (!err) { var rx = D.rules.expense(recE); if (rx.length) err = rx[0]; }
    if (err) return formErr(err);
    upsert(state.data.expenses, Object.assign({}, state.modal.rec || {}, recE));
    done(date);
  }
  function upsert(arr, rec) { var i = arr.findIndex(function (x) { return x.id === rec.id; }); if (i >= 0) arr[i] = rec; else arr.push(rec); }
  function formErr(msg) { var e = $("#formErr"); if (e) e.textContent = msg; }
  function done(date) {
    state.modal = null; state.selDate = date; state.ym = C.ymOf(date);
    if (persist()) toast("保存しました"); render();
  }

  /* ====================== フェーズ2 ====================== */
  var G = N.guide;
  function relLinks(rel) { return rel.map(function (x) { return '<a href="#' + x[0] + '">' + esc(x[1]) + "</a>"; }).join(" / "); }
  function issueOf(key) { return N.ISSUES.filter(function (i) { return i.key === key; })[0]; }
  function ymNav() { return '<div class="calhead"><button class="btn small ghost" data-act="ymPrev">‹ 前の月</button><span class="ttl">' + ymLabel(state.ym) + '</span><button class="btn small ghost" data-act="ymNext">次の月 ›</button></div>'; }

  /* ---------- 取引先・収入源 ---------- */
  function clientsView() {
    var d = state.data, ym = state.ym, rows = C.clientBreakdown(d, ym), by = Object.create(null);
    rows.forEach(function (r) { by[r.id] = r; });
    var h = "<h1>取引先・収入源</h1><p class=\"lead\">取引先ごとの売上・作業時間は、記録から自動で集計します。ここでは取引先の情報と、収入源への依存度を確認します。" + chRef(3) + chRef(4) + "</p>";
    h += '<div class="actions" style="margin:0 0 10px"><button class="btn primary" data-act="openClient">+ 取引先・収入源を追加</button></div>' + ymNav();

    var dep = C.dependency(rows, d.profile.minMonthlySales);
    h += '<div class="card hero"><h2>収入源への依存度</h2>';
    if (!dep) h += '<p class="muted" style="margin:0">この月は、取引先が設定された売上の記録がありません。売上の記録で取引先を選ぶと、ここに集計されます。</p>';
    else {
      var total = rows.reduce(function (s, r) { return s + r.sales; }, 0);
      h += '<div class="cards two"><div class="card kpi"><span class="label">最大の取引先への依存度</span><span class="value num">' + dep.share + '%</span><span class="sub">' + esc(dep.topName) + "(" + C.yen(dep.topSales) + " / 全体 " + C.yen(total) + ')</span></div>' +
        '<div class="card kpi"><span class="label">最大の取引先がなくなった場合に残る売上</span><span class="value num">' + C.yen(dep.remaining) + '</span><span class="sub">空く時間の目安:' + C.duration(dep.freedMinutes) + "</span></div></div>";
      if (isNum(dep.diffToMin)) h += '<p style="margin:8px 0 0">最低限確保したい売上(' + C.yen(d.profile.minMonthlySales) + ")との差:<b class=\"num\"> " + (dep.diffToMin >= 0 ? "+" + C.yen(dep.diffToMin) + "(上回っています)" : "−" + C.yen(-dep.diffToMin) + "(下回っています)") + "</b></p>";
      else h += '<p class="note">「最低限確保したい売上」は<a href="#style">自分の副業スタイル</a>で設定できます。設定すると、残る売上と比べられます。</p>';
      h += '<div class="rows">' + rows.filter(function (r) { return r.sales > 0; }).map(function (r) {
        return '<div class="rowbar"><span class="nm">' + esc(r.name) + '</span><div class="bar"><i style="width:' + Math.round((r.sales / total) * 100) + '%"></i></div><span class="v num">' + C.percent(r.share) + " / " + C.yen(r.sales) + "</span></div>";
      }).join("") + "</div>";
      // 収入源の種類別
      var typeSales = Object.create(null);
      rows.forEach(function (r) { var cl = d.clients.filter(function (x) { return x.id === r.id; })[0]; var t = cl ? cl.sourceType || "受託" : "未設定"; typeSales[t] = (typeSales[t] || 0) + r.sales; });
      var tk = Object.keys(typeSales).filter(function (k) { return typeSales[k] > 0; });
      if (tk.length) h += '<p class="note">収入源の種類別:' + tk.map(function (k) { return esc(k) + " " + C.yen(typeSales[k]) + "(" + Math.round((typeSales[k] * 100) / total) + "%)"; }).join(" / ") + "。取引先数:" + dep.clientCount + "件。</p>";
    }
    h += '<p class="note">依存度が高いことだけを理由に、今の取引先をやめる必要はありません。収入源について考えるための判断材料です。取引先を増やすと、連絡や管理の負担も増えます。' + chRef(4) + "</p></div>";

    var active = d.clients.filter(function (c) { return !c.archived; }), arch = d.clients.filter(function (c) { return c.archived; });
    h += '<div class="card"><h2>取引先・収入源の一覧</h2>' + (active.length ? '<ul class="list">' + active.slice().sort(function (a, b) { return ((by[b.id] || {}).sales || 0) - ((by[a.id] || {}).sales || 0); }).map(function (c) { return clientItem(c, by[c.id]); }).join("") + "</ul>" : '<p class="muted" style="margin:0">まだ登録されていません。記録で取引先を選ぶと自動で追加されます。</p>') + "</div>";
    if (arch.length) h += '<details class="card"><summary>アーカイブした取引先(' + arch.length + "件)</summary><ul class=\"list\">" + arch.map(function (c) { return clientItem(c, by[c.id]); }).join("") + "</ul></details>";
    return h;
  }
  function clientItem(c, r) {
    var m = r ? C.yen(r.sales) + " ・ " + C.duration(r.minutes) + " ・ 時間あたり " + C.yen(r.rate) + (r.share !== null ? " ・ " + r.share + "%" : "") : "この月の記録なし";
    return '<li><div class="main"><div class="ttl">' + esc(c.name) + ' <span class="tag">' + esc(c.sourceType || "受託") + "</span>" + (c.kind ? ' <span class="tag">' + esc(c.kind) + "</span>" : "") + '</div><div class="meta">' + m + (isNum(c.unitPrice) ? " ・ 単価 " + C.yen(c.unitPrice) + (c.unitType ? "/" + esc(c.unitType) : "") : "") + (c.auto && Object.keys(c.auto).length ? ' <span class="tag est">記録から自動</span>' : "") + '</div></div><button class="btn small ghost" data-act="openClient" data-id="' + esc(c.id) + '">編集</button></li>';
  }
  function sel(name, list, cur, blank) { return '<select name="' + name + '">' + (blank !== undefined ? opt("", blank, !cur) : "") + list.map(function (x) { return opt(x, x, x === cur); }).join("") + "</select>"; }
  function txt(label, name, v, hint, ph) { return '<label class="f">' + esc(label) + (hint ? '<span class="hint">' + esc(hint) + "</span>" : "") + '<input type="text" name="' + name + '" maxlength="200" value="' + esc(v === null || v === undefined ? "" : v) + '"' + (ph ? ' placeholder="' + esc(ph) + '"' : "") + "></label>"; }
  function area(label, name, v, hint) { return '<label class="f">' + esc(label) + (hint ? '<span class="hint">' + esc(hint) + "</span>" : "") + '<textarea name="' + name + '" maxlength="1000">' + esc(v || "") + "</textarea></label>"; }
  function clientForm(m) {
    var c = m.rec || newClient("");
    var LAB = { startedOn: "取引開始時期", kind: "区分", unitPrice: "報酬単価", unitType: "単価の単位", workDesc: "仕事内容" };
    var autoList = Object.keys(c.auto || {}).filter(function (k) { return LAB[k]; }).map(function (k) { return LAB[k]; });
    return "<h2>" + (m.rec ? "取引先・収入源を編集" : "取引先・収入源を追加") + '</h2><form data-form="client" novalidate>' +
      '<p class="note" style="margin-top:0">必須なのは名前だけです。売上・作業時間・時間あたり売上・依存度は、日々の記録から自動で集計されます。</p>' +
      (autoList.length ? '<p class="banner">記録から自動で入力されている項目:' + esc(autoList.join("、")) + "。書き換えると、その項目は以後自動で上書きされません。空欄にすると自動に戻ります。</p>" : "") +
      txt("名前(ニックネームで構いません)", "name", c.name, "実名は不要です。端末の外には送信されません。") +
      '<div class="row2"><label class="f">収入源の種類(任意)' + sel("sourceType", N.SOURCE_TYPES, c.sourceType || "受託") + '</label><label class="f">単価の単位(任意)' + sel("unitType", N.UNIT_TYPES, c.unitType, "未設定") + "</label></div>" +
      '<label class="f">契約単価(円・任意)<input type="text" inputmode="decimal" name="unitPrice" value="' + esc(c.unitPrice === null || c.unitPrice === undefined ? "" : c.unitPrice) + '"></label>' +
      area("メモ(任意)", "memo", c.memo) +
      '<details class="more"><summary>その他の項目(任意)</summary>' +
      '<div class="row2"><label class="f">区分' + sel("kind", ["単発", "継続"], c.kind, "未設定") + "</label>" + txt("取引開始時期", "startedOn", c.startedOn, "", "例:2026年4月") + "</div>" +
      txt("仕事内容", "workDesc", c.workDesc) + txt("契約形態", "contractType", c.contractType, "", "例:業務委託") +
      '<label class="f">今後の継続見込み' + sel("outlook", ["見込みあり", "どちらとも言えない", "終わる見込み"], c.outlook, "未設定") + "</label>" +
      txt("新しく得られる知識や経験", "learned", c.learned) + txt("獲得経路(どこから来た仕事か)", "channel", c.channel, "", "例:知人の紹介") +
      area("提供している価値のメモ", "valueNote", c.valueNote, "単価を相談するときの材料になります") + area("続ける目的と、見直す条件", "keepReason", c.keepReason) + "</details>" +
      '<label class="check"><input type="checkbox" name="archived"' + (c.archived ? " checked" : "") + '> アーカイブする(一覧から隠します。記録は残ります)</label>' +
      '<div class="err" id="formErr" role="alert"></div><div class="actions"><button class="btn primary" type="submit">保存する</button><button class="btn" type="button" data-act="closeModal">やめる</button>' + (m.rec ? '<button class="btn ghost" type="button" data-act="delClient" data-id="' + esc(c.id) + '">削除</button>' : "") + "</div></form>";
  }
  function saveClient(form) {
    var g = function (n) { return form.elements[n] ? form.elements[n].value.trim() : ""; };
    var name = g("name"), err = "";
    if (!name) err = "名前を入力してください";
    var price = numFrom(g("unitPrice"));
    if (!err && g("unitPrice") !== "" && (!isNum(price) || price < 0)) err = "契約単価は、0以上の数字で入力してください(空欄でも保存できます)";
    if (err) return formErr(err);
    var old = state.modal.rec;
    // 画面から外した項目(月間の依頼量・想定月間売上)は、既存の値をそのまま残す(保存データとの互換性)
    var c = Object.assign({}, old || newClient(name), {
      name: name, sourceType: g("sourceType"), kind: g("kind"), workDesc: g("workDesc"), startedOn: g("startedOn"), contractType: g("contractType"),
      unitPrice: g("unitPrice") === "" ? null : price, unitType: g("unitType"),
      outlook: g("outlook"), learned: g("learned"), channel: g("channel"), valueNote: g("valueNote"), keepReason: g("keepReason"), memo: g("memo"), archived: !!(form.elements.archived && form.elements.archived.checked)
    });
    // 本人が書き換えた項目は、自動入力の対象から外す
    c.auto = Object.assign({}, c.auto);
    ["startedOn", "kind", "unitPrice", "unitType", "workDesc"].forEach(function (k) { if (old && c.auto[k] && c[k] !== old[k]) delete c.auto[k]; });
    var rc = D.rules.client(c); if (rc.length) return formErr(rc[0]);
    upsert(state.data.clients, c);
    state.modal = null; if (persist()) toast("保存しました"); render();
  }

  /* ---------- 課題診断 ---------- */
  function diagState() {
    var dg = state.data.diagnosis || {};
    if (!state.diag) state.diag = { answers: Object.assign({}, dg.answers || {}), picked: dg.picked || null, edits: Object.assign({}, dg.edits || {}) };
    if (dg.worry && state.diag.answers[dg.worry] === undefined) state.diag.answers[dg.worry] = 2;
    return state.diag;
  }
  function saveDiag() {
    var s = state.diag, d = state.data;
    d.diagnosis = Object.assign({}, d.diagnosis || {}, { answers: s.answers, picked: s.picked, edits: s.edits, answeredAt: today() });
    persist();
  }
  function diagnosisView() {
    var s = diagState(), d = state.data, ym = C.ymOf(today());
    var res = G.diagnose(d, s.answers, ym);
    var h = "<h1>課題診断</h1><p class=\"lead\">いくつかの質問への回答と、記録された数字を合わせて、検討したい課題を整理します。数字だけで課題を決めつけることはしません。最後は自分で選び直せます。" + chRef(2) + "</p>";
    h += '<div class="card"><h2>1. 今の状況に近いものを選んでください</h2>' + G.QUESTIONS.map(function (q) {
      var cur = s.answers[q.key] === undefined ? null : Number(s.answers[q.key]);   // null=未回答(「当てはまらない」とは別)
      return '<fieldset style="border:none;padding:0;margin:12px 0 0"><legend style="font-weight:700;font-size:14px">' + esc(q.q) + '</legend><div class="seg" role="radiogroup" style="margin-top:4px">' + G.ANSWERS.map(function (a) {
        return '<label style="display:inline-flex"><input type="radio" class="sr" name="dq_' + q.key + '" value="' + a[0] + '"' + (cur === a[0] ? " checked" : "") + '><span class="segl' + (cur === a[0] ? " on" : "") + '">' + a[1] + "</span></label>";
      }).join("") + "</div></fieldset>";
    }).join("") + '<p class="note">選んでいない項目は「未回答」です。「当てはまらない」と答えた課題は、数字だけで候補に入れません。</p></div>';

    var factsOnly = res.items.filter(function (x) { return x.explicitNo && x.flagged; });
    if (factsOnly.length) h += '<div class="card"><h2>数字から確認できること(あなたの回答とは別)</h2><ul style="margin:0;padding-left:20px;font-size:14px">' + factsOnly.map(function (x) { return "<li><b>" + esc(x.label) + "</b>:" + esc(x.evidence.join(" ")) + "</li>"; }).join("") + '</ul><p class="note">「当てはまらない」と答えた課題です。数字だけでは原因を決めつけず、参考として表示しています。</p></div>';

    var picked = s.picked || res.ranked.filter(function (x) { return x.suggested; }).map(function (x) { return x.key; });
    h += '<div class="card"><h2>2. 検討したい課題</h2>' + (res.hasData ? "" : '<p class="note" style="margin-top:0">まだ今月の記録がないため、回答だけで整理しています。記録が増えると、数字も判断材料に加わります。</p>');
    if (!res.ranked.length) h += '<p class="muted">回答で「少し当てはまる」以上を選ぶと、ここに候補が表示されます。下のボタンから、自分で課題を選ぶこともできます。</p>';
    h += '<p class="note">表示する課題を選び直せます(おすすめは上位3件です)。</p><div class="chips" role="group" aria-label="課題の選択">' + res.items.map(function (x) {
      return '<button type="button" class="chip" data-act="diagPick" data-key="' + x.key + '" aria-pressed="' + (picked.indexOf(x.key) >= 0) + '">' + esc(x.label) + (x.suggested ? "(おすすめ)" : "") + "</button>";
    }).join("") + "</div></div>";

    picked.forEach(function (key) {
      var it = res.items.filter(function (x) { return x.key === key; })[0]; if (!it) return;
      var first = s.edits[key] !== undefined ? s.edits[key] : it.first;
      h += '<div class="card"><h2>' + esc(it.label) + " " + chRef(it.chapter) + "</h2>" +
        '<h3>そう考えた理由</h3><ul style="margin:0;padding-left:20px;font-size:14px">' + (it.reasons.concat(it.evidence).length ? it.reasons.concat(it.evidence).map(function (r) { return "<li>" + esc(r) + "</li>"; }).join("") : "<li>自分で選んだ課題です。</li>") + "</ul>" +
        '<label class="f">最初に取り組めること(自由に書き換えられます)<textarea data-diagedit="' + key + '" maxlength="500">' + esc(first) + "</textarea></label>" +
        '<h3>関連するナビの機能</h3><p style="margin:0;font-size:14px">' + relLinks(it.related) + "</p>" +
        '<div class="actions"><button class="btn primary" data-act="diagAdd" data-key="' + key + '">行動計画に追加する</button></div></div>';
    });
    h += '<p class="note">この診断は目安です。月10万〜20万円の達成を保証するものではありません。</p>';
    return h;
  }

  /* ---------- 売上改善シミュレーション ---------- */
  function simState() { if (!state.sim) state.sim = { tab: "single", before: {}, after: {}, plan: {}, name: "" }; return state.sim; }
  /* シミュレーションの入力。未入力は null(0にしない)。数字として読めない入力は、エラーにする */
  function sNumRaw(v) { var t = String(v === undefined || v === null ? "" : v).trim(); if (t === "") return { v: null }; var n = numFrom(t); return isNum(n) && n >= 0 ? { v: n } : { err: true }; }
  var SIM_LABELS = { unitPrice: "1件あたりの報酬", count: "月間の件数", unitHours: "1件あたりの作業時間", overheadHours: "営業・連絡・事務などの時間", extraSales: "新しい仕事の想定売上", extraHours: "新しい仕事の作業時間" };
  function simSide(raw) {
    var errs = [], o = {};
    Object.keys(SIM_LABELS).forEach(function (k) { var r = sNumRaw(raw[k]); if (r.err) errs.push(SIM_LABELS[k]); o[k] = r.v; });
    var mins = function (h) { return h === null ? null : Math.round(h * 60); };
    return { errs: errs, o: o, side: { unitPrice: o.unitPrice, count: o.count, unitMinutes: mins(o.unitHours), overheadMinutes: mins(o.overheadHours), extraSales: o.extraSales, extraMinutes: mins(o.extraHours) } };
  }
  function simEmpty(s) { return ["before", "after"].every(function (k) { return Object.keys(s[k]).every(function (f) { return String(s[k][f]).trim() === ""; }); }); }
  function simResultHTML() {
    var s = simState(), p = state.data.profile;
    if (s.tab === "plan") return planResultHTML();
    if (simEmpty(s)) return '<p class="muted" style="margin:0">数字を入力すると、ここに結果が表示されます(入力するたびに更新されます)。</p>';
    var B = simSide(s.before), A = simSide(s.after), errs = B.errs.concat(A.errs);
    if (errs.length) return '<p class="err" role="alert">数字(0以上)で入力してください:' + esc(errs.filter(function (x, i, a) { return a.indexOf(x) === i; }).join("、")) + "。入力が正しくなるまで、結果は表示しません。</p>";
    var r = C.simulate(B.side, A.side, p), b = r.before, a = r.after, bs = B.side, as = A.side;
    function row(label, bv, av, f) { var diff = isNum(bv) && isNum(av) ? av - bv : null; return "<tr><th>" + label + '</th><td class="r num">' + f(bv) + '</td><td class="r num">' + f(av) + '</td><td class="r num">' + (diff === null ? "—" : diff > 0 ? "▲ " + f(diff) : diff < 0 ? "▼ " + f(-diff) : "±0") + "</td></tr>"; }
    var prod = function (x) { return isNum(x.count) && isNum(x.unitMinutes) ? x.count * x.unitMinutes : null; };
    var h = '<div class="tw"><table class="t cmp"><tr><th></th><th class="r">現在</th><th class="r">改善後</th><th class="r">差</th></tr>' +
      row("想定月間売上", b.sales, a.sales, C.yen) + row("実作業時間", prod(bs), prod(as), C.duration) +
      row("営業・連絡・事務などの時間", bs.overheadMinutes, as.overheadMinutes, C.duration) + row("関連する新しい仕事の時間", bs.extraMinutes, as.extraMinutes, C.duration) +
      row("合計作業時間", b.totalMinutes, a.totalMinutes, C.duration) + row("時間あたり売上", b.rate, a.rate, C.yen) + "</table></div>";
    h += '<div class="cards two" style="margin-top:12px">';
    h += kpi("目標との差額(改善後)", r.gapToTarget === null ? (p.targetMonthlySales ? "報酬と件数が未入力" : "目標未設定") : r.gapToTarget > 0 ? C.yen(r.gapToTarget) : "目標以上", "目標 " + (p.targetMonthlySales ? C.yen(p.targetMonthlySales) : "未設定"));
    h += kpi("使える時間に収まるか", r.fitsInAvailable === null ? (p.availableMinutesPerMonth ? "作業時間が未入力のため判定できません" : "使える時間未設定") : r.fitsInAvailable ? "収まっています" : "超えています", r.remainingMinutes === null ? "" : r.fitsInAvailable ? "残り " + C.duration(r.remainingMinutes) : "超過 " + C.duration(-r.remainingMinutes));
    h += "</div>";
    var omit = [];
    if (bs.overheadMinutes === null || as.overheadMinutes === null) omit.push("営業・連絡・事務などの時間");
    if (omit.length) h += '<p class="note">未入力の「' + esc(omit.join("」「")) + '」は、0時間と決めつけず、含めずに試算しています。</p>';
    if (r.remainingMinutes !== null && r.remainingMinutes > 0 && bs.unitMinutes > 0) h += '<p class="note">改善後の残り時間で、現在と同じ条件の仕事なら、あと約 ' + C.extraUnitsFitting(r.remainingMinutes, bs.unitMinutes) + " 件分の余裕があります(目安)。</p>";
    return h;
  }
  /* 取引先別の改善計画:今月の全売上のうち、計画の対象と対象外(アーカイブ済み・取引先未設定)を分けて見せる */
  function planRows() {
    var s = simState(), d = state.data, ym = C.ymOf(today()), br = C.clientBreakdown(d, ym), by = Object.create(null);
    br.forEach(function (r) { by[r.id] = r; });
    return d.clients.filter(function (c) { return !c.archived; }).map(function (c) {
      var raw = s.plan[c.id] || {}, actual = by[c.id] ? by[c.id].sales : 0, cu = sNumRaw(raw.current), ad = sNumRaw(raw.add);
      return { id: c.id, name: c.name, actual: actual, cur: cu.v === null || cu.err ? actual : cu.v, lever: raw.lever || "", add: ad.v === null || ad.err ? 0 : ad.v, raw: raw };
    });
  }
  function planResultHTML() {
    var rows = planRows(), p = state.data.profile, ms = C.monthSummary(state.data, C.ymOf(today()));
    var all = ms.sales || 0, targetSales = rows.reduce(function (s, r) { return s + r.actual; }, 0), excluded = Math.max(0, all - targetSales);
    var cur = rows.reduce(function (s, r) { return s + r.cur; }, 0), add = rows.reduce(function (s, r) { return s + r.add; }, 0);
    var h = '<div class="cards three">' + kpi("今月の全売上", C.yen(ms.sales), "") + kpi("計画の対象の売上", C.yen(cur), "対象の取引先の売上") + kpi("計画の対象外の売上", C.yen(excluded), "アーカイブ済み・取引先未設定") + "</div>";
    h += '<div class="cards two"><div class="card kpi"><span class="label">増やしたい売上(合計)</span><span class="value num">' + C.yen(add) + '</span></div><div class="card kpi"><span class="label">改善後の想定売上(対象外を含む全体・試算)</span><span class="value num">' + C.yen(excluded + cur + add) + "</span></div></div>";
    h += '<p style="margin:0">目標との差額:<b class="num"> ' + (p.targetMonthlySales ? (p.targetMonthlySales - excluded - cur - add > 0 ? C.yen(p.targetMonthlySales - excluded - cur - add) : "目標以上") : "目標未設定") + "</b></p>";
    return h;
  }
  function simInput(label, path, hint) {
    var parts = path.split("."), v = simState()[parts[0]][parts[1]];
    return '<label class="f">' + esc(label) + (hint ? '<span class="hint">' + esc(hint) + "</span>" : "") + '<input type="text" inputmode="decimal" data-sim="' + path + '" value="' + esc(v === undefined ? "" : v) + '"></label>';
  }
  function simView() {
    var s = simState(), d = state.data;
    var h = "<h1>売上改善シミュレーション</h1><p class=\"lead\">単価・仕事量・作業時間を変えたとき、売上と時間がどう変わるかを試します。<b>実績には加算されません。</b>改善後の数字が実現するとは限らないため、計画を考えるための試算としてご利用ください。" + chRef(2) + chRef(3) + "</p>";
    h += '<div class="seg" role="group"><button data-act="simTab" data-tab="single" aria-pressed="' + (s.tab === "single") + '">1つの仕事の前後比較</button><button data-act="simTab" data-tab="plan" aria-pressed="' + (s.tab === "plan") + '">取引先別の改善計画</button></div>';
    if (s.tab === "single") {
      h += '<div class="card"><h2>実績から現在の数字を入れる(任意)</h2><div class="row2"><label class="f">対象<select id="simFrom">' + opt("", "全体(今月)", true) + d.clients.filter(function (c) { return !c.archived; }).map(function (c) { return opt(c.id, c.name + "(今月)", false); }).join("") + '</select></label><div style="align-self:end"><button class="btn" data-act="simFromActual">実績から入力</button></div></div><p class="note">今月の売上記録の平均単価・件数と、作業記録の時間から、「現在」の欄を埋めます。</p></div>';
      h += '<div class="cards two"><div class="card"><h2>現在</h2>' + simInput("1件あたりの報酬(円)", "before.unitPrice") + simInput("月間の件数", "before.count") + simInput("1件あたりの作業時間(時間)", "before.unitHours") + simInput("営業・連絡・事務などの時間(月・時間)", "before.overheadHours") + "</div>" +
        '<div class="card"><h2>改善後(想定)</h2>' + simInput("1件あたりの報酬(円)", "after.unitPrice") + simInput("月間の件数", "after.count") + simInput("1件あたりの作業時間(時間)", "after.unitHours") + simInput("営業・連絡・事務などの時間(月・時間)", "after.overheadHours") +
        simInput("関連する新しい仕事の想定売上(月・円)", "after.extraSales", "見込みの売上です。実績にはなりません") + simInput("関連する新しい仕事の作業時間(月・時間)", "after.extraHours") + "</div></div>";
    } else {
      var rows = planRows();
      h += '<div class="card"><h2>取引先ごとに、どこを伸ばすか</h2><p class="note" style="margin-top:0">取引先ごとに、伸ばす方法と増やしたい売上を入力します。現在の売上は、今月の記録から自動で入ります(書き換えも可能です)。</p>' + (rows.length ? rows.map(function (r) {
        var raw = r.raw;
        return '<div style="border-top:1px solid var(--line);padding:10px 0"><b>' + esc(r.name) + '</b> <span class="muted small">今月の実績 ' + C.yen(r.actual) + '</span><div class="row2"><label class="f">現在の月間売上(円)<input type="text" inputmode="decimal" data-simplan="' + esc(r.id) + '.current" value="' + esc(raw.current === undefined ? "" : raw.current) + '" placeholder="' + r.actual + '"></label><label class="f">増やしたい売上(円)<input type="text" inputmode="decimal" data-simplan="' + esc(r.id) + '.add" value="' + esc(raw.add === undefined ? "" : raw.add) + '"></label></div><label class="f">伸ばす方法<select data-simplan="' + esc(r.id) + '.lever">' + opt("", "未選択", !raw.lever) + ["単価の見直し", "仕事量を増やす", "関連する仕事を増やす", "その他"].map(function (x) { return opt(x, x, raw.lever === x); }).join("") + "</select></label></div>";
      }).join("") : '<p class="muted">取引先が登録されていません。<a href="#clients">取引先・収入源</a>で追加してください。</p>') + "</div>";
    }
    h += '<div class="card"><h2>結果</h2><div id="simResult">' + simResultHTML() + "</div>" +
      '<p class="note">想定は、仕事の依頼や単価が実現した場合の試算です。実績の売上・時間には加算されません。</p><div class="actions"><button class="btn" data-act="simToAction">この計画を行動計画に追加</button></div></div>';
    h += '<div class="card"><h2>この試算を保存する</h2><label class="f">名前<input type="text" id="simName" maxlength="60" value="' + esc(s.name) + '" placeholder="例:単価見直しの案"></label><div class="actions"><button class="btn" data-act="simSave">保存する</button></div>' +
      (d.simulations.length ? '<h3>保存した試算</h3><ul class="list">' + d.simulations.slice().reverse().map(function (x) { return '<li><div class="main"><div class="ttl">' + esc(x.name) + '</div><div class="meta">' + esc(x.mode === "plan" ? "取引先別" : "前後比較") + " ・ " + esc(x.savedAt || "") + '</div></div><button class="btn small ghost" data-act="simLoad" data-id="' + esc(x.id) + '">開く</button><button class="btn small ghost" data-act="simDel" data-id="' + esc(x.id) + '">削除</button></li>'; }).join("") + "</ul>" : "") + "</div>";
    return h;
  }
  function simFromActual() {
    var id = $("#simFrom").value || null, f = C.clientFacts(state.data, C.ymOf(today()), id), s = simState();
    if (!f.count) { toast("今月の売上記録がないため、入力できません"); return; }
    s.before = { unitPrice: String(f.avgPrice), count: String(f.count), unitHours: f.unitMinutes ? String(C.minutesToHours(f.unitMinutes)) : "", overheadHours: String(C.minutesToHours(f.overheadMinutes)) };
    render(); toast("実績から入力しました。改善後の欄を入れてみてください");
  }
  function simSave() {
    var s = simState(), name = ($("#simName").value || "").trim();
    if (!name) { toast("名前を入力してください"); return; }
    state.data.simulations.push({ id: D.uid("s"), name: name, mode: s.tab, before: D.clone(s.before), after: D.clone(s.after), plan: D.clone(s.plan), savedAt: today() });
    s.name = ""; if (persist()) toast("保存しました(実績には加算されません)"); render();
  }
  function simSummaryText() {
    var s = simState();
    if (s.tab === "plan") { var rows = planRows(); return "取引先別の改善計画(試算):" + rows.filter(function (r) { return r.add > 0; }).map(function (r) { return r.name + " +" + C.yen(r.add) + (r.lever ? "(" + r.lever + ")" : ""); }).join("、"); }
    var r = C.simulate(simSide(s.before).side, simSide(s.after).side, state.data.profile);
    return "売上改善の試算:月間売上 " + C.yen(r.before.sales) + " → " + C.yen(r.after.sales) + "、時間あたり売上 " + C.yen(r.before.rate) + " → " + C.yen(r.after.rate) + "(試算)";
  }

  /* ---------- 行動計画 ---------- */
  function actionsView() {
    var d = state.data, acts = d.actions;
    var focus = acts.filter(function (a) { return a.isFocus && a.status !== "完了"; })[0];
    var h = "<h1>行動計画</h1><p class=\"lead\">分析して終わりにせず、次の行動を決めます。一度に多くを進めず、いま最も優先する改善を1つ決めておきましょう。期限は任意で、決まった実践期間はありません。" + chRef(9) + "</p>";
    h += '<div class="actions" style="margin:0 0 12px"><button class="btn primary" data-act="openAction">+ 行動を追加</button><a class="btn" href="#diagnosis">課題診断から決める</a></div>';
    h += '<div class="card hero"><h2>いま優先している改善</h2>' + (focus ? actionCard(focus, true) : '<p class="muted" style="margin:0">まだ決めていません。下の一覧から「優先中にする」を選べます。</p>') + "</div>";
    [["進行中", "進行中"], ["未着手", "未着手"], ["保留", "保留"]].forEach(function (g) {
      var list = acts.filter(function (a) { return a.status === g[0] && !(focus && a.id === focus.id); });
      if (list.length) h += '<div class="card"><h2>' + g[1] + " (" + list.length + ')</h2><ul class="list">' + list.map(function (a) { return "<li>" + actionCard(a, false) + "</li>"; }).join("") + "</ul></div>";
    });
    var done = acts.filter(function (a) { return a.status === "完了"; });
    if (done.length) h += '<details class="card"><summary>完了した行動(' + done.length + '件)</summary><ul class="list">' + done.map(function (a) { return "<li>" + actionCard(a, false) + "</li>"; }).join("") + "</ul></details>";
    if (!acts.length) h += '<p class="note">行動はまだありません。課題診断の結果や、シミュレーションから登録できます。</p>';
    return h;
  }
  function actionCard(a, big) {
    var iss = a.issue ? issueOf(a.issue) : null, cl = a.clientId ? clientNameOf(a.clientId) : "";
    return '<div class="main"><div class="ttl">' + (a.isFocus && a.status !== "完了" ? '<span class="tag ok">優先中</span> ' : "") + '<span class="tag">' + esc(a.status) + "</span> " + (a.priority ? '<span class="tag">優先度 ' + esc(a.priority) + "</span> " : "") + esc(a.action) + '</div><div class="meta">' + [iss ? esc(iss.label) : "", a.chapter ? "第" + a.chapter + "章" : "", a.purposeGoal ? esc(goalLabel(a.purposeGoal)) : "", cl ? "取引先:" + esc(cl) : "", a.startOn ? "開始 " + dateLabel(a.startOn) : "", a.dueOn ? "期限 " + dateLabel(a.dueOn) : ""].filter(Boolean).join(" ・ ") + "</div>" +
      (a.goalState ? '<div class="meta">達成したい状態:' + esc(a.goalState) + "</div>" : "") + (a.next ? '<div class="meta"><b>次の行動:' + esc(a.next) + "</b></div>" : "") + (a.result ? '<div class="meta">実践結果:' + esc(a.result) + "</div>" : "") +
      '<div class="actions" style="margin-top:6px"><button class="btn small ghost" data-act="openAction" data-id="' + esc(a.id) + '">編集</button>' + (a.status !== "完了" && !a.isFocus ? '<button class="btn small" data-act="actFocus" data-id="' + esc(a.id) + '">優先中にする</button>' : "") + (a.status !== "完了" ? '<button class="btn small" data-act="actDone" data-id="' + esc(a.id) + '">完了にする</button>' : '<button class="btn small ghost" data-act="actReopen" data-id="' + esc(a.id) + '">進行中に戻す</button>') + "</div></div>";
  }
  function actionForm(m) {
    var r = m.rec || m.prefill || {};
    return "<h2>" + (m.rec ? "行動を編集" : "行動を追加") + '</h2><form data-form="action" novalidate>' +
      '<label class="f">改善したい課題<select name="issue">' + opt("", "(指定しない)", !r.issue) + N.ISSUES.map(function (i) { return opt(i.key, i.label, r.issue === i.key); }).join("") + "</select></label>" +
      '<label class="f">行動内容<textarea name="action" maxlength="500" placeholder="例:直近の仕事の時間あたり売上を取引先別に確認する">' + esc(r.action || "") + "</textarea></label>" +
      '<div class="row2"><label class="f">行動の目的<select name="purposeGoal">' + opt("", "未設定", !r.purposeGoal) + N.GOALS.map(function (g) { return opt(g.key, g.label, r.purposeGoal === g.key); }).join("") + '</select></label><label class="f">状態' + sel("status", N.ACTION_STATUSES, r.status || "未着手") + "</label></div>" +
      '<div class="row2"><label class="f">開始日<input type="date" name="startOn" value="' + esc(r.startOn || today()) + '"></label><label class="f">期限(任意)<input type="date" name="dueOn" value="' + esc(r.dueOn || "") + '"></label></div>' +
      '<div class="row2"><label class="f">優先度' + sel("priority", N.PRIORITIES, r.priority || "中") + '</label><label class="f">参考にする章<select name="chapter">' + opt("", "(なし)", !r.chapter) + N.CHAPTERS.map(function (c) { return opt(String(c.n), "第" + c.n + "章", String(r.chapter) === String(c.n)); }).join("") + "</select></label></div>" +
      '<div class="row2"><label class="f">関連する取引先<select name="client">' + clientOptions(r.clientId || "").replace(opt("__new", "+ 新しい取引先を追加", false), "") + '</select></label>' + txt("関連する仕事", "jobTitle", r.jobTitle) + "</div>" +
      area("達成したい状態", "goalState", r.goalState) + area("実践結果", "result", r.result, "取り組んだあとに書きます") + txt("次の行動", "next", r.next) +
      '<label class="check"><input type="checkbox" name="isFocus"' + (r.isFocus ? " checked" : "") + '> いま優先して取り組む改善にする(同時に1つだけ)</label>' +
      '<div class="err" id="formErr" role="alert"></div><div class="actions"><button class="btn primary" type="submit">保存する</button><button class="btn" type="button" data-act="closeModal">やめる</button>' + (m.rec ? '<button class="btn ghost" type="button" data-act="delAction" data-id="' + esc(r.id) + '">削除</button>' : "") + "</div></form>";
  }
  function saveAction(form) {
    var g = function (n) { return form.elements[n].value.trim(); };
    if (!g("action")) return formErr("行動内容を入力してください");
    var old = state.modal.rec, pre = state.modal.prefill || {};
    var rec = Object.assign({}, pre, old || {}, { id: old ? old.id : D.uid("a"), issue: g("issue"), action: g("action"), purposeGoal: g("purposeGoal"), status: g("status"), startOn: g("startOn") || null, dueOn: g("dueOn") || null, priority: g("priority"), chapter: g("chapter") ? Number(g("chapter")) : null, clientId: g("client") || null, jobTitle: g("jobTitle"), goalState: g("goalState"), result: g("result"), next: g("next"), isFocus: form.elements.isFocus.checked });
    if (rec.status === "完了") { rec.isFocus = false; rec.doneOn = rec.doneOn || today(); } else rec.doneOn = null;
    if (rec.isFocus) state.data.actions.forEach(function (a) { if (a.id !== rec.id) a.isFocus = false; });
    upsert(state.data.actions, rec);
    state.modal = null; if (persist()) toast("保存しました"); render();
  }
  function actionFromIssue(key, text) {
    var it = issueOf(key);
    openModal({ kind: "action", rec: null, title: "行動", prefill: { issue: key, action: text, chapter: it ? it.chapter : null, status: "未着手", source: { type: "diagnosis", id: key } } });
  }

  /* ====================== フェーズ3 ====================== */
  function hrs(min) { return isNum(min) ? C.duration(min) : "—"; }
  function optNum(v) { var n = numFrom(v); return v === "" || v == null ? null : n; }
  function ynum(v) { return v === null || v === undefined ? "" : v; }

  /* ---------- 仕事の効率化 ---------- */
  function efficiencyView() {
    var d = state.data, list = d.efficiency;
    var h = "<h1>仕事の効率化</h1><p class=\"lead\">今の仕事のどこに時間がかかっているかを工程ごとに書き出し、効率化できる部分を見つけます。時間が短くなっただけでなく、品質や修正の増減も確認します。" + chRef(5) + "</p>";
    h += '<div class="actions" style="margin:0 0 12px"><button class="btn primary" data-act="openEff">+ 仕事の工程を整理する</button></div>';
    if (!list.length) h += '<div class="card"><p class="muted" style="margin:0">まだありません。1つの仕事を選び、「作業の工程」と「かかる時間」を書き出すところから始めます。</p></div>';
    var change = function (v) { return v === null ? "未入力" : v > 0 ? hrs(v) + "短縮" : v < 0 ? hrs(-v) + "増加" : "変化なし"; };
    list.forEach(function (e) {
      var t = C.efficiencySummary(e.steps, e.monthlyCount);
      var afterMin = isNum(t.actualTotal) ? t.actualTotal : t.targetTotal;
      var rc = isNum(e.fee) && e.fee > 0 && t.beforeTotal > 0 && afterMin > 0 ? C.rateChange(e.fee, t.beforeTotal, afterMin, e.monthlyCount) : null;
      var kind = t.actualKind === "partial" ? '<p class="note">実測は ' + t.measuredSteps + "/" + t.totalSteps + " 工程のみです。未計測の工程は、改善前の時間で計算しています(一部実測・一部は推定)。</p>" : "";
      h += '<div class="card"><h2>' + esc(e.jobTitle || "(名前なし)") + (e.clientId ? ' <span class="tag">' + esc(clientNameOf(e.clientId)) + "</span>" : "") + "</h2>" +
        (e.problem ? '<p class="note" style="margin-top:0">現在の問題:' + esc(e.problem) + "</p>" : "") +
        '<ul class="stepcards">' + e.steps.map(function (st) {
          var res = isNum(st.actualMin) && isNum(st.beforeMin) ? change(st.beforeMin - st.actualMin) + "(実測)" : isNum(st.targetMin) && isNum(st.beforeMin) ? change(st.beforeMin - st.targetMin) + "(目標)" : "未入力";
          return '<li><div class="ttl">' + esc(st.name || "(名前なし)") + (st.aiUsable ? ' <span class="tag">AI・ツール活用可</span>' : "") + '</div><dl><div><dt>改善前</dt><dd class="num">' + hrs(st.beforeMin) + '</dd></div><div><dt>目標</dt><dd class="num">' + hrs(st.targetMin) + '</dd></div><div><dt>実測</dt><dd class="num">' + (isNum(st.actualMin) ? hrs(st.actualMin) : "未計測") + '</dd></div><div><dt>結果</dt><dd>' + res + "</dd></div></dl>" + (st.how ? '<div class="meta small muted">改善方法:' + esc(st.how) + "</div>" : "") + "</li>";
        }).join("") + "</ul>" +
        '<p class="small" style="margin:6px 0">合計:改善前 <b class="num">' + hrs(t.beforeTotal) + "</b> / 目標 <b class=\"num\">" + hrs(t.targetTotal) + "</b> / 実測 <b class=\"num\">" + (t.actualTotal === null ? "未計測" : hrs(t.actualTotal)) + "</b></p>" + kind +
        '<div class="cards three" style="margin-top:12px">' + kpi("1件あたりの短縮(目標)", change(t.savedByTarget), "") + kpi("1件あたりの短縮(実測)", t.savedActual === null ? "未計測" : change(t.savedActual), t.actualKind === "partial" ? "一部の工程のみの実測です" : "") + kpi("月間で短縮できる時間(試算)", t.monthlySavedMinutes === null ? "月の回数が未入力" : change(t.monthlySavedMinutes), "1件あたりの短縮 × 月の実施回数") + "</div>" +
        (rc ? '<p style="margin:8px 0 0">1件あたりの報酬 ' + C.yen(e.fee) + " の場合、時間あたり売上は <b class=\"num\">" + C.yen(rc.before) + " → " + C.yen(rc.after) + '</b>(試算' + (t.actualKind === "partial" ? "・一部実測" : "") + ")。月に約 <b class=\"num\">" + hrs(rc.freedMinutes) + "</b> の時間が浮きます。</p>" : "") +
        '<p style="margin:8px 0 0">品質・修正の変化:<b> ' + esc(e.quality || "未確認") + "</b>" + (e.qualityNote ? "(" + esc(e.qualityNote) + ")" : "") + "</p>" +
        (e.insight ? '<p class="note">気づき:' + esc(e.insight) + "</p>" : "") +
        (e.freedUse && e.freedUse.length ? '<p class="note">浮いた時間の使い道:' + e.freedUse.map(esc).join("、") + "</p>" : "") +
        '<div class="actions"><button class="btn small ghost" data-act="openEff" data-id="' + esc(e.id) + '">編集</button><button class="btn small" data-act="effToAction" data-id="' + esc(e.id) + '">行動計画に追加</button></div></div>';
    });
    h += '<p class="note">AIやツールを使う場合は、取引先がAIの利用を認めているか、機密情報や個人情報の取り扱いに問題がないかを確認してください。</p>';
    return h;
  }
  function effDraftFrom(e) { return e ? D.clone(e) : { id: null, jobTitle: "", clientId: null, monthlyCount: null, fee: null, problem: "", steps: [{}, {}, {}], quality: "", qualityNote: "", insight: "", freedUse: [] }; }
  function effForm(m) {
    var e = m.draft;
    return "<h2>" + (e.id ? "仕事の工程を編集" : "仕事の工程を整理する") + '</h2><form data-form="eff" novalidate>' +
      txt("対象となる仕事", "jobTitle", e.jobTitle) +
      '<div class="row2"><label class="f">取引先(任意)<select name="client">' + clientOptions(e.clientId || "").replace(opt("__new", "+ 新しい取引先を追加", false), "") + '</select></label><label class="f">月の実施回数(件数)<input type="text" inputmode="decimal" name="monthlyCount" value="' + esc(ynum(e.monthlyCount)) + '"></label></div>' +
      '<label class="f">1件あたりの報酬(円・任意)<span class="hint">入力すると、時間あたり売上の変化も計算します</span><input type="text" inputmode="decimal" name="fee" value="' + esc(ynum(e.fee)) + '"></label>' +
      area("現在の問題", "problem", e.problem) +
      '<h3>作業の工程(時間は分で入力)</h3>' + e.steps.map(function (s, i) {
        return '<div style="border-top:1px solid var(--line);padding:8px 0"><label class="f" style="margin-top:0">工程' + (i + 1) + '<input type="text" name="s' + i + '_name" maxlength="60" value="' + esc(s.name || "") + '" placeholder="例:下調べ"></label>' +
          '<div class="row2" style="grid-template-columns:repeat(3,1fr)"><label class="f">現在(分)<input type="text" inputmode="decimal" name="s' + i + '_before" value="' + esc(ynum(s.beforeMin)) + '"></label><label class="f">目標(分)<input type="text" inputmode="decimal" name="s' + i + '_target" value="' + esc(ynum(s.targetMin)) + '"></label><label class="f">実際(分)<input type="text" inputmode="decimal" name="s' + i + '_actual" value="' + esc(ynum(s.actualMin)) + '"></label></div>' +
          '<label class="f">改善方法<input type="text" name="s' + i + '_how" maxlength="100" value="' + esc(s.how || "") + '"></label><div style="display:flex;justify-content:space-between;align-items:center"><label class="check"><input type="checkbox" name="s' + i + '_ai"' + (s.aiUsable ? " checked" : "") + '> AIやツールを活用できる</label><button type="button" class="btn small ghost" data-act="effDelStep" data-i="' + i + '">この工程を削除</button></div></div>';
      }).join("") + '<div class="actions" style="margin-top:4px"><button type="button" class="btn small" data-act="effAddStep">+ 工程を追加</button></div>' +
      '<div class="row2"><label class="f">品質・修正回数の変化' + sel("quality", ["変わらない", "良くなった", "修正が増えた", "まだわからない"], e.quality, "未確認") + "</label>" + txt("品質の補足", "qualityNote", e.qualityNote) + "</div>" +
      area("改善結果・気づき", "insight", e.insight) +
      '<h3>浮いた時間の使い道(任意)</h3>' + N.FREED_USES.map(function (u, i) { return '<label class="check"><input type="checkbox" name="freed_' + i + '"' + ((e.freedUse || []).indexOf(u) >= 0 ? " checked" : "") + "> " + esc(u) + "</label>"; }).join("") +
      '<p class="note">AIやツールを使う場合は、取引先がAIの利用を認めているか、機密情報や個人情報の取り扱いに問題がないかを確認してください。</p>' +
      '<div class="err" id="formErr" role="alert"></div><div class="actions"><button class="btn primary" type="submit">保存する</button><button class="btn" type="button" data-act="closeModal">やめる</button>' + (e.id ? '<button class="btn ghost" type="button" data-act="delEff" data-id="' + esc(e.id) + '">削除</button>' : "") + "</div></form>";
  }
  function collectEff(form, strict) {
    var g = function (n) { return form.elements[n] ? form.elements[n].value.trim() : ""; };
    var base = state.modal.draft, err = "";
    var e = { id: base.id, jobTitle: g("jobTitle"), clientId: g("client") || null, problem: g("problem"), quality: g("quality"), qualityNote: g("qualityNote"), insight: g("insight"), steps: [], freedUse: [] };
    var mc = optNum(g("monthlyCount")), fee = optNum(g("fee"));
    if ((mc !== null && (!isNum(mc) || mc < 0)) || (fee !== null && (!isNum(fee) || fee < 0))) err = "回数と報酬は数字で入力してください";
    e.monthlyCount = isNum(mc) ? mc : null; e.fee = isNum(fee) ? Math.round(fee) : null;
    for (var i = 0; i < base.steps.length; i++) {
      var st = { name: g("s" + i + "_name"), how: g("s" + i + "_how"), aiUsable: form.elements["s" + i + "_ai"].checked };
      [["beforeMin", "_before"], ["targetMin", "_target"], ["actualMin", "_actual"]].forEach(function (k) {
        var v = optNum(g("s" + i + k[1])); if (v !== null && (!isNum(v) || v < 0)) err = "工程の時間は0以上の数字(分)で入力してください"; st[k[0]] = isNum(v) ? Math.round(v) : null;
      });
      e.steps.push(st);
    }
    N.FREED_USES.forEach(function (u, i) { if (form.elements["freed_" + i].checked) e.freedUse.push(u); });
    e._err = err; return e;
  }
  function saveEff(form) {
    var e = collectEff(form), err = e._err; delete e._err;
    if (!e.jobTitle) err = err || "対象となる仕事を入力してください";
    var filled = e.steps.filter(function (s) { return s.name || isNum(s.beforeMin) || isNum(s.targetMin) || isNum(s.actualMin); });
    if (!filled.length) err = err || "工程を1つ以上入力してください";
    if (err) return formErr(err);
    e.steps = filled; e.id = e.id || D.uid("f"); e.createdAt = state.modal.draft.createdAt || today();
    upsert(state.data.efficiency, e); state.modal = null; if (persist()) toast("保存しました"); render();
  }

  /* ---------- 知識・経験の棚卸し ---------- */
  function skillsView() {
    var d = state.data, p = d.profile;
    var h = "<h1>知識・経験の棚卸し</h1><p class=\"lead\">今の副業で身についた知識や経験を整理します。自分では当たり前だと思っていることにも、活かせる場面があるかもしれません。" + chRef(1) + chRef(7) + "</p>";
    h += '<div class="card"><h2>自己紹介と、見せられる実績</h2><p class="note" style="margin-top:0">仕事の相談を受けたときに、すぐ説明・提示できる状態にしておくためのメモです。' + chRef(6) + "</p>" +
      bindArea("どんな仕事をしているか", "profile.intro.what", "") + bindArea("具体的に何ができるか", "profile.intro.can", "") + bindArea("どんなことで人の役に立てるか", "profile.intro.helps", "") +
      p.showcase.map(function (s, i) { return bindField("見せられる実績 " + (i + 1) + "(記事・作品・制作物など)", "profile.showcase." + i, "text", i === 0 ? "公開してよいものを選んでください" : ""); }).join("") + "</div>";
    h += '<div class="actions" style="margin:0 0 12px"><button class="btn primary" data-act="openSkill">+ 知識・経験を追加</button></div>';
    var sug = D.learnedSuggestions(d);
    if (sug.length) h += '<div class="card"><h2>取引先のメモから追加できます</h2><p class="note" style="margin-top:0">取引先の「新しく得られる知識や経験」に書いた内容です。</p><div class="chips">' + sug.map(function (t, i) { return '<button type="button" class="chip" data-act="skillFromLearned" data-t="' + esc(t) + '">+ ' + esc(t) + "</button>"; }).join("") + "</div></div>";
    if (!d.skills.length) h += '<div class="card"><p class="muted" style="margin:0">まだ登録されていません。「できること」を1つ書き出すところから始めましょう。</p></div>';
    N.SKILL_CATEGORIES.forEach(function (cat) {
      var list = d.skills.filter(function (s) { return (s.category || "知識") === cat; });
      if (!list.length) return;
      h += '<div class="card"><h2>' + esc(cat) + '</h2><ul class="list">' + list.map(function (s) {
        return '<li><div class="main"><div class="ttl">' + esc(s.name) + '</div><div class="meta">' + [s.canDo ? "できること:" + esc(s.canDo) : "", s.works ? "取り組んだ仕事:" + esc(s.works) : "", s.otherUse ? "活かせそうな仕事:" + esc(s.otherUse) : ""].filter(Boolean).join(" ・ ") + '</div></div><button class="btn small ghost" data-act="openSkill" data-id="' + esc(s.id) + '">編集</button><button class="btn small" data-act="skillToIdea" data-id="' + esc(s.id) + '">新しい仕事にする</button></li>';
      }).join("") + "</ul></div>";
    });
    return h;
  }
  function skillForm(m) {
    var s = m.rec || m.prefill || {};
    return "<h2>" + (m.rec ? "知識・経験を編集" : "知識・経験を追加") + '</h2><form data-form="skill" novalidate>' +
      txt("知識・スキルの名前", "name", s.name, "", "例:データ整理") +
      '<label class="f">種類' + sel("category", N.SKILL_CATEGORIES, s.category || "知識") + "</label>" +
      txt("身につけたきっかけ", "trigger", s.trigger) + txt("具体的にできること", "canDo", s.canDo) + txt("実際に取り組んだ仕事", "works", s.works) + txt("見せられる実績", "showable", s.showable) + txt("活かせそうな別の仕事", "otherUse", s.otherUse) + area("メモ", "memo", s.memo) +
      '<div class="err" id="formErr" role="alert"></div><div class="actions"><button class="btn primary" type="submit">保存する</button><button class="btn" type="button" data-act="closeModal">やめる</button>' + (m.rec ? '<button class="btn ghost" type="button" data-act="delSkill" data-id="' + esc(s.id) + '">削除</button>' : "") + "</div></form>";
  }
  function saveSkill(form) {
    var g = function (n) { return form.elements[n].value.trim(); };
    if (!g("name")) return formErr("名前を入力してください");
    var old = state.modal.rec;
    upsert(state.data.skills, Object.assign({}, old || {}, { createdAt: old && old.createdAt ? old.createdAt : today(), id: old ? old.id : D.uid("k"), name: g("name"), category: g("category"), trigger: g("trigger"), canDo: g("canDo"), works: g("works"), showable: g("showable"), otherUse: g("otherUse"), memo: g("memo") }));
    state.modal = null; if (persist()) toast("保存しました"); render();
  }

  /* ---------- 新しい仕事の可能性(相談の記録を含む) ---------- */
  var CONDS = [["scope", "仕事の範囲(どこまで引き受けるか)"], ["deadline", "納期"], ["fee", "報酬"], ["extra", "追加の作業が出たときの扱い"], ["support", "納品後のサポート"]];
  function ideasView() {
    var d = state.data, ym = C.ymOf(today());
    var h = "<h1>新しい仕事の可能性</h1><p class=\"lead\">今ある知識や経験から生み出せる仕事や、相談された内容を記録します。<b>見込みの売上は、実績には集計されません。</b>受注につながったときだけ、取引先に引き継げます。" + chRef(6) + chRef(7) + "</p>";
    h += '<div class="actions" style="margin:0 0 12px"><button class="btn primary" data-act="openIdea">+ 新しい仕事を追加</button></div>';
    if (!d.ideas.length) h += '<div class="card"><p class="muted" style="margin:0">まだありません。「知識・経験の棚卸し」から1クリックで下書きを作ることもできます。</p></div>';
    N.IDEA_GROUPS.forEach(function (g) {
      var list = d.ideas.filter(function (i) { return g[1].indexOf(i.status) >= 0; });
      if (!list.length) return;
      h += '<div class="card"><h2>' + g[0] + " (" + list.length + ')</h2><ul class="list">' + list.map(function (i) {
        var conv = i.convertedClientId && d.clients.some(function (c) { return c.id === i.convertedClientId; });
        return '<li><div class="main"><div class="ttl"><span class="tag">' + esc(i.status) + "</span> " + esc(i.title || "(名前なし)") + '</div><div class="meta">' + [i.origin ? esc(i.origin) : "", i.channel ? "接点:" + esc(i.channel) : "", i.customer ? "相手:" + esc(i.customer) : ""].filter(Boolean).join(" ・ ") + "</div>" +
          (i.painPoint ? '<div class="meta">困り事:' + esc(i.painPoint) + "</div>" : "") + '<div class="meta">' + [isNum(i.expectedFee) ? "想定報酬(見込み) " + C.yen(i.expectedFee) : "", isNum(i.hours) ? "必要時間 " + hrs(i.hours) + "/月" : "", isNum(i.cost) ? "費用 " + C.yen(i.cost) : ""].filter(Boolean).join(" ・ ") + "</div>" + (i.nextStep ? '<div class="meta"><b>次に取り組むこと:' + esc(i.nextStep) + "</b></div>" : "") +
          '<div class="actions" style="margin-top:6px"><button class="btn small ghost" data-act="openIdea" data-id="' + esc(i.id) + '">編集</button>' + (["受注", "実践中", "完了"].indexOf(i.status) >= 0 && !conv ? '<button class="btn small" data-act="ideaToClient" data-id="' + esc(i.id) + '">取引先に引き継ぐ</button>' : "") + (conv ? '<button class="btn small" data-act="ideaRevenue" data-id="' + esc(i.id) + '">売上を記録する</button><a class="btn small ghost" href="#clients">取引先を見る</a>' : "") + "</div></div></li>";
      }).join("") + "</ul></div>";
    });
    return h;
  }
  function ideaForm(m) {
    var i = m.rec || m.prefill || {}, d = state.data, cc = i.conditionCheck || {}, cs = i.consult || {};
    var avail = d.profile.availableMinutesPerMonth, used = C.monthSummary(d, C.ymOf(today())).minutes || 0;
    var must = d.profile.mustConditions.filter(function (c) { return c.active; });
    var ref = '<div class="banner" style="margin-top:0"><b>検討するときの参考</b><ul style="margin:6px 0 0;padding-left:20px;font-size:14px"><li>譲れない条件:' + (must.length ? must.map(function (c) { return esc(c.text); }).join(" / ") : "未設定(「自分の副業スタイル」で設定できます)") + "</li><li>今月の時間:" + (isNum(avail) ? "使える " + C.duration(avail) + " のうち、記録済み " + C.duration(used) + "(残り " + (avail - used >= 0 ? C.duration(avail - used) : "なし(超過 " + C.duration(used - avail) + ")") + ")" : "「月に使える副業時間」が未設定です") + "</li></ul></div>";
    return "<h2>" + (m.rec ? "新しい仕事を編集" : "新しい仕事を追加") + '</h2><form data-form="idea" novalidate>' + ref +
      txt("新しく取り組みたい仕事", "title", i.title) +
      '<div class="row2"><label class="f">出どころ' + sel("origin", N.ORIGINS, i.origin || "自分で思いついた") + "</label>" + txt("接点(どこで出会ったか)", "channel", i.channel, "", "例:知人の紹介") + "</div>" +
      txt("想定する顧客・相談相手", "customer", i.customer, "ニックネームで構いません") + area("相手が抱えている困り事", "painPoint", i.painPoint) + area("提供できそうなサービス", "service", i.service) +
      txt("活かせる既存の知識や経験", "usesSkills", i.usesSkills) + txt("足りない知識や技術", "gaps", i.gaps) + txt("足りない部分を補う方法", "howToFill", i.howToFill) +
      '<div class="row2"><label class="f">必要な作業時間(月・時間)<input type="text" inputmode="decimal" name="hours" value="' + esc(ynum(C.minutesToHours(i.hours))) + '"></label><label class="f">必要な費用(円)<input type="text" inputmode="decimal" name="cost" value="' + esc(ynum(i.cost)) + '"></label></div>' +
      '<label class="f">想定報酬(月・円・見込み)<span class="hint">見込みです。実績の売上には集計されません</span><input type="text" inputmode="decimal" name="expectedFee" value="' + esc(ynum(i.expectedFee)) + '"></label>' +
      '<label class="f">継続的な仕事につながる可能性' + sel("recurring", ["高そう", "あるかもしれない", "低そう", "わからない"], i.recurring, "未確認") + "</label>" +
      area("自分が責任を持って対応できる範囲", "scope", i.scope, "品質・安全性・納期に責任を持てる範囲を書きます") +
      '<label class="f">責任を持てるか' + sel("responsibility", ["確認した", "まだ確認していない"], i.responsibility, "未確認") + "</label>" +
      '<details' + (cs.asked || cs.couldDo || cs.lacking || cs.wanted ? " open" : "") + '><summary>相談の記録(相談された場合)</summary>' + area("どんな困り事を相談されたか", "c_asked", cs.asked) + area("自分が対応できそうなこと", "c_couldDo", cs.couldDo) + area("足りない知識・技術", "c_lacking", cs.lacking) + area("相手が求めていたこと", "c_wanted", cs.wanted) + "</details>" +
      '<h3>受注前の条件確認</h3><p class="note" style="margin-top:0">仕事として引き受ける前に、確認できたものにチェックします。</p>' + CONDS.map(function (c) { return '<label class="check"><input type="checkbox" name="cc_' + c[0] + '"' + (cc[c[0]] ? " checked" : "") + "> " + esc(c[1]) + "</label>"; }).join("") +
      txt("次に取り組むこと", "nextStep", i.nextStep) +
      '<label class="f">状態' + sel("status", N.IDEA_STATUSES, i.status || "アイデア") + "</label>" +
      '<div class="err" id="formErr" role="alert"></div><div class="actions"><button class="btn primary" type="submit">保存する</button><button class="btn" type="button" data-act="closeModal">やめる</button><button class="btn ghost" type="button" data-act="ideaToAction">次の行動を行動計画に追加</button>' + (m.rec ? '<button class="btn ghost" type="button" data-act="delIdea" data-id="' + esc(i.id) + '">削除</button>' : "") + "</div></form>";
  }
  function readIdeaForm(form) {
    var g = function (n) { return form.elements[n].value.trim(); }, err = "";
    var nums = {};
    [["hours", "必要な作業時間"], ["cost", "必要な費用"], ["expectedFee", "想定報酬"]].forEach(function (k) {
      var v = optNum(g(k[0])); if (v !== null && (!isNum(v) || v < 0)) err = err || k[1] + "は数字で入力してください"; nums[k[0]] = isNum(v) ? v : null;
    });
    var cc = {}; CONDS.forEach(function (c) { cc[c[0]] = form.elements["cc_" + c[0]].checked; });
    return { err: err, rec: { title: g("title"), origin: g("origin"), channel: g("channel"), customer: g("customer"), painPoint: g("painPoint"), service: g("service"), usesSkills: g("usesSkills"), gaps: g("gaps"), howToFill: g("howToFill"), hours: nums.hours === null ? null : C.hoursToMinutes(nums.hours), cost: nums.cost === null ? null : Math.round(nums.cost), expectedFee: nums.expectedFee === null ? null : Math.round(nums.expectedFee), recurring: g("recurring"), scope: g("scope"), responsibility: g("responsibility"), consult: { asked: g("c_asked"), couldDo: g("c_couldDo"), lacking: g("c_lacking"), wanted: g("c_wanted") }, conditionCheck: cc, nextStep: g("nextStep"), status: g("status") } };
  }
  function saveIdea(form) {
    var r = readIdeaForm(form), err = r.err;
    if (!r.rec.title) err = err || "新しく取り組みたい仕事を入力してください";
    if (err) return formErr(err);
    var old = state.modal.rec, pre = state.modal.prefill || {};
    upsert(state.data.ideas, Object.assign({}, pre, old || {}, r.rec, { id: old ? old.id : D.uid("i"), createdAt: old && old.createdAt ? old.createdAt : today() }));
    state.modal = null; if (persist()) toast("保存しました(見込みの売上は実績に入りません)"); render();
  }

  /* ====================== フェーズ4 ====================== */
  var LIFE_OPTS = ["問題なし", "少し気になる", "支障が出ている", "まだわからない"];
  var YN_OPTS = ["はい", "どちらとも言えない", "いいえ", "まだわからない"];
  var LIFE_ITEMS = [["job", "本業に支障が出ていないか"], ["family", "家族との時間を大切にできているか"], ["rest", "睡眠や休息の時間を確保できているか"], ["conds", "譲れない条件を守れているか"]];
  var GROWTH_ITEMS = [["knowledge", "新しい知識や経験を得られたか"], ["grow", "今の仕事を成長させられそうか"], ["dep", "収入源への依存は改善されたか"], ["next", "次に取り組むことが決まっているか"]];
  var WEEK_ITEMS = [["did", "今週取り組んだこと"], ["improved", "改善できたこと"], ["notWell", "うまくいかなかったこと"], ["learned", "新しく気づいたこと"]];

  function revDefaults(kind, from, to) { return { id: null, kind: kind, from: from, to: to, answers: {}, decision: "", nextActions: [0, 1, 2].map(function () { return { text: "", add: true, actionId: null }; }) }; }
  function startReview(kind, from, to) {
    var ex = state.data.reviews.filter(function (r) { return r.kind === kind && r.from === from && r.to === to; })[0];
    state.rev = ex ? D.clone(ex) : revDefaults(kind, from, to);
    while (state.rev.nextActions.length < 3) state.rev.nextActions.push({ text: "", add: true, actionId: null });
    render(); window.scrollTo(0, 0);
  }
  function kindLabel(k) { return k === "週" ? "週間の振り返り" : k === "月" ? "月間の振り返り" : "期間の振り返り"; }
  function periodLabel(r) { return dateLabel(r.from) + "〜" + dateLabel(r.to); }

  function reviewView() {
    if (state.rev) return reviewEditor();
    var d = state.data, t = today(), wk = C.weekRange(t), mo = C.monthRange(C.ymOf(t)), pm = C.monthRange(C.addMonthsYM(C.ymOf(t), -1));
    var h = "<h1>振り返り</h1><p class=\"lead\">記録した数字は自動で集計されるので、同じ数字を入力し直す必要はありません。気づいたことと、次にやることだけを書きます。決まった期間はなく、週・月・好きな期間で振り返れます。" + chRef(9) + "</p>";
    h += '<div class="card hero"><h2>振り返りを始める</h2><div class="actions" style="margin-top:0"><button class="btn primary" data-act="revStart" data-kind="週" data-from="' + wk.from + '" data-to="' + wk.to + '">今週(10分)</button><button class="btn" data-act="revStart" data-kind="月" data-from="' + mo.from + '" data-to="' + mo.to + '">今月</button><button class="btn" data-act="revStart" data-kind="月" data-from="' + pm.from + '" data-to="' + pm.to + '">先月</button></div>' +
      '<div class="row2" style="margin-top:10px"><label class="f">期間を指定(開始)<input type="date" id="revFrom" value="' + C.addDays(t, -29) + '"></label><label class="f">期間を指定(終了)<input type="date" id="revTo" value="' + t + '"></label></div><div class="actions"><button class="btn" data-act="revCustom">この期間で振り返る</button></div></div>';
    var list = d.reviews.slice().sort(function (a, b) { return a.from < b.from ? 1 : a.from > b.from ? -1 : 0; });
    h += '<div class="card"><h2>これまでの振り返り</h2>' + (list.length ? '<ul class="list">' + list.map(function (r) {
      var sn = r.snapshot || {};
      return '<li><div class="main"><div class="ttl"><span class="tag">' + esc(r.kind) + "</span> " + periodLabel(r) + (r.decision ? ' <span class="tag ok">' + esc(r.decision) + "</span>" : "") + '</div><div class="meta">' + (isNum(sn.sales) ? "売上 " + C.yen(sn.sales) + " ・ " : "") + (isNum(sn.minutes) ? "時間 " + C.duration(sn.minutes) + " ・ " : "") + (isNum(sn.rateAll) ? "時間あたり " + C.yen(sn.rateAll) : "") + '</div></div><button class="btn small ghost" data-act="revOpen" data-id="' + esc(r.id) + '">開く</button></li>';
    }).join("") + "</ul>" : '<p class="muted" style="margin:0">まだありません。まずは今週の10分から始めてみましょう。</p>') + "</div>";
    return h;
  }
  function sumTable(cur, prev) {
    function row(name, a, b, f, up) { var diff = isNum(a) && isNum(b) ? b - a : null; return "<tr><td>" + name + '</td><td class="r num">' + f(a) + '</td><td class="r num">' + f(b) + '</td><td class="r num">' + (diff === null ? "—" : diff > 0 ? "▲ " + f(diff) : diff < 0 ? "▼ " + f(-diff) : "±0") + "</td></tr>"; }
    return '<div class="tw"><table class="t cmp"><tr><th></th><th class="r">前の期間</th><th class="r">この期間</th><th class="r">差</th></tr>' + row("売上", prev.sales, cur.sales, C.yen) + row("経費", prev.expense, cur.expense, C.yen) + row("利益(税引前)", prev.profit, cur.profit, C.yen) + row("作業時間", prev.minutes, cur.minutes, C.duration) + row("時間あたり売上", prev.rateAll, cur.rateAll, C.yen) + "</table></div>";
  }
  function selA(name, opts, cur) { return '<select name="' + name + '">' + opt("", "選ばない", !cur) + opts.map(function (o) { return opt(o, o, o === cur); }).join("") + "</select>"; }
  function reviewEditor() {
    var r = state.rev, d = state.data, A = r.answers, cur = C.rangeSummary(d, r.from, r.to), cmpf = C.comparisonFor(r.from, r.to), pr = cmpf.prev, prev = C.rangeSummary(d, pr.from, pr.to);
    var ach = G.achievements(d, r.from, r.to);
    var h = "<h1>" + kindLabel(r.kind) + "</h1>";
    if (r.kind === "任意") h += '<div class="row2"><label class="f">開始<input type="date" name="from" form="revForm" data-revdate="1" value="' + esc(r.from) + '"></label><label class="f">終了<input type="date" name="to" form="revForm" data-revdate="1" value="' + esc(r.to) + '"></label></div>';
    else h += '<p class="lead">' + periodLabel(r) + "</p>";
    h += '<form id="revForm" data-form="review" novalidate>';
    h += '<div class="card"><h2>自動で集計した数字</h2><p class="note" style="margin:0 0 6px"><b>比較期間</b>:前の期間 ' + dateLabel(pr.from) + "〜" + dateLabel(pr.to) + "(" + (cmpf.mode === "month" ? "前の暦月" : "直前の同じ日数") + ')と、この期間 ' + dateLabel(r.from) + "〜" + dateLabel(r.to) + '</p>' + (cur.source === "なし" ? '<p class="muted" style="margin:0">この期間の記録はまだありません。</p>' : sumTable(cur, prev)) + '<p class="note">記録から自動で集計しています。時間あたり売上は契約上の時給ではありません。前の期間は、同じ長さの直前の期間です。</p></div>';
    if (ach.length) h += '<div class="card"><h2>売上以外の成果(自動)</h2><ul style="margin:0;padding-left:20px">' + ach.map(function (a) { return "<li>" + esc(a) + "</li>"; }).join("") + "</ul></div>";
    var focus = d.actions.filter(function (a) { return a.isFocus && a.status !== "完了"; })[0];
    if (r.kind === "週") {
      h += '<div class="card"><h2>今週の課題</h2><p style="margin:0">' + (focus ? esc(focus.action) : '<span class="muted">優先中の改善はまだありません。</span>') + "</p></div>";
      h += '<div class="card"><h2>この1週間を振り返る</h2>' + WEEK_ITEMS.map(function (it) { return '<label class="f">' + it[1] + '<textarea name="a_' + it[0] + '" maxlength="600">' + esc(A[it[0]] || "") + "</textarea></label>"; }).join("") + "</div>";
    } else {
      var act = d.profile.mustConditions.filter(function (c) { return c.active; });
      h += '<div class="card"><h2>生活との相性</h2>' + LIFE_ITEMS.map(function (it) { return '<label class="f">' + it[1] + selA("l_" + it[0], LIFE_OPTS, A["l_" + it[0]]) + "</label>"; }).join("") +
        (act.length ? '<p class="note">譲れない条件:' + act.map(function (c) { var s = ""; if (c.limitType === "hours" && isNum(c.limitValue) && cur.minutes !== null && r.kind === "月") s = "(この期間の作業時間 " + C.duration(cur.minutes) + " / 上限 " + c.limitValue + "時間)"; if (c.limitType === "expense" && isNum(c.limitValue) && cur.expense !== null && r.kind === "月") s = "(この期間の経費 " + C.yen(cur.expense) + " / 上限 " + C.yen(c.limitValue) + ")"; return esc(c.text) + s; }).join(" / ") + "</p>" : "") +
        '<label class="f">メモ<textarea name="a_lifeNote" maxlength="600">' + esc(A.lifeNote || "") + "</textarea></label></div>";
      h += '<div class="card"><h2>仕事としての手応え</h2><p class="note" style="margin-top:0">売上・利益・作業時間・時間あたり売上の変化は、上の自動集計のとおりです。</p><label class="f">新しい仕事や継続案件につながったか' + selA("y_work", YN_OPTS, A.y_work) + '</label><label class="f">メモ<textarea name="a_workNote" maxlength="600">' + esc(A.workNote || "") + "</textarea></label></div>";
      h += '<div class="card"><h2>今後の成長の見込み</h2>' + GROWTH_ITEMS.map(function (it) { return '<label class="f">' + it[1] + selA("y_" + it[0], YN_OPTS, A["y_" + it[0]]) + "</label>"; }).join("") + '<label class="f">メモ<textarea name="a_growthNote" maxlength="600">' + esc(A.growthNote || "") + "</textarea></label></div>";
      h += '<div class="card"><h2>振り返りの判断</h2><label class="f">今後の方針' + selA("decision", N.DECISIONS, r.decision) + "</label></div>";
    }
    h += '<div class="card"><h2>次に取り組むこと</h2><p class="note" style="margin-top:0">決めたことは、行動計画にそのまま登録できます。</p>' + r.nextActions.map(function (n, i) {
      return '<label class="f">次の行動 ' + (i + 1) + '<input type="text" name="na_' + i + '_text" maxlength="200" value="' + esc(n.text || "") + '"></label>' + (n.actionId ? '<p class="note">行動計画に登録済みです。</p>' : '<label class="check"><input type="checkbox" name="na_' + i + '_add"' + (n.add ? " checked" : "") + "> 行動計画にも登録する</label>");
    }).join("") + "</div>";
    h += '<div class="err" id="formErr" role="alert"></div><div class="actions"><button class="btn primary" type="submit">保存する</button><button class="btn" type="button" data-act="revCancel">やめる</button>' + (r.id ? '<button class="btn ghost" type="button" data-act="revDelete" data-id="' + esc(r.id) + '">削除</button>' : "") + "</div></form>";
    return h;
  }
  function collectReview(form) {
    var r = D.clone(state.rev), g = function (n) { return form.elements[n] ? form.elements[n].value.trim() : ""; };
    if (r.kind === "任意") { r.from = g("from") || r.from; r.to = g("to") || r.to; }
    var A = {};
    WEEK_ITEMS.forEach(function (it) { A[it[0]] = g("a_" + it[0]); });
    LIFE_ITEMS.forEach(function (it) { A["l_" + it[0]] = g("l_" + it[0]); });
    GROWTH_ITEMS.forEach(function (it) { A["y_" + it[0]] = g("y_" + it[0]); });
    ["lifeNote", "workNote", "growthNote"].forEach(function (k) { A[k] = g("a_" + k); });
    A.y_work = g("y_work");
    r.answers = A; r.decision = g("decision");
    r.nextActions = r.nextActions.map(function (n, i) { return { text: g("na_" + i + "_text"), add: form.elements["na_" + i + "_add"] ? form.elements["na_" + i + "_add"].checked : n.add, actionId: n.actionId }; });
    return r;
  }
  function saveReview(form) {
    var r = collectReview(form);
    if (!C.isValidDate(r.from) || !C.isValidDate(r.to) || r.from > r.to) return formErr("期間を正しく入力してください(開始日は終了日より前)");
    var cur = C.rangeSummary(state.data, r.from, r.to);
    r.snapshot = { sales: cur.sales, minutes: cur.minutes, rateAll: cur.rateAll };
    r.id = r.id || D.uid("v"); r.createdAt = r.createdAt || today();
    var made = 0;
    r.nextActions.forEach(function (n) {
      if (n.text && n.add && !n.actionId) {
        var a = { id: D.uid("a"), issue: "", action: n.text, purposeGoal: "", status: "未着手", startOn: today(), dueOn: null, priority: "中", chapter: 9, clientId: null, jobTitle: "", goalState: "", result: "", next: "", isFocus: false, source: { type: "review", id: r.id } };
        state.data.actions.push(a); n.actionId = a.id; made++;
      }
    });
    upsert(state.data.reviews, r);
    state.rev = null; if (persist()) toast(made ? "保存しました(行動計画に" + made + "件を登録しました)" : "保存しました"); render(); window.scrollTo(0, 0);
  }

  /* ---------- 使い方ガイド ---------- */
  function guideView() {
    var h = "<h1>使い方ガイド</h1><p class=\"lead\">副業スタイルナビは、自分の副業の「今」を数字で把握し、次の改善を決めて、結果を振り返るためのツールです。たくさん入力することが目的ではありません。続けられる範囲で使ってください。</p>";
    h += '<div class="card"><h2>基本の流れ</h2><ol style="margin:0;padding-left:22px"><li><b>現在地を知る</b> — 記録を付けると、売上・利益・作業時間・時間あたり売上が自動で集計されます。</li><li><b>課題を見つける</b> — <a href="#diagnosis">課題診断</a>で、検討したい課題を整理します。</li><li><b>改善を決める</b> — <a href="#actions">行動計画</a>に、いま優先する改善を1つ決めます。</li><li><b>取り組む</b> — <a href="#sim">シミュレーション</a>や<a href="#efficiency">効率化</a>で、やり方を具体的にします。</li><li><b>結果を振り返る</b> — <a href="#review">振り返り</a>で、数字と気づきを確認し、次の行動につなげます。</li></ol></div>';
    h += '<div class="card"><h2>はじめの3ステップ</h2><ol style="margin:0;padding-left:22px"><li>初回設定で、目標売上と使える時間を入れる(概算の売上・時間は、わからなければ空欄でも構いません)。</li><li><a href="#log">記録</a>で、今日の作業時間を1件記録する。</li><li>売上が発生したら、納品ごとに1件、売上を記録する。</li></ol><p class="note">取引先の情報は、記録から自動で反映されます。</p></div>';
    h += '<div class="card"><h2>続けるコツ</h2><ul style="margin:0;padding-left:22px"><li><b>記録</b>:1件30秒。日ごとに付けにくいときは、週や月のまとめ入力でも構いません。</li><li><b>週に1回、10分</b>:<a href="#review">振り返り</a>は、数字が自動入力されています。</li><li><b>月に1回</b>:生活との相性、仕事の手応え、今後の見込みを確認します。</li></ul></div>';
    h += '<div class="card"><h2>数字の見方</h2><ul style="margin:0;padding-left:22px"><li><b>時間あたり売上</b>は、契約上の時給ではなく、副業に使った時間に対して得られた売上です。営業・連絡・事務の時間を含む「副業全体」と、「実作業」の2通りを表示します。</li><li><b>売上と利益</b>は別の数字です。利益は売上から経費を引いたもので、税金を引く前の金額です。手元に残る金額とは異なります。</li><li><b>売上の集計</b>は、売上の計上日(ご自身で決めた日)で行います。</li><li><b>想定売上や試算</b>は、将来の収入予測ではありません。シミュレーションと、新しい仕事の見込み売上は、実績の売上には加算されません。</li><li><b>初回設定の概算</b>は、実績の記録が入るまでの目安です。「概算」と表示され、実績とは別に扱います。</li></ul></div>';
    h += '<div class="card"><h2>各画面の役割</h2><ul class="list"><li><div class="main"><a href="#home">ホーム</a> — 今月の状況と、次にやること</div></li><li><div class="main"><a href="#log">記録</a> — 作業・売上・経費の入力</div></li><li><div class="main"><a href="#analysis">売上・時間分析</a> — 目標と現在地の比較</div></li><li><div class="main"><a href="#clients">取引先・収入源</a> — 取引先ごとの数字と依存度</div></li><li><div class="main"><a href="#efficiency">仕事の効率化</a> — 工程ごとの時間の見直し</div></li><li><div class="main"><a href="#skills">知識・経験の棚卸し</a> / <a href="#ideas">新しい仕事の可能性</a> — 今ある力から広げる</div></li><li><div class="main"><a href="#style">自分の副業スタイル</a> — 条件・目標・譲れないこと</div></li><li><div class="main"><a href="#chapters">章から探す</a> — 悩みに合わせて、読み返す章を探す</div></li></ul></div>';
    h += '<div class="card"><h2>データの保存について</h2><ul style="margin:0;padding-left:22px"><li>入力内容は、この端末のこのブラウザの中だけに自動で保存されます。外部には送信されません。</li><li>端末やブラウザを変えると引き継げません。端末間の自動同期はありません。</li><li>ブラウザのデータ削除などで記録が消える場合があります。<a href="#settings">設定・データ管理</a>から、定期的にバックアップを保存してください。</li></ul></div>';
    h += '<div class="card"><h2>よくある疑問</h2><details><summary>数字が思っていたのと違います</summary><p>売上は計上日の月で集計しています。作業時間は、作業の種類にかかわらずすべての記録を合計します。「実作業」に含める種類は、設定で変えられます。</p></details><details><summary>記録を間違えました</summary><p>記録の一覧から「編集」で直せます。削除もできます。</p></details><details><summary>以前のバージョンの記録は?</summary><p>旧版で付けた作業時間と収入は、新しい記録として引き継がれます。旧版の回答は「設定・データ管理」で見られます。</p></details></div>';
    return h;
  }

  /* ---------- 固定経費(設定) ---------- */
  function recStatus(rec, nowYm) {
    if (D.recActiveIn(rec, nowYm)) return "有効";
    return rec.periods[0].from > nowYm ? "開始前" : "停止中";
  }
  function recurringCardHTML() {
    var d = state.data, now = today(), nowYm = C.ymOf(now), list = d.recurringExpenses;
    var h = '<div class="card"><h2>固定経費</h2><p class="help">毎月かかる副業の経費を、一度登録すれば、毎月自動で計上します。金額は、副業分として計上したい金額です。</p>';
    if (!list.length) h += '<p class="muted">まだ登録されていません。例:AIツールの利用料、レンタルサーバー代。</p>';
    else h += '<ul class="list">' + list.map(function (rec) {
      var st = recStatus(rec, nowYm), last = rec.periods[rec.periods.length - 1];
      var info = "毎月" + rec.day + "日" + (rec.day > 28 ? "(月末に調整)" : "") + " ・ " + (rec.category ? esc(rec.category) + " ・ " : "") + "開始 " + rec.periods[0].from.replace("-", "年") + "月" + (last.to ? " ・ 最終 " + last.to.replace("-", "年") + "月" : "");
      return '<li><div class="main"><div class="ttl">' + esc(rec.name) + ' <span class="tag ' + (st === "有効" ? "ok" : "") + '">' + st + '</span></div><div class="meta">' + info + '</div></div><div class="num"><b>' + C.yen(D.recAmountFor(rec, nowYm)) + '</b><div class="small muted">月額</div></div>' +
        '<div class="actions" style="margin:0;flex-basis:100%"><button class="btn small ghost" data-act="openRecurring" data-id="' + esc(rec.id) + '">編集</button><button class="btn small ghost" data-act="recAmount" data-id="' + esc(rec.id) + '">金額を変更</button>' + (last.to === null ? '<button class="btn small ghost" data-act="recStop" data-id="' + esc(rec.id) + '">停止・解約</button>' : '<button class="btn small ghost" data-act="recResume" data-id="' + esc(rec.id) + '">再開</button>') + '<button class="btn small ghost" data-act="recDelete" data-id="' + esc(rec.id) + '">削除</button></div></li>';
    }).join("") + '</ul><p style="margin:8px 0 0">今月の固定経費の合計(月額):<b class="num"> ' + C.yen(D.recurringMonthlyTotal(d, nowYm)) + "</b></p>";
    var up = D.upcomingRecurring(d, now);
    if (up.length) h += '<p class="note">予定(まだ計上日が来ていない):' + up.map(function (u) { return esc(u.name) + " " + C.yen(u.amount) + "(" + dateLabel(u.date) + ")"; }).join("、") + "。計上日になるまでは、経費・利益に含めません。</p>";
    h += '<p class="note">自動計上は、登録された設定にもとづくもので、実際の支払いを確認したものではありません。金額を変えても、過去の経費は変わりません。</p><div class="actions"><button class="btn primary" data-act="openRecurring">+ 固定経費を追加</button></div></div>';
    return h;
  }
  function monthField(name, label, val, hint) { return '<label class="f">' + esc(label) + (hint ? '<span class="hint">' + esc(hint) + "</span>" : "") + '<input type="month" name="' + name + '" value="' + esc(val || "") + '" placeholder="2026-12" pattern="\\d{4}-\\d{2}"></label>'; }
  function recurringForm(m) {
    var rec = m.rec, d = state.data, nowYm = C.ymOf(today());
    return "<h2>" + (rec ? "固定経費を編集" : "固定経費を追加") + '</h2><form data-form="recurring" novalidate><input type="hidden" name="id" value="' + esc(rec ? rec.id : "") + '">' +
      txt("経費名", "name", rec ? rec.name : "", "", "例:AIツール利用料") +
      '<label class="f">経費の分類<select name="category">' + opt("", "未設定", !rec || !rec.category) + d.settings.expenseCategories.map(function (c) { return opt(c, c, rec && rec.category === c); }).join("") + "</select></label>" +
      '<div class="row2"><label class="f">毎月の計上日(1〜31)<span class="hint">存在しない日は、その月の末日に調整します</span><input type="text" inputmode="numeric" name="day" value="' + esc(rec ? rec.day : 1) + '"></label>' +
      (rec ? "" : '<label class="f">毎月の金額(円)<input type="text" inputmode="numeric" name="amount" placeholder="例:3000"></label>') + "</div>" +
      (rec ? '<p class="note">金額の変更は、一覧の「金額を変更」から、適用開始月を選んで行います。計上日の変更は、これから計上する月に適用されます。</p>' : '<div class="row2">' + monthField("startMonth", "開始月", nowYm, "") + monthField("endMonth", "終了月(任意)", "", "") + "</div>") +
      '<div class="banner warn" data-recconfirm hidden><label class="check"><input type="checkbox" name="confirmBack"> <span data-recmsg></span></label></div>' +
      '<div class="err" role="alert"></div><div class="actions"><button class="btn primary" type="submit">保存する</button><button class="btn" type="button" data-act="closeModal">やめる</button></div></form>';
  }
  function recAmountForm(m) {
    var rec = m.rec, nowYm = C.ymOf(today());
    return "<h2>金額を変更する</h2><p>" + esc(rec.name) + "(現在 " + C.yen(D.recAmountFor(rec, nowYm)) + ')</p><form data-form="recAmount" novalidate><input type="hidden" name="id" value="' + esc(rec.id) + '">' +
      '<label class="f">新しい月額(円)<input type="text" inputmode="numeric" name="amount"></label>' + monthField("from", "適用開始月", nowYm, "この月から、新しい金額で計上します。それ以前の月は、変わりません。") +
      '<p class="note">すでに計上した経費は、変更しません。</p><div class="err" role="alert"></div><div class="actions"><button class="btn primary" type="submit">変更する</button><button class="btn" type="button" data-act="closeModal">やめる</button></div></form>';
  }
  function recStopForm(m) {
    var rec = m.rec, now = today(), nowYm = C.ymOf(now), dflt = D.recDate(rec, nowYm) <= now ? nowYm : C.addMonthsYM(nowYm, -1);
    return "<h2>利用を停止・解約する</h2><p>" + esc(rec.name) + '</p><form data-form="recStop" novalidate><input type="hidden" name="id" value="' + esc(rec.id) + '">' + monthField("last", "最後に計上する月", dflt, "この月の次の月から、計上しません。過去の経費記録は残ります。") +
      '<div class="err" role="alert"></div><div class="actions"><button class="btn danger" type="submit">停止する</button><button class="btn" type="button" data-act="closeModal">やめる</button></div></form>';
  }
  function recResumeForm(m) {
    var rec = m.rec, nowYm = C.ymOf(today());
    return "<h2>計上を再開する</h2><p>" + esc(rec.name) + '</p><form data-form="recResume" novalidate><input type="hidden" name="id" value="' + esc(rec.id) + '">' + monthField("from", "再開月", nowYm, "停止していた間の月は、あとからまとめて計上しません。") +
      '<div class="err" role="alert"></div><div class="actions"><button class="btn primary" type="submit">再開する</button><button class="btn" type="button" data-act="closeModal">やめる</button></div></form>';
  }
  function ymOrNull(v) { return /^\d{4}-(0[1-9]|1[0-2])$/.test(v) ? v : null; }
  /* 固定経費に関する変更を、保存まで1つの処理にする(保存に失敗したら元に戻る) */
  function recTransact(fn, okMsg, form) {
    var res = transact(function () { var r = fn(); if (r.ok) D.generateRecurring(state.data, today()); return r; });
    if (!res.ok) return formErrIn(form, res.errors[0]);
    state.modal = null; toast(okMsg); render();
  }
  function saveRecurring(form) {
    var g = function (n) { return form.elements[n] ? String(form.elements[n].value).trim() : ""; }, id = g("id"), errs = [];
    var day = D.toNum(g("day")); if (!isNum(day) || Math.floor(day) !== day || day < 1 || day > 31) errs.push("計上日は、1〜31の整数で入力してください");
    if (id) {
      if (errs.length) return formErrIn(form, errs[0]);
      return recTransact(function () {
        var rec = state.data.recurringExpenses.filter(function (r) { return r.id === id; })[0]; if (!rec) return { ok: false, errors: ["固定経費が見つかりません"] };
        var cand = Object.assign({}, rec, { name: g("name"), category: g("category"), day: day }), e = D.rules.recurring(cand);
        if (e.length) return { ok: false, errors: e };
        rec.name = cand.name; rec.category = cand.category; rec.day = cand.day; return { ok: true };
      }, "保存しました", form);
    }
    var amount = D.toNum(g("amount")); if (!isNum(amount) || Math.floor(amount) !== amount || amount < 0) errs.push("金額は、0円以上の整数で入力してください");
    var sm = ymOrNull(g("startMonth")), em = g("endMonth") === "" ? null : ymOrNull(g("endMonth"));
    if (!sm) errs.push("開始月を入力してください(例:2026-12)"); if (g("endMonth") !== "" && !em) errs.push("終了月の形式が正しくありません(例:2026-12)");
    if (errs.length) return formErrIn(form, errs[0]);
    var input = { name: g("name"), category: g("category"), day: day, amount: amount, startMonth: sm, endMonth: em };
    var pv = D.backfillPreview(state.data, input, today());
    if (pv.months > 1 && !form.elements.confirmBack.checked) {
      var box = form.querySelector("[data-recconfirm]"); box.hidden = false;
      form.querySelector("[data-recmsg]").textContent = "過去 " + pv.months + " か月分(合計 " + C.yen(pv.total) + ")を、まとめて計上します。よければチェックして、もう一度「保存する」を押してください。";
      return formErrIn(form, "開始月が過去のため、確認が必要です");
    }
    recTransact(function () { return D.addRecurring(state.data, input); }, pv.months > 1 ? "固定経費を登録し、過去 " + pv.months + " か月分を計上しました" : "固定経費を登録しました", form);
  }
  function saveRecAmount(form) {
    var g = function (n) { return String(form.elements[n].value).trim(); }, amount = D.toNum(g("amount")), from = ymOrNull(g("from"));
    if (!isNum(amount) || Math.floor(amount) !== amount || amount < 0) return formErrIn(form, "金額は、0円以上の整数で入力してください");
    if (!from) return formErrIn(form, "適用開始月を入力してください(例:2026-12)");
    recTransact(function () { return D.setRecurringAmount(state.data, g("id"), from, amount); }, "金額を変更しました(過去の経費は変わりません)", form);
  }
  function saveRecStop(form) {
    var last = ymOrNull(String(form.elements.last.value).trim()); if (!last) return formErrIn(form, "月を入力してください(例:2026-12)");
    recTransact(function () { return D.stopRecurring(state.data, form.elements.id.value, last); }, "停止しました(過去の経費は残ります)", form);
  }
  function saveRecResume(form) {
    var from = ymOrNull(String(form.elements.from.value).trim()); if (!from) return formErrIn(form, "月を入力してください(例:2026-12)");
    recTransact(function () { return D.resumeRecurring(state.data, form.elements.id.value, from); }, "再開しました", form);
  }
  /* 起動時・日付が変わったとき:未計上の固定経費を、計上日が来たものから登録する */
  function runRecurring() {
    if (state.readOnly || state.locked) return 0;
    if (state.lockBusy) { state.recurringRetry = true; state.recurringWait = true; return 0; }       // パスコードの操作中は、データに触らない。終わってから、もう一度行う
    var gen = D.generateRecurring(state.data, today()), added = gen.added;
    if (added) {
      if (!persist({ keepView: true })) { state.data = D.clone(state.lastGood); state.recurringRetry = true; return 0; }        // 保存できなかったときは、次に画面へ戻ったときに、もう一度試す
      state.recurringNotice = (state.recurringNotice || 0) + added;
    }
    state.lastRunDate = today(); state.recurringRetry = false; state.recurringWait = false;
    return added;
  }
  function expenseBreakdownHTML(ym) {
    var d = state.data, fixed = 0, one = 0, nf = 0, no = 0;
    d.expenses.forEach(function (e) { if (C.ymOf(e.date) !== ym) return; if (e.recurringId) { fixed += e.amount; nf++; } else { one += e.amount; no++; } });
    if (!nf && !no) return "";
    var up = ym === C.ymOf(today()) ? D.upcomingRecurring(d, today()) : [];
    return '<div class="card"><h2>経費の内訳</h2><div class="cols2"><div><span class="small">固定経費(自動計上)</span><div class="mid num">' + C.yen(fixed) + '</div></div><div><span class="small">単発の経費</span><div class="mid num">' + C.yen(one) + "</div></div></div>" +
      (up.length ? '<p class="note">予定の固定経費:' + C.yen(up.reduce(function (s, u) { return s + u.amount; }, 0)) + "(まだ計上日が来ていないため、経費・利益には含めていません)</p>" : "") + '<p class="note">自動計上は設定にもとづくもので、実際の支払いを確認したものではありません。</p></div>';
  }

  /* ---------- 月間レポート(自動集計) ---------- */
  function reviewForMonth(ym) { var r = C.monthRange(ym); return state.data.reviews.filter(function (x) { return x.kind === "月" && x.from === r.from && x.to === r.to; })[0]; }
  function reportView() {
    var d = state.data, now = today(), nowYm = C.ymOf(now), ym = state.ym, isNow = ym === nowYm, rg = C.monthRange(ym);
    var m = C.monthSummary(d, ym), g = C.goalMetrics(d.profile, m), rv = reviewForMonth(ym), A = rv ? rv.answers || {} : {};
    var h = '<div class="pagehead"><div><h1>月間レポート</h1><p class="sub">記録から自動で集計しました。入力するのは、メモだけです</p></div></div>' + ymNav();
    if (m.source === "なし") return h + '<div class="card"><p class="muted" style="margin:0">この月の記録はまだありません。</p></div>';
    h += sectionHead(1, ymLabel(ym) + "の数字", "売上は計上日の月、作業時間は作業した日の月で集計しています");
    var fixed = d.expenses.filter(function (e) { return C.ymOf(e.date) === ym && e.recurringId; }).reduce(function (s, e) { return s + e.amount; }, 0);
    h += '<div class="card"><div class="cols2"><div><span class="small">売上(経費・税金を引く前)</span><div class="mid num">' + C.yen(m.sales) + '</div></div><div><span class="small">利益(税引前)</span><div class="mid num">' + C.yen(m.profit) + '</div>' + (m.sales !== null && !m.expenseRecorded ? '<span class="note">経費が未記録のため、売上と同額です(暫定)</span>' : "") + '</div><div><span class="small">経費' + (fixed ? "(うち固定経費 " + C.yen(fixed) + ")" : "") + '</span><div class="mid num">' + C.yen(m.expense) + '</div></div><div><span class="small">作業時間</span><div class="mid num">' + C.duration(m.minutes) + '</div></div><div><span class="small">時間あたり売上(副業全体)</span><div class="mid num">' + C.yen(m.rateAll) + '</div></div><div><span class="small">目標達成率</span><div class="mid num">' + C.percent(g.achievement) + '</div><span class="note">現在の目標設定で計算しています(過去の月も同じ目標です)</span>' + (g.gap !== null ? '<span class="note">' + (g.gap > 0 ? "目標まで " + C.yen(g.gap) : "目標を超えています") + "</span>" : "") + "</div></div></div>";
    h += sectionHead(2, "前月との比較", "比較期間を表示しています") + '<div class="card">' + compareHTML(ym) + "</div>";
    var cp = C.comparePeriods(ym, now), cur = C.rangeClientBreakdown(d, cp.cur.from, cp.cur.to), prev = C.rangeClientBreakdown(d, cp.prev.from, cp.prev.to), prevBy = Object.create(null);
    prev.forEach(function (r) { prevBy[r.id] = r; });
    var ids = Object.create(null), rows = [];
    cur.concat(prev).forEach(function (r) { if (!ids[r.id]) { ids[r.id] = true; var a = cur.filter(function (x) { return x.id === r.id; })[0], b = prevBy[r.id]; rows.push({ name: r.name, cur: a ? a.sales : 0, prev: b ? b.sales : 0 }); } });
    rows = rows.filter(function (r) { return r.cur || r.prev; }).sort(function (a, b) { return b.cur - a.cur; });
    h += sectionHead(3, "取引先ごとの変化", "売上の内訳が、前の期間とどう変わったか");
    h += '<div class="card">' + (rows.length ? '<div class="tw"><table class="t cmp"><tr><th>取引先</th><th class="r">前の期間</th><th class="r">この期間</th><th class="r">差</th></tr>' + rows.map(function (r) { var df = r.cur - r.prev; return "<tr><td>" + esc(r.name) + '</td><td class="r num">' + C.yen(r.prev) + '</td><td class="r num">' + C.yen(r.cur) + '</td><td class="r num">' + (df > 0 ? "▲ " + C.yen(df) : df < 0 ? "▼ " + C.yen(-df) : "±0") + "</td></tr>"; }).join("") + "</table></div>" : '<p class="muted" style="margin:0">取引先ごとの売上の記録がありません。</p>') + "</div>";
    var ins = G.insights(d, ym, now), ach = G.achievements(d, rg.from, rg.to);
    h += sectionHead(4, "数字からわかること", "自動で拾った気づき(原因を断定するものではありません)");
    h += '<div class="card">' + (ins.length || ach.length ? ins.map(function (x) { return '<div class="ins"><small>' + esc(x.label) + "</small>" + esc(x.text) + "</div>"; }).join("") + ach.map(function (x) { return '<div class="ins"><small>売上以外の成果</small>' + esc(x) + "</div>"; }).join("") : '<p class="muted" style="margin:0">比較できる記録が増えると、ここに表示されます。</p>') + "</div>";
    h += sectionHead(5, "メモ(任意)", "書かなくても構いません。書いた内容は自動で保存されます");
    h += '<div class="card"><label class="f" style="margin-top:0">今月気づいたこと<textarea data-reportnote="noticed" maxlength="600">' + esc(A.noticed || "") + '</textarea></label><label class="f">来月改善したいこと<textarea data-reportnote="nextImprove" maxlength="600">' + esc(A.nextImprove || "") + "</textarea></label></div>";
    h += '<p class="note">週間・任意期間の振り返りは、<a href="#review">補助機能</a>として使えます。</p>';
    return h;
  }
  function saveReportNote(el) {
    var ym = state.ym, rg = C.monthRange(ym), rv = reviewForMonth(ym), key = el.dataset.reportnote, val = el.value.trim();
    if (!rv && val === "") return;
    var cand = rv;
    if (!rv) { var ms = C.monthSummary(state.data, ym); cand = { id: D.uid("v"), kind: "月", from: rg.from, to: rg.to, answers: {}, decision: "", nextActions: [], snapshot: { sales: ms.sales, minutes: ms.minutes, rateAll: ms.rateAll }, createdAt: today() }; state.data.reviews.push(cand); }
    cand.answers = Object.assign({}, cand.answers, (function () { var o = {}; o[key] = val; return o; })());
    if (persist({ keepView: true })) toast("保存しました");
  }

  /* ---------- パスコードロック ---------- */
  function copiesCheck() { var n = D.copyKeys(store).length; return n ? '<label class="chk"><input type="checkbox" name="delcopies" checked> ブラウザ内に残っている控え(' + n + '件)も削除する<span class="hint">控えは、取り込み前のデータのコピーで、暗号化されていません</span></label>' : ""; }
  function lockPrefs() { try { var o = JSON.parse(store.getItem(LOCKPREF) || "{}"); var m = Number(o.minutes); return { minutes: [0, 5, 15, 30, 60].indexOf(m) >= 0 ? m : 15 }; } catch (e) { return { minutes: 15 }; } }
  function setLockMinutes(m) { try { store.setItem(LOCKPREF, JSON.stringify({ minutes: m })); } catch (e) { /* 保存できなくても、この画面では有効 */ } }
  /* 暗号化して保存する。画面の更新は待たせない(書き込みは順番に1件ずつ、最新の内容で行う)。失敗したらお知らせ欄で知らせる */
  function encSave() {
    var json = D.serialize(state.data);
    state.writeJson = json; state.writeDirty = true;
    if (!state.writing) drainWrites();
    return { ok: true, size: json.length };
  }
  function drainWrites() {
    state.writing = true;
    var json = state.writeJson, sess = state.session; state.writeDirty = false; refreshBanners();
    var pr = L.seal(sess, json).then(function (env) {
      if (state.session !== sess) return;                  // 保存している間に、ロック・解除・全削除があったときは、書き込まない(消したデータを復活させない)
      var r = guardedWrite(env);
      if (!r.ok) throw new Error(r.error);
      state.envelope = env; state.saveFailed = false; state.saveError = null; state.storageSize = r.size || state.storageSize;
    }).catch(function (e) {
      if (state.session !== sess) return;
      state.saveFailed = true; state.saveError = e && e.message ? e.message : "error"; state.pendingToast = null; state.writeDirty = false;
    }).then(function () {
      if (state.writeDirty && state.session === sess) return drainWrites();
      state.writing = false;
      if (state.saveFailed) { toast(saveErrorText(state.saveError)); }
      else if (state.pendingToast) { var m = state.pendingToast; state.pendingToast = null; toast(m); }
      refreshBanners();
    });
    state.drain = pr; return pr;
  }
  function whenSaved(fn) { return (state.drain || Promise.resolve()).then(fn); }
  function lockNow(why) {
    if (!state.session || state.lockBusy) return;
    whenSaved(function () {
      if (state.saveFailed) { toast("保存できていない変更があるため、ロックしませんでした。先にバックアップを保存してください。"); return; }
      state.session = null; state.data = D.blankData(); state.lastGood = D.clone(state.data); state.locked = true; state.modal = null; state.pending = null;
      state.sim = null; state.diag = null; state.rev = null; state.lockDraft = null; state.onb = { step: 1, form: {} }; state.recurringNotice = 0; state.pendingToast = null; state.report = null; state.opener = null; state.pendingOpener = null;
      state.lockErr = ""; state.lockMode = "pass"; state.lockWhy = why || ""; state.writeJson = null; render();
    });
  }
  function idleCheck() {
    if (!state.session) return;
    var m = lockPrefs().minutes; if (!m) return;
    if (Date.now() - state.lastActive >= m * 60000) lockNow("idle");
  }
  ["pointerdown", "keydown", "touchstart", "wheel"].forEach(function (ev) { document.addEventListener(ev, function () { state.lastActive = Date.now(); }, { passive: true, capture: true }); });
  document.addEventListener("visibilitychange", function () { if (!document.hidden) idleCheck(); });
  setInterval(idleCheck, 15000);
  window.addEventListener("beforeunload", function (e) { if (state.writing || state.writeDirty || (state.session && state.saveFailed)) { e.preventDefault(); e.returnValue = ""; } });

  function afterUnlock(loadedRes, session, envelope) {
    state.session = session; state.envelope = envelope; state.knownRaw = envelope; state.lockOn = true; state.locked = false; state.lockErr = ""; state.lockBusy = false;
    state.data = loadedRes.data; state.source = loadedRes.source; state.readOnly = !!loadedRes.readOnly; state.loadErrors = loadedRes.errors || [];
    state.lastGood = D.clone(state.data); state.lastActive = Date.now(); state.saveFailed = false;
    if (!state.readOnly) { D.syncClients(state.data); runRecurring(); }
    routeFromHash(); render();
  }
  function parseDecrypted(json) { var mem = { m: {}, getItem: function (k) { return k in this.m ? this.m[k] : null; }, setItem: function (k, v) { this.m[k] = String(v); }, removeItem: function (k) { delete this.m[k]; } }; mem.m[D.KEY2] = json; return D.loadAll(mem); }
  function lockErrText(e) {
    var c = e && e.message;
    if (c === "badpass") return "パスコードが違います。";
    if (c === "badcode") return "復元用コードが違います。ハイフンや大文字小文字は区別しません。";
    if (c === "baddata") return "パスコードは正しいのですが、保存データを復号できません。データが壊れている可能性があります。バックアップから復元するか、最初から始めてください。";
    if (c === "conflict") return "別のタブやウィンドウで、保存データが変更されています。ページを再読み込みしてください。";
    if (c === "badenvelope") return "暗号化データの形式が正しくありません。壊れているか、書き換えられている可能性があります。バックアップから復元するか、最初から始めてください。";
    if (c === "weak") return "パスコードは" + L.MIN_PASS + "文字以上で入力してください。";
    if (c === "unavailable") return "このブラウザではパスコードロックを使えません。";
    return "処理に失敗しました。もう一度お試しください。";
  }
  var WEAK_MSG = "推測されやすい簡単なパスコードです。名前・誕生日・連番・同じ文字の繰り返し・よくある単語は避けてください。";
  function passProblem(p1, p2) { return !L.validPass(p1) && L.weakReason(p1) ? WEAK_MSG : !L.validPass(p1) ? lockErrText(new Error("weak")) : p1 !== p2 ? "確認用のパスコードが一致しません。" : ""; }
  function setBusy(f, on) { state.lockBusy = on; var b = f && f.querySelector("button[type=submit]"); if (b) b.disabled = on; }
  function submitUnlock(f) {
    if (state.lockBusy) return; var pass = f.elements.pass.value;
    setBusy(f, true);
    L.unlock(state.envelope, pass).then(function (r) { afterUnlock(parseDecrypted(r.json), r.session, state.envelope); })
      .catch(function (e) { state.lockBusy = false; state.lockErr = lockErrText(e); render(); var i = $("#lockPass"); if (i) i.focus(); });
  }
  function submitUnlockRec(f) {
    if (state.lockBusy) return; var code = f.elements.code.value, p1 = f.elements.p1.value, p2 = f.elements.p2.value;
    if (p1 !== p2) { state.lockErr = "新しいパスコードが一致しません。"; render(); return; }
    if (!L.validPass(p1)) { state.lockErr = passProblem(p1, p1); render(); return; }
    setBusy(f, true);
    L.unlockWithRecovery(state.envelope, code, p1).then(function (r) {
      var w = guardedWrite(r.envelope);
      if (!w.ok) throw new Error(w.error === "Conflict" ? "conflict" : "save");
      afterUnlock(parseDecrypted(r.json), r.session, r.envelope); toast("新しいパスコードで開きました");
    }).catch(function (e) { state.lockBusy = false; state.lockErr = lockErrText(e); render(); });
  }
  function submitLockSetup(f) {
    if (state.lockBusy) return;
    var p1 = f.elements.p1.value, p2 = f.elements.p2.value, ack = f.elements.ack.checked, del = f.elements.delcopies ? f.elements.delcopies.checked : false;
    var err = passProblem(p1, p2) || (!ack ? "「忘れると復元できない」ことを確認して、チェックを入れてください。" : "");
    if (err) { state.modal.err = err; render(); return; }
    setBusy(f, true);
    whenSaved(function () { return L.create(D.serialize(state.data), p1); }).then(function (r) {
      state.lockBusy = false; state.lockDraft = { envelope: r.envelope, session: r.session, del: del };
      state.modal = { kind: "lockCode", title: "復元用コード", code: r.recoveryCode, noDismiss: true }; render();
    }).catch(function (e) { state.lockBusy = false; state.modal.err = lockErrText(e); render(); });
  }
  function submitLockCode(f) {
    if (!f.elements.ack.checked) { state.modal.err = "復元用コードを控えたら、チェックを入れてください。"; render(); return; }
    var dr = state.lockDraft; if (!dr || state.lockBusy) return closeModal();
    state.lockBusy = true;
    L.seal(dr.session, D.serialize(state.data)).then(function (env) {          // 確認している間に変わった内容も含めて、最新の状態で暗号化する
      var w = guardedWrite(env);
      if (!w.ok) throw new Error(w.error);
      var removed = 0, notRemoved = 0; if (dr.del) D.copyKeys(store).forEach(function (k) { try { store.removeItem(k); removed++; } catch (e) { notRemoved++; } });
      state.session = dr.session; state.envelope = env; state.lockOn = true; state.lockDraft = null; state.lastActive = Date.now(); state.saveFailed = false; state.lockBusy = false;
      state.modal = null; state.pending = null; render(); toast("パスコードロックを設定しました" + (removed ? "(古い控え" + removed + "件を削除しました)" : "") + (notRemoved ? "(控え" + notRemoved + "件は削除できませんでした。暗号化されないまま残っています)" : ""));
    }).catch(function (e) { state.lockBusy = false; state.modal.err = saveErrorText(e && e.message); render(); });
  }
  function submitLockChange(f) {
    if (state.lockBusy) return; var cur = f.elements.cur.value, p1 = f.elements.p1.value, p2 = f.elements.p2.value;
    var err = passProblem(p1, p2);
    if (err) { state.modal.err = err; render(); return; }
    setBusy(f, true);
    whenSaved(function () { return L.unlock(state.envelope, cur); }).then(function () { return L.rewrap(state.session, D.serialize(state.data), p1); }).then(function (r) {
      var w = guardedWrite(r.envelope); if (!w.ok) throw new Error(w.error === "Conflict" ? "conflict" : "save");
      state.session = r.session; state.envelope = r.envelope; state.lockBusy = false; state.modal = null; markSaved(); render(); toast("パスコードを変更しました");
    }).catch(function (e) { state.lockBusy = false; state.modal.err = e && e.message === "save" ? "保存できませんでした。もう一度お試しください。" : lockErrText(e); render(); });
  }
  function submitLockOff(f) {
    if (state.lockBusy) return; var cur = f.elements.cur.value; setBusy(f, true);
    whenSaved(function () { return L.unlock(state.envelope, cur); }).then(function () {
      if (storageConflict()) { markConflict(); throw new Error("conflict"); }
      var r = plainSave(); if (!r.ok) throw new Error("save");
      state.session = null; state.envelope = null; state.lockOn = false; state.lockBusy = false; markSaved(); state.modal = null; render(); toast("パスコードロックを解除しました(保存データは暗号化されなくなりました)");
    }).catch(function (e) { state.lockBusy = false; state.modal.err = e && e.message === "save" ? "保存できませんでした。もう一度お試しください。" : lockErrText(e); render(); });
  }
  function pwField(label, name, auto, hint) { return '<label class="f">' + label + (hint ? '<span class="hint">' + hint + "</span>" : "") + '<input type="password" name="' + name + '" autocomplete="' + auto + '" maxlength="200"></label>'; }
  function errBox(m) { return '<div class="err" role="alert">' + esc(m.err || "") + "</div>"; }
  function lockSetupForm(m) {
    var n = D.copyKeys(store).length;
    return "<h2>パスコードロックを設定する</h2>" +
      '<form data-form="lockSetup" novalidate><p class="note" style="margin-top:0">開くときにパスコードを入力するようになり、保存データは暗号化されます。パスコードも復元用コードも失うと、<b>データは誰にも復元できません</b>(バックアップファイルがあれば、新しく始めて復元できます)。</p>' +
      pwField("新しいパスコード", "p1", "new-password", L.MIN_PASS + "文字以上。名前・誕生日・連番・同じ文字の繰り返しは避けてください。他のサービスと同じものも避けてください") + pwField("もう一度入力", "p2", "new-password", "") +
      (n ? '<label class="chk"><input type="checkbox" name="delcopies" checked> このブラウザに残っている古い控え(' + n + "件)も削除する<span class=\"hint\">控えは暗号化されないまま残るため、削除をおすすめします</span></label>" : "") +
      '<label class="chk"><input type="checkbox" name="ack"> パスコードを忘れて復元用コードも失うと、データを復元できないことを理解しました</label>' + errBox(m) +
      '<div class="actions"><button class="btn primary" type="submit">次へ(復元用コードを表示)</button><button class="btn" type="button" data-act="closeModal">やめる</button></div></form>';
  }
  function lockCodeForm(m) {
    return "<h2>復元用コードを控えてください</h2>" +
      '<form data-form="lockCode" novalidate><p class="note" style="margin-top:0">パスコードを忘れたときに、このコードで開けます。<b>表示するのは今回だけ</b>で、あとから見ることはできません。紙に書くか、パスワード管理アプリなどに保管してください。このパソコンとは別の場所に保管してください。</p>' +
      '<pre class="copy reccode" id="copyBody">' + esc(m.code) + '</pre><div class="actions" style="margin-top:0"><button class="btn small" type="button" data-act="copyText">コピーする</button></div>' +
      '<label class="chk"><input type="checkbox" name="ack"> 復元用コードを控えました</label>' + errBox(m) +
      '<div class="actions"><button class="btn primary" type="submit">ロックを有効にする</button><button class="btn" type="button" data-act="lockCancel">やめる(ロックを設定しない)</button></div></form>';
  }
  function lockChangeForm(m) {
    return "<h2>パスコードを変更する</h2>" + '<form data-form="lockChange" novalidate>' + pwField("いまのパスコード", "cur", "current-password", "") + pwField("新しいパスコード", "p1", "new-password", L.MIN_PASS + "文字以上") + pwField("もう一度入力", "p2", "new-password", "") + errBox(m) +
      '<div class="actions"><button class="btn primary" type="submit">変更する</button><button class="btn" type="button" data-act="closeModal">やめる</button></div></form>';
  }
  function lockOffForm(m) {
    return "<h2>パスコードロックを解除する</h2>" + '<form data-form="lockOff" novalidate><p class="note" style="margin-top:0">解除すると、保存データは暗号化されなくなり、パスコードなしで開けます。復元用コードは使えなくなります。</p>' + pwField("いまのパスコード", "cur", "current-password", "") + errBox(m) +
      '<div class="actions"><button class="btn danger" type="submit">解除する</button><button class="btn" type="button" data-act="closeModal">やめる</button></div></form>';
  }
  function lockCardHTML() {
    var avail = L.available() && !!storage;
    var h = '<div class="card"><h2>パスコードロック</h2>';
    if (!avail) return h + '<p class="note" style="margin:0">このブラウザ(または保存が制限された状態)では、パスコードロックを使えません。</p></div>';
    var mins = lockPrefs().minutes;
    if (!state.lockOn) {
      return h + '<p class="help">パソコンを他の人に触られても、記録を見られないようにします。保存データを暗号化し、開くときにパスコードを求めます。</p><div class="actions" style="margin-top:0"><button class="btn primary" data-act="lockSetup">パスコードを設定する</button></div>' +
        '<p class="note">パスコードを忘れたときのために、復元用コードを1回だけ表示します。両方を失うとデータは復元できません。</p></div>';
    }
    return h + '<p class="help"><span class="tag">有効</span> 保存データは暗号化されています。開くときにパスコードが必要です。</p><div class="actions" style="margin-top:0"><button class="btn" data-act="lockNow">今すぐロックする</button><button class="btn" data-act="lockChange">パスコードを変更</button><button class="btn ghost" data-act="lockOff">ロックを解除</button></div>' +
      '<label class="f" style="margin-top:12px">自動ロック<select data-lockmin="1">' + [[15, "15分操作がなければロック"], [5, "5分操作がなければロック"], [30, "30分操作がなければロック"], [60, "60分操作がなければロック"], [0, "自動ではロックしない"]].map(function (x) { return opt(String(x[0]), x[1], x[0] === mins); }).join("") + '</select></label>' +
      '<p class="note">バックアップ・CSVとして書き出したファイルは、暗号化されません。保管場所に注意してください。</p></div>';
  }
  function lockView() {
    var rec = state.lockMode === "rec";
    var msg = state.conflict ? banners() : state.lockWhy === "idle" ? '<div class="banner" role="status">しばらく操作がなかったため、ロックしました。</div>' : "";
    var icon = '<svg class="lk-ico" viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4.5" y="10.5" width="15" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/><circle cx="12" cy="15.5" r="1.1" fill="currentColor" stroke="none"/></svg>';
    var h = '<div class="app lockapp"><main class="lockwrap"><div class="lk-brand"><b>副業スタイルナビ</b><span>記録する。気づく。副業を育てる。</span></div><section class="lk-card" aria-labelledby="lkTitle"><div class="lk-badge">' + icon + '</div><h1 id="lkTitle">' + (rec ? "復元用コードで開く" : "パスコードを入力") + '</h1><div id="banners">' + msg + "</div>";
    if (!rec) {
      h += '<p class="lk-lead">保存データは暗号化されています。<br>パスコードを入力すると開きます。</p><form data-form="unlock" novalidate><label class="f">パスコード<input id="lockPass" type="password" name="pass" autocomplete="current-password" maxlength="200"></label><div class="err" role="alert">' + esc(state.lockErr) + '</div><button class="btn primary lk-btn" type="submit">開く</button></form>' +
        '<div class="lk-links"><button class="link" data-act="lockRecover">パスコードを忘れた(復元用コードで開く)</button></div>';
    } else {
      h += '<p class="lk-lead">控えておいた復元用コードと、<br>新しいパスコードを入力してください。</p><form data-form="unlockRec" novalidate><label class="f">復元用コード<input id="lockPass" type="text" name="code" autocomplete="off" autocapitalize="characters" spellcheck="false" style="font-size:15px" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX"></label>' +
        pwField("新しいパスコード", "p1", "new-password", L.MIN_PASS + "文字以上") + pwField("もう一度入力", "p2", "new-password", "") + '<div class="err" role="alert">' + esc(state.lockErr) + '</div><button class="btn primary lk-btn" type="submit">開く</button><button class="btn lk-btn" type="button" data-act="lockBack">戻る</button></form>';
    }
    h += '</section><div class="lk-foot"><button class="link" data-act="wipeLocked">コードも分からない場合:全データを削除して最初から始める</button><p>入力した内容は、この端末のブラウザの中だけで処理され、外部には送信されません。</p></div></main></div>';
    return h;
  }

  /* ---------- 画面遷移 ---------- */
  function go_(route) { state.route = route; if (location.hash.slice(1) !== route) location.hash = route; else render(); window.scrollTo(0, 0); }
  function routeFromHash() {
    if (location.hash.slice(1) !== "review") state.rev = null;
    var r = location.hash.slice(1);
    if (r === "more") r = "settings";
    state.route = ["home", "log", "analysis", "style", "settings", "chapters", "clients", "jobs", "diagnosis", "sim", "actions", "efficiency", "skills", "ideas", "review", "report", "guide"].indexOf(r) >= 0 ? r : "home";
  }
  function render() {
    var app = $("#app");
    if (state.locked) { app.innerHTML = lockView() + modalHTML(); wireModal(); if (!state.modal) { var lp = $("#lockPass"); if (lp) { try { lp.focus(); } catch (e) { /* noop */ } } } return; }
    if (state.readOnly) { app.innerHTML = protectView() + modalHTML(); wireModal(); return; }
    if (!state.data.settings.onboardingDone) { app.innerHTML = onboardingView() + modalHTML(); return; }
    var v = { home: homeView, log: logView, analysis: analysisView, style: styleView, settings: settingsView, chapters: chaptersView, jobs: jobsView, clients: clientsView, diagnosis: diagnosisView, sim: simView, actions: actionsView, efficiency: efficiencyView, skills: skillsView, ideas: ideasView, review: reviewView, report: reportView, guide: guideView }[state.route] || homeView;
    app.innerHTML = shell(v());
    wireModal();
    var inl = $("#entryForm"); if (inl && !state.modal) refreshEntryLive(inl);
    if (!state.modal && state.opener) restoreFocus();
    if (state.recurringWait && !state.lockBusy && !state.locked && !state.retryTimer) state.retryTimer = setTimeout(function () { state.retryTimer = null; if (state.recurringWait && !state.lockBusy && runRecurring()) render(); }, 0);   // パスコードの操作が終わったら、待たせていた固定経費の計上を行う
  }
  function wireModal() {
    var open = !!state.modal;
    document.body.classList.toggle("modal-open", open);
    var bg = $("#app .app");
    if (bg) { if (open) { bg.setAttribute("aria-hidden", "true"); bg.setAttribute("inert", ""); } else { bg.removeAttribute("aria-hidden"); bg.removeAttribute("inert"); } }
    if (!open) return;
    var box = $(".modal"), title = $(".modal h2");
    if (title) { title.id = "modalTitle"; box.setAttribute("aria-labelledby", "modalTitle"); box.removeAttribute("aria-label"); }
    var target = null;
    if (state.focusName) { target = $('.modal [name="' + state.focusName + '"]'); state.focusName = null; }
    if (!target && state.modal.kind === "confirm") target = $('.modal [data-act="closeModal"]');   // 取り消せる方に、先にフォーカスを置く
    if (!target) target = $(".modal input:not([type=hidden]):not([disabled]), .modal select, .modal textarea") || $(".modal button");
    if (target) { try { target.focus(); } catch (e) { /* noop */ } }
    syncClientRow();
    var mf = $(".modal form[data-form=entry]"); if (mf) refreshEntryLive(mf);
  }
  function syncClientRow() { var s = $('.modal select[name="client"]'), r = $("#newClientRow"); if (s && r) r.hidden = s.value !== "__new"; }

  function download(name, text, mime) {
    var blob = new Blob([text], { type: mime || "application/json" });
    var url = URL.createObjectURL(blob), a = document.createElement("a");
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }
  function stamp() { return today().replace(/-/g, ""); }
  function openModal(m) { if (!state.modal && state.pendingOpener) state.opener = state.pendingOpener; state.modal = m; render(); }
  function closeModal() { if (state.lockBusy) return; state.modal = null; state.pending = null; render(); }
  /* モーダルを閉じたら、開いたボタンにフォーカスを戻す(ボタンが消えていれば見出しへ) */
  function restoreFocus() {
    var o = state.opener; state.opener = null; if (!o) return;
    var el = null;
    if (o.act) el = $('[data-act="' + o.act + '"]' + (o.id ? '[data-id="' + o.id + '"]' : "") + (o.kind ? '[data-kind="' + o.kind + '"]' : "")) || $('[data-act="' + o.act + '"]');
    if (!el) { el = $("main h1"); if (el) el.setAttribute("tabindex", "-1"); }
    if (el) { try { el.focus(); } catch (e) { /* noop */ } }
  }
  var FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]):not([type=hidden]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
  function modalFocusables() {
    return [].slice.call(document.querySelectorAll(".modal " + FOCUSABLE.split(",").join(", .modal "))).filter(function (el) { return !el.closest("[hidden]") && window.getComputedStyle(el).display !== "none" && el.type !== "hidden"; });
  }
  function openWork(rec) { openModal({ kind: "work", rec: rec || null, title: "作業" }); }
  /* 作業・売上の記録を始める。記録画面では、すでにある入力フォームへ移動する */
  function openEntry(prefill, focusName) {
    var f = $("#entryForm");
    if (state.route === "log" && f && !state.modal) {
      var card = $("#entryCard"); if (card && card.scrollIntoView) { try { card.scrollIntoView({ block: "start" }); } catch (e) { /* noop */ } }
      var tf = f.elements[focusName || "title"]; if (tf) tf.focus();
      return;
    }
    state.focusName = focusName || "title";
    openModal({ kind: "entry", rec: null, prefill: prefill || null });
  }

  /* ---------- イベント ---------- */
  document.addEventListener("click", function (e) {
    var t = e.target.closest("[data-act]");
    if (!t) return;
    if (state.lockBusy) { e.preventDefault(); return; }            // パスコードの設定・変更・解除・削除の処理中は、他の操作を受け付けない
    var act = t.getAttribute("data-act"), ds = t.dataset, d = state.data;
    if (!t.closest(".modal")) state.pendingOpener = { act: act, id: ds.id || "", kind: ds.kind || "" };
    if (act === "bg") { if (e.target === t && !(state.modal && state.modal.noDismiss)) closeModal(); return; }
    switch (act) {
      case "go": go_(ds.go); break;
      case "reloadPage": location.reload(); break;
      case "retrySave": if (state.session && !state.conflict) { state.writeJson = D.serialize(state.data); state.writeDirty = true; state.saveFailed = false; refreshBanners(); if (!state.writing) drainWrites(); } break;
      case "lockSetup": openModal({ kind: "lockSetup", title: "パスコードロック" }); break;
      case "lockChange": openModal({ kind: "lockChange", title: "パスコードを変更" }); break;
      case "lockOff": openModal({ kind: "lockOff", title: "ロックを解除" }); break;
      case "lockNow": lockNow("manual"); break;
      case "lockCancel": state.lockDraft = null; closeModal(); break;
      case "lockRecover": state.lockMode = "rec"; state.lockErr = ""; render(); break;
      case "lockBack": state.lockMode = "pass"; state.lockErr = ""; render(); break;
      case "wipeLocked": state.pending = { type: "wipeLocked" }; openModal({ kind: "confirm", title: "全データを削除します", text: "暗号化されたデータを含め、このツールの記録・設定をすべて削除します。パスコードも復元用コードも分からない場合の最終手段です。元に戻せません。旧版(v1)のデータは削除しません。", extra: copiesCheck(), yes: "すべて削除する" }); break;
      case "recNoticeOff": state.recNoticeOff = true; refreshBanners(); break;
      case "bannerOff": state.bannerOff = true; render(); break;
      case "onbSkip": d.settings.onboardingDone = true; persist(); go_("home"); break;
      case "onbBack": state.onb.step = 1; render(); break;
      case "onbFinish": finishOnboarding(ds.go); break;
      case "openWork": openEntry(null); break;
      case "openEntry": openEntry(null); break;
      case "openRev": openEntry(null, "amount"); break;
      case "hymPrev": state.homeYm = C.addMonthsYM(state.homeYm || C.ymOf(today()), -1); render(); break;
      case "hymNext": state.homeYm = C.addMonthsYM(state.homeYm || C.ymOf(today()), 1); render(); break;
      case "clientChip": { var cf = t.closest("form"); cf.elements.client.value = ds.v; [].forEach.call(cf.querySelectorAll("[data-act=clientChip]"), function (c) { c.setAttribute("aria-pressed", String(c.getAttribute("data-v") === ds.v)); }); refreshEntryLive(cf); if (ds.v === "__new") { var nn = cf.elements.newClient; if (nn) nn.focus(); } break; }
      case "titleChip": { var tf2 = t.closest("form"); tf2.elements.title.value = ds.t; refreshEntryLive(tf2); break; }
      case "timeStep": { var sf = t.closest("form"); setEntryMinutes(sf, currentEntryMinutes(sf) + Number(ds.d)); refreshEntryLive(sf); break; }
      case "timeSet": { var tsf = t.closest("form"); setEntryMinutes(tsf, Number(ds.min)); refreshEntryLive(tsf); break; }
      case "entryCopyLast": {
        var cfm = t.closest("form"), le = lastEntry();
        if (!le) { toast("前回の記録がありません"); break; }
        var lw = le.work; cfm.elements.client.value = lw.clientId || "";
        [].forEach.call(cfm.querySelectorAll("[data-act=clientChip]"), function (c) { c.setAttribute("aria-pressed", String(c.getAttribute("data-v") === (lw.clientId || ""))); });
        cfm.elements.title.value = lw.title || ""; setEntryMinutes(cfm, lw.minutes); if (cfm.elements.type) cfm.elements.type.value = lw.type; refreshEntryLive(cfm); break;
      }
      case "editEntry": { var grp = C.entryRows(d, "2000-01-01", "2100-12-31").filter(function (r) { return r.kind === "entry" && r.entryId === ds.eid; })[0]; if (grp) openModal({ kind: "entry", rec: grp }); break; }
      case "delEntry": state.pending = { type: "delEntry", id: ds.eid }; openModal({ kind: "confirm", title: "この記録を削除します", text: "この記録の「作業時間」と「売上」の両方を削除します。元に戻せません。よろしいですか?", yes: "削除する" }); break;
      case "openExp": openModal({ kind: "exp", rec: null, title: "経費" }); break;
      case "closeModal": closeModal(); break;
      case "selDay": state.selDate = ds.date; render(); break;
      case "ymPrev": state.ym = C.addMonthsYM(state.ym, -1); if (state.route === "log") state.selDate = state.ym + "-01"; render(); break;
      case "ymNext": state.ym = C.addMonthsYM(state.ym, 1); if (state.route === "log") state.selDate = state.ym + "-01"; render(); break;
      case "logTab": state.logTab = ds.tab; render(); break;
      case "hoursChip": { var inp = $('.modal input[name="hours"]'); if (inp) inp.value = ds.h; break; }
      case "edit": {
        var list = ds.kind === "work" ? d.workLogs : ds.kind === "rev" ? d.revenues : d.expenses;
        var rec = list.filter(function (x) { return x.id === ds.id; })[0];
        if (rec) openModal({ kind: ds.kind, rec: rec, title: "編集" });
        break;
      }
      case "delRec":
        state.pending = { type: "delRec", kind: ds.kind, id: ds.id };
        openModal({ kind: "confirm", title: "この記録を削除します", text: "削除すると元に戻せません。よろしいですか?", yes: "削除する" });
        break;
      case "confirmYes": confirmYes(); break;
      case "condToggle": d.profile.mustConditions[+ds.i].active = !d.profile.mustConditions[+ds.i].active; persist(); render(); break;
      case "condDel": d.profile.mustConditions.splice(+ds.i, 1); persist(); render(); break;
      case "wtDel": if (d.settings.workTypes.length > 1) { d.settings.workTypes.splice(+ds.i, 1); persist(); render(); } else toast("種類は1つ以上必要です"); break;
      case "ecDel": d.settings.expenseCategories.splice(+ds.i, 1); persist(); render(); break;
      case "sheet": openModal({ kind: "text", title: "副業の設計書", text: sheetText() }); break;
      case "copyText": copyText(state.modal.text !== undefined ? state.modal.text : state.modal.code); break;
      case "v1Download": { var rawv1 = null; try { rawv1 = store.getItem(D.KEY1); } catch (e) { /* noop */ } if (rawv1) download("副業スタイルナビ_旧版のデータ_" + stamp() + ".json", rawv1); else toast("旧版のデータが見つかりませんでした"); break; }
      case "rawDownload": { var raw = D.getRaw(store); if (raw) download("副業スタイルナビ_保存データ_" + stamp() + ".json", raw); else toast("書き出せるデータが見つかりませんでした"); break; }
      case "freshStart": state.pending = { type: "fresh" }; openModal({ kind: "confirm", title: "新しく始めます", text: "今保存されているデータは、ブラウザ内に控えとして残しますが、このツールには表示されなくなります。先に「データを書き出す」を行っておくことをおすすめします。", yes: "新しく始める" }); break;
      case "backup": d.meta.lastBackupAt = new Date().toISOString(); persist(); download("副業スタイルナビ_バックアップ_" + stamp() + ".json", D.exportBackup(d)); toast("バックアップを保存しました。ファイルをなくさない場所に置いてください"); if (!state.modal) render(); break;
      case "csv": { var k = ds.k; var txt = k === "work" ? D.csvWorkLogs(d) : k === "rev" ? D.csvRevenues(d) : D.csvExpenses(d); download("副業スタイルナビ_" + (k === "work" ? "作業記録" : k === "rev" ? "売上記録" : "経費記録") + "_" + stamp() + ".csv", txt, "text/csv"); break; }
      case "legacySave": download("副業スタイルナビ_旧版の記録_" + stamp() + ".json", JSON.stringify(d.legacy.v1.raw)); break;
      case "restoreYes": restoreYes(); break;
      case "openClient": { var cr = ds.id ? d.clients.filter(function (x) { return x.id === ds.id; })[0] : null; openModal({ kind: "client", rec: cr || null, title: "取引先" }); break; }
      case "delClient": {
        var used = d.revenues.concat(d.workLogs).some(function (x) { return x.clientId === ds.id; });
        if (used) { formErr("この取引先には記録があるため削除できません。「アーカイブする」にチェックして保存してください。"); break; }
        state.pending = { type: "delClient", id: ds.id }; openModal({ kind: "confirm", title: "この取引先を削除します", text: "削除すると元に戻せません。よろしいですか?", yes: "削除する" }); break;
      }
      case "diagPick": { var ds0 = diagState(); var cur = ds0.picked || G.diagnose(d, ds0.answers, C.ymOf(today())).ranked.filter(function (x) { return x.suggested; }).map(function (x) { return x.key; }); var ix = cur.indexOf(ds.key); if (ix >= 0) cur.splice(ix, 1); else cur.push(ds.key); ds0.picked = cur; saveDiag(); render(); break; }
      case "diagAdd": { var ds1 = diagState(); var itm = G.GUIDE[ds.key]; actionFromIssue(ds.key, ds1.edits[ds.key] !== undefined ? ds1.edits[ds.key] : itm.first); break; }
      case "simTab": simState().tab = ds.tab; render(); break;
      case "simFromActual": simFromActual(); break;
      case "simSave": simSave(); break;
      case "simLoad": { var sx = d.simulations.filter(function (x) { return x.id === ds.id; })[0]; if (sx) { state.sim = { tab: sx.mode, before: D.clone(sx.before), after: D.clone(sx.after), plan: D.clone(sx.plan || {}), name: "" }; render(); } break; }
      case "simDel": state.pending = { type: "delSim", id: ds.id }; openModal({ kind: "confirm", title: "この試算を削除します", text: "削除しても、実績の記録には影響しません。", yes: "削除する" }); break;
      case "simToAction": openModal({ kind: "action", rec: null, title: "行動", prefill: { action: simSummaryText() + "。実現するために最初にやることを決める", status: "未着手", source: { type: "simulation", id: "" } } }); break;
      case "openAction": { var ar = ds.id ? d.actions.filter(function (x) { return x.id === ds.id; })[0] : null; openModal({ kind: "action", rec: ar || null, title: "行動" }); break; }
      case "actFocus": d.actions.forEach(function (a) { a.isFocus = a.id === ds.id; if (a.id === ds.id && a.status === "未着手") a.status = "進行中"; }); if (persist()) toast("優先中にしました"); render(); break;
      case "actDone": { var ad = d.actions.filter(function (x) { return x.id === ds.id; })[0]; if (ad) openModal({ kind: "action", rec: Object.assign({}, ad, { status: "完了", isFocus: false }), title: "行動", fromDone: true }); break; }
      case "actReopen": { var ao = d.actions.filter(function (x) { return x.id === ds.id; })[0]; if (ao) { ao.status = "進行中"; ao.doneOn = null; persist(); render(); } break; }
      case "openEff": { var er = ds.id ? d.efficiency.filter(function (x) { return x.id === ds.id; })[0] : null; openModal({ kind: "eff", draft: effDraftFrom(er), title: "効率化" }); break; }
      case "effAddStep": { var ef = collectEff($(".modal form[data-form=eff]")); delete ef._err; ef.steps.push({}); state.modal.draft = ef; state.focusName = "s" + (ef.steps.length - 1) + "_name"; render(); break; }
      case "effDelStep": { var eg = collectEff($(".modal form[data-form=eff]")); delete eg._err; if (eg.steps.length > 1) eg.steps.splice(+ds.i, 1); state.modal.draft = eg; render(); break; }
      case "effToAction": {
        var ex = d.efficiency.filter(function (x) { return x.id === ds.id; })[0]; if (!ex) break;
        var et = C.efficiencySummary(ex.steps, ex.monthlyCount);
        openModal({ kind: "action", rec: null, title: "行動", prefill: { action: "「" + ex.jobTitle + "」の作業時間を、1件あたり " + C.duration(et.savedByTarget) + " 短縮する", purposeGoal: "grow", chapter: 5, status: "未着手", source: { type: "efficiency", id: ex.id } } }); break;
      }
      case "delEff": state.pending = { type: "delEff", id: ds.id }; openModal({ kind: "confirm", title: "この記録を削除します", text: "削除すると元に戻せません。よろしいですか?", yes: "削除する" }); break;
      case "openSkill": { var sr = ds.id ? d.skills.filter(function (x) { return x.id === ds.id; })[0] : null; openModal({ kind: "skill", rec: sr || null, title: "棚卸し" }); break; }
      case "skillFromLearned": openModal({ kind: "skill", rec: null, title: "棚卸し", prefill: { name: ds.t, category: "知識" } }); break;
      case "skillToIdea": { var dr = D.skillToIdeaDraft(d, ds.id); if (dr) openModal({ kind: "idea", rec: null, title: "新しい仕事", prefill: dr }); break; }
      case "delSkill": state.pending = { type: "delSkill", id: ds.id }; openModal({ kind: "confirm", title: "この項目を削除します", text: "削除すると元に戻せません。よろしいですか?", yes: "削除する" }); break;
      case "openIdea": { var ir = ds.id ? d.ideas.filter(function (x) { return x.id === ds.id; })[0] : null; openModal({ kind: "idea", rec: ir || null, title: "新しい仕事" }); break; }
      case "ideaToClient": { var rs = D.ideaToClient(d, ds.id); if (rs.ok) { if (persist()) toast(rs.created ? "取引先に引き継ぎました(売上はまだ記録されていません)" : "引き継ぎ済みです"); render(); } break; }
      case "ideaRevenue": { var iv = d.ideas.filter(function (x) { return x.id === ds.id; })[0]; if (iv) { state.focusName = "amount"; openModal({ kind: "entry", rec: null, prefill: { clientId: iv.convertedClientId, title: iv.title } }); } break; }
      case "delIdea": state.pending = { type: "delIdea", id: ds.id }; openModal({ kind: "confirm", title: "この仕事の記録を削除します", text: "削除すると元に戻せません。取引先や売上の記録は消えません。", yes: "削除する" }); break;
      case "ideaToAction": {
        var iform = $(".modal form[data-form=idea]"), ir2 = readIdeaForm(iform);
        if (ir2.err || !ir2.rec.title) { formErr(ir2.err || "先に、新しく取り組みたい仕事を入力してください"); break; }
        var iold = state.modal.rec, ipre = state.modal.prefill || {};
        var isaved = Object.assign({}, ipre, iold || {}, ir2.rec, { id: iold ? iold.id : D.uid("i") }); upsert(d.ideas, isaved); persist();
        openModal({ kind: "action", rec: null, title: "行動", prefill: { action: ir2.rec.nextStep || "「" + ir2.rec.title + "」の次の一歩を決める", purposeGoal: "grow", chapter: 7, status: "未着手", source: { type: "idea", id: isaved.id } } }); break;
      }
      case "revStart": startReview(ds.kind, ds.from, ds.to); break;
      case "revCustom": { var rf = $("#revFrom").value, rt = $("#revTo").value; if (!C.isValidDate(rf) || !C.isValidDate(rt) || rf > rt) { toast("期間を正しく入力してください"); break; } startReview("任意", rf, rt); break; }
      case "revOpen": { var rv = d.reviews.filter(function (x) { return x.id === ds.id; })[0]; if (rv) { state.rev = D.clone(rv); while (state.rev.nextActions && state.rev.nextActions.length < 3) state.rev.nextActions.push({ text: "", add: true, actionId: null }); render(); window.scrollTo(0, 0); } break; }
      case "revCancel": state.rev = null; render(); break;
      case "revDelete": state.pending = { type: "delReview", id: ds.id }; openModal({ kind: "confirm", title: "この振り返りを削除します", text: "削除すると元に戻せません。行動計画に登録済みの行動は消えません。", yes: "削除する" }); break;
      case "openRecurring": { var rr = ds.id ? d.recurringExpenses.filter(function (x) { return x.id === ds.id; })[0] : null; openModal({ kind: "recurring", rec: rr || null }); break; }
      case "recAmount": case "recStop": case "recResume": { var r3 = d.recurringExpenses.filter(function (x) { return x.id === ds.id; })[0]; if (r3) openModal({ kind: act, rec: r3 }); break; }
      case "recDelete": state.pending = { type: "delRecurring", id: ds.id }; openModal({ kind: "confirm", title: "この固定経費の設定を削除します", text: "これまでに計上した経費の記録は残ります。以後、この固定経費は自動計上されません。", yes: "削除する" }); break;
      case "openReport": state.ym = ds.ym; go_("report"); break;
      case "delAction": state.pending = { type: "delAction", id: ds.id }; openModal({ kind: "confirm", title: "この行動を削除します", text: "削除すると元に戻せません。よろしいですか?", yes: "削除する" }); break;
      case "wipe":
        state.pending = { type: "wipe" };
        openModal({ kind: "confirm", title: "全データを削除します", text: "このツールの記録・設定をすべて削除します。元に戻せません。先にバックアップを保存することをおすすめします。旧版(v1)のデータは削除しません。", extra: copiesCheck(), yes: "すべて削除する" });
        break;
    }
  });

  function confirmYes() {
    var p = state.pending, d = state.data;
    if (!p) return closeModal();
    if (p.type === "delRec") {
      var key = p.kind === "work" ? "workLogs" : p.kind === "rev" ? "revenues" : "expenses";
      if (key === "expenses") D.deleteExpense(d, p.id); else d[key] = d[key].filter(function (x) { return x.id !== p.id; });
      state.pending = null; state.modal = null; if (persist()) toast("削除しました"); render();
    } else if (p.type === "delRecurring") {
      D.deleteRecurring(d, p.id); state.pending = null; state.modal = null; if (persist()) toast("固定経費を削除しました(計上済みの経費は残ります)"); render();
    } else if (p.type === "delClient") {
      d.clients = d.clients.filter(function (x) { return x.id !== p.id; }); state.pending = null; state.modal = null; if (persist()) toast("削除しました"); render();
    } else if (p.type === "delAction") {
      d.actions = d.actions.filter(function (x) { return x.id !== p.id; }); state.pending = null; state.modal = null; if (persist()) toast("削除しました"); render();
    } else if (p.type === "delEff" || p.type === "delSkill" || p.type === "delIdea") {
      var kk = p.type === "delEff" ? "efficiency" : p.type === "delSkill" ? "skills" : "ideas";
      d[kk] = d[kk].filter(function (x) { return x.id !== p.id; }); state.pending = null; state.modal = null; if (persist()) toast("削除しました"); render();
    } else if (p.type === "fresh") {
      if (!archiveRaw()) { toast("控えを残せなかったため、中止しました。先に「データを書き出す」を行ってください"); return; }
      state.data = D.blankData(); state.readOnly = false; state.source = "new"; state.loadErrors = []; state.pending = null; state.modal = null; state.onb = { step: 1, form: {} };
      if (persist()) toast("新しく始めます"); go_("home");
    } else if (p.type === "delEntry") {
      var rs = transact(function () { return D.deleteEntry(d, p.id); });
      state.pending = null; state.modal = null; if (rs.ok) toast("削除しました"); render();
    } else if (p.type === "delReview") {
      d.reviews = d.reviews.filter(function (x) { return x.id !== p.id; }); state.rev = null; state.pending = null; state.modal = null; if (persist()) toast("削除しました"); render();
    } else if (p.type === "delSim") {
      d.simulations = d.simulations.filter(function (x) { return x.id !== p.id; }); state.pending = null; state.modal = null; if (persist()) toast("削除しました"); render();
    } else if (p.type === "wipe" || p.type === "wipeLocked") {
      // 旧版(v1)のデータは、削除しない(読み取り専用のまま残す)
      var delCopies = !!($(".modal input[name=delcopies]") && $(".modal input[name=delcopies]").checked);
      var doWipe = function () {
        // 削除の直前に、別のタブが保存データを変えていないか確認する(別のタブの新しいデータを、消さない)
        if (storageConflict()) { state.lockBusy = false; state.pending = null; state.modal = null; markConflict(); render(); toast(saveErrorText("Conflict")); return; }
        // 先に、保存データを本当に削除できるか確かめる。削除できなければ、削除したと表示しない
        if (!D.clearAll(store)) { state.lockBusy = false; state.pending = null; state.modal = null; render(); toast("全データを削除できませんでした。このブラウザでは、保存データの削除が制限されている可能性があります。"); return; }
        state.knownRaw = null;
        var removed = 0; if (delCopies) D.copyKeys(store).forEach(function (k) { try { store.removeItem(k); removed++; } catch (e) { /* noop */ } });
        state.session = null; state.envelope = null; state.lockOn = false; state.locked = false; state.lockErr = ""; state.writeDirty = false; state.writeJson = null; state.readOnly = false; state.saveFailed = !storage; state.pendingToast = null; state.lockBusy = false;
        try { store.removeItem(LOCKPREF); } catch (e) { /* noop */ }
        state.data = D.blankData(); state.lastGood = D.clone(state.data); state.pending = null; state.modal = null; state.source = "new"; state.onb = { step: 1, form: {} };
        if (persist()) toast("全データを削除しました" + (removed ? "(控え" + removed + "件も削除)" : "")); go_("home");
      };
      state.lockBusy = true;                                   // 削除が終わるまで、他の操作を受け付けない
      if (state.session) whenSaved(doWipe); else doWipe();
    }
  }
  function restoreYes() {
    var res = state.modal && state.modal.result;
    if (!res) return closeModal();
    if (state.session && (state.writing || state.writeDirty)) {          // 保存の最中は、終わるのを待ってから始める
      state.lockBusy = true; whenSaved(function () { state.lockBusy = false; restoreYes(); }); return;
    }
    if (state.session && (state.saveFailed || state.conflict)) {          // 保存できていない変更がある間は、復元しない(その変更と、未保存の警告を守る)
      state.modal.error = state.conflict ? saveErrorText("Conflict") : "保存できていない変更があります。復元の前に、「もう一度保存する」か、現在のデータのバックアップ保存を行ってください。"; render(); return;
    }
    if (state.readOnly && !archiveRaw()) { state.modal.error = "控えを残せなかったため、復元を中止しました。先に「データを書き出す」を行ってください。"; render(); return; }
    var prevRO = state.readOnly, before = state.data, beforeGood = state.lastGood, prevSource = state.source, prevErrors = state.loadErrors;
    var cand = D.applyRestore(before, res); cand.settings.onboardingDone = true;
    state.data = cand; state.readOnly = false;
    var fail = function (msg) {          // 復元を保存できなかった:復元前のデータに戻す(復元前のデータを失わない)
      state.data = before; state.lastGood = beforeGood; state.readOnly = prevRO; state.source = prevSource; state.loadErrors = prevErrors;
      state.saveFailed = false; state.saveError = null; state.writeDirty = false; state.writeJson = null; state.pendingToast = null; state.lockBusy = false;
      state.modal = { kind: "restore", title: "復元", result: res, error: msg || "保存できなかったため、復元していません。現在のデータは変更されていません。先に、現在のデータのバックアップを保存してください。" };
      render();
    };
    if (!persist({ keepView: true })) { fail(); return; }       // 保存できなかった(persistが、画面のデータを元に戻している)
    var finish = function () {
      state.modal = null; state.source = "v2"; state.loadErrors = [];
      runRecurring(); toast(res.kind === "v1" ? "旧版の記録を追加しました" : "復元しました"); go_("home");
    };
    if (!state.session) { finish(); return; }
    state.lockBusy = true;                                       // 暗号化した保存が完了するまで、他の操作を受け付けず、完了を確認してから終える
    whenSaved(function () { state.lockBusy = false; if (state.saveFailed || state.conflict) fail(state.conflict ? saveErrorText("Conflict") : undefined); else finish(); });
  }
  function copyText(text) {
    if (!text) { toast("コピーする内容がありません"); return; }
    var done_ = function (ok) { toast(ok ? "コピーしました" : "コピーできませんでした。文章を選択してコピーしてください"); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(function () { done_(true); }, function () { fallbackCopy(text, done_); });
    else fallbackCopy(text, done_);
  }
  function fallbackCopy(text, cb) {
    var ta = document.createElement("textarea"); ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0"; document.body.appendChild(ta); ta.select();
    var ok = false; try { ok = document.execCommand("copy"); } catch (e) { ok = false; } ta.remove(); cb(ok);
  }

  document.addEventListener("submit", function (e) {
    var f = e.target.closest("form[data-form]");
    if (!f) return;
    e.preventDefault();
    if (state.lockBusy) return;
    var k = f.getAttribute("data-form"), d = state.data;
    if (k === "unlock") submitUnlock(f);
    else if (k === "unlockRec") submitUnlockRec(f);
    else if (k === "lockSetup") submitLockSetup(f);
    else if (k === "lockCode") submitLockCode(f);
    else if (k === "lockChange") submitLockChange(f);
    else if (k === "lockOff") submitLockOff(f);
    else if (k === "onb") submitOnboarding(f);
    else if (k === "entry") saveEntryForm(f);
    else if (k === "recurring") saveRecurring(f);
    else if (k === "recAmount") saveRecAmount(f);
    else if (k === "recStop") saveRecStop(f);
    else if (k === "recResume") saveRecResume(f);
    else if (k === "work") saveWork(f);
    else if (k === "rev") saveRev(f);
    else if (k === "exp") saveExp(f);
    else if (k === "client") saveClient(f);
    else if (k === "action") saveAction(f);
    else if (k === "eff") saveEff(f);
    else if (k === "skill") saveSkill(f);
    else if (k === "idea") saveIdea(f);
    else if (k === "review") saveReview(f);
    else if (k === "cond") {
      var text = f.elements.text.value.trim(), lt = f.elements.limitType.value, lv = numFrom(f.elements.limitValue.value), err = "";
      if (!text) err = "条件を入力してください";
      else if (lt !== "none" && (!isNum(lv) || lv < 0)) err = "上限の値を数字で入力してください";
      if (err) { $("#condErr").textContent = err; return; }
      d.profile.mustConditions.push({ id: D.uid("m"), text: text, active: true, limitType: lt, limitValue: lt === "none" ? null : lv });
      persist(); render();
    } else if (k === "wt") {
      var n = f.elements.name.value.trim(); if (!n) return;
      if (d.settings.workTypes.some(function (t) { return t.name === n; })) { toast("同じ名前の種類があります"); return; }
      d.settings.workTypes.push({ name: n, goal: "earn", actual: false }); persist(); render();
    } else if (k === "ec") {
      var c = f.elements.name.value.trim(); if (!c) return;
      if (d.settings.expenseCategories.indexOf(c) < 0) d.settings.expenseCategories.push(c); persist(); render();
    }
  });

  document.addEventListener("change", function (e) {
    var el = e.target, d = state.data;
    if (state.lockBusy) { e.preventDefault(); return; }
    if (el.getAttribute && el.getAttribute("data-lockmin")) { setLockMinutes(Number(el.value)); state.lastActive = Date.now(); toast("自動ロックの設定を変えました"); return; }
    var ef = el.closest && el.closest("form[data-form=entry]");
    if (ef) { refreshEntryLive(ef); return; }
    if (el.id === "restoreFile") {
      var file = el.files && el.files[0]; el.value = "";
      if (!file) return;
      if (file.size > D.LIMITS.maxFileChars) { toast("ファイルが大きすぎるため、読み込めません(上限 5MB)"); return; }
      var rd = new FileReader();
      rd.onload = function () {
        var res = D.parseBackup(String(rd.result));
        if (!res.ok) { toast("復元できませんでした:" + res.errors[0]); return; }
        openModal({ kind: "restore", title: "復元", result: res });
      };
      rd.onerror = function () { toast("ファイルを読み込めませんでした"); };
      rd.readAsText(file);
      return;
    }
    if (el.name && el.name.indexOf("dq_") === 0) { var dsx = diagState(); dsx.answers[el.name.slice(3)] = Number(el.value); saveDiag(); render(); return; }
    if (el.dataset.diagedit) { var dsy = diagState(); dsy.edits[el.dataset.diagedit] = el.value.trim(); saveDiag(); toast("保存しました"); return; }
    if (el.dataset.reportnote) { saveReportNote(el); return; }
    if (el.dataset.simplan) { simPlanSet(el); return; }
    if (el.dataset.revdate && state.rev) { state.rev = collectReview($("#revForm")); render(); return; }
    if (el.dataset.actChange === "client") { syncClientRow(); return; }
    if (el.dataset.actChange === "type") {
      var td = typeDef(el.value), gs = $('.modal select[name="goal"]'); if (td && gs) gs.value = td.goal; return;
    }
    if (el.dataset.wt !== undefined) {
      var t = d.settings.workTypes[+el.dataset.wt];
      if (el.dataset.f === "actual") t.actual = el.checked; else t.goal = el.value;
      if (persist()) toast("保存しました"); return;
    }
    if (el.dataset.bind) {
      var type = el.dataset.type, v = el.value, val;
      if (type === "text") val = v.trim();
      else {
        var n = numFrom(v);
        if (v.trim() === "") val = null;
        else if (!isNum(n) || n < 0) { el.setAttribute("aria-invalid", "true"); toast("数字で入力してください"); return; }
        else {
          val = type === "hours" ? C.hoursToMinutes(n) : Math.round(n);
          if ((type === "hours" && val > D.LIMITS.maxMinutes) || (type !== "hours" && val > D.LIMITS.maxAmount)) { el.setAttribute("aria-invalid", "true"); toast("大きすぎる値です(" + (type === "hours" ? Math.floor(D.LIMITS.maxMinutes / 60) + "時間" : D.LIMITS.maxAmount.toLocaleString("ja-JP") + "円") + "以下)"); return; }
        }
      }
      el.removeAttribute("aria-invalid");
      setPath(d, el.dataset.bind, val); if (persist()) toast("保存しました");
    }
  });

  function simPlanSet(el) {
    var parts = el.dataset.simplan.split("."), s = simState();
    s.plan[parts[0]] = Object.assign({}, s.plan[parts[0]]); s.plan[parts[0]][parts[1]] = el.value;
    var out = $("#simResult"); if (out) out.innerHTML = simResultHTML();
  }
  document.addEventListener("input", function (e) {
    var el = e.target;
    var ef = el.closest && el.closest("form[data-form=entry]");
    if (ef) { refreshEntryLive(ef); return; }
    if (el.dataset && el.dataset.sim) {
      var parts = el.dataset.sim.split("."); simState()[parts[0]][parts[1]] = el.value;
      var out = $("#simResult"); if (out) out.innerHTML = simResultHTML();
    } else if (el.dataset && el.dataset.simplan) simPlanSet(el);
    else if (el.id === "simName") simState().name = el.value;
  });
  document.addEventListener("keydown", function (e) {
    if (!state.modal) return;
    if (e.key === "Escape") { if (!state.modal.noDismiss && !state.lockBusy) closeModal(); return; }
    if (e.key !== "Tab") return;
    var list = modalFocusables(); if (!list.length) return;
    var first = list[0], last = list[list.length - 1], cur = document.activeElement;
    if (!$(".modal").contains(cur)) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && cur === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && cur === last) { e.preventDefault(); first.focus(); }
  });
  window.addEventListener("hashchange", function () {
    if (state.lockBusy) { if (location.hash.slice(1) !== state.route) location.hash = state.route; return; }       // パスコードの操作中は、画面を切り替えない
    routeFromHash(); render();
  });
  window.addEventListener("storage", function (e) { if ((e.key === D.KEY2 || e.key === null) && storageConflict()) markConflict(); });

  /* ---------- 起動 ---------- */
  routeFromHash();
  if (!state.locked) { D.syncClients(state.data); runRecurring(); }
  window.addEventListener("focus", function () {
    if (state.readOnly || state.locked || !state.data.settings.onboardingDone) return;
    if (!(state.recurringRetry || (state.lastRunDate && state.lastRunDate !== today()))) return;
    var editing = !!state.modal || inlineDirty();
    if (runRecurring()) { if (editing) refreshBanners(); else render(); }     // 入力の途中では、画面を作り直さない(入力内容が消えるため)
  });
  /* 入力の途中か(テキスト・日付・選択・チェックのどれかが、初期状態から変わっている) */
  function inlineDirty() {
    return [].some.call(document.querySelectorAll("#app input:not([type=hidden]):not([type=file]), #app textarea, #app select"), function (el) {
      if (el.type === "checkbox" || el.type === "radio") return el.checked !== el.defaultChecked;
      if (el.tagName === "SELECT") return [].some.call(el.options, function (o) { return o.selected !== o.defaultSelected; });
      return el.value !== el.defaultValue;
    });
  }
  if (state.source === "migrated" && !state.readOnly) { state.data.settings.onboardingDone = true; persist(); }
  render();

  window.NAVI.__test = { state: state, render: render, idleCheck: idleCheck, whenSaved: whenSaved, lockNow: lockNow };
})();
