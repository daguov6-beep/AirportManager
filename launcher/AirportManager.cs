using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

namespace AirportManagerLauncher
{
    internal static class Program
    {
        private const string RegRunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
        private const string RegValueName = "AirportManagerApp";
        private static int _port = 25599;
        private static Process _nodeProcess;
        private static NotifyIcon _trayIcon;
        private static ToolStripMenuItem _autoStartItem;
        private static System.Threading.Timer _autoUpdateTimer;
        private static string _lastNotifiedVer = "";
        private static string _nodeExePath = "";
        private static string _serverScriptPath = "";
        private static string _appDirPath = "";

        [STAThread]
        private static void Main(string[] args)
        {
            string portEnv = Environment.GetEnvironmentVariable("SUB_PANEL_PORT");
            int parsedPort;
            if (!string.IsNullOrEmpty(portEnv) && int.TryParse(portEnv, out parsedPort) && parsedPort > 0)
            {
                _port = parsedPort;
            }

            bool silentStart = false;
            foreach (string a in args)
            {
                if (string.Equals(a, "--silent", StringComparison.OrdinalIgnoreCase))
                {
                    silentStart = true;
                }
            }

            bool createdNew;
            using (Mutex mutex = new Mutex(true, "Local\\AirportManager_Launcher_Mutex_" + _port, out createdNew))
            {
                if (!createdNew)
                {
                    if (!silentStart)
                    {
                        OpenStandaloneWindow();
                    }
                    return;
                }

                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);

                string exePath = Application.ExecutablePath;
                string exeDir = Path.GetDirectoryName(exePath);

                _appDirPath = Path.Combine(exeDir, "app");
                _serverScriptPath = Path.Combine(_appDirPath, "server.mjs");
                if (!File.Exists(_serverScriptPath))
                {
                    _appDirPath = exeDir;
                    _serverScriptPath = Path.Combine(_appDirPath, "server.mjs");
                }

                if (!File.Exists(_serverScriptPath))
                {
                    MessageBox.Show(
                        "未找到核心文件 server.mjs，请重新安装 AirportManager。",
                        "AirportManager 启动失败",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Error
                    );
                    return;
                }

                _nodeExePath = ResolveNodeExe(exeDir, _appDirPath);
                if (string.IsNullOrEmpty(_nodeExePath))
                {
                    MessageBox.Show(
                        "未找到内置运行环境 (runtime\\node.exe)，请下载完整的 Windows 安装版或便携免装版。",
                        "AirportManager 启动失败",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Error
                    );
                    return;
                }

                EnsureBackendRunning();
                InitTrayIcon();

                // 启动 12 秒后自动静默检测一次更新，之后每 6 小时自动检测一次
                _autoUpdateTimer = new System.Threading.Timer(
                    _ => CheckForUpdatesFromTray(true),
                    null,
                    12000,
                    6 * 60 * 60 * 1000
                );

                if (!silentStart)
                {
                    OpenStandaloneWindow();
                    _trayIcon.ShowBalloonTip(
                        2600,
                        "AirportManager 已在后台运行",
                        "关闭独立窗口不会退出软件！软件会持续驻留右下角托盘守护订阅，双击托盘图标可随时重新打开。",
                        ToolTipIcon.Info
                    );
                }

                Application.Run();
                Cleanup();
            }
        }

        private static string ResolveNodeExe(string exeDir, string appDir)
        {
            string[] candidates = new[]
            {
                Path.Combine(appDir, "runtime", "node.exe"),
                Path.Combine(exeDir, "runtime", "node.exe"),
                @"D:\node.js\node.exe"
            };
            foreach (string c in candidates)
            {
                if (File.Exists(c)) return c;
            }
            return "node.exe";
        }

