using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net.Sockets;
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

            ToolStripMenuItem exitItem = new ToolStripMenuItem("🛑 退出 AirportManager");
            exitItem.Click += (s, e) =>
            {
                Cleanup();
                Application.Exit();
            };

            menu.Items.Add(openItem);
            menu.Items.Add(copySubItem);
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
