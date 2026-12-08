"""Minimal pure-stdlib PNG decode/encode (8-bit RGB/RGBA, non-interlaced)."""
import struct, zlib

def decode(path):
    d = open(path, 'rb').read()
    pos, idat, info = 8, [], None
    while pos < len(d):
        ln = struct.unpack('>I', d[pos:pos + 4])[0]
        typ = d[pos + 4:pos + 8]
        data = d[pos + 8:pos + 8 + ln]
        pos += 12 + ln
        if typ == b'IHDR':
            w, h, bd, ct, cm, fm, il = struct.unpack('>IIBBBBB', data)
            info = (w, h, bd, ct, il)
        elif typ == b'IDAT':
            idat.append(data)
        elif typ == b'IEND':
            break
    w, h, bd, ct, il = info
    assert bd == 8 and il == 0, (bd, il)
    bpp = {0: 1, 2: 3, 4: 2, 6: 4}[ct]
    raw = zlib.decompress(b''.join(idat))
    stride = w * bpp
    out = bytearray(w * h * bpp)
    prev = bytearray(stride)
    p = 0
    for y in range(h):
        f = raw[p]; p += 1
        line = bytearray(raw[p:p + stride]); p += stride
        if f == 1:
            for i in range(bpp, stride):
                line[i] = (line[i] + line[i - bpp]) & 0xFF
        elif f == 2:
            for i in range(stride):
                line[i] = (line[i] + prev[i]) & 0xFF
        elif f == 3:
            for i in range(stride):
                a = line[i - bpp] if i >= bpp else 0
                line[i] = (line[i] + ((a + prev[i]) >> 1)) & 0xFF
        elif f == 4:
            for i in range(stride):
                a = line[i - bpp] if i >= bpp else 0
                b = prev[i]
                c = prev[i - bpp] if i >= bpp else 0
                pa, pb, pc = abs(b - c), abs(a - c), abs(a + b - 2 * c)
                pr = a if (pa <= pb and pa <= pc) else (b if pb <= pc else c)
                line[i] = (line[i] + pr) & 0xFF
        out[y * stride:(y + 1) * stride] = line
        prev = line
    if bpp == 3:
        rgba = bytearray(w * h * 4)
        for i in range(w * h):
            rgba[i * 4:i * 4 + 3] = out[i * 3:i * 3 + 3]
            rgba[i * 4 + 3] = 255
        return w, h, rgba
    return w, h, out

def encode(path, w, h, rgba):
    raw = bytearray()
    stride = w * 4
    for y in range(h):
        raw.append(0)
        raw += rgba[y * stride:(y + 1) * stride]
    def chunk(t, data):
        c = struct.pack('>I', len(data)) + t + data
        return c + struct.pack('>I', zlib.crc32(t + data) & 0xFFFFFFFF)
    out = b'\x89PNG\r\n\x1a\n'
    out += chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0))
    out += chunk(b'IDAT', zlib.compress(bytes(raw), 9))
    out += chunk(b'IEND', b'')
    open(path, 'wb').write(out)
    return len(out)

def get(w, h, rgba, x, y):
    i = (y * w + x) * 4
    return tuple(rgba[i:i + 4])

def crop_scale(w, h, rgba, x0, y0, x1, y1, scale=1.0):
    cw, ch = int((x1 - x0) * scale), int((y1 - y0) * scale)
    out = bytearray(cw * ch * 4)
    for oy in range(ch):
        sy = int(y0 + oy / scale)
        if sy >= h: sy = h - 1
        for ox in range(cw):
            sx = int(x0 + ox / scale)
            if sx >= w: sx = w - 1
            si = (sy * w + sx) * 4
            di = (oy * cw + ox) * 4
            out[di:di + 4] = rgba[si:si + 4]
    return cw, ch, out
