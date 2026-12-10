<div align="center">

<img src="docs/images/logo.svg" width="96" alt="AirportManager Logo">

# AirportManager

**Zero-dependency, locally AES-256-GCM encrypted multi-subscription aggregator & smart routing dashboard.**

Works on **Windows · macOS · Browser Web Edition · Docker / Cloudflare Worker** for FlClash, Clash Verge Rev, Mihomo Party, Karing, Stash, and Shadowrocket.

<p>
  <a href="https://github.com/daguov6-beep/AirportManager/releases/latest"><img src="https://img.shields.io/github/v/release/daguov6-beep/AirportManager?style=flat-square&color=0ea5e9&label=Release" alt="Release"></a>
  <a href="https://github.com/daguov6-beep/AirportManager/blob/main/LICENSE"><img src="https://img.shields.io/github/license/daguov6-beep/AirportManager?style=flat-square&color=f59e0b&label=License" alt="License"></a>
  <a href="https://github.com/daguov6-beep/AirportManager/stargazers"><img src="https://img.shields.io/github/stars/daguov6-beep/AirportManager?style=flat-square&color=eab308&logo=github" alt="Stars"></a>
  <a href="https://github.com/daguov6-beep/AirportManager/releases"><img src="https://img.shields.io/github/downloads/daguov6-beep/AirportManager/total?style=flat-square&color=22c55e&label=Downloads" alt="Downloads"></a>
  <img src="https://img.shields.io/badge/Vault-AES--256--GCM-14b8a6?style=flat-square" alt="AES-256-GCM">
  <img src="https://img.shields.io/badge/Dependencies-Zero-38bdf8?style=flat-square" alt="Zero Dependencies">
</p>

[简体中文](./README.md) · **English** · [Online Web Edition](https://daguov6-beep.github.io/AirportManager/) · [Releases](https://github.com/daguov6-beep/AirportManager/releases/latest)

</div>

---

## 🌍 3D WebGL Satellite Earth & Dashboard Preview

<p align="center">
  <img src="./docs/images/globe-3d-preview.jpg" alt="AirportManager 3D WebGL Satellite Earth Dashboard" width="100%" />
</p>

---

## ✨ All Features at a Glance

| Module | Highlights |
| :--- | :--- |
| **🌍 3D WebGL Satellite Earth** | Powered by `Globe.gl` (Three.js) + NASA HD textures with 1-click **Night Tech ⇄ Satellite Terrain** switch, live Mihomo connection arcs, radar rings, airport/region filtering, ultra-light latency speedtest & 4-round single-node probe (auto-sleeps at 0% GPU when hidden). |
| **⚡ Safe Full-Stack Hot-Update** | OTA UI & feature updates in 2s without reinstalling — SHA-256 per-file verification, offline syntax preflight, isolated release slots (preserves macOS code signing & encrypted vault), and 10s `/healthz` watchdog auto-rollback. |
| **🤖 Clean AI Pool & Node Memory** | Isolates geo-blocked & dirty low-rate nodes from OpenAI, Claude, Gemini, Antigravity, Cursor & OAuth (zero split-tunnel), with incremental node sniffing memory and safety fuse. |
| **🌐 163-Platform Streaming Unlock & 1-Click Fix** | Live SSE 4-round stability check with inline SVG flags, anti-ban probes (Disney+/Netflix/Turnstile), and verified high-priority locked fallback routes. |
| **📦 Multi-Provider Vault & Quota Guard** | Local AES-256-GCM encrypted vault, fake/high-rate node filtering, multi-role weights, expiry rescue, kill-line (`≤2GB / 5%`) lock protection, and 4 cockpit traffic gauges. |
| **🎯 Smart Routing & Diagnostics** | Dedicated US TV/streaming, Asia-Pacific media, low-rate downloads, custom social IP geo, Route Trace inspector, 1-click Reset to Clean Routing, 5-min rule-provider hot-refresh, DNS/IPv6 leak shield, and LAN/Tailscale passthrough. |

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
