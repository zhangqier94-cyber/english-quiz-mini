// 场景#01 单元题库小程序首轮问题排查：页面能否打开 / 判分是否正确 / 断点续做是否错位
// 只跑当前排查需要的两条链路（index、quiz），不做全盘回归。
const fs = require('fs')
const path = require('path')
const { loadPage, makeCloud, makeWx, read, ROOT, wait } = require('./harness')

let fail = 0
function ok(cond, label, extra) {
  console.log((cond ? '[PASS] ' : '[FAIL] ') + label + (extra ? '  → ' + extra : ''))
  if (!cond) fail++
}

// 页面里 async 方法抛错会变成 unhandledRejection，捕获下来当证据
const crashes = []
process.on('unhandledRejection', e => { crashes.push(e && (e.message || String(e))) })

const SECTIONS = ['u1-s1', 'u1-s2', 'u1-s4', 'u1-s5', 'u1-s6', 'u1-s8']
const ALL_SECTIONS = fs.readdirSync(ROOT)
  .filter(f => /^data-unit\d+\.js$/.test(f))
  .reduce((n, f) => n + require(path.join(ROOT, f)).sections.length, 0)
const ALL_QUESTIONS = fs.readdirSync(ROOT)
  .filter(f => /^data-unit\d+\.js$/.test(f))
  .reduce((n, f) => n + require(path.join(ROOT, f)).questions.length, 0)

function openQuiz(section, opts = {}) {
  const wx = makeWx()
  const stub = opts.stub || makeCloud({ session: null, rows: {} })
  const page = loadPage('package-u1/pages/quiz/quiz.js', {
    cloudStub: stub, wx: wx.wx, pageFile: opts.pageFile, source: opts.source
  })
  page.onLoad({ section })
  return { page, wx, stub }
}

// 顺着 nextStep 走到满足 pred 的一步
function walkTo(page, pred, max = 120) {
  let g = 0
  while (!pred(page.data) && g < max) { page.nextStep(); g += 1 }
  return g < max
}

function answerCurrent(page) {
  const d = page.data
  if (d.isGroup) {
    d.groupItems.forEach((it, qi) => {
      const oi = it.options.findIndex(o => o.key === it.answer)
      page.chooseGroup({ currentTarget: { dataset: { q: qi, k: oi } } })
    })
    page.submitGroup()
    page.nextStep()
    return 'group'
  }
  if (d.current && ['ordering', 'spelling', 'imorder'].indexOf(d.current.type) >= 0) {
    const q = d.current
    let keys
    if (q.answer_tokens && q.answer_tokens.length) keys = q.answer_tokens
    else if (q.type === 'spelling') keys = String(q.answer || '').split('')
    else if (q.type === 'ordering') keys = String(q.answer || '').replace(/[.!?]$/, '').split(/\s+/)
    else keys = q.answer
    keys.forEach(k => {
      const i = page.data.poolWords.findIndex(x => {
        const key = String(k).toLowerCase()
        return String(x.image || '').toLowerCase().indexOf(key) >= 0
          || String(x.text || '').toLowerCase() === key
      })
      if (i >= 0) page.pickWord({ currentTarget: { dataset: { i } } })
    })
    page.confirm()
    page.nextStep()
    return q.type
  }
  if (d.current) {
    page.choose({ currentTarget: { dataset: { key: d.current.answer } } })
    page.confirm()
    page.nextStep()
    return 'single'
  }
  return 'none'
}


