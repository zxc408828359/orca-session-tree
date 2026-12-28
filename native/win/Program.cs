using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Pipes;
using System.Media;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace SessionTree;

internal static class NativeWin32
{
    public const int DWMWA_USE_IMMERSIVE_DARK_MODE = 20;
    public const int DWMWA_CAPTION_COLOR = 35;
    public const int WS_EX_NOACTIVATE = 0x08000000;
    public const int WS_EX_TOOLWINDOW = 0x00000080;

    [StructLayout(LayoutKind.Sequential)]
    public struct RECT { public int Left, Top, Right, Bottom; }

    [DllImport("dwmapi.dll")]
    public static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);

    [DllImport("user32.dll")]
    public static extern bool GetWindowRect(IntPtr hwnd, out RECT rect);

    [DllImport("user32.dll")]
    public static extern bool SetForegroundWindow(IntPtr hwnd);

    [DllImport("user32.dll")]
    public static extern bool IsIconic(IntPtr hwnd);

    [DllImport("user32.dll")]
    public static extern bool ShowWindow(IntPtr hwnd, int nCmdShow);

    [DllImport("kernel32.dll")]
    public static extern bool AttachConsole(int dwProcessId);

    public static IntPtr FindOrcaMainWindow()
    {
        foreach (var proc in Process.GetProcessesByName("Orca"))
        {
            if (proc.MainWindowHandle != IntPtr.Zero) return proc.MainWindowHandle;
        }
        return IntPtr.Zero;
    }

    public static void ActivateOrca()
    {
        var h = FindOrcaMainWindow();
        if (h == IntPtr.Zero) return;
        if (IsIconic(h)) ShowWindow(h, 9); // SW_RESTORE
        SetForegroundWindow(h);
    }

    public static void ApplyTitlebarTheme(IntPtr hwnd, bool isDark, Color? captionColor)
    {
        int dark = isDark ? 1 : 0;
        _ = DwmSetWindowAttribute(hwnd, DWMWA_USE_IMMERSIVE_DARK_MODE, ref dark, sizeof(int));
        if (captionColor is Color c)
        {
            // COLORREF is 0x00BBGGRR
            int colorRef = c.R | (c.G << 8) | (c.B << 16);
            _ = DwmSetWindowAttribute(hwnd, DWMWA_CAPTION_COLOR, ref colorRef, sizeof(int));
        }
    }
}

internal static class ColorUtil
{
    public static Color? ParseHex(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        var s = raw.Trim();
        if (!s.StartsWith('#')) return null;
        s = s[1..];
        if (s.Length == 3) s = $"{s[0]}{s[0]}{s[1]}{s[1]}{s[2]}{s[2]}";
        if (s.Length != 6 && s.Length != 8) return null;
        if (!uint.TryParse(s, System.Globalization.NumberStyles.HexNumber, null, out var v)) return null;
        if (s.Length == 6)
            return Color.FromArgb(255, (int)((v >> 16) & 0xff), (int)((v >> 8) & 0xff), (int)(v & 0xff));
        return Color.FromArgb((int)(v & 0xff), (int)((v >> 24) & 0xff), (int)((v >> 16) & 0xff), (int)((v >> 8) & 0xff));
    }
}

internal sealed class BridgeClient : IDisposable
{
    private readonly string _resDir;
    private readonly string _nodePath;
    private readonly SynchronizationContext _ui;
    private readonly object _writeLock = new();
    private Process? _proc;
    private int _seq;
    private readonly Dictionary<int, Action<JsonNode?, string?>> _pending = new();

    public event Action<string, JsonNode?>? OnEvent;

    public BridgeClient(string resDir, string nodePath, SynchronizationContext ui)
    {
        _resDir = resDir;
        _nodePath = nodePath;
        _ui = ui;
    }

    public bool EnsureStarted()
    {
        if (_proc is { HasExited: false }) return true;
        var psi = new ProcessStartInfo
        {
            FileName = _nodePath,
            ArgumentList = { Path.Combine(_resDir, "bridge.mjs") },
            WorkingDirectory = _resDir,
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardInput = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            StandardOutputEncoding = Encoding.UTF8,
            StandardInputEncoding = Encoding.UTF8
        };
        try
        {
            _proc = Process.Start(psi);
        }
        catch
        {
            return false;
        }
        if (_proc == null) return false;
        _ = Task.Run(ReadLoop);
        _ = Task.Run(async () =>
        {
            try { while (await _proc.StandardError.ReadLineAsync() != null) { } } catch { }
        });
        return true;
    }

