using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Web.Script.Serialization;
using System.Windows;
using System.Windows.Automation;

// Rebuilt Windows UI Automation helper for Lazy.
// Expanded walk limits (2500 nodes, depth 48, 400 ordinary / 1000 named controls)
// so dense web pages, search results, and Office ribbons are not truncated.
// Strictly read-only for privacy: never reads passwords, edit text, or document body values.
internal static class LazyControlsHelper
{
    private const int GA_ROOT = 2;
    private const int DWMWA_EXTENDED_FRAME_BOUNDS = 9;
    private const int MaxVisited = 2500;
    private const int MaxDepth = 48;
    private const int MaxControls = 400;
    private const int MaxNamedControls = 1000;
    private const long OrdinaryTimeoutMs = 2500;
    private const long NamedTimeoutMs = 5000;

    [StructLayout(LayoutKind.Sequential)]
    private struct RECT { public int Left, Top, Right, Bottom; }

    [StructLayout(LayoutKind.Sequential)]
    private struct POINT { public int X, Y; }

    [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll")] private static extern bool IsWindowEnabled(IntPtr hWnd);
    [DllImport("user32.dll")] private static extern bool IsIconic(IntPtr hWnd);
    [DllImport("user32.dll")] private static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
    [DllImport("user32.dll")] private static extern IntPtr GetAncestor(IntPtr hWnd, uint gaFlags);
    [DllImport("user32.dll")] private static extern IntPtr WindowFromPoint(POINT pt);
    [DllImport("user32.dll")] private static extern IntPtr SetThreadDpiAwarenessContext(IntPtr dpiContext);
    [DllImport("dwmapi.dll")] private static extern int DwmGetWindowAttribute(IntPtr hWnd, int dwAttribute, out RECT pvAttribute, int cbAttribute);

    private static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = 4 * 1024 * 1024 };

    private static CacheRequest MakeCache()
    {
        var cr = new CacheRequest();
        cr.Add(AutomationElement.ControlTypeProperty);
        cr.Add(AutomationElement.ProcessIdProperty);
        cr.Add(AutomationElement.IsPasswordProperty);
        cr.Add(AutomationElement.IsOffscreenProperty);
        cr.Add(AutomationElement.IsEnabledProperty);
        cr.Add(AutomationElement.BoundingRectangleProperty);
        cr.Add(AutomationElement.NameProperty);
        cr.Add(AutomationElement.IsTogglePatternAvailableProperty);
        cr.Add(AutomationElement.IsSelectionItemPatternAvailableProperty);
        cr.Add(AutomationElement.IsExpandCollapsePatternAvailableProperty);
        cr.Add(AutomationElement.IsInvokePatternAvailableProperty);
        cr.Add(AutomationElement.NativeWindowHandleProperty);
        cr.TreeScope = TreeScope.Element;
        return cr;
    }

    private static string Sha256Hex(string input)
    {
        using (var sha = SHA256.Create())
        {
            byte[] bytes = sha.ComputeHash(Encoding.UTF8.GetBytes(input));
            var sb = new StringBuilder(64);
            for (int i = 0; i < bytes.Length; i++) sb.Append(bytes[i].ToString("x2"));
            return sb.ToString();
        }
    }

    private static string WindowToken(IntPtr hwnd)
    {
        if (hwnd == IntPtr.Zero) return "";
        uint pid;
        GetWindowThreadProcessId(hwnd, out pid);
        long ticks = 0;
        try
        {
            using (var p = Process.GetProcessById((int)pid))
            {
                ticks = p.StartTime.Ticks;
            }
        }
        catch { }
        return Sha256Hex(pid + ":" + ticks + ":" + hwnd.ToInt64());
    }

    private static string ElementToken(AutomationElement el)
    {
        int[] rid = null;
        try { rid = el.GetRuntimeId(); } catch { }
        string ridStr = rid != null ? string.Join(".", rid) : "";
        int pid = 0;
        try { pid = (int)el.GetCachedPropertyValue(AutomationElement.ProcessIdProperty, true); } catch { }
        if (pid == 0) { try { pid = el.Current.ProcessId; } catch { } }
        if (string.IsNullOrEmpty(ridStr)) return "";
        return Sha256Hex(pid + ":" + ridStr);
    }

