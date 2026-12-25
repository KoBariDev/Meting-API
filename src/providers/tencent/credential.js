// QQ 音乐 Cookie 自动续期 + 持久化
//
// 机制参考 SPlayer-Next 的 refreshQMCredential：
//   music.login.LoginServer / Login（loginMode=2），用 psrf_qqrefresh_token
//   （微信型为 wxrefresh_token）换新的 musickey，合并回 cookie 字段。
//
// 持久化：Cloudflare KV 绑定 METING_COOKIE_KV（key: tencent_cookie）。
//   - secret TENCENT_COOKIE 是初始种子：KV 为空时以它为准并写入 KV；
//     种子变更（更新 secret）时通过 seedHash 识别并覆盖 KV。
//   - 无 KV 绑定时退化为进程内存缓存（Node/Docker 等运行时），不持久。
//
// 触发：resolveTencentCookie() 在 musickey 年龄超过阈值（或未知）且距上次
// 尝试超过冷却期时自动刷新；worker.js 的 scheduled（Cron）也会定时刷新。

const KV_KEY = 'tencent_cookie'
const REFRESH_AGE_MS = 36 * 60 * 60 * 1000 // musickey 约 3 天过期，36h 后主动换
const ATTEMPT_COOLDOWN_MS = 6 * 60 * 60 * 1000 // 刷新尝试冷却，避免打爆接口

const QM_API_URL = 'https://u.y.qq.com/cgi-bin/musicu.fcg'
const QM_HEADERS = {
    'Content-Type': 'application/json',
    'User-Agent': 'QQMusic 14090008(android 15)',
    Referer: 'https://y.qq.com',
}
const COMMON_PARAMS = {
    ct: 11,
    cv: 14090008,
    v: 14090008,
    chid: '10003505',
    os_ver: '15',
    phonetype: '24122RKC7C',
    tmeAppID: 'qqmusic',
    nettype: 'NETWORK_WIFI',
    udid: '0',
    OpenUDID: '0',
    QIMEI36: '0',
    uin: '0',
}

export const parseCookie = (cookieString) => {
    const cookies = {}
    if (!cookieString) return cookies
    for (const item of String(cookieString).split(';')) {
        const idx = item.indexOf('=')
        if (idx <= 0) continue
        const key = item.slice(0, idx).trim()
        const value = item.slice(idx + 1).trim()
        if (key && value) cookies[key] = value
    }
    return cookies
}

export const serializeCookie = (cookies) =>
    Object.entries(cookies)
        .filter(([, v]) => v !== undefined && v !== null && v !== '')
        .map(([k, v]) => `${k}=${v}`)
        .join('; ')

