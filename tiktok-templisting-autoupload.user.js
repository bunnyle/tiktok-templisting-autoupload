// ==UserScript==
// @name         TikTok Live小助手 / TikTok Live Helper
// @namespace    lok.laliquidation
// @author       Lok
// @copyright    2026 Lok. All rights reserved.
// @version      7.64
// @description  TikTok LIVE Manager：商品庫 + 一鍵自動上架 temporary listing（繁/简/EN）
// @match        https://shop.tiktok.com/streamer/live/*
// @updateURL    https://raw.githubusercontent.com/bunnyle/tiktok-templisting-autoupload/main/tiktok-templisting-autoupload.user.js
// @downloadURL  https://raw.githubusercontent.com/bunnyle/tiktok-templisting-autoupload/main/tiktok-templisting-autoupload.user.js
// @homepageURL  https://github.com/bunnyle/tiktok-templisting-autoupload
// @grant        none
// @run-at       document-start
// ==/UserScript==

/* ---------- 網路記錄（越早裝越好）：記下 TikTok 收到的資料，給「網路診斷」用 ----------
   只留在這一頁的記憶體裡，不會傳到任何地方；按「網路診斷」才會存成檔案。 */
(function () {
  'use strict';
  if (window.__ttNet) return;
  const NET = window.__ttNet = { buf: [], bytes: 0, socks: [], http: {}, t0: Date.now(), on: true };
  const MAX_BYTES = 1024 * 1024, MAX_ONE = 100 * 1024;
  const cleanUrl = (u) => { try { const x = new URL(String(u), location.href); return x.origin + x.pathname + (x.search ? '?' + [...x.searchParams.keys()].join('&') : ''); } catch (e) { return String(u).split('?')[0]; } };
  // 直播間編號：只從 TikTok 自己的請求網址裡看 room_id
  const seeRoom = (u) => { const m = /[?&]room_id=(\d{15,21})(?:&|$)/.exec(String(u || '')); if (m) NET.room = m[1]; };
  const push = (e) => {
    NET.buf.push(e); NET.bytes += e.len || 0;
    while (NET.bytes > MAX_BYTES && NET.buf.length > 20) { const o = NET.buf.shift(); NET.bytes -= o.len || 0; }
  };
  const record = (src, url, data) => {
    try {
      if (!NET.on) return;
      const e = { src, url, t: Date.now() };
      if (typeof data === 'string') { e.kind = 'text'; e.text = data.length > MAX_ONE ? data.slice(0, MAX_ONE) : data; e.len = e.text.length; e.full = data.length; }
      else if (data instanceof ArrayBuffer) { e.kind = 'bin'; e.full = data.byteLength; e.bytes = new Uint8Array(data.slice(0, MAX_ONE)); e.len = e.bytes.length; }
      else if (data && data.buffer instanceof ArrayBuffer) { e.kind = 'bin'; e.full = data.byteLength; e.bytes = new Uint8Array(data.buffer.slice(data.byteOffset, data.byteOffset + Math.min(data.byteLength, MAX_ONE))); e.len = e.bytes.length; }
      else if (typeof Blob !== 'undefined' && data instanceof Blob) { e.kind = 'bin'; e.full = data.size; e.len = Math.min(data.size, MAX_ONE); data.slice(0, MAX_ONE).arrayBuffer().then((b) => { e.bytes = new Uint8Array(b); }).catch(() => {}); }
      else return;
      push(e);
    } catch (er) { /* 記錄失敗不影響頁面 */ }
  };
  NET.record = record;
  // WebSocket：新開的連線 + 已經開了的連線（它一發送心跳就會被認出來）
  try {
    const WS = window.WebSocket, seen = new WeakSet();
    const attach = (ws, how) => {
      if (!ws || seen.has(ws)) return; seen.add(ws);
      seeRoom(ws.url);
      const info = { url: cleanUrl(ws.url), how, n: 0, bytes: 0, bin: 0, t: Date.now() };
      NET.socks.push(info);
      ws.addEventListener('close', (ev) => { info.closed = Date.now(); info.code = ev.code; });
      ws.addEventListener('error', () => { info.err = Date.now(); });
      ws.addEventListener('message', (ev) => {
        info.last = Date.now();
        const d = ev.data; info.n++;
        const len = typeof d === 'string' ? d.length : (d && (d.byteLength || d.size)) || 0;
        info.bytes += len; if (typeof d !== 'string') info.bin++;
        record('ws', info.url, d);
        try { if (NET.onWs) NET.onWs(info.url, d); } catch (e) { /* 空 */ }
      });
    };
    if (WS && WS.prototype) {
      const send = WS.prototype.send;
      WS.prototype.send = function (...a) { try { attach(this, 'send'); } catch (e) { /* 空 */ } return send.apply(this, a); };
      const Wrapped = function (...a) { const ws = new WS(...a); try { attach(ws, 'new'); } catch (e) { /* 空 */ } return ws; };
      Wrapped.prototype = WS.prototype;
      for (const k of ['CONNECTING', 'OPEN', 'CLOSING', 'CLOSED']) Wrapped[k] = WS[k];
      try { Object.defineProperty(Wrapped, 'name', { value: 'WebSocket' }); } catch (e) { /* 空 */ }
      window.WebSocket = Wrapped;
    }
  } catch (e) { /* 空 */ }
  // fetch / XHR：只記可能和直播留言有關的網址
  const WANT = /webcast|\/im\/|chat|comment|message|room|auction|live|frontier|push/i;
  const SKIP = /\.(js|css|png|jpe?g|gif|webp|svg|woff2?|ttf|mp4|m3u8|ts|flv)(\?|$)|\/log|monitor|slardar|mcs\.|tea\.|\/collect|stat|report/i;
  // 預設不記 fetch / XHR 的內容（留言和訂單都在 WebSocket）；要查問題時在 Console 輸入 localStorage.ttfill_netfull=1 再重新整理
  let FULL = false; try { FULL = localStorage.getItem('ttfill_netfull') === '1'; } catch (e) { /* 空 */ }
  const wantUrl = (u) => FULL && WANT.test(u) && !SKIP.test(u);
  const POLL = /\/webcast\/im\/fetch/i; // WebSocket 斷了之後 TikTok 改用這個輪詢拿留言
  const WEB = /webcast|\/im\//i;
  const poll = (k, d) => { record('poll', k, d); try { if (NET.onPoll) NET.onPoll(k, d); } catch (e) { /* 空 */ } };
  const tally = (u) => { const k = cleanUrl(u); NET.http[k] = (NET.http[k] || 0) + 1; return k; };
  try {
    const f = window.fetch;
    if (f) window.fetch = function (...a) {
      const p = f.apply(this, a);
      try {
        const u = String((a[0] && a[0].url) || a[0] || ''); seeRoom(u);
        if (POLL.test(u)) p.then((res) => { try { const k = tally(u); res.clone().arrayBuffer().then((d) => poll(k, d)).catch(() => {}); } catch (e) { /* 空 */ } }).catch(() => {});
        else if (WEB.test(u) && !SKIP.test(u)) tally(u);
        if (wantUrl(u) && !POLL.test(u)) p.then((res) => { try { const k = tally(u); const ct = res.headers.get('content-type') || ''; const c = res.clone(); (/json|text/i.test(ct) ? c.text() : c.arrayBuffer()).then((d) => record('fetch', k, d)).catch(() => {}); } catch (e) { /* 空 */ } }).catch(() => {});
      } catch (e) { /* 空 */ }
      return p;
    };
  } catch (e) { /* 空 */ }
  try {
    const XO = XMLHttpRequest.prototype.open, XS = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (m, u, ...r) { try { this.__ttUrl = String(u || ''); } catch (e) { /* 空 */ } return XO.call(this, m, u, ...r); };
    XMLHttpRequest.prototype.send = function (...a) {
      try {
        const u = this.__ttUrl || ''; seeRoom(u);
        if (POLL.test(u)) this.addEventListener('load', () => { try { const k = tally(u); const rt = this.responseType; if (rt === 'arraybuffer') poll(k, this.response); else if (rt === 'blob') this.response.arrayBuffer().then((d) => poll(k, d)).catch(() => {}); else NET.pollText = (NET.pollText || 0) + 1; } catch (e) { /* 空 */ } });
        else if (WEB.test(u) && !SKIP.test(u)) tally(u);
        if (wantUrl(u) && !POLL.test(u)) this.addEventListener('load', () => { try { const k = tally(u); const rt = this.responseType; if (rt === '' || rt === 'text') record('xhr', k, this.responseText); else if (rt === 'arraybuffer') record('xhr', k, this.response); else if (rt === 'json') record('xhr', k, JSON.stringify(this.response)); else if (rt === 'blob') record('xhr', k, this.response); } catch (e) { /* 空 */ } });
      } catch (e) { /* 空 */ }
      return XS.apply(this, a);
    };
  } catch (e) { /* 空 */ }
})();

function ttfillMain() {
  'use strict';
  if (window.__ttfillLoaded) return; window.__ttfillLoaded = true;

  /* ---------------- 基本工具 ---------------- */
  const KEY = 'ttfill_queue_v1';
  const LOG = (...a) => console.log('[TT填表]', ...a);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const norm = (s) => (s || '').replace(/[*＊]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
  // 背景計時器：TikTok 視窗被遮住或切到別的分頁時，Chrome 會把普通計時器放慢到一分鐘一次；
  // 用 Worker 計時不會被這樣放慢。Worker 開不了（網站不允許）就退回普通計時器。
  const tickErr = {};
  // 量腳本自己用了多少時間（每分鐘結算一次），用來分辨是腳本還是 TikTok 頁面本身吃資源
  const perf = { by: {}, t0: Date.now(), last: null };
  const timed = (name, fn) => {
    const a = performance.now();
    try { return fn(); } finally {
      perf.by[name] = (perf.by[name] || 0) + performance.now() - a;
      const el = Date.now() - perf.t0;
      if (el >= 60000) { const tot = Object.values(perf.by).reduce((x, y) => x + y, 0); perf.last = { pct: tot / el * 100, by: Object.fromEntries(Object.entries(perf.by).map(([k, v]) => [k, Math.round(v)])), secs: Math.round(el / 1000) }; perf.by = {}; perf.t0 = Date.now(); }
    }
  };
  const perfNow = () => { const el = Math.max(1, Date.now() - perf.t0); const tot = Object.values(perf.by).reduce((x, y) => x + y, 0); return (el < 10000 && perf.last) ? perf.last.pct : tot / el * 100; };
  // 同時開了很多個直播間分頁時（每個分頁都各跑一份腳本），自動降低每個分頁的掃描頻率，省 CPU
  const tabId = Math.random().toString(36).slice(2, 8);
  const tabsN = () => {
    try { const o = JSON.parse(localStorage.getItem('ttf_tabs') || '{}'), now = Date.now(); let n = 0; for (const k in o) if (now - o[k] < 15000) n++; return Math.max(1, n); } catch (e) { return 1; }
  };
  const tabBeat = () => { try { const o = JSON.parse(localStorage.getItem('ttf_tabs') || '{}'), now = Date.now(); for (const k in o) if (now - o[k] > 30000) delete o[k]; o[tabId] = now; localStorage.setItem('ttf_tabs', JSON.stringify(o)); } catch (e) { /* 空 */ } };
  tabBeat(); setInterval(tabBeat, 5000);
  window.addEventListener('pagehide', () => { try { const o = JSON.parse(localStorage.getItem('ttf_tabs') || '{}'); delete o[tabId]; localStorage.setItem('ttf_tabs', JSON.stringify(o)); } catch (e) { /* 空 */ } });
  const slowBy = () => { const n = tabsN(); return n >= 4 ? 4 : n >= 3 ? 3 : n >= 2 ? 1.5 : 1; };   // 分頁越多，間隔越長

  function bgInterval(fn, ms, name) {
    const run = () => { try { fn(); tickErr[name] = null; } catch (e) { tickErr[name] = (e && e.message) || String(e); console.warn('[TTFill]', name, e); } };
    let beat = 0, w = null, url = null;
    try {
      url = URL.createObjectURL(new Blob([`setInterval(()=>postMessage(0),${ms})`], { type: 'text/javascript' }));
      w = new Worker(url);
      w.onmessage = () => { beat = Date.now(); run(); };
      w.onerror = () => { w = null; }; // 網站不允許 Worker：只用普通計時器
    } catch (e) { w = null; }
    // 普通計時器做後備：Worker 沒在跑（被網站擋掉）時由它來跑
    const iv = setInterval(() => { if (Date.now() - beat > ms * 2.5) run(); }, ms);
    return () => { clearInterval(iv); try { if (w) w.terminate(); if (url) URL.revokeObjectURL(url); } catch (e) { /* 空 */ } };
  }
  const visible = (el) => {
    if (!el || !el.getClientRects().length) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== 'hidden' && cs.display !== 'none' && cs.opacity !== '0';
  };
  async function waitFor(fn, timeout = 5000, step = 100) {
    const t = Date.now();
    while (Date.now() - t < timeout) {
      try { const r = fn(); if (r) return r; } catch (e) { /* 繼續等 */ }
      await sleep(step);
    }
    return null;
  }

  function loadState() {
    try { return JSON.parse(localStorage.getItem(KEY)) || { rows: [], idx: 0, auto: false }; }
    catch (e) { return { rows: [], idx: 0, auto: false }; }
  }
  function saveState() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* 無所謂 */ } }
  let state = loadState();
  let busy = false;

  /* ---------------- 語言 / Language ----------------
     L('繁體', 'English')：简体由繁體自動轉換 */
  const VER = '7.64'; // 要和上面的 @version 一致
  const T2S = {"並": "并", "併": "并", "來": "来", "個": "个", "備": "备", "傳": "传", "價": "价", "儲": "储", "內": "内", "兩": "两", "別": "别", "刪": "删", "剛": "刚", "動": "动", "匯": "汇", "區": "区", "問": "问", "啟": "启", "單": "单", "嗎": "吗", "嚴": "严", "圖": "图", "場": "场", "壓": "压", "夠": "够", "實": "实", "寫": "写", "寬": "宽", "尋": "寻", "對": "对", "層": "层", "帳": "帐", "帶": "带", "幟": "帜", "幾": "几", "庫": "库", "張": "张", "彈": "弹", "後": "后", "徑": "径", "從": "从", "態": "态", "憶": "忆", "應": "应", "掃": "扫", "換": "换", "擇": "择", "擊": "击", "擋": "挡", "據": "据", "擠": "挤", "擬": "拟", "敗": "败", "數": "数", "斷": "断", "於": "于", "時": "时", "暫": "暂", "會": "会", "東": "东", "桿": "杆", "條": "条", "構": "构", "標": "标", "樣": "样", "機": "机", "橫": "横", "檔": "档", "檢": "检", "欄": "栏", "歷": "历", "殘": "残", "殼": "壳", "氣": "气", "沒": "没", "淺": "浅", "測": "测", "準": "准", "濾": "滤", "瀏": "浏", "為": "为", "無": "无", "狀": "状", "獨": "独", "現": "现", "產": "产", "畫": "画", "當": "当", "發": "发", "監": "监", "盤": "盘", "確": "确", "碼": "码", "種": "种", "稱": "称", "穩": "稳", "簡": "简", "籤": "签", "紀": "纪", "約": "约", "紅": "红", "級": "级", "組": "组", "結": "结", "絕": "绝", "給": "给", "統": "统", "經": "经", "網": "网", "緊": "紧", "線": "线", "編": "编", "縮": "缩", "繼": "继", "續": "续", "腦": "脑", "腳": "脚", "舊": "旧", "蓋": "盖", "處": "处", "號": "号", "螢": "萤", "補": "补", "裝": "装", "裡": "里", "製": "制", "複": "复", "見": "见", "視": "视", "覽": "览", "訂": "订", "計": "计", "訊": "讯", "記": "记", "設": "设", "許": "许", "診": "诊", "評": "评", "詢": "询", "試": "试", "話": "话", "該": "该", "認": "认", "語": "语", "誤": "误", "誰": "谁", "調": "调", "請": "请", "論": "论", "謂": "谓", "譯": "译", "議": "议", "讀": "读", "變": "变", "讓": "让", "讚": "赞", "貼": "贴", "資": "资", "賣": "卖", "較": "较", "載": "载", "輪": "轮", "輯": "辑", "輸": "输", "轉": "转", "這": "这", "連": "连", "進": "进", "過": "过", "遠": "远", "遲": "迟", "選": "选", "還": "还", "邊": "边", "鈕": "钮", "鋰": "锂", "錄": "录", "錢": "钱", "錨": "锚", "錯": "错", "鍵": "键", "鎖": "锁", "鐘": "钟", "長": "长", "閃": "闪", "閉": "闭", "開": "开", "間": "间", "關": "关", "隨": "随", "雙": "双", "電": "电", "響": "响", "頁": "页", "頂": "顶", "項": "项", "預": "预", "領": "领", "頭": "头", "頻": "频", "題": "题", "顏": "颜", "類": "类", "顯": "显", "飾": "饰", "餘": "余", "馬": "马", "體": "体", "麵": "面", "點": "点", "齊": "齐", "綠": "绿", "競": "竞", "獲": "获", "滾": "滚", "雲": "云", "報": "报", "順": "顺", "圓": "圆", "須": "须", "費": "费", "鑰": "钥", "證": "证", "權": "权", "藍": "蓝", "膠": "胶", "達": "达", "離": "离", "簽": "签", "驗": "验", "風": "风", "買": "买", "絡": "络", "質": "质", "觸": "触", "強": "强", "範": "范", "義": "义", "與": "与", "優": "优", "兒": "儿", "佔": "占", "決": "决", "總": "总", "規": "规", "責": "责", "筆": "笔", "負": "负", "屬": "属", "說": "说", "卻": "却", "際": "际", "韓": "韩", "倉": "仓", "們": "们", "審": "审", "聲": "声", "節": "节", "頓": "顿", "紋": "纹", "則": "则", "訴": "诉", "觀": "观"};
  const T2S_PHRASES = [['搜尋', '搜索'], ['滑鼠', '鼠标'], ['資料', '数据'], ['點選', '点击'], ['全螢幕', '全屏'], ['螢幕', '屏幕']];
  const toHans = (t) => { let r = String(t); for (const [a, b] of T2S_PHRASES) r = r.split(a).join(b); return r.replace(/[\u3400-\u9fff]/g, (c) => T2S[c] || c); };
  let langOverride = null; // 評論窗可以用自己的語言
  const lang = () => langOverride || state.lang || 'hant';
  const L = (hant, en) => (lang() === 'en' ? en : lang() === 'hans' ? toHans(hant) : hant);
  const E = (hant, en, retry) => Object.assign(new Error(L(hant, en)), { retry: !!retry });


  /* ---------------- 授權 / License ----------------
     LIC_API、LIC_PUB 兩個都填了才會啟用授權；留空 = 全部功能免費開放（開發用）。
     TikTok 頁面的 CSP 擋掉所有外部 fetch，所以用「彈出小視窗到授權伺服器 → postMessage 傳回簽名令牌」。
     令牌用公鑰離線驗證，48 小時有效，期間不需要網絡。 */
  const LIC_API = ''; // 例：'https://ttf-license.你的子域.workers.dev'
  const LIC_PUB = null; // gen-keys.mjs 產生的公鑰 JSON，例：{"kty":"EC","crv":"P-256","x":"…","y":"…"}
  const LIC_ON = !!(LIC_API && LIC_PUB);
  const FREE_PER_DAY = 1;
  const licDev = (() => { try { let d = localStorage.getItem('ttf_dev'); if (!d) { d = (crypto.randomUUID ? crypto.randomUUID() : uid0() + uid0() + uid0()); localStorage.setItem('ttf_dev', d); } return d; } catch (e) { return 'nodev-' + uid0() + uid0(); } })();
  function uid0() { return Math.random().toString(36).slice(2, 10).padEnd(8, '0'); }
  const b64uBytes = (x) => Uint8Array.from(atob(x.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  let licInfo = null; // {plan, exp(令牌到期), lic(授權到期，0=永久)}
  let licMsg = '', licPop = null, licPopAt = 0, licListeners = [];
  async function licVerify(token) {
    try {
      const [b, sg] = String(token).split('.');
      const key = await crypto.subtle.importKey('jwk', LIC_PUB, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
      if (!(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, b64uBytes(sg), new TextEncoder().encode(b)))) return null;
      const p = JSON.parse(new TextDecoder().decode(b64uBytes(b)));
      return p && p.dev === licDev && p.exp > Date.now() ? p : null;
    } catch (e) { return null; }
  }
  const isPro = () => !LIC_ON || !!(licInfo && licInfo.exp > Date.now());
  const licPaint = () => { licListeners.forEach((f) => { try { f(); } catch (e) { /* 空 */ } }); };
  async function licLoad() { if (!LIC_ON) return; licInfo = state.licTok ? await licVerify(state.licTok) : null; licPaint(); }
  function licOpen(mode) { // 必須在使用者點擊的當下呼叫，不然會被擋
    if (!LIC_ON) return;
    const code = mode === 'activate' ? (arguments[1] || '') : (state.licCode || '');
    if (!code) { licMsg = L('先輸入授權碼', 'Enter your license code first'); licPaint(); return; }
    const q = new URLSearchParams({ code, dev: licDev, name: navigator.platform + ' · ' + (navigator.userAgent.match(/(Chrome|Edg|Firefox)\/\d+/) || [''])[0], mode, o: location.origin });
    licPop = window.open(LIC_API.replace(/\/$/, '') + '/auth.html#' + q, 'ttf_lic', 'width=360,height=320');
    licPopAt = Date.now();
    if (!licPop) { licMsg = L('瀏覽器擋住了彈出窗口：請允許 shop.tiktok.com 彈出窗口再按一次', 'Pop-up blocked — allow pop-ups for shop.tiktok.com and try again'); licPaint(); }
    else { licMsg = L('驗證中…', 'Verifying…'); licPaint(); }
  }
  window.addEventListener('message', async (ev) => {
    if (!LIC_ON || !ev.data || ev.data.ttf !== 'lic') return;
    let o = ''; try { o = new URL(LIC_API).origin; } catch (e) { /* 空 */ }
    if (ev.origin !== o) return;
    const d = ev.data;
    if (d.mode === 'deactivate') { state.licTok = ''; state.licCode = ''; licInfo = null; saveState(); licMsg = L('已解除此設備', 'This device was released'); licPaint(); return; }
    if (d.ok && d.token) {
      const p = await licVerify(d.token);
      if (!p) { licMsg = L('令牌驗證失敗', 'Token check failed'); licPaint(); return; }
      state.licTok = d.token; state.licPlan = d.plan; state.licExp = d.exp || 0; saveState(); licInfo = p;
      licMsg = L('✓ 授權成功', '✓ Licensed');
    } else {
      const M = { invalid_code: ['授權碼不正確', 'Invalid code'], revoked: ['授權碼已被停用', 'Code was revoked'], expired: ['授權已到期', 'License expired'], device_limit: ['已達設備上限（最多 10 台），請先在其他設備解除，或等 48 小時', 'Device limit reached (10) — release another device or wait 48h'] }[d.err];
      licMsg = M ? L(M[0], M[1]) : L('授權失敗：', 'License failed: ') + (d.err || '');
      if (d.err && d.err !== 'network') { state.licTok = ''; licInfo = null; saveState(); }
    }
    licPaint();
  });
  // 令牌剩不到 24 小時：在使用者下一次點擊時順便彈出續期窗口（瀏覽器只允許點擊觸發彈窗）
  document.addEventListener('click', () => {
    if (!LIC_ON || !state.licCode || Date.now() - licPopAt < 10 * 60e3) return;
    if (!licInfo || licInfo.exp - Date.now() < 24 * 3600e3) licOpen('refresh');
  }, true);
  // 免費版：每天 FREE_PER_DAY 個 listing（計數放兩個地方，取較大者）
  const dayKey = () => { const d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); };
  function freeUsed() {
    const a = state.freeUse && state.freeUse.d === dayKey() ? state.freeUse.n : 0;
    let b = 0; try { const v = (localStorage.getItem('ttf_q') || '').split('|'); if (v[0] === dayKey()) b = +v[1] || 0; } catch (e) { /* 空 */ }
    return Math.max(a, b);
  }
  function freeCount() { const n = freeUsed() + 1; state.freeUse = { d: dayKey(), n }; try { localStorage.setItem('ttf_q', dayKey() + '|' + n); } catch (e) { /* 空 */ } saveState(); }
  const freeLeft = () => (isPro() ? Infinity : Math.max(0, FREE_PER_DAY - freeUsed()));
  const proLock = () => L('🔒 這是付費功能：到面板底部輸入授權碼解鎖', '🔒 Paid feature — enter a license code at the bottom of the panel to unlock');

  /* ---------------- 頁面操作 ---------------- */
  function setVal(input, val, { blur = true } = {}) {
    input.focus();
    const proto = input.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
    setter.call(input, '');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    setter.call(input, String(val));
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    if (blur) {
      input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
      input.blur();
    }
  }

  // 模擬真實鍵盤輸入（某些數字輸入框只認這種）
  function typeVal(input, val) {
    input.focus();
    input.select();
    if (!document.execCommand('insertText', false, String(val))) setVal(input, val, { blur: false });
    input.dispatchEvent(new Event('change', { bubbles: true }));
    input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    input.blur();
  }

  function realClick(el) {
    el.scrollIntoView({ block: 'center' });
    const r = el.getBoundingClientRect();
    const o = { bubbles: true, cancelable: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
    for (const t of ['pointerover', 'mouseover', 'mouseenter', 'pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
      const Ev = t.startsWith('pointer') && window.PointerEvent ? PointerEvent : MouseEvent;
      el.dispatchEvent(new Ev(t, o));
    }
  }

  // 找「最深一層」文字剛好等於 text 的元素
  function findByText(root, text, { exact = true } = {}) {
    const T = norm(text);
    const out = [];
    for (const e of root.querySelectorAll('*')) {
      if (e.closest('#ttfill-panel')) continue;
      if (!visible(e)) continue;
      const t = norm(e.innerText || e.textContent);
      const ok = exact ? t === T : t.includes(T);
      if (!ok) continue;
      const childHas = [...e.children].some((c) => {
        const ct = norm(c.innerText || c.textContent);
        return exact ? ct === T : ct.includes(T);
      });
      if (!childHas) out.push(e);
    }
    return out;
  }

  // 彈窗裡的 Submit（可能是 <button>，也可能是 div/span）
  function findSubmit(root) {
    const t = findByText(root, 'Submit')[0];
    if (!t) return null;
    return t.closest('button, [role="button"]') || t;
  }

  // 標題可能帶「Auction guide」等字，所以用「包含」來找；再往上找同時有 Submit 和輸入框的容器
  function getDialog() {
    const heads = findByText(document.body, 'Create temporary listing', { exact: false });
    for (const h of heads) {
      let el = h;
      while (el && el !== document.body && el !== document.documentElement) {
        if (findSubmit(el) && el.querySelector('input, textarea')) return el;
        el = el.parentElement;
      }
    }
    return null;
  }

  // 診斷：把頁面結構摘要複製到剪貼板，方便發給 Claude
  function diagnose() {
    const d = [];
    const brief = (e) => e ? `${e.tagName.toLowerCase()}.${String(e.className || '').slice(0, 60)} [${norm(e.innerText).slice(0, 60)}]` : 'null';
    d.push('url: ' + location.href + (window.top === window ? '' : ' (在 iframe 內)'));
    d.push('iframes: ' + [...document.querySelectorAll('iframe')].map((f) => f.src || '(無src)').join(' | '));
    d.push('shadow hosts: ' + [...document.querySelectorAll('*')].filter((e) => e.shadowRoot).map((e) => e.tagName).join(','));
    const heads = findByText(document.body, 'Create temporary listing', { exact: false });
    d.push('標題元素: ' + heads.length + ' → ' + heads.slice(0, 3).map(brief).join(' || '));
    const subs = findByText(document.body, 'Submit');
    d.push('Submit 元素: ' + subs.length + ' → ' + subs.slice(0, 3).map((s) => brief(s) + ' closest=' + brief(s.closest('button,[role=button]'))).join(' || '));
    if (heads[0]) {
      const chain = []; let el = heads[0];
      for (let i = 0; i < 12 && el; i++, el = el.parentElement) chain.push(`${i}:${el.tagName.toLowerCase()}.${String(el.className || '').slice(0, 40)} inputs=${el.querySelectorAll('input,textarea').length} submit=${!!findSubmit(el)}`);
      d.push('標題往上:\n  ' + chain.join('\n  '));
    }
    const dlg = getDialog();
    d.push('getDialog: ' + brief(dlg));
    const root = dlg || document.body;
    for (const lab of ['Product name', 'Category', 'Package weight', 'Package dimensions']) {
      const labs = findByText(root, lab);
      const box = fieldBox(root, lab);
      d.push(`欄位 ${lab}: 標籤=${labs.length} ${labs[0] ? brief(labs[0]) : ''} 容器輸入框=${box ? textInputs(box).length : '無'}`);
    }
    const ins = [...document.querySelectorAll('input,textarea')].filter(visible);
    d.push('可見輸入框 ' + ins.length + ': ' + ins.slice(0, 25).map((i) => `${i.tagName.toLowerCase()}[${i.type}|ph=${i.placeholder || ''}|v=${String(i.value).slice(0, 25)}${i.readOnly ? '|ro' : ''}]`).join(' '));
    return d.join('\n');
  }

  // 由欄位標題往上找，第一個包含輸入框的容器
  function fieldBox(root, label) {
    const has = (el) => el.querySelector('input, textarea, [role="combobox"], [class*="select"], [class*="cascader"]');
    for (const lab of findByText(root, label)) {
      // TikTok 用的是 Arco Design 表單：每個欄位包在 .arco-form-item 裡
      const item = lab.closest('.arco-form-item, [class*="form-item"]');
      if (item && root.contains(item) && has(item)) return item;
      let el = lab.parentElement;
      for (let i = 0; i < 12 && el && el !== root; i++, el = el.parentElement) {
        if (has(el)) return el;
      }
    }
    return null;
  }

  function textInputs(box) {
    return [...box.querySelectorAll('input, textarea')].filter((i) =>
      visible(i) && !i.readOnly && !i.disabled && !['hidden', 'radio', 'checkbox'].includes(i.type));
  }

  const clickable = (e) => e.closest('button, [role="button"], [role="menuitem"], li, a, [class*="card"], [class*="item"]') || e;

  // 彈窗打開後表單要等一下才出現：等到 Product name 輸入框真的可以用
  const formReady = () => {
    const d = getDialog(); if (!d) return null;
    const b = fieldBox(d, 'Product name');
    return b && textInputs(b)[0] ? d : null;
  };

  // 點了「Temporary listing / product」之後：舊版直接打開彈窗；新版會彈出子選單「Create new / Choose from LIVE history」
  async function clickTempItem(item) {
    const before = new Set(findByText(document.body, 'Create new'));
    const inMenu = (e) => !!e.closest('[role="menu"], [role="menuitem"], [class*="dropdown"], [class*="Dropdown"], [class*="menu"], [class*="popover"], [class*="popup"], [class*="trigger"]');
    const createNew = () => {
      const all = findByText(document.body, 'Create new');
      return all.find((e) => !before.has(e)) || all.find(inMenu) || null;
    };
    const state = () => (formReady() ? 'dlg' : createNew() ? 'sub' : null);
    realClick(clickable(item));
    let r = await waitFor(state, 4000);
    if (!r) { // 子選單可能要滑鼠移上去才出現
      for (const t of ['pointerover', 'mouseover', 'mouseenter', 'mousemove']) item.dispatchEvent(new MouseEvent(t, { bubbles: true }));
      r = await waitFor(state, 3000);
    }
    if (r === 'sub') {
      const c = createNew();
      realClick(clickable(c));
    }
    return await waitFor(formReady, 12000);
  }

  // 彈窗預設可能停在 Buy now：一定要切到 Auction 分頁（已經是 Auction 時再點一次也無害）
  async function ensureAuction(d) {
    const dlg = getDialog() || d;
    if (!dlg) return;
    const buy = findByText(dlg, 'Buy now')[0];
    if (!buy) return; // 沒有分頁的版本
    const tab = findByText(dlg, 'Auction').find((e) => !/guide/i.test(e.innerText || '') && (e.closest('[role="tablist"]') || e.parentElement === buy.parentElement || e.parentElement.parentElement === buy.parentElement.parentElement || e.parentElement.contains(buy)));
    if (!tab) return;
    realClick(clickable(tab));
    await sleep(700);
  }
  async function openDialog() {
    const d = await openDialog0();
    await ensureAuction(d);
    return getDialog() || d;
  }
  async function openDialog0() {
    if (getDialog()) {
      const r = await waitFor(formReady, 10000);
      if (r) return r;
    }
    let d;
    setMsg(L('正在打開 Create temporary listing…', 'Opening Create temporary listing…'));
    // A) 列表是空的時候，頁面中間有「Temporary auction」卡片
    const card = findByText(document.body, 'Temporary auction')[0] || findByText(document.body, 'Temporary listing')[0];
    if (card) {
      d = await clickTempItem(card);
      if (d) return d;
    }
    // B) 點右上角「+ Add」→ 下拉菜單「Temporary product / Temporary auction」
    const add = ([...findByText(document.body, 'Add'), ...findByText(document.body, '+ Add'), ...findByText(document.body, '+Add')])
      .map((e) => e.closest('button, [role="button"]') || e).find(visible);
    if (!add) throw E('找不到「+ Add」按鈕，請手動打開彈窗', 'Can\'t find the “+ Add” button — please open the listing window manually', true);
    realClick(add);
    const findItem = () => findByText(document.body, 'Temporary product')[0] ||
      findByText(document.body, 'Temporary auction')[0] || findByText(document.body, 'Temporary listing')[0];
    let item = await waitFor(findItem, 2500);
    if (!item) { // 有些下拉是滑鼠移上去才出現
      add.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
      add.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      item = await waitFor(findItem, 2500);
    }
    if (!item) throw E('點了 + Add 但沒看到 Temporary listing，請手動打開彈窗', 'Clicked + Add but “Temporary listing” didn\'t appear — please open the window manually', true);
    d = await clickTempItem(item);
    if (!d) throw E('彈窗沒有打開，請手動打開後再按 ⌥F', 'The listing window didn\'t open — open it manually, then press ⌥F', true);
    return d;
  }

  async function setCategory(dlg, cat) {
    const parts = cat.split(/\s+[-–>]\s+/).map((s) => s.trim()).filter(Boolean);
    const lastRaw = parts[parts.length - 1];
    const last = norm(lastRaw);
    const full = parts.length > 1 ? norm(parts.join(' - ')) : null;
    const box = () => fieldBox(getDialog() || dlg, 'Category');
    // 只鎖定「顯示目前類目的那一行」：矮（<60px）、有文字、裡面沒有搜索框；取最深一層
    const getTrigger = (b) => cascaderView(b);
    // 只看選擇框本身顯示的文字（下拉列表可能也在同一容器裡）
    const isSet = () => {
      const b = box(); if (!b) return false;
      const cur = norm(getTrigger(b).innerText);
      return full ? cur === full || cur.endsWith(full) : cur === last || cur.endsWith(' - ' + last);
    };
    if (isSet()) return true;

    // 1) Recent categories 快捷標籤（只寫了最後一段時）
    if (!full) {
      const recentLab = findByText(dlg, 'Recent categories')[0];
      if (recentLab) {
        const chip = findByText(recentLab.parentElement, lastRaw)[0];
        if (chip) {
          realClick(chip);
          if (await waitFor(isSet, 1500)) return true;
        }
      }
    }

    // 2) 打開下拉 → 搜索 → 點結果
    const b = box();
    if (!b) throw E('找不到 Category 欄位', 'Can\'t find the Category field', true);
    const trigger = getTrigger(b);
    const listOpen = () => [...document.querySelectorAll('ul[class*="cascader-list"]')].some((u) => visible(u));   // 下拉面板已經出現
    const findSearch = () => {
      const all = [...document.querySelectorAll('input')].filter((i) =>
        visible(i) && /search|搜|搜索|搜尋/i.test(i.placeholder || '') && !/product|商品/i.test(i.placeholder || ''));
      const hit = all.find((i) => b.contains(i)) || all[0];
      if (hit) return hit;
      // 其他語言／沒有 placeholder：下拉已經打開時，取分類欄位裡看得到的文字輸入框
      if (!listOpen()) return null;
      return [...b.querySelectorAll('input')].find((i) => visible(i) && (!i.type || /text|search/i.test(i.type))) || null;
    };
    // 打開下拉：慢的電腦上，下拉出現要一點時間。絕對不能在下拉已經打開時再點一次（再點就是把它關掉，看起來像「閃一下就沒了」），
    // 所以每次點完都等夠久；只要面板出現了就不再點，繼續等搜索框。
    let search = findSearch();
    if (!search) {
      const opens = [
        () => realClick(trigger),
        () => realClick(trigger.querySelector('[class*="arrow"], [class*="icon"], svg') || trigger),
        () => { const r = trigger.getBoundingClientRect(); const el = document.elementFromPoint(r.left + 20, r.top + r.height / 2); realClick(el || trigger); },
        () => trigger.click(),
      ];
      for (const op of opens) {
        if (listOpen() || findSearch()) break;
        try { op(); } catch (e) { /* 換下一種 */ }
        await waitFor(() => listOpen() || findSearch(), 3000);
        if (listOpen() || findSearch()) { search = await waitFor(findSearch, 3000); break; }
      }
      if (!search) search = findSearch();
    }
    if (!search) throw E('打不開 Category 搜索框', 'Couldn\'t open the Category search box', true);
    setVal(search, lastRaw, { blur: false });

    // 收集搜索結果（每行都是「A - B - C」這種路徑），取最深一層
    const singular = (x) => x.replace(/(es|s)$/, '');
    const key = singular(last);
    const pick = () => {
      const rows = [];
      for (const e of document.querySelectorAll('li, [role="option"], [class*="option"], [class*="item"], div, span')) {
        if (!visible(e) || trigger.contains(e) || e.contains(search) || e.closest('#ttfill-panel')) continue;
        const t = norm(e.innerText);
        if (!t || t.length > 300 || !t.includes(' - ')) continue;
        if (!t.includes(key) && !(full && t === full)) continue;
        rows.push(e);
      }
      const deep = rows.filter((e) => !rows.some((o) => o !== e && e.contains(o)));
      if (!deep.length) return null;
      const seg = (e) => { const p = norm(e.innerText).split(' - '); return p[p.length - 1]; };
      // 排序：完整路徑一樣 > 最後一段一樣 > 單複數差別 > 最後一段開頭一樣 > 第一個結果
      const tiers = [
        (e) => full && norm(e.innerText) === full,
        (e) => seg(e) === last,
        (e) => singular(seg(e)) === key,
        (e) => seg(e).startsWith(key) || key.startsWith(singular(seg(e))),
        (e) => seg(e).includes(key),
        () => true,
      ];
      for (let i = 0; i < tiers.length; i++) {
        const hit = deep.find(tiers[i]);
        if (hit) return { el: hit, exact: i <= 1 || (!full && i === 2) };
      }
      return null;
    };
    const isSetLoose = () => { const bx = box(); return !!bx && norm(getTrigger(bx).innerText).endsWith(last); };
    // 備用：不靠搜索，從最上層開始逐層點「A → B → C」
    async function pickByPath() {
      if (parts.length < 2) return false;
      try {
        if (search.value) { setVal(search, '', { blur: false }); await sleep(500); }
        const pop = () => catPopup(catSearchInput(box()) || search);
        if (!(await waitFor(pop, 3000))) return false;
        const cols = () => (pop() ? catColumns(pop()) : []);
        const root = findByText(pop(), 'All categories')[0];
        if (root) { realClick(root); await sleep(600); }
        for (let d = 0; d < parts.length; d++) {
          const want = norm(parts[d]);
          const find = () => { for (const c of cols()) { const it = colItems(c).find((x) => norm(x.label) === want); if (it) return it; } return null; };
          const hit = await waitFor(find, 3000); if (!hit) return false;
          const before = new Set(cols().map(colSig));
          const tries = [
            (li) => realClick(li.querySelector('[class*="list-item-label"] > div') || li),
            (li) => (li.querySelector('[class*="list-item-label"]') || li).click(),
            (li) => realClick(li),
            (li) => li.click(),
          ];
          let ok = false;
          for (const t of tries) {
            const cur = find() || hit; t(cur.el);
            ok = d === parts.length - 1 ? !!(await waitFor(() => isSet() || isSetLoose(), 1800)) : !!(await waitFor(() => cols().some((c) => !before.has(colSig(c))), 2200));
            if (ok) break;
          }
          if (!ok) return false;
        }
        return true;
      } catch (e) { return false; }
    }
    // 等搜索結果穩定一點再選
    // 有些電腦 TikTok 的搜索回應很慢（要好幾秒）：先等 7 秒；沒出來就清掉重新輸入一次去觸發搜索，再等 7 秒；
    // 還是沒有才換較短的關鍵字（去掉 & 和後面的字、或只用第一個字），每個再等 6 秒
    let res = await waitFor(pick, 7000);
    if (!res) {
      setVal(search, '', { blur: false }); await sleep(400);
      setVal(search, lastRaw, { blur: false });
      res = await waitFor(pick, 7000);
    }
    if (!res) {
      const alt = [lastRaw.split(/\s*&\s*/)[0], lastRaw.split(/\s+/)[0], singular(lastRaw.split(/\s+/)[0])].map((x) => x.trim()).filter((x, i, a) => x && x !== lastRaw && a.indexOf(x) === i);
      for (const q of alt) {
        setVal(search, q, { blur: false });
        res = await waitFor(pick, 6000);
        if (res) break;
      }
    }
    if (res) { await sleep(res.exact ? 500 : 800); res = pick() || res; }   // 搜索結果會在片刻後重畫，先等穩定再選（不然點到的是已經被換掉的舊元素）
    if (!res) {
      // 搜索結果找不到（TikTok 搜索有時不出結果）：改成像人一樣一層一層點開類目
      if (await pickByPath()) { await sleep(400); if (isSet() || isSetLoose()) return true; }
      throw E('Category 搜索沒有找到: ' + cat, 'Category not found in search: ' + cat);
    }
    const option = res.el;
    const chosen = norm(option.innerText);
    const isChosen = () => {
      const bx = box(); if (!bx) return false;
      const cur = norm(getTrigger(bx).innerText);
      return cur === chosen || chosen.startsWith(cur.replace(/\.{3}$|…$/, '')) && cur.length > 10;
    };
    const fresh = () => { const r = pick(); return (r && r.el) || option; };   // 每次點之前重新找一次，避免點到被重畫掉的舊元素
    const row = (el) => el.closest('li[role="menuitem"], li, [role="option"], [class*="option"]') || el;
    realClick(row(fresh()));
    if (!(await waitFor(isChosen, 1500))) {
      realClick(fresh());
      let okc = await waitFor(isChosen, 1500);
      // 還是沒選上：往外幾層一個一個點、再試鍵盤 Enter、最後改成逐層點開類目
      for (let el = fresh().parentElement, n = 0; !okc && el && n < 3; el = el.parentElement, n++) { realClick(el); okc = await waitFor(isChosen, 900); }
      if (!okc) {
        for (const ty of ['keydown', 'keypress', 'keyup']) search.dispatchEvent(new KeyboardEvent(ty, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true }));
        okc = await waitFor(isChosen, 1200);
      }
      if (!okc && await pickByPath()) { await sleep(400); okc = isSet() || isSetLoose() || isChosen(); }
      if (!okc) throw E('Category 沒有選上: ' + cat, 'Category didn\'t get selected: ' + cat, true);
    }
    await sleep(600);
    if (!isChosen()) throw E('Category 選上後又被清空: ' + cat, 'Category got cleared right after selecting: ' + cat, true);
    return res.exact ? true : option.innerText.trim();
  }

  /* ---- 填完後的總核對：把彈窗裡每一格重新讀一遍，跟商品資料比對 ---- */
  const numSame = (v, w) => Math.abs(parseFloat(v) - parseFloat(w)) < 1e-6;
  function complianceOk(dd, target) {
    const box = fieldBox(dd, 'Does your product contain the following?');
    if (!box) return target === 'None of the above';
    const t = norm(box.innerText), T = norm(target);
    if (!t.includes(T.slice(0, 40))) return false;
    return target === 'None of the above' || !t.includes('none of the above');
  }
  const FORM_LABEL = { name: ['商品名稱', 'Product name'], cat: ['類目', 'Category'], weight: ['重量', 'Weight'], l: ['長', 'Length'], w: ['寬', 'Width'], h: ['高', 'Height'], qty: ['數量', 'Quantity'], bid: ['起拍價', 'Starting bid'], dur: ['時長', 'Duration'], fmt: ['競標方式', 'Auction format'], wh: ['倉庫', 'Warehouse'], comp: ['電池/合規選項', 'Battery/compliance'], img: ['圖片', 'Image'] };
  // TikTok 的名稱框會自動刪掉中文字，所以核對時兩邊都先去掉中日韓文字再比
  const normNm = (s) => norm((s || '').replace(/[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]/g, ''));
  let badNameSeen = '', badNameWant = '';   // 名字核對失敗時，記下輸入框實際的內容，方便查原因
  function checkForm(dlg, row, wantCat) {
    const dd = getDialog() || dlg, bad = [];
    const nb = fieldBox(dd, 'Product name'), ni = nb && textInputs(nb)[0];
    if (!ni || normNm(ni.value) !== normNm(row.name)) { bad.push('name'); badNameSeen = ni ? ni.value : '(找不到輸入框)'; badNameWant = row.name; }
    if (row.cat) {
      const b = fieldBox(dd, 'Category'), c = b ? norm(cascaderView(b).innerText) : '';
      if (!c || !(c === wantCat || (wantCat.startsWith(c.replace(/(\.\.\.|…)$/, '')) && c.length > 10))) bad.push('cat');
    }
    const wb = fieldBox(dd, 'Package weight'), wi = wb && textInputs(wb).pop();
    if (!wi || !numSame(wi.value, row.weight)) bad.push('weight');
    if (row.cat) {
      const db = fieldBox(dd, 'Package dimensions'), ins = db ? textInputs(db).slice(-3) : [];
      const byPh = (re) => ins.find((i) => re.test(i.placeholder || '') || re.test(i.getAttribute('aria-label') || ''));
      const dim = { l: byPh(/length|長|长/i) || ins[0], w: byPh(/width|寬|宽/i) || ins[1], h: byPh(/height|高/i) || ins[2] };
      for (const k of ['l', 'w', 'h']) if (!dim[k] || !numSame(dim[k].value, row[k])) bad.push(k);
    }
    if (row.qty) { const qb = fieldBox(dd, 'Quantity'), qi = qb && textInputs(qb)[0]; if (!qi || !numSame(qi.value, row.qty)) bad.push('qty'); }
    if (!complianceOk(dd, row.battery ? BATTERY_OPT : 'None of the above')) bad.push('comp');
    if (row.img) {
      const m = (dd.innerText || '').match(/Image\s*\(\s*(\d+)\s*\/\s*(\d+)\s*\)/i);
      const thumb = [...dd.querySelectorAll('img')].some((i) => visible(i) && (i.naturalWidth || i.width) > 40) || [...dd.querySelectorAll('[style*="background-image"]')].some((e) => visible(e));
      if (m ? +m[1] < 1 && !thumb : false) bad.push('img');
    }
    return bad;
  }
  async function fixForm(dlg, row, bad) {
    const dd = () => getDialog() || dlg;
    for (const k of bad) {
      try {
        if (k === 'name') { const b = fieldBox(dd(), 'Product name'), i = b && textInputs(b)[0]; if (i) setVal(i, row.name); await sleep(900); }
        else if (k === 'weight') { const b = fieldBox(dd(), 'Package weight'), i = b && textInputs(b).pop(); if (i) setVal(i, row.weight); }
        else if (k === 'l' || k === 'w' || k === 'h') {
          const b = fieldBox(dd(), 'Package dimensions'), ins = b ? textInputs(b).slice(-3) : [];
          const i = k === 'l' ? ins[0] : k === 'w' ? ins[1] : ins[2]; if (i) setVal(i, row[k]);
        }
        else if (k === 'qty') { const b = fieldBox(dd(), 'Quantity'), i = b && textInputs(b)[0]; if (i) setVal(i, row.qty); }
        else if (k === 'comp') await setCompliance(dd(), row.battery ? BATTERY_OPT : 'None of the above');
        else if (k === 'img') await setImage(dd(), row);
      } catch (e) { LOG('核對修正失敗', k, e.message); }
      await sleep(250);
    }
  }
  // 核對；有問題先自動補一次（最多 2 輪），回傳還沒解決的欄位
  async function verifyRow(dlg, row, wantCat) {
    let bad = checkForm(dlg, row, wantCat);
    for (let t = 0; t < 2 && bad.length; t++) {
      LOG('填寫後核對發現問題，補填', bad);
      setMsg(L('核對發現 ' + bad.map((k) => FORM_LABEL[k][0]).join('、') + ' 不對，補填中…', 'Check found a mismatch in ' + bad.map((k) => FORM_LABEL[k][1]).join(', ') + ' — fixing…'), 'warn');
      await fixForm(dlg, row, bad.filter((k) => k !== 'cat'));
      await sleep(900);
      bad = checkForm(dlg, row, wantCat);
    }
    return bad;
  }
  const nameNote = (bad, zh) => {
    if (!bad.includes('name')) return '';
    const q = (x) => '「' + String(x).slice(0, 90) + '」';
    return zh ? `（名稱輸入框現在是 ${q(badNameSeen)}，應該是 ${q(badNameWant)}）` : ` (name box shows ${q(badNameSeen)}, expected ${q(badNameWant)})`;
  };
  const badMsg = (bad) => [L('填完後核對發現資料不完整：' + bad.map((k) => FORM_LABEL[k][0]).join('、') + nameNote(bad, true), 'Post-fill check failed: ' + bad.map((k) => FORM_LABEL[k][1]).join(', ') + nameNote(bad, false))];

  // 倉庫腳本不去改，只讀出來給你看
  function readAuction(dd) {
    const val = (lab) => { const b = fieldBox(dd, lab); if (!b) return ''; const i = textInputs(b)[0]; return ((i && i.value) || b.innerText || '').replace(new RegExp('^\\s*\\*?\\s*' + lab, 'i'), '').replace(/[*$\s]+/g, ' ').replace(/^[^0-9A-Za-z]+/, '').trim(); };
    return { bid: val('Starting bid'), dur: val('Duration'), wh: val('Warehouse') };
  }
  /* LIVE auction settings：起拍價、時長、競標方式。預設 $2 · 7 秒 · Extended 3 秒；每個商品可以另外設定（存成「起拍價|時長|方式」，空白 = 用預設） */
  const AUC_DEF = { bid: '2', dur: '7', fmt: 'ext3' };
  const AUC_FMT = ['ext2', 'ext3', 'ext5', 'ext7', 'ext10', 'end'];
  const fmtTxt = (f) => (f === 'end' ? 'Sudden end' : 'Extended ' + String(f).slice(3) + 's');
  const aucGlobal = () => ({ ...AUC_DEF, ...(state.auc || {}) });
  const aucParts = (x) => { const [bid = '', dur = '', fmt = ''] = String(x || '').split('|'); return { bid, dur, fmt: AUC_FMT.includes(fmt) ? fmt : '' }; };
  const aucOf = (x) => { const g = aucGlobal(), o = aucParts(x); return { bid: o.bid || g.bid, dur: o.dur || g.dur, fmt: o.fmt || g.fmt }; };
  const aucNote = (x) => { const o = aucParts(x); return [o.bid && '$' + o.bid, o.dur && o.dur + 's', o.fmt && fmtTxt(o.fmt)].filter(Boolean).join(' · '); };
  const isSec = (t) => /^\d+\s*s$/i.test(norm(t));
  // 時長下拉：欄位裡顯示「7s」的那一格
  function durView(dd) {
    const b = fieldBox(dd, 'Duration'); if (!b) return null;
    const c = [...b.querySelectorAll('[class*="select"], [role="combobox"]')].filter((e) => { if (!visible(e)) return false; const q = e.getBoundingClientRect(); return q.height >= 10 && q.height <= 80; });
    return c.find((e) => isSec(e.innerText)) || c.find((e) => [...e.querySelectorAll('input')].some((x) => isSec(x.value))) || c[0] || null;
  }
  function durNow(dd) {
    const v = durView(dd); if (!v) return '';
    const inp = v.matches('input') ? v : v.querySelector('input'), m = norm(v.innerText).match(/(\d+)\s*s\b/) || (inp && norm(inp.value).match(/(\d+)\s*s\b/));
    return m ? m[1] : '';
  }
  // 競標方式的一格：從標題往上找，直到再上一層就會包含另一個選項
  function fmtCard(dd, title, other) {
    const h = findByText(dd, title)[0]; if (!h) return null;
    let el = h;
    while (el.parentElement && el.parentElement !== dd && !findByText(el.parentElement, other).length) el = el.parentElement;
    return { h, el };
  }
  const fmtChips = (card) => [...card.el.querySelectorAll('*')].filter((e) => visible(e) && isSec(e.innerText) && ![...e.children].some((c) => isSec(c.innerText)) && !/timer to/i.test((e.parentElement || e).innerText || ''));
  function fmtNow(dd) { // 'ext3' / 'end' / ''（讀不到）
    const x = fmtCard(dd, 'Extended bidding', 'Sudden end'), e = fmtCard(dd, 'Sudden end', 'Extended bidding'); if (!x || !e) return '';
    const on = (c) => { const q = c.el.querySelector('input[type="radio"]'), a = c.el.querySelector('[role="radio"][aria-checked]'); return q ? q.checked : a ? a.getAttribute('aria-checked') === 'true' : null; };
    const xo = on(x), eo = on(e), ext = xo !== null && xo !== eo ? xo : fmtChips(x).length >= 2; // 選了 Extended 才會出現秒數按鈕
    if (!ext) return 'end';
    const m = norm(x.el.innerText).match(/timer to\s*(\d+)\s*s/); return m ? 'ext' + m[1] : '';
  }
  async function setAuction(dlg, row) {
    const dd = () => getDialog() || dlg, a = row.auc || aucOf('');
    for (let t = 0; t < 3; t++) {
      let ok = true;
      const f = fmtNow(dd());
      if (f !== a.fmt) {
        const x = fmtCard(dd(), 'Extended bidding', 'Sudden end'), e = fmtCard(dd(), 'Sudden end', 'Extended bidding'), c = a.fmt === 'end' ? e : x;
        if (c) {
          ok = false;
          if (a.fmt === 'end' || f === 'end' || !f) { realClick(c.h); await sleep(350); }
          if (a.fmt !== 'end' && fmtNow(dd()) !== a.fmt) {
            const x2 = fmtCard(dd(), 'Extended bidding', 'Sudden end'), chip = x2 && fmtChips(x2).find((q) => norm(q.innerText).replace(/\s/g, '') === a.fmt.slice(3) + 's');
            if (chip) { realClick(chip); await sleep(350); }
          }
        }
      }
      if (durNow(dd()) !== a.dur) {
        const v = durView(dd());
        if (v) {
          ok = false; realClick(v);
          const opts = () => { // 只找展開的清單，不可以按到 Extended 裡面的 7s 按鈕
            const cards = ['Extended bidding', 'Sudden end'].map((q, k) => fmtCard(dd(), q, ['Sudden end', 'Extended bidding'][k])).filter(Boolean);
            const c = [...document.querySelectorAll('li, [role="option"], [class*="option"]')].filter((o) => visible(o) && isSec(o.innerText) && !v.contains(o) && !o.contains(v) && !o.closest('#ttfill-panel') && !cards.some((k) => k.el.contains(o)));
            return c.filter((o) => !c.some((q) => q !== o && o.contains(q)));
          };
          await waitFor(() => (opts().length >= 2 ? 1 : null), 2500);
          const list = opts(), hit = list.find((o) => norm(o.innerText).replace(/\s/g, '') === a.dur + 's');
          if (hit) { realClick(hit.closest('li, [role="option"]') || hit); await sleep(350); }
          else {
            document.activeElement && document.activeElement.blur && document.activeElement.blur(); realClick(v); await sleep(200);
            if (list.length) throw E(`TikTok 的時長沒有 ${a.dur}s 可選（只有 ${list.map((o) => norm(o.innerText)).join('、')}），請改商品或預設的時長`, `TikTok has no ${a.dur}s duration (only ${list.map((o) => norm(o.innerText)).join(', ')}) — change the duration setting`, true);
          }
        }
      }
      { const b = fieldBox(dd(), 'Starting bid'), i = b && textInputs(b)[0]; if (i && !numSame(i.value, a.bid)) { ok = false; if (t < 2) setVal(i, a.bid); else typeVal(i, a.bid); await sleep(250); } }
      if (ok) return;
    }
  }
  function checkAuction(dd, row) {
    const a = readAuction(dd), bad = [], w = (row && row.auc) || aucOf('');
    const bidN = parseFloat(a.bid.replace(/[^0-9.]/g, '')); if (!(bidN > 0) || !numSame(bidN, w.bid)) bad.push('bid');
    // 時長、競標方式：讀到不一樣就擋；完全讀不到時，只有你改過預設值才擋（預設值就只顯示「?」提醒）
    const d = durNow(dd), f = fmtNow(dd);
    if (d ? d !== w.dur : w.dur !== AUC_DEF.dur) bad.push('dur');
    if (f ? f !== w.fmt : w.fmt !== AUC_DEF.fmt) bad.push('fmt');
    a.dur = d ? d + 's' : '?'; a.fmt = f ? fmtTxt(f) : '?'; a.wh = a.wh || '?';
    return { a, bad };
  }
  // 按 Submit 前的最後一道核對：整張表單重新讀一遍（名稱、類目、重量、尺寸、數量、電池選項、圖片、起拍價、時長、競標方式、倉庫）
  async function finalGate(dlg, row) {
    const dd = () => getDialog() || dlg, want = row._catView || '', AU = ['bid', 'dur', 'fmt'];
    let bad = checkForm(dd(), row, want).concat(checkAuction(dd(), row).bad);
    if (bad.length) {
      await fixForm(dlg, row, bad.filter((k) => !['cat', 'wh', ...AU].includes(k)));
      if (bad.some((k) => AU.includes(k))) await setAuction(dlg, row);
      await sleep(900);
      bad = checkForm(dd(), row, want).concat(checkAuction(dd(), row).bad);
    }
    return { bad, a: checkAuction(dd(), row).a };
  }

  async function fillRow(row) {
    const dlg = await openDialog();

    // 1. 名字
    const nameInput = await waitFor(() => { const b = fieldBox(getDialog() || dlg, 'Product name'); return b && textInputs(b)[0]; }, 8000);
    if (!nameInput) throw E('找不到 Product name 輸入框', 'Can\'t find the Product name field', true);
    setVal(nameInput, row.name);
    await sleep(1000); // 等 TikTok 根據名稱算完類目建議，避免選好的類目被蓋掉

    // 填完後再確認類目還在；被清空或改掉就從類目開始重來（最多 3 輪）
    const catBox = () => fieldBox(getDialog() || dlg, 'Category');
    const catNow = () => { const b = catBox(); return b ? norm(cascaderView(b).innerText) : ''; };
    const catOk = (want) => { const c = catNow(); return !!c && (c === want || (want.startsWith(c.replace(/(\.\.\.|…)$/, '')) && c.length > 10)); };
    for (let pass = 0; pass < 3; pass++) {
      // 2. 類目（選完類目 TikTok 會自動改重量/尺寸，所以放在重量前面）
      if (row.cat) {
        let r;
        try { r = await setCategory(getDialog() || dlg, resolveCat(row.cat)); }
        catch (e) { if (pass < 2 && /清空|cleared|沒有選上|didn't get selected/.test(e.message)) { LOG('類目重試', e.message); await sleep(800); continue; } throw e; }
        row.catNote = typeof r === 'string' ? r : '';
        row.catMissing = false;
        await sleep(900);
        row._catView = catNow();
        if (!row._catView) { if (pass < 2) { await sleep(800); continue; } throw E('類目選了但沒有顯示（被清空）', 'Category was selected but the box is empty (cleared)', true); }
      } else {
        row.catNote = L('這個商品沒有設定類目', 'This product has no category set');
        row.catMissing = true;
      }

      // 數量：用商品庫和「預設數量」現在的設定（生成清單後才改的也會生效）
      { const lq = state.lib.find((x) => x.id === row.libId) || state.lib.find((x) => row.tpl && norm(x.name) === norm(row.tpl));
        row.qty = String((lq && lq.qty) || state.qty || row.qty || '').trim();
        row.qtyDef = !(lq && lq.qty); }
      // 3+4. 重量和尺寸：TikTok 選完類目後會延遲寫入「建議尺寸」，
      //       所以反覆核對，被蓋掉就重填，直到連續兩輪都正確
      const d2 = getDialog() || dlg;
      const hasDims = await waitFor(() => {
        const bx = fieldBox(getDialog() || d2, 'Package dimensions');
        return bx && textInputs(bx).length >= 3;
      }, 3000);
      if (!hasDims && !row.cat) {
        // 沒有類目、尺寸欄也還沒出現：只填重量，等你手動選類目
        const wb = fieldBox(getDialog() || d2, 'Package weight');
        const wi = wb && textInputs(wb).pop();
        if (wi) setVal(wi, row.weight);
        row.catNote = L(`沒有設定類目：請手動選類目，再填尺寸 H${row.h} × W${row.w} × L${row.l}`, `No category set: pick the category manually, then enter H${row.h} × W${row.w} × L${row.l}`);
        row.catMissing = true;
        return getDialog() || d2;
      }
      await sleep(800);

      const getFields = () => {
        const dd = getDialog() || d2;
        const wBox = fieldBox(dd, 'Package weight');
        const dimBox = fieldBox(dd, 'Package dimensions');
        const f = {};
        if (wBox) f.weight = textInputs(wBox).pop();
        const qBox = fieldBox(dd, 'Quantity');
        if (qBox && row.qty) f.qty = textInputs(qBox)[0];
        if (dimBox) {
          const ins = textInputs(dimBox).slice(-3);
          const byPh = (re) => ins.find((i) => re.test(i.placeholder || '') || re.test(i.getAttribute('aria-label') || ''));
          f.l = byPh(/length|長|长/i) || ins[0];
          f.w = byPh(/width|寬|宽/i) || ins[1];
          f.h = byPh(/height|高/i) || ins[2];
        }
        return f;
      };
      const same = (inp, v) => inp && Math.abs(parseFloat(inp.value) - parseFloat(v)) < 1e-6;
      let okRounds = 0;
      for (let round = 0; round < 12 && okRounds < 2; round++) {
        const f = getFields();
        if (!f.weight) throw E('找不到 Package weight 輸入框', 'Can\'t find the Package weight field', true);
        if (row.qty && !f.qty) throw E('找不到 Quantity 欄位', 'Can\'t find the Quantity field', true);
        if (!f.l || !f.w || !f.h) throw E('找不到 Package dimensions（Category 選了嗎？）', 'Can\'t find Package dimensions (is a Category selected?)', true);
        let allOk = true;
        for (const k of ['weight', 'l', 'w', 'h', ...(row.qty ? ['qty'] : [])]) {
          if (same(f[k], row[k])) continue;
          allOk = false;
          if (round < 3) setVal(f[k], row[k]);
          else typeVal(f[k], row[k]); // 備用方法：模擬鍵盤輸入
          await sleep(150);
        }
        okRounds = allOk ? okRounds + 1 : 0;
        await sleep(500);
      }
      if (okRounds < 2) {
        const f = getFields();
        throw E(`重量/尺寸填不進去（現在是 ${f.weight && f.weight.value} / ${f.h && f.h.value}×${f.w && f.w.value}×${f.l && f.l.value}）`, `Weight/dimensions won't stick (now ${f.weight && f.weight.value} / ${f.h && f.h.value}×${f.w && f.w.value}×${f.l && f.l.value})`, true);
      }

      // 5. Product compliance：含電池 → 選鋰電池選項；不含 → None of the above
      { const li0 = state.lib.find((x) => x.id === row.libId); if (li0) row.battery = !!li0.battery; }
      await setCompliance(getDialog() || d2, row.battery ? BATTERY_OPT : 'None of the above');
      // 6. 圖片（用商品庫裡「現在」的設定，生成清單後才改的圖片也會生效）
      const li = state.lib.find((x) => x.id === row.libId) || state.lib.find((x) => row.tpl && norm(x.name) === norm(row.tpl));
      if (li) row.img = li.img || '';
      await setImage(getDialog() || d2, row);
      // 7. LIVE auction settings（用商品和預設「現在」的設定）
      row.auc = aucOf(li && li.auc);
      await setAuction(getDialog() || d2, row);
      if (!row.cat) {
        const left0 = await verifyRow(d2, row, '');
        if (left0.length) throw E(badMsg(left0)[0], badMsg(left0)[0], true);
        return getDialog() || d2;
      }
      // 連續確認約 1 秒：類目沒有被清空才算成功
      const want = row._catView;
      let stable = true;
      for (let k = 0; k < 4 && stable; k++) { if (!catOk(want)) stable = false; else await sleep(250); }
      if (stable) {
        // 最後總核對：名稱、類目、重量、尺寸、數量、電池選項、圖片全部重新讀一遍
        const left = await verifyRow(d2, row, want);
        if (!left.length) { row.verified = true; setMsg(L('✓ 已核對：名稱、類目、重量、尺寸、數量、電池選項、圖片都正確', '✓ Checked: name, category, weight, dimensions, quantity, battery option and image are all correct'), 'ok'); return getDialog() || d2; }
        if (left.includes('cat') && pass < 2) { LOG('核對時類目不對，重來', left); await sleep(500); continue; }
        throw E(badMsg(left)[0], badMsg(left)[0], true);
      }
      LOG('類目被清空或改掉了，重新選擇', { want, now: catNow(), pass });
      setMsg(L(`類目被清空了，重新選擇（第 ${pass + 2} 次）…`, `Category was cleared — selecting again (try ${pass + 2})…`), 'warn');
      await sleep(800);
    }
    throw E('類目選了但一直被 TikTok 清空（已重試 3 次）', 'The category kept getting cleared by TikTok (tried 3 times)', true);
  }

  /* ---------------- TikTok 類目庫：讀取、儲存、搜尋 ---------------- */
  const CAT_KEY = 'ttfill_cats_v1';
  const CAT_CLOUD_URL = 'https://raw.githubusercontent.com/bunnyle/tiktok-templisting-autoupload/main/categories.json';
  function loadCats() {
    try { const c = JSON.parse(localStorage.getItem(CAT_KEY)); if (c && Array.isArray(c.paths)) return c; } catch (e) { /* 空 */ }
    return { paths: [], done: {}, updated: 0 };
  }
  let cats = loadCats();
  let catSet = new Set(cats.paths.map(norm));
  function saveCats() {
    try { localStorage.setItem(CAT_KEY, JSON.stringify(cats)); return true; }
    catch (e) { LOG('類目庫保存失敗', e); return false; }
  }
  function addCatPath(path) {
    const k = norm(path);
    if (catSet.has(k)) return false;
    catSet.add(k); cats.paths.push(path); return true;
  }

  // 搜尋類目：每個關鍵字都要出現；最後一段吻合的排前面
  function searchCats(q, limit = 30) {
    const toks = norm(q).split(' ').filter(Boolean);
    if (!toks.length) return [];
    const res = [];
    for (const p of cats.paths) {
      const n = norm(p);
      if (!toks.every((t) => n.includes(t))) continue;
      const last = norm(lastSegOf(p));
      const k = toks.join(' ');
      const score = last === k ? 0 : last.startsWith(k) ? 1 : last.includes(k) ? 2 : toks.every((t) => last.includes(t)) ? 3 : 4;
      res.push([score, p.length, p]);
    }
    res.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    return res.slice(0, limit).map((x) => x[2]);
  }
  const lastSegOf = (c) => (c || '').split(/\s+-\s+/).pop();

  // 簡寫類目（例如 "Patio Heater"）→ 類目庫裡唯一對得上的完整路徑
  function resolveCat(cat) {
    if (!cat || / - /.test(cat) || !cats.paths.length) return cat;
    const k = norm(cat), ks = k.replace(/(es|s)$/, '');
    const hits = cats.paths.filter((p) => { const l = norm(lastSegOf(p)); return l === k || l.replace(/(es|s)$/, '') === ks; });
    return hits.length === 1 ? hits[0] : cat;
  }

  /* ---- 備份檔：下載 / 讀取 ---- */
  const stamp = () => { const d = new Date(); return d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0'); };
  function downloadJSON(obj, filename) {
    const blob = new Blob([JSON.stringify(obj)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  // 合併類目：已有的跳過；回傳新增數
  function mergeCats(c) {
    if (!c || !Array.isArray(c.paths)) return -1;
    let n = 0;
    for (const p of c.paths) if (typeof p === 'string' && addCatPath(p)) n++;
    Object.assign(cats.done, c.done || {});
    cats.updated = Math.max(cats.updated || 0, c.updated || 0) || Date.now();
    saveCats();
    return n;
  }
  // 合併商品庫：同名的更新，沒有的新增
  function mergeLib(lib) {
    if (!Array.isArray(lib)) return { added: 0, updated: 0 };
    let added = 0, updated = 0;
    for (const it of lib) {
      if (!it || !it.name) continue;
      const ex = state.lib.find((x) => libKey(x.name) === libKey(it.name)); // 名稱結尾的場次、日期寫法不同也算同一個
      const nw = { ...it, mt: Date.now() }; delete nw.sv; delete nw.sg; // 同步記號是每台自己的，不跟檔案走
      if (ex) { Object.assign(ex, nw, { id: ex.id }); updated++; } else { state.lib.push({ ...nw, id: uid() }); added++; }
    }
    if (teamOn() && added + updated) state.libDirty = 1;
    saveState();
    return { added, updated };
  }

  /* ---- 讀取 TikTok 類目下拉（逐層展開） ---- */
  const catView = (b) => cascaderView(b);
  const catSearchInput = (b) => {
    const all = [...document.querySelectorAll('input')].filter((i) => visible(i) && /search/i.test(i.placeholder || '') && !/product/i.test(i.placeholder || ''));
    return all.find((i) => b.contains(i)) || all[0];
  };
  // 下拉面板 = 搜尋框往上、夠高、裡面有清單的那一層
  function catPopup(search) {
    let el = search && search.parentElement;
    while (el && el !== document.body) {
      if (el.getBoundingClientRect().height > 150 && catColumns(el).length) return el;
      el = el.parentElement;
    }
    return null;
  }
  // 一個「欄」：所有子元素都是一行一行的選項（高 18~70px、有文字、垂直排列）
  const isItem = (e) => {
    if (!visible(e) || e.querySelector('input')) return false;
    const r = e.getBoundingClientRect();
    return r.height >= 18 && r.height <= 70 && r.width > 60 && !!(e.innerText || '').trim();
  };
  const isDisabled = (el) => /disabled/i.test(el.className || '') || el.getAttribute('aria-disabled') === 'true';
  function catColumns(popup) {
    // TikTok 真實結構：每一層是 ul.core-cascader-list（或 arco-cascader-list），選項是 li
    const real = [...popup.querySelectorAll('ul[class*="cascader-list"]')].filter((u) => visible(u) && u.querySelector('li'));
    if (real.length) return real.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
    const cols = [];
    for (const el of popup.querySelectorAll('*')) {
      const kids = [...el.children].filter(visible);
      if (!kids.length || !kids.every(isItem)) continue;
      if (kids.length >= 2) {
        const l0 = kids[0].getBoundingClientRect().left;
        if (!kids.every((k) => Math.abs(k.getBoundingClientRect().left - l0) < 3)) continue; // 橫排（例如麵包屑）不算
      } else if (el.getBoundingClientRect().width < 120) continue;
      if (/all categories/i.test(el.innerText) && kids.length < 8 && kids.some((k) => /all categories/i.test(k.innerText))) continue;
      cols.push(el);
    }
    // 去掉包在別的欄裡面的
    const out = cols.filter((c) => !cols.some((o) => o !== c && o.contains(c)));
    return out.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
  }
  const colItems = (col) => {
    const lis = [...col.children].filter((e) => e.tagName === 'LI' && /cascader-list-item/.test(e.className || ''));
    const els = lis.length ? lis : [...col.children].filter(isItem);
    return els.map((el) => ({
      el,
      label: (el.innerText || el.textContent || '').split('\n')[0].trim(),
      kids: !!el.querySelector('.arco-icon-right, svg[class*="icon-right"], [class*="arrow"], [class*="expand"]') || (!lis.length && !!el.querySelector('svg')),
      disabled: isDisabled(el),
    })).filter((x) => x.label);
  };
  const colSig = (col) => colItems(col).map((x) => x.label).join('|');

  let catStop = false;
  async function crawlCats(full, progress) {
    catStop = false;
    if (full) cats.done = {};
    const dlg = await openDialog();
    const box = fieldBox(dlg, 'Category');
    if (!box) throw E('找不到 Category 欄位', 'Can\'t find the Category field', true);
    realClick(catView(box));
    const search = await waitFor(() => catSearchInput(box), 4000);
    if (!search) throw E('打不開 Category 下拉', 'Couldn\'t open the Category dropdown');
    if (search.value) { setVal(search, '', { blur: false }); await sleep(500); }
    const pop = () => catPopup(catSearchInput(box) || search);
    if (!(await waitFor(pop, 4000))) throw E('找不到類目清單（請按「類目診斷」並把結果發給 Claude）', 'Can\'t find the category list (press “Category diagnostics” and send the result to Claude)');
    // 回到最上層
    const goRoot = async () => {
      const p = pop(); if (!p) return;
      const a = findByText(p, 'All categories')[0] ||
        [...p.querySelectorAll('*')].find((e) => visible(e) && /^all categories\b/.test(norm(e.textContent)) && norm(e.textContent).length < 22);
      if (a) { realClick(a); await sleep(700); }
    };
    await goRoot();

    let found = 0, visitedParents = 0, expandFails = 0, anyExpanded = false;
    const findCol = (labels) => (pop() ? catColumns(pop()) : []).find((c) => { const s = new Set(colItems(c).map((x) => x.label)); return labels.every((l) => s.has(l)); });

    // 確保「這一層」的欄位在畫面上（欄位被擠掉時，用麵包屑回去）
    async function ensureCol(prefix, labels) {
      let col = findCol(labels);
      if (col) return col;
      // 從最上層一路點回來
      await goRoot();
      for (let d = 0; d < prefix.length; d++) {
        const c = (pop() ? catColumns(pop()) : []).find((cc) => colItems(cc).some((x) => x.label === prefix[d]));
        const it = c && colItems(c).find((x) => x.label === prefix[d]);
        if (!it) break;
        realClick(it.el);
        await waitFor(() => (pop() ? catColumns(pop()) : []).some((cc) => colItems(cc).length && !colItems(cc).some((x) => x.label === prefix[d]) && cc.getBoundingClientRect().left > c.getBoundingClientRect().left), 3000);
        await sleep(250);
      }
      return await waitFor(() => findCol(labels), 2000);
    }

    let where = '';
    async function dfs(prefix, labelsHint) {
      where = prefix.join(' › ') || 'All categories';
      const col = labelsHint ? await ensureCol(prefix, labelsHint) : (pop() ? catColumns(pop())[0] : null);
      if (!col) throw E(`讀到「${where}」時找不到這一層的清單`, `Lost the category list at “${where}”`);
      const list = colItems(col).map((x) => ({ label: x.label, kids: x.kids, disabled: x.disabled }));
      const labels = list.map((x) => x.label);
      for (const it of list) {
        if (catStop) return;
        const path = [...prefix, it.label];
        const key = path.join(' - ');
        if (it.disabled) continue; // 灰色不可選的類目（例如 Pre-Owned）跳過
        if (!it.kids) { if (addCatPath(key)) found++; continue; }
        if (cats.done[key]) continue; // 已讀過的整個分支跳過
        const c = await ensureCol(prefix, labels);
        const el = c && colItems(c).find((x) => x.label === it.label);
        if (!el) continue;
        const before = new Set((pop() ? catColumns(pop()) : []).map(colSig));
        const parentSig = colSig(c);
        visitedParents++;
        progress(found, cats.paths.length, path.join(' › '));
        // 子欄 = 父欄右邊緊接的那一欄；被點的項目會亮起（class 含 active）
        const colsNow = () => (pop() ? catColumns(pop()) : []);
        const parentCol = () => colsNow().find((cc) => colSig(cc) === parentSig);
        const rightOf = () => { const cs = colsNow(); const i = cs.findIndex((cc) => colSig(cc) === parentSig); return i >= 0 ? cs[i + 1] : null; };
        const myLi = () => { const pc = parentCol(); const x = pc && colItems(pc).find((y) => y.label === it.label); return x && x.el; };
        const isActive = () => { const li = myLi(); return !!li && /active/i.test(li.className || ''); };
        const prevRight = rightOf();
        const prevSig = prevRight ? colSig(prevRight) : '';
        const waitStable = async (ms) => {
          let last = '', stable = 0;
          return (await waitFor(() => {
            const r = rightOf(); const g = r ? colSig(r) : '';
            const ok = g && (g !== prevSig || isActive());
            if (ok && g === last) stable++; else { last = ok ? g : ''; stable = 0; }
            return ok && stable >= 2 ? g : null;
          }, ms, 120)) || '';
        };
        let sig = '';
        if (isActive() && prevRight) sig = prevSig; // 打開時已經展開的那一路
        else {
          const tries = [
            (li) => realClick(li.querySelector('[class*="list-item-label"] > div') || li),
            (li) => (li.querySelector('[class*="list-item-label"]') || li).click(),
            (li) => realClick(li),
            (li) => li.click(),
          ];
          for (const t of tries) {
            const li = myLi() || el.el;
            t(li);
            sig = await waitStable(2500);
            if (sig) break;
          }
        }
        if (!sig) {
          expandFails++;
          LOG('點不開：', key);
          if (expandFails >= 3 && !anyExpanded) throw E('TikTok 的類目點不開（請按「類目診斷」並把結果發給 Claude）', 'Couldn\'t expand TikTok categories (press “Category diagnostics” and send the result to Claude)');
          continue; // 不當成末級類目保存，下次更新會再試
        }
        anyExpanded = true;
        await dfs(path, sig.split('|'));
        if (catStop) return;
        cats.done[key] = true;
        if (visitedParents % 5 === 0) { cats.updated = Date.now(); saveCats(); }
      }
    }
    let failed = null;
    try {
      await dfs([], null);
    } catch (e) {
      failed = e;
    }
    cats.updated = Date.now();
    const saved = saveCats();
    if (failed) { // 出錯時不關彈窗，方便看停在哪裡；已讀到的都保存了
      failed.message += L(`（已保存 ${cats.paths.length} 個，下次會接著讀）`, ` (${cats.paths.length} saved; the next run continues from here)`);
      throw failed;
    }
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await sleep(300);
    await closeDialog();
    if (!saved) throw E('類目太多，瀏覽器存不下', 'Too many categories to store in the browser');
    return { found, total: cats.paths.length, stopped: catStop };
  }

  // 類目診斷：把下拉的結構摘要複製給 Claude
  async function catDiagnose() {
    const out = [];
    const dlg = getDialog();
    if (!dlg) return 'Open “Create temporary listing” first.';
    const box = fieldBox(dlg, 'Category');
    out.push('box: ' + !!box);
    if (!box) return out.join('\n');
    const v = catView(box);
    out.push('view: ' + v.tagName + '.' + String(v.className).slice(0, 80) + ' [' + norm(v.innerText).slice(0, 60) + ']');
    realClick(v);
    const s = await waitFor(() => catSearchInput(box), 3000);
    out.push('search: ' + !!s + (s ? ' ph=' + s.placeholder : ''));
    await sleep(800);
    const p = s && catPopup(s);
    out.push('popup: ' + (p ? p.tagName + '.' + String(p.className).slice(0, 80) + ' h=' + Math.round(p.getBoundingClientRect().height) : 'null'));
    let el = s && s.parentElement;
    for (let i = 0; i < 8 && el; i++, el = el.parentElement) out.push(`  up${i}: ${el.tagName}.${String(el.className).slice(0, 60)} h=${Math.round(el.getBoundingClientRect().height)} kids=${el.children.length}`);
    if (p) {
      const cols = catColumns(p);
      out.push('columns: ' + cols.length);
      cols.forEach((c, i) => {
        const it = colItems(c);
        out.push(`  col${i}: ${c.tagName}.${String(c.className).slice(0, 60)} items=${it.length} left=${Math.round(c.getBoundingClientRect().left)}`);
        it.slice(0, 4).forEach((x) => out.push(`    - ${x.label} kids=${x.kids} <${x.el.tagName}.${String(x.el.className).slice(0, 50)}> html=${x.el.innerHTML.replace(/\s+/g, ' ').slice(0, 160)}`));
      });
    }
    // 搜索結果的結構（用來查「搜索有結果、點了卻沒選上」）
    try {
      if (s) {
        setVal(s, 'shirt', { blur: false });
        await sleep(1800);
        const rows = [];
        for (const e of document.querySelectorAll('li, [role="option"], [class*="option"], [class*="item"], div, span')) {
          if (!visible(e) || e.contains(s) || e.closest('#ttfill-panel')) continue;
          const t = norm(e.innerText);
          if (!t || t.length > 300 || !t.includes(' - ') || !t.includes('shirt')) continue;
          rows.push(e);
        }
        const deep = rows.filter((e) => !rows.some((o) => o !== e && e.contains(o)));
        out.push('search results: ' + deep.length);
        deep.slice(0, 2).forEach((e, i) => {
          out.push(`  r${i}: <${e.tagName}.${String(e.className).slice(0, 60)}> role=${e.getAttribute('role') || ''} h=${Math.round(e.getBoundingClientRect().height)} text=${norm(e.innerText).slice(0, 80)}`);
          out.push('    html=' + e.outerHTML.replace(/\s+/g, ' ').slice(0, 260));
          let a = e.parentElement;
          for (let k = 0; k < 4 && a; k++, a = a.parentElement) out.push(`    up${k}: <${a.tagName}.${String(a.className).slice(0, 60)}> role=${a.getAttribute('role') || ''} tabindex=${a.getAttribute('tabindex')}`);
        });
      }
    } catch (e) { out.push('search dump error: ' + e.message); }
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    return out.join('\n');
  }

  // 類目選擇框：按 TikTok / Arco 的元件名稱找，框是空白的也找得到
  function cascaderView(b) {
    const pref = [...b.querySelectorAll('[class*="cascader-view"], [class*="select-view"]')].filter((e) => {
      if (!visible(e) || [...e.querySelectorAll('input')].some((i) => /search/i.test(i.placeholder || ''))) return false;
      const h = e.getBoundingClientRect().height;
      return h <= 64;
    });
    if (pref.length) return pref.find((e) => !pref.some((o) => o !== e && o.contains(e))); // 最外層那個
    const ok = (e) => {
      if (!visible(e)) return false;
      const r = e.getBoundingClientRect();
      if (r.height > 60 || r.height < 10) return false;
      return ![...e.querySelectorAll('input')].some((i) => /search/i.test(i.placeholder || ''));
    };
    const c = [...b.querySelectorAll('[class*="select"], [class*="cascader"], [role="combobox"]')].filter(ok);
    return c.find((e) => !c.some((o) => o !== e && e.contains(o))) || b;
  }

  /* ---------------- 圖片庫：圖片存在瀏覽器的 IndexedDB ---------------- */
  state.imgs = state.imgs || []; // [{ id, name, w, h }]
  let idbP = null;
  function idb() { // 連線只開一次並重複使用（以前每次讀寫都開新連線，匯入很多圖片會越來越慢甚至卡住）
    if (idbP) return idbP;
    idbP = new Promise((res, rej) => {
      const r = indexedDB.open('ttfill_images', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('img');
      r.onsuccess = () => { const db = r.result; db.onversionchange = () => { db.close(); idbP = null; }; db.onclose = () => { idbP = null; }; res(db); };
      r.onerror = () => { idbP = null; rej(r.error || new Error('IndexedDB error')); };
      r.onblocked = () => { idbP = null; rej(new Error(L('圖片資料庫被其他分頁佔用，請關掉其他 TikTok 分頁再試', 'The image database is in use by another tab — close other TikTok tabs and retry'))); };
    });
    return idbP;
  }
  async function idbDo(mode, fn, retry = true) {
    const db = await idb();
    return new Promise((res, rej) => {
      let t, out;
      try { t = db.transaction('img', mode); out = fn(t.objectStore('img')); } catch (e) {
        idbP = null; // 連線被關掉了：重連一次
        if (retry) idbDo(mode, fn, false).then(res, rej); else rej(e);
        return;
      }
      t.oncomplete = () => res(out && out.result);
      t.onerror = () => rej(t.error || new Error('IndexedDB error'));
      t.onabort = () => rej(t.error || new Error(L('寫入被中止（瀏覽器儲存空間可能不夠）', 'Write aborted (browser storage may be full)')));
    });
  }
  const imgPut = (id, blob) => idbDo('readwrite', (st) => st.put(blob, id));
  const imgGet = (id) => idbDo('readonly', (st) => st.get(id));
  const imgDel = (id) => idbDo('readwrite', (st) => st.delete(id));
  const imgURLs = {};
  async function imgURL(id) {
    if (imgURLs[id]) return imgURLs[id];
    const b = await imgGet(id).catch(() => null);
    return b ? (imgURLs[id] = URL.createObjectURL(b)) : '';
  }
  // 大圖縮到最長邊 1600px（JPEG），省空間；小圖保留原檔
  async function prepImage(file) {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    if (k === 1 && file.size < 1.5e6 && /jpe?g|png|webp/.test(file.type)) return { blob: file, w: bmp.width, h: bmp.height };
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.88));
    return { blob, w: c.width, h: c.height };
  }
  async function addImages(files, crop = true) {
    const ids = [];
    for (let f of files) {
      if (!/^image\//.test(f.type)) continue;
      if (crop) {
        const c = await cropDialog(f);
        if (c === null) continue; // 取消
        if (c !== 'orig') f = new File([c], f.name, { type: 'image/jpeg' });
      }
      const { blob, w, h } = await prepImage(f);
      const id = 'img' + uid();
      await imgPut(id, blob);
      state.imgs.push({ id, name: f.name.replace(/\.[^.]+$/, '') + '.jpg', w, h });
      ids.push(id);
    }
    saveState();
    return ids;
  }
  async function removeImage(id) {
    await imgDel(id).catch(() => {});
    state.imgs = state.imgs.filter((x) => x.id !== id);
    for (const it of state.lib) if (it.img === id) delete it.img;
    if (state.defImg === id) delete state.defImg;
    if (teamOn()) state.libDirty = 1;
    if (imgURLs[id]) { URL.revokeObjectURL(imgURLs[id]); delete imgURLs[id]; }
    saveState();
  }
  // 正方形裁剪框：拖動移位、滑桿放大；回傳 Blob / 'orig'（不裁剪）/ null（取消）
  function cropDialog(file) {
    return new Promise(async (resolve) => {
      const card = $('card');
      if (!card) return resolve('orig');
      if (card.classList.contains('min')) setMin(false);
      const url = URL.createObjectURL(file);
      const img = new Image();
      await new Promise((r) => { img.onload = r; img.onerror = r; img.src = url; });
      const W = img.naturalWidth, H = img.naturalHeight;
      if (!W || !H) { URL.revokeObjectURL(url); return resolve('orig'); }
      const V = 280, minS = V / Math.min(W, H);
      let s = minS, x = (V - W * s) / 2, y = (V - H * s) / 2;
      const ov = document.createElement('div');
      ov.className = 'cropov';
      ov.innerHTML = `
        <div class="cropbox">
          <div class="nm">${L('裁剪圖片（正方形）', 'Crop image (square)')}</div>
          <div class="meta">${escapeHtml(file.name)} · ${W}×${H}</div>
          <div class="vp"><img draggable="false"><div class="grid"></div></div>
          <input type="range" class="zoom" min="1" max="4" step="0.01" value="1">
          <div class="hint" style="margin:2px 0 8px">${L('拖動圖片調整位置，滑桿放大縮小', 'Drag to move, use the slider to zoom')}</div>
          <div class="btnrow" style="justify-content:flex-end">
            <button class="btn ghost" data-a="cancel">${L('取消', 'Cancel')}</button>
            <button class="btn ghost" data-a="orig">${L('不裁剪', 'Keep original')}</button>
            <button class="btn primary" data-a="ok">${L('確定', 'Done')}</button>
          </div>
        </div>`;
      card.appendChild(ov);
      const im = ov.querySelector('img'); im.src = url;
      const vp = ov.querySelector('.vp');
      const clamp = () => { x = Math.min(0, Math.max(V - W * s, x)); y = Math.min(0, Math.max(V - H * s, y)); };
      const draw = () => { clamp(); im.style.width = W * s + 'px'; im.style.height = H * s + 'px'; im.style.transform = `translate(${x}px,${y}px)`; };
      draw();
      ov.querySelector('.zoom').oninput = (e) => {
        const ns = minS * +e.target.value, cx = V / 2, cy = V / 2;
        x = cx - (cx - x) * (ns / s); y = cy - (cy - y) * (ns / s); s = ns; draw();
      };
      vp.addEventListener('pointerdown', (e) => {
        vp.setPointerCapture(e.pointerId);
        const sx = e.clientX - x, sy = e.clientY - y;
        const mv = (ev) => { x = ev.clientX - sx; y = ev.clientY - sy; draw(); };
        const up = () => { vp.removeEventListener('pointermove', mv); vp.removeEventListener('pointerup', up); };
        vp.addEventListener('pointermove', mv); vp.addEventListener('pointerup', up);
      });
      const finish = (v) => { ov.remove(); URL.revokeObjectURL(url); resolve(v); };
      ov.querySelector('[data-a=cancel]').onclick = () => finish(null);
      ov.querySelector('[data-a=orig]').onclick = () => finish('orig');
      ov.querySelector('[data-a=ok]').onclick = () => {
        const side = V / s, N = Math.min(1600, Math.round(side));
        const c = document.createElement('canvas'); c.width = N; c.height = N;
        const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, N, N);
        g.drawImage(img, -x / s, -y / s, side, side, 0, 0, N, N);
        c.toBlob((b) => finish(b || 'orig'), 'image/jpeg', 0.9);
      };
    });
  }
  async function recropImage(id) {
    const b = await imgGet(id).catch(() => null);
    if (!b) return false;
    const m = state.imgs.find((x) => x.id === id) || {};
    const c = await cropDialog(new File([b], m.name || 'image.jpg', { type: b.type || 'image/jpeg' }));
    if (!c || c === 'orig') return false;
    const { blob, w, h } = await prepImage(new File([c], m.name || 'image.jpg', { type: 'image/jpeg' }));
    await imgPut(id, blob); if (teamOn()) state.libDirty = 1;
    Object.assign(m, { w, h });
    if (imgURLs[id]) { URL.revokeObjectURL(imgURLs[id]); delete imgURLs[id]; }
    saveState();
    return true;
  }
  const blobToDataURL = (b) => new Promise((r, j) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.onerror = () => j(fr.error || new Error('read error')); fr.readAsDataURL(b); });
  const dataURLToBlob = async (u) => { // 不用 fetch（TikTok 頁面的 CSP 可能擋 data: 的 fetch），自己解碼
    const i = String(u).indexOf(','); if (i < 0) throw new Error('bad data URL');
    const bin = atob(u.slice(i + 1)), a = new Uint8Array(bin.length);
    for (let k = 0; k < bin.length; k++) a[k] = bin.charCodeAt(k);
    return new Blob([a], { type: (u.slice(5, i).split(';')[0]) || 'image/png' });
  };

  // 上架時：類目要求圖片（或商品有指定圖片）就自動上傳
  async function setImage(dlg, row) {
    const box = fieldBox(dlg, 'Images');
    if (!box) return; // 這個表單沒有圖片欄
    const done = () => !!box.querySelector('img[src]') || /\(\s*1\s*\/\s*1\s*\)/.test(box.innerText);
    if (done()) return;
    const lab = findByText(box, 'Images')[0];
    const near = lab ? [lab, lab.parentElement, lab.parentElement && lab.parentElement.parentElement].filter(Boolean).flatMap((e) => [e, ...e.children]) : [];
    const pseudoStar = near.some((e) => /\*/.test(getComputedStyle(e, '::before').content || '') || /\*/.test(getComputedStyle(e, '::after').content || ''));
    const required = pseudoStar || !!box.querySelector('[class*="symbol"], [class*="required"], [class*="asterisk"]') ||
      /^\s*\*/.test(box.textContent || '') || /at least 1 product image/i.test(box.innerText);
    const id = row.img && state.imgs.some((x) => x.id === row.img) ? row.img : (required ? state.defImg : null);
    if (!id) {
      if (required) throw E('這個類目需要上傳圖片，但商品沒有指定圖片，也沒有設定預設圖片', 'This category needs an image, but the product has no image and no default image is set');
      return;
    }
    const blob = await imgGet(id).catch(() => null);
    if (!blob) throw E('圖片庫裡找不到這張圖片', 'Image not found in the image library');
    const input = box.querySelector('input[type="file"]') || dlg.querySelector('input[type="file"][accept*="image"]') || dlg.querySelector('input[type="file"]');
    if (!input) throw E('找不到 TikTok 的圖片上傳欄', 'Can\'t find TikTok\'s image upload field', true);
    const meta = state.imgs.find((x) => x.id === id) || {};
    const dt = new DataTransfer();
    dt.items.add(new File([blob], meta.name || 'image.jpg', { type: blob.type || 'image/jpeg' }));
    input.files = dt.files;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    // TikTok 可能彈出「Edit image」裁剪框 → 自動按 Done
    const editDone = () => {
      const t = findByText(document.body, 'Edit image')[0];
      if (!t) return null;
      let m = t;
      for (let i = 0; i < 10 && m; i++) {
        m = m.parentElement;
        const b = m && findByText(m, 'Done')[0];
        if (b) return b.closest('button, [role="button"]') || b;
      }
      return null;
    };
    for (let k = 0; k < 3; k++) {
      const r = await waitFor(() => (done() ? 'done' : editDone() ? 'edit' : /fail|error|失敗/i.test(box.innerText) ? 'err' : null), 30000, 250);
      if (r !== 'edit') break;
      await sleep(400);
      const b = editDone(); if (b) realClick(b);
      await waitFor(() => !editDone(), 4000);
    }
    if (!done()) throw E('圖片上傳失敗（TikTok 沒有接受這張圖片）', 'Image upload failed (TikTok didn\'t accept the image)', true);
    await sleep(400);
  }

  const BATTERY_OPT = 'Rechargeable (lithium ion) batteries installed in or packed with equipment';
  async function setCompliance(dlg, target) {
    const box = fieldBox(dlg, 'Does your product contain the following?');
    if (!box) { if (target === 'None of the above') return; throw E('找不到 Product compliance（電池）欄位', 'Can\'t find the Product compliance (battery) field'); }
    const T = norm(target);
    const view = () => {
      const c = [...box.querySelectorAll('[class*="select"], [role="combobox"]')].filter((e) => {
        if (!visible(e)) return false;
        const r = e.getBoundingClientRect();
        return r.height >= 10 && r.height <= 80;
      });
      return c.find((e) => !c.some((o) => o !== e && e.contains(o) && norm(o.innerText))) || c[0] || box;
    };
    const isSet = () => {
      const t = norm(view().innerText);
      if (!t.includes(T.slice(0, 40))) return false;
      // 選電池時，None of the above 不應同時存在
      return target === 'None of the above' || !t.includes('none of the above');
    };
    if (isSet()) return;
    for (let attempt = 0; attempt < 2 && !isSet(); attempt++) {
      realClick(view());
      const opt = await waitFor(() => {
        const c = [];
        for (const e of document.querySelectorAll('li, [role="option"], [class*="option"], div, span, label')) {
          if (!visible(e) || box.contains(e) && view().contains(e) || e.closest('#ttfill-panel')) continue;
          if (norm(e.innerText) === T) c.push(e);
        }
        return c.find((e) => !c.some((o) => o !== e && e.contains(o)));
      }, 3000);
      if (!opt) continue;
      realClick(opt.closest('li, [role="option"], [class*="option"], label') || opt);
      await sleep(400);
      // 如果是多選，而且「None of the above」還在，就把它取消
      if (target !== 'None of the above' && norm(view().innerText).includes('none of the above')) {
        const none = [...document.querySelectorAll('li, [role="option"], [class*="option"], label')]
          .find((e) => visible(e) && norm(e.innerText) === 'none of the above');
        if (none) { realClick(none); await sleep(300); }
      }
      // 關掉下拉
      document.activeElement && document.activeElement.blur && document.activeElement.blur();
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await sleep(300);
    }
    if (!isSet()) throw (target === 'None of the above' ? E('電池欄沒能改回 None of the above', 'Couldn\'t reset the battery field to None of the above', true) : E('電池選項沒有選上（Product compliance）', 'Battery option didn\'t get selected (Product compliance)', true));
  }

  /* ---------------- 提交判斷 ---------------- */
  // 先等彈窗關閉，再看有沒有「Product submitted」提示（避免把上一次殘留的提示當成這次的）
  // 監看某一行的提交結果。用「行物件」而不是序號，重新生成清單後舊的監看不會寫錯行。
  // 回傳 'ok' | 'cancel' | 'timeout' | 'stale'
  let watchGen = 0;
  async function watchSubmit(row, timeout) {
    const gen = ++watchGen; // 同一時間只有最新的監看有效，避免舊的監看把別的商品也標成已提交
    const token = (row._w = (row._w || 0) + 1);
    const toastSeen = () => findByText(document.body, 'product submitted', { exact: false }).length > 0;
    const res = await waitFor(() => (!getDialog() ? 'closed' : null), timeout, 300);
    if (row._w !== token || gen !== watchGen || !state.rows.includes(row)) return 'stale';
    const i = state.rows.indexOf(row);
    let out;
    if (res === 'closed' && (await waitFor(toastSeen, 3000))) {
      row.status = '✅ 已提交'; if (!isPro()) freeCount();
      if (state.idx === i) state.idx = nextPending(i + 1);
      out = 'ok';
    } else if (res === 'closed') {
      row.status = '已取消';
      out = 'cancel';
    } else {
      out = 'timeout';
    }
    saveState(); render();
    return out;
  }
  // 背景監看：你手動按 Submit 後，自動標記成功並跳到下一個
  function watchLater(row, okMsg) {
    armReview();   // 你手動按 Submit 的也要監看審核結果
    watchSubmit(row, 15 * 60 * 1000).then((r) => { if (r === 'ok') { setMsg(okMsg || L('已提交', 'Submitted'), 'ok'); armReview(); } });
  }

  // 下一個還沒提交的行（從 from 開始找，找不到就從頭找）
  function nextPending(from) {
    const n = state.rows.length;
    for (let k = 0; k < n; k++) { const j = (from + k) % n; if (!state.rows[j].status.startsWith('✅')) return j; }
    return n;
  }

  // 關掉 TikTok 的彈窗（自動上架時跳過有問題的商品用）
  async function closeDialog() {
    const d = getDialog();
    if (!d) return true;
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); // 先收起打開的下拉
    await sleep(200);
    const c = findByText(d, 'Cancel')[0];
    const btn = c && (c.closest('button, [role="button"]') || c);
    if (btn) realClick(btn);
    else { const x = d.querySelector('.arco-drawer-close-icon, [class*="close-icon"], [aria-label="Close"]'); if (x) realClick(x); }
    // TikTok 會問「Discard your changes?」→ 按 Discard
    const confirmBtn = () => {
      for (const t of ['Discard', 'Leave', 'Confirm', 'OK', 'Yes', 'Exit']) {
        const cands = findByText(document.body, t).map((e) => e.closest('button, [role="button"]') || e).filter(visible);
        const inModal = cands.find((e) => e.closest('[class*="modal"], [class*="Modal"], [role="dialog"], [class*="popconfirm"]'));
        if (inModal) return inModal; // 只點確認彈窗裡的按鈕，不要誤點頁面上其他的 OK / Yes
      }
      return null;
    };
    const r = await waitFor(() => (!getDialog() ? 'closed' : confirmBtn()), 3000);
    if (r === 'closed') return true;
    if (r) { realClick(r); }
    return !!(await waitFor(() => !getDialog(), 4000));
  }

  // 填一行。submit=true 自動按 Submit；defer=true（全部自動上架）時，有問題的先關掉彈窗跳過。
  // 回傳 'ok' 已提交 | 'defer' 已跳過、稍後手動處理 | 'wait' 等你手動 | 'fail' 卡住了
  async function fillOne(i, submit, defer) {
    const row = state.rows[i];
    if (!row) return 'fail';
    if (row.status.startsWith('✅')) return 'ok'; // 已提交過的不重複上
    if (freeLeft() <= 0) { setMsg(L(`🔒 免費版每天只能上架 ${FREE_PER_DAY} 個 listing，今天已用完。輸入授權碼解鎖不限數量。`, `🔒 Free plan: ${FREE_PER_DAY} listing per day — used up today. Enter a license code to unlock unlimited.`), 'warn'); return 'fail'; }
    const CONT = () => L('已提交，按「上架剩下的」繼續', 'Submitted — press “Upload remaining” to continue');
    const skip = async (status, msg, type) => {
      row.status = status; saveState(); render();
      if (!defer) { setMsg(msg, type || 'warn'); if (getDialog()) watchLater(row, CONT()); return 'wait'; }
      setMsg(L('跳過：', 'Skipped: ') + baseName(row.name) + ' (' + status.replace(/^❌\s*|^待確認：/, '') + ')', 'warn');
      if (await closeDialog()) return 'defer';
      setMsg(L('出錯：TikTok 彈窗關不掉，自動上架停在這裡。請手動處理這一個再按「上架剩下的」', 'Error: couldn\'t close the TikTok window, so auto-upload stopped here. Handle this one manually, then press “Upload remaining”'), 'err');
      if (getDialog()) watchLater(row, CONT());
      return 'fail';
    };
    setMsg(L('填寫中：', 'Filling: ') + row.name);
    row.status = '填寫中';
    render();
    let dlg;
    try {
      // 暫時性的問題（彈窗還沒準備好、欄位暫時找不到、圖片沒傳上…）自動關掉彈窗重新開始，最多再試 2 次；
      // 類目找不到、沒有圖片這類重試也沒用的問題直接報錯
      for (let attempt = 0; ; attempt++) {
        try { dlg = await fillRow(row); break; }
        catch (e) {
          if (!e.retry || attempt >= 2) throw e;
          LOG(`第 ${attempt + 1} 次失敗，關掉彈窗重來`, e.message);
          row.tries = attempt + 1;
          setMsg(L(`遇到問題（${e.message}），重新開始（第 ${attempt + 2} 次）…`, `Hit a problem (${e.message}) — starting over (try ${attempt + 2})…`), 'warn');
          if (getDialog()) await closeDialog();
          await sleep(1500);
        }
      }
    } catch (e) {
      LOG(e);
      return skip('❌ ' + e.message, L('出錯：', 'Error: ') + e.message + (getDialog() ? L('（可以手動改好後按 Submit，會自動記錄）', ' (fix it in TikTok and press Submit — it will be recorded automatically)') : ''), 'err');
    }
    if (row.catNote) {
      return skip(row.catMissing ? '待確認：' + L('沒有設定類目', 'no category set') : '待確認：' + L('類目選了最接近的「' + lastSeg(row.catNote) + '」', 'closest category picked: “' + lastSeg(row.catNote) + '”'),
        row.catMissing ? L(`⚠️ ${row.catNote}，請手動選類目後按 Submit。之後在商品庫補上類目就不用每次手動選。`, `⚠️ ${row.catNote} — pick the category manually, then press Submit. Add the category in the Library to skip this next time.`)
                       : L(`⚠️ 類目沒有完全對上，選了最接近的「${row.catNote}」，請確認後手動按 Submit`, `⚠️ No exact category match — picked the closest: “${row.catNote}”. Check it, then press Submit manually.`));
    }
    { const g = await finalGate(getDialog() || dlg, row);
      if (g.bad.length) {
        return skip('❌ ' + badMsg(g.bad)[0], L('⚠️ 提交前最後核對沒通過，沒有按 Submit：', '⚠️ Final check before Submit failed — not submitting: ') + badMsg(g.bad)[0] + L('。改好後手動按 Submit', '. Fix it, then press Submit manually'), 'err');
      }
      LOG('最後核對通過', g.a);
      setMsg(L(`✓ 提交前最後核對通過：數量 ${row.qty}${row.qtyDef ? '（預設）' : ''} · 起拍價 ${g.a.bid} · 時長 ${g.a.dur} · ${g.a.fmt} · 倉庫 ${g.a.wh}`, `✓ Final check passed: qty ${row.qty}${row.qtyDef ? ' (default)' : ''} · start bid ${g.a.bid} · duration ${g.a.dur} · ${g.a.fmt} · warehouse ${g.a.wh}`), 'ok');
      await sleep(700); }
    row.status = '已填好'; saveState(); render();
    if (!submit) {
      setMsg(L('已填好，請檢查後按 Submit', 'Filled — check it, then press Submit'));
      watchLater(row, L('已提交', 'Submitted'));
      return 'wait';
    }
    // TikTok 標紅的錯誤文字
    const isRed = (e) => { const c = (getComputedStyle(e).color.match(/\d+/g) || []).map(Number); return c.length >= 3 && c[0] > 170 && c[1] < 120 && c[2] < 120; };
    const errNow = () => {
      const d = getDialog(); if (!d) return null;
      const t = [...new Set([...d.querySelectorAll('[class*="error"], [class*="explain"], [role="alert"]')]
        .filter((e) => visible(e) && isRed(e)).map((e) => (e.innerText || '').trim()).filter((x) => x && x.length < 200 && !x.includes('\n')))];
      return t.length ? t : null;
    };
    let r = '', errs = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      const d = getDialog() || dlg;
      const btn = findSubmit(d);
      if (!btn) return skip('❌ ' + L('找不到 Submit 按鈕', 'Can\'t find the Submit button'), L('出錯：找不到 Submit 按鈕', 'Error: can\'t find the Submit button'), 'err');
      const errBefore = (errNow() || []).join('|');
      await sleep(400);
      armReview(); realClick(btn);
      setMsg(L('已按 Submit，等待結果…', 'Submit pressed, waiting for the result…'));
      const early = await waitFor(() => (!getDialog() ? 'closed' : ((errNow() || []).join('|') !== errBefore && errNow()) ? 'invalid' : null), 45000, 300);
      if (early === 'closed') { r = await watchSubmit(row, 3000); break; }
      await sleep(700);
      errs = errNow();
      if (!errs) { r = 'timeout'; break; }
      // 缺圖片 → 補上圖片再提交一次
      const imgId = row.img || state.defImg;
      if (attempt === 0 && errs.some((t) => /image|圖片|图片/i.test(t)) && imgId && state.imgs.some((x) => x.id === imgId)) {
        setMsg(L('TikTok 要求圖片，正在補上傳…', 'TikTok requires an image — uploading it…'));
        try { await setImage(getDialog() || d, { ...row, img: imgId }); continue; } catch (e) { errs.push(e.message); }
      }
      r = 'invalid'; break;
    }
    if (r === 'ok') { setMsg(L('已提交', 'Submitted'), 'ok'); armReview(); return 'ok'; }
    if (r === 'invalid') {
      const why = errs.join('；');
      const needImg = errs.some((t) => /image|圖片|图片/i.test(t)) && !(row.img || state.defImg);
      return skip('❌ ' + L('TikTok 不接受：', 'TikTok rejected: ') + why + (needImg ? L('（到圖片庫上傳圖片並設 ★ 預設）', ' (upload an image and set a ★ default in the image library)') : ''),
        L('⚠️ TikTok 不接受：', '⚠️ TikTok rejected: ') + why + L('。改好後手動按 Submit', '. Fix it, then press Submit manually'));
    }
    if (r === 'timeout') return skip('❌ ' + L('按了 Submit 但彈窗沒關（可能有欄位標紅）', 'Submit pressed but the window stayed open (a field may be flagged red)'),
      L('⚠️ 按了 Submit 但彈窗沒關：請看 TikTok 彈窗裡哪一欄標紅，改好後手動按 Submit', '⚠️ Submit pressed but the window stayed open: check which field is flagged red in TikTok, fix it, then press Submit'));
    if (r === 'stale') return 'ok';
    // 彈窗關了但沒看到成功提示：不要自動重試，避免重複上架
    row.status = '待確認：' + L('沒看到「提交成功」，請在 TikTok 列表確認', 'no “submitted” confirmation — check the TikTok list');
    saveState(); render();
    setMsg(L('⚠️ 彈窗關了但沒看到「提交成功」，請在 TikTok 列表確認這一個有沒有上去', '⚠️ The window closed but no “submitted” confirmation appeared — check the TikTok list to see if it went up'), 'warn');
    return defer ? 'defer' : 'wait';
  }

  async function fillNext() {
    if (busy) return;
    if (!state.rows[state.idx]) { setMsg(L('全部完成 🎉（或先生成今天的清單）', 'All done 🎉 (or generate today\'s list first)'), 'ok'); return; }
    busy = true; setRunning(true, false);
    try { await fillOne(state.idx, !!state.auto, false); } finally { busy = false; setRunning(false); }
  }

  let stopFlag = false;
  // 全部自動上架：依序上所有還沒提交的；有問題的先跳過，最後集中提示
  async function runAll() {
    if (busy) return;
    const todo = state.rows.filter((r) => !r.status.startsWith('✅'));
    if (!todo.length) { setMsg(L('全部完成 🎉', 'All done 🎉'), 'ok'); return; }
    // 商品沒有自己的數量、用「預設數量」時，開始前讓你確認一次（避免忘了改、整批都用 500 上架）
    { const dflt = todo.filter((r) => r.qtyDef !== false && !(state.lib.find((x) => x.id === r.libId) || {}).qty);
      const ackKey = dflt.map((r) => r.libId + ':' + state.qty).join(',');
      if (dflt.length && state.qtyAck !== ackKey) {
        const lines = dflt.slice(0, 12).map((r) => '・' + baseName(r.name)).join('\n') + (dflt.length > 12 ? `\n…${L('還有', '+')} ${dflt.length - 12}` : '');
        if (!window.confirm(L(`以下 ${dflt.length} 個商品沒有設定數量，會用預設數量 ${state.qty}：\n\n${lines}\n\n數量對嗎？按「確定」開始上架，按「取消」先去改。`,
          `${dflt.length} item(s) have no quantity of their own and will use the default (${state.qty}):\n\n${lines}\n\nOK to continue? Press Cancel to fix first.`))) {
          setMsg(L('已取消：請先在商品庫給這些商品填數量，或改「預設數量」', 'Cancelled — set a quantity on these products or change the default qty'), 'warn'); return;
        }
        state.qtyAck = ackKey; saveState();
      } }
    busy = true; stopFlag = false; setRunning(true, true);
    let n = 0, failed = false;
    const deferred = [];
    try {
      for (const row of todo) {
        if (stopFlag || !state.rows.includes(row)) break;
        state.idx = state.rows.indexOf(row); saveState(); render();
        const r = await fillOne(state.idx, true, true);
        if (r === 'ok') n++;
        else if (r === 'defer') deferred.push(row);
        else { failed = true; break; }
        await sleep(1200);
      }
    } finally {
      busy = false; setRunning(false);
    }
    if (failed) return; // fillOne 已經寫了提示
    const left = state.rows.filter((r) => !r.status.startsWith('✅'));
    if (left.length) { state.idx = state.rows.indexOf(left[0]); saveState(); render(); }
    if (stopFlag) setMsg(L(`已停止（這次上了 ${n} 個，還剩 ${left.length} 個）`, `Stopped (uploaded ${n} this run, ${left.length} left)`), 'warn');
    else if (!left.length) setMsg(L(`全部完成 🎉 這次上了 ${n} 個`, `All done 🎉 Uploaded ${n} this run`), 'ok');
    else setMsg(L(`⚠️ 自動上架完成 ${n} 個。還有 ${left.length} 個需要你手動處理（橙色＝待確認，紅色＝出錯）：點那一行 → 按「填這個」，檢查後在 TikTok 按 Submit。`,
      `⚠️ Auto-uploaded ${n}. ${left.length} need your attention (orange = check, red = error): click the row → press “Fill this”, check it, then press Submit in TikTok.`), 'warn');
  }

  /* ---------------- 商品庫 ----------------
     每個商品存一個名字模板：{PT} 和 {DATE} 會在生成清單時換成當天的值 */
  // 預設商品庫：公開版是空的，每個人自己新增，或用商品庫的「匯入商品庫」搬過來。{PT} = 場次，{DATE} = 日期
  const DEFAULT_LIB = [];
  const OLD_DEFAULTS = [];
  const uid = () => Math.random().toString(36).slice(2, 9);
  function mergeDefaults() {
    let added = 0;
    for (const d of DEFAULT_LIB) {
      if (state.lib.some((x) => norm(x.name) === norm(d.name))) continue;
      state.lib.push({ id: uid(), ...d });
      added++;
    }
    saveState();
    return added;
  }
  state.lib = (state.lib || []).map((x) => ({ ...x, name: x.name.replace(/PT\{PT\}/g, '{PT}') })); // 舊版格式升級
  if (!state.seeded) { mergeDefaults(); state.seeded = 2; saveState(); }
  else if (state.seeded === 1) {
    const old = new Set(OLD_DEFAULTS.map(norm));
    state.lib = state.lib.filter((x) => !old.has(norm(x.name)));
    state.seeded = 2; saveState();
  }
  if (state.batMig !== 2) { state.batMig = 2; saveState(); }
  state.pt = state.pt || 'PT1';
  if (state.qty == null || state.qty === '') state.qty = '500'; // 預設數量真的存起來（以前只是顯示）
  const today = () => { const d = new Date(); return String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0'); };
  const ptLabel = () => fieldVal('session'); // 場次是自定義文字，不再自動加 PT / 轉大寫
  // 去掉名稱結尾的場次和日期（例如「 - PT1 - 1027」「 -  - 1022」「 - PT2」），再統一接上 {PT} 和 {DATE}
  const stripPtDate = (name) => {
    let n = String(name).trim();
    n = n.replace(/\s*-\s*\{PT\}\s*(-\s*\{DATE\})?\s*$/i, '');
    n = n.replace(/\s*-\s*(PT\s*\d+)?\s*-\s*(\d{3,4})?\s*$/i, '');
    n = n.replace(/\s*-\s*PT\s*\d+\s*$/i, '');
    return n.trim();
  };
  const toTemplate = (name) => stripPtDate(name) + '  - {PT} - {DATE}';
  // 名稱格式是一個完全自定義的範本：{name} 商品名、{session} 場次、{date} 日期（也可寫 {名稱} {場次} {日期}）
  const NAMETPL_DEF = '{name}  - {session} - {date}';
  if (state.nameTpl == null) { // 從舊版「加在前/後」設定轉成範本
    const f = state.nameFmt;
    if (f) {
      const sep = f.sep === 'space' ? ' ' : ` ${f.sep || '-'} `;
      const pts = f.order === 'date-pt' ? [['date', '{date}'], ['pt', '{session}']] : [['pt', '{session}'], ['date', '{date}']];
      const pick = (side) => pts.filter(([k]) => f[k] === side).map(([, v]) => v);
      state.nameTpl = [...pick('before'), '{name}', ...pick('after')].join(sep);
    } else state.nameTpl = NAMETPL_DEF;
    saveState();
  }
  // 欄位（場次 / 日期 / 自訂…，名稱可改、可增刪）和「名稱元素」（商品名、欄位、文字，可拖動排序）
  const tplToEls = (tpl) => String(tpl).split(/(\{(?:name|名稱)\}|\{(?:session|pt|場次)\}|\{(?:date|日期)\})/i).filter(Boolean).map((x) => {
    if (/^\{(name|名稱)\}$/i.test(x)) return { t: 'name' };
    if (/^\{(session|pt|場次)\}$/i.test(x)) return { t: 'f', id: 'session' };
    if (/^\{(date|日期)\}$/i.test(x)) return { t: 'f', id: 'date' };
    return { t: 'text', v: x };
  });
  if (!Array.isArray(state.fields)) { state.fields = [{ id: 'session' }, { id: 'date' }]; saveState(); }
  if (!Array.isArray(state.nameEls)) { state.nameEls = tplToEls(state.nameTpl || NAMETPL_DEF); saveState(); }
  let dateVal = today();
  const hasField = (id) => state.fields.some((f) => f.id === id);
  function fieldVal(id) {
    if (!hasField(id)) return '';
    if (id === 'session') return String(state.pt == null ? '' : state.pt).trim();
    if (id === 'date') return String(dateVal || '').trim() || today();
    return String((state.fields.find((f) => f.id === id) || {}).v || '').trim();
  }
  const dateStr = () => fieldVal('date');
  function renderName(base) {
    const els = state.nameEls.some((e) => e.t === 'name') ? state.nameEls : [{ t: 'name' }, ...state.nameEls];
    let out = '', pend = '';
    for (const e of els) {
      if (e.t === 'text') { pend += e.v; continue; }
      const v = e.t === 'name' ? String(base).trim() : fieldVal(e.id);
      if (!v) { pend = ''; continue; }
      out += pend + v; pend = '';
    }
    return (out + pend).trim();
  }
  // 商品名稱裡自己寫了 {PT} / {DATE}（放在中間）的，照原樣替換，不再另外加；其他的按「名稱格式」加
  function applyTpl(tpl) {
    const pt = ptLabel(), date = dateStr();
    const base = baseName(tpl);
    if (/\{(PT|DATE)\}/.test(base)) return base.replace(/\{PT\}/g, pt).replace(/\{DATE\}/g, date).trim();
    return renderName(base);
  }

  /* ================= 直播檢測：得標 + 客人回覆 ================= */
  const LIVE_KEY = 'ttfill_live_v1';
  function loadLive() {
    try { const v = JSON.parse(localStorage.getItem(LIVE_KEY)); if (v && Array.isArray(v.orders)) return v; } catch (e) { /* 空 */ }
    return { orders: [], on: false, mins: 3 };
  }
  const live = loadLive();
  for (const o of live.orders) { // 修正舊版記錄裡的「Bids: $2.00 名字」
    const pm = String(o.winner || '').match(/^(.*?)\s*:\s*\$\s*[\d.,]+\s*$/); // 舊版：「名字 : $9.00」（其實是出價領先者）
    if (pm) { o.winner = pm[1].trim(); delete o.src; }
    if (/bids?\s*:/i.test(o.winner)) o.winner = String(o.winner).replace(/^[\s\S]*bids?\s*:\s*[$\s\u00a0]*[\d.,]+/i, '').replace(/\s+/g, ' ').trim();
  }
  const saveLive = () => { try { localStorage.setItem(LIVE_KEY, JSON.stringify(live)); } catch (e) { LOG('live save fail', e); } };
  const xp = (expr, ctx) => { const r = document.evaluate(expr, ctx || document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null); const a = []; for (let i = 0; i < r.snapshotLength; i++) a.push(r.snapshotItem(i)); return a; };
  const inPanel = (e) => !!(e && e.closest && e.closest('#ttfill-panel'));
  const cleanName = (t) => String(t || '').replace(/\s+/g, ' ').trim();
  // 去掉卡片上混進名字的「Bids: $2.00」「1 bid」「won!」
  const winnerOnly = (t) => cleanName(String(t || '')
    .replace(/^[\s\S]*bids?\s*:\s*[$\s\u00a0]*[\d.,]+/i, '')
    .replace(/^\s*\d+\s+bids?\b/i, '')
    .replace(/\s*(won!|is winning!)\s*$/i, ''));
  // 比對名字時去掉裝飾：表情、旗幟、✨♥💜、「No. 1 customer」這類標籤
  const nameKey = (t) => norm(String(t || '')
    .replace(/No\.\s*\d+\s*customer/gi, ' ').replace(/\b(top fan|moderator|host)\b/gi, ' ')
    .replace(/(\.\.\.|…)\s*$/, '')
    .replace(/[\p{Extended_Pictographic}\p{Regional_Indicator}‍️⃣]/gu, ' ')
    .replace(/[^\p{L}\p{N}_.\-' ]/gu, ' '));
  // 嚴格比對：連表情符號一起比（只去掉「No. 1 customer」這類標籤和多餘空白）
  const strictKey = (t) => String(t || '').replace(/No\.\s*\d+\s*customer/gi, ' ').replace(/\b(top fan|moderator|host)\b/gi, ' ')
    .replace(/[^\p{L}\p{N}\p{M}\p{Extended_Pictographic}\p{Regional_Indicator}\u200d_.\-' ]/gu, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  const sameName = (a, b) => {
    const x = nameKey(a), y = nameKey(b);
    if (!x || !y) return false;
    return x === y || x.startsWith(y + ' ') || y.startsWith(x + ' ') ||
      (/(\.\.\.|…)\s*$/.test(a) && y.startsWith(x)) || (/(\.\.\.|…)\s*$/.test(b) && x.startsWith(y));
  };
  // listing 名稱可能被截斷：用今天上架清單 / 左邊 listing 卡片補全
  function fullListing(name) {
    const n = String(name || '').trim();
    if (!/(\.\.\.|…)$/.test(n)) return n;
    const head = norm(n.replace(/(\.\.\.|…)$/, ''));
    const pool = [...state.rows.map((r) => r.name), ...xp("//*[starts-with(normalize-space(text()),'#')]").filter((e) => !inPanel(e)).map((e) => (e.textContent || '').replace(/^#\d+\s*/, '').trim())];
    const hit = pool.find((p) => norm(p).startsWith(head) && !/(\.\.\.|…)$/.test(p));
    return hit || n;
  }

  // 1) 畫面下方的拍賣卡片：「#49 (Shoes) item … / Bids: $19.00 / Brittany Lynne won!」
  function readWonCard() {
    const wons = xp("//*[contains(normalize-space(text()),'won!')]").filter((e) => !inPanel(e) && visible(e));
    for (const w of wons) {
      let card = w;
      for (let i = 0; i < 8 && card; i++) {
        card = card.parentElement;
        const t = card && card.innerText || '';
        if (/#\d+/.test(t) && /bids?:/i.test(t)) break;
      }
      if (!card) continue;
      const t = card.innerText || '';
      const m = t.match(/#(\d+)\s+([^\n]+)/);
      if (!m) continue;
      const line = t.split('\n').map((x) => x.trim()).find((x) => /won!\s*$/i.test(x)) || '';
      let winner = winnerOnly(line);
      if (!winner) { // 名字和 won! 分在不同元素
        const p = w.parentElement; winner = winnerOnly(p ? p.innerText : '');
      }
      const price = (t.match(/bids?:\s*\$?\s*([\d.,]+)/i) || [])[1] || '';
      if (!winner || /no bids|is winning/i.test(winner)) continue;
      return { no: m[1], listing: fullListing(m[2].trim()), winner: cleanName(winner), price };
    }
    return null;
  }

  // 2) 聊天區
  // 聊天區有兩種版面：
  //  舊版：上面系統訊息（won auction item）、「All comments」下面是留言
  //  Quick LIVE：中間「Chat」（All / Product related / All viewers）是留言，右邊「Activity」是訂單動態
  const scrollBoxes = (root) => [...root.querySelectorAll('*')].filter((e) => {
    if (!visible(e) || inPanel(e)) return false;
    if (/\barco-list\b|\bcore-list\b|virtual-list/.test(e.className || '')) return true;
    const s = getComputedStyle(e); return /(auto|scroll)/.test(s.overflowY) && e.clientHeight > 40;
  });
  const outerOnly = (arr) => arr.filter((e) => !arr.some((o) => o !== e && o.contains(e)));
  const biggest = (arr) => arr.sort((x, y) => y.getBoundingClientRect().height - x.getBoundingClientRect().height)[0] || null;
  const leafText = (root, re) => xp('.//*[normalize-space(text())]', root).filter((e) => !inPanel(e) && visible(e) && re.test((e.textContent || '').trim()));
  // 找聊天區要掃整頁，很花力氣：結果留 3 秒重用（元素還在頁面上才用）
  let clCache = null, clAt = 0;
  function chatLists() {
    const ok = (e) => !e || e.isConnected;
    if (clCache && Date.now() - clAt < 3000 && ok(clCache.comments) && ok(clCache.system)) return clCache;
    clCache = chatLists0() || {}; clAt = Date.now();
    return clCache;
  }
  function chatLists0() {
    const input = [...document.querySelectorAll('input, textarea')].find((i) => /type something/i.test(i.placeholder || '') && !inPanel(i));
    if (!input) return {};
    const ir = input.getBoundingClientRect();
    // 只看和輸入框同一欄的東西（不然會抓到左邊的 listing 清單）
    const sameCol = (e) => { const r = e.getBoundingClientRect(); return r.left < ir.right - 20 && r.right > ir.left + 20; };
    const quickTab = leafText(document.body, /^activity$/i).find((e) => { let b = e; for (let i = 0; i < 6 && b; i++) { b = b.parentElement; if (b && /top customers/i.test(b.innerText || '')) return true; } return false; });
    const filt0 = quickTab ? null : xp("//*[normalize-space(text())='All comments']").find((e) => !inPanel(e) && visible(e) && sameCol(e) && e.getBoundingClientRect().bottom <= ir.top);
    let panel = null;
    if (filt0) { panel = input; for (let i = 0; i < 12 && panel && !panel.contains(filt0); i++) panel = panel.parentElement; }
    if (panel) { // 舊版
      const filt = filt0;
      const fr = filt ? filt.getBoundingClientRect() : null;
      const scrolls = scrollBoxes(panel).filter(sameCol);
      const comments = outerOnly(scrolls.filter((e) => { const r = e.getBoundingClientRect(); return r.bottom <= ir.top + 8 && (!fr || r.top >= fr.bottom - 8); }))[0];
      const system = fr ? outerOnly(scrolls.filter((e) => e.getBoundingClientRect().bottom <= fr.top + 8))[0] : null;
      return { comments, system, mode: 'classic' };
    }
    // Quick LIVE
    panel = input;
    for (let i = 0; i < 12 && panel; i++) {
      panel = panel.parentElement;
      const t = panel && panel.innerText || '';
      if (panel && /\bchat\b/i.test(t) && /all viewers|product related|viewer comments/i.test(t)) break;
    }
    let comments = null;
    if (panel) {
      const tops = leafText(panel, /^(all viewers|product related|all|chat)$/i).filter(sameCol).map((e) => e.getBoundingClientRect().bottom).filter((y) => y < ir.top);
      const fb = tops.length ? Math.max(...tops) : -1e9;
      comments = biggest(outerOnly(scrollBoxes(panel).filter((e) => { const r = e.getBoundingClientRect(); return sameCol(e) && r.bottom <= ir.top + 8 && r.top >= fb - 8 && !e.contains(input); })));
    }
    let system = null;
    const tab = leafText(document.body, /^activity$/i)[0];
    if (tab) {
      let box = tab;
      for (let i = 0; i < 10 && box; i++) { box = box.parentElement; if (box && /top customers/i.test(box.innerText || '') && box.getBoundingClientRect().height > 200) break; }
      if (box) {
        const tb = tab.getBoundingClientRect().bottom;
        const drag = leafText(box, /^(drag to resize|ask to show)$/i).map((e) => e.getBoundingClientRect().top).filter((y) => y > tb);
        const lim = drag.length ? Math.min(...drag) : 1e9;
        system = biggest(outerOnly(scrollBoxes(box).filter((e) => { const r = e.getBoundingClientRect(); return r.top >= tb - 8 && r.bottom <= lim + 8 && (!comments || !comments.contains(e)) && !e.contains(input); })));
      }
    }
    if (!system) system = biggest(outerOnly(scrollBoxes(document.body).filter((e) => /won auction item/i.test(e.innerText || '') && (!comments || (!comments.contains(e) && !e.contains(comments))))));
    return { comments, system, mode: 'quick' };
  }
  // 系統行：「X won auction item 47 (Shoes)… $13.00」
  const SYS_RE = /^(.*?)\s+won auction item\s+(\d+)\s+(.*?)(?:\s+\$\s*([\d.,]+))?\s*$/i;
  const sysMatch = (t) => String(t || '').replace(/\n/g, ' ').replace(/\s*\|\s*/g, ' ').trim().match(SYS_RE);
  // 左邊 listing 卡片上的「#3 winner 名字」（Quick LIVE 版面沒有下方 won! 卡片時用）
  function cardWinners() {
    const out = [];
    for (const e of xp("//*[starts-with(normalize-space(text()),'#') and contains(normalize-space(.),'winner')]")) {
      if (inPanel(e) || !visible(e)) continue;
      let row = e; for (let i = 0; i < 3 && row && !/#\d+\s+winner\s+\S/i.test((row.innerText || '').replace(/\n/g, ' ')); i++) row = row.parentElement;
      const m = (row && row.innerText || '').replace(/\n/g, ' ').match(/#(\d+)\s+winner\s+(.+?)(?:\s+items sold.*)?$/i);
      if (!m || /^[-–—\s]*$/.test(m[2])) continue;
      let card = row; let title = '';
      for (let i = 0; i < 8 && card; i++) { card = card.parentElement; const tt = (card && card.innerText || '').split('\n').map((x) => x.trim()).find((x) => /^#\d+\s+/.test(x) && !/winner/i.test(x)); if (tt) { title = tt.replace(/^#\d+\s+/, ''); break; } }
      const pm = m[2].match(/^(.*?)\s*:\s*\$\s*([\d.,]+)\s*$/); // 「名字 : $12.00」
      const who = winnerOnly(pm ? pm[1] : m[2]).replace(/\s*:\s*$/, '');
      if (title && who) out.push({ no: m[1], winner: who, price: pm ? pm[2] : '', listing: fullListing(title) });
    }
    return out;
  }
  // 把一個清單拆成一條條訊息（往下找到真正有多個子元素的那層）
  function listItems(box, byAvatar) {
    if (!box) return [];
    let el = box;
    // 只穿過「清單外殼」那幾層（list / content / wrapper…），到訊息那一層就停，清單只有一條訊息時也不會拆錯
    const isShell = (c) => /list|content|wrapper|virtual|scroll|holder|inner|body/i.test(c.className || '') || c.children.length >= 3 || c.getBoundingClientRect().height > 150;
    for (let i = 0; i < 6 && el && el.children.length === 1 && isShell(el.children[0]); i++) el = el.children[0];
    const base = [...(el ? el.children : [])].filter((c) => visible(c) && (c.innerText || '').trim());
    // 用頭像切開每一條留言：不論 TikTok 把幾條留言包在同一層，每個頭像 = 一條
    const avs = byAvatar ? avatarsIn(box) : [];
    if (!avs.length) return base;
    const rows = avs.map((a) => { let r = a; while (r.parentElement && r.parentElement !== box && avatarsIn(r.parentElement).length === 1) r = r.parentElement; return r; })
      .filter((r, i, arr) => arr.indexOf(r) === i && visible(r) && (r.innerText || '').trim());
    const extra = base.filter((b) => !avatarsIn(b).length && !rows.some((r) => r.contains(b) || b.contains(r)));
    return [...rows, ...extra].sort((x, y) => (x.compareDocumentPosition(y) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  }
  function avatarsIn(root) {
    if (!root || !root.querySelectorAll) return [];
    let av = [...root.querySelectorAll('[class*="avatar"]')];
    if (!av.length) { // 沒有 avatar class：用左邊對齊、方形的小圖
      const imgs = [...root.querySelectorAll('img')].filter((i) => { const r = i.getBoundingClientRect(); return r.width >= 16 && r.width <= 64 && Math.abs(r.width - r.height) < 6; });
      const minL = Math.min(...imgs.map((i) => i.getBoundingClientRect().left));
      av = imgs.filter((i) => i.getBoundingClientRect().left - minL < 30);
    }
    return av.filter((a) => !av.some((o) => o !== a && o.contains(a)));
  }
  const seen = new WeakMap();
  let primedEls = new WeakSet(); // 按「開始」時畫面上已有的元素：永遠不算新訊息
  function primeList(box) { if (box) for (const e of box.querySelectorAll('*')) primedEls.add(e); }
  function newItems(box, byAvatar) {
    const out = [];
    for (const it of listItems(box, byAvatar)) {
      if (primedEls.has(it)) continue;
      const t = (it.innerText || '').trim();
      if (seen.get(it) === t) continue;
      seen.set(it, t);
      out.push({ el: it, text: t });
    }
    return out;
  }
  // 一條留言：第一行是「頭像 + 名字 + 徽章（No. 3 customer、等級數字）」，下面才是留言
  // 像 innerText，但把表情圖片（<img alt="🐼">）換回文字；TikTok 的單獨表情是圖片
  function richText(el) {
    let out = '';
    const walk = (n) => {
      if (n.nodeType === 3) { out += n.nodeValue.replace(/\s+/g, ' '); return; }
      if (n.nodeType !== 1) return;
      const tag = n.tagName;
      if (tag === 'IMG') {
        const alt = n.getAttribute('alt') || '', r = n.getBoundingClientRect();
        // 只要表情的 alt；徽章圖示的 alt（例如 "icon"）不算進名字或留言
        if (alt && r.width <= 36 && !n.closest('[class*="avatar"]') && /^[\p{Extended_Pictographic}\p{Regional_Indicator}\u200d\ufe0f\u20e3\s\p{Emoji_Component}]+$/u.test(alt)) out += alt;
        return;
      }
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'svg' || tag === 'SVG') return;
      const cs = getComputedStyle(n);
      if (cs.display === 'none' || cs.visibility === 'hidden') return;
      const block = /^(block|flex|grid|list-item|table)/.test(cs.display);
      if (block) out += '\n';
      if (tag === 'BR') out += '\n';
      for (const c of n.childNodes) walk(c);
      if (block) out += '\n';
    };
    walk(el);
    return out.split('\n').map((x) => x.trim()).filter(Boolean).join('\n');
  }
  function parseComment(t, el) {
    if (el) t = richText(el) || t;
    if (el) {
      const header = [...el.children].find((c) => c.querySelector && (c.querySelector('[class*="avatar"], img'))) || el.firstElementChild;
      if (header) {
        const rest = [...el.children].filter((c) => c !== header && !c.contains(header));
        let msg = rest.map((c) => richText(c)).filter(Boolean).join(' ');
        // 名字 = 標題列裡第一段文字（徽章在後面）
        const name = (richText(header).split('\n')[0]) || '';
        if (!msg) { // 留言也在同一層：去掉標題列的文字
          const full = t, head = richText(header);
          if (full.startsWith(head)) msg = full.slice(head.length).trim();
        }
        if (name && msg) return { name: cleanName(name), msg: msg.replace(/\s*\n\s*/g, ' ') };
      }
    }
    const BADGE = /^(\d{1,3}|no\.?\s*\d+\s*customer|top\s*\d+|host|moderator|mod|creator|new|lv\.?\s*\d+|fan club.*)$/i;
    const lines = t.split('\n').map((x) => x.trim()).filter(Boolean);
    if (lines.length < 2) return null;
    const msg = lines.slice(1).filter((x) => !BADGE.test(x)).join(' ');
    return msg ? { name: cleanName(lines[0]), msg } : null;
  }

  let liveTimer = null, liveObs = null, primed = false, wonSeen = null;
  // 每個 listing 開始檢測時已經到第幾號；聊天區比這更早的編號都是舊單，不補成新單
  // listing 比對用完整名稱（被截斷的用「開頭相同」比對），不同場次的同類 listing 不會混在一起
  const listingKey = (t) => norm(String(t || '').replace(/(\.\.\.|…)\s*$/, ''));
  function baseFor(listing) {
    const k = listingKey(listing); let b = -1;
    for (const [kk, n] of Object.entries(live.base || {})) if (kk && k && (kk.startsWith(k) || k.startsWith(kk))) b = Math.max(b, n);
    return b;
  }
  function scanBase(system, comments) {
    const base = { ...(live.base || {}) };
    const put = (listing, n) => { const k = listingKey(listing); if (k && n >= 0) base[k] = Math.max(base[k] ?? -1, n); };
    // 左邊 listing 卡片「#147 (Shoes) …」= 下一輪的編號
    for (const e of xp("//*[starts-with(normalize-space(text()),'#')]")) {
      if (inPanel(e)) continue;
      const m = (e.textContent || '').trim().match(/^#(\d+)\s+(.+)/);
      if (m && !/winner/i.test(m[2])) put(m[2], +m[1] - 1);
    }
    for (const it of [...listItems(system), ...listItems(comments, true)]) {
      const m = sysMatch(it.innerText);
      if (m) put(m[3], +m[2]);
    }
    live.base = base;
  }
  const domRecent = [];
  function liveTick() { return timed('live', liveTick0); }
  function liveTick0() {
    if (!live.on) return;
    const now = Date.now();
    let changed = false;
    const backfill = []; // 這一輪才補記、但得標時間較早的單：把之後已經收到的留言補進去
    // 得標：同一個結果要隔 1.2 秒以上連續讀到兩次才算（避開換場時一閃而過的畫面）
    // 直接讀取正常時，看畫面只是後備：每 4 秒才掃一次畫面，省電腦資源
    const domDue = !primed || !wireAlive() || now - (live.domAt || 0) >= 4000;
    if (domDue) {
      live.domAt = now;
      const w = readWonCard();
      const sig = w ? [w.no, w.winner, w.price, listingKey(w.listing)].join('|') : '';
      if (!w) wonSeen = null;
      else if (!wonSeen || wonSeen.sig !== sig) wonSeen = { sig, t: now };
      else if (now - wonSeen.t >= 1200) applyWin(w, wonSeen.t, 'card');
    }
    function applyWin(w, at, src) {
      // 同一個 listing 的同一個編號只能有一個得標者
      const dup = live.orders.find((o) => o.no === w.no && listingKey(o.listing) && (listingKey(o.listing).startsWith(listingKey(w.listing)) || listingKey(w.listing).startsWith(listingKey(o.listing))));
      if (!dup) {
        const o = { no: w.no, listing: w.listing, winner: w.winner, price: w.price, at, paid: false, replies: [], src };
        live.orders.push(o); backfill.push(o);
        changed = true;
        LOG('得標', src, w);
      } else if (!sameName(dup.winner, w.winner)) {
        if (!dup.src && !dup.paid) { // 舊版從 listing 卡片讀到的是「出價領先」不是得標：改正
          LOG('改正得標者', dup.winner, '→', w.winner);
          Object.assign(dup, { winner: w.winner, price: w.price || dup.price, at, replies: [], src }); changed = true;
        } else LOG('忽略：同一編號已有得標者', w, dup.winner);
      } else {
        if (!dup.src) dup.src = src;
        if (src === 'wire' && dup.winner !== w.winner && strictKey(dup.winner) !== strictKey(w.winner)) { dup.winner = w.winner; changed = true; } // 網路資料的名字是完整的
      }
    }
    // 得標直接從網路資料來（拍賣一結束就有，不用等畫面）；對不上編號的留給畫面上的 won! 卡片
    if (live.endSeq == null) live.endSeq = wire.endSeq;
    for (const e of wire.ends) {
      if (e.seq <= live.endSeq || e.liveDone) continue; // endSeq = 開始檢測時已經有的不算
      if (!wireResolveEnd(e)) { if (now - e.t > 10 * 60000) e.liveDone = true; continue; } // 對不上編號：等出價 / 付款資料，或由畫面補
      e.liveDone = true;
      applyWin({ no: e.no, listing: e.listing, winner: cleanName(e.winner), price: e.price }, e.t, 'wire');
    }
    const { comments, system } = domDue ? chatLists() : {};
    if (!primed) { primedEls = new WeakSet(); primeList(comments); primeList(system); scanBase(system, comments); saveLive(); }
    const cNew = domDue ? newItems(comments, true) : [];
    // 付款確認：「X won auction item 47 (Shoes)… $13.00」（Quick LIVE 可能混在留言裡）
    // 付款也直接從網路資料來（ManagerMessage type 7）；畫面上的 Activity 作後備，兩邊重複不會記兩次
    if (live.paidSeq == null) live.paidSeq = wire.paidSeq;
    const wirePaid = [];
    for (const pd of wire.paids) { if (pd.seq <= live.paidSeq) continue; live.paidSeq = pd.seq; wirePaid.push({ wire: true, m: [null, pd.name, pd.no, pd.title, pd.price.replace(/^\$\s*/, '')] }); }
    for (const s of [...wirePaid, ...(domDue ? newItems(system) : []), ...cNew.filter((c) => sysMatch(c.text))]) {
      const m = s.wire ? s.m : sysMatch(s.text);
      if (!m || !primed) continue;
      const name = cleanName(m[1]), no = m[2];
      let o = live.orders.find((x) => x.no === no && sameName(x.winner, name));
      if (!o && live.orders.some((x) => x.no === no && (listingKey(x.listing).startsWith(listingKey(m[3])) || listingKey(m[3]).startsWith(listingKey(x.listing))))) {
        // 付款訊息的得標者和記錄不同：以付款訊息為準，修正那一單
        const wrong = live.orders.find((x) => x.no === no && !x.paid && (listingKey(x.listing).startsWith(listingKey(m[3])) || listingKey(m[3]).startsWith(listingKey(x.listing))));
        if (wrong) { LOG('以付款訊息修正得標者', wrong.winner, '→', name); wrong.winner = name; wrong.replies = []; if (m[4]) wrong.price = m[4]; wrong.src = 'card'; o = wrong; }
      }
      if (!o && !s.wire && +no <= baseFor(m[3])) continue; // 開始檢測之前的舊單（聊天清單重新顯示舊訊息時會出現）
      if (!o) { // 開始檢測前沒看到 won! 卡片：用聊天記錄補上
        // 得標時間：有對應的拍賣結束資料就用它的時間
        const money = (x) => String(x || '').replace(/[^\d.]/g, '');
        const end = wire.ends.slice().reverse().find((e) => strictKey(cleanName(e.winner)) === strictKey(name) && (!m[4] || money(e.price) === money(m[4])) && now - e.t < 10 * 60000 && e.seq > (live.endSeq || 0) && !e.liveDone);
        if (end) end.liveDone = true;
        o = { no, listing: fullListing(m[3]), winner: name, price: m[4] || '', at: end ? end.t : now, paid: false, replies: [], fromChat: true, src: s.wire ? 'wire' : undefined };
        live.orders.push(o); if (end) backfill.push(o);
      }
      if (!o.price && m[4]) o.price = m[4];
      if (!o.paid) { o.paid = true; o.paidAt = now; changed = true; }
      if (o.payFail) { o.payFailBefore = o.payFail; delete o.payFail; changed = true; } // 失敗後又付成功
    }
    // 付款失敗：標在那一單上（之後付款成功的話，「已付款」會蓋過它）
    if (live.failSeq == null) live.failSeq = wire.failSeq;
    for (const f of wire.fails) {
      if (f.seq <= live.failSeq) continue; live.failSeq = f.seq;
      if (!primed) continue;
      const nm = cleanName(f.name), fl = fullListing(f.title);
      let o = live.orders.find((x) => x.no === f.no && sameName(x.winner, nm) && (listingKey(x.listing).startsWith(listingKey(fl)) || listingKey(fl).startsWith(listingKey(x.listing))));
      if (!o) { o = { no: f.no, listing: fl, winner: nm, price: f.price.replace(/^\$\s*/, ''), at: f.t, paid: false, replies: [], src: 'wire' }; live.orders.push(o); }
      if (!o.paid) { o.payFail = (o.payFail || 0) + 1; o.payFailAt = f.t; changed = true; }
    }
    // 留言 → 放進該客人得標後 N 分鐘內的每一單
    const win = Math.max(0.5, +live.mins || 3) * 60000;
    const addReply = (pc, at, viaWire) => {
      if (!pc || isMuted(pc.msg)) return; // 過濾掉的留言（例如 giveaway 指定句）不記
      // 先找名字完全一樣（含表情）的單；沒有才用「忽略表情」的近似比對，並標 ≈ 提醒核對
      const open = live.orders.filter((o) => at >= o.at && at - o.at <= win);
      const exact = open.filter((o) => strictKey(o.winner) === strictKey(pc.name));
      const hits = exact.length ? exact : open.filter((o) => sameName(o.winner, pc.name));
      for (const o of hits) {
        // 看畫面時同一句不重複記（畫面會重畫）；網路資料每條有編號，客人真的重複發就照記
        if (o.replies.some((r) => r.msg === pc.msg && strictKey(r.from || o.winner) === strictKey(pc.name) && !viaWire)) continue;
        o.replies.push({ t: at, msg: pc.msg, loose: !exact.length, from: pc.name }); changed = true;
      }
    };
    for (const o of backfill) for (const c of wire.all) { if (c.seq > (live.wireSeq || 0) || c.old || c.t < o.at || c.t - o.at > win) continue; const nm = cleanName(c.name); if ((strictKey(nm) === strictKey(o.winner) || sameName(nm, o.winner)) && !isMuted(c.msg) && !o.replies.some((r) => r.t === c.t && r.msg === c.msg)) { o.replies.push({ t: c.t, msg: c.msg, loose: strictKey(nm) !== strictKey(o.winner), from: nm }); changed = true; } }
    // 看畫面時：得標要等 1.2 秒確認，這段時間裡客人已經發的留言補回去
    for (const o of backfill) for (const c of domRecent) { if (c.t < o.at || c.t - o.at > win || isMuted(c.msg)) continue; if ((strictKey(c.name) === strictKey(o.winner) || sameName(c.name, o.winner)) && !o.replies.some((r) => r.msg === c.msg)) { o.replies.push({ t: c.t, msg: c.msg, loose: strictKey(c.name) !== strictKey(o.winner), from: c.name }); changed = true; } }
    const useWire = wireAlive();
    if (live.wireSeq == null) live.wireSeq = wire.seq;
    if (useWire) { // 留言直接從網路資料來：不受畫面有沒有畫出來影響
      for (const c of wire.all) { if (c.seq <= live.wireSeq) continue; live.wireSeq = c.seq; if (primed && !c.old) addReply({ name: cleanName(c.name), msg: c.msg }, c.t, true); }
    } else live.wireSeq = wire.seq;
    for (const c of cNew) {
      if (!primed || useWire || sysMatch(c.text)) continue; // 開始之前的舊留言不算
      const pc = parseComment(c.text, c.el);
      if (pc) { domRecent.push({ name: pc.name, msg: pc.msg, t: now }); while (domRecent.length && now - domRecent[0].t > 20000) domRecent.shift(); }
      addReply(pc, now, false);
    }
    if (!primed) { primed = true; } // 第一次只把畫面上已有的訊息標記為「看過」
    if (changed) { saveLive(); renderLive(); } else updLiveTimers();
  }
  function startLive(fresh) {
    if (fresh) live.base = {};
    live.on = true; primed = false; saveLive();
    liveTick();
    liveObs = new MutationObserver(() => { if (wireAlive()) return; if (!liveTimer) liveTimer = setTimeout(() => { liveTimer = null; liveTick(); }, 400 * slowBy()); });
    liveObs.observe(document.body, { childList: true, subtree: true, characterData: true });
    live.wireSeq = wire.seq; live.endSeq = wire.endSeq; live.paidSeq = wire.paidSeq; live.failSeq = wire.failSeq;
    if (live._stop) live._stop();
    live._stop = bgInterval(liveTick, 1000, 'live');
    renderLive();
  }
  function stopLive() {
    live.on = false; saveLive();
    if (liveObs) liveObs.disconnect(); liveObs = null;
    if (live._stop) live._stop(); live._stop = null;
    renderLive();
  }
  const hhmmss = (t) => new Date(t).toLocaleTimeString([], { hour12: false });
  function liveCSV() {
    const esc = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const head = ['No', 'Listing', 'Customer', 'Price', 'Won time', 'Paid', 'Replies'];
    const rows = live.orders.map((o) => [o.no, o.listing, o.winner, o.price, new Date(o.at).toLocaleString(), o.paid ? 'Y' : o.payFail ? 'PAYMENT FAILED' + (o.payFail > 1 ? ' x' + o.payFail : '') : '', o.replies.map((r) => `[${hhmmss(r.t)}]${r.loose ? ' (≈' + (r.from || '') + ')' : ''} ${r.msg}`).join(' | ')]);
    return '﻿' + [head, ...rows].map((r) => r.map(esc).join(',')).join('\n');
  }
  function liveDiagnose() {
    const out = [];
    const wons = xp("//*[contains(normalize-space(text()),'won!')]").filter((e) => !inPanel(e));
    out.push('version: ' + VER);
    out.push('hidden: ' + document.hidden + ' · tick errors: ' + JSON.stringify(tickErr));
    out.push('tabs: ' + tabsN() + ' (slowBy ' + slowBy() + ')');
    out.push('script cpu: ' + perfNow().toFixed(1) + '% of one core · last minute: ' + JSON.stringify(perf.last) + ' · now(ms): ' + JSON.stringify(Object.fromEntries(Object.entries(perf.by).map(([k, v]) => [k, Math.round(v)]))) + ' over ' + Math.round((Date.now() - perf.t0) / 1000) + 's');
    out.push('won! nodes: ' + wons.length);
    wons.slice(0, 2).forEach((w) => { let c = w; for (let i = 0; i < 5 && c.parentElement; i++) c = c.parentElement; out.push('  card: ' + c.tagName + '.' + String(c.className).slice(0, 60) + ' text=' + JSON.stringify((c.innerText || '').slice(0, 200))); });
    out.push('parsed card: ' + JSON.stringify(readWonCard()));
    const cl = chatLists(); const { comments, system } = cl;
    out.push('layout: ' + (cl.mode || 'no chat input') + ' · Quick LIVE text: ' + /quick live/i.test(document.body.innerText || ''));
    out.push('card winners: ' + JSON.stringify(cardWinners().slice(0, 4)));
    xp("//*[starts-with(normalize-space(text()),'#') and contains(normalize-space(.),'winner')]").filter((e) => !inPanel(e)).slice(0, 3).forEach((e) => { let c = e; const ch = []; for (let i = 0; i < 4 && c; i++, c = c.parentElement) ch.push(c.tagName + '.' + String(c.className).slice(0, 30)); out.push('  winner node: ' + JSON.stringify((e.parentElement && e.parentElement.innerText || '').slice(0, 80)) + ' chain: ' + ch.join(' < ')); });
    const act = leafText(document.body, /^activity$/i)[0];
    if (act) { let c = act; for (let i = 0; i < 6 && c.parentElement; i++) c = c.parentElement; out.push('activity box text: ' + JSON.stringify((c.innerText || '').slice(0, 400))); }
    const d = (n, b) => { out.push(n + ': ' + (b ? b.tagName + '.' + String(b.className).slice(0, 60) : 'null')); listItems(b).slice(-3).forEach((it) => out.push('    item <' + it.tagName + '.' + String(it.className).slice(0, 40) + '> ' + JSON.stringify((it.innerText || '').slice(0, 120)) + ' html=' + it.innerHTML.replace(/\s+/g, ' ').slice(0, 200))); };
    d('comments list', comments); d('system list', system);
    listItems(comments, true).slice(-3).forEach((it) => out.push('  parsed: ' + JSON.stringify(parseComment((it.innerText || '').trim(), it))));
    const sysTxt = xp("//*[contains(normalize-space(.),'won auction item') and not(.//*[contains(normalize-space(.),'won auction item')])]").filter((e) => !inPanel(e) && e.tagName !== 'SCRIPT').slice(-2);
    sysTxt.forEach((e) => { let c = e; const chain = []; for (let i = 0; i < 7 && c; i++, c = c.parentElement) chain.push(c.tagName + '.' + String(c.className).slice(0, 40)); out.push('  sys line: ' + JSON.stringify((e.innerText || '').slice(0, 100)) + ' chain: ' + chain.join(' < ')); });
    return out.join('\n');
  }
  let renderLive = () => {}; let updLiveTimers = () => {};

  /* ================= 自動公告：定時在聊天區發送 ================= */
  state.ann = state.ann || { items: [], mins: 5, jitter: true, on: false, vary: true, hist: [], order: [], lastId: '' };
  const ann = state.ann;
  const chatInput = () => [...document.querySelectorAll('input, textarea')].find((i) => /type something/i.test(i.placeholder || '') && !inPanel(i) && visible(i));
  // 變體：句尾加 . / .. / ...、改空格，用來避開「重複評論」
  function variants(t) {
    const base = t.trim();
    const end = (base.match(/[.!?。！？~]+$/) || [''])[0];
    const out = [base];
    if (end) out.push(base + end.slice(-1), base.slice(0, -end.length), base + ' .', base + end.slice(-1).repeat(2));
    else out.push(base + '.', base + '..', base + ' .', base + '...');
    const sp = base.indexOf(' ');
    if (sp > 0) out.push(base.slice(0, sp) + '  ' + base.slice(sp + 1)); // 兩個空格
    if (/\s{2,}/.test(base)) out.push(base.replace(/\s{2,}/, ' '));
    if (/[.!?。！]$/.test(base)) out.push(base.slice(0, -1));
    return [...new Set(out)].filter((x) => x.length <= 100);
  }
  // 下一條：隨機輪流，一輪內不重複，也不和上一條相同
  function pickNext(avoid) {
    let on = ann.items.filter((x) => x.on && x.text.trim());
    if (avoid && on.length > 1) on = on.filter((x) => x.id !== avoid);
    if (!on.length) return null;
    ann.order = (ann.order || []).filter((id) => on.some((x) => x.id === id));
    if (!ann.order.length) {
      const ids = on.map((x) => x.id).sort(() => Math.random() - 0.5);
      if (ids.length > 1 && ids[0] === ann.lastId) ids.push(ids.shift());
      ann.order = ids;
    }
    const id = ann.order.shift();
    return on.find((x) => x.id === id);
  }
  // 發送後 TikTok 頂部出現的錯誤提示（例如「rpc call error」）
  const SEND_ERR = /rpc call error|too frequent|too fast|try again later|failed to send|send failed|sending failed/i;
  const errToasts = () => xp("//*[not(*) and string-length(normalize-space(.))>3]").filter((e) => !inPanel(e) && visible(e) && SEND_ERR.test(e.textContent || ''));
  async function sendChat(text) {
    const before = new Set(errToasts());
    const sent = await sendChatRaw(text);
    if (!sent) return false;
    const err = await waitFor(() => errToasts().find((e) => !before.has(e)), 2500, 150);
    return err ? 'rpcerr' : true;
  }
  async function sendChatRaw(text) {
    const input = chatInput();
    if (!input) throw E('找不到聊天輸入框（Type something...）', 'Can\'t find the chat box (Type something...)');
    setVal(input, text, { blur: false });
    await sleep(250);
    if (input.value !== text) { typeVal(input, text); input.focus(); await sleep(250); }
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keypress', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
    if (await waitFor(() => !chatInput() || chatInput().value === '', 1500)) return true;
    // Enter 沒送出：點右邊的送出圖示
    let w = input; for (let i = 0; i < 4 && w; i++) { w = w.parentElement; if (w && w.querySelector('svg')) break; }
    const icons = w ? [...w.querySelectorAll('button, [role="button"], svg')].filter((e) => visible(e) && !e.contains(input)) : [];
    const btn = icons.length ? (icons[icons.length - 1].closest('button, [role="button"]') || icons[icons.length - 1]) : null;
    if (btn) { realClick(btn); if (await waitFor(() => !chatInput() || chatInput().value === '', 2000)) return true; }
    return false;
  }
  let annBusy = false;
  async function sendAnnouncement(item, manual) {
    if (!isPro()) { annLog(proLock(), 'warn'); return 'locked'; }
    if (annBusy) return false;
    const input = chatInput();
    if (input && document.activeElement === input && input.value && !manual) return 'typing'; // 你正在打字，晚點再發
    annBusy = true;
    try {
      const recent = (ann.hist || []).filter((h) => Date.now() - h.t < 30 * 60000).map((h) => h.text);
      const vs = ann.vary ? variants(item.text) : [item.text.trim()];
      const cands = vs.filter((v) => !recent.includes(v)).concat(vs.filter((v) => recent.includes(v)));
      for (const v of cands.slice(0, ann.vary ? 4 : 1)) {
        let ok = false;
        try { ok = await sendChat(v); } catch (e) { annLog(L('出錯：', 'Error: ') + e.message, 'err'); return false; }
        if (ok === 'rpcerr') { // TikTok 拒絕：記下這句（下次一定換變體），交給排程換另一條、拉長間隔
          ann.hist = [...(ann.hist || []), { t: Date.now(), text: v, id: item.id, err: 1 }].slice(-50);
          item.fail = (item.fail || 0) + 1; saveState();
          annLog(L('TikTok 顯示「rpc call error」：這次沒發出去，稍後換另一條並拉長間隔', 'TikTok showed “rpc call error”: not sent — will switch to another announcement and wait longer'), 'warn');
          return 'rpcerr';
        }
        if (ok) {
          ann.hist = [...(ann.hist || []), { t: Date.now(), text: v, id: item.id }].slice(-50);
          ann.lastId = item.id; item.sent = (item.sent || 0) + 1; item.lastAt = Date.now();
          saveState(); annLog(L('已發送：', 'Sent: ') + v, 'ok');
          return true;
        }
        const i2 = chatInput(); if (i2) setVal(i2, '', { blur: false }); // 沒被接受：清掉，換下一個變體
        await sleep(800);
      }
      annLog(L('TikTok 沒有接受這條公告（可能被判定重複或發言太頻繁）：', 'TikTok didn’t accept this announcement (duplicate or too frequent): ') + item.text, 'warn');
      return false;
    } finally { annBusy = false; }
  }
  let annNext = 0;
  const annInterval = () => Math.max(1, +ann.mins || 5) * 60000 * (ann.backoff || 1) * (ann.jitter ? 0.85 + Math.random() * 0.3 : 1);
  function annStart() { if (!isPro()) { annLog(proLock(), 'warn'); return; } ann.on = true; ann.backoff = 1; ann.okStreak = 0; annNext = Date.now() + 3000; saveState(); renderAnn(); }
  function annStop() { ann.on = false; saveState(); renderAnn(); }
  async function annTick() {
    if (ann.on && !isPro()) { annStop(); annLog(proLock(), 'warn'); return; }
    if (!ann.on || annBusy || Date.now() < annNext) return;
    const it = pickNext();
    if (!it) { annLog(L('沒有開啟的公告', 'No announcements switched on'), 'warn'); annNext = Date.now() + 30000; return; }
    const r = await sendAnnouncement(it, false);
    if (r === 'rpcerr') {
      // 被拒：間隔拉長 1.5 倍（最多 3 倍），20~40 秒後換另一條
      ann.backoff = Math.min(3, (ann.backoff || 1) * 1.5); ann.okStreak = 0;
      const nx = pickNext(it.id); if (nx) ann.order.unshift(nx.id);
      annNext = Date.now() + 20000 + Math.random() * 20000;
    } else {
      if (r === true && (ann.backoff || 1) > 1 && ++ann.okStreak >= 3) { ann.backoff = Math.max(1, ann.backoff / 1.5); ann.okStreak = 0; }
      annNext = Date.now() + (r === 'typing' ? 10000 : annInterval());
    }
    if (r === 'typing') ann.order.unshift(it.id);
    saveState(); renderAnn();
  }
  let renderAnn = () => {}, annLog = () => {}, updAnnSub = () => {}, annEditing = null;

  /* ---------------- 浮動面板（Shadow DOM，不受 TikTok 頁面樣式影響） ---------------- */
  const host = document.createElement('div');
  host.id = 'ttfill-panel';
  host.style.cssText = 'position:fixed;left:16px;bottom:16px;z-index:2147483647;';
  const root = host.attachShadow({ mode: 'open' });
  document.body.appendChild(host);
  const $ = (id) => root.getElementById(id);
  const CSS = `
    :host{all:initial}
    *{box-sizing:border-box}
    .card{--ink:#161823;--muted:#8a8b91;--line:#ececee;--soft:#f6f6f8;--accent:#fe2c55;--accent-soft:#fff0f3;
      --ok:#12a150;--ok-soft:#e9f7ef;--warn:#b26a00;--warn-soft:#fff6e5;--err:#e5322d;--err-soft:#fdeceb;--info:#3b6bdc;--info-soft:#eef3fe;
      width:372px;max-height:min(86vh,760px);display:flex;flex-direction:column;background:#fff;color:var(--ink);
      font:13px/1.45 -apple-system,BlinkMacSystemFont,"SF Pro Text","PingFang TC","Helvetica Neue",sans-serif;
      border-radius:14px;box-shadow:0 12px 40px rgba(22,24,35,.18),0 0 0 1px rgba(22,24,35,.06);overflow:hidden}
    button{font:inherit;cursor:pointer;border:0;background:none;color:inherit}
    button:disabled{opacity:.35;cursor:default}
    input,textarea{font:inherit;color:var(--ink)}

    .hd{display:flex;align-items:center;gap:10px;padding:12px 14px;background:var(--ink);color:#fff;cursor:grab;user-select:none;flex:none}
    .hd:active{cursor:grabbing}
    .logo{width:22px;height:22px;border-radius:6px;background:linear-gradient(135deg,#25f4ee 0 45%,#fe2c55 55%);flex:none}
    .ttl{font-weight:650;font-size:14px;letter-spacing:.2px}
    .sub{font-size:11px;color:#a9aab0}
    .lic{flex:none;border-top:1px solid var(--line,#e8e8ec);padding:7px 14px;font-size:12px;display:none;gap:6px;flex-wrap:wrap;align-items:center}
    .lic.on{display:flex}.lic .st{font-weight:700;flex:1 1 100%}.lic .st.pro{color:#1a9d4a}.lic input{flex:1 1 120px;min-width:0;border:1px solid var(--line,#d6d8de);border-radius:8px;padding:5px 8px;font:12px ui-monospace,monospace;text-transform:uppercase}
    .lic .btn{padding:5px 10px;font-size:12px}.lic .lm{flex:1 1 100%;color:#8a8d96;font-size:11px}
    .ft{flex:none;border-top:1px solid var(--line,#e8e8ec);padding:6px 14px 8px;font-size:11px;color:#8a8d96;line-height:1.5}
    .ft1{display:flex;justify-content:space-between;align-items:center;font-weight:700}
    .ft1 i{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:5px;vertical-align:-1px}
    .grow{flex:1;min-width:0}
    .pill{font-size:11px;font-weight:600;padding:2px 8px;border-radius:99px;background:rgba(255,255,255,.14)}
    .pill:empty{display:none}
    .iconbtn{width:26px;height:26px;border-radius:7px;color:#fff;display:grid;place-items:center;font-size:14px}
    .iconbtn:hover{background:rgba(255,255,255,.12)}
    .bar{height:3px;background:#2a2c38;flex:none}
    .bar i{display:block;height:100%;width:0;background:var(--accent);transition:width .3s}

    .tabs{display:flex;gap:4px;margin:10px 14px 0;padding:3px;background:var(--soft);border-radius:9px;flex:none}
    .tabs button{flex:1;padding:6px 0;border-radius:7px;color:var(--muted);font-weight:600;font-size:12.5px}
    .tabs button.on{background:#fff;color:var(--ink);box-shadow:0 1px 3px rgba(0,0,0,.08)}

    .bd{padding:10px 14px 14px;overflow:auto;flex:1}
    .hide{display:none!important}

    .sec{display:flex;align-items:center;gap:8px;margin:14px 0 6px;font-size:11.5px;font-weight:650;color:var(--muted);text-transform:uppercase;letter-spacing:.4px}
    .sec:first-child{margin-top:4px}
    .sec .grow{font-weight:500;text-transform:none;letter-spacing:0}
    .link{color:var(--info);font-size:12px;font-weight:500;text-transform:none;letter-spacing:0;padding:0 2px}
    .link:hover{text-decoration:underline}

    .fields{display:grid;grid-template-columns:1fr 1fr;gap:8px}
    .field{display:flex;flex-direction:column;gap:3px}
    .field span{font-size:11px;color:var(--muted)}
    .inp{width:100%;height:32px;padding:0 10px;border:1px solid var(--line);border-radius:8px;background:#fff;outline:none;transition:border-color .15s,box-shadow .15s}
    .inp:focus,textarea:focus{border-color:var(--accent);box-shadow:0 0 0 3px var(--accent-soft)}
    textarea{width:100%;height:72px;padding:8px 10px;border:1px solid var(--line);border-radius:8px;resize:vertical;outline:none;font:11.5px/1.4 ui-monospace,Menlo,monospace}

    .list{border:1px solid var(--line);border-radius:10px;max-height:210px;overflow:auto}
    .row{display:flex;align-items:center;gap:10px;padding:7px 10px;border-top:1px solid var(--line)}
    .row:first-child{border-top:0}
    label.row{cursor:pointer}
    label.row:hover{background:var(--soft)}
    .row .txt{flex:1;min-width:0}
    .nm{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:550}
    .meta{font-size:11.5px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .chk{appearance:none;width:17px;height:17px;border:1.5px solid #c9cad0;border-radius:5px;flex:none;display:grid;place-items:center;margin:0;cursor:pointer}
    .chk:checked{background:var(--accent);border-color:var(--accent)}
    .chk:checked::after{content:"";width:5px;height:9px;border:solid #fff;border-width:0 2px 2px 0;transform:rotate(45deg) translate(-1px,-1px)}
    .tag{font-size:10.5px;font-weight:600;padding:1px 6px;border-radius:99px;white-space:nowrap;flex:none}
    .t-muted{background:var(--soft);color:var(--muted)} .t-ok{background:var(--ok-soft);color:var(--ok)} .t-fail{background:#e5132f;color:#fff;font-weight:700}
    .t-warn{background:var(--warn-soft);color:var(--warn)} .t-err{background:var(--err-soft);color:var(--err)}
    .t-info{background:var(--info-soft);color:var(--info)}
    .empty{padding:18px;text-align:center;color:var(--muted);font-size:12px}

    .btn{height:34px;padding:0 14px;border-radius:9px;font-weight:600;display:inline-flex;align-items:center;justify-content:center;gap:6px;transition:background .15s,transform .05s}
    .btn:active:not(:disabled){transform:translateY(1px)}
    .primary{background:var(--accent);color:#fff} .primary:hover:not(:disabled){background:#e9254b}
    .dark{background:var(--ink);color:#fff} .dark:hover:not(:disabled){background:#2b2d3a}
    .ghost{background:var(--soft);color:var(--ink)} .ghost:hover:not(:disabled){background:#ececf0}
    .block{width:100%;margin-top:8px}
    .big{height:40px;font-size:14px}
    .grid4{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-top:6px}
    .grid4 .btn{height:30px;padding:0 4px;font-size:12px;font-weight:550}
    kbd{font:10px ui-monospace,Menlo,monospace;color:var(--muted);margin-left:2px}

    .switch{display:flex;align-items:center;gap:8px;margin-top:10px;font-size:12px;color:var(--muted);cursor:pointer;user-select:none}
    .switch input{appearance:none;width:30px;height:18px;border-radius:99px;background:#d6d7dc;position:relative;margin:0;cursor:pointer;transition:background .2s;flex:none}
    .switch input::after{content:"";position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:50%;background:#fff;transition:left .2s;box-shadow:0 1px 2px rgba(0,0,0,.2)}
    .switch input:checked{background:var(--accent)} .switch input:checked::after{left:14px}

    .msg{white-space:pre-line;margin-top:10px;padding:8px 10px;border-radius:8px;font-size:12px;line-height:1.45;background:var(--info-soft);color:var(--info)}
    .msg:empty{display:none}
    .msg.ok{background:var(--ok-soft);color:var(--ok)} .msg.warn{background:var(--warn-soft);color:var(--warn)} .msg.err{background:var(--err-soft);color:var(--err)}

    .q .idx{width:20px;text-align:right;color:var(--muted);font-size:11px;flex:none}
    .q.cur{background:var(--accent-soft);box-shadow:inset 3px 0 0 var(--accent)}
    .q{cursor:pointer}

    .tools{margin-top:10px;border:1px solid var(--line);border-radius:10px}
    .tools summary{padding:8px 10px;cursor:pointer;font-size:12px;font-weight:600;color:var(--muted);list-style:none}
    .tools summary::-webkit-details-marker{display:none}
    .tools summary::before{content:"▸ ";} .tools[open] summary::before{content:"▾ ";}
    .tools .in{padding:0 10px 10px}
    .btnrow{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}
    .btnrow .btn{height:28px;padding:0 10px;font-size:12px;font-weight:550}
    .hint{font-size:11px;color:var(--muted);margin-top:6px}

    .item{border:1px solid var(--line);border-radius:10px;padding:9px 10px;margin-top:8px}
    .item.edit{border-color:var(--accent);box-shadow:0 0 0 3px var(--accent-soft)}
    .item .top{display:flex;align-items:center;gap:6px}
    .acts{display:flex;gap:2px;flex:none}
    .acts button{height:24px;min-width:24px;padding:0 6px;border-radius:6px;font-size:12px;color:var(--muted)}
    .acts button:hover{background:var(--soft);color:var(--ink)}
    .acts .del.confirm{background:var(--err);color:#fff}
    .form{display:grid;grid-template-columns:64px 1fr;gap:6px 8px;align-items:center;margin-top:4px}
    .form label{font-size:11.5px;color:var(--muted)}
    .form .inp{height:30px}
    .dims{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}
    .err{color:var(--err);font-size:12px;margin-left:6px}
    .fields.f3{grid-template-columns:1fr 1fr 1fr}
    .fmt{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:10px 0 2px;font-size:12px;color:#6b6e78}
    .fmt select{height:28px;border:1px solid var(--line);border-radius:7px;background:#fff;padding:0 6px;font:inherit;color:#111}
    .fmtprev{margin:2px 0 6px;font-size:11px;color:#8a8d96;word-break:break-all}
    .gallery{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
    .gallery:empty{display:none}
    .th{position:relative;width:58px;height:58px;border-radius:8px;overflow:hidden;border:1px solid var(--line);background:var(--soft) center/cover no-repeat;cursor:pointer;flex:none}
    .th.sel{outline:2px solid var(--accent);outline-offset:1px}
    .th .star,.th .x{position:absolute;top:2px;width:18px;height:18px;border-radius:50%;background:rgba(22,24,35,.6);color:#fff;font-size:11px;line-height:18px;text-align:center;border:0;padding:0;cursor:pointer}
    .th .star{left:2px;color:#ffd24a;opacity:.35} .th .star.on{opacity:1}
    .th .x{right:2px;opacity:0} .th:hover .x{opacity:1}
    .th .cut{position:absolute;bottom:2px;right:2px;width:18px;height:18px;border-radius:50%;background:rgba(22,24,35,.6);color:#fff;font-size:10px;line-height:18px;text-align:center;border:0;padding:0;cursor:pointer;opacity:0}
    .th:hover .cut{opacity:1}
    .card{position:relative}
    .cropov{position:absolute;inset:0;z-index:20;background:rgba(22,24,35,.55);display:grid;place-items:center;padding:12px}
    .cropbox{background:#fff;border-radius:12px;padding:12px;width:308px;box-shadow:0 10px 30px rgba(0,0,0,.25)}
    .vp{position:relative;width:280px;height:280px;margin:8px 0;overflow:hidden;border-radius:8px;background:#eee;cursor:grab;touch-action:none}
    .vp:active{cursor:grabbing}
    .vp img{position:absolute;left:0;top:0;max-width:none;user-select:none;pointer-events:none}
    .vp .grid{position:absolute;inset:0;pointer-events:none;box-shadow:inset 0 0 0 2px rgba(255,255,255,.9);
      background:linear-gradient(rgba(255,255,255,.35),rgba(255,255,255,.35)) 33.33% 0/1px 100% no-repeat,linear-gradient(rgba(255,255,255,.35),rgba(255,255,255,.35)) 66.66% 0/1px 100% no-repeat,
      linear-gradient(rgba(255,255,255,.35),rgba(255,255,255,.35)) 0 33.33%/100% 1px no-repeat,linear-gradient(rgba(255,255,255,.35),rgba(255,255,255,.35)) 0 66.66%/100% 1px no-repeat}
    .zoom{width:100%;accent-color:var(--accent)}
    .th.none{display:grid;place-items:center;font-size:11px;color:var(--muted);background:#fff}
    .th.add{display:grid;place-items:center;font-size:20px;color:var(--muted);background:#fff;border-style:dashed}
    .mini{width:32px;height:32px;border-radius:6px;background:var(--soft) center/cover no-repeat;flex:none;border:1px solid var(--line)}
    .tabs .dot{display:none;width:7px;height:7px;border-radius:50%;background:var(--accent);margin-left:5px;vertical-align:middle;animation:pulse 1.2s infinite}
    .tabs .dot.on{display:inline-block}
    .tabs button{font-size:12px}
    .an{border:1px solid var(--line);border-radius:12px;padding:10px 12px;margin-top:8px;background:#fff}
    .an-top{display:flex;gap:10px;align-items:flex-start}
    .an-top .switch{margin:1px 0 0}
    .an-text{flex:1;min-width:0;font-size:13px;line-height:1.45;font-weight:550;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;word-break:break-word}
    .an-text.empty{color:var(--muted);font-weight:400}
    .an-meta{display:flex;flex-wrap:wrap;gap:4px;margin:6px 0 0 40px}
    .an-btns{display:flex;gap:6px;margin:8px 0 0 40px}
    .an.editing{border-color:var(--accent);box-shadow:0 0 0 3px var(--accent-soft)}
    .an.editing .an-btns,.an.editing .an-meta{margin-left:0}
    .btn.sm{height:28px;padding:0 12px;font-size:12px;font-weight:600}
    .btn.danger{color:var(--err)}
    .btn.danger.confirm{background:var(--err);color:#fff}
    .opts{display:flex;flex-direction:column;gap:6px;margin-top:10px;padding:8px 10px;background:var(--soft);border-radius:10px}
    .opts .switch{margin:0}
    .an.off{opacity:.55}
    .an textarea{height:54px;font:13px/1.4 -apple-system,BlinkMacSystemFont,sans-serif}
    .an .row2{display:flex;align-items:center;gap:6px;margin-top:4px;font-size:11.5px;color:var(--muted)}
    .an .cnt.over{color:var(--err);font-weight:700}
    .lo{border:1px solid var(--line);border-radius:10px;padding:8px 10px;margin-top:8px}
    .lo .h{display:flex;align-items:center;gap:6px}
    .lo .no{flex:none;font-size:16px;font-weight:800;line-height:1;color:#fff;background:#e5132f;padding:5px 9px;border-radius:7px;letter-spacing:.3px;box-shadow:0 1px 0 rgba(0,0,0,.15)}
    .lo .rp .rm{font-weight:700;font-size:13px;color:var(--ink)}
    .lo .who{font-weight:650;flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .lo .rp{margin-top:4px;padding:5px 8px;background:var(--soft);border-radius:8px;font-size:12px}
    .lo .rp div{padding:1px 0}
    .lo .rp b{color:var(--muted);font-weight:500;margin-right:6px;font-variant-numeric:tabular-nums}
    .catcard{margin-top:10px;border:1px solid var(--line);border-radius:10px;padding:9px 10px}
    .acwrap{position:relative}
    .ac{position:absolute;left:0;right:0;top:calc(100% + 4px);z-index:5;background:#fff;border:1px solid var(--line);border-radius:10px;
      box-shadow:0 10px 30px rgba(22,24,35,.16);max-height:240px;overflow:auto;display:none}
    .ac.on{display:block}
    .ac div{padding:7px 10px;font-size:12px;cursor:pointer;border-top:1px solid var(--line);line-height:1.35}
    .ac div:first-child{border-top:0}
    .ac div:hover,.ac div.hl{background:var(--accent-soft)}
    .ac b{color:var(--accent);font-weight:650}
    .ac .path{color:var(--muted)}
    .ac .none{color:var(--muted);cursor:default}
    .list.tall{max-height:clamp(120px,44vh,400px)}
    .aucrow{display:grid;grid-template-columns:1fr 1fr 1.6fr;gap:8px}.aucrow select.inp{padding:0 6px}
    .fold{border:.5px solid var(--line);border-radius:12px;background:rgba(255,255,255,.72);margin:8px 0 0}
    .fold>summary{list-style:none;cursor:pointer;display:flex;align-items:center;gap:8px;padding:8px 11px;font-size:12px;font-weight:600}.fold>summary::-webkit-details-marker{display:none}
    .fold>summary span{flex:1;min-width:0;font-weight:400;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:right}
    .fold>summary:after{content:'';width:6px;height:6px;border-right:1.5px solid #86868b;border-bottom:1.5px solid #86868b;transform:rotate(45deg) translate(-2px,-1px);flex:none;transition:transform .15s}.fold[open]>summary:after{transform:rotate(225deg) translate(-2px,-1px)}
    .fold>.in{padding:2px 11px 11px}
    .lmenu{display:flex;gap:5px;margin-top:8px}.lmenu button{flex:1;min-width:0;border:0;border-radius:9px;padding:7px 2px;font:inherit;font-size:12px;background:rgba(120,120,128,.12);color:inherit;cursor:pointer;white-space:nowrap}.lmenu button.on{background:var(--accent);color:#fff}
    .stick{position:sticky;bottom:-14px;z-index:3;margin:0 -14px -14px;padding:8px 14px 12px;background:#f8f8fa;border-top:.5px solid var(--line)}
    .stick .btn{margin:0}
    .syncf{border-top:.5px solid var(--line);padding:8px 0;font-size:12px}.syncf b{display:block;font-weight:600}
    .search{height:30px;margin-bottom:6px;background:var(--soft);border-color:transparent}
    .search:focus{background:#fff}
    .grid3{display:grid;grid-template-columns:1fr 1.2fr 1fr;gap:6px;margin-top:6px}
    .grid3 .btn{height:30px;padding:0 4px;font-size:12px;font-weight:550}
    .summary{display:flex;align-items:flex-start;gap:8px;padding:10px 12px;margin:4px 0 10px;background:var(--soft);border-radius:10px}
    .sum-t{font-weight:650;font-size:13.5px}
    .stats{display:flex;flex-wrap:wrap;gap:4px;margin-top:4px}
    .btn.stop{background:var(--ink);color:#fff}
    .q.busy .tag{animation:pulse 1s infinite}
    @keyframes pulse{50%{opacity:.4}}

    .bodywrap{display:grid;grid-template-rows:1fr;min-height:0;transition:grid-template-rows .38s cubic-bezier(.4,0,.2,1)}
    .min .bodywrap{grid-template-rows:0fr}
    .body{display:flex;flex-direction:column;min-height:0;max-height:calc(min(86vh,760px) - 70px);overflow:hidden;transition:opacity .3s ease}
    .min .body{opacity:0}
    .min .bar{opacity:.6}
    .langsel{appearance:none;-webkit-appearance:none;height:24px;padding:0 8px;border-radius:7px;border:0;background:rgba(255,255,255,.12);color:#fff;
      font:600 11px/24px -apple-system,BlinkMacSystemFont,sans-serif;cursor:pointer;outline:none}
    .langsel:hover{background:rgba(255,255,255,.2)}
    .langsel option{color:#161823}
    .langsel:disabled{opacity:.4}

    /* ===== Apple 風格層：系統字體、半透明材質、藍色強調、圓角膠囊按鈕、分段控制 ===== */
    .card{--ink:#1d1d1f;--muted:#86868b;--line:rgba(60,60,67,.16);--soft:rgba(118,118,128,.12);--accent:#007aff;--accent-soft:rgba(0,122,255,.16);
      --ok:#248a3d;--ok-soft:rgba(52,199,89,.16);--warn:#9a5b00;--warn-soft:rgba(255,159,10,.16);--err:#d70015;--err-soft:rgba(255,59,48,.12);--info:#0062cc;--info-soft:rgba(0,122,255,.1);
      background:rgba(250,250,252,.86);-webkit-backdrop-filter:saturate(180%) blur(30px);backdrop-filter:saturate(180%) blur(30px);
      border-radius:20px;box-shadow:0 24px 70px rgba(0,0,0,.24),0 0 0 .5px rgba(0,0,0,.14);
      font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text","PingFang TC","Helvetica Neue",sans-serif;letter-spacing:-.003em}
    .hd{background:transparent;color:var(--ink);border-bottom:.5px solid var(--line);padding:12px 14px}
    .logo{width:24px;height:24px;border-radius:7px}
    .ttl{font-weight:600;font-size:15px;letter-spacing:-.01em}
    .sub{color:var(--muted)}
    .pill{background:var(--soft);color:var(--ink)}
    .iconbtn{color:var(--muted);border-radius:99px;width:28px;height:28px}
    .iconbtn:hover{background:var(--soft);color:var(--ink)}
    .langsel{background:var(--soft);color:var(--ink);border-radius:99px}.langsel:hover{background:rgba(118,118,128,.2)}
    .bar{background:transparent;height:2px}.bar i{background:var(--accent)}
    .tabs{background:var(--soft);border-radius:10px;padding:2px;gap:2px}
    .tabs button{border-radius:8px;font-weight:500;font-size:12.5px}
    .tabs button.on{background:#fff;color:var(--ink);font-weight:600;box-shadow:0 .5px 1px rgba(0,0,0,.12),0 3px 8px rgba(0,0,0,.08)}
    .sec{font-size:11px;font-weight:600;letter-spacing:.02em;color:var(--muted)}
    .inp,textarea,.lic input,.fields select,select{background:rgba(255,255,255,.75);border:.5px solid var(--line);border-radius:10px}
    .inp:focus,textarea:focus{border-color:var(--accent);box-shadow:0 0 0 3.5px var(--accent-soft)}
    .list,.tools,.item,.catcard{background:rgba(255,255,255,.72);border:.5px solid var(--line);border-radius:14px}
    .row{border-top:.5px solid var(--line)}
    .btn{border-radius:99px;font-weight:500;height:32px}
    .primary{background:var(--accent);color:#fff;font-weight:600}.primary:hover:not(:disabled){background:#0a84ff}
    .dark{background:var(--accent-soft);color:var(--accent);font-weight:600}.dark:hover:not(:disabled){background:rgba(0,122,255,.24)}
    .ghost{background:var(--soft);color:var(--ink)}.ghost:hover:not(:disabled){background:rgba(118,118,128,.2)}
    .btn.stop{background:#ff3b30;color:#fff}
    .big{height:44px;font-size:15px;font-weight:600}
    .link{color:var(--accent)}
    .switch input:checked{background:#34c759}
    .msg{border-radius:12px}
    .lic{border-top:.5px solid var(--line)}.lic .st.pro{color:var(--ok)}
    .ft{border-top:.5px solid var(--line);color:var(--muted);font-weight:400}.ft1{font-weight:500}
    .gallery img,.thumb{border-radius:10px}
    .frow{display:flex;gap:8px;flex-wrap:wrap;margin-top:4px;align-items:flex-end}.frow .fld{flex:1 1 84px;min-width:0}
    .fl{display:flex;align-items:center;gap:2px}.flabel{flex:1;min-width:0;border:0;background:transparent;font:inherit;font-size:11px;color:var(--muted);padding:2px 0;outline:none;border-bottom:1px dashed transparent}
    .flabel:hover,.flabel:focus{border-bottom-color:var(--accent);color:var(--ink)}.flabel.fixed{border:0}
    .fdel{border:0;background:var(--soft);color:var(--muted);width:16px;height:16px;border-radius:99px;line-height:14px;font-size:13px;cursor:pointer;padding:0}.fdel:hover{background:#ff3b30;color:#fff}
    .addwrap{position:relative;display:inline-block}.addbtn{width:28px;height:28px;padding:0;font-size:16px;line-height:1}
    .addm{position:absolute;z-index:20;top:100%;left:0;min-width:130px;background:#fff;border-radius:12px;box-shadow:0 8px 28px rgba(0,0,0,.22),0 0 0 .5px rgba(0,0,0,.12);padding:4px;display:flex;flex-direction:column}
    .addm button{border:0;background:none;text-align:left;padding:6px 10px;border-radius:8px;font:inherit;font-size:12.5px;cursor:pointer;color:var(--ink)}.addm button:hover{background:var(--accent-soft);color:var(--accent)}
    .els{display:flex;flex-wrap:wrap;gap:6px;align-items:center;min-height:34px;padding:6px;background:rgba(255,255,255,.72);border:.5px solid var(--line);border-radius:12px}
    .chip2{display:inline-flex;align-items:center;gap:4px;padding:4px 4px 4px 10px;border-radius:99px;font-size:12.5px;font-weight:600;cursor:grab;user-select:none;background:var(--soft);color:var(--ink)}
    .chip2.name{background:var(--accent-soft);color:var(--accent)}.chip2.f{background:var(--ok-soft);color:var(--ok)}.chip2.text{background:var(--soft);font-weight:500;font-family:ui-monospace,Menlo,monospace}
    .chip2.drag{opacity:.4}.chip2.over{outline:2px solid var(--accent)}.chip2 .cx{border:0;background:rgba(0,0,0,.12);color:inherit;width:16px;height:16px;border-radius:99px;font-size:12px;line-height:14px;cursor:pointer;padding:0}.chip2 .cx:hover{background:#ff3b30;color:#fff}
    .tpl{display:flex;flex-direction:column;gap:6px;margin:8px 0 4px}.tpl .inp{font:12.5px ui-monospace,SFMono-Regular,Menlo,monospace}
    .chips{display:flex;gap:6px;flex-wrap:wrap}.chips .btn{height:26px;padding:0 10px;font-size:12px}
    .seg3{display:flex;gap:2px;background:var(--soft);border-radius:10px;padding:2px;margin:8px 0 6px}
    .seg3 button{flex:1;border:0;background:transparent;border-radius:8px;padding:6px 4px;font:inherit;font-size:12.5px;font-weight:500;color:var(--ink);cursor:pointer}
    .seg3 button.on{background:#fff;font-weight:600;box-shadow:0 .5px 1px rgba(0,0,0,.12),0 3px 8px rgba(0,0,0,.08)}
    .subv{margin-bottom:6px}
    .logcard{margin-top:10px;background:rgba(255,255,255,.72);border:.5px solid var(--line);border-radius:14px;padding:10px 12px}
    .logrow{display:flex;gap:6px;align-items:center;padding:6px 0;border-top:.5px solid var(--line)}.logrow:first-of-type{border-top:0}.logrow .btn{height:28px;padding:0 10px;font-size:12px}
`;

  function escapeHtml(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
  function setMsg(m, type) { const el = $('ttf-msg'); if (!el) return; el.textContent = m; el.className = 'msg ' + (type || ''); }
  function alertMsg(m, type) { const el = $('ttf-libmsg'); if (!el) return; el.textContent = m; el.className = 'msg ' + (type || 'ok'); }
  const lastSeg = (c) => (c || '').split(/\s+-\s+/).pop();

  // 狀態在資料裡用固定的中文代碼，顯示時才翻譯
  function chip(st) {
    if (st.startsWith('✅')) return ['t-ok', L('已提交', 'Submitted')];
    if (st.startsWith('❌')) return ['t-err', L('出錯', 'Error')];
    if (st.startsWith('待確認') || st === '等你手動選類目' || st === '已填好（類目請確認）') return ['t-warn', L('待確認', 'Check')];
    if (st === '已填好') return ['t-info', L('已填好', 'Filled')];
    if (st === '填寫中') return ['t-info', L('填寫中', 'Filling')];
    if (st === '已取消') return ['t-muted', L('已取消', 'Cancelled')];
    return ['t-muted', L('待上架', 'To do')];
  }

  const SUFFIX = '  - {PT} - {DATE}';
  const baseName = (tpl) => tpl.replace(/\s*-\s*\{PT\}\s*-\s*\{DATE\}\s*$/, '').trim();
  const toTpl = (base) => toTemplate(base);
  let editing = null; // 正在編輯的商品 id，或 'new'
  let showSetup = false;
  let curTab = 'go';

  function html() {
    return `<style>${CSS}</style>
  <div class="card" id="card">
    <div class="hd" id="hd">
      <div class="logo"></div>
      <div class="grow"><div class="ttl">${L('TikTok Live小助手', 'TikTok Live Helper')}</div><div class="sub">${L('一鍵上架 · Temporary listing', 'Quick upload · Temporary listing')} · v${VER}</div></div>
      <span class="pill" id="ttf-count"></span>
      <select class="langsel" id="ttf-lang" title="Language">
        <option value="hant">繁</option><option value="hans">简</option><option value="en">EN</option>
      </select>
      <button class="iconbtn" id="ttf-min" title="${L('收起 / 展開（也可以雙擊標題列）', 'Collapse / expand (or double-click the title bar)')}">–</button>
    </div>
    <div class="bar"><i id="ttf-bar"></i></div>
    <div class="bodywrap"><div class="body" id="body">
    <div class="tabs"><button data-t="go">${L('今天上架', 'Today')}</button><button data-t="lib">${L('商品庫', 'Library')}</button><button data-t="live">${L('直播檢測', 'Live')}<span class="dot" id="ttf-livedot"></span></button><button data-t="ann">${L('自動公告', 'Notices')}<span class="dot" id="ttf-anndot"></span></button></div>

    <div class="bd" id="tab-go">
      <div id="view-setup">
        <div class="frow" id="ttf-fieldrow"></div>
        <details class="fold"><summary>${L('拍賣設定', 'Auction settings')}<span id="ttf-aucsum"></span></summary><div class="in">
        <div class="aucrow">
          <label class="field"><span>${L('起拍價 $', 'Starting bid $')}</span><input class="inp" type="text" inputmode="decimal" id="ttf-abid"></label>
          <label class="field"><span>${L('時長', 'Duration')}</span><select class="inp" id="ttf-adur"></select></label>
          <label class="field"><span>${L('競標方式', 'Format')}</span><select class="inp" id="ttf-afmt"></select></label>
        </div><div class="hint">${L('這是所有商品的預設。個別商品可以在「商品庫」另外設定。', 'Default for all products. Each product can have its own in the Library.')}</div></div></details>
        <details class="fold"><summary>${L('名稱格式', 'Name format')}<span id="ttf-fmtsum"></span></summary><div class="in">
        <div class="hint" style="margin-top:0">${L('拖動調整順序', 'Drag to reorder')}</div>
        <div class="els" id="ttf-els"></div>
        <div class="fmtprev" id="ttf-fmtprev"></div></div></details>
        <div class="sec">${L('商品', 'Products')} <span class="grow" id="ttf-selcount"></span><button class="link hide" id="ttf-sync2">${L('🔄 同步', '🔄 Sync')}</button><button class="link" id="ttf-all">${L('全選', 'All')}</button><button class="link" id="ttf-none">${L('清空', 'None')}</button></div>
        <input class="inp search" type="text" id="ttf-q" placeholder="${L('搜尋商品…', 'Search products…')}">
        <div class="msg" id="ttf-syncmsg2"></div>
        <div class="list tall" id="ttf-pick"></div>
        <div class="stick"><button class="btn primary block big" id="ttf-gen">${L('生成上架清單 →', 'Create upload list →')}</button></div>
      </div>

      <div id="view-run" class="hide">
        <div class="summary">
          <div class="grow">
            <div class="sum-t" id="ttf-sumt"></div>
            <div class="stats" id="ttf-stats"></div>
          </div>
          <button class="link" id="ttf-edit">${L('← 重新選商品', '← Change products')}</button>
        </div>
        <button class="btn primary block big" id="ttf-run"></button>
        <div class="grid3">
          <button class="btn ghost" id="ttf-back" title="${L('回到上一個', 'Go to previous')}">${L('‹ 上一個', '‹ Prev')}</button>
          <button class="btn ghost" id="ttf-go" title="${L('只填目前這一個', 'Fill only the current one')}">${L('填這個', 'Fill this')}<kbd>⌥F</kbd></button>
          <button class="btn ghost" id="ttf-skip" title="${L('跳過目前這一個', 'Skip the current one')}">${L('跳過 ›', 'Skip ›')}<kbd>⌥N</kbd></button>
        </div>
        <label class="switch"><input type="checkbox" id="ttf-auto">${L('「填這個」也自動按 Submit', 'Auto-Submit after “Fill this”')}</label>
        <div class="msg" id="ttf-msg"></div>
        <div class="list tall" id="ttf-list" style="margin-top:10px"></div>
        <div class="hint">${L('點清單裡任何一行，可以從那一行開始。', 'Click any row to start from it.')}</div>
      </div>
    </div>

    <div class="bd hide" id="tab-live">
      <div class="summary" style="align-items:center">
        <div class="grow"><div class="sum-t" id="ttf-livestat"></div><div class="meta" id="ttf-livesub"></div></div>
        <label class="field" style="width:86px"><span>${L('回覆時間(分)', 'Reply window (min)')}</span><input class="inp" type="text" inputmode="decimal" id="ttf-livemins"></label>
      </div>
      <button class="btn primary block big" id="ttf-livego"></button>
      <div class="catcard" id="ttf-synclock"><div class="nm">${L('🔒 內部功能：直播總覽、商品庫同步', '🔒 Internal: live overview, library sync')}</div><div class="btnrow"><input class="inp" type="password" id="ttf-syncpw" placeholder="${L('內部密碼（這台只需一次）', 'Internal password (once per computer)')}" style="flex:1"><button class="btn ghost" id="ttf-syncgo">${L('解鎖', 'Unlock')}</button></div></div>
      <div class="catcard hide" id="ttf-board"></div>
      <div class="btnrow" title="${L('評論大窗（給主播看）：可拖到第二個螢幕或全螢幕，設定都在窗口上方', 'Big comment window for the host — drag to a second screen; settings are at the top of the window')}">
        <button class="btn dark" id="ttf-feedwin">${L('⧉ 彈出評論窗', '⧉ Pop out comments')}</button>
        <button class="btn ghost" id="ttf-feedpip">${L('📌 置頂小窗', '📌 Always-on-top')}</button>
      </div>
      <div class="seg3" id="ttf-seg">
        <button data-v="orders">${L('📦 訂單記錄', '📦 Orders')}</button>
        <button data-v="chat">${L('💬 評論記錄', '💬 Chat logs')}</button>
        <button data-v="diag">${L('🩺 診斷', '🩺 Diagnostics')}</button>
      </div>
      <div class="subv hide" data-v="orders">
        <div class="btnrow">
          <button class="btn dark" id="ttf-livecsv">${L('⬇ 匯出訂單並清空', '⬇ Export orders & clear')}</button>
          <button class="btn ghost" id="ttf-liveclr">${L('清空記錄', 'Clear records')}</button>
        </div>
      </div>
      <div class="subv hide" data-v="chat">
        <button class="btn dark block" id="ttf-logdl" title="${L('下載目前場次的所有評論（CSV）', 'Download all comments of the current session (CSV)')}">${L('⬇ 下載目前場次的所有評論', '⬇ Download this session\'s chat')}</button>
        <div class="meta" style="margin:8px 0 2px">${L('各場次記錄（按日期 + 場次，保留 7 天，自動記錄）', 'All sessions (by date + session, kept 7 days, recorded automatically)')}</div>
        <div id="ttf-loglist"></div>
      </div>
      <div class="subv hide" data-v="diag">
        <div class="btnrow">
          <button class="btn ghost" id="ttf-livediag">${L('直播診斷', 'Live diagnostics')}</button>
          <button class="btn ghost" id="ttf-netdiag">${L('網路診斷', 'Network diagnostics')}</button>
        </div>
        <div id="ttf-teambox"></div>
      </div>
      <input class="inp search" type="text" id="ttf-liveq" placeholder="${L('搜尋編號 / 客人 / listing…', 'Search no. / customer / listing…')}" style="margin-top:10px">
      <div class="msg" id="ttf-livemsg"></div>
      <div id="ttf-livelist"></div>
    </div>

    <div class="bd hide" id="tab-ann">
      <div class="summary" style="align-items:center;margin-bottom:8px">
        <div class="grow"><div class="sum-t" id="ttf-annstat"></div><div class="meta" id="ttf-annsub"></div></div>
        <label class="field" style="width:78px"><span>${L('間隔(分)', 'Every (min)')}</span><input class="inp" type="text" inputmode="decimal" id="ttf-annmins"></label>
      </div>
      <button class="btn primary block big" id="ttf-anngo"></button>
      <div class="opts">
        <label class="switch"><input type="checkbox" id="ttf-annjit">${L('間隔隨機浮動 ±15%', 'Randomize interval ±15%')}</label>
        <label class="switch"><input type="checkbox" id="ttf-annvary">${L('避開重複（自動加 . / .. 或改空格）', 'Avoid duplicates (add . / .. or tweak spaces)')}</label>
      </div>
      <div class="msg" id="ttf-annmsg"></div>
      <div class="sec">${L('公告內容', 'Announcements')} <span class="grow" id="ttf-anncount"></span><button class="btn dark sm" id="ttf-annadd">${L('＋ 新增', '＋ Add')}</button></div>
      <div id="ttf-annlist"></div>
      <div class="hint">${L('開啟的公告隨機輪流發送，一輪內不重複。出現「rpc call error」時會換另一條並自動拉長間隔。', 'Enabled announcements rotate randomly without repeats. On “rpc call error” it switches announcement and waits longer.')}</div>
    </div>

    <div class="bd hide" id="tab-lib">
      <button class="btn primary block" id="ttf-add" style="margin-top:4px">${L('＋ 新增商品', '＋ Add product')}</button>
      <div class="lmenu" id="ttf-lmenu"><button data-p="bk">${L('備份', 'Backup')}</button><button data-p="sync">${L('同步', 'Sync')}</button><button data-p="cat">${L('類目庫', 'Categories')}</button><button data-p="img">${L('圖片庫', 'Images')}</button><button data-p="diag">${L('診斷', 'Tools')}</button></div>
      <div class="catcard hide" data-panel="bk">
        <div class="top"><div class="grow"><div class="nm">${L('商品庫備份（含圖片）', 'Library backup (with images)')}</div><div class="meta" id="ttf-bkinfo"></div></div></div>
        <div class="btnrow">
          <button class="btn dark" id="ttf-fullexp">${L('⬇ 下載商品庫', '⬇ Download library')}</button>
          <button class="btn ghost" id="ttf-fullimp">${L('⬆ 匯入商品庫', '⬆ Import library')}</button>
        </div>
        <div class="hint">${L('一個檔案包含商品、圖片、類目庫和設定。在另一台電腦按「匯入商品庫」選這個檔案；已有的商品會更新、圖片和類目已有的會跳過，不會重複。', 'One file with products, images, categories and settings. On another computer press “Import library” and pick it; existing products are updated and existing images/categories skipped — nothing is duplicated.')}</div>
        <div class="msg" id="ttf-bkmsg"></div>
      </div>
      <div class="catcard hide" id="ttf-syncbox" data-panel="sync">
        <div class="top"><div class="grow"><div class="nm">${L('商品庫同步（所有電腦共用）', 'Library sync (all computers)')}</div><div class="meta" style="white-space:normal">${L('在任何一台新增、修改或刪除，會存到伺服器，其他電腦跟著更新，不用下載檔案再匯入。', 'Add, edit or delete on any computer: it is saved to the server and the other computers follow — no file to download and import.')}</div></div></div>
        <div class="hint" id="ttf-synchint">${L('請先到「直播檢測」輸入內部密碼解鎖。', 'Unlock with the internal password in the Live tab first.')}</div>
        <div class="btnrow" id="ttf-syncrow"><button class="btn dark" id="ttf-sync">${L('🔄 同步商品庫', '🔄 Sync library')}</button></div>
        <div class="msg" id="ttf-syncmsg"></div>
        <div id="ttf-syncdiff"></div>
      </div>
      <div class="catcard hide" data-panel="cat">
        <div class="top"><div class="grow"><div class="nm">${L('TikTok 類目庫', 'TikTok category list')}</div><div class="meta" id="ttf-catinfo"></div></div></div>
        <div class="btnrow">
          <button class="btn dark" id="ttf-catup">${L('讀取 / 更新', 'Read / update')}</button>
          <button class="btn ghost" id="ttf-catfull">${L('全部重新讀取', 'Full re-read')}</button>
          <button class="btn ghost" id="ttf-catdiag">${L('類目診斷', 'Category diagnostics')}</button>
        </div>
        <div class="btnrow">
          <button class="btn primary" id="ttf-catcloud">${L('☁ 從雲端下載類目庫', '☁ Download category list from cloud')}</button>
          <button class="btn ghost" id="ttf-catexp">${L('⬇ 匯出類目庫', '⬇ Export categories')}</button>
          <button class="btn ghost" id="ttf-catimp">${L('⬆ 匯入類目庫', '⬆ Import categories')}</button>
        </div>
        <div class="msg" id="ttf-catmsg"></div>
      </div>
      <div class="catcard hide" data-panel="img">
        <div class="top"><div class="grow"><div class="nm">${L('圖片庫', 'Image library')}</div>
          <div class="meta">${L('類目要求圖片、商品又沒指定圖片時，會用 ★ 預設圖片。', 'When a category requires an image and the product has none, the ★ default image is used.')}</div></div></div>
        <div class="gallery" id="ttf-gal"></div>
        <div class="btnrow"><button class="btn dark" id="ttf-imgadd">${L('＋ 上傳圖片', '＋ Upload images')}</button></div>
        <input type="file" id="ttf-imgfile" accept="image/*" multiple style="display:none">
        <div class="msg" id="ttf-imgmsg"></div>
      </div>
      <div class="catcard hide" data-panel="diag">
        <div>
          <textarea id="ttf-in" readonly placeholder="${L('診斷結果會顯示在這裡，全選複製後貼給 Claude', 'Diagnostics show up here — select all, copy and paste them to Claude')}"></textarea>
          <div class="btnrow"><button class="btn ghost" id="ttf-diag">${L('診斷', 'Diagnose')}</button></div>
        </div>
      </div>
      <div class="msg" id="ttf-libmsg"></div>
      <input type="file" id="ttf-file" accept=".json,application/json" style="display:none">
      <input class="inp search" type="text" id="ttf-lq" placeholder="${L('搜尋商品庫…', 'Search library…')}" style="margin-top:10px">
      <div id="ttf-lib"></div>
    </div>
    <div class="lic" id="ttf-lic"></div>
    <div class="ft"><div class="ft1"><span id="ttf-src"></span><span><button class="link" id="ttf-upd"></button> v${VER}</span></div><div>${L('作者', 'Author')} Lok · © 2026 Lok. All rights reserved.</div></div>
    </div></div>
  </div>`;
  }

  function render() {
    const list = $('ttf-list');
    if (!list) return;
    list.innerHTML = '';
    list.classList.toggle('hide', !state.rows.length);
    state.rows.forEach((r, i) => {
      const [cls, label] = chip(r.status);
      const d = document.createElement('div');
      d.className = 'row q' + (i === state.idx ? ' cur' : '') + (r.status === '填寫中' ? ' busy' : '');
      const detail = r.status.startsWith('❌') ? r.status.slice(2) : r.status.startsWith('待確認：') ? r.status.slice(4)
        : `${lastSeg(r.cat) || L('沒有類目', 'no category')} · ${r.weight} lb · H${r.h} W${r.w} L${r.l}${r.qty ? ' · ×' + r.qty + (r.qtyDef ? L('（預設）', ' (default)') : '') : ''}${r.battery ? ' · 🔋' : ''}`;
      d.innerHTML = `<span class="idx">${i + 1}</span><div class="txt"><div class="nm" title="${escapeHtml(r.name)}">${escapeHtml(r.name)}</div><div class="meta" title="${escapeHtml(detail)}">${escapeHtml(detail)}</div></div><span class="tag ${cls}">${label}</span>`;
      d.onclick = () => { if (busy) return; state.idx = i; saveState(); render(); };
      list.appendChild(d);
    });
    const done = state.rows.filter((r) => r.status.startsWith('✅')).length;
    const warn = state.rows.filter((r) => chip(r.status)[0] === 't-warn').length;
    const err = state.rows.filter((r) => r.status.startsWith('❌')).length;
    const left = state.rows.length - done;
    $('ttf-sumt').textContent = state.rows.length ? [state.runPt, state.runDate, L(`共 ${state.rows.length} 個`, `${state.rows.length} items`)].filter(Boolean).join(' · ') : '';
    $('ttf-stats').innerHTML = `<span class="tag t-ok">${L('已提交', 'Submitted')} ${done}</span><span class="tag t-muted">${L('剩', 'Left')} ${left}</span>` +
      (warn ? `<span class="tag t-warn">${L('待確認', 'Check')} ${warn}</span>` : '') + (err ? `<span class="tag t-err">${L('出錯', 'Error')} ${err}</span>` : '');
    if (!busy) {
      const rb = $('ttf-run');
      rb.className = 'btn primary block big';
      rb.disabled = !left;
      rb.textContent = !left ? L('✓ 全部完成', '✓ All done') : done || warn || err ? L(`▶ 上架剩下的 ${left} 個`, `▶ Upload remaining ${left}`) : L(`▶ 全部自動上架（${left} 個）`, `▶ Auto-upload all (${left})`);
    }
    showView();
    $('ttf-count').textContent = state.rows.length ? `${done} / ${state.rows.length}` : '';
    $('ttf-bar').style.width = state.rows.length ? (done / state.rows.length * 100) + '%' : '0';
    $('ttf-auto').checked = !!state.auto;
    const cur = list.querySelector('.cur');
    if (cur && !$('card').classList.contains('min')) cur.scrollIntoView({ block: 'nearest' });
  }

  // 縮圖：先放占位，再非同步填圖
  function thumb(id, cls) {
    const el = document.createElement('div');
    el.className = cls || 'th';
    imgURL(id).then((u) => { if (u) el.style.backgroundImage = `url("${u}")`; });
    return el;
  }
  function renderGallery() {
    const g = $('ttf-gal');
    if (!g) return;
    g.innerHTML = '';
    for (const m of state.imgs) {
      const t = thumb(m.id);
      t.title = m.name + (m.w ? ` (${m.w}×${m.h})` : '');
      const used = state.lib.filter((x) => x.img === m.id).length;
      t.innerHTML = `<button class="star ${state.defImg === m.id ? 'on' : ''}" title="${L('設為預設圖片', 'Set as default image')}">★</button><button class="x" title="${L('刪除', 'Delete')}">×</button><button class="cut" title="${L('重新裁剪', 'Re-crop')}">✂</button>`;
      t.querySelector('.cut').onclick = async (e) => { e.stopPropagation(); if (await recropImage(m.id)) renderLib(); };
      t.querySelector('.star').onclick = (e) => { e.stopPropagation(); state.defImg = state.defImg === m.id ? '' : m.id; saveState(); renderGallery(); };
      t.querySelector('.x').onclick = async (e) => {
        e.stopPropagation();
        const btn = e.currentTarget;
        if (!btn.dataset.c) { btn.dataset.c = '1'; btn.style.opacity = 1; btn.style.background = 'var(--err)'; btn.title = L(`再按一次刪除${used ? `（${used} 個商品在用）` : ''}`, `Press again to delete${used ? ` (used by ${used})` : ''}`); setTimeout(() => { delete btn.dataset.c; btn.style.cssText = ''; }, 3000); return; }
        await removeImage(m.id); renderLib();
      };
      g.appendChild(t);
    }
  }
  function renderFormPicker(d) {
    const fp = d.querySelector('.fpick');
    if (!fp) return;
    const draw = () => {
      fp.innerHTML = '';
      const none = document.createElement('div');
      none.className = 'th none' + (fp.dataset.img ? '' : ' sel');
      none.textContent = L('不用', 'None');
      none.onclick = () => { fp.dataset.img = ''; draw(); };
      fp.appendChild(none);
      for (const m of state.imgs) {
        const t = thumb(m.id, 'th' + (fp.dataset.img === m.id ? ' sel' : ''));
        t.title = m.name;
        t.onclick = () => { fp.dataset.img = m.id; draw(); };
        fp.appendChild(t);
      }
      const add = document.createElement('label');
      add.className = 'th add'; add.title = L('上傳新圖片', 'Upload a new image');
      add.innerHTML = '＋<input type="file" accept="image/*" style="display:none">';
      add.querySelector('input').onchange = async (e) => {
        const ids = await addImages([...e.target.files]);
        if (ids[0]) fp.dataset.img = ids[0];
        renderGallery(); draw();
      };
      fp.appendChild(add);
    };
    draw();
  }

  /* ---- 欄位（可改名、可增刪）與名稱元素（可拖動排序）---- */
  const FLD_DEF = () => ({ session: L('場次', 'Session'), date: L('日期 (MMDD)', 'Date (MMDD)') });
  function popMenu(anchor, items) {
    root.querySelectorAll('.addm').forEach((m) => m.remove());
    const m = document.createElement('div'); m.className = 'addm';
    for (const [lab, fn] of items) { const b = document.createElement('button'); b.textContent = lab; b.onclick = (e) => { e.stopPropagation(); m.remove(); fn(); }; m.appendChild(b); }
    anchor.parentElement.appendChild(m);
    setTimeout(() => root.addEventListener('click', () => m.remove(), { once: true }), 0);
  }
  const AUC_DUR = ['3', '5', '7', '10', '15'];
  const fmtOpt = (f) => (f === 'end' ? L('Sudden end（時間到就結束）', 'Sudden end') : L(`Extended（最後 ${f.slice(3)} 秒延長）`, `Extended ${f.slice(3)}s`));
  const aucOpts = (list, cur, txt, blank) => (blank ? `<option value="">${blank}</option>` : '') + (cur && !list.includes(cur) ? [...list, cur] : list).map((v) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${txt(v)}</option>`).join('');
  function paintAuc() {
    const g = aucGlobal(), b = $('ttf-abid'), d = $('ttf-adur'), f = $('ttf-afmt'); if (!b) return;
    b.value = g.bid; d.innerHTML = aucOpts(AUC_DUR, g.dur, (v) => v + 's'); f.innerHTML = aucOpts(AUC_FMT, g.fmt, fmtOpt);
    const sum = () => { const x = aucGlobal(), e = $('ttf-aucsum'); if (e) e.textContent = `$${x.bid} · ${x.dur}s · ${fmtTxt(x.fmt)}`; }; sum();
    const save = (k, v) => { state.auc = { ...aucGlobal(), [k]: v }; saveState(); sum(); };
    b.onchange = () => { const v = b.value.trim().replace(/^\$/, '') || AUC_DEF.bid; if (!/^\d+(\.\d{1,2})?$/.test(v) || !(+v > 0)) { b.value = aucGlobal().bid; return; } b.value = v; save('bid', v); };
    d.onchange = () => save('dur', d.value); f.onchange = () => save('fmt', f.value);
  }
  function paintFields() {
    paintAuc();
    const box = $('ttf-fieldrow'); if (!box) return;
    box.innerHTML = '';
    state.fields.forEach((f, i) => {
      const w = document.createElement('div'); w.className = 'field fld';
      w.innerHTML = `<div class="fl"><input class="flabel" spellcheck="false" title="${L('點一下可以改名稱', 'Click to rename')}"><button class="fdel" title="${L('刪除這個欄位', 'Remove this field')}">−</button></div><input class="inp" type="text">`;
      const li = w.querySelector('.flabel'), vi = w.querySelector('.inp');
      li.value = f.label != null ? f.label : (FLD_DEF()[f.id] || '');
      li.onchange = () => { f.label = li.value.trim() || FLD_DEF()[f.id] || L('自訂', 'Custom'); li.value = f.label; saveState(); paintEls(); };
      if (f.id === 'session') { vi.id = 'ttf-pt'; vi.value = state.pt == null ? '' : state.pt; vi.placeholder = 'PT1'; vi.oninput = () => { state.pt = vi.value.trim(); detSes = null; saveState(); updFmtPrev(); }; }
      else if (f.id === 'date') { vi.id = 'ttf-date'; vi.value = dateVal; vi.placeholder = '1027'; vi.oninput = () => { dateVal = vi.value; updFmtPrev(); }; }
      else { vi.value = f.v || ''; vi.oninput = () => { f.v = vi.value; saveState(); updFmtPrev(); }; }
      w.querySelector('.fdel').onclick = () => { state.fields.splice(i, 1); for (let k = state.nameEls.length - 1; k >= 0; k--) if (state.nameEls[k] && state.nameEls[k].t === 'f' && state.nameEls[k].id === f.id) dropEl(k); saveState(); paintFields(); paintEls(); updFmtPrev(); };
      box.appendChild(w);
    });
    const q = document.createElement('div'); q.className = 'field fld';
    q.innerHTML = `<div class="fl"><span class="flabel fixed">${L('預設數量', 'Default qty')}</span></div><input class="inp" type="text" inputmode="numeric" id="ttf-qty" placeholder="500">`;
    const qi = q.querySelector('input'); qi.value = state.qty;
    qi.onchange = () => { let v = qi.value.trim(); if (v === '') v = '500'; if (!/^\d+$/.test(v) || +v < 1) { qi.value = state.qty; return; } qi.value = v; state.qty = v; saveState(); };   // 留空＝回到預設 500
    box.appendChild(q);
    const add = document.createElement('div'); add.className = 'addwrap';
    add.innerHTML = `<button class="btn ghost addbtn" title="${L('增加欄位', 'Add a field')}">＋</button>`;
    add.firstChild.onclick = (e) => {
      e.stopPropagation();
      const items = [];
      if (!hasField('session')) items.push([FLD_DEF().session, () => addField({ id: 'session' })]);
      if (!hasField('date')) items.push([FLD_DEF().date, () => addField({ id: 'date' })]);
      items.push([L('自訂欄位', 'Custom field'), () => addField({ id: 'c' + Date.now().toString(36), label: L('自訂', 'Custom'), v: '' })]);
      popMenu(add.firstChild, items);
    };
    box.appendChild(add);
  }
  function addField(f) {
    state.fields.push(f);
    state.nameEls.push({ t: 'text', v: ' - ' }, { t: 'f', id: f.id });
    saveState(); paintFields(); paintEls(); updFmtPrev();
  }
  let dragI = null;
  // 移除一個元素時，順便把它旁邊的分隔文字一起拿掉（優先拿前面那個），避免留下孤單的「 - 」
  function dropEl(i) {
    const els = state.nameEls, e = els[i]; if (!e) return;
    if (e.t === 'text') { els.splice(i, 1); return; }
    if (i > 0 && els[i - 1].t === 'text') { els.splice(i - 1, 2); return; }
    if (els[i + 1] && els[i + 1].t === 'text') { els.splice(i, 2); return; }
    els.splice(i, 1);
  }
  function paintEls() {
    const box = $('ttf-els'); if (!box) return;
    box.innerHTML = '';
    const els = state.nameEls;
    const redo = () => { saveState(); paintEls(); updFmtPrev(); };
    const labelOf = (e) => (e.t === 'name' ? L('商品名', 'Name') : e.t === 'f' ? ((state.fields.find((f) => f.id === e.id) || {}).label || FLD_DEF()[e.id] || '?') : '「' + e.v.replace(/ /g, '␣') + '」');
    els.forEach((e, i) => {
      const c = document.createElement('span'); c.className = 'chip2 ' + e.t; c.draggable = true;
      c.innerHTML = '<span class="cl"></span><button class="cx" title="' + L('移除', 'Remove') + '">×</button>';
      c.querySelector('.cl').textContent = labelOf(e);
      c.querySelector('.cx').onclick = (ev) => { ev.stopPropagation(); dropEl(i); redo(); };
      if (e.t === 'text') c.querySelector('.cl').onclick = () => { const v = prompt(L('文字（可以有空格、符號）', 'Text (spaces and symbols allowed)'), e.v); if (v == null) return; if (v === '') els.splice(i, 1); else e.v = v; redo(); };
      c.ondragstart = (ev) => { dragI = i; ev.dataTransfer.effectAllowed = 'move'; try { ev.dataTransfer.setData('text/plain', String(i)); } catch (x) { /* 空 */ } c.classList.add('drag'); };
      c.ondragend = () => { c.classList.remove('drag'); box.querySelectorAll('.over').forEach((x) => x.classList.remove('over')); };
      c.ondragover = (ev) => { ev.preventDefault(); c.classList.add('over'); };
      c.ondragleave = () => c.classList.remove('over');
      c.ondrop = (ev) => { ev.preventDefault(); ev.stopPropagation(); if (dragI == null || dragI === i) return; const [m] = els.splice(dragI, 1); els.splice(i, 0, m); dragI = null; redo(); };
      box.appendChild(c);
    });
    box.ondragover = (ev) => ev.preventDefault();
    box.ondrop = (ev) => { ev.preventDefault(); if (dragI == null) return; const [m] = els.splice(dragI, 1); els.push(m); dragI = null; redo(); };
    const add = document.createElement('span'); add.className = 'addwrap';
    add.innerHTML = `<button class="btn ghost addbtn" title="${L('增加元素', 'Add element')}">＋</button>`;
    add.firstChild.onclick = (e) => {
      e.stopPropagation();
      const items = [];
      if (!els.some((x) => x.t === 'name')) items.push([L('商品名', 'Name'), () => { els.push({ t: 'name' }); redo(); }]);
      for (const f of state.fields) if (!els.some((x) => x.t === 'f' && x.id === f.id)) items.push([f.label != null ? f.label : FLD_DEF()[f.id], () => { els.push({ t: 'f', id: f.id }); redo(); }]);
      for (const sep of [' - ', ' ', '_', '#']) items.push(['「' + sep.replace(/ /g, '␣') + '」', () => { els.push({ t: 'text', v: sep }); redo(); }]);
      items.push([L('自訂文字…', 'Custom text…'), () => { const v = prompt(L('文字（可以有空格、符號）', 'Text (spaces and symbols allowed)'), ''); if (v) { els.push({ t: 'text', v }); redo(); } }]);
      items.push([L('還原預設', 'Reset to default'), () => { state.nameEls = tplToEls(NAMETPL_DEF); redo(); }]);
      popMenu(add.firstChild, items);
    };
    box.appendChild(add);
  }
  function updFmtPrev() {
    const el = $('ttf-fmtprev'); if (!el) return;
    const it = state.lib.find((x) => x.sel) || state.lib[0];
    el.textContent = L('預覽：', 'Preview: ') + applyTpl(it ? it.name : '(Shoes) item Shown on Screen - No Cancellation');
    { const m = $('ttf-fmtsum'); if (m) m.textContent = el.textContent.replace(/^[^:：]{0,6}[:：]\s*/, ''); }
  }
  function renderPick() {
    const box = $('ttf-pick');
    if (!box) return;
    box.innerHTML = state.lib.length ? '' : `<div class="empty">${L('商品庫是空的，到「商品庫」新增或匯入', 'The library is empty — add or import products in “Library”')}</div>`;
    const q = norm($('ttf-q').value);
    state.lib.forEach((it) => {
      if (q && !norm(it.name + ' ' + it.cat).includes(q)) return;
      const lab = document.createElement('label');
      lab.className = 'row';
      lab.innerHTML = `<input class="chk" type="checkbox" ${it.sel ? 'checked' : ''}><div class="txt"><div class="nm" title="${escapeHtml(baseName(it.name))}">${escapeHtml(baseName(it.name))}</div><div class="meta">${it.cat ? escapeHtml(lastSeg(it.cat)) + ' · ' : ''}${escapeHtml(it.weight)} lb${it.qty ? ' · ×' + escapeHtml(it.qty) : ''}</div></div>${it.img ? '<span class="tag t-muted">🖼</span>' : ''}${it.battery ? '<span class="tag t-info">🔋</span>' : ''}${it.cat ? '' : `<span class="tag t-warn">${L('沒類目', 'No cat.')}</span>`}`;
      lab.querySelector('input').onchange = (e) => { it.sel = e.target.checked; saveState(); updSel(); };
      box.appendChild(lab);
    });
    updSel();
    updFmtPrev();
  }
  function updSel() {
    updFmtPrev();
    $('ttf-selcount').textContent = state.lib.length ? L(`已選 ${state.lib.filter((x) => x.sel).length} / ${state.lib.length}`, `${state.lib.filter((x) => x.sel).length} / ${state.lib.length} selected`) : '';
  }

  function formHtml(it) {
    return `
      <div class="form">
        <label>${L('名稱', 'Name')}</label><input class="inp" type="text" data-f="name" value="${escapeHtml(baseName(it.name || ''))}" placeholder="(Heater) item Shown on Screen - No Cancellation">
        <span></span><span class="hint" style="margin:0">${L('場次和日期會自動加在後面，例如 … - PT1 - 1027', 'Session and date are added automatically, e.g. … - PT1 - 1027')}</span>
        <label>${L('類目', 'Category')}</label><div class="acwrap"><input class="inp" type="text" data-f="cat" autocomplete="off" value="${escapeHtml(it.cat || '')}" placeholder="${cats.paths.length ? L('輸入關鍵字，從清單選', 'Type a keyword, pick from the list') : L('完整路徑最準（可先讀取類目庫）', 'Full path is best (read the category list first)')}"><div class="ac"></div></div>
        <label>${L('數量', 'Quantity')}</label><input class="inp" type="text" inputmode="numeric" data-f="qty" value="${escapeHtml(it.qty || '')}" placeholder="${L('留空＝用「今天上架」的預設數量', 'Blank = use the default qty on “Today”')}">
        <label>${L('重量 lb', 'Weight lb')}</label><input class="inp" type="text" data-f="weight" value="${escapeHtml(it.weight || '')}" placeholder="1.5">
        <label>${L('圖片', 'Image')}</label><div><div class="gallery fpick" data-img="${escapeHtml(it.img || '')}"></div></div>
        <label>${L('電池', 'Battery')}</label><label class="switch" style="margin:0;color:var(--ink)"><input type="checkbox" data-b="battery" ${it.battery ? 'checked' : ''}>${L('含鋰電池（裝在產品內）', 'Contains lithium-ion battery (installed)')}</label>
        ${(() => { const o = aucParts(it.auc), g = aucGlobal(); return `<label>${L('拍賣', 'Auction')}</label><div class="aucrow"><input class="inp" type="text" inputmode="decimal" data-au="bid" value="${escapeHtml(o.bid)}" placeholder="$${escapeHtml(g.bid)}" title="${L('起拍價，留空＝用預設', 'Starting bid, blank = default')}"><select class="inp" data-au="dur" title="${L('時長', 'Duration')}">${aucOpts(AUC_DUR, o.dur, (v) => v + 's', L('預設', 'Default'))}</select><select class="inp" data-au="fmt" title="${L('競標方式', 'Format')}">${aucOpts(AUC_FMT, o.fmt, fmtOpt, L('預設方式', 'Default format'))}</select></div>`; })()}
        <label>H · W · L</label><div class="dims"><input class="inp" type="text" data-f="h" placeholder="H" value="${escapeHtml(it.h || '')}"><input class="inp" type="text" data-f="w" placeholder="W" value="${escapeHtml(it.w || '')}"><input class="inp" type="text" data-f="l" placeholder="L" value="${escapeHtml(it.l || '')}"></div>
      </div>
      <div style="margin-top:10px;display:flex;align-items:center;gap:6px">
        <button class="btn primary" data-a="save" style="height:30px">${L('保存', 'Save')}</button>
        <button class="btn ghost" data-a="cancel" style="height:30px">${L('取消', 'Cancel')}</button>
        <span class="err"></span>
      </div>`;
  }

  // 類目輸入框的自動完成
  function attachCatAC(d) {
    const inp = d.querySelector('input[data-f=cat]');
    const ac = d.querySelector('.ac');
    if (!inp || !ac) return;
    let hl = -1, items = [];
    const hi = (p, q) => {
      const segs = p.split(' - ');
      const last = segs.pop();
      const mark = (t) => { let r = escapeHtml(t); for (const w of norm(q).split(' ').filter(Boolean)) r = r.replace(new RegExp('(' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'ig'), '<b>$1</b>'); return r; };
      return `${mark(last)}<div class="path" style="padding:0;border:0">${mark(segs.join(' › '))}</div>`;
    };
    const show = () => {
      const q = inp.value;
      if (!cats.paths.length) { ac.classList.remove('on'); return; }
      items = q.trim().length >= 2 ? searchCats(q) : [];
      hl = -1;
      if (!q.trim() || q.includes(' - ') && catSet.has(norm(q))) { ac.classList.remove('on'); return; }
      ac.innerHTML = items.length ? items.map((p, i) => `<div data-i="${i}">${hi(p, q)}</div>`).join('') : `<div class="none">${L('沒有符合的類目', 'No matching category')}</div>`;
      ac.classList.add('on');
      ac.querySelectorAll('[data-i]').forEach((el) => el.addEventListener('mousedown', (e) => { e.preventDefault(); pick(+el.dataset.i); }));
    };
    const pick = (i) => { if (!items[i]) return; inp.value = items[i]; ac.classList.remove('on'); };
    const mark = () => ac.querySelectorAll('[data-i]').forEach((el, i) => { el.classList.toggle('hl', i === hl); if (i === hl) el.scrollIntoView({ block: 'nearest' }); });
    inp.addEventListener('input', show);
    inp.addEventListener('focus', show);
    inp.addEventListener('blur', () => setTimeout(() => ac.classList.remove('on'), 120));
    inp.addEventListener('keydown', (e) => {
      if (!ac.classList.contains('on') || !items.length) return;
      if (e.key === 'ArrowDown') { e.preventDefault(); hl = Math.min(items.length - 1, hl + 1); mark(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); hl = Math.max(0, hl - 1); mark(); }
      else if (e.key === 'Enter') { e.preventDefault(); pick(hl < 0 ? 0 : hl); }
      else if (e.key === 'Escape') ac.classList.remove('on');
    });
  }

  function readForm(d) {
    const v = {};
    d.querySelectorAll('input[data-f]').forEach((i) => (v[i.dataset.f] = i.value.trim()));
    const b = d.querySelector('input[data-b=battery]'); v.battery = !!(b && b.checked);
    const fp = d.querySelector('.fpick'); v.img = fp ? fp.dataset.img || '' : '';
    { const g = (k) => { const e = d.querySelector(`[data-au=${k}]`); return e ? e.value.trim() : ''; }, bid = g('bid').replace(/^\$/, ''), a = [bid, g('dur'), g('fmt')]; if (bid && (!/^\d+(\.\d{1,2})?$/.test(bid) || !(+bid > 0))) return L('起拍價要填大於 0 的數字，或留空', 'Starting bid must be above 0, or blank'); v.auc = a.some(Boolean) ? a.join('|') : ''; }
    if (!v.name) return L('請填名稱', 'Please enter a name');
    for (const k of ['weight', 'h', 'w', 'l']) if (!(parseFloat(v[k]) > 0)) return L('重量和長寬高要填正數', 'Weight and dimensions must be positive numbers');
    if (v.qty && !/^\d+$/.test(v.qty)) return L('數量要填整數，或留空', 'Quantity must be a whole number, or blank');
    if (v.qty && +v.qty < 1) return L('數量至少 1', 'Quantity must be at least 1');
    v.name = toTpl(v.name);
    return v;
  }

  function renderLib() {
    renderPick();
    renderGallery();
    const bki = $('ttf-bkinfo'); if (bki) bki.textContent = L(`${state.lib.length} 個商品 · ${state.imgs.length} 張圖片 · ${cats.paths.length} 個類目`, `${state.lib.length} products · ${state.imgs.length} images · ${cats.paths.length} categories`);
    const box = $('ttf-lib');
    if (!box) return;
    box.innerHTML = '';
    if (editing === 'new') {
      const d = document.createElement('div');
      d.className = 'item edit';
      d.innerHTML = `<div class="nm" style="margin-bottom:4px">${L('新增商品', 'New product')}</div>` + formHtml({});
      attachCatAC(d); renderFormPicker(d);
      d.querySelector('[data-a=save]').onclick = () => {
        const v = readForm(d);
        if (typeof v === 'string') { d.querySelector('.err').textContent = v; return; }
        if (state.lib.some((x) => norm(x.name) === norm(v.name))) { d.querySelector('.err').textContent = L('已有同名商品', 'A product with this name already exists'); return; }
        state.lib.unshift({ id: uid(), sel: true, ...v, mt: Date.now() });
        editing = null; saveState(); renderLib();
        alertMsg(L('已保存，並在「今天上架」裡勾選了', 'Saved and selected in “Today”'));
        libChanged();
      };
      d.querySelector('[data-a=cancel]').onclick = () => { editing = null; renderLib(); };
      box.appendChild(d);
      setTimeout(() => d.querySelector('input').focus(), 0);
    }
    if (!state.lib.length && editing !== 'new') box.innerHTML = `<div class="empty">${L('還沒有商品，按上面「新增商品」', 'No products yet — press “Add product” above')}</div>`;
    const lq = norm($('ttf-lq').value);
    state.lib.forEach((it, k) => {
      if (!it.id) it.id = uid();
      if (lq && editing !== it.id && !norm(it.name + ' ' + it.cat).includes(lq)) return;
      const d = document.createElement('div');
      d.className = 'item';
      if (editing === it.id) {
        d.classList.add('edit');
        d.innerHTML = formHtml(it);
        attachCatAC(d); renderFormPicker(d);
        d.querySelector('[data-a=save]').onclick = () => {
          const v = readForm(d);
          if (typeof v === 'string') { d.querySelector('.err').textContent = v; return; }
          if (libKey(it.name) !== libKey(v.name)) { libGone(it); delete it.sv; delete it.sg; } // 改了名：伺服器上舊名字的那個也要拿掉
          Object.assign(it, v, { mt: Date.now() });
          editing = null; saveState(); renderLib();
          alertMsg(L('已保存', 'Saved'));
          libChanged();
        };
        d.querySelector('[data-a=cancel]').onclick = () => { editing = null; renderLib(); };
      } else {
        d.innerHTML = `
          <div class="top">
            ${it.img && state.imgs.some((x) => x.id === it.img) ? '<span class="mini" data-thumb="' + it.img + '"></span>' : ''}
            <div class="txt grow"><div class="nm" title="${escapeHtml(baseName(it.name))}">${escapeHtml(baseName(it.name))}</div></div>
            <div class="acts">
              <button data-a="up" title="${L('上移', 'Move up')}">↑</button><button data-a="down" title="${L('下移', 'Move down')}">↓</button>
              <button data-a="edit">${L('編輯', 'Edit')}</button><button data-a="dup" title="${L('複製這個商品，再修改內容', 'Duplicate this product, then edit it')}">${L('複製', 'Copy')}</button><button data-a="del" class="del">${L('刪除', 'Delete')}</button>
            </div>
          </div>
          <div class="meta" title="${escapeHtml(it.cat || '')}">${it.cat ? escapeHtml(it.cat) + (cats.paths.length && !catSet.has(norm(resolveCat(it.cat))) ? ` <span class="tag t-warn">${L('不在類目庫', 'Not in list')}</span>` : '') : `<span class="tag t-warn">${L('沒有類目', 'No category')}</span>`}</div>
          <div class="meta">${escapeHtml(it.weight)} lb · H${escapeHtml(it.h)} × W${escapeHtml(it.w)} × L${escapeHtml(it.l)}${it.qty ? ' · ' + L('數量', 'Qty') + ' ' + escapeHtml(it.qty) : ''}${it.auc ? ' · ' + escapeHtml(aucNote(it.auc)) : ''}${it.battery ? ` · <span class="tag t-info">🔋 ${L('含電池', 'Battery')}</span>` : ''}</div>`;
        const mt = d.querySelector('[data-thumb]');
        if (mt) imgURL(mt.dataset.thumb).then((u) => { if (u) mt.style.backgroundImage = `url("${u}")`; });
        d.querySelector('[data-a=edit]').onclick = () => { editing = it.id; renderLib(); };
        d.querySelector('[data-a=dup]').onclick = () => {
          // 複製：同樣的內容放在原商品下面，名字加 Copy（TikTok 名稱不收中文）（已有就編號），然後直接打開編輯讓你修改
          const cp = JSON.parse(JSON.stringify(it)); cp.id = uid(); cp.sel = true; cp.mt = Date.now(); delete cp.sv; delete cp.sg;
          const base = baseName(it.name).replace(/\s*(副本|副本\s*\d+|copy|copy\s*\d+)\s*$/i, '').trim() || baseName(it.name);
          const mk = (n) => toTpl(base + ' Copy' + (n > 1 ? ' ' + n : ''));
          let i = 1;
          while (state.lib.some((x) => norm(x.name) === norm(mk(i)))) i++;
          const nm = mk(i);
          cp.name = nm;
          state.lib.splice(k + 1, 0, cp);
          editing = cp.id; saveState(); renderLib();
          setTimeout(() => { const e = $('ttf-lib') && $('ttf-lib').querySelector('.item.edit'); if (e && e.scrollIntoView) e.scrollIntoView({ block: 'nearest' }); }, 0);
        };
        const del = d.querySelector('[data-a=del]');
        del.onclick = () => {
          if (teamOn()) { // 有同步：刪除會影響所有電腦，先說清楚
            const w = document.createElement('div'); w.className = 'msg err'; w.innerHTML = `<b>${L('所有電腦都會刪除', 'This deletes it on every computer')}</b><div>${L('確定刪除「', 'Delete “') + escapeHtml(baseName(it.name)) + L('」？其他電腦也會跟著刪掉。', '”? The other computers will remove it too.')}</div><div class="btnrow"><button class="btn ghost" data-y style="color:var(--err)">${L('確認刪除', 'Delete')}</button><button class="btn ghost" data-n>${L('取消', 'Cancel')}</button></div>`;
            d.innerHTML = ''; d.appendChild(w);
            w.querySelector('[data-n]').onclick = () => renderLib();
            w.querySelector('[data-y]').onclick = () => { state.lib = state.lib.filter((x) => x !== it); libGone(it); saveState(); renderLib(); libChanged(); };
          }
          else if (del.classList.contains('confirm')) { state.lib.splice(k, 1); saveState(); renderLib(); }
          else { del.classList.add('confirm'); del.textContent = L('確認刪除', 'Confirm'); setTimeout(() => { del.classList.remove('confirm'); del.textContent = L('刪除', 'Delete'); }, 3000); }
        };
        d.querySelector('[data-a=up]').onclick = () => { if (k > 0) { [state.lib[k - 1], state.lib[k]] = [state.lib[k], state.lib[k - 1]]; saveState(); renderLib(); } };
        d.querySelector('[data-a=down]').onclick = () => { if (k < state.lib.length - 1) { [state.lib[k + 1], state.lib[k]] = [state.lib[k], state.lib[k + 1]]; saveState(); renderLib(); } };
      }
      box.appendChild(d);
    });
  }

  function showView() {
    const setup = !state.rows.length || showSetup;
    $('view-setup').classList.toggle('hide', !setup);
    $('view-run').classList.toggle('hide', setup);
  }
  function setRunning(on, isAll) {
    const rb = $('ttf-run');
    ['ttf-go', 'ttf-skip', 'ttf-back', 'ttf-edit', 'ttf-lang'].forEach((id) => ($(id).disabled = on));
    if (on && isAll) { rb.disabled = false; rb.className = 'btn stop block big'; rb.textContent = L('■ 停止（做完這一個就停）', '■ Stop (after the current one)'); }
    else if (on) { rb.disabled = true; }
    else render();
  }

  /* ---- 位置：以「左下角」為錨點，展開時向上長 ---- */
  function place(x, b) {
    const w = host.offsetWidth || 372, h = host.offsetHeight || 60;
    x = Math.max(8, Math.min(window.innerWidth - w - 8, x));
    b = Math.max(8, Math.min(window.innerHeight - 56, b));
    host.style.left = x + 'px'; host.style.bottom = b + 'px'; host.style.top = 'auto';
    return { x, b };
  }
  function keepInView() { // 展開後如果頂部超出螢幕，往下挪
    const r = host.getBoundingClientRect();
    if (r.top < 8 && state.pos) { state.pos = place(state.pos.x, Math.max(8, state.pos.b - (8 - r.top))); saveState(); }
  }
  function setMin(v) {
    $('card').classList.toggle('min', v);
    $('ttf-min').textContent = v ? '+' : '–';
    state.min = v; saveState();
    if (!v) setTimeout(keepInView, 380);
  }

  /* ================= 評論大窗：把聊天區搬到另一個窗口（大字、分顏色） ================= */
  state.feed = Object.assign({ fs: 26, onlyWin: false, sys: true, host: '', theme: 'dark', mute: '', newTop: true }, state.feed || {});
  const fset = state.feed;
  const feed = { win: null, items: [], seen: new WeakMap(), iv: null, obs: null, timer: null, kind: '', stick: true };
  // 過濾留言：每行一句，留言包含這句就不顯示（不分大小寫、忽略標點和空格）
  const muteNorm = (t) => String(t || '').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');
  const muteList = () => String(fset.mute || '').split('\n').map(muteNorm).filter((x) => x.length >= 4);
  function isMuted(msg) { const m = muteNorm(msg); return !!m && muteList().some((k) => m.includes(k)); }
  const FEED_MAX = 400; // 畫面上最多幾條
  const FEED_KEEP = 3000; // 記住幾條（給點名字看歷史）
  // 同一個客人永遠同一個顏色
  function nameHue(n) { const s = strictKey(n); let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) % 360; }
  const nameColor = (n) => (fset.theme === 'light' ? `hsl(${nameHue(n)},75%,36%)` : `hsl(${nameHue(n)},85%,68%)`);
  // 畫面下方的拍賣卡片（進行中 / 已得標 / 無人出價）
  function readAuctionCard() {
    const keys = xp("//*[contains(normalize-space(text()),'won!') or contains(normalize-space(text()),'is winning!') or contains(normalize-space(text()),'No bids')]").filter((e) => !inPanel(e) && visible(e));
    for (const w of keys) {
      let card = w;
      for (let i = 0; i < 8 && card; i++) { card = card.parentElement; const t = card && card.innerText || ''; if (/#\d+/.test(t) && /bids?:|no bids/i.test(t)) break; }
      if (!card) continue;
      const t = card.innerText || '';
      const m = t.match(/#(\d+)\s+([^\n]+)/); if (!m) continue;
      const price = (t.match(/bids?:\s*\$?\s*([\d.,]+)/i) || [])[1] || '';
      const line = t.split('\n').map((x) => x.trim()).find((x) => /(won!|is winning!)\s*$/i.test(x)) || '';
      const status = /won!\s*$/i.test(line) ? 'won' : /is winning!\s*$/i.test(line) ? 'winning' : 'none';
      let who = winnerOnly(line);
      if (!who && status !== 'none') { const pe = w.parentElement; who = winnerOnly(pe ? pe.innerText : ''); }
      if (/no bids/i.test(who)) who = '';
      return { no: m[1], listing: fullListing(m[2].trim()), price, who: cleanName(who), status };
    }
    return null;
  }
  // 這個客人最近得標的編號（直播檢測的記錄 + 評論窗自己看到的 won! 卡片）
  const feedWins = [];
  function winsOf(name) {
    const k = strictKey(name), out = [];
    const recent = Date.now() - 30 * 60000;
    for (const o of [...live.orders, ...feedWins]) if (o.at >= recent && (strictKey(o.winner) === k || sameName(o.winner, name)) && !out.includes(o.no)) out.push(o.no);
    return out.slice(-3);
  }
  const isHostName = (n) => !!fset.host && strictKey(n) === strictKey(fset.host);
  function feedPush(it) {
    const sig = it.kind + '|' + strictKey(it.name) + '|' + it.msg;
    const tail = feed.items.slice(-150);
    // 看畫面：清單重新顯示舊留言時不重複。網路資料：每條有編號，只擋掉剛從畫面讀過的同一條
    if (it.wire ? tail.some((x) => x.sig === sig && !x.wire && Math.abs(it.t - x.t) < 60000) : tail.some((x) => x.sig === sig && it.t - x.t < (it.atEnd ? 8000 : 10 * 60000))) return false;
    it.sig = sig; feed.items.push(it);
    if (feed.items.length > FEED_KEEP) feed.items.splice(0, feed.items.length - FEED_KEEP);
    return true;
  }
  /* ---- 評論記錄：按「日期 + 場次」保存 7 天（IndexedDB），可下載成 CSV ---- */
  const LOG_DAYS = 7;
  let logDb = null, logBusy = false, logTimer = null;
  const logCache = new Map(), logDirty = new Set(), logPending = [];
  const logOpen = () => (logDb ? Promise.resolve(logDb) : new Promise((res) => {
    try { const r = indexedDB.open('ttfill_logs', 1); r.onupgradeneeded = () => r.result.createObjectStore('log', { keyPath: 'key' }); r.onsuccess = () => { logDb = r.result; res(logDb); }; r.onerror = () => res(null); } catch (e) { res(null); }
  }));
  const logTx = async (mode, fn) => {
    const db = await logOpen(); if (!db) return null;
    return new Promise((res) => { try { const tx = db.transaction('log', mode); const rq = fn(tx.objectStore('log')); tx.oncomplete = () => res(rq ? rq.result : true); tx.onerror = tx.onabort = () => res(null); } catch (e) { res(null); } });
  };
  const ymd = (t) => { const d = new Date(t); return d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0'); };
  /* 場次以 listing 名稱結尾的「- PT4 - 1207」為準（小助手的「場次」欄位忘了改也不會記錯）；手動改場次欄位時以欄位為準 */
  const SES_RE = /-\s*(PT\s*\d+)[A-Za-z]*\s*-\s*(\d{3,4})\s*$/i;
  let detSes = null;
  const detNote = (listing, t) => {
    const m = SES_RE.exec(String(listing || '').trim()); if (!m) return;
    const d = new Date(t || Date.now()); if (m[2].padStart(4, '0') !== String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0')) return;
    if (!detSes || (t || 0) >= detSes.t) detSes = { pt: m[1].replace(/\s+/g, '').toUpperCase(), t: t || Date.now() };
  };
  const logPt = () => (detSes && Date.now() - detSes.t < 12 * 36e5 ? detSes.pt : ptLabel()) || '-';
  const logKey = (t) => ymd(t) + '|' + logPt();
  async function logEntry(key, t) {
    let e = logCache.get(key); if (e) return e;
    e = await logTx('readonly', (st) => st.get(key));
    if (!e) { const [d, ses] = key.split('|'); e = { key, date: d, session: ses, rows: [], at: t }; }
    logCache.set(key, e); return e;
  }
  async function logPump() {
    if (logBusy) return; logBusy = true;
    try {
      while (logPending.length) {
        const r = logPending.shift(), key = logKey(r.t), e = await logEntry(key, r.t);
        const row = [r.t, r.k, r.n, r.m, r.no, r.h];
        if (!r.wr && e.rows.slice(-200).some((x) => x[1] === row[1] && x[2] === row[2] && x[3] === row[3] && Math.abs(x[0] - row[0]) < 600000)) continue;
        e.rows.push(row); e.at = Date.now(); logDirty.add(key);
      }
      for (const key of [...logDirty]) { logDirty.delete(key); await logTx('readwrite', (st) => st.put(logCache.get(key))); }
    } catch (e) { LOG('log save fail', e); } finally { logBusy = false; }
  }
  function logFlush() { // 評論窗每秒呼叫：把新出現的評論 / 付款 / 得標寫進記錄（付費功能）
    if (!isPro()) return;
    for (const w of feedWins) if (!w.lg && w.listing) detNote(w.listing, w.at); // 先從得標的 listing 認出場次，再寫評論
    for (const it of feed.items.slice(-300)) { if (it.lg) continue; it.lg = 1; logPending.push({ t: it.t, k: it.kind, n: it.name, m: it.msg, no: it.no || '', h: it.host ? 1 : 0, wr: !!it.wire }); }
    for (const w of feedWins) { if (w.lg) continue; w.lg = 1; logPending.push({ t: w.at, k: 'w', n: w.winner, m: (w.listing || '') + (w.price ? '  ' + w.price : ''), no: w.no, h: 0, wr: false }); }
    if (logPending.length) logPump();
  }
  async function logPrune() {
    const db = await logOpen(); if (!db) return;
    try { const tx = db.transaction('log', 'readwrite'), cut = Date.now() - LOG_DAYS * 864e5; tx.objectStore('log').openCursor().onsuccess = (ev) => { const c = ev.target.result; if (!c) return; if ((c.value.at || 0) < cut) c.delete(); c.continue(); }; } catch (e) { /* 空 */ }
  }
  async function logList() { await logPump(); const a = (await logTx('readonly', (st) => st.getAll())) || []; return a.sort((x, y) => (y.date + y.at).localeCompare(x.date + x.at)); }
  function logCsv(e) {
    const K = { c: L('評論', 'Comment'), s: L('付款', 'Paid'), f: L('付款失敗', 'Payment failed'), w: L('得標', 'Won') };
    const esc = (v) => { v = String(v == null ? '' : v); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; };
    const lines = [[L('時間', 'Time'), L('類型', 'Type'), L('客人', 'Customer'), L('內容', 'Message'), L('訂單號', 'Order no.'), L('主播', 'Host')].map(esc).join(',')];
    for (const r of e.rows) lines.push([new Date(r[0]).toLocaleString('sv'), K[r[1]] || r[1], r[2], r[3], r[4], r[5] ? L('是', 'Yes') : ''].map(esc).join(','));
    return '﻿' + lines.join('\r\n');
  }
  const logFile = (e) => 'TikTokLive_' + e.date.slice(4) + '_' + String(e.session).replace(/[^\w一-鿿-]+/g, '_') + '.csv'; // 例：TikTokLive_1124_PT2.csv
  function logSave(e, doc) {
    const a = doc.createElement('a'); a.href = URL.createObjectURL(new Blob([logCsv(e)], { type: 'text/csv;charset=utf-8' })); a.download = logFile(e);
    doc.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  // 一鍵下載「目前場次」的記錄；回傳要顯示的提示文字
  async function logDownloadNow(doc) {
    if (!isPro()) return proLock();
    logFlush(); await logPump();
    const key = logKey(Date.now()), e = logCache.get(key) || await logTx('readonly', (st) => st.get(key));
    if (!e || !e.rows.length) return L('這個場次還沒有記錄（要在直播控制台頁面開著，評論才會被自動記下來）', 'No records for this session yet (comments are recorded automatically while the LIVE console page is open)');
    logSave(e, doc);
    return L('已下載 ', 'Downloaded ') + logFile(e) + L(`（${e.rows.length} 條）`, ` (${e.rows.length} rows)`);
  }
  // ===== LiveStock 對接（需要密碼才會出現）=====
  // 小助手只負責「送出」：把場次記錄（評論＋得標＋付款）用 postMessage 交給你自己的 LiveStock 網頁。
  // 兩邊互不修改對方的資料：這裡不會讀取 LiveStock，LiveStock 也不會改動小助手的記錄，配對在 LiveStock 那邊做。
  const TEAM_HASH = '2c107391e1920b0e00a32ddcac475f184be8395928c9d1ebf9a968a878aa2c06';
  const teamOn = () => state.teamTok === TEAM_HASH;
  let teamWin = null, teamLastT = 0, teamBusy = false, teamKey = '';
  const teamIso = (d) => (/^\d{8}$/.test(d) ? d.slice(0, 4) + '-' + d.slice(4, 6) + '-' + d.slice(6) : d);
  const teamNorm = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9\u3400-\u9fff]/g, '');
  // 用 LiveStock 自己的場次記錄核對「日期＋場次」：同一天、名稱結尾或包含場次標籤（例：TK PT1 ↔ PT1）
  function teamCheck(e, sessions) {
    if (!Array.isArray(sessions) || !sessions.length) return { unknown: true };
    const day = sessions.filter((s) => s.date === teamIso(e.date)), l = teamNorm(e.session), noLabel = !l || e.session === '-';
    const hit = noLabel ? day : day.filter((s) => teamNorm(s.name).endsWith(l)).concat(day.filter((s) => !teamNorm(s.name).endsWith(l) && teamNorm(s.name).includes(l)));
    return { ok: hit.length > 0, matched: hit[0] && hit[0].name, day: day.map((s) => s.name) };
  }
  async function teamUnlock(pw) {
    try {
      const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('ttf-team:' + String(pw || '').trim()));
      const hex = [...new Uint8Array(h)].map((x) => x.toString(16).padStart(2, '0')).join('');
      if (hex !== TEAM_HASH) return false;
      state.teamTok = hex; saveState(); return true;
    } catch (e) { return false; }
  }
  const teamOrigin = () => {
    let u = state.teamUrl;
    if (!u) {
      u = prompt(L('LiveStock 網址（例如 https://xxx.netlify.app）', 'LiveStock URL (e.g. https://xxx.netlify.app)')); if (!u) return '';
      u = u.trim(); if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
      try { u = new URL(u).origin; } catch (e) { return ''; }
      state.teamUrl = u; saveState();
    }
    return u;
  };
  async function teamEntry() {
    logFlush(); await logPump();
    const key = logKey(Date.now());
    return logCache.get(key) || await logTx('readonly', (st) => st.get(key));
  }
  const teamPayload = (e, rows, manual) => ({ type: 'ttf-sync', v: 1, key: e.key, date: e.date, label: e.session, rows, manual: !!manual }); // manual：按鈕上傳才讓 LiveStock 彈出指定場次／產品的視窗
  // 手動上傳（需要在按鈕點擊中呼叫，才不會被瀏覽器擋彈出視窗）
  async function teamUpload(e, msgEl) {
    const say = (t) => { if (msgEl) { msgEl.textContent = t; msgEl.className = 'msg'; } };
    try {
      if (!teamOn()) return say(L('請先輸入密碼解鎖', 'Unlock first'));
      const origin = teamOrigin(); if (!origin) return say(L('已取消', 'Cancelled'));
      if (!e || !e.rows || !e.rows.length) return say(L('這個場次還沒有記錄', 'No records for this session yet'));
      const w = window.open(origin + '/#ttf-sync', 'ttf_livestock');
      if (!w) return say(L('瀏覽器擋了彈出視窗，請允許後再按一次', 'Popup blocked — allow popups and try again'));
      say(L('連接 LiveStock…（如果它要登入，請先登入）', 'Connecting to LiveStock… (log in there if asked)'));
      const payload = teamPayload(e, e.rows, true);
      await new Promise((res) => {
        let sent = false, tries = 0;
        const fin = (t, ok) => { clearInterval(iv); window.removeEventListener('message', on); say(t); if (ok) { teamWin = w; teamKey = e.key; teamLastT = Math.max(0, ...e.rows.map((r) => r[0])); } res(); };
        const on = (ev) => {
          if (ev.origin !== origin || !ev.data) return;
          if (ev.data.type === 'ttf-ready' && !sent) {
            const chk = teamCheck(e, ev.data.sessions);
            if (!chk.unknown && !chk.ok && !confirm(L(`LiveStock 裡沒有「${teamIso(e.date)} · ${e.session}」這個場次。\n${chk.day.length ? '這天的場次有：' + chk.day.join('、') : '這天完全沒有場次'}\n\n仍要上傳嗎？`, `LiveStock has no session "${teamIso(e.date)} · ${e.session}".\n${chk.day.length ? 'Sessions that day: ' + chk.day.join(', ') : 'No sessions that day'}\n\nUpload anyway?`))) return fin(L('已取消上傳（日期／場次對不上 LiveStock）', 'Cancelled (date/session does not match LiveStock)'));
            sent = true; say(chk.unknown ? L('上傳中…（LiveStock 還沒載入場次，沒法核對）', 'Uploading… (LiveStock sessions not loaded, cannot verify)') : chk.ok ? L(`核對通過：${chk.matched}。上傳中…`, `Verified: ${chk.matched}. Uploading…`) : L('上傳中…', 'Uploading…')); w.postMessage(payload, origin);
          }
          else if (ev.data.type === 'ttf-ack') fin(ev.data.ok ? (ev.data.session ? L(`已上傳到 LiveStock「${ev.data.session}」（${ev.data.rows} 條，得標 ${ev.data.wins} 筆）`, `Uploaded to LiveStock "${ev.data.session}" (${ev.data.rows} rows, ${ev.data.wins} wins)`) : L(`已上傳到 LiveStock（${ev.data.rows} 條，得標 ${ev.data.wins} 筆）。還沒指定場次，請到 LiveStock 的視窗選擇`, `Uploaded to LiveStock (${ev.data.rows} rows, ${ev.data.wins} wins). No session assigned yet — choose one in the LiveStock window`)) : L('LiveStock 回報失敗：', 'LiveStock reported an error: ') + (ev.data.err || ''), ev.data.ok);
        };
        window.addEventListener('message', on);
        const iv = setInterval(() => {
          if (w.closed) return fin(L('LiveStock 視窗被關掉了', 'The LiveStock window was closed'));
          if (++tries > 100) return fin(L('等太久了，LiveStock 沒有回應（有登入嗎？網址對嗎？）', 'Timed out — no response from LiveStock (logged in? correct URL?)'));
          if (!sent) { try { w.postMessage({ type: 'ttf-hello' }, origin); } catch (x) { /* ignore */ } }
        }, 600);
      });
    } catch (x) { say(L('上傳失敗：', 'Upload failed: ') + ((x && x.message) || x)); }
  }
  // 自動同步：LiveStock 視窗（用過一次手動上傳後保持開著）開著時，每 30 秒只送出新增的記錄
  setInterval(async () => {
    try {
      if (teamBusy || !teamOn() || !state.teamSync || !teamWin || teamWin.closed || !isPro()) return;
      teamBusy = true;
      const e = await teamEntry(); if (!e || e.key !== teamKey) return; // 日期或場次變了就不自動送，要手動上傳並重新核對
      const rows = e.rows.filter((r) => r[0] > teamLastT); if (!rows.length) return;
      teamWin.postMessage(teamPayload(e, rows), state.teamUrl);
      teamLastT = Math.max(...rows.map((r) => r[0]));
    } catch (x) { LOG('LiveStock 同步', x); } finally { teamBusy = false; }
  }, 30000);
  function teamRow(row, e) {
    if (!teamOn()) return;
    const b = document.createElement('button'); b.className = 'btn dark'; b.textContent = '⬆ LiveStock';
    b.title = L('上傳這個場次的評論、得標、付款到 LiveStock', 'Upload this session\'s chat, wins and payments to LiveStock');
    b.onclick = () => teamUpload(e, $('ttf-livemsg'));
    row.insertBefore(b, row.querySelectorAll('button')[1] || null);
  }

  /* ===== 商品庫同步（內部功能；經獨立的小頁面 listing-sync.html 存到伺服器，和 LiveStock 的評論上傳無關）=====
     規則：一台新增、修改、刪除 → 存到伺服器，其他電腦同步時跟著改。一樣的不動。
     每個商品記住上次同步時的伺服器版本（sv）和內容（sg），所以分得出是哪一邊改過；兩邊都改過（或第一次同步就不一樣）才列出來讓人選。
     刪除在伺服器留一個記號（名稱＋時間），其他電腦看到就刪；刪除之後才新增的同名商品不受影響。圖片用內容的指紋（SHA-256）比對，同一張只存一次。 */
  const libKey = (name) => norm(baseName(String(name || '')));
  function libGone(it) { // 刪除或改名：記下來，下次同步告訴伺服器。從沒上過伺服器的新商品不用記
    if (!teamOn() || (it.mt && !it.sv)) return;
    (state.libDel ||= {})[libKey(it.name)] = { n: it.name, t: Date.now() };
  }
  const libBump = () => { try { localStorage.setItem('ttf_libv', String(Date.now())); } catch (e) { /* 空 */ } }; // 通知其他直播間分頁重讀商品庫
  // 新增 / 修改 / 刪除之後：馬上存到伺服器（在按鈕點擊裡呼叫，才不會被擋彈出視窗）
  function libChanged() { if (teamOn()) { state.libDirty = 1; saveState(); } libBump(); if (!teamOn()) return; if (syncBusy) syncAgain = true; else libSync(null); }
  const LIB_F0 = ['cat', 'qty', 'weight', 'h', 'w', 'l', 'battery'];
  let aucCap = false; // 後台元件 / 同步頁是舊版時不認得拍賣設定：那時就不比對、也不覆蓋它
  const libF = () => (aucCap ? [...LIB_F0, 'auc'] : LIB_F0);
  const LIB_N = () => ({ cat: L('類目', 'Category'), qty: L('數量', 'Qty'), weight: L('重量', 'Weight'), h: 'H', w: 'W', l: 'L', battery: L('電池', 'Battery'), img: L('圖片', 'Image'), auc: L('拍賣設定', 'Auction settings') });
  const libVal = (f, v) => (f === 'battery' ? !!v : f === 'cat' ? norm(v) : v == null || String(v).trim() === '' ? '' : Number.isFinite(+v) ? +v : String(v).trim());
  const libShow = (f, v) => (f === 'auc' ? aucNote(v) || L('預設', 'Default') : f === 'battery' ? (v ? L('有', 'Yes') : L('沒有', 'No')) : f === 'cat' ? (lastSeg(v) || '—') : String(v || '—'));
  const hexOf = (buf) => [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join('');
  const libSig = (a) => JSON.stringify([...LIB_F0.map((f) => libVal(f, a[f])), a.sha || '', ...(aucCap && a.auc ? [String(a.auc)] : [])]);
  function syncPlan(local, remote, tomb, del) { // Map(key → {…內容, sha})；tomb：伺服器的刪除記號；del：這台刪掉、還沒告訴伺服器的
    const p = { same: [], up: [], push: [], pull: [], down: [], fillUp: [], fillDown: [], rm: [], del: [], diff: [] };
    for (const [k, a] of local) {
      const b = remote.get(k), it = a.it;
      if (!b) { if ((tomb.get(k) || 0) > (it.mt || 0)) p.rm.push(k); else p.up.push(k); continue; }
      if (libSig(a) === libSig(b)) { p.same.push(k); continue; }
      const f = libF().filter((x) => libVal(x, a[x]) !== libVal(x, b[x])); if ((a.sha || '') !== (b.sha || '')) f.push('img');
      const mineCh = it.sv && libSig(a) !== it.sg, srvCh = it.sv && b.rev !== it.sv;
      if (mineCh && !srvCh) p.push.push(k); else if (srvCh && !mineCh) p.pull.push(k);
      else if (!it.sv && f.length === 1 && f[0] === 'img' && !(a.sha && b.sha)) (a.sha ? p.fillUp : p.fillDown).push(k);
      else p.diff.push({ k, f });
    }
    for (const [k, b] of remote) if (!local.has(k)) { if (del[k] && del[k].t > (b.mt || 0)) p.del.push(k); else p.down.push(k); }
    for (const k in del) if (!local.has(k) && !remote.has(k)) p.del.push(k);
    return p;
  }
  let syncBusy = false, syncAgain = false, diffN = 0;
  const libOrigin = () => {
    if (state.libUrl || state.teamUrl) return state.libUrl || state.teamUrl;
    let u = prompt(L('同步伺服器網址（你的 Netlify 網址，例如 https://xxx.netlify.app）。這台只需填一次', 'Sync server URL (your Netlify URL, e.g. https://xxx.netlify.app). Only once on this computer')); if (!u) return '';
    u = u.trim(); if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
    try { u = new URL(u).origin; } catch (e) { return ''; }
    state.libUrl = u; saveState(); return u;
  };
  // 後台同步元件（tiktok-live-sync.user.js，獨立的小腳本）：裝了而且登入過就完全不用視窗
  const BG_URL = 'https://raw.githubusercontent.com/bunnyle/tiktok-templisting-autoupload/main/tiktok-live-sync.user.js';
  const bg = { on: false, ok: false, user: '' }, bgWait = new Map();
  window.addEventListener('message', (ev) => {
    const d = ev.data; if (ev.origin !== location.origin || !d || typeof d !== 'object') return;
    if (d.type === 'ttfbg-state') { bg.on = true; bg.v = parseFloat(d.v) || 0; bg.ok = !!d.ok; bg.user = String(d.user || ''); try { paintBg(); } catch (e) { /* 面板還沒好 */ } }
    else if (d.type === 'ttf-lib-re' && bgWait.has(d.rid)) { const h = bgWait.get(d.rid); bgWait.delete(d.rid); if (d.ok) h.ok(d); else h.no(new Error(d.err || 'error')); }
  });
  const bgAsk = (op, data) => new Promise((ok, no) => {
    const rid = uid() + uid(), t = setTimeout(() => { bgWait.delete(rid); no(new Error(L('伺服器沒有回應，可能斷線了。再按一次會接著補', 'The server did not respond — press again to continue'))); }, 120000);
    bgWait.set(rid, { ok: (d) => { clearTimeout(t); ok(d); }, no: (e) => { clearTimeout(t); no(e); } });
    window.postMessage({ ...data, type: 'ttfbg-ask', op, rid }, location.origin);
  });
  const bgHello = () => window.postMessage({ type: 'ttfbg-hello' }, location.origin);
  const BG_NEED = 1.3; // 需要的後台元件版本
  const bgStep = () => (!bg.on ? 'install' : bg.v < BG_NEED ? 'update' : !bg.ok ? 'login' : '');
  // 一個按鈕帶你做下一步：安裝 → 重新整理 → 登入
  function bgBox() {
    const k = bgStep(); if (!k) return `<span class="tag t-ok">${L('後台自動同步中', 'Background sync on')}</span> <span class="meta">${escapeHtml(bg.user)}</span>`;
    const link = (t) => `<a class="btn primary block" style="text-decoration:none;text-align:center" href="${BG_URL}" target="_blank" rel="noopener">${t}</a>`;
    const note = (t) => `<div class="meta" style="white-space:normal;margin-top:6px">${t}</div>`;
    if (k === 'login') return `<button class="btn primary block" data-bglogin>${L('登入後台同步', 'Log in to background sync')}</button>` + note(L('元件已安裝。登入一次就會記住，會短暫出現一個小視窗。', 'Installed. Log in once; a small window appears briefly.'));
    return link(k === 'update' ? L('⬆ 更新後台同步元件', '⬆ Update background sync') : L('⬇ 安裝後台同步元件', '⬇ Install background sync'))
      + note(L('會打開 Tampermonkey 的頁面，按「安裝」。完成後重新整理這個 TikTok 頁面才生效；', 'Opens the Tampermonkey page — press Install, then reload this TikTok page; ') + `<b>${L('直播中請先不要重新整理。', 'do not reload during a LIVE.')}</b>`);
  }
  function bgFill(el) { el.innerHTML = bgBox(); const b = el.querySelector('[data-bglogin]'); if (b) b.onclick = () => libSync(null); }
  const paintBg = () => paintBoard(); // 後台同步的狀態都放在「直播檢測」的直播總覽裡
  /* ===== 直播總覽（內部功能）：GMV、件數、訂單由伺服器直接向 TikTok 官方 API 讀；這裡只補 API 沒有的 PT 名稱和在看人數（每 2 分鐘一次） =====
     用 TikTok 的 Room ID 分辨直播間。幾台電腦開同一間：由其中一台上傳，它停了才由另一台接手，所以不會重複計算。只傳數字，不傳客人名字。 */
  const numOf = (t) => { const m = String(t || '').replace(/,/g, '').match(/([\d.]+)\s*([KMB])?/i); return m && Number.isFinite(+m[1]) ? +m[1] * ({ k: 1e3, m: 1e6, b: 1e9 }[(m[2] || '').toLowerCase()] || 1) : null; };
  function statOf(re) { // LIVE analytics：標題下面那一行的數字
    for (const e of leafText(document.body, re)) {
      let b = e;
      for (let i = 0; i < 4 && b; i++, b = b.parentElement) {
        const ls = (b.innerText || '').split('\n').map((x) => x.trim()).filter(Boolean), k = ls.findIndex((x) => re.test(x));
        if (k >= 0 && ls[k + 1]) { if (/^\$?\s*[\d.,]+\s*[KMB]?\s*%?s?$/i.test(ls[k + 1])) return numOf(ls[k + 1]); break; }
      }
    }
    return null;
  }
  // 場次名稱：看畫面上 listing 名稱結尾的「PT3 - 1228」（最多的那個），沒有才用小助手的場次欄位
  function boardPt(start) {
    const ok = [ymd(start).slice(4), ymd(Date.now()).slice(4)], n = {};
    for (const e of leafText(document.body, SES_RE)) { const m = SES_RE.exec(e.textContent.trim()); if (m && ok.includes(m[2].padStart(4, '0'))) { const k = m[1].replace(/\s+/g, '').toUpperCase(); n[k] = (n[k] || 0) + 1; } }
    const b = Object.entries(n).sort((x, y) => y[1] - x[1])[0]; return b ? b[0] : logPt();
  }
  const board = { id: '', src: '', start: 0, next: 0, msg: '', cls: '', hoverAt: 0, busy: false };
  function liveClock() { // 上方的直播時長 02:22:10
    const e = leafText(document.body, /^\d{1,3}:\d{2}:\d{2}$/).find((x) => x.getBoundingClientRect().top < 160); if (!e) return null;
    const [h, m, sec] = e.textContent.trim().split(':').map(Number); return { e, ms: ((h * 60 + m) * 60 + sec) * 1000 };
  }
  const tipRoom = () => { const e = xp("//*[contains(text(),'Room ID')]").find((x) => !inPanel(x)); if (!e) return ''; let b = e; for (let i = 0; i < 3 && b; i++, b = b.parentElement) { const m = /Room ID:?\s*(\d{15,21})/.exec(b.textContent || ''); if (m) return m[1]; } return ''; };
  // 右上角「LIVE dashboard」的連結裡就有 Room ID
  function dashLink() {
    for (const a of document.querySelectorAll('a[href*="room_id="]')) { if (inPanel(a)) continue; try { const u = new URL(a.href, location.href), id = u.searchParams.get('room_id'); if (u.origin === location.origin && u.pathname.startsWith('/workbench/live/') && /^\d{15,21}$/.test(id || '')) return { id, href: u.href }; } catch (e) { /* 空 */ } }
    return null;
  }
  async function findRoom(ck) {
    const t = (dashLink() || {}).id || tipRoom(); if (t) { board.id = t; board.src = 'tip'; return; }
    if (board.id) return;
    const n = window.__ttNet && window.__ttNet.room; if (n) { board.id = n; board.src = 'net'; return; }
    if (Date.now() - board.hoverAt < 10 * 60000) return; // 讀不到才用這個方法：像滑鼠移上去一樣，讓 TikTok 顯示 Room ID 再收起來
    board.hoverAt = Date.now();
    const fire = (types) => { for (let e = ck.e, i = 0; e && i < 3; i++, e = e.parentElement) for (const x of types) e.dispatchEvent(new MouseEvent(x, { bubbles: x !== 'mouseenter' && x !== 'mouseleave', view: window })); };
    fire(['mouseover', 'mouseenter', 'mousemove']);
    const id = await waitFor(() => tipRoom() || null, 1500, 150); fire(['mouseout', 'mouseleave']);
    if (id) { board.id = id; board.src = 'tip'; }
  }
  /* 後台讀 LIVE dashboard（同一個網站，所以不用打開分頁）：每隔一段時間（可以自己選）在看不見的框裡載入一次，讀完馬上移除，大約 10–45 秒。
     保護：sandbox 不准它帶走直播頁面、不准開視窗或彈出提示；影片一律靜音並暫停。連續兩次讀不到就停用，不會一直重試。 */
  const dashEvery = () => (state.boardEvery >= 3 ? state.boardEvery : 10); // 分鐘
  const dash = { next: 0, bad: 0, busy: false, data: null, room: '', at: 0, msg: '' };
  const secOf = (t) => { const m = /^(?:(\d+)\s*h\w*\s*)?(?:(\d+)\s*m\w*\s*)?(?:(\d+(?:\.\d+)?)\s*s\w*)?/i.exec(String(t).trim()); return m && (m[1] || m[2] || m[3]) ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : null; };
  function dashParse(doc) {
    const after = (re) => { // 標題旁邊的數字；TikTok 會把「17」和「.28K」分成兩個元素，所以用整格的文字
      const w = doc.createTreeWalker(doc.body, 4); let n;
      while ((n = w.nextNode())) {
        const lb = n.nodeValue.trim(); if (!re.test(lb)) continue;
        for (let i = 0, b = n.parentElement; i < 4 && b; i++, b = b.parentElement) { const x = (b.textContent || '').trim(), k = x.indexOf(lb), rest = k < 0 ? '' : x.slice(k + lb.length).trim(); if (rest) { if (/^\$?\s*\d/.test(rest)) return rest; break; } }
      }
      return '';
    };
    const val = (re) => { const m = /^\$?\s*(\d[\d,]*(?:\.\d+)?\s*[KMB]?)(?![\d.])/i.exec(after(re)); return m ? numOf(m[1]) : null; };
    const o = { imp: val(/^Impressions$/i), views: val(/^Views$/i), gpm: val(/^Show GPM$/i), cmt: val(/^Comment rate$/i), fol: val(/^Follow rate$/i), avgv: secOf(after(/^Avg\. viewing duration per view$/i)) };
    const auc = val(/^Auction$/), buy = val(/^Buy now$/); if (auc != null && buy != null) o.gmv = Math.round((auc + buy) * 100) / 100;
    const ls = (doc.body.innerText || '').split('\n').map((x) => x.trim()).filter(Boolean), k = ls.findIndex((x) => /^Duration\b/.test(x)); if (k > 0 && /^[\w.]{2,30}$/.test(ls[k - 1])) o.acct = ls[k - 1];
    return o;
  }
  async function dashRead(room) {
    dash.busy = true; paintBoard(); let f, iv;
    try {
      f = document.createElement('iframe');
      f.setAttribute('sandbox', 'allow-scripts allow-same-origin'); f.setAttribute('allow', "autoplay 'none'; camera 'none'; microphone 'none'; fullscreen 'none'");
      f.setAttribute('aria-hidden', 'true'); f.tabIndex = -1; f.inert = true;
      f.style.cssText = 'position:fixed;left:0;top:0;width:1440px;height:900px;border:0;opacity:0;pointer-events:none;z-index:-2147483647';
      const lk = dashLink(); f.src = lk && lk.id === room ? lk.href : location.origin + '/workbench/live/overview?room_id=' + room + '&region=us';
      const quiet = () => { try { f.contentDocument.querySelectorAll('video,audio').forEach((v) => { v.muted = true; v.volume = 0; if (!v.paused) v.pause(); }); } catch (e) { /* 還沒好 */ } };
      document.body.appendChild(f); iv = setInterval(quiet, 150);
      let got = null, info = '';
      for (const t0 = Date.now(); Date.now() - t0 < 45000;) {
        await sleep(800); let d = null; try { d = f.contentDocument; } catch (e) { throw new Error(L('TikTok 不允許在後台讀取', 'TikTok does not allow reading it in the background')); }
        if (!d) { info = L('TikTok 不允許在後台打開這個頁面', 'TikTok does not allow this page in the background'); continue; }
        if (!d.body) continue; const o = dashParse(d); info = L('頁面打開了，但找不到數字', 'The page opened but the numbers were not found') + `（${String(d.title || '-').slice(0, 40)}，${(d.body.innerText || '').length} ${L('字', 'chars')}）`;
        if (o.imp != null && o.views != null) { if (got && got.imp === o.imp && got.views === o.views) { got = o; break; } got = o; } // 連續兩次一樣才算載入好
      }
      if (!got) throw new Error(info || L('頁面沒有載入', 'The page did not load'));
      dash.data = got; dash.room = room; dash.at = Date.now(); dash.bad = 0; dash.msg = ''; board.next = 0; // 馬上把新數字送出去
    } catch (e) { dash.bad++; dash.msg = (e && e.message) || String(e); LOG('LIVE dashboard', e); }
    finally { clearInterval(iv); if (f) { try { f.src = 'about:blank'; } catch (e) { /* 空 */ } f.remove(); } dash.busy = false; paintBoard(); }
  }
  function dashMaybe(room) {
    if (!state.boardFull || dash.busy || busy || dash.bad >= 2 || Date.now() < dash.next) return;
    dash.next = Date.now() + dashEvery() * 60000; dashRead(room);
  }
  if (!state.board764) { state.board764 = 1; if (state.boardFull) state.boardFull = false; saveState(); } // 7.64：總覽改用官方 API，後台讀 dashboard 預設關閉一次；想要的話可以再打開
  const boardUp = () => state.boardUp !== false;
  function boardSay(t, c) { board.msg = t; board.cls = c || ''; paintBoard(); }
  function paintBoard() {
    const el = $('ttf-board'); if (!el) return; el.classList.toggle('hide', !teamOn()); if (!teamOn()) return;
    const o = state.libUrl || state.teamUrl || '', ready = !bgStep(), hm = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const st = !state.boardFull ? '' : dash.busy ? L('讀取中，大約 10–45 秒…', 'Reading, about 10–45 s…') : dash.bad >= 2 ? L('讀不到，已停止自動讀取：', 'Automatic reading stopped: ') + dash.msg : dash.msg ? L('上次讀不到：', 'Last try failed: ') + dash.msg : dash.at ? L('最後讀取 ', 'Last read ') + hm(dash.at) : L('等直播開始', 'Waiting for a LIVE');
    const h = `<div class="top"><div class="grow"><div class="nm">${L('LiveStock 直播資料', 'LiveStock live data')}</div><div class="meta" style="white-space:normal">${escapeHtml(!boardUp() ? L('沒有上傳 PT 名稱和在看人數', 'Not sending session name and viewers') : board.msg || L('等直播開始', 'Waiting for a LIVE'))}</div></div>${o ? `<a class="btn dark" style="text-decoration:none" target="_blank" rel="noopener" href="${escapeHtml(o)}/live-board.html">${L('直播間數據', 'LIVE rooms')}</a>` : ''}</div><div data-bg style="margin-top:8px"></div>${ready ? `
      <label class="meta" style="display:flex;gap:7px;align-items:flex-start;margin-top:10px;white-space:normal;cursor:pointer"><input type="checkbox" data-up ${boardUp() ? 'checked' : ''} style="margin:2px 0 0"><span>${L('上傳 PT 名稱和在看人數（GMV 和訂單由 TikTok API 讀取，不用上傳）', 'Send session name and viewers (GMV and orders come from the TikTok API)')}</span></label>
      ${boardUp() ? `<details class="fold" data-dash ${dash.open ? 'open' : ''} style="margin-top:8px"><summary>${L('選用：曝光、觀看、GPM', 'Optional: impressions, views, GPM')}${state.boardFull ? ' · ' + L('已開啟', 'on') : ''}</summary>
      <label class="meta" style="display:flex;gap:7px;align-items:center;margin-top:10px;white-space:normal;cursor:pointer"><input type="checkbox" data-full ${state.boardFull ? 'checked' : ''} style="margin:0"><span>${L('在後台讀 LIVE dashboard（曝光、觀看、GPM）', 'Read the LIVE dashboard in the background (impressions, views, GPM)')}</span></label>
      ${state.boardFull ? `<div class="btnrow" style="align-items:center"><select class="inp" data-every style="flex:1" title="${L('多久讀一次', 'How often')}">${[3, 5, 10, 15, 30, 60].map((n) => `<option value="${n}" ${n === dashEvery() ? 'selected' : ''}>${L(`每 ${n} 分鐘`, `Every ${n} min`)}</option>`).join('')}</select><button class="btn ghost" data-now ${dash.busy ? 'disabled' : ''}>${L('立即讀取', 'Read now')}</button></div><div class="meta" style="white-space:normal;margin-top:5px">${escapeHtml(st)}</div>` : ''}</details>` : ''}` : ''}`;
    if (el.__h === h) return; const f = el.getRootNode().activeElement; if (f && f.matches && f.matches('[data-every]') && el.contains(f)) return; // 正在選時間就先不重畫
    el.__h = h; el.innerHTML = h; bgFill(el.querySelector('[data-bg]'));
    const q = (x) => el.querySelector(x);
    if (q('[data-up]')) q('[data-up]').onchange = (e) => { state.boardUp = e.target.checked; board.next = 0; board.msg = ''; saveState(); paintBoard(); };
    if (q('[data-dash]')) q('[data-dash]').ontoggle = (e) => { dash.open = e.target.open; };
    if (q('[data-full]')) q('[data-full]').onchange = (e) => { state.boardFull = e.target.checked; dash.bad = 0; dash.next = 0; dash.msg = ''; saveState(); paintBoard(); };
    if (q('[data-every]')) q('[data-every]').onchange = (e) => { state.boardEvery = +e.target.value; dash.next = dash.at ? dash.at + dashEvery() * 60000 : 0; saveState(); e.target.blur(); paintBoard(); };
    if (q('[data-now]')) q('[data-now]').onclick = async () => {
      if (dash.busy) return; dash.bad = 0; dash.msg = '';
      if (busy) { dash.msg = L('正在上架，等上架完再讀', 'Uploading listings — try again after it finishes'); return paintBoard(); }
      if (!board.id) { board.next = 0; board.hoverAt = 0; await boardTick(); }
      if (!board.id) { dash.msg = L('還沒找到直播間（要在直播中的頁面）', 'No LIVE room found (open the LIVE console while LIVE)'); return paintBoard(); }
      dash.next = Date.now() + dashEvery() * 60000; dashRead(board.id);
    };
  }
  async function boardTick() {
    if (!teamOn() || !boardUp() || board.busy || Date.now() < board.next) return;
    if (!bg.ok || bg.v < 1.2) { board.next = Date.now() + 15000; return boardSay(L('完成下面這一步就會開始上傳', 'Finish the step below to start uploading')); }
    board.busy = true;
    try {
      board.next = Date.now() + 120000;
      const ck = liveClock(); if (!ck) { board.id = ''; board.start = 0; if (window.__ttNet) window.__ttNet.room = ''; board.next = Date.now() + 20000; return boardSay(L('等直播開始', 'Waiting for a LIVE')); }
      const start = Date.now() - ck.ms;
      if (board.start && start - board.start > 120000) { board.id = ''; board.hoverAt = 0; dash.data = null; dash.next = 0; dash.bad = 0; if (window.__ttNet) window.__ttNet.room = ''; } // 換了一場直播
      board.start = start;
      await findRoom(ck);
      if (!board.id) { board.next = Date.now() + 20000; return boardSay(L('讀不到 Room ID：請把滑鼠移到上方的直播時間一下', 'Room ID not found — hover over the LIVE timer at the top')); }
      const gmv = statOf(/^(attributed\s+)?gmv$/i); if (gmv == null) return boardSay(L('讀不到 GMV：請在畫面上顯示 LIVE analytics', 'GMV not found — show LIVE analytics on this page'));
      try { const k = 'ttf_board_' + board.id, l = JSON.parse(localStorage.getItem(k) || '{}'); if (l.t && l.p !== pageId && Date.now() - l.t < 200000) return boardSay(L('這台電腦的另一個分頁正在上傳', 'Another tab on this computer is uploading')); localStorage.setItem(k, JSON.stringify({ t: Date.now(), p: pageId })); } catch (e) { /* 空 */ }
      const n = (x) => (x == null ? undefined : x);
      const dd = state.boardFull && dash.data && dash.room === board.id ? dash.data : {};
      // 直播頁面超過 $1,000 只顯示 $2.34K；dashboard 的數字較準時用它（兩個要相差不到 1% 才相信）
      const g2 = dd.gmv > gmv && dd.gmv - gmv <= Math.max(10, gmv * 0.01) ? dd.gmv : gmv;
      const re = await bgAsk('room', { ...dd, id: board.id, day: ymd(start), label: board.pt = boardPt(start), start, gmv: g2, items: n(statOf(/^(attributed\s+)?items sold$/i)), viewers: n(statOf(/^current viewers$/i)), clicks: n(statOf(/^product clicks$/i)), ttr: n(statOf(/^tap-through rate$/i)), avgv: n(statOf(/^avg\. viewing duration$/i)) });
      if (re.role === 'follow') { board.next = Date.now() + 120000; boardSay(L(`另一台電腦正在上傳這個直播間（…${board.id.slice(-4)}）`, `Another computer is uploading this room (…${board.id.slice(-4)})`)); }
      else { dashMaybe(board.id); { const vw = statOf(/^current viewers$/i); boardSay(`${board.pt} · ${vw == null ? '' : L('在看', 'watching') + ' ' + vw + ' · '}…${board.id.slice(-4)} · ${L('已更新', 'updated')} ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`); } }
    } catch (e) { LOG('直播總覽', e); boardSay(L('上傳失敗，會自動再試：', 'Upload failed, will retry: ') + ((e && e.message) || e)); }
    finally { board.busy = false; }
  }
  const pageId = Math.random().toString(36).slice(2);
  setInterval(() => { try { boardTick(); } catch (e) { LOG('直播總覽', e); } }, 5000);

  // 每 2 分鐘問一次伺服器「有沒有變動」（只讀一筆）；有變動才真的同步。同一台電腦只有一個分頁會做；上架中或正在編輯時不做
  let bgNext = 0;
  setInterval(async () => {
    try {
      if (!bg.ok || !teamOn() || !state.libAuto || syncBusy || busy || editing) return;
      const now = Date.now(); if (now < bgNext) return;
      let last = 0; try { last = +localStorage.getItem('ttf_libpoll') || 0; } catch (e) { /* 空 */ }
      if (!state.libDirty && now - last < 115000) return;
      try { localStorage.setItem('ttf_libpoll', String(now)); } catch (e) { /* 空 */ }
      bgNext = now + (state.libDirty ? 60000 : 115000);
      if (!state.libDirty) { const p = await bgAsk('peek', {}); if (p.upAt === state.libUpAt) return; }
      if (busy || editing || syncBusy) { bgNext = 0; return; }
      await libSync(null, true);
    } catch (e) { LOG('後台同步', e); }
  }, 10000);
  function libLink(origin, say) { // 打開同步小視窗並等它準備好；回傳 ask(op, data)
    const w = window.open(origin + '/listing-sync.html', 'ttf_libsync', 'popup=yes,width=380,height=420');
    if (!w) throw new Error(L('瀏覽器擋了彈出視窗，請允許後再按一次', 'Popup blocked — allow popups and try again'));
    say(L('連接同步伺服器…', 'Connecting to the sync server…'));
    const wait = new Map(); let onReady = () => {};
    const on = (ev) => {
      if (ev.origin !== origin || !ev.data) return;
      if (ev.data.type === 'ttf-lib-ready') onReady(ev.data);
      else if (ev.data.type === 'ttf-lib-re' && wait.has(ev.data.rid)) { const h = wait.get(ev.data.rid); wait.delete(ev.data.rid); if (ev.data.ok) h.ok(ev.data); else h.no(new Error(ev.data.err || 'error')); }
    };
    window.addEventListener('message', on);
    let iv; const close = () => { clearInterval(iv); window.removeEventListener('message', on); try { w.close(); } catch (e) { /* 空 */ } };
    const up = new Promise((ok, no) => {
      const t0 = Date.now(); let heard = false;
      onReady = (d) => { heard = true; if (d.st === 'ok') ok(d.auc); else if (d.st === 'login') say(L('請在小視窗登入（這台只需一次）', 'Log in in the small window (once per computer)')); else if (d.st === 'err') no(new Error(d.err || 'error')); };
      const tick = () => {
        if (w.closed) return no(new Error(L('同步視窗被關掉了', 'The sync window was closed')));
        const dt = Date.now() - t0;
        if (!heard && dt > 25000) { state.libUrl = ''; saveState(); return no(new Error(L(`打不開 ${origin}/listing-sync.html。請確認最新的檔案已上傳到 Netlify，而且網址正確`, `Could not open ${origin}/listing-sync.html. Make sure the latest files are on Netlify and the URL is right`))); }
        if (dt > 300000) return no(new Error(L('等太久了，請再按一次', 'Timed out — press again')));
        try { w.postMessage({ type: 'ttf-lib-hello' }, origin); } catch (x) { /* 還沒載入 */ }
      };
      iv = setInterval(tick, 500);
    }).finally(() => clearInterval(iv));
    const ask = (op, data) => new Promise((ok, no) => {
      const rid = uid() + uid(), t = setTimeout(() => { wait.delete(rid); no(new Error(L('伺服器沒有回應，可能斷線了。再按一次會接著補', 'The server did not respond — press again to continue'))); }, 90000);
      wait.set(rid, { ok: (d) => { clearTimeout(t); ok(d); }, no: (e) => { clearTimeout(t); no(e); } });
      try { w.postMessage({ type: 'ttf-lib', op, rid, ...data }, origin); } catch (e) { clearTimeout(t); wait.delete(rid); no(e); }
    });
    return { up, ask, close };
  }
  async function libLocal() { // 這台的商品＋圖片指紋
    const m = new Map(), shaOf = new Map(), idOf = new Map();
    for (const im of state.imgs) { const b = await imgGet(im.id).catch(() => null); if (!b) continue; const h = hexOf(await crypto.subtle.digest('SHA-256', await b.arrayBuffer())); shaOf.set(im.id, h); if (!idOf.has(h)) idOf.set(h, im.id); }
    for (const it of state.lib) { const k = libKey(it.name); if (k && !m.has(k)) m.set(k, { it, name: it.name, ...Object.fromEntries(libF().map((f) => [f, it[f]])), sha: shaOf.get(it.img) || '' }); }
    return { m, idOf };
  }
  // pick：null = 正常同步；{ side:'mine'|'db', keys:[…] } = 對「兩邊不同」的商品做選擇
  // auto = 後台自己做的：沒有變動、或暫時連不上時不出聲
  async function libSync(pick, auto) {
    const say = (t, c) => { if (auto && !c) return; for (const i of ['ttf-syncmsg', 'ttf-syncmsg2', 'ttf-libmsg']) { const el = $(i); if (el) { el.textContent = t; el.className = 'msg ' + (c || 'warn'); } } };
    if (syncBusy) return;
    if (busy) return say(L('正在上架，等上架完再同步', 'Uploading listings — sync after it finishes'));
    if (editing) return say(L('先保存或取消正在編輯的商品', 'Save or cancel the product you are editing first'));
    if (!teamOn()) return;
    const useBg = bg.ok, origin = useBg ? '' : libOrigin(); if (!useBg && !origin) return say(L('已取消', 'Cancelled'), 'warn');
    syncBusy = true; let lk; const btns = (v) => ['ttf-sync', 'ttf-sync2'].forEach((i) => { const b = $(i); if (b) b.disabled = v; }); btns(true);
    const c = { down: 0, rm: 0, up: 0, del: 0, iu: 0, id: 0, same: 0 }; let last = null;
    const redraw = () => { if (auto && !(c.down + c.rm)) return; if (editing) renderPick(); else renderLib(); }; // 有人在編輯就不重畫，免得清掉打到一半的字
    try {
      if (useBg) { lk = { ask: bgAsk, close() {} }; aucCap = bg.v >= 1.1; }
      else { if (bg.on) window.postMessage({ type: 'ttfbg-want', origin }, location.origin); lk = libLink(origin, say); aucCap = !!(await lk.up); }
      for (let round = 0; round < 5; round++) {
        syncAgain = false; say(L('比對中…', 'Comparing…'));
        const { m: mine, idOf } = await libLocal(), got = await lk.ask('get', {}); let upAt = got.upAt || 0;
        const remote = new Map(Object.values(got.items || {}).map((v) => [libKey(v.name), { ...v, rev: v.rev || '0' }]));
        const tomb = new Map(Object.values(got.del || {}).map((v) => [libKey(v.n), v.t]));
        const del = state.libDel || {}, p = syncPlan(mine, remote, tomb, del);
        const pk = new Set(pick ? pick.keys : []), chosen = p.diff.filter((d) => pk.has(d.k)).map((d) => d.k), side = pick && pick.side; pick = null;
        const push = [...p.push, ...(side === 'mine' ? chosen : [])], pull = [...p.pull, ...(side === 'db' ? chosen : [])];
        const sent = new Set([...remote.values()].map((v) => v.sha).filter(Boolean));
        const sendImg = async (sha) => {
          if (!sha || sent.has(sha)) return;
          const im = state.imgs.find((x) => x.id === idOf.get(sha)) || {}, b = await imgGet(idOf.get(sha));
          const u = await blobToDataURL(b); say(L(`上傳圖片… ${++c.iu}`, `Uploading images… ${c.iu}`));
          await lk.ask('img-put', { sha, mime: b.type || 'image/jpeg', data: u.slice(u.indexOf(',') + 1), w: im.w || 0, h: im.h || 0, name: String(im.name || '').slice(0, 80) }); sent.add(sha);
        };
        const takeImg = async (sha) => {
          if (!sha) return ''; if (idOf.has(sha)) return idOf.get(sha);
          say(L(`下載圖片… ${++c.id}`, `Downloading images… ${c.id}`));
          const g = await lk.ask('img-get', { sha }), blob = await dataURLToBlob(`data:${g.mime};base64,${g.data}`);
          if (hexOf(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())) !== sha) throw new Error(L('圖片下載不完整，請再同步一次', 'Image download was incomplete — sync again'));
          const id = 'img' + uid(); await imgPut(id, blob); state.imgs.push({ id, name: g.name || 'image.jpg', w: g.w, h: g.h }); idOf.set(sha, id); saveState(); return id;
        };
        const pack = (a) => ({ name: a.name, ...Object.fromEntries(libF().map((f) => [f, f === 'battery' ? !!a[f] : String(a[f] == null ? '' : a[f])])), sha: a.sha || '', mt: (a.it && a.it.mt) || Date.now() });
        const mark = (it, rev, sig) => { it.sv = rev; it.sg = sig; };
        // 1) 這台的新增、修改、刪除 → 伺服器（先圖片後商品，所以伺服器上的商品一定有圖）
        const out = [];
        for (const k of p.up) { await sendImg(mine.get(k).sha); out.push([k, { ...pack(mine.get(k)), was: '' }]); }
        for (const k of push) { await sendImg(mine.get(k).sha); out.push([k, { ...pack(mine.get(k)), was: remote.get(k).rev }]); }
        for (const k of p.fillUp) { await sendImg(mine.get(k).sha); out.push([k, { ...pack(mine.get(k)), was: remote.get(k).rev }]); }
        const dels = p.del.map((k) => ({ ...del[k], was: remote.has(k) ? remote.get(k).rev : '' }));
        if (out.length || dels.length) {
          say(L('存到伺服器…', 'Saving to the server…'));
          const re = await lk.ask('put', { put: out.map((x) => x[1]), del: dels }), rev = new Map((re.revs || []).map(([n, v]) => [libKey(n), v]));
          for (const [k] of out) if (rev.has(k)) { mark(mine.get(k).it, rev.get(k), libSig(mine.get(k))); c.up++; }
          c.del += re.deleted || 0;
          upAt = re.prev === upAt ? re.upAt || 0 : 0; // 比對和寫入之間有別台先寫了：記 0，下次一定重新比對，不會漏看
          if (re.stale) syncAgain = true; // 剛好有另一台同時改了：再比對一次
        }
        for (const k in del) if (mine.has(k) || !remote.has(k) || p.down.includes(k)) delete state.libDel[k]; else if (!syncAgain) delete state.libDel[k];
        saveState();
        // 2) 其他電腦的新增、修改、刪除 → 這台（逐個存，中斷了再按會接著做）
        for (const k of p.down) {
          const v = remote.get(k), id = await takeImg(v.sha); if (state.lib.some((x) => libKey(x.name) === k)) continue;
          const it = { id: uid(), sel: false, name: v.name, mt: v.mt || 1 }; for (const f of libF()) it[f] = v[f]; if (id) it.img = id; mark(it, v.rev, libSig(v));
          state.lib.push(it); c.down++; saveState();
        }
        for (const k of [...pull, ...p.fillDown]) { const it = mine.get(k).it, v = remote.get(k), id = await takeImg(v.sha); for (const f of libF()) it[f] = v[f]; it.img = id; it.mt = v.mt || 1; mark(it, v.rev, libSig(v)); c.down++; saveState(); }
        for (const k of p.rm) { const it = mine.get(k).it; if (editing === it.id) continue; state.lib = state.lib.filter((x) => x !== it); c.rm++; saveState(); }
        for (const k of p.same) mark(mine.get(k).it, remote.get(k).rev, libSig(remote.get(k)));
        c.same = p.same.length; state.libUpAt = upAt; last = { left: p.diff.filter((d) => !chosen.includes(d.k)), mine, remote };
        if (!syncAgain || editing) break;
      }
      state.libDirty = syncAgain ? 1 : 0; state.libAuto = 1; if (!syncAgain) bgNext = 0; delete state.libGone; saveState(); if (!auto || c.up + c.down + c.rm + c.del) libBump(); redraw();
      const n = last.left.length, parts = [], en = [];
      if (c.up) { parts.push(`已存到伺服器 ${c.up} 個`); en.push(`${c.up} saved to the server`); }
      if (c.del) { parts.push(`伺服器刪除 ${c.del} 個`); en.push(`${c.del} deleted on the server`); }
      if (c.down) { parts.push(`這台更新 ${c.down} 個`); en.push(`${c.down} updated here`); }
      if (c.rm) { parts.push(`這台刪除 ${c.rm} 個（其他電腦刪掉的）`); en.push(`${c.rm} removed here (deleted on another computer)`); }
      if (!auto || parts.length || (n && n !== diffN)) say(L((parts.length ? '同步完成：' + parts.join('，') : '同步完成：已經是最新，沒有變動') + (n ? `。有 ${n} 個兩邊不同，請到「商品庫」分頁選` : ''), (en.length ? 'Synced: ' + en.join(', ') : 'Synced: already up to date') + (n ? `. ${n} differ — choose in the Library tab` : '')), n ? 'warn' : 'ok');
      diffN = n; paintDiff(last.left, last.mine, last.remote);
    } catch (e) { LOG('商品庫同步', e); saveState(); libBump(); redraw(); if (!auto || state.libDirty) say(L('同步沒有完成：', 'Sync did not finish: ') + ((e && e.message) || e) + (state.libDirty ? L('。修改已存在這台，但還沒存到伺服器，請再按「同步」', '. Your change is saved here but not on the server yet — press Sync again') : ''), 'err'); }
    finally { if (lk) lk.close(); syncBusy = false; btns(false); }
  }
  function paintDiff(left, mine, remote) {
    const box = $('ttf-syncdiff'); if (!box) return; if (left.length) libPanel('sync', true); // 有要選的就自動展開
    const N = LIB_N(); box.innerHTML = '';
    const bar = (keys, all) => { const d = document.createElement('div'); d.className = 'btnrow'; d.innerHTML = `<button class="btn ghost">${all ? L('全部用這台的', 'Use mine for all') : L('用這台的', 'Use mine')}</button><button class="btn ghost">${all ? L('全部用伺服器的', 'Use server for all') : L('用伺服器的', 'Use server')}</button>`; const [a, b] = d.children; a.onclick = () => libSync({ side: 'mine', keys }); b.onclick = () => libSync({ side: 'db', keys }); return d; };
    if (left.length > 1) box.appendChild(bar(left.map((d) => d.k), true));
    for (const d of left) {
      const a = mine.get(d.k), b = remote.get(d.k), el = document.createElement('div'); el.className = 'syncf';
      el.innerHTML = `<b>${escapeHtml(baseName(a.name))}</b>` + d.f.map((f) => `<div class="meta">${N[f]}${f === 'img' ? L('不同', ' differs') : L('：這台 ', ': mine ') + escapeHtml(libShow(f, a[f])) + L('，伺服器 ', ', server ') + escapeHtml(libShow(f, b[f]))}</div>`).join('');
      el.appendChild(bar([d.k])); box.appendChild(el);
    }
  }
  // 別的分頁同步過：重讀商品庫，否則這個分頁下次存檔會用舊的蓋掉
  window.addEventListener('storage', (e) => {
    if (e.key !== 'ttf_libv') return;
    try { const st = loadState(); if (!Array.isArray(st.lib)) return; const sel = new Set(state.lib.filter((x) => x.sel).map((x) => x.id)); state.lib = st.lib.map((x) => ({ ...x, sel: sel.has(x.id) })); state.imgs = st.imgs || state.imgs; state.libDel = st.libDel; state.libDirty = st.libDirty; if (!editing) renderLib(); } catch (x) { LOG('重讀商品庫', x); }
  });
  function libPanel(k, keep) { // 商品庫上方的小選單：一次只展開一個，再按一次收起
    const m = $('ttf-lmenu'); if (!m) return; const cur = m.querySelector('.on'), was = cur && cur.dataset.p, next = was === k && !keep ? '' : k;
    m.querySelectorAll('button').forEach((b) => { b.classList.toggle('on', b.dataset.p === next); b.setAttribute('aria-expanded', String(b.dataset.p === next)); });
    $('tab-lib').querySelectorAll('[data-panel]').forEach((e) => e.classList.toggle('hide', e.dataset.panel !== next));
  }
  function teamInit() {
    if ($('ttf-lmenu')) $('ttf-lmenu').onclick = (e) => { const b = e.target.closest('button'); if (b) libPanel(b.dataset.p); };
    const syncShow = () => { for (const i of ['ttf-syncrow', 'ttf-sync2']) if ($(i)) $(i).classList.toggle('hide', !teamOn()); for (const i of ['ttf-synclock', 'ttf-synchint']) if ($(i)) $(i).classList.toggle('hide', teamOn()); paintBg(); paintBoard(); bgHello(); };
    syncShow(); for (const i of ['ttf-sync', 'ttf-sync2']) if ($(i)) $(i).onclick = () => libSync(null);
    if (teamOn() && state.libDirty && !syncBusy) for (const i of ['ttf-syncmsg', 'ttf-syncmsg2']) { const el = $(i); if (el) { el.textContent = L('有修改還沒存到伺服器，請按「同步」', 'Some changes are not on the server yet — press Sync'); el.className = 'msg warn'; } }
    if ($('ttf-syncgo')) $('ttf-syncgo').onclick = async () => { const i = $('ttf-syncpw'), ok = await teamUnlock(i.value); i.value = ''; if (ok) { syncShow(); teamInit(); paintLogs(); } else i.placeholder = L('密碼不對', 'Wrong password'); };
    const box = $('ttf-teambox'); if (!box) return;
    const paint = () => {
      if (!teamOn()) {
        box.innerHTML = `<div class="meta" style="margin-top:10px">${L('🔒 內部功能', '🔒 Internal feature')}</div><div class="btnrow"><input class="inp" type="password" id="ttf-teampw" placeholder="${L('密碼', 'Password')}" style="flex:1"><button class="btn ghost" id="ttf-teamgo">${L('解鎖', 'Unlock')}</button></div>`;
        $('ttf-teamgo').onclick = async () => { const ok = await teamUnlock($('ttf-teampw').value); if (ok) { paint(); paintLogs(); syncShow(); } else { $('ttf-teampw').value = ''; $('ttf-teampw').placeholder = L('密碼不對', 'Wrong password'); } };
        return;
      }
      box.innerHTML = `<div class="meta" style="margin-top:10px">${L('LiveStock 對接', 'LiveStock link')} · ${escapeHtml(state.teamUrl || L('尚未設定網址', 'URL not set'))}</div>
        <button class="btn block" id="ttf-teamup">${L('⬆ 上傳目前場次到 LiveStock', '⬆ Upload this session to LiveStock')}</button>
        <label class="field" style="flex-direction:row;gap:8px;align-items:center;margin-top:6px"><input type="checkbox" id="ttf-teamsync"> <span>${L('開著 LiveStock 視窗時，每 30 秒自動同步新記錄', 'Auto-sync new rows every 30 s while the LiveStock window stays open')}</span></label>
        <div class="btnrow"><button class="btn ghost" id="ttf-teamurl">${L('更改網址', 'Change URL')}</button><button class="btn ghost" id="ttf-teamoff">${L('鎖上', 'Lock')}</button></div>`;
      $('ttf-teamsync').checked = !!state.teamSync;
      $('ttf-teamsync').onchange = (ev) => { state.teamSync = ev.target.checked; saveState(); };
      $('ttf-teamup').onclick = async () => teamUpload(await teamEntry(), $('ttf-livemsg'));
      $('ttf-teamurl').onclick = () => { state.teamUrl = ''; saveState(); teamOrigin(); paint(); };
      $('ttf-teamoff').onclick = () => { state.teamTok = ''; state.teamSync = false; saveState(); teamWin = null; paint(); paintLogs(); syncShow(); };
    };
    paint();
  }
  async function paintLogs() {
    const box = $('ttf-loglist'); if (!box) return;
    if (!isPro()) { box.innerHTML = `<div class="meta">${proLock()}</div>`; return; }
    const list = await logList();
    box.innerHTML = list.length ? '' : `<div class="meta">${L('還沒有記錄。直播時評論、付款、得標會自動按「日期 + 場次」保存。', 'Nothing yet. During a LIVE, comments, payments and wins are saved automatically by date + session.')}</div>`;
    for (const e of list) {
      const row = document.createElement('div'); row.className = 'logrow';
      row.innerHTML = `<div class="grow"><b>${e.date.slice(4, 6)}/${e.date.slice(6)} · ${escapeHtml(e.session)}</b><div class="meta">${L(e.rows.length + ' 條', e.rows.length + ' rows')} · ${logFile(e)}</div></div><button class="btn dark">${L('⬇ 下載', '⬇ Download')}</button><button class="btn ghost" title="${L('刪除', 'Delete')}">🗑</button><button class="btn ghost" title="${L('改場次', 'Change session')}">✎</button>`;
      const [dl, del, ren] = row.querySelectorAll('button');
      if (typeof teamRow === 'function') teamRow(row, e);
      dl.onclick = () => logSave(e, document);
      ren.onclick = async () => {
        const nv = (prompt(L('這份記錄屬於哪個場次？（例如 PT4）', 'Which session does this log belong to? (e.g. PT4)'), e.session) || '').trim();
        if (!nv || nv === e.session) return;
        const nk = e.date + '|' + nv, tgt = await logEntry(nk, e.at); // 已經有同名記錄就合併
        tgt.rows = tgt.rows.concat(e.rows).sort((a, b) => a[0] - b[0]); tgt.at = Date.now();
        logCache.delete(e.key); await logTx('readwrite', (st) => { st.delete(e.key); return st.put(tgt); }); paintLogs();
      };
      del.onclick = async () => { if (!confirm(L('刪除這個場次的記錄？', 'Delete this session\'s log?'))) return; logCache.delete(e.key); await logTx('readwrite', (st) => st.delete(e.key)); paintLogs(); };
      box.appendChild(row);
    }
  }
  function feedTick() {
    if (!feed.win || feed.win.closed) { feedStop(); return; }
    try { timed('feed', feedTick2); } catch (e) { tickErr.feed = (e && e.message) || String(e); console.warn('[TTFill] feed', e); }
    timed('feed', feedStatus);
    try { logFlush(); } catch (e) { LOG('logFlush', e); }
  }
  // 窗口頂部的狀態：最後更新時間，TikTok 頁面被遮住時提醒
  function feedStatus() { return inFeedLang(feedStatus0)(); }
  function feedStatus0() {
    const w = feed.win; if (!w || w.closed) return;
    const el = w.document.getElementById('stat'); if (!el) return;
    const comments = chatWire() ? null : (chatLists() || {}).comments;
    let msg = '', cls = 'stat';
    if (document.hidden && !chatWire()) { cls += ' warn'; msg = L('⚠ TikTok 分頁被遮住、最小化或切到別的分頁 — Chrome 會暫停 TikTok 更新留言。請讓 TikTok 視窗露出一部分。', '⚠ The TikTok tab is covered, minimised or in the background — Chrome pauses TikTok’s comment updates. Keep part of the TikTok window visible.'); }
    else if (!comments && !chatWire()) { cls += ' warn'; msg = L('⚠ 找不到評論區（TikTok 頁面是否在直播控制台？）', '⚠ Comment area not found (is the TikTok page on the LIVE console?)'); }
    else if (tickErr.feed) { cls += ' warn'; msg = '⚠ ' + tickErr.feed; }
    else if (feed.src !== 'wire' && wire.frames > 0 && wireAlive()) { cls += ' warn'; msg = L('⚠ 這台電腦的直接讀取收不到留言，已改看畫面讀取（TikTok 聊天區請保持在最新、不要被遮住）', '⚠ Direct feed has no comments on this computer — reading the screen instead (keep TikTok’s chat at the latest and uncovered)'); }
    else if (feed.src !== 'wire' && wire.frames > 0) { cls += ' warn'; msg = L(`⚠ 直接讀取在 ${hhmmss(wire.lastFrame)} 中斷，現在改看畫面（TikTok 聊天區請保持在最新、不要被遮住）`, `⚠ Direct feed dropped at ${hhmmss(wire.lastFrame)} — reading the screen now (keep TikTok’s chat at the latest and uncovered)`) + ' · ' + hhmmss(Date.now()); }
    else cls += ' ok';
    el.className = cls; el.textContent = msg;
    // 右上角：版本號 + 資料來源（綠點 = 直接獲取，紅點 = 看屏幕）
    const sEl = w.document.getElementById('src'), vEl = w.document.getElementById('ver');
    if (vEl && !vEl.textContent) vEl.textContent = 'v' + VER;
    if (sEl && feed.src) {
      const direct = feed.src === 'wire', sig = direct + '|' + fset.lang;
      if (sEl.dataset.sig !== sig) { sEl.dataset.sig = sig; const c = direct ? '#22c55e' : '#ef4444'; sEl.innerHTML = `<i class="dot" style="background:${c}"></i><span style="color:${c}">${direct ? L('直接獲取', 'Direct feed') : L('看屏幕', 'Screen')}</span>`; }
      sEl.title = L('腳本用量 ', 'Script load ') + perfNow().toFixed(1) + '% · ' + hhmmss(Date.now());
    }
  }
  // 頂部拍賣條：進行中的拍賣，出價時名字像老虎機一樣滾動；沒人出價 = No Bidding
  let aucBar = null;
  function feedAucBar() { return inFeedLang(feedAucBar0)(); }
  function feedAucBar0() {
    const w = feed.win; if (!w || w.closed) return;
    const d = w.document, al = d.getElementById('al'); if (!al) return;
    const a = wire.auc, now = Date.now(), alive = wireAlive();
    let kind = 'idle';
    if (alive && a) {
      if (a.state === 'nobid') kind = now - a.endT > 180000 ? 'idle' : 'nob';
      else if (a.state === 'won') kind = now - a.endT > 180000 ? 'idle' : 'live';
      else kind = now - a.t > 15 * 60000 ? 'idle' : (a.bids ? 'live' : 'spin');
    }
    const skel = kind + '|' + fset.lang;
    const nmRows = () => { const out = []; for (let i = feed.items.length - 1; i >= 0 && out.length < 6; i--) { const x = feed.items[i]; if (x.kind === 'c' && !x.host && !out.includes(x.name)) out.push(x.name); } return out; };
    const row = (n) => `<div style="color:${n === '…' ? 'inherit' : nameColor(n)}">${escapeHtml(n)}</div>`;
    if (!aucBar || aucBar.skel !== skel) {
      aucBar = { skel, name: null };
      if (kind === 'idle') al.innerHTML = `<span class="idle">${alive ? L('等待下一個拍賣…', 'Waiting for the next auction…') : L('（直接獲取時才顯示拍賣）', '(Auction bar needs the direct feed)')}</span>`;
      else if (kind === 'nob') al.innerHTML = `<span class="ano" id="ano" style="display:none"></span><span class="nob">No Bidding</span>`;
      else if (kind === 'spin') {
        const names = nmRows(); if (!names.length) names.push('…');
        while (names.length < 8) names.push(...names.slice(0, 8 - names.length), ...(names.length ? [] : ['…']));
        const rows = names.concat(names).map(row).join('');
        al.innerHTML = `<span class="ano" id="ano" style="display:none"></span><span class="reel"><div class="strip spin" style="animation-duration:${Math.max(.3, names.length * .05)}s">${rows}</div></span><span class="acn">${L('競標中…', 'Bidding…')}</span>`;
      } else al.innerHTML = `<span class="ano" id="ano" style="display:none"></span><span class="reel"><div class="strip" id="st"></div></span><span class="apr" id="apr"></span><span class="acn" id="acn"></span><span class="tag sold" id="tg" style="display:none">${L('得標', 'SOLD')}</span>`;
    }
    if (kind === 'idle' || kind === 'spin') return;
    const ano = d.getElementById('ano');
    if (ano) { ano.textContent = a.no ? '#' + a.no : ''; ano.style.display = a.no ? '' : 'none'; }
    if (kind === 'nob') return;
    const st = d.getElementById('st'); if (!st) return;
    d.getElementById('apr').textContent = a.price;
    d.getElementById('acn').textContent = a.state === 'won' ? '' : L(`${a.bids} 次出價`, `${a.bids} bid${a.bids === 1 ? '' : 's'}`);
    d.getElementById('tg').style.display = a.state === 'won' ? '' : 'none';
    if (aucBar.name === a.name) return;
    const prev = aucBar.name; aucBar.name = a.name;
    // 滾動：幾個舊名字快速滑過，停在目前最高出價的人
    const fill = [...a.list.slice(0, -1), ...nmRows()].filter((n, i, arr) => n !== a.name && arr.indexOf(n) === i).slice(0, 5);
    const pool = fill.length ? fill : ['…']; const mid = []; for (let i = 0; i < 16; i++) mid.push(pool[i % pool.length]);
    const rows = [prev || mid[0], ...mid, a.name];
    st.innerHTML = rows.map(row).join('');
    st.style.transition = 'none'; st.style.transform = 'translateY(0)'; st.style.filter = 'blur(2.5px)'; void st.offsetHeight;
    st.style.transition = 'transform 2.2s cubic-bezier(.12,.8,.2,1), filter .5s ease 1.5s'; st.style.transform = `translateY(-${(rows.length - 1) * 1.5}em)`; st.style.filter = 'blur(0px)';
  }
  // 收集評論 / 付款 / 得標（不需要評論窗）。評論窗沒開時由背景計時器呼叫，所以記錄不用開窗也會存
  function feedCollect() {
    const now = Date.now();
    const domDue = feed.first || !chatWire() || now - (feed.domAt || 0) >= (document.hidden ? 15000 : 10000); // 直接讀取正常時，每 10 秒才掃一次畫面（頁面在背景 15 秒）
    if (domDue) feed.domAt = now;
    const card = domDue ? readAuctionCard() : null;
    if (card && card.status === 'won' && card.who && !feedWins.some((o) => o.no === card.no && strictKey(o.winner) === strictKey(card.who))) feedWins.push({ no: card.no, winner: card.who, price: card.price, listing: card.listing, at: feed.first ? now - 180000 : now, src: 'card' });
    for (const e of wire.ends) {
      if (e.fed || (!wireResolveEnd(e) && now - e.t < 6000)) continue;
      e.fed = true; if (!e.no) continue;
      const nm = cleanName(e.winner);
      if (!feedWins.some((o) => o.no === e.no && strictKey(o.winner) === strictKey(nm) && Math.abs(o.at - e.t) < 10 * 60000)) feedWins.push({ no: e.no, winner: nm, price: e.price, listing: e.listing, at: e.t, src: 'card' });
    }
    const { comments, system } = domDue ? chatLists() : {};
    let added = 0;
    if (feed.paidSeq == null) feed.paidSeq = 0;
    for (const pd of wire.paids) {
      if (pd.seq <= feed.paidSeq) continue; feed.paidSeq = pd.seq;
      if (fset.sys && feedPush({ kind: 's', name: cleanName(pd.name), msg: '#' + pd.no + (pd.price ? '  ' + pd.price : ''), no: pd.no, t: pd.t })) added++;
    }
    if (feed.failSeq == null) feed.failSeq = 0;
    for (const f of wire.fails) {
      if (f.seq <= feed.failSeq) continue; feed.failSeq = f.seq;
      feed.items.push({ kind: 'f', name: cleanName(f.name), msg: '#' + f.no + (f.price ? '  ' + f.price : ''), no: f.no, t: f.t, sig: 'f|' + f.seq }); added++;
    }
    const annTexts = (ann.hist || []).filter((h) => now - h.t < 10 * 60000).map((h) => h.text.trim());
    const useWire = chatWire();
    feed.src = useWire ? 'wire' : 'dom';
    if (feed.wireSeq == null) feed.wireSeq = 0; // 評論窗打開前收到的留言也補進來
    if (useWire) {
      for (const c of wire.all) {
        if (c.seq <= feed.wireSeq) continue; feed.wireSeq = c.seq;
        const name = cleanName(c.name);
        let host = isHostName(name);
        if (!host && annTexts.includes(c.msg.trim())) { host = true; if (!fset.host) { fset.host = name; saveState(); } }
        if (feedPush({ kind: 'c', name, msg: c.msg, t: c.t, host, wire: true })) added++;
      }
    } else feed.wireSeq = wire.seq;
    const domItems = domDue ? listItems(comments, true) : [];
    for (let di = 0; di < domItems.length; di++) {
      const it = domItems[di];
      const t = (it.innerText || '').trim();
      if (feed.seen.get(it) === t) continue;
      feed.seen.set(it, t);
      if (useWire && !sysMatch(t)) continue; // 留言已經從網路資料拿到，畫面上的只標記為看過
      if (sysMatch(t)) { const m = sysMatch(t); if (fset.sys && feedPush({ kind: 's', name: cleanName(m[1]), msg: '#' + m[2] + (m[4] ? '  $' + m[4] : ''), no: m[2], t: now, old: feed.first })) added++; continue; }
      const pc = parseComment(t, it); if (!pc) continue;
      const head = (it.firstElementChild && it.firstElementChild.innerText) || '';
      let host = isHostName(pc.name) || /\b(host|creator)\b/i.test(head.replace(pc.name, ''));
      if (!host && annTexts.includes(pc.msg.trim())) { host = true; if (!fset.host) { fset.host = pc.name; saveState(); } } // 自動公告的那條 = 主播自己
      // 清單最下面 3 條之內 = 剛發的新留言（同一個人重複同一句也照顯示）；上面重新出現的是舊留言重畫
      if (feedPush({ kind: 'c', name: pc.name, msg: pc.msg, t: now, host, old: feed.first, atEnd: !feed.first && domItems.length >= 5 && di >= domItems.length - 3 })) added++;
    }
    if (fset.sys && domDue) for (const it of listItems(system)) {
      const t = (it.innerText || '').trim();
      if (feed.seen.get(it) === t) continue;
      feed.seen.set(it, t);
      const m = sysMatch(t);
      if (m && feedPush({ kind: 's', name: cleanName(m[1]), msg: '#' + m[2] + (m[4] ? '  $' + m[4] : ''), no: m[2], t: now, old: feed.first })) added++;
    }
    feed.first = false;
    return { card, added };
  }
  function feedTick2() {
    const { card, added } = feedCollect();
    feedAucBar();
    feedRender(card || undefined, added);
  }
  // 背景自動記錄：評論窗沒開時每 2.5 秒收集一次並寫進記錄（付費功能）
  setInterval(() => {
    if (feed.win && !feed.win.closed) return; // 窗口開著由 feedTick 處理
    if (!isPro()) return;
    if (document.hidden && Date.now() - (feed.bgAt || 0) < 5000) return; // 頁面在背景時降到 5 秒一次
    if (Date.now() - (feed.bgAt || 0) < 2500 * slowBy() - 200) return;   // 開很多個直播間分頁時自動放慢
    feed.bgAt = Date.now();
    try { timed('feed', feedCollect); logFlush(); } catch (e) { LOG('背景記錄', e); }
  }, 2500);
  function feedHTML() {
    return `<!doctype html><html><head><meta charset="utf-8"><title>TikTok Live ${L('評論', 'Comments')}</title></head><body></body></html>`;
  }
  const feedCSS = () => `
    *{box-sizing:border-box} html,body{margin:0;height:100%}
    body{--bg:#0e0f13;--fg:#f3f4f6;--mute:#9aa0aa;--line:#262a33;--card:#171a21;--host:#1d2a44;font-family:-apple-system,BlinkMacSystemFont,"PingFang TC","Microsoft JhengHei","Segoe UI",sans-serif;background:var(--bg);color:var(--fg);display:flex;flex-direction:column;overflow:hidden}
    body.light{--bg:#ffffff;--fg:#111317;--mute:#636a75;--line:#e4e6ea;--card:#f5f6f8;--host:#e6efff}
    .bar{display:flex;align-items:center;gap:6px;padding:4px 8px;border-bottom:1px solid var(--line);font-size:12px;color:var(--mute)}
    .bar label{display:flex;align-items:center;gap:4px;white-space:nowrap;cursor:pointer}
    .bar input[type=range]{width:64px}
    .bar button{font:inherit;line-height:1.2;border:1px solid var(--line);background:var(--card);color:var(--fg);border-radius:6px;padding:2px 7px;cursor:pointer}
    .opts{display:flex;flex-wrap:wrap;align-items:center;gap:6px 16px;margin-bottom:8px}
    .mutep label{display:inline-flex;align-items:center;gap:5px;cursor:pointer;color:var(--fg);white-space:nowrap}
    .mutep select{font:inherit;border:1px solid var(--line);background:var(--bg);color:var(--fg);border-radius:6px;padding:2px 6px}
    .ab{display:flex;align-items:center;gap:10px;padding:5px 10px;background:#0b0c10;color:#fff;border-bottom:2px solid #e5132f;min-height:2.3em}
    body.light .ab{background:#fff1f2;color:#111}
    .ab .al{flex:1;min-width:0;display:flex;align-items:center;gap:10px;font-size:clamp(18px,calc(var(--fs) * .95),42px);font-weight:800;line-height:1.5}
    .ab .ano{background:#e5132f;color:#fff;border-radius:.3em;padding:0 .3em;font-size:.8em;white-space:nowrap}
    .ab .reel{flex:1;min-width:0;height:1.5em;overflow:hidden;position:relative;border-radius:.25em;background:rgba(255,255,255,.07)}
    body.light .ab .reel{background:rgba(0,0,0,.06)}
    .ab .strip{will-change:transform}
    .ab .strip>div{height:1.5em;padding:0 .35em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .ab .apr{color:#facc15;white-space:nowrap}
    body.light .ab .apr{color:#b45309}
    .ab .acn{font-size:.5em;font-weight:600;color:var(--mute);white-space:nowrap}
    .ab .tag{font-size:.55em;border-radius:.3em;padding:0 .4em;white-space:nowrap}
    .ab .tag.sold{background:#22c55e;color:#04210f}
    .ab .nob{color:#ff6b81}
    .ab .idle{color:var(--mute);font-weight:600;font-size:.7em}
    @keyframes ttspin{from{transform:translateY(0)}to{transform:translateY(-50%)}}
    .ab .strip.spin{animation:ttspin .4s linear infinite;filter:blur(2.5px)}
    .auc{position:relative;overflow:hidden}
    .auc .ghost{position:absolute;left:0;right:0;top:0;padding:12px 14px;background:var(--card);animation:ttout .75s cubic-bezier(.5,0,.9,.6) forwards;pointer-events:none;z-index:2}
    @keyframes ttout{0%{transform:none;opacity:1}100%{transform:translateY(105%);opacity:0}}
    .tp{display:flex;justify-content:space-between;align-items:center;padding:2px 10px;font-size:11px;color:var(--mute);border-bottom:1px solid var(--line)}
    .tp .ar{display:flex;align-items:center;gap:10px;white-space:nowrap}
    .tp .src{display:inline-flex;align-items:center;gap:4px;font-weight:700}
    .ab .dot{width:9px;height:9px;border-radius:50%;display:inline-block}
    .bar .grow{flex:1}
    .bar select{font:inherit;border:1px solid var(--line);background:var(--card);color:var(--fg);border-radius:6px;padding:3px 6px;cursor:pointer}
    .auc{padding:12px 14px;border-bottom:3px solid #e5132f;background:var(--card);font-size:calc(var(--fs) * 1.15)}
    .auc .r1{display:flex;align-items:center;flex-wrap:wrap;gap:6px 14px;line-height:1.2}
    .auc .r1 .no{font-size:1em;margin:0}
    .auc .w{font-weight:800;overflow-wrap:anywhere}
    .auc .pr{font-weight:800;white-space:nowrap}
    .auc .st{font-weight:800;color:#22c55e;white-space:nowrap}
    .auc .t{margin-top:4px;font-size:max(12px,calc(var(--fs) * .45));color:var(--mute);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .auc .reps{margin-top:8px;display:flex;flex-direction:column;gap:6px}
    .auc .rp{background:#facc15;color:#111;font-weight:800;border-radius:8px;padding:.15em .45em;overflow-wrap:anywhere}
    .auc .rp .tm{font-size:max(11px,calc(var(--fs) * .35));font-weight:500;color:#5b4a00;margin-left:.5em}
    .auc .wait{color:var(--mute);font-size:max(13px,calc(var(--fs) * .5))}
    .no{display:inline-block;font-weight:800;color:#fff;background:#e5132f;border-radius:.3em;padding:.08em .35em;line-height:1.25;margin-right:.3em;font-size:.85em;vertical-align:.06em}
    #list{flex:1;overflow-y:auto;padding:6px 0 10px;font-size:var(--fs);line-height:1.3}
    .c{padding:.3em 14px .35em;border-left:4px solid transparent;word-wrap:break-word;overflow-wrap:anywhere;border-bottom:1px solid var(--line)}
    .c .hd{display:flex;align-items:center;flex-wrap:wrap;gap:4px;font-size:max(13px,calc(var(--fs) * .55));line-height:1.35}
    .c .hd .no{font-size:1em;margin-right:0}
    .c .n{font-weight:800}
    .c .m{display:block;font-weight:600;margin-top:.05em}
    .c .tm{font-size:max(11px,calc(var(--fs) * .4));color:var(--mute);margin-left:auto;font-weight:400}
    .c.sys .tm{margin-left:.5em}
    .c.win{background:rgba(229,19,47,.12);border-left-color:#e5132f}
    .c.host{background:var(--host);border-left-color:#4f8cff}
    .c.host .n::after{content:" ${L('主播', 'Host')}";font-size:.8em;font-weight:700;color:#fff;background:#4f8cff;border-radius:4px;padding:1px 5px;margin-left:4px;vertical-align:.2em}
    .c.sys{font-size:.62em;color:var(--mute)} .c.sys .ok{color:#22c55e;font-weight:800} .c.sys.fail{font-size:.8em;background:rgba(229,19,47,.18);border-left-color:#e5132f;color:var(--fg)} .c.sys .bad{color:#ff4d6a;font-weight:800} .auc .pf{background:#e5132f;color:#fff;font-weight:800;border-radius:.3em;padding:.05em .4em;font-size:.8em;white-space:nowrap} .auc .pok{color:#22c55e;font-weight:800;font-size:.8em;white-space:nowrap}
    .empty{color:var(--mute);text-align:center;padding:40px 10px;font-size:16px}
    @keyframes ttin{from{opacity:0;transform:translateY(-12px);background:rgba(250,204,21,.25)}to{opacity:1;transform:none}}
    .c.new{animation:ttin .45s ease-out}
    body.newtop .c.new{animation-name:ttin}
    body:not(.newtop) .c.new{animation-name:ttup}
    @keyframes ttup{from{opacity:0;transform:translateY(12px);background:rgba(250,204,21,.25)}to{opacity:1;transform:none}}
    body.newtop #more{top:auto;bottom:16px}
    #more{position:fixed;left:50%;transform:translateX(-50%);bottom:16px;background:#e5132f;color:#fff;border:0;border-radius:20px;padding:8px 16px;font-size:15px;font-weight:700;cursor:pointer;display:none;box-shadow:0 4px 14px rgba(0,0,0,.35)}
    .bar input[type=search]{font:inherit;font-size:14px;flex:1 1 80px;min-width:60px;width:0;border:1px solid var(--line);background:var(--card);color:var(--fg);border-radius:6px;padding:2px 8px}
    mark{background:#facc15;color:#111;border-radius:3px;padding:0 1px}
    .c .n{cursor:pointer} .c .n:hover{text-decoration:underline}
    .stat{padding:3px 14px;font-size:12px;color:#22c55e;border-bottom:1px solid var(--line)}
    .stat.ok{display:none}
    .stat.warn{color:#fff;background:#b45309;font-size:14px;padding:6px 14px}
    .qinfo{padding:4px 14px;font-size:13px;color:var(--mute);border-bottom:1px solid var(--line);display:none}
    .hist{flex:none;max-height:55%;display:flex;flex-direction:column;background:var(--card);border-top:3px solid #4f8cff;box-shadow:0 -8px 24px rgba(0,0,0,.4);font-size:var(--fs);z-index:5}
    .hist.hide{display:none}
    .hist .hh{display:flex;align-items:center;gap:8px;padding:8px 14px;border-bottom:1px solid var(--line);font-size:max(14px,calc(var(--fs) * .6))}
    .hist .hh .hn{font-weight:800}
    .hist .hh .cnt{color:var(--mute);font-size:.8em}
    .hist .hh button,.hist .older{font:inherit;font-size:13px;border:1px solid var(--line);background:var(--bg);color:var(--fg);border-radius:6px;padding:3px 9px;cursor:pointer}
    .hist .hh .x{margin-left:auto;font-size:18px;line-height:1;padding:2px 9px}
    .hist #hb{overflow-y:auto;padding:4px 0 10px}
    .hist .older{display:block;margin:6px auto;font-size:14px}
    .mutep{display:none;padding:8px 12px;border-bottom:1px solid var(--line);font-size:13px;color:var(--mute);background:var(--card)}
    .mutep.on{display:block}
    .mutep textarea{width:100%;min-height:70px;font:inherit;font-size:14px;background:var(--bg);color:var(--fg);border:1px solid var(--line);border-radius:6px;padding:6px 8px;margin-top:4px;resize:vertical}
    .c .mu{font-size:max(11px,calc(var(--fs) * .4));border:1px solid var(--line);background:transparent;color:var(--mute);border-radius:5px;padding:0 6px;cursor:pointer;margin-left:6px;opacity:0;font-family:inherit}
    .c:hover .mu{opacity:1}
    .off{position:fixed;inset:0;background:rgba(0,0,0,.75);color:#fff;display:flex;align-items:center;justify-content:center;font-size:20px;text-align:center;padding:20px}
    /* ===== Apple 風格層 ===== */
    body{--bg:#000;--fg:#f5f5f7;--mute:#98989d;--line:rgba(84,84,88,.55);--card:#1c1c1e;--host:rgba(10,132,255,.2);--ac:#0a84ff;font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text","PingFang TC","Microsoft JhengHei",sans-serif;letter-spacing:-.003em}
    body.light{--bg:#fff;--fg:#1d1d1f;--mute:#6e6e73;--line:rgba(60,60,67,.18);--card:#f2f2f7;--host:rgba(0,122,255,.12);--ac:#007aff}
    .tp{border-bottom:0;padding:5px 12px 0;font-weight:500}
    .bar{border-bottom:0;padding:6px 10px;gap:6px}
    .bar button,.bar input[type=search],.bar select{border:0;background:var(--card);color:var(--fg);border-radius:99px;padding:3px 10px}
    .bar input[type=search]{padding:4px 12px;outline:none}.bar input[type=search]:focus{box-shadow:0 0 0 3px rgba(10,132,255,.3)}
    .bar button:hover{filter:brightness(1.15)}
    .mutep{background:var(--card);border-radius:14px;margin:0 10px 6px;border:0}
    .mutep select{border:0;background:var(--bg);border-radius:99px}
    .ab{margin:2px 10px 6px;border-radius:16px;border:0;background:var(--card);color:var(--fg);box-shadow:0 0 0 .5px var(--line)}
    body.light .ab{background:var(--card);color:var(--fg)}
    .ab .ano,.no{background:var(--ac);border-radius:.4em}
    .c{border-bottom:.5px solid var(--line);border-left-width:3px}
    .c.host{border-left-color:var(--ac)}.c.host .n::after{background:var(--ac);border-radius:99px;padding:1px 7px}
    .auc{border-bottom:0;margin:0 10px 6px;border-radius:16px;box-shadow:0 0 0 .5px var(--line)}
    #more{background:var(--ac);border-radius:99px}
`;
  const inFeedLang = (fn) => function (...a) { const o = langOverride; langOverride = fset.lang || null; try { return fn.apply(this, a); } finally { langOverride = o; } };
  const feedSetup = inFeedLang(function (w) {
    const d = w.document;
    if (!d.body) { d.open(); d.write(feedHTML()); d.close(); }
    d.title = 'TikTok Live ' + L('評論', 'Comments');
    d.head.querySelectorAll('style[data-tt]').forEach((x) => x.remove());
    const st = d.createElement('style'); st.dataset.tt = '1'; st.textContent = feedCSS(); d.head.appendChild(st);
    d.body.innerHTML = `
      <div class="tp"><span>TikTok Live</span><span class="ar"><span id="ver"></span><span class="src" id="src"></span></span></div>
      <div class="bar">
        <label title="${L('字體大小', 'Font size')}">A<input type="range" id="fs" min="14" max="64" step="1"><b id="fsv"></b></label>
        <input type="search" id="q" placeholder="${L('🔍 搜尋', '🔍 Search')}" title="${L('搜尋客人 / 留言 / #編號', 'Search customer / comment / #no.')}">
        <button id="mb" title="${L('設定 / 過濾', 'Settings / filter')}">⚙<span id="mc"></span></button>
        <button id="dlg" title="${L('下載這個場次的評論記錄 (CSV)', 'Download this session\'s chat log (CSV)')}">⬇</button>
        <button id="th" title=""${L('深色 / 淺色', 'Dark / Light')}">◐</button>
        <button id="fsc" title="${L('全螢幕', 'Full screen')}">⛶</button>
      </div>
      <div class="ab" id="ab"><div class="al" id="al"></div></div>
      <div class="mutep" id="mp"><div class="opts">
        <label><input type="checkbox" id="ow">${L('只看得標客人', 'Winners only')}</label>
        <label><input type="checkbox" id="sy">${L('付款通知', 'Payments')}</label>
        <label><input type="checkbox" id="nt">${L('最新在上面', 'Newest on top')}</label>
        <select id="lg" title="Language"><option value="hant">繁體</option><option value="hans">简体</option><option value="en">English</option></select></div>
        ${L('包含以下句子的留言不顯示（每行一句，例如 giveaway 指定要留的話）。也可以把滑鼠移到留言上按「🚫」加入。', 'Comments containing any of these lines are hidden (one per line, e.g. the giveaway entry phrase). You can also hover a comment and press “🚫”.')}<textarea id="mt" placeholder="Final Sale! Bid responsible! Bundle Ship"></textarea>
        <div style="margin-top:6px">${L('主播帳號名稱（發公告時會自動認出，也可以自己填）', 'Host account name (auto-detected from notices, or type it)')}<input type="text" id="hostn" style="width:100%;font:inherit;font-size:14px;background:var(--bg);color:var(--fg);border:1px solid var(--line);border-radius:6px;padding:5px 8px;margin-top:4px"></div></div>
      <div class="auc" id="auc"></div>
      <div class="stat" id="stat"></div>
      <div class="qinfo" id="qinfo"></div>
      <div id="list"></div>
      <div class="hist hide" id="hist"><div class="hh"><span class="hn" id="hn"></span><span id="hw"></span><span class="cnt" id="hc"></span><button id="hq">${L('🔍 搜尋這位', '🔍 Filter')}</button><button class="x" id="hx">×</button></div><div id="hb"></div></div>
      <button id="more"></button>`;
    const $$ = (id) => d.getElementById(id);
    const applyFs = () => { d.body.style.setProperty('--fs', fset.fs + 'px'); $$('fsv').textContent = fset.fs; };
    const applyTheme = () => d.body.classList.toggle('light', fset.theme === 'light');
    $$('fs').value = fset.fs; applyFs(); applyTheme();
    $$('fs').oninput = (e) => { fset.fs = +e.target.value; applyFs(); saveState(); if (feed.stick) scrollEnd(); };
    const moreTxt = () => { d.getElementById('more').textContent = (fset.newTop ? '↑ ' : '↓ ') + L('新留言', 'New comments'); };
    moreTxt();
    d.body.classList.toggle('newtop', !!fset.newTop);
    $$('nt').checked = !!fset.newTop; $$('nt').onchange = (e) => { fset.newTop = e.target.checked; saveState(); d.body.classList.toggle('newtop', fset.newTop); moreTxt(); feed.stick = true; d.getElementById('more').style.display = 'none'; feedRender(null, 0, true); };
    $$('ow').checked = !!fset.onlyWin; $$('ow').onchange = (e) => { fset.onlyWin = e.target.checked; saveState(); feedRender(null, 0, true); };
    $$('sy').checked = !!fset.sys; $$('sy').onchange = (e) => { fset.sys = e.target.checked; saveState(); feedRender(null, 0, true); };
    $$('dlg').onclick = async () => {
      const m = await logDownloadNow(d); let t = d.getElementById('toast');
      if (!t) { t = d.createElement('div'); t.id = 'toast'; t.style.cssText = 'position:fixed;left:50%;bottom:18px;transform:translateX(-50%);background:rgba(40,40,44,.94);color:#fff;padding:8px 14px;border-radius:99px;font:600 13px -apple-system,sans-serif;z-index:99;max-width:90%;text-align:center'; d.body.appendChild(t); }
      t.textContent = m; t.style.display = 'block'; clearTimeout(t._h); t._h = setTimeout(() => { t.style.display = 'none'; }, 3500);
    };
    $$('th').onclick = () => { fset.theme = fset.theme === 'light' ? 'dark' : 'light'; saveState(); applyTheme(); feedRender(null, 0, true); };
    $$('fsc').onclick = () => { try { if (d.fullscreenElement) d.exitFullscreen(); else d.documentElement.requestFullscreen(); } catch (e) { /* 小窗不支援全螢幕 */ } };
    if (feed.kind === 'pip') $$('fsc').style.display = 'none';
    const list = $$('list');
    const scrollEnd = () => { list.scrollTop = fset.newTop ? 0 : list.scrollHeight; };
    feed.scrollEnd = scrollEnd;
    list.addEventListener('scroll', () => {
      feed.stick = fset.newTop ? list.scrollTop < 40 : list.scrollHeight - list.scrollTop - list.clientHeight < 40;
      if (feed.stick) $$('more').style.display = 'none';
    });
    $$('more').onclick = () => { feed.stick = true; scrollEnd(); $$('more').style.display = 'none'; };
    // 過濾
    $$('mb').onclick = () => $$('mp').classList.toggle('on');
    $$('mt').value = fset.mute || '';
    $$('hostn').value = fset.host || '';
    $$('hostn').onchange = (e) => { fset.host = e.target.value.trim(); saveState(); feedRender(null, 0, true); };
    let mtT = null;
    $$('mt').oninput = (e) => { clearTimeout(mtT); mtT = setTimeout(() => { fset.mute = e.target.value; saveState(); feedRender(null, 0, true); if (feed.hist != null) histRender(); }, 300); };
    list.addEventListener('click', (e) => {
      const b = e.target.closest && e.target.closest('.mu'); if (!b) return;
      e.stopPropagation();
      const t = b.dataset.m || ''; if (!t) return;
      if (muteNorm(t).length < 6) { b.textContent = L('太短，不能過濾', 'Too short to filter'); return; }
      fset.mute = (String(fset.mute || '').trim() ? String(fset.mute).trim() + '\n' : '') + t; saveState();
      $$('mt').value = fset.mute; feedRender(null, 0, true);
    }, true);
    // 搜尋
    let qt = null;
    $$('q').value = feed.q || '';
    $$('q').oninput = (e) => { clearTimeout(qt); qt = setTimeout(() => { feed.q = e.target.value.trim(); feed.stick = true; feedRender(null, 0, true); }, 150); };
    // 點客人名字 → 看這位客人之前所有發言
    list.addEventListener('click', (e) => { const n = e.target.closest && e.target.closest('.n'); if (n && n.dataset.n != null) histOpen(n.dataset.n); });
    $$('hb').addEventListener('click', (e) => { if (!e.target.closest) return; if (e.target.closest('.older')) { feed.histAll = true; histRender(); } });
    $$('hx').onclick = () => histClose();
    $$('hq').onclick = () => { $$('q').value = feed.hist || ''; feed.q = feed.hist || ''; histClose(); feed.stick = true; feedRender(null, 0, true); };
    d.addEventListener('keydown', (e) => { if (e.key === 'Escape') { if (feed.hist != null) histClose(); else if ($$('q').value) { $$('q').value = ''; feed.q = ''; feedRender(null, 0, true); } } });
    if (!feed.hideBound) { feed.hideBound = true; w.addEventListener('pagehide', () => setTimeout(() => { if (feed.win && feed.win.closed) feedStop(); }, 300)); }
    // 評論窗語言（和面板分開設定）
    aucBar = null; feedAucBar();
    $$('lg').value = fset.lang || lang();
    $$('lg').onchange = (e) => { fset.lang = e.target.value; saveState(); lastAucSig = null; feedSetup(w); feedRender(undefined, 0, true); if (feed.hist != null) histRender(true); };
  });
  let lastAucSig = null, lastAucNo = null;
  const feedRender = inFeedLang(function (card, added, full) {
    const w = feed.win; if (!w || w.closed) return;
    const d = w.document, list = d.getElementById('list'), auc = d.getElementById('auc');
    if (!list) return;
    if (card !== null) {
      // 頂部只顯示「最近一單 won!」，下面高亮這位客人得標後的回覆（直到下一單得標）
      // 同一單在直播檢測裡已經有記錄：用它的得標時間（比評論窗自己看到的準）
      const pool = [...live.orders, ...feedWins.filter((o) => o.src === 'card' && !live.orders.some((x) => x.no === o.no && strictKey(x.winner) === strictKey(o.winner)))];
      const pick = (arr) => arr.slice().sort((x, y) => (Math.abs(x.at - y.at) < 1000 ? (+x.no || 0) - (+y.no || 0) : x.at - y.at)).pop();
      const c = pick(pool);
      const reps = c ? feed.items.filter((x) => x.kind === 'c' && !x.host && x.t >= c.at && !isMuted(x.msg) && (strictKey(x.name) === strictKey(c.winner) || sameName(x.name, c.winner))).slice(-4) : [];
      const mine = (x) => c && x.no === c.no && strictKey(cleanName(x.name)) === strictKey(c.winner) && x.t >= c.at - 5000;
      const cPaid = !!c && (c.paid || wire.paids.some(mine)), cFail = c && !cPaid ? (c.payFail || wire.fails.filter(mine).length) : 0;
      const sig = c ? [c.no, c.price, c.winner, c.listing, c.at, cPaid, cFail, reps.map((r) => r.t + r.msg).join('|'), fset.lang].join('|') : '';
      if (sig !== lastAucSig) {
        lastAucSig = sig;
        const oldHtml = c && lastAucNo && lastAucNo !== c.no && auc.innerHTML.trim() ? auc.innerHTML : '';
        lastAucNo = c ? c.no : lastAucNo;
        auc.className = 'auc';
        auc.innerHTML = c ? `<div class="r1"><span class="no">#${escapeHtml(c.no)}</span><span class="w" style="color:${nameColor(c.winner)}">${escapeHtml(c.winner)}</span><span class="st">won!</span>${c.price ? `<span class="pr">$${escapeHtml(c.price)}</span>` : ''}${cPaid ? `<span class="pok">✓ ${L('已付款', 'Paid')}</span>` : cFail ? `<span class="pf">✗ ${L('付款失敗', 'Payment failed')}${cFail > 1 ? ' ×' + cFail : ''}</span>` : ''}</div>
            ${c.listing ? `<div class="t" title="${escapeHtml(c.listing)}">${escapeHtml(c.listing)}</div>` : ''}
            <div class="reps">${reps.map((r) => `<div class="rp">${escapeHtml(r.msg)}<span class="tm">${hhmmss(r.t)}</span></div>`).join('') || `<div class="wait">${L('等待客人回覆…', 'Waiting for the winner’s reply…')}</div>`}</div>`
          : `<div class="wait">${L('（還沒有得標）', '(No winner yet)')}</div>`;
        if (oldHtml) { // 新的得標：上一位 winner 向下滑走消失
          const g = d.createElement('div'); g.className = 'ghost'; g.innerHTML = oldHtml; auc.appendChild(g);
          g.addEventListener('animationend', () => g.remove()); setTimeout(() => { try { g.remove(); } catch (e) { /* 空 */ } }, 1200);
        }
      }
    }
    if (!added && !full) return;
    const q = (feed.q || '').toLowerCase();
    const show = (x) => (x.kind === 's' ? fset.sys : true) && (x.kind !== 'c' || x.host || !isMuted(x.msg)) && (!q || feedMatch(x, q));
    const mc = d.getElementById('mc');
    if (mc && (full || added)) { const n = feed.items.filter((x) => x.kind === 'c' && !x.host && isMuted(x.msg)).length; mc.textContent = n ? `(${n})` : ''; }
    const rows = feed.items.filter(show);
    const html = (x) => feedRow(x, q, fset.onlyWin);
    const top = !!fset.newTop; // 最新在上面
    if (full) {
      const out = []; for (let i = rows.length - 1; i >= 0 && out.length < FEED_MAX; i--) { const h = html(rows[i]); if (h) out.push(h); }
      if (!top) out.reverse();
      list.innerHTML = out.join('') || `<div class="empty">${q ? L('沒有符合的留言', 'No matching comments') : L('等待新留言…', 'Waiting for comments…')}</div>`;
    } else {
      const parts = feed.items.slice(-added).filter(show).map(html).filter(Boolean).map((h) => h.replace('<div class="c', '<div class="new c'));
      if (parts.length) {
        const em = list.querySelector('.empty'); if (em) em.remove();
        if (top) {
          const h0 = list.scrollHeight;
          list.insertAdjacentHTML('afterbegin', parts.reverse().join(''));
          if (!feed.stick) list.scrollTop += list.scrollHeight - h0; // 正在看下面的舊留言：畫面不跳
        } else list.insertAdjacentHTML('beforeend', parts.join(''));
      }
      while (list.children.length > FEED_MAX) (top ? list.lastElementChild : list.firstElementChild).remove();
    }
    const qi = d.getElementById('qinfo');
    if (qi) { qi.style.display = q ? 'block' : 'none'; qi.textContent = q ? L(`搜尋「${feed.q}」：${rows.length} 條（按 Esc 清除）`, `Search “${feed.q}”: ${rows.length} (Esc to clear)`) : ''; }
    if (feed.stick) feed.scrollEnd(); else if (added) d.getElementById('more').style.display = 'block';
    if (added && feed.hist != null && feed.items.slice(-added).some((x) => strictKey(x.name) === strictKey(feed.hist))) histRender();
  });
  // 搜尋：名字、留言、#編號
  function feedMatch(x, q) {
    if ((x.name + ' ' + x.msg).toLowerCase().includes(q)) return true;
    const m = q.match(/^#?(\d+)$/); if (!m) return false;
    return x.no === m[1] || (x.kind === 'c' && winsOf(x.name).includes(m[1]));
  }
  function hl(text, q) {
    const t = String(text || ''); if (!q) return escapeHtml(t);
    const low = t.toLowerCase(); let out = '', i = 0, j;
    while ((j = low.indexOf(q, i)) >= 0 && q) { out += escapeHtml(t.slice(i, j)) + '<mark>' + escapeHtml(t.slice(j, j + q.length)) + '</mark>'; i = j + q.length; }
    return out + escapeHtml(t.slice(i));
  }
  function feedRow(x, q, onlyWin) {
    const nos = x.kind === 'c' && !x.host ? winsOf(x.name) : [];
    if (onlyWin && x.kind === 'c' && !x.host && !nos.length) return '';
    const tm = x.old ? '' : `<span class="tm">${hhmmss(x.t)}</span>`;
    const nm = `<span class="n" data-n="${escapeHtml(x.name)}" style="color:${nameColor(x.name)}">${hl(x.name, q)}</span>`;
    if (x.kind === 'f') return `<div class="c sys fail"><span class="bad">✗ ${L('付款失敗', 'Payment failed')}</span> <span class="no">${escapeHtml(x.msg.split(' ')[0])}</span>${nm} ${escapeHtml(x.msg.split(' ').slice(1).join(' '))}${tm}</div>`;
    if (x.kind === 's') return `<div class="c sys"><span class="ok">✓ ${L('已付款', 'Paid')}</span> <span class="no">${escapeHtml(x.msg.split(' ')[0])}</span>${nm} ${escapeHtml(x.msg.split(' ').slice(1).join(' '))}${tm}</div>`;
    const mu = x.host ? '' : `<button class="mu" data-m="${escapeHtml(x.msg)}" title="${L('不再顯示包含這句的留言', 'Hide comments with this text')}">🚫</button>`;
    return `<div class="c${x.host ? ' host' : ''}${nos.length ? ' win' : ''}"><div class="hd">${nos.map((n) => `<span class="no">#${escapeHtml(n)}</span>`).join('')}${nm}${mu}${tm}</div><span class="m">${hl(x.msg, q)}</span></div>`;
  }
  // 客人歷史發言：先看最近 5 條，按「更早的」看全部
  function histOpen(name) { feed.hist = name; feed.histAll = false; histRender(true); }
  function histClose() { feed.hist = null; const d = feed.win && !feed.win.closed && feed.win.document; if (d) d.getElementById('hist').classList.add('hide'); }
  const histRender = inFeedLang(function (scroll) {
    const w = feed.win; if (!w || w.closed || feed.hist == null) return;
    const d = w.document, name = feed.hist, k = strictKey(name);
    const mine = feed.items.filter((x) => strictKey(x.name) === k && (x.kind !== 'c' || x.host || !isMuted(x.msg)));
    const nos = winsOf(name);
    d.getElementById('hn').textContent = name; d.getElementById('hn').style.color = nameColor(name);
    d.getElementById('hw').innerHTML = nos.map((n) => `<span class="no">#${escapeHtml(n)}</span>`).join('');
    d.getElementById('hc').textContent = L(`共 ${mine.filter((x) => x.kind === 'c').length} 條發言`, `${mine.filter((x) => x.kind === 'c').length} comments`);
    const shown = feed.histAll ? mine : mine.slice(-5);
    const more = mine.length - shown.length;
    const hb = d.getElementById('hb');
    hb.innerHTML = (more > 0 ? `<button class="older">${L(`▲ 顯示更早的 ${more} 條`, `▲ Show ${more} earlier`)}</button>` : '') +
      (shown.map((x) => feedRow(x, '', false)).join('') || `<div class="empty">${L('還沒有發言', 'No comments yet')}</div>`);
    d.getElementById('hist').classList.remove('hide');
    if (feed.stick) feed.scrollEnd();
    if (scroll || !feed.histAll) hb.scrollTop = hb.scrollHeight;
  });
  async function feedOpen(kind) {
    if (!isPro()) return 'locked';
    if (feed.win && !feed.win.closed) { try { feed.win.focus(); } catch (e) { /* 空 */ } return true; }
    let w = null;
    if (kind === 'pip') {
      if (!window.documentPictureInPicture) return 'nopip';
      try { w = await window.documentPictureInPicture.requestWindow({ width: 460, height: 640 }); } catch (e) { LOG('pip fail', e); return 'nopip'; }
    } else {
      w = window.open('', 'ttlive_comments', 'popup=yes,width=560,height=860');
      if (!w) return 'blocked';
    }
    feed.win = w; feed.kind = kind; feed.stick = true; feed.first = true; feed.hideBound = false; feed.seen = new WeakMap(); lastAucSig = null; lastAucNo = null;
    try { feedSetup(w); } catch (e) { LOG('feed setup fail', e); feed.win = null; try { w.close(); } catch (er) { /* 空 */ } return 'blocked'; }
    feedTick();
    feedRender(null, 0, true);
    feed.obs = new MutationObserver(() => { if (chatWire()) return; if (!feed.timer) feed.timer = setTimeout(() => { feed.timer = null; feedTick(); }, 400 * slowBy()); });
    feed.obs.observe(document.body, { childList: true, subtree: true, characterData: true });
    if (feed.stopIv) feed.stopIv();
    feed.stopIv = bgInterval(feedTick, 1000, 'feed');
    updFeedBtns();
    return true;
  }
  function feedStop() {
    if (feed.obs) feed.obs.disconnect(); feed.obs = null;
    if (feed.stopIv) feed.stopIv(); feed.stopIv = null;
    feed.win = null;
    updFeedBtns();
  }
  function feedClose() { const w = feed.win; feedStop(); try { if (w && !w.closed) w.close(); } catch (e) { /* 空 */ } }
  // TikTok 頁面重新整理 / 關掉時，提示評論窗已經斷開
  window.addEventListener('pagehide', () => {
    const w = feed.win; if (!w || w.closed || feed.kind === 'pip') return;
    try { const o = w.document.createElement('div'); o.className = 'off'; langOverride = fset.lang || null; o.textContent = L('TikTok 頁面已重新整理或關閉 — 請回到面板再按一次「彈出評論窗」', 'The TikTok page reloaded or closed — press “Pop out comments” in the panel again'); w.document.body.appendChild(o); } catch (e) { /* 空 */ }
    langOverride = null;
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { if (feed.win) feedTick(); if (live.on) try { liveTick(); } catch (e) { /* 空 */ } } else if (feed.win) feedStatus(); });
  let updFeedBtns = () => {};

  /* ================= 直接讀 TikTok 收到的留言資料（不靠畫面） =================
     留言從 webcast 的 WebSocket 進來（protobuf：PushFrame → Response → WebcastChatMessage）。
     這條連線有資料時，評論窗和訂單回覆都用它；沒有資料時（連線斷了 / 格式改了）自動退回看畫面。 */
  const wire = { all: [], seq: 0, ids: new Set(), lastFrame: 0, frames: 0, bad: 0, methods: {}, kinds: {}, samples: {}, bids: [], ends: [], endSeq: 0, endIds: new Set(), paids: [], paidSeq: 0, paidIds: new Set(), fails: [], failSeq: 0, auc: null, aucSeq: 0, chain: Promise.resolve() };
  const WIRE_KEEP = 3000;
  function pbFields(u8) { // 最簡 protobuf 讀法：回傳 [{f, w, v|b}]；讀不通就回 null
    const out = []; let i = 0; const n = u8.length;
    while (i < n) {
      let k = 0, s = 0, c;
      do { if (i >= n) return null; c = u8[i++]; k += (c & 0x7f) * Math.pow(2, s); s += 7; } while (c & 0x80);
      const f = Math.floor(k / 8), w = k % 8;
      if (f < 1) return null;
      if (w === 0) { let v = 0n, sh = 0n; do { if (i >= n) return null; c = u8[i++]; v |= BigInt(c & 0x7f) << sh; sh += 7n; } while (c & 0x80); out.push({ f, w, v }); }
      else if (w === 2) { let l = 0; s = 0; do { if (i >= n) return null; c = u8[i++]; l += (c & 0x7f) * Math.pow(2, s); s += 7; } while (c & 0x80); if (i + l > n) return null; out.push({ f, w, b: u8.subarray(i, i + l) }); i += l; }
      else if (w === 1) { if (i + 8 > n) return null; i += 8; }
      else if (w === 5) { if (i + 4 > n) return null; i += 4; }
      else return null;
    }
    return out;
  }
  const pbStr = (b) => { try { return new TextDecoder('utf-8').decode(b); } catch (e) { return ''; } };
  const pbGet = (fs, f) => { const x = fs && fs.find((y) => y.f === f); return x || null; };
  const pbPath = (u8, ...path) => { let cur = u8; for (const f of path) { const fs = cur && pbFields(cur); const x = pbGet(fs, f); if (!x || !x.b) return null; cur = x.b; } return cur; };
  const pbText = (u8, ...path) => { const b = pbPath(u8, ...path); return b ? pbStr(b).replace(/\s+/g, ' ').trim() : ''; };
  // 拍賣：出價（ManagerMessage type 8：誰、哪個 listing、第幾號、多少錢）和結束（CreatorMessage auction.end：得標者和價錢）
  function wireOec(name, payload, recvT) {
    const fs = pbFields(payload); if (!fs) return;
    if (name === 'WebcastOecLiveManagerMessage') {
      const ty = pbGet(fs, 2); const tyN = ty && ty.v != null ? Number(ty.v) : 0;
      if (tyN !== 8 && tyN !== 7 && tyN !== 9) return;
      const bid = { t: recvT, name: pbText(payload, 11, 1, 3), title: pbText(payload, 11, 2, 1), price: pbText(payload, 11, 2, 3, 1), no: pbText(payload, 11, 3, 1) };
      if (!bid.name || !/^\d+$/.test(bid.no)) return;
      if (tyN === 9) { // 付款失敗（同一單可能出現兩次：得標後幾秒一次，5 分鐘期限到再一次）
        if (wire.fails.some((f) => f.no === bid.no && f.name === bid.name && f.title === bid.title && Math.abs(f.t - recvT) < 20000)) return;
        wire.fails.push(Object.assign(bid, { seq: ++wire.failSeq })); if (wire.fails.length > 300) wire.fails.shift();
        return;
      }
      if (tyN === 7) { // 「X won auction item N …」= 已付款（和右邊 Activity 那一行是同一件事）
        const k = bid.no + '|' + bid.name + '|' + bid.title;
        if (wire.paidIds.has(k)) return; wire.paidIds.add(k);
        wire.paids.push(Object.assign(bid, { seq: ++wire.paidSeq })); if (wire.paids.length > 300) wire.paids.shift();
        return;
      }
      wire.bids.push(bid); if (wire.bids.length > 300) wire.bids.shift();
      aucSet('bid', recvT, { name: bid.name, price: bid.price, no: bid.no, title: bid.title });
      return;
    }
    const evn = pbText(payload, 4, 3);
    if (evn === 'auction.start') { aucSet('start', recvT); return; }
    if (evn === 'auction.new_bid') { aucSet('bid', recvT, { name: pbText(payload, 3, 2, 1, 5), price: pbText(payload, 3, 2, 1, 7) }); return; }
    if (evn !== 'auction.end') return;
    const id = pbText(payload, 3, 2, 1, 1), who = pbText(payload, 3, 2, 1, 5), price = pbText(payload, 3, 2, 1, 7);
    if (!who) { aucSet('nobid', recvT); return; } // 沒人出價 = 流拍
    aucSet('won', recvT, { name: who, price });
    const key = id + '|' + who + '|' + price;
    if (wire.endIds.has(key)) return; wire.endIds.add(key);
    wire.ends.push({ seq: ++wire.endSeq, t: recvT, id, winner: who, price: price.replace(/^\$\s*/, '') });
    if (wire.ends.length > 300) wire.ends.shift();
  }
  // 目前進行中的拍賣（評論窗頂部的滾動條用）：start → bid… → won / nobid
  const aucMoney = (p) => { const n = String(p || '').replace(/[^\d.]/g, ''); return n ? '$' + n : ''; };
  function aucSet(ev, t, d) {
    let a = wire.auc; d = d || {};
    const ended = a && a.state !== 'on';
    if (ev === 'start') a = wire.auc = { state: 'on', t, bids: 0, no: '', title: '', name: '', price: '', list: [] };
    else if (ev === 'bid') {
      if (ended && t - a.endT < 1500) return; // 剛結束後才到的舊出價
      if (!a || ended) a = wire.auc = { state: 'on', t, bids: 0, no: '', title: '', name: '', price: '', list: [] }; // 中途才開始接收
      const nm = d.name || a.name, pr = aucMoney(d.price) || a.price;
      if (d.no) a.no = d.no; if (d.title) a.title = d.title;
      if (!(nm === a.name && pr === a.price)) { a.bids++; a.list.push(nm); if (a.list.length > 12) a.list.shift(); a.name = nm; a.price = pr; }
    } else if (ev === 'won' || ev === 'nobid') {
      if (ended && t - a.endT < 5000 && ev === 'nobid') return; // 重複的結束訊息
      if (!a) a = wire.auc = { state: 'on', t, bids: 0, no: '', title: '', name: '', price: '', list: [] };
      if (ev === 'won') { a.name = d.name || a.name; a.price = aucMoney(d.price) || a.price; }
      a.state = ev; a.endT = t;
    }
    wire.aucSeq++;
  }
  // 得標事件本身沒有「#幾號」和 listing 名稱：用同一個人、同一個價錢的那次出價補上
  function wireResolveEnd(e) {
    if (e.no) return true;
    const money = (x) => String(x || '').replace(/[^\d.]/g, '');
    const cands = [...wire.bids, ...wire.paids].sort((x, y) => x.t - y.t).filter((b) => b.t <= e.t + 5 * 60000 && e.t - b.t < 15 * 60000);
    const hit = cands.slice().reverse().find((b) => strictKey(b.name) === strictKey(e.winner) && money(b.price) === money(e.price))
      || cands.slice().reverse().find((b) => strictKey(b.name) === strictKey(e.winner));
    if (!hit) return false;
    e.no = hit.no; e.listing = fullListing(hit.title);
    return true;
  }
  function wireChat(payload, recvT) {
    const fs = pbFields(payload); if (!fs) return;
    const common = pbGet(fs, 1), user = pbGet(fs, 2), content = pbGet(fs, 3);
    if (!user || !user.b || !content || !content.b) return;
    const cf = common && common.b ? pbFields(common.b) : null, uf = pbFields(user.b);
    if (!uf) return;
    const idF = pbGet(cf, 2), ctF = pbGet(cf, 4), nick = pbGet(uf, 3), uniq = pbGet(uf, 38), uidF = pbGet(uf, 1);
    const id = idF && idF.v != null ? String(idF.v) : '';
    if (id) { if (wire.ids.has(id)) return; wire.ids.add(id); }
    const name = nick && nick.b ? pbStr(nick.b).trim() : '';
    const msg = pbStr(content.b).replace(/\s+/g, ' ').trim();
    if (!name || !msg) return;
    const ct = ctF && ctF.v != null ? Number(ctF.v) : 0;
    const t = ct > 1e12 && recvT - ct > 10000 ? ct : recvT; // 連線時補發的舊留言用它原本的時間
    wire.all.push({ seq: ++wire.seq, id, name, uniq: uniq && uniq.b ? pbStr(uniq.b) : '', uid: uidF && uidF.v != null ? String(uidF.v) : '', msg, t, old: t !== recvT });
    if (wire.all.length > WIRE_KEEP) { const drop = wire.all.splice(0, wire.all.length - WIRE_KEEP); for (const d of drop) wire.ids.delete(d.id); }
    wire.lastChat = recvT;
  }
  async function wireFrame(u8, recvT) {
    const top = pbFields(u8); if (!top) { wire.bad++; return; }
    const pl = pbGet(top, 8); if (!pl || !pl.b) return;
    let gz = false;
    for (const h of top) if (h.f === 5 && h.b) { const hf = pbFields(h.b); const k = pbGet(hf, 1), v = pbGet(hf, 2); if (k && k.b && pbStr(k.b) === 'compress_type' && v && v.b && pbStr(v.b) === 'gzip') gz = true; }
    let body = pl.b;
    if (gz || (body[0] === 0x1f && body[1] === 0x8b)) { body = await gunzipAt(body, 0); if (!body) { wire.bad++; return; } }
    const resp = pbFields(body); if (!resp) { wire.bad++; return; }
    timed('wire', () => wireFrame2(resp, recvT));
  }
  function wireFrame2(resp, recvT) {
    wire.frames++; wire.lastFrame = recvT; if (!wire.firstFrame) wire.firstFrame = recvT;
    const before = wire.seq + wire.endSeq + wire.paidSeq + wire.failSeq;
    for (const m of resp) {
      if (m.f !== 1 || !m.b) continue;
      const mf = pbFields(m.b); if (!mf) continue;
      const meth = pbGet(mf, 1), data = pbGet(mf, 2);
      const name = meth && meth.b ? pbStr(meth.b) : '?';
      wire.methods[name] = (wire.methods[name] || 0) + 1;
      if (data && data.b) {
        // 留樣本給「網路診斷」：每種訊息最近 2 條（留言以外的，用來找拍賣 / 得標訊息的格式）
        if (name !== 'WebcastChatMessage' && /oec|ec[A-Z]|auction|order|shop/i.test(name)) { // 進房 / 點讚這些大量又用不到的訊息不留樣本
          // 電商訊息按「事件種類」分開留樣本（auction.start / auction.new_bid / 得標 / 付款…各留 3 條）
          let key = name;
          if (/oec/i.test(name)) { try { const df = pbFields(data.b); const ev = pbGet(df, 4), ty = pbGet(df, 2); const evf = ev && ev.b ? pbFields(ev.b) : null; const en = pbGet(evf, 3); key = name + (en && en.b ? ' ' + pbStr(en.b) : '') + (ty && ty.v != null ? ' type=' + ty.v : ''); } catch (e) { /* 空 */ } }
          wire.kinds[key] = (wire.kinds[key] || 0) + 1;
          const arr = wire.samples[key] || (wire.samples[key] = []); arr.push({ t: recvT, b: data.b.slice(0, 6000), full: data.b.length }); if (arr.length > 3) arr.shift();
        }
        if (name === 'WebcastChatMessage') { try { wireChat(data.b, recvT); } catch (e) { wire.bad++; } }
        else if (name === 'WebcastOecLiveManagerMessage' || name === 'WebcastOecLiveCreatorMessage') { try { wireOec(name, data.b, recvT); } catch (e) { wire.bad++; } }
      }
    }
    // 有新留言 / 得標 / 付款：馬上更新一次，不用等下一秒
    if (wire.seq + wire.endSeq + wire.paidSeq + wire.failSeq !== before && !wire.kick) wire.kick = setTimeout(() => { wire.kick = null; try { if (wire.onNew) wire.onNew(); } catch (e) { /* 空 */ } }, 60);
  }
  function wirePoll(d, recvT) {
    const t = recvT || Date.now();
    wire.chain = wire.chain.then(async () => {
      try {
        let u8 = d instanceof ArrayBuffer ? new Uint8Array(d) : d;
        if (!(u8 instanceof Uint8Array) || !u8.length) return;
        if (u8[0] === 0x1f && u8[1] === 0x8b) { u8 = await gunzipAt(u8, 0); if (!u8) return; }
        const resp = pbFields(u8);
        if (!resp || !resp.some((m) => m.f === 1 && m.b)) { wire.pollBad = (wire.pollBad || 0) + 1; return; }
        wire.polls = (wire.polls || 0) + 1; wire.lastPoll = t;
        timed('wire', () => wireFrame2(resp, t));
      } catch (e) { wire.bad++; }
    });
  }
  function wireFeed(url, d, recvT) {
    if (!/webcast/i.test(url) || typeof d === 'string') return;
    const t = recvT || Date.now();
    wire.chain = wire.chain.then(async () => {
      try {
        let u8 = null;
        if (d instanceof ArrayBuffer) u8 = new Uint8Array(d);
        else if (d instanceof Uint8Array) u8 = d;
        else if (typeof Blob !== 'undefined' && d instanceof Blob) u8 = new Uint8Array(await d.arrayBuffer());
        if (u8) await wireFrame(u8, t);
      } catch (e) { wire.bad++; }
    });
  }
  // 這條連線最近有資料 = 可以信它（留言少的時候也會一直有進房 / 點讚等訊息）
  const wireAlive = () => wire.frames > 0 && Date.now() - wire.lastFrame < 45000;
  /* 有連線資料，但在部分電腦上「留言」解不出來（一條都沒有）：這時留言不能信網路資料，要改看畫面。
     連線後 60 秒內先給它機會；只要解出過一條留言就當它正常（直播間沒人說話也是正常的） */
  const chatWire = () => wireAlive() && (wire.all.length > 0 || Date.now() - (wire.firstFrame || 0) < 60000);
  wire.onNew = () => { if (live.on) liveTick(); if (feed.win && !feed.win.closed) feedTick(); };
  if (window.__ttNet) {
    // 面板載入之前已經收到的（連線時補發的最近留言）先補讀，之後即時處理
    for (const e of window.__ttNet.buf) { if (e.kind !== 'bin' || !e.bytes || e.full > e.len) continue; if (e.src === 'ws') wireFeed(e.url, e.bytes, e.t); else if (e.src === 'poll') wirePoll(e.bytes, e.t); }
    window.__ttNet.onPoll = (url, d) => wirePoll(d, Date.now());
    window.__ttNet.onWs = (url, d) => wireFeed(url, d, Date.now());
  }

  /* ================= 網路診斷：找出留言 / 得標資料從哪條網路連線進來 ================= */
  const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
  async function gunzipAt(u8, off) {
    if (typeof DecompressionStream === 'undefined') return null;
    try {
      const ds = new DecompressionStream('gzip');
      const w = ds.writable.getWriter(); w.write(u8.subarray(off)).catch(() => {}); w.close().catch(() => {});
      const r = ds.readable.getReader(); const parts = []; let n = 0;
      for (;;) { const { done, value } = await r.read(); if (done) break; parts.push(value); n += value.length; if (n > 2e6) break; }
      const out = new Uint8Array(n); let p = 0; for (const c of parts) { out.set(c.subarray(0, Math.min(c.length, n - p)), p); p += c.length; }
      return n ? out : null;
    } catch (e) { return null; }
  }
  // 一條訊息 → 可讀內容（文字原樣；二進位先試解壓，再抽出裡面的文字）
  async function netDecode(e) {
    if (e.dec) return e.dec;
    if (e.kind === 'text') return (e.dec = { text: e.text || '', raw: null, gz: false });
    let u8 = e.bytes || new Uint8Array(0), gz = false;
    for (let i = 0, tries = 0; i < Math.min(u8.length - 3, 4096) && tries < 3; i++) {
      if (u8[i] === 0x1f && u8[i + 1] === 0x8b && u8[i + 2] === 0x08) { tries++; const d = await gunzipAt(u8, i); if (d) { u8 = d; gz = true; break; } }
    }
    const text = new TextDecoder('utf-8', { fatal: false }).decode(u8);
    return (e.dec = { text, raw: u8, gz });
  }
  const netStrings = (text) => (text.match(/[^\u0000-\u001f\u007f-\u009f�]{3,}/g) || []).map((x) => x.trim()).filter((x) => x.length >= 3);
  async function netDiagnose() {
    const NET = window.__ttNet, out = [];
    out.push('TikTok Live 小助手 · 網路診斷 · v' + VER + ' · ' + new Date().toISOString());
    if (!NET) { out.push('沒有網路記錄（腳本太晚載入）：請重新整理 TikTok 頁面再試'); return out.join('\n'); }
    out.push(`recording for ${Math.round((Date.now() - NET.t0) / 1000)}s · buffered ${NET.buf.length} msgs / ${Math.round(NET.bytes / 1024)} KB`);
    out.push(`wire: frames=${wire.frames} bad=${wire.bad} chat=${wire.all.length} alive=${wireAlive()} chatWire=${chatWire()} lastFrame=${wire.lastFrame ? hhmmss(wire.lastFrame) : '-'}`);
    out.push('wire methods: ' + JSON.stringify(wire.methods));
    out.push('wire kinds: ' + JSON.stringify(wire.kinds));
    out.push('wire ends: ' + JSON.stringify(wire.ends.slice(-6).map((e) => [hhmmss(e.t), e.no || '?', e.winner, e.price, e.listing || ''])));
    out.push('wire paids: ' + JSON.stringify(wire.paids.slice(-6).map((b) => [hhmmss(b.t), b.no, b.name, b.price])));
    out.push('wire fails: ' + JSON.stringify(wire.fails.slice(-6).map((b) => [hhmmss(b.t), b.no, b.name, b.price])));
    out.push('wire bids: ' + JSON.stringify(wire.bids.slice(-6).map((b) => [hhmmss(b.t), b.no, b.name, b.price])));
    out.push('wire last chats: ' + JSON.stringify(wire.all.slice(-6).map((c) => [hhmmss(c.t), c.name, c.msg])));
    out.push('', '== WebSockets ==');
    if (!NET.socks.length) out.push('(none seen on the page — the connection may live in a worker)');
    for (const s of NET.socks) out.push(`${s.url}  via=${s.how} msgs=${s.n} (binary ${s.bin}) bytes=${s.bytes} opened=${hhmmss(s.t)} last=${s.last ? hhmmss(s.last) : '-'} closed=${s.closed ? hhmmss(s.closed) + ' code ' + s.code : 'no'}${s.err ? ' error=' + hhmmss(s.err) : ''}`);
    out.push(`polls: ok=${wire.polls || 0} bad=${wire.pollBad || 0} last=${wire.lastPoll ? hhmmss(wire.lastPoll) : '-'} text-mode=${NET.pollText || 0}`);
    out.push('mute list: ' + JSON.stringify(String(fset.mute || '').split('\n').filter(Boolean)));
    out.push('', '== HTTP endpoints (fetch/XHR) ==');
    for (const [k, v] of Object.entries(NET.http).sort((a, b) => b[1] - a[1]).slice(0, 40)) out.push(`${v}×  ${k}`);
    try {
      const res = performance.getEntriesByType('resource').map((r) => r.name).filter((n) => /webcast|\/im\/|frontier|wss?:/i.test(n));
      const uniq = [...new Set(res.map((n) => { try { const x = new URL(n); return x.origin + x.pathname; } catch (e) { return n.split('?')[0]; } }))];
      out.push('', '== resource timing (webcast / im) ==', ...uniq.slice(0, 30));
    } catch (e) { /* 空 */ }
    // 畫面上現在看得到的留言、付款紀錄、得標卡片 → 拿來在網路資料裡找
    const cl = chatLists();
    const cm = listItems(cl.comments, true).map((it) => parseComment((it.innerText || '').trim(), it)).filter(Boolean).slice(-8);
    const sys = listItems(cl.system).map((it) => sysMatch(it.innerText)).filter(Boolean).slice(-4);
    const card = readAuctionCard();
    const needles = [];
    for (const c of cm) { needles.push({ what: 'comment', a: c.name, b: c.msg }); }
    for (const m of sys) needles.push({ what: 'paid', a: cleanName(m[1]), b: m[2] });
    if (card && card.who) needles.push({ what: 'card-' + card.status, a: card.who, b: card.no });
    out.push('', '== visible on screen ==', ...needles.map((n) => `${n.what}: ${JSON.stringify(n.a)} / ${JSON.stringify(n.b)}`));
    // 解碼全部記錄
    const decs = [];
    for (const e of NET.buf) decs.push({ e, d: await netDecode(e) });
    out.push('', '== where the on-screen data appears ==');
    const score = new Map(); // channel → hits
    const hitMsgs = [];
    for (const n of needles) {
      const name = String(n.a || ''), msg = String(n.b || '');
      const hits = decs.filter(({ d }) => name.length >= 2 && d.text.includes(name) && (msg.length < 2 || d.text.includes(msg)));
      const nameOnly = hits.length ? [] : decs.filter(({ d }) => name.length >= 3 && d.text.includes(name));
      const chans = [...new Set((hits.length ? hits : nameOnly).map(({ e }) => e.src + ' ' + e.url))];
      out.push(`${n.what} ${JSON.stringify(name)}: ${hits.length ? 'name+text in ' + hits.length : nameOnly.length ? 'name only in ' + nameOnly.length : 'NOT FOUND'}${chans.length ? ' → ' + chans.join(' | ') : ''}`);
      for (const h of hits) { const k = h.e.src + ' ' + h.e.url; score.set(k, (score.get(k) || 0) + 1); if (!hitMsgs.includes(h)) hitMsgs.push(h); }
    }
    // 樣本：命中的訊息（最多 4 條）+ 每條連線最近 2 條
    const dump = (title, { e, d }) => {
      out.push('', `--- ${title} · ${e.src} ${e.url} · ${new Date(e.t).toISOString().slice(11, 19)} · ${e.kind} len=${e.full}${d.gz ? ' (gzip inside → ' + (d.raw ? d.raw.length : 0) + ')' : ''}${e.full > e.len ? ' TRUNCATED' : ''}`);
      if (e.kind === 'text') out.push(d.text.slice(0, 6000));
      else {
        out.push('strings: ' + JSON.stringify(netStrings(d.text).slice(0, 220)));
        out.push('base64(first 3000 bytes' + (d.gz ? ', after gunzip' : '') + '): ' + b64(d.raw.subarray(0, 3000)));
        if (d.gz && e.bytes) out.push('base64(frame head 200 bytes): ' + b64(e.bytes.subarray(0, 200)));
      }
    };
    out.push('', '== samples: messages containing on-screen data ==');
    hitMsgs.sort((x, y) => (x.e.full || 0) - (y.e.full || 0));
    for (const h of hitMsgs.slice(0, 4)) dump('HIT', h);
    if (!hitMsgs.length) out.push('(none)');
    // 留言以外的訊息樣本（拍賣 / 得標 / 訂單的格式要靠這個）
    out.push('', '== wire samples by method (non-chat) ==');
    const boring = /^Webcast(Member|Like|RoomUserSeq|Social|Gift|RankUpdate|RankText|InRoomBanner|LinkMic|Barrage|Envelope|LiveIntro|Caption|ImDelete|Hourly|Unauthorized|Control|RoomVerify|Poll|Emote|Goal|MsgDetect|LinkLayer|Link|Guide|PerceptionMessage|WallpaperRoomEvent)/;
    for (const [name, arr] of Object.entries(wire.samples)) {
      if (boring.test(name)) continue;
      for (const sm of arr) {
        out.push('', `--- METHOD ${name} · ${hhmmss(sm.t)} · len=${sm.full}`);
        out.push('strings: ' + JSON.stringify(netStrings(new TextDecoder('utf-8', { fatal: false }).decode(sm.b)).filter((x) => !/^https?:|tiktokcdn/.test(x)).slice(0, 120)));
        out.push('base64: ' + b64(sm.b.subarray(0, 4500)));
      }
    }
    // frontier 連線：內容是 JSON，按欄位分組，每組留最後一條（找拍賣 / 訂單事件）
    out.push('', '== frontier payload shapes ==');
    const shapes = new Map();
    for (const { e, d } of decs) {
      if (e.src !== 'ws' || !/frontier/.test(e.url) || !d.raw) continue;
      const top = pbFields(d.raw); const p8 = top && pbGet(top, 8); if (!p8 || !p8.b) continue;
      const txt = pbStr(p8.b); let keys = '(not json)';
      try { keys = Object.keys(JSON.parse(txt)).sort().join(','); } catch (er) { /* 空 */ }
      const g = shapes.get(keys) || { n: 0 }; g.n++; g.last = txt; g.t = e.t; shapes.set(keys, g);
    }
    for (const [k, g] of shapes) out.push('', `${g.n}× keys=[${k.slice(0, 300)}] last ${hhmmss(g.t)}:`, g.last.slice(0, 2500));
    out.push('', '== samples: latest per channel ==');
    const byChan = new Map();
    for (const x of decs) { const k = x.e.src + ' ' + x.e.url; if (!byChan.has(k)) byChan.set(k, []); byChan.get(k).push(x); }
    for (const [k, arr] of byChan) {
      if (!/^ws /.test(k) && !score.get(k) && !/auction|message\/chat|activity|order|\/pin|im\/fetch/.test(k)) continue;
      out.push('', `## ${k} · ${arr.length} buffered · hits ${score.get(k) || 0}`);
      for (const x of arr.slice(-2)) dump('LAST', x);
    }
    return out.join('\n');
  }

  // 面板底部：資料來源（綠點 = 直接獲取，紅點 = 看屏幕）
  function paintSrc() {
    const el = root && root.querySelector && root.querySelector('#ttf-src'); if (!el) return;
    let direct = false; try { direct = wireAlive(); } catch (e) { /* 還沒初始化 */ }
    // 腳本自己用了多少 CPU（佔一個核心的 %）和目前開了幾個直播間分頁，直接顯示在面板底部
    let pct = 0, tabs = 1; try { pct = perfNow(); tabs = tabsN(); } catch (e) { /* 空 */ }
    const sig = direct + '|' + lang() + '|' + pct.toFixed(1) + '|' + tabs;
    if (el.dataset.sig === sig) return; el.dataset.sig = sig;
    const c = direct ? '#16a34a' : '#ef4444', pc = pct >= 8 ? '#ef4444' : pct >= 3 ? '#d97706' : '#6b7280';
    el.title = L(`腳本用量 ${pct.toFixed(1)}%（佔一個 CPU 核心），目前開了 ${tabs} 個分頁。長期低於 3% 就不是腳本造成卡頓`, `Script load ${pct.toFixed(1)}% of one core, ${tabs} tab(s) open`);
    el.innerHTML = `<i style="background:${c}"></i><span style="color:${c}">${direct ? L('直接獲取', 'Direct feed') : L('看屏幕', 'Screen')}</span><span style="color:${pc};margin-left:8px;font-size:11px">${L('腳本', 'CPU')} ${pct.toFixed(1)}%${tabs > 1 ? ' · ' + tabs + L('分頁', ' tabs') : ''}</span>`;
  }
  setInterval(() => { try { paintSrc(); } catch (e) { /* 空 */ } }, 2000);

  /* ---- 檢查更新 ----
     Tampermonkey 本身會按 @updateURL 自動更新（預設每天查一次）。這裡另外：
     載入後每 6 小時自己看一次 GitHub 上的版本號，有新版就在面板底部提示；也可以手動按「檢查更新」。 */
  const UPDATE_URL = 'https://raw.githubusercontent.com/bunnyle/tiktok-templisting-autoupload/main/tiktok-templisting-autoupload.user.js';
  const verCmp = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0 ? 1 : -1; } return 0; };
  let updBusy = false, updNote = '';
  function paintUpd() {
    const el = root && root.querySelector && root.querySelector('#ttf-upd'); if (!el) return;
    const nv = state.updRemote;
    const has = nv && verCmp(nv, VER) > 0;
    el.textContent = updBusy ? L('檢查中…', 'Checking…') : has ? L(`🆕 有新版 v${nv}，點這裡更新`, `🆕 v${nv} available — click to update`) : (updNote || L('檢查更新', 'Check for updates'));
    el.style.color = has ? '#e5132f' : '';
    el.style.fontWeight = has ? '700' : '';
  }
  async function checkUpdate(manual) {
    if (updBusy) return;
    updBusy = true; updNote = ''; paintUpd();
    try {
      const r = await fetch(UPDATE_URL + '?t=' + Date.now(), { cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const m = (await r.text()).slice(0, 4000).match(/@version\s+([\d.]+)/);
      if (!m) throw new Error('no version');
      state.updRemote = m[1]; state.updAt = Date.now(); saveState();
      if (manual && verCmp(m[1], VER) <= 0) { updNote = L('✓ 已是最新版', '✓ Up to date'); setTimeout(() => { updNote = ''; paintUpd(); }, 6000); }
    } catch (e) {
      LOG('檢查更新失敗', e);
      if (manual) { updNote = L('這個頁面查不到，已在新分頁打開更新頁', 'Can\'t check from this page — opened the update page'); try { window.open(UPDATE_URL, '_blank'); } catch (e2) { /* 空 */ } setTimeout(() => { updNote = ''; paintUpd(); }, 8000); }
    } finally { updBusy = false; paintUpd(); }
  }
  const updTick = () => { if (!state.updAt || Date.now() - state.updAt > 6 * 3600e3) checkUpdate(false); };
  licLoad(); setTimeout(logPrune, 6000);
  setTimeout(updTick, 8000);
  /* ---- 審核結果監看：提交後 TikTok 會先審核 listing（Under review），失敗會顯示「Review failed」→ 彈出提示 ---- */
  const reviewSeen = new Set();
  let reviewBase = false;
  function reviewBanner(names) {
    let el = document.getElementById('ttf-review-alert');
    if (!el) {
      el = document.createElement('div'); el.id = 'ttf-review-alert';
      el.style.cssText = 'position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:2147483647;max-width:min(560px,92vw);background:#fff1f0;border:2px solid #e5342b;color:#a8071a;border-radius:12px;padding:14px 18px;box-shadow:0 8px 30px rgba(0,0,0,.35);font:600 14px/1.5 -apple-system,Segoe UI,sans-serif';
      document.body.appendChild(el);
    }
    el.innerHTML = '';
    const h = document.createElement('div'); h.textContent = L('❌ TikTok 審核沒通過（Review failed）', '❌ TikTok review failed');
    h.style.cssText = 'font-size:16px;margin-bottom:6px';
    const p = document.createElement('div'); p.style.cssText = 'font-weight:500;white-space:pre-wrap;max-height:40vh;overflow:auto';
    p.textContent = names.map((n) => '・' + n).join('\n') + '\n' + L('請到 LIVE 清單那一項按「Edit and submit again」修改後重新提交。', 'Open that item in the LIVE list and press “Edit and submit again”.');
    const b = document.createElement('button'); b.textContent = L('知道了', 'Got it');
    b.style.cssText = 'margin-top:10px;padding:6px 16px;border:0;border-radius:8px;background:#e5342b;color:#fff;font-weight:700;cursor:pointer';
    b.onclick = () => el.remove();
    el.append(h, p, b);
  }
  function beep() {
    try { const ac = new (window.AudioContext || window.webkitAudioContext)(), o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = 880; g.gain.value = 0.15; o.connect(g); g.connect(ac.destination); o.start(); setTimeout(() => { o.stop(); ac.close(); }, 450); } catch (e) { /* 瀏覽器不讓出聲就算了 */ }
  }
  // 只在「提交後 5 分鐘內」才掃描（平常完全不跑），而且只掃文字節點，不遍歷整頁元素，省記憶體和 CPU
  let reviewUntil = 0, reviewTimer = null;
  function scanReview() {
    const found = [];
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      if (!n.nodeValue || !/review\s*failed|審核失敗|审核失败/i.test(n.nodeValue)) continue;   // 空格可能是不換行空格 U+00A0
      const h = n.parentElement;
      if (!h || h.closest('#ttfill-panel, #ttf-review-alert')) continue;
      let card = h, name = '';
      for (let i = 0; i < 8 && card && card.parentElement && card !== document.body; i++, card = card.parentElement) {
        const t = card.innerText || '';
        const m = t.match(/^\s*#\d+\s+(.+)$/m);
        if (m && /Starting/i.test(t)) { name = m[1].trim(); break; }
      }
      found.push(name || L('（找不到名稱，請看 LIVE 清單）', '(name not found — check the LIVE list)'));
    }
    const fresh = [...new Set(found)].filter((n) => !reviewSeen.has(n));
    fresh.forEach((n) => reviewSeen.add(n));
    if (!reviewBase) { reviewBase = true; return; }   // 剛開始監看時頁面上本來就有的失敗項目不提醒，只提醒之後新出現的
    if (!fresh.length) return;
    LOG('審核失敗', fresh);
    for (const n of fresh) {
      const r = state.rows.find((x) => normNm(x.name) === normNm(n));
      if (r) r.status = '❌ ' + L('TikTok 審核沒通過（Review failed），到 LIVE 清單按 Edit and submit again', 'TikTok review failed — press “Edit and submit again” in the LIVE list');
    }
    try { saveState(); render(); } catch (e) { /* 空 */ }
    reviewBanner(fresh); beep();
  }
  // 提交時呼叫：開始（或延長）5 分鐘的審核監看；5 分鐘後計時器自己停掉
  function armReview() {
    reviewUntil = Date.now() + 5 * 60e3;
    if (reviewTimer) return;
    reviewBase = false; reviewSeen.clear();
    try { scanReview(); } catch (e) { /* 空 */ }   // 先掃一次當基準：把已經存在的失敗項目記下來，不算新的
    reviewTimer = setInterval(() => {
      if (Date.now() > reviewUntil) { clearInterval(reviewTimer); reviewTimer = null; return; }
      try { scanReview(); } catch (e) { /* 空 */ }
    }, 4000);
  }

  setInterval(updTick, 30 * 60e3);
  function paintLic() {
    const el = $('ttf-lic'); if (!el) return;
    if (!LIC_ON) { el.className = 'lic'; el.innerHTML = ''; return; }
    el.className = 'lic on';
    const d = (t) => new Date(t).toLocaleDateString();
    if (licInfo && licInfo.exp > Date.now()) {
      const life = !state.licExp;
      el.innerHTML = `<div class="st pro">✓ ${L('已授權', 'Licensed')} · ${life ? L('買斷（永久）', 'Lifetime') : L('月費 · 到期 ', 'Monthly · expires ') + d(state.licExp)}</div>
        <button class="btn ghost" id="ttf-licre">${L('立即續期', 'Renew now')}</button><button class="btn ghost" id="ttf-licoff">${L('解除此設備', 'Release this device')}</button><div class="lm">${licMsg}</div>`;
      $('ttf-licre').onclick = () => licOpen('refresh');
      $('ttf-licoff').onclick = () => { if (confirm(L('解除後這台設備需要重新輸入授權碼。確定？', 'This device will need the code again. Continue?'))) licOpen('deactivate'); };
    } else {
      el.innerHTML = `<div class="st">${L('免費版', 'Free plan')} · ${L(`今天還可上架 ${freeLeft()} 個 · 評論區功能已鎖定`, `${freeLeft()} listing left today · comment tools locked`)}</div>
        <input id="ttf-liccode" placeholder="XXXX-XXXX-XXXX" value="${state.licCode || ''}" spellcheck="false"><button class="btn dark" id="ttf-licgo">${L('啟用授權碼', 'Activate')}</button><div class="lm">${licMsg}</div>`;
      $('ttf-licgo').onclick = () => { const c = $('ttf-liccode').value.trim(); if (!c) { licMsg = L('先輸入授權碼', 'Enter your license code first'); paintLic(); return; } state.licCode = c; saveState(); licOpen('activate', c); };
    }
  }
  /* ---- 建立整個面板（切換語言時重建） ---- */
  function buildUI() {
    root.innerHTML = html();
    $('ttf-lang').value = lang();
    $('card').classList.toggle('min', !!state.min);
    $('ttf-min').textContent = state.min ? '+' : '–';
    paintSrc(); paintUpd(); licListeners = [paintLic]; paintLic();
    $('ttf-upd').onclick = () => { if (state.updRemote && verCmp(state.updRemote, VER) > 0) { window.open(UPDATE_URL, '_blank'); } else checkUpdate(true); };

    // 分頁
    const tabs = root.querySelectorAll('.tabs button');
    const selTab = (t) => {
      curTab = t;
      tabs.forEach((x) => x.classList.toggle('on', x.dataset.t === t));
      $('tab-go').classList.toggle('hide', t !== 'go');
      $('tab-lib').classList.toggle('hide', t !== 'lib');
      $('tab-live').classList.toggle('hide', t !== 'live');
      $('tab-ann').classList.toggle('hide', t !== 'ann');
    };
    tabs.forEach((t) => (t.onclick = () => selTab(t.dataset.t)));
    selTab(curTab);

    // 收起 / 展開、語言
    $('ttf-min').onclick = (e) => { e.stopPropagation(); setMin(!state.min); };
    $('ttf-lang').onchange = (e) => { if (busy) return; state.lang = e.target.value; saveState(); buildUI(); };

    // 拖動標題列移動面板；雙擊收起 / 展開
    const hd = $('hd');
    hd.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button, select')) return;
      const r = host.getBoundingClientRect(), ox = e.clientX - r.left, ob = r.bottom - e.clientY;
      hd.setPointerCapture(e.pointerId);
      const move = (ev) => { state.pos = place(ev.clientX - ox, window.innerHeight - ev.clientY - ob); };
      const up = () => { hd.removeEventListener('pointermove', move); hd.removeEventListener('pointerup', up); saveState(); };
      hd.addEventListener('pointermove', move); hd.addEventListener('pointerup', up);
    });
    hd.addEventListener('dblclick', (e) => { if (!e.target.closest('button, select')) setMin(!state.min); });

    // 今天上架
    paintFields(); paintEls();
    $('ttf-seg').querySelectorAll('button').forEach((bt) => {
      bt.onclick = () => {
        const on = !bt.classList.contains('on');
        $('ttf-seg').querySelectorAll('button').forEach((x) => x.classList.toggle('on', on && x === bt));
        root.querySelectorAll('.subv').forEach((v) => v.classList.toggle('hide', !(on && v.dataset.v === bt.dataset.v)));
        if (on && bt.dataset.v === 'chat') paintLogs();
      };
    });
    if (typeof teamInit === 'function') teamInit();
    $('ttf-logdl').onclick = async () => { const el = $('ttf-livemsg'); el.textContent = await logDownloadNow(document); el.className = 'msg'; };
    updFmtPrev();
    paintLogs(); if (!logTimer) logTimer = setInterval(() => { if ($('ttf-loglist') && $('ttf-loglist').offsetParent) paintLogs(); }, 10000);
    const inFilter = (x) => { const q = norm($('ttf-q').value); return !q || norm(x.name + ' ' + x.cat).includes(q); };
    $('ttf-all').onclick = () => { state.lib.filter(inFilter).forEach((x) => (x.sel = true)); saveState(); renderPick(); };
    $('ttf-none').onclick = () => { state.lib.filter(inFilter).forEach((x) => (x.sel = false)); saveState(); renderPick(); };
    $('ttf-q').oninput = renderPick;
    $('ttf-lq').oninput = renderLib;
    $('ttf-edit').onclick = () => { showSetup = true; showView(); };
    $('ttf-gen').onclick = () => {
      const sel = state.lib.filter((x) => x.sel);
      if (!sel.length) { $('ttf-selcount').textContent = L('⚠️ 先勾選要上的商品', '⚠️ Select products first'); return; }
      if (busy) return;
      state.runPt = ptLabel(); state.runDate = dateStr();
      showSetup = false;
      const dq = String(state.qty || '').trim();
      state.rows = sel.map((x) => ({ name: applyTpl(x.name), cat: x.cat, weight: x.weight, h: x.h, w: x.w, l: x.l, battery: !!x.battery, qty: x.qty || dq, qtyDef: !x.qty, img: x.img || '', libId: x.id, tpl: x.name, status: '待填' }));
      state.idx = 0; saveState(); render();
      setMsg(L(`已生成 ${sel.length} 個，按「全部自動上架」開始`, `${sel.length} items ready — press “Auto-upload all” to start`));
    };
    $('ttf-run').onclick = () => {
      if (busy) { stopFlag = true; const rb = $('ttf-run'); rb.disabled = true; rb.textContent = L('停止中…做完這一個就停', 'Stopping after the current one…'); return; }
      runAll();
    };
    $('ttf-go').onclick = fillNext;
    $('ttf-skip').onclick = () => { if (busy) return; if (state.idx < state.rows.length) state.idx = Math.min(state.idx + 1, state.rows.length); saveState(); render(); };
    $('ttf-back').onclick = () => { if (busy) return; if (state.idx > 0) state.idx--; saveState(); render(); };
    $('ttf-auto').onchange = (e) => { state.auto = e.target.checked; saveState(); };

    // 商品庫
    $('ttf-add').onclick = () => { editing = 'new'; renderLib(); };
    $('ttf-diag').onclick = async () => {
      const txt = diagnose();
      LOG(txt);
      $('ttf-in').value = txt;
      try { await navigator.clipboard.writeText(txt); alertMsg(L('診斷結果已複製，直接貼給 Claude', 'Diagnostics copied — paste them to Claude')); }
      catch (e) { alertMsg(L('診斷結果在上面輸入框裡，全選複製後貼給 Claude', 'Diagnostics are in the box above — copy and paste them to Claude'), 'warn'); }
    };

    // 自動公告
    annLog = (m, t) => { const el = $('ttf-annmsg'); if (!el) return; el.textContent = `${hhmmss(Date.now())}  ${m}`; el.className = 'msg ' + (t || ''); };
    renderAnn = () => {
      if (!$('ttf-annlist')) return;
      $('ttf-anngo').textContent = ann.on ? L('■ 停止自動公告', '■ Stop announcements') : L('▶ 開始自動公告', '▶ Start announcements');
      $('ttf-anngo').className = 'btn block big ' + (ann.on ? 'stop' : 'primary');
      $('ttf-anndot').classList.toggle('on', !!ann.on);
      const onN = ann.items.filter((x) => x.on && x.text.trim()).length;
      $('ttf-annstat').textContent = ann.on ? L('自動公告中…', 'Announcing…') : L('未開始', 'Stopped');
      updAnnSub();
      $('ttf-annjit').checked = !!ann.jitter; $('ttf-annvary').checked = !!ann.vary;
      const box = $('ttf-annlist'); box.innerHTML = '';
      if (!ann.items.length) box.innerHTML = `<div class="empty">${L('按「＋ 新增」加入公告內容', 'Press “＋ Add” to write an announcement')}</div>`;
      $('ttf-anncount').textContent = ann.items.length ? `${ann.items.filter((x) => x.on && x.text.trim()).length} / ${ann.items.length}` : '';
      ann.items.forEach((it, k) => {
        const d = document.createElement('div');
        const isEdit = annEditing === it.id;
        d.className = 'an' + (it.on ? '' : ' off') + (isEdit ? ' editing' : '');
        if (isEdit) {
          d.innerHTML = `<textarea maxlength="100" placeholder="${L('公告內容（最多 100 字）', 'Announcement (max 100 characters)')}">${escapeHtml(it.text)}</textarea>
            <div class="an-btns"><span class="tag t-muted cnt">${it.text.length}/100</span><span class="grow"></span>
              <button class="btn ghost sm" data-a="cancel">${L('取消', 'Cancel')}</button><button class="btn primary sm" data-a="save">${L('保存', 'Save')}</button></div>`;
          const ta = d.querySelector('textarea'), cnt = d.querySelector('.cnt');
          ta.oninput = () => { cnt.textContent = ta.value.length + '/100'; cnt.className = 'tag cnt ' + (ta.value.length >= 100 ? 't-err' : 't-muted'); };
          d.querySelector('[data-a=save]').onclick = () => { it.text = ta.value.slice(0, 100).trim(); annEditing = null; if (!it.text) ann.items.splice(k, 1); saveState(); renderAnn(); };
          d.querySelector('[data-a=cancel]').onclick = () => { annEditing = null; if (!it.text) ann.items.splice(k, 1); saveState(); renderAnn(); };
          setTimeout(() => { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }, 0);
        } else {
          d.innerHTML = `<div class="an-top"><label class="switch" title="${L('開啟 / 關閉', 'On / off')}"><input type="checkbox" ${it.on ? 'checked' : ''}></label>
              <div class="an-text ${it.text ? '' : 'empty'}" title="${escapeHtml(it.text)}">${escapeHtml(it.text) || L('（空白）', '(empty)')}</div></div>
            <div class="an-meta"><span class="tag t-muted">${it.text.length}/100</span>
              ${it.sent ? `<span class="tag t-ok">${L('已發', 'Sent')} ${it.sent} · ${hhmmss(it.lastAt)}</span>` : ''}
              ${it.fail ? `<span class="tag t-warn">${L('被拒', 'Rejected')} ${it.fail}</span>` : ''}</div>
            <div class="an-btns"><button class="btn ghost sm" data-a="send">${L('發送', 'Send')}</button><button class="btn ghost sm" data-a="edit">${L('編輯', 'Edit')}</button><button class="btn ghost sm danger" data-a="del">${L('刪除', 'Delete')}</button></div>`;
          d.querySelector('input[type=checkbox]').onchange = (e) => { it.on = e.target.checked; d.classList.toggle('off', !it.on); saveState(); updAnnSub(); $('ttf-anncount').textContent = `${ann.items.filter((x) => x.on && x.text.trim()).length} / ${ann.items.length}`; };
          const sb = d.querySelector('[data-a=send]');
          sb.onclick = async () => { if (!it.text.trim() || annBusy) return; sb.disabled = true; sb.textContent = L('發送中…', 'Sending…'); await sendAnnouncement(it, true); renderAnn(); };
          d.querySelector('[data-a=edit]').onclick = () => { annEditing = it.id; renderAnn(); };
          const del = d.querySelector('[data-a=del]');
          del.onclick = () => { if (!del.dataset.c) { del.dataset.c = 1; del.classList.add('confirm'); del.textContent = L('確認刪除', 'Confirm'); setTimeout(() => { delete del.dataset.c; del.classList.remove('confirm'); del.textContent = L('刪除', 'Delete'); }, 3000); return; } ann.items.splice(k, 1); saveState(); renderAnn(); };
        }
        box.appendChild(d);
      });
    };
    updAnnSub = () => {
      const onN = ann.items.filter((x) => x.on && x.text.trim()).length;
      const left = ann.on ? Math.max(0, Math.ceil((annNext - Date.now()) / 1000)) : 0;
      $('ttf-annsub').textContent = L(`${onN} 條開啟`, `${onN} on`) + (ann.on ? L(` · 下一條約 ${left} 秒後`, ` · next in ~${left}s`) : '') +
        ((ann.backoff || 1) > 1 ? L(` · 間隔暫時 ×${(+ann.backoff).toFixed(1)}`, ` · interval ×${(+ann.backoff).toFixed(1)} for now`) : '');
    };
    $('ttf-annmins').value = ann.mins;
    $('ttf-annmins').onchange = (e) => { const v = parseFloat(e.target.value); if (v >= 1) { ann.mins = v; saveState(); } else e.target.value = ann.mins; };
    $('ttf-annjit').onchange = (e) => { ann.jitter = e.target.checked; saveState(); };
    $('ttf-annvary').onchange = (e) => { ann.vary = e.target.checked; saveState(); };
    $('ttf-anngo').onclick = () => { if (ann.on) annStop(); else { if (!ann.items.some((x) => x.on && x.text.trim())) { annLog(L('先新增並開啟至少一條公告', 'Add and switch on at least one announcement first'), 'warn'); return; } annStart(); } };
    $('ttf-annadd').onclick = () => { const it = { id: uid(), text: '', on: true }; ann.items.push(it); annEditing = it.id; saveState(); renderAnn(); };
    renderAnn();

    // 直播檢測
    renderLive = () => {
      const box = $('ttf-livelist'); if (!box) return;
      const q = norm($('ttf-liveq').value);
      $('ttf-livego').textContent = live.on ? L('■ 停止檢測', '■ Stop detecting') : L('▶ 開始檢測', '▶ Start detecting');
      $('ttf-livego').className = 'btn block big ' + (live.on ? 'stop' : 'primary');
      $('ttf-livedot').classList.toggle('on', !!live.on);
      const n = live.orders.length, paid = live.orders.filter((o) => o.paid).length, rep = live.orders.filter((o) => o.replies.length).length;
      $('ttf-livestat').textContent = live.on ? L('檢測中…', 'Detecting…') : L('未開始', 'Stopped');
      $('ttf-livesub').textContent = L(`${n} 單 · 已付款 ${paid} · 有回覆 ${rep}`, `${n} orders · ${paid} paid · ${rep} with replies`);
      box.innerHTML = '';
      const win = Math.max(0.5, +live.mins || 3) * 60000;
      [...live.orders].reverse().forEach((o) => {
        if (q && !norm(`#${o.no} ${o.winner} ${o.listing}`).includes(q)) return;
        const d = document.createElement('div');
        d.className = 'lo';
        const left = o.at + win - Date.now();
        d.innerHTML = `<div class="h"><span class="no">#${escapeHtml(o.no)}</span><span class="who" title="${escapeHtml(o.winner)}">${escapeHtml(o.winner)}</span>
            ${o.price ? `<span class="tag t-muted">$${escapeHtml(o.price)}</span>` : ''}
            ${o.paid ? `<span class="tag t-ok">${L('已付款', 'Paid')}</span>` : o.payFail ? `<span class="tag t-fail" title="${L('TikTok 通知付款失敗', 'TikTok reported a payment failure')} ${hhmmss(o.payFailAt)}">${L('付款失敗', 'Payment failed')}${o.payFail > 1 ? ' ×' + o.payFail : ''}</span>` : ''}
            <span class="tag ${left > 0 ? 't-info' : 't-muted'}" data-left="${o.at + win}">${left > 0 ? Math.ceil(left / 1000) + 's' : L('已結束', 'Closed')}</span>
            <button class="link odel" title="${L('刪除這一單', 'Delete this order')}" style="color:var(--muted);padding:0 2px">×</button></div>
          <div class="meta" title="${escapeHtml(o.listing)}">${escapeHtml(o.listing)}</div>
          <div class="meta">${L('得標', 'Won')} ${hhmmss(o.at)}${o.fromChat ? ' · ' + L('（從聊天記錄補上）', '(from chat)') : ''}</div>
          ${o.replies.length ? `<div class="rp">${o.replies.map((r) => `<div><b>${hhmmss(r.t)}</b>${r.loose ? `<span class="tag t-warn" title="${escapeHtml(L('名字近似（表情不同）：', 'Similar name (different emoji): ') + (r.from || ''))}">≈ ${escapeHtml(r.from || '')}</span> ` : ''}<span class="rm">${escapeHtml(r.msg)}</span></div>`).join('')}</div>` : ''}`;
        const od = d.querySelector('.odel');
        od.onclick = () => {
          if (!od.dataset.c) { od.dataset.c = 1; od.textContent = L('確認刪除', 'Delete?'); od.style.color = 'var(--err)'; setTimeout(() => { delete od.dataset.c; od.textContent = '×'; od.style.color = 'var(--muted)'; }, 3000); return; }
          live.orders = live.orders.filter((x) => x !== o); saveLive(); renderLive();
        };
        box.appendChild(d);
      });
      if (!box.children.length) box.innerHTML = `<div class="empty">${live.on ? L('等待得標…（畫面下方出現「won!」就會記錄）', 'Waiting for a win… (recorded when “won!” appears)') : L('按「開始檢測」後，得標和客人回覆會記錄在這裡', 'Press “Start detecting” — wins and customer replies will show here')}</div>`;
    };
    updLiveTimers = () => {
      root.querySelectorAll('#ttf-livelist [data-left]').forEach((el) => {
        const left = +el.dataset.left - Date.now();
        el.textContent = left > 0 ? Math.ceil(left / 1000) + 's' : L('已結束', 'Closed');
        el.className = 'tag ' + (left > 0 ? 't-info' : 't-muted');
      });
    };
    $('ttf-livemins').value = live.mins;
    $('ttf-livemins').onchange = (e) => { const v = parseFloat(e.target.value); if (v > 0) { live.mins = v; saveLive(); } else e.target.value = live.mins; renderLive(); };
    $('ttf-livego').onclick = () => { if (live.on) stopLive(); else startLive(true); };
    $('ttf-liveq').oninput = () => renderLive();
    $('ttf-livecsv').onclick = () => {
      const el = $('ttf-livemsg');
      if (!live.orders.length) { el.textContent = L('沒有記錄可以匯出', 'No records to export'); el.className = 'msg warn'; return; }
      // 文件名 = 場次 + 日期（從 listing 名稱結尾「- PT1 - 1110」讀，讀不到就用今天的設定）
      const ses = [];
      for (const o of live.orders) {
        const m = String(o.listing || '').match(/-\s*(PT\s*\d+)\s*-\s*(\d{3,4})\s*$/i);
        const k = m ? m[1].replace(/\s+/g, '').toUpperCase() + '_' + m[2] : '';
        if (k && !ses.includes(k)) ses.push(k);
      }
      const name = `TikTokLive_${(ses.length ? ses : [ptLabel() + '_' + today()]).join('+')}_${new Date().getFullYear()}.csv`;
      const blob = new Blob([liveCSV()], { type: 'text/csv;charset=utf-8' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      try { localStorage.setItem('ttfill_live_last', JSON.stringify({ at: Date.now(), name, orders: live.orders })); } catch (e) { /* 空 */ } // 留一份備份
      const n = live.orders.length;
      live.orders = []; saveLive(); renderLive();
      el.textContent = L(`已匯出 ${n} 單到「${name}」，記錄已清空`, `Exported ${n} orders to “${name}” and cleared the records`); el.className = 'msg ok';
    };
    $('ttf-liveclr').onclick = (e) => {
      const b = e.currentTarget;
      if (!b.dataset.c) { b.dataset.c = '1'; b.textContent = L('再按一次確認清空', 'Press again to clear'); setTimeout(() => { delete b.dataset.c; b.textContent = L('清空記錄', 'Clear records'); }, 3000); return; }
      live.orders = []; saveLive(); renderLive();
    };
    $('ttf-netdiag').onclick = async () => {
      const el = $('ttf-livemsg');
      el.textContent = L('正在整理網路記錄…', 'Collecting network records…'); el.className = 'msg';
      let txt = '';
      try { txt = await netDiagnose(); } catch (e) { txt = 'netDiagnose error: ' + (e && e.stack || e); }
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type: 'text/plain;charset=utf-8' })); a.download = `tiktok-net-diag-${stamp()}.txt`;
      document.body.appendChild(a); a.click(); a.remove();
      el.textContent = L('已下載「tiktok-net-diag-….txt」，請把這個檔案傳給 Claude（裡面有畫面上的客人名稱和留言）', 'Downloaded “tiktok-net-diag-….txt” — send that file to Claude (it contains on-screen customer names and comments)'); el.className = 'msg ok';
    };
    $('ttf-livediag').onclick = async () => {
      const txt = liveDiagnose(); LOG(txt);
      const el = $('ttf-livemsg');
      try { await navigator.clipboard.writeText(txt); el.textContent = L('直播診斷已複製，直接貼給 Claude', 'Live diagnostics copied — paste them to Claude'); el.className = 'msg ok'; }
      catch (err) { el.textContent = txt; el.className = 'msg'; }
    };
    renderLive();
    updFeedBtns = () => {
      const a = $('ttf-feedwin'), b = $('ttf-feedpip'); if (!a) return;
      const open = feed.win && !feed.win.closed;
      a.textContent = open && feed.kind === 'win' ? L('✕ 關閉評論窗', '✕ Close comments window') : L('⧉ 彈出評論窗', '⧉ Pop out comments');
      b.textContent = open && feed.kind === 'pip' ? L('✕ 關閉置頂小窗', '✕ Close on-top window') : L('📌 置頂小窗', '📌 Always-on-top');
      a.disabled = !!(open && feed.kind === 'pip'); b.disabled = !!(open && feed.kind === 'win');
    };
    const feedBtn = async (kind) => {
      if (feed.win && !feed.win.closed && feed.kind === kind) { feedClose(); return; }
      const r = await feedOpen(kind);
      const el = $('ttf-livemsg');
      if (r === 'blocked') { el.textContent = L('瀏覽器擋住了彈出窗口：請在網址列右邊允許 shop.tiktok.com 彈出窗口，再按一次', 'The browser blocked the pop-up — allow pop-ups for shop.tiktok.com (right side of the address bar) and press again'); el.className = 'msg warn'; }
      else if (r === 'locked') { el.textContent = proLock(); el.className = 'msg warn'; }
      else if (r === 'nopip') { el.textContent = L('這個 Chrome 版本不支援置頂小窗，請用「彈出評論窗」或更新 Chrome', 'This Chrome version can’t do an always-on-top window — use “Pop out comments” or update Chrome'); el.className = 'msg warn'; }
      else { el.textContent = ''; el.className = 'msg'; }
    };
    $('ttf-feedwin').onclick = () => feedBtn('win');
    $('ttf-feedpip').onclick = () => feedBtn('pip');
    if (!window.documentPictureInPicture) $('ttf-feedpip').title = L('需要 Chrome 116 或以上', 'Needs Chrome 116+');
    updFeedBtns();

    // 類目庫
    const catInfo = () => {
      $('ttf-catinfo').textContent = cats.paths.length
        ? L(`已存 ${cats.paths.length} 個類目 · 更新於 ${new Date(cats.updated).toLocaleDateString()}`, `${cats.paths.length} categories saved · updated ${new Date(cats.updated).toLocaleDateString()}`)
        : L('還沒讀取。讀取一次之後，新增商品時輸入關鍵字就能選到最準的類目。', 'Not read yet. After one read, you can pick exact categories by keyword when adding products.');
    };
    catInfo();
    const catMsg = (m, t) => { const el = $('ttf-catmsg'); el.textContent = m; el.className = 'msg ' + (t || ''); };
    let catBusy = false;
    const runCrawl = async (full) => {
      if (catBusy) { catStop = true; catMsg(L('停止中…', 'Stopping…'), 'warn'); return; }
      if (busy) { catMsg(L('正在上架，請等上架完成再讀取類目', 'Uploading in progress — read categories after it finishes'), 'warn'); return; }
      catBusy = true; busy = true;
      const btn = full ? $('ttf-catfull') : $('ttf-catup');
      const other = full ? $('ttf-catup') : $('ttf-catfull');
      const oldTxt = btn.textContent;
      btn.textContent = L('■ 停止', '■ Stop'); other.disabled = true;
      const t0 = Date.now();
      catMsg(L('正在打開 TikTok 類目清單…（讀取期間請不要操作 TikTok 頁面）', 'Opening the TikTok category list… (don’t use the TikTok page while reading)'));
      try {
        const r = await crawlCats(full, (found, total, where) => {
          const min = Math.round((Date.now() - t0) / 60000);
          catMsg(L(`讀取中… 新增 ${found} 個 · 共 ${total} 個 · ${min} 分鐘\n${where}`, `Reading… ${found} new · ${total} total · ${min} min\n${where}`));
        });
        catMsg(r.stopped ? L(`已停止：新增 ${r.found} 個，共 ${r.total} 個。下次按「讀取 / 更新」會從沒讀完的地方繼續。`, `Stopped: ${r.found} new, ${r.total} total. “Read / update” will continue where it left off.`)
                         : L(`完成 🎉 新增 ${r.found} 個，共 ${r.total} 個類目`, `Done 🎉 ${r.found} new, ${r.total} categories in total`), r.stopped ? 'warn' : 'ok');
      } catch (e) {
        LOG(e);
        catMsg(L('出錯：', 'Error: ') + e.message, 'err');
      } finally {
        catBusy = false; busy = false;
        btn.textContent = oldTxt; other.disabled = false;
        catInfo(); renderLib();
      }
    };
    // 匯出 / 匯入
    let fileMode = '';
    const pickFile = (mode) => { fileMode = mode; $('ttf-file').value = ''; $('ttf-file').click(); };
    $('ttf-catexp').onclick = () => {
      if (!cats.paths.length) { catMsg(L('類目庫是空的，先讀取一次', 'The category list is empty — read it first'), 'warn'); return; }
      downloadJSON({ type: 'ttfill-categories', version: 1, ...cats }, `tiktok-categories-${stamp()}.json`);
      catMsg(L(`已下載 ${cats.paths.length} 個類目。在別的電腦按「匯入類目庫」選這個檔案。`, `Downloaded ${cats.paths.length} categories. On another computer, press “Import categories” and pick this file.`), 'ok');
    };
    $('ttf-catimp').onclick = () => { if (!busy) pickFile('cats'); };
    // 雲端類目庫：放在 GitHub 的 categories.json，新電腦按一下就有，不用逐層讀取
    $('ttf-catcloud').onclick = async () => {
      if (busy || catBusy) return;
      const btn = $('ttf-catcloud'), oldTxt = btn.textContent; btn.disabled = true;
      catMsg(L('下載中…', 'Downloading…'));
      try {
        const r = await fetch(CAT_CLOUD_URL + '?t=' + Date.now(), { cache: 'no-store' });
        if (r.status === 404) { catMsg(L('雲端還沒有類目庫檔案（作者還沒上傳）', 'No category file in the cloud yet (the author hasn\'t uploaded it)'), 'warn'); return; }
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const before = cats.paths.length, c = await r.json(), n = mergeCats(c);
        if (n < 0) { catMsg(L('雲端檔案格式不對', 'The cloud file has the wrong format'), 'err'); return; }
        catInfo(); renderLib();
        catMsg(L(`完成 🎉 雲端共 ${c.paths.length} 個類目，新增 ${n} 個（原本 ${before} 個），現在共 ${cats.paths.length} 個`, `Done 🎉 ${c.paths.length} categories in the cloud, ${n} new (had ${before}), ${cats.paths.length} in total`), 'ok');
      } catch (e) {
        LOG('雲端類目庫下載失敗', e);
        // TikTok 頁面可能不允許連到 GitHub：改成開新分頁，存成檔案後用「匯入類目庫」
        try { window.open(CAT_CLOUD_URL, '_blank'); } catch (e2) { /* 空 */ }
        catMsg(L('這個頁面不能直接下載（' + e.message + '）。已在新分頁打開類目庫檔案：按 ⌘S / Ctrl+S 存成檔案，再按「匯入類目庫」選它。', 'This page can\'t download it directly (' + e.message + '). The category file opened in a new tab: press ⌘S / Ctrl+S to save it, then press “Import categories” and pick it.'), 'warn');
      } finally { btn.disabled = false; btn.textContent = oldTxt; }
    };
    const bk = (m, t) => { const el = $('ttf-bkmsg'); if (!el) return; el.textContent = m; el.className = 'msg ' + (t || 'ok'); };
    const bkInfo = () => { const el = $('ttf-bkinfo'); if (el) el.textContent = L(`${state.lib.length} 個商品 · ${state.imgs.length} 張圖片 · ${cats.paths.length} 個類目`, `${state.lib.length} products · ${state.imgs.length} images · ${cats.paths.length} categories`); };
    bkInfo();
    $('ttf-fullexp').onclick = async () => {
      if (busy) return;
      const btn = $('ttf-fullexp'); btn.disabled = true;
      try {
        const settings = { auc: aucGlobal(), pt: state.pt, qty: state.qty, lang: state.lang, auto: state.auto, defImg: state.defImg };
        const parts = ['{"type":"ttfill-backup","version":2,"lib":' + JSON.stringify(state.lib) + ',"cats":' + JSON.stringify(cats) + ',"settings":' + JSON.stringify(settings) + ',"images":['];
        let n = 0, miss = 0;
        for (let i = 0; i < state.imgs.length; i++) {
          const m = state.imgs[i];
          bk(L(`打包圖片… ${i + 1} / ${state.imgs.length}`, `Packing images… ${i + 1} / ${state.imgs.length}`), 'warn');
          const bl = await imgGet(m.id).catch(() => null);
          if (!bl) { miss++; continue; }
          parts.push((n ? ',' : '') + JSON.stringify({ ...m, data: await blobToDataURL(bl) })); n++;
        }
        parts.push(']}');
        const blob = new Blob(parts, { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob); a.download = `TikTok-ProductLibrary_${stamp()}.json`;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 60000);
        bk(L(`已下載：${state.lib.length} 個商品、${n} 張圖片、${cats.paths.length} 個類目（${(blob.size / 1048576).toFixed(1)} MB）${miss ? `；有 ${miss} 張圖片讀不到，已略過` : ''}`, `Downloaded: ${state.lib.length} products, ${n} images, ${cats.paths.length} categories (${(blob.size / 1048576).toFixed(1)} MB)${miss ? `; ${miss} unreadable image(s) skipped` : ''}`), miss ? 'warn' : 'ok');
      } catch (e) { LOG(e); bk(L('下載失敗：', 'Download failed: ') + e.message, 'err'); }
      btn.disabled = false;
    };
    $('ttf-fullimp').onclick = () => { if (!busy) pickFile('full'); };
    const doImport = async (e) => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      let data;
      (fileMode === 'cats' ? catMsg : bk)(L(`讀取檔案… (${(f.size / 1048576).toFixed(1)} MB，大檔案要等一會兒)`, `Reading file… (${(f.size / 1048576).toFixed(1)} MB — large files take a moment)`), 'warn');
      await new Promise((r) => setTimeout(r, 30)); // 讓提示先畫出來
      try { data = JSON.parse(await f.text()); } catch (err) { (fileMode === 'cats' ? catMsg : bk)(L('這個檔案讀不了（不是備份檔）', 'Can’t read this file (not a backup file)'), 'err'); return; }
      const c = data.type === 'ttfill-categories' ? data : data.cats;
      const lib = data.type === 'ttfill-backup' ? data.lib : Array.isArray(data) ? data : null;
      if (fileMode === 'cats') {
        const n = mergeCats(c);
        if (n < 0) { catMsg(L('這個檔案裡沒有類目庫', 'This file has no category list'), 'err'); return; }
        catMsg(L(`匯入完成：新增 ${n} 個類目，已有的跳過，共 ${cats.paths.length} 個`, `Imported: ${n} new categories (existing ones skipped), ${cats.paths.length} total`), 'ok');
      } else {
        if (!lib && !c) { bk(L('這個檔案裡沒有可匯入的資料', 'Nothing to import in this file'), 'err'); return; }
        let ni = 0, k = 0, nf = 0, lastErr = null; const imgsIn = Array.isArray(data.images) ? data.images : [];
        // 圖片用內容比對：同一張圖就算編號不同，也直接用這台已有的，不再存一份
        const { idOf } = imgsIn.length ? await libLocal() : { idOf: new Map() }, same = {};
        for (const m of imgsIn) {
          bk(L(`匯入圖片… ${++k} / ${imgsIn.length}`, `Importing images… ${k} / ${imgsIn.length}`), 'warn');
          if (!m || !m.id || !m.data || state.imgs.some((x) => x.id === m.id)) continue;
          try { const bl = await dataURLToBlob(m.data), h = hexOf(await crypto.subtle.digest('SHA-256', await bl.arrayBuffer())); if (idOf.has(h)) { same[m.id] = idOf.get(h); continue; } await imgPut(m.id, bl); idOf.set(h, m.id); state.imgs.push({ id: m.id, name: m.name, w: m.w, h: m.h }); ni++; } catch (err) { LOG('圖片匯入失敗', m.id, err); nf++; lastErr = err; }
          if (k % 4 === 0) await new Promise((r) => setTimeout(r, 0));
        }
        if (nf && ni === 0 && imgsIn.length) throw new Error(L('圖片全部寫入失敗：', 'All images failed to save: ') + (lastErr && lastErr.message || ''));
        const r = mergeLib(Array.isArray(lib) ? lib.map((x) => (x && same[x.img] ? { ...x, img: same[x.img] } : x)) : lib);
        if (data.settings && same[data.settings.defImg]) data.settings.defImg = same[data.settings.defImg];
        const n = c ? mergeCats(c) : 0;
        if (data.settings) { for (const k of ['auc', 'pt', 'qty', 'lang', 'auto', 'defImg']) if (data.settings[k] !== undefined && (k !== 'defImg' || !state.defImg)) state[k] = data.settings[k]; saveState(); }
        curTab = 'lib'; buildUI();
        bk(L(`匯入完成：商品新增 ${r.added} 個、更新 ${r.updated} 個；類目新增 ${Math.max(n, 0)} 個；圖片新增 ${ni} 張${nf ? `（${nf} 張失敗）` : ''}`, `Imported: ${r.added} products added, ${r.updated} updated; ${Math.max(n, 0)} categories, ${ni} images added`));
        return;
      }
      catInfo(); renderLib();
    };
    $('ttf-file').onchange = async (e) => {
      try { await doImport(e); } catch (err) {
        LOG('匯入失敗', err);
        (fileMode === 'cats' ? catMsg : bk)(L('匯入失敗：', 'Import failed: ') + (err && err.message || err), 'err');
      }
    };

    $('ttf-imgadd').onclick = () => { $('ttf-imgfile').value = ''; $('ttf-imgfile').click(); };
    $('ttf-imgfile').onchange = async (e) => {
      const el = $('ttf-imgmsg');
      try {
        const ids = await addImages([...e.target.files]);
        if (ids.length && !state.defImg) { state.defImg = ids[0]; saveState(); }
        el.textContent = L(`已加入 ${ids.length} 張圖片。點 ★ 設定預設圖片；在商品「編輯」裡可以指定每個商品用哪一張。`, `Added ${ids.length} image(s). Tap ★ to set the default; choose a product’s image in its “Edit” form.`);
        el.className = 'msg ok';
      } catch (err) { LOG(err); el.textContent = L('圖片加入失敗：', 'Couldn’t add the image: ') + err.message; el.className = 'msg err'; }
      renderLib();
    };

    $('ttf-catup').onclick = () => runCrawl(false);
    $('ttf-catfull').onclick = () => runCrawl(true);
    $('ttf-catdiag').onclick = async () => {
      if (!getDialog()) { catMsg(L('請先手動打開 Create temporary listing 彈窗，再按「類目診斷」', 'Open “Create temporary listing” manually first, then press “Category diagnostics”'), 'warn'); return; }
      const txt = await catDiagnose();
      LOG(txt);
      try { await navigator.clipboard.writeText(txt); catMsg(L('類目診斷已複製，直接貼給 Claude', 'Category diagnostics copied — paste them to Claude'), 'ok'); }
      catch (e) { $('ttf-in').value = txt; root.querySelector('details.tools').open = true; catMsg(L('診斷結果在「診斷 · 工具」的輸入框裡，複製後貼給 Claude', 'Diagnostics are in the box under “Diagnostics · Tools” — copy and paste them to Claude'), 'warn'); }
    };

    render();
    renderLib();
  }

  // 位置（舊版存的是 top，換算成 bottom）
  if (state.pos && state.pos.b === undefined && state.pos.y !== undefined) state.pos = { x: state.pos.x, b: Math.max(8, window.innerHeight - state.pos.y - 500) };
  buildUI();
  if (live.on) startLive();
  bgInterval(() => timed('ann', () => { if (live.on) updLiveTimers(); if (ann.on) { annTick(); try { updAnnSub(); } catch (e) { /* 面板重建中 */ } } }), 1000, 'ann');
  if (ann.on) annNext = Date.now() + 5000;
  if (state.pos) requestAnimationFrame(() => { state.pos = place(state.pos.x, state.pos.b); });
  window.addEventListener('resize', () => { if (state.pos) place(state.pos.x, state.pos.b); });

  document.addEventListener('keydown', (e) => {
    if (!e.altKey || e.metaKey || e.ctrlKey) return;
    if (e.code === 'KeyF') { e.preventDefault(); fillNext(); }
    if (e.code === 'KeyN') { e.preventDefault(); $('ttf-skip').click(); }
  }, true);

  LOG('已載入');
}
// 網路記錄要在 document-start 就裝好；面板等頁面載入後才建立
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(ttfillMain, 800));
else setTimeout(ttfillMain, document.readyState === 'complete' ? 0 : 800);
