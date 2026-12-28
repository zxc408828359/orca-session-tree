import AppKit
import WebKit
import Darwin

let orcaID = "com.stablyai.orca"
let request = Notification.Name("local.session-tree.companion.present")
let givenBot = CommandLine.arguments.count == 3 && CommandLine.arguments[1] == "--bot" ? CommandLine.arguments[2] : ""
func valid(_ s: String) -> Bool {
    s.range(of: "^[a-zA-Z0-9][a-zA-Z0-9_:.-]{0,159}$", options: .regularExpression) != nil
}
let chosen = valid(givenBot) ? givenBot : ""
func ready() {
    if !chosen.isEmpty { FileHandle.standardOutput.write(Data("ready\n".utf8)) }
}

func parseHexColor(_ raw: String?) -> NSColor? {
    guard var s = raw?.trimmingCharacters(in: .whitespacesAndNewlines), s.hasPrefix("#") else { return nil }
    s.removeFirst()
    if s.count == 3 {
        s = s.map { "\($0)\($0)" }.joined()
    }
    guard s.count == 6 || s.count == 8, let value = UInt64(s, radix: 16) else { return nil }
    let r, g, b, a: CGFloat
    if s.count == 6 {
        r = CGFloat((value >> 16) & 0xff) / 255.0
        g = CGFloat((value >> 8) & 0xff) / 255.0
        b = CGFloat(value & 0xff) / 255.0
        a = 1.0
    } else {
        r = CGFloat((value >> 24) & 0xff) / 255.0
        g = CGFloat((value >> 16) & 0xff) / 255.0
        b = CGFloat((value >> 8) & 0xff) / 255.0
        a = CGFloat(value & 0xff) / 255.0
    }
    return NSColor(srgbRed: r, green: g, blue: b, alpha: a)
}

// Single instance per login. No global mouse hooks, network listener or
// accessibility permission. An existing panel is brought back on another tap.
let directory = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("local.session-tree")
try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
let fd = open(directory.appendingPathComponent("panel.lock").path, O_CREAT | O_RDWR | O_NOFOLLOW, 0o600)
guard fd >= 0 else { exit(1) }
if flock(fd, LOCK_EX | LOCK_NB) != 0 {
    guard errno == EWOULDBLOCK else { exit(2) }
    DistributedNotificationCenter.default().postNotificationName(request, object: chosen, userInfo: nil, deliverImmediately: true)
    ready()
    exit(0)
}
_ = fcntl(fd, F_SETFD, FD_CLOEXEC)

final class Rail: NSPanel {
    override var canBecomeKey: Bool { true }
    override func performKeyEquivalent(with event: NSEvent) -> Bool {
        if event.modifierFlags.intersection(.deviceIndependentFlagsMask) == .command {
            let key = event.charactersIgnoringModifiers ?? ""
            if key == "w" { performClose(nil); return true }
            let actions = ["a": "selectAll:", "c": "copy:", "v": "paste:", "x": "cut:", "z": "undo:"]
            if let sel = actions[key] { return NSApp.sendAction(Selector(sel), to: nil, from: self) }
        }
        return super.performKeyEquivalent(with: event)
    }
}

final class BannerOverlay: NSObject, WKNavigationDelegate, WKScriptMessageHandler {
    private let width: CGFloat = 452
    private var win: NSPanel!
    private var web: WKWebView!
    private var loaded = false
    private var queued: [[String: Any]] = []
    private var lastTheme: [String: Any]?
    private var lastSoundAt: TimeInterval = 0
    private var currentHeight: CGFloat = 160
    private let resources: URL
    weak var anchorPanel: NSPanel?
    var onOpen: ((String, String, String) -> Void)?