        private static int CompareSemverCore(string a, string b)
        {
            string ca = Regex.Replace((a ?? "0.0.0").Trim().TrimStart('v', 'V').Split('+')[0], "[^0-9.]", "");
            string cb = Regex.Replace((b ?? "0.0.0").Trim().TrimStart('v', 'V').Split('+')[0], "[^0-9.]", "");
            string[] pa = ca.Split('.');
            string[] pb = cb.Split('.');
            for (int i = 0; i < 3; i++)
            {
                int na = (i < pa.Length && int.TryParse(pa[i], out na)) ? na : 0;
                int nb = (i < pb.Length && int.TryParse(pb[i], out nb)) ? nb : 0;
                if (na != nb) return na > nb ? 1 : -1;
            }
            return 0;
        }

        private static string ReadBundledAppVersion(string appDir)
        {
            try
            {
                string pkgPath = Path.Combine(appDir, "package.json");
                if (File.Exists(pkgPath))
                {
                    string v = ExtractJsonStr(File.ReadAllText(pkgPath, Encoding.UTF8), "version");
                    if (!string.IsNullOrEmpty(v)) return v;
                }
            }
            catch { }
            return "0.0.0";
        }

        private static string ResolveHotfixServerPath(string appDir, string dataDir, out string hotfixId)
        {
            hotfixId = "";
            try
            {
                string ptrPath = Path.Combine(dataDir, "hotfix-active.json");
                if (!File.Exists(ptrPath)) return null;
                string raw = File.ReadAllText(ptrPath, Encoding.UTF8);
                string sp = ExtractJsonStr(raw, "serverPath").Replace("\\\\", "\\");
                string hid = ExtractJsonStr(raw, "hotfixId");
                if (string.IsNullOrEmpty(sp) || string.IsNullOrEmpty(hid) || !File.Exists(sp)) return null;
                string bundledVer = ReadBundledAppVersion(appDir);
                if (CompareSemverCore(hid, bundledVer) < 0)
                {
                    // Bundled installer is newer than old hotfix -> clean pointer
                    try { File.Delete(ptrPath); } catch { }
                    return null;
                }
                hotfixId = hid;
                return sp;
            }
            catch
            {
                return null;
            }
        }