    private async Task ReadLoop()
    {
        var proc = _proc;
        if (proc == null) return;
        try
        {
            while (true)
            {
                var line = await proc.StandardOutput.ReadLineAsync();
                if (line == null) break;
                JsonObject? obj;
                try { obj = JsonNode.Parse(line) as JsonObject; } catch { continue; }
                if (obj == null) continue;
                var ev = obj["event"]?.GetValue<string>();
                if (!string.IsNullOrEmpty(ev))
                {
                    var payload = obj["value"];
                    _ui.Post(_ => OnEvent?.Invoke(ev, payload), null);
                    continue;
                }
                if (obj["id"] is JsonValue idVal && idVal.TryGetValue<int>(out var id))
                {
                    Action<JsonNode?, string?>? cb = null;
                    lock (_pending)
                    {
                        if (_pending.TryGetValue(id, out cb)) _pending.Remove(id);
                    }
                    if (cb != null)
                    {
                        var val = obj["value"];
                        var failed = obj["failed"]?.GetValue<bool>() == true;
                        _ui.Post(_ => cb(failed ? null : val, failed ? "request failed" : null), null);
                    }
                }
            }
        }
        catch { }
        finally
        {
            List<Action<JsonNode?, string?>> dropped;
            lock (_pending)
            {
                dropped = new List<Action<JsonNode?, string?>>(_pending.Values);
                _pending.Clear();
            }
            _ui.Post(_ => { foreach (var cb in dropped) cb(null, "bridge stopped"); }, null);
        }
    }

    public void Send(string name, JsonNode? input, Action<JsonNode?, string?>? callback = null)
    {
        if (!EnsureStarted() || _proc == null)
        {
            callback?.Invoke(null, "not available");
            return;
        }
        int id = Interlocked.Increment(ref _seq);
        if (callback != null)
        {
            lock (_pending) _pending[id] = callback;
            _ = Task.Delay(25000).ContinueWith(_ =>
            {
                Action<JsonNode?, string?>? cb = null;
                lock (_pending)
                {
                    if (_pending.TryGetValue(id, out cb)) _pending.Remove(id);
                }
                if (cb != null) _ui.Post(__ => cb(null, "timeout"), null);
            });
        }
        var payload = new JsonObject
        {
            ["id"] = id,
            ["name"] = name,
            ["input"] = input?.DeepClone() ?? new JsonObject()
        }.ToJsonString();
        try
        {
            lock (_writeLock)
            {
                _proc.StandardInput.WriteLine(payload);
                _proc.StandardInput.Flush();
            }
        }
        catch
        {
            lock (_pending) _pending.Remove(id);
            callback?.Invoke(null, "bridge error");
        }
    }

    public void Dispose()
    {
        try { _proc?.StandardInput.Close(); } catch { }
        try { if (_proc is { HasExited: false }) _proc.Kill(true); } catch { }
        _proc?.Dispose();
    }
}

internal sealed class BannerOverlayForm : Form
{
    private const int OverlayWidth = 452;
    private readonly WebView2 _web = new();
    private readonly string _resDir;
    private readonly string _wv2Dir;
    private readonly Queue<JsonNode> _queued = new();
    private bool _loaded;
    private JsonNode? _lastTheme;
    private DateTime _lastSoundAt = DateTime.MinValue;
    private int _currentHeight = 160;
    public Form? AnchorForm { get; set; }
    public Action<string, string, string>? OnOpen;

    protected override bool ShowWithoutActivation => true;
    protected override CreateParams CreateParams
    {
        get
        {
            var cp = base.CreateParams;
            cp.ExStyle |= NativeWin32.WS_EX_NOACTIVATE | NativeWin32.WS_EX_TOOLWINDOW;
            return cp;
        }
    }

