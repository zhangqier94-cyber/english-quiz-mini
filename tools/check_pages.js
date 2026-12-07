#!/usr/bin/env node
/**
 * 逐屏渲染自检（支持多单元）：每个单元用自己分包里的答题页，逐屏跑真实数据。
 * 用法：node tools/check_pages.js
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
  showToast() {}, navigateBack() {}, previewImage() {},
  getAccountInfoSync: () => ({ miniProgram: { appId: 'test' } }),
  login() {}
}

function loadPage(file, data) {
  let obj = null
  global.Page = o => { obj = o }
  const src = fs.readFileSync(file, 'utf8')
  const mockRequire = p => (p.includes('utils/quiz')
    ? {
        loadQuestions: sid => data.questions.filter(q => q.section_id === sid),
        getSession: async () => null,
        getProgress: async () => null,
        saveProgress: async () => {}
      }
    : require(p))
  new Function('require', 'Page', 'wx', 'console', src)(mockRequire, global.Page, global.wx, console)
  return obj
}

function makeInst(pageObj) {
  const inst = Object.assign({}, pageObj)
  inst.data = JSON.parse(JSON.stringify(pageObj.data))
  inst.setData = function (patch) { Object.assign(this.data, patch) }
  return inst
}

;(async () => {
  let bad = 0
  let total = 0
  for (const ds of datasets) {
    const pageFile = path.join(root, 'package-' + ds.unit.id, 'pages/quiz/quiz.js')
    if (!fs.existsSync(pageFile)) {
      console.log('缺少分包页面 package-' + ds.unit.id)
      bad += 1
      continue
    }
    const pageObj = loadPage(pageFile, ds)
    console.log('Unit ' + ds.unit.no + ' ' + ds.unit.title)
    for (const sec of ds.sections) {
      const inst = makeInst(pageObj)
      inst.onLoad({ section: sec.id })
      await new Promise(r => setTimeout(r, 15))
      const steps = inst.steps || []
      let secBad = 0
      for (let k = 0; k < steps.length; k += 1) {
        total += 1
        inst.showStep(k)
        const d = inst.data
        const ok = d.stepError === '' && (d.isGroup ? d.groupItems.length > 0 : d.current !== null)
        if (!ok) {
          secBad += 1
          if (secBad <= 2) console.log('  x', sec.name, '第' + (k + 1) + '屏', d.stepError || 'current 为空')
        }
      }
      bad += secBad
      console.log('  ' + sec.name.padEnd(16), '屏', String(steps.length).padStart(2), secBad ? 'x ' + secBad : 'ok')
    }
  }
  console.log('\n共 ' + total + ' 屏，失败 ' + bad)
  process.exit(bad ? 1 : 0)
})()
