// Edge TTS Worker — 纯 WebSocket 实现，不依赖 msedge-tts
const TRUSTED_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';
const EDGE_VERSION = '130.0.2849.68';

async function gecToken() {
  const ticks = Math.floor((Date.now() / 1000 + 11644473600) * 10000000);
  const rounded = ticks - (ticks % 3000000000);
  const data = new TextEncoder().encode(String(rounded) + TRUSTED_TOKEN);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('').toUpperCase();
}

function ssml(text, voice) {
  const escaped = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='en-US'><voice name='${voice}'>${escaped}</voice></speak>`;
}

async function synthesize(text, voice) {
  const gec = await gecToken();
  const url = `wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1?TrustedClientToken=${TRUSTED_TOKEN}&Sec-MS-GEC=${gec}&Sec-MS-GEC-Version=1-${EDGE_VERSION}&ConnectionId=${crypto.randomUUID().replace(/-/g, '')}`;
  const ws = new WebSocket(url);
  ws.binaryType = 'arraybuffer';

  const audio = [];
  let turnEnd;

  const opened = new Promise((res, rej) => {
    ws.onopen = res;
    ws.onclose = e => rej(new Error('ws closed: ' + e.code + ' ' + e.reason));
    ws.onerror = () => rej(new Error('ws error'));
    setTimeout(() => rej(new Error('ws open timeout')), 10000);
  });
  const done = new Promise((res, rej) => {
    turnEnd = res;
    setTimeout(() => rej(new Error('synthesis timeout')), 30000);
  });

  ws.onmessage = (ev) => {
    if (typeof ev.data === 'string') {
      if (ev.data.includes('Path:turn.end')) { turnEnd(); try { ws.close(); } catch {} }
      return;
    }
    const buf = new Uint8Array(ev.data);
    const hlen = (buf[0] << 8) | buf[1];
    const header = new TextDecoder().decode(buf.slice(2, 2 + hlen));
    if (header.includes('Path:audio')) audio.push(buf.slice(2 + hlen));
  };

  await opened;
  const id = crypto.randomUUID().replace(/-/g, '');
  const ts = new Date().toISOString();
  ws.send(`X-Timestamp:${ts}\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n{"context":{"synthesis":{"audio":{"metadataoptions":{"sentenceBoundaryEnabled":"false","wordBoundaryEnabled":"false"},"outputFormat":"audio-24khz-48kbitrate-mono-mp3"}}}}`);
  ws.send(`X-RequestId:${id}\r\nContent-Type:application/ssml+xml\r\nX-Timestamp:${ts}Z\r\nPath:ssml\r\n\r\n${ssml(text, voice)}`);

  await done;

  const total = audio.reduce((s, a) => s + a.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const a of audio) { out.set(a, o); o += a.length; }
  return out;
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { headers: cors() });

    if (url.pathname === '/tts' && request.method === 'GET') {
      const text = url.searchParams.get('text') || '';
      const voice = url.searchParams.get('voice') || 'zh-CN-XiaoxiaoNeural';
      return synth(text, voice);
    }
    if (url.pathname === '/v1/audio/speech' && request.method === 'POST') {
      let body;
      try { body = await request.json(); } catch { return err(400, 'invalid JSON'); }
      return synth((body.input || '').toString(), (body.voice || 'zh-CN-XiaoxiaoNeural').toString());
    }
    if (url.pathname === '/') return new Response(HTML, { headers: { 'content-type': 'text/html; charset=utf-8' } });
    return err(404, 'not found');
  },
};

async function synth(text, voice) {
  if (!text) return err(400, 'text/input is required');
  if (text.length > 2000) return err(400, 'text too long (max 2000 chars)');
  try {
    const mp3 = await synthesize(text, voice);
    if (!mp3.length) return err(502, 'no audio returned');
    return new Response(mp3, { headers: { 'content-type': 'audio/mpeg', 'cache-control': 'public, max-age=86400', ...cors() } });
  } catch (e) {
    return err(502, 'TTS failed: ' + (e?.message || e));
  }
}

function cors() { return { 'access-control-allow-origin': '*' }; }
function err(code, msg) {
  return new Response(JSON.stringify({ error: msg }), { status: code, headers: { 'content-type': 'application/json', ...cors() } });
}

const HTML = `<!doctype html><html><head><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>Edge TTS Worker</title></head><body style="font-family:system-ui;max-width:600px;margin:40px auto;padding:0 16px">
<h2>Edge TTS Worker</h2>
<p>免费 TTS API（微软 Edge 接口，纯 WebSocket 实现）。仅限自用。</p>
<p><b>GET</b> /tts?text=你好&voice=zh-CN-XiaoxiaoNeural</p>
<p><b>POST</b> /v1/audio/speech {"input":"你好","voice":"zh-CN-XiaoxiaoNeural"}</p>
<p><input id=t style="width:100%" value="你好，这是 Cloudflare Worker 上的免费语音合成。"><br>
<select id=v><option>zh-CN-XiaoxiaoNeural</option><option>zh-CN-YunxiNeural</option><option>zh-CN-YunyangNeural</option><option>zh-CN-XiaoyiNeural</option><option>en-US-AriaNeural</option></select>
<button onclick="go()">试听</button><span id=msg></span><br><audio id=a controls style="width:100%"></audio></p>
<script>
async function go(){
  document.getElementById('msg').textContent=' 生成中…';
  const u=new URL('/tts',location.origin);
  u.searchParams.set('text',document.getElementById('t').value);
  u.searchParams.set('voice',document.getElementById('v').value);
  try{ const r=await fetch(u); if(!r.ok) throw new Error(await r.text());
    document.getElementById('a').src=URL.createObjectURL(await r.blob());
    document.getElementById('msg').textContent='';
  }catch(e){document.getElementById('msg').textContent=' 失败: '+e.message}
}
</script></body></html>`;