    private static string MapRole(AutomationElement el, bool cached)
    {
        ControlType ct = null;
        try
        {
            ct = (ControlType)(cached
                ? el.GetCachedPropertyValue(AutomationElement.ControlTypeProperty, true)
                : el.Current.ControlType);
        }
        catch { return null; }
        if (ct == null) return null;

        if (ct == ControlType.Button)
        {
            bool hasToggle = false;
            try
            {
                hasToggle = (bool)(cached
                    ? el.GetCachedPropertyValue(AutomationElement.IsTogglePatternAvailableProperty, true)
                    : el.GetCurrentPropertyValue(AutomationElement.IsTogglePatternAvailableProperty, true));
            }
            catch { }
            return hasToggle ? "switch" : "button";
        }
        if (ct == ControlType.Hyperlink) return "link";
        if (ct == ControlType.TabItem) return "tab";
        if (ct == ControlType.CheckBox) return "checkbox";
        if (ct == ControlType.RadioButton) return "radio";
        if (ct == ControlType.MenuItem) return "menuitem";
        if (ct == ControlType.ListItem) return "listitem";
        if (ct == ControlType.TreeItem) return "treeitem";
        return null;
    }

    private static bool? ReadState(AutomationElement el, string role)
    {
        try
        {
            object pat;
            if ((role == "checkbox" || role == "switch") && el.TryGetCurrentPattern(TogglePattern.Pattern, out pat))
            {
                var ts = ((TogglePattern)pat).Current.ToggleState;
                if (ts == ToggleState.On) return true;
                if (ts == ToggleState.Off) return false;
            }
            else if ((role == "radio" || role == "tab") && el.TryGetCurrentPattern(SelectionItemPattern.Pattern, out pat))
            {
                return ((SelectionItemPattern)pat).Current.IsSelected;
            }
            else if (role == "menuitem" && el.TryGetCurrentPattern(ExpandCollapsePattern.Pattern, out pat))
            {
                var ecs = ((ExpandCollapsePattern)pat).Current.ExpandCollapseState;
                if (ecs == ExpandCollapseState.Expanded) return true;
                if (ecs == ExpandCollapseState.Collapsed) return false;
            }
        }
        catch { }
        return null;
    }

    private static bool IsSafeControl(AutomationElement el, int selfPid, bool cached)
    {
        try
        {
            int pid = (int)(cached ? el.GetCachedPropertyValue(AutomationElement.ProcessIdProperty, true) : el.Current.ProcessId);
            if (selfPid > 0 && pid == selfPid) return false;
            bool isPwd = (bool)(cached ? el.GetCachedPropertyValue(AutomationElement.IsPasswordProperty, true) : el.Current.IsPassword);
            if (isPwd) return false;
            bool offscreen = (bool)(cached ? el.GetCachedPropertyValue(AutomationElement.IsOffscreenProperty, true) : el.Current.IsOffscreen);
            if (offscreen) return false;
            bool enabled = (bool)(cached ? el.GetCachedPropertyValue(AutomationElement.IsEnabledProperty, true) : el.Current.IsEnabled);
            if (!enabled) return false;
            return true;
        }
        catch { return false; }
    }

    private static Dictionary<string, object> BoxObj(Rect r)
    {
        return new Dictionary<string, object> {
            { "x", Math.Round(r.Left) },
            { "y", Math.Round(r.Top) },
            { "width", Math.Round(r.Width) },
            { "height", Math.Round(r.Height) }
        };
    }

    private static Dictionary<string, object> RectObj(RECT r)
    {
        return new Dictionary<string, object> {
            { "x", r.Left },
            { "y", r.Top },
            { "width", Math.Max(0, r.Right - r.Left) },
            { "height", Math.Max(0, r.Bottom - r.Top) }
        };
    }

