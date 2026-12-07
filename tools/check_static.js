#!/usr/bin/env node
/**
 * 静态检查：页面路由文件齐全、wxml 事件绑定有对应方法、require 路径有效、
 * 隐私清单存在、题库资源不缺失。
 * 用法：node tools/check_static.js
 */
const fs = require('fs')
const path = require('path')

const root = process.cwd()
const probs = []

// 1) app.json 路由 -> 文件
const app = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8'))
const routes = [...app.pages]
;(app.subpackages || []).forEach(s => s.pages.forEach(p => routes.push(s.root + '/' + p)))
routes.forEach(r => {
  ['.js', '.wxml', '.wxss', '.json'].forEach(ext => {
    if (!fs.existsSync(path.join(root, r + ext))) probs.push('缺文件 ' + r + ext)
  })
})

// 2) wxml 事件绑定 vs js 方法
function methodsOf(jsPath) {
  const s = fs.readFileSync(jsPath, 'utf8')
  const m = new Set()
  let x
  const re = /^\s{2}(?:async\s+)?(\w+)\s*\(/gm
  while ((x = re.exec(s))) m.add(x[1])
  return m
}
routes.forEach(r => {
  const wxml = fs.readFileSync(path.join(root, r + '.wxml'), 'utf8')
  const ms = methodsOf(path.join(root, r + '.js'))
  let x
  const re = /bind[a-z]*="([^"]+)"/g
  const used = new Set()
  while ((x = re.exec(wxml))) used.add(x[1])
  used.forEach(n => { if (!ms.has(n)) probs.push(r + '.wxml 绑定了未定义方法 ' + n) })
})

// 3) require 相对路径
function walk(d, out = []) {
  fs.readdirSync(d, { withFileTypes: true }).forEach(e => {
    const p = path.join(d, e.name)
    if (e.isDirectory()) {
      if (e.name === 'node_modules') return
      walk(p, out)
    } else if (p.endsWith('.js')) out.push(p)
  })
  return out
}
walk(root).forEach(f => {
  const s = fs.readFileSync(f, 'utf8')
  let x
  const re = /require\('([^']+)'\)/g
  while ((x = re.exec(s))) {
    const p = x[1]
    if (!p.startsWith('.')) continue
    const base = path.resolve(path.dirname(f), p)
    if (!fs.existsSync(base) && !fs.existsSync(base + '.js')) {
      probs.push(path.relative(root, f) + ' 引用不存在 ' + p)
    }
  }
})

// 4) 隐私清单
if (!fs.readdirSync(root).some(f => f.endsWith('.privacy.json'))) probs.push('缺隐私清单')

// 5) 题库资源（图片在主包，音频在各自分包）
const datasets = require('fs').readdirSync(root)
  .filter(f => /^data-unit\d+\.js$/.test(f))
  .map(f => require(path.join(root, f)))
let qTotal = 0
datasets.forEach(ds => {
  const pkg = 'package-' + ds.unit.id
  qTotal += ds.questions.length
  ds.questions.forEach(q => {
    if (q.material && !fs.existsSync(path.join(root, pkg, q.material))) {
      probs.push(q.id + ' 配图缺失')
    }
    if (q.audio && !fs.existsSync(path.join(root, pkg, q.audio))) {
      probs.push(q.id + ' 音频缺失')
    }
    ;(q.options || []).forEach(o => {
      if (o.image && !fs.existsSync(path.join(root, pkg, o.image))) {
        probs.push(q.id + ' 选项图缺失 ' + o.key)
      }
    })
  })
})
const data = { questions: new Array(qTotal) }

// 6) 拼单词题的字母必须和答案一一对应
datasets.forEach(ds => {
  ds.questions.forEach(q => {
    if (q.type !== 'spelling') return
    const norm = s => String(s || '').toLowerCase().replace(/[^a-z]/g, '').split('').sort().join('')
    const answer = norm(q.answer)
    const tokens = norm((q.tokens || []).join(''))
    if (!Array.isArray(q.tokens) || !q.tokens.length) {
      probs.push(q.id + ' 拼单词题缺少字母块')
    } else if (answer !== tokens) {
      probs.push(q.id + ' 拼单词题字母与答案不一致：' + (q.tokens || []).join('') + ' / ' + q.answer)
    }
  })
})

console.log('路由 ' + routes.length + ' 个，题目 ' + qTotal + ' 道')
console.log('问题 ' + probs.length)
probs.forEach(p => console.log('  x ' + p))
process.exit(probs.length ? 1 : 0)
