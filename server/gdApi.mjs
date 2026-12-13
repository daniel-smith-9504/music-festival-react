// GD音乐台接口代理客户端
// 该接口带有 WAF 校验：首次请求会返回 403 + Set-Cookie，带上 Cookie 重试即可通过。
// 浏览器跨域请求无法完成该流程，因此统一由本地/同源代理转发。
const GD_API_ORIGIN = 'https://music-api.gdstudio.xyz';
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const REFERER = 'https://music.gdstudio.xyz/';

const cookies = new Map();

const cookieHeader = () => [...cookies.entries()].map(([key, value]) => `${key}=${value}`).join('; ');

const absorbCookies = (response) => {
  const list =
    typeof response.headers.getSetCookie === 'function'
      ? response.headers.getSetCookie()
      : [response.headers.get('set-cookie')].filter(Boolean);

  list.forEach(raw => {
    const pair = raw.split(';')[0];
    const index = pair.indexOf('=');
    if (index > 0) {
      cookies.set(pair.slice(0, index).trim(), pair.slice(index + 1).trim());
    }
  });
};

const isChallenge = (status, text) => status === 403 && /btwaf|检测中|challenge/i.test(text);

/**
 * 请求 GD 音乐台接口
 * @param {string} pathWithQuery 形如 /api.php?types=search...
 */
export const requestGdApi = async (pathWithQuery, attempt = 0) => {
  const headers = {
    Accept: 'application/json',
    'User-Agent': USER_AGENT,
    Referer: REFERER,
  };

  const cookie = cookieHeader();
  if (cookie) headers.Cookie = cookie;

  const response = await fetch(`${GD_API_ORIGIN}${pathWithQuery}`, { headers });
  absorbCookies(response);
  const text = await response.text();

  // WAF 首次访问会返回挑战页，带上刚下发的 Cookie 重试
  if (isChallenge(response.status, text) && attempt < 2) {
    return requestGdApi(pathWithQuery, attempt + 1);
  }

  // 上游偶发 5xx（含 Cloudflare 521），稍等后重试一次
  if (response.status >= 500 && attempt < 1) {
    await new Promise(resolve => setTimeout(resolve, 800));
    return requestGdApi(pathWithQuery, attempt + 1);
  }

  const contentType = response.headers.get('content-type') || 'application/json; charset=utf-8';

  try {
    JSON.parse(text);
  } catch {
    return {
      status: 502,
      contentType: 'application/json; charset=utf-8',
      text: JSON.stringify({ detail: '音乐接口暂时不可用，请稍后重试' }),
    };
  }

  return { status: response.status, contentType, text };
};
