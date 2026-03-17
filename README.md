# 115 & Quark to AList

自动将 **115网盘** 和 **夸克网盘** 的 Cookie 同步到 AList 存储配置的 Chrome 浏览器插件。

> 基于 [115-to-alist](https://github.com/yenkn/115-to-alist) 项目改造，新增夸克网盘支持。

---

## 功能特性

| 功能 | 115网盘 | 夸克网盘 |
|------|---------|---------|
| Cookie 自动监听 | ✅ | ✅ |
| AList 自动同步 | ✅ | ✅ |
| 手动触发同步 | ✅ | ✅ |
| 同步状态展示 | ✅ | ✅ |
| 多驱动同时更新 | ✅ | ✅ |

---

## 安装方法

1. 打开 Chrome 浏览器，访问 `chrome://extensions/`
2. 开启右上角**开发者模式**
3. 点击**加载已解压的扩展程序**
4. 选择本项目文件夹

---

## 使用步骤

### 第一步：配置 AList

点击插件图标，在 **AList 配置** 区域填入：
- **地址**：AList 服务地址，如 `http://192.168.1.100:5244`
- **用户名**：AList 管理员账号
- **密码**：AList 管理员密码

点击 **保存配置**。

### 第二步：在 AList 中添加存储

**115网盘**：在 AList 管理后台添加驱动类型为 `115 Cloud` 的存储。

**夸克网盘**：在 AList 管理后台添加驱动类型为 `Quark` 的存储。

### 第三步：登录网盘

**115网盘**：在 Chrome 中访问 `115.com` 并登录，插件会自动捕获并同步 Cookie。

**夸克网盘**：在 Chrome 中访问 `pan.quark.cn` 并登录，插件会自动捕获并同步 Cookie。

> ⚠️ **注意**：获取夸克 Cookie 请使用 Chrome/Edge，不要使用 Firefox。  
> 夸克 Cookie 必须包含 `QC005` 和 `QY_AUTH` 字段，否则 AList 会提示权限不足。

### 第四步：验证同步

打开插件弹出面板，可以看到：
- Cookie 截断预览
- 最后捕获时间
- 同步状态（成功/失败）

如果自动同步未触发，可以手动点击 **手动同步 115** 或 **手动同步夸克** 按钮。

---

## 本地存储 Key 说明

| Key | 说明 |
|-----|------|
| `cookieStr` | 115 Cookie 字符串 |
| `cookieTime` | 115 Cookie 最后捕获时间 |
| `syncStatus` | 115 最后同步状态 |
| `quarkCookieStr` | 夸克 Cookie 字符串 |
| `quarkCookieTime` | 夸克 Cookie 最后捕获时间 |
| `quarkSyncStatus` | 夸克最后同步状态 |
| `alistUrl` | AList 地址 |
| `alistUsername` | AList 用户名 |
| `alistPassword` | AList 密码 |

---

## 常见问题

**Q：登录后插件没有自动同步？**  
A：确认已保存 AList 配置，并且 AList 中已添加对应驱动存储。可手动点击同步按钮并查看状态提示。

**Q：夸克同步提示"权限不足"？**  
A：Cookie 中缺少 `QC005` 或 `QY_AUTH` 字段，请重新在 pan.quark.cn 刷新页面后等待插件重新捕获。

**Q：AList 地址填写格式？**  
A：填写完整的 HTTP 地址和端口，例如 `http://192.168.1.100:5244`，末尾不加斜杠。

**Q：115 和夸克会相互影响吗？**  
A：不会，两个同步流程完全独立，一个失败不影响另一个。

---

## 隐私说明

- 所有 Cookie 数据仅存储在本地 `chrome.storage.local`
- **不上传** 到任何远程服务器
- AList 密码仅在本地以明文存储（浏览器沙箱保护）

---

## 版本历史

| 版本 | 说明 |
|------|------|
| v2.0.0 | 新增夸克网盘支持，AList 配置共享 |
| v1.x | 仅支持 115网盘（原项目） |

---

## 致谢

- [115-to-alist](https://github.com/yenkn/115-to-alist) - 原始项目灵感来源
- [AList](https://github.com/alist-org/alist) - 强大的文件列表程序

---

## License

[MIT License](LICENSE)
