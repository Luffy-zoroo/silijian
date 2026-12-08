"""把 AI 生成的闭眼区域烘焙成运行时叠加图层（透明背景 + 边缘羽化）。"""
import pngutil, math

W, H = 506, 684
w, h, base = pngutil.decode('assets/char_bust.png')
g = 'assets/gen/Anime_cel_shaded_character_fac_2026-12-03T09-55-29.png'
gw, gh, gp = pngutil.decode(g)

S = 1024 / 196.0
GX0, GY0, GX1, GY1 = 212, 210, 704, 402
BX0, BY0, BX1, BY1 = GX0 / S + 152, GY0 / S + 152, GX1 / S + 152, GY1 / S + 152
DW, DH = int(round(BX1 - BX0)), int(round(BY1 - BY0))
OX, OY = int(round(BX0)), int(round(BY0))


def gs(x, y):
    x = max(0, min(gw - 1, int(x)))
    y = max(0, min(gh - 1, int(y)))
    o = (y * gw + x) * 4
    return gp[o], gp[o + 1], gp[o + 2]


patch = [[None] * DW for _ in range(DH)]
for j in range(DH):
    sy = GY0 + (j + 0.5) * ((GY1 - GY0) / DH) - 0.5
    y0 = int(math.floor(sy)); fy = sy - y0
    for i in range(DW):
        sx = GX0 + (i + 0.5) * ((GX1 - GX0) / DW) - 0.5
        x0 = int(math.floor(sx)); fx = sx - x0
        c00 = gs(x0, y0); c10 = gs(x0 + 1, y0)
        c01 = gs(x0, y0 + 1); c11 = gs(x0 + 1, y0 + 1)
        patch[j][i] = [c00[k] * (1 - fx) * (1 - fy) + c10[k] * fx * (1 - fy)
                       + c01[k] * (1 - fx) * fy + c11[k] * fx * fy for k in range(3)]


def is_skin(c):
    r, gg, b = c
    return r > 200 and gg > 170 and b > 160 and r > gg > b - 10 and (r - b) < 70


sg = [0, 0, 0]; sb = [0, 0, 0]; n = 0
for j in range(DH):
    for i in range(DW):
        yy, xx = OY + j, OX + i
        if not (0 <= xx < W and 0 <= yy < H):
            continue
        o = (yy * W + xx) * 4
        if base[o + 3] < 100:
            continue
        bc = (base[o], base[o + 1], base[o + 2])
        gc = tuple(int(v) for v in patch[j][i])
        if is_skin(bc) and is_skin(gc):
            for k in range(3):
                sg[k] += gc[k]; sb[k] += bc[k]
            n += 1
if n > 200:
    d = [(sb[k] - sg[k]) / n for k in range(3)]
    for j in range(DH):
        for i in range(DW):
            for k in range(3):
                patch[j][i][k] = max(0, min(255, patch[j][i][k] + d[k]))

layer = bytearray(W * H * 4)
FE = 6.0
for j in range(DH):
    for i in range(DW):
        a = min(1.0, (i + 1) / FE, (DW - i) / FE, (j + 1) / FE, (DH - j) / FE)
        a = max(0.0, min(1.0, a)) * 0.99
        yy, xx = OY + j, OX + i
        if not (0 <= xx < W and 0 <= yy < H):
            continue
        o = (yy * W + xx) * 4
        if base[o + 3] < 100:
            continue
        c = patch[j][i]
        layer[o] = int(c[0]); layer[o + 1] = int(c[1]); layer[o + 2] = int(c[2])
        layer[o + 3] = int(a * 255)

pngutil.encode('assets/char_eyes_closed.png', W, H, layer)
print('closed-eye layer: box=(%d,%d) size=%dx%d' % (OX, OY, DW, DH))
