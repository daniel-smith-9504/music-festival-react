// 音乐API服务
// 主接口：GD音乐台（https://music.gdstudio.xyz），默认通过同源代理 /gdapi 访问
// （接口自带 WAF 校验且经常出现 400/429/5xx，因此客户端做了限流与重试）
// 附加免费音源：Audius（独立音乐，完整播放）、iTunes（官方 30 秒试听）
const GD_API_BASE = import.meta.env?.VITE_GD_API_BASE || '/gdapi/api.php';
const GD_API_DIRECT = 'https://music-api.gdstudio.xyz/api.php';
const AUDIUS_API_BASE = 'https://api.audius.co/v1';
const ITUNES_API_BASE = 'https://itunes.apple.com';
const AUDIUS_APP_NAME = 'MusicFestival';

// GD音乐台当前可用的音源（官方会动态调整；tencent、kuwo、kugou 等已下线，bilibili 接口不返回播放地址）
const VALID_BRS = ['128', '192', '320', '740', '999'];
const RETRYABLE_STATUS = new Set([400, 408, 425, 429, 500, 502, 503, 504, 520, 521, 522, 523, 524]);

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

// 简单的内存缓存，减少重复请求（封面、歌词）
const picCache = new Map();
const lyricCache = new Map();
const CACHE_LIMIT = 200;

const setCache = (cache, key, value) => {
  if (cache.size >= CACHE_LIMIT) {
    cache.delete(cache.keys().next().value);
  }
  cache.set(key, value);
};

// GD 官方文档（更新于 2026-06-26）：5 分钟内不超过 50 次请求
// 为防止短时间内突发触发风控，额外限制 10 秒内最多 4 次
const GD_SHORT_WINDOW_MS = 10000;
const GD_SHORT_MAX = 4;
const GD_LONG_WINDOW_MS = 5 * 60 * 1000;
const GD_LONG_MAX = 45;
const gdRequestTimes = [];

const waitGdSlot = async () => {
  for (;;) {
    const now = Date.now();
    while (gdRequestTimes.length && now - gdRequestTimes[0] >= GD_LONG_WINDOW_MS) {
      gdRequestTimes.shift();
    }
    const recent = gdRequestTimes.filter(time => now - time < GD_SHORT_WINDOW_MS);

    if (recent.length < GD_SHORT_MAX && gdRequestTimes.length < GD_LONG_MAX) {
      gdRequestTimes.push(now);
      return;
    }

    const wait = recent.length >= GD_SHORT_MAX
      ? GD_SHORT_WINDOW_MS - (now - recent[0]) + 100
      : GD_LONG_WINDOW_MS - (now - gdRequestTimes[0]) + 100;
    await sleep(Math.max(wait, 120));
  }
};

// 统一处理 https 图片/音频地址
const normalizeUrl = (raw) => {
  if (typeof raw !== 'string') return '';
  const url = raw.trim();
  if (!url) return '';
  if (url.startsWith('//')) return `https:${url}`;
  if (url.startsWith('http://')) return `https://${url.slice(7)}`;
  return /^https?:\/\//i.test(url) ? url : '';
};

const splitArtists = (artist) => {
  if (Array.isArray(artist)) {
    return artist
      .map(item => (typeof item === 'string' ? item : item?.name || ''))
      .map(name => String(name || '').trim())
      .filter(Boolean);
  }
  if (typeof artist === 'string') {
    return artist.split(/\s*[/、,&]\s*/).map(name => name.trim()).filter(Boolean);
  }
  return [];
};

const isCloudflareError = (data) =>
  Boolean(data && typeof data === 'object' && typeof data.type === 'string' && /cloudflare\.com/i.test(data.type));

