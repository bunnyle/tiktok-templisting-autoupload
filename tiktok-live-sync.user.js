// ==UserScript==
// @name         TikTok Live小助手 · 後台同步
// @namespace    bunnyle.tiktok.live.sync
// @version      1.3
// @description  讓 TikTok Live小助手在後台同步商品庫，不用彈出視窗。只負責連線，不會讀取或改動 TikTok 頁面。
// @author       Lok
// @match        https://shop.tiktok.com/streamer/live/*
// @match        https://*.netlify.app/listing-sync.html*
// @updateURL    https://raw.githubusercontent.com/bunnyle/tiktok-templisting-autoupload/main/tiktok-live-sync.user.js
// @downloadURL  https://raw.githubusercontent.com/bunnyle/tiktok-templisting-autoupload/main/tiktok-live-sync.user.js
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_addValueChangeListener
// @connect      securetoken.googleapis.com
// @connect      firestore.googleapis.com
// @run-at       document-idle
// @noframes
// ==/UserScript==

/* TikTok 頁面的安全規則不准小助手直接連外面的伺服器，所以由這個獨立的小腳本代為連線。
   - 登入：第一次在 listing-sync.html 登入後，把「登入憑證」存在 Tampermonkey 裡（TikTok 頁面讀不到，也不會存密碼）。
   - 之後小助手用 postMessage 請它讀寫商品庫（tk/__lib）和圖片（tk/__limg_…），不碰其他資料。 */
