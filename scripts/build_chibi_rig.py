#!/usr/bin/env python3
"""
Deterministic Pixel-Aligned Commercial Chibi Live2D Rig Extractor
Processes Nano Banana 3 chroma-keyed RGBA layers + master front sheet into
44 tightly-cropped RGBA part textures + public/model/rig.json + visual QA sheets.
"""

import json
import math
import os
import shutil
from collections import deque
from PIL import Image, ImageDraw, ImageFilter

ART_DIR = '/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/834e8265-dbca-48c5-b6bc-e524c01a4968'
RAW_DIR = os.path.join(ART_DIR, 'scratch', 'nb3_rgba')
SCRATCH_DIR = os.path.join(ART_DIR, 'scratch')
PROJ_DIR = '/home/antigravity/chibi-live2d-studio'
OUT_MODEL_DIR = os.path.join(PROJ_DIR, 'public', 'model')
OUT_PARTS_DIR = os.path.join(OUT_MODEL_DIR, 'parts')

os.makedirs(OUT_PARTS_DIR, exist_ok=True)
for fn in os.listdir(OUT_PARTS_DIR):
    if fn.endswith('.png'):
        os.unlink(os.path.join(OUT_PARTS_DIR, fn))


def load_rgba(name):
    return Image.open(os.path.join(RAW_DIR, f'{name}.png')).convert('RGBA')


def new_empty(w, h):
    return Image.new('RGBA', (w, h), (0, 0, 0, 0))


def find_bbox(im, alpha_thresh=8):
    w, h = im.size
    px = im.load()
    minx, miny, maxx, maxy = w, h, -1, -1
    for y in range(h):
        for x in range(w):
            if px[x, y][3] > alpha_thresh:
                if x < minx:
                    minx = x
                if x > maxx:
                    maxx = x
                if y < miny:
                    miny = y
                if y > maxy:
                    maxy = y
    if maxx < minx:
        return {'x': 0, 'y': 0, 'w': 1, 'h': 1}
    return {'x': minx, 'y': miny, 'w': maxx - minx + 1, 'h': maxy - miny + 1}


def crop_and_save(im, part_id, pad=8):
    w, h = im.size
    raw_box = find_bbox(im, 6)
    x0 = max(0, raw_box['x'] - pad)
    y0 = max(0, raw_box['y'] - pad)
    x1 = min(w - 1, raw_box['x'] + raw_box['w'] - 1 + pad)
    y1 = min(h - 1, raw_box['y'] + raw_box['h'] - 1 + pad)
    cw, ch = x1 - x0 + 1, y1 - y0 + 1
    cropped = im.crop((x0, y0, x1 + 1, y1 + 1))
    out_path = os.path.join(OUT_PARTS_DIR, f'{part_id}.png')
    cropped.save(out_path)
    return {
        'src': f'./model/parts/{part_id}.png',
        'bounds': {'x': x0, 'y': y0, 'w': cw, 'h': ch},
        'rawBox': raw_box,
    }


def filter_copy(src, fn):
    w, h = src.size
    out = new_empty(w, h)
    spx = src.load()
    opx = out.load()
    for y in range(h):
        for x in range(w):
            r, g, b, a = spx[x, y]
            if a == 0:
                continue
            res = fn(x, y, r, g, b, a)
            if res is True:
                opx[x, y] = (r, g, b, a)
            elif isinstance(res, tuple):
                opx[x, y] = res
    return out


def point_in_poly(x, y, poly):
    inside = False
    n = len(poly)
    j = n - 1
    for i in range(n):
        xi, yi = poly[i]
        xj, yj = poly[j]
        if ((yi > y) != (yj > y)) and (x < (xj - xi) * (y - yi) / (yj - yi + 1e-9) + xi):
            inside = not inside
        j = i
    return inside


def star4_polygon(cx, cy, r_out_x, r_out_y, r_in, rot_deg=0.0):
    """Build a curved-like 8-vertex 4-pointed star polygon."""
    pts = []
    rad0 = math.radians(rot_deg)
    for k in range(8):
        ang = rad0 + k * math.pi / 4.0
        if k % 2 == 0:
            # Cardinal tip
            c, s = math.cos(ang), math.sin(ang)
            pts.append((cx + c * r_out_x, cy + s * r_out_y))
        else:
            c, s = math.cos(ang), math.sin(ang)
            pts.append((cx + c * r_in, cy + s * r_in))
    return pts


