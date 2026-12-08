"""合成一段动效 GIF：眨眼 + 说话循环（纯标准库）。"""
import pngutil, struct

SCALE = 0.75
W = int(506 * SCALE)
H = int(684 * SCALE)

_, _, base = pngutil.decode('assets/char_bust.png')
_, _, eyeL = pngutil.decode('assets/char_eyes_closed.png')
_, _, mouthL = pngutil.decode('assets/char_mouth_open.png')


def down(buf, w, h):
    out = bytearray(W * H * 4)
    for y in range(H):
        sy = min(h - 1, int(y / SCALE))
        for x in range(W):
            sx = min(w - 1, int(x / SCALE))
            si = (sy * w + sx) * 4
            di = (y * W + x) * 4
            out[di:di + 4] = buf[si:si + 4]
    return out


BS = down(base, 506, 684)
ES = down(eyeL, 506, 684)
MS = down(mouthL, 506, 684)

# 缩放后的图层坐标
EYE_X, EYE_Y, EYE_W, EYE_H = int(193 * SCALE), int(192 * SCALE), int(94 * SCALE), int(37 * SCALE)
MO_X, MO_Y, MO_W, MO_H = int(217 * SCALE), int(247 * SCALE), int(31 * SCALE), int(10 * SCALE)

BG = [(19, 23, 41), (19, 23, 41)]


def backdrop():
    out = bytearray(W * H * 4)
    for y in range(H):
        t = y / H
        r = int(BG[0][0] + (BG[1][0] - BG[0][0]) * t)
        g = int(BG[0][1] + (BG[1][1] - BG[0][1]) * t)
        b = int(BG[0][2] + (BG[1][2] - BG[0][2]) * t)
        o = y * W * 4
        for x in range(W):
            p = o + x * 4
            out[p] = r; out[p + 1] = g; out[p + 2] = b; out[p + 3] = 255
    return out


BACK = backdrop()


def over(dst, di, sr, sg, sb, a):
    if a <= 0:
        return
    da = dst[di + 3] / 255.0
    oa = a + da * (1 - a)
    if oa <= 0:
        return
    dst[di] = int((sr * a + dst[di] * da * (1 - a)) / oa)
    dst[di + 1] = int((sg * a + dst[di + 1] * da * (1 - a)) / oa)
    dst[di + 2] = int((sb * a + dst[di + 2] * da * (1 - a)) / oa)
    dst[di + 3] = int(oa * 255)


def frame(eye_open, mouth):
    buf = bytearray(BACK)
    # 角色
    for y in range(H):
        o = y * W * 4
        for x in range(W):
            si = o + x * 4
            a = BS[si + 3] / 255.0
            if a <= 0:
                continue
            over(buf, si, BS[si], BS[si + 1], BS[si + 2], a)

    # 闭眼：从上往下裁
    k = 1 - eye_open
    if k > 0.02:
        cut = int(EYE_H * min(1, k))
        for y in range(EYE_Y, min(H, EYE_Y + cut)):
            o = y * W * 4
            for x in range(EYE_X, min(W, EYE_X + EYE_W)):
                si = o + x * 4
                a = ES[si + 3] / 255.0
                if a > 0:
                    over(buf, si, ES[si], ES[si + 1], ES[si + 2], a)

    # 张嘴：缩放
    if mouth > 0.03:
        dh = max(1, int(MO_H * mouth))
        dw = max(1, int(MO_W * (1 - 0.28 * mouth)))
        dx = MO_X + (MO_W - dw) // 2
        for j in range(dh):
            sy = MO_Y + int(j * MO_H / dh)
            ty = MO_Y + j
            if ty >= H:
                break
            for i in range(dw):
                sx = MO_X + int(i * MO_W / dw)
                si = (sy * W + sx) * 4
                di = (ty * W + dx + i) * 4
                a = MS[si + 3] / 255.0
                if a > 0:
                    over(buf, di, MS[si], MS[si + 1], MS[si + 2], a)
    return buf


# ---------------- 帧序列 ----------------
frames = []
# 静止
for _ in range(4):
    frames.append(frame(1.0, 0))
# 眨眼
for v in (0.55, 0.15, 0.0, 0.0, 0.35, 0.8):
    frames.append(frame(v, 0))
frames.append(frame(1.0, 0))
# 静止
for _ in range(3):
    frames.append(frame(1.0, 0))
# 说话
import math
DT = 0.07   # 与 GIF 帧延时一致（7cs）
T0 = 0.0
for i in range(22):
    t = T0 + i * DT
    tt = t * 10.5
    v = 0.50 + 0.26 * math.sin(tt) + 0.13 * math.sin(tt * 2.37 + 1.1) + 0.07 * math.sin(tt * 4.11 + 2.4)
    frames.append(frame(1.0, max(0.16, min(1.0, v))))
for _ in range(3):
    frames.append(frame(1.0, 0))

