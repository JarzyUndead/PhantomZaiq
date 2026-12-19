"""Build the hidden WinDivert kit for PhantomZaiq.

Inputs (resources/runtime/bin):
  WinDivert.dll      - official WinDivert 2.2.2 DLL (user-mode loader)
  WinDivert64.sys    - official signed WinDivert 2.2.2 driver
  zaiq-engine.exe    - winws2 engine (imports WinDivert.dll)

Outputs (same dir):
  NetFltr01.dll          - same DLL with renamed service / driver file / export names
  NetFltr0164.sys        - byte-identical copy of the signed WinDivert64.sys
  zaiq-engine-stealth.exe- engine copy with import table pointing to NetFltr01.dll

The signed driver stays untouched (its Authenticode signature remains valid);
only the user-mode DLL strings and the engine import table are rewritten.
"""
import os, shutil, struct, sys
import pefile

HERE = os.path.dirname(os.path.abspath(__file__))
BIN = os.path.normpath(os.path.join(HERE, "..", "resources", "runtime", "bin"))

OLD_SVC = b"WinDivert"          # 9 chars
NEW_SVC = b"NetFltr01"          # 9 chars
OLD_SYS = b"\\WinDivert64.sys"  # 15 chars
NEW_SYS = b"\\NetFltr0164.sys"  # 15 chars
OLD_MUTEX = b"WinDivertDriverInstallMutex"      # 27 chars
NEW_MUTEX = b"NetFltr01DriverInstallMutex"      # 27 chars
OLD_DLL = b"WinDivert.dll"      # 13 chars
NEW_DLL = b"NetFltr01.dll"      # 13 chars

def u16(s):
    if isinstance(s, str):
        s = s.encode("ascii")
    return s.decode("ascii").encode("utf-16le")

def rva_to_off(pe, rva):
    return pe.get_offset_from_rva(rva)

def patch_bytes(buf, off, old, new, what):
    assert len(old) == len(new), (what, len(old), len(new))
    assert buf[off:off + len(old)] == old, "%s: unexpected bytes at 0x%x: %r" % (what, off, buf[off:off+len(old)])
    buf[off:off + len(old)] = new

def build_dll():
    src = os.path.join(BIN, "WinDivert.dll")
    dst = os.path.join(BIN, "NetFltr01.dll")
    buf = bytearray(open(src, "rb").read())
    pe = pefile.PE(data=bytes(buf), fast_load=True)

    # 1) UTF-16 strings (service name, driver file, install mutex) and ASCII eventlog path.
    patched = 0
    for old, new, what in [
        (u16(OLD_SVC) + b"\x00\x00", u16(NEW_SVC) + b"\x00\x00", "svc"),
        (u16(OLD_SYS) + b"\x00\x00", u16(NEW_SYS) + b"\x00\x00", "sys"),
        (u16(OLD_MUTEX) + b"\x00\x00", u16(NEW_MUTEX) + b"\x00\x00", "mutex"),
    ]:
        # the standalone service name is the one NOT prefixed by "\\.\" and NOT part of a longer name
        start = 0
        while True:
            i = buf.find(old, start)
            if i < 0:
                break
            if what == "svc":
                prev = bytes(buf[i - 8:i])
                # skip device path L"\\\\.\\WinDivert" and longer strings
                if prev == u16("\\\\.\\"):
                    start = i + 1
                    continue
            buf[i:i + len(old)] = new
            patched += 1
            start = i + len(new)
    # ASCII eventlog: System\CurrentControlSet\Services\EventLog\System\WinDivert\0
    old_ev = b"EventLog\\System\\" + OLD_SVC + b"\x00"
    new_ev = b"EventLog\\System\\" + NEW_SVC + b"\x00"
    i = buf.find(old_ev)
    assert i >= 0, "eventlog string not found"
    buf[i:i + len(old_ev)] = new_ev
    patched += 1
    print("DLL string patches:", patched)

    # 2) Export names + export directory DLL name.
    pe.parse_data_directories(directories=[pefile.DIRECTORY_ENTRY["IMAGE_DIRECTORY_ENTRY_EXPORT"]])
    exp = pe.DIRECTORY_ENTRY_EXPORT
    if exp.name:
        off = rva_to_off(pe, exp.struct.Name)
        if bytes(buf[off:off + len(OLD_DLL)]) == OLD_DLL:
            patch_bytes(buf, off, OLD_DLL, NEW_DLL, "export dll name")
    n_exp = 0
    for sym in exp.symbols:
        if sym.name:
            off = rva_to_off(pe, sym.name_offset if hasattr(sym, "name_offset") else 0) if False else None
    # pefile doesn't expose name offset directly; walk AddressOfNames manually.
    dd = pe.OPTIONAL_HEADER.DATA_DIRECTORY[0]
    name_rvas = []
    off_names = rva_to_off(pe, exp.struct.AddressOfNames)
    for k in range(exp.struct.NumberOfNames):
        rva = struct.unpack_from("<I", buf, off_names + 4 * k)[0]
        name_rvas.append(rva)
    for rva in name_rvas:
        off = rva_to_off(pe, rva)
        if bytes(buf[off:off + len(OLD_SVC)]) == OLD_SVC:
            buf[off:off + len(OLD_SVC)] = NEW_SVC
            n_exp += 1
    print("DLL export names patched:", n_exp, "of", len(name_rvas))

    open(dst, "wb").write(bytes(buf))
    # report any remaining 'WinDivert' occurrences
    rem = []
    for m_start in range(len(buf)):
        pass
    import re
    for m in re.finditer(re.escape(b"WinDivert"), bytes(buf)):
        rem.append(("ascii", m.start()))
    for m in re.finditer(re.escape(u16(b"WinDivert")), bytes(buf)):
        ctx = bytes(buf[max(0, m.start()-8):m.start()+40])
        rem.append(("utf16", m.start(), ctx.decode("utf-16le", "replace").encode("unicode_escape").decode()))
    print("remaining WinDivert occurrences in DLL:", len(rem))
    for r in rem[:12]:
        print("   ", r)
    print("wrote", dst, os.path.getsize(dst))

