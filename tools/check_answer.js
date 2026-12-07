#!/usr/bin/env node
/**
 * 全量作答自检：每道题都按数据的正确答案点一遍，核对判分。
 * 走的是和真机点击相同的方法（chooseGroup / choose / pickWord / confirm）。
 * 用法：node tools/check_answer.js [板块id前缀]
 */
const fs = require('fs')
const path = require('path')

const root = process.cwd()
const datasets = fs.readdirSync(root)
  .filter(f => /^data-unit\d+\.js$/.test(f))
  .sort()
  .map(f => require(path.join(root, f)))

const filter = process.argv[2] || ''

let pageObj = null
global.Page = o => { pageObj = o }
global.wx = {
  createInnerAudioContext: () => ({
    obeyMuteSwitch: true, onEnded() {}, onStop() {}, onError() {}, onTimeUpdate() {},
    stop() {}, play() {}, pause() {}, seek() {}, destroy() {}, src: ''
  }),
  showToast() {}, navigateBack() {}, previewImage() {},
  getAccountInfoSync: () => ({ miniProgram: { appId: 't' } }), login() {}
}
global.getApp = () => ({ globalData: {} })

const probs = []
let totalQ = 0
let totalRight = 0

function makeInst(pkg, data) {
  const mock = {
    loadQuestions: sid => data.questions.filter(q => q.section_id === sid),
    getSession: async () => null,
    getProgress: async () => null,
    saveProgress: async () => {},
    clearProgress: async () => 0
  }
  let obj = null
  global.Page = o => { obj = o }
  const file = path.join(root, pkg, 'pages/quiz/quiz.js')
  const src = fs.readFileSync(file, 'utf8')
  new Function('require', 'Page', 'wx', 'console', src)(
    p => (p.includes('utils/quiz') ? mock : require(p)),
    global.Page, global.wx, console
  )
  const inst = Object.assign({}, obj)
  inst.data = JSON.parse(JSON.stringify(obj.data))
  inst.setData = function (patch) { Object.assign(this.data, patch) }
  return inst
}

;(async () => {
  for (const d of datasets) {
    const pkg = 'package-' + d.unit.id
    for (const sec of d.sections) {
      if (filter && sec.id.indexOf(filter) < 0) continue
      const inst = makeInst(pkg, d)
      inst.onLoad({ section: sec.id })
      await new Promise(r => setTimeout(r, 60))

      for (let si = 0; si < inst.steps.length; si += 1) {
        inst.showStep(si)
        const d0 = inst.data
        if (d0.isGroup) {
          d0.groupItems.forEach((it, qi) => {
            const oi = it.options.findIndex(o => o.key === it.answer)
            if (oi >= 0) {
              inst.chooseGroup({ currentTarget: { dataset: { q: qi, k: oi } } })
            } else {
              probs.push(it.id + ' 数据里找不到正确选项')
            }
          })
          inst.submitGroup()
          inst.data.groupItems.forEach(it => {
            totalQ += 1
            const opt = (it.options || []).filter(o => o.key === it.answer)[0]
            const st = opt ? opt.state : 'missing'
            if (st === 'right' || st === 'correct') totalRight += 1
            else probs.push(it.id + ' 判错（选项状态 ' + st + '，答案 ' + it.answer + '）')
          })
        } else {
          const c = inst.data.current
          if (!c) { probs.push(sec.id + ' 第' + (si + 1) + '屏无题目'); continue }
          if (c.type === 'ordering' || c.type === 'spelling' || c.type === 'imorder') {
            let keys
            if (c.answer_tokens && c.answer_tokens.length) keys = c.answer_tokens
            else if (c.type === 'spelling') keys = String(c.answer).split('')
            else if (c.type === 'ordering') keys = String(c.answer).replace(/[.!?]$/, '').split(/\s+/)
            else keys = c.answer
            keys.forEach(k => {
              const pool = inst.data.poolWords
              const idx = c.type === 'imorder'
                ? pool.findIndex(w => (w.image
                    ? w.image.indexOf(k) >= 0
                    : String(w.text).toLowerCase() === String(k).toLowerCase()))
                : pool.findIndex(w => String(w.text).toLowerCase() === String(k).toLowerCase())
              if (idx >= 0) inst.pickWord({ currentTarget: { dataset: { i: idx } } })
            })
            if (inst.data.canSubmit) {
              inst.confirm()
              totalQ += 1
              if (inst.data.isRight) totalRight += 1
              else probs.push(c.id + ' 排序判错（' + c.type + '，已点齐）')
            } else {
              probs.push(c.id + ' 点不齐，' + inst.data.poolWords.length + ' 个元素找不到对应答案')
            }
          } else {
            inst.choose({ currentTarget: { dataset: { key: c.answer } } })
            inst.confirm()
            totalQ += 1
            if (inst.data.isRight) totalRight += 1
            else probs.push(c.id + ' 判错（' + c.type + '，答案 ' + c.answer + '）')
          }
        }
      }
    }
  }

  console.log('全量作答：' + totalQ + ' 题，判对 ' + totalRight)
  console.log('问题 ' + probs.length)
  probs.forEach(p => console.log('  x ' + p))
  process.exit(probs.length ? 1 : 0)
})()
