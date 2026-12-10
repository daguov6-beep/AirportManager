<div align="center">

<img src="docs/images/logo.svg" width="108" alt="AirportManager 图标">

# AirportManager

**多机场订阅，一处打理。开源零依赖 · 本机 AES-256 加密 · 3D 卫星地球 · 全栈免装热更新。**

支持 **Windows · macOS · 在线网页版 · Docker / Cloudflare Worker**，聚合多家机场与自建节点，一键输出通用 Clash / Mihomo 订阅。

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

[简体中文](./README.md) · [English](./README_EN.md) · [使用指南](./docs/USER_GUIDE.md) · [更新日志](https://github.com/daguov6-beep/AirportManager/releases) · [反馈问题](https://github.com/daguov6-beep/AirportManager/issues)

</div>

---

## 📥 10 秒下载指南

> 请进入 **[Releases 最新版页面](https://github.com/daguov6-beep/AirportManager/releases/latest)** 底部 `Assets` 选择对应安装包（勿下绿色 `Code → Download ZIP` 源码包）：

| 设备 | 推荐方式 | 说明 |
| :--- | :--- | :--- |
| **🪟 Windows** | **[`AirportManager-vX.X.X-Setup.exe`](https://github.com/daguov6-beep/AirportManager/releases/latest)** | 双击即装，托盘常驻守护（免装选 `Portable.zip`） |
| **🍎 macOS** | **[`macOS-arm64.dmg`](https://github.com/daguov6-beep/AirportManager/releases/latest)**（M 芯片）/ **`macOS-x64.dmg`**（Intel） | 拖进「应用程序」即可，首次放行：`xattr -cr /Applications/AirportManager.app` |
| **📱 手机 / 免安装** | **[直接打开在线网页版](https://daguov6-beep.github.io/AirportManager/)** | 纯浏览器本地生成动态 `.yaml`，零上传，通吃小火箭 / Karing / FlClash |

---

## 🎨 全新 UI 亮点预览

### 1. 🌍 3D WebGL 卫星地球数据大屏（桌面端 & 网页版双端同款）
- 基于 **`Globe.gl` (Three.js WebGL) + NASA 高清卫星贴图**，支持 **🌌 科技蓝夜光大屏 ⇄ 🌍 真实卫星凹凸地形** 一键秒切。
- 实时对接本机代理内核绘制 **3D 发光卫星飞线**（AI / 流媒体 / GitHub / 日常分色）与脉冲波纹；支持按机场筛选、点击地区平滑飞镜、**一键超省流延迟测速**与**单节点 4 轮精细体检**；隐藏或收起时自动休眠 **0% GPU 占用**。

<p align="center">
  <img src="./docs/images/globe-3d-preview.jpg" alt="AirportManager 3D WebGL 卫星地球数据大屏预览" width="100%" />
</p>

### 2. 🌐 163 项流式 4 轮解锁实测 & 真测强锁定一键修复
- 覆盖 **163 项** AI / 全球流媒体 / 社交 / 地区电视，**流式逐卡出结果**，实时展示 **4 轮连通圆点（● ● ● ●）+ 中位延迟 + 高清本地矢量彩色小国旗**。
- 一键修复前先走真实代理 **2 轮实测确认连通且出口匹配**，自动锁定高优先级独立专线（`🔒 已验专线`）并配容灾组；支持 Disney+ / Netflix 真实反封禁探测与 Cloudflare Turnstile 风控标红。

<p align="center">
  <img src="./docs/unlock-fix-preview.svg" alt="AirportManager 163 项解锁实测与一键修复预览" width="100%" />
</p>

### 3. 🎛️ 极简 4 栏主面板 · 驾驶舱仪表盘 · 9 套白天/黑夜皮肤
- **极简布局**：4 栏主导航 + 右侧悬浮工具抽屉（保底预警 / 打不开换线 / 广告净网 / 社交 IP / AI 体检）；**无任何主动弹窗**，仅在有新版本或免装热更新时点亮右侧绿色小方块。
- **驾驶舱仪表盘 & 皮肤**：内置 4 种流量仪表盘（三联表 / 能量球 / 赛博光环 / 同心环）与 9 套白天/黑夜主题皮肤 + 原创吉祥物「小航」。

<p align="center">
  <img src="./docs/ui-preview.svg" alt="AirportManager 控制面板预览" width="100%" />
</p>

---

## ✨ 全部核心功能一表看全

| 模块 | 核心能力（言简意赅版） |
| :--- | :--- |
| **🌍 3D 卫星地球 & 测速** | NASA 真实卫星地形 / 科技蓝夜光双皮肤一键切换、实时卫星飞线轨迹、机场/地区筛选、全屏大屏、一键超省流延迟测速、单节点 4 轮抖动体检 |
| **⚡ 全栈免装热更新** | 以后 UI 改版、增删功能无需重下安装包，点右侧绿色小方块 **2 秒热切**（SHA-256 逐文件校验 + 语法预检 + 10 秒探活失败自动回滚 + 一键回退原版） |
| **🤖 AI 洁净池 & 战绩记忆** | 自动隔离港澳锁区与 `0.1倍` 低价脏节点，统一 Antigravity / Gemini / Claude / ChatGPT / OAuth 同出口零分裂；新节点自动后台增量嗅探并记忆战绩、防掏空熔断 |
| **🌐 163 项解锁 & 一键修复** | 流式 4 轮实测、矢量小国旗、成绩单与分流建议、真测强锁定专线、Chrome 本地锁区检测、云端 AI/流媒体地区政策巡检 |
| **📦 多机场聚合 & 角色权重** | 聚合多家机场 + 自建节点（VLESS/Hy2/Trojan/VMess/SS），过滤假节点/高倍率防烧流；支持多角色标签、**独立贵价省流开关**、临期抢救、**斩杀线（≤2GB/5%）锁死保底** |
| **🎯 精细化分流 & 追踪** | 美区电视/流媒体独立锁定、亚太视频大带宽、低倍率大文件/游戏下载通道、**国内社交平台 IP 属地自定义（省流模式）**、**分流命中追踪器（Route Trace）**、遇到打不开网站自动换线自学习 |
| **🛡️ 稳态守护 & 隐私安全** | 1 层平铺极速直测池、**🛟 一键恢复纯净稳态**、客户端同步状态实时自检、云端规则 5 分钟秒级热刷、防 DNS/IPv6 泄露、放行局域网与 Tailscale、可选 `.mrs` 二进制加速、**100% 本机 AES-256-GCM 加密零上传** |

---

## 📱 全平台客户端兼容

输出标准 Clash / Mihomo 通用订阅，一个链接通吃：

![FlClash](https://img.shields.io/badge/FlClash-0ea5e9?style=for-the-badge)
![Clash Verge Rev](https://img.shields.io/badge/Clash%20Verge%20Rev-2563eb?style=for-the-badge)
![Mihomo Party](https://img.shields.io/badge/Mihomo%20Party-6366f1?style=for-the-badge)
![Karing](https://img.shields.io/badge/Karing-22c55e?style=for-the-badge)
![ClashMi](https://img.shields.io/badge/ClashMi-14b8a6?style=for-the-badge)
![Stash](https://img.shields.io/badge/Stash-f59e0b?style=for-the-badge)
![Shadowrocket](https://img.shields.io/badge/Shadowrocket-ef4444?style=for-the-badge)

---

## 🚀 自有云端 / Docker 私有部署

<details>
<summary>展开查看 Docker Compose / Render / Cloudflare Worker 部署命令 ▾</summary>

- **一键部署到 Render**：[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/daguov6-beep/AirportManager)（设置 `ADMIN_PASSWORD` 开启密码保护）
- **Cloudflare Worker 私有端**：直接部署 [`worker/worker.mjs`](./worker/worker.mjs)
- **Docker Compose**：
```bash
git clone https://github.com/daguov6-beep/AirportManager.git
cd AirportManager
ADMIN_PASSWORD=your_strong_password docker compose up -d
```

</details>

<details>
<summary>展开查看电脑端 / 手机端 3 步图解指引 ▾</summary>

<p align="center"><img src="./docs/download-guide.svg" alt="新手下载指引" width="100%" /></p>
<p align="center"><img src="./docs/guide-pc.svg" alt="电脑端 3 步上手" width="100%" /></p>
<p align="center"><img src="./docs/guide-mobile.svg" alt="手机端使用方式" width="100%" /></p>

</details>

---

<div align="center">

[完整使用说明书](./docs/USER_GUIDE.md) · [English README](./README_EN.md) · [Cloudflare Worker](./worker/worker.mjs)

本软件不提供任何代理节点，所有账号与配置均在本机 `AES-256-GCM` 加密处理，零第三方上传。  
采用 [GNU AGPL-3.0](./LICENSE) 强开源协议 · 零外部 npm 依赖 · Copyright © 2026 [daguov6-beep](https://github.com/daguov6-beep/AirportManager)

</div>
