// ==UserScript==
// @name         前台-1.2基础信息修改
// @namespace    https://tampermonkey.net/
// @version      3.0.0
// @description  前台登记页批量修改基础信息：①网络报告获取方式 ②从订单刷新体检类型。分院按账号权限显示并默认全部分院轮流查询；身份证号逐院查改、预约单号找到即停；批量预约单号按分院轮转。支持名单/订单号/单位+创建时间，整单重建、金额护栏、写后回读 + 操作日志确认。

// @match        *://checkup-register.health-100.cn/*
// @grant        none
// @run-at       document-idle

// @author       WanXin
// @publishGroup qiantai
// @publishID    qiantai-jichuxinxi
// @updateURL    https://scripts.wanxinxin.dpdns.org/qiantai/qiantai-jichuxinxi.user.js
// @downloadURL  https://scripts.wanxinxin.dpdns.org/qiantai/qiantai-jichuxinxi.user.js
// ==/UserScript==

(function () {
  'use strict';

  const LEGACY_KEY = '__SOA_BASEINFO_BATCH_V200__';
  const INSTANCE_KEY = '__SOA_BASEINFO_BATCH_V300__';
  if (window[INSTANCE_KEY]) return;
  // 页面上若还残留旧版 UI（开发注入场景），不重复叠加
  if (window[LEGACY_KEY] && document.getElementById('soa-baseinfo-batch-host')) return;
  window[INSTANCE_KEY] = true;
  window[LEGACY_KEY] = true;

  // ============================================================
  // 常量
  // ============================================================
  const API_BASE = '/checkup-hc';
  const P_LIST = '/api/checkin/query/list';
  const P_DETAIL = '/api/checkin/query/v2/orderDetail';
  const P_SAVE = '/api/checkin/saveBaseCustomerInfo';
  const P_REFRESH_TYPE = '/api/refresh/checkupType';
  const P_OPLOG = '/api/checkin/queryOperationLog';
  const P_USER_DETAIL = '/auth-mgr/api/user/detail';
  const P_BRANCH_LIST = '/checkup-store/api/branchInfo/listBranchByUser';

  const SIGN_SECRET = 'p2otita0dxrpcge6iictqu9vwyj1vn8puv315blxxzmvcpyyakskh713t2c1f57i';
  const MN_CLIENT = 'MN_REGISTER';

  const TPL_KEY = 'soa_netreport_tpl_v1';   // 沿用旧键，升级后模板不用重捕
  const CFG_KEY = 'soa_baseinfo_cfg_v2';

  // 服务端硬限制：区间 > 90 天直接报错，单次返回 > 500 行直接报错
  const SEG_DAYS = 84;
  const PAGE_SIZE = 300;
  const LIST_PAGE_SIZE = 50;

  const OP_BASE_LOG = 'UPDATEBASECUSTOMER_LOG';

  const NET_TARGETS = [
    { v: 2, label: '2 · 公司+个人查询' },
    { v: 1, label: '1 · 个人查询' },
    { v: 0, label: '0 · 不支持 / 关闭' },
  ];

  // 写入前后允许变化的字段（非业务字段，不需要报警）
  const BENIGN_DIFF = new Set([
    'updateAt', 'updateBy', 'createAt', 'createBy',
    'updateAtDate', 'customerIdentity.customer.updateAt',
    'customerIdentity.customer.updateBy',
    // 保存接口会顺带刷新服务单的审计字段，每次提交必变，不是数据问题
    'serviceOrder.updateAt', 'serviceOrder.updateBy',
    'orderExtraDTO.updateAt', 'orderExtraDTO.updateBy',
  ]);

  // 金额相关键名，用于兜底扫描：body 里出现这些键且值与详情不一致 => 拒绝写入
  const MONEY_KEY_RE = /(price|amount|money|fee|cost|settle|discount|pay)/i;

  // ============================================================
  // 通用工具
  // ============================================================
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function cookieGet(name) {
    const m = document.cookie.match(new RegExp('(^|;\\s*)' + name + '=([^;]*)'));
    return m ? decodeURIComponent(m[2]) : '';
  }

  function readJSON(key, dft) {
    try {
      const v = localStorage.getItem(key);
      return v ? JSON.parse(v) : dft;
    } catch (e) {
      return dft;
    }
  }

  function writeJSON(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch (e) { /* 隐私模式忽略 */ }
  }

  function detectBranch() {
    const c = cookieGet('branch-code');
    if (c) return c;
    try {
      const tab = sessionStorage.getItem('currentBranch');
      if (tab) {
        const o = JSON.parse(tab);
        if (o && o.branchCode) return o.branchCode;
      }
      const b = sessionStorage.getItem('branch');
      if (b) {
        const o2 = JSON.parse(b);
        if (o2 && o2.branchCode) return o2.branchCode;
      }
    } catch (e) { /* 忽略 */ }
    return 'X7';
  }

  const pad2 = (n) => String(n).padStart(2, '0');

  function fmtDay(d) {
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function fmtDateTime(d) {
    return fmtDay(d) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
  }

  function fmtStamp(d, isStart) {
    return fmtDay(d) + (isStart ? ' 00:00:00' : ' 23:59:59');
  }

  function addDays(d, n) {
    const x = new Date(d.getTime());
    x.setDate(x.getDate() + n);
    return x;
  }

  function addSeconds(d, n) {
    return new Date(d.getTime() + n * 1000);
  }

  function parseDay(s) {
    if (!s) return null;
    const p = String(s).split('-').map(Number);
    if (p.length !== 3 || !p[0]) return null;
    return new Date(p[0], p[1] - 1, p[2]);
  }

  /**
   * 把 [start, end] 切成若干段，每段最多 maxDays 天。
   * 服务端限制 90 天，这里取 84 天留余量（跨月、月末边界都不会踩线）。
   */
  function buildSegments(start, end, maxDays) {
    const segs = [];
    let s = new Date(start.getTime());
    s.setHours(0, 0, 0, 0);
    const e0 = new Date(end.getTime());
    e0.setHours(0, 0, 0, 0);
    let guard = 0;
    while (s <= e0 && guard++ < 400) {
      let e = addDays(s, maxDays - 1);
      if (e > e0) e = e0;
      segs.push([s, e]);
      s = addDays(e, 1);
    }
    return segs;
  }

  // ============================================================
  // 签名：mnsign = SHA256("MN_REGISTER" + 服务端校准毫秒 + 密钥)
  // 时间戳必须用服务端校准时间，前端存的是偏移量 login_server_local_time
  // ============================================================
  // SHA-256 常量表，供非安全上下文（crypto.subtle 不可用）时兜底
  const SHA256_K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];

  function sha256Fallback(str) {
    const rotr = (x, n) => (x >>> n) | (x << (32 - n));
    const bytes = new TextEncoder().encode(str);
    const len = bytes.length;
    const total = (((len + 9) >> 6) + 1) << 6;
    const buf = new Uint8Array(total);
    buf.set(bytes);
    buf[len] = 0x80;
    const bitLen = len * 8;
    const dv = new DataView(buf.buffer);
    dv.setUint32(total - 4, bitLen >>> 0, false);
    dv.setUint32(total - 8, Math.floor(bitLen / 4294967296), false);

    const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
      0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    const w = new Uint32Array(64);
    for (let off = 0; off < total; off += 64) {
      for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4, false);
      for (let i = 16; i < 64; i++) {
        const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
        const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
      }
      let [a, b, c, d, e, f, g, h] = H;
      for (let i = 0; i < 64; i++) {
        const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        const ch = (e & f) ^ (~e & g);
        const t1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
        const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const t2 = (S0 + maj) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0;
        d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0;
      H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
      H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0;
      H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
    }
    return H.map((x) => x.toString(16).padStart(8, '0')).join('');
  }

  async function sha256Hex(str) {
    const c = window.crypto;
    if (c && c.subtle && typeof c.subtle.digest === 'function') {
      try {
        const buf = await c.subtle.digest('SHA-256', new TextEncoder().encode(str));
        const bytes = new Uint8Array(buf);
        let out = '';
        for (let i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, '0');
        return out;
      } catch (e) { /* 落回兜底实现 */ }
    }
    return sha256Fallback(str);
  }

  function serverNow() {
    let offset = 0;
    try {
      const v = localStorage.getItem('login_server_local_time');
      if (v && !isNaN(Number(v))) offset = Number(v);
    } catch (e) { /* 忽略 */ }
    return Date.now() + offset;
  }

  async function signHeaders(branch) {
    const ts = String(serverNow());
    const sign = await sha256Hex(MN_CLIENT + ts + SIGN_SECRET);
    return {
      'Content-Type': 'application/json',
      'mnclientid': MN_CLIENT,
      'mntimestamp': ts,
      'mnsign': sign,
      'branch-code': branch,
    };
  }

  // ============================================================
  // API
  // ============================================================
  async function apiAbs(fullPath, payload, branch) {
    const headers = await signHeaders(branch);
    const res = await fetch(fullPath, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      credentials: 'include',
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch (e) { /* 非 JSON */ }
    return { status: res.status, text, json };
  }

  async function api(path, payload, branch) {
    return apiAbs(API_BASE + path, payload, branch);
  }

  function okOf(r) {
    return r && r.json && r.json.code === '000000';
  }

  function errMsg(r) {
    if (r.json) return r.json.msg || ('code=' + r.json.code);
    return 'HTTP ' + r.status + ' ' + String(r.text || '').slice(0, 80);
  }

  // ============================================================
  // 分院权限
  // ============================================================
  let branchPerms = [];            // [{ code, name, short }]
  let branchState = 'idle';        // idle | loading | ready | error
  const selectedBranches = new Set();

  function shortBranchName(name, code) {
    const s = String(name || code || '').trim();
    const short = s.replace(/^新乡/, '').replace(/分院$/, '');
    return short || code || s;
  }

  function branchByCode(code) {
    const c = String(code || '');
    return branchPerms.find((b) => b.code === c) || null;
  }

  function branchShort(code) {
    const b = branchByCode(code);
    return b ? b.short : String(code || '');
  }

  function branchFull(code) {
    const b = branchByCode(code);
    return b ? (b.name + '（' + b.code + '）') : String(code || '');
  }

  /**
   * 当前账号有权限的分院列表（页面顶部下拉的数据源）。
   * 先取用户 uid，再查 listBranchByUser；接口都走同一套签名头。
   */
  async function fetchPermittedBranches() {
    const cur = detectBranch();
    const r1 = await apiAbs(P_USER_DETAIL, {}, cur);
    if (!okOf(r1)) throw new Error('用户信息失败 ' + errMsg(r1));
    const base = ((r1.json.data || {}).base) || {};
    const uid = base.uid || ((base.auInfo || {}).uid) || '';
    if (!uid) throw new Error('用户信息缺少 uid');

    const r2 = await apiAbs(P_BRANCH_LIST, {
      pageNum: 1,
      pageSize: 1000,
      req: { clientId: MN_CLIENT, userId: uid },
    }, cur);
    if (!okOf(r2)) throw new Error('权限分院查询失败 ' + errMsg(r2));
    const arr = ((r2.json.data || {}).content) || [];
    const seen = new Set();
    const out = [];
    arr.forEach((b) => {
      const code = String(b.localCode || b.code || '').trim();
      if (!code || seen.has(code)) return;
      seen.add(code);
      const name = b.name || code;
      out.push({ code: code, name: name, short: shortBranchName(name, code) });
    });
    return out;
  }

  // ============================================================
  // 列表查询（按分院）
  // ============================================================
  /**
   * 在某分院下查登记列表。
   * order（已到检/已取消/已预约未到检）∪ hcOrder（含后期状态）取并集；
   * stopOnFirst=true 时 order 命中即停（预约单号唯一，省一次请求）。
   */
  async function queryBranch(branch, req, opts) {
    opts = opts || {};
    const services = ['order', 'hcOrder'];
    const rows = [];
    const seen = new Set();
    let lastErr = null;
    let okCount = 0;
    for (const svc of services) {
      try {
        const payload = {
          pageRequest: {
            pageNum: 1,
            pageSize: opts.pageSize || LIST_PAGE_SIZE,
            req: Object.assign({}, req, { branchCode: branch }),
          },
          serviceName: svc,
        };
        const r = await api(P_LIST, payload, branch);
        if (!okOf(r)) throw new Error('列表查询失败(' + branch + '/' + svc + ') ' + errMsg(r));
        okCount++;
        const arr = (r.json.data || {}).content || [];
        arr.forEach((row) => {
          if (row.branchCode && row.branchCode !== branch) return;
          const vid = String(row.vid || '');
          if (!vid || seen.has(vid)) return;
          seen.add(vid);
          rows.push(row);
        });
        if (opts.stopOnFirst && rows.length) break;
      } catch (e) {
        lastErr = e;
      }
    }
    if (!rows.length && !okCount && lastErr) throw lastErr;
    return rows;
  }

  // ============================================================
  // 操作日志（查询 + 写入确认）
  // ============================================================
  async function opLogFetch(branch, vid, pageSize) {
    try {
      const r = await api(P_OPLOG, {
        branchCode: branch,
        vid: String(vid),
        pageIndex: 1,
        pageSize: pageSize || 30,
      }, branch);
      if (!okOf(r)) return null;
      const d = r.json.data || {};
      const entries = Array.isArray(d.content) ? d.content : [];
      return { total: Number(d.totalSize || entries.length), entries: entries };
    } catch (e) {
      return null;
    }
  }

  function baseLogUids(snap) {
    const s = new Set();
    if (!snap) return s;
    (snap.entries || []).forEach((e) => {
      if (e && e.bussiKey === OP_BASE_LOG && e.uid) s.add(e.uid);
    });
    return s;
  }

  function parseBaseLog(e) {
    try {
      const o = JSON.parse(e.bussiJson || '{}');
      return {
        fromNet: o.fromNetworkReportType,
        toNet: o.toNetworkReportType,
        fromPhone: o.fromCustomerPhone,
        toPhone: o.toCustomerPhone,
      };
    } catch (err) {
      return null;
    }
  }

  /**
   * 写入后找新的「修改基础信息」日志。
   * 优先用 uid 集合差（最准）；拿不到写入前快照时用操作时间 >= 写入时间判断。
   */
  async function detectFreshBaseLog(branch, vid, beforeSnap, sinceStamp) {
    const after = await opLogFetch(branch, vid, 30);
    if (!after) return null;
    const oldUids = baseLogUids(beforeSnap);
    const fresh = (after.entries || []).filter((e) => {
      if (!e || e.bussiKey !== OP_BASE_LOG) return false;
      if (beforeSnap) return !!(e.uid && !oldUids.has(e.uid));
      return !!(e.operateTime && sinceStamp && e.operateTime >= sinceStamp);
    });
    if (!fresh.length) return null;
    const parsed = fresh.map((e) => ({ entry: e, json: parseBaseLog(e) })).filter((x) => x.json);
    return { entries: parsed, rawCount: fresh.length };
  }

  function describeFreshLog(fresh, ctx) {
    if (!fresh) return '';
    if (!fresh.entries.length) return '操作日志新增 ' + fresh.rawCount + ' 条';
    const hit = fresh.entries.find((x) => !ctx.doNet || Number(x.json.toNet) === Number(ctx.netTarget));
    if (!hit) return '操作日志新增 ' + fresh.entries.length + ' 条（值未对应）';
    if (ctx.doNet && hit.json.fromNet !== undefined && hit.json.fromNet !== null
      && hit.json.toNet !== undefined && hit.json.toNet !== null) {
      return '日志确认 ' + hit.json.fromNet + '→' + hit.json.toNet;
    }
    return '操作日志已确认';
  }

  async function getDetail(vid, branch) {
    const r = await api(P_DETAIL, { vid, branchCode: branch }, branch);
    if (!okOf(r)) throw new Error('详情失败 ' + errMsg(r));
    const d = r.json.data;
    // 门店传错时接口照样返回 000000，但 data 为空 —— 这里必须拦住，否则后面读字段会崩
    if (!d || !d.vid) throw new Error('该门店下查不到这条记录（vid=' + vid + '，门店=' + branch + '）');
    return d;
  }

  async function saveOrder(body, branch) {
    const r = await api(P_SAVE, body, branch);
    if (!okOf(r)) throw new Error('保存失败 ' + errMsg(r));
    return r.json;
  }

  /**
   * 从订单侧刷新体检类型（等价于页面「体检类型」右侧那个刷新图标）。
   * operType = 0 表示刷体检类型；返回订单信息，取其中的 checkupType。
   * 该接口只读不写库（已实测：调用前后 detail.checkupType 不变）。
   */
  async function refreshCheckupType(vid, soaNo, branch) {
    const r = await api(P_REFRESH_TYPE, { branchCode: branch, vid: vid, soaOrderNo: soaNo, operType: 0 }, branch);
    if (!okOf(r)) throw new Error('刷新体检类型失败 ' + errMsg(r));
    return r.json.data || {};
  }

  // ============================================================
  // 模板：appointmentTime / fetchImageType / healthCardType / basePayType
  // 这 4 个字段不在 orderDetail 里，只能从页面真实保存请求中捕获
  // ============================================================
  const TPL_FIELDS = ['appointmentTime', 'fetchImageType', 'healthCardType', 'basePayType'];

  function extractTpl(body) {
    if (!body || !body.orderExtraRequest) return null;
    const oe = body.orderExtraRequest;
    const has = TPL_FIELDS.some((k) => oe[k] !== undefined && oe[k] !== null && oe[k] !== '');
    if (!has) return null;
    const tpl = { _at: new Date().toLocaleString('zh-CN'), _soa: body.soaOrderNo || '' };
    TPL_FIELDS.forEach((k) => { tpl[k] = oe[k]; });
    return tpl;
  }

  function captureTpl(body) {
    const tpl = extractTpl(body);
    if (!tpl) return;
    const all = readJSON(TPL_KEY, {});
    if (tpl._soa) all[tpl._soa] = tpl;
    all.__default__ = tpl;
    writeJSON(TPL_KEY, all);
    if (window[INSTANCE_KEY + '_hint']) window[INSTANCE_KEY + '_hint']();
  }

  function pickTpl(soaNo) {
    const all = readJSON(TPL_KEY, {});
    if (soaNo && all[soaNo]) return { tpl: all[soaNo], exact: true };
    if (all.__default__) return { tpl: all.__default__, exact: false };
    return { tpl: null, exact: false };
  }

  // 请求层钩子：捕获页面自己发的保存请求，自动学习模板
  function installTplHooks() {
    const XHR = XMLHttpRequest.prototype;
    const origOpen = XHR.open;
    const origSend = XHR.send;

    XHR.open = function (method, url) {
      try { this.__rpUrl = String(url); } catch (e) { /* 忽略 */ }
      return origOpen.apply(this, arguments);
    };

    XHR.send = function (body) {
      try {
        if (typeof this.__rpUrl === 'string' && this.__rpUrl.indexOf('saveBaseCustomerInfo') >= 0 && typeof body === 'string') {
          captureTpl(JSON.parse(body));
        }
      } catch (e) { /* 忽略 */ }
      return origSend.apply(this, arguments);
    };

    if (typeof window.fetch === 'function') {
      const origFetch = window.fetch;
      window.fetch = function (input, init) {
        try {
          const url = typeof input === 'string' ? input : (input && input.url) || '';
          if (url.indexOf('saveBaseCustomerInfo') >= 0 && init && typeof init.body === 'string') {
            captureTpl(JSON.parse(init.body));
          }
        } catch (e) { /* 忽略 */ }
        return origFetch.apply(this, arguments);
      };
    }
  }

  // ============================================================
  // 重建整单 body
  // saveBaseCustomerInfo 是整单覆盖：少传一个字段，库里就被置空（已实测）
  // ============================================================
  function num(v) {
    if (v === null || v === undefined || v === '') return v;
    const n = Number(v);
    return isNaN(n) ? v : n;
  }

  /**
   * undefined 必须转成 null。
   * 服务端部分记录不返回 customerType 等字段（已实测），
   * 而 JSON.stringify 会直接丢掉值为 undefined 的键 ——
   * 整单覆盖保存时该键不被提交，库里就会被清空。转成 null 才是"显式提交空值"。
   */
  function nullify(o) {
    if (o === undefined) return null;
    if (Array.isArray(o)) return o.map(nullify);
    if (o && typeof o === 'object') {
      const out = {};
      Object.keys(o).forEach((k) => { out[k] = nullify(o[k]); });
      return out;
    }
    return o;
  }

  function buildBody(d, tpl) {
    const ident = d.customerIdentity || {};
    const cust = ident.customer || {};
    const oe = d.orderExtraDTO || {};
    const t = tpl || {};

    const customer = {
      id: num(cust.id),
      picUrl: d.picUrl,
      replaceFlag: false,
      pregnantEnabled: d.pregnantEnabled,
      // customer 里是布尔，根级是数字 0/1 —— 与页面真实请求保持一致
      firstReport: !!d.firstReport,
      certificateType: cust.certificateType || d.certificateType,
      certificateNumber: cust.certificateNumber || d.certificateNumber,
      customerName: cust.customerName || d.customerName,
      maritalStatus: cust.maritalStatus || d.maritalStatus,
      gender: cust.gender || d.gender,
      birthday: cust.birthDate,
      age: num(cust.age || d.age),
      memberType: d.memberType,
      phone: cust.phone || d.customerPhone,
      customerType: d.customerType,
      checkCardNo: '',
      orderSourceCN: d.orderSourceCN,
      companyCode: d.companyCode,
      dept1: oe.dept1 || '',
      dept2: oe.dept2 || '',
      companyName: d.companyName,
      orderName: d.orderName,
      checkupHcRemark: oe.checkupHcRemark,
      customerAddress: cust.address,
      checkupType: d.checkupType,
      name: cust.customerName || d.customerName,
      customerUid: cust.uid || ident.customerUid,
      address: cust.address,
      keyPosition: '',
    };

    const orderExtra = {
      reportDeliveryType: oe.reportDeliveryType,
      networkReportType: oe.networkReportType,
      soaOrderNo: d.soaOrderNo,
      appointmentTime: t.appointmentTime,
      discount: num(d.discount),
      fetchImageType: t.fetchImageType,
      healthConsultant: oe.healthConsultant,
      healthCardType: t.healthCardType,
      basePayType: t.basePayType,
      id: d.id,
      uid: d.uid,
      dept1: oe.dept1 || '',
      dept2: oe.dept2 || '',
      healthConsultantPhone: oe.healthConsultantPhone,
      checkupHcRemark: oe.checkupHcRemark,
    };

    const reservation = {
      bookingDate: d.appointmentDate,
      bookingTimeSlot: d.appointmentTimeSlot,
      checkupType: d.checkupType,
      memberType: d.memberType,
      orderSource: d.orderSource,
      appointmentType: d.appointmentType,
      vid: d.vid,
      soaOrderType: d.soaOrderType,
    };

    return nullify({
      checkGroupType: d.checkGroupType,
      branchCode: d.branchCode,
      branchName: d.branchName,
      orderCenterCode: d.branchCode,
      soaOrderNo: d.soaOrderNo,
      picUrl: d.picPath,
      picPath: d.picPath,
      bucketName: d.bucketName,
      companyName: d.companyName,
      companyCode: d.companyCode,
      checkCardNo: '',
      replaceFlag: d.replaceFlag,
      customerType: d.customerType,
      customer,
      orderExtraRequest: orderExtra,
      reservationOrder: reservation,
      pregnantEnabled: d.pregnantEnabled,
      appointBranchCode: d.appointBranchCode,
      appointBranchName: d.appointBranchName,
      orderName: d.orderName,
      firstReport: d.firstReport ? 1 : 0,
      regionCode: d.regionCode,
      customerCompanyType: 1,
      checkinChannel: d.checkinChannel,
    });
  }

  // ============================================================
  // 金额保护
  // ============================================================
  /** 提取详情里的金额快照：折扣 + 每个套餐的价格与项目数、项目金额合计 */
  function moneySnapshot(d) {
    const pk = Array.isArray(d.packages) ? d.packages : [];
    const sum = (arr, k) => arr.reduce((s, x) => s + (Number(x[k]) || 0), 0);
    const r2 = (x) => Math.round(x * 100) / 100;
    return {
      discount: Number(d.discount || 0),
      pkgs: pk.map((p) => {
        const items = p.details || [];
        return {
          uid: p.uid,
          name: p.packageName,
          checkPrice: r2(Number(p.checkPrice) || 0),
          settlementPrice: r2(Number(p.settlementPrice) || 0),
          receviceSettlePrice: r2(Number(p.receviceSettlePrice) || 0),
          itemCount: items.length,
          // 项目构成指纹：项目增删或替换都会变
          itemKeys: items.map((i) => String(i.itemCode) + ':' + String(i.itemUid)).join('|'),
          sumPrice: r2(sum(items, 'price')),
          sumSalePrice: r2(sum(items, 'salePrice')),
          sumSettlePrice: r2(sum(items, 'settlePrice')),
        };
      }),
    };
  }

  function moneyEqual(a, b) {
    return JSON.stringify(a) === JSON.stringify(b);
  }

  /**
   * 写前护栏：body 里不允许出现套餐数组，折扣必须与详情一致，
   * 任何金额类键的值都不能偏离详情。
   */
  function moneyGuard(body, detail) {
    const bad = [];
    if (body && Object.prototype.hasOwnProperty.call(body, 'packages')) {
      bad.push('body 意外包含 packages');
    }
    const bd = body && body.orderExtraRequest ? body.orderExtraRequest.discount : undefined;
    const dd = num(detail.discount);
    if (String(bd) !== String(dd)) bad.push('折扣不一致 ' + bd + ' ≠ ' + dd);

    // 兜底扫描：body 内所有金额类键，与详情同路径值比对
    const flatBody = flat(body);
    const flatDetail = flat(detail);
    Object.keys(flatBody).forEach((k) => {
      const leaf = k.split('.').pop();
      if (!MONEY_KEY_RE.test(leaf)) return;
      if (flatDetail[k] === undefined) return;           // 详情本来就没有，不比对
      const x = flatBody[k];
      const y = flatDetail[k];
      if (String(x) !== String(y) && Number(x) !== Number(y)) {
        bad.push(k + ' 变动 ' + x + ' ≠ ' + y);
      }
    });
    return bad;
  }

  // 扁平化 + 差异比较，用来确认「除了目标字段什么都没动」
  function flat(obj, prefix, out) {
    out = out || {};
    const walk = (o, p) => {
      if (o === null || o === undefined) { out[p] = o; return; }
      if (Array.isArray(o)) { out[p] = JSON.stringify(o); return; }
      if (typeof o === 'object') {
        Object.keys(o).forEach((k) => walk(o[k], p ? p + '.' + k : k));
        return;
      }
      out[p] = o;
    };
    walk(obj, prefix || '');
    return out;
  }

  function diffDetail(a, b) {
    const fa = flat(a);
    const fb = flat(b);
    const keys = new Set([...Object.keys(fa), ...Object.keys(fb)]);
    const rows = [];
    keys.forEach((k) => {
      if (BENIGN_DIFF.has(k)) return;
      const va = fa[k];
      const vb = fb[k];
      const same = JSON.stringify(va) === JSON.stringify(vb);
      if (!same) rows.push({ key: k, before: va, after: vb });
    });
    return rows;
  }

  // ============================================================
  // 数据来源：按区间扫描
  // ============================================================
  /**
   * 按创建时间区间查询登记列表（serviceName=hcOrder）。
   * 自动按 84 天切段、每段翻页，绕过服务端 90 天/500 行限制。
   * onBatch(rows, meta) 每拿到一批就回调，用于边扫边收集。
   */
  async function scanRange(branch, baseReq, start, end, onBatch, log) {
    const segs = buildSegments(start, end, SEG_DAYS);
    let fetched = 0;
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i][0];
      const e = segs[i][1];
      let page = 1;
      let total = 0;
      do {
        if (log) log('扫描 ' + fmtDay(s) + ' ~ ' + fmtDay(e) + '（第 ' + (i + 1) + '/' + segs.length + ' 段，第 ' + page + ' 页）');
        const payload = {
          pageRequest: {
            pageNum: page,
            pageSize: PAGE_SIZE,
            req: Object.assign({}, baseReq, {
              branchCode: branch,
              createStartDate: fmtStamp(s, true),
              createEndDate: fmtStamp(e, false),
            }),
          },
          serviceName: 'hcOrder',
        };
        const r = await api(P_LIST, payload, branch);
        if (!okOf(r)) throw new Error('列表查询失败 ' + errMsg(r));
        const d = r.json.data || {};
        const rows = d.content || [];
        total = Number(d.totalSize || 0);
        fetched += rows.length;
        if (rows.length && onBatch) await onBatch(rows, { seg: i + 1, segs: segs.length, page: page, total: total });
        if (!rows.length) break;
        page++;
        await sleep(120);
      } while ((page - 1) * PAGE_SIZE < total);
    }
    return fetched;
  }

  function rowToTarget(row, input, branch) {
    const vid = String(row.vid || '');
    return {
      vid: vid,
      cert: '',
      name: row.name || row.customerName || '',
      soaNo: row.soaOrderNo || '',
      branch: branch,
      // 列表模式下列表返回的证件号是脱敏的，没有可用的「来源」值，用预约单号更直观
      input: input || vid,
      note: '',
    };
  }

  // ============================================================
  // 业务：单条处理
  // ============================================================
  function isVidLike(s) {
    return /^\d{13,17}$/.test(s);
  }

  function normalizeCert(s) {
    return String(s || '').trim().toUpperCase();
  }

  function addNote(out, s) {
    if (!s) return;
    out.note = out.note ? out.note + '；' + s : s;
  }

  /**
   * 处理一条：
   *  1) 取详情（唯一真值来源）
   *  2) 需要刷体检类型时先调刷新接口拿到订单侧的值
   *  3) 两个字段都已是目标值 => 跳过，不提交
   *  4) 重建整单 -> 金额护栏 -> 提交 -> 回读 -> 三项校验（网络报告/体检类型/金额）
   *  5) 参考操作日志（修改基础信息）确认本次写入
   */
  async function runOne(target, ctx) {
    const branch = target.branch || ctx.branch;
    const out = {
      branch: branch,
      input: target.input || target.cert || target.vid,
      name: target.name || '',
      vid: target.vid,
      soaNo: '',
      netBefore: '',
      netAfter: '',
      typeBefore: '',
      typeAfter: '',
      result: '',
      note: target.note || '',
    };

    let detail;
    try {
      detail = await getDetail(target.vid, branch);
    } catch (e) {
      out.result = '失败';
      addNote(out, '取详情失败：' + e.message);
      return out;
    }

    out.name = detail.customerName || out.name;
    out.soaNo = detail.soaOrderNo || '';
    const rawNet = (detail.orderExtraDTO || {}).networkReportType;
    out.netBefore = (rawNet === undefined || rawNet === null) ? '' : String(rawNet);
    out.typeBefore = detail.checkupType === undefined || detail.checkupType === null ? '' : String(detail.checkupType);
    out.netAfter = out.netBefore;
    out.typeAfter = out.typeBefore;

    // 分院守卫：只改指定分院，跨院的直接跳过
    if (detail.branchCode && branch && detail.branchCode !== branch) {
      out.result = '跳过';
      addNote(out, '分院不符（记录在 ' + detail.branchCode + '，指定 ' + branch + '）');
      return out;
    }

    // 1) 体检类型：从订单侧刷新
    let wantType = detail.checkupType;
    if (ctx.doType) {
      let rd;
      try {
        rd = await refreshCheckupType(target.vid, detail.soaOrderNo, branch);
      } catch (e) {
        out.result = '失败';
        addNote(out, e.message);
        return out;
      }
      if (rd.checkupType === undefined || rd.checkupType === null || rd.checkupType === '') {
        out.result = '失败';
        addNote(out, '订单侧未返回体检类型，已跳过（不清空原值 ' + out.typeBefore + '）');
        return out;
      }
      wantType = rd.checkupType;
      out.typeAfter = String(wantType);
    }

    const netChanged = ctx.doNet && String(out.netBefore) !== String(ctx.netTarget);
    const typeChanged = ctx.doType && String(wantType) !== String(out.typeBefore);
    if (ctx.doNet) out.netAfter = String(ctx.netTarget);

    if (!netChanged && !typeChanged) {
      out.result = '跳过';
      addNote(out, '本就是目标值');
      return out;
    }

    const picked = pickTpl(detail.soaOrderNo);
    if (!picked.tpl) {
      out.result = '失败';
      addNote(out, '缺少模板：请在页面手动保存一次任意登记，让脚本捕获 4 个订单级字段');
      return out;
    }
    if (!picked.exact) addNote(out, '用通用模板');

    // 2) 重建整单（体检类型只改 d.checkupType 一处，body 三处引用同源）
    const eff = Object.assign({}, detail, { checkupType: wantType });
    const body = buildBody(eff, picked.tpl);
    if (ctx.doNet) body.orderExtraRequest.networkReportType = ctx.netTarget;

    // 3) 金额护栏
    const moneyBad = moneyGuard(body, detail);
    if (moneyBad.length) {
      out.result = '失败';
      addNote(out, '金额保护拦截：' + moneyBad.slice(0, 3).join('；'));
      return out;
    }

    if (ctx.dry) {
      out.result = '可改（干跑）';
      addNote(out, '网络报告 ' + out.netBefore + '→' + out.netAfter
        + '，体检类型 ' + out.typeBefore + '→' + out.typeAfter);
      return out;
    }

    const money0 = moneySnapshot(detail);
    const saveStamp = fmtDateTime(addSeconds(new Date(serverNow()), -5));
    const logBefore = await opLogFetch(branch, target.vid, 30);
    try {
      await saveOrder(body, branch);
    } catch (e) {
      out.result = '失败';
      addNote(out, e.message);
      return out;
    }

    await sleep(180);

    // 操作日志：参考「修改基础信息」新增日志判断是否已落库（回读失败时的兜底证据）
    const freshLog = await detectFreshBaseLog(branch, target.vid, logBefore, saveStamp);
    const logDesc = describeFreshLog(freshLog, ctx);

    let after;
    try {
      after = await getDetail(target.vid, branch);
    } catch (e) {
      if (logDesc && logDesc.indexOf('确认') >= 0) {
        out.result = '已提交（日志确认）';
        addNote(out, logDesc);
      } else {
        out.result = '已提交待复核';
        addNote(out, '回读失败，请手动核对');
      }
      return out;
    }

    const nowNet = String((after.orderExtraDTO || {}).networkReportType);
    const nowType = after.checkupType === undefined || after.checkupType === null ? '' : String(after.checkupType);
    if (ctx.doNet) out.netAfter = nowNet;
    if (ctx.doType) out.typeAfter = nowType;

    const netOk = !ctx.doNet || Number(nowNet) === Number(ctx.netTarget);
    const typeOk = !ctx.doType || nowType === String(wantType);
    const money1 = moneySnapshot(after);
    const moneyOk = moneyEqual(money0, money1);

    if (!moneyOk) {
      out.result = '金额变动';
      addNote(out, '套餐/折扣与写入前不一致，必须人工核对！');
      return out;
    }
    if (!netOk || !typeOk) {
      out.result = '失败';
      addNote(out, '回读值不符：网络报告 ' + nowNet + '，体检类型 ' + nowType);
      return out;
    }

    const d = diffDetail(detail, after);
    const odd = d.filter((x) => {
      if (x.key.indexOf('networkReportType') >= 0) return false;
      if (x.key.indexOf('checkupType') >= 0) return false;
      // packages 整体序列化会因为审计字段/itemSource 异步刷新产生瞬时差异，
      // 已由上面的金额+项目指纹快照做结构化比对，这里不再重复报警
      if (x.key === 'packages') return false;
      if ((x.before === '' || x.before === null || x.before === undefined)
        && (x.after === '' || x.after === null || x.after === undefined)) return false;
      return true;
    });
    if (odd.length) {
      out.result = '成功(有差异)';
      addNote(out, '其他字段变动 ' + odd.length + ' 处：'
        + odd.slice(0, 3).map((x) => x.key).join(', '));
    } else {
      out.result = '成功';
    }
    if (logDesc) addNote(out, logDesc);
    return out;
  }

  // ============================================================
  // UI
  // ============================================================
  const CSS = `
  :host { all: initial; }
  * { box-sizing: border-box; }
  .wrap {
    --ink: #1d1d1f; --ink2: #636366; --ink3: #8e8e93;
    --blue: #0071e3; --blue-d: #0062c4; --blue-deep: #0052a3;
    --line: rgba(60,60,67,.12); --line-strong: rgba(60,60,67,.2);
    --ok: #177a41; --warn: #9a5b00; --err: #c4001b; --money: #a50014;
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
    font-size: 13px; color: var(--ink); -webkit-font-smoothing: antialiased;
  }
  .fab {
    position: fixed; right: 20px; bottom: 20px; width: 54px; height: 54px; border-radius: 50%;
    background: linear-gradient(180deg, #2b8cff 0%, #0071e3 58%, #0062c4 100%);
    color: #fff; border: none; cursor: pointer; font-family: inherit; font-size: 12px; font-weight: 600;
    line-height: 1.15; letter-spacing: .02em; display: flex; align-items: center; justify-content: center;
    text-align: center; z-index: 2147483000; pointer-events: auto;
    box-shadow: inset 0 1px 0 rgba(255,255,255,.35), 0 8px 24px rgba(0,113,227,.30), 0 2px 6px rgba(0,0,0,.12);
    transition: transform .16s cubic-bezier(.2,.8,.2,1), box-shadow .2s ease;
  }
  .fab:hover { transform: translateY(-1px) scale(1.02); box-shadow: inset 0 1px 0 rgba(255,255,255,.4), 0 10px 28px rgba(0,113,227,.36), 0 2px 6px rgba(0,0,0,.12); }
  .fab:active { transform: scale(.94); transition-duration: .1s; }
  .fab:focus-visible { outline: 2px solid rgba(0,113,227,.65); outline-offset: 3px; }
  .panel {
    position: fixed; right: 20px; bottom: 86px; width: min(860px, calc(100vw - 32px));
    max-height: calc(100vh - 114px);
    background: rgba(255,255,255,.82);
    -webkit-backdrop-filter: blur(28px) saturate(180%); backdrop-filter: blur(28px) saturate(180%);
    border: 1px solid rgba(255,255,255,.7); border-radius: 22px;
    box-shadow: 0 24px 70px rgba(0,0,0,.22), 0 2px 10px rgba(0,0,0,.08), 0 0 0 .5px rgba(0,0,0,.06);
    display: flex; flex-direction: column; z-index: 2147483000; overflow: hidden;
    transform-origin: calc(100% - 47px) calc(100% + 66px);
    opacity: 0; transform: translateY(10px) scale(.97); pointer-events: none; visibility: hidden;
    transition: opacity .22s ease, transform .28s cubic-bezier(.2,.9,.25,1), visibility 0s linear .28s;
  }
  .panel.open {
    opacity: 1; transform: none; pointer-events: auto; visibility: visible;
    transition: opacity .2s ease, transform .3s cubic-bezier(.2,.9,.25,1), visibility 0s;
  }
  .hd {
    display: flex; align-items: center; gap: 10px; padding: 15px 20px 12px; flex: 0 0 auto;
    background: linear-gradient(180deg, rgba(255,255,255,.55), rgba(255,255,255,0));
    border-bottom: 1px solid var(--line);
  }
  .hd .ttl { font-size: 15px; font-weight: 650; letter-spacing: -.01em; white-space: nowrap; }
  .hd .sp { flex: 1; }
  .hd .x {
    width: 28px; height: 28px; border-radius: 50%; border: none; background: rgba(120,120,128,.12);
    color: #555; font-size: 17px; line-height: 1; cursor: pointer; font-family: inherit;
    display: flex; align-items: center; justify-content: center;
    transition: background .15s ease, transform .14s cubic-bezier(.2,.8,.2,1);
  }
  .hd .x:hover { background: rgba(120,120,128,.22); }
  .hd .x:active { transform: scale(.9); }
  .hd .x:focus-visible { outline: 2px solid rgba(0,113,227,.6); outline-offset: 2px; }
  .bd { padding: 15px 20px 16px; overflow: auto; flex: 1 1 auto; }
  .bd::-webkit-scrollbar { width: 8px; height: 8px; }
  .bd::-webkit-scrollbar-thumb { background: rgba(120,120,128,.25); border-radius: 999px; border: 2px solid transparent; background-clip: content-box; }
  .bd::-webkit-scrollbar-track { background: transparent; }

  .seg {
    position: relative; display: flex; gap: 2px; padding: 3px; margin-bottom: 13px;
    background: rgba(118,118,128,.12); border-radius: 11px;
  }
  .seg .thumb {
    position: absolute; top: 3px; left: 0; height: calc(100% - 6px); border-radius: 8px;
    background: rgba(255,255,255,.94); box-shadow: 0 1px 3px rgba(0,0,0,.12), 0 0 0 .5px rgba(0,0,0,.04);
    pointer-events: none; transition: transform .28s cubic-bezier(.2,.85,.25,1), width .28s cubic-bezier(.2,.85,.25,1);
  }
  .tab {
    position: relative; z-index: 1; flex: 1; border: none; background: transparent; color: var(--ink2);
    border-radius: 8px; padding: 7px 8px; font-family: inherit; font-size: 12.5px; font-weight: 500;
    cursor: pointer; transition: color .2s ease; white-space: nowrap;
  }
  .tab:hover { color: var(--ink); }
  .tab.on { color: var(--ink); font-weight: 600; }
  .tab:focus-visible { outline: 2px solid rgba(0,113,227,.55); outline-offset: 1px; }

  input[type=text], input[type=date], select, textarea {
    border: 1px solid var(--line-strong); border-radius: 9px; padding: 7px 10px; font-size: 13px;
    font-family: inherit; color: var(--ink); background: rgba(255,255,255,.82); outline: none;
    transition: border-color .15s ease, box-shadow .15s ease, background .15s ease;
  }
  input[type=text]:hover, input[type=date]:hover, select:hover, textarea:hover { border-color: rgba(60,60,67,.32); }
  input[type=text]:focus, input[type=date]:focus, select:focus, textarea:focus {
    border-color: rgba(0,113,227,.55); background: #fff; box-shadow: 0 0 0 3px rgba(0,113,227,.14);
  }
  textarea {
    width: 100%; height: 92px; resize: vertical; line-height: 1.55;
    font-family: "SF Mono", ui-monospace, Consolas, "Courier New", monospace; font-size: 12.5px;
  }
  .row { display: flex; align-items: center; gap: 9px; margin-bottom: 10px; flex-wrap: wrap; }
  .row:last-child { margin-bottom: 0; }
  .row > label { color: var(--ink2); white-space: nowrap; }
  .field { margin-bottom: 12px; }
  .field-hd { display: flex; align-items: center; gap: 8px; margin-bottom: 7px; flex-wrap: wrap; }
  .field-hd > label { font-size: 12px; font-weight: 600; color: var(--ink2); letter-spacing: .01em; white-space: nowrap; }

  .hint { color: var(--ink3); font-size: 12px; line-height: 1.65; }
  .hint.ok { color: var(--ok); }
  .hint.warn { color: var(--warn); }

  .card {
    background: rgba(255,255,255,.56); border: 1px solid var(--line); border-radius: 14px;
    padding: 12px 13px; margin-bottom: 12px;
  }
  .chips { display: flex; flex-wrap: wrap; gap: 8px; min-height: 30px; align-items: center; }
  .chip {
    display: inline-flex; align-items: center; gap: 6px; border: 1px solid var(--line-strong);
    background: rgba(255,255,255,.72); color: var(--ink2); border-radius: 999px; padding: 5px 11px 5px 8px;
    font-family: inherit; font-size: 12.5px; font-weight: 500; cursor: pointer; white-space: nowrap;
    transition: transform .14s cubic-bezier(.2,.8,.2,1), background .18s ease, border-color .18s ease, color .18s ease, box-shadow .18s ease;
  }
  .chip:hover { background: #fff; border-color: rgba(0,113,227,.35); }
  .chip:active { transform: scale(.95); }
  .chip[aria-pressed="true"] {
    background: rgba(0,113,227,.10); border-color: rgba(0,113,227,.45); color: var(--blue-deep);
    box-shadow: inset 0 0 0 .5px rgba(0,113,227,.15);
  }
  .chip .dot {
    width: 15px; height: 15px; border-radius: 50%; border: 1.5px solid rgba(60,60,67,.32);
    display: inline-flex; align-items: center; justify-content: center; color: transparent;
    transition: background .16s ease, border-color .16s ease, color .16s ease;
  }
  .chip[aria-pressed="true"] .dot { background: var(--blue); border-color: var(--blue); color: #fff; }
  .chip .code { font-size: 11px; opacity: .62; font-weight: 500; letter-spacing: .02em; }
  .chip:disabled { opacity: .55; cursor: not-allowed; transform: none; }
  .chip:focus-visible { outline: 2px solid rgba(0,113,227,.55); outline-offset: 2px; }

  .linkbtn {
    border: none; background: transparent; color: var(--blue); font-family: inherit; font-size: 12px;
    cursor: pointer; padding: 2px 4px; border-radius: 6px; transition: background .15s ease, color .15s ease;
  }
  .linkbtn:hover { background: rgba(0,113,227,.08); color: var(--blue-d); }
  .linkbtn:active { transform: scale(.96); }
  .linkbtn:focus-visible { outline: 2px solid rgba(0,113,227,.55); outline-offset: 2px; }

  .ck { display: inline-flex; align-items: center; gap: 5px; color: var(--ink); font-size: 12.5px; cursor: pointer; white-space: nowrap; }
  .ck input[type=checkbox] { accent-color: var(--blue); width: 14px; height: 14px; margin: 0; }
  .btn {
    border: 1px solid var(--line-strong); background: rgba(255,255,255,.78); color: var(--ink);
    border-radius: 10px; padding: 7px 14px; font-family: inherit; font-size: 13px; font-weight: 500;
    cursor: pointer; white-space: nowrap;
    transition: transform .14s cubic-bezier(.2,.8,.2,1), background .15s ease, border-color .15s ease, box-shadow .15s ease, color .15s ease;
  }
  .btn:hover { background: #fff; border-color: rgba(0,113,227,.35); color: var(--blue-d); }
  .btn:active { transform: scale(.96); }
  .btn.primary {
    background: var(--blue); border-color: transparent; color: #fff;
    box-shadow: 0 1px 2px rgba(0,0,0,.12), 0 4px 12px rgba(0,113,227,.26);
  }
  .btn.primary:hover { background: var(--blue-d); color: #fff; }
  .btn.primary:active { box-shadow: 0 1px 2px rgba(0,0,0,.12), 0 2px 6px rgba(0,113,227,.22); }
  .btn:disabled { opacity: .45; cursor: not-allowed; transform: none; box-shadow: none; }
  .btn:focus-visible { outline: 2px solid rgba(0,113,227,.55); outline-offset: 2px; }

  .tpl {
    background: rgba(255,255,255,.56); border: 1px solid var(--line); border-radius: 12px;
    padding: 9px 11px; font-size: 12px; color: var(--ink2); margin-bottom: 12px; line-height: 1.7;
    white-space: pre-wrap; word-break: break-all;
  }
  .tpl b { color: var(--ink); font-weight: 600; }
  .stat { display: flex; gap: 7px; flex-wrap: wrap; margin: 8px 0 9px; font-size: 12px; color: var(--ink2); }
  .stat .pill {
    display: inline-flex; align-items: center; gap: 4px; background: rgba(255,255,255,.68);
    border: 1px solid var(--line); border-radius: 999px; padding: 2px 9px; line-height: 1.5;
  }
  .stat i { font-style: normal; font-weight: 650; color: var(--ink); }
  .stat i.c-ok { color: var(--ok); }
  .stat i.c-fail { color: var(--err); }
  .stat i.c-money { color: var(--money); }
  .stat i.c-warn { color: var(--warn); }
  .bar { height: 5px; background: rgba(120,120,128,.16); border-radius: 999px; overflow: hidden; margin: 8px 0 9px; }
  .bar > div { height: 100%; width: 0; background: linear-gradient(90deg, #0a84ff, #0071e3); border-radius: 999px; transition: width .35s cubic-bezier(.2,.8,.2,1); }

  .tblbox {
    max-height: 270px; overflow: auto; border: 1px solid var(--line); border-radius: 12px;
    background: rgba(255,255,255,.56);
  }
  .tblbox::-webkit-scrollbar { width: 8px; height: 8px; }
  .tblbox::-webkit-scrollbar-thumb { background: rgba(120,120,128,.25); border-radius: 999px; border: 2px solid transparent; background-clip: content-box; }
  table { width: 100%; border-collapse: separate; border-spacing: 0; font-size: 12px; min-width: 780px; }
  th, td { padding: 7px 8px; text-align: left; vertical-align: top; }
  th {
    position: sticky; top: 0; z-index: 1; background: rgba(250,250,252,.93);
    -webkit-backdrop-filter: blur(12px); backdrop-filter: blur(12px);
    color: var(--ink2); font-weight: 600; white-space: nowrap; border-bottom: 1px solid var(--line);
  }
  td { border-bottom: 1px solid rgba(60,60,67,.08); word-break: break-word; }
  tbody tr:last-child td { border-bottom: none; }
  tbody tr { transition: background .15s ease; }
  tbody tr:hover td { background: rgba(0,113,227,.035); }
  td.mono { font-family: "SF Mono", ui-monospace, Consolas, monospace; font-size: 11.5px; white-space: nowrap; }
  td.idx { color: var(--ink3); width: 26px; }
  .bcode {
    display: inline-block; padding: 1px 6px; border-radius: 6px; background: rgba(60,60,67,.08);
    color: var(--ink2); font-size: 11px; font-weight: 600; letter-spacing: .02em; white-space: nowrap;
  }
  .badge {
    display: inline-block; padding: 1px 7px; border-radius: 999px; font-size: 11.5px;
    font-weight: 600; white-space: nowrap; line-height: 1.55;
  }
  .b-ok { background: rgba(29,143,78,.12); color: var(--ok); }
  .b-fail { background: rgba(215,0,21,.10); color: var(--err); }
  .b-skip { background: rgba(120,120,128,.13); color: var(--ink2); }
  .b-warn { background: rgba(178,106,0,.13); color: var(--warn); }
  .b-money { background: rgba(215,0,21,.16); color: var(--money); }

  .ft {
    display: flex; align-items: center; gap: 8px; justify-content: flex-end; padding: 11px 20px;
    border-top: 1px solid var(--line); background: rgba(255,255,255,.42); flex: 0 0 auto;
  }
  .ft .hint { margin-right: auto; }
  .log {
    font-size: 12px; color: var(--ink2); min-height: 18px; line-height: 18px; margin-bottom: 8px;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }

  @media (prefers-reduced-motion: reduce) {
    .panel, .fab, .btn, .chip, .tab, .x, .seg .thumb, .bar > div, .linkbtn { transition-duration: .01ms !important; }
    .panel { transform: none !important; }
  }
  @media (prefers-reduced-transparency: reduce) {
    .panel, .hd, .ft, .card, .tpl, .tblbox, th, .stat .pill {
      background: #fff !important;
      -webkit-backdrop-filter: none !important; backdrop-filter: none !important;
    }
  }
  @media (prefers-contrast: more) {
    .panel { background: #fff; -webkit-backdrop-filter: none; backdrop-filter: none; border-color: rgba(0,0,0,.35); }
    .chip, .btn, .tab.on, input[type=text], input[type=date], select, textarea { border-color: rgba(0,0,0,.38); }
  }
  `;

  const HTML = `
  <div class="wrap">
    <button class="fab" id="fab" aria-label="打开基础信息批量修改面板">基础<br>信息</button>
    <div class="panel" id="panel" role="dialog" aria-label="基础信息批量修改">
      <div class="hd">
        <span class="ttl">基础信息 · 批量修改</span>
        <span class="sp"></span>
        <span class="hint" id="hdHint"></span>
        <button class="x" id="close" title="关闭 (Esc)" aria-label="关闭">×</button>
      </div>
      <div class="bd">
        <div class="seg" id="seg">
          <div class="thumb" id="segThumb"></div>
          <button class="tab on" data-src="list">名单（证件号 / 预约号）</button>
          <button class="tab" data-src="order">按订单号</button>
          <button class="tab" data-src="company">按单位 + 创建时间</button>
        </div>

        <div class="srcbox" id="srcList">
          <textarea id="inputList" placeholder="每行一个：身份证号（18 位）或预约单号（13~17 位数字）
410725198609262827
71328779774500"></textarea>
          <div class="hint" style="margin-top:6px">身份证号：全部分院轮流查改；预约单号：找到即停（全系统唯一）；批量预约单号按分院轮转接力</div>
        </div>

        <div class="srcbox" id="srcOrder" style="display:none">
          <textarea id="inputOrder" style="height:64px" placeholder="每行一个订单号（SOA 开头）
SOA37816774977360413"></textarea>
          <div class="row" style="margin-top:8px">
            <label>创建时间</label>
            <input type="date" id="orderStart" />
            <span class="hint">~</span>
            <input type="date" id="orderEnd" />
            <span class="hint">超过 84 天自动分段查询</span>
          </div>
        </div>

        <div class="srcbox" id="srcCompany" style="display:none">
          <div class="row">
            <label>单位代码</label>
            <input type="text" id="companyCode" style="width:220px" placeholder="如 4371349568690012" />
          </div>
          <div class="row">
            <label>创建时间</label>
            <input type="date" id="compStart" />
            <span class="hint">~</span>
            <input type="date" id="compEnd" />
            <span class="hint">超过 84 天自动分段查询</span>
          </div>
        </div>

        <div class="card">
          <div class="field">
            <div class="field-hd">
              <label>处理分院</label>
              <span class="hint" id="branchHint">读取权限分院…</span>
              <span style="flex:1"></span>
              <button type="button" class="linkbtn" id="btnBranchAll">全选</button>
              <button type="button" class="linkbtn" id="btnBranchReload" title="重新读取账号权限分院">刷新</button>
            </div>
            <div class="chips" id="branchChips"><span class="hint">读取权限分院…</span></div>
          </div>

          <div class="row" style="margin-bottom:0">
            <label>修改项</label>
            <label class="ck"><input type="checkbox" id="doNet" checked /> 网络报告</label>
            <select id="target"></select>
            <label class="ck"><input type="checkbox" id="doType" /> 刷新体检类型</label>
            <label class="ck" style="margin-left:auto"><input type="checkbox" id="latestOnly" /> 多单只改最新</label>
          </div>
        </div>

        <div class="tpl" id="tplBox"></div>

        <div class="row">
          <button class="btn" id="btnDry">干跑预览</button>
          <button class="btn primary" id="btnRun">开始执行</button>
          <button class="btn" id="btnExport" disabled>导出 CSV</button>
          <button class="btn" id="btnSelf">自检</button>
          <span style="flex:1"></span>
          <span class="hint" id="cnt"></span>
        </div>

        <div class="bar"><div id="prog"></div></div>
        <div class="stat" id="stat" style="display:none"></div>
        <div class="log" id="log">就绪</div>

        <div class="tblbox" id="tblbox" style="display:none">
          <table>
            <thead><tr>
              <th style="width:26px">#</th><th style="width:56px">分院</th><th style="width:142px">来源</th><th style="width:64px">姓名</th>
              <th style="width:118px">预约单号</th><th style="width:82px">网络报告</th><th style="width:80px">体检类型</th>
              <th style="width:92px">结果</th><th>备注</th>
            </tr></thead>
            <tbody id="tbody"></tbody>
          </table>
        </div>
      </div>
      <div class="ft">
        <span class="hint">写前重建整单 + 金额护栏 · 写后回读 + 操作日志双校验</span>
        <button class="btn" id="btnRetry">回填失败项</button>
        <button class="btn" id="btnClear">清空结果</button>
      </div>
    </div>
  </div>
  `;

  let shadow = null;
  let els = {};
  let running = false;
  let results = [];
  let curSrc = 'list';

  function esc(s) {
    return String(s === undefined || s === null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function escAttr(s) {
    return esc(s).replace(/"/g, '&quot;');
  }

  function buildUI() {
    const host = document.createElement('div');
    host.id = 'soa-baseinfo-batch-host';
    host.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483000';
    shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = '<style>' + CSS + '</style>' + HTML;

    document.documentElement.appendChild(host);

    const $ = (id) => shadow.getElementById(id);
    els = {
      fab: $('fab'), panel: $('panel'), close: $('close'),
      branchChips: $('branchChips'), branchHint: $('branchHint'),
      btnBranchAll: $('btnBranchAll'), btnBranchReload: $('btnBranchReload'),
      seg: $('seg'), segThumb: $('segThumb'),
      target: $('target'), latestOnly: $('latestOnly'),
      doNet: $('doNet'), doType: $('doType'),
      tplBox: $('tplBox'), inputList: $('inputList'), inputOrder: $('inputOrder'),
      orderStart: $('orderStart'), orderEnd: $('orderEnd'),
      companyCode: $('companyCode'), compStart: $('compStart'), compEnd: $('compEnd'),
      btnDry: $('btnDry'), btnRun: $('btnRun'), btnExport: $('btnExport'),
      btnClear: $('btnClear'), btnRetry: $('btnRetry'), btnSelf: $('btnSelf'),
      cnt: $('cnt'), prog: $('prog'), stat: $('stat'), log: $('log'), hdHint: $('hdHint'),
      tblbox: $('tblbox'), tbody: $('tbody'),
    };

    NET_TARGETS.forEach((t) => {
      const o = document.createElement('option');
      o.value = String(t.v);
      o.textContent = t.label;
      els.target.appendChild(o);
    });

    const cfg = readJSON(CFG_KEY, {});
    const today = new Date();
    const yearAgo = addDays(today, -365);

    els.target.value = String(cfg.netTarget === undefined ? 2 : cfg.netTarget);
    els.latestOnly.checked = !!cfg.latestOnly;
    els.doNet.checked = cfg.doNet === undefined ? true : !!cfg.doNet;
    els.doType.checked = !!cfg.doType;
    els.companyCode.value = cfg.companyCode || '';
    els.orderStart.value = cfg.orderStart || fmtDay(yearAgo);
    els.orderEnd.value = cfg.orderEnd || fmtDay(today);
    els.compStart.value = cfg.compStart || fmtDay(yearAgo);
    els.compEnd.value = cfg.compEnd || fmtDay(today);

    // 数据来源切换
    shadow.querySelectorAll('.tab').forEach((btn) => {
      btn.addEventListener('click', () => switchSrc(btn.getAttribute('data-src')));
    });

    els.fab.addEventListener('click', () => {
      els.panel.classList.toggle('open');
      if (els.panel.classList.contains('open')) updateSegThumb();
    });
    els.close.addEventListener('click', () => els.panel.classList.remove('open'));

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && els.panel.classList.contains('open')) {
        els.panel.classList.remove('open');
      }
    });

    els.inputList.addEventListener('input', updateCount);
    els.inputOrder.addEventListener('input', updateCount);
    ['target', 'latestOnly', 'doNet', 'doType',
      'companyCode', 'orderStart', 'orderEnd', 'compStart', 'compEnd'].forEach((k) => {
      els[k].addEventListener('change', persistCfg);
    });
    els.companyCode.addEventListener('input', updateCount);

    els.btnBranchAll.addEventListener('click', () => {
      if (running || !branchPerms.length) return;
      const all = branchPerms.every((b) => selectedBranches.has(b.code));
      if (all) selectedBranches.clear();
      else branchPerms.forEach((b) => selectedBranches.add(b.code));
      persistCfg();
      renderBranchChips();
      updateCount();
    });
    els.btnBranchReload.addEventListener('click', () => {
      if (running) return;
      initBranches();
    });

    els.btnDry.addEventListener('click', () => start(true));
    els.btnRun.addEventListener('click', () => start(false));
    els.btnExport.addEventListener('click', exportCSV);
    els.btnClear.addEventListener('click', () => {
      results = [];
      els.tblbox.style.display = 'none';
      els.stat.style.display = 'none';
      els.prog.style.width = '0';
      els.btnExport.disabled = true;
    });

    els.btnRetry.addEventListener('click', () => {
      const bad = results.filter((r) => {
        if (r.result.indexOf('失败') === 0) return true;
        if (r.result.indexOf('待确认') >= 0 || r.result.indexOf('待复核') >= 0) return true;
        if (r.result.indexOf('金额变动') === 0) return true;
        return false;
      });
      if (!bad.length) { alert('没有失败项'); return; }
      const seen = new Set();
      const lines = [];
      bad.forEach((r) => {
        const v = r.input || r.vid;
        if (v && !seen.has(v)) { seen.add(v); lines.push(v); }
      });
      // 失败项一律回到「名单」模式，用预约单号/证件号重跑最稳
      switchSrc('list');
      els.inputList.value = lines.join('\n');
      updateCount();
      alert('已回填 ' + lines.length + ' 条失败记录（来源已切到名单）');
    });

    els.btnSelf.addEventListener('click', doSelfCheck);

    window.addEventListener('storage', (e) => {
      if (e.key === TPL_KEY) refreshTplBox();
    });
    window.addEventListener('resize', updateSegThumb);

    window[INSTANCE_KEY + '_hint'] = refreshTplBox;
    switchSrc(cfg.src || 'list', true);
    refreshTplBox();
    updateCount();
    initBranches();
  }

  function updateSegThumb() {
    if (!els.seg || !els.segThumb) return;
    const active = els.seg.querySelector('.tab.on');
    if (!active) return;
    els.segThumb.style.width = active.offsetWidth + 'px';
    els.segThumb.style.transform = 'translateX(' + active.offsetLeft + 'px)';
  }

  function switchSrc(src, silent) {
    curSrc = src || 'list';
    shadow.querySelectorAll('.tab').forEach((b) => {
      b.classList.toggle('on', b.getAttribute('data-src') === curSrc);
    });
    els.inputList.parentNode.style.display = curSrc === 'list' ? '' : 'none';
    els.inputOrder.parentNode.style.display = curSrc === 'order' ? '' : 'none';
    els.companyCode.closest('.srcbox').style.display = curSrc === 'company' ? '' : 'none';
    updateSegThumb();
    if (!silent) persistCfg();
    updateCount();
  }

  function persistCfg() {
    writeJSON(CFG_KEY, {
      src: curSrc,
      branches: Array.from(selectedBranches),
      netTarget: Number(els.target.value),
      latestOnly: els.latestOnly.checked,
      doNet: els.doNet.checked,
      doType: els.doType.checked,
      companyCode: els.companyCode.value.trim(),
      orderStart: els.orderStart.value,
      orderEnd: els.orderEnd.value,
      compStart: els.compStart.value,
      compEnd: els.compEnd.value,
    });
  }

  function activeLines() {
    const box = curSrc === 'list' ? els.inputList : curSrc === 'order' ? els.inputOrder : null;
    if (!box) return [];
    return box.value.split('\n').map((x) => x.trim()).filter((x) => x && x[0] !== '#');
  }

  function updateCount() {
    if (!els.cnt) return;
    if (curSrc === 'company') {
      const n = els.companyCode.value.trim();
      els.cnt.textContent = n ? '单位 ' + n : '';
      return;
    }
    const lines = activeLines();
    if (!lines.length) { els.cnt.textContent = ''; return; }
    if (curSrc === 'list') {
      let c = 0;
      let v = 0;
      lines.forEach((x) => { if (isVidLike(x)) v++; else c++; });
      els.cnt.textContent = lines.length + ' 条 · 身份证 ' + c + ' · 预约单号 ' + v;
    } else {
      els.cnt.textContent = lines.length + ' 条';
    }
  }

  function getSelectedBranches() {
    return branchPerms.filter((b) => selectedBranches.has(b.code));
  }

  function renderBranchChips() {
    if (!els.branchChips) return;
    if (branchState === 'loading') {
      els.branchChips.innerHTML = '<span class="hint">读取权限分院…</span>';
      return;
    }
    if (!branchPerms.length) {
      els.branchChips.innerHTML = '<span class="hint warn">暂无可处理分院</span>';
      return;
    }
    els.branchChips.innerHTML = branchPerms.map((b) => {
      const on = selectedBranches.has(b.code);
      return '<button type="button" class="chip" data-code="' + escAttr(b.code) + '" aria-pressed="' + (on ? 'true' : 'false') + '" title="' + escAttr(b.name + '（' + b.code + '）') + '"' + (running ? ' disabled' : '') + '>'
        + '<span class="dot" aria-hidden="true"><svg viewBox="0 0 12 12" width="9" height="9"><path d="M2.2 6.3l2.3 2.3 5.1-5.3" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg></span>'
        + '<span class="nm">' + esc(b.short) + '</span><span class="code">' + esc(b.code) + '</span></button>';
    }).join('');
    shadow.querySelectorAll('.chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (running) return;
        const code = btn.getAttribute('data-code');
        if (selectedBranches.has(code)) selectedBranches.delete(code);
        else selectedBranches.add(code);
        persistCfg();
        renderBranchChips();
        updateCount();
      });
    });
    updateBranchHint();
  }

  function updateBranchHint() {
    if (!els.branchHint) return;
    const all = branchPerms.length && branchPerms.every((b) => selectedBranches.has(b.code));
    els.btnBranchAll.textContent = all ? '全不选' : '全选';
    const n = getSelectedBranches().length;
    if (branchState === 'error') {
      els.branchHint.textContent = '未取到权限分院，已回退当前分院';
      els.branchHint.className = 'hint warn';
      return;
    }
    els.branchHint.textContent = '已选 ' + n + ' / ' + branchPerms.length + '，按顺序轮流查询';
    els.branchHint.className = 'hint';
  }

  async function initBranches() {
    branchState = 'loading';
    renderBranchChips();
    if (els.branchHint) { els.branchHint.textContent = '读取权限分院…'; els.branchHint.className = 'hint'; }
    els.btnBranchReload.disabled = true;
    try {
      const list = await fetchPermittedBranches();
      if (!list.length) throw new Error('权限分院为空');
      branchPerms = list;
      branchState = 'ready';
      const cfg = readJSON(CFG_KEY, {});
      const allowed = new Set(list.map((b) => b.code));
      const kept = (Array.isArray(cfg.branches) ? cfg.branches : []).filter((c) => allowed.has(c));
      selectedBranches.clear();
      if (kept.length) kept.forEach((c) => selectedBranches.add(c));
      else list.forEach((b) => selectedBranches.add(b.code));
    } catch (e) {
      branchState = 'error';
      const cur = detectBranch();
      branchPerms = [{ code: cur, name: cur, short: cur }];
      selectedBranches.clear();
      selectedBranches.add(cur);
    } finally {
      els.btnBranchReload.disabled = false;
      renderBranchChips();
      updateCount();
    }
  }

  function refreshTplBox() {
    if (!els.tplBox) return;
    const all = readJSON(TPL_KEY, {});
    const def = all.__default__;
    if (!def) {
      els.tplBox.innerHTML = '<b>模板缺失</b>\n'
        + '脚本需要 4 个订单级字段（预约时间范围 / 图像获取方式 / 体检卡类型 / 支付方式），详情接口不返回。\n'
        + '请在页面上随便打开一条登记，点一次「保存基础信息」（不改任何值即可），脚本会自动记下来。';
      els.hdHint.textContent = '模板缺失';
      els.hdHint.className = 'hint warn';
      return;
    }
    const keys = Object.keys(all).filter((k) => k !== '__default__');
    els.tplBox.innerHTML = '<b>模板已就绪</b>（' + esc(def._at) + '，覆盖订单 ' + keys.length + ' 个）\n'
      + '\u2003有效期: ' + esc(JSON.stringify(def.appointmentTime || null)) + '\n'
      + '\u2003图像: ' + esc(def.fetchImageType || '-')
      + '\u3000卡类型: ' + esc(def.healthCardType || '-')
      + '\u3000支付: ' + esc(def.basePayType || '-');
    els.hdHint.textContent = '模板已就绪';
    els.hdHint.className = 'hint ok';
  }

  function setLog(s) {
    els.log.textContent = s;
    els.log.title = s;
  }

  function updateProgress(ctx) {
    if (!els.prog) return;
    const pct = ctx.progressTotal > 0
      ? Math.min(100, Math.round(ctx.progressDone / ctx.progressTotal * 100))
      : 0;
    els.prog.style.width = pct + '%';
  }

  function arrow(a, b) {
    if (a === b) return a || '-';
    return (a || '-') + '→' + (b || '-');
  }

  function resultClass(r) {
    if (r.indexOf('成功') === 0) return 'b-ok';
    if (r.indexOf('金额变动') === 0) return 'b-money';
    if (r.indexOf('失败') === 0) return 'b-fail';
    if (r.indexOf('跳过') === 0) return 'b-skip';
    return 'b-warn';
  }

  function renderRow(i, r) {
    const tr = document.createElement('tr');
    const cls = resultClass(r.result || '');
    const b = branchByCode(r.branch);
    const bTxt = b ? b.short : (r.branch || '-');
    const bTitle = b ? (b.name + '（' + b.code + '）') : (r.branch || '');
    tr.innerHTML = '<td class="idx">' + i + '</td>'
      + '<td><span class="bcode" title="' + escAttr(bTitle) + '">' + esc(bTxt) + '</span></td>'
      + '<td class="mono">' + esc(r.input) + '</td>'
      + '<td>' + esc(r.name) + '</td>'
      + '<td class="mono">' + esc(r.vid) + '</td>'
      + '<td class="mono">' + esc(arrow(r.netBefore, r.netAfter)) + '</td>'
      + '<td class="mono">' + esc(arrow(r.typeBefore, r.typeAfter)) + '</td>'
      + '<td><span class="badge ' + cls + '">' + esc(r.result) + '</span></td>'
      + '<td>' + esc(r.note) + '</td>';
    els.tbody.appendChild(tr);
  }

  function updateStat() {
    const c = { ok: 0, skip: 0, fail: 0, money: 0, warn: 0 };
    results.forEach((r) => {
      if (r.result.indexOf('成功') === 0) c.ok++;
      else if (r.result.indexOf('跳过') === 0) c.skip++;
      else if (r.result.indexOf('金额变动') === 0) c.money++;
      else if (r.result.indexOf('失败') === 0) c.fail++;
      else c.warn++;
    });
    els.stat.style.display = 'flex';
    els.stat.innerHTML = '<span class="pill">成功 <i class="c-ok">' + c.ok + '</i></span>'
      + '<span class="pill">跳过 <i>' + c.skip + '</i></span>'
      + '<span class="pill">失败 <i class="c-fail">' + c.fail + '</i></span>'
      + (c.money ? '<span class="pill">金额变动 <i class="c-money">' + c.money + '</i></span>' : '')
      + (c.warn ? '<span class="pill">待确认 <i class="c-warn">' + c.warn + '</i></span>' : '');
  }

  function addResultRow(r) {
    results.push(r);
    renderRow(results.length, r);
    updateStat();
  }

  function blankResult(input, result, note) {
    return {
      branch: '', input: input || '', name: '', vid: '',
      netBefore: '', netAfter: '', typeBefore: '', typeAfter: '',
      result: result, note: note || '',
    };
  }

  // 自检：确认登录态、签名、权限分院、模板，不写任何数据
  async function doSelfCheck() {
    if (running) return;
    setLog('自检中…');
    const out = [];
    try {
      let branches = [];
      try {
        branches = await fetchPermittedBranches();
        out.push('权限分院：✔ ' + branches.length + ' 个 —— '
          + branches.map((b) => b.name + '（' + b.code + '）').join('、'));
      } catch (e) {
        out.push('权限分院：✘ ' + e.message);
      }
      const sel = getSelectedBranches();
      const branch = (sel[0] && sel[0].code) || (branches[0] && branches[0].code) || detectBranch();
      out.push('处理顺序：' + (sel.length ? sel.map((b) => b.short + '(' + b.code + ')').join(' → ') : '（未选择分院）'));

      const ts = String(serverNow());
      const sign = await sha256Hex(MN_CLIENT + ts + SIGN_SECRET);
      out.push('签名：' + sign.slice(0, 16) + '…（长度 ' + sign.length + '）');
      out.push('时间戳：' + ts);

      const r = await api(P_DETAIL, { vid: '0', branchCode: branch }, branch);
      if (r.json && r.json.code !== undefined) {
        out.push('接口连通：✔  code=' + r.json.code + '  msg=' + (r.json.msg || '-'));
      } else {
        out.push('接口异常：✘  返回非业务 JSON（HTTP ' + r.status + '），可能是登录态失效');
        out.push('原始返回：' + r.text.slice(0, 120));
      }

      // 用一次真实区间查询验证列表接口与分段参数
      const today = new Date();
      const s = addDays(today, -6);
      const p = {
        pageRequest: {
          pageNum: 1, pageSize: 1, req: {
            branchCode: branch,
            createStartDate: fmtStamp(s, true),
            createEndDate: fmtStamp(today, false),
          },
        },
        serviceName: 'hcOrder',
      };
      const r2 = await api(P_LIST, p, branch);
      if (okOf(r2)) {
        out.push('区间查询：✔  近 7 天共 ' + ((r2.json.data || {}).totalSize || 0) + ' 条');
      } else {
        out.push('区间查询：✘  ' + errMsg(r2));
      }

      const tpl = readJSON(TPL_KEY, {}).__default__;
      out.push('模板：' + (tpl
        ? '✔ 已就绪（' + tpl._at + '）'
        : '✘ 缺失 —— 请打开任意登记，点一次「保存基础信息」'));
      if (tpl) {
        out.push('  有效期 ' + JSON.stringify(tpl.appointmentTime));
        out.push('  图像 ' + tpl.fetchImageType + ' ｜ 卡类型 ' + tpl.healthCardType + ' ｜ 支付 ' + tpl.basePayType);
      }
    } catch (e) {
      out.push('自检异常：✘ ' + e.message);
    }
    setLog('自检完成');
    alert(out.join('\n'));
  }

  // ============================================================
  // 主流程
  // ============================================================
  async function runTargetAndRecord(t, ctx) {
    setLog('处理 ' + (t.name || t.vid || t.input) + ' · ' + branchShort(t.branch)
      + (t.input && t.input !== t.vid ? ' · 来源 ' + t.input : ''));
    const r = await runOne(t, ctx);
    addResultRow(r);
    await sleep(200);
    return r;
  }

  /**
   * 身份证号：依次在每个所选分院查询 → 修改该院查到的记录 → 继续下一个分院。
   * 所有分院都跑完才算结束。
   */
  async function processCert(cert, ctx) {
    let foundAny = false;
    const qErrs = [];
    for (const b of ctx.branches) {
      setLog('查询身份证 ' + cert + ' · ' + b.short + '（' + b.code + '）');
      let rows = [];
      try {
        rows = await queryBranch(b.code, { certificateNumber: cert }, { stopOnFirst: false });
      } catch (e) {
        qErrs.push(b.short + '(' + b.code + ') ' + e.message);
        ctx.progressDone += 1;
        updateProgress(ctx);
        continue;
      }
      if (rows.length) {
        foundAny = true;
        let use = rows;
        let note = '';
        if (rows.length > 1) {
          note = ctx.latestOnly ? ('本院共 ' + rows.length + ' 单，已取最新') : ('本院共 ' + rows.length + ' 单');
          if (ctx.latestOnly) {
            use = rows.slice().sort((x, y) => String(y.appointmentDate || '').localeCompare(String(x.appointmentDate || ''))).slice(0, 1);
          }
        }
        for (const row of use) {
          const vid = String(row.vid || '');
          if (!vid || ctx.seenVids.has(vid)) continue;
          ctx.seenVids.add(vid);
          const t = {
            vid: vid,
            cert: cert,
            name: row.name || row.customerName || '',
            soaNo: row.soaOrderNo || '',
            branch: b.code,
            input: cert,
            note: note,
          };
          await runTargetAndRecord(t, ctx);
        }
      }
      ctx.progressDone += 1;
      updateProgress(ctx);
    }
    if (!foundAny) {
      addResultRow(blankResult(cert, '失败', qErrs.length
        ? '所选分院均无记录；查询异常：' + qErrs.slice(0, 2).join('；')
        : '所选分院均无记录'));
    } else if (qErrs.length) {
      addResultRow(blankResult(cert, '失败', '部分分院查询异常：' + qErrs.slice(0, 3).join('；')));
    }
  }

  /**
   * 预约单号：按分院轮转接力。
   * 先在第一个分院查所有未处理单号 → 命中的立即修改并标记已处理 →
   * 剩下的未处理单号进入下一个分院继续查，直到全部分院跑完。
   * 任一单号在某个分院命中即停止（预约单号唯一，只对应一条登记信息）。
   */
  async function processVids(vidList, ctx) {
    const seenInput = new Set();
    const pending = [];
    vidList.forEach((v) => {
      const val = String(v || '').trim();
      if (!val || seenInput.has(val)) return;
      seenInput.add(val);
      pending.push({ input: val, value: val, done: false, errors: [] });
    });
    if (!pending.length) return;

    for (const b of ctx.branches) {
      const remain = pending.filter((p) => !p.done);
      if (!remain.length) break;
      for (const p of remain) {
        setLog('分院 ' + b.short + ' · 查询预约单号 ' + p.value + '（本轮剩 ' + remain.length + ' 条）');
        let rows = [];
        let qErr = '';
        try {
          rows = await queryBranch(b.code, { vid: p.value }, { stopOnFirst: true });
        } catch (e) {
          qErr = e.message;
        }
        if (!rows.length && !qErr) {
          // 列表没查到，用操作日志判断该单是否在本院（日志按分院隔离）
          const snap = await opLogFetch(b.code, p.value, 1);
          if (snap && snap.total > 0) {
            try {
              const d = await getDetail(p.value, b.code);
              rows = [{
                vid: p.value,
                name: d.customerName || '',
                soaOrderNo: d.soaOrderNo || '',
                branchCode: d.branchCode || b.code,
                __fromLog: true,
              }];
            } catch (e) { /* 日志有记录但详情拉不到，继续下一个分院 */ }
          }
        }
        if (rows.length) {
          const row = rows[0];
          const vid = String(row.vid || p.value);
          if (!ctx.seenVids.has(vid)) {
            ctx.seenVids.add(vid);
            const t = {
              vid: vid,
              cert: '',
              name: row.name || row.customerName || '',
              soaNo: row.soaOrderNo || '',
              branch: b.code,
              input: p.value,
              note: row.__fromLog ? '经操作日志定位' : '',
            };
            await runTargetAndRecord(t, ctx);
          }
          p.done = true;
        } else if (qErr) {
          p.errors.push(b.code + ' ' + qErr);
        }
        ctx.progressDone += 1;
        updateProgress(ctx);
      }
    }

    const missed = pending.filter((p) => !p.done);
    missed.forEach((p) => {
      addResultRow(blankResult(p.input, '失败', p.errors.length
        ? '各分院查询异常：' + p.errors.slice(0, 2).join('；')
        : '所选分院均未找到该预约单号'));
    });
  }

  // 订单号 / 单位+时间：按所选分院轮流扫描
  async function collectScanTargets(ctx) {
    const list = [];
    const seen = new Set();
    const push = (t) => {
      if (!t.vid || seen.has(t.vid)) return;
      seen.add(t.vid);
      list.push(t);
    };

    if (curSrc === 'order') {
      const soaList = activeLines().map((x) => x.toUpperCase());
      if (!soaList.length) throw new Error('先填订单号');
      const start = parseDay(els.orderStart.value);
      const end = parseDay(els.orderEnd.value);
      if (!start || !end || start > end) throw new Error('创建时间区间不合法');
      const want = new Set(soaList);
      for (const soa of soaList) {
        const before = list.length;
        for (const b of ctx.branches) {
          setLog('扫描 ' + b.short + ' · 订单 ' + soa);
          await scanRange(b.code, { soaOrderNo: soa }, start, end, async (rows) => {
            rows.forEach((row) => {
              const no = String(row.soaOrderNo || '');
              if (!want.has(no)) return;
              if (row.branchCode && row.branchCode !== b.code) return;
              push(rowToTarget(row, soa, b.code));
            });
          }, (s) => setLog(b.short + ' · ' + soa + ' · ' + s));
        }
        if (list.length === before) {
          addResultRow(blankResult(soa, '失败', '各分院在该创建时间区间内都没找到本订单的人：放宽时间范围，或确认订单号是否正确'));
        }
      }
      return list;
    }

    const code = els.companyCode.value.trim();
    if (!code) throw new Error('先填单位代码');
    const start = parseDay(els.compStart.value);
    const end = parseDay(els.compEnd.value);
    if (!start || !end || start > end) throw new Error('创建时间区间不合法');
    const beforeUnit = list.length;
    for (const b of ctx.branches) {
      setLog('扫描 ' + b.short + ' · 单位 ' + code);
      await scanRange(b.code, { companyCode: code }, start, end, async (rows) => {
        rows.forEach((row) => {
          if (row.branchCode && row.branchCode !== b.code) return;
          push(rowToTarget(row, '', b.code));
        });
      }, (s) => setLog(b.short + ' · ' + s));
    }
    if (list.length === beforeUnit) {
      addResultRow(blankResult(code, '失败', '该单位在所选分院、该创建时间区间内没有登记记录：换个区间或确认分院/单位代码'));
    }
    return list;
  }

  function setBusy(busy) {
    running = busy;
    els.btnDry.disabled = busy;
    els.btnRun.disabled = busy;
    els.btnSelf.disabled = busy;
    els.btnBranchAll.disabled = busy;
    els.btnBranchReload.disabled = busy;
    els.tblbox.style.display = busy ? '' : els.tblbox.style.display;
    renderBranchChips();
  }

  async function start(dry) {
    if (running) return;

    const selBranches = getSelectedBranches();
    if (!selBranches.length) { alert('请至少选择一个处理分院'); return; }

    const doNet = els.doNet.checked;
    const doType = els.doType.checked;
    if (!doNet && !doType) { alert('至少勾选一个修改项'); return; }

    if (curSrc === 'list' && !activeLines().length) { alert('先贴名单'); return; }
    if (curSrc === 'order' && !activeLines().length) { alert('先填订单号'); return; }
    if (curSrc === 'company' && !els.companyCode.value.trim()) { alert('先填单位代码'); return; }

    const picked = readJSON(TPL_KEY, {});
    if (!picked.__default__ && !dry) {
      alert('模板还没捕获。\n\n请在页面上打开任意一条登记，点一次「保存基础信息」（不改值也行），再回来跑。');
      return;
    }

    persistCfg();
    setBusy(true);
    els.tbody.innerHTML = '';
    results = [];
    els.btnExport.disabled = true;
    els.prog.style.width = '0';
    els.stat.style.display = 'none';
    els.tblbox.style.display = '';

    const ctx = {
      branches: selBranches,
      branch: selBranches[0].code,
      netTarget: Number(els.target.value),
      doNet: doNet,
      doType: doType,
      dry: dry,
      latestOnly: els.latestOnly.checked,
      seenVids: new Set(),
      progressDone: 0,
      progressTotal: 0,
    };

    try {
      if (curSrc === 'list') {
        const lines = activeLines();
        const certs = [];
        const vids = [];
        const seenCert = new Set();
        const seenVid = new Set();
        lines.forEach((line) => {
          if (isVidLike(line)) {
            if (!seenVid.has(line)) { seenVid.add(line); vids.push(line); }
          } else {
            const c = normalizeCert(line);
            if (c && !seenCert.has(c)) { seenCert.add(c); certs.push(c); }
          }
        });
        if (!certs.length && !vids.length) { setLog('没有可处理的数据'); return; }
        ctx.progressTotal = Math.max(1, (certs.length + vids.length) * selBranches.length);

        setLog('待处理：身份证 ' + certs.length + ' 条，预约单号 ' + vids.length + ' 条 · 分院 '
          + selBranches.map((b) => b.short).join(' → '));
        if (!dry) {
          const estimate = certs.length * selBranches.length + vids.length;
          if (estimate > 200) {
            const ok = confirm('本次预计最多写入 ' + estimate + ' 条记录，确认继续？\n（建议先干跑预览）');
            if (!ok) { setLog('已取消'); return; }
          }
        }

        // 身份证：每条依次跑完全部分院
        for (const cert of certs) {
          await processCert(cert, ctx);
        }
        // 预约单号：按分院轮转接力
        if (vids.length) {
          await processVids(vids, ctx);
        }
      } else {
        setLog('收集目标…');
        const targets = await collectScanTargets(ctx);
        setLog('共 ' + targets.length + ' 条待处理');
        if (!targets.length) { setLog('没有可处理的数据'); return; }
        if (!dry && targets.length > 200) {
          const ok = confirm('本次将写入 ' + targets.length + ' 条记录，确认继续？\n（建议先干跑预览）');
          if (!ok) { setLog('已取消'); return; }
        }
        ctx.progressTotal = Math.max(1, targets.length);
        for (let i = 0; i < targets.length; i++) {
          await runTargetAndRecord(targets[i], ctx);
          ctx.progressDone = i + 1;
          updateProgress(ctx);
        }
      }
      els.prog.style.width = '100%';
      setLog(dry ? '干跑完成，未写入任何数据' : '执行完成');
    } catch (e) {
      setLog('中断：' + e.message);
    } finally {
      setBusy(false);
      els.btnExport.disabled = results.length === 0;
    }
  }

  function exportCSV() {
    const head = ['分院', '来源', '姓名', '预约单号', '网络报告改前', '网络报告改后', '体检类型改前', '体检类型改后', '结果', '备注'];
    const rows = results.map((r) => [r.branch, r.input, r.name, r.vid, r.netBefore, r.netAfter, r.typeBefore, r.typeAfter, r.result, r.note]);
    const csv = [head].concat(rows)
      .map((row) => row.map((c) => '"' + String(c === undefined || c === null ? '' : c).replace(/"/g, '""') + '"').join(','))
      .join('\r\n');
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = '基础信息批量_' + new Date().toISOString().slice(0, 10) + '.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  }

  // ============================================================
  // 启动
  // ============================================================
  installTplHooks();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', buildUI, { once: true });
  } else {
    buildUI();
  }
})();
