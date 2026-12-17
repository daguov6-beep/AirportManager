<div align="center">

<img src="docs/images/logo.svg" width="104" alt="AirportManager Logo">

# AirportManager

**Auto Failover · Low-Latency Smart Routing · Multi-Subscription Hub**

Zero-dependency, locally `AES-256-GCM` encrypted multi-subscription aggregator and smart routing manager for Clash / Mihomo clients. Available as a **standalone Windows desktop app, macOS app, pure-browser Web Edition, Docker, and Cloudflare Worker**.

<p>
  <a href="https://github.com/daguov6-beep/AirportManager/releases/latest"><img src="https://img.shields.io/github/v/release/daguov6-beep/AirportManager?style=flat-square&color=0ea5e9&label=Release" alt="Release"></a>
  <a href="https://github.com/daguov6-beep/AirportManager/blob/main/LICENSE"><img src="https://img.shields.io/github/license/daguov6-beep/AirportManager?style=flat-square&color=f59e0b&label=License" alt="License"></a>
  <a href="https://github.com/daguov6-beep/AirportManager/stargazers"><img src="https://img.shields.io/github/stars/daguov6-beep/AirportManager?style=flat-square&color=eab308&logo=github" alt="Stars"></a>
  <a href="https://github.com/daguov6-beep/AirportManager/releases"><img src="https://img.shields.io/github/downloads/daguov6-beep/AirportManager/total?style=flat-square&color=22c55e&label=Downloads" alt="Downloads"></a>
  <img src="https://img.shields.io/badge/Platform-Win%20%7C%20macOS%20%7C%20Web%20%7C%20Docker-6366f1?style=flat-square" alt="Platform">
  <img src="https://img.shields.io/badge/Vault-AES--256--GCM-14b8a6?style=flat-square" alt="AES-256-GCM">
  <img src="https://img.shields.io/badge/Dependencies-Zero-38bdf8?style=flat-square" alt="Zero Dependencies">
</p>

[简体中文](./README.md) · [English](./README_EN.md) · [User Guide](./docs/USER_GUIDE.md) · [Changelog](./CHANGELOG.md) · [Releases](https://github.com/daguov6-beep/AirportManager/releases) · [Online Web Edition](https://daguov6-beep.github.io/AirportManager/)

</div>

---

## 🎯 Core Capabilities

<p align="center">
  <img src="./docs/images/dashboard-preview.png" alt="AirportManager Dashboard Preview" width="100%" />
</p>

| Core Capability | Practical Value |
| :--- | :--- |
| **⚡ Automatic Health Probing & Seamless Failover** | Continuous background latency checks, flat 1-tier speed pools, auto-pruning of dead/info/high-multiplier nodes, and zero-interruption automatic node failover to same-region or backup pools |
| **🎯 3 Outbound Modes & Open Rulesets** | One-click switch between Smart Routing / All-via-US / Ultra Data-Saver; integrates curated Loyalsoldier / GFWList / v2ray-rules-dat / blackmatrix7 rulesets with direct P2P/BT/Tailscale process bypass, Telegram official CIDR fast-path, and full-speed domestic direct |
| **🌐 163-Platform Streaming & AI Unlock Audit + 1-Click Fix** | Concurrent 4-round streaming probes detect real unlocks vs soft blocks, generate a live scorecard & routing recommendations, and verify availability before pinning dedicated routes |
| **🛡️ Measured IP Purity Tiering (T1/T2/T3) & Direct Node/Region Pinning** | Zero-disruption 3-source live scoring (0-100) checks exit country, residential vs datacenter ISP, and AI/anti-bot reachability to build sticky **T1 Ultra-Clean (AI / Payment / E-commerce / Accounts)**, **T2 Clean Unlock (Social / Streaming)**, and **T3 High-Bandwidth (Daily / YouTube / Downloads)** pools—plus standalone 1-click pinning of AI, any domain, or any app to a specific airport+region or exact node with automatic failover |
| **🤖 Clean AI Pool, IPv6 Leak Check & True-DIRECT Site Auto-Fix** | Isolates restricted regions & dirty IPs, keeps AI companion domains on one consistent exit, inspects physical NIC IPv6/DNS leaks, and probes true TUN-bypassing `DIRECT` plus all regions for unreachable websites |
| **🔐 Local Encrypted Multi-Subscription Aggregation** | `AES-256-GCM` local vault for multiple subscriptions & custom nodes (`VLESS/Hy2/Trojan/VMess/SS`), one permanent local URL for all clients, smart role weighting (Residential / Unlimited / AI-Clean / Bulk / Backup), expiring-quota priority, and low-quota kill-line protection |
| **🖥️ Native Desktop Window, Simple/Pro Eye Toggle & Silent OTA** | Switch freely between standalone desktop window and system browser; 1-click topbar Eye Toggle switches between clutter-free **Simple Mode** (for casual users) and **Pro Mode** with per-card hiding; includes AdGuard merged ad-block sources and SHA-256 verified zero-click silent OTA updates with auto-rollback |

> 💡 Looking for visual upgrades, liquid-glass appearance options, real-time day/night 3D globe, and version-by-version release notes? See **[CHANGELOG.md](./CHANGELOG.md)**.

---

## 📥 Quick Download

- **Windows**: Download `AirportManager-vX.X.X-Setup.exe` (or `Portable.zip`) from **[Latest Releases](https://github.com/daguov6-beep/AirportManager/releases/latest)**
- **macOS**: Download `macOS-arm64.dmg` (Apple Silicon) or `macOS-x64.dmg` (Intel); run `xattr -cr /Applications/AirportManager.app` on first launch
- **Mobile / Browser**: Open the **[Online Web Edition](https://daguov6-beep.github.io/AirportManager/)** (100% client-side, zero uploads)

---

<div align="center">
Licensed under <a href="./LICENSE">GNU AGPL-3.0</a> · Zero npm dependencies · No proxy nodes provided
</div>
