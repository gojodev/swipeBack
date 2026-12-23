# Runs $env:HIDDEN_COMMAND on an invisible desktop of its own, so the tests never put a window on your screen.
# Everything it starts closes together with this script.
Add-Type -TypeDefinition @'
using System; using System.ComponentModel; using System.Runtime.InteropServices; using System.Text; using System.Threading;
public static class HiddenDesktop {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct Startup { public int cb; public string reserved, desktop, title; public int x, y, w, h, cx, cy, fill, flags; public short show, cb2; public IntPtr reserved2, stdin, stdout, stderr; }
  [StructLayout(LayoutKind.Sequential)] struct Started { public IntPtr process, thread; public int pid, tid; }
  [StructLayout(LayoutKind.Sequential)] struct Limits { public long a, b; public uint flags; public UIntPtr c, d; public uint e; public UIntPtr f; public uint g, h; public ulong i, j, k, l, m, n; public UIntPtr o, p, q, r; }
  [StructLayout(LayoutKind.Sequential)] struct Usage { public long a, b, c, d; public uint faults, total, active, terminated; }
  [DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern IntPtr CreateDesktopW(string name, IntPtr device, IntPtr mode, int flags, uint access, IntPtr security);
  [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr CreateJobObjectW(IntPtr security, IntPtr name);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool SetInformationJobObject(IntPtr job, int kind, ref Limits info, int size);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool QueryInformationJobObject(IntPtr job, int kind, ref Usage info, int size, IntPtr length);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
  [DllImport("kernel32.dll", SetLastError = true)] static extern uint ResumeThread(IntPtr thread);
  [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern bool CreateProcessW(string app, StringBuilder command, IntPtr a, IntPtr b, bool inherit, uint flags, IntPtr env, string cwd, ref Startup startup, out Started started);
  static void Check(bool ok) { if (!ok) throw new Win32Exception(); }
  public static void Run(string command) {
    var startup = new Startup { cb = Marshal.SizeOf(typeof(Startup)), desktop = "SwipeBackTests" }; Started started;
    Check(CreateDesktopW(startup.desktop, IntPtr.Zero, IntPtr.Zero, 0, 0x10000000, IntPtr.Zero) != IntPtr.Zero);
    var job = CreateJobObjectW(IntPtr.Zero, IntPtr.Zero);
    var limits = new Limits { flags = 0x2000 }; // close everything in the job when this script ends
    Check(SetInformationJobObject(job, 9, ref limits, Marshal.SizeOf(limits)));
    Check(CreateProcessW(null, new StringBuilder(command), IntPtr.Zero, IntPtr.Zero, false, 4, IntPtr.Zero, null, ref startup, out started));
    Check(AssignProcessToJobObject(job, started.process));
    ResumeThread(started.thread);
    var usage = new Usage();
    do { Thread.Sleep(200); Check(QueryInformationJobObject(job, 1, ref usage, Marshal.SizeOf(usage), IntPtr.Zero)); } while (usage.active > 0);
  }
}
'@
[HiddenDesktop]::Run($env:HIDDEN_COMMAND)
