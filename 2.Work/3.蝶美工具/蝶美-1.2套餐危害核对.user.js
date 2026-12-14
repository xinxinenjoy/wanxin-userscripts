// ==UserScript==
// @name         蝶美-1.2套餐危害核对
// @namespace    https://dime.health-100.cn/
// @version      4.17.0
// @description  蝶美套餐危害核对：核对套餐名称里的危害因素、在岗状态同系统实际值是否一致，差异批量补齐，结束给出逐条报告。详细用法与更新记录见工具面板里的"使用说明"。

// @match        https://dime.health-100.cn/*
// @run-at       document-idle
// @grant        none
// @noframes

// @author       WanXin
// @publishGroup diemei
// @publishID    diemei-weihaihedui
// @updateURL    https://scripts.wanxinxin.dpdns.org/diemei/diemei-weihaihedui.user.js
// @downloadURL  https://scripts.wanxinxin.dpdns.org/diemei/diemei-weihaihedui.user.js
// ==/UserScript==

(function () {
  "use strict";

  const GLOBAL_KEY = "__DIME_HAZARD_PACKAGE_CHECKER_V451__";
  [
    "__DIME_HAZARD_PACKAGE_CHECKER_V451__",
    "__DIME_HAZARD_PACKAGE_CHECKER_V450__",
    "__DIME_HAZARD_PACKAGE_CHECKER_V440__",
    "__DIME_HAZARD_PACKAGE_CHECKER_V4215__",
    "__DIME_HAZARD_PACKAGE_CHECKER_V4214__",
    "__DIME_HAZARD_PACKAGE_CHECKER_V4213__",
    "__DIME_HAZARD_PACKAGE_CHECKER_V4212__",
    "__DIME_HAZARD_PACKAGE_CHECKER_V4211__",
    "__DIME_HAZARD_PACKAGE_CHECKER_V4210__",
    "__DIME_HAZARD_PACKAGE_CHECKER_V429__",
    "__DIME_HAZARD_PACKAGE_CHECKER_V428__",
    "__DIME_HAZARD_PACKAGE_CHECKER_V427__",
    "__DIME_HAZARD_PACKAGE_CHECKER_V426__",
    "__DIME_HAZARD_PACKAGE_CHECKER_V425__",
    "__DIME_HAZARD_PACKAGE_CHECKER_V424__",
    "__DIME_HAZARD_PACKAGE_CHECKER_V423__",
    "__DIME_HAZARD_PACKAGE_CHECKER_V422__",
    "__DIME_HAZARD_PACKAGE_CHECKER_V421__",
    "__DIME_HAZARD_PACKAGE_CHECKER_V420__",
    "__DIME_HAZARD_PACKAGE_CHECKER_V413__",
    "__DIME_HAZARD_PACKAGE_CHECKER_V412__",
    "__DIME_HAZARD_PACKAGE_CHECKER_V411__",
    "__DIME_HAZARD_PACKAGE_CHECKER_V410__",
    "__DIME_HAZARD_PACKAGE_CHECKER_V409__",
    "__DIME_HAZARD_PACKAGE_CHECKER_V408__",
    "__DIME_HAZARD_PACKAGE_CHECKER_V407__",
    "__DIME_HAZARD_PACKAGE_CHECKER_V406__",
    "__DIME_HAZARD_PACKAGE_CHECKER_V405__",
    "__DIME_HAZARD_PACKAGE_CHECKER_V404__",
    "__DIME_HAZARD_PACKAGE_CHECKER_V403__",
    "__DIME_HAZARD_PACKAGE_CHECKER_V402__",
    "__DIME_HAZARD_PACKAGE_CHECKER_V401__",
    "__DIME_HAZARD_PACKAGE_CHECKER_V400__",
    "__DIME_HAZARD_PACKAGE_CHECKER_V380__",
    "__DIME_HAZARD_PACKAGE_CHECKER_V379__",
    "__DIME_HAZARD_PACKAGE_CHECKER_V378__",
    "__DIME_HAZARD_PACKAGE_CHECKER_V377__",
    "__DIME_HAZARD_PACKAGE_CHECKER_V376KEY__",
    "__DIME_HAZARD_PACKAGE_CHECKER_V375T10__",
    "__DIME_HAZARD_PACKAGE_CHECKER_V374__",
    "__DIME_HAZARD_PACKAGE_CHECKER_V37__",
    "__DIME_HAZARD_PACKAGE_CHECKER_V36__",
    "__DIME_HAZARD_PACKAGE_CHECKER_V35__",
    "__DIME_HAZARD_PACKAGE_CHECKER_V34__",
    "__DIME_HAZARD_PACKAGE_CHECKER_V33__",
    "__DIME_HAZARD_PACKAGE_CHECKER_V32__"
  ].forEach(key => {
    try { window[key]?.destroy?.(); } catch (_) {}
  });

  const TOOL_ID = "dime-hazard-package-checker-v3";
  const STYLE_ID = TOOL_ID + "-style";
  const LAUNCHER_ID = TOOL_ID + "-launcher";
  const LAUNCHER_POSITION_KEY = "dime-hazard-checker-launcher-position-v383";
  const POSITION_KEY = TOOL_ID + "-position";
  const MARKER_CLASS = "dime-hazard-check-marker-v3";
  const AUTO_PANEL_CLASS = "dime-hazard-autofill-panel-v377";
  const USER_ALIAS_STORAGE_KEY = "dime-hazard-user-alias-map-v1";
  const USER_IGNORE_STORAGE_KEY = "dime-hazard-user-ignore-list-v1";
  const USER_IGNORE_KEYWORD_STORAGE_KEY =
    "dime-hazard-user-ignore-keyword-list-v1";

  // 稳定交互原则：危害名称必须先写入 Treeselect 并触发搜索，
  // 然后逐项按 ArrowDown 定位到完全一致的候选，再按 Enter 完成选择。
  // 不把“脚本能否识别候选项 DOM”作为按键前置条件。
  const AUTOFILL_TIMING = {
    searchTimeout: 4200,
    searchStableMs: 180,
    arrowTimeout: 1400,
    arrowStableMs: 120,
    selectionTimeout: 3200,
    nextItemTimeout: 2200,

    // 搜索结果存在多个相似名称时，最多逐项移动这么多次。
    exactCandidateMaxMoves: 30
  };

  // 批量处理优先保证一次完成，而不是追求最快速度。
  // 每个套餐保存后都会重新打开编辑弹窗，确认数据已经真正写入。
  //
  // λ 定位（v4.2.25 起）：这里的数值只作为"两次状态检测之间的最小间隔"。
  //   真正决定何时继续的，是各处 waitUntil / waitForDialog*Stable 的状态判定；
  //   固定睡眠只负责给浏览器渲染与 Vue 更新留一点收尾时间，所以都压到很小。
  //   "数据是否真的到位" 一律由状态判定负责，不再靠"睡够久"。
  const BATCH_RELIABILITY = {
    // 弹窗出现后的收尾缓冲。原为 650，但它后面紧跟着状态驱动的
    // waitForDialogSnapshotStable —— 属于同一件事做两次，故压到 100。
    dialogLoadDelayMs: 100,
    // 弹窗内容签名需连续不变这么久才算"载入完成"。
    // 实测单次采样成本 <1ms（中位 0.1ms），250ms 内已能拿到 3~4 次一致采样。
    snapshotStableMs: 250,
    // 每个危害选中之后的"稳定窗"：实测组件 select 后 100ms 内标签与表单模型就同步完毕，
    // 300ms 已有 3 倍余量；真正确认写入由提交前的双向复核兜底。
    selectionStableMs: 300,
    // 提交前"危害/岗位齐备且签名不变"的确认窗（状态驱动；原 750）。
    beforeSubmitStableMs: 400,
    // 提交前最后一个固定缓冲（原为硬编码在 commit 里的 300）。
    beforeSubmitTailMs: 150,

    // 组合操作采用“岗位优先”。
    // selectDialogStage 已经确认岗位值写入，因此只留很短时间关闭下拉，
    // 随后立即开始危害选择；准确性由提交前双向复核保证。
    combinedStageToHazardDelayMs: 120,
    // 组合流程中"岗位+全部危害同时复核"的稳定窗（状态驱动；原 1000）。
    combinedFinalStableMs: 600,
    combinedBeforeSubmitStableMs: 400,

    // 保存后冷却：弹窗关闭即代表保存请求已完成，这里只是等页面刷新列表。
    // 紧接着定位列表行时还有等待重试兜底，因此可以压得很短（原 750）。
    afterSubmitCooldownMs: 300,
    // 按套餐编码在列表里定位那一行：先立即找，找不到再轮询等待。
    rowLookupRetryMs: 120,
    rowLookupTimeoutMs: 3000,

    verifyOpenDelayMs: 250,
    retryDelayMs: 900,
    maxPackageAttempts: 3
  };

  // 后台重新打开只作为稀疏抽检：
  // 组合项目提交前已复核岗位和危害，因此首个及每 10 个组合项目抽检一次。
  const BATCH_ADAPTIVE_VERIFY = {
    verifyFirstCombinedPackage: true,
    auditEveryCombinedPackages: 10
  };

  /*
   * 数据层直写（快速通道）
   *
   * 目标：跳过"点得累"的部分；批量处理连"看得见"的部分也一并隐去。
   *
   *   跳过：展开 Treeselect、输入搜索词、等待下拉项、逐项点击、下拉框点选、
   *         每选中一项都等待稳定、提交前反复比对表单签名。
   *   隐去（v4.4 起，仅批量）：编辑弹窗整批只在后台打开一次并全程
   *         visibility:hidden——组件、$refs、校验、保存全部照常工作，
   *         但屏幕上不出现弹窗、遮罩和逐条换内容的闪烁。
   *
   * 做法：把目标值直接写进页面自己的 packageForm，同步刷新只读显示字段，
   *       再调用页面自己的 submitPackageForm()。表单校验、mnsign 鉴权头、
   *       列表就地回写、关闭弹窗全部由页面原有逻辑完成，
   *       脚本不自己拼请求（这条路实测会被 "mnclientId或mnappid不能为空" 挡住）。
   *
   * ⚠ v4.15 重要订正：在「导入体检单位」弹窗里改套餐时，submitPackageForm()
   *       只把改动合并进弹窗内的表格（前端 basepackageList），**不发请求**；
   *       真正落库要人点弹窗底部的「确定」。所以"改好了"与"提交了"必须分开：
   *       脚本只负责前者（记 staged），后者交给人点那一下。
   *       以前"读列表数据对账"判成功是自证循环，v4.15 已按此订正。
   */
  const FAST_PATH = {
    // 批量与单个"一键补齐"是否走数据层直写。可在工具面板上即时切换并记忆。
    enabled: true,
    // 批量处理时整批只开一次编辑弹窗：逐条把内容换进同一个弹窗。
    // 页面这个弹窗是 destroy-on-close（关掉就整棵销毁、再开重建，还会闪一次
    // 全屏遮罩），"每条一开一关"正是页面闪烁与卡顿的来源。
    holdDialogAcrossBatch: true,
    // 调用页面保存后，等待"请求确实发出"的上限。
    // 页面自身的校验会直接拦截提交，这里用来快速判定而不是干等。
    requestStartTimeoutMs: 3000,
    // 请求已发出后，等待响应的上限。
    submitTimeoutMs: 20000,
    // 表单校验报错的最早检查时间，避免读到上一次遗留的旧报错。
    validationCheckDelayMs: 160,
    // 同一套餐保存失败时的最大尝试次数。
    maxAttempts: 3,
    // 流水线并发：同一时刻最多多少个保存请求在途。
    // 红领巾 2026-10-17 定：批量一般是短时操作，2~3 足够；想更保守改 2。
    // ⚠️ 复用同一个编辑弹窗时，页面自己的"保存中"状态会把并发提交静默挡掉
    //   （请求根本不发出）⇒ v4.5.2 起一旦发现首轮没拿到结果，就自动降级为
    //   "等上一条回执落地再提交下一条"，这个值随即失效。
    maxInFlight: 3,
    // 降级为逐条提交后，等上一条回执落地的上限。
    serializeWaitMs: 2500,
    // 回执落地后，页面收加载态还需要一点时间，动同一个弹窗前留的缓冲。
    serializeSettleMs: 100,
    // 重试前的间隔。
    retryDelayMs: 600,
    /* v4.14：首轮没抓到保存请求时，等这么久再读一次列表数据对账。
       回执落地后列表要重新渲染，读太早会读到旧行。 */
    landingSettleMs: 280
  };

  const FAST_PATH_ENABLED_STORAGE_KEY =
    TOOL_ID + "-fast-path-enabled";

  // 页面"在岗状态"下拉的真实取值（来自页面自身 workStatusList）。
  const FAST_PATH_STAGE_CODES = [
    ["上岗前", "1001"],
    ["在岗期间", "1002"],
    ["事故照射", "1003"],
    ["离岗后医学随访", "1004"],
    ["应急检查", "1005"],
    ["离岗时", "1006"],
    ["应急照射", "1007"]
  ];

  [
    ".dime-hazard-autofill-panel-v377",
    ".dime-hazard-autofill-panel-v376key",
    ".dime-hazard-autofill-panel-v375t10",
    ".dime-hazard-autofill-panel-v374",
    ".dime-hazard-autofill-panel-v37",
    ".dime-hazard-autofill-panel-v36",
    ".dime-hazard-autofill-panel-v35",
    ".dime-hazard-autofill-panel-v34",
    ".dime-hazard-autofill-panel-v33",
    ".dime-hazard-autofill-panel-v32"
  ].forEach(selector => document.querySelectorAll(selector).forEach(element => element.remove()));

  document.getElementById(TOOL_ID)?.remove();
  document.getElementById(STYLE_ID)?.remove();
  document.getElementById(LAUNCHER_ID)?.remove();

  // 清理上一版本残留，避免旧高亮和旧工具窗口影响本次核对。
  document.getElementById("dime-hazard-package-checker-v2")?.remove();
  document.getElementById("dime-hazard-package-checker-v2-style")?.remove();
  document.querySelectorAll(".dime-hazard-check-marker-v2").forEach(element => element.remove());
  document.querySelectorAll(
    ".dime-hazard-row-missing-v2, .dime-hazard-row-parse-error-v2, " +
    ".dime-hazard-cell-source-v2, .dime-hazard-cell-target-v2, .dime-hazard-cell-parse-error-v2"
  ).forEach(element => {
    element.classList.remove(
      "dime-hazard-row-missing-v2", "dime-hazard-row-parse-error-v2",
      "dime-hazard-cell-source-v2", "dime-hazard-cell-target-v2",
      "dime-hazard-cell-parse-error-v2"
    );
  });

  const STANDARD_NAMES = [
  "氡及其短寿命子体",
  "其他（放射）",
  "铀及其化合物",
  "中子",
  "X射线",
  "X射线（放射卫生）",
  "α射线",
  "β射线",
  "γ射线",
  "白云石粉尘",
  "钡及其化合物粉尘",
  "玻璃粉",
  "玻璃钢粉尘",
  "茶尘",
  "沉淀 SiO2（白炭黑）",
  "大豆粉尘",
  "大理石粉尘 （碳酸钙）",
  "单质硅粉尘",
  "电焊烟尘",
  "动物蛋白粉尘",
  "二氧化钛粉尘",
  "二异氰酸甲苯脂",
  "沸石粉尘",
  "酚醛树酯粉尘",
  "工业酶混合尘",
  "谷物粉尘（游离 SiO2 含量＜10%）",
  "硅灰石粉尘",
  "硅藻土粉尘（游离 SiO2 含量＜10%）",
  "过氯酸铵粉尘",
  "滑石粉尘（游离 SiO2 含量＜10%）",
  "活性炭粉尘",
  "金属及其化合物粉尘",
  "具有半抗原性质的化学物质等形成的气溶胶",
  "聚丙烯粉尘",
  "聚丙烯腈纤维粉尘",
  "聚氯乙烯粉尘",
  "聚乙烯粉尘",
  "咖啡粉尘",
  "枯草杆菌",
  "铝尘（铝金属、铝合金粉尘、氧化铝粉尘）",
  "麻尘（亚麻、黄麻、芒麻）",
  "煤尘（游离 SiO2 含量＜10%）",
  "霉菌孢子",
  "霉菌属类",
  "棉尘",
  "木材粉尘",
  "木粉尘（硬）",
  "腻子粉尘",
  "凝聚 SiO2 粉尘",
  "排泄物粉尘",
  "膨润土粉尘",
  "皮毛粉尘",
  "其他粉尘",
  "其他粉尘（染料）",
  "铅烟",
  "青石棉（crocidolite）",
  "人造矿物纤维绝热棉粉尘（玻璃棉、矿渣棉、岩棉）",
  "桑蚕丝尘",
  "砂轮磨尘",
  "石膏粉尘（硫酸钙）",
  "石灰石粉尘",
  "石棉（石棉含量＞10%）粉尘纤维",
  "石墨粉尘",
  "嗜热放线杆菌",
  "树脂粉尘",
  "水泥粉尘（游离SiO2含量<10%）",
  "炭黑粉尘",
  "碳化硅粉尘",
  "碳纤维粉尘",
  "陶土粉尘",
  "锑及其化合物粉尘",
  "铁及其化合物粉尘",
  "铁石棉（amosite）",
  "透闪石石棉（tremolite）",
  "温石棉（chrysotile）",
  "稀土粉尘（游离 SiO2 含量<10 %）",
  "锡及其化合物粉尘",
  "洗衣粉混合尘",
  "矽尘",
  "芽孢杆菌",
  "烟草尘",
  "燕麦粉尘",
  "阳起石石棉（actinolite <amiante>）",
  "药物粉尘",
  "萤石混合性粉尘",
  "硬质合金粉尘",
  "游离二氧化硅粉尘（游离SiO2含量≥10%)",
  "云母粉尘",
  "珍珠岩粉尘",
  "直闪石石棉（anthophy llite）",
  "纸浆粉尘",
  "蛭石粉尘",
  "重晶石粉尘（硫酸钡）",
  "铸造粉尘",
  "1-硝基丙烷（硝基丙烷）",
  "1,1-二氯-1-硝基乙烷",
  "1,1-二氯乙烯",
  "1,1,1-三氯乙烷",
  "1,2-二氯丙烷",
  "1,2-二氯乙烷",
  "1,2-二氯乙烯（全部异构体）",
  "1,2,3-苯三酚（焦棓酚）",
  "1,2,3-三氯丙烷",
  "1,2,4-苯三酸酐（TMA）",
  "1,3-丁二烯",
  "1,3-二甲基丁基乙酸酯（仲乙酸己酯、乙酸仲己酯）",
  "1,3-二氯-2-丙醇",
  "1,3-二氯丙醇",
  "1,3-二氯丙烷",
  "1,3-二氯丙烯",
  "1,6-己二胺",
  "1,6-己二异氰酸酯（六亚甲基二异氰酸酯（HDI））",
  "1,6-乙二异氰酸酯",
  "2-[2-(二甲基氨基)乙氧基]乙醇",
  "2-氨基吡啶",
  "2-丁氧基乙醇",
  "2-二乙氨基乙醇",
  "2-己酮（甲基正丁基甲酮）",
  "2-甲氧基乙醇（甲氧基乙醇）",
  "2-甲氧基乙基乙酸酯",
  "2-氯苯基羟胺",
  "2-硝基丙烷",
  "2-溴乙氧基苯",
  "2-乙氧基乙醇",
  "2-乙氧基乙基乙酸酯",
  "2-N-二丁氨基乙醇",
  "2,4-二氯苯氧基乙酸（2,4-滴）",
  "2,4-二硝基氯苯",
  "3-氯苯基羟胺",
  "3,3-二甲基联苯胺",
  "3，5，5-三甲基-2-环己烯-1-酮（异佛尔酮）",
  "4-氯苯基羟胺",
  "4,6-二硝基邻苯甲酚",
  "4,6-二硝基邻甲酚",
  "18-甲基炔诺酮（炔诺孕酮）",
  "吖啶",
  "安妥（α-萘硫脲）",
  "氨",
  "氨基磺酸铵",
  "氨基甲酸酯类",
  "氨基乙基乙醇胺",
  "氨气",
  "氨水",
  "胺类固化剂",
  "奥克托今（环四次甲基四硝胺）",
  "巴豆醛（丁烯醛）",
  "百草枯（1,1-二甲基-4,4-联吡啶鎓盐二氯化物）",
  "百菌清",
  "钡及其可溶性化合物（按 Ba 计）",
  "倍硫磷",
  "苯",
  "苯胺",
  "苯的氨基与硝基化合物（不含三硝基甲苯）",
  "苯酚",
  "苯基醚（二苯醚）",
  "苯基羟胺（苯胲）",
  "苯肼",
  "苯醌",
  "苯硫磷",
  "苯绕蒽酮",
  "苯乙醇",
  "苯乙烯",
  "吡啶",
  "苄基氯",
  "苄基溴（溴甲苯）",
  "丙醇",
  "丙二醇",
  "丙二醇单甲醚乙酸酯",
  "丙酸",
  "丙酮",
  "丙酮醛（甲基乙二醛）",
  "丙烷",
  "丙烯醇",
  "丙烯基芥子油",
  "丙烯腈",
  "丙烯菊酯",
  "丙烯醛",
  "丙烯酸",
  "丙烯酸甲酯",
  "丙烯酸正丁酯",
  "丙烯酰胺",
  "铂化物",
  "铂类抗肿瘤药物",
  "草甘膦",
  "草酸",
  "柴油",
  "抽余油（60 ℃~220 ℃）",
  "臭氧",
  "醋酸",
  "大型真菌",
  "氮氧化物（一氧化氮和二氧化氮）",
  "碲化铋（按 Bi2Te3 计）",
  "碲及其化合物（不含碲化氢）（按 Te 计）",
  "碘",
  "碘仿",
  "碘甲烷",
  "叠氮化钠",
  "叠氮酸蒸气",
  "丁醇",
  "丁醛",
  "丁酮",
  "丁烯",
  "毒死蜱",
  "对氨基酚",
  "对苯二胺",
  "对苯二甲酸",
  "对苯二甲酸二甲酯",
  "对二氯苯（二氯苯）",
  "对硫磷",
  "对特丁基甲苯",
  "对硝基苯胺",
  "对硝基氯苯",
  "对溴苯胺",
  "多次甲基多苯基多异氰酸酯",
  "多次甲基多苯基异氰酸酯",
  "多氯苯",
  "多氯酚",
  "多氯联苯",
  "多氯萘",
  "多溴联苯",
  "多元醇",
  "蒽",
  "蒽醌及其染料",
  "二苯胺",
  "二苯胍",
  "二苯基甲烷二异氰酸酯",
  "二苯亚甲基二异氰酸酯（MDI）",
  "二丙二醇甲醚（2-甲氧基甲乙氧基丙醇）",
  "二丙酮醇",
  "二噁烷",
  "二噁英类化合物",
  "二氟氯甲烷",
  "二甲胺",
  "二甲苯（全部异构体）",
  "二甲苯酚",
  "二甲基二氯硅烷",
  "二甲基甲酰胺",
  "二甲基亚砜",
  "二甲基乙酰胺",
  "二甲氧基甲烷",
  "二聚环戊二烯",
  "二硫化碳",
  "二硫化硒",
  "二氯二苯基三氯乙烷（滴滴涕，DDT）",
  "二氯二氟甲烷",
  "二氯酚",
  "二氯化砜（磺酰氯）",
  "二氯甲烷",
  "二氯乙醚",
  "二氯乙炔",
  "二硼烷（乙硼烷）",
  "二缩水甘油醚",
  "二硝基苯（全部异构体）",
  "二硝基苯酚",
  "二硝基甲苯",
  "二溴氯丙烷",
  "二氧化硫",
  "二氧化氯",
  "二氧化碳",
  "二氧化锡（按 Sn 计）",
  "二乙基甲酮",
  "二乙烯二胺（哌嗪）",
  "二乙烯基苯",
  "二乙烯三胺（二乙撑三胺）",
  "二异丙胺基氯乙烷",
  "二异丁基甲酮",
  "二异氰酸甲苯酯",
  "二月桂酸二丁基锡",
  "钒及其化合物（按 V 计）",
  "酚",
  "酚醛树脂",
  "呋喃",
  "氟化氢（按 F 计）",
  "氟及其化合物（不含氟化氢）（按 F 计）",
  "氟乙酸钠",
  "氟乙酰胺",
  "改性聚氨酯树脂",
  "锆及其化合物（按 Zr 计）",
  "镉及其化合物（按 Cd 计）",
  "铬及其化合物",
  "铬酸盐",
  "汞-金属汞（蒸气）",
  "汞-有机汞化合物（按 Hg 计）",
  "钴及其化合物（按 Co 计）",
  "光气（碳酰氯）",
  "硅烷",
  "癸硼烷",
  "过硫酸盐（过硫酸钾、过硫酸钠、过硫酸铵等）",
  "过氧化苯甲酰",
  "过氧化甲乙酮",
  "过氧化氢",
  "含 7-氨基头孢霉烷酸（7-ACA）的头孢菌素类",
  "含β-内酰胺类抗生素中的含 6-氨基青霉烷酸(6-APA)结构的青霉素类",
  "环己胺",
  "环己醇",
  "环己酮",
  "环己烷",
  "环三次甲基三硝胺（黑索今）",
  "环戊酮",
  "环氧丙烷",
  "环氧氯丙烷",
  "环氧树脂",
  "环氧乙烷",
  "黄磷",
  "己二醇",
  "己内酰胺",
  "甲拌磷",
  "甲苯",
  "甲苯 -2,4- 二异氰酸酯（TDI）",
  "甲醇",
  "甲酚（全部异构体）",
  "甲基氨基酚",
  "甲基丙烯腈",
  "甲基丙烯酸",
  "甲基丙烯酸甲酯（异丁烯酸甲酯）",
  "甲基丙烯酸缩水甘油酯",
  "甲基肼",
  "甲基内吸磷",
  "甲基叔丁基醚",
  "甲硫醇",
  "甲醚醋酸酯",
  "甲醛",
  "甲酸",
  "甲酸丁酯",
  "甲酸甲酯",
  "甲酸乙酯",
  "甲烷",
  "甲氧氯",
  "甲乙酮（2-丁酮）",
  "钾盐镁矾",
  "间苯二酚",
  "剑麻",
  "焦炉逸散物（按苯溶物计）",
  "金属镍与难溶性镍化合物",
  "肼",
  "久效磷",
  "聚氯乙烯热解物",
  "聚乙烯",
  "糠醇",
  "糠醛",
  "考的松",
  "苦味酸（2,4,6-三硝基苯酚）",
  "锂及其化合物",
  "联苯",
  "联苯胺（4,4’-二氨基联苯）",
  "邻-茴香胺，对-茴香胺",
  "邻苯二甲酸二丁酯",
  "邻苯二甲酸二甲酯",
  "邻苯二甲酸酐（PA）",
  "邻二氯苯",
  "邻茴香胺",
  "邻氯苯乙烯",
  "邻氯苄叉丙二腈",
  "邻仲丁基苯酚",
  "磷胺",
  "磷化铝",
  "磷化氢",
  "磷化锌",
  "磷及其无机化合物",
  "磷酸",
  "磷酸二丁基苯酯",
  "磷酸三邻甲苯酯",
  "磷烷",
  "硫化氢",
  "硫柳汞",
  "硫酸",
  "硫酸钡（按 Ba 计）",
  "硫酸二甲酯",
  "硫酸及三氧化硫",
  "硫酰氟",
  "六氟丙酮",
  "六氟丙烯",
  "六氟化硫",
  "六六六（六氯环已烷）",
  "六氯丁二烯",
  "六氯环戊二烯",
  "六氯萘",
  "六氯乙烷",
  "六氢苯酐（HHPA）",
  "卤化水杨酰苯胺（Ν-水杨酰苯胺）",
  "铝酸钠",
  "氯，氯气",
  "氯苯",
  "氯丙酮",
  "氯丙烯",
  "氯化铵烟",
  "氯化苄烷胺（洁尔灭）",
  "氯化汞（升汞）",
  "氯化苦（三氯硝基甲烷）",
  "氯化氢及盐酸",
  "氯化锌烟",
  "氯磺酸",
  "氯甲醚",
  "氯甲酸甲酯",
  "氯甲酸三氯甲酯（双光气）",
  "氯甲烷",
  "氯联苯（54 %氯）",
  "氯萘",
  "氯酸钾",
  "氯酸钠",
  "氯乙醇",
  "氯乙基胺",
  "氯乙醛",
  "氯乙酸",
  "氯乙烷",
  "氯乙烯",
  "氯乙酰氯",
  "马拉硫磷",
  "马来酸酐",
  "吗啉",
  "煤焦油",
  "煤焦油沥青挥发物（按苯溶物计）",
  "锰及其无机化合物（按 MnO2 计）",
  "木馏油（焦油）",
  "钼及其化合物（按 Mo 计）",
  "钼酸",
  "钼酸铵",
  "钼酸钠",
  "萘",
  "萘二异氰酸酯（NDI）",
  "萘酚",
  "萘烷",
  "内吸磷",
  "拟除虫菊酯",
  "尿素",
  "脲醛树脂",
  "镍及其无机化合物(按 Ni 计)",
  "硼烷",
  "铍及其化合物（按 Be 计）",
  "铍及其无机化合物（按 Be 计）",
  "偏二甲基肼",
  "其他化学有害因素",
  "汽油、溶剂汽油",
  "铅及其无机化合物（按 Pb 计，不包括四乙基铅）",
  "羟基香茅醛",
  "羟基乙酸",
  "青霉素(6-氨基青霉烷酸(6-APA))",
  "青霉素(β-内酰胺类抗生素)",
  "氢氟酸",
  "氢化锂",
  "氢醌（对苯二酚）",
  "氢氧化铵",
  "氢氧化钾",
  "氢氧化钠",
  "氢氧化铯",
  "氰氨化钙",
  "氰化氢",
  "氰及其腈类化合物",
  "氰戊菊酯",
  "巯基乙酸",
  "全氟异丁烯",
  "壬基酚聚氧乙烯醚",
  "壬烷",
  "乳酸正丁酯",
  "三氟化氯",
  "三氟化硼",
  "三氟甲基次氟化物",
  "三氟甲基次氟酸酯",
  "三甲苯磷酸酯（全部异构体）",
  "三甲基己二酸",
  "三甲基氯化锡",
  "三聚氰胺甲醛树脂",
  "三氯化磷",
  "三氯化硼",
  "三氯甲烷（氯仿）",
  "三氯硫磷",
  "三氯氢硅",
  "三氯氧磷",
  "三氯一氟甲烷",
  "三氯乙醛",
  "三氯乙酸",
  "三氯乙烯",
  "三烷基锡",
  "三硝基甲苯",
  "三溴甲烷",
  "三氧化铬",
  "三氧化铬、铬酸盐、重铬酸盐（按 Cr 计）",
  "三氧化钼",
  "三乙基氯化锡",
  "三乙烯四胺（三乙撑四胺）",
  "杀虫脒",
  "杀螟松",
  "杀鼠灵（3-（1-丙酮基苄基）-4-羟基香豆素；华法林）",
  "砷化氢（胂）",
  "砷及其化合物（按As 计）",
  "砷及其无机化合物（按 As 计）",
  "十溴联苯醚",
  "石蜡烟",
  "石油精",
  "石油沥青烟(按苯溶物计)",
  "双-(二甲基硫代氨基甲酰基)二硫化物（秋兰姆、福美双）",
  "双（巯基乙酸）二辛基锡",
  "双丙酮醇",
  "双酚 A",
  "双硫醒",
  "双氯甲醚",
  "四氯苯二酸酐（TCPA）",
  "四氯化硅",
  "四氯化钛",
  "四氯化碳",
  "四氯乙烷",
  "四氯乙烯",
  "四氢呋喃",
  "四氢化硅",
  "四氢化锗",
  "四溴化碳",
  "四乙基铅（按 Pb 计）",
  "松节油",
  "酸雾或酸酐",
  "铊及其可溶性化合物（按 Tl 计）",
  "钽及其化合物",
  "钽及其氧化物（按 Ta 计）",
  "碳酸铵",
  "碳酸钙",
  "碳酸钠（纯碱）",
  "羰基氟",
  "羰基镍（按 Ni 计）",
  "锑及其化合物（按 Sb 计）",
  "天然乳胶",
  "铜及其化合物",
  "铜及其化合物（按 Cu 计）",
  "铜烟",
  "烷酸",
  "围涎树碱",
  "钨及其不溶性化合物（按 W 计）",
  "五氟（一）氯乙烷",
  "五氟氯乙烷",
  "五硫化二磷",
  "五氯酚及其钠盐",
  "五羰基铁（按 Fe 计）",
  "五氧化二磷",
  "戊醇",
  "戊烷（全部异构体）",
  "烯丙胺",
  "硒化氢（按 Se 计）",
  "硒及其化合物（按 Se 计）（不包括六氟化硒、硒化氢）",
  "纤维素",
  "硝化甘油",
  "硝基苯",
  "硝基甲苯（全部异构体）",
  "硝基甲烷",
  "硝基萘",
  "硝基萘胺",
  "硝基乙烷",
  "硝酸",
  "辛烷",
  "溴",
  "溴苯",
  "溴丙烷（1-溴丙烷；2-溴丙烷）",
  "溴化氢（氢溴酸）",
  "溴甲烷",
  "溴氰菊酯",
  "溴鼠灵",
  "溴乙烷",
  "亚硫酸钠",
  "亚硝酸乙酯",
  "氧化钙",
  "氧化镁烟",
  "氧化锌",
  "氧化银",
  "氧乐果",
  "液化石油气",
  "一甲胺",
  "一氧化碳",
  "乙胺",
  "乙苯",
  "乙醇",
  "乙醇胺（氨基乙醇）",
  "乙二胺（乙烯二胺，EDA）",
  "乙二醇",
  "乙二醇二硝酸酯",
  "乙酐（乙酸酐）",
  "乙基另戊基甲酮（5-甲基-3-庚酮）",
  "乙基硫代磺酸乙酯",
  "乙基戊基甲酮",
  "乙腈",
  "乙硫醇",
  "乙醚",
  "乙醛",
  "乙炔",
  "乙酸",
  "乙酸苄酯",
  "乙酸丙酯",
  "乙酸丁酯",
  "乙酸甲酯",
  "乙酸戊酯（全部异构体）",
  "乙酸乙烯酯",
  "乙酸乙酯",
  "乙酸异丙酯",
  "乙烯酮",
  "乙酰甲胺磷",
  "乙酰水杨酸（阿司匹林）",
  "钇及其化合物（按 Y 计）",
  "异丙胺",
  "异丙醇",
  "异丙醇胺（1-氨基-2-二丙醇）",
  "异稻瘟净",
  "异佛尔酮二异氰酸酯",
  "异氰酸甲酯",
  "异亚丙基丙酮",
  "铟及其化合物（按 In 计）",
  "茚",
  "铀及其化合物",
  "有机氟聚合物单体及其热裂解物",
  "有机磷",
  "有机锡",
  "莠去津",
  "正丙醇",
  "正丁胺",
  "正丁醇",
  "正丁基硫醇",
  "正丁基缩水甘油醚",
  "正丁醛",
  "正庚烷",
  "正己烷",
  "正香草酸（高香草酸）",
  "重氮甲烷",
  "重铬酸钾",
  "重铬酸盐（按 Cr 计）",
  "N-3,4 二氯苯基丙酰胺（敌稗）",
  "N-3,4-二氯苯基-N`,N`-二甲基脲（敌草隆）",
  "N-甲苯胺，O-甲苯胺",
  "N-乙基吗啉",
  "N-异丙基苯胺",
  "N,N-二甲基-3-氨基苯酚",
  "N,N-二甲基苯胺",
  "O,O-二甲基-（2,2,2-三氯-1 羟基乙基）磷酸酯（敌百虫）",
  "o,o-二甲基-S-（甲基氨基甲酰甲基）二硫代磷酸酯（乐果）",
  "α-氯乙酰苯",
  "β-氯丁二烯（氯丁二烯）",
  "β萘胺",
  "γ-六六六（γ-六氯环己烷）",
  "参与突发事件处置的应急救援作业",
  "金属烟",
  "电工作业",
  "肝炎病防治工作",
  "高处作业",
  "高原.作业",
  "高原作业",
  "刮研作业",
  "航空作业",
  "结核病防治工作",
  "井下不良作业条件",
  "其他特殊作业",
  "视屏作业",
  "突发事件处置应急救援作业",
  "压力容器作业",
  "职业机动车驾驶作业",
  "制造业工人长时间腕部重复作业或用力作业",
  "艾滋病病毒",
  "白僵蚕孢子",
  "伯氏疏螺旋体",
  "布鲁菌属",
  "工业酶",
  "枯草杆菌蛋白酶",
  "米曲霉α-淀粉酶",
  "木瓜蛋白酶",
  "其他生物有害因素",
  "人免疫缺陷病毒",
  "森林脑炎病毒",
  "实验动物",
  "炭疽杆菌",
  "炭疽芽孢杆菌",
  "超高频电磁场（超高频辐射）",
  "低气压",
  "低温",
  "电焊弧光",
  "高频电磁场（高频辐射）",
  "高气压",
  "高温",
  "高原低氧",
  "工频电磁场（工频辐射）",
  "红外线",
  "激光",
  "其他物理有害因素",
  "手传振动",
  "微波",
  "噪声",
  "振动",
  "紫外辐射(紫外线)",
];

  const CONFIG = {
    nonHazardPatterns: [
      /^(岗前|岗中|岗后)$/,
      /^(上岗前|在岗|在岗期间|离岗|离岗时|离岗后)$/,
      /^(应急|应急检查|复查|随访|职业健康检查)$/,
      /^(男|女|男未婚|男已婚|女未婚|女已婚|未婚|已婚)$/
    ],

    // 只保留经过人工确认的明确别名。手动维护对应关系
    // 浏览器中新增的匹配规则会保存在 localStorage，并覆盖同名内置规则。
    builtinAliases: {
      "阿司匹林": "乙酰水杨酸（阿司匹林）",
      "铝尘": "铝尘（铝金属、铝合金粉尘、氧化铝粉尘）",
      "抽余油": "抽余油（60 ℃~220 ℃）",
      "臭氧1": "臭氧",
      "噪声1": "噪声",
      "粉尘": "其他粉尘",
      "锰及其化合物": "锰及其无机化合物（按 MnO2 计）",
      "石膏粉尘": "石膏粉尘（硫酸钙）",
      "ddt": "二氯二苯基三氯乙烷（滴滴涕，DDT）",
      "滴滴涕": "二氯二苯基三氯乙烷（滴滴涕，DDT）",
      "大理石粉尘": "大理石粉尘 （碳酸钙）",
      "石膏粉尘": "石膏粉尘（硫酸钙）",
      "氮氧化物": "氮氧化物（一氧化氮和二氧化氮）",
      "二甲苯": "二甲苯（全部异构体）",
      "二氧化锡": "二氧化锡（按 Sn 计）",
      "二乙烯三胺": "二乙烯三胺（二乙撑三胺）",
      "二乙撑三胺": "二乙烯三胺（二乙撑三胺）",
      "钒及其化合物": "钒及其化合物（按 V 计）",
      "碳酸钠": "碳酸钠（纯碱）",
      "酚醛树脂粉尘": "酚醛树酯粉尘",
      "氟化氢": "氟化氢（按 F 计）",
      "氟及其化合物": "氟及其化合物（不含氟化氢）（按 F 计）",
      "高频电磁场": "高频电磁场（高频辐射）",
      "高频辐射": "高频电磁场（高频辐射）",
      "工频电场": "工频电磁场（工频辐射）",
      "工频电磁场": "工频电磁场（工频辐射）",
      "工频辐射": "工频电磁场（工频辐射）",
      "谷物粉尘": "谷物粉尘（游离 SiO2 含量＜10%）",
      "过硫酸钾": "过硫酸盐（过硫酸钾、过硫酸钠、过硫酸铵等）",
      "黑索今": "环三次甲基三硝胺（黑索今）",
      "hdi": "1,6-己二异氰酸酯（六亚甲基二异氰酸酯（HDI））",
      "汞-金属汞": "汞-金属汞（蒸气）",
      "汞金属汞": "汞-金属汞（蒸气）",
      "硅藻土粉尘": "硅藻土粉尘（游离 SiO2 含量＜10%）",
      "重铬酸盐": "重铬酸盐（按 Cr 计）",
      "镉及其化合物": "镉及其化合物（按 Cd 计）",
      "镉及其无机化合物": "镉及其化合物（按 Cd 计）",
      "煤尘": "煤尘（游离 SiO2 含量＜10%）",
      "煤焦油沥青挥发物": "煤焦油沥青挥发物（按苯溶物计）",
      "mdi": "二苯亚甲基二异氰酸酯（MDI）",
      "木粉尘": "木粉尘（硬）",
      "镍及其无机化合物": "镍及其无机化合物(按 Ni 计)",
      "ndi": "萘二异氰酸酯（NDI）",
      "其它粉尘": "其他粉尘",
      "铅及其无机化合物": "铅及其无机化合物（按 Pb 计，不包括四乙基铅）",
      "铅尘": "铅及其无机化合物（按 Pb 计，不包括四乙基铅）",
      "pa": "邻苯二甲酸酐（PA）",
      "汽油、溶剂汽油": "汽油、溶剂汽油",
      "溶剂汽油": "汽油、溶剂汽油",
      "石油沥青烟": "石油沥青烟(按苯溶物计)",
      "水泥粉尘": "水泥粉尘（游离SiO2含量<10%）",
      "酸酐或酸雾": "酸雾或酸酐",
      "盐酸": "氯化氢及盐酸",
      "紫外辐射": "紫外辐射(紫外线)",
      "紫外线": "紫外辐射(紫外线)",
      "tcpa": "四氯苯二酸酐（TCPA）",
      "tdi": "甲苯 -2,4- 二异氰酸酯（TDI）",
      "tma": "1,2,4-苯三酸酐（TMA）",
      "氯仿": "三氯甲烷（氯仿）",
      "氯化汞": "氯化汞（升汞）",
      "氯化氢": "氯化氢及盐酸",
      "氯气": "氯，氯气",
      "六氯环己烷": "六六六（六氯环已烷）",
      "钼及其化合物": "钼及其化合物（按 Mo 计）",
      "锰及其无机化合物": "锰及其无机化合物（按 MnO2 计）",
      "乙酐": "乙酐（乙酸酐）",
    },

    /*
     * 「一个名称 = 多个分项」的等价组。
     *
     * 系统字典里既有合并条目，也有拆开的分项条目，
     * 比如：
     *   三氧化铬、铬酸盐、重铬酸盐（按 Cr 计）
     *   = 三氧化铬 + 铬酸盐 + 重铬酸盐（按 Cr 计）
     *
     * 核对时把合并条目按分项展开再比，
     * 避免「套餐写合并条目、系统录了分项」被判成互相缺失；
     * 分项缺哪一条也能直接看出来。
     * 每组第一项是合并条目，其余是必须同时存在的分项（都应是标准名）。
     */
    equivalentHazardGroups: [
      [
        "三氧化铬、铬酸盐、重铬酸盐（按 Cr 计）",
        "三氧化铬",
        "铬酸盐",
        "重铬酸盐（按 Cr 计）"
      ]
    ],

    // 默认排除项：仍会在“无关内容”模块中保留记录，便于复核。
    builtinIgnoreTerms: [
      "赠送包",
      "岗中1",
      "加项包"
    ],

    /*
     * 无关关键词只在套餐已经拆分成单项后判断。
     *
     * 例如：
     *   “福利”可覆盖“年度福利、福利2、员工福利”；
     *   “核磁”可覆盖“头部核磁、腰部核磁、核磁平扫”；
     *   “健康证”可覆盖“健康证、健康证体检”。
     *
     * 不在整段危害文字上做包含判断，避免一个“健康证”
     * 把同一套餐内的全部危害一并排除。
     */
    builtinIgnoreKeywords: [
      "套餐",
      "头部",
      "平扫",
      "以上",
      "以下",
      "健康证",
      "福利",
      "核磁",
      "血管",
      "平扫",
      "CT"
    ]
  };

  const SUBSCRIPT_MAP = {
    "₀":"0","₁":"1","₂":"2","₃":"3","₄":"4",
    "₅":"5","₆":"6","₇":"7","₈":"8","₉":"9"
  };

  const cleanText = value => String(value ?? "")
    .replace(/[\u200B-\u200D\uFEFF\u2060\u180E]/g, "")
    .replace(/\u00A0/g, " ")
    .trim();

  function normalizeBase(value) {
    let text = cleanText(value);
    try { text = text.normalize("NFKC"); } catch (_) {}

    text = text
      .replace(/[₀-₉]/g, char => SUBSCRIPT_MAP[char] || char)
      .replace(/[（【〔［｛]/g, "(")
      .replace(/[）】〕］｝]/g, ")")
      .replace(/[＋]/g, "+")
      .replace(/[－—–−‐‑‒]/g, "-")
      .replace(/[，、]/g, ",")
      .replace(/[；]/g, ";")
      .replace(/[：]/g, ":")
      .replace(/[＜]/g, "<")
      .replace(/[＞]/g, ">")
      .replace(/[％]/g, "%")
      .replace(/[～]/g, "~")
      .replace(/[‘’′＇`´]/g, "'")
      .replace(/[“”＂]/g, '"')
      .replace(/ºc|°c/gi, "℃")
      .replace(/[\s\u3000]+/g, "")
      .toLowerCase();

    // 不做任何录字纠偏：差一个字可能就是另一种危害，只认套餐名里实际写出的内容。
    return text;
  }

  function strictKey(value) {
    return normalizeBase(value);
  }

  const STANDARD_SET = new Set(STANDARD_NAMES);
  const STANDARD_KEY_INDEX = new Map();

  function buildStandardIndex() {
    for (const canonical of STANDARD_NAMES) {
      const key = strictKey(canonical);
      if (!key) continue;

      if (!STANDARD_KEY_INDEX.has(key)) {
        STANDARD_KEY_INDEX.set(key, new Set());
      }

      STANDARD_KEY_INDEX.get(key).add(canonical);
    }
  }
  buildStandardIndex();

  function readStoredObject(key) {
    try {
      const parsed = JSON.parse(localStorage.getItem(key) || "{}");
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? parsed
        : {};
    } catch (_) {
      return {};
    }
  }

  function readStoredArray(key) {
    try {
      const parsed = JSON.parse(localStorage.getItem(key) || "[]");
      return Array.isArray(parsed) ? parsed.map(cleanText).filter(Boolean) : [];
    } catch (_) {
      return [];
    }
  }

  let userAliasMap = readStoredObject(USER_ALIAS_STORAGE_KEY);
  let userIgnoreTerms = readStoredArray(USER_IGNORE_STORAGE_KEY);
  let userIgnoreKeywords =
    readStoredArray(USER_IGNORE_KEYWORD_STORAGE_KEY);

  /*
   * 危害之间的分隔符（v4.7 起可配置）
   *
   * 默认只用「+」：套餐名称本来就是「XX-危害1+危害2+岗中+性别」这个写法。
   * 配了这个之后，只有配置里的符号才会拆危害，其它符号（、，；/ 等）
   * 一律当名称的一部分，不再靠猜 —— 名称里的顿号逗号再也污染不到拆分。
   * 没配「按旧规则自动识别」时，遇到完全不含配置分隔符的老数据，
   * 仍按原来的多符号启发式兜一次底，避免历史套餐直接拆不开。
   */
  const DEFAULT_HAZARD_SEPARATORS = "+";
  const SEPARATOR_STORAGE_KEY = "dime-hazard-separator-v1";
  const SEPARATOR_GUESS_STORAGE_KEY = "dime-hazard-separator-guess-v1";

  function readStoredSeparators() {
    try {
      const raw = localStorage.getItem(SEPARATOR_STORAGE_KEY);
      if (raw === null) return DEFAULT_HAZARD_SEPARATORS;
      return String(raw).replace(/[\u200B-\u200D\uFEFF]/g, "");
    } catch (_) {
      return DEFAULT_HAZARD_SEPARATORS;
    }
  }

  function readStoredSeparatorGuess() {
    try {
      // 默认关闭：只认配置的分隔符，其它符号一律算名称的一部分；
      // 拆不出来又不认识的整段按「异常」处理，交人工判断。
      return localStorage.getItem(SEPARATOR_GUESS_STORAGE_KEY) === "1";
    } catch (_) {
      return false;
    }
  }

  let hazardSeparators = readStoredSeparators();
  let hazardSeparatorGuess = readStoredSeparatorGuess();

  let aliasIndex = new Map();
  let builtinIgnoreIndex = new Set();
  let userIgnoreIndex = new Set();
  let ignoreKeywordEntries = [];

  function rebuildRuleIndexes() {
    aliasIndex = new Map();

    const merged = {
      ...CONFIG.builtinAliases,
      ...userAliasMap
    };

    for (const [alias, canonical] of Object.entries(merged)) {
      if (!STANDARD_SET.has(canonical)) continue;
      const key = strictKey(alias);
      if (key) aliasIndex.set(key, canonical);
    }

    builtinIgnoreIndex = new Set(
      CONFIG.builtinIgnoreTerms
        .map(strictKey)
        .filter(Boolean)
    );

    userIgnoreIndex = new Set(
      userIgnoreTerms
        .map(strictKey)
        .filter(Boolean)
    );

    const keywordMap = new Map();

    for (const rawKeyword of CONFIG.builtinIgnoreKeywords) {
      const keyword = cleanText(rawKeyword);
      const key = strictKey(keyword);
      if (!key) continue;

      keywordMap.set(key, {
        keyword,
        key,
        source: "builtin"
      });
    }

    for (const rawKeyword of userIgnoreKeywords) {
      const keyword = cleanText(rawKeyword);
      const key = strictKey(keyword);
      if (!key) continue;

      if (!keywordMap.has(key)) {
        keywordMap.set(key, {
          keyword,
          key,
          source: "user"
        });
      }
    }

    // 更长、更具体的关键词优先。
    ignoreKeywordEntries = [...keywordMap.values()]
      .sort((a, b) =>
        b.key.length - a.key.length ||
        a.keyword.localeCompare(b.keyword, "zh-CN")
      );
  }
  rebuildRuleIndexes();

  function persistUserRules() {
    localStorage.setItem(
      USER_ALIAS_STORAGE_KEY,
      JSON.stringify(userAliasMap)
    );

    localStorage.setItem(
      USER_IGNORE_STORAGE_KEY,
      JSON.stringify(userIgnoreTerms)
    );

    localStorage.setItem(
      USER_IGNORE_KEYWORD_STORAGE_KEY,
      JSON.stringify(userIgnoreKeywords)
    );

    rebuildRuleIndexes();
  }

  function getUniqueStandardByKey(key) {
    const values = [...(STANDARD_KEY_INDEX.get(key) || [])];
    return values.length === 1 ? values[0] : "";
  }

  function resolveCanonical(value) {
    const raw = cleanText(value);
    if (!raw) return null;

    const key = strictKey(raw);
    if (!key) return null;

    const exact = getUniqueStandardByKey(key);
    if (exact) {
      return {
        canonical: exact,
        matchType: "standard"
      };
    }

    const aliasCanonical = aliasIndex.get(key);
    if (aliasCanonical) {
      return {
        canonical: aliasCanonical,
        matchType:
          Object.prototype.hasOwnProperty.call(userAliasMap, raw) ||
          Object.keys(userAliasMap).some(alias => strictKey(alias) === key)
            ? "user-alias"
            : "builtin-alias"
      };
    }

    return null;
  }

  function getAutofillHazardName(value) {
    const raw = cleanText(value);
    if (!raw) return "";

    const resolved =
      resolveCanonical(raw);

    return cleanText(
      resolved?.canonical ||
      raw
    );
  }

  function matchHazards(left, right) {
    const leftResolved = resolveCanonical(left);
    const rightResolved = resolveCanonical(right);

    if (
      leftResolved &&
      rightResolved &&
      leftResolved.canonical === rightResolved.canonical
    ) {
      return {
        matched: true,
        type:
          leftResolved.matchType === "standard" &&
          rightResolved.matchType === "standard"
            ? "standard"
            : "alias"
      };
    }

    return { matched: false, type: "none" };
  }

  function similarityText(value) {
    return normalizeBase(value)
      .replace(/[()"';:,，。、“”‘’+－—–−‐‑‒]/g, "")
      // 只用于候选推荐，不改变正式匹配结果。
      .replace(/其它/g, "其他")
      .replace(/噪音/g, "噪声");
  }

  function makeBigrams(value) {
    const text = similarityText(value);
    if (text.length < 2) return text ? [text] : [];

    const list = [];
    for (let index = 0; index < text.length - 1; index++) {
      list.push(text.slice(index, index + 2));
    }
    return list;
  }

  function diceCoefficient(left, right) {
    const a = makeBigrams(left);
    const b = makeBigrams(right);

    if (!a.length || !b.length) {
      return similarityText(left) === similarityText(right) ? 1 : 0;
    }

    const counts = new Map();
    for (const item of a) {
      counts.set(item, (counts.get(item) || 0) + 1);
    }

    let intersections = 0;
    for (const item of b) {
      const count = counts.get(item) || 0;
      if (count > 0) {
        intersections++;
        counts.set(item, count - 1);
      }
    }

    return 2 * intersections / (a.length + b.length);
  }

  function commonPrefixRatio(left, right) {
    const a = similarityText(left);
    const b = similarityText(right);
    const limit = Math.min(a.length, b.length);
    let same = 0;

    while (same < limit && a[same] === b[same]) same++;
    return limit ? same / limit : 0;
  }

  function levenshteinDistance(left, right) {
    const a = similarityText(left);
    const b = similarityText(right);

    if (!a) return b.length;
    if (!b) return a.length;

    const previous = Array.from(
      { length: b.length + 1 },
      (_, index) => index
    );

    for (let row = 1; row <= a.length; row++) {
      const current = [row];

      for (let column = 1; column <= b.length; column++) {
        const substitutionCost =
          a[row - 1] === b[column - 1] ? 0 : 1;

        current[column] = Math.min(
          current[column - 1] + 1,
          previous[column] + 1,
          previous[column - 1] + substitutionCost
        );
      }

      for (let index = 0; index < current.length; index++) {
        previous[index] = current[index];
      }
    }

    return previous[b.length];
  }

  function calculateSimilarity(left, right) {
    const a = similarityText(left);
    const b = similarityText(right);

    if (!a || !b) return 0;
    if (a === b) return 100;

    const maximumLength = Math.max(a.length, b.length);
    const editSimilarity = maximumLength
      ? 1 - levenshteinDistance(a, b) / maximumLength
      : 0;

    const dice = diceCoefficient(a, b);
    const prefix = commonPrefixRatio(a, b);
    const containment =
      a.includes(b) || b.includes(a)
        ? Math.min(a.length, b.length) / maximumLength
        : 0;

    const score =
      editSimilarity * 58 +
      dice * 24 +
      prefix * 10 +
      containment * 8;

    return Math.max(0, Math.min(99, Math.round(score)));
  }

  function getBestSimilarityCandidate(raw) {
    return getSimilaritySuggestions(raw, "", 1)[0] || null;
  }

  function getSimilaritySuggestions(raw, query = "", limit = 12) {
    const queryKey = similarityText(query);

    return STANDARD_NAMES
      .filter(name => {
        if (!queryKey) return true;
        return similarityText(name).includes(queryKey);
      })
      .map(name => ({
        name,
        score: calculateSimilarity(raw, name)
      }))
      .sort((a, b) =>
        b.score - a.score ||
        a.name.localeCompare(b.name, "zh-CN")
      )
      .slice(0, limit);
  }

  function resolveIgnoreRule(value) {
    const raw = cleanText(value);
    const key = strictKey(raw);

    if (!key) return null;

    // 标准危害和已经确认的别名优先级最高。
    if (resolveCanonical(raw)) return null;

    if (userIgnoreIndex.has(key)) {
      return {
        matched: true,
        type: "exact",
        source: "user",
        rule: raw
      };
    }

    if (builtinIgnoreIndex.has(key)) {
      return {
        matched: true,
        type: "exact",
        source: "builtin",
        rule: raw
      };
    }

    const keywordEntry =
      ignoreKeywordEntries.find(item =>
        key.includes(item.key)
      );

    if (keywordEntry) {
      return {
        matched: true,
        type: "keyword",
        source: keywordEntry.source,
        rule: keywordEntry.keyword
      };
    }

    return null;
  }

  function isExactIgnoredToken(value) {
    const key = strictKey(value);
    if (!key) return false;

    if (resolveCanonical(value)) return false;

    return (
      userIgnoreIndex.has(key) ||
      builtinIgnoreIndex.has(key)
    );
  }

  function isIgnoredToken(value) {
    return Boolean(
      resolveIgnoreRule(value)
    );
  }

  function uniqueHazards(items) {
    const map = new Map();

    for (const item of items) {
      const raw = cleanText(item);
      if (!raw) continue;

      const resolved = resolveCanonical(raw);
      const key = resolved
        ? `canonical:${resolved.canonical}`
        : `raw:${strictKey(raw)}`;

      if (!map.has(key)) {
        map.set(key, {
          raw,
          canonical: resolved?.canonical || raw,
          standardResolved: Boolean(resolved),
          resolutionType: resolved?.matchType || "unresolved"
        });
      }
    }

    return [...map.values()];
  }

  function isNonHazardToken(value) {
    const normalized = strictKey(value);
    return CONFIG.nonHazardPatterns.some(pattern => pattern.test(normalized));
  }

  /*
   * 危害名称分隔符智能识别
   *
   * 核心场景是不同录入人员使用不同的单个分隔符：
   *
   *   噪声+苯+甲苯
   *   噪声、苯、甲苯
   *   噪声X苯X甲苯
   *   噪声；苯；甲苯
   *
   * 判断原则：
   *
   * 1. + / ＋ 始终是明确分隔符。
   * 2. 其他符号在危害段外层重复出现时，
   *    识别为该套餐所使用的分隔符。
   * 3. 只出现一次时，只有左右两侧都能明确识别，
   *    才允许作为分隔符。
   * 4. 括号内部符号不参与检测。
   * 5. 标准危害名称整体优先，避免拆坏：
   *      汽油、溶剂汽油
   *      氯，氯气
   *      1,2,3-三氯丙烷
   *      X射线
   * 6. 横杠不作为危害分隔符，避免破坏化学名称。
   */

  const HAZARD_SEPARATOR_KIND_MAP = new Map([
    ["+", "+"],
    ["＋", "+"],

    ["、", "、"],

    [",", ","],
    ["，", ","],

    [";", ";"],
    ["；", ";"],

    ["|", "|"],
    ["｜", "|"],

    ["/", "/"],
    ["／", "/"],

    ["\\", "\\"],

    ["&", "&"],
    ["＆", "&"],

    ["#", "#"],
    ["＃", "#"],

    ["*", "*"],
    ["＊", "*"],

    ["X", "x"],
    ["x", "x"],
    ["×", "x"],
    ["✕", "x"],
    ["✖", "x"],

    ["·", "·"],
    ["•", "·"],

    ["。", "。"]
  ]);

  const HAZARD_OPEN_BRACKETS = new Set([
    "(", "（",
    "[", "【", "〔", "［",
    "{", "｛"
  ]);

  const HAZARD_CLOSE_BRACKETS = new Set([
    ")", "）",
    "]", "】", "〕", "］",
    "}", "｝"
  ]);

  // 仅清理明显的标点型首尾分隔符。
  // 不包含 X / x，避免把“X射线”的 X 删除。
  const HAZARD_EDGE_SEPARATOR_RE =
    /^[+＋、,，;；|｜/／\\&＆#＃*＊×✕✖·•。]+|[+＋、,，;；|｜/／\\&＆#＃*＊×✕✖·•。]+$/g;

  // 配置的分隔符 → 归一到 kind 集合（"+" / "、" / "," …）
  function getConfiguredSeparatorKinds() {
    const kinds = new Set();

    for (const char of hazardSeparators) {
      const kind = HAZARD_SEPARATOR_KIND_MAP.get(char);

      // 空白单独处理：写成「空格」也允许，但要用户明确填进去。
      if (kind) kinds.add(kind);
    }

    return kinds;
  }

  function saveSeparatorConfig(chars, guessEnabled) {
    hazardSeparators = String(chars ?? "");
    hazardSeparatorGuess = Boolean(guessEnabled);

    try {
      localStorage.setItem(SEPARATOR_STORAGE_KEY, hazardSeparators);
      localStorage.setItem(
        SEPARATOR_GUESS_STORAGE_KEY,
        hazardSeparatorGuess ? "1" : "0"
      );
    } catch (_) {}
  }

  function scanOuterHazardSeparators(value) {
    const text = String(value ?? "");
    const groups = [];
    let bracketDepth = 0;

    for (
      let index = 0;
      index < text.length;
    ) {
      const char = text[index];

      if (
        HAZARD_OPEN_BRACKETS.has(char)
      ) {
        bracketDepth++;
        index++;
        continue;
      }

      if (
        HAZARD_CLOSE_BRACKETS.has(char)
      ) {
        bracketDepth = Math.max(
          0,
          bracketDepth - 1
        );
        index++;
        continue;
      }

      const kind =
        bracketDepth === 0
          ? HAZARD_SEPARATOR_KIND_MAP.get(
            char
          )
          : "";

      if (!kind) {
        index++;
        continue;
      }

      const start = index;
      let end = index + 1;

      // 连续出现的同类字符归为同一个位置，
      // 但正常场景只需一个符号。
      while (
        end < text.length &&
        HAZARD_SEPARATOR_KIND_MAP.get(
          text[end]
        ) === kind
      ) {
        end++;
      }

      groups.push({
        start,
        end,
        kind,
        raw: text.slice(start, end),
        length: end - start
      });

      index = end;
    }

    return groups;
  }

  function splitTextAtSeparatorGroups(
    text,
    groups
  ) {
    if (!groups.length) {
      return [
        cleanText(text)
      ].filter(Boolean);
    }

    const tokens = [];
    let cursor = 0;

    for (const group of groups) {
      tokens.push(
        cleanText(
          text.slice(
            cursor,
            group.start
          )
        )
      );

      cursor = group.end;
    }

    tokens.push(
      cleanText(
        text.slice(cursor)
      )
    );

    return tokens.filter(Boolean);
  }

  function isSafeHazardPartitionToken(
    value
  ) {
    const token = cleanText(value);
    if (!token) return false;

    if (
      resolveCanonical(token) ||
      isNonHazardToken(token) ||
      isExactIgnoredToken(token)
    ) {
      return true;
    }

    /*
     * 关键词无关规则只能用于一个已经独立拆出的单项。
     * 如果文字中仍含可识别分隔符，不能因为其中包含“福利、
     * 健康证、核磁”等关键词就把整段当作无关内容。
     */
    const stillHasOuterSeparators =
      scanOuterHazardSeparators(token)
        .some(group =>
          group.start > 0 &&
          group.end < token.length
        );

    return (
      !stillHasOuterSeparators &&
      isIgnoredToken(token)
    );
  }

  function compareHazardPartition(
    left,
    right
  ) {
    if (!right) return 1;

    // 优先得到更多明确可识别的危害。
    if (
      left.recognizedCount !==
      right.recognizedCount
    ) {
      return (
        left.recognizedCount >
        right.recognizedCount
          ? 1
          : -1
      );
    }

    // 其次减少跨越分隔符的未解析大段。
    if (
      left.unresolvedCost !==
      right.unresolvedCost
    ) {
      return (
        left.unresolvedCost <
        right.unresolvedCost
          ? 1
          : -1
      );
    }

    // 评分仍相同时，优先把重复分隔符真正拆开，
    // 使未知名称分别进入“名称处理”。
    if (
      left.splitCount !==
      right.splitCount
    ) {
      return (
        left.splitCount >
        right.splitCount
          ? 1
          : -1
      );
    }

    return 0;
  }

  function chooseBestHazardPartition(
    text,
    groups
  ) {
    if (!groups.length) {
      return [
        cleanText(text)
      ].filter(Boolean);
    }

    const atoms = [];
    const separators = [];
    let cursor = 0;

    for (const group of groups) {
      atoms.push(
        cleanText(
          text.slice(
            cursor,
            group.start
          )
        )
      );

      separators.push(
        text.slice(
          group.start,
          group.end
        )
      );

      cursor = group.end;
    }

    atoms.push(
      cleanText(
        text.slice(cursor)
      )
    );

    if (atoms.some(atom => !atom)) {
      return splitTextAtSeparatorGroups(
        text,
        groups
      );
    }

    const atomCount = atoms.length;
    const best = Array(
      atomCount + 1
    ).fill(null);

    best[atomCount] = {
      tokens: [],
      recognizedCount: 0,
      unresolvedCost: 0,
      splitCount: 0
    };

    for (
      let startIndex =
        atomCount - 1;
      startIndex >= 0;
      startIndex--
    ) {
      let joined = "";

      for (
        let endIndex = startIndex;
        endIndex < atomCount;
        endIndex++
      ) {
        if (
          endIndex === startIndex
        ) {
          joined = atoms[endIndex];
        } else {
          joined +=
            separators[
              endIndex - 1
            ] +
            atoms[endIndex];
        }

        const token =
          cleanText(joined);

        if (!token) continue;

        const tail =
          best[endIndex + 1];

        if (!tail) continue;

        const recognized =
          isSafeHazardPartitionToken(
            token
          );

        const crossedSeparators =
          endIndex - startIndex;

        const candidate = {
          tokens: [
            token,
            ...tail.tokens
          ],

          recognizedCount:
            tail.recognizedCount +
            (recognized ? 1 : 0),

          unresolvedCost:
            tail.unresolvedCost +
            (
              recognized
                ? 0
                : 1 +
                  crossedSeparators
            ),

          splitCount:
            tail.splitCount +
            (
              endIndex <
              atomCount - 1
                ? 1
                : 0
            )
        };

        if (
          compareHazardPartition(
            candidate,
            best[startIndex]
          ) > 0
        ) {
          best[startIndex] =
            candidate;
        }
      }
    }

    return (
      best[0]?.tokens ||
      splitTextAtSeparatorGroups(
        text,
        groups
      )
    )
      .map(cleanText)
      .filter(Boolean);
  }

  function canUseSingleHazardSeparator(
    text,
    group
  ) {
    const left = cleanText(
      text.slice(0, group.start)
    );

    const right = cleanText(
      text.slice(group.end)
    );

    return Boolean(
      left &&
      right &&
      isSafeHazardPartitionToken(
        left
      ) &&
      isSafeHazardPartitionToken(
        right
      )
    );
  }

  /*
   * 标准名称内嵌符号保护（2026-10-23 新增）
   *
   * 背景：系统字典里有一批标准名本身就带分隔符，
   * 按「符号即分隔符」去拆就会把一个危害拆成好几个：
   *
   *   三氧化铬、铬酸盐、重铬酸盐（按 Cr 计）
   *   → 三氧化铬 + 铬酸盐 + 重铬酸盐（错）
   *
   * 系统字典（681 项）里出现在名称内部的符号统计：
   *   （ ）  -      空格  ,   、   )   (   %    ＜ ＜ ＞ ＞ ≥ ~
   *   ，   ；   β α γ ℃ ` ’ · 等
   * 其中真正会撞上分隔符表的只有：、 ， , ； X
   * 而且几乎都藏在括号里（括号内本来就不参与检测），
   * 只有「三氧化铬、铬酸盐、重铬酸盐（按 Cr 计）」这一条是顶层顿号。
   *
   * 做法：拆分前先把「含顶层分隔符的标准名」整体占位保护起来，
   * 拆完再还原，符号就污染不到拆分逻辑。
   * 名称尾部括号可省略（套餐里常写成不带「（按 Cr 计）」的形式），
   * 但只对这类复合名称、且归属唯一时才启用。
   */

  const HAZARD_NAME_PLACEHOLDER_HEAD = "\uE000";
  const HAZARD_NAME_PLACEHOLDER_TAIL = "\uE001";

  // 逐字归一，按字符缓存（一页上千行，这里会被反复调用）。
  const PHRASE_CHAR_CACHE = new Map();

  function normalizeCharForPhraseMatch(char) {
    const cached = PHRASE_CHAR_CACHE.get(char);
    if (cached !== undefined) return cached;

    let text = char;
    try { text = text.normalize("NFKC"); } catch (_) {}

    text = text
      .replace(/[（【〔［｛]/g, "(")
      .replace(/[）】〕］｝]/g, ")")
      .replace(/[＋]/g, "+")
      .replace(/[－—–−‐‑‒]/g, "-")
      .replace(/[，、]/g, ",")
      .replace(/[；]/g, ";")
      .replace(/[：]/g, ":")
      .replace(/[＜]/g, "<")
      .replace(/[＞]/g, ">")
      .replace(/[％]/g, "%")
      .replace(/[～]/g, "~")
      .replace(/[‘’′＇`´]/g, "'")
      .replace(/[“”＂]/g, '"')
      .toLowerCase();

    PHRASE_CHAR_CACHE.set(char, text);
    return text;
  }

  function toPhraseKey(value) {
    return [...String(value ?? "")]
      .map(normalizeCharForPhraseMatch)
      .join("")
      .replace(/[\s\u3000]+/g, "");
  }

  // 从 startIndex 起把 text 与 phraseKey 逐字对齐（跳过空白），
  // 命中则返回原文中的结束位置，否则 -1。
  function matchPhraseAt(text, startIndex, phraseKey) {
    let index = startIndex;
    let keyIndex = 0;

    while (keyIndex < phraseKey.length) {
      while (index < text.length && /[\s\u3000]/.test(text[index])) index++;
      if (index >= text.length) return -1;

      const normalized = normalizeCharForPhraseMatch(text[index]);
      if (!normalized) {
        index++;
        continue;
      }

      if (!phraseKey.startsWith(normalized, keyIndex)) return -1;

      keyIndex += normalized.length;
      index++;
    }

    return index;
  }

  let compositeHazardPhraseIndex = null;

  function getCompositeHazardPhraseIndex() {
    if (compositeHazardPhraseIndex) return compositeHazardPhraseIndex;

    const entries = [];
    const heads = new Map();

    for (const canonical of STANDARD_NAMES) {
      if (!scanOuterHazardSeparators(canonical).length) continue;

      entries.push({
        key: toPhraseKey(canonical),
        canonical
      });

      // 去掉最外层末尾括号后的主体，
      // 仅当主体本身也含顶层分隔符时才考虑。
      const head = String(canonical)
        .replace(/\s*[（(][^（）()]*[）)]\s*$/, "")
        .trim();

      if (
        !head ||
        head === canonical ||
        head.length < 5 ||
        !scanOuterHazardSeparators(head).length ||
        STANDARD_SET.has(head)
      ) {
        continue;
      }

      const headKey = toPhraseKey(head);

      if (!heads.has(headKey)) {
        heads.set(headKey, {
          key: headKey,
          owners: new Set()
        });
      }

      heads.get(headKey).owners.add(canonical);
    }

    for (const item of heads.values()) {
      if (item.owners.size !== 1) continue;
      entries.push({
        key: item.key,
        canonical: [...item.owners][0]
      });
    }

    // 长名优先，保证「最长命中」。
    entries.sort((a, b) => b.key.length - a.key.length);

    const byFirstChar = new Map();

    for (const entry of entries) {
      const firstChar = entry.key[0];
      if (!firstChar) continue;

      if (!byFirstChar.has(firstChar)) {
        byFirstChar.set(firstChar, []);
      }

      byFirstChar.get(firstChar).push(entry);
    }

    compositeHazardPhraseIndex = {
      entries,
      byFirstChar
    };

    return compositeHazardPhraseIndex;
  }

  function shieldCompositeHazardNames(text) {
    const raw = String(text ?? "");
    const identity = value => String(value ?? "");

    if (!raw) {
      return { text: raw, restore: identity };
    }

    const { entries, byFirstChar } = getCompositeHazardPhraseIndex();

    if (!entries.length) {
      return { text: raw, restore: identity };
    }

    let output = "";
    const shielded = [];
    let index = 0;

    while (index < raw.length) {
      const firstChar = normalizeCharForPhraseMatch(raw[index]);
      const candidates = firstChar
        ? byFirstChar.get(firstChar)
        : null;

      let matched = null;

      if (candidates) {
        for (const entry of candidates) {
          const end = matchPhraseAt(raw, index, entry.key);
          if (end > index) {
            matched = { entry, end };
            break;
          }
        }
      }

      if (!matched) {
        output += raw[index];
        index++;
        continue;
      }

      const token =
        HAZARD_NAME_PLACEHOLDER_HEAD +
        shielded.length +
        HAZARD_NAME_PLACEHOLDER_TAIL;

      shielded.push({
        token,
        canonical: matched.entry.canonical
      });

      output += token;
      index = matched.end;
    }

    if (!shielded.length) {
      return { text: raw, restore: identity };
    }

    return {
      text: output,
      restore: value => {
        let result = String(value ?? "");
        for (const item of shielded) {
          result = result.split(item.token).join(item.canonical);
        }
        return result;
      }
    };
  }

  function splitHazardSegment(segment) {
    const shielded = shieldCompositeHazardNames(
      cleanText(segment)
    );

    return splitHazardSegmentCore(shielded.text)
      .map(shielded.restore)
      .map(cleanText)
      .filter(Boolean);
  }

  function splitHazardSegmentCore(segment) {
    const text = cleanText(segment)
      .replace(
        HAZARD_EDGE_SEPARATOR_RE,
        ""
      )
      .trim();

    if (!text) return [];

    // 整段已经是标准危害或明确规则内容时，
    // 不再检测其中的符号。
    if (
      isSafeHazardPartitionToken(
        text
      )
    ) {
      return [text];
    }

    const allGroups =
      scanOuterHazardSeparators(
        text
      )
        // 首尾的 X 不视为分隔符：
        // 例如 X射线。
        .filter(group =>
          group.start > 0 &&
          group.end < text.length
        );

    if (!allGroups.length) {
      return [text];
    }

    /*
     * 配置了分隔符（默认「+」）时，只按配置的符号拆。
     * 这样名称里的 、 ， ； / 等不再参与猜测。
     * 整段一个配置符号都没有（老数据）时，按开关决定是否兜底猜一次。
     */
    const configuredKinds =
      getConfiguredSeparatorKinds();

    if (configuredKinds.size) {
      const configuredGroups =
        allGroups.filter(group =>
          configuredKinds.has(group.kind)
        );

      if (configuredGroups.length) {
        return splitTextAtSeparatorGroups(
          text,
          configuredGroups
        );
      }

      if (!hazardSeparatorGuess) {
        return [text];
      }
    }

    const occurrenceCount =
      new Map();

    for (const group of allGroups) {
      occurrenceCount.set(
        group.kind,
        (
          occurrenceCount.get(
            group.kind
          ) || 0
        ) + 1
      );
    }

    const eligibleGroups =
      allGroups.filter(group => {
        // + / ＋ 始终是明确分隔符。
        if (group.kind === "+") {
          return true;
        }

        const count =
          occurrenceCount.get(
            group.kind
          ) || 0;

        // 重点场景：
        // 同一个单符号在套餐中多次出现。
        if (count >= 2) {
          return true;
        }

        // 只有两个危害时，分隔符只出现一次。
        // 此时要求左右都能明确识别。
        return (
          count === 1 &&
          canUseSingleHazardSeparator(
            text,
            group
          )
        );
      });

    if (!eligibleGroups.length) {
      return [text];
    }

    return chooseBestHazardPartition(
      text,
      eligibleGroups
    );
  }

  const FIRST_DASH_RE = /[-－—–−‐‑‒]/;

  const GENDER_SUFFIX_RE =
    /(?:[-－—–−‐‑‒]|[+＋、,，;；|｜/／\\&＆#＃*＊Xx×✕✖·•。]+)\s*(女未婚|女已婚|男未婚|男已婚|男|女|未婚|已婚)\s*$/;

  const STAGE_SUFFIX_RE =
    /(?:[+＋]|[-－—–−‐‑‒]|[、,，;；|｜/／\\&＆#＃*＊Xx×✕✖·•。]+)\s*(在岗期间|上岗前|离岗时|离岗后|岗前|岗中|岗后|在岗|离岗|应急检查|应急|复查|随访|职业健康检查)\s*$/;

  const DIALOG_STAGE_SOURCE_ENTRIES = [
    ["在岗期间", "在岗期间"],
    ["离岗后医学随访", "离岗后医学随访"],
    ["应急检查", "应急检查"],
    ["上岗前", "上岗前"],
    ["离岗时", "离岗时"],
    ["离岗后", "离岗后医学随访"],
    ["岗前", "上岗前"],
    ["岗中", "在岗期间"],
    ["岗后", "离岗时"],
    ["在岗", "在岗期间"],
    ["离岗", "离岗时"],
    ["应急", "应急检查"]
  ];

  const DIALOG_STAGE_MAP = new Map(
    DIALOG_STAGE_SOURCE_ENTRIES
      .map(([source, target]) => [
        strictKey(source),
        target
      ])
  );

  function detectPackageStageInfo(packageName) {
    const packageKey =
      strictKey(packageName);

    if (!packageKey) {
      return {
        found: false,
        raw: "",
        canonical: "",
        conflicts: []
      };
    }

    const matches = [];

    for (
      const [source, canonical]
      of DIALOG_STAGE_SOURCE_ENTRIES
    ) {
      const sourceKey =
        strictKey(source);

      if (
        sourceKey &&
        packageKey.includes(sourceKey)
      ) {
        matches.push({
          raw: source,
          canonical
        });
      }
    }

    const uniqueCanonical = new Map();

    for (const match of matches) {
      if (!uniqueCanonical.has(match.canonical)) {
        uniqueCanonical.set(
          match.canonical,
          match
        );
      }
    }

    const uniqueMatches =
      [...uniqueCanonical.values()];

    if (!uniqueMatches.length) {
      return {
        found: false,
        raw: "",
        canonical: "",
        conflicts: []
      };
    }

    if (uniqueMatches.length > 1) {
      return {
        found: true,
        raw: "",
        canonical: "",
        conflicts: uniqueMatches
      };
    }

    return {
      found: true,
      raw: uniqueMatches[0].raw,
      canonical:
        uniqueMatches[0].canonical,
      conflicts: []
    };
  }

  function resolveDialogStageName(stage) {
    return DIALOG_STAGE_MAP.get(strictKey(stage)) || "";
  }

  function stripTrailingPackageMeta(packageName) {
    let body = cleanText(packageName);
    let gender = "";
    let stage = "";

    const genderMatch = body.match(GENDER_SUFFIX_RE);
    if (genderMatch && Number.isInteger(genderMatch.index)) {
      gender = cleanText(genderMatch[1]);
      body = cleanText(body.slice(0, genderMatch.index));
    }

    const stageMatch = body.match(STAGE_SUFFIX_RE);
    if (stageMatch && Number.isInteger(stageMatch.index)) {
      stage = cleanText(stageMatch[1]);
      body = cleanText(body.slice(0, stageMatch.index));
    }

    return { body, gender, stage };
  }

  function extractPackageHazards(packageName) {
    const text = cleanText(packageName);

    if (!text) {
      return {
        hazards: [],
        recognizedHazards: [],
        unresolvedHazards: [],
        irrelevantHazards: [],
        rawMiddle: "",
        skipped: false,
        error: "套餐名称为空"
      };
    }

    const stageInfo =
      detectPackageStageInfo(text);

    /*
     * 只核对名称中含明确在岗状态的套餐。
     * 未包含上岗前、在岗期间、离岗时、离岗后医学随访、
     * 应急检查等状态信息时，整条套餐静默跳过。
     */
    if (!stageInfo.found) {
      return {
        hazards: [],
        recognizedHazards: [],
        unresolvedHazards: [],
        irrelevantHazards: [],
        rawMiddle: "",
        stage: "",
        gender: "",
        skipped: true,
        skipReason:
          "套餐名称未包含在岗信息",
        error: ""
      };
    }

    if (stageInfo.conflicts.length) {
      return {
        hazards: [],
        recognizedHazards: [],
        unresolvedHazards: [],
        irrelevantHazards: [],
        rawMiddle: "",
        stage: "",
        gender: "",
        skipped: false,
        error:
          "套餐名称中包含多个不同的在岗状态：" +
          stageInfo.conflicts
            .map(item => item.canonical)
            .join("、")
      };
    }

    const meta =
      stripTrailingPackageMeta(text);

    const firstDashIndex =
      meta.body.search(FIRST_DASH_RE);

    if (firstDashIndex < 0) {
      return {
        hazards: [],
        recognizedHazards: [],
        unresolvedHazards: [],
        irrelevantHazards: [],
        rawMiddle: "",
        stage: stageInfo.canonical,
        gender: meta.gender,
        skipped: false,
        error:
          "套餐名称中没有找到第一个“-”，无法确定危害段"
      };
    }

    const segment = cleanText(
      meta.body.slice(
        firstDashIndex + 1
      )
    );

    const tokens =
      splitHazardSegment(segment);

    // 只写了「合并条目」的一部分时，照常拆分核对，
    // 另外挂一条「疑似漏写」提示交人工确认（不自动补全）。
    const suspectHazards = detectPartialEquivalentRuns(segment);

    if (!tokens.length) {
      return {
        hazards: [],
        recognizedHazards: [],
        unresolvedHazards: [],
        irrelevantHazards: [],
        rawMiddle: segment,
        stage: stageInfo.canonical,
        gender: meta.gender,
        skipped: false,
        error:
          "第一个“-”之后没有读取到可用的危害内容"
      };
    }

    const potentialHazards = [];
    const irrelevantHazards = [];

    for (const token of tokens) {
      const stageName =
        resolveDialogStageName(token);

      const ignoreRule =
        resolveIgnoreRule(token);

      const metadataExcluded =
        Boolean(
          stageName ||
          isNonHazardToken(token)
        );

      if (
        metadataExcluded ||
        ignoreRule
      ) {
        let reason =
          "检查阶段、性别或婚姻状态";

        if (ignoreRule?.type === "keyword") {
          reason =
            `命中无关关键词“${ignoreRule.rule}”`;
        } else if (ignoreRule) {
          reason =
            "已列入无关内容";
        }

        irrelevantHazards.push({
          raw: token,
          reason,
          ignoreType:
            ignoreRule?.type || "metadata",
          ignoreRule:
            ignoreRule?.rule || ""
        });

        continue;
      }

      potentialHazards.push(token);
    }

    const hazards =
      uniqueHazards(potentialHazards);

    const recognizedHazards =
      hazards.filter(
        item => item.standardResolved
      );

    const unresolvedHazards =
      hazards.filter(
        item => !item.standardResolved
      );

    return {
      hazards,
      recognizedHazards,
      unresolvedHazards,
      irrelevantHazards,
      suspectHazards,
      rawMiddle: segment,
      stage: stageInfo.canonical,
      gender: meta.gender,
      skipped: false,
      error: ""
    };
  }

  function extractCellHazards(cell) {
    if (!cell) return [];

    const tagTexts = [...cell.querySelectorAll("span.el-tag")]
      .map(element => cleanText(element.innerText || element.textContent))
      .filter(Boolean);
    if (tagTexts.length) return uniqueHazards(tagTexts);

    const separateTexts = [...cell.querySelectorAll(".cell > span, .cell > div > span")]
      .map(element => cleanText(element.innerText || element.textContent))
      .filter(Boolean);
    if (separateTexts.length > 1) return uniqueHazards(separateTexts);

    const raw = cleanText(cell.innerText || cell.textContent);

    // 单元格退化为纯文本时同样要保护名称内嵌符号，
    // 否则「三氧化铬、铬酸盐、重铬酸盐（按 Cr 计）」会被拆成三行。
    const shielded = shieldCompositeHazardNames(raw);

    return uniqueHazards(shielded.text
      .split(/[\r\n、，,；;|｜\u2028\u2029\u001E\u001F]+/)
      .map(cleanText)
      .filter(Boolean)
      .map(shielded.restore));
  }

  let equivalentHazardGroupIndex = null;

  function getEquivalentHazardGroupIndex() {
    if (equivalentHazardGroupIndex) return equivalentHazardGroupIndex;

    equivalentHazardGroupIndex = new Map();

    for (const group of CONFIG.equivalentHazardGroups || []) {
      const names = (group || [])
        .map(cleanText)
        .filter(Boolean);

      if (names.length < 2) continue;

      const composite = resolveCanonical(names[0])?.canonical || "";
      const parts = names
        .slice(1)
        .map(name => resolveCanonical(name)?.canonical || "");

      if (!composite || parts.some(part => !part)) continue;

      equivalentHazardGroupIndex.set(composite, parts);
    }

    return equivalentHazardGroupIndex;
  }

  /*
   * 「只写了合并条目的一部分」检测（2026-10-23 红领巾定规则）
   *
   * 系统整条名称：三氧化铬、铬酸盐、重铬酸盐（按 Cr 计）
   * 套餐里只写：  三氧化铬、铬酸盐
   *
   * 规定：**不自动补全成整条**，也不静默当成两个独立危害放过 ——
   * 命中就在该行挂「疑似漏写」提示，交人工判断。
   *
   * 做法：在原文上找「同一组里连续 2 项及以上、但没写全」的片段。
   * 整条完整出现的部分先被 shieldCompositeHazardNames 占位掉，
   * 所以不会把写全的当成漏写；也不依赖用户把分隔符写成哪种符号。
   */

  // 两个分项之间允许出现的分隔写法（一个字符即可）
  const HAZARD_GAP_RE = /[+＋、,，;；|｜/／\\&＆#＃*＊×✕✖·•。\s]/;

  // 一个分项在原文里可能有多种写法：带括号全称 / 去掉括号的主体名
  const HAZARD_PART_KEY_CACHE = new Map();

  function getHazardPartKeys(part) {
    const cached = HAZARD_PART_KEY_CACHE.get(part);
    if (cached) return cached;

    const keys = [toPhraseKey(part)];
    const head = String(part)
      .replace(/\s*[（(][^（）()]*[）)]\s*$/, "")
      .trim();

    if (head && head !== part) keys.push(toPhraseKey(head));

    HAZARD_PART_KEY_CACHE.set(part, keys);
    return keys;
  }

  function matchHazardPartAt(text, index, part) {
    let matchedEnd = -1;

    for (const key of getHazardPartKeys(part)) {
      const end = matchPhraseAt(text, index, key);
      if (end > matchedEnd) matchedEnd = end;
    }

    return matchedEnd;
  }

  function matchHazardPartsChainAt(text, index, parts) {
    let cursor = index;

    for (let i = 0; i < parts.length; i++) {
      if (i > 0) {
        const beforeGap = cursor;

        while (
          cursor < text.length &&
          HAZARD_GAP_RE.test(text[cursor])
        ) {
          cursor++;
        }

        // 两个分项之间必须真的隔着一个分隔符，
        // 否则「甲苯三氧化铬」这种连写也会被误判。
        if (cursor === beforeGap) return -1;
      }

      const end = matchHazardPartAt(text, cursor, parts[i]);

      if (end <= cursor) return -1;

      cursor = end;
    }

    return cursor;
  }

  function detectPartialEquivalentRuns(text) {
    const index = getEquivalentHazardGroupIndex();

    if (!index.size || !text) return [];

    // 先把写全的合并名占位，避免「整条的前 2 项」被当成漏写。
    const shielded = shieldCompositeHazardNames(text);
    const source = shielded.text;
    const runs = [];
    let position = 0;

    while (position < source.length) {
      let best = null;

      for (const [composite, parts] of index) {
        if (parts.length < 2) continue;

        for (let length = parts.length - 1; length >= 2; length--) {
          for (
            let offset = 0;
            offset + length <= parts.length;
            offset++
          ) {
            const end = matchHazardPartsChainAt(
              source,
              position,
              parts.slice(offset, offset + length)
            );

            if (end <= position) continue;
            if (best && best.end - best.start >= end - position) continue;

            best = {
              start: position,
              end,
              composite,
              missing: parts.filter(
                (part, partIndex) =>
                  partIndex < offset ||
                  partIndex >= offset + length
              )
            };
          }
        }
      }

      if (!best) {
        position++;
        continue;
      }

      runs.push({
        raw: shielded.restore(source.slice(best.start, best.end)),
        composite: best.composite,
        missing: best.missing
      });

      position = best.end;
    }

    return runs;
  }

  /*
   * 「没被分隔符切开的整段就是一个危害」—— 合并条目不再拆成分项去比（v4.7.1）。
   *
   * 合并条目（如「三氧化铬、铬酸盐、重铬酸盐（按 Cr 计）」）在系统字典里是一条，
   * 名称里写它就是一条危害。以前把它展开成 3 个分项去比，系统只选了其中 2 项时
   * 会报「匹配缺失：重铬酸盐（按 Cr 计）」—— 名称里根本没有单独写过这一项，属误报。
   *
   * 判定（两边都按"条"比，v4.7.2）：
   *   ① 两边写同一条                        ⇒ 匹配
   *   ② 一边写合并条目、另一边把它的分项全选齐 ⇒ 匹配（含义相同，只是写法不同）
   *   ③ 其它写法差异一律照实报：名称有、系统没有 ⇒ 匹配缺失（缺的是整条）；
   *      系统有、名称没有 ⇒ 危害多出。不另设"写法不一致"这种第三态。
   */
  function buildHazardSideMap(items) {
    const map = new Map();

    for (const item of items) {
      if (!item.standardResolved) continue;
      if (!map.has(item.canonical)) map.set(item.canonical, item);
    }

    return map;
  }

  function resolvePartKey(part) {
    return resolveCanonical(part)?.canonical || part;
  }

  /*
   * 合并条目 ↔ 分项「全选齐」：只有这一种情况内部消化成匹配。
   * 只选了几项时什么都不做（不摘除、不改写），让两边各自按条进缺失 / 多出。
   */
  function takeEquivalentPair(ownerMap, otherMap, matchedFrom) {
    const index = getEquivalentHazardGroupIndex();

    for (const canonical of [...ownerMap.keys()]) {
      const parts = index.get(canonical);
      if (!parts || !parts.length) continue;
      if (otherMap.has(canonical)) continue; // 两边都写合并条目 ⇒ 普通匹配，交给后面

      const partKeys = parts.map(resolvePartKey);
      if (!partKeys.every(key => otherMap.has(key))) continue; // 没选齐 ⇒ 各算各的

      ownerMap.delete(canonical);
      partKeys.forEach(key => otherMap.delete(key));
      matchedFrom.push({ composite: canonical });
    }
  }

  function compareHazardLists(packageHazards, cellHazards) {
    const packageMap = buildHazardSideMap(packageHazards);
    const cellMap = buildHazardSideMap(cellHazards);

    const matchedFrom = [];

    takeEquivalentPair(packageMap, cellMap, matchedFrom);
    takeEquivalentPair(cellMap, packageMap, matchedFrom);

    const packageOnly = [...packageMap.values()].filter(
      item => !cellMap.has(item.canonical)
    );

    const cellOnly = [...cellMap.values()].filter(
      item => !packageMap.has(item.canonical)
    );

    return {
      packageOnly,
      cellOnly,
      matchedFrom,
      comparedPackageCount: packageMap.size + matchedFrom.length,
      comparedCellCount: cellMap.size + matchedFrom.length,
      isMatched: packageOnly.length === 0 && cellOnly.length === 0
    };
  }

  function getDirectChildByClass(parent, className) {
    return [...(parent?.children || [])]
      .find(child => child.classList?.contains(className)) || null;
  }

  function getHeaderInfo(tableRoot) {
    const headerWrapper = getDirectChildByClass(tableRoot, "el-table__header-wrapper");
    if (!headerWrapper) return null;

    const headerCells = [...headerWrapper.querySelectorAll("thead tr th")];
    const headers = headerCells.map(cell => strictKey(
      cell.querySelector(".cell")?.innerText || cell.innerText || cell.textContent
    ));
    const findIndex = name => headers.findIndex(header => header === strictKey(name));

    const packageIndex = findIndex("套餐名称");
    const hazardIndex = findIndex("危害因素");
    if (packageIndex < 0 || hazardIndex < 0) return null;

    return {
      packageIndex,
      hazardIndex,
      codeIndex: findIndex("套餐编码"),
      sequenceIndex: findIndex("序号"),
      stageIndex: findIndex("在岗状态")
    };
  }

  function findPackageTables() {
    return [...document.querySelectorAll(".el-table")]
      .map(tableRoot => ({ tableRoot, headerInfo: getHeaderInfo(tableRoot) }))
      .filter(item => item.headerInfo)
      .map(item => {
        const bodyWrapper = getDirectChildByClass(item.tableRoot, "el-table__body-wrapper");
        const bodyTable = bodyWrapper
          ? getDirectChildByClass(bodyWrapper, "el-table__body") || bodyWrapper.querySelector("table.el-table__body")
          : null;
        const tbody = bodyTable?.querySelector("tbody");
        const rows = tbody
          ? [...tbody.children].filter(row => row.matches("tr.el-table__row"))
          : [];
        return { ...item, rows };
      })
      .filter(item => item.rows.length);
  }

  function getDirectCells(row) {
    return [...row.children].filter(child => child.tagName === "TD");
  }

  function removeExistingMarks() {
    document.querySelectorAll(".dime-hazard-row-missing-v3, .dime-hazard-row-parse-error-v3")
      .forEach(element => element.classList.remove(
        "dime-hazard-row-missing-v3", "dime-hazard-row-parse-error-v3"
      ));

    document.querySelectorAll(
      ".dime-hazard-cell-source-v3, .dime-hazard-cell-target-v3, " +
      ".dime-hazard-cell-parse-error-v3, .dime-hazard-cell-stage-v4"
    ).forEach(element => element.classList.remove(
      "dime-hazard-cell-source-v3",
      "dime-hazard-cell-target-v3",
      "dime-hazard-cell-parse-error-v3",
      "dime-hazard-cell-stage-v4"
    ));

    document.querySelectorAll("." + MARKER_CLASS).forEach(element => element.remove());
  }

  function getCellContentContainer(cell) {
    return cell?.querySelector(":scope > .cell") || cell;
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
    } catch (_) {
      const input = document.createElement("textarea");
      input.value = text;
      input.style.position = "fixed";
      input.style.left = "-9999px";
      document.body.appendChild(input);
      input.select();
      document.execCommand("copy");
      input.remove();
    }

    // 复制操作保持静默，不再显示提示，避免挤压工具排版。
  }

  function makeCopyButton(name, unresolved = false) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "dime-hazard-copy-name-v3" + (unresolved ? " is-unresolved" : "");
    button.textContent = name;
    button.title = unresolved
      ? "未在标准库中精确定位；点击复制当前名称"
      : "点击复制标准名称";
    button.addEventListener("click", event => {
      event.stopPropagation();
      copyText(name);
    });
    return button;
  }


  function appendDifferenceMarker(cell, packageOnly, cellOnly) {
    const container = getCellContentContainer(cell);
    if (!container) return;

    const marker = document.createElement("div");
    marker.className = `${MARKER_CLASS} ${MARKER_CLASS}--difference`;

    if (packageOnly.length) {
      const block = document.createElement("div");
      block.className = "dime-hazard-diff-block-v4 is-missing";

      const label = document.createElement("div");
      label.className = "dime-hazard-marker-label-v3";
      label.textContent = "匹配缺失｜套餐名称有，危害因素未选择：";
      block.appendChild(label);

      packageOnly.forEach(item => {
        block.appendChild(makeCopyButton(item.canonical, false));
      });

      marker.appendChild(block);
    }

    if (cellOnly.length) {
      const block = document.createElement("div");
      block.className = "dime-hazard-diff-block-v4 is-extra";

      const label = document.createElement("div");
      label.className = "dime-hazard-marker-label-v3";
      label.textContent = "危害多出｜套餐名称未包含，危害因素已选择：";
      block.appendChild(label);

      cellOnly.forEach(item => {
        block.appendChild(makeCopyButton(item.canonical, false));
      });

      marker.appendChild(block);
    }

    container.appendChild(marker);
  }

  function appendWarningMarker(cell, message) {
    const container = getCellContentContainer(cell);
    if (!container) return;

    const marker = document.createElement("div");
    marker.className = `${MARKER_CLASS} ${MARKER_CLASS}--warning`;
    marker.textContent = message;
    container.appendChild(marker);
  }

  function markDifference(row, hazardCell, packageOnly, cellOnly) {
    row.classList.add("dime-hazard-row-missing-v3");
    hazardCell.classList.add("dime-hazard-cell-target-v3");
    appendDifferenceMarker(hazardCell, packageOnly, cellOnly);
  }

  function markStageIssue(stageCell, message) {
    if (!stageCell) return;
    stageCell.classList.add("dime-hazard-cell-stage-v4");
    appendWarningMarker(stageCell, message);
  }

  function markParseError(row, packageCell, message) {
    row.classList.add("dime-hazard-row-parse-error-v3");
    packageCell.classList.add("dime-hazard-cell-parse-error-v3");
    appendWarningMarker(packageCell, message);
  }

  function scrollToResult(result) {
    const row = result.row;
    if (!row?.isConnected) return;
    row.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
    row.classList.remove("dime-hazard-row-flash-v3");
    void row.offsetWidth;
    row.classList.add("dime-hazard-row-flash-v3");
    setTimeout(() => row.classList.remove("dime-hazard-row-flash-v3"), 1800);
  }

  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = `
    /* v4.10.1 侧边栏：与页面融为一体 —— 通高、贴边、无圆角无阴影，只留一条分隔线 */
    #${TOOL_ID}{
      position:fixed;top:0;bottom:auto;z-index:2147483000;
      width:var(--dime-hazard-panel-w,clamp(330px,25vw,420px));max-width:calc(100vw - 24px);
      height:100vh;
      min-width:0;min-height:0;
      display:flex;flex-direction:column;box-sizing:border-box;
      overflow:hidden;border:0;background:#fff;
      font-family:"Microsoft YaHei",sans-serif;color:#303133;
      animation:dime-hazard-panel-in .18s cubic-bezier(.4,0,.2,1)
    }
    #${TOOL_ID}.dock-right{right:0;left:auto;border-left:1px solid #dcdfe6}
    #${TOOL_ID}.dock-left{left:0;right:auto;border-right:1px solid #dcdfe6}
    @keyframes dime-hazard-panel-in{
      from{opacity:.35;transform:translateX(18px)}
      to{opacity:1;transform:none}
    }
    #${TOOL_ID}.dock-left{animation-name:dime-hazard-panel-in-left}
    @keyframes dime-hazard-panel-in-left{
      from{opacity:.35;transform:translateX(-18px)}
      to{opacity:1;transform:none}
    }
    #${TOOL_ID}.is-dragging,
    #${TOOL_ID}.is-resizing,
    #${TOOL_ID}.is-height-resizing{user-select:none}
    /* v4.10.4 宽度拖拽：把手铺满"靠页面那一侧"的整条边缘（靠右停靠时在左缘，靠左时在右缘），
       平时是透明的 7px 感应带，hover / 拖动时才浮出一条蓝线。中部那截被收起把手压着
       （它 z-index 更高），点不到正好互不打扰 */
    #${TOOL_ID} .tool-resize-handle{
      position:absolute;top:0;bottom:0;width:7px;z-index:35;
      cursor:ew-resize;touch-action:none;background:transparent
    }
    #${TOOL_ID}.dock-right .tool-resize-handle{left:0;right:auto}
    #${TOOL_ID}.dock-left .tool-resize-handle{right:0;left:auto}
    #${TOOL_ID} .tool-resize-handle::after{
      content:"";position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);
      width:3px;height:44px;border-radius:4px;background:#409eff;opacity:0;
      transition:opacity .16s
    }
    #${TOOL_ID} .tool-resize-handle:hover::after,
    #${TOOL_ID}.is-resizing .tool-resize-handle::after{opacity:.9}
    #${TOOL_ID} .tool-height-resize-handle{
      position:absolute;left:0;bottom:0;width:100%;height:11px;z-index:11;
      cursor:ns-resize;touch-action:none
    }
    #${TOOL_ID} .tool-height-resize-handle::after{
      content:"";position:absolute;left:50%;bottom:2px;width:44px;height:3px;
      transform:translateX(-50%);border-radius:4px;background:#c0c4cc;opacity:.55
    }
    #${TOOL_ID} .tool-height-resize-handle:hover::after,
    #${TOOL_ID}.is-height-resizing .tool-height-resize-handle::after{
      background:#409eff;opacity:1
    }
    #${TOOL_ID} .tool-header{
      display:flex;align-items:center;justify-content:space-between;padding:12px 14px;
      border-bottom:1px solid #ebeef5;background:#f5f7fa;font-size:16px;
      cursor:default;user-select:none;gap:10px
    }
    #${TOOL_ID} .tool-header-left{
      display:flex;align-items:center;gap:10px;min-width:0
    }
    #${TOOL_ID} .tool-header-left strong{
      white-space:nowrap;overflow:hidden;text-overflow:ellipsis
    }
    /* 折叠态的紧凑条：一行放状态 + 开始核对，不占版面 */
    #${TOOL_ID} .tool-mini-status,
    #${TOOL_ID} .tool-mini-run{display:none}
    #${TOOL_ID} .tool-mini-status{
      font-size:12px;font-weight:400;color:#606266;
      padding-left:10px;border-left:1px solid #dfe6ef;
      white-space:nowrap;overflow:hidden;text-overflow:ellipsis
    }
    #${TOOL_ID} .tool-mini-run{
      align-items:center;justify-content:center;
      padding:4px 12px;margin-left:auto;border:0;border-radius:6px;
      background:#409eff;color:#fff;font-size:12px;font-weight:700;cursor:pointer
    }
    #${TOOL_ID} .tool-mini-run:hover{filter:brightness(.95)}
    #${TOOL_ID}.is-collapsed .tool-header{padding:7px 12px;font-size:13px;background:#fff}
    #${TOOL_ID}.is-collapsed .tool-mini-status,
    #${TOOL_ID}.is-collapsed .tool-mini-run{display:inline-flex}
    #${TOOL_ID} .tool-header-actions{display:flex;align-items:center;gap:4px;margin-right:2px}
    #${TOOL_ID} .tool-header-button{
      height:26px;min-width:26px;display:inline-flex;align-items:center;justify-content:center;gap:3px;
      border:0;border-radius:4px;padding:0 6px;background:transparent;color:#606266;
      font-size:16px;line-height:1;cursor:pointer
    }
    #${TOOL_ID} .tool-header-button:hover{background:#e9edf3;color:#409eff}
    #${TOOL_ID} .tool-header-button-text{font-size:12px;font-weight:700;letter-spacing:0}

    /* v4.10.4 收起把手：跟收起后的竖条（写「开」）同款 —— 同样圆角阴影、圆形图标 + 竖排字。
       关键改动：平时只从面板边缘露出 8px 一条窄带（落在正文内边距里，既不占宽度也不遮字），
       鼠标移上去整条「危害匹配-关」才滑出来，移开就缩回去 —— 不再为它留一整列白 */
    #${TOOL_ID} .tool-edge-collapse{
      position:absolute;top:50%;transform:translateY(-50%);z-index:40;
      display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;
      width:26px;padding:8px 0;box-sizing:border-box;overflow:hidden;
      border:1px solid #1f6fbd;border-radius:6px;
      background:#409eff;color:#fff;cursor:pointer;
      box-shadow:0 3px 10px rgba(64,158,255,.28);
      font-family:"Microsoft YaHei",sans-serif;
      transition:left .18s ease,right .18s ease,box-shadow .16s
    }
    #${TOOL_ID} .tool-edge-collapse:hover{box-shadow:0 5px 16px rgba(64,158,255,.45)}
    #${TOOL_ID} .tool-edge-collapse .edge-icon,
    #${TOOL_ID} .tool-edge-collapse .edge-label{
      opacity:0;transition:opacity .13s ease
    }
    #${TOOL_ID} .tool-edge-collapse:hover .edge-icon,
    #${TOOL_ID} .tool-edge-collapse:hover .edge-label{opacity:1}
    #${TOOL_ID} .tool-edge-collapse .edge-icon{
      width:16px;height:16px;flex:0 0 auto;
      display:inline-flex;align-items:center;justify-content:center;
      border-radius:50%;background:#fff;
      color:#2677c8;font-size:10px;font-weight:700;line-height:1
    }
    #${TOOL_ID} .tool-edge-collapse .edge-label{
      writing-mode:vertical-rl;text-orientation:upright;
      font-size:11px;font-weight:700;letter-spacing:1.5px;line-height:1;white-space:nowrap
    }
    /* 靠右停靠：把手压在面板左缘外侧，常态只露 8px */
    #${TOOL_ID}.dock-right .tool-edge-collapse{left:-18px;right:auto}
    #${TOOL_ID}.dock-right .tool-edge-collapse:hover{left:0}
    /* 靠左停靠：镜像到面板右缘 */
    #${TOOL_ID}.dock-left .tool-edge-collapse{right:-18px;left:auto}
    #${TOOL_ID}.dock-left .tool-edge-collapse:hover{right:0}
    #${TOOL_ID}.is-collapsed .tool-edge-collapse{display:none}
    #${TOOL_ID} .tool-body{
      flex:1;min-height:0;padding:10px 14px 17px;overflow:auto;
      max-height:none
    }
    #${TOOL_ID} .tool-sticky-zone{
      position:sticky;top:-10px;z-index:20;
      margin:-10px -14px 0;padding:10px 14px 9px;
      border-bottom:1px solid #ebeef5;background:#fff;
      box-shadow:0 5px 12px rgba(31,45,61,.08)
    }
    #${TOOL_ID}.is-collapsed{height:auto!important;min-height:0!important;max-height:none!important}
    #${TOOL_ID}.is-collapsed .tool-body,
    #${TOOL_ID}.is-collapsed .tool-resize-handle,
    #${TOOL_ID}.is-collapsed .tool-height-resize-handle{display:none}
    #${TOOL_ID}.is-collapsed .tool-header{border-bottom:0}
    /* 通高侧栏用不到上下调高把手；左右调宽把手见上面 */
    #${TOOL_ID} .tool-height-resize-handle{display:none}
    #${TOOL_ID} .tool-help{
      margin:10px 0 0;border:1px solid #e4e7ed;border-radius:6px;
      background:#f5f7fa;overflow:hidden
    }
    #${TOOL_ID} .tool-help summary{padding:8px 10px;cursor:pointer;color:#606266;font-size:12px;font-weight:700;user-select:none;list-style:none}
    #${TOOL_ID} .tool-help summary::-webkit-details-marker{display:none}
    #${TOOL_ID} .tool-help summary::before{content:"▶";display:inline-block;margin-right:6px;font-size:10px;transition:transform .15s}
    #${TOOL_ID} .tool-help[open] summary::before{transform:rotate(90deg)}
    #${TOOL_ID} .tool-help[open] summary{border-bottom:1px solid #e4e7ed}
    #${TOOL_ID} .tool-tip{padding:8px 10px;background:#fff;color:#606266;font-size:12px;line-height:1.65}
    #${TOOL_ID} .tool-buttons{display:flex;gap:8px}
    #${TOOL_ID} .tool-action{flex:1;padding:9px;border:0;border-radius:6px;color:#fff;font-size:14px;cursor:pointer}
    #${TOOL_ID} .tool-run{background:#409eff}
    #${TOOL_ID} .tool-clear{background:#909399}

    #${TOOL_ID} .tool-reference-buttons{
      display:grid;grid-template-columns:repeat(4,minmax(0,1fr));
      gap:6px;margin-top:8px
    }
    #${TOOL_ID} .tool-reference-button{
      min-width:0;padding:7px 4px;border:1px solid #dcdfe6;
      border-radius:6px;background:#f5f7fa;color:#606266;
      font-size:11px;font-weight:700;cursor:pointer;letter-spacing:0;
      white-space:nowrap;overflow:visible
    }
    #${TOOL_ID} .tool-reference-button:hover{
      border-color:#b3d8ff;background:#ecf5ff;color:#337ecc
    }
    #${TOOL_ID} .tool-reference-button.is-active{
      border-color:#409eff;background:#409eff;color:#fff
    }
    #${TOOL_ID} .tool-reference-panels:empty{display:none}
    #${TOOL_ID} .tool-reference-panels{
      position:relative;z-index:10
    }
    #${TOOL_ID} .tool-reference-panel{
      display:none;margin-top:7px;border:1px solid #d9ecff;
      border-radius:6px;background:#f8fbff;overflow:hidden
    }
    #${TOOL_ID} .tool-reference-panel.is-active{display:block}
    #${TOOL_ID} .tool-reference-panel-header{
      display:flex;align-items:center;justify-content:space-between;gap:8px;
      padding:7px 9px;border-bottom:1px solid #d9ecff;
      background:#ecf5ff;color:#337ecc;font-size:11px;font-weight:700
    }
    #${TOOL_ID} .tool-reference-panel-note{
      padding:6px 9px;border-bottom:1px solid #ebeef5;
      background:#fff;color:#606266;font-size:10px;line-height:1.5
    }
    #${TOOL_ID} .tool-reference-panel-body{
      max-height:260px;padding:7px 9px;overflow:auto;background:#fff
    }
    #${TOOL_ID} .rule-code-row{
      display:flex;align-items:flex-start;justify-content:space-between;
      gap:8px;padding:4px 0;border-bottom:1px dashed #ebeef5
    }
    #${TOOL_ID} .rule-code-row:last-child{border-bottom:0}
    #${TOOL_ID} .rule-code-text{
      min-width:0;flex:1;margin:0;white-space:pre-wrap;word-break:break-all;
      color:#303133;font-family:Consolas,"Courier New",monospace;
      font-size:11px;line-height:1.55;user-select:text
    }
    #${TOOL_ID} .rule-export-actions{
      display:flex;justify-content:flex-end;margin-top:7px
    }
    #${TOOL_ID} .rule-export{
      width:auto;padding:6px 9px;border:0;border-radius:6px;
      color:#fff;font-size:11px;font-weight:700;cursor:pointer
    }
    #${TOOL_ID} .rule-export.alias{background:#409eff}
    #${TOOL_ID} .rule-export.ignore{background:#909399}
    #${TOOL_ID} .tool-copy-all{
      display:none;width:auto;min-width:0;margin:8px 10px 10px auto;
      padding:6px 10px;background:#67c23a;border-radius:6px;
      font-size:11px;font-weight:700
    }
    #${TOOL_ID} .tool-summary{
      margin-top:9px;padding:8px;border:1px solid #e4e7ed;border-radius:6px;
      background:#fff;color:#303133;font-size:13px;line-height:1.5
    }
    #${TOOL_ID} .summary-status{
      display:flex;align-items:center;gap:8px;padding:7px 9px;border-radius:6px;
      border:1px solid #d9ecff;background:#ecf5ff;color:#409eff
    }
    #${TOOL_ID} .summary-status.success{border-color:#c2e7b0;background:#f0f9eb;color:#529b2e}
    #${TOOL_ID} .summary-status.warning{border-color:#f5dab1;background:#fdf6ec;color:#b88230}
    #${TOOL_ID} .summary-status.error{border-color:#fbc4c4;background:#fef0f0;color:#c45656}
    #${TOOL_ID} .summary-status-icon{
      flex:0 0 auto;width:20px;height:20px;border-radius:50%;display:flex;
      align-items:center;justify-content:center;background:currentColor;color:#fff;
      font-weight:700;font-size:12px
    }
    #${TOOL_ID} .summary-status-title{font-size:13px;font-weight:700;color:currentColor}
    #${TOOL_ID} .summary-status-text{margin-top:0;font-size:11px;color:#606266}
    #${TOOL_ID} .summary-block-title{
      display:flex;align-items:center;justify-content:space-between;
      margin-top:7px;color:#606266;font-size:11px;font-weight:700
    }
    #${TOOL_ID} .summary-block-title:first-of-type{margin-top:7px}
    #${TOOL_ID} .summary-grid{
      display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:5px;margin-top:5px
    }
    #${TOOL_ID} .summary-stat{
      min-height:45px;display:flex;flex-direction:column;justify-content:center;
      padding:6px 7px;border:0;border-radius:6px;background:#f7f8fa
    }
    #${TOOL_ID} .summary-stat-label{
      display:block;color:#606266;font-size:10px;font-weight:700;
      line-height:1.25;white-space:nowrap
    }
    #${TOOL_ID} .summary-stat-value{
      display:block;margin-top:2px;color:#303133;font-size:18px;
      line-height:1.1;font-weight:700
    }
    #${TOOL_ID} .summary-stat.total{
      border-color:#dcdfe6;background:#f7f8fa
    }
    #${TOOL_ID} .summary-stat.match{
      border-color:#b3e19d;background:#f0f9eb
    }
    #${TOOL_ID} .summary-stat.match .summary-stat-label,
    #${TOOL_ID} .summary-stat.match .summary-stat-value{color:#529b2e}
    #${TOOL_ID} .summary-stat.missing{
      border-color:#fbc4c4;background:#fef0f0
    }
    #${TOOL_ID} .summary-stat.missing .summary-stat-label,
    #${TOOL_ID} .summary-stat.missing .summary-stat-value{color:#c45656}
    #${TOOL_ID} .summary-stat.extra{
      border-color:#f3d19e;background:#fdf6ec
    }
    #${TOOL_ID} .summary-stat.extra .summary-stat-label,
    #${TOOL_ID} .summary-stat.extra .summary-stat-value{color:#b88230}
    #${TOOL_ID} .summary-stat.is-clickable{
      cursor:pointer;transition:transform .15s,box-shadow .15s
    }
    #${TOOL_ID} .summary-stat.is-clickable:hover{
      transform:translateY(-1px);
      box-shadow:0 4px 10px rgba(31,45,61,.12)
    }
    #${TOOL_ID} .summary-stat.is-clickable:focus-visible{
      outline:2px solid #409eff;outline-offset:1px
    }
    #${TOOL_ID} .summary-secondary-grid{
      display:grid;grid-template-columns:repeat(3,minmax(0,1fr));
      gap:5px;margin-top:6px
    }
    #${TOOL_ID} .summary-secondary-grid.without-parse{
      grid-template-columns:repeat(2,minmax(0,1fr))
    }
    #${TOOL_ID} .summary-mini-stat{
      min-height:38px;display:flex;align-items:center;justify-content:space-between;
      gap:5px;padding:6px 7px;border:0;border-radius:6px;
      background:#f7f8fa;color:#606266
    }
    #${TOOL_ID} .summary-mini-stat-label{
      min-width:0;font-size:10px;font-weight:700;line-height:1.25
    }
    #${TOOL_ID} .summary-mini-stat-value{
      flex:0 0 auto;min-width:25px;height:25px;display:flex;
      align-items:center;justify-content:center;border-radius:6px;
      background:#fff;color:#303133;font-size:15px;font-weight:700
    }
    #${TOOL_ID} .summary-mini-stat.stage.has-issue{
      border-color:#d3c6ee;background:#f5f1fb;color:#7254a3
    }
    #${TOOL_ID} .summary-mini-stat.stage.has-issue .summary-mini-stat-value{
      background:#8b6bb8;color:#fff
    }
    #${TOOL_ID} .summary-mini-stat.names.has-issue{
      border-color:#b3d8ff;background:#ecf5ff;color:#337ecc
    }
    #${TOOL_ID} .summary-mini-stat.names.has-issue .summary-mini-stat-value{
      background:#409eff;color:#fff
    }
    #${TOOL_ID} .summary-mini-stat.parse.has-issue{
      border-color:#f3d19e;background:#fdf6ec;color:#b88230
    }
    #${TOOL_ID} .summary-mini-stat.parse.has-issue .summary-mini-stat-value{
      background:#e6a23c;color:#fff
    }
    #${TOOL_ID} .summary-mini-stat.is-clickable{
      cursor:pointer;transition:transform .15s,box-shadow .15s,border-color .15s
    }
    #${TOOL_ID} .summary-mini-stat.is-clickable:hover{
      transform:translateY(-1px);
      box-shadow:0 4px 10px rgba(31,45,61,.12)
    }
    #${TOOL_ID} .summary-mini-stat.is-clickable:focus-visible{
      outline:2px solid #409eff;outline-offset:1px
    }
    #${TOOL_ID} .batch-panel{
      margin-top:7px;padding:7px;border:1px solid #d3c6ee;
      border-radius:6px;background:#faf8fe
    }
    #${TOOL_ID} .batch-action{
      width:100%;padding:8px 10px;border:0;border-radius:6px;
      background:#8b5cf6;color:#fff;font-size:12px;font-weight:700;
      cursor:pointer
    }
    #${TOOL_ID} .batch-action:hover{filter:brightness(.96)}
    #${TOOL_ID} .batch-action.is-running{background:#e6a23c}
    #${TOOL_ID} .batch-action.is-stopping{
      background:#909399;cursor:wait
    }
    #${TOOL_ID} .batch-status{
      margin-top:5px;color:#7254a3;font-size:10px;line-height:1.5;
      white-space:pre-wrap;word-break:break-word
    }
    /* v4.11 左侧那块 220px 高的纯文本报告框已废弃：批量结论统一出在右侧「核对结果」
       顶部的结论卡片里（下面的 .batch-report 系列）。 */
    #${TOOL_ID} .batch-report{
      border:1px solid #c2e7b0;border-radius:6px;background:#fbfef9;
      overflow:hidden;font-size:12px;line-height:1.55
    }
    #${TOOL_ID} .batch-report.is-stopped{
      border-color:#f5dab1;background:#fffdf8
    }
    #${TOOL_ID} .batch-report.is-failed{
      border-color:#fbc4c4;background:#fffafa
    }
    #${TOOL_ID} .batch-report-head{
      display:flex;align-items:center;justify-content:space-between;gap:8px;
      padding:9px 10px;background:#f0f9eb;border-bottom:1px solid #e1f3d8
    }
    #${TOOL_ID} .batch-report.is-stopped .batch-report-head{background:#fdf6ec;border-bottom-color:#f5dab1}
    #${TOOL_ID} .batch-report.is-failed .batch-report-head{background:#fef0f0;border-bottom-color:#fbc4c4}
    #${TOOL_ID} .batch-report-title{
      min-width:0;font-size:13px;font-weight:700;color:#3f7a24
    }
    #${TOOL_ID} .batch-report.is-stopped .batch-report-title{color:#9a6b24}
    #${TOOL_ID} .batch-report.is-failed .batch-report-title{color:#c45656}
    #${TOOL_ID} .batch-report-copy{
      flex:0 0 auto;padding:4px 9px;border:1px solid #c2e7b0;border-radius:6px;
      background:#fff;color:#529b2e;font-size:11px;font-weight:700;cursor:pointer
    }
    #${TOOL_ID} .batch-report-copy:hover{background:#f0f9eb}
    #${TOOL_ID} .batch-report-stats{
      display:grid;grid-template-columns:repeat(4,minmax(0,1fr));
      gap:6px;padding:9px 10px 0
    }
    #${TOOL_ID} .batch-report-stat{
      padding:6px 7px;border:0;border-radius:6px;background:#fff
    }
    #${TOOL_ID} .batch-report-stat-label{
      display:block;color:#606266;font-size:10px;font-weight:700;white-space:nowrap
    }
    /* v4.15 「已改好·待提交」比原来的两字标签长，四格里容易顶出去 */
    #${TOOL_ID} .batch-report-stat.saved .batch-report-stat-label{
      font-size:9px;letter-spacing:-.2px
    }
    #${TOOL_ID} .batch-report-stat-value{
      display:block;margin-top:1px;color:#303133;font-size:17px;
      font-weight:700;line-height:1.15;font-variant-numeric:tabular-nums
    }
    #${TOOL_ID} .batch-report-stat.saved .batch-report-stat-value{color:#529b2e}
    #${TOOL_ID} .batch-report-stat.skipped .batch-report-stat-value{color:#b88230}
    #${TOOL_ID} .batch-report-stat.failed .batch-report-stat-value{color:#c45656}
    #${TOOL_ID} .batch-report-stat.cost .batch-report-stat-value{font-size:15px;color:#337ecc}
    #${TOOL_ID} .batch-report-notes{
      display:flex;flex-direction:column;gap:4px;padding:9px 10px 0
    }
    #${TOOL_ID} .batch-report-note{
      padding:6px 8px;border-radius:6px;background:#fff;border:1px solid #ebeef5;
      color:#606266;font-size:11.5px;line-height:1.5
    }
    #${TOOL_ID} .batch-report-note.warn{
      border-color:#f5dab1;background:#fdf6ec;color:#9a6b24
    }
    #${TOOL_ID} .batch-report-note.danger{
      border-color:#fbc4c4;background:#fef0f0;color:#c45656
    }
    #${TOOL_ID} .batch-report-list{
      margin:9px 10px 10px;border:1px solid #ebeef5;border-radius:6px;overflow:hidden
    }
    #${TOOL_ID} .batch-report-list > summary{
      display:flex;align-items:center;justify-content:space-between;gap:8px;
      padding:7px 9px;background:#f7f8fa;color:#606266;font-size:11.5px;
      font-weight:700;cursor:pointer;list-style:none;user-select:none
    }
    #${TOOL_ID} .batch-report-list > summary::-webkit-details-marker{display:none}
    #${TOOL_ID} .batch-report-list > summary::before{
      content:"▶";margin-right:5px;font-size:9px;color:#909399;transition:transform .15s
    }
    #${TOOL_ID} .batch-report-list[open] > summary::before{transform:rotate(90deg)}
    #${TOOL_ID} .batch-report-rows{background:#fff}
    #${TOOL_ID} .batch-report-row{
      display:flex;align-items:baseline;gap:7px;padding:5px 9px;
      font-size:11.5px;color:#606266;line-height:1.5
    }
    #${TOOL_ID} .batch-report-row + .batch-report-row{border-top:1px solid #f2f4f7}
    #${TOOL_ID} .batch-report-row .tag{
      flex:0 0 auto;padding:0 6px;border-radius:9px;font-size:10px;font-weight:700;color:#fff
    }
    #${TOOL_ID} .batch-report-row.is-saved .tag{background:#67c23a}
    #${TOOL_ID} .batch-report-row.is-skipped .tag{background:#e6a23c}
    #${TOOL_ID} .batch-report-row.is-failed .tag{background:#f56c6c}
    #${TOOL_ID} .batch-report-row .who{
      flex:0 1 auto;min-width:0;color:#303133;font-weight:700;
      font-variant-numeric:tabular-nums;word-break:break-all
    }
    #${TOOL_ID} .batch-report-row .why{
      flex:1 1 auto;min-width:0;color:#606266;font-size:11px;word-break:break-word
    }
    #${TOOL_ID} .batch-report-row .ms{
      flex:0 0 auto;color:#909399;font-size:10px;font-variant-numeric:tabular-nums
    }
    #${TOOL_ID} [data-result-section]{
      scroll-margin-top:230px
    }
    #${TOOL_ID} .result-section-focus{
      animation:dimeHazardSectionFocus 1.35s ease
    }
    @keyframes dimeHazardSectionFocus{
      0%,100%{box-shadow:none}
      20%,65%{box-shadow:0 0 0 3px rgba(64,158,255,.28)}
    }
    #${TOOL_ID} .summary-section{
      margin-top:8px;padding:8px 9px;border-radius:6px;border:1px solid #d9ecff;
      background:#f4faff;color:#4b6b88
    }
    #${TOOL_ID} .summary-section.warning{border-color:#f5dab1;background:#fdf6ec;color:#9a6b24}
    #${TOOL_ID} .summary-section.maintenance{
      border-color:#b3d8ff;background:#ecf5ff;color:#337ecc
    }
    #${TOOL_ID} .summary-section-title{font-weight:700;color:#303133;margin-bottom:4px}
    #${TOOL_ID} .summary-row{display:flex;justify-content:space-between;gap:12px}
    #${TOOL_ID} .summary-row + .summary-row{margin-top:2px}
    #${TOOL_ID} .summary-row strong{white-space:nowrap;color:inherit}
    #${TOOL_ID} .summary-note{margin-top:5px;padding-top:5px;border-top:1px dashed currentColor;font-size:11px;opacity:.9}
    #${TOOL_ID} .summary-attention-list{
      display:flex;flex-direction:column;gap:6px;margin-top:8px
    }
    #${TOOL_ID} .summary-attention{
      display:flex;align-items:center;justify-content:space-between;gap:10px;
      padding:7px 9px;border:1px solid #e4e7ed;border-radius:6px;
      background:#f7f8fa;font-size:12px;font-weight:700
    }
    #${TOOL_ID} .summary-attention-label{
      min-width:0;display:flex;align-items:center;gap:6px
    }
    #${TOOL_ID} .summary-attention-icon{
      flex:0 0 auto;width:18px;height:18px;border-radius:50%;
      display:inline-flex;align-items:center;justify-content:center;
      color:#fff;font-size:11px;font-weight:700
    }
    #${TOOL_ID} .summary-attention-count{
      flex:0 0 auto;font-size:14px;font-weight:700;white-space:nowrap
    }
    #${TOOL_ID} .summary-attention.danger{
      border-color:#fbc4c4;background:#fef0f0;color:#c45656
    }
    #${TOOL_ID} .summary-attention.danger .summary-attention-icon{background:#f56c6c}
    #${TOOL_ID} .summary-attention.warning{
      border-color:#f5dab1;background:#fdf6ec;color:#b88230
    }
    #${TOOL_ID} .summary-attention.warning .summary-attention-icon{background:#e6a23c}
    #${TOOL_ID} .summary-attention.maintenance{
      border-color:#b3d8ff;background:#ecf5ff;color:#337ecc
    }
    #${TOOL_ID} .summary-attention.maintenance .summary-attention-icon{background:#409eff}
    #${TOOL_ID} .summary-attention.auxiliary{
      border-color:#d3c6ee;background:#f5f1fb;color:#7254a3
    }
    #${TOOL_ID} .summary-attention.auxiliary .summary-attention-icon{background:#8b6bb8}
    #${TOOL_ID} .summary-attention.alias{
      border-color:#bce3dc;background:#eefaf7;color:#3b7f72
    }
    #${TOOL_ID} .summary-attention.alias .summary-attention-icon{background:#5aa897}
    #${TOOL_ID} .summary-quiet-note{
      margin-top:8px;padding:6px 8px;border-radius:6px;
      background:#f7f8fa;color:#606266;font-size:11px;line-height:1.5
    }

    #${TOOL_ID} .tool-results{margin-top:10px;display:flex;flex-direction:column;gap:9px}
    #${TOOL_ID} .result-group{
      border:1px solid #e4e7ed;border-radius:6px;background:#fff;overflow:hidden
    }
    #${TOOL_ID} .result-group-header,
    #${TOOL_ID} .result-group > summary{
      display:flex;align-items:center;justify-content:space-between;gap:10px;
      padding:8px 10px;background:#f5f7fa;color:#606266;font-size:12px;
      font-weight:700;list-style:none;cursor:default
    }
    #${TOOL_ID} .result-group > summary{cursor:pointer;user-select:none}
    #${TOOL_ID} .result-group > summary::-webkit-details-marker{display:none}
    #${TOOL_ID} .result-group > summary::before{
      content:"▶";font-size:9px;color:#909399;transition:transform .15s;margin-right:2px
    }
    #${TOOL_ID} .result-group[open] > summary::before{transform:rotate(90deg)}
    #${TOOL_ID} .result-group.missing{border-color:#fbc4c4}
    #${TOOL_ID} .result-group.missing .result-group-header{background:#fef0f0;color:#c45656}
    #${TOOL_ID} .result-group.parse-error{border-color:#f5dab1}
    #${TOOL_ID} .result-group.parse-error .result-group-header{background:#fdf6ec;color:#b88230}
    #${TOOL_ID} .result-group.maintenance{border-color:#b3d8ff}
    #${TOOL_ID} .result-group.maintenance .result-group-header{
      background:#ecf5ff;color:#337ecc
    }
    #${TOOL_ID} .result-group.unknown{border-color:#d6e4f0}
    #${TOOL_ID} .result-group.unknown > summary{background:#f3f7fb;color:#4b6b88}
    #${TOOL_ID} .result-group-count{
      flex:0 0 auto;padding:1px 7px;border-radius:9px;background:rgba(255,255,255,.75);
      font-size:11px;font-weight:700
    }
    #${TOOL_ID} .result-group-content{display:flex;flex-direction:column;gap:7px;padding:8px}
    #${TOOL_ID} .result-item{
      padding:9px;border:1px solid #ebeef5;border-radius:6px;background:#fff;
      cursor:pointer;font-size:12px;line-height:1.55;word-break:break-word
    }
    #${TOOL_ID} .result-item.missing{border-color:#fbc4c4;background:#fef0f0}
    #${TOOL_ID} .result-item.missing:hover{border-color:#f56c6c}
    #${TOOL_ID} .result-item.parse-error{border-color:#f5dab1;background:#fdf6ec}
    #${TOOL_ID} .result-item.parse-error:hover{border-color:#e6a23c}
    #${TOOL_ID} .result-item.maintenance{
      border-color:#b3d8ff;background:#f4faff
    }
    #${TOOL_ID} .result-item.maintenance:hover{
      border-color:#409eff;background:#ecf5ff
    }
    #${TOOL_ID} .result-item.unknown{border-color:#d6e4f0;background:#f7fafc}
    #${TOOL_ID} .result-item.unknown:hover{border-color:#9fc3df;background:#f1f7fc}
    #${TOOL_ID} .result-kicker{
      display:inline-block;margin-bottom:5px;padding:1px 6px;border-radius:9px;
      font-size:10px;font-weight:700
    }
    #${TOOL_ID} .result-item.missing .result-kicker{background:#f56c6c;color:#fff}
    #${TOOL_ID} .result-item.parse-error .result-kicker{background:#e6a23c;color:#fff}
    #${TOOL_ID} .result-item.maintenance .result-kicker{
      background:#409eff;color:#fff
    }
    #${TOOL_ID} .result-item.unknown .result-kicker{background:#dbe9f4;color:#4b6b88}
    #${TOOL_ID} .result-title{font-weight:700;color:#303133}
    #${TOOL_ID} .result-detail{margin-top:5px}
    #${TOOL_ID} .result-item.missing .result-detail{color:#c45656}
    #${TOOL_ID} .result-item.parse-error .result-detail{color:#9a6b24}
    #${TOOL_ID} .result-item.maintenance .result-detail{color:#337ecc}
    #${TOOL_ID} .result-item.unknown .result-detail{color:#4b6b88}
    #${TOOL_ID} .result-note{margin-top:6px;color:#606266;font-size:11px}
    #${TOOL_ID} .result-item.difference{
      border-color:#fbc4c4;background:#fffafa
    }
    #${TOOL_ID} .difference-line{
      margin-top:7px;padding:8px 9px;border:1px solid transparent;border-radius:6px
    }
    #${TOOL_ID} .difference-line.is-missing{
      border-color:#fbc4c4;background:#fef0f0;color:#c45656
    }
    #${TOOL_ID} .difference-line.is-extra{
      border-color:#f3d19e;background:#fdf6ec;color:#b88230
    }
    #${TOOL_ID} .difference-line strong{
      display:flex;align-items:center;gap:6px;margin-bottom:5px;
      font-size:12px;font-weight:700
    }
    #${TOOL_ID} .difference-line strong::before{
      flex:0 0 auto;width:18px;height:18px;display:inline-flex;
      align-items:center;justify-content:center;border-radius:50%;
      color:#fff;font-size:11px;font-weight:700
    }
    #${TOOL_ID} .difference-line.is-missing strong::before{
      content:"缺";background:#f56c6c
    }
    #${TOOL_ID} .difference-line.is-extra strong::before{
      content:"多";background:#e6a23c
    }

    #${TOOL_ID} .mapping-module{
      border:1px solid #b3d8ff;border-radius:6px;background:#f7fbff;overflow:hidden
    }
    #${TOOL_ID} .mapping-module-header{
      display:flex;align-items:center;justify-content:space-between;gap:10px;
      padding:9px 10px;background:#ecf5ff;color:#337ecc;font-size:12px;font-weight:700
    }
    #${TOOL_ID} .mapping-module-content{
      display:flex;flex-direction:column;gap:8px;padding:8px
    }
    #${TOOL_ID} .mapping-card{
      padding:9px;border:1px solid #d9ecff;border-radius:6px;background:#fff
    }
    #${TOOL_ID} .mapping-name{
      color:#303133;font-size:14px;font-weight:700;word-break:break-all
    }
    #${TOOL_ID} .mapping-meta{
      margin-top:2px;color:#606266;font-size:11px
    }
    #${TOOL_ID} .mapping-search,
    #${TOOL_ID} .mapping-select{
      box-sizing:border-box;width:100%;height:34px;margin-top:7px;
      padding:0 8px;border:1px solid #dcdfe6;border-radius:6px;background:#fff;
      color:#303133;font-family:inherit;font-size:12px;outline:none
    }
    #${TOOL_ID} .mapping-search:focus,
    #${TOOL_ID} .mapping-select:focus{border-color:#409eff}
    #${TOOL_ID} .mapping-actions{
      display:flex;flex-wrap:wrap;gap:6px;margin-top:7px
    }
    #${TOOL_ID} .mapping-action{
      flex:1 1 calc(50% - 3px);padding:7px 8px;border:0;
      border-radius:6px;color:#fff;font-size:12px;
      font-weight:700;cursor:pointer
    }
    #${TOOL_ID} .mapping-save{background:#409eff}
    #${TOOL_ID} .mapping-ignore{background:#909399}
    #${TOOL_ID} .mapping-ignore-keyword{background:#e6a23c}
    #${TOOL_ID} .mapping-copy{background:#67c23a}
    #${TOOL_ID} .rules-box{
      border:1px solid #e4e7ed;border-radius:6px;background:#fff;overflow:hidden
    }
    #${TOOL_ID} .rules-box > summary{
      padding:8px 10px;background:#f5f7fa;color:#606266;
      font-size:12px;font-weight:700;cursor:pointer;list-style:none
    }
    #${TOOL_ID} .rules-box > summary::-webkit-details-marker{display:none}
    #${TOOL_ID} .rules-content{padding:8px}
    #${TOOL_ID} .rule-row{
      display:flex;align-items:flex-start;justify-content:space-between;gap:8px;
      padding:6px 0;border-bottom:1px dashed #ebeef5;font-size:11px
    }
    #${TOOL_ID} .rule-row:last-child{border-bottom:0}
    #${TOOL_ID} .rule-text{
      min-width:0;flex:1;word-break:break-all;line-height:1.5
    }
    #${TOOL_ID} .rule-pending-actions{
      flex:0 0 auto;display:flex;align-items:center;gap:5px
    }
    #${TOOL_ID} .rule-badge{
      flex:0 0 auto;padding:3px 6px;border:1px solid #f3d19e;
      border-radius:4px;background:#fdf6ec;color:#b88230;
      font-family:inherit;font-size:10px;font-weight:700;
      line-height:1.25;cursor:pointer
    }
    #${TOOL_ID} .rule-badge:hover{
      border-color:#e6a23c;background:#e6a23c;color:#fff
    }
    #${TOOL_ID} .rule-badge:active{
      transform:translateY(1px)
    }
    #${TOOL_ID} .rule-delete{
      flex:0 0 auto;padding:3px 7px;border:1px solid #fbc4c4;
      border-radius:4px;background:#fef0f0;color:#f56c6c;
      font-size:10px;font-weight:700;cursor:pointer
    }
    #${TOOL_ID} .rule-delete:hover{
      background:#f56c6c;color:#fff
    }
    #${TOOL_ID} .rule-list-note{
      margin-bottom:6px;padding:6px 7px;border-radius:6px;
      background:#f5f7fa;color:#606266;font-size:11px;line-height:1.5
    }
    #${TOOL_ID} .rule-exclusion-label{
      flex:0 0 92px;color:#606266;font-weight:700
    }
    #${TOOL_ID} .rule-exclusion-value{
      min-width:0;flex:1;color:#606266;line-height:1.55
    }
    #${TOOL_ID} .rule-export-actions{
      display:grid;grid-template-columns:repeat(2,minmax(0,1fr));
      gap:7px;margin-top:8px
    }
    #${TOOL_ID} .rule-export{
      width:100%;padding:8px 6px;border:0;border-radius:6px;
      color:#fff;font-size:12px;font-weight:700;cursor:pointer
    }
    #${TOOL_ID} .rule-export.alias{background:#409eff}
    #${TOOL_ID} .rule-export.ignore{background:#909399}
    #${TOOL_ID} .result-copy-list{display:flex;flex-wrap:wrap;gap:4px;margin-top:5px}
    #${TOOL_ID} .tool-toast{display:none;margin-top:8px;padding:6px 8px;border-radius:4px;background:#f0f9eb;color:#67c23a;font-size:12px;word-break:break-all}

    tr.dime-hazard-row-parse-error-v3 > td{background:#fffaf0 !important}
    td.dime-hazard-cell-target-v3{
      box-shadow:inset 0 0 0 2px #f56c6c !important;
      background:#fffafa !important
    }
    td.dime-hazard-cell-stage-v4{
      box-shadow:inset 0 0 0 2px #8b6bb8 !important;
      background:#faf8fe !important
    }
    td.dime-hazard-cell-parse-error-v3{box-shadow:inset 0 0 0 2px #e6a23c !important;background:#fdf6ec !important}
    .${MARKER_CLASS}{display:block;margin-top:6px;padding:6px;border-radius:6px;font-size:12px;font-weight:700;line-height:1.45;white-space:normal;word-break:break-word}
    .${MARKER_CLASS}--difference{
      padding:6px;background:#fff;border:1px solid #fbc4c4;color:#606266
    }
    .${MARKER_CLASS}--warning{
      background:#f5f1fb;border:1px solid #d3c6ee;color:#7254a3
    }
    .dime-hazard-diff-block-v4 + .dime-hazard-diff-block-v4{
      margin-top:6px;padding-top:6px;border-top:1px dashed #dcdfe6
    }
    .dime-hazard-diff-block-v4.is-missing .dime-hazard-marker-label-v3{
      color:#c45656
    }
    .dime-hazard-diff-block-v4.is-extra .dime-hazard-marker-label-v3{
      color:#b88230
    }
    .dime-hazard-diff-block-v4.is-extra .dime-hazard-copy-name-v3{
      background:#e6a23c;border-color:#e6a23c
    }
    .dime-hazard-marker-label-v3{margin-bottom:4px}
    .dime-hazard-copy-name-v3{
      display:inline-block;margin:2px 4px 2px 0;padding:3px 7px;border:1px solid #f56c6c;
      border-radius:4px;background:#f56c6c;color:#fff;font:inherit;font-weight:700;
      line-height:1.35;cursor:pointer;text-align:left
    }
    .dime-hazard-copy-name-v3:hover{filter:brightness(.92)}
    .dime-hazard-copy-name-v3.is-unresolved{border-style:dashed;background:#eef4f9;border-color:#9fc3df;color:#4b6b88}
    .dime-hazard-copy-name-v3.is-maintenance{
      border-style:solid;background:#409eff;border-color:#409eff;color:#fff
    }
    #${TOOL_ID} .dime-hazard-copy-name-v3{font-size:12px;padding:3px 6px}
    tr.dime-hazard-row-flash-v3 > td{animation:dimeHazardFlashV3 .45s ease-in-out 3}
    @keyframes dimeHazardFlashV3{0%,100%{filter:none}50%{filter:brightness(.82)}}

    .${AUTO_PANEL_CLASS}{
      margin-top:8px;padding:9px 10px;border:1px solid #b3d8ff;border-radius:6px;
      background:#ecf5ff;color:#409eff;font-family:"Microsoft YaHei",sans-serif;
      font-size:12px;line-height:1.55;box-sizing:border-box
    }
    .${AUTO_PANEL_CLASS}.is-warning{border-color:#f5dab1;background:#fdf6ec;color:#e6a23c}
    .${AUTO_PANEL_CLASS}.is-success{border-color:#c2e7b0;background:#f0f9eb;color:#67c23a}
    .${AUTO_PANEL_CLASS}.is-error{border-color:#fbc4c4;background:#fef0f0;color:#f56c6c}
    .${AUTO_PANEL_CLASS} .autofill-title{font-weight:700;color:#303133;margin-bottom:5px}
    .${AUTO_PANEL_CLASS} .autofill-code{font-family:Consolas,monospace;font-weight:700}
    .${AUTO_PANEL_CLASS} .autofill-list{display:flex;flex-wrap:wrap;gap:4px;margin:6px 0}
    .${AUTO_PANEL_CLASS} .autofill-name{
      display:inline-block;padding:2px 6px;border-radius:4px;background:#fff;
      border:1px solid currentColor;color:inherit;font-weight:700;word-break:break-all
    }
    .${AUTO_PANEL_CLASS} .autofill-name.is-stage{
      border-color:#67c23a;background:#f0f9eb;color:#529b2e
    }
    .${AUTO_PANEL_CLASS} .autofill-name.is-conflict{
      border-color:#e6a23c;background:#fdf6ec;color:#b88230
    }
    .${AUTO_PANEL_CLASS} .autofill-action{
      width:100%;margin-top:5px;padding:8px 10px;border:0;border-radius:6px;
      background:#409eff;color:#fff;font-weight:700;cursor:pointer
    }
    .${AUTO_PANEL_CLASS} .autofill-action:hover{filter:brightness(.95)}
    .${AUTO_PANEL_CLASS} .autofill-action:disabled{background:#a0cfff;cursor:not-allowed;filter:none}
    .${AUTO_PANEL_CLASS} .autofill-status{margin-top:6px;white-space:pre-wrap;word-break:break-word}

    /* 收起时的竖条：贴在停靠侧的边缘中部，竖排文字，不占页面布局（v4.10.2 收窄到 34px） */
    #${LAUNCHER_ID}{
      position:fixed;top:50%;transform:translateY(-50%);z-index:2147483001;
      display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;
      width:27px;padding:9px 0;border:1px solid #1f6fbd;
      border-radius:6px;background:#409eff;color:#fff;
      box-shadow:0 4px 12px rgba(64,158,255,.3);
      font-family:"Microsoft YaHei",sans-serif;cursor:pointer;
      transition:background .16s,box-shadow .16s,filter .16s
    }
    #${LAUNCHER_ID}.dock-right{right:0;left:auto;border-radius:6px 0 0 6px;border-right:0}
    #${LAUNCHER_ID}.dock-left{left:0;right:auto;border-radius:0 6px 6px 0;border-left:0}
    #${LAUNCHER_ID}:hover{background:#337ecc;box-shadow:0 6px 18px rgba(64,158,255,.45)}
    #${LAUNCHER_ID} .launcher-icon{
      width:16px;height:16px;flex:0 0 auto;
      display:inline-flex;align-items:center;justify-content:center;
      border-radius:50%;background:#fff;
      color:#2677c8;font-size:10px;font-weight:700;line-height:1
    }
    #${LAUNCHER_ID} .launcher-text{
      writing-mode:vertical-rl;text-orientation:upright;
      font-size:12px;font-weight:700;letter-spacing:2px;line-height:1;white-space:nowrap
    }
    /* 展开时给页面让出与面板等宽的位置：内容整体被推向另一侧，而不是被面板压住 */
    html.dime-hazard-push-right #app,
    html.dime-hazard-push-left #app{
      box-sizing:border-box!important;
      transition:padding .22s cubic-bezier(.4,0,.2,1)
    }
    html.dime-hazard-push-right #app{padding-right:var(--dime-hazard-reserve,0px)!important}
    html.dime-hazard-push-left #app{padding-left:var(--dime-hazard-reserve,0px)!important}
    /* 弹窗也让位：很多「页面」其实是全屏弹窗（如导入体检单位），挂 body 不走 #app，
       不推它就会被面板盖住右半截；窗口太窄时不推，免得小弹窗内部被挤变形 */
    @media (min-width:1240px){
      html.dime-hazard-push-right .el-dialog__wrapper{right:var(--dime-hazard-reserve,0px)!important}
      html.dime-hazard-push-left .el-dialog__wrapper{left:var(--dime-hazard-reserve,0px)!important}
      html.dime-hazard-push-right .el-drawer__wrapper,
      html.dime-hazard-push-right .el-message-box__wrapper{right:var(--dime-hazard-reserve,0px)!important}
      html.dime-hazard-push-left .el-drawer__wrapper,
      html.dime-hazard-push-left .el-message-box__wrapper{left:var(--dime-hazard-reserve,0px)!important}
    }
    /* ================= v4.7 布局：左侧操作/概览，右侧结果 ================= */
    #${TOOL_ID} .tool-body{
      flex:1;min-height:0;display:grid;grid-template-columns:296px minmax(0,1fr);
      /* v4.11 关键：行高必须 minmax(0,1fr)。原来只有 auto 行，内容一多这一行会被
         撑到 max-content 高度（超出父容器、被 overflow:hidden 剪掉），
         .tool-results 拿到的就是"跟内容一样高"，于是永远出不了滚动条 —— 这就是
         「核对结果无法滚动」的根因。 */
      grid-template-rows:minmax(0,1fr);
      gap:0;padding:0;overflow:hidden
    }
    /* v4.10.4 上下占比拖动条：单栏（窄）时上方操作区与下方结果区不再硬切 44vh，
       拖这条横杠就能改占比，双击回到默认；两栏布局用不到，藏起来 */
    #${TOOL_ID} .tool-splitter{
      display:none;flex:0 0 auto;position:relative;height:9px;z-index:25;
      cursor:row-resize;touch-action:none;
      background:#fafbfc;border-top:1px solid #ebeef5;border-bottom:1px solid #ebeef5
    }
    #${TOOL_ID} .tool-splitter::after{
      content:"";position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);
      width:44px;height:3px;border-radius:4px;background:#dcdfe6;
      transition:background .15s,width .15s
    }
    #${TOOL_ID} .tool-splitter:hover::after,
    #${TOOL_ID}.is-split-dragging .tool-splitter::after{background:#409eff;width:62px}
    #${TOOL_ID}.is-split-dragging{cursor:row-resize}
    #${TOOL_ID}.is-split-dragging .tool-splitter{background:#ecf5ff}
    #${TOOL_ID} .tool-side{
      display:flex;flex-direction:column;gap:10px;min-height:0;
      padding:12px 12px 16px;overflow:auto;
      background:#fafbfc;border-right:1px solid #ebeef5
    }
    /* v4.10.3 关键：左栏限高（max-height）+ 滚动时，子项默认会被 flex 压缩，
       说明/更新记录这两个框就被压成一条、文字上下被切。禁止收缩，超出走滚动条 */
    #${TOOL_ID} .tool-side > *{flex:0 0 auto}
    #${TOOL_ID} .tool-main{
      display:flex;flex-direction:column;min-width:0;min-height:0;overflow:hidden
    }
    #${TOOL_ID} .tool-main-bar{
      display:flex;align-items:center;justify-content:space-between;gap:8px;
      padding:10px 14px 9px;border-bottom:1px solid #ebeef5;background:#fff
    }
    #${TOOL_ID} .tool-main-title{color:#303133;font-size:13px;font-weight:700}
    #${TOOL_ID} .tool-results:empty::before{
      content:"还没有核对结果 —— 点左侧「开始核对」，差异会一条条列在这里。";
      display:block;padding:40px 22px;color:#909399;
      font-size:12px;line-height:1.8;text-align:center
    }
    #${TOOL_ID} .tool-results{
      flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;
      padding:10px 12px 18px
    }
    /* v4.12 真正的原因：3677 行把 .tool-results 设成了 flex column 容器，
       它的子项（结果卡片）默认 flex-shrink:1 —— 内容一多，卡片不是把容器撑高，
       而是自己被压回容器高度里，于是 scrollHeight == clientHeight，
       滚动条永远不出现，卡片内部文字却挤在一起/溢到框外。
       跟 v4.10.3 左栏踩的是同一个坑（.tool-side > *{flex:0 0 auto}），
       这里必须一起补上，否则 minmax(0,1fr) 只是让容器有高度，内容仍被压平。 */
    #${TOOL_ID} .tool-results > *{flex:0 0 auto}
    #${TOOL_ID} .tool-sticky-zone{
      position:static;margin:0;padding:0;border:0;background:transparent;box-shadow:none
    }
    #${TOOL_ID} .tool-summary{margin-top:0}
    #${TOOL_ID} .summary-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
    #${TOOL_ID} .tool-copy-all{
      display:none;width:auto;min-width:0;margin:0;padding:5px 10px;
      background:#67c23a;border-radius:6px;font-size:11px;font-weight:700
    }
    #${TOOL_ID} .tool-toast{margin:8px 14px 0}
    #${TOOL_ID} .tool-side .tool-help{margin-top:0}
    /* 窄栏形态：操作区在上、结果区在下，结果多只在自己的框里滚，不把按钮顶走 */
    #${TOOL_ID}.is-narrow .tool-body{
      display:flex;flex-direction:column;gap:0;overflow:hidden
    }
    #${TOOL_ID}.is-narrow .tool-side{
      flex:0 0 auto;height:var(--dime-hazard-side-h,auto);
      max-height:var(--dime-hazard-side-max,44vh);
      border-right:0;padding:9px 10px 10px;gap:8px;overflow:auto
    }
    #${TOOL_ID}.is-narrow .tool-splitter{display:block}
    #${TOOL_ID}.is-narrow .tool-main{flex:1 1 auto;min-height:0;overflow:hidden}
    #${TOOL_ID}.is-narrow .tool-results{overflow:auto;min-height:0;max-height:none}
    #${TOOL_ID}.is-narrow .tool-summary{padding:8px 9px}
    #${TOOL_ID}.is-narrow .summary-grid{gap:5px}
    @media (max-width:900px){
      #${TOOL_ID} .tool-body{display:flex;flex-direction:column;overflow:hidden}
      #${TOOL_ID} .tool-side{
        flex:0 0 auto;height:var(--dime-hazard-side-h,auto);
        max-height:var(--dime-hazard-side-max,44vh);
        border-right:0;padding:9px 10px 10px;overflow:auto
      }
      #${TOOL_ID} .tool-splitter{display:block}
      #${TOOL_ID} .tool-main{flex:1 1 auto;min-height:0;overflow:hidden}
      #${TOOL_ID} .tool-results{overflow:auto;min-height:0;max-height:none}
    }

    /* ================= v4.7 配置视图（整面板切换） ================= */
    #${TOOL_ID} .tool-settings-view{
      display:none;flex:1;min-height:0;flex-direction:column;
      padding:10px 14px 16px;overflow:auto
    }
    #${TOOL_ID}.is-settings .tool-settings-view{display:flex}
    #${TOOL_ID}.is-settings .tool-body{display:none}
    #${TOOL_ID}.is-collapsed .tool-settings-view{display:none}
    #${TOOL_ID} .tool-settings-bar{
      display:flex;align-items:center;justify-content:space-between;gap:8px;
      padding-bottom:9px;margin-bottom:9px;border-bottom:1px solid #ebeef5
    }
    #${TOOL_ID} .tool-dock-row{
      display:flex;align-items:center;gap:8px;margin-bottom:10px;
      padding:8px 10px;border:1px solid #e4e7ed;border-radius:6px;background:#fafbfc
    }
    #${TOOL_ID} .tool-dock-label{
      font-size:12px;font-weight:700;color:#606266;margin-right:2px
    }
    #${TOOL_ID} .tool-dock-button{
      padding:5px 10px;border:1px solid #dcdfe6;border-radius:6px;background:#fff;
      color:#606266;font-size:12px;font-weight:700;cursor:pointer
    }
    #${TOOL_ID} .tool-dock-button:hover{border-color:#b3d8ff;color:#337ecc}
    #${TOOL_ID} .tool-dock-button.is-active{
      border-color:#409eff;background:#ecf5ff;color:#337ecc
    }
    #${TOOL_ID} .tool-settings-title{font-size:13px;font-weight:700;color:#303133}
    #${TOOL_ID} .tool-settings-back{
      padding:5px 11px;border:1px solid #dcdfe6;border-radius:6px;background:#fff;
      color:#606266;font-size:12px;font-weight:700;cursor:pointer
    }
    #${TOOL_ID} .tool-settings-back:hover{
      border-color:#b3d8ff;background:#ecf5ff;color:#337ecc
    }
    #${TOOL_ID} .tool-reference-buttons{grid-template-columns:repeat(auto-fit,minmax(78px,1fr))}
    #${TOOL_ID} .tool-reference-panel-body{max-height:none}

    /* 分隔符配置面板 */
    #${TOOL_ID} .separator-field{display:flex;flex-direction:column;gap:7px;padding:10px}
    #${TOOL_ID} .separator-label{color:#303133;font-size:12px;font-weight:700}
    #${TOOL_ID} .separator-input{
      width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid #dcdfe6;
      border-radius:6px;background:#fff;color:#303133;
      font-family:Consolas,"Courier New",monospace;
      font-size:14px;letter-spacing:2px
    }
    #${TOOL_ID} .separator-input:focus{outline:0;border-color:#409eff;box-shadow:0 0 0 2px #d9ecff}
    #${TOOL_ID} .separator-hint{color:#606266;font-size:11px;line-height:1.6}
    #${TOOL_ID} .separator-check{display:flex;align-items:flex-start;gap:6px;color:#606266;font-size:12px;line-height:1.5;cursor:pointer}
    #${TOOL_ID} .separator-check input{margin:2px 0 0}
    #${TOOL_ID} .separator-actions{display:flex;gap:8px;margin-top:2px}
    #${TOOL_ID} .separator-save{
      padding:7px 14px;border:0;border-radius:6px;background:#409eff;color:#fff;
      font-size:12px;font-weight:700;cursor:pointer
    }
    #${TOOL_ID} .separator-reset{
      padding:7px 14px;border:1px solid #dcdfe6;border-radius:6px;background:#fff;
      color:#606266;font-size:12px;font-weight:700;cursor:pointer
    }
    #${TOOL_ID} .separator-preview{
      margin-top:2px;padding:7px 9px;border-radius:6px;background:#f5f7fa;
      color:#606266;font-size:11px;line-height:1.6;word-break:break-all
    }

    /* ===== v4.18 交互：按下即反馈 / 可聚焦 / 收起与展开走同一条路径 ===== */
    #${TOOL_ID} .tool-action:active,
    #${TOOL_ID} .batch-action:active,
    #${TOOL_ID} .mapping-action:active,
    #${TOOL_ID} .rule-export:active,
    #${TOOL_ID} .rule-delete:active,
    #${TOOL_ID} .tool-mini-run:active,
    #${TOOL_ID} .tool-header-button:active,
    #${TOOL_ID} .tool-dock-button:active,
    #${TOOL_ID} .tool-settings-back:active,
    #${TOOL_ID} .batch-report-copy:active,
    #${TOOL_ID} .tool-edge-collapse:active{filter:brightness(.92)}
    .${AUTO_PANEL_CLASS} .autofill-action:active{filter:brightness(.92)}
    #${TOOL_ID} button:focus-visible,
    #${TOOL_ID} summary:focus-visible{
      outline:2px solid #409eff;outline-offset:1px
    }
    #${TOOL_ID}.is-closing{
      animation:dime-hazard-panel-out .15s cubic-bezier(.4,0,.2,1) forwards;
      pointer-events:none
    }
    #${TOOL_ID}.dock-left.is-closing{animation-name:dime-hazard-panel-out-left}
    @keyframes dime-hazard-panel-out{
      from{opacity:1;transform:none}
      to{opacity:0;transform:translateX(20px)}
    }
    @keyframes dime-hazard-panel-out-left{
      from{opacity:1;transform:none}
      to{opacity:0;transform:translateX(-20px)}
    }
  `;

  document.head.appendChild(style);

  const tool = document.createElement("div");
  tool.id = TOOL_ID;
  tool.innerHTML = `
    <div class="tool-header">
      <div class="tool-header-left">
        <strong>套餐危害因素核对工具 v4.17</strong>
        <span class="tool-mini-status">等待核对</span>
      </div>
      <button class="tool-mini-run" type="button" title="直接开始核对">开始核对</button>
      <div class="tool-header-actions">
        <button class="tool-header-button tool-open-settings" type="button" title="设置：分隔符 / 匹配规则 / 排除项 / 无关内容 / 无关关键词 / 面板停靠">⚙<span class="tool-header-button-text">设置</span></button>
      </div>
    </div>

    <!-- v4.10.4 收起把手：跟收起后的竖条同款，那条写「开」，这条写「关」，半嵌在面板边缘 -->
    <button class="tool-edge-collapse" type="button" title="收起面板（收成贴边竖条）">
      <span class="edge-icon">核</span>
      <span class="edge-label">危害匹配-关</span>
    </button>

    <div class="tool-body">
      <aside class="tool-side">
        <div class="tool-sticky-zone">
          <div class="tool-buttons">
            <button class="tool-action tool-run" type="button">开始核对</button>
            <button class="tool-action tool-clear" type="button">清除高亮</button>
          </div>
        </div>

        <div class="tool-summary">等待核对</div>

<details class="tool-help">
        <summary>使用说明（点击展开）</summary>
        <div class="tool-tip">
          <b>它做什么：</b>把"套餐名称里写的危害因素与在岗状态"跟系统里实际存的值对一遍，不一致的批量补齐。<br>
          <b>怎么用：</b>打开体检套餐列表页 → 点「开始核对」→ 等进度走完 → 看结果。核对完成后按钮会变成「批量核对补齐本页（N）」，点它才会真正改数据；只想看不想改，停在核对这步就行。<br>
          <b>三种结论：</b><b>已改好</b> = 脚本把值改过来了；无需动 = 本来就一致；失败 = 没改成，报告里写原因（多是名称在危害库里定位不到）。<br>
          <b>⚠ 这个页面要人点「确定」才真正提交：</b>在「导入体检单位」弹窗里改套餐时，页面自己只把改动合并进弹窗内那张表，<b>不往后端发请求</b>；必须点弹窗底部的<b>「确定」</b>才算保存，点「取消」会把这一批全部作废。所以脚本跑完给的是「已改好·待提交」，它<b>不会替你点「确定」</b>：你点完确定，这一批才算真落库。上一批没提交就再跑下一批，脚本会先问你一句要不要覆盖。<br>
          <b>套餐名称格式：</b>「XX-危害1+危害2+危害3+岗中+性别」；岗位简称会自动识别。分隔符默认只认「+」，可在「⚙ 配置 → 分隔符」里改（也能加 、 ，等）。<b>只有配置的分隔符才拆危害</b>，没配的符号一律当名称的一部分；拆出来又对不上标准名的整段，按「名称异常」提示，可用「配置 → 匹配规则」人工指定。<br>
          <b>处理方式：</b>默认「静默直写」——编辑弹窗整批只在后台打开一次并全程隐身，屏幕上看不到弹窗、遮罩和逐条换内容的闪烁，也没有开窗动画；脚本把目标值直接写进页面表单模型，再调页面自带的保存逻辑把它同步进弹窗里的那张表格。<b>这一步在单位的编辑弹窗里不会发出网络请求</b>，所以脚本改完会当场读一遍页面数据确认"值确实进去了"，然后记成「已改好·待提交」——剩下的一步就是你去点弹窗底部的「确定」。想改用「界面模拟」（逐项点选，慢但完全走人手路径，可肉眼对照）时，按住 <code>Alt</code> 点「批量核对补齐本页」即可来回切换，状态会记住。<br>
          <b>进度背景怎么读：</b>环和百分比按"已结案算满格、已提交等回执的算大半格、排队等重试的只占一点点"来算，并且显示值只往前爬、不会往回退，每变一次都平滑过渡，不会突然跳满。<b>「正在处理」这一块</b>分五行：第一行是「第几条 / 总共几条 + 这条属于哪一类（只缺岗位 / 只缺危害 / 两者都缺）+ 这条已经处理了多久」，第二行是套餐编码，第三行是完整套餐名，<b>第四行是"这一条正在补什么"——把要补的危害名做成小标签列出来，需要改在岗状态的再挂一个岗位标签</b>，最后一行是它此刻在做的事（读行 → 打开编辑 → 写岗位 → 写危害 → 提交 → 等回执）。<b>下面「最近完成」是全量的</b>：每一完成一条追加一块，第一行是 ✓ / – / ✗ + 序号 + 套餐编码 + <b>这条做了什么</b>（补岗位 / 补危害 / 补岗位·补危害）+ 本条耗时，第二行写具体结果（"在岗：未选 → 是"、"补危害 3 项：锰及其无机化合物、噪声、紫外辐射"），统一的那句"改动还在弹窗里、记得点确定"只写在上面橙条里，不在每条后面重复，<b>卡片高度是固定的，日志再多也不会把整块顶高、位置也不会移动</b>，多出来的在列表内部往下滚（<b>列表可直接滚轮 / 拖滚动条，卡片本身能收鼠标事件</b>），往上翻能看到前面每一条。<br>
          <b>v4.11 起这层只盖页面、不盖工具面板</b>：跑的时候面板照常可见、可滚、可点，页面被盖住即可。整批跑完不会自己消失——标题换成结果、进度环停住、明细原样留着，看完手动收起（待提交时那个按钮是「知道了」，只收运行界面，不碰页面上的数据）。中途想停点「停止」，已改好的那几条仍留在弹窗表格里。<br>
          <b>报告怎么读：</b>跑完后右侧「核对结果」最上面出结论卡片：<b>已改好·待提交 / 无需动 / 失败 / 总耗时</b> 四个数 + 需要你知道的几句话（有多少条改好了还没提交、为什么停、失败几个），下面可展开「逐条结果」。卡片上的「复制报告」会把同一份结论复制成纯文本。只写结论，工程内部计数不再混在报告里。<br>
          <b>人工兜底：</b>匹配不上的名称用「匹配规则」建立标准危害映射；确认与危害无关的用「排除项 / 无关内容 / 无关关键词」，保存后长期复用。系统岗位为空且套餐状态明确时可辅助补齐；已有岗位与套餐不一致时只提示、不自动覆盖。<br>
          <b>边界：</b>只处理可明确判断的项，判断不了的一律留给人；批量改动前建议先小范围试一批。
      </details>

      <details class="tool-help">
        <summary>更新记录（点击展开）</summary>
        <div class="tool-tip">
          <b>v4.17</b> 明细区这回真能滚了（前两版改错了地方）+ 日志改说"做了什么"：<br>
          ・<b>他看到的</b>：红框那块还是滚不动，滚动条在那儿、滚轮没反应。<br>
          ・<b>真相</b>：这层遮罩是 <code>pointer-events:none</code>（v4.6 定的"只做展示、不挡你操作页面"，只给「停止 / 知道了」两个按钮单独开 <code>auto</code>）。于是滚轮直接穿透到下面的页面上去了 —— 列表画得出滚动条、却收不到 wheel 事件。<b>v4.16 改的 flex 只解决了"内容被裁"，没人解决"事件收不到"</b>，连报两次是我一直盯着 CSS 布局找原因。<br>
          ・<b>改法</b>：<code>.dime-veil-card{pointer-events:auto}</code> —— 卡片自己接管指针事件，卡片之外照旧穿透（面板照常可点、页面照常被盖住）。<br>
          ・<b>日志改说"做了什么"</b>：明细行原来那个「只缺岗位」标签说的是<b>它原本缺什么</b>，不是脚本干了什么。现在标签改成动作（补岗位 / 补危害 / 补岗位·补危害），第二行写具体结果，例如「在岗：未选 → 是」「补危害 2 项：锰及其无机化合物、噪声」。「正在处理」那一块仍写「只缺…」，因为那里说的是接下来要做什么。<br>
          <b>v4.16</b> 明细区能滚 + 去掉每条下面重复的备注：<br>
          ・<b>他看到的</b>：「最近完成」明明还有条目没露出来，滚轮却滚不动，最下面几条被卡片底边切掉；而且每一条下面都跟着同一句"已改入弹窗表格（待点「确定」提交）"。<br>
          ・<b>真相</b>：v4.15 为了不让上面几块（环 / 计数 / 正在处理）被挤扁，写了 <code>.dime-veil-body&gt;*{flex:0 0 auto}</code>。这条选择器比 <code>.dime-veil-log</code> 更"具体"，顺手把明细列表自己的 <code>flex:1 1 0</code> 也覆盖成"按内容高度" ⇒ 列表高度永远等于内容高度，<code>scrollHeight == clientHeight</code>，滚动条一辈子不出现，超出的部分直接被卡片裁掉。又一个"特异性压过意图"的坑。<br>
          ・<b>改法</b>：选择器加 <code>:not(.dime-veil-log)</code>，列表恢复弹性高度，明细在内部滚并自动跟到最新一条。实测 6 条时可视高 172 / 内容高 312，可滚；40 条时内容高 2063，同样只滚列表。<br>
          ・<b>备注不再刷屏</b>：那句统一说明只留在卡片顶部橙条和结论卡上；明细第二行只写这一条具体改了什么，右侧「逐条结果」和复制报告同口径。<br>
          <b>v4.15</b> 订正「报告全绿、实际一条都没提交」：<br>
          ・<b>他看到的</b>：脚本报 6 条全部改好，可页面上的「导入体检单位」弹窗还开着，不点底部的「确定」就什么都没推过去；点「取消」这一批全没了。<br>
          ・<b>真相</b>：<code>submitPackageForm()</code> 在这个单位弹窗里只把改动合并进<b>弹窗内的表格</b>（前端数据），不向后端发请求；脚本随后"读列表对账"，读到的正是刚被合并进去的那份前端数据 ⇒ 自己证明自己，6/6 全判成功。<b>v4.13 那句"首轮其实已经存进去了"是错的</b>，向你说声抱歉。<br>
          ・<b>改法</b>：对账通过只记「已改好·待提交」（新状态 <code>staged</code>），不再冒充"已保存"；结论卡、运行界面、复制报告统一这么写，并在最显眼的位置提示"请在页面底部点一次「确定」，点「取消」会全部作废"。<br>
          ・<b>收尾更安全</b>：以前整批结束会走页面的"取消"关窗，等于替你把当前这条丢掉；待提交时改成直接置 <code>openPackage=false</code> 收窗，表格数据原样留着，等你点「确定」。<br>
          ・<b>防覆盖</b>：上一批没提交就开始跑下一批时，先弹一句确认——继续会把上一批盖掉。<br>
          ・<b>不替你提交</b>：按你的要求，脚本只改不点「确定」，保持"最后一步由人确认"。<br>
          ・<b>运行界面不再往上飘</b>：那张卡片原来是 <code>top:50% + translateY(-50%)</code> 垂直居中、高度又跟着日志长 ⇒ 每多一条明细，整块就往上挪一点。现在高度写死（<code>min(620px, 100vh-48px)</code>），环、计数、正在处理、统计都不许被挤，明细只在自己的列表里滚。<br>
          <b>v4.14</b> 进度不再"卡着不动然后突然跑满" + 写着在补什么 + 结论瘦身：<br>
          ・<b>他看到的</b>：环走得很慢、一直停在 42%，最后一秒直接跳到 100%，"已完成"从 0/6 直接变 6/6，中间没有过渡。<br>
          ・<b>真相</b>：抓保存请求那段只认「XHR + PUT + 地址正好以 /basepackage 结尾」。你这台机器上那几次保存根本没被认出来 ⇒ 每条都白等满 3 秒超时、判成"没提交上去"，六条串行白等 18 秒，这期间一条都没结案；进度只是被"待补试算半格"虚撑着，所以既慢又假。等到批末重跑，六条又都秒过 ⇒ 一帧之内从 0 跳到 6。<br>
          ・<b>改法一（根治）</b>：请求识别放宽到"PUT + 地址里含 basepackage"（含 <code>/basepackage/123</code> 这种带 id 的形式），并且给 <code>fetch</code> 也挂上钩子。请求能认出来，第一条几秒内就有回执，进度自然一格一格走。<br>
          ・<b>改法一之二（兜底）</b>：万一还是没认出来，不再直接判失败进重试队列，而是当场读一次列表数据对账 —— 目标危害都在、在岗状态也对，就直接记「已补齐」。六条一起卡 18 秒空转的情况不会再出现。<br>
          ・<b>改法二（显示）</b>：权重改成"已结案 1 格、在途 0.6 格、待补试 0.1 格"，并且显示值只进不退、每帧补间约 0.6 秒；百分比和"已完成 n/6"一起滚，即使某一段集中结案，看到的也是小跑冲上去而不是跳字。<br>
          ・<b>「正在处理」多一行标签</b>：把这一条要补的危害名直接列出来（最多 5 个，多的收成"+N 项"），需要改在岗状态的再挂一个绿色岗位标签。<br>
          ・<b>结论写具体</b>：明细从"新增危害 2 项"改成"补危害 2 项：锰及其无机化合物、噪声"，一眼知道补了什么。<br>
          ・<b>说明瘦身</b>：那条"第一次没拿到保存结果…"的三句话压成一句（全部已确认存上时直接说"其实第一次就存上了"）；明细里那句"首次提交已生效（没收到回执，按页面数据核对确认）；首轮未果原因：…"缩成"首轮保存已生效（未收到回执）"，原因挪到鼠标悬停里。<br>
          <b>v4.13</b> 修「数据改好了却报成无需改动」：<br>
          ・<b>他看到的</b>：6 个套餐全判「无需动」，报告说「第一次没提交上去、请求其实没有发出」，但实际数据已经改好了，脚本等于白跑两遍。<br>
          ・<b>真相</b>：首轮那几次保存其实都成功了，只是脚本在 3 秒内没等到那一次 PUT（页面当时还停在"保存中"，请求发得慢），于是判"没成功"并降级重跑；重跑时读到页面已经是目标值 ⇒ 按"无需修改"记成 <code>skipped</code>。<br>
          ・<b>改法</b>：重试路径里出现"无需修改"时不再直接记「无需动」，而是认定**首轮提交已生效**（弹窗数据来自列表行，行里已经是目标值 + 弹窗表单也已同步，只能是那次保存落地了）⇒ 记「已补齐」，并计入报告统计。<br>
          ・<b>文案不再说谎</b>：不再写"请求其实没有发出"（脚本当时并不知道），改成"没及时拿到保存结果，不等于没存上"，并注明其中几个经核对确认是已存进去的。<br>
          <b>v4.12</b> 修「核对结果」真滚不动 + 运行界面写详细：<br>
          ・<b>结果区终于能滚了</b>：v4.11 只给外层网格补了行高，没发现 <code>.tool-results</code> 自己是个 flex 纵向容器 —— 里面的结果卡片默认可收缩，内容一多不是把容器撑高，而是被压回容器高度里，于是 <code>scrollHeight</code> 永远等于 <code>clientHeight</code>，滚动条一辈子不出现，卡片里的字却被挤成一团。给子项加 <code>flex:0 0 auto</code> 后内容才真正累计高度。跟 v4.10.3 左栏踩的是同一个坑。<br>
          ・<b>「正在处理」从一行挤成四行</b>：原来整条挤成一行（序号 · 编码 · 名称 ｜阶段），名称必被省略号吃掉。现在拆成「第几条/共几条 + 类型徽章 + 本条第 N 秒」→「套餐编码」→「完整套餐名（最多两行）」→「当前阶段（紫色呼吸点）」，并且"本条第 N 秒"每 200ms 跟着走，哪条慢一眼看得出。<br>
          ・<b>「最近完成」每条两行</b>：第一行 结论标记 + 序号 + 编码 + 类型 + 耗时，第二行写具体改了什么（新增哪几项危害、在岗状态改成什么）。原来结论挤在单行末尾，一律被省略号截掉，等于白显示。<br>
          ・<b>明细列表改吃剩余高度</b>：原先死限 <code>34vh</code>，笔记本屏幕上会把上面几行挤出去；现在 <code>flex:1</code> 撑满卡片剩余空间，矮屏（≤800px 高）把进度环自动缩到 104px 让位。<br>
          ・收尾后「正在处理」换成「处理结果 + 一句定论」，编码/套餐名那两行收起，不会再被误读成"还有一条在跑"。<br>
          <b>v4.11</b> 运行界面让位 + 结论说人话 + 修结果区不能滚：<br>
          ・<b>修「核对结果」滚不动</b>：两栏布局的网格只有一条 <code>auto</code> 行，结果一多这一行就被内容撑到超出面板、被 <code>overflow:hidden</code> 剪掉，右边那块拿到的永远是"跟内容一样高"，所以出不了滚动条。行高改成 <code>minmax(0,1fr)</code> 后结果区恢复独立滚动。<br>
          ・<b>运行界面只盖页面、不再盖面板</b>：那层毛玻璃以前 z-index 2147483640，把工具面板一起压在下面（跑批量时面板被糊掉、也点不了）。现在降到面板之下，并且靠右停靠时右边收进一个面板宽度 —— 页面照旧被盖住，面板照常可见可滚可点。<br>
          ・<b>跑的时候看到的东西变多</b>：明细从"最近 4 条"改成全量追加、自己往下滚，每行带序号 / 套餐编码 / 队列类型 / 本条结论 / 本条耗时；顶部加实时用时，卡片按"除面板外"的宽度重新居中并放大。<br>
          ・<b>结束不再自己消失</b>：原来跑到 100% 停 2 秒就淡出。现在标题换成结果、进度环停住、明细原样留着，「停止」换成「确认并关闭」，你看完手动点掉。<br>
          ・<b>报告挪到右侧并只说结论</b>：左侧那块 220px 高的纯文本框删掉；改为右侧「核对结果」顶部的结论卡片（四个数 + 几句人话 + 可展开的逐条结果 + 复制报告）。"整批共用一个弹窗省下 N 次重建""单项快速通过 N 个""队列按…处理"这类看不懂的内部口径全部不再进报告。<br>
          <b>v4.10.4</b> 尺寸可调 + 把手不再占版面：<br>
          ・<b>收起把手不再吃正文宽度</b>：原先为了让开那条竖把手，整块正文都缩进 35px，从上到下留出一条白柱。现在把手半嵌在面板边缘，常态只露出十几像素、贴在边框上，正文宽度全部还给内容。<br>
          ・<b>上下比例能拖了</b>：操作区和「核对结果」之间加了一条横向拖动条（中间那道短杠），想多看结果就把上面压小、想多看摘要就把上面拉大；双击横条回到默认的 44%。<br>
          ・<b>面板宽度能拖了</b>：在面板靠页面那一侧的边缘左右拖就能改宽窄，双击边缘复位；拖过 620px 会自动并成"左操作 / 右结果"两栏。<br>
          ・<b>配置页签不再截字</b>：原来五个页签硬挤一行，「匹配规则」「无关关键词」被截成省略号；现在宽度不够就自动换行，字始终完整。<br>
          <b>v4.10.3</b> 收起把手挪到侧栏边上 + 修框体被压 + 屏蔽 ESC：<br>
          ・<b>收起按钮换位置</b>：头部「设置」右边那个 » 删掉了，改成贴在面板靠页面那一侧中部的一条蓝色竖条 —— 跟收起来的那条<b>完全同款</b>（圆形图标 + 竖排一个字）：收起的写 <b>危害匹配-开</b>，面板上的写 <b>危害匹配-关</b>，一眼分得清。<br>
          ・<b>修「使用说明 / 更新记录」被压扁</b>：左栏限高后，这两个框被 flex 默认可收缩压成一条、文字上下被切。现在它们不再收缩，内容超出走滚动条。<br>
          ・<b>ESC 不再误退</b>：这页 ESC 一按就把整层退出去，脚本在最外层拦掉；真需要退时按住 <code>Alt + ESC</code> 仍可放行。<br>
          <b>v4.10.2</b> 全屏弹窗也让位 + 头部精简：<br>
          ・<b>修「导入体检单位」这类全屏弹窗被面板压住</b>：有些"页面"其实是挂在 <code>body</code> 下的全屏弹窗（如导入体检单位），只推 <code>#app</code> 推不动它 —— 现在弹窗、抽屉、确认框也会一起让出面板宽度，表格右半截不再藏在面板底下。<br>
          ・<b>头部只留两个按钮</b>：去掉没用的小化和关闭（本来都只是"收起"，重复了），统一成一个 <b>»</b> 折叠按钮（箭头跟着停靠侧变向）；配置入口挪到标题旁的 <b>⚙ 设置</b>，侧栏里那个占地方的大按钮删掉了。<br>
          ・<b>收起后就是那条竖条</b>：点竖条展开、点 <b>»</b> 收回，一来一回；竖条从 61px 收窄到 34px，不再挡表格。<br>
          <b>v4.10.1</b> 去掉框体 + 严格按原文比对：<br>
          ・<b>面板不再是"浮窗卡片"</b>：去掉圆角、阴影、外框和上下留白，通高贴边，只在与页面相接的一侧留一条分隔线，看起来就是页面自己的侧栏。<br>
          ・<b>删掉录字纠偏</b>：以前会自动把「树酯→树脂」「环已烷→环己烷」「ν→n」当成同一个危害，差一个字可能就是另一种危害，容易误判。现在只认套餐名里实际写出的内容，一个字都不替它改。<br>
          <b>v4.10.0</b> 改成"推开"式侧栏，不再遮挡页面：<br>
          ・<b>展开时页面整体让位</b>：面板占住窗口右侧，页面内容（列表、表格）自动向左让出同宽，不会再被压在面板底下；收起后页面立刻复原。<br>
          ・<b>二层弹窗同样让位</b>：编辑弹窗打开时也跟着左移（窗口宽于 1240px 才挤弹窗，太窄时不动它，免得弹窗内部变形），弹窗右半边不会再被面板盖住。<br>
          ・<b>面板收成一条窄栏</b>：宽 <code>clamp(330px, 25vw, 420px)</code>（原来最宽 820px），操作区在上、结果区在下，结果再多也只在自己的框里滚，不用占掉半个屏幕。<br>
          ・左右停靠照样可配；贴边不留缝，靠内一侧才圆角。<br>
          <b>v4.9.0</b> 改成侧边竖条 + 左右展开：<br>
          ・<b>默认收成一条竖条</b>：贴在窗口边缘中部，竖排写「套餐危害核对」，不占版面、不挡表格；点它才展开完整面板。<br>
          ・<b>展开方向可配置</b>：配置页顶部「面板停靠」可选「靠左展开 / 靠右展开」，记住你的选择 —— 左侧工具多就靠右，右侧操作多就靠左。<br>
          ・<b>宽度跟着窗口走</b>：面板宽 <code>clamp(420px, 46vw, 820px)</code>、高 <code>min(760px, 100vh - 100px)</code>，缩小浏览器不会顶出可视区；面板本身窄于 720px 时上下堆叠成单栏。<br>
          ・<b>不再嵌进页面内容区</b>：内嵌那版会被页面弹窗的遮罩整块盖住（日常是在二层页面里用），现在回到浮层，但收起来只有一条竖条，不影响页面布局。<br>
          <b>v4.7.2</b> 内嵌进页面 + 差异照实报：<br>
          ・<b>不再是悬浮窗</b>：工具直接嵌在页面内容区顶部，宽度跟着页面走，缩放浏览器、展开左侧菜单都不会再挤坏布局；窗口窄于 900px 时两栏自动收成一栏。<br>
          ・顶部「−」折叠成一条标题条，「×」可把整块收走（右侧留一个小胶囊叫回来），两种都不占太多版面。<br>
          ・<b>去掉「写法不一致」这种第三态</b>：名称写合并条目、系统只选了其中几项时，以前单独归一组、看着像只提示不处理；现在按正常判定走 —— <b>名称有系统没有 ⇒ 匹配缺失</b>，<b>系统有名称没有 ⇒ 危害多出</b>，两边各自列清楚。<br>
          ・唯一保留的内部消化：一边写合并条目、另一边把它的分项<b>全选齐</b> ⇒ 算匹配（含义完全相同，只是写法不同）。<br>
          <b>v4.7.1</b> 合并条目按「一条」比，不再拆成分项：<br>
          ・以前把「三氧化铬、铬酸盐、重铬酸盐（按 Cr 计）」展开成 3 个分项去比，系统只选了其中 2 项时会报「匹配缺失：重铬酸盐（按 Cr 计）」—— 可名称里根本没单独写过这一项，属误报。现在两边都按"条"比：<b>没被 + 分隔符切开的整段就是一个危害</b>。<br>
          ・判定改成：两边写同一条 ⇒ 匹配；一边写合并条目、另一边把它的分项<b>全选齐</b> ⇒ 也算匹配（含义相同，只是写法不同）。<br>
          <b>v4.7.0</b> 界面翻新 + 分隔符可配置：<br>
          ・<b>布局从「一根长条」改成左右分栏</b>：左边是操作与概览（开始核对 / 清除高亮 / 打开配置 / 统计 / 说明），右边专放核对结果，窗口默认加宽到 820px（可拖右边框调宽），结果再多也不用一路往下滚。老版本存下来的窄宽度会自动升到这个默认宽，不用手动拖。<br>
          ・<b>新增「⚙ 配置」视图</b>（面板右上角齿轮，或左侧「打开配置」）：分隔符、匹配规则、排除项、无关内容、无关关键词五个页签集中在一个配置页里，看完点「← 返回核对」。<br>
          ・<b>危害分隔符可配置</b>，默认「+」。只有配置里的符号才把套餐名称拆成多个危害，没配的符号（、 ， ； / 等）一律当名称的一部分 —— 不再靠猜各种符号。<b>拆不出来的整段按「名称异常」处理</b>，交人工判断。<br>
          ・<b>合并条目不再被拆散</b>：「三氧化铬、铬酸盐、重铬酸盐（按 Cr 计）」整条按一个危害核对；若只写了其中两项（「三氧化铬、铬酸盐」或「三氧化铬,铬酸盐」），整段当一个整体、不拆分，并在该行标「名称异常｜缺 重铬酸盐（按 Cr 计）」，不自动补全。<br>
          ・汇总里新增「疑似漏写」计数（合并条目怎么比，见 v4.7.1）。<br>
          <b>v4.6.5</b> 拆分不再被名称里的符号带偏：系统字典里「三氧化铬、铬酸盐、重铬酸盐（按 Cr 计）」这类本身带顿号、逗号的标准名，以前会被拆成三个危害（三项还带着各自的括号写法），现在先整体占位保护、拆完再还原，整条按一个危害核对；名称尾部括号可省略（套餐里常写得短一截）。<br>
          <b>v4.6.4</b> 标准危害名称库按系统最新字典（危害因素下拉 681 项 / 去重 679 条）重新对了一遍：新增「氨基乙基乙醇胺」「金属镍与难溶性镍化合物」，删掉系统里已经没有的「有机粉尘」。匹配库（别名 62 条）左侧写法不动，右侧标准名逐条比对系统库 —— 全部命中，无需改。<br>
          <b>v4.6.3</b> 去掉常驻的「静默直写」勾选框和那四行实现说明：它本来就是默认值，不需要每次点开确认，模式从"有没有弹窗、有没有进度背景"一眼就能看出来。真要肉眼对照时，按住 <code>Alt</code> 点「批量核对补齐本页」切换，状态记在本地，切换结果只用一句短提示告知。<br>
          <b>v4.6.2</b> 收尾不再"啪"一下消失：跑到 100% 后进度背景先切成完成态（标题换成结果、收起停止按钮、圆点由呼吸变定格、原「正在处理」那一行换成本次汇总），原地停 2 秒再淡出，把汇总交回右下角小卡片；「在途 / 待补试」在收尾时换成一句定论。同时精简脚本开头的说明，清掉 2 个早就没人调用的死函数与 2 个没用上的配置项。<br>
          <b>v4.6.1</b> 文案统一改成业务说法：按钮「批量核对补齐本页（N）」、进行中「正在静默核对补齐」、结束「批量核对补齐完成」，结果状态统一为「已补齐 / 无需动 / 失败」（原来的"批量修复 / 已保存 / 跳过"是工程词，我们处理的是危害因素与在岗状态，不是修 bug）。进度背景补上「正在处理」（第几条 · 套餐编码 · 套餐名称 ｜ 当前阶段）与「最近完成」最后 4 条。<br>
          <b>v4.6</b> 静默直写跑批量时页面本来是一片白（弹窗被挪走、加载层被隐掉），盯白屏太干。现在整页换成"极光毛玻璃"进度背景：两团缓慢漂移的光晕 + 一道竖向扫描光带 + 顶部流光进度条 + 中央毛玻璃卡片，批量结束淡出。这层只做展示（<code>pointer-events:none</code>，只有"停止"可点），不挡你同时操作页面；也只在静默直写模式出现——界面模拟要看得见弹窗。<br>
          <b>v4.5.2</b> 进度条不再"运行期间一条不动、结束才跳满"：批量期间主线程几乎被页面的列表/危害树重绘占满，浏览器拿不到渲染时机；现在每结案一条主动让出一帧（<code>yieldToPaintFrame</code>），进度改用合成器动画（<code>transform:scaleX</code> 而非 <code>width</code>），并把在途/待补试按半格计入进度。另外复用同一个弹窗时，页面的"保存中"状态会把并发提交静默挡掉（请求根本没发出，首轮全落进批末补试），现在一旦发现首轮没拿到结果就自动降级为逐条提交。<br>
          <b>v4.5</b> 流水线并发：提交不再逐条等回执——"换内容 → 写表单 → 提交"是唯一串行的临界段，请求一旦发出，表单立即让给下一条，同一时刻最多 3 个保存请求在途（<code>FAST_PATH.maxInFlight</code> 可改 2 更保守）；失败项在批末串行补试到 3 次，仍失败才停批。<br>
          <b>v4.4</b> 批量静默直写：弹窗整批只在后台开一次并全程隐身，看不到弹窗、遮罩和逐条换内容的闪烁，成败以页面保存接口的回执为准；结束后逐条列出清单供抽查。若某套餐的名称在危害库里定位不到，记入报告并继续处理其余套餐。<br>
          <b>v4.3.1</b> 批量单窗轮播：整批只开一次编辑弹窗、逐条换内容（页面那个弹窗关掉即整棵销毁，再开要重建 680+ 条危害的树）。<br>
          <b>v4.3</b> 数据层直写：批量与单个"一键补齐"不再模拟"展开树 → 输搜索词 → 等候选 → 逐项点选"这套交互，直接写表单模型后调页面保存；单个"一键补齐"仍在弹窗内进行、行为不变。
        </div>
      </details>
      </aside>

      <!-- v4.10.4 上下占比拖动条（单栏时显示，双击复位） -->
      <div class="tool-splitter" title="上下拖动调整「操作区 / 核对结果」的占比，双击复位"></div>

      <main class="tool-main">
        <div class="tool-main-bar">
          <span class="tool-main-title">核对结果</span>
          <button class="tool-action tool-copy-all" type="button">复制全部缺失名称</button>
        </div>
        <div class="tool-toast"></div>
        <div class="tool-results"></div>
      </main>
    </div>

    <div class="tool-settings-view">
      <div class="tool-settings-bar">
        <span class="tool-settings-title">配置</span>
        <button class="tool-settings-back" type="button">← 返回核对</button>
      </div>

      <div class="tool-dock-row">
        <span class="tool-dock-label">面板停靠</span>
        <button class="tool-dock-button" type="button" data-dock-side="left">← 靠左展开</button>
        <button class="tool-dock-button" type="button" data-dock-side="right">靠右展开 →</button>
      </div>

      <div class="tool-reference-buttons">
        <button class="tool-reference-button" type="button" data-reference-panel="separator">分隔符</button>
        <button class="tool-reference-button" type="button" data-reference-panel="aliases">匹配规则</button>
        <button class="tool-reference-button" type="button" data-reference-panel="exclusions">排除项</button>
        <button class="tool-reference-button" type="button" data-reference-panel="ignores">无关内容</button>
        <button class="tool-reference-button" type="button" data-reference-panel="ignore-keywords">无关关键词</button>
      </div>

      <div class="tool-reference-panels"></div>
    </div>

    <div class="tool-resize-handle" title="按住并左右拖动调整窗口宽度"></div>
    <div class="tool-height-resize-handle" title="按住底边上下拖动调整窗口高度"></div>
  `;
  /*
   * 停靠式抽屉：面板是 fixed 定位，挂在 body 下就行 —— 这样无论页面怎么重渲染、
   * 弹窗怎么开合，它都浮在最上层，能直接操作；不像内嵌会被弹窗遮罩盖住。
   */
  function mountTool() {
    if (tool.parentElement === document.body && tool.isConnected) return true;
    document.body.appendChild(tool);
    return true;
  }

  mountTool();

  /* 页面是 Vue SPA，路由切换时可能把 body 上的节点一起清掉，盯着补回来 */
  let remountFrame = 0;
  const mountObserver = new MutationObserver(() => {
    if (remountFrame) return;
    remountFrame = requestAnimationFrame(() => {
      remountFrame = 0;
      if (destroyed || tool.isConnected) return;
      mountTool();
    });
  });
  mountObserver.observe(document.documentElement, {
    childList: true,
    subtree: true
  });

  /*
   * 宽度不够就切单栏。用面板自己的宽度判断（而不是窗口宽度），
   * 所以左侧菜单展开、右侧面板挤占时也能正确塌缩。
   */
  const NARROW_PANEL_WIDTH = 620;
  /* v4.10.4 拖宽时不能让 ResizeObserver 的回调时机说了算（它会晚一拍），
     这里按实际宽度立即判定，updatePageReserve 里也会顺带调一次 */
  function syncNarrowClass() {
    const width = tool.getBoundingClientRect().width;
    if (!width) return;
    tool.classList.toggle("is-narrow", width < NARROW_PANEL_WIDTH);
  }
  const panelWidthObserver = new ResizeObserver(() => {
    syncNarrowClass();
    /* 面板宽度随窗口变化时，页面让出的宽度也要跟着变 */
    updatePageReserve();
  });
  panelWidthObserver.observe(tool);

  const launcher = document.createElement("button");
  launcher.id = LAUNCHER_ID;
  launcher.type = "button";
  launcher.title = "点击打开套餐危害因素核对工具";
  launcher.innerHTML = `
    <span class="launcher-icon">核</span>
    <span class="launcher-text">危害匹配-开</span>
  `;
  document.body.appendChild(launcher);

  const runButton = tool.querySelector(".tool-run");
  const clearButton = tool.querySelector(".tool-clear");
  const copyAllButton = tool.querySelector(".tool-copy-all");
  const edgeCollapseButton = tool.querySelector(".tool-edge-collapse");
  const toolBody = tool.querySelector(".tool-body");
  const stickyZone = tool.querySelector(".tool-sticky-zone");
  const summaryBox = tool.querySelector(".tool-summary");
  const settingsView = tool.querySelector(".tool-settings-view");
  const settingsBackButton = tool.querySelector(".tool-settings-back");
  const settingsButtons = [...tool.querySelectorAll(".tool-open-settings")];
  const resultsScrollBox = tool.querySelector(".tool-results");
  const toastBox = tool.querySelector(".tool-toast");
  const resultsBox = tool.querySelector(".tool-results");
  const miniStatusBox = tool.querySelector(".tool-mini-status");
  const miniRunButton = tool.querySelector(".tool-mini-run");
  const dockSideButtons = [...tool.querySelectorAll(".tool-dock-button")];

  /* 折叠成一条时，状态摘要同步显示在标题条上 */
  function syncMiniStatus(text) {
    if (miniStatusBox) miniStatusBox.textContent = text || "等待核对";
  }
  const referenceButtons = [
    ...tool.querySelectorAll(".tool-reference-button")
  ];
  const referencePanelsBox =
    tool.querySelector(".tool-reference-panels");
  const dragHandle = tool.querySelector(".tool-header");
  let latestMissingNames = [];
  let latestMismatchByCode = new Map();
  let latestBatchCandidates = [];
  let batchVerifiedCodes = new Set();
  let batchStrictCombinedVerification = false;
  let batchCombinedAcceptedCount = 0;
  let batchRunning = false;
  let batchCancelRequested = false;
  /* v4.15 上一批"改好了但没提交"的条数：这个页面不点弹窗底部的「确定」
     就不会推给后端，再跑一批会把它们覆盖掉，所以开始前要提醒一次。 */
  let unsubmittedChangeCount = 0;
  let hasRunCheck = false;
  let dialogObserver = null;
  let enhanceTimer = null;
  let destroyed = false;
  let toastTimer = null;

  function showToast(text) {
    toastBox.textContent = text;
    toastBox.style.display = "block";
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastBox.style.display = "none"; }, 2200);
  }

  function setSummary(text, type = "normal") {
    const styles = {
      normal: ["#f5f7fa", "#606266"], running: ["#ecf5ff", "#409eff"],
      success: ["#f0f9eb", "#67c23a"], error: ["#fef0f0", "#f56c6c"],
      warning: ["#fdf6ec", "#e6a23c"]
    };
    const selected = styles[type] || styles.normal;
    summaryBox.textContent = text;
    summaryBox.style.background = selected[0];
    summaryBox.style.color = selected[1];
    syncMiniStatus(text);
  }

  function renderSummaryOverview(stats) {
    const {
      scannedCount,
      matchedCount,
      packageMissingPackageCount,
      cellExtraPackageCount,
      unresolvedNameCount,
      suspectCount,
      stageIssueCount,
      parseErrorCount,
      batchCandidateCount
    } = stats;

    const hasDifference =
      packageMissingPackageCount > 0 ||
      cellExtraPackageCount > 0;

    let statusClass = "success";
    let statusIcon = "✓";
    let statusTitle = "核对完成，所有套餐完全匹配";
    let statusText = "正式判断仅依据标准危害库和已保存的别名对照表。";

    if (hasDifference) {
      statusClass = "error";
      statusIcon = "!";
      statusTitle = "发现危害匹配差异";
      statusText =
        `匹配缺失 ${packageMissingPackageCount} 个套餐，` +
        `危害多出 ${cellExtraPackageCount} 个套餐；` +
        (suspectCount ? `疑似漏写 ${suspectCount} 个套餐；` : "") +
        `岗位异常 ${stageIssueCount} 个套餐。`;
    } else if (
      unresolvedNameCount ||
      parseErrorCount ||
      suspectCount
    ) {
      statusClass = "warning";
      statusIcon = "!";
      statusTitle = "仍有名称需要人工判断";
      statusText =
        `待处理名称 ${unresolvedNameCount} 项，` +
        (suspectCount ? `疑似漏写 ${suspectCount} 个套餐，` : "") +
        `无法解析 ${parseErrorCount} 个套餐，` +
        `岗位异常 ${stageIssueCount} 个套餐。`;
    } else if (stageIssueCount > 0) {
      statusClass = "warning";
      statusIcon = "!";
      statusTitle = "危害因素已匹配，岗位状态需要处理";
      statusText =
        `共有 ${stageIssueCount} 个套餐存在岗位状态空白、冲突或无法映射。`;
    }

    summaryBox.style.background = "#fff";
    summaryBox.style.color = "#303133";
    /* 折叠成一条时，标题条上只放短结论 */
    syncMiniStatus(
      hasDifference
        ? `缺失 ${packageMissingPackageCount} · 多出 ${cellExtraPackageCount}`
        : statusTitle
    );
    summaryBox.innerHTML = `
      <div class="summary-status ${statusClass}">
        <div class="summary-status-icon">${statusIcon}</div>
        <div>
          <div class="summary-status-title">${statusTitle}</div>
          <div class="summary-status-text">${statusText}</div>
        </div>
      </div>

      <div class="summary-block-title">
        <span>危害因素</span>
      </div>

      <div class="summary-grid">
        <div class="summary-stat total">
          <span class="summary-stat-label">套餐总数</span>
          <strong class="summary-stat-value">${scannedCount}</strong>
        </div>
        <div class="summary-stat match">
          <span class="summary-stat-label">完全匹配</span>
          <strong class="summary-stat-value">${matchedCount}</strong>
        </div>
        <div
          class="summary-stat ${
            packageMissingPackageCount > 0
              ? "missing is-clickable"
              : ""
          }"
          ${
            packageMissingPackageCount > 0
              ? 'data-summary-target="differences" role="button" tabindex="0" title="点击定位到危害匹配差异"'
              : ""
          }
        >
          <span class="summary-stat-label">匹配缺失</span>
          <strong class="summary-stat-value">${packageMissingPackageCount}</strong>
        </div>
        <div
          class="summary-stat ${
            cellExtraPackageCount > 0
              ? "extra is-clickable"
              : ""
          }"
          ${
            cellExtraPackageCount > 0
              ? 'data-summary-target="differences" role="button" tabindex="0" title="点击定位到危害匹配差异"'
              : ""
          }
        >
          <span class="summary-stat-label">危害多出</span>
          <strong class="summary-stat-value">${cellExtraPackageCount}</strong>
        </div>
      </div>

      <div class="summary-block-title">
        <span>辅助检查</span>
      </div>

      <div class="summary-secondary-grid ${
        parseErrorCount > 0 ? "" : "without-parse"
      }">
        <div
          class="summary-mini-stat stage ${
            stageIssueCount > 0
              ? "has-issue is-clickable"
              : ""
          }"
          ${
            stageIssueCount > 0
              ? 'data-summary-target="stage" role="button" tabindex="0" title="点击打开并定位到岗位异常明细"'
              : ""
          }
        >
          <span class="summary-mini-stat-label">岗位异常</span>
          <strong class="summary-mini-stat-value">${stageIssueCount}</strong>
        </div>
        <div
          class="summary-mini-stat names ${
            unresolvedNameCount > 0
              ? "has-issue is-clickable"
              : ""
          }"
          ${
            unresolvedNameCount > 0
              ? 'data-summary-target="names" role="button" tabindex="0" title="点击定位到名称处理模块"'
              : ""
          }
        >
          <span class="summary-mini-stat-label">待处理名称</span>
          <strong class="summary-mini-stat-value">${unresolvedNameCount}</strong>
        </div>
        ${
          parseErrorCount > 0
            ? `
              <div
                class="summary-mini-stat parse has-issue is-clickable"
                data-summary-target="parse"
                role="button"
                tabindex="0"
                title="点击打开并定位到无法解析明细"
              >
                <span class="summary-mini-stat-label">无法解析</span>
                <strong class="summary-mini-stat-value">${parseErrorCount}</strong>
              </div>
            `
            : ""
        }
      </div>

      ${
        batchCandidateCount > 0 || batchRunning
          ? `
            <div class="batch-panel">
              <button
                class="batch-action ${batchRunning ? "is-running" : ""}"
                type="button"
                title="默认静默直写（后台隐身处理）。按住 Alt 点击可切换为界面模拟。"
              >${
                batchRunning
                  ? "停止批量处理"
                  : `批量核对补齐本页（${batchCandidateCount}）`
              }</button>
              <div class="batch-status">${
                batchRunning
                  ? "正在准备批量处理……"
                  : fastPathEnabled
                    ? "分组：只缺岗位 → 只缺危害 → 两者都缺。"
                    : "当前为界面模拟（逐项点选），速度较慢；按住 Alt 点按钮可切回静默直写。"
              }</div>
            </div>
          `
          : ""
      }
    `;

    bindSummaryNavigation();
    bindBatchAction();
  }

  function getBatchActionButton() {
    return summaryBox.querySelector(".batch-action");
  }

  function getBatchStatusBox() {
    return summaryBox.querySelector(".batch-status");
  }

  function updateBatchProgress(text, progressText = "") {
    const button = getBatchActionButton();
    const status = getBatchStatusBox();

    if (button) {
      button.textContent = text;
      button.classList.toggle("is-running", batchRunning);
      button.classList.toggle(
        "is-stopping",
        batchRunning && batchCancelRequested
      );
    }

    if (status && progressText) {
      status.textContent = progressText;
    }
  }

  function bindBatchAction() {
    const button = getBatchActionButton();
    if (!button) return;

    button.addEventListener("click", event => {
      if (batchRunning) {
        batchCancelRequested = true;
        updateBatchProgress(
          "正在停止，请等待当前套餐结束",
          "已收到停止请求；当前套餐完成或报错后停止。"
        );
        return;
      }

      /*
       * 模式切换不再占界面位置（默认就是静默直写）：按住 Alt 点按钮切一次。
       * 保留这个口子不是为了给日常用，而是页面的表单结构一旦变动，
       * 直写可能"回执通过但内容不对"，那时只有肉眼能看见的界面模拟能对照。
       */
      if (event.altKey) {
        writeFastPathEnabled(!fastPathEnabled);

        const status = summaryBox.querySelector(".batch-status");

        if (status) {
          status.textContent = fastPathEnabled
            ? "分组：只缺岗位 → 只缺危害 → 两者都缺。"
            : "当前为界面模拟（逐项点选），速度较慢；按住 Alt 点按钮可切回静默直写。";
        }

        showToast(
          fastPathEnabled
            ? "已切回静默直写：批量全程隐身，后台自动保存"
            : "已切为界面模拟：逐步搜索并逐项点选危害"
        );

        return;
      }

      startBatchRepair();
    });
  }

  function revealResultSection(sectionKey) {
    const target = resultsBox.querySelector(
      `[data-result-section="${sectionKey}"]`
    );

    if (!target) return;

    if (target.tagName === "DETAILS") {
      target.open = true;
    }

    requestAnimationFrame(() => {
      // v4.7 起结果区自己滚动（左侧是固定操作栏）
      const boxRect = resultsScrollBox.getBoundingClientRect();
      const targetRect = target.getBoundingClientRect();

      const nextTop =
        resultsScrollBox.scrollTop +
        targetRect.top -
        boxRect.top -
        10;

      resultsScrollBox.scrollTo({
        top: Math.max(0, nextTop),
        behavior: "smooth"
      });

      target.classList.remove("result-section-focus");
      void target.offsetWidth;
      target.classList.add("result-section-focus");

      setTimeout(() => {
        target.classList.remove("result-section-focus");
      }, 1500);
    });
  }

  function bindSummaryNavigation() {
    summaryBox
      .querySelectorAll("[data-summary-target]")
      .forEach(card => {
        const openTarget = () => {
          const sectionKey = card.dataset.summaryTarget;
          if (sectionKey) revealResultSection(sectionKey);
        };

        card.addEventListener("click", openTarget);
        card.addEventListener("keydown", event => {
          if (event.key !== "Enter" && event.key !== " ") {
            return;
          }

          event.preventDefault();
          openTarget();
        });
      });
  }

  function getAllAliasEntriesForDisplay() {
    const merged = new Map();

    for (const [alias, canonical] of Object.entries(
      CONFIG.builtinAliases
    )) {
      const key = strictKey(alias);
      if (!key || !STANDARD_SET.has(canonical)) continue;

      merged.set(key, {
        alias: cleanText(alias),
        canonical: cleanText(canonical),
        pending: false
      });
    }

    for (const [alias, canonical] of Object.entries(userAliasMap)) {
      const key = strictKey(alias);
      if (!key || !STANDARD_SET.has(canonical)) continue;

      const builtin = merged.get(key);
      const isSameAsBuiltin = Boolean(
        builtin &&
        strictKey(builtin.canonical) === strictKey(canonical)
      );

      merged.set(key, {
        alias: cleanText(alias),
        canonical: cleanText(canonical),
        pending: !isSameAsBuiltin
      });
    }

    return [...merged.values()]
      .sort((a, b) =>
        a.alias.localeCompare(b.alias, "zh-CN") ||
        a.canonical.localeCompare(b.canonical, "zh-CN")
      );
  }

  function getAllIgnoreEntriesForDisplay() {
    const merged = new Map();

    for (const rawName of CONFIG.builtinIgnoreTerms) {
      const name = cleanText(rawName);
      const key = strictKey(name);
      if (!key) continue;

      merged.set(key, {
        name,
        pending: false
      });
    }

    for (const rawName of userIgnoreTerms) {
      const name = cleanText(rawName);
      const key = strictKey(name);
      if (!key) continue;

      const builtin = merged.get(key);

      merged.set(key, {
        name,
        pending: !builtin
      });
    }

    return [...merged.values()]
      .sort((a, b) =>
        a.name.localeCompare(b.name, "zh-CN")
      );
  }

  function getAllIgnoreKeywordEntriesForDisplay() {
    const merged = new Map();

    for (
      const rawKeyword
      of CONFIG.builtinIgnoreKeywords
    ) {
      const keyword =
        cleanText(rawKeyword);

      const key =
        strictKey(keyword);

      if (!key) continue;

      merged.set(key, {
        keyword,
        pending: false
      });
    }

    for (
      const rawKeyword
      of userIgnoreKeywords
    ) {
      const keyword =
        cleanText(rawKeyword);

      const key =
        strictKey(keyword);

      if (!key) continue;

      const builtin =
        merged.get(key);

      merged.set(key, {
        keyword,
        pending: !builtin
      });
    }

    return [...merged.values()]
      .sort((a, b) =>
        a.keyword.localeCompare(
          b.keyword,
          "zh-CN"
        )
      );
  }

  function getPendingAliasEntries() {
    return getAllAliasEntriesForDisplay()
      .filter(item => item.pending)
      .map(item => [item.alias, item.canonical]);
  }

  function getPendingIgnoreEntries() {
    return getAllIgnoreEntriesForDisplay()
      .filter(item => item.pending)
      .map(item => item.name);
  }

  function getPendingIgnoreKeywordEntries() {
    return getAllIgnoreKeywordEntriesForDisplay()
      .filter(item => item.pending)
      .map(item => item.keyword);
  }

  function getExclusionEntriesForDisplay() {
    return [
      '      仅核对名称含：上岗前 / 在岗期间 / 离岗时 / 离岗后医学随访 / 应急检查',
      '      兼容简称：岗前 / 岗中 / 岗后 / 在岗 / 离岗 / 离岗后 / 应急',
      '      性别婚姻信息仅作为名称元数据剥离，不单独报异常'
    ];
  }

  function saveAliasRule(raw, canonical) {
    const alias = cleanText(raw);
    const target = cleanText(canonical);

    if (!alias || !STANDARD_SET.has(target)) {
      showToast("请选择有效的标准危害名称");
      return;
    }

    userAliasMap[alias] = target;

    userIgnoreTerms = userIgnoreTerms.filter(
      item => strictKey(item) !== strictKey(alias)
    );

    persistUserRules();
    showToast(`已保存匹配：${alias} → ${target}`);
    runCheck();
  }

  function saveIgnoreRule(raw) {
    const name = cleanText(raw);
    if (!name) return;

    if (!userIgnoreTerms.some(
      item => strictKey(item) === strictKey(name)
    )) {
      userIgnoreTerms.push(name);
    }

    Object.keys(userAliasMap).forEach(alias => {
      if (strictKey(alias) === strictKey(name)) {
        delete userAliasMap[alias];
      }
    });

    persistUserRules();
    showToast(`已标记为无关内容：${name}`);
    runCheck();
  }

  function suggestIgnoreKeyword(raw) {
    return cleanText(raw)
      .replace(/[0-9０-９]+$/g, "")
      .replace(
        /(?:第[一二三四五六七八九十]+版|新版|旧版)$/,
        ""
      )
      .trim();
  }

  function saveIgnoreKeywordRule(raw) {
    const suggested =
      suggestIgnoreKeyword(raw);

    const entered = window.prompt(
      "请输入稳定的无关关键词。\n" +
      "该关键词只会对已经拆分出的单项做包含判断，" +
      "不会作用于整段套餐名称。\n\n" +
      "例如填写“福利”，可忽略“年度福利、福利2”。",
      suggested || cleanText(raw)
    );

    if (entered === null) return;

    const keyword =
      cleanText(entered);

    const key =
      strictKey(keyword);

    if (!key) {
      showToast("无关关键词不能为空");
      return;
    }

    if (key.length < 2) {
      showToast("关键词过短，请至少输入两个字符");
      return;
    }

    const conflictingStandards =
      STANDARD_NAMES
        .filter(name =>
          strictKey(name)
            .includes(key)
        )
        .slice(0, 3);

    if (conflictingStandards.length) {
      showToast(
        "关键词可能覆盖标准危害，请换更具体的词：" +
        conflictingStandards.join("、")
      );
      return;
    }

    if (
      !userIgnoreKeywords.some(
        item =>
          strictKey(item) === key
      ) &&
      !CONFIG.builtinIgnoreKeywords.some(
        item =>
          strictKey(item) === key
      )
    ) {
      userIgnoreKeywords.push(
        keyword
      );
    }

    persistUserRules();

    showToast(
      `已保存无关关键词：${keyword}`
    );

    runCheck();
  }

  function removeAliasRule(alias) {
    const wantedKey = strictKey(alias);

    Object.keys(userAliasMap).forEach(savedAlias => {
      if (strictKey(savedAlias) === wantedKey) {
        delete userAliasMap[savedAlias];
      }
    });

    persistUserRules();
    runCheck();
  }

  function removeIgnoreRule(name) {
    userIgnoreTerms = userIgnoreTerms.filter(
      item => strictKey(item) !== strictKey(name)
    );
    persistUserRules();
    runCheck();
  }

  function removeIgnoreKeywordRule(keyword) {
    const wantedKey =
      strictKey(keyword);

    userIgnoreKeywords =
      userIgnoreKeywords.filter(
        item =>
          strictKey(item) !==
          wantedKey
      );

    persistUserRules();
    runCheck();
  }

  function formatAliasParameterLines() {
    return getPendingAliasEntries()
      .map(([alias, canonical]) =>
        `      ${JSON.stringify(alias)}: ${JSON.stringify(canonical)},`
      )
      .join("\n");
  }

  function formatIgnoreParameterLines() {
    return getPendingIgnoreEntries()
      .map(name => `      ${JSON.stringify(name)},`)
      .join("\n");
  }

  function formatIgnoreKeywordParameterLines() {
    return getPendingIgnoreKeywordEntries()
      .map(keyword =>
        `      ${JSON.stringify(keyword)},`
      )
      .join("\n");
  }

  function copyAliasParameters() {
    const text = formatAliasParameterLines();

    if (!text) {
      showToast("当前没有待写入脚本的新增匹配规则");
      return;
    }

    copyText(text);
  }

  function copyIgnoreParameters() {
    const text = formatIgnoreParameterLines();

    if (!text) {
      showToast("当前没有待写入脚本的新增无关内容");
      return;
    }

    copyText(text);
  }

  function copyIgnoreKeywordParameters() {
    const text =
      formatIgnoreKeywordParameterLines();

    if (!text) {
      showToast(
        "当前没有待写入脚本的新增无关关键词"
      );
      return;
    }

    copyText(text);
  }

  function populateMappingSelect(select, raw, query = "") {
    const suggestions = getSimilaritySuggestions(raw, query, 15);
    select.innerHTML = "";

    if (!suggestions.length) {
      const option = document.createElement("option");
      option.value = "";
      option.textContent = "没有找到匹配候选";
      select.appendChild(option);
      return;
    }

    suggestions.forEach(item => {
      const option = document.createElement("option");
      option.value = item.name;
      option.textContent = `${item.score}%｜${item.name}`;
      select.appendChild(option);
    });
  }

  function renderMappingModule(entries) {
    if (!entries.length) return;

    const section = document.createElement("section");
    section.className = "mapping-module";
    section.dataset.resultSection = "names";

    const header = document.createElement("div");
    header.className = "mapping-module-header";
    header.innerHTML = `
      <span>名称处理｜匹配标准危害或标记无关</span>
      <span>${entries.length} 项</span>
    `;
    section.appendChild(header);

    const content = document.createElement("div");
    content.className = "mapping-module-content";

    entries.forEach(entry => {
      const card = document.createElement("div");
      card.className = "mapping-card";

      const name = document.createElement("div");
      name.className = "mapping-name";
      name.textContent = entry.raw;
      card.appendChild(name);

      const meta = document.createElement("div");
      meta.className = "mapping-meta";
      const metaParts = [
        `涉及 ${entry.occurrences.length} 个套餐`
      ];

      if (entry.sameRawInCellCount) {
        metaParts.push(
          `${entry.sameRawInCellCount} 个套餐的危害栏也存在相同文字`
        );
      }

      if (entry.bestCandidate?.name) {
        metaParts.push(
          `最接近：${entry.bestCandidate.name}（${entry.bestCandidate.score}%）`
        );
      }

      meta.textContent = metaParts.join("；");
      card.appendChild(meta);

      const search = document.createElement("input");
      search.type = "text";
      search.className = "mapping-search";
      search.placeholder = "输入文字筛选标准危害名称";
      card.appendChild(search);

      const select = document.createElement("select");
      select.className = "mapping-select";
      populateMappingSelect(select, entry.raw);
      card.appendChild(select);

      let searchTimer = null;
      search.addEventListener("input", () => {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(() => {
          populateMappingSelect(select, entry.raw, search.value);
        }, 120);
      });

      const actions = document.createElement("div");
      actions.className = "mapping-actions";

      const saveButton = document.createElement("button");
      saveButton.type = "button";
      saveButton.className = "mapping-action mapping-save";
      saveButton.textContent = "保存为匹配";
      saveButton.addEventListener("click", event => {
        event.preventDefault();
        event.stopPropagation();
        saveAliasRule(entry.raw, select.value);
      });

      const ignoreButton = document.createElement("button");
      ignoreButton.type = "button";
      ignoreButton.className = "mapping-action mapping-ignore";
      ignoreButton.textContent = "精确无关";
      ignoreButton.title =
        "只忽略与当前名称完全一致的单项";
      ignoreButton.addEventListener("click", event => {
        event.preventDefault();
        event.stopPropagation();
        saveIgnoreRule(entry.raw);
      });

      const keywordIgnoreButton =
        document.createElement("button");

      keywordIgnoreButton.type =
        "button";

      keywordIgnoreButton.className =
        "mapping-action mapping-ignore-keyword";

      keywordIgnoreButton.textContent =
        "关键词无关";

      keywordIgnoreButton.title =
        "用稳定关键词覆盖多个相近的无关词组";

      keywordIgnoreButton.addEventListener(
        "click",
        event => {
          event.preventDefault();
          event.stopPropagation();

          saveIgnoreKeywordRule(
            entry.raw
          );
        }
      );

      const copyButton = document.createElement("button");
      copyButton.type = "button";
      copyButton.className = "mapping-action mapping-copy";
      copyButton.textContent = "复制名称";
      copyButton.addEventListener("click", event => {
        event.preventDefault();
        event.stopPropagation();
        copyText(entry.raw);
      });

      actions.appendChild(saveButton);
      actions.appendChild(ignoreButton);
      actions.appendChild(
        keywordIgnoreButton
      );
      actions.appendChild(copyButton);
      card.appendChild(actions);
      content.appendChild(card);
    });

    section.appendChild(content);
    resultsBox.appendChild(section);
  }

  let activeReferencePanel = "separator";

  function makeRuleCodeRow(
    codeText,
    pending = false,
    removeHandler = null
  ) {
    const row = document.createElement("div");
    row.className = "rule-code-row";

    const codeNode = document.createElement("pre");
    codeNode.className = "rule-code-text";
    codeNode.textContent = codeText;
    row.appendChild(codeNode);

    if (pending) {
      const actions = document.createElement("span");
      actions.className = "rule-pending-actions";

      const badge = document.createElement("button");
      badge.type = "button";
      badge.className = "rule-badge";
      badge.textContent = "待写入脚本";
      badge.title = "点击复制这一条可直接写入脚本的参数";
      badge.addEventListener("click", event => {
        event.preventDefault();
        event.stopPropagation();
        copyText(codeText);
      });
      actions.appendChild(badge);

      if (typeof removeHandler === "function") {
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "rule-delete";
        remove.textContent = "删除";
        remove.addEventListener("click", event => {
          event.preventDefault();
          event.stopPropagation();
          removeHandler();
        });
        actions.appendChild(remove);
      }

      row.appendChild(actions);
    }

    return row;
  }

  function createReferencePanel(
    panelKey,
    title,
    countText,
    noteText
  ) {
    const panel = document.createElement("section");
    panel.className = "tool-reference-panel";
    panel.dataset.referencePanel = panelKey;

    const header = document.createElement("div");
    header.className = "tool-reference-panel-header";

    const titleNode = document.createElement("span");
    titleNode.textContent = title;

    const countNode = document.createElement("span");
    countNode.textContent = countText;

    header.appendChild(titleNode);
    header.appendChild(countNode);
    panel.appendChild(header);

    if (noteText) {
      const note = document.createElement("div");
      note.className = "tool-reference-panel-note";
      note.textContent = noteText;
      panel.appendChild(note);
    }

    const body = document.createElement("div");
    body.className = "tool-reference-panel-body";
    panel.appendChild(body);

    return { panel, body };
  }

  function updateReferencePanelVisibility() {
    referenceButtons.forEach(button => {
      const key = button.dataset.referencePanel;
      const active = key === activeReferencePanel;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-expanded", String(active));
    });

    referencePanelsBox
      .querySelectorAll(".tool-reference-panel")
      .forEach(panel => {
        panel.classList.toggle(
          "is-active",
          panel.dataset.referencePanel === activeReferencePanel
        );
      });
  }

  function openSettings() {
    renderRuleManager();

    if (!activeReferencePanel) {
      activeReferencePanel = "separator";
    }

    updateReferencePanelVisibility();
    tool.classList.add("is-settings");
    settingsView.scrollTop = 0;
  }

  function closeSettings() {
    tool.classList.remove("is-settings");
  }

  /*
   * 分隔符配置面板（v4.7）
   *
   * 只有这里配的符号才拆危害；没配的符号一律当名称的一部分。
   * 写不出完整名称的整段按「异常」提示，不猜、不拆。
   */
  function buildSeparatorPanel() {
    const { panel, body } = createReferencePanel(
      "separator",
      "分隔符",
      hazardSeparators || "（空）",
      "只有这里配的符号才会把套餐名称拆成多个危害；没配的符号（、 ， ； / 等）一律当名称的一部分，不参与拆分。"
    );

    const field = document.createElement("div");
    field.className = "separator-field";

    const label = document.createElement("div");
    label.className = "separator-label";
    label.textContent = "危害之间的分隔符";
    field.appendChild(label);

    const input = document.createElement("input");
    input.type = "text";
    input.className = "separator-input";
    input.value = hazardSeparators;
    input.placeholder = DEFAULT_HAZARD_SEPARATORS;
    input.setAttribute("spellcheck", "false");
    field.appendChild(input);

    const hint = document.createElement("div");
    hint.className = "separator-hint";
    hint.textContent =
      "默认「+」。要同时认多种写法就写多个字符，例如「+、」表示 + 和 、 都算分隔符（＋ 与 + 等价）。";
    field.appendChild(hint);

    const checkLabel = document.createElement("label");
    checkLabel.className = "separator-check";

    const check = document.createElement("input");
    check.type = "checkbox";
    check.checked = hazardSeparatorGuess;

    const checkText = document.createElement("span");
    checkText.textContent =
      "整段没有出现上面的分隔符时，仍按旧规则自动识别其它符号（默认关闭；开启后会去猜 、 ， ； / 这些，容易把名称拆坏）";

    checkLabel.appendChild(check);
    checkLabel.appendChild(checkText);
    field.appendChild(checkLabel);

    const preview = document.createElement("div");
    preview.className = "separator-preview";
    field.appendChild(preview);

    const sample =
      "氢氧化钠+三氧化铬、铬酸盐、重铬酸盐+岗中";

    const renderPreview = () => {
      const separators = new Set([...input.value]);
      const parts = [];
      let buffer = "";

      for (const char of sample) {
        if (separators.has(char)) {
          if (buffer.trim()) parts.push(buffer.trim());
          buffer = "";
          continue;
        }

        buffer += char;
      }

      if (buffer.trim()) parts.push(buffer.trim());

      preview.textContent =
        `示例：${sample}　→　${parts.length} 段：${parts.join(" ／ ") || "（不拆分）"}`;
    };

    input.addEventListener("input", renderPreview);
    check.addEventListener("change", renderPreview);
    renderPreview();

    const actions = document.createElement("div");
    actions.className = "separator-actions";

    const saveButton = document.createElement("button");
    saveButton.type = "button";
    saveButton.className = "separator-save";
    saveButton.textContent = "保存";
    saveButton.addEventListener("click", event => {
      event.preventDefault();
      event.stopPropagation();

      // 空白字符不参与（避免误把空格当分隔符）
      const chars = input.value.replace(/[\s\u3000]/g, "");

      saveSeparatorConfig(chars, check.checked);
      renderRuleManager();
      updateReferencePanelVisibility();

      showToast(
        `分隔符已保存：${chars || "（空，不拆分）"}` +
        (check.checked ? "；并保留旧规则兜底" : "")
      );
    });

    const resetButton = document.createElement("button");
    resetButton.type = "button";
    resetButton.className = "separator-reset";
    resetButton.textContent = "恢复默认";
    resetButton.addEventListener("click", event => {
      event.preventDefault();
      event.stopPropagation();

      saveSeparatorConfig(DEFAULT_HAZARD_SEPARATORS, false);
      renderRuleManager();
      updateReferencePanelVisibility();
      showToast("分隔符已恢复默认：+");
    });

    actions.appendChild(saveButton);
    actions.appendChild(resetButton);
    field.appendChild(actions);

    body.appendChild(field);

    return { panel, body };
  }

  function renderRuleManager() {
    const aliasEntries = getAllAliasEntriesForDisplay();
    const exclusionEntries = getExclusionEntriesForDisplay();
    const ignoreEntries = getAllIgnoreEntriesForDisplay();
    const ignoreKeywordEntriesForDisplay =
      getAllIgnoreKeywordEntriesForDisplay();

    const pendingAliasCount =
      aliasEntries.filter(item => item.pending).length;
    const pendingIgnoreCount =
      ignoreEntries.filter(item => item.pending).length;
    const pendingIgnoreKeywordCount =
      ignoreKeywordEntriesForDisplay
        .filter(item => item.pending)
        .length;

    referencePanelsBox.innerHTML = "";

    referencePanelsBox.appendChild(
      buildSeparatorPanel().panel
    );

    const aliasPanel = createReferencePanel(
      "aliases",
      "匹配规则",
      `${aliasEntries.length} 条`,
      "内容按 builtinAliases 的脚本格式显示，可直接框选复制；右侧按钮只复制待写入脚本的新增规则。"
    );

    aliasEntries.forEach(item => {
      const codeText =
        `      ${JSON.stringify(item.alias)}: ` +
        `${JSON.stringify(item.canonical)},`;

      aliasPanel.body.appendChild(
        makeRuleCodeRow(
          codeText,
          item.pending,
          item.pending
            ? () => removeAliasRule(item.alias)
            : null
        )
      );
    });

    if (pendingAliasCount) {
      const actions = document.createElement("div");
      actions.className = "rule-export-actions";

      const button = document.createElement("button");
      button.type = "button";
      button.className = "rule-export alias";
      button.textContent =
        `复制待写入脚本（${pendingAliasCount}）`;
      button.addEventListener("click", copyAliasParameters);

      actions.appendChild(button);
      aliasPanel.body.appendChild(actions);
    }

    referencePanelsBox.appendChild(aliasPanel.panel);


    const exclusionPanel = createReferencePanel(
      "exclusions",
      "排除项",
      `${exclusionEntries.length} 条`,
      "仅名称中含可识别在岗状态的套餐参与核对；状态简称会转换为系统标准状态。性别婚姻信息只作为元数据剥离。"
    );

    exclusionEntries.forEach(codeText => {
      exclusionPanel.body.appendChild(
        makeRuleCodeRow(codeText)
      );
    });

    referencePanelsBox.appendChild(exclusionPanel.panel);


    const ignorePanel = createReferencePanel(
      "ignores",
      "无关内容",
      `${ignoreEntries.length} 条`,
      "内容按 builtinIgnoreTerms 的脚本格式显示，可直接框选复制；右侧按钮只复制待写入脚本的新增内容。"
    );

    ignoreEntries.forEach(item => {
      const codeText = `      ${JSON.stringify(item.name)},`;

      ignorePanel.body.appendChild(
        makeRuleCodeRow(
          codeText,
          item.pending,
          item.pending
            ? () => removeIgnoreRule(item.name)
            : null
        )
      );
    });

    if (pendingIgnoreCount) {
      const actions = document.createElement("div");
      actions.className = "rule-export-actions";

      const button = document.createElement("button");
      button.type = "button";
      button.className = "rule-export ignore";
      button.textContent =
        `复制待写入脚本（${pendingIgnoreCount}）`;
      button.addEventListener("click", copyIgnoreParameters);

      actions.appendChild(button);
      ignorePanel.body.appendChild(actions);
    }

    referencePanelsBox.appendChild(ignorePanel.panel);


    const ignoreKeywordPanel =
      createReferencePanel(
        "ignore-keywords",
        "无关关键词",
        `${ignoreKeywordEntriesForDisplay.length} 条`,
        "关键词只对拆分后的单项做包含判断。适合处理“福利/福利2/年度福利”等同类词组；不会对整段套餐名称做包含排除。"
      );

    ignoreKeywordEntriesForDisplay
      .forEach(item => {
        const codeText =
          `      ${JSON.stringify(item.keyword)},`;

        ignoreKeywordPanel.body.appendChild(
          makeRuleCodeRow(
            codeText,
            item.pending,
            item.pending
              ? () =>
                removeIgnoreKeywordRule(
                  item.keyword
                )
              : null
          )
        );
      });

    if (pendingIgnoreKeywordCount) {
      const actions =
        document.createElement("div");

      actions.className =
        "rule-export-actions";

      const button =
        document.createElement("button");

      button.type = "button";
      button.className =
        "rule-export ignore";

      button.textContent =
        `复制待写入脚本（${pendingIgnoreKeywordCount}）`;

      button.addEventListener(
        "click",
        copyIgnoreKeywordParameters
      );

      actions.appendChild(button);

      ignoreKeywordPanel.body.appendChild(
        actions
      );
    }

    referencePanelsBox.appendChild(
      ignoreKeywordPanel.panel
    );

    const buttonLabels = {
      separator: "分隔符",
      aliases:
        `匹配规则 ${aliasEntries.length}` +
        (pendingAliasCount ? ` +${pendingAliasCount}` : ""),
      exclusions: `排除项 ${exclusionEntries.length}`,
      ignores:
        `无关内容 ${ignoreEntries.length}` +
        (pendingIgnoreCount ? ` +${pendingIgnoreCount}` : ""),
      "ignore-keywords":
        `无关关键词 ${ignoreKeywordEntriesForDisplay.length}` +
        (
          pendingIgnoreKeywordCount
            ? ` +${pendingIgnoreKeywordCount}`
            : ""
        )
    };

    referenceButtons.forEach(button => {
      button.textContent =
        buttonLabels[button.dataset.referencePanel] ||
        button.textContent;
    });

    updateReferencePanelVisibility();
  }


  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

  /*
   * 主动让出一帧给浏览器渲染。
   *
   * 批量跑起来后，主线程几乎全被"页面自己的重绘"占着（一条套餐一次列表回写、
   * 一次 Treeselect 重建），浏览器一直拿不到渲染时机 ⇒ 悬浮 HUD 的进度条
   * 全程看不出变化，直到整批结束才一次性跳到 100%。
   * 每条处理完主动等一次 rAF（并等到这一帧真的画完），进度才会实时走动。
   *
   * ⚠️ 后台标签页不触发 rAF ⇒ 不能干等，退化成让出一轮宏任务；
   *    再加一个超时兜底，避免窗口被遮挡时把整批卡死。
   */
  function yieldToPaintFrame(timeoutMs = 250) {
    if (document.hidden) return sleep(0);

    return new Promise(resolve => {
      let settled = false;

      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve();
      };

      const timer = setTimeout(finish, timeoutMs);

      requestAnimationFrame(() => setTimeout(finish, 0));
    });
  }

  function isVisibleElement(element) {
    if (!element || !element.isConnected) return false;
    const style = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    return style.display !== "none" && style.visibility !== "hidden" &&
      style.opacity !== "0" && rect.width > 0 && rect.height > 0;
  }

  async function waitUntil(check, timeout = 3500, interval = 60, description = "条件") {
    // 无条件真判断两次以上，避免"一次没轮到就直接判超时"。
    const budget = Math.max(timeout, 1);
    const startedAt = Date.now();
    let lastError = null;
    let attempts = 0;

    while (true) {
      attempts += 1;
      try {
        const result = check();
        if (result) return result;
      } catch (error) {
        lastError = error;
      }
      if (attempts >= 2 && Date.now() - startedAt >= budget) break;
      await sleep(interval);
    }

    const suffix = lastError ? `；最后错误：${lastError.message || lastError}` : "";
    throw new Error(`等待${description}超时${suffix}`);
  }


  function getElementZIndex(element) {
    let current = element;
    let highest = 0;
    while (current && current !== document.documentElement) {
      const value = Number.parseInt(getComputedStyle(current).zIndex, 10);
      if (Number.isFinite(value)) highest = Math.max(highest, value);
      current = current.parentElement;
    }
    return highest;
  }

  function getElementDistance(a, b) {
    if (!a || !b) return Number.POSITIVE_INFINITY;
    const ar = a.getBoundingClientRect();
    const br = b.getBoundingClientRect();
    return Math.hypot(
      ar.left + ar.width / 2 - (br.left + br.width / 2),
      ar.top + ar.height / 2 - (br.top + br.height / 2)
    );
  }

  function findVisibleEditDialogs() {
    const roots = [
      ...document.querySelectorAll(".el-dialog__wrapper"),
      ...document.querySelectorAll(".el-dialog")
    ].filter(isVisibleElement);

    return [...new Set(roots.map(root =>
      root.matches(".el-dialog") ? root : root.querySelector(".el-dialog") || root
    ))].filter(dialog => {
      if (!isVisibleElement(dialog)) return false;
      const title = cleanText(
        dialog.querySelector(".el-dialog__title")?.innerText ||
        dialog.querySelector(".el-dialog__header")?.innerText || ""
      );
      return strictKey(title).includes(strictKey("编辑套餐信息"));
    });
  }

  function findDialogFormItem(dialog, aliases) {
    const wanted = aliases.map(strictKey);
    return [...dialog.querySelectorAll(".el-form-item")].find(item => {
      const label = strictKey(
        item.querySelector(":scope > .el-form-item__label")?.innerText ||
        item.querySelector(".el-form-item__label")?.innerText || ""
      );
      return wanted.some(name => label === name || label.includes(name));
    }) || null;
  }

  function readDialogField(dialog, aliases) {
    const item = findDialogFormItem(dialog, aliases);
    if (!item) return "";
    const input = [...item.querySelectorAll("input:not([type='hidden']), textarea")]
      .find(element => cleanText(element.value)) ||
      item.querySelector("input:not([type='hidden']), textarea");
    return cleanText(input?.value || item.querySelector(".el-form-item__content")?.innerText || "");
  }

  function getTagText(tag) {
    const clone = tag.cloneNode(true);
    clone.querySelectorAll(".el-tag__close, .el-icon-close, button").forEach(element => element.remove());
    return cleanText(clone.innerText || clone.textContent);
  }

  function getDialogHazardItem(dialog) {
    return findDialogFormItem(dialog, ["危害因素"]);
  }

  function getDialogSelectedHazards(dialog) {
    const item = getDialogHazardItem(dialog);
    if (!item) return [];

    const names = [
      ...[...item.querySelectorAll(".el-tag")].map(getTagText),
      ...[...item.querySelectorAll(".vue-treeselect__multi-value-label")]
        .map(label => cleanText(label.innerText || label.textContent))
    ].filter(Boolean);

    return uniqueHazards([...new Set(names)]);
  }

  function isHazardAlreadySelected(dialog, name) {
    return getDialogSelectedHazards(dialog)
      .some(selected => matchHazards(name, selected.raw).matched);
  }

  function getDialogCurrentStage(dialog) {
    return readDialogField(dialog, ["在岗状态"]);
  }

  function getDialogMissingContext(dialog) {
    const code = readDialogField(dialog, ["套餐编码"]);
    const packageName = readDialogField(dialog, ["套餐名称"]);
    const codeKey = strictKey(code);
    const mismatch = codeKey ? latestMismatchByCode.get(codeKey) : null;

    /*
     * 编辑弹窗与外部列表核对统一使用同一套状态识别。
     *
     * 旧逻辑只读取名称末尾的状态，因此无法识别：
     *   在岗期间（男士）
     *   在岗期间（已婚女）
     *   噪声+在岗期间（男士）-男
     *
     * 新逻辑会从套餐名称任意位置识别状态，
     * 并转换为网页标准在岗状态。
     */
    const stageInfo =
      detectPackageStageInfo(
        packageName
      );

    const rawStage =
      stageInfo.raw ||
      (
        stageInfo.conflicts?.length
          ? stageInfo.conflicts
              .map(item => item.raw)
              .join(" / ")
          : ""
      );

    const expectedStage =
      stageInfo.conflicts?.length
        ? ""
        : stageInfo.canonical;

    const currentStage =
      getDialogCurrentStage(dialog);

    const stagePending = Boolean(
      expectedStage &&
      !cleanText(currentStage)
    );

    const stageConflict = Boolean(
      expectedStage &&
      cleanText(currentStage) &&
      strictKey(currentStage) !== strictKey(expectedStage)
    );

    const stageMatched = Boolean(
      expectedStage &&
      cleanText(currentStage) &&
      strictKey(currentStage) === strictKey(expectedStage)
    );

    let pending = [];
    let hazardNotice = "";

    if (!hasRunCheck) {
      hazardNotice = "危害因素尚未核对；需要补齐危害时，请先点击“开始核对”";
    } else if (mismatch) {
      pending = mismatch.missing.filter(hazard =>
        !isHazardAlreadySelected(dialog, hazard.canonical)
      );
    } else {
      hazardNotice = "该套餐没有检测到标准危害缺失";
    }

    return {
      code,
      packageName,
      mismatch,
      pending,
      rawStage,
      expectedStage,
      currentStage,
      stagePending,
      stageConflict,
      stageMatched,
      hazardNotice,
      canRun: pending.length > 0 || stagePending
    };
  }

  function setAutoPanelType(panel, type = "normal") {
    panel.classList.remove("is-warning", "is-success", "is-error");
    if (type !== "normal") panel.classList.add(`is-${type}`);
  }

  function renderAutoPanel(dialog, panel) {
    if (!panel || panel.dataset.busy === "1") return;

    const context = getDialogMissingContext(dialog);
    const title = panel.querySelector(".autofill-title");
    const list = panel.querySelector(".autofill-list");
    const button = panel.querySelector(".autofill-action");
    const status = panel.querySelector(".autofill-status");

    title.innerHTML = `按套餐编码自动补齐：<span class="autofill-code"></span>`;
    title.querySelector(".autofill-code").textContent =
      context.code || "未读取";

    list.innerHTML = "";

    for (const hazard of context.pending) {
      const tag = document.createElement("span");
      tag.className = "autofill-name";
      tag.textContent = hazard.canonical;
      list.appendChild(tag);
    }

    if (context.stagePending) {
      const tag = document.createElement("span");
      tag.className = "autofill-name is-stage";
      tag.textContent = `在岗状态：${context.expectedStage}`;
      list.appendChild(tag);
    }

    if (context.stageConflict) {
      const tag = document.createElement("span");
      tag.className = "autofill-name is-conflict";
      tag.textContent =
        `状态冲突：当前“${context.currentStage}”／套餐“${context.expectedStage}”`;
      list.appendChild(tag);
    }

    if (context.canRun) {
      setAutoPanelType(panel, "normal");
      button.disabled = false;

      const tasks = [];
      if (context.pending.length) {
        tasks.push(`危害 ${context.pending.length}`);
      }
      if (context.stagePending) {
        tasks.push("状态 1");
      }

      button.textContent = `一键补齐（${tasks.join(" + ")}）`;

      const messages = [];
      if (context.pending.length) {
        messages.push(
          "危害因素将按“输入标准名称 → ↓ → Enter”逐项选择"
        );
      }
      if (context.stagePending) {
        messages.push(
          `在岗状态将根据套餐名称选择为“${context.expectedStage}”`
        );
      }
      if (context.hazardNotice && !context.pending.length) {
        messages.push(context.hazardNotice);
      }

      status.textContent =
        messages.join("；") + "；不会自动点击“确定”。";
      return;
    }

    button.disabled = true;

    if (context.stageConflict) {
      setAutoPanelType(panel, "warning");
      button.textContent = "在岗状态需人工确认";
      status.textContent =
        `套餐名称解析为“${context.expectedStage}”，` +
        `但当前已选择“${context.currentStage}”。` +
        "为避免覆盖已有数据，脚本不会自动修改。";
      return;
    }

    if (!context.packageName) {
      setAutoPanelType(panel, "warning");
      button.textContent = "暂无可补齐项目";
      status.textContent = "没有读取到套餐名称";
      return;
    }

    if (!context.expectedStage && context.rawStage) {
      setAutoPanelType(panel, "warning");
      button.textContent = "状态名称需人工确认";
      status.textContent =
        `套餐名称中的检查阶段“${context.rawStage}”` +
        "没有对应到当前在岗状态选项。";
      return;
    }

    if (!hasRunCheck) {
      setAutoPanelType(panel, context.stageMatched ? "success" : "warning");
      button.textContent = context.stageMatched
        ? "在岗状态已匹配"
        : "请先开始核对";
      status.textContent = context.stageMatched
        ? `在岗状态已是“${context.currentStage}”；危害因素需要先运行核对。`
        : context.hazardNotice;
      return;
    }

    setAutoPanelType(panel, "success");
    button.textContent = "无需补齐";
    status.textContent = context.stageMatched
      ? `标准危害无缺失，在岗状态已是“${context.currentStage}”。`
      : context.expectedStage
        ? `标准危害无缺失；在岗状态当前为“${context.currentStage || "未选择"}”。`
        : "标准危害无缺失，套餐名称未识别到可自动设置的在岗状态。";
  }

  function ensureAutoPanel(dialog) {
    const hazardItem = getDialogHazardItem(dialog);
    if (!hazardItem) return;
    const content = hazardItem.querySelector(":scope > .el-form-item__content") ||
      hazardItem.querySelector(".el-form-item__content");
    if (!content) return;

    let panel = content.querySelector(":scope > ." + AUTO_PANEL_CLASS);
    if (!panel) {
      panel = document.createElement("div");
      panel.className = AUTO_PANEL_CLASS;
      panel.innerHTML = `
        <div class="autofill-title"></div>
        <div class="autofill-list"></div>
        <button class="autofill-action" type="button">一键补齐缺失危害</button>
        <div class="autofill-status"></div>
      `;
      panel.querySelector(".autofill-action").addEventListener("click", event => {
        event.preventDefault();
        event.stopPropagation();
        fillCurrentDialogMissing(dialog, panel);
      });
      content.appendChild(panel);
    }
    renderAutoPanel(dialog, panel);
  }

  function enhanceVisibleEditDialogs() {
    if (destroyed) return;
    findVisibleEditDialogs().forEach(ensureAutoPanel);
  }

  function scheduleEnhanceDialogs() {
    if (destroyed) return;
    clearTimeout(enhanceTimer);
    enhanceTimer = setTimeout(enhanceVisibleEditDialogs, 80);
  }

  function findVueTreeselectInstance(root, input) {
    const domCandidates = [];
    let current = input || root;
    for (let depth = 0; current && depth < 8; depth++, current = current.parentElement) {
      domCandidates.push(
        current.__vue__,
        current.__vueParentComponent?.proxy
      );
    }
    domCandidates.push(
      root?.__vue__,
      input?.__vue__,
      root?.__vueParentComponent?.proxy,
      input?.__vueParentComponent?.proxy
    );

    const directCandidates = [...new Set(domCandidates.filter(Boolean))];

    const looksLikeTreeselect = vm => !!vm && (
      vm.$options?.name === "vue-treeselect" ||
      vm.$options?._componentTag === "treeselect" ||
      (
        vm.trigger && "searchQuery" in vm.trigger &&
        vm.menu && "current" in vm.menu &&
        vm.forest?.nodeMap &&
        typeof vm.select === "function"
      ) ||
      vm.$el?.classList?.contains("vue-treeselect")
    );

    const belongsToTarget = vm => {
      const element = vm?.$el;
      if (!element || !root) return true;
      return element === root ||
        element.contains?.(input) ||
        root.contains?.(element);
    };

    for (const vm of directCandidates) {
      if (looksLikeTreeselect(vm) && belongsToTarget(vm)) return vm;
    }

    const visited = new Set();
    const queue = [...directCandidates];
    while (queue.length) {
      const vm = queue.shift();
      if (!vm || visited.has(vm)) continue;
      visited.add(vm);

      if (looksLikeTreeselect(vm) && belongsToTarget(vm)) return vm;

      if (Array.isArray(vm.$children)) queue.push(...vm.$children);
      if (vm.$parent) queue.push(vm.$parent);
      if (visited.size > 240) break;
    }

    return null;
  }

  function getHazardSelectContext(dialog) {
    const item = getDialogHazardItem(dialog);
    if (!item) throw new Error("找不到“危害因素”字段");

    const treeselect = item.querySelector(".vue-treeselect");
    if (treeselect) {
      const input = treeselect.querySelector("input.vue-treeselect__input:not([readonly])");
      if (!input) throw new Error("找不到 Vue Treeselect 危害因素搜索输入框");
      const trigger = treeselect.querySelector(".vue-treeselect__control") ||
        treeselect.querySelector(".vue-treeselect__value-container") || treeselect;
      return {
        type: "treeselect",
        item,
        select: treeselect,
        trigger,
        input,
        vueInstance: findVueTreeselectInstance(treeselect, input)
      };
    }

    const select = item.querySelector(".el-select") || item.querySelector(".el-input") || item;
    const candidates = [
      ...item.querySelectorAll("input.el-select__input:not([readonly]), input[type='text']:not([readonly])")
    ];
    const input = candidates.find(isVisibleElement) || candidates[0];
    if (!input) throw new Error("找不到危害因素搜索输入框");
    return { type: "element-select", item, select, trigger: select, input, vueInstance: null };
  }

  function setNativeInputValue(input, value, inputType = "insertText") {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    if (setter) setter.call(input, String(value));
    else input.value = String(value);

    let inputEvent;
    try {
      inputEvent = new InputEvent("input", {
        bubbles: true,
        cancelable: false,
        composed: true,
        data: String(value),
        inputType
      });
    } catch (_) {
      inputEvent = new Event("input", { bubbles: true, composed: true });
    }
    input.dispatchEvent(inputEvent);
  }

  function dispatchFocusSequence(input) {
    input.focus({ preventScroll: true });
    input.dispatchEvent(new FocusEvent("focus", { bubbles: false, composed: true }));
    input.dispatchEvent(new FocusEvent("focusin", { bubbles: true, composed: true }));
  }

  function createKeyboardEvent(type, key, keyCode) {
    const options = {
      key,
      code: key === "ArrowDown" ? "ArrowDown" : key === "ArrowUp" ? "ArrowUp" : key === "Enter" ? "Enter" : key,
      keyCode,
      which: keyCode,
      charCode: type === "keypress" ? keyCode : 0,
      bubbles: true,
      cancelable: true,
      composed: true,
      repeat: false,
      location: 0
    };
    const event = new KeyboardEvent(type, options);

    // Chromium 会把旧版 keyCode/which 固定成 0，而 Vue 2 的按键修饰符
    // 以及部分旧版 Treeselect 会读取这些字段，因此显式补齐。
    for (const property of ["keyCode", "which", "charCode"]) {
      try {
        Object.defineProperty(event, property, {
          configurable: true,
          get: () => property === "charCode" && type !== "keypress" ? 0 : keyCode
        });
      } catch (_) {}
    }
    return event;
  }

  function dispatchKey(input, key, keyCode) {
    if (!input) return;
    input.focus({ preventScroll: true });

    // 真实键盘事件会从 input 冒泡到 Treeselect 根节点。
    // 这里只向真实输入框派发，避免在多个节点重复触发导致菜单指针跳两次。
    input.dispatchEvent(createKeyboardEvent("keydown", key, keyCode));
    if (key === "Enter") {
      input.dispatchEvent(createKeyboardEvent("keypress", key, keyCode));
    }
    input.dispatchEvent(createKeyboardEvent("keyup", key, keyCode));
  }

  function getTreeselectSearchQuery(vm) {
    if (!vm) return "";
    if (vm.trigger && "searchQuery" in vm.trigger) return String(vm.trigger.searchQuery || "");
    if ("searchQuery" in vm) return String(vm.searchQuery || "");
    return "";
  }

  function setTreeselectSearchQuery(vm, value) {
    if (!vm) return false;
    const text = String(value ?? "");

    try {
      if (vm.trigger && "searchQuery" in vm.trigger) {
        vm.trigger.searchQuery = text;
        return true;
      }
      if ("searchQuery" in vm) {
        vm.searchQuery = text;
        return true;
      }
    } catch (_) {}

    return false;
  }

  async function nextVueTick(vm) {
    if (!vm || typeof vm.$nextTick !== "function") return;
    try {
      await new Promise(resolve => vm.$nextTick(resolve));
    } catch (_) {}
  }


  function getTreeselectSearchState(context, wantedValue = "") {
    const wantedKey = strictKey(wantedValue);
    const inputValue = cleanText(context?.input?.value || "");
    const searchQuery = cleanText(getTreeselectSearchQuery(context?.vueInstance));
    const sizerValue = cleanText(
      context?.select?.querySelector(".vue-treeselect__sizer")?.textContent || ""
    );
    const menu = context?.select?.querySelector(".vue-treeselect__menu-container");
    const optionCount = menu?.querySelectorAll(
      ".vue-treeselect__option, .vue-treeselect__list-item"
    ).length || 0;
    const menuTextLength = cleanText(menu?.innerText || "").length;
    const isOpen = Boolean(
      context?.select?.classList?.contains("vue-treeselect--open") ||
      context?.vueInstance?.menu?.isOpen ||
      isVisibleElement(menu)
    );
    const synced = !wantedKey || [inputValue, searchQuery, sizerValue]
      .some(value => strictKey(value) === wantedKey);
    const resultReady = optionCount > 0;

    return {
      inputValue,
      searchQuery,
      sizerValue,
      isOpen,
      synced,
      resultReady,
      optionCount,
      signature: [
        strictKey(inputValue),
        strictKey(searchQuery),
        strictKey(sizerValue),
        isOpen ? "1" : "0",
        optionCount,
        menuTextLength,
        context?.select?.querySelectorAll(".vue-treeselect__multi-value-label").length || 0
      ].join("|")
    };
  }

  async function waitForTreeselectQuerySync(dialog, wantedValue, timeout = 1800) {
    const wantedKey = strictKey(wantedValue);
    return await waitUntil(() => {
      const fresh = getHazardSelectContext(dialog);
      if (fresh.type !== "treeselect") return false;
      const state = getTreeselectSearchState(fresh, wantedValue);
      if (wantedKey) return state.synced ? fresh : false;
      return !state.inputValue && !state.searchQuery && !state.sizerValue ? fresh : false;
    }, timeout, 40, `危害搜索词“${wantedValue || "空"}”同步`);
  }

  async function waitForTreeselectSearchSettled(dialog, name, updateStep) {
    const startedAt = Date.now();
    let previousSignature = "";
    let stableSince = startedAt;
    let lastState = null;

    updateStep?.(`步骤 2/3：智能等待搜索状态稳定\n${name}`);

    while (Date.now() - startedAt < AUTOFILL_TIMING.searchTimeout) {
      const fresh = getHazardSelectContext(dialog);
      if (fresh.type !== "treeselect") return fresh;

      const state = getTreeselectSearchState(fresh, name);
      lastState = state;

      if (state.signature !== previousSignature) {
        previousSignature = state.signature;
        stableSince = Date.now();
      }

      // 只确认搜索词已进入组件并且状态停止变化；不识别具体候选项。
      if (
        state.synced &&
        state.resultReady &&
        Date.now() - stableSince >= AUTOFILL_TIMING.searchStableMs
      ) {
        return fresh;
      }

      await sleep(40);
    }

    // 页面已同步搜索词，但菜单结构无法被通用规则识别时，超时后仍继续执行，避免再次卡死。
    if (lastState?.synced) {
      console.warn(`[危害补齐] “${name}”搜索状态未完全静止，按已同步状态继续执行`);
      return getHazardSelectContext(dialog);
    }

    throw new Error(`危害名称“${name}”没有同步进入搜索组件`);
  }

  function watchTreeselectActivity(root) {
    const state = {
      mutations: 0,
      lastActivityAt: Date.now(),
      stop() {}
    };

    if (!root || typeof MutationObserver !== "function") return state;

    const observer = new MutationObserver(() => {
      state.mutations++;
      state.lastActivityAt = Date.now();
    });

    observer.observe(root, {
      childList: true,
      subtree: true,
      attributes: true,
      characterData: true
    });

    state.stop = () => observer.disconnect();
    return state;
  }

  function hasTreeselectHighlight(context) {
    const current = context?.vueInstance?.menu?.current;
    if (current !== null && current !== undefined && current !== "") return true;

    return Boolean(context?.select?.querySelector(
      ".vue-treeselect__option--highlight, " +
      ".vue-treeselect__option--highlighted, " +
      ".vue-treeselect__option--focused, " +
      ".vue-treeselect__list-item--highlight, " +
      ".vue-treeselect__list-item--focused"
    ));
  }

  async function waitForArrowDownHandled(dialog, activity) {
    const startedAt = Date.now();

    while (Date.now() - startedAt < AUTOFILL_TIMING.arrowTimeout) {
      const fresh = getHazardSelectContext(dialog);
      if (fresh.type !== "treeselect") return fresh;

      const quietFor = Date.now() - activity.lastActivityAt;
      const highlighted = hasTreeselectHighlight(fresh);
      const elapsed = Date.now() - startedAt;

      if (
        quietFor >= AUTOFILL_TIMING.arrowStableMs &&
        (highlighted || activity.mutations > 0 || elapsed >= 220)
      ) {
        return fresh;
      }

      await sleep(35);
    }

    return getHazardSelectContext(dialog);
  }

  async function clearHazardSearchAndWait(dialog) {
    const fresh = getHazardSelectContext(dialog);

    if (fresh.type === "treeselect" && fresh.vueInstance) {
      await updateTreeselectSearchThroughVm(fresh, "");
      try {
        await waitForTreeselectQuerySync(dialog, "", AUTOFILL_TIMING.nextItemTimeout);
      } catch (_) {}
      return;
    }

    setNativeInputValue(fresh.input, "", "deleteContentBackward");
    fresh.input.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
    try {
      await waitUntil(
        () => cleanText(getHazardSelectContext(dialog).input.value) === "",
        AUTOFILL_TIMING.nextItemTimeout,
        40,
        "危害搜索框清空"
      );
    } catch (_) {}
  }

  async function waitForNextHazardReady(dialog, selectedName) {
    await waitUntil(
      () => isHazardAlreadySelected(dialog, selectedName),
      AUTOFILL_TIMING.selectionTimeout,
      40,
      `“${selectedName}”标签生成`
    );

    await clearHazardSearchAndWait(dialog);

    // 标签已生成、搜索词已清空即表示下一项可以开始，不再使用固定间隔。
    return true;
  }


  function getDialogStateSignature(dialog) {
    const hazards = getDialogSelectedHazards(dialog)
      .map(item => strictKey(item.canonical || item.raw))
      .filter(Boolean)
      .sort();

    return [
      strictKey(readDialogField(dialog, ["套餐编码"])),
      strictKey(readDialogField(dialog, ["套餐名称"])),
      strictKey(getDialogCurrentStage(dialog)),
      hazards.join("|")
    ].join("::");
  }

  async function waitForDialogSnapshotStable(
    dialog,
    stableMs = 500,
    timeout = 6000
  ) {
    const startedAt = Date.now();
    let lastSignature = "";
    let stableSince = 0;

    while (Date.now() - startedAt < timeout) {
      if (
        !dialog?.isConnected ||
        !isVisibleElement(dialog)
      ) {
        throw new Error("编辑弹窗在等待数据稳定时已关闭");
      }

      const signature = getDialogStateSignature(dialog);

      if (signature === lastSignature) {
        if (!stableSince) stableSince = Date.now();

        if (Date.now() - stableSince >= stableMs) {
          return signature;
        }
      } else {
        lastSignature = signature;
        stableSince = Date.now();
      }

      await sleep(70);
    }

    throw new Error("等待编辑弹窗数据稳定超时");
  }

  async function waitForDialogRequirementsStable(
    dialog,
    expectedHazards = [],
    expectedStage = "",
    stableMs = BATCH_RELIABILITY.beforeSubmitStableMs,
    timeout = 9000
  ) {
    const startedAt = Date.now();
    let lastSignature = "";
    let stableSince = 0;

    while (Date.now() - startedAt < timeout) {
      if (
        !dialog?.isConnected ||
        !isVisibleElement(dialog)
      ) {
        throw new Error("编辑弹窗在复核数据时已关闭");
      }

      const hazardsReady = expectedHazards.every(name =>
        isHazardAlreadySelected(dialog, name)
      );

      const stageReady =
        !expectedStage ||
        strictKey(getDialogCurrentStage(dialog)) ===
          strictKey(expectedStage);

      const signature = getDialogStateSignature(dialog);

      if (
        hazardsReady &&
        stageReady &&
        signature === lastSignature
      ) {
        if (!stableSince) stableSince = Date.now();

        if (Date.now() - stableSince >= stableMs) {
          return true;
        }
      } else {
        lastSignature = signature;
        stableSince =
          hazardsReady && stageReady ? Date.now() : 0;
      }

      await sleep(70);
    }

    const missing = expectedHazards.filter(name =>
      !isHazardAlreadySelected(dialog, name)
    );

    throw new Error(
      [
        "等待表单数据稳定超时",
        missing.length
          ? `仍未稳定选中：${missing.join("、")}`
          : "",
        expectedStage &&
        strictKey(getDialogCurrentStage(dialog)) !==
          strictKey(expectedStage)
          ? `岗位状态尚未稳定为“${expectedStage}”`
          : ""
      ].filter(Boolean).join("；")
    );
  }

  async function commitDialogStateBeforeSubmit(
    dialog,
    expectedHazards,
    expectedStage,
    updateStep,
    stableMs = BATCH_RELIABILITY.beforeSubmitStableMs
  ) {
    updateStep?.("正在等待页面内部数据稳定，暂不点击确定……");

    try {
      await clearHazardSearchAndWait(dialog);
    } catch (_) {}

    try {
      const hazardContext = getHazardSelectContext(dialog);
      hazardContext.input?.dispatchEvent(
        new Event("change", {
          bubbles: true,
          composed: true
        })
      );
      hazardContext.input?.blur?.();
      await nextVueTick(hazardContext.vueInstance);
    } catch (_) {}

    try {
      const stageContext =
        getDialogStageSelectContext(dialog);
      stageContext.input?.dispatchEvent(
        new Event("change", {
          bubbles: true,
          composed: true
        })
      );
      stageContext.input?.blur?.();
    } catch (_) {}

    await waitForDialogRequirementsStable(
      dialog,
      expectedHazards,
      expectedStage,
      stableMs,
      Math.max(10000, stableMs + 7000)
    );

    // 再留一个短缓冲，让 Vue 表单模型和保存参数完全同步。
    await sleep(BATCH_RELIABILITY.beforeSubmitTailMs);
  }


  // 取得 Vue Treeselect 自己的输入子组件。
  // 用户提供的页面中，该实例名称为 vue-treeselect--input，
  // 并公开 updateSearchQuery()、onInput()、onKeyDown()。
  function getTreeselectInputVm(context) {
    const rootVm = context?.vueInstance;
    const candidates = [
      context?.input?.parentElement?.__vue__,
      context?.input?.closest?.(".vue-treeselect__input-container")?.__vue__,
      rootVm?.getInput?.(),
      rootVm?.$refs?.control?.$refs?.["value-container"]?.$refs?.input,
      context?.input?.__vue__
    ].filter(Boolean);

    return [...new Set(candidates)].find(vm =>
      typeof vm.updateSearchQuery === "function" ||
      typeof vm.onInput === "function" ||
      typeof vm.onKeyDown === "function"
    ) || null;
  }




  async function updateTreeselectSearchThroughVm(context, value) {
    const rootVm = context.vueInstance;
    const inputVm = getTreeselectInputVm(context);
    const text = String(value ?? "");

    if (!rootVm || !inputVm) return false;

    try {
      rootVm.openMenu?.();
      rootVm.focusInput?.();
    } catch (_) {}

    try {
      if ("value" in inputVm) inputVm.value = text;
      if (typeof inputVm.updateSearchQuery === "function") {
        inputVm.updateSearchQuery(text);
      } else if (typeof inputVm.onInput === "function") {
        setNativeInputValue(context.input, text, text ? "insertText" : "deleteContentBackward");
        inputVm.onInput({ target: context.input, currentTarget: context.input });
      } else {
        setTreeselectSearchQuery(rootVm, text);
      }
    } catch (_) {
      setTreeselectSearchQuery(rootVm, text);
    }

    // 同步可视输入框。这里不使用固定 sleep，后续由状态判定函数确认同步完成。
    setNativeInputValue(context.input, text, text ? "insertText" : "deleteContentBackward");
    try { inputVm.$forceUpdate?.(); } catch (_) {}
    try { rootVm.$forceUpdate?.(); } catch (_) {}

    await nextVueTick(inputVm);
    await nextVueTick(rootVm);
    return true;
  }







  function getTreeselectMenu(context) {
    return (
      context?.select?.querySelector(
        ".vue-treeselect__menu-container"
      ) ||
      context?.select?.querySelector(
        ".vue-treeselect__menu"
      )
    );
  }

  function isSelectableTreeselectOption(option) {
    if (!option || !isVisibleElement(option)) return false;

    if (
      option.classList.contains(
        "vue-treeselect__option--disabled"
      ) ||
      option.getAttribute("aria-disabled") === "true"
    ) {
      return false;
    }

    const text = getOptionText(option);
    if (!text) return false;

    // 大分类本身通常只有展开箭头，不是可选危害。
    const isParent =
      option.classList.contains(
        "vue-treeselect__option--parent-node"
      ) ||
      option.classList.contains(
        "vue-treeselect__option--parent"
      );

    const explicitlySelectable =
      option.classList.contains(
        "vue-treeselect__option--selectable"
      ) ||
      Boolean(
        option.querySelector(
          ".vue-treeselect__checkbox-container, " +
          ".vue-treeselect__checkbox"
        )
      );

    return !isParent || explicitlySelectable;
  }

  function getVisibleTreeselectOptions(context) {
    const menu = getTreeselectMenu(context);
    if (!menu) return [];

    const options = [
      ...menu.querySelectorAll(
        ".vue-treeselect__option"
      )
    ]
      .filter(isSelectableTreeselectOption);

    return [...new Set(options)];
  }

  function getTreeselectCurrentNodeLabel(context) {
    const vm = context?.vueInstance;
    const current = vm?.menu?.current;

    if (
      current &&
      typeof current === "object"
    ) {
      return cleanText(
        current.label ||
        current.raw?.label ||
        current.raw?.name ||
        ""
      );
    }

    if (
      current !== null &&
      current !== undefined &&
      current !== ""
    ) {
      const node =
        vm?.forest?.nodeMap?.[current];

      if (node) {
        return cleanText(
          node.label ||
          node.raw?.label ||
          node.raw?.name ||
          ""
        );
      }
    }

    return "";
  }

  function getHighlightedTreeselectOption(context) {
    const menu = getTreeselectMenu(context);
    if (!menu) return null;

    return menu.querySelector(
      ".vue-treeselect__option--highlight, " +
      ".vue-treeselect__option--highlighted, " +
      ".vue-treeselect__option--focused, " +
      ".vue-treeselect__list-item--highlight " +
        ".vue-treeselect__option, " +
      ".vue-treeselect__list-item--focused " +
        ".vue-treeselect__option, " +
      ".vue-treeselect__option[aria-selected='true']"
    );
  }

  function getHighlightedTreeselectLabel(context) {
    return (
      getTreeselectCurrentNodeLabel(context) ||
      getOptionText(
        getHighlightedTreeselectOption(context)
      )
    );
  }

  function inspectTreeselectCandidates(context, name) {
    const wantedKey = strictKey(name);

    const candidates =
      getVisibleTreeselectOptions(context)
        .map(option => ({
          option,
          text: getOptionText(option)
        }))
        .filter(item => item.text);

    const exactCandidates =
      candidates.filter(item =>
        strictKey(item.text) === wantedKey
      );

    const compatibleCandidates =
      candidates.filter(item =>
        matchHazards(name, item.text).matched
      );

    return {
      candidates,
      exactCandidates,
      compatibleCandidates
    };
  }

  async function moveTreeselectHighlightToTarget(
    dialog,
    name,
    updateStep
  ) {
    let fresh = getHazardSelectContext(dialog);
    const inspection =
      inspectTreeselectCandidates(fresh, name);

    const targetCandidates =
      inspection.exactCandidates.length
        ? inspection.exactCandidates
        : inspection.compatibleCandidates;

    if (targetCandidates.length !== 1) {
      if (
        inspection.candidates.length === 1 &&
        targetCandidates.length === 0
      ) {
        throw new Error(
          `搜索结果只有“${inspection.candidates[0].text}”，` +
          `与目标“${name}”不一致`
        );
      }

      if (inspection.candidates.length > 1) {
        const preview = inspection.candidates
          .slice(0, 6)
          .map(item => item.text)
          .join("、");

        throw new Error(
          targetCandidates.length > 1
            ? `搜索结果中存在多个同名候选“${name}”，无法安全选择`
            : `搜索结果中没有完全一致的“${name}”；当前候选：${preview}`
        );
      }

      // 个别页面版本可能无法读取候选 DOM。
      // 此时保留原来的键盘兼容路径，但只允许旧流程尝试一次。
      return {
        context: fresh,
        mode: "legacy-fallback",
        moves: 1
      };
    }

    const maximumMoves = Math.min(
      AUTOFILL_TIMING.exactCandidateMaxMoves,
      Math.max(
        inspection.candidates.length + 3,
        4
      )
    );

    for (
      let moveIndex = 1;
      moveIndex <= maximumMoves;
      moveIndex++
    ) {
      fresh = getHazardSelectContext(dialog);
      let input = fresh.input;

      try {
        input.focus({ preventScroll: true });
      } catch (_) {
        input.focus();
      }

      const activity =
        watchTreeselectActivity(fresh.select);

      updateStep?.(
        `步骤 3/3：定位精确候选 ${moveIndex}/${maximumMoves}\n` +
        `${name}`
      );

      dispatchKey(input, "ArrowDown", 40);

      try {
        fresh = await waitForArrowDownHandled(
          dialog,
          activity
        );
      } finally {
        activity.stop();
      }

      const highlighted =
        getHighlightedTreeselectLabel(fresh);

      console.log(
        `[危害补齐-精确定位] ${name}：第 ${moveIndex} 次 ↓`,
        {
          highlighted,
          candidates:
            inspection.candidates.map(
              item => item.text
            )
        }
      );

      if (
        strictKey(highlighted) === strictKey(name) ||
        matchHazards(name, highlighted).matched
      ) {
        return {
          context: fresh,
          mode: "exact-keyboard",
          moves: moveIndex,
          highlighted
        };
      }
    }

    throw new Error(
      `已逐项移动 ${maximumMoves} 次，仍未定位到精确候选“${name}”`
    );
  }


  async function pressRealTreeselectEnter(
    dialog,
    context,
    name,
    updateStep
  ) {
    let fresh =
      await waitForTreeselectSearchSettled(
        dialog,
        name,
        updateStep
      );

    if (fresh.type !== "treeselect") {
      return false;
    }

    let input = fresh.input;
    try {
      input.scrollIntoView({
        block: "nearest",
        inline: "nearest"
      });
    } catch (_) {}

    try {
      input.focus({ preventScroll: true });
    } catch (_) {
      input.focus();
    }

    const location =
      await moveTreeselectHighlightToTarget(
        dialog,
        name,
        updateStep
      );

    fresh = location.context;
    input = fresh.input;

    // 候选 DOM 无法读取时，兼容旧页面：仅执行一次 ↓。
    if (location.mode === "legacy-fallback") {
      const activity =
        watchTreeselectActivity(fresh.select);

      updateStep?.(
        `步骤 3/3：候选结构不可读，兼容按一次 ↓\n${name}`
      );
      dispatchKey(input, "ArrowDown", 40);

      try {
        fresh = await waitForArrowDownHandled(
          dialog,
          activity
        );
      } finally {
        activity.stop();
      }

      input = fresh.input;
    }

    try {
      input.focus({ preventScroll: true });
    } catch (_) {
      input.focus();
    }

    updateStep?.(
      location.mode === "exact-keyboard"
        ? `步骤 3/3：已定位“${location.highlighted}”，按 Enter`
        : `步骤 3/3：按 Enter\n${name}`
    );

    dispatchKey(input, "Enter", 13);

    console.log(
      `[危害补齐-精确↓Enter] ${name}：已派发 Enter`,
      {
        mode: location.mode,
        moves: location.moves,
        highlighted: location.highlighted || "",
        inputValue: input.value,
        searchQuery:
          getTreeselectSearchQuery(
            fresh.vueInstance
          ),
        inputConnected: input.isConnected
      }
    );

    const selected =
      await waitForHazardSelected(
        dialog,
        name,
        AUTOFILL_TIMING.selectionTimeout
      );

    if (selected) {
      console.log(
        `[危害补齐-精确↓Enter] ${name}：选中成功`
      );
      return true;
    }

    console.warn(
      `[危害补齐-精确↓Enter] ${name}：` +
      "已按回车，但目标标签没有生成"
    );
    return false;
  }

  async function selectTreeselectByOwnEnterHandler(dialog, context, name, updateStep) {
    try {
      return await pressRealTreeselectEnter(dialog, context, name, updateStep);
    } catch (error) {
      console.warn(`[危害补齐] “${name}”执行 ↓ + Enter 失败：`, error);
      return false;
    }
  }


  /* ===== 直选快速通道（v4.2.21）=============================================
     组件源码里「按 Enter」分支的最后一步就是 select(node)，
     所以这里直接调同一个方法 —— 与"精确高亮后按 Enter"是**同一条内部路径**，
     但省掉了 waitForTreeselectSearchSettled + 逐项 ↓ 的多次等待。

     前提全部读自组件自身状态（visibleOptionIds / getNode），不依赖 DOM 高亮：
       · 只认**叶子节点**（681/688）⇒ 绝不把"整类"当成危害选中；
       · 要求严格名称匹配且**全树唯一**（真实数据 686/688 个标签唯一）⇒ 不猜、不近似；
       · 任一前提不成立（拿不到实例 / select 不存在 / 候选不唯一 / 组件报错）
         ⇒ 返回 "fallback"，交回上面的原键盘流程，行为与旧版逐字一致。
     调用过组件选择后**不再重试**：多选组件重复选中同一个节点会把标签取消掉。
     ======================================================================== */
  // 组件实例缓存：取实例需要 DOM 查询 + 向上遍历祖先（最多 240 层），
  // 而免搜索定位是按 40ms 轮询的，重复查找纯属浪费。
  // 缓存挂在弹窗元素上，弹窗一重建缓存自然失效；实例被销毁时 $el 也会脱离文档。
  function getHazardTreeselectVm(dialog) {
    const cached = dialog && dialog.__dimeHazardVm;

    if (
      cached &&
      cached.$el &&
      cached.$el.isConnected &&
      typeof cached.select === "function" &&
      cached.forest?.nodeMap
    ) {
      return cached;
    }

    const vm = getHazardSelectContext(dialog).vueInstance || null;

    if (dialog && vm) {
      try { dialog.__dimeHazardVm = vm; } catch (_) {}
    }

    return vm;
  }

  function readTreeselectVmCandidates(dialog, name) {
    const vm = getHazardTreeselectVm(dialog);

    if (
      !vm ||
      typeof vm.select !== "function" ||
      typeof vm.getNode !== "function" ||
      !Array.isArray(vm.visibleOptionIds)
    ) {
      return null;
    }

    const items = [];

    vm.visibleOptionIds.forEach(id => {
      let node = null;
      try { node = vm.getNode(id); } catch (_) { node = null; }
      if (!node || node.isDisabled) return;

      const text = cleanText(
        node.label ||
        node.raw?.label ||
        node.raw?.name ||
        ""
      );
      if (!text) return;

      items.push({
        node,
        text,
        isLeaf: !node.children || node.children.length === 0
      });
    });

    const wantedKey = strictKey(name);

    return {
      vm,
      items,
      exact: items.filter(item =>
        item.isLeaf && strictKey(item.text) === wantedKey
      ),
      compatible: items.filter(item =>
        item.isLeaf && matchHazards(name, item.text).matched
      )
    };
  }


  /* 免搜索直选：不输入任何搜索词，直接在组件自己的候选里找"唯一的叶子精确匹配"并选中。
     依据（实测）：未输入搜索词时组件候选就是全量 —— 真实危害树 688 个节点全部可读，
     而"合成键盘输入搜索词 + 等 Vue 重算过滤结果"是整条补齐流程里最慢的一段。
     返回值：true = 已选中；"fallback" = 没拿到唯一候选（没动过组件，可安全走搜索流程）；
             false = 已经调用过组件 select 但没确认成功（绝不能再试一次）。 */
  async function selectTreeselectDirectly(dialog, name, updateStep) {
    try {
      if (localStorage.getItem("dimeFastHazardSelect") === "off") return "fallback";
    } catch (_) {}

    if (!strictKey(name)) return "fallback";

    let snapshot = null;

    try {
      snapshot = await waitUntil(
        () => {
          const current = readTreeselectVmCandidates(dialog, name);
          if (!current) return null;
          const list = current.exact.length ? current.exact : current.compatible;
          // 0 个（组件还没就绪 / 不在全量候选里）或重名 → 交给"输入搜索词"的流程去试
          if (list.length !== 1) return null;
          return current;
        },
        1200,
        40,
        `“${name}”候选就绪（免搜索）`
      );
    } catch (_) {
      return "fallback";
    }

    const targets = snapshot.exact.length ? snapshot.exact : snapshot.compatible;

    updateStep?.(`步骤 2/3：免搜索直接命中\n${targets[0].text}`);

    try {
      snapshot.vm.select(targets[0].node);
    } catch (error) {
      console.warn(
        `[危害补齐-免搜索] ${name}：调用组件 select 失败，回落搜索流程：`,
        error
      );
      return "fallback";
    }

    if (
      await waitForHazardSelected(
        dialog,
        name,
        AUTOFILL_TIMING.selectionTimeout
      )
    ) {
      console.log(`[危害补齐-免搜索] ${name}：一步选中成功`);
      return true;
    }

    console.warn(
      `[危害补齐-免搜索] ${name}：已调用组件 select，但未确认标签生成`
    );
    return false;
  }


  async function selectTreeselectThroughVm(dialog, name, updateStep) {
    // 现场开关：控制台执行 localStorage.setItem("dimeFastHazardSelect","off") 后刷新，
    // 即可整体退回旧的 ↓ + Enter 流程（用于对比速度或应急）。
    try {
      if (localStorage.getItem("dimeFastHazardSelect") === "off") {
        return "fallback";
      }
    } catch (_) {}

    const wantedKey = strictKey(name);
    if (!wantedKey) return "fallback";

    let snapshot = null;

    try {
      await waitUntil(
        () => {
          const current = readTreeselectVmCandidates(dialog, name);
          if (!current) return false;
          if (!current.exact.length && !current.compatible.length) return false;

          snapshot = current;
          return true;
        },
        AUTOFILL_TIMING.searchTimeout,
        40,
        `“${name}”组件候选就绪`
      );
    } catch (_) {
      console.log(`[危害补齐-直选] ${name}：组件候选未就绪，回落键盘流程`);
      return "fallback";
    }

    const targets = snapshot.exact.length
      ? snapshot.exact
      : snapshot.compatible;

    if (targets.length !== 1) {
      console.log(
        `[危害补齐-直选] ${name}：精确候选 ${targets.length} 个，回落键盘流程`
      );
      return "fallback";
    }

    updateStep?.(
      `步骤 3/3：直接选中唯一精确候选\n${targets[0].text}`
    );

    try {
      snapshot.vm.select(targets[0].node);
    } catch (error) {
      console.warn(
        `[危害补齐-直选] ${name}：调用组件 select 失败，回落键盘流程：`,
        error
      );
      return "fallback";
    }

    if (
      await waitForHazardSelected(
        dialog,
        name,
        AUTOFILL_TIMING.selectionTimeout
      )
    ) {
      console.log(`[危害补齐-直选] ${name}：一步选中成功`);
      return true;
    }

    console.warn(
      `[危害补齐-直选] ${name}：已调用组件 select，但未确认标签生成`
    );
    return false;
  }


  async function activateHazardSearch(context) {
    const { type, select, trigger, input, vueInstance } = context;
    select.scrollIntoView({ block: "center", inline: "nearest" });

    clickElement(trigger);
    clickElement(input);
    dispatchFocusSequence(input);

    if (type === "treeselect" && vueInstance) {
      try {
        if (typeof vueInstance.openMenu === "function") vueInstance.openMenu();
        else if (vueInstance.menu && !vueInstance.menu.isOpen && typeof vueInstance.toggleMenu === "function") {
          vueInstance.toggleMenu();
        }
      } catch (_) {}
      await nextVueTick(vueInstance);
    }

    try {
      await waitUntil(
        () => document.activeElement === input || input.matches(":focus"),
        900,
        30,
        "危害搜索框获得焦点"
      );
    } catch (_) {}
  }


  async function insertSearchText(context, value, dialog) {
    const { type, input, vueInstance } = context;
    const wanted = String(value);
    dispatchFocusSequence(input);
    input.select?.();

    if (type === "treeselect" && vueInstance) {
      await updateTreeselectSearchThroughVm(context, "");
      try { await waitForTreeselectQuerySync(dialog, "", 1400); } catch (_) {}

      const fresh = getHazardSelectContext(dialog);
      await updateTreeselectSearchThroughVm(fresh, wanted);
      await waitForTreeselectQuerySync(dialog, wanted, 2200);

      const latest = getHazardSelectContext(dialog);
      try { latest.input.focus({ preventScroll: true }); } catch (_) { latest.input.focus(); }
      return;
    }

    setNativeInputValue(input, "", "deleteContentBackward");
    input.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
    await waitUntil(() => cleanText(input.value) === "", 1200, 40, "搜索框清空");

    setNativeInputValue(input, wanted, "insertText");
    input.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
    try {
      input.dispatchEvent(new CompositionEvent("compositionend", {
        bubbles: true,
        composed: true,
        data: wanted
      }));
    } catch (_) {}

    await waitUntil(
      () => cleanText(input.value) === cleanText(wanted),
      1800,
      40,
      `搜索词“${wanted}”写入`
    );
    try { input.focus({ preventScroll: true }); } catch (_) { input.focus(); }
  }



  function getControlledDropdown(input, select) {
    const controls = [input, select, ...select.querySelectorAll("[aria-controls],[aria-owns]")];
    for (const element of controls) {
      for (const attribute of ["aria-controls", "aria-owns"]) {
        const ids = String(element.getAttribute?.(attribute) || "").split(/\s+/).filter(Boolean);
        for (const id of ids) {
          const controlled = document.getElementById(id);
          const popup = controlled?.closest(
            ".el-select-dropdown, .el-popper, .vue-treeselect__menu-container"
          ) || controlled;
          if (popup && isVisibleElement(popup)) return popup;
        }
      }
    }
    return null;
  }

  function getVisibleSelectDropdown(context) {
    const { select, input } = context;
    const controlled = getControlledDropdown(input, select);
    if (controlled) return controlled;

    const candidates = [...document.querySelectorAll(".el-select-dropdown, .el-popper")]
      .filter(isVisibleElement)
      .filter(popup => popup.querySelector(".el-select-dropdown__item"));

    return candidates.sort((a, b) => {
      const zDiff = getElementZIndex(b) - getElementZIndex(a);
      return zDiff || getElementDistance(a, select) - getElementDistance(b, select);
    })[0] || null;
  }


  function getSelectableOptions(dropdown) {
    if (!dropdown) return [];
    return [...dropdown.querySelectorAll(".el-select-dropdown__item")]
      .filter(isVisibleElement)
      .filter(option =>
        !option.classList.contains("is-disabled") &&
        option.getAttribute("aria-disabled") !== "true"
      );
  }


  function getOptionText(option) {
    return cleanText(
      option.querySelector?.(".vue-treeselect__label")?.innerText ||
      option.querySelector?.(".vue-treeselect__option-label")?.innerText ||
      option.innerText || option.textContent
    );
  }

  function getMouseCoordinates(element) {
    const rect = element.getBoundingClientRect?.();
    return {
      clientX: rect ? rect.left + Math.min(Math.max(rect.width / 2, 1), Math.max(rect.width - 1, 1)) : 1,
      clientY: rect ? rect.top + Math.min(Math.max(rect.height / 2, 1), Math.max(rect.height - 1, 1)) : 1
    };
  }

  function dispatchMouseEvent(element, type, options = {}) {
    if (!element) return false;
    const coordinates = getMouseCoordinates(element);
    const eventOptions = {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: window,
      button: 0,
      buttons: type === "mousedown" || type === "mousemove" ? 1 : 0,
      ...coordinates,
      ...options
    };
    return element.dispatchEvent(new MouseEvent(type, eventOptions));
  }


  function clickElement(element) {
    if (!element) return;
    element.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    dispatchMouseEvent(element, "mouseenter");
    dispatchMouseEvent(element, "mouseover");
    dispatchMouseEvent(element, "mousedown");
    dispatchMouseEvent(element, "mouseup");
    dispatchMouseEvent(element, "click");
  }


  async function waitForHazardSelected(dialog, name, timeout = 850) {
    try {
      await waitUntil(
        () => isHazardAlreadySelected(dialog, name),
        timeout, 40, `“${name}”选中`
      );
      return true;
    } catch (_) {
      return false;
    }
  }


















  function clickHazardOption(option) {
    clickElement(option);
    try { option.click?.(); } catch (_) {}
  }


  async function openDropdownAfterTyping(context, name) {
    let dropdown = getVisibleSelectDropdown(context);
    if (dropdown) return dropdown;

    clickElement(context.trigger);
    clickElement(context.input);
    dispatchFocusSequence(context.input);

    return await waitUntil(
      () => getVisibleSelectDropdown(context),
      4500,
      60,
      `“${name}”搜索下拉出现`
    );
  }


  async function selectOneHazard(dialog, name, updateStep) {
    const originalName =
      cleanText(name);

    const searchName =
      getAutofillHazardName(
        originalName
      );

    if (!searchName) {
      throw new Error(
        "危害名称为空，无法执行自动补齐"
      );
    }

    if (
      isHazardAlreadySelected(
        dialog,
        searchName
      )
    ) {
      return {
        status: "skipped",
        name: searchName
      };
    }

    const context =
      getHazardSelectContext(dialog);

    // 这段文案只出现在"真的需要输入搜索词"的兜底路径上（免搜索命中时另有提示）。
    const searchStepText =
      originalName &&
      strictKey(originalName) !==
        strictKey(searchName)
        ? (
            "步骤 1/3：按映射后的标准名称搜索\n" +
            `${originalName} → ${searchName}`
          )
        : (
            "步骤 1/3：输入危害并触发搜索\n" +
            searchName
          );

    let selected = false;

    if (context.type === "treeselect") {
      // ① 免搜索直选（v4.2.24 新增）：危害树全量在本地，绝大多数情况根本不需要搜索词，
      //    而"合成键盘输入搜索词 + 等 Vue 重算过滤结果"是整条流程里最慢的一段。
      const direct = await selectTreeselectDirectly(
        dialog,
        searchName,
        updateStep
      );

      if (direct === true) {
        selected = true;
      } else if (direct === "fallback") {
        // 免搜索没拿到唯一候选（没有动过组件），才走需要搜索词的流程。
        updateStep?.(searchStepText);

        await activateHazardSearch(context);

        // 所有实际输入统一使用映射后的标准危害名称。
        await insertSearchText(
          context,
          searchName,
          dialog
        );

        // ② 输入搜索词后再直选一次（原有快路径，保留）：
        //    直接调用组件自身的选择方法（与按 Enter 同一条内部路径），
        //    拿到"唯一精确候选"就一步选中，省掉逐项 ↓。
        const fast = await selectTreeselectThroughVm(
          dialog,
          searchName,
          updateStep
        );

        if (fast === true) {
          selected = true;
        } else if (fast === "fallback") {
          // ③ 精确键盘流程（保持原样）：
          //    读取当前候选名称 → 用 ↓ 逐项移动到完全一致的候选 → Enter。
          selected = await selectTreeselectByOwnEnterHandler(
            dialog,
            context,
            searchName,
            updateStep
          );
        } else {
          // 已经调用过组件选择，绝不再试一次（重复选中会把标签取消）。
          selected = false;
        }
      } else {
        // 免搜索时已经调用过组件 select 但没确认标签生成 —— 绝不再试一次。
        selected = false;
      }
    } else {
      updateStep?.(searchStepText);

      await activateHazardSearch(context);

      // 所有实际输入统一使用映射后的标准危害名称。
      await insertSearchText(
        context,
        searchName,
        dialog
      );

      const dropdown = await openDropdownAfterTyping(context, searchName);
      await waitUntil(
        () => getSelectableOptions(dropdown).length,
        4500,
        60,
        `“${searchName}”搜索结果出现`
      );

      const matchedOption = getSelectableOptions(dropdown).find(option =>
        matchHazards(searchName, getOptionText(option)).matched
      );

      if (!matchedOption) {
        setNativeInputValue(context.input, "", "deleteContentBackward");
        throw new Error(`搜索结果中没有找到“${searchName}”`);
      }

      updateStep?.(`正在点击搜索结果\n${searchName}`);
      clickHazardOption(matchedOption);
      selected = await waitForHazardSelected(
        dialog,
        searchName,
        AUTOFILL_TIMING.selectionTimeout
      );
    }

    if (!selected) {
      throw new Error(
        `已执行精确候选定位并选择，但未确认“${searchName}”被选中`
      );
    }

    // 标签生成和搜索框清空后，再确认该标签持续稳定存在，
    // 避免界面已显示但 Vue 表单模型尚未完成同步。
    await waitForNextHazardReady(dialog, searchName);
    await waitForDialogRequirementsStable(
      dialog,
      [searchName],
      "",
      BATCH_RELIABILITY.selectionStableMs,
      6500
    );

    return { status: "selected", name: searchName };
  }

  function getDialogStageSelectContext(dialog) {
    const item = findDialogFormItem(dialog, ["在岗状态"]);
    if (!item) {
      throw new Error("找不到“在岗状态”字段");
    }

    const select =
      item.querySelector(".el-select") ||
      item.querySelector(".el-input") ||
      item;

    const input =
      item.querySelector("input:not([type='hidden'])") ||
      select.querySelector?.("input");

    return { item, select, input };
  }

  async function selectDialogStage(dialog, targetStage) {
    const wanted = cleanText(targetStage);
    if (!wanted) {
      return { status: "unsupported", name: "" };
    }

    const current = getDialogCurrentStage(dialog);
    if (strictKey(current) === strictKey(wanted)) {
      return { status: "skipped", name: wanted };
    }

    if (cleanText(current)) {
      throw new Error(
        `当前在岗状态已是“${current}”，为避免覆盖未自动改为“${wanted}”`
      );
    }

    const context = getDialogStageSelectContext(dialog);
    const trigger =
      context.select.querySelector?.(".el-input") ||
      context.input ||
      context.select;

    clickElement(trigger);

    const dropdown = await waitUntil(
      () => getVisibleSelectDropdown(context),
      2800,
      50,
      "在岗状态下拉列表出现"
    );

    const options = getSelectableOptions(dropdown);
    const option = options.find(item =>
      strictKey(getOptionText(item)) === strictKey(wanted)
    );

    if (!option) {
      const available = options
        .map(getOptionText)
        .filter(Boolean)
        .join("、");

      throw new Error(
        `在岗状态下拉中找不到“${wanted}”` +
        `${available ? `；当前可选：${available}` : ""}`
      );
    }

    clickElement(option);

    try {
      await waitUntil(
        () =>
          strictKey(getDialogCurrentStage(dialog)) === strictKey(wanted),
        2200,
        50,
        `在岗状态“${wanted}”选中`
      );
    } catch (_) {
      try { option.click?.(); } catch (_) {}

      await waitUntil(
        () =>
          strictKey(getDialogCurrentStage(dialog)) === strictKey(wanted),
        2200,
        50,
        `在岗状态“${wanted}”二次选中`
      );
    }

    return { status: "selected", name: wanted };
  }


  async function executeDialogFillSequence(
    dialog,
    initial,
    options = {}
  ) {
    const {
      onProgress = () => {},
      useCombinedStability = false,
      sequenceMode = "hazard-first"
    } = options;

    const selected = [];
    const skipped = [];
    const failed = [];
    let stageResult = "";

    const totalTasks =
      initial.pending.length +
      (initial.stagePending ? 1 : 0);

    const hasCombinedChange = Boolean(
      initial.pending.length > 0 &&
      initial.stagePending
    );

    const useStageFirst = Boolean(
      hasCombinedChange &&
      sequenceMode === "stage-first"
    );

    let taskIndex = 0;

    const processStage = async () => {
      if (!initial.stagePending || failed.length) {
        return;
      }

      taskIndex++;

      onProgress({
        phase: useStageFirst
          ? "stage-first"
          : "stage",
        taskIndex,
        totalTasks,
        stage: initial.expectedStage,
        message:
          `正在选择在岗状态：${initial.expectedStage}`
      });

      try {
        const result = await selectDialogStage(
          dialog,
          initial.expectedStage
        );

        stageResult = result.status === "selected"
          ? `在岗状态：已选择“${initial.expectedStage}”`
          : `在岗状态：原本已是“${initial.expectedStage}”`;
      } catch (error) {
        failed.push(
          `在岗状态“${initial.expectedStage}”：` +
          `${error.message || error}`
        );
      }
    };

    const processHazards = async () => {
      if (failed.length) return;

      for (const hazard of initial.pending) {
        taskIndex++;

        const updateStep = message => {
          onProgress({
            phase: "hazard",
            taskIndex,
            totalTasks,
            hazard: hazard.canonical,
            message
          });
        };

        updateStep(`准备处理危害：${hazard.canonical}`);

        try {
          const result = await selectOneHazard(
            dialog,
            hazard.canonical,
            updateStep
          );

          if (result.status === "selected") {
            selected.push(hazard.canonical);
          } else {
            skipped.push(hazard.canonical);
          }
        } catch (error) {
          failed.push(
            `${hazard.canonical}：${error.message || error}`
          );

          try {
            await clearHazardSearchAndWait(dialog);
          } catch (_) {}
        }
      }
    };

    if (useStageFirst) {
      // 批量组合套餐：
      // 先处理岗位，让可能发生的表单重绘在危害选择之前完成。
      await processStage();

      if (
        useCombinedStability &&
        failed.length === 0
      ) {
        onProgress({
          phase: "stage-to-hazard",
          taskIndex,
          totalTasks,
          message:
            "岗位状态已完成，正在等待页面稳定后再补危害因素"
        });

        if (
          strictKey(getDialogCurrentStage(dialog)) !==
          strictKey(initial.expectedStage)
        ) {
          throw new Error(
            `岗位状态复核失败，目标为“${initial.expectedStage}”，` +
            `当前为“${getDialogCurrentStage(dialog) || "空"}”`
          );
        }

        // 不与危害选择并行，避免两个下拉组件争抢焦点和键盘事件。
        // 岗位值确认写入后，只等待下拉关闭的短缓冲。
        await sleep(
          BATCH_RELIABILITY.combinedStageToHazardDelayMs
        );
      }

      await processHazards();
    } else {
      // 手动一键补齐继续保持用户熟悉的顺序：
      // 先危害，再岗位。
      await processHazards();
      await processStage();
    }

    // 组合操作的真正“过程内核验”：
    // 危害完成后重新读取两类字段，确认岗位没有被危害组件更新清空，
    // 同时确认全部危害标签持续存在。
    if (
      hasCombinedChange &&
      useCombinedStability &&
      failed.length === 0
    ) {
      onProgress({
        phase: "combined-final-check",
        taskIndex,
        totalTasks,
        message:
          "正在同时复核岗位状态和全部危害因素"
      });

      await waitForDialogRequirementsStable(
        dialog,
        initial.pending.map(item => item.canonical),
        initial.expectedStage,
        BATCH_RELIABILITY.combinedFinalStableMs,
        9000
      );
    }

    return {
      selected,
      skipped,
      failed,
      stageResult,
      totalTasks,
      hasCombinedChange,
      sequenceMode: useStageFirst
        ? "stage-first"
        : "hazard-first",
      expectedHazards:
        initial.pending.map(item => item.canonical),
      expectedStage: initial.expectedStage
    };
  }


  /*
   * 单个弹窗内的"一键补齐"：数据层直写版本。
   *
   * 与批量版共用同一套写入逻辑，区别是这里不自动提交——
   * 仍然由使用者检查无误后自己点"确定"，保持单个操作的可控性。
   *
   * 返回 null 表示快速通道不适用（找不到组件、名称定位不了、
   * 弹窗与表单不是同一个套餐等），调用方会回落到界面模拟流程。
   */
  async function fillCurrentDialogMissingFast(
    dialog,
    initial
  ) {
    const vm = getFastPathVm();

    if (!vm || vm.openPackage !== true || !vm.packageForm) {
      return null;
    }

    const dialogCode = cleanText(
      readDialogField(dialog, ["套餐编码"])
    );

    if (
      strictKey(dialogCode) !==
      strictKey(vm.packageForm.packageCode)
    ) {
      return null;
    }

    const stageCode = initial.expectedStage
      ? getFastPathStageCode(initial.expectedStage)
      : "";

    if (initial.expectedStage && !stageCode) {
      return null;
    }

    const resolution = resolveFastPathHarmIds(
      vm,
      initial.pending.map(item => item.canonical || item.raw),
      vm.packageForm.dimeBaseharmList
    );

    if (resolution.unresolved.length || resolution.ambiguous.length) {
      return null;
    }

    const applied = await applyFastPathFill(vm, {
      harmIds: resolution.ids,
      stageCode
    });

    return {
      ...applied,
      pendingCount: initial.pending.length
    };
  }

  async function fillCurrentDialogMissing(dialog, panel) {
    if (panel.dataset.busy === "1") return;

    const initial = getDialogMissingContext(dialog);
    if (!initial.canRun) {
      renderAutoPanel(dialog, panel);
      return;
    }

    const button = panel.querySelector(".autofill-action");
    const status = panel.querySelector(".autofill-status");
    panel.dataset.busy = "1";
    button.disabled = true;
    setAutoPanelType(panel, "normal");

    if (fastPathEnabled) {
      button.textContent = "数据层直写中……";
      status.textContent =
        "正在直接写入页面表单模型（不模拟搜索与逐项点选）……";

      let applied = null;

      try {
        applied = await fillCurrentDialogMissingFast(
          dialog,
          initial
        );
      } catch (error) {
        applied = null;
      }

      if (applied) {
        const existedCount = Math.max(
          0,
          applied.pendingCount - applied.additions
        );

        setAutoPanelType(panel, "success");
        status.textContent = [
          `危害新增：${applied.additions} 项` +
            `${existedCount ? `；原本已存在：${existedCount} 项` : ""}`,
          applied.stageChanged
            ? `在岗状态：已设为“${initial.expectedStage}”`
            : initial.expectedStage
              ? `在岗状态：已是“${initial.expectedStage}”`
              : "",
          "已通过页面表单模型直接写入，弹窗内显示即为保存后的内容。",
          "请检查无误后手动点击“确定”。"
        ].filter(Boolean).join("\n");

        button.textContent = "补齐完成";
        button.disabled = true;
        panel.dataset.busy = "0";

        setTimeout(() => {
          if (
            panel.isConnected &&
            panel.dataset.busy !== "1"
          ) {
            renderAutoPanel(dialog, panel);
          }
        }, 2800);

        return;
      }

      // 快速通道不适用，回落到界面模拟流程，不打断使用者。
      button.textContent = "回落到界面模拟……";
    }

    const result = await executeDialogFillSequence(
      dialog,
      initial,
      {
        // 手动模式继续使用用户熟悉的“危害 → 在岗状态”。
        useCombinedStability: false,
        sequenceMode: "hazard-first",
        onProgress: progress => {
          button.textContent =
            `正在补齐 ${progress.taskIndex}/${progress.totalTasks}`;

          status.textContent = [
            `当前任务：${progress.taskIndex}/${progress.totalTasks}`,
            progress.phase === "stage"
              ? "手动顺序：危害已完成 → 现在处理在岗状态"
              : "手动顺序：先危害 → 后在岗状态",
            progress.message
          ].filter(Boolean).join("\n");
        }
      }
    );

    panel.dataset.busy = "0";

    if (result.failed.length) {
      setAutoPanelType(panel, "error");
      status.textContent = [
        `危害新增：${result.selected.length} 项` +
          `${result.skipped.length
            ? `；原本已存在：${result.skipped.length} 项`
            : ""}`,
        result.stageResult,
        `失败：${result.failed.length} 项`,
        ...result.failed,
        "请检查失败项；脚本不会自动点击“确定”。"
      ].filter(Boolean).join("\n");

      button.textContent = "重新识别剩余项目";
      button.disabled = false;
    } else {
      setAutoPanelType(panel, "success");
      status.textContent = [
        `危害新增：${result.selected.length} 项` +
          `${result.skipped.length
            ? `；原本已存在：${result.skipped.length} 项`
            : ""}`,
        result.stageResult,
        "执行顺序：危害因素 → 在岗状态。",
        "请检查无误后手动点击“确定”。"
      ].filter(Boolean).join("\n");

      button.textContent = "补齐完成";
      button.disabled = true;
    }

    setTimeout(() => {
      if (
        panel.isConnected &&
        panel.dataset.busy !== "1"
      ) {
        renderAutoPanel(dialog, panel);
      }
    }, result.failed.length ? 1500 : 2800);
  }

  function findPackageRowRecordByCode(code) {
    const wanted = strictKey(code);
    if (!wanted) return null;

    for (const table of findPackageTables()) {
      const codeIndex = table.headerInfo.codeIndex;
      if (codeIndex < 0) continue;

      for (let rowIndex = 0; rowIndex < table.rows.length; rowIndex++) {
        const row = table.rows[rowIndex];
        const cells = getDirectCells(row);
        const currentCode = cleanText(
          cells[codeIndex]?.innerText ||
          cells[codeIndex]?.textContent
        );

        if (strictKey(currentCode) === wanted) {
          return {
            tableRoot: table.tableRoot,
            headerInfo: table.headerInfo,
            row,
            rowIndex,
            code: currentCode
          };
        }
      }
    }

    return null;
  }

  function getRowCloneCandidates(record) {
    if (!record) return [];

    const rows = [record.row];
    const selectors = [
      ".el-table__fixed-right .el-table__body-wrapper tbody tr.el-table__row",
      ".el-table__fixed .el-table__body-wrapper tbody tr.el-table__row"
    ];

    for (const selector of selectors) {
      const cloneRows = [
        ...record.tableRoot.querySelectorAll(selector)
      ];
      const clone = cloneRows[record.rowIndex];
      if (clone) rows.push(clone);
    }

    return [...new Set(rows)].filter(Boolean);
  }

  function findRowEditControl(record) {
    const wantedTexts = new Set(["编辑", "修改"]);

    for (const row of getRowCloneCandidates(record)) {
      const candidates = [
        ...row.querySelectorAll(
          "button, a, [role='button'], .el-button, span"
        )
      ].filter(isVisibleElement);

      for (const element of candidates) {
        const text = cleanText(
          element.innerText || element.textContent
        );

        if (!wantedTexts.has(text)) continue;

        return (
          element.closest("button, a, [role='button'], .el-button") ||
          element
        );
      }
    }

    return null;
  }

  async function waitForNoVisibleEditDialog(timeout = 5000) {
    await waitUntil(
      () => findVisibleEditDialogs().length === 0,
      timeout,
      70,
      "上一编辑弹窗关闭"
    );
  }

  // 按套餐编码在列表里定位那一行。
  // 保存后页面会重新拉取列表，行元素可能正处于重建过程中；
  // 这里先立即找一次，找不到再短间隔轮询，避免"恰好撞上刷新"就中断整批处理。
  async function waitForPackageRowRecord(
    code,
    timeout = BATCH_RELIABILITY.rowLookupTimeoutMs
  ) {
    const startedAt = Date.now();

    for (;;) {
      const record = findPackageRowRecordByCode(code);
      if (record) return record;
      if (Date.now() - startedAt >= timeout) return null;
      await sleep(BATCH_RELIABILITY.rowLookupRetryMs);
    }
  }

  async function openEditDialogForBatch(candidate) {
    await waitForNoVisibleEditDialog(4500);

    const record = await waitForPackageRowRecord(candidate.code);
    if (!record) {
      throw new Error(
        `列表中找不到套餐编码 ${candidate.code}`
      );
    }

    const editControl = findRowEditControl(record);
    if (!editControl) {
      throw new Error(
        `套餐 ${candidate.code} 找不到“编辑/修改”按钮`
      );
    }

    /* v4.18：这是为了点「编辑」而做的前置定位，没人看过程；
       smooth 会边滚边点、每条白等几百毫秒，批量越多越亏。改瞬时。 */
    record.row.scrollIntoView({
      behavior: "instant",
      block: "center",
      inline: "nearest"
    });

    clickElement(editControl);

    const wantedCode = strictKey(candidate.code);

    const dialog = await waitUntil(
      () => {
        for (const current of findVisibleEditDialogs()) {
          const currentCode = strictKey(
            readDialogField(current, ["套餐编码"])
          );

          if (currentCode === wantedCode) {
            return current;
          }
        }

        return null;
      },
      7000,
      80,
      `套餐 ${candidate.code} 的编辑弹窗打开`
    );

    await waitUntil(
      () =>
        getDialogHazardItem(dialog) &&
        cleanText(readDialogField(dialog, ["套餐名称"])),
      4000,
      70,
      `套餐 ${candidate.code} 的编辑数据加载`
    );

    ensureAutoPanel(dialog);

    // 页面弹窗出现不代表标签和表单数据已经全部载入。
    // 先给渲染留一个很短的收尾缓冲，再由"内容签名连续稳定"来判定载入完成。
    // （原先这里"先固定睡 650ms、再等 500ms 稳定"，等于同一件事做了两遍。）
    await sleep(BATCH_RELIABILITY.dialogLoadDelayMs);
    await waitForDialogSnapshotStable(
      dialog,
      BATCH_RELIABILITY.snapshotStableMs,
      6000
    );

    return dialog;
  }

  function findDialogFooterButton(dialog, names) {
    const wanted = names.map(strictKey);
    const scopes = [
      dialog.querySelector(".el-dialog__footer"),
      dialog.closest(".el-dialog__wrapper")
        ?.querySelector(".el-dialog__footer"),
      dialog
    ].filter(Boolean);

    for (const scope of scopes) {
      const buttons = [
        ...scope.querySelectorAll(
          "button, .el-button, [role='button']"
        )
      ].filter(isVisibleElement);

      const exact = buttons.find(button => {
        const text = strictKey(
          button.innerText || button.textContent
        );
        return wanted.includes(text);
      });

      if (exact) return exact;
    }

    return null;
  }

  function getVisibleDialogValidationError(dialog) {
    const errors = [
      ...dialog.querySelectorAll(
        ".el-form-item__error, .is-error .el-form-item__error"
      )
    ]
      .filter(isVisibleElement)
      .map(element =>
        cleanText(element.innerText || element.textContent)
      )
      .filter(Boolean);

    return errors.join("；");
  }

  function getVisibleGlobalFeedback(existingElements) {
    const selectors = [
      ".el-message",
      ".el-notification",
      ".el-message-box__wrapper"
    ];

    const elements = [
      ...document.querySelectorAll(selectors.join(","))
    ].filter(element =>
      isVisibleElement(element) &&
      !existingElements.has(element)
    );

    for (const element of elements) {
      const text = cleanText(
        element.innerText || element.textContent
      );
      const classText = String(element.className || "");

      if (
        /error|danger/.test(classText) ||
        /(失败|错误|不能为空|请选择|异常)/.test(text)
      ) {
        return { type: "error", text };
      }

      if (
        /success/.test(classText) ||
        /(成功|保存完成|修改完成)/.test(text)
      ) {
        return { type: "success", text };
      }
    }

    return null;
  }

  async function submitEditDialogForBatch(dialog, code) {
    const button = findDialogFooterButton(
      dialog,
      ["确定", "保存", "提交"]
    );

    if (!button) {
      throw new Error(
        `套餐 ${code} 的编辑弹窗中找不到“确定”按钮`
      );
    }

    if (
      button.disabled ||
      button.classList.contains("is-disabled")
    ) {
      throw new Error(
        `套餐 ${code} 的“确定”按钮当前不可用`
      );
    }

    const existingFeedback = new Set([
      ...document.querySelectorAll(
        ".el-message, .el-notification, .el-message-box__wrapper"
      )
    ]);

    button.scrollIntoView?.({
      block: "nearest",
      inline: "nearest"
    });
    button.focus?.();
    clickElement(button);

    const startedAt = Date.now();
    let successText = "";

    while (Date.now() - startedAt < 12000) {
      const validationError =
        getVisibleDialogValidationError(dialog);

      if (validationError) {
        throw new Error(
          `点击确定后表单校验失败：${validationError}`
        );
      }

      const feedback =
        getVisibleGlobalFeedback(existingFeedback);

      if (feedback?.type === "error") {
        throw new Error(
          `保存失败：${feedback.text || "页面返回错误提示"}`
        );
      }

      if (feedback?.type === "success") {
        successText = feedback.text;
      }

      if (
        !dialog.isConnected ||
        !isVisibleElement(dialog)
      ) {
        await waitForNoVisibleEditDialog(3500);
        return {
          status: "submitted",
          successText
        };
      }

      await sleep(80);
    }

    throw new Error(
      `套餐 ${code} 点击“确定”后弹窗仍未关闭；` +
      "为避免继续操作错误套餐，批量处理已停止"
    );
  }

  async function closeDialogWithoutSave(dialog) {
    const cancel = findDialogFooterButton(
      dialog,
      ["取消", "关闭"]
    );

    const close =
      cancel ||
      dialog.querySelector(
        ".el-dialog__headerbtn, .el-dialog__close"
      );

    if (!close) {
      throw new Error("当前编辑弹窗没有找到取消或关闭按钮");
    }

    clickElement(close);
    await waitForNoVisibleEditDialog(3500);
  }

  async function fillDialogForBatch(
    dialog,
    candidate,
    itemIndex,
    totalItems
  ) {
    const context = getDialogMissingContext(dialog);

    if (
      strictKey(context.code) !== strictKey(candidate.code)
    ) {
      throw new Error(
        `弹窗套餐编码为 ${context.code || "空"}，` +
        `与目标 ${candidate.code} 不一致`
      );
    }

    if (context.stageConflict) {
      throw new Error(
        `在岗状态存在冲突：当前“${context.currentStage}”，` +
        `套餐名称应为“${context.expectedStage}”`
      );
    }

    if (!context.canRun) {
      return {
        changed: false,
        context
      };
    }

    const fillResult = await executeDialogFillSequence(
      dialog,
      context,
      {
        useCombinedStability: true,
        sequenceMode:
          context.pending.length > 0 &&
          context.stagePending
            ? "stage-first"
            : "hazard-first",
        onProgress: progress => {
          const phaseText =
            progress.phase === "stage-first"
              ? "先处理在岗状态"
              : progress.phase === "stage-to-hazard"
                ? "岗位完成，等待页面稳定"
                : progress.phase === "combined-final-check"
                  ? "岗位与危害双向复核"
                  : progress.phase === "stage"
                    ? "正在处理在岗状态"
                    : "正在补齐危害";

          updateBatchProgress(
            `停止批量处理（${itemIndex}/${totalItems}）`,
            [
              `当前套餐：${candidate.sequence || "-"} · ${candidate.code}` +
            `｜${getBatchCandidateTypeLabel(candidate.batchType)}`,
              `步骤 ${progress.taskIndex}/${progress.totalTasks}：${phaseText}`,
              progress.message
            ].filter(Boolean).join("\n")
          );
        }
      }
    );

    if (fillResult.failed.length) {
      throw new Error(
        fillResult.failed.join("\n")
      );
    }

    await commitDialogStateBeforeSubmit(
      dialog,
      fillResult.expectedHazards,
      fillResult.expectedStage,
      message => {
        updateBatchProgress(
          `停止批量处理（${itemIndex}/${totalItems}）`,
          [
            `当前套餐：${candidate.sequence || "-"} · ${candidate.code}` +
            `｜${getBatchCandidateTypeLabel(candidate.batchType)}`,
            fillResult.sequenceMode === "stage-first"
              ? "批量组合顺序：在岗状态 → 危害因素 → 双向复核"
              : "批量单项顺序已完成",
            message
          ].join("\n")
        );
      },
      fillResult.hasCombinedChange
        ? BATCH_RELIABILITY.combinedBeforeSubmitStableMs
        : BATCH_RELIABILITY.beforeSubmitStableMs
    );

    const after = getDialogMissingContext(dialog);

    if (after.pending.length) {
      throw new Error(
        "补齐后仍有未选中的危害：" +
        after.pending
          .map(item => item.canonical)
          .join("、")
      );
    }

    if (
      context.expectedStage &&
      strictKey(getDialogCurrentStage(dialog)) !==
        strictKey(context.expectedStage)
    ) {
      throw new Error(
        `岗位状态复核失败，目标为“${context.expectedStage}”，` +
        `当前为“${getDialogCurrentStage(dialog) || "空"}”`
      );
    }

    return {
      changed: true,
      context: after,
      initialMissingCount: context.pending.length,
      stageChanged: context.stagePending,
      combinedChange: fillResult.hasCombinedChange,
      expectedHazards: fillResult.expectedHazards,
      expectedStage: fillResult.expectedStage
    };
  }

  function decideBatchVerification(
    fillResult,
    submitResult,
    attempt
  ) {
    const isRetryAttempt = attempt > 1;
    const isCombinedChange =
      fillResult.combinedChange === true;

    // 失败后的重试必须复核，避免再次误判成功。
    if (isRetryAttempt) {
      return {
        shouldVerify: true,
        mode: "retry",
        reason: `当前为第 ${attempt} 次尝试`
      };
    }

    // 危害单独修改，或岗位状态单独修改，不再重新打开。
    // 网站是否显示成功消息也不再作为复核条件。
    if (!isCombinedChange) {
      return {
        shouldVerify: false,
        mode: "fast",
        reason:
          fillResult.stageChanged
            ? "仅修改岗位状态，快速通过"
            : "仅修改危害因素，快速通过"
      };
    }

    if (batchStrictCombinedVerification) {
      return {
        shouldVerify: true,
        mode: "strict-combined",
        reason: "组合操作已进入严格复核模式"
      };
    }

    const nextCombinedNumber =
      batchCombinedAcceptedCount + 1;

    const shouldAudit = Boolean(
      (
        BATCH_ADAPTIVE_VERIFY.verifyFirstCombinedPackage &&
        nextCombinedNumber === 1
      ) ||
      (
        BATCH_ADAPTIVE_VERIFY.auditEveryCombinedPackages > 0 &&
        nextCombinedNumber %
          BATCH_ADAPTIVE_VERIFY.auditEveryCombinedPackages === 0
      )
    );

    return {
      shouldVerify: shouldAudit,
      mode: shouldAudit
        ? "combined-audit"
        : "combined-fast",
      reason: shouldAudit
        ? `危害+岗位组合操作抽检（第 ${nextCombinedNumber} 个）`
        : "危害+岗位组合操作已延长同步等待，快速通过"
    };
  }

  async function verifyBatchCandidatePersisted(
    candidate,
    itemIndex,
    totalItems,
    attempt
  ) {
    updateBatchProgress(
      `停止批量处理（${itemIndex}/${totalItems}）`,
      [
        `当前套餐：${candidate.sequence || "-"} · ${candidate.code}` +
            `｜${getBatchCandidateTypeLabel(candidate.batchType)}`,
        `第 ${attempt} 次保存后复核`,
        "正在重新打开编辑弹窗读取后台保存结果……"
      ].join("\n")
    );

    await sleep(BATCH_RELIABILITY.verifyOpenDelayMs);

    const dialog =
      await openEditDialogForBatch(candidate);

    // 复核路径要求更严：必须确认后台已真正写入，稳定窗比常规路径略长。
    await waitForDialogSnapshotStable(dialog, 350, 6500);

    const context = getDialogMissingContext(dialog);

    const stageVerified = Boolean(
      !context.expectedStage ||
      (
        !context.stagePending &&
        !context.stageConflict &&
        strictKey(context.currentStage) ===
          strictKey(context.expectedStage)
      )
    );

    const verified =
      context.pending.length === 0 &&
      stageVerified;

    const result = {
      verified,
      remainingHazards:
        context.pending.map(item => item.canonical),
      expectedStage: context.expectedStage,
      currentStage: context.currentStage,
      stagePending: context.stagePending,
      stageConflict: context.stageConflict
    };

    await closeDialogWithoutSave(dialog);
    return result;
  }

  /* ===================================================================
   * 数据层直写（快速通道）
   *
   * 这一整段只做一件事：把"补齐危害 / 设置岗状态"从模拟界面操作，
   * 改成直接写页面的表单模型 + 调页面自己的保存方法。
   *
   * 它不自己发请求，也不绕过页面的校验与鉴权；只是不再陪着
   * Treeselect 一个一个地搜、等、点。
   * =================================================================== */

  let fastPathEnabled = readFastPathEnabled();
  let fastPathVmCache = null;
  let fastPathHarmIndexCache = null;
  let fastPathHarmIndexSource = null;

  function readFastPathEnabled() {
    try {
      const stored = localStorage.getItem(
        FAST_PATH_ENABLED_STORAGE_KEY
      );

      if (stored === null) return FAST_PATH.enabled;

      return stored === "1";
    } catch (_) {
      return FAST_PATH.enabled;
    }
  }

  function writeFastPathEnabled(value) {
    fastPathEnabled = Boolean(value);

    try {
      localStorage.setItem(
        FAST_PATH_ENABLED_STORAGE_KEY,
        fastPathEnabled ? "1" : "0"
      );
    } catch (_) {}
  }

  /*
   * 找到页面的套餐管理组件。
   *
   * 定位链： #app 的 Vue 根 → 逐层 $children → $options.name === "basecompany"。
   * 这条路在 v4.2.x 一直稳定；找不到就整体退回界面模拟模式。
   */
  function getFastPathVm() {
    if (
      fastPathVmCache &&
      fastPathVmCache.$el &&
      fastPathVmCache.$el.isConnected
    ) {
      return fastPathVmCache;
    }

    fastPathVmCache = null;

    const appElement = document.querySelector("#app");
    if (!appElement) return null;

    const queue = [
      appElement.__vue__,
      appElement.__vueParentComponent?.proxy
    ].filter(Boolean);

    const visited = new Set();

    while (queue.length && visited.size < 800) {
      const vm = queue.shift();
      if (!vm || visited.has(vm)) continue;
      visited.add(vm);

      if (
        vm.$options?.name === "basecompany" &&
        vm.$el?.isConnected
      ) {
        fastPathVmCache = vm;
        return vm;
      }

      if (Array.isArray(vm.$children)) {
        queue.push(...vm.$children);
      }
    }

    return null;
  }

  /*
   * 危害名称 → 页面危害 id 的索引。
   *
   * 页面自己的危害库在组件上（originalHarmData，按类型分组）。
   * 这里把 680+ 个危害压成三张表：
   *   1) 原始名称精确表（strictKey 归一后）
   *   2) 标准名表（先过脚本自己的 resolveCanonical，覆盖别名差异）
   *   3) 吞逗号表（页面与标准名偶有"、"多一个少一个的写法差异，
   *      例如页面写"铝尘（铝金属、铝合金粉尘、氧化铝粉尘）"、
   *      标准名写"铝尘（铝金属、铝合金粉尘氧化铝粉尘）"）
   * 表按 originalHarmData 的引用缓存，批量跑一整轮只建一次。
   */
  const commaStrippedKey = value =>
    strictKey(value).replace(/,/g, "");

  function getFastPathHarmIndex(vm) {
    const source = vm.originalHarmData;

    if (
      fastPathHarmIndexCache &&
      fastPathHarmIndexSource === source
    ) {
      return fastPathHarmIndexCache;
    }

    const entries = [];

    (Array.isArray(source) ? source : []).forEach(group => {
      (group?.harms || []).forEach(harm => {
        const name = cleanText(harm?.hamName);

        if (!name || harm?.id === null || harm?.id === undefined) {
          return;
        }

        const resolved = resolveCanonical(name);
        const canonical = resolved?.canonical || name;

        entries.push({
          id: harm.id,
          name,
          key: strictKey(name),
          canonical,
          canonicalKey: strictKey(canonical),
          commaKey: commaStrippedKey(name),
          group: cleanText(group?.harmTypeName)
        });
      });
    });

    const byKey = new Map();
    const byCanonical = new Map();
    const byComma = new Map();

    const indexInto = (map, key, entry) => {
      if (!key) return;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(entry);
    };

    entries.forEach(entry => {
      indexInto(byKey, entry.key, entry);
      indexInto(byCanonical, entry.canonicalKey, entry);
      indexInto(byComma, entry.commaKey, entry);

      // 标准名的吞逗号写法与页面名称相同时，不要重复塞进同一个桶，
      // 否则唯一命中会被自己算成"两个候选"。
      const canonicalCommaKey = commaStrippedKey(entry.canonical);

      if (canonicalCommaKey && canonicalCommaKey !== entry.commaKey) {
        indexInto(byComma, canonicalCommaKey, entry);
      }
    });

    fastPathHarmIndexSource = source;
    fastPathHarmIndexCache = { entries, byKey, byCanonical, byComma };

    return fastPathHarmIndexCache;
  }

  /*
   * 把一串危害名称解析成页面危害 id。
   *
   * 四级匹配，宁可报"没匹配上"也不猜：
   *   1) 页面名称精确相同（页面字典里存在同名重复项时取第一条，
   *      并优先沿用已选中的那一条，不因此中断整批）
   *   2) 归一后的标准名唯一命中
   *   3) 标准名对应多个页面项时，只在其中找名称完全等于标准名的那个
   *   4) 末级兜底：只差逗号/顿号写法
   * 仍然定不下来就归入 unresolved / ambiguous，由调用方中止该套餐。
   */
  function resolveFastPathHarmIds(vm, names, currentIds = []) {
    const index = getFastPathHarmIndex(vm);
    const selected = new Set(
      (Array.isArray(currentIds) ? currentIds : []).map(id =>
        String(id)
      )
    );

    const ids = [];
    const matched = [];
    const unresolved = [];
    const ambiguous = [];
    const duplicates = [];
    const seen = new Set();

    const push = entry => {
      if (entry && !seen.has(entry.id)) {
        seen.add(entry.id);
        ids.push(entry.id);
      }
    };

    names.forEach(raw => {
      const name = cleanText(raw);
      if (!name) return;

      const key = strictKey(name);
      const exact = index.byKey.get(key);

      if (exact && exact.length) {
        if (exact.length > 1) duplicates.push(name);

        push(
          exact.find(entry => selected.has(String(entry.id))) ||
          exact[0]
        );
        matched.push(name);
        return;
      }

      const resolved = resolveCanonical(name);
      const canonicalKey = strictKey(resolved?.canonical || name);
      const bucket = index.byCanonical.get(canonicalKey) || [];

      if (bucket.length === 1) {
        push(bucket[0]);
        matched.push(name);
        return;
      }

      if (bucket.length > 1) {
        const sameAsCanonical = bucket.find(
          entry => entry.key === canonicalKey
        );

        if (sameAsCanonical) {
          push(sameAsCanonical);
          matched.push(name);
          return;
        }
      }

      const looseKey =
        commaStrippedKey(name) ||
        commaStrippedKey(resolved?.canonical || name);
      const loose = index.byComma.get(looseKey) || [];

      if (loose.length === 1) {
        push(loose[0]);
        matched.push(name);
        return;
      }

      if (loose.length > 1 || bucket.length > 1) {
        ambiguous.push({
          name,
          candidates: (loose.length > 1 ? loose : bucket).map(
            entry => entry.name
          )
        });
        return;
      }

      unresolved.push(name);
    });

    return { ids, matched, unresolved, ambiguous, duplicates };
  }

  /*
   * 在岗状态名称 → 页面下拉取值。
   * 先按标准名直查，再兼容脚本里的简称（岗前 / 岗中 / 岗后 / 在岗 / 离岗 / 应急）。
   */
  function getFastPathStageCode(stageName) {
    const wanted = strictKey(stageName);
    if (!wanted) return "";

    for (const [name, code] of FAST_PATH_STAGE_CODES) {
      if (strictKey(name) === wanted) return code;
    }

    for (const [source, target] of DIALOG_STAGE_SOURCE_ENTRIES) {
      if (strictKey(source) !== wanted) continue;

      const found = FAST_PATH_STAGE_CODES.find(
        ([name]) => strictKey(name) === strictKey(target)
      );

      if (found) return found[1];
    }

    return "";
  }

  function findFastPathPackageIndex(vm, code) {
    const wanted = strictKey(code);
    if (!wanted) return -1;

    const list = Array.isArray(vm.basepackageList)
      ? vm.basepackageList
      : [];

    for (let index = 0; index < list.length; index++) {
      if (strictKey(list[index]?.packageCode) === wanted) {
        return index;
      }
    }

    return -1;
  }

  /*
   * 等一轮 Vue 渲染完成。
   * 比固定毫秒稳，也不受"后台标签页定时器降频"影响（降频时 setTimeout
   * 可能变成 1 秒以上，而渲染微任务不受影响）。
   */
  function waitFastPathRender(vm) {
    try {
      const tick = vm?.$nextTick?.();

      if (tick && typeof tick.then === "function") {
        return tick;
      }
    } catch (_) {}

    return sleep(0);
  }

  async function waitForFastPathFormReady(vm, timeoutMs = 4000) {
    const isReady = () =>
      vm.openPackage === true && Boolean(vm.$refs?.packageForm);

    if (isReady()) return true;

    const startedAt = Date.now();

    while (Date.now() - startedAt < timeoutMs) {
      // 先让渲染跑一轮：弹窗内容是在 openPackage 置位后的那一轮渲染里建起来的，
      // 正常情况下一轮 nextTick 之后就已经就绪，不必消耗任何定时器。
      await waitFastPathRender(vm);

      if (isReady()) return true;

      await sleep(16);
    }

    throw new Error(
      "编辑弹窗未在预期时间内就绪（$refs.packageForm 未建立）"
    );
  }

  function getFastPathValidationError(vm) {
    const formElement = vm.$refs?.packageForm?.$el;
    if (!formElement) return "";

    return [...formElement.querySelectorAll(".el-form-item__error")]
      .filter(isVisibleElement)
      .map(element => cleanText(element.textContent))
      .filter(Boolean)
      .join("；");
  }

  /*
   * PUT /…/api/basepackage 的响应探针。
   *
   * 页面把"保存成功"完全交给 axios 响应拦截器，表单自己在发请求后会立刻
   * 乐观关窗，所以只看弹窗是否关闭是判不出真实结果的。这里直接读那一次
   * PUT 的原始响应，作为唯一判据。
   *
   * 只被动记录，不发请求、不改写响应；用固定形参个数包装，避免影响
   * 依赖 arity 判断的第三方代码。
   */
  const fastPathTap = {
    installed: false,
    // 每发出一次保存请求就 +1，作为这一次请求的编号。
    seq: 0,
    // 编号 → 响应结果。等结果时直接等事件，不做定时轮询
    // （页面被切到后台时浏览器会把定时器压到 1 秒以上，轮询会变成"干等"）。
    results: new Map(),
    // 最近一次保存请求的编号，用来精确对上"这一次"的响应。
    lastSentId: 0,
    lastResult: null,
    listeners: new Set()
  };

  function notifyFastPathTap() {
    [...fastPathTap.listeners].forEach(listener => {
      try {
        listener();
      } catch (_) {}
    });
  }

  /*
   * 等到某个条件成立（或超时）。
   * 条件不成立时不消耗任何定时器，由探针事件主动唤醒。
   */
  function waitFastPathCondition(predicate, timeoutMs) {
    return new Promise(resolve => {
      let settled = false;
      let timer = null;

      const finish = value => {
        if (settled) return;
        settled = true;
        fastPathTap.listeners.delete(listener);
        if (timer) clearTimeout(timer);
        resolve(value);
      };

      const listener = () => {
        if (predicate()) finish(true);
      };

      fastPathTap.listeners.add(listener);
      timer = setTimeout(
        () => finish(predicate()),
        Math.max(1, timeoutMs)
      );

      // 条件可能在我们订阅之前就已经成立。
      listener();
    });
  }

  function installFastPathTap() {
    if (fastPathTap.installed) return;

    const proto = XMLHttpRequest.prototype;
    const originalOpen = proto.open;
    const originalSend = proto.send;

    fastPathTap.installed = true;

    proto.open = function (method, url, async, user, password) {
      try {
        this.__dimeFastPathRequest = {
          method: String(method || "").toUpperCase(),
          url: String(url || "")
        };
      } catch (_) {}

      return originalOpen.apply(this, arguments);
    };

    /*
     * v4.14 放宽匹配（他 2026-10-29 报「进度一开始特别慢、最后一秒跑满」的根因之一）：
     * 老规则只认「XHR + PUT + URL 正好以 /basepackage 结尾」。一旦页面的保存地址变成
     * /basepackage/123 这种带 id 的形式，或者改用 fetch，第 1 步 waitFastPathCondition
     * 就永远等不到 ⇒ 每条都白等 3 秒超时、判 blocked，六条串行就是 18 秒空转，
     * 而这段时间一条都没结案，进度只能靠"待补试半格"虚撑。
     * 现在：PUT + 路径里出现 /basepackage 段就算，XHR 与 fetch 都挂上。
     */
    const isBasePackageSave = (method, url) => {
      if (String(method || "").toUpperCase() !== "PUT") return false;

      const cleanUrl = String(url || "").split("#")[0].split("?")[0];

      // 只要求"含 basepackage"：/basepackage、/basepackage/123、
      // /xxx/basepackageUpdate 都算。是否真是这一条的保存，由后面的
      // 回执 code 校验兜底，宁松勿漏。
      return /basepackage/i.test(cleanUrl);
    };

    /* 请求发出的那一刻就分配 id 并叫醒等待方，不等响应。 */
    const markSent = () => {
      const id = ++fastPathTap.seq;

      fastPathTap.lastSentId = id;
      notifyFastPathTap();

      return id;
    };

    const recordResult = (id, startedAt, status, text) => {
      let payload = null;

      try {
        payload = JSON.parse(text || "null");
      } catch (_) {
        payload = text || "";
      }

      const result = {
        id,
        status,
        payload,
        elapsedMs: Date.now() - startedAt
      };

      fastPathTap.lastResult = result;
      fastPathTap.results.set(id, result);

      // 只留最近若干条，避免长时间挂着页面时无限增长。
      if (fastPathTap.results.size > 20) {
        const oldest = [...fastPathTap.results.keys()].sort(
          (a, b) => a - b
        )[0];
        fastPathTap.results.delete(oldest);
      }

      notifyFastPathTap();
    };

    proto.send = function (body) {
      const info = this.__dimeFastPathRequest;

      if (info && isBasePackageSave(info.method, info.url)) {
        const xhr = this;
        const startedAt = Date.now();
        const id = markSent();

        xhr.addEventListener("loadend", () => {
          recordResult(id, startedAt, xhr.status, xhr.responseText);
        });
      }

      return originalSend.apply(this, arguments);
    };

    /* fetch 兜底：页面若用 fetch 提交，XHR 钩子一个都抓不到（同上，全程白等）。 */
    const originalFetch = window.fetch;

    if (typeof originalFetch === "function") {
      window.fetch = function (input, init) {
        const url =
          typeof input === "string" ? input : input?.url || "";
        const method = String(init?.method || input?.method || "GET");

        if (!isBasePackageSave(method, url)) {
          return originalFetch.apply(this, arguments);
        }

        const startedAt = Date.now();
        const id = markSent();
        const promise = originalFetch.apply(this, arguments);

        promise
          .then(
            response => {
              response
                .clone()
                .text()
                .then(text => recordResult(id, startedAt, response.status, text))
                .catch(() =>
                  recordResult(id, startedAt, response.status, "")
                );

              return response;
            },
            error => {
              recordResult(id, startedAt, 0, String(error?.message || error));
              throw error;
            }
          )
          .catch(() => {});

        return promise;
      };
    }
  }

  function getFastPathPageMessage() {
    const messages = [
      ...document.querySelectorAll(".el-message, .el-notification")
    ].filter(isVisibleElement);

    const last = messages[messages.length - 1];

    return last ? cleanText(last.textContent) : "";
  }

  function evaluateFastPathPutResult(result) {
    if (!result) {
      return {
        ok: false,
        reason:
          "保存请求已发出，但在限定时间内没有收到响应"
      };
    }

    if (result.status < 200 || result.status >= 300) {
      return {
        ok: false,
        reason: `保存请求返回 HTTP ${result.status}`
      };
    }

    const payload = result.payload;
    const isObject = payload && typeof payload === "object";

    // 页面拦截器：code 缺失时按 200 处理，000000 视为成功。
    const code = isObject
      ? (payload.code ?? payload.status ?? payload.resultCode)
      : null;

    const text = isObject
      ? (payload.errorMsg || payload.msg || payload.message || "")
      : "";

    if (code === null || code === undefined || code === "") {
      return { ok: true, code: "", elapsedMs: result.elapsedMs };
    }

    const normalized = String(code);

    if (normalized === "000000" || normalized === "200") {
      return {
        ok: true,
        code: normalized,
        elapsedMs: result.elapsedMs
      };
    }

    return {
      ok: false,
      code: normalized,
      reason:
        `接口返回 ${normalized}` +
        `${text ? `：${cleanText(text)}` : ""}`
    };
  }

  /*
   * 把目标值写进页面表单。
   *
   * 只动两个字段：
   *   dimeBaseharmList —— 危害因素（存的是危害 id 数组）
   *   worktype         —— 在岗状态（1001~1007）
   * 写完调用页面自己的 updateTouchHarms() 刷新"接害因素"只读字段，
   * 再用一小段渲染缓冲让 Treeselect 标签与下拉显示跟上。
   */
  async function applyFastPathFill(vm, plan) {
    const form = vm.packageForm;

    if (!form) {
      throw new Error("页面编辑表单尚未就绪");
    }

    const existing = Array.isArray(form.dimeBaseharmList)
      ? form.dimeBaseharmList.slice()
      : [];

    const existingKeys = new Set(existing.map(item => String(item)));

    const additions = plan.harmIds.filter(
      id => !existingKeys.has(String(id))
    );

    if (additions.length) {
      form.dimeBaseharmList = [...existing, ...additions];
    }

    let stageChanged = false;

    if (plan.stageCode && form.worktype !== plan.stageCode) {
      form.worktype = plan.stageCode;
      stageChanged = true;
    }

    if (typeof vm.updateTouchHarms === "function") {
      vm.updateTouchHarms();
    }

    // 页面自己 watch 了 packageForm.dimeBaseharmList，写入后会在同一轮渲染里
    // 刷新标签与"接触危害"只读框。弹窗可见时等 DOM 真正更新完，不用固定毫秒数；
    // ghost 模式下没人看界面，提交读的又是数据模型而非 DOM，渲染等待整段跳过。
    if (!fastPathGhost.active) {
      await waitFastPathRender(vm);
      await waitFastPathRender(vm);
    }

    return {
      additions: additions.length,
      /* v4.14 实际新增的那几项叫什么（用于结论里写明细） */
      addedNames: additions
        .map(id => plan.harmNameById?.get(String(id)))
        .filter(Boolean),
      totalHazards: Array.isArray(form.dimeBaseharmList)
        ? form.dimeBaseharmList.length
        : 0,
      stageChanged,
      stageCode: form.worktype
    };
  }

  /*
   * 调页面自己的 submitPackageForm()，然后等那一次 PUT 的结果。
   *
   * 分两步，避免"请求根本没发出去"时白等一整个超时：
   *   1) 先确认请求确实发出去了（表单校验不过时页面会直接拦截）
   *   2) 再等这一次请求的响应，以接口回执判定成败
   */
  function describeFastPathNoRequest(vm) {
    const validationError = getFastPathValidationError(vm);
    const pageMessage = getFastPathPageMessage();

    return [
      "页面没有发出保存请求",
      validationError
        ? `：表单校验未通过（${validationError}）`
        : "：多半被页面自身的校验拦下",
      pageMessage ? `（页面提示：${pageMessage}）` : ""
    ].join("");
  }

  async function closeFastPathDialog(vm) {
    try {
      if (vm?.openPackage) {
        vm.cancelPackage?.();
      }
    } catch (_) {}

    await waitFastPathRender(vm);
  }

  /* ===================================================================
   * 批量"单窗轮播"
   *
   * 页面这个编辑弹窗是 destroy-on-close + 全屏模态遮罩：
   * 每关一次就整棵销毁，再开一次就重建（680+ 条危害的选择树跟着重建），
   * 而且遮罩和弹窗各闪一次淡入淡出——一个页面有几个套餐就闪几次。
   *
   * 做法：整批只开一次窗，把每一条的内容换进同一个弹窗。
   * 页面自己的 editPackage 本来就是"深拷贝这一行 → 赋给 packageForm"，
   * 弹窗开着时这一步只会原地更新内容，不重建任何组件（实测 DOM 只改值、
   * 组件实例与 $refs 都保持不变）。
   *
   * 页面保存成功后会把 openPackage 置回 false，这里在整批期间暂时"接住"
   * 这次置位，等整批结束再真正关窗；同时接管弹窗里的"取消"按钮，
   * 避免它在保存过程中清空表单（页面保存是乐观提交，清空可能写坏数据），
   * 并把点击解释为"停止批量处理"。
   * =================================================================== */
  const fastPathHold = {
    active: false,
    vm: null,
    descriptor: null,
    blockedCloses: 0,
    handler: null
  };

  /* ------------------------------------------------------------------
   * 弹窗隐身（ghost）
   *
   * 弹窗组件必须真实存在（$refs、校验、保存都依赖它），但不需要被看见。
   * 整批期间给 body 挂一个标记类，用一条 CSS 把页面的 el-dialog 遮罩层
   * 整体挪出屏幕（top:-9999px）——组件照常渲染、照常提交，屏幕上却什么
   * 都不出现，也就没有了开窗动画、逐条换内容的闪烁和全屏遮罩。
   *
   * 不用 visibility:hidden / opacity:0：脚本对"可见"的判定
   * （isVisibleElement）会把这两种状态当成不可见，导致保存失败时读不出
   * 表单校验报错、定位不到弹窗内容；挪出屏幕则一切判定照旧。
   *
   * ⚠️ Element UI 的黑色半透明模态背景（v-modal）是独立挂在 body 上的
   * 兄弟节点，不在 .el-dialog__wrapper 里 —— 只挪 wrapper 的话，屏幕上会
   * 剩下"整页变灰但什么都没有"的一层黑幕，还挡住所有点击。
   * 所以 ghost 期间必须把它一并 display:none，做到真正的零视觉痕迹。
   *
   * 用 body 标记类而不是给某个 wrapper 加类，是因为这个弹窗是
   * destroy-on-close：首次打开之前 wrapper 根本不存在，无法提前定位；
   * 而"隐身"必须赶在第一次开窗之前生效，否则开窗动画会闪一下。
   * 批量期间页面自己也不会开别的弹窗，影响范围可控。
   * ------------------------------------------------------------------ */
  const FAST_PATH_GHOST_BODY_CLASS = "dime-fastpath-ghost-on";
  const FAST_PATH_GHOST_STYLE_ID = "dime-fastpath-ghost-style";
  const fastPathGhost = { active: false };

  function beginFastPathGhost() {
    if (fastPathGhost.active) return;

    let style = document.getElementById(FAST_PATH_GHOST_STYLE_ID);

    if (!style) {
      style = document.createElement("style");
      style.id = FAST_PATH_GHOST_STYLE_ID;
      style.textContent =
        "body." + FAST_PATH_GHOST_BODY_CLASS +
        " .el-dialog__wrapper{top:-9999px!important}" +
        "body." + FAST_PATH_GHOST_BODY_CLASS +
        " .v-modal{display:none!important}" +
        // 页面自己的全屏白色加载层（每次请求都闪一下）批量期间也隐掉，
        // 否则就是"盯着白屏转圈等"——进度一律看悬浮 HUD。
        "body." + FAST_PATH_GHOST_BODY_CLASS +
        " .el-loading-mask{display:none!important}";
      (document.head || document.documentElement).appendChild(style);
    }

    document.body.classList.add(FAST_PATH_GHOST_BODY_CLASS);
    fastPathGhost.active = true;
  }

  function endFastPathGhost() {
    if (!fastPathGhost.active) return;

    document.body.classList.remove(FAST_PATH_GHOST_BODY_CLASS);
    fastPathGhost.active = false;
  }

  /* ------------------------------------------------------------------
   * 批量进度 HUD（悬浮卡片）
   *
   * 弹窗隐身后，屏幕上没有任何动静，"看着空白屏幕等"体验很差。
   * 这张毛玻璃小卡片就是批量期间唯一的动态元素：
   *   渐变进度条 + 已处理计数 + 当前套餐 + 已改好/无需动/失败 实时计数，
   *   卡片上的"停止"按钮与批量按钮等效（置 batchCancelRequested）。
   * 批量结束（完成/停止/报错都算）后变正负零状态展示几秒，自动淡出。
   * ------------------------------------------------------------------ */
  const BATCH_HUD_ID = "dime-batch-hud";
  const batchHud = {
    el: null,
    veil: null,
    total: 0,
    doneCount: 0,
    saved: 0,
    skipped: 0,
    failed: 0,
    inFlight: 0,
    pending: 0,
    startedAt: 0,
    timer: 0,
    /* v4.12 当前正在处理的那一条：给「正在处理」卡片里的"本条第 N 秒"用 */
    current: null,
    /* v4.14 显示值（补间在途）与目标值：两者分开，进度才不会"啪"一下跳满 */
    shownRatio: 0,
    ratioTarget: 0,
    shownDone: 0,
    ratioRaf: 0,
    /* 当前标签行画的是哪一条，避免同一条多次刷新时重复重建 */
    detailOwner: null
  };

  /* v4.11 运行界面的实时用时：每 200ms 刷一次（只是个文本，开销可以忽略） */
  function stopBatchVeilTimer() {
    if (batchHud.timer) {
      clearInterval(batchHud.timer);
      batchHud.timer = 0;
    }
  }

  function startBatchVeilTimer() {
    stopBatchVeilTimer();
    batchHud.startedAt = Date.now();

    batchHud.timer = window.setInterval(() => {
      const seconds = (Date.now() - batchHud.startedAt) / 1000;
      batchHudText("timer", `用时 ${seconds.toFixed(1)} 秒`);
      // 当前那条已经磨了多久，跟总用时一起跳 —— 一眼能看出是哪条慢
      refreshBatchNowElapsed();
    }, 200);
  }

  function ensureBatchHudStyle() {
    let style = document.getElementById(BATCH_HUD_ID + "-style");

    if (!style) {
      style = document.createElement("style");
      style.id = BATCH_HUD_ID + "-style";
      (document.head || document.documentElement).appendChild(style);
    }

    // 样式每次都重写：同页二次注入（脚本热更新）时，上一版留在页面里的
    // 旧样式（比如进度条还在用 width:0）会盖住新规则，导致进度条整条不显示。
    style.textContent = [
      `#${BATCH_HUD_ID}{position:fixed;right:20px;bottom:20px;z-index:2147483647;`,
      "width:264px;padding:14px 16px 12px;border-radius:14px;",
      "background:rgba(255,255,255,.85);",
      "backdrop-filter:blur(14px) saturate(1.4);",
      "-webkit-backdrop-filter:blur(14px) saturate(1.4);",
      "border:1px solid rgba(255,255,255,.65);",
      "box-shadow:0 12px 40px rgba(31,45,61,.18),0 2px 8px rgba(31,45,61,.08);",
      "color:#303133;font-size:12px;",
      "animation:dimeHudIn .35s cubic-bezier(.22,1,.36,1)}",
      `#${BATCH_HUD_ID}.is-leaving{opacity:0;transform:translateY(8px);`,
      "transition:opacity .45s ease,transform .45s ease}",
      "@keyframes dimeHudIn{from{opacity:0;transform:translateY(10px) scale(.97)}",
      "to{opacity:1;transform:none}}",
      ".dime-hud-title{display:flex;align-items:center;gap:6px;",
      "font-size:12px;font-weight:600;color:#1f2d3d}",
      ".dime-hud-dot{width:8px;height:8px;border-radius:50%;flex:none;",
      "background:#8b5cf6;animation:dimeHudPulse 1.2s ease-in-out infinite}",
      ".dime-hud-dot.is-done{background:#67c23a;animation:none}",
      ".dime-hud-dot.is-stopped{background:#909399;animation:none}",
      ".dime-hud-dot.is-failed{background:#f56c6c;animation:none}",
      "@keyframes dimeHudPulse{0%,100%{opacity:1;transform:scale(1)}",
      "50%{opacity:.45;transform:scale(.8)}}",
      ".dime-hud-stop{margin-left:auto;border:none;background:transparent;",
      "color:#909399;font-size:11px;cursor:pointer;padding:2px 6px;",
      "border-radius:4px}",
      ".dime-hud-stop:hover{color:#f56c6c;background:rgba(245,108,108,.08)}",
      ".dime-hud-count{margin-top:8px;font-size:22px;font-weight:700;",
      "color:#1f2d3d;font-variant-numeric:tabular-nums;line-height:1.1}",
      ".dime-hud-count small{font-size:12px;color:#909399;font-weight:500}",
      ".dime-hud-bar{margin-top:8px;height:6px;border-radius:4px;",
      "background:rgba(31,45,61,.08);overflow:hidden}",
      // 进度用 scaleX 而不是 width：width 是布局属性，每次变化都要主线程
      // 重新排版+重绘，主线程被页面重绘占满时进度条会长时间"看不出动"；
      // scaleX 走合成器，主线程再忙也能滑过去。
      ".dime-hud-bar-fill{height:100%;width:100%;border-radius:4px;",
      "transform:scaleX(0);transform-origin:left center;will-change:transform;",
      "background:linear-gradient(90deg,#8b5cf6,#3b82f6);",
      "transition:transform .35s cubic-bezier(.22,1,.36,1)}",
      ".dime-hud-current{margin-top:8px;font-size:11px;color:#606266;",
      "white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      ".dime-hud-pipeline{margin-top:4px;font-size:11px;color:#909399;",
      "font-variant-numeric:tabular-nums}",
      ".dime-hud-stats{display:flex;gap:12px;margin-top:6px;",
      "font-size:11px;color:#909399}",
      ".dime-hud-stats b{font-weight:600;color:inherit}",
      ".dime-hud-stats .s-ok b{color:#67c23a}",
      ".dime-hud-stats .s-skip b{color:#e6a23c}",
      ".dime-hud-stats .s-fail b{color:#f56c6c}"
    ].join("");
  }

  /* ------------------------------------------------------------------
   * 批量进度背景（运行界面）
   *
   * 批量期间页面自己会铺一层白（列表重渲染 + 页面加载层），盯着一片白屏
   * 既没有信息也没有反馈。这一层把它接手过来：毛玻璃底 + 两团缓慢漂移的
   * 光晕 + 一道扫描光带 + 顶部流光进度条 + 中央进度环（百分比 / 已完成
   * 条数 / 当前套餐 / 在途与待补试 / 成败统计 / 实时用时 / 逐条明细）。
   *
   * 四个必须守住的点：
   *   1) pointer-events:none —— 只有"停止 / 确认并关闭"按钮单独开启点击。
   *      界面模拟模式要点真实元素、用户也可能想同时操作页面，绝不能被这层挡住。
   *   2) 只盖页面、不盖面板 —— z-index(2147482990) 低于工具面板(2147483000)，
   *      并且靠右停靠时右边收进一个面板宽度（v4.11 修：以前 2147483640 把面板也盖了）。
   *   3) 只在"静默直写"模式出现 —— 界面模拟模式要看得见弹窗，不能被盖住。
   *   4) 结束不自动消失 —— 换成"确认并关闭"，等人看完再收起（v4.11）。
   * ------------------------------------------------------------------ */
  const BATCH_VEIL_ID = "dime-batch-veil";
  const BATCH_VEIL_STYLE_ID = "dime-batch-veil-style";
  const BATCH_VEIL_RING_CIRCUMFERENCE = 2 * Math.PI * 52;

  function ensureBatchVeilStyle() {
    let style = document.getElementById(BATCH_VEIL_STYLE_ID);

    if (!style) {
      style = document.createElement("style");
      style.id = BATCH_VEIL_STYLE_ID;
      (document.head || document.documentElement).appendChild(style);
    }

    style.textContent = [
      /* v4.11 这层只盖"页面"，不盖工具面板：
         · z-index 落到面板之下（面板 2147483000、竖条 2147483001）；
         · 靠右停靠时右边收进一个面板宽度（--dime-hazard-reserve），靠左则左边收进。
         于是批量跑起来时面板照常可看、可滚、可点，页面依旧被盖住。 */
      `#${BATCH_VEIL_ID}{position:fixed;inset:0;z-index:2147482990;`,
      "overflow:hidden;pointer-events:none;",
      `html.dime-hazard-push-right #${BATCH_VEIL_ID}{right:var(--dime-hazard-reserve,0px)}`,
      `html.dime-hazard-push-left #${BATCH_VEIL_ID}{left:var(--dime-hazard-reserve,0px)}`,
      "background:linear-gradient(155deg,rgba(246,244,255,.94),",
      "rgba(238,244,255,.94) 42%,rgba(238,250,247,.94));",
      "backdrop-filter:blur(10px) saturate(1.2);",
      "-webkit-backdrop-filter:blur(10px) saturate(1.2);",
      "opacity:1;transition:opacity .45s ease}",
      `#${BATCH_VEIL_ID}.is-leaving{opacity:0}`,
      // 两团漂移光晕：只用 transform 动画，走合成器，不占主线程。
      ".dime-veil-blob{position:absolute;border-radius:50%;filter:blur(60px);",
      "opacity:.55;will-change:transform}",
      ".dime-veil-blob.b1{width:46vw;height:46vw;left:-10vw;top:-14vw;",
      "background:radial-gradient(circle,#c7b9ff,rgba(199,185,255,0) 70%);",
      "animation:dimeBlob1 22s ease-in-out infinite alternate}",
      ".dime-veil-blob.b2{width:40vw;height:40vw;right:-8vw;bottom:-16vw;",
      "background:radial-gradient(circle,#9ad9ff,rgba(154,217,255,0) 70%);",
      "animation:dimeBlob2 26s ease-in-out infinite alternate}",
      "@keyframes dimeBlob1{from{transform:translate3d(0,0,0) scale(1)}",
      "to{transform:translate3d(12vw,10vh,0) scale(1.18)}}",
      "@keyframes dimeBlob2{from{transform:translate3d(0,0,0) scale(1.1)}",
      "to{transform:translate3d(-10vw,-8vh,0) scale(.95)}}",
      // 淡淡的网格 + 竖向扫描光带：一眼看出"在跑"。
      ".dime-veil-grid{position:absolute;inset:0;",
      "background-image:linear-gradient(rgba(31,45,61,.035) 1px,transparent 1px),",
      "linear-gradient(90deg,rgba(31,45,61,.035) 1px,transparent 1px);",
      "background-size:44px 44px;",
      "-webkit-mask-image:radial-gradient(circle at 50% 50%,#000 0,transparent 74%);",
      "mask-image:radial-gradient(circle at 50% 50%,#000 0,transparent 74%)}",
      ".dime-veil-scan{position:absolute;left:0;right:0;height:130px;",
      "background:linear-gradient(180deg,rgba(139,92,246,0),",
      "rgba(139,92,246,.12),rgba(59,130,246,0));",
      "animation:dimeScan 5.5s linear infinite;will-change:transform}",
      "@keyframes dimeScan{from{transform:translate3d(0,-25vh,0)}",
      "to{transform:translate3d(0,110vh,0)}}",
      ".dime-veil-topbar{position:absolute;top:0;left:0;right:0;height:3px;",
      "background:rgba(31,45,61,.07)}",
      ".dime-veil-topbar-fill{height:100%;width:100%;",
      "transform:scaleX(0);transform-origin:left center;will-change:transform;",
      "background:linear-gradient(90deg,#8b5cf6,#3b82f6,#22d3ee);",
      "box-shadow:0 0 14px rgba(99,102,241,.55);",
      "transition:transform .35s cubic-bezier(.22,1,.36,1)}",
      ".dime-veil-card{position:absolute;left:50%;top:50%;",
      // 宽度按"这一层自己的可用宽度"算（面板已经把右边让出去了），不再用 88vw
      "width:min(760px,calc(100% - 56px));max-height:calc(100% - 40px);",
      /* v4.15 卡片高度写死：原来只给 max-height，明细一多卡片就长高，
         而它是 top:50% + translateY(-50%) 垂直居中的 ⇒ 每多一条日志，
         整块就往上挪一点，看着像"页面在往上飘"。高度固定后位置钉住，
         多出来的明细只在内部列表里滚。 */
      "height:min(620px,calc(100% - 48px));",
      "overflow:hidden;",
      /* v4.17 卡片自己接管指针事件。
         整层 `.dime-veil` 是 pointer-events:none（只给"停止 / 知道了"两个按钮
         单独开 auto）—— 本意是"这层只做展示、不挡你操作页面"，但副作用是
         明细列表根本收不到 wheel：滚轮直接穿透到下面的页面去了，所以列表
         有滚动条也滚不动（他 2026-10-29 连报两次"滚不动"，前两版一直在改
         flex，方向错了；flex 那条只是"内容被裁"，这个是"事件收不到"）。
         卡片区域接管即可：卡片之外照旧穿透，面板照常可点。 */
      "pointer-events:auto;",
      "display:flex;flex-direction:column;",
      "padding:20px 30px 22px;border-radius:22px;",
      "transform:translate(-50%,-50%);text-align:center;color:#303133;",
      "background:rgba(255,255,255,.74);",
      "backdrop-filter:blur(18px) saturate(1.6);",
      "-webkit-backdrop-filter:blur(18px) saturate(1.6);",
      "border:1px solid rgba(255,255,255,.9);",
      "box-shadow:0 24px 70px rgba(31,45,61,.14),0 2px 10px rgba(31,45,61,.06);",
      "animation:dimeVeilCardIn .55s cubic-bezier(.22,1,.36,1) both}",
      "@keyframes dimeVeilCardIn{",
      "from{opacity:0;transform:translate(-50%,calc(-50% + 14px)) scale(.97)}",
      "to{opacity:1;transform:translate(-50%,-50%)}}",
      ".dime-veil-head{display:flex;align-items:center;gap:9px;",
      "padding-bottom:15px;margin-bottom:18px;",
      "border-bottom:1px solid rgba(31,45,61,.07)}",
      ".dime-veil-dot{width:9px;height:9px;border-radius:50%;flex:none;",
      "background:#8b5cf6;animation:dimeHudPulse 1.2s ease-in-out infinite}",
      ".dime-veil-dot.is-done{background:#67c23a;animation:none}",
      ".dime-veil-dot.is-stopped{background:#909399;animation:none}",
      ".dime-veil-dot.is-failed{background:#f56c6c;animation:none}",
      ".dime-veil-title{font-size:15px;font-weight:600;color:#1f2d3d;",
      "flex:none}",
      ".dime-veil-compose{font-size:12px;color:#909399;min-width:0;",
      "white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      // v4.11 顶部实时计时：批量到底跑了多久，跑的时候就要能看见，不用等结束
      ".dime-veil-timer{margin-left:auto;flex:none;",
      "font-size:11px;font-weight:700;color:#7c5cd6;",
      "padding:3px 9px;border-radius:9px;background:rgba(139,92,246,.1);",
      "font-variant-numeric:tabular-nums}",
      ".dime-veil-body{flex:1;min-height:0;display:flex;",
      "flex-direction:column;overflow:hidden}",
      /* v4.15 卡片高度固定后，上面几块（环 / 计数 / 统计 / 正在处理）不许被
         明细列表挤扁：默认 flex-shrink:1 会把它们压到 0，只剩列表还在。
         v4.16：这里必须排除明细列表本身 —— `>*` 的特异性高于 `.dime-veil-log`，
         会把它的 flex:1 1 0 一并覆盖成"按内容高度"，列表于是既不弹性也不溢出，
         滚动条永远不出现、底部几条还被卡片裁掉（他 2026-10-29 报"这部分无法滚动"）。 */
      ".dime-veil-body>*:not(.dime-veil-log){flex:0 0 auto}",
      ".dime-veil-ring-wrap{position:relative;width:134px;height:134px;",
      "margin:0 auto}",
      ".dime-veil-ring{width:134px;height:134px;transform:rotate(-90deg)}",
      ".dime-veil-ring circle{fill:none;stroke-width:9;stroke-linecap:round}",
      ".dime-veil-ring-track{stroke:rgba(31,45,61,.08)}",
      ".dime-veil-ring-fill{stroke:url(#dime-veil-ring-grad);",
      `stroke-dasharray:${BATCH_VEIL_RING_CIRCUMFERENCE.toFixed(2)};`,
      `stroke-dashoffset:${BATCH_VEIL_RING_CIRCUMFERENCE.toFixed(2)};`,
      "transition:stroke-dashoffset .5s cubic-bezier(.22,1,.36,1)}",
      ".dime-veil-pct{position:absolute;inset:0;display:flex;",
      "align-items:center;justify-content:center;font-size:30px;",
      "font-weight:700;color:#1f2d3d;letter-spacing:-.02em;",
      "font-variant-numeric:tabular-nums}",
      ".dime-veil-count{margin-top:8px;font-size:20px;font-weight:700;",
      "color:#1f2d3d;font-variant-numeric:tabular-nums;line-height:1.1}",
      ".dime-veil-count small{font-size:12px;color:#909399;font-weight:500}",
      ".dime-veil-pipeline{margin-top:4px;font-size:11px;color:#909399;",
      "font-variant-numeric:tabular-nums}",
      // v4.15 收尾时如果改动还没提交，这一行要点名说清楚，不能混在灰字里
      ".dime-veil-pipeline.is-warn{margin-top:8px;padding:6px 10px;",
      "border-radius:6px;background:rgba(230,162,60,.14);",
      "color:#b06d00;font-size:12px;font-weight:600;line-height:1.5}",
      ".dime-veil-stats{display:flex;gap:16px;justify-content:center;",
      "margin-top:9px;font-size:12px;color:#909399}",
      ".dime-veil-stats b{font-weight:600}",
      ".dime-veil-stats .s-ok b{color:#67c23a}",
      ".dime-veil-stats .s-skip b{color:#e6a23c}",
      ".dime-veil-stats .s-fail b{color:#f56c6c}",
      // v4.12 「正在处理」从一行挤成多行：这条到底是谁、什么类型、在做什么、花多久
      ".dime-veil-now{margin-top:14px;padding:11px 14px 12px;border-radius:12px;",
      "background:rgba(139,92,246,.06);",
      "border:1px solid rgba(139,92,246,.14);text-align:left}",
      ".dime-veil-now-head{display:flex;align-items:center;gap:7px;min-width:0}",
      ".dime-veil-now-k{flex:none;font-size:11px;color:#8b5cf6;",
      "font-weight:700;letter-spacing:.04em}",
      ".dime-veil-now-pos{flex:none;font-size:11px;color:#8b8f96;",
      "font-weight:700;font-variant-numeric:tabular-nums}",
      ".dime-veil-now-kind{flex:none;padding:1px 7px;border-radius:9px;",
      "background:rgba(139,92,246,.12);color:#7c5cd6;",
      "font-size:10px;font-weight:700}",
      ".dime-veil-now-elapsed{margin-left:auto;flex:none;font-size:11px;",
      "color:#909399;font-variant-numeric:tabular-nums}",
      ".dime-veil-now-code{margin-top:7px;font-size:13px;font-weight:700;",
      "color:#1f2d3d;font-variant-numeric:tabular-nums;",
      "white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      ".dime-veil-now-name{margin-top:3px;font-size:12px;color:#5b616b;",
      "line-height:1.5;display:-webkit-box;-webkit-line-clamp:2;",
      "-webkit-box-orient:vertical;overflow:hidden}",
      /* v4.14「这一条到底在补什么」：危害名做成小标签，一眼看清是哪几项 */
      ".dime-veil-now-detail{margin-top:7px;display:flex;flex-wrap:wrap;",
      "align-items:center;gap:5px;font-size:11px;line-height:1.5;color:#6b7280}",
      ".dime-veil-now-detail.is-empty{display:none}",
      ".dime-veil-now-detail .k{flex:none;color:#909399}",
      ".dime-veil-now-detail .tag{flex:none;padding:1px 7px;border-radius:6px;",
      "background:rgba(59,130,246,.1);color:#3b6fd4;font-weight:600;",
      "white-space:nowrap}",
      ".dime-veil-now-detail .tag.is-stage{background:rgba(34,197,94,.12);",
      "color:#199e59}",
      ".dime-veil-now-detail .more{color:#a0a4ab}",
      ".dime-veil-now-phase{margin-top:8px;padding-top:8px;",
      "border-top:1px dashed rgba(139,92,246,.2);display:flex;",
      "align-items:center;gap:6px;font-size:12px;color:#4b5563;min-width:0}",
      ".dime-veil-now-phase::before{content:\"\";flex:none;width:6px;height:6px;",
      "border-radius:50%;background:#8b5cf6;",
      "animation:dimeHudPulse 1.2s ease-in-out infinite}",
      ".dime-veil-now-phase.is-idle{color:#909399}",
      ".dime-veil-now-phase.is-idle::before{background:#c0c4cc;animation:none}",
      ".dime-veil-now-v{min-width:0;white-space:nowrap;overflow:hidden;",
      "text-overflow:ellipsis}",
      ".dime-veil-now.is-done .dime-veil-now-code,",
      ".dime-veil-now.is-done .dime-veil-now-name,",
      ".dime-veil-now.is-done .dime-veil-now-detail{display:none}",
      // 矮屏（笔记本 768/900 高）缩一圈：环小一点，把高度留给明细列表
      "@media (max-height:800px){",
      ".dime-veil-ring-wrap,.dime-veil-ring{width:104px;height:104px}",
      ".dime-veil-pct{font-size:24px}",
      ".dime-veil-now{margin-top:10px}",
      ".dime-veil-now-name{-webkit-line-clamp:1}",
      "}",
      ".dime-veil-listhead{display:flex;justify-content:space-between;",
      "margin:14px 3px 6px;font-size:11px;color:#909399}",
      // v4.12 明细列表吃掉卡片剩余高度（原来死限 34vh，小屏时把上面几行挤出去）
      ".dime-veil-log{flex:1 1 0;min-height:88px;text-align:left;",
      "padding:2px 8px 2px 0;overflow-y:auto;overscroll-behavior:contain;",
      /* v4.16 有得滚就要看得出能滚：给一条细滚动条，别让人以为到底了 */
      "scrollbar-width:thin;scrollbar-color:rgba(139,92,246,.32) transparent}",
      ".dime-veil-log::-webkit-scrollbar{width:6px}",
      ".dime-veil-log::-webkit-scrollbar-track{background:transparent}",
      ".dime-veil-log::-webkit-scrollbar-thumb{",
      "background:rgba(139,92,246,.28);border-radius:4px}",
      ".dime-veil-log::-webkit-scrollbar-thumb:hover{",
      "background:rgba(139,92,246,.5)}",
      ".dime-veil-row{display:flex;align-items:flex-start;gap:9px;",
      "padding:7px 3px;font-size:12px;color:#606266;",
      "animation:dimeVeilRowIn .3s ease both}",
      "@keyframes dimeVeilRowIn{from{opacity:0;transform:translateY(-4px)}",
      "to{opacity:1;transform:none}}",
      ".dime-veil-row+.dime-veil-row{",
      "border-top:1px solid rgba(31,45,61,.05)}",
      ".dime-veil-row .mark{flex:none;width:15px;line-height:1.35;",
      "text-align:center;font-weight:700}",
      ".dime-veil-row-main{flex:1 1 auto;min-width:0}",
      ".dime-veil-row-top{display:flex;align-items:center;gap:7px;min-width:0}",
      ".dime-veil-row .idx{flex:none;color:#c0c4cc;font-size:11px;",
      "font-variant-numeric:tabular-nums}",
      ".dime-veil-row .code{flex:0 1 auto;min-width:0;color:#1f2d3d;",
      "font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap;",
      "overflow:hidden;text-overflow:ellipsis}",
      ".dime-veil-row .kind{flex:none;padding:1px 6px;border-radius:6px;",
      "background:rgba(31,45,61,.05);color:#8b8f96;font-size:10px;font-weight:700}",
      // 结论单独占第二行：改了什么（新增哪几项危害、在岗状态改成什么）才看得清
      ".dime-veil-row .info{margin-top:2px;color:#8b8f96;font-size:11px;",
      "line-height:1.5;word-break:break-word;",
      "display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;",
      "overflow:hidden}",
      ".dime-veil-row .ms{flex:none;margin-left:auto;color:#b0b4ba;",
      "font-size:10px;font-variant-numeric:tabular-nums}",
      ".dime-veil-row.is-saved .mark{color:#67c23a}",
      ".dime-veil-row.is-skipped .mark{color:#e6a23c}",
      ".dime-veil-row.is-failed .mark{color:#f56c6c}",
      ".dime-veil-empty{padding:10px 3px;font-size:12px;color:#c0c4cc}",
      ".dime-veil-stop{pointer-events:auto;margin-left:8px;flex:none;",
      "padding:8px 18px;border:none;border-radius:9px;cursor:pointer;",
      "font-size:13px;font-weight:600;color:#fff;",
      "background:linear-gradient(135deg,#8b5cf6,#3b82f6);",
      "box-shadow:0 8px 22px rgba(99,102,241,.32);",
      "transition:transform .18s ease,box-shadow .18s ease}",
      ".dime-veil-stop:hover{transform:translateY(-1px);",
      "box-shadow:0 12px 28px rgba(99,102,241,.42)}",
      ".dime-veil-stop:active{transform:translateY(0)}",
      // v4.11 结束态不再自动消失：换成这颗按钮，等人看完点掉
      ".dime-veil-confirm{pointer-events:auto;margin-left:8px;flex:none;",
      "padding:8px 20px;border:none;border-radius:9px;cursor:pointer;",
      "font-size:13px;font-weight:700;color:#fff;",
      "background:linear-gradient(135deg,#22c55e,#0ea5e9);",
      "box-shadow:0 8px 22px rgba(34,197,94,.32);",
      "transition:transform .18s ease,box-shadow .18s ease}",
      ".dime-veil-confirm:hover{transform:translateY(-1px);",
      "box-shadow:0 12px 28px rgba(34,197,94,.42)}",
      ".dime-veil-confirm:active{transform:translateY(0)}"
    ].join("");
  }

  function showBatchVeil(total, composeText) {
    ensureBatchVeilStyle();

    if (batchHud.veil?.isConnected) batchHud.veil.remove();

    const el = document.createElement("div");
    const head = [
      '<div class="dime-veil-blob b1"></div>',
      '<div class="dime-veil-blob b2"></div>',
      '<div class="dime-veil-grid"></div>',
      '<div class="dime-veil-scan"></div>',
      '<div class="dime-veil-topbar">',
      '<div class="dime-veil-topbar-fill" data-hud="bar"></div>',
      "</div>",
      '<div class="dime-veil-card">',
      '<div class="dime-veil-head">',
      '<span class="dime-veil-dot"></span>',
      '<span class="dime-veil-title" data-hud="title">正在静默核对补齐</span>',
      `<span class="dime-veil-compose" data-hud="compose">${composeText || ""}</span>`,
      '<span class="dime-veil-timer" data-hud="timer">用时 0.0 秒</span>',
      '<button class="dime-veil-stop" type="button" data-hud="stop">',
      "停止批量处理",
      "</button>",
      "</div>"
    ];

    const body = [
      '<div class="dime-veil-body">',
      '<div class="dime-veil-ring-wrap">',
      '<svg class="dime-veil-ring" viewBox="0 0 120 120">',
      "<defs>",
      '<linearGradient id="dime-veil-ring-grad" x1="0" y1="0" x2="1" y2="1">',
      '<stop offset="0%" stop-color="#8b5cf6"></stop>',
      '<stop offset="55%" stop-color="#3b82f6"></stop>',
      '<stop offset="100%" stop-color="#22d3ee"></stop>',
      "</linearGradient>",
      "</defs>",
      '<circle class="dime-veil-ring-track" cx="60" cy="60" r="52"></circle>',
      '<circle class="dime-veil-ring-fill" data-hud="ring" cx="60" cy="60" r="52"></circle>',
      "</svg>",
      '<div class="dime-veil-pct" data-hud="pct">0%</div>',
      "</div>",
      `<div class="dime-veil-count"><span data-hud="done">0</span>`,
      `<small> / ${total} 已完成</small></div>`,
      '<div class="dime-veil-pipeline" data-hud="pipeline">在途 0 ｜ 待补试 0</div>',
      '<div class="dime-veil-stats">',
      '<span class="s-ok">已改好 <b data-hud="saved">0</b></span>',
      '<span class="s-skip">无需动 <b data-hud="skipped">0</b></span>',
      '<span class="s-fail">失败 <b data-hud="failed">0</b></span>',
      "</div>",
      '<div class="dime-veil-now">',
      '<div class="dime-veil-now-head">',
      '<span class="dime-veil-now-k">正在处理</span>',
      '<span class="dime-veil-now-pos" data-hud="nowpos">#-</span>',
      '<span class="dime-veil-now-kind" data-hud="nowkind">-</span>',
      '<span class="dime-veil-now-elapsed" data-hud="nowelapsed"></span>',
      "</div>",
      '<div class="dime-veil-now-code" data-hud="nowcode">正在准备……</div>',
      '<div class="dime-veil-now-name" data-hud="nowname"></div>',
      '<div class="dime-veil-now-detail is-empty" data-hud="nowdetail"></div>',
      '<div class="dime-veil-now-phase is-idle">',
      '<span class="dime-veil-now-v" data-hud="current">等待第一条开始</span>',
      "</div>",
      "</div>",
      '<div class="dime-veil-listhead">',
      "<span>最近完成</span>",
      '<span data-hud="logcount">进行中</span>',
      "</div>",
      '<div class="dime-veil-log" data-hud="log">',
      '<div class="dime-veil-empty">刚提交第一批，完成的条目会一条条出现在这里。</div>',
      "</div>",
      "</div>"
    ];

    el.id = BATCH_VEIL_ID;
    el.innerHTML = head.concat(body).join("");

    el.querySelector('[data-hud="stop"]').addEventListener("click", () => {
      if (!batchRunning || batchCancelRequested) return;

      batchCancelRequested = true;
      batchHudText("title", "正在停止，等当前套餐结束……");
    });

    document.body.appendChild(el);
    batchHud.veil = el;
    startBatchVeilTimer();
  }

  /*
   * 往运行界面的明细里追加一条。
   *
   * v4.11 起这里就是"运行界面"的主体：不再只留最近 4 条，而是一路追加、列表自己
   * 滚到底（滚动条在卡片内部，不会把整屏撑开）。每条带序号 / 套餐编码 / 队列类型 /
   * 本条结论 / 本条耗时 —— 跑的时候就能看清它在干什么、慢在哪一条。
   */
  const BATCH_VEIL_LOG_ROWS = 60;

  /* 一条从开始到结案不到 0.1 秒的，就别显示"0.0s"了，直接留空更干净 */
  function formatItemSeconds(ms) {
    const value = Number(ms) || 0;
    return value >= 100 ? (value / 1000).toFixed(1) : "";
  }

  function pushBatchHudItem(candidate, result) {
    const list = batchHud.veil?.querySelector('[data-hud="log"]');

    if (!list) return;

    const status = result?.status || "failed";
    /* v4.15：staged（已改好、待提交）在明细里与 saved 同色同勾，
       区别只写在结论那一行文字里，避免多出一种颜色让人以为出了问题。 */
    const isDone = status === "saved" || status === "staged";
    const className = isDone
      ? "is-saved"
      : status === "skipped"
        ? "is-skipped"
        : "is-failed";
    const mark = isDone ? "✓" : status === "skipped" ? "–" : "✗";
    /* v4.16 staged 允许第二行为空（没有具体改动可写时不写），
       空字符串就整行不渲染 —— 不再为了"占位"塞一句每条都一样的备注。 */
    const info = isDone
      ? result.detail || (status === "staged" ? "" : "内容已更新")
      : status === "skipped"
        ? result.note || "无需修改"
        : result.reason || "未知原因";

    const elapsedMs =
      candidate && candidate.__t0
        ? Math.max(0, Date.now() - candidate.__t0)
        : 0;

    list.querySelector(".dime-veil-empty")?.remove();

    const row = document.createElement("div");
    row.className = `dime-veil-row ${className}`;

    const markEl = document.createElement("span");
    markEl.className = "mark";
    markEl.textContent = mark;

    const idxEl = document.createElement("span");
    idxEl.className = "idx";
    idxEl.textContent = `#${batchHud.doneCount}`;

    const codeEl = document.createElement("span");
    codeEl.className = "code";
    codeEl.textContent = `${candidate.sequence || "-"} · ${candidate.code}`;

    const kindEl = document.createElement("span");
    kindEl.className = "kind";
    // v4.17 标签写"做了什么"（补岗位 / 补危害），不是"原本缺什么"
    kindEl.textContent = getBatchActionLabel(candidate.batchType);

    const infoEl = document.createElement("span");
    infoEl.className = "info";
    infoEl.textContent = info;

    const msEl = document.createElement("span");
    msEl.className = "ms";
    const msText = formatItemSeconds(elapsedMs);
    msEl.textContent = msText ? `${msText}s` : "";

    // v4.12 两行式：第一行"哪个套餐 / 什么类型 / 花多久"，第二行"具体改了什么"。
    // 挤在一行时结论会被省略号吃掉，等于白显示。
    const rowTop = document.createElement("div");
    rowTop.className = "dime-veil-row-top";
    rowTop.append(idxEl, codeEl, kindEl, msEl);

    const rowMain = document.createElement("div");
    rowMain.className = "dime-veil-row-main";
    rowMain.append(rowTop);

    if (info) rowMain.append(infoEl);

    // 排障原因（页面为什么没发请求）只放在悬停提示里，不占版面
    if (result?.detailTitle) rowMain.title = result.detailTitle;

    row.append(markEl, rowMain);
    list.appendChild(row);

    while (list.children.length > BATCH_VEIL_LOG_ROWS) {
      list.removeChild(list.firstChild);
    }

    // 跟着滚到底：看到的是最新几条，往上翻仍是完整明细
    list.scrollTop = list.scrollHeight;

    batchHudText(
      "logcount",
      `共 ${batchHud.doneCount} 条 · 已改好 ${batchHud.saved}` +
        ` · 无需动 ${batchHud.skipped} · 失败 ${batchHud.failed}`
    );
  }

  function finishBatchVeil() {
    stopBatchVeilTimer();

    const el = batchHud.veil;

    if (!el) return;

    batchHud.veil = null;
    el.classList.add("is-leaving");
    setTimeout(() => el.remove(), 520);
  }

  /* 卡片与全屏进度背景共用同一份数值，所以统一在这里取 DOM 结点。 */
  function batchHudRoots() {
    return [batchHud.veil, batchHud.el].filter(root => root?.isConnected);
  }

  function batchHudText(key, value) {
    for (const root of batchHudRoots()) {
      const node = root.querySelector(`[data-hud="${key}"]`);
      if (node && node.textContent !== value) node.textContent = value;
    }
  }

  function showBatchHud(total, composeText) {
    ensureBatchHudStyle();
    ensureBatchVeilStyle();

    for (const root of [batchHud.el, batchHud.veil]) {
      if (root?.isConnected) root.remove();
    }

    batchHud.el = null;
    batchHud.veil = null;
    batchHud.current = null;
    batchHud.total = total;
    batchHud.doneCount = 0;
    batchHud.saved = 0;
    batchHud.skipped = 0;
    batchHud.failed = 0;
    batchHud.inFlight = 0;
    batchHud.pending = 0;
    // v4.14 进度显示值也要归零，否则上一批的 100% 会被当成新一批的起点
    if (batchHud.ratioRaf) cancelAnimationFrame(batchHud.ratioRaf);
    batchHud.ratioRaf = 0;
    batchHud.shownRatio = 0;
    batchHud.ratioTarget = 0;
    batchHud.shownDone = 0;
    batchHud.detailOwner = null;

    if (fastPathEnabled) {
      // 静默直写：页面全程不可见地干活，全屏进度背景就是唯一的信息来源。
      showBatchVeil(total, composeText);
    } else {
      // 界面模拟模式要看得见弹窗，只能给角落那张小卡片。
      showBatchHudCard("核对补齐中", "正在准备……");
    }
  }

  /* 角落小卡片：界面模拟模式的主力，静默直写模式下只在批量结束后出场。 */
  function showBatchHudCard(title, summary) {
    ensureBatchHudStyle();

    if (batchHud.el?.isConnected) batchHud.el.remove();

    const total = batchHud.total || 0;
    const el = document.createElement("div");

    el.id = BATCH_HUD_ID;
    el.innerHTML = [
      '<div class="dime-hud-title">',
      '<span class="dime-hud-dot" data-hud="dot"></span>',
      `<span data-hud="title">${title}</span>`,
      '<button class="dime-hud-stop" type="button" data-hud="stop">停止</button>',
      "</div>",
      `<div class="dime-hud-count"><span data-hud="done">${batchHud.doneCount}</span>`,
      `<small> / ${total}</small></div>`,
      '<div class="dime-hud-bar"><div class="dime-hud-bar-fill" data-hud="bar"></div></div>',
      `<div class="dime-hud-current" data-hud="current">${summary || "正在准备……"}</div>`,
      '<div class="dime-hud-pipeline" data-hud="pipeline">在途 0 ｜ 待补试 0</div>',
      '<div class="dime-hud-stats">',
      `<span class="s-ok">已改好 <b data-hud="saved">${batchHud.saved}</b></span>`,
      `<span class="s-skip">无需动 <b data-hud="skipped">${batchHud.skipped}</b></span>`,
      `<span class="s-fail">失败 <b data-hud="failed">${batchHud.failed}</b></span>`,
      "</div>"
    ].join("");

    el.querySelector('[data-hud="stop"]').addEventListener("click", () => {
      if (!batchRunning || batchCancelRequested) return;

      batchCancelRequested = true;
      batchHudText("title", "正在停止……");
    });

    document.body.appendChild(el);
    batchHud.el = el;

    // 只有"结束态"才换点色：批量中的标题不能落成灰点。
    if (/完成|停止|失败|错误|出错/.test(title)) {
      const dot = el.querySelector('[data-hud="dot"]');

      if (dot) {
        dot.classList.add(
          title.includes("完成")
            ? "is-done"
            : title.includes("失败") ||
                title.includes("错误") ||
                title.includes("出错")
              ? "is-failed"
              : "is-stopped"
        );
      }
    }

    refreshBatchHudBar();
  }

  /*
   * v4.14「这一条在补什么」：把核对时算出的缺口（危害名 + 在岗状态）做成小标签。
   *
   * 只显示前 5 个危害，多出来的收成"+N 项"（悬停看全量）——这一行是"当前进度"，
   * 不是清单；清单在下面的明细里。名称直接用核对阶段的 canonical，
   * 也就是你之前看到红标的那些名字，口径一致。
   */
  const BATCH_NOW_TAG_LIMIT = 5;

  function renderBatchNowTargets(candidate) {
    const node = batchHud.veil?.querySelector('[data-hud="nowdetail"]');

    if (!node) return;

    // 同一条会分几次刷新阶段（写入表单 → 已提交），标签内容不变就别重建，
    // 免得那排小标签闪。
    if (batchHud.detailOwner === candidate) return;

    batchHud.detailOwner = candidate;
    node.textContent = "";

    const hazards = (candidate?.missing || [])
      .map(item => item?.canonical || item?.raw)
      .filter(Boolean);
    const stage = candidate?.expectedStage || "";

    if (!hazards.length && !stage) {
      node.classList.add("is-empty");
      return;
    }

    node.classList.remove("is-empty");

    const addKey = text => {
      const key = document.createElement("span");
      key.className = "k";
      key.textContent = text;
      node.appendChild(key);
    };

    if (hazards.length) {
      addKey("正在补齐");

      hazards.slice(0, BATCH_NOW_TAG_LIMIT).forEach(name => {
        const tag = document.createElement("span");
        tag.className = "tag";
        tag.textContent = name;
        tag.title = name;
        node.appendChild(tag);
      });

      if (hazards.length > BATCH_NOW_TAG_LIMIT) {
        const more = document.createElement("span");
        more.className = "more";
        more.textContent = `+${hazards.length - BATCH_NOW_TAG_LIMIT} 项`;
        more.title = hazards.slice(BATCH_NOW_TAG_LIMIT).join("、");
        node.appendChild(more);
      }
    }

    if (stage) {
      addKey(hazards.length ? "｜在岗" : "在岗状态");

      const tag = document.createElement("span");
      tag.className = "tag is-stage";
      tag.textContent = stage;
      tag.title = `在岗状态将设为「${stage}」`;
      node.appendChild(tag);
    }
  }

  function updateBatchHudCurrent(candidate, index, phase) {
    /* 记下这一条是什么时候开始动的、当前处在哪一步：
       运行界面明细行里的"本条耗时"和阶段就靠这两个字段（重试不会再改第一次的时间，
       所以看到的是这一条从头到尾花了多久）。 */
    if (candidate) {
      if (!candidate.__t0) candidate.__t0 = Date.now();
      if (phase) candidate.__phase = phase;
    }

    // v4.12 「正在处理」要能实时报"这一条已经磨了多久"，计时器每 200ms 来取一次。
    batchHud.current = candidate || null;

    if (!batchHudRoots().length) return;

    // index 可能是序号，也可能是"重试"这种文字标签。
    const position =
      typeof index === "number" && batchHud.total
        ? `#${index}/${batchHud.total}`
        : `#${index}`;

    batchHudText("nowpos", position);
    batchHudText(
      "nowkind",
      candidate?.batchType
        ? getBatchCandidateTypeLabel(candidate.batchType)
        : "-"
    );
    batchHudText(
      "nowcode",
      candidate
        ? `${candidate.sequence || "-"} · ${candidate.code || "-"}`
        : "正在准备……"
    );
    batchHudText("nowname", candidate?.packageName || "");
    // 换条就换标签：这一条要补哪几个危害、在岗改成什么
    renderBatchNowTargets(candidate);
    batchHudText("current", phase || candidate?.__phase || "处理中……");

    // 阶段行从灰色 idle 切成紫色呼吸点：说明确实有一条在跑。
    const phaseRow = batchHud.veil?.querySelector(".dime-veil-now-phase");
    if (phaseRow) phaseRow.classList.toggle("is-idle", !candidate);

    refreshBatchNowElapsed();
  }

  /* 「正在处理」右上角的"本条第 N 秒"：由 200ms 计时器驱动，结案即清零。 */
  function refreshBatchNowElapsed() {
    const candidate = batchHud.current;

    if (!candidate || !candidate.__t0) {
      batchHudText("nowelapsed", "");
      return;
    }

    const seconds = (Date.now() - candidate.__t0) / 1000;
    batchHudText("nowelapsed", `本条第 ${seconds.toFixed(1)} 秒`);
  }

  /*
   * 进度几何（v4.14 重做）。
   *
   * 老公式有两个毛病，他 2026-10-29 直接看出来了：「一开始走得非常慢，最后突然跑满」。
   *   1) 待补试按半格算 —— 首轮被判 blocked 的条目全堆进重试队列，一条没结案，
   *      进度却靠"半格"飘到 42%，用户看到的是一段没有任何真实进展的假进度；
   *   2) 已结案只在重试阶段集中上涨，一次跳满。
   *
   * 现在的规则：
   *   - 每格权重：已结案 1.0、在途 0.6（确实在等回执）、待补试 0.1（只是排队，几乎不算）；
   *   - 显示值只会往前爬，不会因为队列变化往回退；
   *   - 目标值变化后由 rAF 补间过去（约 0.6 秒），百分比与"已完成 n"一起滚，
   *     这样即使某一段集中结案，看到的也是"一路小跑冲上去"，而不是跳字。
   */
  function paintBatchHudRatio() {
    const ratio = batchHud.shownRatio;
    const doneText = String(Math.round(batchHud.shownDone));

    for (const root of batchHudRoots()) {
      const bar = root.querySelector('[data-hud="bar"]');
      if (bar) bar.style.transform = `scaleX(${ratio})`;

      const ring = root.querySelector('[data-hud="ring"]');

      if (ring) {
        ring.style.strokeDashoffset = String(
          (BATCH_VEIL_RING_CIRCUMFERENCE * (1 - ratio)).toFixed(2)
        );
      }

      const done = root.querySelector('[data-hud="done"]');
      if (done) done.textContent = doneText;
    }

    batchHudText("pct", `${Math.round(ratio * 100)}%`);
  }

  function animateBatchHudRatio() {
    if (batchHud.ratioRaf) return;

    const step = () => {
      const rest = batchHud.ratioTarget - batchHud.shownRatio;
      const doneRest = batchHud.doneCount - batchHud.shownDone;

      // 0.09/帧：差距大的时候约 0.5~0.7 秒追上，差距小时自然停住。
      batchHud.shownRatio += rest * 0.09;
      batchHud.shownDone += doneRest * 0.09;

      if (Math.abs(rest) < 0.004 && Math.abs(doneRest) < 0.4) {
        batchHud.shownRatio = batchHud.ratioTarget;
        batchHud.shownDone = batchHud.doneCount;
        batchHud.ratioRaf = 0;
        paintBatchHudRatio();
        return;
      }

      paintBatchHudRatio();
      batchHud.ratioRaf = requestAnimationFrame(step);
    };

    batchHud.ratioRaf = requestAnimationFrame(step);
  }

  function refreshBatchHudBar({ snap = false } = {}) {
    const total = Math.max(1, batchHud.total || batchHud.doneCount || 1);
    const ongoing =
      (batchHud.inFlight || 0) * 0.6 + (batchHud.pending || 0) * 0.1;
    const computed = Math.min(
      1,
      (batchHud.doneCount + ongoing) / total
    );
    // 只进不退：待补试进队列/出队列会让 computed 抖动，显示值不能被拽回去。
    const target = Math.max(batchHud.shownRatio || 0, computed);

    batchHud.ratioTarget = target;

    if (snap) {
      if (batchHud.ratioRaf) cancelAnimationFrame(batchHud.ratioRaf);
      batchHud.ratioRaf = 0;
      batchHud.shownRatio = target;
      batchHud.shownDone = batchHud.doneCount;
      paintBatchHudRatio();
      return;
    }

    animateBatchHudRatio();
  }

  /*
   * 流水线状态：在途（已提交、等回执）+ 待补试（首轮没成、进了批末重试队列）。
   * 这两个数既让用户看得出"它在动"，也是排障的第一手线索。
   */
  function updateBatchHudPipeline(inFlight, pending) {
    batchHud.inFlight = Math.max(0, Number(inFlight) || 0);
    batchHud.pending = Math.max(0, Number(pending) || 0);

    if (!batchHudRoots().length) return;

    batchHudText(
      "pipeline",
      `在途 ${batchHud.inFlight} ｜ 待补试 ${batchHud.pending}`
    );
    refreshBatchHudBar();
  }

  function bumpBatchHudProgress(status) {
    // 计数走内存状态而不是 DOM：批量结束那一刻卡片是新建的，
    // 从 DOM 里读会把总账算丢。
    batchHud.doneCount += 1;

    if (status === "saved") batchHud.saved += 1;
    else if (status === "skipped") batchHud.skipped += 1;
    else batchHud.failed += 1;

    if (!batchHudRoots().length) return;

    /* "已完成 n" 交给补间（v4.14）：直接写数字会让 0 → 6 是一次跳字，
       跟进度环一起滚才有过渡感。 */
    batchHudText("saved", String(batchHud.saved));
    batchHudText("skipped", String(batchHud.skipped));
    batchHudText("failed", String(batchHud.failed));
    refreshBatchHudBar();
  }

  /*
   * 整批收尾。v4.6.2：跑到 100% 不再"啪"一下收场。
   *
   * 先把进度背景切成"完成态"（标题换成结果、收起停止按钮、把"正在处理"
   * 那一行换成本次汇总、圆点由呼吸变定格），原地停 2 秒让人看清结果，
   * 再淡出并把汇总交回右下角小卡片。
   */
  function finishBatchHud(title, summary, hint) {
    const veil = batchHud.veil;

    if (veil) {
      const isFailed = /失败|错误|出错/.test(title);
      const dot = veil.querySelector(".dime-veil-dot");
      const nowKey = veil.querySelector(".dime-veil-now-k");

      // 用时定格在结束这一刻，之后不再往上跳
      stopBatchVeilTimer();
      if (batchHud.startedAt) {
        batchHudText(
          "timer",
          `用时 ${((Date.now() - batchHud.startedAt) / 1000).toFixed(1)} 秒`
        );
      }

      batchHudText("title", title);
      if (summary) batchHudText("current", summary);

      /* v4.11 结束态不再自己消失：把「停止」换成「确认并关闭」，
         屏幕上的明细原样留着，等你看完手动点掉。 */
      veil.querySelector('[data-hud="stop"]')?.remove();

      const head = veil.querySelector(".dime-veil-head");

      if (head && !head.querySelector(".dime-veil-confirm")) {
        const confirm = document.createElement("button");
        confirm.type = "button";
        confirm.className = "dime-veil-confirm";
        /* v4.15 待提交时这个按钮只收自己的运行界面 —— 页面那份改动还要人在
           弹窗底部点「确定」，别让人以为关掉这个就等于完事了。 */
        confirm.textContent = hint ? "知道了" : "确认并关闭";
        confirm.title = hint
          ? "收起运行界面（页面上的改动还没有提交）"
          : "看完结论后点这里收起运行界面";
        confirm.addEventListener("click", () => finishBatchVeil());
        head.appendChild(confirm);
      }

      if (dot) {
        dot.classList.add(
          /(完成|改好)/.test(title) ? "is-done" : isFailed ? "is-failed" : "is-stopped"
        );
      }

      if (nowKey) nowKey.textContent = "处理结果";

      /* 「正在处理」收成结果态：编码/套餐名那两行已无意义（最后一条容易
         被当成"还有一条在跑"），藏掉；"本条第 N 秒"清零；阶段点停止呼吸。 */
      batchHud.current = null;
      batchHudText("nowpos", "");
      batchHudText("nowkind", "");
      batchHudText("nowelapsed", "");
      veil.querySelector(".dime-veil-now")?.classList.add("is-done");
      veil.querySelector(".dime-veil-now-phase")?.classList.add("is-idle");

      // 收尾了，"在途/待补试"已经没有意义：正常收场就是两个 0，
      // 中途叫停则更糟——会挂着上一批的残数。这里统一换成一句定论。
      batchHud.inFlight = 0;
      batchHud.pending = 0;

      const total = batchHud.total || batchHud.doneCount;

      // 待提交时这一行改成醒目提示条（橙色底），不能和"在途 0 ｜ 待补试 0"
      // 那种灰字混在一起 —— 那是工程计数，这是"你接下来要做什么"。
      veil
        .querySelector(".dime-veil-pipeline")
        ?.classList.toggle("is-warn", Boolean(hint));

      batchHudText(
        "pipeline",
        hint ||
          (title.includes("完成")
            ? `本批 ${total} 个已全部过完`
            : `已处理 ${batchHud.doneCount}/${total} 个，其余未动`)
      );

      /* 在途/待补试清零后要让环自己爬到终点（不是 snap）：
         收尾这一刻如果"啪"跳到 100%，前面那 0.5 秒的补间就白做了。 */
      refreshBatchHudBar();

      return;
    }

    showBatchHudCard(title, summary);
    scheduleBatchHudCardDismiss();
  }

  /* 结果汇总卡片：收起"停止"按钮，留 3.6 秒看清后自己淡掉。 */
  function scheduleBatchHudCardDismiss() {
    const el = batchHud.el;

    if (!el) return;

    el.querySelector('[data-hud="stop"]')?.remove();

    setTimeout(() => {
      el.classList.add("is-leaving");
      setTimeout(() => {
        el.remove();
        if (batchHud.el === el) batchHud.el = null;
      }, 500);
    }, 3600);
  }

  function findFastPathDialogCancelButton() {
    const dialog = findVisibleEditDialogs()[0];
    if (!dialog) return null;

    const wanted = strictKey("取消");

    return (
      [...dialog.querySelectorAll("button")].find(button =>
        strictKey(button.innerText || button.textContent).includes(wanted)
      ) || null
    );
  }

  function handleFastPathHoldClick(event) {
    if (!fastPathHold.active) return;

    const button = event.target?.closest?.("button");
    if (!button || button !== findFastPathDialogCancelButton()) return;

    // 在捕获阶段拦下，页面自己的"取消"处理不会执行，
    // 因此不会在保存途中把表单清空。
    event.preventDefault();
    event.stopPropagation();

    if (batchRunning && !batchCancelRequested) {
      batchCancelRequested = true;

      updateBatchProgress(
        "正在停止，请等待当前套餐结束",
        [
          "已收到停止请求（来自弹窗里的“取消”）",
          "当前套餐完成或报错后停止。"
        ].join("\n")
      );
    }
  }

  function beginFastPathHold(vm) {
    if (fastPathHold.active || !FAST_PATH.holdDialogAcrossBatch) return;

    const descriptor = Object.getOwnPropertyDescriptor(vm, "openPackage");

    if (!descriptor || !descriptor.get || !descriptor.set) return;

    fastPathHold.active = true;
    fastPathHold.vm = vm;
    fastPathHold.descriptor = descriptor;
    fastPathHold.blockedCloses = 0;

    Object.defineProperty(vm, "openPackage", {
      configurable: true,
      enumerable: descriptor.enumerable,
      get() {
        return descriptor.get.call(vm);
      },
      set(value) {
        if (fastPathHold.active && value === false) {
          fastPathHold.blockedCloses++;
          return;
        }

        descriptor.set.call(vm, value);
      }
    });

    fastPathHold.handler = handleFastPathHoldClick;
    document.addEventListener("click", fastPathHold.handler, true);
  }

  /*
   * v4.15：keepDataForSubmit = 这批改动只写进了弹窗表格、还没提交。
   * 这时候绝不能走页面的"取消"（cancelPackage）——那是把当前这条丢掉的
   * 语义；改成直接置 openPackage=false 收窗，页面内的表格数据原样留着，
   * 等用户在外层弹窗点「确定」。
   */
  async function endFastPathHold(vm, { keepDataForSubmit = false } = {}) {
    if (!fastPathHold.active) return;

    const heldVm = fastPathHold.vm || vm;
    const descriptor = fastPathHold.descriptor;

    fastPathHold.active = false;

    try {
      if (heldVm && descriptor) {
        Object.defineProperty(
          heldVm,
          "openPackage",
          descriptor
        );
      }
    } catch (_) {}

    if (fastPathHold.handler) {
      document.removeEventListener("click", fastPathHold.handler, true);
      fastPathHold.handler = null;
    }

    fastPathHold.vm = null;
    fastPathHold.descriptor = null;

    if (keepDataForSubmit) {
      /* 描述符已经还原，这里直接置 false：走的是页面"保存成功关窗"那条路，
         不经过 cancelPackage，弹窗内那份数据不会被清掉。 */
      try {
        if (heldVm && descriptor?.set) {
          descriptor.set.call(heldVm, false);
        }
      } catch (_) {}

      await waitFastPathRender(heldVm);
      return;
    }

    // 整批结束才真正关窗，整批过程中一次都不关。
    await closeFastPathDialog(heldVm);
  }

  /*
   * 换到下一个套餐后清一次表单校验状态。
   * 弹窗被复用，上一次的红色报错会留在 DOM 里，既影响观感，
   * 也会被"校验是否拦截了请求"的判定误读成这一次的报错。
   */
  async function resetFastPathFormValidation(vm) {
    try {
      vm.$refs?.packageForm?.clearValidate?.();
    } catch (_) {}

    await waitFastPathRender(vm);
  }

  function describeFastPathFailure(resolution) {
    const lines = [];

    if (resolution.unresolved.length) {
      lines.push(
        `页面危害库里找不到：${resolution.unresolved.join("、")}`
      );
    }

    resolution.ambiguous.forEach(item => {
      lines.push(
        `“${item.name}”在页面里对应多个危害（${item.candidates.join(" / ")}），无法自动确定`
      );
    });

    return lines.join("\n");
  }

  /*
   * 批量核对补齐的快速通道：流水线并发版（v4.5）。
   *
   * 与界面模拟版共享同一套候选筛选与队列顺序；提交从"逐条等回执"
   * 改成流水线：同一时刻最多 FAST_PATH.maxInFlight 个保存请求在途。
   *
   * 关键约束：页面的 packageForm 是单例，所有条目共用。
   * "editPackage 换内容 → 写表单 → 提交到请求真正发出"这一段是临界区
   * （表单校验是异步的，PUT 的 payload 在请求发出那一刻才序列化），
   * 必须串行；请求一旦发出，payload 已定型，表单立刻让给下一条，
   * 响应在途等待不占临界区。用一把 promise 锁保护临界区，
   * 并发度实际由"在途响应数"决定。
   *
   * 失败策略（红领巾 2026-10-17 拍板"批末汇总重试"）：
   *   主扫掠每条只提交一次，失败记入批末重试队列；重试阶段串行逐条
   *   补足到 FAST_PATH.maxAttempts 次，仍失败才停批（首错即停保留在
   *   重试阶段，避免系统性故障时白跑整批）。点了停止则跳过重试。
   *   名称定位不了的确定性错误不重试，直接记入报告继续跑。
   */

  function createFastPathFormLock() {
    let tail = Promise.resolve();

    return function runExclusive(fn) {
      const result = tail.then(fn, fn);
      tail = result.then(() => {}, () => {});
      return result;
    };
  }

  /*
   * 定位 + 解析：把一个候选变成"要写什么"的计划。
   * 只读数据，不碰表单；返回 null 表示本来就不缺，无需动表单。
   */
  async function prepareFastPathCandidate(vm, candidate) {
    const stageCode = candidate.expectedStage
      ? getFastPathStageCode(candidate.expectedStage)
      : "";

    if (candidate.expectedStage && !stageCode) {
      throw new Error(
        `套餐 ${candidate.code} 的在岗状态“${candidate.expectedStage}”` +
        "没有对应的页面取值，已中止"
      );
    }

    const missingNames = (candidate.missing || [])
      .map(item => item?.canonical || item?.raw)
      .filter(Boolean);

    const rowIndex = findFastPathPackageIndex(vm, candidate.code);

    if (rowIndex < 0) {
      throw new Error(`列表中找不到套餐编码 ${candidate.code}`);
    }

    const resolution = resolveFastPathHarmIds(
      vm,
      missingNames,
      vm.basepackageList[rowIndex]?.dimeBaseharmList
    );

    if (resolution.unresolved.length || resolution.ambiguous.length) {
      throw new Error(
        [
          `套餐 ${candidate.code} 的危害名称无法在页面危害库中唯一定位：`,
          describeFastPathFailure(resolution)
        ].filter(Boolean).join("\n")
      );
    }

    const plan = {
      harmIds: resolution.ids,
      stageCode,
      duplicateNames: resolution.duplicates,
      /* v4.14 id → 危害名：保存成功后要能说出"补了哪几项"，而不是只说"2 项"。
         resolution.matched 与 resolution.ids 同序（每解析出一条就各 push 一次）。 */
      harmNameById:
        resolution.ids.length === resolution.matched.length
          ? new Map(
              resolution.ids.map((id, index) => [
                String(id),
                resolution.matched[index] || ""
              ])
            )
          : new Map()
    };

    if (!plan.harmIds.length && !plan.stageCode) return null;

    return plan;
  }

  /*
   * 临界区：换内容 → 写表单 → 提交并等到请求真正发出。
   * 必须在表单锁内执行；返回 skip 表示无需提交。
   */
  async function commitFastPathCandidate(vm, candidate, plan) {
    const currentIndex = findFastPathPackageIndex(vm, candidate.code);

    if (currentIndex < 0) {
      throw new Error(`列表中找不到套餐编码 ${candidate.code}`);
    }

    const reuseDialog =
      fastPathHold.active && Boolean(vm.$refs?.packageForm);

    vm.editPackage({
      row: vm.basepackageList[currentIndex],
      $index: currentIndex
    });

    if (reuseDialog) {
      await resetFastPathFormValidation(vm);
    }

    await waitForFastPathFormReady(vm, 4000);

    // 护栏：弹窗里的套餐名称与核对时的名称不一致，说明中途被人改过，
    // 缺失清单可能已失效，跳过而不是覆盖。
    const liveName = cleanText(vm.packageForm?.packageName);

    if (
      candidate.packageName &&
      liveName &&
      strictKey(liveName) !== strictKey(candidate.packageName)
    ) {
      return {
        kind: "skip",
        note: "名称与核对时不一致，为避免写错已跳过"
      };
    }

    const applied = await applyFastPathFill(vm, plan);

    if (!applied.additions && !applied.stageChanged) {
      return { kind: "skip", note: "无需修改" };
    }

    const fired = await fireFastPathSubmit(vm, candidate.code);

    return { ...fired, applied };
  }

  /*
   * 触发页面保存并等到"请求确实发出"（payload 在这一刻已序列化定型）。
   * 不等响应——响应在锁外等，这就是流水线能并起来的原因。
   */
  async function fireFastPathSubmit(vm, code) {
    const seqBefore = fastPathTap.seq;
    const lastSentIdBefore = fastPathTap.lastSentId;

    const sentPromise = waitFastPathCondition(
      () => fastPathTap.seq > seqBefore,
      FAST_PATH.requestStartTimeoutMs
    );

    try {
      vm.submitPackageForm();
    } catch (error) {
      return {
        kind: "blocked",
        reason: `调用页面保存出错：${error?.message || String(error)}`
      };
    }

    // 两条线赛跑：请求真的发出去 vs 校验当场拦下。
    const reached = await Promise.race([
      sentPromise.then(() => "sent"),
      sleep(FAST_PATH.validationCheckDelayMs).then(() => "check")
    ]);

    if (reached === "check") {
      const validationError = getFastPathValidationError(vm);

      if (validationError) {
        const lateSent = await Promise.race([
          sentPromise,
          sleep(FAST_PATH.validationCheckDelayMs).then(() => false)
        ]);

        if (!lateSent) {
          return {
            kind: "blocked",
            reason: `表单校验未通过：${validationError}`
          };
        }
      }

      const sent = await sentPromise;

      if (!sent) {
        return { kind: "blocked", reason: describeFastPathNoRequest(vm) };
      }
    }

    return {
      kind: "sent",
      sentId:
        fastPathTap.lastSentId > lastSentIdBefore
          ? fastPathTap.lastSentId
          : seqBefore + 1
    };
  }

  async function awaitFastPathResponse(sentId, code) {
    const done = await waitFastPathCondition(
      () => fastPathTap.results.has(sentId),
      FAST_PATH.submitTimeoutMs
    );

    return {
      ...evaluateFastPathPutResult(
        done ? fastPathTap.results.get(sentId) : null
      ),
      code
    };
  }

  /*
   * 流水线主入口。返回 { stopMessage, deferredCount, serialFallback }
   * （stopMessage 空串 = 全部处理完且重试全过；后两项用于报告与排障）。
   *
   * applyResult 是"归账 + 让出一帧渲染"的异步回调（v4.5.1）：调用方对它 await，
   * 保证每条结束后浏览器真的画过一帧，HUD 进度才会实时走动。
   *
   * v4.5.2：并发提交一旦在首轮拿不到结果（复用弹窗被页面"保存中"状态占着，
   * 请求根本没发出），自动降级为逐条提交 —— 见 FAST_PATH.maxInFlight 注释。
   */
  async function runFastPathPipeline(queue, applyResult) {
    const vm = getFastPathVm();

    if (!vm) {
      return {
        stopMessage:
          "找不到页面的套餐管理组件，数据层直写不可用；请改用界面模拟模式",
        deferredCount: 0,
        serialFallback: false,
        stagedCount: 0
      };
    }

    installFastPathTap();
    beginFastPathHold(vm);
    beginFastPathGhost();

    const runExclusive = createFastPathFormLock();
    const retryQueue = [];
    let cursor = 0;
    let inFlight = 0;
    let stopMessage = "";

    // 首轮没拿到结果的条数，以及是否已降级为逐条提交（详见 FAST_PATH.maxInFlight 注释）。
    let deferredCount = 0;
    let serialFallback = false;
    /* v4.15 改动只进了弹窗表格、还没提交的条数。
       （v4.13 那一版把它当成"首轮其实已经存进去了"，是错的：这个页面在
       单位弹窗里改套餐根本不发请求，详见 lateVerifyFastPathLanding 注释。） */
    let stagedCount = 0;

    const syncPipelineHud = () =>
      updateBatchHudPipeline(inFlight, retryQueue.length);

    /*
     * 降级模式下的"让位"：等上一条回执彻底落地、页面收完加载态，
     * 再动那个整批复用的编辑弹窗。否则页面的"保存中"状态会把这次提交
     * 静默吞掉（请求不发出）⇒ 首轮全废、进度条一条不动。
     * 必须在表单锁内调用，否则等完又被别的 worker 抢在前面。
     */
    const waitSubmitSlot = async () => {
      if (!serialFallback || inFlight <= 0) return;

      const startedAt = Date.now();

      while (inFlight > 0 && Date.now() - startedAt < FAST_PATH.serializeWaitMs) {
        await sleep(40);
      }

      await sleep(FAST_PATH.serializeSettleMs);
    };

    const describeItem = candidate =>
      `${candidate.sequence || "-"} · ${candidate.code}`;

    /* v4.14 结论写具体内容：不再只说"新增危害 2 项"，而是把补了哪几项列出来。 */
    const describeApplied = (applied, candidate) => {
      if (!applied) return "内容已更新";

      const stageLabel = FAST_PATH_STAGE_CODES.find(
        ([, code]) => code === applied.stageCode
      )?.[0];
      /* 优先用"这一次真正新增的名字"（applyFastPathFill 回传）；
         拿不到时退回核对阶段的缺口名称。 */
      const names =
        applied.addedNames?.length
          ? applied.addedNames
          : (candidate?.missing || [])
              .map(item => item?.canonical || item?.raw)
              .filter(Boolean);
      const parts = [];

      if (applied.additions) {
        const shown = names.slice(0, 4);

        parts.push(
          shown.length
            ? `补危害 ${applied.additions} 项：${shown.join("、")}` +
              (names.length > shown.length
                ? ` 等 ${names.length} 项`
                : "")
            : `补危害 ${applied.additions} 项`
        );
      }

      if (applied.stageChanged && stageLabel) {
        // v4.17 与 staged 那条同口径：写"未选 → 目标值"，一眼看出做了什么
        parts.push(`在岗：未选 → ${stageLabel}`);
      }

      return parts.join(" ｜ ") || "内容已更新";
    };

    /* v4.17：第二行统一写"这一条到底做了什么"，措辞与真回执那条一致。
       只缺岗位的条目也要有第二行 —— 原来省掉了，结果整行只剩「只缺岗位」
       一个词，说的是"它原本缺什么"，他要的是"你处理了什么"（他 2026-10-29）。 */
    const describeStaged = (candidate, applied) => {
      const names =
        applied?.addedNames?.length
          ? applied.addedNames
          : (candidate?.missing || [])
              .map(item => item?.canonical || item?.raw)
              .filter(Boolean);
      const additions = applied?.additions || names.length;
      const parts = [];

      if (additions) {
        const shown = names.slice(0, 4);

        parts.push(
          shown.length
            ? `补危害 ${additions} 项：${shown.join("、")}` +
              (names.length > shown.length ? " 等" : "")
            : `补危害 ${additions} 项`
        );
      }

      /* 批量候选里 stageConflict 已被排除，进来的一定是"原来没选"，
         所以固定写"未选 → 目标值"，不编造一个读不到的原值。 */
      const stageChanged =
        applied?.stageChanged ||
        candidate?.stagePending ||
        candidate?.batchType === "combined";

      if (stageChanged && candidate?.expectedStage) {
        parts.push(`在岗：未选 → ${candidate.expectedStage}`);
      }

      return parts.join(" ｜ ");
    };

    const finishOutcome = async (candidate, evaluation, applied, attempts) => {
      if (!evaluation.ok) return false;

      batchVerifiedCodes.add(strictKey(candidate.code));

      await applyResult(candidate, {
        status: "saved",
        attempts,
        verificationMode: "network",
        detail: describeApplied(applied, candidate)
      });

      return true;
    };

    /*
     * 首轮"没抓到保存请求"时的当场对账。
     *
     * 以前这种条目直接进重试队列：先白跑一整轮（六条约 18 秒），重试时
     * applyFastPathFill 发现弹窗里已经是目标值 ⇒ 判"无需修改"，再由 v4.13
     * 的规则转记成"已改好"。那 18 秒与"进度卡着不动"的观感全是白费，
     * 所以就地读一次列表行：目标危害是不是都在这行的 dimeBaseharmList 里、
     * 在岗状态是不是已经是目标值。只放行"名称全部解析成功、且一个都不缺"
     * 的情况；读不到在岗字段、或有名称解析不了，一律返回 false 交回重试队列。
     *
     * ⚠ v4.15：这个判据只能证明"改动已经进了页面表格"，**不能证明后端收到了**。
     * 在单位编辑弹窗里改套餐时，页面本来就不发请求，行数据是页面自己合并的。
     * 因此通过时记 staged（已改好·待提交），绝不记成"已保存"。
     */
    async function lateVerifyFastPathLanding(vm, candidate) {
      const names = (candidate.missing || [])
        .map(item => item?.canonical || item?.raw)
        .filter(Boolean);

      if (!names.length && !candidate.expectedStage) return false;

      await sleep(FAST_PATH.landingSettleMs);

      const rowIndex = findFastPathPackageIndex(vm, candidate.code);

      if (rowIndex < 0) return false;

      const row = vm.basepackageList[rowIndex];

      if (!row) return false;

      const resolution = resolveFastPathHarmIds(vm, names, row.dimeBaseharmList);

      if (resolution.unresolved.length || resolution.ambiguous.length) return false;
      if (names.length && !resolution.ids.length) return false;

      const current = new Set(
        (Array.isArray(row.dimeBaseharmList) ? row.dimeBaseharmList : []).map(
          id => String(id)
        )
      );

      if (resolution.ids.some(id => !current.has(String(id)))) return false;

      if (candidate.expectedStage) {
        const want = getFastPathStageCode(candidate.expectedStage);
        const actual = String(
          row.worktype ?? row.workType ?? row.workStatus ?? ""
        );

        if (!want || !actual || actual !== String(want)) return false;
      }

      return true;
    }

    /* 首轮没拿到结果的统一去处：记一笔、切串行、进批末重试队列。 */
    const markDeferred = (candidate, reason) => {
      deferredCount++;
      serialFallback = true;
      retryQueue.push({
        candidate,
        lastReason: reason || "未知原因"
      });
      syncPipelineHud();
    };

    /* ---- 主扫掠：每条一次，最多 maxInFlight 个请求在途 ---- */
    const worker = async () => {
      while (!batchCancelRequested && !stopMessage) {
        const index = cursor++;

        if (index >= queue.length) return;

        const candidate = queue[index];

        // 定位/解析类错误（名称定位不了、列表里没这个编码）重试也不会
        // 变好：直接记入报告继续跑，不进重试队列。
        let plan;

        try {
          plan = await prepareFastPathCandidate(vm, candidate);
        } catch (error) {
          await applyResult(candidate, {
            status: "failed",
            reason: error?.message || String(error)
          });
          continue;
        }

        if (!plan) {
          await applyResult(candidate, {
            status: "skipped",
            attempts: 1,
            verificationMode: "none",
            note: "无需修改"
          });
          continue;
        }

        try {
          updateBatchHudCurrent(candidate, index + 1, "写入表单并提交……");

          const committed = await runExclusive(async () => {
            // 锁内让位：降级模式下要等上一条回执落地再动这个共用弹窗。
            await waitSubmitSlot();

            return commitFastPathCandidate(vm, candidate, plan);
          });

          if (committed.kind === "skip") {
            await applyResult(candidate, {
              status: "skipped",
              attempts: 1,
              verificationMode: "none",
              note: committed.note
            });
            continue;
          }

          if (committed.kind === "blocked") {
            /* v4.14 先别急着判失败：请求可能已经发出、只是没被认出来
               （带 id 的路径 / 走了 fetch / 回执晚于 3 秒）。就地读一次列表
               数据对账，已经到位就不再重试。

               v4.15 订正（他 2026-10-29 指出「不点确认就不会推送」）：
               这个页面在「导入体检单位」弹窗里改套餐时，页面自己的保存只是把
               改动合并进弹窗内那张表格（前端 basepackageList），**不向后端发
               请求**；真正落库要人点弹窗底部的「确定」。所以对账通过只能说明
               "改动已经写进页面表格"，绝不能记成"已保存 / 已生效"。这里记
               staged（已改好、待提交），报告与收尾一律按"还没落库"处理。 */
            if (await lateVerifyFastPathLanding(vm, candidate)) {
              stagedCount++;
              batchVerifiedCodes.add(strictKey(candidate.code));

              await applyResult(candidate, {
                status: "staged",
                attempts: 1,
                verificationMode: "staged",
                detail: describeStaged(candidate, committed.applied),
                detailTitle: committed.reason
                  ? `页面没有发出保存请求：${committed.reason}`
                  : ""
              });
              continue;
            }

            markDeferred(candidate, committed.reason);
            continue;
          }

          inFlight++;
          syncPipelineHud();
          updateBatchHudCurrent(
            candidate,
            index + 1,
            `已提交，等待回执（在途 ${inFlight}）`
          );

          const evaluation = await awaitFastPathResponse(
            committed.sentId,
            candidate.code
          );

          inFlight--;
          syncPipelineHud();

          if (
            await finishOutcome(
              candidate,
              evaluation,
              committed.applied,
              1
            )
          ) {
            continue;
          }

          markDeferred(candidate, evaluation.reason);
        } catch (error) {
          // 提交环节的瞬时错误（弹窗未就绪、表单被占用等）：交给批末重试。
          markDeferred(candidate, error?.message || String(error));
        }
      }
    };

    await Promise.all(
      Array.from(
        { length: Math.min(FAST_PATH.maxInFlight, queue.length) },
        () => worker()
      )
    );

    /* ---- 批末重试：串行逐条补足次数；仍失败则停批 ---- */
    if (!batchCancelRequested && !stopMessage && retryQueue.length) {
      let retryLeft = retryQueue.length;

      updateBatchHudPipeline(0, retryLeft);

      for (const item of retryQueue) {
        if (batchCancelRequested || stopMessage) break;

        retryLeft--;
        updateBatchHudPipeline(0, retryLeft);

        const candidate = item.candidate;
        let resolved = false;
        let lastReason = item.lastReason;

        for (
          let attempt = 2;
          attempt <= FAST_PATH.maxAttempts && !resolved;
          attempt++
        ) {
          try {
            updateBatchHudCurrent(
              candidate,
              "重试",
              `第 ${attempt - 1}/${FAST_PATH.maxAttempts - 1} 次补试……`
            );

            const plan = await prepareFastPathCandidate(vm, candidate);

            if (!plan) {
              await applyResult(candidate, {
                status: "skipped",
                attempts: attempt,
                verificationMode: "none",
                note: "无需修改"
              });
              resolved = true;
              break;
            }

            const committed = await runExclusive(async () => {
              await waitSubmitSlot();

              return commitFastPathCandidate(vm, candidate, plan);
            });

            if (committed.kind === "skip") {
              /* v4.13 订正「处理了两遍、最后全判成无需处理」这个现象：
                 这条之所以在这里，是因为首轮没拿到保存结果。重试时
                 applyFastPathFill 报"无需修改"，说明弹窗表单里已经包含目标
                 危害/岗位 —— 首轮的改动确实写进去了。

                 v4.15 再订正一次语义：写进去 ≠ 提交了。这个页面在单位弹窗里
                 改套餐本来就不发请求，所以这里只能记 staged（已改好·待提交），
                 不能记"已保存"，否则又会出现"报告全绿、其实一条没提交"。 */
              const landedByFirstSubmit = committed.note === "无需修改";

              if (landedByFirstSubmit) {
                stagedCount++;
                // 与正常保存成功的条目同等对待：后续 runCheck 不再重复核对它。
                batchVerifiedCodes.add(strictKey(candidate.code));
              }

              await applyResult(
                candidate,
                landedByFirstSubmit
                  ? {
                      status: "staged",
                      attempts: attempt,
                      verificationMode: "staged",
                      /* v4.16：第二行只写这条具体改了什么；这里走的是重试路径，
                         拿不到 applied（首轮就已写进去），按缺口信息回推。 */
                      detail: describeStaged(candidate),
                      detailTitle: lastReason
                        ? `页面没有发出保存请求：${lastReason}`
                        : ""
                    }
                  : {
                      status: "skipped",
                      attempts: attempt,
                      verificationMode: "none",
                      note: committed.note
                    }
              );
              resolved = true;
              break;
            }

            if (committed.kind === "blocked") {
              lastReason = committed.reason || "未知原因";
            } else {
              const evaluation = await awaitFastPathResponse(
                committed.sentId,
                candidate.code
              );

              if (
                await finishOutcome(
                  candidate,
                  evaluation,
                  committed.applied,
                  attempt
                )
              ) {
                resolved = true;
                break;
              }

              lastReason = evaluation.reason || "未知原因";
            }
          } catch (error) {
            lastReason = error?.message || String(error);
            break;
          }

          if (attempt < FAST_PATH.maxAttempts) {
            await sleep(FAST_PATH.retryDelayMs);
          }
        }

        if (!resolved) {
          await applyResult(candidate, {
            status: "failed",
            reason: lastReason
          });

          stopMessage = [
            `套餐 ${describeItem(candidate)} 已自动尝试 ` +
              `${FAST_PATH.maxAttempts} 次仍未保存成功。`,
            `最后一次原因：${lastReason}`,
            "批量处理已停止，请检查该套餐。"
          ].join("\n");

          break;
        }
      }
    }

    return { stopMessage, deferredCount, serialFallback, stagedCount };
  }

  async function processOneBatchCandidate(
    candidate,
    itemIndex,
    totalItems
  ) {
    // 快速通道已升级为流水线并发（runFastPathPipeline），
    // 由 startBatchRepair 直接分流，不再经过这里。
    let lastVerification = null;

    for (
      let attempt = 1;
      attempt <= BATCH_RELIABILITY.maxPackageAttempts;
      attempt++
    ) {
      let dialog = null;

      try {
        updateBatchProgress(
          `停止批量处理（${itemIndex}/${totalItems}）`,
          [
            `当前套餐：${candidate.sequence || "-"} · ${candidate.code}` +
            `｜${getBatchCandidateTypeLabel(candidate.batchType)}`,
            `处理轮次：${attempt}/${BATCH_RELIABILITY.maxPackageAttempts}`,
            "正在打开编辑弹窗……"
          ].join("\n")
        );

        dialog =
          await openEditDialogForBatch(candidate);

        const fillResult = await fillDialogForBatch(
          dialog,
          candidate,
          itemIndex,
          totalItems
        );

        if (!fillResult.changed) {
          await closeDialogWithoutSave(dialog);
          return {
            status: "skipped",
            attempts: attempt,
            verificationMode: "none"
          };
        }

        updateBatchProgress(
          `停止批量处理（${itemIndex}/${totalItems}）`,
          [
            `当前套餐：${candidate.sequence || "-"} · ${candidate.code}` +
            `｜${getBatchCandidateTypeLabel(candidate.batchType)}`,
            `处理轮次：${attempt}/${BATCH_RELIABILITY.maxPackageAttempts}`,
            "表单已稳定，正在点击“确定”……"
          ].join("\n")
        );

        const submitResult =
          await submitEditDialogForBatch(
            dialog,
            candidate.code
          );
        dialog = null;

        await sleep(
          BATCH_RELIABILITY.afterSubmitCooldownMs
        );

        const verificationDecision =
          decideBatchVerification(
            fillResult,
            submitResult,
            attempt
          );

        if (!verificationDecision.shouldVerify) {
          if (fillResult.combinedChange) {
            batchCombinedAcceptedCount++;
          }

          batchVerifiedCodes.add(
            strictKey(candidate.code)
          );

          return {
            status: "saved",
            attempts: attempt,
            verificationMode: "fast",
            verificationReason:
              verificationDecision.reason
          };
        }

        updateBatchProgress(
          `停止批量处理（${itemIndex}/${totalItems}）`,
          [
            `当前套餐：${candidate.sequence || "-"} · ${candidate.code}` +
            `｜${getBatchCandidateTypeLabel(candidate.batchType)}`,
            verificationDecision.mode === "audit"
              ? "正在执行低风险抽检……"
              : "正在执行保存后复核……",
            verificationDecision.reason
          ].join("\n")
        );

        lastVerification =
          await verifyBatchCandidatePersisted(
            candidate,
            itemIndex,
            totalItems,
            attempt
          );

        if (lastVerification.verified) {
          if (fillResult.combinedChange) {
            batchCombinedAcceptedCount++;
          }

          batchVerifiedCodes.add(
            strictKey(candidate.code)
          );

          return {
            status: "saved",
            attempts: attempt,
            verificationMode:
              verificationDecision.mode,
            verificationReason:
              verificationDecision.reason
          };
        }

        // 只有“危害+岗位”组合操作抽检失败时，
        // 后续组合操作才切换严格复核；危害单独或岗位单独仍走快速通道。
        if (
          verificationDecision.mode ===
          "combined-audit"
        ) {
          batchStrictCombinedVerification = true;
        }

        if (
          attempt <
          BATCH_RELIABILITY.maxPackageAttempts
        ) {
          updateBatchProgress(
            `停止批量处理（${itemIndex}/${totalItems}）`,
            [
              `当前套餐：${candidate.sequence || "-"} · ${candidate.code}` +
            `｜${getBatchCandidateTypeLabel(candidate.batchType)}`,
              verificationDecision.mode ===
                "combined-audit"
                ? "组合操作抽检发现保存不完整，后续组合操作切换严格复核"
                : "后台复核发现仍有未写入内容",
              "准备只补齐剩余内容并自动重试",
              lastVerification.remainingHazards.length
                ? `剩余危害：${lastVerification.remainingHazards.join("、")}`
                : "",
              lastVerification.stagePending
                ? `岗位状态仍为空，应为“${lastVerification.expectedStage}”`
                : ""
            ].filter(Boolean).join("\n")
          );

          await sleep(BATCH_RELIABILITY.retryDelayMs);
        }
      } catch (error) {
        if (
          dialog?.isConnected &&
          isVisibleElement(dialog)
        ) {
          try {
            await closeDialogWithoutSave(dialog);
          } catch (_) {}
        }

        throw error;
      }
    }

    throw new Error(
      [
        `套餐 ${candidate.code} 已自动尝试 ${BATCH_RELIABILITY.maxPackageAttempts} 次，`,
        "但保存后复核仍未完全写入。",
        lastVerification?.remainingHazards?.length
          ? `剩余危害：${lastVerification.remainingHazards.join("、")}`
          : "",
        lastVerification?.stagePending
          ? `岗位状态仍为空，应为“${lastVerification.expectedStage}”`
          : "",
        "批量处理已停止，请检查该套餐。"
      ].filter(Boolean).join("\n")
    );
  }

  function getBatchCandidateType(candidate) {
    const missingCount =
      Array.isArray(candidate?.missing)
        ? candidate.missing.length
        : 0;

    const stagePending =
      candidate?.stagePending === true;

    if (stagePending && missingCount === 0) {
      return "stage-only";
    }

    if (!stagePending && missingCount > 0) {
      return "hazard-only";
    }

    return "combined";
  }

  function getBatchCandidateTypeLabel(type) {
    return {
      "stage-only": "只缺岗位",
      "hazard-only": "只缺危害",
      combined: "岗位和危害都缺"
    }[type] || "其他";
  }

  /* v4.17 明细里的标签改成"这一条做了什么"。
     "只缺岗位"说的是它原本缺什么（是他 2026-10-29 指出的问题：
     日志该回答"你处理了什么"）；"正在处理"那一块仍然用上面那套
     "只缺…"，因为那里说的是"接下来要做什么"，语义本来就不同。 */
  function getBatchActionLabel(type) {
    return {
      "stage-only": "补岗位",
      "hazard-only": "补危害",
      combined: "补岗位·补危害"
    }[type] || "补内容";
  }

  function buildOrderedBatchQueue(candidates) {
    const typeOrder = {
      "stage-only": 0,
      "hazard-only": 1,
      combined: 2
    };

    return candidates
      .map((candidate, originalIndex) => {
        const batchType =
          getBatchCandidateType(candidate);

        return {
          ...candidate,
          batchType,
          originalIndex
        };
      })
      .sort((left, right) => {
        const typeDifference =
          typeOrder[left.batchType] -
          typeOrder[right.batchType];

        if (typeDifference) {
          return typeDifference;
        }

        // 同组内保持网页原始顺序，避免套餐位置来回跳动。
        return (
          left.originalIndex -
          right.originalIndex
        );
      });
  }

  function countBatchQueueTypes(queue) {
    const counts = {
      "stage-only": 0,
      "hazard-only": 0,
      combined: 0
    };

    queue.forEach(candidate => {
      const type = candidate.batchType;
      if (type in counts) counts[type]++;
    });

    return counts;
  }


  /*
   * v4.15：这个页面不点弹窗底部的「确定」就不会提交，改好的东西只停在弹窗表格里。
   * 这里记住"还有多少条没提交"，用户一点确定/保存/提交就解除提醒
   * （不判断成败——宁可少提醒，也不要反复弹窗打扰）。
   */
  function watchSubmitConfirmClick() {
    if (watchSubmitConfirmClick.installed) return;

    watchSubmitConfirmClick.installed = true;

    document.addEventListener(
      "click",
      event => {
        const button = event.target?.closest?.("button");

        if (!button) return;

        const text = cleanText(button.innerText || button.textContent);

        if (/^(确定|保存|提交)$/.test(text)) {
          setTimeout(() => {
            unsubmittedChangeCount = 0;
          }, 1200);
          return;
        }

        /* 点了「取消」：页面会把这一批回滚掉，右侧不能还挂着"已核对通过"。
           清掉已验证标记，下次核对就会老实报出还缺什么。 */
        if (/^(取消|关闭)$/.test(text)) {
          setTimeout(() => {
            if (!unsubmittedChangeCount) return;

            unsubmittedChangeCount = 0;
            batchVerifiedCodes.clear();
            showToast("这一批改动已随「取消」回滚");
          }, 1200);
        }
      },
      true
    );
  }

  /*
   * v4.15：改完不提交等于白改，光写字提示不够 —— 直接把页面底部那个
   * 「确定」按钮圈出来（呼吸光圈 + 滚进视野），点过或 12 秒后自己消失。
   * 只加一个类，不替用户点，也不改按钮的任何行为。
   */
  const SUBMIT_PULSE_STYLE_ID = "dime-submit-pulse-style";
  const SUBMIT_PULSE_CLASS = "dime-submit-pulse-on";

  function highlightPageSubmitButton() {
    if (!document.getElementById(SUBMIT_PULSE_STYLE_ID)) {
      const style = document.createElement("style");

      style.id = SUBMIT_PULSE_STYLE_ID;
      style.textContent =
        "." + SUBMIT_PULSE_CLASS + "{animation:dime-submit-pulse 1.4s ease-out infinite!important;" +
        "position:relative;z-index:1}" +
        "@keyframes dime-submit-pulse{" +
        "0%{box-shadow:0 0 0 0 rgba(64,158,255,.75)}" +
        "70%{box-shadow:0 0 0 12px rgba(64,158,255,0)}" +
        "100%{box-shadow:0 0 0 0 rgba(64,158,255,0)}}";

      (document.head || document.documentElement).appendChild(style);
    }

    const button = [...document.querySelectorAll("button")].find(element => {
      if (element.closest(`#${TOOL_ID}`)) return false;
      if (!isVisibleElement(element)) return false;

      return /^(确定|保存|提交)$/.test(
        cleanText(element.innerText || element.textContent)
      );
    });

    if (!button) return;

    button.classList.add(SUBMIT_PULSE_CLASS);
    button.scrollIntoView?.({ block: "nearest", inline: "nearest" });

    const clear = () => {
      button.classList.remove(SUBMIT_PULSE_CLASS);
      button.removeEventListener("click", clear, true);
    };

    button.addEventListener("click", clear, true);
    setTimeout(clear, 12000);
  }

  async function startBatchRepair() {
    if (batchRunning) return;

    if (!hasRunCheck) {
      showToast("请先点击“开始核对”");
      return;
    }

    if (!latestBatchCandidates.length) {
      showToast("当前没有需要核对补齐的套餐");
      return;
    }

    if (findVisibleEditDialogs().length) {
      showToast("请先关闭当前编辑套餐弹窗");
      return;
    }

    /* v4.15：上一批只写进了弹窗表格、没点「确定」，再跑会把这批改动盖掉。
       只在这一个点上问一句，平时不打扰。 */
    if (unsubmittedChangeCount > 0) {
      const proceed = window.confirm(
        `上一批还有 ${unsubmittedChangeCount} 条的改动没提交` +
        "（页面上还没点「确定」）。\n" +
        "继续跑这一批会覆盖掉它们，确定要继续吗？"
      );

      if (!proceed) {
        showToast(`已取消：上一批还有 ${unsubmittedChangeCount} 条没提交`);
        return;
      }

      unsubmittedChangeCount = 0;
    }

    // 点击“批量核对补齐”后直接开始，不再弹出浏览器原生确认框。
    // 安全候选筛选、首错即停、停止按钮和保存复核仍然保留。
    const queue =
      buildOrderedBatchQueue(
        latestBatchCandidates
      );
    const queueCounts =
      countBatchQueueTypes(queue);

    const batchStartedAt = Date.now();

    batchRunning = true;
    batchCancelRequested = false;
    batchVerifiedCodes.clear();
    batchStrictCombinedVerification = false;
    batchCombinedAcceptedCount = 0;
    runButton.disabled = true;
    clearButton.disabled = true;

    updateBatchProgress(
      `停止批量处理（0/${queue.length}）`,
      [
        `已开始批量核对补齐，共 ${queue.length} 个套餐`,
        `处理顺序：只缺岗位 ${queueCounts["stage-only"]} 个` +
          ` → 只缺危害 ${queueCounts["hazard-only"]} 个` +
          ` → 两者都缺 ${queueCounts.combined} 个`,
        "正在准备第一个套餐……"
      ].join("\n")
    );

    showBatchHud(
      queue.length,
      `本批 ${queue.length} 个：只缺岗位 ${queueCounts["stage-only"]}` +
        ` · 只缺危害 ${queueCounts["hazard-only"]}` +
        ` · 两者都缺 ${queueCounts.combined}`
    );

    let savedCount = 0;
    /* v4.15 已改好、但只是写进了弹窗表格、还没提交的条数 */
    let stagedCount = 0;
    let skippedCount = 0;
    let failedCount = 0;
    let retryCount = 0;
    let networkCount = 0;
    let fastCount = 0;
    let combinedFastCount = 0;
    let reopenedCount = 0;
    let combinedAuditCount = 0;
    let completedStageOnly = 0;
    let completedHazardOnly = 0;
    let completedCombined = 0;
    let failedMessage = "";
    // v4.11 逐条结论改存结构化对象（状态 / 序号 / 编码 / 队列类型 / 结论 / 本条耗时），
    // 右侧结论卡片和纯文本复制都从这一份数据出，避免两边各写一套格式。
    const batchLogItems = [];

    let doneCount = 0;
    let fastPathDeferredCount = 0;
    let fastPathSerialFallback = false;

    // 两条处理路径（流水线 / 界面模拟）共用的结果归账（纯同步）：
    // 计数、HUD、按钮进度、逐条结论都在这里。
    const applyBatchResult = (candidate, result) => {
      doneCount++;

      const status = result.status;
      const itemElapsedMs =
        candidate && candidate.__t0
          ? Math.max(0, Date.now() - candidate.__t0)
          : 0;

      const pushItem = (noteText, noteTitle) => {
        batchLogItems.push({
          status,
          sequence: candidate.sequence || "-",
          code: candidate.code || "未识别编码",
          typeLabel: getBatchCandidateTypeLabel(candidate.batchType),
          // v4.17 结果行优先说"做了什么"，类型只在没有具体内容时兜底
          actionLabel: getBatchActionLabel(candidate.batchType),
          note: noteText || "",
          noteTitle: noteTitle || "",
          ms: itemElapsedMs
        });
      };

      /* v4.15：saved（真收到保存回执、确认落库）与 staged（只写进弹窗表格、
         等人点「确定」）都算"改好了"，进度条口径一致；统计与文案分开算。 */
      if (status === "saved" || status === "staged") {
        if (status === "staged") stagedCount++;
        else savedCount++;

        bumpBatchHudProgress("saved");
        /* v4.16 staged 没有具体改动时允许留空，右侧逐条结果改显示类型标签，
           不再每行重复同一句"已改入弹窗表格…"。 */
        pushItem(
          result.detail || (status === "staged" ? "" : "内容已更新"),
          result.detailTitle
        );

        if (candidate.batchType === "stage-only") {
          completedStageOnly++;
        } else if (
          candidate.batchType === "hazard-only"
        ) {
          completedHazardOnly++;
        } else if (
          candidate.batchType === "combined"
        ) {
          completedCombined++;
        }

        retryCount += Math.max(
          0,
          (result.attempts || 1) - 1
        );

        if (
          result.verificationMode === "network"
        ) {
          networkCount++;
        } else if (
          result.verificationMode === "staged"
        ) {
          /* v4.15 只写进了页面表格：没有请求可等，也不属于"重开场核对" */
        } else if (
          result.verificationMode === "fast"
        ) {
          fastCount++;
        } else if (
          result.verificationMode ===
          "combined-fast"
        ) {
          combinedFastCount++;
        } else {
          reopenedCount++;

          if (
            result.verificationMode ===
            "combined-audit"
          ) {
            combinedAuditCount++;
          }
        }
      } else if (status === "skipped") {
        skippedCount++;
        bumpBatchHudProgress("skipped");
        pushItem(result.note || "无需改动");
      } else {
        failedCount++;
        bumpBatchHudProgress("failed");
        pushItem(result.reason || "未知原因");
      }

      // 左侧操作区那一行状态：跑到第几条、各类各多少，一眼能看
      updateBatchProgress(
        `停止批量处理（${doneCount}/${queue.length}）`,
        `已处理 ${doneCount}/${queue.length} 个 ｜ 已改好 ${savedCount + stagedCount}` +
          (stagedCount ? `（待提交 ${stagedCount}）` : "") +
          ` ｜ 无需动 ${skippedCount} ｜ 失败 ${failedCount}`
      );

      // 运行界面的逐条明细跟着走；角落小卡片没有这张清单，函数里自会跳过。
      pushBatchHudItem(candidate, result);
    };

    // 归账 + 让出一帧渲染。批量期间主线程被页面重绘占满，浏览器没机会刷新
    // HUD，表现就是"进度条运行期间不动、结束才一次性跳满"；每条处理完让一帧，
    // 进度才会实时走动（代价 ≈ 每条 +1 帧，约 16ms）。
    const applyBatchResultAndYield = (candidate, result) => {
      applyBatchResult(candidate, result);

      return yieldToPaintFrame();
    };

    try {
      if (fastPathEnabled) {
        // 流水线并发：最多 maxInFlight 个保存请求同时在途，
        // 失败项批末串行重试；stopMessage 非空 = 重试仍失败已停批。
        const pipelineOutcome = await runFastPathPipeline(
          queue,
          applyBatchResultAndYield
        );

        failedMessage = pipelineOutcome.stopMessage;
        fastPathDeferredCount = pipelineOutcome.deferredCount;
        fastPathSerialFallback = pipelineOutcome.serialFallback;
      } else {
        for (let index = 0; index < queue.length; index++) {
          if (batchCancelRequested) break;

          const candidate = queue[index];

          updateBatchHudCurrent(candidate, index + 1);

          try {
            const result = await processOneBatchCandidate(
              candidate,
              index + 1,
              queue.length
            );

            await applyBatchResultAndYield(candidate, result);
          } catch (error) {
            bumpBatchHudProgress("failed");
            failedMessage = [
              `停止于第 ${index + 1}/${queue.length} 个套餐`,
              `${candidate.sequence || "-"} · ${candidate.code}`,
              error.message || String(error)
            ].join("\n");
            break;
          }
        }
      }
    } finally {
      const batchElapsedMs = Date.now() - batchStartedAt;
      const processedCount = savedCount + skippedCount;
      const elapsedText =
        `总耗时 ${(batchElapsedMs / 1000).toFixed(1)} 秒` +
        (processedCount
          ? `（已处理 ${processedCount} 个套餐，平均 ${(
              batchElapsedMs /
              processedCount /
              1000
            ).toFixed(2)} 秒/个）`
          : "");

      batchRunning = false;
      runButton.disabled = false;
      clearButton.disabled = false;

      const stoppedByUser =
        batchCancelRequested && !failedMessage;

      const outcomeKind = failedMessage
        ? "failed"
        : stoppedByUser
          ? "stopped"
          : "done";

      const outcomeTitle =
        outcomeKind === "failed"
          ? "批量核对补齐已停止"
          : outcomeKind === "stopped"
            ? "批量核对补齐已按你的要求停止"
            : stagedCount
              ? "批量改好了，等你点「确定」提交"
              : "批量核对补齐完成";

      /* ----------------------------------------------------------------
       * 结论只写"使用者需要知道的事"：
       *   改了几个 / 没改几个 / 失败几个 / 花了多久 / 为什么停 / 要不要复查。
       *
       * v4.11 重写：原来那一大段里混着"整批共用一个编辑弹窗，省下 N 次关闭重建"
       * "单项修改快速通过 N 个""组合操作抽检 N 个""队列按……处理"这类工程内部口径，
       * 看不懂也没用，真正的结论被淹在中间。这些一律不进结论（计数仍在代码里维护），
       * 这里只留人能直接读懂的句子。运行界面里的逐条明细才是"全量"，这里只标结论。
       * ---------------------------------------------------------------- */
      const reportNotes = [];

      if (outcomeKind === "stopped") {
        reportNotes.push({
          type: "warn",
          text:
            `你中途点了停止：${doneCount}/${queue.length} 个已处理完，` +
            `其余 ${Math.max(0, queue.length - doneCount)} 个没动。`
        });
      }

      if (failedMessage) {
        reportNotes.push({
          type: "danger",
          text: `出错停下：${failedMessage.replace(/\n+/g, "；")}`
        });
      }

      /* v4.15 最重要的一条，必须排在最前面：
         这个页面在「导入体检单位」弹窗里改套餐时，页面自己的保存只把改动
         合并进弹窗内那张表格，不往后端发请求 —— 真正的提交是人点弹窗底部
         的「确定」。所以"改好了"和"提交了"是两件事，且不提交等于白改。 */
      if (stagedCount) {
        reportNotes.push({
          type: "warn",
          text:
            `${stagedCount} 个的改动已经写进弹窗里那张表，但还没提交：` +
            "请在页面底部点一次「确定」；点「取消」会把这一批全部作废。"
        });
      }

      if (fastPathDeferredCount && !stagedCount) {
        reportNotes.push({
          type: "warn",
          text:
            `有 ${fastPathDeferredCount} 个第一次没等到保存回执，` +
            "已自动重新提交并通过。"
        });
      }

      if (failedCount) {
        reportNotes.push({
          type: "danger",
          text:
            `有 ${failedCount} 个套餐没有改成功，` +
            `原因见下面逐条结果里标「失败」的那几行。`
        });
      }

      const batchReport = {
        kind: outcomeKind,
        title: outcomeTitle,
        stats: [
          {
            key: "saved",
            label: stagedCount ? "已改好·待提交" : "已改好",
            value: String(savedCount + stagedCount)
          },
          { key: "skipped", label: "无需动", value: String(skippedCount) },
          { key: "failed", label: "失败", value: String(failedCount) },
          {
            key: "cost",
            label: "总耗时",
            value: `${(batchElapsedMs / 1000).toFixed(1)} 秒`
          }
        ],
        summaryLine: elapsedText,
        notes: reportNotes,
        items: batchLogItems
      };

      batchCancelRequested = false;

      /* 记下"还没提交"的条数：开始下一批前会拿它提醒一次（点过「确定」就自动清零）。 */
      unsubmittedChangeCount = stagedCount;

      if (stagedCount) watchSubmitConfirmClick();

      // 整批结束（正常结束、停止或报错都走这里）：
      // 恢复弹窗的关闭能力，把整批共用着的那一次弹窗真正关掉，
      // 并解除弹窗隐身（先关窗再解除，关窗动画也不会被看见）。
      //
      // v4.15：如果这批改动还没提交，关窗方式要换掉 —— 不能走页面"取消"，
      // 否则等于替用户把这一批点掉了。
      await endFastPathHold(getFastPathVm(), {
        keepDataForSubmit: stagedCount > 0
      });
      endFastPathGhost();

      const submitHint = stagedCount
        ? `这 ${stagedCount} 条的改动还在弹窗里：请在页面底部点一次「确定」，` +
          "点「取消」会全部作废"
        : "";

      finishBatchHud(
        failedMessage
          ? "批量核对补齐已停止（出错）"
          : stoppedByUser
            ? "已按要求停止"
            : stagedCount
              ? "改好了，待你点「确定」"
              : "批量核对补齐完成",
        [
          `已改好 ${savedCount + stagedCount} · 无需动 ${skippedCount}`,
          failedCount ? ` · 失败 ${failedCount}` : "",
          ` · 用时 ${(batchElapsedMs / 1000).toFixed(1)} 秒`
        ].join(""),
        submitHint
      );

      /* 待提交时父弹窗本来就开着，这里不用再等弹窗消失（省 2.5 秒空等）。 */
      if (!stagedCount) {
        try {
          await waitForNoVisibleEditDialog(2500);
        } catch (_) {}
      }

      runCheck({ preserveBatchVerified: true });

      /* 重新核对会清空右侧结果区，所以结论卡片放在这之后补进去：
         位置在结果区最上面 —— 先看结论，再看还剩下哪些差异要处理。 */
      renderBatchReportCard(batchReport);

      /* 最后一件事：把页面底部那个「确定」圈出来。改完不点它，一切都是白改。 */
      if (stagedCount) highlightPageSubmitButton();
    }
  }

  /*
   * v4.11 批量结论卡片（右侧「核对结果」顶部）。
   *
   * 取代了左侧那块 220px 高的纯文本框：宽度够、能滚、能折叠逐条清单，
   * 而且不会像原来那样一跑完就把结论挤在角落里看不清。
   * 「复制报告」给的是同一份结论的纯文本，方便贴到群里或填记录。
   */
  function buildBatchReportText(report) {
    if (!report) return "";

    const statusText = {
      saved: "已改好",
      staged: "已改好",
      skipped: "无需动",
      failed: "失败"
    };

    return [
      report.title,
      report.stats
        .map(stat => `${stat.label} ${stat.value}`)
        .join(" ｜ "),
      ...report.notes.map(note => note.text),
      report.items.length ? "逐条结果（按完成顺序）：" : "",
      ...report.items.map(item =>
        [
          `${statusText[item.status] || "失败"}｜${item.sequence} · ${item.code}`,
          item.note
            ? `（${item.note}）`
            : item.actionLabel || item.typeLabel
              ? `（${item.actionLabel || item.typeLabel}）`
              : "",
          formatItemSeconds(item.ms)
            ? ` ${formatItemSeconds(item.ms)} 秒`
            : ""
        ].join("")
      ),
      report.summaryLine
    ].filter(Boolean).join("\n");
  }

  function renderBatchReportCard(report) {
    if (!report) return;
    if (!resultsBox) return;

    const card = document.createElement("section");
    card.className = `batch-report is-${report.kind}`;
    card.dataset.resultSection = "batch-report";

    const head = document.createElement("div");
    head.className = "batch-report-head";

    const title = document.createElement("span");
    title.className = "batch-report-title";
    title.textContent = report.title;

    const copyButton = document.createElement("button");
    copyButton.type = "button";
    copyButton.className = "batch-report-copy";
    copyButton.textContent = "复制报告";
    copyButton.addEventListener("click", () => {
      copyText(buildBatchReportText(report));
      showToast("报告已复制");
    });

    head.append(title, copyButton);

    const stats = document.createElement("div");
    stats.className = "batch-report-stats";

    report.stats.forEach(stat => {
      const box = document.createElement("div");
      box.className = `batch-report-stat ${stat.key}`;

      const label = document.createElement("span");
      label.className = "batch-report-stat-label";
      label.textContent = stat.label;

      const value = document.createElement("strong");
      value.className = "batch-report-stat-value";
      value.textContent = stat.value;

      box.append(label, value);
      stats.appendChild(box);
    });

    card.append(head, stats);

    if (report.notes.length) {
      const notes = document.createElement("div");
      notes.className = "batch-report-notes";

      report.notes.forEach(note => {
        const line = document.createElement("div");
        line.className = `batch-report-note ${note.type || ""}`.trim();
        line.textContent = note.text;
        notes.appendChild(line);
      });

      card.appendChild(notes);
    }

    if (report.items.length) {
      const list = document.createElement("details");
      list.className = "batch-report-list";
      list.open = true;

      const listHead = document.createElement("summary");
      listHead.innerHTML = `
        <span>逐条结果（按完成顺序）</span>
        <span class="result-group-count">${report.items.length} 个套餐</span>
      `;
      list.appendChild(listHead);

      const rows = document.createElement("div");
      rows.className = "batch-report-rows";

      report.items.forEach(item => {
        const row = document.createElement("div");
        /* v4.15：staged（已改好、待提交）沿用 saved 的绿色标签，
           差别写在结论文字里 —— 别多出一种颜色让人以为出了问题。 */
        row.className =
          `batch-report-row is-${item.status === "staged" ? "saved" : item.status}`;

        const tag = document.createElement("span");
        tag.className = "tag";
        tag.textContent =
          item.status === "saved" || item.status === "staged"
            ? "已改好"
            : item.status === "skipped"
              ? "无需动"
              : "失败";

        const who = document.createElement("span");
        who.className = "who";
        who.textContent = `${item.sequence} · ${item.code}`;
        who.title = `${item.typeLabel}｜${item.sequence} · ${item.code}`;

        const why = document.createElement("span");
        why.className = "why";
        /* v4.16 没有具体改动时显示"这条做了什么"（补岗位 / 补危害），
           而不是空白，也不再重复那句统一备注。 */
        why.textContent = item.note || item.actionLabel || item.typeLabel || "";
        why.title = item.noteTitle || why.textContent;

        const ms = document.createElement("span");
        ms.className = "ms";
        const msText = formatItemSeconds(item.ms);
        ms.textContent = msText ? `${msText}s` : "";

        row.append(tag, who, why, ms);
        rows.appendChild(row);
      });

      list.appendChild(rows);
      card.appendChild(list);
    }

    const foot = document.createElement("div");
    foot.className = "summary-quiet-note";
    foot.style.margin = "0 10px 10px";
    foot.textContent = report.summaryLine;
    card.appendChild(foot);

    resultsBox.insertBefore(card, resultsBox.firstChild);
  }

  function renderResults(
    differences,
    unresolvedEntries,
    stageIssues,
    parseErrors
  ) {
    resultsBox.innerHTML = "";

    latestMismatchByCode = new Map(
      differences
        .filter(item => strictKey(item.code))
        .map(item => [
          strictKey(item.code),
          {
            ...item,
            missing: item.packageOnly
          }
        ])
    );

    latestMissingNames = [...new Set(
      differences.flatMap(item =>
        item.packageOnly.map(hazard => hazard.canonical)
      )
    )];


    copyAllButton.style.display =
      latestMissingNames.length ? "block" : "none";

    if (differences.length) {
      const group = document.createElement("section");
      group.className = "result-group missing";
      group.dataset.resultSection = "differences";

      const header = document.createElement("div");
      header.className = "result-group-header";
      header.innerHTML = `
        <span>需要核对｜危害匹配差异</span>
        <span class="result-group-count">${differences.length} 个套餐</span>
      `;
      group.appendChild(header);

      const content = document.createElement("div");
      content.className = "result-group-content";

      differences.forEach(result => {
        const item = document.createElement("div");
        item.className = "result-item difference";

        const title = document.createElement("div");
        title.className = "result-title";
        title.textContent = [
          result.sequence ? `序号 ${result.sequence}` : "",
          result.code || "未识别套餐编码"
        ].filter(Boolean).join(" · ");
        item.appendChild(title);

        if (result.packageOnly.length) {
          const line = document.createElement("div");
          line.className = "difference-line is-missing";
          line.innerHTML = "<strong>匹配缺失</strong><div>套餐名称中存在，但危害因素栏未选择：</div>";

          const list = document.createElement("div");
          list.className = "result-copy-list";
          result.packageOnly.forEach(hazard => {
            list.appendChild(makeCopyButton(hazard.canonical, false));
          });

          line.appendChild(list);
          item.appendChild(line);
        }

        if (result.cellOnly.length) {
          const line = document.createElement("div");
          line.className = "difference-line is-extra";
          line.innerHTML = "<strong>危害多出</strong><div>套餐名称中未包含，但危害因素栏已选择：</div>";

          const list = document.createElement("div");
          list.className = "result-copy-list";
          result.cellOnly.forEach(hazard => {
            list.appendChild(makeCopyButton(hazard.canonical, false));
          });

          line.appendChild(list);
          item.appendChild(line);
        }

        item.title = "点击定位到对应套餐";
        item.addEventListener("click", () => scrollToResult(result));
        content.appendChild(item);
      });

      group.appendChild(content);

      if (latestMissingNames.length) {
        copyAllButton.textContent =
          `复制全部缺失名称（${latestMissingNames.length}）`;
        copyAllButton.style.display = "block";
        group.appendChild(copyAllButton);
      }

      resultsBox.appendChild(group);
    }

    renderMappingModule(unresolvedEntries);

    if (stageIssues.length) {
      const details = document.createElement("details");
      details.className = "result-group unknown";
      details.dataset.resultSection = "stage";

      const summary = document.createElement("summary");
      summary.innerHTML = `
        <span>在岗状态提示（点击展开）</span>
        <span class="result-group-count">${stageIssues.length} 个套餐</span>
      `;
      details.appendChild(summary);

      const content = document.createElement("div");
      content.className = "result-group-content";

      stageIssues.forEach(result => {
        const item = document.createElement("div");
        item.className = "result-item unknown";

        const title = document.createElement("div");
        title.className = "result-title";
        title.textContent = [
          result.sequence ? `序号 ${result.sequence}` : "",
          result.code || "未识别套餐编码"
        ].filter(Boolean).join(" · ");

        const detail = document.createElement("div");
        detail.className = "result-detail";
        detail.textContent = result.message;

        item.appendChild(title);
        item.appendChild(detail);
        item.addEventListener("click", () => scrollToResult(result));
        content.appendChild(item);
      });

      details.appendChild(content);
      resultsBox.appendChild(details);
    }

    if (parseErrors.length) {
      const details = document.createElement("details");
      details.className = "result-group parse-error";
      details.dataset.resultSection = "parse";

      const summary = document.createElement("summary");
      summary.innerHTML = `
        <span>无法解析的套餐（点击展开）</span>
        <span class="result-group-count">${parseErrors.length} 个</span>
      `;
      details.appendChild(summary);

      const content = document.createElement("div");
      content.className = "result-group-content";

      parseErrors.forEach(result => {
        const item = document.createElement("div");
        item.className = "result-item parse-error";

        const title = document.createElement("div");
        title.className = "result-title";
        title.textContent = [
          result.sequence ? `序号 ${result.sequence}` : "",
          result.code || "未识别套餐编码"
        ].filter(Boolean).join(" · ");

        const detail = document.createElement("div");
        detail.className = "result-detail";
        detail.textContent = result.message;

        item.appendChild(title);
        item.appendChild(detail);
        item.addEventListener("click", () => scrollToResult(result));
        content.appendChild(item);
      });

      details.appendChild(content);
      resultsBox.appendChild(details);
    }

    renderRuleManager();
  }

  function runCheck(options = {}) {
    const preserveBatchVerified =
      options?.preserveBatchVerified === true;

    if (!preserveBatchVerified) {
      batchVerifiedCodes.clear();
    }

    hasRunCheck = true;
    removeExistingMarks();
    resultsBox.innerHTML = "";
    copyAllButton.style.display = "none";
    setSummary("正在读取当前页面套餐……", "running");

    const packageTables = findPackageTables();

    if (!packageTables.length) {
      setSummary(
        "没有找到包含“套餐名称”和“危害因素”的已加载表格。\n请先展开单位的套餐列表，再运行核对。",
        "error"
      );
      return;
    }

    let scannedCount = 0;
    let matchedCount = 0;
    let packageMissingPackageCount = 0;
    let cellExtraPackageCount = 0;
    let suspectCount = 0;

    const differences = [];
    const stageIssues = [];
    const parseErrors = [];
    const unresolvedMap = new Map();
    const batchCandidates = [];

    for (const table of packageTables) {
      const info = table.headerInfo;

      for (
        let rowIndex = 0;
        rowIndex < table.rows.length;
        rowIndex++
      ) {
        const row = table.rows[rowIndex];
        const cells = getDirectCells(row);

        if (
          cells.length <= Math.max(
            info.packageIndex,
            info.hazardIndex
          )
        ) {
          continue;
        }

        const packageCell = cells[info.packageIndex];
        const hazardCell = cells[info.hazardIndex];
        const stageCell =
          info.stageIndex >= 0
            ? cells[info.stageIndex]
            : null;

        const packageName = cleanText(
          packageCell?.innerText ||
          packageCell?.textContent
        );

        if (!packageName) continue;

        const resultBase = {
          row,
          rowIndex,
          tableRoot: table.tableRoot,
          packageCell,
          hazardCell,
          stageCell,
          packageName,
          code:
            info.codeIndex >= 0
              ? cleanText(
                  cells[info.codeIndex]?.innerText ||
                  cells[info.codeIndex]?.textContent
                )
              : "",
          sequence:
            info.sequenceIndex >= 0
              ? cleanText(
                  cells[info.sequenceIndex]?.innerText ||
                  cells[info.sequenceIndex]?.textContent
                )
              : ""
        };

        const packageResult =
          extractPackageHazards(packageName);

        // 名称中没有可识别在岗状态的套餐不参与本工具核对。
        if (packageResult.skipped) {
          continue;
        }

        scannedCount++;

        const verifiedByFreshDialog =
          batchVerifiedCodes.has(
            strictKey(resultBase.code)
          );

        // 批量保存后已经重新打开编辑弹窗确认数据真实存在。
        // 若底层列表没有自动刷新，不再用旧列表数据重复报错。
        if (verifiedByFreshDialog) {
          matchedCount++;
          continue;
        }

        if (packageResult.error) {
          const result = {
            ...resultBase,
            message: packageResult.error
          };

          parseErrors.push(result);
          markParseError(row, packageCell, packageResult.error);
          continue;
        }

        const cellHazards = extractCellHazards(hazardCell);
        const comparison = compareHazardLists(
          packageResult.hazards,
          cellHazards
        );

        /*
         * 只写了合并条目的一部分：不自动补全、也不拆成两个独立危害。
         * 这一段整体当成「名称异常」交给人工 —— 跳过差异判定，
         * 否则会因为这一整段没进比对而误报「危害多出」。
         */
        const suspectHazards =
          packageResult.suspectHazards || [];

        /*
         * 合并条目写在一侧、另一侧只录了其中几项分项：
         * 不再单设「写法不一致」——照实报，名称有系统没有的算缺失，
         * 系统有名称没有的算多出，两边各自列清楚，由人来统一写法。
         */
        if (suspectHazards.length) {
          suspectCount++;

          markStageIssue(
            hazardCell,
            suspectHazards
              .map(suspect =>
                "名称异常｜「" +
                suspect.raw +
                "」按一个整体看，不拆分；系统整条名称是「" +
                suspect.composite +
                "」，缺「" +
                suspect.missing.join("、") +
                "」—— 请确认是有意省略还是漏写"
              )
              .join("；")
          );
        } else if (!comparison.isMatched) {
          const result = {
            ...resultBase,
            packageHazards: packageResult.hazards,
            cellHazards,
            packageOnly: comparison.packageOnly,
            cellOnly: comparison.cellOnly
          };

          differences.push(result);

          if (comparison.packageOnly.length) {
            packageMissingPackageCount++;
          }

          if (comparison.cellOnly.length) {
            cellExtraPackageCount++;
          }

          markDifference(
            row,
            hazardCell,
            comparison.packageOnly,
            comparison.cellOnly
          );
        }

        // “完全匹配”必须同时满足：
        // 标准危害双向一致、没有未处理名称、没有疑似漏写。
        if (
          comparison.isMatched &&
          packageResult.unresolvedHazards.length === 0 &&
          !suspectHazards.length
        ) {
          matchedCount++;
        }

        const cellRawKeys = new Set(
          cellHazards.map(item => strictKey(item.raw))
        );

        packageResult.unresolvedHazards.forEach(hazard => {
          const key = strictKey(hazard.raw);
          const sameRawInCell = cellRawKeys.has(key);
          const bestCandidate =
            getBestSimilarityCandidate(hazard.raw);

          /*
           * 固定分流规则：
           * 1. 第一个横杠后的“+”分隔内容全部逐项判断；
           * 2. 明确排除项或已维护无关内容在解析阶段剥离；
           * 3. 标准名称或已维护别名进入正式核对；
           * 4. 其余未识别名称无条件进入“名称处理”。
           *
           * 相似度只负责排列候选，不再决定是否将名称归入无关内容。
           */
          const targetMap = unresolvedMap;

          if (!targetMap.has(key)) {
            targetMap.set(key, {
              raw: hazard.raw,
              occurrences: [],
              sameRawInCellCount: 0,
              bestCandidate
            });
          }

          const entry = targetMap.get(key);
          entry.occurrences.push(resultBase);

          if (
            bestCandidate &&
            (
              !entry.bestCandidate ||
              bestCandidate.score > entry.bestCandidate.score
            )
          ) {
            entry.bestCandidate = bestCandidate;
          }

          if (sameRawInCell) {
            entry.sameRawInCellCount++;
          }

        });

        // 已经进入内置或自定义无关规则的内容不再出现在普通提示中。
        // 检查阶段和性别内容也只用于解析，不作为无关内容反复提醒。

        const expectedStage =
          resolveDialogStageName(packageResult.stage);

        const currentStage = cleanText(
          stageCell?.innerText ||
          stageCell?.textContent
        );

        let stageMessage = "";

        if (packageResult.stage && !expectedStage) {
          stageMessage =
            `套餐名称中的检查阶段“${packageResult.stage}”无法对应系统选项`;
        } else if (expectedStage && stageCell && !currentStage) {
          stageMessage =
            `套餐名称应为“${expectedStage}”，当前在岗状态为空`;
        } else if (
          expectedStage &&
          stageCell &&
          currentStage &&
          strictKey(currentStage) !== strictKey(expectedStage)
        ) {
          stageMessage =
            `套餐名称应为“${expectedStage}”，当前为“${currentStage}”`;
        }

        if (stageMessage) {
          const stageResult = {
            ...resultBase,
            message: stageMessage
          };

          stageIssues.push(stageResult);
          markStageIssue(stageCell || packageCell, stageMessage);
        }

        const stagePending = Boolean(
          expectedStage && !currentStage
        );
        const stageConflict = Boolean(
          expectedStage &&
          currentStage &&
          strictKey(currentStage) !== strictKey(expectedStage)
        );
        const stageUnsupported = Boolean(
          packageResult.stage && !expectedStage
        );

        const canBatchSafely = Boolean(
          resultBase.code &&
          packageResult.unresolvedHazards.length === 0 &&
          comparison.cellOnly.length === 0 &&
          !stageConflict &&
          !stageUnsupported &&
          (
            comparison.packageOnly.length > 0 ||
            stagePending
          )
        );

        if (canBatchSafely) {
          batchCandidates.push({
            code: resultBase.code,
            sequence: resultBase.sequence,
            packageName,
            missing: comparison.packageOnly,
            expectedStage,
            stagePending
          });
        }
      }
    }

    const unresolvedEntries = [...unresolvedMap.values()]
      .sort((a, b) =>
        b.occurrences.length - a.occurrences.length ||
        a.raw.localeCompare(b.raw, "zh-CN")
      );

    latestBatchCandidates = batchCandidates;

    renderResults(
      differences,
      unresolvedEntries,
      stageIssues,
      parseErrors
    );

    scheduleEnhanceDialogs();

    renderSummaryOverview({
      scannedCount,
      matchedCount,
      packageMissingPackageCount,
      cellExtraPackageCount,
      unresolvedNameCount: unresolvedEntries.length,
      suspectCount,
      stageIssueCount: stageIssues.length,
      parseErrorCount: parseErrors.length,
      batchCandidateCount: batchCandidates.length
    });
  }

  const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

  /*
   * 停靠方向（左 / 右）记在本地；展开与否不记 —— 每次打开页面都从"收起的竖条"开始。
   */
  const DOCK_SIDE_KEY = "dime-hazard-dock-side-v1";
  let dockSide = "right";
  let panelOpen = false;

  /*
   * v4.10.4 面板尺寸记忆：宽度（拖左/右边缘）与上下占比（拖中间横条）。
   * 0 表示"没设过，用样式表里的默认值"，这样换机器、换分辨率也不会被旧值卡住。
   */
  const PANEL_WIDTH_KEY = "dime-hazard-panel-width-v1";
  const SIDE_HEIGHT_KEY = "dime-hazard-side-h-v1";

  function readSavedNumber(key, min, max) {
    try {
      const value = Number(localStorage.getItem(key));
      if (Number.isFinite(value) && value >= min && value <= max) return value;
    } catch (_) {}
    return 0;
  }

  function rememberNumber(key, value) {
    try {
      if (value) localStorage.setItem(key, String(value));
      else localStorage.removeItem(key);
    } catch (_) {}
  }

  let customWidth = readSavedNumber(PANEL_WIDTH_KEY, 280, 1400);
  let sideHeight = readSavedNumber(SIDE_HEIGHT_KEY, 90, 4000);

  if (customWidth) tool.style.setProperty("--dime-hazard-panel-w", customWidth + "px");
  if (sideHeight) {
    tool.style.setProperty("--dime-hazard-side-h", sideHeight + "px");
    tool.style.setProperty("--dime-hazard-side-max", "none");
  }

  /*
   * 展开 = 把页面内容整块推走：给 #app 让出与面板等宽的 padding，
   * 二层页面的 dialog / drawer 容器同样收窄，弹窗就跟页面一起左移，不会被面板压住。
   */
  function updatePageReserve() {
    const root = document.documentElement;
    const isLeft = dockSide === "left";
    syncNarrowClass();
    root.classList.toggle("dime-hazard-push-right", panelOpen && !isLeft);
    root.classList.toggle("dime-hazard-push-left", panelOpen && isLeft);

    const width = panelOpen ? Math.round(tool.getBoundingClientRect().width) : 0;
    if (width > 0) root.style.setProperty("--dime-hazard-reserve", width + "px");
    else root.style.removeProperty("--dime-hazard-reserve");

    updatePanelPlacement();
  }

  /*
   * 展开时如果页面上正好开着编辑弹窗（日常的二层页面），就把面板贴到弹窗同侧边缘，
   * 宽度不够就缩窄 —— 弹窗不动、也不被盖住。没有弹窗时清掉内联样式，回到 CSS 的贴边位置。
   */
  function updatePanelPlacement() {
    if (!panelOpen) return;

    let dialogRect = null;

    if (typeof findVisibleEditDialogs === "function") {
      const dialog = findVisibleEditDialogs()[0];
      if (dialog) {
        const rect = dialog.getBoundingClientRect();
        if (rect.width >= 300 && rect.height >= 200) dialogRect = rect;
      }
    }

    if (!dialogRect) {
      tool.style.width = "";
      tool.style.left = "";
      tool.style.right = "";
      return;
    }

    const gap = 10;
    const isLeft = dockSide === "left";
    const baseWidth = customWidth
      ? clamp(customWidth, 300, Math.max(360, window.innerWidth - 320))
      : Math.min(420, Math.max(330, Math.round(window.innerWidth * 0.24)));
    const rightLimit = Math.max(330, window.innerWidth - 8);

    let width = baseWidth;
    let left = isLeft
      ? dialogRect.left - gap - width
      : dialogRect.right + gap;

    if (!isLeft && left + width > rightLimit) {
      width = Math.max(330, rightLimit - left - 4);
      if (left + width > rightLimit) left = Math.max(8, rightLimit - width);
    }
    if (isLeft && left < 8) {
      width = Math.max(330, Math.min(baseWidth, dialogRect.left - gap - 12));
      left = Math.max(8, dialogRect.left - gap - width);
    }

    tool.style.width = Math.round(width) + "px";
    tool.style.left = Math.round(left) + "px";
    tool.style.right = "auto";
  }

  function clearPageReserve() {
    const root = document.documentElement;
    root.classList.remove("dime-hazard-push-left", "dime-hazard-push-right");
    root.style.removeProperty("--dime-hazard-reserve");
  }

  function applyDockSide(side) {
    if (side === "left" || side === "right") dockSide = side;

    const isLeft = dockSide === "left";
    tool.classList.toggle("dock-left", isLeft);
    tool.classList.toggle("dock-right", !isLeft);
    launcher.classList.toggle("dock-left", isLeft);
    launcher.classList.toggle("dock-right", !isLeft);

    dockSideButtons.forEach(button => {
      button.classList.toggle("is-active", button.dataset.dockSide === dockSide);
    });

    updatePageReserve();
  }

  function readDockSide() {
    try {
      const saved = localStorage.getItem(DOCK_SIDE_KEY);
      if (saved === "left" || saved === "right") dockSide = saved;
    } catch (_) {}
    applyDockSide(dockSide);
  }

  function saveDockSide() {
    try {
      localStorage.setItem(DOCK_SIDE_KEY, dockSide);
    } catch (_) {}
  }

  /* ===== v4.10.4 拖动：左右调宽（边缘那条感应带）+ 上下调占比（中间横条） ===== */
  const panelResizeHandle = tool.querySelector(".tool-resize-handle");
  const splitterBar = tool.querySelector(".tool-splitter");
  const toolSideColumn = tool.querySelector(".tool-side");
  const toolBodyBox = tool.querySelector(".tool-body");

  function startDrag(event, onMove, onEnd) {
    event.preventDefault();
    const move = moveEvent => onMove(moveEvent);
    const up = () => {
      document.removeEventListener("mousemove", move, true);
      document.removeEventListener("mouseup", up, true);
      onEnd();
    };
    document.addEventListener("mousemove", move, true);
    document.addEventListener("mouseup", up, true);
  }

  if (panelResizeHandle) {
    panelResizeHandle.addEventListener("mousedown", event => {
      if (event.button !== 0) return;
      const startX = event.clientX;
      const startWidth = tool.getBoundingClientRect().width;
      const isLeft = dockSide === "left";
      /* 最宽不超过窗口的 62%，也不把页面挤到 320px 以下 */
      const maxWidth = Math.max(360, Math.min(1000, window.innerWidth - 320));

      tool.classList.add("is-resizing");
      startDrag(event, moveEvent => {
        const delta = isLeft
          ? moveEvent.clientX - startX
          : startX - moveEvent.clientX;
        customWidth = Math.round(clamp(startWidth + delta, 300, maxWidth));
        tool.style.setProperty("--dime-hazard-panel-w", customWidth + "px");
        updatePageReserve();
      }, () => {
        tool.classList.remove("is-resizing");
        customWidth = Math.round(tool.getBoundingClientRect().width);
        rememberNumber(PANEL_WIDTH_KEY, customWidth);
      });
    });

    /* 双击边缘 = 宽度复位 */
    panelResizeHandle.addEventListener("dblclick", () => {
      customWidth = 0;
      tool.style.removeProperty("--dime-hazard-panel-w");
      rememberNumber(PANEL_WIDTH_KEY, 0);
      updatePageReserve();
    });
  }

  if (splitterBar && toolSideColumn && toolBodyBox) {
    splitterBar.addEventListener("mousedown", event => {
      if (event.button !== 0) return;
      const startY = event.clientY;
      const startHeight = toolSideColumn.getBoundingClientRect().height;

      tool.style.setProperty("--dime-hazard-side-max", "none");
      tool.classList.add("is-split-dragging");
      startDrag(event, moveEvent => {
        const maxHeight = Math.max(
          140,
          toolBodyBox.getBoundingClientRect().height - 150
        );
        sideHeight = Math.round(
          clamp(startHeight + moveEvent.clientY - startY, 110, maxHeight)
        );
        tool.style.setProperty("--dime-hazard-side-h", sideHeight + "px");
      }, () => {
        tool.classList.remove("is-split-dragging");
        sideHeight = Math.round(toolSideColumn.getBoundingClientRect().height);
        rememberNumber(SIDE_HEIGHT_KEY, sideHeight);
      });
    });

    /* 双击横条 = 占比复位（回到 44vh） */
    splitterBar.addEventListener("dblclick", () => {
      sideHeight = 0;
      tool.style.removeProperty("--dime-hazard-side-h");
      tool.style.removeProperty("--dime-hazard-side-max");
      rememberNumber(SIDE_HEIGHT_KEY, 0);
    });
  }

  /* 面板里的「−」= 收起成竖条，和点竖条展开是一对 */
  function setCollapsed(collapsed) {
    if (collapsed) hideToolPanel();
    else showToolPanel();
  }

  function toggleCollapsed() {
    setCollapsed(panelOpen);
  }

  referenceButtons.forEach(button => {
    button.addEventListener("click", () => {
      activeReferencePanel = button.dataset.referencePanel;
      updateReferencePanelVisibility();

      requestAnimationFrame(() => {
        settingsView.scrollTop = 0;
      });
    });
  });

  settingsButtons.forEach(button => {
    button.addEventListener("click", () => {
      tool.classList.remove("is-collapsed");
      openSettings();
    });
  });

  settingsBackButton?.addEventListener("click", closeSettings);

  runButton.addEventListener("click", () => runCheck());
  miniRunButton?.addEventListener("click", () => runCheck());

  dockSideButtons.forEach(button => {
    button.addEventListener("click", () => {
      applyDockSide(button.dataset.dockSide);
      saveDockSide();
    });
  });
  clearButton.addEventListener("click", () => {
    removeExistingMarks();
    resultsBox.innerHTML = "";
    latestMissingNames = [];
    latestMismatchByCode = new Map();
    latestBatchCandidates = [];
    batchVerifiedCodes.clear();
    batchStrictCombinedVerification = false;
    batchCombinedAcceptedCount = 0;
    hasRunCheck = false;
    copyAllButton.style.display = "none";
    setSummary("高亮已清除，等待核对", "normal");
    scheduleEnhanceDialogs();
  });
  copyAllButton.addEventListener("click", () => {
    if (latestMissingNames.length) copyText(latestMissingNames.join("\n"));
  });

  /*
   * 「−」= 折叠（留在页面里，只留标题条）；「×」= 收走（连标题条也不占版面，
   * 右侧浮现小胶囊叫回来）。内嵌后没有"浮窗位置"要记，只剩这两种状态。
   */
  let closingTimer = null;

  function hideToolPanel() {
    panelOpen = false;
    /* v4.18：页面让位（.22s 过渡）先起步，面板随后沿停靠侧退场 —— 不再
       「面板瞬间消失、页面还在滑」。退场动画期间面板仍留在文档里，150ms 后才真正收走。 */
    updatePageReserve();
    clearTimeout(closingTimer);
    closingTimer = null;
    if (!tool.isConnected) {
      tool.style.display = "none";
      launcher.style.display = "flex";
      launcher.title = "点击打开套餐危害因素核对工具";
      return;
    }
    tool.classList.add("is-closing");
    closingTimer = setTimeout(() => {
      closingTimer = null;
      tool.classList.remove("is-closing");
      tool.style.display = "none";
      launcher.style.display = "flex";
      launcher.title = "点击打开套餐危害因素核对工具";
    }, 150);
  }

  function showToolPanel() {
    /* 退场动画没走完就被叫回来：直接打断，从当前状态重新展开，不等它收完 */
    clearTimeout(closingTimer);
    closingTimer = null;
    tool.classList.remove("is-closing");
    mountTool();
    panelOpen = true;
    tool.style.display = "flex";
    launcher.style.display = "none";
    updatePageReserve();
  }

  function toggleToolPanel() {
    if (panelOpen) hideToolPanel();
    else showToolPanel();
  }


  function destroyTool() {
    if (destroyed) return;
    destroyed = true;
    clearTimeout(closingTimer);
    closingTimer = null;
    clearTimeout(enhanceTimer);
    dialogObserver?.disconnect();
    mountObserver.disconnect();
    panelWidthObserver.disconnect();
    clearPageReserve();
    window.removeEventListener("keydown", swallowEscapeKey, true);
    window.removeEventListener("keyup", swallowEscapeKey, true);
    removeExistingMarks();
    document.querySelectorAll("." + AUTO_PANEL_CLASS).forEach(element => element.remove());
    launcher.remove();
    tool.remove();
    style.remove();
    if (window[GLOBAL_KEY]?.destroy === destroyTool) delete window[GLOBAL_KEY];
  }

  edgeCollapseButton?.addEventListener("click", event => {
    event.preventDefault();
    event.stopPropagation();
    toggleCollapsed();
  });
  dragHandle.addEventListener("dblclick", event => {
    if (event.target.closest(".tool-header-button")) return;
    toggleCollapsed();
  });

  /*
   * v4.10.3 ESC 屏蔽：这页里 ESC 一按就把整层（甚至整页）退出去，很容易误触。
   * 直接在最外层拦掉，不让它冒到页面的键盘处理去。
   * 万一真需要退回，按住 Alt + ESC 仍可放行。
   */
  function swallowEscapeKey(event) {
    if (event.key !== "Escape" && event.key !== "Esc" && event.keyCode !== 27) {
      return;
    }
    if (event.altKey) return;
    event.stopImmediatePropagation();
    event.preventDefault();
  }
  window.addEventListener("keydown", swallowEscapeKey, true);
  window.addEventListener("keyup", swallowEscapeKey, true);


  launcher.addEventListener("click", event => {
    event.preventDefault();
    event.stopPropagation();
    toggleToolPanel();
  });


  dialogObserver = new MutationObserver(scheduleEnhanceDialogs);
  dialogObserver.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["class", "style"]
  });

  window[GLOBAL_KEY] = { destroy: destroyTool };

  /* 同步做掉：默认就是"收起成竖条"，不能等一帧 —— 否则会先闪一下大面板 */
  mountTool();
  readDockSide();
  hideToolPanel();
  renderRuleManager();
  requestAnimationFrame(() => enhanceVisibleEditDialogs());
  console.log("套餐危害因素核对工具 v4.16 已加载。");
})();
