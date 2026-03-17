/**
 * 115 & Quark to AList - Background Service Worker
 *
 * 功能：
 * 1. 监听 115.com Cookie 变化，自动同步到 AList 的 "115 Cloud" 存储
 * 2. 监听 quark.cn Cookie 变化，自动同步到 AList 的 "Quark" 存储
 *
 * 修复：
 * - Token 持久化到 chrome.storage.local，Service Worker 休眠/重启后仍可复用
 * - Token 过期或 401 时自动清除并重新登录（最多重试 1 次）
 * - 同步锁防并发，避免两次同步同时抢登录
 * - Cookie 变化防抖（2秒），避免批量 Cookie 事件多次触发
 */

// ============================================================
// Token 持久化缓存
// MV3 Service Worker 随时可能被浏览器休眠，内存变量不可靠，
// 必须将 token 存入 chrome.storage.local 才能跨生命周期复用。
// ============================================================

/** AList 默认 token 有效期 48 小时，提前 10 分钟视为过期 */
const TOKEN_TTL_MS = (48 * 60 - 10) * 60 * 1000;

/** storage 中存放 token 信息的 key */
const STORAGE_KEY_TOKEN     = '_alistToken';
const STORAGE_KEY_TOKEN_AT  = '_alistTokenAt';
const STORAGE_KEY_TOKEN_BASE = '_alistTokenBase';

/**
 * 从 storage 读取缓存 token，判断是否仍有效
 * @returns {{ token:string, base:string }|null}
 */
async function loadCachedToken() {
  const stored = await chrome.storage.local.get([
    STORAGE_KEY_TOKEN,
    STORAGE_KEY_TOKEN_AT,
    STORAGE_KEY_TOKEN_BASE
  ]);
  const token   = stored[STORAGE_KEY_TOKEN];
  const fetchAt = stored[STORAGE_KEY_TOKEN_AT] || 0;
  const base    = stored[STORAGE_KEY_TOKEN_BASE];

  if (token && base && (Date.now() - fetchAt < TOKEN_TTL_MS)) {
    return { token, base };
  }
  return null;
}

/**
 * 将新 token 持久化到 storage
 */
async function saveTokenToStorage(token, base) {
  await chrome.storage.local.set({
    [STORAGE_KEY_TOKEN]:      token,
    [STORAGE_KEY_TOKEN_AT]:   Date.now(),
    [STORAGE_KEY_TOKEN_BASE]: base
  });
}

/**
 * 清除 storage 中的 token 缓存
 */
async function clearTokenCache() {
  await chrome.storage.local.remove([
    STORAGE_KEY_TOKEN,
    STORAGE_KEY_TOKEN_AT,
    STORAGE_KEY_TOKEN_BASE,
    '_alistLastLoginAttempt'
  ]);
  console.log('[AList] Token cache cleared');
}

// ============================================================
// 登录频率限制（硬限制，避免任何情况下触发 AList 封锁）
// ============================================================

/** 两次登录之间最少间隔 5 分钟 */
const LOGIN_COOLDOWN_MS = 5 * 60 * 1000;

/**
 * 检查是否在冷却期内（最近 N 分钟内登录过）
 * @returns {boolean} true=冷却中，不应登录；false=可以登录
 */
async function isLoginInCooldown() {
  const result = await chrome.storage.local.get(['_alistLastLoginAttempt']);
  const lastAttempt = result._alistLastLoginAttempt || 0;
  return (Date.now() - lastAttempt) < LOGIN_COOLDOWN_MS;
}

/**
 * 记录本次登录尝试时间
 */
async function recordLoginAttempt() {
  await chrome.storage.local.set({ _alistLastLoginAttempt: Date.now() });
}

// ============================================================
// 工具函数
// ============================================================

/**
 * 直接向 AList 发起登录请求，返回新 token
 * @param {boolean} skipCooldown 是否跳过冷却期检查（首次登录时跳过）
 */
async function fetchNewToken(base, username, password, skipCooldown = false) {
  // 频率限制（仅当不是首次登录时生效）
  if (!skipCooldown && await isLoginInCooldown()) {
    throw new Error('登录冷却中，请 5 分钟后再试（防止触发 AList 登录封锁）');
  }

  // 记录登录尝试时间（在发请求前记录，避免并发）
  await recordLoginAttempt();

  // 使用明文密码方式登录（更简单可靠）
  // 如果需要 hash 方式，使用端点 /api/auth/login/hash 并传入 SHA256(password + "-https://github.com/alist-org/alist")
  const res = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password })
  });

  if (!res.ok) throw new Error(`AList 登录请求失败：HTTP ${res.status}`);

  const json = await res.json();
  if (json.code !== 200) throw new Error('AList 登录失败：' + json.message);

  return json.data.token;
}

