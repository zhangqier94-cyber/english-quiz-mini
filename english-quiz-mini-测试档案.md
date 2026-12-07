# english-quiz-mini 微信小程序 - 测试档案

> 最后更新：2026-12-07 17:37
> 维护方式：每轮交付前先读本档，更新后再写回。档案只记结论与约定，不抄代码。

## 一、被测项目概况

| 项 | 内容 |
| --- | --- |
| 项目 | english-quiz-mini（译林版二年级上册 Unit 1–8 英语练习） |
| 源码路径 | `/Users/lee.fu/WorkBuddy/spaces/2026_11_27_10-56-11/english-quiz-mini` |
| 页面规模 | 主包 1 页（`pages/index/index`）+ 8 个分包答题页（`package-u1`~`u8/pages/quiz/quiz`） |
| 题库 | `data-unit1`~`8.js`，**858 题 / 49 章 / 306 张 jpg / 89 段 m4a** |
| 技术栈 | 原生小程序 + 自建云端 SDK（`utils/sdk-miniprogram.js`，vendor 打包，调用 `mp-api.app.workbuddy.host`） |
| AppID | 已在测试环境配置（不在本档记录明文）；二维码解析出的线上 AppID 与本地 `project.config.json` 的 `touristappid` 不一致，**待确认线上包是否就是这份源码** |
| 分包素材 | 音频和题图都在各自 `package-uN/assets/` 下（12-01 后从主包移入分包） |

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
| `tests/quiz-probe.test.js` | index 页 + quiz 页（A~H） | 已验证（全 PASS） | 用例已跟随 8 单元 / 49 板块更新，不再按 6 板块硬编码 |
| `tools/audit_content.js` | 858 题结构 / 228 张被引用图 / 89 段音频 / 答案语义 | 已验证（结构项全绿，另见下方人工核对） | `--json` 可导出结构化结果；孤儿图片统计对图片排序题不可靠 |

覆盖点：章节首屏渲染 / 整章可跑完 / 单选判分 / 已答后不可改选 / 拼句判分与词池 / 分组提交与防重复计分 / 整章结算与写库 / 断点续做定位 / 首页未登录·登录态·错误态 / 首屏等待 / 请求量。

## 四、桩与种子数据约定

- 角色：本项目无多角色，`session` 只有「有/无」两态 → `makeCloud({ session: null })` 与 `makeCloud({ session: { user: { id: 'u-test' } } })`。
- 进度种子：`rows: { 'u1-s1': { answered: 6, correct: 6 } }`，键为 `unit_id`（即 section id，命名不一致已记录）。
- 写库断言前必须 `await wait(50)`：`persist()` 是 fire-and-forget，不等待会读到 0 条（本轮踩过一次）。
- `loadPage` 每次都会清空 `ROOT` 下的 `require.cache`；不清的话 `utils/quiz.js` 会把上一个用例的 cloud 引用留住（表现为 session 永远为空）。

## 五、已知失败与待验证

