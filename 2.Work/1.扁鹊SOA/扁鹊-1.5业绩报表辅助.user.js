// ==UserScript==
// @name         扁鹊-1.5业绩报表辅助
// @namespace    https://tampermonkey.net/
// @version      1.3.1
// @description  SOA报表辅助工具：一次性查询、导出多个表格，用于处理业绩、个检、加项；另有结账统计模块（结账总金额 + 体检人数）。

// @match        https://checkup-soa3.health-100.cn/*
// @match        https://app-fly.health-100.cn/*
// @grant        GM_xmlhttpRequest
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_deleteValue
// @grant        unsafeWindow
// @connect      gateway-fly.health-100.cn
// @run-at       document-start

// @author       WanXin
// @publishGroup bianque
// @publishID    soa-baobiaodaochu
// @updateURL    https://scripts.wanxinxin.dpdns.org/bianque/soa-baobiaodaochu.user.js
// @downloadURL  https://scripts.wanxinxin.dpdns.org/bianque/soa-baobiaodaochu.user.js
// ==/UserScript==

/*
 * 扁鹊-1.5业绩报表辅助
 *
 * 功能说明：
 * - 面板顶部为模块切换：「报表导出」（默认）与「结账统计」两个模块。
 * - 报表导出当前支持：收入确认表、体检对账报表、客户加选项目报表。
 * - 报表可勾选批量查询，也可单独查询；勾选状态自动记忆，批量查询按顺序错开请求。
 * - 支持今天 / 本月 / 昨天 / 上月 / 本季度 / 本年 / 自定义日期区间；体检对账报表支持超 1080 天自动分段。
 * - 导出接口单独使用长超时；仍超时则自动把该时段对半拆分后继续导出，避免大数据量直接失败。
 * - 拆段导出的多个 xlsx 会在浏览器内合并成一份再下载（合并失败自动退回逐片下载，不丢数据）。
 * - 查询结果分别展示、独立导出；客户加选项目报表为异步生成，支持 15 秒检测、重新获取与查看下载中心状态。
 * - 支持 Fly 授权自动获取、失效刷新、网络重试，可与对账报表同时使用。
 * - 结账统计模块：固定统计「当天」与「本月」，只查 X1（宝龙）与 X7（玫瑰园）两院；
 *   金额取「结账付款统计表」的结账总金额（findCheckoutPaymentListSum-finance），
 *   人数取「客户体检状况一览表」的查询总条数（queryCustomerCheckStateList）；
 *   1.3.0 起每张卡片带两院汇总行、金额附万元换算，底部可一键复制微信群文案；
 *   1.3.1 起复制文本按微信群汇报格式（日期收入 / 两院 / 当日合计 / 当月累计），查询时按钮带进度。
 */

