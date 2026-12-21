import cairocffi as cairo, math, random

H = 1800
NAMES = 'Femke 26 & Tom 60'
DATE = 'zaterdag 2 januari 2027'

def rgb(h, a=1):
    h = h.lstrip('#'); return (int(h[0:2],16)/255, int(h[2:4],16)/255, int(h[4:6],16)/255, a)

def rr(c, x, y, w, h, r):
    c.new_sub_path()
    c.arc(x+w-r, y+r, r, -math.pi/2, 0); c.arc(x+w-r, y+h-r, r, 0, math.pi/2)
    c.arc(x+r, y+h-r, r, math.pi/2, math.pi); c.arc(x+r, y+r, r, math.pi, 1.5*math.pi); c.close_path()

PALETTES = [('#f6b26b','#a64d79'), ('#7fb3d5','#2e4057'), ('#f4a6c0','#6a2c70'), ('#ffd166','#ef476f')]

CUT = {'on': False}

def photo(c, x, y, w, h, i, bw=False, sepia=False):
    """a stand-in photo: a warm room with two people in it. when making the
    real frames the window is cut out instead, so the photo shows through"""
    if CUT['on']:
        c.save(); c.set_operator(cairo.OPERATOR_CLEAR); c.rectangle(x, y, w, h); c.fill(); c.restore()
        return
    c.save(); c.rectangle(x, y, w, h); c.clip()
    a, b = PALETTES[i % 4]
    g = cairo.LinearGradient(x, y, x+w*0.4, y+h)
    g.add_color_stop_rgba(0, *rgb(a)); g.add_color_stop_rgba(1, *rgb(b))
    c.set_source(g); c.paint()
    rnd = random.Random(i)
    for _ in range(9):
        cx, cy, r = x+rnd.random()*w, y+rnd.random()*h*0.5, 8+rnd.random()*30
        c.set_source_rgba(1, 1, 0.9, 0.18); c.arc(cx, cy, r, 0, 2*math.pi); c.fill()
    people = [(0.33, 0.95), (0.64, 0.88)] if i % 2 == 0 else [(0.2, 0.78), (0.48, 0.84), (0.76, 0.78)]
    for k, (px, s) in enumerate(people):
        hx = x + w*px; hr = min(w, h)*0.15*s; hy = y + h*0.42 + k*4
        c.set_source_rgba(*rgb('#2b1b24', 0.92)); c.arc(hx, hy, hr, 0, 2*math.pi); c.fill()
        c.save(); c.translate(hx, y+h*0.42+hr*2.6); c.scale(hr*1.9, hr*1.4)
        c.arc(0, 0.55, 1, math.pi, 2*math.pi); c.restore(); c.rectangle(hx-hr*1.9, y+h*0.42+hr*2.6+hr*0.77, hr*3.8, h); c.fill()
    c.restore()
    if bw or sepia:
        # desaturate the area
        import numpy as np
        s = c.get_target(); s.flush()
        arr = np.ndarray((s.get_height(), s.get_stride()//4, 4), np.uint8, buffer=s.get_data())
        reg = arr[int(y):int(y+h), int(x):int(x+w)].astype(np.float32)
        l = 0.3*reg[..., 2] + 0.59*reg[..., 1] + 0.11*reg[..., 0]
        l = np.clip((l-128)*1.25+128, 0, 255)
        if sepia:
            reg[..., 2] = np.clip(l+28, 0, 255); reg[..., 1] = np.clip(l+12, 0, 255); reg[..., 0] = np.clip(l-14, 0, 255)
        else:
            reg[..., 0] = reg[..., 1] = reg[..., 2] = l
        arr[int(y):int(y+h), int(x):int(x+w), :3] = reg[..., :3].astype(np.uint8)
        s.mark_dirty()

CURRENT = {'script': 'Norican', 'upper': False, 'sans': 'Poppins', 'slant': False, 'bold': False}

def face(font, s, weight):
    slant = cairo.FONT_SLANT_NORMAL
    if font == 'Norican':
        font = CURRENT['script']
        if CURRENT['upper']: s = s.upper()
        if CURRENT['slant']: slant = cairo.FONT_SLANT_ITALIC
        if CURRENT['bold']: weight = cairo.FONT_WEIGHT_BOLD
    elif font == 'Poppins':
        font = CURRENT['sans']
    return font, s, slant, weight

def text(c, s, x, y, size, font='Poppins', colour='#2a1424', weight=cairo.FONT_WEIGHT_NORMAL, anchor='center', spacing=0):
    font, s, slant, weight = face(font, s, weight)
    c.select_font_face(font, slant, weight); c.set_font_size(size)
    if spacing:
        widths = [c.text_extents(ch)[4] + spacing for ch in s]; total = sum(widths) - spacing
        cx = x - total/2 if anchor == 'center' else x
        c.set_source_rgba(*rgb(colour))
        for ch, wd in zip(s, widths): c.move_to(cx, y); c.show_text(ch); cx += wd
        return
    xb, yb, tw, th, xa, ya = c.text_extents(s)
    c.move_to(x - xa/2 if anchor == 'center' else x, y); c.set_source_rgba(*rgb(colour)); c.show_text(s)

def fit(c, s, font, maxw, size):
    font, s, slant, weight = face(font, s, cairo.FONT_WEIGHT_NORMAL)
    c.select_font_face(font, slant, weight); c.set_font_size(size)
    while c.text_extents(s)[4] > maxw: size -= 2; c.set_font_size(size)
    return size

def new(w):
    surf = cairo.ImageSurface(cairo.FORMAT_ARGB32, w, H); c = cairo.Context(surf); return surf, c

def stack(c, x, top, w, ph, n, gap, **kw):
    for i in range(n): photo(c, x, top + i*(ph+gap), w, ph, i, **kw)
    return top + n*(ph+gap) - gap

out = []

# 1 klassiek analoog: 40 x 205 mm, vier staande foto's, smalle witte rand
def s1():
    w = round(H*40/205); s, c = new(w); c.set_source_rgba(*rgb('#fbfaf7')); c.paint()
    m = 22; ph = round((w-2*m)*1.22); gap = 14
    end = stack(c, m, m, w-2*m, ph, 4, gap, bw=True)
    text(c, '02 · 01 · 2027', w/2, end + (H-end)/2 + 10, 22, colour='#555555', spacing=3)
    return s
# 2 klassiek 2x6, 4 foto's, dunne rand, onderin 0.5 inch namen
def s2():
    s, c = new(600); c.set_source_rgba(*rgb('#ffffff')); c.paint()
    m = 24; ph = 380; gap = 18
    end = stack(c, m, m, 600-2*m, ph, 4, gap)
    mid = end + (H-end)/2
    sz = fit(c, NAMES, 'Norican', 520, 58); text(c, NAMES, 300, mid+4, sz, 'Norican')
    text(c, DATE, 300, mid+46, 22, colour='#7a6a72')
    return s
# 3 drie foto's + grote banner onderin (25-30%)
def s3():
    s, c = new(600); c.set_source_rgba(*rgb('#fff6ef')); c.paint()
    m = 30; ph = 400; gap = 20
    end = stack(c, m, m, 540, ph, 3, gap)
    text(c, 'Femke', 300, end+140, 84, 'Norican', '#c2185b'); text(c, '26', 300, end+230, 70, 'Playfair Display', '#c2185b', cairo.FONT_WEIGHT_BOLD)
    c.set_source_rgba(*rgb('#2a1424')); c.rectangle(270, end+262, 60, 3); c.fill()
    text(c, 'Tom', 300, end+360, 84, 'Norican', '#1f3a6b'); text(c, '60', 300, end+440, 70, 'Playfair Display', '#1f3a6b', cairo.FONT_WEIGHT_BOLD)
    return s
# 4 banner bovenaan met grote cijfers, 3 foto's
def s4():
    s, c = new(600); c.set_source_rgba(*rgb('#ffffff')); c.paint()
    text(c, '26', 150, 230, 180, 'Playfair Display', '#e2557f', cairo.FONT_WEIGHT_BOLD)
    text(c, '&', 300, 215, 80, 'Norican', '#2a1424')
    text(c, '60', 452, 230, 180, 'Playfair Display', '#1f3a6b', cairo.FONT_WEIGHT_BOLD)
    text(c, 'FEMKE  ·  TOM  ·  2.1.2027', 300, 300, 24, colour='#7a6a72', spacing=2)
    m = 30; stack(c, m, 350, 540, 456, 3, 22)
    return s
# 5 zwarte strip, chic
def s5():
    s, c = new(600); c.set_source_rgba(*rgb('#111014')); c.paint()
    m = 26; ph = 372; gap = 16
    end = stack(c, m, m, 548, ph, 4, gap, bw=True)
    mid = end + (H-end)/2
    sz = fit(c, NAMES, 'Norican', 520, 56); text(c, NAMES, 300, mid, sz, 'Norican', '#f3d27a')
    text(c, 'ZATERDAG 2 JANUARI 2027', 300, mid+44, 18, colour='#bfb6a0', spacing=4)
    return s
# 6 filmstrook
def s6():
    s, c = new(600); c.set_source_rgba(*rgb('#16120f')); c.paint()
    c.set_source_rgba(*rgb('#f2eee6'))
    for y in range(18, H-10, 46):
        for x in (14, 600-44): rr(c, x, y, 30, 24, 5); c.fill()
    m = 64; ph = 354; gap = 26; top = 70
    end = stack(c, m, top, 600-2*m, ph, 4, gap, sepia=True)
    for i in range(4): text(c, f'{i+1}A', 600-m-4, top + i*(ph+gap) + ph + 20, 16, colour='#e8a33c', anchor='left')
    text(c, 'FEMKE 26 · TOM 60', 300, 48, 22, colour='#e8a33c', spacing=3)
    text(c, '02.01.2027', 300, end+60, 26, colour='#e8a33c', spacing=4)
    return s
# 7 polaroids op kleur
def s7():
    s, c = new(600); c.set_source_rgba(*rgb('#f7c6d4')); c.paint()
    for i in range(4):
        cy = 210 + i*360; ang = (-3, 2.5, -2, 3)[i]*math.pi/180
        c.save(); c.translate(300, cy); c.rotate(ang)
        c.set_source_rgba(0, 0, 0, 0.18); c.rectangle(-232, -168, 470, 352); c.fill()
        c.set_source_rgba(1, 1, 1, 1); c.rectangle(-236, -172, 472, 350); c.fill()
        photo(c, -216, -152, 432, 272, i)
        c.restore()
    sz = fit(c, NAMES, 'Norican', 520, 56); text(c, NAMES, 300, 1690, sz, 'Norican', '#7a1f45')
    text(c, DATE, 300, 1736, 22, colour='#7a1f45')
    return s
# 8 minimaal met confetti alleen boven en onder
def s8():
    s, c = new(600); c.set_source_rgba(*rgb('#ffffff')); c.paint()
    rnd = random.Random(8); cols = ['#ff5c93', '#f4c542', '#4fb3e8', '#7ed37a', '#b07ce0']
    for band in [(0, 130), (1560, 1800)]:
        for _ in range(60):
            x, y = rnd.random()*600, band[0] + rnd.random()*(band[1]-band[0])
            c.set_source_rgba(*rgb(rnd.choice(cols))); c.save(); c.translate(x, y); c.rotate(rnd.random()*3)
            (c.rectangle(-7, -3, 14, 6) if rnd.random() < 0.6 else c.arc(0, 0, 5, 0, 7)); c.fill(); c.restore()
    m = 30; end = stack(c, m, 130, 540, 342, 4, 16)
    c.set_source_rgba(1, 1, 1, 0.92); rr(c, 40, 1600, 520, 150, 20); c.fill()
    sz = fit(c, NAMES, 'Norican', 480, 56); text(c, NAMES, 300, 1675, sz, 'Norican')
    text(c, DATE, 300, 1720, 22, colour='#7a6a72')
    return s
# 9 twee kleuren: Femke roze boven, Tom navy onder
def s9():
    s, c = new(600)
    g = cairo.LinearGradient(0, 0, 0, H); g.add_color_stop_rgba(0, *rgb('#f9c5d5')); g.add_color_stop_rgba(0.5, *rgb('#f3e6ee')); g.add_color_stop_rgba(1, *rgb('#1f2f5a'))
    c.set_source(g); c.paint()
    text(c, 'Femke', 230, 130, 80, 'Norican', '#b81e57'); text(c, '26', 430, 135, 72, 'Playfair Display', '#b81e57', cairo.FONT_WEIGHT_BOLD)
    m = 30; end = stack(c, m, 190, 540, 340, 4, 16)
    text(c, 'Tom', 220, end+105, 80, 'Norican', '#f4d27a'); text(c, '60', 410, end+110, 72, 'Playfair Display', '#f4d27a', cairo.FONT_WEIGHT_BOLD)
    text(c, '2 · 1 · 2027', 300, end+150, 20, colour='#e8dcc0', spacing=3)
    return s
# 10 toegangskaartje met afscheurstrook
def s10():
    s, c = new(600); c.set_source_rgba(*rgb('#fff8e8')); c.paint()
    c.set_source_rgba(*rgb('#2a1424')); c.set_line_width(3); rr(c, 14, 14, 572, H-28, 18); c.stroke()
    m = 34; end = stack(c, m, 34, 532, 330, 4, 16)
    y = end + 34
    c.set_dash([10, 10]); c.set_line_width(3); c.move_to(14, y); c.line_to(586, y); c.stroke(); c.set_dash([])
    c.set_source_rgba(*rgb('#fff8e8'));
    for x in (14, 586): c.arc(x, y, 18, 0, 7); c.fill()
    text(c, 'TOEGANGSBEWIJS', 300, y+62, 24, colour='#c2185b', weight=cairo.FONT_WEIGHT_BOLD, spacing=5)
    sz = fit(c, NAMES, 'Norican', 500, 56); text(c, NAMES, 300, y+130, sz, 'Norican')
    text(c, 'ZA 2 JAN 2027  ·  RIJ 26  ·  STOEL 60', 300, y+175, 18, colour='#6e5a66', spacing=2)
    return s

if __name__ == "__main__":
  for i, f in enumerate([s1, s2, s3, s4, s5, s6, s7, s8, s9, s10], 1):
    f().write_to_png(f"/home/claude/mock/strip_{i:02d}.png")