    init(resources: URL) {
        self.resources = resources
        super.init()
        let cfg = WKWebViewConfiguration()
        cfg.websiteDataStore = .nonPersistent()
        cfg.userContentController.add(self, name: "banner")
        web = WKWebView(frame: NSRect(x: 0, y: 0, width: width, height: currentHeight), configuration: cfg)
        web.navigationDelegate = self
        web.setValue(false, forKey: "drawsBackground")
        web.underPageBackgroundColor = .clear

        win = NSPanel(contentRect: web.frame, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        win.isOpaque = false
        win.backgroundColor = .clear
        win.hasShadow = false
        win.level = NSWindow.Level(rawValue: Int(CGWindowLevelForKey(.floatingWindow)) + 2)
        win.hidesOnDeactivate = false
        win.isReleasedWhenClosed = false
        win.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
        win.contentView = web
        load()
    }

    private func load() {
        loaded = false
        guard let html = try? String(contentsOf: resources.appendingPathComponent("banner.html"), encoding: .utf8) else { return }
        web.loadHTMLString(html, baseURL: nil)
    }

    func targetScreen() -> NSScreen {
        if let s = anchorPanel?.screen { return s }
        let app = NSRunningApplication.runningApplications(withBundleIdentifier: orcaID).first
        let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
        let top = NSScreen.screens.first?.frame.maxY ?? 0
        if let pid = app?.processIdentifier,
           let rect = windows.compactMap({ info -> NSRect? in
               guard info[kCGWindowOwnerPID as String] as? Int32 == pid,
                     let b = info[kCGWindowBounds as String] as? [String: CGFloat],
                     let x = b["X"], let y = b["Y"], let w = b["Width"], let h = b["Height"], w > 450, h > 350 else { return nil }
               return NSRect(x: x, y: top - y - h, width: w, height: h)
           }).first,
           let screen = NSScreen.screens.first(where: { $0.frame.contains(NSPoint(x: rect.midX, y: rect.midY)) }) {
            return screen
        }
        let mouse = NSEvent.mouseLocation
        if let screen = NSScreen.screens.first(where: { $0.frame.contains(mouse) }) { return screen }
        return NSScreen.main ?? NSScreen.screens[0]
    }

    private func positionWindow(height: CGFloat) {
        let frame = targetScreen().visibleFrame
        let clamped = min(max(80, height), max(160, frame.height - 24))
        currentHeight = clamped
        let rect = NSRect(x: frame.maxX - width - 6, y: frame.maxY - clamped - 6, width: width, height: clamped)
        win.setFrame(rect, display: true)
    }

    func updateTheme(_ state: [String: Any]?) {
        guard let state = state else { return }
        lastTheme = state
        let mode = state["mode"] as? String ?? "system"
        if mode == "light" { win.appearance = NSAppearance(named: .aqua) }
        else if mode == "dark" { win.appearance = NSAppearance(named: .darkAqua) }
        else { win.appearance = nil }
        if loaded {
            web.callAsyncJavaScript("window.__applyBannerTheme && window.__applyBannerTheme(state)", arguments: ["state": state], in: nil, in: .page, completionHandler: nil)
        }
    }

    func show(_ payload: [String: Any], appearanceState: [String: Any]?) {
        if let st = appearanceState { updateTheme(st) }
        let kind = payload["kind"] as? String ?? "completed"
        let sound = payload["sound"] as? Bool ?? true
        if sound {
            let now = Date.timeIntervalSinceReferenceDate
            if now - lastSoundAt > 1.2 {
                lastSoundAt = now
                let soundName = kind == "need" ? "Submarine" : kind == "failed" ? "Basso" : "Glass"
                NSSound(named: NSSound.Name(soundName))?.play()
            }
        }
        if !loaded {
            queued.append(payload)
            return
        }
        deliver(payload)
    }

    private func deliver(_ payload: [String: Any]) {
        positionWindow(height: currentHeight)
        win.alphaValue = 1.0
        win.orderFrontRegardless()
        web.callAsyncJavaScript("window.__pushBanner && window.__pushBanner(payload)", arguments: ["payload": payload], in: nil, in: .page, completionHandler: nil)
    }

    func dismissAll() {
        queued.removeAll()
        if loaded {
            web.evaluateJavaScript("window.__dismissAllBanners && window.__dismissAllBanners()", completionHandler: nil)
        }
        win.orderOut(nil)
    }

    func cleanup() {
        dismissAll()
        web.configuration.userContentController.removeScriptMessageHandler(forName: "banner")
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(action.request.url?.absoluteString == "about:blank" && action.targetFrame?.isMainFrame == true ? .allow : .cancel)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        loaded = true
        if let st = lastTheme { updateTheme(st) }
        if !queued.isEmpty {
            let batch = queued
            queued.removeAll()
            for item in batch { deliver(item) }
        }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        load()
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], let action = body["action"] as? String else { return }
        if action == "resize", let h = body["height"] as? CGFloat {
            positionWindow(height: h)
            if !win.isVisible { win.orderFrontRegardless() }
        } else if action == "empty" {
            win.orderOut(nil)
        } else if action == "open" {
            let id = body["id"] as? String ?? ""
            let botId = body["botId"] as? String ?? ""
            let chatId = body["chatId"] as? String ?? ""
            onOpen?(botId, chatId, id)
        }
    }
}

