"""Turn Halcyon's ten themes (MIT, github.com/M1ck0/halcyon) into wall_themes JSON files.

Usage: halcyon_to_wall_themes.py <halcyon.yaml from custom_components/halcyon/themes/> <out dir>
Re-run after a Halcyon release to pick up colour changes; review the wall before committing."""
import yaml, json, re, sys
d = yaml.safe_load(open(sys.argv[1]))
GF = 'https://fonts.googleapis.com/css2?family={}:wght@{}&display=swap'
FONTS = {'Figtree': '500;600;700;800', 'JetBrains Mono': '500;600;700;800', 'Nunito': '600;700;800;900', 'Doto': '600;700;800;900', 'Inter': '500;600;700;800'}
INFO = {  # id: (description, weight, events style, colourful nav?, column lines)
 'Modern': ('deep blue-grey, violet accent', '700', 'solid', True, False),
 'Night': ('pure black and dim, for night', '650', 'bar', True, False),
 'Mono': ('off-white and black, butter yellow', '700', 'bar', False, False),
 'Mission': ('hairline frames, lime, all mono type', '600', 'bar', False, True),
 'Tactile': ('soft raised surfaces, orange', '800', 'solid', True, False),
 'Dot': ('white cards, coral, dot-matrix type', '700', 'bar', False, False),
 'Minimal': ('the most space, quiet greys', '600', 'bar', False, False),
 'Condensed': ('tight spacing, nearly square', '700', 'solid', True, True),
 'Glass': ('frosted panels over coloured light', '650', 'bar', True, False),
 'Monochrome': ('black, white and greys only', '700', 'bar', False, False),
}
GLASS_BG = {'light': 'radial-gradient(900px 600px at 15% 10%, rgba(255,170,200,.55), transparent 65%), radial-gradient(1000px 700px at 90% 20%, rgba(140,170,255,.6), transparent 65%), radial-gradient(900px 700px at 50% 110%, rgba(130,220,210,.5), transparent 65%), #e4e8f3 fixed',
            'dark': 'radial-gradient(900px 600px at 15% 10%, rgba(170,60,140,.35), transparent 65%), radial-gradient(1000px 700px at 90% 20%, rgba(60,80,200,.4), transparent 65%), radial-gradient(900px 700px at 50% 110%, rgba(20,140,140,.3), transparent 65%), #0b0e1a fixed'}
def mix(a, b, p): return f'color-mix(in srgb, {a} {p}%, {b})'
for order, (full, t) in enumerate(d.items()):
    n = full.replace('Halcyon ', ''); desc, weight, ev, colour, lines = INFO[n]
    fam = re.match(r'\s*"([^"]+)"', t['halcyon-font']); fam = fam.group(1) if fam and fam.group(1) in FONTS else 'Inter'
    r = float(t['halcyon-round']); px = lambda v: f'{round(v * r)}px'
    out = {'id': 'halcyon-' + n.lower(), 'name': 'Halcyon ' + n, 'order': 100 + order, 'description': desc[0].upper() + desc[1:],
           'credit': 'Colours and shapes from Halcyon by M1ck0 (MIT licence), github.com/M1ck0/halcyon',
           'font': {'family': fam, 'url': GF.format(fam.replace(' ', '+'), FONTS[fam])},
           'shape': {'radius': px(22), 'button_radius': px(999) if r >= 1 else px(14), 'icon_radius': '50%' if r >= .8 else px(12),
                     'column_radius': px(14), 'event_radius': px(10), 'row_radius': px(14),
                     'column_gap': '0px' if lines else ('4px' if n == 'Condensed' else '8px'), 'column_lines': lines, 'weight': weight},
           'events': {'style': ev}}
    modes = t['modes']
    for ours, theirs in (('day', 'light'), ('night', 'dark')):
        m = modes.get(theirs) or modes['dark']        # Night is dark only: same palette both ways
        g = lambda k, dflt=None: m.get(k, t.get(k, dflt))
        acc, on, card = g('halcyon-accent'), g('halcyon-on') or g('halcyon-accent'), g('ha-card-background') or g('halcyon-surface')
        dark = theirs == 'dark' or not modes.get('light')
        bg = GLASS_BG[theirs if modes.get('light') else 'dark'] if n == 'Glass' else g('lovelace-background')
        p = {'bg': bg, 'solid': g('halcyon-surface') if not g('halcyon-surface').startswith('rgba') else g('halcyon-bg'),
             'text': g('halcyon-text'), 'muted': g('halcyon-muted'), 'card': card, 'column': g('halcyon-surface-2'),
             'today': mix(acc, g('halcyon-surface-2'), 22 if dark else 14), 'accent': acc,
             'shadow': g('halcyon-card-shadow') or 'none', 'track': g('halcyon-surface-2') if n != 'Mission' else g('halcyon-line'),
             'button': on, 'button_text': g('halcyon-on-ink') or g('halcyon-ink'),
             'nav_base': card if not colour else ('#000' if dark else card), 'nav_tint': ('78%' if dark else '22%') if colour else '0%',
             'row_tint': '0%' if not colour else ('24%' if dark else '14%'),
             'border_width': g('halcyon-line-width', '1px') if 'inset' not in (g('halcyon-card-shadow') or '') else '0px',
             'border_color': g('ha-card-border-color', 'transparent')}
        if colour and dark: p.update(nav_icon='rgba(255,255,255,.2)', nav_text='#fff')
        if n == 'Night': p.update(nav_tint='40%', nav_text='#c5cad4')
        if n == 'Glass': p['extra'] = {'--ha-card-backdrop-filter': 'blur(22px) saturate(1.4)'}
        out[ours] = p
    json.dump(out, open(f"{sys.argv[2]}/theme-{out['id']}.json", 'w'), indent=2); print(out['id'], fam, out['shape']['radius'])
