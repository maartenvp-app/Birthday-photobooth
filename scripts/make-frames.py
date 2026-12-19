"""draws the three birthday frames as pixel art and rewrites frames/manifest.json.

every frame is drawn on a 200x360 grid and blown up 5x with nearest-neighbour,
so it lands at 1000x1800 like the hand-drawn frames it replaced. the photo
windows are cut out last, so nothing decorative can ever end up over a face.

    python3 scripts/make-frames.py
"""
import json, math, os, random
import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'public', 'frames')
FONT = next(p for p in [
    '/usr/share/fonts/truetype/google-fonts/Poppins-Bold.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
] if os.path.exists(p))

P = 5
GW, GH = 200, 360
BODY = (34, 26, 166, 352)                 # x0, y0, x1, y1 on the grid
WINDOWS = [(46, 40, 154, 104), (46, 106, 154, 170), (46, 172, 154, 236), (46, 238, 154, 302)]
CAPTION_Y = 327


def hexc(h, a=255):
    h = h.lstrip('#')
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), a)


def mix(a, b, t):
    a, b = hexc(a), hexc(b)
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3)) + (255,)


class Grid:
    def __init__(self):
        self.px = np.zeros((GH, GW, 4), np.uint8)

    def put(self, mask, color):
        self.px[mask] = hexc(color) if isinstance(color, str) else color

    def rect(self, x0, y0, x1, y1, color):
        self.px[max(0, y0):y1, max(0, x0):x1] = hexc(color) if isinstance(color, str) else color

    def cell(self, x, y, color):
        if 0 <= x < GW and 0 <= y < GH:
            self.px[y, x] = hexc(color) if isinstance(color, str) else color


def empty():
    return np.zeros((GH, GW), bool)


def grow(mask, diagonal=False):
    out = mask.copy()
    out[1:, :] |= mask[:-1, :]
    out[:-1, :] |= mask[1:, :]
    out[:, 1:] |= mask[:, :-1]
    out[:, :-1] |= mask[:, 1:]
    if diagonal:
        out[1:, 1:] |= mask[:-1, :-1]
        out[:-1, :-1] |= mask[1:, 1:]
        out[1:, :-1] |= mask[:-1, 1:]
        out[:-1, 1:] |= mask[1:, :-1]
    return out


def shift(mask, dx, dy):
    out = np.zeros_like(mask)
    h, w = mask.shape
    out[max(0, dy):h + min(0, dy), max(0, dx):w + min(0, dx)] = \
        mask[max(0, -dy):h - max(0, dy), max(0, -dx):w - max(0, dx)]
    return out


def ellipse(cx, cy, rx, ry):
    yy, xx = np.mgrid[0:GH, 0:GW]
    return ((xx + 0.5 - cx) / rx) ** 2 + ((yy + 0.5 - cy) / ry) ** 2 <= 1


def shaded(g, mask, color, dark, outline):
    """a solid shape with a 1-cell outline, a darker lower-right edge and a
    small glint top-left: the three things that make a pixel shape read as a
    round object"""
    g.put(grow(mask, True) & ~mask, outline)
    g.put(mask, color)
    rim = mask & ~(shift(mask, -2, -2) & mask)
    g.put(rim & ~shift(mask, 1, 1) | (mask & ~shift(mask, -1, -1)), mix(color, dark, 0.55))
    g.put(mask & ~shift(mask, 2, 2) & shift(mask, -1, -1) & shift(mask, 1, 1), mix(color, '#ffffff', 0.45))


def string(g, x, y, length, color, seed=0):
    for step in range(length):
        g.cell(int(round(x + math.sin((step + seed) * 0.55) * 1.2)), y + step, color)


def balloon(g, cx, cy, rx, ry, color, outline, string_len=10, seed=0):
    m = ellipse(cx, cy, rx, ry)
    shaded(g, m, color, '#000000', outline)
    bottom = int(cy + ry)
    knot = empty()
    knot[bottom:bottom + 2, int(cx) - 1:int(cx) + 2] = True
    knot[bottom + 1, int(cx) - 1] = knot[bottom + 1, int(cx) + 1] = False
    g.put(knot, mix(color, '#000000', 0.3))
    # a little glint, set a cell in from the outline
    g.cell(int(cx - rx * 0.45), int(cy - ry * 0.5), '#ffffff')
    g.cell(int(cx - rx * 0.45), int(cy - ry * 0.5) + 1, mix(color, '#ffffff', 0.6))
    string(g, int(cx), bottom + 2, string_len, outline, seed)


