<div align="center">

<img src="docs/images/logo.svg" width="96" alt="AirportManager Logo">

# AirportManager

**Zero-dependency, locally AES-256-GCM encrypted multi-subscription aggregator & smart routing manager.**

Manage multiple proxy subscriptions and self-hosted nodes on **Windows · macOS · Browser Web Edition · Docker / Cloudflare Worker**, exporting a single unified Clash / Mihomo profile.

<p>
  <a href="https://github.com/daguov6-beep/AirportManager/releases/latest"><img src="https://img.shields.io/github/v/release/daguov6-beep/AirportManager?style=flat-square&color=0ea5e9&label=Release" alt="Release"></a>
  <a href="https://github.com/daguov6-beep/AirportManager/blob/main/LICENSE"><img src="https://img.shields.io/github/license/daguov6-beep/AirportManager?style=flat-square&color=f59e0b&label=License" alt="License"></a>
  <a href="https://github.com/daguov6-beep/AirportManager/stargazers"><img src="https://img.shields.io/github/stars/daguov6-beep/AirportManager?style=flat-square&color=eab308&logo=github" alt="Stars"></a>
  <a href="https://github.com/daguov6-beep/AirportManager/releases"><img src="https://img.shields.io/github/downloads/daguov6-beep/AirportManager/total?style=flat-square&color=22c55e&label=Downloads" alt="Downloads"></a>
  <img src="https://img.shields.io/badge/Vault-AES--256--GCM-14b8a6?style=flat-square" alt="AES-256-GCM">
  <img src="https://img.shields.io/badge/Dependencies-Zero-38bdf8?style=flat-square" alt="Zero Dependencies">
</p>

[简体中文](./README.md) · **English** · [Changelog](./CHANGELOG.md) · [Online Web Edition](https://daguov6-beep.github.io/AirportManager/) · [Releases](https://github.com/daguov6-beep/AirportManager/releases/latest)

</div>

---

## 🖥️ Dashboard Preview

<p align="center">
  <img src="./docs/ui-preview.svg" alt="AirportManager Control Panel Preview" width="100%" />
</p>

---

## 🎯 Core Capabilities

| Pillar | What It Solves |
| :--- | :--- |
| **🔐 Local Encrypted Aggregation** | Aggregates multiple subscriptions & self-hosted nodes (VLESS/Hy2/Trojan/VMess/SS) with local `AES-256-GCM` encryption (zero uploads), auto-renewal, junk/high-rate node filtering, and deduplication. |
| **🤖 Clean AI Pool & Node Memory** | Isolates geo-blocked & low-rate dirty nodes from OpenAI, Claude, Gemini, Antigravity, Cursor & OAuth (zero split-tunnel), with background node sniffing memory and safety fuse. |
| **🌐 163-Platform Unlock Check & 1-Click Fix** | 4-round streaming unlock verification detecting fake-200 blocks (Disney+/Netflix/Turnstile), locking verified high-priority fallback routes only after passing real probes. |
| **⚖️ Role Weights & Quota Protection** | Multi-role provider tags, dedicated expensive-quota protection, expiry rescue, and kill-line (`≤2GB / 5%`) lock protection without dropping connectivity. |
| **🎯 Smart Routing & Leak Shield** | Dedicated US TV/streaming, high-bandwidth media, low-rate downloads, custom social IP geo, DNS/IPv6 leak shield, LAN/Tailscale passthrough, and Route Trace diagnostics. |
| **🔄 Multi-Client & Seamless Maintenance** | Works with FlClash, Clash Verge Rev, Mihomo Party, Karing, Stash, and Shadowrocket; includes 1-click clean routing reset, live client sync checks, rule hot-refresh, and verified OTA hot-updates. |

> 💡 For release-by-release updates and visual add-ons (such as the 3D WebGL Satellite Earth, cockpit traffic gauges, and themes), see **[CHANGELOG.md](./CHANGELOG.md)**.

---

## 🚀 Quick Start

- **Windows**: Download `AirportManager-vX.X.X-Setup.exe` (or `Windows-x64-Portable.zip`) from [Releases](https://github.com/daguov6-beep/AirportManager/releases/latest).
- **macOS**: Download `macOS-arm64.dmg` / `macOS-x64.dmg`, drag to Applications, and run `xattr -cr /Applications/AirportManager.app` on first launch.
- **Browser / Mobile (Zero Install)**: Open **[https://daguov6-beep.github.io/AirportManager/](https://daguov6-beep.github.io/AirportManager/)** — 100% client-side, zero uploads.
- **Docker**:
  ```bash
  git clone https://github.com/daguov6-beep/AirportManager.git
  cd AirportManager
  ADMIN_PASSWORD=your_strong_password docker compose up -d
  ```

---

<div align="center">

AirportManager provides no proxy servers and uploads zero user credentials or subscriptions.  
Licensed under [GNU AGPL-3.0](./LICENSE) · Zero npm dependencies · Copyright © 2026 [daguov6-beep](https://github.com/daguov6-beep/AirportManager)

</div>