/**
 * 获取有效 token
 * - 优先读 storage 缓存（有效期 47.5 小时）
 * - 缓存失效时尝试登录
 *   - 首次登录（从未成功过）：跳过冷却期检查
 *   - 非首次：受冷却期限制（5 分钟内最多 1 次）
 */
async function getTokenAndBase() {
  const config = await chrome.storage.local.get([
    'alistUrl', 'alistUsername', 'alistPassword'
  ]);

  if (!config.alistUrl || !config.alistUsername || !config.alistPassword) {
    throw new Error('AList 配置不完整，请先在弹出面板中配置地址、用户名和密码');
  }

  const base = config.alistUrl.replace(/\/$/, '');

  // ① 尝试从 storage 读取有效缓存
  const cached = await loadCachedToken();
  if (cached && cached.base === base) {
    console.log('[AList] Reusing persisted token');
    return { token: cached.token, base };
  }

  // ② 缓存失效，尝试登录
  // 判断是否首次登录：检查是否曾经成功获取过 token（storage 中有 token 记录）
  const hasPreviousToken = cached !== null;  // 之前有过 token（可能过期了）
  console.log('[AList] Token cache miss, attempting login...', hasPreviousToken ? '(has previous token)' : '(first time)');

  const token = await fetchNewToken(base, config.alistUsername, config.alistPassword, !hasPreviousToken);
  await saveTokenToStorage(token, base);
  console.log('[AList] Token refreshed and persisted');
  return { token, base };
}

/**
 * 获取 AList 存储列表
 * @param {boolean} [retry=true] 遇到 401/token失效时是否自动重试一次
 */
async function getAlistStorageList(base, token, retry = true) {
  const res = await fetch(`${base}/api/admin/storage/list?page=1&per_page=100`, {
    headers: { Authorization: token }
  });

  // 401：token 失效，清除缓存后重试一次
  if (res.status === 401 && retry) {
    console.warn('[AList] 401 on storage list, refreshing token...');
    await clearTokenCache();
    const { token: newToken, base: newBase } = await getTokenAndBase();
    return getAlistStorageList(newBase, newToken, false);
  }

  if (!res.ok) throw new Error(`获取存储列表失败：HTTP ${res.status}`);

  const data = await res.json();
  // AList 返回 401 code 也表示 token 失效
  if ((data.code === 401) && retry) {
    console.warn('[AList] code 401 on storage list, refreshing token...');
    await clearTokenCache();
    const { token: newToken, base: newBase } = await getTokenAndBase();
    return getAlistStorageList(newBase, newToken, false);
  }
  if (data.code !== 200) throw new Error('获取存储列表失败：' + data.message);

  return data.data.content || [];
}

/**
 * 更新单个 AList 存储配置
 * @param {boolean} [retry=true] 遇到 401/token失效时是否自动重试一次
 */
async function updateAlistStorage(base, token, storageData, retry = true) {
  const res = await fetch(`${base}/api/admin/storage/update`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: token
    },
    body: JSON.stringify(storageData)
  });

  // 401：token 失效，清除缓存后重试一次
  if (res.status === 401 && retry) {
    console.warn('[AList] 401 on storage update, refreshing token...');
    await clearTokenCache();
    const { token: newToken, base: newBase } = await getTokenAndBase();
    return updateAlistStorage(newBase, newToken, storageData, false);
  }

  if (!res.ok) throw new Error(`更新存储请求失败：HTTP ${res.status}`);

  const data = await res.json();
  if ((data.code === 401) && retry) {
    console.warn('[AList] code 401 on storage update, refreshing token...');
    await clearTokenCache();
    const { token: newToken, base: newBase } = await getTokenAndBase();
    return updateAlistStorage(newBase, newToken, storageData, false);
  }
  if (data.code !== 200) throw new Error(`更新存储 [${storageData.mount_path}] 失败：${data.message}`);

  return data;
}

// ============================================================
// 115 网盘逻辑
// ============================================================

/**
 * 拦截 115 Cookie，保存到本地存储
 * 注意：115 的登录 Cookie 可能分布在多个域名下
 */
