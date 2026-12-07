const { cloud } = require('./utils/cloud')

App({
  globalData: {
    session: null
  },

  onLaunch() {
    this.restoreSession()
  },

  async restoreSession() {
    try {
      const { data } = await cloud.auth.getSession()
      this.globalData.session = data || null
    } catch (err) {
      this.globalData.session = null
    }
  }
})
