---
name: prd-00024-publish-note
sequence: 24
description: 成稿与以前的笔记加「发布笔记」；插件编排填入小红书（create→七牛直传→ready）；短链按内容哈希与两小时过期复用；弹框出二维码。
status: partial
created: 2026-12-15T08:15:26Z
last_accepted_at: 2026-12-15T09:08:00Z
accepted_branch: prd/publish-note
accepted_commit: f252264
accepted_scope: R0
---

# PRD: 发布笔记（填入小红书）

| 属性 | 值 |
|------|----|
| 状态 | 工程：partial（见文末「工程验收状态」） |
| 范围 | 写笔记成稿底栏、成稿小图右上角、以前的笔记详情底栏；插件主进程编排网关 fills；草稿内发布记录。仅 Release 0 |
| 顺序号 | 00024 |
| 关联文档 | `docs/workflows/one-post-studio.md`、`docs/DESIGN.md`、`lib/dex-buddy-sdk.js`、`lib/dex-buddy-standalone.js`、`src/studio/static/pages/note.html`、`src/studio/static/pages/history.html`、`src/one-post/runner/`；宿主 `docs/plugin-development/models.md`（SDK 1.0.5 `bindGateway`）；网关备忘 `docs/memo/xiaohongshu-fill-integration.md`、网关 `specs/prds/prd-00018-xiaohongshu-fill.md`；宿主出口 PRD `specs/prds/prd-00025-plugin-gateway-egress.md` |
| 兄弟仓主路径参考 | 成稿「填入小红书」由插件编排；宿主只带 token 盖章转发 `/v1/plugins/*` |

无飞书需求 ID；口述需求。

## 背景与问题

运营在操作台写成一篇图文后，今天只能「复制这篇」再人手贴到小红书。网关已提供填入短链：手机扫码可到跳转页并预填发布页。宿主仓已定通用盖章出口（`bindGateway` / `gateway.request`），填入业务不得锁进宿主。

本仓 SDK 仍是接口层 `1.0.4`、独立跑 `1.0.3`，没有 `bindGateway`。契约已升到 `1.0.5` / `1.0.4`，实现时必须整文件拷贝宿主 `docs/plugin-development/snippets/` 下的 `dex-buddy-sdk.js` 与 `dex-buddy-standalone.js`（本仓不用 Python，不拷 `.py`）。

短链从 `ready` 起约两小时有效。改文案、改话题、改图或调顺序后旧链不可再用。用户需要在本机成稿上一点就能出码，并在内容未变且未过期时复用。

## 目标与非目标

### 目标（Release 0）

1. 三处入口文案一律「发布笔记」，均发布**当前整篇**（封面第一，其后各张当前选用图），不是只发被点的那一张。
2. 点发布立刻出框：「正在生成发布链接」；成功后同一框展示可扫二维码、可复制 https 短链，以及扫码提示（系统浏览器、关 Wi‑Fi 用流量、允许打开小红书）。
3. 插件主进程编排：`bindGateway` → `POST …/fills` → 本机 FormData 直传七牛 → `POST …/fills/{resourceToken}/ready`；页面只 `window.dex.call`。
4. 短链结果写入该篇草稿（内容哈希、`url`、短链 `expiresAt`）；哈希相同且未过期则直接出示，不再 create。
5. 错误提示覆盖：`NOT_ENTITLED`、`UNAUTHORIZED`、`RATE_LIMITED`、`FILE_NOT_USABLE`、`CHANNEL_NOT_READY`、`INVALID_BODY`、`NOT_FOUND` 等（见规则表）。
6. 同步 SDK 至接口层 `1.0.5` + standalone `1.0.4`，使独立跑与工作台都能走盖章出口。

### 非目标

