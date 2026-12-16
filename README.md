# 多人音频连麦 Demo

一个基于 WebRTC 的小型多人音频连麦与文字聊天演示应用。后端只有一套 Flask-SocketIO 服务，前端直接使用 `public/` 下的 HTML/CSS/JavaScript。

## 功能

- 基于 WebRTC Mesh 的多人音频通话（每个参与者与其他参与者建立点对点连接）
- 同房间文字聊天、成员列表与加入/离开提示
- 自定义或自动生成房间号
- 昵称、头像颜色和消息正文的长度/格式校验

## 技术栈

- 后端：Python、Flask、Flask-SocketIO（threading 模式，`simple-websocket` 提供 WebSocket 支持）
- 前端：原生 HTML/CSS/JavaScript、WebRTC、Socket.IO 客户端
- 信令：Socket.IO（房间内转发 offer / answer / ICE candidate）

## 运行

需要 Python 3.10+ 和已安装 `pip`。在仓库根目录执行：

```bash
python -m pip install -r requirements.txt
python server.py
```

然后打开 <http://localhost:3000>。Windows 下也可以运行 `start.bat` 或 `start.ps1`。

### 配置项

通过环境变量配置，均有本地演示用默认值：

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | 监听地址。仅本机演示时不要改成 `0.0.0.0` |
| `PORT` | `3000` | 监听端口 |
| `FLASK_DEBUG` | `0` | 设为 `1` 开启调试模式（仅限本机） |
| `SECRET_KEY` | 每次启动随机生成 | Flask 会话签名密钥；生产使用请显式配置 |
| `ALLOWED_ORIGINS` | 同源 | 允许跨源连接 Socket.IO 的来源，英文逗号分隔 |

PowerShell 示例：

```powershell
$env:FLASK_DEBUG = "0"
python server.py
```

## 测试

```bash
python -m unittest discover -s tests -v
```

测试覆盖首页/静态资源、加入房间的输入校验、成员广播、文字聊天身份与房间归属、跨房间信令隔离、重复加入清理和断开连接。测试不启动真实浏览器，也不验证麦克风采集、编解码或 NAT 穿透。

## 验证方式

1. 在两个浏览器标签页打开 <http://localhost:3000>，使用相同房间号加入，确认能互相看到成员并听到声音。
2. 在其中一个标签页离开或关闭页面，确认另一方收到离开提示且音频元素被移除。
3. 打开开发者工具确认控制台无 WebRTC 状态错误。

## 文件说明

- `server.py`：唯一的后端入口，包含 Socket.IO 房间、聊天与信令处理
- `public/index.html`：页面模板
- `public/app.js`：麦克风采集、WebRTC 信令、成员/聊天 DOM 渲染
- `public/style.css`：页面样式
- `tests/test_server.py`：后端流程测试

Flask 直接从 `public/` 提供模板和静态文件，不再复制到 `templates/`、`static/`，也不需要在启动脚本里做文件搬运。

## 安全设计

- 服务端校验房间号（1–32 位字母、数字、下划线或连字符）、昵称（去空白后 1–24 字符、不含控制字符）、头像颜色（只允许页面提供的 6 个值）和消息长度（去空白后 1–500 字符）。
- 服务端按连接记住成员所在房间；聊天消息的发送者身份、头像、时间戳和广播房间均由服务端决定，不信任客户端传入的房间或昵称。
- offer/answer/ICE candidate 只转发给与发送者同一房间的目标连接；格式不合法的载荷直接丢弃。
- 前端渲染成员和消息时全部使用 `textContent` 与 DOM API，不把昵称、头像颜色或消息内容拼进 `innerHTML`，因此即使消息包含 HTML 标签也只会显示为文本。
- 同一连接重复加入房间时会先退出旧房间并通知旧成员。

## 已知限制

- **没有账号与鉴权**：知道房间号的人都可以加入房间，不要把它当作私密会议工具。
- 当前只配置了公共 STUN 服务器，没有内置 TURN；在对称 NAT 或严格防火墙下可能无法建立音频通路，需要自行在 `public/app.js` 的 `iceServers` 中配置 TURN。
- 采用 Mesh 拓扑，每增加一个成员都会增加其他成员的连接数，适合小房间演示，不适合大房间。
- 浏览器只允许在 HTTPS 或 `localhost` 安全上下文中使用麦克风。局域网联调需要自行配置 HTTPS 证书和反向代理。
- 内置的 Werkzeug 服务器只用于本地开发和演示，不应直接暴露到公网；生产部署应使用受支持的 WSGI 服务器（如 gunicorn/gevent 或 eventlet 方案）并配置 HTTPS、访问控制和限流。
- Socket.IO 客户端目前从 CDN 加载，离线或 CDN 不可用时页面无法工作。