    private static Dictionary<string, object> ControlObj(AutomationElement el, string role, bool cached, bool includePointer)
    {
        try
        {
            Rect r = (Rect)(cached ? el.GetCachedPropertyValue(AutomationElement.BoundingRectangleProperty, true) : el.Current.BoundingRectangle);
            if (r.IsEmpty || double.IsNaN(r.Left) || double.IsNaN(r.Top) || r.Width < 3 || r.Height < 3) return null;

            string id = ElementToken(el);
            if (string.IsNullOrEmpty(id)) return null;

            // Only read control Name for supported safe interactive roles (never Edit/Password/Document values).
            string name = "";
            try
            {
                object nObj = cached ? el.GetCachedPropertyValue(AutomationElement.NameProperty, true) : el.Current.Name;
                name = nObj as string ?? "";
            }
            catch { }
            if (string.IsNullOrWhiteSpace(name) || name.Length > 96) return null;

            var obj = new Dictionary<string, object> {
                { "id", id },
                { "name", name.Trim() },
                { "role", role },
                { "x", Math.Round(r.Left) },
                { "y", Math.Round(r.Top) },
                { "width", Math.Round(r.Width) },
                { "height", Math.Round(r.Height) }
            };
            bool? state = ReadState(el, role);
            if (state.HasValue) obj["state"] = state.Value;
            if (includePointer && role == "button")
            {
                bool hasInvoke = false;
                try
                {
                    hasInvoke = (bool)(cached
                        ? el.GetCachedPropertyValue(AutomationElement.IsInvokePatternAvailableProperty, true)
                        : el.GetCurrentPropertyValue(AutomationElement.IsInvokePatternAvailableProperty, true));
                }
                catch { }
                if (!hasInvoke) obj["pointer"] = true;
            }
            return obj;
        }
        catch { return null; }
    }

    private static Dictionary<string, object> ReadFocus(int selfPid)
    {
        IntPtr fg = GetForegroundWindow();
        if (fg == IntPtr.Zero || !IsWindowVisible(fg) || IsIconic(fg)) return null;
        uint pid;
        GetWindowThreadProcessId(fg, out pid);
        if (selfPid > 0 && pid == (uint)selfPid) return null;

        RECT outer, visible;
        if (!GetWindowRect(fg, out outer)) return null;
        int dwm = DwmGetWindowAttribute(fg, DWMWA_EXTENDED_FRAME_BOUNDS, out visible, Marshal.SizeOf(typeof(RECT)));
        var res = new Dictionary<string, object> {
            { "window", WindowToken(fg) },
            { "frame", dwm == 0 ? RectObj(visible) : RectObj(outer) },
            { "outer", RectObj(outer) },
            { "visible", dwm == 0 ? RectObj(visible) : RectObj(outer) },
            { "field", null }
        };
        try
        {
            AutomationElement focused = AutomationElement.FocusedElement;
            if (focused != null && focused.Current.ProcessId == (int)pid && !focused.Current.IsPassword)
            {
                string fid = ElementToken(focused);
                Rect fr = focused.Current.BoundingRectangle;
                if (!string.IsNullOrEmpty(fid) && !fr.IsEmpty && fr.Width > 0 && fr.Height > 0)
                {
                    var fieldObj = BoxObj(fr);
                    fieldObj["id"] = fid;
                    res["field"] = fieldObj;
                }
            }
        }
        catch { }
        return res;
    }

    private static IntPtr TargetWindow(Dictionary<string, object> req, out POINT? atPoint)
    {
        atPoint = null;
        if (req.ContainsKey("at") && req["at"] is Dictionary<string, object>)
        {
            var at = (Dictionary<string, object>)req["at"];
            int ax = Convert.ToInt32(at["x"]);
            int ay = Convert.ToInt32(at["y"]);
            atPoint = new POINT { X = ax, Y = ay };
            IntPtr w = WindowFromPoint(atPoint.Value);
            return w != IntPtr.Zero ? GetAncestor(w, GA_ROOT) : IntPtr.Zero;
        }
        if (req.ContainsKey("x") && req.ContainsKey("y"))
        {
            var pt = new POINT { X = Convert.ToInt32(req["x"]), Y = Convert.ToInt32(req["y"]) };
            atPoint = pt;
            IntPtr w = WindowFromPoint(pt);
            return w != IntPtr.Zero ? GetAncestor(w, GA_ROOT) : IntPtr.Zero;
        }
        return GetForegroundWindow();
    }