- 在宿主实现 `xiaohongshuFills.createFill` 或任何填入业务封装。
- 页面自己 `fetch` 公网 `/v1`；插件内拼 `xhsdiscover://`（打开页由网关拼）。
- 自动替用户点小红书「发布」；无人值守连发；与捞客仓对接。
- 资料库、以前的笔记卡墙悬停小复制上增加发布。
- 恢复小图右上角「复制这张图片」进剪贴板（整篇文字仍走「复制这篇」）。
- 材料步（未成稿）出现发布按钮。
- 新增 npm 依赖做默认路径；若实现时必须加包，只把安装命令交给人执行。
- Release 2 及更高版本。

## 术语

| 术语 | 含义 |
|------|------|
| 发布笔记 | 三处入口的统一文案；动作是生成 / 复用填入短链，不是自动发帖。 |
| 填入 | 网关业务：create 草稿凭证 → 直传图 → ready 签发短链 → 手机打开跳转页预填小红书。 |
| resourceToken | create 返回的中间态 id；不是公网短链 path。 |
| 短链 | ready 成功后的 `url`；形如 `{origin}/plugins/xiaohongshu/fill/{token}`；`expiresAt` 从本次 ready 起约 2 小时。 |
| 上传草稿窗 | create 返回的 `expiresAt`；只约束上传凭证，不是短链过期。 |
| 内容哈希 | 本篇标题、正文、话题、按序选用图（相对路径 + 大小 + mtime）算出的指纹；封面在第一位。 |
| 发布记录 | 写在该篇草稿上的短链缓存：至少含哈希、`url`、短链 `expiresAt`。 |
| 盖章出口 | `bindGateway(ctx).request({ method, path, body })`；宿主只盖 Bearer 与 `X-Plugin-Id`，不跑本机买断预检。 |

## 已拍板规则

| 项 | 规则 | 状态 |
|----|------|------|
| 按钮文案 | 一律「发布笔记」 | 已定 |
| 入口 | ① 写笔记成稿底栏：`发布笔记` 近黑主按钮，`复制这篇` 改描边放左侧；② 成稿小图右上角：原复制 PNG 改为发布整篇；③ 以前的笔记详情：`复制` 与 `编辑` 之间加发布，发布为主按钮，`编辑` 改描边。卡墙悬停小复制仍只复制文字 | 已定 |
| 材料步 | 未成稿不出现发布 | 已定 |
| 编排位置 | 插件 `index.js` / runner 服务；页面 `dex.call`；禁止页面打公网 `/v1`；禁止拼 scheme | 已定 |
| SDK | 实现时拷宿主 snippets：`dex-buddy-sdk.js`（1.0.5）与 `dex-buddy-standalone.js`（1.0.4）；不拷 Python | 已定 |
| create body | `{ title, body, tags, images: [{ contentType, contentLength }] }`；`body` 不含话题；`tags` 来自 `draft.topics`，最多送前 10 个；图 1–18 张，下标 0 = 封面 | 已定 |
| 图片类型与大小 | 仅 `image/png` / `image/webp` / `image/jpeg`；单张须小于 50MB；本地不合规先拦住不打网关 | 已定 |
| 直传 | 按 `uploads[]` 本机 FormData：`token` / `key` / `file` → `uploadUrl`（七牛），不经网关 | 已定 |
| ready | `POST /v1/plugins/xiaohongshu/fills/{resourceToken}/ready`，无 body；成功才有 `url` / 短链 `expiresAt` | 已定 |
| 买断 | 本链路不先 `requireEntitlement`；买断由网关判；`NOT_ENTITLED` / `UNAUTHORIZED` 最终错误交给工作台弹层，插件框内只说明没发出去 | 已定 |
| 复用 | 哈希相同且短链 `expiresAt` 未过 → 框内直接出码，不再 create | 已定 |
| 重做 | 改标题 / 正文 / 话题 / 选用图 / 顺序，或短链过期 → 重新 create → 直传 → ready，覆盖草稿发布记录 | 已定 |
| 同稿重传 | 同一次生成内上传失败：仅允许对同一 `uploads[i].key` 在上传凭证期内重传再 ready；不因失败再 create | 已定 |
| 关框 | 生成途中关掉框：请求继续；成功则写入草稿，下次打开直接出码 | 已定 |
| 危险词 | 有未处理「不能发」不禁用按钮；框内加一句提醒，不挡生成 | 已定 |
| 二维码 | 内容 = ready 的 `url`；不新增默认 npm 依赖 | 已定 |
| 扫码提示 | 用手机系统浏览器扫；关掉 Wi‑Fi 改用流量；若询问是否打开小红书则允许 | 已定 |

