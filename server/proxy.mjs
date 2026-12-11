// 生产环境用：为 nginx 提供 GD 音乐台接口代理（监听 127.0.0.1:5175）
import http from 'node:http';
import { requestGdApi } from './gdApi.mjs';

const PORT = Number(process.env.GD_PROXY_PORT) || 5175;

const server = http.createServer(async (req, res) => {
  if (!req.url || !req.url.startsWith('/api.php')) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }

  try {
    const result = await requestGdApi(req.url);
    res.writeHead(result.status, {
      'Content-Type': result.contentType,
      'Cache-Control': 'no-store',
    });
    res.end(result.text);
  } catch (error) {
    console.error('GD API 代理失败:', error);
    res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ detail: '音乐接口暂时不可用，请稍后重试' }));
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`GD API 代理已启动: http://127.0.0.1:${PORT}`);
});
