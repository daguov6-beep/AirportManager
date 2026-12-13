# 更新日志与扩展功能说明（CHANGELOG）

> 本页按版本倒序记录 AirportManager 每次迭代的新增功能、视觉升级、交互体验优化与细节改进；核心实用能力总览请见 [README.md](./README.md)。

---

## v3.2.3+hot10（2026-12-13 · 四大开源规则库精华融合 + 双端同步热更新）

### 📚 融合四大顶级开源规则库（零冲突、零劫持、按需可选）
- **默认开启（零副作用即享）**：
  - **🧲 BT / 迅雷 / 内网穿透进程直连防烧流**（`Loyalsoldier/clash-rules` `applications.txt`）：自动放行迅雷、qBittorrent、Motrix、Tailscale、ZeroTier、frp 等下载/内网进程直连，自动启用 `find-process-mode: strict`，且严格排在用户自定义应用进程规则下方不抢优先级。
  - **✈️ Telegram 官方全段 IP 秒连**（`Loyalsoldier/clash-rules` `telegramcidr.txt`）：官方 IPv4/IPv6 CIDR 段走高速出口（`no-resolve`），图片视频加载更快。
- **可选按需开启（默认关闭防误伤）**：
  - **🛡️ GFWList 黑名单极省流模式**（`gfwlist` + `Loyalsoldier/clash-rules` `gfw.txt` / `proxy.txt` / `tld-not-cn.txt`）：仅名单内海外站走代理、未知站与冷门国内站自动直连，且严格位于 AI / 流媒体 / 下载规则下方，不破坏核心分流。
  - **🧬 每日增强 GeoIP / GeoSite 数据库**（`Loyalsoldier/v2ray-rules-dat`）：支持 Mihomo 自动每 24 小时热更新增强版 `geoip.dat` / `geosite.dat`。
  - **📦 精选细分场景扩展包**（`blackmatrix7/ios_rule_script`）：提供 **💳 PayPal 美区防风控**、**🎮 游戏平台全集**、**🎌 巴哈姆特 / 动画疯（台湾）**、**🪟 Microsoft 服务精准加速** 四大精选包，按需勾选。
  - **🕵️ Windows 隐私遥测拦截源**（`Loyalsoldier/v2ray-rules-dat` `win-spy.txt`，精确声明 `format: text`）：纳入去广告规则源下拉选项。
- **在线网页版同步净化**：同步四大规则库核心开关至在线网页版，并彻底移除网页版遗留的 4 个第三方 AI 规则源，消除 `challenges.cloudflare.com` 被误劫持的隐患。

---

## v3.2.3+hot8（2026-12-11 · 全栈安全热更新）

### 🚨 Wi-Fi / 物理网卡 IPv6 & 运营商 IPv6 DNS 泄露高亮强预警
- 新增纯内存零子进程网络体检引擎 `inspectLocalIpv6LeakRisk()`（`0ms`、零黑框闪烁、支持 Windows / macOS / Linux），自动排除 Hyper-V / WSL / Docker / Tailscale / FlClash 等虚拟网卡防止误报。
- 一旦检测到真实物理网卡开启公网 IPv6（自动识别中国移动 `2409:` / 中国电信 `240e:` / 中国联通 `2408:` 等）或系统混入运营商/光猫 IPv6 DNS（如 `fe80::2:1`），主页顶部自动弹出**高亮粗体警示条**，明确说明其会导致 Chrome 绕过代理把地区刷回 `cn`、触发 Gemini `(1060)`，并附 **10 秒图形化关闭法 + 管理员一键禁用/随时恢复命令 + 立即复查按钮**（绝不擅自修改系统网卡设置）。

---

## v3.2.3+hot7（2026-12-11 · 规则与全栈热更新）

### 🇺🇸 Chrome 国家码治本加固（`clientservices.googleapis.com` 精准走美国）
- 在桌面端与在线网页版同步将 `DOMAIN,clientservices.googleapis.com` 置顶高于 `am_ai_extra`，默认自动优先分流至 **`🇺🇸 美国AI洁净优选`**（无美国 AI 组时自动降级至 `🇺🇸 美国测速组` / `🤖 AI专属解锁`，零悬空引用；手动全局锁其他区时尊重锁区），让 Chrome Finch/Variations 拉取的 `X-Country` 稳定返回 `us`，从源头防止 `variations_country` 被刷回非美区。

---

## v3.2.3+hot6（2026-12-11 · 规则与全栈热更新）

### 🛡️ Gemini 防 `(1060)` 跨区分裂全量加固（双端 + 云端规则同步）
- 将实时抓包发现的 6 个 Gemini 会话伴生域名（`play.googleapis.com`、`signaler-pa.clients6.google.com`、`signaler-pa.googleapis.com`、`aicode.googleapis.com`、`jnn-pa.googleapis.com`、`ogads-pa.clients6.google.com`）统一收归 `🤖 AI专属解锁` 与 `GOOGLE_AI_SUITE_DOMAINS`，彻底消除对话中途因日志/信令接口走去香港节点而突然触发 `(1060)` 地区受限的问题。
- 严格保留 `play.google.com`、`gvt1.com`、`dl.google.com` 等大文件下载域名留在日常高速通道，不影响 Google Play 下载速度，不额外消耗 AI 池流量。

---

## v3.2.3+hot5（2026-12-10 · 免装热更新）