### 插件框内错误短句

| code | 框内说法 |
|------|----------|
| `RATE_LIMITED` | 稍等再试 |
| `FILE_NOT_USABLE` | 有图没传上，请再点发布 |
| `CHANNEL_NOT_READY` | 通道还没准备好 |
| `INVALID_BODY` / `NOT_FOUND` | 这次没做成，请再点发布 |
| `NOT_ENTITLED` / `UNAUTHORIZED` | 没发出去（长文案与弹层交给工作台） |

### 本地先拦住（不打网关）

- 没有至少一张成功选用图
- 标题或正文为空
- 选用图超过 18 张
- 类型或大小不合规
- 话题超过 10 个：只送前 10，框内不必因此报错

## 用户与角色

| 角色 | 目标 |
|------|------|
| 写笔记的人 | 成稿后一点发布，手机扫码进小红书预填页 |
| 复盘旧稿的人 | 在「以前的笔记」详情同一动作发布，不必先点编辑 |
| 插件作者（本仓） | 在插件侧编排上传与 UI；只经盖章出口打 fills |
| 宿主 / 网关 | 盖章转发与签发短链；不承担本仓 UI |

## 功能域

| 域 | 实现指引 |
|----|----------|
| 入口 UI | `note.html` 底栏与小图按钮；`history.html` 详情底栏；对照 `docs/DESIGN.md` 底栏一颗主按钮 |
| 发布框 | 加载态「正在生成发布链接」→ 成功态二维码 + 短链 + 提示；失败态短句 + 可再点 |
| 收集载荷 | 标题、正文、`topics`→`tags`、按序本地图路径（封面优先） |
| 插件服务 | `dex.call` → runner：校验 → 哈希/复用 → `bindGateway` create → 读盘直传 → ready → 写草稿 |
| SDK | 升到 1.0.5 / 1.0.4；`tests/one-post/run.test.js` 等版本断言一并改 |
| 草稿字段 | 发布记录：`contentHash`、`url`、`expiresAt`（及实现需要的 `resourceToken` 等中间态，勿当短链） |

## 用户故事地图与版本切片

### 旅程主干

| 序 | 节点 | 说明 |
|----|------|------|
| Entry | 成稿可见或打开以前的笔记详情 | 有标题、正文、至少一张成功图 |
| 1 | 点「发布笔记」（底栏 / 小图 / 详情） | 立刻出框 |
| 2a | 哈希命中且短链未过期 | 框内直接出示二维码与短链 |
| 2b | 需新建 | 「正在生成发布链接」→ create → 直传 → ready |
| 3 | 成功 | 可复制短链；二维码可扫 |
| 4 | 手机系统浏览器扫码（建议流量） | 打开网关跳转页 |
| 5 | 跳转页唤起小红书 | 发布页预填标题、正文、话题、图 |
| Exit | 关闭发布框 / 离开详情 | Teardown：无宿主侧填入状态机；草稿保留发布记录 |
| 异常 Exit | 本地拦住或网关错误 | 框内短句或工作台弹层；可再点发布 |

### 用户故事（均含验收要点）

1. 作为写笔记的人，我想在成稿底栏点「发布笔记」，以便生成可扫的发布链接。  
   - 验收：底栏有近黑「发布笔记」；左侧「复制这篇」为描边；点后出框且文案先为「正在生成发布链接」。

2. 作为写笔记的人，我想点小图右上角也能发布整篇，以便不必滚到底栏。  
   - 验收：小图右上角不再写 PNG 到剪贴板；点任意一张打开同一整篇发布框；发出去的图序仍是封面 + 全部选用图。

