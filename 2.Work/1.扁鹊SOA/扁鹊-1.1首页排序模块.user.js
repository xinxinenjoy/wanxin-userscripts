// ==UserScript==
// @name         扁鹊-1.1首页模块排序
// @namespace    https://tampermonkey.net/
// @version      5.2
// @description  SOA首页模块排序：支持网页原始顺序/脚本排序两种图标方案，并支持拖拽保存、列数、模块宽度及列间距设置；自动保存当前登录态，关闭浏览器后重新打开自动恢复。

// @match        *://*home.health-100.cn/*
// @grant        GM_cookie
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @run-at       document-start

// @author       WanXin
// @publishGroup bianque
// @publishID    soa-shouye
// @updateURL    https://scripts.wanxinxin.dpdns.org/bianque/soa-shouye.user.js
// @downloadURL  https://scripts.wanxinxin.dpdns.org/bianque/soa-shouye.user.js
// ==/UserScript==

(function () {
  "use strict";

  /* =========================================================
   * 1. 默认配置
   * ========================================================= */

  // 首次使用时采用此顺序。
  // 后续在页面拖拽后的顺序会自动保存到浏览器本地，
  // 不需要再打开控制台复制，也不需要再回来修改脚本。
  const DEFAULT_ORDER = [
    "权限管理",
    "星辰(CRM)",
    "前台管理",
    "蝶美系统",
    "SOA3-扁鹊",
    "低代码报表系统",
    "预约管理中心",
    "报告中心",
    "商品中心",
    "扁鹊基础配置",
    "导检中心",
    "检验",
    "重要异常",
    "检查",
    "店面管理-工程管理",
    "报告质控",
    "自助机",
    "门店管理",
    "主检中心",
    "客服管理中心",
    "检后管理",
    "特殊项目确认",
    "慧眼",
    "全国单主检",
    "星图",
    "星羽",
    "德晟投保",
    "内部运营管理",
    "主检",
    "客户全旅程运营"
  ];

  const DEFAULT_COLUMNS = 5;
  const MIN_COLUMNS = 4;
  const MAX_COLUMNS = 8;

  // 模块显示尺寸
  const DEFAULT_CARD_WIDTH = 260;
  const MIN_CARD_WIDTH = 220;
  const MAX_CARD_WIDTH = 420;

  const DEFAULT_COLUMN_GAP = 12;
  const MIN_COLUMN_GAP = 4;
  const MAX_COLUMN_GAP = 48;

  const DEFAULT_ROW_GAP = 14;
  const PANEL_WIDTH = 280;

  const ORDER_MODE = {
    ORIGINAL: "original",
    SCRIPT: "script"
  };

  // 继续沿用 v4.0 的 key。
  // 因此如果你已经用上一版排过顺序，新版会直接继承。
  const STORAGE = {
    order: "__soa_app_order_v4",
    columns: "__soa_app_columns_v4",
    buttonPos: "__soa_control_button_pos_v4",
    cardWidth: "__soa_app_card_width_v45",
    columnGap: "__soa_app_column_gap_v45",
    orderMode: "__soa_app_order_mode_v47"
  };

  const IDS = {
    style: "__soa_layout_style",
    button: "__soa_layout_button",
    panel: "__soa_layout_panel",
    columns: "__soa_columns_select",
    cardWidth: "__soa_card_width_input",
    columnGap: "__soa_column_gap_input",
    sortSwitch: "__soa_sort_switch",
    orderModeOriginal: "__soa_order_mode_original",
    orderModeScript: "__soa_order_mode_script",
    status: "__soa_layout_status",
    accountEntryPortal: "__soa_account_entry_portal",
    accountEntryLogin: "__soa_account_entry_login",
    accountMenu: "__soa_account_menu",
    loginStatus: "__soa_login_status",
    accountFeedback: "__soa_login_feedback"
  };

  const CLS = {
    row: "__soa_grid_row",
    sortable: "__soa_sortable",
    draggingSource: "__soa_dragging_source",
    placeholder: "__soa_drag_placeholder",
    ghost: "__soa_drag_ghost",
    movingButton: "__soa_moving"
  };

  /* =========================================================
   * 2. 运行状态
   * ========================================================= */

  let sortEnabled = false;
  let applying = false;
  let applyTimer = null;
  let rowEventsBoundTo = null;

  // 自定义拖拽状态
  let dragState = null;

  // pointerdown 后先进入“待起拖”状态。
  // 移动超过阈值后才真正开始拖拽，避免轻微抖动就触发排序。
  let pendingDrag = null;

  // pointermove 用 requestAnimationFrame 合并，
  // 避免高刷新率鼠标一帧触发多次 DOM 重排。
  let dragMoveRAF = 0;
  let latestMoveEvent = null;

  let suppressNextClick = false;

  // 仅记录当前页面生命周期中的网站原始顺序，不写入本地存储。
  const originalOrderSnapshots = new Map();

  const DRAG_ACTIVATION_DISTANCE = 8;

  // 网格锁定：
  // 拖动中心进入某个 Grid 槽位后，只触发一次移动。
  // 只要中心仍在同一个槽位里，就不再重复判定。
  const GRID_SLOT_HYSTERESIS = 4;

  /* =========================================================
   * 3. localStorage 安全封装
   * ========================================================= */

  function storageGet(key, fallback = null) {
    try {
      const value = localStorage.getItem(key);
      return value === null ? fallback : value;
    } catch (e) {
      console.warn("[SOA布局] localStorage读取失败：", e);
      return fallback;
    }
  }

  function storageSet(key, value) {
    try {
      localStorage.setItem(key, value);
      return true;
    } catch (e) {
      console.warn("[SOA布局] localStorage写入失败：", e);
      return false;
    }
  }

  function storageRemove(key) {
    try {
      localStorage.removeItem(key);
    } catch (e) {
      console.warn("[SOA布局] localStorage删除失败：", e);
    }
  }

  /* =========================================================
   * 3.5 登录态保存与恢复（GM_cookie + GM 存储）
   * ========================================================= */

  // gToken_prod 是 HttpOnly + Session Cookie：关闭浏览器后会被清掉。
  // 这里只做一件事：登录后保存当前 Cookie 快照，关闭浏览器再打开时自动恢复；
  // 不做多账号、备注、有效期倒计时、续期或切换账号。
  const LOGIN = {
    stateKey: "__soa_login_state_v1",
    legacyVaultKey: "__soa_login_vault_v2",
    legacyBackupKey: "__soa_login_cookie_backup_v1",
    legacySuppressKey: "__soa_login_cookie_suppress_v1",
    tabAuthFlag: "__soa_login_tab_authenticated",
    restoreGuardKey: "__soa_login_restore_attempted",
    coreCookieName: "gToken_prod",
    userIdNames: ["userId_prod", "userId_dr"],
    authNames: ["gToken_prod", "userId_prod", "userId_dr"],
    ignoreNames: ["acw_tc", "aliyungf_tc"],
    domain: "health-100.cn",
    listUrl: "https://home.health-100.cn/",
    cookieKeepMs: 180 * 24 * 60 * 60 * 1000,
    checkIntervalMs: 1500,
    syncIntervalMs: 60 * 1000
  };

  let loginPersistUnavailable = false;
  let loginCookieAccessBlocked = false;
  let loginCookieAccessWarned = false;
  let loginSyncing = false;
  let sessionSawAuth = false;
  let lastVisibleUserId = "";
  let suppressedLoginFingerprint = "";

  function isLoginPersistenceAvailable() {
    return (
      typeof GM_cookie !== "undefined" &&
      GM_cookie &&
      typeof GM_cookie.list === "function" &&
      typeof GM_cookie.set === "function" &&
      typeof GM_getValue === "function" &&
      typeof GM_setValue === "function" &&
      typeof GM_deleteValue === "function"
    );
  }

  function gmCookieList(details) {
    return new Promise((resolve, reject) => {
      try {
        GM_cookie.list(details, (cookies, error) => {
          if (error) {
            reject(error instanceof Error ? error : new Error(String(error)));
            return;
          }
          resolve(Array.isArray(cookies) ? cookies : []);
        });
      } catch (error) {
        reject(error);
      }
    });
  }

  function gmCookieSet(details) {
    return new Promise((resolve, reject) => {
      try {
        GM_cookie.set(details, error => {
          if (error) {
            reject(error instanceof Error ? error : new Error(String(error)));
            return;
          }
          resolve();
        });
      } catch (error) {
        reject(error);
      }
    });
  }

  function isLoginAuthCookie(cookie) {
    const name = cookie?.name;
    if (!name) return false;
    if (LOGIN.ignoreNames.includes(name)) return false;
    if (LOGIN.authNames.includes(name)) return true;

    // 未来若新增会话级登录 cookie，也一并纳入保存范围。
    const domain = String(cookie.domain || "").replace(/^\./, "");
    return (
      Boolean(cookie.session) &&
      (domain === LOGIN.domain ||
        domain.endsWith(`.${LOGIN.domain}`))
    );
  }

  function listLoginCookies() {
    return gmCookieList({ url: LOGIN.listUrl });
  }

  function buildCookieWriteDetails(cookie, expirationDate) {
    const details = {
      url: LOGIN.listUrl,
      name: cookie.name,
      value: cookie.value,
      domain: cookie.domain,
      path: cookie.path || "/",
      secure: Boolean(cookie.secure),
      httpOnly: Boolean(cookie.httpOnly)
    };

    if (cookie.sameSite) {
      details.sameSite = cookie.sameSite;
    }

    if (Number.isFinite(expirationDate)) {
      details.expirationDate = expirationDate;
    }

    return details;
  }

  function serializeAuthCookies(cookies) {
    return cookies
      .filter(
        cookie =>
          cookie &&
          cookie.name &&
          isLoginAuthCookie(cookie) &&
          typeof cookie.value === "string" &&
          cookie.value !== ""
      )
      .map(cookie => ({
        name: cookie.name,
        value: cookie.value,
        domain: cookie.domain || `.${LOGIN.domain}`,
        path: cookie.path || "/",
        secure: Boolean(cookie.secure),
        httpOnly: Boolean(cookie.httpOnly),
        ...(cookie.sameSite ? { sameSite: cookie.sameSite } : {})
      }));
  }

  function cookieFingerprint(cookies) {
    return cookies
      .map(cookie =>
        [
          cookie.name,
          cookie.value,
          cookie.domain || "",
          cookie.path || ""
        ].join("=")
      )
      .sort()
      .join("\u001f");
  }

  function readAuthUserId(cookies) {
    const list = Array.isArray(cookies) ? cookies : [];
    const userCookie =
      list.find(cookie => cookie.name === "userId_prod" && cookie.value) ||
      list.find(cookie => cookie.name === "userId_dr" && cookie.value);
    return userCookie ? String(userCookie.value) : "";
  }

  function hasAuthCore(cookies) {
    return cookies.some(
      cookie =>
        cookie.name === LOGIN.coreCookieName && cookie.value
    );
  }

  function hasAuthUser(cookies) {
    return cookies.some(
      cookie =>
        (cookie.name === "userId_prod" ||
          cookie.name === "userId_dr") &&
        cookie.value
    );
  }

  function readDomAccountName() {
    try {
      if (typeof document === "undefined") return "";
      const nav = document.querySelector(".layout-nav");
      if (!nav) return "";

      for (const span of nav.querySelectorAll(":scope > span")) {
        if (span.classList.contains("ivu-avatar")) continue;
        const text = (span.textContent || "").trim();
        if (text && !/^账号[:：]/.test(text)) {
          return text.slice(0, 20);
        }
      }
    } catch {
      // 忽略
    }
    return "";
  }

  function isLoginRoute() {
    try {
      const path = location.pathname || "";
      const hash = location.hash || "";
      return (
        /^\/login(\/|$)/i.test(path) ||
        /^#\/login(\/|$)/i.test(hash)
      );
    } catch {
      return false;
    }
  }

  function readVisibleCookie(name) {
    try {
      for (const part of document.cookie.split(";")) {
        const index = part.indexOf("=");
        if (index < 0) continue;
        if (part.slice(0, index).trim() === name) {
          return decodeURIComponent(part.slice(index + 1).trim());
        }
      }
    } catch {
      // 忽略
    }
    return "";
  }

  function getVisibleUserId() {
    return (
      readVisibleCookie("userId_prod") ||
      readVisibleCookie("userId_dr") ||
      ""
    );
  }

  /* ---------- 单份登录态存储 ---------- */

  function normalizeLoginState(raw) {
    if (!raw || typeof raw !== "object") return null;
    const cookies = serializeAuthCookies(
      Array.isArray(raw.cookies) ? raw.cookies : []
    );
    if (!hasAuthCore(cookies)) return null;

    return {
      version: 1,
      userId: String(raw.userId || readAuthUserId(cookies) || ""),
      label: String(raw.label || "").trim().slice(0, 24),
      cookies,
      savedAt: Number.isFinite(Number(raw.savedAt))
        ? Number(raw.savedAt)
        : 0
    };
  }

  function writeLoginState(state) {
    try {
      GM_setValue(LOGIN.stateKey, JSON.stringify(state));
      return true;
    } catch (error) {
      console.warn("[SOA布局] 保存登录态失败：", error);
      return false;
    }
  }

  function cleanupLegacyLoginData() {
    for (const key of [
      LOGIN.legacyVaultKey,
      LOGIN.legacyBackupKey,
      LOGIN.legacySuppressKey
    ]) {
      try {
        GM_deleteValue(key);
      } catch {
        // 忽略
      }
    }
  }

  function migrateLegacyLoginState() {
    // v5.0/v5.1 多账号账号库：只取上次使用的账号（或第一条）。
    try {
      const rawVault = GM_getValue(LOGIN.legacyVaultKey, "");
      if (rawVault) {
        const vault =
          typeof rawVault === "string" ? JSON.parse(rawVault) : rawVault;
        const list = Array.isArray(vault?.accounts)
          ? vault.accounts
          : [];
        const account =
          list.find(item => item?.id === vault?.lastActiveId) ||
          list.find(item => Array.isArray(item?.cookies) && item.cookies.length) ||
          null;
        if (account) {
          const state = normalizeLoginState({
            userId: account.userId,
            label: account.label || account.remark || "",
            cookies: account.cookies,
            savedAt: account.lastSeenAt || account.loginAt || Date.now()
          });
          if (state) return state;
        }
      }
    } catch {
      // 忽略
    }

    // v5.0 之前的单份备份。
    try {
      const rawBackup = GM_getValue(LOGIN.legacyBackupKey, "");
      if (rawBackup) {
        const data =
          typeof rawBackup === "string"
            ? JSON.parse(rawBackup)
            : rawBackup;
        if (data && Array.isArray(data.cookies)) {
          const state = normalizeLoginState({
            cookies: data.cookies,
            savedAt: data.savedAt || Date.now()
          });
          if (state) return state;
        }
      }
    } catch {
      // 忽略
    }

    return null;
  }

  function readLoginState() {
    let raw = "";
    try {
      raw = GM_getValue(LOGIN.stateKey, "");
    } catch (error) {
      console.warn("[SOA布局] 读取登录态失败：", error);
      return null;
    }

    if (raw) {
      try {
        const data = typeof raw === "string" ? JSON.parse(raw) : raw;
        return normalizeLoginState(data);
      } catch (error) {
        console.warn("[SOA布局] 解析登录态失败：", error);
        return null;
      }
    }

    const migrated = migrateLegacyLoginState();
    if (migrated && writeLoginState(migrated)) {
      cleanupLegacyLoginData();
      console.log("[SOA布局] 已将旧版登录备份迁移为单份登录态");
      return migrated;
    }

    return null;
  }

  function deleteSavedLoginState() {
    try {
      GM_deleteValue(LOGIN.stateKey);
    } catch (error) {
      console.warn("[SOA布局] 清除登录态失败：", error);
    }
    cleanupLegacyLoginData();
  }

  /* ---------- Cookie 持久化 / 保存 / 恢复 ---------- */

  function markTabAuthenticated() {
    try {
      sessionStorage.setItem(LOGIN.tabAuthFlag, "1");
    } catch {
      // 忽略
    }
  }

  function wasTabAuthenticated() {
    try {
      return sessionStorage.getItem(LOGIN.tabAuthFlag) === "1";
    } catch {
      return false;
    }
  }

  function clearTabAuthenticated() {
    try {
      sessionStorage.removeItem(LOGIN.tabAuthFlag);
    } catch {
      // 忽略
    }
  }

  function wasRestoreAttempted() {
    try {
      return sessionStorage.getItem(LOGIN.restoreGuardKey) === "1";
    } catch {
      return false;
    }
  }

  function markRestoreAttempted() {
    try {
      sessionStorage.setItem(LOGIN.restoreGuardKey, "1");
    } catch {
      // 忽略
    }
  }

  async function persistAuthCookies(cookies) {
    // 仅把 Session Cookie 变成持久 Cookie，避免关闭浏览器就被清掉；
    // 不是滚动续期：已有足够剩余时间的持久 Cookie 直接跳过。
    const minExisting = Math.floor(
      (Date.now() + 7 * 24 * 60 * 60 * 1000) / 1000
    );
    const target = Math.floor(
      (Date.now() + LOGIN.cookieKeepMs) / 1000
    );

    for (const cookie of cookies) {
      const existing = Number(cookie.expirationDate);
      if (Number.isFinite(existing) && existing > minExisting) continue;
      try {
        await gmCookieSet(buildCookieWriteDetails(cookie, target));
      } catch (error) {
        console.warn(
          `[SOA布局] 持久化登录 cookie 失败（${cookie.name}）：`,
          error
        );
      }
    }
  }

  async function syncLoginState(options = {}) {
    if (loginPersistUnavailable || loginSyncing) return;
    loginSyncing = true;

    try {
      const cookies = await listLoginCookies();
      const authCookies = cookies.filter(
        cookie => isLoginAuthCookie(cookie) && cookie.value
      );

      if (!hasAuthCore(authCookies) && hasAuthUser(authCookies)) {
        // 篡改猴默认「允许脚本访问 Cookie」过滤 HttpOnly，
        // 此时看不到 gToken_prod，不能把残缺 Cookie 当登录态保存。
        loginCookieAccessBlocked = true;
        if (!loginCookieAccessWarned) {
          console.warn(
            "[SOA布局] 无法读取 HttpOnly 登录凭证 gToken_prod。请到篡改猴设置 →「允许脚本访问 Cookie」选择「所有 / All」，然后刷新页面。"
          );
          loginCookieAccessWarned = true;
        }
        refreshAccountUi();
        return;
      }

      if (!hasAuthCore(authCookies)) {
        refreshAccountUi();
        return;
      }

      loginCookieAccessBlocked = false;

      const snapshot = serializeAuthCookies(authCookies);
      if (!hasAuthCore(snapshot)) return;

      const snapshotFingerprint = cookieFingerprint(snapshot);
      if (
        suppressedLoginFingerprint &&
        snapshotFingerprint === suppressedLoginFingerprint
      ) {
        // 用户刚点了「清除已保存」：当前这份登录态不再自动写回，
        // 直到重新登录（Cookie 变化）后再保存。
        sessionSawAuth = true;
        lastVisibleUserId = getVisibleUserId();
        markTabAuthenticated();
        refreshAccountUi();
        return;
      }
      if (suppressedLoginFingerprint) suppressedLoginFingerprint = "";

      const existing = readLoginState();
      const label = readDomAccountName();
      const nextLabel = label || existing?.label || "";
      const changed =
        !existing ||
        cookieFingerprint(existing.cookies) !== snapshotFingerprint ||
        (nextLabel && existing.label !== nextLabel);

      if (changed || options.force) {
        writeLoginState({
          version: 1,
          userId: readAuthUserId(snapshot),
          label: nextLabel,
          cookies: snapshot,
          savedAt: Date.now()
        });
        if (changed) {
          console.log(
            "[SOA布局] 已保存当前登录态（关闭浏览器后重新打开会自动恢复）"
          );
        }
      }

      await persistAuthCookies(authCookies);

      sessionSawAuth = true;
      lastVisibleUserId = getVisibleUserId();
      markTabAuthenticated();
      refreshAccountUi();
    } catch (error) {
      console.warn("[SOA布局] 保存登录态失败：", error);
      if (/not supported|permission|denied|access/i.test(String(error))) {
        loginCookieAccessBlocked = true;
      }
      refreshAccountUi();
    } finally {
      loginSyncing = false;
    }
  }

  async function restoreLoginState(options = {}) {
    const manual = Boolean(options.manual);

    if (loginPersistUnavailable) {
      return { restored: 0, reloading: false, reason: "unavailable" };
    }

    // 登录页不自动恢复，避免抢在手动登录 / 验证码流程前面；
    // 但用户从登录页菜单主动点「恢复登录」允许执行。
    if (!manual && isLoginRoute()) {
      return { restored: 0, reloading: false, reason: "login-route" };
    }

    if (!manual) {
      if (wasRestoreAttempted()) {
        return { restored: 0, reloading: false, reason: "attempted" };
      }
      markRestoreAttempted();
    }

    const state = readLoginState();
    if (!state || !state.cookies.length) {
      return { restored: 0, reloading: false, reason: "empty" };
    }

    let cookies = [];
    try {
      cookies = await listLoginCookies();
    } catch (error) {
      console.warn("[SOA布局] 读取当前 Cookie 失败：", error);
      if (/not supported|permission|denied|access/i.test(String(error))) {
        loginCookieAccessBlocked = true;
      }
      return { restored: 0, reloading: false, reason: "error" };
    }

    const currentAuth = cookies.filter(
      cookie => isLoginAuthCookie(cookie) && cookie.value
    );

    if (!manual && hasAuthCore(currentAuth) && hasAuthUser(currentAuth)) {
      // 浏览器里还保留着完整登录 Cookie（可能是持久 Cookie 未丢）。
      await persistAuthCookies(currentAuth);
      sessionSawAuth = true;
      markTabAuthenticated();
      return { restored: 0, reloading: false, reason: "already" };
    }

    const target = Math.floor(
      (Date.now() + LOGIN.cookieKeepMs) / 1000
    );
    let restored = 0;

    for (const cookie of state.cookies) {
      if (!isLoginAuthCookie(cookie) || !cookie.value) continue;
      try {
        await gmCookieSet(buildCookieWriteDetails(cookie, target));
        restored++;
      } catch (error) {
        console.warn(
          `[SOA布局] 恢复登录 cookie 失败（${cookie.name}）：`,
          error
        );
      }
    }

    if (!restored) {
      return { restored: 0, reloading: false, reason: "failed" };
    }

    console.log(
      `[SOA布局] 已恢复 ${restored} 个登录 Cookie，刷新页面以携带登录态`
    );

    setTimeout(() => {
      try {
        if (manual && isLoginRoute()) {
          location.assign("/portal");
        } else {
          location.reload();
        }
      } catch {
        // 忽略
      }
    }, 80);

    return { restored, reloading: true, reason: "restored" };
  }

  /* ---------- 退出检测 ---------- */

  function handleSiteLogoutDetected() {
    clearTabAuthenticated();
    sessionSawAuth = false;
    lastVisibleUserId = "";
    suppressedLoginFingerprint = "";

    const hadSaved = Boolean(readLoginState());
    if (hadSaved) {
      deleteSavedLoginState();
      console.log("[SOA布局] 检测到退出登录：已清除保存的登录态");
    }
    refreshAccountUi();
  }

  function checkLoginSessionState() {
    ensureAccountEntries();
    if (loginPersistUnavailable) return;

    const onLoginRoute = isLoginRoute();
    const visibleUserId = getVisibleUserId();

    if (onLoginRoute) {
      if (
        !visibleUserId &&
        (sessionSawAuth || wasTabAuthenticated())
      ) {
        handleSiteLogoutDetected();
      }
      lastVisibleUserId = "";
      return;
    }

    if (visibleUserId) {
      sessionSawAuth = true;
      markTabAuthenticated();

      if (lastVisibleUserId !== visibleUserId) {
        lastVisibleUserId = visibleUserId;
        syncLoginState({ force: true });
      }
      return;
    }

    if (sessionSawAuth || wasTabAuthenticated()) {
      handleSiteLogoutDetected();
    }
  }

  /* ---------- 账号入口与简化菜单（门户顶栏 / 登录框右侧） ---------- */

  const ACCOUNT_ICON_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`;

  let accountMenuOpen = false;
  let accountMenuAnchorEl = null;
  let accountMenuCloseTimer = null;
  let accountUiListenersBound = false;
  let accountRepositionRaf = 0;
  let accountEnsureTimer = null;

  function isAccountBlocked() {
    return loginCookieAccessBlocked || loginPersistUnavailable;
  }

  function getLoginAccountInput() {
    try {
      return (
        document.querySelector(
          '.login-form input[placeholder*="账号/邮箱/手机号"], .login-form input[placeholder*="请输入账号"]'
        ) ||
        document.querySelector(
          'input[placeholder*="账号/邮箱/手机号"]'
        ) ||
        null
      );
    } catch {
      return null;
    }
  }

  function getLoginAccountAnchorRect() {
    const input = getLoginAccountInput();
    if (!input || !input.isConnected) return null;

    const wrap = input.closest(".login-input") || input;
    const rect = wrap.getBoundingClientRect();

    if (!rect || rect.width < 80 || rect.height < 20) return null;
    return rect;
  }

  function bindAccountEntryEvents(entry) {
    entry.addEventListener("click", event => {
      event.preventDefault();
      event.stopPropagation();
      toggleAccountMenu(entry);
    });
  }

  function createPortalAccountEntry(nav) {
    const entry = document.createElement("button");
    entry.id = IDS.accountEntryPortal;
    entry.type = "button";
    entry.className = "__soa_account_entry is_portal";
    entry.setAttribute("aria-haspopup", "dialog");
    entry.setAttribute("aria-expanded", "false");
    entry.setAttribute("aria-controls", IDS.accountMenu);
    entry.innerHTML = `<span class="__soa_entry_icon" aria-hidden="true">${ACCOUNT_ICON_SVG}</span><span class="__soa_entry_label">登录态</span><span class="__soa_entry_badge" hidden></span>`;
    bindAccountEntryEvents(entry);

    if (nav.firstChild) nav.insertBefore(entry, nav.firstChild);
    else nav.appendChild(entry);

    return entry;
  }

  function createLoginAccountEntry() {
    const entry = document.createElement("button");
    entry.id = IDS.accountEntryLogin;
    entry.type = "button";
    entry.className = "__soa_account_entry is_login";
    entry.setAttribute("aria-haspopup", "dialog");
    entry.setAttribute("aria-expanded", "false");
    entry.setAttribute("aria-controls", IDS.accountMenu);
    entry.innerHTML = `<span class="__soa_entry_icon" aria-hidden="true">${ACCOUNT_ICON_SVG}</span><span class="__soa_entry_badge" hidden></span>`;
    bindAccountEntryEvents(entry);
    return entry;
  }

  function positionLoginAccountEntry(entry) {
    if (!entry) return;

    const rect = getLoginAccountAnchorRect();
    if (!rect) {
      entry.style.visibility = "hidden";
      return;
    }

    const width = entry.offsetWidth || 38;
    const height = entry.offsetHeight || width;
    const gap = 8;
    let left = rect.right + gap;
    let top = rect.top + (rect.height - height) / 2;

    if (left + width > window.innerWidth - 8) {
      left = Math.max(8, window.innerWidth - width - 8);
    }
    top = Math.min(
      Math.max(8, top),
      Math.max(8, window.innerHeight - height - 8)
    );

    entry.style.left = `${Math.round(left)}px`;
    entry.style.top = `${Math.round(top)}px`;
    entry.style.visibility =
      rect.bottom > 0 && rect.top < window.innerHeight
        ? "visible"
        : "hidden";
  }

  function ensureAccountMenuEl() {
    let menu = document.getElementById(IDS.accountMenu);
    if (menu) return menu;
    if (!document.body) return null;

    menu = document.createElement("div");
    menu.id = IDS.accountMenu;
    menu.className = "__soa_account_menu";
    menu.setAttribute("role", "dialog");
    menu.setAttribute("aria-label", "登录状态");
    menu.setAttribute("aria-hidden", "true");
    menu.style.display = "none";
    menu.innerHTML = `
      <div class="__soa_menu_head">
        <span class="__soa_menu_heading">登录状态</span>
      </div>
      <span class="__soa_login_label" id="${IDS.loginStatus}">检查中…</span>
      <div class="__soa_menu_actions">
        <button class="__soa_acct_btn is_primary" type="button" data-action="restore-login">恢复登录</button>
        <button class="__soa_acct_btn is_danger" type="button" data-action="clear-login">清除已保存</button>
      </div>
      <div class="__soa_menu_feedback" id="${IDS.accountFeedback}" aria-live="polite"></div>
    `;
    menu.addEventListener("click", event => {
      const actionEl = event.target?.closest?.("[data-action]");
      if (!actionEl) return;
      event.preventDefault();
      handleAccountAction(actionEl.dataset.action);
    });
    document.body.appendChild(menu);
    return menu;
  }

  function ensureAccountUiListeners() {
    if (accountUiListenersBound) return;
    accountUiListenersBound = true;

    document.addEventListener(
      "pointerdown",
      event => {
        if (!accountMenuOpen) return;
        const menu = document.getElementById(IDS.accountMenu);
        const target = event.target;
        if (menu && menu.contains(target)) return;
        if (accountMenuAnchorEl && accountMenuAnchorEl.contains(target)) {
          return;
        }
        closeAccountMenu();
      },
      true
    );

    document.addEventListener(
      "keydown",
      event => {
        if (!accountMenuOpen || event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        closeAccountMenu({ restoreFocus: true });
      },
      true
    );

    window.addEventListener("resize", scheduleAccountUiReposition, {
      passive: true
    });
    window.addEventListener(
      "scroll",
      scheduleAccountUiReposition,
      { capture: true, passive: true }
    );
  }

  function scheduleAccountUiReposition() {
    if (accountRepositionRaf) return;
    const raf =
      typeof requestAnimationFrame === "function"
        ? requestAnimationFrame
        : callback => setTimeout(callback, 16);
    accountRepositionRaf = raf(() => {
      accountRepositionRaf = 0;
      const loginEntry = document.getElementById(IDS.accountEntryLogin);
      if (loginEntry?.isConnected) positionLoginAccountEntry(loginEntry);
      if (accountMenuOpen) positionAccountMenu();
    });
  }

  function ensureAccountEntries() {
    if (!document.body) return;

    if (!document.getElementById(IDS.style)) {
      if (!document.head) return;
      try {
        createStyle();
      } catch {
        return;
      }
    }

    ensureAccountUiListeners();
    ensureAccountMenuEl();

    const onLogin = isLoginRoute();
    const loginEl = document.getElementById(IDS.accountEntryLogin);
    const portalEl = document.getElementById(IDS.accountEntryPortal);

    if (onLogin) {
      if (portalEl) portalEl.remove();

      const rect = getLoginAccountAnchorRect();
      if (!rect) {
        if (loginEl) loginEl.remove();
        if (accountMenuOpen) closeAccountMenu();
        return;
      }

      let entry = loginEl;
      if (!entry) {
        entry = createLoginAccountEntry();
        document.body.appendChild(entry);
      }
      positionLoginAccountEntry(entry);
    } else {
      if (loginEl) loginEl.remove();

      const nav = document.querySelector(".layout-nav");
      if (!nav) {
        if (portalEl) portalEl.remove();
        if (accountMenuOpen) closeAccountMenu();
        return;
      }

      let entry = portalEl;
      if (!entry || !nav.contains(entry)) {
        if (entry) entry.remove();
        entry = createPortalAccountEntry(nav);
      }
    }

    if (accountMenuOpen) {
      const activeEntry = onLogin
        ? document.getElementById(IDS.accountEntryLogin)
        : document.getElementById(IDS.accountEntryPortal);

      if (!accountMenuAnchorEl || !accountMenuAnchorEl.isConnected) {
        if (activeEntry) {
          accountMenuAnchorEl = activeEntry;
          activeEntry.setAttribute("aria-expanded", "true");
          positionAccountMenu();
        } else {
          closeAccountMenu();
          return;
        }
      }
    }

    updateAccountEntryUi();
  }

  function scheduleEnsureAccountEntries() {
    if (accountEnsureTimer) return;
    accountEnsureTimer = setTimeout(() => {
      accountEnsureTimer = null;
      ensureAccountEntries();
    }, 140);
  }

  function positionAccountMenu() {
    const menu = document.getElementById(IDS.accountMenu);
    const anchor = accountMenuAnchorEl;

    if (
      !menu ||
      !anchor ||
      !anchor.isConnected ||
      !accountMenuOpen ||
      menu.style.display === "none"
    ) {
      return;
    }

    const anchorRect = anchor.getBoundingClientRect();
    const menuWidth = menu.offsetWidth || 288;
    const menuHeight = menu.offsetHeight || 150;
    const gap = 8;
    const isPortal = anchor.id === IDS.accountEntryPortal;

    let left = anchorRect.right - menuWidth;
    let top = anchorRect.bottom + gap;

    if (top + menuHeight > window.innerHeight - 8) {
      const above = anchorRect.top - menuHeight - gap;
      top =
        above >= 8
          ? above
          : Math.max(8, window.innerHeight - menuHeight - 8);
    }

    left = Math.min(
      Math.max(8, left),
      Math.max(8, window.innerWidth - menuWidth - 8)
    );
    top = Math.min(
      Math.max(8, top),
      Math.max(8, window.innerHeight - menuHeight - 8)
    );

    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;

    const originX = Math.min(
      Math.max(anchorRect.left + anchorRect.width / 2 - left, 0),
      menuWidth
    );
    const originY = isPortal
      ? 0
      : Math.min(
          Math.max(anchorRect.top + anchorRect.height / 2 - top, 0),
          menuHeight
        );
    menu.style.transformOrigin =
      `${Math.round(originX)}px ${Math.round(originY)}px`;
  }

  function getAccountStatusSummary(state) {
    if (loginPersistUnavailable) {
      return "登录态保持未启用（缺少 GM_cookie / 存储权限）";
    }
    if (loginCookieAccessBlocked) {
      return "需在篡改猴允许访问 Cookie（含 HttpOnly）";
    }
    if (!state) return "暂无保存的登录态";
    const label = state.label ? `（${state.label}）` : "";
    return `已保存登录态${label}，关闭浏览器后可自动恢复`;
  }

  function updateAccountEntryUi() {
    const entries = [
      document.getElementById(IDS.accountEntryPortal),
      document.getElementById(IDS.accountEntryLogin)
    ].filter(Boolean);
    if (!entries.length) return;

    const state = readLoginState();
    const blocked = isAccountBlocked();
    const summary = getAccountStatusSummary(state);

    for (const entry of entries) {
      const isOpen =
        accountMenuOpen && accountMenuAnchorEl === entry;
      entry.classList.toggle("is_open", isOpen);
      entry.classList.toggle("is_blocked", blocked);
      entry.setAttribute("aria-expanded", isOpen ? "true" : "false");

      const titleText = `SOA 登录态：${summary}`;
      if (entry.title !== titleText) entry.title = titleText;
      const ariaText = `登录状态，${summary}`;
      if (entry.getAttribute("aria-label") !== ariaText) {
        entry.setAttribute("aria-label", ariaText);
      }

      const badge = entry.querySelector(".__soa_entry_badge");
      if (!badge) continue;

      let badgeText = "";
      let badgeHidden = true;
      if (blocked) {
        badgeText = "!";
        badgeHidden = false;
      } else if (state) {
        badgeText = "✓";
        badgeHidden = false;
      }

      if (badge.hidden !== badgeHidden) badge.hidden = badgeHidden;
      if (badge.textContent !== badgeText) {
        badge.textContent = badgeText;
      }
    }
  }

  function updateLoginMenuContent() {
    const menu = document.getElementById(IDS.accountMenu);
    if (!menu) return;

    const state = readLoginState();
    const blocked = isAccountBlocked();
    const summary = getAccountStatusSummary(state);
    let text;

    if (loginPersistUnavailable) {
      text = "未启用：缺少 GM_cookie / 脚本存储权限";
    } else if (loginCookieAccessBlocked) {
      text =
        "需在篡改猴允许访问 Cookie（含 HttpOnly）。请到篡改猴 → 管理面板 → 设置 → 配置模式「高级」→「安全」→「允许脚本访问 Cookie」选择「所有 / All」，然后刷新页面。";
    } else if (state) {
      const label = state.label ? `${state.label} · ` : "";
      text = isLoginRoute()
        ? `已保存登录态：${label}点「恢复登录」直接进入门户`
        : `已保存登录态：${label}关闭浏览器后重新打开会自动恢复`;
    } else {
      text = isLoginRoute()
        ? "暂无已保存的登录态，登录一次后会自动保存"
        : "暂无已保存的登录态，登录后会自动保存";
    }

    const status = document.getElementById(IDS.loginStatus);
    if (status) {
      if (status.textContent !== text) status.textContent = text;
      status.classList.toggle("is_warn", blocked);
    }

    const restoreBtn = menu.querySelector(
      '[data-action="restore-login"]'
    );
    const clearBtn = menu.querySelector(
      '[data-action="clear-login"]'
    );

    if (restoreBtn) {
      const showRestore = Boolean(state) && !blocked;
      if (restoreBtn.hidden !== !showRestore) {
        restoreBtn.hidden = !showRestore;
      }
    }
    if (clearBtn) {
      const showClear = Boolean(state);
      if (clearBtn.hidden !== !showClear) {
        clearBtn.hidden = !showClear;
      }
    }

    // 状态摘要保持可访问性语义。
    menu.setAttribute("aria-label", `登录状态：${summary}`);
  }

  function refreshAccountUi() {
    ensureAccountEntries();
    if (accountMenuOpen) {
      updateLoginMenuContent();
      positionAccountMenu();
    }
  }

  function updateLoginStatusUi() {
    refreshAccountUi();
  }

  function showAccountFeedback(text, isError = false) {
    const el = document.getElementById(IDS.accountFeedback);
    if (!el) return;

    clearTimeout(showAccountFeedback._timer);

    if (!text) {
      el.textContent = "";
      el.classList.remove("is_error");
      return;
    }

    el.textContent = text;
    el.classList.toggle("is_error", Boolean(isError));
    showAccountFeedback._timer = setTimeout(() => {
      if (el.textContent === text) {
        el.textContent = "";
        el.classList.remove("is_error");
      }
    }, 3200);
  }

  function notifyAccount(text, isError = false) {
    showAccountFeedback(text, isError);
    try {
      showStatus(text);
    } catch {
      // 忽略
    }
  }

  function handleAccountAction(action) {
    if (action === "restore-login") {
      notifyAccount("正在恢复已保存的登录态…");
      restoreLoginState({ manual: true })
        .then(result => {
          if (result?.restored) {
            notifyAccount(
              `已恢复 ${result.restored} 个 Cookie，正在刷新页面…`
            );
            return;
          }
          if (result?.reason === "empty") {
            notifyAccount("没有可恢复的登录态", true);
          } else if (result?.reason === "unavailable") {
            notifyAccount("当前浏览器未授权 GM_cookie", true);
          } else {
            notifyAccount("恢复失败，请检查篡改猴 Cookie 权限", true);
          }
        })
        .catch(error => {
          console.warn("[SOA布局] 手动恢复登录态失败：", error);
          notifyAccount("恢复失败，请稍后重试", true);
        });
      return true;
    }

    if (action === "clear-login") {
      deleteSavedLoginState();
      notifyAccount("已清除保存的登录态");
      refreshAccountUi();
      (async () => {
        try {
          const cookies = await listLoginCookies();
          const authCookies = cookies.filter(
            cookie => isLoginAuthCookie(cookie) && cookie.value
          );
          if (hasAuthCore(authCookies)) {
            suppressedLoginFingerprint = cookieFingerprint(
              serializeAuthCookies(authCookies)
            );
          }
        } catch {
          // 忽略
        }
      })();
      return true;
    }

    return false;
  }

  function openAccountMenu(anchor) {
    const menu = ensureAccountMenuEl();
    if (!menu || !anchor || !anchor.isConnected) return;

    if (isPanelOpen()) closePanel();

    clearTimeout(accountMenuCloseTimer);
    accountMenuCloseTimer = null;
    (menu.getAnimations?.() || []).forEach(animation =>
      animation.cancel()
    );

    accountMenuOpen = true;
    accountMenuAnchorEl = anchor;

    menu.style.display = "flex";
    menu.setAttribute("aria-hidden", "false");
    showAccountFeedback("");
    refreshAccountUi();
    positionAccountMenu();

    if (
      prefersReducedMotion() ||
      typeof menu.animate !== "function"
    ) {
      return;
    }

    menu.animate(
      [
        { opacity: 0, transform: "translateY(-5px) scale(.97)" },
        { opacity: 1, transform: "translateY(0) scale(1)" }
      ],
      {
        duration: 190,
        easing: "cubic-bezier(.2, .9, .25, 1)"
      }
    );
  }

  function closeAccountMenu(options = {}) {
    if (!accountMenuOpen) return;

    const anchor = accountMenuAnchorEl;
    accountMenuOpen = false;
    accountMenuAnchorEl = null;

    if (anchor) {
      anchor.setAttribute("aria-expanded", "false");
    }

    if (options.restoreFocus && anchor?.isConnected) {
      try {
        anchor.focus({ preventScroll: true });
      } catch {
        // 忽略
      }
    }

    updateAccountEntryUi();

    const menu = document.getElementById(IDS.accountMenu);
    if (!menu) return;

    menu.setAttribute("aria-hidden", "true");

    const finish = () => {
      if (accountMenuOpen) return;
      clearTimeout(accountMenuCloseTimer);
      accountMenuCloseTimer = null;
      menu.style.display = "none";
      showAccountFeedback("");
    };

    if (
      prefersReducedMotion() ||
      typeof menu.animate !== "function"
    ) {
      finish();
      return;
    }

    (menu.getAnimations?.() || []).forEach(animation =>
      animation.cancel()
    );
    const animation = menu.animate(
      [
        { opacity: 1, transform: "translateY(0) scale(1)" },
        { opacity: 0, transform: "translateY(-4px) scale(.97)" }
      ],
      {
        duration: 130,
        easing: "cubic-bezier(.4, 0, 1, 1)"
      }
    );
    animation.onfinish = finish;
    accountMenuCloseTimer = setTimeout(finish, 180);
  }

  function toggleAccountMenu(anchor) {
    if (accountMenuOpen && accountMenuAnchorEl === anchor) {
      closeAccountMenu({ restoreFocus: true });
    } else {
      openAccountMenu(anchor);
    }
  }

  /* ---------- 启动 ---------- */

  function startLoginPersistence() {
    suppressedLoginFingerprint = "";
    if (!isLoginPersistenceAvailable()) {
      loginPersistUnavailable = true;
      refreshAccountUi();
      console.warn(
        "[SOA布局] 未授权 GM_cookie / GM 存储，登录态保存未启用"
      );
      return;
    }

    (async () => {
      try {
        const result = await restoreLoginState();
        if (result?.reloading) return;
      } catch (error) {
        console.warn("[SOA布局] 恢复登录态失败：", error);
        if (/not supported|permission|denied|access/i.test(String(error))) {
          loginCookieAccessBlocked = true;
        }
      }

      if (isLoginRoute()) {
        refreshAccountUi();
      } else {
        await syncLoginState({ force: true });
      }

      setInterval(checkLoginSessionState, LOGIN.checkIntervalMs);

      setInterval(() => {
        if (document.hidden) return;
        if (isLoginRoute()) {
          refreshAccountUi();
        } else {
          syncLoginState();
        }
      }, LOGIN.syncIntervalMs);

      document.addEventListener("visibilitychange", () => {
        if (document.hidden) return;
        if (isLoginRoute()) {
          checkLoginSessionState();
          refreshAccountUi();
        } else {
          syncLoginState();
        }
      });

      window.addEventListener("pageshow", event => {
        if (event.persisted && !isLoginRoute()) {
          syncLoginState({ force: true });
        }
      });
    })();
  }

  function getSavedOrder() {
    try {
      const raw = storageGet(STORAGE.order, "");
      if (!raw) return [...DEFAULT_ORDER];

      const arr = JSON.parse(raw);
      if (!Array.isArray(arr) || !arr.length) return [...DEFAULT_ORDER];

      return arr.filter(v => typeof v === "string" && v.trim());
    } catch {
      return [...DEFAULT_ORDER];
    }
  }

  function getSavedColumns() {
    const n = Number(storageGet(STORAGE.columns, DEFAULT_COLUMNS));

    // v4.0 曾经允许 2 / 3 列。
    // 新版最低 4 列，旧设置如果是 2 / 3 会自动回到 4 列。
    if (Number.isInteger(n) && n >= MIN_COLUMNS && n <= MAX_COLUMNS) {
      return n;
    }

    return DEFAULT_COLUMNS;
  }


  function getSavedOrderMode() {
    const value = storageGet(
      STORAGE.orderMode,
      ORDER_MODE.SCRIPT
    );

    return value === ORDER_MODE.ORIGINAL
      ? ORDER_MODE.ORIGINAL
      : ORDER_MODE.SCRIPT;
  }

  function getSavedCardWidth() {
    const n = Number(
      storageGet(
        STORAGE.cardWidth,
        DEFAULT_CARD_WIDTH
      )
    );

    if (
      Number.isFinite(n) &&
      n >= MIN_CARD_WIDTH &&
      n <= MAX_CARD_WIDTH
    ) {
      return Math.round(n);
    }

    return DEFAULT_CARD_WIDTH;
  }

  function getSavedColumnGap() {
    const n = Number(
      storageGet(
        STORAGE.columnGap,
        DEFAULT_COLUMN_GAP
      )
    );

    if (
      Number.isFinite(n) &&
      n >= MIN_COLUMN_GAP &&
      n <= MAX_COLUMN_GAP
    ) {
      return Math.round(n);
    }

    return DEFAULT_COLUMN_GAP;
  }

  /* =========================================================
   * 4. 页面元素定位
   * ========================================================= */

  function getRow() {
    const rows = Array.from(document.querySelectorAll(".ivu-row"));

    return (
      rows.find(row =>
        Array.from(row.children).some(child =>
          child.querySelector?.(".app-card .app-name, .app-name")
        )
      ) || null
    );
  }

  function getCols(row = getRow()) {
    if (!row) return [];

    return Array.from(row.children).filter(el =>
      !el.classList.contains(CLS.placeholder) &&
      el.querySelector?.(".app-card .app-name, .app-name")
    );
  }

  function getName(col) {
    return col?.querySelector(".app-name")?.innerText?.trim() || "";
  }

  /* =========================================================
   * 5. 左对齐固定宽度网格布局
   * ========================================================= */

  function applyGridLayout() {
    const row = getRow();
    if (!row) return;

    const columns = getSavedColumns();
    const cardWidth = getSavedCardWidth();
    const columnGap = getSavedColumnGap();

    row.classList.add(CLS.row);

    // 核心变化：
    // 不再 repeat(columns, minmax(0, 1fr)) 均分整行。
    // 改成固定宽度列，从左开始排列。
    row.style.setProperty(
      "grid-template-columns",
      `repeat(${columns}, ${cardWidth}px)`,
      "important"
    );

    row.style.setProperty(
      "justify-content",
      "start",
      "important"
    );

    row.style.setProperty(
      "column-gap",
      `${columnGap}px`,
      "important"
    );

    row.style.setProperty(
      "row-gap",
      `${DEFAULT_ROW_GAP}px`,
      "important"
    );

    getCols(row).forEach(col => {
      col.style.setProperty("width", `${cardWidth}px`, "important");
      col.style.setProperty("max-width", `${cardWidth}px`, "important");
      col.style.setProperty("flex", "none", "important");
      col.style.setProperty("box-sizing", "border-box", "important");

      const card = col.querySelector(".app-card");
      if (card) {
        card.style.setProperty("width", "100%", "important");
        card.style.setProperty("max-width", "none", "important");
        card.style.setProperty("box-sizing", "border-box", "important");
      }
    });

    updateControlButtonText();
  }

  function setColumns(columns) {
    const n = Number(columns);

    if (
      !Number.isInteger(n) ||
      n < MIN_COLUMNS ||
      n > MAX_COLUMNS
    ) {
      return;
    }

    storageSet(STORAGE.columns, String(n));
    applyGridLayout();
    showStatus(`每行最多显示 ${n} 列`);
  }

  function setCardWidth(width) {
    let n = Number(width);
    if (!Number.isFinite(n)) return;

    n = Math.round(
      Math.max(
        MIN_CARD_WIDTH,
        Math.min(MAX_CARD_WIDTH, n)
      )
    );

    storageSet(
      STORAGE.cardWidth,
      String(n)
    );

    const input =
      document.getElementById(
        IDS.cardWidth
      );

    if (input) {
      input.value = String(n);
    }

    applyGridLayout();
    showStatus(`模块宽度已设为 ${n}px`);
  }

  function setColumnGap(gap) {
    let n = Number(gap);
    if (!Number.isFinite(n)) return;

    n = Math.round(
      Math.max(
        MIN_COLUMN_GAP,
        Math.min(MAX_COLUMN_GAP, n)
      )
    );

    storageSet(
      STORAGE.columnGap,
      String(n)
    );

    const input =
      document.getElementById(
        IDS.columnGap
      );

    if (input) {
      input.value = String(n);
    }

    applyGridLayout();
    showStatus(`列间距已设为 ${n}px`);
  }

  /* =========================================================
   * 6. 排序保存与恢复
   * ========================================================= */

  // 当前页面可能是“全部”，也可能是“管理类 / 销售类”等部分分类。
  // 只显示部分模块时，只修改这些模块彼此的相对位置，
  // 不覆盖完整排序记录。
  function mergeVisibleOrder(visibleNames) {
    const currentSaved = getSavedOrder();
    const visibleSet = new Set(visibleNames);

    const result = [];
    let visibleIndex = 0;

    for (const name of currentSaved) {
      if (visibleSet.has(name)) {
        if (visibleIndex < visibleNames.length) {
          result.push(visibleNames[visibleIndex++]);
        }
      } else {
        result.push(name);
      }
    }

    // 新增模块或从未记录过的模块补到末尾
    for (const name of visibleNames) {
      if (!result.includes(name)) {
        result.push(name);
      }
    }

    return result;
  }

  function getVisibleOrderKey(names) {
    return [...names]
      .sort((a, b) => a.localeCompare(b, "zh-CN"))
      .join("\u001f");
  }

  function captureOriginalOrder(row = getRow()) {
    const names = getCols(row)
      .map(getName)
      .filter(Boolean);

    if (!names.length) return [];

    const key = getVisibleOrderKey(names);

    if (!originalOrderSnapshots.has(key)) {
      originalOrderSnapshots.set(
        key,
        [...names]
      );

      console.log(
        "[SOA布局] 已记录网页原始顺序：",
        names
      );
    }

    return (
      originalOrderSnapshots.get(key) ||
      [...names]
    );
  }

  function getOriginalOrder(row = getRow()) {
    const names = getCols(row)
      .map(getName)
      .filter(Boolean);

    if (!names.length) return [];

    const key = getVisibleOrderKey(names);

    return (
      originalOrderSnapshots.get(key) ||
      captureOriginalOrder(row)
    );
  }

  function restoreOriginalOrder() {
    const row = getRow();
    const cols = getCols(row);

    if (!row || !cols.length) return;

    const originalOrder =
      getOriginalOrder(row);

    const rank = new Map(
      originalOrder.map(
        (name, index) => [name, index]
      )
    );

    cols
      .map((col, index) => ({
        col,
        index,
        name: getName(col)
      }))
      .sort((a, b) => {
        const aKnown = rank.has(a.name);
        const bKnown = rank.has(b.name);

        if (aKnown && bKnown) {
          return rank.get(a.name) - rank.get(b.name);
        }

        if (aKnown) return -1;
        if (bKnown) return 1;
        return a.index - b.index;
      })
      .forEach(item =>
        row.appendChild(item.col)
      );
  }

  function isOriginalOrderApplied() {
    const row = getRow();
    const names = getCols(row)
      .map(getName)
      .filter(Boolean);

    if (!names.length) return true;

    const originalOrder =
      getOriginalOrder(row);

    return (
      names.length === originalOrder.length &&
      names.every(
        (name, index) =>
          name === originalOrder[index]
      )
    );
  }

  function saveCurrentOrder() {
    const names = getCols().map(getName).filter(Boolean);
    if (!names.length) return;

    const merged = mergeVisibleOrder(names);
    storageSet(STORAGE.order, JSON.stringify(merged));

    showStatus(`排序已自动保存，共 ${names.length} 个当前模块`);
    console.log("[SOA布局] 排序已自动保存：", merged);
  }

  function restoreOrder() {
    const row = getRow();
    const cols = getCols(row);
    if (!row || !cols.length) return;

    const savedOrder = getSavedOrder();
    const rank = new Map(savedOrder.map((name, index) => [name, index]));

    const indexed = cols.map((col, index) => ({
      col,
      index,
      name: getName(col)
    }));

    indexed.sort((a, b) => {
      const aKnown = rank.has(a.name);
      const bKnown = rank.has(b.name);

      if (aKnown && bKnown) {
        return rank.get(a.name) - rank.get(b.name);
      }

      if (aKnown) return -1;
      if (bKnown) return 1;

      // 两个都是系统后来新增的模块时，保持网站原始顺序
      return a.index - b.index;
    });

    indexed.forEach(item => row.appendChild(item.col));
  }

  function isOrderApplied() {
    const names = getCols().map(getName).filter(Boolean);
    if (!names.length) return true;

    const savedOrder = getSavedOrder();
    const rank = new Map(savedOrder.map((name, index) => [name, index]));

    const expected = names
      .map((name, index) => ({ name, index }))
      .sort((a, b) => {
        const aKnown = rank.has(a.name);
        const bKnown = rank.has(b.name);

        if (aKnown && bKnown) {
          return rank.get(a.name) - rank.get(b.name);
        }

        if (aKnown) return -1;
        if (bKnown) return 1;

        return a.index - b.index;
      })
      .map(item => item.name);

    return names.every((name, index) => name === expected[index]);
  }

  function resetToDefaultOrder() {
    storageSet(
      STORAGE.order,
      JSON.stringify(DEFAULT_ORDER)
    );

    storageSet(
      STORAGE.orderMode,
      ORDER_MODE.SCRIPT
    );

    sortEnabled = false;
    restoreOrder();
    applyGridLayout();
    updateSortableState();
    updateOrderModeUi();
    showStatus("已恢复脚本预设顺序");
  }

  /* =========================================================
   * 7. 排序状态
   * ========================================================= */

  function updateOrderModeUi() {
    const mode = getSavedOrderMode();

    const originalButton =
      document.getElementById(
        IDS.orderModeOriginal
      );

    const scriptButton =
      document.getElementById(
        IDS.orderModeScript
      );

    originalButton?.classList.toggle(
      "__soa_mode_active",
      mode === ORDER_MODE.ORIGINAL
    );

    scriptButton?.classList.toggle(
      "__soa_mode_active",
      mode === ORDER_MODE.SCRIPT
    );

    const checkbox =
      document.getElementById(
        IDS.sortSwitch
      );

    const switchWrap =
      checkbox?.closest(
        ".__soa_switch"
      );

    if (checkbox) {
      const disabled =
        mode === ORDER_MODE.ORIGINAL;

      checkbox.disabled = disabled;

      if (disabled) {
        checkbox.checked = false;
      }
    }

    if (switchWrap) {
      switchWrap.style.opacity =
        mode === ORDER_MODE.ORIGINAL
          ? "0.45"
          : "1";

      switchWrap.title =
        mode === ORDER_MODE.ORIGINAL
          ? "网页原始顺序下不启用拖拽排序"
          : "";
    }
  }

  function setOrderMode(mode) {
    const nextMode =
      mode === ORDER_MODE.ORIGINAL
        ? ORDER_MODE.ORIGINAL
        : ORDER_MODE.SCRIPT;

    if (dragState) {
      finishDrag(
        nextMode === ORDER_MODE.SCRIPT
      );
    } else if (pendingDrag) {
      cancelPendingDrag(
        pendingDrag.pointerId
      );
    }

    if (
      nextMode ===
      ORDER_MODE.ORIGINAL
    ) {
      sortEnabled = false;
    }

    storageSet(
      STORAGE.orderMode,
      nextMode
    );

    if (
      nextMode ===
      ORDER_MODE.ORIGINAL
    ) {
      restoreOriginalOrder();
    } else {
      restoreOrder();
    }

    applyGridLayout();
    updateSortableState();
    updateOrderModeUi();

    showStatus(
      nextMode === ORDER_MODE.ORIGINAL
        ? "已切换：网页原始顺序"
        : "已切换：脚本排序"
    );
  }

  function updateSortableState() {
    const scriptMode =
      getSavedOrderMode() ===
      ORDER_MODE.SCRIPT;

    getCols().forEach(col => {
      if (
        sortEnabled &&
        scriptMode
      ) {
        col.classList.add(CLS.sortable);
        col.style.cursor = "grab";
      } else {
        col.classList.remove(CLS.sortable, CLS.draggingSource);
        col.style.cursor = "";
      }
    });

    updateControlButtonText();
  }

  function setSortEnabled(enabled) {
    if (
      enabled &&
      getSavedOrderMode() !==
        ORDER_MODE.SCRIPT
    ) {
      sortEnabled = false;
      updateSortableState();
      updateOrderModeUi();
      showStatus(
        "请先切换到“脚本排序”再拖拽"
      );
      return;
    }

    sortEnabled = Boolean(enabled);

    if (!sortEnabled && pendingDrag) {
      try {
        pendingDrag.source.releasePointerCapture?.(
          pendingDrag.pointerId
        );
      } catch {
        // 忽略
      }
      pendingDrag = null;
    }

    if (!sortEnabled && dragState) {
      finishDrag(false);
    }

    updateSortableState();

    const checkbox =
      document.getElementById(
        IDS.sortSwitch
      );

    if (checkbox) {
      checkbox.checked =
        sortEnabled &&
        getSavedOrderMode() ===
          ORDER_MODE.SCRIPT;
    }

    updateOrderModeUi();

    if (sortEnabled) {
      showStatus("排序已开启，拖动卡片后自动保存");
    } else {
      if (
        getSavedOrderMode() ===
        ORDER_MODE.SCRIPT
      ) {
        saveCurrentOrder();
      }

      showStatus("排序已关闭");
      scheduleApply();
    }
  }

  /* =========================================================
   * 8. 网格槽位锁定拖拽核心
   * ========================================================= */

  function distanceFromStart(e, pending) {
    const dx = e.clientX - pending.startX;
    const dy = e.clientY - pending.startY;
    return Math.sqrt(dx * dx + dy * dy);
  }

  function startDrag(source, e, pending) {
    if (!sortEnabled || dragState || !source) return;

    const row = getRow();
    if (!row || !row.contains(source)) return;

    const rect = source.getBoundingClientRect();

    const ghost = source.cloneNode(true);
    ghost.classList.remove(
      CLS.sortable,
      CLS.draggingSource
    );
    ghost.classList.add(CLS.ghost);

    ghost.style.position = "fixed";
    ghost.style.left = "0px";
    ghost.style.top = "0px";
    ghost.style.width = `${rect.width}px`;
    ghost.style.height = `${rect.height}px`;
    ghost.style.margin = "0";
    ghost.style.zIndex = "100002";
    ghost.style.pointerEvents = "none";

    const placeholder = document.createElement("div");
    placeholder.className = CLS.placeholder;
    placeholder.style.height = `${rect.height}px`;

    // placeholder 取代原卡片的唯一 Grid 位置
    row.insertBefore(placeholder, source);

    source.classList.add(CLS.draggingSource);
    source.style.setProperty("display", "none", "important");

    document.body.appendChild(ghost);

    // 记录起始槽位。
    // placeholder 此时就在 source 原来的位置。
    const initialSlot = Array.from(row.children)
      .filter(el => el !== source)
      .indexOf(placeholder);

    dragState = {
      row,
      source,
      placeholder,
      ghost,
      pointerId: e.pointerId,
      offsetX: pending.offsetX,
      offsetY: pending.offsetY,
      ghostWidth: rect.width,
      ghostHeight: rect.height,

      // 网格锁定状态
      lockedSlot: initialSlot,
      lastResolvedSlot: initialSlot
    };

    document.body.classList.add("__soa_no_select");

    updateGhostPosition(e.clientX, e.clientY);
  }

  function updateGhostPosition(clientX, clientY) {
    if (!dragState?.ghost) return;

    const x = clientX - dragState.offsetX;
    const y = clientY - dragState.offsetY;

    // 走合成层属性（transform），拖动过程更跟手。
    dragState.ghost.style.transform =
      `translate3d(${x}px, ${y}px, 0) rotate(.4deg) scale(1.015)`;
  }

  function getGhostCenter(clientX, clientY) {
    if (!dragState) {
      return {
        x: clientX,
        y: clientY
      };
    }

    return {
      x:
        clientX -
        dragState.offsetX +
        dragState.ghostWidth / 2,
      y:
        clientY -
        dragState.offsetY +
        dragState.ghostHeight / 2
    };
  }

  function getGridMetrics() {
    if (!dragState) return null;

    const row = dragState.row;
    const columns = getSavedColumns();
    const rowRect = row.getBoundingClientRect();

    const columnGap = getSavedColumnGap();
    const rowGap = DEFAULT_ROW_GAP;
    const cellWidth = getSavedCardWidth();

    const placeholderRect =
      dragState.placeholder.getBoundingClientRect();

    const cellHeight =
      placeholderRect.height ||
      dragState.ghostHeight;

    return {
      rowRect,
      columns,
      columnGap,
      rowGap,
      cellWidth,
      cellHeight,
      pitchX: cellWidth + columnGap,
      pitchY: cellHeight + rowGap
    };
  }

  function getRenderableItems() {
    if (!dragState) return [];

    return Array.from(dragState.row.children).filter(
      el => el !== dragState.source
    );
  }

  function getMaxSlotIndex() {
    const items = getRenderableItems();

    // placeholder 已经包含在 items 内。
    // 最末位置就是 items.length - 1。
    return Math.max(0, items.length - 1);
  }

  function resolveGridSlot(centerX, centerY) {
    const metrics = getGridMetrics();
    if (!metrics) return null;

    const {
      rowRect,
      columns,
      pitchX,
      pitchY,
      cellWidth,
      cellHeight
    } = metrics;

    // 相对 Grid 左上角位置
    const x = centerX - rowRect.left;
    const y = centerY - rowRect.top;

    // 超出 Grid 左右边界时钳制到最边缘槽位
    let col = Math.floor(x / pitchX);
    let rowIndex = Math.floor(y / pitchY);

    col = Math.max(
      0,
      Math.min(columns - 1, col)
    );

    rowIndex = Math.max(0, rowIndex);

    // 当中心点恰好处在 gap 内时，不立即跳到下一格。
    // 让它向最近的实际 cell 吸附。
    const localX =
      x - col * pitchX;

    if (
      localX > cellWidth &&
      col < columns - 1
    ) {
      const gapX = localX - cellWidth;

      if (
        gapX >
        (pitchX - cellWidth) / 2
      ) {
        col += 1;
      }
    }

    const localY =
      y - rowIndex * pitchY;

    if (
      localY > cellHeight
    ) {
      const gapY = localY - cellHeight;

      if (
        gapY >
        (pitchY - cellHeight) / 2
      ) {
        rowIndex += 1;
      }
    }

    let slot =
      rowIndex * columns + col;

    slot = Math.max(
      0,
      Math.min(
        getMaxSlotIndex(),
        slot
      )
    );

    return slot;
  }

  function isCenterStillInsideLockedSlot(
    centerX,
    centerY,
    slot
  ) {
    const metrics = getGridMetrics();
    if (!metrics) return false;

    const {
      rowRect,
      columns,
      pitchX,
      pitchY,
      cellWidth,
      cellHeight
    } = metrics;

    const rowIndex =
      Math.floor(slot / columns);

    const col =
      slot % columns;

    const left =
      rowRect.left +
      col * pitchX;

    const top =
      rowRect.top +
      rowIndex * pitchY;

    const right =
      left + cellWidth;

    const bottom =
      top + cellHeight;

    // 加一点滞后边界。
    // 只有真正离开当前整块格子，才允许进入下一次判定。
    return (
      centerX >= left - GRID_SLOT_HYSTERESIS &&
      centerX <= right + GRID_SLOT_HYSTERESIS &&
      centerY >= top - GRID_SLOT_HYSTERESIS &&
      centerY <= bottom + GRID_SLOT_HYSTERESIS
    );
  }

  function movePlaceholderToSlot(slot) {
    if (!dragState) return;

    const row = dragState.row;
    const placeholder =
      dragState.placeholder;

    const items = getRenderableItems();

    const currentIndex =
      items.indexOf(placeholder);

    if (currentIndex === slot) {
      dragState.lockedSlot = slot;
      dragState.lastResolvedSlot = slot;
      return;
    }

    // 先从逻辑 items 中排除 placeholder，
    // 然后插到目标索引。
    const withoutPlaceholder =
      items.filter(
        el => el !== placeholder
      );

    if (
      slot >=
      withoutPlaceholder.length
    ) {
      row.appendChild(placeholder);
    } else {
      row.insertBefore(
        placeholder,
        withoutPlaceholder[slot]
      );
    }

    dragState.lockedSlot = slot;
    dragState.lastResolvedSlot = slot;
  }

  function updateDropPosition(
    clientX,
    clientY
  ) {
    if (!dragState) return;

    const center =
      getGhostCenter(
        clientX,
        clientY
      );

    // 核心逻辑：
    // 只要拖动卡片中心仍然处于当前“锁定格子”的整块区域内，
    // 完全不重新判定。
    if (
      Number.isInteger(
        dragState.lockedSlot
      ) &&
      isCenterStillInsideLockedSlot(
        center.x,
        center.y,
        dragState.lockedSlot
      )
    ) {
      return;
    }

    const newSlot =
      resolveGridSlot(
        center.x,
        center.y
      );

    if (
      newSlot === null ||
      newSlot ===
        dragState.lockedSlot
    ) {
      return;
    }

    // 真正进入新 Grid 槽位时只移动一次
    movePlaceholderToSlot(newSlot);
  }

  function processDragMove(e) {
    dragMoveRAF = 0;

    if (!e) return;

    // 尚未真正起拖
    if (
      pendingDrag &&
      !dragState
    ) {
      if (
        e.pointerId !==
        pendingDrag.pointerId
      ) {
        return;
      }

      const distance =
        distanceFromStart(
          e,
          pendingDrag
        );

      if (
        distance <
        DRAG_ACTIVATION_DISTANCE
      ) {
        return;
      }

      const pending = pendingDrag;
      pendingDrag = null;

      startDrag(
        pending.source,
        e,
        pending
      );
    }

    if (!dragState) return;

    if (
      e.pointerId !==
      dragState.pointerId
    ) {
      return;
    }

    updateGhostPosition(
      e.clientX,
      e.clientY
    );

    updateDropPosition(
      e.clientX,
      e.clientY
    );

    // 靠近页面上下边缘时自动滚动
    const edge = 72;
    const speed = 14;

    if (e.clientY < edge) {
      window.scrollBy(
        0,
        -speed
      );
    } else if (
      e.clientY >
      window.innerHeight - edge
    ) {
      window.scrollBy(
        0,
        speed
      );
    }
  }

  function requestDragMove(e) {
    latestMoveEvent = {
      pointerId: e.pointerId,
      clientX: e.clientX,
      clientY: e.clientY
    };

    if (dragMoveRAF) return;

    dragMoveRAF =
      requestAnimationFrame(() => {
        const evt =
          latestMoveEvent;

        latestMoveEvent = null;

        processDragMove(evt);
      });
  }

  function onSortPointerDown(e) {
    if (
      !sortEnabled ||
      e.button !== 0 ||
      dragState ||
      pendingDrag
    ) {
      return;
    }

    const row = getRow();
    if (!row) return;

    const source =
      e.target.closest?.(
        ".ivu-col"
      );

    if (
      !source ||
      !row.contains(source) ||
      !getName(source)
    ) {
      return;
    }

    const rect =
      source.getBoundingClientRect();

    pendingDrag = {
      row,
      source,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      offsetX:
        e.clientX - rect.left,
      offsetY:
        e.clientY - rect.top
    };

    try {
      source.setPointerCapture?.(
        e.pointerId
      );
    } catch {
      // 忽略
    }

    e.preventDefault();
  }

  function onSortPointerMove(e) {
    if (
      !pendingDrag &&
      !dragState
    ) {
      return;
    }

    if (
      pendingDrag &&
      e.pointerId !==
        pendingDrag.pointerId
    ) {
      return;
    }

    if (
      dragState &&
      e.pointerId !==
        dragState.pointerId
    ) {
      return;
    }

    requestDragMove(e);
    e.preventDefault();
  }

  function cancelPendingDrag(
    pointerId
  ) {
    if (
      !pendingDrag ||
      pendingDrag.pointerId !==
        pointerId
    ) {
      return false;
    }

    try {
      pendingDrag.source
        .releasePointerCapture?.(
          pointerId
        );
    } catch {
      // 忽略
    }

    pendingDrag = null;
    return true;
  }

  function finishDrag(
    save = true
  ) {
    if (!dragState) return;

    const {
      row,
      source,
      placeholder,
      ghost,
      pointerId
    } = dragState;

    if (dragMoveRAF) {
      cancelAnimationFrame(
        dragMoveRAF
      );
      dragMoveRAF = 0;
    }

    latestMoveEvent = null;

    source.style.removeProperty(
      "display"
    );

    row.insertBefore(
      source,
      placeholder
    );

    placeholder.remove();
    ghost?.remove();

    source.classList.remove(
      CLS.draggingSource
    );

    try {
      source.releasePointerCapture?.(
        pointerId
      );
    } catch {
      // 忽略
    }

    document.body.classList.remove(
      "__soa_no_select"
    );

    dragState = null;
    pendingDrag = null;

    suppressNextClick = true;

    setTimeout(() => {
      suppressNextClick = false;
    }, 140);

    applyGridLayout();
    updateSortableState();

    if (save) {
      saveCurrentOrder();

      // 落位回弹：松手后给卡片一个很轻的稳定反馈。
      if (
        !prefersReducedMotion() &&
        typeof source.animate === "function"
      ) {
        source.animate(
          [
            { transform: "scale(.975)", opacity: .88 },
            { transform: "scale(1)", opacity: 1 }
          ],
          {
            duration: 220,
            easing: "cubic-bezier(.2, .9, .25, 1)"
          }
        );
      }
    }
  }

  function onSortPointerUp(e) {
    if (
      pendingDrag &&
      e.pointerId ===
        pendingDrag.pointerId
    ) {
      cancelPendingDrag(
        e.pointerId
      );
      e.preventDefault();
      return;
    }

    if (
      !dragState ||
      e.pointerId !==
        dragState.pointerId
    ) {
      return;
    }

    e.preventDefault();
    finishDrag(true);
  }

  function onSortPointerCancel(e) {
    if (
      pendingDrag &&
      e.pointerId ===
        pendingDrag.pointerId
    ) {
      cancelPendingDrag(
        e.pointerId
      );
      return;
    }

    if (
      !dragState ||
      e.pointerId !==
        dragState.pointerId
    ) {
      return;
    }

    finishDrag(true);
  }

  function bindRowEvents() {
    const row = getRow();
    if (
      !row ||
      row === rowEventsBoundTo
    ) {
      return;
    }

    rowEventsBoundTo = row;

    row.addEventListener(
      "pointerdown",
      onSortPointerDown
    );

    row.addEventListener(
      "pointermove",
      onSortPointerMove
    );

    row.addEventListener(
      "pointerup",
      onSortPointerUp
    );

    row.addEventListener(
      "pointercancel",
      onSortPointerCancel
    );

    // 排序模式下禁止误点打开应用
    row.addEventListener(
      "click",
      e => {
        if (
          sortEnabled ||
          suppressNextClick
        ) {
          e.preventDefault();
          e.stopPropagation();
        }
      },
      true
    );
  }

  /* =========================================================
   * 10. 样式
   * ========================================================= */

  function createStyle() {
    if (document.getElementById(IDS.style)) return;

    const style = document.createElement("style");
    style.id = IDS.style;

    style.textContent = `
      /* ---------- 应用区：紧凑 Grid ---------- */

      .${CLS.row} {
        display: grid !important;
        justify-content: start !important;
        align-items: stretch !important;
        margin-left: 0 !important;
        margin-right: 0 !important;
        width: 100% !important;
        overflow: visible !important;
      }

      .${CLS.row} > .ivu-col {
        float: none !important;
        margin: 0 !important;
        padding: 0 !important;
        min-width: 0 !important;
      }

      .${CLS.row} > .ivu-col > .app-card {
        width: 100% !important;
        height: 100% !important;
        margin: 0 !important;
      }

      .${CLS.row} .app-card-div {
        width: 100% !important;
        box-sizing: border-box !important;
      }

      /* ---------- 普通浏览状态：模块悬浮高亮 ---------- */

      .${CLS.row} > .ivu-col:not(.${CLS.sortable}) .app-card {
        transition:
          background-color .16s ease,
          border-color .16s ease,
          box-shadow .16s ease,
          transform .16s ease;
      }

      @media (hover: hover) and (pointer: fine) {
        .${CLS.row} > .ivu-col:not(.${CLS.sortable}):hover .app-card {
          background: #eef7ff !important;
          border-color: #91caff !important;
          box-shadow: 0 4px 14px rgba(45, 140, 240, .10);
          transform: translateY(-1px);
        }

        .${CLS.row} > .ivu-col:not(.${CLS.sortable}):hover .app-card-div {
          background: transparent !important;
        }
      }

      /* ---------- 悬浮文字按钮 ---------- */

      #${IDS.button} {
        position: fixed;
        top: 82px;
        left: 12px;
        z-index: 100000;
        min-width: 132px;
        height: 40px;
        padding: 0 14px;
        border: 1px solid rgba(255, 255, 255, .34);
        border-radius: 12px;
        background: rgba(45, 140, 240, .94);
        backdrop-filter: blur(18px) saturate(170%);
        -webkit-backdrop-filter: blur(18px) saturate(170%);
        color: #fff;
        font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text",
          "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
        font-size: 13px;
        font-weight: 600;
        line-height: 38px;
        letter-spacing: -0.01em;
        text-align: center;
        white-space: nowrap;
        cursor: grab;
        user-select: none;
        box-shadow:
          0 8px 24px rgba(45, 140, 240, .26),
          0 1px 2px rgba(15, 23, 42, .14);
        transition:
          transform .24s cubic-bezier(.2, .9, .25, 1),
          box-shadow .24s ease,
          background .18s ease;
      }

      #${IDS.button}:hover {
        transform: translateY(-1px);
        box-shadow:
          0 10px 28px rgba(45, 140, 240, .34),
          0 1px 2px rgba(15, 23, 42, .14);
      }

      #${IDS.button}:active {
        transform: scale(.965);
        transition-duration: .12s;
      }

      #${IDS.button}.${CLS.movingButton} {
        cursor: grabbing;
        transform: scale(1.035);
        transition:
          transform .12s ease,
          box-shadow .12s ease;
      }

      #${IDS.button}.__soa_sort_active {
        background: rgba(25, 190, 107, .95);
        box-shadow:
          0 8px 24px rgba(25, 190, 107, .28),
          0 1px 2px rgba(15, 23, 42, .14);
      }

      /* ---------- 设置面板 ---------- */

      #${IDS.panel} {
        position: fixed;
        z-index: 99999;
        width: ${PANEL_WIDTH}px;
        padding: 16px;
        border: 1px solid rgba(255, 255, 255, .62);
        border-radius: 16px;
        background: rgba(255, 255, 255, .82);
        backdrop-filter: blur(24px) saturate(180%);
        -webkit-backdrop-filter: blur(24px) saturate(180%);
        color: #1d2129;
        box-shadow:
          0 20px 50px rgba(15, 23, 42, .18),
          0 2px 8px rgba(15, 23, 42, .08);
        font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text",
          "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
        font-size: 13px;
        line-height: 1.45;
        display: none;
        box-sizing: border-box;
        max-height: calc(100vh - 16px);
        overflow-y: auto;
        scrollbar-width: thin;
        transform-origin: center top;
        will-change: transform, opacity;
      }

      #${IDS.panel} .__soa_title {
        font-size: 16px;
        font-weight: 700;
        letter-spacing: -0.02em;
        line-height: 1.25;
        margin: 0 0 12px;
      }

      #${IDS.panel} .__soa_row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        min-height: 38px;
        gap: 10px;
      }

      #${IDS.panel} select {
        width: 96px;
        height: 30px;
        border: 1px solid rgba(29, 33, 41, .12);
        border-radius: 8px;
        background: rgba(255, 255, 255, .78);
        padding: 0 8px;
        color: #1d2129;
        outline: none;
        transition: border-color .16s ease, box-shadow .16s ease;
      }

      #${IDS.panel} select:focus {
        border-color: rgba(45, 140, 240, .65);
        box-shadow: 0 0 0 3px rgba(45, 140, 240, .14);
      }


      #${IDS.panel} .__soa_mode_label {
        margin: 2px 0 7px;
        color: #4e5969;
        font-size: 12px;
        font-weight: 600;
        letter-spacing: .01em;
      }

      #${IDS.panel} .__soa_mode_grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 8px;
        margin-bottom: 7px;
      }

      #${IDS.panel} .__soa_mode_btn {
        min-width: 0;
        height: 56px;
        padding: 6px 7px;
        border: 1px solid rgba(29, 33, 41, .10);
        border-radius: 10px;
        background: rgba(255, 255, 255, .68);
        color: #4e5969;
        cursor: pointer;
        box-sizing: border-box;
        transition:
          border-color .16s ease,
          background .16s ease,
          color .16s ease,
          transform .18s cubic-bezier(.2, .9, .25, 1);
      }

      #${IDS.panel} .__soa_mode_btn:hover {
        border-color: rgba(45, 140, 240, .45);
        background: rgba(255, 255, 255, .92);
        color: #2d8cf0;
      }

      #${IDS.panel} .__soa_mode_btn:active {
        transform: scale(.97);
      }

      #${IDS.panel} .__soa_mode_btn.__soa_mode_active {
        border-color: rgba(45, 140, 240, .55);
        background: rgba(45, 140, 240, .10);
        color: #2d8cf0;
        box-shadow: inset 0 0 0 1px rgba(45, 140, 240, .10);
      }

      #${IDS.panel} .__soa_mode_icon {
        display: block;
        margin-bottom: 3px;
        font-size: 18px;
        line-height: 1;
      }

      #${IDS.panel} .__soa_mode_text {
        display: block;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        font-size: 12px;
        font-weight: 600;
      }

      #${IDS.panel} .__soa_num_wrap {
        display: flex;
        align-items: center;
        gap: 5px;
      }

      #${IDS.panel} .__soa_num_input {
        width: 72px;
        height: 30px;
        border: 1px solid rgba(29, 33, 41, .12);
        border-radius: 8px;
        background: rgba(255, 255, 255, .78);
        padding: 0 7px;
        color: #1d2129;
        outline: none;
        box-sizing: border-box;
        transition: border-color .16s ease, box-shadow .16s ease;
      }

      #${IDS.panel} .__soa_num_input:focus {
        border-color: rgba(45, 140, 240, .65);
        box-shadow: 0 0 0 3px rgba(45, 140, 240, .14);
      }

      #${IDS.panel} .__soa_unit {
        min-width: 18px;
        color: #808695;
        font-size: 12px;
      }

      #${IDS.panel} .__soa_hint {
        margin-top: 8px;
        padding: 9px 10px;
        border-radius: 10px;
        background: rgba(29, 33, 41, .045);
        color: #6b7280;
        font-size: 11.5px;
        letter-spacing: .005em;
        line-height: 1.55;
      }

      #${IDS.status} {
        margin-top: 8px;
        min-height: 18px;
        color: #2d8cf0;
        font-size: 11.5px;
      }

      /* ---------- 登录态入口（门户顶栏 / 登录框右侧） ---------- */

      .__soa_account_entry {
        appearance: none;
        -webkit-appearance: none;
        box-sizing: border-box;
        margin: 0;
        font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text",
          "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
        cursor: pointer;
        user-select: none;
        -webkit-tap-highlight-color: transparent;
        transition:
          background .18s ease,
          border-color .18s ease,
          box-shadow .18s ease,
          color .18s ease,
          transform .18s cubic-bezier(.2, .9, .25, 1);
      }

      .__soa_account_entry:focus-visible {
        outline: 2px solid rgba(45, 140, 240, .78);
        outline-offset: 2px;
      }

      #${IDS.accountEntryPortal} {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 5px;
        height: 32px;
        padding: 0 10px 0 9px;
        margin: 0 12px 0 0;
        border: 1px solid rgba(255, 255, 255, .32);
        border-radius: 999px;
        background: rgba(255, 255, 255, .14);
        color: #f2f6ff;
        font-size: 12.5px;
        font-weight: 600;
        line-height: 1;
        letter-spacing: .01em;
        vertical-align: middle;
        position: relative;
        backdrop-filter: blur(10px) saturate(160%);
        -webkit-backdrop-filter: blur(10px) saturate(160%);
      }

      #${IDS.accountEntryPortal}:hover {
        border-color: rgba(255, 255, 255, .54);
        background: rgba(255, 255, 255, .24);
        transform: translateY(-1px);
      }

      #${IDS.accountEntryPortal}:active {
        transform: scale(.96);
      }

      #${IDS.accountEntryPortal}.is_open {
        border-color: rgba(255, 255, 255, .66);
        background: rgba(255, 255, 255, .28);
      }

      #${IDS.accountEntryLogin} {
        position: fixed;
        top: 0;
        left: 0;
        z-index: 100000;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 38px;
        height: 38px;
        padding: 0;
        border: 1px solid rgba(29, 33, 41, .12);
        border-radius: 999px;
        background: rgba(255, 255, 255, .96);
        color: #2d8cf0;
        box-shadow:
          0 6px 18px rgba(15, 23, 42, .12),
          0 1px 3px rgba(15, 23, 42, .06);
      }

      #${IDS.accountEntryLogin}:hover {
        border-color: rgba(45, 140, 240, .46);
        background: #fff;
        color: #1f7ae0;
        box-shadow:
          0 8px 22px rgba(45, 140, 240, .20),
          0 1px 3px rgba(15, 23, 42, .06);
        transform: translateY(-1px);
      }

      #${IDS.accountEntryLogin}:active {
        transform: scale(.94);
      }

      #${IDS.accountEntryLogin}.is_open {
        border-color: rgba(45, 140, 240, .56);
        color: #1f7ae0;
      }

      .__soa_account_entry .__soa_entry_icon {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 15px;
        height: 15px;
        flex: 0 0 auto;
      }

      .__soa_account_entry .__soa_entry_icon svg {
        display: block;
        width: 15px;
        height: 15px;
      }

      #${IDS.accountEntryLogin} .__soa_entry_icon,
      #${IDS.accountEntryLogin} .__soa_entry_icon svg {
        width: 18px;
        height: 18px;
      }

      .__soa_account_entry .__soa_entry_badge {
        position: absolute;
        top: -5px;
        right: -5px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-width: 17px;
        height: 17px;
        padding: 0 4px;
        border: 1.5px solid #fff;
        border-radius: 999px;
        background: #2d8cf0;
        color: #fff;
        font-size: 10px;
        font-weight: 700;
        line-height: 1;
        box-sizing: border-box;
        box-shadow: 0 2px 6px rgba(15, 23, 42, .18);
      }

      .__soa_account_entry .__soa_entry_badge[hidden] {
        display: none !important;
      }

      #${IDS.accountEntryPortal} .__soa_entry_badge {
        top: -7px;
        right: -5px;
        border-color: rgb(39, 103, 255);
        background: #fff;
        color: #2767ff;
      }

      #${IDS.accountEntryPortal}.is_blocked .__soa_entry_badge {
        border-color: #fff;
        background: #ffb020;
        color: #1d2129;
      }

      #${IDS.accountEntryLogin}.is_blocked .__soa_entry_badge {
        background: #ffb020;
        color: #1d2129;
      }

      /* ---------- 登录状态下拉菜单 ---------- */

      #${IDS.accountMenu} {
        position: fixed;
        top: 0;
        left: 0;
        z-index: 100000;
        display: flex;
        flex-direction: column;
        width: 288px;
        max-width: calc(100vw - 24px);
        max-height: calc(100vh - 24px);
        box-sizing: border-box;
        padding: 12px;
        border: 1px solid rgba(255, 255, 255, .68);
        border-radius: 16px;
        background: rgba(255, 255, 255, .88);
        backdrop-filter: blur(24px) saturate(180%);
        -webkit-backdrop-filter: blur(24px) saturate(180%);
        color: #1d2129;
        box-shadow:
          0 20px 50px rgba(15, 23, 42, .20),
          0 2px 8px rgba(15, 23, 42, .08);
        font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text",
          "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
        font-size: 12.5px;
        line-height: 1.45;
      }

      #${IDS.accountMenu} .__soa_menu_head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        margin-bottom: 4px;
      }

      #${IDS.accountMenu} .__soa_menu_heading {
        color: #1d2129;
        font-size: 13px;
        font-weight: 700;
        letter-spacing: -.01em;
      }

      #${IDS.accountMenu} .__soa_login_label {
        display: block;
        margin-bottom: 10px;
        color: #4e5969;
        font-size: 11.5px;
        line-height: 1.55;
        overflow-wrap: anywhere;
      }

      #${IDS.accountMenu} .__soa_login_label.is_warn {
        color: #b76e00;
      }

      #${IDS.accountMenu} .__soa_menu_actions {
        display: flex;
        gap: 6px;
      }

      #${IDS.accountMenu} .__soa_acct_btn {
        flex: 1 1 auto;
        height: 28px;
        padding: 0 10px;
        border: 1px solid rgba(29, 33, 41, .10);
        border-radius: 8px;
        background: rgba(255, 255, 255, .66);
        color: #4e5969;
        font-size: 11.5px;
        line-height: 26px;
        cursor: pointer;
        white-space: nowrap;
        transition:
          border-color .16s ease,
          color .16s ease,
          background .16s ease,
          transform .16s cubic-bezier(.2, .9, .25, 1);
      }

      #${IDS.accountMenu} .__soa_acct_btn:hover {
        border-color: rgba(45, 140, 240, .45);
        background: rgba(255, 255, 255, .92);
        color: #2d8cf0;
      }

      #${IDS.accountMenu} .__soa_acct_btn:active {
        transform: scale(.95);
      }

      #${IDS.accountMenu} .__soa_acct_btn.is_primary {
        border-color: rgba(45, 140, 240, .35);
        background: rgba(45, 140, 240, .10);
        color: #2d8cf0;
        font-weight: 600;
      }

      #${IDS.accountMenu} .__soa_acct_btn.is_danger:hover {
        border-color: rgba(213, 73, 65, .42);
        background: rgba(213, 73, 65, .06);
        color: #d54941;
      }

      #${IDS.accountMenu} .__soa_acct_btn[hidden] {
        display: none !important;
      }

      #${IDS.accountMenu} .__soa_menu_feedback {
        margin-top: 8px;
        padding: 6px 8px;
        border-radius: 8px;
        background: rgba(45, 140, 240, .08);
        color: #2d8cf0;
        font-size: 11px;
        line-height: 1.45;
      }

      #${IDS.accountMenu} .__soa_menu_feedback:empty {
        display: none;
      }

      #${IDS.accountMenu} .__soa_menu_feedback.is_error {
        background: rgba(213, 73, 65, .08);
        color: #d54941;
      }

      #${IDS.panel} .__soa_actions {
        display: flex;
        gap: 8px;
        margin-top: 9px;
      }

      #${IDS.panel} .__soa_action_btn {
        flex: 1;
        height: 30px;
        border: 1px solid rgba(29, 33, 41, .10);
        border-radius: 8px;
        background: rgba(255, 255, 255, .66);
        color: #4e5969;
        cursor: pointer;
        transition:
          border-color .16s ease,
          background .16s ease,
          color .16s ease,
          transform .18s cubic-bezier(.2, .9, .25, 1);
      }

      #${IDS.panel} .__soa_action_btn:hover {
        border-color: rgba(45, 140, 240, .45);
        background: rgba(255, 255, 255, .92);
        color: #2d8cf0;
      }

      #${IDS.panel} .__soa_action_btn:active {
        transform: scale(.97);
      }

      /* ---------- 开关 ---------- */

      .__soa_switch {
        position: relative;
        width: 42px;
        height: 22px;
        display: inline-block;
        flex: 0 0 auto;
      }

      .__soa_switch input {
        display: none;
      }

      .__soa_slider {
        position: absolute;
        inset: 0;
        border-radius: 11px;
        background: #c5c8ce;
        cursor: pointer;
        transition: background .22s cubic-bezier(.2, .9, .25, 1);
      }

      .__soa_slider::before {
        content: "";
        position: absolute;
        width: 18px;
        height: 18px;
        left: 2px;
        top: 2px;
        border-radius: 50%;
        background: #fff;
        box-shadow: 0 1px 3px rgba(0, 0, 0, .25);
        transition:
          transform .26s cubic-bezier(.2, .9, .25, 1),
          width .16s ease;
      }

      .__soa_switch:active .__soa_slider::before {
        width: 21px;
      }

      .__soa_switch input:checked + .__soa_slider {
        background: #19be6b;
      }

      .__soa_switch input:checked + .__soa_slider::before {
        transform: translateX(20px);
      }

      .__soa_switch input:checked:active + .__soa_slider::before {
        transform: translateX(17px);
      }

      /* ---------- 排序模式 ---------- */

      .${CLS.sortable} {
        cursor: grab !important;
        touch-action: none;
        transition:
          transform .22s cubic-bezier(.2, .9, .25, 1),
          opacity .18s ease;
      }

      .${CLS.sortable} .app-card {
        border-color: rgba(45, 140, 240, .55) !important;
      }

      .${CLS.sortable}:hover {
        transform: translateY(-2px);
      }

      .${CLS.sortable}:hover .app-card {
        box-shadow: 0 6px 18px rgba(45, 140, 240, .14);
      }

      .${CLS.draggingSource} {
        pointer-events: none !important;
      }

      .${CLS.placeholder} {
        min-width: 0;
        border: 2px dashed rgba(45, 140, 240, .60);
        border-radius: 7px;
        background:
          linear-gradient(
            135deg,
            rgba(45, 140, 240, .06),
            rgba(45, 140, 240, .13)
          );
        box-sizing: border-box;
      }

      .${CLS.ghost} {
        opacity: .95;
        filter: drop-shadow(0 13px 17px rgba(0,0,0,.20));
        will-change: transform;
        transition: none !important;
      }

      .${CLS.ghost} .app-card {
        border-color: #2d8cf0 !important;
        background: #fff !important;
      }

      body.__soa_no_select,
      body.__soa_no_select * {
        user-select: none !important;
      }

      /* ---------- 无障碍 / 减弱视觉特效 ---------- */

      @media (prefers-reduced-motion: reduce) {
        #${IDS.button},
        #${IDS.panel},
        #${IDS.panel} *,
        #${IDS.accountMenu},
        #${IDS.accountMenu} *,
        .__soa_account_entry,
        .__soa_account_entry *,
        .${CLS.row} > .ivu-col,
        .__soa_slider,
        .__soa_slider::before {
          transition-duration: .01ms !important;
          animation-duration: .01ms !important;
        }

        #${IDS.button}:hover,
        #${IDS.button}:active,
        .__soa_account_entry:hover,
        .__soa_account_entry:active,
        .${CLS.sortable}:hover {
          transform: none !important;
        }
      }

      @media (prefers-reduced-transparency: reduce) {
        #${IDS.panel} {
          background: #fff !important;
          backdrop-filter: none !important;
          -webkit-backdrop-filter: none !important;
        }

        #${IDS.accountMenu},
        #${IDS.accountEntryPortal},
        #${IDS.accountEntryLogin} {
          background: #fff !important;
          backdrop-filter: none !important;
          -webkit-backdrop-filter: none !important;
        }

        #${IDS.accountEntryPortal} {
          color: #1d2129 !important;
          border-color: rgba(29, 33, 41, .18) !important;
        }

        #${IDS.button} {
          background: #2d8cf0 !important;
          backdrop-filter: none !important;
          -webkit-backdrop-filter: none !important;
        }
      }
    `;

    document.head.appendChild(style);
  }

  /* =========================================================
   * 11. 控制按钮 + 设置面板
   * ========================================================= */

  function updateControlButtonText() {
    const button = document.getElementById(IDS.button);
    if (!button) return;

    const columns = getSavedColumns();
    const cardWidth = getSavedCardWidth();

    const orderMode =
      getSavedOrderMode();

    if (
      sortEnabled &&
      orderMode === ORDER_MODE.SCRIPT
    ) {
      button.textContent =
        `↕ 排序中 · ${columns}列`;
      button.classList.add("__soa_sort_active");
    } else {
      const modeText =
        orderMode === ORDER_MODE.ORIGINAL
          ? "原始"
          : "脚本";

      button.textContent =
        `🧩 布局 · ${modeText} · ${columns}列`;
      button.classList.remove("__soa_sort_active");
    }
  }

  function showStatus(text) {
    const el = document.getElementById(IDS.status);
    if (!el) return;

    el.textContent = text;

    if (
      !prefersReducedMotion() &&
      typeof el.animate === "function"
    ) {
      el.getAnimations().forEach(animation => animation.cancel());
      el.animate(
        [
          { opacity: .35, transform: "translateY(2px)" },
          { opacity: 1, transform: "translateY(0)" }
        ],
        {
          duration: 180,
          easing: "cubic-bezier(.2, .9, .25, 1)"
        }
      );
    }

    clearTimeout(showStatus._timer);
    showStatus._timer = setTimeout(() => {
      if (el.textContent === text) {
        el.textContent = "列数、模块宽度、间距、排序、登录态和按钮位置都会自动保存";
      }
    }, 2300);
  }

  function createControl() {
    if (document.getElementById(IDS.button)) return;

    createStyle();

    const button = document.createElement("button");
    button.id = IDS.button;
    button.type = "button";
    button.title = "SOA应用布局设置。按钮本身可拖动";
    button.setAttribute("aria-haspopup", "dialog");
    button.setAttribute("aria-expanded", "false");
    button.setAttribute("aria-controls", IDS.panel);

    const panel = document.createElement("div");
    panel.id = IDS.panel;

    const options = [4, 5, 6, 7, 8]
      .map(n => `<option value="${n}">${n} 列</option>`)
      .join("");

    panel.innerHTML = `
      <div class="__soa_title">应用中心布局</div>

      <div class="__soa_mode_label">
        图标顺序
      </div>

      <div class="__soa_mode_grid">
        <button
          id="${IDS.orderModeOriginal}"
          class="__soa_mode_btn"
          type="button"
          data-order-mode="${ORDER_MODE.ORIGINAL}"
        >
          <span class="__soa_mode_icon">↩</span>
          <span class="__soa_mode_text">网页原始顺序</span>
        </button>

        <button
          id="${IDS.orderModeScript}"
          class="__soa_mode_btn"
          type="button"
          data-order-mode="${ORDER_MODE.SCRIPT}"
        >
          <span class="__soa_mode_icon">↕</span>
          <span class="__soa_mode_text">脚本排序</span>
        </button>
      </div>

      <div class="__soa_row">
        <span>每行最多列数</span>
        <select id="${IDS.columns}">
          ${options}
        </select>
      </div>

      <div class="__soa_row">
        <span>模块宽度</span>
        <div class="__soa_num_wrap">
          <input
            id="${IDS.cardWidth}"
            class="__soa_num_input"
            type="number"
            min="${MIN_CARD_WIDTH}"
            max="${MAX_CARD_WIDTH}"
            step="10"
          >
          <span class="__soa_unit">px</span>
        </div>
      </div>

      <div class="__soa_row">
        <span>列间距</span>
        <div class="__soa_num_wrap">
          <input
            id="${IDS.columnGap}"
            class="__soa_num_input"
            type="number"
            min="${MIN_COLUMN_GAP}"
            max="${MAX_COLUMN_GAP}"
            step="2"
          >
          <span class="__soa_unit">px</span>
        </div>
      </div>

      <div class="__soa_row">
        <span>拖拽排序</span>
        <label class="__soa_switch">
          <input id="${IDS.sortSwitch}" type="checkbox">
          <span class="__soa_slider"></span>
        </label>
      </div>

      <div class="__soa_hint">
        “网页原始顺序”完全按网站当前原始顺序显示；“脚本排序”使用预设/拖拽保存顺序。<br>
        模块仍采用固定宽度左对齐；脚本排序下可开启拖拽，松手自动保存。
      </div>

      <div id="${IDS.status}">
        列数、模块宽度、间距、排序、登录态和按钮位置都会自动保存
      </div>

      <div class="__soa_actions">
        <button
          class="__soa_action_btn"
          data-action="reset-order"
        >
          恢复预设顺序
        </button>

        <button
          class="__soa_action_btn"
          data-action="reset-pos"
        >
          重置按钮位置
        </button>
      </div>
    `;

    document.body.appendChild(button);
    document.body.appendChild(panel);

    const select = document.getElementById(IDS.columns);
    const cardWidthInput = document.getElementById(IDS.cardWidth);
    const columnGapInput = document.getElementById(IDS.columnGap);
    const sortSwitch = document.getElementById(IDS.sortSwitch);

    select.value = String(getSavedColumns());
    cardWidthInput.value = String(getSavedCardWidth());
    columnGapInput.value = String(getSavedColumnGap());
    sortSwitch.checked = sortEnabled;
    updateOrderModeUi();
    updateLoginStatusUi();

    select.addEventListener("change", () => {
      setColumns(select.value);
    });

    cardWidthInput.addEventListener("change", () => {
      setCardWidth(cardWidthInput.value);
    });

    cardWidthInput.addEventListener("keydown", e => {
      if (e.key === "Enter") {
        cardWidthInput.blur();
      }
    });

    columnGapInput.addEventListener("change", () => {
      setColumnGap(columnGapInput.value);
    });

    columnGapInput.addEventListener("keydown", e => {
      if (e.key === "Enter") {
        columnGapInput.blur();
      }
    });

    sortSwitch.addEventListener("change", () => {
      setSortEnabled(sortSwitch.checked);
    });

    panel.addEventListener("click", e => {
      const modeButton =
        e.target?.closest?.(
          "[data-order-mode]"
        );

      if (modeButton) {
        setOrderMode(
          modeButton.dataset.orderMode
        );
        return;
      }

      const actionEl = e.target?.closest?.("[data-action]");
      if (!actionEl) return;

      const action = actionEl.dataset.action;

      if (action === "reset-order") {
        resetToDefaultOrder();
      }

      if (action === "reset-pos") {
        resetButtonPosition(button);
        positionPanel();
        showStatus("按钮位置已重置");
      }
    });

    bindPanelDismiss(button, panel);
    initMovableButton(button, panel);
    restoreButtonPosition(button);
    updateControlButtonText();

    window.addEventListener("resize", () => {
      clampButtonToViewport(button);
      positionPanel();
    });
  }

  let panelCloseTimer = null;
  let panelOpen = false;

  function prefersReducedMotion() {
    try {
      return (
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches
      );
    } catch {
      return false;
    }
  }

  function getPanel() {
    return document.getElementById(IDS.panel);
  }

  function isPanelOpen() {
    return panelOpen;
  }

  function refreshPanelControls() {
    const select = document.getElementById(IDS.columns);
    const cardWidthInput = document.getElementById(IDS.cardWidth);
    const columnGapInput = document.getElementById(IDS.columnGap);
    const checkbox = document.getElementById(IDS.sortSwitch);

    if (select) {
      select.value = String(getSavedColumns());
    }

    if (cardWidthInput) {
      cardWidthInput.value = String(getSavedCardWidth());
    }

    if (columnGapInput) {
      columnGapInput.value = String(getSavedColumnGap());
    }

    if (checkbox) {
      checkbox.checked =
        sortEnabled &&
        getSavedOrderMode() ===
          ORDER_MODE.SCRIPT;
    }

    updateOrderModeUi();
    updateLoginStatusUi();
  }

  function positionPanelTransformOrigin(panel, button) {
    if (!panel || !button) return;

    const panelRect = panel.getBoundingClientRect();
    const buttonRect = button.getBoundingClientRect();

    if (!panelRect.width || !panelRect.height) return;

    // 面板从触发按钮的位置"生长"出来（空间一致性）。
    const originX = Math.min(
      Math.max(
        buttonRect.left + buttonRect.width / 2 - panelRect.left,
        0
      ),
      panelRect.width
    );
    const originY = Math.min(
      Math.max(
        buttonRect.top + buttonRect.height / 2 - panelRect.top,
        0
      ),
      panelRect.height
    );

    panel.style.transformOrigin =
      `${Math.round(originX)}px ${Math.round(originY)}px`;
  }

  function openPanel() {
    const panel = getPanel();
    const button = document.getElementById(IDS.button);
    if (!panel) return;

    clearTimeout(panelCloseTimer);
    panelCloseTimer = null;
    panelOpen = true;
    (panel.getAnimations?.() || []).forEach(animation =>
      animation.cancel()
    );

    refreshPanelControls();
    panel.style.display = "block";
    positionPanel();
    positionPanelTransformOrigin(panel, button);
    button?.setAttribute("aria-expanded", "true");

    if (
      prefersReducedMotion() ||
      typeof panel.animate !== "function"
    ) {
      return;
    }

    panel.animate(
      [
        { opacity: 0, transform: "translateY(-6px) scale(.94)" },
        { opacity: 1, transform: "translateY(0) scale(1)" }
      ],
      {
        duration: 240,
        easing: "cubic-bezier(.2, .9, .25, 1)"
      }
    );
  }

  function closePanel() {
    const panel = getPanel();
    const button = document.getElementById(IDS.button);
    if (!panel || !panelOpen) return;

    panelOpen = false;
    button?.setAttribute("aria-expanded", "false");

    const finish = () => {
      if (panelOpen) return;
      clearTimeout(panelCloseTimer);
      panelCloseTimer = null;
      panel.style.display = "none";
    };

    if (
      prefersReducedMotion() ||
      typeof panel.animate !== "function"
    ) {
      finish();
      return;
    }

    (panel.getAnimations?.() || []).forEach(animation =>
      animation.cancel()
    );
    clearTimeout(panelCloseTimer);

    const animation = panel.animate(
      [
        { opacity: 1, transform: "translateY(0) scale(1)" },
        { opacity: 0, transform: "translateY(-6px) scale(.96)" }
      ],
      {
        duration: 160,
        easing: "cubic-bezier(.4, 0, 1, 1)"
      }
    );

    animation.onfinish = finish;
    panelCloseTimer = setTimeout(finish, 200);
  }

  function togglePanel() {
    if (!getPanel()) return;

    if (panelOpen) {
      closePanel();
    } else {
      openPanel();
    }
  }

  function bindPanelDismiss(button, panel) {
    document.addEventListener(
      "keydown",
      e => {
        if (e.key === "Escape" && isPanelOpen()) {
          e.preventDefault();
          e.stopPropagation();
          closePanel();
        }
      },
      true
    );

    document.addEventListener(
      "pointerdown",
      e => {
        if (!isPanelOpen()) return;
        if (panel.contains(e.target) || button.contains(e.target)) {
          return;
        }
        closePanel();
      },
      true
    );
  }

  function positionPanel() {
    const button = document.getElementById(IDS.button);
    const panel = document.getElementById(IDS.panel);

    if (
      !button ||
      !panel ||
      panel.style.display !== "block"
    ) {
      return;
    }

    const rect = button.getBoundingClientRect();
    const panelWidth = PANEL_WIDTH;
    const gap = 8;

    let left = rect.left;
    let top = rect.bottom + gap;

    if (left + panelWidth > window.innerWidth - 8) {
      left = Math.max(
        8,
        window.innerWidth - panelWidth - 8
      );
    }

    const panelHeight = panel.offsetHeight || 420;

    if (top + panelHeight > window.innerHeight - 8) {
      top = Math.max(
        8,
        rect.top - panelHeight - gap
      );
    }

    panel.style.left = `${left}px`;
    panel.style.top = `${top}px`;
  }

  /* =========================================================
   * 12. 悬浮按钮拖动
   * ========================================================= */

  function restoreButtonPosition(button) {
    try {
      const raw = storageGet(STORAGE.buttonPos, "");
      if (!raw) return;

      const pos = JSON.parse(raw);

      if (
        !Number.isFinite(pos.left) ||
        !Number.isFinite(pos.top)
      ) {
        return;
      }

      button.style.left = `${pos.left}px`;
      button.style.top = `${pos.top}px`;

      requestAnimationFrame(() => {
        clampButtonToViewport(button);
      });
    } catch {
      // 保持默认位置
    }
  }

  function saveButtonPosition(button) {
    const rect = button.getBoundingClientRect();

    storageSet(
      STORAGE.buttonPos,
      JSON.stringify({
        left: Math.round(rect.left),
        top: Math.round(rect.top)
      })
    );
  }

  function resetButtonPosition(button) {
    storageRemove(STORAGE.buttonPos);
    button.style.left = "12px";
    button.style.top = "82px";
  }

  function clampButtonToViewport(button) {
    const rect = button.getBoundingClientRect();
    const margin = 6;

    const maxLeft = Math.max(
      margin,
      window.innerWidth - rect.width - margin
    );

    const maxTop = Math.max(
      margin,
      window.innerHeight - rect.height - margin
    );

    const left = Math.min(
      Math.max(rect.left, margin),
      maxLeft
    );

    const top = Math.min(
      Math.max(rect.top, margin),
      maxTop
    );

    button.style.left = `${left}px`;
    button.style.top = `${top}px`;
  }

  function initMovableButton(button, panel) {
    let dragging = false;
    let moved = false;

    let startX = 0;
    let startY = 0;
    let startLeft = 0;
    let startTop = 0;

    button.addEventListener("click", e => {
      // click 交给 pointerup 判断。
      // 避免拖动按钮结束时误打开面板。
      e.preventDefault();
    });

    button.addEventListener("pointerdown", e => {
      if (e.button !== 0) return;

      dragging = true;
      moved = false;

      const rect = button.getBoundingClientRect();

      startX = e.clientX;
      startY = e.clientY;
      startLeft = rect.left;
      startTop = rect.top;

      button.classList.add(CLS.movingButton);

      try {
        button.setPointerCapture?.(e.pointerId);
      } catch {
        // 忽略
      }

      e.preventDefault();
    });

    button.addEventListener("pointermove", e => {
      if (!dragging) return;

      const dx = e.clientX - startX;
      const dy = e.clientY - startY;

      if (
        Math.abs(dx) > 4 ||
        Math.abs(dy) > 4
      ) {
        moved = true;
      }

      if (!moved) return;

      button.style.left = `${startLeft + dx}px`;
      button.style.top = `${startTop + dy}px`;

      clampButtonToViewport(button);

      if (panel.style.display === "block") {
        positionPanel();
      }
    });

    button.addEventListener("pointerup", e => {
      if (!dragging) return;

      dragging = false;
      button.classList.remove(CLS.movingButton);

      try {
        button.releasePointerCapture?.(e.pointerId);
      } catch {
        // 忽略
      }

      if (moved) {
        saveButtonPosition(button);
        positionPanel();
      } else {
        togglePanel();
      }
    });

    button.addEventListener("pointercancel", () => {
      dragging = false;
      button.classList.remove(CLS.movingButton);
    });
  }

  /* =========================================================
   * 13. Vue 重绘后的自动恢复
   * ========================================================= */

  function applyCurrentLayout() {
    if (applying || dragState || pendingDrag) return;

    const row = getRow();
    if (!row) return;

    applying = true;

    try {
      bindRowEvents();

      // 先记录网站刚渲染出来的真实顺序，再做任何脚本重排。
      captureOriginalOrder(row);

      const orderMode =
        getSavedOrderMode();

      if (
        orderMode === ORDER_MODE.ORIGINAL
      ) {
        sortEnabled = false;

        if (!isOriginalOrderApplied()) {
          restoreOriginalOrder();
        }
      } else {
        // 排序编辑状态下不主动恢复顺序。
        // 避免 Vue observer 在用户拖动过程中抢回 DOM。
        if (!sortEnabled && !isOrderApplied()) {
          restoreOrder();
        }
      }

      applyGridLayout();
      updateSortableState();
      updateOrderModeUi();
    } finally {
      setTimeout(() => {
        applying = false;
      }, 40);
    }
  }

  function scheduleApply(delay = 120) {
    clearTimeout(applyTimer);

    applyTimer = setTimeout(() => {
      applyCurrentLayout();
    }, delay);
  }

  const observer = new MutationObserver(() => {
    scheduleEnsureAccountEntries();
    if (dragState || pendingDrag) return;
    scheduleApply(120);
  });

  /* =========================================================
   * 14. 初始化
   * ========================================================= */

  function init() {
    createControl();
    ensureAccountEntries();
    updateLoginStatusUi();

    observer.observe(document.body, {
      childList: true,
      subtree: true
    });

    let tryCount = 0;

    const timer = setInterval(() => {
      tryCount++;

      if (getRow() && getCols().length) {
        clearInterval(timer);

        applyCurrentLayout();

        console.log(
          `[SOA布局] v5.2 初始化完成。` +
          `列数：${getSavedColumns()}，` +
          `模块宽度：${getSavedCardWidth()}px，` +
          `列间距：${getSavedColumnGap()}px。`
        );
      }

      if (tryCount >= 60) {
        clearInterval(timer);
      }
    }, 300);
  }

  // 登录态恢复必须尽早执行（document-start），不能等 DOM 就绪。
  startLoginPersistence();

  if (document.readyState === "loading") {
    document.addEventListener(
      "DOMContentLoaded",
      init,
      { once: true }
    );
  } else {
    init();
  }
})();
