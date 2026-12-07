const { createMiniProgramWorkBuddyCloud } = require('./sdk-miniprogram')
const { createDiagnosticWx } = require('./workbuddy-cloud-diagnostics')

const cloud = createMiniProgramWorkBuddyCloud({
  endpoint: 'https://mp-api.app.workbuddy.host',
  publishableKey: 'wbpk_tYSzzdaJs4NZa69P4bgk9F_KuppVfei2QD4dINLqAoflRLJzzX1TGIL',
  wx: createDiagnosticWx(wx)
})

module.exports = { cloud }