3. 作为复盘旧稿的人，我想在以前的笔记详情里点「发布笔记」，以便不先进编辑页。  
   - 验收：详情底栏在「复制」与「编辑」之间有主按钮「发布笔记」；「编辑」为描边；卡墙悬停复制仍只复制文字。

4. 作为写笔记的人，我想在内容未改且链接未过期时再点发布仍看到同一码，以便少打网关。  
   - 验收：草稿发布记录哈希与当前一致且 `expiresAt` 未过 → 无 create 请求；框内直接出码。

5. 作为写笔记的人，我想改字、改话题、改图或调顺序后必须重新生成链接，以便手机扫到的是新稿。  
   - 验收：任一哈希分量变化后点发布会走 create；成功后草稿记录被覆盖。

6. 作为写笔记的人，我想短链过期后再点发布会重新生成，以便继续扫码。  
   - 验收：`expiresAt` 已过即使哈希相同也重新 create → ready。

7. 作为写笔记的人，我想用手机扫码后进到小红书预填页，以便少贴一次。  
   - 验收：二维码内容等于 ready 的 https `url`；框内有系统浏览器 / 流量 / 允许打开小红书的提示；插件源码与页面无 `xhsdiscover://`。

8. 作为写笔记的人，我想在没图或标题正文为空时立刻被告知，以便先补齐再发。  
   - 验收：本地拦住，不发起 fills；框内或 toast 说明原因。

9. 作为写笔记的人，我想在仍有「不能发」时仍能点发布，以便自己决定发不发。  
   - 验收：按钮可点；框内有提醒；不挡生成（沿用复制不锁）。

10. 作为写笔记的人，我想在未买断或未登录时看到工作台弹层，以便去购买或登录。  
    - 验收：最终 `NOT_ENTITLED` / `UNAUTHORIZED` 由工作台弹层；插件框不自画购买长文案。

11. 作为插件作者，我想经 `bindGateway` 打 fills，以便宿主侧无小红书业务逻辑。  
    - 验收：工作台与独立跑均可 `gateway.request`；路径仅为 `/v1/plugins/xiaohongshu/fills` 与 `…/ready`；七牛直传不经网关。

### Release 切片

**Release 0（本期）**

- 三处入口 + 发布框（加载 / 成功 / 失败）
- SDK 升至 1.0.5 / 1.0.4
- 插件编排 create → 直传 → ready；草稿哈希复用与过期重做
- 错误短句与工作台弹层分工
- 可验收结果：点发布 → 出二维码 → 手机扫到跳转页 → 小红书发布页预填；宿主无填入业务方法

**Release 1**

本期不做增强切片。溢出能力进非目标或另开 PRD（例如资料库一键发布、自动重试策略产品化）。

## 核心流程与状态机图

### 主流程

```mermaid
flowchart TD
  entry[Entry_成稿或详情] --> click[点发布笔记]
  click --> modal[出框_正在生成]
  modal --> localCheck{本地校验}
  localCheck -->|失败| localFail[框内说明_可再点]
  localCheck -->|通过| hashCheck{哈希命中且未过期}
  hashCheck -->|是| showCached[出示草稿短链与二维码]
  hashCheck -->|否| create[gateway_POST_fills]
  create -->|网关错误| gwErr[框内短句或工作台弹层]
  create -->|成功| upload[本机FormData直传七牛]
  upload -->|凭证期内失败| retrySameKey[同key重传]
  retrySameKey --> upload
  upload -->|成功| ready[gateway_POST_ready]
  ready -->|缺图等| fileErr[FILE_NOT_USABLE等]
  ready -->|成功| saveDraft[写草稿发布记录]
  saveDraft --> showNew[出示url与二维码]
  showCached --> phone[手机扫码]
  showNew --> phone
  phone --> jump[网关跳转页]
  jump --> xhs[小红书预填]
  showCached --> exitClose[关闭框_Exit]
  showNew --> exitClose
  localFail --> exitFail[Exit_可再点]
  gwErr --> exitFail
  fileErr --> exitFail
```

