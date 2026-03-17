/**
 * popup.js - 弹出面板逻辑
 * 
 * 负责：
 * 1. 从 chrome.storage.local 读取并展示 115 和夸克的 Cookie 状态
 * 2. AList 配置的读取与保存
 * 3. 手动同步按钮事件绑定
 */

// ============================================================
// 工具函数
// ============================================================

/**
 * 截断字符串，超出部分显示省略号
 */
function truncate(str, maxLen = 60) {
  if (!str) return null;
  return str.length > maxLen ? str.substring(0, maxLen) + '...' : str;
}

/**
 * 根据状态文本推断样式类名
 */
function getStatusClass(status) {
  if (!status) return '';
  if (status.includes('成功')) return 'success';
  if (status.includes('失败') || status.includes('错误')) return 'error';
  if (status.includes('警告') || status.includes('缺少')) return 'warning';
  if (status.includes('中...') || status.includes('同步中')) return 'syncing';
  return '';
}

/**
 * 禁用/启用按钮，并可设置临时文字
 */
function setButtonState(btn, disabled, text) {
  btn.disabled = disabled;
  if (text !== undefined) btn.innerHTML = text;
}

// ============================================================
// 115 网盘状态更新
// ============================================================

async function update115Elements() {
  const { cookieStr, cookieTime, syncStatus } =
    await chrome.storage.local.get(['cookieStr', 'cookieTime', 'syncStatus']);

  const cookieEl = document.getElementById('cookieStr');
  const timeEl = document.getElementById('cookieTime');
  const statusEl = document.getElementById('syncStatus');

  if (cookieStr) {
    cookieEl.textContent = truncate(cookieStr, 60);
    cookieEl.title = cookieStr;
    cookieEl.classList.remove('empty');
  } else {
    cookieEl.textContent = '未获取（请登录 115.com）';
    cookieEl.classList.add('empty');
  }

  if (cookieTime) {
    timeEl.textContent = cookieTime;
    timeEl.classList.remove('empty');
  } else {
    timeEl.textContent = '-';
  }

  if (syncStatus) {
    statusEl.textContent = syncStatus;
    statusEl.className = 'sync-status ' + getStatusClass(syncStatus);
  }
}

// ============================================================
// 夸克网盘状态更新
// ============================================================

async function updateQuarkElements() {
  const { quarkCookieStr, quarkCookieTime, quarkSyncStatus } =
    await chrome.storage.local.get(['quarkCookieStr', 'quarkCookieTime', 'quarkSyncStatus']);

  const cookieEl = document.getElementById('quarkCookieStr');
  const timeEl = document.getElementById('quarkCookieTime');
  const statusEl = document.getElementById('quarkSyncStatus');

  if (quarkCookieStr) {
    cookieEl.textContent = truncate(quarkCookieStr, 60);
    cookieEl.title = quarkCookieStr;
    cookieEl.classList.remove('empty');
  } else {
    cookieEl.textContent = '未获取（请登录 pan.quark.cn）';
    cookieEl.classList.add('empty');
  }

  if (quarkCookieTime) {
    timeEl.textContent = quarkCookieTime;
    timeEl.classList.remove('empty');
  } else {
    timeEl.textContent = '-';
  }

  if (quarkSyncStatus) {
    statusEl.textContent = quarkSyncStatus;
    statusEl.className = 'sync-status ' + getStatusClass(quarkSyncStatus);
  }
}

// ============================================================
// AList 配置加载
// ============================================================

async function loadConfig() {
  const { alistUrl, alistUsername, alistPassword } =
    await chrome.storage.local.get(['alistUrl', 'alistUsername', 'alistPassword']);

  if (alistUrl) document.getElementById('alistUrl').value = alistUrl;
  if (alistUsername) document.getElementById('alistUsername').value = alistUsername;
  if (alistPassword) document.getElementById('alistPassword').value = alistPassword;
}

// ============================================================
// 按钮事件绑定
// ============================================================

