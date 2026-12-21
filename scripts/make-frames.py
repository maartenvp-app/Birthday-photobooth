"""draws every birthday frame for the booth and writes frames/manifest.json.

    pip install cairocffi
    python3 scripts/make-smooth-frames.py
"""
import json
import math
import os
import random

import cairocffi as cairo

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'public', 'frames')

W, H = 1000, 1800
# the strip body and the photo windows, the same as the pixel frames so every
# frame prints with the same photo layout
# the strip runs from near the top of the canvas so the toppers (balloons,
# glasses, the disco ball) sit on the strip itself; nothing sticks out of it
BODY = (170, 20, 830, 1760)
WINDOWS = [(230, 200, 540, 320), (230, 530, 540, 320), (230, 860, 540, 320), (230, 1190, 540, 320)]
CAPTION_BAND = (230, 1520, 540, 220)
CAPTION_Y = 1635


def rgb(hex_colour, alpha=1.0):
    h = hex_colour.lstrip('#')
    return (int(h[0:2], 16) / 255, int(h[2:4], 16) / 255, int(h[4:6], 16) / 255, alpha)


def rounded(ctx, x, y, w, h, r):
    ctx.new_sub_path()
    ctx.arc(x + w - r, y + r, r, -math.pi / 2, 0)
    ctx.arc(x + w - r, y + h - r, r, 0, math.pi / 2)
    ctx.arc(x + r, y + h - r, r, math.pi / 2, math.pi)
    ctx.arc(x + r, y + r, r, math.pi, 3 * math.pi / 2)
    ctx.close_path()


def new_canvas():
    surface = cairo.ImageSurface(cairo.FORMAT_ARGB32, W, H)
    ctx = cairo.Context(surface)
    ctx.set_antialias(cairo.ANTIALIAS_BEST)
    return surface, ctx


def body(ctx, fill, edge=None, edge_width=0, radius=26):
    x0, y0, x1, y1 = BODY
    rounded(ctx, x0, y0, x1 - x0, y1 - y0, radius)
    if isinstance(fill, cairo.Pattern):
        ctx.set_source(fill)
    else:
        ctx.set_source_rgba(*rgb(fill))
    ctx.fill_preserve()
    if edge:
        ctx.set_source_rgba(*rgb(edge))
        ctx.set_line_width(edge_width)
        ctx.stroke()
    ctx.new_path()


def caption_band(ctx, fill, edge=None):
    # no box behind the names any more: they sit straight on the frame's own
    # paper, which the decorations already keep clear
    return
    x, y, w, h = CAPTION_BAND
    rounded(ctx, x, y, w, h, 18)
    ctx.set_source_rgba(*rgb(fill))
    ctx.fill_preserve()
    if edge:
        ctx.set_source_rgba(*rgb(edge))
        ctx.set_line_width(4)
        ctx.stroke()
    ctx.new_path()


def window_rims(ctx, colour, width=10, radius=6):
    for x, y, w, h in WINDOWS:
        rounded(ctx, x - width, y - width, w + width * 2, h + width * 2, radius + width)
        ctx.set_source_rgba(*rgb(colour))
        ctx.fill()


def cut_windows(ctx):
    ctx.save()
    ctx.set_operator(cairo.OPERATOR_CLEAR)
    for x, y, w, h in WINDOWS:
        ctx.rectangle(x, y, w, h)
    ctx.fill()
    ctx.restore()


def margin_points(seed, count, pad=12):
    """random points in the two side bands and the band above the first window,
    the only paper that is not photo or caption"""
    rnd = random.Random(seed)
    x0, y0, x1, y1 = BODY
    points = []
    while len(points) < count:
        x = rnd.uniform(x0 + pad, x1 - pad)
        y = rnd.uniform(y0 + pad, y1 - pad)
        in_windows = 230 - 22 < x < 770 + 22 and 200 - 22 < y < 1510 + 22
        in_caption = 230 - 10 < x < 770 + 10 and 1520 - 10 < y < 1740 + 10
        if not in_windows and not in_caption:
            points.append((x, y, rnd))
    return points


def heart(ctx, x, y, size):
    ctx.save()
    ctx.translate(x, y)
    ctx.scale(size / 20, size / 20)
    ctx.move_to(0, 6)
    ctx.curve_to(-14, -4, -8, -16, 0, -8)
    ctx.curve_to(8, -16, 14, -4, 0, 6)
    ctx.close_path()
    ctx.restore()


def star(ctx, x, y, outer, inner, points=5, turn=-math.pi / 2):
    for index in range(points * 2):
        radius = outer if index % 2 == 0 else inner
        angle = turn + index * math.pi / points
        px, py = x + math.cos(angle) * radius, y + math.sin(angle) * radius
        if index == 0:
            ctx.move_to(px, py)
        else:
            ctx.line_to(px, py)
    ctx.close_path()


def sparkle(ctx, x, y, size):
    star(ctx, x, y, size, size * 0.22, points=4, turn=0)


def balloon(ctx, x, y, rx, ry, colour, string_to=None, tilt=0.0):
    # the string first, so the balloon sits over its knot
    if string_to:
        ctx.move_to(x, y + ry + max(3.0, rx * 0.2) * 1.2)
        sx, sy = string_to
        ctx.curve_to(x - 18, y + ry + 60, sx + 18, sy - 60, sx, sy)
        ctx.set_source_rgba(1, 1, 1, 0.85)
        ctx.set_line_width(2.4)
        ctx.stroke()
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(tilt)
    # body with a soft radial shine
    ctx.save()
    ctx.scale(rx, ry)
    ctx.arc(0, 0, 1, 0, 2 * math.pi)
    ctx.restore()
    shine = cairo.RadialGradient(-rx * 0.35, -ry * 0.4, rx * 0.1, 0, 0, max(rx, ry) * 1.1)
    r, g, b, _ = rgb(colour)
    shine.add_color_stop_rgba(0, min(1, r + 0.35), min(1, g + 0.35), min(1, b + 0.35), 1)
    shine.add_color_stop_rgba(0.55, r, g, b, 1)
    shine.add_color_stop_rgba(1, r * 0.72, g * 0.72, b * 0.72, 1)
    ctx.set_source(shine)
    ctx.fill()
    # the knot
    knot = max(3.0, rx * 0.2)
    ctx.move_to(-knot, ry + knot * 1.3)
    ctx.line_to(knot, ry + knot * 1.3)
    ctx.line_to(0, ry - knot * 0.2)
    ctx.close_path()
    ctx.set_source_rgba(r * 0.8, g * 0.8, b * 0.8, 1)
    ctx.fill()
    # a glint
    ctx.save()
    ctx.translate(-rx * 0.42, -ry * 0.45)
    ctx.rotate(-0.5)
    ctx.scale(rx * 0.16, ry * 0.28)
    ctx.arc(0, 0, 1, 0, 2 * math.pi)
    ctx.restore()
    ctx.set_source_rgba(1, 1, 1, 0.7)
    ctx.fill()
    ctx.restore()


def glow_stroke(ctx, colour, width):
    """a neon line: wide faint passes under a bright thin core"""
    for pass_width, alpha in [(width * 6, 0.06), (width * 4, 0.1), (width * 2.4, 0.2), (width, 1.0)]:
        ctx.set_source_rgba(*rgb(colour, alpha))
        ctx.set_line_width(pass_width)
        ctx.stroke_preserve()
    ctx.new_path()


