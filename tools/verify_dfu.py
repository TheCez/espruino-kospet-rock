#!/usr/bin/env python3
"""Independent check of a Nordic secure-DFU app package for the Kospet Rock/C16.
Contract taken from the working community packages (Jeffmer 2v10 ROCK, fanoush 2v21 magic3),
whose init packets verify with Espruino's default DFU key:
  app-only, hw_version 52, sd_req {0xa9,0xb6,0xae}, ECDSA-P256 over the InitCommand.
Also checks the image lies in [0x26000, 0xF5000) (S140 end .. Espruino's own pairing storage, then the bootloader).
Usage: verify_dfu.py <package.zip> <app.elf> <espruino-tree>"""
import hashlib, io, json, subprocess, sys, zipfile
from cryptography.hazmat.primitives import serialization, hashes
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature

def varint(b, i):
    v = s = 0
    while True:
        x = b[i]; i += 1; v |= (x & 0x7f) << s; s += 7
        if x < 0x80: return v, i

def fields(b):  # minimal protobuf reader -> list of (field, wiretype, value)
    i, out = 0, []
    while i < len(b):
        k, i = varint(b, i); f, t = k >> 3, k & 7
        if t == 0: v, i = varint(b, i)
        elif t == 2: n, i = varint(b, i); v = b[i:i+n]; i += n
        else: raise ValueError("unsupported wire type %d" % t)
        out.append((f, t, v))
    return out

def main(zpath, elf, tree):
    z = zipfile.ZipFile(zpath); m = json.loads(z.read("manifest.json"))["manifest"]
    assert list(m) == ["application"], "package must be application-only: %s" % list(m)
    dat, binf = z.read(m["application"]["dat_file"]), z.read(m["application"]["bin_file"])
    packet = dict((f, v) for f, t, v in fields(dat)); signed = fields(packet[2])
    command = [v for f, t, v in signed if f == 1][0]; sig = [v for f, t, v in signed if f == 3][0]
    init = [v for f, t, v in fields(command) if f == 2][0]; ini = fields(init)
    get = lambda n: [v for f, t, v in ini if f == n]
    sd_req = set(); p = get(3)[0]; j = 0
    while j < len(p): v, j = varint(p, j); sd_req.add(v)
    assert get(2) == [52], "hw_version %s" % get(2)
    assert sd_req == {0xa9, 0xb6, 0xae}, "sd_req %s" % sorted(map(hex, sd_req))
    assert get(4) == [0], "type must be APPLICATION"
    assert get(7) == [len(binf)], "app_size mismatch"
    h = [v for f, t, v in fields(get(8)[0]) if f == 2][0]
    assert h == hashlib.sha256(binf).digest()[::-1], "hash mismatch"
    key = serialization.load_pem_private_key(open(tree + "/targets/nrf5x_dfu/dfu_private_key.pem", "rb").read(), None).public_key()
    key.verify(encode_dss_signature(int.from_bytes(sig[:32][::-1], "big"), int.from_bytes(sig[32:][::-1], "big")), init, ec.ECDSA(hashes.SHA256()))
    hdr = subprocess.run([tree + "/arm-gnu-toolchain-13.2.Rel1-x86_64-arm-none-eabi/bin/arm-none-eabi-readelf", "-lW", elf], capture_output=True, text=True).stdout
    loads = [l.split() for l in hdr.splitlines() if l.strip().startswith("LOAD")]
    flash = [(int(x[3], 16), int(x[3], 16) + int(x[4], 16)) for x in loads if int(x[3], 16) < 0x20000000 and int(x[4], 16) > 0]
    lo, hi = min(a for a, b in flash), max(b for a, b in flash)
    assert lo == 0x26000, "app must start at 0x26000 (got %#x)" % lo
    assert hi <= 0xF5000, "app overlaps the pairing storage or the bootloader (ends %#x)" % hi
    assert hi - lo == len(binf), "bin size %d != flash span %d" % (len(binf), hi - lo)
    print("DFU_OK app=%d bytes span=%#x..%#x sd_req=%s hw=52 signature=espruino-default" % (len(binf), lo, hi, sorted(map(hex, sd_req))))

if __name__ == "__main__":
    main(*sys.argv[1:4])