async function main() {
  // ============ A. 原样代码：每个章节能否打开 ============
  console.log('\n===== A. 原样代码，六个章节逐个打开（未登录）=====')
  for (const s of SECTIONS) {
    crashes.length = 0
    let rendered = false, err = ''
    try {
      const { page } = openQuiz(s)
      await wait(120)
      rendered = !!(page.data.current || page.data.groupItems.length)
    } catch (e) { err = e.message }
    ok(rendered && !crashes.length, `A ${s} 首屏能渲染`,
      err ? 'throw=' + err : (crashes.length ? 'crash=' + JSON.stringify(crashes) : ''))
  }

  // ============ A2. 原样代码：能否走完整章 ============
  console.log('\n===== A2. 原样代码，能否走完整章 =====')
  for (const s of ['u1-s1', 'u1-s8', 'u1-s4']) {
    crashes.length = 0
    let steps = 0, fatal = ''
    let page = null
    try {
      page = openQuiz(s).page
      await wait(120)
      let g = 0
      while (!page.data.finished && g < 300) {
        if (!page.data.current && !page.data.isGroup) { fatal = '页面空白'; break }
        answerCurrent(page); g += 1; steps = g
      }
    } catch (e) { fatal = e.message }
    const st = page ? page.data : {}
    const err = fatal || (st.finished ? '' : '未走到结算页')
    ok(!err, `A2 ${s} 整章可跑完`,
      [err, '停在 step=' + st.stepIndex, 'stepError=' + (st.stepError || '-'), 'done=' + st.doneCount + '/' + st.total].filter(Boolean).join(' '))
  }

  // ============ B. 单选题：选对 / 选错 判分 ============
  console.log('\n===== B. 单选判分 =====')
  try {
    const { page } = openQuiz('u1-s1')
    await wait(120)
    walkTo(page, d => d.current && d.current.type !== 'ordering')
    const q = page.data.current
    ok(!!q, 'B0 能走到第一道单题', 'step=' + page.data.stepIndex)
    page.choose({ currentTarget: { dataset: { key: q.answer } } })
    page.confirm()
    ok(page.data.isRight === true && page.data.correctCount === 1 && page.data.doneCount === 1,
      'B1 选中正确答案 → 判对并计分', JSON.stringify({ isRight: page.data.isRight, c: page.data.correctCount, d: page.data.doneCount }))
    page.nextStep()
    const q2 = page.data.current
    const wrong = q2.options.map(o => o.key).find(k => k !== q2.answer)
    page.choose({ currentTarget: { dataset: { key: wrong } } })
    page.confirm()
    ok(page.data.isRight === false && page.data.correctCount === 1 && page.data.doneCount === 2,
      'B2 选错 → 不加分但计入已答', JSON.stringify({ isRight: page.data.isRight, c: page.data.correctCount, d: page.data.doneCount }))
    // 已答后再点不应改答案
    page.choose({ currentTarget: { dataset: { key: q2.answer } } })
    ok(page.data.selected === wrong, 'B3 已提交后点击不改变选择', 'selected=' + page.data.selected)
  } catch (e) { ok(false, 'B 单选链路跑通', 'throw=' + e.message) }

  // ============ C. 拼句题 ============
  console.log('\n===== C. 拼句（ordering）=====')
  try {
    const { page } = openQuiz('u1-s8')
    await wait(120)
    const reached = walkTo(page, d => d.current && d.current.type === 'ordering')
    ok(reached, 'C0 能走到拼句题', 'step=' + page.data.stepIndex)
    const target = page.data.current.answer_tokens
    for (const word of target) {
      const i = page.data.poolWords.findIndex(w => w.text.toLowerCase() === word.toLowerCase())
      page.pickWord({ currentTarget: { dataset: { i } } })
    }
    ok(page.data.canSubmit === true, 'C1 词全部用完才允许提交', JSON.stringify({ canSubmit: page.data.canSubmit, left: page.data.poolWords.length }))
    page.confirm()
    ok(page.data.isRight === true, 'C2 按 answer_tokens 顺序拼 → 判对', 'preview=' + page.data.sentencePreview)

    // 取消一个词再看池子顺序
    const { page: p2 } = openQuiz('u1-s8')
    await wait(120)
    walkTo(p2, d => d.current && d.current.type === 'ordering')
    const t2 = p2.data.current.answer_tokens
    for (const w of t2) {
      const i = p2.data.poolWords.findIndex(x => x.text.toLowerCase() === w.toLowerCase())
      p2.pickWord({ currentTarget: { dataset: { i } } })
    }
    const before = p2.data.poolWords.map(w => w.text)
    const pickedId = p2.data.pickedWords[0].id
    p2.unpickWord({ currentTarget: { dataset: { i: 0 } } })
    const after = p2.data.poolWords.map(w => w.text)
    ok(after.length === before.length + 1, 'C3 取回单词后回到词池', JSON.stringify({ before, after }))
    ok(p2.data.poolWords[0].id === pickedId,
      'C4 取回的单词插回原位置，词序不丢', JSON.stringify({ first: p2.data.poolWords[0].text, after }))
  } catch (e) { ok(false, 'C 拼句链路跑通', 'throw=' + e.message) }

  // ============ D. 分组题 ============
  console.log('\n===== D. 分组题 =====')
  try {
    const { page } = openQuiz('u1-s8')
    await wait(120)
    const reached = walkTo(page, d => d.isGroup)
    ok(reached, 'D0 能走到分组步骤', 'step=' + page.data.stepIndex)
    const n = page.data.groupItems.length
    page.data.groupItems.forEach((it, qi) => {
      const oi = it.options.findIndex(o => o.key === it.answer)
      page.chooseGroup({ currentTarget: { dataset: { q: qi, k: oi } } })
    })
    ok(page.data.allChosen === true && page.data.remaining === 0, 'D1 全选后 allChosen',
      JSON.stringify({ allChosen: page.data.allChosen, remaining: page.data.remaining }))
    page.submitGroup()
    ok(page.data.groupSubmitted === true && page.data.correctCount === n, 'D2 全对 → correctCount=' + n, 'correct=' + page.data.correctCount)
    const d0 = page.data.doneCount
    page.submitGroup()
    ok(page.data.doneCount === d0, 'D3 重复提交不重复计分', 'doneCount=' + page.data.doneCount)
  } catch (e) { ok(false, 'D 分组链路跑通', 'throw=' + e.message) }

  // ============ E. 跑完整章 ============
  console.log('\n===== E. 整章跑完（u1-s5 听力 6 题）=====')
  try {
    const stub = makeCloud({ session: { user: { id: 'u-test' } }, rows: {} })
    const { page } = openQuiz('u1-s5', { stub })
    await wait(120)
    let guard = 0
    while (!page.data.finished && guard < 200) { answerCurrent(page); guard += 1 }
    ok(page.data.finished === true, 'E1 能走到结算页', 'finished=' + page.data.finished + ' guard=' + guard)
    ok(page.data.rate === 100 && page.data.correctCount === page.data.total, 'E2 全对正确率 100%',
      JSON.stringify({ rate: page.data.rate, correct: page.data.correctCount, total: page.data.total }))
    await wait(50)   // persist 是 fire-and-forget，断言前要给写库一个 tick
    ok(stub.state.saved.length > 0, 'E3 登录态下写入了云端进度', 'upserts=' + stub.state.saved.length + ' logged=' + page.data.logged)
    const last = stub.state.saved[stub.state.saved.length - 1]
    ok(last && last.answered === page.data.total, 'E4 落库 answered 与已答数一致', JSON.stringify(last))
    ok(last && typeof last.cursor === 'number' && last.cursor >= 0 && last.cursor < page.steps.length,
      'E5 cursor 记录当前步骤下标', JSON.stringify({ cursor: last && last.cursor, steps: page.steps.length }))
  } catch (e) { ok(false, 'E 整章链路跑通', 'throw=' + e.message) }

  // ============ F. 断点续做 ============
  console.log('\n===== F. 断点续做定位 =====')
  try {
    // u1-s1 前 6 题是同音频一组（step0），已答 6 题应停在 step1
    const stub = makeCloud({ session: { user: { id: 'u-test' } }, rows: { 'u1-s1': { answered: 6, correct: 6 } } })
    const { page } = openQuiz('u1-s1', { stub })
    await wait(150)
    let acc = 0, expected = 0
    for (let k = 0; k < page.steps.length; k += 1) {
      acc += page.steps[k].questions.length
      if (acc > 6) { expected = k; break }
    }
    ok(page.data.stepIndex === expected, 'F1 已答 6 题 → 从对应步骤继续',
      '实际 step=' + page.data.stepIndex + ' 预期=' + expected + ' isGroup=' + page.data.isGroup)
    ok(page.data.doneCount === 6, 'F2 续做时回填已答数，进度条不回退', 'doneCount=' + page.data.doneCount + ' total=' + page.data.total)

    // 已答满整章
    const stub2 = makeCloud({ session: { user: { id: 'u-test' } }, rows: { 'u1-s1': { answered: 20, correct: 18 } } })
    const r2 = openQuiz('u1-s1', { stub: stub2 })
    await wait(150)
    ok(r2.page.data.stepIndex === 0, 'F3 已答满 20 题 → 从头再来', 'step=' + r2.page.data.stepIndex)
  } catch (e) { ok(false, 'F 续做链路跑通', 'throw=' + e.message) }

  // ============ G. 首页 ============
  console.log('\n===== G. 首页 =====')
  try {
    const stub = makeCloud({ session: null })
    const wx = makeWx()
    const page = loadPage('pages/index/index.js', { cloudStub: stub, wx: wx.wx })
    page.onShow()
    await wait(150)
    const allSections = (page.data.units || []).reduce((a, u) => a.concat(u.sections), [])
    ok(page.data.loading === false && allSections.length === ALL_SECTIONS, 'G1 未登录也能列出全部章节',
      'loading=' + page.data.loading + ' units=' + (page.data.units || []).length + ' n=' + allSections.length)
    ok(page.data.error === '', 'G2 未登录不报错', page.data.error)
    ok(page.data.totalCount === ALL_QUESTIONS, 'G3 总题数取自 unit.count', 'totalCount=' + page.data.totalCount)
    page.onStart({ currentTarget: { dataset: { id: 'u1-s1' } } })
    ok(wx.rec.navs[0] === '/package-u1/pages/quiz/quiz?section=u1-s1', 'G4 点击章节跳转正确', wx.rec.navs[0])
  } catch (e) { ok(false, 'G 首页基础链路', 'throw=' + e.message) }
  try {
    const stub = makeCloud({
      session: { user: { id: 'u-test' } },
      rows: { 'u1-s1': { answered: 10, correct: 8 }, 'u1-s2': { answered: 22, correct: 22 } }
    })
    const wx = makeWx()
    const page = loadPage('pages/index/index.js', { cloudStub: stub, wx: wx.wx })
    page.onShow()
    await wait(150)
    const allSections = (page.data.units || []).reduce((a, u) => a.concat(u.sections), [])
    const s1 = allSections.find(s => s.id === 'u1-s1')
    const s2 = allSections.find(s => s.id === 'u1-s2')
    ok(s1 && s1.percent === 50 && s1.rate === 80, 'G5 进度百分比/正确率计算', s1 && JSON.stringify(s1))
    ok(page.data.totalDone === 32, 'G6 总已完成数累加', 'totalDone=' + page.data.totalDone)
    ok(page.data.user && page.data.user.id === 'u-test', 'G7 登录态透出用户', JSON.stringify(page.data.user))
    ok(s2 && s2.done === 22 && s2.percent === 100, 'G8 已答满章节显示 100%', s2 && JSON.stringify(s2))
  } catch (e) { ok(false, 'G 首页登录态链路', 'throw=' + e.message) }
  try {
    const stub = makeCloud({ session: { user: { id: 'u-test' } }, progressError: true })
    const wx = makeWx()
    const page = loadPage('pages/index/index.js', { cloudStub: stub, wx: wx.wx })
    page.onShow()
    await wait(150)
    ok(page.data.error === '读不到云端进度，请稍后再试', 'G9 读进度失败给出错误提示', page.data.error)
    const allSections = (page.data.units || []).reduce((a, u) => a.concat(u.sections), [])
    ok(allSections.length === ALL_SECTIONS, 'G10 报错时仍保留章节列表（可点进去练习）', 'n=' + allSections.length)
    ok(page.data.loading === false, 'G11 报错后 loading 已收起', 'loading=' + page.data.loading)
  } catch (e) { ok(false, 'G 首页错误态链路', 'throw=' + e.message) }

  // ============ H. 首屏白屏与请求次数 ============
  console.log('\n===== H. 首屏等待与请求量 =====')
  try {
    // getSession 慢 500ms：页面在 session 回来之前不渲染任何题目
    const slow = makeCloud({ session: { user: { id: 'u-test' } }, rows: {} })
    const origGet = slow.cloud.auth.getSession
    slow.cloud.auth.getSession = async () => { await wait(500); return origGet() }
    const { page } = openQuiz('u1-s5', { stub: slow })
    await wait(120)
    ok(!!(page.data.current || page.data.isGroup) && !page.data.stepError,
      'H1 慢网下不等 session 也先渲染首屏',
      JSON.stringify({ current: !!(page.data.current || page.data.isGroup), stepError: page.data.stepError }))
    await wait(500)
    ok(!!page.data.current || page.data.isGroup, 'H2 session 回来后补上首屏', 'current=' + (page.data.current && page.data.current.id))
  } catch (e) { ok(false, 'H 首屏等待链路', 'throw=' + e.message) }
  try {
    const stub = makeCloud({ session: { user: { id: 'u-test' } }, rows: {} })
    const wx = makeWx()
    const page = loadPage('pages/index/index.js', { cloudStub: stub, wx: wx.wx })
    page.onShow(); await wait(150)
    const first = stub.log.filter(l => l.op === 'select').length
    page.onShow(); await wait(150)
    const second = stub.log.filter(l => l.op === 'select').length
    ok(first === ALL_SECTIONS && second === first, 'H3 回首页复用进度缓存，不重复查云端', '第一次=' + first + ' 累计=' + second)
    ok(page.data.loading === false, 'H4 返回首页会重新置 loading（闪一下）', 'loading=' + page.data.loading)
  } catch (e) { ok(false, 'H 首页请求量', 'throw=' + e.message) }

  console.log(fail ? ('\nFAIL=' + fail) : '\nALL PASS')
  process.exit(fail ? 1 : 0)
}

main().catch(e => { console.error('[FATAL]', e); process.exit(1) })
