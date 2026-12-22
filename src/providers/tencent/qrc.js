// QQ 音乐 QRC 逐字歌词解密。
// QRC 是 hex 编码的密文：非标准三重 DES（QQ 私有变体）加密 + zlib 压缩。
// 变体与标准 DES 的差异：密钥按两个小端 32 位字取位、PC-1 的 D 部分表
// 有几位顺序不同、PC-2 取 D 部分时偏移一位、S 盒有两处取值不同、
// IP/FP 使用 QQ 的置换规则。仅用于歌词解密，不作任何安全用途。

const KEYS = ['!@#)(*$%', '123ZXC!@', '!@#)(NHL'].map((s) =>
    Uint8Array.from(s, (c) => c.charCodeAt(0)),
)

const PC1_C = [56, 48, 40, 32, 24, 16, 8, 0, 57, 49, 41, 33, 25, 17, 9, 1, 58, 50, 42, 34, 26, 18, 10, 2, 59, 51, 43, 35]
const PC1_D = [62, 54, 46, 38, 30, 22, 14, 6, 61, 53, 45, 37, 29, 21, 13, 5, 60, 52, 44, 36, 28, 20, 12, 4, 27, 19, 11, 3]
const PC2 = [13, 16, 10, 23, 0, 4, 2, 27, 14, 5, 20, 9, 22, 18, 11, 3, 25, 7, 15, 6, 26, 19, 12, 1, 40, 51, 30, 36, 46, 54, 29, 39, 50, 44, 32, 47, 43, 48, 38, 55, 33, 52, 45, 41, 49, 35, 28, 31]
const SHIFTS = [1, 1, 2, 2, 2, 2, 2, 2, 1, 2, 2, 2, 2, 2, 2, 1]
const E_BOX = [32, 1, 2, 3, 4, 5, 4, 5, 6, 7, 8, 9, 8, 9, 10, 11, 12, 13, 12, 13, 14, 15, 16, 17, 16, 17, 18, 19, 20, 21, 20, 21, 22, 23, 24, 25, 24, 25, 26, 27, 28, 29, 28, 29, 30, 31, 32, 1]
const P_BOX = [16, 7, 20, 21, 29, 12, 28, 17, 1, 15, 23, 26, 5, 18, 31, 10, 2, 8, 24, 14, 32, 27, 3, 9, 19, 13, 30, 6, 22, 11, 4, 25]
const IP_RULE = [34, 42, 50, 58, 2, 10, 18, 26, 36, 44, 52, 60, 4, 12, 20, 28, 38, 46, 54, 62, 6, 14, 22, 30, 40, 48, 56, 64, 8, 16, 24, 32, 33, 41, 49, 57, 1, 9, 17, 25, 35, 43, 51, 59, 3, 11, 19, 27, 37, 45, 53, 61, 5, 13, 21, 29, 39, 47, 55, 63, 7, 15, 23, 31]
const INV_IP_RULE = [37, 5, 45, 13, 53, 21, 61, 29, 38, 6, 46, 14, 54, 22, 62, 30, 39, 7, 47, 15, 55, 23, 63, 31, 40, 8, 48, 16, 56, 24, 64, 32, 33, 1, 41, 9, 49, 17, 57, 25, 34, 2, 42, 10, 50, 18, 58, 26, 35, 3, 43, 11, 51, 19, 59, 27, 36, 4, 44, 12, 52, 20, 60, 28]
const S_BOXES = [
    [14, 4, 13, 1, 2, 15, 11, 8, 3, 10, 6, 12, 5, 9, 0, 7, 0, 15, 7, 4, 14, 2, 13, 1, 10, 6, 12, 11, 9, 5, 3, 8, 4, 1, 14, 8, 13, 6, 2, 11, 15, 12, 9, 7, 3, 10, 5, 0, 15, 12, 8, 2, 4, 9, 1, 7, 5, 11, 3, 14, 10, 0, 6, 13],
    [15, 1, 8, 14, 6, 11, 3, 4, 9, 7, 2, 13, 12, 0, 5, 10, 3, 13, 4, 7, 15, 2, 8, 15, 12, 0, 1, 10, 6, 9, 11, 5, 0, 14, 7, 11, 10, 4, 13, 1, 5, 8, 12, 6, 9, 3, 2, 15, 13, 8, 10, 1, 3, 15, 4, 2, 11, 6, 7, 12, 0, 5, 14, 9],
    [10, 0, 9, 14, 6, 3, 15, 5, 1, 13, 12, 7, 11, 4, 2, 8, 13, 7, 0, 9, 3, 4, 6, 10, 2, 8, 5, 14, 12, 11, 15, 1, 13, 6, 4, 9, 8, 15, 3, 0, 11, 1, 2, 12, 5, 10, 14, 7, 1, 10, 13, 0, 6, 9, 8, 7, 4, 15, 14, 3, 11, 5, 2, 12],
    [7, 13, 14, 3, 0, 6, 9, 10, 1, 2, 8, 5, 11, 12, 4, 15, 13, 8, 11, 5, 6, 15, 0, 3, 4, 7, 2, 12, 1, 10, 14, 9, 10, 6, 9, 0, 12, 11, 7, 13, 15, 1, 3, 14, 5, 2, 8, 4, 3, 15, 0, 6, 10, 10, 13, 8, 9, 4, 5, 11, 12, 7, 2, 14],
    [2, 12, 4, 1, 7, 10, 11, 6, 8, 5, 3, 15, 13, 0, 14, 9, 14, 11, 2, 12, 4, 7, 13, 1, 5, 0, 15, 10, 3, 9, 8, 6, 4, 2, 1, 11, 10, 13, 7, 8, 15, 9, 12, 5, 6, 3, 0, 14, 11, 8, 12, 7, 1, 14, 2, 13, 6, 15, 0, 9, 10, 4, 5, 3],
    [12, 1, 10, 15, 9, 2, 6, 8, 0, 13, 3, 4, 14, 7, 5, 11, 10, 15, 4, 2, 7, 12, 9, 5, 6, 1, 13, 14, 0, 11, 3, 8, 9, 14, 15, 5, 2, 8, 12, 3, 7, 0, 4, 10, 1, 13, 11, 6, 4, 3, 2, 12, 9, 5, 15, 10, 11, 14, 1, 7, 6, 0, 8, 13],
    [4, 11, 2, 14, 15, 0, 8, 13, 3, 12, 9, 7, 5, 10, 6, 1, 13, 0, 11, 7, 4, 9, 1, 10, 14, 3, 5, 12, 2, 15, 8, 6, 1, 4, 11, 13, 12, 3, 7, 14, 10, 15, 6, 8, 0, 5, 9, 2, 6, 11, 13, 8, 1, 4, 10, 7, 9, 5, 0, 15, 14, 2, 3, 12],
    [13, 2, 8, 4, 6, 15, 11, 1, 10, 9, 3, 14, 5, 0, 12, 7, 1, 15, 13, 8, 10, 3, 7, 4, 12, 5, 6, 11, 0, 14, 9, 2, 7, 11, 4, 1, 9, 12, 14, 2, 0, 6, 10, 13, 15, 3, 5, 8, 2, 1, 14, 7, 4, 10, 8, 13, 15, 12, 9, 0, 3, 5, 6, 11],
]