def extract_hood_ears_and_stars(master, bangs_buns):
    """
    Surgically extract:
      - star_hairpin (dual iridescent 4-pointed star hairpins on viewer-right)
      - hood_main (blue cat-ear hood dome + white cat-face emblem, cleanly filled behind star_hairpin)
      - cat_ear_R & cat_ear_L (left & right plush cat ears with extended base tucked behind hood_main)
    """
    w, h = master.size
    mpx = master.load()
    bpx = bangs_buns.load()

    # 1) Measure exact bottom rim of hood using bangs_buns top profile
    # For each x, find first opaque pixel of bangs_buns (where hood overlaps bangs/buns)
    rim_y = [485] * w
    for x in range(w):
        top = None
        for y in range(385, 560):
            if bpx[x, y][3] > 120:
                top = y
                break
        if top is not None:
            rim_y[x] = top
        else:
            # Smooth continuation outside bangs/buns width
            if x < 160:
                rim_y[x] = 502
            elif x > 710:
                rim_y[x] = 502
            else:
                rim_y[x] = 480

    # Smooth rim_y slightly & shift down +5px so we capture the full dark-indigo hood rim outline cleanly
    smooth_rim = [0] * w
    for x in range(w):
        vals = [rim_y[min(w - 1, max(0, x + d))] for d in range(-6, 7)]
        smooth_rim[x] = int(round(sum(vals) / len(vals)))

    # 2) Build exact masks for big & small 4-point star hairpins
    # Verified from master_grid.png:
    # Big star: center ~(614, 416), tips: top (614, 336), bottom (616, 498), left (538, 414), right (689, 417)
    # Small star: center ~(571, 469), tips: top (571, 429), bottom (571, 509), left (533, 468), right (606, 469)
    big_star_poly = [
        (614, 336), (636, 392), (691, 416), (636, 439),
        (615, 499), (591, 439), (536, 414), (591, 392),
    ]
    small_star_poly = [
        (571, 428), (583, 456), (608, 469), (583, 482),
        (571, 510), (558, 482), (532, 468), (558, 456),
    ]

    # Rasterize star mask with gentle 4px supersampled anti-aliasing + outline snapping
    star_mask_im = Image.new('L', (w, h), 0)
    sdraw = ImageDraw.Draw(star_mask_im)
    sdraw.polygon(big_star_poly, fill=255)
    sdraw.polygon(small_star_poly, fill=255)
    smpx = star_mask_im.load()

    # Refine star mask: keep pixels inside polygon that belong to the gold/white/pastel star or its dark outline
    star_hairpin = new_empty(w, h)
    spx = star_hairpin.load()
    star_region = bytearray(w * h)
    for y in range(330, 515):
        for x in range(528, 696):
            if smpx[x, y] > 0:
                r, g, b, a = mpx[x, y]
                if a < 10:
                    continue
                # Exclude pure periwinkle hood blue outside the gold rim
                is_hood_blue = (b > 170 and b - r > 52 and g > 105 and g < 175 and r < 145)
                if not is_hood_blue:
                    star_region[y * w + x] = 1
                    spx[x, y] = (r, g, b, a)

    # Dilate star_region by 2px into dark-indigo outline pixels so the star's outer border is super crisp
    for _ in range(2):
        add = []
        for y in range(332, 513):
            for x in range(530, 694):
                if star_region[y * w + x]:
                    continue
                r, g, b, a = mpx[x, y]
                lum = 0.299 * r + 0.587 * g + 0.114 * b
                if a > 40 and lum < 110:
                    if any(star_region[(y + dy) * w + (x + dx)] for dx, dy in ((-1, 0), (1, 0), (0, -1), (0, 1))):
                        add.append((x, y, r, g, b, a))
        for x, y, r, g, b, a in add:
            star_region[y * w + x] = 1
            spx[x, y] = (r, g, b, a)

    # 3) Build full hood silhouette (above smooth_rim curve, cleanly excluding hair/buns below)
    # Note: on the left (x=120..220) and right (x=640..735) the hood brim extends down to y~492
    # while bangs/buns sit right under it. Follow the dark-indigo bottom border of the hood!
    hood_full = new_empty(w, h)
    hfpx = hood_full.load()

    # Exact smooth hood bottom curve sampled from master_grid.png:
    # (120, 488), (150, 474), (200, 464), (260, 444), (320, 422), (380, 412), (432, 408),
    # (484, 412), (544, 422), (604, 444), (664, 464), (714, 474), (744, 488)
    ctrl_pts = [
        (90, 500), (125, 494), (152, 486), (188, 472), (230, 464),
        (278, 440), (330, 422), (385, 412), (432, 408),
        (479, 412), (534, 422), (586, 440), (634, 460),
        (676, 470), (714, 484), (744, 494), (780, 500),
    ]

    def hood_bottom_y(x):
        for i in range(len(ctrl_pts) - 1):
            x0, y0 = ctrl_pts[i]
            x1, y1 = ctrl_pts[i + 1]
            if x0 <= x <= x1:
                t = (x - x0) / (x1 - x0)
                return y0 + t * (y1 - y0)
        return 495.0

    for y in range(118, 505):
        for x in range(100, 765):
            r, g, b, a = mpx[x, y]
            if a < 10:
                continue
            by = hood_bottom_y(x)
            if y <= by - 2:
                hfpx[x, y] = (r, g, b, a)
            elif y <= by + 3:
                # Feather bottom edge slightly if it's not dark outline
                lum = 0.299 * r + 0.587 * g + 0.114 * b
                if lum < 115:
                    hfpx[x, y] = (r, g, b, a)
                else:
                    fade = max(0.0, 1.0 - (y - (by - 2)) / 5.0)
                    hfpx[x, y] = (r, g, b, int(round(a * fade)))

    # 4) Inpaint the flat periwinkle-blue hood cleanly behind star_hairpin inside hood_full!
    # Notice: below y=455 on the right, the hood rim curves through (586,440)->(634,460)->(676,470).
    # For pixels inside star_region that are inside the hood silhouette (y <= hood_bottom_y(x)),
    # fill with clean cel-shaded periwinkle blue sampled horizontally from the left side of the hood (symmetric!)
    for y in range(335, 495):
        for x in range(532, 694):
            if not star_region[y * w + x]:
                continue
            by = hood_bottom_y(x)
            if y > by + 1:
                # Below hood rim: transparent on hood_full!
                hfpx[x, y] = (0, 0, 0, 0)
                continue
            # Mirror x across center line 432 to get exact matching cel-shaded hood blue & outline!
            mx = int(round(2 * 432 - x))
            if 0 <= mx < w:
                mr, mg, mb, ma = hfpx[mx, y]
                if ma > 80:
                    hfpx[x, y] = (mr, mg, mb, ma)
                else:
                    # Fallback smooth periwinkle blue if near right edge
                    hfpx[x, y] = (116, 134, 224, 255)
            # Draw crisp dark-indigo rim line along y = by - 5 .. by
            if abs(y - (by - 3)) <= 3.2:
                hfpx[x, y] = (24, 10, 92, 255)

    # 5) Split cat_ear_R (left) and cat_ear_L (right) BEHIND hood_main!
    # Look at master_grid.png: the hood dome top arch between the ears is at y=224 (x=432)
    # curving smoothly down-outward along ellipse: cx=432, cy=410, rx=268, ry=185
    # Inside that dome ellipse -> hood_main; outside/above that dome ellipse -> cat_ear_R / cat_ear_L!
    # Extend cat_ear_R and cat_ear_L ~28px deeper INTO the dome ellipse so when ears bounce/rotate behind hood_main,
    # there is NEVER a seam or gap!
    hood_main = new_empty(w, h)
    cat_ear_R = new_empty(w, h)
    cat_ear_L = new_empty(w, h)
    hmpx = hood_main.load()
    erpx = cat_ear_R.load()
    elpx = cat_ear_L.load()

    dome_cx, dome_cy = 432.0, 418.0
    dome_rx, dome_ry = 262.0, 196.0  # top at y = 418 - 196 = 222!

    for y in range(118, 505):
        for x in range(100, 765):
            r, g, b, a = hfpx[x, y]
            if a == 0:
                continue
            # Normalized radius from hood dome center
            nx = (x - dome_cx) / dome_rx
            ny = (y - dome_cy) / dome_ry
            d = math.hypot(nx, ny)
            # Below y=360 or inside the upper dome curve -> belongs to hood_main
            in_dome = (y >= 355) or (d <= 1.00)
            if in_dome:
                hmpx[x, y] = (r, g, b, a)
                # Subtle dark-indigo inner dome cap line along d in [0.97..1.00] on upper sides
                # (already exists in the center arch; keep natural periwinkle shading on ear joins!)
            else:
                # Feather into hood_main slightly (d in 1.00..1.03)
                if d <= 1.03:
                    fade = max(0.0, 1.0 - (d - 1.00) / 0.03)
                    hmpx[x, y] = (r, g, b, int(round(a * fade)))

            # Cat ears: anything outside d > 0.72 and y < 385 (deep overlap tucked behind hood_main!)
            if y < 385 and d > 0.72 and (x < 410 or x > 454):
                # Softly fade inner tucked base from d=0.84 down to d=0.72
                ear_a = a
                if d < 0.84:
                    ear_a = int(round(a * max(0.0, (d - 0.72) / 0.12)))
                if x < 432:
                    erpx[x, y] = (r, g, b, ear_a)
                else:
                    elpx[x, y] = (r, g, b, ear_a)

    return hood_main, cat_ear_R, cat_ear_L, star_hairpin


def extract_cat_mouth_closed(master):
    """Extract the crisp original cute 'ω' cat mouth directly from master_front."""
    w, h = master.size
    mpx = master.load()
    out = new_empty(w, h)
    opx = out.load()

    # Sample smooth skin right around mouth
    sr = sg = sb = sc = 0
    for y in range(606, 613):
        for x in range(405, 455):
            r, g, b, a = mpx[x, y]
            sr += r
            sg += g
            sb += b
            sc += 1
    skin_r, skin_g, skin_b = sr / sc, sg / sc, sb / sc

    for y in range(611, 632):
        for x in range(403, 459):
            r, g, b, a = mpx[x, y]
            diff = abs(r - skin_r) + abs(g - skin_g) + abs(b - skin_b)
            if diff > 14:
                alpha = min(255, int(round((diff - 10) * 5.8)))
                # Slightly deepen subtle coral-brown stroke so it stays crisp over face_base
                dr = max(0, int(round(r * 0.94)))
                dg = max(0, int(round(g * 0.90)))
                db = max(0, int(round(b * 0.90)))
                opx[x, y] = (dr, dg, db, alpha)
    return out


