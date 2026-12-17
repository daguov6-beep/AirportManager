<div align="center">

<img src="docs/images/logo.svg" width="104" alt="AirportManager 图标">

# AirportManager

**自动巡检换线 · 极速低延迟分流 · 多机场一处打理**

开源零依赖、本机 `AES-256-GCM` 加密的多机场聚合与智能分流管家。支持 **Windows 独立软件窗口 · macOS · 在线网页版 · Docker / Cloudflare Worker**，一键输出全平台通用 Clash / Mihomo 订阅。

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

[简体中文](./README.md) · [English](./README_EN.md) · [使用指南](./docs/USER_GUIDE.md) · [版本更新日志 (CHANGELOG)](./CHANGELOG.md) · [Releases](https://github.com/daguov6-beep/AirportManager/releases) · [问题反馈](https://github.com/daguov6-beep/AirportManager/issues)

</div>

---

## 📥 10 秒下载指南

> 请进入 **[Releases 最新版页面](https://github.com/daguov6-beep/AirportManager/releases/latest)** 底部 `Assets` 按设备下载（不要点右上角绿色 `Code → Download ZIP`）：

| 设备 | 推荐方式 | 说明 |
| :--- | :--- | :--- |
| **🪟 Windows** | **[`AirportManager-vX.X.X-Setup.exe`](https://github.com/daguov6-beep/AirportManager/releases/latest)** | 原生独立窗口，关窗缩进托盘守护，可随时切浏览器（免装选 `Portable.zip`） |
| **🍎 macOS** | **[`macOS-arm64.dmg`](https://github.com/daguov6-beep/AirportManager/releases/latest)**（M 芯片）/ **`macOS-x64.dmg`**（Intel） | 拖入「应用程序」即可；首次放行：`xattr -cr /Applications/AirportManager.app` |
| **📱 手机 / 免安装** | **[打开在线网页版](https://daguov6-beep.github.io/AirportManager/)** | 纯浏览器本地生成动态 `.yaml`，零上传，通吃小火箭 / Karing / FlClash |

---

## 🎯 核心刚需能力

**为什么用 AirportManager？把多机场聚合、自动换节点、低延迟分流、AI 洁净解锁与流媒体实测全部自动化，配好一次长期省心。**

<p align="center">
  <img src="./docs/images/dashboard-preview.png" alt="AirportManager 主界面预览" width="100%" />
</p>

| 核心卖点 | 真正解决什么问题 |
| :--- | :--- |
| **⚡ 自动巡检低延迟 & 断线秒切节点** | 后台定时巡检节点健康度，1 层平铺直测优选最快线路，自动剔除死节点、伪节点与高倍率节点；主节点超时或断线时**自动无感切换同区/备用节点**，告别手动反复换节点 |
| **🎯 三档出站一键切换 & 四大开源规则库** | **智能分流**（国内直连、AI / 流媒体 / 日常各走最优线路）、**全走美国**（海外流量统一锁美区全池优选）、**极省流**（仅受限站走代理）一键切换；融合 Loyalsoldier / GFWList / v2ray-rules-dat / blackmatrix7 精华，默认 **BT / 迅雷 / 内网穿透直连防烧流**、**Telegram 全段 IP 秒连**，国内软件与网盘直连满速 |
| **🌐 163 项流媒体 & AI 实测 + 真测一键修复** | 覆盖 163 项 AI 平台、全球流媒体与多地区电视，流式 4 轮并发真测识别真解锁与假 200 封禁，自动输出成绩单与分流建议；**一键修复经多轮真测打通后锁定高优先级专线**，修完直接可用 |
| **🎯 实测 IP 纯净度分级（T1/T2/T3）& 指哪走哪单节点锁定** | 0 断流三源交叉核验节点落地国、住宅/机房属性与 AI/风控直通性，自动划分 **T1 极净防风控池（AI/支付/电商/注册）**、**T2 洁净解锁池（社媒/流媒体）** 与 **T3 高速带宽池（日常/YouTube/下载）**；同时支持**免开分级、1 秒直接锁定** AI、任意网站或软件走「指定机场+地区（如家宽·美国）」或「任意单条节点」，自带断线容灾兜底与零分裂同步 |
| **🤖 AI 洁净池 · 防降智 · 网站打不开真直连换线** | 自动隔离港澳锁区与低价脏 IP，统一全套 AI 关联域同出口 + 物理网卡 IPv6 泄露体检（专治地区受限与反复 Retry）；遇到任何网站打不开，优先绕过 TUN 实测「真直连 DIRECT」并并发测全区自动换线记住 |
| **🔐 多机场加密聚合 & 流量权重保底** | 本机 `AES-256-GCM` 加密管理多家机场与自建节点（VLESS/Hy2/Trojan/VMess/SS），1 个永久本地链接通吃全端；支持多角色权重（家庭宽带 / 无限流 / AI 洁净 / 月付主力 / 便宜大碗 / 不限时备用）、临期大流量优先消耗与斩杀线锁死保底 |
| **🖥️ 独立软件窗口 · 简洁/专业双视图 · 零点击静默更新** | 支持原生独立桌面窗口与默认浏览器自由切换；顶栏一键「小眼睛」切换**简洁模式（新手零门槛隐藏复杂参数）**与**专业模式（自由隐藏单张卡片）**；内置 AdGuard 融合去广告规则、SHA-256 校验零点击后台静默热更新（10 秒健康检查自动回滚）与底部新闻滚动快讯 |

<p align="center">
  <img src="./docs/unlock-fix-preview.svg" alt="163 项流媒体与 AI 解锁实测及一键修复预览" width="100%" />
</p>

> 💡 外观主题（薰衣草紫白 / 7 色 / 深浅色）、实时昼夜 3D 地球大屏、节点实时网格与各版本迭代细节，统一归档在 👉 **[完整版本更新日志（CHANGELOG.md）](./CHANGELOG.md)**。

---

## 📱 全平台客户端兼容

输出标准 Clash / Mihomo 通用订阅，一个链接通吃全平台客户端：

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
