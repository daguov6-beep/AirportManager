import {policyWatcher} from './lib/policy-watch.mjs';
import * as Work from './lib/work-lines.mjs';
import * as WorkNet from './lib/work-gateway.mjs';
import { reviewLocalRoutes,automaticChecks,enableChecks,summarizeOrder } from './lib/route-review.mjs';
import {lookupAddress} from './lib/ip-lookup.mjs';
import { lineKind, freshAt, preferMeasured, groupDrift, routeRows, redactLog } from './lib/route-health.mjs';
import { sampleDownload } from './lib/route-speed.mjs';
import { compareNodes, clearMeasurements, skipsVerification, trend } from './lib/subscription-changes.mjs';
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import tls from 'node:tls';
import crypto from 'node:crypto';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  AI_GOOGLE_TEST_URL,
  AI_MEMORY_BLOCKED_EXIT_COUNTRIES,
  DEFAULT_AI_BLOCKED_REGEX_STR,
  GOOGLE_AI_SUITE_DOMAINS,
  HIGH_RATE_REGEX,
  INFO_NODE_REGEX,
  LOW_RATE_DIRTY_AI_REGEX,
} from './lib/rules-loader.mjs';
import {
  detectMihomoController,
  probeNodeDelay as mihomoProbeNodeDelay,
  inspectLocalIpv6LeakRisk,
  readChromeVariationsCountry,
  refreshMihomoRuleProviders,
  getLiveMihomoSpeed,
  getLiveMihomoProxyGroups,
  selectMihomoProxyNode,
  testMihomoGroupDelay,
} from './lib/mihomo.mjs';
import {
  createHotfixManager,
  resolveRuntimeAssetDirs,
} from './lib/hotfix.mjs';
import {
  CHAIN_EXIT_GROUP,
  CHAIN_FRONT_GROUP,
  CHAIN_SITE_CATALOG,
  batchProbeChainNodes,
  compileChainResidentialYaml,
  defaultChainResidentialConfig,
  mergeResidentialBatch,
  parseSingleResidentialLine,
} from './lib/chain-residential.mjs';
import {
  getGlobeNodesSnapshot,
  getLiveGlobeFlows,
  runGlobeLatencySpeedtest,
  runSingleNodeBandwidthTest,
} from './lib/globe.mjs';
import {
  PURITY_THRESHOLDS,
  countUntestedPurityNodes,
  activePuritySnapshot,
  getPurityScanProgress,
  inspectPuritySyncGap,
  runPurityNodeScan,
  summarizePurityMap,
} from './lib/purity.mjs';
import {
  ensureAiNodeMemory,
  recordAiSniffResult,
  sniffAiNodesAndMemorize as runAiNodeSniffEngine,
  summarizeAiMemory,
} from './lib/ai-memory.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || process.env.SUB_PANEL_PORT || 25599);
const GITHUB_REPO = 'daguov6-beep/AirportManager';
const APP_VERSION = (() => {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8'));
    if (pkg?.version) return String(pkg.version).trim();
  } catch {}
  return '1.4.0';
})();
const DATA_DIR = process.env.AIRPORT_MANAGER_DATA_DIR
  ? path.resolve(process.env.AIRPORT_MANAGER_DATA_DIR)
  : path.join(__dirname, 'data');
const CACHE_DIR = path.join(DATA_DIR, 'cache');
const BACKUP_DIR = process.env.AIRPORT_MANAGER_DATA_DIR
  ? path.join(DATA_DIR, 'backups')
  : path.join(__dirname, 'backups');
const BASE_APP_DIR = process.env.AIRPORT_MANAGER_BASE_DIR
  ? path.resolve(process.env.AIRPORT_MANAGER_BASE_DIR)
  : __dirname;
const PUBLIC_DIR = path.join(__dirname, 'public');
let activeHttpServer = null;
function getActivePublicDir() {
  return resolveRuntimeAssetDirs({ appDir: __dirname, dataDir: DATA_DIR, appVersion: APP_VERSION }).publicDir;
}
const KEY_PATH = path.join(DATA_DIR, '.vault.key');
const VAULT_PATH = path.join(DATA_DIR, 'vault.enc.json');
const OUTPUT_YAML_PATH = path.join(DATA_DIR, 'aggregated-sub.yaml');
const TRAFFIC_HISTORY_PATH = path.join(DATA_DIR, 'traffic-history.json');
const UNLIMITED_TOTAL_THRESHOLD_BYTES = 5 * 1024 ** 4; // >= 5TB 视为不限流量/虚拟超大额度

const STARTUP_REG_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const STARTUP_REG_NAME = 'ClashSubFollowFlClash';

const MAIN_SELECT_GROUP = '🚀 日常上网主选';
const DAILY_FAST_GROUP = '⚡ 日常极速优选 (含港澳全节点)';
const AI_MASTER_GROUP = '🤖 AI专属解锁 (隔离港澳锁区)';
const RETURN_LINE = /回国|回大陆|回中国|国内落地|大陆落地|回程专线|back\s*to\s*china/i;
const MEDIA_GROUP = '🎬 视频流媒体大带宽';
const US_MEDIA_GROUP = '🇺🇸 美区电视/流媒体';
const GITHUB_GROUP = '🐙 GitHub高速直通';
const DOWNLOAD_GROUP = '⬇️ 大文件下载专用';
const LOW_RATE_REGEX = /(?:0\.[0-8]\s*(?:倍|x)|低倍率|下载专用|大流量|不限流)/i;
const MEDIA_HIGH_BW_REGEX = /流媒体|专线|IEPL|IPLC|BGP|CN2|GIA|9929|10G|大带宽|极速|高速|精品|主力|NF|Netflix/i;
const MEDIA_CLOUD_DATACENTER_PENALTY_REGEX = /\b(?:AWS|Azure|GCP|Oracle|DigitalOcean|Vultr|Linode|Hetzner|OVH)\b/i;
const MEDIA_SLOW_PENALTY_REGEX = /0\.[0-5]\s*(?:倍|x)|限速|低速|测试|实验|公益|备|避免晚高峰|下载专用/i;

const REGION_DEFS = [
  {
    code: 'US',
    groupName: '🇺🇸 美国测速组',
    regex: /美国|美西|美东|洛杉矶|硅谷|圣何塞|纽约|西雅图|芝加哥|达拉斯|凤凰城|波特兰|阿什本|华盛顿|🇺🇸|\bUS\b|\bUSA\b|United\s*States|Los\s*Angeles|San\s*Jose|Seattle|New\s*York/i,
  },
  {
    code: 'SG',
    groupName: '🇸🇬 新加坡测速组',
    regex: /新加坡|狮城|坡县|🇸🇬|\bSG\b|\bSGP\b|Singapore/i,
  },
  {
    code: 'JP',
    groupName: '🇯🇵 日本测速组',
    regex: /日本|东京|大阪|埼玉|名古屋|🇯🇵|\bJP\b|\bJPN\b|Japan|Tokyo|Osaka/i,
  },
  {
    code: 'DE',
    groupName: '🇩🇪 德国测速组',
    regex: /德国|法兰克福|柏林|慕尼黑|🇩🇪|\bDE\b|\bDEU\b|Germany|Frankfurt/i,
  },
  {
    code: 'TW',
    groupName: '🇹🇼 台湾测速组',
    regex: /台湾|台北|新北|彰化|高雄|🇹🇼|\bTW\b|\bTWN\b|Taiwan|Taipei/i,
  },
  {
    code: 'KR',
    groupName: '🇰🇷 韩国测速组',
    regex: /韩国|首尔|春川|釜山|🇰🇷|\bKR\b|\bKOR\b|Korea|Seoul/i,
  },
  {
    code: 'GB',
    groupName: '🇬🇧 英国测速组',
    regex: /英国|伦敦|曼彻斯特|🇬🇧|\bUK\b|\bGBR\b|United\s*Kingdom|London/i,
  },
  {
    code: 'HK_MO',
    groupName: '🇭🇰 港澳极速组 (AI已隔离)',
    regex: /香港|港线|深港|沪港|广港|九龙|新界|澳门|🇭🇰|🇲🇴|\bHK\d*\b|\bHKG\d*\b|\bMO\d*\b|\bMAC\d*\b|Hong\s*Kong|HongKong|Macau|Macao/i,
  },
];

// 核心常量 DEFAULT_AI_BLOCKED_REGEX_STR / INFO_NODE_REGEX / HIGH_RATE_REGEX 已收口至 lib/rules-loader.mjs 单一数据源

export const ROUTING_PRESETS = {
  ai_dev: {
    label: '🤖 AI 生产力优先 (美→日→新→德·Claude/GPT/Gemini通吃)',
    regionOrder: ['US', 'JP', 'SG', 'DE', 'GB', 'KR', 'TW', 'OTHER'],
    dailyRegionOrder: ['HK_MO', 'TW', 'SG', 'JP', 'KR', 'US', 'DE', 'GB', 'OTHER'],
    useAiIsolation: true,
  },
  streaming_fast: {
    label: '🎬 流媒体与极速日常 (港澳→台→新→日→美)',
    regionOrder: ['SG', 'JP', 'TW', 'US', 'KR', 'DE', 'GB', 'OTHER'],
    dailyRegionOrder: ['HK_MO', 'TW', 'SG', 'JP', 'KR', 'US', 'DE', 'GB', 'OTHER'],
    useAiIsolation: true,
  },
  asia_gaming: {
    label: '🎮 亚太低延迟模式 (日→韩→台→新→港澳)',
    regionOrder: ['JP', 'KR', 'TW', 'SG', 'US', 'DE', 'GB', 'OTHER'],
    dailyRegionOrder: ['JP', 'KR', 'TW', 'SG', 'HK_MO', 'US', 'DE', 'GB', 'OTHER'],
    useAiIsolation: true,
  },
  custom: {
    label: '🛠️ 自定义地区顺延顺序',
    regionOrder: ['US', 'SG', 'JP', 'DE', 'TW', 'KR', 'GB', 'OTHER'],
    dailyRegionOrder: ['HK_MO', 'SG', 'JP', 'US', 'DE', 'TW', 'KR', 'GB', 'OTHER'],
    useAiIsolation: true,
  },
};

export const EXTRA_RULE_PACKS = {
  paypal: {
    id: 'paypal',
    name: '💳 PayPal 金融防风控 (优先美区洁净组)',
    repo: 'https://github.com/blackmatrix7/ios_rule_script',
    url: 'https://fastly.jsdelivr.net/gh/blackmatrix7/ios_rule_script@master/rule/Clash/PayPal/PayPal.yaml',
    behavior: 'classical',
  },
  game: {
    id: 'game',
    name: '🎮 游戏平台全集 (Steam/Epic/PSN/Xbox/Nintendo)',
    repo: 'https://github.com/blackmatrix7/ios_rule_script',
    url: 'https://fastly.jsdelivr.net/gh/blackmatrix7/ios_rule_script@master/rule/Clash/Game/Game.yaml',
    behavior: 'classical',
  },
  bahamut: {
    id: 'bahamut',
    name: '🎌 巴哈姆特 / 动画疯 (优先台湾组)',
    repo: 'https://github.com/blackmatrix7/ios_rule_script',
    url: 'https://fastly.jsdelivr.net/gh/blackmatrix7/ios_rule_script@master/rule/Clash/Bahamut/Bahamut.yaml',
    behavior: 'classical',
  },
  microsoft: {
    id: 'microsoft',
    name: '🪟 Microsoft 服务精准加速 (OneDrive/Office/Teams)',
    repo: 'https://github.com/blackmatrix7/ios_rule_script',
    url: 'https://fastly.jsdelivr.net/gh/blackmatrix7/ios_rule_script@master/rule/Clash/Microsoft/Microsoft.yaml',
    behavior: 'classical',
  },
};

export const ADBLOCK_SOURCES = {
  adguard_lite: {
    name: '🛡️ AdGuard 融合精简版 (AdGuard DNS+EasyList · 每8h更新 · 推荐)',
    repo: 'https://github.com/217heidai/adblockfilters',
    url: 'https://raw.githubusercontent.com/217heidai/adblockfilters/main/rules/adblockmihomolite.yaml',
    mrsUrl: 'https://raw.githubusercontent.com/217heidai/adblockfilters/main/rules/adblockmihomolite.mrs',
    behavior: 'domain',
    format: 'yaml',
  },
  adguard_full: {
    name: '🛡️ AdGuard 融合全量强效版 (AdGuard 全家桶+中文区 · 每8h更新)',
    repo: 'https://github.com/217heidai/adblockfilters',
    url: 'https://raw.githubusercontent.com/217heidai/adblockfilters/main/rules/adblockmihomo.yaml',
    mrsUrl: 'https://raw.githubusercontent.com/217heidai/adblockfilters/main/rules/adblockmihomo.mrs',
    behavior: 'domain',
    format: 'yaml',
  },
  awavenue: {
    name: '🍃 AWAvenue 秋风广告规则 (8KB 超省内存低误杀 · 推荐)',
    repo: 'https://github.com/TG-Twilight/AWAvenue-Ads-Rule',
    url: 'https://raw.githubusercontent.com/TG-Twilight/AWAvenue-Ads-Rule/main/Filters/AWAvenue-Ads-Rule-Clash-Classical.yaml',
    mrsUrl: 'https://raw.githubusercontent.com/TG-Twilight/AWAvenue-Ads-Rule/main/Filters/AWAvenue-Ads-Rule-Clash.mrs',
    behavior: 'classical',
    format: 'yaml',
  },
  hagezi_pro: {
    name: '🌍 HaGeZi Multi PRO (NextDNS/AdGuard 全球口碑第一 · 日更)',
    repo: 'https://github.com/hagezi/dns-blocklists',
    url: 'https://cdn.jsdelivr.net/gh/MiHomoer/MiHomo-Hagezi@release/HageziPro.txt',
    mrsUrl: 'https://cdn.jsdelivr.net/gh/MiHomoer/MiHomo-Hagezi@release/HageziPro.mrs',
    behavior: 'domain',
    format: 'text',
  },
  oisd_big: {
    name: '💎 OISD Big (全球零误杀全能标杆 · 每小时更新)',
    repo: 'https://oisd.nl',
    url: 'https://big.oisd.nl/domainswild2',
    behavior: 'domain',
    format: 'text',
  },
  pihole_stevenblack: {
    name: '🍓 Pi-hole 官方内置默认库 (StevenBlack Unified · 3.1万Star · 实时转换)',
    repo: 'https://github.com/pi-hole/pi-hole',
    url: `http://127.0.0.1:${PORT}/rules/pihole-stevenblack.txt`,
    behavior: 'domain',
    format: 'text',
  },
  sukka_reject: {
    name: '✨ Sukka Reject (Surge/Clash 顶流精良去广告 · 日更)',
    repo: 'https://github.com/SukkaW/Surge',
    url: 'https://ruleset.skk.moe/Clash/domainset/reject.txt',
    behavior: 'domain',
    format: 'text',
  },
  metacubex_ads: {
    name: '⚡ MetaCubeX 官方极速版 (内核亲儿子 8KB .mrs · 日更)',
    repo: 'https://github.com/MetaCubeX/meta-rules-dat',
    url: 'https://fastly.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@meta/geo/geosite/category-ads-all.yaml',
    mrsUrl: 'https://fastly.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@meta/geo/geosite/category-ads-all.mrs',
    behavior: 'domain',
    format: 'yaml',
  },
  anti_ad: {
    name: 'anti-AD 综合去广告规则 (中文区高覆盖)',
    repo: 'https://github.com/privacy-protection-tools/anti-AD',
    url: 'https://anti-ad.net/clash.yaml',
    behavior: 'domain',
    format: 'yaml',
  },
  loyalsoldier: {
    name: 'Loyalsoldier clash-rules reject (经典全量广告域)',
    repo: 'https://github.com/Loyalsoldier/clash-rules',
    url: 'https://fastly.jsdelivr.net/gh/Loyalsoldier/clash-rules@release/reject.txt',
    behavior: 'domain',
    format: 'yaml',
  },
  loyalsoldier_winspy: {
    name: 'Loyalsoldier v2ray-rules-dat win-spy (拦截 Windows 隐私遥测)',
    repo: 'https://github.com/Loyalsoldier/v2ray-rules-dat',
    url: 'https://fastly.jsdelivr.net/gh/Loyalsoldier/v2ray-rules-dat@release/win-spy.txt',
    behavior: 'domain',
    format: 'text',
  },
  custom: {
    name: '自定义导入规则源 (支持自定义名称与 URL)',
    repo: '用户自定义来源',
    url: '',
    behavior: 'classical',
    format: 'yaml',
  },
};

function createDefaultState() {
  return {
    settings: {
      userAgent: 'clash.meta',
      // 覆盖 FlClash(7890), Clash Verge(7897), Karing(3067), Mihomo Party(7890/7891), v2rayN(10808)
      localProxyPorts: [7890, 7897, 3067, 7891, 7892, 10808],
      lanShare: {
        enabled: false,
        subToken: crypto.randomBytes(6).toString('hex'),
      },
      routing: {
        mode: 'same_region',
        preset: 'ai_dev',
        regionOrder: ['US', 'SG', 'JP', 'DE', 'GB', 'KR', 'TW', 'OTHER'],
        // 运营商/线路筛选: 'all'(全部) | 'tri_net'(仅三网/通用) | 'ct'(电信可用) | 'cu'(联通可用) | 'cm'(移动可用)
        ispFilter: 'all',
        useAiIsolation: true,
        aiBlockedKeywords: '香港,澳门,HK,Hong Kong,Macau,俄罗斯,RU',
        aiPreferredAirports: [],
        aiCleanMonitor: {
          enabled: true,
          intervalHours: 6,
          autoApply: false,
          lastCheckedAt: '',
          lastAutoAppliedAt: '',
        },
        clientViewMode: 'region_compact',
        autoPruneDeadNodes: true,
        // 开关 1：过滤订阅里的广告/流量提示假节点（默认开启）
        filterJunkNodes: true,
        customFilterKeywords: '',
        // 开关 1.5：高倍率节点自动防烧流量（默认开启：自动排除 1.5x/2x/3倍/5x/10x 节点出极速/流媒体/下载池）
        excludeHighRateNodes: true,
        // 开关 1.6：Mihomo .mrs 二进制规则集加速（默认关闭以保持全客户端 100% 兼容，推荐 FlClash / Clash Verge Rev / Mihomo Party / Karing 开启）
        useMrsRules: false,
        // 开关 1.61：Loyalsoldier/clash-rules 实用直连防烧流（BT/迅雷/Tailscale/ZeroTier/frp 进程直连，排在用户自定义应用规则下方）
        directBypassApps: true,
        // 开关 1.62：Loyalsoldier/clash-rules Telegram 官方全段 IP 秒连（no-resolve）
        telegramCidrFast: true,
        // 开关 1.63：GFWList 黑名单极省流模式（Loyalsoldier gfw/proxy/tld-not-cn，未知国内站直连；默认关闭）
        blacklistGfwMode: false,
        // 开关 1.64：Loyalsoldier/v2ray-rules-dat 每日增强版 GeoIP/GeoSite（geox-url，默认关闭）
        useLoyalsoldierGeox: false,
        // 开关 1.65：blackmatrix7 精选细分场景扩展包（paypal/game/bahamut/microsoft，默认全关按需勾选）
        extraRulePacks: [],
        // 开关 1.7：分流复杂度架构（'simple' = 🧘 原生极简模式：仿原机场仅 3 轨零撕裂零怪病 | 'pro' = 🎛️ 专业多轨分流模式）
        routingProfile: 'pro',
        // 开关 1.8：是否拦截海外 HTTP/3 (QUIC UDP 443)（默认关闭，避免影响 TikTok / Google Play 手机端视频流）
        blockQuic: null,
        // 开关 1.9：🌍 全局锁定单地区（'AUTO' = 默认黄金5轨分流 | 'US'/'JP'/'SG'/'TW'/'GB'/'DE'/'KR'/'HK_MO' = 全部海外流量从全机场该国节点中统一优选）
        lockedRegion: 'AUTO',
        // 开关 2：代理层去广告分流 REJECT（默认关闭，支持知名开源规则源与用户自定义导入）
        adBlock: {
          enabled: false,
          source: 'awavenue',
          customName: '',
          customUrl: '',
          customBehavior: 'classical',
        },
        // 大文件下载专用分流区（自动路由 HuggingFace / GitHub Releases / Docker / Steam / 网盘等）
        download: {
          enabled: true,
          preferLowRate: true,
          preferredAirports: [],
          preferredRegions: ['HK_MO', 'SG', 'JP'],
          customDomains: '',
        },
        // 🏠 家庭宽带精准分流（6 大类 + 自定义网站，默认仅 AI 走家宽，0 浪费家宽流量）
        residentialRouting: {
          includeAi: true,
          payment: false,
          ecommerce: false,
          accounts: false,
          platforms: [],
          customDomains: '',
        },
        // 🏠 链式代理 · 家庭宽带最终出口（支持 1~500 条批量 Socks5/HTTP/VLESS 家宽 IP，包月 vs 按流量省流铁锁）
        chainResidential: defaultChainResidentialConfig(),
        // 节点纯净度智能分级分流（T1 极净 / T2 洁净 / T3 高速带宽 / 指定具体节点，默认关闭，扫描满意后再开启，0 副作用）
        purityRouting: {
          enabled: false,
          autoSyncVerifiedResidential: false,
          autoScanEnabled: false,
          autoScanHours: 24,
          categories: {
            ai: 'T1',
            payment: 'T1',
            ecommerce: 'T1',
            accounts: 'T1',
            tiktok: 'T3',
            youtube: 'T3',
            instagram: 'T3',
            x: 'T3',
            netflix: 'T2',
            disney: 'T2',
          },
          categoryPins: {},
          customRules: [],
          pinnedT1Nodes: [],
          blockedPurityNodes: [],
        },
        // 指定应用进程分流 (PROCESS-NAME, 配合 Mihomo find-process-mode: strict 精准接管指定 .exe / App)
        appRouting: {
          enabled: true,
          aiApps: 'Cursor.exe, Antigravity.exe, Windsurf.exe, Claude.exe, ChatGPT.exe',
          proxyApps: 'Telegram.exe, Discord.exe',
          downloadApps: 'steam.exe, EpicGamesLauncher.exe, IDMan.exe, qbittorrent.exe, Motrix.exe',
          directApps: 'WeChat.exe, Weixin.exe, QQ.exe, DingTalk.exe, baidunetdisk.exe',
        },
      },
      autoSync: {
        enabled: true,
        intervalMinutes: 30,
        syncOnClientStart: true,
      },
      autoUpdate: {
        autoInstallSilent: false,
        autoHotfixSilent: true,
      },
      autoFailover: {
        enabled: true,
        // 防断流稳态档位：
        // 'sticky_fallback' = 🧊 纯粘性防断流（推荐默认：使用 fallback 策略组，仅当前节点真正超时/断线才换，彻底告别“网络已重新连接”）
        // 'balanced'        = ⚖️ 均衡防抖（180s + 150ms 大容差）
        // 'aggressive'      = ⚡ 激进竞速（60s + 30ms 低容差）
        stabilityProfile: 'sticky_fallback',
        maxLatencyMs: 1200,
        timeoutMs: 3000,
        urlTestIntervalSec: 300,
        consecutiveFailuresToSwitch: 2,
        cooldownMinutes: 10,
        testUrl: 'http://www.gstatic.com/generate_204',
      },
      alerts: {
        enabled: true,
        expireWarnDays: 14,
        lowTrafficPercent: 10,
        subBrokenAlert: true,
        notifiedMap: {},
      },
      mihomoApi: {
        controllerUrl: 'http://127.0.0.1:9090',
        secret: '',
        dashboardUrl: 'https://metacubex.github.io/metacubexd/',
      },
      trafficTracker: {
        enableLocalFallback: true,
      },
    },
    // GitHub 开源干净初始模板（无真实第三方机场硬编码）
    airports: [
      {
        id: 'primary_a',
        name: '主力机场A',
        enabled: true,
        priority: 1,
        syncMode: 'auto_login',
        panelUrls: [],
        publishPageUrl: '',
        email: '',
        password: '',
        manualSubUrl: '',
        customExpireDate: '',
        notes: '支持自动登录换链或仅订阅模式',
        status: {},
      },
      {
        id: 'backup_b',
        name: '备用机场B',
        enabled: true,
        priority: 2,
        syncMode: 'sub_only',
        panelUrls: [],
        publishPageUrl: '',
        email: '',
        password: '',
        manualSubUrl: '',
        customExpireDate: '',
        notes: '仅订阅链接模式示例',
        status: {},
      },
    ],
    lastAggregation: {
      time: '',
      totalNodes: 0,
      filteredJunkNodes: 0,
      aiAvailableNodes: 0,
      aiIsolatedNodes: 0,
      activeAirports: 0,
      regionStats: {},
    },
  };
}

// ==================== AES-256-GCM 本地加密保险箱 ====================

function ensureDirs() {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
}

let cachedWinUserSid = null;
function getWindowsUserSid() {
  if (cachedWinUserSid !== null) return Promise.resolve(cachedWinUserSid);
  if (process.platform !== 'win32') {
    cachedWinUserSid = '';
    return Promise.resolve('');
  }
  return new Promise((resolve) => {
    execFile('whoami', ['/user', '/fo', 'csv', '/nh'], { timeout: 3000, windowsHide: true }, (err, stdout) => {
      if (!err && stdout) {
        const m = String(stdout).match(/(S-1-5-[0-9-]+)/);
        cachedWinUserSid = m ? m[1] : '';
      } else {
        cachedWinUserSid = '';
      }
      resolve(cachedWinUserSid);
    });
  });
}

function hardenPrivateFile(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return;
  try {
    if (process.platform !== 'win32') {
      fs.chmodSync(filePath, 0o600);
      return;
    }
    getWindowsUserSid().then((sid) => {
      if (!sid) return;
      // 仅允许当前登录用户、SYSTEM 与管理员访问，移除普通用户/Everyone 继承权限（通用 SID 兼容中英文系统）
      execFile(
        'icacls',
        [filePath, '/inheritance:r', '/grant:r', `*${sid}:(F)`, '*S-1-5-18:(F)', '*S-1-5-32-544:(F)'],
        { timeout: 5000, windowsHide: true },
        () => {}
      );
    }).catch(() => {});
  } catch {}
}

function getOrCreateMasterKey() {
  ensureDirs();
  if (fs.existsSync(KEY_PATH)) {
    const hex = fs.readFileSync(KEY_PATH, 'utf8').trim();
    if (hex.length === 64) return Buffer.from(hex, 'hex');
  }
  const key = crypto.randomBytes(32);
  fs.writeFileSync(KEY_PATH, key.toString('hex'), { encoding: 'utf8', mode: 0o600 });
  hardenPrivateFile(KEY_PATH);
  return key;
}

export function encryptObject(obj, keyBuf = getOrCreateMasterKey()) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyBuf, iv);
  const plaintext = JSON.stringify(obj);
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    v: 1,
    alg: 'aes-256-gcm',
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    data: enc.toString('base64'),
  };
}

export function decryptObject(payload, keyBuf = getOrCreateMasterKey()) {
  const iv = Buffer.from(payload.iv, 'base64');
  const tag = Buffer.from(payload.tag, 'base64');
  const enc = Buffer.from(payload.data, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', keyBuf, iv);
  decipher.setAuthTag(tag);
  const json = Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
  return JSON.parse(json);
}

// Each long-running task holds a snapshot. Refresh only measurements it did not edit.
let writeRevision = 0;
const readRevisions = new WeakMap();
function trackSnapshot(state) {
  readRevisions.set(state,{revision:writeRevision, serviceChecks:state.serviceChecks, lastBandwidthAudit:state.lastBandwidthAudit});
  return state;
}
function reconcileMeasurements(state) {
  const snapshot = readRevisions.get(state);
  if (!snapshot || snapshot.revision === writeRevision) return;
  const current = loadVault();
  for (const field of ['serviceChecks','lastBandwidthAudit']) {
    if (state[field] === snapshot[field]) state[field] = current[field];
  }
}
function loadVault() {
  ensureDirs();
  if (!fs.existsSync(VAULT_PATH)) {
    const init = createDefaultState();
    saveVault(init);
    return init;
  }
  try {
    const raw = JSON.parse(fs.readFileSync(VAULT_PATH, 'utf8'));
    const dec = decryptObject(raw);
    const def = createDefaultState();
    const airports = (Array.isArray(dec.airports) ? dec.airports : def.airports).map((ap, idx) => ({
      publishPageUrl: '',
      priority: idx + 1,
      syncMode: ap.manualSubUrl && !(ap.panelUrls?.length > 0 && ap.email && ap.password) ? 'sub_only' : 'auto',
      ...ap,
    }));
    airports.sort((a, b) => Number(a.priority || 99) - Number(b.priority || 99));
    return trackSnapshot({
      // Preserve reports, AI history and future top-level fields across read-modify-write.
      ...dec,
      settings: {
        ...def.settings,
        ...(dec.settings || {}),
        lanShare: { ...def.settings.lanShare, ...(dec.settings?.lanShare || {}) },
        routing: {
          ...def.settings.routing,
          ...(dec.settings?.routing || {}),
          adBlock: { ...def.settings.routing.adBlock, ...(dec.settings?.routing?.adBlock || {}) },
          download: { ...def.settings.routing.download, ...(dec.settings?.routing?.download || {}) },
          residentialRouting: { ...def.settings.routing.residentialRouting, ...(dec.settings?.routing?.residentialRouting || {}) },
          chainResidential: {
            ...defaultChainResidentialConfig(),
            ...(dec.settings?.routing?.chainResidential || {}),
            nodes: Array.isArray(dec.settings?.routing?.chainResidential?.nodes)
              ? dec.settings.routing.chainResidential.nodes
              : [],
          },
          purityRouting: {
            ...def.settings.routing.purityRouting,
            ...(dec.settings?.routing?.purityRouting || {}),
            categories: {
              ...def.settings.routing.purityRouting.categories,
              ...(dec.settings?.routing?.purityRouting?.categories || {}),
            },
            categoryPins: {
              ...(dec.settings?.routing?.purityRouting?.categoryPins || {}),
            },
          },
          appRouting: { ...def.settings.routing.appRouting, ...(dec.settings?.routing?.appRouting || {}) },
        },
        autoSync: { ...def.settings.autoSync, ...(dec.settings?.autoSync || {}) },
        autoUpdate: { ...def.settings.autoUpdate, ...(dec.settings?.autoUpdate || {}) },
        autoFailover: { ...def.settings.autoFailover, ...(dec.settings?.autoFailover || {}) },
        alerts: { ...def.settings.alerts, ...(dec.settings?.alerts || {}) },
        mihomoApi: { ...def.settings.mihomoApi, ...(dec.settings?.mihomoApi || {}) },
        trafficTracker: { ...def.settings.trafficTracker, ...(dec.settings?.trafficTracker || {}) },
      },
      airports,
      lastAggregation: { ...def.lastAggregation, ...(dec.lastAggregation || {}) },
      nodePurityMap: dec.nodePurityMap && typeof dec.nodePurityMap === 'object' ? dec.nodePurityMap : {},
      lastAiCleanReport: dec.lastAiCleanReport || null,
    });
  } catch (err) {
    throw new Error('无法读取本地保险箱，已停止本次操作，原文件未覆盖。');
  }
}

function saveVault(state) {
  ensureDirs();
  reconcileMeasurements(state);
  const payload = encryptObject(state);
  const pending = VAULT_PATH + '.pending';
  fs.writeFileSync(pending, JSON.stringify(payload, null, 2), { encoding: 'utf8', mode: 0o600 });
  // Windows may briefly hold the previous vault open during ACL updates.
  for (let attempt=0; ; attempt++) {
    try { fs.renameSync(pending, VAULT_PATH); break; }
    catch (error) {
      if (attempt >= 5 || !['EPERM','EBUSY','EACCES'].includes(error.code)) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,15 * (attempt+1));
    }
  }
  writeRevision++;
  trackSnapshot(state);
  hardenPrivateFile(VAULT_PATH);
}

// ==================== 日志与通用工具 ====================

let checkingServices = false;
let measuringBandwidth = false;
const runtimeLogs = [];
function pushLog(msg) {
  const ts = new Date().toLocaleTimeString('zh-CN', { hour12: false });
  const line = '[' + ts + '] ' + redactLog(msg);
  runtimeLogs.push(line);
  if (runtimeLogs.length > 260) runtimeLogs.shift();
  console.log(line);
  return line;
}

function normalizeOrigin(rawUrl) {
  const s = String(rawUrl || '').trim();
  if (!/^https?:\/\//i.test(s)) return '';
  try {
    return new URL(s).origin;
  } catch {
    return s.replace(/\/+$/, '');
  }
}

function maskEmail(email) {
  if (!email) return '';
  const at = email.indexOf('@');
  if (at <= 1) return '***' + email.slice(Math.max(0, at));
  if (at <= 3) return email[0] + '***' + email.slice(at);
  return email.slice(0, 2) + '***' + email.slice(at - 1);
}

function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n >= 1024 ** 4) return (n / 1024 ** 4).toFixed(2) + ' TB';
  if (n >= 1024 ** 3) return (n / 1024 ** 3).toFixed(2) + ' GB';
  if (n >= 1024 ** 2) return (n / 1024 ** 2).toFixed(2) + ' MB';
  if (n >= 1024) return (n / 1024).toFixed(2) + ' KB';
  return `${Math.round(n)} B`;
}

export function evaluateAirportQuota(userInfoHeader, customExpireDate = '', warnDays = 14, lowTrafficPct = 10) {
  const map = {};
  if (userInfoHeader) {
    for (const part of String(userInfoHeader).split(';')) {
      const [k, v] = part.split('=').map((s) => (s || '').trim());
      if (k && v !== undefined) map[k.toLowerCase()] = v;
    }
  }
  const upload = Number(map.upload || 0);
  const download = Number(map.download || 0);
  const total = Number(map.total || 0);
  const used = upload + download;
  const remain = total > 0 ? Math.max(0, total - used) : null;
  const usedPercent = total > 0 ? Math.min(100, Math.round((used / total) * 1000) / 10) : 0;

  let expireMs = Number(map.expire || 0) > 0 ? Number(map.expire) * 1000 : 0;
  if (!expireMs && customExpireDate) {
    const parsed = Date.parse(`${customExpireDate}T23:59:59`);
    if (!Number.isNaN(parsed)) expireMs = parsed;
  }

  let daysLeft = null;
  let expireDateStr = '';
  if (expireMs > 0) {
    daysLeft = Math.ceil((expireMs - Date.now()) / (24 * 3600 * 1000));
    expireDateStr = new Date(expireMs).toISOString().slice(0, 10);
  }

  const isExpired = daysLeft !== null && daysLeft <= 0;
  const isExhausted = total > 0 && remain <= 0;
  const isExpiringSoon = !isExpired && daysLeft !== null && daysLeft <= warnDays;
  const isLowTraffic = !isExhausted && total > 0 && (remain / total) * 100 <= lowTrafficPct;

  return {
    upload,
    download,
    used,
    total,
    remain,
    usedPercent,
    trafficText: total > 0 ? `${formatBytes(used)} / ${formatBytes(total)} (剩 ${formatBytes(remain)})` : '不限/未知流量',
    expireDateStr,
    daysLeft,
    isExpired,
    isExhausted,
    isExpiringSoon,
    isLowTraffic,
  };
}

// ==================== 流量历史统计与不限流量双轨追踪引擎 ====================

function getLocalDateKey(d = new Date()) {
  const dt = d instanceof Date ? d : new Date(d);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const day = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function enumerateDateKeys(startStr, endStr) {
  const today = getLocalDateKey();
  const safeStart = /^\d{4}-\d{2}-\d{2}$/.test(String(startStr || '')) ? String(startStr) : today;
  const safeEnd = /^\d{4}-\d{2}-\d{2}$/.test(String(endStr || '')) ? String(endStr) : today;
  let s = new Date(`${safeStart}T00:00:00`);
  let e = new Date(`${safeEnd}T00:00:00`);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return [today];
  if (s > e) [s, e] = [e, s];
  const out = [];
  const cur = new Date(s.getTime());
  while (cur <= e && out.length < 366) {
    out.push(getLocalDateKey(cur));
    cur.setDate(cur.getDate() + 1);
  }
  return out.length ? out : [today];
}

function isUnlimitedAirport(ap, quota) {
  const total = Number(quota?.total || 0);
  if (total <= 0) return true;
  if (total >= UNLIMITED_TOTAL_THRESHOLD_BYTES) return true;
  if (/不限流|无限流|unlimited/i.test(`${ap?.name || ''} ${ap?.notes || ''}`)) return true;
  return false;
}

function loadTrafficHistory() {
  try {
    if (fs.existsSync(TRAFFIC_HISTORY_PATH)) {
      const raw = JSON.parse(fs.readFileSync(TRAFFIC_HISTORY_PATH, 'utf8'));
      if (raw && typeof raw === 'object') {
        return {
          version: 1,
          updatedAt: raw.updatedAt || '',
          baselines: raw.baselines && typeof raw.baselines === 'object' ? raw.baselines : {},
          daily: raw.daily && typeof raw.daily === 'object' ? raw.daily : {},
        };
      }
    }
  } catch {}
  return { version: 1, updatedAt: '', baselines: {}, daily: {} };
}

function saveTrafficHistory(hist) {
  ensureDirs();
  // 滚动压缩：仅保留最近 365 天，避免本地文件膨胀
  const keys = Object.keys(hist.daily || {}).sort();
  if (keys.length > 365) {
    for (const oldKey of keys.slice(0, keys.length - 365)) {
      delete hist.daily[oldKey];
    }
  }
  hist.updatedAt = new Date().toISOString();
  fs.writeFileSync(TRAFFIC_HISTORY_PATH, JSON.stringify(hist, null, 2), 'utf8');
}

function computeAirportSubFingerprint(ap) {
  const raw = String(ap?.manualSubUrl || ap?.status?.lastSubUrl || ap?.publishPageUrl || '').trim();
  if (!raw) return '';
  return crypto.createHash('sha1').update(raw).digest('hex').slice(0, 12);
}

export function recordOfficialTrafficSnapshot(ap, quota, histOverride = null) {
  if (!ap?.id || !quota) return histOverride;
  const hist = histOverride || loadTrafficHistory();
  const nowIso = new Date().toISOString();
  const today = getLocalDateKey();
  const curUsed = Math.max(0, Number(quota.used || 0));
  const curUp = Math.max(0, Number(quota.upload || 0));
  const curDown = Math.max(0, Number(quota.download || 0));
  const curTotal = Math.max(0, Number(quota.total || 0));
  const hasHeader = Boolean(String(ap.status?.userInfoHeader || '').trim());
  const hasOfficialCounter = hasHeader && (curUsed > 0 || curTotal > 0);
  const subFp = computeAirportSubFingerprint(ap);

  const prev = hist.baselines[ap.id];
  // 关键保护：
  // 1) 首次拿到官方流量头 (!prev || !prev.hasOfficialCounter) 仅建立基线，绝不把订阅原本已用的历史流量算作「今天一天消耗」！
  // 2) 若用户更换了该机场的订阅链接 (subFp 变化) 或套餐总额跳变且已用量大幅跳升，也视为新订阅重新建基线，不误报单日突增！
  const subChanged = Boolean(prev?.subFp && subFp && prev.subFp !== subFp);
  const totalChangedJump = Boolean(prev?.lastTotal > 0 && curTotal > 0 && prev.lastTotal !== curTotal && Math.abs(curUsed - (prev.lastUsed || 0)) > 5 * 1073741824);

  if (!prev || !prev.hasOfficialCounter || subChanged || totalChangedJump) {
    hist.baselines[ap.id] = {
      lastUsed: curUsed,
      lastUp: curUp,
      lastDown: curDown,
      lastTotal: curTotal,
      subFp: subFp || prev?.subFp || '',
      hasOfficialCounter,
      lastSeenAt: nowIso,
    };
    if (!histOverride) saveTrafficHistory(hist);
    return hist;
  }

  let deltaUsed = 0;
  let deltaUp = 0;
  let deltaDown = 0;
  if (hasOfficialCounter && prev.hasOfficialCounter) {
    if (curUsed >= prev.lastUsed) {
      deltaUsed = curUsed - prev.lastUsed;
      deltaUp = Math.max(0, curUp - (prev.lastUp || 0));
      deltaDown = Math.max(0, curDown - (prev.lastDown || 0));
    } else {
      // 检测到月度/账单周期清零重置：仅当重置后新用量合理 (<10% 总量或 <20GB) 才记入今日，避免换号/异常跳变污染
      const reasonableReset = curTotal > 0 ? (curUsed < curTotal * 0.15) : (curUsed < 20 * 1073741824);
      if (reasonableReset) {
        deltaUsed = curUsed;
        deltaUp = curUp;
        deltaDown = curDown;
      }
    }
    if (deltaUp + deltaDown === 0 && deltaUsed > 0) {
      deltaDown = deltaUsed;
    }
  }

  if (deltaUsed > 0) {
    if (!hist.daily[today]) hist.daily[today] = {};
    const entry = hist.daily[today][ap.id] || { used: 0, up: 0, down: 0, source: 'official' };
    entry.used = Math.round((entry.used || 0) + deltaUsed);
    entry.up = Math.round((entry.up || 0) + deltaUp);
    entry.down = Math.round((entry.down || 0) + deltaDown);
    entry.source = 'official';
    hist.daily[today][ap.id] = entry;
  }

  hist.baselines[ap.id] = {
    lastUsed: curUsed,
    lastUp: curUp,
    lastDown: curDown,
    lastTotal: curTotal,
    subFp: subFp || prev.subFp || '',
    hasOfficialCounter: Boolean(hasOfficialCounter || prev.hasOfficialCounter),
    lastSeenAt: nowIso,
  };
  if (!histOverride) saveTrafficHistory(hist);
  return hist;
}

function seedTrafficBaselinesFromVault(state) {
  try {
    const hist = loadTrafficHistory();
    let changed = false;
    const nowIso = new Date().toISOString();
    for (const ap of state.airports || []) {
      if (!ap?.id || hist.baselines[ap.id]) continue;
      const q = evaluateAirportQuota(ap.status?.userInfoHeader, ap.customExpireDate);
      const hasHeader = Boolean(String(ap.status?.userInfoHeader || '').trim());
      hist.baselines[ap.id] = {
        lastUsed: Math.max(0, Number(q.used || 0)),
        lastUp: Math.max(0, Number(q.upload || 0)),
        lastDown: Math.max(0, Number(q.download || 0)),
        lastTotal: Math.max(0, Number(q.total || 0)),
        subFp: computeAirportSubFingerprint(ap),
        hasOfficialCounter: hasHeader && (q.used > 0 || q.total > 0),
        lastSeenAt: nowIso,
      };
      changed = true;
    }
    if (changed) saveTrafficHistory(hist);
  } catch {}
}

// 轻量本机 Mihomo/FlClash 节点级流量计步器（严格仅作用于“无官方流量头/不限流量无计数”机场，互斥不重算）
const localTrafficState = {
  connSeen: new Map(), // connId -> { apId, up, down }
  pendingDeltas: new Map(), // apId -> { up, down }
  primed: false,
  connected: false,
  controllerUrl: '',
  trackedAirports: 0,
  lastPollAt: '',
  lastError: '',
};

function flushLocalTrafficDeltas() {
  if (localTrafficState.pendingDeltas.size === 0) return false;
  try {
    const hist = loadTrafficHistory();
    const today = getLocalDateKey();
    if (!hist.daily[today]) hist.daily[today] = {};
    let wrote = false;
    for (const [apId, d] of localTrafficState.pendingDeltas.entries()) {
      const addUp = Math.max(0, Math.round(d.up || 0));
      const addDown = Math.max(0, Math.round(d.down || 0));
      const addUsed = addUp + addDown;
      if (addUsed <= 0) continue;
      // 互斥检查：若该机场已切换为官方账单计数，则丢弃本机估算防止双算
      if (hist.baselines[apId]?.hasOfficialCounter && (hist.baselines[apId]?.lastUsed || 0) > 0) continue;
      const entry = hist.daily[today][apId] || { used: 0, up: 0, down: 0, source: 'local_mihomo' };
      entry.used = Math.round((entry.used || 0) + addUsed);
      entry.up = Math.round((entry.up || 0) + addUp);
      entry.down = Math.round((entry.down || 0) + addDown);
      entry.source = 'local_mihomo';
      hist.daily[today][apId] = entry;
      wrote = true;
    }
    localTrafficState.pendingDeltas.clear();
    if (wrote) saveTrafficHistory(hist);
    return wrote;
  } catch {
    return false;
  }
}

async function pollLocalMihomoTrafficForUnlimited() {
  const state = loadVault();
  if (state.settings?.trafficTracker?.enableLocalFallback === false) {
    localTrafficState.connected = false;
    localTrafficState.trackedAirports = 0;
    localTrafficState.lastError = '已关闭本机实测兜底';
    return;
  }
  const hist = loadTrafficHistory();
  // 筛选真正需要本机实测兜底的机场：已启用，且无官方上传/下载计数
  const fallbackNameToId = new Map();
  for (const ap of state.airports || []) {
    if (!ap.enabled || !ap.name) continue;
    const q = evaluateAirportQuota(ap.status?.userInfoHeader, ap.customExpireDate);
    const base = hist.baselines[ap.id];
    const hasLiveOfficial = (q.used > 0) || Boolean(base?.hasOfficialCounter && (base?.lastUsed || 0) > 0);
    if (!hasLiveOfficial) {
      fallbackNameToId.set(ap.name, ap.id);
    }
  }
  localTrafficState.trackedAirports = fallbackNameToId.size;
  if (fallbackNameToId.size === 0) {
    localTrafficState.connSeen.clear();
    localTrafficState.lastError = '';
    return;
  }

  const configuredCtrl = String(state.settings?.mihomoApi?.controllerUrl || '').trim().replace(/\/+$/, '');
  const ctrlSecret = String(state.settings?.mihomoApi?.secret || '').trim();
  const authHeaders = ctrlSecret ? { Authorization: `Bearer ${ctrlSecret}` } : {};
  const candidates = [...new Set([
    localTrafficState.controllerUrl,
    configuredCtrl,
    'http://127.0.0.1:9090',
    'http://127.0.0.1:9097',
    'http://127.0.0.1:53411',
  ].filter(Boolean))];

  let payload = null;
  let okBase = '';
  let lastErr = '';
  for (const base of candidates) {
    try {
      const ac = new AbortController();
      const t = setTimeout(() => ac.abort(), 1600);
      const r = await fetch(`${base}/connections`, { headers: authHeaders, signal: ac.signal });
      clearTimeout(t);
      if (r.ok) {
        const j = await r.json();
        if (j && Array.isArray(j.connections)) {
          payload = j;
          okBase = base;
          break;
        }
      } else if (r.status === 401) {
        lastErr = '控制器需填 Secret 密钥';
      }
    } catch {
      lastErr = '未检测到本机 Mihomo/FlClash 外部控制器';
    }
  }

  if (!payload) {
    localTrafficState.connected = false;
    localTrafficState.lastError = lastErr || '未连接本机控制器';
    return;
  }

  localTrafficState.connected = true;
  localTrafficState.controllerUrl = okBase;
  localTrafficState.lastPollAt = new Date().toISOString();
  localTrafficState.lastError = '';

  const activeIds = new Set();
  for (const c of payload.connections) {
    const cid = String(c?.id || '');
    if (!cid) continue;
    const chains = Array.isArray(c.chains) ? c.chains : [];
    let matchedApId = '';
    for (const hop of chains) {
      const m = String(hop || '').match(/^\[([^\]]+)\]/);
      if (m && fallbackNameToId.has(m[1])) {
        matchedApId = fallbackNameToId.get(m[1]);
        break;
      }
    }
    if (!matchedApId) continue;

    activeIds.add(cid);
    const up = Math.max(0, Number(c.upload || 0));
    const down = Math.max(0, Number(c.download || 0));
    const prev = localTrafficState.connSeen.get(cid);
    if (!prev) {
      localTrafficState.connSeen.set(cid, { apId: matchedApId, up, down });
      // 首次启动建立基线时不把启动前已有长连接的历史流量重复塞入
      if (localTrafficState.primed && (up > 0 || down > 0)) {
        const acc = localTrafficState.pendingDeltas.get(matchedApId) || { up: 0, down: 0 };
        acc.up += up;
        acc.down += down;
        localTrafficState.pendingDeltas.set(matchedApId, acc);
      }
    } else {
      const dUp = Math.max(0, up - prev.up);
      const dDown = Math.max(0, down - prev.down);
      prev.up = up;
      prev.down = down;
      if (dUp > 0 || dDown > 0) {
        const acc = localTrafficState.pendingDeltas.get(matchedApId) || { up: 0, down: 0 };
        acc.up += dUp;
        acc.down += dDown;
        localTrafficState.pendingDeltas.set(matchedApId, acc);
      }
    }
  }

  // 清理已关闭连接，防止内存增长
  for (const cid of localTrafficState.connSeen.keys()) {
    if (!activeIds.has(cid)) localTrafficState.connSeen.delete(cid);
  }
  localTrafficState.primed = true;
}

function buildTrafficStatsResponse(state, queryStart, queryEnd, airportFilter = 'all') {
  flushLocalTrafficDeltas();
  seedTrafficBaselinesFromVault(state);
  const hist = loadTrafficHistory();
  const today = getLocalDateKey();
  const defaultStart = (() => {
    const d = new Date();
    d.setDate(d.getDate() - 6);
    return getLocalDateKey(d);
  })();
  const dateKeys = enumerateDateKeys(queryStart || defaultStart, queryEnd || today);
  const days = dateKeys.length;
  const allHistoryDates = Object.keys(hist.daily || {}).sort();
  const earliestDate = allHistoryDates[0] || today;
  const sampledDays = dateKeys.filter((dk) => hist.daily[dk] && Object.keys(hist.daily[dk]).length > 0).length;

  const warnDays = state.settings?.alerts?.expireWarnDays || 14;
  const lowPct = state.settings?.alerts?.lowTrafficPercent || 10;

  const airportsOut = [];
  for (const ap of state.airports || []) {
    if (!ap.enabled) continue;
    const q = evaluateAirportQuota(ap.status?.userInfoHeader, ap.customExpireDate, warnDays, lowPct);
    const unlimited = isUnlimitedAirport(ap, q);
    let periodUsed = 0;
    let periodUp = 0;
    let periodDown = 0;
    let seenSource = '';
    for (const dk of dateKeys) {
      const rec = hist.daily?.[dk]?.[ap.id];
      if (rec) {
        periodUsed += Number(rec.used || 0);
        periodUp += Number(rec.up || 0);
        periodDown += Number(rec.down || 0);
        if (rec.source) seenSource = rec.source;
      }
    }
    const base = hist.baselines?.[ap.id];
    const hasOfficial = Boolean(q.used > 0 || (base?.hasOfficialCounter && (base?.lastUsed || 0) > 0));
    const source = seenSource || (hasOfficial ? 'official' : (localTrafficState.connected ? 'local_mihomo' : 'none'));
    const dailyAvgBytes = days > 0 ? periodUsed / days : 0;
    const finiteTotal = unlimited ? 0 : Math.max(0, Number(q.total || 0));
    const finiteRemain = unlimited ? null : Math.max(0, Number(q.remain ?? Math.max(0, finiteTotal - q.used)));
    const remainPct = (!unlimited && finiteTotal > 0) ? Math.round((finiteRemain / finiteTotal) * 1000) / 10 : null;

    // 精确区分「按月重置套餐（季/年/多年付，expire 远大于 31 天）」与「当月/一次性总流量包」：
    // 以 expire 的日号推算本自然月周期剩余天数 (1~31天)，彻底修复把「单月余量」拿去和「365~1500天总时长」相除导致的误报！
    const roleList = Array.isArray(ap.roles) && ap.roles.length > 0 ? ap.roles : [ap.role || 'auto'];
    const isNeverExpirePack = roleList.includes('backup_never_expire');
    const isMonthlyCycle = Boolean(!unlimited && !isNeverExpirePack && q.daysLeft !== null && q.daysLeft > 31);
    let cycleDaysLeft = q.daysLeft;
    if (isMonthlyCycle) {
      const nowD = new Date();
      const todayStart = new Date(nowD.getFullYear(), nowD.getMonth(), nowD.getDate());
      let resetDom = todayStart.getDate();
      const dm = String(q.expireDateStr || '').match(/^\d{4}-\d{2}-(\d{2})$/);
      if (dm) resetDom = Math.min(28, Math.max(1, Number.parseInt(dm[1], 10) || 1));
      let nextReset = new Date(todayStart.getFullYear(), todayStart.getMonth(), resetDom);
      if (nextReset.getTime() <= todayStart.getTime()) {
        nextReset = new Date(todayStart.getFullYear(), todayStart.getMonth() + 1, resetDom);
      }
      const diffDays = Math.ceil((nextReset.getTime() - todayStart.getTime()) / (24 * 3600 * 1000));
      cycleDaysLeft = Math.max(1, Math.min(31, diffDays, q.daysLeft));
    }

    let statusText = '消耗健康';
    let statusTone = 'good';
    if (unlimited) {
      statusText = source === 'local_mihomo' ? '∞ 不限 · 本机实测' : (hasOfficial ? '∞ 真·不限流量' : '∞ 不限 · 待采样');
      statusTone = 'accent';
    } else if (q.isExpired) {
      statusText = '已到期';
      statusTone = 'danger';
    } else if (q.isExhausted) {
      statusText = '流量耗尽';
      statusTone = 'danger';
    } else if (q.isLowTraffic) {
      statusText = `余量告急 (${remainPct}%)`;
      statusTone = 'danger';
    } else if (q.isExpiringSoon && remainPct !== null && remainPct >= 35) {
      statusText = `临期余量多 · 剩${q.daysLeft}天`;
      statusTone = 'warn';
    } else if (
      !isNeverExpirePack &&
      cycleDaysLeft !== null &&
      cycleDaysLeft > 0 &&
      dailyAvgBytes > 0 &&
      remainPct !== null &&
      remainPct < 85 &&
      (finiteRemain / dailyAvgBytes) < cycleDaysLeft * 0.9
    ) {
      statusText = isMonthlyCycle ? '按现速本月可能用完' : '按现速可能提前用完';
      statusTone = 'warn';
    }

    airportsOut.push({
      id: ap.id,
      name: ap.name,
      isUnlimited: unlimited,
      source,
      totalBytes: finiteTotal,
      cycleUsedBytes: Math.max(0, Number(q.used || 0)),
      remainBytes: finiteRemain,
      remainPct,
      periodUsedBytes: Math.round(periodUsed),
      periodUpBytes: Math.round(periodUp),
      periodDownBytes: Math.round(periodDown),
      dailyAvgBytes: Math.round(dailyAvgBytes),
      daysLeft: q.daysLeft,
      cycleDaysLeft,
      isMonthlyCycle,
      expireDateStr: q.expireDateStr || '',
      statusText,
      statusTone,
    });
  }

  const activeList = airportFilter && airportFilter !== 'all'
    ? airportsOut.filter((a) => a.id === airportFilter)
    : airportsOut;

  const finiteList = activeList.filter((a) => !a.isUnlimited && a.totalBytes > 0);
  const unlimitedList = activeList.filter((a) => a.isUnlimited);

  const finiteTotalBytes = finiteList.reduce((s, a) => s + a.totalBytes, 0);
  const finiteRemainBytes = finiteList.reduce((s, a) => s + Number(a.remainBytes || 0), 0);
  const finiteCycleUsedBytes = finiteList.reduce((s, a) => s + a.cycleUsedBytes, 0);
  const finiteRemainPct = finiteTotalBytes > 0 ? Math.round((finiteRemainBytes / finiteTotalBytes) * 1000) / 10 : null;

  const periodUsedBytes = activeList.reduce((s, a) => s + a.periodUsedBytes, 0);
  const periodUpBytes = activeList.reduce((s, a) => s + a.periodUpBytes, 0);
  const periodDownBytes = activeList.reduce((s, a) => s + a.periodDownBytes, 0);
  const unlimitedPeriodUsedBytes = unlimitedList.reduce((s, a) => s + a.periodUsedBytes, 0);
  const totalCycleUsedBytes = activeList.reduce((s, a) => s + a.cycleUsedBytes, 0);
  const dailyAvgBytes = days > 0 ? Math.round(periodUsedBytes / days) : 0;

  // 有限配额池单独的日均消耗（用于准确估算有限流量续航天数）
  const finiteDailyAvg = days > 0
    ? finiteList.reduce((s, a) => s + a.periodUsedBytes, 0) / days
    : 0;
  const runwayDays = finiteDailyAvg > 1024 * 1024
    ? Math.round(finiteRemainBytes / finiteDailyAvg)
    : null;

  const isUnlimitedOnly = activeList.length > 0 && finiteList.length === 0 && unlimitedList.length > 0;

  let modeBadge = 'ECO · 余量充裕';
  let modeTone = 'good';
  if (isUnlimitedOnly) {
    modeBadge = '∞ UNLIMITED · 畅用模式';
    modeTone = 'accent';
  } else if (finiteRemainPct === null) {
    modeBadge = '等待同步配额';
    modeTone = 'muted';
  } else if (finiteRemainPct < 18) {
    modeBadge = 'REDLINE · 余量告急';
    modeTone = 'danger';
  } else if (finiteRemainPct < 45) {
    modeBadge = 'SPORT · 适度消耗';
    modeTone = 'warn';
  }

  return {
    ok: true,
    range: {
      start: dateKeys[0],
      end: dateKeys[dateKeys.length - 1],
      days,
      sampledDays,
      earliestDate,
      today,
    },
    finitePool: {
      airportCount: finiteList.length,
      totalBytes: finiteTotalBytes,
      usedBytes: finiteCycleUsedBytes,
      remainBytes: finiteRemainBytes,
      remainPct: finiteRemainPct,
    },
    unlimitedPool: {
      airportCount: unlimitedList.length,
      periodUsedBytes: unlimitedPeriodUsedBytes,
      cycleUsedBytes: unlimitedList.reduce((s, a) => s + a.cycleUsedBytes, 0),
    },
    selected: {
      filter: airportFilter || 'all',
      isUnlimitedOnly,
      totalBytes: finiteTotalBytes,
      remainBytes: finiteRemainBytes,
      remainPct: finiteRemainPct,
      cycleUsedBytes: totalCycleUsedBytes,
      periodUsedBytes,
      periodUpBytes,
      periodDownBytes,
      unlimitedPeriodUsedBytes,
      dailyAvgBytes,
      runwayDays,
      modeBadge,
      modeTone,
    },
    airports: airportsOut,
    localTracker: {
      enabled: state.settings?.trafficTracker?.enableLocalFallback !== false,
      connected: localTrafficState.connected,
      controllerUrl: localTrafficState.controllerUrl,
      trackedCount: localTrafficState.trackedAirports,
      lastPollAt: localTrafficState.lastPollAt,
      error: localTrafficState.lastError,
    },
  };
}

// ==================== Windows 系统通知气泡 ====================

function sendWindowsNotification(title, message) {
  return new Promise((resolve) => {
    if (process.platform === 'darwin') {
      const t = String(title).replace(/["\\]/g, ' ');
      const m = String(message).replace(/["\\]/g, ' ');
      execFile('osascript', ['-e', `display notification "${m}" with title "${t}"`], { timeout: 5000 }, () =>
        resolve(true)
      );
      return;
    }
    if (process.platform !== 'win32') return resolve(false);
    const safeTitle = String(title).replace(/'/g, "''");
    const safeMsg = String(message).replace(/'/g, "''");
    const ps = `
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$n = New-Object System.Windows.Forms.NotifyIcon
$n.Icon = [System.Drawing.SystemIcons]::Warning
$n.BalloonTipIcon = [System.Windows.Forms.ToolTipIcon]::Warning
$n.BalloonTipTitle = '${safeTitle}'
$n.BalloonTipText = '${safeMsg}'
$n.Visible = $true
$n.ShowBalloonTip(8000)
Start-Sleep -Milliseconds 1500
$n.Dispose()
`;
    execFile('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', ps], { timeout: 8000, windowsHide: true }, () => {
      resolve(true);
    });
  });
}

async function checkAndTriggerAlerts(state) {
  if (!state.settings.alerts?.enabled) return [];
  const warnDays = Number(state.settings.alerts.expireWarnDays || 14);
  const lowPct = Number(state.settings.alerts.lowTrafficPercent || 10);
  const today = new Date().toISOString().slice(0, 10);
  const activeWarnings = [];
  let stateChanged = false;

  for (const ap of state.airports) {
    if (!ap.enabled) continue;
    const q = evaluateAirportQuota(ap.status?.userInfoHeader, ap.customExpireDate, warnDays, lowPct);
    let warnMsg = '';
    let level = '';

    if (q.isExpired) {
      level = 'danger';
      warnMsg = `「${ap.name}」已到期 (${q.expireDateStr})，已自动剔除其失效节点。`;
    } else if (q.isExhausted) {
      level = 'danger';
      warnMsg = `「${ap.name}」套餐流量已耗尽，已自动剔除其节点。`;
    } else if (ap.status?.ok === false && ap.status?.error && state.settings.alerts.subBrokenAlert !== false) {
      level = 'danger';
      warnMsg = `「${ap.name}」订阅链接或同步不可用 (${ap.status.error})，请检查或更新订阅链接！`;
    } else if (q.isExpiringSoon) {
      level = 'warn';
      const effRole = resolveEffectiveAirportRole(ap, q, state.settings.routing?.aiPreferredAirports || []);
      const rescue = evaluateExpiryRescue(effRole, q);
      warnMsg = rescue.bonus > 0
        ? `🔥 「${ap.name}」还有 ${q.daysLeft} 天到期且余量充足（${q.trafficText}），已自动开启【临期抢救模式】，在不影响 AI 与专享体验的前提下优先消耗其流量！`
        : `「${ap.name}」还有 ${q.daysLeft} 天到期 (${q.expireDateStr})，${q.trafficText}，请留意续费或消耗！`;
    } else if (q.isLowTraffic) {
      level = 'warn';
      warnMsg = `「${ap.name}」剩余流量不足 (${q.trafficText})，请留意补充！`;
    }

    if (warnMsg) {
      activeWarnings.push({ airportId: ap.id, airportName: ap.name, level, message: warnMsg });
      const notifyKey = `${ap.id}:${level}`;
      if (state.settings.alerts.notifiedMap?.[notifyKey] !== today) {
        state.settings.alerts.notifiedMap = state.settings.alerts.notifiedMap || {};
        state.settings.alerts.notifiedMap[notifyKey] = today;
        stateChanged = true;
        pushLog(`🔔 [提醒] ${warnMsg}`);
        sendWindowsNotification('机场管家 · 到期与流量提醒', warnMsg).catch(() => {});
      }
    }
  }

  if (stateChanged) saveVault(state);
  return activeWarnings;
}

// ==================== 网络请求与本地代理双通道回退 ====================

function checkPortOpen(port, host = '127.0.0.1', timeoutMs = 250) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;
    const done = (ok) => {
      if (!settled) {
        settled = true;
        socket.destroy();
        resolve(ok);
      }
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
    socket.connect(port, host);
  });
}

async function detectActiveProxyPort(ports) {
  for (const port of ports || [7890, 7897, 7891, 7892, 10808]) {
    if (await checkPortOpen(port)) return port;
  }
  return null;
}

function detectClashProcess() {
  return new Promise((resolve) => {
    if (process.platform === 'darwin' || process.platform === 'linux') {
      execFile('ps', ['-eo', 'pid=,comm='], { timeout: 3000 }, (err, stdout) => {
        if (err || !stdout) return resolve([]);
        const results = [];
        for (const line of stdout.split(/\r?\n/)) {
          const m = line.trim().match(/^(\d+)\s+(.+)$/);
          if (!m) continue;
          const base = path.basename(m[2].trim());
          if (/^(karing|clash-verge|FlClashCore|FlClash|mihomo-party|clash-party|clash-nyanpasu|mihomo|Stash|Surge|sing-box|clash)$/i.test(base)) {
            results.push({ ProcessName: base, Id: Number(m[1]) });
          }
        }
        resolve(results.slice(0, 5));
      });
      return;
    }
    execFile('tasklist.exe', ['/FO', 'CSV', '/NH'], { timeout: 3000, windowsHide: true }, (err, stdout) => {
      if (err || !stdout) return resolve([]);
      const results = [];
      for (const line of stdout.split(/\r?\n/)) {
        const m = line.match(/^"([^"]+)","(\d+)"/);
        if (!m) continue;
        const name = m[1].replace(/\.exe$/i, '');
        // 兼容 Karing, Clash Verge Rev, FlClash, Mihomo Party, Clash Nyanpasu, v2rayN, sing-box
        if (/^(karing|karingService|clash-verge|FlClashCore|FlClash|mihomo-party|clash-nyanpasu|mihomo|v2rayN|sing-box|clash)$/i.test(name)) {
          results.push({ ProcessName: name, Id: Number(m[2]) });
        }
      }
      resolve(results.slice(0, 5));
    });
  });
}

function detectRunningUserApps() {
  return new Promise((resolve) => {
    execFile('tasklist.exe', ['/FO', 'CSV', '/NH'], { timeout: 3000, windowsHide: true }, (err, stdout) => {
      if (err || !stdout) return resolve([]);
      const ignoreSys =
        /^(svchost|conhost|csrss|wininit|winlogon|services|lsass|smss|fontdrvhost|dwm|explorer|RuntimeBroker|SearchHost|StartMenuExperienceHost|ShellExperienceHost|sihost|taskhostw|ctfmon|dllhost|WmiPrvSE|spoolsv|audiodg|System|Registry|Idle|Memory Compression|SecurityHealthService|MsMpEng|NisSrv|powershell|pwsh|cmd|tasklist|node|wscript|FlClash|FlClashCore|FlClashHelperService|clash-verge|karing|karingService|mihomo)\.exe$/i;
      const seen = new Set();
      for (const line of stdout.split(/\r?\n/)) {
        const m = line.match(/^"([^"]+\.exe)"/i);
        if (!m) continue;
        const exe = m[1];
        if (ignoreSys.test(exe)) continue;
        seen.add(exe);
      }
      resolve([...seen].sort((a, b) => a.localeCompare(b)).slice(0, 45));
    });
  });
}

function getLanIpv4() {
  try {
    const nets = os.networkInterfaces();
    for (const items of Object.values(nets)) {
      for (const netInfo of items || []) {
        if (
          netInfo.family === 'IPv4' &&
          !netInfo.internal &&
          !netInfo.address.startsWith('198.18.') &&
          !netInfo.address.startsWith('169.254.')
        ) {
          return netInfo.address;
        }
      }
    }
  } catch {}
  return '';
}

function collectResponse(res, resolve, reject, binary = false) {
  const chunks = [];
  res.on('data', (c) => chunks.push(c));
  res.on('end', () => {
    const rawBuffer = Buffer.concat(chunks);
    const body = binary ? '' : rawBuffer.toString('utf8');
    const rawSetCookie = res.headers?.['set-cookie'] || [];
    const headers = {};
    for (const [k, v] of Object.entries(res.headers || {})) {
      headers[k.toLowerCase()] = Array.isArray(v) ? v.join('; ') : String(v ?? '');
    }
    resolve({ status: res.statusCode || 0, headers, rawSetCookie, body, rawBuffer });
  });
  res.on('error', reject);
}

function requestViaProxy(targetUrl, options = {}, proxyPort) {
  return new Promise((resolve, reject) => {
    const u = new URL(targetUrl);
    const isHttps = u.protocol === 'https:';
    const targetPort = Number(u.port || (isHttps ? 443 : 80));
    const timeoutMs = options.timeoutMs || 20000;
    const isBinary = Boolean(options.binary);

    if (!isHttps) {
      const req = http.request(
        {
          host: '127.0.0.1',
          port: proxyPort,
          method: options.method || 'GET',
          path: targetUrl,
          headers: { ...(options.headers || {}), Host: u.host },
          timeout: timeoutMs,
        },
        (res) => collectResponse(res, resolve, reject, isBinary)
      );
      req.on('error', reject);
      req.on('timeout', () => req.destroy(new Error('代理请求超时')));
      if (options.body) req.write(options.body);
      req.end();
      return;
    }

    const connectReq = http.request({
      host: '127.0.0.1',
      port: proxyPort,
      method: 'CONNECT',
      path: `${u.hostname}:${targetPort}`,
      timeout: timeoutMs,
    });

    connectReq.on('connect', (res, socket) => {
      if (res.statusCode !== 200) {
        socket.destroy();
        return reject(new Error(`代理 CONNECT 失败: HTTP ${res.statusCode}`));
      }
      const tlsOpts = {
        host: u.hostname,
        port: targetPort,
        socket,
        method: options.method || 'GET',
        path: u.pathname + u.search,
        headers: { ...(options.headers || {}), Host: u.host },
        timeout: timeoutMs,
      };
      if (!net.isIP(u.hostname)) tlsOpts.servername = u.hostname;
      const tlsReq = https.request(
        tlsOpts,
        (tlsRes) => collectResponse(tlsRes, resolve, reject, isBinary)
      );
      tlsReq.on('error', reject);
      tlsReq.on('timeout', () => tlsReq.destroy(new Error('代理 HTTPS 超时')));
      if (options.body) tlsReq.write(options.body);
      tlsReq.end();
    });

    connectReq.on('error', reject);
    connectReq.on('timeout', () => connectReq.destroy(new Error('连接本地代理超时')));
    connectReq.end();
  });
}

async function smartFetch(targetUrl, options = {}, proxyPorts = [], log = () => {}) {
  const method = options.method || 'GET';
  const headers = options.headers || {};
  const body = options.body;
  const timeoutMs = options.timeoutMs || 16000;
  let directRes = null;
  let directErr = null;

  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const res = await fetch(targetUrl, {
      method,
      headers,
      body,
      redirect: options.redirect || 'follow',
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    const text = await res.text();
    const hdrs = {};
    res.headers.forEach((v, k) => {
      hdrs[k.toLowerCase()] = v;
    });
    const rawSetCookie = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    directRes = { status: res.status, headers: hdrs, rawSetCookie, body: text, via: 'direct' };
    // 直连正常（非 403/429/5xx 拦截）直接返回；若被地区防火墙/CF WAF 拦截 (403/429/5xx) 自动回退代理重试
    if (res.status !== 403 && res.status !== 429 && res.status < 500) {
      return directRes;
    }
  } catch (err) {
    directErr = err;
  }

  const proxyPort = await detectActiveProxyPort(proxyPorts);
  if (!proxyPort) {
    if (directRes) return directRes;
    throw new Error(`直连失败 (${directErr?.message || '未知错误'})，且无可用本地代理`);
  }
  log(directRes ? `直连返回 HTTP ${directRes.status}，自动走本机代理 127.0.0.1:${proxyPort} 重试...` : `直连受阻，自动走本机代理 127.0.0.1:${proxyPort} 重试...`);
  try {
    let currentUrl = targetUrl;
    for (let hop = 0; hop < 5; hop++) {
      const res = await requestViaProxy(
        currentUrl,
        { method: hop === 0 ? method : 'GET', headers, body: hop === 0 ? body : undefined, timeoutMs },
        proxyPort
      );
      if (options.redirect !== 'manual' && res.status >= 300 && res.status < 400 && res.headers.location) {
        currentUrl = new URL(res.headers.location, currentUrl).toString();
        continue;
      }
      return { ...res, via: `proxy:${proxyPort}` };
    }
    throw new Error('代理重定向次数过多');
  } catch (proxyErr) {
    if (directRes) return directRes;
    throw proxyErr;
  }
}

// ==================== 强化版：域名轮询 + 发布页自动嗅探 + 多协议登录模块 ====================

/**
 * 从机场“防失联发布页/导航页”自动嗅探候选新面板域名
 */
export async function discoverDomainsFromPublishPage(publishPageUrl, proxyPorts = [], log = () => {}) {
  const cleanUrl = String(publishPageUrl || '').trim();
  if (!/^https?:\/\//i.test(cleanUrl)) return [];
  log(`正在从防失联发布页嗅探最新可用域名: ${cleanUrl}`);
  try {
    const res = await smartFetch(
      cleanUrl,
      {
        method: 'GET',
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
        timeoutMs: 12000,
      },
      proxyPorts,
      log
    );
    if (res.status < 200 || res.status >= 400) return [];

    const matches = res.body.match(/https?:\/\/[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(?::\d+)?/g) || [];
    const ignoreHosts = /github\.com|google\.com|t\.me|telegram\.org|jsdelivr\.net|cloudflare\.com|w3\.org|twitter\.com|x\.com/i;
    const pubOrigin = normalizeOrigin(cleanUrl);
    const candidates = [];
    for (const raw of matches) {
      const origin = normalizeOrigin(raw);
      if (origin && origin !== pubOrigin && !ignoreHosts.test(origin) && !candidates.includes(origin)) {
        candidates.push(origin);
      }
    }
    if (candidates.length > 0) {
      log(`发布页嗅探到 ${candidates.length} 个候选域名: ${candidates.slice(0, 5).join(', ')}`);
    }
    return candidates.slice(0, 8);
  } catch (err) {
    log(`⚠ 发布页访问失败: ${err.message}`);
    return [];
  }
}

/**
 * 并发诊断某机场配置的所有主备域名连通性、面板协议类型与验证码状态
 */
export async function diagnoseAirportDomains(airport, proxyPorts = []) {
  const domains = [...new Set((airport.panelUrls || []).map(normalizeOrigin).filter(Boolean))];
  if (airport.publishPageUrl) {
    const discovered = await discoverDomainsFromPublishPage(airport.publishPageUrl, proxyPorts);
    for (const d of discovered) {
      if (!domains.includes(d)) domains.push(d);
    }
  }

  const results = await Promise.all(
    domains.map(async (domain) => {
      const t0 = Date.now();
      try {
        // 1. 探测 V2Board / Xboard 标准配置接口
        const r = await smartFetch(
          `${domain}/api/v1/guest/comm/config`,
          {
            method: 'GET',
            headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0' },
            timeoutMs: 8000,
          },
          proxyPorts
        );
        const latencyMs = Date.now() - t0;
        if (r.status === 403 && /just a moment|cf-challenge|turnstile|captcha/i.test(r.body)) {
          return { domain, ok: false, panelType: 'Cloudflare人机拦截', latencyMs, via: r.via, captcha: true };
        }
        try {
          const j = JSON.parse(r.body);
          if (j && typeof j === 'object' && j.data) {
            const captcha = Boolean(j.data.is_recaptcha);
            return {
              domain,
              ok: true,
              panelType: 'V2Board/Xboard',
              latencyMs,
              via: r.via,
              captcha,
              appUrl: j.data.app_url || '',
            };
          }
        } catch {}

        // 2. 探测 SSPanel-UIM 登录页
        const sp = await smartFetch(
          `${domain}/auth/login`,
          { method: 'GET', headers: { 'User-Agent': 'Mozilla/5.0' }, timeoutMs: 8000 },
          proxyPorts
        );
        if (sp.status === 200 && /passwd|email|auth\/login/i.test(sp.body)) {
          return {
            domain,
            ok: true,
            panelType: 'SSPanel-UIM',
            latencyMs: Date.now() - t0,
            via: sp.via,
            captcha: /geetest|recaptcha|turnstile/i.test(sp.body),
          };
        }
        return { domain, ok: false, panelType: `未知响应 (HTTP ${r.status})`, latencyMs, via: r.via, captcha: false };
      } catch (err) {
        return { domain, ok: false, panelType: `连接失败 (${err.message})`, latencyMs: Date.now() - t0, via: 'none' };
      }
    })
  );

  return results;
}

/**
 * 探测前后端分离面板（如 EZ-Theme 主题等）在前端 JS 中配置的独立 API 域名，并检测是否开启了人机验证
 */
async function resolveSeparatedApiOrigin(frontendOrigin, proxyPorts) {
  try {
    const htmlRes = await smartFetch(
      frontendOrigin,
      { method: 'GET', headers: { 'User-Agent': 'Mozilla/5.0' }, timeoutMs: 8000 },
      proxyPorts
    );
    if (htmlRes.status !== 200) return null;

    // 匹配 index.js 中 chunk 映射（如 EZ-Theme 配置文件）
    const indexMatch = htmlRes.body.match(/src=["']([^"']*index\.[a-f0-9]+\.js)["']/i);
    if (indexMatch) {
      const idxUrl = new URL(indexMatch[1], frontendOrigin + '/').toString();
      const idxRes = await smartFetch(idxUrl, { headers: { 'User-Agent': 'Mozilla/5.0' }, timeoutMs: 8000 }, proxyPorts);
      // 查找配置 chunk id
      const chunkMapMatch = idxRes.body.match(/t\.e\((\d+)\).*?EZ_CONFIG/);
      const hashMapMatch = idxRes.body.match(/\{([0-9:"a-f,]+)\}\[e\]\+"\.js"/);
      if (chunkMapMatch && hashMapMatch) {
        const cid = chunkMapMatch[1];
        const hashPair = hashMapMatch[1].match(new RegExp(`\\b${cid}:"([a-f0-9]+)"`));
        if (hashPair) {
          const cfgUrl = new URL(`static/js/${cid}.${hashPair[1]}.js`, frontendOrigin + '/').toString();
          const cfgRes = await smartFetch(cfgUrl, { headers: { 'User-Agent': 'Mozilla/5.0' }, timeoutMs: 8000 }, proxyPorts);
          const apiMatch = cfgRes.body.match(/staticBaseUrl:\s*\[\s*["'](https?:\/\/[^"']+)["']/);
          if (apiMatch) {
            return normalizeOrigin(apiMatch[1]);
          }
        }
      }
    }
  } catch {}
  return null;
}

/**
 * 尝试在单个域名执行 V2Board/Xboard 登录（兼容前后端分离 API 发现、人机验证诚实检测、JSON/Form 与 Bearer/裸 auth_data）
 */
async function tryV2BoardOnDomain(domain, email, password, proxyPorts, log, resetSubToken) {
  const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';
  let apiBase = domain;

  // 先检查 guest/comm/config 确认是否直通 V2Board 或前后端分离，以及是否开启强制验证码
  const probeConfig = async (originUrl) => {
    try {
      const r = await smartFetch(
        `${originUrl}/api/v1/guest/comm/config`,
        {
          method: 'GET',
          headers: { Accept: 'application/json', 'User-Agent': ua, 'Content-Lengths': 'e3b0c44298fc1c149afbf4c8996fb924' },
          timeoutMs: 8000,
        },
        proxyPorts
      );
      if (r.status === 200) {
        const j = JSON.parse(r.body);
        if (j?.data) return { ok: true, isRecaptcha: Boolean(j.data.is_recaptcha) };
      }
    } catch {}
    return { ok: false, isRecaptcha: false };
  };

  let cfgCheck = await probeConfig(apiBase);
  if (!cfgCheck.ok) {
    const separatedOrigin = await resolveSeparatedApiOrigin(domain, proxyPorts);
    if (separatedOrigin && separatedOrigin !== domain) {
      log(`识别到前后端分离架构，定位后端接口: ${separatedOrigin}`);
      apiBase = separatedOrigin;
      cfgCheck = await probeConfig(apiBase);
    }
  }

  if (cfgCheck.isRecaptcha) {
    throw new Error(
      '该机场登录启用了人机验证(Turnstile/reCAPTCHA)，账号密码已安全加密保存在保险箱；请在「编辑」中粘贴一次它的「当前订阅 URL」即可自动聚合！'
    );
  }

  let loginRes = await smartFetch(
    `${apiBase}/api/v1/passport/auth/login`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'User-Agent': ua,
        'Content-Lengths': 'e3b0c44298fc1c149afbf4c8996fb924',
      },
      body: JSON.stringify({ email, password }),
      timeoutMs: 14000,
    },
    proxyPorts,
    log
  );

  // 部分魔改 Xboard 仅接受 x-www-form-urlencoded
  if (loginRes.status === 422 || loginRes.status === 400) {
    const formBody = new URLSearchParams({ email, password }).toString();
    const retryForm = await smartFetch(
      `${apiBase}/api/v1/passport/auth/login`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json', 'User-Agent': ua },
        body: formBody,
        timeoutMs: 14000,
      },
      proxyPorts,
      log
    );
    if (retryForm.status === 200) loginRes = retryForm;
  }

  if (
    loginRes.status === 403 &&
    /just a moment|cf-challenge|turnstile|captcha|verify you are human/i.test(loginRes.body)
  ) {
    throw new Error('开启了 Cloudflare 人机验证，请在编辑框粘贴一次「当前订阅 URL」直接聚合');
  }

  if (loginRes.status === 404) {
    if (/_next\/static/.test(loginRes.body)) {
      throw new Error(
        '该机场采用前端分离与人机验证保护，账号密码已为您加密保存在保险箱；请在「编辑」中粘贴一次它的「当前订阅 URL」即可自动聚合！'
      );
    }
    return null; // 交由 SSPanel 协议继续尝试
  }

  let loginJson;
  try {
    loginJson = JSON.parse(loginRes.body);
  } catch {
    return null;
  }

  if (loginRes.status !== 200 || !loginJson?.data) {
    const msg = loginJson?.message || `登录返回 HTTP ${loginRes.status}`;
    if (/captcha|验证|turnstile|recaptcha/i.test(msg)) {
      throw new Error(`该机场登录需人机验证 (${msg})，请在「编辑」中粘贴一次「当前订阅 URL」即可自动聚合`);
    }
    throw new Error(msg);
  }

  const rawAuth = loginJson.data.auth_data || loginJson.data.token;
  if (!rawAuth) throw new Error('登录响应未包含 auth_data / token');

  const fetchWithAuth = async (apiPath) => {
    let r = await smartFetch(
      `${apiBase}${apiPath}`,
      { method: 'GET', headers: { Authorization: rawAuth, Accept: 'application/json', 'User-Agent': ua }, timeoutMs: 14000 },
      proxyPorts,
      log
    );
    if (r.status === 401 || r.status === 403) {
      const altAuth = rawAuth.startsWith('Bearer ') ? rawAuth.slice(7) : `Bearer ${rawAuth}`;
      r = await smartFetch(
        `${apiBase}${apiPath}`,
        { method: 'GET', headers: { Authorization: altAuth, Accept: 'application/json', 'User-Agent': ua }, timeoutMs: 14000 },
        proxyPorts,
        log
      );
    }
    return r;
  };

  if (resetSubToken) {
    log(`正在向 ${apiBase} 请求重置订阅 Token (resetSecurity)...`);
    const resetRes = await fetchWithAuth('/api/v1/user/resetSecurity');
    if (resetRes.status >= 200 && resetRes.status < 300) {
      log(`订阅 Token 重置成功！正在获取全新链接...`);
    }
  }

  const subRes = await fetchWithAuth('/api/v1/user/getSubscribe');
  const subJson = JSON.parse(subRes.body);
  const subscribeUrl = subJson?.data?.subscribe_url;
  if (!subscribeUrl) throw new Error('getSubscribe 未返回 subscribe_url');

  let panelUserInfo = '';
  if (subJson.data.transfer_enable !== undefined) {
    const u = subJson.data.u || 0;
    const d = subJson.data.d || 0;
    const total = subJson.data.transfer_enable || 0;
    const exp = subJson.data.expired_at || 0;
    panelUserInfo = `upload=${u}; download=${d}; total=${total}; expire=${exp}`;
  }

  return { subscribeUrl, panelUserInfo, matchedDomain: domain, protocol: 'V2Board/Xboard' };
}

/**
 * 尝试在单个域名执行 SSPanel-UIM 登录并提取 Clash 订阅链接
 */
async function trySSPanelOnDomain(domain, email, password, proxyPorts, log) {
  const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';
  const formBody = new URLSearchParams({ email, passwd: password, remember_me: 'on' }).toString();
  const loginRes = await smartFetch(
    `${domain}/auth/login`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest',
        'User-Agent': ua,
      },
      body: formBody,
      timeoutMs: 14000,
    },
    proxyPorts,
    log
  );

  let j;
  try {
    j = JSON.parse(loginRes.body);
  } catch {
    return null;
  }
  if (j.ret !== 1) {
    throw new Error(j.msg || 'SSPanel 账号或密码错误');
  }

  const cookies = (loginRes.rawSetCookie || [])
    .map((c) => c.split(';')[0])
    .filter(Boolean)
    .join('; ');
  if (!cookies) throw new Error('SSPanel 登录未返回 Session Cookie');

  const userRes = await smartFetch(
    `${domain}/user`,
    { method: 'GET', headers: { Cookie: cookies, 'User-Agent': ua }, timeoutMs: 14000 },
    proxyPorts,
    log
  );

  // 匹配 SSPanel 页面中的 Clash 订阅链接 (?clash=1 或 ?sub=3 或 /link/xxxx)
  const clashMatch =
    userRes.body.match(/https?:\/\/[^\s"'<>]+\/link\/[^\s"'<>]+[?&](?:clash=1|sub=3)[^\s"'<>]*/i) ||
    userRes.body.match(/https?:\/\/[^\s"'<>]+\/link\/[a-zA-Z0-9]+/i);
  if (!clashMatch) {
    throw new Error('SSPanel 登录成功但未能在 /user 页解析出订阅链接');
  }
  let subUrl = clashMatch[0].replace(/&amp;/g, '&');
  if (!/[?&](clash=1|sub=)/i.test(subUrl)) {
    subUrl += (subUrl.includes('?') ? '&' : '?') + 'clash=1';
  }
  return { subscribeUrl: subUrl, panelUserInfo: '', matchedDomain: domain, protocol: 'SSPanel-UIM' };
}

/**
 * 统一域名轮询 + 发布页嗅探兜底 + 最优域名自动置顶登录器
 */
async function authenticateAndGetSub(airport, proxyPorts, log, { resetSubToken = false } = {}) {
  let domains = [...new Set((airport.panelUrls || []).map(normalizeOrigin).filter(Boolean))];

  if (domains.length === 0 && airport.publishPageUrl) {
    domains = await discoverDomainsFromPublishPage(airport.publishPageUrl, proxyPorts, log);
    if (domains.length > 0) airport.panelUrls = domains;
  }

  if (domains.length === 0) {
    throw new Error(`「${airport.name}」未配置官网域名或发布页`);
  }
  if (!airport.email || !airport.password) {
    throw new Error(`「${airport.name}」未填写邮箱或密码`);
  }

  const attemptList = async (domainList) => {
    let lastErr = '所有域名均未能成功登录';
    for (const domain of domainList) {
      log(`[${airport.name}] 轮询尝试域名: ${domain}`);
      try {
        const v2 = await tryV2BoardOnDomain(domain, airport.email, airport.password, proxyPorts, log, resetSubToken);
        if (v2) {
          // 将成功登录的域名自动置顶（LRU 记忆最优域名）
          airport.panelUrls = [domain, ...domainList.filter((d) => d !== domain)];
          log(`[${airport.name}] 登录成功 (${v2.protocol} · ${domain})！已置顶该可用域名。`);
          return v2;
        }
        const sp = await trySSPanelOnDomain(domain, airport.email, airport.password, proxyPorts, log);
        if (sp) {
          airport.panelUrls = [domain, ...domainList.filter((d) => d !== domain)];
          log(`[${airport.name}] 登录成功 (${sp.protocol} · ${domain})！已置顶该可用域名。`);
          return sp;
        }
        lastErr = `${domain} 未识别为支持的面板协议`;
      } catch (err) {
        lastErr = `${domain}: ${err.message}`;
        log(`⚠ [${airport.name}] ${lastErr}`);
      }
    }
    throw new Error(lastErr);
  };

  try {
    return await attemptList(domains);
  } catch (firstErr) {
    // 如果现有主备域名全部失败且配置了“防失联发布页”，自动去发布页抓取新域名再战一轮！
    if (airport.publishPageUrl) {
      const discovered = await discoverDomainsFromPublishPage(airport.publishPageUrl, proxyPorts, log);
      const fresh = discovered.filter((d) => !domains.includes(d));
      if (fresh.length > 0) {
        const merged = [...fresh, ...domains];
        airport.panelUrls = merged;
        return await attemptList(fresh);
      }
    }
    throw firstErr;
  }
}

// ==================== 多机场 YAML 提取 + 机场优先级/混排 + AI 港澳隔离双轨引擎 ====================

export function isJunkInfoNode(rawName, extraFilterRegex = null) {
  if (!rawName) return true;
  if (INFO_NODE_REGEX.test(rawName)) return true;
  if (extraFilterRegex && extraFilterRegex.test(rawName)) return true;
  return false;
}

/**
 * 运营商 / 三网与单网筛选引擎：
 * - 'all'     : 全部线路不限
 * - 'tri_net' : 仅三网与未限制单网的通用线路（自动过滤明确标注了单网/双网的节点，如仅移动、CMCU、电信联通）
 * - 'ct'      : 中国电信可用（三网 + 通用 + 含电信/CT/CN2）
 * - 'cu'      : 中国联通可用（三网 + 通用 + 含联通/CU/9929）
 * - 'cm'      : 中国移动可用（三网 + 通用 + 含移动/CM/CMI）
 */
export function matchesIspFilter(rawName, ispFilter = 'all') {
  const mode = String(ispFilter || 'all').toLowerCase();
  if (mode === 'all') return true;
  const s = String(rawName || '');

  const isTriExplicit = /三网|全网|三线|CTCUCM|CMCTCU|CUCMCT/i.test(s);
  const hasCT = /电信|CN2|GIA|\bCT\b|CTCU|CMCT|CTCM/i.test(s);
  const hasCU = /联通|9929|AS9929|\bCU\b|CMCU|CTCU|CUCM/i.test(s);
  const hasCM = /移动|CMI|CMIN2|\bCM\b|CMCU|CMCT|CTCM/i.test(s);

  const isAllThree = isTriExplicit || (hasCT && hasCU && hasCM);
  const hasAnyCarrierTag = isAllThree || hasCT || hasCU || hasCM;

  if (isAllThree) return true;
  if (!hasAnyCarrierTag) return true; // 未标注运营商限制的通用节点保留

  if (mode === 'tri_net') return false; // 仅三网模式：剔除单网/双网受限节点
  if (mode === 'ct') return hasCT;
  if (mode === 'cu') return hasCU;
  if (mode === 'cm') return hasCM;
  return true;
}

export function extractAndPrefixProxyBlocks(
  yamlContent,
  airportTag,
  usedGlobalNames = new Set(),
  extraFilterRegex = null,
  ispFilter = 'all',
  filterJunkNodes = true,
  seenFingerprints = null
) {
  const lines = yamlContent.split(/\r?\n/);
  let inProxies = false;
  let itemIndent = null;
  const rawItems = [];
  let currentItem = null;

  for (const line of lines) {
    if (/^proxies\s*:\s*(#.*)?$/.test(line)) {
      inProxies = true;
      continue;
    }
    if (inProxies && /^[a-zA-Z0-9_-]+\s*:/.test(line)) {
      if (currentItem) rawItems.push(currentItem);
      currentItem = null;
      inProxies = false;
      break;
    }
    if (!inProxies) continue;
    if (/^\s*(#.*)?$/.test(line)) continue;

    const dashMatch = line.match(/^(\s*)-\s+(.*)$/);
    if (dashMatch) {
      const indent = dashMatch[1].length;
      if (itemIndent === null || indent <= itemIndent) {
        itemIndent = indent;
        if (currentItem) rawItems.push(currentItem);
        currentItem = [line];
        continue;
      }
    }
    if (currentItem) currentItem.push(line);
  }
  if (currentItem) rawItems.push(currentItem);

  const parsedNodes = [];
  for (const itemLines of rawItems) {
    const first = itemLines[0];
    const isFlow = /^\s*-\s*\{/.test(first);
    let rawName = '';

    if (isFlow) {
      const m = first.match(/\bname\s*:\s*(?:"([^"]+)"|'([^']+)'|([^,}]+))/);
      if (m) rawName = (m[1] ?? m[2] ?? m[3] ?? '').trim();
    } else {
      for (const l of itemLines) {
        const m = l.match(/^\s*-?\s*name\s*:\s*(?:"([^"]+)"|'([^']+)'|([^#\r\n]+))/);
        if (m) {
          rawName = (m[1] ?? m[2] ?? m[3] ?? '').trim();
          break;
        }
      }
    }

    if (!rawName) continue;
    if (filterJunkNodes && isJunkInfoNode(rawName, extraFilterRegex)) continue;
    if (!matchesIspFilter(rawName, ispFilter)) continue;

    // 跨机场重复节点指纹去重（type + server + port + uuid/password，彻底消除多机场同上游重复膨胀）
    if (seenFingerprints) {
      const joined = itemLines.join(' ');
      const mType = joined.match(/\btype\s*:\s*["']?([^"',}\s]+)["']?/i);
      const mSrv = joined.match(/\bserver\s*:\s*["']?([^"',}\s]+)["']?/i);
      const mPort = joined.match(/\bport\s*:\s*["']?(\d+)["']?/i);
      const mAuth = joined.match(/\b(?:uuid|password)\s*:\s*["']?([^"',}\s]+)["']?/i);
      if (mSrv && mPort) {
        const fp = `${(mType?.[1] || '').toLowerCase()}|${mSrv[1].toLowerCase()}|${mPort[1]}|${mAuth?.[1] || ''}`;
        if (seenFingerprints.has(fp)) continue;
        seenFingerprints.add(fp);
      }
    }

    const cleanRaw = rawName.replace(/^\[[^\]]+\]\s*/, '');
    let finalName = `[${airportTag}] ${cleanRaw}`;
    let seq = 2;
    while (usedGlobalNames.has(finalName)) {
      finalName = `[${airportTag}] ${cleanRaw} #${seq++}`;
    }
    usedGlobalNames.add(finalName);

    let normalizedBlock = '';
    if (isFlow) {
      const replaced = first
        .trim()
        .replace(/\bname\s*:\s*(?:"[^"]+"|'[^']+'|[^,}]+)/, `name: ${JSON.stringify(finalName)}`);
      normalizedBlock = `  ${replaced}`;
    } else {
      const baseIndent = itemLines[0].match(/^(\s*)-/)[1].length;
      let nameReplaced = false;
      const normLines = itemLines.map((l) => {
        const stripped = l.slice(Math.min(baseIndent, l.search(/\S|$/)));
        let outLine = `  ${stripped}`;
        if (!nameReplaced && /^\s*-?\s*name\s*:/.test(outLine)) {
          nameReplaced = true;
          outLine = outLine.replace(/name\s*:\s*(?:"[^"]+"|'[^']+'|[^#\r\n]+)/, `name: ${JSON.stringify(finalName)}`);
        }
        return outLine;
      });
      normalizedBlock = normLines.join('\n');
    }

    parsedNodes.push({ name: finalName, rawName: cleanRaw, airportTag, yamlBlock: normalizedBlock });
  }

  return parsedNodes;
}

export function classifyNodeRegion(nodeName) {
  for (const def of REGION_DEFS) {
    if (def.regex.test(nodeName)) return def.code;
  }
  return 'OTHER';
}

function buildAiBlockedRegex(customKeywordsStr) {
  const extra = String(customKeywordsStr || '')
    .split(/[,，\n]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const combined = extra.length > 0 ? `${DEFAULT_AI_BLOCKED_REGEX_STR}|${extra.join('|')}` : DEFAULT_AI_BLOCKED_REGEX_STR;
  return new RegExp(combined, 'i');
}

/**
 * 核心聚合器：
 * 1. 支持两种调度模式：
 *    - 'mixed_latency'（多机场混排测速优选）
 *    - 'airport_priority'（按用户排定的主力机场顺序 1→2→3→4 优先，主力机场内部自动测速选最快，挂了才切下一机场）
 * 2. 支持「AI 锁区隔离双轨制」(useAiIsolation)：
 *    - 日常上网/GitHub：包含香港、澳门等全节点极速测速（不删港澳节点，刷网页/视频飞快）！
 *    - AI 流量（ChatGPT/Claude/Gemini/Cursor/Copilot 等）：自动把港澳俄等锁区节点隔离为对 AI 不可用，严格在「美>新>日>德>其他非锁区」中测速自动选最优！
 */
/**
 * 核心聚合器 —— 支持三类延迟超标/超时自动更换策略：
 * 1. 'same_region'（同地区节点优先）：
 *    - 每个地区内部（如所有机场的美国节点）每 60s 自动测速，一旦当前节点延迟变高或超时，优先秒切同地区延迟最低的其他节点；
 *    - 整区全挂时才按 美 > 新 > 日 > 德 > 其他 顺延切换！
 * 2. 'same_airport'（同代理/同机场优先）：
 *    - 每家机场内部每 60s 自动测速，当前节点延迟变高或超时，优先秒切「同一家机场」内延迟最低的健康节点；
 *    - 整家机场全挂时才按 P1 → P2 → P3 → P4 顺延切下一家机场！
 * 3. 'global_fastest'（全池最低延迟优先）：
 *    - 跨所有机场与地区打通实时测速（60s + 30ms 容差），出现延迟波动或超时，直接切全网当前最低延迟节点！
 * （注：以上三类均支持「AI 锁区智能隔离」—— 日常/GitHub 保留港澳极速节点，AI 流量自动隔离港澳节点）
 */
// ==================== 节点稳定性时间窗口评分器（稳为主 + 大带宽加权 + 合理延迟） ====================

// 内存中记录每个节点最近 10 次（滑动时间窗口）的连通与延迟样本：{ samples: [{ ok, delay, ts }] }
const nodeHealthWindow = new Map();
const HIGH_BANDWIDTH_REGEX = /BGP|IEPL|IPLC|CN2|GIA|9929|高速|极速|专线|三网|10G|大带宽/i;

export function recordNodeSample(nodeName, ok, delayMs = null) {
  const rec = nodeHealthWindow.get(nodeName) || { samples: [] };
  rec.samples.push({ ok: Boolean(ok), delay: ok ? Number(delayMs || 0) : null, ts: Date.now() });
  if (rec.samples.length > 10) rec.samples.shift();
  nodeHealthWindow.set(nodeName, rec);
}

/**
 * 计算单节点稳定性综合得分 (0 ~ 100)：
 * - 连通成功率 (权重 60%)：不丢包、不断连最重要
 * - 延迟平稳度 (权重 25%)：标准差越小越稳，拒绝忽高忽低
 * - 合理延迟分 (权重 15%)：延迟不要特别高（>1200ms 严重扣分）
 * - 高带宽/专线加权 (+6 分)：BGP / IEPL / IPLC / CN2 / AWS / 高速 / 三网 优先排前
 */
export function computeNodeStabilityScore(nodeName, customSamples = null) {
  const samples = customSamples || nodeHealthWindow.get(nodeName)?.samples || [];
  const bwBonus = HIGH_BANDWIDTH_REGEX.test(nodeName) ? 6 : 0;
  // 0.1x~0.8x 低倍率节点通常是廉价下载专用/送中脏 IP，在 AI 与主力测速组中自动降权（仍保留在「⬇️ 大文件下载专用」置顶！）
  const lowRatePenalty = LOW_RATE_REGEX.test(nodeName) ? -25 : 0;

  // 尚无历史实测样本时，按高带宽线路特征给初始静态分（高带宽专线优先排前，低倍率廉价下载节点自动靠后）
  if (samples.length === 0) {
    return 70 + bwBonus + lowRatePenalty;
  }

  const total = samples.length;
  const okSamples = samples.filter((s) => s.ok && s.delay > 0);
  const successRate = okSamples.length / total; // 0..1

  if (okSamples.length === 0) return 0;

  const delays = okSamples.map((s) => s.delay);
  const avgDelay = delays.reduce((a, b) => a + b, 0) / delays.length;
  const variance = delays.reduce((acc, d) => acc + (d - avgDelay) ** 2, 0) / delays.length;
  const jitter = Math.sqrt(variance);

  // 连通率 0~60 分
  const successScore = successRate * 60;
  // 抖动越低分越高：jitter=0 -> 25分，jitter>=250ms -> 0分
  const jitterScore = Math.max(0, 25 * (1 - Math.min(jitter, 250) / 250));
  // 延迟分：<=150ms 满分15分，150~1000ms 线性递减，>1200ms 额外惩罚 -20 分
  let latencyScore = avgDelay <= 150 ? 15 : Math.max(0, 15 * (1 - (avgDelay - 150) / 850));
  if (avgDelay > 1200) latencyScore -= 20;

  return Math.round((successScore + jitterScore + latencyScore + bwBonus + lowRatePenalty) * 10) / 10;
}

export const VALID_AIRPORT_ROLES = ['auto', 'unlimited_main', 'residential_ai_only', 'residential_all', 'ai_vip', 'monthly_main', 'bulk_download', 'backup_never_expire'];

export const AIRPORT_ROLE_META = {
  unlimited_main: { icon: '♾️', short: '♾️无限流量', label: '♾️ 无限流量主力·海外统一出口' },
  residential_ai_only: { icon: '🏠', short: '🏠家宽·仅AI', label: '🏠 家庭宽带·仅给 AI（100%专供AI，自动避开视频/下载/日常）' },
  residential_all: { icon: '🏠', short: '🏠家宽·AI+风控', label: '🏠 家庭宽带·AI+风控/解锁（AI最高优先+TikTok/电商登录，避开大文件下载）' },
  ai_vip: { icon: '💎', short: '💎AI洁净', label: '💎 AI洁净优先·纯净IP' },
  monthly_main: { icon: '📅', short: '📅月付主力', label: '📅 月付主力·优先消耗' },
  bulk_download: { icon: '⬇️', short: '⬇️便宜大碗', label: '⬇️ 便宜大碗·下载/视频' },
  backup_never_expire: { icon: '🔋', short: '🔋不限时备用', label: '🔋 不限时备用·兜底0消耗' },
};

export function resolveEffectiveAirportRoles(ap, quota, aiPreferredAirports = []) {
  const validMulti = ['unlimited_main', 'residential_ai_only', 'residential_all', 'ai_vip', 'monthly_main', 'bulk_download', 'backup_never_expire'];
  if (Array.isArray(ap?.roles) && ap.roles.length > 0) {
    const cleaned = [...new Set(ap.roles.filter((r) => validMulti.includes(r)))];
    if (cleaned.includes('backup_never_expire')) return ['backup_never_expire'];
    if (cleaned.length > 0) return cleaned;
  }
  return [resolveEffectiveAirportRole(ap, quota, aiPreferredAirports)];
}

export function resolveEffectiveAirportRole(ap, quota, aiPreferredAirports = []) {
  const explicit = String(ap?.role || 'auto');
  if (explicit !== 'auto' && AIRPORT_ROLE_META[explicit]) return explicit;
  if (Array.isArray(aiPreferredAirports) && aiPreferredAirports.includes(ap?.name)) {
    return 'ai_vip';
  }
  const bc = String(ap?.billingCycle || 'auto');
  if (bc === 'never_expire') return 'backup_never_expire';
  if (bc === 'monthly_reset') return 'monthly_main';
  if (quota && quota.total > 0 && !quota.expireDateStr) {
    // 若无到期日但总流量 >= 500 GB（常见于不返回 expire 的大流量包月订阅），仍按包月主力处理避免雪藏
    const totGb = quota.total / 1073741824;
    return totGb >= 500 ? 'monthly_main' : 'backup_never_expire';
  }
  // 超长期珍惜包（>365 天且非超大流量包）：自动归入不限时长期储备防误烧
  if (quota && quota.total > 0 && quota.daysLeft != null && quota.daysLeft > 365 && (quota.total / 1073741824) < 800) {
    return 'backup_never_expire';
  }
  return 'monthly_main';
}

export function evaluateExpiryRescue(rolesOrRole, quota) {
  const roleList = Array.isArray(rolesOrRole) ? rolesOrRole : [rolesOrRole];
  if (roleList.includes('backup_never_expire') || (roleList.length === 1 && roleList[0] === 'unlimited_main') || !quota || !quota.expireDateStr || quota.daysLeft == null || quota.isExpired || quota.isExhausted) {
    return { level: 'none', bonus: 0, reason: '' };
  }
  const remBytes = quota.total > 0 ? Math.max(0, quota.total - (quota.used || 0)) : 0;
  const remGb = remBytes / 1073741824;
  const remainPct = quota.total > 0 ? 100 - (quota.usedPercent || 0) : 50;

  if (quota.daysLeft <= 7 && (remGb >= 10 || remainPct >= 15)) {
    return {
      level: 'urgent',
      bonus: 30,
      reason: `剩 ${quota.daysLeft} 天到期且余量 ${remGb.toFixed(1)} GB，已开启紧急抢救优先消耗`,
    };
  }
  if (quota.daysLeft <= 14 && (remGb >= 20 || remainPct >= 25)) {
    return {
      level: 'soon',
      bonus: 18,
      reason: `剩 ${quota.daysLeft} 天到期且余量 ${remGb.toFixed(1)} GB，已自动提高权重优先消耗`,
    };
  }
  return { level: 'none', bonus: 0, reason: '' };
}

export function evaluateLowTrafficReserve(roles, quota, alertsCfg = {}, ap = null) {
  const roleList = Array.isArray(roles) ? roles : [roles];
  if (roleList.includes('unlimited_main') || !quota || !quota.total || quota.total <= 0 || quota.isExpired || quota.isExhausted) {
    return { level: 'none', penalty: 0, locked: false, bypassed: false, remGb: null, remainPct: null, message: '' };
  }
  const warnPct = Math.max(3, Number(alertsCfg?.lowTrafficPercent || 10));
  const remBytes = Math.max(0, quota.total - (quota.used || 0));
  const remGb = remBytes / 1073741824;
  const remainPct = Math.max(0, 100 - (quota.usedPercent || 0));
  const bypassed = Boolean(ap?.killLockBypassed);
  const remLabel = remGb < 1 ? `${Math.round(remBytes / 1048576)} MB` : `${remGb.toFixed(2)} GB`;

  // 斩杀线：剩余 ≤ 2 GB 或 ≤ 5%（且低于预警线）
  if (remGb <= 2 || remainPct <= Math.min(5, warnPct)) {
    if (bypassed) {
      return {
        level: 'kill_bypassed',
        penalty: -25,
        locked: false,
        bypassed: true,
        remGb,
        remainPct,
        message: `已手动解锁斩杀线（仅剩 ${remLabel} / ${remainPct.toFixed(1)}%），请尽快续费或等下月重置。`,
      };
    }
    return {
      level: 'kill_lock',
      penalty: -80,
      locked: true,
      bypassed: false,
      remGb,
      remainPct,
      message: `已触及斩杀线（仅剩 ${remLabel} / ${remainPct.toFixed(1)}%），再刷俩视频就当场暴毙了！管家已紧急锁死保命（若全池仅剩此家仍保底不断网）；等下月重置自动解封，铁了心榨干请点「手动解锁」。`,
    };
  }
  // 保底降权线：剩余 ≤ 预警线（默认 10%）
  if (remainPct <= warnPct) {
    return {
      level: 'low_reserve',
      penalty: -45,
      locked: false,
      bypassed: false,
      remGb,
      remainPct,
      message: `余量已低于 ${warnPct}% 保底线（剩 ${remLabel} / ${remainPct.toFixed(1)}%），已自动降权让其他主力顶上，给你留足续费缓冲，下月重置自动恢复权重。`,
    };
  }
  return { level: 'none', penalty: 0, locked: false, bypassed: false, remGb, remainPct, message: '' };
}

export function computeMonthEndBonus(role, quota) {
  return evaluateExpiryRescue(role, quota).bonus;
}

function computePriorityBonus(priority) {
  const p = Number(priority || 2);
  if (p <= 1) return 15;
  if (p === 2) return 8;
  if (p === 3) return 2;
  return -4;
}

export function evaluateCostTier(meta) {
  const roles = Array.isArray(meta?.roles) && meta.roles.length > 0 ? meta.roles : [meta?.role || 'monthly_main'];
  const billingCycle = String(meta?.billingCycle || 'auto');
  const totalGb = meta?.totalGb != null ? Number(meta.totalGb) : null;
  const remGb = meta?.remGb != null ? Number(meta.remGb) : null;
  const daysLeft = meta?.daysLeft != null && Number.isFinite(Number(meta.daysLeft)) ? Number(meta.daysLeft) : null;

  if (
    roles.includes('backup_never_expire')
    || meta?.costProtect === true
    || billingCycle === 'never_expire'
    || (!roles.includes('unlimited_main') && daysLeft != null && daysLeft > 365 && (remGb == null || remGb < 800))
  ) {
    return 'strict_protect';
  }
  const dailyBudgetGb = (daysLeft != null && daysLeft > 0 && remGb != null) ? (remGb / daysLeft) : null;
  if (
    roles.includes('unlimited_main')
    || (remGb != null && remGb >= 500 && (daysLeft == null || daysLeft <= 365))
    || (dailyBudgetGb != null && dailyBudgetGb >= 15)
  ) {
    return 'mega_abundant';
  }
  if (
    roles.includes('bulk_download')
    || Number(meta?.monthEndBonus || 0) > 0
    || (remGb != null && remGb >= 150 && (daysLeft == null || daysLeft <= 180))
    || (dailyBudgetGb != null && dailyBudgetGb >= 5)
  ) {
    return 'abundant';
  }
  if (
    (totalGb != null && totalGb > 0 && totalGb < 120)
    || (dailyBudgetGb != null && dailyBudgetGb < 1.2)
  ) {
    return 'small_quota';
  }
  return 'normal';
}

function computeSingleRoleScore(role, scene, pBonus, mBonus, costTier = 'normal') {
  const megaBoost = costTier === 'mega_abundant' ? 20 : 0;
  const smallPen = costTier === 'small_quota' ? -12 : 0;
  if (scene === 'ai') {
    if (role === 'residential_ai_only') return 55 + mBonus + pBonus;
    if (role === 'residential_all') return 50 + mBonus + pBonus;
    if (role === 'ai_vip') return 35 + mBonus + pBonus;
    if (role === 'unlimited_main') return 14 + pBonus;
    if (role === 'monthly_main') return 6 + Math.round(mBonus * 0.5) + pBonus;
    if (role === 'backup_never_expire') return -12 + pBonus;
    return -35 + pBonus; // bulk_download
  }
  if (scene === 'media') {
    if (role === 'unlimited_main') return 55 + pBonus;
    if (role === 'residential_all') return costTier === 'strict_protect' ? -20 : 36 + mBonus + pBonus + Math.round(megaBoost * 0.6);
    if (role === 'residential_ai_only') return -48;
    if (role === 'bulk_download') return 22 + mBonus + pBonus + megaBoost + smallPen;
    if (role === 'monthly_main') return 14 + mBonus + pBonus + megaBoost + smallPen;
    if (role === 'ai_vip') {
      if (costTier === 'strict_protect') return -28;
      if (costTier === 'small_quota') return -10;
      if (costTier === 'mega_abundant') return 28 + mBonus + pBonus;
      if (costTier === 'abundant') return 12 + mBonus + pBonus;
      return 4 + mBonus + pBonus;
    }
    return -45; // backup_never_expire
  }
  if (scene === 'download') {
    if (role === 'unlimited_main') return 65 + pBonus;
    if (role === 'bulk_download') return 40 + mBonus + pBonus + megaBoost + smallPen;
    if (role === 'monthly_main') return 15 + mBonus + pBonus + Math.round(megaBoost * 1.2) + smallPen;
    if (role === 'residential_ai_only') return -55;
    if (role === 'residential_all') return costTier === 'mega_abundant' ? 18 + mBonus + pBonus : -55;
    if (role === 'ai_vip') {
      if (costTier === 'strict_protect') return -45;
      if (costTier === 'small_quota') return -22;
      if (costTier === 'mega_abundant') return 26 + mBonus + pBonus;
      if (costTier === 'abundant') return 12 + mBonus + pBonus;
      return -6;
    }
    return -50; // backup_never_expire
  }
  // daily
  if (role === 'unlimited_main') return 55 + pBonus;
  if (role === 'residential_ai_only') return -40;
  if (role === 'residential_all') return costTier === 'strict_protect' ? -18 : 8 + pBonus + Math.round(megaBoost * 0.8);
  if (role === 'monthly_main') return 12 + mBonus + pBonus + Math.round(megaBoost * 0.9) + smallPen;
  if (role === 'bulk_download') return 4 + mBonus + pBonus + Math.round(megaBoost * 0.8) + smallPen;
  if (role === 'ai_vip') {
    if (costTier === 'strict_protect') return -22;
    if (costTier === 'small_quota') return -4 + pBonus;
    if (costTier === 'mega_abundant') return 24 + mBonus + pBonus;
    return 10 + mBonus + pBonus;
  }
  return -40; // backup_never_expire
}

function computeSceneRoleBonus(meta, scene = 'daily') {
  if (!meta) return 0;
  const roles = Array.isArray(meta.roles) && meta.roles.length > 0 ? meta.roles : [meta.role || 'monthly_main'];
  const pBonus = computePriorityBonus(meta.priority);
  const mBonus = Number(meta.monthEndBonus || 0);
  const reservePenalty = Number(meta.reservePenalty || 0);
  const costTier = evaluateCostTier(meta);
  const explicitCostPenalty = meta.costProtect === true && (scene === 'media' || scene === 'download') ? -32 : 0;
  // 结合实测下行带宽（7天内有效）：日常重延迟+剔除<10Mbps假快坑节点；视频70%重实测Mbps！
  let bwScore = 0;
  const mbps = Number(meta.measuredMbps || 0);
  if (mbps > 0) {
    if (scene === 'media' || scene === 'download') {
      if (mbps >= 150) bwScore = 55;
      else if (mbps >= 80) bwScore = 38;
      else if (mbps >= 40) bwScore = 22;
      else if (mbps >= 15) bwScore = 6;
      else bwScore = -40; // 限速坑节点强力降权
    } else if (scene === 'daily') {
      if (mbps >= 50) bwScore = 10;
      else if (mbps >= 20) bwScore = 5;
      else if (mbps < 10) bwScore = -35; // 低延迟但限速 <10Mbps 假快节点剔除
    }
  }
  // 🧠 AI 节点战绩记忆库加权 + 低倍率共享脏池防抢占：常用且连续走通 Gemini/Antigravity/ChatGPT/Claude 的节点自动置顶，0.1倍低价机房退居兜底
  let aiMemBonus = 0;
  if (scene === 'ai') {
    if (meta.aiManualLock === 'golden') aiMemBonus = 120;
    else if (meta.aiMemStatus === 'golden') aiMemBonus = 48 + Math.min(32, Number(meta.aiSuccessCount || 1) * 6);
    else if (meta.aiMemStatus === 'warn') aiMemBonus = -28;
    if (meta.isLowRateDirtyAi) aiMemBonus -= 55;
  }
  return Math.max(...roles.map((r) => computeSingleRoleScore(r, scene, pBonus, mBonus, costTier))) + reservePenalty + explicitCostPenalty + bwScore + aiMemBonus;
}

export function sortNodesByStability(nodeNames, nodeMetaMap = null, scene = 'daily') {
  const ipv6Penalty = (name) => (/\bipv6\b/i.test(String(name || '')) ? -45 : 0);
  const slowPenalty = (name) => (scene !== 'download' && MEDIA_SLOW_PENALTY_REGEX.test(String(name || '')) ? -50 : 0);
  const hiRatePenalty = (name) => (HIGH_RATE_REGEX.test(String(name || '')) ? -80 : 0);
  return [...nodeNames].sort((a, b) => {
    const sa = computeNodeStabilityScore(a) + (nodeMetaMap ? computeSceneRoleBonus(nodeMetaMap.get(a), scene) : 0) + ipv6Penalty(a) + slowPenalty(a) + hiRatePenalty(a);
    const sb = computeNodeStabilityScore(b) + (nodeMetaMap ? computeSceneRoleBonus(nodeMetaMap.get(b), scene) : 0) + ipv6Penalty(b) + slowPenalty(b) + hiRatePenalty(b);
    return sb - sa;
  });
}

export function buildAggregatedClashYaml(airportInputs, routingCfg = {}, failoverCfg = {}) {
  const rawMode = routingCfg.mode || 'same_region';
  const mode =
    rawMode === 'same_airport' || rawMode === 'airport_priority'
      ? 'same_airport'
      : rawMode === 'global_fastest'
        ? 'global_fastest'
        : 'same_region';
  const useAiIsolation = routingCfg.useAiIsolation !== false;
  const aiBlockedRegex = buildAiBlockedRegex(routingCfg.aiBlockedKeywords);
  const rawTestUrl = String(failoverCfg.testUrl || '').trim();
  const testUrl = (!rawTestUrl || rawTestUrl === 'http://www.gstatic.com/generate_204' || rawTestUrl === 'https://cp.cloudflare.com/generate_204')
    ? 'http://cp.cloudflare.com/generate_204'
    : rawTestUrl;

  // 防晚高峰拥堵 + 稳态参数（对齐高速原订阅：明文 HTTP Cloudflare 204 零额外 TLS 握手、120s 周期、50ms 容差、2000ms 合理超时防误杀）
  const stabilityProfile = failoverCfg.stabilityProfile || 'sticky_fallback';
  const isStickyFallback = stabilityProfile === 'sticky_fallback';
  const fastInterval =
    stabilityProfile === 'aggressive' ? 60 : stabilityProfile === 'balanced' ? 90 : 120;
  const toleranceMs =
    stabilityProfile === 'aggressive' ? 30 : 50;

  const extraFilterWords = String(routingCfg.customFilterKeywords || '')
    .split(/[,，\n]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const extraFilterRegex = extraFilterWords.length > 0 ? new RegExp(extraFilterWords.join('|'), 'i') : null;

  const ispFilter = routingCfg.ispFilter || 'all';
  const filterJunkNodes = routingCfg.filterJunkNodes !== false;
  const clientViewMode = routingCfg.clientViewMode === 'detailed' ? 'detailed' : 'region_compact';
  const autoPruneDeadNodes = routingCfg.autoPruneDeadNodes !== false;
  const deadNodeSet = new Set(autoPruneDeadNodes && Array.isArray(routingCfg._deadNodeNames) ? routingCfg._deadNodeNames : []);
  const usedGlobalNames = new Set();
  const seenFingerprints = new Set();
  let allNodes = [];
  const perAirport = [];
  const nodeMetaMap = new Map();
  let prunedDeadCount = 0;

  const bwMap = routingCfg._bandwidthMap && typeof routingCfg._bandwidthMap === 'object' ? routingCfg._bandwidthMap : {};
  const aiMemNodes = routingCfg._aiNodeMemory && typeof routingCfg._aiNodeMemory.nodes === 'object' ? routingCfg._aiNodeMemory.nodes : {};
  const AI_MEM_EXPIRE_MS = 14 * 86400 * 1000;
  const nowTsForMem = Date.now();
  const isMemAiBlocked = (nodeName) => {
    const rec = aiMemNodes[nodeName];
    if (!rec) return false;
    if (rec.manualLock === 'golden') return false;
    if (rec.manualLock === 'blocked') return true;
    if (rec.status !== 'blocked') return false;
    const testedTs = rec.lastTestedAt ? Date.parse(rec.lastTestedAt) : 0;
    return !testedTs || (nowTsForMem - testedTs) < AI_MEM_EXPIRE_MS;
  };
  for (const ap of airportInputs) {
    if (!ap.yamlContent) continue;
    const rawNodes = extractAndPrefixProxyBlocks(
      ap.yamlContent,
      ap.name,
      usedGlobalNames,
      extraFilterRegex,
      ispFilter,
      filterJunkNodes,
      seenFingerprints
    );
    const aliveNodes = deadNodeSet.size > 0 ? rawNodes.filter((n) => !deadNodeSet.has(n.name)) : rawNodes;
    prunedDeadCount += rawNodes.length - aliveNodes.length;
    const nodes = aliveNodes.length > 0 ? aliveNodes : rawNodes;
    const effRoles = Array.isArray(ap.effectiveRoles) && ap.effectiveRoles.length > 0 ? ap.effectiveRoles : [ap.effectiveRole || 'monthly_main'];
    const effRole = effRoles[0] || 'monthly_main';
    const effPriority = Number(ap.priority || 2);
    const monthEndBonus = Number(ap.monthEndBonus || 0);
    const reservePenalty = Number(ap.reservePenalty || 0);
    if (nodes.length > 0) {
      for (const n of nodes) {
        const record = routingCfg._nodePurityMap?.[n.name];
        n.aiRisk = skipsVerification(n.yamlBlock) || record?.country === 'CN' || record?.isBlockedCountry
          || lineKind(record) === '疑似伪家宽' || routingCfg.purityRouting?.blockedPurityNodes?.includes(n.name);
        n.airportRole = effRole;
        n.airportRoles = effRoles;
        n.airportPriority = effPriority;
        n.monthEndBonus = monthEndBonus;
        n.reservePenalty = reservePenalty;
        const measuredMbps = Number(bwMap[n.name]?.mbps || 0);
        n.measuredMbps = measuredMbps;
        const aiMem = aiMemNodes[n.name] || null;
        const isLowRateDirtyAi = LOW_RATE_DIRTY_AI_REGEX.test(n.rawName) || effRole === 'bulk_download';
        nodeMetaMap.set(n.name, {
          role: effRole,
          roles: effRoles,
          priority: effPriority,
          monthEndBonus,
          reservePenalty,
          measuredMbps,
          costProtect: Boolean(ap.costProtect),
          billingCycle: String(ap.billingCycle || 'auto'),
          daysLeft: ap.daysLeft != null ? Number(ap.daysLeft) : null,
          totalGb: ap.totalGb != null ? Number(ap.totalGb) : null,
          remGb: ap.remGb != null ? Number(ap.remGb) : null,
          aiMemStatus: aiMem?.status || '',
          aiSuccessCount: Number(aiMem?.successCount || 0),
          aiManualLock: aiMem?.manualLock || '',
          isLowRateDirtyAi,
        });
      }
      allNodes.push(...nodes);
      perAirport.push({
        name: ap.name,
        priority: effPriority,
        role: effRole,
        roles: effRoles,
        monthEndBonus,
        reservePenalty,
        reserveLevel: ap.reserveLevel || 'none',
        quotaBadge: ap.quotaBadge || '',
        allNodeNames: nodes.map((n) => n.name),
        aiSafeNodeNames: nodes.filter((n) => !n.aiRisk && !aiBlockedRegex.test(n.rawName)).map((n) => n.name),
      });
    }
  }

  if (allNodes.length === 0) {
    throw new Error('没有可用的健康节点可供聚合');
  }

  // 🔋 不限时备用机场保护：只要存在非备用主力机场，不限时备用节点不混入日常测速/地区主力池，仅放入「🔋 不限时备用兜底池」作为最后防线（平时 0 消耗！）
  // URLTest may choose any member irrespective of its rank. Keep protected exits
  // outside these races when ordinary alternatives are available.
  const ordinaryPool = nodes => {
    const eligible = nodes.filter(n => !nodeMetaMap.get(n.name)?.costProtect
      && !n.airportRoles?.includes('residential_ai_only') && !deadNodeSet.has(n.name));
    const outbound = eligible.filter(n => !RETURN_LINE.test(n.rawName));
    const ordinary = outbound.filter(n => lineKind(routingCfg._nodePurityMap?.[n.name]) !== '已验家宽'
      && !n.airportRoles?.includes('residential_all'));
    return ordinary.length ? ordinary : outbound.length ? outbound : eligible.length ? eligible : nodes;
  };
  const primaryNodes = allNodes.filter((n) => n.airportRole !== 'backup_never_expire');
  const backupNodes = allNodes.filter((n) => n.airportRole === 'backup_never_expire');
  const hasBackupSplit = primaryNodes.length > 0 && backupNodes.length > 0;
  const activePoolNodes = hasBackupSplit ? primaryNodes : allNodes;
  const BACKUP_POOL_GROUP = '🔋 不限时备用兜底池';

  const buckets = { US: [], SG: [], JP: [], DE: [], TW: [], KR: [], GB: [], OTHER: [], HK_MO: [] };
  const aiSafeAll = [];
  const aiIsolatedNodes = [];

  for (const n of activePoolNodes) {
    const rCode = classifyNodeRegion(n.rawName);
    buckets[rCode] = buckets[rCode] || [];
    buckets[rCode].push(n.name);
  }
  // 🧠 AI 记忆库自动隔离熔断保护：至少保留 2 条非锁区 AI 节点，绝不因网络临时抖动掏空 AI 池！
  const regexAiSafeNodes = allNodes.filter((n) => !n.aiRisk && !aiBlockedRegex.test(n.rawName));
  const candidateAfterMemBlock = regexAiSafeNodes.filter((n) => !isMemAiBlocked(n.name));
  const applyAiMemBlacklist = candidateAfterMemBlock.length >= 2;
  const aiMemBlockedCount = applyAiMemBlacklist ? (regexAiSafeNodes.length - candidateAfterMemBlock.length) : 0;
  if (applyAiMemBlacklist && aiMemBlockedCount > 0) {
    for (const apItem of perAirport) {
      apItem.aiSafeNodeNames = apItem.aiSafeNodeNames.filter((name) => !isMemAiBlocked(name));
    }
  }
  for (const n of allNodes) {
    if (n.aiRisk || aiBlockedRegex.test(n.rawName) || (applyAiMemBlacklist && isMemAiBlocked(n.name))) {
      aiIsolatedNodes.push(n.name);
    } else {
      aiSafeAll.push(n.name);
    }
  }

  const regionStats = {
    US: buckets.US.length,
    SG: buckets.SG.length,
    JP: buckets.JP.length,
    DE: buckets.DE.length,
    TW: buckets.TW.length,
    KR: buckets.KR.length,
    GB: buckets.GB.length,
    OTHER: buckets.OTHER.length,
    HK: buckets.HK_MO.length,
  };

  // 核心双轨防拥堵稳态构造器：
  // - AI 专属组 (scene === 'ai') 在粘性模式下严格保持 type: fallback + timeout: 2500，死锁单 IP 绝不乱跳防降智；
  // - 日常/地区/视频/下载组即使在默认粘性档位下也采用高容忍度 url-test (tolerance: 150ms, timeout: 2500)，
  //   平时小幅波动稳如粘性不跳线，一旦晚高峰节点假活拥堵飙到 800ms~2500ms 立即自动踢掉换快节点！
  // - 核心主组（日常/AI）保持 lazy: false 断线秒切；其余地区/机场/备用组默认 lazy: true 彻底杜绝 500+ 节点后台测速风暴！
  const isCoreHotGroup = (name) => name === DAILY_FAST_GROUP || name === AI_MASTER_GROUP || name === MEDIA_GROUP || name.includes('AI洁净优选');
  const makeSmartGroup = (groupName, nodeNames, interval = fastInterval, tolerance = toleranceMs, scene = 'daily', maxMembers = 0) => {
    let ordered = [...new Set(sortNodesByStability(nodeNames, nodeMetaMap, scene))];
    if (maxMembers > 0 && ordered.length > maxMembers) ordered = ordered.slice(0, maxMembers);
    const lazyVal = isCoreHotGroup(groupName) ? 'false' : 'true';
    if (scene === 'ai') {
      // 大容差防抖 url-test + Google 官方健康探针（tolerance: 200ms, timeout: 1500ms, lazy: false）：
      // 连 Cloudflare 快但连 Google AI / Antigravity 慢到 4 秒的假快节点会被实时自动踢掉！
      return [
        `  - name: ${JSON.stringify(groupName)}`,
        `    type: url-test`,
        `    url: ${JSON.stringify(AI_GOOGLE_TEST_URL)}`,
        `    interval: ${Math.max(600, interval)}`,
        `    tolerance: ${Math.max(350, tolerance)}`,
        `    timeout: 1500`,
        `    lazy: ${lazyVal}`,
        `    proxies:`,
        ...ordered.map((n) => `      - ${JSON.stringify(n)}`),
      ].join('\n');
    }
    const effInterval = scene === 'media' ? Math.max(600, interval) : Math.max(300, interval);
    const effTolerance = groupName === MEDIA_GROUP ? 60 : groupName === DAILY_FAST_GROUP || groupName === '⚡ 主力极速直测' ? 35
      : scene === 'media' ? Math.max(220, tolerance) : Math.max(180, tolerance);
    const effTimeout = scene === 'media' ? 1800 : 1800;
    return [
      `  - name: ${JSON.stringify(groupName)}`,
      `    type: url-test`,
      `    url: ${JSON.stringify(testUrl)}`,
      `    interval: ${effInterval}`,
      `    tolerance: ${effTolerance}`,
      `    timeout: ${effTimeout}`,
      `    lazy: ${lazyVal}`,
      `    proxies:`,
      ...ordered.map((n) => `      - ${JSON.stringify(n)}`),
    ].join('\n');
  };

  const makeUrlTest = makeSmartGroup;

  const makeFallback = (groupName, groupOrNodeNames, interval = 120) => {
    const deduped = [...new Set(groupOrNodeNames.filter(Boolean))];
    const lazyVal = isCoreHotGroup(groupName) ? 'false' : 'true';
    const fbUrl = (groupName === AI_MASTER_GROUP || groupName.includes('AI') || groupName.startsWith('🔒')) ? AI_GOOGLE_TEST_URL : testUrl;
    return [
      `  - name: ${JSON.stringify(groupName)}`,
      `    type: fallback`,
      `    url: ${JSON.stringify(fbUrl)}`,
      `    interval: ${interval}`,
      `    timeout: 1800`,
      `    lazy: ${lazyVal}`,
      `    proxies:`,
      ...deduped.map((n) => `      - ${JSON.stringify(n)}`),
    ].join('\n');
  };

  const extraGroupsYaml = [];

  // 1. 按用户自选或预设的地区顺延顺序 (regionOrder) 构建各地区测速小组
  const regionLabelMap = {
    US: '🇺🇸 美国测速组',
    SG: '🇸🇬 新加坡测速组',
    JP: '🇯🇵 日本测速组',
    DE: '🇩🇪 德国测速组',
    TW: '🇹🇼 台湾测速组',
    KR: '🇰🇷 韩国测速组',
    GB: '🇬🇧 英国测速组',
    OTHER: '🌐 其他地区测速组',
    HK_MO: '🇭🇰 港澳极速组 (AI已隔离)',
  };

  const userOrderRaw = Array.isArray(routingCfg.regionOrder) && routingCfg.regionOrder.length > 0
    ? routingCfg.regionOrder
    : ['US', 'JP', 'SG', 'DE', 'GB', 'KR', 'TW', 'OTHER'];
  const allCodes = ['US', 'SG', 'JP', 'DE', 'TW', 'KR', 'GB', 'OTHER', 'HK_MO'];
  const normalizedOrder = [
    ...userOrderRaw.map((c) => String(c).trim().toUpperCase()).filter((c) => allCodes.includes(c)),
    ...allCodes,
  ].filter((v, i, a) => a.indexOf(v) === i);

  const activeRegionGroupNames = [];
  const aiRegionChain = [];
  const excludeHighRateGlobal = routingCfg.excludeHighRateNodes !== false;
  for (const code of normalizedOrder) {
    const groupName = regionLabelMap[code];
    const rawList = buckets[code] || [];
    const aiSafeInRegion = code === 'HK_MO' ? [] : rawList.filter((nodeName) => !aiIsolatedNodes.includes(nodeName));
    let displayList = code === 'HK_MO' ? rawList : aiSafeInRegion.length > 0 ? aiSafeInRegion : rawList;
    if (excludeHighRateGlobal && displayList.length > 0) {
      const noHi = displayList.filter((n) => !HIGH_RATE_REGEX.test(n));
      if (noHi.length > 0) displayList = noHi;
    }
    if (displayList.length > 0) {
      const noSlow = displayList.filter((n) => !MEDIA_SLOW_PENALTY_REGEX.test(n));
      if (noSlow.length > 0) displayList = noSlow;
    }
    if (displayList.length > 0) {
      activeRegionGroupNames.push(groupName);
      // 极简视图下每地区智能瘦身封顶 Top 25 最优节点（防 500+ 节点客户端卡顿与测速风暴）
      const cap = clientViewMode === 'region_compact' ? 25 : 0;
      extraGroupsYaml.push(makeUrlTest(groupName, displayList, fastInterval, 30, 'daily', cap));
      if (code !== 'HK_MO' && aiSafeInRegion.length > 0) {
        aiRegionChain.push(groupName);
      }
    }
  }

  // 2. 各原始机场独立分组（始终保留在国家地区组后面！标题直显 P1~P4 优先级、角色标签，流量和到期时间仅显示在面板）
  const airportAllGroupNames = [];
  const primaryAirportAllGroupNames = [];
  const airportGroupByName = new Map();
  const airportAiGroupNames = [];
  const emitAirportAiGroups = clientViewMode === 'detailed' || mode === 'same_airport';
  for (const ap of perAirport) {
    const roleTag = AIRPORT_ROLE_META[ap.role]?.icon || '📅';
    const gAll = `📦 [P${ap.priority}·${roleTag}] ${ap.name}`;
    airportAllGroupNames.push(gAll);
    airportGroupByName.set(ap.name, gAll);
    if (ap.role !== 'backup_never_expire') primaryAirportAllGroupNames.push(gAll);
    const apDailyNodes = excludeHighRateGlobal
      ? (ap.allNodeNames.filter((n) => !HIGH_RATE_REGEX.test(n)).length > 0 ? ap.allNodeNames.filter((n) => !HIGH_RATE_REGEX.test(n)) : ap.allNodeNames)
      : ap.allNodeNames;
    extraGroupsYaml.push(makeUrlTest(gAll, apDailyNodes, fastInterval, 30, 'daily'));

    if (emitAirportAiGroups && ap.aiSafeNodeNames.length > 0) {
      const gAi = `🤖 [P${ap.priority}·${roleTag}] ${ap.name}·AI可用`;
      airportAiGroupNames.push(gAi);
      extraGroupsYaml.push(makeUrlTest(gAi, ap.aiSafeNodeNames, fastInterval, 30, 'ai'));
    }
  }

  // 若存在不限时备用机场，单独生成「🔋 不限时备用兜底池」，平时 0 消耗，仅主力全挂时自动接管
  // 同时单独抽离出「🔋 备用池·AI非港兜底」，确保 AI 通道即使触发备用兜底也绝不掉进香港/锁区节点！
  const BACKUP_AI_POOL_GROUP = '🔋 备用池·AI非港兜底';
  const backupAiSafeNodes = hasBackupSplit
    ? backupNodes.filter((n) => !aiIsolatedNodes.includes(n.name))
    : [];
  if (hasBackupSplit) {
    extraGroupsYaml.push(makeUrlTest(BACKUP_POOL_GROUP, backupNodes.map((n) => n.name), fastInterval, 40, 'daily'));
    if (backupAiSafeNodes.length > 0) {
      extraGroupsYaml.push(makeUrlTest(BACKUP_AI_POOL_GROUP, backupAiSafeNodes.map((n) => n.name), fastInterval, 40, 'ai'));
    }
  }

  // 2.5 解析「⚡ 通用主力出口 + 🎬 流媒体 / 美区电视指定」（支持指定机场 AP:xxx 或具体单节点 NODE:xxx，连不上自动顺延备用！）
  const gpCfg = routingCfg.generalPrimary && typeof routingCfg.generalPrimary === 'object' ? routingCfg.generalPrimary : {};
  const resolvePrimarySpec = (rawSpec) => {
    const raw = String(rawSpec || '').trim();
    if (!raw || raw === 'AUTO' || raw === 'FOLLOW') return null;
    if (/^AP:/i.test(raw)) {
      const apName = raw.slice(3).trim();
      const targetAp = perAirport.find((a) => a.name === apName);
      const hasOtherHealthy = perAirport.some((a) => a.name !== apName && a.role !== 'backup_never_expire' && a.reserveLevel !== 'kill_lock');
      if (targetAp && targetAp.reserveLevel === 'kill_lock' && hasOtherHealthy) return null;
      return apName && airportGroupByName.has(apName) ? airportGroupByName.get(apName) : null;
    }
    if (/^NODE:/i.test(raw)) {
      const nodeName = raw.slice(5).trim();
      const foundNode = allNodes.find((n) => n.name === nodeName);
      if (!foundNode) return null;
      // 若该单节点已被实测离线（deadNodeSet），自动临时让位给健康备选组防卡死（恢复在线后自动回归）
      if (deadNodeSet.has(nodeName)) return null;
      // 若该单节点所属机场已触发斩杀线锁定，且存在其他健康主力机场，则自动临时让位保底！
      const ownerAp = perAirport.find((a) => a.name === foundNode.airportTag);
      const hasOtherHealthy = perAirport.some((a) => a.name !== foundNode.airportTag && a.role !== 'backup_never_expire' && a.reserveLevel !== 'kill_lock');
      if (ownerAp && ownerAp.reserveLevel === 'kill_lock' && hasOtherHealthy) return null;
      return nodeName;
    }
    return null;
  };
  const resolvedGeneralPrimary = resolvePrimarySpec(gpCfg.target);
  const gpIncludeAi = Boolean(gpCfg.includeAi);
  const gpMediaRaw = String(gpCfg.mediaTarget || 'FOLLOW').trim();
  const gpUsMediaRaw = String(gpCfg.usMediaTarget || 'FOLLOW').trim();
  const gpYoutubeRaw = String(gpCfg.youtubeTarget || 'AUTO').trim();

  // 3. 按三类自动更换策略构建「⚡ 日常极速优选」与「🤖 AI专属解锁」
  let dailyFastYaml = '';
  if (resolvedGeneralPrimary) {
    // 用户显式指定了通用主力（如千兆无限流量机场或某条具体单节点）：排第 1 位死锁主力，超时断线自动顺延其他主力机场 -> 🔋不限时备用！
    const fallbackChain = [
      resolvedGeneralPrimary,
      ...primaryAirportAllGroupNames.filter((g) => g !== resolvedGeneralPrimary),
      ...(hasBackupSplit ? [BACKUP_POOL_GROUP] : []),
    ];
    dailyFastYaml = makeFallback(DAILY_FAST_GROUP, fallbackChain, fastInterval);
  } else if (mode === 'same_airport' && airportAllGroupNames.length > 1) {
    // 同代理(同机场)优先：主力按 P1→P4 顺延，不限时备用自动排在最后兜底
    const chain = hasBackupSplit
      ? [...primaryAirportAllGroupNames, BACKUP_POOL_GROUP]
      : airportAllGroupNames;
    dailyFastYaml = makeFallback(DAILY_FAST_GROUP, chain, fastInterval);
  } else if (mode === 'same_region' && activeRegionGroupNames.length > 1) {
    // 1 层平铺直测极速叶子节点（彻底消灭 3 层嵌套 Fallback->URLTest->URLTest 导致误判超时跌入备用池的 Bug！）
    // 自动避开「🔋不限时备用」、「💰贵价省流」机场与高倍率节点，挑出 Top 35 最快亚太/主力叶子节点 1 层直测；不限时备用锁在外层兜底 0 消耗
    const asiaFastSet = new Set(['HK_MO', 'JP', 'SG', 'TW', 'KR']);
    const excludeHighRate = routingCfg.excludeHighRateNodes !== false;
    const baseFlatPool = (primaryNodes.length > 0 ? primaryNodes : allNodes).filter((n) => !nodeMetaMap.get(n.name)?.costProtect);
    const nonHighRateFlat = excludeHighRate ? baseFlatPool.filter((n) => !HIGH_RATE_REGEX.test(n.rawName)) : baseFlatPool;
    const flatPoolObjs = nonHighRateFlat.length > 0 ? nonHighRateFlat : baseFlatPool;
    const flatPoolUse = flatPoolObjs.length > 0 ? flatPoolObjs : (primaryNodes.length > 0 ? primaryNodes : allNodes);
    const flatLeafNames = [...ordinaryPool(flatPoolUse)]
      .sort((a, b) => {
        const ra = asiaFastSet.has(classifyNodeRegion(a.rawName)) ? 18 : 0;
        const rb = asiaFastSet.has(classifyNodeRegion(b.rawName)) ? 18 : 0;
        const sa = computeNodeStabilityScore(a.name) + computeSceneRoleBonus(nodeMetaMap.get(a.name), 'daily') + ra;
        const sb = computeNodeStabilityScore(b.name) + computeSceneRoleBonus(nodeMetaMap.get(b.name), 'daily') + rb;
        return sb - sa;
      })
      .map((n) => n.name)
      .slice(0, 35);
    if (hasBackupSplit) {
      const flatRaceGroup = '⚡ 主力极速直测';
      extraGroupsYaml.push([
        `  - name: ${JSON.stringify(flatRaceGroup)}`,
        `    type: url-test`,
        `    url: ${JSON.stringify(testUrl)}`,
        `    interval: ${Math.max(fastInterval, 300)}`,
        `    tolerance: 35`,
        `    timeout: 2000`,
        `    lazy: false`,
        `    proxies:`,
        ...flatLeafNames.map((n) => `      - ${JSON.stringify(n)}`),
      ].join('\n'));
      dailyFastYaml = makeFallback(DAILY_FAST_GROUP, [flatRaceGroup, BACKUP_POOL_GROUP], fastInterval);
    } else {
      dailyFastYaml = [
        `  - name: ${JSON.stringify(DAILY_FAST_GROUP)}`,
        `    type: url-test`,
        `    url: ${JSON.stringify(testUrl)}`,
        `    interval: ${Math.max(fastInterval, 300)}`,
        `    tolerance: 35`,
        `    timeout: 2000`,
        `    lazy: false`,
        `    proxies:`,
        ...flatLeafNames.map((n) => `      - ${JSON.stringify(n)}`),
      ].join('\n');
    }
  } else {
    // 全池最优：主力池优先，不限时备用排最末兜底
    if (hasBackupSplit && !isStickyFallback) {
      const primaryFastName = '⚡ 主力池极速测速';
      extraGroupsYaml.push(makeUrlTest(primaryFastName, ordinaryPool(primaryNodes).map((n) => n.name), fastInterval, 25, 'daily'));
      dailyFastYaml = makeFallback(DAILY_FAST_GROUP, [primaryFastName, BACKUP_POOL_GROUP], fastInterval);
    } else {
      dailyFastYaml = makeUrlTest(
        DAILY_FAST_GROUP,
        ordinaryPool(allNodes).map((n) => n.name),
        fastInterval,
        25,
        'daily'
      );
    }
  }

  let aiMasterYaml = '';
  const explicitAiPrefAirports = Array.isArray(routingCfg.aiPreferredAirports)
    ? routingCfg.aiPreferredAirports.filter(Boolean)
    : [];
  const resIncludeAi = routingCfg.residentialRouting?.includeAi !== false;
  const roleAiVipAirports = perAirport
    .filter((ap) => {
      const rs = ap.roles || [ap.role];
      const isRes = rs.includes('residential_ai_only') || rs.includes('residential_all');
      return rs.includes('ai_vip') || (isRes && resIncludeAi);
    })
    .map((ap) => ap.name);
  const aiPrefAirports = [...new Set([...explicitAiPrefAirports, ...roleAiVipAirports])];
  const aiPureFastGroupName = '⚡ AI非港全节点最低延迟';
  if (clientViewMode === 'detailed' && aiSafeAll.length > 0) {
    extraGroupsYaml.unshift(makeUrlTest(aiPureFastGroupName, aiSafeAll, fastInterval, 25, 'ai'));
  }

  // 4.5 ⚡ AI 洁净极速直测（全池非港 AI 洁净 Top 25 节点 1 层大容差防抖直测：就算用户把主选切在 AI 组看网页/视频也绝不卡在 3000ms 僵尸节点！）
  const AI_FAST_DIRECT_GROUP = '⚡ AI洁净极速直测';
  const aiFastCandidatesRaw = (aiPrefAirports.length > 0
    ? allNodes.filter((n) => aiPrefAirports.includes(n.airportTag))
    : activePoolNodes
  )
    .filter((n) => !useAiIsolation || !aiIsolatedNodes.includes(n.name))
    .filter((n) => routingCfg.excludeHighRateNodes === false || !HIGH_RATE_REGEX.test(n.rawName));
  const aiFastCandidates = aiFastCandidatesRaw.length > 0
    ? aiFastCandidatesRaw
    : activePoolNodes.filter((n) => !useAiIsolation || !aiIsolatedNodes.includes(n.name));
  const fastOrdered = sortNodesByStability(aiFastCandidates.filter(n => !n.aiRisk).map(n => n.name), nodeMetaMap, 'ai');
  const fastBlocked = new Set([...(routingCfg.purityRouting?.blockedPurityNodes || []), ...deadNodeSet]);
  const aiFastLeafNames = (routingCfg.purityRouting?.enabled
    ? preferMeasured(fastOrdered, routingCfg._nodePurityMap || {}, fastBlocked, PURITY_THRESHOLDS.T2_MIN)
    : fastOrdered).slice(0, 25);
  if (aiFastLeafNames.length > 0) {
    extraGroupsYaml.push([
      `  - name: ${JSON.stringify(AI_FAST_DIRECT_GROUP)}`,
      `    type: url-test`,
      `    url: ${JSON.stringify(AI_GOOGLE_TEST_URL)}`,
      `    interval: 600`,
      `    tolerance: 350`,
      `    timeout: 2500`,
      `    lazy: false`,
      `    proxies:`,
      ...aiFastLeafNames.map((n) => `      - ${JSON.stringify(n)}`),
    ].join('\n'));
  }

  if (aiPrefAirports.length > 0) {
    // 用户指定了 AI 专属优质机场（或标记为 💎 AI专享角色，自动踢出脏 IP，专治 Antigravity / Claude / Cursor 反复 Retry！）
    // 严格隔离锁区：若指定机场里只有香港等锁区节点（过滤后为空），绝不把香港节点塞回 AI 池，而是自动回退到其他机场的非港 AI 可用节点！
    let aiPreferredObjs = allNodes
      .filter((n) => aiPrefAirports.includes(n.airportTag))
      .filter((n) => !useAiIsolation || !aiIsolatedNodes.includes(n.name));
    if (aiPreferredObjs.length === 0 && useAiIsolation) {
      aiPreferredObjs = activePoolNodes.filter((n) => !aiIsolatedNodes.includes(n.name));
      if (aiPreferredObjs.length === 0) {
        aiPreferredObjs = allNodes.filter((n) => !aiIsolatedNodes.includes(n.name));
      }
    }
    if (aiPreferredObjs.length === 0) {
      aiPreferredObjs = allNodes.filter((n) => aiPrefAirports.includes(n.airportTag));
    }
    aiPreferredObjs = aiPreferredObjs.filter(n=>!n.aiRisk);
    if (clientViewMode === 'region_compact' && aiPreferredObjs.length > 0) {
      // 极简地区视图：顶部内置 ⚡ AI洁净极速直测（自动选最快 1x 非港节点），下方仅保留含 1x 节点的国家 AI 分组兜底（纯 10x 高倍率地区组绝不自动混入烧流！）
      const aiCompactGroups = aiFastLeafNames.length > 0 ? [AI_FAST_DIRECT_GROUP] : [];
      const normalAiRegionLabels = [];
      const highRateOnlyAiRegionLabels = [];
      for (const code of normalizedOrder) {
        if (useAiIsolation && code === 'HK_MO') continue;
        const rawMatched = aiPreferredObjs.filter((n) => classifyNodeRegion(n.rawName) === code).map((n) => n.name);
        if (rawMatched.length === 0) continue;
        const noHi = rawMatched.filter((n) => !HIGH_RATE_REGEX.test(n));
        const isPureHighRateRegion = noHi.length === 0;
        const matched = excludeHighRateGlobal && noHi.length > 0 ? noHi : rawMatched;
        const cleanLabel = regionLabelMap[code].replace('测速组', 'AI洁净优选');
        if (excludeHighRateGlobal && isPureHighRateRegion) {
          highRateOnlyAiRegionLabels.push({ cleanLabel, matched });
        } else {
          normalAiRegionLabels.push(cleanLabel);
          extraGroupsYaml.push(makeUrlTest(cleanLabel, matched, Math.max(fastInterval, 600), 350, 'ai'));
        }
      }
      if (normalAiRegionLabels.length > 0) {
        aiCompactGroups.push(...normalAiRegionLabels);
      } else {
        // 仅当所有地区全为高倍率节点时才兜底保留，绝不断网
        for (const item of highRateOnlyAiRegionLabels) {
          aiCompactGroups.push(item.cleanLabel);
          extraGroupsYaml.push(makeUrlTest(item.cleanLabel, item.matched, Math.max(fastInterval, 600), 350, 'ai'));
        }
      }
      if (backupAiSafeNodes.length > 0) aiCompactGroups.push(BACKUP_AI_POOL_GROUP);
      aiMasterYaml =
        aiCompactGroups.length > 0
          ? makeFallback(AI_MASTER_GROUP, aiCompactGroups, Math.max(fastInterval, 600))
          : makeUrlTest(AI_MASTER_GROUP, aiPreferredObjs.map((n) => n.name), Math.max(fastInterval, 600), 350, 'ai');
    } else {
      const noHiPref = excludeHighRateGlobal ? aiPreferredObjs.filter((n) => !HIGH_RATE_REGEX.test(n.rawName)) : aiPreferredObjs;
      const aiPreferredPool = (noHiPref.length > 0 ? noHiPref : aiPreferredObjs).map((n) => n.name);
      aiMasterYaml = makeUrlTest(AI_MASTER_GROUP, aiPreferredPool.length > 0 ? aiPreferredPool : (aiSafeAll.length > 0 ? aiSafeAll : allNodes.map((n) => n.name)), Math.max(fastInterval, 600), 350, 'ai');
    }
  } else if (!useAiIsolation) {
    const chain = hasBackupSplit ? [...activeRegionGroupNames, BACKUP_POOL_GROUP] : activeRegionGroupNames;
    aiMasterYaml =
      clientViewMode === 'region_compact' && activeRegionGroupNames.length > 0
        ? makeFallback(AI_MASTER_GROUP, chain, fastInterval)
        : makeUrlTest(AI_MASTER_GROUP, activePoolNodes.map((n) => n.name), fastInterval, 200, 'ai');
  } else if (mode === 'same_airport' && airportAiGroupNames.length > 0) {
    const chain = [...(aiFastLeafNames.length > 0 ? [AI_FAST_DIRECT_GROUP] : []), ...airportAiGroupNames];
    if (backupAiSafeNodes.length > 0) chain.push(BACKUP_AI_POOL_GROUP);
    aiMasterYaml = makeFallback(AI_MASTER_GROUP, chain, fastInterval);
  } else if (mode === 'global_fastest' && aiSafeAll.length > 0 && clientViewMode === 'detailed') {
    aiMasterYaml = makeUrlTest(AI_MASTER_GROUP, aiSafeAll, fastInterval, 200, 'ai');
  } else if (aiRegionChain.length > 0) {
    // 极简地区视图 / 同地区优先：顶部优先 ⚡ AI洁净极速直测，顺延 美国/新加坡/日本/德国 等非港分组！
    const chain = [...(aiFastLeafNames.length > 0 ? [AI_FAST_DIRECT_GROUP] : []), ...aiRegionChain];
    if (backupAiSafeNodes.length > 0) chain.push(BACKUP_AI_POOL_GROUP);
    aiMasterYaml = makeFallback(AI_MASTER_GROUP, chain, fastInterval);
  } else {
    const safeFallback = aiSafeAll.length > 0 ? aiSafeAll : activePoolNodes.map((n) => n.name);
    aiMasterYaml = makeUrlTest(AI_MASTER_GROUP, safeFallback, fastInterval, 200, 'ai');
  }

  // 若用户指定了「AI 专属单节点 / 某机场+地区」，或通过「🩺 AI 防降智体检」置顶了最优洁净节点，将其插入 AI 专属解锁组最前
  const pinAllNodeSet = new Set(allNodes.map((n) => n.name));
  const resolvePinSpecNodes = (pinSpec) => {
    const raw = String(pinSpec || '').trim();
    if (!raw) return [];
    if (raw.startsWith('AP_REGION:')) {
      const rest = raw.slice('AP_REGION:'.length);
      const sep = rest.lastIndexOf('::');
      if (sep <= 0) return [];
      const apTag = rest.slice(0, sep);
      const rCode = rest.slice(sep + 2);
      const matched = allNodes
        .filter((n) => n.airportTag === apTag && classifyNodeRegion(n.rawName) === rCode)
        .map((n) => n.name);
      return sortNodesByStability(matched, nodeMetaMap, 'ai').slice(0, 12);
    }
    if (raw.startsWith('AP_ALL:')) {
      const apTag = raw.slice('AP_ALL:'.length);
      const matched = allNodes.filter((n) => n.airportTag === apTag).map((n) => n.name);
      return sortNodesByStability(matched, nodeMetaMap, 'ai').slice(0, 14);
    }
    return pinAllNodeSet.has(raw) ? [raw] : [];
  };
  const explicitAiPinSpec =
    routingCfg.purityRouting?.categories?.ai === 'PIN'
      ? String(routingCfg.purityRouting?.categoryPins?.ai || '').trim()
      : '';
  const explicitAiPinNodes = explicitAiPinSpec ? resolvePinSpecNodes(explicitAiPinSpec).filter(name=>!allNodes.some(n=>n.name===name && n.aiRisk)) : [];

  // 🛡️ 严格联动：若用户已指定家宽/AI专享机场，旧的普通机场置顶节点绝不越权抢占！
  const pinnedAiNodes = Array.isArray(routingCfg.pinnedAiNodes)
    ? routingCfg.pinnedAiNodes.filter((name) => {
        const nodeObj = allNodes.find((n) => n.name === name);
        if (!nodeObj || nodeObj.aiRisk) return false;
        if (aiPrefAirports.length > 0 && !aiPrefAirports.includes(nodeObj.airportTag)) return false;
        return true;
      })
    : [];
  const topAiEntries = [...new Set([...explicitAiPinNodes, ...pinnedAiNodes])];
  if (explicitAiPinNodes.length === 0 && gpIncludeAi && resolvedGeneralPrimary && !topAiEntries.includes(resolvedGeneralPrimary)) {
    const gpNodeObj = allNodes.find((n) => n.name === resolvedGeneralPrimary);
    if (aiPrefAirports.length === 0 || (gpNodeObj && aiPrefAirports.includes(gpNodeObj.airportTag))) {
      topAiEntries.push(resolvedGeneralPrimary);
    }
  }
  if (topAiEntries.length > 0 && aiMasterYaml) {
    // 若用户显式强制指定了 AI 具体节点/家宽地区，则 AI 主组切换为严格 fallback 锁定首项，保证全套 AI 关联域 100% 同出口零分裂
    if (explicitAiPinNodes.length > 0) {
      aiMasterYaml = aiMasterYaml
        .replace(/    type: url-test\n/, '    type: fallback\n')
        .replace(/    tolerance: \d+\n/, '');
    }
    // 严格去重注入：先移除下方已存在的同名项再置顶，彻底杜绝重复节点导致客户端拒绝加载 YAML！
    const existingLines = aiMasterYaml.split('\n');
    const pinSet = new Set(topAiEntries.map((n) => `      - ${JSON.stringify(n)}`));
    const filteredLines = existingLines.filter((l) => !pinSet.has(l));
    const pinnedLines = topAiEntries.map((n) => `      - ${JSON.stringify(n)}`);
    aiMasterYaml = filteredLines.join('\n').replace(
      '    proxies:\n',
      `    proxies:\n${pinnedLines.join('\n')}\n`
    );
  }

  // 🏠 家庭宽带专享独立策略组（默认装入标为 🏠 家庭宽带 的机场节点；若开启「跨订阅自动收录实测真家宽并剔除伪家宽」，则按单节点四源验真精准收录全池 1x 真家宽并自动踢出伪家宽，断线无缝兜底 AI_MASTER_GROUP）
  const RESIDENTIAL_GROUP = '🏠 家庭宽带专享';
  const purityCfgEarly = routingCfg.purityRouting || {};
  const purityMapEarly = routingCfg._nodePurityMap && typeof routingCfg._nodePurityMap === 'object' ? routingCfg._nodePurityMap : {};
  const purityBlockedEarly = new Set(Array.isArray(purityCfgEarly.blockedPurityNodes) ? purityCfgEarly.blockedPurityNodes : []);
  const autoSyncVerifiedRes = Boolean(purityCfgEarly.autoSyncVerifiedResidential);
  const resApNames = perAirport
    .filter((ap) => {
      const rs = ap.roles || [ap.role];
      return rs.includes('residential_ai_only') || rs.includes('residential_all');
    })
    .map((ap) => ap.name);
  const resRoleNodesRaw = allNodes
    .filter((n) => !n.aiRisk && resApNames.includes(n.airportTag))
    .filter((n) => !useAiIsolation || !aiIsolatedNodes.includes(n.name));
  // 跨订阅单节点提纯：只收录实测 verified_residential 且 1x 正常倍率（避开高倍率偷烧流量），绝不拉入同机场普通机房节点
  const harvestedVerifiedResNodes = autoSyncVerifiedRes
    ? allNodes.filter((n) => {
        if (n.aiRisk || purityBlockedEarly.has(n.name)) return false;
        if (useAiIsolation && aiIsolatedNodes.includes(n.name)) return false;
        if (excludeHighRateGlobal && HIGH_RATE_REGEX.test(n.rawName)) return false;
        const rec = purityMapEarly[n.name];
        return Boolean(rec && (rec.residentialVerdict === 'verified_residential' || rec.isResidentialVerified) && !rec.isFakeResidential && !rec.isBlockedCountry);
      })
    : [];
  const mergedResMap = new Map();
  for (const n of resRoleNodesRaw) {
    if (autoSyncVerifiedRes) {
      const rec = purityMapEarly[n.name];
      if (rec && (rec.residentialVerdict === 'fake_residential' || rec.isFakeResidential)) continue;
      if (purityBlockedEarly.has(n.name)) continue;
    }
    mergedResMap.set(n.name, n);
  }
  for (const n of harvestedVerifiedResNodes) {
    if (!mergedResMap.has(n.name)) mergedResMap.set(n.name, n);
  }
  // 防掏空熔断兜底：若自动剔除伪家宽后结果为空，安全回退保留原家宽节点列表，绝不断网或产生悬空引用
  const resSafeNodesRaw = mergedResMap.size > 0 ? [...mergedResMap.values()] : resRoleNodesRaw;
  const resNoHiNodes = excludeHighRateGlobal
    ? resSafeNodesRaw.filter((n) => !HIGH_RATE_REGEX.test(n.rawName))
    : resSafeNodesRaw;
  const resSafeNodes = resNoHiNodes.length > 0 ? resNoHiNodes : resSafeNodesRaw;
  const resLeafNames = sortNodesByStability(
    (resSafeNodes.length > 0 ? resSafeNodes : allNodes.filter((n) => !n.aiRisk && resApNames.includes(n.airportTag))).map((n) => n.name),
    nodeMetaMap,
    'ai'
  );
  const hasResidentialGroup = resLeafNames.length > 0;
  if (hasResidentialGroup) {
    // 🏠 家庭宽带专享：自动剔除 10x/5x/3x 高倍率，采用大容差防抖 url-test (tolerance: 350ms, interval: 600s) 自动匹配最快 1x 住宅节点（平时粘性不跳 IP，慢或断线才自动切）
    extraGroupsYaml.push([
      `  - name: ${JSON.stringify(RESIDENTIAL_GROUP)}`,
      `    type: url-test`,
      `    url: ${JSON.stringify(AI_GOOGLE_TEST_URL)}`,
      `    interval: 600`,
      `    tolerance: 350`,
      `    timeout: 2500`,
      `    lazy: false`,
      `    proxies:`,
      ...resLeafNames.map((n) => `      - ${JSON.stringify(n)}`),
      `      - ${JSON.stringify(AI_MASTER_GROUP)}`,
    ].join('\n'));
  }

  // 🏠 家庭宽带精准分流规则（6 大类按需勾选：海外支付 / 跨境电商 / 账号注册与交易所 / 具体单个社媒流媒体运营平台 / 自定义网站）
  const RES_PLATFORM_DOMAINS = {
    tiktok: ['tiktok.com', 'tiktokv.com', 'tiktokv.us', 'tiktokv.eu', 'tiktokw.com', 'tiktokw.us', 'tiktokw.eu', 'tiktokcdn.com', 'tiktokcdn-us.com', 'tiktokcdn-eu.com', 'byteoversea.com', 'byteoversea.net', 'byteintl.com', 'ttwstatic.com', 'musical.ly', 'tik-tokapi.com'],
    youtube: ['youtube.com', 'youtu.be', 'googlevideo.com', 'ytimg.com', 'youtubei.googleapis.com', 'studio.youtube.com', 'yt3.ggpht.com', 'yt4.ggpht.com'],
    instagram: ['instagram.com', 'cdninstagram.com', 'ig.me'],
    x: ['x.com', 'twitter.com', 'twimg.com', 't.co'],
    facebook: ['facebook.com', 'fbcdn.net', 'fb.com', 'messenger.com'],
    reddit: ['reddit.com', 'redd.it', 'redditstatic.com', 'redditmedia.com'],
    linkedin: ['linkedin.com', 'licdn.com'],
    threads: ['threads.net', 'threads.com'],
    pinterest: ['pinterest.com', 'pinimg.com'],
    discord: ['discord.com', 'discord.gg', 'discordapp.com', 'discordapp.net'],
    netflix: ['netflix.com', 'netflix.net', 'nflxvideo.net', 'nflximg.net', 'nflxso.net'],
    disney: ['disneyplus.com', 'disney-plus.net', 'bamgrid.com', 'dssott.com', 'disneystreaming.com'],
    hbomax: ['max.com', 'hbomax.com', 'hbo.com', 'warnermediacdn.com'],
    hulu: ['hulu.com', 'huluim.com', 'hulustream.com'],
    spotify: ['spotify.com', 'scdn.co', 'spotifycdn.com'],
    twitch: ['twitch.tv', 'ttvnw.net', 'jtvnw.net'],
    primevideo: ['primevideo.com', 'aiv-cdn.net', 'aiv-delivery.net'],
    appletv: ['tv.apple.com'],
  };
  const RES_PAYMENT_DOMAINS = [
    'paypal.com', 'paypalobjects.com', 'stripe.com', 'stripe.network',
    'wise.com', 'transferwise.com', 'revolut.com', 'payoneer.com',
    'worldfirst.com', 'airwallex.com', 'mercury.com', 'braintreegateway.com',
    'adyen.com', 'paddle.com', 'lemonsqueezy.com', 'cash.app', 'venmo.com',
    'skrill.com', 'brex.com',
  ];
  const RES_ECOMMERCE_DOMAINS = [
    'sellercentral.amazon.com', 'amazon.com', 'shopify.com', 'myshopify.com',
    'ebay.com', 'etsy.com', 'business.facebook.com', 'adsmanager.facebook.com',
    'ads.google.com', 'tiktokshop.com', 'seller-us.tiktok.com',
    'temu.com', 'shein.com', 'walmart.com', 'aliexpress.com', 'shopee.com', 'lazada.com', 'rakuten.co.jp',
  ];
  const RES_ACCOUNTS_DOMAINS = [
    'appleid.apple.com', 'idmsa.apple.com', 'icloud.com',
    'challenges.cloudflare.com', 'turnstile.cloudflare.com',
    'proton.me', 'protonmail.com', 'tuta.com', 'tutanota.com',
    'binance.com', 'okx.com', 'coinbase.com', 'bybit.com', 'bitget.com', 'kraken.com', 'gate.io',
  ];
  const resCfg = routingCfg.residentialRouting || {};
  const chainOut = compileChainResidentialYaml(routingCfg.chainResidential, {
    allNodes,
    testUrl,
    AI_GOOGLE_TEST_URL,
    AI_MASTER_GROUP,
    DAILY_FAST_GROUP,
    RES_PAYMENT_DOMAINS,
    RES_ECOMMERCE_DOMAINS,
    RES_ACCOUNTS_DOMAINS,
    RES_PLATFORM_DOMAINS,
  });
  if (chainOut.active) {
    extraGroupsYaml.push(...chainOut.extraGroupBlocks);
    chainOut.chainProxyNames.forEach((cn) => pinAllNodeSet.add(cn));
    if (chainOut.aiPrependNames.length > 0 && aiMasterYaml) {
      aiMasterYaml = aiMasterYaml
        .replace(/    type: url-test\n/, '    type: fallback\n')
        .replace(/    tolerance: \d+\n/, '');
      const existingLines = aiMasterYaml.split('\n');
      const pinSet = new Set(chainOut.aiPrependNames.map((n) => `      - ${JSON.stringify(n)}`));
      const filteredLines = existingLines.filter((l) => !pinSet.has(l));
      const pinnedLines = chainOut.aiPrependNames.map((n) => `      - ${JSON.stringify(n)}`);
      aiMasterYaml = filteredLines.join('\n').replace(
        '    proxies:\n',
        `    proxies:\n${pinnedLines.join('\n')}\n`
      );
    }
  }
  const residentialRuleLines = [];
  if (hasResidentialGroup) {
    const resTarget = RESIDENTIAL_GROUP;
    const seenResDom = new Set();
    const addResDom = (d) => {
      const clean = String(d || '').trim().toLowerCase()
        .replace(/^https?:\/\//, '')
        .replace(/[\/?#].*$/, '')
        .replace(/:\d+$/, '')
        .replace(/^\.+|\.+$/g, '');
      if (!clean || clean.includes('*') || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(clean) || seenResDom.has(clean)) return;
      seenResDom.add(clean);
      residentialRuleLines.push(`  - DOMAIN-SUFFIX,${clean},${resTarget}`);
    };
    if (resCfg.payment) RES_PAYMENT_DOMAINS.forEach(addResDom);
    if (resCfg.ecommerce) RES_ECOMMERCE_DOMAINS.forEach(addResDom);
    if (resCfg.accounts) RES_ACCOUNTS_DOMAINS.forEach(addResDom);
    if (Array.isArray(resCfg.platforms)) {
      for (const pk of resCfg.platforms) {
        const list = RES_PLATFORM_DOMAINS[pk];
        if (list) list.forEach(addResDom);
      }
    }
    if (resCfg.customDomains) {
      String(resCfg.customDomains).split(/[\n,，;；\s]+/).forEach(addResDom);
    }
  }

  // 节点纯净度智能分级池（T1 极净防风控池 >=80分 / T2 洁净解锁池 60-79分；低纯净大流量机场保留在 T3 高速池照跑视频与下载）
  if (useAiIsolation && !aiSafeAll.length && allNodes.some(n => n.aiRisk)) {
    aiMasterYaml = makeFallback(AI_MASTER_GROUP,['REJECT'],600);
  }
  const PURITY_T1_GROUP = 'T1-极净防风控池';
  const PURITY_T2_GROUP = 'T2-洁净解锁池';
  const purityCfg = routingCfg.purityRouting || {};
  const purityEnabled = Boolean(purityCfg.enabled);
  const purityMap = routingCfg._nodePurityMap && typeof routingCfg._nodePurityMap === 'object' ? routingCfg._nodePurityMap : {};
  const purityBlockedSet = new Set(Array.isArray(purityCfg.blockedPurityNodes) ? purityCfg.blockedPurityNodes : []);
  const purityPinnedT1 = Array.isArray(purityCfg.pinnedT1Nodes)
    ? purityCfg.pinnedT1Nodes.filter((n) => allNodes.some((x) => x.name === n && !x.aiRisk) && !purityBlockedSet.has(n))
    : [];
  const purityRuleLines = [];

  let t1Members = [];
  let t2Members = [];
  if (purityEnabled) {
    const safeForPurityAll = allNodes.filter((n) => !n.aiRisk && !purityBlockedSet.has(n.name) && (!useAiIsolation || !aiIsolatedNodes.includes(n.name)));
    const safeForPurityNoHi = excludeHighRateGlobal
      ? safeForPurityAll.filter((n) => !HIGH_RATE_REGEX.test(n.rawName) && !MEDIA_SLOW_PENALTY_REGEX.test(n.rawName))
      : safeForPurityAll;
    const safeForPurity = safeForPurityNoHi.length > 0 ? safeForPurityNoHi : safeForPurityAll;
    const scoreForT1 = (n) => {
      const rec = purityMap[n.name];
      const isResAp = resApNames.includes(n.airportTag);
      const basePurity = rec ? Number(rec.score || 0) : (isResAp ? 86 : 55);
      const stab = computeNodeStabilityScore(n.name);
      const ipv6Pen = /\bipv6\b/i.test(n.rawName) ? -45 : 0;
      const hiPen = HIGH_RATE_REGEX.test(n.rawName) ? -80 : 0;
      return basePurity * 0.7 + Math.min(100, Math.max(0, stab)) * 0.3 + (isResAp ? 10 : 0) + ipv6Pen + hiPen;
    };
    const scoreForT2 = (n) => {
      const rec = purityMap[n.name];
      const basePurity = rec ? Number(rec.score || 0) : (resApNames.includes(n.airportTag) ? 80 : 62);
      const meta = nodeMetaMap.get(n.name);
      const bwBonus = meta && meta.measuredMbps > 0 ? Math.min(40, meta.measuredMbps * 0.6) : 15;
      const stab = computeNodeStabilityScore(n.name);
      const ipv6Pen = /\bipv6\b/i.test(n.rawName) ? -45 : 0;
      const hiPen = HIGH_RATE_REGEX.test(n.rawName) ? -80 : 0;
      return basePurity * 0.45 + (Math.min(100, Math.max(0, stab)) + bwBonus) * 0.55 + ipv6Pen + hiPen;
    };

    // 尊重用户显式圈定的 AI/家宽专属订阅白名单：未开启「跨订阅自动收录真家宽」时，T1-极净防风控池严格只在已选 AI/家宽订阅内部按纯净度择优排序，绝不私自混入未选中的其他订阅！
    const t1AllowedApSet = new Set([...aiPrefAirports, ...resApNames]);
    const strictAiScopeForT1 = t1AllowedApSet.size > 0 && !autoSyncVerifiedRes;
    const t1PoolCandidates = strictAiScopeForT1
      ? safeForPurity.filter((n) => t1AllowedApSet.has(n.airportTag))
      : safeForPurity;
    const t1Pool = t1PoolCandidates.filter(n => !deadNodeSet.has(n.name)
      && lineKind(purityMap[n.name]) !== '疑似伪家宽' && !purityMap[n.name]?.isBlockedCountry);

    const t1Qualified = t1Pool
      .filter((n) => {
        const rec = purityMap[n.name];
        if (rec) {
          if (rec.residentialVerdict === 'fake_residential' || rec.isFakeResidential) return false;
          return Number(rec.score || 0) >= PURITY_THRESHOLDS.T1_MIN && !rec.isBlockedCountry;
        }
        return resApNames.includes(n.airportTag);
      })
      .sort((a, b) => scoreForT1(b) - scoreForT1(a))
      .map((n) => n.name);

    const t2Candidates = safeForPurity.filter(n => !deadNodeSet.has(n.name)
      && !nodeMetaMap.get(n.name)?.costProtect && !n.airportRoles?.includes('residential_ai_only')
      && !purityMap[n.name]?.isBlockedCountry && lineKind(purityMap[n.name]) !== '疑似伪家宽');
    const t2Qualified = t2Candidates
      .filter((n) => {
        const rec = purityMap[n.name];
        if (rec) return Number(rec.score || 0) >= PURITY_THRESHOLDS.T2_MIN && !rec.isBlockedCountry;
        return true;
      })
      .sort((a, b) => scoreForT2(b) - scoreForT2(a))
      .map((n) => n.name);

    // 三级熔断兜底：若实测 T1 为空，先在用户圈定的 AI/家宽池内取 Top 3 补位；末尾优先挂 AI_MASTER_GROUP，strictAiScopeForT1 模式下绝不落入含未选订阅的 T2 池！
    const t1FallbackTop = [...t1Pool].sort((a, b) => scoreForT1(b) - scoreForT1(a)).slice(0, 3).map((n) => n.name);
    t1Members = [...new Set([...purityPinnedT1, ...(t1Qualified.length > 0 ? t1Qualified : t1FallbackTop)])].slice(0, 18);
    // 优先已知机房。只有无已知机房时才考虑未知线路，家宽最后兜底。
    const dc = t2Qualified.filter(n => lineKind(purityMap[n]) === '机房');
    const other = t2Qualified.filter(n => lineKind(purityMap[n]) !== '已验家宽');
    t2Members = [...new Set(dc.length ? dc : other.length ? other : t2Qualified)].slice(0, 24);

    if (t1Members.length > 0) {
      extraGroupsYaml.push([
        `  - name: ${JSON.stringify(PURITY_T1_GROUP)}`,
        `    type: fallback`,
        `    url: ${JSON.stringify(AI_GOOGLE_TEST_URL)}`,
        `    interval: 600`,
        `    timeout: 1800`,
        `    proxies:`,
        ...t1Members.map((n) => `      - ${JSON.stringify(n)}`),
        `      - ${JSON.stringify(AI_MASTER_GROUP)}`,
        ...(!strictAiScopeForT1 && t2Members.length > 0 ? [`      - ${JSON.stringify(PURITY_T2_GROUP)}`] : []),
      ].join('\n'));
    }
    if (t2Members.length > 0) {
      extraGroupsYaml.push([
        `  - name: ${JSON.stringify(PURITY_T2_GROUP)}`,
        `    type: fallback`,
        `    url: ${JSON.stringify(testUrl)}`,
        `    interval: 600`,
        `    timeout: 1800`,
        `    proxies:`,
        ...t2Members.map((n) => `      - ${JSON.stringify(n)}`),
        `      - ${JSON.stringify(DAILY_FAST_GROUP)}`,
      ].join('\n'));
    }
  }

  // 独立直通的「指定具体节点 / 指定机场+地区」与纯净度分级规则（即使未开 T1/T2/T3 分级，PIN 规则也 100% 独立生效，破节点同样放行！）
  const PIN_REGION_CN = { US: '美国', JP: '日本', SG: '新加坡', TW: '台湾', HK_MO: '港澳', GB: '英国', DE: '德国', KR: '韩国', OTHER: '其他' };
  const pinnedGroupCache = new Map();
  const ensurePinnedNodeGroup = (pinSpec, fallbackGroup) => {
    const raw = String(pinSpec || '').trim();
    const fb = fallbackGroup || (t1Members.length > 0 ? PURITY_T1_GROUP : DAILY_FAST_GROUP);
    const matchedNodes = resolvePinSpecNodes(raw);
    if (matchedNodes.length === 0) return fb;
    const cacheKey = `${raw}::${fb}`;
    if (pinnedGroupCache.has(cacheKey)) return pinnedGroupCache.get(cacheKey);
    let labelBase = raw;
    if (raw.startsWith('AP_REGION:')) {
      const rest = raw.slice('AP_REGION:'.length);
      const sep = rest.lastIndexOf('::');
      const apTag = rest.slice(0, sep);
      const rCode = rest.slice(sep + 2);
      labelBase = `${apTag}-${PIN_REGION_CN[rCode] || rCode}`;
    } else if (raw.startsWith('AP_ALL:')) {
      labelBase = `${raw.slice('AP_ALL:'.length)}-全节点`;
    }
    const safeShort = labelBase.replace(/[\r\n,"'\\]/g, '').slice(0, 26).trim() || 'node';
    let grpName = `指定节点:${safeShort}`;
    let suffix = 2;
    while ([...pinnedGroupCache.values()].includes(grpName)) {
      grpName = `指定节点:${safeShort}#${suffix++}`;
    }
    extraGroupsYaml.push([
      `  - name: ${JSON.stringify(grpName)}`,
      `    type: fallback`,
      `    url: ${JSON.stringify(testUrl)}`,
      `    interval: 600`,
      `    timeout: 1800`,
      `    proxies:`,
      ...matchedNodes.map((n) => `      - ${JSON.stringify(n)}`),
      `      - ${JSON.stringify(fb)}`,
    ].join('\n'));
    pinnedGroupCache.set(cacheKey, grpName);
    return grpName;
  };

  const tierToGroup = (tier, pinNode = '', defaultFallback = '') => {
    if (tier === 'DIRECT') return 'DIRECT';
    if (tier === 'PIN') return ensurePinnedNodeGroup(pinNode, defaultFallback);
    if (!purityEnabled) return '';
    if (tier === 'T1' && t1Members.length > 0) return PURITY_T1_GROUP;
    if (tier === 'T2' && t2Members.length > 0) return PURITY_T2_GROUP;
    if (tier === 'T3') return DAILY_FAST_GROUP;
    return '';
  };
  const seenPurityKeys = new Set();
  const pushPurityDom = (dom, grp) => {
    const clean = String(dom || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[\/?#].*$/, '').replace(/:\d+$/, '').replace(/^\.+|\.+$/g, '');
    if (!clean || clean.includes('*') || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(clean) || !grp) return;
    const k = `D:${clean}`;
    if (seenPurityKeys.has(k)) return;
    seenPurityKeys.add(k);
    purityRuleLines.push(`  - DOMAIN-SUFFIX,${clean},${grp}`);
  };
  const pushPurityProc = (proc, grp) => {
    const clean = String(proc || '').trim();
    if (!clean || /[\r\n,]/.test(clean) || !grp) return;
    const k = `P:${clean.toLowerCase()}`;
    if (seenPurityKeys.has(k)) return;
    seenPurityKeys.add(k);
    purityRuleLines.push(`  - PROCESS-NAME,${clean},${grp}`);
  };

  // 先写入用户自定义软件进程 / 网站域名规则（PIN 与 DIRECT 即使未开纯净度分级也直接生效）
  const defaultCustomFb = t2Members.length > 0 ? PURITY_T2_GROUP : DAILY_FAST_GROUP;
  for (const item of (Array.isArray(purityCfg.customRules) ? purityCfg.customRules : [])) {
    if (!purityEnabled && item?.tier !== 'PIN' && item?.tier !== 'DIRECT') continue;
    const grp = tierToGroup(item?.tier, item?.pinNode || '', defaultCustomFb);
    if (!grp) continue;
    if (item.type === 'process') pushPurityProc(item.value, grp);
    else pushPurityDom(item.value, grp);
  }

  // 再写入预设业务分类映射（未开纯净度分级时仅对 PIN 生效；开启后对 T1/T2/DIRECT/PIN 全量生效）
  const catMap = purityCfg.categories || {};
  const catPins = purityCfg.categoryPins || {};
  const PURITY_HIGH_SENS_CATS = new Set(['ai', 'payment', 'ecommerce', 'accounts']);
  // 按服务隔离候选。用户指定规则已先写入；通用 Google API 不做全局劫持。
  if (purityEnabled && catMap.ai === 'T1' && t1Members.length && !purityPinnedT1.length
      && !(chainOut.active && chainOut.allOverseas) && String(routingCfg.lockedRegion || 'AUTO').toUpperCase() === 'AUTO') {
    const services = [
      ['ChatGPT', 'chatgptOk', ['openai.com','chatgpt.com','oaistatic.com','oaiusercontent.com'], ['ChatGPT.exe','codex.exe']],
      ['Claude', 'claudeOk', ['claude.ai','claude.com','anthropic.com','claudeusercontent.com'], ['Claude.exe']],
      ['Gemini', 'geminiOk', ['gemini.google.com','geminiweb-pa.clients6.google.com','geminiweb-pa.googleapis.com','generativelanguage.googleapis.com','aistudio.google.com','cloudcode-pa.googleapis.com','daily-cloudcode-pa.googleapis.com','antigravity.google'], ['Gemini.exe']],
    ];
    for (const [label, flag, domains, processes] of services) {
      const serviceChecks = routingCfg._serviceChecks || {};
      const records = Object.fromEntries(t1Members.map(name => {
        const check = serviceChecks[name];
        const rec = purityMap[name];
        if (!freshAt(check?.at,24)) return [name,rec];
        return [name,{...rec,checkedAt:check.at,[flag]:check[flag] > 0}];
      }));
      const pool = preferMeasured(t1Members, records, fastBlocked, PURITY_THRESHOLDS.T1_MIN, flag);
      const target = pool.length ? 'AI · ' + label : PURITY_T1_GROUP;
      if (pool.length) extraGroupsYaml.push(makeFallback(target, pool, 600));
      domains.forEach(d => pushPurityDom(d, target));
      processes.forEach(proc => pushPurityProc(proc, target));
    }
  }
  const PURITY_CAT_DOMAINS = {
    ai: ['openai.com', 'chatgpt.com', 'anthropic.com', 'claude.ai', 'claude.com', 'gemini.google.com', 'geminiweb-pa.clients6.google.com', 'aistudio.google.com', 'antigravity.google', 'cloudcode-pa.googleapis.com', 'daily-cloudcode-pa.googleapis.com', 'cursor.com', 'cursor.sh', 'perplexity.ai', 'grok.com'],
    payment: RES_PAYMENT_DOMAINS,
    ecommerce: RES_ECOMMERCE_DOMAINS,
    accounts: RES_ACCOUNTS_DOMAINS,
    ...RES_PLATFORM_DOMAINS,
  };
  for (const [catKey, tier] of Object.entries(catMap)) {
    if (tier === 'T3') continue;
    if (!purityEnabled && tier !== 'PIN') continue;
    const catFb = PURITY_HIGH_SENS_CATS.has(catKey)
      ? (t1Members.length > 0 ? PURITY_T1_GROUP : AI_MASTER_GROUP)
      : (t2Members.length > 0 ? PURITY_T2_GROUP : DAILY_FAST_GROUP);
    const grp = tierToGroup(tier, catPins[catKey] || '', catFb);
    const domList = PURITY_CAT_DOMAINS[catKey];
    if (grp && Array.isArray(domList)) {
      domList.forEach((d) => pushPurityDom(d, grp));
    }
  }

  // 🩺 独立体检通道（仅用于 AI 防降智节点体检时查询 ip-api.com 出口属性，绝不切换用户日常/AI 策略组，0 断流！）
  const PROBE_ISOLATED_GROUP = '🩺 体检专用通道';
  const probeCandidateNames = allNodes.map(n => n.name);
  if (probeCandidateNames.length > 0) {
    extraGroupsYaml.push([
      `  - name: ${JSON.stringify(PROBE_ISOLATED_GROUP)}`,
      `    type: select`,
      `    hidden: true`,
      `    proxies:`,
      ...probeCandidateNames.map((n) => `      - ${JSON.stringify(n)}`),
    ].join('\n'));
  }

  // 5. GitHub 专属高速组（默认走日常极速优选含港澳，也可手动切美国/日本）
  const githubGroupYaml = [
    `  - name: ${JSON.stringify(GITHUB_GROUP)}`,
    `    type: select`,
    `    proxies:`,
    `      - ${JSON.stringify(DAILY_FAST_GROUP)}`,
    `      - ${JSON.stringify(AI_MASTER_GROUP)}`,
    ...activeRegionGroupNames.map((g) => `      - ${JSON.stringify(g)}`),
    `      - "DIRECT"`,
  ].join('\n');

  // 5.2 🎬 视频流媒体大带宽专用通道 + ▶️ YouTube防拦截粘性专线（自动避开触发 YouTube「开启VPN无法播放」的脏机房 IP，且不偷烧贵价小流量家宽！）
  const YOUTUBE_GROUP = '▶️ YouTube防拦截专线';
  const ytBadNodeSet = new Set(Array.isArray(routingCfg.ytAntiVpnBadNodes) ? routingCfg.ytAntiVpnBadNodes : []);
  const asiaMediaRegions = new Set(['HK_MO', 'TW', 'SG', 'JP', 'KR']);
  // 混装机场按节点验真结果排序，普通线路优先，保留家宽作为后备。
  const mediaResRank = (node) => {
    const rec = purityMap[node.name];
    return Number(Boolean(rec && !rec.isFakeResidential && (rec.isResidentialVerified || rec.residentialVerdict === 'verified_residential')));
  };
  const scoreMediaNode = (nodeObj) => {
    let s = computeNodeStabilityScore(nodeObj.name) + computeSceneRoleBonus(nodeMetaMap.get(nodeObj.name), 'media');
    if (asiaMediaRegions.has(classifyNodeRegion(nodeObj.rawName))) s += 18;
    if (MEDIA_HIGH_BW_REGEX.test(nodeObj.rawName)) s += 26;
    if (MEDIA_CLOUD_DATACENTER_PENALTY_REGEX.test(nodeObj.rawName)) s -= 18;
    if (MEDIA_SLOW_PENALTY_REGEX.test(nodeObj.rawName)) s -= 22;
    const pRec = purityMap[nodeObj.name];
    if (pRec) {
      const pScore = Number(pRec.score || 0);
      if (pScore >= 75) s += 38;
      else if (pScore >= 60) s += 22;
      else if (pScore > 0 && pScore < 50) s -= 35;
    }
    if (ytBadNodeSet.has(nodeObj.name)) s -= 85;
    return s;
  };
  const unlimitedAirports = perAirport.filter((ap) => (ap.roles || [ap.role]).includes('unlimited_main')).map((ap) => ap.name);
  const excludeHighRateMedia = routingCfg.excludeHighRateNodes !== false;
  const mediaBasePool = excludeHighRateMedia ? activePoolNodes.filter((n) => !HIGH_RATE_REGEX.test(n.rawName)) : activePoolNodes;
  const mediaPoolUse = mediaBasePool.length > 0 ? mediaBasePool : activePoolNodes;
  const mediaSortedNames = [...ordinaryPool(mediaPoolUse)]
    .sort((a, b) => mediaResRank(a) - mediaResRank(b) || scoreMediaNode(b) - scoreMediaNode(a))
    .map((n) => n.name);
  const resolvedMediaPrimary = gpMediaRaw === 'FOLLOW' ? resolvedGeneralPrimary : resolvePrimarySpec(gpMediaRaw);
  const hasMeasuredBw = Object.keys(bwMap).length > 0;
  // 若手动指定了流媒体主力则锁死主力+备用；否则采用 1 层大带宽防抖 url-test (tolerance: 60ms)
  const mediaGroupYaml = resolvedMediaPrimary
    ? makeFallback(MEDIA_GROUP, [resolvedMediaPrimary, ...mediaSortedNames.filter((n) => n !== resolvedMediaPrimary).slice(0, 20)], fastInterval)
    : makeUrlTest(MEDIA_GROUP, mediaSortedNames.slice(0, 25), fastInterval, 180, 'media');

  // ▶️ YouTube 专属防 VPN 拦截粘性单出口（type: fallback 永不播放中途跳 IP；优先非贵价大流量高纯净节点，剔除已知报 VPN 拦截的脏节点）
  const resolvedYoutubePrimary = gpYoutubeRaw && gpYoutubeRaw !== 'AUTO' && gpYoutubeRaw !== 'FOLLOW'
    ? resolvePrimarySpec(gpYoutubeRaw)
    : null;
  const YT_NATIVE_FAST_REGEX = /三网|极速|HKT|Netvigator|HGC|HiNet|原生|家宽|住宅/i;
  const ytEligible = mediaPoolUse.filter((n) => {
    const meta = nodeMetaMap.get(n.name);
    return !RETURN_LINE.test(n.rawName) && !ytBadNodeSet.has(n.name) && !deadNodeSet.has(n.name)
      && !meta?.costProtect && !meta?.roles?.includes('residential_ai_only');
  });
  const ytCleanNonBad = ytEligible
    .filter((n) => !MEDIA_SLOW_PENALTY_REGEX.test(n.rawName) && !/避免晚高峰|下载专用|\bipv6\b/i.test(n.rawName))
    .sort((a, b) => {
      if (mediaResRank(a) !== mediaResRank(b)) return mediaResRank(a) - mediaResRank(b);
      // Prefer verified throughput over marketing labels for sticky playback.
      const videoRank = node => {
        const sample=bwMap[node.name];
        if (!sample || sample.sampleBytes < 3000000 || !sample.sampleBytes) return 0;
        if (sample.slow || sample.mbps < 8) return -1;
        return sample.mbps >= 15 && sample.delayMs > 0 && sample.delayMs <= 250 ? 1 : 0;
      };
      const rankDiff=videoRank(b)-videoRank(a);
      if (rankDiff) return rankDiff;
      const pa = Number(purityMap[a.name]?.score || 55) + (YT_NATIVE_FAST_REGEX.test(a.rawName) ? 24 : 0);
      const pb = Number(purityMap[b.name]?.score || 55) + (YT_NATIVE_FAST_REGEX.test(b.rawName) ? 24 : 0);
      const near = n => videoRank(n) === 1 && asiaMediaRegions.has(classifyNodeRegion(n.rawName)) ? 35 : 0;
      return near(b)-near(a)+(pb - pa) * 1.4 + (scoreMediaNode(b) - scoreMediaNode(a));
    })
    .map((n) => n.name);
  const YOUTUBE_FALLBACK_GROUP = '▶️ YouTube自动容灾';
  // 展开固定机场，避免通过嵌套策略组重新选中已排除节点。
  const ytPinned = resolvedYoutubePrimary ? ytEligible.filter((n) =>
    n.name === resolvedYoutubePrimary || airportGroupByName.get(n.airportTag) === resolvedYoutubePrimary
  ).map((n) => n.name) : [];
  const ytFallbackMembers = [...new Set([
    ...ytPinned,
    ...(ytCleanNonBad.length ? ytCleanNonBad : ytEligible.map((n) => n.name)).slice(0, 12),
  ])];
  // 无合规出口时禁止自动切换至受保护线路，仍可在 select 组手动选择。
  if (!ytFallbackMembers.length) ytFallbackMembers.push('REJECT');
  const ytSelectMembers = [...new Set([
    YOUTUBE_FALLBACK_GROUP,
    ...(resolvedYoutubePrimary ? [resolvedYoutubePrimary] : []),
    ...ytCleanNonBad.slice(0, 24),
    ...allNodes.filter((n) => !HIGH_RATE_REGEX.test(n.rawName)).map((n) => n.name),
    MEDIA_GROUP,
  ])];
  const youtubeGroupYaml = [
    [
      `  - name: ${JSON.stringify(YOUTUBE_GROUP)}`,
      `    type: select`,
      `    proxies:`,
      ...ytSelectMembers.map((m) => `      - ${JSON.stringify(m)}`),
    ].join('\n'),
    makeFallback(YOUTUBE_FALLBACK_GROUP, ytFallbackMembers, Math.max(300, fastInterval)),
  ].join('\n');

  // 5.3 🇺🇸 美区电视/流媒体专用通道（严格锁定美国节点：专治 Samsung TV Plus / Roku / Sling TV / Xumo / Pluto TV / Tubi / Hulu / Peacock / Paramount+ / Max / ESPN+ / TikTok 避港！）
  const scoreUsMediaNode = (nodeObj) => {
    let s = computeNodeStabilityScore(nodeObj.name) + computeSceneRoleBonus(nodeObj.name ? nodeMetaMap.get(nodeObj.name) : null, 'media');
    if (MEDIA_HIGH_BW_REGEX.test(nodeObj.rawName)) s += 26;
    if (MEDIA_CLOUD_DATACENTER_PENALTY_REGEX.test(nodeObj.rawName)) s -= 18;
    if (MEDIA_SLOW_PENALTY_REGEX.test(nodeObj.rawName)) s -= 22;
    return s;
  };
  let usMediaPool = mediaPoolUse.filter((n) => classifyNodeRegion(n.rawName) === 'US');
  if (usMediaPool.length === 0) usMediaPool = activePoolNodes.filter((n) => classifyNodeRegion(n.rawName) === 'US');
  if (usMediaPool.length === 0) usMediaPool = allNodes.filter((n) => classifyNodeRegion(n.rawName) === 'US');
  if (usMediaPool.length === 0) usMediaPool = activePoolNodes.filter((n) => !aiIsolatedNodes.includes(n.name));
  if (usMediaPool.length === 0) usMediaPool = activePoolNodes;
  const usMediaSortedNames = [...ordinaryPool(usMediaPool)]
    .sort((a, b) => scoreUsMediaNode(b) - scoreUsMediaNode(a))
    .map((n) => n.name);
  const resolvedUsMediaPrimary = gpUsMediaRaw === 'FOLLOW' ? resolvedGeneralPrimary : resolvePrimarySpec(gpUsMediaRaw);
  const usMediaGroupYaml = resolvedUsMediaPrimary
    ? makeFallback(US_MEDIA_GROUP, [resolvedUsMediaPrimary, ...usMediaSortedNames.filter((n) => n !== resolvedUsMediaPrimary).slice(0, 20)], fastInterval)
    : makeUrlTest(US_MEDIA_GROUP, usMediaSortedNames.slice(0, 25), fastInterval, 150, 'media');

  // 5.5 大文件下载专用高速通道（支持 3 档智能策略：follow_primary 优先无限/通用主力 | smart_save 智能临期+低倍率省流 | direct 直连）
  const dlCfg = routingCfg.download || { enabled: true, strategy: 'follow_primary', preferLowRate: true, preferredAirports: [], preferredRegions: ['HK_MO', 'SG', 'JP'] };
  const dlStrategy = ['follow_primary', 'smart_save', 'direct'].includes(dlCfg.strategy) ? dlCfg.strategy : 'follow_primary';
  let downloadGroupYaml = '';
  let downloadRuleLines = [];
  if (dlCfg.enabled !== false) {
    const prefAirports = Array.isArray(dlCfg.preferredAirports) ? dlCfg.preferredAirports.filter(Boolean) : [];
    const prefRegions = Array.isArray(dlCfg.preferredRegions) ? dlCfg.preferredRegions.filter(Boolean) : [];
    const bulkAirports = perAirport.filter((ap) => (ap.roles || [ap.role]).includes('bulk_download')).map((ap) => ap.name);
    const rescueAirports = perAirport.filter((ap) => ap.expiryRescue && ap.expiryRescue.level !== 'none').map((ap) => ap.name);

    let effectiveDlPool = activePoolNodes;
    if (prefAirports.length > 0) {
      effectiveDlPool = allNodes.filter((n) => prefAirports.includes(n.airportTag));
    } else if (dlStrategy === 'smart_save') {
      // 智能省流自适应：有临期大流量先榨干临期 -> 否则用便宜大碗 -> 否则全主力低倍率
      effectiveDlPool = rescueAirports.length > 0
        ? activePoolNodes.filter((n) => rescueAirports.includes(n.airportTag))
        : bulkAirports.length > 0
          ? activePoolNodes.filter((n) => bulkAirports.includes(n.airportTag))
          : activePoolNodes;
    } else {
      // follow_primary：优先无限流量主力 -> 其次便宜大碗 -> 全主力
      effectiveDlPool = unlimitedAirports.length > 0
        ? activePoolNodes.filter((n) => unlimitedAirports.includes(n.airportTag))
        : bulkAirports.length > 0
          ? activePoolNodes.filter((n) => bulkAirports.includes(n.airportTag))
          : activePoolNodes;
    }

    // Filter before scoring, including all low-rate, region and fallback paths.
    const downloadSafe = n => !skipsVerification(n.yamlBlock) && !deadNodeSet.has(n.name)
      && !nodeMetaMap.get(n.name)?.costProtect && !n.airportRoles?.includes('residential_ai_only');
    const eligibleDownloads = ordinaryPool(activePoolNodes.filter(downloadSafe));
    const allowedDownloads = new Set(eligibleDownloads.map(n=>n.name));
    effectiveDlPool = effectiveDlPool.filter(n=>allowedDownloads.has(n.name));
    if (!effectiveDlPool.length) effectiveDlPool = eligibleDownloads;
    let dlCandidates = effectiveDlPool.filter((n) => {
      if (dlStrategy === 'follow_primary' && unlimitedAirports.includes(n.airportTag)) return true;
      const matchRegion = prefRegions.length === 0 || prefRegions.includes(classifyNodeRegion(n.rawName));
      return matchRegion;
    });
    // 若无限流量机场存在多条协议节点（如 🇺🇸 Hysteria2 30Mbps vs Reality 2Mbps），按稳定性与实测带宽排序，确保最快的排在最前
    dlCandidates = [...dlCandidates].sort((a, b) => mediaResRank(a) - mediaResRank(b) || scoreMediaNode(b) - scoreMediaNode(a));

    if (routingCfg.excludeHighRateNodes !== false) {
      const dlNonHigh = dlCandidates.filter((n) => !HIGH_RATE_REGEX.test(n.rawName));
      if (dlNonHigh.length > 0) dlCandidates = dlNonHigh;
    }

    if (dlStrategy === 'smart_save' && dlCfg.preferLowRate !== false) {
      const lowRatePool = dlCandidates.filter((n) => LOW_RATE_REGEX.test(n.rawName));
      if (lowRatePool.length > 0) dlCandidates = lowRatePool;
    }

    if (dlCandidates.length === 0) {
      dlCandidates = effectiveDlPool;
    }
    const safeDownloadPrimary = allowedDownloads.has(resolvedGeneralPrimary) ? resolvedGeneralPrimary : null;

    if (dlStrategy === 'direct') {
      downloadGroupYaml = [
        `  - name: ${JSON.stringify(DOWNLOAD_GROUP)}`,
        `    type: select`,
        `    proxies:`,
        `      - "DIRECT"`,
        `      - ${JSON.stringify(DAILY_FAST_GROUP)}`,
      ].join('\n');
    } else if (!dlCandidates.length) {
      downloadGroupYaml = makeFallback(DOWNLOAD_GROUP,['REJECT'],fastInterval);
    } else if (dlStrategy === 'follow_primary' && safeDownloadPrimary && prefAirports.length === 0) {
      downloadGroupYaml = makeFallback(
        DOWNLOAD_GROUP,
        [resolvedGeneralPrimary, ...dlCandidates.map((n) => n.name).filter((n) => n !== resolvedGeneralPrimary).slice(0, 20)],
        fastInterval
      );
    } else {
      downloadGroupYaml = makeUrlTest(
        DOWNLOAD_GROUP,
        dlCandidates.map((n) => n.name).slice(0, 25),
        fastInterval,
        160,
        'download'
      );
    }

    const extraDlDomains = String(dlCfg.customDomains || '')
      .split(/[,，\n\s]+/)
      .map((s) => s.trim())
      .filter((s) => /^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(s))
      .map((d) => `  - DOMAIN-SUFFIX,${d},${DOWNLOAD_GROUP}`);

    // 当用户选择「下载直连」策略时，海外必翻墙网盘/传输域自动回退走高速代理，避免无法访问
    const cloudTransferTarget = dlStrategy === 'direct' ? DAILY_FAST_GROUP : DOWNLOAD_GROUP;
    downloadRuleLines = [
      `  # === 大文件 / 网盘上传下载 / 模型与安装包高速传输专线（防上传中途切线、防烧普通机场流量） ===`,
      `  - RULE-SET,am_download,${DOWNLOAD_GROUP}`,
      `  # Google Drive / Photos 上传与下载全套同出口（排在 AI 与 YouTube 之后，零干扰）`,
      `  - DOMAIN-SUFFIX,drive.google.com,${cloudTransferTarget}`,
      `  - DOMAIN-SUFFIX,drive.usercontent.google.com,${cloudTransferTarget}`,
      `  - DOMAIN-SUFFIX,upload.drive.google.com,${cloudTransferTarget}`,
      `  - DOMAIN,drivefrontend-pa.clients6.google.com,${cloudTransferTarget}`,
      `  - DOMAIN,www.googleapis.com,${cloudTransferTarget}`,
      `  - DOMAIN,content.googleapis.com,${cloudTransferTarget}`,
      `  - DOMAIN-SUFFIX,photos.google.com,${cloudTransferTarget}`,
      `  - DOMAIN,photosdata-pa.googleapis.com,${cloudTransferTarget}`,
      `  # Dropbox / OneDrive / MEGA 海外网盘上传下载同出口`,
      `  - DOMAIN-SUFFIX,dropbox.com,${cloudTransferTarget}`,
      `  - DOMAIN-SUFFIX,dropboxusercontent.com,${cloudTransferTarget}`,
      `  - DOMAIN-SUFFIX,dropboxapi.com,${cloudTransferTarget}`,
      `  - DOMAIN-SUFFIX,onedrive.live.com,${cloudTransferTarget}`,
      `  - DOMAIN-SUFFIX,1drv.ms,${cloudTransferTarget}`,
      `  - DOMAIN-SUFFIX,api.onedrive.com,${cloudTransferTarget}`,
      `  - DOMAIN-SUFFIX,storage.live.com,${cloudTransferTarget}`,
      `  - DOMAIN-SUFFIX,mega.nz,${cloudTransferTarget}`,
      `  - DOMAIN-SUFFIX,mega.co.nz,${cloudTransferTarget}`,
      `  - DOMAIN-SUFFIX,mega.io,${cloudTransferTarget}`,
      `  - DOMAIN-SUFFIX,mediafire.com,${cloudTransferTarget}`,
      `  - DOMAIN-SUFFIX,pixeldrain.com,${cloudTransferTarget}`,
      `  - DOMAIN-SUFFIX,gofile.io,${cloudTransferTarget}`,
      `  # GitHub / HuggingFace / Docker / PyPI / npm 上传与大文件拉取`,
      `  - DOMAIN-SUFFIX,uploads.github.com,${DOWNLOAD_GROUP}`,
      `  - DOMAIN-SUFFIX,objects.githubusercontent.com,${DOWNLOAD_GROUP}`,
      `  - DOMAIN-SUFFIX,release-assets.githubusercontent.com,${DOWNLOAD_GROUP}`,
      `  - DOMAIN-SUFFIX,pkg-containers.githubusercontent.com,${DOWNLOAD_GROUP}`,
      `  - DOMAIN-SUFFIX,codeload.github.com,${DOWNLOAD_GROUP}`,
      `  - DOMAIN-SUFFIX,cdn-lfs.huggingface.co,${DOWNLOAD_GROUP}`,
      `  - DOMAIN-SUFFIX,cdn-lfs-us-1.huggingface.co,${DOWNLOAD_GROUP}`,
      `  - DOMAIN-SUFFIX,xethub.hf.co,${DOWNLOAD_GROUP}`,
      `  - DOMAIN-SUFFIX,huggingface.co,${DOWNLOAD_GROUP}`,
      `  - DOMAIN-SUFFIX,hf.co,${DOWNLOAD_GROUP}`,
      `  - DOMAIN-SUFFIX,registry-1.docker.io,${DOWNLOAD_GROUP}`,
      `  - DOMAIN-SUFFIX,production.cloudflare.docker.com,${DOWNLOAD_GROUP}`,
      `  - DOMAIN-SUFFIX,files.pythonhosted.org,${DOWNLOAD_GROUP}`,
      `  - DOMAIN-SUFFIX,upload.pypi.org,${DOWNLOAD_GROUP}`,
      `  - DOMAIN-SUFFIX,registry.npmjs.org,${DOWNLOAD_GROUP}`,
      `  - DOMAIN-SUFFIX,steamcontent.com,${DOWNLOAD_GROUP}`,
      `  - DOMAIN-SUFFIX,epicgames.com,${DOWNLOAD_GROUP}`,
      `  - DOMAIN-SUFFIX,dl.playstation.net,${DOWNLOAD_GROUP}`,
      `  - DOMAIN-SUFFIX,assets1.xboxlive.com,${DOWNLOAD_GROUP}`,
      `  - DOMAIN-SUFFIX,nintendo.net,${DOWNLOAD_GROUP}`,
      `  - DOMAIN-SUFFIX,conda.anaconda.org,${DOWNLOAD_GROUP}`,
      `  - DOMAIN-SUFFIX,formulae.brew.sh,${DOWNLOAD_GROUP}`,
      ...extraDlDomains,
    ];
  }

  // 6. 顶层日常主选择组（默认黄金 5 轨零冲突分流；支持 🌍 全局锁定单地区；可选极简 3 轨模式；默认不强杀 UDP 443）
  const isSimpleMode = routingCfg.routingProfile === 'simple';
  const effectiveBlockQuic = routingCfg.blockQuic === true;
  const rawLockedRegion = String(routingCfg.lockedRegion || 'AUTO').trim().toUpperCase();
  const normLockedCode = rawLockedRegion === 'HK' ? 'HK_MO' : rawLockedRegion;
  const LOCKED_REGION_LABELS = {
    US: '🇺🇸 美国',
    JP: '🇯🇵 日本',
    SG: '🇸🇬 新加坡',
    TW: '🇹🇼 台湾',
    GB: '🇬🇧 英国',
    DE: '🇩🇪 德国',
    KR: '🇰🇷 韩国',
    HK_MO: '🇭🇰 港澳',
  };
  let LOCKED_REGION_GROUP = '';
  let lockedRegionActive = false;
  if (LOCKED_REGION_LABELS[normLockedCode]) {
    const allInRegion = allNodes.filter((n) => classifyNodeRegion(n.rawName) === normLockedCode);
    const primaryInRegion = allInRegion.filter((n) => n.airportRole !== 'backup_never_expire');
    const poolStep1 = primaryInRegion.length > 0 ? primaryInRegion : allInRegion;
    const nonHighInRegion = routingCfg.excludeHighRateNodes !== false
      ? poolStep1.filter((n) => !HIGH_RATE_REGEX.test(n.rawName))
      : poolStep1;
    const lockedLeafObjs = nonHighInRegion.length > 0 ? nonHighInRegion : poolStep1;
    if (lockedLeafObjs.length > 0) {
      lockedRegionActive = true;
      const lockedRaceName = `⚡ ${LOCKED_REGION_LABELS[normLockedCode]}全池优选`;
      LOCKED_REGION_GROUP = `🎯 全局锁定·${LOCKED_REGION_LABELS[normLockedCode]}`;
      const lockedLeafNames = sortNodesByStability(lockedLeafObjs.map((n) => n.name), nodeMetaMap, 'media');
      extraGroupsYaml.unshift(
        [
          `  - name: ${JSON.stringify(lockedRaceName)}`,
          `    type: url-test`,
          `    url: ${JSON.stringify(testUrl)}`,
          `    interval: 120`,
          `    tolerance: 80`,
          `    timeout: 1800`,
          `    lazy: false`,
          `    proxies:`,
          ...lockedLeafNames.map((n) => `      - ${JSON.stringify(n)}`),
        ].join('\n'),
        makeFallback(LOCKED_REGION_GROUP, [lockedRaceName, DAILY_FAST_GROUP], 120)
      );
    }
  }

  const chainGlobalActive = Boolean(chainOut.active && chainOut.allOverseas);
  const chainMediaTarget = chainGlobalActive ? (chainOut.protectHighDrain ? MEDIA_GROUP : CHAIN_EXIT_GROUP) : MEDIA_GROUP;
  const chainYoutubeTarget = chainGlobalActive ? (chainOut.protectHighDrain ? YOUTUBE_GROUP : CHAIN_EXIT_GROUP) : YOUTUBE_GROUP;
  const chainUsMediaTarget = chainGlobalActive ? CHAIN_EXIT_GROUP : US_MEDIA_GROUP;
  const chainDailyTarget = chainGlobalActive ? CHAIN_EXIT_GROUP : DAILY_FAST_GROUP;
  const chainGithubTarget = chainGlobalActive ? CHAIN_EXIT_GROUP : GITHUB_GROUP;
  const chainMainTarget = chainGlobalActive ? CHAIN_EXIT_GROUP : (lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP);

  const rawMainSelectOptions = lockedRegionActive
    ? [
        ...(chainGlobalActive ? [CHAIN_EXIT_GROUP] : []),
        LOCKED_REGION_GROUP,
        ...(chainOut.active && !chainGlobalActive ? [CHAIN_EXIT_GROUP] : []),
        DAILY_FAST_GROUP,
        AI_MASTER_GROUP,
        ...(hasBackupSplit ? [BACKUP_POOL_GROUP] : []),
        ...airportAllGroupNames,
        ...activeRegionGroupNames,
        'DIRECT',
      ]
    : isSimpleMode
    ? [
        ...(chainGlobalActive ? [CHAIN_EXIT_GROUP] : []),
        DAILY_FAST_GROUP,
        ...(chainOut.active && !chainGlobalActive ? [CHAIN_EXIT_GROUP] : []),
        AI_MASTER_GROUP,
        ...(hasBackupSplit ? [BACKUP_POOL_GROUP] : []),
        ...airportAllGroupNames,
        ...activeRegionGroupNames,
        'DIRECT',
      ]
    : [
        ...(chainGlobalActive ? [CHAIN_EXIT_GROUP] : []),
        DAILY_FAST_GROUP,
        ...(chainOut.active && !chainGlobalActive ? [CHAIN_EXIT_GROUP] : []),
        AI_MASTER_GROUP,
        YOUTUBE_GROUP,
        MEDIA_GROUP,
        US_MEDIA_GROUP,
        ...(downloadGroupYaml ? [DOWNLOAD_GROUP] : []),
        ...(hasBackupSplit ? [BACKUP_POOL_GROUP] : []),
        ...(clientViewMode === 'detailed' && aiSafeAll.length > 0 ? [aiPureFastGroupName] : []),
        ...airportAllGroupNames,
        ...activeRegionGroupNames,
        'DIRECT',
      ];
  const mainSelectOptions = [...new Set(rawMainSelectOptions)];
  const mainSelectYaml = [
    `  - name: ${JSON.stringify(MAIN_SELECT_GROUP)}`,
    `    type: select`,
    `    proxies:`,
    ...mainSelectOptions.map((o) => `      - ${JSON.stringify(o)}`),
  ].join('\n');

  const aiTarget = chainGlobalActive
    ? CHAIN_EXIT_GROUP
    : lockedRegionActive
      ? (normLockedCode === 'HK_MO' ? (useAiIsolation ? AI_MASTER_GROUP : LOCKED_REGION_GROUP) : LOCKED_REGION_GROUP)
      : (useAiIsolation ? AI_MASTER_GROUP : MAIN_SELECT_GROUP);

  // Chrome Finch / Variations 国家码校验域名（clientservices.googleapis.com）：未锁其他非美区时精准走美国节点，让 X-Country 稳定返回 us
  const hasUsAiCleanGroup =
    aiRegionChain.includes('🇺🇸 美国AI洁净优选') ||
    extraGroupsYaml.some((y) => y.includes('name: "🇺🇸 美国AI洁净优选"'));
  const chromeUsTarget = chainGlobalActive
    ? CHAIN_EXIT_GROUP
    : lockedRegionActive && normLockedCode !== 'US'
      ? aiTarget
      : (hasUsAiCleanGroup
          ? '🇺🇸 美国AI洁净优选'
          : (activeRegionGroupNames.includes('🇺🇸 美国测速组') ? '🇺🇸 美国测速组' : aiTarget));

  const modeTitle =
    mode === 'same_airport'
      ? '同代理(同机场)优先'
      : mode === 'global_fastest'
        ? '全池最低延迟优先'
        : '同地区节点优先';

  const amRuleInterval = Math.max(600, Math.min(86400, Number(routingCfg._amRuleInterval) || 1800));
  // 黄金零冲突规则集（移除容易夹带 challenges.cloudflare.com 等通用域的第三方 blackmatrix7 黑盒，采用干净可控的本仓库 30 分钟热更库 + 权威国内直连库）
  const baseRuleProviders = [
    ...(isSimpleMode ? [] : [
      `  # 本仓库轻量自有热更规则库（默认 ${Math.round(amRuleInterval / 60)} 分钟自动同步，零黑盒夹带）`,
      `  am_us_streaming:`,
      `    type: http`,
      `    behavior: classical`,
      `    url: "https://fastly.jsdelivr.net/gh/daguov6-beep/AirportManager@main/rules/us_streaming.yaml"`,
      `    path: ./ruleset/am_us_streaming.yaml`,
      `    interval: ${amRuleInterval}`,
      `  am_daily_fast:`,
      `    type: http`,
      `    behavior: classical`,
      `    url: "https://fastly.jsdelivr.net/gh/daguov6-beep/AirportManager@main/rules/daily_fast.yaml"`,
      `    path: ./ruleset/am_daily_fast.yaml`,
      `    interval: ${amRuleInterval}`,
    ]),
    `  am_ai_extra:`,
    `    type: http`,
    `    behavior: classical`,
    `    url: "https://fastly.jsdelivr.net/gh/daguov6-beep/AirportManager@main/rules/ai_extra.yaml"`,
    `    path: ./ruleset/am_ai_extra.yaml`,
    `    interval: ${amRuleInterval}`,
    ...(isSimpleMode ? [] : [
      `  am_media:`,
      `    type: http`,
      `    behavior: classical`,
      `    url: "https://fastly.jsdelivr.net/gh/daguov6-beep/AirportManager@main/rules/media.yaml"`,
      `    path: ./ruleset/am_media.yaml`,
      `    interval: ${amRuleInterval}`,
      `  am_download:`,
      `    type: http`,
      `    behavior: classical`,
      `    url: "https://fastly.jsdelivr.net/gh/daguov6-beep/AirportManager@main/rules/download.yaml"`,
      `    path: ./ruleset/am_download.yaml`,
      `    interval: ${amRuleInterval}`,
      `  community_us:`,
      `    type: http`,
      `    behavior: classical`,
      `    url: "https://fastly.jsdelivr.net/gh/daguov6-beep/AirportManager@main/rules/community_us.yaml"`,
      `    path: ./ruleset/community_us.yaml`,
      `    interval: ${amRuleInterval}`,
      `  community_jp:`,
      `    type: http`,
      `    behavior: classical`,
      `    url: "https://fastly.jsdelivr.net/gh/daguov6-beep/AirportManager@main/rules/community_jp.yaml"`,
      `    path: ./ruleset/community_jp.yaml`,
      `    interval: ${amRuleInterval}`,
      `  community_sg:`,
      `    type: http`,
      `    behavior: classical`,
      `    url: "https://fastly.jsdelivr.net/gh/daguov6-beep/AirportManager@main/rules/community_sg.yaml"`,
      `    path: ./ruleset/community_sg.yaml`,
      `    interval: ${amRuleInterval}`,
      `  community_ai:`,
      `    type: http`,
      `    behavior: classical`,
      `    url: "https://fastly.jsdelivr.net/gh/daguov6-beep/AirportManager@main/rules/community_ai.yaml"`,
      `    path: ./ruleset/community_ai.yaml`,
      `    interval: ${amRuleInterval}`,
      `  community_direct:`,
      `    type: http`,
      `    behavior: classical`,
      `    url: "https://fastly.jsdelivr.net/gh/daguov6-beep/AirportManager@main/rules/community_direct.yaml"`,
      `    path: ./ruleset/community_direct.yaml`,
      `    interval: ${amRuleInterval}`,
    ]),
    `  # 成熟开源国内直连规则集（支持一键切换 MetaCubeX 官方 .mrs 二进制规则集，体积小 10 倍、内存更低）`,
    ...(routingCfg.useMrsRules ? [
      `  cn_private:`,
      `    type: http`,
      `    behavior: domain`,
      `    format: mrs`,
      `    url: "https://fastly.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@meta/geo/geosite/private.mrs"`,
      `    path: ./ruleset/cn_private.mrs`,
      `    interval: 86400`,
      `  cn_lancidr:`,
      `    type: http`,
      `    behavior: ipcidr`,
      `    format: mrs`,
      `    url: "https://fastly.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@meta/geo/geoip/private.mrs"`,
      `    path: ./ruleset/cn_lancidr.mrs`,
      `    interval: 86400`,
      `  cn_apple:`,
      `    type: http`,
      `    behavior: domain`,
      `    format: mrs`,
      `    url: "https://fastly.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@meta/geo/geosite/apple-cn.mrs"`,
      `    path: ./ruleset/cn_apple.mrs`,
      `    interval: 86400`,
      `  cn_icloud:`,
      `    type: http`,
      `    behavior: domain`,
      `    format: mrs`,
      `    url: "https://fastly.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@meta/geo/geosite/icloud.mrs"`,
      `    path: ./ruleset/cn_icloud.mrs`,
      `    interval: 86400`,
      `  cn_direct:`,
      `    type: http`,
      `    behavior: domain`,
      `    format: mrs`,
      `    url: "https://fastly.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@meta/geo/geosite/cn.mrs"`,
      `    path: ./ruleset/cn_direct.mrs`,
      `    interval: 86400`,
      `  cn_cncidr:`,
      `    type: http`,
      `    behavior: ipcidr`,
      `    format: mrs`,
      `    url: "https://fastly.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@meta/geo/geoip/cn.mrs"`,
      `    path: ./ruleset/cn_cncidr.mrs`,
      `    interval: 86400`,
      `  games_download_cn:`,
      `    type: http`,
      `    behavior: domain`,
      `    format: mrs`,
      `    url: "https://fastly.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@meta/geo/geosite/category-game-platforms-download@cn.mrs"`,
      `    path: ./ruleset/games_download_cn.mrs`,
      `    interval: 86400`,
    ] : [
      `  # 来源: https://github.com/Loyalsoldier/clash-rules (35k+ Stars · 全客户端 100% 兼容文本模式)`,
      `  cn_private:`,
      `    type: http`,
      `    behavior: domain`,
      `    url: "https://fastly.jsdelivr.net/gh/Loyalsoldier/clash-rules@release/private.txt"`,
      `    path: ./ruleset/cn_private.yaml`,
      `    interval: 86400`,
      `  cn_lancidr:`,
      `    type: http`,
      `    behavior: ipcidr`,
      `    url: "https://fastly.jsdelivr.net/gh/Loyalsoldier/clash-rules@release/lancidr.txt"`,
      `    path: ./ruleset/cn_lancidr.yaml`,
      `    interval: 86400`,
      `  cn_apple:`,
      `    type: http`,
      `    behavior: domain`,
      `    url: "https://fastly.jsdelivr.net/gh/Loyalsoldier/clash-rules@release/apple.txt"`,
      `    path: ./ruleset/cn_apple.yaml`,
      `    interval: 86400`,
      `  cn_icloud:`,
      `    type: http`,
      `    behavior: domain`,
      `    url: "https://fastly.jsdelivr.net/gh/Loyalsoldier/clash-rules@release/icloud.txt"`,
      `    path: ./ruleset/cn_icloud.yaml`,
      `    interval: 86400`,
      `  cn_direct:`,
      `    type: http`,
      `    behavior: domain`,
      `    url: "https://fastly.jsdelivr.net/gh/Loyalsoldier/clash-rules@release/direct.txt"`,
      `    path: ./ruleset/cn_direct.yaml`,
      `    interval: 86400`,
      `  cn_cncidr:`,
      `    type: http`,
      `    behavior: ipcidr`,
      `    url: "https://fastly.jsdelivr.net/gh/Loyalsoldier/clash-rules@release/cncidr.txt"`,
      `    path: ./ruleset/cn_cncidr.yaml`,
      `    interval: 86400`,
    ]),
    ...(routingCfg.directBypassApps !== false ? [
      `  # 来源: https://github.com/Loyalsoldier/clash-rules (BT/迅雷/代理与内网穿透进程直连防烧流防回环)`,
      `  cn_applications:`,
      `    type: http`,
      `    behavior: classical`,
      `    url: "https://fastly.jsdelivr.net/gh/Loyalsoldier/clash-rules@release/applications.txt"`,
      `    path: ./ruleset/cn_applications.yaml`,
      `    interval: 86400`,
    ] : []),
    ...(routingCfg.telegramCidrFast !== false ? [
      `  # 来源: https://github.com/Loyalsoldier/clash-rules (Telegram 官方全段 IPv4/IPv6 CIDR)`,
      `  cn_telegramcidr:`,
      `    type: http`,
      `    behavior: ipcidr`,
      `    url: "https://fastly.jsdelivr.net/gh/Loyalsoldier/clash-rules@release/telegramcidr.txt"`,
      `    path: ./ruleset/cn_telegramcidr.yaml`,
      `    interval: 86400`,
    ] : []),
    ...(routingCfg.blacklistGfwMode === true ? [
      `  # 来源: https://github.com/Loyalsoldier/clash-rules + https://github.com/gfwlist/gfwlist (每日编译 GFWList 黑名单极省流模式)`,
      `  loyal_gfw:`,
      `    type: http`,
      `    behavior: domain`,
      `    url: "https://fastly.jsdelivr.net/gh/Loyalsoldier/clash-rules@release/gfw.txt"`,
      `    path: ./ruleset/loyal_gfw.yaml`,
      `    interval: 86400`,
      `  loyal_proxy:`,
      `    type: http`,
      `    behavior: domain`,
      `    url: "https://fastly.jsdelivr.net/gh/Loyalsoldier/clash-rules@release/proxy.txt"`,
      `    path: ./ruleset/loyal_proxy.yaml`,
      `    interval: 86400`,
      `  loyal_tld_not_cn:`,
      `    type: http`,
      `    behavior: domain`,
      `    url: "https://fastly.jsdelivr.net/gh/Loyalsoldier/clash-rules@release/tld-not-cn.txt"`,
      `    path: ./ruleset/loyal_tld_not_cn.yaml`,
      `    interval: 86400`,
    ] : []),
    ...((Array.isArray(routingCfg.extraRulePacks) ? routingCfg.extraRulePacks : [])
      .filter((k) => EXTRA_RULE_PACKS[k])
      .flatMap((k) => {
        const pk = EXTRA_RULE_PACKS[k];
        return [
          `  # 精选细分场景: ${pk.name} (来源: ${pk.repo})`,
          `  bm7_${pk.id}:`,
          `    type: http`,
          `    behavior: ${pk.behavior}`,
          `    url: ${JSON.stringify(pk.url)}`,
          `    path: ./ruleset/bm7_${pk.id}.yaml`,
          `    interval: 86400`,
        ];
      })),
  ];

  // 可选：代理层去广告与安全净网 rule-providers（标明开源规则来源，优先 .mrs 二进制省内存，支持每 8 小时自动同步与一键实时刷新）
  const adCfg = routingCfg.adBlock || {};
  const useMrsRules = Boolean(routingCfg.useMrsRules);
  let adProviderEntries = [];
  let adRuleLines = [];
  if (adCfg.enabled) {
    const srcKey = ADBLOCK_SOURCES[adCfg.source] ? adCfg.source : 'adguard_lite';
    const srcDef = ADBLOCK_SOURCES[srcKey];
    const preferMrsAd = useMrsRules && srcKey !== 'custom' && Boolean(srcDef.mrsUrl);
    const adUrl = srcKey === 'custom' ? (adCfg.customUrl || '').trim() : (preferMrsAd ? srcDef.mrsUrl : srcDef.url);
    const adBehavior = srcKey === 'custom' ? (adCfg.customBehavior || 'classical') : (preferMrsAd ? 'domain' : srcDef.behavior);
    const adFmt = preferMrsAd ? 'mrs' : (srcDef.format === 'text' ? 'text' : 'yaml');
    const adExt = adFmt === 'mrs' ? 'mrs' : (adFmt === 'text' ? 'txt' : 'yaml');
    const adLabel = srcKey === 'custom' && adCfg.customName ? adCfg.customName.trim() : srcDef.name;
    if (/^https?:\/\//i.test(adUrl)) {
      adProviderEntries.push(
        `  # 去广告规则: ${adLabel} (来源: ${srcDef.repo})`,
        `  adblock_rules:`,
        `    type: http`,
        `    behavior: ${adBehavior}`,
        ...(adFmt !== 'yaml' ? [`    format: ${adFmt}`] : []),
        `    url: ${JSON.stringify(adUrl)}`,
        `    path: ./ruleset/adblock_rules.${adExt}`,
        `    interval: 28800`,
      );
      adRuleLines.push(
        `  # === 代理层去广告分流 (${adLabel} | 来源: ${srcDef.repo}) ===`,
        `  - RULE-SET,adblock_rules,REJECT`,
      );
    }
  }
  // 全球安全与净网增强：HTTPDNS 反绕过（MetaCubeX 官方 759B .mrs）、防钓鱼/诈骗（Sukka）、防 PCDN 偷跑上传（Sukka 2KB）
  const secHttpdnsOn = adCfg.httpdnsBlock !== false;
  const secPhishingOn = Boolean(adCfg.phishingBlock);
  const secPcdnOn = Boolean(adCfg.pcdnBlock);
  const secWinSpyOn = Boolean(adCfg.winSpyBlock);
  const secCnMobileOn = Boolean(adCfg.cnMobileBoost);
  const activeAdSrcKey = adCfg.enabled ? (ADBLOCK_SOURCES[adCfg.source] ? adCfg.source : 'adguard_lite') : '';
  if (secHttpdnsOn) {
    adProviderEntries.push(
      `  # 拦截国内 App HTTPDNS 防绕过 (来源: MetaCubeX/meta-rules-dat · 每8h自动同步)`,
      `  sec_httpdns:`,
      `    type: http`,
      `    behavior: domain`,
      ...(useMrsRules ? [`    format: mrs`] : []),
      `    url: ${JSON.stringify(useMrsRules ? 'https://fastly.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@meta/geo/geosite/category-httpdns-cn.mrs' : 'https://fastly.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@meta/geo/geosite/category-httpdns-cn.yaml')}`,
      `    path: ./ruleset/sec_httpdns.${useMrsRules ? 'mrs' : 'yaml'}`,
      `    interval: 28800`,
    );
    adRuleLines.push(`  - RULE-SET,sec_httpdns,REJECT`);
  }
  if (secCnMobileOn && activeAdSrcKey !== 'awavenue') {
    adProviderEntries.push(
      `  # 叠加中文区移动端轻量去广 (来源: AWAvenue-Ads-Rule 8.4KB · 与主源零冲突 · 每8h自动同步)`,
      `  adblock_cn_mobile:`,
      `    type: http`,
      `    behavior: ${useMrsRules ? 'domain' : 'classical'}`,
      ...(useMrsRules ? [`    format: mrs`] : []),
      `    url: ${JSON.stringify(useMrsRules ? 'https://raw.githubusercontent.com/TG-Twilight/AWAvenue-Ads-Rule/main/Filters/AWAvenue-Ads-Rule-Clash.mrs' : 'https://raw.githubusercontent.com/TG-Twilight/AWAvenue-Ads-Rule/main/Filters/AWAvenue-Ads-Rule-Clash-Classical.yaml')}`,
      `    path: ./ruleset/adblock_cn_mobile.${useMrsRules ? 'mrs' : 'yaml'}`,
      `    interval: 28800`,
    );
    adRuleLines.push(`  - RULE-SET,adblock_cn_mobile,REJECT`);
  }
  if (secWinSpyOn && activeAdSrcKey !== 'loyalsoldier_winspy') {
    adProviderEntries.push(
      `  # 拦截 Windows 系统隐私遥测 (来源: Loyalsoldier/v2ray-rules-dat win-spy · 每8h自动同步)`,
      `  adblock_winspy:`,
      `    type: http`,
      `    behavior: domain`,
      `    format: text`,
      `    url: "https://fastly.jsdelivr.net/gh/Loyalsoldier/v2ray-rules-dat@release/win-spy.txt"`,
      `    path: ./ruleset/adblock_winspy.txt`,
      `    interval: 28800`,
    );
    adRuleLines.push(`  - RULE-SET,adblock_winspy,REJECT`);
  }
  if (secPhishingOn) {
    adProviderEntries.push(
      `  # 防钓鱼与恶意诈骗拦截 (来源: SukkaW/Surge ruleset.skk.moe · 每8h自动同步)`,
      `  sec_phishing:`,
      `    type: http`,
      `    behavior: domain`,
      `    format: text`,
      `    url: "https://ruleset.skk.moe/Clash/domainset/reject_phishing.txt"`,
      `    path: ./ruleset/sec_phishing.txt`,
      `    interval: 28800`,
    );
    adRuleLines.push(`  - RULE-SET,sec_phishing,REJECT`);
  }
  if (secPcdnOn) {
    adProviderEntries.push(
      `  # 拦截 PCDN 偷跑宽带上传 (来源: SukkaW/Surge ruleset.skk.moe · 每8h自动同步)`,
      `  sec_pcdn:`,
      `    type: http`,
      `    behavior: classical`,
      `    format: text`,
      `    url: "https://ruleset.skk.moe/Clash/non_ip/reject-no-drop.txt"`,
      `    path: ./ruleset/sec_pcdn.txt`,
      `    interval: 28800`,
    );
    adRuleLines.push(`  - RULE-SET,sec_pcdn,REJECT`);
  }
  const adProviderBlock = [``, `rule-providers:`, ...baseRuleProviders, ...adProviderEntries];

  // 5.8 通用目标安全映射（支持 DIRECT / MAIN跟随主选 / AI / DOWNLOAD / DAILY / AP:指定机场 / 地区码，绝不产生悬空引用）
  const activeRegionSet = new Set(activeRegionGroupNames);
  const dlTarget = downloadGroupYaml ? DOWNLOAD_GROUP : DAILY_FAST_GROUP;
  const resolveLearnedTarget = (rawCode) => {
    const raw = String(rawCode || '').trim();
    if (/^AP:/i.test(raw)) {
      const apName = raw.slice(3).trim();
      if (apName && airportGroupByName.has(apName)) return airportGroupByName.get(apName);
      return MAIN_SELECT_GROUP;
    }
    const c = raw.toUpperCase();
    if (c === 'DIRECT') return 'DIRECT';
    if (c === 'MAIN') return MAIN_SELECT_GROUP;
    if (c === 'DAILY') return DAILY_FAST_GROUP;
    if (c === 'DOWNLOAD' || c === 'DL') return lockedRegionActive ? LOCKED_REGION_GROUP : (isSimpleMode ? MAIN_SELECT_GROUP : dlTarget);
    if (c === 'AI') return aiTarget;
    if (c === 'US_MEDIA') return lockedRegionActive ? LOCKED_REGION_GROUP : (isSimpleMode ? MAIN_SELECT_GROUP : US_MEDIA_GROUP);
    const mapped = regionLabelMap[c === 'HK' ? 'HK_MO' : c];
    if (mapped && activeRegionSet.has(mapped)) return mapped;
    return DAILY_FAST_GROUP;
  };

  // 5.9 指定应用进程分流 (PROCESS-NAME + find-process-mode: strict · 支持按任意地区/指定机场/跟随主选，置顶于域名规则之前、局域网之后)
  const appCfg = routingCfg.appRouting || {};
  const appRuleLines = [];
  if (appCfg.enabled !== false) {
    const parseExeList = (str) =>
      String(str || '')
        .split(/[,，\n]+/)
        .map((s) => s.trim())
        .filter((s) => /^[a-zA-Z0-9._\u4e00-\u9fa5 -]+$/.test(s));

    const seenProc = new Set();
    const pushProcRule = (procName, targetCode) => {
      const key = procName.toLowerCase();
      if (!procName || seenProc.has(key)) return;
      seenProc.add(key);
      appRuleLines.push(`  - PROCESS-NAME,${procName},${resolveLearnedTarget(targetCode)}`);
    };

    if (Array.isArray(appCfg.rules) && appCfg.rules.length > 0) {
      for (const item of appCfg.rules) {
        const proc = String(item?.process || '').trim();
        if (/^[a-zA-Z0-9._\u4e00-\u9fa5 -]+$/.test(proc)) {
          pushProcRule(proc, item?.target || 'DIRECT');
        }
      }
    } else {
      // 向下兼容旧版 4 文本框字段
      for (const p of parseExeList(appCfg.directApps)) pushProcRule(p, 'DIRECT');
      for (const p of parseExeList(appCfg.aiApps)) pushProcRule(p, 'AI');
      for (const p of parseExeList(appCfg.downloadApps)) pushProcRule(p, 'DOWNLOAD');
      for (const p of parseExeList(appCfg.proxyApps)) pushProcRule(p, 'DAILY');
    }
  }

  const learnedRules = Array.isArray(routingCfg.learnedRules) ? routingCfg.learnedRules : [];
  const learnedRuleLines = learnedRules
    .filter((r) => r && /^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(String(r.domain || '').trim()))
    .map((r) => `  - DOMAIN-SUFFIX,${String(r.domain).trim().toLowerCase()},${r.rejectMissing&&/^(US|JP|SG|HK|KR|TW|DE|GB)$/.test(r.target)&&!activeRegionSet.has(regionLabelMap[r.target==='HK'?'HK_MO':r.target])?'REJECT':resolveLearnedTarget(r.target)}`);

  // 5.94 🔧 解锁实测一键修复单平台精准覆盖 + 🔒 已实测锁定专线（最高优先级 · 改流媒体/日常主选绝不覆盖 · 同国容灾不死链）
  const rawUnlockOverrides = routingCfg.unlockFixOverrides && typeof routingCfg.unlockFixOverrides === 'object' ? routingCfg.unlockFixOverrides : {};
  const allNodeNameSet = new Set(allNodes.map((n) => n.name));
  const validGroupTargetSet = new Set([
    DAILY_FAST_GROUP,
    AI_MASTER_GROUP,
    YOUTUBE_GROUP,
    MEDIA_GROUP,
    US_MEDIA_GROUP,
    GITHUB_GROUP,
    ...activeRegionGroupNames,
  ]);
  const blockedDomesticFixRe = /(^|\.)(cn|qq\.com|weixin\.qq\.com|wechat\.com|baidu\.com|taobao\.com|tmall\.com|jd\.com|alipay\.com|bilibili\.com|douyin\.com|xiaohongshu\.com|weibo\.com|zhihu\.com|163\.com|126\.com|alipan\.com|aliyundrive\.com|115\.com|quark\.cn|mgtv\.com)$/i;
  const majorStreamingGroupOnlySet = new Set(['netflix', 'disney', 'youtube_p', 'primevideo', 'appletv', 'twitch', 'spotify', 'soundcloud', 'tubi', 'viu', 'bilitv', 'dazn', 'tiktok']);
  const verifiedLockRuleLines = [];
  const unlockFixRuleLines = [];
  const seenFixDom = new Set();
  const seenLockGroupNames = new Set();
  const requiredLockGroups = new Set();
  for (const [ovKey, entry] of Object.entries(rawUnlockOverrides)) {
    if (!entry) continue;
    const doms = Array.isArray(entry.domains) && entry.domains.length > 0
      ? entry.domains
      : (entry.domain ? [entry.domain] : []);
    if (doms.length === 0) continue;

    // 🔒 最高优先级：已通过 2 轮真测打通并锁定的专属容灾专线（type: fallback = [已验主节点, 同国健康容灾组]）
    if (entry.locked === true) {
      const isAiLockEntry = entry.cat === 'ai' || /^(gemini|chatgpt|openai|claude|antigravity|cursor|grok|perplexity|copilot|poe|mistral|character|midjourney)$/i.test(ovKey);
      const primaryNode = String(entry.nodeName || '').trim();
      const primaryNodeObj = primaryNode ? allNodes.find((n) => n.name === primaryNode) : null;
      const primaryBadQuality = Boolean(primaryNode && (HIGH_RATE_REGEX.test(primaryNode) || MEDIA_SLOW_PENALTY_REGEX.test(primaryNode)));
      const primaryValid = Boolean(primaryNode && primaryNodeObj && !deadNodeSet.has(primaryNode) && !primaryBadQuality);
      // 🛡️ 严格防劫持：若用户已指定 AI 专享/家宽机场，旧的机房 AI 锁定专线绝不能覆盖 🤖 AI专属解锁！
      if (isAiLockEntry && aiPrefAirports.length > 0) {
        const primaryInAiPref = Boolean(primaryValid && aiPrefAirports.includes(primaryNodeObj.airportTag));
        if (!primaryInAiPref) continue;
      }
      const fallbackGrp = String(entry.fallbackGroup || entry.targetGroup || '').trim();
      const lockMembers = [];
      if (primaryValid) {
        lockMembers.push(primaryNode);
      }
      if (fallbackGrp && validGroupTargetSet.has(fallbackGrp) && !lockMembers.includes(fallbackGrp)) {
        lockMembers.push(fallbackGrp);
      }
      const defaultFb = isAiLockEntry ? AI_MASTER_GROUP : MEDIA_GROUP;
      if (validGroupTargetSet.has(defaultFb) && !lockMembers.includes(defaultFb)) {
        lockMembers.push(defaultFb);
      }
      if (lockMembers.length === 0) continue;
      const cleanLabel = String(entry.name || ovKey).replace(/[^\w\u4e00-\u9fa5+ .-]/g, '').trim().slice(0, 18) || ovKey;
      const lockGroupName = `🔒 ${cleanLabel}已验专线`;
      if (!seenLockGroupNames.has(lockGroupName)) {
        seenLockGroupNames.add(lockGroupName);
        if (isSimpleMode || lockedRegionActive) {
          for (const member of lockMembers) requiredLockGroups.add(member);
          // YouTube 自带自动容灾组，同时引用视频组。
          if (requiredLockGroups.has(YOUTUBE_GROUP)) requiredLockGroups.add(MEDIA_GROUP);
        }
        extraGroupsYaml.push([
          `  - name: ${JSON.stringify(lockGroupName)}`,
          `    type: fallback`,
          `    url: ${JSON.stringify(isAiLockEntry ? AI_GOOGLE_TEST_URL : testUrl)}`,
          `    interval: 600`,
          `    timeout: 1800`,
          `    lazy: true`,
          `    proxies:`,
          ...lockMembers.map((m) => `      - ${JSON.stringify(m)}`),
        ].join('\n'));
      }
      for (const rawD of doms) {
        const d = String(rawD || '').trim().toLowerCase().replace(/^www\./, '');
        if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(d) || blockedDomesticFixRe.test(d) || seenFixDom.has(d)) continue;
        seenFixDom.add(d);
        verifiedLockRuleLines.push(`  - DOMAIN-SUFFIX,${d},${lockGroupName}`);
      }
      continue;
    }

    const isAiSoftEntry = entry.cat === 'ai' || /^(gemini|chatgpt|openai|claude|antigravity|cursor|grok|perplexity|copilot|poe|mistral|character|midjourney)$/i.test(ovKey);
    const tgt = String(entry?.targetGroup || entry?.nodeName || '').trim();
    if (isAiSoftEntry && aiPrefAirports.length > 0 && tgt !== AI_MASTER_GROUP) continue;
    const isGroupTarget = validGroupTargetSet.has(tgt);
    if (!tgt || (!allNodeNameSet.has(tgt) && !isGroupTarget)) continue;
    if (!isGroupTarget && (HIGH_RATE_REGEX.test(tgt) || MEDIA_SLOW_PENALTY_REGEX.test(tgt))) continue;
    // 严格防止未容灾的大流媒体被脆弱单节点锁死
    if (!isGroupTarget && majorStreamingGroupOnlySet.has(ovKey)) continue;
    // 若单节点已被实测踢出死/慢节点名单，自动跳过防卡死
    if (!isGroupTarget && deadNodeSet.has(tgt)) continue;
    for (const rawD of doms) {
      const d = String(rawD || '').trim().toLowerCase().replace(/^www\./, '');
      if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(d) || blockedDomesticFixRe.test(d) || seenFixDom.has(d)) continue;
      seenFixDom.add(d);
      unlockFixRuleLines.push(`  - DOMAIN-SUFFIX,${d},${tgt}`);
    }
  }

  // 5.95 国内社交/社区平台 IP 属地自定义（仅影响社交平台接口，绝不劫持 QQ/网盘/正常国内软件下载！）
  const SOCIAL_IP_PLATFORMS = {
    douyin: {
      label: '抖音',
      apiDomains: ['douyin.com', 'iesdouyin.com', 'amemv.com', 'snssdk.com'],
      cdnDomains: ['douyinvod.com', 'douyinpic.com', 'douyincdn.com', 'byteimg.com', 'zjcdn.com', 'pstatp.com'],
    },
    xiaohongshu: {
      label: '小红书',
      apiDomains: ['xiaohongshu.com', 'rednote.com', 'rednote.app'],
      cdnDomains: ['xhscdn.com', 'xhscdn.net'],
    },
    xiaoheihe: {
      label: '小黑盒',
      apiDomains: ['xiaoheihe.cn', 'heybox.com', 'max-c.com'],
      cdnDomains: ['cdn.max-c.com', 'imgheybox.max-c.com'],
    },
    weibo: {
      label: '微博',
      apiDomains: ['weibo.com', 'weibo.cn', 'api.weibo.cn'],
      cdnDomains: ['sinaimg.cn', 'weibocdn.com'],
    },
    bilibili: {
      label: 'B站',
      apiDomains: ['bilibili.com', 'b23.tv'],
      cdnDomains: ['bilivideo.com', 'bilivideo.cn', 'hdslb.com'],
    },
    zhihu: {
      label: '知乎',
      apiDomains: ['zhihu.com'],
      cdnDomains: ['zhimg.com'],
    },
    wechat_mp: {
      label: '微信公众号',
      apiDomains: ['mp.weixin.qq.com'],
      cdnDomains: ['mmbiz.qpic.cn', 'mmbiz.qlogo.cn', 'res.wx.qq.com'],
    },
  };
  // 额外国内带 IP 属地的社区/内容平台（仅在开启「社交平台一键同区」时一起生效）
  const EXTRA_SOCIAL_GLOBAL_PLATFORMS = [
    { apiDomains: ['tieba.baidu.com', 'tiebac.baidu.com'], cdnDomains: ['tiebapic.baidu.com'] },
    { apiDomains: ['kuaishou.com', 'gifshow.com'], cdnDomains: ['kwimgs.com', 'yximgs.com'] },
    { apiDomains: ['douban.com'], cdnDomains: ['doubanio.com'] },
    { apiDomains: ['hupu.com'], cdnDomains: ['hoopchina.com.cn'] },
    { apiDomains: ['nga.cn', 'ngabbs.com', '178.com'], cdnDomains: [] },
    { apiDomains: ['coolapk.com'], cdnDomains: [] },
    { apiDomains: ['taptap.cn', 'taptap.com'], cdnDomains: [] },
    { apiDomains: ['toutiao.com'], cdnDomains: [] },
    { apiDomains: ['music.163.com'], cdnDomains: [] },
  ];
  const socialIpCfg = routingCfg.socialIp && typeof routingCfg.socialIp === 'object' ? routingCfg.socialIp : {};
  const socialSaveTraffic = socialIpCfg.saveTrafficMode !== false;
  const normSocialCode = (val) => {
    const s = String(val || 'DIRECT').trim();
    return /^AP:/i.test(s) ? `AP:${s.slice(3).trim()}` : s.toUpperCase();
  };
  const socialGlobalCode = normSocialCode(socialIpCfg.globalDomesticTarget || 'DIRECT');
  const socialPlatformsMap = socialIpCfg.platforms && typeof socialIpCfg.platforms === 'object' ? socialIpCfg.platforms : {};
  const socialCustomRules = Array.isArray(socialIpCfg.customRules) ? socialIpCfg.customRules : [];
  const socialIpRuleLines = [];
  const emitSocialPlatform = (def, targetCode) => {
    if (!targetCode || targetCode === 'DIRECT') return;
    const targetGroup = resolveLearnedTarget(targetCode);
    if (socialSaveTraffic) {
      for (const cdn of def.cdnDomains) {
        socialIpRuleLines.push(`  - DOMAIN-SUFFIX,${cdn},DIRECT`);
      }
      for (const apiDom of def.apiDomains) {
        socialIpRuleLines.push(`  - DOMAIN-SUFFIX,${apiDom},${targetGroup}`);
      }
    } else {
      for (const dom of [...def.apiDomains, ...def.cdnDomains]) {
        socialIpRuleLines.push(`  - DOMAIN-SUFFIX,${dom},${targetGroup}`);
      }
    }
  };
  // 7 大核心平台：单独选过地区优先按单独地区走；未单独选时，若开启「社交平台一键同区」则跟随通用地区
  for (const [key, def] of Object.entries(SOCIAL_IP_PLATFORMS)) {
    const platCode = normSocialCode(socialPlatformsMap[key] || 'DIRECT');
    const effectiveCode = platCode !== 'DIRECT' ? platCode : socialGlobalCode;
    emitSocialPlatform(def, effectiveCode);
  }
  // 开启「社交平台一键同区」时，贴吧/快手/豆瓣/虎扑/NGA/酷安/TapTap/头条/网易云也统一走该地区
  if (socialGlobalCode && socialGlobalCode !== 'DIRECT') {
    for (const extraDef of EXTRA_SOCIAL_GLOBAL_PLATFORMS) {
      emitSocialPlatform(extraDef, socialGlobalCode);
    }
  }
  for (const item of socialCustomRules) {
    const dom = String(item?.domain || '').trim().toLowerCase();
    const tgt = normSocialCode(item?.target || 'DIRECT');
    if (!dom || !/^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(dom) || tgt === 'DIRECT') continue;
    socialIpRuleLines.push(`  - DOMAIN-SUFFIX,${dom},${resolveLearnedTarget(tgt)}`);
  }
  const communityRuleLines = [
    `  # === 众包社区共建规则库（用户一键反馈 -> GitHub 审核收录 -> 全网 30 分钟自动同步） ===`,
    `  - RULE-SET,community_direct,DIRECT`,
    `  - RULE-SET,community_ai,${aiTarget}`,
    `  - RULE-SET,community_us,${resolveLearnedTarget('US')}`,
    `  - RULE-SET,community_jp,${resolveLearnedTarget('JP')}`,
    `  - RULE-SET,community_sg,${resolveLearnedTarget('SG')}`,
    // 按用户实际拥有的地区组智能补全 台/英/德/港/日/韩/新 专属流媒体精准分流（有新地区订阅自动激活，无该地区节点自动跳过，零悬空引用）
    ...(activeRegionSet.has(regionLabelMap.TW) ? [
      `  - DOMAIN-SUFFIX,kktv.me,${regionLabelMap.TW}`,
      `  - DOMAIN-SUFFIX,4gtv.tv,${regionLabelMap.TW}`,
      `  - DOMAIN-SUFFIX,litv.tv,${regionLabelMap.TW}`,
      `  - DOMAIN-SUFFIX,hamivideo.hinet.net,${regionLabelMap.TW}`,
      `  - DOMAIN-SUFFIX,myvideo.net.tw,${regionLabelMap.TW}`,
      `  - DOMAIN-SUFFIX,video.friday.tw,${regionLabelMap.TW}`,
      `  - DOMAIN-SUFFIX,friday.tw,${regionLabelMap.TW}`,
      `  - DOMAIN-SUFFIX,ofiii.com,${regionLabelMap.TW}`,
      `  - DOMAIN-SUFFIX,linetv.tw,${regionLabelMap.TW}`,
      `  - DOMAIN-SUFFIX,gamer.com.tw,${regionLabelMap.TW}`,
      `  - DOMAIN-SUFFIX,bahamut.com.tw,${regionLabelMap.TW}`,
      `  - DOMAIN-SUFFIX,catchplay.com,${regionLabelMap.TW}`,
    ] : []),
    ...(activeRegionSet.has(regionLabelMap.GB) ? [
      `  - DOMAIN-SUFFIX,bbc.co.uk,${regionLabelMap.GB}`,
      `  - DOMAIN-SUFFIX,bbc.com,${regionLabelMap.GB}`,
      `  - DOMAIN-SUFFIX,itv.com,${regionLabelMap.GB}`,
      `  - DOMAIN-SUFFIX,channel4.com,${regionLabelMap.GB}`,
      `  - DOMAIN-SUFFIX,channel5.com,${regionLabelMap.GB}`,
      `  - DOMAIN-SUFFIX,my5.tv,${regionLabelMap.GB}`,
      `  - DOMAIN-SUFFIX,nowtv.com,${regionLabelMap.GB}`,
      `  - DOMAIN-SUFFIX,sky.com,${regionLabelMap.GB}`,
      `  - DOMAIN-SUFFIX,docplay.com,${regionLabelMap.GB}`,
    ] : []),
    ...(activeRegionSet.has(regionLabelMap.DE) ? [
      `  - DOMAIN-SUFFIX,zdf.de,${regionLabelMap.DE}`,
      `  - DOMAIN-SUFFIX,joyn.de,${regionLabelMap.DE}`,
      `  - DOMAIN-SUFFIX,rtl.de,${regionLabelMap.DE}`,
      `  - DOMAIN-SUFFIX,rtlplus.com,${regionLabelMap.DE}`,
      `  - DOMAIN-SUFFIX,sky.de,${regionLabelMap.DE}`,
      `  - DOMAIN-SUFFIX,ardmediathek.de,${regionLabelMap.DE}`,
    ] : []),
    ...(activeRegionSet.has(regionLabelMap.HK_MO) ? [
      `  - DOMAIN-SUFFIX,mytvsuper.com,${regionLabelMap.HK_MO}`,
      `  - DOMAIN-SUFFIX,nowe.com,${regionLabelMap.HK_MO}`,
      `  - DOMAIN-SUFFIX,viu.tv,${regionLabelMap.HK_MO}`,
      `  - DOMAIN-SUFFIX,hoy.tv,${regionLabelMap.HK_MO}`,
    ] : []),
    ...(activeRegionSet.has(regionLabelMap.JP) ? [
      `  - DOMAIN-SUFFIX,abema.tv,${regionLabelMap.JP}`,
      `  - DOMAIN-SUFFIX,abema-tv.com,${regionLabelMap.JP}`,
      `  - DOMAIN-SUFFIX,tver.jp,${regionLabelMap.JP}`,
      `  - DOMAIN-SUFFIX,unext.jp,${regionLabelMap.JP}`,
      `  - DOMAIN-SUFFIX,dmm.com,${regionLabelMap.JP}`,
      `  - DOMAIN-SUFFIX,dmm.co.jp,${regionLabelMap.JP}`,
      `  - DOMAIN-SUFFIX,hulu.jp,${regionLabelMap.JP}`,
      `  - DOMAIN-SUFFIX,nicovideo.jp,${regionLabelMap.JP}`,
      `  - DOMAIN-SUFFIX,fod.fujitv.co.jp,${regionLabelMap.JP}`,
      `  - DOMAIN-SUFFIX,nhk.or.jp,${regionLabelMap.JP}`,
      `  - DOMAIN-SUFFIX,telasa.jp,${regionLabelMap.JP}`,
      `  - DOMAIN-SUFFIX,linkvod.myjcom.jp,${regionLabelMap.JP}`,
      `  - DOMAIN-SUFFIX,lemino.docomo.ne.jp,${regionLabelMap.JP}`,
      `  - DOMAIN-SUFFIX,animestore.docomo.ne.jp,${regionLabelMap.JP}`,
      `  - DOMAIN-SUFFIX,wowow.co.jp,${regionLabelMap.JP}`,
      `  - DOMAIN-SUFFIX,radiko.jp,${regionLabelMap.JP}`,
      `  - DOMAIN-SUFFIX,videomarket.jp,${regionLabelMap.JP}`,
      `  - DOMAIN-SUFFIX,tv.rakuten.co.jp,${regionLabelMap.JP}`,
      `  - DOMAIN-SUFFIX,mora.jp,${regionLabelMap.JP}`,
    ] : []),
    ...(activeRegionSet.has(regionLabelMap.KR) ? [
      `  - DOMAIN-SUFFIX,wavve.com,${regionLabelMap.KR}`,
      `  - DOMAIN-SUFFIX,tving.com,${regionLabelMap.KR}`,
      `  - DOMAIN-SUFFIX,coupangplay.com,${regionLabelMap.KR}`,
      `  - DOMAIN-SUFFIX,watcha.com,${regionLabelMap.KR}`,
      `  - DOMAIN-SUFFIX,spotvnow.co.kr,${regionLabelMap.KR}`,
    ] : []),
    ...(activeRegionSet.has(regionLabelMap.SG) ? [
      `  - DOMAIN-SUFFIX,mewatch.sg,${regionLabelMap.SG}`,
      `  - DOMAIN-SUFFIX,starhubtvplus.com,${regionLabelMap.SG}`,
    ] : []),
  ];

  const profileTitle =
    stabilityProfile === 'aggressive'
      ? '激进竞速(60s/30ms)'
      : stabilityProfile === 'balanced'
        ? '均衡防抖(180s/150ms)'
        : '纯粘性防断流(fallback·仅超时断线才换)';

  // 社交 IP 开启时的精细 fake-ip-filter：放行非社交国内大厂 + 省流模式下的视频/图片 CDN 拿真实就近 IP，
  // 同时严格避开 mp.weixin.qq.com / tieba.baidu.com / music.163.com 及用户自定义社交域，确保 100% 不破坏属地修改！
  const socialCustomDomSet = new Set(socialCustomRules.map((x) => String(x?.domain || '').trim().toLowerCase()).filter(Boolean));
  const nonSocialDomesticFakeIpFilters = [
    'www.baidu.com', '+.pan.baidu.com', '+.baidupcs.com', '+.bdstatic.com', '+.bcebos.com',
    '+.qpic.cn', '+.gtimg.cn', '+.tenpay.com', '+.myqcloud.com', '+.wx.qq.com',
    '+.taobao.com', '+.tmall.com', '+.alicdn.com', '+.aliyuncs.com', '+.alipay.com', '+.alipayobjects.com',
    '+.amap.com', '+.autonavi.com', '+.dingtalk.com', '+.ele.me',
    '+.jd.com', '+.360buyimg.com', '+.pinduoduo.com', '+.yangkeduo.com', '+.pddpic.com',
    '+.meituan.com', '+.meituan.net', '+.dianping.com',
    '+.quark.cn', '+.aliyundrive.com', '+.alipan.com', '+.115.com', '+.xunlei.com',
    '+.iqiyi.com', '+.youku.com', '+.mgtv.com', '+.kugou.com', '+.ximalaya.com',
    '+.126.net', '+.127.net', '+.ctrip.com', '+.cmbchina.com', '+.unionpay.com',
    '+.xiaomi.com', '+.mi.com', '+.miui.com', '+.huawei.com', '+.oppo.com', '+.vivo.com', '+.wps.com',
  ];
  const socialVideoCdnFakeIpFilters = [
    '+.bilivideo.com', '+.bilivideo.cn', '+.hdslb.com',
    '+.douyinvod.com', '+.douyinpic.com', '+.douyincdn.com', '+.byteimg.com', '+.zjcdn.com', '+.pstatp.com',
    '+.xhscdn.com', '+.xhscdn.net', '+.cdn.max-c.com', '+.imgheybox.max-c.com',
    '+.sinaimg.cn', '+.weibocdn.com', '+.zhimg.com',
    '+.mmbiz.qpic.cn', '+.mmbiz.qlogo.cn', '+.res.wx.qq.com',
    '+.tiebapic.baidu.com', '+.kwimgs.com', '+.yximgs.com', '+.doubanio.com', '+.hoopchina.com.cn',
  ];
  const isCustomSocialConflict = (pat) => {
    const clean = pat.replace(/^\+\./, '').toLowerCase();
    for (const d of socialCustomDomSet) {
      if (d === clean || d.endsWith('.' + clean)) return true;
    }
    return false;
  };
  const socialAwareFakeIpFilterLines = socialIpRuleLines.length === 0
    ? [`    - "rule-set:cn_direct"`]
    : [
        ...nonSocialDomesticFakeIpFilters.filter((p) => !isCustomSocialConflict(p)).map((p) => `    - "${p}"`),
        ...(socialSaveTraffic ? socialVideoCdnFakeIpFilters.filter((p) => !isCustomSocialConflict(p)).map((p) => `    - "${p}"`) : []),
      ];

  const yamlLines = [
    `# AirportManager (https://github.com/daguov6-beep/AirportManager) | GNU AGPL-3.0`,
    `# 稳态档位: ${profileTitle} | 换节点策略: ${modeTitle} | AI锁区隔离: ${useAiIsolation ? '开启 (港澳自动隔离仅作日常加速)' : '关闭'}`,
    `mixed-port: 7890`,
    `allow-lan: false`,
    `ipv6: false`,
    `mode: rule`,
    `log-level: info`,
    `find-process-mode: ${(appRuleLines.length > 0 || purityRuleLines.some(l => l.includes('PROCESS-NAME,')) || routingCfg.directBypassApps !== false) ? 'strict' : 'off'}`,
    ...(routingCfg.useLoyalsoldierGeox === true ? [
      `# 来源: https://github.com/Loyalsoldier/v2ray-rules-dat (每日增强版 GeoIP / GeoSite)`,
      `geo-auto-update: true`,
      `geo-update-interval: 24`,
      `geox-url:`,
      `  geoip: "https://fastly.jsdelivr.net/gh/Loyalsoldier/v2ray-rules-dat@release/geoip.dat"`,
      `  geosite: "https://fastly.jsdelivr.net/gh/Loyalsoldier/v2ray-rules-dat@release/geosite.dat"`,
    ] : []),
    `unified-delay: true`,
    `tcp-concurrent: true`,
    `global-client-fingerprint: chrome`,
    `keep-alive-interval: 30`,
    `keep-alive-idle: 120`,
    `profile:`,
    `  store-selected: true`,
    `  store-fake-ip: true`,
    `hosts:`,
    `  "services.googleapis.cn": services.googleapis.com`,
    `  "dns.alidns.com": [223.5.5.5, 223.6.6.6]`,
    `  "doh.pub": [120.53.53.53, 1.12.12.12]`,
    `dns:`,
    `  enable: true`,
    `  cache-algorithm: arc`,
    `  prefer-h3: false`,
    `  direct-nameserver-follow-policy: false`,
    `  ipv6: false`,
    `  enhanced-mode: fake-ip`,
    `  fake-ip-range: 198.18.0.1/16`,
    `  fake-ip-filter:`,
    `    - "rule-set:cn_private,cn_apple,cn_icloud"`,
    ...socialAwareFakeIpFilterLines,
    `    - "*.lan"`,
    `    - "*.local"`,
    `    - "*.home.arpa"`,
    `    - "*.ts.net"`,
    `    - "controlplane.tailscale.com"`,
    `    - "log.tailscale.io"`,
    `    - "login.tailscale.com"`,
    `    - "time.*.com"`,
    `    - "time.apple.com"`,
    `    - "time.windows.com"`,
    `    - "ntp.*.com"`,
    `    - "*.ntp.org"`,
    `    - "+.pool.ntp.org"`,
    `    - "+.stun.*.*"`,
    `    - "+.msftconnecttest.com"`,
    `    - "+.msftncsi.com"`,
    `    - "captive.apple.com"`,
    `    - "connectivitycheck.gstatic.com"`,
    `    - "localhost.ptlogin2.qq.com"`,
    `    - "localhost.work.weixin.qq.com"`,
    `    - "short.weixin.qq.com"`,
    `    - "szshort.weixin.qq.com"`,
    `    - "long.weixin.qq.com"`,
    `    - "weixin110.qq.com"`,
    `    - "open.weixin.qq.com"`,
    `    - "servicewechat.com"`,
    `    - "+.xhslink.com"`,
    `    - "ulink.xiaohongshu.com"`,
    `    - "ping.tencent.com"`,
    `    - "*.update.microsoft.com"`,
    `    - "delivery.mp.microsoft.com"`,
    `    - "*.download.windowsupdate.com"`,
    `    - "lancache.steamcontent.com"`,
    `    - "+.battlenet.com.cn"`,
    `    - "+.srv.nintendo.net"`,
    `    - "+.stun.playstation.net"`,
    `    - "xbox.*.microsoft.com"`,
    `    - "*.music.163.com"`,
    `    - "*.y.qq.com"`,
    `    - "*.mcdn.bilivideo.cn"`,
    `  use-hosts: true`,
    `  use-system-hosts: false`,
    `  respect-rules: true`,
    `  default-nameserver:`,
    `    - 223.5.5.5`,
    `    - 119.29.29.29`,
    `  proxy-server-nameserver:`,
    `    - https://223.5.5.5/dns-query`,
    `    - https://1.12.12.12/dns-query`,
    `  direct-nameserver:`,
    `    - https://223.5.5.5/dns-query`,
    `    - https://1.12.12.12/dns-query`,
    `  nameserver:`,
    `    - https://1.1.1.1/dns-query`,
    `    - https://8.8.8.8/dns-query`,
    `  nameserver-policy:`,
    `    "dl.google.com,dl.l.google.com,c.android.clients.google.com,checkin.gstatic.com,redirector.c.play.google.com,redirector.gcpcdn.gvt1.com,redirector.gvt1.com,redirector.xn--ngstr-lra8j.com,services.googleapis.cn,+.googleapis.cn,+.googleapis-cn.com,+.gstatic-cn.com,+.gvt1-cn.com,+.gvt2-cn.com,+.gvt1.com,+.gvt2.com,+.gvt3.com,+.xn--ngstr-lra8j.com,+.play.google.com,+.play.googleapis.com,+.play-fe.googleapis.com,+.playatoms-pa.googleapis.com,+.android.googleapis.com,+.android.clients.google.com,+.fcm.googleapis.com,+.firebaseinstallations.googleapis.com,+.mtalk.google.com,+.ota.googlezip.net":`,
    `      - https://1.1.1.1/dns-query`,
    `      - https://8.8.8.8/dns-query`,
    `    "rule-set:cn_private,cn_direct,cn_apple,cn_icloud":`,
    `      - https://223.5.5.5/dns-query`,
    `      - https://1.12.12.12/dns-query`,
    `    "+.cn,+.com.cn,+.net.cn,+.org.cn,+.edu.cn,+.gov.cn,+.qq.com,+.weixin.qq.com,+.baidu.com,+.taobao.com,+.tmall.com,+.jd.com,+.bilibili.com,+.douyin.com,+.xiaohongshu.com,+.163.com,+.mi.com,+.xiaomi.com,+.huawei.com,+.aliyuncs.com,+.myqcloud.com":`,
    `      - https://223.5.5.5/dns-query`,
    `      - https://1.12.12.12/dns-query`,
    `sniffer:`,
    `  enable: true`,
    `  force-dns-mapping: true`,
    `  parse-pure-ip: true`,
    `  override-destination: true`,
    `  sniff:`,
    `    HTTP:`,
    `      ports: [80, 8080-8880]`,
    `      override-destination: true`,
    `    TLS:`,
    `      ports: [443, 8443]`,
    `    QUIC:`,
    `      ports: [443, 8443]`,
    `  skip-domain:`,
    `    - "Mijia Cloud"`,
    `    - "+.push.apple.com"`,
    `    - "+.apple.com"`,
    `    - "+.stun.*.*"`,
    `  skip-dst-address:`,
    `    - "91.105.192.0/23"`,
    `    - "91.108.4.0/22"`,
    `    - "91.108.8.0/21"`,
    `    - "91.108.16.0/21"`,
    `    - "91.108.56.0/22"`,
    `    - "95.161.64.0/20"`,
    `    - "149.154.160.0/20"`,
    `    - "185.76.151.0/24"`,
    `    - "194.221.250.50/32"`,
    `    - "2001:67c:4e0::/44"`,
    `    - "2001:b28:f230::/44"`,
    `    - "2a0a:f280::/29"`,
    `    - "127.0.0.0/8"`,
    `    - "10.0.0.0/8"`,
    `    - "172.16.0.0/12"`,
    `    - "192.168.0.0/16"`,
    `    - "100.64.0.0/10"`,
    `    - "169.254.0.0/16"`,
    `    - "::1/128"`,
    `    - "fc00::/7"`,
    `    - "fe80::/10"`,
    ``,
    `proxies:`,
    ...allNodes.map((n) => n.yamlBlock),
    ...chainOut.extraProxyBlocks,
    ``,
    `proxy-groups:`,
    mainSelectYaml,
    dailyFastYaml,
    aiMasterYaml,
    // 极简或锁区仅补回已生成的锁定专线依赖，保持原有主备顺序。
    ...(isSimpleMode || lockedRegionActive ? [
      ...(requiredLockGroups.has(YOUTUBE_GROUP) ? [youtubeGroupYaml] : []),
      ...(requiredLockGroups.has(MEDIA_GROUP) ? [mediaGroupYaml] : []),
      ...(requiredLockGroups.has(US_MEDIA_GROUP) ? [usMediaGroupYaml] : []),
      ...(requiredLockGroups.has(GITHUB_GROUP) ? [githubGroupYaml] : []),
    ] : [
      youtubeGroupYaml,
      mediaGroupYaml,
      usMediaGroupYaml,
      githubGroupYaml,
      ...(downloadGroupYaml ? [downloadGroupYaml] : []),
    ]),
    ...extraGroupsYaml,
    ...adProviderBlock,
    ``,
    `rules:`,
    ...(probeCandidateNames.length > 0 ? [
      `  # === 🩺 独立体检通道（仅用于 AI 防降智体检与 3MB 真实带宽测速，0 干扰日常与 AI 流量） ===`,
      `  - DOMAIN,ip-api.com,${PROBE_ISOLATED_GROUP}`,
      `  - DOMAIN,ipinfo.io,${PROBE_ISOLATED_GROUP}`,
      `  - DOMAIN,api.ipapi.is,${PROBE_ISOLATED_GROUP}`,
      `  - DOMAIN,api.ip.sb,${PROBE_ISOLATED_GROUP}`,
      `  - DOMAIN,speed.cloudflare.com,${PROBE_ISOLATED_GROUP}`,
    ] : []),
    `  # === 局域网与 Tailscale 永远直连（排在应用进程分流之前，绝不断内网） ===`,
    `  - IP-CIDR,127.0.0.0/8,DIRECT,no-resolve`,
    `  - IP-CIDR,10.0.0.0/8,DIRECT,no-resolve`,
    `  - IP-CIDR,172.16.0.0/12,DIRECT,no-resolve`,
    `  - IP-CIDR,192.168.0.0/16,DIRECT,no-resolve`,
    `  - IP-CIDR,100.64.0.0/10,DIRECT,no-resolve`,
    `  - DOMAIN-SUFFIX,ts.net,DIRECT`,
    `  - DOMAIN-SUFFIX,local,DIRECT`,
    `  # === ⚡ 海外加密 DoH DNS 强制走极速高速通道 ===`,
    `  - IP-CIDR,1.1.1.1/32,${DAILY_FAST_GROUP},no-resolve`,
    `  - IP-CIDR,8.8.8.8/32,${DAILY_FAST_GROUP},no-resolve`,
    ...(appRuleLines.length > 0 ? [`  # === 🧩 用户指定应用进程分流 ===`, ...appRuleLines] : []),
    ...(routingCfg.directBypassApps !== false ? [
      `  # === 🧲 Loyalsoldier BT/迅雷/内网穿透 + 国产桌面客户端内嵌 Chromium 进程直连防误烧家宽/代理 ===`,
      `  - RULE-SET,cn_applications,DIRECT`,
      ...[
        'YoudaoDict.exe', 'YoudaoDictHelper.exe', 'DictService.exe', 'YoudaoNote.exe', 'YoudaoCloudNote.exe',
        'wps.exe', 'wpsoffice.exe', 'wpscloudsvr.exe', 'DingTalk.exe',
        'BaiduNetdisk.exe', 'BaiduNetdiskHost.exe', 'aDrive.exe', 'QuarkCloudDrive.exe',
        'cloudmusic.exe', 'QQMusic.exe', 'Kugou.exe',
        'ToDesk.exe', 'ToDesk_Service.exe', 'SunloginClient.exe',
      ].map((proc) => `  - PROCESS-NAME,${proc},DIRECT`),
    ] : []),
    ...(socialIpRuleLines.length > 0 ? [
      `  # === 📍 国内社交平台 IP 属地独立分流（分享短链与唤端跳转始终直连不中断） ===`,
      `  - DOMAIN-SUFFIX,xhslink.com,DIRECT`,
      `  - DOMAIN-SUFFIX,ulink.xiaohongshu.com,DIRECT`,
      ...socialIpRuleLines,
    ] : []),
    ...(learnedRuleLines.length > 0 ? [`  # === 🧠 用户自学习专属域名分流 ===`, ...learnedRuleLines] : []),
    ...(verifiedLockRuleLines.length > 0 ? [`  # === 🔒 已实测锁定专线（最高优先级 · 改流媒体/换主选/切模式绝不覆盖！） ===`, ...verifiedLockRuleLines] : []),
    ...(!isSimpleMode && !lockedRegionActive && unlockFixRuleLines.length > 0 ? [`  # === 🔧 解锁实测一键修复单平台精准覆盖 ===`, ...unlockFixRuleLines] : []),
    ...(chainOut.ruleLines.length > 0 ? [`  # === 🏠 链式代理 · 家庭宽带最终出口精准分流（前置高速跳板 -> 家宽IP，未勾选业务0消耗） ===`, ...chainOut.ruleLines] : []),
    ...(residentialRuleLines.length > 0 ? [`  # === 🏠 家庭宽带专享精准分流（按需勾选的支付/电商/指定运营平台/自定义网站，高于普通流媒体与去广告） ===`, ...residentialRuleLines] : []),
    ...(purityRuleLines.length > 0 ? [`  # === 纯净度智能分级分流（T1 极净防风控 / T2 洁净解锁，高于普通流媒体与去广告；低纯净大流量机场照跑 T3） ===`, ...purityRuleLines] : []),
    ...(!isSimpleMode && !lockedRegionActive ? communityRuleLines : []),
    ...(isSimpleMode || lockedRegionActive ? [
      `  # === ${lockedRegionActive ? `🌍 全局锁定单地区 (${LOCKED_REGION_LABELS[normLockedCode]})` : '🧘 原生极简模式'}：TikTok 与 Google Play 全域统一走主出口（排在 -cn 与国内直连之前，100% 同出口零撕裂！） ===`,
      `  - DOMAIN-SUFFIX,tiktok.com,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-SUFFIX,tiktokcdn.com,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-SUFFIX,tiktokcdn-us.com,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-SUFFIX,tiktokcdn-eu.com,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-SUFFIX,tiktokv.com,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-SUFFIX,tiktokv.us,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-SUFFIX,tiktokv.eu,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-SUFFIX,tiktokw.com,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-SUFFIX,tiktokw.us,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-SUFFIX,tiktokw.eu,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-SUFFIX,tiktokrow-cdn.com,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-SUFFIX,ttlivecdn.com,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-KEYWORD,tiktok,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-SUFFIX,ttwstatic.com,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-SUFFIX,tik-tokapi.com,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-SUFFIX,musical.ly,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-SUFFIX,muscdn.com,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-SUFFIX,byteoversea.com,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-SUFFIX,byteoversea.net,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-SUFFIX,bytegecko-i18n.com,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-SUFFIX,byteintl.com,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-SUFFIX,byteintlstatic.com,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-SUFFIX,byteeffecttos-g.com,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-SUFFIX,ibytedtos.com,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-SUFFIX,ibyteimg.com,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-SUFFIX,ipstatp.com,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-SUFFIX,byteintl.net,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-SUFFIX,byteintlapi.com,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-SUFFIX,sgsnssdk.com,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-SUFFIX,isnssdk.com,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-SUFFIX,play.google.com,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-SUFFIX,play-fe.googleapis.com,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-SUFFIX,playatoms-pa.googleapis.com,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-SUFFIX,android.googleapis.com,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-SUFFIX,android.clients.google.com,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-SUFFIX,fcm.googleapis.com,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-SUFFIX,firebaseinstallations.googleapis.com,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-SUFFIX,dl.google.com,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-SUFFIX,dl.l.google.com,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-SUFFIX,xn--ngstr-lra8j.com,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-SUFFIX,mtalk.google.com,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-SUFFIX,checkin.gstatic.com,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-SUFFIX,gvt1.com,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-SUFFIX,gvt2.com,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-SUFFIX,gvt3.com,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-SUFFIX,gvt1-cn.com,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-SUFFIX,gvt2-cn.com,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-SUFFIX,googleapis.cn,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-SUFFIX,googleapis-cn.com,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-SUFFIX,gstatic-cn.com,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-SUFFIX,ota.googlezip.net,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-SUFFIX,googleusercontent.com,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-SUFFIX,ggpht.com,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-SUFFIX,android.com,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
      `  - DOMAIN-SUFFIX,play-lh.googleusercontent.com,${lockedRegionActive ? LOCKED_REGION_GROUP : MAIN_SELECT_GROUP}`,
    ] : [
      `  # === 0. 美区专属电视/流媒体 & TikTok 全家桶避港（排在去广告与国内直连之前，防 IP 签名分裂与黑屏！） ===`,
      `  - RULE-SET,am_us_streaming,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,samsungcloud.tv,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,internetat.tv,${chainUsMediaTarget}`,
      `  - DOMAIN-KEYWORD,samsungtvplus,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,roku.com,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,rokucdn.com,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,sling.com,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,slingtv.com,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,xumo.com,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,pluto.tv,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,tubitv.com,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,hulu.com,${chainGlobalActive ? chainMediaTarget : US_MEDIA_GROUP}`,
      `  - DOMAIN-SUFFIX,peacocktv.com,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,paramountplus.com,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,max.com,${chainGlobalActive ? chainMediaTarget : US_MEDIA_GROUP}`,
      `  - DOMAIN-SUFFIX,espn.com,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,discoveryplus.com,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,crunchyroll.com,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,voice.google.com,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,soundcloud.com,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,pandora.com,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,acorn.tv,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,shudder.com,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,nbc.com,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,fubo.tv,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,philo.com,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,starz.com,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,aetv.com,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,cwtv.com,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,directv.com,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,mgmplus.com,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,fxnetworks.com,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,nfl.com,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,tlc.com,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,tiktok.com,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,tiktokcdn.com,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,tiktokcdn-us.com,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,tiktokcdn-eu.com,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,tiktokv.com,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,tiktokv.us,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,tiktokv.eu,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,tiktokw.com,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,tiktokw.us,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,tiktokw.eu,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,tiktokrow-cdn.com,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,ttlivecdn.com,${chainUsMediaTarget}`,
      `  - DOMAIN-KEYWORD,tiktok,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,ttwstatic.com,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,tik-tokapi.com,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,musical.ly,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,muscdn.com,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,byteoversea.com,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,byteoversea.net,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,bytegecko-i18n.com,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,byteintl.com,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,byteintlstatic.com,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,byteeffecttos-g.com,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,ibytedtos.com,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,ibyteimg.com,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,ipstatp.com,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,byteintl.net,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,byteintlapi.com,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,sgsnssdk.com,${chainUsMediaTarget}`,
      `  - DOMAIN-SUFFIX,isnssdk.com,${chainUsMediaTarget}`,
      `  # === 0.45 YouTube 防代理拦截粘性单出口（屏蔽 QUIC 防手机/Shorts 卡顿断流 + 补全 Shorts 伴生域全程锁单出口！） ===`,
      `  - AND,((NETWORK,UDP),(DST-PORT,443),(DOMAIN-SUFFIX,googlevideo.com)),REJECT`,
      `  - DOMAIN,youtubei.googleapis.com,${chainYoutubeTarget}`,
      `  - DOMAIN,youtube.googleapis.com,${chainYoutubeTarget}`,
      `  - DOMAIN-SUFFIX,googlevideo.com,${chainYoutubeTarget}`,
      `  - DOMAIN-SUFFIX,youtube.com,${chainYoutubeTarget}`,
      `  - DOMAIN-SUFFIX,youtu.be,${chainYoutubeTarget}`,
      `  - DOMAIN-SUFFIX,ytimg.com,${chainYoutubeTarget}`,
      `  - DOMAIN-SUFFIX,yt3.ggpht.com,${chainYoutubeTarget}`,
      `  - DOMAIN-SUFFIX,yt4.ggpht.com,${chainYoutubeTarget}`,
      `  - DOMAIN-SUFFIX,yt3.googleusercontent.com,${chainYoutubeTarget}`,
      `  - DOMAIN-SUFFIX,youtube-nocookie.com,${chainYoutubeTarget}`,
      `  - DOMAIN-SUFFIX,yt.be,${chainYoutubeTarget}`,
      `  - DOMAIN-SUFFIX,youtubekids.com,${chainYoutubeTarget}`,
      `  # === 0.5 X (Twitter) 与 Google Play 强制极速通道 ===`,
      `  - DOMAIN-SUFFIX,x.com,${chainDailyTarget}`,
      `  - DOMAIN-SUFFIX,twitter.com,${chainDailyTarget}`,
      `  - DOMAIN-SUFFIX,twimg.com,${chainDailyTarget}`,
      `  - DOMAIN-SUFFIX,t.co,${chainDailyTarget}`,
      `  - DOMAIN-SUFFIX,twttr.com,${chainDailyTarget}`,
      `  - RULE-SET,am_daily_fast,${chainDailyTarget}`,
      `  - DOMAIN-SUFFIX,play.google.com,${DAILY_FAST_GROUP}`,
      `  - DOMAIN-SUFFIX,play-fe.googleapis.com,${DAILY_FAST_GROUP}`,
      `  - DOMAIN-SUFFIX,playatoms-pa.googleapis.com,${DAILY_FAST_GROUP}`,
      `  - DOMAIN-SUFFIX,android.googleapis.com,${DAILY_FAST_GROUP}`,
      `  - DOMAIN-SUFFIX,android.clients.google.com,${DAILY_FAST_GROUP}`,
      `  - DOMAIN-SUFFIX,fcm.googleapis.com,${DAILY_FAST_GROUP}`,
      `  - DOMAIN-SUFFIX,firebaseinstallations.googleapis.com,${DAILY_FAST_GROUP}`,
      `  - DOMAIN-SUFFIX,dl.google.com,${DAILY_FAST_GROUP}`,
      `  - DOMAIN-SUFFIX,dl.l.google.com,${DAILY_FAST_GROUP}`,
      `  - DOMAIN-SUFFIX,xn--ngstr-lra8j.com,${DAILY_FAST_GROUP}`,
      `  - DOMAIN-SUFFIX,mtalk.google.com,${DAILY_FAST_GROUP}`,
      `  - DOMAIN-SUFFIX,checkin.gstatic.com,${DAILY_FAST_GROUP}`,
      `  - DOMAIN-SUFFIX,gvt1.com,${DAILY_FAST_GROUP}`,
      `  - DOMAIN-SUFFIX,gvt2.com,${DAILY_FAST_GROUP}`,
      `  - DOMAIN-SUFFIX,gvt3.com,${DAILY_FAST_GROUP}`,
      `  - DOMAIN-SUFFIX,gvt1-cn.com,${DAILY_FAST_GROUP}`,
      `  - DOMAIN-SUFFIX,gvt2-cn.com,${DAILY_FAST_GROUP}`,
      `  - DOMAIN-SUFFIX,googleapis.cn,${DAILY_FAST_GROUP}`,
      `  - DOMAIN-SUFFIX,googleapis-cn.com,${DAILY_FAST_GROUP}`,
      `  - DOMAIN-SUFFIX,gstatic-cn.com,${DAILY_FAST_GROUP}`,
      `  - DOMAIN-SUFFIX,ota.googlezip.net,${DAILY_FAST_GROUP}`,
      `  - DOMAIN-SUFFIX,googleusercontent.com,${DAILY_FAST_GROUP}`,
      `  - DOMAIN-SUFFIX,ggpht.com,${DAILY_FAST_GROUP}`,
      `  - DOMAIN-SUFFIX,android.com,${DAILY_FAST_GROUP}`,
      `  - DOMAIN-SUFFIX,play-lh.googleusercontent.com,${DAILY_FAST_GROUP}`,
    ]),
    `  # === 0.7 Cloudflare Turnstile 人机验证 + 纯 AI 核心洁净分流（严格置顶于去广告规则与国内直连之前，杜绝广告规则误杀 AI/验证！） ===`,
    `  - DOMAIN,challenges.cloudflare.com,${chainMainTarget}`,
    `  - DOMAIN,turnstile.cloudflare.com,${chainMainTarget}`,
    `  - DOMAIN,clientservices.googleapis.com,${chromeUsTarget}`,
    `  - RULE-SET,am_ai_extra,${aiTarget}`,
    `  - DOMAIN-SUFFIX,openai.com,${aiTarget}`,
    `  - DOMAIN-SUFFIX,chatgpt.com,${aiTarget}`,
    `  - DOMAIN-SUFFIX,oaistatic.com,${aiTarget}`,
    `  - DOMAIN-SUFFIX,oaiusercontent.com,${aiTarget}`,
    `  - DOMAIN-SUFFIX,sora.com,${aiTarget}`,
    `  - DOMAIN-SUFFIX,anthropic.com,${aiTarget}`,
    `  - DOMAIN-SUFFIX,claude.ai,${aiTarget}`,
    `  - DOMAIN-SUFFIX,claude.com,${aiTarget}`,
    `  - DOMAIN-SUFFIX,gemini.google.com,${aiTarget}`,
    `  - DOMAIN-SUFFIX,geminiweb-pa.clients6.google.com,${aiTarget}`,
    `  - DOMAIN-SUFFIX,geminiweb-pa.googleapis.com,${aiTarget}`,
    `  - DOMAIN-SUFFIX,gemini.gstatic.com,${aiTarget}`,
    `  - DOMAIN-SUFFIX,chromemodelexecution-pa.googleapis.com,${aiTarget}`,
    `  - DOMAIN-SUFFIX,chromeskills.pa.googleapis.com,${aiTarget}`,
    `  - DOMAIN-SUFFIX,oauthaccountmanager.googleapis.com,${aiTarget}`,
    `  - DOMAIN-SUFFIX,aistudio.google.com,${aiTarget}`,
    `  - DOMAIN-SUFFIX,ai.google.dev,${aiTarget}`,
    `  - DOMAIN-SUFFIX,antigravity.google,${aiTarget}`,
    `  - DOMAIN-SUFFIX,notebooklm.google.com,${aiTarget}`,
    `  - DOMAIN-SUFFIX,labs.google,${aiTarget}`,
    `  - DOMAIN-SUFFIX,deepmind.google,${aiTarget}`,
    `  - DOMAIN-SUFFIX,makersuite.google.com,${aiTarget}`,
    `  - DOMAIN-SUFFIX,generativelanguage.googleapis.com,${aiTarget}`,
    `  - DOMAIN-SUFFIX,optimizationguide-pa.googleapis.com,${aiTarget}`,
    `  - DOMAIN-SUFFIX,proactivebackend-pa.googleapis.com,${aiTarget}`,
    `  - DOMAIN-SUFFIX,aisandbox-pa.googleapis.com,${aiTarget}`,
    `  - DOMAIN-SUFFIX,lensfrontend-pa.googleapis.com,${aiTarget}`,
    `  - DOMAIN-SUFFIX,assistant-s3-pa.googleapis.com,${aiTarget}`,
    `  - DOMAIN-SUFFIX,peoplestack-pa.googleapis.com,${aiTarget}`,
    `  - DOMAIN-SUFFIX,cloudcode-pa.googleapis.com,${aiTarget}`,
    `  - DOMAIN-SUFFIX,daily-cloudcode-pa.googleapis.com,${aiTarget}`,
    `  - DOMAIN-SUFFIX,daily-cloudcode-pa.sandbox.googleapis.com,${aiTarget}`,
    `  - DOMAIN-SUFFIX,autopush-cloudcode-pa.googleapis.com,${aiTarget}`,
    `  - DOMAIN-SUFFIX,autopush-cloudcode-pa.sandbox.googleapis.com,${aiTarget}`,
    `  - DOMAIN-SUFFIX,antigravity-unleash.goog,${aiTarget}`,
    `  - DOMAIN-SUFFIX,oauth2.googleapis.com,${aiTarget}`,
    `  - DOMAIN-SUFFIX,accounts.google.com,${aiTarget}`,
    `  - DOMAIN-SUFFIX,alkalimakersuite-pa.clients6.google.com,${aiTarget}`,
    `  - DOMAIN-SUFFIX,robinfrontend-pa.clients6.google.com,${aiTarget}`,
    `  - DOMAIN-SUFFIX,robinfrontend-pa.googleapis.com,${aiTarget}`,
    `  - DOMAIN-SUFFIX,geller-pa.googleapis.com,${aiTarget}`,
    `  - DOMAIN-SUFFIX,scone-pa.clients6.google.com,${aiTarget}`,
    `  - DOMAIN-SUFFIX,scone-pa.googleapis.com,${aiTarget}`,
    `  - DOMAIN-SUFFIX,bard-pa.googleapis.com,${aiTarget}`,
    `  - DOMAIN-SUFFIX,growth-pa.googleapis.com,${aiTarget}`,
    `  - DOMAIN-SUFFIX,ogs.google.com,${aiTarget}`,
    `  - DOMAIN-SUFFIX,myaccount.google.com,${aiTarget}`,
    `  - DOMAIN-SUFFIX,waa-pa.clients6.google.com,${aiTarget}`,
    `  - DOMAIN,play.googleapis.com,${aiTarget}`,
    `  - DOMAIN,signaler-pa.clients6.google.com,${aiTarget}`,
    `  - DOMAIN,signaler-pa.googleapis.com,${aiTarget}`,
    `  - DOMAIN,aicode.googleapis.com,${aiTarget}`,
    `  - DOMAIN,jnn-pa.googleapis.com,${aiTarget}`,
    `  - DOMAIN,ogads-pa.clients6.google.com,${aiTarget}`,
    `  - DOMAIN-SUFFIX,bard.google.com,${aiTarget}`,
    `  - DOMAIN-SUFFIX,perplexity.ai,${aiTarget}`,
    `  - DOMAIN-SUFFIX,cursor.sh,${aiTarget}`,
    `  - DOMAIN-SUFFIX,cursor.com,${aiTarget}`,
    `  - DOMAIN-SUFFIX,cursor-cdn.com,${aiTarget}`,
    `  - DOMAIN-SUFFIX,windsurf.com,${aiTarget}`,
    `  - DOMAIN-SUFFIX,githubcopilot.com,${aiTarget}`,
    `  - DOMAIN-SUFFIX,copilot.github.com,${aiTarget}`,
    `  - DOMAIN-SUFFIX,copilot-proxy.githubusercontent.com,${aiTarget}`,
    `  - DOMAIN-SUFFIX,x.ai,${aiTarget}`,
    `  - DOMAIN-SUFFIX,grok.com,${aiTarget}`,
    `  - DOMAIN-SUFFIX,scholar.google.com,${aiTarget}`,
    `  # === 0.75 微信与小红书分享短链/唤端防误杀直连白名单（严防 HaGeZi/Phishing/去广告拦截短链导致微信打不开小红书分享！） ===`,
    `  - DOMAIN-SUFFIX,xhslink.com,DIRECT`,
    `  - DOMAIN-SUFFIX,ulink.xiaohongshu.com,DIRECT`,
    `  - DOMAIN-SUFFIX,rednote.com,DIRECT`,
    `  - DOMAIN-SUFFIX,rednote.app,DIRECT`,
    `  - DOMAIN-SUFFIX,weixin110.qq.com,DIRECT`,
    `  - DOMAIN-SUFFIX,short.weixin.qq.com,DIRECT`,
    `  - DOMAIN-SUFFIX,szshort.weixin.qq.com,DIRECT`,
    `  - DOMAIN-SUFFIX,long.weixin.qq.com,DIRECT`,
    `  - DOMAIN-SUFFIX,open.weixin.qq.com,DIRECT`,
    `  - DOMAIN-SUFFIX,servicewechat.com,DIRECT`,
    `  - DOMAIN-SUFFIX,res.wx.qq.com,DIRECT`,
    `  - DOMAIN-SUFFIX,wx.qq.com,DIRECT`,
    `  - DOMAIN-SUFFIX,weixin.qq.com,DIRECT`,
    `  - DOMAIN-SUFFIX,wechat.com,DIRECT`,
    ...adRuleLines,
    `  # === 0.8 国内直连前置极速放行（排在海外 AI/流媒体/QUIC 拦截之前，零扫描开销且 100% 保护国内微信/网游/视频 UDP！） ===`,
    `  - DOMAIN-SUFFIX,cn,DIRECT`,
    `  - DOMAIN-KEYWORD,-cn,DIRECT`,
    `  # 国内网盘强制直连（防下载大文件误烧机场流量）`,
    `  - DOMAIN-SUFFIX,pan.baidu.com,DIRECT`,
    `  - DOMAIN-SUFFIX,baidupcs.com,DIRECT`,
    `  - DOMAIN-SUFFIX,quark.cn,DIRECT`,
    `  - DOMAIN-SUFFIX,aliyundrive.com,DIRECT`,
    `  - DOMAIN-SUFFIX,alipan.com,DIRECT`,
    `  - DOMAIN-SUFFIX,youdao.com,DIRECT`,
    `  - DOMAIN-SUFFIX,ydstatic.com,DIRECT`,
    `  - DOMAIN-SUFFIX,163.com,DIRECT`,
    `  - DOMAIN-SUFFIX,126.com,DIRECT`,
    `  - DOMAIN-SUFFIX,126.net,DIRECT`,
    `  - DOMAIN-SUFFIX,115.com,DIRECT`,
    `  - DOMAIN-SUFFIX,xunlei.com,DIRECT`,
    `  - DOMAIN-SUFFIX,baidu.com,DIRECT`,
    `  - DOMAIN-SUFFIX,bdstatic.com,DIRECT`,
    `  - DOMAIN-SUFFIX,bcebos.com,DIRECT`,
    `  - DOMAIN-SUFFIX,qq.com,DIRECT`,
    `  - DOMAIN-SUFFIX,weixin.qq.com,DIRECT`,
    `  - DOMAIN-SUFFIX,wechat.com,DIRECT`,
    `  - DOMAIN-SUFFIX,qpic.cn,DIRECT`,
    `  - DOMAIN-SUFFIX,gtimg.cn,DIRECT`,
    `  - DOMAIN-SUFFIX,tenpay.com,DIRECT`,
    `  - DOMAIN-SUFFIX,myqcloud.com,DIRECT`,
    `  - DOMAIN-SUFFIX,taobao.com,DIRECT`,
    `  - DOMAIN-SUFFIX,tmall.com,DIRECT`,
    `  - DOMAIN-SUFFIX,alicdn.com,DIRECT`,
    `  - DOMAIN-SUFFIX,aliyuncs.com,DIRECT`,
    `  - DOMAIN-SUFFIX,alipay.com,DIRECT`,
    `  - DOMAIN-SUFFIX,alipayobjects.com,DIRECT`,
    `  - DOMAIN-SUFFIX,amap.com,DIRECT`,
    `  - DOMAIN-SUFFIX,autonavi.com,DIRECT`,
    `  - DOMAIN-SUFFIX,dingtalk.com,DIRECT`,
    `  - DOMAIN-SUFFIX,ele.me,DIRECT`,
    `  - DOMAIN-SUFFIX,jd.com,DIRECT`,
    `  - DOMAIN-SUFFIX,360buyimg.com,DIRECT`,
    `  - DOMAIN-SUFFIX,pinduoduo.com,DIRECT`,
    `  - DOMAIN-SUFFIX,yangkeduo.com,DIRECT`,
    `  - DOMAIN-SUFFIX,pddpic.com,DIRECT`,
    `  - DOMAIN-SUFFIX,meituan.com,DIRECT`,
    `  - DOMAIN-SUFFIX,meituan.net,DIRECT`,
    `  - DOMAIN-SUFFIX,dianping.com,DIRECT`,
    `  - DOMAIN-SUFFIX,xiaohongshu.com,DIRECT`,
    `  - DOMAIN-SUFFIX,xhscdn.com,DIRECT`,
    `  - DOMAIN-SUFFIX,douyin.com,DIRECT`,
    `  - DOMAIN-SUFFIX,douyincdn.com,DIRECT`,
    `  - DOMAIN-SUFFIX,douyinpic.com,DIRECT`,
    `  - DOMAIN-SUFFIX,douyinvod.com,DIRECT`,
    `  - DOMAIN-SUFFIX,bytedance.com,DIRECT`,
    `  - DOMAIN-SUFFIX,byteimg.com,DIRECT`,
    `  - DOMAIN-SUFFIX,snssdk.com,DIRECT`,
    `  - DOMAIN-SUFFIX,toutiao.com,DIRECT`,
    `  - DOMAIN-SUFFIX,pstatp.com,DIRECT`,
    `  - DOMAIN-SUFFIX,amemv.com,DIRECT`,
    `  - DOMAIN-SUFFIX,bilibili.com,DIRECT`,
    `  - DOMAIN-SUFFIX,hdslb.com,DIRECT`,
    `  - DOMAIN-SUFFIX,biliapi.net,DIRECT`,
    `  - DOMAIN-SUFFIX,bilivideo.com,DIRECT`,
    `  - DOMAIN-SUFFIX,163.com,DIRECT`,
    `  - DOMAIN-SUFFIX,126.net,DIRECT`,
    `  - DOMAIN-SUFFIX,127.net,DIRECT`,
    `  - DOMAIN-SUFFIX,weibo.com,DIRECT`,
    `  - DOMAIN-SUFFIX,sinaimg.cn,DIRECT`,
    `  - DOMAIN-SUFFIX,zhihu.com,DIRECT`,
    `  - DOMAIN-SUFFIX,zhimg.com,DIRECT`,
    `  - DOMAIN-SUFFIX,iqiyi.com,DIRECT`,
    `  - DOMAIN-SUFFIX,youku.com,DIRECT`,
    `  - DOMAIN-SUFFIX,mgtv.com,DIRECT`,
    `  - DOMAIN-SUFFIX,kugou.com,DIRECT`,
    `  - DOMAIN-SUFFIX,ximalaya.com,DIRECT`,
    `  - DOMAIN-SUFFIX,ctrip.com,DIRECT`,
    `  - DOMAIN-SUFFIX,cmbchina.com,DIRECT`,
    `  - DOMAIN-SUFFIX,unionpay.com,DIRECT`,
    `  - DOMAIN-SUFFIX,xiaomi.com,DIRECT`,
    `  - DOMAIN-SUFFIX,mi.com,DIRECT`,
    `  - DOMAIN-SUFFIX,miui.com,DIRECT`,
    `  - DOMAIN-SUFFIX,huawei.com,DIRECT`,
    `  - DOMAIN-SUFFIX,oppo.com,DIRECT`,
    `  - DOMAIN-SUFFIX,vivo.com,DIRECT`,
    `  - DOMAIN-SUFFIX,wps.com,DIRECT`,
    `  - DOMAIN-SUFFIX,apple.com,DIRECT`,
    `  - DOMAIN-SUFFIX,icloud.com,DIRECT`,
    `  - DOMAIN-SUFFIX,mzstatic.com,DIRECT`,
    `  - DOMAIN-SUFFIX,cdn-apple.com,DIRECT`,
    ...(routingCfg.useMrsRules
      ? [`  - RULE-SET,games_download_cn,DIRECT`]
      : [
          `  # Steam / Epic / 战网国内 CDN 下载直连（不浪费代理流量）`,
          `  - DOMAIN-SUFFIX,steamserver.net,DIRECT`,
          `  - DOMAIN-SUFFIX,dl.steam.clngaa.com,DIRECT`,
          `  - DOMAIN-SUFFIX,dl.steam.ksyna.com,DIRECT`,
          `  - DOMAIN-SUFFIX,st.dl.eccdnx.com,DIRECT`,
          `  - DOMAIN-SUFFIX,st.dl.bscstorage.net,DIRECT`,
          `  - DOMAIN-SUFFIX,cdn.mileweb.cs.steampowered.com,DIRECT`,
          `  - DOMAIN-SUFFIX,blzddist1-a.akamaihd.net,DIRECT`,
        ]),
    `  - RULE-SET,cn_private,DIRECT`,
    `  - RULE-SET,cn_lancidr,DIRECT,no-resolve`,
    `  - RULE-SET,cn_apple,DIRECT`,
    `  - RULE-SET,cn_icloud,DIRECT`,
    ...(routingCfg.telegramCidrFast !== false ? [`  # === ✈️ Telegram 官方全段 IP 秒连 (Loyalsoldier/clash-rules) ===`, `  - RULE-SET,cn_telegramcidr,${lockedRegionActive ? LOCKED_REGION_GROUP : (isSimpleMode ? MAIN_SELECT_GROUP : DAILY_FAST_GROUP)},no-resolve`] : []),
    `  - RULE-SET,cn_direct,DIRECT`,
    `  - RULE-SET,cn_cncidr,DIRECT,no-resolve`,
    `  - GEOIP,CN,DIRECT,no-resolve`,
    ...(effectiveBlockQuic ? [
      `  # === 0.9 海外 HTTP/3 (QUIC UDP 443) 拦截（专业模式默认开，极简模式默认关以免影响手机 App 视频流） ===`,
      `  - AND,((NETWORK,UDP),(DST-PORT,443)),REJECT`,
    ] : []),
    ...(isSimpleMode || lockedRegionActive ? [
      `  # === ${lockedRegionActive ? `🌍 全局锁定单地区 (${LOCKED_REGION_LABELS[normLockedCode]})：全部海外流量统一从该国节点优选` : '🧘 原生极简模式：其余全部海外流量统一走单一主出口'} ===`,
      ...(routingCfg.blacklistGfwMode === true ? [
        `  # === 🛡️ GFWList 黑名单极省流模式 (Loyalsoldier/clash-rules + gfwlist) ===`,
        `  - RULE-SET,loyal_gfw,${chainMainTarget}`,
        `  - RULE-SET,loyal_proxy,${chainMainTarget}`,
        `  - RULE-SET,loyal_tld_not_cn,${chainMainTarget}`,
        `  - MATCH,DIRECT`,
      ] : [
        `  - MATCH,${chainMainTarget}`,
      ]),
    ] : [
      `  # === 2. 全球视频流媒体大带宽专线 ===`,
      `  - RULE-SET,am_media,${chainMediaTarget}`,
      `  - DOMAIN-SUFFIX,googlevideo.com,${chainMediaTarget}`,
      `  - DOMAIN-SUFFIX,youtube.com,${chainMediaTarget}`,
      `  - DOMAIN-SUFFIX,youtu.be,${chainMediaTarget}`,
      `  - DOMAIN-SUFFIX,ytimg.com,${chainMediaTarget}`,
      `  - DOMAIN-SUFFIX,netflix.com,${chainMediaTarget}`,
      `  - DOMAIN-SUFFIX,nflxvideo.net,${chainMediaTarget}`,
      `  - DOMAIN-SUFFIX,nflximg.net,${chainMediaTarget}`,
      `  - DOMAIN-SUFFIX,nflxext.com,${chainMediaTarget}`,
      `  - DOMAIN-SUFFIX,nflxso.net,${chainMediaTarget}`,
      `  - DOMAIN-SUFFIX,fast.com,${chainMediaTarget}`,
      `  - DOMAIN-SUFFIX,disneyplus.com,${chainMediaTarget}`,
      `  - DOMAIN-SUFFIX,disney-plus.net,${chainMediaTarget}`,
      `  - DOMAIN-SUFFIX,dssott.com,${chainMediaTarget}`,
      `  - DOMAIN-SUFFIX,disneystreaming.com,${chainMediaTarget}`,
      `  - DOMAIN-SUFFIX,bamgrid.com,${chainMediaTarget}`,
      `  - DOMAIN-SUFFIX,twitch.tv,${chainMediaTarget}`,
      `  - DOMAIN-SUFFIX,ttvnw.net,${chainMediaTarget}`,
      `  - DOMAIN-SUFFIX,jtvnw.net,${chainMediaTarget}`,
      `  - DOMAIN-SUFFIX,live-video.net,${chainMediaTarget}`,
      `  - DOMAIN-SUFFIX,primevideo.com,${chainMediaTarget}`,
      `  - DOMAIN-SUFFIX,aiv-cdn.net,${chainMediaTarget}`,
      `  - DOMAIN-SUFFIX,aiv-delivery.net,${chainMediaTarget}`,
      `  - DOMAIN-SUFFIX,atv-ps.amazon.com,${chainMediaTarget}`,
      `  - DOMAIN-SUFFIX,spotify.com,${chainGlobalActive ? CHAIN_EXIT_GROUP : MEDIA_GROUP}`,
      `  - DOMAIN-SUFFIX,scdn.co,${chainGlobalActive ? CHAIN_EXIT_GROUP : MEDIA_GROUP}`,
      `  - DOMAIN-SUFFIX,spotifycdn.com,${chainGlobalActive ? CHAIN_EXIT_GROUP : MEDIA_GROUP}`,
      `  - DOMAIN,spclient.wg.spotify.com,${chainGlobalActive ? CHAIN_EXIT_GROUP : MEDIA_GROUP}`,
      `  - DOMAIN-SUFFIX,vimeo.com,${chainMediaTarget}`,
      ...(chainGlobalActive && !chainOut.protectHighDrain
        ? downloadRuleLines.map((l) => l.replace(new RegExp(`,${DOWNLOAD_GROUP.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`), `,${CHAIN_EXIT_GROUP}`).replace(new RegExp(`,${DAILY_FAST_GROUP.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`), `,${CHAIN_EXIT_GROUP}`))
        : downloadRuleLines),
      `  # === GitHub 全家桶高速直通 ===`,
      `  - DOMAIN-SUFFIX,github.com,${chainGithubTarget}`,
      `  - DOMAIN-SUFFIX,gist.github.com,${chainGithubTarget}`,
      `  - DOMAIN-SUFFIX,githubusercontent.com,${chainGithubTarget}`,
      `  - DOMAIN-SUFFIX,raw.githubusercontent.com,${chainGithubTarget}`,
      `  - DOMAIN-SUFFIX,githubassets.com,${chainGithubTarget}`,
      `  - DOMAIN-SUFFIX,github.io,${chainGithubTarget}`,
      `  - DOMAIN-SUFFIX,ghcr.io,${chainGithubTarget}`,
      ...((Array.isArray(routingCfg.extraRulePacks) ? routingCfg.extraRulePacks : [])
        .filter((k) => EXTRA_RULE_PACKS[k])
        .map((k) => {
          if (k === 'paypal') return `  - RULE-SET,bm7_paypal,${chromeUsTarget}`;
          if (k === 'game') return `  - RULE-SET,bm7_game,${dlTarget}`;
          if (k === 'bahamut') return `  - RULE-SET,bm7_bahamut,${activeRegionSet.has('🇹🇼 台湾测速组') ? '🇹🇼 台湾测速组' : MEDIA_GROUP}`;
          return `  - RULE-SET,bm7_microsoft,${chainMainTarget}`;
        })),
      ...(routingCfg.blacklistGfwMode === true ? [
        `  # === 🛡️ GFWList 黑名单极省流模式 (Loyalsoldier/clash-rules + gfwlist · 未知国内站全直连) ===`,
        `  - RULE-SET,loyal_gfw,${chainGlobalActive ? CHAIN_EXIT_GROUP : resolveLearnedTarget(routingCfg.defaultWebsiteTarget || 'MAIN')}`,
        `  - RULE-SET,loyal_proxy,${chainGlobalActive ? CHAIN_EXIT_GROUP : resolveLearnedTarget(routingCfg.defaultWebsiteTarget || 'MAIN')}`,
        `  - RULE-SET,loyal_tld_not_cn,${chainGlobalActive ? CHAIN_EXIT_GROUP : resolveLearnedTarget(routingCfg.defaultWebsiteTarget || 'MAIN')}`,
        `  - MATCH,DIRECT`,
      ] : [
        `  - MATCH,${chainGlobalActive ? CHAIN_EXIT_GROUP : resolveLearnedTarget(routingCfg.defaultWebsiteTarget || 'MAIN')}`,
      ]),
    ]),
    ``,
  ];

  return {
    yaml: yamlLines.join('\n'),
    totalNodes: allNodes.length,
    aiAvailableNodes: aiSafeAll.length,
    aiIsolatedNodes: aiIsolatedNodes.length,
    activeAirports: perAirport.length,
    regionStats,
    nodesByAirport: perAirport.map((ap) => ({ name: ap.name, role: ap.role, nodes: ap.allNodeNames })),
  };
}

// ==================== 同步与重新聚合 ====================

const SHARE_URI_PREFIX_RE = /^(?:vless|vmess|trojan|ss|hy2|hysteria2):\/\//i;

function parseShareUriToProxy(line) {
  const s = String(line || '').trim();
  if (!s) return null;
  try {
    if (/^(?:hy2|hysteria2):\/\//i.test(s)) {
      const u = new URL(s.replace(/^hy2:\/\//i, 'hysteria2://'));
      const p = u.searchParams;
      const obj = {
        name: decodeURIComponent(u.hash.slice(1) || u.hostname),
        type: 'hysteria2',
        server: u.hostname,
        port: Number(u.port || 443),
        password: decodeURIComponent(u.username),
        'skip-cert-verify': p.get('insecure') === '1' || p.get('allowInsecure') === '1',
      };
      if (p.get('sni')) obj.sni = p.get('sni');
      if (p.get('obfs')) {
        obj.obfs = p.get('obfs');
        if (p.get('obfs-password')) obj['obfs-password'] = p.get('obfs-password');
      }
      return obj;
    }
    if (/^trojan:\/\//i.test(s)) {
      const u = new URL(s);
      const p = u.searchParams;
      const obj = {
        name: decodeURIComponent(u.hash.slice(1) || u.hostname),
        type: 'trojan',
        server: u.hostname,
        port: Number(u.port || 443),
        password: decodeURIComponent(u.username),
        udp: true,
        'skip-cert-verify': p.get('allowInsecure') === '1' || p.get('insecure') === '1',
      };
      if (p.get('sni') || p.get('peer')) obj.sni = p.get('sni') || p.get('peer');
      if (p.get('type') === 'ws') {
        obj.network = 'ws';
        obj['ws-opts'] = { path: p.get('path') || '/', headers: p.get('host') ? { Host: p.get('host') } : {} };
      }
      return obj;
    }
    if (/^vless:\/\//i.test(s)) {
      const u = new URL(s);
      const p = u.searchParams;
      const obj = {
        name: decodeURIComponent(u.hash.slice(1) || u.hostname),
        type: 'vless',
        server: u.hostname,
        port: Number(u.port || 443),
        uuid: decodeURIComponent(u.username),
        udp: true,
        tls: p.get('security') === 'tls' || p.get('security') === 'reality',
        'skip-cert-verify': p.get('allowInsecure') === '1',
      };
      if (p.get('flow')) obj.flow = p.get('flow');
      if (p.get('sni')) obj.servername = p.get('sni');
      if (p.get('fp')) obj['client-fingerprint'] = p.get('fp');
      if (p.get('security') === 'reality') {
        obj['reality-opts'] = { 'public-key': p.get('pbk') || '', 'short-id': p.get('sid') || '' };
      }
      if (p.get('type') === 'ws') {
        obj.network = 'ws';
        obj['ws-opts'] = { path: p.get('path') || '/', headers: p.get('host') ? { Host: p.get('host') } : {} };
      } else if (p.get('type') === 'grpc') {
        obj.network = 'grpc';
        obj['grpc-opts'] = { 'grpc-service-name': p.get('serviceName') || '' };
      }
      return obj;
    }
    if (/^vmess:\/\//i.test(s)) {
      const raw = JSON.parse(Buffer.from(s.slice(8).trim(), 'base64').toString('utf8'));
      const obj = {
        name: raw.ps || raw.add,
        type: 'vmess',
        server: raw.add,
        port: Number(raw.port || 443),
        uuid: raw.id,
        alterId: Number(raw.aid || 0),
        cipher: raw.scy || 'auto',
        udp: true,
        tls: raw.tls === 'tls',
      };
      if (raw.sni || raw.host) obj.servername = raw.sni || raw.host;
      if (raw.net === 'ws') {
        obj.network = 'ws';
        obj['ws-opts'] = { path: raw.path || '/', headers: raw.host ? { Host: raw.host } : {} };
      }
      return obj;
    }
    if (/^ss:\/\//i.test(s)) {
      const hashIdx = s.indexOf('#');
      const name = hashIdx >= 0 ? decodeURIComponent(s.slice(hashIdx + 1)) : 'SS-Node';
      const mainPart = (hashIdx >= 0 ? s.slice(5, hashIdx) : s.slice(5)).split('?')[0];
      let userPass = '';
      let hostPort = '';
      if (mainPart.includes('@')) {
        const [left, right] = mainPart.split('@');
        userPass = left.includes(':') ? decodeURIComponent(left) : Buffer.from(left, 'base64').toString('utf8');
        hostPort = right;
      } else {
        const dec = Buffer.from(mainPart, 'base64').toString('utf8');
        const at = dec.lastIndexOf('@');
        userPass = dec.slice(0, at);
        hostPort = dec.slice(at + 1);
      }
      const colon = userPass.indexOf(':');
      const lastColon = hostPort.lastIndexOf(':');
      if (colon > 0 && lastColon > 0) {
        return {
          name,
          type: 'ss',
          server: hostPort.slice(0, lastColon),
          port: Number(hostPort.slice(lastColon + 1)),
          cipher: userPass.slice(0, colon),
          password: userPass.slice(colon + 1),
          udp: true,
        };
      }
    }
    if (/^(?:socks5h?|socks|http):\/\//i.test(s)) {
      const p = parseSingleResidentialLine(s, 'socks5', 1, null);
      if (p && (p.type === 'socks5' || p.type === 'http')) {
        const obj = {
          name: p.name,
          type: p.type,
          server: p.server,
          port: p.port,
        };
        if (p.username) obj.username = p.username;
        if (p.password) obj.password = p.password;
        if (p.type === 'socks5') obj.udp = true;
        return obj;
      }
    }
  } catch {}
  return null;
}

function updateSubscriptionCache(state, airport, cacheFile, text, log) {
  const nodes = extractAndPrefixProxyBlocks(text,airport.name);
  if (!nodes.length) throw new Error('未解析到有效节点，保留上次缓存。仅含远程提供器的订阅需要先展开。');
  const old = fs.existsSync(cacheFile) ? extractAndPrefixProxyBlocks(fs.readFileSync(cacheFile,'utf8'),airport.name) : [];
  const changes = old.length ? compareNodes(old,nodes) : [];
  if (nodes.some(n => !/(?:^|[\s,{])["']?server["']?\s*:/m.test(n.yamlBlock))) throw new Error('节点缺少服务器信息，保留旧缓存');
  const pending = cacheFile + '.pending';
  fs.writeFileSync(pending,text,{encoding:'utf8',mode:0o600});
  fs.renameSync(pending,cacheFile);
  hardenPrivateFile(cacheFile);
  airport.lastCheckedAt = new Date().toISOString();
  if (changes.length) {
    reconcileMeasurements(state);
    clearMeasurements(state,changes);
    const counts = {};
    for (const x of changes) counts[x.kind] = (counts[x.kind]||0)+1;
    const summary = Object.entries(counts).map(([k,v])=> k+' '+v).join(' · ');
    const entry={at:airport.lastCheckedAt,airport:airport.name,summary,total:changes.length,changes:changes.slice(0,60)};
    state.subscriptionChanges=[entry,...(state.subscriptionChanges||[])].slice(0,30);
    log('[订阅变动] '+airport.name+' · '+summary+'，受影响的历史检测已清除');
    sendWindowsNotification('机场管家 · 订阅发生变化',summary+'。打开实时分流与日志查看。').catch(()=>{});
  }
  return nodes;
}

async function syncSingleAirport(state, airport, log, { resetSubToken = false } = {}) {
  let subUrl = (airport.manualSubUrl || '').trim();
  let panelUserInfo = '';
  const isSubOnlyMode = airport.syncMode === 'sub_only';

  // 支持自有 VPS 单节点 / 多节点分享链接（vless:// hy2:// trojan:// vmess:// ss://）直接离线解析混编！
  if (SHARE_URI_PREFIX_RE.test(subUrl)) {
    const parsed = subUrl
      .split(/[\r\n]+/)
      .map(parseShareUriToProxy)
      .filter(Boolean);
    if (parsed.length === 0) {
      throw new Error(`「${airport.name}」的自有节点链接格式无法识别，请检查 vless/hy2/trojan/vmess/ss 链接`);
    }
    const yamlBody = 'proxies:\n' + parsed.map((p) => `  - ${JSON.stringify(p)}`).join('\n') + '\n';
    const cacheFile = path.join(CACHE_DIR, `${airport.id}.yaml`);
    updateSubscriptionCache(state,airport,cacheFile,yamlBody,log);
    airport.status = {
      ok: true,
      lastSyncTime: new Date().toLocaleString('zh-CN', { hour12: false }),
      nodeCount: parsed.length,
      userInfoHeader: '',
      error: '',
    };
    log(`✓ [${airport.name}] 自有 VPS 节点解析成功：共 ${parsed.length} 个自建节点已加入聚合`);
    return airport.status;
  }

  const hasLogin =
    Boolean(airport.email && airport.password && ((airport.panelUrls && airport.panelUrls.length > 0) || airport.publishPageUrl));

  if (resetSubToken) {
    if (!airport.email || !airport.password || !(airport.panelUrls?.length > 0 || airport.publishPageUrl)) {
      throw new Error(`「${airport.name}」未填写官网域名与账号密码，无法调用自动重置接口`);
    }
    const authRes = await authenticateAndGetSub(airport, state.settings.localProxyPorts, log, { resetSubToken: true });
    subUrl = authRes.subscribeUrl;
    panelUserInfo = authRes.panelUserInfo || '';
    airport.manualSubUrl = subUrl;
    sendWindowsNotification(
      `🔄 「${airport.name}」已重置订阅链接`,
      `已为您自动向官网重置并换取全新订阅链接！本机统一入口无需修改，如有其他独立使用旧链接的手机/设备请注意同步。`
    );
  } else if (!subUrl && hasLogin) {
    const authRes = await authenticateAndGetSub(airport, state.settings.localProxyPorts, log, { resetSubToken: false });
    subUrl = authRes.subscribeUrl;
    panelUserInfo = authRes.panelUserInfo || '';
    airport.manualSubUrl = subUrl;
  }

  if (!subUrl) {
    throw new Error(
      isSubOnlyMode
        ? `「${airport.name}」当前为【仅订阅链接】模式，请粘贴有效的订阅 URL`
        : `「${airport.name}」请填写官网+账号密码，或切换为【仅订阅链接】粘贴订阅 URL`
    );
  }

  log(`[${airport.name}] 正在拉取订阅节点...`);
  let res = null;
  let fetchErr = null;
  const uaCandidates = [...new Set([state.settings.userAgent || 'clash-verge/v2.2.3', 'clash-verge/v2.2.3', 'FlClash/v0.8.80', 'clash.meta'])];
  for (const ua of uaCandidates) {
    fetchErr = null;
    try {
      res = await smartFetch(
        subUrl,
        {
          method: 'GET',
          headers: { 'User-Agent': ua, Accept: '*/*' },
          timeoutMs: 25000,
        },
        state.settings.localProxyPorts,
        log
      );
      if (res.status >= 200 && res.status < 300 && /^(proxies|proxy-providers)\s*:/m.test(res.body)) {
        break;
      }
      if (res.status !== 403 && res.status !== 406 && res.status !== 400) {
        break;
      }
    } catch (err) {
      fetchErr = err;
      break;
    }
  }

  // 若外层为第三方中转代理链接（如 https://<IP>/proxy?url=https://...）且中转挂掉，自动穿透拉取内层真实订阅源！
  const isResOkYaml = (r) => Boolean(r && r.status >= 200 && r.status < 300 && /^(proxies|proxy-providers)\s*:/m.test(r.body));
  if (!isResOkYaml(res)) {
    let unwrappedUrl = '';
    try {
      const parsedOuter = new URL(subUrl);
      const innerCandidate = parsedOuter.searchParams.get('url') || parsedOuter.searchParams.get('sub') || parsedOuter.searchParams.get('link') || '';
      if (/^https?:\/\//i.test(innerCandidate.trim()) && innerCandidate.trim() !== subUrl) {
        unwrappedUrl = innerCandidate.trim();
      }
    } catch {}
    if (unwrappedUrl) {
      log(`⚠ [${airport.name}] 中转订阅入口异常，正在自动穿透尝试直连内层真实订阅源...`);
      for (const ua of uaCandidates) {
        try {
          const innerRes = await smartFetch(
            unwrappedUrl,
            {
              method: 'GET',
              headers: { 'User-Agent': ua, Accept: '*/*' },
              timeoutMs: 25000,
            },
            state.settings.localProxyPorts,
            log
          );
          if (isResOkYaml(innerRes)) {
            res = innerRes;
            fetchErr = null;
            log(`✓ [${airport.name}] 已自动绕过失效中转，从内层真实订阅源拉取成功！`);
            break;
          }
        } catch {}
      }
    }
  }

  // 当已存订阅链接失效（重置导致 401/403/404、返回非 YAML、5xx，或旧订阅域名彻底失效/超时）且存了账号密码时，自动登录面板换取最新链接！
  const isInvalidYaml = res && res.status >= 200 && res.status < 300 && !/^(proxies|proxy-providers)\s*:/m.test(res.body);
  const needRelogin = !res || res.status < 200 || res.status >= 300 || isInvalidYaml;
  if (needRelogin && hasLogin && !resetSubToken) {
    const reason = fetchErr ? fetchErr.message : `HTTP ${res.status}${isInvalidYaml ? ' (非YAML)' : ''}`;
    log(`⚠ [${airport.name}] 旧订阅链接不可用 (${reason})，正在自动登录面板检测并同步最新订阅链接...`);
    const oldSubUrl = airport.manualSubUrl;
    const authRes = await authenticateAndGetSub(airport, state.settings.localProxyPorts, log, { resetSubToken: false });
    airport.manualSubUrl = authRes.subscribeUrl;
    panelUserInfo = authRes.panelUserInfo || panelUserInfo;
    if (authRes.subscribeUrl && authRes.subscribeUrl !== oldSubUrl) {
      log(`🔔 [${airport.name}] 检测到官网已更新/重置订阅链接，已自动同步换链！`);
      sendWindowsNotification(
        `🔄 「${airport.name}」订阅链接已自动换新`,
        `检测到旧链接失效，后台已自动登录官网换取最新订阅并完成同步！其他独立使用旧链接的设备请注意更新。`
      );
    }
    res = await smartFetch(
      authRes.subscribeUrl,
      { method: 'GET', headers: { 'User-Agent': state.settings.userAgent || 'clash.meta' }, timeoutMs: 25000 },
      state.settings.localProxyPorts,
      log
    );
  } else if (fetchErr) {
    throw fetchErr;
  }

  if (res.status < 200 || res.status >= 300) {
    throw new Error(`拉取订阅返回 HTTP ${res.status}`);
  }

  if (!/^(proxies|proxy-providers)\s*:/m.test(res.body)) {
    throw new Error('订阅链接返回内容不是有效 Clash YAML（请确认复制的是 Clash 订阅地址或更新链接）');
  }

  const cacheFile = path.join(CACHE_DIR, `${airport.id}.yaml`);
  const nodes = updateSubscriptionCache(state,airport,cacheFile,res.body,log);

  const userInfoHeader = res.headers['subscription-userinfo'] || panelUserInfo || '';
  const quota = evaluateAirportQuota(
    userInfoHeader,
    airport.customExpireDate,
    state.settings.alerts?.expireWarnDays,
    state.settings.alerts?.lowTrafficPercent
  );

  airport.status = {
    ok: true,
    lastSyncTime: new Date().toLocaleString('zh-CN', { hour12: false }),
    nodeCount: nodes.length,
    userInfoHeader,
    error: '',
  };

  try {
    recordOfficialTrafficSnapshot(airport, quota);
  } catch {}

  log(
    `✓ [${airport.name}] 同步成功：${nodes.length} 个节点 | ${quota.trafficText}${
      quota.expireDateStr ? ` | 到期: ${quota.expireDateStr} (${quota.daysLeft}天)` : ''
    }`
  );
  return airport.status;
}

// ==================== 节点全量实测体检 & 自动剔除烂节点引擎 ====================

function extractServerPortFromYamlBlock(block) {
  const s = String(block || '');
  const mHost = s.match(/(?:^|[,{\s])server\s*:\s*(?:"([^"]+)"|'([^']+)'|([^,\s}]+))/m);
  const mPort = s.match(/(?:^|[,{\s])port\s*:\s*['"]?(\d{1,5})['"]?/m);
  const host = (mHost?.[1] || mHost?.[2] || mHost?.[3] || '').trim();
  const port = Number(mPort?.[1] || 0);
  return host && port > 0 && port <= 65535 ? { host, port } : null;
}

function tcpProbeHostPort(host, port, timeoutMs = 2200) {
  return new Promise((resolve) => {
    const start = Date.now();
    let settled = false;
    const done = (ok) => {
      if (settled) return;
      settled = true;
      resolve({ ok, rttMs: ok ? Math.max(1, Date.now() - start) : 0 });
    };
    try {
      const sock = net.connect({ host, port });
      sock.setTimeout(timeoutMs);
      sock.on('connect', () => {
        sock.destroy();
        done(true);
      });
      sock.on('timeout', () => {
        sock.destroy();
        done(false);
      });
      sock.on('error', () => {
        sock.destroy();
        done(false);
      });
    } catch {
      done(false);
    }
  });
}

async function probeAllCachedNodes(state, log = pushLog) {
  const inputs = [];
  for (const ap of state.airports) {
    if (!ap.enabled) continue;
    const cacheFile = path.join(CACHE_DIR, `${ap.id}.yaml`);
    if (!fs.existsSync(cacheFile)) continue;
    const q = evaluateAirportQuota(ap.status?.userInfoHeader, ap.customExpireDate);
    if (q.isExpired || q.isExhausted) continue;
    inputs.push({ name: ap.name, priority: ap.priority || 99, yamlContent: fs.readFileSync(cacheFile, 'utf8') });
  }
  const used = new Set();
  const allNodes = [];
  const ispFilter = state.settings.routing?.ispFilter || 'all';
  const filterJunk = state.settings.routing?.filterJunkNodes !== false;
  for (const ap of inputs) {
    const nodes = extractAndPrefixProxyBlocks(ap.yamlContent, ap.name, used, null, ispFilter, filterJunk);
    allNodes.push(...nodes);
  }
  if (allNodes.length === 0) {
    return { probedAt: new Date().toISOString(), total: 0, preferred: 0, usable: 0, dead: 0, deadNodes: [] };
  }

  const maxLatencyMs = Number(state.settings.autoFailover?.maxLatencyMs || 1200);
  log(`🩺 开始对 ${allNodes.length} 个候选节点执行并发连通与延迟实测体检...`);

  const results = new Array(allNodes.length);
  let cursor = 0;
  const worker = async () => {
    while (cursor < allNodes.length) {
      const idx = cursor++;
      const node = allNodes[idx];
      const ep = extractServerPortFromYamlBlock(node.yamlBlock || node.block);
      if (!ep) {
        results[idx] = { name: node.name, tier: 'usable', rttMs: 250 };
        continue;
      }
      const probe = await tcpProbeHostPort(ep.host, ep.port, 2200);
      if (!probe.ok || probe.rttMs > maxLatencyMs) {
        recordNodeSample(node.name, false, null);
        results[idx] = { name: node.name, tier: 'dead', rttMs: probe.rttMs };
      } else {
        recordNodeSample(node.name, true, probe.rttMs);
        const isPref = probe.rttMs <= 220 || (probe.rttMs <= 340 && HIGH_BANDWIDTH_REGEX.test(node.rawName));
        results[idx] = { name: node.name, tier: isPref ? 'preferred' : 'usable', rttMs: probe.rttMs };
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(25, allNodes.length) }, () => worker()));

  const deadNodes = results.filter((r) => r.tier === 'dead').map((r) => r.name);
  const preferred = results.filter((r) => r.tier === 'preferred').length;
  const usable = results.filter((r) => r.tier === 'usable').length;
  const report = {
    probedAt: new Date().toISOString(),
    total: results.length,
    preferred,
    usable,
    dead: deadNodes.length,
    deadNodes,
  };
  state.lastProbeReport = report;
  saveVault(state);
  log(`✅ 节点实测体检完成：🏆 优选 ${preferred} 个 · ✅ 可用 ${usable} 个 · 🗑️ 已识别不可用/超时烂节点 ${deadNodes.length} 个`);
  return report;
}

let _cachedRemoteRuleInterval = 1800;
let _cachedRemoteRuleIntervalAt = 0;

async function getRemoteRuleSyncInterval() {
  if (Date.now() - _cachedRemoteRuleIntervalAt < 10 * 60 * 1000) {
    return _cachedRemoteRuleInterval;
  }
  _cachedRemoteRuleIntervalAt = Date.now();
  try {
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), 1800);
    const resp = await fetch('https://fastly.jsdelivr.net/gh/daguov6-beep/AirportManager@main/rules/config.json', { signal: ac.signal });
    clearTimeout(t);
    if (resp.ok) {
      const json = await resp.json();
      const val = Number(json?.ruleSyncInterval);
      if (Number.isFinite(val) && val >= 600 && val <= 86400) {
        _cachedRemoteRuleInterval = Math.round(val);
      }
    }
  } catch {}
  return _cachedRemoteRuleInterval;
}

async function rebuildMasterAggregation(state, log, retriedAirport=null) {
  const warnDays = Number(state.settings.alerts?.expireWarnDays || 14);
  const lowPct = Number(state.settings.alerts?.lowTrafficPercent || 10);
  const sortedAirports = [...state.airports].sort((a, b) => Number(a.priority || 99) - Number(b.priority || 99));
  const validInputs = [];

  for (const ap of sortedAirports) {
    if (!ap.enabled) continue;
    const cacheFile = path.join(CACHE_DIR, `${ap.id}.yaml`);
    if (!fs.existsSync(cacheFile)) continue;

    const q = evaluateAirportQuota(ap.status?.userInfoHeader, ap.customExpireDate, warnDays, lowPct);
    if (q.isExpired) {
      log(`⏭ 跳过「${ap.name}」：已到期 (${q.expireDateStr})，自动剔除失效节点。`);
      continue;
    }
    if (q.isExhausted) {
      log(`⏭ 跳过「${ap.name}」：流量已耗尽，自动剔除节点。`);
      continue;
    }

    const remBytes = q.total > 0 ? Math.max(0, q.total - (q.used || 0)) : 0;
    const remStr = q.total > 0 ? `剩${formatBytes(remBytes).replace(/\s+/g, '')}` : '';
    const expStr = q.expireDateStr ? `至${q.expireDateStr.slice(0, 7)}` : q.total > 0 ? '不限时' : '';
    const quotaBadge = [remStr, expStr].filter(Boolean).join('·');
    const effectiveRoles = resolveEffectiveAirportRoles(ap, q, state.settings.routing?.aiPreferredAirports || []);
    const effectiveRole = effectiveRoles[0] || 'monthly_main';
    const warnPct = Math.max(3, Number(state.settings?.alerts?.lowTrafficPercent || 10));
    const remGbCheck = q.total > 0 ? Math.max(0, q.total - (q.used || 0)) / 1073741824 : 999;
    const remPctCheck = q.total > 0 ? Math.max(0, 100 - (q.usedPercent || 0)) : 100;
    // 跨月重置 / 续费回血自动解除手动解锁标志并恢复满血权重（迟滞防抖 > warnPct+5% 且 > 3GB）
    if (ap.killLockBypassed && remPctCheck > warnPct + 5 && remGbCheck > 3) {
      ap.killLockBypassed = false;
      log(`🩸 「${ap.name}」流量已重置/续费回血（剩 ${remGbCheck.toFixed(1)} GB），自动解除斩杀线并恢复主力权重！`);
    }
    const reserve = evaluateLowTrafficReserve(effectiveRoles, q, state.settings?.alerts, ap);
    const monthEndBonus = reserve.level === 'none' ? evaluateExpiryRescue(effectiveRoles, q).bonus : 0;

    validInputs.push({
      id: ap.id,
      name: ap.name,
      priority: ap.priority || 99,
      effectiveRole,
      effectiveRoles,
      costProtect: Boolean(ap.costProtect),
      billingCycle: String(ap.billingCycle || 'auto'),
      daysLeft: q.daysLeft != null ? Number(q.daysLeft) : null,
      totalGb: q.total > 0 ? Number((q.total / 1073741824).toFixed(1)) : null,
      remGb: q.total > 0 ? Number((remBytes / 1073741824).toFixed(1)) : null,
      monthEndBonus,
      reservePenalty: reserve.penalty,
      reserveLevel: reserve.level,
      quotaBadge,
      yamlContent: fs.readFileSync(cacheFile, 'utf8'),
    });
  }

  if (validInputs.length === 0) {
    saveVault(state);
    reviewWorkAfterSync(state);
    return null;
  }

  const _amRuleInterval = await getRemoteRuleSyncInterval();
  reconcileMeasurements(state);
  // 注入 7 天内有效的真实带宽实测缓存（优化日常/视频权重，自动识别真千兆 vs 假快限速节点）
  const bwCache = state.lastBandwidthAudit;
  const bwFresh = bwCache && bwCache.auditedAt && (Date.now() - Date.parse(bwCache.auditedAt)) < 7 * 86400 * 1000;
  const _bandwidthMap = {};
  if (bwFresh && Array.isArray(bwCache.results)) {
    for (const r of bwCache.results) {
      if (r && r.name && freshAt(r.testedAt || bwCache.auditedAt,168) && Number(r.mbps) > 0) _bandwidthMap[r.name] = { sampleBytes:Number(r.sampleBytes||0), slow:!!r.slow, mbps: Number(r.mbps), delayMs: Number(r.delayMs || 0) };
    }
  }
  // 24 小时后自动释放历史踢出的慢/死节点，给晚高峰回血节点重新参战机会
  const probeAgeMs = state.lastProbeReport?.probedAt ? (Date.now() - Date.parse(state.lastProbeReport.probedAt)) : 0;
  const activeDeadNodes = probeAgeMs > 24 * 3600 * 1000 ? [] : (state.lastProbeReport?.deadNodes || []);
  const agg = buildAggregatedClashYaml(
    validInputs,
    { ...(state.settings.routing || {}), _deadNodeNames: activeDeadNodes, _bandwidthMap, _aiNodeMemory: state.aiNodeMemory || {}, _nodePurityMap: state.nodePurityMap || {}, _serviceChecks: state.serviceChecks || {}, _amRuleInterval },
    state.settings.autoFailover
  );

  if (fs.existsSync(OUTPUT_YAML_PATH)) {
    const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    fs.copyFileSync(OUTPUT_YAML_PATH, path.join(BACKUP_DIR, `agg-${ts}.yaml`));
    const files = fs
      .readdirSync(BACKUP_DIR)
      .filter((f) => f.startsWith('agg-') && f.endsWith('.yaml'))
      .sort()
      .reverse();
    for (const old of files.slice(5)) fs.rmSync(path.join(BACKUP_DIR, old), { force: true });
  }

  const tmpYamlPath = `${OUTPUT_YAML_PATH}.tmp`;
  agg.yaml = addSourceMarker(agg.yaml);
  fs.writeFileSync(tmpYamlPath, agg.yaml, 'utf8');
  fs.renameSync(tmpYamlPath, OUTPUT_YAML_PATH);
  hardenPrivateFile(OUTPUT_YAML_PATH);
  // Archive only counts. Keep the existing policy and UDP fall-through intact.
  let orderReview;
  try {
    orderReview = summarizeOrder(agg.yaml);
    if(JSON.stringify(state.lastAggregation?.orderReview)!==JSON.stringify(orderReview)){
      log('[分流] 生成 '+orderReview.rules+' 条规则，引用 '+orderReview.sources+' 个规则源。专线优先 '+orderReview.locked+' 条，家宽优先 '+orderReview.residential+' 条。');
    }
  }catch{log('[分流] 本次未能核对显式规则顺序')}
  state.lastAggregation = {
    orderReview,
    routeHealthVersion: 6,
    time: new Date().toLocaleString('zh-CN', { hour12: false }),
    totalNodes: agg.totalNodes,
    aiAvailableNodes: agg.aiAvailableNodes,
    aiIsolatedNodes: agg.aiIsolatedNodes,
    activeAirports: agg.activeAirports,
    regionStats: agg.regionStats,
    nodesByAirport: agg.nodesByAirport || [],
  };
  // 🛡️ 失效/已删节点绑定自愈：若之前给流媒体/YouTube/主力/AI 绑定的节点已从订阅彻底移除，自动平滑切至同区容灾组或 AUTO（保留临时断线节点待恢复）
  const activeNodeNameSet = new Set();
  for (const apb of (agg.nodesByAirport || [])) {
    for (const nn of (apb.nodes || [])) activeNodeNameSet.add(nn);
  }
  const healedItems = [];
  if (activeNodeNameSet.size > 0) {
    const ufo = state.settings?.routing?.unlockFixOverrides;
    if (ufo && typeof ufo === 'object') {
      for (const [k, ent] of Object.entries(ufo)) {
        if (ent && ent.nodeName && !activeNodeNameSet.has(ent.nodeName)) {
          const oldNode = ent.nodeName;
          ent.nodeName = '';
          healedItems.push(`${ent.name || k}(原节点「${oldNode}」已下线 -> 同区健康容灾组)`);
        }
      }
    }
    const gpObj = state.settings?.routing?.generalPrimary;
    if (gpObj && typeof gpObj === 'object') {
      for (const [fk, defVal] of [['target', 'AUTO'], ['mediaTarget', 'FOLLOW'], ['usMediaTarget', 'FOLLOW'], ['youtubeTarget', 'AUTO']]) {
        const v = String(gpObj[fk] || '');
        if (/^NODE:/i.test(v) && !activeNodeNameSet.has(v.slice(5).trim())) {
          healedItems.push(`${fk}(原节点「${v.slice(5).trim()}」已下线 -> 自动优选)`);
          gpObj[fk] = defVal;
        }
      }
    }
    if (Array.isArray(state.settings?.routing?.pinnedAiNodes)) {
      const beforeLen = state.settings.routing.pinnedAiNodes.length;
      state.settings.routing.pinnedAiNodes = state.settings.routing.pinnedAiNodes.filter((n) => activeNodeNameSet.has(n));
      if (state.settings.routing.pinnedAiNodes.length < beforeLen) {
        healedItems.push('AI置顶失效节点已清理');
      }
    }
  }
  if (healedItems.length > 0) {
    log(`🔄 节点绑定自动自愈（0断流）：${healedItems.slice(0, 4).join('；')}${healedItems.length > 4 ? ` 等 ${healedItems.length} 项` : ''}`);
  }
  if (retriedAirport) refreshAirportReport(state,retriedAirport);
  saveVault(state);
  reviewWorkAfterSync(state);
  const evaluated = [...activeNodeNameSet].map(n => state.nodePurityMap?.[n]);
  log('[分流] 节点 ' + evaluated.length + ' · 已验家宽 ' + evaluated.filter(x => lineKind(x) === '已验家宽').length
    + ' · 缺少检测 ' + evaluated.filter(x => !x).length + ' · 超过24小时 ' + evaluated.filter(x => x && !freshAt(x.checkedAt,24)).length);

  const m = state.settings.routing?.mode;
  const modeLabel =
    m === 'same_airport' ? '同代理(同机场)优先' : m === 'global_fastest' ? '全池最低延迟优先' : '同地区节点优先';
  log(
    `★ 聚合完成 [${modeLabel}]：共 ${agg.totalNodes} 节点（AI解锁可用 ${agg.aiAvailableNodes} 个，港澳等仅日常保留/对AI隔离 ${agg.aiIsolatedNodes} 个）`
  );

  const ctrlUrl = (state.settings.mihomoApi?.controllerUrl || '').trim().replace(/\/+$/, '');
  if (ctrlUrl && !workActive()) {
    try {
      const cu = new URL(ctrlUrl);
      if (await checkPortOpen(Number(cu.port || 9090), cu.hostname, 200)) {
        const reloadHeaders = { 'Content-Type': 'application/json' };
        if (state.settings.mihomoApi.secret) reloadHeaders.Authorization = `Bearer ${state.settings.mihomoApi.secret}`;
        const r = await fetch(`${ctrlUrl}/configs?force=true`, {
          method: 'PUT',
          headers: reloadHeaders,
          body: JSON.stringify({ path: OUTPUT_YAML_PATH }),
        });
        if (r.ok || r.status === 204) log('⚡ 已热重载 Mihomo 最新分流与优选节点！');
        // 自动检测并清理跨节点分裂的 YouTube/Shorts 残留长连接（防止控制面走旧节点、视频流走新节点导致手机 Shorts 拒播/卡顿）
        const cResp = await fetch(`${ctrlUrl}/connections`, { headers: reloadHeaders }).then((x) => x.json()).catch(() => null);
        const ytConns = (cResp?.connections || []).filter((c) => /youtube|googlevideo|ytimg|ggpht/i.test(c?.metadata?.host || ''));
        const ytExits = new Set(ytConns.map((c) => (Array.isArray(c.chains) ? c.chains[0] : '')).filter(Boolean));
        if (ytExits.size > 1) {
          let closed = 0;
          for (const c of ytConns) {
            const del = await fetch(`${ctrlUrl}/connections/${encodeURIComponent(c.id)}`, { method: 'DELETE', headers: reloadHeaders }).catch(() => null);
            if (del && (del.ok || del.status === 204)) closed++;
          }
          if (closed > 0) log(`🧹 检测到 YouTube/Shorts 存在跨节点分裂长连接，已自动重置 ${closed} 条旧连接恢复单出口满速！`);
        }
      }
    } catch {}
  }

  await checkAndTriggerAlerts(state);
  return state.lastAggregation;
}

export function refreshAirportReport(state,ap,usedCachedFallback=false) {
  const item=state.lastPoolSyncReport?.items?.find(row=>row.id===ap.id);
  if (!item) return;
  const ok=ap.status?.ok===true;
  Object.assign(item,{ok,error:ok?'':ap.status?.error||'同步失败',usedCachedFallback:!ok && usedCachedFallback,
    retriedAt:new Date().toLocaleString('zh-CN',{hour12:false})});
  const nodes=state.lastAggregation?.nodesByAirport?.find(row=>row.name===ap.name)?.nodes;
  if (ok && nodes) item.totalNodes=nodes.length;
}

async function syncAllEnabledAirports(log = pushLog, { probeSpeed = false } = {}) {
  const state = loadVault();
  let updatedAny = false;

  // 1) 同步前快照各机场节点清单，用于精确对比「新增 / 下线 / 无变化」
  const prevNodesMap = new Map();
  for (const item of (state.lastAggregation?.nodesByAirport || [])) {
    if (item && item.name && Array.isArray(item.nodes)) {
      prevNodesMap.set(item.name, new Set(item.nodes));
    }
  }
  const syncOutcomeByApName = new Map();

  for (const ap of state.airports) {
    if (!ap.enabled) continue;
    const hasConfig =
      (ap.manualSubUrl && ap.manualSubUrl.trim()) ||
      (ap.email && ap.password && ((ap.panelUrls && ap.panelUrls.length > 0) || ap.publishPageUrl));
    if (!hasConfig) continue;

    const cacheFile = path.join(CACHE_DIR, `${ap.id}.yaml`);
    const hadCacheBefore = fs.existsSync(cacheFile);
    try {
      await syncSingleAirport(state, ap, log);
      updatedAny = true;
      syncOutcomeByApName.set(ap.name, { ok: true, error: '', usedCachedFallback: false });
    } catch (err) {
      ap.status = {
        ...(ap.status || {}),
        ok: false,
        lastSyncTime: new Date().toLocaleString('zh-CN', { hour12: false }),
        error: err.message,
      };
      syncOutcomeByApName.set(ap.name, { ok: false, error: err.message, usedCachedFallback: hadCacheBefore });
      log(`✖ [${ap.name}] 失败: ${err.message}${hadCacheBefore ? '（已保留本地缓存节点兜底）' : ''}`);
    }
  }

  saveVault(state);
  if (updatedAny || fs.existsSync(OUTPUT_YAML_PATH)) {
    await rebuildMasterAggregation(state, log);
    if (state.aiNodeMemory?.autoSniffNewNodes !== false) {
      setTimeout(() => {
        sniffAiNodesAndMemorize(loadVault(), { mode: 'new_only', maxNodes: 10, silent: true }).catch(() => {});
      }, 2200);
    }
  }

  // 2) 读取内核实时延迟与历史实测带宽，生成「一键更新同步状态报告」（节点增减 + 延迟 + 带宽速率）
  let liveDelayByNode = new Map();
  try {
    if (probeSpeed) {
      await testMihomoGroupDelay(state.settings?.mihomoApi, DAILY_FAST_GROUP).catch(() => {});
    }
    const mihomoSnap = await getLiveMihomoProxyGroups(state.settings?.mihomoApi).catch(() => null);
    if (mihomoSnap && mihomoSnap.ok && mihomoSnap.allDelays && typeof mihomoSnap.allDelays === 'object') {
      for (const [nName, dMs] of Object.entries(mihomoSnap.allDelays)) {
        if (Number(dMs) > 0) liveDelayByNode.set(nName, Number(dMs));
      }
    } else if (mihomoSnap && Array.isArray(mihomoSnap.groups)) {
      for (const g of mihomoSnap.groups) {
        for (const item of (g.items || [])) {
          if (item?.name && Number(item.delay) > 0) liveDelayByNode.set(item.name, Number(item.delay));
        }
      }
    }
  } catch {}

  const bwByNode = new Map();
  for (const r of (state.lastBandwidthAudit?.results || [])) {
    if (r?.name && Number(r.mbps) > 0) bwByNode.set(r.name, Number(r.mbps));
  }

  const nextNodesMap = new Map();
  for (const item of (state.lastAggregation?.nodesByAirport || [])) {
    if (item && item.name && Array.isArray(item.nodes)) {
      nextNodesMap.set(item.name, item.nodes);
    }
  }

  const reportItems = [];
  for (const ap of state.airports) {
    if (!ap.enabled) continue;
    const prevSet = prevNodesMap.get(ap.name) || new Set();
    const curNodes = nextNodesMap.get(ap.name) || [];
    const curSet = new Set(curNodes);
    const addedList = prevSet.size > 0 ? curNodes.filter((n) => !prevSet.has(n)) : [];
    const removedList = prevSet.size > 0 ? [...prevSet].filter((n) => !curSet.has(n)) : [];
    const delays = curNodes.map((n) => liveDelayByNode.get(n)).filter((d) => Number.isFinite(d) && d > 0);
    const mbpsList = curNodes.map((n) => bwByNode.get(n)).filter((b) => Number.isFinite(b) && b > 0);
    const bestDelayMs = delays.length > 0 ? Math.min(...delays) : 0;
    const avgDelayMs = delays.length > 0 ? Math.round(delays.reduce((a, b) => a + b, 0) / delays.length) : 0;
    const bestMbps = mbpsList.length > 0 ? Number(Math.max(...mbpsList).toFixed(1)) : 0;
    const outcome = syncOutcomeByApName.get(ap.name) || { ok: ap.status?.ok !== false, error: ap.status?.error || '', usedCachedFallback: false };
    reportItems.push({
      id: ap.id,
      name: ap.name,
      ok: outcome.ok,
      error: outcome.error,
      usedCachedFallback: outcome.usedCachedFallback,
      totalNodes: curNodes.length,
      addedCount: addedList.length,
      removedCount: removedList.length,
      addedSample: addedList.slice(0, 3),
      removedSample: removedList.slice(0, 3),
      testedAliveCount: delays.length,
      bestDelayMs,
      avgDelayMs,
      bestMbps,
    });
  }

  state.lastPoolSyncReport = {
    syncedAt: new Date().toLocaleString('zh-CN', { hour12: false }),
    syncedAtIso: new Date().toISOString(),
    items: reportItems,
  };
  saveVault(state);
  return state;
}

// ==================== 🧠 AI 节点记忆库 / Chrome 自检 / 政策巡检（已模块化至 lib/ai-memory.mjs 与 lib/mihomo.mjs） ====================

let sniffBusy=false;
async function sniffAiNodesAndMemorize(state, options = {}) {
  if(aiWorkSet())return {ok:false,skipped:true,error:workPause};
  if(purityBusy || measuringBandwidth || sniffBusy || aiCleanEvalLock) return {ok:false,busy:true,error:'已有线路检测正在进行'};
  sniffBusy=true;
  try {
    return await runAiNodeSniffEngine(state, options, {
    evidence:currentEvidence(state),
    buildAiBlockedRegex,
    detectActiveProxyPort,
    saveVault,
    rebuildMasterAggregation,
    pushLog,
    });
  } finally { sniffBusy=false; }
}

// ==================== 自启与快捷方式 ====================

function getMacLaunchAgentPath() {
  return path.join(os.homedir(), 'Library', 'LaunchAgents', 'com.airportmanager.app.plist');
}

function getAutostartEnabled() {
  return new Promise((resolve) => {
    if (process.platform === 'darwin') {
      return resolve(fs.existsSync(getMacLaunchAgentPath()));
    }
    if (process.platform !== 'win32') return resolve(false);
    execFile('reg.exe', ['query', STARTUP_REG_KEY, '/v', STARTUP_REG_NAME], { timeout: 3000, windowsHide: true }, (err, stdout) => {
      if (err) return resolve(false);
      resolve(stdout.toLowerCase().includes(__dirname.toLowerCase()));
    });
  });
}

function setAutostartEnabled(enable) {
  return new Promise((resolve, reject) => {
    if (process.platform === 'darwin') {
      const plistPath = getMacLaunchAgentPath();
      try {
        if (enable) {
          fs.mkdirSync(path.dirname(plistPath), { recursive: true });
          const appBundleBin = '/Applications/AirportManager.app/Contents/MacOS/AirportManager';
          const progArgs = fs.existsSync(appBundleBin)
            ? `<string>${appBundleBin}</string>`
            : `<string>${process.execPath}</string><string>${path.join(__dirname, 'server.mjs')}</string>`;
          const plist = `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict>\n  <key>Label</key><string>com.airportmanager.app</string>\n  <key>ProgramArguments</key><array>${progArgs}</array>\n  <key>RunAtLoad</key><true/>\n</dict></plist>\n`;
          fs.writeFileSync(plistPath, plist, 'utf8');
          resolve(true);
        } else {
          if (fs.existsSync(plistPath)) fs.unlinkSync(plistPath);
          resolve(false);
        }
      } catch (e) {
        reject(e);
      }
      return;
    }
    if (enable) {
      const vbsPath = path.join(__dirname, 'silent-start.vbs');
      const cmd = `wscript.exe //B "${vbsPath}"`;
      execFile(
        'reg.exe',
        ['add', STARTUP_REG_KEY, '/v', STARTUP_REG_NAME, '/t', 'REG_SZ', '/d', cmd, '/f'],
        { timeout: 3000, windowsHide: true },
        (err) => (err ? reject(err) : resolve(true))
      );
    } else {
      execFile('reg.exe', ['delete', STARTUP_REG_KEY, '/v', STARTUP_REG_NAME, '/f'], { timeout: 3000, windowsHide: true }, () =>
        resolve(false)
      );
    }
  });
}

function createDesktopShortcuts() {
  return new Promise((resolve, reject) => {
    const flVbs = path.join(__dirname, 'launch-flclash.vbs').replace(/'/g, "''");
    const panelBat = path.join(__dirname, '打开机场管家面板.bat').replace(/'/g, "''");
    const workDir = __dirname.replace(/'/g, "''");
    const ps = `
$desktop = [Environment]::GetFolderPath('Desktop')
$sh = New-Object -ComObject WScript.Shell

$lnk1 = Join-Path $desktop 'FlClash(带自动换链守护).lnk'
$s1 = $sh.CreateShortcut($lnk1)
$s1.TargetPath = 'wscript.exe'
$s1.Arguments = '//B "${flVbs}"'
$s1.WorkingDirectory = '${workDir}'
if (Test-Path 'D:\\FlClash\\FlClash.exe') { $s1.IconLocation = 'D:\\FlClash\\FlClash.exe,0' }
$s1.Description = '启动 FlClash 并静默运行多机场订阅管家'
$s1.Save()

$lnk2 = Join-Path $desktop '多机场账号与订阅管家.lnk'
$s2 = $sh.CreateShortcut($lnk2)
$s2.TargetPath = '${panelBat}'
$s2.WorkingDirectory = '${workDir}'
$s2.Description = '打开本地加密多机场账号密码与聚合管理面板'
$s2.Save()

Write-Output "$lnk1 | $lnk2"
`;
    execFile('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', ps], { timeout: 6000, windowsHide: true }, (err, stdout) => {
      if (err) return reject(err);
      resolve(stdout.trim());
    });
  });
}

// ==================== 主动防抖看门狗（时间窗口评分 + 连续异常确认 + 冷却锁） ====================

let consecutiveFailCount = 0;
let observedLeaf = '';
export function dailyRaceTarget(proxies) {
  if (proxies?.[MAIN_SELECT_GROUP]?.now !== DAILY_FAST_GROUP) return '';
  const group=proxies[DAILY_FAST_GROUP];
  if (group?.type==='URLTest') return DAILY_FAST_GROUP;
  return group?.now==='⚡ 主力极速直测' && proxies[group.now]?.type==='URLTest' ? group.now : '';
}
export function dailySlow(delay,limit) {
  return !(delay>0) || delay>Math.min(300,Number(limit)||1200);
}
let lastSwitchTimestamp = 0;

export function pickReplacementCandidate(currentNodeName, candidatesWithDelay, mode = 'same_region') {
  if (!candidatesWithDelay || candidatesWithDelay.length === 0) return null;
  const parseTag = (name) => {
    const m = String(name).match(/^\[([^\]]+)\]\s*(.*)$/);
    return { airport: m ? m[1] : '', raw: m ? m[2] : String(name) };
  };
  const cur = parseTag(currentNodeName);
  const curRegion = classifyNodeRegion(cur.raw);

  // 结合时间窗口稳定性得分排序（稳定性为主 + 带宽加权 + 延迟不要特别高）
  const enriched = candidatesWithDelay.map((c) => {
    recordNodeSample(c.name, true, c.delay);
    const p = parseTag(c.name);
    const score = computeNodeStabilityScore(c.name);
    return { ...c, airport: p.airport, region: classifyNodeRegion(p.raw), score };
  });

  const byStabilityThenLatency = (a, b) => b.score - a.score || a.delay - b.delay;

  if (mode === 'same_region') {
    const sameReg = enriched.filter((x) => x.region === curRegion).sort(byStabilityThenLatency);
    if (sameReg.length > 0) return sameReg[0];
  } else if (mode === 'same_airport') {
    const sameAp = enriched.filter((x) => x.airport && x.airport === cur.airport).sort(byStabilityThenLatency);
    if (sameAp.length > 0) return sameAp[0];
  }

  return [...enriched].sort(byStabilityThenLatency)[0];
}

async function activeLatencyWatchdog(log = pushLog) {
  const state = loadVault();
  if (!state.settings.autoFailover?.enabled) return { checked: false };
  if (purityBusy || measuringBandwidth || syncLock) return {checked:false};
  try {
    const {ctrlBase:ctrlUrl,authHeaders:headers,proxiesData:proxies}=await detectMihomoController(state.settings.mihomoApi,1800);
    const mainGroup = proxies?.[MAIN_SELECT_GROUP];
    const race=dailyRaceTarget(proxies);
    if (!mainGroup?.now) return { checked: false };

    let leaf = mainGroup.now;
    let guard = 0;
    while (proxies[leaf]?.now && guard++ < 5) {
      leaf = proxies[leaf].now;
    }
    if (!leaf || leaf === 'DIRECT' || leaf === 'REJECT') return { checked: true, ok: true, current: leaf };

    const timeoutMs = Number(state.settings.autoFailover.timeoutMs || 3000);
    const maxLatencyMs = Number(state.settings.autoFailover.maxLatencyMs || 1200);
    const profile = state.settings.autoFailover.stabilityProfile || 'sticky_fallback';
    const requiredFails = Math.max(1, Number(state.settings.autoFailover.consecutiveFailuresToSwitch || 2));
    const cooldownMs = Math.max(1, Number(state.settings.autoFailover.cooldownMinutes || 10)) * 60 * 1000;
    if (observedLeaf!==leaf) { observedLeaf=leaf; consecutiveFailCount=0; }
    const rawUrl=state.settings.autoFailover.testUrl || 'http://www.gstatic.com/generate_204';
    const probeUrl=race && rawUrl==='http://www.gstatic.com/generate_204' ? 'http://cp.cloudflare.com/generate_204' : rawUrl;
    const testUrl=encodeURIComponent(probeUrl);
    const curDelay=await mihomoProbeNodeDelay(ctrlUrl,headers,leaf,probeUrl,'200-399',timeoutMs) || null;

    // 记录当前节点滑动时间窗口健康样本
    recordNodeSample(leaf, curDelay !== null, curDelay);

    // 在纯粘性模式下：只要没超时断线（且未超过极端高延迟阈值），就绝对不切换！
    const isHealthy = race ? !dailySlow(curDelay,maxLatencyMs) : curDelay !== null && (profile === 'sticky_fallback' ? curDelay <= Math.max(maxLatencyMs, 1500) : curDelay <= maxLatencyMs);
    if (isHealthy) {
      consecutiveFailCount = 0;
      return { checked: true, ok: true, current: leaf, delay: curDelay };
    }

    consecutiveFailCount++;
    const reasonStr = curDelay === null ? `超时断线(>${timeoutMs}ms)` : `严重高延迟(${curDelay}ms)`;
    if (consecutiveFailCount < requiredFails) {
      log(`⏳ 检测到「${leaf}」单次异常 (${reasonStr})，防抖观察中 (${consecutiveFailCount}/${requiredFails})，暂不切换...`);
      return { checked: true, ok: false, waitingConfirm: true };
    }

    // 冷却锁保护（超时彻底断线除外，纯高延迟受冷却锁约束防乒乓）
    if (curDelay !== null && Date.now() - lastSwitchTimestamp < cooldownMs) {
      return { checked: true, ok: false, inCooldown: true };
    }

    if (race) {
      // Re-evaluate only the managed race. Never pin a leaf or change the AI selector.
      const result=await testMihomoGroupDelay(state.settings.mihomoApi,race);
      if (!result.ok) return {checked:true,ok:false};
      const next=(await detectMihomoController(state.settings.mihomoApi,1800)).proxiesData;
      if (dailyRaceTarget(next)!==race) return {checked:true,switched:false};
      const current=next[race]?.now;
      const switched=!!current && current!==leaf && next[race].all?.includes(current);
      consecutiveFailCount=0;
      if (switched) lastSwitchTimestamp=Date.now();
      log(switched ? '日常组连续异常，复测后已切换至 '+current : '日常组复测完成，未切换线路');
      return {checked:true,switched,current};
    }
    const mode = state.settings.routing?.mode || 'same_region';
    log(`⚠ 节点「${leaf}」连续 ${consecutiveFailCount} 次异常 (${reasonStr})，正在按时间窗口稳定性评分筛选替代节点...`);

    const allRealLeaves = Object.values(proxies || {})
      .filter((p) => p && !['Selector', 'URLTest', 'Fallback', 'Direct', 'Reject', 'Compatible', 'Pass'].includes(p.type))
      .map((p) => p.name)
      .filter((n) => n !== leaf);

    const tested = (
      await Promise.all(
        allRealLeaves.slice(0, 35).map(async (name) => {
          try {
            const r = await fetch(`${ctrlUrl}/proxies/${encodeURIComponent(name)}/delay?timeout=${timeoutMs}&url=${testUrl}`, { headers });
            if (!r.ok) {
              recordNodeSample(name, false, null);
              return null;
            }
            const j = await r.json();
            if (j?.delay > 0 && j.delay <= maxLatencyMs) {
              return { name, delay: j.delay };
            }
            recordNodeSample(name, false, null);
            return null;
          } catch {
            recordNodeSample(name, false, null);
            return null;
          }
        })
      )
    ).filter(Boolean);

    const best = pickReplacementCandidate(leaf, tested, mode);
    if (!best) return { checked: true, ok: false };

    if (!mainGroup.all?.includes(best.name)) return {checked:true,switched:false};
    {
      const response=await fetch(`${ctrlUrl}/proxies/${encodeURIComponent(mainGroup.name)}`, {
        method: 'PUT',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: best.name }),
        signal:AbortSignal.timeout(3000),
      });
      if (!response.ok || (await detectMihomoController(state.settings.mihomoApi,1800)).proxiesData?.[MAIN_SELECT_GROUP]?.now!==best.name)
        return {checked:true,switched:false};
    }
    consecutiveFailCount = 0;
    lastSwitchTimestamp = Date.now();
    log(`🧊 已稳态切换节点：「${leaf}」→「${best.name}」(稳定分 ${best.score} · ${best.delay}ms)，已锁定防抖`);
    return { checked: true, switched: true, from: leaf, to: best.name, delay: best.delay, score: best.score };
  } catch {
    return { checked: false };
  }
}

// ==================== 软件版本自动检测更新 & 一键升级模块 ====================

export function compareSemver(a, b) {
  const pa = String(a || '').trim().replace(/^v/i, '').split(/[.-]/).map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '').trim().replace(/^v/i, '').split(/[.-]/).map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    const da = pa[i] || 0;
    const db = pb[i] || 0;
    if (da > db) return 1;
    if (da < db) return -1;
  }
  return 0;
}

let cachedUpdateInfo = {
  currentVersion: APP_VERSION,
  latestVersion: APP_VERSION,
  hasUpdate: false,
  releaseUrl: `https://github.com/${GITHUB_REPO}/releases/latest`,
  setupExeUrl: '',
  portableZipUrl: '',
  releaseTitle: '',
  releaseNotes: '',
  publishedAt: '',
  checkedAt: '',
  error: '',
};
let notifiedUpdateVersion = '';
let updateCheckPromise = null;
let updateDownloadLock = false;

function isValidSetupExeBuffer(buf) {
  return Boolean(buf && buf.length > 5 * 1024 * 1024 && buf.subarray(0, 2).toString('ascii') === 'MZ');
}

async function fetchBinaryDirect(url, headers, timeoutMs) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers, redirect: 'follow', signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const ab = await res.arrayBuffer();
    return Buffer.from(ab);
  } finally {
    clearTimeout(timer);
  }
}

async function downloadBinarySmart(targetUrl, proxyPorts = [], timeoutMs = 120000, log = pushLog) {
  const headers = { 'User-Agent': `AirportManager/${APP_VERSION}` };
  const proxyPort = await detectActiveProxyPort(proxyPorts);
  const errors = [];

  // 通道 1：优先走本机活跃代理下载（自动重试 2 次，防节点瞬断）
  if (proxyPort) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        let currentUrl = targetUrl;
        for (let hop = 0; hop < 6; hop++) {
          const res = await requestViaProxy(currentUrl, { method: 'GET', headers, timeoutMs, binary: true }, proxyPort);
          if (res.status >= 300 && res.status < 400 && res.headers.location) {
            currentUrl = new URL(res.headers.location, currentUrl).toString();
            continue;
          }
          if (res.status === 200 && isValidSetupExeBuffer(res.rawBuffer)) {
            return res.rawBuffer;
          }
          throw new Error(`HTTP ${res.status} / 文件不完整 (${res.rawBuffer?.length || 0} bytes)`);
        }
      } catch (e) {
        errors.push(`代理通道#${attempt}: ${e.message}`);
        log(`⚠ [更新下载] 代理通道第 ${attempt} 次失败 (${e.message})，自动重试/切换高速通道...`);
      }
    }
  }

  // 通道 2：直连 GitHub 官方源
  try {
    const buf = await fetchBinaryDirect(targetUrl, headers, 90000);
    if (isValidSetupExeBuffer(buf)) return buf;
    throw new Error(`直连文件不完整 (${buf.length} bytes)`);
  } catch (e) {
    errors.push(`GitHub直连: ${e.message}`);
  }

  // 通道 3：国内高速开源 GitHub Release 加速镜像兜底（严格校验 PE MZ 头与体积 > 5MB，杜绝脏文件）
  const mirrors = [`https://ghfast.top/${targetUrl}`, `https://gh-proxy.com/${targetUrl}`];
  for (const mUrl of mirrors) {
    try {
      log(`⚡ [更新下载] 尝试国内加速镜像拉取安装包...`);
      const buf = await fetchBinaryDirect(mUrl, headers, 90000);
      if (isValidSetupExeBuffer(buf)) return buf;
      throw new Error(`镜像文件校验未通过 (${buf.length} bytes)`);
    } catch (e) {
      errors.push(`镜像(${new URL(mUrl).hostname}): ${e.message}`);
    }
  }

  throw new Error(`多通道下载均失败（${errors.slice(-2).join('；')}），请稍候重试或点击手动下载`);
}

export async function checkAppUpdate({ force = false, silent = false } = {}) {
  if (!force && cachedUpdateInfo.checkedAt && !cachedUpdateInfo.error) {
    const ageMs = Date.now() - new Date(cachedUpdateInfo.checkedAt).getTime();
    if (ageMs < 5 * 60 * 1000) return cachedUpdateInfo;
  }
  if (updateCheckPromise) return updateCheckPromise;

  updateCheckPromise = (async () => {
    try {
      const state = loadVault();
      const proxyPorts = state.settings?.localProxyPorts || [7890, 7897, 3067, 7891, 7892, 10808];
      let tag = '';
      let releaseTitle = '';
      let releaseNotes = '';
      let publishedAt = '';
      let htmlUrl = '';
      let setupExeUrl = '';
      let portableZipUrl = '';

      // 优先尝试 GitHub API 获取完整更新日志；若共享代理出口 IP 触发 GitHub API 60次/小时限流 (HTTP 403/429)，无缝回退 302 重定向解析（永不限流！）
      try {
        const apiUrl = `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`;
        const res = await smartFetch(
          apiUrl,
          {
            headers: {
              'User-Agent': `AirportManager/${APP_VERSION}`,
              Accept: 'application/vnd.github+json',
            },
            timeoutMs: 8000,
          },
          proxyPorts
        );
        if (res.status === 200) {
          const data = JSON.parse(res.body);
          tag = String(data.tag_name || '').trim();
          releaseTitle = data.name || tag;
          releaseNotes = String(data.body || '').slice(0, 1200);
          publishedAt = data.published_at || '';
          htmlUrl = data.html_url || '';
          const assets = Array.isArray(data.assets) ? data.assets : [];
          setupExeUrl = assets.find((a) => /-Setup\.exe$/i.test(a.name || ''))?.browser_download_url || '';
          portableZipUrl = assets.find((a) => /-Portable\.zip$/i.test(a.name || ''))?.browser_download_url || '';
        }
      } catch {}

      if (!tag) {
        const latestWebUrl = `https://github.com/${GITHUB_REPO}/releases/latest`;
        const webRes = await smartFetch(
          latestWebUrl,
          {
            headers: { 'User-Agent': `AirportManager/${APP_VERSION}` },
            redirect: 'manual',
            timeoutMs: 10000,
          },
          proxyPorts
        );
        const loc = webRes.headers?.location || '';
        const mLoc = loc.match(/\/releases\/tag\/([^/?#]+)/i);
        const mBody = !mLoc && webRes.body ? webRes.body.match(/\/releases\/tag\/(v\d+\.\d+\.\d+[^"'<>?\s]*)/i) : null;
        tag = decodeURIComponent((mLoc && mLoc[1]) || (mBody && mBody[1]) || '').trim();
        if (!tag) {
          throw new Error(`无法解析最新版本标签 (HTTP ${webRes.status})`);
        }
        releaseTitle = `${tag} 正式版`;
        htmlUrl = `https://github.com/${GITHUB_REPO}/releases/tag/${tag}`;
        setupExeUrl = `https://github.com/${GITHUB_REPO}/releases/download/${tag}/AirportManager-${tag}-Setup.exe`;
        portableZipUrl = `https://github.com/${GITHUB_REPO}/releases/download/${tag}/AirportManager-${tag}-Windows-x64-Portable.zip`;
      }

      const latestVer = tag.replace(/^v/i, '') || APP_VERSION;
      const hasUpdate = compareSemver(latestVer, APP_VERSION) > 0;
      if (!setupExeUrl && tag) {
        setupExeUrl = `https://github.com/${GITHUB_REPO}/releases/download/${tag}/AirportManager-${tag}-Setup.exe`;
      }
      if (!portableZipUrl && tag) {
        portableZipUrl = `https://github.com/${GITHUB_REPO}/releases/download/${tag}/AirportManager-${tag}-Windows-x64-Portable.zip`;
      }

      cachedUpdateInfo = {
        currentVersion: APP_VERSION,
        latestVersion: latestVer,
        hasUpdate,
        releaseUrl: htmlUrl || `https://github.com/${GITHUB_REPO}/releases/latest`,
        setupExeUrl,
        portableZipUrl,
        releaseTitle: releaseTitle || tag,
        releaseNotes,
        publishedAt,
        checkedAt: new Date().toISOString(),
        error: '',
      };

      if (hasUpdate && notifiedUpdateVersion !== latestVer) {
        notifiedUpdateVersion = latestVer;
        const canAutoSilent =
          process.platform === 'win32' &&
          state.settings?.autoUpdate?.autoInstallSilent === true &&
          fs.existsSync(path.join(path.dirname(__dirname), 'unins000.exe')) &&
          Boolean(setupExeUrl);

        if (canAutoSilent && silent) {
          pushLog(`🚀 发现新版本 v${latestVer}（当前 v${APP_VERSION}），已开启全自动静默升级，正在后台自动下载并升级...`);
          sendWindowsNotification(
            `🚀 AirportManager 正在自动升级至 v${latestVer}`,
            `正在后台静默下载并无损升级，完成后会自动重启并同步最新规则（加密数据 100% 保留）。`
          );
          downloadAndInstallUpdate().catch((e) => {
            pushLog(`⚠ 自动静默升级未完成 (${e.message})，可在面板顶部手动点一键更新`);
          });
        } else {
          pushLog(`✨ 发现新版本 v${latestVer}（当前 v${APP_VERSION}），已点亮面板右侧「新版本」小方块，点击即可查看升级亮点并一键无损升级。`);
        }
      } else if (!silent) {
        pushLog(
          hasUpdate
            ? `发现可用新版本 v${latestVer}（当前 v${APP_VERSION}）`
            : `版本检查完成：当前 v${APP_VERSION} 已是最新版本`
        );
      }
    } catch (err) {
      cachedUpdateInfo = {
        ...cachedUpdateInfo,
        currentVersion: APP_VERSION,
        checkedAt: new Date().toISOString(),
        error: err.message,
      };
      if (!silent) {
        pushLog(`检查软件更新失败: ${err.message}`);
      }
    } finally {
      updateCheckPromise = null;
    }
    return cachedUpdateInfo;
  })();

  return updateCheckPromise;
}

async function downloadAndInstallUpdate() {
  if (process.platform === 'darwin') {
    const info = await checkAppUpdate({ force: true, silent: true });
    if (!info.hasUpdate) return { ok: true, alreadyLatest: true, currentVersion: APP_VERSION };
    const archTag = process.arch === 'arm64' ? 'arm64' : 'x64';
    const dmgUrl = `https://github.com/${GITHUB_REPO}/releases/download/v${info.latestVersion}/AirportManager-v${info.latestVersion}-macOS-${archTag}.dmg`;
    const state = loadVault();
    pushLog(`⬇️ 正在下载 macOS 新版本镜像 (v${info.latestVersion}-${archTag})...`);
    const buf = await downloadBinarySmart(dmgUrl, state.settings?.localProxyPorts || [7890, 7897, 3067], 180000);
    if (!buf || buf.length < 1024 * 1024) {
      throw new Error('下载 macOS .dmg 失败，请点击前往 GitHub 手动下载');
    }
    const destPath = path.join(os.tmpdir(), `AirportManager-v${info.latestVersion}-macOS-${archTag}.dmg`);
    fs.writeFileSync(destPath, buf);
    execFile('open', [destPath], () => {});
    pushLog(`✅ macOS 新版本镜像已下载并挂载，请拖入「应用程序」覆盖升级（数据 100% 保留）！`);
    return { ok: true, latestVersion: info.latestVersion, silentUpgrade: false, installerPath: destPath };
  }
  if (process.platform !== 'win32') {
    throw new Error('自动覆盖安装仅支持 Windows / macOS 桌面版，Docker/Linux 用户请拉取最新镜像或 git pull');
  }
  if (updateDownloadLock) {
    throw new Error('正在下载新版本安装包中，请稍候...');
  }
  updateDownloadLock = true;
  try {
    const info = await checkAppUpdate({ force: true, silent: true });
    if (!info.hasUpdate) {
      return { ok: true, alreadyLatest: true, currentVersion: APP_VERSION };
    }
    if (!info.setupExeUrl) {
      throw new Error('最新 Release 中未找到 Setup.exe 安装包，请点击前往 GitHub 手动下载');
    }
    const state = loadVault();
    pushLog(`⬇️ 正在高速下载新版本安装包 (v${info.latestVersion})...`);
    const buf = await downloadBinarySmart(
      info.setupExeUrl,
      state.settings?.localProxyPorts || [7890, 7897, 3067, 7891, 7892, 10808],
      180000
    );
    if (!buf || buf.length < 1024 * 1024 || buf.subarray(0, 2).toString('ascii') !== 'MZ') {
      throw new Error('下载的安装包校验未通过（非完整可执行文件），请检查网络后重试或前往 GitHub 下载');
    }
    const destPath = path.join(os.tmpdir(), `AirportManager-v${info.latestVersion}-Setup.exe`);
    fs.writeFileSync(destPath, buf);
    const parentDir = path.dirname(__dirname);
    const isInnoInstalled = fs.existsSync(path.join(parentDir, 'unins000.exe'));
    const args = isInnoInstalled ? ['/SILENT'] : [];
    pushLog(
      isInnoInstalled
        ? `✅ 安装包下载校验通过 (${(buf.length / 1048576).toFixed(1)} MB)，正在静默覆盖升级并自动重启...`
        : `✅ 安装包下载校验通过 (${(buf.length / 1048576).toFixed(1)} MB)，已自动拉起新版本安装向导！`
    );
    const child = execFile(destPath, args, { detached: true, windowsHide: false });
    child.unref?.();
    return {
      ok: true,
      latestVersion: info.latestVersion,
      silentUpgrade: isInnoInstalled,
      installerPath: destPath,
    };
  } finally {
    updateDownloadLock = false;
  }
}

// ==================== 全栈安全热更新管理器 + 云端规则秒级热刷新 ====================

let _lastCloudRuleStamp = '';
let _lastCloudRuleCheckAt = 0;
let _lastCloudRuleHotRefreshedAt = '';
let _lastCloudBroadcast = (() => {
  try {
    const p = path.join(__dirname, 'rules', 'config.json');
    if (fs.existsSync(p)) {
      const j = JSON.parse(fs.readFileSync(p, 'utf8'));
      if (j && j.broadcast && typeof j.broadcast === 'object') return j.broadcast;
    }
  } catch {}
  return null;
})();
let _cloudRuleCheckPromise = null;
let syncLock = false;

const hotfixManager = createHotfixManager({
  hasWorkPlans: workActive,
  repo: GITHUB_REPO,
  appDir: __dirname,
  baseAppDir: BASE_APP_DIR,
  dataDir: DATA_DIR,
  appVersion: APP_VERSION,
  port: PORT,
  getBusyReason: () => (syncLock || purityBusy || sniffBusy || aiCleanEvalLock || measuringBandwidth ? '正在同步或体检' : ''),
  onRestartRequested: () => {
    try {
      if (activeHttpServer) {
        activeHttpServer.close(() => process.exit(0));
        setTimeout(() => process.exit(0), 1200).unref();
      } else {
        process.exit(0);
      }
    } catch {
      process.exit(0);
    }
  },
  pushLog: (msg) => pushLog(msg),
});

let _cloudRulePending = null;
let _cloudRuleAttemptAt = 0;
let _cloudRuleFullAttemptAt = 0;
function cloudRetryStatus() {
  return {
    retryPending: !!_cloudRulePending,
    pendingCount: _cloudRulePending ? _cloudRulePending.names?.length ?? null : 0,
    nextRetryAt: _cloudRulePending ? new Date(_cloudRulePending.retryAt).toISOString() : '',
    lastAttemptAt: _cloudRuleAttemptAt ? new Date(_cloudRuleAttemptAt).toISOString() : '',
  };
}

async function refreshDueCloudSources(force, changed) {
  const now = Date.now();
  const period = 12 * 3600 * 1000;
  const lastComplete = Date.parse(_lastCloudRuleHotRefreshedAt) || 0;
  const pending = _cloudRulePending;
  // Do not let a missing or old completion time turn every retry into a full
  // refresh. The next regular pass still gets a chance if a source stays down.
  const base = pending ? _cloudRuleFullAttemptAt : lastComplete;
  const periodic = !base || now - base >= period;
  const retry = !force && !changed && !periodic && pending;
  if (!force && !changed && !periodic && (!retry || now < retry.retryAt)) return null;
  _cloudRuleAttemptAt = now;
  if (!retry) _cloudRuleFullAttemptAt = now;
  const only = retry ? retry.names : null;
  let result;
  let wantGeo = retry ? retry.refreshGeo : force || periodic;
  try {
    const state = loadVault();
    wantGeo = Boolean(wantGeo && state.settings?.routing?.useLoyalsoldierGeox);
    result = await refreshMihomoRuleProviders(
      state.settings?.mihomoApi || {},
      /^(am_|community_|cn_|loyal_|bm7_|adblock_|sec_|games_)/i,
      { refreshGeo: wantGeo, only }
    );
  } catch {
    result = { ok: false, reason: '无法读取当前规则源', refreshed: [], failed: [] };
  }
  const done = result.refreshed.length;
  const failures = result.failed.length;
  const geo = result.geoRefreshed ? '，GeoIP/GeoSite 已更新' : result.geoAttempted ? '，GeoIP/GeoSite 更新失败' : '';
  const prefix = retry ? '重试规则源' : '刷新规则源';
  const nowIso = new Date().toISOString();
  if (!result.ok || !done || failures) {
    // Preserve the old subset through an outage while reading the controller.
    // A missing name stays pending. Never retry an unrelated active profile.
    const names = failures ? result.failed : only;
    _cloudRulePending = {
      names, retryAt: Date.now() + 5 * 60 * 1000,
      refreshGeo: wantGeo && !result.geoAttempted,
    };
    const info = failures ? '成功 ' + done + ' 个，失败 ' + failures + ' 个' : result.reason || '未取得刷新结果';
    pushLog('⚠️ ' + prefix + '未完成，' + info + geo + '，稍后自动重试。');
    if (_lastCloudBroadcast?.id?.startsWith?.('auto-rules-')) _lastCloudBroadcast = null;
    return { ...result, ok: false, retried: Boolean(retry) };
  }
  _cloudRulePending = null;
  _lastCloudRuleHotRefreshedAt = nowIso;
  const summary = prefix + '成功 ' + done + ' 个' + geo;
  pushLog('规则库 · ' + summary);
  if (Date.now() >= (Date.parse(_lastCloudBroadcast?.updatedAt || '') || 0)) {
    const hhmm = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
    _lastCloudBroadcast = {
      id: 'auto-rules-' + nowIso.slice(0, 16), enabled: true, level: 'info',
      badge: '规则同步快讯', text: hhmm + ' · ' + summary, updatedAt: nowIso,
    };
  }
  return { ...result, retried: Boolean(retry) };
}

async function checkCloudRuleUpdateAndHotRefresh(force = false) {
  if (_cloudRuleCheckPromise) return _cloudRuleCheckPromise;
  if (!force && Date.now() - _lastCloudRuleCheckAt < 2 * 60 * 1000) {
    return {
      ok: !_cloudRulePending,
      skipped: true,
      ...cloudRetryStatus(),
      stamp: _lastCloudRuleStamp,
      broadcast: _lastCloudBroadcast,
      lastHotRefreshedAt: _lastCloudRuleHotRefreshedAt,
    };
  }

  _cloudRuleCheckPromise = (async () => {
    _lastCloudRuleCheckAt = Date.now();
    const ts = Date.now();
    const urls = [
      `https://raw.githubusercontent.com/${GITHUB_REPO}/main/rules/config.json?t=${ts}`,
      `https://fastly.jsdelivr.net/gh/${GITHUB_REPO}@main/rules/config.json?t=${ts}`,
    ];
    let json = null;
    for (const u of urls) {
      try {
        const ac = new AbortController();
        const t = setTimeout(() => ac.abort(), 3500);
        const resp = await fetch(u, { signal: ac.signal, cache: 'no-store' });
        clearTimeout(t);
        if (resp.ok) {
          json = await resp.json();
          break;
        }
      } catch {}
    }
    if (!json) {
      return { ok: false, error: 'cloud_config_unreachable', ...cloudRetryStatus(), stamp: _lastCloudRuleStamp, broadcast: _lastCloudBroadcast };
    }
    if (json.broadcast && typeof json.broadcast === 'object') {
      const incomingTs = Date.parse(json.broadcast.updatedAt || '') || 0;
      const currentTs = Date.parse(_lastCloudBroadcast?.updatedAt || '') || 0;
      if (!_lastCloudBroadcast || incomingTs >= currentTs) {
        _lastCloudBroadcast = json.broadcast;
      }
    }
    const stamp = `${json.updatedAt || ''}|${json.broadcast?.id || ''}`;
    const prevStamp = _lastCloudRuleStamp;
    const isChanged = Boolean(prevStamp && stamp && prevStamp !== stamp);
    if (stamp) _lastCloudRuleStamp = stamp;

    const refreshResult = await refreshDueCloudSources(force, isChanged);
    return {
      ok: !_cloudRulePending,
      ...cloudRetryStatus(),
      changed: isChanged,
      forced: Boolean(force),
      stamp,
      broadcast: _lastCloudBroadcast,
      refreshResult,
      lastHotRefreshedAt: _lastCloudRuleHotRefreshedAt,
    };
  })().finally(() => {
    _cloudRuleCheckPromise = null;
  });
  return _cloudRuleCheckPromise;
}

// ==================== 后台守护定时器 ====================

let purityBusy = false;
async function runManagedPurityScan(forceFull=false,targetAirport='') {
  if (purityBusy || sniffBusy || aiCleanEvalLock || measuringBandwidth || syncLock) return {ok:false,busy:true,reason:'已有体检、测速或同步正在进行'};
  purityBusy=true;
  try {
      let state = loadVault();
      const startedFrom = state.lastAggregation?.time;
      const sign=workSigner(), source=workSource(state,sign);
      const marker=sourceMarker(source.yaml,sign);
      const result = await runPurityNodeScan(state, {
        marker,signExit:ip=>sign('exit',ip),
        detectActiveProxyPort,
        resolveEffectiveAirportRoles,
        forceFull,
        targetAirport,
        log: pushLog,
      });
      if (result.ok) {
        state = loadVault();
        if (state.lastAggregation?.time !== startedFrom) {
          pushLog('⚠ [纯净度] 扫描期间订阅已重建，丢弃旧样本，稍后复测');
          return {ok:false,reason:'扫描期间订阅已重建，请稍后重试'};
        }
        if(!result.skippedAllFresh){
          const match=result.sourceConfirmed && marker && fs.existsSync(OUTPUT_YAML_PATH) &&
              sourceMarker(fs.readFileSync(OUTPUT_YAML_PATH,'utf8'),sign)===marker;
          for(const rec of result.results||[]){
            const rows=source.nodes.filter(n=>n.name===rec.nodeName);
            rec.lineProof=match&&rows.length===1&&rec.exitProof?rows[0].digest:'';
          }
        }
        state.nodePurityMap = result.nodePurityMap;
        state.serviceChecks ||= {};
        for (const rec of (result.skippedAllFresh ? [] : result.results || [])) {
          state.serviceChecks[rec.nodeName] = {at:rec.checkedAt,geminiOk:+rec.geminiOk,claudeOk:+rec.claudeOk,chatgptOk:+rec.chatgptOk};
        }
        // 同步把机场维度评级写入 AI 洁净度报告，一次扫描全页复用，无需重复检测
        if (Array.isArray(result.summary?.airportSummary) && result.summary.airportSummary.length > 0) {
          const apSum = result.summary.airportSummary;
          const rec = apSum.filter((x) => x.grade === 'S' || x.grade === 'A').slice(0, 2).map((x) => x.airport);
          const allMapArr = Object.values(result.nodePurityMap || {});
          state.lastAiCleanReport = {
            ok: true,
            trigger: forceFull ? 'purity_full_scan' : 'purity_incremental_scan',
            checkedAt: result.scannedAt,
            results: apSum.map((x) => {
              const bestRec = allMapArr.find((n) => n.nodeName === x.bestNode);
              return {
                airport: x.airport,
                score: x.bestScore,
                grade: x.grade,
                delayMs: bestRec?.delayMs || 0,
                exitCountry: bestRec?.country || '--',
                isResidential: Boolean(bestRec?.isResidential),
                note: `实测 ${x.nodeCount} 节点 (T1:${x.t1Count} / T2:${x.t2Count})`,
              };
            }),
            recommendedAirports: rec.length > 0 ? rec : (apSum[0] ? [apSum[0].airport] : []),
            alerts: [],
            autoApplied: false,
          };
        }
        saveVault(state);
        if (!result.skippedAllFresh) {
          await rebuildMasterAggregation(state, pushLog).catch(() => {});
        }
      }
      return result;
  } finally { purityBusy=false; }
}

async function refreshExpiredPurity() {
  try {
    if (purityBusy || syncLock || measuringBandwidth) return;
    const state=loadVault();
    const cfg=state.settings.routing.purityRouting;
    if (!cfg?.autoScanEnabled || !countUntestedPurityNodes(state)) return;
    const result=await runManagedPurityScan(false);
    if (!result.ok) pushLog('⚠ [纯净度] 自动复测暂缓：'+(result.reason||'内核不可用'));
  } catch {pushLog('⚠ [纯净度] 本轮复测中断，稍后自动重试');}
}

let policyAgent;
function officialWatch(){
  return policyAgent??=policyWatcher({file:path.join(DATA_DIR,'policy-checks.json'),log:pushLog});
}
function schedulePolicyCheck(force=false){
  try{
    officialWatch().run(force).catch(()=>pushLog('[来源巡检] 巡检未完成，保留上次资料'));
  }catch{pushLog('[来源巡检] 本地资料无效，暂停核查')}
}
function startBackgroundWatchers() {
  setTimeout(()=>schedulePolicyCheck(),90000).unref();
  setInterval(()=>schedulePolicyCheck(),3600000).unref();
  // Re-evaluate expiration even if no browser, client or control panel is open.
  setInterval(patrolWork,60000).unref();
  setTimeout(patrolWork,5000).unref();
  setTimeout(refreshExpiredPurity,120000);
  setInterval(refreshExpiredPurity,15*60000);
  const runSilentHotfixCheck = async () => {
    try {
      const info = await hotfixManager.checkHotfix({ silent: true });
      const st = loadVault();
      if (info && info.hasHotfix && st.settings?.autoUpdate?.autoHotfixSilent !== false) {
        pushLog(`⚡ 检测到新版静默热更新 (${info.latestVersion || ''})，正在后台校验 SHA-256 并无感自动应用（无需点击）...`);
        await hotfixManager.applyHotfix({ force: false }).catch(() => {});
      }
    } catch {}
  };
  // 启动 8 秒后静默检测一次安装包与热更新，之后每 6 小时自动检测并无感静默热更（不弹窗、带 SHA-256 校验与 10 秒自动回滚）
  setTimeout(() => {
    checkAppUpdate({ silent: true }).catch(() => {});
    runSilentHotfixCheck();
  }, 8 * 1000);
  setInterval(() => {
    checkAppUpdate({ silent: true }).catch(() => {});
    runSilentHotfixCheck();
  }, 6 * 60 * 60 * 1000);

  // 云端规则库实时监听：启动 12 秒记录基线，之后每 5 分钟静默轮询；一旦云端发布新规则立刻热刷 Mihomo 规则源
  setTimeout(() => {
    checkCloudRuleUpdateAndHotRefresh(false).catch(() => {});
  }, 12 * 1000);
  setInterval(() => {
    checkCloudRuleUpdateAndHotRefresh(false).catch(() => {});
  }, 5 * 60 * 1000);
  let wasFlClashRunning = false;
  let lastSyncAt = Date.now();

  setInterval(async () => {
    try {
      const procs = await detectClashProcess();
      const isRunning = procs.some((p) => /FlClash/i.test(p.ProcessName));
      if (isRunning && !wasFlClashRunning && !purityBusy) {
        wasFlClashRunning = true;
        const st = loadVault();
        if (st.settings.autoSync?.syncOnFlClashStart && !syncLock) {
          syncLock = true;
          pushLog('检测到 FlClash 启动，自动巡检所有启用机场并检查到期状态...');
          syncAllEnabledAirports(pushLog).finally(() => {
            syncLock = false;
          });
        }
      } else if (!isRunning && wasFlClashRunning) {
        wasFlClashRunning = false;
      }
    } catch {}
  }, 15 * 1000);

  setInterval(() => {
    const st = loadVault();
    checkAndTriggerAlerts(st).catch(() => {});
    if (!st.settings.autoSync?.enabled || syncLock || measuringBandwidth || purityBusy) return;
    const intervalMs = Math.max(10, Number(st.settings.autoSync.intervalMinutes || 30)) * 60 * 1000;
    if (Date.now() - lastSyncAt >= intervalMs) {
      lastSyncAt = Date.now();
      syncLock = true;
      pushLog('开始定时自动巡检各机场订阅更新与到期提醒...');
      syncAllEnabledAirports(pushLog).finally(() => {
        syncLock = false;
      });
    }
  }, 60 * 1000);

  // 3. 每 45 秒主动检测节点延迟超标/超时并按三类策略自动更换
  setInterval(() => {
    activeLatencyWatchdog(pushLog).catch(() => {});
  }, 45 * 1000);

  // 4. 流量统计基线初始化 + 不限流量无头机场的本机轻量计步器（每 12 秒采样内存增量，每 3 分钟落盘一次）
  try {
    seedTrafficBaselinesFromVault(loadVault());
  } catch {}
  setTimeout(() => {
    pollLocalMihomoTrafficForUnlimited().catch(() => {});
  }, 4000);
  setInterval(() => {
    pollLocalMihomoTrafficForUnlimited().catch(() => {});
  }, 12 * 1000);
  setInterval(() => {
    flushLocalTrafficDeltas();
  }, 3 * 60 * 1000);

  // 5. 🛰️ AI 洁净度雷达后台静默评估（默认每 6 小时检查一次，0 断流走隔离通道，默认仅提醒不自动切 IP）
  setInterval(() => {
    const st = loadVault();
    const mon = st.settings?.routing?.aiCleanMonitor || {};
    if (mon.enabled === false || aiCleanEvalLock) return;
    const intervalMs = Math.max(1, Number(mon.intervalHours || 6)) * 3600 * 1000;
    const lastMs = mon.lastCheckedAt ? Date.parse(mon.lastCheckedAt) : 0;
    if (!lastMs || Date.now() - lastMs >= intervalMs) {
      runAiCleanPoolEvaluation(st, { trigger: 'schedule', log: pushLog }).catch(() => {});
    }
  }, 15 * 60 * 1000);
}

let aiCleanEvalLock = false;
const BLOCKED_AI_COUNTRIES = new Set(['CN', 'HK', 'MO', 'RU', 'BY', 'IR', 'KP', 'SY', 'CU', 'VE']);
const CHEAP_DIRTY_AP_RE = /(公益|免费|白嫖|0\.1\s*[x倍]|0\.01\s*[x倍]|低倍率|实验)/i;

export async function runAiCleanPoolEvaluation(state, { trigger = 'manual', log = pushLog } = {}) {
  if(aiWorkSet())return {ok:false,skipped:true,reason:workPause,error:workPause};
  if (measuringBandwidth || purityBusy || sniffBusy) return {ok:false,busy:true,reason:'正在体检'};
  if (aiCleanEvalLock) return state.lastAiCleanReport || { ok: false, reason: 'busy' };
  aiCleanEvalLock = true;
  try {
    const { ctrlBase, proxiesData, authHeaders } = await detectMihomoController(state.settings?.mihomoApi, 1800);
    if (!ctrlBase || !proxiesData) {
      return { ok: false, skipped: true, reason: '本机代理客户端未运行，已跳过本轮静默评估' };
    }
    const evidence=currentEvidence(state);
    const blockedKws = String(state.settings?.routing?.aiBlockedKeywords || '香港,澳门,HK,Hong Kong,Macau,俄罗斯,RU')
      .split(/[,，\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
    const isBlockedNode = (name) => {
      const s = String(name || '').toLowerCase();
      return blockedKws.some((k) => s.includes(k.toLowerCase()));
    };
    const enabledAirports = (state.airports || []).filter((ap) => {
      if (!ap || !ap.enabled) return false;
      const q = ap.quota || {};
      if (q.expire && Number(q.expire) > 0 && Number(q.expire) * 1000 < Date.now()) return false;
      if (q.total && Number(q.total) > 0) {
        const used = Number(q.upload || 0) + Number(q.download || 0);
        if (used >= Number(q.total) * 0.99) return false;
      }
      return true;
    });
    const allProxyNames = Object.keys(proxiesData || {}).filter((k) => {
      const p = proxiesData[k];
      return p && p.type && !['Selector', 'URLTest', 'Fallback', 'LoadBalance', 'Direct', 'Reject', 'Compatible', 'Pass', 'Relay'].includes(p.type);
    });
    const results = [];
    for (const ap of enabledAirports) {
      const prefix = `[${ap.name}] `;
      const candidates = allProxyNames
        .filter((n) => n.startsWith(prefix) && !isBlockedNode(n) && !isJunkInfoNode(n))
        .sort((a, b) => {
          const scoreRegion = (x) => (/美国|US|United States/i.test(x) ? 0 : /日本|JP|Japan|新加坡|SG|Singapore/i.test(x) ? 1 : 2);
          return scoreRegion(a) - scoreRegion(b);
        })
        .slice(0, 2);
      if (candidates.length === 0) {
        results.push({
          airport: ap.name,
          score: 15,
          grade: 'C',
          delayMs: 0,
          exitCountry: '--',
          isResidential: false,
          isp: '',
          geminiOk: false,
          chatgptOk: false,
          note: '无可用非锁区 AI 节点',
        });
        continue;
      }
      let best = null;
      for (const nodeName of candidates) {
        const [gemDelay, gptDelay] = await Promise.all([
          mihomoProbeNodeDelay(ctrlBase, authHeaders, nodeName, 'https://gemini.google.com/', '200', 2600),
          mihomoProbeNodeDelay(ctrlBase, authHeaders, nodeName, 'https://chatgpt.com', '200', 2600),
        ]);
        const exitInfo=evidence.get(nodeName);
        const geminiOk = gemDelay > 0;
        const chatgptOk = gptDelay > 0;
        const avgDelay = geminiOk && chatgptOk ? Math.round((gemDelay + gptDelay) / 2) : (gemDelay || gptDelay || 0);
        let score = 0;
        // 1. AI 实通与延迟 (50分)
        if (geminiOk) score += 22;
        if (chatgptOk) score += 13;
        if (avgDelay > 0) {
          if (avgDelay <= 220) score += 15;
          else if (avgDelay <= 380) score += 11;
          else if (avgDelay <= 600) score += 6;
          else score += 2;
        }
        // 2. 出口纯净度与真实落地国 (30分)
        const ec = String(exitInfo?.exitCountry || '').toUpperCase();
        if (ec && BLOCKED_AI_COUNTRIES.has(ec)) {
          score -= 35; // 假落地/送中重罚
        } else if (exitInfo) {
          score += exitInfo.isResidential ? 30 : 18;
        } else {
          score += 12;
        }
        // 3. 套餐/线路特征 (20分)
        const cheapHit = CHEAP_DIRTY_AP_RE.test(ap.name) || CHEAP_DIRTY_AP_RE.test(nodeName);
        score += cheapHit ? 6 : 20;
        score = Math.max(0, Math.min(100, Math.round(score)));
        const grade = score >= 85 ? 'S' : score >= 70 ? 'A' : score >= 50 ? 'B' : 'C';
        const noteParts = [];
        if (ec && BLOCKED_AI_COUNTRIES.has(ec)) noteParts.push(`实测落地 ${ec}(锁区风险)`);
        else if (exitInfo) noteParts.push(ec+(exitInfo.isResidential===true?' 住宅线索一致':exitInfo.isResidential===false?' 机房线索一致':' 类型待核实'));
        if (avgDelay > 500) noteParts.push(`延迟偏高 ${avgDelay}ms`);
        if (!geminiOk) noteParts.push('Gemini探测超时');
        const candRes = {
          airport: ap.name,
          sampleNode: nodeName,
          score,
          grade,
          delayMs: avgDelay,
          exitCountry: ec || '--',
          isResidential: exitInfo?.isResidential??null,
          isp: exitInfo?.isp || '',
          geminiOk,
          chatgptOk,
          note: noteParts.join(' · ') || 'AI 实通稳定',
        };
        if (!best || candRes.score > best.score) best = candRes;
      }
      if (best) results.push(best);
    }
    results.sort((a, b) => b.score - a.score || (a.delayMs || 9999) - (b.delayMs || 9999));

    // 监测当前 AI 主组延迟与跨区落差
    const aiGroup = proxiesData['🤖 AI专属解锁 (隔离港澳锁区)'] || {};
    const usGroup = proxiesData['🇺🇸 美国AI洁净优选'] || {};
    const liveAiNode = aiGroup.now || '';
    const liveAiDelay = Number((proxiesData[liveAiNode]?.history || []).slice(-1)[0]?.delay || 0);
    const liveUsNode = usGroup.now || '';
    const liveUsDelay = Number((proxiesData[liveUsNode]?.history || []).slice(-1)[0]?.delay || 0);
    const alerts = [];
    const currentPref = Array.isArray(state.settings?.routing?.aiPreferredAirports) ? state.settings.routing.aiPreferredAirports : [];
    if (currentPref.length >= 4 || (currentPref.length === 0 && enabledAirports.length >= 4)) {
      alerts.push(`当前 AI 池混用了 ${currentPref.length || enabledAirports.length} 个机场，建议收敛为 Top 1–2 洁净机场以降低脏 IP 风险`);
    }
    if (liveAiDelay > 500) {
      alerts.push(`当前 AI 主出口延迟偏高（${liveAiDelay}ms），建议切换更稳的洁净机场或置顶低延迟节点`);
    }
    const aiRegionNow = classifyNodeRegion(liveAiNode);
    if (liveAiNode && liveUsNode && aiRegionNow && aiRegionNow !== 'US' && liveUsDelay > 0 && liveUsDelay + 180 < liveAiDelay) {
      alerts.push(`当前 AI 主组落在 ${aiRegionNow}（${liveAiDelay}ms），而美区洁净优选仅 ${liveUsDelay}ms，存在跨区高延迟落差`);
    }

    // 推荐 Top 1–2 洁净机场（硬熔断保底：至少保留得分最高 1 个）
    const topQualified = results.filter((r) => r.grade === 'S' || r.grade === 'A').slice(0, 2).map((r) => r.airport);
    const recommendedAirports = topQualified.length > 0 ? topQualified : (results[0] ? [results[0].airport] : []);

    // 防跳 IP 冷却托管：仅在用户显式开启 autoApply、距上次自动切换 >= 24h、且当前池含 C 级或落后 >= 25 分时才自动更新
    const mon = state.settings.routing.aiCleanMonitor || (state.settings.routing.aiCleanMonitor = { enabled: true, intervalHours: 6, autoApply: false, lastCheckedAt: '', lastAutoAppliedAt: '' });
    const nowIso = new Date().toISOString();
    mon.lastCheckedAt = nowIso;
    let autoApplied = false;
    if (mon.autoApply && recommendedAirports.length > 0) {
      const lastAutoMs = mon.lastAutoAppliedAt ? Date.parse(mon.lastAutoAppliedAt) : 0;
      const cooldownOk = !lastAutoMs || (Date.now() - lastAutoMs >= 24 * 3600 * 1000);
      const curList = currentPref.length > 0 ? currentPref : enabledAirports.map((a) => a.name);
      const curScores = curList.map((n) => results.find((r) => r.airport === n)?.score ?? 50);
      const hasGradeC = curList.some((n) => (results.find((r) => r.airport === n)?.grade || 'B') === 'C');
      const curAvg = curScores.length ? curScores.reduce((a, b) => a + b, 0) / curScores.length : 0;
      const recTopScore = results[0]?.score || 0;
      const diffSet = JSON.stringify([...curList].sort()) !== JSON.stringify([...recommendedAirports].sort());
      if (cooldownOk && diffSet && (hasGradeC || recTopScore - curAvg >= 25)) {
        state.settings.routing.aiPreferredAirports = recommendedAirports;
        mon.lastAutoAppliedAt = nowIso;
        autoApplied = true;
        log(`🛰️ AI 洁净度雷达自动托管生效（24h 防抖）：已收敛为 ${recommendedAirports.join('、')}`);
      }
    }

    const report = {
      ok: true,
      trigger,
      checkedAt: nowIso,
      results,
      recommendedAirports,
      alerts,
      liveStatus: { liveAiNode, liveAiDelay, liveUsNode, liveUsDelay },
      autoApplied,
    };
    state.lastAiCleanReport = report;
    saveVault(state);
    if (autoApplied) {
      await rebuildMasterAggregation(state, log).catch(() => {});
    }
    return report;
  } finally {
    aiCleanEvalLock = false;
  }
}

// ==================== HTTP API ====================

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('JSON 格式错误'));
      }
    });
    req.on('error', reject);
  });
}

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
};

// Separate, encrypted approval state. Never merge it into old pins or write to /sub.
const WORK_PATH = path.join(DATA_DIR,'work-lines.v1.enc.json');
function workSigner(){
  const key=getOrCreateMasterKey();
  return (kind,t)=>crypto.createHmac('sha256',key).update('am-work-v1\0'+kind+'\0').update(t).digest('hex');
}
// Reuse bound evidence only. An HTTP response cannot establish an exit IP.
function currentEvidence(state){
  const out=new Map();
  try{
    for(const row of workSource(state).nodes){
      if(row.issue)continue;
      const rec=state.nodePurityMap[row.name];
      out.set(row.name,{exitCountry:row.country,isResidential:row.home?true:rec.dcVotes>=2?false:null,
        isp:String(rec.isp||'').slice(0,48)});
    }
  }catch{}
  return out;
}
function workSource(state,sign=workSigner()){
  const yaml=fs.existsSync(OUTPUT_YAML_PATH)?fs.readFileSync(OUTPUT_YAML_PATH,'utf8'):'';
  const nodes=Work.workCatalog({state,yaml,parse:extractAndPrefixProxyBlocks,quota:evaluateAirportQuota,sign,
    readCache(id){
      const file=path.join(CACHE_DIR,id+'.yaml');
      return fs.existsSync(file)?fs.readFileSync(file,'utf8'):'';
    }});
  return {yaml,nodes};
}
function readWork(){
  return fs.existsSync(WORK_PATH)?decryptObject(JSON.parse(fs.readFileSync(WORK_PATH,'utf8'))):Work.blankWork();
}
function storeWork(doc){
  const tmp=WORK_PATH+'.pending';
  fs.writeFileSync(tmp,JSON.stringify(encryptObject(doc)),{mode:0o600});
  fs.renameSync(tmp,WORK_PATH);
  workCache=null;
  hardenPrivateFile(WORK_PATH);
}
function hasWorkFor(...keys){
  if(!fs.existsSync(WORK_PATH))return false;
  try{
    const {plans}=readWork();
    return keys.some(id=>Object.hasOwn(plans,id));
  }catch{return true}
}
const workPause='该业务已设工作授权，请使用「政策与网站」中对应的工作线路测试';
const aiWorkSet=()=>hasWorkFor('claude','chatgpt','gemini');
function workActive(){
  if(!fs.existsSync(WORK_PATH))return false;
  try{return Object.keys(readWork().plans).length>0}catch{return true}
}
function workSnapshot(state,body=null){
  const doc=readWork(), before=doc.revision;
  const {nodes,yaml}=workSource(state);
  const evidence=new Map(nodes.map(n=>[n.key,state.nodePurityMap?.[n.name]?.exitProof]));
  for(const [id,p] of Object.entries(doc.plans)){
    if(!/^[0-9a-f]{64}$/.test(p.approval||'')||!WorkNet.targets[id]?.includes(p.target))p.scope='';
  }
  let decisions=Work.reviewWork(doc,nodes);
  if(body!==null){
    if(before!==doc.revision){storeWork(doc);throw Error('线路已变化，请刷新后重新确认')}
    const allowed=Work.isBusiness(body.service)&&WorkNet.targets[body.service];
    if(!allowed||body.target!==undefined&&!allowed.includes(body.target))throw Error('方案参数无效');
    Work.authorize(doc,nodes,body);
    const p=doc.plans[body.service];
    if(p){
      p.approval=crypto.randomBytes(32).toString('hex');
      p.target=body.target||allowed[0];
    }
    decisions=Work.reviewWork(doc,nodes);
  }
  if(doc.revision!==before)storeWork(doc);
  for(const [id,d] of Object.entries(decisions))d.target=doc.plans[id].target;
  return {doc,yaml,nodes,decisions,evidence};
}
let workCache=null;
function runtimeChannel(id,kind){
  const now=Date.now();
  if(!workCache||now<workCache.at||now-workCache.at>=750){
    if(!fs.existsSync(WORK_PATH))return;
    const current=workSnapshot(loadVault());
    workCache={current,at:now,sign:workSigner()};
  }
  return WorkNet.makeChannel(workCache.current,id,kind,workCache.sign);
}
const runtimeGate=WorkNet.createGate({
  resolve:runtimeChannel,
  verify:c=>WorkNet.verifyChannel(c,workSigner()),
  exclude(c,reason){
    const st=loadVault(),snap=workSnapshot(st),p=snap.doc.plans[c.id];
    if(!p||p.approval!==c.approval||p.picked!==c.nodeKey)return;
    const message=({changed:'公网出口变化',country:'地区核验异常',service:'业务站点未通过检查',unconfirmed:'无法确认出口'})[reason]||'工作通道核对异常';
    p.excluded=[...new Set([...(p.excluded||[]),c.nodeKey])];
    snap.doc.revision++;
    snap.doc.history=[{service:c.id,event:message+'，已停用该授权线路',at:new Date().toISOString()},...snap.doc.history].slice(0,50);
    Work.reviewWork(snap.doc,snap.nodes);
    storeWork(snap.doc);
    pushLog('[工作线路] '+message+'。已停止使用对应线路。');
    runtimeGate.invalidate();
  }
});
let lastPatrol=0,patrolFault=false;
function patrolWork(){
  if(!workActive()||syncLock||purityBusy)return;
  try{reviewWorkAfterSync(loadVault())}
  catch{
    workCache=null;runtimeGate.invalidate();
    if(!patrolFault)pushLog('[工作线路] 无法读取本机授权，已停止相应工作连接，等待下轮核对。');
    patrolFault=true;
  }
}
function reviewWorkAfterSync(state){
  if(!workActive())return;
  workCache=null;
  try{
    const prior=readWork().revision,{doc,decisions}=workSnapshot(state);
    if(doc.revision!==prior)pushLog('[工作线路] 订阅或检测已变化，已暂停 '+Object.values(decisions).filter(p=>p.held).length+' 项。');
    lastPatrol=Date.now();patrolFault=false;
  }catch{
    if(!patrolFault)pushLog('[工作线路] 无法核对本机授权，工作订阅将拒绝连接。');
    patrolFault=true;
  }
  runtimeGate.invalidate();
}
// A marker has no traffic rules. Old cores cannot confirm new evidence by name alone.
function sourceMarker(yaml,sign){
  const raw=yaml.replaceAll('\r','').split(/^proxies:[ \t]*\n/m)[1]?.split(/^proxy-groups:/m)[0];
  return raw?'AM-Source-'+sign('generation',raw).slice(0,24):'';
}
function addSourceMarker(yaml){
  const mark=sourceMarker(yaml,workSigner());
  if(!mark)return yaml;
  const flag='  - name: "'+mark+'"\n    type: select\n    hidden: true\n    proxies:\n      - "REJECT"\n';
  // Preserve the first group (the client's default selector) and all old ordering.
  return yaml.replace(/^(?:rule-providers|rules):[ \t]*\n/m,section=>flag+'\n'+section);
}
async function readWorkReceipt(settings,decisions,nodes,channels){
  const result={};
  if(!Object.keys(decisions).length)return result;
  const {proxiesData,ctrlBase,authHeaders}=await detectMihomoController(settings?.mihomoApi,1200);
  if(!proxiesData||!ctrlBase)return result;
  const get=async path=>{
    const r=await fetch(ctrlBase+path,{headers:authHeaders,signal:AbortSignal.timeout(1600),redirect:'error'});
    if(r.ok)return r.json();
  };
  const [config,actual]=await Promise.all([get('/configs'),get('/rules')]);
  if(config?.mode?.toLowerCase()!=='rule'||!Array.isArray(actual?.rules))return result;
  for(const [id,p] of Object.entries(decisions)){
    if(!p.picked)continue;
    const group=Work.groupName(id,p), entry=proxiesData[group];
    const expected=channels[id];
    if(!expected||!nodes.some(n=>n.key===p.picked)||entry?.type!=='Selector'||!Array.isArray(entry?.all)||entry.all.length!==1||entry.now!==entry.all[0]||!expected.includes(entry.now))continue;
    const a=actual.rules;
    if(entry.now===expected[0]&&a.length===2&&a[0].proxy==='REJECT'&&a[0].type?.toLowerCase()==='network'&&a[0].payload?.toLowerCase()==='udp'
       &&a[1].type?.toLowerCase()==='match'&&a[1].proxy===group&&a.every(x=>!x.extra?.disabled&&!x.disabled))result[id]='dedicated';
    else if(a.some(x=>x.proxy===group&&!x.extra?.disabled))result[id]='partial';
  }
  return result;
}


function sendJson(res, data, status = 200) {
  res.writeHead(status, { ...SECURITY_HEADERS, 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data,(k,v)=>k==='lineProof'||k==='exitProof'?undefined:v));
}

function isAllowedLocalHostHeader(rawHost) {
  const h = String(rawHost || '').trim().toLowerCase();
  return /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(h);
}

function isSameOriginUrl(rawUrl, expectedHost) {
  try {
    const u = new URL(String(rawUrl || ''));
    return u.host.toLowerCase() === String(expectedHost || '').trim().toLowerCase();
  } catch {
    return false;
  }
}

let cachedMihomoNoSecret = { checkedAt: 0, value: false };
async function checkMihomoNoSecret(state) {
  const now = Date.now();
  if (now - cachedMihomoNoSecret.checkedAt < 60000) return cachedMihomoNoSecret.value;
  const ctrl = String(state.settings?.mihomoApi?.controllerUrl || '').trim().replace(/\/+$/, '');
  const candidates = [ctrl, 'http://127.0.0.1:9090', 'http://127.0.0.1:9097'].filter(Boolean);
  let noSecret = false;
  for (const base of [...new Set(candidates)]) {
    try {
      const ac = new AbortController();
      const t = setTimeout(() => ac.abort(), 500);
      const r = await fetch(`${base}/version`, { signal: ac.signal });
      clearTimeout(t);
      if (r.ok) {
        noSecret = true;
        break;
      }
    } catch {}
  }
  cachedMihomoNoSecret = { checkedAt: now, value: noSecret };
  return noSecret;
}

function buildSecurityAudit(state, mihomoNoSecret = false) {
  let skipCertVerifyCount = 0;
  try {
    if (fs.existsSync(OUTPUT_YAML_PATH)) {
      const y = fs.readFileSync(OUTPUT_YAML_PATH, 'utf8');
      const m = y.match(/skip-cert-verify:\s*true/gi);
      skipCertVerifyCount = m ? m.length : 0;
    }
  } catch {}
  const socialCfg = state.settings?.routing?.socialIp || {};
  const socialPlats = socialCfg.platforms && typeof socialCfg.platforms === 'object' ? Object.values(socialCfg.platforms) : [];
  const socialIpActive = (socialCfg.globalDomesticTarget && socialCfg.globalDomesticTarget !== 'DIRECT')
    || socialPlats.some((v) => v && v !== 'DIRECT')
    || (Array.isArray(socialCfg.customRules) && socialCfg.customRules.length > 0);
  return {
    csrfProtected: true,
    dnsRebindingProtected: true,
    clickjackingProtected: true,
    vaultAclHardened: true,
    autoInstallSilent: state.settings?.autoUpdate?.autoInstallSilent === true,
    skipCertVerifyCount,
    socialIpActive,
    mihomoNoSecret: Boolean(mihomoNoSecret),
  };
}

function buildTickerRuntimeIntel(state) {
  const anomalies = [];
  const spikeAlerts = [];
  const usageBriefs = [];
  try {
    const hist = loadTrafficHistory();
    const today = getLocalDateKey();
    const todayMap = hist.daily?.[today] || {};
    const enabledAirports = (state.airports || []).filter((a) => a && a.enabled);

    for (const ap of enabledAirports) {
      const q = evaluateAirportQuota(
        ap.status?.userInfoHeader,
        ap.customExpireDate,
        state.settings?.alerts?.expireWarnDays || 14,
        state.settings?.alerts?.lowTrafficPercent || 10
      );
      if (ap.status && ap.status.ok === false) {
        anomalies.push(`同步异常：[${ap.name}] 订阅刷新失败（${ap.status.error || '连接超时'}），已启用本地缓存节点兜底不断网`);
      } else if (ap.status && Number(ap.status.nodeCount) === 0 && ap.status.lastSyncTime) {
        anomalies.push(`节点异常：[${ap.name}] 当前可用节点为 0，请点击机场池「一键更新同步状态」排查`);
      }

      const todayRec = todayMap[ap.id];
      const todayUsed = Math.max(0, Number(todayRec?.used || 0));
      const total = Math.max(0, Number(q.total || 0));
      const used = Math.max(0, Number(q.used || 0));
      if (total > 0) {
        const totalPct = Math.min(100, (used / total) * 100);
        const todayPct = (todayUsed / total) * 100;
        if (todayPct >= 10) {
          spikeAlerts.push(`流量突增提醒：[${ap.name}] 今日一天已消耗 ${todayPct.toFixed(1)}%（${formatBytes(todayUsed)}），套餐累计已用 ${totalPct.toFixed(0)}%`);
        }
        usageBriefs.push(`${ap.name} 已用 ${totalPct.toFixed(0)}%${todayUsed > 10 * 1048576 ? `（今日 ${formatBytes(todayUsed)}）` : `（剩 ${formatBytes(q.remain)}）`}`);
      } else if (todayUsed > 0) {
        if (todayUsed >= 25 * 1073741824) {
          spikeAlerts.push(`高流量提醒：[${ap.name}] 今日已累计消耗 ${formatBytes(todayUsed)}`);
        }
        usageBriefs.push(`${ap.name} 今日已用 ${formatBytes(todayUsed)}`);
      }
    }

    const chainCfg = state.settings?.routing?.chainResidential;
    if (chainCfg && chainCfg.enabled) {
      const enNodes = (chainCfg.nodes || []).filter((n) => n && n.enabled);
      if (enNodes.length === 0) {
        anomalies.push('家宽出口提醒：已开启链式家宽但未勾选任何上岗 IP，当前自动走普通机场池');
      } else if (enNodes.every((n) => n.lastProbe && n.lastProbe.ok === false)) {
        anomalies.push('家宽出口掉线：你勾选的家庭宽带 IP 当前无法连通，已自动退回普通机场池保底不断网，请点此更换其他可用家宽 IP');
      }
    }

    // 检查最近一次同步是否有大量节点下线变动
    const syncRep = state.lastPoolSyncReport;
    if (syncRep && syncRep.syncedAtIso && (Date.now() - Date.parse(syncRep.syncedAtIso)) < 6 * 3600 * 1000) {
      for (const it of (syncRep.items || [])) {
        if (it.removedCount >= 5) {
          anomalies.push(`节点变动提醒：[${it.name}] 最近同步下线 ${it.removedCount} 个节点（当前在线 ${it.totalNodes} 个），已自动重编策略组`);
        }
      }
    }
  } catch {}
  return { anomalies, spikeAlerts, usageBriefs };
}

export function buildSmartPoolStrategyAdvisor(state) {
  const aiPref = Array.isArray(state?.settings?.routing?.aiPreferredAirports) ? state.settings.routing.aiPreferredAirports : [];
  const alertsCfg = state?.settings?.alerts || {};
  const puritySum = summarizePurityMap(state?.nodePurityMap || {});
  const purityByAp = new Map((puritySum.airportSummary || []).map((x) => [x.airport, x]));
  const enabledAps = (Array.isArray(state?.airports) ? state.airports : []).filter((a) => a && a.enabled);
  const autoSyncCurrentlyOn = Boolean(state?.settings?.routing?.purityRouting?.autoSyncVerifiedResidential);

  const items = [];
  let totalVerifiedRes = 0;
  let totalFakeRes = 0;
  let misconfigCount = 0;

  for (const ap of enabledAps) {
    const q = evaluateAirportQuota(
      ap.status?.userInfoHeader,
      ap.customExpireDate,
      alertsCfg?.expireWarnDays || 14,
      alertsCfg?.lowTrafficPercent || 10
    );
    const currentRoles = resolveEffectiveAirportRoles(ap, q, aiPref);
    const billingCycle = ['monthly_reset', 'never_expire'].includes(ap.billingCycle) ? ap.billingCycle : 'auto';
    const totGb = q.total > 0 ? Number((q.total / 1073741824).toFixed(1)) : 0;
    const remBytes = q.total > 0 ? Math.max(0, q.total - (q.used || 0)) : 0;
    const remGb = q.total > 0 ? Number((remBytes / 1073741824).toFixed(1)) : -1;
    const daysLeft = q.daysLeft != null && Number.isFinite(Number(q.daysLeft)) ? Number(q.daysLeft) : null;
    const isUnlimited = totGb <= 0 || currentRoles.includes('unlimited_main');
    const ps = purityByAp.get(ap.name) || null;
    const verifiedResCount = Number(ps?.verifiedResCount || 0);
    const fakeResCount = Number(ps?.fakeResCount || 0);
    const scannedNodes = Number(ps?.nodeCount || 0);
    const resRatio = scannedNodes > 0 ? (verifiedResCount / scannedNodes) : 0;
    totalVerifiedRes += verifiedResCount;
    totalFakeRes += fakeResCount;

    const warnings = [];
    let profileTag = '常规主力';
    let recommendedRoles = [...currentRoles];
    let recommendedBillingCycle = billingCycle;
    let recommendedPriority = Number(ap.priority || 2);
    let recommendedCostProtect = Boolean(ap.costProtect);
    let needsCycleConfirm = false;
    let reason = '当前分工基本合理，保持现状即可。';

    const effectiveLongTerm = (!isUnlimited && daysLeft != null && daysLeft > 365 && (remGb < 800 || remGb < 0)) || billingCycle === 'never_expire';

    if (isUnlimited) {
      if (verifiedResCount > 0) {
        profileTag = '不限量 · 含真家宽';
        recommendedRoles = ['unlimited_main', 'residential_all'];
        recommendedPriority = 1;
        recommendedCostProtect = false;
        reason = `不限流量且含 ${verifiedResCount} 条实测真家宽：推荐同时扛日常/下载与家宽/AI 主力。`;
      } else {
        profileTag = '不限量 · 日常与下载兜底';
        recommendedRoles = ['unlimited_main'];
        recommendedPriority = 2;
        recommendedCostProtect = false;
        reason = '不限流量非家宽节点：最适合扛日常、视频与大文件下载，不占 AI 洁净主池。';
        if (currentRoles.includes('ai_vip') || currentRoles.includes('residential_ai_only')) {
          warnings.push('无实测真家宽，不建议放进 AI 专享主池');
        }
      }
    } else if (remGb >= 500 && !effectiveLongTerm) {
      needsCycleConfirm = !q.expireDateStr && billingCycle === 'auto';
      if (needsCycleConfirm) recommendedBillingCycle = 'monthly_reset';
      if (verifiedResCount > 0) {
        profileTag = '超大流量 · 混装真家宽';
        recommendedRoles = ['monthly_main', 'bulk_download'];
        recommendedPriority = 1;
        recommendedCostProtect = false;
        reason = `余量 ${remGb.toFixed(0)}G 且含 ${verifiedResCount} 条 S/A 级真家宽：建议开启单节点提纯让真家宽供 AI/家宽，同订阅普通高速节点主力扛日常/视频/下载，避免大流量闲置。`;
        if (currentRoles.length === 1 && (currentRoles[0] === 'ai_vip' || currentRoles[0] === 'residential_ai_only')) {
          warnings.push(`剩余 ${remGb.toFixed(0)}G 大流量却只锁 AI 使用，极易闲置浪费`);
        }
      } else {
        profileTag = '超大流量 · 日常与下载主力';
        recommendedRoles = ['monthly_main', 'bulk_download'];
        recommendedPriority = 1;
        recommendedCostProtect = false;
        reason = `余量高达 ${remGb.toFixed(0)}G：最适合做日常极速、视频流媒体与大文件下载主力。`;
      }
    } else if (effectiveLongTerm) {
      profileTag = fakeResCount > 0
        ? '超长期储备 · 含伪家宽'
        : (verifiedResCount > 0 ? '超长期储备 · 含真家宽' : '超长期储备 · 防误烧兜底');
      recommendedRoles = ['backup_never_expire'];
      recommendedBillingCycle = billingCycle === 'auto' ? 'never_expire' : billingCycle;
      recommendedPriority = 4;
      recommendedCostProtect = true;
      reason = `${daysLeft != null ? `剩 ${daysLeft} 天` : '不限时'}长期珍惜流量（余 ${remGb.toFixed(0)}G）：建议作为长期备用防误烧${verifiedResCount > 0 ? `；开启单节点提纯后仍可只取其 ${verifiedResCount} 条真家宽供 AI 容灾` : ''}。`;
      if (currentRoles.includes('monthly_main') || currentRoles.includes('bulk_download')) {
        warnings.push(`${daysLeft != null ? `剩 ${daysLeft} 天` : '不限时'}属超长期珍惜流量，当前按主力/下载消耗易提前烧完`);
      }
    } else if (verifiedResCount >= 2 && resRatio >= 0.35 && remGb < 500) {
      profileTag = '珍惜真家宽 · 专供 AI 与风控';
      recommendedRoles = ['residential_ai_only'];
      recommendedPriority = 1;
      recommendedCostProtect = true;
      reason = `真家宽占比高（${verifiedResCount}/${scannedNodes}）且流量珍贵（余 ${remGb.toFixed(0)}G）：建议专供 AI、支付与风控业务，避开大视频与下载。`;
    } else if (daysLeft != null && daysLeft >= 120 && verifiedResCount > 0 && remGb >= 200) {
      profileTag = '中长期 · AI/家宽辅助';
      recommendedRoles = ['ai_vip'];
      recommendedPriority = 2;
      recommendedCostProtect = false;
      reason = `剩 ${daysLeft} 天且含 ${verifiedResCount} 条真家宽（余 ${remGb.toFixed(0)}G）：适合做 AI/家宽辅助与常规分担，不抢大下载。`;
    } else if (remGb > 0 && remGb < 150 && verifiedResCount === 0) {
      profileTag = '中小流量 · 低优先辅助';
      recommendedRoles = ['monthly_main'];
      recommendedPriority = 3;
      recommendedCostProtect = totGb > 0 && totGb < 120;
      reason = `总流量较小（余 ${remGb.toFixed(1)}G${daysLeft != null ? ` / 剩 ${daysLeft} 天` : ''}）且无真家宽：建议降为低优先辅助，避开大文件下载以免提前耗尽。`;
      if (currentRoles.includes('bulk_download')) {
        warnings.push(`仅剩 ${remGb.toFixed(1)}G 却设为下载专用，极易提前耗尽`);
      }
    } else {
      profileTag = verifiedResCount > 0 ? '常规混装 · 含真家宽' : '常规主力';
      recommendedRoles = currentRoles.length > 0 ? [...currentRoles] : ['monthly_main'];
      recommendedPriority = Number(ap.priority || 2);
      recommendedCostProtect = Boolean(ap.costProtect);
      reason = verifiedResCount > 0
        ? `常规余量（${remGb >= 0 ? remGb.toFixed(0) + 'G' : '未知'}）且含 ${verifiedResCount} 条真家宽：保持主力并由单节点提纯收录真家宽。`
        : '余量与定位均衡，保持当前分工即可。';
    }

    if (fakeResCount > 0) {
      warnings.push(`检出 ${fakeResCount} 条伪家宽（标家宽实为机房），建议开启自动剔除`);
    }

    const curRoleSig = [...currentRoles].sort().join(',');
    const recRoleSig = [...recommendedRoles].sort().join(',');
    const hasDiff = curRoleSig !== recRoleSig
      || recommendedBillingCycle !== billingCycle
      || recommendedPriority !== Number(ap.priority || 2)
      || recommendedCostProtect !== Boolean(ap.costProtect)
      || warnings.length > 0;
    if (warnings.length > 0) misconfigCount += 1;

    items.push({
      id: ap.id,
      name: ap.name,
      totalGb: totGb,
      remGb,
      daysLeft,
      isUnlimited,
      hasExpireHeader: Boolean(q.expireDateStr),
      billingCycle,
      recommendedBillingCycle,
      needsCycleConfirm,
      currentRoles,
      recommendedRoles,
      currentPriority: Number(ap.priority || 2),
      recommendedPriority,
      currentCostProtect: Boolean(ap.costProtect),
      recommendedCostProtect,
      grade: ps?.grade || '',
      bestScore: Number(ps?.bestScore || 0),
      verifiedResCount,
      fakeResCount,
      profileTag,
      warnings,
      reason,
      hasDiff,
    });
  }

  const recommendAutoSyncVerifiedRes = (totalVerifiedRes > 0 || totalFakeRes > 0) && !autoSyncCurrentlyOn;
  return {
    ok: true,
    generatedAt: new Date().toISOString(),
    totalEnabled: items.length,
    misconfigCount,
    totalVerifiedRes,
    totalFakeRes,
    autoSyncCurrentlyOn,
    recommendAutoSyncVerifiedRes,
    items,
  };
}

function serializeAirportForUi(ap, alertsCfg, aiPreferredAirports = []) {
  const q = evaluateAirportQuota(
    ap.status?.userInfoHeader,
    ap.customExpireDate,
    alertsCfg?.expireWarnDays || 14,
    alertsCfg?.lowTrafficPercent || 10
  );
  const effectiveRoles = resolveEffectiveAirportRoles(ap, q, aiPreferredAirports);
  const effectiveRole = effectiveRoles[0] || 'monthly_main';
  const reserve = evaluateLowTrafficReserve(effectiveRoles, q, alertsCfg, ap);
  const rescue = reserve.level === 'none' ? evaluateExpiryRescue(effectiveRoles, q) : { level: 'none', bonus: 0, reason: '' };
  return {
    id: ap.id,
    name: ap.name,
    enabled: Boolean(ap.enabled),
    priority: Number(ap.priority || 1),
    role: VALID_AIRPORT_ROLES.includes(ap.role) ? ap.role : 'auto',
    roles: Array.isArray(ap.roles) ? ap.roles : [],
    effectiveRole,
    effectiveRoles,
    costProtect: Boolean(ap.costProtect),
    billingCycle: ['monthly_reset', 'never_expire'].includes(ap.billingCycle) ? ap.billingCycle : 'auto',
    monthEndBonus: rescue.bonus,
    rescueLevel: rescue.level,
    rescueReason: rescue.reason,
    reserveLevel: reserve.level,
    reserveLocked: reserve.locked,
    reserveMessage: reserve.message,
    killLockBypassed: Boolean(ap.killLockBypassed),
    syncMode: ap.syncMode || 'auto',
    panelUrls: ap.panelUrls || [],
    publishPageUrl: ap.publishPageUrl || '',
    email: ap.email || '',
    emailMasked: maskEmail(ap.email),
    hasPassword: Boolean(ap.password),
    manualSubUrl: ap.manualSubUrl || '',
    customExpireDate: ap.customExpireDate || '',
    notes: ap.notes || '',
    status: ap.status || {},
    quota: q,
  };
}

function timingSafeEqualStr(a, b) {
  const ha = crypto.createHash('sha256').update(String(a || '')).digest();
  const hb = crypto.createHash('sha256').update(String(b || '')).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function verifyBasicAuth(req, expectedPassword) {
  const auth = String(req.headers.authorization || '');
  if (!auth.startsWith('Basic ')) return false;
  let decoded = '';
  try {
    decoded = Buffer.from(auth.slice(6).trim(), 'base64').toString('utf8');
  } catch {
    return false;
  }
  const idx = decoded.indexOf(':');
  if (idx < 0) return false;
  const pwd = decoded.slice(idx + 1);
  return timingSafeEqualStr(pwd, expectedPassword);
}

function startServer() {
  const initSt = loadVault();
  // 安全加固迁移（v3.2.2）：收紧本地密钥与聚合订阅文件 ACL，并将默认静默自动覆盖代码改为手动确认模式
  hardenPrivateFile(KEY_PATH);
  hardenPrivateFile(VAULT_PATH);
  hardenPrivateFile(OUTPUT_YAML_PATH);
  if (!initSt.settings.autoUpdate?.securityHardenedV322) {
    initSt.settings.autoUpdate = {
      ...(initSt.settings.autoUpdate || {}),
      autoInstallSilent: false,
      securityHardenedV322: true,
    };
    saveVault(initSt);
  }
  const adminPassword = String(process.env.ADMIN_PASSWORD || '').trim();
  const isCloudMode = Boolean(adminPassword);
  if (isCloudMode && (!initSt.settings.lanShare?.enabled || !initSt.settings.lanShare?.subToken)) {
    initSt.settings.lanShare = {
      enabled: true,
      subToken: initSt.settings.lanShare?.subToken || crypto.randomBytes(12).toString('hex'),
    };
    saveVault(initSt);
  }
  const bindHost = process.env.SUB_PANEL_HOST || (isCloudMode || initSt.settings.lanShare?.enabled ? '0.0.0.0' : '127.0.0.1');
  const allowLanAdmin = process.env.ALLOW_LAN_ADMIN === '1' || isCloudMode;

  const server = http.createServer(async (req, res) => {
    const remoteIp = req.socket.remoteAddress || '';
    const isLoopback = remoteIp === '127.0.0.1' || remoteIp === '::1' || remoteIp === '::ffff:127.0.0.1';
    const url = new URL(req.url, `http://127.0.0.1:${PORT}`);

    // 云端容器健康检查接口（无敏感信息）
    if (req.method === 'GET' && url.pathname === '/healthz') {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('ok');
      return;
    }

    // 安全防护 1：桌面运行默认仅限本机 127.0.0.1 访问管理面板（Docker/NAS/云端模式可通过 ALLOW_LAN_ADMIN=1 或 ADMIN_PASSWORD 放行）
    if (!isLoopback && !allowLanAdmin && url.pathname !== '/sub') {
      res.writeHead(403, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden: Admin Vault UI is restricted to localhost (127.0.0.1) only.');
      return;
    }

    // 安全防护 2：Host 校验（彻底封死浏览器 DNS Rebinding 攻击本地 25599 端口）
    const reqHostHeader = String(req.headers.host || '').trim();
    if (!allowLanAdmin && url.pathname !== '/sub') {
      if (!isAllowedLocalHostHeader(reqHostHeader)) {
        res.writeHead(403, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Forbidden: Invalid Host header (DNS Rebinding protection).');
        return;
      }
    }

    // 安全防护 3：CSRF 防护（所有写接口与含密钥备份导出强校验同源 Origin / Referer / Sec-Fetch-Site）
    const isMutating = !['GET', 'HEAD', 'OPTIONS'].includes(String(req.method || 'GET').toUpperCase());
    const isSensitiveExport = url.pathname === '/api/export/backup' || url.pathname === '/api/export/yaml';
    if (isMutating || isSensitiveExport) {
      const originHdr = String(req.headers.origin || '').trim();
      const refererHdr = String(req.headers.referer || '').trim();
      const secFetchSite = String(req.headers['sec-fetch-site'] || '').trim().toLowerCase();
      if (originHdr && !isSameOriginUrl(originHdr, reqHostHeader)) {
        res.writeHead(403, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Forbidden: Cross-origin request blocked (CSRF protection).');
        return;
      }
      if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'none') {
        res.writeHead(403, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Forbidden: Cross-site request blocked (CSRF protection).');
        return;
      }
      if (!originHdr && refererHdr && !isSameOriginUrl(refererHdr, reqHostHeader)) {
        res.writeHead(403, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Forbidden: Cross-origin referer blocked (CSRF protection).');
        return;
      }
    }

    // 云端安全防护：配置了 ADMIN_PASSWORD 时，管理面板与全部 /api 接口必须通过密码校验
    if (isCloudMode && url.pathname !== '/sub') {
      if (!verifyBasicAuth(req, adminPassword)) {
        res.writeHead(401, {
          ...SECURITY_HEADERS,
          'Content-Type': 'text/plain; charset=utf-8',
          'WWW-Authenticate': 'Basic realm="AirportManager Admin (Username: admin)"',
        });
        res.end('Unauthorized: Please enter your ADMIN_PASSWORD (username can be admin).');
        return;
      }
    }

    try {
      if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
        const html = fs.readFileSync(path.join(getActivePublicDir(), 'index.html'), 'utf8');
        res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(html);
        return;
      }

      if (req.method === 'GET' && url.pathname === '/i18n.js') {
        const activePub = getActivePublicDir();
        const i18nPath = fs.existsSync(path.join(activePub, 'i18n.js'))
          ? path.join(activePub, 'i18n.js')
          : path.join(PUBLIC_DIR, 'i18n.js');
        if (fs.existsSync(i18nPath)) {
          res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end(fs.readFileSync(i18nPath, 'utf8'));
          return;
        }
      }

      if (req.method === 'GET' && url.pathname === '/mascot.png') {
        const activePub = getActivePublicDir();
        const mascotPath = fs.existsSync(path.join(activePub, 'mascot.png'))
          ? path.join(activePub, 'mascot.png')
          : path.join(PUBLIC_DIR, 'mascot.png');
        if (fs.existsSync(mascotPath)) {
          res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' });
          res.end(fs.readFileSync(mascotPath));
          return;
        }
      }

      if (req.method === 'GET' && url.pathname === '/rules/pihole-stevenblack.txt') {
        const cachePath = path.join(CACHE_DIR, 'pihole-stevenblack.txt');
        const forceRefresh = url.searchParams.get('refresh') === '1';
        let content = '';
        try {
          if (!forceRefresh && fs.existsSync(cachePath)) {
            const st = fs.statSync(cachePath);
            if (Date.now() - st.mtimeMs < 8 * 3600 * 1000 && st.size > 10000) {
              content = fs.readFileSync(cachePath, 'utf8');
            }
          }
          if (!content) {
            const vault = loadVault();
            const fetched = await smartFetch(
              'https://raw.githubusercontent.com/StevenBlack/hosts/master/hosts',
              { method: 'GET', headers: { 'User-Agent': 'AirportManager/3.3' }, timeoutMs: 22000 },
              vault.settings?.localProxyPorts || [],
              () => {}
            );
            if (fetched.status >= 200 && fetched.status < 300 && fetched.body) {
              const domains = [];
              const seen = new Set();
              for (const rawLine of fetched.body.split(/\r?\n/)) {
                const line = rawLine.trim();
                if (!line || line.startsWith('#')) continue;
                const m = line.match(/^0\.0\.0\.0\s+([a-z0-9.-]+\.[a-z]{2,})\b/i);
                if (!m) continue;
                const dom = m[1].toLowerCase();
                if (dom === 'localhost' || dom.endsWith('.local') || seen.has(dom)) continue;
                seen.add(dom);
                domains.push(`+.${dom}`);
              }
              if (domains.length > 1000) {
                content = `# Pi-hole Official Default Blocklist (StevenBlack Unified Hosts -> Mihomo domain text)\n# Updated: ${new Date().toISOString()} | Domains: ${domains.length}\n${domains.join('\n')}\n`;
                fs.writeFileSync(cachePath, content, 'utf8');
              }
            }
          }
        } catch {}
        if (!content && fs.existsSync(cachePath)) {
          content = fs.readFileSync(cachePath, 'utf8');
        }
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
        res.end(content || '# Pi-hole StevenBlack list loading\n');
        return;
      }

      if (req.method === 'GET' && url.pathname === '/sub') {
        const state = loadVault();
        if (isCloudMode || !isLoopback) {
          const reqToken = url.searchParams.get('token') || '';
          const expectedToken = state.settings.lanShare?.subToken || '';
          if (!state.settings.lanShare?.enabled || !expectedToken || !timingSafeEqualStr(reqToken, expectedToken)) {
            res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Forbidden: Invalid subscription token.');
            return;
          }
        }
        if (!fs.existsSync(OUTPUT_YAML_PATH)) {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('尚未聚合任何机场节点，请先在 http://127.0.0.1:25599 添加并同步至少一个机场。');
          return;
        }
        const yaml = fs.readFileSync(OUTPUT_YAML_PATH, 'utf8');
        let sumUsed = 0;
        let sumTotal = 0;
        for (const ap of state.airports) {
          if (!ap.enabled) continue;
          const q = evaluateAirportQuota(ap.status?.userInfoHeader, ap.customExpireDate);
          if (!q.isExpired && q.total > 0) {
            sumUsed += q.used;
            sumTotal += q.total;
          }
        }
        const headers = {
          'Content-Type': 'text/yaml; charset=utf-8',
          'Content-Disposition': `attachment; filename="AirportManager-AI.yaml"`,
          'profile-update-interval': '1',
        };
        if (sumTotal > 0) {
          headers['subscription-userinfo'] = `upload=0; download=${sumUsed}; total=${sumTotal}; expire=0`;
        }
        res.writeHead(200, headers);
        res.end(yaml);
        return;
      }

      // 一键扫描本机当前运行的用户桌面程序（方便点击加入指定应用分流）
      if (req.method === 'GET' && url.pathname === '/api/running-apps') {
        const rawApps = await detectRunningUserApps();
        const sysNoiseRe = /^(?:airportmanager|applicationframehost|appvshnotify|atservice|chsime|chxsmartscreen|cortexlauncherservice|crashpad_handler|crossdevice.*|dashost|defender.*|eoaexperiences|filecoauth|filesynchelper|gameinput.*|gamingservices.*|igcc.*|intel.*|ipf_.*|microsoftedgeupdate|moUsoCoreWorker|runtimebroker|searchhost|securityhealth.*|shellexperiencehost|smartscreen|startmenuexperiencehost|systemsettings|textinputhost|widgetservice|widgets|wmiprvse|audiodg|conhost|csrss|ctfmon|dllhost|dwm|explorer|fontdrvhost|lsass|msdtc|nvcontainer|nvdisplay.*|registry|services|sihost|smss|spoolsv|svchost|taskhostw|wininit|winlogon)(?:\.exe)?$/i;
        const apps = rawApps.filter((a) => !sysNoiseRe.test(String(a || '').trim()));
        sendJson(res, { ok: true, apps });
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/state') {
        const state = loadVault();
        // 打开面板时非阻塞静默顺带检查一次安装包更新、全栈热更新与云端规则热刷（均内置防抖）
        checkAppUpdate({ silent: true }).catch(() => {});
        hotfixManager.checkHotfix({ silent: true }).catch(() => {});
        checkCloudRuleUpdateAndHotRefresh(false).catch(() => {});
        const [processes, activeProxyPort, autostartEnabled, warnings, mihomoNoSecret] = await Promise.all([
          detectClashProcess(),
          detectActiveProxyPort(state.settings.localProxyPorts),
          getAutostartEnabled(),
          checkAndTriggerAlerts(state),
          checkMihomoNoSecret(state),
        ]);
        const securityAudit = buildSecurityAudit(state, mihomoNoSecret);
        const lanIp = getLanIpv4();
        const reqProto = String(req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim();
        const reqHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
        const isPublicHost = Boolean(reqHost) && !/^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(reqHost);
        const subToken = state.settings.lanShare?.subToken || '';
        const localSubUrl =
          (isCloudMode || isPublicHost) && state.settings.lanShare?.enabled && subToken && reqHost
            ? `${reqProto}://${reqHost}/sub?token=${subToken}`
            : `http://127.0.0.1:${PORT}/sub`;
        const lanSubUrl =
          !isCloudMode && state.settings.lanShare?.enabled && lanIp
            ? `http://${lanIp}:${PORT}/sub?token=${subToken}`
            : '';
        sendJson(res, {
          appVersion: hotfixManager.getEffectiveVersion(),
          baseAppVersion: APP_VERSION,
          updateInfo: cachedUpdateInfo,
          hotfixInfo: hotfixManager.getStatus(),
          cloudBroadcast: _lastCloudBroadcast,
          cloudRuleHotStatus: {
            ...cloudRetryStatus(),
            lastStamp: _lastCloudRuleStamp,
            lastCheckedAt: _lastCloudRuleCheckAt ? new Date(_lastCloudRuleCheckAt).toISOString() : '',
            lastHotRefreshedAt: _lastCloudRuleHotRefreshedAt,
          },
          installDir: __dirname,
          localSubUrl,
          lanSubUrl,
          lanIp,
          presets: ROUTING_PRESETS,
          adBlockSources: ADBLOCK_SOURCES,
          extraRulePacksCatalog: EXTRA_RULE_PACKS,
          processes,
          activeProxyPort,
          autostartEnabled,
          warnings,
          securityAudit,
          settings: state.settings,
          airports: state.airports.map((a) =>
            serializeAirportForUi(a, state.settings.alerts, state.settings.routing?.aiPreferredAirports || [])
          ),
          lastAggregation: state.lastAggregation,
          lastPoolSyncReport: state.lastPoolSyncReport || null,
          tickerIntel: buildTickerRuntimeIntel(state),
          chainSiteCatalog: CHAIN_SITE_CATALOG,
          lastProbeReport: state.lastProbeReport || null,
          lastAiAudit: state.lastAiAudit || null,
          lastAiCleanReport: state.lastAiCleanReport || null,
          puritySummary: summarizePurityMap(state.nodePurityMap || {}),
          purityUntestedCount: countUntestedPurityNodes(state),
          puritySyncGap: await inspectPuritySyncGap(state),
          purityNodeOptions: buildPurityNodeOptions(state),
          purityPinGroups: buildPurityPinGroups(state),
          lastBandwidthAudit: state.lastBandwidthAudit || null,
          aiMemorySummary: summarizeAiMemory(state),
          chromeGeoCheck: readChromeVariationsCountry(),
          networkLeakCheck: inspectLocalIpv6LeakRisk(),
          logs: runtimeLogs.slice(-70),
        });
        return;
      }

      // 🧠 AI 节点记忆库查询 / 增量嗅探 / 手动置顶与拉黑洗白
      if (req.method === 'GET' && url.pathname === '/api/ai-memory') {
        const state = loadVault();
        sendJson(res, {
          ok: true,
          memory: summarizeAiMemory(state),
          chromeGeoCheck: readChromeVariationsCountry(),
        });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/ai-memory/sniff') {
        const body = await readJsonBody(req).catch(() => ({}));
        const state = loadVault();
        const mode = ['new_only', 'all', 'recheck_blocked'].includes(body.mode) ? body.mode : 'new_only';
        const maxNodes = Number(body.maxNodes || (mode === 'all' ? 24 : 14));
        const resObj = await sniffAiNodesAndMemorize(state, { mode, maxNodes, silent: false });
        sendJson(res, resObj, resObj.ok ? 200 : (resObj.busy ? 409 : 400));
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/ai-memory/action') {
        const body = await readJsonBody(req).catch(() => ({}));
        const state = loadVault();
        const mem = ensureAiNodeMemory(state);
        const action = String(body.action || '');
        const nodeName = String(body.name || '').trim();
        let needRebuild = false;

        if (action === 'toggle_auto_sniff') {
          mem.autoSniffNewNodes = Boolean(body.enabled);
          pushLog(mem.autoSniffNewNodes ? '🧠 已开启「同步发现新节点后自动后台增量嗅探 AI 可用性」。' : '🧠 已关闭新节点自动后台 AI 嗅探（仍可随时手动一键嗅探）。');
        } else if (action === 'pin_golden' && nodeName) {
          const prev = mem.nodes[nodeName] || {};
          mem.nodes[nodeName] = {
            ...prev,
            status: 'golden',
            manualLock: 'golden',
            failStreak: 0,
            successCount: Math.max(1, Number(prev.successCount || 0)),
            reason: '用户手动置顶为黄金 AI 节点',
            lastTestedAt: prev.lastTestedAt || new Date().toISOString(),
          };
          needRebuild = true;
          pushLog(`🏆 已手动置顶 AI 黄金节点「${nodeName}」并重建订阅。`);
        } else if (action === 'block_node' && nodeName) {
          const prev = mem.nodes[nodeName] || {};
          mem.nodes[nodeName] = {
            ...prev,
            status: 'blocked',
            manualLock: 'blocked',
            failStreak: Math.max(2, Number(prev.failStreak || 0)),
            reason: '用户手动移出 AI 池（日常/视频仍正常使用）',
            lastTestedAt: new Date().toISOString(),
          };
          needRebuild = true;
          pushLog(`🚫 已手动将「${nodeName}」移出 AI 池（仅隔离 AI，不影响日常/视频）。`);
        } else if (action === 'unblock_node' && nodeName) {
          delete mem.nodes[nodeName];
          needRebuild = true;
          pushLog(`♻️ 已清除「${nodeName}」的 AI 记忆标记，下次将重新参与优选。`);
        } else if (action === 'clear_blocked') {
          for (const [k, v] of Object.entries(mem.nodes)) {
            if (v && (v.status === 'blocked' || v.status === 'warn' || v.manualLock === 'blocked')) {
              delete mem.nodes[k];
            }
          }
          needRebuild = true;
          pushLog('♻️ 已清空全部 AI 异常/拉黑记忆，所有非港节点恢复参选并重建订阅。');
        } else if (action === 'clear_all') {
          mem.nodes = {};
          mem.lastSniffAt = '';
          needRebuild = true;
          pushLog('🗑️ 已重置全部 AI 节点战绩记忆库并重建订阅。');
        } else {
          return sendJson(res, { ok: false, error: '不支持的操作类型' }, 400);
        }

        saveVault(state);
        if (needRebuild) await rebuildMasterAggregation(state, pushLog);
        sendJson(res, { ok: true, rebuilt: needRebuild, memory: summarizeAiMemory(state) });
        return;
      }

      // 🌍 云端 AI / 流媒体各国开放与封锁变动巡检（只读提醒，绝不擅自放行锁区节点）
      if(req.method==='GET'&&['/api/policy-checks','/api/region-policy'].includes(url.pathname)){
        return sendJson(res,{ok:true,policy:officialWatch().snapshot()});
      }
      if(req.method==='POST'&&url.pathname==='/api/region-policy/check'){
        if(!isLoopback||req.headers['x-policy-check']!=='1'||!/^application\/json\b/i.test(req.headers['content-type']||''))
          return sendJson(res,{ok:false,error:'请在本机页面启动巡检'},403);
        const before=officialWatch().snapshot().watch;
        if(!before.running&&before.last&&Date.now()>=before.last&&Date.now()-before.last<300000)
          return sendJson(res,{ok:false,error:'距离上次巡检不足 5 分钟，请稍后重试'},429);
        schedulePolicyCheck(true);
        return sendJson(res,{ok:true,policy:officialWatch().snapshot()},202);
      }

      if (req.method === 'POST' && url.pathname === '/api/region-policy/ack') {
        const body = await readJsonBody(req).catch(() => ({}));
        const state = loadVault();
        state.settings.lastSeenPolicyVersion = String(body.version || '').trim();
        saveVault(state);
        sendJson(res, { ok: true, lastSeenVersion: state.settings.lastSeenPolicyVersion });
        return;
      }

      // 🛟 一键恢复纯净稳态（清空历史 AI 置顶、单平台覆盖、全局锁区与拉黑记忆，不删机场账号/自定义域名，并自动备份旧 YAML）
      if (req.method === 'POST' && url.pathname === '/api/routing/reset-clean') {
        const state = loadVault();
        state.settings.routing = {
          ...(state.settings.routing || {}),
          routingProfile: 'pro',
          useAiIsolation: true,
          lockedRegion: '',
          pinnedAiNodes: [],
          unlockFixOverrides: {},
        };
        const mem = ensureAiNodeMemory(state);
        mem.nodes = {};
        mem.lastSniffAt = '';
        saveVault(state);
        await rebuildMasterAggregation(state, pushLog);
        pushLog('🛟 已一键恢复「纯净黄金5轨稳态」（清空历史置顶/覆盖/异常记忆，保留全部机场与自定义域名），请到代理客户端点一次「更新订阅」生效。');
        sendJson(res, { ok: true, message: '已恢复纯净稳态并重建 /sub（旧配置已自动备份至 data/backups）' });
        return;
      }

      // 🔄 客户端订阅同步状态实时自检（对比本地最新 /sub 与 Mihomo 控制器当前已加载配置，消除“改了却没点更新订阅”的认知落差）
      if(req.method==='POST'&&(
        (['/api/check-ai-routes','/api/ai-node-audit'].includes(url.pathname)&&aiWorkSet())||
        (url.pathname==='/api/youtube/fix-vpn-block'&&hasWorkFor('social'))))
          return sendJson(res,{ok:false,error:workPause},409);
      if (req.method === 'POST' && url.pathname === '/api/check-ai-routes') {
        if (checkingServices) return sendJson(res,{ok:false,error:'检测已在进行'},409);
        checkingServices = true;
        try {
          const state = loadVault();
          const {ctrlBase,authHeaders,proxiesData} = await detectMihomoController(state.settings.mihomoApi,1500);
          const candidates = (proxiesData?.['T1-极净防风控池']?.all || [])
            .filter(n => proxiesData[n] && !proxiesData[n].all && state.nodePurityMap?.[n]).slice(0,18);
          if (!candidates.length) return sendJson(res,{ok:false,error:'没有已加载的 T1 节点'},400);
          const checks = {};
          for (let i=0; i<candidates.length; i+=3) {
            await Promise.all(candidates.slice(i,i+3).map(async n => {
              const [chatgptOk,claudeOk,geminiOk] = await Promise.all(['https://chatgpt.com','https://claude.ai','https://gemini.google.com/app']
                .map(url => mihomoProbeNodeDelay(ctrlBase,authHeaders,n,url,'200-299',4500)));
              checks[n] = {chatgptOk,claudeOk,geminiOk,at:new Date().toISOString()};
            }));
          }
          const latest = loadVault();
          if(aiWorkSet())return sendJson(res,{ok:false,error:workPause},409);
          latest.serviceChecks = {...latest.serviceChecks,...checks};
          await rebuildMasterAggregation(latest,pushLog);
          const counts = ['chatgptOk','claudeOk','geminiOk'].map(k => Object.values(checks).filter(x => x[k]>0).length);
          pushLog('[分流] T1 访问测试 ' + candidates.length + ' 条，ChatGPT / Claude / Gemini 通过数 ' + counts.join(' / '));
          sendJson(res,{ok:true,counts,total:candidates.length});
        } finally { checkingServices = false; }
        return;
      }

      if(url.pathname==='/api/work-lines'||url.pathname.startsWith('/api/work-lines/')){
        res.setHeader('Cache-Control','no-store');
        if(!isLoopback||isCloudMode||!isAllowedLocalHostHeader(reqHostHeader))return sendJson(res,{ok:false},403);
        const sub=url.pathname.match(/^\/api\/work-lines\/sub\/(all|[a-z]+)$/)?.[1];
        if(req.method==='GET'&&sub&&(sub==='all'||Work.isBusiness(sub))){
          let text=Work.rejectOnly;
          try{
            if(!syncLock&&!purityBusy&&workActive()){
              const snap=workSnapshot(loadVault());
              text=WorkNet.guardedProfile(sub,snap,workSigner(),req.socket.localPort);
            }
          }catch{pushLog('[工作线路] 核对异常，本次仅输出拒绝规则')}
          res.writeHead(200,{...SECURITY_HEADERS,'Content-Type':'text/yaml; charset=utf-8',
            'Content-Disposition':'attachment; filename="AirportManager-Work-'+sub+'.yaml"','profile-update-interval':'1'});
          return res.end(text);
        }
        const writing=req.method==='POST';
        if(url.pathname!=='/api/work-lines'||(!writing&&req.method!=='GET'))return sendJson(res,{ok:false},404);
        if(writing&&(req.headers['x-work-lines']!=='1'||!/^application\/json\b/i.test(req.headers['content-type']||'')))
          return sendJson(res,{ok:false,error:'需要新版界面'},400);
        let body=null;
        if(writing){
          body=await readJsonBody(req).catch(()=>null);
          if(!body||Array.isArray(body)||typeof body!=='object')return sendJson(res,{ok:false},400);
        }
        try{
          if(writing&&(syncLock||purityBusy))return sendJson(res,{ok:false,error:'正在同步或复测，请稍后刷新'},409);
          const st=loadVault();
          const snap=workSnapshot(st,body);
          const {doc,nodes,decisions}=snap;
          if(writing)runtimeGate.invalidate();
          const view=Work.viewWork(doc,nodes,decisions);
          view.gatewayVersion=2;
          view.patrol={at:lastPatrol,fault:patrolFault,intervalSeconds:60};
          view.targets=WorkNet.targets;
          view.changes=(st.subscriptionChanges||[]).slice(0,6).map(({at,summary})=>({at,summary}));
          const links={},sign=workSigner();
          for(const id of Object.keys(decisions)){
            links[id]=['solo','all'].map(kind=>{
              const c=WorkNet.makeChannel(snap,id,kind,sign);
              return c?WorkNet.gateName(id,c.endpoint):null;
            });
          }
          view.receipt=await readWorkReceipt(st.settings,decisions,nodes,links).catch(()=>({}));
          view.activity={};
          for(const id of Object.keys(decisions)){
            const receipt=view.receipt[id];
            if(receipt)view.activity[id]=runtimeGate.info(id,receipt==='dedicated'?'solo':'all');
          }
          if(doc.revision!==readWork().revision)return sendJson(res,{ok:false,error:'线路已变化，请重新读取'},409);
          return sendJson(res,view);
        }catch(e){
          const msg=/^(版本|线路已|方案参数|请选择|节点缺失|订阅|跳过证书|连接类型|已排除|缺少|地区或|多个来源|待重新|住宅证据|该服务|同名来源)/.test(e.message)?e.message:'本机工作配置暂时不可用';
          return sendJson(res,{ok:false,error:msg},writing?409:503);
        }
      }


      if (req.method === 'GET' && url.pathname === '/api/route-review') {
        const st=loadVault(), automation=automaticChecks(st);
        const common={automation,due:countUntestedPurityNodes(st),total:st.lastAggregation?.totalNodes??null,
          lastSync:st.lastAggregation?.time||'',running:!!getPurityScanProgress()?.running};
        res.setHeader('Cache-Control','no-store');
        if(!fs.existsSync(OUTPUT_YAML_PATH))return sendJson(res,{ok:true,...common,review:null});
        try{
          const before=fs.statSync(OUTPUT_YAML_PATH);
          const review=await reviewLocalRoutes(fs.readFileSync(OUTPUT_YAML_PATH,'utf8'),st.settings);
          const after=fs.statSync(OUTPUT_YAML_PATH);
          if(before.mtimeMs!==after.mtimeMs||before.size!==after.size||before.ino!==after.ino)
            return sendJson(res,{ok:false,retry:true},409);
          return sendJson(res,{ok:true,...common,review});
        }catch{return sendJson(res,{ok:false,error:'分流快照暂时不可读'},503)}
      }
      if (req.method === 'POST' && url.pathname === '/api/route-automation') {
        const body=await readJsonBody(req);
        if(body?.enable!==true)return sendJson(res,{ok:false},400);
        const st=loadVault(),automation=enableChecks(st);
        saveVault(st);
        pushLog('[分流] 已启用定时订阅与到期复测，保留原有分流设置。');
        return sendJson(res,{ok:true,automation});
      }


      if (req.method === 'GET' && url.pathname === '/api/route-health') {
        const state = loadVault();
        const {ctrlBase, authHeaders, proxiesData} = await detectMihomoController(state.settings.mihomoApi, 1500);
        if (!proxiesData) return sendJson(res, {ok:false,error:'未连接到代理内核'});
        const response = await fetch(ctrlBase + '/connections', {headers: authHeaders,signal: AbortSignal.timeout(3000)});
        if (!response.ok) return sendJson(res, {ok:false,error:'无法读取活动连接'});
        const rows = routeRows((await response.json()).connections || [], proxiesData, state);
        const drift = fs.existsSync(OUTPUT_YAML_PATH) ? groupDrift(fs.readFileSync(OUTPUT_YAML_PATH,'utf8'),proxiesData) : null;
        const activePurity = activePuritySnapshot(state);
        const sources = state.airports.map(ap => {
          const active = activePurity.byAirport.get(String(ap.name || '').trim());
          const file=path.join(CACHE_DIR,ap.id+'.yaml');
          const nodes=fs.existsSync(file)?extractAndPrefixProxyBlocks(fs.readFileSync(file,'utf8'),ap.name):[];
          const records=nodes.map(n=>state.nodePurityMap?.[n.name]);
          return {name:ap.name,enabled:ap.enabled,count:nodes.length,at:ap.lastCheckedAt || ap.status?.lastSyncTime,
            insecure:nodes.filter(n=>skipsVerification(n.yamlBlock)).length,cn:records.filter(x=>x?.country==='CN' || x?.countries?.includes('CN')).length,
            ...(ap.enabled && activePurity.available && active ? active :
              {activeCount:null,untestedCount:null,expiredCount:null,stale:null})};
        });
        const slow=(state.lastBandwidthAudit?.results||[]).filter(x=>x.slow && freshAt(x.testedAt,168)).map(x=>x.name);
        sendJson(res, {ok:true,rows,drift,logs:runtimeLogs.slice(-150),sources,slow,auto:state.settings.autoSync,
          autoPurity:!!state.settings.routing.purityRouting?.autoScanEnabled,
          purityHours:state.settings.routing.purityRouting?.autoScanHours || 24,
          changes:(state.subscriptionChanges||[]).slice(0,30)});
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/client-sync-status') {
        const state = loadVault();
        const { proxiesData } = await detectMihomoController(state.settings?.mihomoApi, 1400);
        if (!proxiesData) {
          sendJson(res, { ok: true, status: 'no_controller' });
          return;
        }
        const skipTypes = new Set(['Selector', 'URLTest', 'Fallback', 'LoadBalance', 'Direct', 'Reject', 'RejectDrop', 'Compatible', 'Pass', 'Relay']);
        const loadedLeafNames = Object.entries(proxiesData)
          .filter(([n, info]) => info && !skipTypes.has(info.type) && !/^DIRECT$|^REJECT$/i.test(n))
          .map(([n]) => n);
        const hasAggCore = Boolean(proxiesData['🤖 AI专属解锁 (隔离港澳锁区)'] || proxiesData['🚀 日常上网主选']);
        const localTotal = Number(state.lastAggregation?.totalNodes || 0);

        if (!hasAggCore) {
          sendJson(res, {
            ok: true,
            status: 'other_profile',
            loadedNodeCount: loadedLeafNames.length,
            localNodeCount: localTotal,
            message: `代理客户端当前正运行其他订阅（${loadedLeafNames.length} 节点），尚未切换到本机聚合订阅 /sub（${localTotal} 节点）。`,
          });
          return;
        }

        // 检查最新生成的 /sub 里的锁定专线组与节点是否都已同步进客户端
        const missingGroups = [];
        let localAiTop = '';
        let drift = [];
        if (fs.existsSync(OUTPUT_YAML_PATH)) {
          try {
            const y = fs.readFileSync(OUTPUT_YAML_PATH, 'utf8');
            drift = groupDrift(y, proxiesData);
            for (const m of y.matchAll(/^\s*-\s*name:\s*"(🔒 [^"]+)"/gm)) {
              if (!proxiesData[m[1]]) missingGroups.push(m[1]);
            }
            const aiM = y.match(/name:\s*"🤖 AI专属解锁 \(隔离港澳锁区\)"[\s\S]*?proxies:\r?\n\s*-\s*"([^"]+)"/);
            if (aiM) localAiTop = aiM[1];
          } catch {}
        }
        const clientAiAll = Array.isArray(proxiesData['🤖 AI专属解锁 (隔离港澳锁区)']?.all)
          ? proxiesData['🤖 AI专属解锁 (隔离港澳锁区)'].all
          : [];
        const aiTopMismatch = Boolean(localAiTop && clientAiAll[0] && clientAiAll[0] !== localAiTop);
        const nodeDelta = Math.abs(localTotal - loadedLeafNames.length);

        if (drift.length || missingGroups.length > 0 || aiTopMismatch || (localTotal > 0 && nodeDelta > 3)) {
          const reasons = [];
          if (drift.length) reasons.push('策略组成员或顺序不同：' + drift.join('、'));
          if (missingGroups.length > 0) reasons.push(`缺少新锁定专线 ${missingGroups.join('、')}`);
          if (aiTopMismatch) reasons.push('AI 首选策略已更新');
          if (localTotal > 0 && nodeDelta > 3) reasons.push(`节点数差异（本机 ${localTotal} vs 客户端 ${loadedLeafNames.length}）`);
          sendJson(res, {
            ok: true,
            status: 'out_of_sync',
            loadedNodeCount: loadedLeafNames.length,
            localNodeCount: localTotal,
            missingGroups,
            message: `本机聚合订阅 /sub 已更新，但代理客户端仍在跑旧配置（${reasons.join('；')}）——请到 FlClash / Clash Verge 点一次「更新订阅」！`,
          });
          return;
        }

        sendJson(res, {
          ok: true,
          status: 'synced',
          loadedNodeCount: loadedLeafNames.length,
          localNodeCount: localTotal,
        });
        return;
      }

      // Never probe an arbitrary pasted URL, even for legacy clients.
      if (req.method === 'POST' && url.pathname === '/api/learned-rules/probe') {
        return sendJson(res,{ok:false,error:'已停用任意网址试连。请在政策中心本地查域名。'},410);
      }
      if (req.method === 'POST' && url.pathname === '/api/learned-rules/save') {
        const body = await readJsonBody(req);
        const state = loadVault();
        state.settings.routing.learnedRules = Array.isArray(state.settings.routing.learnedRules)
          ? state.settings.routing.learnedRules
          : [];
        const domain = String(body.domain || '').replace(/^https?:\/\//i, '').split(/[/?#:]/)[0].trim().toLowerCase();
        if (body.action === 'delete') {
          state.settings.routing.learnedRules = state.settings.routing.learnedRules.filter((r) => r.domain !== domain);
          saveVault(state);
          await rebuildMasterAggregation(state, pushLog);
          return sendJson(res, { ok: true, learnedRules: state.settings.routing.learnedRules });
        }
        const target=String(body.target||'').toUpperCase();
        if(!isLoopback||body.confirm!==true||body.localOnly!==true||domain!==body.domain||domain.length>253||
          !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain)||
          /(?:^|\.)(?:local|internal|localhost|arpa|invalid|test|lan|home|onion)$/.test(domain)||
          !['US','JP','SG','HK','KR','TW','DE','GB','AI','DIRECT','US_MEDIA','MAIN','DAILY'].includes(target)){
          return sendJson(res,{ok:false,error:'请在本机确认完整域名和日常分流目标'},400);
        }
        const localOnly=true;
        const list = state.settings.routing.learnedRules.filter((r) => r.domain !== domain);
        list.unshift({ domain, target, localOnly, rejectMissing:true, note: '', addedAt: new Date().toISOString().slice(0, 10) });
        state.settings.routing.learnedRules = list.slice(0, 100);
        saveVault(state);
        await rebuildMasterAggregation(state,pushLog);
        sendJson(res, { ok: true, learnedRules: state.settings.routing.learnedRules });
        return;
      }

function pruneStalePinnedAiNodes(state, log = pushLog) {
  const pinned = Array.isArray(state.settings?.routing?.pinnedAiNodes) ? state.settings.routing.pinnedAiNodes : [];
  if (pinned.length === 0) return 0;
  const explicit = Array.isArray(state.settings?.routing?.aiPreferredAirports) ? state.settings.routing.aiPreferredAirports.filter(Boolean) : [];
  const roleVips = (state.airports || [])
    .filter((a) => a && a.enabled)
    .filter((a) => {
      const rs = resolveEffectiveAirportRoles(a, a.quota, explicit);
      return rs.includes('residential_ai_only') || rs.includes('residential_all') || rs.includes('ai_vip');
    })
    .map((a) => a.name);
  const allowed = new Set([...explicit, ...roleVips]);
  if (allowed.size === 0) return 0;
  const kept = pinned.filter((nodeName) => {
    const m = String(nodeName).match(/^\[([^\]]+)\]\s/);
    return m ? allowed.has(m[1]) : false;
  });
  const removed = pinned.length - kept.length;
  if (removed > 0) {
    state.settings.routing.pinnedAiNodes = kept;
    log(`🧹 已自动清理 ${removed} 个非当前家宽/AI 池的旧置顶节点，确保 AI 流量不被旧节点截胡`);
  }
  return removed;
}

function buildPurityNodeOptions(state) {
  const purityMap = state.nodePurityMap && typeof state.nodePurityMap === 'object' ? state.nodePurityMap : {};
  const seen = new Set();
  const list = [];
  const tierRank = { T1: 0, T2: 1, T3: 2 };
  const chainCfg = state.settings?.routing?.chainResidential;
  if (chainCfg?.enabled && Array.isArray(chainCfg.nodes)) {
    for (const cn of chainCfg.nodes.filter((x) => x && x.enabled && x.server && x.port).slice(0, 25)) {
      const fullName = `[链式家宽] ${String(cn.name || cn.server).replace(/[\r\n"\\]/g, '').trim()}`;
      if (!seen.has(fullName)) {
        seen.add(fullName);
        list.push({
          name: fullName,
          airport: '链式家宽',
          tier: '',
          score: -1,
          country: cn.lastProbe?.residentialVerdict&&cn.lastProbe.ok===true?cn.lastProbe.country:'',
        });
      }
    }
  }
  for (const ap of (Array.isArray(state.lastAggregation?.nodesByAirport) ? state.lastAggregation.nodesByAirport : [])) {
    for (const rawName of (Array.isArray(ap.nodes) ? ap.nodes : [])) {
      const name = String(rawName || '').trim();
      if (!name || seen.has(name)) continue;
      seen.add(name);
      const rec = purityMap[name];
      list.push({
        name,
        airport: ap.name || '',
        tier: rec?.tier || '',
        score: rec ? Number(rec.score || 0) : -1,
        country: rec?.country || '',
      });
    }
  }
  list.sort((a, b) => {
    const ra = a.tier ? (tierRank[a.tier] ?? 3) : 4;
    const rb = b.tier ? (tierRank[b.tier] ?? 3) : 4;
    if (ra !== rb) return ra - rb;
    if (b.score !== a.score) return b.score - a.score;
    return a.name.localeCompare(b.name);
  });
  return list.slice(0, 260);
}

function buildPurityPinGroups(state) {
  const RG_CN = { US: '美国', JP: '日本', SG: '新加坡', TW: '台湾', HK_MO: '港澳', GB: '英国', DE: '德国', KR: '韩国' };
  const RG_ORDER = ['US', 'JP', 'SG', 'TW', 'GB', 'DE', 'KR', 'HK_MO'];
  const groups = [];
  for (const ap of (Array.isArray(state.lastAggregation?.nodesByAirport) ? state.lastAggregation.nodesByAirport : [])) {
    const apName = String(ap?.name || '').trim();
    const nodes = Array.isArray(ap?.nodes) ? ap.nodes : [];
    if (!apName || !nodes.length) continue;
    const byRg = new Map();
    for (const fullName of nodes) {
      const stripped = String(fullName || '').replace(/^\[[^\]]+\]\s*/, '');
      const rc = classifyNodeRegion(stripped);
      if (RG_CN[rc]) byRg.set(rc, (byRg.get(rc) || 0) + 1);
    }
    for (const rc of RG_ORDER) {
      const cnt = byRg.get(rc) || 0;
      if (cnt > 0) {
        groups.push({
          value: `AP_REGION:${apName}::${rc}`,
          label: `【${apName}】${RG_CN[rc]} (${cnt}节点)`,
          airport: apName,
          region: rc,
          count: cnt,
        });
      }
    }
    if (nodes.length >= 2) {
      groups.push({
        value: `AP_ALL:${apName}`,
        label: `【${apName}】全部节点 (${nodes.length}节点)`,
        airport: apName,
        region: 'ALL',
        count: nodes.length,
      });
    }
  }
  return groups.slice(0, 120);
}

      // 节点纯净度智能分级分流 API（全池多源 0 断流扫描 / 实时进度 / 保存分级规则 / 锁定 T1 首选防跳 IP）
      if (req.method === 'POST' && url.pathname === '/api/purity/ip-lookup') {
        if (!isLoopback || isCloudMode) return sendJson(res,{ok:false,error:'仅限本机查询'},403);
        const {ip}=await readJsonBody(req);
        const result=await lookupAddress(ip);
        return sendJson(res,result,result.ok ? 200 : 400);
      }

      if (req.method === 'GET' && url.pathname === '/api/purity/status') {
        const state = loadVault();
        const activePurity = activePuritySnapshot(state);
        const forceRefresh = url.searchParams.get('refresh') === '1';
        sendJson(res, {
          ok: true,
          config: state.settings?.routing?.purityRouting || {},
          summary: summarizePurityMap(activePurity.records, { fullDetails: true }),
          untestedCount: activePurity.due,
          syncGap: await inspectPuritySyncGap(state, { forceRefresh }),
          nodeOptions: buildPurityNodeOptions(state),
          pinGroups: buildPurityPinGroups(state),
          progress: getPurityScanProgress(),
          thresholds: PURITY_THRESHOLDS,
        });
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/purity/scan') {
        const body = await readJsonBody(req).catch(() => ({}));
        const forceFull = body.forceFull !== false;
        const targetAirport = String(body.targetAirport || '').trim();
        const runTask = () => runManagedPurityScan(forceFull,targetAirport);
        if (body.async) {
          if (getPurityScanProgress().running) {
            sendJson(res, { ok: true, started: false, running: true, progress: getPurityScanProgress() });
            return;
          }
          if (sniffBusy || aiCleanEvalLock || measuringBandwidth || syncLock || purityBusy) {
            sendJson(res,{ok:false,started:false,busy:true,error:'已有同步或线路检测，请稍后重试'});
            return;
          }
          runTask().catch(() => pushLog('⚠ [纯净度] 本轮检测中断'));
          sendJson(res, { ok: true, started: true, progress: getPurityScanProgress() });
          return;
        }
        const result = await runTask();
        sendJson(res, result);
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/purity/save') {
        const body = await readJsonBody(req).catch(() => ({}));
        const state = loadVault();
        const prev = state.settings?.routing?.purityRouting || {};
        const validTiers = new Set(['T1', 'T2', 'T3', 'DIRECT', 'PIN']);
        const nextCats = { ...(prev.categories || {}) };
        if (body.categories && typeof body.categories === 'object') {
          for (const [k, v] of Object.entries(body.categories)) {
            if (validTiers.has(v)) nextCats[k] = v;
          }
        }
        const nextCatPins = { ...(prev.categoryPins || {}) };
        if (body.categoryPins && typeof body.categoryPins === 'object') {
          for (const [k, v] of Object.entries(body.categoryPins)) {
            const clean = String(v || '').trim();
            if (clean) nextCatPins[k] = clean;
            else delete nextCatPins[k];
          }
        }
        const nextCustom = Array.isArray(body.customRules)
          ? body.customRules
              .map((x) => ({
                type: x?.type === 'process' ? 'process' : 'domain',
                value: String(x?.value || '').trim(),
                tier: validTiers.has(x?.tier) ? x.tier : 'T1',
                pinNode: x?.tier === 'PIN' ? String(x?.pinNode || '').trim() : '',
              }))
              .filter((x) => x.value)
              .slice(0, 80)
          : (prev.customRules || []);
        state.settings.routing.purityRouting = {
          ...prev,
          enabled: body.enabled !== undefined ? Boolean(body.enabled) : Boolean(prev.enabled),
          autoSyncVerifiedResidential: body.autoSyncVerifiedResidential !== undefined
            ? Boolean(body.autoSyncVerifiedResidential)
            : Boolean(prev.autoSyncVerifiedResidential),
          autoScanEnabled: body.autoScanEnabled === undefined ? Boolean(prev.autoScanEnabled) : body.autoScanEnabled === true,
          autoScanHours: Math.max(6, Math.min(72, Number(body.autoScanHours || prev.autoScanHours || 24))),
          categories: nextCats,
          categoryPins: nextCatPins,
          customRules: nextCustom,
        };
        saveVault(state);
        await rebuildMasterAggregation(state, pushLog);
        sendJson(res, { ok: true, config: state.settings.routing.purityRouting });
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/purity/pin') {
        const body = await readJsonBody(req).catch(() => ({}));
        const state = loadVault();
        const cfg = state.settings.routing.purityRouting || (state.settings.routing.purityRouting = { enabled: false, categories: {}, customRules: [], pinnedT1Nodes: [], blockedPurityNodes: [] });
        const nodeName = String(body.nodeName || '').trim();
        const action = String(body.action || '');
        const pinned = new Set(Array.isArray(cfg.pinnedT1Nodes) ? cfg.pinnedT1Nodes : []);
        const blocked = new Set(Array.isArray(cfg.blockedPurityNodes) ? cfg.blockedPurityNodes : []);
        if (nodeName) {
          if (action === 'pin_t1') { blocked.delete(nodeName); pinned.add(nodeName); }
          else if (action === 'unpin_t1') { pinned.delete(nodeName); }
          else if (action === 'block') { pinned.delete(nodeName); blocked.add(nodeName); }
          else if (action === 'unblock') { blocked.delete(nodeName); }
        }
        cfg.pinnedT1Nodes = [...pinned].slice(0, 5);
        cfg.blockedPurityNodes = [...blocked].slice(0, 50);
        saveVault(state);
        if (cfg.enabled) await rebuildMasterAggregation(state, pushLog);
        sendJson(res, { ok: true, pinnedT1Nodes: cfg.pinnedT1Nodes, blockedPurityNodes: cfg.blockedPurityNodes });
        return;
      }

      // 🧭 智能订阅特征体检与策略分工梳理 API（综合流量体量、到期周期、四源真假家宽实测给出最佳角色建议，确认后一键生效）
      if (req.method === 'GET' && url.pathname === '/api/strategy/advisor') {
        const state = loadVault();
        sendJson(res, buildSmartPoolStrategyAdvisor(state));
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/strategy/advisor/apply') {
        const body = await readJsonBody(req).catch(() => ({}));
        const state = loadVault();
        const validMulti = ['unlimited_main', 'residential_ai_only', 'residential_all', 'ai_vip', 'monthly_main', 'bulk_download', 'backup_never_expire'];
        const items = Array.isArray(body.items) ? body.items : [];
        let updatedCount = 0;
        for (const it of items) {
          const ap = state.airports.find((x) => x.id === it?.id);
          if (!ap) continue;
          if (Array.isArray(it.roles) && it.roles.length > 0) {
            const cleaned = [...new Set(it.roles.filter((r) => validMulti.includes(r)))];
            if (cleaned.length > 0) {
              ap.roles = cleaned.includes('backup_never_expire') ? ['backup_never_expire'] : cleaned;
              ap.role = ap.roles[0];
            }
          }
          if (['auto', 'monthly_reset', 'never_expire'].includes(it.billingCycle)) {
            ap.billingCycle = it.billingCycle;
          }
          if (it.priority != null && Number.isFinite(Number(it.priority))) {
            ap.priority = Math.max(1, Math.min(99, Math.round(Number(it.priority))));
          }
          if (it.costProtect !== undefined) {
            ap.costProtect = Boolean(it.costProtect);
          }
          updatedCount += 1;
        }
        let autoSyncEnabledNow = Boolean(state.settings?.routing?.purityRouting?.autoSyncVerifiedResidential);
        if (body.enableAutoSyncVerifiedRes === true) {
          if (!state.settings.routing.purityRouting) state.settings.routing.purityRouting = { enabled: false };
          state.settings.routing.purityRouting.autoSyncVerifiedResidential = true;
          autoSyncEnabledNow = true;
        }
        saveVault(state);
        await rebuildMasterAggregation(state, pushLog);
        pushLog(`🧭 智能策略梳理已生效：更新 ${updatedCount} 家订阅分工${autoSyncEnabledNow ? '，已开启跨订阅 1x 真家宽收录与伪家宽踢出' : ''}，请去代理客户端点一次「更新订阅」生效。`);
        sendJson(res, { ok: true, updatedCount, autoSyncVerifiedResidential: autoSyncEnabledNow });
        return;
      }

      // 🏠 链式代理 · 家庭宽带最终出口 API（批量导入 1~500 条 / 通过前置跳板免重载一键验真净化 / 包月与按流量模式保存）
      if (req.method === 'POST' && url.pathname === '/api/chain-residential/import') {
        const body = await readJsonBody(req).catch(() => ({}));
        const state = loadVault();
        const prev = state.settings?.routing?.chainResidential || defaultChainResidentialConfig();
        const merged = mergeResidentialBatch(prev.nodes, body.rawText || '', {
          defaultProto: body.defaultProto === 'http' ? 'http' : 'socks5',
          maxActiveCount: Number(prev.maxActiveCount || 3),
          parseShareUriFn: parseShareUriToProxy,
        });
        state.settings.routing.chainResidential = {
          ...prev,
          ...(body.billingMode === 'traffic' || body.billingMode === 'monthly' ? { billingMode: body.billingMode } : {}),
          nodes: merged.nodes,
        };
        saveVault(state);
        if (state.settings.routing.chainResidential.enabled) {
          await rebuildMasterAggregation(state, pushLog);
        }
        pushLog(`🏠 已批量导入家庭宽带落地 IP：新增 ${merged.added} 条（仓库共 ${merged.total} 条）`);
        sendJson(res, {
          ok: true,
          added: merged.added,
          skipped: merged.skipped,
          total: merged.total,
          config: state.settings.routing.chainResidential,
        });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/chain-residential/probe') {
        const body = await readJsonBody(req).catch(() => ({}));
        const state = loadVault();
        const prev = state.settings?.routing?.chainResidential || defaultChainResidentialConfig();
        const activePort = await detectActiveProxyPort();
        let probed = await batchProbeChainNodes(prev.nodes || [], activePort || 0, {
          onlyUnchecked: Boolean(body.onlyUnchecked),
          targetIds: Array.isArray(body.targetIds) ? body.targetIds : null,
          maxBatch: Math.max(1, Math.min(60,Number(body.maxBatch)||60)),
          concurrency: 6,
        });
        // Only merge the returned evidence. A probe cannot enable, rank or switch routes.
        const latest=loadVault();
        const current=latest.settings.routing.chainResidential||defaultChainResidentialConfig();
        if(JSON.stringify(current.nodes)!==JSON.stringify(prev.nodes))
          return sendJson(res,{ok:false,error:'测试期间线路有变化，已丢弃本次结果'},409);
        const results=probed.filter((n,i)=>n.lastProbe&&n.lastProbe!==prev.nodes[i]?.lastProbe);
        const aliveCount=results.filter(n=>n.lastProbe.ok===true).length;
        const ispHints=results.filter(n=>n.lastProbe.ok===true&&n.lastProbe.residentialVerdict==='isp_hint').length;
        latest.settings.routing.chainResidential={...current,nodes:probed};
        saveVault(latest);
        pushLog('[链式检测] 本次检查 '+results.length+' 条，连通 '+aliveCount+' 条，未调整出口');
        return sendJson(res,{ok:true,aliveCount,ispHints,checked:results.length,cleanResidentialCount:0});
      }

      if (req.method === 'POST' && url.pathname === '/api/chain-residential/save') {
        const body = await readJsonBody(req).catch(() => ({}));
        const state = loadVault();
        const prev = state.settings?.routing?.chainResidential || defaultChainResidentialConfig();
        let nextNodes = Array.isArray(prev.nodes) ? [...prev.nodes] : [];

        if (body.clearAll) {
          nextNodes = [];
        } else if (body.clearDead) {
          return sendJson(res,{ok:false,error:'测试失败不代表线路失效，请核对后逐条移除。'},400);
        } else if (body.deleteId) {
          nextNodes = nextNodes.filter((n) => n.id !== String(body.deleteId));
        }

        if (Array.isArray(body.enabledIds)) {
          const enSet = new Set(body.enabledIds.map(String));
          nextNodes = nextNodes.map((n) => ({ ...n, enabled: enSet.has(n.id) }));
        } else if (Number(body.pickTopN) > 0) {
          return sendJson(res,{ok:false,error:'单个来源无法确认住宅属性，请明确勾选线路。'},400);
        }

        const nextBilling = body.billingMode === 'traffic' ? 'traffic' : (body.billingMode === 'monthly' ? 'monthly' : prev.billingMode);
        const HIGH_DRAIN_VIDEOS = new Set(['youtube', 'netflix', 'disney', 'hbomax', 'hulu', 'twitch', 'primevideo', 'appletv']);
        let nextPlatforms = Array.isArray(body.platforms) ? body.platforms.map(String) : (prev.platforms || []);
        if (nextBilling === 'traffic') {
          nextPlatforms = nextPlatforms.filter((p) => !HIGH_DRAIN_VIDEOS.has(p));
        }

        let nextSiteIds = prev.siteIds ?? null;
        if (body.siteIds === null) {
          nextSiteIds = null;
        } else if (Array.isArray(body.siteIds)) {
          nextSiteIds = body.siteIds.map(String).filter((sid) => !(nextBilling === 'traffic' && HIGH_DRAIN_VIDEOS.has(sid)));
        }

        state.settings.routing.chainResidential = {
          ...prev,
          enabled: body.enabled !== undefined ? Boolean(body.enabled) : Boolean(prev.enabled),
          billingMode: nextBilling,
          frontMode: ['auto', 'airport', 'node'].includes(body.frontMode) ? body.frontMode : (prev.frontMode || 'auto'),
          frontTarget: body.frontTarget !== undefined ? String(body.frontTarget || '').trim() : (prev.frontTarget || ''),
          allOverseas: body.allOverseas !== undefined ? Boolean(body.allOverseas) : Boolean(prev.allOverseas ?? true),
          trafficProtectHighDrain: body.trafficProtectHighDrain !== undefined ? Boolean(body.trafficProtectHighDrain) : (prev.trafficProtectHighDrain !== false),
          includeAi: body.includeAi !== undefined ? Boolean(body.includeAi) : (prev.includeAi !== false),
          payment: body.payment !== undefined ? Boolean(body.payment) : Boolean(prev.payment),
          ecommerce: body.ecommerce !== undefined ? Boolean(body.ecommerce) : Boolean(prev.ecommerce),
          accounts: body.accounts !== undefined ? Boolean(body.accounts) : Boolean(prev.accounts),
          platforms: nextPlatforms,
          siteIds: nextSiteIds,
          customDomains: body.customDomains !== undefined ? String(body.customDomains || '').trim() : (prev.customDomains || ''),
          nodes: nextNodes,
        };
        saveVault(state);
        await rebuildMasterAggregation(state, pushLog);
        sendJson(res, { ok: true, config: state.settings.routing.chainResidential });
        return;
      }

      // 🛰️ AI 洁净度雷达：自动/手动 0 断流评估各机场 AI 纯净度并给出 Top 1–2 推荐（防跳 IP）
      if (req.method === 'GET' && url.pathname === '/api/ai-clean-radar') {
        const state = loadVault();
        sendJson(res, {
          ok: true,
          monitor: state.settings?.routing?.aiCleanMonitor || { enabled: true, intervalHours: 6, autoApply: false },
          report: state.lastAiCleanReport || null,
          aiPreferredAirports: state.settings?.routing?.aiPreferredAirports || [],
        });
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/ai-clean-radar/run') {
        const state = loadVault();
        const report = await runAiCleanPoolEvaluation(state, { trigger: 'manual', log: pushLog });
        sendJson(res, report);
        return;
      }
      // 📡 实时读取当前代理客户端中 AI 专属组的真实落地节点（一眼核验反重力/AI 是否真正走在家庭宽带上）
      if (req.method === 'GET' && url.pathname === '/api/ai-live-exit') {
        const state = loadVault();
        const explicit = Array.isArray(state.settings?.routing?.aiPreferredAirports) ? state.settings.routing.aiPreferredAirports.filter(Boolean) : [];
        const resApNames = [];
        const vipApNames = [];
        for (const a of (state.airports || [])) {
          if (!a || !a.enabled) continue;
          const rs = resolveEffectiveAirportRoles(a, a.quota, explicit);
          if (rs.includes('residential_ai_only') || rs.includes('residential_all')) resApNames.push(a.name);
          if (rs.includes('ai_vip') || rs.includes('residential_ai_only') || rs.includes('residential_all')) vipApNames.push(a.name);
        }
        const expectedPool = [...new Set([...explicit, ...vipApNames])];
        const { ctrlBase, proxiesData } = await detectMihomoController(state.settings?.mihomoApi, 1400);
        if (!ctrlBase || !proxiesData) {
          sendJson(res, { ok: true, online: false, expectedPool, resApNames });
          return;
        }
        const resolveLeaf = (name, depth = 0) => {
          if (!name || depth > 8) return name || '';
          const p = proxiesData[name];
          if (!p || !p.now) return name;
          return resolveLeaf(p.now, depth + 1);
        };
        const aiMasterName = '🤖 AI专属解锁 (隔离港澳锁区)';
        const leafNode = resolveLeaf(aiMasterName);
        const leafObj = proxiesData[leafNode];
        if(!leafObj||leafObj.all)return sendJson(res,{ok:true,online:false,expectedPool,resApNames});
        const lastHist = Array.isArray(leafObj.history) && leafObj.history.length > 0 ? leafObj.history[leafObj.history.length - 1] : null;
        const delayMs = Number(lastHist?.delay || 0);
        const apMatch = String(leafNode).match(/^\[([^\]]+)\]\s/);
        const airportName = apMatch ? apMatch[1] : '';
        const facts=currentEvidence(state).get(leafNode);
        const isResidential=facts?.isResidential??null;
        const inExpectedPool = expectedPool.length === 0 ? true : Boolean(airportName && expectedPool.includes(airportName));
        sendJson(res, {
          ok: true,
          online: true,
          leafNode,
          airportName,
          delayMs,
          isResidential,boundEvidence:!!facts,
          inExpectedPool,
          expectedPool,
          resApNames,
        });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/ai-clean-radar/apply') {
        const body = await readJsonBody(req).catch(() => ({}));
        const state = loadVault();
        const rec = Array.isArray(body.airports) && body.airports.length > 0
          ? body.airports.map((s) => String(s).trim()).filter(Boolean)
          : (state.lastAiCleanReport?.recommendedAirports || []);
        if (rec.length === 0) {
          sendJson(res, { ok: false, error: '暂无可采纳的推荐机场，请先点击「立即评估」' }, 400);
          return;
        }
        state.settings.routing.aiPreferredAirports = rec;
        const prunedPins = pruneStalePinnedAiNodes(state, pushLog);
        saveVault(state);
        await rebuildMasterAggregation(state, pushLog);
        sendJson(res, { ok: true, aiPreferredAirports: rec, prunedPins });
        return;
      }

      // 🩺 AI 防降智节点体检（支持 Controller Secret、按机场/地区公平抽样绝不截断新机场、单地区 PK + 独立通道 0 断流）
      if (req.method === 'POST' && url.pathname === '/api/ai-node-audit') {
        const reqBody = await readJsonBody(req).catch(() => ({}));
        const targetRegion = String(reqBody.region || 'ALL').trim().toUpperCase();
        const state = loadVault();
        const configuredCtrl = String(state.settings?.mihomoApi?.controllerUrl || '').trim().replace(/\/+$/, '');
        const ctrlSecret = String(state.settings?.mihomoApi?.secret || '').trim();
        const authHeaders = ctrlSecret ? { Authorization: `Bearer ${ctrlSecret}` } : {};
        const candidateCtrls = [
          configuredCtrl,
          'http://127.0.0.1:9090',
          'http://127.0.0.1:9097',
          'http://127.0.0.1:53411',
        ].filter(Boolean);

        let ctrlBase = '';
        let proxiesData = null;
        for (const base of candidateCtrls) {
          try {
            const ac = new AbortController();
            const t = setTimeout(() => ac.abort(), 1800);
            const r = await fetch(`${base}/proxies`, { headers: authHeaders, signal: ac.signal });
            clearTimeout(t);
            if (r.ok) {
              const j = await r.json();
              if (j && j.proxies) {
                ctrlBase = base;
                proxiesData = j.proxies;
                break;
              }
            }
          } catch {}
        }
        if (!ctrlBase || !proxiesData) {
          return sendJson(res, {
            ok: false,
            error: '未检测到运行中的 Clash / Mihomo 外部控制接口（如 127.0.0.1:9090）。FlClash 用户请先在 FlClash 设置中开启「外部控制器」，若设了密钥请填进主页底部高级设置「Mihomo 控制密钥 Secret」后重试。',
          }, 400);
        }

        // 收集候选非港澳、非备用节点，按机场公平抽样（绝不 slice 截断排在后面的新机场！）
        const probeGroupName = '🩺 体检专用通道';
        const hasIsolatedGroup = Boolean(proxiesData[probeGroupName]);
        const skipRe = /香港|港线|深港|沪港|广港|澳门|🇭🇰|🇲🇴|\bHK\d*\b|\bMO\d*\b|俄罗斯|\bRU\d*\b|中国|回国|🔋|备用|DIRECT|REJECT|PASS/i;
        const leafNames = Object.entries(proxiesData)
          .filter(([name, info]) => {
            if (!info || !info.type) return false;
            if (['Selector', 'URLTest', 'Fallback', 'LoadBalance', 'Direct', 'Reject', 'Compatible', 'Pass', 'Relay'].includes(info.type)) return false;
            if (skipRe.test(name)) return false;
            if (targetRegion !== 'ALL' && classifyNodeRegion(name) !== targetRegion) return false;
            return true;
          })
          .map(([name]) => name);

        if (leafNames.length === 0) {
          return sendJson(res, { ok: false, error: `未找到符合条件（地区：${targetRegion}）的非港澳可用节点，请先同步并更新订阅。` }, 400);
        }

        const testDelay = async (nodeName,targetUrl,timeoutMs=2800,expected='') =>
          await mihomoProbeNodeDelay(ctrlBase,authHeaders,nodeName,targetUrl,expected,timeoutMs)||-1;

        // 按机场公平分组抽样：每家机场保底抽 5 条（1~5 条节点的小机场 100% 全测），再在每家内部挑最快 2 条进入深度 AI 体检！
        const byAirport = new Map();
        for (const n of leafNames) {
          const m = n.match(/^\[([^\]]+)\]/);
          const tag = m ? m[1] : 'default';
          if (!byAirport.has(tag)) byAirport.set(tag, []);
          byAirport.get(tag).push(n);
        }
        const preSample = [];
        for (const [, list] of byAirport) {
          preSample.push(...(list.length <= 6 ? list : list.slice(0, 6)));
        }
        const aliveByAp = new Map();
        for (let i = 0; i < preSample.length; i += 8) {
          const batch = preSample.slice(i, i + 8);
          const delays = await Promise.all(batch.map((n) => testDelay(n, 'https://www.gstatic.com/generate_204', 2200)));
          batch.forEach((name, idx) => {
            if (delays[idx] > 0) {
              const m = name.match(/^\[([^\]]+)\]/);
              const tag = m ? m[1] : 'default';
              if (!aliveByAp.has(tag)) aliveByAp.set(tag, []);
              aliveByAp.get(tag).push({ name, baseDelay: delays[idx], region: classifyNodeRegion(name), apTag: tag });
            }
          });
        }
        const finalists = [];
        for (const [, list] of aliveByAp) {
          list.sort((a, b) => a.baseDelay - b.baseDelay);
          // 每家机场保底拿 2 个深度体检席位（不让前面低延迟机场挤掉后面新机场！）
          finalists.push(...list.slice(0, list.length <= 3 ? list.length : 2));
        }
        finalists.splice(14);

        // Step 2: 并发实测每条候选节点的 ChatGPT / Claude / Gemini / Cloudflare 真实解锁（直接单节点探测，0 切换，0 断流）
        const audited = [];
        for (let i = 0; i < finalists.length; i += 4) {
          const batch = finalists.slice(i, i + 4);
          const rows = await Promise.all(batch.map(async (item) => {
            const [gptMs, claudeMs, geminiMs, cfMs] = await Promise.all([
              testDelay(item.name, 'https://chatgpt.com/', 3200, '200'),
              testDelay(item.name, 'https://claude.ai/', 3200, '200'),
              // 严格要求 HTTP 200：自动识别并淘汰 302 跳转 google.com/sorry 人机验证的脏机房 IP！
              testDelay(item.name, 'https://gemini.google.com', 3200, '200'),
              testDelay(item.name, 'https://www.cloudflare.com/cdn-cgi/trace', 3000, '200'),
            ]);
            return {
              name: item.name,
              claimedRegion: item.region,
              baseDelay: item.baseDelay,
              gptOk: gptMs > 0,
              gptMs,
              claudeOk: claudeMs > 0,
              claudeMs,
              geminiOk: geminiMs > 0,
              geminiMs,
              cfOk: cfMs > 0,
              cfMs,
              exitCountry: '',
              isp: '',
              isResidential: null,
              cfConsistent: null,
            };
          }));
          audited.push(...rows);
        }

        const evidence=currentEvidence(state);
        for(const row of audited){
          const data=evidence.get(row.name);
          if(!data)continue;
          Object.assign(row,data);
          const claimed=row.claimedRegion==='UK'?'GB':row.claimedRegion;
          row.cfConsistent=claimed&&claimed!=='OTHER'?row.exitCountry===claimed:null;
        }

        // 综合防降智评分（0 ~ 100）
        const ranked = audited.map((r) => {
          let score = 0;
          if (r.gptOk) score += 28;
          if (r.claudeOk) score += 26;
          if (r.geminiOk) score += 16;
          if (r.cfOk) score += 6;
          if (r.isResidential === true) score += 14;
          else if (r.isResidential === false) score += 3;
          else score += 6;
          if (r.cfConsistent === true) score += 6;
          else if (r.cfConsistent === false) score -= 12;
          if (r.baseDelay > 0 && r.baseDelay <= 120) score += 8;
          else if (r.baseDelay <= 200) score += 5;
          else if (r.baseDelay <= 300) score += 2;
          return { ...r, score: Math.max(0, Math.min(100, score)) };
        }).sort((a, b) => b.score - a.score || a.baseDelay - b.baseDelay);

        state.lastAiAudit = {
          auditedAt: new Date().toISOString(),
          controllerUrl: ctrlBase,
          hasIsolatedGroup,
          totalScanned: preSample.length,
          results: ranked,
        };
        // 同步将本次深度体检结果写入「🧠 AI 节点战绩记忆库」，避免体检与订阅脱节
        const aiMem = ensureAiNodeMemory(state);
        for (const row of ranked) {
          if(!row.exitCountry||!(row.gptOk||row.claudeOk||row.geminiOk))continue;
          recordAiSniffResult(aiMem, row.name, {
            gptOk: row.gptOk,
            claudeOk: row.claudeOk,
            geminiOk: row.geminiOk,
            exitCountry: row.exitCountry,
            isResidential: row.isResidential,
            delayMs: row.baseDelay,
          });
        }
        aiMem.lastSniffAt = new Date().toISOString();
        saveVault(state);
        await rebuildMasterAggregation(state, pushLog);
        pushLog(`🩺 AI 防降智节点体检完成：初筛 ${preSample.length} 条，深度体检 ${ranked.length} 条，榜首「${ranked[0]?.name || '-'}」(${ranked[0]?.score || 0}分)，仅记录有出口证据和有效入口响应的节点。`);
        sendJson(res, { ok: true, audit: state.lastAiAudit, aiMemorySummary: summarizeAiMemory(state) });
        return;
      }

      // 🚀 轻量真实带宽测速（按机场×按地区公平打擂台 · 支持单地区 PK & 增量仅测未测新节点 · 支持 Controller Secret · 0 断流）
      if (req.method === 'POST' && url.pathname === '/api/bandwidth-audit') {
        const reqBody = await readJsonBody(req).catch(() => ({}));
        const targetRegion = String(reqBody.region || 'ALL').trim().toUpperCase();
        const incremental = Boolean(reqBody.incremental);
        const state = loadVault();
        const configuredCtrl = String(state.settings?.mihomoApi?.controllerUrl || '').trim().replace(/\/+$/, '');
        const ctrlSecret = String(state.settings?.mihomoApi?.secret || '').trim();
        const authHeaders = ctrlSecret ? { Authorization: `Bearer ${ctrlSecret}` } : {};
        const candidateCtrls = [
          configuredCtrl,
          'http://127.0.0.1:9090',
          'http://127.0.0.1:9097',
          'http://127.0.0.1:53411',
        ].filter(Boolean);

        let ctrlBase = '';
        let proxiesData = null;
        for (const base of candidateCtrls) {
          try {
            const ac = new AbortController();
            const t = setTimeout(() => ac.abort(), 1800);
            const r = await fetch(`${base}/proxies`, { headers: authHeaders, signal: ac.signal });
            clearTimeout(t);
            if (r.ok) {
              const j = await r.json();
              if (j && j.proxies) { ctrlBase = base; proxiesData = j.proxies; break; }
            }
          } catch {}
        }
        if (!ctrlBase || !proxiesData) {
          return sendJson(res, { ok: false, error: '未检测到运行中的 Clash / Mihomo 外部控制接口（如 127.0.0.1:9090）。若客户端设置了控制密钥 (Secret)，请在主页底部高级设置填入后重试。' }, 400);
        }
        const probeGroupName = '🩺 体检专用通道';
        if (!proxiesData[probeGroupName]) {
          return sendJson(res, { ok: false, error: '当前客户端尚未加载「🩺 体检专用通道」，请先在 FlClash / Clash Verge 中点一次「更新订阅」，再回来测真实带宽。' }, 400);
        }
        const proxyPort = await detectActiveProxyPort(state.settings?.localProxyPorts);
        if (!proxyPort) {
          return sendJson(res, { ok: false, error: '未检测到本机代理端口（7890/7897/3067），请确认代理客户端正在运行。' }, 400);
        }

        // 跳过 🔋 不限时备用、显式开启「💰 贵价/省流保护」以及小流量 (<80GB) 纯 AI 机场；大流量充裕的 AI 洁净机场正常参与测速！
        const skipAirportPrefixes = new Set();
        for (const ap of state.airports || []) {
          const q = evaluateAirportQuota(ap.status?.userInfoHeader, ap.customExpireDate, 14, 10);
          const roles = resolveEffectiveAirportRoles(ap, q, state.settings.routing?.aiPreferredAirports || []);
          const onlyAiVip = roles.length === 1 && roles[0] === 'ai_vip';
          const totalGb = q.total > 0 ? q.total / 1073741824 : null;
          if (roles.includes('residential_ai_only') || roles.includes('backup_never_expire') || ap.costProtect === true || (onlyAiVip && totalGb != null && totalGb < 80)) {
            skipAirportPrefixes.add(`[${ap.name}]`);
          }
        }

        const prevFresh = state.lastBandwidthAudit && state.lastBandwidthAudit.auditedAt
          && (Date.now() - Date.parse(state.lastBandwidthAudit.auditedAt)) < 7 * 86400 * 1000;
        const prevMap = new Map();
        if (prevFresh && Array.isArray(state.lastBandwidthAudit.results)) {
          for (const r of state.lastBandwidthAudit.results) {
            if (r && r.name && freshAt(r.testedAt || state.lastBandwidthAudit.auditedAt,168) && Number(r.mbps) > 0) prevMap.set(r.name, {...r, testedAt:r.testedAt || state.lastBandwidthAudit.auditedAt});
          }
        }

        const groupMembers = Array.isArray(proxiesData[probeGroupName].all) ? proxiesData[probeGroupName].all : [];
        const candidates = groupMembers.filter((name) => {
          if (RETURN_LINE.test(name) || LOW_RATE_REGEX.test(name) || lineKind(state.nodePurityMap?.[name]) === '已验家宽' || HIGH_RATE_REGEX.test(name)) return false;
          for (const pref of skipAirportPrefixes) {
            if (name.startsWith(pref)) return false;
          }
          if (targetRegion !== 'ALL' && classifyNodeRegion(name) !== targetRegion) return false;
          if (incremental && prevMap.has(name)) return false;
          return true;
        });
        if (candidates.length === 0) {
          return sendJson(res, {
            ok: false,
            error: incremental
              ? '当前条件下所有主力节点在 7 天内均已测过，无需重复测速（取消勾选「仅测未测新节点」可强制全量重测）。'
              : `未找到符合条件（地区：${targetRegion}）的可测主力节点（已自动保护跳过备用池与纯 AI 专享机场）。`,
          }, 400);
        }

        const testDelay = async (nodeName) => {
          try {
            const ac = new AbortController();
            const timer = setTimeout(() => ac.abort(), 2400);
            const r = await fetch(`${ctrlBase}/proxies/${encodeURIComponent(nodeName)}/delay?timeout=2000&url=${encodeURIComponent('https://www.gstatic.com/generate_204')}`, { headers: authHeaders, signal: ac.signal });
            clearTimeout(timer);
            if (!r.ok) return -1;
            const j = await r.json();
            return Number(j?.delay) > 0 ? Number(j.delay) : -1;
          } catch { return -1; }
        };

        // 公平抽样：按每家机场分组（绝不 slice 截断排后面的新机场！小机场 1~5 条全部必测，大机场优先抽近区 16 条测延迟再取最快 2~3 条）
        const byAirport = new Map();
        for (const name of candidates) {
          const apMatch = name.match(/^\[([^\]]+)\]/);
          const apTag = apMatch ? apMatch[1] : 'default';
          if (!byAirport.has(apTag)) byAirport.set(apTag, []);
          byAirport.get(apTag).push(name);
        }
        const preSample = [];
        for (const [, list] of byAirport) {
          const nearby = n => ['JP','HK_MO','SG','TW','KR'].includes(classifyNodeRegion(n));
          list.sort((a,b)=>Number(nearby(b))-Number(nearby(a)));
          preSample.push(...list.slice(0, 16));
        }
        const aliveByAp = new Map();
        for (let i = 0; i < preSample.length; i += 8) {
          const batch = preSample.slice(i, i + 8);
          const delays = await Promise.all(batch.map(testDelay));
          batch.forEach((name, idx) => {
            if (delays[idx] > 0) {
              const apMatch = name.match(/^\[([^\]]+)\]/);
              const apTag = apMatch ? apMatch[1] : 'default';
              if (!aliveByAp.has(apTag)) aliveByAp.set(apTag, []);
              aliveByAp.get(apTag).push({ name, delayMs: delays[idx], apTag, region: classifyNodeRegion(name) });
            }
          });
        }
        const finalists = [];
        for (const [, list] of aliveByAp) {
          list.sort((a, b) => a.delayMs - b.delayMs);
          const quota = list.length <= 3 ? list.length : (targetRegion !== 'ALL' ? 3 : 2);
          finalists.push(...list.slice(0, quota));
        }
        const quick = reqBody.quick !== false;
        const bytes = quick ? 524288 : 3000000;
        if (quick) finalists.sort((a,b) => a.delayMs - b.delayMs);
        finalists.splice(quick ? 4 : 12);
        if (measuringBandwidth || purityBusy || sniffBusy || aiCleanEvalLock || syncLock) return sendJson(res,{ok:false,error:'已有带宽测速在运行'},409);
        if (!finalists.length) return sendJson(res,{ok:false,error:'没有符合条件的新节点，可取消「仅测新节点」后重试。'},400);
        const freshResults = [];
        const prev = proxiesData[probeGroupName].now;
        const endpoint = ctrlBase + '/proxies/' + encodeURIComponent(probeGroupName);
        const switchProbe = async name => {
          const result = await fetch(endpoint,{method:'PUT',headers:{'Content-Type':'application/json',...authHeaders},
            body:JSON.stringify({name}),signal:AbortSignal.timeout(3000)});
          if (!result.ok) throw new Error('体检通道切换失败');
        };
        measuringBandwidth = true;
        try {
          for (const item of finalists) {
            try {
              await switchProbe(item.name);
              const mbps = await sampleDownload(proxyPort,bytes);
              const current = await fetch(endpoint,{headers:authHeaders,signal:AbortSignal.timeout(3000)}).then(r => r.json());
              if (current.now !== item.name) throw new Error('体检出口发生变化');
              const grade = quick ? '小样本估算' : '下载实测';
              const sample=trend(prevMap.get(item.name),{...item,mbps,grade,testedAt:new Date().toISOString(),sampleBytes:bytes});
              if (sample.slow) pushLog('⚠ [测速] 连续两次低于以往样本的 55%，请复测，不能直接判定限速');
              freshResults.push(sample);
            } catch {
              pushLog('⚠ [测速] 采样失败，保留原记录');
            }
          }
        } finally {
          try { if (prev) await switchProbe(prev); } catch { pushLog('⚠ [测速] 未能恢复体检通道'); }
          measuringBandwidth = false;
        }
        if (!freshResults.length) return sendJson(res,{ok:false,error:'测速未取得完整响应，未覆盖历史结果。'},502);

        // 合并已有 7 天缓存（增量测速或单地区 PK 时保留其他地区的历史实测记录！）
        // Even a full run samples at most 12 finalists. Keep other fresh measurements.
        const mergedMap = new Map(prevMap);
        for (const r of freshResults) mergedMap.set(r.name, r);
        const results = [...mergedMap.values()].sort((a, b) => b.mbps - a.mbps || a.delayMs - b.delayMs);

        const latest = loadVault();
        latest.lastBandwidthAudit = {
          quick,
          auditedAt: new Date().toISOString(),
          region: targetRegion,
          incremental,
          testedCount: freshResults.length,
          totalCached: results.length,
          results,
        };
        saveVault(latest);
        await rebuildMasterAggregation(latest, pushLog);
        pushLog('[测速] ' + (quick ? '小样本估算' : '下载实测') + ' 完成 ' + freshResults.length + '/' + finalists.length + ' 条');
        sendJson(res, { ok: true, audit: latest.lastBandwidthAudit });
        return;
      }

      // ⚡ 一键晚高峰降延迟（0 断流测全池延迟、踢掉 0ms 死节点与 >1200ms 龟速节点、清理失效流媒体单节点覆盖、热切客户端回极速组并重建 /sub）
      if (req.method === 'POST' && (url.pathname === '/api/speed-boost' || url.pathname === '/api/speed-boost/reset')) {
        const state = loadVault();
        if (url.pathname === '/api/speed-boost/reset') {
          state.lastProbeReport = { probedAt: new Date().toISOString(), deadNodes: [], fastCount: 0, totalCount: 0 };
          saveVault(state);
          await rebuildMasterAggregation(state, pushLog);
          pushLog('🔄 已恢复所有曾被踢出的慢/死节点，重建本地聚合订阅 /sub。');
          sendJson(res, { ok: true, cleared: true });
          return;
        }

        const configuredCtrl = String(state.settings?.mihomoApi?.controllerUrl || '').trim().replace(/\/+$/, '');
        const ctrlSecret = String(state.settings?.mihomoApi?.secret || '').trim();
        const authHeaders = ctrlSecret ? { Authorization: `Bearer ${ctrlSecret}` } : {};
        const candidateCtrls = [configuredCtrl, 'http://127.0.0.1:9090', 'http://127.0.0.1:9097', 'http://127.0.0.1:53411'].filter(Boolean);
        let ctrlBase = '';
        let proxiesData = null;
        for (const base of candidateCtrls) {
          try {
            const ac = new AbortController();
            const t = setTimeout(() => ac.abort(), 1800);
            const r = await fetch(`${base}/proxies`, { headers: authHeaders, signal: ac.signal });
            clearTimeout(t);
            if (r.ok) {
              const j = await r.json();
              if (j && j.proxies) { ctrlBase = base; proxiesData = j.proxies; break; }
            }
          } catch {}
        }
        if (!ctrlBase || !proxiesData) {
          return sendJson(res, {
            ok: false,
            error: '未检测到运行中的 Clash / Mihomo 外部控制接口（如 127.0.0.1:9090）。请确认客户端已开启「外部控制器」并在主页高级设置填好控制密钥 Secret。',
          }, 400);
        }

        const skipTypes = new Set(['Selector', 'URLTest', 'Fallback', 'LoadBalance', 'Direct', 'Reject', 'RejectDrop', 'Compatible', 'Pass', 'Relay']);
        const backupPrefixes = new Set();
        for (const ap of state.airports || []) {
          const q = evaluateAirportQuota(ap.status?.userInfoHeader, ap.customExpireDate, 14, 10);
          const roles = resolveEffectiveAirportRoles(ap, q, state.settings.routing?.aiPreferredAirports || []);
          if (roles.includes('backup_never_expire')) backupPrefixes.add(`[${ap.name}]`);
        }

        const leafNodes = Object.entries(proxiesData)
          .filter(([name, info]) => info && !skipTypes.has(info.type) && !/^DIRECT$|^REJECT$/i.test(name))
          .map(([name]) => name);

        const nonBackupNodes = leafNodes.filter((n) => {
          const m = n.match(/^\[([^\]]+)\]/);
          return !(m && backupPrefixes.has(`[${m[1]}]`));
        });

        // 12 路并发实测明文 HTTP Cloudflare Anycast 204（0 切换不断流，仅踢真正 0ms 彻底失联死节点，绝不误杀可用慢节点！）
        const testOne = async (nodeName) => {
          try {
            const ac = new AbortController();
            const t = setTimeout(() => ac.abort(), 2400);
            const q = `${ctrlBase}/proxies/${encodeURIComponent(nodeName)}/delay?timeout=2000&url=${encodeURIComponent('http://cp.cloudflare.com/generate_204')}`;
            const r = await fetch(q, { headers: authHeaders, signal: ac.signal });
            clearTimeout(t);
            if (!r.ok) return -1;
            const j = await r.json();
            return Number(j?.delay) > 0 ? Number(j.delay) : -1;
          } catch { return -1; }
        };

        const tested = [];
        let cursor = 0;
        const workers = Math.min(12, Math.max(1, nonBackupNodes.length));
        await Promise.all(Array.from({ length: workers }, async () => {
          while (cursor < nonBackupNodes.length) {
            const name = nonBackupNodes[cursor++];
            const delay = await testOne(name);
            tested.push({ name, delay });
            recordNodeSample(name, delay > 0, delay > 0 ? delay : null);
          }
        }));

        // 仅踢彻底连不上的 0ms 死节点；晚高峰暂时偏慢的可用节点保留在池里由 1 层 url-test 自动排后
        const deadOrSlow = tested.filter((x) => x.delay <= 0).map((x) => x.name);
        const fastNodes = tested.filter((x) => x.delay > 0).sort((a, b) => a.delay - b.delay);
        const deadSet = new Set(deadOrSlow);
        const liveNodeSet = new Set(leafNodes);

        // 自动清理失效 / 已下线 / 死节点 / 大流媒体单节点覆盖，彻底杜绝拖慢 YouTube / Netflix
        const majorStreamOnly = new Set(['netflix', 'disney', 'youtube_p', 'primevideo', 'appletv', 'twitch', 'spotify', 'soundcloud', 'tubi', 'viu', 'bilitv', 'dazn']);
        const prevOv = state.settings.routing.unlockFixOverrides && typeof state.settings.routing.unlockFixOverrides === 'object'
          ? { ...state.settings.routing.unlockFixOverrides }
          : {};
        let prunedOverrides = 0;
        for (const [k, entry] of Object.entries(prevOv)) {
          const isGrp = Boolean(entry?.targetGroup);
          const tgt = String(entry?.targetGroup || entry?.nodeName || '');
          if (!isGrp && (majorStreamOnly.has(k) || !liveNodeSet.has(tgt) || deadSet.has(tgt))) {
            delete prevOv[k];
            prunedOverrides += 1;
          }
        }
        state.settings.routing.unlockFixOverrides = prevOv;

        // 同步清理已挂的 pinnedAiNodes（防止 AI 组顶着一条已挂/超慢的置顶节点！）
        if (Array.isArray(state.settings.routing.pinnedAiNodes)) {
          state.settings.routing.pinnedAiNodes = state.settings.routing.pinnedAiNodes.filter((n) => liveNodeSet.has(n) && !deadSet.has(n));
        }

        // 热切 FlClash/Mihomo 「🚀 日常上网主选」回「⚡ 日常极速优选 (含港澳全节点)」，立刻提速（无需等刷新订阅！）
        let hotSwitched = false;
        const mainSelName = '🚀 日常上网主选';
        const fastGrpName = '⚡ 日常极速优选 (含港澳全节点)';
        if (proxiesData[mainSelName] && proxiesData[fastGrpName] && proxiesData[mainSelName].now !== fastGrpName) {
          try {
            const sw = await fetch(`${ctrlBase}/proxies/${encodeURIComponent(mainSelName)}`, {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json', ...authHeaders },
              body: JSON.stringify({ name: fastGrpName }),
            });
            if (sw.ok) hotSwitched = true;
          } catch {}
        }

        // 触发核心测速组立即重测最新延迟（1 层直测秒选最快节点）
        const hotRefreshGroups = ['⚡ 主力极速直测', '⚡ 日常极速优选 (含港澳全节点)', '🇭🇰 港澳极速组 (AI已隔离)', '🇯🇵 日本测速组', '🇸🇬 新加坡测速组', '🇹🇼 台湾测速组', '🇺🇸 美国测速组', '🎬 视频流媒体大带宽'];
        await Promise.all(hotRefreshGroups.filter((g) => proxiesData[g]).map((g) =>
          fetch(`${ctrlBase}/group/${encodeURIComponent(g)}/delay?timeout=2000&url=${encodeURIComponent('http://cp.cloudflare.com/generate_204')}`, { headers: authHeaders }).catch(() => {})
        ));

        state.lastProbeReport = {
          probedAt: new Date().toISOString(),
          deadNodes: deadOrSlow,
          fastCount: fastNodes.length,
          totalCount: tested.length,
          fastestDelayMs: fastNodes[0]?.delay || 0,
        };
        saveVault(state);
        await rebuildMasterAggregation(state, pushLog);
        pushLog(`⚡ 一键降延迟完成：实测 ${tested.length} 条主力节点，踢出 ${deadOrSlow.length} 条死/慢节点(>1200ms)，清理 ${prunedOverrides} 条失效流媒体单节点覆盖${hotSwitched ? '，并已将主出口热切回「⚡ 日常极速优选」' : ''}！最快节点 ${fastNodes[0]?.delay || '-'}ms。`);
        sendJson(res, {
          ok: true,
          testedCount: tested.length,
          fastCount: fastNodes.length,
          prunedDeadOrSlow: deadOrSlow.length,
          prunedOverrides,
          hotSwitched,
          fastestDelayMs: fastNodes[0]?.delay || 0,
          top5: fastNodes.slice(0, 5).map((x) => ({ name: x.name, delay: x.delay })),
        });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/ai-node-audit/pin') {
        const body = await readJsonBody(req);
        const nodeName = String(body.nodeName || '').trim();
        const action = String(body.action || 'pin');
        const state = loadVault();
        if (action === 'clear') {
          state.settings.routing.pinnedAiNodes = [];
        } else if (nodeName) {
          const prev = Array.isArray(state.settings.routing.pinnedAiNodes) ? state.settings.routing.pinnedAiNodes : [];
          state.settings.routing.pinnedAiNodes = [nodeName, ...prev.filter((n) => n !== nodeName)].slice(0, 3);
        }
        saveVault(state);
        await rebuildMasterAggregation(state, pushLog);
        pushLog(action === 'clear' ? '🔄 已清空 AI 置顶优选节点' : `⭐ 已将「${nodeName}」设为 AI 专属解锁首选置顶节点！`);
        sendJson(res, { ok: true, pinnedAiNodes: state.settings.routing.pinnedAiNodes || [] });
        return;
      }

      // Local diagnostics. An old tab must never convert an open dialog or SSE
      // reconnection into unsolicited scans or changes to business routing.
      if (['/api/unlock-catalog','/api/unlock-check','/api/unlock-check/stream','/api/unlock-fix','/api/unlock-fix/clear'].includes(url.pathname)) {
        res.setHeader('Cache-Control','no-store');
        if(!isLoopback||isCloudMode||!isAllowedLocalHostHeader(reqHostHeader))
          return sendJson(res,{ok:false,error:'仅限本机可用。'},403);
        if(url.pathname==='/api/unlock-check/stream'||url.pathname==='/api/unlock-fix')
          return sendJson(res,{ok:false,error:'已停用自动扫描与自动换线。请刷新页面，选择线路后手动检测。'},410);
        const listing=url.pathname==='/api/unlock-catalog';
        if(req.method!==(listing?'GET':'POST'))return sendJson(res,{ok:false},405);
        if(!listing&&(req.headers['x-connectivity-check']!=='1'||
          !/^application\/json\b/i.test(req.headers['content-type']||'')))
          return sendJson(res,{ok:false,error:'请使用新版站点检测页。'},400);
        if(!listing&&(!Number.isSafeInteger(Number(req.headers['content-length']))||Number(req.headers['content-length'])>4096))
          return sendJson(res,{ok:false,error:'请选择不超过 12 个预置站点。'},413);
        const body=listing?null:await readJsonBody(req).catch(()=>null);
        if(!listing&&(!body||typeof body!=='object'||Array.isArray(body)))return sendJson(res,{ok:false},400);
        try{
          const Site=await import('./lib/site-check.mjs');
          const occupied=()=>syncLock||purityBusy||sniffBusy||aiCleanEvalLock||measuringBandwidth||checkingServices;
          if(url.pathname==='/api/unlock-fix/clear'){
            if(!Site.canRemoveMediaOverride(body.id)||body.confirm!==true||Object.keys(body).some(k=>!['id','confirm'].includes(k)))
              return sendJson(res,{ok:false,error:'请明确确认要移除的单项媒体覆盖。'},400);
            if(occupied())return sendJson(res,{ok:false,error:'有同步或检测尚未结束。'},409);
            const state=loadVault(),overrides=state.settings?.routing?.unlockFixOverrides;
            if(!overrides||!Object.hasOwn(overrides,body.id))
              return sendJson(res,{ok:false,error:'找不到指定的媒体覆盖。'},404);
            delete overrides[body.id];
            saveVault(state);
            let rebuilt=false;
            try{rebuilt=!!await rebuildMasterAggregation(state,pushLog)}catch{}
            pushLog('[站点检测] 已按用户选择移除一项媒体覆盖。');
            return sendJson(res,{ok:true,rebuilt,overrides:Site.mediaOverrides(overrides)});
          }
          const routes=async()=>{
            if(occupied())return [];
            const state=loadVault(),sign=workSigner(),source=workSource(state,sign);
            const snap=Site.snapshot(state,source,readWork());
            return Site.findSiteRoutes({cfg:state.settings?.mihomoApi,snap,sign,
              marker:sourceMarker(source.yaml,sign),lease:key=>runtimeGate.peek?.(key)});
          };
          if(listing){
            const list=await routes();
            const view=Site.catalog(list,loadVault().settings?.routing?.unlockFixOverrides);
            if(occupied()){view.routes=[];view.reason='正在同步或体检，请稍后重新读取。'}
            return sendJson(res,view);
          }
          const result=await Site.siteReport(body,routes,{closed:()=>res.destroyed||req.aborted||occupied()});
          if(!res.destroyed)return sendJson(res,result.data,result.status);
          return;
        }catch{
          return sendJson(res,{ok:false,error:'无法确认本机配置，请刷新后重试。'},503);
        }
      }

      // 🔍 分流命中追踪器（Route Trace · 借鉴 Bettbox：输入域名秒查命中哪条真实规则、走哪个策略组与实时物理节点）
      if (req.method === 'POST' && url.pathname === '/api/route-trace') {
        const body = await readJsonBody(req).catch(() => ({}));
        let rawInput = String(body.domain || body.host || '').trim().toLowerCase();
        rawInput = rawInput.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').split(/[/?#]/, 1)[0].replace(/:\d+$/, '').trim();
        if (!rawInput || !/^[a-z0-9._-]+$/.test(rawInput)) {
          return sendJson(res, { ok: false, error: '请输入有效的域名或 IPv4 地址（例如 challenges.cloudflare.com 或 x.com）' }, 400);
        }
        const isIp = /^\d{1,3}(\.\d{1,3}){3}$/.test(rawInput);
        if (!fs.existsSync(OUTPUT_YAML_PATH)) {
          return sendJson(res, { ok: false, error: '尚未生成聚合订阅文件，请先同步至少一个机场' }, 400);
        }
        const yamlText = fs.readFileSync(OUTPUT_YAML_PATH, 'utf8');
        const rulesIdx = yamlText.indexOf('\nrules:\n');
        const rulesSection = rulesIdx >= 0 ? yamlText.slice(rulesIdx + 8) : '';
        const ruleLines = rulesSection
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter((l) => l.startsWith('- '))
          .map((l) => l.slice(2).trim());

        const ipToInt = (ip) => ip.split('.').reduce((acc, oct) => ((acc << 8) | (Number(oct) & 255)) >>> 0, 0);
        const matchCidr = (ip, cidr) => {
          const [net, bitsStr] = cidr.split('/');
          if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(net)) return false;
          const bits = Number(bitsStr);
          if (!Number.isFinite(bits) || bits < 0 || bits > 32) return false;
          const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
          return (ipToInt(ip) & mask) === (ipToInt(net) & mask);
        };
        const matchRuleSetHint = (rsName, dom) => {
          const hints = {
            ai_openai: ['openai.com', 'chatgpt.com', 'oaistatic.com', 'oaiusercontent.com', 'sora.com'],
            ai_claude: ['anthropic.com', 'claude.ai', 'claude.com'],
            ai_gemini: ['gemini.google.com', 'aistudio.google.com', 'ai.google.dev', 'notebooklm.google.com', 'deepmind.google'],
            ai_copilot: ['copilot.microsoft.com', 'githubcopilot.com'],
            am_ai_extra: ['perplexity.ai', 'cursor.com', 'windsurf.com', 'grok.com', 'x.ai', 'poe.com', 'manus.im', 'mistral.ai'],
            am_daily_fast: ['x.com', 'twitter.com', 'twimg.com', 't.co', 'telegram.org', 't.me', 'discord.com', 'reddit.com'],
            am_media: ['youtube.com', 'youtu.be', 'googlevideo.com', 'netflix.com', 'disneyplus.com', 'twitch.tv', 'spotify.com', 'primevideo.com'],
            am_us_streaming: ['hulu.com', 'max.com', 'peacocktv.com', 'paramountplus.com', 'tubitv.com', 'pluto.tv', 'sling.com', 'tiktok.com'],
            am_download: ['huggingface.co', 'docker.io', 'registry-1.docker.io', 'pypi.org', 'npmjs.org', 'steamcontent.com'],
            games_download_cn: ['steamserver.net', 'dl.steam.clngaa.com', 'dl.steam.ksyna.com', 'st.dl.eccdnx.com'],
            cn_private: ['localhost', 'local', 'lan', 'home.arpa'],
            cn_apple: ['apple.com', 'mzstatic.com', 'cdn-apple.com'],
            cn_icloud: ['icloud.com', 'icloud-content.com'],
            cn_direct: ['cn', 'qq.com', 'baidu.com', 'taobao.com', 'jd.com', 'bilibili.com', 'douyin.com', 'xiaohongshu.com', 'weibo.com', 'zhihu.com', '163.com', 'alipay.com'],
          };
          const list = hints[rsName];
          if (!list) return false;
          return list.some((s) => dom === s || dom.endsWith('.' + s));
        };

        let matched = null;
        for (let i = 0; i < ruleLines.length; i++) {
          const line = ruleLines[i];
          const parts = line.split(',');
          const type = (parts[0] || '').trim().toUpperCase();
          if (type === 'MATCH') {
            matched = { lineNumber: i + 1, ruleLine: line, ruleType: 'MATCH', targetGroup: (parts[1] || '').trim(), note: '兜底默认分流' };
            break;
          }
          if (parts.length < 3) continue;
          const val = (parts[1] || '').trim().toLowerCase();
          const target = (parts[2] || '').trim();
          if (!isIp && type === 'DOMAIN' && rawInput === val) {
            matched = { lineNumber: i + 1, ruleLine: line, ruleType: type, targetGroup: target, note: '精确域名命中' };
            break;
          }
          if (!isIp && type === 'DOMAIN-SUFFIX' && (rawInput === val || rawInput.endsWith('.' + val))) {
            matched = { lineNumber: i + 1, ruleLine: line, ruleType: type, targetGroup: target, note: '域名后缀命中' };
            break;
          }
          if (!isIp && type === 'DOMAIN-KEYWORD' && rawInput.includes(val)) {
            matched = { lineNumber: i + 1, ruleLine: line, ruleType: type, targetGroup: target, note: '域名关键字命中' };
            break;
          }
          if (isIp && type === 'IP-CIDR' && matchCidr(rawInput, val)) {
            matched = { lineNumber: i + 1, ruleLine: line, ruleType: type, targetGroup: target, note: 'IP 网段命中' };
            break;
          }
          if (!isIp && type === 'RULE-SET' && matchRuleSetHint(val, rawInput)) {
            matched = { lineNumber: i + 1, ruleLine: line, ruleType: type, targetGroup: target, note: `规则集 (${val}) 命中` };
            break;
          }
        }
        if (!matched) {
          matched = { lineNumber: ruleLines.length, ruleLine: 'MATCH,🚀 日常上网主选', ruleType: 'MATCH', targetGroup: '🚀 日常上网主选', note: '兜底默认分流' };
        }

        // 若本机 Mihomo Controller 在线，实时解析策略组当前实际落地的物理节点链路与延迟
        const state = loadVault();
        const ctrlCandidates = [
          String(state.settings?.mihomoApi?.controllerUrl || '').trim().replace(/\/+$/, ''),
          'http://127.0.0.1:9090',
          'http://127.0.0.1:9097',
          'http://127.0.0.1:53411',
        ].filter(Boolean);
        const secret = String(state.settings?.mihomoApi?.secret || '').trim();
        const authHdr = secret ? { Authorization: `Bearer ${secret}` } : {};
        let liveChain = [matched.targetGroup];
        let finalNode = matched.targetGroup;
        let finalDelayMs = null;
        let mihomoOnline = false;
        if (!['DIRECT', 'REJECT', 'REJECT-DROP'].includes(matched.targetGroup.toUpperCase())) {
          for (const base of ctrlCandidates) {
            try {
              const ac = new AbortController();
              const t = setTimeout(() => ac.abort(), 1400);
              const r = await fetch(`${base}/proxies`, { headers: authHdr, signal: ac.signal });
              clearTimeout(t);
              if (r.ok) {
                const j = await r.json();
                if (j && j.proxies) {
                  mihomoOnline = true;
                  const seen = new Set();
                  let cur = matched.targetGroup;
                  while (cur && !seen.has(cur) && j.proxies[cur]) {
                    seen.add(cur);
                    const info = j.proxies[cur];
                    if (info.now && info.now !== cur) {
                      liveChain.push(info.now);
                      cur = info.now;
                    } else {
                      const hist = Array.isArray(info.history) ? info.history : [];
                      if (hist.length > 0) finalDelayMs = Number(hist[hist.length - 1]?.delay || 0) || null;
                      break;
                    }
                  }
                  finalNode = cur || matched.targetGroup;
                  break;
                }
              }
            } catch {}
          }
        }

        sendJson(res, {
          ok: true,
          query: rawInput,
          totalRules: ruleLines.length,
          ...matched,
          mihomoOnline,
          chain: liveChain,
          finalNode,
          finalDelayMs,
        });
        return;
      }

      // 实时切换三类延迟自动更换策略、地区顺延预设/自定义顺序与 AI 隔离
      if (req.method === 'POST' && url.pathname === '/api/routing') {
        const body = await readJsonBody(req);
        const state = loadVault();
        if (body.mode && ['same_region', 'same_airport', 'global_fastest'].includes(body.mode)) {
          state.settings.routing.mode = body.mode;
        }
        if (body.preset && ROUTING_PRESETS[body.preset]) {
          state.settings.routing.preset = body.preset;
          if (body.preset !== 'custom') {
            state.settings.routing.regionOrder = [...ROUTING_PRESETS[body.preset].regionOrder];
          }
        }
        if (body.regionOrder !== undefined) {
          const arr = Array.isArray(body.regionOrder)
            ? body.regionOrder
            : String(body.regionOrder)
                .split(/[,，>\s→-]+/)
                .map((s) => s.trim().toUpperCase())
                .filter(Boolean);
          if (arr.length > 0) state.settings.routing.regionOrder = arr;
        }
        if (body.ispFilter && ['all', 'tri_net', 'ct', 'cu', 'cm'].includes(body.ispFilter)) {
          state.settings.routing.ispFilter = body.ispFilter;
        }
        if (body.useAiIsolation !== undefined) state.settings.routing.useAiIsolation = Boolean(body.useAiIsolation);
        if (body.useMrsRules !== undefined) state.settings.routing.useMrsRules = Boolean(body.useMrsRules);
        if (body.excludeHighRateNodes !== undefined) state.settings.routing.excludeHighRateNodes = Boolean(body.excludeHighRateNodes);
        if (body.routingProfile && ['simple', 'pro'].includes(body.routingProfile)) {
          state.settings.routing.routingProfile = body.routingProfile;
        }
        if (body.blockQuic !== undefined) {
          state.settings.routing.blockQuic = body.blockQuic === null ? null : Boolean(body.blockQuic);
        }
        if (body.lockedRegion !== undefined) {
          const lr = String(body.lockedRegion || 'AUTO').trim().toUpperCase();
          state.settings.routing.lockedRegion = ['AUTO', 'US', 'JP', 'SG', 'TW', 'GB', 'DE', 'KR', 'HK_MO', 'HK'].includes(lr)
            ? (lr === 'HK' ? 'HK_MO' : lr)
            : 'AUTO';
        }
        if (body.communityAutoShare !== undefined) state.settings.routing.communityAutoShare = Boolean(body.communityAutoShare);
        if (body.communityEndpoint !== undefined) state.settings.routing.communityEndpoint = String(body.communityEndpoint).trim();
        if (body.defaultWebsiteTarget !== undefined) {
          const rawDef = String(body.defaultWebsiteTarget || 'MAIN').trim();
          state.settings.routing.defaultWebsiteTarget = /^AP:/i.test(rawDef) ? `AP:${rawDef.slice(3).trim()}` : rawDef.toUpperCase();
        }
        if (body.generalPrimary && typeof body.generalPrimary === 'object') {
          const prevGp = state.settings.routing.generalPrimary || {};
          const cleanSpec = (v, fallback) => {
            const s = String(v ?? fallback).trim();
            return s || fallback;
          };
          state.settings.routing.generalPrimary = {
            target: cleanSpec(body.generalPrimary.target, prevGp.target || 'AUTO'),
            includeAi: body.generalPrimary.includeAi !== undefined ? Boolean(body.generalPrimary.includeAi) : Boolean(prevGp.includeAi),
            mediaTarget: cleanSpec(body.generalPrimary.mediaTarget, prevGp.mediaTarget || 'FOLLOW'),
            usMediaTarget: cleanSpec(body.generalPrimary.usMediaTarget, prevGp.usMediaTarget || 'FOLLOW'),
            youtubeTarget: cleanSpec(body.generalPrimary.youtubeTarget, prevGp.youtubeTarget || 'AUTO'),
          };
        }
        if (body.socialIp && typeof body.socialIp === 'object') {
          const prev = state.settings.routing.socialIp || {};
          const nextPlatforms = {};
          const validKeys = ['douyin', 'xiaohongshu', 'xiaoheihe', 'weibo', 'bilibili', 'zhihu', 'wechat_mp'];
          const rawPlatforms = body.socialIp.platforms && typeof body.socialIp.platforms === 'object' ? body.socialIp.platforms : (prev.platforms || {});
          const normTarget = (v) => {
            const s = String(v || 'DIRECT').trim();
            return /^AP:/i.test(s) ? `AP:${s.slice(3).trim()}` : s.toUpperCase();
          };
          for (const k of validKeys) {
            nextPlatforms[k] = normTarget(rawPlatforms[k] || 'DIRECT');
          }
          const rawCustom = Array.isArray(body.socialIp.customRules) ? body.socialIp.customRules : (prev.customRules || []);
          const nextCustom = rawCustom
            .map((r) => ({
              domain: String(r?.domain || '').trim().toLowerCase().replace(/^https?:\/\//i, '').replace(/\/.*$/, '').replace(/^www\./i, ''),
              target: normTarget(r?.target || 'DIRECT'),
            }))
            .filter((r) => /^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(r.domain) && r.target && r.target !== 'DIRECT')
            .slice(0, 60);
          state.settings.routing.socialIp = {
            saveTrafficMode: body.socialIp.saveTrafficMode !== undefined ? Boolean(body.socialIp.saveTrafficMode) : prev.saveTrafficMode !== false,
            globalDomesticTarget: body.socialIp.globalDomesticTarget !== undefined
              ? normTarget(body.socialIp.globalDomesticTarget || 'DIRECT')
              : normTarget(prev.globalDomesticTarget || 'DIRECT'),
            platforms: nextPlatforms,
            customRules: nextCustom,
          };
        }
        if (body.aiBlockedKeywords !== undefined) state.settings.routing.aiBlockedKeywords = String(body.aiBlockedKeywords).trim();
        if (Array.isArray(body.aiPreferredAirports)) {
          state.settings.routing.aiPreferredAirports = body.aiPreferredAirports.map((s) => String(s).trim()).filter(Boolean);
          pruneStalePinnedAiNodes(state, pushLog);
        }
        if (body.aiCleanMonitor && typeof body.aiCleanMonitor === 'object') {
          const prevMon = state.settings.routing.aiCleanMonitor || {};
          state.settings.routing.aiCleanMonitor = {
            ...prevMon,
            enabled: body.aiCleanMonitor.enabled !== false,
            intervalHours: Math.max(1, Math.min(24, Number(body.aiCleanMonitor.intervalHours || prevMon.intervalHours || 6))),
            autoApply: Boolean(body.aiCleanMonitor.autoApply),
          };
        }
        if (body.residentialRouting && typeof body.residentialRouting === 'object') {
          const validResPlats = [
            'tiktok', 'youtube', 'instagram', 'x', 'facebook', 'reddit', 'linkedin', 'threads', 'pinterest', 'discord',
            'netflix', 'disney', 'hbomax', 'hulu', 'spotify', 'twitch', 'primevideo', 'appletv',
          ];
          state.settings.routing.residentialRouting = {
            includeAi: body.residentialRouting.includeAi !== false,
            payment: Boolean(body.residentialRouting.payment),
            ecommerce: Boolean(body.residentialRouting.ecommerce),
            accounts: Boolean(body.residentialRouting.accounts),
            platforms: Array.isArray(body.residentialRouting.platforms)
              ? [...new Set(body.residentialRouting.platforms.filter((p) => validResPlats.includes(p)))]
              : [],
            customDomains: String(body.residentialRouting.customDomains || '').trim(),
          };
        }
        if (body.clientViewMode && ['region_compact', 'detailed'].includes(body.clientViewMode)) {
          state.settings.routing.clientViewMode = body.clientViewMode;
        }
        if (body.autoPruneDeadNodes !== undefined) {
          state.settings.routing.autoPruneDeadNodes = Boolean(body.autoPruneDeadNodes);
        }
        if (body.filterJunkNodes !== undefined) {
          state.settings.routing.filterJunkNodes = Boolean(body.filterJunkNodes);
        }
        if (body.directBypassApps !== undefined) {
          state.settings.routing.directBypassApps = Boolean(body.directBypassApps);
        }
        if (body.telegramCidrFast !== undefined) {
          state.settings.routing.telegramCidrFast = Boolean(body.telegramCidrFast);
        }
        if (body.blacklistGfwMode !== undefined) {
          state.settings.routing.blacklistGfwMode = Boolean(body.blacklistGfwMode);
        }
        if (body.useLoyalsoldierGeox !== undefined) {
          state.settings.routing.useLoyalsoldierGeox = Boolean(body.useLoyalsoldierGeox);
        }
        if (Array.isArray(body.extraRulePacks)) {
          state.settings.routing.extraRulePacks = [...new Set(body.extraRulePacks.filter((k) => EXTRA_RULE_PACKS[k]))];
        }
        if (body.customFilterKeywords !== undefined) {
          state.settings.routing.customFilterKeywords = String(body.customFilterKeywords).trim();
        }
        if (body.adBlock && typeof body.adBlock === 'object') {
          state.settings.routing.adBlock = {
            ...(state.settings.routing.adBlock || {}),
            enabled: Boolean(body.adBlock.enabled),
            source: ADBLOCK_SOURCES[body.adBlock.source] ? body.adBlock.source : 'adguard_lite',
            customName: String(body.adBlock.customName || '').trim(),
            customUrl: String(body.adBlock.customUrl || '').trim(),
            customBehavior: ['classical', 'domain', 'ipcidr'].includes(body.adBlock.customBehavior)
              ? body.adBlock.customBehavior
              : 'classical',
            httpdnsBlock: body.adBlock.httpdnsBlock !== undefined ? Boolean(body.adBlock.httpdnsBlock) : (state.settings.routing.adBlock?.httpdnsBlock !== false),
            phishingBlock: body.adBlock.phishingBlock !== undefined ? Boolean(body.adBlock.phishingBlock) : Boolean(state.settings.routing.adBlock?.phishingBlock),
            pcdnBlock: body.adBlock.pcdnBlock !== undefined ? Boolean(body.adBlock.pcdnBlock) : Boolean(state.settings.routing.adBlock?.pcdnBlock),
            winSpyBlock: body.adBlock.winSpyBlock !== undefined ? Boolean(body.adBlock.winSpyBlock) : Boolean(state.settings.routing.adBlock?.winSpyBlock),
            cnMobileBoost: body.adBlock.cnMobileBoost !== undefined ? Boolean(body.adBlock.cnMobileBoost) : Boolean(state.settings.routing.adBlock?.cnMobileBoost),
          };
        }
        if (body.download && typeof body.download === 'object') {
          state.settings.routing.download = {
            ...(state.settings.routing.download || {}),
            enabled: Boolean(body.download.enabled),
            strategy: ['follow_primary', 'smart_save', 'direct'].includes(body.download.strategy)
              ? body.download.strategy
              : (state.settings.routing.download?.strategy || 'follow_primary'),
            preferLowRate: Boolean(body.download.preferLowRate),
            preferredAirports: Array.isArray(body.download.preferredAirports) ? body.download.preferredAirports : [],
            preferredRegions: Array.isArray(body.download.preferredRegions) ? body.download.preferredRegions : [],
            customDomains: String(body.download.customDomains || '').trim(),
          };
        }
        if (body.appRouting && typeof body.appRouting === 'object') {
          const prevAr = state.settings.routing.appRouting || {};
          const nextAr = {
            ...prevAr,
            enabled: Boolean(body.appRouting.enabled),
          };
          if (Array.isArray(body.appRouting.rules)) {
            const seenP = new Set();
            nextAr.rules = body.appRouting.rules
              .map((r) => ({
                process: String(r?.process || '').trim(),
                target: /^AP:/i.test(String(r?.target || '').trim())
                  ? `AP:${String(r.target).trim().slice(3).trim()}`
                  : String(r?.target || 'DIRECT').trim().toUpperCase(),
              }))
              .filter((r) => {
                if (!/^[a-zA-Z0-9._\u4e00-\u9fa5 -]+$/.test(r.process)) return false;
                const k = r.process.toLowerCase();
                if (seenP.has(k)) return false;
                seenP.add(k);
                return true;
              })
              .slice(0, 80);
          } else {
            if (body.appRouting.aiApps !== undefined) nextAr.aiApps = String(body.appRouting.aiApps ?? '');
            if (body.appRouting.proxyApps !== undefined) nextAr.proxyApps = String(body.appRouting.proxyApps ?? '');
            if (body.appRouting.downloadApps !== undefined) nextAr.downloadApps = String(body.appRouting.downloadApps ?? '');
            if (body.appRouting.directApps !== undefined) nextAr.directApps = String(body.appRouting.directApps ?? '');
          }
          state.settings.routing.appRouting = nextAr;
        }
        if (body.stabilityProfile && ['sticky_fallback', 'balanced', 'aggressive'].includes(body.stabilityProfile)) {
          state.settings.autoFailover.stabilityProfile = body.stabilityProfile;
        }
        if (body.maxLatencyMs !== undefined) {
          state.settings.autoFailover.maxLatencyMs = Math.max(300, Number(body.maxLatencyMs || 1200));
        }
        saveVault(state);
        await rebuildMasterAggregation(state, pushLog);
        sendJson(res, { ok: true, routing: state.settings.routing });
        return;
      }

      // 调整机场主力优先级顺序 (上移 / 下移)
      if (req.method === 'POST' && url.pathname === '/api/airport/reorder') {
        const { id, direction } = await readJsonBody(req);
        const state = loadVault();
        const idx = state.airports.findIndex((x) => x.id === id);
        if (idx >= 0) {
          const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
          if (swapIdx >= 0 && swapIdx < state.airports.length) {
            const tmp = state.airports[idx];
            state.airports[idx] = state.airports[swapIdx];
            state.airports[swapIdx] = tmp;
            state.airports.forEach((a, i) => {
              a.priority = i + 1;
            });
            saveVault(state);
            pushLog(`↕ 已调整机场主力优先级顺序: ${state.airports.map((a, i) => `P${i + 1}.${a.name}`).join(' > ')}`);
            await rebuildMasterAggregation(state, pushLog);
          }
        }
        sendJson(res, { ok: true });
        return;
      }

      // 并发诊断某机场的域名轮询池与发布页嗅探状态
      if (req.method === 'POST' && url.pathname === '/api/airport/diagnose') {
        const { id } = await readJsonBody(req);
        const state = loadVault();
        const ap = state.airports.find((x) => x.id === id);
        if (!ap) return sendJson(res, { ok: false, error: '未找到机场' }, 404);
        pushLog(`🩺 开始并发诊断「${ap.name}」的域名池与面板协议...`);
        const report = await diagnoseAirportDomains(ap, state.settings.localProxyPorts);
        for (const r of report) {
          pushLog(
            `  [${ap.name}] ${r.domain} -> ${r.ok ? '✅ 可用' : '❌ 不可用'} | ${r.panelType} | ${r.latencyMs}ms (${r.via})${
              r.captcha ? ' | ⚠含人机验证' : ''
            }`
          );
          if (r.ok && !ap.panelUrls.includes(r.domain)) {
            ap.panelUrls.push(r.domain);
          }
        }
        saveVault(state);
        sendJson(res, { ok: true, report });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/airport/reveal') {
        const { id } = await readJsonBody(req);
        const state = loadVault();
        const ap = state.airports.find((x) => x.id === id);
        if (!ap) return sendJson(res, { ok: false, error: '未找到该机场' }, 404);
        sendJson(res, { ok: true, email: ap.email || '', password: ap.password || '', manualSubUrl: ap.manualSubUrl || '' });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/airport/save') {
        const body = await readJsonBody(req);
        const state = loadVault();
        let ap = state.airports.find((x) => x.id === body.id);
        if (!ap) {
          ap = {
            id: 'ap_' + Date.now().toString(36),
            name: (body.name || '新机场').trim(),
            enabled: true,
            priority: state.airports.length + 1,
            panelUrls: [],
            publishPageUrl: '',
            email: '',
            password: '',
            manualSubUrl: '',
            customExpireDate: '',
            notes: '',
            status: {},
          };
          state.airports.push(ap);
        }
        if (body.name !== undefined) ap.name = body.name.trim() || ap.name;
        if (body.enabled !== undefined) ap.enabled = Boolean(body.enabled);
        if (body.costProtect !== undefined) ap.costProtect = Boolean(body.costProtect);
        if (body.billingCycle !== undefined) {
          ap.billingCycle = ['monthly_reset', 'never_expire'].includes(body.billingCycle) ? body.billingCycle : 'auto';
        }
        if (body.role !== undefined && VALID_AIRPORT_ROLES.includes(body.role)) ap.role = body.role;
        if (Array.isArray(body.roles)) {
          const validMulti = ['unlimited_main', 'residential_ai_only', 'residential_all', 'ai_vip', 'monthly_main', 'bulk_download', 'backup_never_expire'];
          let cleaned = [...new Set(body.roles.filter((r) => validMulti.includes(r)))];
          // 🏠 家宽两档互斥（仅保留最新选择的一档）
          if (cleaned.includes('residential_ai_only') && cleaned.includes('residential_all')) {
            const keep = body.roles.lastIndexOf('residential_ai_only') > body.roles.lastIndexOf('residential_all')
              ? 'residential_ai_only'
              : 'residential_all';
            cleaned = cleaned.filter((r) => r !== (keep === 'residential_ai_only' ? 'residential_all' : 'residential_ai_only'));
          }
          ap.roles = cleaned.includes('backup_never_expire') ? ['backup_never_expire'] : cleaned;
          ap.role = ap.roles.length > 0 ? ap.roles[0] : 'auto';
          if (ap.roles.includes('residential_ai_only') || ap.roles.includes('residential_all') || ap.roles.includes('ai_vip')) {
            pruneStalePinnedAiNodes(state, pushLog);
          }
        }
        if (body.syncMode !== undefined) ap.syncMode = body.syncMode === 'sub_only' ? 'sub_only' : 'auto';
        if (body.panelUrls !== undefined) {
          ap.panelUrls = String(body.panelUrls)
            .split(/[\n,，]+/)
            .map(normalizeOrigin)
            .filter(Boolean);
        }
        if (body.publishPageUrl !== undefined) ap.publishPageUrl = body.publishPageUrl.trim();
        if (body.email !== undefined) ap.email = body.email.trim();
        if (body.password !== undefined && body.password !== '') ap.password = body.password;
        if (body.manualSubUrl !== undefined) ap.manualSubUrl = body.manualSubUrl.trim();
        if (body.customExpireDate !== undefined) ap.customExpireDate = body.customExpireDate.trim();
        if (body.notes !== undefined) ap.notes = body.notes.trim();

        saveVault(state);
        pushLog(`💾 已加密保存「${ap.name}」账号与域名配置。`);
        await rebuildMasterAggregation(state, pushLog);
        sendJson(res, { ok: true, id: ap.id });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/airport/kill-lock') {
        const { id, action } = await readJsonBody(req);
        const state = loadVault();
        const ap = state.airports.find((x) => x.id === id);
        if (!ap) return sendJson(res, { ok: false, error: '未找到该机场' }, 404);
        ap.killLockBypassed = action === 'unlock';
        saveVault(state);
        await rebuildMasterAggregation(state, pushLog);
        pushLog(ap.killLockBypassed ? `🔓 已手动解锁「${ap.name}」斩杀线保护，允许继续使用剩余流量。` : `🔒 已重新锁定「${ap.name}」斩杀线保护，留出保底流量。`);
        sendJson(res, { ok: true, killLockBypassed: ap.killLockBypassed });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/airport/delete') {
        const { id } = await readJsonBody(req);
        const state = loadVault();
        const idx = state.airports.findIndex((x) => x.id === id);
        if (idx >= 0) {
          const removed = state.airports.splice(idx, 1)[0];
          state.airports.forEach((a, i) => {
            a.priority = i + 1;
          });
          fs.rmSync(path.join(CACHE_DIR, `${removed.id}.yaml`), { force: true });
          saveVault(state);
          pushLog(`🗑 已删除机场「${removed.name}」并重新生成聚合配置。`);
          await rebuildMasterAggregation(state, pushLog);
        }
        sendJson(res, { ok: true });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/airport/sync') {
        const { id, resetSubToken } = await readJsonBody(req);
        const state = loadVault();
        const ap = state.airports.find((x) => x.id === id);
        if (!ap) return sendJson(res, { ok: false, error: '未找到该机场' }, 404);

        const logs = [];
        const log = (m) => logs.push(pushLog(m));
        try {
          await syncSingleAirport(state, ap, log, { resetSubToken: Boolean(resetSubToken) });
          await rebuildMasterAggregation(state, log, ap);
          sendJson(res, { ok: true, logs });
        } catch (err) {
          ap.status = { ...(ap.status || {}), ok: false, error: err.message };
          refreshAirportReport(state,ap,fs.existsSync(path.join(CACHE_DIR,ap.id+".yaml")));
          saveVault(state);
          await checkAndTriggerAlerts(state);
          log(`✖ [${ap.name}] 失败: ${err.message}`);
          sendJson(res, { ok: false, error: err.message, logs }, 400);
        }
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/youtube/fix-vpn-block') {
        const state = loadVault();
        const ctrl = await detectMihomoController(state.settings?.mihomoApi);
        const proxyPort = await detectActiveProxyPort(state.settings?.localProxyPorts);
        if (!ctrl?.ctrlBase || !proxyPort) {
          sendJson(res, { ok: false, error: '未检测到运行中的本机代理客户端/控制端口，请先开启代理软件后重试' }, 400);
          return;
        }
        const ctrlBase = ctrl.ctrlBase;
        const headers = { 'Content-Type': 'application/json', ...(ctrl.authHeaders || {}) };

        const testYouTubeViaLocalPort = (port, videoId = 'dQw4w9WgXcQ') => new Promise((resolve) => {
          const startedAt = Date.now();
          let settled = false;
          const done = (obj) => { if (!settled) { settled = true; resolve(obj); } };
          const sock = net.connect({ host: '127.0.0.1', port });
          const timer = setTimeout(() => { sock.destroy(); done({ ok: false, status: 'TIMEOUT', reason: '超时' }); }, 6500);
          sock.once('error', (e) => { clearTimeout(timer); done({ ok: false, status: 'ERR', reason: e.message }); });
          sock.once('connect', () => {
            sock.write('CONNECT www.youtube.com:443 HTTP/1.1\r\nHost: www.youtube.com:443\r\n\r\n');
            sock.once('data', (buf) => {
              if (!/^HTTP\/1\.[01]\s+200/i.test(buf.toString())) {
                clearTimeout(timer); sock.destroy();
                return done({ ok: false, status: 'CONNECT_ERR', reason: '代理握手失败' });
              }
              const ts = tls.connect({ socket: sock, servername: 'www.youtube.com' }, () => {
                const payload = JSON.stringify({
                  videoId,
                  context: { client: { clientName: 'ANDROID_VR', clientVersion: '1.56.21', hl: 'zh-CN', gl: 'US' } },
                });
                ts.write(`POST /youtubei/v1/player?prettyPrint=false HTTP/1.1\r\nHost: www.youtube.com\r\nContent-Type: application/json\r\nUser-Agent: com.google.android.apps.youtube.vr.oculus/1.56.21 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1)\r\nContent-Length: ${Buffer.byteLength(payload)}\r\nConnection: close\r\n\r\n${payload}`);
              });
              const chunks = [];
              ts.on('data', (c) => chunks.push(c));
              ts.once('end', () => {
                clearTimeout(timer);
                try {
                  const raw = Buffer.concat(chunks).toString('utf8');
                  const splitIdx = raw.indexOf('\r\n\r\n');
                  const hdr = splitIdx >= 0 ? raw.slice(0, splitIdx) : '';
                  let body = splitIdx >= 0 ? raw.slice(splitIdx + 4) : raw;
                  if (/transfer-encoding:\s*chunked/i.test(hdr)) {
                    let out = '';
                    let pos = 0;
                    while (pos < body.length) {
                      const nl = body.indexOf('\r\n', pos);
                      if (nl < 0) break;
                      const size = parseInt(body.slice(pos, nl).trim(), 16);
                      if (!Number.isFinite(size) || size <= 0) break;
                      out += body.slice(nl + 2, nl + 2 + size);
                      pos = nl + 2 + size + 2;
                    }
                    if (out) body = out;
                  }
                  const mSt = body.match(/"playabilityStatus"\s*:\s*\{[^}]*?"status"\s*:\s*"([^"]+)"/);
                  const mRsn = body.match(/"playabilityStatus"\s*:\s*\{[^}]*?"reason"\s*:\s*"([^"]+)"/);
                  let st = mSt ? mSt[1] : '';
                  let rsn = mRsn ? mRsn[1] : '';
                  if (!st) {
                    const j = JSON.parse(body.slice(body.indexOf('{'), body.lastIndexOf('}') + 1));
                    st = String(j?.playabilityStatus?.status || '');
                    rsn = String(j?.playabilityStatus?.reason || '');
                  }
                  done({ ok: st === 'OK', status: st, reason: rsn, ms: Date.now() - startedAt });
                } catch {
                  done({ ok: false, status: 'PARSE_ERR', reason: '响应解析失败', ms: Date.now() - startedAt });
                }
              });
              ts.once('error', (e) => { clearTimeout(timer); done({ ok: false, status: 'TLS_ERR', reason: e.message }); });
            });
          });
        });

        const hotReloadLiveMihomo = async () => {
          if (workActive()) return;
          try {
            await fetch(`${ctrlBase}/configs?force=true`, {
              method: 'PUT',
              headers,
              body: JSON.stringify({ path: OUTPUT_YAML_PATH }),
            });
          } catch {}
        };

        // 确保本机运行中的 Mihomo 已加载「▶️ YouTube防拦截专线」(Selector)；若宿主客户端托管配置(405)暂未更新订阅，则自动回退到 GLOBAL 临时探针(测完秒恢复 rule)
        let proxiesResp = { proxies: ctrl.proxiesData || null };
        if (proxiesResp?.proxies?.['▶️ YouTube防拦截专线']?.type !== 'Selector') {
          await rebuildMasterAggregation(state, pushLog);
          await hotReloadLiveMihomo();
          await new Promise((r) => setTimeout(r, 700));
          proxiesResp = await fetch(`${ctrlBase}/proxies`, { headers }).then((r) => r.json()).catch(() => proxiesResp);
        }

        const hasYtSelector = proxiesResp?.proxies?.['▶️ YouTube防拦截专线']?.type === 'Selector';
        const hasProbeSelector = proxiesResp?.proxies?.['🩺 体检专用通道']?.type === 'Selector';
        const targetGroupName = '▶️ YouTube防拦截专线';
        const probeGroupName = '🩺 体检专用通道';
        const ytGroupObj = proxiesResp?.proxies?.[targetGroupName];
        const ytFallbackObj = proxiesResp?.proxies?.['▶️ YouTube自动容灾'];
        const probeGroupObj = proxiesResp?.proxies?.[probeGroupName];
        const ytGroupAllSet = new Set(Array.isArray(ytGroupObj?.all) ? ytGroupObj.all : []);
        const probeAllSet = new Set(Array.isArray(probeGroupObj?.all) ? probeGroupObj.all : (Array.isArray(proxiesResp?.proxies?.['GLOBAL']?.all) ? proxiesResp.proxies['GLOBAL'].all : []));
        const prevNow = hasYtSelector
          ? ((ytGroupObj?.now === '▶️ YouTube自动容灾' ? ytFallbackObj?.now : ytGroupObj?.now) || '')
          : (proxiesResp?.proxies?.['🎬 视频流媒体大带宽']?.now || '');
        const prevProbeNow = probeGroupObj?.now || '';

        // 候选节点：严格排除高倍率与慢速/避晚高峰节点，先并发测 YouTube 真实延迟并按最低延迟排序（绝不牺牲网速与4K带宽！）
        const pMap = state.nodePurityMap || {};
        const apMetaByName = new Map((state.airports || []).map((a) => [a.name, a]));
        const rawCands = [];
        for (const apBlock of (state.lastAggregation?.nodesByAirport || [])) {
          const apObj = apMetaByName.get(apBlock.name);
          const isExpensiveRes = Boolean(apObj?.costProtect || (apObj?.roles || [apObj?.role]).includes('residential_ai_only'));
          if (isExpensiveRes) continue;
          for (const n of (apBlock.nodes || [])) {
            if (RETURN_LINE.test(n) || HIGH_RATE_REGEX.test(n) || /避免晚高峰|下载专用|0\.1倍|到期|流量|官网|剩余/i.test(n)) continue;
            if (probeAllSet.size > 0 && !probeAllSet.has(n)) continue;
            rawCands.push({ name: n, apName: apBlock.name, isExpensiveRes, purity: Number(pMap[n]?.score || 55) });
          }
        }
        const timedCands = [];
        for (let i = 0; i < rawCands.length; i += 12) {
          const batch = rawCands.slice(i, i + 12);
          const resBatch = await Promise.all(batch.map(async (c) => {
            const ms = await mihomoProbeNodeDelay(ctrlBase, ctrl.authHeaders || {}, c.name, 'https://www.youtube.com/generate_204', '200-399', 2200);
            return { ...c, delayMs: ms };
          }));
          for (const item of resBatch) {
            if (item.delayMs > 0 && item.delayMs < 550) timedCands.push(item);
          }
        }
        // 非贵价高带宽极速节点优先按真实延迟升序排列（每家机场取最快前 3 个），贵价仅最后兜底
        timedCands.sort((a, b) => Number(a.isExpensiveRes) - Number(b.isExpensiveRes) || a.delayMs - b.delayMs);
        const apSeen = {};
        const allCandidates = [];
        for (const c of timedCands) {
          apSeen[c.apName] = (apSeen[c.apName] || 0) + 1;
          if (apSeen[c.apName] <= 3) allCandidates.push(c);
        }

        const ytEvidence=currentEvidence(state);
        const verifiedProperties=(name)=>{
          const e=ytEvidence.get(name);
          return e&&typeof e.isResidential==='boolean'?{countryCode:e.exitCountry,isp:e.isp,hosting:!e.isResidential,proxy:false}:null;
        };

        const probeYouTubeCleanNode = async (port, nodeName, canUseYtSelector) => {
          const ytPromise = canUseYtSelector
            ? testYouTubeViaLocalPort(port, 'dQw4w9WgXcQ')
            : mihomoProbeNodeDelay(ctrlBase, ctrl.authHeaders || {}, nodeName, 'https://www.youtube.com/generate_204', '200-399', 4500)
                .then((ms) => ({ ok: ms > 0, status: ms > 0 ? 'OK' : 'TIMEOUT', reason: ms > 0 ? '' : '超时', ms }));
          const [yt, ip] = await Promise.all([ytPromise, verifiedProperties(nodeName)]);
          const isNativeNoVpn = Boolean(yt.ok && ip && ip.hosting === false && ip.proxy === false);
          return {
            ok: isNativeNoVpn,
            ytOk: yt.ok,
            status: !yt.ok ? yt.status : (!ip ? 'IP_UNKNOWN' : (ip.proxy ? 'VPN_PROXY_IP' : (ip.hosting ? 'DATACENTER_IP' : 'OK'))),
            reason: !yt.ok
              ? yt.reason
              : (!ip ? '出口IP属性查询超时' : (ip.proxy ? '被识别为代理/VPN IP' : (ip.hosting ? `机房IP(${ip.isp || 'Datacenter'})易触发YouTube防VPN拦截` : `纯净原生ISP(${ip.countryCode || ''} ${ip.isp || ''})`.trim()))),
            ms: yt.ms || 0,
            country: ip?.countryCode || '',
            isp: ip?.isp || '',
            hosting: ip ? Boolean(ip.hosting) : null,
            proxy: ip ? Boolean(ip.proxy) : null,
          };
        };

        // 先测当前出口是否已经免受 YouTube 防代理拦截（必须同时满足 YouTube 播放 OK 且出口非机房/非 VPN 标记 IP）
        if (hasProbeSelector && prevNow && probeAllSet.has(prevNow)) {
          await fetch(`${ctrlBase}/proxies/${encodeURIComponent(probeGroupName)}`, {
            method: 'PUT',
            headers,
            body: JSON.stringify({ name: prevNow }),
          }).catch(() => null);
        }
        const beforeCheck = await probeYouTubeCleanNode(proxyPort, prevNow, true);
        const badNodes = new Set(Array.isArray(state.settings.routing.ytAntiVpnBadNodes) ? state.settings.routing.ytAntiVpnBadNodes : []);
        const tested = [];
        let winner = null;
        let fallbackDcWinner = null;

        try {
          if (beforeCheck.ok && rawCands.some(c => c.name === prevNow) && beforeCheck.ms > 0 && beforeCheck.ms < 550 && prevNow && !/避免晚高峰|下载专用|0\.1倍/i.test(prevNow) && prevNow !== '🎬 视频流媒体大带宽' && prevNow !== '▶️ YouTube自动容灾') {
            winner = { name: prevNow, ms: beforeCheck.ms, status: 'OK', alreadyOk: true, country: beforeCheck.country, isp: beforeCheck.isp };
          } else {
            if (prevNow && !beforeCheck.ok && prevNow !== '🎬 视频流媒体大带宽' && prevNow !== '▶️ YouTube自动容灾') {
              badNodes.add(prevNow);
            }
            for (const cand of allCandidates.slice(0, 18)) {
              if (cand.name === prevNow && !beforeCheck.ok) continue;
              if (hasProbeSelector && probeAllSet.has(cand.name)) {
                await fetch(`${ctrlBase}/proxies/${encodeURIComponent(probeGroupName)}`, {
                  method: 'PUT',
                  headers,
                  body: JSON.stringify({ name: cand.name }),
                }).catch(() => null);
              }
              const inYtSel = hasYtSelector && ytGroupAllSet.has(cand.name);
              if (inYtSel) {
                await fetch(`${ctrlBase}/proxies/${encodeURIComponent(targetGroupName)}`, {
                  method: 'PUT',
                  headers,
                  body: JSON.stringify({ name: cand.name }),
                }).catch(() => null);
              }
              const resYt = await probeYouTubeCleanNode(proxyPort, cand.name, inYtSel);
              tested.push({ name: cand.name, ok: resYt.ok, status: resYt.status, reason: resYt.reason, ms: resYt.ms });
              if (resYt.ok) {
                badNodes.delete(cand.name);
                winner = {
                  name: cand.name,
                  ms: resYt.ms,
                  status: 'OK',
                  isExpensiveRes: cand.isExpensiveRes,
                  country: resYt.country,
                  isp: resYt.isp,
                };
                break;
              } else {
                if (resYt.ytOk && resYt.proxy === false && !fallbackDcWinner) {
                  fallbackDcWinner = {
                    name: cand.name,
                    ms: resYt.ms,
                    status: 'DATACENTER_FALLBACK',
                    isExpensiveRes: cand.isExpensiveRes,
                    country: resYt.country,
                    isp: resYt.isp,
                  };
                }
                if (resYt.proxy === true || resYt.hosting === true || !resYt.ytOk) {
                  badNodes.add(cand.name);
                }
              }
            }
            if (!winner && fallbackDcWinner) {
              winner = fallbackDcWinner;
            }
          }
        } finally {
          if (hasYtSelector && ytGroupAllSet.has('▶️ YouTube自动容灾')) {
            await fetch(`${ctrlBase}/proxies/${encodeURIComponent(targetGroupName)}`, {
              method: 'PUT',
              headers,
              body: JSON.stringify({ name: '▶️ YouTube自动容灾' }),
            }).catch(() => null);
          }
          if (hasProbeSelector && prevProbeNow) {
            await fetch(`${ctrlBase}/proxies/${encodeURIComponent(probeGroupName)}`, {
              method: 'PUT',
              headers,
              body: JSON.stringify({ name: prevProbeNow }),
            }).catch(() => null);
          }
        }

        if (winner) badNodes.delete(winner.name);
        state.settings.routing.ytAntiVpnBadNodes = [...badNodes].slice(-60);
        if (winner) {
          state.settings.routing.generalPrimary = {
            ...(state.settings.routing.generalPrimary || {}),
            youtubeTarget: `NODE:${winner.name}`,
          };
          saveVault(state);
          await rebuildMasterAggregation(state, pushLog);
          await hotReloadLiveMihomo();
          if (hasYtSelector && ytGroupAllSet.has(winner.name)) {
            await fetch(`${ctrlBase}/proxies/${encodeURIComponent(targetGroupName)}`, {
              method: 'PUT',
              headers,
              body: JSON.stringify({ name: winner.name }),
            }).catch(() => null);
          }
          const needSync = !hasYtSelector || !ytGroupAllSet.has(winner.name);
          const syncHint = needSync ? '（请去代理客户端点一次「更新订阅」立即生效）' : '';
          pushLog(`▶️ YouTube 防代理拦截修复成功：已将 YouTube 粘性锁定至「${winner.name}」(${winner.country || ''} ${winner.isp || ''} · ${winner.ms}ms)，并排除 ${badNodes.size} 个易触发拦截的机房节点！${syncHint}`);
          sendJson(res, {
            ok: true,
            needClientSync: needSync,
            before: { node: prevNow, ...beforeCheck },
            winner,
            badCount: badNodes.size,
            tested,
            error: '',
          });
          return;
        }
        saveVault(state);
        sendJson(res, {
          ok: false,
          needClientSync: false,
          before: { node: prevNow, ...beforeCheck },
          winner: null,
          badCount: badNodes.size,
          tested,
          error: '本轮候选节点均未通过 YouTube 播放检测，请在「智能分流 -> YouTube 专属出口」手动指定可用节点',
        });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/sync-all') {
        const body = await readJsonBody(req).catch(() => ({}));
        const logs = [];
        const log = (m) => logs.push(pushLog(m));
        const nextState = await syncAllEnabledAirports(log, { probeSpeed: Boolean(body.probeSpeed) });
        sendJson(res, { ok: true, logs, poolSyncReport: nextState.lastPoolSyncReport || null });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/settings') {
        const body = await readJsonBody(req);
        const state = loadVault();
        if (body.autoSync) {
          state.settings.autoSync.enabled = Boolean(body.autoSync.enabled);
          state.settings.autoSync.syncOnFlClashStart = Boolean(body.autoSync.syncOnFlClashStart);
          state.settings.autoSync.intervalMinutes = Math.max(10, Number(body.autoSync.intervalMinutes || 30));
        }
        if (body.autoUpdate) {
          state.settings.autoUpdate = {
            ...(state.settings.autoUpdate || {}),
            autoInstallSilent: Boolean(body.autoUpdate.autoInstallSilent),
          };
        }
        if (body.alerts) {
          state.settings.alerts.enabled = Boolean(body.alerts.enabled);
          state.settings.alerts.expireWarnDays = Math.max(1, Number(body.alerts.expireWarnDays || 14));
          state.settings.alerts.lowTrafficPercent = Math.max(1, Number(body.alerts.lowTrafficPercent || 10));
        }
        if (body.mihomoApi) {
          state.settings.mihomoApi.controllerUrl = (body.mihomoApi.controllerUrl || '').trim();
          if (body.mihomoApi.secret !== undefined) {
            state.settings.mihomoApi.secret = String(body.mihomoApi.secret || '').trim();
          }
        }
        if (body.lanShare !== undefined) {
          state.settings.lanShare = state.settings.lanShare || {};
          state.settings.lanShare.enabled = Boolean(body.lanShare.enabled);
          if (!state.settings.lanShare.subToken) {
            state.settings.lanShare.subToken = crypto.randomBytes(6).toString('hex');
          }
        }
        saveVault(state);
        pushLog('⚙ 已更新自动巡检、到期提醒与局域网多端共享设置（如修改局域网监听开关，重启服务后生效）。');
        sendJson(res, { ok: true });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/test-notify') {
        await sendWindowsNotification(
          '机场管家 · 到期提醒测试',
          '桌面通知已就绪！当任意已启用机场临近到期、流量不足或订阅链接失效时，会自动弹窗提醒你。'
        );
        pushLog('🔔 已发送 Windows 桌面右下角提醒测试通知。');
        sendJson(res, { ok: true });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/autostart') {
        const { enabled } = await readJsonBody(req);
        const nowEnabled = await setAutostartEnabled(Boolean(enabled));
        pushLog(nowEnabled ? '✅ 已开启开机后台守护（指向 D:\\AirportManager）。' : '⏹ 已关闭开机后台守护。');
        sendJson(res, { ok: true, enabled: nowEnabled });
        return;
      }

      // 导出当前聚合好的完整 Clash/Mihomo YAML 配置文件（可离线导入任意客户端）
      if (req.method === 'GET' && url.pathname === '/api/export/yaml') {
        if (!fs.existsSync(OUTPUT_YAML_PATH)) {
          return sendJson(res, { ok: false, error: '尚未生成聚合订阅文件，请先同步至少一个机场' }, 404);
        }
        const day = new Date().toISOString().slice(0, 10).replace(/-/g, '');
        const yaml = fs.readFileSync(OUTPUT_YAML_PATH, 'utf8');
        res.writeHead(200, {
          'Content-Type': 'text/yaml; charset=utf-8',
          'Content-Disposition': `attachment; filename="AirportManager-Sub-${day}.yaml"`,
        });
        res.end(yaml);
        return;
      }

      // 导出保险箱与规则备份 JSON（支持含密码完整迁移备份，或不含密码的脱敏清单）
      if (req.method === 'GET' && url.pathname === '/api/export/backup') {
        const includeSecrets = url.searchParams.get('includeSecrets') === '1';
        const state = loadVault();
        const exportObj = {
          exportedAt: new Date().toISOString(),
          version: 1,
          includeSecrets,
          settings: state.settings,
          airports: state.airports.map((ap) => ({
            id: ap.id,
            name: ap.name,
            enabled: ap.enabled,
            priority: ap.priority,
            syncMode: ap.syncMode || 'auto',
            panelUrls: ap.panelUrls || [],
            publishPageUrl: ap.publishPageUrl || '',
            email: includeSecrets ? ap.email || '' : maskEmail(ap.email),
            password: includeSecrets ? ap.password || '' : '',
            manualSubUrl: includeSecrets ? ap.manualSubUrl || '' : '',
            customExpireDate: ap.customExpireDate || '',
            notes: ap.notes || '',
          })),
        };
        const day = new Date().toISOString().slice(0, 10).replace(/-/g, '');
        const tag = includeSecrets ? 'FullBackup' : 'SafeList';
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Disposition': `attachment; filename="AirportManager-${tag}-${day}.json"`,
        });
        res.end(JSON.stringify(exportObj, null, 2));
        return;
      }

      // 从备份 JSON 一键恢复机场与策略配置
      if (req.method === 'POST' && url.pathname === '/api/import/backup') {
        const body = await readJsonBody(req);
        if (!Array.isArray(body.airports)) {
          return sendJson(res, { ok: false, error: '无效的备份文件格式（缺少 airports 数组）' }, 400);
        }
        const state = loadVault();
        if (body.settings && typeof body.settings === 'object') {
          state.settings = {
            ...state.settings,
            ...body.settings,
            routing: { ...state.settings.routing, ...(body.settings.routing || {}) },
            autoSync: { ...state.settings.autoSync, ...(body.settings.autoSync || {}) },
            autoFailover: { ...state.settings.autoFailover, ...(body.settings.autoFailover || {}) },
            alerts: { ...state.settings.alerts, ...(body.settings.alerts || {}) },
          };
        }
        let importedCount = 0;
        for (const item of body.airports) {
          if (!item?.name) continue;
          const existing = state.airports.find((x) => x.id === item.id || x.name === item.name);
          if (existing) {
            if (Array.isArray(item.panelUrls)) existing.panelUrls = item.panelUrls;
            if (item.publishPageUrl !== undefined) existing.publishPageUrl = item.publishPageUrl;
            if (item.email && !item.email.includes('***')) existing.email = item.email;
            if (item.password) existing.password = item.password;
            if (item.manualSubUrl) existing.manualSubUrl = item.manualSubUrl;
            if (item.customExpireDate !== undefined) existing.customExpireDate = item.customExpireDate;
            if (item.syncMode) existing.syncMode = item.syncMode;
            if (item.notes !== undefined) existing.notes = item.notes;
          } else {
            state.airports.push({
              id: item.id || 'ap_' + Date.now().toString(36) + importedCount,
              name: item.name,
              enabled: item.enabled !== false,
              priority: item.priority || state.airports.length + 1,
              syncMode: item.syncMode || 'auto',
              panelUrls: Array.isArray(item.panelUrls) ? item.panelUrls : [],
              publishPageUrl: item.publishPageUrl || '',
              email: item.email && !item.email.includes('***') ? item.email : '',
              password: item.password || '',
              manualSubUrl: item.manualSubUrl || '',
              customExpireDate: item.customExpireDate || '',
              notes: item.notes || '',
              status: {},
            });
          }
          importedCount++;
        }
        saveVault(state);
        pushLog(`📤 已从备份恢复 ${importedCount} 家机场配置并重新加密保存！`);
        sendJson(res, { ok: true, importedCount });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/shortcut') {
        const out = await createDesktopShortcuts();
        pushLog(`🖥 已更新桌面快捷方式: ${out}`);
        sendJson(res, { ok: true, path: out });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/update/check') {
        const info = await checkAppUpdate({ force: true, silent: false });
        sendJson(res, { ok: true, ...info });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/update/install') {
        const result = await downloadAndInstallUpdate();
        sendJson(res, result);
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/hotfix/check') {
        const info = await hotfixManager.checkHotfix({ force: true, silent: false });
        sendJson(res, { ok: true, ...info });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/hotfix/apply') {
        const body = await readJsonBody(req).catch(() => ({}));
        const result = await hotfixManager.applyHotfix({ force: Boolean(body?.force) });
        sendJson(res, result, result.ok ? 200 : (result.busy ? 409 : 400));
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/hotfix/rollback') {
        const result = await hotfixManager.rollbackToBase();
        sendJson(res, result);
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/rules/hot-refresh') {
        const result = await checkCloudRuleUpdateAndHotRefresh(true);
        sendJson(res, result);
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/network-leak-check') {
        sendJson(res, inspectLocalIpv6LeakRisk());
        return;
      }

      // 🌐 3D 旋转地球：节点地理分布 / 实时卫星连接流 / 一键超省流延迟测速 / 单节点 4 轮精细测速
      if (req.method === 'GET' && url.pathname === '/api/globe/nodes') {
        const state = loadVault();
        sendJson(res, getGlobeNodesSnapshot(state, CACHE_DIR));
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/globe/live') {
        const state = loadVault();
        const live = await getLiveGlobeFlows(state.settings?.mihomoApi || {});
        sendJson(res, live);
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/globe/speedtest') {
        const body = await readJsonBody(req).catch(() => ({}));
        const state = loadVault();
        const result = await runGlobeLatencySpeedtest(state, CACHE_DIR, {
          airportIds: Array.isArray(body?.airportIds) ? body.airportIds : [],
          countryCode: String(body?.countryCode || '').trim().toUpperCase(),
          limit: Number(body?.limit || 160),
        });
        sendJson(res, result);
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/globe/node-test') {
        const body = await readJsonBody(req).catch(() => ({}));
        const nodeName = String(body?.nodeName || '').trim();
        if (!nodeName) {
          sendJson(res, { ok: false, error: '缺少节点名称' }, 400);
          return;
        }
        const state = loadVault();
        const result = await runSingleNodeBandwidthTest(state, nodeName);
        sendJson(res, result, result.ok ? 200 : 400);
        return;
      }

      // 🎛️ FlClash Material 3 仪表盘实时网速与节点网格 API（只读/切换，零破坏）
      if (req.method === 'GET' && url.pathname === '/api/mihomo/live-speed') {
        const state = loadVault();
        sendJson(res, await getLiveMihomoSpeed(state.settings?.mihomoApi || {}));
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/mihomo/proxies') {
        const state = loadVault();
        sendJson(res, await getLiveMihomoProxyGroups(state.settings?.mihomoApi || {}));
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/mihomo/select') {
        const body = await readJsonBody(req).catch(() => ({}));
        const state = loadVault();
        const r = await selectMihomoProxyNode(state.settings?.mihomoApi || {}, body?.group, body?.name);
        sendJson(res, r, r.ok ? 200 : 400);
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/mihomo/group-delay') {
        const body = await readJsonBody(req).catch(() => ({}));
        const state = loadVault();
        const r = await testMihomoGroupDelay(state.settings?.mihomoApi || {}, body?.group);
        sendJson(res, r, r.ok ? 200 : 400);
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/traffic-stats') {
        const state = loadVault();
        const start = url.searchParams.get('start') || '';
        const end = url.searchParams.get('end') || '';
        const airportId = url.searchParams.get('airportId') || 'all';
        sendJson(res, buildTrafficStatsResponse(state, start, end, airportId));
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/traffic-tracker/config') {
        const body = await readJsonBody(req).catch(() => ({}));
        const state = loadVault();
        if (!state.settings.trafficTracker) state.settings.trafficTracker = { enableLocalFallback: true };
        if (body.enableLocalFallback !== undefined) {
          state.settings.trafficTracker.enableLocalFallback = Boolean(body.enableLocalFallback);
        }
        saveVault(state);
        if (state.settings.trafficTracker.enableLocalFallback) {
          pollLocalMihomoTrafficForUnlimited().catch(() => {});
        } else {
          localTrafficState.connected = false;
          localTrafficState.connSeen.clear();
        }
        sendJson(res, { ok: true, trafficTracker: state.settings.trafficTracker });
        return;
      }

      // 🖥️ 独立窗口 / 🌐 默认浏览器 打开方式偏好与一键跨端打开（仅允许打开本机端口，防注入）
      if (req.method === 'GET' && url.pathname === '/api/ui/launch-mode') {
        const state = loadVault();
        const mode = state.settings?.uiLaunchMode === 'browser' ? 'browser' : 'window';
        sendJson(res, { ok: true, mode });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/ui/launch-mode') {
        const body = await readJsonBody(req).catch(() => ({}));
        const mode = body?.mode === 'browser' ? 'browser' : 'window';
        const state = loadVault();
        state.settings.uiLaunchMode = mode;
        saveVault(state);
        try { fs.writeFileSync(path.join(DATA_DIR, 'ui-launch-mode.txt'), mode, 'utf8'); } catch {}
        sendJson(res, { ok: true, mode });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/ui/open-browser') {
        const localUrl = `http://127.0.0.1:${PORT}`;
        try {
          if (process.platform === 'win32') {
            execFile('cmd.exe', ['/c', 'start', '', localUrl], { windowsHide: true, timeout: 5000 }, () => {});
          } else if (process.platform === 'darwin') {
            execFile('open', [localUrl], { timeout: 5000 }, () => {});
          } else {
            execFile('xdg-open', [localUrl], { timeout: 5000 }, () => {});
          }
          sendJson(res, { ok: true, url: localUrl });
        } catch (err) {
          sendJson(res, { ok: false, error: err.message }, 500);
        }
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/probe-nodes') {
        const state = loadVault();
        const report = await probeAllCachedNodes(state, pushLog);
        await rebuildMasterAggregation(state, pushLog);
        sendJson(res, { ok: true, report });
        return;
      }

      sendJson(res, { error: 'Not Found' }, 404);
    } catch (err) {
      sendJson(res, { ok: false, error: err.message }, 500);
    }
  });

  if(!isCloudMode)server.on('connect',runtimeGate.accept);
  server.on('close',()=>runtimeGate.stop());
  activeHttpServer = server;
  server.listen(PORT, bindHost, () => {
    startBackgroundWatchers();
    const effVer = hotfixManager.getEffectiveVersion();
    pushLog(`多机场账号保险箱与聚合管家 v${effVer} 已启动 (目录: ${__dirname})`);
    pushLog(`管理面板(仅本机): http://127.0.0.1:${PORT} | 统一订阅: http://127.0.0.1:${PORT}/sub`);
    // 检测是否刚刚完成了软件版本升级：自动用新版规则重编译订阅，并弹桌面通知提醒用户！
    try {
      const st = loadVault();
      const bootedEffVer = hotfixManager.getEffectiveVersion();
      if (st.airports.some(a => a.enabled) && st.lastAggregation?.totalNodes && st.lastAggregation?.routeHealthVersion !== 6
          && st.airports.filter(a => a.enabled).every(a => fs.existsSync(path.join(CACHE_DIR,a.id + '.yaml')))) {
        st.lastBootedVersion = bootedEffVer;
        rebuildMasterAggregation(st,pushLog).catch(() => pushLog('⚠ [分流] 启动时重建失败，请检查缓存'));
      } else if (st.lastBootedVersion && st.lastBootedVersion !== bootedEffVer) {
        const oldV = st.lastBootedVersion;
        st.lastBootedVersion = bootedEffVer;
        saveVault(st);
        pushLog(`✨ 已平滑升级至 v${bootedEffVer}（原 v${oldV}），正在自动用最新规则重编译订阅...`);
        rebuildMasterAggregation(st, pushLog).catch(() => {});
      } else if (!st.lastBootedVersion) {
        st.lastBootedVersion = bootedEffVer;
        saveVault(st);
      }
    } catch {}
  });
}

if (process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === __filename.toLowerCase()) {
  startServer();
}