document.addEventListener('DOMContentLoaded', async () => {
  // 初始化数据
  await Promise.all([
    update115Elements(),
    updateQuarkElements(),
    loadConfig()
  ]);

  // -------- 保存 AList 配置 --------
  document.getElementById('saveConfigBtn').addEventListener('click', async () => {
    const url = document.getElementById('alistUrl').value.trim();
    const username = document.getElementById('alistUsername').value.trim();
    const password = document.getElementById('alistPassword').value.trim();

    if (!url || !username || !password) {
      document.getElementById('testConnStatus').textContent = '⚠️ 请填写完整配置';
      document.getElementById('testConnStatus').style.color = '#b45309';
      return;
    }

    await chrome.storage.local.set({
      alistUrl: url,
      alistUsername: username,
      alistPassword: password
    });

    const saveBtn = document.getElementById('saveConfigBtn');
    const originalText = saveBtn.innerHTML;
    setButtonState(saveBtn, true, '✅ 已保存');
    setTimeout(() => {
      setButtonState(saveBtn, false, originalText);
    }, 1500);
  });

  // -------- 测试连接 --------
  const testConnBtn = document.getElementById('testConnBtn');
  testConnBtn.addEventListener('click', async () => {
    const statusEl = document.getElementById('testConnStatus');
    statusEl.textContent = '测试中...';
    statusEl.style.color = '#1a73e8';
    setButtonState(testConnBtn, true, '<span class="spinner"></span>');

    try {
      const resp = await chrome.runtime.sendMessage({ type: 'testConnection' });
      if (resp.success) {
        statusEl.textContent = '✅ 连接成功，用户名密码正确';
        statusEl.style.color = '#188038';
      } else {
        statusEl.textContent = '❌ ' + (resp.error || '连接失败');
        statusEl.style.color = '#c5221f';
      }
    } catch (e) {
      statusEl.textContent = '❌ 错误：' + e.message;
      statusEl.style.color = '#c5221f';
    }

    setButtonState(testConnBtn, false, '🔌 测试连接');
  });

  // -------- 手动同步 115 --------
  const sync115Btn = document.getElementById('sync115Btn');
  sync115Btn.addEventListener('click', async () => {
    setButtonState(sync115Btn, true, '<span class="spinner"></span> 同步中...');
    document.getElementById('syncStatus').textContent = '同步中...';
    document.getElementById('syncStatus').className = 'sync-status syncing';

    try {
      await chrome.runtime.sendMessage({ type: 'sync115' });
    } catch (e) {
      console.error(e);
    }

    // 延迟刷新状态
    setTimeout(async () => {
      await update115Elements();
      setButtonState(sync115Btn, false, '⚡ 手动同步 115');
    }, 2000);
  });

  // -------- 手动同步夸克 --------
  const syncQuarkBtn = document.getElementById('syncQuarkBtn');
  syncQuarkBtn.addEventListener('click', async () => {
    setButtonState(syncQuarkBtn, true, '<span class="spinner"></span> 同步中...');
    document.getElementById('quarkSyncStatus').textContent = '同步中...';
    document.getElementById('quarkSyncStatus').className = 'sync-status syncing';

    try {
      await chrome.runtime.sendMessage({ type: 'syncQuark' });
    } catch (e) {
      console.error(e);
    }

    // 延迟刷新状态
    setTimeout(async () => {
      await updateQuarkElements();
      setButtonState(syncQuarkBtn, false, '⚡ 手动同步夸克');
    }, 2000);
  });

  // -------- 同步全部 --------
  const syncAllBtn = document.getElementById('syncAllBtn');
  syncAllBtn.addEventListener('click', async () => {
    setButtonState(syncAllBtn, true, '<span class="spinner"></span> 全量同步中...');

    // 同时更新两个状态为"同步中"
    document.getElementById('syncStatus').textContent = '同步中...';
    document.getElementById('syncStatus').className = 'sync-status syncing';
    document.getElementById('quarkSyncStatus').textContent = '同步中...';
    document.getElementById('quarkSyncStatus').className = 'sync-status syncing';

    try {
      await chrome.runtime.sendMessage({ type: 'syncAll' });
    } catch (e) {
      console.error(e);
    }

    // 延迟刷新两个状态
    setTimeout(async () => {
      await Promise.all([update115Elements(), updateQuarkElements()]);
      setButtonState(syncAllBtn, false, '🚀 立即同步全部');
    }, 3000);
  });

  // -------- 清除 Token 缓存 --------
  const clearCacheBtn = document.getElementById('clearCacheBtn');
  clearCacheBtn.addEventListener('click', async () => {
    setButtonState(clearCacheBtn, true, '清除中...');
    const statusEl = document.getElementById('clearCacheStatus');

    try {
      await chrome.runtime.sendMessage({ type: 'clearTokenCache' });
      statusEl.textContent = '✅ 已清除，可重新尝试同步';
      statusEl.style.color = '#188038';
    } catch (e) {
      statusEl.textContent = '❌ 清除失败：' + e.message;
      statusEl.style.color = '#c5221f';
    }

    setButtonState(clearCacheBtn, false, '🗑️ 清除 Token 缓存');
  });
});
