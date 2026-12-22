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
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace AirportManagerLauncher
{
    internal static class NativeWebViewHost
    {
        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);

        private const int DWMWA_USE_IMMERSIVE_DARK_MODE = 20;

        private static Form _form;
        private static WebView2 _webView;
        private static System.Windows.Forms.Timer _themeTimer;
        private static bool _forceExit = false;
        private static bool _hideTipShown = false;
        private static int _lastDark = -1;

        private static void ApplyNativeTitlebarTheme(int isDark)
        {
            if (_form == null || _form.IsDisposed || isDark == _lastDark) return;
            _lastDark = isDark;
            try
            {
                DwmSetWindowAttribute(_form.Handle, DWMWA_USE_IMMERSIVE_DARK_MODE, ref isDark, sizeof(int));
                _form.BackColor = isDark == 1 ? Color.FromArgb(17, 19, 24) : Color.FromArgb(242, 244, 248);
            }
            catch { }
        }

        private static async void SuspendWebViewForLowMemory()
        {
            try
            {
                if (_webView == null || _webView.IsDisposed) return;
                _webView.Visible = false;
                if (_webView.CoreWebView2 != null)
                {
                    _webView.CoreWebView2.MemoryUsageTargetLevel = CoreWebView2MemoryUsageTargetLevel.Low;
                    await _webView.CoreWebView2.TrySuspendAsync();
                }
            }
            catch { }
        }

        private static void ResumeWebViewIfSuspended()
        {
            try
            {
                if (_webView == null || _webView.IsDisposed) return;
                if (!_webView.Visible) _webView.Visible = true;
            }
            catch { }
        }

        public static bool IsCreated
        {
            get { return _form != null && !_form.IsDisposed; }
        }

        public static void ShowOrFocus(string targetUrl, string dataDir, Icon appIcon, Action onFirstHide, Action onFallback)
        {
            if (_form != null && !_form.IsDisposed)
            {
                ResumeWebViewIfSuspended();
                if (!_form.Visible) _form.Show();
                if (_form.WindowState == FormWindowState.Minimized) _form.WindowState = FormWindowState.Normal;
                _form.Activate();
                return;
            }

            float dpiScale = 1.0f;
            try
            {
                using (Graphics g = Graphics.FromHwnd(IntPtr.Zero))
                {
                    dpiScale = Math.Max(1.0f, g.DpiX / 96.0f);
                }
            }
            catch { }

            _form = new Form
            {
                Text = "AirportManager — 多机场全自动聚合管家",
                Icon = appIcon,
                Width = (int)Math.Round(1360 * dpiScale),
                Height = (int)Math.Round(880 * dpiScale),
                MinimumSize = new Size((int)Math.Round(920 * dpiScale), (int)Math.Round(620 * dpiScale)),
                StartPosition = FormStartPosition.CenterScreen,
                BackColor = Color.FromArgb(242, 244, 248)
            };

            _webView = new WebView2
            {
                Dock = DockStyle.Fill,
                DefaultBackgroundColor = Color.FromArgb(242, 244, 248)
            };
            _form.Controls.Add(_webView);

            _form.Resize += (s, e) =>
            {
                if (_form == null || _form.IsDisposed) return;
                if (_form.WindowState == FormWindowState.Minimized)
                {
                    SuspendWebViewForLowMemory();
                }
                else if (_form.Visible)
                {
                    ResumeWebViewIfSuspended();
                }
            };

            _form.FormClosing += (s, e) =>
            {
                if (!_forceExit && e.CloseReason == CloseReason.UserClosing)
                {
                    // 羽量级小插件模式：点 X 关闭到托盘时彻底销毁 WebView2 进程树（托盘后台 0 MB WebView2 / 0% CPU），再次点托盘秒开！
                    try
                    {
                        if (_webView != null && !_webView.IsDisposed)
                        {
                            _webView.Dispose();
                        }
                    }
                    catch { }
                    _webView = null;
                    _form = null;
                    _lastDark = -1;
                    try { GC.Collect(); } catch { }
                    if (!_hideTipShown)
                    {
                        _hideTipShown = true;
                        if (onFirstHide != null) onFirstHide();
                    }
                }
            };

            _form.Shown += async (s, e) =>
            {
                try
                {
                    string userDataDir = Path.Combine(dataDir, "webview2-profile");
                    Directory.CreateDirectory(userDataDir);
                    var envOpts = new CoreWebView2EnvironmentOptions(
                        "--disable-gpu " +
                        "--disable-gpu-compositing " +
                        "--disable-gpu-shader-disk-cache " +
                        "--js-flags=--max-old-space-size=64 " +
                        "--renderer-process-limit=1 " +
                        "--disable-background-networking " +
                        "--disable-default-apps " +
                        "--disable-extensions " +
                        "--disable-sync " +
                        "--disable-component-update " +
                        "--disable-speech-api " +
                        "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,Translate,OptimizationHints"
                    );
                    CoreWebView2Environment env = await CoreWebView2Environment.CreateAsync(null, userDataDir, envOpts);
                    await _webView.EnsureCoreWebView2Async(env);

                    _webView.CoreWebView2.MemoryUsageTargetLevel = CoreWebView2MemoryUsageTargetLevel.Low;

                    CoreWebView2Settings settings = _webView.CoreWebView2.Settings;
                    settings.AreDefaultContextMenusEnabled = false;
                    settings.AreDevToolsEnabled = true;
                    settings.IsStatusBarEnabled = false;
                    settings.IsZoomControlEnabled = true;
                    settings.IsBuiltInErrorPageEnabled = false;
                    settings.IsPasswordAutosaveEnabled = false;
                    settings.IsGeneralAutofillEnabled = false;

                    _webView.CoreWebView2.NewWindowRequested += (ws, we) =>
                    {
                        we.Handled = true;
                        if (!string.IsNullOrEmpty(we.Uri))
                        {
                            try { Process.Start(new ProcessStartInfo { FileName = we.Uri, UseShellExecute = true }); } catch { }
                        }
                    };

                    _webView.CoreWebView2.NavigationStarting += (ws, we) =>
                    {
                        string uri = we.Uri ?? "";
                        if (!string.IsNullOrEmpty(uri) &&
                            !uri.StartsWith("http://127.0.0.1:", StringComparison.OrdinalIgnoreCase) &&
                            !uri.StartsWith("http://localhost:", StringComparison.OrdinalIgnoreCase) &&
                            !uri.StartsWith("about:", StringComparison.OrdinalIgnoreCase) &&
                            !uri.StartsWith("data:", StringComparison.OrdinalIgnoreCase) &&
                            !uri.StartsWith("blob:", StringComparison.OrdinalIgnoreCase))
                        {
                            we.Cancel = true;
                            try { Process.Start(new ProcessStartInfo { FileName = uri, UseShellExecute = true }); } catch { }
                        }
                    };

                    _webView.CoreWebView2.WebMessageReceived += (ws, we) =>
                    {
                        try
                        {
                            string msg = we.TryGetWebMessageAsString() ?? "";
                            if (msg.StartsWith("theme:", StringComparison.OrdinalIgnoreCase))
                            {
                                int isDark = (msg.Contains("dark") || msg.Contains("amoled")) ? 1 : 0;
                                ApplyNativeTitlebarTheme(isDark);
                            }
                        }
                        catch { }
                    };

                    _webView.CoreWebView2.NavigationCompleted += async (ws, we) =>
                    {
                        if (_form == null || _form.IsDisposed || _webView == null || _webView.CoreWebView2 == null) return;
                        try
                        {
                            string mode = await _webView.CoreWebView2.ExecuteScriptAsync("document.documentElement.getAttribute('data-fl-mode') || 'light'");
                            int isDark = (mode != null && (mode.Contains("dark") || mode.Contains("amoled"))) ? 1 : 0;
                            ApplyNativeTitlebarTheme(isDark);
                        }
                        catch { }
                    };

                    _webView.CoreWebView2.Navigate(targetUrl);
                }
                catch
                {
                    try
                    {
                        _forceExit = true;
                        if (_form != null && !_form.IsDisposed) _form.Close();
                        _form = null;
                        _webView = null;
                        _forceExit = false;
                    }
                    catch { }
                    if (onFallback != null) onFallback();
                }
            };

            _form.Show();
            _form.Activate();
        }

        public static void DisposeHost()
        {
            _forceExit = true;
            try
            {
                if (_themeTimer != null)
                {
                    _themeTimer.Stop();
                    _themeTimer.Dispose();
                    _themeTimer = null;
                }
            }
            catch { }
            try
            {
                if (_form != null && !_form.IsDisposed)
                {
                    _form.Close();
                    _form.Dispose();
                    _form = null;
                }
            }
            catch { }
            _webView = null;
        }
    }

    internal static class Program
    {
        private const string RegRunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
        private const string RegValueName = "AirportManagerApp";
        private static int _port = 25599;
        private static Process _nodeProcess;
        private static NotifyIcon _trayIcon;
        private static Icon _appIcon;
        private static ToolStripMenuItem _autoStartItem;
        private static System.Threading.Timer _autoUpdateTimer;
        private static string _lastNotifiedVer = "";
        private static string _nodeExePath = "";
        private static string _serverScriptPath = "";
        private static string _appDirPath = "";
        private static SynchronizationContext _uiContext;
        private static EventWaitHandle _activateEvent;
        private static volatile bool _exiting = false;

        [DllImport("user32.dll")]
        private static extern bool SetProcessDPIAware();

        [DllImport("shcore.dll")]
        private static extern int SetProcessDpiAwareness(int awareness);

        [STAThread]
        private static void Main(string[] args)
        {
            try { SetProcessDpiAwareness(2); } catch { try { SetProcessDPIAware(); } catch { } }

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

            string activateEventName = "Local\\AirportManager_Activate_" + _port;
            bool createdNew;
            using (Mutex mutex = new Mutex(true, "Local\\AirportManager_Launcher_Mutex_" + _port, out createdNew))
            {
                if (!createdNew)
                {
                    if (!silentStart)
                    {
                        bool signaled = false;
                        try
                        {
                            using (EventWaitHandle ev = EventWaitHandle.OpenExisting(activateEventName))
                            {
                                ev.Set();
                                signaled = true;
                            }
                        }
                        catch { }
                        if (!signaled)
                        {
                            OpenFallbackAppWindow();
                        }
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
                _appIcon = CreateNativeTrayIcon();
                InitTrayIcon();

                // Hidden control to establish WinForms SynchronizationContext even before any Form is shown
                Control marshalControl = new Control();
                IntPtr unusedHandle = marshalControl.Handle;
                _uiContext = SynchronizationContext.Current ?? new WindowsFormsSynchronizationContext();

                try
                {
                    _activateEvent = new EventWaitHandle(false, EventResetMode.AutoReset, activateEventName);
                    Thread listener = new Thread(() =>
                    {
                        while (!_exiting)
                        {
                            try
                            {
                                if (_activateEvent.WaitOne(500) && !_exiting)
                                {
                                    _uiContext.Post(_ => OpenPreferredUi(), null);
                                }
                            }
                            catch
                            {
                                break;
                            }
                        }
                    });
                    listener.IsBackground = true;
                    listener.Start();
                }
                catch { }

                // 启动 12 秒后自动静默检测一次更新，之后每 6 小时自动检测一次（绝不弹窗）
                _autoUpdateTimer = new System.Threading.Timer(
                    _ => CheckForUpdatesFromTray(true),
                    null,
                    12000,
                    6 * 60 * 60 * 1000
                );

                if (!silentStart)
                {
                    OpenPreferredUi();
                }

                Application.Run();
                Cleanup();
                try { marshalControl.Dispose(); } catch { }
            }
        }

        private static string ResolveDataDir()
        {
            string envData = Environment.GetEnvironmentVariable("AIRPORT_MANAGER_DATA_DIR");
            return !string.IsNullOrEmpty(envData) ? Path.GetFullPath(envData) : Path.Combine(_appDirPath, "data");
        }

        private static string ReadUiLaunchMode()
        {
            try
            {
                string modeFile = Path.Combine(ResolveDataDir(), "ui-launch-mode.txt");
                if (File.Exists(modeFile))
                {
                    string val = File.ReadAllText(modeFile, Encoding.UTF8).Trim().ToLowerInvariant();
                    if (val == "browser") return "browser";
                }
            }
            catch { }
            return "window";
        }

        private static void OpenPreferredUi()
        {
            if (ReadUiLaunchMode() == "browser")
            {
                OpenInDefaultBrowser();
            }
            else
            {
                OpenNativeWindow();
            }
        }

        private static void OpenInDefaultBrowser()
        {
            EnsureBackendRunning();
            try
            {
                Process.Start(new ProcessStartInfo { FileName = "http://127.0.0.1:" + _port, UseShellExecute = true });
            }
            catch { }
        }

        private static void OpenNativeWindow()
        {
            EnsureBackendRunning();
            string url = "http://127.0.0.1:" + _port;
            try
            {
                NativeWebViewHost.ShowOrFocus(
                    url,
                    ResolveDataDir(),
                    _appIcon ?? SystemIcons.Shield,
                    () =>
                    {
                        try
                        {
                            if (_trayIcon != null)
                            {
                                _trayIcon.ShowBalloonTip(
                                    2200,
                                    "AirportManager 已最小化到托盘",
                                    "关闭窗口不会退出软件，后台持续守护订阅，双击托盘图标可 0 秒唤出。",
                                    ToolTipIcon.Info
                                );
                            }
                        }
                        catch { }
                    },
                    () => OpenFallbackAppWindow()
                );
            }
            catch
            {
                OpenFallbackAppWindow();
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
                string dataDir = ResolveDataDir();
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
                if (title.Contains("多机场账号保险箱") || title.Contains("AirportManager"))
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
                    using (SolidBrush bg = new SolidBrush(Color.FromArgb(255, 3, 169, 244)))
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

        private static void OpenFallbackAppWindow()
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
                        Arguments = "--app=" + url + " --new-window --window-size=1360,880",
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

            ToolStripMenuItem openItem = new ToolStripMenuItem("🖥️ 打开独立软件窗口");
            openItem.Font = new Font(openItem.Font, FontStyle.Bold);
            openItem.Click += (s, e) => OpenNativeWindow();

            ToolStripMenuItem openBrowserItem = new ToolStripMenuItem("🌐 在默认浏览器中打开");
            openBrowserItem.Click += (s, e) => OpenInDefaultBrowser();

            ToolStripMenuItem copySubItem = new ToolStripMenuItem("📋 复制永久订阅链接");
            copySubItem.Click += (s, e) =>
            {
                string subUrl = "http://127.0.0.1:" + _port + "/sub";
                try { Clipboard.SetText(subUrl); } catch { }
                _trayIcon.ShowBalloonTip(
                    2200,
                    "已复制订阅链接",
                    subUrl + "\n直接粘贴到代理客户端即可！",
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

            _trayIcon = new NotifyIcon
            {
                Icon = _appIcon ?? CreateNativeTrayIcon(),
                Text = "AirportManager 机场聚合管家 (后台守护中 · 双击打开)",
                ContextMenuStrip = menu,
                Visible = true
            };
            _trayIcon.DoubleClick += (s, e) => OpenPreferredUi();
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
                            // 静默检测绝不主动弹窗打扰，统一由面板左侧绿标按需展示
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
            _exiting = true;
            try { NativeWebViewHost.DisposeHost(); } catch { }
            try
            {
                if (_activateEvent != null)
                {
                    _activateEvent.Set();
                    _activateEvent.Dispose();
                    _activateEvent = null;
                }
            }
            catch { }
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