const sha256Hex = async (text) => {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

// 无 KV 时的内存兜底（进程级，重启即失）
let memoryRecord = null
let refreshPromise = null

const readRecord = async (env) => {
    const kv = env?.METING_COOKIE_KV
    if (kv) {
        try {
            const raw = await kv.get(KV_KEY)
            if (raw) return JSON.parse(raw)
        } catch { /* KV 读失败按无记录处理 */ }
        return null
    }
    return memoryRecord
}

const writeRecord = async (env, record) => {
    const kv = env?.METING_COOKIE_KV
    if (kv) {
        try {
            await kv.put(KV_KEY, JSON.stringify(record))
            return
        } catch { /* 写失败退内存 */ }
    }
    memoryRecord = record
}

const getUin = (cookies) =>
    String(cookies.qm_str_musicid || cookies.uin || cookies.wxuin || cookies.p_uin || '').replace(/^o/, '')

const hasRefreshToken = (cookies) =>
    Boolean(cookies.psrf_qqrefresh_token || cookies.wxrefresh_token)

/**
 * 执行 LoginServer.Login（loginMode=2）换新 musickey。
 * 成功返回合并后的 cookie 对象，失败返回 null。不打印任何 cookie 值。
 */
export const performRefresh = async (cookies, fetchFn = fetch) => {
    const uin = getUin(cookies)
    const musickey = cookies.qm_keyst || cookies.qqmusic_key
    if (!uin || uin === '0' || !musickey || !hasRefreshToken(cookies)) return null

    const loginType = Number(cookies.tmeLoginType) || (musickey.startsWith('W_X') ? 1 : 2)
    const refreshKey = cookies.qm_refresh_key || ''

    const param = loginType === 1
        ? {
            openid: cookies.wxopenid || cookies.psrf_qqopenid || '',
            refresh_token: cookies.wxrefresh_token || cookies.psrf_qqrefresh_token || '',
            str_musicid: cookies.qm_str_musicid || uin,
            musickey,
            unionid: cookies.psrf_qqunionid || '',
            refresh_key: refreshKey,
            loginMode: 2,
        }
        : {
            openid: cookies.psrf_qqopenid || cookies.wxopenid || '',
            access_token: cookies.psrf_qqaccess_token || '',
            refresh_token: cookies.psrf_qqrefresh_token || cookies.wxrefresh_token || '',
            expired_in: Number(cookies.psrf_access_token_expiresAt) || 0,
            musicid: Number(uin) || 0,
            musickey,
            refresh_key: refreshKey,
            loginMode: 2,
        }

    try {
        const res = await fetchFn(QM_API_URL, {
            method: 'POST',
            headers: { ...QM_HEADERS, Cookie: serializeCookie(cookies) },
            body: JSON.stringify({
                comm: { ...COMMON_PARAMS, uin, qq: uin, authst: musickey, tmeLoginType: loginType },
                request: { module: 'music.login.LoginServer', method: 'Login', param },
            }),
        })
        const resp = await res.json()
        const inner = resp?.request
        if (resp?.code !== 0 || inner?.code !== 0) return null
        const data = inner?.data
        if (!data?.musickey) return null

        const refreshed = {
            ...cookies,
            qm_keyst: data.musickey,
            qqmusic_key: data.musickey,
            tmeLoginType: String(data.loginType ?? loginType),
        }
        if (data.str_musicid || data.musicid) {
            const musicId = String(data.str_musicid || data.musicid).replace(/^o/, '')
            refreshed.qm_str_musicid = musicId
            refreshed.uin = musicId
            if (loginType === 1) refreshed.wxuin = musicId
        }
        if (data.encryptUin) refreshed.euin = data.encryptUin
        if (data.openid) refreshed[loginType === 1 ? 'wxopenid' : 'psrf_qqopenid'] = data.openid
        if (data.unionid) refreshed.psrf_qqunionid = data.unionid
        if (data.refresh_token) {
            refreshed[loginType === 1 ? 'wxrefresh_token' : 'psrf_qqrefresh_token'] = data.refresh_token
        }
        if (data.access_token) refreshed.psrf_qqaccess_token = data.access_token
        if (data.expired_at) refreshed.psrf_access_token_expiresAt = String(data.expired_at)
        if (data.musickeyCreateTime) refreshed.psrf_musickey_createtime = String(data.musickeyCreateTime)
        if (data.refresh_key) refreshed.qm_refresh_key = data.refresh_key
        return refreshed
    } catch {
        return null
    }
}

const musickeyAgeMs = (cookies, record, now) => {
    const created = Number(cookies.psrf_musickey_createtime)
    if (created > 0) {
        // 字段可能是秒或毫秒
        const createdMs = created < 1e12 ? created * 1000 : created
        return now - createdMs
    }
    if (record?.updatedAt) return now - record.updatedAt
    return Infinity
}

/**
 * 解析当前应使用的 QQ cookie 字符串：
 * KV（或内存）里有刷新后的凭证就用它；secret 种子变更则以种子覆盖；
 * musickey 过老时自动刷新并写回。无种子无记录时返回空串。
 */
export const resolveTencentCookie = async (env, { forceRefresh = false, fetchFn = fetch } = {}) => {
    const seed = env?.TENCENT_COOKIE || ''
    const seedHash = seed ? await sha256Hex(seed) : ''
    let record = await readRecord(env)

    if (seed && (!record || record.seedHash !== seedHash)) {
        record = { cookie: seed, seedHash, updatedAt: 0, lastAttemptAt: 0 }
        await writeRecord(env, record)
    }
    if (!record?.cookie) return ''

    const cookies = parseCookie(record.cookie)
    const now = Date.now()
    const needRefresh = hasRefreshToken(cookies) &&
        (forceRefresh || musickeyAgeMs(cookies, record, now) > REFRESH_AGE_MS)
    const cooledDown = now - (record.lastAttemptAt || 0) > ATTEMPT_COOLDOWN_MS || forceRefresh

    if (needRefresh && cooledDown) {
        if (!refreshPromise) {
            refreshPromise = (async () => {
                try {
                    const refreshed = await performRefresh(cookies, fetchFn)
                    const next = refreshed
                        ? { ...record, cookie: serializeCookie(refreshed), updatedAt: Date.now(), lastAttemptAt: Date.now() }
                        : { ...record, lastAttemptAt: Date.now() }
                    await writeRecord(env, next)
                    return next
                } finally {
                    refreshPromise = null
                }
            })()
        }
        record = await refreshPromise
    }

    return record.cookie
}

/** Cron 定时刷新入口：无条件尝试一次（仍受 refresh_token 存在性约束）。 */
export const scheduledRefresh = async (env) => {
    await resolveTencentCookie(env, { forceRefresh: true })
}
