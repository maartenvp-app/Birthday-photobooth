import math
# one band only: all decoration and the names either above or below the four
# photos, which stay at the standard size (564 x 388, 18 px borders)
from strips import *
from icons import balloon, hat, glass, star
import json

B = 18; PW = 564; PH = 388
BAND = 1800 - (4*PH + 3*B) - 2*B + B   # 176: the room left for one band

def layout(where):
    """photo top edge and the band's top edge"""
    return (B + BAND - B, 0) if where == 'top' else (B, B + 4*PH + 3*B)

def base(bg, where, **kw):
    s, c = new(600); c.set_source_rgba(*rgb(bg)); c.paint()
    top, band = layout(where)
    for i in range(4): photo(c, B, top + i*(PH+B), PW, PH, i, **kw)
    return s, c, band

OVERRIDE = {}

def names(c, y, font, ink, sub, upper=False, size=52, slant=False, bold=False, maxw=540, date=DATE, datesize=18, sans=None):
    CURRENT.update(script=font, upper=upper, slant=slant, bold=bold)
    if sans: CURRENT.update(sans=sans)
    label = OVERRIDE.get('label', NAMES); date = OVERRIDE.get('date', date)
    if OVERRIDE.get('nodate'):
        # no date: the names move down into the room it leaves
        sz = fit(c, label, 'Norican', maxw, size); text(c, label, 300, y + 14, sz, 'Norican', ink)
        return
    sz = fit(c, label, 'Norican', maxw, size); text(c, label, 300, y, sz, 'Norican', ink)
    text(c, date.upper() if upper else date, 300, y + 36, datesize, colour=sub, spacing=2 if upper else 0)

def confetti(c, y0, y1, n, seed, w=12):
    rnd = random.Random(seed); cols = ['#ff5c93', '#f4c542', '#4fb3e8', '#7ed37a', '#b07ce0']
    for _ in range(n):
        x, y = rnd.random()*600, y0 + rnd.random()*(y1-y0)
        c.set_source_rgba(*rgb(rnd.choice(cols))); c.save(); c.translate(x, y); c.rotate(rnd.random()*3)
        (c.rectangle(-w/2, -w/5, w, w*0.4) if rnd.random() < 0.6 else c.arc(0, 0, w*0.32, 0, 7)); c.fill(); c.restore()

# ---- bottom band designs
def s01():
    s, c, y = base('#ffffff', 'bottom'); CURRENT.update(sans='Josefin Sans')
    names(c, y+92, 'DM Serif Display', '#2a1424', '#7a6a72', size=54); return s
def s02():
    s, c, y = base('#111014', 'bottom', bw=True); CURRENT.update(sans='Cinzel')
    c.set_source_rgba(*rgb('#d9b65e')); c.rectangle(200, y+36, 200, 1.5); c.fill()
    names(c, y+92, 'Cinzel', '#f3d27a', '#bfb6a0', upper=True, size=42); return s
def s03():
    s, c, y = base('#ffffff', 'bottom'); CURRENT.update(sans='Fredoka')
    # snippers big enough to read as confetti on a thermal receipt, not as dust
    confetti(c, y+12, y+38, 9, 4, w=20); confetti(c, y+154, y+170, 9, 7, w=20)
    names(c, y+90, 'Fredoka', '#2a1424', '#5e4e56', bold=True, size=48, maxw=470, datesize=24); return s
