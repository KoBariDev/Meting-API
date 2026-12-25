import app from './app.js'
import { scheduledRefresh } from './src/providers/tencent/credential.js'

export default {
    fetch: (req, env, ctx) => app.fetch(req, env, ctx),
    // Cron Trigger：定时刷新 QQ cookie（musickey 约 3 天过期，12h 一次足够）
    scheduled: (event, env, ctx) => ctx.waitUntil(scheduledRefresh(env)),
}