    private static AutomationElement ProbeAt(int x, int y, IntPtr hwnd, int selfPid, out Dictionary<string, object> controlObj, out bool pointerOnly)
    {
        controlObj = null;
        pointerOnly = false;
        try
        {
            AutomationElement el = AutomationElement.FromPoint(new Point(x, y));
            var walker = TreeWalker.ControlViewWalker;
            for (int depth = 0; el != null && depth < 6; depth++)
            {
                if (!IsSafeControl(el, selfPid, false)) { el = walker.GetParent(el); continue; }
                string role = MapRole(el, false);
                if (role != null)
                {
                    controlObj = ControlObj(el, role, false, true);
                    if (controlObj != null)
                    {
                        object pat;
                        if (role == "button" && !el.TryGetCurrentPattern(InvokePattern.Pattern, out pat))
                            pointerOnly = true;
                        return el;
                    }
                }
                ControlType ct = el.Current.ControlType;
                if (ct == ControlType.Text || ct == ControlType.Image || ct == ControlType.Group || ct == ControlType.Edit)
                {
                    el = walker.GetParent(el);
                    continue;
                }
                break;
            }
        }
        catch { }
        return null;
    }

    private static Dictionary<string, object> Snapshot(Dictionary<string, object> req, out AutomationElement pressTarget, out bool pointerOnly)
    {
        pressTarget = null;
        pointerOnly = false;
        int selfPid = req.ContainsKey("self") ? Convert.ToInt32(req["self"]) : 0;
        bool named = req.ContainsKey("named") && req["named"] is bool && (bool)req["named"];
        POINT? atPoint;
        IntPtr hwnd = TargetWindow(req, out atPoint);
        var controls = new List<Dictionary<string, object>>();
        var seenIds = new HashSet<string>();
        bool truncated = false;

        if (hwnd == IntPtr.Zero || !IsWindowVisible(hwnd) || !IsWindowEnabled(hwnd) || IsIconic(hwnd))
        {
            return new Dictionary<string, object> { { "window", "" }, { "controls", controls }, { "truncated", false }, { "pointerOnly", false } };
        }
        uint wpid;
        GetWindowThreadProcessId(hwnd, out wpid);
        if (selfPid > 0 && wpid == (uint)selfPid)
        {
            return new Dictionary<string, object> { { "window", "" }, { "controls", controls }, { "truncated", false }, { "pointerOnly", false } };
        }

        string winTok = WindowToken(hwnd);

        // Single-point hit test / press mode
        if (req.ContainsKey("x") && req.ContainsKey("y"))
        {
            int px = Convert.ToInt32(req["x"]);
            int py = Convert.ToInt32(req["y"]);
            Dictionary<string, object> ctrl;
            pressTarget = ProbeAt(px, py, hwnd, selfPid, out ctrl, out pointerOnly);
            if (ctrl != null) controls.Add(ctrl);
            return new Dictionary<string, object> {
                { "window", winTok },
                { "controls", controls },
                { "truncated", false },
                { "pointerOnly", pointerOnly }
            };
        }

        // Full bounded BFS walk with expanded limits for browsers/Office
        int maxCount = named ? MaxNamedControls : MaxControls;
        long timeoutMs = named ? NamedTimeoutMs : OrdinaryTimeoutMs;
        var sw = Stopwatch.StartNew();
        var cache = MakeCache();
        try
        {
            AutomationElement root = AutomationElement.FromHandle(hwnd);
            if (root != null)
            {
                var stack = new Stack<KeyValuePair<AutomationElement, int>>();
                var walker = TreeWalker.ControlViewWalker;
                stack.Push(new KeyValuePair<AutomationElement, int>(root, 0));
                int visited = 0;

                while (stack.Count > 0)
                {
                    if (visited >= MaxVisited || controls.Count >= maxCount || sw.ElapsedMilliseconds >= timeoutMs)
                    {
                        truncated = true;
                        break;
                    }
                    var pair = stack.Pop();
                    var el = pair.Key;
                    int depth = pair.Value;
                    visited++;

                    AutomationElement cachedEl = el;
                    bool hasCache = false;
                    try { cachedEl = el.GetUpdatedCache(cache); hasCache = true; } catch { }

                    if (IsSafeControl(cachedEl, selfPid, hasCache))
                    {
                        string role = MapRole(cachedEl, hasCache);
                        if (role != null)
                        {
                            var obj = ControlObj(cachedEl, role, hasCache, true);
                            if (obj != null)
                            {
                                string cid = (string)obj["id"];
                                if (seenIds.Add(cid)) controls.Add(obj);
                            }
                        }
                    }

                    if (depth >= MaxDepth) continue;
                    // Never descend into password elements
                    try
                    {
                        bool isPwd = (bool)(hasCache
                            ? cachedEl.GetCachedPropertyValue(AutomationElement.IsPasswordProperty, true)
                            : cachedEl.Current.IsPassword);
                        if (isPwd) continue;
                    }
                    catch { }

                    try
                    {
                        AutomationElement child = walker.GetFirstChild(el);
                        var children = new List<AutomationElement>();
                        while (child != null && children.Count < 160)
                        {
                            children.Add(child);
                            child = walker.GetNextSibling(child);
                        }
                        for (int i = children.Count - 1; i >= 0; i--)
                            stack.Push(new KeyValuePair<AutomationElement, int>(children[i], depth + 1));
                    }
                    catch { }
                }
            }
        }
        catch { }

        return new Dictionary<string, object> {
            { "window", winTok },
            { "controls", controls },
            { "truncated", truncated },
            { "pointerOnly", false }
        };
    }

