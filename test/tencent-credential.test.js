import { test, expect, vi } from 'vitest'
import {
    parseCookie,
    serializeCookie,
    performRefresh,
    resolveTencentCookie,
} from '../src/providers/tencent/credential.js'

const SEED = 'uin=12345; qqmusic_key=OLDKEY; psrf_qqrefresh_token=RT1; psrf_qqopenid=OID1'

const mockKV = () => {
    const map = new Map()
    return {
        map,
        get: async (k) => map.get(k) ?? null,
        put: async (k, v) => { map.set(k, v) },
    }
}

const okFetch = (data) => vi.fn(async () => ({
    json: async () => ({ code: 0, request: { code: 0, data } }),
}))

test('parse/serialize roundtrip, value may contain =', () => {
    const c = parseCookie('uin=123; qqmusic_key=abc=def; empty=')
    expect(c).toEqual({ uin: '123', qqmusic_key: 'abc=def' })
    expect(parseCookie(serializeCookie(c))).toEqual(c)
})

test('performRefresh merges new musickey and rotated tokens', async () => {
    const fetchFn = okFetch({
        musickey: 'NEWKEY',
        refresh_token: 'RT2',
        access_token: 'AT2',
        openid: 'OID2',
        refresh_key: 'RK2',
        musickeyCreateTime: 1700000000,
    })
    const out = await performRefresh(parseCookie(SEED), fetchFn)
    expect(out.qqmusic_key).toBe('NEWKEY')
    expect(out.qm_keyst).toBe('NEWKEY')
    expect(out.psrf_qqrefresh_token).toBe('RT2')
    expect(out.qm_refresh_key).toBe('RK2')
    expect(out.uin).toBe('12345')
    const body = JSON.parse(fetchFn.mock.calls[0][1].body)
    expect(body.request.module).toBe('music.login.LoginServer')
    expect(body.request.param.loginMode).toBe(2)
    expect(body.request.param.refresh_token).toBe('RT1')
})

test('performRefresh without refresh_token returns null, no request', async () => {
    const fetchFn = okFetch({ musickey: 'X' })
    expect(await performRefresh(parseCookie('uin=1; qqmusic_key=K'), fetchFn)).toBeNull()
    expect(fetchFn).not.toHaveBeenCalled()
})

test('resolve: seed written to KV, stale musickey refreshed and persisted', async () => {
    const kv = mockKV()
    const env = { TENCENT_COOKIE: SEED, METING_COOKIE_KV: kv }
    const fetchFn = okFetch({ musickey: 'NEWKEY', refresh_token: 'RT2' })
    const cookie = await resolveTencentCookie(env, { fetchFn })
    expect(parseCookie(cookie).qqmusic_key).toBe('NEWKEY')
    const record = JSON.parse(kv.map.get('tencent_cookie'))
    expect(parseCookie(record.cookie).psrf_qqrefresh_token).toBe('RT2')
    expect(record.updatedAt).toBeGreaterThan(0)
})

test('resolve: fresh KV credential reused without refresh request', async () => {
    const kv = mockKV()
    const env = { TENCENT_COOKIE: SEED, METING_COOKIE_KV: kv }
    await resolveTencentCookie(env, { fetchFn: okFetch({ musickey: 'NEWKEY' }) })
    const fetchFn = okFetch({ musickey: 'NEWER' })
    const cookie = await resolveTencentCookie(env, { fetchFn })
    expect(parseCookie(cookie).qqmusic_key).toBe('NEWKEY')
    expect(fetchFn).not.toHaveBeenCalled()
})

test('resolve: changed seed overrides KV', async () => {
    const kv = mockKV()
    await resolveTencentCookie(
        { TENCENT_COOKIE: SEED, METING_COOKIE_KV: kv },
        { fetchFn: okFetch({ musickey: 'NEWKEY' }) },
    )
    const seed2 = 'uin=999; qqmusic_key=SEED2KEY'
    const cookie = await resolveTencentCookie(
        { TENCENT_COOKIE: seed2, METING_COOKIE_KV: kv },
        { fetchFn: okFetch({ musickey: 'X' }) },
    )
    expect(parseCookie(cookie).qqmusic_key).toBe('SEED2KEY')
})

test('resolve: refresh failure keeps old cookie and records attempt', async () => {
    const kv = mockKV()
    const env = { TENCENT_COOKIE: SEED, METING_COOKIE_KV: kv }
    const fetchFn = vi.fn(async () => ({ json: async () => ({ code: 0, request: { code: 1000 } }) }))
    const cookie = await resolveTencentCookie(env, { fetchFn })
    expect(parseCookie(cookie).qqmusic_key).toBe('OLDKEY')
    const record = JSON.parse(kv.map.get('tencent_cookie'))
    expect(record.lastAttemptAt).toBeGreaterThan(0)
})
