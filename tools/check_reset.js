#!/usr/bin/env node
/**
 * 重做流程自检：模拟云端进度表，验证
 *   1) 有进度时首页显示正确
 *   2) 点重做后进度归零、首页刷新后同步归零
 *   3) 重做后进答题页从第一题开始
 *   4) 清空全部同样生效
 * 用法：node tools/check_reset.js
 */
const fs = require('fs')
const path = require('path')

const root = process.cwd()
const data = require(path.join(root, 'data-unit1.js'))

const store = {}
const mkCtx = () => ({
  obeyMuteSwitch: true, onEnded() {}, onStop() {}, onError() {}, onTimeUpdate() {},
  stop() {}, play() {}, pause() {}, seek() {}, destroy() {}, src: ''
})
const modals = []
global.wx = {
  createInnerAudioContext: mkCtx,
  showToast() {}, hideLoading() {}, showLoading() {},
  navigateBack() {}, navigateTo() {}, previewImage() {},
  showModal: opt => { modals.push(opt) },
  getAccountInfoSync: () => ({ miniProgram: { appId: 'test' } }),
  login() {}
}

const quizMock = {
  listUnits: () => [{ ...data.unit, sections: data.sections.map(s => ({ ...s })) }],
  listSections: () => data.sections.map(s => ({ ...s })),
  loadQuestions: sid => data.questions.filter(q => q.section_id === sid).map(q => ({ ...q })),
  getSession: async () => ({ user: { id: 'u1' } }),
  getProgress: async sid => store[sid] || null,
  saveProgress: async (sid, cursor, correct, answered) => {
    store[sid] = { cursor, correct, answered }
  },
  clearProgress: async sid => {
    const ids = sid ? [sid] : data.sections.map(s => s.id)
    ids.forEach(id => { store[id] = { cursor: 0, correct: 0, answered: 0 } })
    return ids.length
  }
}

function loadPage(file) {
  let obj = null
  global.Page = o => { obj = o }
  const src = fs.readFileSync(file, 'utf8')
  new Function('require', 'Page', 'wx', 'console', src)(
    p => (p.includes('utils/quiz') ? quizMock : require(p)),
    global.Page, global.wx, console
  )
  return obj
}

function makeInst(pageObj) {
  const inst = Object.assign({}, pageObj)
  inst.data = JSON.parse(JSON.stringify(pageObj.data))
  inst.setData = function (patch) { Object.assign(this.data, patch) }
  return inst
}

const probs = []
const wait = ms => new Promise(r => setTimeout(r, ms))

;(async () => {
  const homeObj = loadPage(path.join(root, 'pages/index/index.js'))
  const home = makeInst(homeObj)

  // 1) 初始全 0
  home.onShow()
  await wait(30)
  if (home.data.totalDone !== 0) probs.push('初始 totalDone 应为 0，实际 ' + home.data.totalDone)

  // 2) 写入进度后首页体现
  store['u1-s8'] = { cursor: 19, correct: 10, answered: 19 }
  await home.refresh(true)
  const secList = () => home.data.units[0].sections
  const sec8 = secList().find(s => s.id === 'u1-s8')
  if (!sec8 || sec8.done !== 19) probs.push('写入进度后 u1-s8 done 应为 19，实际 ' + (sec8 && sec8.done))
  if (home.data.totalDone !== 19) probs.push('totalDone 应为 19，实际 ' + home.data.totalDone)

  // 3) 点重做 -> 弹确认 -> 确认 -> 归零
  home.onReset({ currentTarget: { dataset: { id: 'u1-s8', name: 'Unit 1 提优卷' } } })
  if (!modals.length) probs.push('点重做没有弹出确认框')
  const modal = modals.pop()
  await modal.success({ confirm: true })
  await wait(400) // 等 setTimeout 里的 refresh
  const sec8b = secList().find(s => s.id === 'u1-s8')
  if (sec8b.done !== 0) probs.push('重做后 u1-s8 done 应为 0，实际 ' + sec8b.done)
  if (home.data.totalDone !== 0) probs.push('重做后 totalDone 应为 0，实际 ' + home.data.totalDone)

  // 4) 重做后进答题页应从第一题开始
  const quizObj = loadPage(path.join(root, 'package-u1/pages/quiz/quiz.js'))
  const inst = makeInst(quizObj)
  inst.onLoad({ section: 'u1-s8' })
  await wait(30)
  if (inst.data.doneCount !== 0) probs.push('重做后答题页 doneCount 应为 0，实际 ' + inst.data.doneCount)
  if (inst.data.stepIndex !== 0) probs.push('重做后应从第 1 屏开始，实际第 ' + (inst.data.stepIndex + 1))
  if (!inst.data.current && !inst.data.groupItems.length) probs.push('重做后首屏没有内容')

  // 5) 清空全部
  store['u1-s1'] = { cursor: 5, correct: 3, answered: 5 }
  home.onResetAll()
  const m2 = modals.pop()
  await m2.success({ confirm: true })
  await wait(400)
  if (home.data.totalDone !== 0) probs.push('清空全部后 totalDone 应为 0，实际 ' + home.data.totalDone)

  console.log('重做流程检查')
  console.log('  写入进度 -> 首页', sec8 && sec8.done, '题')
  console.log('  重做后 -> 首页', sec8b && sec8b.done, '题，totalDone', home.data.totalDone)
  console.log('  重做后进答题页 doneCount', inst.data.doneCount, '首屏内容', inst.data.current ? '有' : (inst.data.groupItems.length ? '组' : '无'))
  console.log('\n问题 ' + probs.length)
  probs.forEach(p => console.log('  x ' + p))
  process.exit(probs.length ? 1 : 0)
})()