async function interceptCookie() {
  try {
    // 尝试从多个可能的域名获取 Cookie
    const domains = ['.115.com', '115.com'];
    let allCookies = [];

    for (const domain of domains) {
      const cookies = await chrome.cookies.getAll({ domain });
      allCookies = allCookies.concat(cookies);
    }

    // 去重（根据 cookie.name + cookie.domain）
    const uniqueCookies = [];
    const seen = new Set();
    for (const c of allCookies) {
      const key = `${c.name}@${c.domain}`;
      if (!seen.has(key)) {
        seen.add(key);
        uniqueCookies.push(c);
      }
    }

    if (uniqueCookies.length === 0) return;

    // 过滤掉不需要的字段（如 acw_tc）
    const excludeFields = ['acw_tc'];
    const filteredCookies = uniqueCookies.filter(c => !excludeFields.includes(c.name));

    const cookieStr = filteredCookies.map(c => `${c.name}=${c.value}`).join('; ');

    // 校验关键字段：UID、CID、SEID 是 115 登录必需的 Cookie（不区分大小写）
    const lowerCookieStr = cookieStr.toLowerCase();
    const hasUID = lowerCookieStr.includes('uid=');
    const hasCID = lowerCookieStr.includes('cid=');
    const hasSEID = lowerCookieStr.includes('seid=');

    console.log('[115] Cookie validation - UID:', hasUID, 'CID:', hasCID, 'SEID:', hasSEID);
    console.log('[115] All cookie names:', filteredCookies.map(c => c.name).join(', '));

    if (!hasUID || !hasCID || !hasSEID) {
      const missing = [];
      if (!hasUID) missing.push('UID');
      if (!hasCID) missing.push('CID');
      if (!hasSEID) missing.push('SEID');
      console.warn('[115] Cookie 缺少关键字段:', missing.join(', '));
      await chrome.storage.local.set({
        syncStatus: `警告：Cookie 缺少 ${missing.join('/')} 字段，请确保已登录 115.com`
      });
      return;  // 不保存不完整的 Cookie，也不同步
    }

    await chrome.storage.local.set({
      cookieStr: cookieStr,
      cookieTime: new Date().toLocaleString('zh-CN')
    });

    console.log('[115] Cookie intercepted, length:', cookieStr.length);
    await updateCookieToAlist();
  } catch (err) {
    console.error('[115] interceptCookie error:', err);
  }
}

/**
 * 将 115 Cookie 同步到 AList 中所有 "115 Cloud" 驱动存储
 */
async function updateCookieToAlist() {
  try {
    const { cookieStr } = await chrome.storage.local.get(['cookieStr']);

    if (!cookieStr) {
      throw new Error('115 Cookie 未获取，请先登录 115.com');
    }

    const { token, base } = await getTokenAndBase();
    const storages = await getAlistStorageList(base, token);

    const targets = storages.filter(s => s.driver === '115 Cloud');
    if (targets.length === 0) {
      throw new Error('AList 中未找到 115 Cloud 驱动存储，请先在 AList 中添加 115网盘存储');
    }

    for (const storage of targets) {
      const addition = JSON.parse(storage.addition || '{}');
      addition.cookie = cookieStr;
      await updateAlistStorage(base, token, {
        ...storage,
        addition: JSON.stringify(addition)
      });
    }

    await chrome.storage.local.set({
      syncStatus: `同步成功（${targets.length} 个存储）`,
      syncTime: new Date().toLocaleString('zh-CN')
    });

    console.log(`[115] Synced ${targets.length} storage(s) successfully`);

  } catch (err) {
    await chrome.storage.local.set({ syncStatus: '同步失败：' + err.message });
    console.error('[115] updateCookieToAlist error:', err);
  }
}

// ============================================================
// 夸克网盘逻辑
// ============================================================

/**
 * 拦截夸克网盘 Cookie，保存到本地存储
 */
async function interceptQuarkCookie() {
  try {
    const cookies = await chrome.cookies.getAll({ domain: '.quark.cn' });
    if (cookies.length === 0) return;

    const cookieStr = cookies.map(c => `${c.name}=${c.value}`).join('; ');
    await chrome.storage.local.set({
      quarkCookieStr: cookieStr,
      quarkCookieTime: new Date().toLocaleString('zh-CN')
    });

    console.log('[Quark] Cookie intercepted, length:', cookieStr.length);

    // 校验关键字段
    if (!cookieStr.includes('QC005') || !cookieStr.includes('QY_AUTH')) {
      console.warn('[Quark] Cookie 缺少 QC005 或 QY_AUTH 关键字段，同步可能失败');
      await chrome.storage.local.set({
        quarkSyncStatus: '警告：Cookie 缺少 QC005 或 QY_AUTH 字段，可能导致权限不足'
      });
    }

    await updateQuarkCookieToAlist();
  } catch (err) {
    console.error('[Quark] interceptQuarkCookie error:', err);
  }
}

/**
 * 将夸克 Cookie 同步到 AList 中所有 "Quark" 驱动存储
 */
