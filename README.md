# Edge TTS Worker

免费的微软 Edge TTS API，部署在 Cloudflare Workers。

## 接口
- `GET /tts?text=你好&voice=zh-CN-XiaoxiaoNeural` 返回 mp3
- `POST /v1/audio/speech` `{"input":"你好","voice":"zh-CN-XiaoxiaoNeural"}`
- `GET /` 自带试听页面

## 部署
```
npm i
npx wrangler deploy
```
或连接 GitHub 仓库自动部署。