### 草稿发布记录状态

```mermaid
stateDiagram-v2
  [*] --> Idle: 无发布记录
  Idle --> Generating: 点发布且需新建
  Idle --> Ready: 点发布且哈希命中未过期
  Generating --> Ready: ready成功写入url与expiresAt
  Generating --> Failed: 本地或网关最终失败
  Failed --> Generating: 再点发布
  Ready --> Expired: 短链expiresAt已过
  Ready --> Stale: 标题正文话题或图序变化
  Expired --> Generating: 再点发布
  Stale --> Generating: 再点发布
  Ready --> Ready: 关框后再开且仍有效
  Generating --> Generating: 关框后后台仍跑_成功则落Ready
```

死胡同预警：不要在宿主为 `resourceToken` 建会话状态机；不要在插件拼 scheme；不要把 create 的 `expiresAt` 当成短链过期。

## 数据与 API 衔接

### 网关（经宿主盖章出口）

| 调用 | 插件职责 | 宿主职责 |
|------|----------|----------|
| `POST /v1/plugins/xiaohongshu/fills` | 组 `title`/`body`/`tags`/`images[]`；保存 `resourceToken`/`uploads` | 盖章转发 |
| 七牛 `uploadUrl` | 读本地图 → FormData 直传 | 不经手 |
| `POST /v1/plugins/xiaohongshu/fills/{resourceToken}/ready` | 展示返回的 `url`/`expiresAt` | 盖章转发 |

必填头由宿主/standalone 盖：`Authorization` + `X-Plugin-Id: app-dexbuddy-xiaohongshu-standard-editor`。body 不传 `pluginId`。

### 本机草稿

在该篇草稿上持久化发布记录（字段名实现可微调，语义固定）：

| 字段 | 含义 |
|------|------|
| `contentHash` | 标题 + 正文 + 话题 + 按序图路径/大小/mtime |
| `url` | ready 返回的短链 |
| `expiresAt` | 短链过期时间（ready 的，不是 create 的） |

可选中间态（进行中）：`resourceToken`、上传窗 `expiresAt`；不得当作用户可扫的短链展示。

## 假设与开放项

| ID | 内容 |
|----|------|
| A1 | 宿主工作台已部署带 `gateway.request` 的版本；旧工作台 SDK 会按半套宿主失败，需升级或独立跑 |
| A2 | 网关 fills 与 OpenAPI 已部署且与备忘一致 |
| A3 | 真机蜂窝网络下小红书接受跳转页签名图（网关假设 H1）；本仓验收以扫到跳转页与预填为准 |
| O1 | 二维码用纯前端轻量实现还是临时 data URL：实现时选定，默认不加依赖 |
| O2 | 草稿发布记录具体挂在 `draft` 哪一键：与现有 store 形状对齐时由工程定名 |
| O3 | 独立跑联调是否默认打生产网关：跟现有 `DEX_GATEWAY_BASE_URL` 习惯 |

## 修订记录

| 日期 | 说明 |
|------|------|
| 2026-12-15 | 初稿：三处「发布笔记」、插件编排 fills、哈希/过期复用、SDK 须升 1.0.5/1.0.4；仅 R0 |
| 2026-12-15 | 工程验收：R0 accepted；SDK 1.0.5/`bindGateway`；浮层二维码与短链；哈希复用 |
| 2026-12-15 | 复验关闭：独立跑 env Key、图未齐拦截、浮层倒计时/token、卡墙发布；相对原稿入口有口述偏离 → partial |

## 1. 工程验收状态

> 由 `/team:prd-accept` 维护；勿手工编造「通过」。最后更新：2026-12-15T09:08:00Z，prd/publish-note@f252264（含未提交实现），范围：R0。

### 总览