| # | 严重度 | 位置 | 现象 | 证据 |
| --- | --- | --- | --- | --- |
| 1 | ~~P0~~ **已修** | `material: q.material ? PRE + q.material : ''` | `PRE` 未定义已改为 `IMG_PRE`；8 个分包均同步 | 场景测试全 PASS |
| 2 | ~~P2~~ **已修** | `showStep` 兜底 + `quiz.wxml` | 渲染异常改为中文提示，并加「重试这一步」按钮，不再让用户对着英文报错干等 | 8 个分包 quiz 页已同步 |
| 3 | P3 未处理 | `data-unit1.js` 的 `block_image`（21 题有值），`quiz.js` 不读取 | 题干文本完整，不影响作答；清理收益低，本轮保留 | audit 仍把它算作图片引用 |
| 3b | ~~P3~~ **已修** | `renderStep` 单题分支 `options.map` | 已保留 `image` 字段，单选图片选项可正常显示 | `image: o.image ? IMG_PRE + o.image : ''` |
| 4 | ~~P3~~ **已修** | `u1-p022-b47-*` 缺第 4 题 | 已补 `u1-p022-b47-4`，答案 A，U1 提优卷 39 题 | `fix_missing_questions.py` |
| 5 | ~~P2~~ **已修** | `quiz.js` `start()` | 先 `showStep(0)` 再等 session/进度，慢网不再空卡片 | H1/H2 全 PASS |
| 6 | ~~P2~~ **已修** | `pages/index/index.js` `onShow → refresh` | 同登录态复用进度缓存，回首页不再重复查云端；登录/重做强制刷新 | H3：第一次 49 次 select，第二次仍 49 |
| 7 | ~~P2~~ **已修** | `quiz.js` 断点续做 | `doneCount`/`correctCount` 已按云端进度回填，进度条不回退 | F2 PASS |
| 8 | ~~P3~~ **已修** | `quiz.js` `unpickWord` | 取回的词按原 id 插回词池，不再追加到末尾 | C4 PASS |
| 9 | ~~P3~~ **已修** | `quiz.js` `persist()` | `cursor` 改存当前步骤下标，不再与 `answered` 同值 | E5 PASS |
| 10 | ~~待真机~~ **已按绝对路径实现** | `quiz.js` 音频路径 | `src` 已统一用 `/package-uN/assets/audio/...`，`AUDIO_PRE` 仅残留未用；真机播放仍待人工确认 | 代码检查 + 8 分包一致 |

**未覆盖**：云端 RLS 权限边界（`quiz_progress` 的 owner 隔离没验）、真机视觉、音频能否播出、iOS 静音开关行为。

## 六、云端策略变更记录

| 时间 | 改动 | 结果 |
| --- | --- | --- |
| — | 本轮未改任何云端策略，未连库 | — |


## 七、2026-12-07 全量测试（用户要求逐题核对）

### 7.1 现成脚本基线（均退出码 0）
| 脚本 | 覆盖 | 结果 |
| --- | --- | --- |
| `tools/check_static.js` | 路由 / 事件绑定 / require / 资源存在 | 9 路由 858 题，问题 0 |
| `tools/check_routes.js` | 首页 → 8 单元 49 板块跳转 | 问题 0 |
| `tools/check_answer.js` | 858 题逐题按 data.answer 点击判分 | 858/858 判对 |
| `tools/check_pages.js` | 779 屏逐屏渲染 | 失败 0 |
| `tools/check_flow.js` + `check_reset.js` | 全流程 / 重做归零 | 问题 0 |

`tests/quiz-probe.test.js`：A~H 全 PASS（用例已按 8 单元 / 49 板块更新，覆盖首屏、判分、拼句、分组、续做、首页缓存）。

⚠️ **假绿提醒**：`check_answer.js` 的 858/858 是拿 data.answer 点一遍再判对，只证明判分逻辑与数据自洽，**不能证明答案本身正确**。用标准答案抄标准答案。

### 7.2 本轮新增 `tools/audit_content.js` 结果
- 题目 858 / 章节 49 / 图 228（被引用）/ 音频 89（被引用）
- 题号断档、选项重复、答案不在选项内、排序/拼句答案不等价、拼单词字母不等价、章节题数不符：**均 0**
- 图片损坏 / 图片过小 0；音频损坏 0、listening 缺音频 0、同音频跨组 0、孤儿音频 0
- 89 段音频用 `afinfo` 全部可解码（AAC/22050Hz/单声道），时长 3.67–40.59s，无异常短/长
- 9 条“图片文件名与题号不符”是共享题图（同一张图给同块多题用），不是错；孤儿图片 78 张的统计对图片排序题不可靠，本轮未删