def s09():
    s, c, y = base('#fbf6ea', 'bottom'); CURRENT.update(sans='Playfair Display')
    rnd = random.Random(9)
    for _ in range(8):
        x = rnd.random()*600; yy = y + 10 + rnd.random()*150; r = 3+rnd.random()*8
        c.set_source_rgba(*rgb('#d9b65e', 0.5)); c.set_line_width(2); c.arc(x, yy, r, 0, 7); c.stroke()
    for x, ang in [(258, -0.28), (342, 0.28)]:
        c.save(); c.translate(x, y+88); c.rotate(ang); g = 60
        # the champagne in the bowl, then the glass drawn round it in dark gold
        c.set_source_rgba(*rgb('#f2d27a')); c.move_to(-g*0.3, -g*0.92); c.line_to(g*0.3, -g*0.92); c.line_to(g*0.2, -g*0.28); c.curve_to(g*0.1, -g*0.12, -g*0.1, -g*0.12, -g*0.2, -g*0.28); c.close_path(); c.fill()
        c.set_source_rgba(*rgb('#7a5a16')); c.set_line_width(3.5); c.set_line_join(1)
        c.move_to(-g*0.34, -g*1.08); c.line_to(-g*0.22, -g*0.24); c.curve_to(-g*0.1, -g*0.08, g*0.1, -g*0.08, g*0.22, -g*0.24); c.line_to(g*0.34, -g*1.08); c.stroke()
        c.move_to(0, -g*0.12); c.line_to(0, g*0.42); c.stroke(); c.move_to(-g*0.24, g*0.42); c.line_to(g*0.24, g*0.42); c.stroke()
        c.restore()
    # bubbles rising where the glasses clink
    c.set_source_rgba(*rgb('#7a5a16')); c.set_line_width(2.5)
    for bx, by, br in [(300, y+30, 6), (288, y+16, 4), (314, y+12, 5), (300, y+2+8, 3)]:
        c.arc(bx, by, br, 0, 7); c.stroke()
    names(c, y+136, 'Playfair Display', '#7a5a16', '#9a8a60', slant=True, size=40); return s
def s10():
    s, c, y = base('#ffffff', 'bottom'); CURRENT.update(sans='Caveat')
    for (x, yy, r, col) in [(70, y+56, 26, '#ff6f9c'), (530, y+56, 26, '#4fb3e8')]: balloon(c, x, yy, r, col)
    CURRENT.update(script='Caveat', bold=True)
    text(c, 'Femke 26', 300, y+70, 58, 'Norican', '#e2557f'); text(c, '& Tom 60', 300, y+124, 58, 'Norican', '#1f3a6b')
    if not OVERRIDE.get('nodate'): text(c, OVERRIDE.get('date', DATE), 300, y+160, 20, colour='#7a6a72')
    return s
def s13():
    s, c = new(600); c.set_source_rgba(*rgb('#ffffff')); c.paint()
    cols = ['#ffd6e0', '#fff1c1', '#d6f0ff', '#e3d9ff']
    top, y = layout('bottom')
    for i in range(4):
        yy = top + i*(PH+B); c.set_source_rgba(*rgb(cols[i])); rr(c, 6, yy-10, 588, PH+20, 14); c.fill(); photo(c, B, yy, PW, PH, i)
    names(c, y+92, 'Quicksand', '#2a1424', '#7a6a72', bold=True, size=48, sans='Quicksand'); return s

# ---- top band designs
def s04():
    s, c, y = base('#ffffff', 'top')
    x = 300; cy = y+46
    c.set_source_rgba(*rgb('#f7c6d4')); rr(c, x-80, cy, 160, 38, 8); c.fill()
    c.set_source_rgba(*rgb('#ffffff')); c.move_to(x-80, cy+8)
    for k in range(9): c.line_to(x-80+k*20, cy+(18 if k % 2 else 6))
    c.line_to(x+80, cy); c.line_to(x-80, cy); c.close_path(); c.fill()
    c.set_source_rgba(*rgb('#e2557f')); c.rectangle(x-80, cy+25, 160, 5); c.fill()
    c.set_source_rgba(*rgb('#2a1424')); rr(c, x-94, cy+38, 188, 8, 4); c.fill()
    CURRENT.update(sans='Pacifico')
    text(c, '26', x-38, cy-6, 34, 'Poppins', '#e2557f'); text(c, '60', x+38, cy-6, 34, 'Poppins', '#1f3a6b')
    names(c, y+128, 'Pacifico', '#2a1424', '#7a6a72', size=40, sans='Quicksand', datesize=16); return s
def s05():
    s, c, y = base('#eef7fd', 'top'); CURRENT.update(sans='Bebas Neue')
    balloon(c, 80, y+44, 34, '#ff6f9c', '26'); balloon(c, 520, y+44, 34, '#2f5aa8', '60')
    names(c, y+86, 'Bebas Neue', '#1f3a6b', '#5a6f8c', upper=True, size=60, maxw=300); return s
