/* データの保存・検証・バックアップ・旧版(v1)からの移行。
   - v1のキーは読み取り専用(書き換え・削除をしない)。
   - 入力内容は端末の外に送信しない。 */
(function (root) {
  "use strict";
  var NAVI = (root.NAVI = root.NAVI || {});
  var C = function () { return NAVI.calc; };

  var APP = "fukugyo-style-navi";
  var SCHEMA = 3;
  var KEY2 = "find-style-navi-v2";
  var KEY1 = "find-hajime-navi-v1";

  var isNum = function (v) { return typeof v === "number" && isFinite(v); };
  var isObj = function (v) { return v !== null && typeof v === "object" && !Array.isArray(v); };
  var isStr = function (v) { return typeof v === "string"; };
  function uid(p) { return (p || "x") + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function nowISO() { return new Date().toISOString(); }

  var ARRAYS = ["clients", "jobs", "workLogs", "revenues", "expenses", "skills", "ideas", "simulations", "efficiency", "actions", "reviews", "recurringExpenses", "recurringSkips"];

  function blankData() {
    var t = nowISO();
    return {
      app: APP, schemaVersion: SCHEMA,
      meta: { createdAt: t, updatedAt: t, migratedFromV1: null, lastBackupAt: null },
      settings: {
        onboardingDone: false,
        workTypes: clone(NAVI.DEFAULT_WORK_TYPES),
        expenseCategories: NAVI.DEFAULT_EXPENSE_CATEGORIES.slice()
      },
      profile: {
        currentSideJob: "", experience: "", improveNote: "",
        targetMonthlySales: null, minMonthlySales: null, availableMinutesPerMonth: null,
        valuedConditions: "", wishFuture: "",
        axes: { time: "", money: "", speed: "", skill: "", workRelation: "", people: "", purpose: "", future: "" },
        mustConditions: [],
        intro: { what: "", can: "", helps: "" },
        showcase: ["", "", ""],
        goalTargetMinutes: { earn: null, grow: null, future: null }
      },
      baseline: null,
      clients: [], jobs: [], workLogs: [], revenues: [], expenses: [], skills: [], ideas: [],
      simulations: [], efficiency: [], actions: [], reviews: [], recurringExpenses: [], recurringSkips: [],
      diagnosis: null,
      legacy: null
    };
  }

  /* ---------- 共通の検証ルール ----------
     画面の入力・バックアップ復元・旧版からの移行の、すべてで同じルールを使う。
     各関数は、エラーメッセージの配列を返す(空なら問題なし)。 */
  var LIMITS = {
    maxAmount: 1000000000,            // 1回の金額の上限(円)
    maxMinutes: 60 * 24 * 31,         // 1件の作業時間の上限(分。31日分)
    maxText: 5000,                    // 1つの文字列の上限(文字数)
    maxRecords: 200000,               // 1種類の記録の上限(件)
    maxFileChars: 5 * 1024 * 1024,    // 復元できるファイルの上限(文字数)
    dateMin: "2000-01-01", dateMax: "2100-12-31"
  };
  var GOAL_KEYS = ["earn", "grow", "future"];
  var ID_RE = /^[A-Za-z0-9_-]{1,100}$/;     // 属性に出力しても安全な文字だけ
  function idOk(v) { return isStr(v) && ID_RE.test(v); }
  function optId(v) { return v === undefined || v === null || idOk(v); }
  var YM_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
  function dateOk(s) { return C().isValidDate(s) && s >= LIMITS.dateMin && s <= LIMITS.dateMax; }
  function optStr(v) { return v === undefined || v === null || (isStr(v) && v.length <= LIMITS.maxText); }
  function optDate(v) { return v === undefined || v === null || v === "" || dateOk(v); }
  function optNum(v) { return v === undefined || v === null || (isNum(v) && v >= 0 && v <= 1e12); }
  function optAmount(v) { return v === undefined || v === null || (isNum(v) && v >= 0 && v <= LIMITS.maxAmount); }
  function optMinutes(v) { return v === undefined || v === null || (isNum(v) && v >= 0 && v <= LIMITS.maxMinutes); }
  function intIn(v, lo, hi) { return isNum(v) && Math.floor(v) === v && v >= lo && v <= hi; }
  function textsOk(r, keys) { return keys.every(function (k) { return optStr(r[k]); }); }

  var rules = {
    workLog: function (r) {
      var e = [];
      if (!isObj(r)) return ["形式が正しくありません"];
      if (!idOk(r.id)) e.push("IDが正しくありません");
      if (!dateOk(r.date)) e.push("日付が正しくありません");
      if (!intIn(r.minutes, 1, LIMITS.maxMinutes)) e.push("作業時間が正しくありません");
      if (!isStr(r.type) || !r.type) e.push("作業の種類が正しくありません");
      if (!textsOk(r, ["title", "memo"])) e.push("文字の項目が正しくありません");
      if (r.goal !== undefined && r.goal !== null && r.goal !== "" && GOAL_KEYS.indexOf(r.goal) < 0) e.push("作業の目的が正しくありません");
      if (!optId(r.clientId) || !optId(r.jobId) || !optId(r.entryId)) e.push("取引先・依頼・記録のIDが正しくありません");
      if (r.granularity !== undefined && ["entry", "week", "month"].indexOf(r.granularity) < 0) e.push("入力の単位が正しくありません");
      if (r.actual !== undefined && typeof r.actual !== "boolean") e.push("実作業の指定が正しくありません");
      return e;
    },
    revenue: function (r) {
      var e = [];
      if (!isObj(r)) return ["形式が正しくありません"];
      if (!idOk(r.id)) e.push("IDが正しくありません");
      if (!dateOk(r.date)) e.push("日付が正しくありません");
      if (!intIn(r.amount, 0, LIMITS.maxAmount)) e.push("金額が正しくありません");
      // 請求・入金の項目は画面から外した。以前のデータやバックアップに入っている値は、そのまま受け入れて保持する
      if (r.paymentStatus !== undefined && NAVI.PAYMENT_STATUSES.indexOf(r.paymentStatus) < 0) e.push("入金状況が正しくありません");
      if (!optDate(r.paidOn) || !optDate(r.dueOn)) e.push("入金日・入金予定日が正しくありません");
      if (!textsOk(r, ["title", "memo"])) e.push("文字の項目が正しくありません");
      if (!optId(r.clientId) || !optId(r.jobId) || !optId(r.entryId)) e.push("取引先・依頼・記録のIDが正しくありません");
      return e;
    },
    expense: function (r) {
      var e = [];
      if (!isObj(r)) return ["形式が正しくありません"];
      if (!optId(r.recurringId)) e.push("固定経費のIDが正しくありません");
      if (r.ym !== undefined && r.ym !== null && !YM_RE.test(r.ym)) e.push("計上月が正しくありません");
      if (r.auto !== undefined && typeof r.auto !== "boolean") e.push("自動計上の指定が正しくありません");
      if (!idOk(r.id)) e.push("IDが正しくありません");
      if (!dateOk(r.date)) e.push("日付が正しくありません");
      if (!intIn(r.amount, 0, LIMITS.maxAmount)) e.push("金額が正しくありません");
      if (!textsOk(r, ["title", "category", "memo"])) e.push("文字の項目が正しくありません");
      return e;
    },
    client: function (r) {
      var e = [];
      if (!isObj(r)) return ["形式が正しくありません"];
      if (!idOk(r.id)) e.push("IDが正しくありません");
      if (!isStr(r.name) || r.name.length > LIMITS.maxText) e.push("名前が正しくありません");
      ["unitPrice", "expectedMonthlySales"].forEach(function (k) { if (!optAmount(r[k])) e.push(k + " が正しくありません"); });
      if (!optNum(r.monthlyVolume) || (r.monthlyVolume != null && r.monthlyVolume > 1e6)) e.push("monthlyVolume が正しくありません");
      if (!textsOk(r, ["workDesc", "startedOn", "contractType", "kind", "unitType", "outlook", "learned", "channel", "valueNote", "keepReason", "memo", "sourceType"])) e.push("文字の項目が正しくありません");
      if (r.auto !== undefined && !isObj(r.auto)) e.push("自動入力の情報が正しくありません");
      return e;
    },
    simulation: function (r) {
      var e = [];
      if (!isObj(r)) return ["形式が正しくありません"];
      if (!idOk(r.id)) e.push("IDが正しくありません");
      if (!isStr(r.name) || r.name.length > 200) e.push("名前が正しくありません");
      if (["single", "plan"].indexOf(r.mode) < 0) e.push("種類が正しくありません");
      ["before", "after", "plan"].forEach(function (k) { if (r[k] !== undefined && !isObj(r[k])) e.push(k + " の形式が正しくありません"); });
      return e;
    },
    action: function (r) {
      var e = [];
      if (!isObj(r)) return ["形式が正しくありません"];
      if (!textsOk(r, ["issue", "purposeGoal", "priority", "jobTitle", "goalState", "result", "next"])) e.push("文字の項目が正しくありません");
      if (r.chapter !== undefined && r.chapter !== null && !intIn(r.chapter, 1, 9)) e.push("章の指定が正しくありません");
      if (!optId(r.clientId)) e.push("取引先のIDが正しくありません");
      if (!idOk(r.id)) e.push("IDが正しくありません");
      if (NAVI.ACTION_STATUSES.indexOf(r.status) < 0) e.push("状態が正しくありません");
      if (!isStr(r.action)) e.push("内容が正しくありません");
      if (!optDate(r.startOn) || !optDate(r.dueOn) || !optDate(r.doneOn)) e.push("日付が正しくありません");
      return e;
    },
    idea: function (r) {
      var e = [];
      if (!isObj(r)) return ["形式が正しくありません"];
      if (!textsOk(r, ["title", "origin", "channel", "customer", "painPoint", "service", "usesSkills", "gaps", "howToFill", "recurring", "scope", "responsibility", "nextStep"])) e.push("文字の項目が正しくありません");
      if (!optAmount(r.cost) || !optAmount(r.expectedFee) || !optMinutes(r.hours)) e.push("数値の項目が正しくありません");
      if (!optId(r.convertedClientId) || !optId(r.skillSourceId)) e.push("関連のIDが正しくありません");
      if (!idOk(r.id)) e.push("IDが正しくありません");
      if (NAVI.IDEA_STATUSES.indexOf(r.status) < 0) e.push("状態が正しくありません");
      return e;
    },
    efficiency: function (r) {
      var e = [];
      if (!isObj(r)) return ["形式が正しくありません"];
      if (!textsOk(r, ["jobTitle", "problem", "quality", "qualityNote", "insight"])) e.push("文字の項目が正しくありません");
      if (!optNum(r.monthlyCount) || !optAmount(r.fee) || !optId(r.clientId)) e.push("数値・IDの項目が正しくありません");
      if (!idOk(r.id)) e.push("IDが正しくありません");
      if (!Array.isArray(r.steps)) { e.push("工程が正しくありません"); return e; }
      r.steps.forEach(function (st) {
        if (!isObj(st)) { e.push("工程が正しくありません"); return; }
        ["beforeMin", "targetMin", "actualMin"].forEach(function (k) { if (st[k] != null && (!isNum(st[k]) || st[k] < 0 || st[k] > LIMITS.maxMinutes)) e.push("工程の時間が正しくありません"); });
      });
      return e;
    },
    review: function (r) {
      var e = [];
      if (!isObj(r)) return ["形式が正しくありません"];
      if (!idOk(r.id)) e.push("IDが正しくありません");
      if (r.answers !== undefined && (!isObj(r.answers) || !Object.keys(r.answers).every(function (k) { return optStr(r.answers[k]); }))) e.push("回答の形式が正しくありません");
      if (r.nextActions !== undefined && (!Array.isArray(r.nextActions) || r.nextActions.length > 20 || !r.nextActions.every(function (n) { return isObj(n) && optStr(n.text) && optId(n.actionId); }))) e.push("次の行動の形式が正しくありません");
      if (r.snapshot !== undefined && r.snapshot !== null && !isObj(r.snapshot)) e.push("集計の控えの形式が正しくありません");
      if (NAVI.REVIEW_KINDS.indexOf(r.kind) < 0 || !dateOk(r.from) || !dateOk(r.to) || r.from > r.to) e.push("種類・期間が正しくありません");
      if (r.decision && NAVI.DECISIONS.indexOf(r.decision) < 0) e.push("判断が正しくありません");
      return e;
    },
    recurring: function (r) {
      var e = [];
      if (!isObj(r)) return ["形式が正しくありません"];
      if (!isStr(r.id) || !ID_RE.test(r.id) || r.id.length > 60) e.push("IDが正しくありません");
      if (!isStr(r.name) || !r.name.trim() || r.name.length > 100) e.push("名前が正しくありません");
      if (!isStr(r.category) || r.category.length > 100) e.push("分類が正しくありません");
      if (!intIn(r.day, 1, 31)) e.push("計上日が正しくありません");
      if (!Array.isArray(r.amounts) || !r.amounts.length || r.amounts.length > 200) e.push("金額の履歴が正しくありません");
      else {
        var prev = "";
        r.amounts.forEach(function (a) {
          if (!isObj(a) || !YM_RE.test(a.from) || !intIn(a.amount, 0, LIMITS.maxAmount) || (prev && a.from <= prev)) e.push("金額の履歴が正しくありません");
          else prev = a.from;
        });
      }
      if (!Array.isArray(r.periods) || !r.periods.length || r.periods.length > 200) e.push("計上期間が正しくありません");
      else {
        var last = "";
        r.periods.forEach(function (p, i) {
          if (!isObj(p) || !YM_RE.test(p.from) || (p.to !== null && !YM_RE.test(p.to)) || (p.to !== null && p.to < p.from) || (last && p.from <= last) || (last === null)) e.push("計上期間が正しくありません");
          else last = p.to;
        });
      }
      return e;
    },
    skip: function (r) {
      if (!isObj(r)) return ["形式が正しくありません"];
      return idOk(r.recurringId) && isStr(r.ym) && /^\d{4}-(0[1-9]|1[0-2])$/.test(r.ym) ? [] : ["固定経費の取消の形式が正しくありません"];
    },
    job: function (r) {
      var e = [];
      if (!isObj(r)) return ["形式が正しくありません"];
      if (!idOk(r.id)) e.push("IDが正しくありません");
      if (!optId(r.clientId)) e.push("取引先のIDが正しくありません");
      if (!isStr(r.title) || r.title.length > LIMITS.maxText) e.push("作業内容が正しくありません");
      if (typeof r.keepOpen !== "boolean") e.push("続く依頼の指定が正しくありません");
      return e;
    },
    plain: function (r) {
      if (!isObj(r)) return ["形式が正しくありません"];
      return !idOk(r.id) ? ["IDが正しくありません"] : [];
    },
    settings: function (st) {
      var e = [];
      if (!isObj(st)) return ["設定の形式が正しくありません"];
      if (!Array.isArray(st.workTypes) || !st.workTypes.length) e.push("作業の種類が正しくありません");
      else {
        var seen = Object.create(null);
        st.workTypes.forEach(function (t) {
          if (!isObj(t) || !isStr(t.name) || !t.name || t.name.length > 100 || (t.goal !== "" && GOAL_KEYS.indexOf(t.goal) < 0) || typeof t.actual !== "boolean") e.push("作業の種類の形式が正しくありません");
          else if (seen[t.name]) e.push("作業の種類の名前が重複しています"); else seen[t.name] = true;
        });
      }
      if (!Array.isArray(st.expenseCategories) || !st.expenseCategories.every(function (c) { return isStr(c) && c.length <= 100; })) e.push("経費の分類が正しくありません");
      return e;
    },
    profile: function (p) {
      var e = [];
      if (!isObj(p)) return ["プロフィールの形式が正しくありません"];
      ["targetMonthlySales", "minMonthlySales"].forEach(function (k) { if (!optAmount(p[k])) e.push(k + " が正しくありません"); });
      if (!optMinutes(p.availableMinutesPerMonth)) e.push("availableMinutesPerMonth が正しくありません");
      if (!textsOk(p, ["currentSideJob", "experience", "improveNote", "valuedConditions", "wishFuture"])) e.push("文字の項目が正しくありません");
      if (p.axes !== undefined && (!isObj(p.axes) || !Object.keys(p.axes).every(function (k) { return optStr(p.axes[k]); }))) e.push("8つの軸が正しくありません");
      if (p.intro !== undefined && (!isObj(p.intro) || !Object.keys(p.intro).every(function (k) { return optStr(p.intro[k]); }))) e.push("自己紹介が正しくありません");
      if (p.showcase !== undefined && (!Array.isArray(p.showcase) || p.showcase.length > 20 || !p.showcase.every(optStr))) e.push("見せられる実績が正しくありません");
      if (p.goalTargetMinutes !== undefined && (!isObj(p.goalTargetMinutes) || !Object.keys(p.goalTargetMinutes).every(function (k) { return optMinutes(p.goalTargetMinutes[k]); }))) e.push("目標の時間配分が正しくありません");
      if (p.mustConditions !== undefined) {
        if (!Array.isArray(p.mustConditions) || p.mustConditions.length > 200) e.push("譲れない条件が正しくありません");
        else p.mustConditions.forEach(function (c) {
          if (!isObj(c) || !idOk(c.id) || !isStr(c.text) || c.text.length > LIMITS.maxText || typeof c.active !== "boolean" || ["none", "hours", "expense"].indexOf(c.limitType || "none") < 0 || !optNum(c.limitValue)) e.push("譲れない条件の形式が正しくありません");
        });
      }
      return e;
    }
  };
  var RULE_FOR = { workLogs: ["作業記録", "workLog"], revenues: ["売上記録", "revenue"], expenses: ["経費記録", "expense"], clients: ["取引先", "client"], actions: ["行動計画", "action"], ideas: ["新しい仕事", "idea"], efficiency: ["効率化", "efficiency"], reviews: ["振り返り", "review"], jobs: ["依頼", "job"], recurringExpenses: ["固定経費", "recurring"], recurringSkips: ["固定経費の取消", "skip"], skills: ["棚卸し", "plain"], simulations: ["試算", "simulation"] };

  /* 記録どうしの整合性。1つの記録(entryId)には、作業記録と売上記録が最大1件ずつ。同じ記録の取引先・依頼は一致する。
     依頼の取引先と、その依頼に属する記録の取引先は一致する。固定経費の自動計上は、同じ固定経費・同じ月に1件だけ。 */
  function integrity(obj, err) {
    var jobs = Object.create(null), entries = Object.create(null), recs = Object.create(null);
    (obj.jobs || []).forEach(function (j) { jobs[j.id] = j; });
    [["workLogs", "作業記録"], ["revenues", "売上記録"]].forEach(function (kk) {
      (obj[kk[0]] || []).forEach(function (r, i) {
        if (r.jobId && jobs[r.jobId] && (jobs[r.jobId].clientId || null) !== (r.clientId || null)) err(kk[1] + " " + (i + 1) + "件目:依頼の取引先と一致しません");
        if (!r.entryId) return;
        var e = entries[r.entryId] || (entries[r.entryId] = { w: [], r: [] });
        (kk[0] === "workLogs" ? e.w : e.r).push(r);
      });
    });
    Object.keys(entries).forEach(function (id) {
      var e = entries[id];
      if (e.w.length > 1) err("1つの記録に作業記録が複数あります");
      if (e.r.length > 1) err("1つの記録に売上記録が複数あります");
      if (e.w.length === 1 && e.r.length === 1 && ((e.w[0].clientId || null) !== (e.r[0].clientId || null) || (e.w[0].jobId || null) !== (e.r[0].jobId || null))) err("同じ記録の作業と売上で、取引先または依頼が一致しません");
    });
    var rx = Object.create(null), seen = Object.create(null);
    (obj.recurringExpenses || []).forEach(function (r) { rx[r.id] = true; });
    (obj.expenses || []).forEach(function (x, i) {
      if (!x.recurringId) return;
      var ym = x.ym || (isStr(x.date) ? x.date.slice(0, 7) : "");
      if (x.ym && isStr(x.date) && x.date.slice(0, 7) !== x.ym) err("経費記録 " + (i + 1) + "件目:計上月と日付が一致しません");
      var key = x.recurringId + "|" + ym;
      if (seen[key]) err("経費記録 " + (i + 1) + "件目:同じ固定経費・同じ月の記録が重複しています");
      seen[key] = true;
    });
    (obj.recurringSkips || []).forEach(function (k, i) { if (!rx[k.recurringId]) err("固定経費の取消 " + (i + 1) + "件目:対応する固定経費がありません"); });
  }

  var REQUIRED = ["settings", "profile", "workLogs", "revenues", "expenses", "clients"];   // バックアップに必ず含まれる項目
  function validateData(obj, opts) {
    var strictRefs = !opts || opts.strictRefs !== false;
    var errors = [];
    function err(m) { if (errors.length < 8) errors.push(m); }
    if (!isObj(obj)) return { ok: false, errors: ["ファイルの形式が正しくありません"] };
    if (obj.app !== APP) err("このツールのバックアップファイルではありません");
    if (!isNum(obj.schemaVersion) || Math.floor(obj.schemaVersion) !== obj.schemaVersion) err("データの版が確認できません");
    else if (obj.schemaVersion > SCHEMA) err("新しい版のツールで作られたバックアップです。ツールを最新にしてください");
    else if (obj.schemaVersion < 2) err("旧い形式です");
    if (errors.length) return { ok: false, errors: errors };

    REQUIRED.forEach(function (k) { if (obj[k] === undefined || obj[k] === null) err("必要な項目(" + k + ")がありません"); });
    if (errors.length) return { ok: false, errors: errors };
    ARRAYS.forEach(function (k) {
      if (obj[k] === undefined) return;
      if (!Array.isArray(obj[k])) { err(k + " の形式が正しくありません"); return; }
      if (obj[k].length > LIMITS.maxRecords) { err(k + " の件数が多すぎます"); return; }
      var meta = RULE_FOR[k], seen = Object.create(null);
      obj[k].forEach(function (r, i) {
        rules[meta[1]](r).forEach(function (m) { err(meta[0] + " " + (i + 1) + "件目:" + m); });
        if (isObj(r) && isStr(r.id)) { if (seen[r.id]) err(meta[0] + " " + (i + 1) + "件目:IDが重複しています"); seen[r.id] = true; }
      });
    });
    if (obj.profile !== undefined) rules.profile(obj.profile).forEach(err);
    if (obj.settings !== undefined) rules.settings(obj.settings).forEach(err);
    if (obj.meta !== undefined && !isObj(obj.meta)) err("メタ情報の形式が正しくありません");
    if (obj.legacy !== undefined && obj.legacy !== null && !isObj(obj.legacy)) err("旧版の記録の形式が正しくありません");
    if (obj.baseline !== undefined && obj.baseline !== null && (!isObj(obj.baseline) || !optAmount(obj.baseline.sales) || !optMinutes(obj.baseline.minutes))) err("初回の概算が正しくありません");
    if (!errors.length) integrity(obj, err);            // 記録どうしの整合性(統合入力・依頼・固定経費)
    if (!errors.length && strictRefs) {            // 参照先が存在すること
      var cl = Object.create(null), jb = Object.create(null);
      (obj.clients || []).forEach(function (c) { cl[c.id] = true; });
      (obj.jobs || []).forEach(function (j) { jb[j.id] = true; if (j.clientId && !cl[j.clientId]) err("依頼の取引先が見つかりません"); });
      ["workLogs", "revenues"].forEach(function (k) { (obj[k] || []).forEach(function (r, i) {
        if (r.clientId && !cl[r.clientId]) err(RULE_FOR[k][0] + " " + (i + 1) + "件目:取引先が見つかりません");
        if (r.jobId && !jb[r.jobId]) err(RULE_FOR[k][0] + " " + (i + 1) + "件目:依頼が見つかりません");
      }); });
    }
    if (errors.length) return { ok: false, errors: errors };
    var data = normalize(obj), sc = selfCheck(data);
    if (!sc.ok) return { ok: false, errors: sc.errors };
    return { ok: true, errors: [], data: data };
  }

  /* 読み込む前に、集計が正常に動くことを確認する(画面が表示できないデータを受け入れない)。
     全期間の全月を調べると記録が増えたときに遅いため、代表的な月(今月・最初の月・最新の数か月)で確認する */
  function selfCheck(data) {
    try {
      var C_ = C(), yms = Object.create(null), all = [];
      yms[C_.todayLocal().slice(0, 7)] = true;
      ["workLogs", "revenues", "expenses"].forEach(function (k) { data[k].forEach(function (r) { all.push(r.date.slice(0, 7)); }); });
      all.sort();
      if (all.length) { yms[all[0]] = true; var uniq = all.filter(function (x, i) { return i === 0 || x !== all[i - 1]; }); uniq.slice(-3).forEach(function (x) { yms[x] = true; }); }
      var bad = false;
      Object.keys(yms).forEach(function (ym) {
        var m = C_.monthSummary(data, ym), g = C_.goalMetrics(data.profile, m);
        C_.clientBreakdown(data, ym); C_.minutesByType(data, ym); C_.minutesByGoal(data, ym); C_.jobsOverview(data, ym);
        [m.sales, m.expense, m.profit, m.minutes, m.minutesActual, g.required, g.projected].forEach(function (v) { if (v !== null && !isFinite(v)) bad = true; });
      });
      data.efficiency.forEach(function (e) { C_.efficiencySummary(e.steps, e.monthlyCount); });
      if (bad) return { ok: false, errors: ["集計できない値が含まれています"] };
      return { ok: true, errors: [] };
    } catch (e) { return { ok: false, errors: ["集計できないデータが含まれています"] }; }
  }

  /* 検証済みのデータに既定値を補う。許可された項目だけを取り込む(外部データのキーを、そのまま増やさない) */
  function pick(src, keys) { var o = {}; keys.forEach(function (k) { if (isObj(src) && src[k] !== undefined) o[k] = src[k]; }); return o; }
  var META_KEYS = ["createdAt", "updatedAt", "migratedFromV1", "lastBackupAt", "exportedAt"];
  var SETTINGS_KEYS = ["onboardingDone", "workTypes", "expenseCategories", "last"];
  var PROFILE_KEYS = ["currentSideJob", "experience", "improveNote", "targetMonthlySales", "minMonthlySales", "availableMinutesPerMonth", "valuedConditions", "wishFuture", "axes", "mustConditions", "intro", "showcase", "goalTargetMinutes"];
  function normalize(o) {
    var b = blankData();
    var d = clone(b);
    d.schemaVersion = SCHEMA;
    d.meta = Object.assign(d.meta, pick(o.meta, META_KEYS));
    d.settings = Object.assign(d.settings, pick(o.settings, SETTINGS_KEYS));
    if (!Array.isArray(d.settings.workTypes)) d.settings.workTypes = b.settings.workTypes;
    if (!Array.isArray(d.settings.expenseCategories)) d.settings.expenseCategories = b.settings.expenseCategories;
    var p = isObj(o.profile) ? o.profile : {};
    d.profile = Object.assign(d.profile, pick(p, PROFILE_KEYS));
    d.profile.axes = Object.assign(b.profile.axes, pick(p.axes, Object.keys(b.profile.axes)));
    d.profile.intro = Object.assign(b.profile.intro, pick(p.intro, Object.keys(b.profile.intro)));
    d.profile.goalTargetMinutes = Object.assign(b.profile.goalTargetMinutes, pick(p.goalTargetMinutes, Object.keys(b.profile.goalTargetMinutes)));
    d.profile.showcase = Array.isArray(p.showcase) ? p.showcase.concat(["", "", ""]).slice(0, Math.max(3, p.showcase.length)) : ["", "", ""];
    if (!Array.isArray(d.profile.mustConditions)) d.profile.mustConditions = [];
    d.baseline = isObj(o.baseline) ? pick(o.baseline, ["sales", "minutes", "enteredAt"]) : null;
    ARRAYS.forEach(function (k) { d[k] = Array.isArray(o[k]) ? o[k] : []; });
    d.workLogs.forEach(function (l) { if (l.clientId === undefined) l.clientId = null; });
    d.revenues.forEach(function (l) { if (l.clientId === undefined) l.clientId = null; });
    d.diagnosis = isObj(o.diagnosis) ? o.diagnosis : null;
    d.legacy = isObj(o.legacy) ? o.legacy : null;
    freezeActual(d);
    return d;
  }
  /* 記録時点の「実作業」の値を、まだ持たない記録に付ける。以後、設定を変えても過去の集計は変わらない */
  function freezeActual(data) {
    var types = Object.create(null);
    ((data.settings && data.settings.workTypes) || []).forEach(function (t) { types[t.name] = !!t.actual; });
    data.workLogs.forEach(function (l) { if (typeof l.actual !== "boolean") l.actual = l.type in types ? types[l.type] : false; });
    return data;
  }

  /* ---------- v1 からの移行 ---------- */
  var V1_LABELS = {
    time: { t1: "週3時間未満", t2: "週3〜5時間", t3: "週5〜10時間", t4: "週10時間以上" },
    cost: { c0: "初期費用0円がいい", c1: "1万円まで", c2: "5万円まで", c3: "それ以上も出せる" },
    speed: { s1: "1か月以内に収入がほしい", s2: "3か月以内に収入がほしい", s3: "半年〜1年でいい", s4: "急いでいない" },
    fatigue: { f1: "体は疲れるが座り作業ならできる", f2: "頭が疲れるので手を動かす作業がいい", f3: "ほとんど余力が残らない" },
    people: { p1: "メッセージでのやり取りなら平気", p2: "会話や対面も好き", p3: "できるだけ少なくしたい" },
    goal: { g1: "まずは収入", g2: "将来につながるスキル", g3: "好きなことを形にする" },
    future: { u1: "今は会社員を続けたい", u2: "いずれ独立も考えたい", u3: "まだわからない" }
  };
  var V1_HARD = {
    h_cost: "初期費用をかけない", h_fast: "できるだけ早く収入がほしい", h_time: "週5時間以内で続けられる",
    h_people: "人とのやり取りは最小限", h_body: "体を使う作業は避けたい", h_learn: "一から学ぶ時間はかけたくない",
    h_theme: "好きなテーマで続けたい"
  };

  /* 入力された数字を、厳密に解釈する。解釈できなければ null(0x10 や 1e3、2h30、1,5 などを誤って数値にしない)。
     許すもの:半角・全角の数字、小数点、3桁区切りのカンマ、末尾の単位(円・時間・h) */
  function toNum(x) {
    if (isNum(x)) return x;
    if (!isStr(x)) return null;
    var t = x.replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); })
      .replace(/[．。]/g, ".").replace(/，/g, ",").replace(/[\s\u3000]+/g, " ").trim();
    t = t.replace(/\s*(円|時間|h|H)$/, "");
    if (t === "") return null;
    if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(t) || /^(\d+(\.\d+)?|\.\d+)$/.test(t)) {
      var n = Number(t.replace(/,/g, ""));
      return isFinite(n) ? n : null;
    }
    return null;
  }

  /* 旧版(v1)の保存形式かどうか。無関係なJSONを旧版と誤認して、今のデータを空で上書きしないよう、特徴をそろえて確認する */
  function isV1(o) {
    return isObj(o) && o.app === undefined && typeof o.started === "boolean" && Array.isArray(o.journal) && isObj(o.a);
  }

  function migrateV1(v1) {
    var d = blankData();
    var report = { entries: 0, skipped: 0, v1Minutes: 0, v2Minutes: 0, v1Income: 0, v2Income: 0, matched: true, valid: true, notes: [] };
    var a = isObj(v1.a) ? v1.a : {};
    var axes = d.profile.axes;
    function lab(group, key) { return V1_LABELS[group] && V1_LABELS[group][key] ? V1_LABELS[group][key] : ""; }
    axes.time = lab("time", a.time) ? lab("time", a.time) + "(旧版の回答)" : "";
    axes.money = lab("cost", a.cost) ? "旧版の回答:" + lab("cost", a.cost) : "";
    axes.speed = lab("speed", a.speed) ? "旧版の回答:" + lab("speed", a.speed) : "";
    axes.workRelation = lab("fatigue", a.fatigue) ? "旧版の回答:" + lab("fatigue", a.fatigue) : "";
    axes.people = lab("people", a.people) ? "旧版の回答:" + lab("people", a.people) : "";
    axes.purpose = lab("goal", a.goal) ? "旧版の回答:" + lab("goal", a.goal) : "";
    axes.future = lab("future", a.future) ? "旧版の回答:" + lab("future", a.future) : "";
    d.profile.wishFuture = lab("future", a.future);
    (Array.isArray(v1.hard) ? v1.hard : []).forEach(function (h) {
      if (V1_HARD[h]) d.profile.mustConditions.push({ id: "mig-v1-h-" + h, text: V1_HARD[h], active: true, limitType: "none", limitValue: null });
    });

    var seenW = Object.create(null), seenR = Object.create(null);
    report.sourceMinutes = 0; report.sourceIncome = 0; report.skippedEntries = []; report.unparsed = [];
    function uniqueId(prefix, date, seen) { seen[date] = (seen[date] || 0) + 1; return prefix + date + (seen[date] > 1 ? "-" + seen[date] : ""); }
    (Array.isArray(v1.journal) ? v1.journal : []).forEach(function (e, idx) {
      if (!isObj(e)) { report.skipped++; report.skippedEntries.push({ index: idx, reason: "記録の形式が正しくありません" }); return; }
      // 取り込めるかどうかと関係なく、元のデータの合計を数える
      var rawH = e.hours, rawI = e.income;
      var h = toNum(rawH), inc = toNum(rawI);
      var hasH = rawH !== undefined && rawH !== null && String(rawH).trim() !== "", hasI = rawI !== undefined && rawI !== null && String(rawI).trim() !== "";
      if (hasH && h === null) report.unparsed.push({ index: idx, date: e.date, field: "時間", value: String(rawH).slice(0, 30) });
      if (hasI && inc === null) report.unparsed.push({ index: idx, date: e.date, field: "収入", value: String(rawI).slice(0, 30) });
      var srcMin = isNum(h) && h > 0 ? Math.round(h * 60) : 0, srcInc = isNum(inc) && inc > 0 ? Math.round(inc) : 0;
      report.sourceMinutes += srcMin; report.sourceIncome += srcInc;
      if (!dateOk(e.date)) { report.skipped++; report.skippedEntries.push({ index: idx, date: String(e.date).slice(0, 20), reason: "日付が正しくありません", minutes: srcMin, income: srcInc }); return; }
      report.entries++;
      var text = isStr(e.text) ? e.text.slice(0, 200) : "";
      if (srcMin > 0) {
        if (srcMin > LIMITS.maxMinutes) report.skippedEntries.push({ index: idx, date: e.date, reason: "作業時間が範囲外です", minutes: srcMin, income: 0 });
        else {
          report.v1Minutes += srcMin;
          d.workLogs.push({ id: uniqueId("mig-v1-w-", e.date, seenW), date: e.date, title: text || "(旧版の記録)", minutes: srcMin, type: "その他", goal: "", actual: false, clientId: null, jobId: null, granularity: "entry", memo: "旧版(v1)から引き継いだ記録", source: "v1" });
        }
      }
      if (srcInc > 0) {
        if (srcInc > LIMITS.maxAmount) report.skippedEntries.push({ index: idx, date: e.date, reason: "収入が範囲外です", minutes: 0, income: srcInc });
        else {
          report.v1Income += srcInc;
          d.revenues.push({ id: uniqueId("mig-v1-r-", e.date, seenR), date: e.date, title: text || "(旧版の記録)", amount: srcInc, clientId: null, jobId: null, memo: "旧版(v1)から引き継いだ記録。取引先・入金状況は未設定のため確認してください", source: "v1" });
        }
      }
    });
    report.v2Minutes = d.workLogs.reduce(function (s, l) { return s + l.minutes; }, 0);
    report.v2Income = d.revenues.reduce(function (s, l) { return s + l.amount; }, 0);
    // 元の合計(取り込めなかった分も含む)と、取り込んだ合計が一致しなければ、移行しない
    report.matched = report.sourceMinutes === report.v2Minutes && report.sourceIncome === report.v2Income && report.unparsed.length === 0;
    d.meta.migratedFromV1 = C().todayLocal();
    d.legacy = { v1: { raw: clone(v1), migratedAt: nowISO(), report: { entries: report.entries, minutes: report.v2Minutes, income: report.v2Income } } };
    var chk = validateData(clone(d));          // 取り込んだ結果が、あとで読み込めるデータであることを確認する
    if (!chk.ok) { report.valid = false; report.matched = false; report.notes = report.notes.concat(chk.errors); }
    return { data: d, report: report };
  }

  /* 既存データに移行分を足す。同じIDは足さない(再実行しても重複しない) */
  function mergeMigrated(existing, migrated) {
    var out = clone(existing);
    var added = 0;
    ["workLogs", "revenues"].forEach(function (k) {
      var ids = Object.create(null);
      out[k].forEach(function (r) { ids[r.id] = true; });
      migrated[k].forEach(function (r) { if (!ids[r.id]) { out[k].push(clone(r)); added++; } });
    });
    var cids = Object.create(null);
    out.profile.mustConditions.forEach(function (r) { cids[r.id] = true; });
    migrated.profile.mustConditions.forEach(function (r) { if (!cids[r.id]) out.profile.mustConditions.push(clone(r)); });
    if (!out.legacy) out.legacy = clone(migrated.legacy);
    if (!out.meta.migratedFromV1) out.meta.migratedFromV1 = migrated.meta.migratedFromV1;
    return { data: out, added: added };
  }

  /* ---------- バックアップ ---------- */
  function exportBackup(data) {
    var d = clone(data);
    d.meta.exportedAt = nowISO();
    return JSON.stringify(d);
  }

  /* __proto__ などの危険なキーを読み込み時に取り除く */
  function safeParse(text) {
    return JSON.parse(text, function (k, v) { return k === "__proto__" || k === "constructor" || k === "prototype" ? undefined : v; });
  }

  /* バックアップ文字列を解釈する。不正なら何も変更せずエラーを返す */
  function parseBackup(text) {
    if (!isStr(text)) return { ok: false, errors: ["ファイルを読み込めませんでした"] };
    if (text.length > LIMITS.maxFileChars) return { ok: false, errors: ["ファイルが大きすぎるため、読み込めません"] };
    var obj;
    try { obj = safeParse(text); } catch (e) { return { ok: false, errors: ["JSONとして読み込めませんでした"] }; }
    if (isV1(obj)) {
      var mig = migrateV1(obj);
      if (!mig.report.valid) return { ok: false, errors: ["旧版のデータを安全に取り込めませんでした:" + mig.report.notes.slice(0, 3).join(" / ")] };
      if (!mig.report.matched) return { ok: false, errors: ["旧版のデータの一部を取り込めないため、読み込みを中止しました(" + migrationProblems(mig.report) + ")"] };
      return { ok: true, kind: "v1", data: mig.data, report: mig.report, errors: [] };
    }
    var v = validateData(obj);
    if (!v.ok) return v;
    return { ok: true, kind: "v2", data: v.data, errors: [] };
  }

  function migrationProblems(r) {
    var parts = [];
    if (r.skippedEntries && r.skippedEntries.length) parts.push("取り込めない記録 " + r.skippedEntries.length + " 件");
    if (r.unparsed && r.unparsed.length) parts.push("数字として読めない項目 " + r.unparsed.length + " 件");
    if (r.sourceMinutes !== r.v2Minutes) parts.push("時間の合計 " + r.sourceMinutes + "分 → " + r.v2Minutes + "分");
    if (r.sourceIncome !== r.v2Income) parts.push("収入の合計 " + r.sourceIncome + "円 → " + r.v2Income + "円");
    return parts.join("、");
  }

  /* 復元結果を、今のデータに反映する。旧版のバックアップは、今のデータを消さずに統合する(同じ記録は二重に入らない)。 */
  function applyRestore(current, parsed) {
    if (parsed.kind === "v1") return mergeMigrated(current, parsed.data).data;
    return clone(parsed.data);
  }

  /* ---------- 保存先(localStorage) ---------- */
  function getRaw(storage) { try { return storage.getItem(KEY2); } catch (e) { return null; } }

  function loadAll(storage) {
    var raw2 = null, raw1 = null;
    try { raw2 = storage.getItem(KEY2); raw1 = storage.getItem(KEY1); }
    catch (e) { return { data: blankData(), source: "unavailable", report: null }; }
    if (raw2) {
      var obj = null;
      try { obj = safeParse(raw2); } catch (e) { obj = null; }
      // パスコードで暗号化されている(開くまで中身は読めない)
      if (isObj(obj) && obj.enc === 1 && obj.app === APP) return { data: blankData(), source: "locked", locked: true, envelope: raw2, report: null };
      // 新しい版のツールで保存されたデータは、読み取り専用にして、上書きしない
      if (isObj(obj) && obj.app === APP && isNum(obj.schemaVersion) && obj.schemaVersion > SCHEMA)
        return { data: blankData(), source: "future", readOnly: true, report: null, errors: ["このデータは、新しい版のツールで保存されています。ツールを最新にしてください。"] };
      var v = obj ? validateData(obj, { strictRefs: false }) : { ok: false, errors: ["JSONを読み込めません"] };
      if (v.ok) return { data: v.data, source: "v2", report: null };
      // 壊れているデータは、控えを残したうえで、本人が選ぶまで上書きしない
      try { storage.setItem(KEY2 + "-broken-" + Date.now(), raw2); } catch (e) { /* 容量不足など。元のデータは消さない */ }
      return { data: blankData(), source: "broken", readOnly: true, report: null, errors: v.errors };
    }
    if (raw1) {
      var o1 = null;
      try { o1 = safeParse(raw1); } catch (e) { o1 = null; }
      if (o1 && isV1(o1) && (o1.started || (Array.isArray(o1.journal) && o1.journal.length))) {
        var mig = migrateV1(o1);
        if (mig.report.matched && mig.report.valid) return { data: mig.data, source: "migrated", report: mig.report };
        return { data: blankData(), source: "migration-failed", report: mig.report };
      }
    }
    return { data: blankData(), source: "new", report: null };
  }

  /* 保存する。書き込んだあとに読み戻して、本当に保存できたかも確認する */
  function save(storage, data) {
    try {
      data.meta.updatedAt = nowISO();
      var json = JSON.stringify(data);
      storage.setItem(KEY2, json);
      if (storage.getItem(KEY2) !== json) return { ok: false, error: "VerifyFailed" };
      return { ok: true, size: json.length, raw: json };
    } catch (e) {
      return { ok: false, error: e && e.name ? e.name : "error" };
    }
  }

  /* 保存用の文字列を作る(暗号化して保存するときも、この文字列を暗号化する) */
  function serialize(data) { data.meta.updatedAt = nowISO(); return JSON.stringify(data); }
  /* 暗号化済みの文字列を書き込み、読み戻して確認する */
  function writeRaw(storage, text) {
    try { storage.setItem(KEY2, text); if (storage.getItem(KEY2) !== text) return { ok: false, error: "VerifyFailed" }; return { ok: true, size: text.length }; }
    catch (e) { return { ok: false, error: e && e.name ? e.name : "error" }; }
  }
  /* ブラウザ内に残っている、このツールの控え(平文のコピー)の保存キー */
  function copyKeys(storage) {
    var out = [];
    try { for (var i = 0; i < storage.length; i++) { var k = storage.key(i); if (k && k.indexOf(KEY2 + "-backup-") === 0 || k && k.indexOf(KEY2 + "-broken-") === 0) out.push(k); } } catch (e) { /* noop */ }
    return out;
  }

  function clearAll(storage) {
    try { storage.removeItem(KEY2); return true; } catch (e) { return false; }
  }

  /* ---------- CSV(Excelで開ける形式。数式として解釈されないよう先頭を保護) ---------- */
  /* 表計算ソフトで数式として解釈されないよう、文字列の先頭(空白・制御文字・全角記号を含む)を保護する。数値はそのまま出す */
  function csvCell(v) {
    if (typeof v === "number") return isFinite(v) ? String(v) : "";
    var s = v === null || v === undefined ? "" : String(v);
    if (/^[\s\u0000-\u001F\u007F\u00A0\u200B-\u200D\u2028\u2029\u3000\uFEFF]*[=+\-@＝＋－＠\t\r|%]/.test(s)) s = "'" + s;
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function csvOf(headers, rows) {
    return "﻿" + [headers].concat(rows).map(function (r) { return r.map(csvCell).join(","); }).join("\r\n");
  }
  function clientName(data, id) {
    var c = data.clients.filter(function (x) { return x.id === id; })[0];
    return c ? c.name : "";
  }
  function csvWorkLogs(data) {
    return csvOf(["日付", "作業内容", "作業時間(分)", "取引先", "作業の種類", "作業の目的", "入力単位", "メモ"],
      data.workLogs.slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; }).map(function (l) {
        var g = NAVI.GOALS.filter(function (x) { return x.key === l.goal; })[0];
        return [l.date, l.title, l.minutes, clientName(data, l.clientId), l.type, g ? g.label : "", l.granularity || "entry", l.memo];
      }));
  }
  function csvRevenues(data) {
    return csvOf(["計上日", "金額", "取引先", "仕事内容", "メモ"],
      data.revenues.slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; }).map(function (r) {
        return [r.date, r.amount, clientName(data, r.clientId), r.title, r.memo];
      }));
  }
  function csvExpenses(data) {
    return csvOf(["日付", "金額", "内容", "分類", "メモ"],
      data.expenses.slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; }).map(function (r) {
        return [r.date, r.amount, r.title, r.category, r.memo];
      }));
  }

  /* ---------- 取引先の情報を、売上・作業の記録から自動で反映する ----------
     自動入力した項目は client.auto に記録する。本人が書き換えた項目は上書きしない。
     空欄に戻すと、次回から自動に戻る。 */
  function syncClients(data) {
    data.clients.forEach(function (c) {
      var auto = c.auto = isObj(c.auto) ? c.auto : {};
      var revs = data.revenues.filter(function (r) { return r.clientId === c.id; });
      var logs = data.workLogs.filter(function (l) { return l.clientId === c.id; });
      var dates = revs.concat(logs).map(function (r) { return r.date; }).sort();
      function empty(f) { return c[f] === null || c[f] === undefined || c[f] === ""; }
      function put(f, val, blank) {
        if (!(empty(f) || auto[f])) return;                 // 本人が入力した項目は触らない
        if (val === null || val === undefined || val === "") { if (auto[f]) { c[f] = blank; delete auto[f]; } return; }
        c[f] = val; auto[f] = true;
      }
      var first = dates[0];
      put("startedOn", first ? first.slice(0, 4) + "年" + Number(first.slice(5, 7)) + "月" : null, "");
      var byMonth = Object.create(null);
      revs.forEach(function (r) { var m = r.date.slice(0, 7); byMonth[m] = byMonth[m] || { sum: 0, n: 0 }; byMonth[m].sum += r.amount; byMonth[m].n++; });
      var months = Object.keys(byMonth).sort();
      var total = revs.reduce(function (t, r) { return t + r.amount; }, 0);
      put("kind", months.length >= 2 ? "継続" : null, "");
      var priceAuto = empty("unitPrice") || auto.unitPrice;
      put("unitPrice", revs.length ? Math.round(total / revs.length) : null, null);
      if (priceAuto && isNum(c.unitPrice) && auto.unitPrice) put("unitType", "1件", "");
      else if (!revs.length) put("unitType", null, "");
      // 月間の依頼量・想定月間売上は、画面から外した。以前に自動入力された値は、取り除く(本人が入力した値は、そのまま残す)
      ["monthlyVolume", "expectedMonthlySales"].forEach(function (f) { if (auto[f]) { c[f] = null; delete auto[f]; } });
      var titled = revs.filter(function (r) { return r.title; }).sort(function (a, b) { return a.date < b.date ? 1 : -1; })[0];
      put("workDesc", titled ? titled.title : null, "");
    });
    return data;
  }

  /* 新しい仕事の可能性 → 取引先へ引き継ぐ(受注・実績につながった場合のみ。見込みは実績に入らない) */
  function ideaToClient(data, ideaId) {
    var idea = data.ideas.filter(function (x) { return x.id === ideaId; })[0];
    if (!idea) return { ok: false };
    var existing = idea.convertedClientId && data.clients.filter(function (c) { return c.id === idea.convertedClientId; })[0];
    if (existing) return { ok: true, client: existing, created: false };
    var name = (idea.customer || idea.title || "新しい取引先").trim();
    var c = {
      id: uid("c"), name: name, workDesc: idea.service || idea.title || "", startedOn: "", contractType: "", kind: "", unitPrice: null, unitType: "",
      monthlyVolume: null, expectedMonthlySales: null, outlook: "", learned: idea.usesSkills || "",
      memo: "新しい仕事の可能性から引き継ぎました", sourceType: "受託", channel: idea.channel || idea.origin || "", archived: false
    };
    data.clients.push(c);
    idea.convertedClientId = c.id;
    if (["受注", "実践中", "完了"].indexOf(idea.status) < 0) idea.status = "受注";
    return { ok: true, client: c, created: true };
  }
  function skillToIdeaDraft(data, skillId) {
    var sk = data.skills.filter(function (x) { return x.id === skillId; })[0];
    if (!sk) return null;
    return { title: sk.otherUse || "", usesSkills: sk.name, origin: "自分で思いついた", status: "アイデア", skillSourceId: sk.id };
  }
  /* 取引先メモの「得られる知識」のうち、棚卸しにまだない項目 */
  function learnedSuggestions(data) {
    var have = Object.create(null); data.skills.forEach(function (s) { have[s.name] = true; });
    var out = [];
    data.clients.forEach(function (c) {
      String(c.learned || "").split(/[、,，\n]/).forEach(function (t) { t = t.trim(); if (t && !have[t] && out.indexOf(t) < 0) out.push(t); });
    });
    return out;
  }

  /* ---------- 統合入力(作業時間と売上を、1回の保存で) ----------
     内部は、作業記録(workLogs)と売上記録(revenues)に分けたまま、共通の entryId で結ぶ。
     検証を全部通ってから、まとめて反映する(片方だけ保存されることがない)。 */
  function makeClient(name) {
    return { id: uid("c"), name: name, workDesc: "", startedOn: "", contractType: "", kind: "", unitPrice: null, unitType: "", monthlyVolume: null, expectedMonthlySales: null, outlook: "", learned: "", memo: "", sourceType: "受託", channel: "", archived: false };
  }
  /* 同じ取引先・同じ作業内容の「進行中の依頼」(納品済でないもの)。最近の記録が新しい順 */
  function openJobsFor(data, clientId, title) {
    var key = C().normTitle(title), cid = clientId || null;
    if (!key) return [];
    return data.jobs.filter(function (j) { return (j.clientId || null) === cid && C().normTitle(j.title) === key; })
      .map(function (j) {
        var dates = data.workLogs.concat(data.revenues).filter(function (x) { return x.jobId === j.id; }).map(function (x) { return x.date; }).sort();
        return { job: j, last: dates[dates.length - 1] || "", has: dates.length };
      })
      .filter(function (x) { return x.has && C().jobStatus(data, x.job) === "進行中"; })
      .sort(function (a, b) { return a.last < b.last ? 1 : a.last > b.last ? -1 : 0; })
      .map(function (x) { return x.job; });
  }
  function cleanupJobs(data) {
    data.jobs = data.jobs.filter(function (j) { return data.workLogs.some(function (x) { return x.jobId === j.id; }) || data.revenues.some(function (x) { return x.jobId === j.id; }); });
  }

  function applyEntry(data, inp) {
    var errors = [], C_ = C();
    var date = inp.date;
    if (!dateOk(date)) errors.push("日付が正しくありません");
    var minutes = inp.minutes === undefined ? null : inp.minutes;
    var amount = inp.amount === undefined ? null : inp.amount;
    if (minutes !== null && !intIn(minutes, 1, LIMITS.maxMinutes)) errors.push("作業時間は1分以上、" + Math.floor(LIMITS.maxMinutes / 60) + "時間以内で入力してください");
    if (amount !== null && !intIn(amount, 1, LIMITS.maxAmount)) errors.push("売上は1円以上、" + LIMITS.maxAmount.toLocaleString("ja-JP") + "円以下の整数で入力してください");
    if (minutes === null && amount === null) errors.push("作業時間か売上の、どちらかを入力してください");
    var title = isStr(inp.title) ? inp.title.trim() : "";
    if (title.length > 200) errors.push("作業内容が長すぎます");
    var countedOn = inp.countedOn || date;
    if (amount !== null && !dateOk(countedOn)) errors.push("売上の計上日が正しくありません");
    var memo = isStr(inp.memo) ? inp.memo.trim().slice(0, 500) : "";
    var newName = isStr(inp.newClientName) ? inp.newClientName.trim() : "";
    if (newName.length > 100) errors.push("取引先の名前が長すぎます");
    if (inp.clientId && !data.clients.some(function (c) { return c.id === inp.clientId; })) errors.push("取引先が見つかりません");
    if (errors.length) return { ok: false, errors: errors };

    var draft = { clients: clone(data.clients), jobs: clone(data.jobs), workLogs: clone(data.workLogs), revenues: clone(data.revenues) };
    var clientId = inp.clientId || null;
    if (newName) {
      var ex = draft.clients.filter(function (c) { return c.name === newName; })[0];
      if (ex) clientId = ex.id; else { var nc = makeClient(newName); draft.clients.push(nc); clientId = nc.id; }
    }
    var entryId = inp.entryId || uid("n");
    var ew = draft.workLogs.filter(function (x) { return x.entryId === entryId; })[0];
    var er = draft.revenues.filter(function (x) { return x.entryId === entryId; })[0];
    if (inp.entryId && !ew && !er) return { ok: false, errors: ["編集する記録が見つかりません"] };

    // 依頼(案件)の決定
    var jobId = null, job = null, mk = function () { var j = { id: uid("j"), clientId: clientId, title: title, keepOpen: false }; draft.jobs.push(j); return j; };
    if (title) {
      var cur = ew || er, curJob = cur && cur.jobId ? draft.jobs.filter(function (j) { return j.id === cur.jobId; })[0] : null;
      var same = curJob && (curJob.clientId || null) === clientId && C_.normTitle(curJob.title) === C_.normTitle(title);
      var tmpData = { jobs: draft.jobs, workLogs: draft.workLogs, revenues: draft.revenues };
      var cands = openJobsFor(tmpData, clientId, title);
      var choice = inp.jobChoice;
      if (choice === "new") job = mk();
      else if (isStr(choice) && choice !== "continue" && draft.jobs.some(function (j) { return j.id === choice; })) {
        job = draft.jobs.filter(function (j) { return j.id === choice; })[0];
        if ((job.clientId || null) !== clientId) return { ok: false, errors: ["選んだ依頼の取引先と、入力した取引先が一致しません"] };
        if (C_.normTitle(job.title) !== C_.normTitle(title)) return { ok: false, errors: ["選んだ依頼の作業内容と、入力した作業内容が一致しません"] };
      }
      else if (same) job = curJob;
      else if (cands.length) job = cands[0];
      else job = mk();
      jobId = job.id;
      if (job && inp.keepOpen !== undefined) job.keepOpen = !!inp.keepOpen;
    }
    var types = (data.settings && data.settings.workTypes) || [];
    var type = isStr(inp.type) && inp.type ? inp.type : (types[0] ? types[0].name : "その他");
    var td = types.filter(function (t) { return t.name === type; })[0];
    var goal = inp.goal !== undefined && inp.goal !== null ? inp.goal : (td ? td.goal : "");
    var newW = null, newR = null, isActual = td ? !!td.actual : false;
    if (minutes !== null) newW = Object.assign({}, ew || {}, { id: ew ? ew.id : uid("w"), entryId: entryId, date: date, title: title, minutes: minutes, type: type, goal: goal, actual: ew && ew.type === type && typeof ew.actual === "boolean" ? ew.actual : isActual, clientId: clientId, jobId: jobId, granularity: "entry", memo: memo });
    if (amount !== null) newR = Object.assign({}, er || {}, { id: er ? er.id : uid("r"), entryId: entryId, date: countedOn, title: title, amount: amount, clientId: clientId, jobId: jobId, memo: memo });
    var rerr = (newW ? rules.workLog(newW) : []).concat(newR ? rules.revenue(newR) : []);
    if (rerr.length) return { ok: false, errors: rerr };

    // ここまで全部通ったので、まとめて反映する
    if (ew) draft.workLogs = draft.workLogs.filter(function (x) { return x.id !== ew.id; });
    if (er) draft.revenues = draft.revenues.filter(function (x) { return x.id !== er.id; });
    if (newW) draft.workLogs.push(newW);
    if (newR) draft.revenues.push(newR);
    var tmp = { jobs: draft.jobs, workLogs: draft.workLogs, revenues: draft.revenues };
    cleanupJobs(tmp);
    data.clients = draft.clients; data.jobs = tmp.jobs; data.workLogs = draft.workLogs; data.revenues = draft.revenues;
    return { ok: true, entryId: entryId, workLogId: newW ? newW.id : null, revenueId: newR ? newR.id : null, jobId: jobId, clientId: clientId };
  }

  function deleteEntry(data, entryId) {
    var nw = data.workLogs.length, nr = data.revenues.length;
    data.workLogs = data.workLogs.filter(function (x) { return x.entryId !== entryId; });
    data.revenues = data.revenues.filter(function (x) { return x.entryId !== entryId; });
    cleanupJobs(data);
    return { ok: data.workLogs.length !== nw || data.revenues.length !== nr };
  }

  /* ---------- 固定経費の自動計上 ----------
     設定(recurringExpenses)と、生成した経費記録(expenses。recurringId・ym・auto を持つ)を分けて持つ。
     生成した経費のIDは「rx-<固定経費ID>-<年月>」で決まるため、同じ月が二重に登録されることはない。
     個別に削除した月は recurringSkips に残し、再生成しない。 */
  function pad2_(n) { return (n < 10 ? "0" : "") + n; }
  function recDate(rec, ym) { var dim = C().daysInMonth(ym); return ym + "-" + pad2_(Math.min(rec.day, dim)); }
  function recAmountFor(rec, ym) {
    var amt = rec.amounts[0].amount;
    rec.amounts.forEach(function (a) { if (a.from <= ym) amt = a.amount; });
    return amt;
  }
  function recActiveIn(rec, ym) { return rec.periods.some(function (p) { return p.from <= ym && (p.to === null || p.to >= ym); }); }
  function skipKey(rid, ym) { return rid + "|" + ym; }
  function recMonths(rec, nowYm) {
    var out = [];
    rec.periods.forEach(function (p) {
      var last = p.to !== null && p.to < nowYm ? p.to : nowYm, ym = p.from, guard = 0;
      while (ym <= last && guard++ < 1200) { out.push(ym); ym = C().addMonthsYM(ym, 1); }
    });
    return out;
  }
  function generateRecurring(data, todayStr) {
    var nowYm = todayStr.slice(0, 7), have = Object.create(null), skips = Object.create(null), added = 0;
    data.expenses.forEach(function (e) { have[e.id] = true; if (e.recurringId && e.ym) have["k|" + e.recurringId + "|" + e.ym] = true; });   // IDが違っても、同じ固定経費・同じ月の記録があれば、重ねて作らない
    data.recurringSkips.forEach(function (k) { skips[skipKey(k.recurringId, k.ym)] = true; });
    data.recurringExpenses.forEach(function (rec) {
      recMonths(rec, nowYm).forEach(function (ym) {
        var date = recDate(rec, ym), id = "rx-" + rec.id + "-" + ym;
        if (date > todayStr || have[id] || have["k|" + rec.id + "|" + ym] || skips[skipKey(rec.id, ym)]) return;       // 計上日が未到来・登録済み・削除済み
        data.expenses.push({ id: id, date: date, title: rec.name, amount: recAmountFor(rec, ym), category: rec.category, memo: "", recurringId: rec.id, ym: ym, auto: true });
        have[id] = true; added++;
      });
    });
    return { added: added };
  }
  /* 今月の予定(計上日がまだ来ていない固定経費)。確定した経費・利益には含めない */
  function upcomingRecurring(data, todayStr) {
    var nowYm = todayStr.slice(0, 7), have = Object.create(null), skips = Object.create(null), out = [];
    data.expenses.forEach(function (e) { have[e.id] = true; if (e.recurringId && e.ym) have["k|" + e.recurringId + "|" + e.ym] = true; });   // IDが違っても、同じ固定経費・同じ月の記録があれば、重ねて作らない
    data.recurringSkips.forEach(function (k) { skips[skipKey(k.recurringId, k.ym)] = true; });
    data.recurringExpenses.forEach(function (rec) {
      if (!recActiveIn(rec, nowYm)) return;
      var date = recDate(rec, nowYm), id = "rx-" + rec.id + "-" + nowYm;
      if (date > todayStr && !have[id] && !have["k|" + rec.id + "|" + nowYm] && !skips[skipKey(rec.id, nowYm)]) out.push({ recurringId: rec.id, name: rec.name, date: date, amount: recAmountFor(rec, nowYm) });
    });
    return out;
  }
  function recurringMonthlyTotal(data, ym) {
    return data.recurringExpenses.reduce(function (s, rec) { return s + (recActiveIn(rec, ym) ? recAmountFor(rec, ym) : 0); }, 0);
  }
  function addRecurring(data, inp) {
    var rec = { id: uid("x"), name: isStr(inp.name) ? inp.name.trim() : "", category: isStr(inp.category) ? inp.category : "", day: inp.day, amounts: [{ from: inp.startMonth, amount: inp.amount }], periods: [{ from: inp.startMonth, to: inp.endMonth || null }] };
    var errors = rules.recurring(rec);
    if (errors.length) return { ok: false, errors: errors };
    data.recurringExpenses.push(rec);
    return { ok: true, id: rec.id };
  }
  function findRec(data, id) { return data.recurringExpenses.filter(function (r) { return r.id === id; })[0]; }
  function setRecurringAmount(data, id, fromYm, amount) {
    var rec = findRec(data, id); if (!rec) return { ok: false, errors: ["固定経費が見つかりません"] };
    var amounts = clone(rec.amounts).filter(function (a) { return a.from !== fromYm; }).concat([{ from: fromYm, amount: amount }]).sort(function (a, b) { return a.from < b.from ? -1 : 1; });
    var cand = Object.assign({}, rec, { amounts: amounts }), errors = rules.recurring(cand);
    if (errors.length) return { ok: false, errors: errors };
    rec.amounts = amounts; return { ok: true };
  }
  function stopRecurring(data, id, lastYm) {
    var rec = findRec(data, id); if (!rec) return { ok: false, errors: ["固定経費が見つかりません"] };
    var per = rec.periods[rec.periods.length - 1];
    if (per.to !== null || !YM_RE.test(lastYm) || lastYm < per.from) return { ok: false, errors: ["最終の計上月が正しくありません"] };
    per.to = lastYm; return { ok: true };
  }
  function resumeRecurring(data, id, fromYm) {
    var rec = findRec(data, id); if (!rec) return { ok: false, errors: ["固定経費が見つかりません"] };
    var per = rec.periods[rec.periods.length - 1];
    if (per.to === null || !YM_RE.test(fromYm) || fromYm <= per.to) return { ok: false, errors: ["再開月は、停止した月より後にしてください"] };
    rec.periods.push({ from: fromYm, to: null }); return { ok: true };
  }
  /* 経費を削除する。自動計上の経費なら、その月を再生成しないよう記録する */
  function deleteExpense(data, id) {
    var e = data.expenses.filter(function (x) { return x.id === id; })[0];
    if (!e) return { ok: false };
    if (e.recurringId && e.ym && !data.recurringSkips.some(function (k) { return k.recurringId === e.recurringId && k.ym === e.ym; })) data.recurringSkips.push({ recurringId: e.recurringId, ym: e.ym });
    data.expenses = data.expenses.filter(function (x) { return x.id !== id; });
    return { ok: true };
  }
  function deleteRecurring(data, id) {
    data.recurringExpenses = data.recurringExpenses.filter(function (r) { return r.id !== id; });
    data.recurringSkips = data.recurringSkips.filter(function (k) { return k.recurringId !== id; });
    return { ok: true };
  }
  /* 追加する前に、過去の月を何か月分・いくら登録することになるかを確認する */
  function backfillPreview(data, inp, todayStr) {
    var tmp = { expenses: clone(data.expenses), recurringSkips: [], recurringExpenses: [] };
    var rec = { id: "preview", name: inp.name, category: "", day: inp.day, amounts: [{ from: inp.startMonth, amount: inp.amount }], periods: [{ from: inp.startMonth, to: inp.endMonth || null }] };
    if (rules.recurring(rec).length) return { months: 0, total: 0 };
    tmp.recurringExpenses.push(rec); var before = tmp.expenses.length; generateRecurring(tmp, todayStr);
    var made = tmp.expenses.slice(before);
    return { months: made.length, total: made.reduce(function (t, e) { return t + e.amount; }, 0) };
  }

  NAVI.data = {
    generateRecurring: generateRecurring, upcomingRecurring: upcomingRecurring, recurringMonthlyTotal: recurringMonthlyTotal, addRecurring: addRecurring,
    setRecurringAmount: setRecurringAmount, stopRecurring: stopRecurring, resumeRecurring: resumeRecurring, deleteExpense: deleteExpense, deleteRecurring: deleteRecurring,
    backfillPreview: backfillPreview, recActiveIn: recActiveIn, recAmountFor: recAmountFor, recDate: recDate,
    applyEntry: applyEntry, deleteEntry: deleteEntry, openJobsFor: openJobsFor, makeClient: makeClient, cleanupJobs: cleanupJobs,
    rules: rules, LIMITS: LIMITS, migrationProblems: migrationProblems, selfCheck: selfCheck, freezeActual: freezeActual, applyRestore: applyRestore, getRaw: getRaw, safeParse: safeParse,
    ideaToClient: ideaToClient, skillToIdeaDraft: skillToIdeaDraft, learnedSuggestions: learnedSuggestions,
    syncClients: syncClients,
    serialize: serialize, writeRaw: writeRaw, copyKeys: copyKeys,
    APP: APP, SCHEMA: SCHEMA, KEY1: KEY1, KEY2: KEY2,
    uid: uid, clone: clone, blankData: blankData, validateData: validateData,
    isV1: isV1, migrateV1: migrateV1, mergeMigrated: mergeMigrated, toNum: toNum,
    exportBackup: exportBackup, parseBackup: parseBackup,
    loadAll: loadAll, save: save, clearAll: clearAll,
    csvWorkLogs: csvWorkLogs, csvRevenues: csvRevenues, csvExpenses: csvExpenses, csvCell: csvCell
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