// 按 QQ 的方式从 8 字节密钥取位：密钥视为两个小端 32 位字
function permuteFromKey(key, table) {
    let out = 0n
    for (const pos of table) {
        const byteIndex = (pos >> 5) * 4 + 3 - ((pos & 31) >> 3)
        const bit = (key[byteIndex] >> (7 - (pos & 7))) & 1
        out = (out << 1n) | BigInt(bit)
    }
    return out
}

function keySchedule(key, decrypt) {
    let c = permuteFromKey(key, PC1_C) << 4n
    let d = permuteFromKey(key, PC1_D) << 4n
    const subs = new Array(16)
    for (let i = 0; i < 16; i++) {
        const s = BigInt(SHIFTS[i])
        c = ((c << s) | (c >> (28n - s))) & 0xfffffff0n
        d = ((d << s) | (d >> (28n - s))) & 0xfffffff0n
        let sub = 0n
        for (const pos of PC2) {
            // QQ 怪癖：D 部分取位时 pos - 27（标准应为 pos - 28）
            const bit = pos < 28 ? (c >> BigInt(31 - pos)) & 1n : (d >> BigInt(31 - (pos - 27))) & 1n
            sub = (sub << 1n) | bit
        }
        subs[decrypt ? 15 - i : i] = sub
    }
    return subs
}

