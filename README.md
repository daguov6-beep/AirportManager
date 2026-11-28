# 🛡️ AirportManager — 多机场订阅聚合、自动换链与账号保险箱 (Clash / FlClash / Karing / Clash Verge / Mihomo)

<p align="center">
  <strong>简体中文</strong> · <a href="./README_EN.md">English</a> · <a href="https://daguov6-beep.github.io/AirportManager/">🌐 打开在线网页版（手机/电脑免安装即用）</a> · <a href="./docs/USER_GUIDE.md">📖 完整使用说明书</a>
</p>

![Node.js](https://img.shields.io/badge/Node.js-18%2B-339933?style=flat-square&logo=node.js&logoColor=white)
![Zero Dependencies](https://img.shields.io/badge/Dependencies-Zero-0ea5e9?style=flat-square)
![Docker](https://img.shields.io/badge/Docker-Ready-2496ed?style=flat-square&logo=docker&logoColor=white)
![Encryption](https://img.shields.io/badge/Vault-AES--256--GCM-6366f1?style=flat-square)
![Clients](https://img.shields.io/badge/Clients-FlClash%20%7C%20Clash%20Verge%20%7C%20Karing%20%7C%20Mihomo-22c55e?style=flat-square)
![License](https://img.shields.io/badge/License-MIT-f59e0b?style=flat-square)

**AirportManager** 是一款**零外部依赖、本地 AES-256-GCM 加密**的代理订阅全自动聚合与多机场账号管家。输出业界通用标准 Clash / Mihomo 订阅，**一个链接通吃全平台主流客户端**：**FlClash、Clash Verge Rev、Karing、Mihomo Party、Clash Nyanpasu、ClashMi、ClashBox / Bettbox、Stash、Shadowrocket**（无需担心不同软件格式不兼容！），提供比传统 `SubConverter` / `Sub-Store` 更省心的**官网自动登录换链（V2Board / Xboard / SSPanel）+ 纯粘性防断流 + AI 锁区双轨隔离 + 大文件低倍率下载分流 + 指定应用进程分流 + 可选去广告**一站式体验。

> 💡 **如果这个项目帮到了你，欢迎点亮右上角 ⭐ Star 支持！**

> [!IMPORTANT]
> ### 🔥 核心王牌卖点（直击 AI 与代理最大痛点，用过就回不去）：
> - **🏆 专治 Antigravity / Claude / Cursor / Gemini 反复 `Retry`（AI 洁净池 + 权威规则库！）** —— 支持**4 大机场角色标签（💎AI专享 / 📅月付主力月底优先耗 / ⬇️便宜大碗 / 🔋不限时备用0消耗）**，接入开源 AI / 国内双规则库与 Mihomo `sniffer` 嗅探，自动隔离港澳锁区与脏 IP，谷歌学术同步走洁净池！
> - **⚡ 不断流自动更新 + 稳态防断流切换** —— 平时死锁当前最稳大带宽线路，节点卡死秒切下一条；桌面版支持**后台静默自动升级**与客户端 1 小时自动同步，在线网页版支持 **`proxy-providers` 动态自更新 `.yaml`**（手机导入一次即可不断流每小时自动更新节点、每天更新规则）。
> - **🇺🇸 精细化多通道分流（美区电视 / 流媒体 / 下载 / 国内直连）** —— 独立 **🇺🇸 美区电视/流媒体** 锁美区节点（Samsung TV Plus / Roku / Sling TV / Xumo / Pluto TV / Tubi / Hulu / Peacock / TikTok 避港防黑屏）、亚太 4K 视频大带宽、低倍率大文件/游戏下载省流、国内网盘与 App 强制直连。
> - **🖥️ 独立桌面软件窗口 + 机场自动换链提醒** —— 无浏览器地址栏的独立 `.exe` 窗口，**关窗不退出、常驻托盘 24 小时守护**；机场换域名或重置订阅时自动重登换链并弹窗提醒！

> [!TIP]
> ### 🛡️ 为什么比传统“公共订阅转换站”更安全？（100% 零后门 · 零数据上传！）
> 市面上不少免费公共“在线订阅转换后端”会把你的订阅链接发到别人服务器上，**极易被留后门偷跑流量或泄露账密**。
> **AirportManager 全形态坚持 100% 开源可审计、零第三方数据库留存**：
> - 🌐 **在线网页版**（[点此直接打开](https://daguov6-beep.github.io/AirportManager/)）：采用 **100% 手机/电脑浏览器本地运算**，绝不向任何服务器上传你的订阅；
> - 💻 **Windows `.exe` 桌面软件版**：本地 `AES-256-GCM` 加密保险箱存储，支持独立桌面窗口、系统托盘与自动无损更新；
> - 🖥️ **Docker / NAS / Render 私有云版**：跑在**你自己名下**的服务器或免费云容器（带专属 `ADMIN_PASSWORD` 密码锁），隐私 100% 自己掌控！

---

## 💬 4 句话看懂：这是干嘛的？

1. **统一管机场**：把你买的一家或多家机场全部放进这个管家，合成**一条永久不变的订阅链接**，导入你正在用的软件（Bettbox、ClashBox、FlClash、Clash Verge、Karing、ClashMi、小火箭全部通用）就行。
2. **自动更新订阅（不怕换域名/失联）**：**机场换域名、重置订阅时后台自动检测并导入新链接**，你软件里永远不用再手动删了重导（带人机验证的机场失效时也会第一时间弹窗提醒）。
3. **自动换节点（哪个卡自动换哪个，稳不断流）**：平时牢牢锁住最稳的一条线绝不乱切；**哪个节点超时卡死了，后台自动无缝切到下一条最稳、带宽大的备用线**。
4. **省心全自动**：自动清掉“剩余流量/广告”假节点，还能让 ChatGPT / Claude / Gemini 自动避开香港防锁区——直接下载下方 `.exe` 安装包，**双击下一步就能用**。

---

## ⚡ 小白 3 步傻瓜版（电脑端：直接下载 `.exe` 安装，像装微信一样简单！）

> **不需要懂代码、不需要装 Node.js、不用面对一堆杂乱文件！看下面这张图跟着点 3 下就搞定：**

<p align="center">
  <img src="./docs/guide-pc.svg" alt="电脑端 3 步极速上手图解" width="100%" />
</p>

1. **下载安装包**：点这里前往 👉 [**Releases 下载最新版 `AirportManager-vX.X.X-Setup.exe`**](https://github.com/daguov6-beep/AirportManager/releases/latest)（单个 `.exe` 安装包，也提供只有 `AirportManager.exe` 的绿色免装 zip）。
2. **双击安装启动**：像装普通软件一样一路点「下一步」，装完自动建好桌面图标并弹出控制面板（软件自动常驻在右下角系统托盘，右键托盘图标可一键开启开机自启、复制订阅链接或退出）。
3. **贴订阅 & 导入软件**：
   - 在网页往下滑一点，在 **「⚡ 快速添加订阅」** 栏粘贴你原来的机场订阅链接点 **`➕ 添加订阅并同步`**；
   - 回到顶部点 **`📋 其他软件点此复制`**（或直接点一键导入 Karing / Clash Verge / FlClash），粘贴到你正在用的软件（**Bettbox、ClashBox、FlClash、Clash Verge、Karing、ClashMi、Mihomo Party、小火箭**全部直接通用）即可！

> 第一次用看不懂其他按钮？**全部保持默认就已经是最佳配置了！** 详细图文教程见 [📖 完整使用说明书](./docs/USER_GUIDE.md)。

### 📱 手机端怎么用？（不用装手机 App，在线网页版 + 3 种方式任选！）

> **🌐 新增纯前端在线网页版（苹果 / 安卓手机浏览器直接点开就能用，100% 浏览器本地运算、零服务器后门）：**  
> 👉 [**https://daguov6-beep.github.io/AirportManager/**](https://daguov6-beep.github.io/AirportManager/)  
> 打开网页粘贴节点或上传原 `.yaml` 文件，一键注入**「哪个节点卡死自动换稳节点 + 去广告假节点 + AI 避开香港 + 三网筛选」**！（想搭专属免费在线订阅链接也可直接将 [`worker/worker.mjs`](./worker/worker.mjs) 一键部署到你自己的免费 Cloudflare Workers。）

<p align="center">
  <img src="./docs/guide-mobile.svg" alt="手机端 3 种使用方式图解" width="100%" />
</p>

- **⭐ 方式一（最简单，推荐有电脑的人）**：在电脑网页右上角点 **`📥 导出 YAML`**，把生成的 `.yaml` 配置文件通过微信/QQ/Telegram 发到手机，打开手机代理软件点 **「添加配置 → 📁 文件」** 选中导入即可！出门用 4G/5G 照样稳用。
- **🏠 方式二（家里同 Wi-Fi 自动同步）**：电脑面板底部勾选「开启局域网多设备订阅共享」，手机连同一个 Wi-Fi 选 **「☁️ 链接」** 贴入 `http://192.168.x.x:25599/sub?token=xxxx`。
- **☁️ 方式三（完全没有电脑的人，苹果/安卓通吃）**：手机浏览器点这里一键免费部署到你自己的云端空间 👉 [![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/daguov6-beep/AirportManager)（支持 **Render / Zeabur / ClawCloud / Railway**），在 **`ADMIN_PASSWORD`** 里设一个你自己的管理密码，等 1 分钟打开你的专属网址，复制 HTTPS 链接选 **「☁️ 链接」** 导入 **小火箭 (Shadowrocket) / Karing / FlClash / Stash / Bettbox** 即可！

---

## 🖥️ 界面预览（脱敏演示）

<p align="center">
  <img src="./docs/ui-preview.svg" alt="AirportManager Web 控制面板预览" width="100%" />
</p>

---

## 🔥 为什么选择 AirportManager？（对比传统方案）

| 常见痛点 | 传统手动维护 / 普通订阅转换 | 🛡️ AirportManager 全自动方案 |
| :--- | :--- | :--- |
| **机场频繁换域名 / 重置订阅** | 断网后到处找新官网、手动复制粘贴改客户端 | **多域名轮询 + 发布页自动嗅探 + 一键 `resetSecurity` 重置换链**，客户端永久只填一条固定本地链接 |
| **多机场账号密码容易忘** | 散落在浏览器或备忘录，续费找不到官网 | **内置 AES-256-GCM 本地加密保险箱**，支持小眼睛查看、一键复制账密、临期桌面弹窗提醒 |
| **广告/流量提示假节点骗过测速** | `3元100G`、`剩余流量` 延迟 60ms 被误选导致断流 | **深度净网引擎**，自动清洗一切伪装广告与提示假节点 |
| **AI 落入香港节点被锁区封号** | 全局切美国导致日常刷视频/B站/网页变慢 | **AI 双轨隔离**：日常与 GitHub 照跑港澳极速节点，ChatGPT / Claude / Gemini / Cursor 自动隔离港澳锁区 |
| **下大模型 / Steam 烧光主力流量** | 高倍率主力机场流量几分钟被跑光 | **大文件下载专用通道**：自动识别 `0.1x / 0.5x` 低倍率节点或指定大流量机场专供 HuggingFace / Docker / Steam |
| **单网线路跨运营商绕路丢包** | 电信宽带误连“仅移动”节点卡成 PPT | **三网 / 电信(CT) / 联通(CU) / 移动(CM)** 一键精准筛选 |

---

## 🏗️ 系统架构

```mermaid
flowchart LR
    classDef c1 fill:#1e3a8a,stroke:#60a5fa,color:#f8fafc,stroke-width:2px
    classDef c2 fill:#065f46,stroke:#34d399,color:#f8fafc,stroke-width:2px
    classDef c3 fill:#581c87,stroke:#c084fc,color:#f8fafc,stroke-width:2px
    classDef c4 fill:#0f766e,stroke:#2dd4bf,color:#f8fafc,stroke-width:2px
    classDef warn fill:#9a3412,stroke:#fb923c,color:#fff7ed,stroke-width:2px

    subgraph L1["🔐 保险箱与触发"]
        A["AES-256 保险箱\n定时/跟随启动"]:::c1
    end

    subgraph L2["🌐 获取与换链"]
        B["自动登录 / 发布页嗅探\n直连失败自动走代理"]:::c2
        C["仅订阅模式\n适配人机验证"]:::c2
    end

    subgraph L3["⚙️ 清洗与双轨聚合"]
        D["去广告假节点\n三网/单网筛选"]:::c3
        E["三类自动换节点\nAI 港澳双轨隔离"]:::c3
        F["到期/失效提醒\n自动剔除坏节点"]:::warn
    end

    subgraph L4["🖥️ 多端分发与自愈"]
        G["统一入口 /sub\nYAML导出 & 局域网共享"]:::c4
        H["Karing · Clash Verge\nFlClash · 手机端"]:::c4
        W["60s 延迟看门狗\n超时自动换节点"]:::warn
    end

    A --> B & C
    B & C --> D --> E --> G --> H
    D -.->|"到期/失效"| F
    H -.->|"延迟高/超时"| W
    W -.->|"全挂自愈"| A
```

---

## ✨ 核心特性

1. **🔐 本地 AES-256-GCM 加密账号保险箱**
   - 集中管理多家机场的官网/备用域名、防失联发布页、账号密码与订阅链接，数据仅加密存储在本地 `data/vault.enc.json`（已内置 `.gitignore` 防上传泄密）。
   - 支持 **「🤖 官网自动登录换链」**（V2Board / Xboard / SSPanel，支持一键重置订阅 `resetSecurity`）与 **「🔗 仅导入订阅链接」**（带人机验证的面板适用，链接失效自动桌面弹窗提醒）。
2. **🧹 广告与假节点深度净网 + 📡 三网/单网运营商筛选**
   - 自动清洗 `剩余流量`、`套餐到期`、`距离下次重置`、`发布页网址`、`过滤掉N条线路` 等伪装广告节点。
   - 支持一键按 **全部 / 仅三网通用 / 中国电信(CT) / 中国联通(CU) / 中国移动(CM)** 精准过滤绕路单网节点。
3. **⚡ 三类延迟高/超时自动换节点 + 可自选地区顺延预设**
   - **🌍 同地区节点优先** / **🏢 同代理(同机场)优先** / **🚀 全池最低延迟优先** 三选一即时生效。
   - 内置 **AI 生产力 (`US→SG→JP→DE`)**、**流媒体极速 (`SG→JP→TW→US`)**、**亚太低延迟 (`JP→KR→TW→SG`)** 预设及完全自定义顺延顺序。
4. **🤖 AI 锁区智能双轨隔离 + 🐙 GitHub 高速直通**
   - 日常网页、视频与 **GitHub** 保留港澳等超低延迟节点极速直通；OpenAI / Claude / Gemini / Cursor / Copilot / Grok 等 AI 流量自动隔离港澳俄等锁区节点。
5. **🧩 指定应用进程精准分流 (`PROCESS-NAME`)**
   - 支持一键扫描本机正在运行的 `.exe` 应用，点击即可将任意软件分配到 **🤖 AI 解锁通道**（如 `Cursor.exe`）、**⚡ 日常极速代理**（如 `Telegram.exe`）、**⬇️ 低倍率下载通道**（如 `steam.exe` / `qbittorrent.exe`）或 **🟢 强制直连**（如 `WeChat.exe` / `baidunetdisk.exe`）。
6. **🛡️ 可选去广告拦截（标明开源来源，支持自定义导入）**
   - **订阅假节点过滤**（默认开启，可关闭并补充自定义屏蔽词）。
   - **代理层去广告分流 (`REJECT`)**（默认关闭防误杀，一键可选接入 [TG-Twilight/AWAvenue-Ads-Rule](https://github.com/TG-Twilight/AWAvenue-Ads-Rule)、[privacy-protection-tools/anti-AD](https://github.com/privacy-protection-tools/anti-AD) 或自行导入任意 Clash `rule-provider` URL）。
6. **🖥️ 全平台多端一键导入 + 导出备份与迁移**
   - 原生支持一键唤起导入 **Karing**、**Clash Verge Rev**、**FlClash**，支持同 Wi-Fi 局域网 Token 共享。
   - 支持 **📥 导出 YAML**、**💾 导出完整备份(含账密)**、**📄 导出脱敏清单** 与 **📤 一键导入恢复**。

---

## 🚀 快速启动

### 方式一：Windows 傻瓜免装版（推荐小白，无需安装 Node.js）

1. 前往 [Releases 最新版](https://github.com/daguov6-beep/AirportManager/releases/latest) 下载 **`AirportManager-vX.X.X-Windows-x64-Portable.zip`** 并解压。
2. 直接双击 **`双击启动机场管家.bat`**，浏览器自动打开 `http://127.0.0.1:25599`（无需安装任何环境）。
3. 可选：双击 **`设置开机自启.bat`** 一键开启开机静默后台守护；需要退出时双击 **`停止机场管家.bat`**。

### 方式二：源码直接运行（适合已有 Node.js 18+ 的 Win / macOS / Linux 用户）

```bash
git clone https://github.com/daguov6-beep/AirportManager.git
cd AirportManager
node server.mjs
```

### 方式三：Docker / NAS（群晖 / 威联通 / 飞牛OS / 软路由一键部署）

```bash
git clone https://github.com/daguov6-beep/AirportManager.git
cd AirportManager
docker compose up -d
```

启动后访问 `http://<你的NAS或服务器IP>:25599`，加密数据自动持久化保存在 `./data` 目录。

---

## 🔒 开源与隐私安全说明

| 文件 / 目录 | 是否提交到 GitHub | 说明 |
| :--- | :---: | :--- |
| `server.mjs`、`public/index.html`、`*.vbs`、`*.bat` | ✅ 提交 | 纯净源代码，零硬编码第三方机场信息 |
| `data/`（含 `.vault.key`、`vault.enc.json`、`aggregated-sub.yaml`、`cache/`） | ❌ 已由 `.gitignore` 严格忽略 | 你的加密密钥、账号密码与聚合节点，永远只保留在本机 |
| `backups/` | ❌ 已由 `.gitignore` 严格忽略 | 本地历史配置备份 |

---

## 🔍 关键词索引 (Topics)

`clash` · `mihomo` · `flclash` · `clash-verge` · `clash-verge-rev` · `karing` · `clash-meta` · `subconverter` · `sub-store` · `v2board` · `xboard` · `sspanel` · `hysteria2` · `v2ray` · `sing-box` · `adblock` · `ai-routing` · `subscription-aggregator`