def s06():
    s, c, y = base('#ffffff', 'top'); cols = ['#ff6f9c', '#f4c542', '#4fb3e8', '#7ed37a', '#b07ce0']
    c.set_source_rgba(*rgb('#8a7a82')); c.set_line_width(2); c.move_to(0, 12); c.curve_to(200, 44, 400, 44, 600, 12); c.stroke()
    CURRENT.update(sans='Fredoka')
    # each flag hangs from the line by both top corners, and is turned with
    # the line, so the outer flags (where it slopes most) stay attached
    line_y = lambda x: (lambda t: (1-t)**3*12 + 3*(1-t)**2*t*44 + 3*(1-t)*t**2*44 + t**3*12)(x/600)
    for k, ch in enumerate('HOERA'):
        xx = 600*(k+0.5)/5
        x1, x2 = xx - 32, xx + 32; y1, y2 = line_y(x1), line_y(x2)
        ang = math.atan2(y2 - y1, x2 - x1); mx, my = (x1 + x2)/2, (y1 + y2)/2
        tipx, tipy = mx - math.sin(ang)*62, my + math.cos(ang)*62
        c.set_source_rgba(*rgb(cols[k % 5])); c.move_to(x1, y1); c.line_to(x2, y2); c.line_to(tipx, tipy); c.close_path(); c.fill()
        c.save(); c.translate(mx, my); c.rotate(ang)
        text(c, ch, 0, 32, 24, 'Poppins', '#ffffff', cairo.FONT_WEIGHT_BOLD)
        c.restore()
    names(c, y+124, 'Shrikhand', '#2a1424', '#7a6a72', size=42, maxw=480, sans='Fredoka', datesize=16); return s
def s07():
    s, c, y = base('#2a1424', 'top'); CURRENT.update(sans='Josefin Sans')
    c.set_source_rgba(*rgb('#6b5560')); c.set_line_width(2); c.move_to(0, 12); c.curve_to(200, 56, 400, 56, 600, 12); c.stroke()
    for k in range(1, 8):
        t = k/8; yy = (1-t)**3*12 + 3*(1-t)**2*t*56 + 3*(1-t)*t**2*56 + t**3*12
        g = cairo.RadialGradient(600*t, yy+10, 0, 600*t, yy+10, 22); g.add_color_stop_rgba(0, 1, 0.85, 0.45, 0.8); g.add_color_stop_rgba(1, 1, 0.85, 0.45, 0)
        c.set_source(g); c.arc(600*t, yy+10, 22, 0, 7); c.fill()
        c.set_source_rgba(*rgb('#ffe39a')); c.save(); c.translate(600*t, yy+10); c.scale(0.75, 1); c.arc(0, 0, 7, 0, 7); c.restore(); c.fill()
    names(c, y+112, 'Great Vibes', '#ffe39a', '#cdbac4', size=58, datesize=16); return s
def s08():
    s, c, y = base('#2b1640', 'top'); CURRENT.update(sans='Josefin Sans')
    c.set_source_rgba(*rgb('#bdb6c8')); c.set_line_width(2); c.move_to(300, 0); c.line_to(300, 10); c.stroke()
    r = 26; cx, cy = 300, 38; c.save(); c.arc(cx, cy, r, 0, 7); c.clip(); rnd = random.Random(5)
    for yy in range(cy-r, cy+r, 7):
        for xx in range(cx-r, cx+r, 7):
            v = 0.55 + rnd.random()*0.45; c.set_source_rgba(v, v, v*1.05, 1); c.rectangle(xx, yy, 6, 6); c.fill()
    c.restore()
    for (x, yy, rr_) in [(230, 30, 7), (370, 46, 7)]: star(c, x, yy, rr_, '#ffffff')
    names(c, y+118, 'Monoton', '#ff9ad5', '#cbb9e6', upper=True, size=36, datesize=15); return s
