// ==UserScript==
// @name         发票-1.1全局页面
// @namespace    https://tampermonkey.net/
// @version      6.76
// @description  发票全局页面：优化SOA发票页面的表格布局，全局指的是通过左上角订单中心-订单开票进入的开票页面，需要自行手动维护对应的单位名称才可以正常显示。请在代码内搜索“文案替换表”自行配置。

// @match        https://checkup-soa3.health-100.cn/*
// 打包 ZIP 必须读到发票文件字节，而 xforceplus 短链不放行 CORS（2026-11-12 实测：
// fetch 两种凭证模式都被拦，no-cors 只能拿到 opaque），只能走 GM 通道。
// ⚠️ 一旦有了 grant，脚本就从「页面上下文」挪进沙箱：
//   · window.fetch 的赋值不再影响页面 → installTruthHook 里那处必须改成 unsafeWindow.fetch
//   · XHR 的 prototype 是共享对象，patch 照旧生效，不用动
//   · localStorage 同源，不受影响
// @grant        GM_xmlhttpRequest
// @grant        unsafeWindow
// @connect      s.xforceplus.com
// @connect      tw-doc.xforceplus.com
// @connect      proxy.yipiaoyun.com

// @author       WanXin
// @publishGroup fapiao
// @publishID    fapiao-quanju
// @updateURL    https://scripts.wanxinxin.dpdns.org/fapiao/fapiao-quanju.user.js
// @downloadURL  https://scripts.wanxinxin.dpdns.org/fapiao/fapiao-quanju.user.js
// ==/UserScript==

(function () {
  "use strict";

  // 设置面板标题上显示版本，用来一眼确认浏览器里装的是不是刚改的这版
  // （以前只能靠「覆盖安装」的口头约定，经常改完还在跑旧脚本）。
  const SCRIPT_VERSION =
    (typeof GM_info !== "undefined" && GM_info.script && GM_info.script.version) || "";
  const withVersion = (text) => (SCRIPT_VERSION ? `${text}｜v${SCRIPT_VERSION}` : text);

  /* ---- 设计令牌（2026-12-12 引入）------------------------------------------
     以前每个模块各自写字面量：圆角 2/3/4/5/6/7/8/10px 共 8 档、字号 10~20px
     共 9 档、蓝紫 16 种、阴影 9 种 —— 一眼能看出是几个模块各长各的。
     现在收成一套，自建 UI 只引变量，不再散写色值 / 圆角。
     ⚠️ 1.2 订单页有一份**逐字相同**的副本，改这里必须同步改那边（改完 diff 校验）。
     ⚠️ 减动效只把 --tm-dur 压到 1ms，位移类动画另由各块自己的
        @media (prefers-reduced-motion: reduce) 关掉 —— 光压时长会留下一次「瞬移」。 */
  const TM_TOKENS = `
    :root {
      --tm-blue: #237ffe;
      --tm-blue-dark: #0d5fd6;
      --tm-blue-weak: #f4f8ff;
      --tm-blue-line: #adc6ff;

      --tm-text-1: #1f2937;
      --tm-text-2: #4b5563;
      --tm-text-3: #6b7280;
      --tm-line: #eef1f5;
      --tm-line-2: #e3e8ef;

      --tm-r-ctl: 6px;
      --tm-r-card: 10px;
      --tm-r-panel: 14px;
      --tm-r-pill: 999px;

      --tm-fs-xs: 11px;
      --tm-fs-sm: 12px;
      --tm-fs-md: 13px;
      --tm-fs-lg: 16px;

      --tm-shadow-panel: 0 24px 64px rgba(15, 23, 42, .24);
      --tm-shadow-card: 0 12px 32px rgba(15, 23, 42, .16);
      --tm-shadow-pop: 0 6px 18px rgba(15, 23, 42, .14);

      --tm-ease: cubic-bezier(.22, .61, .36, 1);
      --tm-dur: 180ms;
      --tm-scrim: rgba(15, 23, 42, .38);
    }
    @media (prefers-reduced-motion: reduce) {
      :root { --tm-dur: 1ms; }
    }
  `;

  /******************** 0) 路由范围 ********************/
  const TARGET_HASH_PREFIX = "#/merge-order-invoice";
  const isTargetRoute = () => location.hash.startsWith(TARGET_HASH_PREFIX);

  /******************** 1) 配置 ********************/
  /* ---- 列定义 ----------------------------------------------------------------
     id     记住「顺序 / 显隐」用的稳定标识（表头文字变了也不会丢配置）
     header 站点表头上的文字，用来在 DOM 里找到这一列
     width  默认宽度（用户拖过就以拖出来的为准，存 localStorage）
     align  "right" = 数字列，右对齐 + 等宽数字
     hidden 默认不显示
     virtual 站点没有这一列，由脚本自己造（表头 + 每行一格）——目前只有「税号」 */
  const COLUMN_DEFS = [
    // 2026-10-27 按用户浏览器里实际在用的设置固化为默认（顺序 / 显隐 / 列宽），
    // 换机器、清了缓存再装上去就是这个样子，不用再手动调一遍。
    // 销方公司替换成简称后是「高新（玫瑰园）」这种 7~8 个字，130 刚好，
    // 再窄会被站点那格 antd 的 JS 省略组件截掉半截。
    { id: "seller", header: "销方公司", width: 130, align: "right" },
    { id: "customer", header: "开票客户", width: 314, adjustable: true },
    { id: "taxno", header: "税号", width: 200, virtual: true },
    { id: "amount", header: "发票金额", width: 80, align: "right" },
    { id: "status", header: "当前状态", width: 100 },
    { id: "creator", header: "创建人", width: 222 },
    // 全局页的「来源」在「创建人」右边、「操作」左边（2026-10-28 按用户截图固化的默认顺序）。
    // 注意：1.2 订单页是反过来的 —— 那边「来源」排在「卡类开票」之后，两页默认顺序本就不同，
    // 所以列顺序必须各存各的 key，不能共用。
    // 「来源」表头里带着站点的筛选勾选框（不显示非SOA开票），窄了会被裁掉，给够 174
    { id: "source", header: "来源", width: 174 },
    { id: "actions", header: "操作", width: 250 },
    { id: "applyNo", header: "申请单号", width: 200 },
    { id: "advance", header: "预开票", width: 64 },
    { id: "card", header: "卡类开票", width: 74 },
    { id: "type", header: "发票类型", width: 100, hidden: true },
  ];

  const COLUMN_DEF_BY_ID = new Map(COLUMN_DEFS.map((def) => [def.id, def]));

  // 设置面板里改过的顺序 / 显隐（loadSettings 会覆盖）
  let columnOrder = COLUMN_DEFS.map((def) => def.id);
  let hiddenColumnIds = new Set(
    COLUMN_DEFS.filter((def) => def.hidden).map((def) => def.id)
  );

  /* 现有代码全部按 COLUMN_LAYOUT 的数组顺序决定视觉位置（buildCss 里 order = 下标），
     所以这里只需要把它按配置重排一遍，其它逻辑不用动。 */
  let COLUMN_LAYOUT = [];

  function rebuildColumnLayout() {
    const known = new Set(COLUMN_DEFS.map((def) => def.id));

    // 配置里可能有已经删掉的列（脚本升级后），过滤掉；没配置到的列按原顺序补在最后
    const ordered = columnOrder.filter((id) => known.has(id));
    COLUMN_DEFS.forEach((def) => {
      if (!ordered.includes(def.id)) ordered.push(def.id);
    });

    columnOrder = ordered;
    COLUMN_LAYOUT = ordered.map((id) => {
      const def = COLUMN_DEF_BY_ID.get(id);
      return { ...def, hidden: hiddenColumnIds.has(id) };
    });
  }

// 文案替换表，左侧为原文，值为替换后的文案。仅在单元格中出现时才会替换，不会影响其他位置的文本。
  const DEFAULT_TEXT_REPLACE = {
    "全电普通发票（电子）": "电子普票",
    "待提交审批": "❓核对后提交",
    "开票成功": "✅已开",
    "作废": "❌作废未开",
    "已退票": "❌红冲退票",
    "审批完成开票中": "开票中",
    "开票申请审批中": "钉钉审批中",
    "SOA开票": "订单开票",
    "SOA合并开票": "主页开票",
    "否": "—",
  };

  /* 销方公司资料（2026-12-17 用户要求从「文案替换」拆出来，放在页面配置最上方）：
     title       完整抬头 —— 发票票面上的销方全称，也是匹配列表里销方公司格的依据
     taxNo       税号 —— 发票预览「销售方信息」里的统一社会信用代码/纳税人识别号（页面与接口没有，只能配）
     displayName 显示名称 —— 列表「销方公司」列里替代完整抬头显示的简称（留空 = 原样显示完整抬头）
     remark      默认备注 —— 发票预览备注栏固定带出的销方地址/电话/开户行/账号（可留空）
     存在两页共用的 tm-fapiao-settings.sellers 里；旧版把显示名称放在 textReplace 里的，首次加载自动迁过来。 */
  const DEFAULT_SELLERS = [
    {
      title: "新乡美年大健康管理有限公司高新门诊部",
      taxNo: "91410700MA40LG8X3M",
      displayName: "高新（玫瑰园）",
      remark:
        "销售方地址:新乡市高新区化工路与牧野路交叉口西北角清韵花园（南区）3号楼; 电话:03735925777;\n" +
        "销方开户银行:中国工商银行股份有限公司新乡新区支行; 银行账号:1704020209200169171;",
    },
    {
      title: "新乡美年大健康管理有限公司门诊部",
      taxNo: "914107023174240121",
      displayName: "门诊部（宝龙）",
      remark:
        "销售方地址:新乡市红旗区辉龙阳光城怡苑11号楼; 电话:0373-5925777;\n" +
        "销方开户银行:中国工商银行股份有限公司新乡新区支行; 银行账号:1704020219200018511",
    },
    {
      title: "长垣美年大健康管理有限公司门诊部",
      taxNo: "",
      displayName: "长垣（长垣店）",
      remark: "",
    },
  ];

  const WIDTH_STEP = 60;

  /* ---- 用户设置：文案替换表 + 列宽/列顺序，存 localStorage ----
     2026-10-28 拆成两个 key（红领巾要求「全局页 / 订单页的列排序、列宽独立设置」）：
       · 文案替换 → 两页共用一份（同一套叫法，没理由分家）
       · 列宽 / 列顺序 / 显隐 → **本脚本独用一份**：两页列本来就不一样
         （1.2 多「申请开票单位代码」、申请单号那列还叫「申请单」），
         共用一份必然互相踩（改一边，另一边顺序就乱）。
     旧版把列配置也塞在 SETTINGS_STORAGE_KEY 里 ⇒ 首次运行从旧 key 迁移一份，旧数据不删。 */
  const SETTINGS_STORAGE_KEY = "tm-fapiao-settings";
  const COLUMN_STORAGE_KEY = "tm-fapiao-columns-quanju";
  const COLUMN_MIN_WIDTH = 60;
  const COLUMN_MAX_WIDTH = 900;

  let TEXT_REPLACE = { ...DEFAULT_TEXT_REPLACE };
  let SELLER_PROFILES = DEFAULT_SELLERS.map((item) => ({ ...item }));

  /* ---- 抬头核对（2026-12-24）：开票客户（抬头）≠ 发票对应订单的订单名称时，在开票客户格下面挂一行小字 ----
     用途：同时处理好几个订单时扫一眼，发现「这张票的抬头和订单名对不上」。
     订单名称来自详情接口 data.orderItemDTOS[].orderName（拉商品明细时顺带拿到，不额外发请求）。
     订单名称里带下面任一关键词的算「聚合单」（市场部 / 散户这类，一张单下挂着很多不同单位的客户，
     抬头本来就不会出现在订单名里）⇒ 跳过不提醒。关键词在设置面板「抬头核对」里可改，
     存两页共用的 tm-fapiao-settings.titleCheckIgnore。
     ⚠️ 必须声明在 loadSettings() 之前：它在加载时就会读 shared.titleCheckIgnore 写这里，
        放后面会撞 const/let 的 TDZ（Cannot access before initialization）。 */
  const DEFAULT_TITLE_CHECK_IGNORE = ["市场部", "散户", "美团", "臻选"];
  let TITLE_CHECK_IGNORE = [...DEFAULT_TITLE_CHECK_IGNORE];
  const TITLE_HINT_CLASS = "tm-title-hint";
  const TITLE_ALERT_ATTR = "data-tm-title-alert";
  const columnWidths = {}; // header → px（只在用户拖动过之后才有值）

  function readStoredJson(key) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) || null : null;
    } catch (error) {
      return null;
    }
  }

  const hasColumnConfig = (data) =>
    !!data &&
    (!!data.columnWidths ||
      Array.isArray(data.columnOrder) ||
      Array.isArray(data.hiddenColumns));

  function applyColumnConfig(data) {
    if (!hasColumnConfig(data)) return;

    if (data.columnWidths && typeof data.columnWidths === "object") {
      Object.entries(data.columnWidths).forEach(([header, width]) => {
        const value = Math.round(Number(width));
        if (Number.isFinite(value) && value > 0) {
          columnWidths[header] = Math.min(
            COLUMN_MAX_WIDTH,
            Math.max(COLUMN_MIN_WIDTH, value)
          );
        }
      });
    }

    if (Array.isArray(data.columnOrder)) {
      const ids = data.columnOrder.filter((id) => typeof id === "string");
      if (ids.length) columnOrder = ids;
    }

    if (Array.isArray(data.hiddenColumns)) {
      hiddenColumnIds = new Set(
        data.hiddenColumns.filter((id) => typeof id === "string")
      );
    }
  }

  function normalizeSellerProfiles(list) {
    if (!Array.isArray(list)) return [];
    const out = [];
    list.forEach((item) => {
      if (!item || typeof item !== "object") return;
      const title = String(item.title || "").trim();
      if (!title) return;
      out.push({
        title,
        taxNo: String(item.taxNo || "").trim(),
        displayName: String(item.displayName || "").trim(),
        remark: String(item.remark || "").replace(/\r\n?/g, "\n").trim(),
      });
    });
    return out;
  }

  /* 旧版没有独立的销方公司配置：显示名称写在「文案替换」表里（完整抬头 → 简称）。
     首次加载时搬过来：默认那三家沿用用户改过的简称；其它「…有限公司…」条目也一并搬走，
     文案替换表里清掉这几条，避免两处重复替换。
     ⚠️ 这里是 loadSettings 里调的，加载时机早于文件后面的 normText 常量，不能引用它。 */
  function migrateSellersFromTextReplace() {
    const keyOf = (value) => String(value || "").replace(/\s+/g, " ").trim();
    const nextSellers = DEFAULT_SELLERS.map((item) => ({ ...item }));
    const byTitle = new Map(
      nextSellers.map((item) => [keyOf(item.title), item])
    );
    const rest = {};
    Object.entries(TEXT_REPLACE).forEach(([source, target]) => {
      const hit = byTitle.get(keyOf(source));
      if (hit) {
        if (typeof target === "string") hit.displayName = target.trim();
        return;
      }
      if (source.includes("有限公司")) {
        nextSellers.push({
          title: source.trim(),
          taxNo: "",
          displayName: typeof target === "string" ? target.trim() : "",
          remark: "",
        });
        return;
      }
      rest[source] = target;
    });
    TEXT_REPLACE = rest;
    SELLER_PROFILES = nextSellers;
  }

  function loadSettings() {
    const shared = readStoredJson(SETTINGS_STORAGE_KEY);

    if (shared && shared.textReplace && typeof shared.textReplace === "object") {
      const entries = Object.entries(shared.textReplace).filter(
        ([source]) => typeof source === "string" && source.trim()
      );
      if (entries.length) TEXT_REPLACE = Object.fromEntries(entries);
    }

    // 销方公司（2026-12-17 从文案替换拆出，两页共用）：有独立配置就用；旧数据从文案替换里迁
    if (shared && Array.isArray(shared.sellers)) {
      SELLER_PROFILES = normalizeSellerProfiles(shared.sellers);
      // 内置税号补齐：旧配置里税号留空的，按抬头套用内置默认税号（已填的不动）
      SELLER_PROFILES.forEach((profile) => {
        if (profile.taxNo) return;
        const preset = DEFAULT_SELLERS.find(
          (item) => item.taxNo && item.title === profile.title
        );
        if (preset) profile.taxNo = preset.taxNo;
      });
    } else {
      migrateSellersFromTextReplace();
    }

    // 抬头核对：聚合单关键词（数组；清空 = 不跳过任何订单，每张对不上都提醒）
    if (shared && Array.isArray(shared.titleCheckIgnore)) {
      TITLE_CHECK_IGNORE = shared.titleCheckIgnore
        .map((item) => String(item == null ? "" : item).trim())
        .filter(Boolean);
    }

    // 列配置只认本页自己的 key；没有（第一次装这版）就从旧版共用 key 里搬一份过来
    const own = readStoredJson(COLUMN_STORAGE_KEY);
    applyColumnConfig(own || shared);
  }

  function persistSettings() {
    try {
      // 共享 key 负责文案替换 + 销方公司；把原有字段读出来再写回，别把旧版留下的列配置抹掉
      const shared = readStoredJson(SETTINGS_STORAGE_KEY) || {};
      shared.textReplace = TEXT_REPLACE;
      shared.sellers = SELLER_PROFILES.map((item) => ({ ...item }));
      shared.titleCheckIgnore = TITLE_CHECK_IGNORE.slice();
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(shared));

      localStorage.setItem(
        COLUMN_STORAGE_KEY,
        JSON.stringify({
          columnWidths,
          columnOrder,
          hiddenColumns: [...hiddenColumnIds],
        })
      );
    } catch (error) {}
  }

  loadSettings();
  rebuildColumnLayout();
  // 迁移 / 归一化过一次就落盘：本页从此只读自己的 key，另一页改什么都不影响这边
  persistSettings();


  /* 「发票金额」列宽自适应。
     合并开票来的记录，站点会在金额格里多挂一个自己的标签（<span class="ant-tag">合</span>），
     而这一列原本写死 80px（去掉左右 padding 只剩 64px），实测内容要 88.7px
     —— 装不下就被 flex 挤在一起。表头 / 表体是两张独立 table，纯 CSS 取不到
     彼此的宽度，只能先量出来、再同时写给两边。 */
  const AMOUNT_COLUMN_HEADER = "发票金额";
  const AMOUNT_COLUMN_MIN = 80;
  const AMOUNT_COLUMN_MAX = 240;

  /* ---- 商品明细：列表里看不到，得逐张查「详情」接口拿 taxableList ----
     接口实测（2026-10-27）：POST /invoice/query/detail → data.taxableList[]
     每项 = { taxableName 商品名称, unit 单位, taxableCustCount 数量, amount 本行价税合计 }。
     ⚠️ 数量留空 = 这个键**根本不存在**（undefined），不是 0 —— 别拿 0 当「没填」。
     商品名称几乎恒为「医疗服务（体检费）」，所以明细的差异只在「数量 ↔ 金额」的配对。 */
  /* 明细缓存直接落 localStorage：大部分行的明细不会变，没必要每次刷新页面都重拉 50 次详情接口。
     ⚠️ 但「重新编辑」这条路上申请单号不变、明细会变（2026-11-21 用户实况），
        所以命中缓存不等于可信 —— 还要过一道 detailStaleReasons()。
     ⚠️ 1.1 和 1.2 共用这一个 key，在全局页拉过的行，进订单页直接命中。 */
  const DETAIL_STORE_KEY = "tm-fapiao-detail-store";
  /* v5（2026-12-24）：条目里补存这张票对应的订单（orderItemDTOS 精简成 [裸单号, 订单名称]）——
     刷新后命中缓存时不会再去拉详情，没存订单名称的话「抬头 ≠ 订单名」提醒和来源格单号会全丢；
     v4 旧条目没存 → 整份作废、按队列重拉一遍。
     v4（2026-12-19）：条目里补存 规格型号 / 商品编号 / 商品税率（预览票面要显示完整明细），
     v3 旧条目没这些字段 → 整份作废、按队列重拉一遍。
     v3（2026-11-21）：条目里多存一份「拉取当时那行的发票金额」当指纹。
     起因：发票被重新编辑（检中修改 / 同票改明细）后 applyCode 不变、明细却变了，
     只靠 30 天 TTL 命中缓存就会一直显示旧小字。列表金额是当场唯一能对上的真值。 */
  const DETAIL_STORE_VERSION = 5;
  /* 失效判定（2026-11-21 用户口径）：下面四种都算「可能变过」，都要重拉 ——
       amount  金额变了（当场能对上的硬信号）
       sum     单条明细的合计 ≠ 列表金额（金额没变、明细被改）
       empty   上次拉回来是「不写明细」（重新编辑可能补上了）
       multi   多条明细（合计与金额天然不是一个口径，验不了，只能定期重验）
     empty / multi 没有服务端版本号可比，只能按时间窗定期重验 —— 不设时间窗的话，
     每行每次渲染都会判一次失效 = 接口风暴。 */
  const DETAIL_RECHECK_MS = 3 * 60 * 1000; // 多明细 / 不写明细的行：隔这么久才重验一次
  const DETAIL_CACHE_TTL = 30 * 24 * 60 * 60 * 1000; // 30 天
  const DETAIL_CACHE_MAX = 800;
  const DETAIL_FETCH_GAP = 70; // 两次详情请求的间隔，别把接口打满
  const DETAIL_FAIL_STOP = 6; // 连续失败这么多次就停手，别反复刷
  const DETAIL_POP_ID = "tm-invoice-detail-pop";

  const TABLE_MARKER = "data-tm-invoice-table";
  const TABLE_SELECTOR = `.ant-table[${TABLE_MARKER}="1"]`;
  const LIST_CONTAINER_SELECTOR = ".mergeinvoice_container";


  /* 旁听发票接口响应、捞销方公司真值时的最大递归深度 */
  const TRUTH_SCAN_DEPTH = 6;
  /* 写接口完成后，用「详情」接口主动补一次真值（页面点「详情」就是这么拿的） */
  const TRUTH_DETAIL_URL = "/soa/api/v1/invoice/query/detail";
  const SOA_CLIENT_ID = "MN_SOA3";
  const TRUTH_REFRESH_MAX_ROWS = 6;
  /* 「来源」格点击 → 打开对应订单：拿裸单号查站点自己的订单列表查询（订单中心那个接口） */
  const ORDER_SEARCH_URL = "/soa/api/v2/order/page";
  const ORDER_LINK_STYLE_ID = "tm-order-link-style";

  /******************** 2) 状态 ********************/
  let enabled = false;
  let customerWidthDelta = 0;
  let amountColumnWidth = AMOUNT_COLUMN_MIN;
  let lastPageKey = null;
  let lastHeaderSignature = "";

  let uiBtn = null;
  let styleEl = null;

  const rowSig = new WeakMap();

  let rootObserver = null;
  let tableObserver = null;
  let observedTableRoot = null;

  let scheduled = false;
  let pendingForceStyle = false;

  const sellerTruth = new Map(); // applyCode → 站点真值（销方公司全称）
  const invoiceRemarks = new Map(); // applyCode → 列表接口里的「备注栏」文本（手动填写）
  let truthHookInstalled = false;
  let soaRegionCode = "XX";

  /* 商品明细：applyCode → { items, at, amount }；items = [{ name, unit, qty, unitPrice, amount }]
     amount = 拉取那次列表上显示的「发票金额」，用来发现「同一张票被改过」。 */
  const detailCache = new Map();
  const detailStaleRetry = new Map(); // applyCode → Set(已因哪些原因重拉过)；一个原因只放行一次
  const detailForce = new Set(); // 已入队且必须绕过缓存重新请求的行（手动刷新 / 金额失效）
  let detailRefreshState = null; // { total, queued }：「刷新明细」按钮的进度
  /* 发票 → 订单：applyCode → [{ code, name }]。详情接口 orderItemDTOS 给的是裸单号，
     点「来源」跳转时再拿它去查最新快照版本（-数字 后缀）。 */
  const orderCodesByApply = new Map();
  const detailFailed = new Set(); // 取不到的行，本次会话不再重试
  const detailRequested = new Set(); // 已入队 / 已请求
  let detailQueue = [];
  let detailRunning = false;
  let detailFailStreak = 0;
  let detailPopTimer = null;
  let detailAnchorCell = null; // 当前明细浮层对应的金额格（安全区一端）
  let detailPointer = { x: NaN, y: NaN, t: 0, vx: 0, vy: 0 }; // 最近鼠标点 + 平滑速度（预测锥用）
  let detailApex = null; // 安全三角顶点：指针最近一次在金额格/浮层里的位置
  let detailSwitchTimer = null; // 指针停在另一行金额格上的切换倒计时
  const rowSnapshot = new Map(); // applyCode → 上次旁听到的列表行字段 { seller, customer, taxNo, amount, remark }

  /******************** 3) 表格与基础工具 ********************/
  const normText = (value) => (value || "").replace(/\s+/g, " ").trim();

  function getHeaderCells(tableRoot = observedTableRoot) {
    const header = tableRoot?.querySelector(".ant-table-header");
    return header ? [...header.querySelectorAll("th")] : [];
  }

  // 表头文字。只取「开头的那个纯文本块」，不取整格 textContent。
  // 站点会在表头里塞自己的控件：批量的按钮、拖拽手柄、来源列的筛选 checkbox。
  // 整格取会把它们一起读进来（「来源 不显示非SOA开票」「操作 批量下载」），
  // 列名就对不上 COLUMN_LAYOUT 里的 "来源" 了 —— 那一列宽度会被漏掉，
  // 表头 179px / 表体 72px，整排右边全错位（1.2 订单页实测）。
  function headerText(th) {
    if (!th) return "";

    const parts = [];
    for (const node of th.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) {
        parts.push(node.nodeValue || "");
        if (parts.join("").trim()) break;
        continue;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) continue;

      // 我们自己挂的东西、站点的控件，一律不算列名
      if (
        node.matches(
          ".tm-col-resizer, .tm-batch-head-btn, .tm-detail-refresh-btn, .ant-checkbox-wrapper, svg, .anticon"
        )
      ) {
        break;
      }

      parts.push(node.textContent || "");
      break;
    }

    return normText(parts.join(""));
  }

  function getBodyRows(tableRoot = observedTableRoot) {
    const tbody = tableRoot?.querySelector(".ant-table-body tbody");
    return tbody
      ? [...tbody.querySelectorAll("tr:not(.ant-table-measure-row)")]
      : [];
  }


  // 判断是否为目标发票表格，避免误处理弹窗、抽屉等其他 Ant Design 表格
  function isInvoiceTableRoot(tableRoot) {
    if (!tableRoot) return false;

    if (tableRoot.closest(".ant-modal")) return false;
    if (tableRoot.closest(".ant-drawer")) return false;

    const headers = new Set(
      getHeaderCells(tableRoot)
        .map((cell) => headerText(cell))
        .filter(Boolean)
    );

    return [
      "发票类型",
      "销方公司",
      "开票客户",
      "发票金额"
    ].every((header) => headers.has(header));
  }

  function findInvoiceTableRoot() {
    const candidates = [
      ...document.querySelectorAll(".mergeinvoice_container .ant-table"),
    ];

    return candidates.find(
      (tableRoot) => isInvoiceTableRoot(tableRoot)
    ) || null;
  }

  function markTableRoot(tableRoot) {
    if (tableRoot && isInvoiceTableRoot(tableRoot)) {
      tableRoot.setAttribute(TABLE_MARKER, "1");
    }
  }

  function getHeaderIndexMap(tableRoot = observedTableRoot) {
    const map = new Map();
    getHeaderCells(tableRoot).forEach((th, index) => {
      const text = headerText(th);
      if (text && !map.has(text)) map.set(text, index);
    });
    return map;
  }

  function getHeaderSignature(tableRoot = observedTableRoot) {
    return getHeaderCells(tableRoot)
      .map((th) => headerText(th))
      .join("|");
  }

  function getColumnWidth(column) {
    // 用户拖过这一列就以拖出来的宽度为准（存 localStorage）
    const custom = columnWidths[column.header];
    if (custom) return custom;

    if (column.header === AMOUNT_COLUMN_HEADER) return amountColumnWidth;

    const delta = column.adjustable ? customerWidthDelta : 0;
    // 下限用 COLUMN_MIN_WIDTH（60）而不是写死的 80：预开票 / 卡类开票这两列用户调到了 64 / 74，
    // 写死 80 会让「默认值」和「用户拖出来的值」对不上（2026-10-27 固化默认配置时发现）
    return Math.max(COLUMN_MIN_WIDTH, column.width + delta);
  }

  /* 量「发票金额」列实际需要多宽：逐行取该格内容的宽度（含站点自己挂的
     「合」标签），取最大值再加单元格内边距，夹在 [80, 240] 之间。

     ⚠️ 量的是格内元素自身的 min-content 宽度 —— 它不随当前列宽变化，
     所以这个函数可以重复调用而不产生抖动。 */
  function measureAmountColumnWidth(headerIndexMap) {
    if (!observedTableRoot) return AMOUNT_COLUMN_MIN;

    const index = headerIndexMap.get(AMOUNT_COLUMN_HEADER);
    if (index === undefined) return AMOUNT_COLUMN_MIN;

    let widest = 0;
    let padding = 0;

    for (const tr of getBodyRows(observedTableRoot)) {
      const td = tr.children[index];
      if (!td) continue;

      if (!padding) {
        const style = getComputedStyle(td);
        padding =
          (parseFloat(style.paddingLeft) || 0) +
          (parseFloat(style.paddingRight) || 0);
      }

      let content = 0;
      let hintWidth = 0;

      td.childNodes.forEach((node) => {
        if (node.nodeType === Node.ELEMENT_NODE) {
          // 明细小字是第二行，宽度不该和金额相加（否则量出来的列宽会指数膨胀）。
          // ⚠️ 不能读 scrollWidth —— 它是 flex 子项、又被 overflow:hidden，读到的
          //    只是当前可用宽度（实测 84），真正的文本宽要用 Range 量（92）。
          if (node.classList && node.classList.contains("tm-qty-hint")) {
            if (node.textContent) {
              const range = document.createRange();
              range.selectNodeContents(node);
              hintWidth = Math.max(hintWidth, range.getBoundingClientRect().width);
            }
            return;
          }
          content += node.getBoundingClientRect().width;
        } else if (node.nodeType === Node.TEXT_NODE && node.textContent.trim()) {
          const range = document.createRange();
          range.selectNodeContents(node);
          content += range.getBoundingClientRect().width;
        }
      });

      content = Math.max(content, hintWidth);
      if (content > widest) widest = content;
    }

    if (!widest) return AMOUNT_COLUMN_MIN;

    return Math.min(
      AMOUNT_COLUMN_MAX,
      Math.max(AMOUNT_COLUMN_MIN, Math.ceil(widest + padding))
    );
  }

  function syncAmountColumnWidth(headerIndexMap) {
    const next = measureAmountColumnWidth(headerIndexMap);
    if (next === amountColumnWidth) return false;

    amountColumnWidth = next;
    return true;
  }

  /* ---- 列宽手动拖拽：表头每列右边缘留 9px 热区，双击恢复该列默认宽度 ---- */
  let columnResizeState = null;
  // 拖动期间挂起所有重算（文案替换、金额量宽…），见 scheduleWork
  let isResizingColumn = false;
  let resizeFrameId = 0;

  function ensureColumnResizers() {
    const tableRoot = observedTableRoot;
    if (!tableRoot) return;

    const headerCells = getHeaderCells(tableRoot);
    const indexMap = getHeaderIndexMap(tableRoot);
    const columnByDomIndex = new Map();

    COLUMN_LAYOUT.forEach((column) => {
      if (column.hidden) return; // 隐藏的列不用拖
      const domIndex = indexMap.get(column.header);
      if (domIndex !== undefined) columnByDomIndex.set(domIndex, column);
    });

    headerCells.forEach((th, domIndex) => {
      const column = columnByDomIndex.get(domIndex);
      if (!column) return;

      // 打标记：只有这个类的表头会关掉页面自带的 1px 竖线，由我们这条线顶上。
      // 放在「手柄是否已存在」之前 —— 手柄可能是别的版本建的，标记一样要补上。
      th.classList.add("tm-has-resizer");

      if (th.querySelector(":scope > .tm-col-resizer")) return;

      const handle = document.createElement("div");
      handle.className = "tm-col-resizer";
      handle.dataset.header = column.header;
      handle.dataset.domIndex = String(domIndex);
      handle.title = `拖动可调整「${column.header}」列宽，双击恢复默认`;
      th.appendChild(handle);
    });

    // 虚拟列「税号」的表头是脚本补的，不在这批 th 里，单独挂一个手柄
    const taxColumn = COLUMN_DEF_BY_ID.get(TAX_COL_ID);
    if (taxColumn && !taxColumn.hidden) {
      const taxTh = tableRoot.querySelector(".ant-table-header th[data-tm-taxhdr]");
      if (taxTh) {
        taxTh.classList.add("tm-has-resizer");
        if (!taxTh.querySelector(":scope > .tm-col-resizer")) {
          const handle = document.createElement("div");
          handle.className = "tm-col-resizer";
          handle.dataset.header = taxColumn.header;
          handle.dataset.virtual = "1";
          handle.title = `拖动可调整「${taxColumn.header}」列宽，双击恢复默认`;
          taxTh.appendChild(handle);
        }
      }
    }
  }

  /********** 「操作」列头右侧的批量下载按钮 **********/
  const BATCH_HEAD_BTN_CLASS = "tm-batch-head-btn";
  // 批量预览（2026-12-24）：状态放在靠前的配置区，别放 8.8 节 —— 早期同步轮询会读到，避免 TDZ
  const PREVIEW_HEAD_BTN_CLASS = "tm-preview-head-btn";
  const PREVIEW_BATCH_MAX = 12; // 一次批量预览最多几张（按钮贴士与校验都读它）
  let previewBatchBusy = false;

  function syncBatchHeadButton(button) {
    if (!button) return;

    const busy = !!batchState;
    const text = busy
      ? "停止 " + batchState.done + "/" + batchState.total
      : "批量下载";
    const title = busy
      ? "点击停止后续提交"
      : "勾选要下载的发票，格式可选 PDF / OFD / XML";

    // ⚠️ 这三个属性必须「变了才写」。脚本自己挂着 MutationObserver 盯整张表，
    //    哪怕写回同样的值也算一次变更 → 又会唤醒自己去重算 → 后台标签页里
    //    同步执行时直接原地死循环（实测：页面卡死、CDP 都求不了值）。
    if (button.textContent !== text) button.textContent = text;
    if (button.title !== title) button.title = title;

    const hasFlag = button.classList.contains("is-busy");
    if (hasFlag !== busy) button.classList.toggle("is-busy", busy);
  }

  function refreshBatchHeadButtons() {
    document
      .querySelectorAll("." + BATCH_HEAD_BTN_CLASS)
      .forEach((button) => syncBatchHeadButton(button));
  }

  let batchBtnEnsureAt = 0;
  let batchBtnLastBuildAt = 0;
  let batchBtnBuildBurst = 0;
  let batchBtnCooldownUntil = 0;

  function ensureBatchHeadButton() {
    const tableRoot = observedTableRoot;
    if (!tableRoot) return;

    // ⚠️ 节流 + 熔断。这个函数每轮工作都会跑，而后台标签页里每轮都是同步执行的：
    //    万一表头被站点的 React 反复重建（按钮刚插进去就被冲掉），就会变成
    //    「插按钮 → 触发观察者 → 同步重跑 → 再插按钮」的无限循环，页面直接卡死
    //    （实测：订单页注入后主线程 100% 占用，CDP 连 1+1 都求不出值）。
    const now = Date.now();
    if (now < batchBtnCooldownUntil) return;
    if (now - batchBtnEnsureAt < 200) return;
    batchBtnEnsureAt = now;

    const opIndex = getHeaderIndexMap(tableRoot).get("操作");
    if (opIndex === undefined) return;

    const th = getHeaderCells(tableRoot)[opIndex];
    if (!th) return;

    let button = th.querySelector(":scope > ." + BATCH_HEAD_BTN_CLASS);
    if (!button) {
      batchBtnBuildBurst =
        now - batchBtnLastBuildAt < 1000 ? batchBtnBuildBurst + 1 : 1;
      batchBtnLastBuildAt = now;
      if (batchBtnBuildBurst > 8) {
        // 1 秒内建了 9 次 → 表头在自毁重建，先停 3 秒再试，别把页面拖死
        batchBtnCooldownUntil = now + 3000;
        batchBtnBuildBurst = 0;
        return;
      }

      button = document.createElement("button");
      button.type = "button";
      button.className = BATCH_HEAD_BTN_CLASS;

      // 表头上的拖拽手柄 / 排序都靠 mousedown、click 触发，这里一并吃掉
      button.addEventListener("mousedown", (event) => event.stopPropagation());
      button.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (batchState) {
          cancelBatchDownload();
        } else {
          openBatchPanel();
        }
      });

      th.appendChild(button);
    }

    syncBatchHeadButton(button);

    // 2026-11-21：旁边再挂一个「刷新明细」——发票被重新编辑后，缓存的小字不会自己更新
    let detailBtn = th.querySelector(":scope > ." + DETAIL_REFRESH_BTN_CLASS);
    if (!detailBtn) {
      detailBtn = document.createElement("button");
      detailBtn.type = "button";
      detailBtn.className = DETAIL_REFRESH_BTN_CLASS;
      detailBtn.addEventListener("mousedown", (event) => event.stopPropagation());
      detailBtn.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        refreshPageDetails();
      });
      th.appendChild(detailBtn);
    }
    syncDetailRefreshButton(detailBtn);

    // 2026-12-24：再挂一个「批量预览」—— 勾选多行 → 票面拼成一张竖向长图，一键复制
    let previewBtn = th.querySelector(":scope > ." + PREVIEW_HEAD_BTN_CLASS);
    if (!previewBtn) {
      previewBtn = document.createElement("button");
      previewBtn.type = "button";
      previewBtn.className = PREVIEW_HEAD_BTN_CLASS;
      previewBtn.addEventListener("mousedown", (event) => event.stopPropagation());
      previewBtn.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        openPreviewPickPanel();
      });
      th.appendChild(previewBtn);
    }
    syncPreviewHeadButton(previewBtn);
  }

  /********** 「刷新明细」：丢本页缓存、重新拉一遍（2026-11-21） **********/
  const DETAIL_REFRESH_BTN_CLASS = "tm-detail-refresh-btn";

  function syncDetailRefreshButton(button) {
    if (!button) return;

    const busy = !!detailRefreshState;
    const text = busy
      ? "刷新中 " + detailRefreshState.queued + "/" + detailRefreshState.total
      : "刷新明细";
    const title = busy
      ? "正在重新拉取本页明细，再点一下不会重复发请求"
      : "发票被重新编辑后点这里：丢弃本页明细缓存并重新拉取";

    // 同值不写 —— 脚本自己盯着整张表，写回一样的值也算一次变更
    if (button.textContent !== text) button.textContent = text;
    if (button.title !== title) button.title = title;

    const hasFlag = button.classList.contains("is-busy");
    if (hasFlag !== busy) button.classList.toggle("is-busy", busy);
  }

  function refreshDetailHeadButtons() {
    document
      .querySelectorAll("." + DETAIL_REFRESH_BTN_CLASS)
      .forEach((button) => syncDetailRefreshButton(button));
  }

  /********** 「批量预览」按钮状态（2026-12-24） **********/
  function syncPreviewHeadButton(button) {
    if (!button) return;

    const busy = previewBatchBusy;
    const text = busy ? "生成中…" : "批量预览";
    const title = busy
      ? "正在生成票面长图，请稍候"
      : "选几张发票，把票面拼成一张长图并一键复制到剪贴板（最多 " +
        PREVIEW_BATCH_MAX +
        " 张）";

    // 同值不写 —— 脚本自己盯着整张表，写回一样的值也算一次变更
    if (button.textContent !== text) button.textContent = text;
    if (button.title !== title) button.title = title;

    const hasFlag = button.classList.contains("is-busy");
    if (hasFlag !== busy) button.classList.toggle("is-busy", busy);
  }

  function refreshPreviewHeadButtons() {
    document
      .querySelectorAll("." + PREVIEW_HEAD_BTN_CLASS)
      .forEach((button) => syncPreviewHeadButton(button));
  }

  /* 口径与批量下载一致：表格里勾了行就只刷这些，没勾就刷本页全部。
     ⚠️ 只清「本页这些 applyCode」的缓存，不清整库 —— 别的页拉过的还能接着用。 */
  async function refreshPageDetails() {
    if (detailRefreshState) return; // 已经在刷：不重复发

    const tableRoot = observedTableRoot;
    if (!tableRoot) return;

    // 口径与批量下载一致：表格里勾了行就只刷这些，没勾就刷本页全部
    const allRows = getBodyRows(tableRoot);
    const selected = allRows.filter((tr) =>
      tr.classList.contains("ant-table-row-selected")
    );
    const pool = selected.length ? selected : allRows;

    const codes = [];
    pool.forEach((tr) => {
      // 不按 .ant-table-row 过滤：站点换 skin / 虚拟滚动时这层 class 不一定还在，
      // 而 getRowApplyCode 拿不到申请单号的行本来就会在下面被跳过。
      const code = getRowApplyCode(tr);
      if (code && !codes.includes(code)) codes.push(code);
    });

    if (!codes.length) {
      showDownloadTip("这一页没有可刷新的发票行", false);
      return;
    }

    detailRefreshState = { total: codes.length, queued: 0 };
    refreshDetailHeadButtons();

    try {
      codes.forEach((code) => {
        detailStaleRetry.delete(code);
        detailFailed.delete(code);
        detailRequested.delete(code);
        detailForce.add(code); // 绕过缓存，重新请求
        queueDetailFetch(code);
        detailRefreshState.queued += 1;
        refreshDetailHeadButtons();
      });

      // 队列本来就是串行 + DETAIL_FETCH_GAP 间隔，这里只等它跑完，不另起并发
      while (detailQueue.length || detailRunning) await sleep(150);

      showDownloadTip(`已刷新 ${codes.length} 行的发票明细`, true);
    } finally {
      detailRefreshState = null;
      detailForce.clear(); // 队列被熔断清空时可能有残留
      refreshDetailHeadButtons();
    }
  }

  function finishColumnResize(commit) {
    if (!columnResizeState) return;

    const { tableRoot, domIndex, header, width, cells, frozen } = columnResizeState;
    columnResizeState = null;
    isResizingColumn = false;

    if (resizeFrameId) {
      cancelAnimationFrame(resizeFrameId);
      resizeFrameId = 0;
    }
    // 先解锁站点省略号组件的宽度，再清掉拖动时逐格写的内联宽度，
    // 让它跟着最终列宽重新截断一次（就这一次）
    unfreezeCellEllipsis(frozen);
    // 拖动时是逐格写的内联宽度，松手后要清掉，交给重建出来的 CSS 变量接管
    (cells || []).forEach((cell) => {
      cell.style.removeProperty("width");
      cell.style.removeProperty("max-width");
      cell.style.removeProperty("flex-basis");
    });

    document.body.classList.remove("tm-col-resizing");
    document
      .querySelectorAll(".tm-col-resizer.is-active")
      .forEach((node) => node.classList.remove("is-active"));
    if (tableRoot) tableRoot.style.removeProperty(`--tm-c${domIndex}`);

    if (commit && width) {
      columnWidths[header] = width;
      persistSettings();
    }

    // ⚠️ 不能只交给 scheduleWork —— 它跑在 rAF 里，标签页在后台时压根不触发，
    //    松手后列宽会弹回原值（实测）。这里同步重建一次兜底。
    if (observedTableRoot) applyOrUpdateStyle();
    scheduleWork(true);
  }

  document.addEventListener(
    "mousedown",
    (event) => {
      const handle = event.target?.closest?.(".tm-col-resizer");
      if (!handle || !enabled) return;

      const th = handle.closest("th");
      if (!th) return;

      event.preventDefault();
      event.stopPropagation();

      handle.classList.add("is-active");
      isResizingColumn = true;

      const domIndex = Number(handle.dataset.domIndex);
      // 一次找齐这一列的表头 + 所有表体格，拖动时不再查 DOM
      const cells =
        handle.dataset.virtual === "1"
          ? [
              th,
              ...getBodyRows(observedTableRoot).map((tr) =>
                tr.querySelector(":scope > td[data-tm-taxtd]")
              ),
            ].filter(Boolean)
          : collectColumnCells(observedTableRoot, domIndex);

      columnResizeState = {
        tableRoot: observedTableRoot,
        domIndex,
        header: handle.dataset.header,
        startX: event.clientX,
        startWidth: Math.round(th.getBoundingClientRect().width),
        width: 0,
        cells,
        // 钉住站点省略号组件的内部宽度，别让它在拖动时逐行重算
        frozen: freezeCellEllipsis(cells),
      };

      document.body.classList.add("tm-col-resizing");
    },
    true
  );

  /* 站点在「销方公司」这类列上用的是 antd 的 JS 省略号组件（.ant-typography-ellipsis），
     不是纯 CSS 截断：列宽一变它就逐行重新计算截断位置，回写 title、重排子节点。
     40 步拖窄实测能刷出 3722 次 DOM 变更、1653 次取文本、246 次写 title，
     直接把拖动拖成幻灯片；「创建人」这种普通文本列同样的拖动只有 94 次变更、0 次写。

     所以拖动期间把这些组件的内部宽度钉死：它们的 ResizeObserver 看到的尺寸不再变化，
     重算自然不发生；松手立刻解锁，恢复成跟随列宽的常态截断。 */
  function freezeCellEllipsis(cells) {
    const frozen = [];
    (cells || []).forEach((cell) => {
      cell.querySelectorAll(".ant-typography").forEach((el) => {
        if (el.dataset.tmFrozen === "1") return;
        const width = Math.round(el.getBoundingClientRect().width);
        if (!width) return;
        el.dataset.tmFrozen = "1";
        el.style.width = width + "px";
        el.style.minWidth = width + "px";
        el.style.maxWidth = width + "px";
        frozen.push(el);
      });
    });
    return frozen;
  }

  function unfreezeCellEllipsis(frozen) {
    (frozen || []).forEach((el) => {
      el.style.removeProperty("width");
      el.style.removeProperty("min-width");
      el.style.removeProperty("max-width");
      delete el.dataset.tmFrozen;
    });
  }

  // 拖动时要改这一列的所有单元格（表头 th + 每一行的 td）
  function collectColumnCells(tableRoot, domIndex) {
    if (!tableRoot) return [];
    const cells = [];
    const th = getHeaderCells(tableRoot)[domIndex];
    if (th) cells.push(th);
    getBodyRows(tableRoot).forEach((tr) => {
      const td = tr.children[domIndex];
      if (td) cells.push(td);
    });
    return cells;
  }

  /* 拖动中的宽度怎么落地，直接影响顺不顺：
     ❌ 改 .ant-table 上的 CSS 变量 --tm-cN —— 全表 51 行 × 11 列的样式全部失效重算，
        实测每改一次 ~8.8ms，鼠标一动就卡。
     ✅ 只给这一列的 52 个格子写内联 width/flex-basis —— 失效范围只有这些格子，
        实测每改一次 ~1.2ms，快 7 倍。
     松手后清掉内联值，再由 applyOrUpdateStyle 用 CSS 变量接管（见 finishColumnResize）。 */
  function applyResizeWidth() {
    resizeFrameId = 0;
    const state = columnResizeState;
    if (!state) return;

    const px = state.width + "px";
    (state.cells || []).forEach((cell) => {
      cell.style.width = px;
      cell.style.maxWidth = px;
      cell.style.flexBasis = px;
    });
  }

  document.addEventListener(
    "mousemove",
    (event) => {
      if (!columnResizeState) return;
      event.preventDefault();

      const delta = event.clientX - columnResizeState.startX;
      const width = Math.min(
        COLUMN_MAX_WIDTH,
        Math.max(COLUMN_MIN_WIDTH, columnResizeState.startWidth + delta)
      );

      columnResizeState.width = Math.round(width);

      // mousemove 可能一秒上百次，一帧只落一次宽度
      if (document.hidden) {
        applyResizeWidth();
        return;
      }
      if (!resizeFrameId) resizeFrameId = requestAnimationFrame(applyResizeWidth);
    },
    true
  );

  document.addEventListener(
    "mouseup",
    () => finishColumnResize(true),
    true
  );

  // 拖到窗口外松手时 mouseup 可能收不到，用 blur 兜底收尾：
  // 否则「拖动中暂停重算」的标志会一直挂着，文案替换再也不刷新。
  window.addEventListener("blur", () => finishColumnResize(true), true);

  // 双击列边缘：这一列回到 COLUMN_LAYOUT 里的默认宽度
  document.addEventListener(
    "dblclick",
    (event) => {
      const handle = event.target?.closest?.(".tm-col-resizer");
      if (!handle || !enabled) return;

      event.preventDefault();
      event.stopPropagation();

      const header = handle.dataset.header;
      if (!header || !(header in columnWidths)) return;

      delete columnWidths[header];
      persistSettings();
      if (observedTableRoot) applyOrUpdateStyle();
      scheduleWork(true);
    },
    true
  );

  function getAdjustableColumn() {
    return COLUMN_LAYOUT.find((column) => column.adjustable) || null;
  }

  function changeCustomerWidth(delta) {
    const column = getAdjustableColumn();
    if (!column) return;

    const minimumDelta = 80 - column.width;
    customerWidthDelta = Math.max(
      minimumDelta,
      customerWidthDelta + delta
    );
    scheduleWork(true);
  }

  function getCurrentPageKey() {
    const active = document.querySelector(".ant-pagination-item-active");
    const pageText = active ? normText(active.innerText) : "";
    return pageText || "unknown";
  }

  function resetTempWidthIfPageChanged() {
    const key = getCurrentPageKey();
    if (lastPageKey === null) {
      lastPageKey = key;
      return false;
    }

    if (key !== lastPageKey) {
      customerWidthDelta = 0;
      lastPageKey = key;
      return true;
    }

    return false;
  }

  /******************** 4) 文案替换 ********************/
  function normalizeForMatch(value) {
    return (value || "")
      .replace(/[\u200B-\u200D\uFEFF]/g, "")
      .replace(/\u00A0/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function escapeRegExp(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function replaceIgnoringWhitespace(source, key, value) {
    const sourceNormalized = normalizeForMatch(source);
    const keyNormalized = normalizeForMatch(key);
    if (!sourceNormalized.includes(keyNormalized)) return source;

    const separator = "[\\s\\u00A0\\u200B-\\u200D\\uFEFF]*";
    const pattern = [...keyNormalized]
      .map((character) => escapeRegExp(character))
      .join(separator);

    return source.replace(new RegExp(pattern, "g"), value);
  }

  /* 实际生效的替换表 = 普通文案替换 + 销方公司（完整抬头 → 显示名称）。
     销方公司的显示名称留空时不替换（原样显示完整抬头）。 */
  function getEffectiveTextReplace() {
    const map = { ...TEXT_REPLACE };
    SELLER_PROFILES.forEach((item) => {
      const title = String(item.title || "").trim();
      const display = String(item.displayName || "").trim();
      if (title && display && title !== display) map[title] = display;
    });
    return map;
  }

  function safeReplaceText(text) {
    let output = text;

    for (const [source, target] of Object.entries(getEffectiveTextReplace())) {
      // 部分目标文案仍包含源文案（例如“作废”），避免重复扩写。
      if (
        target &&
        normalizeForMatch(output) === normalizeForMatch(target)
      ) {
        continue;
      }
      output = replaceIgnoringWhitespace(output, source, target);
    }

    return output;
  }

  /******************** 5) 单元格处理：保留原节点结构 ********************/
  /* 站点在「销方公司」用的是 antd 的 JS 省略组件，被省略的后半截不在可见文本里：

       <span class="ant-typography ant-typography-ellipsis" title="">
         <span>新乡美年大
           <span title="健康管理有限公司高新门诊部" aria-hidden="true">...</span>
         </span>
       </span>

     直接读 innerText 只能拿到「新乡美年大...」，文案替换表里那串全名永远匹配不上
     —— 订单页 2026-10-27 实测：全局页靠接口旁听拿到真值所以没露馅，订单页没有真值就露了。
     这里按 DOM 顺序把文本拼回来：带非空 title 的节点直接用 title 顶替（它就是被省略的那段），
     纯省略号（"..." / "…"）丢掉。 */
  function readEllipsisFullText(root) {
    const box = root.querySelector(".ant-typography-ellipsis");
    if (!box) return "";

    let out = "";

    const walk = (node) => {
      node.childNodes.forEach((child) => {
        if (child.nodeType === 3) {
          out += child.nodeValue;
          return;
        }
        if (child.nodeType !== 1) return;

        const title = (child.getAttribute("title") || "").trim();
        if (title) {
          out += title;
          return;
        }

        walk(child);
      });
    };

    walk(box);

    return normText(out.replace(/[.．·]{2,}/g, ""));
  }

  function getCellFullText(td) {
    const ellipsisText = readEllipsisFullText(td);
    if (ellipsisText) return ellipsisText;

    const titled = td.querySelector("[title]");
    if (titled && titled.getAttribute("title")) {
      const text = titled.getAttribute("title").trim();
      if (text) return text;
    }

    const ownTitle = (td.getAttribute("title") || "").trim();
    if (ownTitle) return ownTitle;

    return normText(td.innerText);
  }

  function getMeaningfulTextNodes(root) {
    const nodes = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);

    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (normText(node.nodeValue)) nodes.push(node);
    }

    return nodes;
  }

  // 只改已有文本节点的 nodeValue，不使用 innerHTML/textContent 删除 React 管理的子节点。
  function setCellTextKeepStructure(td, newText, options = {}) {
    const textNodes = getMeaningfulTextNodes(td);
    if (!textNodes.length) return false;

    textNodes[0].nodeValue = newText;
    for (let index = 1; index < textNodes.length; index += 1) {
      textNodes[index].nodeValue = "";
    }

    // keepTitle：留给「销方公司」这类由站点维护 title 真值的格子，不能覆盖。
    if (!options.keepTitle) {
      if (td.hasAttribute("title")) td.setAttribute("title", newText);
      const titled = td.querySelector("[title]");
      if (titled && titled.getAttribute("title")) {
        titled.setAttribute("title", newText);
      }
    }

    return true;
  }

  // 开票客户：不重建 DOM，只用 CSS 将原有名称和税号排成一行。
  /* ⚠️ 两段之间的「，」必须是**真实文本节点**，不能用 CSS ::after 画。
     伪元素不参与选区：框选时「公司名 → 税号」之间会留一道白缺口，
     看着就像数据丢了（其实复制出来是完整的），2026-10-27 用户反馈。
     换成真节点后，高亮是连续的一整块，选中的文字也和看到的一致。 */
  function prepareCustomerCell(td) {
    const divs = td.querySelectorAll(":scope > .ellipsis");
    if (divs.length !== 2) return;

    const name = normText(divs[0].innerText);
    const code = normText(divs[1].innerText);
    if (!name || !code) return;

    td.setAttribute("data-tm-customer", "1");
    td.setAttribute("title", `${name}，${code}`);

    // 幂等 + 不抖动：已就位就别再动 DOM（反复 remove/insert 会一直触发表格观察器）
    const prev = divs[1].previousElementSibling;
    if (!prev || !prev.classList.contains("tm-cust-sep")) {
      td.querySelectorAll(":scope > .tm-cust-sep").forEach((node) => node.remove());
      const sep = document.createElement("span");
      sep.className = "tm-cust-sep";
      sep.textContent = "，";
      divs[1].before(sep);
    }
  }

  /* ---- 虚拟列「税号」 --------------------------------------------------------
     站点把「公司名 + 税号」塞在同一个格子里（两个 .ellipsis）。要在列表上分成两列，
     只能由脚本自己补：表头补一个 th、每行末尾补一个 td。

     ⚠️ 必须追加在**末尾**，绝不能插到中间 —— 整张表的 CSS 全是按 td:nth-child(N)
        定位的，插中间会让后面每一列的下标整体错位。视觉位置交给 flex 的 order，
        所以放在 DOM 末尾完全不影响它在屏幕上的位置（实测：表头/表体两边的 order 一致即可）。 */
  const TAX_COL_ID = "taxno";

  const taxColumnVisible = () => !hiddenColumnIds.has(TAX_COL_ID);

  function updateTaxSplitMarker(tableRoot = observedTableRoot) {
    if (!tableRoot) return;
    if (taxColumnVisible()) tableRoot.setAttribute("data-tm-taxsplit", "1");
    else tableRoot.removeAttribute("data-tm-taxsplit");
  }

  function ensureTaxHeader(tableRoot = observedTableRoot) {
    const headerRow = tableRoot?.querySelector(".ant-table-header tr");
    if (!headerRow) return null;

    let th = headerRow.querySelector(":scope > th[data-tm-taxhdr]");
    if (!th) {
      th = document.createElement("th");
      th.className = "ant-table-cell";
      th.setAttribute("data-tm-taxhdr", "1");
      th.textContent = "税号";
      headerRow.appendChild(th);
    }
    return th;
  }

  // 每行的税号格：内容取「开票客户」格里的第二个 .ellipsis（站点那里放的就是税号）
  function syncTaxCell(tr, customerIdx) {
    if (!tr || customerIdx === undefined) return;

    const cell = tr.children[customerIdx];
    const parts = cell ? [...cell.querySelectorAll(":scope > .ellipsis")] : [];
    const code = parts.length === 2 ? normText(parts[1].textContent) : "";

    let td = tr.querySelector(":scope > td[data-tm-taxtd]");
    if (!td) {
      td = document.createElement("td");
      td.className = "ant-table-cell";
      td.setAttribute("data-tm-taxtd", "1");
      tr.appendChild(td);
    }

    // 变了才写：脚本自己挂着 MutationObserver，反复写同一个值会把自己叫醒
    if (td.textContent !== code) td.textContent = code;
    if (code) {
      if (td.getAttribute("title") !== code) td.setAttribute("title", code);
    } else if (td.hasAttribute("title")) {
      td.removeAttribute("title");
    }
  }

  /* 旁听到的列表行真值（客户名称 / 税号）：站点那套省略组件在数据变化时不一定重画可见文本，
     快照里拿到新值就把「开票客户」格里的两个 .ellipsis 文案同步过来（空值不覆盖，
     免得把个人票的占位符擦掉）。 */
  function setCustomerEllipsisText(node, value) {
    if (!node || typeof value !== "string" || !value.trim()) return false;
    const target = normText(value);
    if (!target || normText(node.textContent) === target) return false;
    const hadTitle = node.hasAttribute("title");
    if (node.children && node.children.length) {
      const textNodes = getMeaningfulTextNodes(node);
      if (textNodes.length) {
        textNodes[0].nodeValue = target;
        for (let index = 1; index < textNodes.length; index += 1) {
          textNodes[index].nodeValue = "";
        }
      } else {
        node.textContent = target;
      }
    } else {
      node.textContent = target;
    }
    if (hadTitle) node.setAttribute("title", target);
    return true;
  }

  function syncCustomerCellFromSnapshot(tr, customerIdx, applyCode) {
    if (!tr || customerIdx === undefined) return false;
    const snap = rowSnapshot.get(applyCode);
    if (!snap) return false;
    const cell = tr.children[customerIdx];
    if (!cell) return false;
    const parts = cell.querySelectorAll(":scope > .ellipsis");
    if (parts.length !== 2) return false;
    let touched = false;
    if (setCustomerEllipsisText(parts[0], snap.customer)) touched = true;
    if (setCustomerEllipsisText(parts[1], snap.taxNo)) touched = true;
    return touched;
  }

  // 创建人：保留两个原始 div；空姓名通过 CSS 伪元素显示“手工开票”。
  function prepareCreatorCell(td) {
    const divs = td.querySelectorAll(":scope > div");
    if (divs.length < 2) return;

    const nameDiv = divs[0];
    const timeDiv = divs[1];
    const name = normText(nameDiv.innerText);
    const time = normText(timeDiv.innerText);
    if (!time) return;

    td.setAttribute("data-tm-creator", "1");
    td.setAttribute("data-tm-creator-name", name || "手工开票");
    td.setAttribute("data-tm-creator-time", time);

    if (!name) nameDiv.setAttribute("data-tm-manual-creator", "1");
    else nameDiv.removeAttribute("data-tm-manual-creator");
  }

  function removeAmountSeparators(raw) {
    const cleaned = normText(raw).replace(/,/g, "");
    return cleaned || raw;
  }

  /* 金额格去千分位逗号。
     ⚠️ 不能走 setCellTextKeepStructure —— 它是「首节点写整串、其余文本节点清空」，
     而金额格里还挂着站点自己的「合」标签（合并开票来的记录），标签里的字会被一起
     清空，只剩一个空标签（2026-09-30 实测：21,635合 → 21635合 + 空 ant-tag）。
     这里只动数字所在的文本节点，标签内部一律不碰，结构也不重建。 */
  function cleanAmountCell(cell) {
    const rawAmount = getCellFullText(cell);
    if (removeAmountSeparators(rawAmount) === rawAmount) return;

    const tagRoot = cell.querySelector(".ant-tag");
    const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);

    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (tagRoot && tagRoot.contains(node)) continue;

      const value = node.nodeValue || "";
      if (!value.includes(",")) continue;

      node.nodeValue = value.replace(/,/g, "");
    }
  }

  /******************** 6) CSS：列重排 + 宽度 + 对齐 ********************/
  function buildCss(headerIndexMap) {
    const scope = TABLE_SELECTOR;
    let css = `
      ${scope} .ant-table-fixed,
      ${scope} .ant-table-fixed-right,
      ${scope} .ant-table-fixed-left { display: none !important; }

      ${scope} tr.ant-table-measure-row {
        display: none !important;
        height: 0 !important;
        min-height: 0 !important;
        padding: 0 !important;
        border: 0 !important;
      }

      ${scope} .ant-table-body { overflow-x: auto !important; }
      /* 滚动条（2026-12-24 修）：只藏横向，竖向（右侧）要留着 ——
         表格 body 高度固定（约 400px），行多时靠竖向滚动看后面的行；以前写的
         scrollbar-width: none 在新版 Chrome 连竖向滚动条一起藏了，两页都看不到右侧滚动条。
         现在用 ::-webkit-scrollbar 分开设：width 给竖向（细灰条），height:0 藏横向。 */
      ${scope} .ant-table-body::-webkit-scrollbar { width: 8px; height: 0 !important; }
      ${scope} .ant-table-body::-webkit-scrollbar-thumb {
        background: #c6ccd5 !important;
        border-radius: 4px;
      }
      ${scope} .ant-table-body::-webkit-scrollbar-thumb:hover { background: #a9b1bd !important; }
      ${scope} .ant-table-body::-webkit-scrollbar-track { background: transparent !important; }

      ${scope} .ant-table-header tr {
        display: flex !important;
        height: 40px;
        align-items: center;
      }

      ${scope} .ant-table-body tr:not(.ant-table-measure-row) {
        display: flex !important;
        min-height: 40px;
        height: auto;
        align-items: stretch;
      }

      ${scope} .ant-table-header th {
        box-sizing: border-box;
        position: relative;
        flex-shrink: 0;
        order: 999;
        padding: 0 12px;
        height: 40px;
        line-height: 40px;
        display: flex;
        align-items: center;
        white-space: nowrap;
        overflow: hidden;
      }

      ${scope} .ant-table-body td {
        box-sizing: border-box;
        flex-shrink: 0;
        order: 999;
        padding: 8px 12px;
        min-height: 40px;
        display: flex;
        align-items: center;
        white-space: nowrap;
        overflow: hidden;
      }

      ${scope} .ant-table-header table,
      ${scope} .ant-table-body table { min-width: max-content !important; }

      ${scope} .ant-table-cell-scrollbar { display: none !important; }
      ${scope} .ant-table-cell-fix-right,
      ${scope} .ant-table-cell-fix-left {
        position: static !important;
        left: auto !important;
        right: auto !important;
      }
      /* 固定列改成 static 后，antd 挂在 fix-right 首列上的 ::after 阴影失去定位基准 ——
         横向滚动（ant-table-ping-right）时每个 td 的 ::after 一起叠到容器左边缘，叠成一条黑竖线
         （2026-12-24 用户反馈「订单页滚动后左侧一条黑线」）。列已不固定，这个阴影没有意义 → 隐藏。 */
      ${scope} .ant-table-cell-fix-right::after,
      ${scope} .ant-table-cell-fix-left::after {
        display: none !important;
        content: none !important;
      }

      ${scope} td[data-tm-customer="1"] {
        display: block !important;
        white-space: nowrap !important;
        overflow: hidden !important;
        text-overflow: ellipsis !important;
        line-height: 24px;
      }
      ${scope} td[data-tm-customer="1"] > .ellipsis {
        display: inline !important;
        white-space: nowrap !important;
        overflow: visible !important;
        text-overflow: clip !important;
        max-width: none !important;
      }
      /* 名称与税号之间的「，」由 prepareCustomerCell 插入真节点，这里只保证它不被样式化 */
      ${scope} td[data-tm-customer="1"] > .tm-cust-sep {
        display: inline;
      }

      /* 抬头核对（2026-12-24）：抬头和订单名称对不上时，开票客户格下面多一行 11px 小字。
         ⚠️ 要和金额格一样塞进 41px 的行高：上 4 + 抬头行 15 + 间距 2 + 小字 13 + 下 3 = 37。
         ⚠️ 用低饱和琥珀色而不是红：它只是让人看一眼的提醒，不是报错。
         ⚠️ 本段在模板字符串里，注释不许出现反引号。 */
      ${scope} .ant-table-body td[data-tm-customer="1"][data-tm-title-alert="1"] {
        padding-top: 4px !important;
        padding-bottom: 3px !important;
        line-height: 15px !important;
      }
      ${scope} .ant-table-body td[data-tm-customer="1"] > .tm-title-hint {
        display: block;
        max-width: 100%;
        margin-top: 2px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        font-size: 11px;
        line-height: 13px;
        font-weight: 400;
        color: #b7791f;
        letter-spacing: 0;
      }

      ${scope} td[data-tm-creator="1"] {
        justify-content: space-between;
        gap: 12px;
      }
      ${scope} td[data-tm-creator="1"] > div:first-child {
        flex: 1 1 auto;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      ${scope} td[data-tm-creator="1"] > div:last-child {
        flex: 0 0 auto;
        margin-left: auto;
        white-space: nowrap;
        text-align: right;
      }
      ${scope} [data-tm-manual-creator="1"]::before {
        content: "手工开票";
      }

      /* 「发票金额」格：金额照旧右对齐，下面挂一行 11px 灰字（数量 × 单价）。
         ⚠️ 这格要塞进原来 41px 的行高里：底边距 5 + 金额行 15 + 小字行 13 + 下边距 2 = 35
            ⇒ 行高一点不涨（默认金额行高 21 + 小字 15 + padding 16 会撑到 54）。
         ⚠️ align-content 必须用 space-between、不能用 center：center 把两行压到一起
            （实测金额墨迹 4~22、小字 21~34，重叠 1px）；space-between 拉开到
            金额 3~21、小字 25~38，上下留白各 3px。
         ⚠️ 必须带 .ant-table-body：站点 antd 的 .ant-table-small ... > td { padding:8px }
            排在最后且特异性 (0,3,1)，只写 td[data-tm-amount] 会被它盖回 8px（实测）。
         ⚠️ 本段是模板字符串，注释里绝不能再出现反引号（会截断字符串）。 */
      ${scope} .ant-table-body td[data-tm-amount="1"] {
        flex-wrap: wrap;
        align-content: space-between;
        justify-content: flex-end;
        padding-top: 5px;
        padding-bottom: 2px;
        line-height: 15px;
      }
      ${scope} .ant-table-body td[data-tm-amount="1"] > .tm-qty-hint {
        flex: 0 0 100%;
        text-align: right;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        font-size: 11px;
        line-height: 13px;
        font-weight: 400;
        color: #97a1ae;
        font-variant-numeric: tabular-nums;
        letter-spacing: 0;
      }
      /* 缺项标红（用户 2026-11-16 口径）：明细里「单位」「数量」都写了才算正常，
         缺任意一项 —— 整张票没有明细、数量为空、有数量没单位、多行明细里有一条缺 ——
         就把这一行小字整行标红，扫一眼就知道哪几张票的明细不全。
         ⚠️ 不加下划线、不加边框：红字本身够显眼，多一笔会把算好的
            「5 + 15 + 13 + 2 = 35px」行高撑破，金额列跟着抖。 */
      ${scope} .ant-table-body td[data-tm-amount="1"] > .tm-qty-hint.is-incomplete {
        color: #ff4d4f;
      }

      ${scope} tr.tm-row-refund,
      ${scope} tr.tm-row-refund * { color: #ff4d4f !important; }

      /* 同名客户（颜色由 paintDuplicateCustomers 写在行内的 --tm-dup-line）：
         2026-10-27 用户反馈「同名分散在页面各处时，整片底色除了乱没别的用处」，
         所以不再铺整行底色，只留两处克制的小标记 ——
           ① 视觉第一列最左边一条 4px 同色竖线（规则在下面按列生成）；
           ② 客户格右上角一个 ×N 角标（这里）。
         ⚠️ 竖线用 box-shadow: inset 而不是 border-left：border 会算进
            box-sizing:border-box 的宽度里，把这一列的内容区压窄 4px，表头表体就对不齐。
         ⚠️ 角标用伪元素 + attr()：不新增 DOM 节点，也不进选区（复制出来没有它）。 */
      ${scope} .ant-table-body td[data-tm-customer="1"] {
        position: relative;
      }
      ${scope} .ant-table-body td[data-tm-customer="1"][data-tm-dup-count] {
        padding-right: 26px;
      }
      ${scope} .ant-table-body td[data-tm-customer="1"][data-tm-dup-count]::after {
        content: attr(data-tm-dup-count);
        position: absolute;
        top: 2px;
        right: 3px;
        padding: 0 5px;
        font-size: 11px;
        line-height: 15px;
        color: #fff;
        background: var(--tm-dup-line);
        border-radius: 999px;
        opacity: 0.9;
        pointer-events: none;
        user-select: none;
      }

      /* 失败行：#3945c6 的 10% 淡靛蓝底 + 常规深色字，状态列保持站点红。
         底色试过亮蓝、淡粉、淡灰、淡天蓝、深靛蓝整行——不是刺眼就是跟白表格不合，
         最后取主色的极淡版：同色系冷调，和白底协调，又能看出分区。 */
      ${scope} tr.tm-row-fail > td {
        background: #e6eaf9 !important;
        color: rgba(0, 0, 0, 0.85) !important;
      }
      ${scope} tr.tm-row-fail > td * {
        color: inherit !important;
      }
      ${scope} tr.tm-row-fail td[data-tm-status="1"],
      ${scope} tr.tm-row-fail td[data-tm-status="1"] * {
        color: #ff4d4f !important;
      }
      /* 操作列的链接别被正文色吞掉 */
      ${scope} tr.tm-row-fail .optionslist a {
        color: #1890ff !important;
      }
      ${scope} tr.tm-row-fail .optionslist a:hover {
        color: #096dd9 !important;
        text-decoration: underline;
      }
    `;

    // 同名客户的竖线只画在「视觉第一列」上，所以先找出排第一且没隐藏的那一列
    const firstVisibleColumn = COLUMN_LAYOUT.find((column) => !column.hidden);

    COLUMN_LAYOUT.forEach((column, visualIndex) => {
      const width = getColumnWidth(column);
      const alignment =
        column.align === "right"
          ? "justify-content:flex-end !important;text-align:right !important;font-variant-numeric:tabular-nums;"
          : "";
      const hide = column.hidden ? "display:none !important;" : "";

      // 虚拟列（税号）由脚本自己造，DOM 里没有固定的 nth-child 下标 —— 用属性选择器定位。
      if (column.virtual) {
        css += `
          ${scope} { --tm-c-tax: ${width}px; }
          ${scope} .ant-table-header th[data-tm-taxhdr],
          ${scope} .ant-table-body td[data-tm-taxtd] {
            order: ${visualIndex};
            width: var(--tm-c-tax);
            flex: 0 0 var(--tm-c-tax);
            max-width: var(--tm-c-tax);
            ${alignment}
            ${hide}
          }
        `;

        if (column === firstVisibleColumn) {
          css += `
            ${scope} .ant-table-body tbody tr[data-tm-dup] > td[data-tm-taxtd] {
              box-shadow: inset 4px 0 0 var(--tm-dup-line);
            }
          `;
        }

        return;
      }

      const domIndex = headerIndexMap.get(column.header);
      if (domIndex === undefined) return;

      css += `
        ${scope} { --tm-c${domIndex}: ${width}px; }
        ${scope} .ant-table-header th:nth-child(${domIndex + 1}),
        ${scope} .ant-table-body td:nth-child(${domIndex + 1}) {
          order: ${visualIndex};
          width: var(--tm-c${domIndex});
          flex: 0 0 var(--tm-c${domIndex});
          max-width: var(--tm-c${domIndex});
          ${alignment}
          ${hide}
        }
      `;

      if (column === firstVisibleColumn) {
        css += `
          ${scope} .ant-table-body tbody tr[data-tm-dup] > td:nth-child(${domIndex + 1}) {
            box-shadow: inset 4px 0 0 var(--tm-dup-line);
          }
        `;
      }
    });

    // 「税号」列开着的时候，开票客户格只显示公司名（税号已经单独一列了）；
    // 关掉时恢复成「名称，税号」挤在一格里。
    css += `
      ${scope}[data-tm-taxsplit="1"] td[data-tm-customer="1"] > .ellipsis:last-of-type,
      ${scope}[data-tm-taxsplit="1"] td[data-tm-customer="1"] > .tm-cust-sep {
        display: none !important;
      }
    `;

    // 「当前状态」格：必须放开溢出（通用 td 规则是 nowrap + overflow:hidden，会把格内一切裁掉）。
    // 站点自己的「完整文案气泡」就挂在这个格子内部 —— 异常状态时那个红色小图标上的 antd Tooltip，
    // 父节点是 div#applyCode-*。格子一裁剪，气泡就成了半截字（2026-09-22 实测：234px 的气泡
    // 被裁到 110px，文字断在中间）。
    // ⚠️ 但格内文案本身仍要裁 —— 所以裁在 span 上：气泡是 span 的兄弟节点，不受影响。
    css += `
      ${scope} td[data-tm-status="1"] {
        overflow: visible !important;
      }
      ${scope} td[data-tm-status="1"] > div {
        max-width: 100%;
        overflow: visible !important;
      }
      ${scope} td[data-tm-status="1"] > div > span {
        display: inline-block;
        max-width: 100%;
        overflow: hidden !important;
        text-overflow: ellipsis !important;
        white-space: nowrap !important;
        vertical-align: middle;
      }
      /* 站点自带的错因气泡（img 旁的 .ant-tooltip，常显、absolute 定位、宽度随文案涨）
         不再让它露脸：文案一长就横穿相邻列，短文案又会被左侧相邻格压住。
         改由脚本按鼠标位置浮一个（见 6.10）。 */
      ${scope} td[data-tm-status="1"] .ant-tooltip {
        display: none !important;
      }
    `;

    css += `
      /* 页面自带的表头竖线是 th::before（1px 淡灰），和我们那条蓝线会并排出现，
         看着就是「两根线」。这里只在可拖的列上把它关掉，由我们这条线顶上，
         视觉上永远只有一根。 */
      ${scope} .ant-table-header th.tm-has-resizer::before {
        display: none !important;
      }

      ${scope} .tm-col-resizer {
        position: absolute;
        top: 0;
        right: 0;
        width: 9px;
        height: 100%;
        cursor: col-resize;
        z-index: 6;
      }
      /* 常态就站在原来那根线的位置上：一条淡蓝竖线，不再是「灰线 + 蓝线」两根 */
      ${scope} .tm-col-resizer::after {
        content: "";
        position: absolute;
        top: 6px;
        bottom: 6px;
        right: 0;
        width: 2px;
        background: rgba(35, 127, 254, 0.22);
        border-radius: 1px;
        transition: background 0.12s ease, box-shadow 0.12s ease, width 0.12s ease;
      }
      ${scope} .tm-col-resizer:hover::after {
        width: 3px;
        background: #237ffe;
        box-shadow: 0 0 0 1px rgba(35, 127, 254, 0.35);
      }
      /* 正在拖的那一条：加粗 + 高亮光晕 */
      ${scope} .tm-col-resizer.is-active::after {
        width: 4px;
        top: 0;
        bottom: 0;
        background: #0d5fd6;
        box-shadow: 0 0 8px 2px rgba(13, 95, 214, 0.6);
      }
      body.tm-col-resizing,
      body.tm-col-resizing * {
        cursor: col-resize !important;
        user-select: none !important;
      }

      /* 「操作」列头右侧的批量下载按钮 */
      ${scope} .tm-batch-head-btn {
        margin-left: 8px;
        height: 20px;
        padding: 0 8px;
        border: 0;
        border-radius: 6px;
        background: #237ffe;
        color: #fff;
        font-size: 11px;
        font-weight: 500;
        line-height: 20px;
        letter-spacing: 0;
        cursor: pointer;
        vertical-align: middle;
        white-space: nowrap;
        transition: background .15s ease, transform .1s ease;
      }
      ${scope} .tm-batch-head-btn:hover {
        background: #1a6fe0;
        color: #fff;
      }
      ${scope} .tm-batch-head-btn:active { transform: scale(.97); }
      ${scope} .tm-batch-head-btn:focus-visible {
        outline: 2px solid #237ffe;
        outline-offset: 2px;
      }
      ${scope} .tm-batch-head-btn.is-busy {
        background: #ff4d4f;
      }
      ${scope} .tm-batch-head-btn.is-busy:hover {
        background: #d9363e;
      }

      /* 「刷新明细」（2026-11-21）：和批量下载并排，弱化成描边按钮，别两个蓝块抢眼；
         「批量预览」（2026-12-24）共用同一套描边样式 */
      ${scope} .tm-detail-refresh-btn,
      ${scope} .tm-preview-head-btn {
        margin-left: 6px;
        height: 20px;
        padding: 0 8px;
        border: 1px solid #237ffe;
        border-radius: 6px;
        background: #fff;
        color: #237ffe;
        font-size: 11px;
        font-weight: 500;
        line-height: 18px;
        letter-spacing: 0;
        cursor: pointer;
        vertical-align: middle;
        white-space: nowrap;
      }
      ${scope} .tm-detail-refresh-btn:hover,
      ${scope} .tm-preview-head-btn:hover {
        background: #f0f6ff;
        color: #1a6fe0;
      }
      ${scope} .tm-detail-refresh-btn.is-busy,
      ${scope} .tm-preview-head-btn.is-busy {
        border-color: #ff4d4f;
        color: #ff4d4f;
        background: #fff;
      }
    `;

    return css;
  }

  function applyOrUpdateStyle(
    headerSignature = getHeaderSignature(observedTableRoot)
  ) {
    if (!observedTableRoot) return;
    markTableRoot(observedTableRoot);

    if (!styleEl) {
      styleEl = document.createElement("style");
      styleEl.id = "tm-antd-style";
      document.head.appendChild(styleEl);
    }

    styleEl.textContent = buildCss(getHeaderIndexMap(observedTableRoot));
    lastHeaderSignature = headerSignature;
    updateTaxSplitMarker(observedTableRoot);
    ensureTaxHeader(observedTableRoot);
    ensureColumnResizers();
    ensureBatchHeadButton();
    updateUiLabel();
  }

  function removeStyle() {
    const node = document.getElementById("tm-antd-style");
    if (node) node.remove();
    styleEl = null;
    lastHeaderSignature = "";
  }

  /******************** 7) 行处理 ********************/
  // 销方公司格的「真值指纹」：站点在数据变化时会更新这一格的 title（含内层 span 的 title），
  // 但不会重画可见文本 —— 把它纳入签名，title 一变就重算简称。
  function sellerSourceSignature(tr, sellerIdx) {
    if (sellerIdx === undefined) return "";
    const cell = tr.children[sellerIdx];
    if (!cell) return "";

    const parts = [cell.getAttribute("title") || ""];
    cell.querySelectorAll("[title]").forEach((node) => {
      parts.push(node.getAttribute("title") || "");
    });

    return parts.join("~");
  }

  function signatureForRow(tr, statusIdx, amountIdx, sellerIdx, sellerTruthValue) {
    const statusReady = statusIdx !== undefined ? "S1" : "S0";
    const amountReady = amountIdx !== undefined ? "A1" : "A0";
    return `${tr.innerText || ""}|${statusReady}|${amountReady}|${sellerSourceSignature(
      tr,
      sellerIdx
    )}|${sellerTruthValue || ""}`;
  }

  function processRow(tr, columnIndexes) {
    if (!tr || tr.classList.contains("ant-table-measure-row")) return;

    const statusIdx = columnIndexes.get("当前状态");
    const amountIdx = columnIndexes.get("发票金额");
    const sellerIdx = columnIndexes.get("销方公司");
    const applyCode = getApplyCode(tr, statusIdx);
    const sellerTruthValue = sellerTruth.get(applyCode) || "";
    const signature = signatureForRow(
      tr,
      statusIdx,
      amountIdx,
      sellerIdx,
      sellerTruthValue
    );
    if (rowSig.get(tr) === signature) return;
    rowSig.set(tr, signature);

    const cells = [...tr.children];
    const customerIdx = columnIndexes.get("开票客户");
    const creatorIdx = columnIndexes.get("创建人");

    if (
      customerIdx !== undefined &&
      cells[customerIdx] &&
      !cells[customerIdx].querySelector("a,button")
    ) {
      syncCustomerCellFromSnapshot(tr, customerIdx, applyCode);
      prepareCustomerCell(cells[customerIdx]);
      syncTaxCell(tr, customerIdx);
    }

    if (
      creatorIdx !== undefined &&
      cells[creatorIdx] &&
      !cells[creatorIdx].querySelector("a,button")
    ) {
      prepareCreatorCell(cells[creatorIdx]);
    }

    // 跳过操作链接和按钮，避免破坏操作列。
    for (let index = 0; index < cells.length; index += 1) {
      const cell = cells[index];
      if (!cell || cell.querySelector("a,button")) continue;

      // 金额格不参与文案替换：它下面挂着明细小字，替换会「首节点写整串、其余文本清空」，
      // 把小字一起抹掉（金额本身也不需要替换，只去千分位逗号）。
      if (index === amountIdx) continue;

      const rawFull = getCellFullText(cell);
      if (!rawFull) continue;

      const replaced = safeReplaceText(rawFull);

      if (index === sellerIdx) {
        // 销方公司格：
        // ① 首选旁听到的接口真值（最可靠，站点不重画那一格也拦不住我们）；
        // ② 没有真值时才退而求其次，且必须「替换真的生效」才写。
        // ⚠️ 不能拿 DOM 读回来的值当比较基准 —— 站点那套自绘截断组件的读值可能只是片段，
        //    会造成反复写入把格子写爆（2026-09-21 实测踩到过）。
        const truth = sellerTruth.get(applyCode) || "";
        const source = truth || rawFull;
        const target = safeReplaceText(source);

        const shouldWrite = truth
          ? normText(cell.innerText) !== normText(target)
          : target !== rawFull;

        if (shouldWrite) {
          setCellTextKeepStructure(cell, target, { keepTitle: true });
        }

        continue;
      }

      if (replaced !== rawFull) setCellTextKeepStructure(cell, replaced);
    }

    // 「来源」格：点一下直接打开这张发票对应的 SOA 订单（自动取最新快照版本）
    const sourceIdx = columnIndexes.get("来源");
    if (sourceIdx !== undefined && cells[sourceIdx]) {
      ensureSourceOrderLink(cells[sourceIdx], tr);
    }

    if (
      amountIdx !== undefined &&
      cells[amountIdx] &&
      !cells[amountIdx].querySelector("a,button")
    ) {
      cleanAmountCell(cells[amountIdx]);
      ensureDetailHint(tr, amountIdx);
    }

    // 抬头核对（2026-12-24）：抬头 ≠ 订单名称时在开票客户格下面挂一行小字
    if (customerIdx !== undefined && cells[customerIdx]) {
      ensureTitleHint(tr, customerIdx, applyCode);
    }

    if (statusIdx === undefined || !cells[statusIdx]) return;

    // 给状态格打标记：上面那套「放开溢出、让站点气泡不被裁」的 CSS 靠它定位
    cells[statusIdx].setAttribute("data-tm-status", "1");
    // 错因不再用站点那块常显气泡，改由 6.10 的浮层按鼠标位置显示
    bindStatusTip(cells[statusIdx]);

    tr.classList.remove("tm-row-fail", "tm-row-refund");
    const statusText = normText(cells[statusIdx].innerText);

    if (statusText.includes("失败")) {
      tr.classList.add("tm-row-fail");
    } else if (
      statusText.includes("已退") ||
      statusText.includes("红冲") ||
      statusText.includes("作废")
    ) {
      tr.classList.add("tm-row-refund");
    }
  }

  /******************** 6.6) 相同开票客户：同色分组 ********************/
  /* 当前页里如果有多张发票的「开票客户」完全一致（名称 + 税号），给它们同一个底色，
     方便一眼看出这家客户被拆成了几张票 / 有没有重复开。
     只给**重复组**上色，只出现一次的客户保持白底，免得整张表花掉。
     颜色按「首次出现的顺序」分配，所以同一组在两次刷新里颜色不会变。 */
  /* 调色板换成「线条色」：现在只在行首画一条 4px 竖线 + 一个 ×N 角标，
     原来那套极浅的底色当线条画出来等于没画。10 个是为了让一页 7、8 组重复客户不撞色。 */
  const DUP_PALETTE = [
    "#faad14", // 橙
    "#4c9aff", // 蓝
    "#52c41a", // 绿
    "#9254de", // 紫
    "#eb2f96", // 粉
    "#13c2c2", // 青
    "#d4b106", // 黄
    "#8c7c66", // 卡其
    "#597ef7", // 靛
    "#f2674f", // 砖
  ];

  function hashString(value) {
    let hash = 0;
    for (let index = 0; index < value.length; index += 1) {
      hash = (hash * 31 + value.charCodeAt(index)) | 0;
    }
    return Math.abs(hash);
  }

  /* 配色 key 的唯一来源：名称 + 税号。表格的 readCustomerKey 和批量下载清单
     都必须走这里，否则两边哈希的输入不一样，同一个客户会算出两个颜色
     —— 2026-10-27 用户要求「清单里的颜色逻辑跟列表一样」，就是为了能跨视图对上。 */
  function customerColorKey(name, code) {
    const safeName = normText(name || "");
    const safeCode = normText(code || "");
    if (safeName && safeCode) return safeName + "，" + safeCode;
    return safeName || safeCode;
  }

  /* 同名客户配色的唯一分配点（表格竖线 × N 角标 / 批量清单色条都调它）：
       ① 色号 = key 的哈希，不按出现顺序取号 ⇒ 同一个客户换页、刷新、
          在列表和清单之间切换，都是同一个颜色；
       ② 一屏里两组撞到同一格就顺延一格，避免看着像一家；
       ③ 只出现 1 次的不上色（没有区分需求）。
     返回 Map<key, { color, count }>。 */
  function buildCustomerColorMarks(keys) {
    const counts = new Map();

    keys.forEach((key) => {
      if (!key) return;
      counts.set(key, (counts.get(key) || 0) + 1);
    });

    const marks = new Map();
    const usedSlots = new Set();

    // 先按 key 排序再分配：同一屏里行序变了（翻页、重新打开面板），
    // 撞色顺延的结果也不会跟着飘
    [...counts.keys()]
      .filter((key) => counts.get(key) >= 2)
      .sort()
      .forEach((key) => {
        let slot = hashString(key) % DUP_PALETTE.length;
        for (
          let guard = 0;
          usedSlots.has(slot) && guard < DUP_PALETTE.length;
          guard += 1
        ) {
          slot = (slot + 1) % DUP_PALETTE.length;
        }
        usedSlots.add(slot);

        marks.set(key, { color: DUP_PALETTE[slot], count: counts.get(key) });
      });

    return marks;
  }

  function readCustomerKey(cell) {
    if (!cell) return "";
    const parts = [...cell.querySelectorAll(":scope > .ellipsis")];
    if (parts.length === 2) {
      // 用 textContent 不用 innerText：这里每趟都要跑 50 行，innerText 会强制同步布局
      const name = normText(parts[0].textContent);
      const code = normText(parts[1].textContent);
      // 只要名字在就用 customerColorKey：税号为空时（「个人」「聂俊霞」这类）
      // 两边都必须退化成「只有名字」，否则表格用整格文本、批量清单用名字，
      // 同一个客户会分成两个 key，清单里就查不到表格算出的颜色。
      if (name) return customerColorKey(name, code);
    }
    return normText(cell.textContent);
  }

  /* 同名客户只做两件事：行首 4px 同色竖线 + 客户格右上角 ×N（这组一共几张）。
     颜色按客户名哈希定，同一个客户换页、刷新都是同一个颜色，翻页也能对上；
     一页里万一两组撞到同一个色号，后面的顺延一格，避免看着像一组。 */
  function paintDuplicateCustomers(tableRoot = observedTableRoot) {
    if (!tableRoot || !enabled) return;

    const customerIdx = getHeaderIndexMap(tableRoot).get("开票客户");
    if (customerIdx === undefined) return;

    const rows = getBodyRows(tableRoot);

    // 分配逻辑统一在 buildCustomerColorMarks 里（批量下载清单用的是同一个函数），
    // 同一个客户在这里的竖线和在清单里的色条保证是同一个色号
    const marks = new Map();
    buildCustomerColorMarks(
      rows.map((tr) => readCustomerKey(tr.children[customerIdx]))
    ).forEach((mark, key) => {
      marks.set(key, { line: mark.color, count: "×" + mark.count });
    });

    rows.forEach((tr) => {
      const key = readCustomerKey(tr.children[customerIdx]);
      const mark = marks.get(key);
      const cell = tr.children[customerIdx];

      if (!mark) {
        if (tr.hasAttribute("data-tm-dup")) {
          tr.removeAttribute("data-tm-dup");
          tr.style.removeProperty("--tm-dup-line");
        }
        if (cell) cell.removeAttribute("data-tm-dup-count");
        return;
      }

      if (tr.style.getPropertyValue("--tm-dup-line") !== mark.line) {
        tr.setAttribute("data-tm-dup", "1");
        tr.style.setProperty("--tm-dup-line", mark.line);
      }
      if (cell && cell.getAttribute("data-tm-dup-count") !== mark.count) {
        cell.setAttribute("data-tm-dup-count", mark.count);
      }
    });
  }

  function processRowsIncremental(tableRoot = observedTableRoot) {
    if (!tableRoot) return;

    const columnIndexes = getHeaderIndexMap(tableRoot);
    getBodyRows(tableRoot).forEach((tr) => processRow(tr, columnIndexes));
    paintDuplicateCustomers(tableRoot);
  }

  /******************** 7.5) 设置面板：文案替换 + 列宽 ********************/
  const SETTINGS_PANEL_ID = "tm-invoice-settings-panel";

  function closeSettingsPanel() {
    const panel = document.getElementById(SETTINGS_PANEL_ID);
    if (!panel || panel.style.display === "none") return;
    /* 先撤 is-shown 让遮罩和卡片淡出，display 等动画收尾再关。
       动画期间再点开是允许的（openSettingsPanel 会 clearTimeout）—— §3 不打锁输入。 */
    panel.classList.remove("is-shown");
    clearTimeout(panel.__tmHideTimer);
    panel.__tmHideTimer = setTimeout(() => {
      panel.style.display = "none";
    }, 200);
  }

  function createSettingsRow(source, target) {
    const row = document.createElement("div");
    row.className = "tm-set-row";

    const from = document.createElement("input");
    from.className = "tm-set-input tm-set-from";
    from.type = "text";
    from.placeholder = "原文（页面上的文字）";
    from.value = source || "";

    const arrow = document.createElement("span");
    arrow.className = "tm-set-arrow";
    arrow.textContent = "→";

    const to = document.createElement("input");
    to.className = "tm-set-input tm-set-to";
    to.type = "text";
    to.placeholder = "改成什么（留空 = 不显示）";
    to.value = target || "";

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "tm-set-remove";
    remove.textContent = "×";
    remove.title = "删除这一条";
    remove.addEventListener("click", () => row.remove());

    row.append(from, arrow, to, remove);
    return row;
  }

  /* 设置面板「销方公司」一条：完整抬头 / 税号 + 显示名称 / 默认备注 */
  function createSellerSettingRow(profile) {
    const data = profile || {};
    const row = document.createElement("div");
    row.className = "tm-set-seller";

    const head = document.createElement("div");
    head.className = "tm-set-seller-head";

    const name = document.createElement("span");
    name.className = "tm-set-seller-name";

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "tm-set-remove";
    remove.textContent = "×";
    remove.title = "删除这家销方公司";
    remove.addEventListener("click", () => row.remove());

    head.append(name, remove);

    const makeField = (labelText, inputEl) => {
      const label = document.createElement("label");
      label.className = "tm-set-field";
      const caption = document.createElement("span");
      caption.className = "tm-set-field-label";
      caption.textContent = labelText;
      label.append(caption, inputEl);
      return label;
    };

    const titleInput = document.createElement("input");
    titleInput.type = "text";
    titleInput.className = "tm-set-input tm-seller-title";
    titleInput.placeholder = "完整抬头，例：新乡美年大健康管理有限公司高新门诊部";
    titleInput.value = data.title || "";

    const taxInput = document.createElement("input");
    taxInput.type = "text";
    taxInput.className = "tm-set-input tm-seller-tax";
    taxInput.placeholder = "统一社会信用代码 / 纳税人识别号";
    taxInput.value = data.taxNo || "";

    const displayInput = document.createElement("input");
    displayInput.type = "text";
    displayInput.className = "tm-set-input tm-seller-display";
    displayInput.placeholder = "列表里的简称，留空 = 显示完整抬头";
    displayInput.value = data.displayName || "";

    const remarkInput = document.createElement("textarea");
    remarkInput.className = "tm-set-textarea tm-seller-remark";
    remarkInput.rows = 3;
    remarkInput.placeholder =
      "发票预览备注栏固定带出的销方地址/电话/开户行/账号（可留空）";
    remarkInput.value = data.remark || "";

    const pair = document.createElement("div");
    pair.className = "tm-set-field-row";
    pair.append(
      makeField("税号", taxInput),
      makeField("显示名称", displayInput)
    );

    const syncName = () => {
      name.textContent = titleInput.value.trim() || "新销方公司";
    };
    titleInput.addEventListener("input", syncName);
    syncName();

    row.append(
      head,
      makeField("完整抬头", titleInput),
      pair,
      makeField("默认备注", remarkInput)
    );
    return row;
  }

  // 设置面板里「列」那一行：拖拽手柄 + 勾选框 + 列名
  /* 2026-10-28 红领巾要求「排序模块可以手动拖拽调整位置，不要箭头」⇒
     去掉了 ↑↓ 两个按钮，改成按住左侧手柄拖动整行（HTML5 拖放，colBox 上统一处理）。 */
  function createColumnSettingRow(id) {
    const def = COLUMN_DEF_BY_ID.get(id);
    if (!def) return null;

    const row = document.createElement("div");
    row.className = "tm-set-col";
    row.dataset.id = id;

    const handle = document.createElement("span");
    handle.className = "tm-set-drag";
    handle.textContent = "⋮⋮";
    handle.title = "按住拖动，调整这一列的位置";
    handle.setAttribute("aria-hidden", "true");
    // 拖动逻辑统一由 colBox 管（__tmStartColumnDrag）：只有按住手柄才开始，
    // 在勾选框 / 列名上按住是正常点击，不会把行拖走。
    handle.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      const host = row.parentElement;
      if (!host || typeof host.__tmStartColumnDrag !== "function") return;
      event.preventDefault();
      host.__tmStartColumnDrag(row, event);
    });

    const label = document.createElement("label");

    const box = document.createElement("input");
    box.type = "checkbox";
    box.className = "tm-set-col-check";
    box.checked = !hiddenColumnIds.has(id);

    const name = document.createElement("span");
    name.className = "tm-set-col-name";
    name.textContent = def.header;

    label.append(box, name);

    if (def.virtual) {
      const tag = document.createElement("span");
      tag.className = "tm-set-col-tag";
      tag.textContent = "新增列";
      label.appendChild(tag);
    }

    const sync = () => row.classList.toggle("is-off", !box.checked);
    box.addEventListener("change", sync);
    sync();

    row.append(handle, label);
    return row;
  }

  function ensureSettingsPanel() {
    let panel = document.getElementById(SETTINGS_PANEL_ID);
    if (panel) return panel;

    const style = document.createElement("style");
    style.id = SETTINGS_PANEL_ID + "-style";
    style.textContent = `
      ${TM_TOKENS}
      #${SETTINGS_PANEL_ID} {
        position: fixed; inset: 0; z-index: 2147483000; display: none;
        background: var(--tm-scrim);
        font: var(--tm-fs-md)/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif;
        color: var(--tm-text-1);
        opacity: 0;
        transition: opacity var(--tm-dur) var(--tm-ease);
      }
      #${SETTINGS_PANEL_ID}.is-shown { opacity: 1; }
      #${SETTINGS_PANEL_ID} * { box-sizing: border-box; }
      /* ⚠️ 这块上的 transform 是拖列排序的「包含块」——position:fixed 的后代以它为准，
         不能为了动画把它去掉；进场只是把 scale 从 .985 放到 1，translate 始终在。 */
      #${SETTINGS_PANEL_ID} .tm-set-box {
        position: absolute; left: 50%; top: 50%;
        transform: translate(-50%, -50%) scale(.985);
        width: 580px; max-width: 92vw; max-height: 86vh;
        display: flex; flex-direction: column;
        background: #fff; border-radius: var(--tm-r-panel);
        box-shadow: var(--tm-shadow-panel);
        opacity: 0;
        transition: opacity var(--tm-dur) var(--tm-ease),
                    transform var(--tm-dur) var(--tm-ease);
      }
      #${SETTINGS_PANEL_ID}.is-shown .tm-set-box {
        transform: translate(-50%, -50%) scale(1);
        opacity: 1;
      }
      @media (prefers-reduced-motion: reduce) {
        #${SETTINGS_PANEL_ID} .tm-set-box,
        #${SETTINGS_PANEL_ID}.is-shown .tm-set-box {
          transform: translate(-50%, -50%);
          transition: opacity var(--tm-dur) linear;
        }
      }
      #${SETTINGS_PANEL_ID} .tm-set-head {
        display: flex; align-items: center; justify-content: space-between;
        padding: 14px 18px; border-bottom: 1px solid var(--tm-line);
        font-size: var(--tm-fs-lg); font-weight: 600; line-height: 1.3;
        letter-spacing: -.01em;
      }
      #${SETTINGS_PANEL_ID} .tm-set-close {
        display: inline-flex; align-items: center; justify-content: center;
        width: 28px; height: 28px; margin-right: -4px; padding: 0;
        border: 0; background: none; border-radius: var(--tm-r-ctl);
        cursor: pointer; color: var(--tm-text-3); font-family: inherit; font-size: 18px; line-height: 1;
        transition: color var(--tm-dur) var(--tm-ease), background var(--tm-dur) var(--tm-ease);
      }
      #${SETTINGS_PANEL_ID} .tm-set-close:hover { color: #d93a3a; background: #fff1f0; }
      #${SETTINGS_PANEL_ID} .tm-set-body { padding: 16px 18px 18px; overflow: auto; }
      #${SETTINGS_PANEL_ID} h4 { margin: 0 0 4px; font-size: var(--tm-fs-md); font-weight: 600; }
      #${SETTINGS_PANEL_ID} .tm-set-tip {
        margin: 0 0 10px; color: var(--tm-text-3);
        font-size: var(--tm-fs-sm); line-height: 1.6;
      }
      #${SETTINGS_PANEL_ID} .tm-set-section + .tm-set-section {
        margin-top: 18px; padding-top: 16px; border-top: 1px solid var(--tm-line);
      }
      #${SETTINGS_PANEL_ID} .tm-set-rows { display: flex; flex-direction: column; gap: 6px; margin-bottom: 10px; }
      #${SETTINGS_PANEL_ID} .tm-set-row { display: flex; align-items: center; gap: 8px; }
      #${SETTINGS_PANEL_ID} .tm-set-input {
        flex: 1 1 0; min-width: 0; height: 32px; padding: 0 10px;
        border: 1px solid var(--tm-line-2); border-radius: var(--tm-r-ctl);
        font-size: var(--tm-fs-md); color: var(--tm-text-1); background: #fff;
        transition: border-color var(--tm-dur) var(--tm-ease),
                    box-shadow var(--tm-dur) var(--tm-ease);
      }
      #${SETTINGS_PANEL_ID} .tm-set-input:focus {
        outline: none; border-color: var(--tm-blue); box-shadow: 0 0 0 3px rgba(35,127,254,.14);
      }
      #${SETTINGS_PANEL_ID} .tm-set-arrow { color: #b9c0cb; flex: 0 0 auto; }
      #${SETTINGS_PANEL_ID} .tm-set-remove {
        flex: 0 0 auto; width: 28px; height: 28px; border: none; border-radius: var(--tm-r-ctl);
        background: #f5f6f8; color: var(--tm-text-3); font-size: 15px; line-height: 1; cursor: pointer;
        transition: background var(--tm-dur) var(--tm-ease), color var(--tm-dur) var(--tm-ease);
      }
      #${SETTINGS_PANEL_ID} .tm-set-remove:hover { background: #fff1f0; color: #d93a3a; }
      #${SETTINGS_PANEL_ID} .tm-set-add,
      #${SETTINGS_PANEL_ID} .tm-set-reset {
        height: 32px; padding: 0 12px; border: 1px dashed var(--tm-line-2); border-radius: var(--tm-r-ctl);
        background: #fafbfc; color: var(--tm-text-2); font-size: var(--tm-fs-sm); cursor: pointer;
        transition: border-color var(--tm-dur) var(--tm-ease), color var(--tm-dur) var(--tm-ease),
                    background var(--tm-dur) var(--tm-ease);
      }
      #${SETTINGS_PANEL_ID} .tm-set-add:hover { border-color: var(--tm-blue); color: var(--tm-blue); background: var(--tm-blue-weak); }
      #${SETTINGS_PANEL_ID} .tm-set-reset:hover { border-color: #d93a3a; color: #d93a3a; background: #fff8f7; }
      #${SETTINGS_PANEL_ID} .tm-set-foot {
        display: flex; align-items: center; gap: 8px;
        padding: 12px 18px; border-top: 1px solid var(--tm-line);
      }
      #${SETTINGS_PANEL_ID} .tm-set-msg { flex: 1 1 auto; font-size: var(--tm-fs-sm); color: #138a4a; }
      #${SETTINGS_PANEL_ID} .tm-set-btn {
        height: 32px; padding: 0 16px; border-radius: var(--tm-r-ctl);
        border: 1px solid var(--tm-line-2);
        background: #fff; color: var(--tm-text-1); font-size: var(--tm-fs-md); cursor: pointer;
        transition: border-color var(--tm-dur) var(--tm-ease), color var(--tm-dur) var(--tm-ease),
                    background var(--tm-dur) var(--tm-ease), transform 100ms var(--tm-ease);
      }
      #${SETTINGS_PANEL_ID} .tm-set-btn:hover { border-color: var(--tm-blue); color: var(--tm-blue); }
      #${SETTINGS_PANEL_ID} .tm-set-btn.primary {
        background: var(--tm-blue); border-color: var(--tm-blue); color: #fff;
      }
      #${SETTINGS_PANEL_ID} .tm-set-btn.primary:hover { background: var(--tm-blue-dark); border-color: var(--tm-blue-dark); color: #fff; }

      /* 按下反馈：要在「按下」这一帧就出现，不能等 click（§1 Response） */
      #${SETTINGS_PANEL_ID} button:active { transform: scale(.97); }
      /* 键盘可达：以前全文件只有 input:focus 一条焦点样式，Tab 走进去看不见焦点 */
      #${SETTINGS_PANEL_ID} button:focus-visible {
        outline: 2px solid var(--tm-blue); outline-offset: 2px;
      }
      @media (prefers-reduced-motion: reduce) {
        #${SETTINGS_PANEL_ID} button:active { transform: none; }
      }

      /* 销方公司配置：每条 = 完整抬头 / 税号 + 显示名称 / 默认备注 */
      #${SETTINGS_PANEL_ID} .tm-set-sellers {
        display: flex; flex-direction: column; gap: 10px; margin-bottom: 10px;
      }
      #${SETTINGS_PANEL_ID} .tm-set-seller {
        display: flex; flex-direction: column; gap: 8px;
        padding: 10px 12px 12px; border: 1px solid var(--tm-line);
        border-radius: var(--tm-r-ctl); background: #fcfcfd;
      }
      #${SETTINGS_PANEL_ID} .tm-set-seller-head {
        display: flex; align-items: center; justify-content: space-between; gap: 8px;
      }
      #${SETTINGS_PANEL_ID} .tm-set-seller-name {
        min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
        font-size: var(--tm-fs-sm); font-weight: 600; color: var(--tm-text-2);
      }
      #${SETTINGS_PANEL_ID} .tm-set-field {
        display: flex; flex-direction: column; gap: 4px; min-width: 0;
      }
      #${SETTINGS_PANEL_ID} .tm-set-field-label {
        font-size: var(--tm-fs-xs); color: var(--tm-text-3); line-height: 1.4;
      }
      #${SETTINGS_PANEL_ID} .tm-set-field-row {
        display: grid; grid-template-columns: 1fr 1fr; gap: 8px;
      }
      #${SETTINGS_PANEL_ID} .tm-set-seller .tm-set-input {
        width: 100%; flex: 0 0 auto; height: 32px; font-size: var(--tm-fs-sm);
      }
      #${SETTINGS_PANEL_ID} .tm-set-textarea {
        width: 100%; min-height: 62px; padding: 8px 10px; resize: vertical;
        border: 1px solid var(--tm-line-2); border-radius: var(--tm-r-ctl);
        font: inherit; font-size: var(--tm-fs-sm); line-height: 1.6;
        color: var(--tm-text-1); background: #fff;
        transition: border-color var(--tm-dur) var(--tm-ease),
                    box-shadow var(--tm-dur) var(--tm-ease);
      }
      #${SETTINGS_PANEL_ID} .tm-set-textarea:focus {
        outline: none; border-color: var(--tm-blue);
        box-shadow: 0 0 0 3px rgba(35,127,254,.14);
      }

      /* 列设置：一行 = 拖拽手柄 + 勾选框 + 列名 */
      #${SETTINGS_PANEL_ID} .tm-set-cols {
        display: flex; flex-direction: column; gap: 4px; margin-bottom: 8px;
      }
      #${SETTINGS_PANEL_ID} .tm-set-col {
        display: flex; align-items: center; gap: 8px;
        padding: 5px 6px; border: 1px solid var(--tm-line); border-radius: var(--tm-r-ctl);
        background: #fcfcfd;
      }
      #${SETTINGS_PANEL_ID} .tm-set-col.is-off { opacity: .45; }
      /* 被按住拖起来的那一行：整行浮在指针下面（position:fixed 由 JS 现算） */
      #${SETTINGS_PANEL_ID} .tm-set-col.is-dragging {
        background: #fff; border-color: var(--tm-blue); opacity: .97;
        box-shadow: var(--tm-shadow-card);
        pointer-events: none;
      }
      /* 空槽：被拖行走开后原位留一个虚框，其余行就是平滑地往这个槽里退 */
      #${SETTINGS_PANEL_ID} .tm-set-placeholder {
        flex: 0 0 auto; border: 1px dashed var(--tm-blue-line); border-radius: var(--tm-r-ctl);
        background: var(--tm-blue-weak);
      }
      #${SETTINGS_PANEL_ID} .tm-set-cols.is-arranging { cursor: grabbing; }
      #${SETTINGS_PANEL_ID} .tm-set-cols.is-arranging * { cursor: grabbing !important; }
      #${SETTINGS_PANEL_ID} .tm-set-col label {
        flex: 1 1 auto; display: flex; align-items: center; gap: 7px;
        cursor: pointer; min-width: 0;
      }
      #${SETTINGS_PANEL_ID} .tm-set-col input { margin: 0; cursor: pointer; }
      #${SETTINGS_PANEL_ID} .tm-set-col-name {
        overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
      }
      #${SETTINGS_PANEL_ID} .tm-set-col-tag {
        flex: 0 0 auto; padding: 0 6px; border-radius: var(--tm-r-pill); font-size: var(--tm-fs-xs);
        color: var(--tm-blue); background: var(--tm-blue-weak);
      }
      #${SETTINGS_PANEL_ID} .tm-set-drag {
        flex: 0 0 auto; width: 14px; text-align: center; cursor: grab;
        color: #c8ccd4; font-size: var(--tm-fs-md); line-height: 1; letter-spacing: -2px;
        user-select: none;
        /* 手柄上不要有浏览器自己的滚动/长按手势，否则手机上拖不动 */
        touch-action: none;
      }
      #${SETTINGS_PANEL_ID} .tm-set-col:hover .tm-set-drag { color: #7a8797; }
      #${SETTINGS_PANEL_ID} .tm-set-drag:active { cursor: grabbing; }
    `;
    document.head.appendChild(style);

    panel = document.createElement("div");
    panel.id = SETTINGS_PANEL_ID;

    const box = document.createElement("div");
    box.className = "tm-set-box";

    const head = document.createElement("div");
    head.className = "tm-set-head";
    const title = document.createElement("span");
    title.textContent = SCRIPT_VERSION ? `发票工具设置 · v${SCRIPT_VERSION}` : "发票工具设置";
    const close = document.createElement("button");
    close.type = "button";
    close.className = "tm-set-close";
    close.textContent = "×";
    close.title = "关闭（Esc）";
    close.setAttribute("aria-label", "关闭设置");
    close.addEventListener("click", closeSettingsPanel);
    head.append(title, close);

    const body = document.createElement("div");
    body.className = "tm-set-body";

    // ① 销方公司（放最上方）：完整抬头 / 税号 / 显示名称 / 默认备注
    const sellerSection = document.createElement("div");
    sellerSection.className = "tm-set-section";

    const sellerTitle = document.createElement("h4");
    sellerTitle.textContent = "销方公司";
    const sellerTip = document.createElement("p");
    sellerTip.className = "tm-set-tip";
    sellerTip.textContent =
      "完整抬头 = 发票票面上的销方全称（也用来匹配列表里这一格）；税号显示在发票预览的「销售方信息」；" +
      "显示名称 = 列表「销方公司」列里显示的简称（留空就原样显示完整抬头）；" +
      "默认备注 = 发票预览备注栏固定带出的地址/电话/开户行/账号。改完点保存会刷新页面。";

    const sellerBox = document.createElement("div");
    sellerBox.className = "tm-set-sellers";

    const addSellerBtn = document.createElement("button");
    addSellerBtn.type = "button";
    addSellerBtn.className = "tm-set-add";
    addSellerBtn.textContent = "+ 添加销方公司";
    addSellerBtn.addEventListener("click", () => {
      const row = createSellerSettingRow({});
      sellerBox.appendChild(row);
      row.querySelector(".tm-seller-title").focus();
      const bodyEl = panel.querySelector(".tm-set-body");
      if (bodyEl) bodyEl.scrollTop = bodyEl.scrollHeight;
    });

    const resetSellerBtn = document.createElement("button");
    resetSellerBtn.type = "button";
    resetSellerBtn.className = "tm-set-reset";
    resetSellerBtn.textContent = "恢复默认销方资料";
    resetSellerBtn.addEventListener("click", () => {
      sellerBox.textContent = "";
      DEFAULT_SELLERS.forEach((profile) => {
        sellerBox.appendChild(createSellerSettingRow(profile));
      });
      panel.querySelector(".tm-set-msg").textContent =
        "已填入默认销方资料，点「保存并刷新」才生效";
    });

    const sellerActions = document.createElement("div");
    sellerActions.style.display = "flex";
    sellerActions.style.gap = "8px";
    sellerActions.append(addSellerBtn, resetSellerBtn);
    sellerSection.append(sellerTitle, sellerTip, sellerBox, sellerActions);

    // ② 文案替换（普通，不含销方公司）
    const replaceSection = document.createElement("div");
    replaceSection.className = "tm-set-section";

    const replaceTitle = document.createElement("h4");
    replaceTitle.textContent = "文案替换";
    const replaceTip = document.createElement("p");
    replaceTip.className = "tm-set-tip";
    replaceTip.textContent =
      "左边填页面原本的文字，右边填你希望看到的；只替换表格单元格里的文字。改完点保存会刷新页面。";

    const rowsBox = document.createElement("div");
    rowsBox.className = "tm-set-rows";

    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "tm-set-add";
    addBtn.textContent = "+ 添加一行";
    addBtn.addEventListener("click", () => {
      const row = createSettingsRow("", "");
      rowsBox.appendChild(row);
      row.querySelector(".tm-set-from").focus();
      const bodyEl = panel.querySelector(".tm-set-body");
      if (bodyEl) bodyEl.scrollTop = bodyEl.scrollHeight;
    });

    const resetTextBtn = document.createElement("button");
    resetTextBtn.type = "button";
    resetTextBtn.className = "tm-set-reset";
    resetTextBtn.textContent = "恢复默认文案";
    resetTextBtn.addEventListener("click", () => {
      // 只把默认表填回输入框，点保存才真正写进去（留个反悔的余地）
      rowsBox.textContent = "";
      Object.entries(DEFAULT_TEXT_REPLACE).forEach(([source, target]) => {
        rowsBox.appendChild(createSettingsRow(source, target));
      });
      panel.querySelector(".tm-set-msg").textContent =
        "已填入默认文案，点「保存并刷新」才生效";
    });

    const replaceActions = document.createElement("div");
    replaceActions.style.display = "flex";
    replaceActions.style.gap = "8px";
    replaceActions.append(addBtn, resetTextBtn);

    replaceSection.append(replaceTitle, replaceTip, rowsBox, replaceActions);

    // ②.5 抬头核对（2026-12-24）：抬头 ≠ 订单名称时的小字提醒 + 聚合单关键词
    const titleSection = document.createElement("div");
    titleSection.className = "tm-set-section";

    const titleHead = document.createElement("h4");
    titleHead.textContent = "抬头核对提醒";
    const titleRuleTip = document.createElement("p");
    titleRuleTip.className = "tm-set-tip";
    titleRuleTip.textContent =
      "列表里「开票客户（抬头）」和这张发票对应订单的「订单名称」对不上时，会在开票客户下面挂一行琥珀色小字（显示订单名称，鼠标停上去看全称）。" +
      "订单名称里带下面任一关键词的行算聚合单（市场部 / 散户这类，一张单挂着很多不同单位的客户，抬头本来就不在订单名里），不提醒。" +
      "多个关键词用逗号或顿号隔开；全清空 = 不跳过任何订单。改完点保存会刷新页面。";

    const titleIgnoreInput = document.createElement("input");
    titleIgnoreInput.type = "text";
    titleIgnoreInput.className = "tm-set-input tm-set-title-ignore";
    titleIgnoreInput.style.width = "100%";
    titleIgnoreInput.placeholder = "聚合单关键词，例：市场部、散户、美团、臻选";
    titleIgnoreInput.value = TITLE_CHECK_IGNORE.join("、");

    titleSection.append(titleHead, titleRuleTip, titleIgnoreInput);

    // ② 列宽
    const widthSection = document.createElement("div");
    widthSection.className = "tm-set-section";

    const widthTitle = document.createElement("h4");
    widthTitle.textContent = "列宽";
    const widthTip = document.createElement("p");
    widthTip.className = "tm-set-tip";
    widthTip.textContent =
      "直接在表头每一列的右边缘左右拖动就能改宽度；在边缘双击可把该列恢复成默认值。" +
      "列宽只对「全局开票」这一页生效（订单页各存各的）。";

    const resetBtn = document.createElement("button");
    resetBtn.type = "button";
    resetBtn.className = "tm-set-reset";
    resetBtn.textContent = "恢复全部默认列宽";
    resetBtn.addEventListener("click", () => {
      Object.keys(columnWidths).forEach((key) => delete columnWidths[key]);
      persistSettings();
      if (observedTableRoot) applyOrUpdateStyle();
      scheduleWork(true);
      panel.querySelector(".tm-set-msg").textContent = "列宽已恢复默认";
    });

    widthSection.append(widthTitle, widthTip, resetBtn);

    // ③ 列的顺序 + 显隐
    const colSection = document.createElement("div");
    colSection.className = "tm-set-section";

    const colTitle = document.createElement("h4");
    colTitle.textContent = "列的顺序与显示";
    const colTip = document.createElement("p");
    colTip.className = "tm-set-tip";
    colTip.textContent =
      "按住左侧 ⋮⋮ 拖动可调整左右顺序，取消勾选就隐藏（例如只留公司名、把税号列关掉）。" +
      "这里的顺序 / 显隐 / 列宽只对「全局开票」这一页生效，不和订单页共用。改完点「保存并刷新」。";

    const colBox = document.createElement("div");
    colBox.className = "tm-set-cols";

    const renderColumnRows = () => {
      rebuildColumnLayout();
      colBox.textContent = "";
      columnOrder.forEach((id) => {
        const row = createColumnSettingRow(id);
        if (row) colBox.appendChild(row);
      });
    };

    /* ---- 列排序：指针拖拽（2026-10-28 重做，替掉 HTML5 drag&drop）----
       旧版拖起来只有浏览器自带的半透明幽灵图，真行仍钉在原地，落位靠 dragover 里
       insertBefore 硬插 —— 每挪一格 DOM 就重排一次，看着又抖又容易在拖快 / 拖出面板时
       丢事件（松手不落位）。用户原话：「效果不好还容易失效」。
       现在对标 sortable 那类库：
         · 按住的整行改成 position:fixed 浮层，跟着指针走（不透明 + 投影 = 一眼看出是整行在动）；
         · 原位留一个虚线空槽，其余行用 transform 平滑退到该去的位置（只走合成层，不重排）；
         · 指针捕获在手柄上，拖到面板外 / 窗口边缘都不断；
         · 松手才真正插回 DOM，取消（Esc / 指针取消）回原位。 */
    let drag = null;

    const endDrag = (commit) => {
      const s = drag;
      if (!s) return;
      drag = null;

      try {
        s.handle.releasePointerCapture?.(s.pointerId);
      } catch (error) {}

      window.removeEventListener("pointermove", onDragMove, true);
      window.removeEventListener("pointerup", onDragUp, true);
      window.removeEventListener("pointercancel", onDragUp, true);
      window.removeEventListener("blur", onDragUp, true);

      if (s.raf) cancelAnimationFrame(s.raf);

      if (!s.active) return; // 只是点了一下手柄，没真拖

      colBox.classList.remove("is-arranging");
      s.row.classList.remove("is-dragging");
      [
        "position", "zIndex", "width", "left", "top", "transition", "transform",
      ].forEach((prop) => {
        s.row.style[prop] = "";
      });

      if (commit) {
        colBox.insertBefore(s.row, s.placeholder);
      } else if (s.originNext && s.originNext.isConnected) {
        colBox.insertBefore(s.row, s.originNext);
      } else {
        colBox.appendChild(s.row);
      }
      s.placeholder.remove();

      // 让位动画收个尾：下一帧清掉残留的 transition / transform
      requestAnimationFrame(() => {
        [...colBox.children].forEach((el) => {
          el.style.transition = "";
          el.style.transform = "";
        });
      });
    };

    const onDragMove = (event) => {
      const s = drag;
      if (!s || event.pointerId !== s.pointerId) return;

      if (!s.active) {
        // 起手 4px 内当点击：手柄上一点手抖不该把行拎起来
        if (
          Math.abs(event.clientX - s.startX) < 4 &&
          Math.abs(event.clientY - s.startY) < 4
        ) {
          return;
        }
        s.active = true;
        colBox.classList.add("is-arranging");
        s.row.classList.add("is-dragging");
        s.row.style.position = "fixed";
        s.row.style.zIndex = "10";
        s.row.style.width = `${s.rect.width}px`;
        s.row.style.left = "0px";
        s.row.style.top = "0px";
        s.row.style.transition = "none";

        /* ⚠️ 面板的 .tm-set-box 上带着 transform: translate(-50%,-50%)，
           position:fixed 的包含块就被它接管了（不再以视口为准）——
           直接把视口坐标写进 left/top 会整体偏出去一截（实测偏右下 ~200px）。
           这里先把它摆到 0,0 量一次实际落点，把这段偏移记下来当补偿，后面全按视口坐标算。 */
        const probe = s.row.getBoundingClientRect();
        s.compX = s.rect.left - probe.left;
        s.compY = s.rect.top - probe.top;

        // fixed 会脱离文档流，靠 placeholder 撑住这一格的高度
        colBox.insertBefore(s.placeholder, s.row);
        colBox.appendChild(s.row);
      }

      s.pointerY = event.clientY;
      if (!s.raf) s.raf = requestAnimationFrame(layoutFloat);
    };

    const onDragUp = (event) => {
      const s = drag;
      if (!s) return;
      if (event && event.pointerId !== undefined && event.pointerId !== s.pointerId) return;
      endDrag(event.type === "pointerup");
    };

    // 浮层跟随 + 空槽移动
    const layoutFloat = () => {
      const s = drag;
      if (!s) return;
      s.raf = 0;

      s.row.style.top = `${s.compY + (s.pointerY - s.startY)}px`;
      s.row.style.left = `${s.compX}px`;

      // 指针压在某行的中线之上就挪到它前面，都不满足就落到最后
      const siblings = [...colBox.children].filter(
        (el) => el !== s.row && el !== s.placeholder
      );
      let next = null;
      for (const el of siblings) {
        const rect = el.getBoundingClientRect();
        if (s.pointerY < rect.top + rect.height / 2) {
          next = el;
          break;
        }
      }
      if (next === s.nextSlot) return;
      s.nextSlot = next;

      /* FLIP：先记下每行现在的位置，挪完空槽再把「位移差」反着贴回去，
         下一帧清成 0 —— 行没真跳，是平滑地退开 / 归位。 */
      const beforeTops = new Map(
        [...colBox.children]
          .filter((el) => el !== s.row)
          .map((el) => [el, el.getBoundingClientRect().top])
      );

      colBox.insertBefore(s.placeholder, next);

      beforeTops.forEach((top, el) => {
        if (!el.isConnected) return;
        const dy = top - el.getBoundingClientRect().top;
        if (!dy) return;
        el.style.transition = "none";
        el.style.transform = `translateY(${dy}px)`;
        void el.offsetHeight; // 先把上面的 transform 落地，再放开过渡
        el.style.transition = "transform .18s cubic-bezier(.22,.61,.36,1)";
        el.style.transform = "";
      });
    };

    // 行里的手柄按住时调这里（见 createColumnSettingRow）
    colBox.__tmStartColumnDrag = (row, event) => {
      if (drag) return;

      const rect = row.getBoundingClientRect();
      const placeholder = document.createElement("div");
      placeholder.className = "tm-set-placeholder";
      placeholder.style.height = `${rect.height}px`;

      drag = {
        row,
        handle: event.currentTarget || event.target,
        placeholder,
        rect,
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        pointerY: event.clientY,
        grabOffset: event.clientY - rect.top,
        originNext: row.nextElementSibling,
        nextSlot: row.nextElementSibling,
        active: false,
        raf: 0,
      };

      try {
        drag.handle.setPointerCapture?.(event.pointerId);
      } catch (error) {}

      window.addEventListener("pointermove", onDragMove, true);
      window.addEventListener("pointerup", onDragUp, true);
      window.addEventListener("pointercancel", onDragUp, true);
      window.addEventListener("blur", onDragUp, true);
    };

    // 默认顺序改过之后，本机存的旧顺序不会自动跟着变（那是用户自己的配置，不能悄悄覆盖），
    // 所以给一个一键复位，省得手拖回去。
    const resetOrderBtn = document.createElement("button");
    resetOrderBtn.type = "button";
    resetOrderBtn.className = "tm-set-reset";
    resetOrderBtn.style.marginTop = "8px";
    resetOrderBtn.textContent = "恢复默认顺序";
    resetOrderBtn.addEventListener("click", () => {
      columnOrder = COLUMN_DEFS.map((def) => def.id);
      renderColumnRows();
      panel.querySelector(".tm-set-msg").textContent =
        "已按默认顺序重排，点「保存并刷新」才生效";
    });

    colSection.append(colTitle, colTip, colBox, resetOrderBtn);
    // 每次打开面板时重画一遍（用户在别处拖过列宽、切过显示都不会丢）
    panel.__tmRenderColumns = renderColumnRows;

    // ④ 商品明细缓存
    const detailSection = document.createElement("div");
    detailSection.className = "tm-set-section";

    const detailTitle = document.createElement("h4");
    detailTitle.textContent = "商品明细缓存";

    const detailTip = document.createElement("p");
    detailTip.className = "tm-set-tip";
    detailTip.textContent =
      "明细存在本机（30 天），刷新页面不再重复请求接口。发票被重新编辑后会自动认出来重拉：金额变了立刻刷；不写明细 / 多条明细 / 单条明细合计对不上金额的，隔几分钟重验一次。也可以点表格「操作」列头的「刷新明细」强制重刷本页。";

    const clearDetailBtn = document.createElement("button");
    clearDetailBtn.type = "button";
    clearDetailBtn.className = "tm-set-reset";
    clearDetailBtn.textContent = "清空明细缓存";

    /* 清空可撤销（2026-12-12，§16 Agency：失误要能撤回，不是一发就问「确定吗」）。
       30 天的缓存清掉就得重拉几十次详情接口，误点代价不小；
       按钮就地变成「撤销」，比弹确认框少一次打断。 */
    let clearedSnapshot = null;
    clearDetailBtn.addEventListener("click", () => {
      const msgEl = panel.querySelector(".tm-set-msg");

      if (clearDetailBtn.dataset.undo === "1") {
        try {
          if (clearedSnapshot) localStorage.setItem(DETAIL_STORE_KEY, clearedSnapshot);
        } catch (error) {}
        clearedSnapshot = null;
        detailCache.clear();
        loadDetailStore();
        clearDetailBtn.dataset.undo = "";
        clearDetailBtn.textContent = "清空明细缓存";
        if (msgEl) msgEl.textContent = "已撤销，明细缓存原样恢复";
        return;
      }

      try {
        clearedSnapshot = localStorage.getItem(DETAIL_STORE_KEY);
      } catch (error) {
        clearedSnapshot = null;
      }
      clearDetailStore();
      clearDetailBtn.dataset.undo = "1";
      clearDetailBtn.textContent = "已清空 · 点此撤销";
      if (msgEl) msgEl.textContent = "已清空，刷新页面会重新拉取";
    });

    detailSection.append(detailTitle, detailTip, clearDetailBtn);
    panel.__tmResetDetailBtn = () => {
      /* 每次打开面板都把按钮复位成「清空」，同时丢掉上一次的撤销备份 ——
         否则按钮写着「清空」，点下去却走撤销分支（语义错乱）。 */
      clearDetailBtn.textContent = "清空明细缓存";
      clearDetailBtn.dataset.undo = "";
      clearDetailBtn.disabled = false;
      clearedSnapshot = null;
    };

    // 销方公司放最上方，普通文案替换紧随其后；「列」排在文案替换后面
    body.append(sellerSection, replaceSection, titleSection, colSection, widthSection, detailSection);

    const foot = document.createElement("div");
    foot.className = "tm-set-foot";

    const msg = document.createElement("span");
    msg.className = "tm-set-msg";

    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "tm-set-btn tm-set-cancel";
    cancelBtn.textContent = "取消";
    cancelBtn.addEventListener("click", closeSettingsPanel);

    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "tm-set-btn tm-set-save primary";
    saveBtn.textContent = "保存并刷新";
    saveBtn.addEventListener("click", () => {
      const next = {};
      rowsBox.querySelectorAll(".tm-set-row").forEach((row) => {
        const source = row.querySelector(".tm-set-from").value.trim();
        const target = row.querySelector(".tm-set-to").value.trim();
        if (source) next[source] = target;
      });

      TEXT_REPLACE = next;

      // 销方公司：按面板里现在的卡片读回来
      const nextSellers = [];
      panel.querySelectorAll(".tm-set-sellers .tm-set-seller").forEach((row) => {
        const title = row.querySelector(".tm-seller-title").value.trim();
        if (!title) return;
        nextSellers.push({
          title,
          taxNo: row.querySelector(".tm-seller-tax").value.trim(),
          displayName: row.querySelector(".tm-seller-display").value.trim(),
          remark: row
            .querySelector(".tm-seller-remark")
            .value.replace(/\r\n?/g, "\n")
            .trim(),
        });
      });
      SELLER_PROFILES = nextSellers;

      // 抬头核对：聚合单关键词（逗号 / 顿号 / 分号 / 空格分隔）
      const titleIgnoreInput = panel.querySelector(".tm-set-title-ignore");
      if (titleIgnoreInput) {
        TITLE_CHECK_IGNORE = titleIgnoreInput.value
          .split(/[,，、;；\s]+/)
          .map((kw) => kw.trim())
          .filter(Boolean);
      }

      // 列顺序 + 显隐：按面板里现在的行序读回来
      const colBox = panel.querySelector(".tm-set-cols");
      if (colBox) {
        const rows = [...colBox.querySelectorAll(".tm-set-col")];
        const nextHidden = rows
          .filter((row) => {
            const box = row.querySelector(".tm-set-col-check");
            return box && !box.checked;
          })
          .map((row) => row.dataset.id);

        columnOrder = rows.map((row) => row.dataset.id);
        hiddenColumnIds = new Set(nextHidden);
        rebuildColumnLayout();
      }

      persistSettings();

      msg.textContent = "已保存，正在刷新页面…";
      setTimeout(() => location.reload(), 600);
    });

    foot.append(msg, cancelBtn, saveBtn);
    box.append(head, body, foot);
    panel.appendChild(box);

    // 点遮罩关闭（点面板本体不关）
    panel.addEventListener("mousedown", (event) => {
      if (event.target === panel) closeSettingsPanel();
    });

    /* ESC 关闭（2026-10-28）：旧版只挂在 panel 上，得先点进面板、焦点落在里面才生效；
       现在挂 document 捕获阶段 —— 面板一露脸，按 ESC 直接关。
       ⚠️ 正在拖列时按 ESC 只取消这一次拖动，不关面板（否则松手那一刻行会飞掉）。 */
    document.addEventListener(
      "keydown",
      (event) => {
        if (event.key !== "Escape" && event.key !== "Esc") return;
        if (panel.style.display !== "block") return;

        event.preventDefault();
        event.stopPropagation();

        if (drag) {
          endDrag(false);
          return;
        }
        closeSettingsPanel();
      },
      true
    );

    document.body.appendChild(panel);
    return panel;
  }

  function openSettingsPanel() {
    const panel = ensureSettingsPanel();

    const sellerBox = panel.querySelector(".tm-set-sellers");
    if (sellerBox) {
      sellerBox.textContent = "";
      SELLER_PROFILES.forEach((profile) => {
        sellerBox.appendChild(createSellerSettingRow(profile));
      });
    }

    const rowsBox = panel.querySelector(".tm-set-rows");

    rowsBox.textContent = "";
    Object.entries(TEXT_REPLACE).forEach(([source, target]) => {
      rowsBox.appendChild(createSettingsRow(source, target));
    });

    if (typeof panel.__tmRenderColumns === "function") panel.__tmRenderColumns();
    if (typeof panel.__tmResetDetailBtn === "function") panel.__tmResetDetailBtn();

    // 聚合单关键词输入框：每次打开都按当前生效值回填（上次改了没保存的不留着）
    const titleIgnoreField = panel.querySelector(".tm-set-title-ignore");
    if (titleIgnoreField) titleIgnoreField.value = TITLE_CHECK_IGNORE.join("、");

    panel.querySelector(".tm-set-msg").textContent = "";
    clearTimeout(panel.__tmHideTimer);
    panel.style.display = "block";
    // 必须等到下一帧再加 is-shown：display 由 none 变 block 的同一帧改 opacity 不触发过渡
    requestAnimationFrame(() => panel.classList.add("is-shown"));
    panel.querySelector(".tm-set-body").scrollTop = 0;
  }

  /******************** 8) UI：按钮 + 快捷键 ********************/
  /* 设置入口（2026-10-28 改）：不再钉死在左下角，贴到查询条件栏「重置」的左边 ——
     尺寸 / 圆角 / 字号照抄站点那个按钮（getComputedStyle 现读，站点换皮肤也跟着变），
     只把底色换成浅蓝，一眼能分出「这是脚本加的」。文案「页面配置」。
     ⚠️ 查询栏还没渲染出来（首屏加载中 / 换页重画的瞬间）时退回左下角悬浮，别让人找不到入口。 */
  const UI_BTN_ID = "tm-btn-invoice-settings";
  const UI_BTN_STYLE_ID = UI_BTN_ID + "-style";
  const UI_BTN_LABEL = "页面配置";

  const compactText = (value) => (value || "").replace(/\s+/g, "");

  function isElementShown(node) {
    if (!node || !node.isConnected) return false;
    const rect = node.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  /* 认「查询栏里的重置」而不是随便哪个重置：同一排按钮里必须还有「查询」。
     ⚠️ antd 会在两个汉字中间插空格（显示成「重 置」），所以比较前先去掉空白。 */
  function findQueryBarResetButton() {
    const buttons = document.querySelectorAll("button");

    for (const button of buttons) {
      if (button.id === UI_BTN_ID) continue;
      if (compactText(button.innerText) !== "重置") continue;
      if (!isElementShown(button)) continue;

      const bar = button.parentElement;
      if (!bar) continue;

      const hasQuery = [...bar.querySelectorAll("button")].some(
        (node) =>
          node !== button &&
          node.id !== UI_BTN_ID &&
          compactText(node.innerText) === "查询"
      );
      if (hasQuery) return button;
    }

    return null;
  }

  function ensureUiButtonStyle() {
    if (document.getElementById(UI_BTN_STYLE_ID)) return;

    const style = document.createElement("style");
    style.id = UI_BTN_STYLE_ID;
    style.textContent = `
      ${TM_TOKENS}
      #${UI_BTN_ID} {
        box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center;
        margin: 0; cursor: pointer; white-space: nowrap; user-select: none;
        background: var(--tm-blue-weak); border: 1px solid var(--tm-blue-line);
        color: #1d4ed8;
        transition: background var(--tm-dur) var(--tm-ease),
                    border-color var(--tm-dur) var(--tm-ease),
                    color var(--tm-dur) var(--tm-ease),
                    transform 100ms var(--tm-ease);
      }
      #${UI_BTN_ID}:hover { background: #dfeaff; border-color: #7fa9ff; color: var(--tm-blue-dark); }
      #${UI_BTN_ID}:active { background: #d2e2ff; transform: scale(.97); }
      #${UI_BTN_ID}:focus-visible { outline: 2px solid var(--tm-blue); outline-offset: 2px; }
      /* 兜底：查询栏还没出来时钉在左下角。
         ⚠️ 以前是 top: 850px —— 笔记本 768 高的屏上直接掉到视口外，入口就「消失」了。 */
      #${UI_BTN_ID}.is-floating {
        position: fixed; left: 40px; bottom: 40px; z-index: 999999;
        height: 32px; padding: 0 12px; border-radius: var(--tm-r-ctl);
        font-size: var(--tm-fs-sm);
        box-shadow: var(--tm-shadow-card);
      }
      @media (prefers-reduced-motion: reduce) {
        #${UI_BTN_ID}:active { transform: none; }
      }
    `;
    document.head.appendChild(style);
  }

  // 把站点按钮量出来的尺寸抄过来（只抄尺寸，颜色由上面那段 CSS 定）
  function mirrorButtonMetrics(button, sample) {
    button.removeAttribute("style");
    if (!sample) return;

    const style = getComputedStyle(sample);
    [
      "height",
      "paddingTop",
      "paddingBottom",
      "paddingLeft",
      "paddingRight",
      "fontSize",
      "fontFamily",
      "fontWeight",
      "lineHeight",
      "borderRadius",
      "borderWidth",
    ].forEach((key) => {
      const value = style[key];
      if (value) button.style[key] = value;
    });
  }

  function ensureUiButton() {
    ensureUiButtonStyle();

    if (!uiBtn || !uiBtn.isConnected) {
      uiBtn = document.getElementById(UI_BTN_ID);
    }

    if (!uiBtn) {
      uiBtn = document.createElement("button");
      uiBtn.id = UI_BTN_ID;
      uiBtn.type = "button";
      uiBtn.addEventListener("click", (event) => {
        event.preventDefault();
        openSettingsPanel();
      });
      uiBtn.addEventListener("contextmenu", (event) => {
        event.preventDefault();
        openSettingsPanel();
      });
    }

    const anchor = findQueryBarResetButton();

    if (anchor) {
      const bar = anchor.parentElement;
      const needsInsert =
        uiBtn.parentElement !== bar || uiBtn.nextElementSibling !== anchor;

      if (needsInsert) {
        uiBtn.classList.remove("is-floating");
        mirrorButtonMetrics(uiBtn, anchor);

        // 站点按钮之间靠 flex gap 隔开；父容器不是 flex 就自己补一点右边距
        const barStyle = getComputedStyle(bar);
        const gap = parseFloat(barStyle.columnGap) || 0;
        const isFlex = /flex/.test(barStyle.display);
        uiBtn.style.marginRight = isFlex && gap > 0 ? "0px" : "8px";

        bar.insertBefore(uiBtn, anchor);
      }
    } else if (!uiBtn.isConnected) {
      uiBtn.classList.add("is-floating");
      uiBtn.removeAttribute("style");
      document.body.appendChild(uiBtn);
    }

    updateUiLabel();
  }

  function removeUiButton() {
    const node = document.getElementById(UI_BTN_ID);
    if (node) node.remove();
    uiBtn = null;
  }

  function updateUiLabel() {
    if (!uiBtn) return;

    if (uiBtn.textContent !== UI_BTN_LABEL) uiBtn.textContent = UI_BTN_LABEL;

    const adjustable = getAdjustableColumn();
    const tip = adjustable
      ? `发票工具设置：文案替换、列顺序、列宽（Alt+= / Alt+- 也可调「${adjustable.header}」列宽）`
      : "发票工具设置：文案替换、列顺序、列宽";
    const title = withVersion(tip);
    if (uiBtn.title !== title) uiBtn.title = title;
  }

  window.addEventListener(
    "keydown",
    (event) => {
      if (!enabled || !event.altKey) return;

      if (event.code === "Equal") {
        event.preventDefault();
        changeCustomerWidth(WIDTH_STEP);
      } else if (event.code === "Minus") {
        event.preventDefault();
        changeCustomerWidth(-WIDTH_STEP);
      }
    },
    true
  );

  document.addEventListener(
    "click",
    (event) => {
      if (!enabled) return;
      const element = event.target;
      if (element?.closest?.(".ant-pagination")) {
        customerWidthDelta = 0;
        scheduleWork(true);
      }
    },
    true
  );

  /******************** 8.5) 发票下载：左键直下 PDF，右键选格式，列头批量 ********************/
  /* 站点原流程：点「下载发票」→ 调 /invoice/download/pdf 拿 pdfUrl/ofdUrl/xmlUrl → 弹窗让人选格式
     → 再点「PDF格式」才真正下载。这里把中间那步跳掉：
       · 左键 → 直接下 PDF（默认，不再弹窗）
       · 右键 → 就地弹菜单：PDF / OFD / XML 任选直下，或「使用原网页弹窗」退回站点原流程
       · 批量 → 「操作」列头右侧的「批量下载」按钮：表格里有勾选行就只列这些，没勾选就列本页全部，
         面板里自己勾要下的、选 PDF / OFD / XML；串行提交，进度实时提示，进行中再点即停止

     ⚠️ 实测口径（2026-10-27）：
     ① 接口响应只有 293 字节，data = { pdfUrl:[], ofdUrl:[], xmlUrl:[] }（短链 xforceplus）；
        本体由短链 301 到 tw-doc 才给，落地文件名取自响应头 Content-Disposition，不用自己起名。
     ② 本机装了 IDM，下载被 IDM 接管 ⇒ Chrome 自己的下载记录显示「已取消 / 0 字节」属正常现象，
        文件实际落在 IDM 的下载目录里，别据此判断失败。
     ③ 三个短链一次性缓存 5 分钟：同一条记录重复点（含换格式、批量）不再请求接口，且下载落在用户手势内，
        避免 Chrome「多次自动下载」把后一次挡掉。 */

  const DOWNLOAD_LINK_TEXT = "下载发票";
  const DOWNLOAD_API = "/soa/api/v1/invoice/download/pdf";
  const DOWNLOAD_CACHE_TTL = 5 * 60 * 1000;
  const DOWNLOAD_CACHE_MAX = 200;
  const DOWNLOAD_TIP_ID = "tm-invoice-download-tip";
  const DOWNLOAD_MENU_ID = "tm-invoice-download-menu";
  const DOWNLOAD_FALLBACK_REGION = "XX";
  const DOWNLOAD_BATCH_GAP = 700; // 批量时每张的提交间隔，太快会被浏览器/IDM 挤掉
  const DOWNLOAD_FORMAT_LABEL = { pdf: "PDF", ofd: "OFD", xml: "XML" };
  const DOWNLOAD_FORMAT_FIELD = { pdf: "pdfUrl", ofd: "ofdUrl", xml: "xmlUrl" };

  const downloadUrlCache = new Map(); // applyCode → { urls, at }
  const downloadPending = new Set(); // 正在取 URL 的 applyCode（防连点）
  let downloadTipTimer = null;
  let menuTargetLink = null; // 右键点中的那条「下载发票」
  let bypassNextClick = false; // 放行一次点击，让站点自己的「选格式」弹窗出来
  let batchState = null; // { format, total, done, cancelled }

  // 行的申请单号：状态格里的 div#applyCode-xxx 就是接口要的 applyCode；退一步用 data-row-key
  function getRowApplyCode(tr) {
    const holder = tr?.querySelector('[id^="applyCode-"]');
    if (holder) return holder.id.slice("applyCode-".length);
    return (tr?.getAttribute("data-row-key") || "").trim();
  }

  // 判断这条链接是不是发票表格里的「下载发票」；是则返回链接元素，否则 null
  function getDownloadLink(node) {
    const link = node?.closest?.("a");
    if (!link || normText(link.innerText) !== DOWNLOAD_LINK_TEXT) return null;
    // 只管发票表格里的那个「下载发票」，别误伤别处的同名链接
    if (!link.closest(TABLE_SELECTOR)) return null;
    return link;
  }

  /* fileName 只有 blob 下载会用到（打好的 zip 要从内存落盘，必须靠 download 属性给名字）；
     短链下载保持原样，不带 download —— 带上反而会让 IDM 认不出目标文件名。 */
  function triggerFileDownload(url, fileName) {
    const anchor = document.createElement("a");
    anchor.href = url;
    if (fileName) anchor.download = fileName;
    anchor.rel = "noopener";
    anchor.style.display = "none";
    document.body.appendChild(anchor);
    anchor.click();
    // ⚠️ 不能立刻 remove —— 下载接管（含 IDM 抢链）要一拍时间，删早了会把下载一起取消
    setTimeout(() => anchor.remove(), 20000);
    // blob: 地址不主动回收会一直占着这份内存（40 张 PDF 就是十几 MB）
    if (url.startsWith("blob:")) setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  /********** 打包 ZIP：自己拼 STORE 格式的压缩包 **********/
  /* 为什么不用 JSZip：@require 要走外网 CDN，取不到时整份脚本都可能不执行
     （这个脚本是干活用的，不能赌网络）。而 ZIP 的 STORE 模式只有「本地头 + 中央目录」
     两段结构，拼出来不到 100 行，零依赖、离线可用，也不给脚本涨 100KB。
     PDF / OFD 本身就是压缩过的，XML 只有几 KB，不压缩几乎不亏体积。 */
  const ZIP_CONCURRENCY = 4; // 并发取文件数。实测单个 300~1000ms（冷启动 6s+），4 张并行比较稳
  const ZIP_FILE_TIMEOUT = 60000;
  const ZIP_CHARSET_FLAG = 0x0800; // 通用标志位 11：文件名按 UTF-8 编码（中文单位名必须，否则解压乱码）

  const ZIP_CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let index = 0; index < 256; index += 1) {
      let value = index;
      for (let bit = 0; bit < 8; bit += 1) {
        value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
      }
      table[index] = value >>> 0;
    }
    return table;
  })();

  function zipCrc32(bytes) {
    let crc = 0xffffffff;
    for (let index = 0; index < bytes.length; index += 1) {
      crc = ZIP_CRC_TABLE[(crc ^ bytes[index]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function zipDosDateTime(date) {
    return {
      time:
        (date.getHours() << 11) |
        (date.getMinutes() << 5) |
        (date.getSeconds() >> 1),
      day:
        ((date.getFullYear() - 1980) << 9) |
        ((date.getMonth() + 1) << 5) |
        date.getDate(),
    };
  }

  // files: [{ name, data: Uint8Array }]
  function buildZipBlob(files) {
    const encoder = new TextEncoder();
    const localChunks = [];
    const centralChunks = [];
    const stamp = zipDosDateTime(new Date());
    let offset = 0;

    files.forEach((file) => {
      const nameBytes = encoder.encode(file.name);
      const data = file.data;
      const crc = zipCrc32(data);

      /* 本地文件头：30 字节定长 + 文件名 */
      const local = new Uint8Array(30 + nameBytes.length);
      const localView = new DataView(local.buffer);
      localView.setUint32(0, 0x04034b50, true); // 签名 PK\003\004
      localView.setUint16(4, 20, true); // 解压所需版本 2.0
      localView.setUint16(6, ZIP_CHARSET_FLAG, true);
      localView.setUint16(8, 0, true); // 压缩方法 0 = STORE
      localView.setUint16(10, stamp.time, true);
      localView.setUint16(12, stamp.day, true);
      localView.setUint32(14, crc, true);
      localView.setUint32(18, data.length, true); // 压缩后大小
      localView.setUint32(22, data.length, true); // 原始大小
      localView.setUint16(26, nameBytes.length, true);
      localView.setUint16(28, 0, true); // extra 字段长度
      local.set(nameBytes, 30);

      localChunks.push(local, data);

      /* 中央目录项：46 字节定长 + 文件名 */
      const central = new Uint8Array(46 + nameBytes.length);
      const centralView = new DataView(central.buffer);
      centralView.setUint32(0, 0x02014b50, true); // 签名 PK\001\002
      centralView.setUint16(4, 20, true); // 创建版本
      centralView.setUint16(6, 20, true); // 解压所需版本
      centralView.setUint16(8, ZIP_CHARSET_FLAG, true);
      centralView.setUint16(10, 0, true);
      centralView.setUint16(12, stamp.time, true);
      centralView.setUint16(14, stamp.day, true);
      centralView.setUint32(16, crc, true);
      centralView.setUint32(20, data.length, true);
      centralView.setUint32(24, data.length, true);
      centralView.setUint16(28, nameBytes.length, true);
      centralView.setUint16(30, 0, true); // extra 长度
      centralView.setUint16(32, 0, true); // 注释长度
      centralView.setUint16(34, 0, true); // 起始磁盘号
      centralView.setUint16(36, 0, true); // 内部属性
      centralView.setUint32(38, 0, true); // 外部属性
      centralView.setUint32(42, offset, true); // 对应本地头的偏移
      central.set(nameBytes, 46);
      centralChunks.push(central);

      offset += local.length + data.length;
    });

    const centralSize = centralChunks.reduce((sum, chunk) => sum + chunk.length, 0);

    /* 中央目录结束记录：22 字节定长 */
    const end = new Uint8Array(22);
    const endView = new DataView(end.buffer);
    endView.setUint32(0, 0x06054b50, true); // 签名 PK\005\006
    endView.setUint16(8, files.length, true);
    endView.setUint16(10, files.length, true);
    endView.setUint32(12, centralSize, true);
    endView.setUint32(16, offset, true);

    return new Blob([...localChunks, ...centralChunks, end], {
      type: "application/zip",
    });
  }

  /* GM 通道取字节：绕开 CORS 读 s.xforceplus.com 的短链（会 302 到 tw-doc.xforceplus.com）。
     任何失败都收敛成 null —— 调用方按「这张没取到」处理，不中断整批。 */
  function gmGetBinary(url) {
    return new Promise((resolve) => {
      if (typeof GM_xmlhttpRequest !== "function") {
        resolve(null);
        return;
      }
      try {
        GM_xmlhttpRequest({
          method: "GET",
          url,
          responseType: "arraybuffer",
          timeout: ZIP_FILE_TIMEOUT,
          onload: (response) => {
            const ok = response.status >= 200 && response.status < 400;
            const buffer = response.response;
            resolve(
              ok && buffer && buffer.byteLength ? new Uint8Array(buffer) : null
            );
          },
          onerror: () => resolve(null),
          ontimeout: () => resolve(null),
          onabort: () => resolve(null),
        });
      } catch (error) {
        resolve(null);
      }
    });
  }

  /* 文件名规则（2026-11-12 用户定）：压缩包 =「单位名 + 几张发票」，
     包内单个文件 =「单位名_金额_申请单号」，同一客户不会互相覆盖。 */
  const FILE_ILLEGAL_CHARS = /[\\/:*?"<>|\u0000-\u001f]/g;

  function sanitizeFilePart(text, maxLength) {
    const cleaned = String(text || "")
      .replace(FILE_ILLEGAL_CHARS, " ")
      .replace(/\s+/g, " ")
      .replace(/^[.\s]+|[.\s]+$/g, "")
      .trim();
    return cleaned.slice(0, maxLength || 60).trim();
  }

  function pickUnitName(item, applyCode) {
    return sanitizeFilePart(
      safeReplaceText((item && item.customer) || "") ||
        (item && item.seller) ||
        (item && item.applyNo) ||
        applyCode,
      40
    );
  }

  function buildEntryName(item, applyCode, format) {
    const unit = pickUnitName(item, applyCode);
    const amount = sanitizeFilePart(
      String((item && item.amount) || "").replace(/[¥￥,\s]/g, ""),
      20
    );
    const serial = sanitizeFilePart(
      (item && item.applyNo) || applyCode,
      40
    );
    return [unit, amount, serial].filter(Boolean).join("_") + "." + format;
  }

  // 同名文件加 (2)(3)，不加的话解压时会互相覆盖
  function uniqueEntryName(name, used) {
    const seen = used.get(name) || 0;
    used.set(name, seen + 1);
    if (!seen) return name;

    const dot = name.lastIndexOf(".");
    const suffix = "(" + (seen + 1) + ")";
    return dot > 0
      ? name.slice(0, dot) + suffix + name.slice(dot)
      : name + suffix;
  }

  function buildZipName(entries, format) {
    const units = [...new Set(entries.map((entry) => entry.unit).filter(Boolean))];
    const unitPart = units.length === 1 ? units[0] : "多家单位";
    return `${unitPart}_${entries.length}张发票_${DOWNLOAD_FORMAT_LABEL[format]}.zip`;
  }

  function showDownloadTip(text, ok, holdMs) {
    let tip = document.getElementById(DOWNLOAD_TIP_ID);

    if (!tip) {
      tip = document.createElement("div");
      tip.id = DOWNLOAD_TIP_ID;
      Object.assign(tip.style, {
        position: "fixed",
        left: "50%",
        bottom: "40px",
        transform: "translate(-50%, 6px)",
        zIndex: "2147483700",
        display: "none",
        boxSizing: "border-box",
        minWidth: "240px",
        padding: "10px 16px 12px",
        borderRadius: "10px",
        fontSize: "13px",
        lineHeight: "20px",
        color: "#fff",
        boxShadow: "0 8px 24px rgba(15,23,42,.22)",
        pointerEvents: "none",
        maxWidth: "60vw",
        opacity: "0",
        transition: "opacity 180ms cubic-bezier(.22,.61,.36,1), transform 180ms cubic-bezier(.22,.61,.36,1)",
      });

      const label = document.createElement("div");
      label.className = "tm-tip-text";
      Object.assign(label.style, {
        whiteSpace: "nowrap",
        overflow: "hidden",
        textOverflow: "ellipsis",
      });

      /* 进度条：只在文案里带「3/40」时出现，调用点一行没改，靠文本自己解析 */
      const bar = document.createElement("div");
      bar.className = "tm-tip-bar";
      Object.assign(bar.style, {
        display: "none",
        height: "3px",
        marginTop: "8px",
        borderRadius: "999px",
        background: "rgba(255,255,255,.26)",
        overflow: "hidden",
      });
      const fill = document.createElement("i");
      Object.assign(fill.style, {
        display: "block",
        height: "100%",
        width: "0%",
        borderRadius: "999px",
        background: "#fff",
        transition: "width 240ms cubic-bezier(.22,.61,.36,1)",
      });
      bar.appendChild(fill);

      tip.append(label, bar);
      document.body.appendChild(tip);
    }

    /* 三态（2026-12-12）：以前只有成功/失败两色，而「正在取文件 3/40」也传 true
       ⇒ 用成功绿在表达进度，看的人分不清是慢还是已经成了。 */
    const state = ok === "progress" ? "progress" : ok ? "ok" : "fail";
    tip.style.background =
      state === "progress" ? "#1c2026" : state === "ok" ? "#15803d" : "#b91c1c";

    // 「|| tip」兜底：脚本热更新时页面上可能还挂着旧结构的节点（没有 .tm-tip-text）
    const labelEl = tip.querySelector(".tm-tip-text") || tip;
    labelEl.textContent = text;

    const bar = tip.querySelector(".tm-tip-bar");
    if (bar) {
      const fill = bar.firstElementChild;
      const match = state === "progress" ? /(\d+)\s*\/\s*(\d+)/.exec(text) : null;
      if (match) {
        const done = Number(match[1]) || 0;
        const total = Number(match[2]) || 1;
        bar.style.display = "block";
        fill.style.width =
          Math.max(3, Math.min(100, (done / total) * 100)) + "%";
      } else {
        bar.style.display = "none";
      }
    }

    clearTimeout(tip.__tmHideTimer);
    tip.style.display = "block";
    // 同帧改 opacity 不触发过渡，等一帧
    requestAnimationFrame(() => {
      tip.style.opacity = "1";
      tip.style.transform = "translate(-50%, 0)";
    });

    if (downloadTipTimer) clearTimeout(downloadTipTimer);
    downloadTipTimer = setTimeout(
      () => {
        tip.style.opacity = "0";
        tip.style.transform = "translate(-50%, 6px)";
        clearTimeout(tip.__tmHideTimer);
        tip.__tmHideTimer = setTimeout(() => {
          tip.style.display = "none";
        }, 200);
      },
      holdMs || (state === "ok" ? 1600 : 3600)
    );
  }

  /********** 接口：一次拿三种格式的短链 **********/
  function pickFirstUrl(value) {
    if (typeof value === "string") return value;
    if (!Array.isArray(value) || !value.length) return "";
    return String(value[0] || "");
  }

  async function fetchInvoiceUrls(applyCode, regionCode) {
    const response = await fetch(DOWNLOAD_API, {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        mnClientId: SOA_CLIENT_ID,
      },
      body: JSON.stringify({ regionCode, applyCode }),
    });

    const json = await response.json();
    const data = (json && json.data) || {};
    return {
      pdf: pickFirstUrl(data.pdfUrl),
      ofd: pickFirstUrl(data.ofdUrl),
      xml: pickFirstUrl(data.xmlUrl),
    };
  }

  async function getInvoiceUrls(applyCode) {
    const cached = downloadUrlCache.get(applyCode);
    if (cached && Date.now() - cached.at < DOWNLOAD_CACHE_TTL) return cached.urls;

    let urls = await fetchInvoiceUrls(
      applyCode,
      soaRegionCode || DOWNLOAD_FALLBACK_REGION
    );

    // 页面记下的 regionCode 万一不对，退回站点一直在用的那个再试一次
    const empty = !urls.pdf && !urls.ofd && !urls.xml;
    if (empty && soaRegionCode && soaRegionCode !== DOWNLOAD_FALLBACK_REGION) {
      urls = await fetchInvoiceUrls(applyCode, DOWNLOAD_FALLBACK_REGION);
    }
    if (empty && !urls.pdf && !urls.ofd && !urls.xml) return null;

    if (downloadUrlCache.size >= DOWNLOAD_CACHE_MAX) {
      downloadUrlCache.delete(downloadUrlCache.keys().next().value);
    }
    downloadUrlCache.set(applyCode, { urls, at: Date.now() });
    return urls;
  }

  /********** 单张下载 **********/
  async function startDownload(applyCode, type = "pdf") {
    const format = DOWNLOAD_FORMAT_FIELD[type] ? type : "pdf";
    const label = DOWNLOAD_FORMAT_LABEL[format];

    // 命中缓存就地同步触发，保住用户手势（更不容易被「多次自动下载」挡掉）
    const cached = downloadUrlCache.get(applyCode);
    if (cached && Date.now() - cached.at < DOWNLOAD_CACHE_TTL) {
      const url = cached.urls[format];
      if (!url) {
        showDownloadTip("这张发票没有可取到的 " + label + " 文件", false);
        return;
      }
      triggerFileDownload(url);
      showDownloadTip("已开始下载 " + label, true);
      return;
    }

    if (downloadPending.has(applyCode)) {
      showDownloadTip("正在获取下载链接，请稍候", "progress");
      return;
    }
    downloadPending.add(applyCode);

    try {
      const urls = await getInvoiceUrls(applyCode);
      const url = urls && urls[format];

      if (!url) {
        showDownloadTip("这张发票没有可取到的 " + label + " 文件", false);
        return;
      }

      triggerFileDownload(url);
      showDownloadTip("已开始下载 " + label, true);
    } catch (error) {
      showDownloadTip("获取发票 " + label + " 失败，请稍后重试", false);
    } finally {
      downloadPending.delete(applyCode);
    }
  }

  /********** 批量下载 **********/
  // 本页所有可下载的发票：申请单号 + 面板上给人看的几列
  /* 开票客户格里是两个 div：名称 + 税号。批量面板要按客户分组上色，所以单独取出来。 */
  function getCustomerOfRow(cell) {
    if (!cell) return { customer: "", customerCode: "" };

    const parts = cell.querySelectorAll(":scope > .ellipsis");
    if (parts.length >= 2) {
      const name = normText(parts[0].innerText || parts[0].getAttribute("title"));
      const code = normText(parts[1].innerText || parts[1].getAttribute("title"));
      if (name) return { customer: name, customerCode: code };
    }

    const full = normText(cell.innerText);
    if (!full) return { customer: "", customerCode: "" };

    // 退路：整格文本形如「客户名，91410100MA444YUR45」
    const matched = full.match(/^([\s\S]*?)[，,]\s*([0-9A-Z]{15,20})$/);
    if (matched) {
      return { customer: normText(matched[1]), customerCode: matched[2] };
    }

    return { customer: full, customerCode: "" };
  }

  // 金额格的纯金额文本（去掉「数量 × 单价」那行小字），批量面板/复制都用它
  function getAmountText(cell) {
    if (!cell) return "";
    if (!cell.querySelector(":scope > .tm-qty-hint")) return normText(cell.innerText);

    const clone = cell.cloneNode(true);
    clone.querySelectorAll(".tm-qty-hint").forEach((node) => node.remove());
    return normText(clone.innerText);
  }

  /* 金额格 → 数值，明细指纹就靠它：
     · 合并开票那几行带「合」标签，getAmountText 会把字带出来 ⇒ 统一「只留数字字符」
     · 解析不出来（空行 / 还没渲染完）返回 null —— 调用方一律当「没有指纹」，不判失效、不记指纹 */
  function parseAmountNumber(text) {
    const raw = normText(text).replace(/[^\d.\-]/g, "");
    if (!raw || raw === "-" || raw === ".") return null;
    const value = Number(raw);
    return Number.isFinite(value) ? value : null;
  }

  function findRowByApplyCode(applyCode) {
    if (!applyCode || !observedTableRoot) return null;
    return (
      getBodyRows(observedTableRoot).find((tr) => getRowApplyCode(tr) === applyCode) || null
    );
  }

  /* 这一行「现在」显示的发票金额；拿不到就 null（不当作 0，免得把每行都判成被改过） */
  function readAmountNumberByCode(applyCode) {
    const tableRoot = observedTableRoot;
    if (!tableRoot) return null;

    const amountIdx = getHeaderIndexMap(tableRoot).get(AMOUNT_COLUMN_HEADER);
    if (amountIdx === undefined) return null;

    const row = findRowByApplyCode(applyCode);
    if (!row || !row.children[amountIdx]) return null;

    return parseAmountNumber(getAmountText(row.children[amountIdx]));
  }

  /* 批量清单里那行「数量 × 单价」小字（和列表金额格下面那行一模一样）。
     明细缓存没命中就先空着 —— 面板开着的期间 refreshRowHint 会把补到的数据同步进来，
     不在打开面板时主动发 44 个详情请求。 */
  function getRowQtyText(applyCode) {
    const items = getCachedDetail(applyCode);
    if (!items) return "";

    const text = buildDetailSummary(items);
    return text === "无商品明细" ? "" : text;
  }

  // 这一行的明细全不全（缺单位 / 缺数量）—— 批量清单那行小字跟着表格一起标红
  function isRowQtyIncomplete(applyCode) {
    const items = getCachedDetail(applyCode);
    return items ? isIncompleteDetail(items) : false;
  }

  /* 批量清单里的「创建人 + 时间」。
     脚本已经把这一格规范成两个 div（姓名 / 时间），并且把两段文本挂到了 td 的
     data-tm-creator-name / -time 上（prepareCreatorCell）。优先读属性——那是最准的，
     姓名留空时它还会给出「手工开票」这个显示口径；没有属性（这行还没跑过规范化）
     才退回读两个 div。 */
  function getCreatorOfRow(cell) {
    if (!cell) return { creator: "", creatorTime: "" };

    const name = cell.getAttribute("data-tm-creator-name");
    const time = cell.getAttribute("data-tm-creator-time");
    if (name || time) return { creator: name || "", creatorTime: time || "" };

    const divs = cell.querySelectorAll(":scope > div");
    if (divs.length >= 2) {
      return {
        creator: normText(divs[0].innerText),
        creatorTime: normText(divs[1].innerText),
      };
    }

    return { creator: normText(cell.innerText), creatorTime: "" };
  }

  function collectInvoiceRows() {
    const table = document.querySelector(TABLE_SELECTOR);
    if (!table) return [];

    const indexMap = getHeaderIndexMap(table);
    const sellerIdx = indexMap.get("销方公司");
    const customerIdx = indexMap.get("开票客户");
    const amountIdx = indexMap.get(AMOUNT_COLUMN_HEADER);
    const statusIdx = indexMap.get("当前状态");
    const creatorIdx = indexMap.get("创建人");
    const sourceIdx = indexMap.get("来源");
    const applyNoIdx =
      indexMap.get("申请单号") !== undefined
        ? indexMap.get("申请单号")
        : indexMap.get("申请单");

    // 表格里有勾选行就只列这些（站点以后加了行选择也能直接用上）
    const rows = getBodyRows(table);
    const selected = rows.filter((tr) =>
      tr.classList.contains("ant-table-row-selected")
    );
    const pool = selected.length ? selected : rows;

    const seen = new Set();
    const list = [];

    pool.forEach((tr) => {
      const hasLink = [...tr.querySelectorAll("a")].some(
        (a) => normText(a.innerText) === DOWNLOAD_LINK_TEXT
      );
      if (!hasLink) return;

      const applyCode = getRowApplyCode(tr);
      if (!applyCode || seen.has(applyCode)) return;
      seen.add(applyCode);

      list.push({
        applyCode,
        seller:
          sellerIdx !== undefined
            ? normText(tr.children[sellerIdx]?.innerText)
            : "",
        applyNo:
          applyNoIdx !== undefined
            ? normText(tr.children[applyNoIdx]?.innerText)
            : "",
        ...getCustomerOfRow(
          customerIdx !== undefined ? tr.children[customerIdx] : null
        ),
        amount:
          amountIdx !== undefined
            ? getAmountText(tr.children[amountIdx])
            : "",
        qtyText: getRowQtyText(applyCode),
        qtyIncomplete: isRowQtyIncomplete(applyCode),
        // 下面几列是 2026-11-03 加的：同客户同金额的几张票，只能靠这几列分辨
        status:
          statusIdx !== undefined
            ? normText(tr.children[statusIdx]?.innerText)
            : "",
        ...getCreatorOfRow(
          creatorIdx !== undefined ? tr.children[creatorIdx] : null
        ),
        source:
          sourceIdx !== undefined
            ? normText(tr.children[sourceIdx]?.innerText)
            : "",
      });
    });

    return list;
  }

  // 面板里一行怎么显示：开票客户优先，实在没有才退回销方 / 申请单号
  function getBatchLabel(item) {
    return [item.customer, item.seller, item.applyNo || item.applyCode]
      .filter(Boolean)[0] || "";
  }

  function cancelBatchDownload() {
    if (batchState) batchState.cancelled = true;
  }

  /* 打包下载：并发把选中发票的字节全取到内存 → 拼一个 zip → 单次落地。
     和逐张下载的关键差别是「不点 <a> 触发浏览器下载」，所以不受 Chrome
     「多文件下载」拦截，也不会被 IDM 逐张抢链（blob: 地址 IDM 不接管）。 */
  async function startZipDownload(format, targets) {
    const label = DOWNLOAD_FORMAT_LABEL[format];
    const metaMap = new Map(
      collectInvoiceRows().map((item) => [item.applyCode, item])
    );

    batchState = { format, total: targets.length, done: 0, cancelled: false };
    refreshBatchHeadButtons();
    showDownloadTip("正在取 " + label + " 文件 0/" + targets.length, "progress", 600000);

    const picked = []; // { index, unit, name, data }
    const usedNames = new Map();
    let cursor = 0;

    const takeNext = async () => {
      const index = cursor;
      cursor += 1;
      const applyCode = targets[index];

      let bytes = null;
      try {
        const urls = await getInvoiceUrls(applyCode);
        const url = urls && urls[format];
        if (url) bytes = await gmGetBinary(url);
      } catch (error) {
        bytes = null;
      }

      // 用户在取文件途中点了「停止」：已经取到的先不要了，直接收工
      if (!batchState || batchState.cancelled) return;

      if (bytes) {
        const item = metaMap.get(applyCode) || {};
        picked.push({
          index,
          unit: pickUnitName(item, applyCode),
          name: uniqueEntryName(buildEntryName(item, applyCode, format), usedNames),
          data: bytes,
        });
      }

      batchState.done += 1;
      refreshBatchHeadButtons();
      showDownloadTip(
        "正在取 " + label + " " + batchState.done + "/" + targets.length,
        "progress",
        600000
      );
    };

    const workerCount = Math.min(ZIP_CONCURRENCY, targets.length);
    await Promise.all(
      Array.from({ length: workerCount }, async () => {
        while (cursor < targets.length && batchState && !batchState.cancelled) {
          await takeNext();
        }
      })
    );

    const cancelled = !batchState || batchState.cancelled;
    batchState = null;
    refreshBatchHeadButtons();

    if (cancelled) {
      showDownloadTip("已停止，未生成压缩包", false);
      return;
    }
    if (!picked.length) {
      showDownloadTip("一张都没取到 " + label + "，未生成压缩包", false);
      return;
    }

    // 并发取完的顺序是乱的，按用户勾选的顺序排回去
    picked.sort((left, right) => left.index - right.index);
    showDownloadTip("正在打包 " + picked.length + " 个文件…", "progress", 600000);

    let blob;
    try {
      blob = buildZipBlob(picked);
    } catch (error) {
      showDownloadTip(
        "打包失败：" + ((error && error.message) || "未知错误"),
        false
      );
      return;
    }

    triggerFileDownload(URL.createObjectURL(blob), buildZipName(picked, format));

    const sizeMb = (blob.size / 1024 / 1024).toFixed(1);
    const skipped = targets.length - picked.length;
    if (skipped > 0) {
      showDownloadTip(
        "已打包 " + picked.length + " 张 " + label + "（" + sizeMb + "MB），" +
          skipped + " 张没取到",
        false
      );
      return;
    }
    showDownloadTip(
      "已打包 " + picked.length + " 张 " + label + "（" + sizeMb + "MB）",
      true
    );
  }

  async function startBatchDownload(type, codes, options) {
    if (batchState) return;

    const format = DOWNLOAD_FORMAT_FIELD[type] ? type : "pdf";
    const label = DOWNLOAD_FORMAT_LABEL[format];
    const targets =
      Array.isArray(codes) && codes.length
        ? codes
        : collectInvoiceRows().map((item) => item.applyCode);

    if (!targets.length) {
      showDownloadTip("没有可批量下载的发票", false);
      return;
    }

    /* 勾了「打包为 ZIP」就走打包。GM 通道不在（老版本管理器 / 被禁用）时不硬失败，
       退回逐张下载并明说原因 —— 有降级总比点了没反应强。 */
    if (options && options.zip) {
      if (typeof GM_xmlhttpRequest === "function") {
        await startZipDownload(format, targets);
        return;
      }
      showDownloadTip("打包组件不可用，已改为逐张下载", false);
    }

    batchState = { format, total: targets.length, done: 0, cancelled: false };
    refreshBatchHeadButtons();
    showDownloadTip("正在下载 " + label + " 0/" + targets.length, "progress", 600000);

    let ok = 0;
    let skipped = 0;
    let cancelled = false;

    for (let index = 0; index < targets.length; index += 1) {
      if (batchState.cancelled) {
        cancelled = true;
        break;
      }

      let url = "";
      try {
        const urls = await getInvoiceUrls(targets[index]);
        url = (urls && urls[format]) || "";
      } catch (error) {
        url = "";
      }

      if (url) {
        triggerFileDownload(url);
        ok += 1;
      } else {
        skipped += 1;
      }

      batchState.done = index + 1;
      refreshBatchHeadButtons();
      showDownloadTip(
        "正在下载 " + label + " " + (index + 1) + "/" + targets.length,
        "progress",
        600000
      );

      // 最后一张不用等；间隔给浏览器/IDM 一点处理时间
      if (index < targets.length - 1 && !batchState.cancelled) {
        await new Promise((resolve) => setTimeout(resolve, DOWNLOAD_BATCH_GAP));
      }
    }

    if (batchState.cancelled) cancelled = true;
    batchState = null;
    refreshBatchHeadButtons();

    if (cancelled) {
      showDownloadTip("已停止，已提交 " + ok + " 张 " + label, false);
      return;
    }
    if (skipped) {
      showDownloadTip(
        "已提交 " + ok + " 张 " + label + "，" + skipped + " 张没有该格式",
        false
      );
      return;
    }
    showDownloadTip("已提交 " + ok + " 张 " + label + " 下载", true);
  }

  // 什么都不拦，放站点自己的 onClick 跑一遍（弹回原来的「选择发票格式」窗口）
  function openSiteDialog(link) {
    bypassNextClick = true;
    // 兜底：万一这次 click 没进到拦截器（例如链接被重渲染），1s 后自动复位
    setTimeout(() => {
      bypassNextClick = false;
    }, 1000);
    link.click();
  }

  /********** 批量下载面板：自己勾选要下哪几张、用哪种格式 **********/
  function ensureBatchPanel() {
    const panelId = DOWNLOAD_MENU_ID + "-batch";
    let panel = document.getElementById(panelId);

    // 新旧两版并存时，同名面板可能是旧版建的（结构、样式都对不上），校验后重建
    // build 4 = 多一个「打包为 ZIP」勾选框（2026-11-12），build 3 = 8 列网格 + 表头（2026-11-03）
    if (panel && panel.dataset.tmBuild !== "4") {
      panel.remove();
      const oldStyle = document.getElementById(panelId + "-style");
      if (oldStyle) oldStyle.remove();
      panel = null;
    }
    if (panel) return panel;

    const style = document.createElement("style");
    style.id = panelId + "-style";
    style.textContent = `
      ${TM_TOKENS}
      #${panelId} {
        position: fixed; inset: 0; z-index: 2147483000; display: none;
        background: var(--tm-scrim);
        font: var(--tm-fs-md)/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif;
        color: var(--tm-text-1);
        opacity: 0;
        transition: opacity var(--tm-dur) var(--tm-ease);
      }
      #${panelId}.is-shown { opacity: 1; }
      #${panelId} * { box-sizing: border-box; }
      #${panelId} .tm-batch-box {
        position: absolute; left: 50%; top: 50%;
        transform: translate(-50%, -50%) scale(.985);
        width: 980px; max-width: 94vw; max-height: 84vh;
        display: flex; flex-direction: column;
        background: #fff; border-radius: var(--tm-r-panel);
        box-shadow: var(--tm-shadow-panel);
        opacity: 0;
        transition: opacity var(--tm-dur) var(--tm-ease),
                    transform var(--tm-dur) var(--tm-ease);
      }
      #${panelId}.is-shown .tm-batch-box {
        transform: translate(-50%, -50%) scale(1);
        opacity: 1;
      }
      @media (prefers-reduced-motion: reduce) {
        #${panelId} .tm-batch-box,
        #${panelId}.is-shown .tm-batch-box {
          transform: translate(-50%, -50%);
          transition: opacity var(--tm-dur) linear;
        }
      }
      #${panelId} .tm-batch-head {
        display: flex; align-items: center; justify-content: space-between;
        padding: 14px 18px; border-bottom: 1px solid var(--tm-line);
        font-size: var(--tm-fs-lg); font-weight: 600; line-height: 1.3;
        letter-spacing: -.01em;
      }
      #${panelId} .tm-batch-close {
        display: inline-flex; align-items: center; justify-content: center;
        width: 28px; height: 28px; margin-right: -4px; padding: 0;
        border: 0; background: none; border-radius: var(--tm-r-ctl);
        cursor: pointer; color: var(--tm-text-3); font-family: inherit; font-size: 18px; line-height: 1;
        transition: color var(--tm-dur) var(--tm-ease), background var(--tm-dur) var(--tm-ease);
      }
      #${panelId} .tm-batch-close:hover { color: #d93a3a; background: #fff1f0; }
      #${panelId} .tm-batch-formats { display: flex; align-items: center; gap: 8px; padding: 14px 18px 0; }
      #${panelId} .tm-batch-fmt-label { font-size: var(--tm-fs-sm); color: var(--tm-text-3); margin-right: 2px; }
      #${panelId} .tm-batch-fmt {
        height: 32px; padding: 0 14px; border: 1px solid var(--tm-line-2);
        border-radius: var(--tm-r-ctl);
        background: #fff; color: var(--tm-text-2); font-size: var(--tm-fs-md); cursor: pointer;
        transition: border-color var(--tm-dur) var(--tm-ease), color var(--tm-dur) var(--tm-ease),
                    background var(--tm-dur) var(--tm-ease), transform 100ms var(--tm-ease);
      }
      #${panelId} .tm-batch-fmt:hover { border-color: var(--tm-blue); color: var(--tm-blue); }
      /* 选中态用实心主色：以前浅蓝底 + 蓝字，和「悬停」几乎分不出来 */
      #${panelId} .tm-batch-fmt.is-active {
        border-color: var(--tm-blue); color: #fff; background: var(--tm-blue); font-weight: 500;
      }
      #${panelId} .tm-batch-fmt.is-active:hover { background: var(--tm-blue-dark); border-color: var(--tm-blue-dark); }
      #${panelId} .tm-batch-bar {
        display: flex; align-items: center; gap: 8px;
        padding: 12px 18px 8px; font-size: var(--tm-fs-sm); color: var(--tm-text-2);
        cursor: pointer;
      }
      #${panelId} .tm-batch-count {
        margin-left: auto; color: var(--tm-text-3); font-variant-numeric: tabular-nums;
      }
      /* 清单改成「表头 + 8 列网格」（2026-11-03 用户要求）：
         销方公司 / 开票客户 / 税号 / 金额 / 状态 / 创建人+时间 / 来源。
         列宽写死的是「内容定长」的那几列（销方简称、税号、金额、状态、时间、来源），
         只有「开票客户」是 1fr —— 它名字长短最难预料，让它吃剩余空间。
         min-width 是为了屏幕窄的时候横向滚动，而不是把列挤成一坨。 */
      #${panelId} .tm-batch-list {
        --tm-batch-grid: 20px 96px minmax(0, 1fr) 152px 96px 92px 128px 78px;
        margin: 0 18px 12px; border: 1px solid var(--tm-line);
        border-radius: var(--tm-r-card);
        overflow: auto; max-height: 44vh; min-height: 60px;
      }
      #${panelId} .tm-batch-thead,
      #${panelId} .tm-batch-item {
        display: grid; grid-template-columns: var(--tm-batch-grid);
        align-items: center; column-gap: 8px;
        min-width: 900px; padding-left: 8px; padding-right: 10px;
        /* 两边都要留这 4px，否则表头和行会错开一条竖线的宽度 */
        border-left: 4px solid transparent;
      }
      #${panelId} .tm-batch-thead {
        position: sticky; top: 0; z-index: 1;
        height: 32px; background: #fafbfc;
        border-bottom: 1px solid var(--tm-line-2);
        color: var(--tm-text-3); font-size: var(--tm-fs-sm);
        /* 滚动边缘效果：表头压住内容时给一道下投影，比 1px 硬分隔线更像「浮在上面」（§12） */
        box-shadow: 0 6px 8px -6px rgba(15, 23, 42, .18);
      }
      #${panelId} .tm-batch-thead span {
        min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
      }
      #${panelId} .tm-batch-item {
        padding-top: 8px; padding-bottom: 8px; cursor: pointer;
        border-bottom: 1px solid var(--tm-line);
        /* 同一家客户只留左边一条 4px 同色竖线，与表格里的同名标记完全一致
           （2026-10-27 统一）：整行铺淡底会和勾选框的选中态混在一起，清单一长就显花。 */
        border-left-color: var(--tm-group-color, transparent);
        transition: background var(--tm-dur) var(--tm-ease);
      }
      #${panelId} .tm-batch-item:last-child { border-bottom: none; }
      #${panelId} .tm-batch-item:hover { background: #fafbfc; }
      /* ★ 勾选态（2026-12-12 新增）：以前整行 cursor:pointer 却点不动、勾了也没任何变化，
         40 张清单里勾到哪张全靠眼睛记。现在整行可点 + 选中整行铺淡蓝。 */
      #${panelId} .tm-batch-item.is-checked { background: #e8f1ff; }
      #${panelId} .tm-batch-item.is-checked:hover { background: #dbe9ff; }
      #${panelId} .tm-batch-item.is-checked .tm-batch-item-name-text { color: var(--tm-blue-dark); }
      #${panelId} .tm-batch-item input { margin: 0; }
      /* 通用单元格：一律单行省略，全量文本塞 title */
      #${panelId} .tm-batch-c {
        min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
      }
      #${panelId} .tm-batch-item-seller { color: var(--tm-text-2); font-size: var(--tm-fs-sm); }
      /* 名称行 = 名字 + 「×N」同名角标（和表格客户格右上角那个同色同口径） */
      #${panelId} .tm-batch-item-name {
        display: flex; align-items: center; gap: 6px;
      }
      #${panelId} .tm-batch-item-name-text {
        min-width: 0; font-weight: 600; color: var(--tm-text-1);
        overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
        transition: color var(--tm-dur) var(--tm-ease);
      }
      #${panelId} .tm-batch-item-dup {
        flex: 0 0 auto; padding: 0 6px; border-radius: var(--tm-r-pill);
        font-size: var(--tm-fs-xs); line-height: 15px; font-style: normal; font-weight: 600;
        color: #fff;
      }
      #${panelId} .tm-batch-item-code {
        color: var(--tm-text-3); font-size: var(--tm-fs-sm); font-variant-numeric: tabular-nums;
      }
      /* 金额块：上行金额、下行「数量 × 单价」（和列表金额格下面那行小字同口径） */
      #${panelId} .tm-batch-item-amount {
        display: flex; flex-direction: column; align-items: flex-end; gap: 1px;
        color: var(--tm-text-2); font-variant-numeric: tabular-nums;
      }
      #${panelId} .tm-batch-item-money { font-style: normal; }
      /* 创建人 + 时间：上行姓名、下行时间（原来格子里就是上下两行，照搬） */
      #${panelId} .tm-batch-item-creator {
        display: flex; flex-direction: column; gap: 1px; line-height: 1.3;
      }
      #${panelId} .tm-batch-item-creator > b {
        min-width: 0; font-weight: 400; color: var(--tm-text-1); font-size: var(--tm-fs-sm);
        overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
      }
      #${panelId} .tm-batch-item-creator > i {
        min-width: 0; font-style: normal; color: var(--tm-text-3); font-size: var(--tm-fs-xs);
        font-variant-numeric: tabular-nums;
        overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
      }
      #${panelId} .tm-batch-item-status { color: var(--tm-text-2); font-size: var(--tm-fs-sm); }
      #${panelId} .tm-batch-item-source { color: var(--tm-text-3); font-size: var(--tm-fs-sm); }
      #${panelId} .tm-batch-item-qty {
        font-size: var(--tm-fs-xs); line-height: 1.25; color: var(--tm-text-3); white-space: nowrap;
      }
      #${panelId} .tm-batch-item-qty:empty { display: none; }
      /* 明细缺单位 / 缺数量：和表格里金额格那行同一口径，标红 */
      #${panelId} .tm-batch-item-qty.is-incomplete { color: #d93a3a; }
      #${panelId} .tm-batch-foot {
        display: flex; justify-content: flex-end; gap: 8px;
        padding: 12px 18px; border-top: 1px solid var(--tm-line);
      }
      #${panelId} .tm-batch-btn {
        height: 32px; padding: 0 16px; border-radius: var(--tm-r-ctl);
        border: 1px solid var(--tm-line-2);
        background: #fff; color: var(--tm-text-1); font-size: var(--tm-fs-md); cursor: pointer;
        transition: border-color var(--tm-dur) var(--tm-ease), color var(--tm-dur) var(--tm-ease),
                    background var(--tm-dur) var(--tm-ease), transform 100ms var(--tm-ease);
      }
      #${panelId} .tm-batch-btn:hover { border-color: var(--tm-blue); color: var(--tm-blue); }
      #${panelId} .tm-batch-btn.primary {
        background: var(--tm-blue); border-color: var(--tm-blue); color: #fff;
      }
      #${panelId} .tm-batch-btn.primary:hover {
        background: var(--tm-blue-dark); border-color: var(--tm-blue-dark); color: #fff;
      }
      #${panelId} .tm-batch-btn:disabled { cursor: not-allowed; }
      /* 「打包为 ZIP」勾选框：跟格式按钮同一行，靠右停靠 */
      #${panelId} .tm-batch-zip {
        display: inline-flex; align-items: center; gap: 6px;
        margin-left: auto; padding: 5px 8px; border-radius: var(--tm-r-ctl);
        font-size: var(--tm-fs-sm); color: var(--tm-text-2); cursor: pointer; user-select: none;
        transition: color var(--tm-dur) var(--tm-ease), background var(--tm-dur) var(--tm-ease);
      }
      #${panelId} .tm-batch-zip:hover { color: var(--tm-blue); background: var(--tm-blue-weak); }
      #${panelId} .tm-batch-zip input { margin: 0; cursor: pointer; }
      #${panelId} .tm-batch-zip input:disabled { cursor: not-allowed; }

      /* 按下反馈 + 键盘焦点（§1 / §14）：以前只有 hover，按下那一下没有任何回应 */
      #${panelId} button:active { transform: scale(.97); }
      #${panelId} button:focus-visible {
        outline: 2px solid var(--tm-blue); outline-offset: 2px;
      }
      @media (prefers-reduced-motion: reduce) {
        #${panelId} button:active { transform: none; }
      }
    `;
    document.head.appendChild(style);

    panel = document.createElement("div");
    panel.id = panelId;
    panel.dataset.tmBuild = "4";

    const box = document.createElement("div");
    box.className = "tm-batch-box";

    const head = document.createElement("div");
    head.className = "tm-batch-head";
    const title = document.createElement("span");
    title.className = "tm-batch-title";
    title.textContent = "批量下载发票";
    const close = document.createElement("button");
    close.type = "button";
    close.className = "tm-batch-close";
    close.textContent = "×";
    close.title = "关闭";
    close.setAttribute("aria-label", "关闭批量下载");
    head.append(title, close);

    const formats = document.createElement("div");
    formats.className = "tm-batch-formats";
    const formatsLabel = document.createElement("span");
    formatsLabel.className = "tm-batch-fmt-label";
    formatsLabel.textContent = "格式";
    formats.appendChild(formatsLabel);

    ["pdf", "ofd", "xml"].forEach((format) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className =
        "tm-batch-fmt" + (format === "pdf" ? " is-active" : "");
      button.dataset.format = format;
      button.textContent = DOWNLOAD_FORMAT_LABEL[format];
      button.addEventListener("click", () => {
        formats.querySelectorAll(".tm-batch-fmt").forEach((node) => {
          node.classList.toggle("is-active", node.dataset.format === format);
        });
      });
      formats.appendChild(button);
    });

    /* 「打包为 ZIP」：默认不勾（2026-11-12 用户定）—— 不勾就完全是原来的逐张下载，
       勾上才走 GM 通道取字节 + 本地拼包。 */
    const zipLabel = document.createElement("label");
    zipLabel.className = "tm-batch-zip";
    zipLabel.title =
      "勾上后不逐张下载，把选中的发票打成一个压缩包一次落地。\n" +
      "需要先把每张的文件取完再打包，比逐张下载慢一点；好处是不触发浏览器的多文件下载拦截。";
    const zipBox = document.createElement("input");
    zipBox.type = "checkbox";
    zipBox.className = "tm-batch-zip-box";
    zipBox.checked = false;
    const zipText = document.createElement("span");
    zipText.textContent = "打包为 ZIP";
    zipLabel.append(zipBox, zipText);
    formats.appendChild(zipLabel);

    const bar = document.createElement("label");
    bar.className = "tm-batch-bar";
    const allBox = document.createElement("input");
    allBox.type = "checkbox";
    allBox.className = "tm-batch-all";
    const barText = document.createElement("span");
    barText.textContent = "全选";
    const count = document.createElement("span");
    count.className = "tm-batch-count";
    bar.append(allBox, barText, count);

    const list = document.createElement("div");
    list.className = "tm-batch-list";

    const foot = document.createElement("div");
    foot.className = "tm-batch-foot";
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "tm-batch-btn tm-batch-cancel";
    cancel.textContent = "取消";
    const start = document.createElement("button");
    start.type = "button";
    start.className = "tm-batch-btn tm-batch-start primary";
    start.textContent = "开始下载";
    foot.append(cancel, start);

    box.append(head, formats, bar, list, foot);
    panel.appendChild(box);
    document.body.appendChild(panel);

    const syncCount = () => {
      const boxes = [...list.querySelectorAll(".tm-batch-item input")];
      const checked = boxes.filter((input) => input.checked).length;

      /* 勾选态同步到整行（CSS 的 .is-checked）：以前勾了只有那个 4×4 的小方框变蓝，
         行本身毫无变化，清单一长就容易勾错。 */
      list.querySelectorAll(".tm-batch-item").forEach((row) => {
        const input = row.querySelector("input");
        row.classList.toggle("is-checked", !!(input && input.checked));
      });

      count.textContent = "已选 " + checked + "/" + boxes.length;
      allBox.checked = checked > 0 && checked === boxes.length;
      allBox.indeterminate = checked > 0 && checked < boxes.length;

      const disabled = checked === 0;
      start.disabled = disabled;
      start.style.opacity = disabled ? ".5" : "1";
      start.style.cursor = disabled ? "not-allowed" : "pointer";
    };

    allBox.addEventListener("change", () => {
      list.querySelectorAll(".tm-batch-item input").forEach((input) => {
        input.checked = allBox.checked;
      });
      syncCount();
    });

    list.addEventListener("change", syncCount);

    /* 整行可点（2026-12-12）：CSS 里 cursor:pointer 承诺了「整行能点」，
       实际以前只有那个 4×4 的小方框能点 —— 承诺和现实不符（§16 mapping）。 */
    list.addEventListener("click", (event) => {
      if (event.target?.closest?.("input")) return; // 点勾选框本身走原生 change
      const row = event.target?.closest?.(".tm-batch-item");
      if (!row) return;
      /* 只有「这次点击落在用户正在拖的选区里」才放行 —— 不能用
         `String(getSelection())` 粗略判断：页面上别处留着旧选区时也会误判成在选字，
         整行点击就全失灵了。 */
      const sel = window.getSelection && window.getSelection();
      if (sel && !sel.isCollapsed && sel.containsNode && sel.containsNode(row, true)) return;
      const input = row.querySelector('input[type="checkbox"]');
      if (!input) return;
      input.checked = !input.checked;
      syncCount();
    });

    const hide = () => {
      /* 退场只撤 is-shown，display 等淡出结束再关。
         200ms 内又被打开也没事：show 里 clearTimeout + 重新加回 is-shown（§3 可打断）。 */
      panel.classList.remove("is-shown");
      clearTimeout(panel.__tmHideTimer);
      panel.__tmHideTimer = setTimeout(() => {
        panel.style.display = "none";
      }, 200);
    };

    const show = () => {
      clearTimeout(panel.__tmHideTimer);
      panel.style.display = "block";
      // 同一帧加 is-shown 不触发过渡，必须等下一帧
      requestAnimationFrame(() => panel.classList.add("is-shown"));
    };

    panel.tmShow = show;

    close.addEventListener("click", hide);
    cancel.addEventListener("click", hide);
    panel.addEventListener("mousedown", (event) => {
      if (event.target === panel) hide();
    });

    // ESC 关面板。只在自己开着的时候拦，别把按键连带吞给站点。
    document.addEventListener(
      "keydown",
      (event) => {
        if (event.key !== "Escape" && event.key !== "Esc") return;
        if (panel.style.display === "none") return;
        event.preventDefault();
        event.stopPropagation();
        hide();
      },
      true
    );

    // 勾了打包，按钮文案跟着变，免得以为还是逐张下
    zipBox.addEventListener("change", () => {
      start.textContent = zipBox.checked ? "开始打包" : "开始下载";
    });

    start.addEventListener("click", () => {
      const codes = [...list.querySelectorAll(".tm-batch-item input")]
        .filter((input) => input.checked)
        .map((input) => input.value);
      if (!codes.length) return;

      const active = formats.querySelector(".tm-batch-fmt.is-active");
      const format = active ? active.dataset.format : "pdf";

      hide();
      startBatchDownload(format, codes, { zip: zipBox.checked });
    });

    panel.tmSyncCount = syncCount;
    return panel;
  }

  /* 批量面板的分组色条已并入表格那套（buildCustomerColorMarks），
     原来按「首次出现顺序」取号的 BATCH_GROUP_COLORS 已删除：
     顺序取号会导致同一个客户在列表和清单里颜色不一致。 */

  /* 清单表头（2026-11-03 用户指定列序）：销方公司 → 开票客户 → 税号 → 金额
     → 状态 → 创建人+时间 → 来源。第一格是复选框列，留空（全选在上面那条 bar 里）。
     列序写死不跟表格的拖拽顺序联动：清单只放这 7 列，位置固定才方便逐行扫。 */
  const BATCH_HEAD_LABELS = [
    { label: "销方公司", className: "tm-batch-item-seller" },
    { label: "开票客户", className: "tm-batch-item-name" },
    { label: "税号", className: "tm-batch-item-code" },
    { label: "金额", className: "tm-batch-item-amount" },
    { label: "状态", className: "tm-batch-item-status" },
    { label: "创建人 / 时间", className: "tm-batch-item-creator" },
    { label: "来源", className: "tm-batch-item-source" },
  ];

  function buildBatchHeadRow() {
    const head = document.createElement("div");
    head.className = "tm-batch-thead";

    head.appendChild(document.createElement("span"));
    BATCH_HEAD_LABELS.forEach((column) => {
      const cell = document.createElement("span");
      cell.className = column.className;
      cell.textContent = column.label;
      head.appendChild(cell);
    });

    return head;
  }

  function openBatchPanel() {
    const items = collectInvoiceRows();
    if (!items.length) {
      showDownloadTip("没有可批量下载的发票", false);
      return;
    }

    const panel = ensureBatchPanel();
    const title = panel.querySelector(".tm-batch-title");
    const list = panel.querySelector(".tm-batch-list");

    title.textContent = "批量下载发票（共 " + items.length + " 张）";
    list.textContent = "";
    list.appendChild(buildBatchHeadRow());

    // 同一家客户在清单里用同一个色条，而且要求和列表里「一模一样」。
    // 只靠哈希还差一步：撞色时要顺延一格，顺延结果取决于「这一屏有哪几个重复组」，
    // 表格按 50 行算、清单只有 44 张（没下下载链接的行不在清单里），
    // 两边的组集合不同就会把顺延结果算歪 —— 2026-10-27 实测 7 组里有 2 组错开。
    // 所以这里不自己算：直接拿表格这一屏的客户 key 走同一个分配函数
    // （paintDuplicateCustomers 用的也是它，同样的 key、同样的排序），
    // 算出来必然和列表里一致。清单里是蓝的，回到列表里也是蓝的。
    const colorKeyOf = (item) => customerColorKey(item.customer, item.customerCode);
    const colorTableRoot = observedTableRoot || document.querySelector(TABLE_SELECTOR);
    const colorCustomerIdx = colorTableRoot
      ? getHeaderIndexMap(colorTableRoot).get("开票客户")
      : undefined;
    const screenKeys =
      colorTableRoot && colorCustomerIdx !== undefined
        ? getBodyRows(colorTableRoot).map((tr) =>
            readCustomerKey(tr.children[colorCustomerIdx])
          )
        : [];
    const colorMarks = buildCustomerColorMarks(
      screenKeys.length ? screenKeys : items.map(colorKeyOf)
    );

    items.forEach((item) => {
      /* 行必须是 div 不能是 label（2026-12-13 修）：行里装着 checkbox，
         用 label 会有两条勾选路径同时生效 —— label 的原生激活行为 + 下面
         list 上那个整行点击委托，一次点击勾上又被翻回去，实测怎么点都选不中。
         现在整行点击只走 JS 一条路，语义也更明确。 */
      const row = document.createElement("div");
      row.className = "tm-batch-item";
      // 明细后到（refreshRowHint）时要按申请单号回填数量小字
      row.dataset.applyCode = item.applyCode;

      // 显示的是替换后的客户名（和页面上看到的一致），但配色按「原名 + 税号」算，
      // 替换只是换个叫法，同一家还是同一家，得和列表里一个色
      const customer = safeReplaceText(item.customer || "");
      const fallback = item.seller || item.applyNo || item.applyCode;
      const shown = customer || fallback;

      const mark = colorMarks.get(colorKeyOf(item));
      if (mark) row.style.setProperty("--tm-group-color", mark.color);

      const box = document.createElement("input");
      box.type = "checkbox";
      box.value = item.applyCode;
      // 2026-11-03 用户要求：打开清单默认一张都不勾，要下哪张自己点
      box.checked = false;

      /* ① 销方公司 */
      const seller = document.createElement("span");
      seller.className = "tm-batch-c tm-batch-item-seller";
      seller.textContent = safeReplaceText(item.seller || "");
      seller.title = item.seller || "";

      /* ② 开票客户（名字 + 「×N」同名角标） */
      const name = document.createElement("span");
      name.className = "tm-batch-c tm-batch-item-name";

      const nameText = document.createElement("b");
      nameText.className = "tm-batch-item-name-text";
      nameText.textContent = shown;
      nameText.title = customer || item.customer || "";
      name.appendChild(nameText);

      /* 「×N」同名角标（2026-10-28 用户要求）：这张清单里有几张是同一家客户。
         数据来源和表格客户格右上角那个 ×N 完全同一套（buildCustomerColorMarks
         只收出现 ≥2 次的组，颜色也是同一个色号），所以在列表和清单里对得上。 */
      if (mark) {
        const dup = document.createElement("em");
        dup.className = "tm-batch-item-dup";
        dup.textContent = "×" + mark.count;
        dup.style.background = mark.color;
        dup.title = `这一批里有 ${mark.count} 张是同一家客户`;
        name.appendChild(dup);
      }

      /* ③ 税号 */
      const code = document.createElement("span");
      code.className = "tm-batch-c tm-batch-item-code";
      code.textContent = item.customerCode || "";
      code.title = item.customerCode || "";

      /* ④ 金额块：上行金额，下行「数量 × 单价」（与列表里金额格下面那行小字一致） */
      const amount = document.createElement("span");
      amount.className = "tm-batch-item-amount";

      const money = document.createElement("span");
      money.className = "tm-batch-item-money";
      money.textContent = item.amount;

      const qty = document.createElement("span");
      qty.className =
        "tm-batch-item-qty" + (item.qtyIncomplete ? " is-incomplete" : "");
      qty.textContent = item.qtyText || "";

      amount.append(money, qty);

      /* ⑤ 状态（表格里那一格已经过文案替换，显示的就是这里读到的文本） */
      const status = document.createElement("span");
      status.className = "tm-batch-c tm-batch-item-status";
      status.textContent = item.status || "";
      status.title = item.status || "";

      /* ⑥ 创建人 + 时间：上行姓名、下行时间 */
      const creator = document.createElement("span");
      creator.className = "tm-batch-c tm-batch-item-creator";

      const creatorName = document.createElement("b");
      creatorName.textContent = item.creator || "";

      const creatorTime = document.createElement("i");
      creatorTime.textContent = item.creatorTime || "";

      creator.append(creatorName, creatorTime);
      creator.title = [item.creator, item.creatorTime]
        .filter(Boolean)
        .join(" ");

      /* ⑦ 来源 */
      const source = document.createElement("span");
      source.className = "tm-batch-c tm-batch-item-source";
      source.textContent = item.source || "";
      source.title = item.source || "";

      /* 整行的悬停提示：列宽有限，长名字 / 长状态在格子里都会省略，
         全量（含清单里没有单独占列的申请单号）放这儿，鼠标停一下就全能看全。 */
      row.title = [
        item.seller,
        customer || item.customer,
        item.customerCode,
        item.amount,
        item.qtyText,
        item.status,
        [item.creator, item.creatorTime].filter(Boolean).join(" "),
        item.source,
        item.applyNo || item.applyCode,
      ]
        .filter(Boolean)
        .join(" ｜ ");

      row.append(box, seller, name, code, amount, status, creator, source);
      list.appendChild(row);
    });

    if (panel.tmShow) panel.tmShow();
    else panel.style.display = "block";
    list.scrollTop = 0;
    if (panel.tmSyncCount) panel.tmSyncCount();
  }

  /* 明细是异步补的：面板开着的时候，那行数据后到了就把「数量 × 单价」补上去。
     用遍历而不是属性选择器 —— 申请单号里带特殊字符时选择器容易出岔子。 */
  function syncBatchRowQty(applyCode) {
    if (!applyCode) return;

    const panel = document.getElementById(DOWNLOAD_MENU_ID + "-batch");
    if (!panel || panel.style.display === "none") return;

    let target = null;
    for (const row of panel.querySelectorAll(".tm-batch-item")) {
      if (row.dataset.applyCode === applyCode) {
        target = row;
        break;
      }
    }
    if (!target) return;

    const node = target.querySelector(".tm-batch-item-qty");
    if (!node) return;

    const text = getRowQtyText(applyCode);
    if (node.textContent !== text) node.textContent = text;
    node.classList.toggle("is-incomplete", isRowQtyIncomplete(applyCode));
  }

  /********** 悬浮提示：让人知道能点、也能右键 **********/
  const HOVER_TIP_ID = DOWNLOAD_MENU_ID + "-hover";
  let hoverTipTimer = null;

  function hideHoverTip() {
    if (hoverTipTimer) {
      clearTimeout(hoverTipTimer);
      hoverTipTimer = null;
    }
    const tip = document.getElementById(HOVER_TIP_ID);
    if (tip) tip.style.display = "none";
  }

  function showHoverTip(link) {
    let tip = document.getElementById(HOVER_TIP_ID);

    if (!tip) {
      tip = document.createElement("div");
      tip.id = HOVER_TIP_ID;
      Object.assign(tip.style, {
        position: "fixed",
        zIndex: "2147483500",
        display: "none",
        padding: "8px 10px",
        borderRadius: "8px",
        background: "rgba(17,24,39,.94)",
        color: "#fff",
        fontSize: "12px",
        lineHeight: "18px",
        boxShadow: "0 8px 20px rgba(0,0,0,.22)",
        pointerEvents: "none",
        whiteSpace: "nowrap",
        fontFamily:
          '-apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif',
      });
      tip.innerHTML =
        "<b>左键</b>：直接下载 PDF<br><b>右键</b>：选格式 / 原弹窗";
      document.body.appendChild(tip);
    }

    tip.style.display = "block";
    tip.style.left = "0px";
    tip.style.top = "0px";

    const rect = link.getBoundingClientRect();
    const tipRect = tip.getBoundingClientRect();
    const gap = 6;

    let left = rect.left + rect.width / 2 - tipRect.width / 2;
    left = Math.max(8, Math.min(left, window.innerWidth - tipRect.width - 8));

    let top = rect.bottom + gap;
    if (top + tipRect.height > window.innerHeight - 8) {
      top = Math.max(8, rect.top - tipRect.height - gap);
    }

    tip.style.left = Math.round(left) + "px";
    tip.style.top = Math.round(top) + "px";
  }

  document.addEventListener(
    "mouseover",
    (event) => {
      if (!enabled) return;

      const link = getDownloadLink(event.target);
      if (!link) return;
      if (event.relatedTarget && link.contains(event.relatedTarget)) return;

      hideHoverTip();
      hoverTipTimer = setTimeout(() => {
        hoverTipTimer = null;
        if (link.isConnected) showHoverTip(link);
      }, 350);
    },
    true
  );

  document.addEventListener(
    "mouseout",
    (event) => {
      const link = getDownloadLink(event.target);
      if (!link) return;
      if (event.relatedTarget && link.contains(event.relatedTarget)) return;
      hideHoverTip();
    },
    true
  );

  /********** 右键菜单 **********/
  function isMenuVisible() {
    const menu = document.getElementById(DOWNLOAD_MENU_ID);
    return !!menu && menu.style.display !== "none";
  }

  function hideDownloadMenu() {
    const menu = document.getElementById(DOWNLOAD_MENU_ID);
    if (!menu || menu.style.display === "none") {
      menuTargetLink = null;
      return;
    }
    /* 退场：立刻断掉指针事件（否则淡出的 140ms 里它还会挡住下面的点击），
       再让 class 撤掉做淡出，display 收尾。 */
    menu.classList.remove("is-shown");
    menu.style.pointerEvents = "none";
    clearTimeout(menu.__tmHideTimer);
    menu.__tmHideTimer = setTimeout(() => {
      menu.style.display = "none";
      menu.style.pointerEvents = "";
    }, 140);
    menuTargetLink = null;
  }

  function buildMenuItem(label, hint, type) {
    const item = document.createElement("div");
    item.className = "tm-inv-menu-item";
    item.dataset.type = type;

    const text = document.createElement("span");
    text.className = "tm-inv-menu-label";
    text.textContent = label;
    item.appendChild(text);

    if (hint) {
      const note = document.createElement("span");
      note.className = "tm-inv-menu-hint";
      note.textContent = hint;
      item.appendChild(note);
    }
    return item;
  }

  /******************** 8.7) 发票二维码：指向票易通官方下载页 ********************/
  /* 客户扫码后落在票易通「发票管家」页，票面信息 + PDF / OFD / XML 三个按钮自选（2026-12-09 实测链路）：
       ① 发票号码：SOA 接口不给，只能对 PDF 短链发 Range 请求，读落地响应头 Content-Disposition 的 filename；
       ② 用发票号码查票易通公开接口（无需登录）→ 拿票面全字段，顺带确认这张票在票易通侧确实存在；
       ③ 组 JSON → AES-128-ECB + PKCS7 → base64 → 拼 h5.yipiaoyun.com 链接 → 画二维码。
     ⚠️ 下面这个 key 取自票易通 H5 前端包（不是我们能控制的接口）；他们改版换 key ⇒ 生成的链接会报
        「未获取到发票下载信息」，届时按 `topics/wanxin-userscripts.md` 里的记录重新取一次即可。 */
  const YPY_H5_PREFIX =
    "https://h5.yipiaoyun.com/mobile/#/pages/invoice-download/index?data=";
  const YPY_AES_KEY = "Xforce#invoice%K";
  const YPY_LOOKUP_API =
    "https://proxy.yipiaoyun.com/kaipiao-app/H5/getInvoiceByCodeAndNo";
  // 美年租户号（跨门诊部通用，实测 4 张含「长垣美年」全部命中）
  const YPY_SELLER_GROUP_ID = "6648328862678663170";
  const QR_PANEL_ID = "tm-invoice-qr-panel";
  const qrLinkCache = new Map(); // applyCode → { url, invoice, at }

  /* ---- AES-128 / ECB / PKCS7（只做加密；S 盒运行时生成） ----
     FIPS-197 标准向量与票易通官方样例密文双重校验过，不是抄来未验的代码。 */
  const AES128ECB = (() => {
    const sbox = new Uint8Array(256);
    const inv = new Uint8Array(256);
    const exp = new Uint8Array(255);
    const log = new Uint8Array(256);

    (function buildTables() {
      const xtime0 = (a) => ((a << 1) ^ (a & 0x80 ? 0x1b : 0)) & 0xff;
      let x = 1;
      for (let i = 0; i < 255; i += 1) {
        exp[i] = x;
        log[x] = i;
        x ^= xtime0(x); // 生成元 3
      }
      inv[0] = 0;
      for (let i = 1; i < 256; i += 1) inv[i] = exp[(255 - log[i]) % 255];
      const rotl8 = (v, n) => ((v << n) | (v >>> (8 - n))) & 0xff;
      for (let i = 0; i < 256; i += 1) {
        const v = inv[i];
        sbox[i] =
          (v ^ rotl8(v, 1) ^ rotl8(v, 2) ^ rotl8(v, 3) ^ rotl8(v, 4) ^ 0x63) &
          0xff;
      }
    })();

    const xtime = (a) => ((a << 1) ^ (a & 0x80 ? 0x1b : 0)) & 0xff;

    function expandKey(key) {
      const w = new Uint8Array(176);
      w.set(key);
      let rcon = 1;
      for (let i = 16; i < 176; i += 4) {
        let t0 = w[i - 4];
        let t1 = w[i - 3];
        let t2 = w[i - 2];
        let t3 = w[i - 1];
        if (i % 16 === 0) {
          const first = t0;
          t0 = sbox[t1] ^ rcon;
          t1 = sbox[t2];
          t2 = sbox[t3];
          t3 = sbox[first];
          rcon = xtime(rcon);
        }
        w[i] = w[i - 16] ^ t0;
        w[i + 1] = w[i - 15] ^ t1;
        w[i + 2] = w[i - 14] ^ t2;
        w[i + 3] = w[i - 13] ^ t3;
      }
      return w;
    }

    function encryptBlock(w, input, out, off) {
      const s = new Uint8Array(16);
      for (let i = 0; i < 16; i += 1) s[i] = input[i] ^ w[i];

      for (let round = 1; round <= 10; round += 1) {
        for (let i = 0; i < 16; i += 1) s[i] = sbox[s[i]];

        // ShiftRows：第 r 行循环左移 r（状态按 列优先 s[r + 4c] 存）
        const shifted = new Uint8Array(16);
        for (let c = 0; c < 4; c += 1) {
          for (let r = 0; r < 4; r += 1) {
            shifted[4 * c + r] = s[4 * ((c + r) % 4) + r];
          }
        }
        s.set(shifted);

        if (round !== 10) {
          for (let c = 0; c < 4; c += 1) {
            const a0 = s[4 * c];
            const a1 = s[4 * c + 1];
            const a2 = s[4 * c + 2];
            const a3 = s[4 * c + 3];
            s[4 * c] = xtime(a0) ^ (xtime(a1) ^ a1) ^ a2 ^ a3;
            s[4 * c + 1] = a0 ^ xtime(a1) ^ (xtime(a2) ^ a2) ^ a3;
            s[4 * c + 2] = a0 ^ a1 ^ xtime(a2) ^ (xtime(a3) ^ a3);
            s[4 * c + 3] = (xtime(a0) ^ a0) ^ a1 ^ a2 ^ xtime(a3);
          }
        }

        for (let i = 0; i < 16; i += 1) s[i] ^= w[round * 16 + i];
      }
      for (let i = 0; i < 16; i += 1) out[off + i] = s[i];
    }

    function encryptBytes(plain, keyStr) {
      const key = new Uint8Array(16);
      for (let i = 0; i < 16; i += 1) key[i] = keyStr.charCodeAt(i) & 0xff;
      const w = expandKey(key);

      const pad = 16 - (plain.length % 16);
      const buf = new Uint8Array(plain.length + pad);
      buf.set(plain);
      buf.fill(pad, plain.length);

      const out = new Uint8Array(buf.length);
      for (let off = 0; off < buf.length; off += 16) {
        encryptBlock(w, buf.subarray(off, off + 16), out, off);
      }
      return out;
    }

    return { encryptBytes };
  })();

  function utf8Bytes(text) {
    if (typeof TextEncoder === "function") return new TextEncoder().encode(text);
    const out = [];
    for (let i = 0; i < text.length; i += 1) {
      let code = text.charCodeAt(i);
      if (code < 0x80) out.push(code);
      else if (code < 0x800) out.push(0xc0 | (code >> 6), 0x80 | (code & 63));
      else out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
    }
    return new Uint8Array(out);
  }

  function bytesToBase64(bytes) {
    let binary = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  /* ---- 二维码编码器：qrcode-generator（MIT，Kazuhiko Arase）压缩后内联 ----
     不引 CDN —— 跟「自己拼 ZIP」同一个理由：干活用的脚本不能赌网络。 */
  /* eslint-disable */
  /* qrcode-generator 1.4.4 (MIT) —— Copyright (c) 2009 Kazuhiko Arase
     https://github.com/kazuhikoarase/qrcode-generator ｜ 已压缩（变量名 mangle），逻辑未改。
     'QR Code' is a registered trademark of DENSO WAVE INCORPORATED. */
var qrcode = function() {
  var t = function(t, r) {
    var e = t, n = g[r], o = null, i = 0, a = null, u = [], f = {}, c = function(t, r) {
      o = function(t) {
        for (var r = new Array(t), e = 0; e < t; e += 1) {
          r[e] = new Array(t);
          for (var n = 0; n < t; n += 1) {
            r[e][n] = null;
          }
        }
        return r;
      }(i = 4 * e + 17), l(0, 0), l(i - 7, 0), l(0, i - 7), s(), h(), d(t, r), e >= 7 && v(t), 
      null == a && (a = p(e, n, u)), w(a, r);
    }, l = function(t, r) {
      for (var e = -1; e <= 7; e += 1) {
        if (!(t + e <= -1 || i <= t + e)) {
          for (var n = -1; n <= 7; n += 1) {
            r + n <= -1 || i <= r + n || (o[t + e][r + n] = 0 <= e && e <= 6 && (0 == n || 6 == n) || 0 <= n && n <= 6 && (0 == e || 6 == e) || 2 <= e && e <= 4 && 2 <= n && n <= 4);
          }
        }
      }
    }, h = function() {
      for (var t = 8; t < i - 8; t += 1) {
        null == o[t][6] && (o[t][6] = t % 2 == 0);
      }
      for (var r = 8; r < i - 8; r += 1) {
        null == o[6][r] && (o[6][r] = r % 2 == 0);
      }
    }, s = function() {
      for (var t = B.getPatternPosition(e), r = 0; r < t.length; r += 1) {
        for (var n = 0; n < t.length; n += 1) {
          var i = t[r], a = t[n];
          if (null == o[i][a]) {
            for (var u = -2; u <= 2; u += 1) {
              for (var f = -2; f <= 2; f += 1) {
                o[i + u][a + f] = -2 == u || 2 == u || -2 == f || 2 == f || 0 == u && 0 == f;
              }
            }
          }
        }
      }
    }, v = function(t) {
      for (var r = B.getBCHTypeNumber(e), n = 0; n < 18; n += 1) {
        var a = !t && 1 == (r >> n & 1);
        o[Math.floor(n / 3)][n % 3 + i - 8 - 3] = a;
      }
      for (n = 0; n < 18; n += 1) {
        a = !t && 1 == (r >> n & 1);
        o[n % 3 + i - 8 - 3][Math.floor(n / 3)] = a;
      }
    }, d = function(t, r) {
      for (var e = n << 3 | r, a = B.getBCHTypeInfo(e), u = 0; u < 15; u += 1) {
        var f = !t && 1 == (a >> u & 1);
        u < 6 ? o[u][8] = f : u < 8 ? o[u + 1][8] = f : o[i - 15 + u][8] = f;
      }
      for (u = 0; u < 15; u += 1) {
        f = !t && 1 == (a >> u & 1);
        u < 8 ? o[8][i - u - 1] = f : u < 9 ? o[8][15 - u - 1 + 1] = f : o[8][15 - u - 1] = f;
      }
      o[i - 8][8] = !t;
    }, w = function(t, r) {
      for (var e = -1, n = i - 1, a = 7, u = 0, f = B.getMaskFunction(r), c = i - 1; c > 0; c -= 2) {
        for (6 == c && (c -= 1); ;) {
          for (var g = 0; g < 2; g += 1) {
            if (null == o[n][c - g]) {
              var l = !1;
              u < t.length && (l = 1 == (t[u] >>> a & 1)), f(n, c - g) && (l = !l), o[n][c - g] = l, 
              -1 == (a -= 1) && (u += 1, a = 7);
            }
          }
          if ((n += e) < 0 || i <= n) {
            n -= e, e = -e;
            break;
          }
        }
      }
    }, p = function(t, r, e) {
      for (var n = A.getRSBlocks(t, r), o = b(), i = 0; i < e.length; i += 1) {
        var a = e[i];
        o.put(a.getMode(), 4), o.put(a.getLength(), B.getLengthInBits(a.getMode(), t)), 
        a.write(o);
      }
      var u = 0;
      for (i = 0; i < n.length; i += 1) {
        u += n[i].dataCount;
      }
      if (o.getLengthInBits() > 8 * u) {
        throw "code length overflow. (" + o.getLengthInBits() + ">" + 8 * u + ")";
      }
      for (o.getLengthInBits() + 4 <= 8 * u && o.put(0, 4); o.getLengthInBits() % 8 != 0; ) {
        o.putBit(!1);
      }
      for (;!(o.getLengthInBits() >= 8 * u || (o.put(236, 8), o.getLengthInBits() >= 8 * u)); ) {
        o.put(17, 8);
      }
      return function(t, r) {
        for (var e = 0, n = 0, o = 0, i = new Array(r.length), a = new Array(r.length), u = 0; u < r.length; u += 1) {
          var f = r[u].dataCount, c = r[u].totalCount - f;
          n = Math.max(n, f), o = Math.max(o, c), i[u] = new Array(f);
          for (var g = 0; g < i[u].length; g += 1) {
            i[u][g] = 255 & t.getBuffer()[g + e];
          }
          e += f;
          var l = B.getErrorCorrectPolynomial(c), h = k(i[u], l.getLength() - 1).mod(l);
          for (a[u] = new Array(l.getLength() - 1), g = 0; g < a[u].length; g += 1) {
            var s = g + h.getLength() - a[u].length;
            a[u][g] = s >= 0 ? h.getAt(s) : 0;
          }
        }
        var v = 0;
        for (g = 0; g < r.length; g += 1) {
          v += r[g].totalCount;
        }
        var d = new Array(v), w = 0;
        for (g = 0; g < n; g += 1) {
          for (u = 0; u < r.length; u += 1) {
            g < i[u].length && (d[w] = i[u][g], w += 1);
          }
        }
        for (g = 0; g < o; g += 1) {
          for (u = 0; u < r.length; u += 1) {
            g < a[u].length && (d[w] = a[u][g], w += 1);
          }
        }
        return d;
      }(o, n);
    };
    f.addData = function(t, r) {
      var e = null;
      switch (r = r || "Byte") {
       case "Numeric":
        e = M(t);
        break;

       case "Alphanumeric":
        e = x(t);
        break;

       case "Byte":
        e = m(t);
        break;

       case "Kanji":
        e = L(t);
        break;

       default:
        throw "mode:" + r;
      }
      u.push(e), a = null;
    }, f.isDark = function(t, r) {
      if (t < 0 || i <= t || r < 0 || i <= r) {
        throw t + "," + r;
      }
      return o[t][r];
    }, f.getModuleCount = function() {
      return i;
    }, f.make = function() {
      if (e < 1) {
        for (var t = 1; t < 40; t++) {
          for (var r = A.getRSBlocks(t, n), o = b(), i = 0; i < u.length; i++) {
            var a = u[i];
            o.put(a.getMode(), 4), o.put(a.getLength(), B.getLengthInBits(a.getMode(), t)), 
            a.write(o);
          }
          var g = 0;
          for (i = 0; i < r.length; i++) {
            g += r[i].dataCount;
          }
          if (o.getLengthInBits() <= 8 * g) {
            break;
          }
        }
        e = t;
      }
      c(!1, function() {
        for (var t = 0, r = 0, e = 0; e < 8; e += 1) {
          c(!0, e);
          var n = B.getLostPoint(f);
          (0 == e || t > n) && (t = n, r = e);
        }
        return r;
      }());
    }, f.createTableTag = function(t, r) {
      t = t || 2;
      var e = "";
      e += '<table style="', e += " border-width: 0px; border-style: none;", e += " border-collapse: collapse;", 
      e += " padding: 0px; margin: " + (r = void 0 === r ? 4 * t : r) + "px;", e += '">', 
      e += "<tbody>";
      for (var n = 0; n < f.getModuleCount(); n += 1) {
        e += "<tr>";
        for (var o = 0; o < f.getModuleCount(); o += 1) {
          e += '<td style="', e += " border-width: 0px; border-style: none;", e += " border-collapse: collapse;", 
          e += " padding: 0px; margin: 0px;", e += " width: " + t + "px;", e += " height: " + t + "px;", 
          e += " background-color: ", e += f.isDark(n, o) ? "#000000" : "#ffffff", e += ";", 
          e += '"/>';
        }
        e += "</tr>";
      }
      return e += "</tbody>", e += "</table>";
    }, f.createSvgTag = function(t, r, e, n) {
      var o = {};
      "object" == typeof arguments[0] && (t = (o = arguments[0]).cellSize, r = o.margin, 
      e = o.alt, n = o.title), t = t || 2, r = void 0 === r ? 4 * t : r, (e = "string" == typeof e ? {
        text: e
      } : e || {}).text = e.text || null, e.id = e.text ? e.id || "qrcode-description" : null, 
      (n = "string" == typeof n ? {
        text: n
      } : n || {}).text = n.text || null, n.id = n.text ? n.id || "qrcode-title" : null;
      var i, a, u, c, g = f.getModuleCount() * t + 2 * r, l = "";
      for (c = "l" + t + ",0 0," + t + " -" + t + ",0 0,-" + t + "z ", l += '<svg version="1.1" xmlns="http://www.w3.org/2000/svg"', 
      l += o.scalable ? "" : ' width="' + g + 'px" height="' + g + 'px"', l += ' viewBox="0 0 ' + g + " " + g + '" ', 
      l += ' preserveAspectRatio="xMinYMin meet"', l += n.text || e.text ? ' role="img" aria-labelledby="' + y([ n.id, e.id ].join(" ").trim()) + '"' : "", 
      l += ">", l += n.text ? '<title id="' + y(n.id) + '">' + y(n.text) + "</title>" : "", 
      l += e.text ? '<description id="' + y(e.id) + '">' + y(e.text) + "</description>" : "", 
      l += '<rect width="100%" height="100%" fill="white" cx="0" cy="0"/>', l += '<path d="', 
      a = 0; a < f.getModuleCount(); a += 1) {
        for (u = a * t + r, i = 0; i < f.getModuleCount(); i += 1) {
          f.isDark(a, i) && (l += "M" + (i * t + r) + "," + u + c);
        }
      }
      return l += '" stroke="transparent" fill="black"/>', l += "</svg>";
    }, f.createDataURL = function(t, r) {
      t = t || 2, r = void 0 === r ? 4 * t : r;
      var e = f.getModuleCount() * t + 2 * r, n = r, o = e - r;
      return I(e, e, function(r, e) {
        if (n <= r && r < o && n <= e && e < o) {
          var i = Math.floor((r - n) / t), a = Math.floor((e - n) / t);
          return f.isDark(a, i) ? 0 : 1;
        }
        return 1;
      });
    }, f.createImgTag = function(t, r, e) {
      t = t || 2, r = void 0 === r ? 4 * t : r;
      var n = f.getModuleCount() * t + 2 * r, o = "";
      return o += "<img", o += ' src="', o += f.createDataURL(t, r), o += '"', o += ' width="', 
      o += n, o += '"', o += ' height="', o += n, o += '"', e && (o += ' alt="', o += y(e), 
      o += '"'), o += "/>";
    };
    var y = function(t) {
      for (var r = "", e = 0; e < t.length; e += 1) {
        var n = t.charAt(e);
        switch (n) {
         case "<":
          r += "&lt;";
          break;

         case ">":
          r += "&gt;";
          break;

         case "&":
          r += "&amp;";
          break;

         case '"':
          r += "&quot;";
          break;

         default:
          r += n;
        }
      }
      return r;
    };
    return f.createASCII = function(t, r) {
      if ((t = t || 1) < 2) {
        return function(t) {
          t = void 0 === t ? 2 : t;
          var r, e, n, o, i, a = 1 * f.getModuleCount() + 2 * t, u = t, c = a - t, g = {
            "██": "█",
            "█ ": "▀",
            " █": "▄",
            "  ": " "
          }, l = {
            "██": "▀",
            "█ ": "▀",
            " █": " ",
            "  ": " "
          }, h = "";
          for (r = 0; r < a; r += 2) {
            for (n = Math.floor((r - u) / 1), o = Math.floor((r + 1 - u) / 1), e = 0; e < a; e += 1) {
              i = "█", u <= e && e < c && u <= r && r < c && f.isDark(n, Math.floor((e - u) / 1)) && (i = " "), 
              u <= e && e < c && u <= r + 1 && r + 1 < c && f.isDark(o, Math.floor((e - u) / 1)) ? i += " " : i += "█", 
              h += t < 1 && r + 1 >= c ? l[i] : g[i];
            }
            h += "\n";
          }
          return a % 2 && t > 0 ? h.substring(0, h.length - a - 1) + Array(a + 1).join("▀") : h.substring(0, h.length - 1);
        }(r);
      }
      t -= 1, r = void 0 === r ? 2 * t : r;
      var e, n, o, i, a = f.getModuleCount() * t + 2 * r, u = r, c = a - r, g = Array(t + 1).join("██"), l = Array(t + 1).join("  "), h = "", s = "";
      for (e = 0; e < a; e += 1) {
        for (o = Math.floor((e - u) / t), s = "", n = 0; n < a; n += 1) {
          i = 1, u <= n && n < c && u <= e && e < c && f.isDark(o, Math.floor((n - u) / t)) && (i = 0), 
          s += i ? g : l;
        }
        for (o = 0; o < t; o += 1) {
          h += s + "\n";
        }
      }
      return h.substring(0, h.length - 1);
    }, f.renderTo2dContext = function(t, r) {
      r = r || 2;
      for (var e = f.getModuleCount(), n = 0; n < e; n++) {
        for (var o = 0; o < e; o++) {
          t.fillStyle = f.isDark(n, o) ? "black" : "white", t.fillRect(n * r, o * r, r, r);
        }
      }
    }, f;
  };
  t.stringToBytes = (t.stringToBytesFuncs = {
    default: function(t) {
      for (var r = [], e = 0; e < t.length; e += 1) {
        var n = t.charCodeAt(e);
        r.push(255 & n);
      }
      return r;
    }
  }).default, t.createStringToBytes = function(t, r) {
    var e = function() {
      for (var e = S(t), n = function() {
        var t = e.read();
        if (-1 == t) {
          throw "eof";
        }
        return t;
      }, o = 0, i = {}; ;) {
        var a = e.read();
        if (-1 == a) {
          break;
        }
        var u = n(), f = n() << 8 | n();
        i[String.fromCharCode(a << 8 | u)] = f, o += 1;
      }
      if (o != r) {
        throw o + " != " + r;
      }
      return i;
    }(), n = "?".charCodeAt(0);
    return function(t) {
      for (var r = [], o = 0; o < t.length; o += 1) {
        var i = t.charCodeAt(o);
        if (i < 128) {
          r.push(i);
        } else {
          var a = e[t.charAt(o)];
          "number" == typeof a ? (255 & a) == a ? r.push(a) : (r.push(a >>> 8), r.push(255 & a)) : r.push(n);
        }
      }
      return r;
    };
  };
  var r, e, n, o, i, a = 1, u = 2, f = 4, c = 8, g = {
    L: 1,
    M: 0,
    Q: 3,
    H: 2
  }, l = 0, h = 1, s = 2, v = 3, d = 4, w = 5, p = 6, y = 7, B = (r = [ [], [ 6, 18 ], [ 6, 22 ], [ 6, 26 ], [ 6, 30 ], [ 6, 34 ], [ 6, 22, 38 ], [ 6, 24, 42 ], [ 6, 26, 46 ], [ 6, 28, 50 ], [ 6, 30, 54 ], [ 6, 32, 58 ], [ 6, 34, 62 ], [ 6, 26, 46, 66 ], [ 6, 26, 48, 70 ], [ 6, 26, 50, 74 ], [ 6, 30, 54, 78 ], [ 6, 30, 56, 82 ], [ 6, 30, 58, 86 ], [ 6, 34, 62, 90 ], [ 6, 28, 50, 72, 94 ], [ 6, 26, 50, 74, 98 ], [ 6, 30, 54, 78, 102 ], [ 6, 28, 54, 80, 106 ], [ 6, 32, 58, 84, 110 ], [ 6, 30, 58, 86, 114 ], [ 6, 34, 62, 90, 118 ], [ 6, 26, 50, 74, 98, 122 ], [ 6, 30, 54, 78, 102, 126 ], [ 6, 26, 52, 78, 104, 130 ], [ 6, 30, 56, 82, 108, 134 ], [ 6, 34, 60, 86, 112, 138 ], [ 6, 30, 58, 86, 114, 142 ], [ 6, 34, 62, 90, 118, 146 ], [ 6, 30, 54, 78, 102, 126, 150 ], [ 6, 24, 50, 76, 102, 128, 154 ], [ 6, 28, 54, 80, 106, 132, 158 ], [ 6, 32, 58, 84, 110, 136, 162 ], [ 6, 26, 54, 82, 110, 138, 166 ], [ 6, 30, 58, 86, 114, 142, 170 ] ], 
  e = 1335, n = 7973, i = function(t) {
    for (var r = 0; 0 != t; ) {
      r += 1, t >>>= 1;
    }
    return r;
  }, (o = {}).getBCHTypeInfo = function(t) {
    for (var r = t << 10; i(r) - i(e) >= 0; ) {
      r ^= e << i(r) - i(e);
    }
    return 21522 ^ (t << 10 | r);
  }, o.getBCHTypeNumber = function(t) {
    for (var r = t << 12; i(r) - i(n) >= 0; ) {
      r ^= n << i(r) - i(n);
    }
    return t << 12 | r;
  }, o.getPatternPosition = function(t) {
    return r[t - 1];
  }, o.getMaskFunction = function(t) {
    switch (t) {
     case l:
      return function(t, r) {
        return (t + r) % 2 == 0;
      };

     case h:
      return function(t, r) {
        return t % 2 == 0;
      };

     case s:
      return function(t, r) {
        return r % 3 == 0;
      };

     case v:
      return function(t, r) {
        return (t + r) % 3 == 0;
      };

     case d:
      return function(t, r) {
        return (Math.floor(t / 2) + Math.floor(r / 3)) % 2 == 0;
      };

     case w:
      return function(t, r) {
        return t * r % 2 + t * r % 3 == 0;
      };

     case p:
      return function(t, r) {
        return (t * r % 2 + t * r % 3) % 2 == 0;
      };

     case y:
      return function(t, r) {
        return (t * r % 3 + (t + r) % 2) % 2 == 0;
      };

     default:
      throw "bad maskPattern:" + t;
    }
  }, o.getErrorCorrectPolynomial = function(t) {
    for (var r = k([ 1 ], 0), e = 0; e < t; e += 1) {
      r = r.multiply(k([ 1, C.gexp(e) ], 0));
    }
    return r;
  }, o.getLengthInBits = function(t, r) {
    if (1 <= r && r < 10) {
      switch (t) {
       case a:
        return 10;

       case u:
        return 9;

       case f:
       case c:
        return 8;

       default:
        throw "mode:" + t;
      }
    } else if (r < 27) {
      switch (t) {
       case a:
        return 12;

       case u:
        return 11;

       case f:
        return 16;

       case c:
        return 10;

       default:
        throw "mode:" + t;
      }
    } else {
      if (!(r < 41)) {
        throw "type:" + r;
      }
      switch (t) {
       case a:
        return 14;

       case u:
        return 13;

       case f:
        return 16;

       case c:
        return 12;

       default:
        throw "mode:" + t;
      }
    }
  }, o.getLostPoint = function(t) {
    for (var r = t.getModuleCount(), e = 0, n = 0; n < r; n += 1) {
      for (var o = 0; o < r; o += 1) {
        for (var i = 0, a = t.isDark(n, o), u = -1; u <= 1; u += 1) {
          if (!(n + u < 0 || r <= n + u)) {
            for (var f = -1; f <= 1; f += 1) {
              o + f < 0 || r <= o + f || 0 == u && 0 == f || a == t.isDark(n + u, o + f) && (i += 1);
            }
          }
        }
        i > 5 && (e += 3 + i - 5);
      }
    }
    for (n = 0; n < r - 1; n += 1) {
      for (o = 0; o < r - 1; o += 1) {
        var c = 0;
        t.isDark(n, o) && (c += 1), t.isDark(n + 1, o) && (c += 1), t.isDark(n, o + 1) && (c += 1), 
        t.isDark(n + 1, o + 1) && (c += 1), 0 != c && 4 != c || (e += 3);
      }
    }
    for (n = 0; n < r; n += 1) {
      for (o = 0; o < r - 6; o += 1) {
        t.isDark(n, o) && !t.isDark(n, o + 1) && t.isDark(n, o + 2) && t.isDark(n, o + 3) && t.isDark(n, o + 4) && !t.isDark(n, o + 5) && t.isDark(n, o + 6) && (e += 40);
      }
    }
    for (o = 0; o < r; o += 1) {
      for (n = 0; n < r - 6; n += 1) {
        t.isDark(n, o) && !t.isDark(n + 1, o) && t.isDark(n + 2, o) && t.isDark(n + 3, o) && t.isDark(n + 4, o) && !t.isDark(n + 5, o) && t.isDark(n + 6, o) && (e += 40);
      }
    }
    var g = 0;
    for (o = 0; o < r; o += 1) {
      for (n = 0; n < r; n += 1) {
        t.isDark(n, o) && (g += 1);
      }
    }
    return e += Math.abs(100 * g / r / r - 50) / 5 * 10;
  }, o), C = function() {
    for (var t = new Array(256), r = new Array(256), e = 0; e < 8; e += 1) {
      t[e] = 1 << e;
    }
    for (e = 8; e < 256; e += 1) {
      t[e] = t[e - 4] ^ t[e - 5] ^ t[e - 6] ^ t[e - 8];
    }
    for (e = 0; e < 255; e += 1) {
      r[t[e]] = e;
    }
    var n = {
      glog: function(t) {
        if (t < 1) {
          throw "glog(" + t + ")";
        }
        return r[t];
      },
      gexp: function(r) {
        for (;r < 0; ) {
          r += 255;
        }
        for (;r >= 256; ) {
          r -= 255;
        }
        return t[r];
      }
    };
    return n;
  }();
  function k(t, r) {
    if (void 0 === t.length) {
      throw t.length + "/" + r;
    }
    var e = function() {
      for (var e = 0; e < t.length && 0 == t[e]; ) {
        e += 1;
      }
      for (var n = new Array(t.length - e + r), o = 0; o < t.length - e; o += 1) {
        n[o] = t[o + e];
      }
      return n;
    }(), n = {
      getAt: function(t) {
        return e[t];
      },
      getLength: function() {
        return e.length;
      },
      multiply: function(t) {
        for (var r = new Array(n.getLength() + t.getLength() - 1), e = 0; e < n.getLength(); e += 1) {
          for (var o = 0; o < t.getLength(); o += 1) {
            r[e + o] ^= C.gexp(C.glog(n.getAt(e)) + C.glog(t.getAt(o)));
          }
        }
        return k(r, 0);
      },
      mod: function(t) {
        if (n.getLength() - t.getLength() < 0) {
          return n;
        }
        for (var r = C.glog(n.getAt(0)) - C.glog(t.getAt(0)), e = new Array(n.getLength()), o = 0; o < n.getLength(); o += 1) {
          e[o] = n.getAt(o);
        }
        for (o = 0; o < t.getLength(); o += 1) {
          e[o] ^= C.gexp(C.glog(t.getAt(o)) + r);
        }
        return k(e, 0).mod(t);
      }
    };
    return n;
  }
  var A = function() {
    var t = [ [ 1, 26, 19 ], [ 1, 26, 16 ], [ 1, 26, 13 ], [ 1, 26, 9 ], [ 1, 44, 34 ], [ 1, 44, 28 ], [ 1, 44, 22 ], [ 1, 44, 16 ], [ 1, 70, 55 ], [ 1, 70, 44 ], [ 2, 35, 17 ], [ 2, 35, 13 ], [ 1, 100, 80 ], [ 2, 50, 32 ], [ 2, 50, 24 ], [ 4, 25, 9 ], [ 1, 134, 108 ], [ 2, 67, 43 ], [ 2, 33, 15, 2, 34, 16 ], [ 2, 33, 11, 2, 34, 12 ], [ 2, 86, 68 ], [ 4, 43, 27 ], [ 4, 43, 19 ], [ 4, 43, 15 ], [ 2, 98, 78 ], [ 4, 49, 31 ], [ 2, 32, 14, 4, 33, 15 ], [ 4, 39, 13, 1, 40, 14 ], [ 2, 121, 97 ], [ 2, 60, 38, 2, 61, 39 ], [ 4, 40, 18, 2, 41, 19 ], [ 4, 40, 14, 2, 41, 15 ], [ 2, 146, 116 ], [ 3, 58, 36, 2, 59, 37 ], [ 4, 36, 16, 4, 37, 17 ], [ 4, 36, 12, 4, 37, 13 ], [ 2, 86, 68, 2, 87, 69 ], [ 4, 69, 43, 1, 70, 44 ], [ 6, 43, 19, 2, 44, 20 ], [ 6, 43, 15, 2, 44, 16 ], [ 4, 101, 81 ], [ 1, 80, 50, 4, 81, 51 ], [ 4, 50, 22, 4, 51, 23 ], [ 3, 36, 12, 8, 37, 13 ], [ 2, 116, 92, 2, 117, 93 ], [ 6, 58, 36, 2, 59, 37 ], [ 4, 46, 20, 6, 47, 21 ], [ 7, 42, 14, 4, 43, 15 ], [ 4, 133, 107 ], [ 8, 59, 37, 1, 60, 38 ], [ 8, 44, 20, 4, 45, 21 ], [ 12, 33, 11, 4, 34, 12 ], [ 3, 145, 115, 1, 146, 116 ], [ 4, 64, 40, 5, 65, 41 ], [ 11, 36, 16, 5, 37, 17 ], [ 11, 36, 12, 5, 37, 13 ], [ 5, 109, 87, 1, 110, 88 ], [ 5, 65, 41, 5, 66, 42 ], [ 5, 54, 24, 7, 55, 25 ], [ 11, 36, 12, 7, 37, 13 ], [ 5, 122, 98, 1, 123, 99 ], [ 7, 73, 45, 3, 74, 46 ], [ 15, 43, 19, 2, 44, 20 ], [ 3, 45, 15, 13, 46, 16 ], [ 1, 135, 107, 5, 136, 108 ], [ 10, 74, 46, 1, 75, 47 ], [ 1, 50, 22, 15, 51, 23 ], [ 2, 42, 14, 17, 43, 15 ], [ 5, 150, 120, 1, 151, 121 ], [ 9, 69, 43, 4, 70, 44 ], [ 17, 50, 22, 1, 51, 23 ], [ 2, 42, 14, 19, 43, 15 ], [ 3, 141, 113, 4, 142, 114 ], [ 3, 70, 44, 11, 71, 45 ], [ 17, 47, 21, 4, 48, 22 ], [ 9, 39, 13, 16, 40, 14 ], [ 3, 135, 107, 5, 136, 108 ], [ 3, 67, 41, 13, 68, 42 ], [ 15, 54, 24, 5, 55, 25 ], [ 15, 43, 15, 10, 44, 16 ], [ 4, 144, 116, 4, 145, 117 ], [ 17, 68, 42 ], [ 17, 50, 22, 6, 51, 23 ], [ 19, 46, 16, 6, 47, 17 ], [ 2, 139, 111, 7, 140, 112 ], [ 17, 74, 46 ], [ 7, 54, 24, 16, 55, 25 ], [ 34, 37, 13 ], [ 4, 151, 121, 5, 152, 122 ], [ 4, 75, 47, 14, 76, 48 ], [ 11, 54, 24, 14, 55, 25 ], [ 16, 45, 15, 14, 46, 16 ], [ 6, 147, 117, 4, 148, 118 ], [ 6, 73, 45, 14, 74, 46 ], [ 11, 54, 24, 16, 55, 25 ], [ 30, 46, 16, 2, 47, 17 ], [ 8, 132, 106, 4, 133, 107 ], [ 8, 75, 47, 13, 76, 48 ], [ 7, 54, 24, 22, 55, 25 ], [ 22, 45, 15, 13, 46, 16 ], [ 10, 142, 114, 2, 143, 115 ], [ 19, 74, 46, 4, 75, 47 ], [ 28, 50, 22, 6, 51, 23 ], [ 33, 46, 16, 4, 47, 17 ], [ 8, 152, 122, 4, 153, 123 ], [ 22, 73, 45, 3, 74, 46 ], [ 8, 53, 23, 26, 54, 24 ], [ 12, 45, 15, 28, 46, 16 ], [ 3, 147, 117, 10, 148, 118 ], [ 3, 73, 45, 23, 74, 46 ], [ 4, 54, 24, 31, 55, 25 ], [ 11, 45, 15, 31, 46, 16 ], [ 7, 146, 116, 7, 147, 117 ], [ 21, 73, 45, 7, 74, 46 ], [ 1, 53, 23, 37, 54, 24 ], [ 19, 45, 15, 26, 46, 16 ], [ 5, 145, 115, 10, 146, 116 ], [ 19, 75, 47, 10, 76, 48 ], [ 15, 54, 24, 25, 55, 25 ], [ 23, 45, 15, 25, 46, 16 ], [ 13, 145, 115, 3, 146, 116 ], [ 2, 74, 46, 29, 75, 47 ], [ 42, 54, 24, 1, 55, 25 ], [ 23, 45, 15, 28, 46, 16 ], [ 17, 145, 115 ], [ 10, 74, 46, 23, 75, 47 ], [ 10, 54, 24, 35, 55, 25 ], [ 19, 45, 15, 35, 46, 16 ], [ 17, 145, 115, 1, 146, 116 ], [ 14, 74, 46, 21, 75, 47 ], [ 29, 54, 24, 19, 55, 25 ], [ 11, 45, 15, 46, 46, 16 ], [ 13, 145, 115, 6, 146, 116 ], [ 14, 74, 46, 23, 75, 47 ], [ 44, 54, 24, 7, 55, 25 ], [ 59, 46, 16, 1, 47, 17 ], [ 12, 151, 121, 7, 152, 122 ], [ 12, 75, 47, 26, 76, 48 ], [ 39, 54, 24, 14, 55, 25 ], [ 22, 45, 15, 41, 46, 16 ], [ 6, 151, 121, 14, 152, 122 ], [ 6, 75, 47, 34, 76, 48 ], [ 46, 54, 24, 10, 55, 25 ], [ 2, 45, 15, 64, 46, 16 ], [ 17, 152, 122, 4, 153, 123 ], [ 29, 74, 46, 14, 75, 47 ], [ 49, 54, 24, 10, 55, 25 ], [ 24, 45, 15, 46, 46, 16 ], [ 4, 152, 122, 18, 153, 123 ], [ 13, 74, 46, 32, 75, 47 ], [ 48, 54, 24, 14, 55, 25 ], [ 42, 45, 15, 32, 46, 16 ], [ 20, 147, 117, 4, 148, 118 ], [ 40, 75, 47, 7, 76, 48 ], [ 43, 54, 24, 22, 55, 25 ], [ 10, 45, 15, 67, 46, 16 ], [ 19, 148, 118, 6, 149, 119 ], [ 18, 75, 47, 31, 76, 48 ], [ 34, 54, 24, 34, 55, 25 ], [ 20, 45, 15, 61, 46, 16 ] ], r = function(t, r) {
      var e = {};
      return e.totalCount = t, e.dataCount = r, e;
    }, e = {};
    return e.getRSBlocks = function(e, n) {
      var o = function(r, e) {
        switch (e) {
         case g.L:
          return t[4 * (r - 1) + 0];

         case g.M:
          return t[4 * (r - 1) + 1];

         case g.Q:
          return t[4 * (r - 1) + 2];

         case g.H:
          return t[4 * (r - 1) + 3];

         default:
          return;
        }
      }(e, n);
      if (void 0 === o) {
        throw "bad rs block @ typeNumber:" + e + "/errorCorrectionLevel:" + n;
      }
      for (var i = o.length / 3, a = [], u = 0; u < i; u += 1) {
        for (var f = o[3 * u + 0], c = o[3 * u + 1], l = o[3 * u + 2], h = 0; h < f; h += 1) {
          a.push(r(c, l));
        }
      }
      return a;
    }, e;
  }(), b = function() {
    var t = [], r = 0, e = {
      getBuffer: function() {
        return t;
      },
      getAt: function(r) {
        var e = Math.floor(r / 8);
        return 1 == (t[e] >>> 7 - r % 8 & 1);
      },
      put: function(t, r) {
        for (var n = 0; n < r; n += 1) {
          e.putBit(1 == (t >>> r - n - 1 & 1));
        }
      },
      getLengthInBits: function() {
        return r;
      },
      putBit: function(e) {
        var n = Math.floor(r / 8);
        t.length <= n && t.push(0), e && (t[n] |= 128 >>> r % 8), r += 1;
      }
    };
    return e;
  }, M = function(t) {
    var r = a, e = t, n = {
      getMode: function() {
        return r;
      },
      getLength: function(t) {
        return e.length;
      },
      write: function(t) {
        for (var r = e, n = 0; n + 2 < r.length; ) {
          t.put(o(r.substring(n, n + 3)), 10), n += 3;
        }
        n < r.length && (r.length - n == 1 ? t.put(o(r.substring(n, n + 1)), 4) : r.length - n == 2 && t.put(o(r.substring(n, n + 2)), 7));
      }
    }, o = function(t) {
      for (var r = 0, e = 0; e < t.length; e += 1) {
        r = 10 * r + i(t.charAt(e));
      }
      return r;
    }, i = function(t) {
      if ("0" <= t && t <= "9") {
        return t.charCodeAt(0) - "0".charCodeAt(0);
      }
      throw "illegal char :" + t;
    };
    return n;
  }, x = function(t) {
    var r = u, e = t, n = {
      getMode: function() {
        return r;
      },
      getLength: function(t) {
        return e.length;
      },
      write: function(t) {
        for (var r = e, n = 0; n + 1 < r.length; ) {
          t.put(45 * o(r.charAt(n)) + o(r.charAt(n + 1)), 11), n += 2;
        }
        n < r.length && t.put(o(r.charAt(n)), 6);
      }
    }, o = function(t) {
      if ("0" <= t && t <= "9") {
        return t.charCodeAt(0) - "0".charCodeAt(0);
      }
      if ("A" <= t && t <= "Z") {
        return t.charCodeAt(0) - "A".charCodeAt(0) + 10;
      }
      switch (t) {
       case " ":
        return 36;

       case "$":
        return 37;

       case "%":
        return 38;

       case "*":
        return 39;

       case "+":
        return 40;

       case "-":
        return 41;

       case ".":
        return 42;

       case "/":
        return 43;

       case ":":
        return 44;

       default:
        throw "illegal char :" + t;
      }
    };
    return n;
  }, m = function(r) {
    var e = f, n = t.stringToBytes(r), o = {
      getMode: function() {
        return e;
      },
      getLength: function(t) {
        return n.length;
      },
      write: function(t) {
        for (var r = 0; r < n.length; r += 1) {
          t.put(n[r], 8);
        }
      }
    };
    return o;
  }, L = function(r) {
    var e = c, n = t.stringToBytesFuncs.SJIS;
    if (!n) {
      throw "sjis not supported.";
    }
    !function() {
      var t = n("友");
      if (2 != t.length || 38726 != (t[0] << 8 | t[1])) {
        throw "sjis not supported.";
      }
    }();
    var o = n(r), i = {
      getMode: function() {
        return e;
      },
      getLength: function(t) {
        return ~~(o.length / 2);
      },
      write: function(t) {
        for (var r = o, e = 0; e + 1 < r.length; ) {
          var n = (255 & r[e]) << 8 | 255 & r[e + 1];
          if (33088 <= n && n <= 40956) {
            n -= 33088;
          } else {
            if (!(57408 <= n && n <= 60351)) {
              throw "illegal char at " + (e + 1) + "/" + n;
            }
            n -= 49472;
          }
          n = 192 * (n >>> 8 & 255) + (255 & n), t.put(n, 13), e += 2;
        }
        if (e < r.length) {
          throw "illegal char at " + (e + 1);
        }
      }
    };
    return i;
  }, D = function() {
    var t = [], r = {
      writeByte: function(r) {
        t.push(255 & r);
      },
      writeShort: function(t) {
        r.writeByte(t), r.writeByte(t >>> 8);
      },
      writeBytes: function(t, e, n) {
        e = e || 0, n = n || t.length;
        for (var o = 0; o < n; o += 1) {
          r.writeByte(t[o + e]);
        }
      },
      writeString: function(t) {
        for (var e = 0; e < t.length; e += 1) {
          r.writeByte(t.charCodeAt(e));
        }
      },
      toByteArray: function() {
        return t;
      },
      toString: function() {
        var r = "";
        r += "[";
        for (var e = 0; e < t.length; e += 1) {
          e > 0 && (r += ","), r += t[e];
        }
        return r += "]";
      }
    };
    return r;
  }, S = function(t) {
    var r = t, e = 0, n = 0, o = 0, i = {
      read: function() {
        for (;o < 8; ) {
          if (e >= r.length) {
            if (0 == o) {
              return -1;
            }
            throw "unexpected end of file./" + o;
          }
          var t = r.charAt(e);
          if (e += 1, "=" == t) {
            return o = 0, -1;
          }
          t.match(/^\s$/) || (n = n << 6 | a(t.charCodeAt(0)), o += 6);
        }
        var i = n >>> o - 8 & 255;
        return o -= 8, i;
      }
    }, a = function(t) {
      if (65 <= t && t <= 90) {
        return t - 65;
      }
      if (97 <= t && t <= 122) {
        return t - 97 + 26;
      }
      if (48 <= t && t <= 57) {
        return t - 48 + 52;
      }
      if (43 == t) {
        return 62;
      }
      if (47 == t) {
        return 63;
      }
      throw "c:" + t;
    };
    return i;
  }, I = function(t, r, e) {
    for (var n = function(t, r) {
      var e = t, n = r, o = new Array(t * r), i = {
        setPixel: function(t, r, n) {
          o[r * e + t] = n;
        },
        write: function(t) {
          t.writeString("GIF87a"), t.writeShort(e), t.writeShort(n), t.writeByte(128), t.writeByte(0), 
          t.writeByte(0), t.writeByte(0), t.writeByte(0), t.writeByte(0), t.writeByte(255), 
          t.writeByte(255), t.writeByte(255), t.writeString(","), t.writeShort(0), t.writeShort(0), 
          t.writeShort(e), t.writeShort(n), t.writeByte(0);
          var r = a(2);
          t.writeByte(2);
          for (var o = 0; r.length - o > 255; ) {
            t.writeByte(255), t.writeBytes(r, o, 255), o += 255;
          }
          t.writeByte(r.length - o), t.writeBytes(r, o, r.length - o), t.writeByte(0), t.writeString(";");
        }
      }, a = function(t) {
        for (var r = 1 << t, e = 1 + (1 << t), n = t + 1, i = u(), a = 0; a < r; a += 1) {
          i.add(String.fromCharCode(a));
        }
        i.add(String.fromCharCode(r)), i.add(String.fromCharCode(e));
        var f, c, g, l = D(), h = (f = l, c = 0, g = 0, {
          write: function(t, r) {
            if (t >>> r != 0) {
              throw "length over";
            }
            for (;c + r >= 8; ) {
              f.writeByte(255 & (t << c | g)), r -= 8 - c, t >>>= 8 - c, g = 0, c = 0;
            }
            g |= t << c, c += r;
          },
          flush: function() {
            c > 0 && f.writeByte(g);
          }
        });
        h.write(r, n);
        var s = 0, v = String.fromCharCode(o[s]);
        for (s += 1; s < o.length; ) {
          var d = String.fromCharCode(o[s]);
          s += 1, i.contains(v + d) ? v += d : (h.write(i.indexOf(v), n), i.size() < 4095 && (i.size() == 1 << n && (n += 1), 
          i.add(v + d)), v = d);
        }
        return h.write(i.indexOf(v), n), h.write(e, n), h.flush(), l.toByteArray();
      }, u = function() {
        var t = {}, r = 0, e = {
          add: function(n) {
            if (e.contains(n)) {
              throw "dup key:" + n;
            }
            t[n] = r, r += 1;
          },
          size: function() {
            return r;
          },
          indexOf: function(r) {
            return t[r];
          },
          contains: function(r) {
            return void 0 !== t[r];
          }
        };
        return e;
      };
      return i;
    }(t, r), o = 0; o < r; o += 1) {
      for (var i = 0; i < t; i += 1) {
        n.setPixel(i, o, e(i, o));
      }
    }
    var a = D();
    n.write(a);
    for (var u = function() {
      var t = 0, r = 0, e = 0, n = "", o = {}, i = function(t) {
        n += String.fromCharCode(a(63 & t));
      }, a = function(t) {
        if (t < 0) {} else {
          if (t < 26) {
            return 65 + t;
          }
          if (t < 52) {
            return t - 26 + 97;
          }
          if (t < 62) {
            return t - 52 + 48;
          }
          if (62 == t) {
            return 43;
          }
          if (63 == t) {
            return 47;
          }
        }
        throw "n:" + t;
      };
      return o.writeByte = function(n) {
        for (t = t << 8 | 255 & n, r += 8, e += 1; r >= 6; ) {
          i(t >>> r - 6), r -= 6;
        }
      }, o.flush = function() {
        if (r > 0 && (i(t << 6 - r), t = 0, r = 0), e % 3 != 0) {
          for (var o = 3 - e % 3, a = 0; a < o; a += 1) {
            n += "=";
          }
        }
      }, o.toString = function() {
        return n;
      }, o;
    }(), f = a.toByteArray(), c = 0; c < f.length; c += 1) {
      u.writeByte(f[c]);
    }
    return u.flush(), "data:image/gif;base64," + u;
  };
  return t;
}();

qrcode.stringToBytesFuncs["UTF-8"] = function(t) {
  return function(t) {
    for (var r = [], e = 0; e < t.length; e++) {
      var n = t.charCodeAt(e);
      n < 128 ? r.push(n) : n < 2048 ? r.push(192 | n >> 6, 128 | 63 & n) : n < 55296 || n >= 57344 ? r.push(224 | n >> 12, 128 | n >> 6 & 63, 128 | 63 & n) : (e++, 
      n = 65536 + ((1023 & n) << 10 | 1023 & t.charCodeAt(e)), r.push(240 | n >> 18, 128 | n >> 12 & 63, 128 | n >> 6 & 63, 128 | 63 & n));
    }
    return r;
  }(t);
}, function(t) {
  "function" == typeof define && define.amd ? define([], t) : "object" == typeof exports && (module.exports = t());
}(function() {
  return qrcode;
});
  /* eslint-enable */

  function gmRequest(options) {
    return new Promise((resolve) => {
      if (typeof GM_xmlhttpRequest !== "function") {
        resolve(null);
        return;
      }
      try {
        GM_xmlhttpRequest({
          method: options.method || "GET",
          url: options.url,
          headers: options.headers || {},
          data: options.data,
          responseType: options.responseType || "text",
          timeout: options.timeout || 15000,
          onload: (response) => resolve(response),
          onerror: () => resolve(null),
          ontimeout: () => resolve(null),
          onabort: () => resolve(null),
        });
      } catch (error) {
        resolve(null);
      }
    });
  }

  /* 短链会 301 到 tw-doc，Range 只要 1 字节 —— 只为读响应头里的文件名（= 发票号码） */
  async function fetchInvoiceNoByHeader(pdfUrl) {
    const pick = (response) => {
      if (!response || !response.responseHeaders) return "";
      const matched = /content-disposition:[^\n]*filename="([^"]+)"/i.exec(
        response.responseHeaders
      );
      return matched ? matched[1].replace(/\.pdf$/i, "").trim() : "";
    };

    // 只要 1 字节，正常情况是 206；万一代理/服务端不认 Range，退回整包也认（响应头一样给出文件名）
    const ranged = await gmRequest({
      url: pdfUrl,
      method: "GET",
      headers: { Range: "bytes=0-0" },
    });
    const rangedName = pick(ranged);
    if (rangedName) return rangedName;

    return pick(await gmRequest({ url: pdfUrl, method: "GET" }));
  }

  async function fetchYpyInvoice(invoiceNo) {
    const response = await gmRequest({
      url: YPY_LOOKUP_API,
      method: "POST",
      headers: { "Content-Type": "application/json" },
      data: JSON.stringify([
        {
          invoiceNo,
          invoiceCode: "",
          sellerGroupId: YPY_SELLER_GROUP_ID,
        },
      ]),
    });
    if (!response || response.status !== 200) return null;
    try {
      const json = JSON.parse(response.responseText);
      const list = (json && json.entry && json.entry.invoices) || [];
      return (list[0] && list[0].invoice) || null;
    } catch (error) {
      return null;
    }
  }

  const pad2 = (n) => (n < 10 ? "0" + n : String(n));

  function formatTimestamp(ms) {
    const date = new Date(Number(ms) || Date.now());
    return (
      date.getFullYear() +
      "-" +
      pad2(date.getMonth() + 1) +
      "-" +
      pad2(date.getDate()) +
      " " +
      pad2(date.getHours()) +
      ":" +
      pad2(date.getMinutes()) +
      ":" +
      pad2(date.getSeconds())
    );
  }

  /* 票易通 H5 认的字段（少一个就可能白页），金额固定 6 位小数与他们保持一致 */
  function buildYpyLink(invoice) {
    const payload = {
      id: String(invoice.id || ""),
      tenantId: String(invoice.sellerTenantId || invoice.tenantId || ""),
      purchaserTaxNo: String(invoice.purchaserTaxNo || ""),
      purchaserName: String(invoice.purchaserName || ""),
      sellerTaxNo: String(invoice.sellerTaxNo || ""),
      sellerName: String(invoice.sellerName || ""),
      invoiceNo: String(invoice.invoiceNo || invoice.allElectricInvoiceNo || ""),
      invoiceCode: String(invoice.invoiceCode || ""),
      paperDrawDate: formatTimestamp(invoice.paperDrawDate),
      amountWithTax: Number(invoice.amountWithTax || 0).toFixed(6),
    };
    const cipher = AES128ECB.encryptBytes(
      utf8Bytes(JSON.stringify(payload)),
      YPY_AES_KEY
    );
    return YPY_H5_PREFIX + encodeURIComponent(bytesToBase64(cipher));
  }

  /* ---- 二维码卡片整图（2026-12-21） ----------------------------------------
     弹窗里显示、复制图片、保存 PNG 都用同一张 canvas（所见即所得）：
       上区 = 订单名称 + SOA 编号，下区 = 二维码 + 发票信息，
       中间一条虚线裁剪线 —— 发给别人看「哪笔订单」，给客户时沿虚线裁掉上区即可。
     订单信息跟「左键点击来源」同一套（2026-12-21 晚）：
       ① 这张发票详情里的 orderItemDTOS（orderCode 裸号 + orderName）——
          合并开票页 #/merge-order-invoice 路由没有 orderCode 也能拿到订单；
       ② 裸号查订单中心搜索 /soa/api/v2/order/page 取最新完整 order_code（改过是 -N）；
       ③ /soa/api/v1/order/info 取 order_name（失败用详情 orderName 兜底）。 */
  const QR_CARD_WIDTH = 430;
  const QR_CARD_FONT =
    "-apple-system,BlinkMacSystemFont,'Segoe UI','Microsoft YaHei',sans-serif";
  const QR_ORDER_ROUTE_PREFIX = "#/order/invoice";
  const QR_ORDER_INFO_URL = "/soa/api/v1/order/info";
  const QR_ORDER_SEARCH_URL = "/soa/api/v2/order/page";
  const qrOrderInfoCache = new Map(); // orderCode → { orderName, at }

  /* 一个模块固定 2 CSS px（跟票易通那张 200px 的码密度一致），整卡按 DPR 放大保证不糊 */
  function buildQrModel(text) {
    let qr = null;
    for (let type = 1; type <= 40 && !qr; type += 1) {
      try {
        const candidate = qrcode(type, "M");
        candidate.addData(text);
        candidate.make();
        qr = candidate;
      } catch (error) {
        // 容量不够，升版本继续试
      }
    }
    return qr ? { qr, count: qr.getModuleCount(), quiet: 4 } : null;
  }

  function fitQrCardText(ctx, text, maxWidth) {
    const value = String(text || "");
    if (ctx.measureText(value).width <= maxWidth) return value;
    let cut = value;
    while (cut.length > 1 && ctx.measureText(cut + "…").width > maxWidth) {
      cut = cut.slice(0, -1);
    }
    return cut + "…";
  }

  function wrapQrCardText(ctx, text, maxWidth, maxLines) {
    const value = String(text || "");
    const lines = [];
    let rest = value;
    while (rest && lines.length < maxLines) {
      if (ctx.measureText(rest).width <= maxWidth) {
        lines.push(rest);
        break;
      }
      if (lines.length === maxLines - 1) {
        lines.push(fitQrCardText(ctx, rest, maxWidth));
        break;
      }
      let cut = rest.length;
      while (cut > 1 && ctx.measureText(rest.slice(0, cut)).width > maxWidth) {
        cut -= 1;
      }
      lines.push(rest.slice(0, cut));
      rest = rest.slice(cut);
    }
    return lines;
  }

  function roundRectPath(ctx, x, y, width, height, radius) {
    const r = Math.min(radius, width / 2, height / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + width, y, x + width, y + height, r);
    ctx.arcTo(x + width, y + height, x, y + height, r);
    ctx.arcTo(x, y + height, x, y, r);
    ctx.arcTo(x, y, x + width, y, r);
    ctx.closePath();
  }

  function drawQrTrimLine(ctx, width, y, text) {
    ctx.font = "11px " + QR_CARD_FONT;
    const textW = ctx.measureText(text).width;
    const gap = 8;
    const leftEnd = width / 2 - textW / 2 - gap;
    const rightStart = width / 2 + textW / 2 + gap;
    ctx.strokeStyle = "#c9ced8";
    ctx.lineWidth = 1;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(22, y);
    ctx.lineTo(leftEnd, y);
    ctx.moveTo(rightStart, y);
    ctx.lineTo(width - 22, y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = "#9aa0a8";
    ctx.textAlign = "center";
    ctx.fillText(text, width / 2, y);
    ctx.textAlign = "left";
  }

  /* 上区订单 + 裁剪线 + 下区（提示 / 二维码 / 淡蓝信息框），整张图就画在这一张 canvas 上 */
  function renderQrCardCanvas(canvas, data) {
    const W = QR_CARD_WIDTH;
    const PAD = 22;
    const LINE_H = 22;
    const info = data || {};
    const scale = Math.round(Math.min(3, Math.max(2, window.devicePixelRatio || 1)));
    const measure = document.createElement("canvas").getContext("2d");

    const url = String(info.url || "");
    const orderName = String(info.orderName || "").trim();
    const orderCode = String(info.orderCode || "").trim();
    const hasOrder = !!(orderName || orderCode);
    const qrModel = buildQrModel(url);
    const qrSize = qrModel ? (qrModel.count + qrModel.quiet * 2) * 2 : 0;

    // 上区：订单信息（标签灰、内容深；订单名过长最多折 2 行）
    measure.font = "13px " + QR_CARD_FONT;
    const orderRows = [];
    if (hasOrder) {
      const textW = W - PAD * 2;
      if (orderName) {
        const label = "订单名称：";
        const labelW = measure.measureText(label).width;
        orderRows.push({
          label,
          labelW,
          lines: wrapQrCardText(measure, orderName, textW - labelW, 2),
        });
      }
      if (orderCode) {
        const label = "SOA 编号：";
        const labelW = measure.measureText(label).width;
        orderRows.push({
          label,
          labelW,
          lines: [fitQrCardText(measure, orderCode, textW - labelW)],
        });
      }
    }
    const orderPadTop = 14;
    const orderPadBottom = 12;
    const trimH = hasOrder ? 30 : 0;
    const orderLines = orderRows.reduce((sum, row) => sum + row.lines.length, 0);
    const orderBlockH = hasOrder
      ? orderPadTop + orderPadBottom + orderLines * LINE_H
      : 0;

    // 下区：提示 + 二维码 + 发票信息框
    const tipText = qrModel
      ? "请扫描下方二维码进行下载"
      : "二维码生成失败：链接过长，请用「复制发票链接」发给客户";
    const tipLines = wrapQrCardText(measure, tipText, W - PAD * 2, 2);

    const INFO_W = 350;
    const INFO_PAD_X = 22;
    const INFO_PAD_Y = 14;
    const INFO_LINE_H = 20;
    const INFO_LINE_GAP = 8;
    const infoRows = [
      "发票号码：" + String(info.invoiceNo || ""),
      "购方名称：" + String(info.purchaserName || ""),
      "价税合计（元）：" + String(info.amount || ""),
    ];
    const infoH =
      INFO_PAD_Y * 2 +
      infoRows.length * INFO_LINE_H +
      (infoRows.length - 1) * INFO_LINE_GAP;

    const H =
      orderBlockH +
      trimH +
      18 +
      tipLines.length * LINE_H +
      (qrModel ? 12 + qrSize + 16 : 10) +
      infoH +
      22;

    canvas.width = Math.round(W * scale);
    canvas.height = Math.round(H * scale);
    const ctx = canvas.getContext("2d");
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, W, H);
    ctx.textBaseline = "middle";

    if (hasOrder) {
      ctx.fillStyle = "#f6f7f9";
      ctx.fillRect(0, 0, W, orderBlockH);
      ctx.font = "13px " + QR_CARD_FONT;
      ctx.textAlign = "left";
      let rowY = orderPadTop;
      orderRows.forEach((row) => {
        row.lines.forEach((line, index) => {
          const baseY = rowY + index * LINE_H + LINE_H / 2;
          if (index === 0) {
            ctx.fillStyle = "#8a9099";
            ctx.fillText(row.label, PAD, baseY);
          }
          ctx.fillStyle = "#333333";
          ctx.fillText(line, PAD + row.labelW, baseY);
        });
        rowY += row.lines.length * LINE_H;
      });
      drawQrTrimLine(ctx, W, orderBlockH + trimH / 2, "沿虚线裁剪");
    }

    let y = orderBlockH + trimH + 18;
    ctx.font = "13px " + QR_CARD_FONT;
    ctx.fillStyle = "#888888";
    ctx.textAlign = "center";
    tipLines.forEach((line, index) => {
      ctx.fillText(line, W / 2, y + index * LINE_H + LINE_H / 2);
    });
    y += tipLines.length * LINE_H;

    if (qrModel) {
      y += 12;
      const qrX = Math.round((W - qrSize) / 2);
      const module = 2;
      ctx.fillStyle = "#000000";
      for (let row = 0; row < qrModel.count; row += 1) {
        for (let col = 0; col < qrModel.count; col += 1) {
          if (!qrModel.qr.isDark(row, col)) continue;
          ctx.fillRect(
            qrX + (col + qrModel.quiet) * module,
            y + (row + qrModel.quiet) * module,
            module,
            module
          );
        }
      }
      y += qrSize + 16;
    } else {
      y += 10;
    }

    const infoX = Math.round((W - INFO_W) / 2);
    ctx.fillStyle = "rgba(24,144,255,.1)";
    roundRectPath(ctx, infoX, y, INFO_W, infoH, 5);
    ctx.fill();

    ctx.textAlign = "left";
    ctx.font = "13px " + QR_CARD_FONT;
    ctx.fillStyle = "rgba(0,0,0,.75)";
    infoRows.forEach((line, index) => {
      const textY =
        y + INFO_PAD_Y + index * (INFO_LINE_H + INFO_LINE_GAP) + INFO_LINE_H / 2;
      ctx.fillText(
        fitQrCardText(ctx, line, INFO_W - INFO_PAD_X * 2),
        infoX + INFO_PAD_X,
        textY
      );
    });
  }

  /* 路由参数里的 orderCode：订单开票页（#/order/invoice?…orderCode=…）才有，
     只作详情拿不到订单号时的后备（合并开票页不带它） */
  function readQrOrderCodeFromHash() {
    const hash = String(location.hash || "");
    if (!hash.startsWith(QR_ORDER_ROUTE_PREFIX)) return "";
    const queryIndex = hash.indexOf("?");
    if (queryIndex < 0) return "";
    try {
      const params = new URLSearchParams(hash.slice(queryIndex + 1));
      return String(params.get("orderCode") || "").trim();
    } catch (error) {
      return "";
    }
  }

  async function fetchQrOrderInfo(orderCode) {
    const cached = qrOrderInfoCache.get(orderCode);
    if (cached && Date.now() - cached.at < DOWNLOAD_CACHE_TTL) return cached;
    try {
      const response = await fetch(QR_ORDER_INFO_URL, {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          mnClientId: SOA_CLIENT_ID,
        },
        body: JSON.stringify({ orderCode }),
      });
      if (!response || !response.ok) return null;
      const json = await response.json();
      const data = (json && json.data) || {};
      const info = {
        orderName: String(data.order_name || data.orderName || "").trim(),
        at: Date.now(),
      };
      if (qrOrderInfoCache.size >= DOWNLOAD_CACHE_MAX) {
        qrOrderInfoCache.delete(qrOrderInfoCache.keys().next().value);
      }
      qrOrderInfoCache.set(orderCode, info);
      return info;
    } catch (error) {
      return null;
    }
  }

  /* 裸号 → 最新完整 order_code：跟「来源」格左键打开订单同一套查询
     （query_words 模糊查，再按主单号精确挑一遍最高版本 -N）；查不到就用原号兜底 */
  async function resolveQrLatestOrderCode(code) {
    const raw = String(code || "").trim();
    const bare = raw.split("-")[0];
    if (!bare) return "";

    try {
      const response = await fetch(QR_ORDER_SEARCH_URL, {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          mnClientId: SOA_CLIENT_ID,
        },
        body: JSON.stringify({
          page_index: 1,
          page_size: 10,
          statuses: [],
          type: "LOCAL",
          region_code: soaRegionCode || "XX",
          standard_version: 2,
          query_words: bare,
          sort_type: { create_time: "down" },
        }),
      });
      const json = await response.json();
      const items =
        (json && json.data && json.data.respPagination && json.data.respPagination.items) || [];

      let best = "";
      let bestVersion = -1;
      items.forEach((item) => {
        const full = item && typeof item.order_code === "string" ? item.order_code : "";
        if (!full) return;
        if (item.main_order_code !== bare && full !== bare && !full.startsWith(bare + "-")) {
          return;
        }
        const version = full === bare ? 0 : Number(full.slice(bare.length + 1)) || 0;
        if (version > bestVersion) {
          bestVersion = version;
          best = full;
        }
      });
      return best || raw;
    } catch (error) {
      return raw;
    }
  }

  /* 订单信息：跟「左键点击来源」同一套（2026-12-21 晚）
     ① 这张发票详情里的 orderItemDTOS（orderCode 裸号 + orderName）——合并开票页也能拿到；
     ② 裸号查最新完整 order_code（订单改过是 -N，点来源打开的就是最新版本）；
     ③ /order/info 取 order_name，失败用详情里的 orderName 兜底；
        详情拿不到订单号时再用路由里的 orderCode 兜底。 */
  async function resolveQrOrderInfo(applyCode) {
    let detailCode = "";
    let detailName = "";
    if (applyCode) {
      try {
        const data = await fetchDetailData(applyCode);
        const items = (data && Array.isArray(data.orderItemDTOS) && data.orderItemDTOS) || [];
        const first = items.find(
          (item) => item && typeof item.orderCode === "string" && item.orderCode.trim()
        );
        if (first) {
          detailCode = first.orderCode.trim();
          detailName = typeof first.orderName === "string" ? first.orderName.trim() : "";
        }
      } catch (error) {
        // 详情取不到就走路由兜底
      }
    }

    const bare = detailCode || readQrOrderCodeFromHash();
    if (!bare) return null;

    const orderCode = (await resolveQrLatestOrderCode(bare)) || bare;
    const info = await fetchQrOrderInfo(orderCode);
    return {
      orderCode,
      orderName: (info && info.orderName) || detailName,
    };
  }

  /* 弹窗先出二维码（不阻塞），订单信息回来再补上区；关了 / 换了票就不补 */
  function attachQrOrderInfo(invoice, invoiceNo, url, applyCode) {
    resolveQrOrderInfo(applyCode)
      .then((order) => {
        if (!order) return;
        const panel = document.getElementById(QR_PANEL_ID);
        if (!panel || panel.dataset.tmClosing === "1") return;
        if (panel.dataset.link !== url) return;
        showQrPanel(invoice, invoiceNo, url, order);
      })
      .catch(() => {});
  }

  function closeQrPanel() {
    const panel = document.getElementById(QR_PANEL_ID);
    if (!panel || panel.dataset.tmClosing === "1") return;
    // 先淡出再移除；淡出期间再 show 会撤掉这个标记（见 showQrPanel）
    panel.dataset.tmClosing = "1";
    panel.classList.remove("is-shown");
    clearTimeout(panel.__tmRemoveTimer);
    panel.__tmRemoveTimer = setTimeout(() => panel.remove(), 200);
  }

  /* 样式照票易通后台「发票发送/下载」那张弹窗抄的（2026-12-09 红领巾指定）：
     灰字提示 + 200px 二维码 + 淡蓝信息框，客户看着跟票易通自己发的没差别。
     2026-12-21：卡片内容整张画进 canvas（见 renderQrCardCanvas）——弹窗只留标题栏 + 图 + 按钮，
     复制图片 / 保存 PNG 直接输出这张图（上区订单信息可沿虚线裁掉）。 */
  function ensureQrPanel() {
    let panel = document.getElementById(QR_PANEL_ID);
    if (panel) return panel;

    const style = document.createElement("style");
    style.id = QR_PANEL_ID + "-style";
    style.textContent = [
      TM_TOKENS,
      /* ⚠️ 这张卡片是给**客户**扫的，视觉刻意贴着票易通的「发票发送/下载」弹窗
         （2px 圆角 + #1890ff + 灰字提示），这是 2026-12-09 红领巾指定的：
         客户看着跟票易通自己发的没差别，才不会被当成野链接。
         所以这里不并进内部那套 10/14px 圆角 + #237ffe 的体系 —— 别顺手「统一」掉。
         这次只修两件不属于风格的事：① 建 DOM 即显示导致的空卡片闪烁；
         ② 弹层没有任何进出场（display 硬切）。 */
      "div#" + QR_PANEL_ID + "{position:fixed;inset:0;z-index:2147483640;display:none;",
      "align-items:center;justify-content:center;background:rgba(0,0,0,.45);",
      "opacity:0;transition:opacity 180ms cubic-bezier(.22,.61,.36,1);",
      "font:14px/1.6 -apple-system,BlinkMacSystemFont,'Segoe UI','Microsoft YaHei',sans-serif;color:rgba(0,0,0,.85)}",
      "div#" + QR_PANEL_ID + ".is-shown{opacity:1}",
      "div#" + QR_PANEL_ID + " .tm-qr-card{width:430px;max-width:94vw;max-height:92vh;",
      "display:flex;flex-direction:column;overflow:hidden;",
      "background:#fff;border-radius:6px;box-shadow:0 12px 40px rgba(0,0,0,.2);",
      "transform:scale(.985);transition:transform 180ms cubic-bezier(.22,.61,.36,1)}",
      "div#" + QR_PANEL_ID + ".is-shown .tm-qr-card{transform:scale(1)}",
      "@media (prefers-reduced-motion: reduce){",
      "div#" + QR_PANEL_ID + " .tm-qr-card,div#" + QR_PANEL_ID + ".is-shown .tm-qr-card{transform:none;transition:none}}",
      "div#" + QR_PANEL_ID + " .tm-qr-head{display:flex;align-items:center;justify-content:space-between;",
      "flex:0 0 auto;padding:14px 18px;border-bottom:1px solid #f0f0f0}",
      "div#" + QR_PANEL_ID + " .tm-qr-title{font-size:15px;font-weight:600}",
      "div#" + QR_PANEL_ID + " .tm-qr-x{border:0;background:none;font-size:20px;line-height:1;",
      "color:#999;cursor:pointer;padding:0 4px;border-radius:4px}",
      "div#" + QR_PANEL_ID + " .tm-qr-x:hover{color:#333;background:#f5f5f5}",
      "div#" + QR_PANEL_ID + " .tm-qr-x:focus-visible{outline:2px solid #1890ff;outline-offset:2px}",
      "div#" + QR_PANEL_ID + " .tm-qr-body{flex:1 1 auto;min-height:0;overflow:auto;background:#fff}",
      "div#" + QR_PANEL_ID + " .tm-qr-canvas{display:block;width:100%;height:auto}",
      "div#" + QR_PANEL_ID + " .tm-qr-actions{display:flex;justify-content:center;gap:14px;",
      "flex:0 0 auto;padding:12px 16px;border-top:1px solid #f0f0f0;background:#fff}",
      "div#" + QR_PANEL_ID + " .tm-qr-btn{padding:5px 16px;border:1px solid #1890ff;border-radius:2px;",
      "background:#fff;color:#1890ff;cursor:pointer;font-size:13px;",
      "transition:background 150ms,border-color 150ms,color 150ms,transform 100ms}",
      "div#" + QR_PANEL_ID + " .tm-qr-btn:hover{background:#1890ff;color:#fff}",
      "div#" + QR_PANEL_ID + " .tm-qr-btn:active{transform:scale(.97)}",
      "div#" + QR_PANEL_ID + " .tm-qr-btn:focus-visible{outline:2px solid #1890ff;outline-offset:2px}",
      "div#" + QR_PANEL_ID + " .tm-qr-btn:disabled{opacity:.5;cursor:default}",
    ].join("");
    document.head.appendChild(style);

    panel = document.createElement("div");
    panel.id = QR_PANEL_ID;
    panel.innerHTML =
      '<div class="tm-qr-card">' +
      '<div class="tm-qr-head"><span class="tm-qr-title">发票二维码</span>' +
      '<button type="button" class="tm-qr-x" aria-label="关闭">×</button></div>' +
      '<div class="tm-qr-body"><canvas class="tm-qr-canvas"></canvas></div>' +
      '<div class="tm-qr-actions">' +
      '<button type="button" class="tm-qr-btn" data-act="image">复制图片</button>' +
      '<button type="button" class="tm-qr-btn" data-act="save">保存 PNG</button>' +
      '<button type="button" class="tm-qr-btn" data-act="link">复制发票链接</button>' +
      "</div>" +
      "</div>";

    panel.addEventListener("click", (event) => {
      if (event.target === panel) closeQrPanel();
    });
    panel.querySelector(".tm-qr-x").addEventListener("click", closeQrPanel);

    panel.addEventListener("click", async (event) => {
      const button = event.target?.closest?.(".tm-qr-btn");
      if (!button) return;
      event.preventDefault();
      event.stopPropagation();

      const act = button.dataset.act;
      const canvas = panel.querySelector(".tm-qr-canvas");
      const label = button.textContent;

      if (act === "link") {
        const ok = copyPlainText(panel.dataset.link || "");
        button.textContent = ok ? "已复制" : "复制失败";
        setTimeout(() => {
          button.textContent = label;
        }, 1200);
        return;
      }

      if (act === "image") {
        button.disabled = true;
        const ok = await copyCanvasImage(canvas);
        button.disabled = false;
        button.textContent = ok ? "已复制" : "复制失败";
        setTimeout(() => {
          button.textContent = label;
        }, 1800);
        return;
      }

      if (act === "save") {
        button.disabled = true;
        downloadCanvas(canvas, panel.dataset.fileName || "发票二维码.png");
        button.disabled = false;
        button.textContent = "已保存";
        setTimeout(() => {
          button.textContent = label;
        }, 1200);
      }
    });

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && document.getElementById(QR_PANEL_ID)) {
        closeQrPanel();
      }
    });

    document.body.appendChild(panel);
    return panel;
  }

  function copyPlainText(text) {
    if (!text) return false;
    try {
      const area = document.createElement("textarea");
      area.value = text;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand("copy");
      area.remove();
      return ok;
    } catch (error) {
      return false;
    }
  }

  async function copyCanvasImage(canvas) {
    try {
      const blob = await new Promise((resolve) =>
        canvas.toBlob(resolve, "image/png")
      );
      if (!blob || typeof ClipboardItem === "undefined") return false;
      if (!navigator.clipboard || !navigator.clipboard.write) return false;
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      return true;
    } catch (error) {
      return false;
    }
  }

  function downloadCanvas(canvas, fileName) {
    try {
      canvas.toBlob((blob) => {
        if (!blob) return;
        triggerFileDownload(URL.createObjectURL(blob), fileName);
      }, "image/png");
    } catch (error) {
      /* 下载兜底也失败就算了，二维码本身还在屏幕上 */
    }
  }

  function showQrPanel(invoice, invoiceNo, url, order) {
    const panel = ensureQrPanel();
    const canvas = panel.querySelector(".tm-qr-canvas");
    const amount =
      invoice && invoice.amountWithTax != null
        ? Number(invoice.amountWithTax).toFixed(6)
        : "";
    const orderInfo = order || null;

    panel.dataset.link = url;
    panel.dataset.fileName = "发票二维码_" + invoiceNo + ".png";

    renderQrCardCanvas(canvas, {
      url,
      invoiceNo,
      purchaserName: (invoice && invoice.purchaserName) || "",
      amount,
      orderName: (orderInfo && orderInfo.orderName) || "",
      orderCode: (orderInfo && orderInfo.orderCode) || "",
    });

    /* 显示（2026-12-12）：面板默认 display:none —— 以前建 DOM 那一刻就 flex，
       所以点「二维码」会先闪出一个空白卡片，等接口回来才填内容。 */
    delete panel.dataset.tmClosing;
    clearTimeout(panel.__tmRemoveTimer);
    panel.style.display = "flex";
    // 同一帧改 display + opacity 不过渡，等一帧再上 is-shown
    requestAnimationFrame(() => panel.classList.add("is-shown"));
  }

  async function startInvoiceQr(applyCode) {
    const cached = qrLinkCache.get(applyCode);
    if (cached && Date.now() - cached.at < DOWNLOAD_CACHE_TTL) {
      showQrPanel(cached.invoice, cached.invoiceNo, cached.url);
      attachQrOrderInfo(cached.invoice, cached.invoiceNo, cached.url, applyCode);
      return;
    }

    ensureQrPanel();
    showDownloadTip("正在生成二维码…", "progress", 20000);

    // 短链必须在登录态下取（跟「下载发票」同一个接口，命中缓存就不重复请求）
    let urls = null;
    try {
      urls = await getInvoiceUrls(applyCode);
    } catch (error) {
      urls = null;
    }
    const pdfUrl = urls && urls.pdf;
    if (!pdfUrl) {
      closeQrPanel();
      showDownloadTip("这张发票取不到下载链接，无法生成二维码", false);
      return;
    }

    const invoiceNo = await fetchInvoiceNoByHeader(pdfUrl);
    if (!invoiceNo) {
      closeQrPanel();
      showDownloadTip("取不到发票号码，无法生成二维码", false);
      return;
    }

    const invoice = await fetchYpyInvoice(invoiceNo);
    if (!invoice) {
      closeQrPanel();
      showDownloadTip("票易通未查到这张发票（" + invoiceNo + "）", false);
      return;
    }

    const url = buildYpyLink(invoice);
    qrLinkCache.set(applyCode, { url, invoice, invoiceNo, at: Date.now() });
    if (qrLinkCache.size > DOWNLOAD_CACHE_MAX) {
      qrLinkCache.delete(qrLinkCache.keys().next().value);
    }

    showQrPanel(invoice, invoiceNo, url);
    attachQrOrderInfo(invoice, invoiceNo, url, applyCode);
    showDownloadTip("二维码已生成，可直接给客户扫", true);
  }

  function ensureDownloadMenu() {
    let menu = document.getElementById(DOWNLOAD_MENU_ID);

    // 页面上可能残留别的版本建的同名菜单（例如新旧两版并存时装过），结构对不上就重建
    if (menu && menu.dataset.tmBuild !== "4") {
      menu.remove();
      menu = null;
    }
    if (menu) return menu;

    const style = document.createElement("style");
    style.id = DOWNLOAD_MENU_ID + "-style";
    style.textContent = [
      TM_TOKENS,
      "div#" + DOWNLOAD_MENU_ID + "{position:fixed;z-index:2147483600;display:none;",
      "min-width:150px;padding:6px 0;background:#fff;border:1px solid var(--tm-line-2);",
      "border-radius:var(--tm-r-card);",
      "box-shadow:var(--tm-shadow-card);color:var(--tm-text-1);",
      "opacity:0;transform:scale(.96);transform-origin:top left;",
      "transition:opacity 140ms cubic-bezier(.22,.61,.36,1),transform 140ms cubic-bezier(.22,.61,.36,1);",
      "font:var(--tm-fs-md)/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI','Microsoft YaHei',sans-serif;",
      "user-select:none;-webkit-user-select:none}",
      /* 从点击处「长出来」（§7 空间一致性）而不是凭空淡入 */
      "div#" + DOWNLOAD_MENU_ID + ".is-shown{opacity:1;transform:scale(1)}",
      "@media (prefers-reduced-motion: reduce){",
      "div#" + DOWNLOAD_MENU_ID + "{transform:none;transition:opacity 140ms linear}",
      "div#" + DOWNLOAD_MENU_ID + ".is-shown{transform:none}}",
      "div#" + DOWNLOAD_MENU_ID + " .tm-inv-menu-item{display:flex;align-items:center;",
      "justify-content:space-between;gap:16px;padding:7px 14px;cursor:pointer;white-space:nowrap;",
      "transition:background 120ms,color 120ms}",
      "div#" + DOWNLOAD_MENU_ID + " .tm-inv-menu-item:hover{background:var(--tm-blue-weak);color:var(--tm-blue-dark)}",
      "div#" + DOWNLOAD_MENU_ID + " .tm-inv-menu-item.is-disabled{opacity:.4;cursor:not-allowed;",
      "pointer-events:none}",
      "div#" + DOWNLOAD_MENU_ID + " .tm-inv-menu-item.is-busy .tm-inv-menu-label{color:var(--tm-blue-dark)}",
      "div#" + DOWNLOAD_MENU_ID + " .tm-inv-menu-hint{color:var(--tm-text-3);font-size:var(--tm-fs-sm)}",
      "div#" + DOWNLOAD_MENU_ID + " .tm-inv-menu-item:hover .tm-inv-menu-hint{color:var(--tm-blue)}",
      "div#" + DOWNLOAD_MENU_ID + " .tm-inv-menu-sep{height:1px;margin:5px 0;background:var(--tm-line)}",
    ].join("");
    document.head.appendChild(style);

    menu = document.createElement("div");
    menu.id = DOWNLOAD_MENU_ID;
    menu.dataset.tmBuild = "4";
    menu.appendChild(buildMenuItem("PDF 格式", "左键直下", "pdf"));
    menu.appendChild(buildMenuItem("OFD 格式", "", "ofd"));
    menu.appendChild(buildMenuItem("XML 格式", "", "xml"));

    const sep = document.createElement("div");
    sep.className = "tm-inv-menu-sep";
    menu.appendChild(sep);

    menu.appendChild(buildMenuItem("二维码", "客户自选格式", "qr"));
    menu.appendChild(buildMenuItem("使用原网页弹窗", "选格式", "origin"));

    // 菜单内的按下不能被外层的「点空白关闭」抢先吃掉
    menu.addEventListener("mousedown", (event) => event.stopPropagation(), true);

    menu.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();

      const item = event.target?.closest?.(".tm-inv-menu-item");
      if (!item || item.classList.contains("is-disabled")) return;

      const link = menuTargetLink;
      const type = item.dataset.type;
      hideDownloadMenu();

      // 链接被重渲染掉了就放弃，别让这次点击毫无反应
      if (!link || !link.isConnected) return;

      if (type === "qr") {
        const qrCode = getRowApplyCode(link.closest("tr"));
        if (!qrCode) {
          openSiteDialog(link);
          return;
        }
        startInvoiceQr(qrCode);
        return;
      }

      if (type === "origin") {
        openSiteDialog(link);
        return;
      }

      const applyCode = getRowApplyCode(link.closest("tr"));
      if (!applyCode) {
        openSiteDialog(link);
        return;
      }
      startDownload(applyCode, type);
    });

    document.body.appendChild(menu);
    return menu;
  }

  // 打开菜单时刷新：按缓存灰掉这张发票没有的格式
  function syncMenuAvailability(menu, applyCode) {
    const cached = downloadUrlCache.get(applyCode);
    const fresh =
      cached && Date.now() - cached.at < DOWNLOAD_CACHE_TTL ? cached.urls : null;

    menu.querySelectorAll(".tm-inv-menu-item").forEach((item) => {
      const type = item.dataset.type || "";
      if (!DOWNLOAD_FORMAT_FIELD[type]) return;

      const available = !fresh || !!fresh[type];
      item.classList.toggle("is-disabled", !available);
      item.title = available
        ? ""
        : "这张发票没有 " + DOWNLOAD_FORMAT_LABEL[type] + " 文件";
    });

  }

  function showDownloadMenu(link, clientX, clientY) {
    hideHoverTip();
    const menu = ensureDownloadMenu();
    menuTargetLink = link;
    syncMenuAvailability(menu, getRowApplyCode(link.closest("tr")));

    clearTimeout(menu.__tmHideTimer);
    menu.style.pointerEvents = "";
    menu.classList.remove("is-shown");
    menu.style.display = "block";
    menu.style.left = "0px";
    menu.style.top = "0px";
    /* 量尺寸前先把进场用的 scale 去掉 —— 带 scale(.96) 量出来的 rect 是缩过的，
       定位会往里偏 4%。量完再复位成起始态，下一帧进 is-shown。 */
    menu.style.transform = "scale(1)";

    const rect = menu.getBoundingClientRect();
    const gap = 8;
    const maxLeft = window.innerWidth - rect.width - gap;
    const maxTop = window.innerHeight - rect.height - gap;

    const left = Math.min(Math.max(gap, clientX), Math.max(gap, maxLeft));
    const top = Math.min(Math.max(gap, clientY), Math.max(gap, maxTop));

    menu.style.left = Math.round(left) + "px";
    menu.style.top = Math.round(top) + "px";

    // 从点击点「长出来」（§7 锚定来源）：origin 换算成菜单内坐标，夹在自身范围内
    menu.style.transformOrigin =
      Math.max(0, Math.min(rect.width, clientX - left)) +
      "px " +
      Math.max(0, Math.min(rect.height, clientY - top)) +
      "px";
    menu.style.transform = "";

    requestAnimationFrame(() => menu.classList.add("is-shown"));
  }

  // 抢在站点自己的 onClick 之前接管（document 捕获阶段，React 的委托跑在后面）
  document.addEventListener(
    "click",
    (event) => {
      if (!enabled) return;

      const link = getDownloadLink(event.target);
      if (!link) return;

      // 右键菜单选了「使用原网页弹窗」：放行这一次，让站点自己弹「选格式」
      if (bypassNextClick) {
        bypassNextClick = false;
        return;
      }

      // 拿不到申请单号就放行，退回站点原来的「选格式」弹窗，不至于点不动
      const applyCode = getRowApplyCode(link.closest("tr"));
      if (!applyCode) return;

      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();

      hideDownloadMenu();
      hideHoverTip();
      startDownload(applyCode, "pdf");
    },
    true
  );

  // 右键「下载发票」：接管浏览器原生右键菜单，换成格式菜单
  document.addEventListener(
    "contextmenu",
    (event) => {
      if (!enabled) return;

      const link = getDownloadLink(event.target);
      if (!link) return;

      // 没有申请单号的发票不接管，保留浏览器原生右键菜单
      if (!getRowApplyCode(link.closest("tr"))) return;

      event.preventDefault();
      event.stopPropagation();

      showDownloadMenu(link, event.clientX, event.clientY);
    },
    true
  );

  // 点别处 / Esc / 滚动 / 改窗口大小 都收起菜单
  document.addEventListener(
    "mousedown",
    (event) => {
      if (!isMenuVisible()) return;
      const menu = document.getElementById(DOWNLOAD_MENU_ID);
      if (menu && menu.contains(event.target)) return;
      hideDownloadMenu();
    },
    true
  );

  document.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Escape" && isMenuVisible()) {
        hideDownloadMenu();
      }
    },
    true
  );

  window.addEventListener(
    "scroll",
    () => {
      hideDownloadMenu();
      hideHoverTip();
    },
    true
  );
  window.addEventListener(
    "resize",
    () => {
      hideDownloadMenu();
      hideHoverTip();
    },
    true
  );

  /******************** 8.6) 商品明细：详情接口 → 金额格小字 + 悬停浮层 ********************/
  /* 列表接口（/invoice/merge/list）只给一个 custCount 汇总人数，逐行明细只存在详情接口里。
     ⇒ 对当前页每一行单独查一次详情（串行 + 间隔 70ms + 缓存 10 分钟），拿到 taxableList 后：
        ① 金额格下面挂一行「30人×685」（数量 + 单位 + 单价）；
        ② 鼠标停在金额格上 → 浮层里看完整明细（商品名称 / 单位 / 数量 / 单价 / 价税合计）。

     单价页面不提供，用 amount / taxableCustCount 现算（4200 / 12 = 350）。
     ⚠️ 数量留空时这个键是 undefined（不是 0）⇒ 算不出单价，就标「不写明细」，不瞎猜。 */

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function formatQty(value) {
    if (!Number.isFinite(value)) return "";
    return String(Math.round(value * 10000) / 10000);
  }

  function formatPrice(value) {
    if (!Number.isFinite(value)) return "";
    return String(Math.round(value * 100) / 100);
  }

  function normalizeDetailItems(list) {
    if (!Array.isArray(list)) return [];

    return list.map((item) => {
      const rawQty = item && item.taxableCustCount;
      const qty =
        rawQty === null || rawQty === undefined || rawQty === ""
          ? null
          : Number(rawQty);
      const safeQty = Number.isFinite(qty) ? qty : null;
      // 数量 0 等同于没填：算不出单价，单价 = 金额 / 0 会变成 Infinity。
      // 而且真实业务里「0 人」的发票行没有意义（2026-10-27 实测确有 qty=0 的数据，
      // 不拦的话金额格小字会显示成孤零零一个「0」）。
      const usableQty = safeQty && safeQty > 0 ? safeQty : null;
      const rawRate = item && item.taxRate;
      const taxRate =
        rawRate === null || rawRate === undefined || rawRate === ""
          ? null
          : Number(rawRate);
      const amount = Number(item && item.amount);

      return {
        name: normText(item && item.taxableName) || "—",
        unit: normText(item && item.unit),
        qty: usableQty,
        // 单价 = 本行价税合计 / 数量；数量为 0 或缺失就没有单价
        unitPrice: usableQty ? (Number.isFinite(amount) ? amount / usableQty : null) : null,
        amount: Number.isFinite(amount) ? amount : 0,
        // 2026-12-19：预览票面要显示申请明细里的这两项 + 税率（详情接口实测都有）
        specifications: normText(item && item.specifications),
        code: normText(item && item.taxableCode),
        taxRate: Number.isFinite(taxRate) ? taxRate : null,
      };
    });
  }

  function getCachedDetailEntry(applyCode) {
    const entry = detailCache.get(applyCode);
    if (!entry) return null;
    if (Date.now() - entry.at > DETAIL_CACHE_TTL) {
      detailCache.delete(applyCode);
      return null;
    }
    return entry;
  }

  function getCachedDetail(applyCode) {
    const entry = getCachedDetailEntry(applyCode);
    return entry ? entry.items : null;
  }

  let detailPersistTimer = 0;

  /* 只写「精简版」：字段名压成一个字母、跳过空值，800 条约 60KB —— 太大容易碰到
     localStorage 5MB 的单域名上限（站点自己也在用）。 */
  function detailStoreSnapshot() {
    const items = {};
    detailCache.forEach((entry, code) => {
      items[code] = {
        at: entry.at,
        // 指纹单独存：v2 老数据没有这个字段，读的时候按 null 处理
        a: Number.isFinite(entry.amount) ? entry.amount : null,
        // 订单 [裸单号, 订单名称]：缓存命中时不用拉详情也能画抬头提醒 / 来源格单号
        o: (entry.orders || []).map((order) => [order.code, order.name || ""]),
        i: entry.items.map((item) => [
          item.name,
          item.unit,
          item.qty,
          item.unitPrice,
          item.amount,
          item.specifications || "",
          item.code || "",
          Number.isFinite(item.taxRate) ? item.taxRate : null,
        ]),
      };
    });
    return { v: DETAIL_STORE_VERSION, items };
  }

  function saveDetailStore() {
    detailPersistTimer = 0;

    if (detailCache.size > DETAIL_CACHE_MAX) {
      // 超上限：把最久没写入的挤出去（Map 的插入顺序 ≈ 访问先后）
      const extra = detailCache.size - DETAIL_CACHE_MAX;
      let removed = 0;
      for (const code of detailCache.keys()) {
        if (removed >= extra) break;
        detailCache.delete(code);
        removed += 1;
      }
    }

    try {
      localStorage.setItem(DETAIL_STORE_KEY, JSON.stringify(detailStoreSnapshot()));
    } catch (error) {
      // 写不进去（配额满 / 隐私模式）：清掉重试一次，还不行就只留内存
      try {
        localStorage.removeItem(DETAIL_STORE_KEY);
        localStorage.setItem(DETAIL_STORE_KEY, JSON.stringify(detailStoreSnapshot()));
      } catch (inner) {}
    }
  }

  // 一次写整张表会反复序列化，攒一下再写
  function scheduleDetailPersist() {
    if (detailPersistTimer) return;
    detailPersistTimer = setTimeout(saveDetailStore, 1200);
  }

  function loadDetailStore() {
    try {
      const raw = localStorage.getItem(DETAIL_STORE_KEY);
      if (!raw) return;
      const data = JSON.parse(raw);
      // ⚠️ 只认当前版本 v4：v2 条目没有金额指纹，v3 没规格型号 / 商品编号 / 商品税率 ——
      //    旧条目没法判断还可不可信，继续用会把错的值永久固化（升级第一屏必踩）。
      //    所以旧版整份作废，升级后首屏按正常队列重拉一遍（50 行 × 70ms ≈ 3.5s，一次性）。
      if (!data || data.v !== DETAIL_STORE_VERSION || !data.items) return;

      const now = Date.now();
      Object.entries(data.items).forEach(([code, entry]) => {
        if (!entry || !Array.isArray(entry.i)) return;
        if (!entry.at || now - entry.at > DETAIL_CACHE_TTL) return;

        const items = entry.i.map((row) => ({
          name: row[0] || "—",
          unit: row[1] || "",
          qty: Number.isFinite(row[2]) ? row[2] : null,
          unitPrice: Number.isFinite(row[3]) ? row[3] : null,
          amount: Number.isFinite(row[4]) ? row[4] : 0,
          specifications: typeof row[5] === "string" ? row[5] : "",
          code: typeof row[6] === "string" ? row[6] : "",
          taxRate: Number.isFinite(row[7]) ? row[7] : null,
        }));

        const orders = Array.isArray(entry.o)
          ? entry.o
              .map((row) => ({
                code: row && typeof row[0] === "string" ? row[0].trim() : "",
                name: row && typeof row[1] === "string" ? row[1] : "",
              }))
              .filter((order) => order.code)
          : [];

        detailCache.set(code, {
          items,
          at: entry.at,
          // v2 老条目没有 a ⇒ 留 null，渲染时从金额格补记（不触发重拉）
          amount: Number.isFinite(entry.a) ? entry.a : null,
          orders,
        });
        // 缓存命中不会走 absorbDetailData → 订单得在这里回填，否则抬头提醒 / 来源格单号全丢
        if (orders.length) orderCodesByApply.set(code, orders);
      });
    } catch (error) {}
  }

  function clearDetailStore() {
    detailCache.clear();
    detailFailed.clear();
    detailRequested.clear();
    try {
      localStorage.removeItem(DETAIL_STORE_KEY);
    } catch (error) {}
  }

  function setDetailCache(applyCode, items, amount, orders) {
    if (detailCache.size >= DETAIL_CACHE_MAX) {
      detailCache.delete(detailCache.keys().next().value);
    }
    const orderList = Array.isArray(orders) ? orders : [];
    detailCache.set(applyCode, {
      items,
      at: Date.now(),
      amount: Number.isFinite(amount) ? amount : null,
      orders: orderList,
    });
    if (orderList.length) orderCodesByApply.set(applyCode, orderList);
    detailFailed.delete(applyCode);
    scheduleDetailPersist();
  }

  loadDetailStore();

  // 攒着的那次写入没落地就关页面/刷新 → 立刻补写，别白拉一遍接口
  window.addEventListener(
    "pagehide",
    () => {
      if (!detailPersistTimer) return;
      clearTimeout(detailPersistTimer);
      saveDetailStore();
    },
    true
  );

  // 金额格下面那行小字：单行「30人×685」；多行只写「多条明细」。
  /* ⚠️ 多行**不算**「合计人数 × 均价」（用户 2026-10-27 明确否掉）：
     不同商品单价本来就不一样，把人数相加再拿总金额除，得到的「均价」没有参考意义。
     而且「4 项 · 522 × 335.63」这种长串会把金额列硬生生撑宽。
     想看每一行的人数/单价 → 鼠标停在金额格上，浮层里逐行列着，那才是有意义的。

     ⚠️ 2026-11-05 用户口径：
       ① 数量留空 ⇒ 这张票是「不写明细」开的（只有金额、没开数量单位和单价），
          打「不写明细」。原来叫「数量未填」，容易被读成「这里漏填了」。
       ② 有数量就把单位夹在数量和单价中间：30人×685（单位原样照抄明细里的「单位」列）。
          不加空格是为了别把金额列撑宽 —— 这行是 nowrap + 省略号，多一个字就可能被截。
       ③ ⚠️ 2026-11-16 用户口径（推翻 11-05 的「不算错、不变红」）：
          **单位、数量都写了才算正常**，缺任意一项就把这行小字标红（见 .is-incomplete）：
          有数量没单位 ⇒ 显示「30×685」并标红；数量为空 ⇒ 「不写明细」并标红。
          ⛔ 别用原生 title 提示 —— 金额格的浮层 220ms 就自己弹了，原生 tooltip 随后又压上来，
             两个框叠在一起（状态格那边就是因为同样的原因把站点 tooltip 屏蔽了）。 */
  const NO_DETAIL_LABEL = "不写明细";
  const INCOMPLETE_NOTE = "明细缺单位或缺数量 —— 金额格那行已标红";

  function buildDetailSummary(items) {
    if (!items.length) return "无商品明细";

    if (items.length === 1) {
      const item = items[0];
      if (item.qty === null) return NO_DETAIL_LABEL;
      const qtyText = formatQty(item.qty) + (item.unit || "");
      if (item.unitPrice === null) return qtyText;
      return qtyText + "×" + formatPrice(item.unitPrice);
    }

    return "多条明细";
  }

  /* 「单位、数量都写了」才算正常（用户 2026-11-16 口径）—— 缺任意一项就标红：
       · 整张票没有明细（[]）／数量为空（qty === null）⇒ 明细不全，红；
       · 有数量、单位空 ⇒ 明细不全，红；
       · 多行明细里只要有一条缺 ⇒ 整行小字红（缺哪一条看 hover 浮层，那格也标红）。
     ⚠️ 2026-11-05 那版把「有数量没单位」当业务允许、只压一条浅虚线 —— 已按新口径推翻。 */
  function isIncompleteDetail(items) {
    if (!items.length) return true;
    return items.some((item) => item.qty === null || !item.unit);
  }

  function renderDetailHint(cell, items) {
    if (!cell) return;

    const text = buildDetailSummary(items);
    const incomplete = isIncompleteDetail(items);
    cell.setAttribute("data-tm-amount", "1");

    let hint = cell.querySelector(":scope > .tm-qty-hint");
    if (!hint) {
      hint = document.createElement("span");
      hint.className = "tm-qty-hint";
      // append 到末尾 ⇒ flex-wrap 里落到金额下面那一行
      cell.appendChild(hint);
    }

    // ⚠️ 同值不写：脚本自己盯着整张表，写回一样的值也算一次变更
    if (hint.textContent !== text) hint.textContent = text;
    // 缺单位 / 缺数量一律标红（用户 2026-11-16）；缺哪项看 hover 浮层脚注（INCOMPLETE_NOTE）
    hint.classList.toggle("is-incomplete", incomplete);
  }

  /* 缓存里的明细还可不可信？返回命中的失效原因数组，空数组 = 可信。
     用户 2026-11-21 口径：不写明细、多条明细、明细变化、金额变化 —— 四种都当「变过」处理。
     ⚠️ 只有 ① 是当场能对上的硬信号；②③④ 都没有服务端版本号可比，只能靠时间窗限流，
        否则每行每次渲染都判一次失效。
     ⚠️ 返回数组而不是单个原因：某个原因这一轮已经重拉过（配额用完）时，
        不能把它顺带的其他原因也一起挡掉。 */
  function detailStaleReasons(entry, amountNow) {
    const items = Array.isArray(entry.items) ? entry.items : [];
    const aged = Date.now() - (entry.at || 0) > DETAIL_RECHECK_MS;
    const reasons = [];

    // ① 金额变了 —— 不看时间窗：改完就该刷
    const amountChanged =
      amountNow !== null &&
      Number.isFinite(entry.amount) &&
      Math.abs(amountNow - entry.amount) > 0.005;
    if (amountChanged) {
      reasons.push("amount");
    } else if (items.length === 1 && amountNow !== null) {
      // ② 明细变化：单条明细的价税合计必须等于列表金额，对不上 ⇒ 明细被改过。
      //    只在上面的金额没变时才判 —— 金额自己变了的话，合计当然也对不上，那是同一件事，别重复刷。
      //    ⛔ 多条不比合计：合并开票 / 拆分那几行的两个口径本来就不等，比了会整表乱刷
      const only = items[0];
      if (only.qty !== null && Math.abs(only.amount - amountNow) > 0.01) reasons.push("sum");
    }

    // ③ 不写明细（没有明细行 / 数量全空）：重新编辑时可能把数量和单位补上了
    if (!items.length || items.every((item) => item.qty === null)) {
      if (aged) reasons.push("empty");
    } else if (items.length > 1 && aged) {
      // ④ 多条明细：合计验不了、条数也看不到，只能定期整条重拉一遍
      reasons.push("multi");
    }

    return reasons;
  }

  /* 判定失效 ⇒ 放开这张票的缓存并重新排队。
     同一行同一个原因只重拉一次（detailStaleRetry 存 Set）：
     「金额永远对不上」「多明细拉回来还是多明细」这类情况重拉也没用，不能无限刷接口。
     返回 true = 已排队重拉（本轮先留着旧小字，等新数据覆盖，不闪空）。 */
  function markDetailStale(applyCode, reason) {
    let used = detailStaleRetry.get(applyCode);
    if (!used) {
      used = new Set();
      detailStaleRetry.set(applyCode, used);
    }
    if (used.has(reason)) return false;
    used.add(reason);

    detailFailed.delete(applyCode);
    detailRequested.delete(applyCode); // 会话内本来只拉一次，这里要放开
    detailForce.add(applyCode);
    queueDetailFetch(applyCode);
    return true;
  }

  // 每行处理时都会走到这里：缓存命中先过失效判定，该重拉就重拉；没命中就排队
  function ensureDetailHint(tr, amountIdx) {
    const cell = tr && tr.children[amountIdx];
    if (!cell) return;

    const applyCode = getRowApplyCode(tr);
    if (!applyCode) return;

    const entry = getCachedDetailEntry(applyCode);
    if (entry) {
      const amountNow = parseAmountNumber(getAmountText(cell));

      // 指纹缺失（旁听页面「详情」写进来的）：就地把当前金额记上，但判定照走 ——
      // 「不写明细 / 多条明细」这两种形态该重验还是要重验。
      if (entry.amount === null || entry.amount === undefined) {
        if (amountNow !== null) {
          entry.amount = amountNow;
          scheduleDetailPersist();
        }
      }

      // 命中多个原因时逐个尝试：配额按原因分桶，第一个还能放行的就重拉
      for (const reason of detailStaleReasons(entry, amountNow)) {
        if (markDetailStale(applyCode, reason)) return;
      }

      renderDetailHint(cell, entry.items);
      return;
    }
    if (detailFailed.has(applyCode)) return;

    queueDetailFetch(applyCode);
  }

  function refreshRowHint(applyCode) {
    // 抬头核对只依赖详情里的订单名称（orderItemDTOS），不依赖明细有没有拉回来 → 先画它
    refreshRowTitleHint(applyCode);

    const items = getCachedDetail(applyCode);
    if (!items || !observedTableRoot) return;

    const row = getBodyRows(observedTableRoot).find(
      (tr) => getRowApplyCode(tr) === applyCode
    );
    if (!row) return;

    const amountIdx = getHeaderIndexMap(observedTableRoot).get(AMOUNT_COLUMN_HEADER);
    if (amountIdx === undefined) return;

    renderDetailHint(row.children[amountIdx], items);

    // 批量下载面板开着时，那一行的「数量 × 单价」也跟着补上
    syncBatchRowQty(applyCode);

    // 浮层正开着这一行 → 内容跟着更新
    const pop = document.getElementById(DETAIL_POP_ID);
    if (pop && pop.style.display !== "none" && pop.dataset.applyCode === applyCode) {
      renderDetailPop(pop, applyCode, items);
      positionDetailPop(pop, row.children[amountIdx]);
    }

    // 预览弹窗正开着这一行 → 按新明细 / 新行数据重画票面
    refreshOpenInvoicePreview(applyCode);
  }

  /******************** 6.8) 抬头核对：抬头 ≠ 订单名称 → 开票客户格下面一行小字 ********************/
  /* 「抬头」= 列表里的开票客户（接口 customerCompanyName / 行的客户名），
     「订单名称」= 这张发票详情 orderItemDTOS[].orderName。
     只有当订单名称里**找不到**抬头时才提醒（双向包含：抬头 ⊂ 订单名 或 订单名 ⊂ 抬头 都算对得上），
     因为订单名通常是「单位名 + 年份 + 美年…本地」这种带后缀的长串。
     订单名称含聚合单关键词（市场部 / 散户…）的跳过 —— 那种单下挂着很多不同单位的客户，
     抬头对不上订单名是正常的，提醒了反而是噪音。 */

  // 比较前归一化：去掉所有空白/零宽字符，全角括号统一成半角
  function normalizeTitleCompare(value) {
    return String(value == null ? "" : value)
      .replace(/[\s\u200b-\u200d\ufeff]/g, "")
      .replace(/（/g, "(")
      .replace(/）/g, ")")
      .replace(/【/g, "[")
      .replace(/】/g, "]");
  }

  function isIgnoredOrderName(orderName) {
    if (!orderName) return false;
    return TITLE_CHECK_IGNORE.some((kw) => kw && orderName.indexOf(kw) !== -1);
  }

  /* 返回 null = 不提醒（没拿到订单名 / 全是聚合单 / 抬头能在订单名里找到）；
     返回字符串数组 = 不一致时要挂出来的订单名称。 */
  function titleMismatchOrderNames(applyCode) {
    const orders = applyCode ? orderCodesByApply.get(applyCode) : null;
    if (!orders || !orders.length) return null;

    const snap = rowSnapshot.get(applyCode);
    let title = snap && snap.customer ? snap.customer : "";
    if (!title && observedTableRoot) {
      // 快照还没建（旁听还没来得及跑）：退一步从列表格子里读客户名
      const customerIdx = getHeaderIndexMap(observedTableRoot).get("开票客户");
      const row = customerIdx !== undefined ? findRowByApplyCode(applyCode) : null;
      const cell = row ? row.children[customerIdx] : null;
      const first = cell ? cell.querySelector(":scope > .ellipsis") : null;
      title = first ? normText(first.textContent) : "";
    }

    const normalizedTitle = normalizeTitleCompare(title);
    if (!normalizedTitle) return null;

    const meaningful = [];
    orders.forEach((entry) => {
      const name = String((entry && entry.name) || "").trim();
      if (!name || isIgnoredOrderName(name)) return;
      if (!meaningful.includes(name)) meaningful.push(name);
    });
    if (!meaningful.length) return null;

    const hit = meaningful.some((name) => {
      const normalizedName = normalizeTitleCompare(name);
      return (
        normalizedName.includes(normalizedTitle) ||
        normalizedTitle.includes(normalizedName)
      );
    });
    return hit ? null : meaningful;
  }

  /* 只写开票客户格：不一致挂 / 一致或没数据就把自己的小字摘掉。同值不写，防观察器自激。 */
  function ensureTitleHint(tr, customerIdx, applyCode) {
    const cell = customerIdx !== undefined && tr ? tr.children[customerIdx] : null;
    if (!cell) return;

    const orderNames = titleMismatchOrderNames(applyCode);
    const hint = cell.querySelector(":scope > .tm-title-hint");

    if (!orderNames) {
      if (hint) hint.remove();
      if (cell.hasAttribute(TITLE_ALERT_ATTR)) cell.removeAttribute(TITLE_ALERT_ATTR);
      return;
    }

    const orderText = orderNames.join(" / ");
    const text = "≠ 订单名：" + orderText;

    if (cell.getAttribute(TITLE_ALERT_ATTR) !== "1") {
      cell.setAttribute(TITLE_ALERT_ATTR, "1");
    }

    let target = hint;
    if (!target) {
      target = document.createElement("span");
      target.className = TITLE_HINT_CLASS;
      cell.appendChild(target);
    }
    if (target.textContent !== text) target.textContent = text;

    const tip = "抬头和订单名称对不上。订单名称：" + orderText;
    if (target.title !== tip) target.title = tip;
  }

  function refreshRowTitleHint(applyCode) {
    if (!applyCode || !observedTableRoot || !enabled) return;
    const customerIdx = getHeaderIndexMap(observedTableRoot).get("开票客户");
    if (customerIdx === undefined) return;
    const row = findRowByApplyCode(applyCode);
    if (!row) return;
    ensureTitleHint(row, customerIdx, applyCode);
  }

  function queueDetailFetch(applyCode) {
    if (!applyCode || !enabled) return;
    if (detailRequested.has(applyCode)) return;

    detailRequested.add(applyCode);
    detailQueue.push(applyCode);
    runDetailQueue();
  }

  async function fetchDetailData(applyCode) {
    try {
      const response = await fetch(TRUTH_DETAIL_URL, {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          mnClientId: SOA_CLIENT_ID,
        },
        body: JSON.stringify({
          applyCode,
          regionCode: soaRegionCode || DOWNLOAD_FALLBACK_REGION,
        }),
      });
      const json = await response.json();
      return (json && json.data) || null;
    } catch (error) {
      return null;
    }
  }

  async function runDetailQueue() {
    if (detailRunning) return;
    detailRunning = true;

    try {
      while (detailQueue.length) {
        // 连续失败太多次就别硬刷了（接口挂了 / 掉登录），剩下的行标灰不显示
        if (!enabled || detailFailStreak >= DETAIL_FAIL_STOP) {
          detailQueue = [];
          break;
        }

        const applyCode = detailQueue.shift();

        const forced = detailForce.delete(applyCode);
        if (!forced && getCachedDetail(applyCode)) {
          refreshRowHint(applyCode);
          continue;
        }

        const data = await fetchDetailData(applyCode);

        if (data) {
          detailFailStreak = 0;
          // 指纹记「这次拉取时列表上显示的金额」，不是明细合计 ——
          // 合并开票那几行两者本来就不等，记合计会自己判自己过期。
          absorbDetailData(data, readAmountNumberByCode(applyCode));
          refreshRowHint(applyCode);
        } else {
          detailFailStreak += 1;
          detailFailed.add(applyCode);
        }

        await sleep(DETAIL_FETCH_GAP);
      }
    } finally {
      detailRunning = false;
    }
  }

  /* 详情响应既能拿明细，也带着 contractCompanyName —— 顺手把销方公司真值也记上，一次请求两用。 */
  function absorbDetailData(data, amountAtFetch) {
    if (!data || typeof data !== "object") return false;

    const applyCode = typeof data.applyCode === "string" ? data.applyCode : "";
    if (!applyCode) return false;

    // 详情响应里还带着这张发票对应的订单（orderItemDTOS）—— 裸单号留给「来源」格点击、
    // 订单名称留给「抬头 ≠ 订单名」核对；连同明细一起存进缓存，刷新后命中缓存也不用再拉
    const orderItems = Array.isArray(data.orderItemDTOS) ? data.orderItemDTOS : [];
    const orderCodes = [];
    if (orderItems.length) {
      orderItems.forEach((item) => {
        const code = item && typeof item.orderCode === "string" ? item.orderCode.trim() : "";
        if (code && !orderCodes.some((entry) => entry.code === code)) {
          orderCodes.push({ code, name: typeof item.orderName === "string" ? item.orderName : "" });
        }
      });
      if (orderCodes.length) orderCodesByApply.set(applyCode, orderCodes);
    }

    setDetailCache(applyCode, normalizeDetailItems(data.taxableList), amountAtFetch, orderCodes);
    // 详情响应也带销方 / 客户 / 税号 / 金额：同步进行快照，免得下一次列表响应又判成改动
    syncRowSnapshotFromDetail(applyCode, readRowSnapshotPatch(data));

    // 订单名称到了 → 顺手刷新这一行的「抬头 ≠ 订单名」小字
    refreshRowTitleHint(applyCode);

    const sellerName =
      typeof data.contractCompanyName === "string" ? data.contractCompanyName : "";
    if (sellerName && sellerTruth.get(applyCode) !== sellerName) {
      sellerTruth.set(applyCode, sellerName);
      const snap = rowSnapshot.get(applyCode);
      if (snap && snap.seller && snap.seller !== sellerName) {
        // 这条是刚拉回来的新明细，快照同步成新销方，别让下一次列表响应又判成一次改动
        rowSnapshot.set(applyCode, { ...snap, seller: sellerName });
      }
      const row = findRowByApplyCode(applyCode);
      if (row) rowSig.delete(row);
      refreshOpenInvoicePreview(applyCode);
      scheduleWork(false);
    }

    return true;
  }

  // 旁听页面自己点「详情」时的那次响应（这样点过一遍的行，列表立刻就有小字，不用等队列）
  function readDetailFromText(text) {
    if (!text || text.length < 20 || text.length > 2000000) return false;
    if (text.indexOf("taxableList") === -1) return false;

    try {
      // 旁听到的详情没有行上下文，指纹留空；随后渲染那一步会从金额格补记
      const data = JSON.parse(text).data;
      if (!absorbDetailData(data, null)) return false;
      if (data && typeof data.applyCode === "string") refreshRowHint(data.applyCode);
      return true;
    } catch (error) {
      return false;
    }
  }

  /******************** 6.9) 「来源」格 → 点击打开对应 SOA 订单 ********************/
  /* 发票详情只给裸单号；订单改过会生成新记录，order_code = 裸单号 + "-" + N（每改一次 +1）。
     所以点击时模拟订单中心的查询：query_words = 裸单号，从返回行里取 order_code 完整值
     （就是最新版本），再打开 #/order/info?orderCode=完整值。
     实测：发票 INVOICE37937608398280161 → 裸号 SOA37670624240390844
     → 查询返回 SOA37670624240390844-1 → 打开的即最新版本。 */
  /* 静止态只在文字下留一道很淡的点线（取当前文字色 45% 透明），
     表格行被勾选成蓝底白字时也协调；hover 转实线下划线，按下微微变淡。 */
  const ORDER_LINK_CSS = `
      td[data-tm-order-link="1"] {
        cursor: pointer;
        text-decoration: underline dotted;
        text-decoration-color: color-mix(in srgb, currentColor 45%, transparent);
        text-decoration-thickness: 1px;
        text-underline-offset: 3px;
        transition: text-decoration-color .12s ease;
      }
      td[data-tm-order-link="1"]:hover {
        text-decoration: underline solid;
        text-decoration-color: currentColor;
      }
      td[data-tm-order-link="1"]:hover * { text-decoration: underline; }
      td[data-tm-order-link="1"]:active { opacity: .6; }
      td[data-tm-order-link="1"][data-tm-order-busy="1"] { opacity: .45; cursor: progress; }
    `;

  function ensureOrderLinkStyle() {
    const existing = document.getElementById(ORDER_LINK_STYLE_ID);
    if (existing && existing.textContent === ORDER_LINK_CSS) return;

    const style = existing || document.createElement("style");
    style.id = ORDER_LINK_STYLE_ID;
    style.textContent = ORDER_LINK_CSS;
    if (!existing) document.head.appendChild(style);
  }

  function getRowOrderCode(tr) {
    const applyCode = getRowApplyCode(tr);
    const list = applyCode ? orderCodesByApply.get(applyCode) : null;
    return list && list.length ? list[0].code : "";
  }

  /* 裸单号 → 最新完整 order_code。query_words 是模糊查，必须再按主单号精确挑一遍 */
  async function resolveLatestOrderCode(code) {
    const bare = String(code || "").split("-")[0];
    if (!bare) return "";

    try {
      const response = await fetch(ORDER_SEARCH_URL, {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          mnClientId: SOA_CLIENT_ID,
        },
        body: JSON.stringify({
          page_index: 1,
          page_size: 10,
          statuses: [],
          type: "LOCAL",
          region_code: soaRegionCode || "XX",
          standard_version: 2,
          query_words: bare,
          sort_type: { create_time: "down" },
        }),
      });
      const json = await response.json();
      const items =
        (json && json.data && json.data.respPagination && json.data.respPagination.items) || [];

      let best = "";
      let bestVersion = -1;
      items.forEach((item) => {
        const full = item && typeof item.order_code === "string" ? item.order_code : "";
        if (!full) return;
        if (item.main_order_code !== bare && full !== bare && !full.startsWith(bare + "-")) {
          return;
        }
        const version = full === bare ? 0 : Number(full.slice(bare.length + 1)) || 0;
        if (version > bestVersion) {
          bestVersion = version;
          best = full;
        }
      });
      return best;
    } catch (error) {
      return "";
    }
  }

  function openOrderPage(fullCode) {
    const url = `${location.origin}/#/order/info?oper=check&orderCode=${encodeURIComponent(
      fullCode
    )}`;
    // 新标签页打开：发票列表还在，核对完切回来继续开票
    window.open(url, "_blank", "noopener");
  }

  async function openOrderForRow(cell, tr) {
    if (cell.dataset.tmOrderBusy === "1") return;
    cell.dataset.tmOrderBusy = "1";

    try {
      let bare = getRowOrderCode(tr);

      // 详情还没拉到时现取一次（正常情况下明细队列早就拉过了）
      if (!bare) {
        const applyCode = getRowApplyCode(tr);
        if (applyCode) {
          const data = await fetchDetailData(applyCode);
          if (data) absorbDetailData(data);
          bare = getRowOrderCode(tr);
        }
      }

      if (!bare) {
        showDownloadTip("这张发票没找到对应的订单号", false, 2200);
        return;
      }

      // 每次都现查：订单随时可能被改出新版本，缓存反而会跳到旧快照上
      const full = (await resolveLatestOrderCode(bare)) || bare;
      openOrderPage(full);
    } finally {
      cell.dataset.tmOrderBusy = "";
    }
  }

  function ensureSourceOrderLink(cell, tr) {
    if (!cell) return;

    ensureOrderLinkStyle();
    cell.setAttribute("title", "点击打开对应 SOA 订单（自动定位最新快照版本）");

    if (cell.dataset.tmOrderLink === "1") return;
    cell.dataset.tmOrderLink = "1";
    cell.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      openOrderForRow(cell, tr);
    });
  }

  /******************** 6.10) 「当前状态」格的错因：改为贴在感叹号右侧的浮层 ********************/
  /* 站点把错因做成 img.errtipstyle 旁边一块常显的 .ant-tooltip（placement-left、absolute）。
     问题：宽度跟着文案涨，长文案（如「纳税人 xxx 未登录或登录已失效…」）会横穿好几列；
     短文案又会因为 left: -43px 跑到格子左侧、被相邻列压住。
     这里只留文案，自己画一层：平时不显示，鼠标进到该格才浮出来，固定贴在感叹号右侧，
     宽度封顶 340px 自动换行；右边放不下就翻到图标左侧，下边放不下就往上顶。 */
  const STATUS_TIP_ID = "tm-status-tip";

  function ensureStatusTipEl() {
    let tip = document.getElementById(STATUS_TIP_ID);
    if (tip) return tip;

    const style = document.createElement("style");
    style.id = STATUS_TIP_ID + "-style";
    style.textContent = `
      ${TM_TOKENS}
      /* 2026-12-12：改成和「金额明细」同一套白底 + 描边 + 大圆角。
         以前这里深色 #1c2026、那边白色描边，同一张表上挪两格就换了一套视觉隐喻。
         现在只靠左侧 3px 红边区分「错误型」和「信息型」，其余完全一致。
         这里**不加进出场动画** —— hover 提示要即时（§1），淡入淡出反而会闪。 */
      #${STATUS_TIP_ID} {
        position: fixed; z-index: 2147483402; display: none;
        box-sizing: border-box;
        min-width: 96px; max-width: 340px;
        padding: 8px 11px;
        background: #fff;
        border: 1px solid var(--tm-line-2);
        border-left: 3px solid #d93a3a;
        color: var(--tm-text-1);
        border-radius: var(--tm-r-card);
        box-shadow: var(--tm-shadow-card);
        font: var(--tm-fs-sm)/1.55 -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
        pointer-events: none;
      }
    `;
    document.head.appendChild(style);

    tip = document.createElement("div");
    tip.id = STATUS_TIP_ID;
    document.body.appendChild(tip);

    // 页面/表格一滚，fixed 浮层就悬在原地了，直接收掉
    document.addEventListener("scroll", hideStatusTip, true);
    window.addEventListener("blur", hideStatusTip);

    return tip;
  }

  /* 固定贴在锚点（那个红色感叹号）右侧，垂直居中对齐图标；右边放不下就翻到图标左侧。
     不跟鼠标走 —— 鼠标在格子内怎么动，气泡都待在同一处，看文案时更稳。 */
  function showStatusTip(text, anchor) {
    if (!text) return;

    const tip = ensureStatusTipEl();
    tip.textContent = text;
    tip.style.display = "block";

    const rect = tip.getBoundingClientRect();
    const base = anchor && anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : null;
    const gap = 8;

    let left = 8;
    let top = 8;

    if (base) {
      left = base.right + gap;
      top = base.top + base.height / 2 - rect.height / 2;
      // 右侧放不下就贴到图标左边
      if (left + rect.width > window.innerWidth - 8) left = base.left - rect.width - gap;
    }

    if (left < 8) left = 8;
    if (top < 8) top = 8;
    if (top + rect.height > window.innerHeight - 8) top = window.innerHeight - rect.height - 8;

    tip.style.left = Math.round(left) + "px";
    tip.style.top = Math.round(top) + "px";
  }

  function hideStatusTip() {
    const tip = document.getElementById(STATUS_TIP_ID);
    if (tip && tip.style.display !== "none") tip.style.display = "none";
  }

  /* 只有真的带错因的格子才绑：普通行的状态格既没有错误图标、也没有气泡节点，直接返回。
     注意站点那个 .ant-tooltip 是 **鼠标移入时才挂 DOM** 的（antd Tooltip 默认 trigger=hover），
     而且 React 的事件代理挂在 root 上、晚于挂在格子上的原生监听器执行 ——
     所以 mouseenter 里立刻读文案必然是空的，得等它把节点挂上来（实测 2026-11-04）。 */
  function readStatusTipText(cell) {
    const inner = cell.querySelector(".ant-tooltip-inner");
    const icon = cell.querySelector(".errtipstyle");
    return String(
      (inner && inner.textContent) || (icon && icon.getAttribute("title")) || ""
    ).trim();
  }

  function bindStatusTip(cell) {
    if (!cell || cell.dataset.tmStatusTip === "1") return;
    if (!cell.querySelector(".errtipstyle, .ant-tooltip-inner")) return;

    cell.dataset.tmStatusTip = "1";

    // 每个格子一份：token 用来作废「鼠标已经走了」的补读，observer 盯站点气泡挂载
    let token = 0;
    let observer = null;

    const drop = () => {
      token++;
      if (observer) {
        observer.disconnect();
        observer = null;
      }
      hideStatusTip();
    };

    cell.addEventListener("mouseenter", () => {
      const mine = ++token;

      const tryShow = () => {
        if (mine !== token) return true; // 鼠标已离开，别再弹
        const text = readStatusTipText(cell);
        if (!text) return false;
        const icon = cell.querySelector(".errtipstyle");
        showStatusTip(text, icon || cell);
        return true;
      };

      if (tryShow()) return;

      if (observer) observer.disconnect();
      observer = new MutationObserver(() => {
        if (tryShow() && observer) {
          observer.disconnect();
          observer = null;
        }
      });
      observer.observe(cell, { childList: true, subtree: true });

      // 站点一直没挂气泡（这行其实没文案）就别再盯着了
      setTimeout(() => {
        if (observer && mine === token) {
          observer.disconnect();
          observer = null;
        }
      }, 1500);
    });

    cell.addEventListener("mouseleave", drop);
  }

  /********** 浮层：鼠标停在金额格上看完整明细 **********/
  function ensureDetailPop() {
    let pop = document.getElementById(DETAIL_POP_ID);
    if (pop) return pop;

    const style = document.createElement("style");
    style.id = DETAIL_POP_ID + "-style";
    style.textContent = `
      ${TM_TOKENS}
      #${DETAIL_POP_ID} {
        position: fixed; z-index: 2147483400; display: none;
        min-width: 300px; max-width: 440px;
        padding: 9px 12px 8px;
        background: #fff; border: 1px solid var(--tm-line-2);
        border-left: 3px solid var(--tm-blue);
        border-radius: var(--tm-r-card);
        box-shadow: var(--tm-shadow-card);
        font: var(--tm-fs-sm)/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif;
        color: var(--tm-text-1);
        /* 2026-12-17：浮层里多了「发票预览」按钮，鼠标要能移进去点 —— 改成可交互；
           移出金额格后延迟隐藏，鼠标进浮层就取消（见 mouseout / mouseenter） */
        pointer-events: auto;
      }
      #${DETAIL_POP_ID} .tm-detail-head {
        display: flex; align-items: baseline; justify-content: space-between; gap: 8px;
        padding-bottom: 6px; border-bottom: 1px solid var(--tm-line);
        font-size: var(--tm-fs-sm); font-weight: 600;
      }
      #${DETAIL_POP_ID} .tm-detail-preview-btn {
        margin-left: auto; padding: 1px 9px;
        border: 1px solid var(--tm-blue-line); border-radius: var(--tm-r-pill);
        background: var(--tm-blue-weak); color: var(--tm-blue);
        font: inherit; font-size: var(--tm-fs-xs); font-weight: 500; line-height: 18px;
        white-space: nowrap; cursor: pointer;
        transition: border-color var(--tm-dur) var(--tm-ease), color var(--tm-dur) var(--tm-ease),
                    background var(--tm-dur) var(--tm-ease);
      }
      #${DETAIL_POP_ID} .tm-detail-preview-btn:hover {
        border-color: var(--tm-blue); color: #fff; background: var(--tm-blue);
      }
      #${DETAIL_POP_ID} .tm-detail-head em {
        font-style: normal; font-weight: 400; font-size: var(--tm-fs-xs); color: var(--tm-text-3);
      }
      #${DETAIL_POP_ID} .tm-detail-row {
        display: flex; align-items: baseline; gap: 8px; padding: 4px 0;
      }
      #${DETAIL_POP_ID} .tm-detail-row + .tm-detail-row { border-top: 1px solid #f7f8fa; }
      #${DETAIL_POP_ID} .tm-detail-row.is-head {
        color: var(--tm-text-3); font-size: var(--tm-fs-xs); padding: 6px 0 3px; border-top: 0;
      }
      #${DETAIL_POP_ID} .tm-detail-name {
        flex: 1 1 auto; min-width: 0; overflow: hidden;
        text-overflow: ellipsis; white-space: nowrap;
      }
      #${DETAIL_POP_ID} .tm-detail-unit {
        flex: 0 0 24px; text-align: center; color: var(--tm-text-3); font-size: var(--tm-fs-xs);
      }
      #${DETAIL_POP_ID} .tm-detail-qty {
        flex: 0 0 44px; text-align: right; font-variant-numeric: tabular-nums;
      }
      #${DETAIL_POP_ID} .tm-detail-price {
        flex: 0 0 62px; text-align: right; color: var(--tm-text-2);
        font-variant-numeric: tabular-nums;
      }
      #${DETAIL_POP_ID} .tm-detail-amount {
        flex: 0 0 74px; text-align: right; font-variant-numeric: tabular-nums;
      }
      #${DETAIL_POP_ID} .tm-detail-total {
        border-top: 1px solid var(--tm-line-2); margin-top: 3px; padding-top: 6px; font-weight: 600;
      }
      #${DETAIL_POP_ID} .tm-detail-empty { color: var(--tm-text-3); padding: 8px 0 2px; }
      /* 缺单位 / 缺数量的脚注：灰字提示，真正标红的是「缺的那一格」和金额格那行 */
      #${DETAIL_POP_ID} .tm-detail-note {
        margin-top: 5px; font-size: var(--tm-fs-xs); line-height: 15px; color: var(--tm-text-3);
      }
      #${DETAIL_POP_ID} .tm-detail-unit.is-miss,
      #${DETAIL_POP_ID} .tm-detail-qty.is-miss { color: #d93a3a; }
    `;
    document.head.appendChild(style);

    pop = document.createElement("div");
    pop.id = DETAIL_POP_ID;
    // 2026-12-17：不再用固定延迟藏浮层 —— 鼠标离开金额格/浮层后，只要还在
    // 「安全区 / 安全三角 / 预测锥指向浮层」里就保持；明确走出由 mousemove 立刻隐藏。
    pop.addEventListener("mouseleave", (event) => {
      const related = event.relatedTarget;
      if (related && related.closest && related.closest('td[data-tm-amount="1"]')) return;
      if (!related) hideDetailPop();
    });
    document.body.appendChild(pop);
    return pop;
  }

  function buildDetailCell(className, text, extraClass) {
    const node = document.createElement("span");
    node.className = extraClass ? className + " " + extraClass : className;
    node.textContent = text;
    return node;
  }

  function renderDetailPop(pop, applyCode, items) {
    pop.textContent = "";
    pop.dataset.applyCode = applyCode;

    const head = document.createElement("div");
    head.className = "tm-detail-head";
    const headTitle = document.createElement("span");
    headTitle.textContent = "商品明细";
    const headMeta = document.createElement("em");
    headMeta.textContent = items.length ? items.length + " 项" : "";
    if (items.length) {
      const previewBtn = document.createElement("button");
      previewBtn.type = "button";
      previewBtn.className = "tm-detail-preview-btn";
      previewBtn.textContent = "发票预览";
      previewBtn.title = "按这一行的数据生成票面样张（可保存 PNG 发给别人）";
      previewBtn.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        hideDetailPop();
        openInvoicePreview(applyCode);
      });
      head.append(headTitle, previewBtn, headMeta);
    } else {
      head.append(headTitle, headMeta);
    }
    pop.appendChild(head);

    if (!items.length) {
      const empty = document.createElement("div");
      empty.className = "tm-detail-empty";
      empty.textContent = "这张发票没有商品明细";
      pop.appendChild(empty);
      return;
    }

    const headerRow = document.createElement("div");
    headerRow.className = "tm-detail-row is-head";
    headerRow.append(
      buildDetailCell("tm-detail-name", "商品名称"),
      buildDetailCell("tm-detail-unit", "单位"),
      buildDetailCell("tm-detail-qty", "数量"),
      buildDetailCell("tm-detail-price", "单价"),
      buildDetailCell("tm-detail-amount", "价税合计")
    );
    pop.appendChild(headerRow);

    items.forEach((item) => {
      const row = document.createElement("div");
      row.className = "tm-detail-row";
      row.append(
        buildDetailCell("tm-detail-name", item.name),
        // 缺的那一格顺手标红（与金额格那行同一口径），多行明细里也能一眼看出缺哪条
        buildDetailCell("tm-detail-unit", item.unit || "—", item.unit ? "" : "is-miss"),
        buildDetailCell(
          "tm-detail-qty",
          item.qty === null ? "—" : formatQty(item.qty),
          item.qty === null ? "is-miss" : ""
        ),
        buildDetailCell(
          "tm-detail-price",
          item.unitPrice === null ? "—" : formatPrice(item.unitPrice)
        ),
        buildDetailCell("tm-detail-amount", formatPrice(item.amount))
      );
      pop.appendChild(row);
    });

    const knownQty = items.filter((item) => item.qty !== null);
    const totalQty = knownQty.reduce((sum, item) => sum + item.qty, 0);
    const totalAmount = items.reduce((sum, item) => sum + item.amount, 0);
    const unitSet = new Set(knownQty.map((item) => item.unit).filter(Boolean));
    const unit = unitSet.size === 1 ? [...unitSet][0] : "";

    const totalRow = document.createElement("div");
    totalRow.className = "tm-detail-row tm-detail-total";
    const totalLabel = document.createElement("span");
    totalLabel.className = "tm-detail-name";
    totalLabel.textContent =
      "合计 " +
      items.length +
      " 项" +
      (knownQty.length ? " · " + formatQty(totalQty) + (unit ? " " + unit : "") : " · " + NO_DETAIL_LABEL);
    totalRow.append(
      totalLabel,
      buildDetailCell("tm-detail-amount", formatPrice(totalAmount))
    );
    pop.appendChild(totalRow);

    /* 缺单位 / 缺数量（含整张票没有明细）：脚注点一句 —— 金额格那行整行标红（见 .is-incomplete），
       这里再把缺的那一格标红，省得他一行行对。⛔ 只标红，不拦任何操作。 */
    if (isIncompleteDetail(items)) {
      const note = document.createElement("div");
      note.className = "tm-detail-note";
      note.textContent = INCOMPLETE_NOTE;
      pop.appendChild(note);
    }
  }

  function positionDetailPop(pop, cell) {
    const rect = cell.getBoundingClientRect();
    const popRect = pop.getBoundingClientRect();
    const gap = 6;

    // 右对齐金额格，别一开就顶到屏幕右边
    let left = rect.right - popRect.width;
    left = Math.max(8, Math.min(left, window.innerWidth - popRect.width - 8));

    let top = rect.bottom + gap;
    if (top + popRect.height > window.innerHeight - 8) {
      top = Math.max(8, rect.top - popRect.height - gap);
    }

    pop.style.left = Math.round(left) + "px";
    pop.style.top = Math.round(top) + "px";
  }

  function hideDetailPop() {
    if (detailPopTimer) {
      clearTimeout(detailPopTimer);
      detailPopTimer = null;
    }
    cancelDetailSwitchTimer();
    const pop = document.getElementById(DETAIL_POP_ID);
    if (pop) pop.style.display = "none";
  }

  /* 2026-12-17：安全区 = 「金额格外接矩形」∪「浮层外接矩形」，各自往外放宽 12px。
     ⛔ 不能直接取两者并集的大外接矩形：那样鼠标在同一行往左/右移开几百像素仍算在区内，
        浮层会赖着不消失；把两块分开后，普通横向移走立刻出区。 */
  function getDetailPopElement() {
    const pop = document.getElementById(DETAIL_POP_ID);
    return pop && pop.style.display !== "none" ? pop : null;
  }

  function isPointInPaddedRect(x, y, rect, pad) {
    return (
      x >= rect.left - pad &&
      x <= rect.right + pad &&
      y >= rect.top - pad &&
      y <= rect.bottom + pad
    );
  }

  function isPointInDetailKeepZone(x, y) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
    const pad = 12;
    const pop = getDetailPopElement();
    if (!pop) return false;
    if (isPointInPaddedRect(x, y, pop.getBoundingClientRect(), pad)) return true;
    const anchor = detailAnchorCell && detailAnchorCell.isConnected ? detailAnchorCell : null;
    if (!anchor) return false;
    return isPointInPaddedRect(x, y, anchor.getBoundingClientRect(), pad);
  }

  /* 预测锥 / 安全三角（参考抖音「预测锥」交互）：
     mouseout 的坐标不可靠，而且浮层盖住下面几行时，斜着移向浮层必然先经过别的金额格。
     这里用「离开金额格那一刻的位置 → 浮层朝向金额格的那条边」做安全三角；
     再按最近鼠标速度往前看 420ms，射线打到浮层（外扩 10px）就继续留着。
     普通移走（射线打不到浮层、也不在三角/安全区）→ mousemove 里立刻隐藏，不加延迟。 */
  function pointInTriangle(px, py, a, b, c) {
    const d1 = (px - b.x) * (a.y - b.y) - (a.x - b.x) * (py - b.y);
    const d2 = (px - c.x) * (b.y - c.y) - (b.x - c.x) * (py - c.y);
    const d3 = (px - a.x) * (c.y - a.y) - (c.x - a.x) * (py - a.y);
    const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
    const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
    return !(hasNeg && hasPos);
  }

  function segmentHitsRect(x1, y1, x2, y2, rect) {
    let t0 = 0;
    let t1 = 1;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const clip = (p, q) => {
      if (p === 0) return q >= 0;
      const r = q / p;
      if (p < 0) {
        if (r > t1) return false;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return false;
        if (r < t1) t1 = r;
      }
      return true;
    };
    return (
      clip(-dx, x1 - rect.left) &&
      clip(dx, rect.right - x1) &&
      clip(-dy, y1 - rect.top) &&
      clip(dy, rect.bottom - y1)
    );
  }

  function isPointInDetailSafeTriangle(x, y) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
    const pop = getDetailPopElement();
    const anchor = detailAnchorCell && detailAnchorCell.isConnected ? detailAnchorCell : null;
    if (!pop || !anchor || !detailApex) return false;

    const cellRect = anchor.getBoundingClientRect();
    const popRect = pop.getBoundingClientRect();
    // 底边取浮层朝向金额格的那条真实边（不往外扩，否则三角会缩到够不着浮层）
    const below = (popRect.top + popRect.bottom) / 2 >= (cellRect.top + cellRect.bottom) / 2;
    const p1 = below
      ? { x: popRect.left, y: popRect.top }
      : { x: popRect.left, y: popRect.bottom };
    const p2 = below
      ? { x: popRect.right, y: popRect.top }
      : { x: popRect.right, y: popRect.bottom };
    return pointInTriangle(x, y, detailApex, p1, p2);
  }

  function isPointTowardDetailPop(x, y) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
    const pop = getDetailPopElement();
    if (!pop) return false;
    const speed = Math.hypot(detailPointer.vx || 0, detailPointer.vy || 0);
    if (speed < 0.02) return false;

    const rect = pop.getBoundingClientRect();
    const pad = 10;
    const target = {
      left: rect.left - pad,
      top: rect.top - pad,
      right: rect.right + pad,
      bottom: rect.bottom + pad
    };
    const lookMs = 420;
    return segmentHitsRect(
      x,
      y,
      x + detailPointer.vx * lookMs,
      y + detailPointer.vy * lookMs,
      target
    );
  }

  function shouldHoldDetailPop(x, y) {
    return (
      isPointInDetailKeepZone(x, y) ||
      isPointInDetailSafeTriangle(x, y) ||
      isPointTowardDetailPop(x, y)
    );
  }

  function trackDetailPointer(x, y) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const now = performance.now();
    const pointer = detailPointer;
    if (Number.isFinite(pointer.x) && Number.isFinite(pointer.y)) {
      const dt = now - pointer.t;
      if (dt > 0 && dt <= 200) {
        const nvx = (x - pointer.x) / dt;
        const nvy = (y - pointer.y) / dt;
        pointer.vx = pointer.vx * 0.4 + nvx * 0.6;
        pointer.vy = pointer.vy * 0.4 + nvy * 0.6;
      } else if (dt > 200) {
        pointer.vx = 0;
        pointer.vy = 0;
      }
    }
    pointer.x = x;
    pointer.y = y;
    pointer.t = now;
  }

  function cancelDetailSwitchTimer() {
    if (!detailSwitchTimer) return;
    clearTimeout(detailSwitchTimer);
    detailSwitchTimer = null;
  }

  function showDetailPop(cell) {
    const tr = cell.closest("tr");
    const applyCode = tr ? getRowApplyCode(tr) : "";
    if (!applyCode) return;

    detailAnchorCell = cell;
    {
      const rect = cell.getBoundingClientRect();
      const pointer = detailPointer;
      if (
        pointer &&
        Number.isFinite(pointer.x) &&
        pointer.x >= rect.left &&
        pointer.x <= rect.right &&
        pointer.y >= rect.top &&
        pointer.y <= rect.bottom
      ) {
        detailApex = { x: pointer.x, y: pointer.y };
      } else {
        detailApex = { x: rect.right - 12, y: rect.top + rect.height / 2 };
      }
    }
    const pop = ensureDetailPop();
    const items = getCachedDetail(applyCode);

    pop.style.display = "block";
    pop.style.left = "0px";
    pop.style.top = "0px";

    if (items) {
      renderDetailPop(pop, applyCode, items);
    } else {
      pop.textContent = "";
      pop.dataset.applyCode = applyCode;
      const head = document.createElement("div");
      head.className = "tm-detail-head";
      const title = document.createElement("span");
      title.textContent = "商品明细";
      head.appendChild(title);
      const loading = document.createElement("div");
      loading.className = "tm-detail-empty";
      loading.textContent = detailFailed.has(applyCode) ? "没能取到明细" : "正在读取明细…";
      pop.append(head, loading);
      if (!detailFailed.has(applyCode)) queueDetailFetch(applyCode);
    }

    positionDetailPop(pop, cell);
  }

  document.addEventListener(
    "mouseover",
    (event) => {
      if (!enabled) return;

      const target = event.target;
      const pop = getDetailPopElement();
      if (pop && target && pop.contains(target)) {
        cancelDetailSwitchTimer();
        return;
      }

      const cell = target?.closest?.('td[data-tm-amount="1"]');
      if (!cell) return;
      if (event.relatedTarget && cell.contains(event.relatedTarget)) return;

      const trNow = cell.closest("tr");
      const codeNow = trNow ? getRowApplyCode(trNow) : "";

      // 同一张票的浮层还开着（从浮层或安全三角挪回金额格）→ 保持当前浮层，别藏了再弹一次
      if (pop && pop.dataset.applyCode === codeNow) {
        cancelDetailSwitchTimer();
        return;
      }

      if (pop) {
        // 当前浮层开着、指针路径经过别的行的金额格（浮层盖住了下面几行）：
        // ⛔ 不能一 mouseover 就藏当前浮层（一瞬间就点不到「发票预览」了），
        //    先让它保持；只有指针真的停在这一格满 220ms 才切到新行。
        //    如果 220ms 内走到浮层上，mouseover/mousemove 会把倒计时取消。
        cancelDetailSwitchTimer();
        detailSwitchTimer = setTimeout(() => {
          detailSwitchTimer = null;
          if (!enabled) return;
          const el = document.elementFromPoint(detailPointer.x, detailPointer.y);
          if (!el) return;
          const popNow = getDetailPopElement();
          if (popNow && popNow.contains(el)) return;
          if (el.closest?.('td[data-tm-amount="1"]') !== cell) return;
          hideDetailPop();
          if (cell.isConnected) showDetailPop(cell);
        }, 220);
        return;
      }

      hideDetailPop();
      detailPopTimer = setTimeout(() => {
        detailPopTimer = null;
        if (cell.isConnected) showDetailPop(cell);
      }, 220);
    },
    true
  );

  document.addEventListener(
    "mouseout",
    (event) => {
      const cell = event.target?.closest?.('td[data-tm-amount="1"]');
      if (!cell) return;
      const related = event.relatedTarget;
      if (related && cell.contains(related)) return;
      // 鼠标挪到浮层里的「发票预览」按钮上 → 别藏
      const pop = getDetailPopElement();
      if (pop && related && pop.contains(related)) return;
      // 还在 220ms 等弹出就离开金额格 → 取消，别在鼠标走了之后才弹
      if (!pop) {
        if (detailPopTimer) {
          clearTimeout(detailPopTimer);
          detailPopTimer = null;
        }
        return;
      }
      // 浮层开着：离开窗口才在这里藏；mouseout 的坐标不可靠，而且可能先于 mousemove，
      // 其余一律交给 mousemove 的「安全区 / 安全三角 / 预测锥」判定。
      if (!related) hideDetailPop();
    },
    true
  );

  // 跟踪鼠标轨迹；浮层开着时按「安全区 + 安全三角 + 预测锥」决定保持还是立刻隐藏
  document.addEventListener(
    "mousemove",
    (event) => {
      const x = event.clientX;
      const y = event.clientY;
      trackDetailPointer(x, y);
      if (!enabled) return;

      const pop = getDetailPopElement();
      if (!pop) return;

      const anchor = detailAnchorCell && detailAnchorCell.isConnected ? detailAnchorCell : null;
      if (anchor) {
        const rect = anchor.getBoundingClientRect();
        if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) {
          detailApex = { x, y };
          cancelDetailSwitchTimer();
        }
      }
      if (event.target && pop.contains(event.target)) {
        detailApex = { x, y };
        cancelDetailSwitchTimer();
      }

      if (shouldHoldDetailPop(x, y)) return;
      hideDetailPop();
    },
    true
  );

  window.addEventListener("scroll", hideDetailPop, true);
  window.addEventListener("resize", hideDetailPop, true);

  /******************** 8.8) 发票预览（样张）：明细浮层「发票预览」→ 弹窗 + 保存 PNG ********************/
  /* 2026-12-17 新增（用户选的方案 2 + 参考图样式）：
     需求：把一行发票按「电子发票（普通发票）样张」的票面排出来，能直接截图或存 PNG 发给别人核对。
     口径：
       · 购方名称 + 税号、销方名称、商品明细（名称/单位/数量/单价/金额）取页面与详情接口的真实数据；
       · 销方全称优先「页面配置 → 销方公司」的完整抬头，其次 sellerTruth（详情响应 contractCompanyName），
         再退回显示简称；
       · 销方税号取「页面配置 → 销方公司」填写的税号；发票号码 / 开票日期 / 开票人页面与接口都没有 → 留空，绝不编造；
         税率/征收率「免税」、税额「***」按实票口径画；标题带「（样张）」+ 平铺背景水印，避免被当成正式发票；
       · 票面用 Canvas 2D 直接画（不引第三方库、不走 CDN）：同一张 canvas 既显示在弹窗里，
         也用来「保存 PNG / 复制图片」。 */

  const PREVIEW_MODAL_ID = DETAIL_POP_ID + "-preview";
  const PREVIEW_W = 1200;
  const PREVIEW_FONT =
    '"Microsoft YaHei", "PingFang SC", "Hiragino Sans GB", "Noto Sans CJK SC", sans-serif';
  const PREVIEW_SERIF = '"SimSun", "Songti SC", "Noto Serif CJK SC", serif';
  const PREVIEW_INK = "#3b2f22";
  const PREVIEW_BROWN = "#8b6b45";
  const PREVIEW_MUTED = "#8a7a66";
  const PREVIEW_LINE = "#b9a685";
  const PREVIEW_PAPER = "#fdfbf6";
  const PREVIEW_DEFAULT_STATUS = "样张仅供核对，非正式发票，不作为报销凭证";
  const PREVIEW_DEFAULT_SUB =
    "票面数据取自当前行与商品明细；未生成的发票号码 / 开票日期留空，不编造";
  const PREVIEW_BATCH_SUB =
    "多张票按清单顺序竖向拼接成一张长图（从上到下）；票面数据取自各行与商品明细，未生成的发票号码 / 开票日期留空，不编造";
  let previewCurrent = null; // { mode, canvas, fileName, applyCode, datas? }

  /* 金额 → 人民币大写（壹仟叁佰圆整）。纯函数，不依赖本地化接口；0 → 零圆整。 */
  function toChineseUpperAmount(value) {
    const num = Number(value);
    if (!Number.isFinite(num)) return "";
    const negative = num < 0;
    const cents = Math.round(Math.abs(num) * 100);
    if (cents === 0) return "零圆整";

    const digits = "零壹贰叁肆伍陆柒捌玖";
    const units = ["", "拾", "佰", "仟"];
    const bigUnits = ["", "万", "亿", "兆"];
    let integer = Math.floor(cents / 100);
    const jiao = Math.floor((cents % 100) / 10);
    const fen = cents % 10;

    let intText = "";
    if (integer > 0) {
      const groups = [];
      while (integer > 0) {
        groups.push(integer % 10000);
        integer = Math.floor(integer / 10000);
      }
      let started = false;
      for (let g = groups.length - 1; g >= 0; g -= 1) {
        const group = groups[g];
        if (group === 0) continue;
        let text = "";
        let innerZero = false;
        for (let i = 3; i >= 0; i -= 1) {
          const d = Math.floor(group / Math.pow(10, i)) % 10;
          if (d === 0) {
            if (text) innerZero = true;
            continue;
          }
          if (innerZero) {
            text += "零";
            innerZero = false;
          }
          text += digits[d] + units[i];
        }
        if (started && group < 1000) text = "零" + text;
        intText += text + bigUnits[g];
        started = true;
      }
      intText += "圆";
    }

    let fracText = "";
    if (jiao === 0 && fen === 0) {
      fracText = "整";
    } else {
      if (jiao > 0) fracText += digits[jiao] + "角";
      else if (intText) fracText += "零";
      if (fen > 0) fracText += digits[fen] + "分";
      else fracText += "整";
    }
    return (negative ? "负" : "") + intText + fracText;
  }

  function formatPreviewMoney(value) {
    const num = Number(value);
    if (!Number.isFinite(num)) return "";
    // 票面金额按实票口径不带千分位逗号（实票：11500.00）
    return num.toFixed(2);
  }

  /* 画布换行：逐字符量宽，CJK 不分词正好合适；超过 maxLines 打省略号。
     保留原文的换行（备注栏多行文本按行排版），只把行内连续空白压成一个空格。 */
  function wrapPreviewLines(ctx, text, maxWidth, maxLines) {
    const raw = String(text == null ? "" : text).replace(/\r\n?/g, "\n").trim();
    if (!raw) return [];
    const lines = [];
    for (const paragraph of raw.split("\n")) {
      const clean = paragraph.replace(/[ \t]+/g, " ").trim();
      if (!clean) continue;
      let line = "";
      for (const ch of clean) {
        const next = line + ch;
        if (line && ctx.measureText(next).width > maxWidth) {
          // 行尾不留左括号/左引号：跟着下一个字一起挪到下一行（如「医疗服务（」/「（体检费）」）
          const tail = line.match(/[（(「『【《〈〔［｛]+$/);
          if (tail && tail[0].length < line.length) {
            lines.push(line.slice(0, -tail[0].length));
            line = tail[0] + ch;
          } else {
            lines.push(line);
            line = ch;
          }
        } else {
          line = next;
        }
      }
      if (line) lines.push(line);
    }
    if (maxLines && lines.length > maxLines) {
      lines.length = maxLines;
      let last = lines[maxLines - 1];
      while (last && ctx.measureText(last + "…").width > maxWidth) {
        last = last.slice(0, -1);
      }
      lines[maxLines - 1] = last + "…";
    }
    return lines;
  }

  /* 按旁听到的销方全称 / 单元格里显示的简称，找配置里对应的销方公司资料。 */
  function findSellerProfile(applyCode, shownSeller) {
    const truth = normText(sellerTruth.get(applyCode) || "");
    const shown = normText(shownSeller || "");
    if (truth) {
      const byTruth = SELLER_PROFILES.find(
        (item) => normText(item.title) === truth
      );
      if (byTruth) return byTruth;
    }
    if (shown) {
      return (
        SELLER_PROFILES.find((item) => {
          const title = normText(item.title);
          const display = normText(item.displayName);
          return (title && title === shown) || (display && display === shown);
        }) || null
      );
    }
    return null;
  }

  /* 销方三件：票面销方名称（完整抬头）/ 税号 / 默认备注。
     完整抬头优先配置（页面配置 → 销方公司），其次 sellerTruth（详情响应 contractCompanyName），
     都没有才退回显示的简称（配置里找不到时沿用旧口径：从普通文案替换表从简称反查全称）。
     税号与默认备注只从配置取 —— 页面/接口没有销方税号。 */
  function resolveSellerPreviewInfo(applyCode, shownSeller) {
    const truth = normText(sellerTruth.get(applyCode) || "");
    const shown = normText(shownSeller || "");
    const profile = findSellerProfile(applyCode, shownSeller);
    const title = profile && normText(profile.title) ? profile.title.trim() : "";
    let fallbackTitle = shown;
    if (!title && !truth && shown) {
      let best = "";
      Object.entries(TEXT_REPLACE).forEach(([source, target]) => {
        if (!source || !target) return;
        if (normText(target) === shown && normText(source).length > best.length) {
          best = normText(source);
        }
      });
      fallbackTitle = best || shown;
    }
    return {
      title: title || truth || fallbackTitle,
      taxNo: profile && profile.taxNo ? String(profile.taxNo).trim() : "",
      remark: profile && profile.remark ? String(profile.remark).trim() : "",
    };
  }

  /* 备注栏 = 销方公司配置的默认备注 + 手动填写的备注（列表接口 remark；没有就只显示默认备注）。 */
  function buildPreviewRemark(applyCode, sellerRemark) {
    const parts = [];
    const fallback = String(sellerRemark || "").trim();
    if (fallback) parts.push(fallback);
    const manual = String(invoiceRemarks.get(applyCode) || "")
      .replace(/\r\n?/g, "\n")
      .trim();
    if (manual) parts.push(manual);
    return parts.join("\n");
  }

  /* 直接从行 DOM 读购方 / 申请单号（不像 collectInvoiceRows 那样要求行里有下载链接）。 */
  function readPreviewRow(applyCode) {
    const tableRoot = observedTableRoot || document.querySelector(TABLE_SELECTOR);
    if (!tableRoot) return {};
    const row =
      findRowByApplyCode(applyCode) ||
      getBodyRows(tableRoot).find((tr) => getRowApplyCode(tr) === applyCode);
    if (!row) return {};
    const indexMap = getHeaderIndexMap(tableRoot);
    const sellerIdx = indexMap.get("销方公司");
    const customerIdx = indexMap.get("开票客户");
    const applyNoIdx =
      indexMap.get("申请单号") !== undefined
        ? indexMap.get("申请单号")
        : indexMap.get("申请单");
    return {
      seller:
        sellerIdx !== undefined ? normText(row.children[sellerIdx]?.innerText) : "",
      applyNo:
        applyNoIdx !== undefined ? normText(row.children[applyNoIdx]?.innerText) : "",
      ...getCustomerOfRow(customerIdx !== undefined ? row.children[customerIdx] : null),
    };
  }

  /* 票面商品名称：详情接口 taxableName 只有「医疗服务（体检费）」，实际发票上的商品名称带税分类简称
     「*生产生活服务*医疗服务（体检费）」（2026-12-18 用户确认）。只改预览绘制的名称，不动明细接口原值。 */
  const PREVIEW_ITEM_TAX_PREFIX = "*生产生活服务*";
  function formatPreviewItemName(name) {
    const text = normText(name);
    // 空名称 / 归一化占位横杠都当空（2026-12-22：预览里空的就是空的，不画「—」）
    if (!text || text === "—" || text === "-") return "";
    if (text.startsWith("*")) return text;
    return text.includes("医疗服务") ? PREVIEW_ITEM_TAX_PREFIX + text : text;
  }

  function collectInvoicePreviewData(applyCode, items) {
    const row = readPreviewRow(applyCode);
    const total = (items || []).reduce(
      (sum, item) => sum + (Number.isFinite(item.amount) ? item.amount : 0),
      0
    );
    const seller = resolveSellerPreviewInfo(applyCode, row.seller || "");
    return {
      applyCode,
      applyNo: row.applyNo || "",
      buyerName: row.customer || "",
      buyerTaxNo: row.customerCode || "",
      sellerName: seller.title,
      // 销方税号取「页面配置 → 销方公司」里填的值；没填时票面留空（不画横杠）
      sellerTaxNo: seller.taxNo,
      items: items || [],
      totalAmount: total,
      // 备注栏 = 销方公司的默认备注 + 列表接口里手动填写的 remark
      remark: buildPreviewRemark(applyCode, seller.remark),
    };
  }

  function buildPreviewFileName(data) {
    const who = data.buyerName || data.applyNo || data.applyCode || "发票";
    const money = formatPreviewMoney(data.totalAmount).replace(/,/g, "");
    const parts = ["发票预览", who];
    if (money) parts.push(money + "元");
    if (data.applyNo && data.applyNo !== who) parts.push("申请单" + data.applyNo);
    const safe = parts
      .join("_")
      .replace(/[\\/:*?"<>|\r\n]+/g, "_")
      .replace(/\s+/g, "")
      .slice(0, 120);
    return safe + ".png";
  }

  /* 把一行数据画成票面样张（逻辑坐标 1200×H；默认 2x 放大，导出 PNG 清晰又不至于太大；
     批量长图传 1.5x，少占内存也能落在浏览器画布高度上限内） */
  function renderInvoicePreviewCanvas(canvas, data, scale = 2) {
    const W = PREVIEW_W;
    const PAD = 34;
    const X0 = PAD;
    const X1 = W - PAD;
    const CW = X1 - X0;
    const bodyFont = "15px " + PREVIEW_FONT;
    const measure = document.createElement("canvas").getContext("2d");
    measure.font = bodyFont;

    const infoTop = 112;
    const half = CW / 2;
    const labelCol = 34;
    const infoTextW = half - labelCol - 24;

    const buyerNameLines = wrapPreviewLines(
      measure,
      "名称：" + (data.buyerName || ""),
      infoTextW,
      3
    );
    const buyerTaxLines = wrapPreviewLines(
      measure,
      "统一社会信用代码/纳税人识别号：" + (data.buyerTaxNo || ""),
      infoTextW,
      3
    );
    const sellerNameLines = wrapPreviewLines(
      measure,
      "名称：" + (data.sellerName || ""),
      infoTextW,
      3
    );
    const sellerTaxLines = wrapPreviewLines(
      measure,
      "统一社会信用代码/纳税人识别号：" + (data.sellerTaxNo || ""),
      infoTextW,
      3
    );
    const lineH = 22;
    // 购销方信息区：名称与税号两行之间留出一段空白（对齐实票版式）
    const infoBlockH = (lineCount) => 74 + lineH * lineCount;
    const buyerH = infoBlockH(buyerNameLines.length + buyerTaxLines.length);
    const sellerH = infoBlockH(sellerNameLines.length + sellerTaxLines.length);
    const infoH = Math.max(118, buyerH, sellerH);

    // 明细表列宽（总和 = CW = 1132；按实票列宽比例：项目名称约 19%，其余列更均匀）
    const colW = [210, 126, 134, 146, 151, 141, 136, 88];
    const colX = [X0];
    for (let i = 0; i < colW.length; i += 1) colX.push(colX[i] + colW[i]);
    const colCenter = (i) => colX[i] + colW[i] / 2;

    const tableTop = infoTop + infoH + 6;
    const headH = 38;
    const items = data.items || [];
    // 票面税率/税额口径：商品税率 0（或缺省）→ 免税 + 税额「***」（实票口径，2026-12-18）；
    // 正数税率 → 按价税合计价税分离算不含税金额与税额。
    const resolveItemTax = (item) => {
      const amount = Number.isFinite(item.amount) ? item.amount : 0;
      const rate = Number.isFinite(item.taxRate) ? item.taxRate : 0;
      if (!(rate > 0)) {
        return { rateText: "免税", baseAmount: amount, taxAmount: null, taxText: "***" };
      }
      const baseAmount = Math.round((amount / (1 + rate / 100)) * 100) / 100;
      const taxAmount = Math.round((amount - baseAmount) * 100) / 100;
      return {
        rateText: formatQty(rate) + "%",
        baseAmount,
        taxAmount,
        taxText: formatPreviewMoney(taxAmount),
      };
    };
    const itemLayouts = items.map((item) => {
      measure.font = bodyFont;
      const baseLines = wrapPreviewLines(measure, formatPreviewItemName(item.name), colW[0] - 20, 4);
      return {
        item,
        lines: baseLines,
        tax: resolveItemTax(item),
        rawH: Math.max(40, baseLines.length * lineH + 16),
      };
    });
    const rowsTotalH = itemLayouts.reduce((sum, entry) => sum + entry.rawH, 0);
    const bodyH = Math.max(228, rowsTotalH);

    const totalH = 40;
    const grandH = 42;
    measure.font = bodyFont;
    // 备注 = 销方默认内容 + 手动备注，行数不封顶（原来只留 2 行会把手动内容截掉）
    const remarkLines = wrapPreviewLines(
      measure,
      data.remark || "",
      CW - labelCol - 26,
      0
    );
    const remarkH = Math.max(
      64,
      (remarkLines.length || 1) * lineH + 26
    );

    const totalTop = tableTop + headH + bodyH;
    const grandTop = totalTop + totalH;
    const remarkTop = grandTop + grandH;
    const tableBottom = remarkTop + remarkH;
    const footerY = tableBottom + 36;
    const H = Math.ceil(footerY + 28);

    canvas.width = Math.round(W * scale);
    canvas.height = Math.round(H * scale);
    const ctx = canvas.getContext("2d");
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.textBaseline = "alphabetic";

    // 纸面 + 外框
    ctx.fillStyle = PREVIEW_PAPER;
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = "#cfc6b6";
    ctx.lineWidth = 1;
    ctx.strokeRect(8.5, 8.5, W - 17, H - 17);

    // 背景水印：整张票只留一条「描边镂空」大字（明显但不糊数据，画在正文之前）。
    // 位置优先放在明细行下方 → 合计行上方的空白带；明细太多没空白带时回退票面正中斜放。
    {
      const text = "预览样张 · 非正式发票 · 仅作核对";
      const strokeColor = "rgba(192, 57, 43, 0.26)";
      const fillColor = "rgba(192, 57, 43, 0.05)";
      const drawOutlined = (fontSize, cx, cy, angle) => {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(angle);
        ctx.font = "700 " + fontSize + "px " + PREVIEW_FONT;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.lineJoin = "round";
        ctx.lineWidth = Math.max(1.6, fontSize * 0.032);
        ctx.fillStyle = fillColor;
        ctx.fillText(text, 0, 0);
        ctx.strokeStyle = strokeColor;
        ctx.strokeText(text, 0, 0);
        ctx.restore();
      };

      // 明细表体空白带：明细行画完处 → 合计行顶
      const bandTop = tableTop + headH + rowsTotalH;
      const bandH = totalTop - bandTop;
      const availW = CW - 60;
      ctx.save();
      ctx.font = "700 64px " + PREVIEW_FONT;
      const probeW = ctx.measureText(text).width;
      ctx.restore();
      let bandSize = 64;
      if (probeW > availW) bandSize = Math.floor((64 * availW) / probeW);

      if (itemLayouts.length && bandH >= bandSize + 20) {
        drawOutlined(bandSize, X0 + CW / 2, bandTop + bandH / 2, 0);
      } else {
        drawOutlined(72, W / 2, H / 2, -Math.PI / 12);
      }
    }

    const strokeBox = (x, y, w, h, color) => {
      ctx.strokeStyle = color || PREVIEW_LINE;
      ctx.lineWidth = 1;
      ctx.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(w), Math.round(h));
    };
    const hLine = (x1, x2, y, color, width) => {
      ctx.strokeStyle = color || PREVIEW_LINE;
      ctx.lineWidth = width || 1;
      ctx.beginPath();
      ctx.moveTo(x1, Math.round(y) + (width === 2 ? 0 : 0.5));
      ctx.lineTo(x2, Math.round(y) + (width === 2 ? 0 : 0.5));
      ctx.stroke();
    };
    const vLine = (x, y1, y2, color) => {
      ctx.strokeStyle = color || PREVIEW_LINE;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(Math.round(x) + 0.5, y1);
      ctx.lineTo(Math.round(x) + 0.5, y2);
      ctx.stroke();
    };

    // 标题：电子发票(普通发票)（样张）+ 下划线
    ctx.textAlign = "left";
    ctx.font = "500 36px " + PREVIEW_SERIF;
    const titleMain = "电子发票（普通发票）";
    const titleMainW = ctx.measureText(titleMain).width;
    ctx.font = "600 27px " + PREVIEW_FONT;
    const titleTag = "（样张）";
    const titleTagW = ctx.measureText(titleTag).width;
    const titleX = (W - titleMainW - titleTagW - 4) / 2;
    ctx.font = "500 36px " + PREVIEW_SERIF;
    ctx.fillStyle = PREVIEW_BROWN;
    ctx.fillText(titleMain, titleX, 74);
    ctx.font = "600 27px " + PREVIEW_FONT;
    ctx.fillStyle = "#c0392b";
    ctx.fillText(titleTag, titleX + titleMainW + 4, 74);
    const ulHalf = Math.min(270, (titleMainW + titleTagW) / 2 + 18);
    hLine(W / 2 - ulHalf, W / 2 + ulHalf, 90, PREVIEW_BROWN, 2);
    hLine(W / 2 - ulHalf, W / 2 + ulHalf, 95, PREVIEW_BROWN, 1);

    // 右上：发票号码 / 开票日期（未生成 → 留空）；页码
    ctx.font = bodyFont;
    ctx.fillStyle = PREVIEW_MUTED;
    ctx.textAlign = "right";
    ctx.fillText("发票号码：", X1 - 96, 44);
    ctx.fillText("开票日期：", X1 - 96, 72);

    // 购买方 / 销售方信息
    strokeBox(X0, infoTop, CW, infoH);
    vLine(X0 + labelCol, infoTop, infoTop + infoH);
    vLine(X0 + half, infoTop, infoTop + infoH);
    vLine(X0 + half + labelCol, infoTop, infoTop + infoH);

    const drawVerticalLabel = (text, cx, cy, color) => {
      const chars = [...text];
      const pitch = 18;
      ctx.font = bodyFont;
      ctx.fillStyle = color || PREVIEW_BROWN;
      ctx.textAlign = "center";
      const startY = cy - ((chars.length - 1) * pitch) / 2 + 5;
      chars.forEach((ch, index) => {
        ctx.fillText(ch, cx, startY + index * pitch);
      });
    };
    drawVerticalLabel("购买方信息", X0 + labelCol / 2, infoTop + infoH / 2);
    drawVerticalLabel("销售方信息", X0 + half + labelCol / 2, infoTop + infoH / 2);

    const drawInfoBlock = (x, top, nameLines, taxLines) => {
      ctx.font = bodyFont;
      ctx.fillStyle = PREVIEW_INK;
      ctx.textAlign = "left";
      let y = top + 34;
      nameLines.forEach((line) => {
        ctx.fillText(line, x, y);
        y += lineH;
      });
      y += 32;
      taxLines.forEach((line) => {
        ctx.fillText(line, x, y);
        y += lineH;
      });
    };
    drawInfoBlock(X0 + labelCol + 12, infoTop, buyerNameLines, buyerTaxLines);
    drawInfoBlock(X0 + half + labelCol + 12, infoTop, sellerNameLines, sellerTaxLines);

    // 明细表
    strokeBox(X0, tableTop, CW, tableBottom - tableTop);
    hLine(X0, X1, tableTop + headH, "#e4dacb");
    ctx.font = bodyFont;
    ctx.fillStyle = PREVIEW_BROWN;
    ctx.textAlign = "center";
    const headLabels = [
      "项目名称",
      "规格型号",
      "单位",
      "数量",
      "单价",
      "金额",
      "税率/征收率",
      "税额",
    ];
    headLabels.forEach((label, index) => {
      ctx.fillText(label, colCenter(index), tableTop + headH / 2 + 5);
    });

    let y = tableTop + headH;
    const bodyTop = y;
    ctx.fillStyle = PREVIEW_INK;
    itemLayouts.forEach((entry) => {
      const { item, lines, tax, rawH } = entry;
      ctx.textAlign = "left";
      const nameBlockH = lines.length * lineH;
      const firstY = y + (rawH - nameBlockH) / 2 + 15;
      ctx.font = bodyFont;
      ctx.fillStyle = PREVIEW_INK;
      lines.forEach((line, index) => {
        ctx.fillText(line, colX[0] + 10, firstY + index * lineH);
      });
      ctx.textAlign = "center";
      const midY = y + rawH / 2 + 5;
      // 空的就是空的（2026-12-22）：接口没给的字段（规格型号/单位/数量/单价…）一律留白，不画「—」
      const specText = item.specifications ? String(item.specifications).trim() : "";
      const unitText = item.unit ? String(item.unit).trim() : "";
      const qtyText =
        item.qty === null || item.qty === undefined ? "" : formatQty(item.qty);
      // 单价取不含税金额 / 数量（免税时与价税合计 / 数量相同）
      const priceValue =
        item.qty && item.qty > 0 && Number.isFinite(tax.baseAmount)
          ? tax.baseAmount / item.qty
          : item.unitPrice;
      const priceText =
        priceValue === null || priceValue === undefined || !Number.isFinite(Number(priceValue))
          ? ""
          : formatPreviewMoney(priceValue).replace(/\.00$/, "");
      const amountText = Number.isFinite(item.amount)
        ? formatPreviewMoney(tax.baseAmount)
        : "";
      ctx.fillStyle = PREVIEW_INK;
      // 规格型号（详情接口 specifications，如「无」）；过长折两行，别压到单位列
      measure.font = bodyFont;
      const specLines = specText ? wrapPreviewLines(measure, specText, colW[1] - 10, 2) : [];
      if (specLines.length <= 1) {
        if (specLines.length) ctx.fillText(specLines[0], colCenter(1), midY);
      } else {
        const specTop = y + rawH / 2 - ((specLines.length - 1) * 15) / 2 + 5;
        specLines.forEach((line, index) => {
          ctx.fillText(line, colCenter(1), specTop + index * 15);
        });
      }
      if (unitText) ctx.fillText(unitText, colCenter(2), midY);
      if (qtyText) ctx.fillText(qtyText, colCenter(3), midY);
      if (priceText) ctx.fillText(priceText, colCenter(4), midY);
      if (amountText) ctx.fillText(amountText, colCenter(5), midY);
      ctx.fillText(tax.rateText, colCenter(6), midY);
      ctx.fillText(tax.taxText, colCenter(7), midY);
      y += rawH;
    });
    if (!itemLayouts.length) {
      ctx.font = bodyFont;
      ctx.fillStyle = PREVIEW_MUTED;
      ctx.textAlign = "center";
      ctx.fillText("（无商品明细）", X0 + CW / 2, bodyTop + bodyH / 2 + 5);
    }

    // 合计
    hLine(X0, X1, totalTop);
    ctx.font = bodyFont;
    ctx.fillStyle = PREVIEW_BROWN;
    ctx.textAlign = "center";
    ctx.fillText("合　计", X0 + 120, totalTop + totalH / 2 + 5);
    // 合计金额 = 各明细不含税金额之和（免税时等于价税合计）；全免税 → 合计税额「***」
    const sumBase = itemLayouts.reduce((sum, entry) => sum + entry.tax.baseAmount, 0);
    const taxedEntries = itemLayouts.filter((entry) => entry.tax.taxAmount !== null);
    const totalTaxText = taxedEntries.length
      ? formatPreviewMoney(
          taxedEntries.reduce((sum, entry) => sum + entry.tax.taxAmount, 0)
        )
      : "***";
    ctx.fillStyle = PREVIEW_INK;
    ctx.textAlign = "right";
    ctx.fillText(
      "¥" + formatPreviewMoney(sumBase),
      colX[6] - 18,
      totalTop + totalH / 2 + 5
    );
    ctx.fillStyle = PREVIEW_INK;
    ctx.fillText(totalTaxText, X1 - 18, totalTop + totalH / 2 + 5);

    // 价税合计（大写 / 小写）
    hLine(X0, X1, grandTop);
    vLine(X0 + 270, grandTop, remarkTop);
    ctx.fillStyle = PREVIEW_BROWN;
    ctx.font = bodyFont;
    ctx.textAlign = "center";
    ctx.fillText("价税合计（大写）", X0 + 135, grandTop + grandH / 2 + 5);

    const upperText = "⊗" + toChineseUpperAmount(data.totalAmount);
    ctx.textAlign = "left";
    ctx.fillStyle = PREVIEW_INK;
    ctx.font = bodyFont;
    const upperFont =
      ctx.measureText(upperText).width > 600
        ? "13px " + PREVIEW_FONT
        : "15px " + PREVIEW_FONT;
    ctx.font = upperFont;
    ctx.fillText(upperText, X0 + 270 + 14, grandTop + grandH / 2 + 5);

    ctx.font = bodyFont;
    ctx.fillStyle = PREVIEW_MUTED;
    ctx.fillText("（小写）", X1 - 240, grandTop + grandH / 2 + 5);
    ctx.fillStyle = PREVIEW_INK;
    ctx.textAlign = "right";
    ctx.fillText(
      "¥" + formatPreviewMoney(data.totalAmount),
      X1 - 18,
      grandTop + grandH / 2 + 5
    );

    // 备注
    hLine(X0, X1, remarkTop);
    vLine(X0 + labelCol, remarkTop, tableBottom);
    drawVerticalLabel("备注", X0 + labelCol / 2, remarkTop + remarkH / 2);
    ctx.font = bodyFont;
    ctx.fillStyle = PREVIEW_INK;
    ctx.textAlign = "left";
    remarkLines.forEach((line, index) => {
      ctx.fillText(line, X0 + labelCol + 14, remarkTop + 26 + index * lineH);
    });

    // 开票人（未生成 → 留空）；核对提示已移到背景水印
    ctx.font = bodyFont;
    ctx.fillStyle = PREVIEW_BROWN;
    ctx.textAlign = "left";
    ctx.fillText("开票人：", X0 + 46, footerY);
  }

  function ensureInvoicePreviewModal() {
    let modal = document.getElementById(PREVIEW_MODAL_ID);
    if (modal && modal.dataset.tmBuild === "1") return modal;
    if (modal) modal.remove();
    const oldStyle = document.getElementById(PREVIEW_MODAL_ID + "-style");
    if (oldStyle) oldStyle.remove();

    const style = document.createElement("style");
    style.id = PREVIEW_MODAL_ID + "-style";
    style.textContent = `
      ${TM_TOKENS}
      #${PREVIEW_MODAL_ID} {
        position: fixed; inset: 0; z-index: 2147483500;
        display: none; align-items: center; justify-content: center;
        padding: 18px; background: rgba(15, 23, 42, .56);
        font: var(--tm-fs-md)/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif;
        color: var(--tm-text-1);
      }
      #${PREVIEW_MODAL_ID}.is-shown { display: flex; }
      #${PREVIEW_MODAL_ID} * { box-sizing: border-box; }
      #${PREVIEW_MODAL_ID} .tm-pv-box {
        width: min(1140px, 96vw); max-height: 94vh;
        display: flex; flex-direction: column; overflow: hidden;
        background: #fff; border-radius: var(--tm-r-panel);
        box-shadow: var(--tm-shadow-panel);
      }
      #${PREVIEW_MODAL_ID} .tm-pv-head {
        display: flex; align-items: baseline; gap: 10px;
        padding: 13px 18px; border-bottom: 1px solid var(--tm-line);
      }
      #${PREVIEW_MODAL_ID} .tm-pv-title {
        font-size: var(--tm-fs-lg); font-weight: 600; letter-spacing: -.01em; white-space: nowrap;
      }
      #${PREVIEW_MODAL_ID} .tm-pv-title em {
        font-style: normal; font-size: var(--tm-fs-sm); font-weight: 500; color: #c0392b; margin-left: 2px;
      }
      #${PREVIEW_MODAL_ID} .tm-pv-sub {
        flex: 1 1 auto; min-width: 0; color: var(--tm-text-3); font-size: var(--tm-fs-xs);
        overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
      }
      #${PREVIEW_MODAL_ID} .tm-pv-close {
        flex: 0 0 auto; width: 28px; height: 28px; margin-right: -4px; padding: 0;
        border: 0; border-radius: var(--tm-r-ctl); background: none;
        color: var(--tm-text-3); font: inherit; font-size: 19px; line-height: 1; cursor: pointer;
        transition: color var(--tm-dur) var(--tm-ease), background var(--tm-dur) var(--tm-ease);
      }
      #${PREVIEW_MODAL_ID} .tm-pv-close:hover { color: #d93a3a; background: #fff1f0; }
      #${PREVIEW_MODAL_ID} .tm-pv-body {
        padding: 16px 18px 14px; overflow: auto; background: #f3f4f6;
      }
      #${PREVIEW_MODAL_ID} .tm-pv-canvas {
        display: block; width: 100%; max-width: 1040px; height: auto; margin: 0 auto;
        background: #fdfbf6; border-radius: 2px;
        box-shadow: 0 10px 28px rgba(15, 23, 42, .16);
      }
      #${PREVIEW_MODAL_ID} .tm-pv-foot {
        display: flex; align-items: center; gap: 10px;
        padding: 10px 18px; border-top: 1px solid var(--tm-line);
      }
      #${PREVIEW_MODAL_ID} .tm-pv-status {
        min-width: 0; font-size: var(--tm-fs-xs); color: var(--tm-text-3);
        overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
      }
      #${PREVIEW_MODAL_ID} .tm-pv-actions {
        flex: 0 0 auto; display: flex; gap: 8px; margin-left: auto;
      }
      #${PREVIEW_MODAL_ID} .tm-pv-btn {
        height: 32px; padding: 0 14px;
        border: 1px solid var(--tm-line-2); border-radius: var(--tm-r-ctl);
        background: #fff; color: var(--tm-text-1); font: inherit; font-size: var(--tm-fs-md); cursor: pointer;
        transition: border-color var(--tm-dur) var(--tm-ease), color var(--tm-dur) var(--tm-ease),
                    background var(--tm-dur) var(--tm-ease);
      }
      #${PREVIEW_MODAL_ID} .tm-pv-btn:hover { border-color: var(--tm-blue); color: var(--tm-blue); }
      #${PREVIEW_MODAL_ID} .tm-pv-btn.primary {
        background: var(--tm-blue); border-color: var(--tm-blue); color: #fff;
      }
      #${PREVIEW_MODAL_ID} .tm-pv-btn.primary:hover {
        background: var(--tm-blue-dark); border-color: var(--tm-blue-dark); color: #fff;
      }
    `;
    document.head.appendChild(style);

    modal = document.createElement("div");
    modal.id = PREVIEW_MODAL_ID;
    modal.dataset.tmBuild = "1";
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-label", "发票预览（样张）");

    const box = document.createElement("div");
    box.className = "tm-pv-box";

    const head = document.createElement("div");
    head.className = "tm-pv-head";
    const title = document.createElement("div");
    title.className = "tm-pv-title";
    title.textContent = "发票预览";
    const tag = document.createElement("em");
    tag.textContent = "（样张）";
    title.appendChild(tag);
    const sub = document.createElement("div");
    sub.className = "tm-pv-sub";
    sub.textContent = PREVIEW_DEFAULT_SUB;
    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "tm-pv-close";
    closeBtn.textContent = "×";
    closeBtn.title = "关闭";
    closeBtn.setAttribute("aria-label", "关闭");
    closeBtn.addEventListener("click", closeInvoicePreview);
    head.append(title, sub, closeBtn);

    const body = document.createElement("div");
    body.className = "tm-pv-body";
    const canvas = document.createElement("canvas");
    canvas.className = "tm-pv-canvas";
    body.appendChild(canvas);

    const foot = document.createElement("div");
    foot.className = "tm-pv-foot";
    const status = document.createElement("span");
    status.className = "tm-pv-status";
    status.textContent = PREVIEW_DEFAULT_STATUS;
    const actions = document.createElement("span");
    actions.className = "tm-pv-actions";

    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "tm-pv-btn tm-pv-copy-btn";
    copyBtn.textContent = "复制图片";
    copyBtn.addEventListener("click", copyInvoicePreview);

    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "tm-pv-btn tm-pv-save-btn primary";
    saveBtn.textContent = "保存 PNG";
    saveBtn.addEventListener("click", saveInvoicePreview);

    const closeAction = document.createElement("button");
    closeAction.type = "button";
    closeAction.className = "tm-pv-btn";
    closeAction.textContent = "关闭";
    closeAction.addEventListener("click", closeInvoicePreview);

    actions.append(copyBtn, saveBtn, closeAction);
    foot.append(status, actions);
    box.append(head, body, foot);
    modal.appendChild(box);

    modal.addEventListener("click", (event) => {
      if (event.target === modal) closeInvoicePreview();
    });
    document.addEventListener(
      "keydown",
      (event) => {
        if (event.key !== "Escape") return;
        if (!modal.classList.contains("is-shown")) return;
        event.stopPropagation();
        closeInvoicePreview();
      },
      true
    );

    document.body.appendChild(modal);
    return modal;
  }

  function setPreviewStatus(text) {
    const modal = document.getElementById(PREVIEW_MODAL_ID);
    const status = modal && modal.querySelector(".tm-pv-status");
    if (status) status.textContent = text;
  }

  function closeInvoicePreview() {
    const modal = document.getElementById(PREVIEW_MODAL_ID);
    if (modal) modal.classList.remove("is-shown");
    // 批量长图很大（十几张拼起来上百 MB 像素），关掉就释放画布内存；下次打开重新生成
    if (previewCurrent && previewCurrent.mode === "batch" && previewCurrent.canvas) {
      previewCurrent.canvas.width = 0;
      previewCurrent.canvas.height = 0;
    }
    previewCurrent = null;
  }

  /* 单张 / 批量共用一个弹窗：按模式切换标题、副标题与按钮文案（单张行为保持原样） */
  function applyPreviewModeUI(mode, count) {
    const modal = document.getElementById(PREVIEW_MODAL_ID);
    if (!modal) return;
    const isBatch = mode === "batch";
    modal.dataset.mode = isBatch ? "batch" : "single";

    const title = modal.querySelector(".tm-pv-title");
    const titleText = title && title.firstChild;
    if (titleText && titleText.nodeType === Node.TEXT_NODE) {
      const next = isBatch ? "发票预览 · 批量" : "发票预览";
      if (titleText.textContent !== next) titleText.textContent = next;
    }

    const sub = modal.querySelector(".tm-pv-sub");
    if (sub) {
      const next = isBatch ? "共 " + count + " 张 · " + PREVIEW_BATCH_SUB : PREVIEW_DEFAULT_SUB;
      if (sub.textContent !== next) sub.textContent = next;
    }

    const copyBtn = modal.querySelector(".tm-pv-copy-btn");
    if (copyBtn) {
      const next = isBatch ? "复制长图" : "复制图片";
      if (copyBtn.textContent !== next) copyBtn.textContent = next;
      const tip = isBatch ? "把拼好的长图复制到剪贴板，直接粘贴到聊天窗口" : "";
      if (copyBtn.title !== tip) copyBtn.title = tip;
    }

    const saveBtn = modal.querySelector(".tm-pv-save-btn");
    if (saveBtn) {
      const next = isBatch ? "保存全部 PNG" : "保存 PNG";
      if (saveBtn.textContent !== next) saveBtn.textContent = next;
      const tip = isBatch
        ? "每张票分别保存一个 PNG（原始 2x 清晰度）；浏览器若询问是否允许下载多个文件，请点允许"
        : "";
      if (saveBtn.title !== tip) saveBtn.title = tip;
    }
  }

  function saveInvoicePreview() {
    if (!previewCurrent || !previewCurrent.canvas) return;
    if (previewCurrent.mode === "batch") {
      saveBatchInvoicePreview();
      return;
    }
    const { canvas, fileName } = previewCurrent;
    setPreviewStatus("正在生成图片…");
    canvas.toBlob((blob) => {
      if (!blob) {
        setPreviewStatus("生成 PNG 失败，请重试");
        return;
      }
      const url = URL.createObjectURL(blob);
      triggerFileDownload(url, fileName);
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      setPreviewStatus("已保存 " + fileName);
    }, "image/png");
  }

  /* 批量「保存全部 PNG」：逐张按单张口径（2x）重新渲染后下载；间隔 320ms 免得被浏览器拦 */
  async function saveBatchInvoicePreview() {
    if (!previewCurrent || previewCurrent.mode !== "batch" || !previewCurrent.datas) return;
    const datas = previewCurrent.datas.slice();
    setPreviewStatus("正在保存 " + datas.length + " 张 PNG…");
    const scratch = document.createElement("canvas");
    let saved = 0;
    for (let i = 0; i < datas.length; i += 1) {
      renderInvoicePreviewCanvas(scratch, datas[i]);
      const blob = await new Promise((resolve) => scratch.toBlob(resolve, "image/png"));
      if (blob) {
        const url = URL.createObjectURL(blob);
        triggerFileDownload(url, buildPreviewFileName(datas[i]));
        saved += 1;
      }
      if (i < datas.length - 1) await sleep(320);
    }
    scratch.width = 0;
    scratch.height = 0;
    setPreviewStatus(
      "已保存 " +
        saved +
        " 张 PNG" +
        (saved < datas.length ? "（" + (datas.length - saved) + " 张生成失败）" : "") +
        "；若浏览器提示是否允许下载多个文件，请点允许"
    );
  }

  async function copyInvoicePreview() {
    if (!previewCurrent || !previewCurrent.canvas) return;
    const isBatch = previewCurrent.mode === "batch";
    const saveLabel = isBatch ? "保存全部 PNG" : "保存 PNG";
    if (!navigator.clipboard || typeof ClipboardItem === "undefined") {
      setPreviewStatus("当前浏览器不支持复制图片，请点「" + saveLabel + "」");
      return;
    }
    try {
      const canvas = previewCurrent.canvas;
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!blob) throw new Error("empty");
      await navigator.clipboard.write([
        new ClipboardItem({ "image/png": blob }),
      ]);
      setPreviewStatus(
        isBatch
          ? "已复制长图（共 " +
              (previewCurrent.datas ? previewCurrent.datas.length : 0) +
              " 张），可直接粘贴到聊天窗口"
          : "已复制图片，可直接粘贴到聊天窗口"
      );
    } catch (error) {
      setPreviewStatus("复制失败，请点「" + saveLabel + "」后发送");
    }
  }

  function openInvoicePreview(applyCode) {
    const items = getCachedDetail(applyCode);
    if (!items || !items.length) {
      showDownloadTip("这张发票还没有商品明细，无法生成发票预览", false);
      return;
    }
    const modal = ensureInvoicePreviewModal();
    const canvas = modal.querySelector(".tm-pv-canvas");
    const data = collectInvoicePreviewData(applyCode, items);
    renderInvoicePreviewCanvas(canvas, data);
    applyPreviewModeUI("single", 0);
    previewCurrent = {
      mode: "single",
      canvas,
      fileName: buildPreviewFileName(data),
      applyCode,
    };
    setPreviewStatus(PREVIEW_DEFAULT_STATUS);
    modal.classList.add("is-shown");
    const body = modal.querySelector(".tm-pv-body");
    if (body) body.scrollTop = 0;
  }

  /* 行数据/明细更新后，如果预览弹窗正开着同一张票，就按最新数据重画一遍（不重开弹窗、不重置状态栏）。 */
  function refreshOpenInvoicePreview(applyCode) {
    if (!applyCode) return;
    const modal = document.getElementById(PREVIEW_MODAL_ID);
    if (!modal || !modal.classList.contains("is-shown")) return;
    if (!previewCurrent || previewCurrent.mode === "batch") return;
    if (previewCurrent.applyCode !== applyCode) return;
    // 明细缓存被清掉 / 刷新后变空也照画（空表体显示「无商品明细」），别把旧票面留在弹窗里
    const items = getCachedDetail(applyCode) || [];
    const canvas = modal.querySelector(".tm-pv-canvas");
    if (!canvas) return;
    const data = collectInvoicePreviewData(applyCode, items);
    renderInvoicePreviewCanvas(canvas, data);
    previewCurrent = {
      mode: "single",
      canvas,
      fileName: buildPreviewFileName(data),
      applyCode,
    };
  }

  /******************** 8.9) 批量预览（2026-12-24）：勾选几张 → 票面拼成一张竖向长图 ********************/
  /* 页面表格本身没有行勾选框（站点没开 rowSelection，批量下载也是在自己面板里勾的），
     所以「批量预览」点开先弹一个选票清单（和批量下载面板同款），勾完再生成。
     ⚠️ 系统剪贴板一次只能放一张图片（微信/钉钉粘贴也只会得到一张），所以「一键复制」复制的是
        拼好的这一张长图（从上到下依次是各张票）；想逐张发给别人的用「保存全部 PNG」。
     拼图用 1.5x（每张 1800 宽）：12 张也能落在浏览器 canvas 高度上限内，清晰度够看票面文字。 */
  const PREVIEW_BATCH_SCALE = 1.5;
  const PREVIEW_BATCH_GAP = 40; // 物理像素间隔（浅灰底当分隔）
  const PREVIEW_BATCH_MAX_H = 30000; // 超了就整体等比缩小，别碰 canvas 高度上限
  const PREVIEW_BATCH_BG = "#f3f4f6";
  const PREVIEW_PICK_PANEL_ID = PREVIEW_MODAL_ID + "-pick";

  /* 兜底：清单接口（collectInvoiceRows）认不出任何行时，直接取本页有申请单号的行 */
  function collectAllInvoiceCodes() {
    const tableRoot = observedTableRoot || document.querySelector(TABLE_SELECTOR);
    if (!tableRoot) return [];
    const codes = [];
    getBodyRows(tableRoot).forEach((tr) => {
      const code = getRowApplyCode(tr);
      if (code && !codes.includes(code)) codes.push(code);
    });
    return codes;
  }

  function buildBatchPreviewFileName(count) {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    const stamp =
      d.getFullYear() +
      pad(d.getMonth() + 1) +
      pad(d.getDate()) +
      "_" +
      pad(d.getHours()) +
      pad(d.getMinutes());
    return "发票预览_批量" + count + "张_" + stamp + ".png";
  }

  function showBatchInvoicePreview(datas, skipped) {
    if (!datas.length) return;
    const gap = PREVIEW_BATCH_GAP;
    const parts = [];
    let totalH = 0;
    datas.forEach((data, index) => {
      const part = document.createElement("canvas");
      renderInvoicePreviewCanvas(part, data, PREVIEW_BATCH_SCALE);
      parts.push(part);
      totalH += part.height;
      if (index > 0) totalH += gap;
    });

    const k = totalH > PREVIEW_BATCH_MAX_H ? PREVIEW_BATCH_MAX_H / totalH : 1;
    const outW = Math.max(1, Math.round(parts[0].width * k));
    const outH = Math.max(1, Math.round(totalH * k));

    const modal = ensureInvoicePreviewModal();
    const canvas = modal.querySelector(".tm-pv-canvas");
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = PREVIEW_BATCH_BG;
    ctx.fillRect(0, 0, outW, outH);
    if (k < 1) ctx.imageSmoothingQuality = "high";

    let y = 0;
    parts.forEach((part, index) => {
      if (index > 0) y += Math.round(gap * k);
      const h = Math.round(part.height * k);
      ctx.drawImage(part, 0, 0, part.width, part.height, 0, y, outW, h);
      y += h;
      // 单张离屏画布用完立刻释放（十几张 1.5x 票面一直留着很占内存）
      part.width = 0;
      part.height = 0;
    });

    applyPreviewModeUI("batch", datas.length);
    previewCurrent = {
      mode: "batch",
      canvas,
      fileName: buildBatchPreviewFileName(datas.length),
      applyCode: null,
      datas,
    };
    setPreviewStatus(
      "共 " +
        datas.length +
        " 张" +
        (skipped.length ? "（跳过 " + skipped.length + " 张：无明细或明细没拉到）" : "") +
        " · " +
        PREVIEW_DEFAULT_STATUS
    );
    modal.classList.add("is-shown");
    const body = modal.querySelector(".tm-pv-body");
    if (body) body.scrollTop = 0;
  }

  /* 选票清单面板（和批量下载面板同款视觉；清单只给勾选 + 客户名/金额/申请单号/状态） */
  function ensurePreviewPickPanel() {
    let panel = document.getElementById(PREVIEW_PICK_PANEL_ID);
    if (panel && panel.dataset.tmBuild === "1") return panel;
    if (panel) panel.remove();
    const oldStyle = document.getElementById(PREVIEW_PICK_PANEL_ID + "-style");
    if (oldStyle) oldStyle.remove();

    const style = document.createElement("style");
    style.id = PREVIEW_PICK_PANEL_ID + "-style";
    style.textContent = `
      ${TM_TOKENS}
      #${PREVIEW_PICK_PANEL_ID} {
        position: fixed; inset: 0; z-index: 2147483490;
        display: none; align-items: center; justify-content: center;
        padding: 18px; background: rgba(15, 23, 42, .5);
        font: var(--tm-fs-md)/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif;
        color: var(--tm-text-1);
      }
      #${PREVIEW_PICK_PANEL_ID}.is-shown { display: flex; }
      #${PREVIEW_PICK_PANEL_ID} * { box-sizing: border-box; }
      #${PREVIEW_PICK_PANEL_ID} .tm-pk-box {
        width: min(840px, 96vw); max-height: 86vh;
        display: flex; flex-direction: column; overflow: hidden;
        background: #fff; border-radius: var(--tm-r-panel);
        box-shadow: var(--tm-shadow-panel);
      }
      #${PREVIEW_PICK_PANEL_ID} .tm-pk-head {
        display: flex; align-items: baseline; gap: 10px;
        padding: 13px 18px; border-bottom: 1px solid var(--tm-line);
        font-size: var(--tm-fs-lg); font-weight: 600; letter-spacing: -.01em;
      }
      #${PREVIEW_PICK_PANEL_ID} .tm-pk-sub {
        flex: 1 1 auto; min-width: 0; font-style: normal; font-weight: 400;
        font-size: var(--tm-fs-xs); color: var(--tm-text-3);
        overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
      }
      #${PREVIEW_PICK_PANEL_ID} .tm-pk-close {
        flex: 0 0 auto; width: 28px; height: 28px; margin-right: -4px; padding: 0;
        border: 0; border-radius: var(--tm-r-ctl); background: none;
        color: var(--tm-text-3); font-size: 19px; line-height: 1; cursor: pointer;
      }
      #${PREVIEW_PICK_PANEL_ID} .tm-pk-close:hover { color: #d93a3a; background: #fff1f0; }
      #${PREVIEW_PICK_PANEL_ID} .tm-pk-bar {
        display: flex; align-items: center; gap: 8px;
        padding: 10px 18px 8px; font-size: var(--tm-fs-sm); color: var(--tm-text-2);
      }
      #${PREVIEW_PICK_PANEL_ID} .tm-pk-bar label {
        display: inline-flex; align-items: center; gap: 6px; cursor: pointer; user-select: none;
      }
      #${PREVIEW_PICK_PANEL_ID} .tm-pk-count {
        margin-left: auto; color: var(--tm-text-3); font-variant-numeric: tabular-nums;
      }
      #${PREVIEW_PICK_PANEL_ID} .tm-pk-count.is-over { color: #d93a3a; font-weight: 600; }
      #${PREVIEW_PICK_PANEL_ID} .tm-pk-list {
        margin: 0 18px 12px; border: 1px solid var(--tm-line);
        border-radius: var(--tm-r-card); overflow: auto; max-height: 52vh; min-height: 60px;
      }
      #${PREVIEW_PICK_PANEL_ID} .tm-pk-thead,
      #${PREVIEW_PICK_PANEL_ID} .tm-pk-item {
        display: grid; grid-template-columns: 20px minmax(0, 1fr) 130px 138px 80px;
        align-items: center; column-gap: 10px;
        padding-left: 12px; padding-right: 12px;
      }
      #${PREVIEW_PICK_PANEL_ID} .tm-pk-thead {
        position: sticky; top: 0; z-index: 1; height: 32px;
        background: #fafbfc; border-bottom: 1px solid var(--tm-line-2);
        color: var(--tm-text-3); font-size: var(--tm-fs-sm);
        box-shadow: 0 6px 8px -6px rgba(15, 23, 42, .18);
      }
      #${PREVIEW_PICK_PANEL_ID} .tm-pk-thead span,
      #${PREVIEW_PICK_PANEL_ID} .tm-pk-item > span {
        min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
      }
      #${PREVIEW_PICK_PANEL_ID} .tm-pk-thead span:nth-child(3),
      #${PREVIEW_PICK_PANEL_ID} .tm-pk-thead span:nth-child(5),
      #${PREVIEW_PICK_PANEL_ID} .tm-pk-amount,
      #${PREVIEW_PICK_PANEL_ID} .tm-pk-status { text-align: right; }
      #${PREVIEW_PICK_PANEL_ID} .tm-pk-item {
        min-height: 38px; padding-top: 7px; padding-bottom: 7px; cursor: pointer;
        border-bottom: 1px solid var(--tm-line);
        transition: background var(--tm-dur) var(--tm-ease);
      }
      #${PREVIEW_PICK_PANEL_ID} .tm-pk-item:last-child { border-bottom: none; }
      #${PREVIEW_PICK_PANEL_ID} .tm-pk-item:hover { background: #fafbfc; }
      #${PREVIEW_PICK_PANEL_ID} .tm-pk-item.is-checked { background: #e8f1ff; }
      #${PREVIEW_PICK_PANEL_ID} .tm-pk-item.is-checked:hover { background: #dbe9ff; }
      #${PREVIEW_PICK_PANEL_ID} .tm-pk-item.is-checked .tm-pk-name { color: var(--tm-blue-dark); }
      #${PREVIEW_PICK_PANEL_ID} .tm-pk-item input { margin: 0; }
      #${PREVIEW_PICK_PANEL_ID} .tm-pk-name { font-weight: 600; }
      #${PREVIEW_PICK_PANEL_ID} .tm-pk-amount { color: var(--tm-text-2); font-variant-numeric: tabular-nums; }
      #${PREVIEW_PICK_PANEL_ID} .tm-pk-code { color: var(--tm-text-3); font-size: var(--tm-fs-sm); font-variant-numeric: tabular-nums; }
      #${PREVIEW_PICK_PANEL_ID} .tm-pk-status { color: var(--tm-text-2); font-size: var(--tm-fs-sm); }
      #${PREVIEW_PICK_PANEL_ID} .tm-pk-foot {
        display: flex; align-items: center; gap: 10px;
        padding: 10px 18px; border-top: 1px solid var(--tm-line);
      }
      #${PREVIEW_PICK_PANEL_ID} .tm-pk-hint {
        min-width: 0; font-size: var(--tm-fs-xs); color: var(--tm-text-3);
        overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
      }
      #${PREVIEW_PICK_PANEL_ID} .tm-pk-actions { flex: 0 0 auto; display: flex; gap: 8px; margin-left: auto; }
      #${PREVIEW_PICK_PANEL_ID} .tm-pk-btn {
        height: 32px; padding: 0 14px; border: 1px solid var(--tm-line-2); border-radius: var(--tm-r-ctl);
        background: #fff; color: var(--tm-text-1); font: inherit; font-size: var(--tm-fs-md); cursor: pointer;
        transition: border-color var(--tm-dur) var(--tm-ease), color var(--tm-dur) var(--tm-ease),
                    background var(--tm-dur) var(--tm-ease);
      }
      #${PREVIEW_PICK_PANEL_ID} .tm-pk-btn:hover { border-color: var(--tm-blue); color: var(--tm-blue); }
      #${PREVIEW_PICK_PANEL_ID} .tm-pk-btn.primary { background: var(--tm-blue); border-color: var(--tm-blue); color: #fff; }
      #${PREVIEW_PICK_PANEL_ID} .tm-pk-btn.primary:hover { background: var(--tm-blue-dark); border-color: var(--tm-blue-dark); color: #fff; }
      #${PREVIEW_PICK_PANEL_ID} .tm-pk-btn:disabled { opacity: .5; cursor: not-allowed; }
      #${PREVIEW_PICK_PANEL_ID} .tm-pk-btn:disabled:hover { border-color: var(--tm-line-2); color: var(--tm-text-1); }
      #${PREVIEW_PICK_PANEL_ID} .tm-pk-btn.primary:disabled:hover { background: var(--tm-blue); border-color: var(--tm-blue); color: #fff; }
    `;
    document.head.appendChild(style);

    panel = document.createElement("div");
    panel.id = PREVIEW_PICK_PANEL_ID;
    panel.dataset.tmBuild = "1";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "true");
    panel.setAttribute("aria-label", "选择要批量预览的发票");

    const box = document.createElement("div");
    box.className = "tm-pk-box";

    const head = document.createElement("div");
    head.className = "tm-pk-head";
    const title = document.createElement("span");
    title.className = "tm-pk-title";
    title.textContent = "批量预览";
    const sub = document.createElement("em");
    sub.className = "tm-pk-sub";
    sub.textContent = "勾选要生成票面的发票，拼成一张长图后一键复制";
    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "tm-pk-close";
    closeBtn.textContent = "×";
    closeBtn.title = "关闭";
    closeBtn.setAttribute("aria-label", "关闭");
    head.append(title, sub, closeBtn);

    const bar = document.createElement("div");
    bar.className = "tm-pk-bar";
    const allLabel = document.createElement("label");
    const allBox = document.createElement("input");
    allBox.type = "checkbox";
    allBox.className = "tm-pk-all";
    const allText = document.createElement("span");
    allText.textContent = "全选";
    allLabel.append(allBox, allText);
    const count = document.createElement("span");
    count.className = "tm-pk-count";
    bar.append(allLabel, count);

    const list = document.createElement("div");
    list.className = "tm-pk-list";
    const thead = document.createElement("div");
    thead.className = "tm-pk-thead";
    ["", "开票客户", "金额", "申请单号", "状态"].forEach((label) => {
      const cell = document.createElement("span");
      cell.textContent = label;
      thead.appendChild(cell);
    });
    list.appendChild(thead);

    const foot = document.createElement("div");
    foot.className = "tm-pk-foot";
    const hint = document.createElement("span");
    hint.className = "tm-pk-hint";
    hint.textContent =
      "最多一次 " + PREVIEW_BATCH_MAX + " 张；生成后点「复制长图」即可粘贴到聊天窗口";
    const actions = document.createElement("div");
    actions.className = "tm-pk-actions";
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "tm-pk-btn tm-pk-cancel";
    cancelBtn.textContent = "取消";
    const startBtn = document.createElement("button");
    startBtn.type = "button";
    startBtn.className = "tm-pk-btn tm-pk-start primary";
    startBtn.textContent = "生成预览";
    actions.append(cancelBtn, startBtn);
    foot.append(hint, actions);

    box.append(head, bar, list, foot);
    panel.appendChild(box);
    document.body.appendChild(panel);

    const hide = () => panel.classList.remove("is-shown");
    panel.tmHide = hide;
    panel.tmSync = () => {
      const boxes = [...list.querySelectorAll(".tm-pk-item input")];
      const checked = boxes.filter((input) => input.checked).length;
      list.querySelectorAll(".tm-pk-item").forEach((row) => {
        const input = row.querySelector("input");
        row.classList.toggle("is-checked", !!(input && input.checked));
      });
      const over = checked > PREVIEW_BATCH_MAX;
      count.textContent = "已选 " + checked + "/" + PREVIEW_BATCH_MAX;
      count.classList.toggle("is-over", over);
      allBox.checked = checked > 0 && checked === boxes.length;
      allBox.indeterminate = checked > 0 && checked < boxes.length;
      const disabled = checked === 0 || over;
      startBtn.disabled = disabled;
      startBtn.style.opacity = disabled ? ".5" : "1";
      startBtn.style.cursor = disabled ? "not-allowed" : "pointer";
    };

    allBox.addEventListener("change", () => {
      list.querySelectorAll(".tm-pk-item input").forEach((input) => {
        input.checked = allBox.checked;
      });
      panel.tmSync();
    });
    list.addEventListener("change", () => panel.tmSync());
    list.addEventListener("click", (event) => {
      if (event.target?.closest?.("input")) return; // 点勾选框本身走原生 change
      const row = event.target?.closest?.(".tm-pk-item");
      if (!row) return;
      const sel = window.getSelection && window.getSelection();
      if (sel && !sel.isCollapsed && sel.containsNode && sel.containsNode(row, true)) return;
      const input = row.querySelector('input[type="checkbox"]');
      if (!input) return;
      input.checked = !input.checked;
      panel.tmSync();
    });

    closeBtn.addEventListener("click", hide);
    cancelBtn.addEventListener("click", hide);
    panel.addEventListener("mousedown", (event) => {
      if (event.target === panel) hide();
    });
    document.addEventListener(
      "keydown",
      (event) => {
        if (event.key !== "Escape" && event.key !== "Esc") return;
        if (!panel.classList.contains("is-shown")) return;
        event.preventDefault();
        event.stopPropagation();
        hide();
      },
      true
    );

    startBtn.addEventListener("click", () => {
      const codes = [...list.querySelectorAll(".tm-pk-item input")]
        .filter((input) => input.checked)
        .map((input) => input.value);
      if (!codes.length) return;
      hide();
      runBatchInvoicePreview(codes);
    });

    return panel;
  }

  function openPreviewPickPanel() {
    if (previewBatchBusy) return;
    const items = collectInvoiceRows();
    if (!items.length) {
      const codes = collectAllInvoiceCodes();
      if (!codes.length) {
        showDownloadTip("这一页没有可预览的发票行", false);
        return;
      }
      runBatchInvoicePreview(codes.slice(0, PREVIEW_BATCH_MAX));
      return;
    }

    const panel = ensurePreviewPickPanel();
    const list = panel.querySelector(".tm-pk-list");
    list.querySelectorAll(".tm-pk-item").forEach((node) => node.remove());
    const allBox = panel.querySelector(".tm-pk-all");
    allBox.checked = false;
    allBox.indeterminate = false;
    const count = panel.querySelector(".tm-pk-count");
    if (count) count.textContent = "已选 0/" + PREVIEW_BATCH_MAX;

    items.forEach((item) => {
      const row = document.createElement("div");
      row.className = "tm-pk-item";
      row.dataset.applyCode = item.applyCode;

      const box = document.createElement("input");
      box.type = "checkbox";
      box.value = item.applyCode;

      const name = document.createElement("span");
      name.className = "tm-pk-name";
      const customer = safeReplaceText(item.customer || "");
      name.textContent = customer || item.seller || item.applyNo || item.applyCode;
      name.title = [item.customer || item.seller || "", item.customerCode || ""]
        .filter(Boolean)
        .join(" / ");

      const amount = document.createElement("span");
      amount.className = "tm-pk-amount";
      amount.textContent = item.amount || "";

      const code = document.createElement("span");
      code.className = "tm-pk-code";
      code.textContent = item.applyNo || item.applyCode;
      code.title = item.applyCode;

      const status = document.createElement("span");
      status.className = "tm-pk-status";
      status.textContent = item.status || "";
      status.title = item.status || "";

      row.append(box, name, amount, code, status);
      list.appendChild(row);
    });

    panel.tmSync();
    panel.classList.add("is-shown");
    list.scrollTop = 0;
  }

  /* 真正干活：缺明细的现拉详情 → 逐张画票面 → 拼长图进预览弹窗 */
  async function runBatchInvoicePreview(codes) {
    if (previewBatchBusy) return;
    const uniqueCodes = [];
    (codes || []).forEach((code) => {
      if (code && !uniqueCodes.includes(code)) uniqueCodes.push(code);
    });
    if (!uniqueCodes.length) {
      showDownloadTip("没有选中要预览的发票", false);
      return;
    }
    if (uniqueCodes.length > PREVIEW_BATCH_MAX) {
      showDownloadTip("一次最多生成 " + PREVIEW_BATCH_MAX + " 张，请少选几张", false);
      return;
    }

    previewBatchBusy = true;
    refreshPreviewHeadButtons();
    const skipped = [];
    const datas = [];
    try {
      for (let i = 0; i < uniqueCodes.length; i += 1) {
        if (!enabled) return;
        const code = uniqueCodes[i];
        let items = getCachedDetail(code);
        if (!items) {
          // 缓存没有（新行 / 刚被刷新过）：现拉一次详情写回缓存（和表格小字同一套口径）
          const data = await fetchDetailData(code);
          if (data) {
            absorbDetailData(data, readAmountNumberByCode(code));
            items = getCachedDetail(code);
          }
          await sleep(DETAIL_FETCH_GAP);
        }
        if (!items || !items.length) {
          skipped.push(code);
          continue;
        }
        datas.push(collectInvoicePreviewData(code, items));
      }
      if (!enabled) return;
      if (!datas.length) {
        showDownloadTip("没有可生成的发票预览（明细没拉到或为空）", false);
        return;
      }
      showBatchInvoicePreview(datas, skipped);
    } finally {
      previewBatchBusy = false;
      refreshPreviewHeadButtons();
    }
  }

  /******************** 9) 复制：按页面可视列顺序输出 ********************/
  function selectionIntersectsNode(selection, node) {
    if (!selection || !node) return false;

    for (let index = 0; index < selection.rangeCount; index += 1) {
      try {
        if (selection.getRangeAt(index).intersectsNode(node)) return true;
      } catch (error) {}
    }

    return false;
  }

  /* ---- 框选复制：先判断「整格都被选中」还是「只选了一部分」 ---- */
  // 某个 selection range 是否完整覆盖这个节点
  function rangeCoversNode(range, node) {
    try {
      const nodeRange = document.createRange();
      nodeRange.selectNodeContents(node);

      return (
        range.compareBoundaryPoints(Range.START_TO_START, nodeRange) <= 0 &&
        range.compareBoundaryPoints(Range.END_TO_END, nodeRange) >= 0
      );
    } catch (error) {
      return false;
    }
  }

  // 格子里的文字全被选中 → true（用格式化输出，例如「客户名，税号」）
  function isCellFullySelected(selection, cell) {
    const textNodes = getMeaningfulTextNodes(cell);
    if (!textNodes.length) return false;

    const ranges = [];
    for (let index = 0; index < selection.rangeCount; index += 1) {
      ranges.push(selection.getRangeAt(index));
    }
    if (!ranges.length) return false;

    return textNodes.every((node) =>
      ranges.some((range) => rangeCoversNode(range, node))
    );
  }

  // 只把框选到的那部分文字取出来（框选半格就只复制半格）
  function getSelectedTextInCell(selection, cell) {
    const pieces = [];
    const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);

    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (!node.nodeValue) continue;

      for (let index = 0; index < selection.rangeCount; index += 1) {
        const range = selection.getRangeAt(index);
        if (!range.intersectsNode(node)) continue;

        try {
          const piece = document.createRange();
          piece.selectNodeContents(node);

          if (range.compareBoundaryPoints(Range.START_TO_START, piece) > 0) {
            piece.setStart(range.startContainer, range.startOffset);
          }
          if (range.compareBoundaryPoints(Range.END_TO_END, piece) < 0) {
            piece.setEnd(range.endContainer, range.endOffset);
          }

          const text = piece.toString();
          if (text) pieces.push(text);
        } catch (error) {}
        break;
      }
    }

    return normText(pieces.join(" "));
  }

  function getClipboardCellText(cell, header, selection) {
    if (!cell) return "";

    // 只框到格子里的一部分文字 → 就复制那一部分，别把整格（含税号）一起带出来
    if (selection && !isCellFullySelected(selection, cell)) {
      return getSelectedTextInCell(selection, cell);
    }

    if (header === "开票客户") {
      const parts = cell.querySelectorAll(":scope > .ellipsis");
      if (parts.length === 2) {
        return `${normText(parts[0].innerText)}，${normText(parts[1].innerText)}`;
      }
    }

    if (header === "创建人") {
      const name =
        cell.getAttribute("data-tm-creator-name") ||
        normText(cell.querySelector(":scope > div:first-child")?.innerText);
      const time =
        cell.getAttribute("data-tm-creator-time") ||
        normText(cell.querySelector(":scope > div:last-child")?.innerText);
      return [name, time].filter(Boolean).join(" ");
    }

    if (header === "操作") {
      const links = cell.querySelectorAll("a");
      if (links.length) {
        return [...links]
          .map((link) => normText(link.innerText))
          .filter(Boolean)
          .join(" ");
      }
    }

    // 金额格下面挂着「数量 × 单价」、开票客户格下面挂着「抬头 ≠ 订单名」——这些脚本挂的小字复制时不该被带出去
    if (cell.querySelector(":scope > .tm-qty-hint, :scope > .tm-title-hint")) {
      const clone = cell.cloneNode(true);
      clone
        .querySelectorAll(".tm-qty-hint, .tm-title-hint")
        .forEach((node) => node.remove());
      return normText(clone.innerText)
        .replace(/\t/g, " ")
        .replace(/[\r\n]+/g, " ");
    }

    return normText(cell.innerText)
      .replace(/\t/g, " ")
      .replace(/[\r\n]+/g, " ");
  }

  function buildClipboardTable(selection, tableRoot = observedTableRoot) {
    if (!tableRoot) return null;

    const headerCells = getHeaderCells(tableRoot);
    const bodyRows = getBodyRows(tableRoot);
    if (!headerCells.length || !bodyRows.length) return null;

    const headerIndexMap = getHeaderIndexMap(tableRoot);
    const orderedColumns = COLUMN_LAYOUT.map((column) => ({
      ...column,
      domIndex: headerIndexMap.get(column.header),
    })).filter((column) => column.domIndex !== undefined);

    if (!orderedColumns.length) return null;

    const selectedRows = bodyRows.filter((row) =>
      orderedColumns.some((column) =>
        selectionIntersectsNode(selection, row.children[column.domIndex])
      )
    );

    const selectedColumns = orderedColumns.filter((column) => {
      if (
        selectionIntersectsNode(selection, headerCells[column.domIndex])
      ) {
        return true;
      }

      return selectedRows.some((row) =>
        selectionIntersectsNode(selection, row.children[column.domIndex])
      );
    });

    if (!selectedColumns.length) return null;

    const includeHeader = selectedColumns.some((column) =>
      selectionIntersectsNode(selection, headerCells[column.domIndex])
    );

    const rows = [];
    if (includeHeader) {
      rows.push(selectedColumns.map((column) => column.header));
    }

    selectedRows.forEach((row) => {
      const values = selectedColumns.map((column) =>
        getClipboardCellText(
          row.children[column.domIndex],
          column.header,
          selection
        )
      );

      // 只被选区边界擦到、其实一个字都没选中的行，别输出一堆空串
      if (values.some((value) => String(value).trim())) rows.push(values);
    });

    return rows.length ? { rows, includeHeader } : null;
  }

  function escapeClipboardHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  document.addEventListener(
    "copy",
    (event) => {
      if (!enabled || !event.clipboardData || !observedTableRoot) return;

      const selection = window.getSelection();
      if (!selection || selection.isCollapsed) return;

      const result = buildClipboardTable(selection, observedTableRoot);
      if (!result) return;

      const plainText = result.rows
        .map((row) =>
          row
            .map((value) => String(value).replace(/\t/g, " "))
            .join("\t")
        )
        .join("\r\n");

      const htmlRows = result.rows
        .map((row, rowIndex) => {
          const tag = result.includeHeader && rowIndex === 0 ? "th" : "td";
          return `<tr>${row
            .map((value) => `<${tag}>${escapeClipboardHtml(value)}</${tag}>`)
            .join("")}</tr>`;
        })
        .join("");

      event.clipboardData.setData("text/plain", plainText);
      event.clipboardData.setData(
        "text/html",
        `<table><tbody>${htmlRows}</tbody></table>`
      );
      event.preventDefault();
    },
    true
  );

  /******************** 10) Observer ********************/
  function connectTableObserver() {
    const tableRoot = findInvoiceTableRoot();
    if (!tableRoot || !isInvoiceTableRoot(tableRoot)) return false;

    if (tableObserver && observedTableRoot === tableRoot) {
      markTableRoot(tableRoot);
      return true;
    }

    disconnectTableObserver();
    observedTableRoot = tableRoot;
    markTableRoot(tableRoot);

    tableObserver = new MutationObserver(() => {
      if (!isInvoiceTableRoot(tableRoot)) return;
      scheduleWork(false);
    });
    tableObserver.observe(tableRoot, {
      childList: true,
      characterData: true,
      subtree: true,
      // 站点那套「自适应截断」的单元格在数据变化时只更新 title、不重画可见文本，
      // 所以必须盯着 title 属性，否则改了数据这一格永远是旧简称（实测：点「查 询」该格 0 条 DOM 变化）。
      attributes: true,
      attributeFilter: ["title"],
    });

    return true;
  }

  function disconnectTableObserver() {
    if (tableObserver) {
      try {
        tableObserver.disconnect();
      } catch (error) {}
      tableObserver = null;
    }

    if (observedTableRoot) {
      observedTableRoot.removeAttribute(TABLE_MARKER);
    }
    observedTableRoot = null;
  }

  function connectRootObserverIfNeeded() {
    if (rootObserver) return;

    rootObserver = new MutationObserver(() => {
      if (!enabled) return;

      const nextTableRoot = findInvoiceTableRoot();
      if (nextTableRoot !== observedTableRoot) {
        if (connectTableObserver()) scheduleWork(true);
      }
    });

    rootObserver.observe(document.querySelector("#root") || document.body, {
      childList: true,
      subtree: true,
    });
  }

  function disconnectRootObserver() {
    if (rootObserver) {
      try {
        rootObserver.disconnect();
      } catch (error) {}
      rootObserver = null;
    }
  }

  /******************** 11) 核心调度 ********************/
  function scheduleWork(forceStyle = false) {
    if (!enabled) return;

    // 拖列宽时把文案替换、金额量宽这些重活全停掉：拖动本身只改宽度，可站点重排会
    // 带出一串 DOM 变化，观察者一遍遍叫我们重算 51 行 × 11 列，拖起来就是卡的。
    // 松手时 finishColumnResize 会同步补一次。
    if (isResizingColumn) return;

    pendingForceStyle = pendingForceStyle || forceStyle;
    if (scheduled) return;
    scheduled = true;

    const run = () => {
      if (!enabled) {
        pendingForceStyle = false;
        return;
      }

      const shouldForceStyle = pendingForceStyle;
      pendingForceStyle = false;

      if (!observedTableRoot?.isConnected) connectTableObserver();
      markTableRoot(observedTableRoot);

      const pageChanged = resetTempWidthIfPageChanged();
      const headerSignature = getHeaderSignature(observedTableRoot);
      const headerChanged = headerSignature !== lastHeaderSignature;

      if (
        observedTableRoot &&
        (shouldForceStyle || pageChanged || headerChanged || !styleEl)
      ) {
        applyOrUpdateStyle(headerSignature);
      }

      ensureUiButton();
      ensureBatchHeadButton();
      processRowsIncremental(observedTableRoot);

      // 金额列宽跟着内容走：量宽放在行处理之后，这样量到的是去过千分位逗号的
      // 干净内容；翻页 / 数据刷新后最长的那条金额可能就变了。
      if (
        observedTableRoot &&
        syncAmountColumnWidth(getHeaderIndexMap(observedTableRoot))
      ) {
        applyOrUpdateStyle(headerSignature);
      }
    };

    // ⚠️ 后台标签页的 rAF 会被挂起（实测：后台打开发票页一行样式都不生效，
    //    切回前台才补上）。这种时候直接同步跑一次，别把工作全压在 rAF 上。
    if (document.hidden) {
      scheduled = false;
      run();
      return;
    }

    requestAnimationFrame(() => {
      scheduled = false;
      run();
    });
  }

  /******************** 11.7) 销方公司真值：旁听接口响应 ********************/
  /* 页面自己拉数据（合并列表 / 按订单查 / 详情）时，响应里都带着 contractCompanyName —— 旁听下来
     当真值用，最可靠：既不依赖站点会不会重画那一格，也不用额外发请求。 */
  /* ---- 列表行快照：编辑申请后数据变了，脚本侧的所有缓存 / 文案都要跟着刷新 ------------
     行数据来源 = 旁听 `/invoice/...` 响应里带 applyCode 的对象（列表 / 详情都算）。
     只记录旁听到的字段：销方全称、客户名称、税号、金额、备注。
     · 第一次看到这一行只建基线；
     · 后续响应里字段值变了（changed）⇒ 丢弃该行明细缓存重拉 + 清行签名重画 + 预览弹窗同步；
     · 只是后到的响应补齐了之前没有的字段（added）⇒ 只重画与刷新预览，不白重拉明细。 */
  // 订单页列表接口（queryByOrderCode）返回 snake_case，合并页列表与详情接口是 camelCase —— 两套都认
  const ROW_CUSTOMER_KEYS = [
    "customerCompanyName",
    "customer_company_name",
    "customerName",
    "buyerCompanyName",
  ];
  const ROW_TAX_KEYS = [
    "customerTaxpayerNumber",
    "customer_taxpayer_number",
    "customerTaxNumber",
    "customerTaxNo",
    "customerTaxpayerNo",
    "taxpayerNumber",
    "taxpayerNo",
    "buyerTaxpayerNumber",
    "buyerTaxpayerNo",
    "buyerTaxNo",
  ];
  const ROW_AMOUNT_KEYS = ["invoiceAmount", "invoice_amount"];

  function normalizeSnapshotAmount(value) {
    if (value === null || value === undefined || value === "") return null;
    const raw =
      typeof value === "number" ? value : Number(String(value).replace(/,/g, ""));
    if (!Number.isFinite(raw)) return null;
    return Math.round(raw * 100) / 100;
  }

  function snapshotValuesEqual(field, a, b) {
    if (field === "amount") {
      if (a === null || a === undefined || b === null || b === undefined) {
        return a === b;
      }
      return Math.abs(a - b) <= 0.005;
    }
    if (field === "remark") {
      return (
        String(a == null ? "" : a).replace(/\r\n?/g, "\n").trim() ===
        String(b == null ? "" : b).replace(/\r\n?/g, "\n").trim()
      );
    }
    return (
      String(a == null ? "" : a).trim() === String(b == null ? "" : b).trim()
    );
  }

  function invalidateDetailForRow(applyCode) {
    if (!applyCode) return;
    detailCache.delete(applyCode);
    detailStaleRetry.delete(applyCode);
    detailFailed.delete(applyCode);
    detailRequested.delete(applyCode);
    detailForce.add(applyCode);
    scheduleDetailPersist();
    if (enabled) queueDetailFetch(applyCode);
  }

  function updateRowSnapshot(applyCode, patch) {
    if (!applyCode || !patch) return null;
    const keys = Object.keys(patch);
    if (!keys.length) return null;

    const prev = rowSnapshot.get(applyCode) || null;
    const next = prev ? { ...prev } : {};
    const changed = [];
    const added = [];

    keys.forEach((key) => {
      const value = patch[key];
      if (value === undefined) return;
      const had = prev && Object.prototype.hasOwnProperty.call(prev, key);
      if (!had) {
        next[key] = value;
        if (prev) added.push(key);
      } else if (!snapshotValuesEqual(key, prev[key], value)) {
        next[key] = value;
        changed.push(key);
      } else {
        next[key] = prev[key];
      }
    });

    rowSnapshot.set(applyCode, next);
    if (!changed.length && !added.length) return null;

    const row = findRowByApplyCode(applyCode);
    if (row) {
      rowSig.delete(row);
      if (observedTableRoot) {
        const customerIdx = getHeaderIndexMap(observedTableRoot).get("开票客户");
        if (customerIdx !== undefined) {
          syncCustomerCellFromSnapshot(row, customerIdx, applyCode);
        }
      }
    }
    // 先用现有明细按新行数据重画一遍预览（备注 / 销方 / 客户 / 税号立刻生效），
    // 再把明细缓存判过期去重拉；新明细回来 refreshRowHint 会再画一次。
    refreshOpenInvoicePreview(applyCode);
    if (changed.length) {
      // 备注 / 客户名 / 税号 / 金额 / 销方变了：明细缓存也可能已过期 → 重拉
      invalidateDetailForRow(applyCode);
    }
    scheduleWork(false);
    return { changed, added };
  }

  /* 详情接口返回的是刚拉到的真值：用来同步快照，但不再触发「明细过期」重拉（本身已是新明细）。
     如果详情里的客户名称 / 税号 / 金额 / 销方和旧快照不同，只重画 + 刷新预览。 */
  function syncRowSnapshotFromDetail(applyCode, patch) {
    if (!applyCode || !patch) return false;
    const keys = Object.keys(patch);
    if (!keys.length) return false;
    // 详情响应也带 remark（备注栏）：同步给预览备注，备注改完重拉详情后预览立刻跟着变
    let remarkChanged = false;
    if (Object.prototype.hasOwnProperty.call(patch, "remark")) {
      if (invoiceRemarks.get(applyCode) !== patch.remark) {
        invoiceRemarks.set(applyCode, patch.remark);
        remarkChanged = true;
      }
    }
    const prev = rowSnapshot.get(applyCode) || null;
    if (!prev) {
      rowSnapshot.set(applyCode, { ...patch });
      return remarkChanged;
    }
    const next = { ...prev };
    let changed = false;
    keys.forEach((key) => {
      const value = patch[key];
      if (value === undefined) return;
      const had = Object.prototype.hasOwnProperty.call(prev, key);
      if (!had || !snapshotValuesEqual(key, prev[key], value)) {
        next[key] = value;
        changed = true;
      }
    });
    rowSnapshot.set(applyCode, next);
    if (!changed) {
      // 快照值看着没变、但备注 map 变了（比如只差首尾空白）：预览还是要重画
      if (!remarkChanged) return false;
      refreshOpenInvoicePreview(applyCode);
      scheduleWork(false);
      return true;
    }
    const row = findRowByApplyCode(applyCode);
    if (row) {
      rowSig.delete(row);
      if (observedTableRoot) {
        const customerIdx = getHeaderIndexMap(observedTableRoot).get("开票客户");
        if (customerIdx !== undefined) {
          syncCustomerCellFromSnapshot(row, customerIdx, applyCode);
        }
      }
    }
    refreshOpenInvoicePreview(applyCode);
    scheduleWork(false);
    return true;
  }

  function readRowSnapshotPatch(value) {
    const patch = {};
    const sellerName =
      typeof value.contractCompanyName === "string" && value.contractCompanyName
        ? value.contractCompanyName
        : typeof value.contract_company_name === "string" && value.contract_company_name
          ? value.contract_company_name
          : "";
    if (sellerName) patch.seller = sellerName;
    for (const key of ROW_CUSTOMER_KEYS) {
      if (
        Object.prototype.hasOwnProperty.call(value, key) &&
        typeof value[key] === "string"
      ) {
        patch.customer = value[key];
        break;
      }
    }
    for (const key of ROW_TAX_KEYS) {
      if (!Object.prototype.hasOwnProperty.call(value, key)) continue;
      const raw = value[key];
      if (typeof raw === "string") {
        patch.taxNo = raw.trim();
        break;
      }
      if (typeof raw === "number" && Number.isFinite(raw)) {
        patch.taxNo = String(raw);
        break;
      }
    }
    for (const key of ROW_AMOUNT_KEYS) {
      if (!Object.prototype.hasOwnProperty.call(value, key)) continue;
      const amount = normalizeSnapshotAmount(value[key]);
      if (amount !== null) {
        patch.amount = amount;
        break;
      }
    }
    // 备注栏：详情接口带 remark、订单页列表行也带 remark —— 备注改了要能触发刷新 / 预览
    if (Object.prototype.hasOwnProperty.call(value, "remark")) {
      patch.remark = typeof value.remark === "string" ? value.remark : "";
    }
    return patch;
  }

  function recordSellerTruth(value, depth) {
    if (!value || typeof value !== "object" || depth > TRUTH_SCAN_DEPTH) return false;

    let changed = false;

    if (Array.isArray(value)) {
      for (const item of value) {
        if (recordSellerTruth(item, depth + 1)) changed = true;
      }
      return changed;
    }

    const code =
      typeof value.applyCode === "string" && value.applyCode
        ? value.applyCode
        : typeof value.apply_code === "string" && value.apply_code
          ? value.apply_code
          : "";
    const name =
      typeof value.contractCompanyName === "string" && value.contractCompanyName
        ? value.contractCompanyName
        : typeof value.contract_company_name === "string" && value.contract_company_name
          ? value.contract_company_name
          : "";

    if (code) {
      const patch = readRowSnapshotPatch(value);

      if (typeof name === "string" && name && sellerTruth.get(code) !== name) {
        sellerTruth.set(code, name);
        changed = true;
      }

      // 列表接口每行带「备注栏」文本 remark（详情接口没有；approveRemark 是审批备注，不是这个）
      let remarkPatch = null;
      if (Object.prototype.hasOwnProperty.call(value, "remark")) {
        remarkPatch = typeof value.remark === "string" ? value.remark : "";
      } else if (
        Object.prototype.hasOwnProperty.call(value, "invoiceApplyId") ||
        Object.prototype.hasOwnProperty.call(value, "invoice_apply_id") ||
        Object.prototype.hasOwnProperty.call(value, "statusName") ||
        Object.prototype.hasOwnProperty.call(value, "status_name")
      ) {
        // 列表行没有 remark 键 = 这张票的备注栏为空（避免改回空后还留着旧文本）
        remarkPatch = "";
      }
      if (remarkPatch !== null) {
        patch.remark = remarkPatch;
        if (invoiceRemarks.get(code) !== remarkPatch) {
          invoiceRemarks.set(code, remarkPatch);
          changed = true;
        }
      }

      // 详情响应自带 taxableList（本身就是最新明细）：只同步快照，不再反过来把明细判过期
      if (Array.isArray(value.taxableList)) {
        if (syncRowSnapshotFromDetail(code, patch)) changed = true;
      } else if (updateRowSnapshot(code, patch)) {
        changed = true;
      }
    }

    for (const key of Object.keys(value)) {
      const child = value[key];
      if (child && typeof child === "object" && recordSellerTruth(child, depth + 1)) {
        changed = true;
      }
    }

    return changed;
  }

  function readSellerTruthFromText(text) {
    if (!text || text.length < 10 || text.length > 2000000) return false;
    if (
      text.indexOf("contractCompanyName") === -1 &&
      text.indexOf("contract_company_name") === -1
    ) {
      return false;
    }

    try {
      return recordSellerTruth(JSON.parse(text), 0);
    } catch (error) {
      return false;
    }
  }

  function pickStringField(value, keys, depth) {
    if (!value || typeof value !== "object" || depth > 4) return "";

    for (const key of keys) {
      if (typeof value[key] === "string" && value[key]) return value[key];
    }

    for (const key of Object.keys(value)) {
      const child = value[key];
      if (child && typeof child === "object") {
        const hit = pickStringField(child, keys, depth + 1);
        if (hit) return hit;
      }
    }

    return "";
  }

  function parseJsonBody(bodyText) {
    if (!bodyText || typeof bodyText !== "string") return null;
    if (bodyText.length > 200000) return null;

    try {
      return JSON.parse(bodyText);
    } catch (error) {
      return null;
    }
  }

  // 写接口请求体里可能嵌套多层（明细数组等），把 applyCode / invoiceApplyCode 全翻出来
  function collectApplyCodesFromBody(bodyText) {
    const json = parseJsonBody(bodyText);
    if (!json) return [];
    const codes = [];
    const seen = new Set();
    const walk = (value, depth) => {
      if (
        !value ||
        typeof value !== "object" ||
        depth > 6 ||
        codes.length >= TRUTH_REFRESH_MAX_ROWS
      ) {
        return;
      }
      if (Array.isArray(value)) {
        value.forEach((item) => walk(item, depth + 1));
        return;
      }
      for (const key of ["applyCode", "invoiceApplyCode"]) {
        const raw = value[key];
        if (typeof raw === "string" && raw && !seen.has(raw)) {
          seen.add(raw);
          codes.push(raw);
        }
      }
      Object.keys(value).forEach((key) => {
        const child = value[key];
        if (child && typeof child === "object") walk(child, depth + 1);
      });
    };
    walk(json, 0);
    return codes;
  }

  /* 编辑保存（写接口）完成后：这些行的明细/备注/客户/金额都可能已经变了。
     明细必须丢掉缓存重拉（applyCode 没变、缓存不会自己过期）；行签名清掉让下一次渲染读新数据。
     拿不到申请单号时退回原来「补销方真值」的口径：刷可见的前几行。 */
  function markRowsForRefresh(codes) {
    const list = [...new Set((codes || []).filter(Boolean))].slice(
      0,
      TRUTH_REFRESH_MAX_ROWS
    );
    if (!list.length) return list;
    list.forEach((code) => {
      const row = findRowByApplyCode(code);
      if (row) rowSig.delete(row);
      invalidateDetailForRow(code);
    });
    scheduleWork(false);
    return list;
  }

  function handleInvoiceWriteCompleted(bodyText) {
    // 走统一明细队列重拉：拉回来时 absorbDetailData 会顺手校准销方真值，不用再发第二遍详情请求
    const codes = collectApplyCodesFromBody(bodyText);
    const targets = codes.length
      ? codes
      : getVisibleApplyCodes().slice(0, TRUTH_REFRESH_MAX_ROWS);
    if (targets.length) markRowsForRefresh(targets);
  }

  // 记住页面自己在用的 regionCode，主动补真值时照抄，避免猜
  function rememberRequestMeta(url, method, bodyText) {
    if (!String(url || "").includes("/invoice/")) return;

    const json = parseJsonBody(bodyText);
    if (!json) return;

    const regionCode = pickStringField(json, ["regionCode"], 0);
    if (regionCode && regionCode.length <= 8) soaRegionCode = regionCode;
  }

  // 写接口：非 GET，且不是那几个查询/统计端点
  function isInvoiceWriteRequest(url, method) {
    if (!url || !url.includes("/invoice/")) return false;
    if (String(method || "GET").toUpperCase() === "GET") return false;

    // 下载类端点也算读（否则自己取 pdfUrl 会被当成写接口，白补一轮销方公司真值）
    return !/\/(query|list|detail|page|statistics|total|count|type|goods|org|company|template|download)/i.test(
      url
    );
  }

  function getVisibleApplyCodes() {
    if (!observedTableRoot) return [];

    const statusIdx = getHeaderIndexMap(observedTableRoot).get("当前状态");
    if (statusIdx === undefined) return [];

    return getBodyRows(observedTableRoot)
      .map((tr) => getApplyCode(tr, statusIdx))
      .filter(Boolean);
  }

  // 只旁听，不改动任何请求 / 响应本身；另外写接口一完成就排队重拉受影响行的明细（顺带校准销方真值）。
  function installTruthHook() {
    if (truthHookInstalled) return;
    truthHookInstalled = true;

    /* ⚠️ 必须打在 unsafeWindow 上：本脚本现在带 @grant，跑在沙箱里，
       给沙箱的 window.fetch 赋值改不到页面真正用的那个 fetch，旁听会「静默」失效
       （后果：销方公司真值不纠正、明细缓存不落库，全都不报错）。
       没有沙箱时 unsafeWindow === window，两种情形都成立。 */
    const pageWindow = typeof unsafeWindow !== "undefined" ? unsafeWindow : window;
    const originalFetch = pageWindow.fetch;

    if (typeof originalFetch === "function") {
      pageWindow.fetch = function () {
        const result = originalFetch.apply(this, arguments);
        const options = arguments[1] || {};
        const url =
          typeof arguments[0] === "string"
            ? arguments[0]
            : arguments[0]?.url || "";
        const method = options.method || (arguments[0] && arguments[0].method) || "GET";
        const bodyText = typeof options.body === "string" ? options.body : "";

        rememberRequestMeta(url, method, bodyText);

        if (url.includes("/invoice/") && result && typeof result.then === "function") {
          result
            .then((response) => {
              if (isInvoiceWriteRequest(url, method)) {
                handleInvoiceWriteCompleted(bodyText);
              }

              response
                .clone()
                .text()
                .then((text) => {
                  if (readSellerTruthFromText(text)) scheduleWork(false);
                  // 页面自己点「详情」时也顺手把明细缓存下来
                  readDetailFromText(text);
                })
                .catch(() => {});
            })
            .catch(() => {});
        }

        return result;
      };
    }

    const originalOpen = XMLHttpRequest.prototype.open;
    const originalSend = XMLHttpRequest.prototype.send;

    XMLHttpRequest.prototype.open = function (method, url) {
      this.tmRequestUrl = url;
      this.tmRequestMethod = method;
      return originalOpen.apply(this, arguments);
    };

    XMLHttpRequest.prototype.send = function (body) {
      const url = String(this.tmRequestUrl || "");
      const method = this.tmRequestMethod || "GET";
      const bodyText = typeof body === "string" ? body : "";

      rememberRequestMeta(url, method, bodyText);

      if (url.includes("/invoice/")) {
        this.addEventListener("load", () => {
          try {
            if (isInvoiceWriteRequest(url, method)) {
              handleInvoiceWriteCompleted(bodyText);
            }

            if (readSellerTruthFromText(this.responseText)) scheduleWork(false);
            readDetailFromText(this.responseText);
          } catch (error) {}
        });
      }

      return originalSend.apply(this, arguments);
    };
  }

  // 这一行的申请单号：状态格里那个 div#applyCode-xxx
  function getApplyCode(tr, statusIdx) {
    if (statusIdx === undefined) return "";

    const holder = tr.children[statusIdx]?.querySelector('[id^="applyCode-"]');
    return holder ? holder.id.slice("applyCode-".length) : "";
  }

  /******************** 12) 启用/禁用 ********************/
  function enable() {
    if (enabled) return;
    enabled = true;

    customerWidthDelta = 0;
    lastPageKey = null;
    lastHeaderSignature = "";
    pendingForceStyle = false;

    installTruthHook();

    connectRootObserverIfNeeded();
    connectTableObserver();

    ensureUiButton();
    if (observedTableRoot) applyOrUpdateStyle();
    processRowsIncremental(observedTableRoot);

    // ⚠️ 量宽这里同步做一次，不能只放在 scheduleWork 的 rAF 里：
    // 标签页在后台时 requestAnimationFrame 不触发（实测：后台标签注入后
    // 列宽一直停在 80，就是卡在这一步）。
    if (
      observedTableRoot &&
      syncAmountColumnWidth(getHeaderIndexMap(observedTableRoot))
    ) {
      applyOrUpdateStyle();
    }

    scheduleWork(false);
  }

  function disable() {
    if (!enabled) return;
    enabled = false;

    disconnectTableObserver();
    disconnectRootObserver();
    removeStyle();
    removeUiButton();
    closeSettingsPanel();
    hideDetailPop();
    detailQueue = [];
    detailRequested.clear();
    detailFailStreak = 0;

    customerWidthDelta = 0;
    lastPageKey = null;
    lastHeaderSignature = "";
    pendingForceStyle = false;

    // 关掉后别把分组底色留在行上（样式表已移除，但行内变量还在，重开时会错乱）
    if (observedTableRoot) {
      getBodyRows(observedTableRoot).forEach((tr) => {
        tr.removeAttribute("data-tm-dup");
        tr.style.removeProperty("--tm-dup");
        tr.style.removeProperty("--tm-dup-line");
      });
      observedTableRoot
        .querySelectorAll("td[data-tm-dup-count]")
        .forEach((node) => node.removeAttribute("data-tm-dup-count"));
    }

    // 虚拟列「税号」是我们自己补的格子，关掉时要还原成站点的原样
    document
      .querySelectorAll("th[data-tm-taxhdr], td[data-tm-taxtd]")
      .forEach((node) => node.remove());
    document
      .querySelectorAll('[data-tm-taxsplit="1"]')
      .forEach((node) => node.removeAttribute("data-tm-taxsplit"));

    // 抬头核对小字也是脚本挂的，关掉时一并摘掉
    document
      .querySelectorAll(`.${TITLE_HINT_CLASS}`)
      .forEach((node) => node.remove());
    document
      .querySelectorAll(`[${TITLE_ALERT_ATTR}]`)
      .forEach((node) => node.removeAttribute(TITLE_ALERT_ATTR));
  }

  function routeCheck() {
    if (isTargetRoute()) enable();
    else disable();
  }

  window.addEventListener("hashchange", routeCheck, true);
  window.addEventListener("popstate", routeCheck, true);
  window.addEventListener("tm-soa-history-change", routeCheck, true);

  // pushState/replaceState 不会自动触发 hashchange，因此派发一个脚本内部事件。
  (function patchHistoryOnce() {
    const patchKey = "__tmSoaInvoiceHistoryPatched__";
    if (history[patchKey]) return;

    const wrap = (original) =>
      function () {
        const result = original.apply(this, arguments);
        queueMicrotask(() =>
          window.dispatchEvent(new Event("tm-soa-history-change"))
        );
        return result;
      };

    history.pushState = wrap(history.pushState);
    history.replaceState = wrap(history.replaceState);

    try {
      Object.defineProperty(history, patchKey, {
        value: true,
        configurable: false,
        enumerable: false,
      });
    } catch (error) {
      history[patchKey] = true;
    }
  })();

  routeCheck();
})();
