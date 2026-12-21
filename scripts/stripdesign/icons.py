from strips import *

def balloon(c, x, y, r, col, label=None, tcol='#ffffff'):
    c.set_source_rgba(*rgb('#8a7a82')); c.set_line_width(2.5)
    c.move_to(x, y+r*1.15); c.curve_to(x-12, y+r*1.8, x+14, y+r*2.3, x-4, y+r*3.2); c.stroke()
    c.save(); c.translate(x, y); c.scale(1, 1.15); c.arc(0, 0, r, 0, 7); c.restore()
    c.set_source_rgba(*rgb(col)); c.fill()
    c.move_to(x-8, y+r*1.15+10); c.line_to(x+8, y+r*1.15+10); c.line_to(x, y+r*1.15-2); c.close_path(); c.fill()
    c.set_source_rgba(1, 1, 1, 0.35); c.save(); c.translate(x-r*0.4, y-r*0.45); c.scale(0.5, 0.8); c.arc(0, 0, r*0.28, 0, 7); c.restore(); c.fill()
    if label: text(c, label, x, y+r*0.38, r*0.95, 'Poppins', tcol, cairo.FONT_WEIGHT_BOLD)

def cake(c, x, y, w, candles=('26', '60')):
    h = w*0.42
    c.set_source_rgba(*rgb('#f7c6d4')); rr(c, x-w/2, y, w, h, 14); c.fill()
    c.set_source_rgba(*rgb('#ffffff'))
    c.move_to(x-w/2, y+12)
    n = 8
    for k in range(n+1):
        px = x-w/2 + k*w/n; c.line_to(px, y+(28 if k % 2 else 10))
    c.line_to(x+w/2, y); c.line_to(x-w/2, y); c.close_path(); c.fill()
    c.set_source_rgba(*rgb('#e2557f')); c.rectangle(x-w/2, y+h*0.62, w, 8); c.fill()
    c.set_source_rgba(*rgb('#2a1424')); rr(c, x-w/2-18, y+h, w+36, 12, 6); c.fill()
    for k, label in enumerate(candles):
        cx = x + (k-0.5)*w*0.38
        col = ['#e2557f', '#1f3a6b'][k]
        text(c, label, cx, y-14, 64, 'Poppins', col, cairo.FONT_WEIGHT_BOLD)
        c.set_source_rgba(*rgb('#2a1424')); c.set_line_width(2); c.move_to(cx, y-80); c.line_to(cx, y-66); c.stroke()
        c.set_source_rgba(*rgb('#ffb000')); c.save(); c.translate(cx, y-92); c.scale(0.6, 1); c.arc(0, 0, 11, 0, 7); c.restore(); c.fill()

def glass(c, x, y, s, ang, col='#f4d27a'):
    c.save(); c.translate(x, y); c.rotate(ang)
    c.set_source_rgba(*rgb(col, 0.95)); c.move_to(-s*0.32, -s); c.line_to(s*0.32, -s); c.line_to(s*0.22, -s*0.25); c.line_to(-s*0.22, -s*0.25); c.close_path(); c.fill()
    c.set_source_rgba(*rgb('#ffffff')); c.set_line_width(4)
    c.move_to(-s*0.34, -s*1.05); c.line_to(-s*0.22, -s*0.2); c.curve_to(-s*0.1, -s*0.05, s*0.1, -s*0.05, s*0.22, -s*0.2); c.line_to(s*0.34, -s*1.05); c.stroke()
    c.move_to(0, -s*0.1); c.line_to(0, s*0.45); c.stroke(); c.move_to(-s*0.22, s*0.45); c.line_to(s*0.22, s*0.45); c.stroke()
    c.restore()

def gift(c, x, y, s, col='#4fb3e8', ribbon='#f4c542'):
    c.set_source_rgba(*rgb(col)); c.rectangle(x-s/2, y-s*0.35, s, s*0.8); c.fill()
    c.set_source_rgba(*rgb(col)); c.rectangle(x-s*0.58, y-s*0.5, s*1.16, s*0.2); c.fill()
    c.set_source_rgba(*rgb(ribbon)); c.rectangle(x-s*0.08, y-s*0.5, s*0.16, s*0.95); c.fill()
    for d in (-1, 1):
        c.save(); c.translate(x+d*s*0.17, y-s*0.62); c.scale(1.4, 0.8); c.arc(0, 0, s*0.12, 0, 7); c.restore(); c.set_line_width(5); c.stroke()

def hat(c, x, y, s, col='#b07ce0'):
    c.set_source_rgba(*rgb(col)); c.move_to(x, y-s); c.line_to(x+s*0.42, y); c.line_to(x-s*0.42, y); c.close_path(); c.fill()
    c.set_source_rgba(1, 1, 1, 0.8); c.set_line_width(5)
    for t in (0.35, 0.65): c.move_to(x-s*0.42*t, y-s*(1-t)); c.line_to(x+s*0.42*t, y-s*(1-t)); c.stroke()
    c.set_source_rgba(*rgb('#f4c542')); c.arc(x, y-s, s*0.1, 0, 7); c.fill()

def star(c, x, y, r, col='#f4c542'):
    c.set_source_rgba(*rgb(col)); c.move_to(x, y-r)
    for k in range(1, 10):
        a = -math.pi/2 + k*math.pi/5; rad = r if k % 2 == 0 else r*0.45
        c.line_to(x+rad*math.cos(a), y+rad*math.sin(a))
    c.close_path(); c.fill()

