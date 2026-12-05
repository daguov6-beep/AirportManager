<div align="center">

<img src="docs/images/logo.svg" width="112" alt="AirportManager 图标">

# AirportManager

**多机场订阅，一处打理。**

在 Windows、macOS、手机浏览器或自有云端集中管理机场订阅与自有 VPS 节点，按角色智能分流，不断流自动更新，一键导入常用客户端。

<p>
  <a href="https://github.com/daguov6-beep/AirportManager/releases/latest"><img src="https://img.shields.io/github/v/release/daguov6-beep/AirportManager?style=flat-square&color=0ea5e9&label=Release" alt="Release"></a>
  <a href="https://github.com/daguov6-beep/AirportManager/blob/main/LICENSE"><img src="https://img.shields.io/github/license/daguov6-beep/AirportManager?style=flat-square&color=f59e0b&label=License" alt="License"></a>
  <a href="https://github.com/daguov6-beep/AirportManager/stargazers"><img src="https://img.shields.io/github/stars/daguov6-beep/AirportManager?style=flat-square&color=eab308&logo=github" alt="Stars"></a>
  <a href="https://github.com/daguov6-beep/AirportManager/releases"><img src="https://img.shields.io/github/downloads/daguov6-beep/AirportManager/total?style=flat-square&color=22c55e&label=Downloads" alt="Downloads"></a>
  <img src="https://img.shields.io/badge/Platform-Win%20%7C%20macOS%20%7C%20Web%20%7C%20Docker-6366f1?style=flat-square" alt="Platform">
  <img src="https://img.shields.io/badge/Vault-AES--256--GCM-14b8a6?style=flat-square" alt="AES-256-GCM">
  <img src="https://img.shields.io/badge/Dependencies-Zero-38bdf8?style=flat-square" alt="Zero Dependencies">
</p>

<a href="https://github.com/daguov6-beep/AirportManager/releases/latest"><img src="docs/images/btn-win.svg" width="210" height="47" alt="免费下载 Windows 版"></a>
&nbsp;
<a href="https://github.com/daguov6-beep/AirportManager/releases/latest"><img src="docs/images/btn-mac.svg" width="210" height="47" alt="免费下载 macOS 版"></a>
&nbsp;
<a href="https://daguov6-beep.github.io/AirportManager/"><img src="docs/images/btn-web.svg" width="210" height="47" alt="打开在线网页版"></a>

<br>

