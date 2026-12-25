using System;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

namespace Abreus {
  // A non-activating owner for the shell reservation. Electron draws the visible bar
  // and its expanding menus separately so only the header reserves work area.
  public sealed class DesktopEdge : NativeWindow {
    [StructLayout(LayoutKind.Sequential)] struct Rect { public int left, top, right, bottom; }
    [StructLayout(LayoutKind.Sequential)] struct Pt { public int x, y; }
    [StructLayout(LayoutKind.Sequential)] struct MonitorInfo { public int size; public Rect screen, work; public uint flags; }
    [StructLayout(LayoutKind.Sequential)] struct Data {
      public int size; public IntPtr window; public uint callback, edge; public Rect rect; public IntPtr param;
    }
    [DllImport("shell32.dll")] static extern UIntPtr SHAppBarMessage(uint op, ref Data data);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromPoint(Pt pt, uint flags);
    [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr monitor, ref MonitorInfo info);
    [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] static extern uint RegisterWindowMessage(string message);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int height, uint flags);

    const uint New = 0, Remove = 1, Query = 2, Set = 3, Top = 1, Changed = 1;
    const int Callback = 0x8001;
    readonly uint taskbarCreated = RegisterWindowMessage("TaskbarCreated");
    readonly object gate = new object();
    string pending, previous;
    volatile bool done;
    bool registered, dirty;
    Rect current;
    Data data;
    protected override void WndProc(ref Message m) {
      if (m.Msg == Callback && m.WParam.ToInt64() == Changed) dirty = true;
      if (m.Msg == taskbarCreated) { registered = false; dirty = true; }
      base.WndProc(ref m);
    }
    void Release() {
      if (registered) SHAppBarMessage(Remove, ref data);
      registered = false;
    }
    void Update() {
      if (done) { Application.ExitThread(); return; }
      string command;
      lock (gate) { command = pending; pending = null; }
      if (command != null && previous != command) { previous = command; dirty = true; }
      if (!dirty || previous == null) return;
      dirty = false;
      if (previous == "off") { Release(); return; }
      string[] parts = previous.Split(' ');
      int x, y, height;
      if (parts.Length != 3 || !int.TryParse(parts[0], out x) || !int.TryParse(parts[1], out y)
          || !int.TryParse(parts[2], out height) || height < 1 || height > 240) return;
      MonitorInfo info = new MonitorInfo { size = Marshal.SizeOf(typeof(MonitorInfo)) };
      if (!GetMonitorInfo(MonitorFromPoint(new Pt { x = x, y = y }, 2), ref info)) return;
      bool first = !registered;
      if (first) {
        data = new Data { size = Marshal.SizeOf(typeof(Data)), window = Handle, callback = Callback, edge = Top };
        registered = SHAppBarMessage(New, ref data) != UIntPtr.Zero;
        if (!registered) { Console.WriteLine("failed"); return; }
      }
      data.rect = info.screen;
      data.rect.bottom = data.rect.top + height;
      SHAppBarMessage(Query, ref data);
      data.rect.bottom = data.rect.top + height;
      if (!first && current.Equals(data.rect)) return;
      SHAppBarMessage(Set, ref data);
      current = data.rect;
      int width = current.right - current.left;
      SetWindowPos(Handle, IntPtr.Zero, current.left, current.top, width, height, 0x0014);
      Console.WriteLine("{0} {1} {2} {3}", current.left, current.top, width, height);
    }
    void Listen() {
      try {
        string next;
        while ((next = Console.ReadLine()) != null) { lock (gate) pending = next; }
      } finally { done = true; }
    }
    public static void Run() {
      try { SetThreadDpiAwarenessContext(new IntPtr(-4)); } catch (EntryPointNotFoundException) { }
      var owner = new DesktopEdge();
      owner.CreateHandle(new CreateParams { Caption = "Abreus Desktop Bar · Area", Style = unchecked((int)0x80000000), ExStyle = 0x08000080 });
      try {
        new Thread(owner.Listen) { IsBackground = true }.Start();
        using (var tick = new System.Windows.Forms.Timer { Interval = 90 }) {
          tick.Tick += delegate { owner.Update(); };
          tick.Start();
          Application.Run();
        }
      } finally { owner.Release(); owner.DestroyHandle(); }
    }
  }
}