### 🌍 3D WebGL 卫星地球大屏（桌面端 & 在线网页版双端同步）
- 采用 `Globe.gl`（Three.js WebGL）+ NASA 高清卫星贴图，支持 **🌌 科技蓝夜光大屏 ⇄ 🌍 真实卫星凹凸地形** 一键切换。
- 桌面端对接本机 Mihomo `/connections`，实时呈现活跃任务的 3D 发光卫星飞线（按 AI / 流媒体 / GitHub / 日常分色）与雷达脉冲波纹；支持按机场筛选、点击地区平滑飞镜、一键全屏、一键超省流延迟测速与单节点 4 轮精细体检。
- 页面切换后台、最小化或卡片折叠时自动调用 `pauseAnimation()` 休眠，实现闲时 0% GPU 占用。

<p align="center">
  <img src="./docs/images/globe-3d-preview.jpg" alt="AirportManager 3D WebGL 卫星地球数据大屏预览" width="100%" />
</p>

### 🔕 后台零闪窗与零弹窗细节打磨
- 为 Windows 后端全部子进程调用补充 `windowsHide: true`，消除脱离控制台后的周期性黑框闪烁。
- 右侧「新版本 / 热更新」小方块改为严格无更新即完全隐藏（`display: none !important`），全面取消被动更新弹窗、系统气泡与模态框打扰。

---

## v3.2.3（2026-12-10 · 正式版）

### ⚡ 全栈安全免安装热更新引擎
- 内置独立槽位热更新机制（`DATA_DIR/hot-releases/`），Windows 与 macOS（不破坏 `.app` 代码签名）均可直接免安装包热更新 UI 与后端功能。
- 配套四重防变砖安全网：不可变 Commit SHA 拉取 + 逐文件 SHA-256 哈希校验 + 离线 `node --check` 语法预检 + 10 秒 `/healthz` 看门狗探活失败自动秒回滚；支持一键回退安装包原版。

### 🧩 右侧无打扰升级中心 & 规则 5 分钟秒级热刷
- 取消顶部横幅与启动弹窗，有新版本或热更新时仅在右侧快捷栏顶部点亮绿色小方块；保留 6 小时后台检测并在打开页面时静默复查。
- 新增 5 分钟云端规则库监听，检测到新规则发布立即调用 Mihomo 接口热刷新全部规则源（`POST /api/rules/hot-refresh`）。
- 底部云端滚动播报条优化入场位移，打开即见滚动展示新版本核心收益。

### 🤖 AI 洁净池战绩记忆 & 163 项流式 4 轮实测
- **163 项解锁实测升级为流式逐卡出结果**：每项展示 4 轮稳定圆点（● ● ● ●）+ 中位延迟 + 高清本地矢量彩色小国旗；一键修复需先经 2 轮真测打通且出口国家匹配后，锁定高优先级独立容灾专线（`🔒 已验专线`）。
- **AI 节点战绩记忆引擎**：新节点自动后台增量嗅探，隔离港澳及 `0.1倍` 低价脏节点，统一 Antigravity / CloudCode / Gemini / OAuth / Accounts 同出口零分裂；内置防掏空安全熔断。
- **稳态守护工具**：新增「🛟 恢复纯净稳态」与客户端订阅同步状态实时自检，拆分模块化后端目录并纳入自动化回归测试门禁（`npm test`）。

---

## v3.2.0（2026-12）

- **🔍 分流命中追踪器（Route Trace · 双端同步）**：输入任意域名/IP 秒查命中规则与策略组，桌面端联动 Mihomo 展开实时物理落地节点与延迟。
- **🛡️ 防风控与加速增强**：置顶 `challenges.cloudflare.com` 防反复验证；`sniffer` 排除 Telegram CIDR 与内网/Tailscale 段；内置防 DoH 死锁 `hosts`；新增高倍率节点自动避让与可选 MetaCubeX `.mrs` 二进制规则集。
- **🎯 4 态解锁与风控透视**：新增 Cloudflare Turnstile 风控标红、YouTube 送中检测与 Netflix 两段式区分「原生全解锁 / 仅自制剧」。

---

## v3.1.8（2026-12）

- **⚡ 1 层平铺极速直测引擎**：消除多层嵌套测速组，改为直接平铺 Top 35 主力叶子节点 1 层直测并启用明文 `http://cp.cloudflare.com/generate_204` 零多余 TLS 握手测速。
- **🧹「一键降延迟」精准化**：仅清理真死节点与失效单节点锁定，避免误伤健康线路。

---

## v3.1.6（2026-12）

- **🏎️ 驾驶舱流量统计仪表盘**：主页嵌入式 4 种形态（驾驶舱三联表 / 液态能量球 / 赛博 LED 光环 / 多机场同心环），支持今日/7天/30天/自定义日期、无限流量双轨统计与一键脱敏。
- **🎨 9 套白天/黑夜全站皮肤 + 吉祥物「小航」**：支持一键切换白天/黑夜主题及原创小飞狐状态对话气泡。

---

## v3.1.5（2026-12）

- **🌐 163 项全网解锁实测 & 成绩单 / 分流建议 / 反封禁一键修复**：覆盖 AI、全球流媒体、社交与多地区地方台，支持 Disney+ BAMGrid 与 Netflix 版权剧真实反封禁探测。
- **💎「AI 洁净」与「💰 贵价省流」解绑**：独立开关控制贵价保护，不再误扣大流量 AI 机场的流媒体权重。