def label(ctx, text, y, size, fill, halo=None, halo_width=10, glow=None, font='Poppins', weight=cairo.FONT_WEIGHT_BOLD):
    """the two of them, named on the strip itself: set centred in the band
    above the first photo, with a halo so it reads over confetti"""
    ctx.select_font_face(font, cairo.FONT_SLANT_NORMAL, weight)
    ctx.set_font_size(size)
    x_bearing, y_bearing, width, height, _, _ = ctx.text_extents(text)
    ctx.move_to(500 - width / 2 - x_bearing, y - height / 2 - y_bearing)
    ctx.text_path(text)
    path = ctx.copy_path()
    if glow:
        glow_stroke(ctx, glow, 2.2)
        ctx.append_path(path)
    if halo:
        ctx.set_source_rgba(*rgb(halo))
        ctx.set_line_width(halo_width)
        ctx.set_line_join(cairo.LINE_JOIN_ROUND)
        ctx.stroke()
        ctx.append_path(path)
    if isinstance(fill, cairo.Pattern):
        ctx.set_source(fill)
    else:
        ctx.set_source_rgba(*rgb(fill))
    ctx.fill()


def save(surface, name):
    # trim everything to the strip's own shape: a topper may run up to the
    # edge but never over it
    ctx = cairo.Context(surface)
    ctx.set_operator(cairo.OPERATOR_DEST_IN)
    x0, y0, x1, y1 = BODY
    rounded(ctx, x0 - 4, y0 - 4, x1 - x0 + 8, y1 - y0 + 8, 30)
    ctx.set_source_rgba(0, 0, 0, 1)
    ctx.fill()
    path = os.path.join(OUT, f'{name}.png')
    surface.write_to_png(path)
    # the topmost painted row, for how far the art reaches above the strip
    data = surface.get_data()
    stride = surface.get_stride()
    for row in range(H):
        line = data[row * stride:(row + 1) * stride]
        if any(line[3::4]):
            return row
    return BODY[1]


# ----------------------------------------------------------------- the frames

def frame_confetti():
    surface, ctx = new_canvas()
    body(ctx, '#ffffff', '#2a1424', 6)
    palette = ['#ff4f8b', '#ffc23d', '#3db8ff', '#8a6cff', '#2fcf96', '#ff7a3d']
    for index, (x, y, rnd) in enumerate(margin_points(26, 230)):
        ctx.save()
        ctx.translate(x, y)
        ctx.rotate(rnd.uniform(0, math.pi))
        ctx.set_source_rgba(*rgb(palette[index % len(palette)]))
        kind = index % 4
        if kind == 0:
            ctx.arc(0, 0, rnd.uniform(5, 9), 0, 2 * math.pi)
            ctx.fill()
        elif kind == 1:
            rounded(ctx, -9, -4, 18, 8, 3)
            ctx.fill()
        elif kind == 2:
            ctx.move_to(-12, 0)
            ctx.curve_to(-6, -10, 0, 10, 6, 0)
            ctx.curve_to(9, -5, 12, -3, 14, 0)
            ctx.set_line_width(4)
            ctx.set_line_cap(cairo.LINE_CAP_ROUND)
            ctx.stroke()
        else:
            star(ctx, 0, 0, 9, 4)
            ctx.fill()
        ctx.restore()
    label(ctx, 'Femke 26 & Tom 60', 112, 56, '#2a1424', halo='#ffffff', halo_width=14)
    window_rims(ctx, '#2a1424', 4, 4)
    caption_band(ctx, '#fff6dc', '#2a1424')
    cut_windows(ctx)
    return save(surface, 'confetti'), '#2a1424'


def frame_balloons():
    surface, ctx = new_canvas()
    sky = cairo.LinearGradient(0, BODY[1], 0, BODY[3])
    sky.add_color_stop_rgba(0, *rgb('#8fd3ff'))
    sky.add_color_stop_rgba(1, *rgb('#d9f0ff'))
    body(ctx, sky, '#ffffff', 8)
    # soft clouds in the margins
    rnd = random.Random(9)
    for x, y in [(198, 420), (802, 700), (196, 1050), (804, 1380), (200, 1640), (800, 1600)]:
        for bump in range(4):
            ctx.arc(x + rnd.uniform(-18, 18), y + rnd.uniform(-8, 8), rnd.uniform(14, 22), 0, 2 * math.pi)
            ctx.set_source_rgba(1, 1, 1, 0.9)
            ctx.fill()
    # a bunch of balloons riding over the top edge
    bunch = [
        (300, 112, 40, 50, '#ff4f8b', -0.18),
        (392, 92, 42, 52, '#ffc23d', -0.06),
        (500, 100, 46, 56, '#8a6cff', 0.0),
        (608, 90, 42, 52, '#2fcf96', 0.08),
        (700, 114, 40, 50, '#ff7a3d', 0.18),
    ]
    for x, y, rx, ry, colour, tilt in bunch:
        balloon(ctx, x, y, rx, ry, colour, string_to=(500, 196), tilt=tilt)
    ctx.arc(500, 192, 7, 0, 2 * math.pi)
    ctx.set_source_rgba(*rgb('#ff4f8b'))
    ctx.fill()
    window_rims(ctx, '#ffffff', 8, 6)
    caption_band(ctx, '#ffffff')
    cut_windows(ctx)
    return save(surface, 'ballonnen'), '#1f3a6b'


def frame_gold():
    surface, ctx = new_canvas()
    body(ctx, '#121014', None)
    x0, y0, x1, y1 = BODY
    # a double gold rule just inside the edge
    gold = cairo.LinearGradient(x0, y0, x1, y1)
    for stop, colour in [(0, '#b8892c'), (0.3, '#f6d982'), (0.55, '#c99a3a'), (0.8, '#fbe7a5'), (1, '#a9781f')]:
        gold.add_color_stop_rgba(stop, *rgb(colour))
    for inset, width in [(14, 4), (26, 1.6)]:
        rounded(ctx, x0 + inset, y0 + inset, x1 - x0 - inset * 2, y1 - y0 - inset * 2, 20)
        ctx.set_source(gold)
        ctx.set_line_width(width)
        ctx.stroke()
    for index, (x, y, rnd) in enumerate(margin_points(60, 90, pad=40)):
        if index % 3 == 0:
            sparkle(ctx, x, y, rnd.uniform(7, 13))
        else:
            ctx.arc(x, y, rnd.uniform(1.6, 3.4), 0, 2 * math.pi)
        ctx.set_source(gold)
        ctx.fill()
    label(ctx, '26 · 60', 112, 84, gold, halo='#121014', halo_width=16, font='DejaVu Serif')
    for x, y, w, h in WINDOWS:
        ctx.rectangle(x - 6, y - 6, w + 12, h + 12)
        ctx.set_source(gold)
        ctx.set_line_width(3)
        ctx.stroke()
    caption_band(ctx, '#1b181d', None)
    cut_windows(ctx)
    return save(surface, 'goud'), '#f3d27a'