def s11():
    s, c, y = base('#fff4f7', 'top'); CURRENT.update(sans='Chewy')
    # hats drawn to print well: both equally light (a light dotted fill on the
    # receipt), a dark outline, one white band, a big dark number and a white
    # pompom, so they read as a pair
    for x, col, label in [(80, '#ff9cc0', '26'), (520, '#8cbcf0', '60')]:
        hs, base_y = 100, y+150
        c.move_to(x, base_y-hs); c.line_to(x+hs*0.44, base_y); c.line_to(x-hs*0.44, base_y); c.close_path()
        c.set_source_rgba(*rgb(col)); c.fill_preserve()
        c.set_source_rgba(*rgb('#2a1424')); c.set_line_width(3); c.set_line_join(1); c.stroke()
        t = 0.42
        c.set_source_rgba(1, 1, 1, 1); c.set_line_width(7)
        c.move_to(x-hs*0.44*t+4, base_y-hs*(1-t)); c.line_to(x+hs*0.44*t-4, base_y-hs*(1-t)); c.stroke()
        CURRENT.update(sans='Poppins')
        text(c, label, x, base_y-hs*0.2, 30, 'Poppins', '#2a1424')
        c.new_path(); c.arc(x, base_y-hs-2, 10, 0, 7); c.set_source_rgba(1, 1, 1, 1); c.fill_preserve()
        c.set_source_rgba(*rgb('#2a1424')); c.set_line_width(3); c.stroke()
    CURRENT.update(sans='Chewy')
    names(c, y+88, 'Chewy', '#2a1424', '#7a6a72', size=46, maxw=330, sans='Chewy', datesize=16); return s
def s12():
    s, c, y = base('#ffffff', 'top')
    # number candles: each digit is a candle with white diagonal stripes and a
    # dark outline, with its own wick and teardrop flame, so it still reads as
    # a candle on the black-and-white receipt
    base_y = y + 122
    for cx, label, col in [(150, '26', '#ff9cc0'), (450, '60', '#8cbcf0')]:
        c.select_font_face('Abril Fatface'); c.set_font_size(92)
        total = c.text_extents(label)[4]; x = cx - total/2
        for ch in label:
            xb, yb, tw, th, xa, ya = c.text_extents(ch)
            # the digit's shape, filled, striped and outlined
            c.new_path(); c.move_to(x, base_y); c.text_path(ch); path = c.copy_path()
            c.set_source_rgba(*rgb(col)); c.fill()
            c.save(); c.new_path(); c.append_path(path); c.clip()
            c.set_source_rgba(1, 1, 1, 1); c.set_line_width(6)
            for k in range(-4, 8):
                sx = x + k*16; c.move_to(sx, base_y + 10); c.line_to(sx + 40, base_y - 80); c.stroke()
            c.restore()
            c.new_path(); c.append_path(path); c.set_source_rgba(*rgb('#2a1424')); c.set_line_width(2.5); c.set_line_join(1); c.stroke()
            # wick and flame above the middle of the digit
            mx = x + xb + tw/2; top = base_y + yb
            c.set_source_rgba(*rgb('#2a1424')); c.set_line_width(2.5); c.move_to(mx, top - 1); c.line_to(mx, top - 10); c.stroke()
            fy = top - 12
            c.new_path(); c.move_to(mx, fy - 26); c.curve_to(mx + 13, fy - 12, mx + 10, fy, mx, fy); c.curve_to(mx - 10, fy, mx - 13, fy - 12, mx, fy - 26); c.close_path()
            c.set_source_rgba(*rgb('#ffc233')); c.fill_preserve(); c.set_source_rgba(*rgb('#2a1424')); c.set_line_width(2.2); c.stroke()
            c.new_path(); c.arc(mx, fy - 7, 3.5, 0, 7); c.set_source_rgba(*rgb('#2a1424')); c.fill()
            x += xa
    CURRENT.update(script='Abril Fatface', upper=False, slant=False, bold=False)
    text(c, '&', 300, y+110, 46, 'Norican', '#2a1424')
    CURRENT.update(sans='Quicksand'); text(c, 'Femke & Tom' if OVERRIDE.get('nodate') else 'Femke & Tom  ·  ' + OVERRIDE.get('date', DATE), 300, y+160, 24 if OVERRIDE.get('nodate') else 20, colour='#2a1424'); return s