- 工程状态：`partial`
- 验收判定：R0 主链路（编排 / 复用 / 浮层出码 / SDK）通过；相对 PRD 正文的入口与危险词提醒有产品口述偏离，故总判定 partial
- 最近验收：2026-12-15T09:08:00Z / `prd/publish-note` @ `f252264`（工作区未提交）
- 摘要：
  1. SDK `1.0.5` + standalone `1.0.4`，`bindGateway`；独立跑把合并 `.env` 传给 gateway
  2. 成稿底栏「发布笔记」主；历史详情 + 卡墙悬停发布；小图右上角改回复制 PNG（偏离故事 2）
  3. 成功浮层「笔记发布链接」：大码、`还剩 HH:MM:SS`、有效期分行、token+复制同行；image-scan 加载；过期/归零重生
  4. `arePublishImagesComplete` 未齐图本地拦住；哈希未过期 `reused`
  5. 无 `xhsdiscover://`；fills 不先 `requireEntitlement`；框内已去掉「不能发」提醒句（偏离故事 9）

### Release 交付

| Release | 状态 | 说明 |
|---------|------|------|
| R0 | 部分 | 编排与浮层主路径通过；入口/危险词提醒与 PRD 正文不完全一致 |
| R1 | 范围外 | 本 PRD 未定义 R1 |

### 功能验收清单（Agent 优先读此表）

| ID | 能力摘要 | Release | 状态 | 证据 |
|----|----------|---------|------|------|
| S2-1 | 成稿底栏有「发布笔记」主按钮，复制为次按钮 | R0 | 通过 | `note.html` `#publish-note` / `#copy-post` |
| S2-2 | 点「发布笔记」出浮层并生成/复用链接 | R0 | 通过 | `note/images.js` `openPublishNote` → `publishNote`；`publish-note.test.js` reused |
| S2-3 | 成功态有二维码与可复制链接 | R0 | 通过 | `note.html`/`history.html`：`h-72` 二维码、`publishTokenLabel` +「复制」（剪贴板完整 URL） |
| S2-4 | 小图右上角改为发布（非 PNG） | R0 | 部分 | 产品后续改回 `onCopySlotImage` / `lucide:copy`；整篇发布改走底栏 |
| S2-5 | 以前的笔记详情有「发布笔记」 | R0 | 通过 | `history.html` `#history-publish-note`；卡墙另增 `lucide:share`（超出原稿非目标） |
| S2-6 | 无稿/无图或图未齐本地失败 | R0 | 通过 | `publish-note.js` `arePublishImagesComplete`；单测「把每一张图片都补全」 |
| S2-7 | qr 为 data URL；过期不复用 | R0 | 通过 | `hash-qr.test.js`；`canReuse`；浮层 tick 归零自动重生 |
| S2-8 | SDK 1.0.5 / standalone 1.0.4 + bindGateway | R0 | 通过 | `lib/dex-buddy-sdk.js` / `dex-buddy-standalone.js`；`pipeline` 传 `env` |
| S2-9 | 独立跑 Key 与错误短句 | R0 | 通过 | `pipeline.test.js` Authorization Bearer；缺 Key 提示填 `.env` |
| S2-10 | 危险词未处理仍可发布且框内提醒 | R0 | 部分 | 按钮仍可点；框内「不能发」提醒句已按口述去掉 |

### 未完成与遗留

- 真机扫短链 → 跳转页 → 小红书预填：本会话无手机，记环境遗留。
- 实现尚未 git commit；`accepted_commit` 仍为 HEAD `f252264`。
- PRD 正文入口表 / 非目标仍写「小图改发布、卡墙只复制」；与现行 UI 不一致，若要正文同步需另开修订（验收不改故事正文）。

### 质量检查

| 检查项 | 状态 |
|--------|------|
| 测试 | 通过：`tests/xiaohongshu-fill/*` 12/12；`pnpm run check:types` |
| Lint | 本仓无 lint 命令，N/A |
| 文档与 OpenAPI | `DESIGN.md` / `one-post-studio.md` / `doc_index` 已跟现行浮层；网关 OpenAPI 在兄弟仓 |

---
统计：通过 8 / 部分 2 / 未实现 0 / 范围外 0