### 7.3 人工核对发现（本轮真正的问题）
| # | 严重度 | 位置 | 现象 / 本轮处理 |
| --- | --- | --- | --- |
| 11 | ~~P1~~ **已修** | `u8-p120-b03-3` 正确答案 C = `u8-p120-b03-farmer.jpg` | 按 PDF 120 页重新裁出完整农民图，九张选项图全部重裁并目视确认 |
| 12 | ~~P1~~ **已修** | `u8-p120-b03-doctor.jpg` / `farmer1.jpg` | 重裁后均为完整人物图；audit 图片过小项归零 |
| 13 | ~~P2~~ **已修** | `u2-p035-b44-duck.jpg` | 按 PDF 35 页底部排序图重裁六张动物图，内容完整 |
| 14 | ~~P2~~ **已修** | `u5-p075-b04-sandwich.jpg` | 按 PDF 75 页第一大题重裁九张食物图；同时把原本孤立的 `u5-p075-b04.m4a` 挂回三道题 |
| 15 | ~~P2~~ **已修** | 题号断档 3 处 | 已补 `u1-p022-b47-4`(A)、`u5-p081-b30j-1`(F)、`u7-p107-b16-1`(T)，题号断档归零 |
| 16 | P3 部分处理 | 孤儿素材 | 孤儿音频已归零；孤儿图片仍报 78 张，但统计口径对图片排序题不可靠，未做批量删除 |

**反向验证**：空白度判据在好图 `cook.jpg`（white=0.835, uniq=1407）上不命中，在坏图 `doctor.jpg`（white=1.000, uniq=4）、`farmer.jpg`（white=0.947, uniq=714）上命中——判据会翻转，不是恒真。

### 7.4 明确未覆盖（能力边界，不是「测过没问题」）
- **听力内容是否与题目对应**：本机无 ASR/Whisper/ffmpeg，89 段音频只验证了「文件可解码 + 时长合理 + 文件名与题号匹配」，**没有听过内容**。答对与否无法确认。
- **答案是否符合教材原文**：858 题没有独立标准答案源，只做了结构自洽核对，`check_answer.js` 是自证。要核对答案正确性需提供教材答案页或 OCR 原件。
- **真机渲染/音频播放**：Node 沙箱不含渲染引擎和声卡；真机播放需开发者工具自动化或人耳。


## 八、2026-12-07 教材原件核对（用户提供 PDF）

### 8.1 材料
- 教材：`二年级英语上册译林版26秋《五星学霸》.pdf`（140 页，扫描版无文字层）
- 答案册：`答案二年级英语上册译林版26秋《五星学霸》.pdf`（28 页，印刷页 P1–P12 答案详解 + P13–P24 听力材料）
- 提取方式：`workbuddy-pdf -f png` 渲染全页 + 逐页视觉读图转录（本机无 OCR 引擎，md/txt 提取报 exit 4）
- 转录产物：`tools/textbook-answers.js`（8 单元约 180 个大题答案）

### 8.2 页码映射（关键）
**题库 id 里的 `pNNN` 是教材 PDF 页码，不是印刷页码。印刷页 = PDF 页 − 8。**
例：`u8-p120-b03` → PDF 120 页 → 印刷 112 页（Unit8 课内基础提优一）。
最初按印刷页去查定位到「口语专项」，走了弯路，已纠正。

### 8.3 自动比对（不可直接采信）
新增 `tools/compare_textbook.js`，按 unit/section/block/no 对齐 855 题：
- 命中 714，语义一致 517，报不一致 179
- **179 条绝大多数是假阳性**：题库 `block_no` 与答案册大题号不同构（一个板块跨多页、大题号重置）、跨单元串位、转录时对错位。抽查 3 条疑似错（u3-p041-b05-2 / u7-s1 四 / u4 九）均证实是转录错位，题库答案正确。
- 结论：这套自动比对只能当线索，不能当结论；最终以教材原页 + 答案册原文逐条确证为准。

