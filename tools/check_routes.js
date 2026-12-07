#!/usr/bin/env node
/**
 * 入口路由自检：从首页出发，逐个板块点进去，验证跳转目标正确。
 * 这道检查专门防「新增单元后首页跳错分包」——之前 check_pages 直接调 onLoad，绕过了首页，所以漏掉了。
 * 用法：node tools/check_routes.js
 */
const fs = require('fs')
const path = require('path')

const root = process.cwd()
const datasets = fs.readdirSync(root)
  .filter(f => /^data-unit\d+\.js$/.test(f))
  .sort()
  .map(f => require(path.join(root, f)))

const appJson = require(path.join(root, 'app.json'))
const registered = (appJson.subpackages || []).map(s => s.root)

const probs = []
const nav = []

global.wx = {
  navigateTo: o => nav.push(o.url),
  showToast() {}, showModal() {}, hideLoading() {}, showLoading() {},
  getAccountInfoSync: () => ({ miniProgram: { appId: 'test' } })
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

;(async () => {
  // 1) 每个单元都要有注册的分包
  datasets.forEach(d => {
    const pkg = 'package-' + d.unit.id
    if (!registered.includes(pkg)) {
      probs.push('分包未在 app.json 注册: ' + pkg)
    }
  })

  const home = makeInst(loadPage(path.join(root, 'pages/index/index.js')))
  home.onShow()
  await new Promise(r => setTimeout(r, 50))

  // 2) 逐个板块点进去，核对跳转目标
  for (const u of home.data.units) {
    for (const sec of u.sections) {
      nav.length = 0
      home.onStart({ currentTarget: { dataset: { id: sec.id } } })
      const url = nav[0]
      if (!url) {
        probs.push(sec.id + ' 没有触发跳转')
        continue
      }
      const expectPkg = 'package-' + String(sec.id).split('-')[0]
      if (!url.startsWith('/' + expectPkg + '/pages/quiz/quiz')) {
        probs.push(sec.id + ' 跳错分包: ' + url + '（应为 ' + expectPkg + '）')
      }
      if (!url.includes('section=' + sec.id)) {
        probs.push(sec.id + ' 跳转丢了 section 参数: ' + url)
      }
      const pageFile = path.join(root, expectPkg, 'pages/quiz/quiz.js')
      if (!fs.existsSync(pageFile)) {
        probs.push(sec.id + ' 目标页面不存在: ' + pageFile)
      }
    }
  }

  // 3) 各分包答题页代码应保持一致（改一处漏一处会在这里露馅）
  const pkgs = [...new Set(datasets.map(d => 'package-' + d.unit.id))]
  if (pkgs.length > 1) {
    const base = fs.readFileSync(path.join(root, pkgs[0], 'pages/quiz/quiz.js'), 'utf8')
    const baseWxml = fs.readFileSync(path.join(root, pkgs[0], 'pages/quiz/quiz.wxml'), 'utf8')
    pkgs.slice(1).forEach(p => {
      const cur = fs.readFileSync(path.join(root, p, 'pages/quiz/quiz.js'), 'utf8')
      const curWxml = fs.readFileSync(path.join(root, p, 'pages/quiz/quiz.wxml'), 'utf8')
      if (cur !== base) probs.push(p + ' 的 quiz.js 与 ' + pkgs[0] + ' 不一致')
      if (curWxml !== baseWxml) probs.push(p + ' 的 quiz.wxml 与 ' + pkgs[0] + ' 不一致')
    })
  }

  const total = home.data.units.reduce((a, u) => a + u.sections.length, 0)
  console.log('入口路由检查：' + home.data.units.length + ' 单元 ' + total + ' 板块，分包 ' + pkgs.length + ' 个')

  console.log('\n问题 ' + probs.length)
  probs.forEach(p => console.log('  x ' + p))
  process.exit(probs.length ? 1 : 0)
})()
