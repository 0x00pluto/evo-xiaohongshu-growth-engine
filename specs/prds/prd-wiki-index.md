# PRD 索引

本文件不计入 PRD 序号。新产品文档由产品经理追加一行，按序号数值排序。

| 序号 | 文件 | 说明 |
|------|------|------|
| 00001 | `specs/prds/prd-00001-one-post-from-article.md` | 一句业务必填、文章可选，生成一篇可复制的小红书图文、封面和 0–9 张配图。工程 partial |
| 00002 | `specs/prds/prd-00002-cover-feed-hook.md` | 封面先由模型选定故事句或对比，再套用该类型的画面和文字规则。封面上的那句话单独成模块。 |
| 00003 | `specs/prds/prd-00003-studio-cal-palette.md` | 操作台三页只换 Cal.com 色板。技术栈、信息架构和交互不动。工程 accepted |
| 00004 | `specs/prds/prd-00004-image-set.md` | 头图在现有风格里选定，封面之外的图按张数排成故事拆开系列，两者运行时拼成一套图集。 |
| 00005 | `specs/prds/prd-00005-album-library.md` | 左栏图库管理页：浏览图册、学习参考图成草稿后确认写入、自加可二次确认删除；出厂五本不可删；新 kind 走通用槽。工程 accepted |
| 00006 | `specs/prds/prd-00006-fuse-reference-images.md` | 生图时融进上传素材：用法句、模板主体空位换人、封面与配图各自勾选；R0 挂在这篇，R1 资料库素材 Tab。工程 accepted |
| 00007 | `specs/prds/prd-00007-note-style-samples.md` | 「要发什么」类型下拉；范文与参考资料拆开；成稿三段提示词；资料库范文笔记库。工程 accepted |
| 00008 | `specs/prds/prd-00008-dexbuddy-host-models.md` | 官方插件 id 改为 app-dexbuddy-xiaohongshu-standard-editor；生文识图与两档生图走宿主模型；本机 .env 填 DEX_BUDDY_API_KEY；步骤键入账。工程 accepted |
| 00009 | `specs/prds/prd-00009-sdk-entitlement-gates.md` | 换成 Dex Buddy SDK 1.0.0；写成笔记与刷图在任务开始前由插件触发买断，购买提示交给工作台弹框。工程 accepted |
| 00010 | `specs/prds/prd-00010-image-prompt-on-refresh.md` | 写成笔记只出文；点风格即选中；刷新才套整套提示词并生当前张；同风格不重算；提示词框只留可改段。 |
| 00011 | `specs/prds/prd-00011-image-aspect-ratio.md` | 一篇一个生图比例；七档可选；未改跟图册样图最近档；学图不再焊死 3:4；生图前整篇选定。工程 accepted |
| 00012 | `specs/prds/prd-00012-learn-xhs-note.md` | 资料库贴小红书链接；解析链接单独入库；正文进范文、首图与一张内页进图册；写稿仍走范文。工程 accepted |
| 00013 | `specs/prds/prd-00013-library-paste-image.md` | 资料库新建图库与上传参考先出虚线上传框；拖入、粘贴或点击从本机选一张，再交回现有学草稿与写用法句。工程 accepted |
| 00014 | `specs/prds/prd-00014-reference-library.md` | 参考资料本机库；加一条可从库挑或写一次即入库；快照进笔记。工程 accepted |
| 00015 | `specs/prds/prd-00015-studio-plain-copy.md` | 资料库与写笔记可见文案统一成运营能懂的一套词；删说明书灰字；不改交互与模型提示词；工程 accepted |
| 00016 | `specs/prds/prd-00016-feishu-demand-loop.md` | 飞书需求池按需求 ID 转入本仓功能 PRD，修完只回填需求状态；不改表结构；工程 accepted |
| 00017 | `specs/prds/prd-00017-xhs-learned-notes.md` | 对标笔记可反复学；图文按哈希跳过未变并写回原柜子；资料库末尾对标笔记卡墙与浮层；来源飞书 20261110_0012；工程 accepted |
| 00018 | `specs/prds/prd-00018-image-select-copy-preview.md` | 风格浮层选中样图持续流光、成稿图复制 PNG、笔记预览主图全屏；合并飞书 20261111_0015 与 20261112_0016；工程 accepted |
| 00019 | `specs/prds/prd-00019-danger-word-check.md` | 发之前本机查危险词；笔记旁与危险词页同一套规则；人自己改或点一条才写入；有命中也不锁复制。Release 1 才用 AI 再看一遍；工程 accepted |
| 00020 | `specs/prds/prd-00020-album-switch-missing-prompt.md` | 换风格后再画这一张要先定出画面内容；拒绝或失败不得先把已有画面内容写成空。来源飞书 20261117_0022；工程 accepted |
| 00021 | `specs/prds/prd-00021-block-word-dismiss.md` | 不能发必须可替换（词库默认句 + 浮窗可改），去掉放弃；出厂补齐替换；飞书规则镜像进 docs 且不进插件包；工程 accepted |
| 00022 | `specs/prds/prd-00022-note-preview-mode.md` | 写笔记预览须声明 previewMode；打开插件白屏同源；来源飞书 20261120_0027；工程 accepted |
| 00023 | `specs/prds/prd-00023-xhs-empty-note-fetch.md` | 对标笔记取料用用户粘贴原串；缓存与入库仍按短 explore 链；来源飞书 20261118_0025；工程 accepted |
| 00024 | `specs/prds/prd-00024-publish-note.md` | 成稿与以前的笔记加「发布笔记」；插件编排填入小红书；短链按哈希与两小时过期复用；工程 partial |
| 00025 | `specs/prds/prd-00025-danger-word-gap-fill.md` | 对照 xhs-check 与飞书实操总结修订 179，只补整句导流、同窗组合与互关/已私等漏检；不整包搬视频与发后；工程 accepted |
| 00026 | `specs/prds/prd-00026-inner-image-local-replace.md` | 封面和内图可从悬停按钮放本机图，成为当前版本；草稿 schemaVersion 1，版本 source 区分生成和上传；改张数不做；来源飞书 20261215_0036；工程 accepted |
| 00027 | `specs/prds/prd-00027-note-inner-image-count.md` | 「这篇笔记」可加减内图；加一张出空槽或恢复隐藏尾槽，少一张只藏末尾；合并飞书 20261215_0037 与 20261216_0038；工程 partial |
| 00028 | `specs/prds/prd-00028-danger-word-intake.md` | 对照飞书 20261208_0031 审核截图与实操总结修订 217，只补尚未入库的整句危险词；过宽单词不单独入库；工程 accepted |
