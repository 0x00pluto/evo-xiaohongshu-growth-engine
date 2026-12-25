# 草稿结构

写给改 `draft.json` 的人。当前程序认得的是第 1 版。读写实现在 `src/draft/store.js`。

## 文件在哪

一篇一份：`output/one-post/posts/<篇 id>/draft.json`。旁边的 `cover-*.png`、`gallery-NN-*.png` 是图文件，不写进这份 JSON 的正文，只在图槽的 `path` 里记文件名。

读和写只走 `createStore` 的 `read` / `write`。两条都会经过 `normalize`。页面和别的包不要自己拼这份 JSON。

## 版本规则

顶层只有一个整数 `schemaVersion`。当前常量是 `DRAFT_SCHEMA_VERSION = 1`。不要另做 `meta.version`。

`schemaVersionOf` 怎么认：

| 磁盘上的值 | 当成 |
|---|---|
| 缺字段、`null`、空、不是整数、小于 1 | 当前版（现在是 1） |
| 大于等于 1 的整数 | 原样保留 |

大于当前版：

- `read` 抛出「这份稿是较新的版本，当前程序打不开」，不把内容改写成旧结构。
- `write` 先重读磁盘。磁盘已是更新的版时抛出同一句，不替换文件。
- 打开一篇（`openPost`）失败时清掉当前篇，把这句话返回给页面。
- 笔记列表（`listPosts`）只跳过这一篇的正文和封面，标题仍用索引里的，避免一篇新稿拖垮整本目录。
- 把旧的 `output/one-post/latest/` 抄进历史（`importLegacy`）时，若抄出来的稿更新，删掉刚抄的那一夹，留下原来的 `latest/`。

JSON 解析失败另说：`read` 当成空稿返回；`write` 不把坏文件当成更新的版，仍会写一份当前版。坏文件因此会被覆盖。

以后加字段或改某个字段的含义：先把 `DRAFT_SCHEMA_VERSION` 加一，在本文加一节「从 N 迁到 N+1」，再在 `normalize` 里把旧稿迁过来。读入时缺版本号的稿仍按「当时的当前版」理解，不要为了补记旧兼容再升一版。

## 第 1 版

`emptyState()` 的形状。写回时 `normalize` 会把字段补齐，并固定写成 `schemaVersion: 1`。`aspectRatioLocked` 为空时不落盘。

### 顶层

| 字段 | 含义 |
|---|---|
| `business` | 要发什么，字符串 |
| `sampleTitle` | 对标文案标题 |
| `sampleBody` | 对标文案正文 |
| `references` | 产品资料。`{ body }`，可带 `name`。空正文丢掉 |
| `articleType` | 目的：`种草` / `引流` / `涨粉` / `曝光` / `搜索` / `转化`。认不出时写成 `涨粉` |
| `persona` | 人设：`素人` / `KOC` / `达人` / `官号` / `创始人` / `店主` / `员工`。认不出时写成 `素人` |
| `coverLineSpecified` | 指定的封面句 |
| `galleryCount` | 当前可见内图张数，0 到 9 的整数。认不出时写成 1。减张只改这个数，`images.gallery` / `prompts.gallery*` / `picks.gallery` 里多出来的尾槽仍留在数组里，加回来按原下标恢复 |
| `draft` | 成稿。没有则是 `null`。有则是 `title` / `body` / `topics` / `coverLine` |
| `prompts` | 画面提示词，见下 |
| `images` | `cover` 一个槽，`gallery` 槽数组 |
| `uploadRefs` | 我们的图。每条 `id` / `fileName` / `usage`，可带 `libraryId` |
| `picks` | 哪些我们的图勾进哪一张。`cover` 与 `gallery` 各是 `{ materialIds, overrides }`。读回时按可见张数补齐，不裁掉隐藏尾槽的勾选 |
| `billing` | `copy` / `promptsPlan` / `promptsScenes`，非负整数，认不出当 0 |
| `job` | `running` / `step` / `error` |
| `schemaVersion` | 1 |
| `aspectRatioLocked` | 整篇锁定的比例。合法值见下。未锁定不写这个字段 |
| `risk` | 危险词。`check` 是本机查词结果，`ai` 是 AI 查词任务 |
| `publishFill` | 发布短链缓存：`contentHash` / `url` / `expiresAt` |

