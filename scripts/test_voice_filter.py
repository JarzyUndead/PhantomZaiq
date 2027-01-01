"""Evaluate real engine filters against synthetic datagrams. No driver handles or network I/O."""
import ctypes
import ipaddress
import json
from pathlib import Path
import struct
import subprocess
import tempfile


ROOT = Path(__file__).resolve().parents[1]
BIN = ROOT / "resources/runtime/bin"
helper = ctypes.WinDLL(str(BIN / "WinDivert.dll"))
compile_filter = helper.WinDivertHelperCompileFilter
evaluate = helper.WinDivertHelperEvalFilter


def packet(port, payload, outbound, v6, local=56230):
    a, b = ("2001:db8::1", "2001:db8::2") if v6 else ("192.0.2.100", "198.51.100.5")
    if not outbound:
        a, b, local, port = b, a, port, local
    addr = ipaddress.ip_address(a).packed + ipaddress.ip_address(b).packed
    udp = struct.pack("!HHHH", local, port, 8 + len(payload), 0) + payload
    if v6:
        return struct.pack("!IHBB", 6 << 28, len(udp), 17, 64) + addr + udp
    return struct.pack("!BBHHHBBH", 0x45, 0, 20 + len(udp), 0, 0, 64, 17, 0) + addr + udp


def validate(raw, auto):
    obj = ctypes.create_string_buffer(65536)
    error, pos = ctypes.c_char_p(), ctypes.c_uint()
    if not compile_filter(raw, 0, obj, len(obj), ctypes.byref(error), ctypes.byref(pos)):
        raise ValueError((error.value, pos.value))
    count = 0
    for v6 in (False, True):
        for outbound in (False, True):
            # WINDIVERT_ADDRESS, NETWORK layer. All fields except direction and IPv6 are zero.
            address = ctypes.create_string_buffer(80)
            struct.pack_into("<I", address, 8, outbound << 17 | v6 << 20)

            def check(port, data, expected, local=56230):
                nonlocal count
                p = packet(port, data, outbound, v6, local)
                got = evaluate(obj, p, len(p), address)
                assert got == int(expected), (v6, outbound, port, data[:6], got, expected)
                count += 1

            for port in (19294, 19344, 50000, 50044, 50100, 53232, 65535):
                for first in (0x80, 0x90, 0xbf):
                    check(port, bytes([first, 120]) + bytes(146), False)
                check(port, b"\x81\xc9" + bytes(30), False)
                check(port, bytes(8), False)
                check(port, bytes(9), False)
                # Other presets only capture the two original discovery ranges.
                enabled = auto or port <= 50100
                check(port, bytes(4), enabled)
                check(port, b"\x00\x01\x00\x46" + bytes(70), enabled)
                check(port, b"\x00\x01\x00\x00\x21\x12\xa4\x42" + bytes(12), enabled)
                check(port, b"\xc3" + bytes(1199), enabled)
            check(443, b"\xc3" + bytes(1199), True)
            check(443, b"\x80" + bytes(200), True)
            for port in (19293, 19345, 49999):
                check(port, b"\x80" + bytes(200), auto)
    return count


if __name__ == "__main__":
    plans = json.loads(subprocess.check_output(["node", "-e", """
        const {protectVoice}=require('./app-extracted/dist/electron/electron/services/voice');
        const {presets}=require('./resources/config/presets.json');
        console.log(JSON.stringify(presets.map(p=>[p.id,protectVoice(p.globalArgs.filter(a=>a.startsWith('--wf-')))])));
    """], cwd=ROOT))
    seen = {}
    with tempfile.TemporaryDirectory() as folder:
        dest = Path(folder) / "filter.txt"
        for name, args in plans:
            if tuple(args) not in seen:
                # --wf-save generates the full filter and exits without opening WinDivert.
                subprocess.run([BIN / "zaiq-engine.exe", "--wf-save=" + dest.as_posix(), *args],
                               cwd=BIN, check=True, capture_output=True, timeout=10)
                seen[tuple(args)] = validate(dest.read_bytes(), name == "auto")
    print(len(plans), "profiles,", len(seen), "distinct filters,", sum(seen.values()), "checks passed")
