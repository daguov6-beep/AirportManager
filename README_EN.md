# 🛡️ AirportManager — Multi-Airport Vault, Auto-Renewal & Smart Routing Aggregator

<p align="center">
  <a href="./README.md">简体中文</a> · <strong>English</strong>
</p>

[![Release](https://img.shields.io/github/v/release/daguov6-beep/AirportManager?style=flat-square&color=0ea5e9&label=Release)](https://github.com/daguov6-beep/AirportManager/releases/latest)
[![License](https://img.shields.io/github/license/daguov6-beep/AirportManager?style=flat-square&color=f59e0b&label=License)](https://github.com/daguov6-beep/AirportManager/blob/main/LICENSE)
[![Stars](https://img.shields.io/github/stars/daguov6-beep/AirportManager?style=flat-square&color=eab308&logo=github)](https://github.com/daguov6-beep/AirportManager/stargazers)
[![Downloads](https://img.shields.io/github/downloads/daguov6-beep/AirportManager/total?style=flat-square&color=22c55e&label=Downloads)](https://github.com/daguov6-beep/AirportManager/releases)
![Platform](https://img.shields.io/badge/Platform-Win%20%7C%20macOS%20%7C%20Web%20%7C%20Docker-6366f1?style=flat-square)
![Encryption](https://img.shields.io/badge/Vault-AES--256--GCM-14b8a6?style=flat-square)
![Zero Dependencies](https://img.shields.io/badge/Dependencies-Zero-38bdf8?style=flat-square)

**AirportManager** is a **zero-dependency, locally AES-256-GCM encrypted** proxy subscription aggregator and multi-provider account manager built for **FlClash, Clash Verge Rev, Karing, Mihomo Party, Clash Meta, and Stash**.

It solves the biggest daily headaches for AI & power users: **rotating subscription links, fake ad/status nodes hijacking auto-speedtest, AI geo-blocking on HK/MO nodes, cross-ISP routing slowdowns, and high-traffic downloads burning primary quotas.**

> 💡 **If this project helps you, please consider giving it a ⭐ Star!**

## 🖥️ Web Dashboard Preview

<p align="center">
  <img src="./docs/ui-preview.svg" alt="AirportManager Web Dashboard Preview" width="100%" />
</p>

---

## 🏗️ Architecture

```mermaid
flowchart LR
    classDef c1 fill:#1e3a8a,stroke:#60a5fa,color:#f8fafc,stroke-width:2px
    classDef c2 fill:#065f46,stroke:#34d399,color:#f8fafc,stroke-width:2px
    classDef c3 fill:#581c87,stroke:#c084fc,color:#f8fafc,stroke-width:2px
    classDef c4 fill:#0f766e,stroke:#2dd4bf,color:#f8fafc,stroke-width:2px
    classDef warn fill:#9a3412,stroke:#fb923c,color:#fff7ed,stroke-width:2px

    subgraph L1["🔐 Vault & Triggers"]
        A["AES-256 Local Vault\nCron / Client Launch"]:::c1
    end

    subgraph L2["🌐 Multi-Protocol Fetch"]
        B["Auto-Login & Domain Polling\nDirect / Local Proxy Fallback"]:::c2
        C["Sub-URL Only Mode\nCAPTCHA-Protected Panels"]:::c2
    end

    subgraph L3["⚙️ Clean & Smart Aggregate"]
        D["Junk Ad-Node Filter\nISP Carrier Filter"]:::c3
        E["3 Auto-Switch Modes\nAI / Download / App Routing"]:::c3
        F["Expiry & Broken Alerts\nAuto-Evict Dead Providers"]:::warn
    end

    subgraph L4["🖥️ Multi-Client & Watchdog"]
        G["Permanent /sub Endpoint\nYAML Export & LAN Share"]:::c4
        H["Karing · Clash Verge\nFlClash · Mobile LAN"]:::c4
        W["60s Latency Watchdog\nAuto Failover"]:::warn
    end

    A --> B & C
    B & C --> D --> E --> G --> H
    D -.->|"Expired / Dead"| F
    H -.->|"High Latency / Timeout"| W
    W -.->|"All Timed Out"| A
```

---

## ✨ Key Features

- **🔐 Local AES-256-GCM Credential Vault**: Manage multiple providers' URLs, fallback domains, publish pages, emails, passwords (with 👁️ show/hide toggle), and subscription links securely on your own machine.
- **🔄 Auto-Login Renewal & Token Reset**: Supports **V2Board / Xboard / SSPanel-UIM** auto-login, automatic recovery when a subscription token is reset or its old domain dies, and one-click `resetSecurity` renewal. Also supports **Sub-URL Only Mode** with instant broken-link notifications.
- **🧹 Ad / Pseudo-Node Cleaner & 📡 ISP Carrier Filter**: Automatically strips fake traffic/expiry/ad nodes (`剩余流量`, `套餐到期`, ad URLs) and filters nodes by ISP (`All` / `Tri-Net` / `CT` / `CU` / `CM`).
- **⚡ 3 Auto-Failover Modes + Visual Region Ordering**: Switch seamlessly between **Same-Region Priority**, **Same-Provider Priority**, and **Global Lowest Latency** (60s fast `url-test` + active latency watchdog). Visually check and reorder parsed regions.
- **🤖 Dual-Track AI Geo-Isolation**: Keep ultra-fast HK/MO nodes for daily browsing & GitHub while automatically isolating HK/MO/RU from ChatGPT, Claude, Gemini, Cursor, Copilot, and Grok.
- **⬇️ Dedicated Download Channel & 🧩 Per-App Process Routing**: Auto-route HuggingFace, GitHub Releases, Docker Hub, PyPI, and Steam to low-multiplier (`0.1x–0.5x`) or high-quota providers; scan running `.exe` apps and route them via `PROCESS-NAME`.
- **🛡️ Optional Ad-Blocking (`REJECT`)**: Built-in attributed open-source rule providers (**AWAvenue**, **anti-AD**, **Loyalsoldier**) plus custom named `rule-provider` URL import.
- **🖥️ Multi-Client Deep Links & Backup**: One-click import for **Karing**, **Clash Verge Rev**, and **FlClash**, full YAML export, JSON vault backup/restore, and token-protected LAN sharing.

---

## 🚀 Quick Start

### Option 1: Windows Portable Zero-Install Bundle (Recommended — No Node.js Required!)
1. Download **`AirportManager-vX.X.X-Windows-x64-Portable.zip`** from the [Latest Release](https://github.com/daguov6-beep/AirportManager/releases/latest) and unzip it.
2. Double-click **`双击启动机场管家.bat`** — it launches silently using the bundled official signed Node.js runtime and opens `http://127.0.0.1:25599` automatically.
3. Optional: double-click **`设置开机自启.bat`** for silent Windows startup, or **`停止机场管家.bat`** to stop the background service.

### Option 2: Run from Source (Node.js 18+, Zero `npm install`)
```bash
git clone https://github.com/daguov6-beep/AirportManager.git
cd AirportManager
node server.mjs
```
Open `http://127.0.0.1:25599` in your browser.

### Option 3: Docker / NAS (`docker compose`)
```bash
git clone https://github.com/daguov6-beep/AirportManager.git
cd AirportManager
docker compose up -d
```
Then open `http://<YOUR_NAS_IP>:25599`. All encrypted vault data is safely persisted in `./data`.

---

## 🔒 Privacy & Security
- Sensitive runtime folders (`data/`, `backups/`, `*.key`, `*.enc.json`, `*.yaml`) are strictly excluded via `.gitignore` and `.dockerignore`.
- On desktop runs, admin & vault APIs are strictly bound to `127.0.0.1` only.
