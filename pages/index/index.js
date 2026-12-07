const quiz = require('../../utils/quiz')

Page({
  data: {
    units: [],
    totalDone: 0,
    totalCount: 0,
    sheetOpen: false,
    activeUnit: null,
    loading: true,
    error: '',
    user: null,
    loggingIn: false,
    loginError: ''
  },

  onShow() {
    this.refresh(false)
  },

  async refresh(force = false) {
    const session = await quiz.getSession()
    const userKey = session && session.user ? String(session.user.id) : ''
    // 同一个用户没换登录态时复用上一份进度，避免每次回首页都打一圈查询
    if (!force && this.progressCache && this.cacheUserKey === userKey) {
      this.setData({
        ...this.progressCache,
        loading: false,
        error: '',
        user: session ? session.user : null
      })
      return
    }
    this.setData({ loading: true, error: '' })
    const units = quiz.listUnits()
    let error = ''

    for (let i = 0; i < units.length; i += 1) {
      const u = units[i]
      u.sections = await Promise.all(
        u.sections.map(async s => {
          if (!session) return { ...s, done: 0, percent: 0, rate: 0 }
          try {
            const p = await quiz.getProgress(s.id)
            const done = p ? p.answered : 0
            const correct = p ? p.correct : 0
            return {
              ...s,
              done,
              percent: Math.round((done / Math.max(s.count, 1)) * 100),
              rate: done > 0 ? Math.round((correct / done) * 100) : 0
            }
          } catch (err) {
            error = '读不到云端进度，请稍后再试'
            return { ...s, done: 0, percent: 0, rate: 0 }
          }
        })
      )
      u.doneSum = u.sections.reduce((a, s) => a + s.done, 0)
    }

    const totalDone = units.reduce((a, u) => a + u.doneSum, 0)
    const totalCount = units.reduce((a, u) => a + u.count, 0)
    // 弹层开着时，把 activeUnit 换成刷新后的新对象，否则弹层里还是旧进度
    const activeId = this.data.activeUnit ? this.data.activeUnit.id : ''
    const activeUnit = activeId
      ? units.filter(u => u.id === activeId)[0] || null
      : null
    if (!error) {
      this.progressCache = { units, activeUnit, totalDone, totalCount }
      this.cacheUserKey = userKey
    }
    this.setData({
      units,
      activeUnit,
      totalDone,
      totalCount,
      loading: false,
      error,
      user: session ? session.user : null
    })
  },

  onReset(event) {
    const id = event.currentTarget.dataset.id
    const name = event.currentTarget.dataset.name || '这个板块'
    if (!this.data.user) {
      wx.showToast({ title: '登录后才能清除云记录', icon: 'none' })
      return
    }
    wx.showModal({
      title: '重做' + name,
      content: '会清空这个板块的练习记录，题目本身不受影响。',
      confirmText: '清空重做',
      success: async res => {
        if (!res.confirm) return
        wx.showLoading({ title: '正在清空' })
        try {
          await quiz.clearProgress(id)
          wx.hideLoading()
          wx.showToast({ title: '已清空', icon: 'success' })
          setTimeout(() => this.refresh(true), 300)
        } catch (err) {
          wx.hideLoading()
          wx.showToast({ title: '清空失败，请重试', icon: 'none' })
        }
      }
    })
  },

  onResetAll() {
    if (!this.data.user) {
      wx.showToast({ title: '登录后才能清除云记录', icon: 'none' })
      return
    }
    wx.showModal({
      title: '清空全部记录',
      content: 'Unit 1 六个板块的练习记录都会被清掉，重新从第一题开始。',
      confirmText: '全部清空',
      success: async res => {
        if (!res.confirm) return
        wx.showLoading({ title: '正在清空' })
        try {
          await quiz.clearProgress('')
          wx.hideLoading()
          wx.showToast({ title: '已清空', icon: 'success' })
          setTimeout(() => this.refresh(true), 300)
        } catch (err) {
          wx.hideLoading()
          wx.showToast({ title: '清空失败，请重试', icon: 'none' })
        }
      }
    })
  },

  onOpenUnit(event) {
    const id = event.currentTarget.dataset.id
    const unit = (this.data.units || []).filter(u => u.id === id)[0]
    if (!unit) return
    this.setData({ sheetOpen: true, activeUnit: unit })
  },

  onCloseSheet() {
    this.setData({ sheetOpen: false })
    setTimeout(() => this.setData({ activeUnit: null }), 220)
  },

  noop() {},

  onStart(event) {
    const id = event.currentTarget.dataset.id
    const unit = (id.split('-')[0] || 'u1')
    const pkg = 'package-' + unit
    wx.navigateTo({ url: '/' + pkg + '/pages/quiz/quiz?section=' + id })
  },

  async onLogin() {
    this.setData({ loggingIn: true, loginError: '' })
    try {
      const session = await quiz.signInWithWechat()
      this.setData({ loggingIn: false, user: session.user || {} })
      this.refresh(true)
    } catch (err) {
      const message = err && err.message ? err.message : '登录失败，请重试'
      this.setData({ loggingIn: false, loginError: message })
    }
  }
})