[简体中文](./README.md) · [English](./README_EN.md) · [使用指南](./docs/USER_GUIDE.md) · [更新日志](https://github.com/daguov6-beep/AirportManager/releases) · [反馈问题](https://github.com/daguov6-beep/AirportManager/issues)

</div>

---

## 📥 小白怎么下载？看这一张表就够了

> ⚠️ **新手必看**：千万**不要**点右上角绿色的 `<> Code → Download ZIP`，也不要下 `Source.zip` / `Source code`（那是给程序员看源码的，普通人下了打不开）。请点上方对应按钮进入 **[Releases 最新版页面](https://github.com/daguov6-beep/AirportManager/releases/latest)**，滑到最底部 **`Assets`** 按设备选：

| 你的设备 | 应该下载哪个文件 / 怎么用 | 说明 |
| :--- | :--- | :--- |
| **🪟 Windows 电脑（99% 选这个）** | **[`AirportManager-vX.X.X-Setup.exe`](https://github.com/daguov6-beep/AirportManager/releases/latest)** | 双击安装，像装微信一样简单（想免安装就下 `Windows-x64-Portable.zip`） |
| **🍎 苹果 Mac（M1/M2/M3/M4 芯片）** | **[`AirportManager-vX.X.X-macOS-arm64.dmg`](https://github.com/daguov6-beep/AirportManager/releases/latest)** | 打开后拖进「应用程序」即可（老款 Intel Mac 下 `macOS-x64.dmg`） |
| **📱 手机（iPhone / 安卓）** | **无需下载软件** → **[直接点此打开在线网页版](https://daguov6-beep.github.io/AirportManager/)** | 手机浏览器本地生成不断流动态 `.yaml`，直接导入小火箭/Karing/FlClash |
| **❌ 千万别下** | ~~`Source.zip` / `Source code` / 绿色 `Code`~~ | 纯源代码，没有 `.exe`，普通用户用不了 |

<p align="center">
  <img src="./docs/download-guide.svg" alt="新手下载防踩坑指引" width="100%" />
</p>

---

## 三步用起来

**添加订阅或节点 → 选定角色与规则 → 导入客户端**

<p align="center">
  <img src="./docs/ui-preview.svg" alt="AirportManager 控制面板预览" width="100%" />
</p>

---

## 🔍 分流命中追踪器 · `.mrs` 二进制加速 · 反风控防踩坑升级（v3.2.0 新亮点）

- **🔍 分流命中追踪器（Route Trace · 桌面端 & 网页版双端同步）**：输入任意域名或 IP（如 `challenges.cloudflare.com`、`x.com`、`chatgpt.com`），秒级按当前生效规则顺序定位**命中的精确规则与策略组**；桌面端同步联动本机 Mihomo 内核实时展开**完整物理落地链路与当前延迟**。
- **🛡️ Cloudflare 验证防分裂 & Sniffer 防断连**：显式置顶 `challenges.cloudflare.com` 归位日常主选，消除因上游规则劫持导致的反复人机验证；`sniffer` 新增 `skip-dst-address` 排除 Telegram 12 段官方 CIDR 与内网/Tailscale 段，内置 `hosts` 防 DoH 死锁与修复 Google Play 下载，新增 Steam / Epic / 战网国内 CDN 下载直连。
- **💰 高倍率节点自动防烧流 + ⚡ 可选 `.mrs` 二进制规则集**：自动识别并避开 `1.5x / 2x / 3倍 / 5x / 10x` 高倍率节点进入极速/流媒体/下载池；支持一键开启 **MetaCubeX 官方 `.mrs` 二进制规则集**（体积缩小约 10 倍、内存更低，默认关闭以保持全客户端 100% 兼容）。
- **🎯 4 态解锁与风控透视**：163 项解锁实测新增 **Cloudflare Turnstile 风控标红 (`flagged`)**、`cf-ray` 落地机房识别、**YouTube `INNERTUBE_CONTEXT_GL` 送中检测**与 **Netflix 两段式区分「原生全解锁 / 仅自制剧」**。

---

## 🏎️ 驾驶舱流量统计仪表盘 &amp; 🎨 9 套白天/黑夜皮肤 + 吉祥物「小航」（v3.1.6 新亮点）

- **4 种可切换仪表盘形态（桌面端主页栏嵌入式，零柱状图）**：内置 **🏎️ 驾驶舱三联表**（实体指针 + 红区 + 挡位状态）、**🌊 液态能量球**、**⚡ 赛博 LED 光环**、**🎯 多机场同心环**，支持 `今日 / 近 7 天 / 近 30 天` 及 **自定义起止日期** 统计、单机场筛选、一键脱敏和一键收起。
- **真·不限流量机场双轨统计**：官方有计数的无限流量机场自动记入用量且从有限余量池剥离（绝不拉歪总指针），单选时自动切换「∞ 畅用里程表」；彻底无流量头的无限机场支持本机 FlClash/Mihomo 控制接口轻量实测兜底（严格互斥不双算，零额外订阅请求）。
- **🎨 9 套「☀️ 白天模式 / 🌙 黑暗模式」全站主题 + 原创卡通吉祥物「小航」（桌面端 &amp; 网页版双端同步）**：全新默认清爽 **`🌸 萌宠薰衣草（白天）`**，内置反重力晴空/深空、暖白奶霜、东京霓虹、柔雾拿铁、赛道碳纤红、北欧冰川等 9 套高对比皮肤，支持一键秒切白天/黑夜；搭配原创透明底小飞狐吉祥物「小航」实时状态对话气泡。

---

## 🌐 163 项全网解锁实测 &amp; 🔧 成绩单 / 分流建议 / 反封禁一键修复（v3.1.5 核心亮点）

> 聚合规则到底帮你多打通了多少平台？为什么 Disney+ 首页能开却被封禁、推特打不开、台湾/英国/德国地方台看不了？**无需跳转第三方测速站，软件内点一下出完整成绩单、点一下直接按建议修好！**

- **🏆 成绩单 + 分流建议 + 国旗图鉴 + 和上次比（桌面版 &amp; 网页版双端同步）**：覆盖 **163 项** AI / 全球流媒体 / 社交 / 日美台港韩新欧澳地方台，顶部直出 **总评 / AI / 流媒体 / 社交评级 (S/A/B/C/D) 与地区电视国旗**，左栏按地区给出精确域名分流建议并自带 **「🔧 一键分过去」** 按钮，右栏自动记录本地图鉴与历史变化。
- **🛡️ 真实反封禁探测 + 策略组优先自愈**：直击 **Disney+ BAMGrid GraphQL** 与 **Netflix 版权剧** 接口，彻底揭穿「首页 200 假放行但实际 IP 已被封禁」假象，自动标出 `>2500ms` 龟速节点并在修复时严格拒绝 `>2000ms` 慢节点；流媒体优先归位至健康地区测速容灾组（绝不死绑脆弱单节点），导入新机场订阅后自动激活对应地区规则，零悬空报错。
- **💎「AI 洁净」与「💰 贵价省流」权重解绑**：AI 洁净机场不再一刀切当贵价省用；大流量 AI 机场自动释放流媒体与一键修复能力，真正贵价小流量机场一键点亮 **`💰 贵价省流`** 即可严格避让保护。

<p align="center">
  <img src="./docs/unlock-fix-preview.svg" alt="AirportManager 163 项成绩单与分流建议一键修复预览" width="100%" />
</p>

---

## 功能一览

- **集中管理与自动换链**：把多家机场订阅、自有 VPS 节点（`vless://` / `hy2://` / `trojan://` / `vmess://` / `ss://`）、流量与到期提醒放在一起；官网更换域名或重置订阅时，桌面版可自动重登换链并弹出提醒。
- **5 大机场角色（支持双重角色多选）+ 💰 独立贵价省流开关 + 🔥 临期抢救 + 🩸 斩杀线保底锁死**：支持为同一家机场自由组合多标签（如 **`♾️ 无限流量` + `💎 AI 洁净`**），并将「AI 洁净」与「**💰 贵价省流保护**」彻底解绑（大流量 AI 机场不再被误扣流媒体权重，真正贵价机场一键点亮省流即可保护）；`🔋 不限时备用` 互斥隔离平时 0 消耗；临期大流量（≤14 天余量足）自动优先消耗防浪费；剩余流量掉到 **≤10%** 自动保底降权，触及 **斩杀线（≤2 GB 或 ≤5%）** 自动锁死保命并在页面底部亮起 **新闻联播式自动滚动警报**（绝不断网，支持手动解锁或下月重置自动满血升权）。
- **⚡ 通用主力出口 & 🎬 流媒体单节点指定 + 🗂️ 极简暗黑点阵 4 栏 UI**：支持将千兆/无限流量机场甚至**某条具体单节点**设为通用主力或流媒体专线（断线自动顺延备用池，国内永远直连）；全新 **4 栏清爽导航 + 右侧常驻悬浮工具抽屉（🔔 保底预警 / 🛡️ 广告净网 / 📍 社交 IP / 🩺 AI 体检）**，内置 3 档智能下载策略与默认网站兜底 (`MATCH`)，所有改动即时自动保存。
- **🩺 分地区 AI 防降智体检 + 🚀 真实带宽打擂台（增量测速 · 0 断流）**：桌面版支持按需一键借本机 Mihomo 控制接口（支持 Secret 控制密钥鉴权）做**按机场 × 按地区公平抽样**体检（支持单区 PK 如只测 🇺🇸 美国 / 🇯🇵 日本，且默认开启 7 天增量合并，新导入单节点千兆机场绝不漏测、秒冲榜首）；实测 **ChatGPT / Claude / Gemini 解锁 + 家宽洁净度 + 3MB 真实带宽**，自动写入视频（70%看带宽）与日常（70%看延迟）双维权重。
- **🚀 500+ 大规模节点防卡顿引擎**：非首用地区组与单机场组默认启用 `lazy: true` 按需探测（后台心跳流量与内存直降 ~80%），叠加跨机场同 `协议:地址:端口:密钥` 节点指纹自动去重与分组全局去重，多机场百余条乃至上千条节点依然丝滑不卡顿。
- **AI 洁净池与防断流**：接入开源 AI 规则库（OpenAI / Claude / Gemini / Copilot）与 Mihomo `sniffer` 域名嗅探，自动隔离港澳锁区与廉价脏 IP，专治 Antigravity / Claude / Cursor 反复 Retry；谷歌学术同步走洁净池；平时粘性锁定最稳节点，仅超时断线才秒切。
- **精细化流媒体与省流分流**：独立 **🇺🇸 美区电视/流媒体** 锁定美国节点（Samsung TV Plus / Roku / Sling TV / Xumo / Pluto TV / Tubi / Hulu / Peacock / TikTok 避港防黑屏）；YouTube / Netflix 走亚太高带宽；大文件与游戏（HuggingFace / Docker / Steam / Epic / PS / Xbox）走低倍率下载通道。
- **不断流自动更新**：桌面版支持后台静默升级与客户端 1 小时自动同步；在线网页版支持 Clash / Mihomo 原生 `proxy-providers` 动态自更新 `.yaml`，手机导入一次即可在保持连接不断开的前提下每小时同步节点、每天同步规则。
- **🧠 网站自学习分流 + 🌐 10 大云端规则库 30 分钟极速热同步**：遇到不知名网站默认规则打不开？一键并发诊断直连/代理状态与各地区实时延迟，按**「能解锁 + 延迟最低」**自动绑定地区组；全端（桌面版 / 在线网页版 / Worker 独立部署版）全面挂载 10 个轻量热更新规则库，配合全球 CDN 自动刷缓存，**默认每 30 分钟自动静默同步全网最新规则**（无需升级软件）！
- **📍 国内网站 / 社交平台 IP 属地自定义（通用同区 + 独立分流 + 省流模式）**：支持一键开启**通用统一模式**让全电脑国内网站与社交软件统一走你已有节点中的指定地区（如港澳/日本/新加坡/美国，局域网与 Tailscale 仍直连不掉线），也支持给 **抖音 / 小红书 / 小黑盒 / 微博 / B 站 / 知乎 / 自定义域名** 分别独立指定地区（优先级高于通用模式）；默认开启**🍃 省流模式**（仅接口改 IP，视频与高清图 CDN 仍走国内直连不烧流量）。
- **🛡️ 防 DNS / IPv6 泄露护盾**：内置 `fake-ip` + `respect-rules` + 国内外加密 DoH 分流与 `ipv6: false`，海外域名解析全程走代理加密 DNS，绝不经过国内运营商 DNS，彻底防送中与真实地区暴露（同时放行 `*.lan`、`*.ts.net`、QQ 快捷登录不误伤）。
- **国内无感直连与内网穿透**：内置 `Loyalsoldier/clash-rules` 成熟开源直连库 + Google Play 全家桶高速直通 + 国内网盘（百度/夸克/阿里/115）防烧流直连；完整放行局域网与 **Tailscale（`100.64.0.0/10` / `ts.net`）**，开代理时照常访问家里电脑与 NAS。

---

## 支持你常用的客户端

输出标准 Clash / Mihomo 通用订阅，一个配置通吃全平台主流客户端：

**Windows / Mac / Linux**

![FlClash](https://img.shields.io/badge/FlClash-0ea5e9?style=for-the-badge)
![Clash Verge Rev](https://img.shields.io/badge/Clash%20Verge%20Rev-2563eb?style=for-the-badge)
![Mihomo Party](https://img.shields.io/badge/Mihomo%20Party-6366f1?style=for-the-badge)
![Clash Nyanpasu](https://img.shields.io/badge/Clash%20Nyanpasu-8b5cf6?style=for-the-badge)
![Karing](https://img.shields.io/badge/Karing-22c55e?style=for-the-badge)

**iPhone / iPad / Android**

![Karing](https://img.shields.io/badge/Karing-22c55e?style=for-the-badge)
![FlClash](https://img.shields.io/badge/FlClash-0ea5e9?style=for-the-badge)
![ClashBox / Bettbox](https://img.shields.io/badge/ClashBox%20%2F%20Bettbox-3b82f6?style=for-the-badge)
![ClashMi](https://img.shields.io/badge/ClashMi-14b8a6?style=for-the-badge)
![Stash](https://img.shields.io/badge/Stash-f59e0b?style=for-the-badge)
![Shadowrocket](https://img.shields.io/badge/Shadowrocket%20(%E5%B0%8F%E7%81%AB%E7%AE%AD)-ef4444?style=for-the-badge)

---

## 本机处理，自己掌控

- 桌面版使用本机 `AES-256-GCM` 加密存储账号与配置，零第三方服务器上传。
- 在线网页版完全在手机/电脑浏览器本地运算，零数据库、零日志、无中转后门。
- 如需全天候 HTTPS 在线链接，可将 [`worker/worker.mjs`](./worker/worker.mjs) 部署到你自己的免费 Cloudflare Workers，或用 Docker / Render 一键部署私有实例。
- AirportManager 不提供任何代理节点，也不建立代理连接；导出后请在对应客户端启用配置。

---

## 下载与多端部署

### 1. Windows / macOS 桌面版（推荐）
- **Windows**：前往 [Releases 下载最新版 `Setup.exe`](https://github.com/daguov6-beep/AirportManager/releases/latest)（也提供绿色便携 ZIP），安装后常驻右下角系统托盘，支持后台自动静默更新。
- **macOS**：前往 [Releases 下载 `macOS-arm64.dmg`（M1~M4）或 `macOS-x64.dmg`（Intel）](https://github.com/daguov6-beep/AirportManager/releases/latest)，拖入「应用程序」即可，顶部菜单栏常驻守护，数据存放在 `~/Library/Application Support/AirportManager`。
  > **macOS 首次打开提示「无法验证开发者」或「已损坏」？**  
  > 本项目为免费开源软件未购买苹果商业公证签名，拖入「应用程序」后在 **「系统设置 → 隐私与安全性」点「仍要打开」**，或在终端执行一行即可永久放行：
  > ```bash
  > xattr -cr /Applications/AirportManager.app
  > ```

<details>
<summary>查看电脑端 / 手机端 3 步图文上手指南 ▾</summary>

<p align="center">
  <img src="./docs/guide-pc.svg" alt="电脑端 3 步上手图解" width="100%" />
</p>
<p align="center">
  <img src="./docs/guide-mobile.svg" alt="手机端 3 种使用方式图解" width="100%" />
</p>

</details>

### 2. 手机 / 电脑免安装在线网页版
- 直接打开 👉 **[https://daguov6-beep.github.io/AirportManager/](https://daguov6-beep.github.io/AirportManager/)**
- 一行一个贴入机场链接并选好角色，导出 **「动态自更新 `.yaml`」**（Mihomo 系客户端）或 **「静态兼容 `.yaml`」**（小火箭）。

### 3. 自有云端 / Docker 私有部署
- **一键部署到 Render**：[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/daguov6-beep/AirportManager)（设置环境变量 `ADMIN_PASSWORD` 即可开启密码保护）。
- **Docker Compose**：

```bash
git clone https://github.com/daguov6-beep/AirportManager.git
cd AirportManager
ADMIN_PASSWORD=your_strong_password docker compose up -d
```

---

<div align="center">

[完整使用说明书](./docs/USER_GUIDE.md) · [English README](./README_EN.md) · [Cloudflare Worker 源码](./worker/worker.mjs)

源码采用 [GNU AGPL-3.0](./LICENSE) 强开源协议 · 零外部 npm 依赖  
<sub>Copyright © 2026 [daguov6-beep](https://github.com/daguov6-beep/AirportManager) · 严禁闭源套壳倒卖；任何二次修改、分发或网络部署（含网页版/Worker/云端）均须同步开源并保留原作者署名。</sub>  
<sub>社区规则共建为完全可选功能（默认关闭，须用户自主勾选），开启后仅匿名上报用户主动保存的域名与地区码，绝不收集任何隐私信息。</sub>

</div>
