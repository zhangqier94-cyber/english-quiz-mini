#!/usr/bin/env node
/**
 * 全页面 + 全交互自检（多单元）。
 * 1) 首页：两级列表（单元 → 板块）
 * 2) 每个单元的答题页：从第一屏走到结果页，覆盖单题/组题/排序题
 * 用法：node tools/check_flow.js
 */
const fs = require('fs')
const path = require('path')

const root = process.cwd()
const datasets = fs.readdirSync(root)
  .filter(f => /^data-unit\d+\.js$/.test(f))
  .sort()
  .map(f => require(path.join(root, f)))

const mkCtx = () => ({
  obeyMuteSwitch: true, onEnded() {}, onStop() {}, onError() {}, onTimeUpdate() {},
  stop() {}, play() {}, pause() {}, seek() {}, destroy() {}, src: ''
})
global.wx = {
  createInnerAudioContext: mkCtx,
  showToast() {}, hideLoading() {}, showLoading() {}, showModal() {},
  navigateBack() {}, navigateTo() {}, previewImage() {},
  getAccountInfoSync: () => ({ miniProgram: { appId: 'test' } }),
  login() {}
}

const quizMock = {
  listUnits: () => datasets.map(d => ({
    ...d.unit,
    sections: d.sections.map(s => ({ ...s }))
  })),
  getSession: async () => null,
  getProgress: async () => null,
  saveProgress: async () => {},
  clearProgress: async () => 0
}

function loadPage(file, extraMock) {
  let obj = null
  global.Page = o => { obj = o }
  const src = fs.readFileSync(file, 'utf8')
  const mockRequire = p => (p.includes('utils/quiz') ? Object.assign({}, quizMock, extraMock || {}) : require(p))
  new Function('require', 'Page', 'wx', 'console', src)(mockRequire, global.Page, global.wx, console)
  return obj
}

function makeInst(pageObj) {
  const inst = Object.assign({}, pageObj)
  inst.data = JSON.parse(JSON.stringify(pageObj.data))
  inst.setData = function (patch) { Object.assign(this.data, patch) }
  return inst
}

const tap = dataset => ({ currentTarget: { dataset } })
const probs = []
const sleep = ms => new Promise(r => setTimeout(r, ms))

;(async () => {
  const homeObj = loadPage(path.join(root, 'pages/index/index.js'))
  const home = makeInst(homeObj)
  home.onShow()
  await sleep(60)
  if (home.data.loading) probs.push('首页 loading 未结束')
  if (home.data.units.length !== datasets.length) {
    probs.push('首页单元数 ' + home.data.units.length + ' != ' + datasets.length)
  }
  const totalQ = datasets.reduce((a, d) => a + d.questions.length, 0)
  if (home.data.totalCount !== totalQ) probs.push('首页总题数 ' + home.data.totalCount + ' != ' + totalQ)
  console.log('首页'.padEnd(20), '单元', home.data.units.length, '总题', home.data.totalCount,
    probs.length ? 'x' : 'ok')

  for (const ds of datasets) {
    const pageFile = path.join(root, 'package-' + ds.unit.id, 'pages/quiz/quiz.js')
    const pageObj = loadPage(pageFile, {
      loadQuestions: sid => ds.questions.filter(q => q.section_id === sid).map(q => ({ ...q }))
    })
    console.log('Unit ' + ds.unit.no + ' ' + ds.unit.title)
    for (const sec of ds.sections) {
      const inst = makeInst(pageObj)
      inst.onLoad({ section: sec.id })
      await sleep(15)
      let guard = 0
      while (!inst.data.finished && guard < 300) {
        guard += 1
        const d = inst.data
        if (d.stepError) { probs.push(sec.name + ' 渲染错误 ' + d.stepError); break }
        if (d.isGroup) {
          if (!d.groupSubmitted) {
            if (!d.groupItems.length) { probs.push(sec.name + ' 组为空'); break }
            d.groupItems.forEach((it, qi) => {
              const k = d.groupShared ? qi % it.options.length : 0
              inst.chooseGroup(tap({ q: qi, k: k }))
            })
            inst.submitGroup()
            if (!inst.data.groupSubmitted) { probs.push(sec.name + ' 提交本组无效'); break }
          } else {
            inst.nextStep()
          }
        } else if (d.current && (d.current.type === 'ordering' || d.current.type === 'spelling' || d.current.type === 'imorder')) {
          if (!d.answered) {
            let n = 0
            while (inst.data.poolWords.length && n < 20) { inst.pickWord(tap({ i: 0 })); n += 1 }
            if (!inst.data.canSubmit) { probs.push(sec.name + ' 排序/拼词不可提交'); break }
            inst.confirm()
            if (!inst.data.answered) { probs.push(sec.name + ' 排序/拼词确定无效'); break }
          } else {
            inst.nextStep()
          }
        } else {
          if (!d.current) { probs.push(sec.name + ' current 为空'); break }
          if (!d.answered) {
            const opts = d.current.options || []
            if (!opts.length) { probs.push(sec.name + ' 单题无选项'); break }
            inst.choose(tap({ key: opts[0].key }))
            if (!inst.data.selected) { probs.push(sec.name + ' 选不中'); break }
            inst.confirm()
            if (!inst.data.answered) { probs.push(sec.name + ' 确定无效'); break }
          } else {
            inst.nextStep()
          }
        }
      }
      if (!inst.data.finished) probs.push(sec.name + ' 未到结果页')
      if (inst.data.finished && inst.data.doneCount !== inst.data.total) {
        probs.push(sec.name + ' doneCount ' + inst.data.doneCount + ' != total ' + inst.data.total)
      }
      const total = inst.data.total
      inst.restart()
      if (inst.data.finished || inst.data.doneCount !== 0) probs.push(sec.name + ' 重做未重置')
      console.log('  ' + sec.name.padEnd(16), '题', total, '步进', guard, 'ok')
    }
  }

  console.log('\n问题 ' + probs.length)
  probs.forEach(p => console.log('  x ' + p))
  process.exit(probs.length ? 1 : 0)
})()
