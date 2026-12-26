using System;
using System.Diagnostics;
using System.Net.NetworkInformation;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;

// Local, line-oriented helper. Encode interface names to protect field boundaries.
class Monitor {
    // PROCESS_MEMORY_COUNTERS_EX2, Windows 10/11 22H2 with the Sep 2023 update.
    // PrivateUsage is committed memory, not the resident private working set.
    [StructLayout(LayoutKind.Sequential)]
    struct MemoryCounters {
        public uint Size, PageFaultCount;
        public UIntPtr PeakWorkingSet, WorkingSet, PeakPaged, Paged, PeakNonPaged, NonPaged;
        public UIntPtr PagefileUsage, PeakPagefileUsage, PrivateUsage, PrivateWorkingSet;
        public ulong SharedCommit;
    }
    [DllImport("kernel32.dll")]
    static extern SafeProcessHandle OpenProcess(uint access, bool inherit, int pid);
    [DllImport("psapi.dll")]
    static extern bool GetProcessMemoryInfo(SafeProcessHandle process, ref MemoryCounters counters, uint size);
    static string PrivateSets(string ids) {
        if (ids.Length == 0) return "";
        var values = new List<string>();
        try {
            foreach (string value in ids.Split(',')) {
                int pid;
                if (!Int32.TryParse(value, out pid) || pid <= 0 || values.Count >= 32) return "";
                using (var handle = OpenProcess(0x1000, false, pid)) { // QUERY_LIMITED_INFORMATION
                    var c = new MemoryCounters();
                    uint size = (uint)Marshal.SizeOf(c);
                    c.Size = size;
                    if (handle.IsInvalid || !GetProcessMemoryInfo(handle, ref c, size) || c.Size < size ||
                        c.PrivateWorkingSet == UIntPtr.Zero || c.PrivateWorkingSet.ToUInt64() > c.WorkingSet.ToUInt64()) return "";
                    values.Add(c.PrivateWorkingSet.ToUInt64().ToString());
                }
            }
        } catch (Exception) { return ""; }
        return string.Join(",", values);
    }
    static void Counters(string ids) {
        var kinds = new HashSet<string>();
        var mtu = new SortedSet<int>();
        var rows = new List<string>();
        long received = 0, sent = 0, dropped = 0;
        int count = 0;
        foreach (var adapter in NetworkInterface.GetAllNetworkInterfaces()) {
            if (adapter.OperationalStatus != OperationalStatus.Up ||
                adapter.NetworkInterfaceType == NetworkInterfaceType.Loopback) continue;
            try {
                var s = adapter.GetIPv4Statistics();
                received += s.BytesReceived;
                sent += s.BytesSent;
                dropped += s.IncomingPacketsDiscarded + s.OutgoingPacketsDiscarded;
                string kind=adapter.NetworkInterfaceType == NetworkInterfaceType.Wireless80211
                    ? "Wi-Fi" : adapter.NetworkInterfaceType.ToString();
                if(kind=="53")kind="Virtual";
                kinds.Add(kind);
                count++;
                var name=Convert.ToBase64String(System.Text.Encoding.UTF8.GetBytes(adapter.Name));
                rows.Add(String.Format("{0},{1},{2},{3}",name,s.BytesReceived,s.BytesSent,
                    s.IncomingPacketsDiscarded+s.OutgoingPacketsDiscarded));
                var ip=adapter.GetIPProperties().GetIPv4Properties();
                if(ip!=null && ip.Mtu>0 && ip.Mtu<65536)mtu.Add(ip.Mtu);
            } catch (NetworkInformationException) { }
        }
        Console.WriteLine("{0}|{1}|{2}|{3}|{4}|{5}|{6}|{7}", received, sent, dropped, count, string.Join(" + ", kinds),string.Join(", ",mtu),string.Join(";",rows),PrivateSets(ids));
    }
    static void Main() {
        string line;
        while ((line = Console.ReadLine()) != null) {
            try {
                if (line == "traffic") Counters("");
                else if (line.StartsWith("traffic:")) Counters(line.Substring(8));
                else if (line.StartsWith("memory:")) Console.WriteLine(PrivateSets(line.Substring(7)));
                else if (line == "ping") {
                    using (var ping = new Ping()) {
                        var result = ping.Send("1.1.1.1", 2000);
                        Console.WriteLine(result.Status == IPStatus.Success ? result.RoundtripTime : -1);
                    }
                } else if (line.StartsWith("games:")) {
                    bool found = false;
                    foreach (string game in line.Substring(6).Split(',')) {
                        if (game.Length == 0) continue;
                        var processes = Process.GetProcessesByName(game);
                        foreach (var item in processes) item.Dispose();
                        if (processes.Length > 0) { found = true; break; }
                    }
                    Console.WriteLine(found ? "1" : "0");
                } else Console.WriteLine("error");
            } catch (Exception) { Console.WriteLine("error"); }
        }
    }
}