def split_heterochromia_eye(feat, x_min, x_max, y_min, y_max, mode='pink'):
    """
    Commercial 7-layer Eye Jelly separation tailored for heterochromia chibi eyes:
      - mode='pink'  (viewer-left eye_R: magenta-pink iris)
      - mode='amber' (viewer-right eye_L: golden-amber iris)
    """
    w, h = feat.size
    fpx = feat.load()

    # Locate iris pixels by hue
    sum_x = sum_y = cnt = 0
    imin_x, imax_x, imin_y, imax_y = w, 0, h, 0
    for y in range(y_min, y_max + 1):
        for x in range(x_min, x_max + 1):
            r, g, b, a = fpx[x, y]
            if a < 120:
                continue
            if mode == 'pink':
                is_iris_col = (r > 130 and r - g > 28 and b > 85) or (r > 170 and b > 140 and r - g > 18)
            else:
                is_iris_col = (r > 145 and g > 85 and r - b > 45)
            if is_iris_col:
                sum_x += x
                sum_y += y
                cnt += 1
                imin_x = min(imin_x, x)
                imax_x = max(imax_x, x)
                imin_y = min(imin_y, y)
                imax_y = max(imax_y, y)

    cx = sum_x / cnt if cnt > 0 else (x_min + x_max) / 2.0
    cy = sum_y / cnt if cnt > 0 else (y_min + y_max) / 2.0
    rx = max(24.0, (imax_x - imin_x) * 0.52)
    ry = max(26.0, (imax_y - imin_y) * 0.54)

    is_lash = bytearray(w * h)
    is_crease = bytearray(w * h)
    is_interior = bytearray(w * h)

    for y in range(y_min, y_max + 1):
        for x in range(x_min, x_max + 1):
            r, g, b, a = fpx[x, y]
            if a < 18:
                continue
            lum = 0.299 * r + 0.587 * g + 0.114 * b
            dx = (x - cx) / rx
            dy = (y - cy) / ry
            d_iris = math.hypot(dx, dy)

            # Warm thin eyelid crease hovering above upper lash
            is_warm_crease = (y <= cy - ry * 1.15 and lum > 85 and lum < 235)
            # Thick dark upper lash / outer corner / thin lower lash
            is_dark_lash = (
                (lum < 58 and d_iris > 0.72)
                or (y < cy - ry * 0.82 and lum < 135)
                or (d_iris > 1.08 and lum < 165)
                or (y > cy + ry * 0.94 and lum < 155)
            )
            if is_warm_crease:
                is_crease[y * w + x] = 1
            elif is_dark_lash:
                is_lash[y * w + x] = 1
            else:
                is_interior[y * w + x] = 1

    sclera = new_empty(w, h)
    iris = new_empty(w, h)
    hl_main = new_empty(w, h)
    hl_sub = new_empty(w, h)
    lashes_upper = new_empty(w, h)
    lashes_lower = new_empty(w, h)
    crease = new_empty(w, h)

    sc_px = sclera.load()
    ir_px = iris.load()
    hm_px = hl_main.load()
    hs_px = hl_sub.load()
    lu_px = lashes_upper.load()
    ll_px = lashes_lower.load()
    cr_px = crease.load()

    # Build smooth shaded sclera spanning interior columns
    col_top = [9999] * w
    col_bot = [-1] * w
    for y in range(y_min, y_max + 1):
        for x in range(x_min, x_max + 1):
            if is_interior[y * w + x]:
                if y < col_top[x]:
                    col_top[x] = y
                if y > col_bot[x]:
                    col_bot[x] = y

    for x in range(x_min, x_max + 1):
        if col_bot[x] < col_top[x]:
            continue
        top_y = max(y_min, col_top[x] - 2)
        bot_y = min(y_max, col_bot[x] + 1)
        span = max(1, bot_y - top_y)
        for y in range(top_y, bot_y + 1):
            t = (y - top_y) / span
            shadow = max(0.0, 1.0 - t / 0.36)
            sr = int(round(253 - shadow * 26))
            sg = int(round(252 - shadow * 24))
            sb = int(round(255 - shadow * 10))
            sa = 210 if y == top_y else (215 if y == bot_y else 255)
            sc_px[x, y] = (sr, sg, sb, sa)

    # Separate lashes, crease, iris, main glossy highlight, sub glossy sparkle
    for y in range(y_min, y_max + 1):
        for x in range(x_min, x_max + 1):
            r, g, b, a = fpx[x, y]
            if a < 12:
                continue
            if is_crease[y * w + x]:
                cr_px[x, y] = (r, g, b, a)
                continue
            if is_lash[y * w + x]:
                if y >= cy + ry * 0.72:
                    ll_px[x, y] = (r, g, b, a)
                else:
                    lu_px[x, y] = (r, g, b, a)
                continue

            dx = (x - cx) / (rx * 1.08)
            dy = (y - cy) / (ry * 1.08)
            d = math.hypot(dx, dy)
            if d > 1.06:
                continue

            edge_fade = 1.0 if d < 0.94 else max(0.0, (1.06 - d) / 0.12)
            lum = 0.299 * r + 0.587 * g + 0.114 * b
            sat = max(r, g, b) - min(r, g, b)

            # Main glossy top/center white highlights inside iris
            is_main_hl = d < 0.88 and lum > 224 and sat < 58 and y < cy + ry * 0.42
            # Lower crescent glow / sub-highlight
            is_sub_hl = (
                d < 0.88
                and y >= cy + ry * 0.24
                and lum > 205
                and (r > 220 and (b > 175 if mode == 'pink' else g > 175))
            )

            ea = int(round(a * edge_fade))
            if is_main_hl:
                hm_px[x, y] = (r, g, b, ea)
                # Fill underneath iris with rich matching base tone so jelly bounce never leaves a hole!
                t_y = max(0.0, min(1.0, (y - (cy - ry)) / (2.0 * ry)))
                if mode == 'pink':
                    ir_px[x, y] = (int(155 + t_y * 78), int(48 + t_y * 72), int(125 + t_y * 65), ea)
                else:
                    ir_px[x, y] = (int(195 + t_y * 55), int(115 + t_y * 85), int(32 + t_y * 55), ea)
            elif is_sub_hl:
                hs_px[x, y] = (r, g, b, int(round(ea * 0.82)))
                if mode == 'pink':
                    ir_px[x, y] = (int(r * 0.72 + 235 * 0.28), int(g * 0.62 + 115 * 0.38), int(b * 0.75 + 185 * 0.25), ea)
                else:
                    ir_px[x, y] = (int(r * 0.78 + 245 * 0.22), int(g * 0.70 + 178 * 0.30), int(b * 0.55 + 65 * 0.45), ea)
            else:
                ir_px[x, y] = (r, g, b, ea)

    return {
        'sclera': sclera,
        'iris': iris,
        'hl_main': hl_main,
        'hl_sub': hl_sub,
        'lashes_upper': lashes_upper,
        'lashes_lower': lashes_lower,
        'crease': crease,
        'center': [cx / w, cy / h],
        'center_px': (cx, cy),
        'radii': (rx, ry),
    }


def split_open_mouth(expr_alt):
    """Split open smiling mouth from nb3_expr_alt into cavity, teeth, tongue, lip_open."""
    w, h = expr_alt.size
    epx = expr_alt.load()
    cavity = new_empty(w, h)
    teeth = new_empty(w, h)
    tongue = new_empty(w, h)
    lip_open = new_empty(w, h)

    cpx = cavity.load()
    tpx = teeth.load()
    gpx = tongue.load()
    lpx = lip_open.load()

    for y in range(592, 654):
        for x in range(388, 472):
            r, g, b, a = epx[x, y]
            if a < 18:
                continue
            lum = 0.299 * r + 0.587 * g + 0.114 * b
            is_outline = lum < 105
            is_teeth = (not is_outline) and lum > 205 and abs(r - b) < 35 and y <= 616
            is_tongue = (not is_outline) and (not is_teeth) and r > 185 and g > 110 and y >= 618

            if is_outline:
                lpx[x, y] = (r, g, b, a)
                cpx[x, y] = (145, 58, 76, int(round(a * 0.92)))
            else:
                cpx[x, y] = (158, 62, 82, a)
                if is_teeth:
                    tpx[x, y] = (min(255, r + 4), min(255, g + 4), min(255, b + 6), a)
                elif is_tongue:
                    gpx[x, y] = (r, g, b, a)
                else:
                    cpx[x, y] = (r, g, b, a)
    return cavity, teeth, tongue, lip_open


