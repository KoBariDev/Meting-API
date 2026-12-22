import { request } from "./util.js"

export const get_lyric = async (id, cookie = '') => {
    const data = {
        id: id,
        tv: -1,
        lv: -1,
        rv: -1,
        kv: -1,
    }
    const res = await request(
        'POST',
        `https://music.163.com/api/song/lyric?_nmclfl=1`,
        data,
        {
            crypto: 'api',
            cookie: cookie || {}
        },
    )

    return {
        lyric: res.lrc?.lyric || '',
        tlyric: res.tlyric?.lyric || ''
    }
}

/** 逐字歌词（yrc）；无逐字时回退普通 lrc，word 标记是否逐字 */
export const get_yrc = async (id, cookie = '') => {
    try {
        const res = await request(
            'POST',
            'https://music.163.com/api/song/lyric/v1',
            { id, cp: false, tv: 0, lv: 0, rv: 0, kv: 0, yv: 0, ytv: 0, yrv: 0 },
            { crypto: 'api', cookie },
        )
        const yrc = res.yrc?.lyric || ''
        if (yrc.includes('](')) {
            return { lyric: yrc, tlyric: res.ytlrc?.lyric || '', word: true }
        }
    } catch { /* 回退普通歌词 */ }
    return { ...(await get_lyric(id, cookie)), word: false }
}
