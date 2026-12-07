// 极简页面沙箱：不开开发者工具，把 pages/**/*.js 当普通模块 require 进进程真跑。
// 依赖满足方式：utils/cloud.js 走 require.cache 预置成桩（否则会加载真 SDK 去打网络）。
const path = require('path')
const fs = require('fs')
const Module = require('module')

const ROOT = path.resolve(__dirname, '..')
const CLOUD_PATH = path.join(ROOT, 'utils/cloud.js')
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8')

// ---------- 云端桩：thenable 链式 builder，形状对齐 PostgREST ----------
function makeCloud(opts = {}) {
  const log = opts.log || []
  const state = {
    session: opts.session === undefined ? null : opts.session,
    rows: opts.rows || {},           // { 'u1-s1': {cursor,correct,answered} }
    progressError: !!opts.progressError,
    saved: []
  }

  function builder(table, op, payload) {
    const q = { op, payload, eqs: {}, selectCols: null }
    const api = {
      select(cols) { q.selectCols = cols || '*'; return api },
      eq(col, val) { q.eqs[col] = val; return api },
      // 真 SDK 的 maybeSingle/普通查询都 resolve 成 {data,error}
      maybeSingle() { return Promise.resolve(resolve()) },
      then(onF, onR) { return Promise.resolve(resolve()).then(onF, onR) }
    }
    function resolve() {
      if (op === 'upsert') {
        log.push({ op: 'upsert', table, v: payload, onConflict: payload && payload.__onConflict })
        state.saved.push(payload)
        if (!q.selectCols) return { data: null, error: null }   // 没接 .select() 真 SDK 回空 body
        return { data: [payload], error: null }
      }
      // select
      log.push({ op: 'select', table, where: q.eqs })
      if (opts.progressError && table === 'quiz_progress') {
        return { data: null, error: { message: 'rls denied' } }
      }
      const unit = q.eqs.unit_id
      const row = state.rows[unit] || null
      return { data: row, error: null }
    }
    return api
  }

  const cloud = {
    auth: {
      async getSession() { return { data: state.session, error: null } },
      async signInWithWechat() { return { data: state.session, error: null } }
    },
    database: {
      from(table) {
        return {
          select(cols) { return builder(table, 'select').select(cols) },
          upsert(payload, conf) {
            const p = Object.assign({}, payload, { __onConflict: conf && conf.onConflict })
            return builder(table, 'upsert', p)
          }
        }
      }
    }
  }
  return { cloud, state, log }
}

// ---------- wx 桩 ----------
function makeWx() {
  const rec = { toasts: [], navs: [], previews: [], audio: [], sheets: [] }
  const audioCtx = () => {
    const c = {
      src: '', duration: 10, currentTime: 0, obeyMuteSwitch: true,
      onEnded(f) { c._ended = f }, onStop(f) { c._stop = f }, onError(f) { c._err = f },
      onTimeUpdate(f) { c._time = f },
      play() { c.playing = true; rec.audio.push('play:' + c.src) },
      pause() { c.playing = false; rec.audio.push('pause:' + c.src) },
      stop() { c.playing = false; rec.audio.push('stop:' + c.src); c._stop && c._stop() },
      seek(t) { c.currentTime = t; rec.audio.push('seek:' + t) },
      destroy() { rec.audio.push('destroy') }
    }
    return c
  }
  const wx = {
    showToast(o) { rec.toasts.push(o.title) },
    showModal(o) { rec.modals = (rec.modals || []).concat(o.title) },
    showActionSheet(o) { rec.sheets.push(o) },
    navigateTo(o) { rec.navs.push(o.url) },
    redirectTo(o) { rec.navs.push('RE:' + o.url) },
    navigateBack() { rec.navs.push('BACK') },
    switchTab(o) { rec.navs.push('TAB:' + o.url) },
    previewImage(o) { rec.previews.push(o.current) },
    setStorageSync() {}, getStorageSync() { return null }, removeStorageSync() {},
    login(o) { o.success({ code: 'mock-code' }) },
    getAccountInfoSync() { return { miniProgram: { appId: 'touristappid' } } },
    createInnerAudioContext: audioCtx
  }
  return { wx, rec }
}

// ---------- 页面加载 ----------
function loadPage(rel, { cloudStub, wx, pageFile, source } = {}) {
  const file = pageFile || path.join(ROOT, rel)
  const { cloud } = cloudStub || makeCloud()
  // 清掉上一次加载残留：utils/quiz.js 这类模块会把 cloud 引用在模块作用域里存一份，
  // 不清理的话第二个用例还在用第一个用例的云端桩（表现为 session 永远为空）。
  Object.keys(require.cache).forEach(p => {
    if (p.startsWith(ROOT) && !p.includes('node_modules')) delete require.cache[p]
  })
  // 预置 utils/cloud 桩：模块解析路径固定，直接塞 require.cache
  const m = new Module(CLOUD_PATH, null)
  m.filename = CLOUD_PATH
  m.loaded = true
  m.exports = { cloud }
  require.cache[CLOUD_PATH] = m

  global.wx = wx
  let def = null
  global.Page = d => { def = d }
  global.App = d => { def = d }
  // source 走 Module._compile：文件仍在原目录口径（相对 require 不变），但不落盘、不改项目
  if (source) {
    const mod = new Module(file, null)
    mod.filename = file
    mod.paths = Module._nodeModulePaths(path.dirname(file))
    mod._compile(source, file)
  } else {
    delete require.cache[require.resolve(file)]
    require(file)
  }
  if (!def) throw new Error('页面没有调用 Page()：' + file)

  const page = Object.assign({}, def)
  page.data = JSON.parse(JSON.stringify(def.data || {}))
  page.setData = function (patch, cb) {
    Object.assign(this.data, patch)
    if (typeof cb === 'function') cb()
  }
  return page
}

const wait = ms => new Promise(r => setTimeout(r, ms))

module.exports = { loadPage, makeCloud, makeWx, read, ROOT, wait }