def render_supersampled_pout_mouth(w, h, mcx, mcy):
    """Render a crisp 4x supersampled anime O/U rounded pout mouth matching exact character style."""
    ss = 4
    box = 64
    canvas = Image.new('RGBA', (box * ss, box * ss), (0, 0, 0, 0))
    draw = ImageDraw.Draw(canvas)
    c = (box * ss) // 2
    rx, ry = 13 * ss, 11 * ss
    # Outer dark-brown-indigo anime lip outline
    draw.ellipse([c - rx - 3 * ss, c - ry - 3 * ss, c + rx + 3 * ss, c + ry + 3 * ss], fill=(72, 34, 58, 255))
    # Deep berry inner mouth cavity
    draw.ellipse([c - rx, c - ry, c + rx, c + ry], fill=(168, 66, 92, 255))
    # Soft coral lower tongue glow
    draw.ellipse([c - int(rx * 0.78), c - int(ry * 0.15), c + int(rx * 0.78), c + int(ry * 0.98)], fill=(238, 128, 146, 255))
    # Cute glossy highlight dot
    draw.ellipse([c - int(rx * 0.42), c - int(ry * 0.55), c - int(rx * 0.08), c - int(ry * 0.22)], fill=(255, 224, 232, 210))

    small = canvas.resize((box, box), Image.Resampling.LANCZOS)
    out = new_empty(w, h)
    out.alpha_composite(small, (int(round(mcx - box / 2)), int(round(mcy - box / 2))))
    return out


def render_supersampled_starry_eye(w, h, ecx, ecy, tint='pink'):
    """Render a crisp 4x supersampled iridescent 4-pointed star sparkle overlay matching her star hairpins."""
    ss = 4
    box = 96
    canvas = Image.new('RGBA', (box * ss, box * ss), (0, 0, 0, 0))
    draw = ImageDraw.Draw(canvas)
    c = (box * ss) // 2

    # Soft glowing outer aura
    glow_col = (255, 210, 245, 115) if tint == 'pink' else (255, 238, 175, 115)
    draw.ellipse([c - 24 * ss, c - 24 * ss, c + 24 * ss, c + 24 * ss], fill=glow_col)
    canvas = canvas.filter(ImageFilter.GaussianBlur(radius=4 * ss))
    draw = ImageDraw.Draw(canvas)

    # Outer gold-pastel 4-point star
    outer_pts = star4_polygon(c, c, 24 * ss, 26 * ss, 7 * ss)
    outer_col = (255, 220, 120, 245) if tint == 'pink' else (255, 246, 170, 245)
    draw.polygon(outer_pts, fill=outer_col)

    # Inner pure sparkling white 4-point star
    inner_pts = star4_polygon(c, c, 19 * ss, 21 * ss, 5 * ss)
    draw.polygon(inner_pts, fill=(255, 255, 255, 255))

    # Companion mini sparkle stars
    mini1 = star4_polygon(c - 17 * ss, c - 14 * ss, 7 * ss, 8 * ss, 2.2 * ss)
    mini2 = star4_polygon(c + 16 * ss, c + 15 * ss, 6 * ss, 7 * ss, 2.0 * ss)
    draw.polygon(mini1, fill=(255, 255, 255, 240))
    draw.polygon(mini2, fill=(255, 242, 196, 235))

    small = canvas.resize((box, box), Image.Resampling.LANCZOS)
    out = new_empty(w, h)
    out.alpha_composite(small, (int(round(ecx - box / 2)), int(round(ecy - box / 2))))
    return out


def build_neck_shadow(body_inner):
    """Build soft chin-cast shadow clipped onto body_inner."""
    w, h = body_inner.size
    bpx = body_inner.load()
    out = new_empty(w, h)
    opx = out.load()
    ncx, ncy, nrx, nry = 432.0, 655.0, 42.0, 24.0
    for y in range(int(ncy - 28), int(ncy + 30)):
        for x in range(int(ncx - 48), int(ncx + 48)):
            r, g, b, a = bpx[x, y]
            if a < 100:
                continue
            d = math.hypot((x - ncx) / nrx, (y - ncy) / nry)
            if d < 1.0:
                falloff = (1.0 - d) ** 1.5
                opx[x, y] = (115, 76, 132, int(round(falloff * 115)))
    return out


def split_skirt_and_body(body_inner):
    """
    Separate the flared starry dress skirt + white frills (`skirt_pleated`, y=755..948)
    from `body_inner` while keeping the torso/legs/boots intact on `body_inner` so cloth sway
    moves the skirt without exposing holes behind the skirt hem!
    """
    w, h = body_inner.size
    skirt = filter_copy(body_inner, lambda x, y, r, g, b, a: (
        y >= 762 and y <= 942 and (
            # Soft feather at top waist seam y=762..778
            (r, g, b, int(round(a * min(1.0, (y - 762) / 16.0))))
            if y < 778 else True
        )
    ))
    # Remove thighs/legs from skirt below the white frill contour (y > 905 and skin-colored!)
    spx = skirt.load()
    for y in range(885, 945):
        for x in range(300, 565):
            r, g, b, a = spx[x, y]
            if a == 0:
                continue
            # Peach leg skin has high R, warm G, lower B; white frill has high B (>225) and low R-B (<18)
            is_leg_skin = (r > 215 and b < 220 and (r - b) > 18 and y > 895)
            is_sock_below = (y > 930)
            if is_leg_skin or is_sock_below:
                spx[x, y] = (0, 0, 0, 0)
    return skirt


def split_cape_upper_lower(cape_torso):
    """
    Split cape cleanly into:
      - cape_lower (z behind arms/hands so cuffs & hands sit naturally in front of the flared lower cape!)
      - cape_collar (upper shoulder cape + gold/brown buckle sitting in front of shoulders & upper sleeves!)
    """
    w, h = cape_torso.size
    # In master_grid.png, the upper cape shoulder flap edge curves gently down from y=755 at center to y=788 on sides
    def flap_split_y(x):
        dist = abs(x - 432)
        return 752 + min(42, dist * 0.20)

    cape_collar = new_empty(w, h)
    cape_lower = new_empty(w, h)
    cpx = cape_torso.load()
    upx = cape_collar.load()
    lpx = cape_lower.load()

    for y in range(h):
        for x in range(w):
            r, g, b, a = cpx[x, y]
            if a == 0:
                continue
            sy = flap_split_y(x)
            # Upper shoulder cape & clasp (with 12px soft feather overlap at bottom)
            if y <= sy:
                upx[x, y] = (r, g, b, a)
            elif y <= sy + 12:
                fade = max(0.0, 1.0 - (y - sy) / 12.0)
                upx[x, y] = (r, g, b, int(round(a * fade)))
            # Lower flared cape panels (extend 25px up behind collar so movement reveals zero seam!)
            if y >= sy - 25:
                if y < sy - 10:
                    fade = max(0.0, (y - (sy - 25)) / 15.0)
                    lpx[x, y] = (r, g, b, int(round(a * fade)))
                else:
                    lpx[x, y] = (r, g, b, a)
    return cape_collar, cape_lower


