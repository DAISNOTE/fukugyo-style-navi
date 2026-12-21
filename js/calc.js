/* 計算ロジック(画面から独立した純関数)。
   金額は整数円、時間は分で扱う。未入力は null、0 は 0 として区別する。 */
(function (root) {
  "use strict";
  var NAVI = (root.NAVI = root.NAVI || {});

  var isNum = function (v) { return typeof v === "number" && isFinite(v); };
  var pos = function (v) { return isNum(v) && v > 0; };
  var pad2 = function (n) { return (n < 10 ? "0" : "") + n; };
  /* 集計用の辞書。"constructor" や "__proto__" などの名前があっても壊れない */
  function dict() { return Object.create(null); }
  /* 安全に扱える整数の範囲を超える計算は、誤った値を返さず null にする */
  function safeNum(n) { return isNum(n) && Math.abs(n) <= Number.MAX_SAFE_INTEGER ? n : null; }

  /* ---------- 日付(必ずローカル日付。UTCにしない) ---------- */
  function todayLocal(now) {
    var d = now || new Date();
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
  }
  function isValidDate(s) {
    if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    var p = s.split("-").map(Number);
    var d = new Date(p[0], p[1] - 1, p[2]);
    return d.getFullYear() === p[0] && d.getMonth() === p[1] - 1 && d.getDate() === p[2];
  }
  function ymOf(dateStr) { return String(dateStr).slice(0, 7); }
  function addMonthsYM(ym, n) {
    var p = ym.split("-").map(Number);
    var d = new Date(p[0], p[1] - 1 + n, 1);
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1);
  }
  function daysInMonth(ym) {
    var p = ym.split("-").map(Number);
    return new Date(p[0], p[1], 0).getDate();
  }
  function firstDow(ym) {
    var p = ym.split("-").map(Number);
    return new Date(p[0], p[1] - 1, 1).getDay();
  }

  /* ---------- 基本の指標 ---------- */
  /* 実作業かどうか。記録時点の値(actual)を優先し、古い記録だけ今の設定で判断する */
  function isActualLog(l, data) {
    if (typeof l.actual === "boolean") return l.actual;
    var t = ((data.settings && data.settings.workTypes) || []).filter(function (x) { return x.name === l.type; })[0];
    return !!(t && t.actual);
  }
  function sum(arr, f) { var s = 0; for (var i = 0; i < arr.length; i++) s += f(arr[i]); return s; }

  /* 必要な時間あたり売上 = 目標売上 ÷ 使える時間。円未満切り上げ(整数演算で誤差なし) */
  function requiredRate(target, availMin) {
    if (!pos(target) || !pos(availMin)) return null;
    var n = safeNum(target * 60);
    if (n === null) return null;
    var q = Math.floor(n / availMin);
    return q * availMin >= n ? q : q + 1;
  }
  /* 実績の時間あたり売上 = 売上 ÷ 時間。四捨五入 */
  function actualRate(sales, min) {
    if (!isNum(sales) || !pos(min)) return null;
    var n = safeNum(sales * 60);
    return n === null ? null : Math.round(n / min);
  }
  function profit(sales, expense) {
    if (!isNum(sales)) return null;
    return sales - (isNum(expense) ? expense : 0);
  }
  /* 達成率(%)。小数1位まで */
  function achievement(sales, target) {
    if (!isNum(sales) || !pos(target)) return null;
    var n = safeNum(sales * 1000);
    return n === null ? null : Math.round(n / target) / 10;
  }
  function gap(target, sales) {
    if (!isNum(target) || !isNum(sales)) return null;
    return target - sales;
  }
  /* 現在の働き方を維持した場合の想定売上(試算) */
  function projectedSales(sales, min, availMin) {
    if (!isNum(sales) || !pos(min) || !pos(availMin)) return null;
    var n = safeNum(sales * availMin);
    return n === null ? null : Math.round(n / min);
  }
  /* 現在の時間あたり売上のまま目標に届くのに必要な時間(分・切り上げ) */
  function minutesNeededAtCurrentRate(target, sales, min) {
    if (!pos(target) || !pos(sales) || !pos(min)) return null;
    var n = safeNum(target * min);
    return n === null ? null : Math.ceil(n / sales);
  }
  /* 必要な時間 = 目標 ÷ 時間あたり売上(分・切り上げ) */
  function minutesForTarget(target, rate) {
    if (!pos(target) || !pos(rate)) return null;
    return Math.ceil((target * 60) / rate);
  }

  /* ---------- 月ごとの集計(実績の記録だけから計算) ---------- */
  function inMonth(rec, ym) { return ymOf(rec.date) === ym; }

  function inRange(rec, from, to) { return rec.date >= from && rec.date <= to; }
  function rangeSummary(data, from, to) {
    var revs = data.revenues.filter(function (r) { return inRange(r, from, to); });
    var exps = data.expenses.filter(function (r) { return inRange(r, from, to); });
    var logs = data.workLogs.filter(function (r) { return inRange(r, from, to); });
    var sales = revs.length ? sum(revs, function (r) { return r.amount; }) : null;
    var expense = exps.length ? sum(exps, function (r) { return r.amount; }) : null;
    var minutes = logs.length ? sum(logs, function (r) { return r.minutes; }) : null;
    var minutesActual = logs.length
      ? sum(logs.filter(function (l) { return isActualLog(l, data); }), function (r) { return r.minutes; })
      : null;
    return {
      from: from, to: to,
      source: revs.length || exps.length || logs.length ? "実績" : "なし",
      sales: sales, expense: expense, expenseRecorded: exps.length > 0, profit: profit(sales, expense),
      minutes: minutes, minutesActual: minutesActual,
      rateAll: actualRate(sales, minutes), rateActual: actualRate(sales, minutesActual),
      revenueCount: revs.length, logCount: logs.length
    };
  }
  function monthSummary(data, ym) {
    var m = rangeSummary(data, ym + "-01", ym + "-31");
    m.ym = ym;
    return m;
  }

  /* 振り返り・気づき用の比較期間:月全体なら前の暦月、それ以外は直前の同じ日数 */
  function comparisonFor(from, to) {
    var ym = from.slice(0, 7);
    if (from === ym + "-01" && to === ym + "-" + pad2(daysInMonth(ym))) return { mode: "month", prev: monthRange(addMonthsYM(ym, -1)) };
    return { mode: "range", prev: prevRange(from, to) };
  }

  /* 今月は「前月の同日時点」と比べる。過去の月は、月全体どうしで比べる */
  function comparePeriods(ym, todayStr) {
    var cur, prevYm = addMonthsYM(ym, -1), mode;
    if (ymOf(todayStr) === ym) {
      var day = Number(todayStr.slice(8, 10)), pd = Math.min(day, daysInMonth(prevYm));
      cur = { from: ym + "-01", to: todayStr }; mode = "sameDay";
      return { mode: mode, cur: cur, prev: { from: prevYm + "-01", to: prevYm + "-" + pad2(pd) } };
    }
    var mr = monthRange(ym), pr = monthRange(prevYm);
    return { mode: "full", cur: mr, prev: pr };
  }

  /* ---------- 期間(週・月・任意)の道具 ---------- */
  function parseDate(s) { var p = s.split("-").map(Number); return new Date(p[0], p[1] - 1, p[2], 12); }
  function fmtDate(d) { return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()); }
  function addDays(s, n) { var d = parseDate(s); d.setDate(d.getDate() + n); return fmtDate(d); }
  function diffDays(a, b) { return Math.round((parseDate(b) - parseDate(a)) / 86400000); }
  function weekStart(s) { var d = parseDate(s), dow = (d.getDay() + 6) % 7; return addDays(s, -dow); }
  function weekRange(s) { var f = weekStart(s); return { from: f, to: addDays(f, 6) }; }
  function monthRange(ym) { return { from: ym + "-01", to: ym + "-" + pad2(daysInMonth(ym)) }; }
  function prevRange(from, to) { var len = diffDays(from, to) + 1, pt = addDays(from, -1); return { from: addDays(pt, -(len - 1)), to: pt }; }

  /* 実績が1件もない月に、初回設定の概算を「概算」として返す */
  function monthViewWithBaseline(data, ym, nowYm) {
    var m = monthSummary(data, ym);
    if (m.source === "なし" && ym === (nowYm || ymOf(todayLocal())) && data.baseline && (isNum(data.baseline.sales) || isNum(data.baseline.minutes))) {
      var s = isNum(data.baseline.sales) ? data.baseline.sales : null;
      var t = isNum(data.baseline.minutes) ? data.baseline.minutes : null;
      return Object.assign({}, m, {
        source: "概算", sales: s, minutes: t, minutesActual: null,
        profit: null, rateAll: actualRate(s, t), rateActual: null
      });
    }
    return m;
  }

  /* 目標に対する指標 */
  function goalMetrics(profile, m) {
    var target = profile.targetMonthlySales;
    var avail = profile.availableMinutesPerMonth;
    return {
      required: requiredRate(target, avail),
      gap: gap(target, m.sales),
      achievement: achievement(m.sales, target),
      projected: projectedSales(m.sales, m.minutes, avail),
      neededMinutes: minutesNeededAtCurrentRate(target, m.sales, m.minutes),
      remainingMinutes: isNum(avail) && isNum(m.minutes) ? avail - m.minutes : null
    };
  }

  /* 作業の種類別の時間(分) */
  function minutesByType(data, ym) {
    var map = dict();
    data.workLogs.filter(function (l) { return inMonth(l, ym); }).forEach(function (l) {
      map[l.type] = (map[l.type] || 0) + l.minutes;
    });
    return Object.keys(map).map(function (k) { return { type: k, minutes: map[k] }; })
      .sort(function (a, b) { return b.minutes - a.minutes; });
  }
  /* 作業の目的別の時間(分) */
  function minutesByGoal(data, ym) {
    var map = { earn: 0, grow: 0, future: 0, none: 0 };
    data.workLogs.filter(function (l) { return inMonth(l, ym); }).forEach(function (l) {
      var k = l.goal === "earn" || l.goal === "grow" || l.goal === "future" ? l.goal : "none";
      map[k] += l.minutes;
    });
    return map;
  }

  /* ---------- 取引先別 ---------- */
  var NONE = "__none";
  function rangeClientBreakdown(data, from, to) {
    var rows = dict();
    function row(id) {
      if (!rows[id]) {
        var c = id === NONE ? null : data.clients.filter(function (x) { return x.id === id; })[0];
        rows[id] = { id: id, name: id === NONE ? "取引先未設定" : c ? c.name : "(削除済みの取引先)", sales: 0, minutes: 0, hasSales: false };
      }
      return rows[id];
    }
    data.revenues.filter(function (r) { return inRange(r, from, to); }).forEach(function (r) {
      var x = row(r.clientId || NONE); x.sales += r.amount; x.hasSales = true;
    });
    data.workLogs.filter(function (l) { return inRange(l, from, to); }).forEach(function (l) {
      row(l.clientId || NONE).minutes += l.minutes;
    });
    var list = Object.keys(rows).map(function (k) { return rows[k]; });
    var total = sum(list, function (r) { return r.sales; });
    list.forEach(function (r) {
      r.share = total > 0 ? Math.round((r.sales * 1000) / total) / 10 : null;
      r.rate = actualRate(r.hasSales ? r.sales : null, r.minutes);
    });
    return list.sort(function (a, b) { return b.sales - a.sales; });
  }
  function clientBreakdown(data, ym) { return rangeClientBreakdown(data, ym + "-01", ym + "-31"); }

  /* 最大の取引先への依存度。未設定の取引先は最大の候補にしない */
  function dependency(rows, minSales) {
    var total = sum(rows, function (r) { return r.sales; });
    var named = rows.filter(function (r) { return r.id !== NONE && r.sales > 0; });
    if (!named.length || total <= 0) return null;
    var top = named.reduce(function (a, b) { return b.sales > a.sales ? b : a; });
    var remaining = total - top.sales;
    return {
      topId: top.id, topName: top.name, topSales: top.sales,
      share: Math.round((top.sales * 1000) / total) / 10,
      remaining: remaining,
      freedMinutes: top.minutes,
      diffToMin: isNum(minSales) ? remaining - minSales : null,
      clientCount: named.length
    };
  }

  /* 取引先(または全体)の月の実績から、シミュレーションの「現在」を作る材料 */
  function clientFacts(data, ym, clientId) {
    var revs = data.revenues.filter(function (r) { return inMonth(r, ym) && (clientId ? r.clientId === clientId : true); });
    var logs = data.workLogs.filter(function (l) { return inMonth(l, ym) && (clientId ? l.clientId === clientId : true); });
    var total = sum(revs, function (r) { return r.amount; });
    var actualMin = sum(logs.filter(function (l) { return isActualLog(l, data); }), function (l) { return l.minutes; });
    var allMin = sum(logs, function (l) { return l.minutes; });
    return {
      count: revs.length, sales: total,
      avgPrice: revs.length ? Math.round(total / revs.length) : null,
      unitMinutes: revs.length && actualMin > 0 ? Math.round(actualMin / revs.length) : null,
      overheadMinutes: allMin - actualMin
    };
  }

  /* ---------- シミュレーション(実績には一切加算しない) ---------- */
  /* 未入力(null)は0として扱わない。必要な項目がそろわない計算は null(不明)にする。
     営業・連絡・事務の時間、新しい仕事の売上・時間は任意項目で、未入力なら含めない */
  function simulateSide(s) {
    var price = isNum(s.unitPrice) ? s.unitPrice : null, count = isNum(s.count) ? s.count : null, unitMin = isNum(s.unitMinutes) ? s.unitMinutes : null;
    var oh = isNum(s.overheadMinutes) ? s.overheadMinutes : 0, xs = isNum(s.extraSales) ? s.extraSales : 0, xm = isNum(s.extraMinutes) ? s.extraMinutes : 0;
    var sales = price !== null && count !== null ? safeNum(price * count + xs) : null;
    var workMin = count !== null && unitMin !== null ? safeNum(count * unitMin + xm) : null;
    var total = workMin !== null ? workMin + oh : null;
    return { sales: sales, workMinutes: workMin, totalMinutes: total, rate: actualRate(sales, total) };
  }
  function simulate(before, after, profile) {
    var b = simulateSide(before), a = simulateSide(after);
    var avail = profile ? profile.availableMinutesPerMonth : null;
    var target = profile ? profile.targetMonthlySales : null;
    return {
      before: b, after: a,
      remainingMinutes: isNum(avail) && a.totalMinutes !== null ? avail - a.totalMinutes : null,
      fitsInAvailable: isNum(avail) && a.totalMinutes !== null ? a.totalMinutes <= avail : null,
      gapToTarget: isNum(target) && a.sales !== null ? target - a.sales : null
    };
  }
  function extraUnitsFitting(remainingMin, unitMin) {
    if (!isNum(remainingMin) || !pos(unitMin) || remainingMin < 0) return 0;
    return Math.floor(remainingMin / unitMin);
  }

  /* ---------- 効率化 ---------- */
  /* actualKind: none=実測なし / partial=一部の工程だけ実測(残りは改善前の時間で計算) / full=すべての工程を実測 */
  function efficiencySummary(steps, monthlyCount) {
    var before = 0, target = 0, actual = 0, hasActual = false, hasTarget = false, measured = 0, total = 0;
    steps.forEach(function (s) {
      var counted = isNum(s.beforeMin) || isNum(s.targetMin) || isNum(s.actualMin);
      if (counted) total++;
      before += isNum(s.beforeMin) ? s.beforeMin : 0;
      if (isNum(s.targetMin)) hasTarget = true;
      target += isNum(s.targetMin) ? s.targetMin : (isNum(s.beforeMin) ? s.beforeMin : 0);
      if (isNum(s.actualMin)) { actual += s.actualMin; hasActual = true; measured++; }
      else actual += isNum(s.beforeMin) ? s.beforeMin : 0;
    });
    var cnt = isNum(monthlyCount) ? monthlyCount : null;
    var savedByTarget = hasTarget ? before - target : null;
    var savedActual = hasActual ? before - actual : null;
    var best = hasActual ? savedActual : savedByTarget;
    return {
      beforeTotal: before, targetTotal: hasTarget ? target : null,
      actualTotal: hasActual ? actual : null,
      savedByTarget: savedByTarget, savedActual: savedActual,
      measuredSteps: measured, totalSteps: total, actualKind: !hasActual ? "none" : measured >= total ? "full" : "partial",
      monthlySavedMinutes: cnt === null || best === null ? null : best * cnt
    };
  }
  function rateChange(fee, beforeMin, afterMin, count) {
    return {
      before: actualRate(fee, beforeMin),
      after: actualRate(fee, afterMin),
      freedMinutes: isNum(count) ? (beforeMin - afterMin) * count : null
    };
  }

  /* ---------- 依頼(案件)と、記録の行 ---------- */
  function normTitle(t) {
    return String(t || "").replace(/[Ａ-Ｚａ-ｚ０-９]/g, function (ch) { return String.fromCharCode(ch.charCodeAt(0) - 0xFEE0); })
      .replace(/\u3000/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
  }
  /* 売上(納品)が記録された依頼は「納品済」。続く依頼(keepOpen)は「進行中」のまま */
  function jobStatus(data, job) {
    var hasRev = data.revenues.some(function (r) { return r.jobId === job.id; });
    return hasRev && !job.keepOpen ? "納品済" : "進行中";
  }
  /* 依頼ごとの集計。月をまたぐ依頼も分割せず1行。ym を指定すると、その月に記録がある依頼だけを、「この月の分」つきで返す */
  function jobsOverview(data, ym) {
    var from = ym + "-01", to = ym + "-31", wBy = dict(), rBy = dict();
    data.workLogs.forEach(function (x) { if (x.jobId) (wBy[x.jobId] = wBy[x.jobId] || []).push(x); });
    data.revenues.forEach(function (x) { if (x.jobId) (rBy[x.jobId] = rBy[x.jobId] || []).push(x); });
    var cByid = dict(); data.clients.forEach(function (c) { cByid[c.id] = c; });
    return data.jobs.map(function (job) {
      var ws = wBy[job.id] || [], rs = rBy[job.id] || [];
      var dates = ws.concat(rs).map(function (x) { return x.date; }).sort();
      if (!dates.length) return null;
      var wm = ws.filter(function (x) { return inRange(x, from, to); }), rm = rs.filter(function (x) { return inRange(x, from, to); });
      if (!wm.length && !rm.length) return null;
      var minutes = sum(ws, function (x) { return x.minutes; }), sales = sum(rs, function (x) { return x.amount; });
      var cl = job.clientId ? cByid[job.clientId] : null;
      return {
        id: job.id, title: job.title, clientId: job.clientId || null, clientName: cl ? cl.name : "",
        firstDate: dates[0], lastDate: dates[dates.length - 1],
        minutes: minutes, sales: sales, hasSales: rs.length > 0,
        rate: rs.length > 0 && minutes > 0 ? actualRate(sales, minutes) : null,
        status: rs.length > 0 && !job.keepOpen ? "納品済" : "進行中",
        monthMinutes: sum(wm, function (x) { return x.minutes; }), monthSales: sum(rm, function (x) { return x.amount; })
      };
    }).filter(Boolean).sort(function (a, b) { return a.lastDate < b.lastDate ? 1 : a.lastDate > b.lastDate ? -1 : 0; });
  }
  /* 記録の一覧用の行。統合入力の記録(entryId)は1行、旧データの作業・売上は別々の行(自動では組み合わせない) */
  function entryRows(data, from, to) {
    var rows = [], byEntry = dict(), wByE = dict(), rByE = dict();
    data.workLogs.forEach(function (w) { if (w.entryId) wByE[w.entryId] = w; });
    data.revenues.forEach(function (r) { if (r.entryId) rByE[r.entryId] = r; });
    data.workLogs.forEach(function (w) {
      var pair = w.entryId ? rByE[w.entryId] : null;
      if (!inRange(w, from, to) && !(pair && inRange(pair, from, to))) return;
      if (w.entryId) { byEntry[w.entryId] = byEntry[w.entryId] || { kind: "entry", entryId: w.entryId }; byEntry[w.entryId].work = w; }
      else rows.push({ kind: "work", date: w.date, rec: w });
    });
    data.revenues.forEach(function (r) {
      var pair = r.entryId ? wByE[r.entryId] : null;
      if (!inRange(r, from, to) && !(pair && inRange(pair, from, to))) return;
      if (r.entryId) { byEntry[r.entryId] = byEntry[r.entryId] || { kind: "entry", entryId: r.entryId }; byEntry[r.entryId].revenue = r; }
      else rows.push({ kind: "revenue", date: r.date, rec: r });
    });
    Object.keys(byEntry).forEach(function (k) { var e = byEntry[k]; e.date = (e.work || e.revenue).date; rows.push(e); });
    return rows.sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
  }

  /* ---------- 表示用 ---------- */
  function yen(n) { return isNum(n) ? Math.round(n).toLocaleString("ja-JP") + "円" : "—"; }
  function duration(min) {
    if (!isNum(min)) return "—";
    if (min < 0) return "−" + duration(-min);
    var h = Math.floor(min / 60), m = Math.round(min % 60);
    if (m === 60) { h += 1; m = 0; }
    if (h === 0 && m > 0) return m + "分";
    return m ? h + "時間" + m + "分" : h + "時間";
  }
  function percent(p) { return isNum(p) ? p + "%" : "—"; }
  function hoursToMinutes(h) { return isNum(h) ? Math.round(h * 60) : null; }
  function minutesToHours(min) { return isNum(min) ? Math.round((min / 60) * 100) / 100 : null; }

  NAVI.calc = {
    NONE: NONE,
    todayLocal: todayLocal, isValidDate: isValidDate, ymOf: ymOf, addMonthsYM: addMonthsYM,
    daysInMonth: daysInMonth, firstDow: firstDow,
    requiredRate: requiredRate, actualRate: actualRate, profit: profit, achievement: achievement, gap: gap,
    projectedSales: projectedSales, minutesNeededAtCurrentRate: minutesNeededAtCurrentRate,
    minutesForTarget: minutesForTarget,
    rangeSummary: rangeSummary, rangeClientBreakdown: rangeClientBreakdown, addDays: addDays, diffDays: diffDays, weekStart: weekStart, weekRange: weekRange, monthRange: monthRange, prevRange: prevRange,
    comparePeriods: comparePeriods, comparisonFor: comparisonFor, normTitle: normTitle, jobsOverview: jobsOverview, entryRows: entryRows, jobStatus: jobStatus,
    monthSummary: monthSummary, monthViewWithBaseline: monthViewWithBaseline, goalMetrics: goalMetrics,
    minutesByType: minutesByType, minutesByGoal: minutesByGoal,
    clientBreakdown: clientBreakdown, dependency: dependency, clientFacts: clientFacts,
    simulate: simulate, simulateSide: simulateSide, extraUnitsFitting: extraUnitsFitting,
    efficiencySummary: efficiencySummary, rateChange: rateChange,
    yen: yen, duration: duration, percent: percent, hoursToMinutes: hoursToMinutes, minutesToHours: minutesToHours
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