        private static void EnsureBackendRunning()
        {
            if (IsPortListening(_port)) return;
            try
            {
                string envData = Environment.GetEnvironmentVariable("AIRPORT_MANAGER_DATA_DIR");
                string dataDir = !string.IsNullOrEmpty(envData) ? Path.GetFullPath(envData) : Path.Combine(_appDirPath, "data");
                string activeHotfixId;
                string hotServer = ResolveHotfixServerPath(_appDirPath, dataDir, out activeHotfixId);
                string targetScript = !string.IsNullOrEmpty(hotServer) ? hotServer : _serverScriptPath;
                string targetCwd = !string.IsNullOrEmpty(hotServer) ? Path.GetDirectoryName(hotServer) : _appDirPath;

                ProcessStartInfo psi = new ProcessStartInfo
                {
                    FileName = _nodeExePath,
                    Arguments = "\"" + targetScript + "\"",
                    WorkingDirectory = targetCwd,
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    WindowStyle = ProcessWindowStyle.Hidden
                };
                psi.EnvironmentVariables["AIRPORT_MANAGER_DATA_DIR"] = dataDir;
                psi.EnvironmentVariables["AIRPORT_MANAGER_BASE_DIR"] = _appDirPath;
                if (!string.IsNullOrEmpty(activeHotfixId))
                {
                    psi.EnvironmentVariables["AIRPORT_MANAGER_HOTFIX_ID"] = activeHotfixId;
                }
                _nodeProcess = Process.Start(psi);
                WaitForPort(_port, 7000);
            }
            catch (Exception ex)
            {
                MessageBox.Show(
                    "启动后台服务失败：" + ex.Message,
                    "AirportManager",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
            }
        }

        private static bool IsPortListening(int port)
        {
            try
            {
                using (TcpClient client = new TcpClient())
                {
                    IAsyncResult ar = client.BeginConnect("127.0.0.1", port, null, null);
                    bool ok = ar.AsyncWaitHandle.WaitOne(180);
                    if (!ok) return false;
                    client.EndConnect(ar);
                    return true;
                }
            }
            catch
            {
                return false;
            }
        }

        private static void WaitForPort(int port, int timeoutMs)
        {
            Stopwatch sw = Stopwatch.StartNew();
            while (sw.ElapsedMilliseconds < timeoutMs)
            {
                if (IsPortListening(port)) return;
                Thread.Sleep(200);
            }
        }

        private static string FindChromiumAppBrowser()
        {
            string pf = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
            string pf86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
            string localApp = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string[] candidates = new[]
            {
                Path.Combine(pf, @"Google\Chrome\Application\chrome.exe"),
                Path.Combine(pf86, @"Google\Chrome\Application\chrome.exe"),
                Path.Combine(localApp, @"Google\Chrome\Application\chrome.exe"),
                Path.Combine(pf86, @"Microsoft\Edge\Application\msedge.exe"),
                Path.Combine(pf, @"Microsoft\Edge\Application\msedge.exe")
            };
            foreach (string c in candidates)
            {
                if (!string.IsNullOrEmpty(c) && File.Exists(c)) return c;
            }
            return null;
        }

        private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

        [DllImport("user32.dll")]
        private static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

        [DllImport("user32.dll")]
        private static extern bool IsWindowVisible(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

        [DllImport("user32.dll")]
        private static extern bool SetForegroundWindow(IntPtr hWnd);

        private static bool FocusExistingAppWindow()
        {
            IntPtr found = IntPtr.Zero;
            EnumWindows((hWnd, lParam) =>
            {
                if (!IsWindowVisible(hWnd)) return true;
                StringBuilder sb = new StringBuilder(256);
                GetWindowText(hWnd, sb, sb.Capacity);
                string title = sb.ToString();
                if (title.Contains("多机场账号保险箱"))
                {
                    found = hWnd;
                    return false;
                }
                return true;
            }, IntPtr.Zero);

            if (found != IntPtr.Zero)
            {
                ShowWindow(found, 9); // SW_RESTORE
                SetForegroundWindow(found);
                return true;
            }
            return false;
        }

        private static Icon CreateNativeTrayIcon()
        {
            try
            {
                using (Bitmap bmp = new Bitmap(32, 32))
                using (Graphics g = Graphics.FromImage(bmp))
                {
                    g.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
                    g.Clear(Color.Transparent);
                    using (SolidBrush bg = new SolidBrush(Color.FromArgb(255, 14, 165, 233)))
                    {
                        g.FillEllipse(bg, 1, 1, 30, 30);
                    }
                    PointF[] shield = new[]
                    {
                        new PointF(16, 5), new PointF(25, 9), new PointF(24, 18),
                        new PointF(16, 27), new PointF(8, 18), new PointF(7, 9)
                    };
                    using (SolidBrush white = new SolidBrush(Color.White))
                    {
                        g.FillPolygon(white, shield);
                    }
                    using (Pen greenPen = new Pen(Color.FromArgb(255, 22, 163, 74), 2.8f))
                    {
                        g.DrawLines(greenPen, new[] { new PointF(11, 16), new PointF(15, 20), new PointF(21, 12) });
                    }
                    IntPtr hIcon = bmp.GetHicon();
                    return Icon.FromHandle(hIcon);
                }
            }
            catch
            {
                return SystemIcons.Shield;
            }
        }

        /// <summary>
        /// 以独立桌面软件窗口形态打开管理面板（防多开：已有窗口直接置顶激活；关窗口只隐藏不退出后台守护！）
        /// </summary>
        private static void OpenStandaloneWindow()
        {
            EnsureBackendRunning();
            if (FocusExistingAppWindow())
            {
                return;
            }
            string url = "http://127.0.0.1:" + _port;
            try
            {
                string browser = FindChromiumAppBrowser();
                if (!string.IsNullOrEmpty(browser))
                {
                    Process.Start(new ProcessStartInfo
                    {
                        FileName = browser,
                        Arguments = "--app=" + url + " --new-window --window-size=1260,840",
                        UseShellExecute = true
                    });
                    return;
                }
            }
            catch { }

            try
            {
                Process.Start(new ProcessStartInfo { FileName = url, UseShellExecute = true });
            }
            catch { }
        }

        private static void InitTrayIcon()
        {
            ContextMenuStrip menu = new ContextMenuStrip();

            ToolStripMenuItem openItem = new ToolStripMenuItem("🖥️ 打开独立管理窗口");
            openItem.Font = new Font(openItem.Font, FontStyle.Bold);
            openItem.Click += (s, e) => OpenStandaloneWindow();

            ToolStripMenuItem openBrowserItem = new ToolStripMenuItem("🌐 用默认浏览器打开");
            openBrowserItem.Click += (s, e) =>
            {
                EnsureBackendRunning();
                try { Process.Start(new ProcessStartInfo { FileName = "http://127.0.0.1:" + _port, UseShellExecute = true }); } catch { }
            };

            ToolStripMenuItem copySubItem = new ToolStripMenuItem("📋 复制永久订阅链接");
            copySubItem.Click += (s, e) =>
            {
                string subUrl = "http://127.0.0.1:" + _port + "/sub";
                try { Clipboard.SetText(subUrl); } catch { }
                _trayIcon.ShowBalloonTip(
                    2200,
                    "已复制订阅链接",
                    subUrl + "\n直接粘贴到 Bettbox / FlClash / Clash Verge / Karing 等软件即可！",
                    ToolTipIcon.Info
                );
            };

            ToolStripMenuItem checkUpdateItem = new ToolStripMenuItem("🔄 立即检查软件更新");
            checkUpdateItem.Click += (s, e) => CheckForUpdatesFromTray(false);

            _autoStartItem = new ToolStripMenuItem("🚀 开机自动启动");
            _autoStartItem.CheckOnClick = true;
            _autoStartItem.Checked = IsAutoStartEnabled();
            _autoStartItem.Click += (s, e) => SetAutoStart(_autoStartItem.Checked);

            ToolStripMenuItem exitItem = new ToolStripMenuItem("🛑 彻底退出 AirportManager");
            exitItem.Click += (s, e) =>
            {
                Cleanup();
                Application.Exit();
            };

            menu.Items.Add(openItem);
            menu.Items.Add(openBrowserItem);
            menu.Items.Add(copySubItem);
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add(checkUpdateItem);
            menu.Items.Add(_autoStartItem);
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add(exitItem);

            Icon icon = CreateNativeTrayIcon();
            _trayIcon = new NotifyIcon
            {
                Icon = icon,
                Text = "AirportManager 机场聚合管家 (后台守护中 · 双击打开)",
                ContextMenuStrip = menu,
                Visible = true
            };
            _trayIcon.DoubleClick += (s, e) => OpenStandaloneWindow();
        }

        private static string ExtractJsonStr(string json, string key)
        {
            Match m = Regex.Match(json ?? "", "\"" + Regex.Escape(key) + "\"\\s*:\\s*\"([^\"]*)\"");
            return m.Success ? m.Groups[1].Value : "";
        }

        private static void CheckForUpdatesFromTray(bool isSilentAuto)
        {
            if (!isSilentAuto && _trayIcon != null)
            {
                _trayIcon.ShowBalloonTip(1800, "AirportManager", "正在连接 GitHub 检查是否有新版本...", ToolTipIcon.Info);
            }
            ThreadPool.QueueUserWorkItem(_ =>
            {
                try
                {
                    if (!IsPortListening(_port)) return;
                    using (WebClient wc = new WebClient())
                    {
                        wc.Encoding = Encoding.UTF8;
                        string json = wc.UploadString("http://127.0.0.1:" + _port + "/api/update/check", "POST", "{}");
                        bool hasUpdate = Regex.IsMatch(json, "\"hasUpdate\"\\s*:\\s*true");
                        string curVer = ExtractJsonStr(json, "currentVersion");
                        string latestVer = ExtractJsonStr(json, "latestVersion");
                        string err = ExtractJsonStr(json, "error");

                        if (!string.IsNullOrEmpty(err))
                        {
                            if (!isSilentAuto && _trayIcon != null)
                            {
                                _trayIcon.ShowBalloonTip(3000, "检查更新失败", err, ToolTipIcon.Warning);
                            }
                            return;
                        }

                        if (!hasUpdate)
                        {
                            if (!isSilentAuto && _trayIcon != null)
                            {
                                _trayIcon.ShowBalloonTip(2500, "已是最新版本", "当前版本 v" + curVer + " 已是最新正式版！", ToolTipIcon.Info);
                            }
                            return;
                        }

                        if (isSilentAuto)
                        {
                            // 静默检测绝不主动弹窗打扰，统一由面板右侧绿色小方块展示
                            _lastNotifiedVer = latestVer;
                            return;
                        }
                        _lastNotifiedVer = latestVer;

                        DialogResult dr = MessageBox.Show(
                            "发现新版本 v" + latestVer + "（当前版本 v" + curVer + "）！\n\n是否立即自动下载并无损覆盖升级？\n（升级会自动保留您本地加密保存的所有机场账号与配置）",
                            "AirportManager 发现新版本",
                            MessageBoxButtons.YesNo,
                            MessageBoxIcon.Information
                        );
                        if (dr == DialogResult.Yes)
                        {
                            if (_trayIcon != null)
                            {
                                _trayIcon.ShowBalloonTip(3500, "正在下载更新", "正在后台高速下载 v" + latestVer + " 安装包，完成后将自动开始升级...", ToolTipIcon.Info);
                            }
                            wc.UploadString("http://127.0.0.1:" + _port + "/api/update/install", "POST", "{}");
                        }
                    }
                }
                catch (Exception ex)
                {
                    if (!isSilentAuto && _trayIcon != null)
                    {
                        _trayIcon.ShowBalloonTip(3000, "更新请求异常", ex.Message, ToolTipIcon.Warning);
                    }
                }
            });
        }

        private static bool IsAutoStartEnabled()
        {
            try
            {
                using (RegistryKey key = Registry.CurrentUser.OpenSubKey(RegRunKey, false))
                {
                    return key != null && key.GetValue(RegValueName) != null;
                }
            }
            catch
            {
                return false;
            }
        }

        private static void SetAutoStart(bool enable)
        {
            try
            {
                using (RegistryKey key = Registry.CurrentUser.OpenSubKey(RegRunKey, true))
                {
                    if (key == null) return;
                    if (enable)
                    {
                        key.SetValue(RegValueName, "\"" + Application.ExecutablePath + "\" --silent");
                    }
                    else
                    {
                        key.DeleteValue(RegValueName, false);
                    }
                }
            }
            catch { }
        }

        private static void Cleanup()
        {
            try
            {
                if (_autoUpdateTimer != null)
                {
                    _autoUpdateTimer.Dispose();
                    _autoUpdateTimer = null;
                }
            }
            catch { }

            try
            {
                if (_trayIcon != null)
                {
                    _trayIcon.Visible = false;
                    _trayIcon.Dispose();
                    _trayIcon = null;
                }
            }
            catch { }

            try
            {
                if (_nodeProcess != null && !_nodeProcess.HasExited)
                {
                    _nodeProcess.Kill();
                    _nodeProcess.WaitForExit(2000);
                }
            }
            catch { }
        }
    }
}