    public BannerOverlayForm(string resDir, string wv2Dir)
    {
        _resDir = resDir;
        _wv2Dir = wv2Dir;
        FormBorderStyle = FormBorderStyle.None;
        TopMost = true;
        ShowInTaskbar = false;
        StartPosition = FormStartPosition.Manual;
        BackColor = Color.Magenta;
        TransparencyKey = Color.Magenta;
        Size = new Size(OverlayWidth, _currentHeight);

        _web.Dock = DockStyle.Fill;
        _web.DefaultBackgroundColor = Color.Transparent;
        Controls.Add(_web);
        _ = InitAsync();
    }

    private async Task InitAsync()
    {
        var env = await CoreWebView2Environment.CreateAsync(null, _wv2Dir);
        await _web.EnsureCoreWebView2Async(env);
        _web.CoreWebView2.Settings.AreDefaultContextMenusEnabled = false;
        _web.CoreWebView2.Settings.AreDevToolsEnabled = false;
        _web.CoreWebView2.WebMessageReceived += OnWebMessage;
        _web.CoreWebView2.NavigationCompleted += (_, _) =>
        {
            _loaded = true;
            if (_lastTheme != null) PostEvent("theme", _lastTheme);
            while (_queued.Count > 0) Deliver(_queued.Dequeue());
        };
        var html = await File.ReadAllTextAsync(Path.Combine(_resDir, "banner.html"), Encoding.UTF8);
        _web.NavigateToString(html);
    }

    private void PostEvent(string ev, JsonNode? value = null)
    {
        if (!_loaded || _web.CoreWebView2 == null) return;
        var msg = new JsonObject { ["event"] = ev };
        if (value != null) msg["value"] = value.DeepClone();
        _web.CoreWebView2.PostWebMessageAsJson(msg.ToJsonString());
    }

    private Rectangle TargetWorkArea()
    {
        if (AnchorForm != null && !AnchorForm.IsDisposed)
            return Screen.FromControl(AnchorForm).WorkingArea;
        var orca = NativeWin32.FindOrcaMainWindow();
        if (orca != IntPtr.Zero && NativeWin32.GetWindowRect(orca, out var r))
            return Screen.FromRectangle(Rectangle.FromLTRB(r.Left, r.Top, r.Right, r.Bottom)).WorkingArea;
        return Screen.FromPoint(Cursor.Position).WorkingArea;
    }

    private void PositionAtTopRight(int height)
    {
        var area = TargetWorkArea();
        int clamped = Math.Min(Math.Max(80, height), Math.Max(160, area.Height - 24));
        _currentHeight = clamped;
        Bounds = new Rectangle(area.Right - OverlayWidth - 6, area.Top + 6, OverlayWidth, clamped);
    }

    public void UpdateTheme(JsonNode? state)
    {
        if (state == null) return;
        _lastTheme = state.DeepClone();
        PostEvent("theme", state);
    }

    public void Push(JsonNode payload, JsonNode? appearanceState)
    {
        if (appearanceState != null) UpdateTheme(appearanceState);
        var kind = payload["kind"]?.GetValue<string>() ?? "completed";
        var sound = payload["sound"]?.GetValue<bool>() ?? true;
        if (sound && (DateTime.UtcNow - _lastSoundAt).TotalSeconds > 1.2)
        {
            _lastSoundAt = DateTime.UtcNow;
            if (kind == "need") SystemSounds.Exclamation.Play();
            else if (kind == "failed") SystemSounds.Hand.Play();
            else SystemSounds.Asterisk.Play();
        }
        if (!_loaded)
        {
            _queued.Enqueue(payload.DeepClone());
            return;
        }
        Deliver(payload);
    }

    private void Deliver(JsonNode payload)
    {
        PositionAtTopRight(_currentHeight);
        if (!Visible) Show();
        PostEvent("push", payload);
    }

    private void OnWebMessage(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        JsonObject? body;
        try { body = JsonNode.Parse(e.WebMessageAsJson) as JsonObject; } catch { return; }
        var action = body?["action"]?.GetValue<string>();
        if (action == "resize" && body?["height"] is JsonValue hv && hv.TryGetValue<double>(out var h))
        {
            PositionAtTopRight((int)Math.Ceiling(h));
            if (!Visible) Show();
        }
        else if (action == "empty")
        {
            Hide();
        }
        else if (action == "open")
        {
            var id = body?["id"]?.GetValue<string>() ?? "";
            var botId = body?["botId"]?.GetValue<string>() ?? "";
            var chatId = body?["chatId"]?.GetValue<string>() ?? "";
            OnOpen?.Invoke(botId, chatId, id);
        }
    }
}

