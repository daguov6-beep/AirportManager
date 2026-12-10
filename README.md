<div align="center">

<img src="docs/images/logo.svg" width="108" alt="AirportManager 图标">

# AirportManager

**多机场订阅，一处打理。**

开源零依赖、本机 `AES-256-GCM` 加密的多机场订阅聚合与智能分流管家，支持 **Windows · macOS · 在线网页版 · Docker / Cloudflare Worker**，一键输出通用 Clash / Mihomo 订阅。

<p>
  <a href="https://github.com/daguov6-beep/AirportManager/releases/latest"><img src="https://img.shields.io/github/v/release/daguov6-beep/AirportManager?style=flat-square&color=0ea5e9&label=Release" alt="Release"></a>
  <a href="https://github.com/daguov6-beep/AirportManager/blob/main/LICENSE"><img src="https://img.shields.io/github/license/daguov6-beep/AirportManager?style=flat-square&color=f59e0b&label=License" alt="License"></a>
  <a href="https://github.com/daguov6-beep/AirportManager/stargazers"><img src="https://img.shields.io/github/stars/daguov6-beep/AirportManager?style=flat-square&color=eab308&logo=github" alt="Stars"></a>
  <a href="https://github.com/daguov6-beep/AirportManager/releases"><img src="https://img.shields.io/github/downloads/daguov6-beep/AirportManager/total?style=flat-square&color=22c55e&label=Downloads" alt="Downloads"></a>
  <img src="https://img.shields.io/badge/Platform-Win%20%7C%20macOS%20%7C%20Web%20%7C%20Docker-6366f1?style=flat-square" alt="Platform">
  <img src="https://img.shields.io/badge/Vault-AES--256--GCM-14b8a6?style=flat-square" alt="AES-256-GCM">
  <img src="https://img.shields.io/badge/Dependencies-Zero-38bdf8?style=flat-square" alt="Zero Dependencies">
</p>

<a href="https://github.com/daguov6-beep/AirportManager/releases/latest"><img src="docs/images/btn-win.svg" width="206" height="46" alt="免费下载 Windows 版"></a>
&nbsp;
<a href="https://github.com/daguov6-beep/AirportManager/releases/latest"><img src="docs/images/btn-mac.svg" width="206" height="46" alt="免费下载 macOS 版"></a>
&nbsp;
<a href="https://daguov6-beep.github.io/AirportManager/"><img src="docs/images/btn-web.svg" width="206" height="46" alt="打开在线网页版"></a>

<br>