function permute64(value, rule) {
    let out = 0n
    for (const src of rule) out = (out << 1n) | ((value >> BigInt(64 - src)) & 1n)
    return out
}

function fFunction(r, sub) {
    let e = 0n
    for (const src of E_BOX) e = (e << 1n) | BigInt((r >>> (32 - src)) & 1)
    const x = e ^ sub
    let sOut = 0
    for (let j = 0; j < 8; j++) {
        const a = Number((x >> BigInt(42 - 6 * j)) & 0x3fn)
        const idx = (a & 0x20) | ((a & 0x1f) >> 1) | ((a & 0x01) << 4)
        sOut = (sOut << 4) | S_BOXES[j][idx]
    }
    let res = 0
    for (const src of P_BOX) res = (res << 1) | ((sOut >>> (32 - src)) & 1)
    return res >>> 0
}

function desBlock(block, subs) {
    let value = 0n
    for (const b of block) value = (value << 8n) | BigInt(b)
    const permuted = permute64(value, IP_RULE)
    let left = Number(permuted >> 32n)
    let right = Number(permuted & 0xffffffffn)
    for (let i = 0; i < 15; i++) {
        const next = (left ^ fFunction(right, subs[i])) >>> 0
        left = right
        right = next
    }
    left = (left ^ fFunction(right, subs[15])) >>> 0
    const out = permute64((BigInt(left) << 32n) | BigInt(right), INV_IP_RULE)
    const bytes = new Uint8Array(8)
    for (let i = 0; i < 8; i++) bytes[i] = Number((out >> BigInt(56 - 8 * i)) & 0xffn)
    return bytes
}

const SCHEDULES = [
    keySchedule(KEYS[2], true),
    keySchedule(KEYS[1], false),
    keySchedule(KEYS[0], true),
]

async function inflate(bytes) {
    const stream = new DecompressionStream('deflate')
    const decompressed = new Response(new Blob([bytes]).stream().pipeThrough(stream))
    return new Uint8Array(await decompressed.arrayBuffer())
}

/** 解密 hex 编码的 QRC 密文，返回明文（XML 包裹的逐字歌词）；失败返回 '' */
export async function decryptQrcHex(hex) {
    if (!hex || hex.length % 16 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) return ''
    const data = new Uint8Array(hex.length / 2)
    for (let i = 0; i < data.length; i++) data[i] = parseInt(hex.substr(i * 2, 2), 16)
    const out = new Uint8Array(data.length)
    for (let i = 0; i < data.length; i += 8) {
        let block = data.subarray(i, i + 8)
        for (const subs of SCHEDULES) block = desBlock(block, subs)
        out.set(block, i)
    }
    // 解密明文是 zlib 流 + 块对齐的零填充；DecompressionStream 对流后
    // 的尾部字节报错，逐个裁掉尾部零字节重试（最多一块 8 字节填充）。
    // 晴天等少数歌 zlib 流恰好块对齐、无填充，所以此前只有它们能解。
    for (let trim = 0; trim <= 8; trim++) {
        if (trim > 0 && out[out.length - trim] !== 0) break
        try {
            const plain = await inflate(out.subarray(0, out.length - trim))
            const start = plain[0] === 0xef && plain[1] === 0xbb && plain[2] === 0xbf ? 3 : 0
            return new TextDecoder().decode(plain.subarray(start))
        } catch { /* 继续裁剪重试 */ }
    }
    return ''
}

/** 从解密后的 QRC XML 中取出 LyricContent 逐字歌词文本 */
export function extractQrcContent(xml) {
    const match = xml.match(/LyricContent="([\s\S]*?)"\s*\/?>/)
    if (!match) return xml.includes('[') ? xml : ''
    return match[1]
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&')
}