(() => {
  "use strict";

  // ============================================================
  // 1. 基础配置
  // ============================================================


  const HOST_SOA =
    "checkup-soa3.health-100.cn";

  const HOST_FLY =
    "app-fly.health-100.cn";

  const FLY_REPORT_URL =
    "https://app-fly.health-100.cn/autoapp-sheet-from/finance/srqrb?menuCode=1582200567533940737";

  const ADD_ITEMS_DOWNLOAD_CENTER_URL =
    "https://app-fly.health-100.cn/autoapp-sheet-from/downloadcenter/statement-download-list?exportName=%E5%AE%A2%E6%88%B7%E5%8A%A0%E9%80%89%E9%A1%B9%E7%9B%AE%E6%8A%A5%E8%A1%A8";

  const API = {
    INCOME_QUERY:
      "https://gateway-fly.health-100.cn/api/sso/autoapp-sheet-serve/api/v1/soa/financeCheckupOrderDailyQuery?pageIndex=1&pageSize=300",

    INCOME_EXPORT:
      "https://gateway-fly.health-100.cn/api/sso/autoapp-sheet-serve/api/v1/soa/exportFinanceCheckupOrderDaily",

    RECON_QUERY:
      "https://gateway-fly.health-100.cn/api/sso/autoapp-sheet-serve/api/v1/soa/soaHcCheckupOrderDailyQuery?pageIndex=1&pageSize=10",

    RECON_EXPORT:
      "https://gateway-fly.health-100.cn/api/sso/autoapp-sheet-serve/api/v1/soa/exportSoaHcCheckupOrderDaily",

    ADD_ITEMS_QUERY:
      "https://gateway-fly.health-100.cn/api/sso/autoapp-sheet-serve/api/v1/checkuporder/queryAddItems?pageIndex=1&pageSize=10",

    ADD_ITEMS_ASYNC_EXPORT:
      "https://gateway-fly.health-100.cn/api/sso/autoapp-sheet-serve/api/v1/biAdb/asynchronousExportAddItems",

    DOWNLOAD_LIST:
      "https://gateway-fly.health-100.cn/api/sso/autoapp-sheet-serve/api/v1/downloadCenter/queryDownloadList?pageIndex=1&pageSize=10",

    // 结账付款统计表：只取汇总（结账总金额 = data.totalAmount）
    CHECKOUT_SUM:
      "https://gateway-fly.health-100.cn/api/sso/autoapp-sheet-serve/api/v1/checkuporder/findCheckoutPaymentListSum-finance",

    // 客户体检状况一览表：只取总条数（人数 = data.total）
    CHECK_STATE_LIST:
      "https://gateway-fly.health-100.cn/api/sso/autoapp-sheet-serve/api/v1/checkuporder/queryCustomerCheckStateList?pageIndex=1&pageSize=10"
  };

  /*
   * 结账统计固定只查这两家分院（红领巾 2026-12-28 指定），FC 长垣不查。
   */
  const LEDGER_BRANCHES = [
    {
      code: "X1",
      name: "新乡宝龙分院",
      shortName: "宝龙",
      copyName: "宝龙店"
    },
    {
      code: "X7",
      name: "新乡玫瑰园分院",
      shortName: "玫瑰园",
      copyName: "玫瑰园"
    }
  ];

  const LEDGER_PERIODS = [
    {
      key: "today",
      label: "当天"
    },
    {
      key: "month",
      label: "本月"
    }
  ];

  const REPORT = {
    appCode:
      "autoapp-sheet-from"
  };

  const REPORT_MODULES = {
    income: {
      name: "收入确认表",
      shortName: "收入确认表"
    },
    recon: {
      name: "体检对账报表",
      shortName: "体检对账"
    },
    addItems: {
      name: "客户加选项目报表",
      shortName: "客户加选"
    }
  };

  const FIXED_LOOKBACK_DAYS =
    1080;

  const MAX_QUERY_SEGMENTS =
    20;

  const REPORT_SEGMENT_GAP_MS =
    150;

  // 不同报表之间的批量查询错峰间隔。
  const REPORT_QUERY_GAP_MS =
    1200;

  const REPORT_ORDER = [
    "income",
    "recon",
    "addItems"
  ];

  const ADD_ITEMS_WAIT_MS =
    15000;

  const ADD_ITEMS_POLL_INTERVAL_MS =
    1500;

  /*
   * 授权流程仍沿用对账报表v1.9的成熟逻辑，
   * 但本脚本使用独立Key和独立网络包装标记。
   *
   * 原因：
   * Tampermonkey的GM存储按用户脚本隔离，但unsafeWindow上的fetch/XHR包装标记是页面共享的。
   * 如果两个脚本使用同一个 __soaFlyTokenWrapped 标记，后执行的脚本会误判为“已安装捕获器”，
   * 从而拿不到属于自己的Token缓存。
   */
  const TOKEN_KEY =
    "__hlj_fly_report_token_v030";

  const TOKEN_TIME_KEY =
    "__hlj_fly_report_token_time_v030";

  const TOKEN_CAPTURE_REQUEST_KEY =
    "__hlj_fly_report_capture_request_v030";

  const FETCH_WRAP_MARKER =
    "__hljFlyReportFetchWrappedV030";

  const XHR_WRAP_MARKER =
    "__hljFlyReportXhrWrappedV030";

  const TOKEN_WAIT_TIMEOUT =
    60000;

  const REQUEST_MAX_ATTEMPTS =
    3;

  /*
   * 查询接口只返回轻量 JSON，30 秒足够。
   * 导出接口是后端现场生成整份 xlsx：3 万行左右（如 90 天对账）在服务端就要几十秒，
   * 沿用 30 秒必然 ontimeout，所以导出单独给长超时。
   */
  const REQUEST_TIMEOUT_MS =
    30000;

  const EXPORT_TIMEOUT_MS =
    300000;

  /*
   * 长超时仍失败时的兜底：把该时段对半拆开逐段导出。
   * 单次导出最多拆出 16 小段，防止极端情况下无限翻倍。
   */
  const EXPORT_SPLIT_MAX_PARTS =
    16;

  const PANEL_ID =
    "__fly_income_report_panel_v020";

  const PANEL_POSITION_KEY =
    "__fly_income_report_panel_position_v023";

  const PRESET_RANGE_KEY =
    "__fly_income_report_preset_range_v024";

  const REPORT_SELECTION_KEY =
    "__bianque_report_selected_v110";

  const GLOBAL_SWITCH_ID =
    "__hlj_fly_report_global_switch_v023";

  const GLOBAL_SWITCH_STYLE_ID =
    "__hlj_fly_report_global_switch_style_v113";

  const GLOBAL_SWITCH_SLOT_ID =
    "__hlj_fly_report_switch_slot_v113";

  const TOP_TOOL_GROUP_ID =
    "__hlj_soa_top_tool_group_v1";

  let panelVisible =
    false;

  let globalSwitchPlacementTask =
    null;

  let globalSwitchPlacementGeneration =
    0;

  let globalSwitchObserver =
    null;

  let globalSwitchRouteKey =
    "";

  // ============================================================
  // 2. 通用工具
  // ============================================================

  function cleanText(value) {
    return String(
      value ?? ""
    ).trim();
  }

  function escapeHtmlText(value) {
    return String(
      value ?? ""
    )
      .replace(
        /&/g,
        "&amp;"
      )
      .replace(
        /</g,
        "&lt;"
      )
      .replace(
        />/g,
        "&gt;"
      )
      .replace(
        /"/g,
        "&quot;"
      )
      .replace(
        /'/g,
        "&#39;"
      );
  }

  function sleep(ms) {
    return new Promise(
      resolve =>
        setTimeout(
          resolve,
          ms
        )
    );
  }

  function pad2(value) {
    return String(
      value
    ).padStart(
      2,
      "0"
    );
  }

  function formatLocalDate(date) {
    return (
      `${date.getFullYear()}-${pad2(
        date.getMonth() + 1
      )}-${pad2(
        date.getDate()
      )}`
    );
  }

  function getChinaToday() {
    const parts =
      new Intl.DateTimeFormat(
        "en-CA",
        {
          timeZone:
            "Asia/Shanghai",
          year:
            "numeric",
          month:
            "2-digit",
          day:
            "2-digit"
        }
      ).formatToParts(
        new Date()
      );

    const map = {};

    parts.forEach(
      part => {
        map[
          part.type
        ] =
          part.value;
      }
    );

    return (
      `${map.year}-${map.month}-${map.day}`
    );
  }

  function getChinaMonthStart() {
    const today =
      getChinaToday();

    return (
      `${today.slice(
        0,
        8
      )}01`
    );
  }

  function getChinaQuarterStart() {
    const today =
      getChinaToday();

    const [
      year,
      month
    ] =
      today
        .split("-")
        .map(Number);

    const quarterStartMonth =
      Math.floor(
        (month - 1) / 3
      ) * 3 + 1;

    return (
      `${year}-${pad2(
        quarterStartMonth
      )}-01`
    );
  }

  function getChinaYearStart() {
    return (
      `${getChinaToday().slice(
        0,
        4
      )}-01-01`
    );
  }

  function getChinaMonthEnd() {
    const [
      year,
      month
    ] =
      getChinaToday()
        .split("-")
        .map(Number);

    // 下个月第 0 天 = 本月最后一天。
    const lastDay =
      new Date(
        year,
        month,
        0
      ).getDate();

    return (
      `${year}-${pad2(
        month
      )}-${pad2(
        lastDay
      )}`
    );
  }

  function getChinaLastMonthRange() {
    const [
      year,
      month
    ] =
      getChinaToday()
        .split("-")
        .map(Number);

    const prevMonth =
      month === 1
        ? 12
        : month - 1;

    const prevYear =
      month === 1
        ? year - 1
        : year;

    const lastDay =
      new Date(
        prevYear,
        prevMonth,
        0
      ).getDate();

    return {
      startDate:
        `${prevYear}-${pad2(
          prevMonth
        )}-01`,

      endDate:
        `${prevYear}-${pad2(
          prevMonth
        )}-${pad2(
          lastDay
        )}`
    };
  }

  function getChinaYesterday() {
    const [
      year,
      month,
      day
    ] =
      getChinaToday()
        .split("-")
        .map(Number);

    const date =
      new Date(
        year,
        month - 1,
        day
      );

    date.setDate(
      date.getDate() - 1
    );

    return formatLocalDate(
      date
    );
  }

  function parseFlexibleDate(input) {
    const raw =
      cleanText(
        input
      );

    if (!raw) {
      return "";
    }

    let year;
    let month;
    let day;

    const digitsOnly =
      raw.replace(
        /\D/g,
        ""
      );

    if (
      /^\d{8}$/.test(
        digitsOnly
      )
    ) {
      year =
        Number(
          digitsOnly.slice(
            0,
            4
          )
        );

      month =
        Number(
          digitsOnly.slice(
            4,
            6
          )
        );

      day =
        Number(
          digitsOnly.slice(
            6,
            8
          )
        );
    } else {
      const parts =
        raw
          .split(
            /\D+/
          )
          .filter(
            Boolean
          );

      if (
        parts.length !== 3
      ) {
        return "";
      }

      year =
        Number(
          parts[0]
        );

      month =
        Number(
          parts[1]
        );

      day =
        Number(
          parts[2]
        );
    }

    if (
      !Number.isInteger(
        year
      ) ||
      !Number.isInteger(
        month
      ) ||
      !Number.isInteger(
        day
      ) ||
      year < 2000 ||
      year > 2100 ||
      month < 1 ||
      month > 12 ||
      day < 1 ||
      day > 31
    ) {
      return "";
    }

    const date =
      new Date(
        year,
        month - 1,
        day
      );

    if (
      date.getFullYear() !==
        year ||
      date.getMonth() !==
        month - 1 ||
      date.getDate() !==
        day
    ) {
      return "";
    }

    return formatLocalDate(
      date
    );
  }

  function dateToUtcDayNumber(
    dateText
  ) {
    const normalized =
      parseFlexibleDate(
        dateText
      );

    if (!normalized) {
      return NaN;
    }

    const [
      year,
      month,
      day
    ] =
      normalized
        .split(
          "-"
        )
        .map(
          Number
        );

    return Math.floor(
      Date.UTC(
        year,
        month - 1,
        day
      ) /
      86400000
    );
  }

  function diffDays(
    startDate,
    endDate
  ) {
    return (
      dateToUtcDayNumber(
        endDate
      ) -
      dateToUtcDayNumber(
        startDate
      )
    );
  }

  function chinaDateToIso(
    dateText,
    endOfDay =
      false
  ) {
    const date =
      parseFlexibleDate(
        dateText
      );

    if (!date) {
      throw new Error(
        `日期格式无效：${dateText}`
      );
    }

    const time =
      endOfDay
        ? "23:59:59"
        : "00:00:00";

    return new Date(
      `${date}T${time}+08:00`
    ).toISOString();
  }

  /*
   * 客户体检状况一览表的结束时间是 23:59:59.999（页面默认口径），
   * 单独给一个精确到毫秒的版本，避免自己拼字符串出错。
   */
  function chinaDateToIsoEndMs(
    dateText
  ) {
    const date =
      parseFlexibleDate(
        dateText
      );

    if (!date) {
      throw new Error(
        `日期格式无效：${dateText}`
      );
    }

    return new Date(
      `${date}T23:59:59.999+08:00`
    ).toISOString();
  }

  // ============================================================
  // 3. Fly Token授权模块
  //    完整沿用对账报表v1.9的已验证逻辑
  // ============================================================

  function decodeJwtPayload(token) {
    try {
      const parts =
        cleanText(
          token
        ).split(".");

      if (
        parts.length !== 3
      ) {
        return null;
      }

      let base64 =
        parts[1]
          .replace(
            /-/g,
            "+"
          )
          .replace(
            /_/g,
            "/"
          );

      while (
        base64.length % 4
      ) {
        base64 += "=";
      }

      return JSON.parse(
        decodeURIComponent(
          Array.from(
            atob(
              base64
            )
          )
            .map(
              char =>
                "%" +
                char
                  .charCodeAt(0)
                  .toString(16)
                  .padStart(
                    2,
                    "0"
                  )
            )
            .join("")
        )
      );
    } catch {
      return null;
    }
  }

  function normalizeToken(value) {
    const text =
      cleanText(
        value
      );

    if (!text) {
      return "";
    }

    const bearerMatch =
      text.match(
        /^Bearer\s+(.+)$/i
      );

    return bearerMatch
      ? cleanText(
          bearerMatch[1]
        )
      : text;
  }

  function isValidFlyToken(
    token,
    reserveMs =
      30000
  ) {
    const normalized =
      normalizeToken(
        token
      );

    const payload =
      decodeJwtPayload(
        normalized
      );

    if (!payload) {
      return false;
    }

    const exp =
      Number(
        payload.exp
      );

    if (
      !Number.isFinite(
        exp
      ) ||
      exp * 1000 <=
        Date.now() +
          reserveMs
    ) {
      return false;
    }

    return true;
  }

  function storeFlyToken(value) {
    const token =
      normalizeToken(
        value
      );

    if (
      !isValidFlyToken(
        token
      )
    ) {
      return false;
    }

    GM_setValue(
      TOKEN_KEY,
      token
    );

    GM_setValue(
      TOKEN_TIME_KEY,
      Date.now()
    );

    const captureRequest =
      GM_getValue(
        TOKEN_CAPTURE_REQUEST_KEY,
        null
      );

    if (
      captureRequest
    ) {
      /*
       * Token可能由Fly顶层页面捕获，也可能由内部frame捕获。
       * 先清除捕获请求标记，让原页面能够立即读到缓存Token并继续。
       * 再尽量关闭由本工具打开的Fly辅助标签页。
       */
      GM_deleteValue(
        TOKEN_CAPTURE_REQUEST_KEY
      );

      setTimeout(
        () => {
          try {
            const topWindow =
              window.top ||
              window;

            if (
              topWindow.opener
            ) {
              topWindow.close();
              return;
            }
          } catch (_) {}

          try {
            if (
              window.opener
            ) {
              window.close();
            }
          } catch (_) {}
        },
        1000
      );
    }

    return true;
  }

  function getCachedFlyToken() {
    const token =
      cleanText(
        GM_getValue(
          TOKEN_KEY,
          ""
        )
      );

    return isValidFlyToken(
      token
    )
      ? token
      : "";
  }

  function extractJwtCandidates(text) {
    return (
      cleanText(
        text
      ).match(
        /[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g
      ) ||
      []
    );
  }

  function scanFlyStorageForToken() {
    const storages = [
      localStorage,
      sessionStorage
    ];

    for (
      const storage
      of storages
    ) {
      for (
        let index = 0;
        index <
          storage.length;
        index += 1
      ) {
        const key =
          storage.key(
            index
          );

        if (!key) {
          continue;
        }

        const candidates =
          extractJwtCandidates(
            storage.getItem(
              key
            )
          );

        for (
          const candidate
          of candidates
        ) {
          if (
            storeFlyToken(
              candidate
            )
          ) {
            return true;
          }
        }
      }
    }

    return false;
  }

  function inspectAuthorizationHeaders(headers) {
    if (!headers) {
      return false;
    }

    try {
      if (
        typeof headers.forEach ===
        "function"
      ) {
        let captured =
          false;

        headers.forEach(
          (
            value,
            key
          ) => {
            if (
              cleanText(
                key
              ).toLowerCase() ===
                "authorization" &&
              storeFlyToken(
                value
              )
            ) {
              captured =
                true;
            }
          }
        );

        return captured;
      }

      if (
        Array.isArray(
          headers
        )
      ) {
        for (
          const pair
          of headers
        ) {
          if (
            Array.isArray(
              pair
            ) &&
            cleanText(
              pair[0]
            ).toLowerCase() ===
              "authorization" &&
            storeFlyToken(
              pair[1]
            )
          ) {
            return true;
          }
        }
      }

      if (
        typeof headers ===
        "object"
      ) {
        for (
          const [
            key,
            value
          ]
          of Object.entries(
            headers
          )
        ) {
          if (
            cleanText(
              key
            ).toLowerCase() ===
              "authorization" &&
            storeFlyToken(
              value
            )
          ) {
            return true;
          }
        }
      }
    } catch (_) {}

    return false;
  }

  function installFlyTokenCapture() {
    // 先扫描Fly页面自身的localStorage/sessionStorage。
    scanFlyStorageForToken();

    const root =
      typeof unsafeWindow !==
        "undefined"
        ? unsafeWindow
        : window;

    // 捕获fetch请求头中的Authorization。
    try {
      const originalFetch =
        root.fetch;

      if (
        typeof originalFetch ===
          "function" &&
        !originalFetch[
          FETCH_WRAP_MARKER
        ]
      ) {
        const wrappedFetch =
          function (
            input,
            init
          ) {
            try {
              inspectAuthorizationHeaders(
                init?.headers
              );

              inspectAuthorizationHeaders(
                input?.headers
              );
            } catch (_) {}

            return originalFetch.apply(
              this,
              arguments
            );
          };

        Object.defineProperty(
          wrappedFetch,
          FETCH_WRAP_MARKER,
          {
            value:
              true
          }
        );

        root.fetch =
          wrappedFetch;
      }
    } catch (_) {}

    // 捕获XHR请求头中的Authorization。
    try {
      const xhrProto =
        root.XMLHttpRequest
          ?.prototype;

      const originalSetHeader =
        xhrProto
          ?.setRequestHeader;

      if (
        originalSetHeader &&
        !originalSetHeader[
          XHR_WRAP_MARKER
        ]
      ) {
        const wrappedSetHeader =
          function (
            name,
            value
          ) {
            try {
              if (
                cleanText(
                  name
                ).toLowerCase() ===
                  "authorization"
              ) {
                storeFlyToken(
                  value
                );
              }
            } catch (_) {}

            return originalSetHeader.apply(
              this,
              arguments
            );
          };

        Object.defineProperty(
          wrappedSetHeader,
          XHR_WRAP_MARKER,
          {
            value:
              true
          }
        );

        xhrProto.setRequestHeader =
          wrappedSetHeader;
      }
    } catch (_) {}

    // Fly页面可能稍后才把Token写入Storage，持续扫描60秒。
    let attempts =
      0;

    const timer =
      setInterval(
        () => {
          attempts += 1;

          scanFlyStorageForToken();

          if (
            attempts >= 120
          ) {
            clearInterval(
              timer
            );
          }
        },
        500
      );
  }

  async function ensureFlyToken(
    forceRefresh =
      false,
    setStatus =
      () => {}
  ) {
    if (!forceRefresh) {
      const cached =
        getCachedFlyToken();

      if (cached) {
        return cached;
      }
    }

    GM_deleteValue(
      TOKEN_KEY
    );

    GM_deleteValue(
      TOKEN_TIME_KEY
    );

    GM_setValue(
      TOKEN_CAPTURE_REQUEST_KEY,
      {
        createdAt:
          Date.now()
      }
    );

    setStatus(
      "需要刷新Fly授权，正在打开一次Fly报表页..."
    );

    /*
     * ensureFlyToken由用户点击“查询/导出”触发。
     * 在首次await之前直接window.open，尽量避免被浏览器拦截。
     */
    const helper =
      window.open(
        FLY_REPORT_URL,
        "_blank"
      );

    if (!helper) {
      GM_deleteValue(
        TOKEN_CAPTURE_REQUEST_KEY
      );

      throw new Error(
        "浏览器阻止了Fly授权标签页，请允许当前网站打开弹出窗口后重试"
      );
    }

    const started =
      Date.now();

    while (
      Date.now() -
        started <
      TOKEN_WAIT_TIMEOUT
    ) {
      await sleep(
        500
      );

      const token =
        getCachedFlyToken();

      if (token) {
        setStatus(
          "✓ Fly授权已刷新，继续执行请求..."
        );

        return token;
      }
    }

    GM_deleteValue(
      TOKEN_CAPTURE_REQUEST_KEY
    );

    throw new Error(
      "60秒内未获取到Fly授权，请确认新标签页已正常登录并成功打开Fly报表页"
    );
  }

  /*
   * 与对账报表v1.9保持一致：
   * Fly站点只负责捕获并缓存Token，不继续执行后面的业务UI。
   *
   * 这里不能使用 @noframes。
   * Fly报表应用内部如果通过frame承载实际请求，Token捕获脚本也必须能在frame中运行。
   */
  if (
    location.hostname ===
    HOST_FLY
  ) {
    installFlyTokenCapture();
    return;
  }

  /*
   * 门户/SOA只在顶层窗口创建全局入口和业务面板，
   * 避免页面内部iframe重复显示。
   */
  if (
    window.top !==
    window.self
  ) {
    return;
  }

  // ============================================================
  // 4. Fly请求与重试
  // ============================================================

  function gmRequestOnce({
    url,
    token,
    body,
    responseType =
      "json",
    timeoutMs =
      REQUEST_TIMEOUT_MS
  }) {
    return new Promise(
      (
        resolve,
        reject
      ) => {
        GM_xmlhttpRequest({
          method:
            "POST",

          url,

          headers: {
            Accept:
              "application/json, text/plain, */*",

            "Content-Type":
              "application/json;charset=UTF-8",

            Authorization:
              `Bearer ${token}`,

            locale:
              "en-US",

            "x-fly-app-code":
              REPORT.appCode,

            Origin:
              "https://app-fly.health-100.cn",

            Referer:
              "https://app-fly.health-100.cn/"
          },

          data:
            JSON.stringify(
              body
            ),

          responseType,

          anonymous:
            false,

          timeout:
            timeoutMs,

          onload:
            resolve,

          onerror:
            error => {
              const err =
                new Error(
                  error?.error ||
                  "Fly接口网络请求失败"
                );

              err.networkError =
                true;

              reject(
                err
              );
            },

          ontimeout:
            () => {
              const err =
                new Error(
                  `Fly接口请求超时（${Math.round(
                    timeoutMs /
                      1000
                  )}秒）`
                );

              err.networkError =
                true;

              /*
               * timedOut 单独标记：导出请求靠它判断“后端还没生成完，换个更小的区间再来”，
               * 而不是当成普通网络抖动原样重试。
               */
              err.timedOut =
                true;

              reject(
                err
              );
            }
        });
      }
    );
  }

  function shouldRetryStatus(status) {
    return (
      status === 0 ||
      status === 408 ||
      status === 425 ||
      status === 429 ||
      (
        status >= 500 &&
        status <= 599
      )
    );
  }

  async function gmRequestWithRetry({
    url,
    token,
    body,
    responseType =
      "json",
    timeoutMs =
      REQUEST_TIMEOUT_MS,
    retryOnTimeout =
      true,
    onRetry =
      () => {}
  }) {
    let lastError =
      null;

    for (
      let attempt = 1;
      attempt <=
        REQUEST_MAX_ATTEMPTS;
      attempt += 1
    ) {
      try {
        const response =
          await gmRequestOnce({
            url,
            token,
            body,
            responseType,
            timeoutMs
          });

        /*
         * 504 是网关等后端等超时；导出场景重试只会再等一轮，
         * 直接把它交给上层拆分区间处理。
         */
        const gatewayTimedOut =
          response.status ===
            504 &&
          !retryOnTimeout;

        if (
          shouldRetryStatus(
            response.status
          ) &&
          !gatewayTimedOut &&
          attempt <
            REQUEST_MAX_ATTEMPTS
        ) {
          onRetry(
            attempt,
            `HTTP ${response.status}`
          );

          await sleep(
            attempt === 1
              ? 800
              : 1800
          );

          continue;
        }

        return response;
      } catch (error) {
        lastError =
          error;

        if (
          error?.timedOut &&
          !retryOnTimeout
        ) {
          throw error;
        }

        if (
          attempt >=
            REQUEST_MAX_ATTEMPTS
        ) {
          throw error;
        }

        onRetry(
          attempt,
          error?.message ||
          "网络错误"
        );

        await sleep(
          attempt === 1
            ? 800
            : 1800
        );
      }
    }

    throw (
      lastError ||
      new Error(
        "请求失败"
      )
    );
  }

  function responseLooksAuthRelated(response) {
    if (
      response.status ===
        401 ||
      response.status ===
        403
    ) {
      return true;
    }

    if (
      response.status !==
        400
    ) {
      return false;
    }

    const text =
      cleanText(
        response.responseText
      );

    return (
      /authorization|bearer|token|unauthorized|forbidden|login|keycloak|鉴权|认证|登录/i.test(
        text
      )
    );
  }

  function responseTextPreview(
    response,
    maxLength =
      300
  ) {
    const text =
      cleanText(
        response?.responseText
      );

    if (!text) {
      return "";
    }

    return text.length >
      maxLength
      ? `${text.slice(
          0,
          maxLength
        )}...`
      : text;
  }

  async function requestJson(
    url,
    token,
    body,
    onRetry
  ) {
    const response =
      await gmRequestWithRetry({
        url,
        token,
        body,
        responseType:
          "json",
        onRetry
      });

    if (
      responseLooksAuthRelated(
        response
      )
    ) {
      const error =
        new Error(
          `Fly授权失效：HTTP ${response.status}`
        );

      error.authExpired =
        true;

      throw error;
    }

    if (
      response.status <
        200 ||
      response.status >=
        300
    ) {
      const detail =
        responseTextPreview(
          response
        );

      throw new Error(
        detail
          ? `接口请求失败：HTTP ${response.status} · ${detail}`
          : `接口请求失败：HTTP ${response.status}`
      );
    }

    let payload =
      response.response;

    if (
      !payload &&
      response.responseText
    ) {
      try {
        payload =
          JSON.parse(
            response.responseText
          );
      } catch (_) {}
    }

    if (!payload) {
      throw new Error(
        "接口未返回有效JSON"
      );
    }

    return payload;
  }

  function parseResponseHeaders(rawHeaders) {
    const map = {};

    cleanText(
      rawHeaders
    )
      .split(
        /\r?\n/
      )
      .forEach(
        line => {
          const index =
            line.indexOf(
              ":"
            );

          if (
            index <= 0
          ) {
            return;
          }

          map[
            line
              .slice(
                0,
                index
              )
              .trim()
              .toLowerCase()
          ] =
            line
              .slice(
                index + 1
              )
              .trim();
        }
      );

    return map;
  }

  function createRetryHandler(
    setStatus
  ) {
    return (
      attempt,
      reason
    ) => {
      setStatus(
        `请求异常：${reason}，正在第 ${attempt + 1} 次尝试...`
      );
    };
  }

  async function withFlyTokenRetry(
    task,
    setStatus
  ) {
    let token =
      await ensureFlyToken(
        false,
        setStatus
      );

    try {
      return await task(
        token
      );
    } catch (error) {
      if (
        !error?.authExpired
      ) {
        throw error;
      }

      setStatus(
        "Fly授权已失效，正在刷新授权并自动重试..."
      );

      token =
        await ensureFlyToken(
          true,
          setStatus
        );

      return await task(
        token
      );
    }
  }

  // ============================================================
  // 5. 多报表业务逻辑
  // ============================================================

  function addDays(
    dateText,
    deltaDays
  ) {
    const normalized =
      parseFlexibleDate(
        dateText
      );

    if (!normalized) {
      return "";
    }

    const [
      year,
      month,
      day
    ] =
      normalized
        .split("-")
        .map(Number);

    const date =
      new Date(
        year,
        month - 1,
        day
      );

    date.setDate(
      date.getDate() +
      deltaDays
    );

    return formatLocalDate(
      date
    );
  }

  function splitDateRange(
    startDate,
    endDate
  ) {
    const start =
      parseFlexibleDate(
        startDate
      );

    const end =
      parseFlexibleDate(
        endDate
      );

    if (
      !start ||
      !end
    ) {
      throw new Error(
        "开始日期或结束日期格式无效"
      );
    }

    if (
      diffDays(
        start,
        end
      ) < 0
    ) {
      throw new Error(
        "开始日期不能晚于结束日期"
      );
    }

    const periods = [];
    let cursor = start;

    while (
      diffDays(
        cursor,
        end
      ) >= 0
    ) {
      const candidateEnd =
        addDays(
          cursor,
          FIXED_LOOKBACK_DAYS
        );

      const periodEnd =
        diffDays(
          candidateEnd,
          end
        ) >= 0
          ? candidateEnd
          : end;

      periods.push({
        startDate:
          cursor,
        endDate:
          periodEnd
      });

      if (
        periodEnd === end
      ) {
        break;
      }

      cursor =
        addDays(
          periodEnd,
          1
        );

      if (
        periods.length >=
        MAX_QUERY_SEGMENTS
      ) {
        throw new Error(
          `日期范围过大，最多自动拆分 ${MAX_QUERY_SEGMENTS} 个时段`
        );
      }
    }

    return periods;
  }

  function getTokenUserInfo(
    token
  ) {
    const payload =
      decodeJwtPayload(
        token
      );

    if (!payload) {
      const error =
        new Error(
          "Fly Token解析失败"
        );

      error.authExpired =
        true;

      throw error;
    }

    const userName =
      cleanText(
        payload.name
      );

    const uid =
      cleanText(
        payload.uid
      );

    if (
      !userName ||
      !uid
    ) {
      throw new Error(
        "Fly Token中未读取到userName或uid"
      );
    }

    return {
      userName,
      uid
    };
  }

  function validateDateRange(
    startDate,
    endDate
  ) {
    const normalizedStart =
      parseFlexibleDate(
        startDate
      );

    const normalizedEnd =
      parseFlexibleDate(
        endDate
      );

    if (
      !normalizedStart ||
      !normalizedEnd
    ) {
      throw new Error(
        "开始日期或结束日期格式无效"
      );
    }

    if (
      diffDays(
        normalizedStart,
        normalizedEnd
      ) < 0
    ) {
      throw new Error(
        "开始日期不能晚于结束日期"
      );
    }

    return {
      startDate:
        normalizedStart,
      endDate:
        normalizedEnd
    };
  }

  function validateApiSuccess(
    payload,
    actionName =
      "接口请求"
  ) {
    const statusCode =
      Number(
        payload?.statusCode
      );

    if (
      statusCode !== 200
    ) {
      throw new Error(
        cleanText(
          payload?.message
        ) ||
        `${actionName}返回异常：statusCode=${cleanText(
          payload?.statusCode
        ) || "未知"}`
      );
    }

    return payload;
  }

  function getPayloadTotal(
    payload
  ) {
    validateApiSuccess(
      payload,
      "查询接口"
    );

    const total =
      Number(
        payload?.data?.total
      );

    return Number.isFinite(
      total
    )
      ? total
      : 0;
  }

  function sanitizeFilenamePart(value) {
    return cleanText(
      value
    )
      .replace(
        /[\\/:*?"<>|]+/g,
        "_"
      )
      .replace(
        /\s+/g,
        ""
      );
  }

  function getRangeFilename(
    reportName,
    startDate,
    endDate
  ) {
    const start =
      parseFlexibleDate(
        startDate
      ).replace(
        /-/g,
        ""
      );

    const end =
      parseFlexibleDate(
        endDate
      ).replace(
        /-/g,
        ""
      );

    return sanitizeFilenamePart(
      `${reportName}_${start}-${end}.xlsx`
    );
  }

  /*
   * 只把导出文件本体取回内存，不触发下载。
   * 拆段导出要先把各片留着合并成一份，所以把「请求」与「落盘」拆成两步。
   */
  async function requestArrayBufferReport(
    token,
    url,
    body,
    {
      onRetry,
      timeoutMs =
        EXPORT_TIMEOUT_MS,
      retryOnTimeout =
        false
    }
  ) {
    const response =
      await gmRequestWithRetry({
        url,
        token,
        body,
        responseType:
          "arraybuffer",
        timeoutMs,
        retryOnTimeout,
        onRetry
      });

    if (
      responseLooksAuthRelated(
        response
      )
    ) {
      const error =
        new Error(
          `Fly授权失效：HTTP ${response.status}`
        );

      error.authExpired =
        true;

      throw error;
    }

    if (
      response.status < 200 ||
      response.status >= 300
    ) {
      const detail =
        responseTextPreview(
          response
        );

      const error =
        new Error(
          detail
            ? `导出失败：HTTP ${response.status} · ${detail}`
            : `导出失败：HTTP ${response.status}`
        );

      /*
       * 网关侧 502/503/504 同样是“后端没在时限内出结果”，
       * 标记后走与客户端超时相同的拆分兜底。
       */
      if (
        response.status ===
          502 ||
        response.status ===
          503 ||
        response.status ===
          504
      ) {
        error.serverTimeout =
          true;
      }

      throw error;
    }

    const headers =
      parseResponseHeaders(
        response.responseHeaders
      );

    const contentType =
      headers[
        "content-type"
      ] ||
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

    const buffer =
      response.response;

    if (
      !buffer ||
      buffer.byteLength === 0
    ) {
      throw new Error(
        "导出接口返回空文件"
      );
    }

    if (
      contentType.includes(
        "application/json"
      )
    ) {
      const text =
        new TextDecoder(
          "utf-8"
        ).decode(
          new Uint8Array(
            buffer
          )
        );

      let payload = null;

      try {
        payload =
          JSON.parse(
            text
          );
      } catch (_) {}

      throw new Error(
        cleanText(
          payload?.message ??
          payload?.msg ??
          payload?.error_desc ??
          payload?.errorDesc ??
          payload?.error_code ??
          payload?.errorCode
        ) ||
        cleanText(
          text
        ).slice(
          0,
          300
        ) ||
        "导出接口未返回有效文件"
      );
    }

    return {
      buffer,
      contentType
    };
  }

  function downloadArrayBuffer(
    buffer,
    contentType,
    filename
  ) {
    const blob =
      new Blob(
        [
          buffer
        ],
        {
          type:
            contentType
        }
      );

    const objectUrl =
      URL.createObjectURL(
        blob
      );

    const anchor =
      document.createElement(
        "a"
      );

    anchor.href =
      objectUrl;

    anchor.download =
      filename;

    anchor.style.display =
      "none";

    document.body.appendChild(
      anchor
    );

    anchor.click();
    anchor.remove();

    setTimeout(
      () =>
        URL.revokeObjectURL(
          objectUrl
        ),
      60000
    );

    return {
      filename,
      size:
        blob.size
    };
  }

  // ============================================================
  // 4.1 xlsx 合并（拆段导出后合成一份）
  //     xlsx = zip；这里只做“搬数据行”：
  //     首片的样式表/列宽原样保留，后续分片去表头、重映射共享字符串。
  // ============================================================

  const ZIP_LOCAL_SIG =
    0x04034b50;

  const ZIP_CENTRAL_SIG =
    0x02014b50;

  const ZIP_EOCD_SIG =
    0x06054b50;

  /*
   * 超过这个合计体积就放弃合并、退回分片下载：
   * 合并要把所有分片同时留在内存里，标签页撑不住比多几个文件更糟。
   */
  const XLSX_MERGE_MAX_BYTES =
    80 * 1024 * 1024;

  const XLSX_SHEET_MIME =
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

  function crc32Of(bytes) {
    let table =
      crc32Of.table;

    if (!table) {
      table =
        new Uint32Array(
          256
        );

      for (
        let i = 0;
        i < 256;
        i += 1
      ) {
        let c =
          i;

        for (
          let k = 0;
          k < 8;
          k += 1
        ) {
          c =
            c & 1
              ? 0xedb88320 ^
                (c >>> 1)
              : c >>> 1;
        }

        table[i] =
          c >>> 0;
      }

      crc32Of.table =
        table;
    }

    let crc =
      0xffffffff;

    for (
      let i = 0;
      i < bytes.length;
      i += 1
    ) {
      crc =
        table[
          (crc ^
            bytes[i]) &
            0xff
        ] ^
        (crc >>> 8);
    }

    return (crc ^
      0xffffffff) >>>
      0;
  }

  async function inflateRawBytes(
    bytes
  ) {
    const stream =
      new Blob([
        bytes
      ])
        .stream()
        .pipeThrough(
          new DecompressionStream(
            "deflate-raw"
          )
        );

    const chunk =
      await new Response(
        stream
      ).arrayBuffer();

    return new Uint8Array(
      chunk
    );
  }

  async function deflateRawBytes(
    bytes
  ) {
    const stream =
      new Blob([
        bytes
      ])
        .stream()
        .pipeThrough(
          new CompressionStream(
            "deflate-raw"
          )
        );

    const chunk =
      await new Response(
        stream
      ).arrayBuffer();

    return new Uint8Array(
      chunk
    );
  }

  /*
   * 读 zip 目录。xlsx 里各条目多为 deflate，这里只记录原始压缩数据，
   * 未改动的条目（样式表、主题等）原样搬回去，不必解压再压。
   */
  async function readZipEntries(
    buffer
  ) {
    const bytes =
      new Uint8Array(
        buffer
      );

    const view =
      new DataView(
        bytes.buffer,
        bytes.byteOffset,
        bytes.byteLength
      );

    const minEocd =
      Math.max(
        0,
        bytes.length -
          66000
      );

    let eocd =
      -1;

    for (
      let i =
        bytes.length - 22;
      i >= minEocd;
      i -= 1
    ) {
      if (
        view.getUint32(
          i,
          true
        ) ===
        ZIP_EOCD_SIG
      ) {
        eocd =
          i;

        break;
      }
    }

    if (eocd < 0) {
      throw new Error(
        "不是有效的 xlsx（缺少 zip 目录）"
      );
    }

    const total =
      view.getUint16(
        eocd + 10,
        true
      );

    let cursor =
      view.getUint32(
        eocd + 16,
        true
      );

    const decoder =
      new TextDecoder();

    const entries =
      new Map();

    for (
      let i = 0;
      i < total;
      i += 1
    ) {
      if (
        view.getUint32(
          cursor,
          true
        ) !==
        ZIP_CENTRAL_SIG
      ) {
        throw new Error(
          "xlsx 目录项损坏"
        );
      }

      const method =
        view.getUint16(
          cursor + 10,
          true
        );

      const crc =
        view.getUint32(
          cursor + 16,
          true
        );

      const compressedSize =
        view.getUint32(
          cursor + 20,
          true
        );

      const uncompressedSize =
        view.getUint32(
          cursor + 24,
          true
        );

      const nameLength =
        view.getUint16(
          cursor + 28,
          true
        );

      const extraLength =
        view.getUint16(
          cursor + 30,
          true
        );

      const commentLength =
        view.getUint16(
          cursor + 32,
          true
        );

      const localOffset =
        view.getUint32(
          cursor + 42,
          true
        );

      const name =
        decoder.decode(
          bytes.subarray(
            cursor + 46,
            cursor +
              46 +
              nameLength
          )
        );

      const localNameLength =
        view.getUint16(
          localOffset + 26,
          true
        );

      const localExtraLength =
        view.getUint16(
          localOffset + 28,
          true
        );

      const dataStart =
        localOffset +
        30 +
        localNameLength +
        localExtraLength;

      entries.set(
        name,
        {
          method,
          crc,
          uncompressedSize,
          raw:
            bytes.subarray(
              dataStart,
              dataStart +
                compressedSize
            )
        }
      );

      cursor +=
        46 +
        nameLength +
        extraLength +
        commentLength;
    }

    return entries;
  }

  async function zipEntryBytes(
    entry
  ) {
    if (entry.method === 0) {
      return entry.raw;
    }

    if (entry.method === 8) {
      return inflateRawBytes(
        entry.raw
      );
    }

    throw new Error(
      `xlsx 内含不支持的压缩方式：${entry.method}`
    );
  }

  function writeZip(
    items
  ) {
    const encoder =
      new TextEncoder();

    const names =
      items.map(
        item =>
          encoder.encode(
            item.name
          )
      );

    let localSize =
      0;

    let centralSize =
      0;

    items.forEach(
      (
        item,
        index
      ) => {
        localSize +=
          30 +
          names[index]
            .length +
          item.raw.length;

        centralSize +=
          46 +
          names[index]
            .length;
      }
    );

    const out =
      new Uint8Array(
        localSize +
          centralSize +
          22
      );

    const view =
      new DataView(
        out.buffer
      );

    let offset =
      0;

    const offsets =
      [];

    items.forEach(
      (
        item,
        index
      ) => {
        offsets.push(
          offset
        );

        view.setUint32(
          offset,
          ZIP_LOCAL_SIG,
          true
        );

        view.setUint16(
          offset + 4,
          20,
          true
        );

        view.setUint16(
          offset + 6,
          0,
          true
        );

        view.setUint16(
          offset + 8,
          item.method,
          true
        );

        view.setUint16(
          offset + 10,
          0,
          true
        );

        // 固定 1980-01-01，时间戳对报表文件没有意义。
        view.setUint16(
          offset + 12,
          0x21,
          true
        );

        view.setUint32(
          offset + 14,
          item.crc,
          true
        );

        view.setUint32(
          offset + 18,
          item.raw.length,
          true
        );

        view.setUint32(
          offset + 22,
          item.uncompressedSize,
          true
        );

        view.setUint16(
          offset + 26,
          names[index]
            .length,
          true
        );

        view.setUint16(
          offset + 28,
          0,
          true
        );

        out.set(
          names[index],
          offset + 30
        );

        out.set(
          item.raw,
          offset +
            30 +
            names[index]
              .length
        );

        offset +=
          30 +
          names[index]
            .length +
          item.raw.length;
      }
    );

    const centralStart =
      offset;

    items.forEach(
      (
        item,
        index
      ) => {
        view.setUint32(
          offset,
          ZIP_CENTRAL_SIG,
          true
        );

        view.setUint16(
          offset + 4,
          20,
          true
        );

        view.setUint16(
          offset + 6,
          20,
          true
        );

        view.setUint16(
          offset + 8,
          0,
          true
        );

        view.setUint16(
          offset + 10,
          item.method,
          true
        );

        view.setUint16(
          offset + 12,
          0,
          true
        );

        view.setUint16(
          offset + 14,
          0x21,
          true
        );

        view.setUint32(
          offset + 16,
          item.crc,
          true
        );

        view.setUint32(
          offset + 20,
          item.raw.length,
          true
        );

        view.setUint32(
          offset + 24,
          item.uncompressedSize,
          true
        );

        view.setUint16(
          offset + 28,
          names[index]
            .length,
          true
        );

        view.setUint16(
          offset + 30,
          0,
          true
        );

        view.setUint16(
          offset + 32,
          0,
          true
        );

        view.setUint16(
          offset + 34,
          0,
          true
        );

        view.setUint16(
          offset + 36,
          0,
          true
        );

        view.setUint32(
          offset + 38,
          0,
          true
        );

        view.setUint32(
          offset + 42,
          offsets[index],
          true
        );

        out.set(
          names[index],
          offset + 46
        );

        offset +=
          46 +
          names[index]
            .length;
      }
    );

    view.setUint32(
      offset,
      ZIP_EOCD_SIG,
      true
    );

    view.setUint16(
      offset + 4,
      0,
      true
    );

    view.setUint16(
      offset + 6,
      0,
      true
    );

    view.setUint16(
      offset + 8,
      items.length,
      true
    );

    view.setUint16(
      offset + 10,
      items.length,
      true
    );

    view.setUint32(
      offset + 12,
      offset -
        centralStart,
      true
    );

    view.setUint32(
      offset + 16,
      centralStart,
      true
    );

    view.setUint16(
      offset + 20,
      0,
      true
    );

    return out;
  }

  async function makeZipItem(
    name,
    bytes
  ) {
    const crc =
      crc32Of(
        bytes
      );

    if (
      typeof CompressionStream ===
      "function"
    ) {
      try {
        const raw =
          await deflateRawBytes(
            bytes
          );

        if (
          raw.length <
          bytes.length
        ) {
          return {
            name,
            method: 8,
            crc,
            uncompressedSize:
              bytes.length,
            raw
          };
        }
      } catch (_) {}
    }

    return {
      name,
      method: 0,
      crc,
      uncompressedSize:
        bytes.length,
      raw:
        bytes
    };
  }

  function splitXmlRows(
    body
  ) {
    const rows =
      [];

    const pattern =
      /<row\b[^>]*\/>|<row\b[^>]*>[\s\S]*?<\/row>/g;

    let match;

    while (
      (
        match =
          pattern.exec(
            body
          )
      )
    ) {
      rows.push(
        match[0]
      );
    }

    return rows;
  }

  function readSheetParts(
    xml
  ) {
    const openMatch =
      xml.match(
        /<sheetData\b[^>]*\/>|<sheetData\b[^>]*>/
      );

    if (!openMatch) {
      throw new Error(
        "xlsx 结构异常：缺少 sheetData"
      );
    }

    if (
      openMatch[0].endsWith(
        "/>"
      )
    ) {
      return {
        head:
          xml.slice(
            0,
            openMatch.index
          ),
        openTag:
          "<sheetData>",
        rows:
          [],
        tail:
          xml.slice(
            openMatch.index +
              openMatch[0]
                .length
          )
      };
    }

    const bodyStart =
      openMatch.index +
      openMatch[0].length;

    const bodyEnd =
      xml.indexOf(
        "</sheetData>",
        bodyStart
      );

    if (bodyEnd < 0) {
      throw new Error(
        "xlsx 结构异常：sheetData 未闭合"
      );
    }

    return {
      head:
        xml.slice(
          0,
          openMatch.index
        ),
      openTag:
        openMatch[0],
      rows:
        splitXmlRows(
          xml.slice(
            bodyStart,
            bodyEnd
          )
        ),
      tail:
        xml.slice(
          bodyEnd
        )
    };
  }

  function parseSharedStrings(
    xml
  ) {
    if (!xml) {
      return [];
    }

    const body =
      xml.match(
        /<sst\b[^>]*>([\s\S]*?)<\/sst>/
      );

    if (!body) {
      return [];
    }

    const items =
      [];

    const pattern =
      /<si\b[^>]*\/>|<si\b[^>]*>[\s\S]*?<\/si>/g;

    let match;

    while (
      (
        match =
          pattern.exec(
            body[1]
          )
      )
    ) {
      items.push(
        match[0]
      );
    }

    return items;
  }

  /*
   * 表头判定不靠“第一行就是表头”这种猜测：
   * 拿后续分片与首片逐行比对，前缀完全相同的才算重复的标题/表头行。
   * 上限 5 行，避免把碰巧相同的数据行也吞掉。
   */
  function rowSignature(
    rowXml
  ) {
    return rowXml
      .replace(
        /^<row\b[^>]*>/,
        ""
      )
      .replace(
        /<\/row>$/,
        ""
      )
      .replace(
        /\s+/g,
        ""
      );
  }

  function countRepeatedLeadingRows(
    baseRows,
    nextRows
  ) {
    const limit =
      Math.min(
        baseRows.length,
        nextRows.length,
        5
      );

    let count =
      0;

    for (
      let i = 0;
      i < limit;
      i += 1
    ) {
      if (
        rowSignature(
          baseRows[i]
        ) !==
        rowSignature(
          nextRows[i]
        )
      ) {
        break;
      }

      count += 1;
    }

    return count;
  }

  function remapSharedStringRefs(
    rowXml,
    mapping
  ) {
    if (
      mapping.size ===
      0
    ) {
      return rowXml;
    }

    return rowXml.replace(
      /<c\b[^>]*\/>|<c\b[^>]*>[\s\S]*?<\/c>/g,
      cell => {
        if (
          cell.endsWith(
            "/>"
          )
        ) {
          return cell;
        }

        const openEnd =
          cell.indexOf(
            ">"
          );

        const openTag =
          cell.slice(
            0,
            openEnd + 1
          );

        if (
          !/\bt="s"/.test(
            openTag
          )
        ) {
          return cell;
        }

        const body =
          cell.slice(
            openEnd + 1,
            -4
          );

        const value =
          body.match(
            /<v>\s*(\d+)\s*<\/v>/
          );

        if (!value) {
          return cell;
        }

        const mapped =
          mapping.get(
            Number(
              value[1]
            )
          );

        if (
          mapped ===
          undefined
        ) {
          return cell;
        }

        return (
          openTag +
          body.replace(
            /<v>\s*\d+\s*<\/v>/,
            `<v>${mapped}</v>`
          ) +
          "</c>"
        );
      }
    );
  }

  function withRowIndex(
    rowXml,
    index
  ) {
    const head =
      rowXml.match(
        /^<row\b[^>]*?\/?>/
      );

    if (!head) {
      return rowXml;
    }

    const openTag =
      head[0].replace(
        /\br="\d+"/,
        `r="${index}"`
      );

    /*
     * 单元格的 r="B7" 才是 Excel 定位依据，行上的 r 只是标签。
     * 只改行的 r 会把整段数据的落点全打乱（会互相覆盖）。
     */
    const body =
      rowXml
        .slice(
          head[0].length
        )
        .replace(
          /<c\b([^>]*)>/g,
          (
            tag,
            attrs
          ) => {
            const ref =
              attrs.match(
                /\br="([A-Z]+)\d+"/
              );

            if (!ref) {
              return tag;
            }

            return (
              "<c" +
              attrs.replace(
                /\br="([A-Z]+)\d+"/,
                `r="${ref[1]}${index}"`
              ) +
              ">"
            );
          }
        );

    return (
      openTag +
      body
    );
  }

  function columnLetters(
    index
  ) {
    let value =
      index;

    let letters =
      "";

    while (value > 0) {
      const rest =
        (value - 1) %
        26;

      letters =
        String.fromCharCode(
          65 + rest
        ) + letters;

      value =
        Math.floor(
          (value - 1) /
            26
        );
    }

    return letters || "A";
  }

  function buildDimensionRef(
    rows
  ) {
    let maxColumn =
      1;

    rows.forEach(
      row => {
        const pattern =
          /<c\b[^>]*\br="([A-Z]+)\d+"/g;

        let match;

        while (
          (
            match =
              pattern.exec(
                row
              )
          )
        ) {
          let column =
            0;

          for (
            const char of match[1]
          ) {
            column =
              column *
                26 +
              (char.charCodeAt(
                0
              ) -
                64);
          }

          maxColumn =
            Math.max(
              maxColumn,
              column
            );
        }
      }
    );

    return `A1:${columnLetters(
      maxColumn
    )}${Math.max(
      1,
      rows.length
    )}`;
  }

  async function readWorkbook(
    buffer
  ) {
    const entries =
      await readZipEntries(
        buffer
      );

    let sheetPath =
      entries.has(
        "xl/worksheets/sheet1.xml"
      )
        ? "xl/worksheets/sheet1.xml"
        : "";

    if (!sheetPath) {
      for (
        const name of entries.keys()
      ) {
        if (
          /^xl\/worksheets\/sheet\d+\.xml$/.test(
            name
          )
        ) {
          sheetPath =
            name;

          break;
        }
      }
    }

    if (!sheetPath) {
      throw new Error(
        "xlsx 结构异常：找不到工作表"
      );
    }

    const sheetXml =
      new TextDecoder()
        .decode(
          await zipEntryBytes(
            entries.get(
              sheetPath
            )
          )
        );

    const sharedStringsPath =
      "xl/sharedStrings.xml";

    const sharedStringsEntry =
      entries.get(
        sharedStringsPath
      );

    const sharedStrings =
      sharedStringsEntry
        ? parseSharedStrings(
            new TextDecoder()
              .decode(
                await zipEntryBytes(
                  sharedStringsEntry
                )
              )
          )
        : [];

    const sheet =
      readSheetParts(
        sheetXml
      );

    return {
      entries,
      sheetPath,
      sharedStringsPath,
      hasSharedStrings:
        Boolean(
          sharedStringsEntry
        ),
      head:
        sheet.head,
      openTag:
        sheet.openTag,
      rows:
        sheet.rows,
      tail:
        sheet.tail,
      sharedStrings
    };
  }

  /*
   * 把多个导出分片合成一份 xlsx。
   * 只合并数据行：样式、列宽、冻结窗格沿用首片（同一模板导出，样式索引通用）。
   */
  async function mergeXlsxBuffers(
    buffers
  ) {
    if (
      !Array.isArray(
        buffers
      ) ||
      buffers.length < 2
    ) {
      throw new Error(
        "分片不足 2 个，无需合并"
      );
    }

    if (
      typeof DecompressionStream !==
      "function"
    ) {
      throw new Error(
        "当前浏览器不支持 DecompressionStream，无法本地合并"
      );
    }

    let totalBytes =
      0;

    buffers.forEach(
      buffer => {
        totalBytes +=
          buffer?.byteLength ||
          0;
      }
    );

    if (
      totalBytes >
      XLSX_MERGE_MAX_BYTES
    ) {
      throw new Error(
        `分片合计 ${Math.round(
          totalBytes /
            1048576
        )}MB，超过本地合并上限`
      );
    }

    const books =
      [];

    for (
      const buffer of buffers
    ) {
      books.push(
        await readWorkbook(
          buffer
        )
      );
    }

    const base =
      books[0];

    const mergedRows =
      base.rows.slice();

    const mergedStrings =
      base.sharedStrings.slice();

    const stringIndex =
      new Map();

    mergedStrings.forEach(
      (
        item,
        index
      ) => {
        if (
          !stringIndex.has(
            item
          )
        ) {
          stringIndex.set(
            item,
            index
          );
        }
      }
    );

    for (
      let i = 1;
      i < books.length;
      i += 1
    ) {
      const book =
        books[i];

      /*
       * 首片没有共享字符串表、后续却有 ⇒ 得连带补 Content_Types 与 rels，
       * 超出“只搬数据行”的范围，交给分片下载兜底。
       */
      if (
        book.hasSharedStrings &&
        !base.hasSharedStrings
      ) {
        throw new Error(
          "分片结构不一致（共享字符串表缺失），无法合并"
        );
      }

      const skipped =
        countRepeatedLeadingRows(
          base.rows,
          book.rows
        );

      const mapping =
        new Map();

      book.sharedStrings.forEach(
        (
          item,
          oldIndex
        ) => {
          let newIndex =
            stringIndex.get(
              item
            );

          if (
            newIndex ===
            undefined
          ) {
            newIndex =
              mergedStrings.length;

            mergedStrings.push(
              item
            );

            stringIndex.set(
              item,
              newIndex
            );
          }

          mapping.set(
            oldIndex,
            newIndex
          );
        }
      );

      for (
        let row = skipped;
        row < book.rows.length;
        row += 1
      ) {
        mergedRows.push(
          remapSharedStringRefs(
            book.rows[row],
            mapping
          )
        );
      }
    }

    const dimension =
      buildDimensionRef(
        mergedRows
      );

    const sheetXml =
      (
        base.head +
        base.openTag +
        mergedRows
          .map(
            (
              row,
              index
            ) =>
              withRowIndex(
                row,
                index + 1
              )
          )
          .join(
            ""
          ) +
        base.tail
      ).replace(
        /<dimension\b[^>]*\/>/,
        `<dimension ref="${dimension}"/>`
      );

    const items =
      [];

    const encoder =
      new TextEncoder();

    for (
      const [
        name,
        entry
      ] of base.entries
    ) {
      if (
        name ===
        base.sheetPath
      ) {
        items.push(
          await makeZipItem(
            name,
            encoder.encode(
              sheetXml
            )
          )
        );

        continue;
      }

      if (
        name ===
          base.sharedStringsPath &&
        base.hasSharedStrings
      ) {
        const sstXml =
          `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${mergedStrings.length}" uniqueCount="${mergedStrings.length}">` +
          mergedStrings.join(
            ""
          ) +
          "</sst>";

        items.push(
          await makeZipItem(
            name,
            encoder.encode(
              sstXml
            )
          )
        );

        continue;
      }

      items.push({
        name,
        method:
          entry.method,
        crc:
          entry.crc,
        uncompressedSize:
          entry.uncompressedSize,
        raw:
          entry.raw
      });
    }

    const merged =
      writeZip(
        items
      );

    /*
     * 自检：把刚打出来的包重新读一遍，行数与预期不符就不交付这个文件。
     */
    const check =
      readSheetParts(
        new TextDecoder()
          .decode(
            await zipEntryBytes(
              (
                await readZipEntries(
                  merged.buffer
                )
              ).get(
                base.sheetPath
              )
            )
          )
      );

    if (
      check.rows.length !==
      mergedRows.length
    ) {
      throw new Error(
        `合并自检失败：预期 ${mergedRows.length} 行，实际 ${check.rows.length} 行`
      );
    }

    return merged;
  }

  /*
   * 交付一段区间的导出结果：
   * - 只有 1 片 ⇒ 直接下载（与未拆段时完全一样）
   * - 多片 ⇒ 先合并成 1 个文件再下载；合并失败则退回逐片下载，绝不丢数据
   */
  async function deliverExportParts({
    reportName,
    startDate,
    endDate,
    parts,
    setStatus
  }) {
    if (
      !Array.isArray(parts) ||
      parts.length === 0
    ) {
      throw new Error(
        "导出结果为空"
      );
    }

    const filename =
      getRangeFilename(
        reportName,
        startDate,
        endDate
      );

    if (
      parts.length ===
      1
    ) {
      downloadArrayBuffer(
        parts[0].buffer,
        parts[0].contentType ||
          XLSX_SHEET_MIME,
        filename
      );

      return {
        files: 1,
        merged: false
      };
    }

    try {
      setStatus(
        `正在合并 ${parts.length} 个分片为 1 个文件（${startDate} ～ ${endDate}）...`
      );

      const merged =
        await mergeXlsxBuffers(
          parts.map(
            part =>
              part.buffer
          )
        );

      downloadArrayBuffer(
        merged,
        XLSX_SHEET_MIME,
        filename
      );

      return {
        files: 1,
        merged: true
      };
    } catch (error) {
      console.warn(
        "[导出-合并失败，退回逐片下载]",
        error
      );

      setStatus(
        `分片合并失败（${error?.message || error}），改为逐个下载 ${parts.length} 个文件...`
      );

      parts.forEach(
        part => {
          downloadArrayBuffer(
            part.buffer,
            part.contentType ||
              XLSX_SHEET_MIME,
            getRangeFilename(
              reportName,
              part.startDate ||
                startDate,
              part.endDate ||
                endDate
            )
          );
        }
      );

      return {
        files:
          parts.length,
        merged: false
      };
    }
  }

  /*
   * 导出“已等待 N 秒”提示。
   * 长超时后单次请求可能跑几十秒，按钮只显示“导出中”会像卡死。
   * 返回停止函数，调用方在 finally 里收掉，避免计时器泄漏。
   */
  function createExportTicker(
    setStatus,
    label
  ) {
    const startedAt =
      Date.now();

    const timer =
      setInterval(
        () => {
          const seconds =
            Math.max(
              1,
              Math.round(
                (
                  Date.now() -
                  startedAt
                ) /
                  1000
              )
            );

          setStatus(
            `${label}，已等待 ${seconds} 秒（数据量较大时后端生成较慢）`
          );
        },
        5000
      );

    return () =>
      clearInterval(
        timer
      );
  }

  /*
   * 超大区间导出的兜底：
   * 先按原区间导一次；若因超时失败，就把区间对半拆开依次再导，
   * 直到每一段都能在超时内出结果为止。
   *
   * 正常数据量仍只产出 1 个文件，只有真的导不动才会多出分段文件。
   */
  async function exportRangeResilient({
    token,
    startDate,
    endDate,
    exportRange,
    onSplit,
    setStatus
  }) {
    const queue = [
      {
        startDate,
        endDate
      }
    ];

    const files = [];
    let splitCount = 0;

    while (
      queue.length >
      0
    ) {
      const range =
        queue.shift();

      try {
        const file =
          await exportRange(
            range
          );

        files.push(
          file
        );

        continue;
      } catch (error) {
        const days =
          diffDays(
            range.startDate,
            range.endDate
          );

        /*
         * 只剩单天还拆 → 说明不是“数据量大”能解释的，
         * 原样抛出去让用户看到真实错误。
         */
        const midpoint =
          days >= 2
            ? addDays(
                range.startDate,
                Math.floor(
                  days /
                    2
                )
              )
            : "";

        const splittable =
          Boolean(
            error?.timedOut ||
            error?.serverTimeout
          ) &&
          Boolean(
            midpoint
          ) &&
          splitCount +
            2 <=
            EXPORT_SPLIT_MAX_PARTS;

        if (!splittable) {
          throw error;
        }

        const halves = [
          {
            startDate:
              range.startDate,
            endDate:
              midpoint
          },
          {
            startDate:
              addDays(
                midpoint,
                1
              ),
            endDate:
              range.endDate
          }
        ];

        splitCount +=
          halves.length;

        queue.unshift(
          ...halves
        );

        console.warn(
          "[导出-超时拆分]",
          range,
          halves,
          error?.message ||
            ""
        );

        if (
          typeof onSplit ===
          "function"
        ) {
          onSplit(
            range,
            halves
          );
        } else {
          setStatus(
            `导出超时，已拆分为 ${halves[0].startDate} ～ ${halves[0].endDate}、${halves[1].startDate} ～ ${halves[1].endDate} 继续导出...`
          );
        }
      }
    }

    return files;
  }

  // -------------------- 收入确认表 --------------------

  function buildIncomeBody(
    token,
    startDate,
    endDate
  ) {
    const dates =
      validateDateRange(
        startDate,
        endDate
      );

    const {
      userName,
      uid
    } =
      getTokenUserInfo(
        token
      );

    return {
      regionCode:
        "ALL",

      startDate:
        chinaDateToIso(
          dates.startDate,
          false
        ),

      endDate:
        chinaDateToIso(
          dates.endDate,
          true
        ),

      pageIndex:
        1,

      pageSize:
        300,

      userName,
      uid,

      menuName:
        REPORT_MODULES.income.name
    };
  }

  async function queryIncomeReport(
    token,
    body,
    onRetry
  ) {
    const payload =
      await requestJson(
        API.INCOME_QUERY,
        token,
        body,
        onRetry
      );

    return {
      total:
        getPayloadTotal(
          payload
        )
    };
  }

  /*
   * 只取回文件本体，交给交付环节决定「直接下载」还是「先合并」。
   */
  async function fetchIncomeReport(
    token,
    body,
    { onRetry }
  ) {
    return requestArrayBufferReport(
      token,
      API.INCOME_EXPORT,
      body,
      { onRetry }
    );
  }

  // -------------------- 体检对账报表 --------------------

  function buildReconBody(
    startDate,
    endDate
  ) {
    const dates =
      validateDateRange(
        startDate,
        endDate
      );

    if (
      diffDays(
        dates.startDate,
        dates.endDate
      ) >
      FIXED_LOOKBACK_DAYS
    ) {
      throw new Error(
        `单次查询区间不能超过 ${FIXED_LOOKBACK_DAYS} 天`
      );
    }

    return {
      regionCode:
        "ALL",

      corpName:
        [],

      // 全局报表工具不绑定当前订单，单位代码保持为空。
      corpCode:
        [],

      checkupType:
        [],

      status:
        "Y",

      startDate:
        chinaDateToIso(
          dates.startDate,
          false
        ),

      endDate:
        chinaDateToIso(
          dates.endDate,
          true
        ),

      payStartDate:
        null,

      payEndDate:
        null,

      regionFlag:
        0,

      pageIndex:
        1,

      pageSize:
        10
    };
  }

  async function queryReconPeriod(
    token,
    body,
    onRetry
  ) {
    const payload =
      await requestJson(
        API.RECON_QUERY,
        token,
        body,
        onRetry
      );

    return {
      total:
        getPayloadTotal(
          payload
        )
    };
  }

  async function fetchReconPeriod(
    token,
    body,
    { onRetry }
  ) {
    return requestArrayBufferReport(
      token,
      API.RECON_EXPORT,
      body,
      { onRetry }
    );
  }

  // -------------------- 客户加选项目报表 --------------------

  function buildAddItemsBody(
    token,
    startDate,
    endDate
  ) {
    const dates =
      validateDateRange(
        startDate,
        endDate
      );

    const {
      userName,
      uid
    } =
      getTokenUserInfo(
        token
      );

    return {
      regionCode:
        "XX",

      userName,
      uid,

      menuName:
        REPORT_MODULES.addItems.name,

      checkinStartDate:
        chinaDateToIso(
          dates.startDate,
          false
        ),

      checkinEndDate:
        chinaDateToIso(
          dates.endDate,
          true
        ),

      settleStartDate:
        null,

      settleEndDate:
        null,

      payStartDate:
        null,

      payEndDate:
        null,

      pageIndex:
        1,

      pageSize:
        10
    };
  }

  async function queryAddItemsReport(
    token,
    body,
    onRetry
  ) {
    const payload =
      await requestJson(
        API.ADD_ITEMS_QUERY,
        token,
        body,
        onRetry
      );

    return {
      total:
        getPayloadTotal(
          payload
        )
    };
  }

  async function queryDownloadList(
    token,
    onRetry
  ) {
    const payload =
      await requestJson(
        API.DOWNLOAD_LIST,
        token,
        {
          exportName:
            REPORT_MODULES.addItems.name,
          pageIndex:
            1,
          pageSize:
            10
        },
        onRetry
      );

    validateApiSuccess(
      payload,
      "下载中心查询"
    );

    return Array.isArray(
      payload?.data?.rows
    )
      ? payload.data.rows
      : [];
  }

  function getAddItemsBaselineId(
    rows,
    uid
  ) {
    return rows
      .filter(
        row =>
          cleanText(
            row?.exportName
          ) ===
            REPORT_MODULES.addItems.name &&
          cleanText(
            row?.createdBy
          ) ===
            cleanText(
              uid
            )
      )
      .reduce(
        (
          maxId,
          row
        ) => {
          const id =
            Number(
              row?.id
            );

          return Number.isFinite(
            id
          )
            ? Math.max(
                maxId,
                id
              )
            : maxId;
        },
        0
      );
  }

  function findAddItemsNewTask(
    rows,
    {
      uid,
      baselineId
    }
  ) {
    return rows
      .filter(
        row => {
          const id =
            Number(
              row?.id
            );

          return (
            cleanText(
              row?.exportName
            ) ===
              REPORT_MODULES.addItems.name &&
            cleanText(
              row?.createdBy
            ) ===
              cleanText(
                uid
              ) &&
            Number.isFinite(
              id
            ) &&
            id >
              Number(
                baselineId || 0
              )
          );
        }
      )
      .sort(
        (a, b) =>
          Number(
            b?.id || 0
          ) -
          Number(
            a?.id || 0
          )
      )[0] ||
      null;
  }

  function isAddItemsTaskReady(
    task
  ) {
    return Boolean(
      task &&
      cleanText(
        task.exportStatus
      ) === "1" &&
      cleanText(
        task.exportUrl
      )
    );
  }

  async function submitAddItemsExportOnce(
    token,
    body
  ) {
    const response =
      await gmRequestOnce({
        url:
          API.ADD_ITEMS_ASYNC_EXPORT,
        token,
        body,
        responseType:
          "json"
      });

    if (
      responseLooksAuthRelated(
        response
      )
    ) {
      const error =
        new Error(
          `Fly授权失效：HTTP ${response.status}`
        );

      error.authExpired =
        true;

      throw error;
    }

    if (
      response.status < 200 ||
      response.status >= 300
    ) {
      throw new Error(
        `异步导出任务提交失败：HTTP ${response.status}`
      );
    }

    let payload =
      response.response;

    if (
      !payload &&
      response.responseText
    ) {
      try {
        payload =
          JSON.parse(
            response.responseText
          );
      } catch (_) {}
    }

    validateApiSuccess(
      payload,
      "异步导出任务"
    );

    return payload;
  }

  function triggerSignedUrlDownload(
    exportUrl
  ) {
    const url =
      cleanText(
        exportUrl
      );

    if (!url) {
      throw new Error(
        "下载链接为空"
      );
    }

    const anchor =
      document.createElement(
        "a"
      );

    anchor.href =
      url;

    anchor.target =
      "_blank";

    anchor.rel =
      "noopener noreferrer";

    anchor.style.display =
      "none";

    document.body.appendChild(
      anchor
    );

    anchor.click();
    anchor.remove();
  }


  // ============================================================
  // 5.1 结账统计模块
  //     结账付款统计表（结账总金额） + 客户体检状况一览表（总条数 = 人数）
  // ============================================================

  function toFiniteNumber(value) {
    const number =
      Number(value);

    return Number.isFinite(
      number
    )
      ? number
      : 0;
  }

  /*
   * 结账付款统计表的汇总接口。
   * 实测口径（2026-12-28）：
   * - 操作时间 = settleStartDate / settleEndDate（+08:00 的当天 00:00:00 ~ 23:59:59）
   * - branchCode 传分院编码（X1 / X7）
   * - 返回 data.totalAmount 即页面红框里的「结账总金额」，无数据时该字段不存在。
   */
  function buildCheckoutSumBody(
    token,
    branchCode,
    startDate,
    endDate
  ) {
    const dates =
      validateDateRange(
        startDate,
        endDate
      );

    const {
      userName,
      uid
    } =
      getTokenUserInfo(
        token
      );

    return {
      branchCode,

      checkupType:
        [],

      checkinStartDate:
        null,

      checkinEndDate:
        null,

      settleStartDate:
        chinaDateToIso(
          dates.startDate,
          false
        ),

      settleEndDate:
        chinaDateToIso(
          dates.endDate,
          true
        ),

      pageIndex:
        1,

      pageSize:
        10,

      userName,
      uid,

      menuName:
        "结账付款统计表"
    };
  }

  /*
   * 客户体检状况一览表的列表接口。
   * 我们只要 data.total（页脚「共 210 条」），所以 pageSize 固定 10 即可。
   * 时间口径：体检日期 startDate 00:00:00.000 ~ endDate 23:59:59.999（+08:00）。
   */
  function buildCheckStateListBody(
    branchCode,
    startDate,
    endDate
  ) {
    const dates =
      validateDateRange(
        startDate,
        endDate
      );

    return {
      branchCode,

      gender:
        "",

      memberType:
        "",

      startDate:
        chinaDateToIso(
          dates.startDate,
          false
        ),

      endDate:
        chinaDateToIsoEndMs(
          dates.endDate
        ),

      pageIndex:
        1,

      pageSize:
        10
    };
  }

  async function queryCheckoutSummary(
    token,
    body,
    onRetry
  ) {
    const payload =
      await requestJson(
        API.CHECKOUT_SUM,
        token,
        body,
        onRetry
      );

    validateApiSuccess(
      payload,
      "结账付款统计表"
    );

    return {
      amount:
        toFiniteNumber(
          payload?.data
            ?.totalAmount
        )
    };
  }

  async function queryCheckStateTotal(
    token,
    body,
    onRetry
  ) {
    const payload =
      await requestJson(
        API.CHECK_STATE_LIST,
        token,
        body,
        onRetry
      );

    validateApiSuccess(
      payload,
      "客户体检状况一览表"
    );

    return {
      people:
        toFiniteNumber(
          payload?.data?.total
        )
    };
  }

  function getLedgerPeriodRanges() {
    const today =
      getChinaToday();

    return {
      today: {
        startDate:
          today,
        endDate:
          today
      },
      month: {
        startDate:
          getChinaMonthStart(),
        endDate:
          getChinaMonthEnd()
      }
    };
  }

  /*
   * 顺序拉取 4 组数据：当天/本月 × X1/X7。
   * 每组先取结账总金额、再取体检人数；两组接口都不改数据，顺序请求最稳。
   */
  async function fetchLedgerSnapshot(
    token,
    {
      onProgress =
        () => {},
      onRetry =
        () => {}
    } = {}
  ) {
    const ranges =
      getLedgerPeriodRanges();

    const data = {
      today: {},
      month: {}
    };

    for (
      const period
      of LEDGER_PERIODS
    ) {
      const range =
        ranges[period.key];

      for (
        const branch
        of LEDGER_BRANCHES
      ) {
        onProgress(
          period.label,
          branch
        );

        const summary =
          await queryCheckoutSummary(
            token,
            buildCheckoutSumBody(
              token,
              branch.code,
              range.startDate,
              range.endDate
            ),
            onRetry
          );

        const stateTotal =
          await queryCheckStateTotal(
            token,
            buildCheckStateListBody(
              branch.code,
              range.startDate,
              range.endDate
            ),
            onRetry
          );

        data[period.key][
          branch.code
        ] = {
          amount:
            summary.amount,

          people:
            stateTotal.people
        };

        await sleep(
          120
        );
      }
    }

    return {
      ranges,
      data
    };
  }

  // ============================================================
  // 6. 面板位置与拖动
  // ============================================================

  function restorePanelPosition(
    panel
  ) {
    const saved =
      GM_getValue(
        PANEL_POSITION_KEY,
        null
      );

    if (
      !saved ||
      typeof saved !==
        "object"
    ) {
      return;
    }

    const left =
      Number(
        saved.left
      );

    const top =
      Number(
        saved.top
      );

    if (
      !Number.isFinite(
        left
      ) ||
      !Number.isFinite(
        top
      )
    ) {
      return;
    }

    const maxLeft =
      Math.max(
        0,
        window.innerWidth -
          panel.offsetWidth
      );

    const maxTop =
      Math.max(
        0,
        window.innerHeight -
          panel.offsetHeight
      );

    panel.style.left =
      `${Math.min(
        Math.max(
          0,
          left
        ),
        maxLeft
      )}px`;

    panel.style.top =
      `${Math.min(
        Math.max(
          0,
          top
        ),
        maxTop
      )}px`;

    panel.style.right =
      "auto";
  }

  function makePanelDraggable(
    panel,
    handle
  ) {
    if (
      !panel ||
      !handle ||
      panel.__flyIncomeDragBound
    ) {
      return;
    }

    panel.__flyIncomeDragBound =
      true;

    handle.style.cursor =
      "move";

    handle.style.userSelect =
      "none";

    let dragging =
      false;

    let startX =
      0;

    let startY =
      0;

    let startLeft =
      0;

    let startTop =
      0;

    const onMouseMove =
      event => {
        if (!dragging) {
          return;
        }

        const nextLeft =
          startLeft +
          event.clientX -
          startX;

        const nextTop =
          startTop +
          event.clientY -
          startY;

        const maxLeft =
          Math.max(
            0,
            window.innerWidth -
              panel.offsetWidth
          );

        const maxTop =
          Math.max(
            0,
            window.innerHeight -
              panel.offsetHeight
          );

        panel.style.left =
          `${Math.min(
            Math.max(
              0,
              nextLeft
            ),
            maxLeft
          )}px`;

        panel.style.top =
          `${Math.min(
            Math.max(
              0,
              nextTop
            ),
            maxTop
          )}px`;

        panel.style.right =
          "auto";
      };

    const onMouseUp =
      () => {
        if (!dragging) {
          return;
        }

        dragging =
          false;

        document.removeEventListener(
          "mousemove",
          onMouseMove,
          true
        );

        document.removeEventListener(
          "mouseup",
          onMouseUp,
          true
        );

        GM_setValue(
          PANEL_POSITION_KEY,
          {
            left:
              parseFloat(
                panel.style.left
              ) ||
              panel.getBoundingClientRect()
                .left,

            top:
              parseFloat(
                panel.style.top
              ) ||
              panel.getBoundingClientRect()
                .top
          }
        );
      };

    handle.addEventListener(
      "mousedown",
      event => {
        if (
          event.button !==
            0 ||
          event.target.closest(
            "button,input,a"
          )
        ) {
          return;
        }

        const rect =
          panel.getBoundingClientRect();

        dragging =
          true;

        startX =
          event.clientX;

        startY =
          event.clientY;

        startLeft =
          rect.left;

        startTop =
          rect.top;

        panel.style.left =
          `${rect.left}px`;

        panel.style.top =
          `${rect.top}px`;

        panel.style.right =
          "auto";

        document.addEventListener(
          "mousemove",
          onMouseMove,
          true
        );

        document.addEventListener(
          "mouseup",
          onMouseUp,
          true
        );

        event.preventDefault();
      }
    );
  }

  // ============================================================
  // 7. UI
  // ============================================================

  function createPanel() {
    const existing =
      document.getElementById(
        PANEL_ID
      );

    if (existing) {
      return existing;
    }

    const panel =
      document.createElement(
        "div"
      );

    panel.id =
      PANEL_ID;

    Object.assign(
      panel.style,
      {
        position:
          "fixed",
        display:
          panelVisible
            ? "block"
            : "none",
        right:
          "24px",
        top:
          "140px",
        zIndex:
          "2147483646",
        width:
          "470px",
        maxWidth:
          "calc(100vw - 24px)",
        padding:
          "0",
        boxSizing:
          "border-box",
        border:
          "1px solid rgba(15, 23, 42, .08)",
        borderRadius:
          "16px",
        background:
          "rgba(255, 255, 255, .94)",
        WebkitBackdropFilter:
          "blur(24px) saturate(160%)",
        backdropFilter:
          "blur(24px) saturate(160%)",
        boxShadow:
          "0 24px 64px -16px rgba(15, 23, 42, .32), 0 2px 8px rgba(15, 23, 42, .06)",
        fontFamily:
          "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', system-ui, sans-serif",
        fontSize:
          "13px",
        color:
          "#1b2433",
        overflow:
          "hidden"
      }
    );

    panel.innerHTML = `
      <div
        id="__fly_report_drag_handle_v031"
        class="__fr_head"
      >
        <div class="__fr_head_left">
          <div class="__fr_logo" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none"
              xmlns="http://www.w3.org/2000/svg">
              <path d="M5 3.75h10.2L19 7.55v12.7H5V3.75Z"
                stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>
              <path d="M15 3.9V8h3.9"
                stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>
              <path d="M8 12h8M8 15.5h8"
                stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
            </svg>
          </div>

          <div class="__fr_head_text">
            <div class="__fr_head_title_row">
              <strong class="__fr_head_title">报表工具</strong>
              <span class="__fr_head_ver">v1.3.1</span>
            </div>
            <div class="__fr_head_sub">报表导出 · 结账统计</div>
          </div>
        </div>

        <button
          id="__fly_report_close_v031"
          type="button"
          title="关闭报表面板"
          aria-label="关闭报表面板"
          class="__fr_close"
        >×</button>
      </div>

      <div class="__fr_body">
        <div
          id="__fly_report_module_switch_v120"
          class="__fr_module"
          role="tablist"
          aria-label="功能模块"
        >
          <span class="__fr_module_thumb" aria-hidden="true"></span>
          <button
            type="button"
            class="__fr_module_btn is-active"
            data-module="export"
            role="tab"
            aria-selected="true"
          >报表导出</button>
          <button
            type="button"
            class="__fr_module_btn"
            data-module="ledger"
            role="tab"
            aria-selected="false"
          >结账统计</button>
        </div>

        <div id="__fly_report_view_export_v120" class="__fr_view">
          <div class="__fr_section_head">
            <strong class="__fr_section_title">常用区间</strong>
            <span class="__fr_section_hint">所有报表共用同一日期</span>
          </div>

          <div class="__fr_preset_grid">
            <button type="button" data-preset-range="today" class="__fly_report_preset_btn_v031">今天</button>
            <button type="button" data-preset-range="month" class="__fly_report_preset_btn_v031">本月</button>
            <button type="button" data-preset-range="yesterday" class="__fly_report_preset_btn_v031">昨天</button>
            <button type="button" data-preset-range="lastMonth" class="__fly_report_preset_btn_v031">上月</button>
            <button type="button" data-preset-range="quarter" class="__fly_report_preset_btn_v031">本季度</button>
            <button type="button" data-preset-range="year" class="__fly_report_preset_btn_v031">本年</button>
          </div>

          <div class="__fr_section_head __fr_section_head_gap">
            <strong class="__fr_section_title">日期范围</strong>
            <span
              id="__fly_report_custom_hint_v031"
              class="__fr_custom_hint"
            >自定义区间</span>
          </div>

          <div class="__fr_date_grid">
            <input
              id="__fly_report_start_v031"
              type="text"
              inputmode="numeric"
              autocomplete="off"
              placeholder="开始日期"
              title="开始日期"
              class="__fly_report_date_input_v031"
            >
            <span class="__fr_date_sep">至</span>
            <input
              id="__fly_report_end_v031"
              type="text"
              inputmode="numeric"
              autocomplete="off"
              placeholder="结束日期"
              title="结束日期"
              class="__fly_report_date_input_v031"
            >
          </div>

          <button
            id="__fly_report_query_v031"
            type="button"
            class="__fr_primary"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none"
              xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
              <circle cx="11" cy="11" r="6.2"
                stroke="currentColor" stroke-width="1.8"/>
              <path d="m16 16 4 4"
                stroke="currentColor" stroke-width="1.8"
                stroke-linecap="round"/>
            </svg>
            <span>查询已选报表（3）</span>
          </button>

          <div class="__fr_results_wrap">
            <div class="__fr_section_head">
              <strong class="__fr_results_title">报表结果</strong>
              <span class="__fr_section_hint">勾选参与批量 · 未勾选可单独查询</span>
            </div>

            <div
              id="__fly_report_result_list_v031"
              class="__fr_result_list"
            ></div>
          </div>
        </div>

        <div
          id="__fly_report_view_ledger_v120"
          class="__fr_view"
          hidden
        >
          <div class="__fr_ledger_hero">
            <div class="__fr_ledger_hero_title">结账统计</div>
            <div class="__fr_ledger_hero_desc">结账付款统计表 · 结账总金额　×　客户体检状况一览表 · 总条数</div>
          </div>

          <div class="__fr_ledger_scope">
            <span class="__fr_ledger_chip">当天</span>
            <span class="__fr_ledger_chip">本月</span>
            <span class="__fr_ledger_chip">X1 宝龙</span>
            <span class="__fr_ledger_chip">X7 玫瑰园</span>
          </div>

          <button
            id="__fly_ledger_query_v120"
            type="button"
            class="__fr_primary"
          >
            <svg class="__fr_ledger_query_icon" width="15" height="15" viewBox="0 0 24 24" fill="none"
              xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
              <path d="M20 12a8 8 0 1 1-2.34-5.66"
                stroke="currentColor" stroke-width="1.8"
                stroke-linecap="round"/>
              <path d="M20 4.5V9h-4.5"
                stroke="currentColor" stroke-width="1.8"
                stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
            <span>查询结账统计</span>
            <i class="__fr_ledger_query_bar" aria-hidden="true"></i>
          </button>

          <div
            id="__fly_ledger_result_v120"
            class="__fr_ledger_result"
          ></div>

          <div
            id="__fly_ledger_copy_v121"
            class="__fr_ledger_copy_row"
            hidden
          >
            <button
              id="__fly_ledger_copy_text_v121"
              type="button"
              class="__fr_ledger_copy"
              title="复制结账统计文字，可直接粘贴到微信群"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none"
                xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
                <rect x="8.6" y="8.6" width="11" height="12" rx="2.4"
                  stroke="currentColor" stroke-width="1.7"/>
                <path d="M15.4 5.4v-.5A1.9 1.9 0 0 0 13.5 3H6.4A1.9 1.9 0 0 0 4.5 4.9v9.2A1.9 1.9 0 0 0 6.4 16h.7"
                  stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
              </svg>
              <span>复制文本</span>
            </button>
            <button
              id="__fly_ledger_copy_image_v121"
              type="button"
              class="__fr_ledger_copy"
              title="生成结账统计图片并复制，可直接粘贴到微信群"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none"
                xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
                <rect x="3.5" y="5" width="17" height="14" rx="2.6"
                  stroke="currentColor" stroke-width="1.7"/>
                <circle cx="8.6" cy="9.6" r="1.5"
                  stroke="currentColor" stroke-width="1.5"/>
                <path d="m5.2 17.2 4.6-4.4 3.3 3 2.2-2 3.5 3.4"
                  stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
              <span>复制图片</span>
            </button>
          </div>
        </div>

        <div
          id="__fly_report_status_v031"
          class="__fr_status"
        >勾选常用报表后可批量查询，也可单独查询任意一张。</div>
      </div>
    `;

    const style =
      document.createElement(
        "style"
      );

    style.textContent = `
      #${PANEL_ID},
      #${PANEL_ID} * {
        box-sizing: border-box;
      }

      #${PANEL_ID} {
        --fr-accent: #0a6cff;
        --fr-ink: #1b2433;
        --fr-ink2: #5b6779;
        --fr-ink3: #8b95a5;
        --fr-line: rgba(15, 23, 42, .08);
        --fr-line2: rgba(15, 23, 42, .13);
        --fr-fill: rgba(244, 246, 250, .9);
        --fr-ease: cubic-bezier(.32, .72, 0, 1);
        font-variant-numeric: tabular-nums;
        -webkit-font-smoothing: antialiased;
      }

      #${PANEL_ID} button {
        font-family: inherit;
        -webkit-tap-highlight-color: transparent;
      }

      #${PANEL_ID} button:focus-visible,
      #${PANEL_ID} input:focus-visible {
        outline: none;
        box-shadow: 0 0 0 3px rgba(10, 108, 255, .22);
      }

      /* ---------- 头部：半透明材质层 ---------- */
      #${PANEL_ID} .__fr_head {
        position: relative;
        z-index: 2;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 12px 14px;
        border-bottom: 1px solid var(--fr-line);
        background: rgba(247, 249, 252, .76);
        -webkit-backdrop-filter: blur(20px) saturate(180%);
        backdrop-filter: blur(20px) saturate(180%);
      }

      #${PANEL_ID} .__fr_head_left {
        display: flex;
        align-items: center;
        gap: 10px;
        min-width: 0;
      }

      #${PANEL_ID} .__fr_logo {
        width: 34px;
        height: 34px;
        flex: 0 0 34px;
        display: flex;
        align-items: center;
        justify-content: center;
        border-radius: 10px;
        background: linear-gradient(180deg, #e8f2ff 0%, #dbeaff 100%);
        color: var(--fr-accent);
        box-shadow: inset 0 1px 0 rgba(255, 255, 255, .7);
      }

      #${PANEL_ID} .__fr_head_text {
        min-width: 0;
      }

      #${PANEL_ID} .__fr_head_title_row {
        display: flex;
        align-items: center;
        gap: 7px;
      }

      #${PANEL_ID} .__fr_head_title {
        margin: 0;
        color: var(--fr-ink);
        font-size: 15.5px;
        line-height: 1.2;
        font-weight: 700;
        letter-spacing: -.01em;
      }

      #${PANEL_ID} .__fr_head_ver {
        padding: 1px 6px;
        border-radius: 6px;
        background: rgba(15, 23, 42, .06);
        color: var(--fr-ink3);
        font-size: 10px;
        line-height: 16px;
        font-weight: 600;
        letter-spacing: .02em;
      }

      #${PANEL_ID} .__fr_head_sub {
        margin-top: 3px;
        color: var(--fr-ink3);
        font-size: 10.5px;
        line-height: 1.2;
        letter-spacing: .02em;
      }

      #${PANEL_ID} .__fr_close {
        width: 28px;
        height: 28px;
        flex: 0 0 28px;
        display: flex;
        align-items: center;
        justify-content: center;
        border: 0;
        border-radius: 8px;
        background: rgba(15, 23, 42, .05);
        color: #6f7c8f;
        font-size: 16px;
        line-height: 1;
        cursor: pointer;
        transition:
          background .18s ease,
          color .18s ease,
          transform .12s ease;
      }

      #${PANEL_ID} .__fr_close:hover {
        background: rgba(15, 23, 42, .09);
        color: #3d4a5c;
      }

      #${PANEL_ID} .__fr_close:active {
        transform: scale(.92);
      }

      /* ---------- 主体 ---------- */
      #${PANEL_ID} .__fr_body {
        padding: 12px 14px 14px;
        max-height: calc(100vh - 200px);
        overflow-y: auto;
        overscroll-behavior: contain;
        scrollbar-width: thin;
        scrollbar-color: rgba(15, 23, 42, .18) transparent;
      }

      #${PANEL_ID} .__fr_body::-webkit-scrollbar {
        width: 6px;
      }

      #${PANEL_ID} .__fr_body::-webkit-scrollbar-thumb {
        border-radius: 3px;
        background: rgba(15, 23, 42, .16);
      }

      /* ---------- 模块切换（分段控件 + 滑动拇指） ---------- */
      #${PANEL_ID} .__fr_module {
        position: relative;
        display: grid;
        grid-template-columns: 1fr 1fr;
        padding: 3px;
        border-radius: 11px;
        background: rgba(15, 23, 42, .06);
        margin-bottom: 12px;
      }

      #${PANEL_ID} .__fr_module_thumb {
        position: absolute;
        top: 3px;
        bottom: 3px;
        left: 3px;
        width: calc(50% - 3px);
        border-radius: 8px;
        background: #fff;
        box-shadow:
          0 1px 3px rgba(15, 23, 42, .14),
          0 0 0 .5px rgba(15, 23, 42, .05);
        transition: transform .38s var(--fr-ease);
        will-change: transform;
      }

      #${PANEL_ID} .__fr_module.is-ledger .__fr_module_thumb {
        transform: translateX(100%);
      }

      #${PANEL_ID} .__fr_module_btn {
        position: relative;
        z-index: 1;
        height: 30px;
        padding: 0 6px;
        border: 0;
        border-radius: 8px;
        background: transparent;
        color: var(--fr-ink2);
        font-size: 12.5px;
        font-weight: 600;
        letter-spacing: .01em;
        cursor: pointer;
        transition:
          color .2s ease,
          transform .12s ease;
      }

      #${PANEL_ID} .__fr_module_btn:active {
        transform: scale(.97);
      }

      #${PANEL_ID} .__fr_module_btn.is-active {
        color: var(--fr-ink);
        font-weight: 700;
      }

      /* ---------- 视图切换 ---------- */
      #${PANEL_ID} .__fr_view {
        animation: __fr_rise .34s var(--fr-ease) both;
      }

      #${PANEL_ID} .__fr_view[hidden] {
        display: none;
      }

      @keyframes __fr_rise {
        from {
          opacity: 0;
          transform: translateY(6px);
        }
        to {
          opacity: 1;
          transform: translateY(0);
        }
      }

      /* ---------- 小节标题 ---------- */
      #${PANEL_ID} .__fr_section_head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        margin-bottom: 7px;
      }

      #${PANEL_ID} .__fr_section_head_gap {
        margin-top: 12px;
      }

      #${PANEL_ID} .__fr_section_title {
        color: var(--fr-ink2);
        font-size: 11px;
        font-weight: 700;
        letter-spacing: .03em;
      }

      #${PANEL_ID} .__fr_section_hint {
        color: var(--fr-ink3);
        font-size: 10px;
        letter-spacing: .01em;
      }

      #${PANEL_ID} .__fr_custom_hint {
        display: none;
        color: var(--fr-ink2);
        font-size: 10px;
      }

      /* ---------- 常用区间 ---------- */
      #${PANEL_ID} .__fr_preset_grid {
        display: grid;
        grid-template-columns: repeat(6, minmax(0, 1fr));
        gap: 6px;
      }

      #${PANEL_ID} .__fly_report_preset_btn_v031 {
        height: 32px;
        padding: 0 4px;
        border: 1px solid var(--fr-line);
        border-radius: 9px;
        background: rgba(255, 255, 255, .86);
        color: var(--fr-ink2);
        font-family: inherit;
        font-size: 11.5px;
        font-weight: 600;
        white-space: nowrap;
        cursor: pointer;
        transition:
          background .18s ease,
          border-color .18s ease,
          color .18s ease,
          transform .12s ease;
      }

      #${PANEL_ID} .__fly_report_preset_btn_v031:hover {
        border-color: rgba(10, 108, 255, .28);
        color: var(--fr-accent);
      }

      #${PANEL_ID} .__fly_report_preset_btn_v031:active {
        transform: scale(.96);
      }

      #${PANEL_ID} .__fly_report_preset_btn_v031.is-active {
        border-color: rgba(10, 108, 255, .34);
        background: rgba(10, 108, 255, .1);
        color: var(--fr-accent);
        font-weight: 700;
      }

      /* ---------- 日期输入 ---------- */
      #${PANEL_ID} .__fr_date_grid {
        display: grid;
        grid-template-columns: 1fr auto 1fr;
        gap: 8px;
        align-items: center;
      }

      #${PANEL_ID} .__fr_date_sep {
        color: var(--fr-ink3);
        font-size: 12px;
      }

      #${PANEL_ID} .__fly_report_date_input_v031 {
        width: 100%;
        min-width: 0;
        height: 36px;
        padding: 0 10px;
        border: 1px solid var(--fr-line2);
        border-radius: 10px;
        outline: none;
        background: rgba(255, 255, 255, .92);
        color: var(--fr-ink);
        font-family: inherit;
        font-size: 13px;
        font-weight: 500;
        transition:
          border-color .18s ease,
          box-shadow .18s ease,
          background .18s ease;
      }

      #${PANEL_ID} .__fly_report_date_input_v031::placeholder {
        color: #a3adbb;
      }

      #${PANEL_ID} .__fly_report_date_input_v031:focus {
        border-color: rgba(10, 108, 255, .55);
        background: #fff;
        box-shadow: 0 0 0 3px rgba(10, 108, 255, .12);
      }

      /* ---------- 主按钮 ---------- */
      #${PANEL_ID} .__fr_primary {
        width: 100%;
        height: 40px;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 7px;
        margin-top: 12px;
        border: 0;
        border-radius: 11px;
        background: linear-gradient(180deg, #2488ff 0%, #0a6cff 100%);
        color: #fff;
        font-family: inherit;
        font-size: 13.5px;
        font-weight: 700;
        letter-spacing: .01em;
        cursor: pointer;
        box-shadow:
          0 8px 18px -8px rgba(10, 108, 255, .55),
          inset 0 1px 0 rgba(255, 255, 255, .22);
        transition:
          transform .12s ease,
          filter .18s ease,
          box-shadow .18s ease;
      }

      #${PANEL_ID} .__fr_primary:hover {
        filter: brightness(1.04);
      }

      #${PANEL_ID} .__fr_primary:active {
        transform: scale(.985) translateY(.5px);
        filter: brightness(.96);
        box-shadow:
          0 4px 10px -6px rgba(10, 108, 255, .45),
          inset 0 1px 2px rgba(0, 0, 0, .08);
      }

      #${PANEL_ID} .__fr_primary:disabled {
        background: #eef1f5;
        color: #9aa4b2;
        cursor: not-allowed;
        box-shadow: none;
        filter: none;
        transform: none;
      }

      /* 结账统计查询中：按钮保持主色，图标旋转 + 底部进度条 */
      #${PANEL_ID} #__fly_ledger_query_v120 {
        position: relative;
        overflow: hidden;
      }

      #${PANEL_ID} #__fly_ledger_query_v120.is-busy {
        background: linear-gradient(180deg, #2488ff 0%, #0a6cff 100%);
        color: #fff;
        cursor: progress;
        box-shadow:
          0 8px 18px -8px rgba(10, 108, 255, .55),
          inset 0 1px 0 rgba(255, 255, 255, .22);
        filter: none;
        transform: none;
      }

      #${PANEL_ID} #__fly_ledger_query_v120.is-busy .__fr_ledger_query_icon {
        animation: __fr_ledger_spin .9s linear infinite;
      }

      #${PANEL_ID} #__fly_ledger_query_v120.is-busy.is-indeterminate .__fr_ledger_query_bar {
        width: 38%;
        animation: __fr_ledger_bar 1.1s ease-in-out infinite;
      }

      #${PANEL_ID} #__fly_ledger_query_v120 .__fr_ledger_query_bar {
        position: absolute;
        left: 0;
        bottom: 0;
        width: 0%;
        height: 3px;
        border-radius: 0 3px 3px 0;
        background: rgba(255, 255, 255, .78);
        transition: width .28s ease;
        width: var(--fr-progress, 0%);
        pointer-events: none;
      }

      @keyframes __fr_ledger_spin {
        to {
          transform: rotate(360deg);
        }
      }

      @keyframes __fr_ledger_bar {
        0% {
          left: -38%;
        }
        100% {
          left: 100%;
        }
      }

      @media (prefers-reduced-motion: reduce) {
        #${PANEL_ID} #__fly_ledger_query_v120.is-busy .__fr_ledger_query_icon,
        #${PANEL_ID} #__fly_ledger_query_v120.is-busy.is-indeterminate .__fr_ledger_query_bar {
          animation: none;
        }

        #${PANEL_ID} #__fly_ledger_query_v120.is-busy.is-indeterminate .__fr_ledger_query_bar {
          width: 38%;
        }
      }

      /* ---------- 报表结果 ---------- */
      #${PANEL_ID} .__fr_results_wrap {
        margin-top: 14px;
        padding-top: 12px;
        border-top: 1px solid var(--fr-line);
      }

      #${PANEL_ID} .__fr_results_title {
        color: #44556b;
        font-size: 12px;
        font-weight: 700;
        letter-spacing: -.005em;
      }

      #${PANEL_ID} .__fr_result_list {
        display: flex;
        flex-direction: column;
        gap: 8px;
      }

      #${PANEL_ID} .__fly_report_result_row_v031 {
        display: grid;
        grid-template-columns: 18px 30px minmax(0, 1fr) auto;
        gap: 9px;
        align-items: center;
        min-height: 58px;
        padding: 9px 10px;
        border: 1px solid var(--fr-line);
        border-radius: 12px;
        background: rgba(251, 252, 254, .92);
        transition:
          border-color .18s ease,
          background .18s ease,
          box-shadow .18s ease;
      }

      #${PANEL_ID} .__fly_report_result_row_v031:hover {
        border-color: rgba(10, 108, 255, .22);
        background: #fff;
        box-shadow: 0 4px 14px -10px rgba(15, 23, 42, .22);
      }

      #${PANEL_ID} .__fly_report_select_v110 {
        width: 16px;
        height: 16px;
        margin: 0;
        accent-color: var(--fr-accent);
        cursor: pointer;
      }

      #${PANEL_ID} .__fly_report_result_icon_v031 {
        width: 30px;
        height: 30px;
        display: flex;
        align-items: center;
        justify-content: center;
        border-radius: 9px;
        background: rgba(10, 108, 255, .1);
        color: var(--fr-accent);
      }

      #${PANEL_ID} .__fly_report_result_title_v031 {
        color: var(--fr-ink);
        font-size: 13px;
        line-height: 1.35;
        font-weight: 650;
        letter-spacing: -.005em;
      }

      #${PANEL_ID} .__fly_report_result_detail_v031 {
        margin-top: 4px;
        color: var(--fr-ink2);
        font-size: 11px;
        line-height: 1.45;
      }

      #${PANEL_ID} .__fly_report_result_badge_v031 {
        display: inline-flex;
        align-items: center;
        margin-left: 6px;
        padding: 1px 7px;
        border-radius: 999px;
        font-size: 10px;
        line-height: 17px;
        font-weight: 700;
        vertical-align: 1px;
      }

      #${PANEL_ID} .__fly_report_actions_v024 {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 6px;
        white-space: nowrap;
      }

      #${PANEL_ID} .__fly_report_action_v031 {
        min-width: 64px;
        height: 30px;
        padding: 0 11px;
        border: 0;
        border-radius: 8px;
        background: rgba(10, 108, 255, .1);
        color: var(--fr-accent);
        font-family: inherit;
        font-size: 11.5px;
        font-weight: 700;
        white-space: nowrap;
        cursor: pointer;
        transition:
          background .18s ease,
          transform .12s ease;
      }

      #${PANEL_ID} .__fly_report_action_v031:hover {
        background: rgba(10, 108, 255, .16);
      }

      #${PANEL_ID} .__fly_report_action_v031:active {
        transform: scale(.95);
      }

      #${PANEL_ID} .__fly_report_action_v031.is-secondary {
        border: 1px solid rgba(255, 159, 10, .32);
        background: rgba(255, 159, 10, .1);
        color: #b25e00;
      }

      #${PANEL_ID} .__fly_report_action_v031.is-secondary:hover {
        background: rgba(255, 159, 10, .16);
      }

      #${PANEL_ID} .__fly_report_status_link_v024 {
        height: 28px;
        padding: 0 9px;
        border: 1px solid var(--fr-line2);
        border-radius: 8px;
        background: rgba(255, 255, 255, .7);
        color: var(--fr-ink2);
        font-family: inherit;
        font-size: 10.5px;
        font-weight: 600;
        white-space: nowrap;
        cursor: pointer;
        transition:
          background .18s ease,
          border-color .18s ease,
          color .18s ease,
          transform .12s ease;
      }

      #${PANEL_ID} .__fly_report_status_link_v024:hover {
        border-color: rgba(10, 108, 255, .3);
        background: rgba(10, 108, 255, .06);
        color: var(--fr-accent);
      }

      #${PANEL_ID} .__fly_report_status_link_v024:active {
        transform: scale(.95);
      }

      #${PANEL_ID} .__fly_report_action_v031:disabled {
        border: 1px solid var(--fr-line);
        background: #f2f4f7;
        color: #9aa4b2;
        cursor: not-allowed;
        box-shadow: none;
        transform: none;
      }

      #${PANEL_ID} button:disabled {
        cursor: not-allowed !important;
      }

      /* ---------- 结账统计 ---------- */
      #${PANEL_ID} .__fr_ledger_hero {
        padding: 1px 1px 0;
      }

      #${PANEL_ID} .__fr_ledger_hero_title {
        color: var(--fr-ink);
        font-size: 15px;
        line-height: 1.3;
        font-weight: 700;
        letter-spacing: -.012em;
      }

      #${PANEL_ID} .__fr_ledger_hero_desc {
        margin-top: 4px;
        color: var(--fr-ink3);
        font-size: 11px;
        line-height: 1.5;
      }

      #${PANEL_ID} .__fr_ledger_scope {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        margin-top: 10px;
      }

      #${PANEL_ID} .__fr_ledger_chip {
        padding: 3px 8px;
        border-radius: 999px;
        background: var(--fr-fill);
        box-shadow: inset 0 0 0 .5px var(--fr-line);
        color: var(--fr-ink2);
        font-size: 10.5px;
        font-weight: 600;
        line-height: 1.4;
        letter-spacing: .01em;
      }

      #${PANEL_ID} .__fr_ledger_result {
        display: flex;
        flex-direction: column;
        gap: 10px;
        margin-top: 12px;
      }

      #${PANEL_ID} .__fr_ledger_hint {
        padding: 16px 12px;
        border: 1px solid var(--fr-line);
        border-radius: 12px;
        background: rgba(244, 246, 250, .7);
        color: var(--fr-ink3);
        font-size: 11.5px;
        line-height: 1.55;
        text-align: center;
      }

      #${PANEL_ID} .__fr_ledger_card {
        overflow: hidden;
        border: 1px solid var(--fr-line);
        border-radius: 14px;
        background: linear-gradient(180deg, rgba(255, 255, 255, .94) 0%, rgba(248, 250, 253, .94) 100%);
        box-shadow:
          0 1px 2px rgba(15, 23, 42, .04),
          inset 0 1px 0 rgba(255, 255, 255, .8);
      }

      #${PANEL_ID} .__fr_ledger_card_head {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: 8px;
        padding: 10px 12px 6px;
      }

      #${PANEL_ID} .__fr_ledger_card_name {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        color: var(--fr-ink);
        font-size: 12.5px;
        font-weight: 700;
        letter-spacing: .01em;
      }

      #${PANEL_ID} .__fr_ledger_card_name::before {
        content: "";
        width: 6px;
        height: 6px;
        border-radius: 50%;
        background: var(--fr-accent);
        box-shadow: 0 0 0 3px rgba(10, 108, 255, .12);
      }

      #${PANEL_ID} .__fr_ledger_card_date {
        color: var(--fr-ink3);
        font-size: 10.5px;
        letter-spacing: .01em;
      }

      #${PANEL_ID} .__fr_ledger_grid {
        display: grid;
        grid-template-columns: minmax(0, 1.08fr) minmax(0, 1.44fr) minmax(0, .48fr);
        align-items: center;
        column-gap: 8px;
        padding: 0 12px;
      }

      #${PANEL_ID} .__fr_ledger_thead {
        padding-bottom: 6px;
        color: var(--fr-ink3);
        font-size: 10px;
        font-weight: 600;
        letter-spacing: .04em;
      }

      #${PANEL_ID} .__fr_ledger_thead span:nth-child(2),
      #${PANEL_ID} .__fr_ledger_thead span:nth-child(3) {
        text-align: right;
      }

      #${PANEL_ID} .__fr_ledger_row {
        min-height: 38px;
        padding-top: 8px;
        padding-bottom: 8px;
        border-top: 1px solid var(--fr-line);
        transition: background .16s ease;
      }

      #${PANEL_ID} .__fr_ledger_row:hover {
        background: rgba(10, 108, 255, .03);
      }

      #${PANEL_ID} .__fr_ledger_branch {
        display: flex;
        align-items: center;
        gap: 5px;
        min-width: 0;
      }

      #${PANEL_ID} .__fr_ledger_branch_name {
        overflow: hidden;
        color: var(--fr-ink);
        font-size: 12px;
        font-weight: 600;
        white-space: nowrap;
        text-overflow: ellipsis;
      }

      #${PANEL_ID} .__fr_ledger_branch_code {
        flex: 0 0 auto;
        padding: 1px 5px;
        border-radius: 5px;
        background: rgba(15, 23, 42, .06);
        color: var(--fr-ink3);
        font-size: 9.5px;
        font-weight: 700;
        letter-spacing: .02em;
      }

      #${PANEL_ID} .__fr_ledger_amount {
        display: flex;
        align-items: baseline;
        justify-content: flex-end;
        gap: 5px;
        min-width: 0;
        text-align: right;
        white-space: nowrap;
      }

      #${PANEL_ID} .__fr_ledger_amount_val {
        color: var(--fr-ink);
        font-size: 13.5px;
        font-weight: 700;
        letter-spacing: -.01em;
        font-variant-numeric: tabular-nums;
      }

      #${PANEL_ID} .__fr_ledger_amount_wan {
        flex: 0 0 auto;
        min-width: 53px;
        color: var(--fr-ink3);
        font-size: 10.5px;
        font-weight: 600;
        line-height: 1.2;
        letter-spacing: 0;
        text-align: right;
        font-variant-numeric: tabular-nums;
      }

      #${PANEL_ID} .__fr_ledger_total {
        border-top: 1px solid var(--fr-line2);
        background: linear-gradient(180deg, rgba(10, 108, 255, .06) 0%, rgba(10, 108, 255, .025) 100%);
      }

      #${PANEL_ID} .__fr_ledger_total:hover {
        background: linear-gradient(180deg, rgba(10, 108, 255, .06) 0%, rgba(10, 108, 255, .025) 100%);
      }

      #${PANEL_ID} .__fr_ledger_total .__fr_ledger_branch_name {
        font-weight: 700;
      }

      #${PANEL_ID} .__fr_ledger_total .__fr_ledger_amount_val {
        color: var(--fr-accent);
      }

      #${PANEL_ID} .__fr_ledger_total .__fr_ledger_amount_wan {
        color: rgba(10, 108, 255, .72);
      }

      #${PANEL_ID} .__fr_ledger_people {
        color: var(--fr-ink);
        font-size: 14px;
        font-weight: 650;
        text-align: right;
        white-space: nowrap;
      }

      #${PANEL_ID} .__fr_ledger_people_unit {
        margin-left: 2px;
        color: var(--fr-ink3);
        font-size: 10px;
        font-weight: 500;
      }

      #${PANEL_ID} .__fr_ledger_error {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 12px;
        border: 1px solid rgba(255, 59, 48, .22);
        border-radius: 12px;
        background: rgba(255, 59, 48, .06);
        color: #b42318;
        font-size: 11.5px;
        line-height: 1.5;
        word-break: break-word;
      }

      #${PANEL_ID} .__fr_ledger_retry {
        flex: 0 0 auto;
        height: 28px;
        padding: 0 11px;
        border: 0;
        border-radius: 8px;
        background: rgba(255, 59, 48, .12);
        color: #b42318;
        font-family: inherit;
        font-size: 11px;
        font-weight: 700;
        cursor: pointer;
        transition:
          background .18s ease,
          transform .12s ease;
      }

      #${PANEL_ID} .__fr_ledger_retry:hover {
        background: rgba(255, 59, 48, .2);
      }

      #${PANEL_ID} .__fr_ledger_retry:active {
        transform: scale(.95);
      }

      #${PANEL_ID} .__fr_ledger_copy_row {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 8px;
        margin-top: 12px;
      }

      #${PANEL_ID} .__fr_ledger_copy_row[hidden] {
        display: none;
      }

      #${PANEL_ID} .__fr_ledger_copy {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        width: 100%;
        height: 38px;
        padding: 0 10px;
        border: 1px solid var(--fr-line2);
        border-radius: 11px;
        background: rgba(255, 255, 255, .92);
        color: var(--fr-ink);
        font-size: 12.5px;
        font-weight: 650;
        letter-spacing: .01em;
        white-space: nowrap;
        cursor: pointer;
        box-shadow:
          0 1px 2px rgba(15, 23, 42, .04),
          inset 0 1px 0 rgba(255, 255, 255, .9);
        transition:
          background .18s ease,
          border-color .18s ease,
          color .18s ease,
          box-shadow .18s ease,
          transform .14s var(--fr-ease);
      }

      #${PANEL_ID} .__fr_ledger_copy svg {
        flex: 0 0 auto;
        color: var(--fr-accent);
      }

      #${PANEL_ID} .__fr_ledger_copy:hover {
        border-color: rgba(15, 23, 42, .2);
        background: #fff;
        box-shadow: 0 2px 8px rgba(15, 23, 42, .07);
      }

      #${PANEL_ID} .__fr_ledger_copy:active {
        transform: scale(.98);
      }

      #${PANEL_ID} .__fr_ledger_copy.is-copied {
        border-color: rgba(52, 199, 89, .45);
        background: rgba(52, 199, 89, .1);
        color: #1d7a37;
      }

      #${PANEL_ID} .__fr_ledger_copy.is-copied svg {
        color: #1d7a37;
      }

      #${PANEL_ID} .__fr_ledger_copy.is-copy-failed {
        border-color: rgba(255, 59, 48, .4);
        background: rgba(255, 59, 48, .07);
        color: #b42318;
      }

      #${PANEL_ID} .__fr_ledger_copy.is-copy-failed svg {
        color: #b42318;
      }

      /* 骨架屏（查询中） */
      #${PANEL_ID} .__fr_skel_head {
        height: 10px;
        width: 92px;
        margin: 12px 12px 10px;
        border-radius: 5px;
        background: rgba(15, 23, 42, .07);
      }

      #${PANEL_ID} .__fr_skel_row {
        height: 12px;
        margin: 0 12px 12px;
        border-radius: 6px;
        background: linear-gradient(90deg, rgba(15, 23, 42, .06) 0%, rgba(15, 23, 42, .12) 50%, rgba(15, 23, 42, .06) 100%);
        background-size: 200% 100%;
        animation: __fr_shimmer 1.4s ease-in-out infinite;
      }

      #${PANEL_ID} .__fr_skel_row:nth-child(2) {
        width: 88%;
      }

      #${PANEL_ID} .__fr_skel_row:nth-child(3) {
        width: 76%;
      }

      @keyframes __fr_shimmer {
        from {
          background-position: 100% 0;
        }
        to {
          background-position: -100% 0;
        }
      }

      /* ---------- 底部状态条 ---------- */
      #${PANEL_ID} .__fr_status {
        margin-top: 12px;
        padding: 9px 11px;
        border: 1px solid var(--fr-line);
        border-radius: 10px;
        background: rgba(244, 246, 250, .8);
        color: var(--fr-ink2);
        font-size: 11.5px;
        line-height: 1.55;
        word-break: break-word;
        transition:
          background .2s ease,
          border-color .2s ease,
          color .2s ease;
      }

      /* ---------- 减弱动效 / 减弱透明 ---------- */
      @media (prefers-reduced-motion: reduce) {
        #${PANEL_ID} .__fr_view,
        #${PANEL_ID} .__fr_module_thumb,
        #${PANEL_ID} .__fr_skel_row {
          animation: none !important;
          transition: none !important;
        }

        #${PANEL_ID} button:active {
          transform: none !important;
        }
      }

      @media (prefers-reduced-transparency: reduce) {
        #${PANEL_ID} .__fr_head {
          background: #f5f7fa;
          -webkit-backdrop-filter: none;
          backdrop-filter: none;
        }

        #${PANEL_ID} .__fr_ledger_card {
          background: #fff;
        }
      }
    `;


    panel.appendChild(
      style
    );

    document.body.appendChild(
      panel
    );

    const dragHandle =
      panel.querySelector(
        "#__fly_report_drag_handle_v031"
      );

    const closeButton =
      panel.querySelector(
        "#__fly_report_close_v031"
      );

    const presetButtons =
      Array.from(
        panel.querySelectorAll(
          "[data-preset-range]"
        )
      );

    const startInput =
      panel.querySelector(
        "#__fly_report_start_v031"
      );

    const endInput =
      panel.querySelector(
        "#__fly_report_end_v031"
      );

    const customHint =
      panel.querySelector(
        "#__fly_report_custom_hint_v031"
      );

    const queryButton =
      panel.querySelector(
        "#__fly_report_query_v031"
      );

    const resultList =
      panel.querySelector(
        "#__fly_report_result_list_v031"
      );

    const status =
      panel.querySelector(
        "#__fly_report_status_v031"
      );

    const moduleSwitch =
      panel.querySelector(
        "#__fly_report_module_switch_v120"
      );

    const moduleButtons =
      Array.from(
        panel.querySelectorAll(
          "[data-module]"
        )
      );

    const exportView =
      panel.querySelector(
        "#__fly_report_view_export_v120"
      );

    const ledgerView =
      panel.querySelector(
        "#__fly_report_view_ledger_v120"
      );

    const ledgerQueryButton =
      panel.querySelector(
        "#__fly_ledger_query_v120"
      );

    const ledgerResult =
      panel.querySelector(
        "#__fly_ledger_result_v120"
      );

    const ledgerCopyRow =
      panel.querySelector(
        "#__fly_ledger_copy_v121"
      );

    const ledgerCopyTextButton =
      panel.querySelector(
        "#__fly_ledger_copy_text_v121"
      );

    const ledgerCopyImageButton =
      panel.querySelector(
        "#__fly_ledger_copy_image_v121"
      );

    let ledgerCopyTextTimer =
      0;

    let ledgerCopyImageTimer =
      0;

    let activePreset =
      "";

    let activeModule =
      "export";

    let queryBusy =
      false;

    let singleQueryBusy =
      false;

    let ledgerBusy =
      false;

    let ledgerProgress = {
      done:
        0,
      total:
        0
    };

    let ledgerState =
      null;

    const reportStates = {
      income:
        null,
      recon:
        null,
      addItems:
        null
    };

    const savedSelection =
      GM_getValue(
        REPORT_SELECTION_KEY,
        null
      );

    const selectedReports =
      new Set(
        Array.isArray(
          savedSelection
        )
          ? savedSelection.filter(
              key =>
                REPORT_ORDER.includes(
                  key
                )
            )
          : REPORT_ORDER
      );

    function setStatus(
      message,
      type =
        "normal"
    ) {
      status.textContent =
        message;

      status.style.borderColor =
        type === "success"
          ? "rgba(52, 199, 89, .32)"
          : type === "error"
            ? "rgba(255, 59, 48, .3)"
            : "var(--fr-line)";

      status.style.background =
        type === "success"
          ? "rgba(52, 199, 89, .08)"
          : type === "error"
            ? "rgba(255, 59, 48, .06)"
            : "rgba(244, 246, 250, .8)";

      status.style.color =
        type === "success"
          ? "#1d7a37"
          : type === "error"
            ? "#b42318"
            : "var(--fr-ink2)";
    }

    function getPresetRange(
      preset
    ) {
      const today =
        getChinaToday();

      switch (preset) {
        case "month":
          return {
            startDate:
              getChinaMonthStart(),
            endDate:
              today
          };

        case "yesterday": {
          const yesterday =
            getChinaYesterday();

          return {
            startDate:
              yesterday,
            endDate:
              yesterday
          };
        }

        case "lastMonth":
          return getChinaLastMonthRange();

        case "quarter":
          return {
            startDate:
              getChinaQuarterStart(),
            endDate:
              today
          };

        case "year":
          return {
            startDate:
              getChinaYearStart(),
            endDate:
              today
          };

        case "today":
        default:
          return {
            startDate:
              today,
            endDate:
              today
          };
      }
    }

    function renderPresetState(
      preset
    ) {
      activePreset =
        preset || "";

      presetButtons.forEach(
        button => {
          button.classList.toggle(
            "is-active",
            cleanText(
              button.dataset
                .presetRange
            ) ===
              activePreset
          );
        }
      );

      customHint.style.display =
        activePreset
          ? "none"
          : "inline";
    }

    function setDateRange(
      startDate,
      endDate
    ) {
      startInput.value =
        parseFlexibleDate(
          startDate
        ) || "";

      endInput.value =
        parseFlexibleDate(
          endDate
        ) || "";
    }

    function normalizeDateInputs(
      showError =
        false
    ) {
      const startDate =
        parseFlexibleDate(
          startInput.value
        );

      const endDate =
        parseFlexibleDate(
          endInput.value
        );

      if (!startDate) {
        if (showError) {
          setStatus(
            "开始日期格式无法识别。",
            "error"
          );
        }
        return null;
      }

      if (!endDate) {
        if (showError) {
          setStatus(
            "结束日期格式无法识别。",
            "error"
          );
        }
        return null;
      }

      if (
        diffDays(
          startDate,
          endDate
        ) < 0
      ) {
        if (showError) {
          setStatus(
            "开始日期不能晚于结束日期。",
            "error"
          );
        }
        return null;
      }

      startInput.value =
        startDate;

      endInput.value =
        endDate;

      return {
        startDate,
        endDate
      };
    }

    function getTone(
      state
    ) {
      const kind =
        state?.kind ||
        "idle";

      if (
        kind === "ready"
      ) {
        return {
          text:
            "可导出",
          background:
            "#eaf8ee",
          color:
            "#2b9147"
        };
      }

      if (
        kind === "empty"
      ) {
        return {
          text:
            "无数据",
          background:
            "#f1f4f7",
          color:
            "#7e8b9c"
        };
      }

      if (
        kind === "error"
      ) {
        return {
          text:
            "失败",
          background:
            "#fff0ef",
          color:
            "#cf3f35"
        };
      }

      if (
        kind === "querying"
      ) {
        return {
          text:
            "查询中",
          background:
            "#eef5ff",
          color:
            "#1677ff"
        };
      }

      if (
        kind === "generating" ||
        kind === "preparing"
      ) {
        return {
          text:
            "生成中",
          background:
            "#fff6e7",
          color:
            "#b56a00"
        };
      }

      if (
        kind === "refresh"
      ) {
        return {
          text:
            "待获取",
          background:
            "#fff6e7",
          color:
            "#b56a00"
        };
      }

      return {
        text:
          "待查询",
        background:
          "#f1f4f7",
        color:
          "#8794a5"
      };
    }

    function getReportDetail(
      key,
      state
    ) {
      if (!state) {
        if (
          key === "addItems"
        ) {
          return "查询到数据后自动生成下载文件";
        }

        if (
          key === "recon"
        ) {
          return "单位代码为空 · 超1080天自动分段";
        }

        return "查询后可直接导出";
      }

      switch (
        state.kind
      ) {
        case "querying":
          return (
            state.detail ||
            "正在查询..."
          );

        case "preparing":
          return `${state.total || 0} 条数据 · 正在准备生成任务`;

        case "generating":
          return `${state.total || 0} 条数据 · 正在等待下载文件生成`;

        case "refresh":
          return `${state.total || 0} 条数据 · 15秒内尚未生成`;

        case "empty":
          return `${state.startDate} ～ ${state.endDate} · 0 条数据`;

        case "error":
          return (
            state.message ||
            "查询失败"
          );

        case "ready":
          if (
            key === "recon"
          ) {
            const segments =
              Array.isArray(
                state.segments
              )
                ? state.segments
                : [];

            const totalRows =
              segments.reduce(
                (
                  total,
                  item
                ) =>
                  total +
                  Number(
                    item.total || 0
                  ),
                0
              );

            return (
              `${state.startDate} ～ ${state.endDate} · ${totalRows} 条数据` +
              (
                segments.length > 1
                  ? ` · ${segments.length} 个有效时段`
                  : ""
              )
            );
          }

          return `${state.startDate} ～ ${state.endDate} · ${state.total || 0} 条数据`;

        default:
          return "等待处理...";
      }
    }

    function getActionConfig(
      key,
      state
    ) {
      if (!state) {
        return {
          text:
            "查询",
          disabled:
            false,
          action:
            `${key}-query`
        };
      }

      if (
        state.kind ===
        "ready"
      ) {
        return {
          text:
            key === "recon" &&
            Array.isArray(
              state.segments
            ) &&
            state.segments.length > 1
              ? `导出(${state.segments.length})`
              : "导出",
          disabled:
            false,
          action:
            `${key}-export`
        };
      }

      if (
        key === "addItems" &&
        state.kind ===
          "refresh"
      ) {
        return {
          text:
            "重新获取",
          disabled:
            false,
          action:
            "addItems-refresh",
          secondary:
            true
        };
      }

      if (
        state.kind ===
          "querying"
      ) {
        return {
          text:
            "查询中...",
          disabled:
            true,
          action:
            ""
        };
      }

      if (
        state.kind ===
          "preparing" ||
        state.kind ===
          "generating"
      ) {
        return {
          text:
            "生成中...",
          disabled:
            true,
          action:
            ""
        };
      }

      if (
        state.kind ===
          "empty"
      ) {
        return {
          text:
            "重查",
          disabled:
            false,
          action:
            `${key}-query`,
          secondary:
            true
        };
      }

      if (
        state.kind ===
          "error"
      ) {
        return {
          text:
            "重试",
          disabled:
            false,
          action:
            `${key}-query`,
          secondary:
            true
        };
      }

      return {
        text:
          "查询",
        disabled:
          false,
        action:
          `${key}-query`
      };
    }

    function renderResults() {
      const keys =
        REPORT_ORDER;

      resultList.innerHTML =
        keys
          .map(
            key => {
              const state =
                reportStates[
                  key
                ];

              const tone =
                getTone(
                  state
                );

              const action =
                getActionConfig(
                  key,
                  state
                );

              const iconPath =
                key === "income"
                  ? '<path d="M6 4h12v16H6V4Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M9 8h6M9 12h6M9 16h4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>'
                  : key === "recon"
                    ? '<path d="M5 5h14v14H5V5Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="m8 12 2.4 2.4L16 9" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>'
                    : '<path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><circle cx="12" cy="12" r="8" stroke="currentColor" stroke-width="1.7"/>';

              return `
                <div
                  class="__fly_report_result_row_v031"
                  data-result-report="${key}"
                >
                  <input
                    type="checkbox"
                    class="__fly_report_select_v110"
                    data-report-select="${key}"
                    title="勾选后参与批量查询"
                    ${selectedReports.has(key) ? "checked" : ""}
                  >

                  <div class="__fly_report_result_icon_v031">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
                      xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
                      ${iconPath}
                    </svg>
                  </div>

                  <div style="min-width:0;">
                    <div class="__fly_report_result_title_v031">
                      ${REPORT_MODULES[key].name}
                      <span
                        class="__fly_report_result_badge_v031"
                        style="
                          background:${tone.background};
                          color:${tone.color};
                        "
                      >${tone.text}</span>
                    </div>

                    <div class="__fly_report_result_detail_v031">
                      ${getReportDetail(
                        key,
                        state
                      )}
                    </div>
                  </div>

                  <div class="__fly_report_actions_v024">
                    ${
                      key === "addItems"
                        ? `
                          <button
                            type="button"
                            class="__fly_report_status_link_v024"
                            data-action="addItems-status"
                            title="打开Fly下载中心，查看客户加选项目报表任务状态"
                          >查看状态</button>
                        `
                        : ""
                    }

                    <button
                      type="button"
                      class="__fly_report_action_v031${action.secondary ? " is-secondary" : ""}"
                      ${action.action ? `data-action="${action.action}"` : ""}
                      ${action.disabled ? "disabled" : ""}
                    >${action.text}</button>
                  </div>
                </div>
              `;
            }
          )
          .join("");

      bindResultActions();
      updateBatchButton();
    }

    function invalidateAllStates() {
      reportStates.income =
        null;

      reportStates.recon =
        null;

      reportStates.addItems =
        null;

      renderResults();
    }

    function applyPreset(
      preset,
      {
        remember =
          true,
        invalidate =
          true
      } = {}
    ) {
      const allowed = [
        "today",
        "month",
        "yesterday",
        "lastMonth",
        "quarter",
        "year"
      ];

      const normalized =
        allowed.includes(
          preset
        )
          ? preset
          : "today";

      const range =
        getPresetRange(
          normalized
        );

      setDateRange(
        range.startDate,
        range.endDate
      );

      renderPresetState(
        normalized
      );

      if (remember) {
        GM_setValue(
          PRESET_RANGE_KEY,
          normalized
        );
      }

      if (invalidate) {
        invalidateAllStates();
        setStatus(
          "日期条件已变更，请重新查询已选报表或单独查询。"
        );
      }
    }

    function markCustomRange() {
      if (!activePreset) {
        return;
      }

      renderPresetState(
        ""
      );
    }

    // -------------------- 结账统计模块 --------------------

    function formatLedgerMoney(
      value
    ) {
      return (
        "¥" +
        toFiniteNumber(
          value
        ).toLocaleString(
          "zh-CN",
          {
            minimumFractionDigits:
              2,
            maximumFractionDigits:
              2
          }
        )
      );
    }

    function formatLedgerCount(
      value
    ) {
      return toFiniteNumber(
        value
      ).toLocaleString(
        "zh-CN"
      );
    }

    /*
     * 金额换算成万元（固定两位小数，如 9.13万 / 218.15万）。
     * 单元格里靠固定宽度 + 右对齐，让各行金额和万元列都各自对齐。
     */
    function formatLedgerWan(
      value
    ) {
      const cents =
        Math.round(
          toFiniteNumber(
            value
          ) * 100
        );

      return (
        (
          cents /
          1000000
        ).toFixed(2) + "万"
      );
    }

    function getLedgerPeriodTotal(
      state,
      periodKey
    ) {
      let cents =
        0;

      let people =
        0;

      LEDGER_BRANCHES.forEach(
        branch => {
          const item =
            state?.data?.[
              periodKey
            ]?.[branch.code] ||
            {};

          cents +=
            Math.round(
              toFiniteNumber(
                item.amount
              ) * 100
            );

          people +=
            toFiniteNumber(
              item.people
            );
        }
      );

      return {
        amount:
          cents / 100,
        people
      };
    }

    function getLedgerAmountHtml(
      value
    ) {
      return `
        <div class="__fr_ledger_amount">
          <span class="__fr_ledger_amount_val">${formatLedgerMoney(
            value
          )}</span>
          <span class="__fr_ledger_amount_wan">${formatLedgerWan(
            value
          )}</span>
        </div>
      `;
    }

    function getLedgerRangeText(
      range
    ) {
      const start =
        cleanText(
          range?.startDate
        );

      const end =
        cleanText(
          range?.endDate
        );

      return start ===
        end
        ? start
        : `${start} ~ ${end}`;
    }

    /*
     * 微信群文案里的金额格式：9.03万 / 0万 / 422.57万。
     * 整数万的 .00 直接省掉（0.00万 -> 0万），有小数则保留两位。
     */
    function formatLedgerWanShort(
      value
    ) {
      const cents =
        Math.round(
          toFiniteNumber(
            value
          ) * 100
        );

      let text =
        (
          cents /
          1000000
        ).toFixed(2);

      if (
        text.endsWith(
          ".00"
        )
      ) {
        text = text.slice(
          0,
          -3
        );
      }

      return `${text}万`;
    }

    function getLedgerCopyDateLabel(
      state
    ) {
      const raw =
        cleanText(
          state?.ranges?.today
            ?.endDate
        ) ||
        getChinaToday();

      const matched =
        /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(
          raw
        );

      if (!matched) {
        return raw;
      }

      return `${Number(
        matched[2]
      )}月${Number(
        matched[3]
      )}日`;
    }

    /*
     * 复制到剪贴板的文字：按微信群汇报口径，一行一家店。
     */
    function getLedgerCopyText(
      state
    ) {
      const lines = [
        `${getLedgerCopyDateLabel(state)}收入：`
      ];

      LEDGER_BRANCHES.forEach(
        branch => {
          const item =
            state?.data?.today?.[
              branch.code
            ] ||
            {};

          lines.push(
            `${branch.copyName}：${formatLedgerWanShort(
              item.amount
            )}，${Math.round(
              toFiniteNumber(
                item.people
              )
            )}人`
          );
        }
      );

      const todayTotal =
        getLedgerPeriodTotal(
          state,
          "today"
        );

      const monthTotal =
        getLedgerPeriodTotal(
          state,
          "month"
        );

      lines.push(
        `当日合计：${formatLedgerWanShort(
          todayTotal.amount
        )}`
      );

      lines.push(
        `当月累计：${formatLedgerWanShort(
          monthTotal.amount
        )}`
      );

      return lines.join(
        "\n"
      );
    }

    function copyTextToClipboard(
      text
    ) {
      return new Promise(
        resolve => {
          if (
            navigator.clipboard &&
            window.isSecureContext
          ) {
            navigator.clipboard
              .writeText(
                text
              )
              .then(
                () =>
                  resolve(
                    true
                  ),
                () => {
                  resolve(
                    legacyCopyText(
                      text
                    )
                  );
                }
              );

            return;
          }

          resolve(
            legacyCopyText(
              text
            )
          );
        }
      );
    }

    function legacyCopyText(
      text
    ) {
      try {
        const area =
          document.createElement(
            "textarea"
          );

        area.value =
          text;

        area.setAttribute(
          "readonly",
          ""
        );

        area.style.position =
          "fixed";

        area.style.top =
          "-9999px";

        area.style.opacity =
          "0";

        document.body.appendChild(
          area
        );

        area.select();

        area.setSelectionRange(
          0,
          area.value.length
        );

        const ok =
          document.execCommand(
            "copy"
          );

        area.remove();

        return ok;
      } catch (error) {
        return false;
      }
    }

    function resetLedgerCopyButton(
      button,
      defaultLabel
    ) {
      if (!button) {
        return;
      }

      button.classList.remove(
        "is-copied",
        "is-copy-failed"
      );

      const label =
        button.querySelector(
          "span"
        );

      if (label) {
        label.textContent =
          defaultLabel;
      }
    }

    function resetAllLedgerCopyButtons() {
      clearTimeout(
        ledgerCopyTextTimer
      );

      clearTimeout(
        ledgerCopyImageTimer
      );

      resetLedgerCopyButton(
        ledgerCopyTextButton,
        "复制文本"
      );

      resetLedgerCopyButton(
        ledgerCopyImageButton,
        "复制图片"
      );
    }

    function flashLedgerCopyButton(
      button,
      key,
      ok,
      okLabel,
      failLabel
    ) {
      if (!button) {
        return;
      }

      clearTimeout(
        key === "text"
          ? ledgerCopyTextTimer
          : ledgerCopyImageTimer
      );

      button.classList.toggle(
        "is-copied",
        ok
      );

      button.classList.toggle(
        "is-copy-failed",
        !ok
      );

      const label =
        button.querySelector(
          "span"
        );

      if (label) {
        label.textContent =
          ok
            ? okLabel
            : failLabel;
      }

      const defaultLabel =
        key === "text"
          ? "复制文本"
          : "复制图片";

      const timer =
        setTimeout(
          () => {
            resetLedgerCopyButton(
              button,
              defaultLabel
            );
          },
          2000
        );

      if (key === "text") {
        ledgerCopyTextTimer =
          timer;
      } else {
        ledgerCopyImageTimer =
          timer;
      }
    }

    async function handleLedgerTextCopy() {
      if (
        !ledgerState ||
        ledgerState.kind !==
          "ready"
      ) {
        return;
      }

      const ok =
        await copyTextToClipboard(
          getLedgerCopyText(
            ledgerState
          )
        );

      flashLedgerCopyButton(
        ledgerCopyTextButton,
        "text",
        ok,
        "已复制文本",
        "复制失败，请重试"
      );
    }

    function traceRoundedRect(
      ctx,
      x,
      y,
      width,
      height,
      radius
    ) {
      const r =
        Math.min(
          radius,
          width / 2,
          height / 2
        );

      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + width, y, x + width, y + height, r);
      ctx.arcTo(x + width, y + height, x, y + height, r);
      ctx.arcTo(x, y + height, x, y, r);
      ctx.arcTo(x, y, x + width, y, r);
      ctx.closePath();
    }

    function formatLedgerImageStamp() {
      const now =
        new Date();

      const pad =
        value =>
          String(
            value
          ).padStart(
            2,
            "0"
          );

      return `${now.getFullYear()}-${pad(
        now.getMonth() + 1
      )}-${pad(
        now.getDate()
      )} ${pad(
        now.getHours()
      )}:${pad(
        now.getMinutes()
      )}`;
    }

    /*
     * 把当前结账统计画成一张 750px 宽的 PNG 长图，
     * 样式与面板一致，方便直接贴到微信群。
     */
    function buildLedgerImageCanvas(
      state
    ) {
      const WIDTH =
        750;

      const PAD_X =
        36;

      const CARD_PAD =
        26;

      const FONT_STACK =
        "'PingFang SC', 'Microsoft YaHei', 'Hiragino Sans GB', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";

      const font =
        (
          weight,
          size
        ) =>
          `${weight} ${size}px ${FONT_STACK}`;

      const cards =
        LEDGER_PERIODS.map(
          period => {
            const range =
              state?.ranges?.[
                period.key
              ] || {};

            return {
              label:
                period.label,

              dateText:
                getLedgerRangeText(
                  range
                ),

              rows:
                LEDGER_BRANCHES.map(
                  branch => {
                    const item =
                      state?.data?.[
                        period.key
                      ]?.[branch.code] ||
                      {};

                    return {
                      name:
                        branch.name,

                      code:
                        branch.code,

                      amountText:
                        formatLedgerMoney(
                          item.amount
                        ),

                      wanText:
                        formatLedgerWan(
                          item.amount
                        ),

                      peopleText:
                        formatLedgerCount(
                          item.people
                        )
                    };
                  }
                ),

              total:
                getLedgerPeriodTotal(
                  state,
                  period.key
                )
            };
          }
        );

      const HEADER_H =
        140;

      const CARD_HEAD_H =
        98;

      const ROW_H =
        60;

      const TOTAL_H =
        62;

      const CARD_BOTTOM_PAD =
        10;

      const CARD_H =
        CARD_HEAD_H +
        ROW_H * 2 +
        TOTAL_H +
        CARD_BOTTOM_PAD;

      const CARD_GAP =
        20;

      const FOOTER_H =
        66;

      const HEIGHT =
        HEADER_H +
        cards.length *
          CARD_H +
        (cards.length - 1) *
          CARD_GAP +
        FOOTER_H;

      const canvas =
        document.createElement(
          "canvas"
        );

      canvas.width =
        WIDTH;

      canvas.height =
        HEIGHT;

      const ctx =
        canvas.getContext(
          "2d"
        );

      if (!ctx) {
        return null;
      }

      ctx.fillStyle =
        "#f2f5fa";

      ctx.fillRect(
        0,
        0,
        WIDTH,
        HEIGHT
      );

      const cardX =
        PAD_X;

      const cardW =
        WIDTH - PAD_X * 2;

      const innerX =
        cardX + CARD_PAD;

      const innerR =
        cardX + cardW - CARD_PAD;

      /*
       * 按实际字体测量列宽，保证「万元」和「人数」两列不互相挤压。
       */
      const peopleTexts = [];

      const wanTexts = [];

      cards.forEach(
        card => {
          card.rows.forEach(
            row => {
              peopleTexts.push(
                row.peopleText
              );

              wanTexts.push(
                row.wanText
              );
            }
          );

          peopleTexts.push(
            formatLedgerCount(
              card.total.people
            )
          );

          wanTexts.push(
            formatLedgerWan(
              card.total.amount
            )
          );
        }
      );

      let peopleTextWidth =
        0;

      peopleTexts.forEach(
        text => {
          ctx.font =
            font(
              700,
              26
            );

          peopleTextWidth =
            Math.max(
              peopleTextWidth,
              ctx.measureText(
                text
              ).width
            );
        }
      );

      ctx.font =
        font(
          500,
          17
        );

      const peopleUnitWidth =
        ctx.measureText(
          "人"
        ).width;

      const peopleColWidth =
        peopleTextWidth +
        peopleUnitWidth +
        3;

      let wanColWidth =
        0;

      ctx.font =
        font(
          600,
          19
        );

      wanTexts.forEach(
        text => {
          wanColWidth =
            Math.max(
              wanColWidth,
              ctx.measureText(
                text
              ).width
            );
        }
      );

      const peopleRight =
        innerR;

      const wanRight =
        peopleRight -
        peopleColWidth -
        14;

      const valRight =
        wanRight -
        wanColWidth -
        14;

      const todayText =
        cleanText(
          state?.ranges?.today
            ?.endDate
        ) || getChinaToday();

      ctx.textBaseline =
        "alphabetic";

      ctx.textAlign =
        "left";

      ctx.fillStyle =
        "#1b2433";

      ctx.font =
        font(
          700,
          36
        );

      ctx.fillText(
        "结账统计",
        PAD_X + 2,
        68
      );

      ctx.textAlign =
        "right";

      ctx.fillStyle =
        "#8b95a5";

      ctx.font =
        font(
          500,
          22
        );

      ctx.fillText(
        todayText,
        WIDTH - PAD_X - 2,
        64
      );

      ctx.textAlign =
        "left";

      ctx.fillStyle =
        "#8b95a5";

      ctx.font =
        font(
          500,
          19
        );

      ctx.fillText(
        "结账付款统计表 · 结账总金额　×　客户体检状况一览表 · 总条数",
        PAD_X + 2,
        108
      );

      let cardY =
        HEADER_H;

      cards.forEach(
        card => {
          traceRoundedRect(
            ctx,
            cardX,
            cardY,
            cardW,
            CARD_H,
            22
          );

          ctx.fillStyle =
            "#ffffff";

          ctx.fill();

          const totalTop =
            cardY +
            CARD_HEAD_H +
            ROW_H * 2;

          ctx.save();

          traceRoundedRect(
            ctx,
            cardX,
            cardY,
            cardW,
            CARD_H,
            22
          );

          ctx.clip();

          ctx.fillStyle =
            "#edf4ff";

          ctx.fillRect(
            cardX,
            totalTop,
            cardW,
            CARD_H -
              (totalTop -
                cardY)
          );

          ctx.restore();

          const headCenterY =
            cardY + 40;

          ctx.fillStyle =
            "#0a6cff";

          ctx.beginPath();

          ctx.arc(
            innerX + 6,
            headCenterY,
            5,
            0,
            Math.PI * 2
          );

          ctx.fill();

          ctx.textBaseline =
            "middle";

          ctx.textAlign =
            "left";

          ctx.fillStyle =
            "#1b2433";

          ctx.font =
            font(
              700,
              26
            );

          ctx.fillText(
            card.label,
            innerX + 22,
            headCenterY + 1
          );

          ctx.textAlign =
            "right";

          ctx.fillStyle =
            "#8b95a5";

          ctx.font =
            font(
              500,
              20
            );

          ctx.fillText(
            card.dateText,
            innerR,
            headCenterY + 1
          );

          const theadY =
            cardY + 78;

          ctx.fillStyle =
            "#8b95a5";

          ctx.font =
            font(
              600,
              18
            );

          ctx.textAlign =
            "left";

          ctx.fillText(
            "分院",
            innerX,
            theadY
          );

          ctx.textAlign =
            "right";

          ctx.fillText(
            "结账总金额",
            wanRight,
            theadY
          );

          ctx.fillText(
            "人数",
            peopleRight,
            theadY
          );

          card.rows.forEach(
            (
              row,
              index
            ) => {
              const rowTop =
                cardY +
                CARD_HEAD_H +
                index *
                  ROW_H;

              ctx.strokeStyle =
                "#eef1f5";

              ctx.lineWidth =
                1;

              ctx.beginPath();

              ctx.moveTo(
                innerX,
                rowTop + 0.5
              );

              ctx.lineTo(
                innerR,
                rowTop + 0.5
              );

              ctx.stroke();

              const cy =
                rowTop +
                ROW_H / 2;

              ctx.textBaseline =
                "middle";

              ctx.textAlign =
                "left";

              ctx.fillStyle =
                "#1b2433";

              ctx.font =
                font(
                  600,
                  23
                );

              ctx.fillText(
                row.name,
                innerX,
                cy
              );

              const nameWidth =
                ctx.measureText(
                  row.name
                ).width;

              ctx.font =
                font(
                  700,
                  16
                );

              const codeWidth =
                ctx.measureText(
                  row.code
                ).width;

              const chipW =
                codeWidth + 18;

              const chipH =
                24;

              const chipX =
                innerX +
                nameWidth +
                10;

              traceRoundedRect(
                ctx,
                chipX,
                cy - chipH / 2,
                chipW,
                chipH,
                7
              );

              ctx.fillStyle =
                "rgba(15, 23, 42, .06)";

              ctx.fill();

              ctx.fillStyle =
                "#8b95a5";

              ctx.textAlign =
                "center";

              ctx.fillText(
                row.code,
                chipX + chipW / 2,
                cy + 1
              );

              ctx.textAlign =
                "right";

              ctx.fillStyle =
                "#1b2433";

              ctx.font =
                font(
                  700,
                  26
                );

              ctx.fillText(
                row.amountText,
                valRight,
                cy + 1
              );

              ctx.fillStyle =
                "#8b95a5";

              ctx.font =
                font(
                  600,
                  19
                );

              ctx.fillText(
                row.wanText,
                wanRight,
                cy + 2
              );

              ctx.font =
                font(
                  500,
                  17
                );

              const unitWidth =
                ctx.measureText(
                  "人"
                ).width;

              ctx.fillText(
                "人",
                peopleRight,
                cy + 2
              );

              ctx.fillStyle =
                "#1b2433";

              ctx.font =
                font(
                  600,
                  26
                );

              ctx.fillText(
                row.peopleText,
                peopleRight -
                  unitWidth -
                  3,
                cy + 1
              );
            }
          );

          const totalY =
            totalTop +
            TOTAL_H / 2;

          ctx.strokeStyle =
            "#d5e2f7";

          ctx.lineWidth =
            1;

          ctx.beginPath();

          ctx.moveTo(
            innerX,
            totalTop + 0.5
          );

          ctx.lineTo(
            innerR,
            totalTop + 0.5
          );

          ctx.stroke();

          ctx.textBaseline =
            "middle";

          ctx.textAlign =
            "left";

          ctx.fillStyle =
            "#1b2433";

          ctx.font =
            font(
              700,
              24
            );

          ctx.fillText(
            "汇总",
            innerX,
            totalY + 1
          );

          ctx.textAlign =
            "right";

          ctx.fillStyle =
            "#0a6cff";

          ctx.font =
            font(
              700,
              26
            );

          ctx.fillText(
            formatLedgerMoney(
              card.total.amount
            ),
            valRight,
            totalY + 1
          );

          ctx.fillStyle =
            "rgba(10, 108, 255, .72)";

          ctx.font =
            font(
              600,
              19
            );

          ctx.fillText(
            formatLedgerWan(
              card.total.amount
            ),
            wanRight,
            totalY + 2
          );

          ctx.fillStyle =
            "#8b95a5";

          ctx.font =
            font(
              500,
              17
            );

          const totalUnitWidth =
            ctx.measureText(
              "人"
            ).width;

          ctx.fillText(
            "人",
            peopleRight,
            totalY + 2
          );

          ctx.fillStyle =
            "#1b2433";

          ctx.font =
            font(
              700,
              26
            );

          ctx.fillText(
            formatLedgerCount(
              card.total.people
            ),
            peopleRight -
              totalUnitWidth -
              3,
            totalY + 1
          );

          traceRoundedRect(
            ctx,
            cardX,
            cardY,
            cardW,
            CARD_H,
            22
          );

          ctx.strokeStyle =
            "#e2e8f1";

          ctx.lineWidth =
            1.5;

          ctx.stroke();

          cardY +=
            CARD_H +
            CARD_GAP;
        }
      );

      ctx.textBaseline =
        "middle";

      ctx.textAlign =
        "center";

      ctx.fillStyle =
        "#9aa4b3";

      ctx.font =
        font(
          500,
          18
        );

      ctx.fillText(
        `统计时间：${formatLedgerImageStamp()}`,
        WIDTH / 2,
        HEIGHT - 32
      );

      return canvas;
    }

    function ledgerCanvasToBlob(
      canvas
    ) {
      return new Promise(
        resolve => {
          try {
            canvas.toBlob(
              blob =>
                resolve(
                  blob || null
                ),
              "image/png"
            );
          } catch (error) {
            resolve(
              null
            );
          }
        }
      );
    }

    function downloadLedgerImage(
      blob,
      state
    ) {
      try {
        const todayText =
          cleanText(
            state?.ranges?.today
              ?.endDate
          ) || getChinaToday();

        const url =
          URL.createObjectURL(
            blob
          );

        const link =
          document.createElement(
            "a"
          );

        link.href =
          url;

        link.download = `结账统计-${todayText}.png`;

        link.style.display =
          "none";

        document.body.appendChild(
          link
        );

        link.click();

        link.remove();

        setTimeout(
          () =>
            URL.revokeObjectURL(
              url
            ),
          4000
        );

        return true;
      } catch (error) {
        return false;
      }
    }

    async function handleLedgerImageCopy() {
      if (
        !ledgerState ||
        ledgerState.kind !==
          "ready"
      ) {
        return;
      }

      const canvas =
        buildLedgerImageCanvas(
          ledgerState
        );

      const blob =
        canvas
          ? await ledgerCanvasToBlob(
              canvas
            )
          : null;

      if (!blob) {
        flashLedgerCopyButton(
          ledgerCopyImageButton,
          "image",
          false,
          "",
          "生成图片失败"
        );

        return;
      }

      let copied =
        false;

      try {
        if (
          navigator.clipboard &&
          typeof navigator
            .clipboard.write ===
            "function" &&
          typeof window
            .ClipboardItem ===
            "function"
        ) {
          await navigator.clipboard.write(
            [
              new ClipboardItem(
                {
                  "image/png":
                    blob
                }
              )
            ]
          );

          copied =
            true;
        }
      } catch (error) {
        copied =
          false;
      }

      if (copied) {
        flashLedgerCopyButton(
          ledgerCopyImageButton,
          "image",
          true,
          "已复制图片",
          "复制失败，请重试"
        );

        return;
      }

      /*
       * 浏览器不允许写图片剪贴板时，退一步直接下载 PNG，
       * 至少保证这张图能拿到手。
       */
      if (
        downloadLedgerImage(
          blob,
          ledgerState
        )
      ) {
        flashLedgerCopyButton(
          ledgerCopyImageButton,
          "image",
          true,
          "已下载图片",
          "复制失败，请重试"
        );

        return;
      }

      flashLedgerCopyButton(
        ledgerCopyImageButton,
        "image",
        false,
        "",
        "复制失败，请重试"
      );
    }

    function getLedgerSkeletonHtml() {
      return LEDGER_PERIODS.map(
        () => `
          <div class="__fr_ledger_card">
            <div class="__fr_skel_head"></div>
            <div class="__fr_skel_row"></div>
            <div class="__fr_skel_row"></div>
          </div>
        `
      ).join("");
    }

    function renderLedger() {
      if (!ledgerResult) {
        return;
      }

      const state =
        ledgerState;

      const canCopy =
        Boolean(
          state &&
            state.kind ===
              "ready"
        );

      if (ledgerCopyRow) {
        ledgerCopyRow.hidden =
          !canCopy;

        if (!canCopy) {
          resetAllLedgerCopyButtons();
        }
      }

      if (!state) {
        ledgerResult.innerHTML = `
          <div class="__fr_ledger_hint">
            点击上方「查询结账统计」<br>
            获取当天与本月的结账总金额、体检人数。
          </div>
        `;
        return;
      }

      if (
        state.kind ===
        "querying"
      ) {
        ledgerResult.innerHTML =
          getLedgerSkeletonHtml();
        return;
      }

      if (
        state.kind ===
        "error"
      ) {
        ledgerResult.innerHTML = `
          <div class="__fr_ledger_error">
            <div>${escapeHtmlText(
              state.message ||
              "查询失败"
            )}</div>
            <button
              type="button"
              class="__fr_ledger_retry"
              data-ledger-action="retry"
            >重试</button>
          </div>
        `;

        ledgerResult
          .querySelector(
            '[data-ledger-action="retry"]'
          )
          ?.addEventListener(
            "click",
            () => {
              void runLedgerQuery();
            }
          );

        return;
      }

      const ranges =
        state.ranges || {};

      ledgerResult.innerHTML =
        LEDGER_PERIODS.map(
          period => {
            const range =
              ranges[period.key] || {};

            const dateText =
              getLedgerRangeText(
                range
              );

            const total =
              getLedgerPeriodTotal(
                state,
                period.key
              );

            const rows =
              LEDGER_BRANCHES.map(
                branch => {
                  const item =
                    state.data?.[
                      period.key
                    ]?.[branch.code] ||
                    {};

                  return `
                    <div class="__fr_ledger_grid __fr_ledger_row">
                      <div class="__fr_ledger_branch">
                        <span class="__fr_ledger_branch_name">${escapeHtmlText(
                          branch.name
                        )}</span>
                        <span class="__fr_ledger_branch_code">${branch.code}</span>
                      </div>
                      ${getLedgerAmountHtml(
                        item.amount
                      )}
                      <div class="__fr_ledger_people">${formatLedgerCount(
                        item.people
                      )}<span class="__fr_ledger_people_unit">人</span></div>
                    </div>
                  `;
                }
              ).join("");

            return `
              <section class="__fr_ledger_card">
                <div class="__fr_ledger_card_head">
                  <span class="__fr_ledger_card_name">${period.label}</span>
                  <span class="__fr_ledger_card_date">${escapeHtmlText(
                    dateText
                  )}</span>
                </div>
                <div class="__fr_ledger_grid __fr_ledger_thead">
                  <span>分院</span>
                  <span>结账总金额</span>
                  <span>人数</span>
                </div>
                ${rows}
                <div class="__fr_ledger_grid __fr_ledger_row __fr_ledger_total">
                  <div class="__fr_ledger_branch">
                    <span class="__fr_ledger_branch_name">汇总</span>
                  </div>
                  ${getLedgerAmountHtml(
                    total.amount
                  )}
                  <div class="__fr_ledger_people">${formatLedgerCount(
                    total.people
                  )}<span class="__fr_ledger_people_unit">人</span></div>
                </div>
              </section>
            `;
          }
        ).join("");
    }

    function updateLedgerButton() {
      if (!ledgerQueryButton) {
        return;
      }

      const label =
        ledgerQueryButton.querySelector(
          "span"
        );

      const total =
        Math.max(
          0,
          Number(
            ledgerProgress.total
          ) || 0
        );

      const done =
        ledgerBusy
          ? Math.max(
              0,
              Math.min(
                Number(
                  ledgerProgress.done
                ) || 0,
                total
              )
            )
          : 0;

      const percent =
        total > 0
          ? Math.round(
              (done / total) *
                100
            )
          : 0;

      ledgerQueryButton.disabled =
        ledgerBusy;

      ledgerQueryButton.classList.toggle(
        "is-busy",
        ledgerBusy
      );

      ledgerQueryButton.style.cursor =
        ledgerBusy
          ? "progress"
          : "pointer";

      ledgerQueryButton.style.setProperty(
        "--fr-progress",
        ledgerBusy
          ? `${percent}%`
          : "0%"
      );

      ledgerQueryButton.classList.toggle(
        "is-indeterminate",
        ledgerBusy &&
          done <=
            0
      );

      if (label) {
        label.textContent =
          ledgerBusy
            ? total > 0 &&
              done > 0
              ? `查询中 ${done}/${total}`
              : "查询中…"
            : ledgerState &&
                ledgerState.kind ===
                  "ready"
              ? "重新查询结账统计"
              : "查询结账统计";
      }
    }

    async function runLedgerQuery() {
      if (ledgerBusy) {
        return;
      }

      ledgerBusy =
        true;

      ledgerProgress = {
        done:
          0,
        total:
          LEDGER_PERIODS.length *
          LEDGER_BRANCHES.length
      };

      ledgerState = {
        kind:
          "querying"
      };

      renderLedger();
      updateLedgerButton();

      try {
        const onRetry =
          createRetryHandler(
            setStatus
          );

        const snapshot =
          await withFlyTokenRetry(
            token =>
              fetchLedgerSnapshot(
                token,
                {
                  onRetry,

                  onProgress: (
                    periodLabel,
                    branch
                  ) => {
                    ledgerProgress = {
                      done:
                        Math.min(
                          ledgerProgress.done +
                            1,
                          ledgerProgress.total
                        ),
                      total:
                        ledgerProgress.total
                    };

                    updateLedgerButton();

                    if (
                      activeModule !==
                      "ledger"
                    ) {
                      return;
                    }

                    setStatus(
                      `正在查询结账统计：${periodLabel} · ${branch.name}（${branch.code}）...`
                    );
                  }
                }
              ),
            setStatus
          );

        ledgerState = {
          kind:
            "ready",
          ranges:
            snapshot.ranges,
          data:
            snapshot.data
        };
      } catch (error) {
        console.error(
          "[结账统计-查询]",
          error
        );

        ledgerState = {
          kind:
            "error",
          message:
            error?.message ||
            String(error)
        };

        setStatus(
          error?.message ||
            String(error),
          "error"
        );
      } finally {
        ledgerBusy =
          false;

        ledgerProgress = {
          done:
            0,
          total:
            0
        };

        renderLedger();
        updateLedgerButton();
      }
    }

    function setActiveModule(
      moduleKey,
      { silent = false } = {}
    ) {
      activeModule =
        moduleKey === "ledger"
          ? "ledger"
          : "export";

      moduleSwitch?.classList.toggle(
        "is-ledger",
        activeModule === "ledger"
      );

      moduleButtons.forEach(
        button => {
          const active =
            cleanText(
              button.dataset.module
            ) === activeModule;

          button.classList.toggle(
            "is-active",
            active
          );

          button.setAttribute(
            "aria-selected",
            active
              ? "true"
              : "false"
          );
        }
      );

      if (exportView) {
        exportView.hidden =
          activeModule !== "export";
      }

      if (ledgerView) {
        ledgerView.hidden =
          activeModule !== "ledger";
      }

      /*
       * 结账统计模块自带结果卡片与复制按钮，底部状态条只服务报表导出，
       * 这里直接收起，避免出现多余的一行提示。
       */
      if (status) {
        status.style.display =
          activeModule ===
          "ledger"
            ? "none"
            : "";
      }

      if (
        activeModule ===
        "ledger"
      ) {
        renderLedger();
        updateLedgerButton();

        if (!silent) {
          setStatus(
            ledgerState
              ? "结账统计：当天 + 本月 · X1 宝龙 / X7 玫瑰园。"
              : "结账统计固定统计当天与本月，只查 X1 宝龙 / X7 玫瑰园。"
          );
        }

        return;
      }

      if (!silent) {
        setStatus(
          "勾选常用报表后可批量查询，也可单独查询任意一张。"
        );
      }
    }

    function getSelectedReportKeys() {
      return REPORT_ORDER.filter(
        key =>
          selectedReports.has(
            key
          )
      );
    }

    function saveSelectedReports() {
      GM_setValue(
        REPORT_SELECTION_KEY,
        getSelectedReportKeys()
      );
    }

    function updateBatchButton() {
      const count =
        getSelectedReportKeys()
          .length;

      const label =
        queryButton.querySelector(
          "span"
        );

      if (
        !queryBusy
      ) {
        if (label) {
          label.textContent =
            count > 0
              ? `查询已选报表（${count}）`
              : "请选择报表";
        }

        queryButton.disabled =
          count === 0 ||
          singleQueryBusy;

        queryButton.style.opacity =
          queryButton.disabled
            ? ".58"
            : "1";

        queryButton.style.cursor =
          queryButton.disabled
            ? "not-allowed"
            : "pointer";
      }
    }

    function setQueryProgress(
      index,
      total,
      name
    ) {
      queryBusy =
        true;

      queryButton.disabled =
        true;

      queryButton.style.opacity =
        ".72";

      queryButton.style.cursor =
        "not-allowed";

      const label =
        queryButton.querySelector(
          "span"
        );

      if (label) {
        label.textContent =
          `查询中 ${index}/${total} · ${name}`;
      }
    }

    function finishQueryBusy() {
      queryBusy =
        false;

      updateBatchButton();
    }

    async function runIncomeQuery(
      dates
    ) {
      reportStates.income = {
        kind:
          "querying",
        startDate:
          dates.startDate,
        endDate:
          dates.endDate,
        detail:
          "正在查询收入确认表..."
      };

      renderResults();

      try {
        const onRetry =
          createRetryHandler(
            setStatus
          );

        const result =
          await withFlyTokenRetry(
            async token => {
              const body =
                buildIncomeBody(
                  token,
                  dates.startDate,
                  dates.endDate
                );

              return queryIncomeReport(
                token,
                body,
                onRetry
              );
            },
            setStatus
          );

        reportStates.income =
          result.total > 0
            ? {
                kind:
                  "ready",
                startDate:
                  dates.startDate,
                endDate:
                  dates.endDate,
                total:
                  result.total
              }
            : {
                kind:
                  "empty",
                startDate:
                  dates.startDate,
                endDate:
                  dates.endDate,
                total:
                  0
              };

        renderResults();

        return true;
      } catch (error) {
        console.error(
          "[收入确认表-查询]",
          error
        );

        reportStates.income = {
          kind:
            "error",
          startDate:
            dates.startDate,
          endDate:
            dates.endDate,
          message:
            error?.message ||
            String(error)
        };

        renderResults();

        return false;
      }
    }

    async function runReconQuery(
      dates
    ) {
      const periods =
        splitDateRange(
          dates.startDate,
          dates.endDate
        );

      reportStates.recon = {
        kind:
          "querying",
        startDate:
          dates.startDate,
        endDate:
          dates.endDate,
        detail:
          periods.length > 1
            ? `正在查询 1/${periods.length} 个时段...`
            : "正在查询体检对账报表..."
      };

      renderResults();

      const segments = [];

      try {
        const onRetry =
          createRetryHandler(
            setStatus
          );

        await withFlyTokenRetry(
          async token => {
            for (
              let index = 0;
              index <
                periods.length;
              index += 1
            ) {
              const period =
                periods[
                  index
                ];

              reportStates.recon = {
                kind:
                  "querying",
                startDate:
                  dates.startDate,
                endDate:
                  dates.endDate,
                detail:
                  periods.length > 1
                    ? `正在查询 ${index + 1}/${periods.length}：${period.startDate} ～ ${period.endDate}`
                    : `正在查询：${period.startDate} ～ ${period.endDate}`
              };

              renderResults();

              const body =
                buildReconBody(
                  period.startDate,
                  period.endDate
                );

              const result =
                await queryReconPeriod(
                  token,
                  body,
                  onRetry
                );

              if (
                result.total > 0
              ) {
                segments.push({
                  startDate:
                    period.startDate,
                  endDate:
                    period.endDate,
                  total:
                    result.total
                });
              }

              if (
                index <
                periods.length - 1
              ) {
                await sleep(
                  REPORT_SEGMENT_GAP_MS
                );
              }
            }
          },
          setStatus
        );

        reportStates.recon =
          segments.length > 0
            ? {
                kind:
                  "ready",
                startDate:
                  dates.startDate,
                endDate:
                  dates.endDate,
                segments
              }
            : {
                kind:
                  "empty",
                startDate:
                  dates.startDate,
                endDate:
                  dates.endDate,
                segments:
                  []
              };

        renderResults();

        return true;
      } catch (error) {
        console.error(
          "[体检对账报表-查询]",
          error
        );

        reportStates.recon = {
          kind:
            "error",
          startDate:
            dates.startDate,
          endDate:
            dates.endDate,
          message:
            error?.message ||
            String(error)
        };

        renderResults();

        return false;
      }
    }

    async function pollAddItemsUntilReady(
      state
    ) {
      const deadline =
        Date.now() +
        ADD_ITEMS_WAIT_MS;

      while (
        Date.now() <
        deadline
      ) {
        await sleep(
          ADD_ITEMS_POLL_INTERVAL_MS
        );

        if (
          reportStates.addItems !==
          state
        ) {
          return;
        }

        try {
          const rows =
            await withFlyTokenRetry(
              token =>
                queryDownloadList(
                  token,
                  createRetryHandler(
                    setStatus
                  )
                ),
              setStatus
            );

          const task =
            findAddItemsNewTask(
              rows,
              state
            );

          if (task) {
            state.taskId =
              cleanText(
                task.id
              );

            if (
              isAddItemsTaskReady(
                task
              )
            ) {
              state.kind =
                "ready";

              state.exportUrl =
                cleanText(
                  task.exportUrl
                );

              renderResults();

              setStatus(
                "✓ 客户加选项目下载文件已生成，可以导出。",
                "success"
              );

              return;
            }
          }
        } catch (error) {
          console.warn(
            "[客户加选项目-轮询下载中心]",
            error
          );
        }
      }

      if (
        reportStates.addItems ===
        state &&
        state.kind ===
          "generating"
      ) {
        state.kind =
          "refresh";

        renderResults();

        setStatus(
          "客户加选项目文件15秒内尚未生成，可点击“重新获取”继续检查。"
        );
      }
    }

    async function runAddItemsQuery(
      dates
    ) {
      reportStates.addItems = {
        kind:
          "querying",
        startDate:
          dates.startDate,
        endDate:
          dates.endDate,
        detail:
          "正在查询客户加选项目报表..."
      };

      renderResults();

      try {
        const onRetry =
          createRetryHandler(
            setStatus
          );

        const queryResult =
          await withFlyTokenRetry(
            async token => {
              const body =
                buildAddItemsBody(
                  token,
                  dates.startDate,
                  dates.endDate
                );

              const result =
                await queryAddItemsReport(
                  token,
                  body,
                  onRetry
                );

              return {
                result,
                uid:
                  getTokenUserInfo(
                    token
                  ).uid
              };
            },
            setStatus
          );

        if (
          queryResult.result.total <=
          0
        ) {
          reportStates.addItems = {
            kind:
              "empty",
            startDate:
              dates.startDate,
            endDate:
              dates.endDate,
            total:
              0
          };

          renderResults();

          return true;
        }

        reportStates.addItems = {
          kind:
            "preparing",
          startDate:
            dates.startDate,
          endDate:
            dates.endDate,
          total:
            queryResult.result.total,
          uid:
            queryResult.uid,
          baselineId:
            0,
          taskId:
            "",
          exportUrl:
            ""
        };

        renderResults();

        // 稍作停顿，避免查询接口与下载中心接口紧挨着触发。
        await sleep(
          350
        );

        const baselineRows =
          await withFlyTokenRetry(
            token =>
              queryDownloadList(
                token,
                onRetry
              ),
            setStatus
          );

        const baselineId =
          getAddItemsBaselineId(
            baselineRows,
            queryResult.uid
          );

        const state = {
          kind:
            "generating",
          startDate:
            dates.startDate,
          endDate:
            dates.endDate,
          total:
            queryResult.result.total,
          uid:
            queryResult.uid,
          baselineId,
          taskId:
            "",
          exportUrl:
            ""
        };

        reportStates.addItems =
          state;

        renderResults();

        await sleep(
          350
        );

        let submissionUncertain =
          false;

        try {
          await withFlyTokenRetry(
            token => {
              const body =
                buildAddItemsBody(
                  token,
                  dates.startDate,
                  dates.endDate
                );

              return submitAddItemsExportOnce(
                token,
                body
              );
            },
            setStatus
          );
        } catch (error) {
          if (
            error?.networkError ||
            /超时|网络/i.test(
              cleanText(
                error?.message
              )
            )
          ) {
            submissionUncertain =
              true;

            console.warn(
              "[客户加选项目-提交结果未确认]",
              error
            );
          } else {
            reportStates.addItems = {
              kind:
                "error",
              startDate:
                dates.startDate,
              endDate:
                dates.endDate,
              message:
                error?.message ||
                String(error)
            };

            renderResults();

            return false;
          }
        }

        if (
          reportStates.addItems !==
          state
        ) {
          return false;
        }

        if (
          submissionUncertain
        ) {
          setStatus(
            "客户加选项目导出任务提交结果未确认，为避免重复提交，将直接检查下载中心。"
          );
        }

        void pollAddItemsUntilReady(
          state
        );

        return true;
      } catch (error) {
        console.error(
          "[客户加选项目报表-查询]",
          error
        );

        reportStates.addItems = {
          kind:
            "error",
          startDate:
            dates.startDate,
          endDate:
            dates.endDate,
          message:
            error?.message ||
            String(error)
        };

        renderResults();

        return false;
      }
    }

    async function exportIncomeState(
      button
    ) {
      const state =
        reportStates.income;

      if (
        !state ||
        state.kind !==
          "ready"
      ) {
        return;
      }

      button.disabled =
        true;

      button.textContent =
        "导出中...";

      let fileCount =
        0;

      let partCount =
        0;

      let mergedCount =
        0;

      let splitUsed =
        false;

      try {
        await withFlyTokenRetry(
          async token => {
            /*
             * withFlyTokenRetry 遇到授权失效会整段重跑，
             * 计数必须在这里归零，否则同一次导出会累加两遍。
             */
            fileCount =
              0;

            partCount =
              0;

            mergedCount =
              0;

            splitUsed =
              false;

            const stopTicker =
              createExportTicker(
                setStatus,
                `收入确认表 ${state.startDate} ～ ${state.endDate} 导出中`
              );

            try {
              const parts =
                await exportRangeResilient({
                  token,

                  startDate:
                    state.startDate,

                  endDate:
                    state.endDate,

                  setStatus,

                  onSplit: (
                    range,
                    halves
                  ) => {
                    splitUsed =
                      true;

                    setStatus(
                      `数据量过大导致导出超时，正在拆分为 ${halves[0].startDate} ～ ${halves[0].endDate}、${halves[1].startDate} ～ ${halves[1].endDate} 继续导出...`
                    );
                  },

                  exportRange:
                    async range => {
                      const part =
                        await fetchIncomeReport(
                          token,
                          buildIncomeBody(
                            token,
                            range.startDate,
                            range.endDate
                          ),
                          {
                            onRetry:
                              createRetryHandler(
                                setStatus
                              )
                          }
                        );

                      return {
                        ...part,
                        startDate:
                          range.startDate,
                        endDate:
                          range.endDate
                      };
                    }
                });

              partCount =
                parts.length;

              const delivered =
                await deliverExportParts({
                  reportName:
                    REPORT_MODULES.income
                      .name,

                  startDate:
                    state.startDate,

                  endDate:
                    state.endDate,

                  parts,
                  setStatus
                });

              fileCount =
                delivered.files;

              mergedCount =
                delivered.merged
                  ? 1
                  : 0;
            } finally {
              stopTicker();
            }
          },
          setStatus
        );

        setStatus(
          mergedCount > 0
            ? `✓ 收入确认表已触发下载 1 个文件（由 ${partCount} 个分片合并而成）。`
            : "✓ 收入确认表已触发下载。",
          "success"
        );

        if (
          splitUsed &&
          mergedCount > 0
        ) {
          console.info(
            "[收入确认表-自动分段]",
            `请求 ${partCount} 片，合并为 1 个文件`
          );
        }
      } catch (error) {
        console.error(
          "[收入确认表-导出]",
          error
        );

        setStatus(
          error?.message ||
          String(error),
          "error"
        );
      } finally {
        renderResults();
      }
    }

    async function exportReconState(
      button
    ) {
      const state =
        reportStates.recon;

      if (
        !state ||
        state.kind !==
          "ready" ||
        !Array.isArray(
          state.segments
        ) ||
        state.segments.length ===
          0
      ) {
        return;
      }

      const totalSegments =
        state.segments.length;

      button.disabled =
        true;

      button.textContent =
        totalSegments > 1
          ? `导出中 0/${totalSegments}`
          : "导出中...";

      let fileCount =
        0;

      let partCount =
        0;

      let mergedCount =
        0;

      let splitUsed =
        false;

      try {
        await withFlyTokenRetry(
          async token => {
            fileCount =
              0;

            partCount =
              0;

            mergedCount =
              0;

            splitUsed =
              false;

            for (
              let index = 0;
              index <
                totalSegments;
              index += 1
            ) {
              const segment =
                state.segments[
                  index
                ];

              button.textContent =
                totalSegments > 1
                  ? `导出中 ${index + 1}/${totalSegments}`
                  : "导出中...";

              const stopTicker =
                createExportTicker(
                  setStatus,
                  `体检对账报表 ${segment.startDate} ～ ${segment.endDate}${
                    segment.total > 0
                      ? `（${segment.total} 条）`
                      : ""
                  } 导出中`
                );

              try {
                const parts =
                  await exportRangeResilient({
                    token,

                    startDate:
                      segment.startDate,

                    endDate:
                      segment.endDate,

                    setStatus,

                    onSplit: (
                      range,
                      halves
                    ) => {
                      splitUsed =
                        true;

                      setStatus(
                        `数据量过大导致导出超时（${range.startDate} ～ ${range.endDate}），正在拆分为 ${halves[0].startDate} ～ ${halves[0].endDate}、${halves[1].startDate} ～ ${halves[1].endDate} 继续导出...`
                      );
                    },

                    exportRange:
                      async range => {
                        const part =
                          await fetchReconPeriod(
                            token,
                            buildReconBody(
                              range.startDate,
                              range.endDate
                            ),
                            {
                              onRetry:
                                createRetryHandler(
                                  setStatus
                                )
                            }
                          );

                        return {
                          ...part,
                          startDate:
                            range.startDate,
                          endDate:
                            range.endDate
                        };
                      }
                  });

                partCount +=
                  parts.length;

                const delivered =
                  await deliverExportParts({
                    reportName:
                      REPORT_MODULES.recon
                        .name,

                    startDate:
                      segment.startDate,

                    endDate:
                      segment.endDate,

                    parts,
                    setStatus
                  });

                fileCount +=
                  delivered.files;

                if (
                  delivered.merged
                ) {
                  mergedCount +=
                    1;
                }
              } finally {
                stopTicker();
              }

              if (
                index <
                totalSegments - 1
              ) {
                await sleep(
                  250
                );
              }
            }
          },
          setStatus
        );

        setStatus(
          mergedCount > 0
            ? `✓ 体检对账报表已触发下载 ${fileCount} 个文件（其中 ${mergedCount} 份由 ${partCount} 个分片合并而成）。`
            : fileCount > 1
              ? `✓ 体检对账报表已触发 ${fileCount} 个分段下载。`
              : "✓ 体检对账报表已触发下载。",
          "success"
        );

        if (splitUsed) {
          console.info(
            "[体检对账报表-自动分段]",
            `请求 ${partCount} 片，交付 ${fileCount} 个文件，合并 ${mergedCount} 份`
          );
        }
      } catch (error) {
        console.error(
          "[体检对账报表-导出]",
          error
        );

        setStatus(
          error?.message ||
          String(error),
          "error"
        );
      } finally {
        renderResults();
      }
    }

    async function refreshAddItemsState(
      button
    ) {
      const state =
        reportStates.addItems;

      if (
        !state ||
        state.kind !==
          "refresh"
      ) {
        return;
      }

      button.disabled =
        true;

      button.textContent =
        "获取中...";

      try {
        const rows =
          await withFlyTokenRetry(
            token =>
              queryDownloadList(
                token,
                createRetryHandler(
                  setStatus
                )
              ),
            setStatus
          );

        const task =
          findAddItemsNewTask(
            rows,
            state
          );

        if (
          task &&
          isAddItemsTaskReady(
            task
          )
        ) {
          state.kind =
            "ready";

          state.taskId =
            cleanText(
              task.id
            );

          state.exportUrl =
            cleanText(
              task.exportUrl
            );

          renderResults();

          setStatus(
            "✓ 客户加选项目文件已生成，可以导出。",
            "success"
          );

          return;
        }

        renderResults();

        setStatus(
          "客户加选项目文件仍在生成中，请稍后再次点击“重新获取”。"
        );
      } catch (error) {
        console.error(
          "[客户加选项目-重新获取]",
          error
        );

        renderResults();

        setStatus(
          error?.message ||
          String(error),
          "error"
        );
      }
    }

    function exportAddItemsState() {
      const state =
        reportStates.addItems;

      if (
        !state ||
        state.kind !==
          "ready" ||
        !cleanText(
          state.exportUrl
        )
      ) {
        setStatus(
          "客户加选项目下载链接尚未准备完成。",
          "error"
        );

        return;
      }

      try {
        triggerSignedUrlDownload(
          state.exportUrl
        );

        setStatus(
          "✓ 客户加选项目报表已触发下载。",
          "success"
        );
      } catch (error) {
        setStatus(
          error?.message ||
          String(error),
          "error"
        );
      }
    }

    function openAddItemsDownloadCenter() {
      const opened =
        window.open(
          ADD_ITEMS_DOWNLOAD_CENTER_URL,
          "_blank"
        );

      try {
        if (opened) {
          opened.opener =
            null;
        }
      } catch {}

      setStatus(
        "已打开Fly下载中心，可查看客户加选项目报表任务是否生成成功。"
      );
    }

    async function runReportQueryByKey(
      key,
      dates
    ) {
      switch (key) {
        case "income":
          return runIncomeQuery(
            dates
          );

        case "recon":
          return runReconQuery(
            dates
          );

        case "addItems":
          if (
            reportStates.addItems &&
            (
              reportStates.addItems.kind ===
                "preparing" ||
              reportStates.addItems.kind ===
                "generating"
            )
          ) {
            setStatus(
              "客户加选项目报表仍在生成中，为避免重复提交任务，请等待完成或使用“重新获取”。"
            );

            return true;
          }

          return runAddItemsQuery(
            dates
          );

        default:
          throw new Error(
            `未知报表模块：${key}`
          );
      }
    }

    async function querySingleReport(
      key
    ) {
      if (
        queryBusy ||
        singleQueryBusy
      ) {
        setStatus(
          "当前已有查询正在进行，请稍后再操作。"
        );
        return;
      }

      const dates =
        normalizeDateInputs(
          true
        );

      if (!dates) {
        return;
      }

      singleQueryBusy =
        true;

      updateBatchButton();

      try {
        setStatus(
          `正在单独查询：${REPORT_MODULES[key].name} ${dates.startDate} ～ ${dates.endDate}`
        );

        const ok =
          await runReportQueryByKey(
            key,
            dates
          );

        const state =
          reportStates[key];

        if (!ok) {
          setStatus(
            `${REPORT_MODULES[key].name}查询失败，请查看该行状态。`,
            "error"
          );
        } else if (
          key === "addItems" &&
          state &&
          (
            state.kind ===
              "preparing" ||
            state.kind ===
              "generating"
          )
        ) {
          setStatus(
            "✓ 客户加选项目查询完成，下载文件正在后台生成。",
            "success"
          );
        } else {
          setStatus(
            `✓ ${REPORT_MODULES[key].name}查询完成。`,
            "success"
          );
        }
      } finally {
        singleQueryBusy =
          false;

        updateBatchButton();
      }
    }

    function bindResultActions() {
      resultList
        .querySelectorAll(
          "[data-report-select]"
        )
        .forEach(
          checkbox => {
            checkbox.addEventListener(
              "change",
              () => {
                const key =
                  cleanText(
                    checkbox.dataset
                      .reportSelect
                  );

                if (
                  checkbox.checked
                ) {
                  selectedReports.add(
                    key
                  );
                } else {
                  selectedReports.delete(
                    key
                  );
                }

                saveSelectedReports();
                updateBatchButton();
              }
            );
          }
        );

      REPORT_ORDER.forEach(
        key => {
          resultList
            .querySelector(
              `[data-action="${key}-query"]`
            )
            ?.addEventListener(
              "click",
              () =>
                querySingleReport(
                  key
                )
            );
        }
      );

      resultList
        .querySelector(
          '[data-action="addItems-status"]'
        )
        ?.addEventListener(
          "click",
          openAddItemsDownloadCenter
        );

      resultList
        .querySelector(
          '[data-action="income-export"]'
        )
        ?.addEventListener(
          "click",
          event =>
            exportIncomeState(
              event.currentTarget
            )
        );

      resultList
        .querySelector(
          '[data-action="recon-export"]'
        )
        ?.addEventListener(
          "click",
          event =>
            exportReconState(
              event.currentTarget
            )
        );

      resultList
        .querySelector(
          '[data-action="addItems-export"]'
        )
        ?.addEventListener(
          "click",
          exportAddItemsState
        );

      resultList
        .querySelector(
          '[data-action="addItems-refresh"]'
        )
        ?.addEventListener(
          "click",
          event =>
            refreshAddItemsState(
              event.currentTarget
            )
        );
    }

    async function querySelectedReports() {
      if (
        queryBusy ||
        singleQueryBusy
      ) {
        return;
      }

      const selectedKeys =
        getSelectedReportKeys();

      if (
        selectedKeys.length ===
        0
      ) {
        setStatus(
          "请先勾选至少一张需要批量查询的报表。"
        );
        return;
      }

      const dates =
        normalizeDateInputs(
          true
        );

      if (!dates) {
        return;
      }

      // 只清空本次参与批量查询的报表，未勾选报表保留现有结果。
      selectedKeys.forEach(
        key => {
          if (
            key === "addItems" &&
            reportStates.addItems &&
            (
              reportStates.addItems.kind ===
                "preparing" ||
              reportStates.addItems.kind ===
                "generating"
            )
          ) {
            return;
          }

          reportStates[key] =
            null;
        }
      );

      renderResults();

      let okCount =
        0;

      let errorCount =
        0;

      try {
        for (
          let index = 0;
          index <
            selectedKeys.length;
          index += 1
        ) {
          const key =
            selectedKeys[
              index
            ];

          setQueryProgress(
            index + 1,
            selectedKeys.length,
            REPORT_MODULES[key].shortName
          );

          setStatus(
            `正在查询 ${index + 1}/${selectedKeys.length}：${REPORT_MODULES[key].name}...`
          );

          const ok =
            await runReportQueryByKey(
              key,
              dates
            );

          if (ok) {
            okCount += 1;
          } else {
            errorCount += 1;
          }

          if (
            index <
            selectedKeys.length - 1
          ) {
            await sleep(
              REPORT_QUERY_GAP_MS
            );
          }
        }

        const addState =
          reportStates.addItems;

        if (
          errorCount === 0
        ) {
          if (
            selectedKeys.includes(
              "addItems"
            ) &&
            addState &&
            (
              addState.kind ===
                "generating" ||
              addState.kind ===
                "preparing"
            )
          ) {
            setStatus(
              `✓ 已完成 ${okCount} 张已选报表查询；客户加选项目下载文件正在后台生成。`,
              "success"
            );
          } else {
            setStatus(
              `✓ 已完成 ${okCount} 张已选报表查询。`,
              "success"
            );
          }
        } else {
          setStatus(
            `批量查询结束：${okCount} 张完成，${errorCount} 张失败。可查看各报表行状态。`,
            "error"
          );
        }
      } finally {
        finishQueryBusy();
      }
    }

    presetButtons.forEach(
      button => {
        button.addEventListener(
          "click",
          () => {
            applyPreset(
              cleanText(
                button.dataset
                  .presetRange
              )
            );
          }
        );
      }
    );

    moduleButtons.forEach(
      button => {
        button.addEventListener(
          "click",
          () => {
            setActiveModule(
              cleanText(
                button.dataset
                  .module
              )
            );
          }
        );

        button.addEventListener(
          "keydown",
          event => {
            if (
              event.key !==
                "ArrowLeft" &&
              event.key !==
                "ArrowRight"
            ) {
              return;
            }

            event.preventDefault();

            const nextModule =
              activeModule ===
              "export"
                ? "ledger"
                : "export";

            setActiveModule(
              nextModule
            );

            moduleButtons
              .find(
                item =>
                  cleanText(
                    item.dataset
                      .module
                  ) ===
                  nextModule
              )
              ?.focus();
          }
        );
      }
    );

    ledgerQueryButton?.addEventListener(
      "click",
      () => {
        void runLedgerQuery();
      }
    );

    ledgerCopyTextButton?.addEventListener(
      "click",
      () => {
        void handleLedgerTextCopy();
      }
    );

    ledgerCopyImageButton?.addEventListener(
      "click",
      () => {
        void handleLedgerImageCopy();
      }
    );

    [
      startInput,
      endInput
    ].forEach(
      input => {
        input.addEventListener(
          "input",
          () => {
            markCustomRange();
            invalidateAllStates();
            setStatus(
              "日期条件已变更，请重新查询已选报表或单独查询。"
            );
          }
        );

        input.addEventListener(
          "blur",
          () => {
            const normalized =
              parseFlexibleDate(
                input.value
              );

            if (normalized) {
              input.value =
                normalized;
            } else if (
              cleanText(
                input.value
              )
            ) {
              setStatus(
                "日期格式无法识别。",
                "error"
              );
            }
          }
        );

        input.addEventListener(
          "keydown",
          event => {
            if (
              event.key ===
              "Enter"
            ) {
              event.preventDefault();
              input.blur();
            }
          }
        );
      }
    );

    queryButton.addEventListener(
      "click",
      querySelectedReports
    );

    closeButton.addEventListener(
      "click",
      () => {
        setPanelVisible(
          false
        );
      }
    );

    const savedPreset =
      cleanText(
        GM_getValue(
          PRESET_RANGE_KEY,
          "today"
        )
      );

    applyPreset(
      savedPreset,
      {
        remember:
          false,
        invalidate:
          false
      }
    );

    renderResults();
    renderLedger();
    updateLedgerButton();

    setStatus(
      "勾选常用报表后可批量查询，也可单独查询任意一张。"
    );

    makePanelDraggable(
      panel,
      dragHandle
    );

    setTimeout(
      () =>
        restorePanelPosition(
          panel
        ),
      0
    );

    return panel;
  }

  // ============================================================
  // 8. 全局报表入口
  // ============================================================

  function updateGlobalSwitchState() {
    const button =
      document.getElementById(
        GLOBAL_SWITCH_ID
      );

    if (!button) {
      return;
    }

    button.classList.toggle(
      "is-active",
      panelVisible
    );

    button.title =
      panelVisible
        ? "关闭报表工具"
        : "打开报表工具";
  }

  function setPanelVisible(
    visible
  ) {
    panelVisible =
      Boolean(
        visible
      );

    const panel =
      document.getElementById(
        PANEL_ID
      ) ||
      createPanel();

    if (panel) {
      panel.style.display =
        panelVisible
          ? "block"
          : "none";

      if (
        panelVisible
      ) {
        setTimeout(
          () =>
            restorePanelPosition(
              panel
            ),
          0
        );
      }
    }

    updateGlobalSwitchState();
  }

  function ensureGlobalSwitchStyle() {
    let style =
      document.getElementById(
        GLOBAL_SWITCH_STYLE_ID
      );

    if (style) {
      return style;
    }

    style =
      document.createElement(
        "style"
      );

    style.id =
      GLOBAL_SWITCH_STYLE_ID;

    style.textContent = `
      /*
       * SOA顶部独立工具组。
       * 只占用顶部导航最右侧的独立区域，不参与原生Ant Menu菜单项排序。
       * 卡类汇总脚本即使单独运行也不依赖本容器；当本脚本存在时仅把它的slot吸附进来。
       */
      #${TOP_TOOL_GROUP_ID} {
        display:flex;
        align-items:center;
        justify-content:flex-end;
        align-self:stretch;
        flex:0 0 auto;
        gap:9px;
        margin-left:18px;
        margin-right:18px;
        padding:0;
        box-sizing:border-box;
        position:relative;
        z-index:3;
        white-space:nowrap;
      }

      #${GLOBAL_SWITCH_SLOT_ID} {
        display:flex;
        align-items:center;
        justify-content:center;
        flex:0 0 auto;
        margin:0;
        padding:0;
        box-sizing:border-box;
      }

      /*
       * 卡类汇总自身slot原本带左右margin。
       * 被收进共享工具组后只归零slot外边距，按钮本身的样式完全不修改。
       */
      #${TOP_TOOL_GROUP_ID} > [id^="__hlj_card_summary_detect_"][id$="_switch_slot"] {
        margin-left:0 !important;
        margin-right:0 !important;
        padding-left:0 !important;
        padding-right:0 !important;
        flex:0 0 auto !important;
      }

      #${GLOBAL_SWITCH_ID} {
        min-width:104px;
        height:31px;
        padding:0 13px;
        box-sizing:border-box;
        border:1px solid #77b993;
        border-radius:7px;
        background:linear-gradient(180deg,#f1fbf5 0%,#dff3e7 100%);
        color:#205d3b;
        font:700 14px/29px "Microsoft YaHei","PingFang SC",Arial,sans-serif;
        letter-spacing:.1px;
        white-space:nowrap;
        cursor:pointer;
        user-select:none;
        outline:none;
        box-shadow:
          0 1px 2px rgba(36,95,60,.10),
          inset 0 1px 0 rgba(255,255,255,.78);
        transition:
          background .12s ease,
          border-color .12s ease,
          color .12s ease,
          box-shadow .12s ease,
          transform .08s ease;
      }

      #${GLOBAL_SWITCH_ID}:hover {
        background:linear-gradient(180deg,#e9f8ef 0%,#d3ecdd 100%);
        border-color:#5ea97e;
        color:#174f31;
        box-shadow:
          0 2px 6px rgba(36,95,60,.16),
          inset 0 1px 0 rgba(255,255,255,.84);
      }

      #${GLOBAL_SWITCH_ID}:active {
        transform:translateY(1px);
        box-shadow:
          0 1px 2px rgba(36,95,60,.12),
          inset 0 1px 2px rgba(36,95,60,.10);
      }

      #${GLOBAL_SWITCH_ID}.is-active {
        background:linear-gradient(180deg,#def3e7 0%,#c8e8d5 100%);
        border-color:#4c9a6d;
        color:#154c2d;
        box-shadow:
          0 2px 6px rgba(36,95,60,.18),
          inset 0 1px 0 rgba(255,255,255,.78);
      }

      @media (max-width:1100px) {
        #${TOP_TOOL_GROUP_ID} {
          gap:7px;
          margin-left:12px;
          margin-right:12px;
        }

        #${GLOBAL_SWITCH_ID} {
          min-width:96px;
          padding:0 11px;
          font-size:13px;
        }
      }
    `;

    (
      document.head ||
      document.documentElement
    ).appendChild(
      style
    );

    return style;
  }

  function findCardSummarySwitchSlots() {
    return Array.from(
      document.querySelectorAll(
        '[id^="__hlj_card_summary_detect_"][id$="_switch_slot"]'
      )
    ).filter(
      slot =>
        slot &&
        slot.isConnected
    );
  }

  function ensureTopToolGroup() {
    const headerInner =
      document.querySelector(
        "#layout-header .header-inner"
      );

    if (!headerInner) {
      return null;
    }

    let group =
      document.getElementById(
        TOP_TOOL_GROUP_ID
      );

    if (!group) {
      group =
        document.createElement(
          "div"
        );

      group.id =
        TOP_TOOL_GROUP_ID;
    }

    if (
      group.parentElement !==
      headerInner
    ) {
      const userBox =
        headerInner.querySelector(
          ":scope > .user"
        );

      if (userBox) {
        headerInner.insertBefore(
          group,
          userBox
        );
      } else {
        headerInner.appendChild(
          group
        );
      }
    }

    return group;
  }

  function syncTopToolGroup(
    button =
      document.getElementById(
        GLOBAL_SWITCH_ID
      )
  ) {
    if (!button) {
      return false;
    }

    const group =
      ensureTopToolGroup();

    if (!group) {
      return false;
    }

    let reportSlot =
      document.getElementById(
        GLOBAL_SWITCH_SLOT_ID
      );

    if (!reportSlot) {
      reportSlot =
        document.createElement(
          "div"
        );

      reportSlot.id =
        GLOBAL_SWITCH_SLOT_ID;
    }

    if (
      button.parentElement !==
      reportSlot
    ) {
      reportSlot.appendChild(
        button
      );
    }

    /*
     * 固定顺序：
     * 报表工具在左，卡类汇总在右。
     * 只移动卡类汇总的slot，不改它的按钮、事件、面板或显示逻辑。
     */
    if (
      reportSlot.parentElement !==
      group
    ) {
      group.insertBefore(
        reportSlot,
        group.firstChild
      );
    } else if (
      group.firstElementChild !==
      reportSlot
    ) {
      group.insertBefore(
        reportSlot,
        group.firstChild
      );
    }

    for (
      const cardSlot
      of findCardSummarySwitchSlots()
    ) {
      if (
        cardSlot ===
        reportSlot
      ) {
        continue;
      }

      if (
        cardSlot.parentElement !==
        group
      ) {
        group.appendChild(
          cardSlot
        );
      }
    }

    return true;
  }

  function getSoaRouteKey() {
    const hashPath =
      cleanText(
        location.hash
          .split("?")[0]
      ) ||
      "#/";

    const normalizedHash =
      hashPath
        .split("/")
        .map(
          segment => {
            if (
              /^\d{6,}$/.test(
                segment
              ) ||
              /^[A-Za-z0-9_-]{18,}$/.test(
                segment
              )
            ) {
              return ":id";
            }

            return segment;
          }
        )
        .join("/");

    return (
      `${location.pathname}|${normalizedHash}`
    );
  }

  /*
   * 创建/维护“报表工具”顶部入口。
   *
   * 与卡类汇总（1.6）保持一致：
   * - 只在SOA顶部header已生成时创建；header不存在时直接返回，
   *   不在body里留下隐藏的游离节点。
   * - 入口用独立slot包裹，便于与卡类汇总共用同一个顶部工具组。
   * - 不适用时（离开SOA站点）由removeGlobalSwitchEntry整体移除。
   */
  function ensureGlobalSwitchEntry() {
    const headerInner =
      document.querySelector(
        "#layout-header .header-inner"
      );

    if (!headerInner) {
      return null;
    }

    ensureGlobalSwitchStyle();

    let slot =
      document.getElementById(
        GLOBAL_SWITCH_SLOT_ID
      );

    let button =
      document.getElementById(
        GLOBAL_SWITCH_ID
      );

    if (
      button &&
      slot &&
      button.isConnected &&
      slot.isConnected
    ) {
      updateGlobalSwitchState();

      return button;
    }

    // 清理SPA重绘后可能残留的半成品节点。
    if (slot) {
      slot.remove();
    } else if (button) {
      button.remove();
    }

    slot =
      document.createElement(
        "div"
      );

    slot.id =
      GLOBAL_SWITCH_SLOT_ID;

    button =
      document.createElement(
        "button"
      );

    button.id =
      GLOBAL_SWITCH_ID;

    button.type =
      "button";

    button.innerHTML =
      "<span>报表工具</span>";

    // 与SOA原生菜单及卡类汇总按钮的指针事件完全隔离。
    [
      "pointerdown",
      "mousedown",
      "mouseup",
      "pointerup"
    ].forEach(
      eventName => {
        button.addEventListener(
          eventName,
          event => {
            event.stopPropagation();
          }
        );
      }
    );

    button.addEventListener(
      "click",
      event => {
        event.preventDefault();
        event.stopPropagation();

        setPanelVisible(
          !panelVisible
        );
      }
    );

    slot.appendChild(
      button
    );

    /*
     * 报表工具负责创建共享工具组：报表工具在左、卡类汇总在右。
     * 工具组不可用时退化为独立入口，放在顶部最右侧、紧贴用户区左侧。
     */
    const group =
      ensureTopToolGroup();

    if (group) {
      group.insertBefore(
        slot,
        group.firstChild
      );
    } else {
      const userBox =
        headerInner.querySelector(
          ":scope > .user"
        );

      if (userBox) {
        headerInner.insertBefore(
          slot,
          userBox
        );
      } else {
        headerInner.appendChild(
          slot
        );
      }
    }

    updateGlobalSwitchState();

    return button;
  }

  /*
   * 与卡类汇总（1.6）一致：不再适用时直接移除入口节点，
   * 而不是留下隐藏按钮。
   */
  function removeGlobalSwitchEntry() {
    const slot =
      document.getElementById(
        GLOBAL_SWITCH_SLOT_ID
      );

    if (slot) {
      slot.remove();

      return;
    }

    const button =
      document.getElementById(
        GLOBAL_SWITCH_ID
      );

    if (button) {
      button.remove();
    }
  }

  function scheduleGlobalSwitchPlacement(
    force = false
  ) {
    if (
      location.hostname !==
      HOST_SOA
    ) {
      return;
    }

    if (
      globalSwitchPlacementTask &&
      !force
    ) {
      return;
    }

    if (force) {
      globalSwitchPlacementGeneration +=
        1;

      globalSwitchPlacementTask =
        null;
    }

    const generation =
      globalSwitchPlacementGeneration;

    globalSwitchPlacementTask =
      (
        async () => {
          try {
            /*
             * React顶部导航可能晚于DOMContentLoaded生成。
             * 最多等待约2秒；MutationObserver后续仍会继续补位。
             * header未生成时不创建入口，避免留下游离节点。
             */
            for (
              let index = 0;
              index < 20;
              index += 1
            ) {
              if (
                generation !==
                  globalSwitchPlacementGeneration ||
                location.hostname !==
                  HOST_SOA
              ) {
                return;
              }

              const button =
                ensureGlobalSwitchEntry();

              if (
                button &&
                syncTopToolGroup(
                  button
                )
              ) {
                updateGlobalSwitchState();
                return;
              }

              await sleep(
                100
              );
            }
          } finally {
            if (
              generation ===
              globalSwitchPlacementGeneration
            ) {
              globalSwitchPlacementTask =
                null;
            }
          }
        }
      )();
  }

  function handleSoaRouteOrHeaderChange() {
    if (
      location.hostname !==
      HOST_SOA
    ) {
      removeGlobalSwitchEntry();

      return;
    }

    const routeKey =
      getSoaRouteKey();

    const button =
      document.getElementById(
        GLOBAL_SWITCH_ID
      );

    const group =
      document.getElementById(
        TOP_TOOL_GROUP_ID
      );

    const reportSlot =
      document.getElementById(
        GLOBAL_SWITCH_SLOT_ID
      );

    const headerInner =
      document.querySelector(
        "#layout-header .header-inner"
      );

    const routeChanged =
      routeKey !==
      globalSwitchRouteKey;

    const buttonMissing =
      !button ||
      !button.isConnected;

    const groupBroken =
      !group ||
      !group.isConnected ||
      !headerInner ||
      group.parentElement !==
        headerInner ||
      !reportSlot ||
      reportSlot.parentElement !==
        group;

    const looseCardSlot =
      findCardSummarySwitchSlots()
        .some(
          slot =>
            slot.parentElement !==
            group
        );

    if (
      !routeChanged &&
      !buttonMissing &&
      !groupBroken &&
      !looseCardSlot
    ) {
      return;
    }

    globalSwitchRouteKey =
      routeKey;

    scheduleGlobalSwitchPlacement(
      true
    );
  }

  function bindGlobalSwitchObserver() {
    if (
      globalSwitchObserver ||
      location.hostname !==
        HOST_SOA
    ) {
      return;
    }

    globalSwitchRouteKey =
      getSoaRouteKey();

    let debounceTimer =
      null;

    globalSwitchObserver =
      new MutationObserver(
        () => {
          clearTimeout(
            debounceTimer
          );

          debounceTimer =
            setTimeout(
              handleSoaRouteOrHeaderChange,
              180
            );
        }
      );

    globalSwitchObserver.observe(
      document.body,
      {
        childList:
          true,
        subtree:
          true
      }
    );

    window.addEventListener(
      "hashchange",
      () => {
        setTimeout(
          handleSoaRouteOrHeaderChange,
          80
        );
      }
    );

    window.addEventListener(
      "popstate",
      () => {
        setTimeout(
          handleSoaRouteOrHeaderChange,
          80
        );
      }
    );
  }

  // ============================================================
  // 9. 启动
  // ============================================================

  function boot() {
    /*
     * 业务入口只在SOA顶层页面显示。
     * Fly站点已在前面的授权捕获分支 return，不会创建业务UI。
     */
    if (
      location.hostname !==
        HOST_SOA
    ) {
      return;
    }

    if (
      !document.getElementById(
        PANEL_ID
      )
    ) {
      createPanel();
    }

    ensureGlobalSwitchEntry();
    bindGlobalSwitchObserver();
    scheduleGlobalSwitchPlacement(
      true
    );
    updateGlobalSwitchState();
  }

  if (
    document.readyState ===
    "loading"
  ) {
    document.addEventListener(
      "DOMContentLoaded",
      boot,
      {
        once:
          true
      }
    );
  } else {
    boot();
  }

})();
