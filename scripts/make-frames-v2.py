"""the ten strip designs that were chosen, as frames for the booth.

each frame is a 600 x 1800 png (a standard 2x6 strip) with four transparent
windows of 564 x 388 and 18 px borders, and one band above or below holding the
decoration and the names. the names and dates are drawn into the art, in each
design's own font, so the booth draws no caption of its own.

needs the fonts in ~/.fonts (see scripts/stripdesign/fonts.txt), then:
    python3 scripts/make-frames-v2.py
"""
import json, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), 'stripdesign'))
import strips
strips.CUT['on'] = True
import design

OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'frames')
# id, name in the booth, drawing, where the band is, names line, date (None: no
# room for one), ink for anything the booth writes on top (nothing, normally)
CHOSEN = [
    ('klassiek', 'klassiek', design.s01, 'bottom', None, '2 januari 2027', '#2a1424'),
    ('confetti', 'confetti', design.s03, 'bottom', None, "za 2 jan '27", '#2a1424'),
    ('taart', 'taart', design.s04, 'top', 'Femke & Tom', None, '#2a1424'),
    ('cijferballonnen', 'ballonnen 26 60', design.s05, 'top', 'Femke & Tom', None, '#1f3a6b'),
    ('vlaggenlijn', 'vlaggenlijn', design.s06, 'top', None, None, '#2a1424'),
    ('discobal', 'discobal', design.s08, 'top', None, None, '#ff9ad5'),
    ('bubbels', 'bubbels', design.s09, 'bottom', None, None, '#7a5a16'),
    ('ballonnen', 'ballonnen', design.s10, 'bottom', None, None, '#1f3a6b'),
    ('feesthoedjes', 'feesthoedjes', design.s11, 'top', 'Femke & Tom', None, '#2a1424'),
    ('cijferkaarsen', 'kaarsjes 26 60', design.s12, 'top', 'Femke & Tom', None, '#2a1424'),
]

B, PW, PH = design.B, design.PW, design.PH

for name in os.listdir(OUT):
    if name.endswith('.png'):
        os.remove(os.path.join(OUT, name))

items = []
for id_, name, draw, where, label, date, ink in CHOSEN:
    design.OVERRIDE.clear()
    if label: design.OVERRIDE['label'] = label
    if date: design.OVERRIDE['date'] = date
    else: design.OVERRIDE['nodate'] = True
    surface = draw()
    surface.write_to_png(os.path.join(OUT, f'{id_}.png'))
    top, _band = design.layout(where)
    items.append({
        'id': id_, 'name': name, 'kind': 'strip', 'src': f'/frames/{id_}.png', 'background': None, 'ink': ink,
        'art': {'left': 0, 'top': 0, 'width': 600, 'height': 1800, 'source': {'width': 600, 'height': 1800}, 'bleedTop': 0},
        'windows': [{'x': B, 'y': top + i*(PH + B), 'width': PW, 'height': PH} for i in range(4)],
        'caption': None,
        'band': where,
    })
with open(os.path.join(OUT, 'manifest.json'), 'w') as f:
    json.dump({'items': items}, f, indent=2)
    f.write('\n')
print('frames:', ', '.join(i['id'] for i in items))