def split_bangs_sides_buns(bangs_buns):
    """
    Split nb3_hair_bangs_buns cleanly into:
      - bun_R (left braided bun)
      - bun_L (right braided bun)
      - hair_side_R (left cheek-framing wavy lock)
      - hair_side_L (right cheek-framing wavy lock)
      - hair_bangs (center forehead bangs)
    """
    w, h = bangs_buns.size
    bpx = bangs_buns.load()

    # Verified from master_grid.png:
    # Left bun: center ~(182, 536), touches cheek-framing hair at x ~ 236
    # Right bun: center ~(672, 530), touches cheek-framing hair at x ~ 616
    # Center bangs: x ~ 335..528, y ~ 409..565
    # Side framing locks: left x ~ 218..355 (extending down to y=663), right x ~ 512..628 (down to y=663)

    bun_R = new_empty(w, h)
    bun_L = new_empty(w, h)
    side_R = new_empty(w, h)
    side_L = new_empty(w, h)
    bangs = new_empty(w, h)

    br_px = bun_R.load()
    bl_px = bun_L.load()
    sr_px = side_R.load()
    sl_px = side_L.load()
    bg_px = bangs.load()

    for y in range(h):
        for x in range(w):
            r, g, b, a = bpx[x, y]
            if a == 0:
                continue

            # Left & Right braided buns (sit slightly behind side hair, generous 14px feather tuck)
            if x <= 246 and y >= 455:
                fade = 1.0 if x <= 232 else max(0.0, 1.0 - (x - 232) / 14.0)
                br_px[x, y] = (r, g, b, int(round(a * fade)))
            if x >= 604 and y >= 450:
                fade = 1.0 if x >= 618 else max(0.0, (x - 604) / 14.0)
                bl_px[x, y] = (r, g, b, int(round(a * fade)))

            # Left & Right framing side locks
            if 220 <= x <= 354:
                # Exclude the inner center bangs tips (x > 334 and y < 560)
                if x < 342:
                    fade_l = 1.0 if x >= 232 else max(0.0, (x - 220) / 12.0)
                    fade_r = 1.0 if x <= 326 else max(0.0, 1.0 - (x - 326) / 16.0)
                    sr_px[x, y] = (r, g, b, int(round(a * fade_l * fade_r)))
            if 510 <= x <= 630:
                if x > 522:
                    fade_r = 1.0 if x <= 618 else max(0.0, 1.0 - (x - 618) / 12.0)
                    fade_l = 1.0 if x >= 538 else max(0.0, (x - 522) / 16.0)
                    sl_px[x, y] = (r, g, b, int(round(a * fade_l * fade_r)))

            # Center bangs (overlap smoothly into roots of side hair at y < 568)
            if 316 <= x <= 548 and y <= 575:
                fade_l = 1.0 if x >= 332 else max(0.0, (x - 316) / 16.0)
                fade_r = 1.0 if x <= 532 else max(0.0, 1.0 - (x - 532) / 16.0)
                bg_px[x, y] = (r, g, b, int(round(a * fade_l * fade_r)))

    return bun_R, bun_L, side_R, side_L, bangs


def split_belt_and_star_charm(belt_acc):
    """
    Split nb3_belt_accessories cleanly into:
      - pouch_belt (brown waist belt + gold buckle + brown star hip pouch on right)
      - star_charm (dangling gold chain + iridescent 4-pointed star charms on left, for independent Physics3 swing!)
    """
    w, h = belt_acc.size
    apx = belt_acc.load()
    pouch_belt = new_empty(w, h)
    star_charm = new_empty(w, h)
    pb_px = pouch_belt.load()
    sc_px = star_charm.load()

    # In master_grid.png: the chain hangs from the gold ring on belt at ~(394, 818) down-left to (302..398, 822..978)
    for y in range(h):
        for x in range(w):
            r, g, b, a = apx[x, y]
            if a == 0:
                continue
            # Dangling chain + stars lie strictly below the diagonal belt line y > 822 and x < 405
            is_charm = (x <= 398 and y >= 826) or (x <= 388 and y >= 816 and (r > 180 and g > 140))
            if is_charm:
                sc_px[x, y] = (r, g, b, a)
            else:
                pb_px[x, y] = (r, g, b, a)
    return pouch_belt, star_charm


