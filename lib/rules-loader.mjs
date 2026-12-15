import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const REPO_OR_APP_ROOT = path.resolve(__dirname, '..');

// AI 策略组健康探针：使用 Google 官方端点，防止连 Cloudflare 快但连 Google AI / Antigravity 慢的假快节点霸占 AI 首位
export const AI_GOOGLE_TEST_URL = 'https://www.gstatic.com/generate_204';

// 默认对 AI 隔离不可用的地区（香港、深港/沪港/广港、HK01、澳门、俄罗斯、白俄罗斯、中国大陆等锁区节点）
export const DEFAULT_AI_BLOCKED_REGEX_STR =
  '香港|港线|深港|沪港|广港|九龙|新界|澳门|🇭🇰|🇲🇴|\\bHK\\d*\\b|\\bHKG\\d*\\b|\\bMO\\d*\\b|Hong\\s*Kong|HongKong|Macau|Macao|俄罗斯|莫斯科|🇷🇺|\\bRU\\d*\\b|Russia|白俄罗斯|中国|回国|\\bCN\\d*\\b';

// 全面拦截机场混入节点列表的“剩余流量/每月流量/到期时间/发布页网址/价格广告/过滤提示”等假节点
export const INFO_NODE_REGEX =
  /剩余流量|每月流量|已用流量|总流量\s*[:：]|流量说明|流量永不重置|永不重置|套餐到期|过期时间|到期日期|有效期至|距离下次重置|流量重置|官网|网址|发布页|地址页|备用地址|导航页|https?:\/\/|www\.|\.[a-z]{2,4}\/(?:[^\s]*)?|\.(?:com|xyz|top|cn|org|net|vip|cc|icu|club|site|ink)\b|更新订阅|重置订阅|过滤掉\s*\d+\s*条|失联|防失联|群组|频道|Telegram|TG群|客服|工单|通知|公告|邀请|返利|优惠码|\d+\s*元\s*\d+\s*[GT]B?|长期有效|套餐已到期/i;

// 识别高倍率流量刺客节点（1.5x / 2x / 3倍 等），用于 AI 与日常默认避坑
export const HIGH_RATE_REGEX =
  /(?:(?:[*×✕✖⨯⨉]|(?<![A-Za-z0-9])x)\s*(?:1\.[5-9]\d*|[2-9]\d*(?:\.\d+)?|1\d+(?:\.\d+)?)(?![A-Za-z0-9.]))|(?:(?<![A-Za-z0-9.])(?:1\.[5-9]\d*|[2-9]\d*(?:\.\d+)?|1\d+(?:\.\d+)?)\s*(?:倍|[*×✕✖⨯⨉]|x(?![A-Za-z0-9])))/i;

// 识别 0.1~0.5 倍低价共享机房节点（AI 场景降权退居第 2 梯队，避免脏机房 IP 霸占 AI 首位）
export const LOW_RATE_DIRTY_AI_REGEX = /(?:0\.[0-5]\s*(?:倍|x)|低倍率|公益|免费|白嫖)/i;

// AI 记忆库实测出口国黑名单（揪出“挂 US/JP 名字、实际出口 HK/CN/RU”的假节点）
export const AI_MEMORY_BLOCKED_EXIT_COUNTRIES = new Set(['HK', 'MO', 'CN', 'RU', 'BY', 'KP', 'IR', 'SY', 'CU']);

// Google AI + Antigravity + Chrome Gemini + OAuth 统一同出口核心域名组（单一数据源，0 分裂）
export const GOOGLE_AI_SUITE_DOMAINS = [
  'gemini.google.com',
  'aistudio.google.com',
  'ai.google.dev',
  'makersuite.google.com',
  'antigravity.google',
  'antigravity-unleash.goog',
  'cloudcode-pa.googleapis.com',
  'daily-cloudcode-pa.googleapis.com',
  'daily-cloudcode-pa.sandbox.googleapis.com',
  'autopush-cloudcode-pa.googleapis.com',
  'autopush-cloudcode-pa.sandbox.googleapis.com',
  'oauth2.googleapis.com',
  'accounts.google.com',
  'generativelanguage.googleapis.com',
  'optimizationguide-pa.googleapis.com',
  'proactivebackend-pa.googleapis.com',
  'aisandbox-pa.googleapis.com',
  'lensfrontend-pa.googleapis.com',
  'assistant-s3-pa.googleapis.com',
  'peoplestack-pa.googleapis.com',
  'geller-pa.googleapis.com',
  'alkalimakersuite-pa.clients6.google.com',
  'robinfrontend-pa.clients6.google.com',
  'scone-pa.clients6.google.com',
  'waa-pa.clients6.google.com',
  'play.googleapis.com',
  'signaler-pa.clients6.google.com',
  'signaler-pa.googleapis.com',
  'aicode.googleapis.com',
  'jnn-pa.googleapis.com',
  'ogads-pa.clients6.google.com',
  'clientservices.googleapis.com',
  'bard.google.com',
];

const cachedRulePayloads = new Map();

/**
 * 从本地 rules/<filename> 读取 Clash classical payload 条目（如 "DOMAIN-SUFFIX,openai.com"）。
 * 若本地目录缺少该文件则安全回退到 fallbackList，保证离线与旧目录 100% 兼容。
 */
export function loadLocalRulePayload(filename, fallbackList = []) {
  if (cachedRulePayloads.has(filename)) return cachedRulePayloads.get(filename);
  const candidates = [
    path.join(REPO_OR_APP_ROOT, 'rules', filename),
    path.join(REPO_OR_APP_ROOT, '..', 'rules', filename),
  ];
  for (const p of candidates) {
    try {
      if (!fs.existsSync(p)) continue;
      const entries = fs
        .readFileSync(p, 'utf8')
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.startsWith('- '))
        .map((line) => line.slice(2).trim())
        .filter((line) => /^(DOMAIN|DOMAIN-SUFFIX|DOMAIN-KEYWORD|IP-CIDR|IP-CIDR6),/i.test(line));
      if (entries.length > 0) {
        cachedRulePayloads.set(filename, entries);
        return entries;
      }
    } catch {}
  }
  return fallbackList;
}