[简体中文](./README.md) · [English](./README_EN.md) · [使用指南](./docs/USER_GUIDE.md) · [版本更新日志 (CHANGELOG)](./CHANGELOG.md) · [Releases](https://github.com/daguov6-beep/AirportManager/releases) · [反馈问题](https://github.com/daguov6-beep/AirportManager/issues)

</div>

---

## 📥 10 秒下载指南

> 请进入 **[Releases 最新版页面](https://github.com/daguov6-beep/AirportManager/releases/latest)** 底部 `Assets` 按设备下载（不要点右上角绿色 `Code → Download ZIP` 源码包）：

| 你的设备 | 推荐下载 / 使用方式 | 说明 |
| :--- | :--- | :--- |
| **🪟 Windows** | **[`AirportManager-vX.X.X-Setup.exe`](https://github.com/daguov6-beep/AirportManager/releases/latest)** | 双击直接安装，托盘常驻守护（免装选 `Portable.zip`） |
| **🍎 macOS** | **[`macOS-arm64.dmg`](https://github.com/daguov6-beep/AirportManager/releases/latest)**（M 芯片）/ **`macOS-x64.dmg`**（Intel） | 拖入「应用程序」即可；首次放行：`xattr -cr /Applications/AirportManager.app` |
| **📱 手机 / 免安装** | **[直接打开在线网页版](https://daguov6-beep.github.io/AirportManager/)** | 浏览器本地生成不断流动态 `.yaml`，零上传，通吃小火箭 / Karing / FlClash |

---

## 🎯 核心实用功能

**三步上手：添加多家订阅或自建节点 → 选定角色与分流 → 一键导入客户端**

<p align="center">
  <img src="./docs/ui-preview.svg" alt="AirportManager 主控制面板预览" width="100%" />
</p>

| 核心能力 | 解决什么痛点 |
| :--- | :--- |
| **🔐 多机场聚合 & 本机加密管理** | 统一管理多家机场订阅与自建节点（VLESS/Hy2/Trojan/VMess/SS），本机 `AES-256-GCM` 加密零上传；支持官网换链自动同步、过滤假信息/广告/高倍率节点、大规模节点去重防卡顿 |
| **🤖 AI 洁净池 & 节点战绩记忆** | 自动隔离港澳锁区与 `0.1倍` 低价脏池，统一 ChatGPT / Claude / Gemini / Antigravity / Cursor / OAuth 同出口零分裂；新节点自动嗅探记忆战绩，专治地区不可用与反复降智断连 |
| **🌐 163 项解锁实测 & 真测一键修复** | 覆盖 163 项 AI、全球流媒体与多地区电视，流式 4 轮实测识别真解锁与假 200 封禁；一键修复经 2 轮真测打通后锁定高优先级容灾专线，修完直接能用 |
| **⚖️ 角色权重 · 贵价省流 · 斩杀线保底** | 支持多角色组合（主力 / 无限流量 / AI 洁净 / 不限时备用），独立「贵价省流」保护开关、临期大流量自动抢救、剩余流量触底（≤2GB / 5%）自动锁死保底且绝不断网 |
| **🎯 精细分流 · 防泄露 · 无感直连** | 独立美区电视/流媒体、亚太高带宽视频、低倍率大文件/游戏下载通道、国内社交 IP 自定义（省流模式）；内置 DNS/IPv6 防泄露、国内网盘/局域网/Tailscale 直连与分流命中追踪 |
| **🔄 稳态守护 & 免重装维护** | 1 层平铺极速直测池 + 一键恢复纯净稳态 + 客户端同步自检；支持云端规则自动热刷与免安装包全栈热更新（SHA-256 校验 + 失败自动回滚），日常使用省心无打扰 |

<p align="center">
  <img src="./docs/unlock-fix-preview.svg" alt="AirportManager 163 项全网解锁实测与一键修复预览" width="100%" />
</p>

> 💡 想查看 3D 卫星地球数据大屏、驾驶舱流量仪表盘、9 套皮肤主题、热更新机制等**各版本新增与视觉扩展功能**，请前往 👉 **[完整版本更新日志（CHANGELOG.md）](./CHANGELOG.md)**。

---

## 📱 全平台客户端兼容

输出标准 Clash / Mihomo 通用订阅，一个链接通吃全平台主流客户端：

![FlClash](https://img.shields.io/badge/FlClash-0ea5e9?style=for-the-badge)
![Clash Verge Rev](https://img.shields.io/badge/Clash%20Verge%20Rev-2563eb?style=for-the-badge)
![Mihomo Party](https://img.shields.io/badge/Mihomo%20Party-6366f1?style=for-the-badge)
![Clash Nyanpasu](https://img.shields.io/badge/Clash%20Nyanpasu-8b5cf6?style=for-the-badge)
![Karing](https://img.shields.io/badge/Karing-22c55e?style=for-the-badge)
![ClashMi](https://img.shields.io/badge/ClashMi-14b8a6?style=for-the-badge)
![Stash](https://img.shields.io/badge/Stash-f59e0b?style=for-the-badge)
![Shadowrocket](https://img.shields.io/badge/Shadowrocket-ef4444?style=for-the-badge)

---

## 🚀 私有部署与新手图解

<details>
<summary>展开查看 Docker Compose / Render / Cloudflare Worker 私有部署方式 ▾</summary>

- **Render 一键部署**：[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/daguov6-beep/AirportManager)（设置环境变量 `ADMIN_PASSWORD` 开启密码保护）
- **Cloudflare Worker 私有端**：部署 [`worker/worker.mjs`](./worker/worker.mjs)
- **Docker Compose**：
```bash
git clone https://github.com/daguov6-beep/AirportManager.git
cd AirportManager
ADMIN_PASSWORD=your_strong_password docker compose up -d
```

</details>

<details>
<summary>展开查看新手下载与 3 步上手图文指引 ▾</summary>

<p align="center"><img src="./docs/download-guide.svg" alt="新手下载防踩坑指引" width="100%" /></p>
<p align="center"><img src="./docs/guide-pc.svg" alt="电脑端 3 步上手图解" width="100%" /></p>
<p align="center"><img src="./docs/guide-mobile.svg" alt="手机端使用方式图解" width="100%" /></p>

</details>

---

<div align="center">

[完整使用说明书](./docs/USER_GUIDE.md) · [版本更新日志 (CHANGELOG)](./CHANGELOG.md) · [English README](./README_EN.md) · [Cloudflare Worker](./worker/worker.mjs)

本软件不提供任何代理节点，所有账号与订阅配置均在本机 `AES-256-GCM` 加密处理，零第三方上传。  
采用 [GNU AGPL-3.0](./LICENSE) 强开源协议 · 零外部 npm 依赖 · Copyright © 2026 [daguov6-beep](https://github.com/daguov6-beep/AirportManager)

</div>
