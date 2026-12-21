/* 副業スタイルナビ — パスコードロック(端末内データの暗号化)
   ブラウザ標準の Web Crypto だけを使う。外部ライブラリ・通信なし。
   仕組み:ランダムなデータ鍵(DEK)でデータを AES-GCM 暗号化し、DEK を「パスコード由来の鍵」と「復元用コード由来の鍵」の
   2通りで包んで保存する。パスコード変更は包み直すだけ。どちらも失うと復元できない(開発側にも復元手段はない)。 */
(function () {
  "use strict";
  var NAVI = (window.NAVI = window.NAVI || {});
  var APP_TAG = "fukugyo-style-navi";
  var PASS_ITER = 600000, REC_ITER = 100000;       // 復元用コードは十分ランダムなので、反復は少なめ
  var ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";     // 0/O、1/I など紛らわしい文字を除いた32文字
  var MIN_PASS = 8;

  function subtle() { try { return window.crypto && window.crypto.subtle ? window.crypto.subtle : null; } catch (e) { return null; } }
  function available() { return !!subtle() && !!window.crypto.getRandomValues && typeof TextEncoder !== "undefined"; }
  function rnd(n) { var a = new Uint8Array(n); window.crypto.getRandomValues(a); return a; }
  function b64(buf) { var a = new Uint8Array(buf), s = ""; for (var i = 0; i < a.length; i++) s += String.fromCharCode(a[i]); return btoa(s); }
  function unb64(s) { var bin = atob(s), a = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return a; }
  function enc(s) { return new TextEncoder().encode(s); }

  function deriveKek(secret, salt, iter) {
    return subtle().importKey("raw", enc(secret.normalize("NFKC")), "PBKDF2", false, ["deriveKey"]).then(function (base) {
      return subtle().deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: salt, iterations: iter }, base, { name: "AES-GCM", length: 256 }, false, ["wrapKey", "unwrapKey"]);
    });
  }
  function wrapDek(dek, secret, iter) {
    var salt = rnd(16), iv = rnd(12);
    return deriveKek(secret, salt, iter).then(function (kek) { return subtle().wrapKey("raw", dek, kek, { name: "AES-GCM", iv: iv }); })
      .then(function (wk) { return { salt: b64(salt), iv: b64(iv), wk: b64(wk), iter: iter }; });
  }
  function unwrapDek(w, secret) {
    return deriveKek(secret, unb64(w.salt), w.iter).then(function (kek) {
      return subtle().unwrapKey("raw", unb64(w.wk), kek, { name: "AES-GCM", iv: unb64(w.iv) }, { name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
    });
  }
  function encryptJson(dek, json) {
    var iv = rnd(12);
    return subtle().encrypt({ name: "AES-GCM", iv: iv, additionalData: enc(APP_TAG) }, dek, enc(json)).then(function (ct) { return { iv: b64(iv), ct: b64(ct) }; });
  }
  function decryptJson(dek, e) {
    return subtle().decrypt({ name: "AES-GCM", iv: unb64(e.iv), additionalData: enc(APP_TAG) }, dek, unb64(e.ct)).then(function (pt) { return new TextDecoder().decode(pt); });
  }
  function pack(wraps, body) { return JSON.stringify({ app: APP_TAG, enc: 1, kdf: "PBKDF2-SHA256", p: wraps.p, r: wraps.r, iv: body.iv, ct: body.ct }); }

  function newRecoveryCode() {
    var out = "", a = rnd(20);
    for (var i = 0; i < 20; i++) { out += ALPHABET.charAt(a[i] % 32); if (i % 4 === 3 && i < 19) out += "-"; }
    return out;
  }
  function normCode(c) { return String(c || "").toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/0/g, "O").replace(/1/g, "I"); }
  // 復元用コードの表記ゆれ(ハイフン・空白・小文字)を吸収。0/O、1/Iは、そもそもコードに含まれない
  function codeSecret(c) { return normCode(c); }

  var COMMON = ["password", "passw0rd", "p@ssw0rd", "qwertyui", "qwertyuiop", "asdfghjk", "zxcvbnm1", "1q2w3e4r", "1qaz2wsx", "iloveyou", "letmein1", "welcome1", "admin123", "abc12345", "12341234", "123456789", "1234567890", "987654321", "00000000", "11111111", "12345678", "87654321", "password1", "password123", "qwerty123", "minecraft", "sideb1z!"];
  /* 推測されやすい簡単なパスコードの理由(なければ null)。強さの保証ではなく、明らかに弱いものを止めるための確認 */
  function weakReason(p) {
    if (typeof p !== "string") return "pass";
    var q = p.toLowerCase();
    if (/^(.)\1+$/.test(q)) return "same";
    for (var n = 1; n <= 4; n++) { if (q.length % n === 0 && q.length / n >= 2 && q === new Array(q.length / n + 1).join(q.slice(0, n))) return "repeat"; }
    var asc = true, desc = true;
    for (var i = 1; i < q.length; i++) { var d = q.charCodeAt(i) - q.charCodeAt(i - 1); if (d !== 1) asc = false; if (d !== -1) desc = false; }
    if (q.length >= 4 && (asc || desc)) return "sequence";
    if (COMMON.indexOf(q) >= 0) return "common";
    return null;
  }
  function validPass(p) { return typeof p === "string" && p.length >= MIN_PASS && p.length <= 200 && weakReason(p) === null; }
  /* 暗号化データの形式を厳密に確認する(壊れた・書き換えられたデータで、極端な反復回数などによる固まりを防ぐ) */
  function b64len(x) { try { return typeof x === "string" && x.length <= 40000000 ? unb64(x).length : -1; } catch (e) { return -1; } }
  function validWrap(w, min) { return !!w && typeof w === "object" && b64len(w.salt) === 16 && b64len(w.iv) === 12 && b64len(w.wk) === 48 && Number.isInteger(w.iter) && w.iter >= min && w.iter <= 2000000; }
  function validEnvelope(o) { return !!o && typeof o === "object" && o.enc === 1 && o.app === APP_TAG && o.kdf === "PBKDF2-SHA256" && validWrap(o.p, PASS_ITER) && validWrap(o.r, REC_ITER) && b64len(o.iv) === 12 && b64len(o.ct) >= 16 && b64len(o.ct) <= 30000000; }
  function isEnvelope(s) { try { return validEnvelope(JSON.parse(s)); } catch (e) { return false; } }
  function parseEnv(envelope) { var o; try { o = JSON.parse(envelope); } catch (e) { throw new Error("badenvelope"); } if (!validEnvelope(o)) throw new Error("badenvelope"); return o; }

  /* 新しくロックを設定する。{ envelope, recoveryCode, session } を返す */
  function create(json, passcode) {
    if (!available()) return Promise.reject(new Error("unavailable"));
    if (!validPass(passcode)) return Promise.reject(new Error("weak"));
    var code = newRecoveryCode(), dek;
    return subtle().generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]).then(function (k) {
      dek = k;
      return Promise.all([wrapDek(dek, passcode, PASS_ITER), wrapDek(dek, codeSecret(code), REC_ITER)]);
    }).then(function (w) {
      var wraps = { p: w[0], r: w[1] };
      return encryptJson(dek, json).then(function (body) { return { envelope: pack(wraps, body), recoveryCode: code, session: { dek: dek, wraps: wraps } }; });
    });
  }
  /* パスコードで開く。{ json, session }。パスコードが違うと reject(Error("badpass")) */
  function unlock(envelope, passcode) {
    var o; try { o = parseEnv(envelope); } catch (e) { return Promise.reject(e); }
    return unwrapDek(o.p, String(passcode || "")).then(function (dek) {
      return decryptJson(dek, o).then(function (json) { return { json: json, session: { dek: dek, wraps: { p: o.p, r: o.r } } }; }, function () { throw new Error("baddata"); });   // 鍵は開けたが、データ本体が壊れている
    }, function () { throw new Error("badpass"); });
  }
  /* 復元用コードで開き、新しいパスコードに付け替える。{ json, envelope, session } */
  function unlockWithRecovery(envelope, code, newPass) {
    if (!validPass(newPass)) return Promise.reject(new Error("weak"));
    var o; try { o = parseEnv(envelope); } catch (e) { return Promise.reject(e); }
    return unwrapDek(o.r, codeSecret(code)).catch(function () { throw new Error("badcode"); }).then(function (dek) {
      return decryptJson(dek, o).catch(function () { throw new Error("baddata"); }).then(function (json) {
        return wrapDek(dek, newPass, PASS_ITER).then(function (wp) {
          var wraps = { p: wp, r: o.r };
          return { json: json, envelope: pack(wraps, { iv: o.iv, ct: o.ct }), session: { dek: dek, wraps: wraps } };
        });
      });
    });
  }
  /* 開いている間の保存用。同じ鍵で毎回新しい iv を使って暗号化する */
  function seal(session, json) { return encryptJson(session.dek, json).then(function (body) { return pack(session.wraps, body); }); }
  /* パスコード変更(現在のパスコードの確認は呼び出し側で unlock 済み)。新しい session と、包み直した封筒を返す */
  function rewrap(session, json, newPass) {
    if (!validPass(newPass)) return Promise.reject(new Error("weak"));
    return wrapDek(session.dek, newPass, PASS_ITER).then(function (wp) {
      var s2 = { dek: session.dek, wraps: { p: wp, r: session.wraps.r } };
      return seal(s2, json).then(function (env) { return { envelope: env, session: s2 }; });
    });
  }
  NAVI.lock = { weakReason: weakReason, validEnvelope: validEnvelope, available: available, create: create, unlock: unlock, unlockWithRecovery: unlockWithRecovery, seal: seal, rewrap: rewrap, isEnvelope: isEnvelope, validPass: validPass, MIN_PASS: MIN_PASS, normCode: normCode, _iter: { PASS_ITER: PASS_ITER, REC_ITER: REC_ITER } };
})();
