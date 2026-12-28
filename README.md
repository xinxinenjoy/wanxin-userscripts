<div align="center">

# 🧰 WanXin Userscripts

**个人维护的 Tampermonkey 用户脚本集合**

🌐 **脚本主页：[https://scripts.wanxinxin.dpdns.org](https://scripts.wanxinxin.dpdns.org)**

GitHub 作为唯一开发源，Cloudflare Pages 提供展示、安装与自动更新。

当前正式发布 **19** 个脚本 · 最近修改 **2026-12-28 16:35**

</div>

---

## 🚀 快速开始

### 1. 安装 Tampermonkey

| 浏览器 | 安装入口 |
|---|---|
| Chrome | [Crx搜搜 · Chrome版](https://www.crxsoso.com/webstore/detail/dhdgffkkebhmkfjojejmpbldmpobfkfo) |
| Edge | [Crx搜搜 · Edge版](https://www.crxsoso.com/addon/detail/iikmkjmpaadaobahmlepeloendndfphd) |
| Firefox | [Crx搜搜 · Firefox版](https://www.crxsoso.com/firefox/detail/tampermonkey) |
| 扩展聚合站 | [Crx搜搜](https://www.crxsoso.com/) |

### 2. 安装脚本

推荐进入上方 **脚本主页**，找到需要的脚本后点击 **立即安装**。

> 安装和自动更新统一使用 `https://scripts.wanxinxin.dpdns.org`，GitHub Raw 仅作为备用。

### 3. 检查更新

打开 **Tampermonkey → 管理面板 → 检查用户脚本更新**。

脚本通过元数据中的 `@version` 判断新版，并通过固定的 `@updateURL` / `@downloadURL` 自动更新。

---

## 📦 脚本列表

### 1.Game · 3 个

| 脚本 | 版本 | 修改时间 | 功能说明 | 安装 |
|---|---:|---|---|---|
| **CurseForge增强** | `4.3` | 2026-09-24 17:29 | 增强CurseForge网站的中文显示，翻译部分英文为中文，支持动态加载内容的翻译。 | [⚡ 推荐安装](https://scripts.wanxinxin.dpdns.org/hljdyxjb/game-curseforge.user.js) · [GitHub 备用](https://raw.githubusercontent.com/xinxinenjoy/wanxin-userscripts/main/publish/hljdyxjb/game-curseforge.user.js) |
| **GOW底下尖塔** | `4.3.3` | 2026-12-07 16:07 | GOW底下尖塔火把管理与节点同步工具 | [⚡ 推荐安装](https://scripts.wanxinxin.dpdns.org/hljdyxjb/game-gowdxjt.user.js) · [GitHub 备用](https://raw.githubusercontent.com/xinxinenjoy/wanxin-userscripts/main/publish/hljdyxjb/game-gowdxjt.user.js) |
| **片源挑选助手** | `1.14.1` | 2026-11-28 10:14 | 影视资源列表页自动打分（按电视/电脑/手机口径可调），挑出前 3 个版本，一键推送到 115 网盘离线（电影 / 剧集分开配目录）。 | [⚡ 推荐安装](https://scripts.wanxinxin.dpdns.org/hljdyxjb/game-pianyuan.user.js) · [GitHub 备用](https://raw.githubusercontent.com/xinxinenjoy/wanxin-userscripts/main/publish/hljdyxjb/game-pianyuan.user.js) |

### 2.Work · 16 个

| 脚本 | 版本 | 修改时间 | 功能说明 | 安装 |
|---|---:|---|---|---|
| **前台-1.1批量预约工具** | `1.19` | 2026-09-24 17:29 | 前台批量预约工具：在前台批量登记页面增加工具窗口，自动识别粘贴的14位预约单号并自动进行登记填写。同时在“已到检”页签中自动勾选“仅当日”，并在请求层强制将首次列表查询改为仅当日。 | [⚡ 推荐安装](https://scripts.wanxinxin.dpdns.org/qiantai/qiantai-piliangyuyue.user.js) · [GitHub 备用](https://raw.githubusercontent.com/xinxinenjoy/wanxin-userscripts/main/publish/qiantai/qiantai-piliangyuyue.user.js) |
| **前台-1.2基础信息修改** | `3.0.0` | 2026-12-15 16:10 | 前台登记页批量修改基础信息：①网络报告获取方式 ②从订单刷新体检类型。分院按账号权限显示并默认全部分院轮流查询；身份证号逐院查改、预约单号找到即停；批量预约单号按分院轮转。支持名单/订单号/单位+创建时间，整单重建、金额护栏、写后回读 + 操作日志确认。 | [⚡ 推荐安装](https://scripts.wanxinxin.dpdns.org/qiantai/qiantai-jichuxinxi.user.js) · [GitHub 备用](https://raw.githubusercontent.com/xinxinenjoy/wanxin-userscripts/main/publish/qiantai/qiantai-jichuxinxi.user.js) |
| **发票-1.1全局页面** | `6.79` | 2026-12-25 10:51 | 发票全局页面：优化SOA发票页面的表格布局，全局指的是通过左上角订单中心-订单开票进入的开票页面，需要自行手动维护对应的单位名称才可以正常显示。请在代码内搜索“文案替换表”自行配置。 | [⚡ 推荐安装](https://scripts.wanxinxin.dpdns.org/fapiao/fapiao-quanju.user.js) · [GitHub 备用](https://raw.githubusercontent.com/xinxinenjoy/wanxin-userscripts/main/publish/fapiao/fapiao-quanju.user.js) |
| **发票-1.2订单页面** | `1.65` | 2026-12-25 10:51 | 发票订单页面：优化SOA发票页面的表格布局，此脚本处理的是通过某个订单进入的开票页面。与全局开票脚本互不影响。 | [⚡ 推荐安装](https://scripts.wanxinxin.dpdns.org/fapiao/fapiao-dingdan.user.js) · [GitHub 备用](https://raw.githubusercontent.com/xinxinenjoy/wanxin-userscripts/main/publish/fapiao/fapiao-dingdan.user.js) |
| **扁鹊-1.10前台预约查询** | `1.9.4` | 2026-11-26 15:56 | 在 SOA 顶部工具组加一个「前台预约查询」入口：一个输入框，自动识别填的是预约单号还是身份证号；未到检一次查全部分院，已到检/已取消再按玫瑰园 → 宝龙 → 长垣 逐院查，结果按表格汇总；每行「详情」可看订单名称、本地单/全国单、健康顾问、金额与套餐项目。 | [⚡ 推荐安装](https://scripts.wanxinxin.dpdns.org/bianque/soa-qiantaiyuyue.user.js) · [GitHub 备用](https://raw.githubusercontent.com/xinxinenjoy/wanxin-userscripts/main/publish/bianque/soa-qiantaiyuyue.user.js) |
| **扁鹊-1.1首页模块排序** | `5.2` | 2026-12-20 22:47 | SOA首页模块排序：支持网页原始顺序/脚本排序两种图标方案，并支持拖拽保存、列数、模块宽度及列间距设置；自动保存当前登录态，关闭浏览器后重新打开自动恢复。 | [⚡ 推荐安装](https://scripts.wanxinxin.dpdns.org/bianque/soa-shouye.user.js) · [GitHub 备用](https://raw.githubusercontent.com/xinxinenjoy/wanxin-userscripts/main/publish/bianque/soa-shouye.user.js) |
| **扁鹊-1.2订单智能审批** | `2.26` | 2026-11-23 09:20 | SOA订单智能审批：自动推进审批流程（报价确认 / 内勤复核 / 合同 / 落单审核），合同阶段自动导入提前选择好的文件，合同模块也可单独处理；落单数据在浏览器失焦时也能自动复制。 | [⚡ 推荐安装](https://scripts.wanxinxin.dpdns.org/bianque/soa-dingdanauto.user.js) · [GitHub 备用](https://raw.githubusercontent.com/xinxinenjoy/wanxin-userscripts/main/publish/bianque/soa-dingdanauto.user.js) |
| **扁鹊-1.3体检数据查询** | `1.11.9` | 2026-09-26 11:50 | SOA体检数据：自动读取落单数据、体检汇总与三类卡数量；卡类数量/状态左键看卡片明细（自动按制卡批次带出备注）、右键跳卡池。注意：卡类查询需要账号对应权限 | [⚡ 推荐安装](https://scripts.wanxinxin.dpdns.org/bianque/soa-dingdandata.user.js) · [GitHub 备用](https://raw.githubusercontent.com/xinxinenjoy/wanxin-userscripts/main/publish/bianque/soa-dingdandata.user.js) |
| **扁鹊-1.4对账报表导出** | `1.10` | 2026-09-24 17:29 | SOA对账报表：支持自定义日期区间，突破3年的时间段限制，自动分段查询、导出。并自动对比报表与订单内的数据差异。 | [⚡ 推荐安装](https://scripts.wanxinxin.dpdns.org/bianque/soa-duizhangbaobiao.user.js) · [GitHub 备用](https://raw.githubusercontent.com/xinxinenjoy/wanxin-userscripts/main/publish/bianque/soa-duizhangbaobiao.user.js) |
| **扁鹊-1.5业绩报表辅助** | `1.3.1` | 2026-12-28 16:35 | SOA报表辅助工具：一次性查询、导出多个表格，用于处理业绩、个检、加项；另有结账统计模块（结账总金额 + 体检人数）。 | [⚡ 推荐安装](https://scripts.wanxinxin.dpdns.org/bianque/soa-baobiaodaochu.user.js) · [GitHub 备用](https://raw.githubusercontent.com/xinxinenjoy/wanxin-userscripts/main/publish/bianque/soa-baobiaodaochu.user.js) |
| **扁鹊-1.6制卡管理查询** | `0.5.11` | 2026-11-07 09:19 | 查询并汇总本年度的贵宾、邀约、核磁、CT等制卡记录，按部门/人员统计办卡进度。 | [⚡ 推荐安装](https://scripts.wanxinxin.dpdns.org/bianque/soa-zhikaguanli.user.js) · [GitHub 备用](https://raw.githubusercontent.com/xinxinenjoy/wanxin-userscripts/main/publish/bianque/soa-zhikaguanli.user.js) |
| **扁鹊-1.7订单特殊审批** | `2.2.2` | 2026-10-16 15:23 | SOA特殊审批开关：一键在「特殊审批 开」（业务员报价后不可修改订单=勾选 + 检中修改钉钉审批=不启用）与「特殊审批 关」（反之，已恢复正常）之间切换。直接发请求、不跳转页面、不弹确认框，切完自动回读校验。 | [⚡ 推荐安装](https://scripts.wanxinxin.dpdns.org/bianque/soa-neiqinshenpi.user.js) · [GitHub 备用](https://raw.githubusercontent.com/xinxinenjoy/wanxin-userscripts/main/publish/bianque/soa-neiqinshenpi.user.js) |
| **扁鹊-1.8套餐批量删除** | `1.1.7` | 2026-10-26 11:28 | SOA 订单页：列出当前订单的全部套餐/加项包，勾选后批量删除；另带「改名模式」开关（独立的改名视图：隐藏已作废/已删除的套餐，每行只留一个「改名」入口，套餐名默认只改中间段、系统前后缀原样保留，可切整串，也能单独改对外展示名），支持先暂存多条、统一提交、单条撤销/撤回原名。只在「未落单」或「已落单+检中修改」时加载；已作废与绑定关系复杂的加项包/赠送包挡在删除之外，已体检的只是不能删、仍可改名。全部直接调接口，不模拟点击。 | [⚡ 推荐安装](https://scripts.wanxinxin.dpdns.org/bianque/soa-shanchutaocan.user.js) · [GitHub 备用](https://raw.githubusercontent.com/xinxinenjoy/wanxin-userscripts/main/publish/bianque/soa-shanchutaocan.user.js) |
| **扁鹊-1.9套餐加项核对** | `1.10.0` | 2026-11-28 16:41 | SOA 订单页：核对「套餐 ↔ 绑定的包 ↔ 包内项目」。面板顶部两个页签 —— **赠送包**（默认）与**加项包**；按组展示、组头标注该组「几选几」（最少选N个/最多选N个）；加项包页签把成交价拆成「套餐价 + 加项价 = 合计」，并按最少/最多选个数给出金额区间；每条套餐 = 一张独立卡片（序号 + 套餐信息头 + 包区），长套餐名/包名的共同前缀提到顶部只说一次；包内项目**一列**竖排、**包与包之间两列并排**；面板支持 **ESC 关闭**。纯只读，不发起任何写请求。 | [⚡ 推荐安装](https://scripts.wanxinxin.dpdns.org/bianque/soa-jiaxiangbaohedui.user.js) · [GitHub 备用](https://raw.githubusercontent.com/xinxinenjoy/wanxin-userscripts/main/publish/bianque/soa-jiaxiangbaohedui.user.js) |
| **蝶美-1.1单位信息填充** | `7.9.2` | 2026-12-14 09:49 | 蝶美自动填充单位信息：按输入字段自适应填写，支持重复运行跳过、缺失字段跳过、行业/经济末级匹配、地区、单位类型、社会信用代码、企业规模及人数等字段。 | [⚡ 推荐安装](https://scripts.wanxinxin.dpdns.org/diemei/diemei-danweixinxi.user.js) · [GitHub 备用](https://raw.githubusercontent.com/xinxinenjoy/wanxin-userscripts/main/publish/diemei/diemei-danweixinxi.user.js) |
| **蝶美-1.2套餐危害核对** | `4.17.0` | 2026-12-14 09:49 | 蝶美套餐危害核对：核对套餐名称里的危害因素、在岗状态同系统实际值是否一致，差异批量补齐，结束给出逐条报告。详细用法与更新记录见工具面板里的"使用说明"。 | [⚡ 推荐安装](https://scripts.wanxinxin.dpdns.org/diemei/diemei-weihaihedui.user.js) · [GitHub 备用](https://raw.githubusercontent.com/xinxinenjoy/wanxin-userscripts/main/publish/diemei/diemei-weihaihedui.user.js) |

---

## 🧩 Tampermonkey 使用说明

<details>
<summary><strong>如何安装脚本</strong></summary>

1. 安装 Tampermonkey。
2. 打开脚本主页。
3. 点击对应脚本的 **立即安装**。
4. 在 Tampermonkey 安装页面确认后点击 **安装**。

</details>

<details>
<summary><strong>如何手动检查更新</strong></summary>

打开 Tampermonkey 管理面板，点击 **检查用户脚本更新**。

Tampermonkey 会读取 `@updateURL`，比较远程与本地 `@version`；远程版本更高时，通过 `@downloadURL` 获取新版。

</details>

<details>
<summary><strong>新版刚发布但暂时没有检测到</strong></summary>

请先等待 GitHub Actions 与 Cloudflare Pages 部署完成，再重新检查。

如果需要立即更新，也可以重新点击脚本主页中的 **立即安装** 覆盖更新。

</details>

---

## 🔄 发布架构

```text
本地修改
   ↓
GitHub main
   ↓
Build Userscripts
   ↓
publish/
   ↓
Update Userscripts README
   ├─ README.md
   └─ publish/index.html
          ↓
Cloudflare Pages
   ├─ 展示主页
   ├─ 脚本安装
   └─ Tampermonkey 自动更新

同时：README + publish/ → GitCode 备用镜像
```

---

<div align="center">

README 与脚本主页由 GitHub Actions 自动维护。

</div>
