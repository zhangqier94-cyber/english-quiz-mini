const { cloud } = require('./cloud')
const UNIT1 = require('../data-unit1.js')
const UNIT2 = require('../data-unit2.js')
const UNIT3 = require('../data-unit3.js')
const UNIT4 = require('../data-unit4.js')
const UNIT5 = require('../data-unit5.js')
const UNIT6 = require('../data-unit6.js')
const UNIT7 = require('../data-unit7.js')
const UNIT8 = require('../data-unit8.js')

const UNITS = [UNIT1, UNIT2, UNIT3, UNIT4, UNIT5, UNIT6, UNIT7, UNIT8]

function listUnits() {
  return UNITS.map(u => ({
    ...u.unit,
    sections: u.sections.map(s => ({ ...s }))
  }))
}

function listSections() {
  const out = []
  UNITS.forEach(u => u.sections.forEach(s => out.push({ ...s })))
  return out
}

function loadQuestions(sectionId) {
  if (!sectionId) {
    const out = []
    UNITS.forEach(u => u.questions.forEach(q => out.push({ ...q })))
    return out
  }
  for (let i = 0; i < UNITS.length; i += 1) {
    const qs = UNITS[i].questions.filter(q => q.section_id === sectionId)
    if (qs.length) return qs.map(q => ({ ...q }))
  }
  return []
}

async function getSession() {
  try {
    const { data } = await cloud.auth.getSession()
    return data || null
  } catch (err) {
    return null
  }
}

async function getProgress(sectionId) {
  const { data, error } = await cloud.database
    .from('quiz_progress')
    .select('cursor, correct, answered, updated_at')
    .eq('unit_id', sectionId)
    .maybeSingle()
  if (error) throw error
  return data || null
}

async function saveProgress(sectionId, cursor, correct, answered) {
  const { data, error } = await cloud.database
    .from('quiz_progress')
    .upsert(
      {
        unit_id: sectionId,
        cursor,
        correct,
        answered,
        updated_at: new Date().toISOString()
      },
      { onConflict: 'owner_id,unit_id' }
    )
    .select()
  if (error) throw error
  return Array.isArray(data) ? data[0] : data
}

// 用「把进度写回 0」代替删除：不依赖 delete 权限，读回来就是没做过
async function clearProgress(sectionId) {
  const all = []
  UNITS.forEach(u => u.sections.forEach(s => all.push(s.id)))
  const ids = sectionId ? [sectionId] : all
  for (let i = 0; i < ids.length; i += 1) {
    const { error } = await cloud.database
      .from('quiz_progress')
      .upsert(
        {
          unit_id: ids[i],
          cursor: 0,
          correct: 0,
          answered: 0,
          updated_at: new Date().toISOString()
        },
        { onConflict: 'owner_id,unit_id' }
      )
    if (error) throw error
  }
  return ids.length
}

async function signInWithWechat() {
  return new Promise((resolve, reject) => {
    wx.login({
      async success({ code }) {
        try {
          const appid = wx.getAccountInfoSync().miniProgram.appId
          const { data, error } = await cloud.auth.signInWithWechat(code, appid)
          if (error) reject(error)
          else resolve(data)
        } catch (err) {
          reject(err)
        }
      },
      fail: reject
    })
  })
}

module.exports = {
  listUnits,
  listSections,
  loadQuestions,
  getSession,
  getProgress,
  saveProgress,
  clearProgress,
  signInWithWechat
}