def digits(text, x, y, height, color, outline, g):
    """number balloons: the digits are set in a heavy face at grid size, so they
    come out as chunky pixel shapes that shade like foil"""
    font = ImageFont.truetype(FONT, int(height * 1.35))
    img = Image.new('L', (GW, GH), 0)
    d = ImageDraw.Draw(img)
    box = d.textbbox((0, 0), text, font=font)
    d.text((x - box[0], y - box[1]), text, font=font, fill=255)
    m = np.array(img) > 110
    shaded(g, m, color, '#000000', outline)
    # foil catches the light in streaks
    cols = np.where(m.any(0))[0]
    for c in cols[::7]:
        g.put(m & shift(m, 0, 2) & (np.arange(GW)[None, :] == c + 1) & (np.arange(GH)[:, None] < y + height * 0.45),
              mix(color, '#ffffff', 0.55))
    return m, box[2] - box[0]


HEART = ['.#.#.', '#####', '#####', '.###.', '..#..']
STAR = ['..#..', '.###.', '#####', '.###.', '.#.#.']
SPARK = ['.#.', '###', '.#.']


def sprite(g, art, x, y, color, outline=None):
    m = empty()
    for row, line in enumerate(art):
        for col, ch in enumerate(line):
            if ch == '#' and 0 <= y + row < GH and 0 <= x + col < GW:
                m[y + row, x + col] = True
    if outline:
        g.put(grow(m, False) & ~m, outline)
    g.put(m, color)