`prompts`：

| 字段 | 含义 |
|---|---|
| `cover` | 封面画面内容 |
| `storyType` | `process` 或 `contrast`，否则空串 |
| `look` | 风格图册 id |
| `gallery` | 每张内图的画面内容 |
| `galleryLines` | 内图文案行 |
| `galleryRoles` | 每项只能是 `point` / `summary` / `contrast`。有一项不认，整组清空 |
| `style` | 风格说明 |
| `stale` | 画面内容是否过期 |
| `basis` | 套词时的文案底。`null` 或 `title` / `body` / `topics` / `coverLine` / `coverLineSpecified` / `galleryCount` / `coverRules` / `setRules`。`galleryCount` 不在 0 到 9 则整份 `basis` 丢掉 |

比例只接受 `9:16`、`2:3`、`3:4`、`1:1`、`4:3`、`3:2`、`16:9`。`aspectRatioLocked` 非法时忽略并打日志，不写成别的值。

`risk.check`：`fingerprint` / `status` / `message` / `libraries` / `cannotCount` / `rewriteCount` / `hits` / `checkedAt`。

`risk.ai`：`id` / `status`（`idle` / `running` / `done` / `error`）/ `error` / `fingerprint` / `suggestions` / `idempotencyKey`。

### 图槽

`images.cover` 与 `images.gallery[]` 的每一项：

| 字段 | 含义 |
|---|---|
| `status` | `空` / `生成中` / `成功` / `失败` / `作废`。认不出写成 `空` |
| `path` | 当前选用图的文件名。由 `selected` 指到的那条版本带出来 |
| `selected` | 选用的是第几条版本，从 1 起。0 表示没有选用 |
| `revisedAt` | 选用图的修订时间。没有选用则是 0 |
| `versions` | 这一槽的历史，见下 |
| `attempts` | 非负整数 |
| `idempotencyKey` | 尚未完成的生图钥匙。空串表示没有挂起的一次 |

文件名只留在本篇目录里的相对名：`cover` 或 `gallery-两位数字`，可再加 `-序号`，扩展名是 `png` / `jpg` / `jpeg` / `jpe` / `jfif` / `webp` / `bmp`。带 `/`、`\` 或 `..` 的丢掉。`jpeg` / `jpe` / `jfif` 记成 `.jpg`。

### 一条版本

| 字段 | 含义 |
|---|---|
| `path` | 这一版的文件名 |
| `revisedAt` | 正整数时间戳。不是则写成 0 |
| `aspectRatio` | 可选。只在这一条上，合法比例才保留。不写进 `aspectRatioLocked` |
| `source` | `上传` 或 `生成`。只有值正好是 `上传` 才保留，其余写成 `生成` |

同一槽里文件名重复的，只留先读到的一条。

本地上传是追加一条 `source: 上传` 并选中它。模型画成的是 `source: 生成`。两条用各自的文件，不互相改像素，也不改画面内容。

## 无版本号的旧稿

没有 `schemaVersion`、或它不是正整数的，都按第 1 版读，写回时补上 `schemaVersion: 1`。缺 `source` 写成 `生成`。这些读入兼容已经发生过，不再单独升版：

- 顶层 `article` 有正文、且没有 `sampleBody` 时，迁进 `sampleBody`。写回不再落 `article`。
- 图槽只有一个 `path`、没有 `versions` 时，把这个文件当成第 1 条版本。文件名不改。没有来源，所以是 `生成`。
- `references` 里的字符串迁成 `{ body }`。空正文丢掉。
- `articleType` 为旧值 `素人` 时，目的写成 `涨粉`；当时没有 `persona` 则人设写成 `素人`。
- `prompts.storyType` 的 `过程说明` / `对比`，以及更早的 `coverType` / `setType`（`compare`、`story`、`breakdown`），迁成 `process` 或 `contrast`。

## 从 N 迁到 N+1

还没有下一版。下一版写在这里，并在 `normalize` 里做对应迁移。
