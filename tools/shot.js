#!/usr/bin/env node
/**
 * 单屏真机截图：node tools/shot.js <板块id> <屏序号从0> <输出名>
 * 依赖：开发者工具开启服务端口 + cli auto --auto-port 9420
 */
const automator = require('miniprogram-automator')
const sleep = ms => new Promise(r => setTimeout(r, ms))
const [,, tag, stepArg, name] = process.argv
const PORT = Number(stepArg || 0)

;(async () => {
  const mp = await automator.connect({ wsEndpoint: 'ws://localhost:9420', timeout: 60000 })

  const where = await mp.evaluate(() => getCurrentPages().map(p => p.route).join(','))
  if (where.includes('package-')) {
    await mp.evaluate(() => { wx.navigateBack({ delta: 1 }); return 1 })
    await sleep(2200)
  }

  await mp.evaluate(t => {
    const pkg = 'package-' + t.split('-')[0]
    wx.navigateTo({
      url: '/' + pkg + '/pages/quiz/quiz?section=' + t,
      success: () => { wx.__r = 'ok' },
      fail: e => { wx.__r = 'fail:' + (e && e.errMsg) }
    })
    return 1
  }, tag)
  await sleep(2600)

  const st = await mp.evaluate(i => {
    const p = getCurrentPages().slice(-1)[0]
    if (i >= 0 && p.showStep) p.showStep(i)
    const x = p.data
    return JSON.stringify({
      route: p.route,
      nav: wx.__r || '',
      step: (x.stepIndex || 0) + 1 + '/' + (x.stepTotal || 0),
      isGroup: !!x.isGroup,
      audio: !!x.groupHasAudio,
      material: !!x.groupMaterial,
      type: x.current ? x.current.type : 'group',
      items: (x.groupItems || []).length,
      pool: (x.poolWords || []).length,
      btn: x.btnText || ''
    })
  }, PORT)
  await sleep(900)
  const out = '/tmp/wxshots/' + (name || tag) + '.png'
  await mp.screenshot({ path: out })
  await mp.disconnect()
  console.log(st)
  console.log('截图 ' + out)
})().catch(e => { console.log('ERR ' + e.message); process.exit(1) })