print('frames:', len(frames))

# ---------------- 自适应调色板 ----------------
# 统计颜色直方图（每通道 5 位）
hist = {}
for f in frames:
    for i in range(W * H):
        o = i * 4
        k = ((f[o] >> 3) << 10) | ((f[o + 1] >> 3) << 5) | (f[o + 2] >> 3)
        hist[k] = hist.get(k, 0) + 1

# 取出现最多的 255 个桶，用桶内均值作为调色板颜色
top = sorted(hist.items(), key=lambda kv: -kv[1])[:255]
PAL = []
for k, _ in top:
    r = ((k >> 10) & 31) << 3
    g = ((k >> 5) & 31) << 3
    b = (k & 31) << 3
    PAL.append((r + 4, g + 4, b + 4))

# 用直方图里真实像素的均值修正一下
acc = {}
for f in frames:
    for i in range(W * H):
        o = i * 4
        k = ((f[o] >> 3) << 10) | ((f[o + 1] >> 3) << 5) | (f[o + 2] >> 3)
        a = acc.get(k)
        if a is None:
            acc[k] = [f[o], f[o + 1], f[o + 2], 1]
        else:
            a[0] += f[o]; a[1] += f[o + 1]; a[2] += f[o + 2]; a[3] += 1
for idx, (k, _) in enumerate(top):
    a = acc[k]
    PAL[idx] = (a[0] // a[3], a[1] // a[3], a[2] // a[3])

while len(PAL) < 256:
    PAL.append((0, 0, 0))

# 预计算 32x32x32 -> 调色板索引
LUT = bytearray(32768)
for k in range(32768):
    r = ((k >> 10) & 31) << 3
    g = ((k >> 5) & 31) << 3
    b = (k & 31) << 3
    best, bd = 0, 1 << 30
    for pi, (pr, pg, pb) in enumerate(PAL[:255]):
        d = (pr - r) ** 2 + (pg - g) ** 2 + (pb - b) ** 2
        if d < bd:
            bd, best = d, pi
    LUT[k] = best
print('palette built')


def quant(buf):
    out = bytearray(W * H)
    for i in range(W * H):
        o = i * 4
        out[i] = LUT[((buf[o] >> 3) << 10) | ((buf[o + 1] >> 3) << 5) | (buf[o + 2] >> 3)]
    return out


print('quantizing…')
QFRAMES = [quant(f) for f in frames]


# ---------------- GIF 编码 ----------------
def lzw(data, min_code_size=8):
    clear = 1 << min_code_size
    end = clear + 1
    table = {bytes([i]): i for i in range(clear)}
    next_code = end + 1
    code_size = min_code_size + 1

    out = bytearray()
    bitbuf = 0
    bitcnt = 0

    def emit(code):
        nonlocal bitbuf, bitcnt
        bitbuf |= code << bitcnt
        bitcnt += code_size
        while bitcnt >= 8:
            out.append(bitbuf & 0xFF)
            bitbuf >>= 8
            bitcnt -= 8

    emit(clear)
    if not data:
        emit(end)
    else:
        cur = bytes([data[0]])
        for byte in data[1:]:
            nxt = cur + bytes([byte])
            if nxt in table:
                cur = nxt
            else:
                emit(table[cur])
                if next_code < 4096:
                    table[nxt] = next_code
                    next_code += 1
                    if next_code > (1 << code_size) and code_size < 12:
                        code_size += 1
                else:
                    emit(clear)
                    table = {bytes([i]): i for i in range(clear)}
                    next_code = end + 1
                    code_size = min_code_size + 1
                cur = bytes([byte])
        emit(table[cur])
        emit(end)
    if bitcnt > 0:
        out.append(bitbuf & 0xFF)
    return bytes(out)


def sub_blocks(data):
    out = bytearray()
    i = 0
    n = len(data)
    while i < n:
        chunk = data[i:i + 255]
        out.append(len(chunk))
        out += chunk
        i += 255
    out.append(0)
    return bytes(out)


def build_gif(path, frames_q, delay_cs=8):
    g = bytearray()
    g += b'GIF89a'
    g += struct.pack('<HHBBB', W, H, 0xF7, 0, 0)   # GCT 256 色
    for c in PAL:
        g += bytes(c)
    # loop
    g += b'\x21\xFF\x0BNETSCAPE2.0\x03\x01\x00\x00\x00'
    for q in frames_q:
        g += b'\x21\xF9\x04\x00' + struct.pack('<H', delay_cs) + b'\x00\x00'
        g += b'\x2C' + struct.pack('<HHHH', 0, 0, W, H) + b'\x00'
        g += b'\x08' + sub_blocks(lzw(q))
    g += b'\x3B'
    open(path, 'wb').write(bytes(g))
    return len(g)


size = build_gif('演示_眨眼与说话.gif', QFRAMES, 7)
print('gif written: %.2f MB' % (size / 1024 / 1024))