### 8.4 听力原文核对（抽样 5 组 26 题，全部正确）
答案册 P13–P24 听力原文已全部转录。逐条对照：
| 题目组 | 答案册原文要点 | 题库答案 | 结论 |
| --- | --- | --- | --- |
| U1 听力专项 答句 5 题 | Who's he→grandpa / little girl→sister / Is she Miss Li→Yes / Is he uncle→No cousin / This is my brother→Nice to meet you | A/B/A/B/A | 5/5 一致 |
| U2 Tom 的兔子 5 题 | I have a rabbit. White. Small. I have a dog too. Brown. Big. | T/F/T/T/F | 5/5 一致 |
| U5 点餐 5 题 | Have some juice / Have a tart / I like cupcakes / Orange juice / sandwich is yummy | A/B/A/A/A | 5/5 一致 |
| U8 Jill 信息表 6 题 | Jill, 9, tall and thin, US, dad driver, mum nurse | B/A/B/B/B/A | 6/6 一致 |
| U8 Tom 职业判断 5 题 | 教材原页 PDF122 题干一致，答案册 1T 2F 3F 4T 5F | T/F/F/T/F | 5/5 一致 |
音频文件层面：89 段全部可解码（前轮已验），文件名与教材页码映射正确。
**边界未变**：没有 ASR/Whisper，无法真正"听"录音内容，只能确认题干与答案册原文自洽。

### 8.5 坏图根因确认（升级结论）
对照教材原页后，前轮发现的坏图**不是简单裁切偏移，而是裁到了文字区域**：
| 图 | 实际内容 | 教材正确图（PDF页） |
| --- | --- | --- |
| `u8-p120-b03-*` 九张 | mum/uncle/driver/teacher 是题干文字碎片（"doctor. B. te…"）; cook/farmer 只剩边框; nurse 只有半个人 | PDF 120 页第二大题目三张清晰插图：男医生 / 女医生 / 背草帽扛锄头的农民 |
| `u5-p075-b04-*` 三张 | 中文题干碎片「择与」「相符的图」「遍）」 | 应为 cupcake / pudding / sandwich 食物图（教材 PDF 75 页附近） |
| `u2-p035-b44-duck.jpg` / `hamster.jpg` | 动物局部裁切错位 | 教材对应页完整动物插图 |

**本轮已按对应 PDF 页重裁上述全部图片，并目视确认内容完整；`图片过小` 审计项归零。**

### 8.6 三处漏题确证（用教材原页 + 答案册答案）
| # | 位置 | 教材原题 | 教材答案 |
| --- | --- | --- | --- |
| 1 | u1-s8 第七大题第4题（PDF22 / 印刷14） | `— ______ — He's handsome(英俊的).` A.This is my dad. B.Is he your dad? | **A** |
| 2 | u5-s5 第二大题第1题（PDF81 / 印刷73） | 判断题：图中孩子们围着桌子 | **F（×）** |
| 3 | u7-s2 第三大题第1题（PDF107 / 印刷99） | `They clean the classroom(教室).` 判断 T/F | **T** |

三处都是真漏题，题库各少一道；学生看不到缺口，但内容确实丢了。**本轮已按上述答案补入三题，题号断档归零。**

### 8.7 仍无法核对
- 89 段音频的实际读音（无 ASR）
- 858 题答案的**全量**逐条比对：转录对齐不可靠，本轮只做了抽样确证（26 题听力 + 三处漏题 + 坏图题）。要全量需先把题库 `block_no` 与答案册大题号建立可靠映射，或提供可复制的答案文本。

## 九、2026-12-07 17:37 核对后调整

- 题库 855 → **858 题**：补入三道教材确证漏题；`u5-p075-b04.m4a` 从孤儿音频挂回三道听力题。
- 重裁 P1/P2 坏图：`u8-p120-b03-*` 九张、`u5-p075-b04-*` 九张、`u2-p035-b44-*` 六张，均按教材 PDF 原页目视确认。
- 答题页：首屏先渲染再查登录态；渲染失败显示中文提示并给「重试这一步」按钮；`cursor` 改存步骤下标。
- 首页：同登录态复用进度缓存，回首页不再重复查云端；登录/重做强制刷新。
- 测试：`tests/quiz-probe.test.js` 已按 8 单元 / 49 板块更新，A~H 全 PASS；`check_reset.js` 适配强制刷新。
- 仍保留：`block_image` 无用字段、78 张孤儿图片（统计口径对图片排序题不可靠，未批量删）、真机音频播放与 ASR 核对未覆盖。