(function () {
  'use strict';
  const VER = '1.3', send = (m) => window.postMessage(m, location.origin);

  /* ---------- 同步頁：取得登入憑證 ---------- */
  if (/\.netlify\.app$/.test(location.hostname)) {
    const want = GM_getValue('want', null); // 只接受小助手剛剛打開的那個網址，別的網站不行
    if (!want || want.origin !== location.origin || Date.now() - want.t > 15 * 60e3) return;
    const read = () => new Promise((res) => {
      const q = indexedDB.open('firebaseLocalStorageDb');
      q.onupgradeneeded = () => { q.transaction.abort(); }; // 還沒登入過：不要自己建立一個空的
      q.onerror = () => res(null);
      q.onsuccess = () => {
        const db = q.result; if (!db.objectStoreNames.contains('firebaseLocalStorage')) { db.close(); return res(null); }
        const g = db.transaction('firebaseLocalStorage').objectStore('firebaseLocalStorage').getAll();
        g.onsuccess = () => { db.close(); const v = (g.result || []).map((x) => x && x.value).find((x) => x && x.uid && x.apiKey && x.stsTokenManager && x.stsTokenManager.refreshToken); res(v || null); };
        g.onerror = () => { db.close(); res(null); };
      };
    });
    let n = 0;
    const iv = setInterval(async () => {
      if (++n > 1500) return clearInterval(iv);
      const v = await read().catch(() => null); if (!v) return;
      clearInterval(iv);
      try {
        const aud = JSON.parse(atob(v.stsTokenManager.accessToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).aud;
        GM_setValue('cred', { key: v.apiKey, project: aud, refresh: v.stsTokenManager.refreshToken, user: String(v.email || '').replace(/@.*/, '') }); GM_deleteValue('want');
      } catch (e) { console.warn('[後台同步] 取得登入失敗', e); }
    }, 200);
    return;
  }

  /* ---------- 連線 ---------- */
  const http = (method, url, headers, data) => new Promise((ok, no) => GM_xmlhttpRequest({
    method, url, headers, data, anonymous: true, timeout: 60000,
    onload: (r) => { let j = null; try { j = JSON.parse(r.responseText); } catch (e) { /* 空 */ } ok({ s: r.status, j }); },
    onerror: () => no(new Error('連不上伺服器，請檢查網絡')), ontimeout: () => no(new Error('伺服器太久沒有回應')),
  }));
  let tok = null, tokP = null;
  const cred = () => GM_getValue('cred', null);
  const state = () => send({ type: 'ttfbg-state', v: VER, ok: !!cred(), user: (cred() || {}).user || '' });
  const token = () => {
    const c = cred(); if (!c) return Promise.reject(new Error('還沒登入'));
    if (tok && tok.ref === c.refresh && tok.exp > Date.now() + 60e3) return Promise.resolve(tok.id);
    return tokP ||= (async () => {
      const r = await http('POST', 'https://securetoken.googleapis.com/v1/token?key=' + encodeURIComponent(c.key), { 'Content-Type': 'application/x-www-form-urlencoded' }, 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(c.refresh));
      if (r.s === 400) { GM_deleteValue('cred'); tok = null; state(); throw new Error('登入已失效，請再按一次同步重新登入'); }
      if (r.s !== 200 || !r.j || !r.j.id_token) throw new Error('登入伺服器出錯（' + r.s + '）');
      const nr = r.j.refresh_token || c.refresh; if (nr !== c.refresh) GM_setValue('cred', { ...c, refresh: nr });
      tok = { id: r.j.id_token, exp: Date.now() + (+r.j.expires_in || 3600) * 1000, ref: nr }; return tok.id;
    })().finally(() => { tokP = null; });
  };
  const enc = (v) => (typeof v === 'string' ? { stringValue: v } : typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v }) : v == null ? { nullValue: null } : { mapValue: { fields: encF(v) } });
  const encF = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, enc(v)]));
  const dec = (v) => ('stringValue' in v ? v.stringValue : 'booleanValue' in v ? v.booleanValue : 'integerValue' in v ? +v.integerValue : 'doubleValue' in v ? +v.doubleValue : 'timestampValue' in v ? Date.parse(v.timestampValue) : 'mapValue' in v ? decF(v.mapValue.fields) : null);
  const decF = (f) => Object.fromEntries(Object.entries(f || {}).map(([k, v]) => [k, dec(v)]));
  const root = () => `projects/${cred().project}/databases/(default)/documents`;
  const bad = (r) => new Error(r.s === 403 ? '這個帳號沒有寫入權限，或資料庫規則不允許' : r.s === 429 ? '今天的資料庫用量已滿' : `伺服器出錯（${r.s}${r.j && r.j.error ? ' ' + (r.j.error.status || '') : ''}）`);
  async function get(path, mask) {
    const t = await token(), r = await http('GET', `https://firestore.googleapis.com/v1/${root()}/${path}${mask ? '?mask.fieldPaths=' + mask : ''}`, { Authorization: 'Bearer ' + t });
    if (r.s === 404) return null; if (r.s !== 200) throw bad(r);
    return { d: decF(r.j.fields), time: r.j.updateTime };
  }
  async function commit(writes) {
    const t = await token(), r = await http('POST', `https://firestore.googleapis.com/v1/${root()}:commit`, { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, JSON.stringify({ writes }));
    if (r.s === 200) return true;
    if (r.s === 409 || (r.s === 400 && r.j && r.j.error && r.j.error.status === 'FAILED_PRECONDITION')) return false; // 剛好有別台先寫了
    throw bad(r);
  }

  /* ---------- 商品庫讀寫（和 listing-sync.html 用同一份資料、同一套規則）---------- */
  const CK = 700000, txt = (v, n) => String(v == null ? '' : v).slice(0, n), F = ['cat', 'qty', 'weight', 'h', 'w', 'l', 'auc'];
  const item = (v) => { const o = { name: txt(v.name, 300) }; for (const f of F) o[f] = txt(v[f], 300); o.battery = !!v.battery; o.mt = +v.mt || Date.now(); o.sha = /^[0-9a-f]{64}$/.test(v.sha || '') ? v.sha : ''; return o; };
  const keyOf = async (name) => { const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(name).replace(/\s*-\s*\{PT\}\s*-\s*\{DATE\}\s*$/, '').replace(/[*＊]/g, '').replace(/\s+/g, ' ').trim().toLowerCase())); return 'k' + [...new Uint8Array(h)].slice(0, 12).map((x) => x.toString(16).padStart(2, '0')).join(''); };
  const sha = (h) => { if (!/^[0-9a-f]{64}$/.test(h || '')) throw new Error('圖片編號不對'); return h; };
  let ME = GM_getValue('me', ''); if (!ME) { ME = Math.random().toString(36).slice(2, 12); GM_setValue('me', ME); }
  const seen = {};
  const OPS = {
    /* 直播總覽：tk/__board_<開播日期> 一份文件，裡面每個 Room ID 一格。
       別台電腦正在上傳同一間就不寫；它超過 150 秒沒有更新才接手（只看「有沒有變」，不比對兩台電腦的時鐘） */
    async room(d) {
      if (!/^\d{15,21}$/.test(d.id || '') || !/^\d{8}$/.test(d.day || '') || !Number.isFinite(d.gmv)) throw new Error('直播間資料不對');
      const k = 'r' + d.id, path = 'tk/__board_' + d.day, x = await get(path, 'rooms.' + k), cur = x && x.d.rooms && x.d.rooms[k];
      if (cur && cur.by !== ME) { const s = seen[k]; if (!s || s.seq !== cur.seq) { seen[k] = { seq: cur.seq, t: Date.now() }; return { role: 'follow' }; } if (Date.now() - s.t < 150000) return { role: 'follow' }; }
      const o = { id: d.id, label: txt(d.label, 40), start: Math.round(+d.start || 0), by: ME, seq: Math.random().toString(36).slice(2) };
      if (cur && cur.start) o.start = cur.start;
      if (/^[\w.]{2,30}$/.test(d.acct || '')) o.acct = d.acct;
      for (const f of ['gmv', 'items', 'viewers', 'clicks', 'ttr', 'imp', 'views', 'gpm', 'cmt', 'fol', 'avgv']) if (Number.isFinite(d[f])) o[f] = d[f];
      const m = 'm' + Math.floor(Date.now() / 300000), mask = Object.keys(o).map((f) => `rooms.${k}.${f}`).concat(`rooms.${k}.hist.${m}`, 'board'); // 每 5 分鐘留一點，用來算每小時
      await commit([{ update: { name: root() + '/' + path, fields: encF({ board: d.day, rooms: { [k]: { ...o, hist: { [m]: txt(d.gmv + '|' + (o.items || 0) + '|' + Date.now(), 60) } } } }) }, updateMask: { fieldPaths: mask }, updateTransforms: [{ fieldPath: `rooms.${k}.srv`, setToServerValue: 'REQUEST_TIME' }] }]);
      return { role: 'lead' };
    },
    async peek() { const x = await get('tk/__lib', 'upAt'); return { upAt: x ? x.d.upAt || 0 : 0 }; },
    async get() { const x = await get('tk/__lib'); return x ? { items: x.d.items || {}, del: x.d.del || {}, upAt: x.d.upAt || 0 } : { items: {}, del: {}, upAt: 0 }; },
    async put(d) {
      const put = [], del = [];
      for (const v of (d.put || []).slice(0, 2000)) if (v && v.name) put.push([await keyOf(v.name), item(v), String(v.was || '')]);
      for (const v of (d.del || []).slice(0, 2000)) if (v && v.n) del.push([await keyOf(v.n), { n: txt(v.n, 300), t: +v.t || Date.now() }, String(v.was || '')]);
      for (let i = 0; i < 6; i++) {
        const x = await get('tk/__lib'), have = (x && x.d.items) || {}, dead = (x && x.d.del) || {}, rev = (k) => (have[k] ? have[k].rev || '0' : '');
        const items = {}, dl = {}, mask = [], revs = []; let stale = 0, deleted = 0;
        for (const [k, v, was] of put) { if (rev(k) !== was) { stale++; continue; } const o = { ...v, rev: Math.random().toString(36).slice(2, 10) + Date.now().toString(36) }; items[k] = o; mask.push('items.' + k); revs.push([v.name, o.rev]); if (dead[k]) mask.push('del.' + k); }
        for (const [k, v, was] of del) { if (items[k]) continue; if (rev(k) !== was) { stale++; continue; } if (have[k]) { mask.push('items.' + k); deleted++; } dl[k] = v; mask.push('del.' + k); }
        if (!mask.length) return { revs, stale, deleted, upAt: x ? x.d.upAt || 0 : 0 };
        // 只寫 updateMask 列出的欄位：列出但沒有值 = 刪除那一個，其他商品完全不碰
        const upAt = Math.max(Date.now(), ((x && x.d.upAt) || 0) + 1), doc = { upAt, by: cred().user || '' }; if (Object.keys(items).length) doc.items = items; if (Object.keys(dl).length) doc.del = dl;
        if (await commit([{ update: { name: root() + '/tk/__lib', fields: encF(doc) }, updateMask: { fieldPaths: [...new Set(mask), 'upAt', 'by'] }, currentDocument: x ? { updateTime: x.time } : { exists: false } }])) return { revs, stale, deleted, upAt, prev: x ? x.d.upAt || 0 : 0 };
        await new Promise((r) => setTimeout(r, 200 + Math.random() * 500));
      }
      throw new Error('同時有太多電腦在寫入，請稍後再試');
    },
    async 'img-put'(d) {
      const h = sha(d.sha), data = String(d.data || ''); if (!data || data.length > 8e6 || !/^image\/(jpeg|png|webp|gif)$/.test(d.mime || '')) throw new Error('圖片太大或格式不支援');
      const n = Math.ceil(data.length / CK), w = [];
      for (let i = 0; i < n; i++) w.push({ update: { name: `${root()}/tk/__limg_${h}_${i}`, fields: encF({ limg: h, i, n, d: data.slice(i * CK, (i + 1) * CK), ...(i ? {} : { mime: d.mime, w: +d.w || 0, h: +d.h || 0, name: txt(d.name, 80) }) }) } });
      if (!await commit(w)) throw new Error('圖片存不到，請再試一次'); return {};
    },
    async 'img-get'(d) {
      const h = sha(d.sha), a = await get(`tk/__limg_${h}_0`); if (!a) throw new Error('伺服器裡找不到這張圖片'); let s = a.d.d;
      for (let i = 1; i < a.d.n; i++) { const x = await get(`tk/__limg_${h}_${i}`); if (!x) throw new Error('圖片資料不完整'); s += x.d.d; }
      return { mime: a.d.mime, w: a.d.w, h: a.d.h, name: a.d.name, data: s };
    },
  };
  window.addEventListener('message', async (ev) => {
    const d = ev.data; if (ev.origin !== location.origin || !d || typeof d !== 'object') return;
    if (d.type === 'ttfbg-hello') return state();
    if (d.type === 'ttfbg-want') { if (/^https:\/\/[a-z0-9-]+\.netlify\.app$/.test(d.origin || '')) GM_setValue('want', { origin: d.origin, t: Date.now() }); return; }
    if (d.type !== 'ttfbg-ask' || !Object.prototype.hasOwnProperty.call(OPS, d.op)) return;
    try { send({ type: 'ttf-lib-re', rid: d.rid, ok: true, ...await OPS[d.op](d) }); } catch (e) { send({ type: 'ttf-lib-re', rid: d.rid, ok: false, err: (e && e.message) || String(e) }); }
  });
  GM_addValueChangeListener('cred', () => state()); // 登入視窗剛拿到憑證：馬上通知小助手
  state();
})();
