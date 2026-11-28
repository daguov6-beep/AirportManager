using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Net.Sockets;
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
                        OpenDashboard();
                    }
                    return;
                }

                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);

                string exePath = Application.ExecutablePath;
                string exeDir = Path.GetDirectoryName(exePath);

                string appDir = Path.Combine(exeDir, "app");
                string serverScript = Path.Combine(appDir, "server.mjs");
                if (!File.Exists(serverScript))
                {
                    appDir = exeDir;
                    serverScript = Path.Combine(appDir, "server.mjs");
                }

                if (!File.Exists(serverScript))
                {
                    MessageBox.Show(
                        "未找到核心文件 server.mjs，请重新解压完整压缩包或重新安装 AirportManager。",
                        "AirportManager 启动失败",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Error
                    );
                    return;
                }

                string nodeExe = ResolveNodeExe(exeDir, appDir);
                if (string.IsNullOrEmpty(nodeExe))
                {
                    MessageBox.Show(
                        "未找到内置运行环境 (runtime\\node.exe)，请下载完整的 Windows 安装版或便携免装版。",
                        "AirportManager 启动失败",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Error
                    );
                    return;
                }

                if (!IsPortListening(_port))
                {
                    StartNodeServer(nodeExe, serverScript, appDir);
                    WaitForPort(_port, 7000);
                }

                InitTrayIcon();

                if (!silentStart)
                {
                    OpenDashboard();
                    _trayIcon.ShowBalloonTip(
                        2500,
                        "AirportManager 已启动",
                        "软件已在右下角托盘静默运行，双击托盘图标可随时打开管理面板。",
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

        private static void StartNodeServer(string nodeExe, string serverScript, string workingDir)
        {
            try
            {
                ProcessStartInfo psi = new ProcessStartInfo
                {
                    FileName = nodeExe,
                    Arguments = "\"" + serverScript + "\"",
                    WorkingDirectory = workingDir,
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    WindowStyle = ProcessWindowStyle.Hidden
                };
                _nodeProcess = Process.Start(psi);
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

        private static void InitTrayIcon()
        {
            ContextMenuStrip menu = new ContextMenuStrip();

            ToolStripMenuItem openItem = new ToolStripMenuItem("🌐 打开管理面板");
            openItem.Font = new Font(openItem.Font, FontStyle.Bold);
            openItem.Click += (s, e) => OpenDashboard();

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

            _autoStartItem = new ToolStripMenuItem("🚀 开机自动启动");
            _autoStartItem.CheckOnClick = true;
            _autoStartItem.Checked = IsAutoStartEnabled();
            _autoStartItem.Click += (s, e) => SetAutoStart(_autoStartItem.Checked);

            ToolStripMenuItem checkUpdateItem = new ToolStripMenuItem("🔄 检查软件更新");
            checkUpdateItem.Click += (s, e) => CheckForUpdatesFromTray();

            ToolStripMenuItem exitItem = new ToolStripMenuItem("🛑 退出 AirportManager");
            exitItem.Click += (s, e) =>
            {
                Cleanup();
                Application.Exit();
            };

            menu.Items.Add(openItem);
            menu.Items.Add(copySubItem);
            menu.Items.Add(checkUpdateItem);
            menu.Items.Add(_autoStartItem);
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add(exitItem);

            Icon icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath) ?? SystemIcons.Shield;
            _trayIcon = new NotifyIcon
            {
                Icon = icon,
                Text = "AirportManager 机场聚合管家 (运行中)",
                ContextMenuStrip = menu,
                Visible = true
            };
            _trayIcon.DoubleClick += (s, e) => OpenDashboard();
        }

        private static void OpenDashboard()
        {
            try
            {
                Process.Start(new ProcessStartInfo
                {
                    FileName = "http://127.0.0.1:" + _port,
                    UseShellExecute = true
                });
            }
            catch { }
        }

        private static string ExtractJsonStr(string json, string key)
        {
            Match m = Regex.Match(json ?? "", "\"" + Regex.Escape(key) + "\"\\s*:\\s*\"([^\"]*)\"");
            return m.Success ? m.Groups[1].Value : "";
        }

        private static void CheckForUpdatesFromTray()
        {
            if (_trayIcon != null)
            {
                _trayIcon.ShowBalloonTip(1800, "AirportManager", "正在连接 GitHub 检查是否有新版本...", ToolTipIcon.Info);
            }
            ThreadPool.QueueUserWorkItem(_ =>
            {
                try
                {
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
                            if (_trayIcon != null)
                            {
                                _trayIcon.ShowBalloonTip(3000, "检查更新失败", err, ToolTipIcon.Warning);
                            }
                            return;
                        }

                        if (!hasUpdate)
                        {
                            if (_trayIcon != null)
                            {
                                _trayIcon.ShowBalloonTip(2500, "已是最新版本", "当前版本 v" + curVer + " 已是最新正式版！", ToolTipIcon.Info);
                            }
                            return;
                        }

                        DialogResult dr = MessageBox.Show(
                            "发现新版本 v" + latestVer + "（当前版本 v" + curVer + "）！\n\n是否立即自动下载并安装更新？\n（升级会自动保留您本地加密保存的所有机场账号与配置）",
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
                    if (_trayIcon != null)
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
