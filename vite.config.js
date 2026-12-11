import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { requestGdApi } from './server/gdApi.mjs'

// 开发/预览环境：同源代理 GD 音乐台接口，避免浏览器跨域与 WAF 校验问题
const gdApiProxy = () => {
  const middleware = async (req, res, next) => {
    if (!req.url || !req.url.startsWith('/api.php')) {
      next()
      return
    }

    try {
      const result = await requestGdApi(req.url)
      if (result.status >= 400) {
        console.log('[gdapi]', decodeURIComponent(req.url), '=>', result.status, result.text.slice(0, 200))
      }
      res.statusCode = result.status
      res.setHeader('Content-Type', result.contentType)
      res.setHeader('Cache-Control', 'no-store')
      res.end(result.text)
    } catch (error) {
      console.error('GD API 代理失败:', error)
      res.statusCode = 502
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.end(JSON.stringify({ detail: '音乐接口暂时不可用，请稍后重试' }))
    }
  }

  return {
    name: 'gd-api-proxy',
    configureServer(server) {
      server.middlewares.use('/gdapi', middleware)
    },
    configurePreviewServer(server) {
      server.middlewares.use('/gdapi', middleware)
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), gdApiProxy()],
})