final class Controller: NSObject, NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate, WKScriptMessageHandlerWithReply {
    var panel: Rail!
    var web: WKWebView!
    var loaded = false
    var desired = chosen
    var node: Process?
    var output: FileHandle?
    var input: FileHandle?
    var partial = Data()
    var pending = [Int: (Any?, String?) -> Void]()
    var seq = 0
    var terminating = false
    var appearanceState: [String: Any]?
    var appearanceObserver: NSKeyValueObservation?
    var banners: BannerOverlay!
    let defaults = UserDefaults.standard
    let resources = Bundle.main.resourceURL!

    func frame() -> NSRect {
        let app = NSRunningApplication.runningApplications(withBundleIdentifier: orcaID).first
        let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
        let top = NSScreen.screens.first?.frame.maxY ?? 0
        let target = windows.compactMap { info -> NSRect? in
            guard let pid = app?.processIdentifier, info[kCGWindowOwnerPID as String] as? Int32 == pid,
                  let b = info[kCGWindowBounds as String] as? [String: CGFloat],
                  let x = b["X"], let y = b["Y"], let w = b["Width"], let h = b["Height"], w > 450, h > 350 else { return nil }
            return NSRect(x: x, y: top - y - h, width: w, height: h)
        }.first
        let screen = NSScreen.screens.first(where: { s in
            guard let t = target else { return false }
            return s.frame.contains(NSPoint(x: t.midX, y: t.midY))
        }) ?? NSScreen.main!
        let limit = screen.visibleFrame
        let area = (target ?? limit).intersection(limit)
        var rect = NSRect(x: area.minX + 6, y: area.minY + 25, width: 320, height: max(400, area.height - 64))
        if let s = defaults.string(forKey: "sessiontree.bounds.v1") {
            let saved = NSRectFromString(s)
            if saved.width >= 240 && saved.height >= 320 {
                if let other = NSScreen.screens.first(where: { $0.visibleFrame.contains(NSPoint(x: saved.midX, y: saved.maxY - 12)) }) {
                    let f = other.visibleFrame
                    let w = min(saved.width, f.width), h = min(saved.height, f.height)
                    return NSRect(x: max(f.minX, min(f.maxX - w, saved.minX)), y: max(f.minY, min(f.maxY - h, saved.minY)), width: w, height: h)
                }
                rect.size = saved.size
            }
        }
        rect.size.width = min(limit.width, max(240, rect.width))
        rect.size.height = min(limit.height, max(320, rect.height))
        rect.origin.x = max(limit.minX, min(rect.minX, limit.maxX - rect.width))
        rect.origin.y = max(limit.minY, min(rect.minY, limit.maxY - rect.height))
        return rect
    }

    func applyAppearance(_ state: [String: Any]) {
        appearanceState = state
        let mode = state["mode"] as? String ?? "system"
        let isDark: Bool
        if mode == "light" {
            panel.appearance = NSAppearance(named: .aqua)
            isDark = false
        } else if mode == "dark" {
            panel.appearance = NSAppearance(named: .darkAqua)
            isDark = true
        } else {
            panel.appearance = nil
            isDark = NSApp.effectiveAppearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
        }
        let palette = state[isDark ? "dark" : "light"] as? [String: Any]
        let bgColor = parseHexColor(palette?["background"] as? String) ?? (isDark ? NSColor(srgbRed: 0.094, green: 0.094, blue: 0.106, alpha: 1) : .white)
        let chromeColor = parseHexColor(palette?["sidebar"] as? String) ?? bgColor
        panel.backgroundColor = chromeColor
        web.underPageBackgroundColor = bgColor
        banners?.updateTheme(state)
        if loaded {
            web.callAsyncJavaScript("window.__applyOrcaAppearance && window.__applyOrcaAppearance(state)", arguments: ["state": state], in: nil, in: .page, completionHandler: nil)
        }
    }