def s14():
    s, c = new(600); g = cairo.LinearGradient(0, 0, 0, H); g.add_color_stop_rgba(0, *rgb('#0e1a3d')); g.add_color_stop_rgba(1, *rgb('#24124a')); c.set_source(g); c.paint()
    top, y = layout('top'); rnd = random.Random(21)
    for _ in range(18): c.set_source_rgba(1, 1, 1, 0.4+rnd.random()*0.5); c.arc(rnd.random()*600, rnd.random()*y+20 if False else rnd.random()*160, rnd.random()*1.8+0.6, 0, 7); c.fill()
    for i in range(4): photo(c, B, top + i*(PH+B), PW, PH, i)
    c.set_source_rgba(*rgb('#f4d27a')); c.arc(300, y+40, 26, 0, 7); c.fill(); c.set_source_rgba(*rgb('#14193f')); c.arc(313, y+32, 24, 0, 7); c.fill()
    names(c, y+110, 'Josefin Sans', '#f4d27a', '#c9c2e6', upper=True, size=40, sans='Josefin Sans', datesize=15); return s
def s15():
    s, c, y = base('#fdeef3', 'top'); CURRENT.update(sans='Quicksand')
    c.set_source_rgba(*rgb('#e2557f')); c.rectangle(0, y+26, 600, 20); c.fill()
    c.set_source_rgba(*rgb('#c2185b'))
    for d in (-1, 1):
        c.save(); c.translate(300+d*34, y+34); c.rotate(d*0.25); c.scale(1.5, 0.9); c.arc(0, 0, 26, 0, 7); c.restore(); c.fill()
    c.set_source_rgba(*rgb('#e2557f')); c.arc(300, y+38, 14, 0, 7); c.fill()
    names(c, y+112, 'Dancing Script', '#8a1440', '#a06a80', bold=True, size=54, datesize=16); return s

plan = [(s01, 'Klassiek', 'onder'), (s02, 'Zwart & goud', 'onder'), (s03, 'Confetti', 'onder'), (s04, 'Taart 26 & 60', 'boven'), (s05, 'Cijferballonnen', 'boven'),
        (s06, 'Vlaggenlijn', 'boven'), (s07, 'Lichtslinger', 'boven'), (s08, 'Discobal', 'boven'), (s09, 'Bubbels', 'onder'), (s10, 'Ballonnen', 'onder'),
        (s11, 'Feesthoedjes', 'boven'), (s12, 'Cijferkaarsen', 'boven'), (s13, 'Pastel', 'onder'), (s14, 'Sterrennacht', 'boven'), (s15, 'Cadeaustrik', 'boven')]
fonts = ['DM Serif Display', 'Cinzel', 'Fredoka', 'Pacifico', 'Bebas Neue', 'Shrikhand', 'Great Vibes', 'Monoton', 'Playfair Display', 'Caveat', 'Chewy', 'Abril Fatface', 'Quicksand', 'Josefin Sans', 'Dancing Script']
if __name__ == '__main__':
    DATES = ['2 januari 2027', 'II · I · MMXXVII', "za 2 jan '27", '2 · 1 · 2027', '02.01.27', 'zaterdag 2 januari', 'twee januari 2027', '02 · 01 · 27',
             '2 jan 2027', '2/1/2027', 'za 2 januari', '2 · januari · 2027', '02 01 2027', '2.1.2027', "2 januari '27"]
    SHORT = {4, 5, 11, 12}
    ROOMY = {1, 2, 3, 13}    # only these bands have room for a date   # the ages are already in the picture
    for k, (f, label, where) in enumerate(plan, 1):
        OVERRIDE.clear(); OVERRIDE['date'] = DATES[k-1]
        if k in SHORT: OVERRIDE['label'] = 'Femke & Tom'
        if k not in ROOMY: OVERRIDE['nodate'] = True
        f().write_to_png(f'/home/claude/mock/r7_{k:02d}.png')
    json.dump([(f'r7_{k:02d}', p[1], fonts[k-1], p[2]) for k, p in enumerate(plan, 1)], open('/home/claude/mock/plan7.json', 'w'))
    print('ok', BAND)