def frame_neon():
    surface, ctx = new_canvas()
    night = cairo.LinearGradient(0, BODY[1], 0, BODY[3])
    night.add_color_stop_rgba(0, *rgb('#1a0b33'))
    night.add_color_stop_rgba(1, *rgb('#2c0f45'))
    body(ctx, night)
    for x, y, w, h in WINDOWS:
        rounded(ctx, x - 12, y - 12, w + 24, h + 24, 16)
        glow_stroke(ctx, '#ff4fd8' if (y // 330) % 2 == 0 else '#3ff0ff', 3.5)
    x, y, w, h = CAPTION_BAND
    rounded(ctx, x, y, w, h, 18)
    glow_stroke(ctx, '#3ff0ff', 3)
    for index, (px, py, rnd) in enumerate(margin_points(2000, 40, pad=30)):
        star(ctx, px, py, rnd.uniform(8, 13), rnd.uniform(3.5, 5))
        glow_stroke(ctx, ['#ff4fd8', '#3ff0ff', '#fff36a'][index % 3], 1.8)
    label(ctx, '26 & 60', 112, 80, '#ffffff', glow='#ff4fd8')
    cut_windows(ctx)
    return save(surface, 'neon'), '#ff8be6'


def frame_retro():
    surface, ctx = new_canvas()
    body(ctx, '#fff1d6', '#5b3416', 6)
    x0, y0, x1, y1 = BODY
    stripes = ['#e2502a', '#f08a24', '#f5b72e', '#7a4a1f']
    # 70s stripes down each side, swinging round the corners at the top
    for side in (-1, 1):
        for index, colour in enumerate(stripes):
            offset = 22 + index * 12
            x = x0 + offset if side < 0 else x1 - offset
            ctx.move_to(x, y1 - 40)
            ctx.line_to(x, y0 + 90)
            ctx.curve_to(x, y0 + 40, 500 + side * 120, y0 + offset + 10, 500, y0 + offset + 10)
            ctx.set_source_rgba(*rgb(colour))
            ctx.set_line_width(9)
            ctx.set_line_cap(cairo.LINE_CAP_ROUND)
            ctx.stroke()
    label(ctx, '26 & 60', 126, 72, '#e2502a', halo='#fff1d6', halo_width=8)
    window_rims(ctx, '#5b3416', 5, 8)
    caption_band(ctx, '#ffe2b0', '#5b3416')
    cut_windows(ctx)
    return save(surface, 'retro'), '#5b3416'


def frame_hearts():
    surface, ctx = new_canvas()
    blush = cairo.LinearGradient(BODY[0], BODY[1], BODY[2], BODY[3])
    blush.add_color_stop_rgba(0, *rgb('#ffd1e1'))
    blush.add_color_stop_rgba(1, *rgb('#ff9fc0'))
    body(ctx, blush, '#ffffff', 8)
    colours = ['#ffffff', '#e8336f', '#ff6f9c', '#ffffff', '#b81e57']
    for index, (x, y, rnd) in enumerate(margin_points(1404, 70, pad=22)):
        ctx.save()
        ctx.translate(x, y)
        ctx.rotate(rnd.uniform(-0.4, 0.4))
        heart(ctx, 0, 0, rnd.uniform(14, 26))
        ctx.set_source_rgba(*rgb(colours[index % len(colours)]))
        ctx.fill()
        ctx.restore()
    label(ctx, 'Femke & Tom', 112, 62, '#b81e57', halo='#ffffff', halo_width=14)
    window_rims(ctx, '#ffffff', 9, 8)
    caption_band(ctx, '#fff4f8')
    cut_windows(ctx)
    return save(surface, 'hartjes'), '#b81e57'


def flute(ctx, x, y, tilt, fill):
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(tilt)
    # bowl
    ctx.move_to(-22, -70)
    ctx.line_to(22, -70)
    ctx.curve_to(22, -10, 12, 8, 0, 10)
    ctx.curve_to(-12, 8, -22, -10, -22, -70)
    ctx.close_path()
    ctx.set_source_rgba(1, 1, 1, 0.55)
    ctx.fill_preserve()
    ctx.set_source_rgba(*rgb('#b8892c'))
    ctx.set_line_width(3)
    ctx.stroke()
    # the wine in it
    ctx.move_to(-19, -48)
    ctx.line_to(19, -48)
    ctx.curve_to(19, -8, 10, 6, 0, 7)
    ctx.curve_to(-10, 6, -19, -8, -19, -48)
    ctx.close_path()
    ctx.set_source_rgba(*rgb(fill))
    ctx.fill()
    # stem and foot
    ctx.move_to(0, 10)
    ctx.line_to(0, 56)
    ctx.set_line_width(4)
    ctx.set_source_rgba(*rgb('#b8892c'))
    ctx.stroke()
    ctx.save()
    ctx.translate(0, 58)
    ctx.scale(20, 5)
    ctx.arc(0, 0, 1, 0, 2 * math.pi)
    ctx.restore()
    ctx.fill()
    ctx.restore()


def frame_champagne():
    surface, ctx = new_canvas()
    warm = cairo.LinearGradient(0, BODY[1], 0, BODY[3])
    warm.add_color_stop_rgba(0, *rgb('#fff4d6'))
    warm.add_color_stop_rgba(1, *rgb('#f6dc9a'))
    body(ctx, warm, '#b8892c', 6)
    for x, y, rnd in margin_points(77, 140, pad=18):
        ctx.arc(x, y, rnd.uniform(3, 10), 0, 2 * math.pi)
        ctx.set_source_rgba(1, 1, 1, 0.85)
        ctx.fill_preserve()
        ctx.set_source_rgba(*rgb('#d4a948', 0.8))
        ctx.set_line_width(1.6)
        ctx.stroke()
    ctx.save()
    ctx.translate(500, 122)
    ctx.scale(1.15, 1.15)
    flute(ctx, -38, 0, -0.28, '#f6c94a')
    flute(ctx, 38, 0, 0.28, '#f6c94a')
    ctx.restore()
    for dx, dy, r in [(0, -2, 6), (-14, -20, 4), (16, -24, 5), (2, -40, 3)]:
        ctx.arc(500 + dx * 1.3, 44 + dy * 1.1, r * 1.2, 0, 2 * math.pi)
        ctx.set_source_rgba(*rgb('#f6c94a'))
        ctx.fill()
    window_rims(ctx, '#ffffff', 8, 6)
    caption_band(ctx, '#fffaf0', '#d4a948')
    cut_windows(ctx)
    return save(surface, 'champagne'), '#7a5a1a'


def frame_disco():
    surface, ctx = new_canvas()
    body(ctx, '#160c22')
    rnd = random.Random(70)
    for x, y, rnd2 in margin_points(71, 120, pad=14):
        ctx.arc(x, y, rnd2.uniform(3, 9), 0, 2 * math.pi)
        ctx.set_source_rgba(*rgb(rnd2.choice(['#ff6fd8', '#6ff0ff', '#fff36a', '#9d7bff', '#ffffff']), 0.8))
        ctx.fill()
    # the ball, hanging over the top edge
    cx, cy, r = 500, 104, 88
    ctx.move_to(cx, 0)
    ctx.line_to(cx, cy - r)
    ctx.set_source_rgba(0.85, 0.85, 0.9, 1)
    ctx.set_line_width(3)
    ctx.stroke()
    tile = 13
    # the mirror tiles are clipped to a round ball with a soft shade, so it
    # reads as a sphere and not as a grid of squares
    ctx.save()
    ctx.arc(cx, cy, r, 0, 2 * math.pi)
    ctx.clip()
    ctx.arc(cx, cy, r, 0, 2 * math.pi)
    ctx.set_source_rgba(0.35, 0.35, 0.42, 1)
    ctx.fill()
    for ty in range(-r, r, tile):
        for tx in range(-r, r, tile):
            light = 0.45 + 0.5 * max(0, -(tx + ty) / (2 * r)) + rnd.uniform(-0.15, 0.15)
            ctx.rectangle(cx + tx + 1, cy + ty + 1, tile - 2, tile - 2)
            ctx.set_source_rgba(light, light, min(1, light + 0.08), 1)
            ctx.fill()
    shade = cairo.RadialGradient(cx - r * 0.35, cy - r * 0.35, r * 0.1, cx, cy, r)
    shade.add_color_stop_rgba(0, 1, 1, 1, 0.25)
    shade.add_color_stop_rgba(0.7, 0, 0, 0, 0)
    shade.add_color_stop_rgba(1, 0, 0, 0, 0.45)
    ctx.arc(cx, cy, r, 0, 2 * math.pi)
    ctx.set_source(shade)
    ctx.fill()
    ctx.restore()
    for sx, sy, size in [(cx - 40, cy - 40, 16), (cx + 50, cy - 10, 10)]:
        sparkle(ctx, sx, sy, size)
        ctx.set_source_rgba(1, 1, 1, 1)
        ctx.fill()
    window_rims(ctx, '#c9c9d6', 4, 6)
    caption_band(ctx, '#21142f', '#c9c9d6')
    cut_windows(ctx)
    return save(surface, 'discobal'), '#e8e4f4'


def burst(ctx, x, y, radius, colour, rays=14):
    for ray in range(rays):
        angle = ray * 2 * math.pi / rays
        inner, outer = radius * 0.25, radius
        ctx.move_to(x + math.cos(angle) * inner, y + math.sin(angle) * inner)
        ctx.line_to(x + math.cos(angle) * outer, y + math.sin(angle) * outer)
        ctx.set_source_rgba(*rgb(colour))
        ctx.set_line_width(max(2, radius / 14))
        ctx.set_line_cap(cairo.LINE_CAP_ROUND)
        ctx.stroke()
        ctx.arc(x + math.cos(angle) * (outer + radius * 0.12), y + math.sin(angle) * (outer + radius * 0.12), max(2, radius / 12), 0, 2 * math.pi)
        ctx.fill()


def frame_fireworks():
    surface, ctx = new_canvas()
    sky = cairo.LinearGradient(0, BODY[1], 0, BODY[3])
    sky.add_color_stop_rgba(0, *rgb('#0b1638'))
    sky.add_color_stop_rgba(1, *rgb('#1d2f6b'))
    body(ctx, sky)
    colours = ['#ffd86b', '#ff5c8a', '#6ff0ff', '#b38cff', '#7dff9c']
    for index, (x, y) in enumerate([(320, 150), (500, 105), (680, 150), (200, 380), (800, 640), (198, 900),
                                     (802, 1150), (200, 1420), (800, 1700), (200, 1700)]):
        burst(ctx, x, y, 44 if y < 200 else 22, colours[index % len(colours)])
    for x, y, rnd in margin_points(12, 60, pad=12):
        ctx.arc(x, y, rnd.uniform(1, 2.4), 0, 2 * math.pi)
        ctx.set_source_rgba(1, 1, 1, 0.9)
        ctx.fill()
    window_rims(ctx, '#ffd86b', 3, 4)
    caption_band(ctx, '#101d45', '#ffd86b')
    cut_windows(ctx)
    return save(surface, 'vuurwerk'), '#ffd86b'


def party_hat(ctx, x, y, size, tilt, colour, stripe):
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(tilt)
    ctx.move_to(0, -size)
    ctx.line_to(size * 0.5, size * 0.35)
    ctx.line_to(-size * 0.5, size * 0.35)
    ctx.close_path()
    ctx.set_source_rgba(*rgb(colour))
    ctx.fill_preserve()
    ctx.save()
    ctx.clip()
    for k in range(-3, 4):
        ctx.move_to(-size, k * size * 0.32)
        ctx.line_to(size, k * size * 0.32 - size * 0.4)
        ctx.set_source_rgba(*rgb(stripe))
        ctx.set_line_width(size * 0.11)
        ctx.stroke()
    ctx.restore()
    ctx.new_path()
    ctx.arc(0, -size, size * 0.14, 0, 2 * math.pi)
    ctx.set_source_rgba(*rgb(stripe))
    ctx.fill()
    ctx.restore()


def frame_hats():
    surface, ctx = new_canvas()
    body(ctx, '#ffe15c', '#7a2a5a', 6)
    combos = [('#ff4f8b', '#ffffff'), ('#3db8ff', '#ffe15c'), ('#8a6cff', '#ffffff'), ('#2fcf96', '#ff4f8b')]
    spots = [(198, 380, -0.2), (802, 560, 0.25), (200, 820, 0.15), (800, 1060, -0.2), (198, 1300, -0.1), (802, 1450, 0.2), (200, 1690, 0.1), (800, 1690, -0.15)]
    for index, (x, y, tilt) in enumerate(spots):
        party_hat(ctx, x, y, 22, tilt, *combos[index % len(combos)])
    party_hat(ctx, 430, 118, 56, -0.35, '#ff4f8b', '#ffffff')
    party_hat(ctx, 570, 118, 56, 0.35, '#3db8ff', '#ffe15c')
    # curly streamers between them
    for side in (-1, 1):
        ctx.move_to(500, 150)
        for step in range(1, 30):
            t = step / 29
            ctx.line_to(500 + side * t * 220, 150 + math.sin(t * 14) * 14)
        ctx.set_source_rgba(*rgb('#7a2a5a'))
        ctx.set_line_width(4)
        ctx.stroke()
    window_rims(ctx, '#7a2a5a', 5, 6)
    caption_band(ctx, '#fff6c8', '#7a2a5a')
    cut_windows(ctx)
    return save(surface, 'feesthoedjes'), '#7a2a5a'


def frame_garlands():
    surface, ctx = new_canvas()
    body(ctx, '#fffdf8', '#2a1424', 5)
    colours = ['#ff4f8b', '#ffc23d', '#3db8ff', '#2fcf96', '#8a6cff']
    x0, x1 = BODY[0] + 8, BODY[2] - 8
    for row, (y, sag, colour) in enumerate([(150, 40, '#ff4f8b'), (166, 30, '#3db8ff')]):
        ctx.move_to(x0, y - 10)
        ctx.curve_to(x0 + 160, y + sag, x1 - 160, y + sag, x1, y - 10)
        ctx.set_source_rgba(*rgb(colour))
        ctx.set_line_width(8)
        ctx.stroke()
    # flags on the top line
    for index in range(11):
        t = (index + 0.5) / 11
        x = x0 + (x1 - x0) * t
        y = 140 + 4 * 40 * t * (1 - t) * 0.75
        ctx.move_to(x - 20, y)
        ctx.line_to(x + 20, y)
        ctx.line_to(x, y + 36)
        ctx.close_path()
        ctx.set_source_rgba(*rgb(colours[index % len(colours)]))
        ctx.fill()
    # paper chains down the sides
    for side_x in (198, 802):
        for index, y in enumerate(range(240, 1740, 34)):
            ctx.save()
            ctx.translate(side_x, y)
            ctx.scale(10, 18) if index % 2 == 0 else ctx.scale(6, 18)
            ctx.arc(0, 0, 1, 0, 2 * math.pi)
            ctx.restore()
            ctx.set_source_rgba(*rgb(colours[index % len(colours)]))
            ctx.set_line_width(4)
            ctx.stroke()
    label(ctx, 'Femke 26 & Tom 60', 76, 50, '#2a1424', halo='#fffdf8', halo_width=10)
    window_rims(ctx, '#2a1424', 3, 4)
    caption_band(ctx, '#fff1f6', '#2a1424')
    cut_windows(ctx)
    return save(surface, 'slingers'), '#2a1424'


def flower(ctx, x, y, size, petal, middle, petals=5, turn=0.0):
    for k in range(petals):
        angle = turn + k * 2 * math.pi / petals
        ctx.save()
        ctx.translate(x + math.cos(angle) * size * 0.55, y + math.sin(angle) * size * 0.55)
        ctx.rotate(angle)
        ctx.scale(size * 0.55, size * 0.36)
        ctx.arc(0, 0, 1, 0, 2 * math.pi)
        ctx.restore()
        ctx.set_source_rgba(*rgb(petal))
        ctx.fill()
    ctx.arc(x, y, size * 0.3, 0, 2 * math.pi)
    ctx.set_source_rgba(*rgb(middle))
    ctx.fill()


def leaf(ctx, x, y, size, angle, colour):
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(angle)
    ctx.move_to(0, 0)
    ctx.curve_to(size * 0.4, -size * 0.35, size * 0.8, -size * 0.2, size, 0)
    ctx.curve_to(size * 0.8, size * 0.2, size * 0.4, size * 0.35, 0, 0)
    ctx.set_source_rgba(*rgb(colour))
    ctx.fill()
    ctx.restore()


def frame_flowers():
    surface, ctx = new_canvas()
    body(ctx, '#fdeef2', '#e8a6bb', 4)
    rnd = random.Random(15)
    clusters = [(230, 150, 1.9), (500, 120, 1.3), (770, 150, 1.9), (198, 430, 0.8), (802, 600, 0.8), (198, 760, 0.8), (802, 920, 0.8), (198, 1090, 0.8), (802, 1260, 0.8), (198, 1420, 0.8), (230, 1720, 1.7), (770, 1720, 1.7)]
    for x, y, scale in clusters:
        for k in range(5):
            leaf(ctx, x, y, 46 * scale, rnd.uniform(0, 2 * math.pi), '#8fbf8a')
        for k in range(3):
            flower(ctx, x + rnd.uniform(-30, 30) * scale, y + rnd.uniform(-26, 26) * scale, rnd.uniform(18, 28) * scale,
                   rnd.choice(['#ffffff', '#f7a8c0', '#f48aa8', '#ffd6e2']), '#f6c94a', turn=rnd.uniform(0, 1))
    window_rims(ctx, '#ffffff', 9, 8)
    caption_band(ctx, '#ffffff')
    cut_windows(ctx)
    return save(surface, 'bloemen'), '#8a3a5a'


def frame_polaroid():
    surface, ctx = new_canvas()
    x0, y0, x1, y1 = BODY
    # a soft shadow under clean white card
    for k in range(10):
        rounded(ctx, x0 - k + 4, y0 - k + 8, x1 - x0 + k * 2, y1 - y0 + k * 2, 14 + k)
        ctx.set_source_rgba(0, 0, 0, 0.012)
        ctx.fill()
    body(ctx, '#ffffff', '#e6e1e4', 2, radius=12)
    label(ctx, 'Femke 26 & Tom 60', 112, 52, '#2b2b2b', font='DejaVu Serif', weight=cairo.FONT_WEIGHT_NORMAL)
    for x, y, w, h in WINDOWS:
        ctx.rectangle(x - 1.5, y - 1.5, w + 3, h + 3)
        ctx.set_source_rgba(*rgb('#d8d2d6'))
        ctx.set_line_width(1.5)
        ctx.stroke()
    cut_windows(ctx)
    return save(surface, 'polaroid'), '#2b2b2b'


def frame_sixties():
    surface, ctx = new_canvas()
    body(ctx, '#2bb3a3', '#1b5c55', 6)
    rnd = random.Random(1966)
    big = [(205, 190, 54), (795, 300, 46), (200, 640, 36), (800, 900, 40), (200, 1150, 34), (800, 1420, 38), (205, 1700, 52), (795, 1720, 46)]
    colours = [('#ff7a3d', '#ffe15c'), ('#ff4f8b', '#ffffff'), ('#ffe15c', '#ff7a3d'), ('#ffffff', '#ff4f8b'), ('#c8ff5c', '#ff7a3d')]
    for index, (x, y, size) in enumerate(big):
        petal, middle = colours[index % len(colours)]
        flower(ctx, x, y, size, petal, middle, petals=6 + index % 2, turn=rnd.uniform(0, 1))
    label(ctx, 'Femke & Tom', 112, 60, '#ffffff', halo='#1b5c55', halo_width=10)
    window_rims(ctx, '#ffffff', 8, 14)
    caption_band(ctx, '#ffe9b8', '#1b5c55')
    cut_windows(ctx)
    return save(surface, 'sixties'), '#1b5c55'


def frame_y2k():
    surface, ctx = new_canvas()
    chrome = cairo.LinearGradient(BODY[0], BODY[1], BODY[2], BODY[3])
    for stop, colour in [(0, '#ff9fe0'), (0.3, '#c9a2ff'), (0.55, '#9fd8ff'), (0.8, '#ffb8f0'), (1, '#b98cff')]:
        chrome.add_color_stop_rgba(stop, *rgb(colour))
    body(ctx, chrome, '#ffffff', 8, radius=40)
    for index, (x, y, rnd) in enumerate(margin_points(2000, 46, pad=26)):
        if index % 3 == 0:
            ctx.arc(x, y, rnd.uniform(8, 14), 0, 2 * math.pi)
            ctx.set_source_rgba(1, 1, 1, 0.35)
            ctx.fill_preserve()
            ctx.set_source_rgba(1, 1, 1, 0.9)
            ctx.set_line_width(2)
            ctx.stroke()
        else:
            sparkle(ctx, x, y, rnd.uniform(9, 16))
            ctx.set_source_rgba(1, 1, 1, 0.95)
            ctx.fill()
    label(ctx, 'FEMKE 26 ♥ TOM 60', 112, 50, '#ffffff', halo='#b98cff', halo_width=12, font='DejaVu Sans')
    for x, y, w, h in WINDOWS:
        rounded(ctx, x - 9, y - 9, w + 18, h + 18, 22)
        ctx.set_source_rgba(1, 1, 1, 1)
        ctx.fill()
    caption_band(ctx, '#ffffff')
    ctx.save()
    ctx.set_operator(cairo.OPERATOR_CLEAR)
    for x, y, w, h in WINDOWS:
        rounded(ctx, x, y, w, h, 16)
    ctx.fill()
    ctx.restore()
    return save(surface, 'y2k'), '#7a2bbf'


def frame_film():
    surface, ctx = new_canvas()
    body(ctx, '#111111', None, radius=6)
    x0, y0, x1, y1 = BODY
    for side_x in (x0 + 20, x1 - 44):
        for y in range(y0 + 18, y1 - 30, 46):
            rounded(ctx, side_x, y, 24, 28, 5)
            ctx.set_source_rgba(*rgb('#f4efe6'))
            ctx.fill()
    ctx.select_font_face('DejaVu Sans Mono', cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_BOLD)
    ctx.set_font_size(18)
    ctx.set_source_rgba(*rgb('#f2b134'))
    for index, (x, y, w, h) in enumerate(WINDOWS):
        ctx.move_to(x + 4, y + h + 20)
        ctx.show_text(f'{index + 1}A  ▸  02-01-2027')
    label(ctx, 'FEMKE 26  ·  TOM 60', 112, 46, '#f4efe6', font='DejaVu Sans Mono')
    caption_band(ctx, '#1c1c1c', None)
    cut_windows(ctx)
    return save(surface, 'filmstrip'), '#f4efe6'


def frame_big_cake():
    surface, ctx = new_canvas()
    body(ctx, '#d9f5ea', '#2f7a63', 5)
    for x, y, rnd in margin_points(20, 70, pad=16):
        if y > 1500:
            continue
        ctx.arc(x, y, rnd.uniform(3, 6), 0, 2 * math.pi)
        ctx.set_source_rgba(*rgb(rnd.choice(['#ff4f8b', '#ffc23d', '#3db8ff', '#8a6cff'])))
        ctx.fill()
    label(ctx, 'Femke 26 & Tom 60', 112, 56, '#7a1d3d', halo='#ffffff', halo_width=12)
    window_rims(ctx, '#ffffff', 7, 6)
    # the cake is the caption band: the words go on its bottom tier
    plate_y = 1752
    tiers = [(196, 1600, 608, 146, '#ff9fc0', '#fff4f8'), (300, 1536, 400, 70, '#fff1d6', '#ff9fc0')]
    for x, y, w, h, sponge, icing in tiers:
        rounded(ctx, x, y, w, h, 14)
        ctx.set_source_rgba(*rgb(sponge))
        ctx.fill()
        # icing with drips
        ctx.move_to(x, y + 14)
        ctx.arc(x + 14, y + 14, 14, math.pi, 1.5 * math.pi)
        ctx.line_to(x + w - 14, y)
        ctx.arc(x + w - 14, y + 14, 14, 1.5 * math.pi, 2 * math.pi)
        drips = 9
        for k in range(drips, -1, -1):
            dx = x + w * k / drips
            ctx.line_to(dx, y + 18 + (22 if k % 2 else 6))
        ctx.close_path()
        ctx.set_source_rgba(*rgb(icing))
        ctx.fill()
    rounded(ctx, 180, plate_y - 10, 640, 14, 7)
    ctx.set_source_rgba(*rgb('#ffffff'))
    ctx.fill()
    for index, x in enumerate(range(380, 640, 52)):
        rounded(ctx, x - 5, 1506, 10, 32, 3)
        ctx.set_source_rgba(*rgb(['#3db8ff', '#ffc23d', '#8a6cff', '#2fcf96', '#ff4f8b'][index % 5]))
        ctx.fill()
        ctx.move_to(x, 1488)
        ctx.curve_to(x - 8, 1498, x - 4, 1506, x, 1506)
        ctx.curve_to(x + 4, 1506, x + 8, 1498, x, 1488)
        ctx.set_source_rgba(*rgb('#ffb02e'))
        ctx.fill()
    cut_windows(ctx)
    return save(surface, 'taart'), '#7a1d3d'


def number_balloon(ctx, text, x, y, size, colours):
    """a foil number balloon: the digits set heavy, filled with a metallic
    gradient, with a white rim and a shine"""
    ctx.select_font_face('Poppins', cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_BOLD)
    ctx.set_font_size(size)
    x_bearing, _, text_width, _, _, _ = ctx.text_extents(text)
    ctx.move_to(x - text_width / 2 - x_bearing, y)
    ctx.text_path(text)
    path = ctx.copy_path()
    ctx.set_source_rgba(1, 1, 1, 1)
    ctx.set_line_width(14)
    ctx.set_line_join(cairo.LINE_JOIN_ROUND)
    ctx.stroke()
    ctx.append_path(path)
    foil = cairo.LinearGradient(x - text_width / 2, y - size * 0.8, x + text_width / 2, y)
    for stop, colour in zip([0, 0.35, 0.6, 1], colours):
        foil.add_color_stop_rgba(stop, *rgb(colour))
    ctx.set_source(foil)
    ctx.fill()
    # streaks of light across the foil
    ctx.save()
    ctx.append_path(path)
    ctx.clip()
    for k in range(3):
        sx = x - text_width / 2 + text_width * (0.15 + k * 0.33)
        ctx.move_to(sx, y - size)
        ctx.line_to(sx - 40, y + 10)
        ctx.set_source_rgba(1, 1, 1, 0.35)
        ctx.set_line_width(10)
        ctx.stroke()
    ctx.restore()


def frame_femke():
    surface, ctx = new_canvas()
    blush = cairo.LinearGradient(0, BODY[1], 0, BODY[3])
    blush.add_color_stop_rgba(0, *rgb('#ffe1ea'))
    blush.add_color_stop_rgba(1, *rgb('#ffc2d4'))
    body(ctx, blush, '#ffffff', 8)
    for index, (x, y, rnd) in enumerate(margin_points(2600, 60, pad=22)):
        heart(ctx, x, y, rnd.uniform(12, 20))
        ctx.set_source_rgba(*rgb(['#ffffff', '#ff5c8a', '#ffb23f'][index % 3]))
        ctx.fill()
    balloon(ctx, 262, 96, 40, 50, '#c89cf0', string_to=(300, 196), tilt=-0.2)
    balloon(ctx, 738, 96, 40, 50, '#8fdcc2', string_to=(700, 196), tilt=0.2)
    number_balloon(ctx, '26', 500, 192, 190, ['#ffb0cb', '#ff4f8b', '#ff8fb4', '#d92e6b'])
    window_rims(ctx, '#ffffff', 9, 8)
    caption_band(ctx, '#fff4f8')
    cut_windows(ctx)
    return save(surface, 'femke-26'), '#b81e57'


def frame_tom():
    surface, ctx = new_canvas()
    navy = cairo.LinearGradient(0, BODY[1], 0, BODY[3])
    navy.add_color_stop_rgba(0, *rgb('#1d2b4f'))
    navy.add_color_stop_rgba(1, *rgb('#2a3c6b'))
    body(ctx, navy, '#f4d27a', 5)
    for index, (x, y, rnd) in enumerate(margin_points(60, 70, pad=22)):
        if index % 2:
            star(ctx, x, y, rnd.uniform(8, 13), rnd.uniform(3.5, 5.5))
        else:
            ctx.arc(x, y, rnd.uniform(2, 4), 0, 2 * math.pi)
        ctx.set_source_rgba(*rgb('#f4d27a'))
        ctx.fill()
    balloon(ctx, 262, 96, 40, 50, '#d8455a', string_to=(300, 196), tilt=-0.2)
    balloon(ctx, 738, 96, 40, 50, '#3aa6a0', string_to=(700, 196), tilt=0.2)
    number_balloon(ctx, '60', 500, 192, 190, ['#fff1b8', '#f4c542', '#ffe58a', '#b8892c'])
    window_rims(ctx, '#f4d27a', 4, 4)
    caption_band(ctx, '#16223f', '#f4d27a')
    cut_windows(ctx)
    return save(surface, 'tom-60'), '#f4d27a'


# ------------------------------------------------------------ birthday icons
# small pictures for the side bands, each drawn in a box about `size` tall
# around (x, y)

def icon_gift(ctx, x, y, size, box, ribbon):
    w = size * 0.9
    rounded(ctx, x - w / 2, y - size * 0.15, w, size * 0.6, 3)
    ctx.set_source_rgba(*rgb(box))
    ctx.fill()
    rounded(ctx, x - w * 0.56, y - size * 0.32, w * 1.12, size * 0.2, 3)
    ctx.fill()
    ctx.set_source_rgba(*rgb(ribbon))
    ctx.rectangle(x - size * 0.07, y - size * 0.32, size * 0.14, size * 0.77)
    ctx.fill()
    for side in (-1, 1):
        ctx.save()
        ctx.translate(x + side * size * 0.16, y - size * 0.4)
        ctx.rotate(side * 0.5)
        ctx.scale(size * 0.18, size * 0.11)
        ctx.arc(0, 0, 1, 0, 2 * math.pi)
        ctx.restore()
        ctx.set_line_width(size * 0.07)
        ctx.stroke()


def icon_cake(ctx, x, y, size, sponge, icing, flame='#ffb02e', edge='#00000000'):
    w = size * 0.9
    candles = ['#3db8ff', '#ff4f8b', '#ffc23d']
    # plate
    rounded(ctx, x - w * 0.6, y + size * 0.38, w * 1.2, size * 0.07, size * 0.035)
    ctx.set_source_rgba(*rgb(edge if edge != '#00000000' else '#d9d2d8'))
    ctx.fill()
    # sponge with a jam stripe
    rounded(ctx, x - w / 2, y - size * 0.08, w, size * 0.46, size * 0.06)
    ctx.set_source_rgba(*rgb(sponge))
    ctx.fill_preserve()
    if edge != '#00000000':
        ctx.set_source_rgba(*rgb(edge))
        ctx.set_line_width(max(1.5, size * 0.025))
        ctx.stroke()
    ctx.new_path()
    ctx.rectangle(x - w / 2, y + size * 0.17, w, size * 0.06)
    r, g, b, _ = rgb(sponge)
    ctx.set_source_rgba(r * 0.8, g * 0.6, b * 0.7, 1)
    ctx.fill()
    # icing with drips
    ctx.move_to(x - w / 2, y - size * 0.08)
    ctx.line_to(x + w / 2, y - size * 0.08)
    drips = 7
    for k in range(drips, -1, -1):
        ctx.line_to(x - w / 2 + w * k / drips, y + size * (0.1 if k % 2 else 0.0))
    ctx.close_path()
    ctx.set_source_rgba(*rgb(icing))
    ctx.fill_preserve()
    if edge != '#00000000':
        ctx.set_source_rgba(*rgb(edge))
        ctx.set_line_width(max(1, size * 0.015))
        ctx.stroke()
    ctx.new_path()
    # candles with flames
    for index, dx in enumerate((-0.25, 0, 0.25)):
        cx = x + dx * size
        rounded(ctx, cx - size * 0.04, y - size * 0.34, size * 0.08, size * 0.27, size * 0.02)
        ctx.set_source_rgba(*rgb(candles[index]))
        ctx.fill()
        ctx.move_to(cx, y - size * 0.5)
        ctx.curve_to(cx - size * 0.08, y - size * 0.41, cx - size * 0.05, y - size * 0.35, cx, y - size * 0.35)
        ctx.curve_to(cx + size * 0.05, y - size * 0.35, cx + size * 0.08, y - size * 0.41, cx, y - size * 0.5)
        ctx.set_source_rgba(*rgb(flame))
        ctx.fill()


def icon_hat(ctx, x, y, size, colour, stripe, tilt=0.0):
    party_hat(ctx, x, y + size * 0.15, size * 0.5, tilt, colour, stripe)


def icon_balloon(ctx, x, y, size, colour):
    balloon(ctx, x, y - size * 0.12, size * 0.3, size * 0.37, colour)
    ctx.move_to(x, y + size * 0.3)
    ctx.curve_to(x - size * 0.1, y + size * 0.4, x + size * 0.1, y + size * 0.45, x, y + size * 0.55)
    ctx.set_source_rgba(*rgb(colour, 0.8))
    ctx.set_line_width(1.6)
    ctx.stroke()


def icon_glass(ctx, x, y, size, fill):
    ctx.save()
    ctx.translate(x, y + size * 0.1)
    ctx.scale(size / 130, size / 130)
    flute(ctx, 0, 0, 0.0, fill)
    ctx.restore()


def icon_star(ctx, x, y, size, colour):
    star(ctx, x, y, size * 0.45, size * 0.19)
    ctx.set_source_rgba(*rgb(colour))
    ctx.fill()


def icon_heart(ctx, x, y, size, colour):
    heart(ctx, x, y + size * 0.05, size * 0.85)
    ctx.set_source_rgba(*rgb(colour))
    ctx.fill()


def side_icons(ctx, painters, size=36, start=270, step=118):
    """a column of icons down each side band, the two sides offset so they
    never line up across the photo"""
    x_left, x_right = BODY[0] + 30, BODY[2] - 30
    y, index = start, 0
    while y < 1720:
        for x, offset in ((x_left, 0), (x_right, step / 2)):
            yy = y + offset
            if yy < 1730:
                painters[index % len(painters)](ctx, x, yy, size)
                index += 1
        y += step


# ------------------------------------------------------------- the five frames

def frame_femke_five():
    surface, ctx = new_canvas()
    blush = cairo.LinearGradient(0, BODY[1], 0, BODY[3])
    blush.add_color_stop_rgba(0, *rgb('#ffe1ea'))
    blush.add_color_stop_rgba(1, *rgb('#ffc2d4'))
    body(ctx, blush, '#ffffff', 8)
    side_icons(ctx, [
        lambda c, x, y, z: icon_gift(c, x, y, z, '#ff4f8b', '#ffffff'),
        lambda c, x, y, z: icon_heart(c, x, y, z, '#ffffff'),
        lambda c, x, y, z: icon_cake(c, x, y, z, '#ff8fb4', '#ffffff'),
        lambda c, x, y, z: icon_balloon(c, x, y, z, '#c89cf0'),
        lambda c, x, y, z: icon_hat(c, x, y, z, '#ff4f8b', '#ffe15c'),
        lambda c, x, y, z: icon_star(c, x, y, z, '#ffb23f'),
    ])
    balloon(ctx, 262, 92, 38, 48, '#c89cf0', string_to=(290, 190), tilt=-0.2)
    balloon(ctx, 738, 92, 38, 48, '#8fdcc2', string_to=(710, 190), tilt=0.2)
    icon_gift(ctx, 330, 160, 44, '#ff4f8b', '#ffffff')
    icon_gift(ctx, 670, 160, 44, '#ffb23f', '#ffffff')
    number_balloon(ctx, '26', 500, 176, 160, ['#ffb0cb', '#ff4f8b', '#ff8fb4', '#d92e6b'])
    window_rims(ctx, '#ffffff', 9, 8)
    caption_band(ctx, '#fff4f8')
    cut_windows(ctx)
    return save(surface, 'femke-26'), '#b81e57'


def frame_tom_five():
    surface, ctx = new_canvas()
    navy = cairo.LinearGradient(0, BODY[1], 0, BODY[3])
    navy.add_color_stop_rgba(0, *rgb('#1d2b4f'))
    navy.add_color_stop_rgba(1, *rgb('#2a3c6b'))
    body(ctx, navy, '#f4d27a', 5)
    side_icons(ctx, [
        lambda c, x, y, z: icon_glass(c, x, y, z, '#f4c542'),
        lambda c, x, y, z: icon_star(c, x, y, z, '#f4d27a'),
        lambda c, x, y, z: icon_gift(c, x, y, z, '#d8455a', '#f4d27a'),
        lambda c, x, y, z: icon_cake(c, x, y, z, '#f4d27a', '#ffffff'),
        lambda c, x, y, z: icon_balloon(c, x, y, z, '#3aa6a0'),
        lambda c, x, y, z: icon_hat(c, x, y, z, '#f4c542', '#1d2b4f'),
    ])
    balloon(ctx, 262, 92, 38, 48, '#d8455a', string_to=(290, 190), tilt=-0.2)
    balloon(ctx, 738, 92, 38, 48, '#3aa6a0', string_to=(710, 190), tilt=0.2)
    icon_glass(ctx, 335, 150, 70, '#f4c542')
    icon_glass(ctx, 665, 150, 70, '#f4c542')
    number_balloon(ctx, '60', 500, 176, 160, ['#fff1b8', '#f4c542', '#ffe58a', '#b8892c'])
    window_rims(ctx, '#f4d27a', 4, 4)
    caption_band(ctx, '#16223f', '#f4d27a')
    cut_windows(ctx)
    return save(surface, 'tom-60'), '#f4d27a'


def frame_party_five():
    surface, ctx = new_canvas()
    body(ctx, '#ffffff', '#2a1424', 6)
    palette = ['#ff4f8b', '#ffc23d', '#3db8ff', '#8a6cff', '#2fcf96', '#ff7a3d']
    for index, (x, y, rnd) in enumerate(margin_points(26, 90)):
        ctx.save()
        ctx.translate(x, y)
        ctx.rotate(rnd.uniform(0, math.pi))
        ctx.set_source_rgba(*rgb(palette[index % len(palette)], 0.8))
        if index % 2:
            ctx.arc(0, 0, rnd.uniform(3, 6), 0, 2 * math.pi)
        else:
            rounded(ctx, -6, -3, 12, 6, 2)
        ctx.fill()
        ctx.restore()
    side_icons(ctx, [
        lambda c, x, y, z: icon_balloon(c, x, y, z, '#ff4f8b'),
        lambda c, x, y, z: icon_gift(c, x, y, z, '#3db8ff', '#ffc23d'),
        lambda c, x, y, z: icon_hat(c, x, y, z, '#8a6cff', '#ffffff'),
        lambda c, x, y, z: icon_cake(c, x, y, z, '#ffc2d4', '#ffffff', edge='#2a1424'),
        lambda c, x, y, z: icon_balloon(c, x, y, z, '#2fcf96'),
        lambda c, x, y, z: icon_star(c, x, y, z, '#ffc23d'),
    ])
    # a big cake in the middle of the top band, a present and a hat either side
    icon_cake(ctx, 500, 122, 150, '#ffc2d4', '#ffffff', '#ffb02e', edge='#2a1424')
    icon_gift(ctx, 330, 150, 64, '#3db8ff', '#ffc23d')
    icon_hat(ctx, 670, 140, 74, '#ff4f8b', '#ffffff', 0.2)
    icon_balloon(ctx, 245, 90, 70, '#ffc23d')
    icon_balloon(ctx, 755, 90, 70, '#8a6cff')
    window_rims(ctx, '#2a1424', 4, 4)
    caption_band(ctx, '#fff6dc', '#2a1424')
    cut_windows(ctx)
    return save(surface, 'feest'), '#2a1424'


def frame_balloons_five():
    surface, ctx = new_canvas()
    sky = cairo.LinearGradient(0, BODY[1], 0, BODY[3])
    sky.add_color_stop_rgba(0, *rgb('#8fd3ff'))
    sky.add_color_stop_rgba(1, *rgb('#d9f0ff'))
    body(ctx, sky, '#ffffff', 8)
    colours = ['#ff4f8b', '#ffc23d', '#8a6cff', '#2fcf96', '#ff7a3d']
    side_icons(ctx, [
        lambda c, x, y, z: icon_balloon(c, x, y, z, colours[0]),
        lambda c, x, y, z: icon_gift(c, x, y, z, '#ff7a3d', '#ffffff'),
        lambda c, x, y, z: icon_balloon(c, x, y, z, colours[2]),
        lambda c, x, y, z: icon_hat(c, x, y, z, '#2fcf96', '#ffffff'),
        lambda c, x, y, z: icon_balloon(c, x, y, z, colours[1]),
        lambda c, x, y, z: icon_cake(c, x, y, z, '#ffc2d4', '#ffffff'),
    ])
    bunch = [
        (300, 112, 40, 50, '#ff4f8b', -0.18),
        (392, 92, 42, 52, '#ffc23d', -0.06),
        (500, 100, 46, 56, '#8a6cff', 0.0),
        (608, 90, 42, 52, '#2fcf96', 0.08),
        (700, 114, 40, 50, '#ff7a3d', 0.18),
    ]
    for x, y, rx, ry, colour, tilt in bunch:
        balloon(ctx, x, y, rx, ry, colour, string_to=(500, 196), tilt=tilt)
    window_rims(ctx, '#ffffff', 8, 6)
    caption_band(ctx, '#ffffff')
    cut_windows(ctx)
    return save(surface, 'ballonnen'), '#1f3a6b'


def frame_gold_five():
    surface, ctx = new_canvas()
    body(ctx, '#121014', None)
    x0, y0, x1, y1 = BODY
    gold = cairo.LinearGradient(x0, y0, x1, y1)
    for stop, colour in [(0, '#b8892c'), (0.3, '#f6d982'), (0.55, '#c99a3a'), (0.8, '#fbe7a5'), (1, '#a9781f')]:
        gold.add_color_stop_rgba(stop, *rgb(colour))
    for inset, width in [(10, 3), (18, 1.2)]:
        rounded(ctx, x0 + inset, y0 + inset, x1 - x0 - inset * 2, y1 - y0 - inset * 2, 20)
        ctx.set_source(gold)
        ctx.set_line_width(width)
        ctx.stroke()
    side_icons(ctx, [
        lambda c, x, y, z: icon_glass(c, x, y, z, '#f4c542'),
        lambda c, x, y, z: icon_star(c, x, y, z, '#f6d982'),
        lambda c, x, y, z: icon_gift(c, x, y, z, '#c99a3a', '#121014'),
        lambda c, x, y, z: icon_cake(c, x, y, z, '#c99a3a', '#fbe7a5', '#fff3b0'),
        lambda c, x, y, z: icon_star(c, x, y, z, '#f6d982'),
        lambda c, x, y, z: icon_hat(c, x, y, z, '#c99a3a', '#121014'),
    ], size=32)
    icon_glass(ctx, 300, 120, 110, '#f4c542')
    icon_glass(ctx, 700, 120, 110, '#f4c542')
    label(ctx, '26 · 60', 110, 84, gold, halo='#121014', halo_width=16, font='DejaVu Serif')
    for x, y, w, h in WINDOWS:
        ctx.rectangle(x - 6, y - 6, w + 12, h + 12)
        ctx.set_source(gold)
        ctx.set_line_width(3)
        ctx.stroke()
    caption_band(ctx, '#1b181d', None)
    cut_windows(ctx)
    return save(surface, 'goud'), '#f3d27a'


def entry(id_, name, ink, top):
    x0, y0, x1, y1 = BODY
    return {
        'id': id_, 'name': name, 'kind': 'strip', 'src': f'/frames/{id_}.png', 'background': None, 'ink': ink,
        'art': {'left': x0, 'top': y0, 'width': x1 - x0, 'height': y1 - y0,
                'source': {'width': W, 'height': H}, 'bleedTop': max(0, y0 - top)},
        'windows': [{'x': x, 'y': y, 'width': w, 'height': h} for x, y, w, h in WINDOWS],
        'caption': CAPTION_Y,
        'captionScale': 0.82,
    }


frames = [
    ('feest', 'feest', frame_party_five),
    ('femke-26', 'Femke 26', frame_femke_five),
    ('tom-60', 'Tom 60', frame_tom_five),
    ('ballonnen', 'ballonnen', frame_balloons_five),
    ('goud', 'goud', frame_gold_five),
]

items = []
for id_, name, draw in frames:
    top, ink = draw()
    items.append(entry(id_, name, ink, top))
with open(os.path.join(OUT, 'manifest.json'), 'w') as f:
    json.dump({'items': items}, f, indent=2)
    f.write('\n')
print('frames:', ', '.join(item['id'] for item in items))