def build_sys():
    src = os.path.join(BIN, "WinDivert64.sys")
    dst = os.path.join(BIN, "NetFltr0164.sys")
    shutil.copyfile(src, dst)
    print("copied driver ->", dst)

def build_engine():
    src = os.path.join(BIN, "zaiq-engine.exe")
    dst = os.path.join(BIN, "zaiq-engine-stealth.exe")
    buf = bytearray(open(src, "rb").read())
    pe = pefile.PE(data=bytes(buf))
    found_dll = False
    n_names = 0
    for entry in pe.DIRECTORY_ENTRY_IMPORT:
        dll = entry.dll
        if dll.lower() != OLD_DLL.lower():
            continue
        # patch DLL name string (descriptor Name RVA -> file offset)
        # locate descriptor: search for the dll bytes and patch there (unique)
        i = buf.find(OLD_DLL + b"\x00")
        assert i >= 0, "DLL name string not found"
        buf[i:i + len(OLD_DLL)] = NEW_DLL
        found_dll = True
        # patch imported function names via OriginalFirstThunk (or FirstThunk)
        imp = entry
        # find the descriptor struct for this dll
        # pefile gives entry.imports list with name & hint/name RVA? ImportData has 'address' (IAT RVA) and struct_table.
        for sym in entry.imports:
            nm = sym.name
            if nm and nm.startswith(OLD_SVC):
                # sym.address is the IAT entry RVA; the hint/name entry is referenced by the thunk.
                # search the name bytes (unique enough, NUL terminated) and patch prefix.
                pat = nm + b"\x00"
                # find all occurrences of the full name w/ NUL; must patch the one in the import name table
                start = 0
                patched_any = False
                while True:
                    j = buf.find(pat, start)
                    if j < 0:
                        break
                    # only patch if previous bytes look like a 2-byte hint then name (i.e. name not part of longer string)
                    # nm itself starts with WinDivert so a longer string would not match pat (NUL terminated)
                    buf[j:j + len(OLD_SVC)] = NEW_SVC
                    patched_any = True
                    n_names += 1
                    start = j + len(pat)
        break
    assert found_dll, "WinDivert.dll import not found in engine"
    print("engine: dll name patched, import function names patched:", n_names)
    open(dst, "wb").write(bytes(buf))
    print("wrote", dst, os.path.getsize(dst))

if __name__ == "__main__":
    build_dll()
    build_sys()
    build_engine()