def strip_body(g, body, stripe, outline, rim, band):
    x0, y0, x1, y1 = BODY
    g.rect(x0 - 1, y0 - 1, x1 + 1, y1 + 1, outline)
    g.rect(x0, y0, x1, y1, rim)
    g.rect(x0 + 1, y0 + 1, x1 - 1, y1 - 1, body)
    if stripe:
        for yy in range(y0 + 1, y1 - 1):
            for xx in range(x0 + 1, x1 - 1):
                if ((xx + yy) // 4) % 3 == 0:
                    g.cell(xx, yy, stripe)
    # the caption band, a calm panel the words sit on
    g.rect(46, 304, 154, 348, rim)
    g.rect(47, 305, 153, 347, band)
    for wx0, wy0, wx1, wy1 in WINDOWS:
        g.rect(wx0 - 1, wy0 - 1, wx1 + 1, wy1 + 1, rim)


def side_cells():
    """every cell in the two side bands, the only room the scatter may use"""
    x0, y0, x1, y1 = BODY
    cells = []
    for y in range(y0 + 3, y1 - 3):
        for x in list(range(x0 + 2, 44)) + list(range(156, x1 - 2)):
            cells.append((x, y))
    return cells


def scatter(g, palette, count, seed, sizes=((1, 1), (2, 1), (1, 2))):
    rnd = random.Random(seed)
    cells = side_cells()
    for _ in range(count):
        x, y = rnd.choice(cells)
        w, h = rnd.choice(sizes)
        g.rect(x, y, min(x + w, 44 if x < 100 else BODY[2] - 2), y + h, rnd.choice(palette))


def cut_windows(g):
    for wx0, wy0, wx1, wy1 in WINDOWS:
        g.px[wy0:wy1, wx0:wx1] = 0


def cake(g, cx, top, outline):
    # three candles with flames on a two-tier cake, about 46 cells wide
    tiers = [(cx - 22, top + 16, cx + 22, top + 30, '#ffd1dc', '#ff7aa2'),
             (cx - 15, top + 7, cx + 15, top + 17, '#fff4e0', '#ffc74a')]
    for x0, y0, x1, y1, sponge, icing in tiers:
        g.rect(x0 - 1, y0 - 1, x1 + 1, y1 + 1, outline)
        g.rect(x0, y0, x1, y1, sponge)
        g.rect(x0, y0, x1, y0 + 2, icing)
        for x in range(x0, x1):
            drip = [0, 1, 3, 1, 0, 2, 4, 2][x % 8]
            g.rect(x, y0 + 2, x + 1, y0 + 2 + drip, icing)
        for x in range(x0 + 2, x1 - 1, 4):
            g.cell(x, y1 - 3, mix(sponge, '#000000', 0.25))
    g.rect(cx - 26, top + 30, cx + 26, top + 32, outline)
    g.rect(cx - 25, top + 30, cx + 25, top + 31, '#e8e8ef')
    for i, x in enumerate(range(cx - 10, cx + 11, 5)):
        colour = ['#7fc8ff', '#ff7aa2', '#ffd24a', '#a98cff', '#7fe0b0'][i % 5]
        g.rect(x - 1, top - 1, x + 2, top + 7, outline)
        g.rect(x, top, x + 1, top + 7, colour)
        g.cell(x, top + 2, '#ffffff'); g.cell(x, top + 5, '#ffffff')
        g.cell(x, top - 2, '#ff9b2e'); g.cell(x, top - 3, '#ffd24a'); g.cell(x, top - 4, '#fff3b0')


def bunting(g, y, colours, outline):
    x0, x1 = BODY[0] + 2, BODY[2] - 2
    for i, x in enumerate(range(x0, x1 - 5, 7)):
        sag = int(round(2.5 * math.sin(math.pi * (x - x0) / (x1 - x0))))
        top = y + sag
        g.rect(x, top - 1, x + 7, top, outline)
        for row in range(6):
            half = max(0, 3 - row // 2)
            g.rect(x + 3 - half, top + row, x + 4 + half, top + row + 1, colours[i % len(colours)])


def finish(g, name):
    img = Image.fromarray(g.px, 'RGBA').resize((GW * P, GH * P), Image.NEAREST)
    img.save(os.path.join(OUT, f'{name}.png'))
    alpha = np.array(img)[:, :, 3]
    top = int(np.argmax(alpha.any(1)))
    return top


def frame_femke():
    g = Grid()
    strip_body(g, '#f8c9d6', '#f4b7c8', '#7a1d3d', '#fff6f8', '#fde4ec')
    for i, y in enumerate(range(52, 296, 22)):
        sprite(g, HEART, 37, y + (i % 2) * 6, ['#ff5c8a', '#ffffff', '#c86bd6'][i % 3])
        sprite(g, HEART, 158, y + 11 - (i % 2) * 6, ['#ffffff', '#ff5c8a', '#ffb23f'][i % 3])
    sprite(g, SPARK, 38, 318, '#ffffff'); sprite(g, SPARK, 159, 330, '#ffffff')
    balloon(g, 52, 18, 8, 10, '#c89cf0', '#7a1d3d', 12, 1)
    balloon(g, 148, 16, 8, 10, '#8fdcc2', '#7a1d3d', 14, 3)
    m2, w2 = digits('2', 74, 2, 30, '#ff5c8a', '#7a1d3d', g)
    m6, w6 = digits('6', 102, 2, 30, '#ffb23f', '#7a1d3d', g)
    cut_windows(g)
    return finish(g, 'femke-26')


def frame_tom():
    g = Grid()
    strip_body(g, '#1d2b4f', '#22325b', '#0b1226', '#f4d27a', '#16223f')
    scatter(g, ['#f4d27a', '#d8dde6', '#f4d27a', '#3aa6a0'], 150, 60)
    for i, y in enumerate(range(58, 300, 34)):
        sprite(g, STAR, 37 + (i % 2) * 2, y, '#f4d27a')
        sprite(g, STAR, 157 + (i % 2) * 2, y + 17, '#f4d27a')
    balloon(g, 52, 17, 8, 10, '#d8455a', '#0b1226', 13, 2)
    balloon(g, 148, 18, 8, 10, '#3aa6a0', '#0b1226', 12, 5)
    digits('6', 74, 2, 30, '#f4c542', '#0b1226', g)
    digits('0', 102, 2, 30, '#d8dde6', '#0b1226', g)
    cut_windows(g)
    return finish(g, 'tom-60')


def frame_samen():
    g = Grid()
    strip_body(g, '#fff3dc', None, '#5a2a44', '#ffffff', '#ffe7c4')
    scatter(g, ['#ff5c8a', '#ffc33d', '#5ab8ff', '#8a6cff', '#3fc99a'], 260, 2660)
    bunting(g, 29, ['#ff5c8a', '#ffc33d', '#5ab8ff', '#3fc99a', '#8a6cff'], '#5a2a44')
    cake(g, 100, 6, '#5a2a44')
    balloon(g, 50, 15, 8, 10, '#ff5c8a', '#5a2a44', 11, 0)
    balloon(g, 150, 15, 8, 10, '#ffc33d', '#5a2a44', 11, 4)
    sprite(g, SPARK, 70, 6, '#ffc33d'); sprite(g, SPARK, 128, 10, '#ff5c8a')
    cut_windows(g)
    return finish(g, 'samen')


def entry(id_, name, ink, top):
    return {
        'id': id_, 'name': name, 'kind': 'strip', 'src': f'/frames/{id_}.png', 'background': None, 'ink': ink,
        'art': {'left': BODY[0] * P - P, 'top': BODY[1] * P - P, 'width': (BODY[2] - BODY[0] + 2) * P,
                'height': (BODY[3] - BODY[1] + 2) * P, 'source': {'width': GW * P, 'height': GH * P},
                'bleedTop': BODY[1] * P - P - top},
        'windows': [{'x': x0 * P, 'y': y0 * P, 'width': (x1 - x0) * P, 'height': (y1 - y0) * P}
                    for x0, y0, x1, y1 in WINDOWS],
        'caption': CAPTION_Y * P,
        'captionScale': 0.82,
    }


items = [
    entry('samen', 'samen', '#5a2a44', frame_samen()),
    entry('femke-26', 'Femke 26', '#7a1d3d', frame_femke()),
    entry('tom-60', 'Tom 60', '#f4d27a', frame_tom()),
]
with open(os.path.join(OUT, 'manifest.json'), 'w') as f:
    json.dump({'items': items}, f, indent=2)
    f.write('\n')
print('wrote', ', '.join(i['id'] for i in items))
