/* 課題診断・改善ガイド(ルールベース。外部APIは使わない)。
   数字だけで課題を断定しない: 本人の回答と記録の数字を並べて「検討材料」として出す。
   依存度などに目安の基準値は設けない(基準は本人の「最低限確保したい売上」との比較のみ)。 */
(function (root) {
  "use strict";
  var NAVI = (root.NAVI = root.NAVI || {});
  var C = function () { return NAVI.calc; };
  var isNum = function (v) { return typeof v === "number" && isFinite(v); };

  var QUESTIONS = [
    { key: "new_work", q: "新しい仕事や取引先を見つけるのに苦労している" },
    { key: "continuing", q: "単発で終わる依頼が多く、継続につながりにくい" },
    { key: "low_price", q: "仕事の量や手間に対して、報酬が低いと感じる" },
    { key: "long_hours", q: "1件あたりの作業に時間がかかりすぎていると感じる" },
    { key: "no_capacity", q: "依頼があっても、時間が足りず受けられないことがある" },
    { key: "dependency", q: "一つの取引先がなくなると、収入が大きく減ってしまう" },
    { key: "narrow", q: "今の仕事内容のままでは、目標に届かないと感じる" },
    { key: "future", q: "将来の収入に不安がある" }
  ];
  var ANSWERS = [[0, "当てはまらない"], [1, "少し当てはまる"], [2, "かなり当てはまる"]];

  /* 最初に取り組めること(目安)と、関連するナビの機能 */
  var GUIDE = {
    new_work: { first: "これまでの仕事で身についたことを書き出し、見せられる実績を2〜3個選ぶ。仕事を探している場所を1つ増やす案も考えてみる。", related: [["skills", "知識・経験の棚卸し(自己紹介・実績)"], ["ideas", "新しい仕事の可能性(相談の記録)"], ["clients", "取引先・収入源(獲得経路の確認)"]] },
    continuing: { first: "取引先を「単発」と「継続」に分け、継続につながった仕事の共通点を探す。", related: [["clients", "取引先・収入源"]] },
    low_price: { first: "直近の仕事の報酬・作業時間・時間あたり売上を取引先別に確認し、単価・仕事量・仕事内容のどこを見直すか1つ決める。", related: [["clients", "取引先・収入源"], ["sim", "売上改善シミュレーション"], ["analysis", "売上・時間分析"]] },
    long_hours: { first: "1件の仕事を作業の工程に分けて、いちばん時間がかかっている作業を1つ見つける。", related: [["efficiency", "仕事の効率化"], ["analysis", "売上・時間分析(時間の内訳)"], ["sim", "売上改善シミュレーション"]] },
    no_capacity: { first: "今月の作業時間と使える時間を確認し、引き受け方(納期の調整・仕事量)を見直す。", related: [["efficiency", "仕事の効率化"], ["analysis", "売上・時間分析"], ["style", "自分の副業スタイル(譲れない条件)"]] },
    dependency: { first: "最大の取引先がなくなった場合に残る売上と、最低限確保したい売上を比べ、今から準備できることを1つ決める。今の取引先を辞める必要はありません。", related: [["clients", "取引先・収入源(依存度)"]] },
    narrow: { first: "今ある知識や経験を書き出し、目標との差を埋める方法(単価・仕事量・仕事の種類)のうち、試せるものを1つ選ぶ。", related: [["skills", "知識・経験の棚卸し"], ["ideas", "新しい仕事の可能性"], ["sim", "売上改善シミュレーション"]] },
    future: { first: "今の収入を支える時間と、将来の収入を育てる時間の使い方を見直し、小さく試せることを1つ決める。将来の収入源で成果が出る保証はありません。", related: [["analysis", "売上・時間分析(時間の使い道)"], ["log", "記録(作業の目的)"]] }
  };

  /* 記録の数字から、各課題の「検討材料」を作る。flagged は目標や本人設定との比較で明らかな場合のみ */
  function signals(data, ym) {
    var c = C(), out = {};
    N_KEYS().forEach(function (k) { out[k] = { flagged: false, evidence: [] }; });
    var m = c.monthSummary(data, ym);
    if (m.source === "なし") return { sig: out, month: m, hasData: false };
    var g = c.goalMetrics(data.profile, m);
    if (isNum(g.required) && isNum(m.rateAll)) {
      var below = m.rateAll < g.required;
      var msg = "今の時間あたり売上は" + c.yen(m.rateAll) + "、目標に必要な額は" + c.yen(g.required) + "です。";
      ["narrow", "low_price", "long_hours"].forEach(function (k) { out[k].evidence.push(msg); if (below) out[k].flagged = true; });
    }
    if (isNum(g.projected) && isNum(data.profile.targetMonthlySales) && g.projected < data.profile.targetMonthlySales) {
      out.narrow.evidence.push("今の働き方のままの想定売上(" + c.yen(g.projected) + ")は、目標(" + c.yen(data.profile.targetMonthlySales) + ")に届きません(試算)。");
      out.narrow.flagged = true;
    }
    if (isNum(g.remainingMinutes) && g.remainingMinutes < 0) {
      out.no_capacity.evidence.push("今月の作業時間が、使える時間を" + c.duration(-g.remainingMinutes) + "超えています。");
      out.no_capacity.flagged = true;
    }
    var dep = c.dependency(c.clientBreakdown(data, ym), data.profile.minMonthlySales);
    if (dep) {
      out.dependency.evidence.push("最大の取引先(" + dep.topName + ")は売上の" + dep.share + "%。なくなった場合に残る売上は" + c.yen(dep.remaining) + "です。");
      if (isNum(dep.diffToMin)) {
        if (dep.diffToMin < 0) { out.dependency.evidence.push("最低限確保したい売上を" + c.yen(-dep.diffToMin) + "下回ります。"); out.dependency.flagged = true; }
        else out.dependency.evidence.push("最低限確保したい売上は上回っています。");
      } else out.dependency.evidence.push("「最低限確保したい売上」を設定すると、比較できます。");
    }
    var kinds = Object.create(null); kinds["単発"] = 0; kinds["継続"] = 0; var tot = 0;
    c.clientBreakdown(data, ym).forEach(function (r) {
      var cl = data.clients.filter(function (x) { return x.id === r.id; })[0];
      if (cl && cl.kind in kinds) { kinds[cl.kind] += r.sales; tot += r.sales; }
    });
    if (tot > 0) out.continuing.evidence.push("区分を設定した取引先の売上のうち、単発 " + Math.round((kinds["単発"] * 100) / tot) + "% / 継続 " + Math.round((kinds["継続"] * 100) / tot) + "%です。");
    var goals = c.minutesByGoal(data, ym);
    out.future.evidence.push("今月、将来の収入を育てる作業の記録は" + c.duration(goals.future) + "です(理想の配分はありません)。");
    return { sig: out, month: m, hasData: true };
  }
  function N_KEYS() { return QUESTIONS.map(function (q) { return q.key; }); }

  /* answers: {key: 0|1|2}。回答と数字を合わせて、検討する課題を並べる(上位3件を「検討したい課題」とする) */
  function diagnose(data, answers, ym) {
    var s = signals(data, ym), items = [];
    var chapters = NAVI.ISSUES;
    QUESTIONS.forEach(function (q, i) {
      var answered = answers && answers[q.key] !== undefined && answers[q.key] !== null;
      var a = Number(answered ? answers[q.key] : 0) || 0;
      var sg = s.sig[q.key];
      var explicitNo = answered && a === 0;          // 本人が「当てはまらない」と答えた課題は、数字だけで候補にしない
      var score = a + (sg.flagged && !explicitNo ? 1 : 0);
      var meta = chapters.filter(function (x) { return x.key === q.key; })[0];
      var reasons = [];
      if (a === 2) reasons.push("あなたの回答:かなり当てはまる");
      else if (a === 1) reasons.push("あなたの回答:少し当てはまる");
      items.push({ key: q.key, label: meta.label, chapter: meta.chapter, answer: a, answered: answered, explicitNo: explicitNo, flagged: sg.flagged, score: score, order: i, reasons: reasons, evidence: sg.evidence, first: GUIDE[q.key].first, related: GUIDE[q.key].related });
    });
    var ranked = items.filter(function (x) { return x.score >= 1; }).sort(function (a, b) { return b.score - a.score || a.order - b.order; });
    ranked.slice(0, 3).forEach(function (x) { x.suggested = true; });
    return { items: items, ranked: ranked, hasData: s.hasData };
  }

  /* 期間の記録から、売上以外の成果も含めて自動で拾う(入力はいらない) */
  function achievements(data, from, to) {
    var c = C(), out = [], pr = c.comparisonFor(from, to).prev;
    var cur = c.rangeSummary(data, from, to), prev = c.rangeSummary(data, pr.from, pr.to);
    if (isNum(prev.minutes) && isNum(cur.minutes) && prev.minutes > 0 && cur.minutes < prev.minutes && isNum(cur.sales) && isNum(prev.sales) && cur.sales >= prev.sales)
      out.push("売上を保ったまま、作業時間が" + c.duration(prev.minutes - cur.minutes) + "減りました。");
    if (isNum(prev.rateAll) && isNum(cur.rateAll) && cur.rateAll > prev.rateAll)
      out.push("時間あたり売上が" + c.yen(prev.rateAll) + "から" + c.yen(cur.rateAll) + "になりました。");
    var firstSeen = Object.create(null);
    data.revenues.concat(data.workLogs).forEach(function (r) { if (r.clientId && (!firstSeen[r.clientId] || r.date < firstSeen[r.clientId])) firstSeen[r.clientId] = r.date; });
    var nc = data.clients.filter(function (cl) { var f = firstSeen[cl.id]; return f && f >= from && f <= to; }).map(function (cl) { return cl.name; });
    if (nc.length) out.push("新しい取引先との記録が始まりました(" + nc.join("、") + ")。");
    var done = data.actions.filter(function (a) { return a.status === "完了" && a.doneOn && a.doneOn >= from && a.doneOn <= to; });
    if (done.length) out.push("行動計画を" + done.length + "件、完了しました。");
    var sk = data.skills.filter(function (s) { return s.createdAt && s.createdAt >= from && s.createdAt <= to; });
    if (sk.length) out.push("知識・経験の棚卸しに" + sk.length + "件を追加しました。");
    var ef = data.efficiency.filter(function (e) { return e.createdAt && e.createdAt >= from && e.createdAt <= to; });
    if (ef.length) out.push("仕事の効率化を" + ef.length + "件、整理しました。");
    var d1 = c.dependency(c.rangeClientBreakdown(data, from, to), null), d0 = c.dependency(c.rangeClientBreakdown(data, pr.from, pr.to), null);
    if (d1 && d0 && d1.share < d0.share) out.push("最大の取引先への依存度が" + d0.share + "%から" + d1.share + "%になりました。");
    var idea = data.ideas.filter(function (i) { return i.createdAt && i.createdAt >= from && i.createdAt <= to; });
    if (idea.length) out.push("新しい仕事の可能性を" + idea.length + "件、記録しました。");
    return out;
  }

  /* ホームの「気づき」:記録した数字から、重要なものを最大3件まで。数字だけで原因は断定しない */
  function insights(data, ym, nowStr) {
    var c = C(), out = [], nowYm = c.ymOf(nowStr), isNow = ym === nowYm;
    var cp = c.comparePeriods(ym, nowStr), cur = c.rangeSummary(data, cp.cur.from, cp.cur.to), prev = c.rangeSummary(data, cp.prev.from, cp.prev.to);
    var ms = c.monthSummary(data, ym), g = c.goalMetrics(data.profile, ms), p = data.profile;
    var curLabel = isNow ? "今月" : Number(ym.slice(5)) + "月", prevLabel = cp.mode === "sameDay" ? "前月の同日時点" : Number(c.addMonthsYM(ym, -1).slice(5)) + "月";
    if (isNum(cur.rateAll) && isNum(prev.rateAll)) {
      var diff = cur.rateAll - prev.rateAll;
      out.push({ label: "時間あたり売上", text: prevLabel + "は" + c.yen(prev.rateAll) + "、" + curLabel + "は" + c.yen(cur.rateAll) + "です" + (diff === 0 ? "(同じです)。" : "(" + c.yen(Math.abs(diff)) + (diff > 0 ? "上がっています" : "下がっています") + ")。"), link: "analysis", linkLabel: "分析へ" });
    }
    var dep = c.dependency(c.clientBreakdown(data, ym), p.minMonthlySales);
    if (dep) {
      var t = "売上の" + dep.share + "%が" + dep.topName + "からの仕事です。" + dep.topName + "の仕事がなくなった場合、現在の記録上では" + c.yen(dep.remaining) + "の売上が残ります。";
      if (isNum(dep.diffToMin)) t += "最低限確保したい売上(" + c.yen(p.minMonthlySales) + ")" + (dep.diffToMin >= 0 ? "は上回っています。" : "を下回ります。");
      out.push({ label: "取引先", text: t, link: "clients", linkLabel: "取引先へ" });
    }
    if (isNum(g.required) && isNum(p.targetMonthlySales) && isNum(p.availableMinutesPerMonth)) {
      out.push({ label: "目標との関係", text: "月" + c.duration(p.availableMinutesPerMonth) + "で" + c.yen(p.targetMonthlySales) + "を目指す場合、時間あたり" + c.yen(g.required) + "の売上が必要です" + (isNum(ms.rateAll) ? "(" + curLabel + "は" + c.yen(ms.rateAll) + "です)。" : "。"), link: "analysis", linkLabel: "分析へ" });
    }
    if (isNum(p.availableMinutesPerMonth) && p.availableMinutesPerMonth > 0 && isNum(ms.minutes)) {
      var pct = Math.round((ms.minutes / p.availableMinutesPerMonth) * 1000) / 10;
      out.push({ label: "時間の使い方", text: ms.minutes > p.availableMinutesPerMonth ? curLabel + "は、副業に使える時間を" + c.duration(ms.minutes - p.availableMinutesPerMonth) + "超えています。" : curLabel + "は、副業に使える時間の" + pct + "%を使用しています。", link: "analysis", linkLabel: "分析へ" });
    }
    return out.slice(0, 3);
  }

  NAVI.guide = { insights: insights, achievements: achievements, QUESTIONS: QUESTIONS, ANSWERS: ANSWERS, GUIDE: GUIDE, signals: signals, diagnose: diagnose };
})(typeof globalThis !== "undefined" ? globalThis : this);
