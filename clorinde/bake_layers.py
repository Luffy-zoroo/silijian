"""Bake overlay layers: closed eyes (real skin texture, stretched lid) + open mouth."""
import pngutil

W, H = 506, 684
w, h, base = pngutil.decode('assets/char_bust.png')
assert (w, h) == (W, H)

EYES = [
    dict(x=202, y=201, w=16, h=16, a=0.50),   # 画面左（被刘海遮）
    dict(x=250, y=201, w=28, h=17, a=0.96),   # 画面右（清晰）
]
MOUTH = dict(cx=232, top=248, w=27, maxopen=7.0)


def src(x, y):
    if not (0 <= x < W and 0 <= y < H):
        return None
    o = (y * W + x) * 4
    if base[o + 3] < 100:
        return None
    return base[o], base[o + 1], base[o + 2]


def put(buf, x, y, r, g, b, a):
    if not (0 <= x < W and 0 <= y < H) or a <= 0:
        return
    o = (y * W + x) * 4
    if base[o + 3] < 100:
        return
    da = buf[o + 3] / 255.0
    sa = min(1.0, a)
    oa = sa + da * (1 - sa)
    if oa <= 0:
        return
    for i, v in enumerate((r, g, b)):
        buf[o + i] = int((v * sa + buf[o + i] * da * (1 - sa)) / oa)
    buf[o + 3] = int(oa * 255)


eyes = bytearray(W * H * 4)

for e in EYES:
    ex, ey, ew, eh, ga = e['x'], e['y'], e['w'], e['h'], e['a']

    band = max(8, int(eh * 0.9))        # 取自眼睛正上方的上眼皮纹理带
    sy0 = ey - band
    dy0 = ey - 2
    dy1 = ey + eh * 0.95

    for xx in range(ex - 1, ex + ew + 1):
        hf = min(1.0, min(xx - ex + 1, ex + ew - xx) / 2.2)
        if hf <= 0:
            continue
        for yy in range(int(dy0), int(dy1) + 1):
            t = (yy - dy0) / max(1.0, dy1 - dy0)
            t = min(1.0, max(0.0, t))
            u = (xx - ex) / max(1, ew - 1)
            arc = (1 - (2 * u - 1) ** 2) * 0.14
            sy = sy0 + (t - arc) * (band - 1)
            sy = max(sy0, min(ey - 1, sy))
            y0 = int(sy)
            fr = sy - y0
            c1 = src(xx, y0)
            c2 = src(xx, min(ey - 1, y0 + 1))
            if not c1:
                continue
            if not c2:
                c2 = c1
            c = tuple(c1[i] * (1 - fr) + c2[i] * fr for i in range(3))
            # 整体压暗贴合眼窝，越靠下越暗（眼皮下的阴影）
            k = 1.0 - 0.055 - 0.14 * t * t
            fade = min(1.0, (yy - dy0 + 1) / 2.5)
            put(eyes, xx, yy, c[0] * k, c[1] * k, c[2] * k, ga * hf * fade)

    # 眼睑下缘阴影：一条柔和的暗带，让闭合的眼皮有厚度
    for xx in range(ex, ex + ew):
        u = (xx - ex) / max(1, ew - 1)
        arc = (1 - (2 * u - 1) ** 2)
        yy = dy1 - 0.5 - arc * 1.2
        hf = min(1.0, min(xx - ex + 1, ex + ew - xx) / 2.2)
        for d in range(5):
            t = d / 4.0
            put(eyes, xx, int(yy) + d,
                214 - 30 * t, 176 - 26 * t, 168 - 24 * t,
                0.30 * (1 - t) * ga * hf)

    # 睫毛：清晰的一道弧
    for xx in range(ex, ex + ew):
        u = (xx - ex) / max(1, ew - 1)
        arc = (1 - (2 * u - 1) ** 2)
        yy = dy1 - 1 - arc * 1.2
        hf = min(1.0, min(xx - ex + 1, ex + ew - xx) / 2.2)
        for d in range(3):
            put(eyes, xx, int(yy) + d, 40, 28, 42,
                0.80 * (1.0 - d * 0.3) * ga * hf)

pngutil.encode('assets/char_eyes_closed.png', W, H, eyes)

# ---------------- mouth ----------------
mouth = bytearray(W * H * 4)
mo = MOUTH
L, mw = mo['maxopen'], mo['w']
for yy in range(int(mo['top']) - 1, int(mo['top'] + L) + 3):
    for xx in range(int(mo['cx'] - mw / 2) - 2, int(mo['cx'] + mw / 2) + 3):
        dx = (xx - mo['cx']) / (mw / 2)
        dy = (yy - (mo['top'] + L / 2)) / (L / 2)
        rr = dx * dx + dy * dy
        if rr > 1.06:
            continue
        a = 1.0 if rr <= 0.9 else 0.5
        t = (yy - mo['top']) / max(1, L)
        c = (74, 32, 36) if t < .5 else ((116, 50, 52) if t < .8 else (150, 84, 80))
        fade = min(1.0, max(0.0, (yy - (mo['top'] - 1.2)) / 2.0))
        put(mouth, xx, yy, c[0], c[1], c[2], 0.94 * a * fade)

pngutil.encode('assets/char_mouth_open.png', W, H, mouth)
print('layers ok')