    func applicationDidFinishLaunching(_ noti: Notification) {
        NSApp.setActivationPolicy(.accessory)
        DistributedNotificationCenter.default().addObserver(self, selector: #selector(present), name: request, object: nil)
        let center = NSWorkspace.shared.notificationCenter
        center.addObserver(self, selector: #selector(activated), name: NSWorkspace.didActivateApplicationNotification, object: nil)
        center.addObserver(self, selector: #selector(terminated), name: NSWorkspace.didTerminateApplicationNotification, object: nil)
        appearanceObserver = NSApp.observe(\.effectiveAppearance, options: [.new]) { [weak self] _, _ in
            DispatchQueue.main.async {
                guard let me = self, let state = me.appearanceState, (state["mode"] as? String) == "system" else { return }
                me.applyAppearance(state)
            }
        }
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "tree")
        web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = self
        web.underPageBackgroundColor = .windowBackgroundColor
        panel = Rail(contentRect: .zero, styleMask: [.titled, .closable, .resizable, .nonactivatingPanel, .utilityWindow], backing: .buffered, defer: false)
        panel.title = "需求会话树"
        panel.titlebarAppearsTransparent = true
        panel.level = .floating
        panel.isFloatingPanel = true
        panel.hidesOnDeactivate = false
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .ignoresCycle]
        panel.isReleasedWhenClosed = false
        panel.standardWindowButton(.zoomButton)?.isHidden = true
        panel.standardWindowButton(.miniaturizeButton)?.isHidden = true
        panel.minSize = NSSize(width: 240, height: 320)
        panel.contentView = web
        panel.setFrame(frame(), display: false)
        panel.delegate = self

        banners = BannerOverlay(resources: resources)
        banners.anchorPanel = panel
        banners.onOpen = { [weak self] botId, chatId, notifId in
            self?.openFromBanner(botId: botId, chatId: chatId, notifId: notifId)
        }

        guard start() else { exit(3) }
        load()
        panel.orderFrontRegardless()
        ready()
    }

    func load() {
        loaded = false
        guard let html = try? String(contentsOf: resources.appendingPathComponent("tree.html"), encoding: .utf8) else { exit(4) }
        web.loadHTMLString(html.replacingOccurrences(of: "__INITIAL_BOT__", with: desired), baseURL: nil)
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(action.request.url?.absoluteString == "about:blank" && action.targetFrame?.isMainFrame == true ? .allow : .cancel)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        loaded = true
        if let state = appearanceState { applyAppearance(state) }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { load() }

    func resume(_ bot: String = "") {
        if !bot.isEmpty { desired = bot }
        if !NSScreen.screens.contains(where: { $0.visibleFrame.intersects(panel.frame) }) { panel.setFrame(frame(), display: false) }
        if let state = appearanceState { applyAppearance(state) }
        panel.orderFrontRegardless()
        if loaded {
            web.callAsyncJavaScript("window.treePaused=false;window.dispatchEvent(new CustomEvent('session-tree-show',{detail:bot}))", arguments: ["bot": bot], in: nil, in: .page, completionHandler: nil)
        }
    }

    @objc func present(_ n: Notification) {
        guard let b = n.object as? String, b.isEmpty || valid(b) else { return }
        resume(b)
    }

    @objc func activated(_ n: Notification) {
        guard let a = n.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication, panel != nil else { return }
        // Always-on-top: stay visible across all apps instead of hiding on deactivate.
        if a.bundleIdentifier == orcaID && !panel.isVisible { resume() }
    }

    @objc func terminated(_ n: Notification) {
        if (n.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication)?.bundleIdentifier == orcaID { NSApp.terminate(nil) }
    }

    func saveBounds() { defaults.set(NSStringFromRect(panel.frame), forKey: "sessiontree.bounds.v1") }
    func windowDidMove(_ n: Notification) { saveBounds() }
    func windowDidEndLiveResize(_ n: Notification) { saveBounds() }
    func windowWillClose(_ n: Notification) { saveBounds(); NSApp.terminate(nil) }

    func applicationWillTerminate(_ n: Notification) {
        terminating = true
        appearanceObserver?.invalidate()
        banners?.cleanup()
        try? input?.close()
        if node?.isRunning == true { node?.terminate() }
        web.configuration.userContentController.removeScriptMessageHandler(forName: "tree", contentWorld: .page)
    }

    // Internal bridge call (used when user clicks a notification banner).
    func sendBridge(name: String, body: [String: Any], completion: ((Any?, String?) -> Void)? = nil) {
        guard !terminating, pending.count < 24, start(), let pipe = input else { completion?(nil, "not available"); return }
        seq += 1; let id = seq
        do {
            var bytes = try JSONSerialization.data(withJSONObject: ["id": id, "name": name, "input": body])
            guard bytes.count < 2000000 else { completion?(nil, "too large"); return }
            bytes.append(10)
            if let cb = completion { pending[id] = cb }
            try pipe.write(contentsOf: bytes)
            if completion != nil {
                DispatchQueue.main.asyncAfter(deadline: .now() + 25) { [weak self] in self?.pending.removeValue(forKey: id)?(nil, "timeout") }
            }
        } catch {
            pending.removeValue(forKey: id)
            completion?(nil, "bridge error")
        }
    }

    func openFromBanner(botId: String, chatId: String, notifId: String) {
        if !notifId.isEmpty {
            sendBridge(name: "tree.notify.read", body: ["id": notifId])
        }
        if !botId.isEmpty && !chatId.isEmpty {
            sendBridge(name: "tree.open", body: ["bot": botId, "id": chatId]) { _, _ in
                DispatchQueue.main.async {
                    NSRunningApplication.runningApplications(withBundleIdentifier: orcaID).first?.activate()
                }
            }
        } else {
            NSRunningApplication.runningApplications(withBundleIdentifier: orcaID).first?.activate()
        }
        if loaded {
            web.callAsyncJavaScript("window.dispatchEvent(new CustomEvent('session-tree-notify-opened',{detail:info}))", arguments: ["info": ["id": notifId, "botId": botId, "chatId": chatId]], in: nil, in: .page, completionHandler: nil)
        }
    }

    // A single private pipe to our bundled bridge; only named, typed operations.
    func start() -> Bool {
        if node?.isRunning == true { return true }
        guard let path = Bundle.main.object(forInfoDictionaryKey: "TreeNode") as? String else { return false }
        let p = Process(), stdin = Pipe(), stdout = Pipe()
        p.executableURL = URL(fileURLWithPath: path)
        p.arguments = [resources.appendingPathComponent("bridge.mjs").path]
        p.environment = ["HOME": NSHomeDirectory(), "PATH": "/usr/bin:/bin:/usr/sbin:/sbin", "LANG": "en_US.UTF-8"]
        p.standardInput = stdin; p.standardOutput = stdout; p.standardError = FileHandle.nullDevice
        p.currentDirectoryURL = resources
        do { try p.run() } catch { return false }
        node = p; input = stdin.fileHandleForWriting; output = stdout.fileHandleForReading
        output?.readabilityHandler = { [weak self] handle in
            let bytes = handle.availableData
            if bytes.isEmpty { handle.readabilityHandler = nil }
            DispatchQueue.main.async {
                guard let me = self, me.output === handle else { return }
                if bytes.isEmpty {
                    me.node = nil; me.partial.removeAll()
                    let replies = me.pending; me.pending.removeAll()
                    replies.values.forEach { $0(nil, "bridge stopped") }
                } else { me.receive(bytes) }
            }
        }
        return true
    }

    func receive(_ bytes: Data) {
        partial.append(bytes)
        while let end = partial.firstIndex(of: 10) {
            let row = partial[..<end]; partial.removeSubrange(...end)
            guard let obj = try? JSONSerialization.jsonObject(with: row) as? [String: Any] else { continue }
            if let event = obj["event"] as? String {
                if event == "workspace.changed" {
                    if loaded && panel.isVisible {
                        web.evaluateJavaScript("window.dispatchEvent(new Event('session-tree-workspace'))", completionHandler: nil)
                    }
                } else if event == "appearance.changed", let state = obj["value"] as? [String: Any] {
                    applyAppearance(state)
                } else if event == "notify.push", let payload = obj["value"] as? [String: Any] {
                    banners.show(payload, appearanceState: appearanceState)
                    if loaded {
                        web.callAsyncJavaScript("window.dispatchEvent(new CustomEvent('session-tree-notify',{detail:ev}))", arguments: ["ev": payload], in: nil, in: .page, completionHandler: nil)
                    }
                }
                continue
            }
            guard let n = obj["id"] as? Int,
                  let reply = pending.removeValue(forKey: n) else { continue }
            if let data = obj["value"] {
                if let dict = data as? [String: Any], dict["mode"] is String, dict["light"] is [String: Any], dict["dark"] is [String: Any] {
                    applyAppearance(dict)
                }
                reply(data, nil)
            } else { reply(nil, "request failed") }
        }
    }

    func userContentController(_ controller: WKUserContentController, didReceive msg: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
        let allowed = [
            "tree.appearance", "tree.theme", "tree.summary", "tree.active", "tree.list", "tree.open", "tree.prefs", "tree.unread",
            "tree.notify.state", "tree.notify.config", "tree.notify.read", "tree.notify.test"
        ]
        guard !terminating, msg.frameInfo.isMainFrame, let args = msg.body as? [String: Any],
              let name = args["name"] as? String, allowed.contains(name),
              let body = args["input"] as? [String: Any] else { replyHandler(nil, "not available"); return }
        sendBridge(name: name, body: body) { res, err in
            if name == "tree.open", err == nil, (res as? [String: Any])?["ok"] as? Bool == true {
                DispatchQueue.main.async {
                    NSRunningApplication.runningApplications(withBundleIdentifier: orcaID).first?.activate()
                }
            }
            replyHandler(res, err)
        }
    }
}
signal(SIGPIPE, SIG_IGN)
let app = NSApplication.shared
let delegate = Controller()
app.delegate = delegate
app.run()