def main():
    print('Loading all 11 Nano Banana 3 chroma-keyed RGBA layers...')
    master = load_rgba('chibi_master_front')
    back_hair = load_rgba('nb3_back_hair')
    tail = load_rgba('nb3_tail')
    body_inner = load_rgba('nb3_body_inner')
    arms = load_rgba('nb3_arms')
    cape_torso = load_rgba('nb3_cape_torso')
    belt_acc = load_rgba('nb3_belt_accessories')
    face_clean = load_rgba('nb3_face_clean')
    feat_neutral = load_rgba('nb3_features_neutral')
    expr_alt = load_rgba('nb3_expr_alt')
    bangs_buns = load_rgba('nb3_hair_bangs_buns')

    W, H = master.size
    MID_X = W // 2  # 432

    # Save master_front.png into public/model/
    master.save(os.path.join(OUT_MODEL_DIR, 'master_front.png'))

    # 1. Extract hood, cat ears, and dual star hairpins
    hood_main, cat_ear_R, cat_ear_L, star_hairpin = extract_hood_ears_and_stars(master, bangs_buns)

    # 2. Split arms, cape upper/lower, skirt, belt/charms
    arm_R = filter_copy(arms, lambda x, y, r, g, b, a: x < MID_X)
    arm_L = filter_copy(arms, lambda x, y, r, g, b, a: x >= MID_X)
    cape_collar, cape_lower = split_cape_upper_lower(cape_torso)
    skirt_pleated = split_skirt_and_body(body_inner)
    pouch_belt, star_charm = split_belt_and_star_charm(belt_acc)
    neck_shadow = build_neck_shadow(body_inner)

    # 3. Split bangs, cheek-framing side locks, and braided buns
    bun_R, bun_L, hair_side_R, hair_side_L, hair_bangs = split_bangs_sides_buns(bangs_buns)

    # 4. Split eyebrows (tinted to crisp anime lavender-indigo matching character lineart!), 7-layer heterochromia jelly eyes
    def tint_brow(x, y, r, g, b, a):
        if not (455 <= y <= 495):
            return False
        lum = 0.299 * r + 0.587 * g + 0.114 * b
        # Map bright/mid eyebrow stroke cleanly to rich anime lavender-indigo
        strength = max(0.35, min(1.0, (255 - lum) / 140.0 + 0.45))
        return (int(96 * strength + 35), int(62 * strength + 22), int(146 * strength + 42), a)

    brow_R = filter_copy(feat_neutral, lambda x, y, r, g, b, a: tint_brow(x, y, r, g, b, a) if x < MID_X else False)
    brow_L = filter_copy(feat_neutral, lambda x, y, r, g, b, a: tint_brow(x, y, r, g, b, a) if x >= MID_X else False)

    eye_R = split_heterochromia_eye(feat_neutral, 260, MID_X - 10, 502, 608, mode='pink')
    eye_L = split_heterochromia_eye(feat_neutral, MID_X + 10, 600, 502, 608, mode='amber')

    eye_R_closed = filter_copy(expr_alt, lambda x, y, r, g, b, a: 520 <= y <= 605 and x < MID_X - 20)
    eye_L_closed = filter_copy(expr_alt, lambda x, y, r, g, b, a: 520 <= y <= 605 and x >= MID_X + 20)

    eye_R_starry = render_supersampled_starry_eye(W, H, eye_R['center_px'][0], eye_R['center_px'][1], tint='pink')
    eye_L_starry = render_supersampled_starry_eye(W, H, eye_L['center_px'][0], eye_L['center_px'][1], tint='amber')

    # 5. Extract 6-layer AIUEO + cat mouth!
    mouth_closed = extract_cat_mouth_closed(master)
    mouth_cavity, mouth_teeth, mouth_tongue, mouth_lip_open = split_open_mouth(expr_alt)
    mouth_pout = render_supersampled_pout_mouth(W, H, 430, 621)

    # 6. Crop & save all 45 tightly-cropped RGBA parts!
    saved = {
        'tail': crop_and_save(tail, 'tail', 12),
        'back_hair': crop_and_save(back_hair, 'back_hair', 12),
        'cape_lower': crop_and_save(cape_lower, 'cape_lower', 10),
        'body_inner': crop_and_save(body_inner, 'body_inner', 8),
        'neck_shadow': crop_and_save(neck_shadow, 'neck_shadow', 6),
        'skirt_pleated': crop_and_save(skirt_pleated, 'skirt_pleated', 10),
        'arm_R': crop_and_save(arm_R, 'arm_R', 10),
        'arm_L': crop_and_save(arm_L, 'arm_L', 10),
        'cape_collar': crop_and_save(cape_collar, 'cape_collar', 10),
        'pouch_belt': crop_and_save(pouch_belt, 'pouch_belt', 8),
        'star_charm': crop_and_save(star_charm, 'star_charm', 10),
        'bun_R': crop_and_save(bun_R, 'bun_R', 10),
        'bun_L': crop_and_save(bun_L, 'bun_L', 10),
        'face_base': crop_and_save(face_clean, 'face_base', 10),
        'eye_R_sclera': crop_and_save(eye_R['sclera'], 'eye_R_sclera', 6),
        'eye_L_sclera': crop_and_save(eye_L['sclera'], 'eye_L_sclera', 6),
        'eye_R_iris': crop_and_save(eye_R['iris'], 'eye_R_iris', 6),
        'eye_L_iris': crop_and_save(eye_L['iris'], 'eye_L_iris', 6),
        'eye_R_highlight_sub': crop_and_save(eye_R['hl_sub'], 'eye_R_highlight_sub', 4),
        'eye_L_highlight_sub': crop_and_save(eye_L['hl_sub'], 'eye_L_highlight_sub', 4),
        'eye_R_highlight_main': crop_and_save(eye_R['hl_main'], 'eye_R_highlight_main', 4),
        'eye_L_highlight_main': crop_and_save(eye_L['hl_main'], 'eye_L_highlight_main', 4),
        'eye_R_starry': crop_and_save(eye_R_starry, 'eye_R_starry', 6),
        'eye_L_starry': crop_and_save(eye_L_starry, 'eye_L_starry', 6),
        'eye_R_lashes_lower': crop_and_save(eye_R['lashes_lower'], 'eye_R_lashes_lower', 4),
        'eye_L_lashes_lower': crop_and_save(eye_L['lashes_lower'], 'eye_L_lashes_lower', 4),
        'eye_R_lashes_upper': crop_and_save(eye_R['lashes_upper'], 'eye_R_lashes_upper', 6),
        'eye_L_lashes_upper': crop_and_save(eye_L['lashes_upper'], 'eye_L_lashes_upper', 6),
        'eye_R_crease': crop_and_save(eye_R['crease'], 'eye_R_crease', 4),
        'eye_L_crease': crop_and_save(eye_L['crease'], 'eye_L_crease', 4),
        'eye_R_closed': crop_and_save(eye_R_closed, 'eye_R_closed', 6),
        'eye_L_closed': crop_and_save(eye_L_closed, 'eye_L_closed', 6),
        'mouth_cavity': crop_and_save(mouth_cavity, 'mouth_cavity', 6),
        'mouth_tongue': crop_and_save(mouth_tongue, 'mouth_tongue', 6),
        'mouth_teeth': crop_and_save(mouth_teeth, 'mouth_teeth', 4),
        'mouth_lip_open': crop_and_save(mouth_lip_open, 'mouth_lip_open', 6),
        'mouth_pout': crop_and_save(mouth_pout, 'mouth_pout', 6),
        'mouth_closed': crop_and_save(mouth_closed, 'mouth_closed', 6),
        'brow_R': crop_and_save(brow_R, 'brow_R', 6),
        'brow_L': crop_and_save(brow_L, 'brow_L', 6),
        'hair_side_R': crop_and_save(hair_side_R, 'hair_side_R', 10),
        'hair_side_L': crop_and_save(hair_side_L, 'hair_side_L', 10),
        'hair_bangs': crop_and_save(hair_bangs, 'hair_bangs', 10),
        'cat_ear_R': crop_and_save(cat_ear_R, 'cat_ear_R', 10),
        'cat_ear_L': crop_and_save(cat_ear_L, 'cat_ear_L', 10),
        'hood_main': crop_and_save(hood_main, 'hood_main', 10),
        'star_hairpin': crop_and_save(star_hairpin, 'star_hairpin', 8),
    }

    mb = saved['mouth_closed']['rawBox']
    mouth_center = [(mb['x'] + mb['w'] / 2) / W, (mb['y'] + mb['h'] / 2) / H]
    head_pivot = [0.5, 650 / H]
    neck_pivot = [0.5, 695 / H]

    parts = [
        {'id': 'tail', 'name': 'Fluffy Tail (Wag Physics)', 'nameZh': '蓬松大尾巴（摇尾物理）', 'group': 'accessory', 'zIndex': 0, 'pivot': [515 / W, 875 / H], 'meshCols': 10, 'meshRows': 10, **saved['tail']},
        {'id': 'back_hair', 'name': 'Wavy Back Hair (3-Step)', 'nameZh': '紫粉大波浪后发（三段摆锤）', 'group': 'hair', 'zIndex': 1, 'pivot': [0.5, 430 / H], 'meshCols': 16, 'meshRows': 14, **saved['back_hair']},
        {'id': 'cape_lower', 'name': 'Flared Cape Lower', 'nameZh': '蓝色斗篷下摆', 'group': 'body', 'zIndex': 2, 'pivot': [0.5, 745 / H], 'meshCols': 14, 'meshRows': 12, **saved['cape_lower']},
        {'id': 'body_inner', 'name': 'Starry Dress, Legs & Boots', 'nameZh': '星空内搭、腿部与靴子', 'group': 'body', 'zIndex': 3, 'pivot': neck_pivot, 'meshCols': 16, 'meshRows': 36, **saved['body_inner']},
        {'id': 'neck_shadow', 'name': 'Dynamic Chin Shadow', 'nameZh': '动态下颌颈影', 'group': 'body', 'zIndex': 4, 'pivot': [0.5, 655 / H], 'meshCols': 6, 'meshRows': 4, 'clipBy': 'body_inner', **saved['neck_shadow']},
        {'id': 'skirt_pleated', 'name': 'Frilly Starry Skirt (Cloth)', 'nameZh': '星纹蓬蓬裙摆（布料物理）', 'group': 'body', 'zIndex': 5, 'pivot': [0.5, 785 / H], 'meshCols': 14, 'meshRows': 10, **saved['skirt_pleated']},
        {'id': 'arm_R', 'name': 'Right Arm & Cuffed Sleeve', 'nameZh': '右臂与绒边扣袖', 'group': 'body', 'zIndex': 6, 'pivot': [330 / W, 718 / H], 'meshCols': 10, 'meshRows': 12, **saved['arm_R']},
        {'id': 'arm_L', 'name': 'Left Arm & Cuffed Sleeve', 'nameZh': '左臂与绒边扣袖', 'group': 'body', 'zIndex': 7, 'pivot': [534 / W, 718 / H], 'meshCols': 10, 'meshRows': 12, **saved['arm_L']},
        {'id': 'cape_collar', 'name': 'Cape Collar & Buckle Clasp', 'nameZh': '斗篷披肩与金属领扣', 'group': 'body', 'zIndex': 8, 'pivot': [0.5, 695 / H], 'meshCols': 14, 'meshRows': 10, **saved['cape_collar']},
        {'id': 'pouch_belt', 'name': 'Waist Belt & Leather Pouch', 'nameZh': '腰带与星章小皮包', 'group': 'accessory', 'zIndex': 9, 'pivot': [0.5, 822 / H], 'meshCols': 10, 'meshRows': 8, **saved['pouch_belt']},
        {'id': 'star_charm', 'name': 'Iridescent Star Charm Chain', 'nameZh': '炫彩垂坠星芒挂饰', 'group': 'accessory', 'zIndex': 10, 'pivot': [384 / W, 822 / H], 'meshCols': 8, 'meshRows': 14, **saved['star_charm']},

        # Head & Side Buns
        {'id': 'bun_R', 'name': 'Right Braided Hair Bun', 'nameZh': '右侧麻花丸子头', 'group': 'hair', 'zIndex': 11, 'pivot': [225 / W, 535 / H], 'meshCols': 6, 'meshRows': 6, **saved['bun_R']},
        {'id': 'bun_L', 'name': 'Left Braided Hair Bun', 'nameZh': '左侧麻花丸子头', 'group': 'hair', 'zIndex': 12, 'pivot': [638 / W, 530 / H], 'meshCols': 6, 'meshRows': 6, **saved['bun_L']},
        {'id': 'face_base', 'name': 'Chibi Face (4x4 Bezier)', 'nameZh': 'Q版脸部底模（四阶贝塞尔）', 'group': 'head', 'zIndex': 13, 'pivot': head_pivot, 'meshCols': 14, 'meshRows': 14, **saved['face_base']},

        # Heterochromia 8-Layer Eye Jelly + Starry Sparkles
        {'id': 'eye_R_sclera', 'name': 'Right Sclera (Mask)', 'nameZh': '右眼眼白（蒙版）', 'group': 'face', 'zIndex': 14, 'pivot': eye_R['center'], 'meshCols': 8, 'meshRows': 4, **saved['eye_R_sclera']},
        {'id': 'eye_L_sclera', 'name': 'Left Sclera (Mask)', 'nameZh': '左眼眼白（蒙版）', 'group': 'face', 'zIndex': 15, 'pivot': eye_L['center'], 'meshCols': 8, 'meshRows': 4, **saved['eye_L_sclera']},
        {'id': 'eye_R_iris', 'name': 'Right Pink Iris (Jelly)', 'nameZh': '右眼粉瞳虹膜（果冻物理）', 'group': 'face', 'zIndex': 16, 'pivot': eye_R['center'], 'meshCols': 6, 'meshRows': 6, 'clipBy': 'eye_R_sclera', **saved['eye_R_iris']},
        {'id': 'eye_L_iris', 'name': 'Left Amber Iris (Jelly)', 'nameZh': '左眼金瞳虹膜（果冻物理）', 'group': 'face', 'zIndex': 17, 'pivot': eye_L['center'], 'meshCols': 6, 'meshRows': 6, 'clipBy': 'eye_L_sclera', **saved['eye_L_iris']},
        {'id': 'eye_R_highlight_sub', 'name': 'Right Sub-Sparkle', 'nameZh': '右眼下缘柔光', 'group': 'face', 'zIndex': 18, 'pivot': eye_R['center'], 'meshCols': 4, 'meshRows': 4, 'clipBy': 'eye_R_sclera', **saved['eye_R_highlight_sub']},
        {'id': 'eye_L_highlight_sub', 'name': 'Left Sub-Sparkle', 'nameZh': '左眼下缘柔光', 'group': 'face', 'zIndex': 19, 'pivot': eye_L['center'], 'meshCols': 4, 'meshRows': 4, 'clipBy': 'eye_L_sclera', **saved['eye_L_highlight_sub']},
        {'id': 'eye_R_highlight_main', 'name': 'Right Jelly Highlight', 'nameZh': '右眼果冻主高光', 'group': 'face', 'zIndex': 20, 'pivot': eye_R['center'], 'meshCols': 4, 'meshRows': 4, 'clipBy': 'eye_R_sclera', **saved['eye_R_highlight_main']},
        {'id': 'eye_L_highlight_main', 'name': 'Left Jelly Highlight', 'nameZh': '左眼果冻主高光', 'group': 'face', 'zIndex': 21, 'pivot': eye_L['center'], 'meshCols': 4, 'meshRows': 4, 'clipBy': 'eye_L_sclera', **saved['eye_L_highlight_main']},
        {'id': 'eye_R_starry', 'name': 'Right Star Sparkle', 'nameZh': '右眼星芒（星星眼）', 'group': 'face', 'zIndex': 22, 'pivot': eye_R['center'], 'meshCols': 4, 'meshRows': 4, 'clipBy': 'eye_R_sclera', **saved['eye_R_starry']},
        {'id': 'eye_L_starry', 'name': 'Left Star Sparkle', 'nameZh': '左眼星芒（星星眼）', 'group': 'face', 'zIndex': 23, 'pivot': eye_L['center'], 'meshCols': 4, 'meshRows': 4, 'clipBy': 'eye_L_sclera', **saved['eye_L_starry']},
        {'id': 'eye_R_lashes_lower', 'name': 'Right Lower Lash', 'nameZh': '右眼下睫毛', 'group': 'face', 'zIndex': 24, 'pivot': eye_R['center'], 'meshCols': 6, 'meshRows': 2, **saved['eye_R_lashes_lower']},
        {'id': 'eye_L_lashes_lower', 'name': 'Left Lower Lash', 'nameZh': '左眼下睫毛', 'group': 'face', 'zIndex': 25, 'pivot': eye_L['center'], 'meshCols': 6, 'meshRows': 2, **saved['eye_L_lashes_lower']},
        {'id': 'eye_R_lashes_upper', 'name': 'Right Upper Lash', 'nameZh': '右眼上睫毛（路径变形）', 'group': 'face', 'zIndex': 26, 'pivot': eye_R['center'], 'meshCols': 8, 'meshRows': 4, **saved['eye_R_lashes_upper']},
        {'id': 'eye_L_lashes_upper', 'name': 'Left Upper Lash', 'nameZh': '左眼上睫毛（路径变形）', 'group': 'face', 'zIndex': 27, 'pivot': eye_L['center'], 'meshCols': 8, 'meshRows': 4, **saved['eye_L_lashes_upper']},
        {'id': 'eye_R_crease', 'name': 'Right Double Eyelid', 'nameZh': '右眼双眼皮褶皱', 'group': 'face', 'zIndex': 28, 'pivot': eye_R['center'], 'meshCols': 6, 'meshRows': 2, **saved['eye_R_crease']},
        {'id': 'eye_L_crease', 'name': 'Left Double Eyelid', 'nameZh': '左眼双眼皮褶皱', 'group': 'face', 'zIndex': 29, 'pivot': eye_L['center'], 'meshCols': 6, 'meshRows': 2, **saved['eye_L_crease']},
        {'id': 'eye_R_closed', 'name': 'Right Closed Smile', 'nameZh': '右眼微笑闭眼', 'group': 'face', 'zIndex': 30, 'pivot': eye_R['center'], 'meshCols': 8, 'meshRows': 4, **saved['eye_R_closed']},
        {'id': 'eye_L_closed', 'name': 'Left Closed Smile', 'nameZh': '左眼微笑闭眼', 'group': 'face', 'zIndex': 31, 'pivot': eye_L['center'], 'meshCols': 8, 'meshRows': 4, **saved['eye_L_closed']},

        # 6-Layer AIUEO + Cat Mouth (ω)
        {'id': 'mouth_cavity', 'name': 'Mouth Cavity (Mask)', 'nameZh': '口腔内壁（蒙版）', 'group': 'face', 'zIndex': 32, 'pivot': mouth_center, 'meshCols': 8, 'meshRows': 6, **saved['mouth_cavity']},
        {'id': 'mouth_tongue', 'name': 'Mouth Tongue', 'nameZh': '舌头（蒙版裁剪）', 'group': 'face', 'zIndex': 33, 'pivot': mouth_center, 'meshCols': 6, 'meshRows': 4, 'clipBy': 'mouth_cavity', **saved['mouth_tongue']},
        {'id': 'mouth_teeth', 'name': 'Upper Teeth', 'nameZh': '上排牙齿（蒙版裁剪）', 'group': 'face', 'zIndex': 34, 'pivot': mouth_center, 'meshCols': 6, 'meshRows': 2, 'clipBy': 'mouth_cavity', **saved['mouth_teeth']},
        {'id': 'mouth_lip_open', 'name': 'Open Lip Outline', 'nameZh': '张口唇线（A/I/E）', 'group': 'face', 'zIndex': 35, 'pivot': mouth_center, 'meshCols': 8, 'meshRows': 6, **saved['mouth_lip_open']},
        {'id': 'mouth_pout', 'name': 'Rounded Pout O/U', 'nameZh': '嘟嘴圆唇（O/U 专用）', 'group': 'face', 'zIndex': 36, 'pivot': mouth_center, 'meshCols': 6, 'meshRows': 6, **saved['mouth_pout']},
        {'id': 'mouth_closed', 'name': 'Cat Smile Mouth (ω)', 'nameZh': '闭口猫猫嘴（ω）', 'group': 'face', 'zIndex': 37, 'pivot': mouth_center, 'meshCols': 8, 'meshRows': 4, **saved['mouth_closed']},

        # Eyebrows, Front Hair & Cat-Ear Hood + Star Hairpins
        {'id': 'brow_R', 'name': 'Right Eyebrow (Path)', 'nameZh': '右眉毛（三点曲线）', 'group': 'face', 'zIndex': 38, 'pivot': [338 / W, 474 / H], 'meshCols': 8, 'meshRows': 2, **saved['brow_R']},
        {'id': 'brow_L', 'name': 'Left Eyebrow (Path)', 'nameZh': '左眉毛（三点曲线）', 'group': 'face', 'zIndex': 39, 'pivot': [500 / W, 470 / H], 'meshCols': 8, 'meshRows': 2, **saved['brow_L']},
        {'id': 'hair_side_R', 'name': 'Right Framing Hair', 'nameZh': '右修脸侧发（独立物理）', 'group': 'hair', 'zIndex': 40, 'pivot': [290 / W, 435 / H], 'meshCols': 10, 'meshRows': 12, **saved['hair_side_R']},
        {'id': 'hair_side_L', 'name': 'Left Framing Hair', 'nameZh': '左修脸侧发（独立物理）', 'group': 'hair', 'zIndex': 41, 'pivot': [574 / W, 435 / H], 'meshCols': 10, 'meshRows': 12, **saved['hair_side_L']},
        {'id': 'hair_bangs', 'name': 'Center Lavender Bangs', 'nameZh': '中分淡紫刘海', 'group': 'hair', 'zIndex': 42, 'pivot': [0.5, 422 / H], 'meshCols': 14, 'meshRows': 10, **saved['hair_bangs']},
        {'id': 'cat_ear_R', 'name': 'Right Plush Cat Ear', 'nameZh': '右软萌猫耳（弹性物理）', 'group': 'accessory', 'zIndex': 43, 'pivot': [320 / W, 255 / H], 'meshCols': 8, 'meshRows': 8, **saved['cat_ear_R']},
        {'id': 'cat_ear_L', 'name': 'Left Plush Cat Ear', 'nameZh': '左软萌猫耳（弹性物理）', 'group': 'accessory', 'zIndex': 44, 'pivot': [545 / W, 255 / H], 'meshCols': 8, 'meshRows': 8, **saved['cat_ear_L']},
        {'id': 'hood_main', 'name': 'Cat-Face Hood Beanie', 'nameZh': '猫脸兜帽主体', 'group': 'accessory', 'zIndex': 45, 'pivot': [0.5, 360 / H], 'meshCols': 14, 'meshRows': 12, **saved['hood_main']},
        {'id': 'star_hairpin', 'name': 'Iridescent Star Hairpins', 'nameZh': '炫彩四角星发夹（微光物理）', 'group': 'accessory', 'zIndex': 46, 'pivot': [608 / W, 425 / H], 'meshCols': 6, 'meshRows': 6, **saved['star_hairpin']},
    ]

    clean_parts = []
    for p in parts:
        p2 = {k: v for k, v in p.items() if k != 'rawBox'}
        p2['visible'] = True
        p2['opacity'] = 1
        clean_parts.append(p2)

    manifest = {
        'modelName': '星猫小魔女 · NB3 Chibi Live2D',
        'version': '1.0.0-chibi-nb3-47',
        'canvasWidth': W,
        'canvasHeight': H,
        'headPivot': head_pivot,
        'neckPivot': neck_pivot,
        'eyeLCenter': eye_L['center'],
        'eyeRCenter': eye_R['center'],
        'mouthCenter': mouth_center,
        'parts': clean_parts,
    }

    with open(os.path.join(OUT_MODEL_DIR, 'rig.json'), 'w', encoding='utf-8') as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)

    print(f'Successfully emitted {len(clean_parts)} commercial Chibi Live2D parts + rig.json!')

    # Build 3-panel visual QA verification sheet:
    # Panel 1: Original Master Front
    # Panel 2: Neutral 47-part assembly
    # Panel 3: Starry Eyes + Open Mouth + shifted ears/hairpin/tail/charms!
    comp = Image.new('RGBA', (W * 3, H), (18, 22, 36, 255))
    comp.alpha_composite(master, (0, 0))

    neutral_ids = [
        'tail', 'back_hair', 'cape_lower', 'body_inner', 'neck_shadow',
        'skirt_pleated', 'arm_R', 'arm_L', 'cape_collar', 'pouch_belt', 'star_charm',
        'bun_R', 'bun_L', 'face_base',
        'eye_R_sclera', 'eye_L_sclera', 'eye_R_iris', 'eye_L_iris',
        'eye_R_highlight_sub', 'eye_L_highlight_sub', 'eye_R_highlight_main', 'eye_L_highlight_main',
        'eye_R_lashes_lower', 'eye_L_lashes_lower', 'eye_R_lashes_upper', 'eye_L_lashes_upper',
        'eye_R_crease', 'eye_L_crease', 'mouth_closed', 'brow_R', 'brow_L',
        'hair_side_R', 'hair_side_L', 'hair_bangs',
        'cat_ear_R', 'cat_ear_L', 'hood_main', 'star_hairpin',
    ]
    part_by_id = {p['id']: p for p in clean_parts}

    for pid in neutral_ids:
        p = part_by_id[pid]
        img = Image.open(os.path.join(OUT_PARTS_DIR, f'{pid}.png')).convert('RGBA')
        comp.alpha_composite(img, (W + p['bounds']['x'], p['bounds']['y']))

    alt_ids = [
        'tail', 'back_hair', 'cape_lower', 'body_inner', 'neck_shadow',
        'skirt_pleated', 'arm_R', 'arm_L', 'cape_collar', 'pouch_belt', 'star_charm',
        'bun_R', 'bun_L', 'face_base',
        'eye_R_sclera', 'eye_L_sclera', 'eye_R_iris', 'eye_L_iris',
        'eye_R_starry', 'eye_L_starry',
        'eye_R_lashes_lower', 'eye_L_lashes_lower', 'eye_R_lashes_upper', 'eye_L_lashes_upper',
        'eye_R_crease', 'eye_L_crease',
        'mouth_cavity', 'mouth_tongue', 'mouth_teeth', 'mouth_lip_open',
        'brow_R', 'brow_L',
        'hair_side_R', 'hair_side_L', 'hair_bangs',
        'cat_ear_R', 'cat_ear_L', 'hood_main', 'star_hairpin',
    ]
    for pid in alt_ids:
        p = part_by_id[pid]
        img = Image.open(os.path.join(OUT_PARTS_DIR, f'{pid}.png')).convert('RGBA')
        sx, sy = 0, 0
        if pid == 'tail':
            sx, sy = 14, -12
        elif pid == 'star_hairpin':
            sx, sy = 10, -8
        elif pid == 'cat_ear_R':
            sx, sy = -8, -10
        elif pid == 'cat_ear_L':
            sx, sy = 8, -10
        elif pid == 'star_charm':
            sx, sy = -12, 0
        comp.alpha_composite(img, (W * 2 + p['bounds']['x'] + sx, p['bounds']['y'] + sy))

    out_qa = os.path.join(SCRATCH_DIR, 'verify_chibi_rig.png')
    comp.save(out_qa)
    print('Wrote 3-panel visual QA sheet to', out_qa)


if __name__ == '__main__':
    main()