internal sealed class RailForm : Form
{
    private static readonly HashSet<string> AllowedRpcs = new(StringComparer.Ordinal)
    {
        "tree.appearance", "tree.theme", "tree.summary", "tree.active", "tree.list", "tree.open", "tree.prefs", "tree.unread",
        "tree.notify.state", "tree.notify.config", "tree.notify.read", "tree.notify.test"
    };

    private readonly string _resDir;
    private readonly string _dataDir;
    private readonly string _boundsFile;
    private readonly string _initialBot;
    private readonly WebView2 _web = new();
    private readonly BridgeClient _bridge;
    private readonly BannerOverlayForm _banners;
    private bool _loaded;
    private JsonNode? _appearanceState;

    public RailForm(string resDir, string dataDir, string nodePath, string initialBot)
    {
        _resDir = resDir;
        _dataDir = dataDir;
        _boundsFile = Path.Combine(dataDir, "bounds.json");
        _initialBot = initialBot;

        Text = "需求会话树";
        TopMost = true;
        FormBorderStyle = FormBorderStyle.SizableToolWindow;
        ShowInTaskbar = false;
        StartPosition = FormStartPosition.Manual;
        MinimumSize = new Size(240, 320);
        Bounds = ComputeInitialBounds();

        _web.Dock = DockStyle.Fill;
        Controls.Add(_web);

        var ui = SynchronizationContext.Current ?? new WindowsFormsSynchronizationContext();
        _bridge = new BridgeClient(resDir, nodePath, ui);
        _bridge.OnEvent += HandleBridgeEvent;
        _bridge.EnsureStarted();

        var wv2Dir = Path.Combine(dataDir, "webview2");
        _banners = new BannerOverlayForm(resDir, wv2Dir)
        {
            AnchorForm = this,
            OnOpen = OpenFromBanner
        };

        Move += (_, _) => SaveBounds();
        ResizeEnd += (_, _) => SaveBounds();
        FormClosing += (_, _) =>
        {
            SaveBounds();
            _banners.Close();
            _bridge.Dispose();
        };

        _ = InitWebViewAsync(wv2Dir);
    }

    private Rectangle ComputeInitialBounds()
    {
        try
        {
            if (File.Exists(_boundsFile))
            {
                var j = JsonNode.Parse(File.ReadAllText(_boundsFile)) as JsonObject;
                if (j != null)
                {
                    int x = j["x"]?.GetValue<int>() ?? 0;
                    int y = j["y"]?.GetValue<int>() ?? 0;
                    int w = j["w"]?.GetValue<int>() ?? 320;
                    int h = j["h"]?.GetValue<int>() ?? 720;
                    if (w >= 240 && h >= 320)
                    {
                        var saved = new Rectangle(x, y, w, h);
                        foreach (var scr in Screen.AllScreens)
                        {
                            if (scr.WorkingArea.IntersectsWith(saved))
                                return ClampTo(saved, scr.WorkingArea);
                        }
                    }
                }
            }
        }
        catch { }

        Rectangle area = Screen.PrimaryScreen?.WorkingArea ?? new Rectangle(0, 0, 1280, 800);
        var orca = NativeWin32.FindOrcaMainWindow();
        if (orca != IntPtr.Zero && NativeWin32.GetWindowRect(orca, out var r))
        {
            var orcaRect = Rectangle.FromLTRB(r.Left, r.Top, r.Right, r.Bottom);
            area = Screen.FromRectangle(orcaRect).WorkingArea;
            var docked = new Rectangle(orcaRect.Left + 8, orcaRect.Top + 36, 320, Math.Max(420, orcaRect.Height - 72));
            return ClampTo(docked, area);
        }
        return ClampTo(new Rectangle(area.Left + 12, area.Top + 32, 320, Math.Max(420, area.Height - 64)), area);
    }

