#!/usr/bin/env node
/**
 * 真机渲染自检（微信开发者工具自动化）
 *
 * 前置：
 *   1. 开发者工具 → 设置 → 安全设置 → 开启「服务端口」
 *   2. /Applications/wechatwebdevtools.app/Contents/MacOS/cli auto --project "$PWD" --auto-port 9420
 *
 * 用法：node tools/real_test.js <板块id>
 *   例：node tools/real_test.js u1-s5
 *   每次只进一个板块、只连一次，逐屏截图到 /tmp/wxshots/<板块id>-NN.png
 *
 * 为什么一次只测一个：automator 在分包页面反复跳转时上下文容易失效（超时），
 * 一个板块一个进程最稳。
 */
const fs = require('fs')
const path = require('path')
const automator = require('miniprogram-automator')

const OUT = '/tmp/wxshots'
const PORT = process.env.WX_AUTO_PORT || '9420'
const sleep = ms => new Promise(r => setTimeout(r, ms))

const tag = process.argv[2]
if (!tag) {
  console.error('用法: node tools/real_test.js <板块id>')
  process.exit(2)
}

;(async () => {
  fs.mkdirSync(OUT, { recursive: true })
  const mp = await automator.connect({ wsEndpoint: 'ws://localhost:' + PORT, timeout: 60000 })

  const pkg = 'package-' + String(tag).split('-')[0]
  const url = '/' + pkg + '/pages/quiz/quiz?section=' + tag

  // 直接在当前页执行跳转，不返回 Promise（automator 对 Promise 会超时）
  // 确保在首页且数据已加载，再用首页方法跳转（这是唯一稳定的路径）
  for (let k = 0; k < 12; k += 1) {
    const st = await mp.evaluate(() => {
      const p = getCurrentPages().slice(-1)[0]
      if (!p) return 'none'
      if (p.route !== 'pages/index/index') { wx.reLaunch({ url: '/pages/index/index' }); return 'rerouting' }
      const n = (p.data.units || []).length
      return n > 0 ? 'ready:' + n : 'loading'
    })
    if (String(st).indexOf('ready') === 0) break
    await sleep(1000)
  }
  const jump = await mp.evaluate(t => {
    const p = getCurrentPages().slice(-1)[0]
    try {
      p.onStart({ currentTarget: { dataset: { id: t } } })
      return 'ok'
    } catch (e) { return 'err:' + e.message }
  }, tag)
  console.log('跳转:', jump)
  await sleep(3600)

  const meta = await mp.evaluate(() => {
    const p = getCurrentPages().slice(-1)[0]
    if (!p) return 'null'
    return JSON.stringify({
      route: p.route,
      steps: p.data.stepTotal || 0,
      total: p.data.total || 0
    })
  })
  const info = JSON.parse(meta)
  if (!info || !info.steps) {
    console.log('x ' + tag + ' 没进入答题页，当前 route=' + (info ? info.route : meta))
    await mp.disconnect()
    process.exit(1)
  }

  const rows = []
  for (let i = 0; i < info.steps; i += 1) {
    const st = await mp.evaluate(idx => {
      const p = getCurrentPages().slice(-1)[0]
      p.showStep(idx)
      const x = p.data
      return JSON.stringify({
        t: x.current ? x.current.type : (x.isGroup ? 'group' : '?'),
        audio: !!x.groupHasAudio,
        mat: !!x.groupMaterial,
        imgs: (x.current && x.current.type === 'imorder') ? (x.poolWords || []).length : (x.groupItems || []).length
      })
    }, i)
    await sleep(700)
    const file = path.join(OUT, tag + '-' + String(i + 1).padStart(2, '0') + '.png')
    await mp.screenshot({ path: file })
    rows.push(JSON.parse(st))
  }

  await mp.disconnect()

  console.log(tag + '  ' + info.steps + ' 屏，题目 ' + info.total + ' 道，截图 ' + rows.length + ' 张')
  rows.forEach((r, i) => {
    const flags = [r.audio ? '音频' : '', r.mat ? '材料图' : '', r.t === 'imorder' ? ('图片' + r.imgs) : '']
      .filter(Boolean).join(' ')
    console.log('  ' + String(i + 1).padStart(2, '0') + '  ' + r.t + '   ' + flags)
  })
})().catch(e => {
  console.log('ERR ' + (e && e.message))
  process.exit(1)
})