def names_bottom(c, y, ink='#2a1424', sub='#7a6a72'):
    sz = fit(c, NAMES, 'Norican', 520, 58); text(c, NAMES, 300, y, sz, 'Norican', ink)
    text(c, DATE, 300, y+44, 22, colour=sub)

# 11 taart bovenaan met kaarsjes 26 en 60
def s11():
    s, c = new(600); c.set_source_rgba(*rgb('#ffffff')); c.paint()
    cake(c, 300, 175, 300)
    end = stack(c, 30, 330, 540, 300, 4, 16)
    names_bottom(c, end+90)
    return s
# 12 cijferballonnen
def s12():
    s, c = new(600); c.set_source_rgba(*rgb('#eef7fd')); c.paint()
    balloon(c, 190, 120, 82, '#ff6f9c', '26'); balloon(c, 410, 110, 82, '#2f5aa8', '60')
    balloon(c, 300, 90, 40, '#f4c542'); balloon(c, 70, 140, 30, '#7ed37a'); balloon(c, 535, 150, 30, '#b07ce0')
    end = stack(c, 30, 400, 540, 400, 3, 18)
    names_bottom(c, end+95, '#1f3a6b')
    return s
# 13 proost: glazen onderaan
def s13():
    s, c = new(600); c.set_source_rgba(*rgb('#1c1530')); c.paint()
    rnd = random.Random(3)
    for _ in range(26): star(c, rnd.random()*600, rnd.choice([rnd.random()*24+6, 1600+rnd.random()*190]), 4+rnd.random()*6, '#f4d27a')
    end = stack(c, 26, 40, 548, 350, 4, 16)
    glass(c, 262, end+125, 80, -0.25); glass(c, 338, end+125, 80, 0.25)
    for k in range(5): star(c, 300+(k-2)*22, end+40-abs(k-2)*8, 6, '#ffffff')
    sz = fit(c, NAMES, 'Norican', 520, 52); text(c, NAMES, 300, end+235, sz, 'Norican', '#f4d27a')
    text(c, 'PROOST!  ·  2 JANUARI 2027', 300, end+275, 18, colour='#cfc6e0', spacing=3)
    return s
# 14 icoontjes tussen de foto's
def s14():
    s, c = new(600); c.set_source_rgba(*rgb('#fffaf5')); c.paint()
    ph = 330; gap = 74; top = 30
    for i in range(4): photo(c, 30, top+i*(ph+gap), 540, ph, i)
    icons = [lambda x, y: cake_small(c, x, y), lambda x, y: gift(c, x, y+6, 40), lambda x, y: hat(c, x, y+22, 50)]
    for i in range(3):
        y = top + (i+1)*ph + i*gap + gap/2
        c.set_source_rgba(*rgb('#e8d9de')); c.rectangle(60, y, 170, 2); c.rectangle(370, y, 170, 2); c.fill()
        icons[i](300, y)
    end = top + 4*ph + 3*gap
    names_bottom(c, end+95)
    return s
def cake_small(c, x, y):
    c.set_source_rgba(*rgb('#f7c6d4')); rr(c, x-30, y-8, 60, 30, 6); c.fill()
    c.set_source_rgba(*rgb('#e2557f')); c.rectangle(x-30, y+6, 60, 5); c.fill()
    for dx in (-12, 0, 12):
        c.set_source_rgba(*rgb('#4fb3e8')); c.rectangle(x+dx-2, y-24, 4, 16); c.fill()
        c.set_source_rgba(*rgb('#ffb000')); c.arc(x+dx, y-29, 4, 0, 7); c.fill()
# 15 vlaggenlijn bovenaan
def s15():
    s, c = new(600); c.set_source_rgba(*rgb('#ffffff')); c.paint()
    cols = ['#ff6f9c', '#f4c542', '#4fb3e8', '#7ed37a', '#b07ce0']
    letters = 'HOERA!'
    c.set_source_rgba(*rgb('#8a7a82')); c.set_line_width(3); c.move_to(0, 40); c.curve_to(200, 110, 400, 110, 600, 40); c.stroke()
    for k, ch in enumerate(letters):
        t = (k+0.5)/len(letters); x = 600*t; y = 40 + 4*70*t*(1-t)*0.95*1.0 + 0
        y = (1-t)**3*40 + 3*(1-t)**2*t*110 + 3*(1-t)*t**2*110 + t**3*40
        c.set_source_rgba(*rgb(cols[k % 5])); c.move_to(x-40, y); c.line_to(x+40, y); c.line_to(x, y+92); c.close_path(); c.fill()
        text(c, ch, x, y+46, 36, 'Poppins', '#ffffff', cairo.FONT_WEIGHT_BOLD)
    end = stack(c, 30, 210, 540, 336, 4, 16)
    names_bottom(c, end+100)
    for x, col in ((50, '#f4c542'), (550, '#ff6f9c')): star(c, x, end+80, 14, col)
    return s

if __name__ == '__main__':
 for i, f in [(11, s11), (12, s12), (13, s13), (14, s14), (15, s15)]:
    f().write_to_png(f'/home/claude/mock/strip_{i:02d}.png')
print('ok')