    private static Rectangle ClampTo(Rectangle r, Rectangle limit)
    {
        int w = Math.Min(limit.Width, Math.Max(240, r.Width));
        int h = Math.Min(limit.Height, Math.Max(320, r.Height));
        int x = Math.Max(limit.Left, Math.Min(r.Left, limit.Right - w));
        int y = Math.Max(limit.Top, Math.Min(r.Top, limit.Bottom - h));
        return new Rectangle(x, y, w, h);
    }

    private void SaveBounds()
    {
        if (WindowState != FormWindowState.Normal || Width < 240 || Height < 320) return;
        try
        {
            Directory.CreateDirectory(_dataDir);
            var json = new JsonObject { ["x"] = Left, ["y"] = Top, ["w"] = Width, ["h"] = Height }.ToJsonString();
            File.WriteAllText(_boundsFile, json, Encoding.UTF8);
        }
        catch { }
    }

    private async Task InitWebViewAsync(string wv2Dir)
    {
        var env = await CoreWebView2Environment.CreateAsync(null, wv2Dir);
        await _web.EnsureCoreWebView2Async(env);
        _web.CoreWebView2.Settings.AreDefaultContextMenusEnabled = false;
        _web.CoreWebView2.Settings.AreDevToolsEnabled = false;
        _web.CoreWebView2.WebMessageReceived += OnWebMessage;
        _web.CoreWebView2.NavigationCompleted += (_, _) =>
        {
            _loaded = true;
            if (_appearanceState != null) ApplyAppearance(_appearanceState);
        };
        var html = await File.ReadAllTextAsync(Path.Combine(_resDir, "tree.html"), Encoding.UTF8);
        _web.NavigateToString(html.Replace("__INITIAL_BOT__", _initialBot));
    }

    private void PostToWeb(JsonObject msg)
    {
        if (!_loaded || _web.CoreWebView2 == null) return;
        _web.CoreWebView2.PostWebMessageAsJson(msg.ToJsonString());
    }

    private void ApplyAppearance(JsonNode state)
    {
        _appearanceState = state.DeepClone();
        var mode = state["mode"]?.GetValue<string>() ?? "system";
        bool isDark = mode == "dark";
        if (mode == "system")
        {
            try
            {
                using var key = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize");
                isDark = (key?.GetValue("AppsUseLightTheme") as int?) == 0;
            }
            catch { isDark = false; }
        }
        var pal = state[isDark ? "dark" : "light"];
        var bg = ColorUtil.ParseHex(pal?["background"]?.GetValue<string>()) ?? (isDark ? Color.FromArgb(24, 24, 27) : Color.White);
        var chrome = ColorUtil.ParseHex(pal?["sidebar"]?.GetValue<string>()) ?? bg;
        BackColor = bg;
        NativeWin32.ApplyTitlebarTheme(Handle, isDark, chrome);
        _banners.UpdateTheme(state);
        PostToWeb(new JsonObject { ["event"] = "appearance.changed", ["value"] = state.DeepClone() });
    }

    private void HandleBridgeEvent(string ev, JsonNode? payload)
    {
        if (ev == "workspace.changed")
        {
            PostToWeb(new JsonObject { ["event"] = "workspace.changed" });
        }
        else if (ev == "appearance.changed" && payload != null)
        {
            ApplyAppearance(payload);
        }
        else if (ev == "notify.push" && payload != null)
        {
            _banners.Push(payload, _appearanceState);
            PostToWeb(new JsonObject { ["event"] = "notify.push", ["value"] = payload.DeepClone() });
        }
    }

    private void OpenFromBanner(string botId, string chatId, string notifId)
    {
        if (!string.IsNullOrEmpty(notifId))
            _bridge.Send("tree.notify.read", new JsonObject { ["id"] = notifId });
        if (!string.IsNullOrEmpty(botId) && !string.IsNullOrEmpty(chatId))
        {
            _bridge.Send("tree.open", new JsonObject { ["bot"] = botId, ["id"] = chatId }, (_, _) => NativeWin32.ActivateOrca());
        }
        else
        {
            NativeWin32.ActivateOrca();
        }
        PostToWeb(new JsonObject
        {
            ["event"] = "notify.opened",
            ["value"] = new JsonObject { ["id"] = notifId, ["botId"] = botId, ["chatId"] = chatId }
        });
    }

