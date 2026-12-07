# english-quiz-mini 微信小程序 - 测试档案

> 最后更新：2026-11-30 15:45
> 维护方式：每轮交付前先读本档，更新后再写回。档案只记结论与约定，不抄代码。

## 一、被测项目概况

| 项 | 内容 |
| --- | --- |
| 项目 | english-quiz-mini（译林版二年级上册 Unit 1 英语练习） |
| 源码路径 | `/Users/lee.fu/WorkBuddy/spaces/2026_11_27_10-56-11/english-quiz-mini` |
| 页面规模 | 主包 1 页（`pages/index/index`）+ 分包 1 页（`package-u1/pages/quiz/quiz`） |
| 题库 | `data-unit1.js`，94 题 / 6 章 / 5 个分组 |
| 技术栈 | 原生小程序 + 自建云端 SDK（`utils/sdk-miniprogram.js`，vendor 打包，调用 `mp-api.app.workbuddy.host`） |
| AppID | 已在测试环境配置（不在本档记录明文）；二维码解析出的线上 AppID 与本地 `project.config.json` 的 `touristappid` 不一致，**待确认线上包是否就是这份源码** |
| 分包素材 | 音频在 `package-u1/assets/audio/`，题图在主包 `assets/questions/` |

## 二、测试环境与运行

| 项 | 内容 |
| --- | --- |
| 运行方式 | 纯 Node，无开发者工具：`node tests/quiz-probe.test.js` |
| Node 版本 | v22.22.2 |
| 沙箱 | `tests/harness.js`：`global.wx` 内存桩 + `global.Page` 捕获 + `utils/cloud.js` 走 `require.cache` 预置桩 |
| 云端桩 | `makeCloud({ session, rows, progressError })`，链式 builder 为 thenable，`maybeSingle()` resolve 成 `{data,error}` |
| 反向验证 | 走 `Module._compile` 载入源码副本，不落盘、不改项目文件 |
| npm test | **无** `package.json`，尚未挂链；本轮用单文件直跑 |
| miniprogram_npm | 项目未用 npm 包，无需构建 |

## 三、用例清单与状态

| 测试文件 | 覆盖页型 | 状态 | 备注 |
| --- | --- | --- | --- |
| `tests/quiz-probe.test.js` | index 页 + quiz 页（A~H 共 48 条断言） | 已验证（44 过 / 4 红） | 4 红全部指向同一个 `PRE` 未定义 |

覆盖点：章节首屏渲染 / 整章可跑完 / 单选判分 / 已答后不可改选 / 拼句判分与词池 / 分组提交与防重复计分 / 整章结算与写库 / 断点续做定位 / 首页未登录·登录态·错误态 / 首屏等待 / 请求量。

## 四、桩与种子数据约定

- 角色：本项目无多角色，`session` 只有「有/无」两态 → `makeCloud({ session: null })` 与 `makeCloud({ session: { user: { id: 'u-test' } } })`。
- 进度种子：`rows: { 'u1-s1': { answered: 6, correct: 6 } }`，键为 `unit_id`（即 section id，命名不一致已记录）。
- 写库断言前必须 `await wait(50)`：`persist()` 是 fire-and-forget，不等待会读到 0 条（本轮踩过一次）。
- `loadPage` 每次都会清空 `ROOT` 下的 `require.cache`；不清的话 `utils/quiz.js` 会把上一个用例的 cloud 引用留住（表现为 session 永远为空）。

## 五、已知失败与待验证

| # | 严重度 | 位置 | 现象 | 证据 |
| --- | --- | --- | --- | --- |
| 1 | ~~P0~~ **已修** | `quiz.js` 的 `material: q.material ? PRE + q.material : ''` | 模块只定义 `IMG_PRE`/`AUDIO_PRE`，`PRE` 未定义 → 任何带 material 的单题抛 `ReferenceError`，整步失败。**15:37:10 该文件被另一进程改成 `IMG_PRE`，复测已绿**（非本会话所改，需确认改动来源） | 修前：A/A2 四条红（u1-s4 首屏即失败、u1-s1 停在 16/20、u1-s8 停在 19/38）；反向验证：仅改这一处，三章均 `finished=true`。修后 45 条全绿 |
| 2 | P2 | `showStep` 的 try/catch + `quiz.wxml` 第 8 行 `这一步没能渲染：{{stepError}}` | 兜底机制把任何渲染异常转成**英文技术报错直接给用户看**，且该步只有置灰按钮、无法前进或重试 | `stepError='IMG_IMG_PRE is not defined'` 曾实际出现在页面上 |
| 3 | P3 数据 | `data-unit1.js` 的 `block_image`（21 题有值），`quiz.js` **从未读取** | 12 道题只有 `block_image` 没有 `material`（b08、b19、b47 各四道）。核对后文本是完整的（b08 题干为空但 `splitStem` 回落到 `block_title`），所以不影响作答，属无用字段，可清理 | 数据审计：`block_image 有值且 material 为空 → 12 道`；逐题核对 stem/block_title 均有文字 |
| 3b | P3 隐患 | `quiz.js` `renderStep` 单题分支 `options.map` 只取 `key/text/state`，**丢掉 `image`**；group 分支才带 `image` | 目前含选项图的 4 道题全在 group（g-u1-42），所以没暴露；将来单选题一旦用图片选项就会白框 | 数据：选项含图的题 4 道，`group_id` 均有值 |
| 4 | P3 数据 | `data-unit1.js` u1-s8 第七块（`u1-p022-b47-*`） | 题号 1,2,3,5，**缺第 4 题**；该章宣称 38 题，实际仍凑够 38 靠的是别块 | 块内题号连续性审计 |
| 5 | P2 | `quiz.js` `start()`（188 行起） | 先 `await quiz.getSession()` 再 `showStep`，登录态弱网下首屏是空卡片 + 置灰「请选择一个答案」 | H1：延迟 500ms 时 `current=null, isGroup=false, stepError=''` |
| 6 | P2 | `pages/index/index.js` `onShow → refresh` | 每次回首页都置 `loading:true` 并打 6 个进度查询（每章一个） | H3：一次 onShow 6 次 select，第二次累计 12 |
| 7 | P2 | `quiz.js` 断点续做（`start()` 定位正确，但 `doneCount` 未回填） | 已答 6 题从第 2 步继续（正确），但顶栏显示 `0 / 20`，进度条回退到 0 | F1 绿 / F2 记录 |
| 8 | P3 | `quiz.js` `unpickWord` | 取回的单词被 `concat` 到词池**末尾**，原始词序丢失 | C4 |
| 9 | P3 | `quiz.js` `persist()` | 落库 `cursor` 与 `answered` 恒等，续做只读 `answered` → `cursor` 是死字段 | E5 |
| 10 | 待真机 | `quiz.js` `AUDIO_PRE = '../../'` | `InnerAudioContext.src` 用相对路径；官方口径是代码包绝对路径（`/package-u1/assets/audio/...`）。Node 测不出，若真机无声优先查这里 | 未验证 |

**未覆盖**：云端 RLS 权限边界（`quiz_progress` 的 owner 隔离没验）、真机视觉、音频能否播出、iOS 静音开关行为。

## 六、云端策略变更记录

| 时间 | 改动 | 结果 |
| --- | --- | --- |
| — | 本轮未改任何云端策略，未连库 | — |
