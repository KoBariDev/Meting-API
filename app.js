import api from './src/service/api.js'
import { handler } from './src/template.js'
import { adminPageHandler } from './src/admin/page.js'
import adminRoutes from './src/admin/api.js'
import store from './src/admin/store.js'
import cookieMonitor from './src/admin/cookie-monitor.js'
import abuseDetectorMiddleware from './src/middleware/abuse-detector.js'
import { Hono } from 'hono'
import { logger } from 'hono/logger'
import { cors } from 'hono/cors'
import config from './src/config.js'
import { get_runtime, get_url } from './src/util.js'

const app = new Hono()

const allowedOrigins = (config.CORS_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean)
const corsOptions = allowedOrigins.length > 0 ? {
    origin: (origin) => {
        // 不存在origin时，不设置CORS头，依赖浏览器同源策略
        if (!origin) return null
        return allowedOrigins.includes(origin) ? origin : null
    }
} : {}
app.use('*', cors(corsOptions))
app.use('*', logger())
app.use('*', abuseDetectorMiddleware)

adminRoutes(app)

const getAdminPath = () => {
    const storedPath = store.getAdminPath()
    return storedPath || config.ADMIN_PATH
}

app.use('*', async (c, next) => {
    const adminPath = getAdminPath()
    const path = c.req.path
    
    if (path === '/' + adminPath || path.startsWith('/' + adminPath + '/')) {
        return adminPageHandler(c)
    }
    
    await next()
})

app.get('/api', api)
app.get('/test', handler)
app.get('/', (c) => c.html(`<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>KoBari Music API</title>
<style>
*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;background:linear-gradient(160deg,#eaf2ff,#f7faff 55%,#eef7ff);color:#1c2b3a;min-height:100vh}
.wrap{max-width:860px;margin:0 auto;padding:28px 16px 120px}
h1{font-size:28px;margin:0 0 4px}.sub{color:#5b7186;margin:0 0 20px;font-size:14px}
.card{background:rgba(255,255,255,.75);backdrop-filter:blur(14px);border:1px solid rgba(255,255,255,.9);border-radius:24px;padding:18px;box-shadow:0 12px 32px rgba(60,110,180,.12);margin-bottom:16px}
.row{display:flex;gap:10px;flex-wrap:wrap}
.seg{display:flex;background:#e3edfb;border-radius:999px;padding:4px}
.seg button{border:0;background:transparent;padding:8px 18px;border-radius:999px;cursor:pointer;font-size:14px;color:#456}
.seg button.on{background:#fff;color:#1668dc;font-weight:600;box-shadow:0 2px 8px rgba(60,110,180,.18)}
input{flex:1;min-width:180px;border:1px solid #d5e3f5;border-radius:999px;padding:11px 18px;font-size:15px;outline:none;background:#fff}
input:focus{border-color:#7db3f5}
.btn{border:0;border-radius:999px;padding:11px 22px;background:#1668dc;color:#fff;font-size:15px;cursor:pointer}
.btn:active{transform:scale(.97)}
.song{display:flex;align-items:center;gap:12px;padding:10px;border-radius:16px;cursor:pointer}
.song:hover{background:#eef5ff}.song.playing{background:#e2efff}
.song img{width:48px;height:48px;border-radius:12px;object-fit:cover;background:#dbe9fa}
.song .t{font-weight:600;font-size:15px}.song .a{color:#6b8095;font-size:13px}
.song .idx{color:#93a9bf;width:28px;text-align:right;font-size:13px}
#status{color:#5b7186;font-size:14px;padding:6px 2px}
.player{position:fixed;left:50%;transform:translateX(-50%);bottom:16px;width:min(860px,calc(100% - 24px));background:rgba(255,255,255,.88);backdrop-filter:blur(16px);border-radius:24px;box-shadow:0 16px 40px rgba(60,110,180,.22);padding:14px 18px}
.player .now{font-weight:600;margin-bottom:8px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
audio{width:100%}
code{background:#e3edfb;padding:2px 8px;border-radius:8px;font-size:13px;word-break:break-all}
.api{font-size:13px;color:#456;line-height:2}
</style></head><body><div class="wrap">
<h1>🎵 KoBari Music API</h1><p class="sub">网易云音乐 · QQ 音乐，Meting 兼容接口</p>
<div class="card"><div class="row">
<div class="seg"><button id="s-netease" class="on" onclick="setServer('netease')">网易云</button><button id="s-tencent" onclick="setServer('tencent')">QQ 音乐</button></div>
<input id="q" placeholder="搜索歌曲（QQ 音乐请填歌单 ID）" onkeydown="if(event.key==='Enter')go()">
<button class="btn" onclick="go()">搜索</button>
<button class="btn" style="background:#fff;color:#1668dc;border:1px solid #bcd6f7" onclick="loadPlaylist()">歌单</button>
</div><div id="status">试试搜一首歌，或点「歌单」加载默认歌单</div><div id="list"></div></div>
<div class="card api">接口：<code id="apiurl"></code><br>
type 支持 song / playlist / url / lrc / pic / artist / search，server 为 netease / tencent</div>
</div>
<div class="player"><div class="now" id="now">未播放</div><audio id="audio" controls></audio></div>
<script>
let server='netease',songs=[],cur=-1;
const $=id=>document.getElementById(id);
$('apiurl').textContent=location.origin+'/api?server=netease&type=playlist&id=3197517896';
function setServer(s){server=s;$('s-netease').classList.toggle('on',s==='netease');$('s-tencent').classList.toggle('on',s==='tencent');
$('q').placeholder=s==='netease'?'搜索歌曲，或填歌单 ID 点「歌单」':'填 QQ 音乐歌单 ID 点「歌单」'}
async function fetchSongs(type,id){$('status').textContent='加载中…';
 const r=await fetch('/api?server='+server+'&type='+type+'&id='+encodeURIComponent(id));
 if(!r.ok){$('status').textContent='加载失败（'+r.status+'）';return}
 songs=await r.json();render();$('status').textContent='共 '+songs.length+' 首，点一首播放'}
function render(){$('list').innerHTML=songs.map((s,i)=>
 '<div class="song'+(i===cur?' playing':'')+'" onclick="play('+i+')"><div class="idx">'+(i+1)+'</div><img src="'+(s.pic||'')+'" onerror="this.style.visibility=\'hidden\'"><div><div class="t">'+esc(s.title)+'</div><div class="a">'+esc(s.author)+'</div></div></div>').join('')}
function esc(s){return String(s||'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]))}
function play(i){cur=i;const s=songs[i];$('now').textContent=s.title+' — '+s.author;
 const a=$('audio');a.src=s.url;a.play();render()}
$('audio').addEventListener('ended',()=>{if(cur+1<songs.length)play(cur+1)});
function go(){const q=$('q').value.trim();if(!q)return;
 if(/^\d+$/.test(q))fetchSongs('playlist',q);else fetchSongs('search',q)}
function loadPlaylist(){const q=$('q').value.trim();
 fetchSongs('playlist',/^\d+$/.test(q)?q:(server==='netease'?'3197517896':'7039749142'))}
</script></body></html>
`))

export default app