// 统一请求：解析 JSON、对上游限流/抖动自动重试、识别业务错误
const fetchJson = async (url, options = {}) => {
  const { retries = 2, gd = false } = options;
  let lastError = null;

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    if (attempt > 0) {
      await sleep(Math.min(800 * 2 ** (attempt - 1), 3000));
    }
    if (gd) {
      await waitGdSlot();
    }

    let response;
    try {
      response = await fetch(url, { headers: { Accept: 'application/json' } });
    } catch {
      lastError = new Error('网络请求失败，请检查网络连接');
      continue;
    }

    const text = await response.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      lastError = new Error('音乐接口返回异常，请稍后重试');
      continue;
    }

    // 业务错误：音源不支持等，不重试，直接提示
    if (data && !Array.isArray(data) && typeof data.detail === 'string' && !isCloudflareError(data)) {
      if (/source.*not supported/i.test(data.detail)) {
        throw new Error('该音源暂未开放，请切换其他音源');
      }
      if (/rate|limit|too many|频繁/i.test(data.detail)) {
        lastError = new Error('请求过于频繁，请稍后再试');
        continue;
      }
      throw new Error(data.detail);
    }

    // 上游抖动（Cloudflare 429/521 等），退避重试
    if (RETRYABLE_STATUS.has(response.status) || isCloudflareError(data)) {
      lastError = new Error(
        response.status === 429 ? '请求过于频繁，请稍后再试' : '音乐接口繁忙，请稍后重试或切换音源'
      );
      continue;
    }

    if (!response.ok) {
      throw new Error(`音乐接口异常（HTTP ${response.status}）`);
    }

    return data;
  }

  throw lastError || new Error('音乐接口暂时不可用，请稍后重试或切换到 Audius / iTunes 音源');
};

// GD 请求：优先同源代理，失败后再尝试直连官方域名（未配置代理的部署环境）
const fetchGd = async (params, options = {}) => {
  const query = new URLSearchParams(params).toString();
  try {
    return await fetchJson(`${GD_API_BASE}?${query}`, { gd: true, ...options });
  } catch (error) {
    const isRelative = !/^https?:\/\//i.test(GD_API_BASE);
    if (!isRelative) throw error;
    return fetchJson(`${GD_API_DIRECT}?${query}`, { gd: true, retries: 1, ...options });
  }
};

// 统一 GD 搜索结果结构
const normalizeGdSong = (item, fallbackSource) => {
  if (!item || item.id === undefined || item.id === null) return null;
  const artists = splitArtists(item.artist);
  return {
    id: String(item.id),
    name: item.name || '未知歌曲',
    artist: artists.length > 0 ? artists : ['未知歌手'],
    album: item.album || '',
    pic_id: item.pic_id || '',
    lyric_id: item.lyric_id !== undefined && item.lyric_id !== null ? String(item.lyric_id) : String(item.id),
    url_id: item.url_id !== undefined && item.url_id !== null ? String(item.url_id) : String(item.id),
    source: item.source || fallbackSource,
  };
};

const searchAudius = async (keyword, count) => {
  const limit = Math.min(Math.max(count, 1), 50);
  const data = await fetchJson(
    `${AUDIUS_API_BASE}/tracks/search?query=${encodeURIComponent(keyword)}&app_name=${AUDIUS_APP_NAME}&limit=${limit}`,
    { retries: 2 }
  );
  const tracks = Array.isArray(data?.data) ? data.data : [];
  return tracks
    .filter(track => track && track.is_streamable !== false && track.is_delete !== true)
    .map(track => ({
      id: String(track.id),
      name: track.title || '未知歌曲',
      artist: [track.user?.name || '未知歌手'],
      album: track.genre || 'Audius',
      pic_id: track.artwork?.['480x480'] || track.artwork?.['150x150'] || '',
      lyric_id: '',
      source: 'audius',
    }));
};

const searchItunes = async (keyword, count) => {
  const limit = Math.min(Math.max(count, 1), 50);
  const data = await fetchJson(
    `${ITUNES_API_BASE}/search?term=${encodeURIComponent(keyword)}&media=music&entity=song&limit=${limit}`,
    { retries: 2 }
  );
  const results = Array.isArray(data?.results) ? data.results : [];
  return results
    .filter(track => track && track.previewUrl)
    .map(track => {
      const artists = splitArtists(track.artistName);
      return {
        id: String(track.trackId),
        name: track.trackName || '未知歌曲',
        artist: artists.length > 0 ? artists : ['未知歌手'],
        album: track.collectionName || '',
        pic_id: String(track.artworkUrl100 || '').replace(/100x100bb/, '500x500bb'),
        lyric_id: '',
        source: 'itunes',
      };
    });
};

