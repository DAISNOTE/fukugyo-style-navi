/* 章タイトル・課題の定義。記事の章タイトルが変わったらここだけ直す。
   載せてよいのは章番号・タイトル・機能名のみ(有料章の本文は載せない)。 */
(function (root) {
  "use strict";
  var NAVI = (root.NAVI = root.NAVI || {});

  NAVI.CHAPTERS = [
    { n: 1, title: "副業を頑張っているのに、なぜ稼げないのか", features: [["style", "自分の副業スタイル"], ["skills", "知識・経験の棚卸し"]] },
    { n: 2, title: "自分の生活と副業の現在地を把握する", features: [["style", "自分の副業スタイル"], ["analysis", "売上・時間分析"], ["sim", "売上改善シミュレーション"], ["diagnosis", "課題診断"]] },
    { n: 3, title: "500円から月10万円へ。信頼を積み上げ、仕事を育てる", features: [["clients", "取引先・収入源"], ["sim", "売上改善シミュレーション"]] },
    { n: 4, title: "月10万円を稼いでも、なぜ不安がなくならなかったのか", features: [["clients", "取引先・収入源(依存度)"]] },
    { n: 5, title: "限られた時間で、より多くの仕事をこなす", features: [["efficiency", "仕事の効率化"], ["analysis", "売上・時間分析(時間の内訳)"]] },
    { n: 6, title: "自分の知識が必要とされる場所を探す", features: [["skills", "知識・経験の棚卸し(自己紹介・実績)"], ["ideas", "新しい仕事の可能性(相談の記録)"]] },
    { n: 7, title: "今ある知識と経験から、新しい仕事を生み出す", features: [["skills", "知識・経験の棚卸し"], ["ideas", "新しい仕事の可能性"]] },
    { n: 8, title: "今の収入と、将来の収入源を育てる", features: [["analysis", "売上・時間分析(時間の使い道)"], ["log", "記録(作業の目的)"]] },
    { n: 9, title: "自分なりの副業スタイルを育て続ける", features: [["diagnosis", "課題診断"], ["actions", "行動計画"], ["log", "記録"]] }
  ];

  NAVI.chapterLabel = function (n) {
    var c = NAVI.CHAPTERS.filter(function (x) { return x.n === n; })[0];
    return c ? "参考:副業スタイル 第" + n + "章" : "";
  };

  /* 課題診断の8項目(代表確認済み 2026-12-14) */
  NAVI.ISSUES = [
    { key: "new_work", label: "新しい仕事が見つからない", chapter: 6 },
    { key: "continuing", label: "継続案件が少ない", chapter: 3 },
    { key: "low_price", label: "単価が低い", chapter: 3 },
    { key: "long_hours", label: "作業時間が長い", chapter: 5 },
    { key: "no_capacity", label: "依頼はあるが対応できる時間がない", chapter: 5 },
    { key: "dependency", label: "一つの取引先への依存が大きい", chapter: 4 },
    { key: "narrow", label: "今の仕事内容では目標に届かない・仕事の幅が狭い", chapter: 7 },
    { key: "future", label: "将来の収入に不安がある", chapter: 8 }
  ];

  /* 作業の目的(3分類) */
  NAVI.GOALS = [
    { key: "earn", label: "今の収入を得る" },
    { key: "grow", label: "今の収入を伸ばす" },
    { key: "future", label: "将来の収入を育てる" }
  ];

  NAVI.DEFAULT_WORK_TYPES = [
    { name: "制作・執筆", goal: "earn", actual: true },
    { name: "営業・案件探し", goal: "grow", actual: false },
    { name: "クライアントとの連絡", goal: "earn", actual: false },
    { name: "修正・納品", goal: "earn", actual: true },
    { name: "事務作業", goal: "earn", actual: false },
    { name: "業務改善", goal: "grow", actual: false },
    { name: "学習", goal: "future", actual: false },
    { name: "コンテンツ制作", goal: "future", actual: false },
    { name: "その他", goal: "earn", actual: false }
  ];

  NAVI.DEFAULT_EXPENSE_CATEGORIES = ["ソフト・ツール", "通信費", "書籍・学習", "機材", "その他"];
  NAVI.PAYMENT_STATUSES = ["未請求", "請求済", "入金済"];
  NAVI.ACTION_STATUSES = ["未着手", "進行中", "完了", "保留"];
  NAVI.PRIORITIES = ["高", "中", "低"];
  NAVI.SKILL_CATEGORIES = ["知識", "技術", "経験", "実績", "信頼", "仕組み", "つながり"];
  NAVI.IDEA_STATUSES = ["アイデア", "調査中", "準備中", "相談・提案中", "受注", "実践中", "完了", "保留", "見送り"];
  NAVI.IDEA_GROUPS = [["検討", ["アイデア", "調査中", "準備中"]], ["進行", ["相談・提案中", "受注", "実践中"]], ["終了・保留", ["完了", "保留", "見送り"]]];
  NAVI.ORIGINS = ["自分で思いついた", "相談された", "募集を見つけた"];
  NAVI.FREED_USES = ["今の収入を得る", "今の収入を伸ばす", "将来の収入を育てる", "家族・休息の時間"];
  NAVI.DECISIONS = ["今の方法を続ける", "やり方を変える", "仕事の幅を広げる", "今の仕事を見直す"];
  NAVI.REVIEW_KINDS = ["週", "月", "任意"];
  NAVI.SOURCE_TYPES = ["受託", "資産型", "その他"];
  NAVI.UNIT_TYPES = ["1件", "1文字", "1時間", "月額", "その他"];
})(typeof globalThis !== "undefined" ? globalThis : this);