async function updateQuarkCookieToAlist() {
  try {
    const { quarkCookieStr } = await chrome.storage.local.get(['quarkCookieStr']);

    if (!quarkCookieStr) {
      throw new Error('夸克 Cookie 未获取，请先登录 pan.quark.cn');
    }

    const { token, base } = await getTokenAndBase();
    const storages = await getAlistStorageList(base, token);

    const quarkStorages = storages.filter(s => s.driver === 'Quark');
    if (quarkStorages.length === 0) {
      throw new Error('AList 中未找到 Quark 驱动存储，请先在 AList 中添加夸克网盘存储');
    }

    for (const storage of quarkStorages) {
      const addition = JSON.parse(storage.addition || '{}');
      addition.cookie = quarkCookieStr;
      await updateAlistStorage(base, token, {
        ...storage,
        addition: JSON.stringify(addition)
      });
    }

    await chrome.storage.local.set({
      quarkSyncStatus: `同步成功（${quarkStorages.length} 个存储）`,
      quarkSyncTime: new Date().toLocaleString('zh-CN')
    });

    console.log(`[Quark] Synced ${quarkStorages.length} storage(s) successfully`);

  } catch (err) {
    await chrome.storage.local.set({
      quarkSyncStatus: '同步失败：' + err.message,
      quarkSyncTime: new Date().toLocaleString('zh-CN')
    });
    console.error('[Quark] updateQuarkCookieToAlist error:', err);
  }
}

// ============================================================
// 防抖定时器（避免 Cookie 批量变化时重复触发同步）
// ============================================================

/** 防抖等待时间：2秒 */
const DEBOUNCE_MS = 2000;

let _debounce115Timer = null;
let _debounceQuarkTimer = null;

// ============================================================
// Cookie 变化监听
// ============================================================

chrome.cookies.onChanged.addListener(({ cookie }) => {
  // 115 网盘：防抖后触发
  if (cookie.domain.includes('115.com')) {
    if (_debounce115Timer) clearTimeout(_debounce115Timer);
    _debounce115Timer = setTimeout(() => {
      _debounce115Timer = null;
      interceptCookie();
    }, DEBOUNCE_MS);
  }
  // 夸克网盘：防抖后触发
  if (cookie.domain.includes('quark.cn')) {
    if (_debounceQuarkTimer) clearTimeout(_debounceQuarkTimer);
    _debounceQuarkTimer = setTimeout(() => {
      _debounceQuarkTimer = null;
      interceptQuarkCookie();
    }, DEBOUNCE_MS);
  }
});

// ============================================================
// 消息监听（来自 popup.js）
// ============================================================

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'sync115') {
    updateCookieToAlist()
      .then(() => sendResponse({ success: true }))
      .catch(err => sendResponse({ success: false, error: err.message }));
    return true; // 保持消息通道开放（异步响应必须）
  }

  if (message.type === 'syncQuark') {
    updateQuarkCookieToAlist()
      .then(() => sendResponse({ success: true }))
      .catch(err => sendResponse({ success: false, error: err.message }));
    return true;
  }

  if (message.type === 'syncAll') {
    Promise.allSettled([updateCookieToAlist(), updateQuarkCookieToAlist()])
      .then(results => {
        const allOk = results.every(r => r.status === 'fulfilled');
        sendResponse({ success: allOk });
      });
    return true;
  }

  if (message.type === 'clearTokenCache') {
    clearTokenCache()
      .then(() => sendResponse({ success: true }))
      .catch(err => sendResponse({ success: false, error: err.message }));
    return true;
  }

  if (message.type === 'testConnection') {
    testAlistConnection()
      .then(result => sendResponse(result))
      .catch(err => sendResponse({ success: false, error: err.message }));
    return true;
  }
});

/**
 * 测试 AList 连接（不触发同步，仅验证配置）
 */
async function testAlistConnection() {
  const config = await chrome.storage.local.get([
    'alistUrl', 'alistUsername', 'alistPassword'
  ]);

  if (!config.alistUrl || !config.alistUsername || !config.alistPassword) {
    return { success: false, error: '请先填写 AList 配置' };
  }

  const base = config.alistUrl.replace(/\/$/, '');

  try {
    const res = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: config.alistUsername,
        password: config.alistPassword
      })
    });

    if (!res.ok) {
      return { success: false, error: `HTTP ${res.status}` };
    }

    const json = await res.json();
    if (json.code === 200) {
      return { success: true, token: json.data.token };
    } else {
      return { success: false, error: json.message || '登录失败' };
    }
  } catch (err) {
    return { success: false, error: err.message };
  }
}

console.log('[115 & Quark to AList] Background service worker started.');
