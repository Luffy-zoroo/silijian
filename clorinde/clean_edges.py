"""真正修掉抠图白边：形态学腐蚀 1px + 最外圈颜色向内取实色。"""
import pngutil

W, H = 506, 684
w, h, px = pngutil.decode('assets/char_bust.png')
src = bytes(px)
BG = (216, 217, 216)


def dbg(o):
    return max(abs(src[o] - BG[0]), abs(src[o + 1] - BG[1]), abs(src[o + 2] - BG[2]))


alpha = bytearray(W * H)
for i in range(W * H):
    alpha[i] = src[i * 4 + 3]

# 1) 真·形态学腐蚀 1px：外圈整体收缩
er = bytearray(W * H)
for y in range(H):
    row = y * W
    for x in range(W):
        i = row + x
        m = alpha[i]
        if m == 0:
            er[i] = 0
            continue
        for dy in (-1, 0, 1):
            yy = y + dy
            if 0 <= yy < H:
                base = yy * W
                for dx in (-1, 0, 1):
                    xx = x + dx
                    if 0 <= xx < W:
                        v = alpha[base + xx]
                        if v < m:
                            m = v
        er[i] = m

# 2) 外圈 2px 内：颜色改用邻域"最实"像素（离背景最远）
out = bytearray(W * H * 4)
for y in range(H):
    for x in range(W):
        i = y * W + x
        o = i * 4
        a = er[i]
        if a == 0:
            continue
        r, g, b = src[o], src[o + 1], src[o + 2]

        # 是否处在轮廓带上（邻域里有透明像素）
        on_edge = False
        for dy in (-2, -1, 0, 1, 2):
            yy = y + dy
            if not (0 <= yy < H):
                continue
            for dx in (-2, -1, 0, 1, 2):
                xx = x + dx
                if 0 <= xx < W and er[yy * W + xx] == 0:
                    on_edge = True
                    break
            if on_edge:
                break

        if on_edge:
            best, bestd = None, -1
            for dy in range(-3, 4):
                yy = y + dy
                if not (0 <= yy < H):
                    continue
                for dx in range(-3, 4):
                    xx = x + dx
                    if not (0 <= xx < W):
                        continue
                    j = yy * W + xx
                    if er[j] < 200:
                        continue
                    d = dbg(j * 4)
                    if d > bestd:
                        bestd, best = d, j
            if best is not None and bestd > dbg(o):
                oo = best * 4
                r, g, b = src[oo], src[oo + 1], src[oo + 2]

        out[o] = r; out[o + 1] = g; out[o + 2] = b
        out[o + 3] = a

pngutil.encode('assets/char_bust.png', W, H, out)
print('edge rebuild done')
