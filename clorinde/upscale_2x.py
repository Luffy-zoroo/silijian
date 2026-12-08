"""2 倍超分（双线性 + 轻度锐化），并给嘴唇上淡色。"""
import pngutil, math

SRC_W, SRC_H = 506, 684
W, H = SRC_W * 2, SRC_H * 2

w, h, px = pngutil.decode('assets/char_bust.png')


def sample(x, y):
    x = max(0, min(w - 1, int(x)))
    y = max(0, min(h - 1, int(y)))
    o = (y * w + x) * 4
    return px[o], px[o + 1], px[o + 2], px[o + 3]


# ---- 双线性放大 ----
big = bytearray(W * H * 4)
S = 2.0
for oy in range(H):
    sy = (oy + 0.5) / S - 0.5
    y0 = int(math.floor(sy)); fy = sy - y0
    for ox in range(W):
        sx = (ox + 0.5) / S - 0.5
        x0 = int(math.floor(sx)); fx = sx - x0
        c00 = sample(x0, y0); c10 = sample(x0 + 1, y0)
        c01 = sample(x0, y0 + 1); c11 = sample(x0 + 1, y0 + 1)
        o = (oy * W + ox) * 4
        for i in range(4):
            big[o + i] = int(
                c00[i] * (1 - fx) * (1 - fy) + c10[i] * fx * (1 - fy)
                + c01[i] * (1 - fx) * fy + c11[i] * fx * fy)
print('upscaled')

# ---- 轻度锐化（unsharp，只作用于 RGB）----
out = bytearray(big)
AMT = 0.45
K = [1, 2, 1, 2, 4, 2, 1, 2, 1]
for y in range(1, H - 1):
    row = y * W
    for x in range(1, W - 1):
        i = row + x
        o = i * 4
        a = big[o + 3]
        if a < 40:
            continue
        for ch in range(3):
            acc = 0
            k = 0
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    j = ((y + dy) * W + (x + dx)) * 4 + ch
                    acc += big[j] * K[k]
                    k += 1
            blur = acc / 16.0
            v = big[o + ch] + AMT * (big[o + ch] - blur)
            out[o + ch] = 0 if v < 0 else (255 if v > 255 else int(v))
print('sharpened')

# ---- 唇色：按用户要求取消，保持原图淡唇 ----

pngutil.encode('assets/char_bust_2x.png', W, H, out)
print('saved', W, H)
