"""Cut the character out of the flat background, crop to a bust shot, save RGBA png."""
import pngutil
from collections import deque

SRC = 'assets/front.png'
BG = (216, 217, 216)
HARD = 16      # color distance above which a pixel is definitely foreground
SOFT = 5       # below this it is definitely background

# crop window (bust shot: top of hair to chest)
X0, Y0, X1, Y1 = 286, 42, 792, 726

w, h, px = pngutil.decode(SRC)
cw, ch, cp = pngutil.crop_scale(w, h, px, X0, Y0, X1, Y1, 1.0)
print('crop', cw, ch)

def dist(i):
    return max(abs(cp[i] - BG[0]), abs(cp[i + 1] - BG[1]), abs(cp[i + 2] - BG[2]))

n = cw * ch
is_bg = bytearray(n)
q = deque()
for x in range(cw):
    for y in (0, ch - 1):
        i = y * cw + x
        if dist(i * 4) <= HARD and not is_bg[i]:
            is_bg[i] = 1; q.append(i)
for y in range(ch):
    for x in (0, cw - 1):
        i = y * cw + x
        if dist(i * 4) <= HARD and not is_bg[i]:
            is_bg[i] = 1; q.append(i)
while q:
    i = q.popleft()
    x, y = i % cw, i // cw
    for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        nx, ny = x + dx, y + dy
        if 0 <= nx < cw and 0 <= ny < ch:
            j = ny * cw + nx
            if not is_bg[j] and dist(j * 4) <= HARD:
                is_bg[j] = 1; q.append(j)
print('bg pixels', sum(is_bg), '/', n)

# build alpha with a soft rim
for i in range(n):
    o = i * 4
    if is_bg[i]:
        x, y = i % cw, i // cw
        near_fg = False
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                nx, ny = x + dx, y + dy
                if 0 <= nx < cw and 0 <= ny < ch and not is_bg[ny * cw + nx]:
                    near_fg = True
        if near_fg:
            d = dist(o)
            a = (d - SOFT) / float(HARD - SOFT)
            a = 0.0 if a < 0 else (1.0 if a > 1 else a)
            cp[o + 3] = int(a * 255)
        else:
            cp[o + 3] = 0
    else:
        cp[o + 3] = 255

# decontaminate the soft rim so no grey halo shows on dark backgrounds
for i in range(n):
    o = i * 4
    a = cp[o + 3] / 255.0
    if 0 < a < 1:
        for k in range(3):
            v = (cp[o + k] - (1 - a) * BG[k]) / a
            cp[o + k] = 0 if v < 0 else (255 if v > 255 else int(v))

print('write', pngutil.encode('assets/char_bust.png', cw, ch, cp))
