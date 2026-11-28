# 📖 AirportManager 完整使用说明书（小白 3 分钟图解上手版）

本说明书适用于 **Windows / macOS / Linux / NAS (Docker) / 手机 (iOS & Android)** 用户，配合 **FlClash、Clash Verge Rev、Karing、Mihomo Party、ClashMi、ClashBox / Bettbox、Stash、Shadowrocket (小火箭)** 等主流客户端使用。

## 🖼️ 一图看懂：电脑端 & 手机端怎么用

<p align="center">
  <img src="./guide-pc.svg" alt="电脑端 3 步极速上手图解" width="100%" />
</p>

<p align="center">
  <img src="./guide-mobile.svg" alt="手机端 3 种使用方式图解" width="100%" />
</p>

---

## 一、如何安装与启动

### 方式 A：Windows 一键安装包 `.exe`（最推荐，像装普通软件一样！）
1. 前往 [Releases 最新版页面](https://github.com/daguov6-beep/AirportManager/releases/latest) 直接下载 **`AirportManager-vX.X.X-Setup.exe`**。
2. **双击运行，一路点「下一步」即可**（无需管理员权限、无需安装 Node.js），安装完成会自动在桌面创建 `AirportManager` 图标并在右下角系统托盘静默运行，同时自动打开控制面板：
   - **管理面板地址**：`http://127.0.0.1:25599`
   - **永久统一聚合订阅**：`http://127.0.0.1:25599/sub`
3. 右键点击右下角蓝色盾牌托盘图标，可随时 **🌐 打开管理面板**、**📋 复制永久订阅链接**、勾选 **🚀 开机自动启动** 或 **🛑 退出**。（如需免安装绿色版，可下载同页面的 `Windows-x64-Portable.zip`，解压后根目录也只有 `AirportManager.exe` 一个程序，双击即用！）

### 方式 B：macOS / Linux 运行
```bash
git clone https://github.com/daguov6-beep/AirportManager.git
cd AirportManager
node server.mjs
```
打开浏览器访问 `http://127.0.0.1:25599`。

### 方式 C：Docker / NAS（群晖 / 威联通 / 飞牛OS / 软路由）
```bash
git clone https://github.com/daguov6-beep/AirportManager.git
cd AirportManager
docker compose up -d
```
启动后访问 `http://<你的NAS或服务器IP>:25599`，所有加密数据自动持久化在 `./data` 目录。如需给公网或内网管理后台加访问密码，在 `docker-compose.yml` 环境变量中设置 `ADMIN_PASSWORD=你的密码` 即可。

### 方式 D：纯手机用户（没有电脑，苹果 / 安卓通用免费云端版）
1. 在手机浏览器点击一键免费部署：[**Deploy to Render**](https://render.com/deploy?repo=https://github.com/daguov6-beep/AirportManager)（或将本仓库导入 **Zeabur / ClawCloud / Railway** 等支持 Docker 的免费云平台）。
2. 在环境变量 **`ADMIN_PASSWORD`** 中填写你自己的专属后台密码，点击部署等待约 1 分钟，平台会分配给你一个专属 HTTPS 网址。
3. 手机浏览器打开专属网址，输入用户名 `admin` 与你的密码登录面板，粘贴你的机场订阅链接；顶部会自动生成带安全 Token 的专属 HTTPS 订阅链接（`https://你的网址/sub?token=xxxx`），直接复制到 **Shadowrocket / Karing / FlClash / Stash / Bettbox** 导入即可随时随地更新！

---

## 二、3 步极速上手

### 第 1 步：把你的机场放进「加密保险箱」
点击面板右上角 **➕ 新增机场**（或点击已有卡片上的 **✏️ 账号/域名**），根据你的机场类型二选一：
- **🤖 官网自动登录换链模式**（推荐用于无验证码的 V2Board / Xboard / SSPanel 机场）：
  - 填好机场名称、官网域名（支持换行填多个备用域名 + 防失联发布页）、登录邮箱和密码，点保存。
  - 以后哪怕机场换域名、重置订阅，后台都会**自动重登官网换取新链接**；也能直接在卡片上点 **🧨 重置换链** 一键重置订阅。
- **🔗 仅导入订阅链接模式**（适用于开启了 Cloudflare 人机验证的机场）：
  - 选择「仅导入订阅链接」，把机场后台或原客户端里的订阅 URL 粘贴进去，下方依然可以放心填官网和账号密码作 **AES-256 加密备忘**（密码框支持点 **👁️** 查看，卡片支持 **🔑 复制密码**）。
  - 如果该订阅链接以后过期或失效，系统会**自动弹出 Windows 桌面通知**提醒你更新。

### 第 2 步：按需勾选你的分流与防断流策略
在页面中部的 **🎛️ 策略控制中心** 按需点选（全部即时重编译生效）：
1. **🧊 防断流稳态档位（推荐保持默认「纯粘性·仅断线换」）**：
   - 使用原生 `fallback` 粘性锁定，**绝不因延迟正常波动而乱切节点**，彻底告别手机/网页提示「网络已重新连接」；只有当前节点真正超时断线时，才平滑切换到下一个最稳大带宽节点。
2. **🛡️ 广告拦截与净网中心**：
   - **过滤广告/流量假节点**（默认开）：彻底清除 `剩余流量`、`套餐到期`、`发布页广告` 等伪装节点。
   - **代理层去广告 (`REJECT`)**（默认关防误杀）：按需勾选开启，内置 `AWAvenue 秋风` / `anti-AD` / `Loyalsoldier` 开源规则，也支持自定义命名和导入自己的规则 URL。
3. **📡 运营商三网/单网筛选**：
   - 电信宽带选 **🔵 电信 (CT)**、联通选 **🟠 联通 (CU)**、移动选 **🟢 移动 (CM)**，或选 **⚡ 仅三网/通用**，自动过滤跨运营商绕路卡顿的单网节点。
4. **🎯 地区顺延优先级 & 🤖 AI 锁区隔离**：
   - 直接勾选解析出来的地区并点 **`◀` `▶`** 调整顺延顺序（默认 `美国 → 新加坡 → 日本 → 德国`）。
   - 开启 **AI 锁区隔离** 后：日常网页、看视频、**GitHub** 照跑低延迟港澳节点，而 **ChatGPT / Claude / Gemini / Cursor / Copilot / Grok** 自动隔离港澳节点防封号/锁区。
5. **⬇️ 大文件下载专用分流区**：
   - 自动把 **HuggingFace 模型、GitHub Releases、Docker Hub、PyPI、Steam、网盘** 分流到低倍率（`0.1x/0.5x`）或你指定的大流量机场，不烧主力机场小流量。
6. **🧩 指定应用进程分流 (`PROCESS-NAME`)**：
   - 点击 **🔍 扫描本机运行中软件**，一键把 `Cursor.exe` 加入 AI 通道、`steam.exe` 加入下载通道、`WeChat.exe` / `baidunetdisk.exe` 加入强制直连（不遵循系统代理的游戏/终端请同时打开客户端 TUN 模式）。

### 第 3 步：客户端一次导入，几乎所有主流软件通用！

> **💡 给新手的定心丸（不用担心换软件用不了）**：  
> 很多人以为“不同代理软件必须用不一样的订阅格式”——其实本工具输出的是业界通用的 **标准 Clash / Mihomo YAML 订阅**，**以下所有主流客户端全部直接原生兼容，复制同一条 `/sub` 链接即可使用**：
> - **电脑端 (Win/Mac/Linux)**：FlClash、Clash Verge Rev、Karing、Mihomo Party、Clash Nyanpasu、ClashMi、ClashBox / Bettbox
> - **手机/平板端 (iOS/Android)**：Karing、FlClash、Clash Meta for Android、Stash、Shadowrocket (小火箭)

在顶部蓝色卡片里，任选一种方式导入你的客户端：
- **⚡ FlClash / 🔥 Clash Verge Rev / 🦋 Karing**：直接点面板上的 **一键导入按钮**，或点 **📋 复制订阅链接**（`http://127.0.0.1:25599/sub`）手动添加为远程订阅。
- **导入后节点组怎么选**：
  - 在客户端里把主选组 **`🚀 日常上网主选`** 保持默认（`⚡ 日常极速优选`）即可；AI、GitHub、下载、应用进程等规则已经自动分流，无需手动来回切！
- **📱 手机/平板端怎么共用同一套订阅？**
  - 在面板底部「展开修改高级设置」中勾选 **开启局域网多设备订阅共享**，重启后顶部会出现一条带安全 Token 的局域网链接（如 `http://192.168.x.x:25599/sub?token=xxxx`），同 Wi-Fi 下的手机 **Karing / FlClash / Shadowrocket** 导入即可共享全部节点与策略！（管理面板与密码库依然严格限制仅电脑本机 `127.0.0.1` 可访问。）

---

## 三、常见问题解答 (FAQ)

**Q1：机场提示重置订阅、或者我自己在官网重置了订阅怎么办？**
- 开启「官网自动登录换链」的机场：无需任何手动操作，巡检发现旧链接失效（401/403/404/超时）会自动重登拿新链；也可以点卡片上的 **🔄 同步节点** 或 **🧨 重置换链** 立即生效。
- 「仅导入订阅链接」的机场：旧链接失效时桌面会弹窗提醒，粘贴新链接保存即可。

**Q2：某个机场快到期了，聚合在一起会不会拖垮其他机场？**
- 不会！提前 14 天（可改）或流量低于 10% 时会自动弹出 Windows 桌面通知提醒；真正到期或流量耗尽后，引擎会**自动将该机场从聚合池剔除**，其他健康机场完全不受影响。

**Q3：FlClash / Clash Verge 升级或重装后，配置会丢吗？**
- 不会！AirportManager 运行在完全独立的目录中。即使卸载重装客户端，只要重新导入一次 `http://127.0.0.1:25599/sub`，所有机场和分流策略 1 秒恢复。

**Q4：换新电脑怎么迁移？**
- 在旧电脑面板底部点 **💾 导出完整备份(含账密)** 得到一个 JSON 文件；新电脑启动 AirportManager 后点 **📤 导入备份恢复** 选中该文件即可 1 秒还原并重新 AES-256 加密。

**Q5：我的账号密码安全吗？会上传到任何服务器吗？**
- **绝对不会！** 本项目纯本地运行、零第三方依赖、无任何遥测上报；密码经 `AES-256-GCM` 加密保存在本地 `data/vault.enc.json` 中。
