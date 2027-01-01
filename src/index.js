import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';

export default {
  async fetch(request) {
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: cors() });
    }

    // GET /tts?text=你好&voice=zh-CN-XiaoxiaoNeural
    if (url.pathname === '/tts' && request.method === 'GET') {
      const text = url.searchParams.get('text') || '';
      const voice = url.searchParams.get('voice') || 'zh-CN-XiaoxiaoNeural';
      return synth(text, voice);
    }

    // POST /v1/audio/speech  {"input":"你好","voice":"zh-CN-XiaoxiaoNeural"}
    if (url.pathname === '/v1/audio/speech' && request.method === 'POST') {
      let body;
      try { body = await request.json(); } catch { return err(400, 'invalid JSON'); }
      const text = (body.input || '').toString();
      const voice = (body.voice || 'zh-CN-XiaoxiaoNeural').toString();
      return synth(text, voice);
    }

    if (url.pathname === '/') {
      return new Response(HTML, { headers: { 'content-type': 'text/html; charset=utf-8' } });
    }

    return err(404, 'not found');
  },
};

async function synth(text, voice) {
  if (!text) return err(400, 'text/input is required');
  if (text.length > 2000) return err(400, 'text too long (max 2000 chars)');
  try {
    const tts = new MsEdgeTTS();
    await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    const { audioStream } = await tts.toStream(text);
    const chunks = [];
    for await (const c of audioStream) chunks.push(c);
    return new Response(concat(chunks), {
      headers: {
        'content-type': 'audio/mpeg',
        'cache-control': 'public, max-age=86400',
        ...cors(),
      },
    });
  } catch (e) {
    return err(502, 'TTS failed: ' + (e?.message || e));
  }
}

function cors() {
  return { 'access-control-allow-origin': '*' };
}
function err(code, msg) {
  return new Response(JSON.stringify({ error: msg }), {
    status: code,
    headers: { 'content-type': 'application/json', ...cors() },
  });
}
function concat(chunks) {
  const total = chunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

const HTML = `<!doctype html><html><head><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>Edge TTS Worker</title></head><body style="font-family:system-ui;max-width:600px;margin:40px auto;padding:0 16px">
<h2>Edge TTS Worker</h2>
<p>免费 TTS API（微软 Edge 接口）。仅限自用，勿公开滥用。</p>
<p><b>GET</b> /tts?text=你好&voice=zh-CN-XiaoxiaoNeural</p>
<p><b>POST</b> /v1/audio/speech {"input":"你好","voice":"zh-CN-XiaoxiaoNeural"}</p>
<p><input id=t style="width:100%" value="你好，这是 Cloudflare Worker 上的免费语音合成。"><br>
<select id=v><option>zh-CN-XiaoxiaoNeural</option><option>zh-CN-YunxiNeural</option><option>zh-CN-YunyangNeural</option><option>zh-CN-XiaoyiNeural</option><option>en-US-AriaNeural</option></select>
<button onclick="go()">试听</button><br><audio id=a controls style="width:100%"></audio></p>
<script>
async function go(){
  const u=new URL('/tts',location.origin);
  u.searchParams.set('text',document.getElementById('t').value);
  u.searchParams.set('voice',document.getElementById('v').value);
  document.getElementById('a').src=u;
}
</script></body></html>`;
