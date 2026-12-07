#!/usr/bin/env node
/**
 * 真机逐题作答：node tools/do_all.js <板块id>
 * 每题按数据的正确答案点一遍，核对判分。判错说明数据答案或题型逻辑有问题。
 */
const automator = require('miniprogram-automator')
const sleep = ms => new Promise(r => setTimeout(r, ms))
const tag = process.argv[2]

const EVAL_ANSWER = function () {
  const p = getCurrentPages().slice(-1)[0]
  const d = p.data
  if (d.isGroup) {
    d.groupItems.forEach(function (it, qi) {
      const oi = it.options.findIndex(function (o) { return o.key === it.answer })
      if (oi >= 0) p.chooseGroup({ currentTarget: { dataset: { q: qi, k: oi } } })
    })
    p.submitGroup()
    return 'group'
  }
  const c = d.current
  if (!c) return 'empty'
  if (c.type === 'ordering' || c.type === 'spelling' || c.type === 'imorder') {
    const ansKeys = (c.answer_tokens && c.answer_tokens.length)
      ? c.answer_tokens
      : (typeof c.answer === 'string' ? c.answer.replace(/[.!?]$/, '').split(/\s+/) : c.answer)
    ansKeys.forEach(function (k) {
      const pool = p.data.poolWords
      const idx = c.type === 'imorder'
        ? pool.findIndex(function (w) { return w.image && w.image.indexOf(k) >= 0 })
        : pool.findIndex(function (w) { return String(w.text).toLowerCase() === String(k).toLowerCase() })
      if (idx >= 0) p.pickWord({ currentTarget: { dataset: { i: idx } } })
    })
    if (p.data.canSubmit) p.confirm()
    return 'order'
  }
  p.choose({ currentTarget: { dataset: { key: c.answer } } })
  p.confirm()
  return 'single'
}

const EVAL_READ = function () {
  const p = getCurrentPages().slice(-1)[0]
  const d = p.data
  if (d.isGroup) {
    return JSON.stringify({
      kind: 'group',
      items: d.groupItems.map(function (it) { return { id: it.id, state: it.state, ans: it.answer } })
    })
  }
  const c = d.current || {}
  return JSON.stringify({
    kind: 'single',
    id: c.id, type: c.type, right: !!d.isRight, answered: !!d.answered, canSubmit: !!d.canSubmit
  })
}

;(async () => {
  const mp = await automator.connect({ wsEndpoint: 'ws://localhost:9420', timeout: 60000 })
  const where = await mp.evaluate(() => getCurrentPages().map(p => p.route).join(','))
  if (where.includes('package-')) {
    await mp.evaluate(() => { wx.navigateBack({ delta: 1 }); return 1 })
    await sleep(2200)
  }
  await mp.evaluate(t => {
    const pkg = 'package-' + t.split('-')[0]
    wx.navigateTo({ url: '/' + pkg + '/pages/quiz/quiz?section=' + t, success: () => { wx.__r = 1 } })
    return 1
  }, tag)
  await sleep(2800)

  const meta = JSON.parse(await mp.evaluate(() => {
    const p = getCurrentPages().slice(-1)[0]
    return JSON.stringify({
      route: p.route,
      section: p.data.sectionName || '',
      total: p.data.total || 0,
      steps: p.data.stepTotal || 0
    })
  }))
  if (!meta.steps) {
    console.log('x ' + tag + ' 没进答题页 route=' + meta.route + ' steps=' + meta.steps)
    await mp.disconnect()
    process.exit(1)
  }

  const res = { section: meta.section, total: meta.total, right: 0, wrong: [], err: [] }
  for (let si = 0; si < meta.steps; si += 1) {
    await mp.evaluate(i => { getCurrentPages().slice(-1)[0].showStep(i); return 1 }, si)
    await sleep(280)
    await mp.evaluate(() => {
      const p = getCurrentPages().slice(-1)[0]
      const d = p.data
      if (d.isGroup) {
        d.groupItems.forEach(function (it, qi) {
          const oi = it.options.findIndex(function (o) { return o.key === it.answer })
          if (oi >= 0) p.chooseGroup({ currentTarget: { dataset: { q: qi, k: oi } } })
        })
        p.submitGroup()
        return 'group'
      }
      const c = d.current
      if (!c) return 'empty'
      if (c.type === 'ordering' || c.type === 'spelling' || c.type === 'imorder') {
        const ansKeys = (c.answer_tokens && c.answer_tokens.length)
          ? c.answer_tokens
          : (typeof c.answer === 'string' ? c.answer.replace(/[.!?]$/, '').split(/\s+/) : c.answer)
        ansKeys.forEach(function (k) {
          const pool = p.data.poolWords
          const idx = c.type === 'imorder'
            ? pool.findIndex(function (w) { return w.image && w.image.indexOf(k) >= 0 })
            : pool.findIndex(function (w) { return String(w.text).toLowerCase() === String(k).toLowerCase() })
          if (idx >= 0) p.pickWord({ currentTarget: { dataset: { i: idx } } })
        })
        if (p.data.canSubmit) p.confirm()
        return 'order'
      }
      p.choose({ currentTarget: { dataset: { key: c.answer } } })
      p.confirm()
      return 'single'
    })
    await sleep(340)
    const r = JSON.parse(await mp.evaluate(() => {
      const p = getCurrentPages().slice(-1)[0]
      const d = p.data
      if (d.isGroup) {
        return JSON.stringify({
          kind: 'group',
          items: d.groupItems.map(function (it) { return { id: it.id, state: it.state, ans: it.answer } })
        })
      }
      const c = d.current || {}
      return JSON.stringify({
        kind: 'single', id: c.id, type: c.type, right: !!d.isRight, answered: !!d.answered
      })
    }))
    if (r.kind === 'group') {
      r.items.forEach(it => {
        if (it.state === 'correct') res.right += 1
        else res.wrong.push(it.id + ' 状态=' + it.state + ' 答案=' + it.ans)
      })
    } else {
      if (!r.answered) res.err.push(r.id + ' 没提交成功（' + r.type + '）')
      else if (r.right) res.right += 1
      else res.wrong.push(r.id + ' 判错（' + r.type + '）')
    }
  }

  await mp.disconnect()
  console.log((res.section || tag) + '  共 ' + res.total + ' 题  判对 ' + res.right)
  res.wrong.forEach(w => console.log('  x ' + w))
  res.err.forEach(w => console.log('  ! ' + w))
})().catch(e => { console.log('ERR ' + e.message); process.exit(1) })
