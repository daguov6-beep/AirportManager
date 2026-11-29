import Cocoa
import Foundation

class AppDelegate: NSObject, NSApplicationDelegate {
    var statusItem: NSStatusItem!
    var nodeProcess: Process?
    let panelURL = "http://127.0.0.1:25599"

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.setActivationPolicy(.accessory)

        if isPortOpen(port: 25599) {
            openControlPanel()
            NSApp.terminate(nil)
            return
        }

        setupMenuBar()
        startNodeServer()

        DispatchQueue.global(qos: .userInitiated).async {
            for _ in 0..<40 {
                if self.isPortOpen(port: 25599) {
                    DispatchQueue.main.async { self.openControlPanel() }
                    return
                }
                Thread.sleep(forTimeInterval: 0.25)
            }
            DispatchQueue.main.async { self.openControlPanel() }
        }
    }

    func applicationWillTerminate(_ notification: Notification) {
        if let p = nodeProcess, p.isRunning {
            p.terminate()
        }
    }

    func createShieldIcon() -> NSImage {
        let size = NSSize(width: 18, height: 18)
        let img = NSImage(size: size)
        img.lockFocus()
        let path = NSBezierPath()
        path.move(to: NSPoint(x: 9, y: 16.5))
        path.line(to: NSPoint(x: 15.5, y: 14.0))
        path.line(to: NSPoint(x: 15.5, y: 8.5))
        path.curve(to: NSPoint(x: 9, y: 1.5), controlPoint1: NSPoint(x: 15.5, y: 4.5), controlPoint2: NSPoint(x: 12.2, y: 2.3))
        path.curve(to: NSPoint(x: 2.5, y: 8.5), controlPoint1: NSPoint(x: 5.8, y: 2.3), controlPoint2: NSPoint(x: 2.5, y: 4.5))
        path.line(to: NSPoint(x: 2.5, y: 14.0))
        path.close()
        NSColor.labelColor.setStroke()
        path.lineWidth = 1.6
        path.stroke()

        let dot = NSBezierPath(ovalIn: NSRect(x: 7.2, y: 7.2, width: 3.6, height: 3.6))
        NSColor.labelColor.setFill()
        dot.fill()
        img.unlockFocus()
        img.isTemplate = true
        return img
    }

    func setupMenuBar() {
        statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        if let btn = statusItem.button {
            btn.image = createShieldIcon()
            btn.toolTip = "AirportManager — 多机场订阅聚合管家"
        }

        let menu = NSMenu()
        menu.addItem(NSMenuItem(title: "🛡️ 打开 AirportManager 控制面板", action: #selector(openControlPanel), keyEquivalent: "o"))
        menu.addItem(NSMenuItem(title: "📋 复制统一订阅链接", action: #selector(copySubUrl), keyEquivalent: "c"))
        menu.addItem(NSMenuItem(title: "🔄 立即全量同步所有机场", action: #selector(triggerSyncAll), keyEquivalent: "r"))
        menu.addItem(NSMenuItem.separator())
        menu.addItem(NSMenuItem(title: "🔍 检查软件更新", action: #selector(checkUpdates), keyEquivalent: "u"))
        menu.addItem(NSMenuItem(title: "📂 打开本地数据目录", action: #selector(openDataDir), keyEquivalent: ""))
        menu.addItem(NSMenuItem.separator())
        menu.addItem(NSMenuItem(title: "❌ 退出 AirportManager", action: #selector(quitApp), keyEquivalent: "q"))
        statusItem.menu = menu
    }

    func getDataDir() -> String {
        let fm = FileManager.default
        let appSupport = fm.urls(for: .applicationSupportDirectory, in: .userDomainMask).first!
        let dir = appSupport.appendingPathComponent("AirportManager", isDirectory: true)
        try? fm.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir.path
    }

    func startNodeServer() {
        guard let resDir = Bundle.main.resourcePath else { return }
        let appDir = (resDir as NSString).appendingPathComponent("app")
        let nodeBin = (appDir as NSString).appendingPathComponent("runtime/node")
        let serverJs = (appDir as NSString).appendingPathComponent("server.mjs")

        let proc = Process()
        proc.executableURL = URL(fileURLWithPath: nodeBin)
        proc.arguments = [serverJs]
        proc.currentDirectoryURL = URL(fileURLWithPath: appDir)
        var env = ProcessInfo.processInfo.environment
        env["AIRPORT_MANAGER_DATA_DIR"] = getDataDir()
        proc.environment = env
        proc.standardOutput = FileHandle.nullDevice
        proc.standardError = FileHandle.nullDevice

        do {
            try proc.run()
            self.nodeProcess = proc
        } catch {
            let alert = NSAlert()
            alert.messageText = "启动 AirportManager 失败"
            alert.informativeText = error.localizedDescription
            alert.runModal()
        }
    }

    func isPortOpen(port: UInt16) -> Bool {
        let sock = socket(AF_INET, SOCK_STREAM, 0)
        if sock < 0 { return false }
        defer { close(sock) }
        var addr = sockaddr_in()
        addr.sin_family = sa_family_t(AF_INET)
        addr.sin_port = port.bigEndian
        inet_pton(AF_INET, "127.0.0.1", &addr.sin_addr)
        let res = withUnsafePointer(to: &addr) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                connect(sock, $0, socklen_t(MemoryLayout<sockaddr_in>.size))
            }
        }
        return res == 0
    }

    @objc func openControlPanel() {
        let chromePaths = [
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
            "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
        ]
        for bin in chromePaths {
            if FileManager.default.isExecutableFile(atPath: bin) {
                let p = Process()
                p.executableURL = URL(fileURLWithPath: bin)
                p.arguments = ["--app=\(panelURL)", "--window-size=1260,840"]
                try? p.run()
                return
            }
        }
        if let url = URL(string: panelURL) {
            NSWorkspace.shared.open(url)
        }
    }

    @objc func copySubUrl() {
        let pb = NSPasteboard.general
        pb.clearContents()
        pb.setString("\(panelURL)/sub", forType: .string)
    }

    @objc func triggerSyncAll() {
        guard let url = URL(string: "\(panelURL)/api/sync-all") else { return }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        URLSession.shared.dataTask(with: req).resume()
    }

    @objc func checkUpdates() {
        openControlPanel()
        guard let url = URL(string: "\(panelURL)/api/update/check") else { return }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        URLSession.shared.dataTask(with: req).resume()
    }

    @objc func openDataDir() {
        NSWorkspace.shared.open(URL(fileURLWithPath: getDataDir()))
    }

    @objc func quitApp() {
        if let p = nodeProcess, p.isRunning {
            p.terminate()
        }
        NSApp.terminate(nil)
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.run()