export const musicApi = {
  // 搜索音乐（GD 支持 pages 分页；Audius、iTunes 使用各自接口）
  search: async (keyword, source = 'netease', count = 30, page = 1) => {
    const name = (keyword || '').trim();
    if (!name) return [];

    if (source === 'audius') return searchAudius(name, count);
    if (source === 'itunes') return searchItunes(name, count);

    const data = await fetchGd({
      types: 'search',
      source,
      name,
      count: String(count),
      pages: String(page),
    });
    return (Array.isArray(data) ? data : [])
      .map(item => normalizeGdSong(item, source))
      .filter(Boolean);
  },

  // 获取音乐URL（GD 高音质失败时自动降级到 320K）
  getMusicUrl: async (source, id, quality = '320') => {
    if (!id) throw new Error('缺少歌曲ID');

    if (source === 'audius') {
      return {
        url: `${AUDIUS_API_BASE}/tracks/${encodeURIComponent(id)}/stream?app_name=${AUDIUS_APP_NAME}`,
        br: 320,
        from: 'audius',
      };
    }

    if (source === 'itunes') {
      const data = await fetchJson(`${ITUNES_API_BASE}/lookup?id=${encodeURIComponent(id)}&entity=song`, { retries: 2 });
      const track = Array.isArray(data?.results) ? data.results[0] : null;
      const url = normalizeUrl(track?.previewUrl);
      if (!url) throw new Error('该歌曲暂无试听片段');
      return { url, br: 128, from: 'itunes' };
    }

    const br = VALID_BRS.includes(String(quality)) ? String(quality) : '320';
    let data = await fetchGd({ types: 'url', source, id, br });

    // 部分歌曲没有对应高音质资源，退回 320K
    if (!normalizeUrl(data?.url) && Number(br) > 320) {
      data = await fetchGd({ types: 'url', source, id, br: '320' });
    }

    const url = normalizeUrl(data?.url);
    if (!url) throw new Error('该歌曲暂无可用播放地址，请尝试其他音源');
    return { ...data, url };
  },

  // 获取歌词（返回 { lyric, tlyric }）
  getLyric: async (source, id) => {
    if (!id || source === 'audius' || source === 'itunes') return null;

    const cacheKey = `${source}:${id}`;
    if (lyricCache.has(cacheKey)) return lyricCache.get(cacheKey);

    const data = await fetchGd({ types: 'lyric', source, id });
    const result = data && typeof data.lyric === 'string' ? data : null;
    setCache(lyricCache, cacheKey, result);
    return result;
  },

  // 获取专辑封面（pic_id 本身是图片地址时直接返回）
  getAlbumCover: async (source, picId, size = 300) => {
    if (!picId) return null;

    const direct = normalizeUrl(picId);
    if (direct) return direct;
    if (source === 'audius' || source === 'itunes') return null;

    const sizeParam = Number(size) >= 500 ? '500' : '300';
    const cacheKey = `${source}:${picId}:${sizeParam}`;
    if (picCache.has(cacheKey)) return picCache.get(cacheKey);

    try {
      const data = await fetchGd({ types: 'pic', source, id: picId, size: sizeParam });
      const url = normalizeUrl(data?.url);
      setCache(picCache, cacheKey, url || null);
      return url || null;
    } catch (error) {
      console.error('获取专辑封面失败:', error);
      setCache(picCache, cacheKey, null);
      return null;
    }
  },

  // 解析歌单（GD 网易云歌单接口）
  parsePlaylist: async (playlistId, source = 'netease') => {
    const data = await fetchGd({ types: 'playlist', source, id: String(playlistId) });

    const tracks = data?.playlist?.tracks || data?.tracks || [];
    return tracks.map(track => {
      const album = track.al || track.album || {};
      return {
        id: String(track.id),
        name: track.name || '未知歌曲',
        artist: splitArtists(track.ar || track.artists || track.artist),
        album: album.name || '',
        pic_id: album.picUrl || album.pic_str || album.pic || '',
        lyric_id: String(track.id),
        source,
      };
    }).filter(song => song.id && song.name);
  },

  // 获取推荐音乐（使用热门关键词搜索）
  getRecommendations: async () => {
    const keywords = ['热歌', '流行', '华语', '经典', '新歌'];
    const randomKeyword = keywords[Math.floor(Math.random() * keywords.length)];
    try {
      const songs = await musicApi.search(randomKeyword, 'netease', 20);
      return songs.sort(() => Math.random() - 0.5);
    } catch (error) {
      console.error('获取推荐失败:', error);
      return [];
    }
  },
};

export default musicApi;