    private void OnWebMessage(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        JsonObject? req;
        try { req = JsonNode.Parse(e.WebMessageAsJson) as JsonObject; } catch { return; }
        if (req == null) return;
        int id = req["id"]?.GetValue<int>() ?? 0;
        var name = req["name"]?.GetValue<string>() ?? "";
        var input = req["input"];
        if (id <= 0 || !AllowedRpcs.Contains(name))
        {
            PostToWeb(new JsonObject { ["id"] = id, ["error"] = "not available" });
            return;
        }
        _bridge.Send(name, input, (value, err) =>
        {
            if (err == null && value is JsonObject dict && dict["mode"] != null && dict["light"] != null && dict["dark"] != null)
            {
                ApplyAppearance(dict);
            }
            if (name == "tree.open" && err == null && value?["ok"]?.GetValue<bool>() == true)
            {
                NativeWin32.ActivateOrca();
            }
            var resp = new JsonObject { ["id"] = id };
            if (err != null) resp["error"] = err;
            else resp["value"] = value?.DeepClone();
            PostToWeb(resp);
        });
    }

    public void Present(string bot)
    {
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
        if (!Visible) Show();
        BringToFront();
        PostToWeb(new JsonObject { ["event"] = "show", ["bot"] = bot });
    }
}

internal static class Program
{
    private const string MutexName = @"Local\local.session-tree.companion";
    private const string PipeName = "local.session-tree.companion.present";
    private static readonly Regex ValidBot = new(@"^[a-zA-Z0-9][a-zA-Z0-9_:.-]{0,159}$", RegexOptions.Compiled);

    [STAThread]
    private static void Main(string[] args)
    {
        string bot = args.Length == 2 && args[0] == "--bot" && ValidBot.IsMatch(args[1]) ? args[1] : "";

        using var mutex = new Mutex(true, MutexName, out bool created);
        if (!created)
        {
            try
            {
                using var client = new NamedPipeClientStream(".", PipeName, PipeDirection.Out);
                client.Connect(1500);
                using var w = new StreamWriter(client, Encoding.UTF8) { AutoFlush = true };
                w.WriteLine(bot);
            }
            catch { }
            EmitReady(bot);
            return;
        }

        var exeDir = AppContext.BaseDirectory;
        var resDir = Path.Combine(exeDir, "resources");
        if (!Directory.Exists(resDir)) resDir = exeDir;
        var dataDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "local.session-tree");
        Directory.CreateDirectory(dataDir);

        string nodePath = ResolveNodePath(resDir);
        ApplicationConfiguration.Initialize();
        var form = new RailForm(resDir, dataDir, nodePath, bot);

        // Background single-instance activation listener
        _ = Task.Run(async () =>
        {
            while (true)
            {
                try
                {
                    using var server = new NamedPipeServerStream(PipeName, PipeDirection.In, 1, PipeTransmissionMode.Byte, PipeOptions.Asynchronous);
                    await server.WaitForConnectionAsync();
                    using var reader = new StreamReader(server, Encoding.UTF8);
                    var msg = (await reader.ReadLineAsync())?.Trim() ?? "";
                    if (string.IsNullOrEmpty(msg) || ValidBot.IsMatch(msg))
                        form.BeginInvoke(() => form.Present(msg));
                }
                catch { await Task.Delay(250); }
            }
        });

        form.Shown += (_, _) => EmitReady(bot);
        Application.Run(form);
    }

    private static void EmitReady(string bot)
    {
        if (string.IsNullOrEmpty(bot)) return;
        try { Console.Out.WriteLine("ready"); Console.Out.Flush(); } catch { }
    }

    private static string ResolveNodePath(string resDir)
    {
        try
        {
            var cfg = Path.Combine(resDir, "companion.json");
            if (File.Exists(cfg))
            {
                var node = JsonNode.Parse(File.ReadAllText(cfg))?["node"]?.GetValue<string>();
                if (!string.IsNullOrWhiteSpace(node) && File.Exists(node)) return node;
            }
        }
        catch { }
        return "node";
    }
}
