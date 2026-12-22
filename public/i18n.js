/* AirportManager Zero-Dependency 7-Language i18n Engine (zh-CN, zh-TW, en, ja, ko, ru, es) */
(function () {
  const LANGS = [
    { code: 'zh-CN', label: '简体中文', short: '简中' },
    { code: 'zh-TW', label: '繁體中文', short: '繁中' },
    { code: 'en', label: 'English', short: 'EN' },
    { code: 'ja', label: '日本語', short: '日本語' },
    { code: 'ko', label: '한국어', short: '한국어' },
    { code: 'ru', label: 'Русский', short: 'RU' },
    { code: 'es', label: 'Español', short: 'ES' },
  ];
  const VALID_CODES = new Set(LANGS.map((l) => l.code));
  const STORAGE_KEY = 'am_ui_lang';

  // [zh-CN]: [zh-TW, en, ja, ko, ru, es]
  const DICT = {
    // 左侧导航 & 顶栏
    '仪表盘': ['儀表板', 'Dashboard', 'ダッシュボード', '대시보드', 'Панель', 'Panel'],
    '机场池': ['機場池', 'Subscriptions', '購読プール', '구독 풀', 'Подписки', 'Suscripciones'],
    '智能分流': ['智慧分流', 'Routing', 'ルーティング', '라우팅', 'Маршруты', 'Rutas'],
    '解锁体检': ['解鎖體檢', 'Unlock & IP', 'ロック解除', '언락 진단', 'Разблок.', 'Desbloqueo'],
    '全球地球': ['全球地球', '3D Globe', '3D地球儀', '3D 지구', '3D Глобус', 'Globo 3D'],
    '设置': ['設定', 'Settings', '設定', '설정', 'Настройки', 'Ajustes'],
    '简洁模式': ['簡潔模式', 'Simple', 'シンプル', '간편 모드', 'Простой', 'Simple'],
    '专业模式': ['專業模式', 'Pro Mode', 'プロモード', '전문가', 'Профи', 'Pro'],
    '点切专业': ['點切專業', 'To Pro', 'プロへ', '전문가로', 'В Профи', 'A Pro'],
    '点切简洁': ['點切簡潔', 'To Simple', 'シンプルへ', '간편으로', 'В Простой', 'A Simple'],
    '外观': ['外觀', 'Theme', '外観', '테마', 'Тема', 'Tema'],
    '新版本': ['新版本', 'Update', '更新', '업데이트', 'Обнова', 'Actualizar'],
    '暗夜': ['暗夜', 'Dark', 'ダーク', '다크', 'Тёмная', 'Oscuro'],
    '浅色': ['淺色', 'Light', 'ライト', '라이트', 'Светлая', 'Claro'],
    '网页': ['網頁', 'Web', 'Web', '웹', 'Веб', 'Web'],
    '同步聚合': ['同步聚合', 'Sync All', '一括同期', '전체 동기화', 'Синхр.', 'Sincronizar'],
    '新增': ['新增', 'Add', '追加', '추가', 'Добавить', 'Añadir'],
    '同步生效': ['同步生效', 'Sync Now', '同期適用', '동기화', 'Применить', 'Aplicar'],
    'IPv6 正常': ['IPv6 正常', 'IPv6 OK', 'IPv6 正常', 'IPv6 정상', 'IPv6 ОК', 'IPv6 OK'],
    '检测内核中...': ['偵測核心中...', 'Checking core...', 'コア確認中...', '코어 확인 중...', 'Проверка ядра...', 'Comprobando...'],

    // 仪表盘 6 卡片
    '地球 · 实时流量': ['地球 · 即時流量', 'Globe & Traffic', '地球・通信量', '지구 · 실시간 트래픽', 'Глобус и трафик', 'Globo y Tráfico'],
    '昼夜': ['晝夜', 'Day/Night', '昼夜', '주야', 'День/Ночь', 'Día/Noche'],
    '大屏': ['大屏', 'Expand', '拡大', '전체화면', 'Экран', 'Ampliar'],
    '上传': ['上傳', 'Up', '上り', '업로드', 'Отдача', 'Subida'],
    '下载': ['下載', 'Down', '下り', '다운로드', 'Загрузка', 'Bajada'],
    '今日流量': ['今日流量', 'Today', '本日通信量', '오늘 트래픽', 'Сегодня', 'Hoy'],
    '出站模式': ['出站模式', 'Outbound Mode', '送信モード', '아웃바운드', 'Режим выхода', 'Modo Salida'],
    '规则 ›': ['規則 ›', 'Rules ›', 'ルール ›', '규칙 ›', 'Правила ›', 'Reglas ›'],
    '极省流模式': ['極省流模式', 'Data Saver', 'データ節約', '데이터 절약', 'Экономия', 'Ahorro'],
    'BT / 迅雷防烧流': ['BT / 迅雷防燒流', 'Bypass P2P / BT', 'P2P/BT 直接接続', 'P2P/BT 우회', 'Обход P2P/BT', 'Directo P2P/BT'],
    'Telegram 秒连': ['Telegram 秒連', 'Telegram Fast', 'Telegram 高速化', 'Telegram 가속', 'Ускорение TG', 'Telegram Rápido'],
    '广告净网': ['廣告淨網', 'AdBlock', '広告ブロック', '광고 차단', 'Антиреклама', 'Bloq. Anuncios'],
    '选规则源 ›': ['選規則源 ›', 'Sources ›', 'ソース ›', '규칙 ›', 'Источники ›', 'Fuentes ›'],
    '订阅池 · 在线地区': ['訂閱池 · 線上地區', 'Pools & Regions', '購読・地域', '구독 · 지역', 'Пулы и регионы', 'Pools y Regiones'],
    '一键同步聚合': ['一鍵同步聚合', 'Sync & Build', '一括同期', '동기화', 'Синхр.', 'Sincronizar'],
    '管理 ›': ['管理 ›', 'Manage ›', '管理 ›', '관리 ›', 'Управл. ›', 'Gestionar ›'],
    '主力与备用机场': ['主力與備用機場', 'Primary & Backup', 'メイン・予備', '메인 및 예비', 'Основные и резерв', 'Principal y Respaldo'],
    '节点地区': ['節點地區', 'Regions', '地域', '지역', 'Регионы', 'Regiones'],
    '实测数据 ›': ['實測數據 ›', 'Details ›', '詳細 ›', '상세 ›', 'Детали ›', 'Detalles ›'],
    'AI & 流媒体解锁': ['AI & 串流解鎖', 'AI & Streaming', 'AI・動画解除', 'AI · 스트리밍', 'AI и Стриминг', 'AI y Streaming'],
    '解锁实测': ['解鎖實測', 'Run Test', 'テスト実行', '테스트', 'Тест', 'Probar'],
    'AI 服务': ['AI 服務', 'AI Services', 'AIサービス', 'AI 서비스', 'AI сервисы', 'Servicios AI'],
    '隔离港澳': ['隔離港澳', 'Clean Pool', '安全プール', '클린 풀', 'Чистый пул', 'Pool Limpio'],
    '流媒体': ['串流媒體', 'Streaming', '動画配信', '스트리밍', 'Стриминг', 'Streaming'],
    '自动分区': ['自動分區', 'Auto Region', '自動地域', '자동 지역', 'Авторегион', 'Auto Región'],
    '一键实测 163 项解锁': ['一鍵實測 163 項解鎖', 'Test All 163 Services', '163項目を一括テスト', '163개 항목 일괄 테스트', 'Тест 163 сервисов', 'Probar 163 servicios'],
    '聚合订阅': ['聚合訂閱', 'Unified Sub', '統合サブスク', '통합 구독', 'Единая подписка', 'Suscripción'],
    '永久免改': ['永久免改', 'Permanent URL', '固定URL', '고정 주소', 'Постоянный URL', 'URL Fija'],
    '复制': ['複製', 'Copy', 'コピー', '복사', 'Копир.', 'Copiar'],
    '一键导入 Clash 系': ['一鍵匯入 Clash 系', 'Import to Clash', 'Clashへ取込', 'Clash 가져오기', 'Импорт Clash', 'Importar Clash'],
    '更多客户端 ▾': ['更多用戶端 ▾', 'More Clients ▾', '他クライアント ▾', '기타 앱 ▾', 'Другие ▾', 'Más Apps ▾'],
    '网页换线 & 工具': ['網頁換線 & 工具', 'Site Fix & Tools', '接続修復・ツール', '사이트 복구 · 도구', 'Фикс сайтов', 'Herramientas'],
    '换线记录': ['換線紀錄', 'History', '履歴', '기록', 'История', 'Historial'],
    '检查更新': ['檢查更新', 'Updates', '更新確認', '업데이트', 'Обновления', 'Actualizar'],
    '换线': ['換線', 'Auto Fix', '自動修復', '자동 복구', 'Исправить', 'Reparar'],
    '分流追踪': ['分流追蹤', 'Route Trace', '経路追跡', '경로 추적', 'Трассировка', 'Rastrear'],
    '降延迟': ['降延遲', 'Speed Boost', '低遅延化', '지연 개선', 'Ускорить', 'Acelerar'],
    '保底预警': ['保底預警', 'Alerts', 'アラート', '알림', 'Оповещения', 'Alertas'],
    '新手引导': ['新手引導', 'Tour Guide', 'ガイド', '가이드', 'Гид', 'Guía'],
    '使用说明': ['使用說明', 'Docs', '説明書', '사용법', 'Справка', 'Manual'],
    '恢复稳态': ['恢復穩態', 'Reset Safe', '安定初期化', '초기화', 'Сброс', 'Restaurar'],

    // 智能分流 & 指哪走哪
    '策略组与节点': ['策略組與節點', 'Proxy Groups', 'プロキシグループ', '프록시 그룹', 'Группы прокси', 'Grupos Proxy'],
    '测速': ['測速', 'Test Delay', '遅延測定', '속도 측정', 'Пинг', 'Ping'],
    '刷新': ['重新整理', 'Refresh', '更新', '새로고침', 'Обновить', 'Recargar'],
    '主力与规则': ['主力與規則', 'Primary & Rules', 'メイン・ルール', '메인 및 규칙', 'Основные правила', 'Principal y Reglas'],
    '下载策略': ['下載策略', 'Downloads', 'ダウンロード', '다운로드', 'Загрузки', 'Descargas'],
    '进程分流': ['程序分流', 'App Rules', 'アプリ別', '앱별 라우팅', 'По процессам', 'Por Apps'],
    '分流策略': ['分流策略', 'Routing Policies', 'ルーティング設定', '라우팅 정책', 'Политики маршрутов', 'Políticas de Ruta'],
    '自动保存': ['自動儲存', 'Auto-saved', '自動保存', '자동 저장', 'Автосохранение', 'Autoguardado'],
    '重编': ['重編', 'Rebuild', '再生成', '재빌드', 'Пересобрать', 'Reconstruir'],
    '主力与出口指定': ['主力與出口指定', 'Primary & Direct Pinning', 'メイン・出口指定', '메인 및 출구 지정', 'Основные и закрепление', 'Principal y Fijación'],
    '通用主力': ['通用主力', 'General Primary', '汎用メイン', '일반 메인', 'Основной выход', 'Principal General'],
    'AI 也走此主力': ['AI 也走此主力', 'Also route AI here', 'AIもここを使う', 'AI도 여기로', 'AI через основной', 'Usar también para AI'],
    'AI 专属出口': ['AI 專屬出口', 'Dedicated AI Exit', 'AI専用出口', 'AI 전용 출구', 'Выход для AI', 'Salida Exclusiva AI'],
    '视频流媒体': ['影音串流', 'Video Streaming', '動画ストリーミング', '동영상 스트리밍', 'Видео стриминг', 'Streaming Video'],
    '美区 / TikTok': ['美區 / TikTok', 'US Media / TikTok', '米国動画 / TikTok', '미국 / TikTok', 'США / TikTok', 'EE.UU. / TikTok'],
    '默认兜底': ['預設兜底', 'Fallback (MATCH)', 'デフォルト出口', '기본 폴백', 'По умолчанию', 'Por Defecto'],
    '单独指定': ['單獨指定', 'Pin Site / App', '個別指定', '개별 지정', 'Закрепить сайт/ПО', 'Fijar Sitio/App'],
    '+ 锁定': ['+ 鎖定', '+ Pin', '+ 固定', '+ 고정', '+ Закрепить', '+ Fijar'],
    '网站': ['網站', 'Domain', 'サイト', '도메인', 'Сайт', 'Dominio'],
    '软件': ['軟體', 'App', 'アプリ', '앱', 'ПО', 'App'],
    '地区顺延': ['地區順延', 'Region Priority', '地域優先順', '지역 우선순위', 'Приоритет регионов', 'Prioridad Regional'],
    'AI优先': ['AI優先', 'AI First', 'AI優先', 'AI 우선', 'AI приоритет', 'Prioridad AI'],
    '亚太低延迟': ['亞太低延遲', 'APAC Gaming', 'アジア低遅延', '아시아 저지연', 'Азия (игровой)', 'Asia Baja Latencia'],
    '网站打不开换线': ['網站打不開換線', 'Unreachable Site Auto-Fix', '接続不可サイト修復', '접속 불가 사이트 복구', 'Автофикс сайтов', 'Reparación de Sitios'],
    '隐藏域名': ['隱藏網域', 'Mask', '非表示', '숨기기', 'Скрыть', 'Ocultar'],
    '测通换线': ['測通換線', 'Auto Fix', '自動修復', '자동 복구', 'Автофикс', 'Auto Reparar'],
    '诊断': ['診斷', 'Probe', '診断', '진단', 'Тест', 'Probar'],
    '记住': ['記住', 'Save', '保存', '저장', 'Сохранить', 'Guardar'],
    '稳态与断线切换': ['穩態與斷線切換', 'Stability & Failover', '安定性・自動切替', '안정성 및 전환', 'Стабильность', 'Estabilidad'],
    '线路筛选与视图': ['線路篩選與檢視', 'ISP Filter & View', '回線フィルタ', '회선 필터', 'Фильтр линий', 'Filtro de Líneas'],
    '下载专用通道': ['下載專用通道', 'Download Routing', 'ダウンロード専用', '다운로드 전용', 'Канал загрузок', 'Ruta de Descargas'],
    '应用进程分流': ['應用程式分流', 'Process Routing', 'アプリプロセス別', '프로세스 라우팅', 'По процессам', 'Rutas por Proceso'],

    // 广告拦截抽屉
    '广告拦截与规则源': ['廣告攔截與規則源', 'AdBlock & Rule Sources', '広告ブロック・ルール', '광고 차단 및 규칙', 'Антиреклама и правила', 'Bloqueo y Reglas'],
    '同步规则': ['同步規則', 'Sync Rules', 'ルール同期', '규칙 동기화', 'Синхр.', 'Sincronizar'],
    '过滤假节点': ['過濾假節點', 'Filter Info/Ad Nodes', '偽ノード除外', '가짜 노드 필터', 'Фильтр инфо-узлов', 'Filtrar Nodos Falsos'],
    '全局锁区': ['全域鎖區', 'Global Region', '全体地域固定', '전체 지역 고정', 'Глоб. регион', 'Región Global'],
    '避开高倍率节点': ['避開高倍率節點', 'Skip High-Multiplier Nodes', '高倍率ノード除外', '고배율 노드 제외', 'Без дорогих узлов', 'Evitar Alto Costo'],
    '代理层去广告 (REJECT)': ['代理層去廣告 (REJECT)', 'Proxy AdBlock (REJECT)', 'プロキシ広告ブロック', '프록시 광고 차단', 'Блок рекламы (REJECT)', 'Bloqueo Proxy (REJECT)'],
    '来源 ↗': ['來源 ↗', 'Source ↗', 'ソース ↗', '출처 ↗', 'Источник ↗', 'Fuente ↗'],
    '纯 3 轨极简模式': ['純 3 軌極簡模式', 'Minimal 3-Track Mode', '3トラック最小構成', '3트랙 미니멀 모드', '3-трековый режим', 'Modo 3 Pistas'],
    '启用 .mrs 二进制规则集': ['啟用 .mrs 二進位規則集', 'Enable .mrs Binary Rules', '.mrs バイナリ規則', '.mrs 바이너리 규칙', 'Бинарные .mrs правила', 'Reglas Binarias .mrs'],
    'BT / 迅雷 / 内网穿透直连防烧流': ['BT / 迅雷 / 內網穿透直連防燒流', 'Direct P2P / BT / Tailscale', 'P2P/BT/Tailscale 直結', 'P2P/BT/내부망 직결', 'Прямой P2P/BT/Tailscale', 'Directo P2P/BT/LAN'],
    'Telegram 官方全段 IP 秒连': ['Telegram 官方全段 IP 秒連', 'Telegram Official CIDR Fast', 'Telegram CIDR 高速接続', 'Telegram 공식 CIDR', 'Telegram CIDR ускорение', 'Telegram CIDR Rápido'],
    'GFWList 黑名单极省流模式': ['GFWList 黑名單極省流模式', 'GFWList Data-Saver Mode', 'GFWList 節約モード', 'GFWList 절약 모드', 'Режим GFWList', 'Modo Ahorro GFWList'],
    '每日增强 GeoIP / GeoSite 库': ['每日增強 GeoIP / GeoSite 庫', 'Enhanced GeoIP / GeoSite', '高精度 GeoIP/GeoSite', '향상된 GeoIP/GeoSite', 'Улучшенный GeoIP', 'GeoIP/GeoSite Mejorado'],
    'PayPal 金融防风控': ['PayPal 金融防風控', 'PayPal Anti-Fraud', 'PayPal 保護', 'PayPal 보안', 'Защита PayPal', 'Protección PayPal'],
    '游戏平台全集': ['遊戲平台全集', 'Gaming Platforms', 'ゲームプラットフォーム', '게임 플랫폼', 'Игровые платформы', 'Plataformas de Juego'],
    '巴哈姆特 / 动画疯': ['巴哈姆特 / 動畫瘋', 'Bahamut / Ani-Gamer', 'バハムート (台湾)', '바하무트 (대만)', 'Bahamut (TW)', 'Bahamut (TW)'],
    'Microsoft 精准加速': ['Microsoft 精準加速', 'Microsoft Fast-Path', 'Microsoft 高速化', 'Microsoft 가속', 'Ускорение Microsoft', 'Acelerar Microsoft'],

    // 解锁体检 & 纯净度分级
    'IP 纯净度分级': ['IP 純淨度分級', 'IP Purity Tiering', 'IP純度ティア分流', 'IP 순수도 등급 분배', 'Чистота IP (T1/T2/T3)', 'Pureza IP (T1/T2/T3)'],
    '启用分级': ['啟用分級', 'Enable Tiers', '分級を有効化', '등급 활성화', 'Включить', 'Activar'],
    '全池扫描': ['全池掃描', 'Scan All', '全ノード計測', '전체 스캔', 'Сканировать', 'Escanear'],
    '业务分级与指定节点': ['業務分級與指定節點', 'Service Tier & Pinning', '用途別・ノード指定', '서비스 등급 및 고정', 'Правила и фиксация', 'Reglas y Fijación'],
    '保存生效': ['儲存生效', 'Save & Apply', '保存して適用', '저장 및 적용', 'Сохранить', 'Guardar'],
    '节点纯净度榜': ['節點純淨度榜', 'Node Purity Ranking', 'ノード純度ランキング', '노드 순수도 순위', 'Рейтинг чистоты', 'Ranking de Pureza'],
    '机场总览': ['機場總覽', 'Provider Summary', 'プロバイダー別', '공급자 요약', 'Сводка провайдеров', 'Resumen Proveedores'],
    '全部': ['全部', 'All', 'すべて', '전체', 'Все', 'Todos'],
    'T1极净': ['T1極淨', 'T1 Clean', 'T1極浄', 'T1 최상', 'T1 Чист.', 'T1 Puro'],
    'T2洁净': ['T2潔淨', 'T2 Good', 'T2良好', 'T2 양호', 'T2 Хор.', 'T2 Limpio'],
    'T3高速': ['T3高速', 'T3 Fast', 'T3高速', 'T3 고속', 'T3 Быстр.', 'T3 Rápido'],
    '直连': ['直連', 'Direct', '直結', '직접', 'Прямо', 'Directo'],
    '指定节点': ['指定節點', 'Pin Node', 'ノード指定', '노드 지정', 'Узел', 'Fijar'],
    'AI 与编程': ['AI 與程式開發', 'AI & Coding', 'AI・開発', 'AI 및 코딩', 'AI и код', 'AI y Código'],
    '支付与银行': ['支付與銀行', 'Payments & Banking', '決済・銀行', '결제 및 은행', 'Оплата и банки', 'Pagos y Bancos'],
    '跨境电商': ['跨境電商', 'E-Commerce', 'EC・広告管理', '이커머스', 'Эл. коммерция', 'E-Commerce'],
    '账号与交易所': ['帳號與交易所', 'Accounts & Crypto', 'アカウント・取引所', '계정 및 거래소', 'Аккаунты и крипто', 'Cuentas y Cripto'],
    'AI 洁净池': ['AI 潔淨池', 'Clean AI Pool', 'AIクリーンプール', 'AI 클린 풀', 'Чистый пул AI', 'Pool Limpio AI'],
    '家宽分流': ['家寬分流', 'Residential', '住宅IP設定', '가정용 IP', 'Резид. IP', 'Residencial'],
    '测出口': ['測出口', 'Check Exit', '出口確認', '출구 확인', 'Проверить', 'Verificar'],
    '隔离锁区': ['隔離鎖區', 'Block Restricted Regions', '制限地域を除外', '제한 지역 차단', 'Блок запрет. стран', 'Bloquear Regiones'],
    '专属机场': ['專屬機場', 'Dedicated AI Providers', 'AI専用プロバイダー', 'AI 전용 구독', 'Провайдеры для AI', 'Proveedores AI'],
    '洁净度雷达': ['潔淨度雷達', 'AI Clean Radar', 'AI純度レーダー', 'AI 순수도 레이더', 'Радар чистоты AI', 'Radar Pureza AI'],
    '联合评估': ['聯合評估', 'Evaluate', '評価実行', '평가 실행', 'Оценить', 'Evaluar'],
    '采纳推荐': ['採納推薦', 'Apply Best', '推奨を適用', '추천 적용', 'Применить', 'Aplicar'],
    '当前已是最优': ['目前已是最優', 'Already Optimal', '最適設定済み', '최적 상태', 'Уже оптимально', 'Ya Óptimo'],

    // 机场池 & 定位标签
    '机场保险箱': ['機場保險箱', 'Encrypted Subscription Vault', '暗号化サブスク金庫', '암호화 구독 금고', 'Хранилище подписок', 'Bóveda Cifrada'],
    '完整新增': ['完整新增', 'Full Add', '詳細追加', '상세 추가', 'Полное доб.', 'Añadir Completo'],
    '快速添加': ['快速新增', 'Quick Add', 'クイック追加', '빠른 추가', 'Быстро доб.', 'Añadir Rápido'],
    '添加': ['新增', 'Add', '追加', '추가', 'Добавить', 'Añadir'],
    '家庭宽带': ['家庭寬頻', 'Residential', '住宅IP', '가정용 IP', 'Резидент.', 'Residencial'],
    '无限流量': ['無限流量', 'Unlimited', '無制限', '무제한', 'Безлимит', 'Ilimitado'],
    'AI洁净': ['AI潔淨', 'AI Clean', 'AI専用', 'AI 클린', 'AI Чистый', 'AI Limpio'],
    '月付主力': ['月付主力', 'Monthly', '月額メイン', '월정액 메인', 'Ежемесячный', 'Mensual'],
    '便宜大碗': ['便宜大碗', 'Bulk / Cheap', '大容量', '대용량', 'Большой трафик', 'Alto Volumen'],
    '备用0消耗': ['備用0消耗', 'Backup Only', '予備専用', '예비 전용', 'Резерв', 'Respaldo'],
    '贵价省流': ['貴價省流', 'Save Quota', '節約保護', '절약 보호', 'Беречь трафик', 'Ahorrar Cuota'],
    '贵价省流中': ['貴價省流中', 'Quota Protected', '節約保護中', '절약 보호 중', 'Трафик защищён', 'Cuota Protegida'],

    // 设置页
    '启动打开方式': ['啟動開啟方式', 'Launch Mode', '起動モード', '실행 방식', 'Режим запуска', 'Modo de Inicio'],
    '独立窗口': ['獨立視窗', 'Desktop App', '専用ウィンドウ', '독립 창', 'Окно приложения', 'Ventana App'],
    '浏览器': ['瀏覽器', 'Browser', 'ブラウザ', '브라우저', 'Браузер', 'Navegador'],
    '浏览器打开': ['瀏覽器開啟', 'Open in Browser', 'ブラウザで開く', '브라우저 열기', 'В браузере', 'Abrir en Web'],
    '备份与守护': ['備份與守護', 'Backup & Guard', 'バックアップ・常駐', '백업 및 가드', 'Бэкап и защита', 'Respaldo y Guardia'],
    '完整备份': ['完整備份', 'Full Backup', '完全バックアップ', '전체 백업', 'Полный бэкап', 'Respaldo Total'],
    '脱敏导出': ['脫敏匯出', 'Sanitized', '匿名出力', '익명 내보내기', 'Без секретов', 'Sin Secretos'],
    '导入恢复': ['匯入還原', 'Restore', '復元', '복원', 'Восстановить', 'Restaurar'],
    '测试通知': ['測試通知', 'Test Alert', '通知テスト', '알림 테스트', 'Тест увед.', 'Probar Aviso'],
    '桌面图标': ['桌面圖示', 'Shortcut', 'ショートカット', '바로가기', 'Ярлык', 'Acceso Directo'],
    '开机自启': ['開機自啟', 'Auto-Start', '自動起動', '자동 실행', 'Автозапуск', 'Inicio Auto'],
    '保存设置': ['儲存設定', 'Save Settings', '設定を保存', '설정 저장', 'Сохранить', 'Guardar'],

    // 引导气泡按钮 & 网页版常用
    '跳过': ['略過', 'Skip', 'スキップ', '건너뛰기', 'Пропустить', 'Omitir'],
    '上一步': ['上一步', 'Back', '戻る', '이전', 'Назад', 'Atrás'],
    '下一步 ->': ['下一步 ->', 'Next ->', '次へ ->', '다음 ->', 'Далее ->', 'Siguiente ->'],
    '完成，开始使用': ['完成，開始使用', 'Done, Get Started', '完了して開始', '완료, 시작하기', 'Готово, начать', 'Listo, Empezar'],
    '页内导航': ['頁內導航', 'On Page', '目次', '빠른 이동', 'Навигация', 'Secciones'],
    '纯浏览器本地运算 · 零上传': ['純瀏覽器本地運算 · 零上傳', '100% Local in Browser · Zero Upload', 'ブラウザ完結・送信ゼロ', '브라우저 로컬 처리 · 업로드 없음', 'Локально в браузере', '100% Local en Navegador'],
    '玻璃': ['玻璃', 'Glass', 'ガラス', '유리', 'Стекло', 'Cristal'],

    // 外观抽屉
    '外观与液态玻璃': ['外觀與液態玻璃', 'Appearance & Glass', '外観・ガラス', '외관 및 유리', 'Внешний вид', 'Apariencia'],
    '收起': ['收起', 'Close', '閉じる', '닫기', 'Свернуть', 'Cerrar'],
    '主题色': ['主題色', 'Accent Color', 'テーマカラー', '테마 색상', 'Цвет акцента', 'Color de Tema'],
    '纯黑': ['純黑', 'AMOLED', '純黒', 'AMOLED', 'AMOLED', 'AMOLED'],
    '选项卡动画': ['分頁動畫', 'Tab Animation', 'タブアニメ', '탭 애니메이션', 'Анимация вкладок', 'Animación'],
    '滑动': ['滑動', 'Slide', 'スライド', '슬라이드', 'Сдвиг', 'Deslizar'],
    '淡入': ['淡入', 'Fade', 'フェード', '페이드', 'Затухание', 'Desvanecer'],
    '液态玻璃': ['液態玻璃', 'Liquid Glass', 'リキッドガラス', '리퀴드 글래스', 'Стекло', 'Cristal Líquido'],
    '无': ['無', 'Off', 'なし', '없음', 'Нет', 'No'],
    '标准': ['標準', 'Standard', '標準', '표준', 'Стандарт', 'Estándar'],
    '极致': ['極致', 'Ultra', '極上', '최대', 'Ультра', 'Ultra'],
    '小航立绘': ['小航立繪', 'Mascot Art', 'マスコット', '마스코트', 'Маскот', 'Mascota'],
    '关闭': ['關閉', 'Off', 'オフ', '끄기', 'Выкл', 'No'],
    '柔和': ['柔和', 'Soft', 'ソフト', '부드럽게', 'Мягко', 'Suave'],
    '清晰': ['清晰', 'Vivid', 'くっきり', '선명하게', 'Чётко', 'Nítido'],
    '侧边栏': ['側邊欄', 'Sidebar', 'サイドバー', '사이드바', 'Боковая панель', 'Barra Lateral'],
    '背景模糊': ['背景模糊', 'Blur Effect', 'ぼかし効果', '배경 흐림', 'Размытие', 'Desenfoque'],
    '字号': ['字號', 'Font Size', '文字サイズ', '글꼴 크기', 'Размер шрифта', 'Tamaño'],
    '紧凑': ['緊湊', 'Compact', 'コンパクト', '좁게', 'Компактно', 'Compacto'],
    '舒适': ['舒適', 'Comfort', '標準', '보통', 'Комфорт', 'Cómodo'],
    '大字': ['大字', 'Large', '大', '크게', 'Крупный', 'Grande'],
    '超大': ['超大', 'XL', '特大', '매우 크게', 'Огромный', 'Muy Grande'],
    '字体': ['字體', 'Font Family', 'フォント', '글꼴', 'Шрифт', 'Fuente'],

    // 3D 地球与流量驾驶舱
    '实时昼夜': ['即時晝夜', 'Day/Night', 'リアルタイム', '실시간 주야', 'День/Ночь', 'Día/Noche'],
    '卫星': ['衛星', 'Satellite', '衛星', '위성', 'Спутник', 'Satélite'],
    '夜光': ['夜光', 'Night', '夜景', '야간', 'Ночь', 'Noche'],
    '自转': ['自轉', 'Spin', '回転', '회전', 'Вращение', 'Girar'],
    '回正': ['回正', 'Reset', '正面', '초기화', 'Сброс', 'Centrar'],
    '全屏': ['全螢幕', 'Fullscreen', '全画面', '전체화면', 'Полный экран', 'Pantalla'],
    '全球': ['全球', 'Global', '全世界', '글로벌', 'Мир', 'Global'],
    '美国': ['美國', 'US', '米国', '미국', 'США', 'EE.UU.'],
    '日本': ['日本', 'JP', '日本', '일본', 'Япония', 'Japón'],
    '新加坡': ['新加坡', 'SG', 'シンガポール', '싱가포르', 'Сингапур', 'Singapur'],
    '香港': ['香港', 'HK', '香港', '홍콩', 'Гонконг', 'Hong Kong'],
    '台湾': ['台灣', 'TW', '台湾', '대만', 'Тайвань', 'Taiwán'],
    '韩国': ['韓國', 'KR', '韓国', '한국', 'Корея', 'Corea'],
    '英国': ['英國', 'UK', '英国', '영국', 'Британия', 'Reino Unido'],
    '德国': ['德國', 'DE', 'ドイツ', '독일', 'Германия', 'Alemania'],
    '欧洲': ['歐洲', 'EU', '欧州', '유럽', 'Европа', 'Europa'],
    'AI 专线': ['AI 專線', 'AI Route', 'AI専用線', 'AI 전용', 'AI линия', 'Ruta AI'],
    '实时航线': ['即時航線', 'Live Flows', 'リアルタイム通信', '실시간 연결', 'Живые потоки', 'Flujos en Vivo'],
    '地区排行': ['地區排行', 'Top Regions', '地域ランク', '지역 순위', 'Топ регионов', 'Top Regiones'],
    '流量统计驾驶舱': ['流量統計駕駛艙', 'Traffic Cockpit', '通信量ダッシュボード', '트래픽 대시보드', 'Панель трафика', 'Panel de Tráfico'],
    '今日': ['今日', 'Today', '今日', '오늘', 'Сегодня', 'Hoy'],
    '近 7 天': ['近 7 天', '7 Days', '7日間', '최근 7일', '7 дней', '7 Días'],
    '近 30 天': ['近 30 天', '30 Days', '30日間', '최근 30일', '30 дней', '30 Días'],
    '全部机场': ['全部機場', 'All Providers', '全プロバイダー', '전체 구독', 'Все провайдеры', 'Todos'],
    '脱敏': ['脫敏', 'Mask', '伏せ字', '마스킹', 'Скрыть', 'Ocultar'],

    // 分流选项 / 下拉 / 弹窗 / 设置表单
    '自动 · 洁净池/家宽': ['自動 · 潔淨池/家寬', 'Auto · Clean/Residential', '自動・クリーン/住宅', '자동 · 클린/가정용', 'Авто · Чистый пул', 'Auto · Limpio'],
    '跟随通用主力': ['跟隨通用主力', 'Follow Primary', 'メインに従う', '메인 따르기', 'Как основной', 'Seguir Principal'],
    '优先下载节点': ['優先下載節點', 'Prefer Download', 'DL優先', '다운로드 우선', 'Приоритет загрузок', 'Prioridad Descargas'],
    '日常极速优选': ['日常極速優選', 'Daily Fast Auto', '日常高速', '일상 고속', 'Быстрый пул', 'Diario Rápido'],
    '默认直连': ['預設直連', 'Direct (DIRECT)', '直接接続', '직접 연결', 'Прямое (DIRECT)', 'Directo'],
    '粘性(荐)': ['黏性(薦)', 'Sticky (Rec)', '固定(推奨)', '고정(추천)', 'Липкий (рек.)', 'Fijo (Rec)'],
    '均衡': ['均衡', 'Balanced', 'バランス', '균형', 'Баланс', 'Equilibrado'],
    '竞速': ['競速', 'Fastest', '最速優先', '최속', 'Быстрый', 'Más Rápido'],
    '同地区': ['同地區', 'Same Region', '同地域', '같은 지역', 'Тот же регион', 'Misma Región'],
    '同机场': ['同機場', 'Same Provider', '同プロバイダー', '같은 구독', 'Тот же провайдер', 'Mismo Proveedor'],
    '全池最优': ['全池最優', 'Global Best', '全体最良', '전체 최적', 'Лучший в пуле', 'Mejor Global'],
    '三网': ['三網', 'Tri-ISP', '全キャリア', '3사 공용', 'Все ISP', 'Tri-ISP'],
    '电信': ['電信', 'CT', '中国電信', '차이나텔레콤', 'CT', 'CT'],
    '联通': ['聯通', 'CU', '中国聯通', '차이나유니콤', 'CU', 'CU'],
    '移动': ['移動', 'CM', '中国移動', '차이나모바일', 'CM', 'CM'],
    '极简地区': ['極簡地區', 'Compact Regions', '地域別表示', '지역별 요약', 'По регионам', 'Por Regiones'],
    '全部节点': ['全部節點', 'All Nodes', '全ノード', '전체 노드', 'Все узлы', 'Todos los Nodos'],
    '测速踢死节点': ['測速踢死節點', 'Probe & Prune Dead', '死活確認・除外', '죽은 노드 제거', 'Удалить мёртвые', 'Limpiar Caídos'],
    '自动剔除死节点': ['自動剔除死節點', 'Auto-prune dead nodes', '無効ノードを自動除外', '죽은 노드 자동 제거', 'Автоудаление мёртвых', 'Auto-limpiar caídos'],
    '自动智能分流（推荐）': ['自動智慧分流（推薦）', 'Auto Smart Routing (Rec)', '自動スマート分流（推奨）', '자동 스마트 라우팅(추천)', 'Авто-маршрутизация (рек.)', 'Ruta Inteligente (Rec)'],
    '锁定美国': ['鎖定美國', 'Lock to US', '米国に固定', '미국 고정', 'Только США', 'Fijar EE.UU.'],
    '锁定日本': ['鎖定日本', 'Lock to JP', '日本に固定', '일본 고정', 'Только Япония', 'Fijar Japón'],
    '锁定新加坡': ['鎖定新加坡', 'Lock to SG', 'シンガポール固定', '싱가포르 고정', 'Только Сингапур', 'Fijar Singapur'],
    '锁定台湾': ['鎖定台灣', 'Lock to TW', '台湾に固定', '대만 고정', 'Только Тайвань', 'Fijar Taiwán'],
    '锁定英国': ['鎖定英國', 'Lock to UK', '英国に固定', '영국 고정', 'Только Британия', 'Fijar Reino Unido'],
    '锁定德国': ['鎖定德國', 'Lock to DE', 'ドイツに固定', '독일 고정', 'Только Германия', 'Fijar Alemania'],
    '锁定韩国': ['鎖定韓國', 'Lock to KR', '韓国に固定', '한국 고정', 'Только Корея', 'Fijar Corea'],
    '巡检、提醒与局域网共享设置 ▾': ['巡檢、提醒與區域網共享設定 ▾', 'Auto-Sync, Alerts & LAN Sharing ▾', '自動同期・通知・LAN共有設定 ▾', '자동 동기화 · 알림 · LAN 공유 ▾', 'Автосинхр., уведомления и LAN ▾', 'Sincr., Alertas y LAN ▾'],
    '后台定时巡检': ['後台定時巡檢', 'Background auto-sync', 'バックグラウンド定期同期', '백그라운드 자동 동기화', 'Фоновая синхронизация', 'Sincronización en segundo plano'],
    '客户端启动时自动同步': ['用戶端啟動時自動同步', 'Auto-sync on client launch', 'クライアント起動時に同期', '앱 실행 시 자동 동기화', 'Синхр. при запуске клиента', 'Sincr. al abrir cliente'],
    '到期 / 低流量弹窗提醒': ['到期 / 低流量彈窗提醒', 'Expiry & low-quota alerts', '期限・残容量アラート', '만료 / 잔량 부족 알림', 'Оповещения о лимите', 'Alertas de vencimiento'],
    '局域网共享订阅（供手机拉取）': ['區域網共享訂閱（供手機拉取）', 'LAN subscription sharing (for phones)', 'LAN購読共有（スマホ用）', 'LAN 구독 공유 (모바일용)', 'Общий доступ по LAN', 'Compartir suscripción LAN'],
    '发现新版本自动更新': ['發現新版本自動更新', 'Auto-update on new releases', '新バージョンを自動更新', '새 버전 자동 업데이트', 'Автообновление', 'Actualización automática'],
    '发现新版本自动静默更新': ['發現新版本自動更新', 'Auto-update on new releases', '新バージョンを自動更新', '새 버전 자동 업데이트', 'Автообновление', 'Actualización automática'],
    '巡检间隔（分钟）': ['巡檢間隔（分鐘）', 'Sync interval (min)', '同期間隔（分）', '동기화 주기 (분)', 'Интервал (мин)', 'Intervalo (min)'],
    '到期提前提醒（天）': ['到期提前提醒（天）', 'Expiry notice (days)', '期限事前通知（日）', '만료 사전 알림 (일)', 'Напомнить за (дней)', 'Aviso previo (días)'],
    '低流量提醒阈值（%）': ['低流量提醒閾值（%）', 'Low-quota threshold (%)', '残容量警告しきい値（%）', '잔량 알림 기준 (%)', 'Порог трафика (%)', 'Umbral cuota (%)'],
    '首次导入一次，后续在客户端点「更新订阅」即生效': ['首次匯入一次，後續在用戶端點「更新訂閱」即生效', 'Import once; after edits just click Update Subscription in your client', '初回のみ取込。設定変更後はクライアントで「購読更新」するだけ', '최초 1회 가져오기 후 설정 변경 시 앱에서 구독 업데이트만 누르세요', 'Импорт 1 раз; после правок просто обновите подписку в клиенте', 'Importa una vez; tras cambios solo actualiza la suscripción en tu cliente'],
    '连接内核中...': ['連線核心中...', 'Connecting to core...', 'コア接続中...', '코어 연결 중...', 'Подключение к ядру...', 'Conectando al núcleo...'],
    '一键真测修复': ['一鍵真測修復', '1-Click Auto-Fix', 'ワンクリック修復', '원클릭 자동 복구', 'Исправить в 1 клик', 'Reparar en 1 Clic'],
    '重新实测': ['重新實測', 'Re-Test', '再テスト', '재테스트', 'Повторить', 'Reprobar'],
    'AI 平台': ['AI 平台', 'AI Platforms', 'AIプラットフォーム', 'AI 플랫폼', 'AI платформы', 'Plataformas AI'],
    '全球流媒体': ['全球串流媒體', 'Global Streaming', '動画配信', '글로벌 스트리밍', 'Стриминг', 'Streaming Global'],
    '社交应用': ['社群應用', 'Social Apps', 'SNSアプリ', '소셜 앱', 'Соцсети', 'Redes Sociales'],
    '全部状态': ['全部狀態', 'All Status', 'すべて', '전체 상태', 'Все статусы', 'Todos'],
    '仅看已解锁': ['僅看已解鎖', 'Unlocked Only', '解除済のみ', '해제됨만', 'Только доступные', 'Solo Desbloqueados'],
    '仅看异常/拦截': ['僅看異常/攔截', 'Blocked Only', 'ブロックのみ', '차단됨만', 'Только ошибки', 'Solo Bloqueados'],
    // 链式家宽最终出口向导
    '我有家宽 IP': ['我有家寬 IP', 'My Residential IP', '自分の住宅IP', '내 가정용 IP', 'Мой резидент. IP', 'Mi IP Residencial'],
    '我有家庭宽带 IP': ['我有家庭寬頻 IP', 'My Residential IP', '自分の住宅IP（多段出口）', '내 가정용 IP 출구', 'Мой резидент. IP', 'Mi IP Residencial'],
    '我有家庭宽带 IP · 链式净化出口': ['我有家庭寬頻 IP · 鏈式淨化出口', 'My Residential IP · Chain Exit', '自分の住宅IP・多段クリーン出口', '내 가정용 IP · 체인 출구', 'Мой резидент. IP · Цепочка', 'Mi IP Residencial · Salida en Cadena'],
    '我有家庭宽带 IP（链式最终出口）': ['我有家庭寬頻 IP（鏈式最終出口）', 'My Residential IP (Chain Exit)', '自分の住宅IP（多段最終出口）', '내 가정용 IP (체인 최종 출구)', 'Мой резидент. IP (выход цепочки)', 'Mi IP Residencial (Salida Final)'],
    '链式家宽 IP': ['鏈式家寬 IP', 'Chain Residential IP', '多段住宅IP', '체인 가정용 IP', 'Цепочка резид. IP', 'IP Residencial en Cadena'],
    '家宽机场分流': ['家寬機場分流', 'Provider Residential Rules', '住宅プロバイダー分流', '가정용 구독 라우팅', 'Маршруты резид. пула', 'Rutas Residenciales'],
    '启用链式家宽出口': ['啟用鏈式家寬出口', 'Enable Chain Residential Exit', '多段住宅IP出口を有効化', '체인 가정용 IP 출구 활성화', 'Включить выход резид. IP', 'Activar Salida Residencial'],
    '仅保存仓库': ['僅儲存倉庫', 'Save Vault Only', '保管庫のみ保存', '보관함만 저장', 'Только сохранить', 'Solo Guardar'],
    '保存并立即启用链式家宽': ['儲存並立即啟用鏈式家寬', 'Save & Enable Chain Exit', '保存して多段住宅IPを有効化', '저장 및 체인 출구 즉시 활성화', 'Сохранить и включить', 'Guardar y Activar'],
    '批量导入到下方仓库': ['批次匯入到下方倉庫', 'Import Batch to Vault', '下の保管庫へ一括追加', '아래 보관함에 일괄 추가', 'Импортировать в список', 'Importar al Almacén'],
    '从 .txt 文件导入': ['從 .txt 檔案匯入', 'Import from .txt', '.txtファイルから取込', '.txt 파일에서 가져오기', 'Импорт из .txt', 'Importar .txt'],
    '一键验真筛活 (推荐前3)': ['一鍵驗真篩活 (推薦前3)', '1-Click Verify & Pick Top 3', '真贋・死活検証（上位3件推奨）', '원클릭 진위 검증 (상위 3개 추천)', 'Проверить и выбрать Топ-3', 'Verificar y Elegir Top 3'],
    '只选最优前 3 条': ['只選最優前 3 條', 'Pick Top 3 Only', '最良の上位3件のみ選択', '최적 상위 3개만 선택', 'Выбрать только Топ-3', 'Elegir Solo Top 3'],
    '包月 / 不限流量家宽': ['包月 / 不限流量家寬', 'Monthly / Unlimited Quota', '月額 / 無制限プラン', '월정액 / 무제한 트래픽', 'Безлимит / Помесячный', 'Mensual / Ilimitado'],
    '按流量计费家宽 (省流铁锁)': ['按流量計費家寬 (省流鐵鎖)', 'Pay-Per-GB (Zero-Idle Saver)', '従量課金（通信量節約ロック）', '종량제 과금 (트래픽 절약 잠금)', 'По трафику (экономия ГБ)', 'Pago por GB (Ahorro)'],
    '一键更新同步状态': ['一鍵更新同步狀態', 'Sync & Check All', '一括同期・状態確認', '전체 동기화 및 속도 확인', 'Синхр. и проверка всех', 'Sincronizar y Verificar'],
    '全部海外业务': ['全部海外業務', 'All Overseas Traffic', '全海外通信', '전체 해외 트래픽', 'Весь зарубеж. трафик', 'Todo Tráfico Exterior'],
    '智能分流与策略组': ['智慧分流與策略組', 'Smart Routing & Groups', 'スマート分流・グループ', '스마트 라우팅 및 그룹', 'Умная маршрутизация', 'Rutas y Grupos'],
    '一键同步并聚合': ['一鍵同步並聚合', 'Sync & Aggregate', '一括同期・集計', '일괄 동기화 및 집계', 'Синхр. и сборка', 'Sincronizar Todo'],
    '主力分流与四大开源规则库设置': ['主力分流與四大開源規則庫設定', 'Primary Routing & Open Rulesets', 'メイン分流・オープンルール設定', '메인 라우팅 및 오픈 규칙 설정', 'Основные маршруты и правила', 'Rutas y Reglas Abiertas'],
    '实时策略组': ['即時策略組', 'Live Groups', 'リアルタイム組', '실시간 그룹', 'Группы', 'Grupos'],
    '主力与出口': ['主力與出口', 'Primary Exit', 'メイン出口', '메인 출구', 'Основной выход', 'Salida'],
    '打不开换线': ['打不開換線', 'Fix Site', '接続修復', '접속 복구', 'Починить сайт', 'Reparar Sitio'],
    '导入家宽 IP': ['匯入家寬 IP', 'Import IPs', '住宅IP取込', '가정용 IP 가져오기', 'Импорт IP', 'Importar IPs'],
    '计费与前置跳板': ['計費與前置跳板', 'Billing & Hop', '課金・中継設定', '과금 및 앞단 홉', 'Тариф и транзит', 'Tarifa y Salto'],
    '国家城市筛选 & 验真': ['國家城市篩選 & 驗真', 'Country/City & Probe', '国・都市絞り込み', '국가/도시 필터 및 검증', 'Страна/Город', 'País/Ciudad'],
    '生效范围 & 启用': ['生效範圍 & 啟用', 'Scope & Enable', '対象範囲・有効化', '적용 범위 및 활성화', 'Область и запуск', 'Alcance y Activar'],
    '保存并立即启用': ['儲存並立即啟用', 'Save & Enable', '保存して有効化', '저장 및 활성화', 'Сохранить и вкл.', 'Guardar y Activar'],
    '规则净网': ['規則淨網', 'Rules & Ads', 'ルール/広告', '규칙/광고', 'Правила', 'Reglas'],
    '规则与净网': ['規則與淨網', 'Rules & AdBlock', 'ルール・広告', '규칙 및 광고', 'Правила и блок.', 'Reglas y Anuncios'],
    '规则与净网中心': ['規則與淨網中心', 'Rules & AdBlock Center', 'ルール・広告ブロックセンター', '규칙 및 광고 차단 센터', 'Центр правил и антирекламы', 'Centro de Reglas y Anuncios'],
    '规则库、场景加速与广告净网中心': ['規則庫、場景加速與廣告淨網中心', 'Rulesets, Scene Packs & AdBlock', 'ルール・用途別加速・広告ブロック', '규칙, 시나리오 가속 및 광고 차단', 'Правила, ускорение и антиреклама', 'Reglas, Paquetes y Bloqueo'],
    '全局锁区与节点净化': ['全局鎖區與節點淨化', 'Region Lock & Node Filter', '地域固定・ノードフィルタ', '지역 고정 및 노드 필터', 'Блок. региона и фильтр', 'Región y Filtro de Nodos'],
    '精选场景加速包': ['精選場景加速包', 'Scene Acceleration Packs', '用途別高速化パック', '추천 시나리오 가속 팩', 'Пакеты ускорения', 'Paquetes de Aceleración'],
    '内核与上游开源规则库': ['核心與上游開源規則庫', 'Core & Upstream Rulesets', 'コア・上流オープンルール', '코어 및 업스트림 규칙', 'Ядро и открытые правила', 'Núcleo y Reglas Abiertas'],
    '仅保存': ['僅儲存', 'Save Only', '保存のみ', '저장만', 'Сохранить', 'Solo Guardar'],
  };

  const COACH_I18N = {
    'zh-TW': [
      { title: '1. 匯入你的機場或節點（第 1 步）', body: '把機場訂閱連結（https://...）或自建節點貼進這裡點「新增」。\n【點完然後呢】軟體會自動拉取全部節點、識別流量與到期日並加密儲存在本機，接著往下看第 2 步。' },
      { title: '2. 給機場打上定位「✓」對號（多家機場必看）', body: '只有 1 家機場可直接略過；有多家機場時，按方案點亮對應標籤（點一下出現 ✓ 對號生效）：\n• 家庭寬頻（專供 AI/支付防風控） · 無限流 / 月付主力（日常高速）\n• 便宜大碗（跑影音下載） · 備用0消耗（主力全掛才頂上）\n【點完然後呢】無需點儲存，軟體自動重新分工權重。' },
      { title: '3. 一鍵匯入代理軟體（做到這裡就能用了！）', body: '首次點「一鍵匯入」把聚合連結裝進 Clash / FlClash / Karing / Verge 等用戶端。\n【點完然後呢】你現在已經可以正常上網了！後台會自動測速、剔除死節點，斷線自動秒換不掉線。\n【以後改設定怎麼辦】無需重新匯入，只需去代理軟體點一次「更新訂閱」即可生效。' },
      { title: '4. 規則源、去廣告與網頁換線（已自動展開推薦）', body: '【新手推薦勾法】必開：過濾假節點、避開高倍率、BT/迅雷直連、Telegram 秒連；用 FlClash/Verge 建議勾「.mrs 二進位」提速；想去廣告打開下方開關選「AdGuard 精簡版」或「秋風規則」。\n【點完然後呢】勾選後自動重編訂閱，去代理軟體點一次「更新訂閱」即生效。' },
      { title: '5. 智慧分流「指哪走哪」& 解鎖/AI 純淨度', body: '【隨便用用戶】這裡全保持「自動」不用動，預設已配好國內直連 + AI 防封 + 串流分區。\n【有明確要求】想讓 AI 固定走某家寬美國、或某網站/軟體鎖到指定節點，直接這裡下拉選擇，自帶斷線兜底。\n【點完然後呢】選完自動聚合，去代理軟體點「更新訂閱」生效。' },
      { title: '6. 左下角紫色小眼睛：簡潔 / 專業模式隨時切', body: '【新手/一般用戶】保持預設「簡潔模式」，自動藏起複雜進階項，清爽不暈。\n【進階用戶】點這裡切「專業模式」展開下載分流、程序分流、社群改屬地、頻寬測速與即時日誌；點完立刻切換介面。' },
    ],
    en: [
      { title: '1. Add Your Subscriptions or Nodes', body: 'Paste any Clash subscription URL (https://...) or node link (vless/hy2/trojan/ss) here and click Add.\n[What happens next] Nodes, remaining quota, and expiry dates are fetched and AES-256 encrypted locally.' },
      { title: '2. Tag Provider Roles with Checkmarks (✓)', body: 'Skip if you only use 1 provider. With multiple providers, click chips to toggle ✓ roles:\n• Residential (AI/Payments) · Unlimited / Monthly (Daily fast)\n• Bulk/Cheap (Video/Downloads) · Backup (0 usage until failover)\n[What happens next] Auto-saved immediately—no Save button needed.' },
      { title: '3. One-Click Import to Your Proxy Client', body: 'Click "Import to Clash" once to add the permanent local URL to Clash / FlClash / Karing / Verge.\n[You are ready!] Background health checks & auto-failover keep you online.\n[After future edits] Never re-import—just click "Update Subscription" in your client.' },
      { title: '4. Rulesets & AdBlock (Recommended Picks)', body: '[Recommended] Keep Filter Info Nodes, Skip High-Multiplier, Bypass P2P/BT, and Telegram Fast enabled. Enable .mrs binary rules for Mihomo/FlClash. For AdBlock, pick AdGuard Lite or AWAvenue.\n[What happens next] Auto-rebuilt—refresh subscription in your client to apply.' },
      { title: '5. Smart Routing & Pin Exact Nodes', body: '[Hands-off] Leave everything on Auto for smart domestic bypass, AI protection, and streaming.\n[Exact control] Pin AI, any domain, or any app directly to a specific Residential region or any single node (with automatic failover).\n[What happens next] Auto-aggregated—refresh in your client; use Unlock & IP tab for 163-service & purity scans.' },
      { title: '6. Bottom-Left Eye Toggle: Simple / Pro Mode', body: '[Casual users] Stay in Simple Mode for a clean, clutter-free workspace.\n[Power users] Click the purple Eye button anytime to switch to Pro Mode for download routing, app process rules, bandwidth benchmarks, and live logs.' },
    ],
    ja: [
      { title: '1. サブスクやノードを追加（ステップ1）', body: '購読URL（https://...）や独自ノードを貼り付けて「追加」をクリック。\n【次はどうなる？】ノード・残容量・期限を自動取得し、ローカルでAES-256暗号化保存します。' },
      { title: '2. 役割タグに「✓」を付ける（複数利用時）', body: '1社のみならスキップ可。複数利用時は役割チップをクリックして ✓ を点灯：\n• 住宅IP（AI・決済保護） ・ 無制限/月額（メイン高速）\n• 大容量（動画・DL） ・ 予備（障害時のみ使用）\n【次はどうなる？】自動保存され、最適配分されます。' },
      { title: '3. クライアントへ一括インポート（これで利用可能！）', body: '初回のみ「Clashへ取込」で統合URLを Clash / FlClash / Karing へ登録。\n【完了！】以降は自動で死活監視・高速切替。設定変更後はクライアントで「購読更新」を押すだけです。' },
      { title: '4. 広告ブロックとルール設定（おすすめ）', body: '【おすすめ】偽ノード除外・高倍率除外・P2P直結・Telegram高速をON。Mihomo系は .mrs も推奨。広告ブロックは AdGuard Lite が安全です。\n【次はどうなる？】自動再生成されます。クライアントで購読更新してください。' },
      { title: '5. スマート分流 ＆ 個別ノード固定', body: '【おまかせ】すべて「自動」のままでOK。\n【こだわり派】AIや特定サイト・アプリを住宅IP地域や任意の単一ノードに即固定（障害時自動フォールバック付き）。\n【次はどうなる？】自動保存・集計。純度計測は「ロック解除」タブへ。' },
      { title: '6. 左下の目アイコン：シンプル / プロ切替', body: '【初心者】デフォルトのシンプルモードで画面すっきり。\n【上級者】左下の紫の目ボタンでプロモードへ切替え、ダウンロード・プロセス分流・帯域計測を展開できます。' },
    ],
    ko: [
      { title: '1. 구독 링크 또는 노드 추가 (1단계)', body: '구독 URL(https://...) 또는 노드 링크를 붙여넣고 「추가」를 누르세요.\n[다음 단계] 노드와 잔여 트래픽을 자동 불러오기 후 로컬에 AES-256 암호화 저장합니다.' },
      { title: '2. 공급자 역할 태그에 「✓」 체크하기', body: '구독이 1개면 건너뛰세요. 여러 개일 때 칩을 눌러 ✓ 표시로 역할을 지정하세요:\n• 가정용 IP(AI/결제) · 무제한/월정액(메인) · 대용량(영상/DL) · 예비(장애 시)\n[다음 단계] 클릭 즉시 자동 저장됩니다.' },
      { title: '3. 프록시 앱에 원클릭 가져오기 (바로 사용 가능!)', body: '처음 한 번 「Clash 가져오기」로 로컬 통합 주소를 FlClash/Clash/Karing에 추가하세요.\n[완료!] 이후 자동 속도 측정 및 끊김 없는 전환. 설정 변경 후엔 앱에서 「구독 업데이트」만 누르세요.' },
      { title: '4. 광고 차단 및 규칙 소스 (추천 설정)', body: '[추천] 가짜 노드 필터, 고배율 제외, P2P 우회, Telegram 가속 유지. Mihomo 계열은 .mrs 권장. 광고 차단은 AdGuard Lite 추천.\n[다음 단계] 자동 재빌드 후 앱에서 구독 업데이트를 누르면 적용됩니다.' },
      { title: '5. 스마트 라우팅 & 원하는 노드 직접 고정', body: '[간편 사용] 모두 「자동」으로 두면 됩니다.\n[세부 지정] AI나 특정 사이트/앱을 가정용 IP 지역 또는 원하는 단일 노드에 즉시 고정(자동 백업 포함).\n[다음 단계] 자동 집계되며, 순수도 스캔은 「언락 진단」 탭에서 실행하세요.' },
      { title: '6. 좌측 하단 눈 버튼: 간편 / 전문가 모드', body: '[초보자] 기본 「간편 모드」로 깔끔하게 사용.\n[고급 사용자] 보라색 눈 버튼으로 「전문가 모드」를 열어 다운로드/앱별 라우팅과 대역폭 테스트를 확인하세요.' },
    ],
    ru: [
      { title: '1. Добавьте подписки или узлы', body: 'Вставьте ссылку подписки (https://...) или узел (vless/hy2/ss) и нажмите «Добавить».\n[Что дальше] Узлы и лимиты загрузятся и сохранятся локально с шифрованием AES-256.' },
      { title: '2. Отметьте роли галочкой «✓»', body: 'При одном провайдере можно пропустить. При нескольких — отметьте роли:\n• Резидент. IP (AI/оплата) · Безлимит/Основной · Дешёвый (видео/DL) · Резерв\n[Что дальше] Сохраняется мгновенно автоматически.' },
      { title: '3. Импорт в клиент в 1 клик (готово к работе!)', body: 'Нажмите «Импорт Clash» один раз для FlClash / Clash Verge / Karing.\n[Готово!] Автопроверка и переключение при сбоях работают сами. После правок просто обновите подписку в клиенте.' },
      { title: '4. Антиреклама и правила (рекомендации)', body: '[Совет] Оставьте фильтр инфо-узлов, обход дорогих узлов, P2P/BT и Telegram. Для Mihomo включите .mrs. Для рекламы выберите AdGuard Lite.\n[Что дальше] Автосборка — обновите подписку в клиенте.' },
      { title: '5. Умные маршруты и фиксация узлов', body: '[Авто] Оставьте «Авто» для готовой маршрутизации.\n[Точно] Закрепите AI, любой сайт или программу за нужным регионом или конкретным узлом (с авто-резервом).\n[Что дальше] Обновите подписку в клиенте.' },
      { title: '6. Кнопка «Глаз» слева: Простой / Профи', body: '[Новичкам] Оставайтесь в «Простом» режиме без лишних настроек.\n[Опытным] Нажмите фиолетовый глаз слева внизу для «Профи» режима со всеми инструментами.' },
    ],
    es: [
      { title: '1. Añade tus suscripciones o nodos', body: 'Pega tu enlace de suscripción (https://...) o nodo (vless/hy2/ss) y pulsa Añadir.\n[Siguiente] Los nodos y cuotas se cifran localmente con AES-256.' },
      { title: '2. Marca roles con el check «✓»', body: 'Con varios proveedores, pulsa las etiquetas para activar ✓:\n• Residencial (AI/Pagos) · Ilimitado/Mensual · Alto Volumen (Video) · Respaldo\n[Siguiente] Se guarda automáticamente al instante.' },
      { title: '3. Importar al cliente en 1 clic (¡Listo!)', body: 'Pulsa «Importar Clash» una vez para FlClash / Clash Verge / Karing.\n[¡Listo!] El cambio automático sin cortes ya funciona. Tras futuros cambios solo pulsa «Actualizar suscripción» en tu cliente.' },
      { title: '4. Reglas y Bloqueo de Anuncios (Recomendado)', body: '[Recomendado] Mantén activos Filtrar falsos, Evitar alto costo, P2P directo y Telegram. Para Mihomo activa .mrs. En anuncios elige AdGuard Lite.\n[Siguiente] Se reconstruye solo; actualiza tu suscripción en el cliente.' },
      { title: '5. Rutas Inteligentes y Fijación de Nodos', body: '[Automático] Deja todo en Auto para uso sin complicaciones.\n[Control total] Fija AI, cualquier dominio o app a una región o nodo exacto (con respaldo automático).\n[Siguiente] Actualiza la suscripción en tu cliente.' },
      { title: '6. Botón de Ojo: Modo Simple / Pro', body: '[Principiantes] El Modo Simple oculta opciones complejas.\n[Avanzados] Pulsa el ojo morado abajo a la izquierda para abrir el Modo Pro con descargas, procesos y pruebas de ancho de banda.' },
    ],
  };

  function detectInitialLang() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved && VALID_CODES.has(saved)) return saved;
    } catch {}
    const langs = Array.isArray(navigator.languages) && navigator.languages.length
      ? navigator.languages.map((x) => String(x || '').toLowerCase())
      : [String(navigator.language || navigator.userLanguage || 'zh-CN').toLowerCase()];
    // 若系统语言列表含简体/繁体中文，优先匹配中文（避免中文用户因系统英文界面被误切英文）
    for (const l of langs) {
      if (l.startsWith('zh-tw') || l.startsWith('zh-hk') || l.startsWith('zh-mo') || l.includes('hant')) return 'zh-TW';
      if (l.startsWith('zh')) return 'zh-CN';
    }
    const primary = langs[0] || 'en';
    if (primary.startsWith('ja')) return 'ja';
    if (primary.startsWith('ko')) return 'ko';
    if (primary.startsWith('ru')) return 'ru';
    if (primary.startsWith('es')) return 'es';
    return 'en';
  }

  let currentLang = detectInitialLang();
  const LANG_INDEX = { 'zh-TW': 0, en: 1, ja: 2, ko: 3, ru: 4, es: 5 };
  const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'CODE', 'PRE', 'TEXTAREA', 'SVG']);
  const SKIP_IDS = new Set([
    'terminal', 'fl-proxy-grid', 'purity-node-list', 'fl-sub-url-text',
    'fl-up-val', 'fl-down-val', 'fl-up-unit', 'fl-down-unit',
    'fl-today-traffic', 'fl-active-flows-txt', 'fl-spark-canvas', 'globe-card', 'am-globe-webgl',
  ]);
  let activeObserver = null;
  let isApplying = false;

  function isSkippedNode(el) {
    if (!el || el.nodeType !== 1) return false;
    if (SKIP_TAGS.has(el.tagName)) return true;
    if (el.id && SKIP_IDS.has(el.id)) return true;
    if (el.hasAttribute('data-no-i18n')) return true;
    return false;
  }

  const REGEX_TRANSLATORS = [
    { re: /^(\d+)\s*活跃连接$/, fn: (m, l) => ({ 'zh-TW': `${m[1]} 活躍連線`, en: `${m[1]} active`, ja: `${m[1]} 接続`, ko: `${m[1]} 연결`, ru: `${m[1]} актив.`, es: `${m[1]} activas` }[l]) },
    { re: /^已隐藏\s*(\d+)\s*项.*$/, fn: (m, l) => ({ 'zh-TW': `已隱藏 ${m[1]} 項進階模組 · 點此展開`, en: `${m[1]} advanced modules hidden · Click to expand`, ja: `${m[1]} 件の詳細項目を非表示・クリックで展開`, ko: `고급 모듈 ${m[1]}개 숨김 · 클릭하여 펼치기`, ru: `Скрыто модулей: ${m[1]} · Показать`, es: `${m[1]} módulos ocultos · Clic para mostrar` }[l]) },
    { re: /^(\d+)\s*个地区\s*·\s*全部在线$/, fn: (m, l) => ({ 'zh-TW': `${m[1]} 個地區 · 全部線上`, en: `${m[1]} regions · All online`, ja: `${m[1]} 地域・すべてオンライン`, ko: `${m[1]}개 지역 · 모두 온라인`, ru: `Регионов: ${m[1]} · Все онлайн`, es: `${m[1]} regiones · En línea` }[l]) },
    { re: /^(\d+)\s*节点$/, fn: (m, l) => ({ 'zh-TW': `${m[1]} 節點`, en: `${m[1]} nodes`, ja: `${m[1]} ノード`, ko: `${m[1]} 노드`, ru: `${m[1]} узл.`, es: `${m[1]} nodos` }[l]) },
    { re: /^新手引导\s*(\d+)\s*\/\s*(\d+)$/, fn: (m, l) => ({ 'zh-TW': `新手引導 ${m[1]} / ${m[2]}`, en: `Guide ${m[1]} / ${m[2]}`, ja: `ガイド ${m[1]} / ${m[2]}`, ko: `가이드 ${m[1]} / ${m[2]}`, ru: `Гид ${m[1]} / ${m[2]}`, es: `Guía ${m[1]} / ${m[2]}` }[l]) },
  ];

  function translateExact(raw, lang) {
    if (lang === 'zh-CN') return raw;
    const idx = LANG_INDEX[lang];
    if (idx === undefined) return raw;
    const trimmed = raw.trim();
    if (!trimmed) return raw;
    if (DICT[trimmed]) return raw.replace(trimmed, DICT[trimmed][idx]);
    // 支持任意多字节 Emoji/符号前缀（含 3 码点组合如 ⚙️ / 🛡️ / ⬇️ / ♾️ / 🛰️）
    const m = trimmed.match(/^((?:[\p{Emoji_Presentation}\p{Extended_Pictographic}\u2600-\u27BF\uFE0F\u200D\u20E3]|[^\u4e00-\u9fffA-Za-z0-9\s])+\s+)(.+)$/u);
    if (m && DICT[m[2]]) {
      return raw.replace(trimmed, m[1] + DICT[m[2]][idx]);
    }
    for (const rule of REGEX_TRANSLATORS) {
      const rm = trimmed.match(rule.re);
      if (rm) {
        const out = rule.fn(rm, lang);
        if (out) return raw.replace(trimmed, out);
      }
    }
    return raw;
  }

  function walkAndTranslate(rootEl, lang) {
    if (!rootEl || isApplying) return;
    isApplying = true;
    try {
      const walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
          const p = node.parentElement;
          if (!p) return NodeFilter.FILTER_REJECT;
          let cur = p;
          while (cur && cur !== document.body) {
            if (isSkippedNode(cur)) return NodeFilter.FILTER_REJECT;
            cur = cur.parentElement;
          }
          return NodeFilter.FILTER_ACCEPT;
        },
      });
      let n;
      while ((n = walker.nextNode())) {
        if (n._amOrigText === undefined) n._amOrigText = n.nodeValue;
        const nextVal = translateExact(n._amOrigText, lang);
        if (n.nodeValue !== nextVal) n.nodeValue = nextVal;
      }
    } finally {
      isApplying = false;
    }
  }

  function applyLang(lang) {
    if (!VALID_CODES.has(lang)) lang = 'zh-CN';
    currentLang = lang;
    try { localStorage.setItem(STORAGE_KEY, lang); } catch {}
    // 使用 data-ui-lang 记录语言，绝不改 html[lang] 避免触发 WebView2/Chromium 中日韩字体家族突然跳变！
    document.documentElement.setAttribute('data-ui-lang', lang);
    walkAndTranslate(document.body, lang);
    startObserver();
    const sel = document.getElementById('am-lang-select');
    if (sel && sel.value !== lang) sel.value = lang;
    try {
      window.dispatchEvent(new CustomEvent('am-lang-change', { detail: { lang } }));
    } catch {}
  }

  function startObserver() {
    if (activeObserver) {
      activeObserver.disconnect();
      activeObserver = null;
    }
    // 中文默认模式下彻底断开 MutationObserver，实现 0% 后台 DOM 监听开销！
    if (currentLang === 'zh-CN' || !document.body || typeof MutationObserver === 'undefined') return;
    activeObserver = new MutationObserver((mutations) => {
      if (isApplying || currentLang === 'zh-CN') return;
      const targets = new Set();
      for (const m of mutations) {
        if (m.type === 'characterData' && m.target && m.target.parentElement) {
          const p = m.target.parentElement;
          if (!isSkippedNode(p)) targets.add(p);
          continue;
        }
        for (const added of m.addedNodes) {
          if (added.nodeType === 1 && !isSkippedNode(added)) targets.add(added);
          else if (added.nodeType === 3 && added.parentElement && !isSkippedNode(added.parentElement)) targets.add(added.parentElement);
        }
      }
      if (targets.size === 0) return;
      // 微任务同步翻译，在浏览器绘制前完成，彻底消除中英文闪烁跳变！
      queueMicrotask(() => {
        if (isApplying || currentLang === 'zh-CN') return;
        for (const t of targets) {
          if (document.body.contains(t)) walkAndTranslate(t, currentLang);
        }
      });
    });
    activeObserver.observe(document.body, { childList: true, characterData: true, subtree: true });
  }

  window.amI18n = {
    LANGS,
    getLang: () => currentLang,
    setLang: applyLang,
    apply: () => applyLang(currentLang),
    t: (zhText) => translateExact(String(zhText || ''), currentLang),
    tCoach: (idx, fallbackStep) => {
      if (currentLang === 'zh-CN') return fallbackStep;
      const arr = COACH_I18N[currentLang];
      return (arr && arr[idx]) ? arr[idx] : fallbackStep;
    },
  };

  function boot() {
    const sel = document.getElementById('am-lang-select');
    if (sel) {
      sel.innerHTML = LANGS.map((l) => `<option value="${l.code}">${l.label}</option>`).join('');
      sel.value = currentLang;
      sel.addEventListener('change', (e) => applyLang(e.target.value));
    }
    applyLang(currentLang);
    startObserver();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
