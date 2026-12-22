import { changeUrlQuery } from "./util.js"

const get_lyric = async (songmid, cookie = '') => {
    const data = {
        songmid,
        pcachetime: new Date().getTime(),
        g_tk: 5381,
        loginUin: 0,
        hostUin: 0,
        inCharset: 'utf8',
        outCharset: 'utf-8',
        notice: 0,
        platform: 'yqq',
        needNewCode: 0,
        format: "json"
    }


    const headers = {
        Referer: 'https://y.qq.com',
    }

    const url = changeUrlQuery(data, 'http://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg')

    let result = await fetch(url, { headers });

    result = await result.json()

    result.lyric = decodeURIComponent(escape(atob(result.lyric || '')));
    result.trans = decodeURIComponent(escape(atob(result.trans || '')));

    const res = { lyric: result.lyric, tlyric: result.trans }
    return res;
}


export { get_lyric }

import { decryptQrcHex, extractQrcContent } from "./qrc.js"

/** 逐字歌词（qrc 解密）；无逐字/解密失败回退普通 lrc，word 标记是否逐字 */
const get_yrc = async (songmid, cookie = '') => {
    try {
        const body = {
            comm: { ct: 24, cv: 0 },
            req_0: {
                module: 'music.musichallSong.PlayLyricInfo',
                method: 'GetPlayLyricInfo',
                param: { songMID: songmid, songID: 0, qrc: 1, trans: 1, roma: 0, crypt: 1, type: 1 },
            },
        }
        const headers = { Referer: 'https://y.qq.com/', 'Content-Type': 'application/json' }
        if (cookie) headers.Cookie = typeof cookie === 'string' ? cookie : Object.entries(cookie).map(([k, v]) => `${k}=${v}`).join('; ')
        const res = await fetch('https://u.y.qq.com/cgi-bin/musicu.fcg', {
            method: 'POST',
            headers,
            body: JSON.stringify(body),
        })
        const data = (await res.json())?.req_0?.data
        const qrc = extractQrcContent(await decryptQrcHex(data?.lyric || ''))
        if (qrc.includes(']') && /\(\d+,\d+\)/.test(qrc)) {
            let trans = ''
            if (data?.trans) {
                trans = extractQrcContent(await decryptQrcHex(data.trans))
                if (!trans) {
                    try { trans = decodeURIComponent(escape(atob(data.trans))) } catch { trans = '' }
                }
            }
            return { lyric: qrc, tlyric: trans, word: true }
        }
    } catch { /* 回退普通歌词 */ }
    return { ...(await get_lyric(songmid, cookie)), word: false }
}

export { get_yrc }
