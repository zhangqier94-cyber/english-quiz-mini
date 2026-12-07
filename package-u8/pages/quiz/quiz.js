const quiz = require('../../../utils/quiz')

const IMG_PRE = '../../'  // 答题页在 package-uN/pages/quiz/，回两层到分包根
const AUDIO_PRE = '../../'  // 已弃用：音频必须用绝对路径

// 对话题按破折号拆成多个话轮，每个话轮一行
function splitStem(text) {
  const t = (text || '').trim()
  if (!t) return []
  const normalized = t.replace(/\s*—\s*/g, '\n— ')
  return normalized.split('\n').map(s => s.trim()).filter(s => s)
}

Page({
  data: {
    total: 0,
    stepIndex: 0,
    stepTotal: 0,
    percent: 0,
    isGroup: false,
    groupTitle: '',
    groupItems: [],
    groupMaterial: '',
    groupHasAudio: false,
    groupShared: false,
    stepError: '',
    groupSubmitted: false,
    allChosen: false,
    remaining: 0,
    current: null,
    selected: '',
    answered: false,
    isRight: false,
    poolWords: [],
    pickedWords: [],
    sentencePreview: '',
    canSubmit: false,
    btnText: '',
    finished: false,
    correctCount: 0,
    doneCount: 0,
    rate: 0,
    sectionName: '',
    logged: false,
    playing: false,
    audioPercent: 0,
    audioSupported: true
  },

  onLoad(options) {
    this.sectionId = (options && options.section) || ''
    this.questions = quiz.loadQuestions(this.sectionId)
    this.steps = this.buildSteps(this.questions)
    this.correctCount = 0
    this.doneCount = 0
    this.initAudio()
    const first = this.questions[0] || {}
    this.setData({
      total: this.questions.length,
      stepTotal: this.steps.length,
      sectionName: first.section_name || ''
    })
    this.start()
  },

  // 同组（同 group_id 或同音频）的题归为一步；其余每题一步
  buildSteps(qs) {
    // 图片排序按单题处理（否则有音频就会被当成组，渲染成选项按钮）
    const keyOf = q => (q.type === 'imorder' ? '' : (q.group_id || (q.audio ? 'audio:' + q.audio : '')))
    const steps = []
    let i = 0
    while (i < qs.length) {
      const key = keyOf(qs[i])
      if (key) {
        const group = []
        while (i < qs.length && keyOf(qs[i]) === key) {
          group.push(qs[i])
          i += 1
        }
        steps.push({
          type: 'group',
          audio: group[0].audio || '',
          material: group[0].material || '',
          passage: group[0].passage || '',
          questions: group
        })
      } else {
        steps.push({ type: 'single', questions: [qs[i]] })
        i += 1
      }
    }
    return steps
  },

  initAudio() {
    if (typeof wx.createInnerAudioContext === 'function') {
      const ctx = wx.createInnerAudioContext()
      ctx.obeyMuteSwitch = false
      ctx.onEnded(() => this.setData({ playing: false, audioPercent: 100 }))
      ctx.onStop(() => this.setData({ playing: false }))
      ctx.onError(() => {
        this.audioReady = false
        this.setData({ playing: false })
        if (this.userPlaying) {
          this.userPlaying = false
          wx.showToast({ title: '音频没播放出来', icon: 'none' })
        }
      })
      ctx.onTimeUpdate(() => {
        const total = ctx.duration || 0
        if (!total) return
        const p = Math.min(100, Math.round((ctx.currentTime / total) * 100))
        if (p !== this.data.audioPercent) this.setData({ audioPercent: p })
      })
      this.audio = {
        setSrc: s => { ctx.src = s },
        play: () => ctx.play(),
        pause: () => ctx.pause(),
        stop: () => ctx.stop(),
        seek: t => ctx.seek(t),
        destroy: () => ctx.destroy()
      }
      this.setData({ audioSupported: true })
      return
    }
    // 预览环境（H5 模拟）没有 innerAudioContext，退到 HTML5 Audio
    if (typeof Audio !== 'undefined') {
      const el = new Audio()
      el.addEventListener('ended', () => this.setData({ playing: false, audioPercent: 100 }))
      el.addEventListener('timeupdate', () => {
        if (!el.duration) return
        const p = Math.min(100, Math.round((el.currentTime / el.duration) * 100))
        if (p !== this.data.audioPercent) this.setData({ audioPercent: p })
      })
      el.addEventListener('error', () => {
        this.setData({ audioSupported: false, playing: false })
      })
      this.audio = {
        setSrc: s => { el.src = s },
        play: () => el.play(),
        pause: () => el.pause(),
        stop: () => { el.pause(); el.currentTime = 0 },
        seek: t => { el.currentTime = t },
        destroy: () => { el.pause(); el.removeAttribute('src') }
      }
      this.audioUsesUrl = true
      this.setData({ audioSupported: true })
      return
    }
    this.audio = null
    this.setData({ audioSupported: false })
  },

  stopAudio() {
    if (this.audio && this.audioReady) {
      try {
        this.audio.stop()
      } catch (err) {}
    }
    this.audioReady = false
    this.userPlaying = false
  },

  onUnload() {
    if (this.audio) {
      this.audio.destroy()
      this.audio = null
    }
  },

  toggleAudio() {
    if (!this.audio) return
    const hasAudio = this.data.isGroup
      ? !!this.steps[this.data.stepIndex].audio
      : !!(this.data.current && this.data.current.audio)
    if (!hasAudio) return
    if (this.data.playing) {
      this.audio.pause()
      this.userPlaying = false
      this.setData({ playing: false })
      return
    }
    if (this.data.audioPercent >= 100) {
      this.audio.seek(0)
      this.setData({ audioPercent: 0 })
    }
    this.userPlaying = true
    this.audio.play()
    this.setData({ playing: true })
  },

  async start() {
    // 先把第一屏画出来，别让 session/进度查询把首屏卡成空卡片
    this.showStep(0)
    const session = await quiz.getSession()
    this.setData({ logged: !!session })
    let answered = 0
    let correct = 0
    if (session) {
      try {
        const p = await quiz.getProgress(this.sectionId)
        if (p && p.answered > 0 && p.answered < this.questions.length) {
          answered = p.answered
          correct = p.correct || 0
        }
      } catch (err) {
        answered = 0
        correct = 0
      }
    }
    // 恢复已做题数，否则进度条会从 0 开始
    this.doneCount = answered
    this.correctCount = correct
    this.setData({ doneCount: answered, correctCount: correct })
    let si = 0
    let acc = 0
    for (let k = 0; k < this.steps.length; k += 1) {
      acc += this.steps[k].questions.length
      if (acc > answered) {
        si = k
        break
      }
      si = k + 1
    }
    if (si >= this.steps.length) si = 0
    this.showStep(si)
  },

  showStep(si) {
    try {
      this.renderStep(si)
    } catch (err) {
      this.setData({
        finished: false,
        current: null,
        isGroup: false,
        stepError: '这一步没加载出来，点下面的按钮重试；如果还不行，退出重进这个板块。'
      })
    }
  },

  retryStep() {
    this.setData({ stepError: '' })
    this.showStep(this.data.stepIndex)
  },

  renderStep(si) {
    const step = this.steps[si]
    if (!step) {
      this.finish()
      return
    }
    this.stopAudio()

    if (step.type === 'group') {
      const items = step.questions.map(q => {
        const opts = q.options || []
        const cols = opts.length === 3 ? 3 : (opts.length >= 4 ? 2 : opts.length)
        return {
          id: q.id,
          no: q.no,
          stem: q.stem,
          stemLines: splitStem(q.stem || ''),
          answer: q.answer,
          selected: '',
          right: false,
          optWidth: Math.floor(100 / Math.max(cols, 1)),
          options: opts.map(o => ({
            key: o.key,
            text: o.text,
            image: o.image ? IMG_PRE + o.image : '',
            state: ''
          }))
        }
      })
      if (this.audio && step.audio) {
        const unit = step.questions[0].unit_id || 'u1'
        this.audio.setSrc('/package-' + unit + '/' + step.audio)
        this.audioReady = true
      }
      this.setData({
        stepIndex: si,
        stepError: '',
        isGroup: true,
        groupSection: step.questions[0].section || '',
        groupTitle: step.questions[0].block_title,
        groupMaterial: step.material ? IMG_PRE + step.material : '',
      groupPassage: step.passage || '',
        groupHasAudio: !!step.audio,
        groupShared: !!step.questions[0].shared_options,
        groupItems: items,
        groupSubmitted: false,
        allChosen: false,
        remaining: items.length,
        current: null,
        playing: false,
        audioPercent: 0,
        percent: Math.round((this.doneCount / this.questions.length) * 100),
        finished: false
      })
      return
    }

    const q = step.questions[0]
    if (this.audio && q.audio) {
      this.audio.setSrc('/package-' + (q.unit_id || 'u1') + '/' + q.audio)
      this.audioReady = true
    }
    const isSpell = q.type === 'spelling'
    const isImOrder = q.type === 'imorder'
    const isOrder = q.type === 'ordering' || isSpell || isImOrder
    const pool = isOrder
      ? q.tokens.map((t, i) => {
          const isImg = isImOrder && String(t).indexOf('/') >= 0
          return {
            id: i,
            text: isImOrder ? (isImg ? '' : t) : t,
            image: isImg ? IMG_PRE + t : ''
          }
        })
      : []
    this.setData({
      stepIndex: si,
      stepError: '',
      isGroup: false,
      groupItems: [],
    groupMaterial: '',
    groupHasAudio: false,
    groupShared: false,
    stepError: '',
      groupHasAudio: !!q.audio,
      current: {
        ...q,
        options: (q.options || []).map(o => ({
          key: o.key,
          text: o.text,
          image: o.image ? IMG_PRE + o.image : '',
          state: ''
        })),
        audio: q.audio
          ? '/package-' + (q.unit_id || 'u1') + '/' + q.audio
          : '',
        stemLines: splitStem(q.stem || q.block_title),
        material: q.material ? IMG_PRE + q.material : ''
      },
      selected: '',
      answered: false,
      isRight: false,
      poolWords: pool,
      pickedWords: [],
      sentencePreview: '',
      canSubmit: false,
      btnText: (q.type === 'spelling' || q.type === 'imorder' || q.type === 'ordering')
        ? '还有 ' + pool.length + ' '
          + (q.type === 'spelling' ? '个字母' : (q.type === 'imorder' ? '张图' : '个词'))
          + '没用上'
        : '',
      playing: false,
      audioPercent: 0,
      percent: Math.round((this.doneCount / this.questions.length) * 100),
      finished: false
    })
  },

  chooseGroup(event) {
    if (this.data.groupSubmitted) return
    const qi = Number(event.currentTarget.dataset.q)
    const oi = Number(event.currentTarget.dataset.k)
    const target = this.data.groupItems[qi]
    if (!target) return
    const key = target.options[oi].key
    const shared = this.data.groupShared
    if (shared) {
      const taken = this.data.groupItems.some((it, idx) => idx !== qi && it.selected === key)
      if (taken) {
        wx.showToast({ title: '这个选项已经用过了', icon: 'none' })
        return
      }
    }
    const picked = this.data.groupItems.map((it, idx) => {
      if (idx !== qi) return it
      return { ...it, selected: it.selected === key ? '' : key }
    })
    // 重算每个选项的状态：被本题选中 / 已被别的题占用 / 可选
    const usedMap = {}
    picked.forEach(it => { if (it.selected) usedMap[it.selected] = true })
    const items = picked.map(it => ({
      ...it,
      options: it.options.map(o => ({
        ...o,
        state: it.selected === o.key ? 'picked' : (shared && usedMap[o.key] ? 'used' : '')
      }))
    }))
    const remaining = items.filter(it => !it.selected).length
    this.setData({ groupItems: items, allChosen: remaining === 0, remaining: remaining })
  },

  submitGroup() {
    if (this.data.groupSubmitted || !this.data.allChosen) return
    let gained = 0
    const items = this.data.groupItems.map(it => {
      const right = it.selected === it.answer
      if (right) gained += 1
      return {
        ...it,
        right: right,
        options: it.options.map(o => ({
          key: o.key,
          text: o.text,
          state: o.key === it.answer ? 'right' : (o.key === it.selected ? 'wrong' : '')
        }))
      }
    })
    this.correctCount += gained
    this.doneCount += items.length
    this.setData({
      groupItems: items,
      groupSubmitted: true,
      correctCount: this.correctCount,
      doneCount: this.doneCount,
      percent: Math.round((this.doneCount / this.questions.length) * 100)
    })
    this.persist()
  },

  choose(event) {
    if (this.data.answered) return
    const key = event.currentTarget.dataset.key
    const q = this.data.current
    const opts = q.options.map(o => ({
      key: o.key,
      text: o.text,
      state: o.key === key ? 'picked' : ''
    }))
    this.setData({ current: { ...q, options: opts }, selected: key })
  },

  pickWord(event) {
    if (this.data.answered) return
    const i = Number(event.currentTarget.dataset.i)
    const pool = this.data.poolWords.slice()
    const picked = this.data.pickedWords.concat(pool.splice(i, 1))
    this.applySentence(pool, picked)
  },

  unpickWord(event) {
    if (this.data.answered) return
    const i = Number(event.currentTarget.dataset.i)
    const picked = this.data.pickedWords.slice()
    const back = picked.splice(i, 1)[0]
    // 按原 id 插回原位置，避免被塞到末尾
    const pool = this.data.poolWords.slice()
    let pos = pool.length
    for (let k = 0; k < pool.length; k += 1) {
      if (pool[k].id > back.id) { pos = k; break }
    }
    pool.splice(pos, 0, back)
    this.applySentence(pool, picked)
  },

  applySentence(pool, picked) {
    const cur = this.data.current || {}
    const isSpell = cur.type === 'spelling'
    const isIm = cur.type === 'imorder'
    const marked = picked.map((w, i) => ({
      id: w.id,
      text: w.text,
      image: w.image || '',
      display: isIm ? '' : (isSpell
        ? w.text
        : (i === 0 ? w.text.charAt(0).toUpperCase() + w.text.slice(1) : w.text))
    }))
    const canSubmit = marked.length > 0 && pool.length === 0
    const unit = isSpell ? '个字母' : (isIm ? '张图' : '个词')
    this.setData({
      poolWords: pool,
      pickedWords: marked,
      sentencePreview: (isSpell || isIm)
        ? marked.map(w => w.display).join('')
        : marked.map(w => w.display).join(' '),
      canSubmit,
      btnText: canSubmit ? '确定' : ('还有 ' + pool.length + ' ' + unit + '没用上')
    })
  },

  confirm() {
    if (this.data.answered) return
    const q = this.data.current
    let right = false
    let pickedAnswer = ''

    if (q.type === 'imorder') {
      if (!this.data.canSubmit) return
      const keyOfW = w => w.image || w.text
      const mine = this.data.pickedWords.map(keyOfW).join('|')
      const rightOrder = (q.answer || [])
        .map(p => (String(p).indexOf('/') >= 0 ? IMG_PRE + p : p))
        .join('|')
      right = mine === rightOrder
      pickedAnswer = this.data.pickedWords
        .map(w => (w.image ? w.image.split('/').pop() : w.text))
        .join(' → ')
    } else if (q.type === 'spelling') {
      if (!this.data.canSubmit) return
      const mine = this.data.pickedWords.map(w => w.text).join('').toLowerCase()
      right = mine === String(q.answer || '').toLowerCase()
      pickedAnswer = mine
    } else if (q.type === 'ordering') {
      if (!this.data.canSubmit) return
      const mine = this.data.pickedWords.map(w => w.text.toLowerCase())
      const target = (q.answer_tokens || []).map(t => t.toLowerCase())
      right = mine.join(' ') === target.join(' ')
      pickedAnswer = this.data.sentencePreview
    } else {
      if (!this.data.selected) return
      right = this.data.selected === q.answer
    }

    if (right) this.correctCount += 1
    this.doneCount += 1
    const patch = {
      answered: true,
      isRight: right,
      correctCount: this.correctCount,
      doneCount: this.doneCount,
      percent: Math.round((this.doneCount / this.questions.length) * 100)
    }
    if (q.type !== 'ordering' && q.type !== 'spelling' && q.type !== 'imorder') {
      patch.current = {
        ...q,
        options: q.options.map(o => ({
          key: o.key,
          text: o.text,
          state: o.key === q.answer ? 'right' : (o.key === this.data.selected ? 'wrong' : '')
        }))
      }
    }
    this.setData(patch)
    this.persist()
  },

  nextStep() {
    const ni = this.data.stepIndex + 1
    if (ni >= this.steps.length) {
      this.finish()
      return
    }
    this.showStep(ni)
  },

  finish() {
    const total = this.questions.length
    const rate = Math.round((this.correctCount / total) * 100)
    this.setData({ finished: true, rate: rate, percent: 100 })
    this.persist()
  },

  persist() {
    if (!this.data.logged) return
    quiz.saveProgress(
      this.sectionId,
      this.data.stepIndex,
      this.correctCount,
      this.doneCount
    ).catch(() => {})
  },

  restart() {
    this.correctCount = 0
    this.doneCount = 0
    this.setData({
      correctCount: 0,
      doneCount: 0,
      finished: false,
      rate: 0,
      percent: 0
    })
    this.showStep(0)
  },

  backHome() {
    wx.navigateBack()
  },

  previewGroup() {
    if (this.data.groupMaterial) {
      wx.previewImage({ urls: [this.data.groupMaterial], current: this.data.groupMaterial })
    }
  },

  preview(event) {
    const src = event.currentTarget.dataset.src || this.data.current.material
    if (src) wx.previewImage({ urls: [src], current: src })
  }
})