    [MTAThread]
    private static int Main()
    {
        try { SetThreadDpiAwarenessContext(new IntPtr(-4)); } catch { }
        Console.Out.WriteLine("\"ready\"");
        Console.Out.Flush();

        string line;
        while ((line = Console.In.ReadLine()) != null)
        {
            if (string.IsNullOrWhiteSpace(line)) continue;
            Dictionary<string, object> req;
            try
            {
                req = Json.Deserialize<Dictionary<string, object>>(line);
                if (req == null) continue;
            }
            catch { continue; }

            bool follow = req.ContainsKey("follow") && req["follow"] is bool && (bool)req["follow"];
            if (follow)
            {
                int selfPid = req.ContainsKey("self") ? Convert.ToInt32(req["self"]) : 0;
                var reply = new Dictionary<string, object> {
                    { "id", req.ContainsKey("id") ? req["id"] : 0 },
                    { "focus", ReadFocus(selfPid) }
                };
                if (req.ContainsKey("named") || req.ContainsKey("window") || req.ContainsKey("x"))
                {
                    AutomationElement ignored;
                    bool ignoredPtr;
                    reply["view"] = Snapshot(req, out ignored, out ignoredPtr);
                }
                Console.Out.WriteLine(Json.Serialize(reply));
                Console.Out.Flush();
                continue;
            }

            // One-shot mode
            AutomationElement pressTarget;
            bool pointerOnly;
            var snap = Snapshot(req, out pressTarget, out pointerOnly);
            Console.Out.WriteLine(Json.Serialize(snap));
            Console.Out.Flush();

            bool press = req.ContainsKey("press") && req["press"] is bool && (bool)req["press"];
            if (press)
            {
                string cmd = Console.In.ReadLine();
                if (cmd != "invoke" || pressTarget == null || pointerOnly)
                {
                    Console.Out.WriteLine("false");
                    Console.Out.Flush();
                    return 0;
                }
                try
                {
                    object pat;
                    if (!pressTarget.Current.IsEnabled || !pressTarget.TryGetCurrentPattern(InvokePattern.Pattern, out pat))
                    {
                        Console.Out.WriteLine("false");
                        Console.Out.Flush();
                        return 0;
                    }
                    Console.Out.WriteLine("\"pressing\"");
                    Console.Out.Flush();
                    ((InvokePattern)pat).Invoke();
                    Console.Out.WriteLine("true");
                    Console.Out.Flush();
                }
                catch
                {
                    Console.Out.WriteLine("false");
                    Console.Out.Flush();
                }
            }
            return 0;
        }
        return 0;
    }
}
