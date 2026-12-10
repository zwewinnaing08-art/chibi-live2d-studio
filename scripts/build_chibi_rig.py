#!/usr/bin/env python3
"""
Deterministic Pixel-Aligned Commercial Chibi Live2D Rig Extractor (v2 — QA Polished)
Fixes all visual audit defects:
  1. Strict connected-component & outlier-free sclera + iris + lash separation (no sclera chimney, no iris ring leak).
  2. Strict Y/X isolation for eye_R_closed & eye_L_closed (zero mouth corner bleed).
  3. Clean cat_ear_R/L strictly above hood brim + smooth gradient hood_main underpaint behind star_hairpin.
  4. Clean skirt_pleated free of thigh/sock outline stubs.
  5. Clean mouth_lip_open contour + green-despill on all dark outlines.
  6. Upward-extended bangs & side hair roots tucked seamlessly behind hood_main + generous hair overlap (no seam on sway).
"""

import json
import math
import os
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


def despill_green_edges(im):
    """Remove any residual chroma-key olive/green tint along semi-transparent or dark outlines."""
    w, h = im.size
    px = im.load()
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a == 0:
                continue
            max_rb = max(r, b)
            if g > max_rb + 6:
                # Suppress olive/green spill completely (character has zero green!)
                new_g = int(round(max_rb * 0.94))
                # If pixel was mostly green noise with low alpha, drop it
                if a < 90 and (g - max_rb) > 28:
                    px[x, y] = (0, 0, 0, 0)
                else:
                    px[x, y] = (r, new_g, b, a)
    return im


def keep_largest_components(im, min_pixels=25, alpha_thresh=24):
    """Remove tiny isolated stray dust/speckle islands from an RGBA layer."""
    w, h = im.size
    px = im.load()
    visited = bytearray(w * h)
    out = new_empty(w, h)
    opx = out.load()

    for y in range(h):
        for x in range(w):
            idx = y * w + x
            if visited[idx] or px[x, y][3] < alpha_thresh:
                continue
            comp = []
            q = deque([(x, y)])
            visited[idx] = 1
            while q:
                cx, cy = q.popleft()
                comp.append((cx, cy))
                for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
                    if 0 <= nx < w and 0 <= ny < h:
                        nidx = ny * w + nx
                        if not visited[nidx] and px[nx, ny][3] >= alpha_thresh:
                            visited[nidx] = 1
                            q.append((nx, ny))
            if len(comp) >= min_pixels:
                for cx, cy in comp:
                    opx[cx, cy] = px[cx, cy]
                    # Also preserve 1px soft AA border pixels adjacent to valid component
                    for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
                        if 0 <= nx < w and 0 <= ny < h and px[nx, ny][3] > 0 and opx[nx, ny][3] == 0:
                            opx[nx, ny] = px[nx, ny]
    return out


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
    im = despill_green_edges(im)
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


def star4_polygon(cx, cy, r_out_x, r_out_y, r_in, rot_deg=0.0):
    pts = []
    rad0 = math.radians(rot_deg)
    for k in range(8):
        ang = rad0 + k * math.pi / 4.0
        c, s = math.cos(ang), math.sin(ang)
        if k % 2 == 0:
            pts.append((cx + c * r_out_x, cy + s * r_out_y))
        else:
            pts.append((cx + c * r_in, cy + s * r_in))
    return pts


def extract_hood_ears_and_stars(master):
    """
    Surgically clean separation of:
      - star_hairpin (dual iridescent 4-pointed star hairpins)
      - hood_main (complete blue hood dome + white cat-face emblem, cleanly underpainted behind star_hairpin)
      - cat_ear_R & cat_ear_L (STRICTLY the two plush triangular cat ears above the brim line,
        with clean tucked bases behind hood_main and ZERO brim/face rim bleed!)
    """
    w, h = master.size
    mpx = master.load()

    # Exact star polygons from master_grid.png
    big_star_poly = [
        (614, 336), (636, 392), (691, 416), (636, 439),
        (615, 499), (591, 439), (536, 414), (591, 392),
    ]
    small_star_poly = [
        (571, 428), (583, 456), (608, 469), (583, 482),
        (571, 510), (558, 482), (532, 468), (558, 456),
    ]

    star_mask_im = Image.new('L', (w, h), 0)
    sdraw = ImageDraw.Draw(star_mask_im)
    sdraw.polygon(big_star_poly, fill=255)
    sdraw.polygon(small_star_poly, fill=255)
    smpx = star_mask_im.load()

    star_hairpin = new_empty(w, h)
    spx = star_hairpin.load()
    star_region = bytearray(w * h)
    for y in range(330, 515):
        for x in range(528, 696):
            if smpx[x, y] > 0:
                r, g, b, a = mpx[x, y]
                if a < 10:
                    continue
                is_hood_blue = (b > 170 and b - r > 52 and g > 105 and g < 175 and r < 145)
                if not is_hood_blue:
                    star_region[y * w + x] = 1
                    spx[x, y] = (r, g, b, a)

    # Dilate star_region by 2px into crisp dark-indigo star outline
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

    # Smooth hood bottom rim contour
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

    # Extract full hood silhouette cleanly
    hood_full = new_empty(w, h)
    hfpx = hood_full.load()
    for y in range(118, 504):
        for x in range(105, 760):
            r, g, b, a = mpx[x, y]
            if a < 10:
                continue
            by = hood_bottom_y(x)
            if y <= by - 2:
                hfpx[x, y] = (r, g, b, a)
            elif y <= by + 2:
                lum = 0.299 * r + 0.587 * g + 0.114 * b
                if lum < 115:
                    hfpx[x, y] = (r, g, b, a)
                else:
                    fade = max(0.0, 1.0 - (y - (by - 2)) / 4.0)
                    hfpx[x, y] = (r, g, b, int(round(a * fade)))

    # Smoothly inpaint hood_full behind star_hairpin (dilated by 3px so zero gold/purple halo remains!)
    inpaint_mask = bytearray(star_region)
    for _ in range(3):
        nxt = bytearray(inpaint_mask)
        for y in range(332, 504):
            for x in range(528, 696):
                if not inpaint_mask[y * w + x]:
                    if any(inpaint_mask[(y + dy) * w + (x + dx)] for dx, dy in ((-1, 0), (1, 0), (0, -1), (0, 1))):
                        nxt[y * w + x] = 1
        inpaint_mask = nxt

    for y in range(332, 504):
        for x in range(528, 696):
            if not inpaint_mask[y * w + x]:
                continue
            by = hood_bottom_y(x)
            if y > by + 1:
                hfpx[x, y] = (0, 0, 0, 0)
                continue
            # Check if mirrored left pixel is inside hood_full; if so use smooth periwinkle blue gradient
            mx = int(round(2 * 432 - x))
            if 0 <= mx < w and hfpx[mx, y][3] > 80:
                mr, mg, mb, ma = hfpx[mx, y]
                # Avoid copying left-side glossy highlight streak; blend gently toward clean periwinkle blue
                if mr > 150 and mg > 165:
                    hfpx[x, y] = (118, 136, 224, ma)
                else:
                    hfpx[x, y] = (mr, mg, mb, ma)
            else:
                hfpx[x, y] = (0, 0, 0, 0)

    # Smoothly blend only the inpainted interior pixels with a tiny 2px box filter so zero seam/scratch exists
    tmp_hood = hood_full.copy()
    thpx = tmp_hood.load()
    for y in range(340, 494):
        for x in range(532, 688):
            if not inpaint_mask[y * w + x] or thpx[x, y][3] < 200:
                continue
            by = hood_bottom_y(x)
            if abs(y - (by - 3)) <= 3.5:
                hfpx[x, y] = (26, 12, 96, 255)
                continue
            sr = sg = sb = cnt = 0
            for dy in range(-2, 3):
                for dx in range(-2, 3):
                    pr, pg, pb, pa = thpx[x + dx, y + dy]
                    if pa > 200 and (pr + pg + pb) > 200:
                        sr += pr; sg += pg; sb += pb; cnt += 1
            if cnt > 0:
                hfpx[x, y] = (sr // cnt, sg // cnt, sb // cnt, 255)

    # Cleanly separate cat_ear_R and cat_ear_L STRICTLY above the hood brim (y <= 325)
    # Using a clean upper-dome ellipse (cx=432, cy=418, rx=258, ry=196 => top arch at y=222)
    # AND strict bounding mask for each ear so ZERO outer hood side wall or white cat face leaks into the ears!
    hood_main = new_empty(w, h)
    cat_ear_R = new_empty(w, h)
    cat_ear_L = new_empty(w, h)
    hmpx = hood_main.load()
    erpx = cat_ear_R.load()
    elpx = cat_ear_L.load()

    dome_cx, dome_cy = 432.0, 418.0
    dome_rx, dome_ry = 258.0, 196.0

    # Ear cutoff lines: straight diagonal separating each plush cat ear from the side brim of the hood!
    # Left ear base runs cleanly from outer temple (168, 336) to inner crown arch (392, 224)
    # Right ear base runs cleanly from inner crown arch (472, 224) to outer temple (696, 336)
    def left_ear_base_y(x):
        t = (x - 168.0) / (392.0 - 168.0)
        return 336.0 + t * (224.0 - 336.0)

    def right_ear_base_y(x):
        t = (x - 472.0) / (696.0 - 472.0)
        return 224.0 + t * (336.0 - 224.0)

    for y in range(118, 504):
        for x in range(105, 760):
            r, g, b, a = hfpx[x, y]
            if a == 0:
                continue

            # Exclude white cat-face interior from ears completely!
            is_white_cat_face = (r > 215 and g > 205 and b > 195 and y > 238)

            # Determine if pixel belongs to hood_main dome (everything below the ear base lines + dome ellipse!)
            nx = (x - dome_cx) / dome_rx
            ny = (y - dome_cy) / dome_ry
            d = math.hypot(nx, ny)

            in_hood = (y >= 338) or (d <= 1.00) or (x >= 385 and x <= 479 and y >= 220)
            if in_hood:
                hmpx[x, y] = (r, g, b, a)
            elif d <= 1.03:
                fade = max(0.0, 1.0 - (d - 1.00) / 0.03)
                hmpx[x, y] = (r, g, b, int(round(a * fade)))

            # Left cat ear (viewer-left, cat_ear_R): strictly ABOVE left_ear_base_y(x) + 22px tucked overlap, NEVER in white cat face or lower brim!
            if not is_white_cat_face and 155 <= x <= 410 and y <= 342:
                by = left_ear_base_y(x)
                if y <= by + 4:
                    erpx[x, y] = (r, g, b, a)
                elif y <= by + 26 and d >= 0.85:
                    # Smooth tucked base behind hood_main using pure periwinkle ear color (never dark brim outline!)
                    lum = 0.299 * r + 0.587 * g + 0.114 * b
                    if lum > 85:
                        fade = max(0.0, 1.0 - (y - (by + 4)) / 22.0)
                        erpx[x, y] = (r, g, b, int(round(a * fade)))

            # Right cat ear (viewer-right, cat_ear_L): strictly ABOVE right_ear_base_y(x) + 22px tucked overlap!
            if not is_white_cat_face and 454 <= x <= 710 and y <= 342:
                by = right_ear_base_y(x)
                if y <= by + 4:
                    elpx[x, y] = (r, g, b, a)
                elif y <= by + 26 and d >= 0.85:
                    lum = 0.299 * r + 0.587 * g + 0.114 * b
                    if lum > 85:
                        fade = max(0.0, 1.0 - (y - (by + 4)) / 22.0)
                        elpx[x, y] = (r, g, b, int(round(a * fade)))

    hood_main = keep_largest_components(hood_main, min_pixels=80)
    cat_ear_R = keep_largest_components(cat_ear_R, min_pixels=80)
    cat_ear_L = keep_largest_components(cat_ear_L, min_pixels=80)
    star_hairpin = keep_largest_components(star_hairpin, min_pixels=40)
    return hood_main, cat_ear_R, cat_ear_L, star_hairpin


def extract_cat_mouth_closed(master):
    """Extract the crisp original cute 'ω' cat mouth directly from master_front."""
    w, h = master.size
    mpx = master.load()
    out = new_empty(w, h)
    opx = out.load()

    sr = sg = sb = sc = 0
    for y in range(606, 613):
        for x in range(405, 455):
            r, g, b, a = mpx[x, y]
            sr += r; sg += g; sb += b; sc += 1
    skin_r, skin_g, skin_b = sr / sc, sg / sc, sb / sc

    for y in range(611, 632):
        for x in range(403, 459):
            r, g, b, a = mpx[x, y]
            diff = abs(r - skin_r) + abs(g - skin_g) + abs(b - skin_b)
            if diff > 14:
                alpha = min(255, int(round((diff - 10) * 5.8)))
                opx[x, y] = (max(0, int(r * 0.94)), max(0, int(g * 0.90)), max(0, int(b * 0.90)), alpha)
    return out


def split_heterochromia_eye_clean(feat, x_min, x_max, y_min, y_max, mode='pink'):
    """
    Ultra-clean 7-layer Eye Jelly separation for heterochromia chibi eyes:
      - Median-smoothed, outlier-rejected sclera almond (ZERO vertical chimney!)
      - True elliptical iris strictly excluding outer white sclera & outer lash ring
      - Upper lashes strictly outside the iris core (ZERO leftover dark ring inside sclera!)
      - Separate double eyelid crease strictly above upper lash
    """
    w, h = feat.size
    fpx = feat.load()

    # Step 1: Locate iris core center & exact radii by chromatic iris pixels
    sum_x = sum_y = cnt = 0
    xs_list, ys_list = [], []
    for y in range(y_min + 18, y_max - 4):
        for x in range(x_min + 10, x_max - 10):
            r, g, b, a = fpx[x, y]
            if a < 140:
                continue
            if mode == 'pink':
                is_iris_col = (r > 135 and (r - g) > 32 and b > 85)
            else:
                is_iris_col = (r > 155 and g > 90 and (r - b) > 55)
            if is_iris_col:
                sum_x += x; sum_y += y; cnt += 1
                xs_list.append(x); ys_list.append(y)

    xs_list.sort(); ys_list.sort()
    cx = sum_x / cnt if cnt > 0 else (x_min + x_max) / 2.0
    cy = sum_y / cnt if cnt > 0 else (y_min + y_max) / 2.0
    # Use 3rd..97th percentile bounds so stray pixels never distort iris radii!
    p03 = max(0, int(len(xs_list) * 0.02))
    p97 = min(len(xs_list) - 1, int(len(xs_list) * 0.98))
    rx = max(28.0, (xs_list[p97] - xs_list[p03]) * 0.52) if xs_list else 32.0
    ry = max(29.0, (ys_list[p97] - ys_list[p03]) * 0.53) if ys_list else 32.0
    # Ensure both eyes have matched vertical iris center height & generous coverage right up under upper lash!
    print(f'  Eye ({mode}): center=({cx:.1f},{cy:.1f}) radii=({rx:.1f},{ry:.1f})')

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

    # Step 2: Classify eye interior (white sclera + colored iris) strictly within eye socket box
    # Exclude crease zone (y < cy - ry * 1.18) so crease pixels NEVER affect sclera!
    raw_top = {}
    raw_bot = {}
    for x in range(x_min, x_max + 1):
        for y in range(int(cy - ry * 1.05), int(cy + ry * 1.12)):
            if y < y_min or y > y_max:
                continue
            r, g, b, a = fpx[x, y]
            if a < 90:
                continue
            lum = 0.299 * r + 0.587 * g + 0.114 * b
            sat = max(r, g, b) - min(r, g, b)
            # Eye interior = bright sclera OR saturated iris (NOT dark lashes!)
            is_bright_sclera = lum > 175 and sat < 65
            is_colored_iris = (r > 120 and (r - g) > 22) if mode == 'pink' else (r > 130 and (r - b) > 40)
            if is_bright_sclera or is_colored_iris:
                if x not in raw_top or y < raw_top[x]:
                    raw_top[x] = y
                if x not in raw_bot or y > raw_bot[x]:
                    raw_bot[x] = y

    # Median-smooth col_top and col_bot across a 9px window so ZERO spikes or chimneys can exist!
    valid_xs = sorted(raw_top.keys())
    if valid_xs:
        x_left, x_right = valid_xs[0], valid_xs[-1]
        for x in range(x_left, x_right + 1):
            t_win = [raw_top[xx] for xx in range(x - 4, x + 5) if xx in raw_top]
            b_win = [raw_bot[xx] for xx in range(x - 4, x + 5) if xx in raw_bot]
            if not t_win or not b_win:
                continue
            t_win.sort(); b_win.sort()
            # Slightly extend top +4px underneath upper lash so gazing up never leaves a gap!
            top_y = max(int(cy - ry * 1.06), t_win[len(t_win) // 2] - 4)
            bot_y = min(int(cy + ry * 1.08), b_win[len(b_win) // 2] + 1)
            span = max(1, bot_y - top_y)
            for y in range(top_y, bot_y + 1):
                t = (y - top_y) / span
                shadow = max(0.0, 1.0 - t / 0.34)
                sr = int(round(254 - shadow * 24))
                sg = int(round(252 - shadow * 22))
                sb = int(round(255 - shadow * 10))
                sa = 215 if (y == top_y or y == bot_y) else 255
                sc_px[x, y] = (sr, sg, sb, sa)

    # Step 3: Populate crease, upper/lower lashes, iris, main highlight, and sub highlight
    for y in range(y_min, y_max + 1):
        for x in range(x_min, x_max + 1):
            r, g, b, a = fpx[x, y]
            if a < 18:
                continue
            lum = 0.299 * r + 0.587 * g + 0.114 * b
            sat = max(r, g, b) - min(r, g, b)
            dx = (x - cx) / rx
            dy = (y - cy) / ry
            d = math.hypot(dx, dy)

            # 3a) Double eyelid crease: thin warm line strictly above upper lash arch
            if y < cy - ry * 1.18 and lum > 80 and lum < 238:
                cr_px[x, y] = (r, g, b, a)
                continue

            # 3b) Upper & Lower lashes: ONLY true thick upper eyelid lashes (above eye midline) and subtle lower lash!
            is_upper_lash_band = (y < cy - ry * 0.80 and lum < 145)
            is_outer_lash = (d > 1.02 and lum < 125 and y <= cy - ry * 0.06)
            is_lower_lash = (y > cy + ry * 0.94 and lum < 145)

            if is_upper_lash_band or is_outer_lash:
                lu_px[x, y] = (r, g, b, a)
                continue
            if is_lower_lash:
                ll_px[x, y] = (r, g, b, a)
                continue

            # 3c) Clean elliptical iris strictly inside d <= 0.99 (excludes white outer sclera!)
            if d > 0.99:
                continue
            # Also exclude pure neutral white outer sclera corners if d > 0.84
            if d > 0.84 and lum > 228 and sat < 24:
                continue

            edge_fade = 1.0 if d < 0.89 else max(0.0, (0.99 - d) / 0.10)
            ea = int(round(a * edge_fade))

            # Separate glossy highlights & fill smooth iris base underneath!
            is_main_hl = d < 0.86 and lum > 222 and sat < 64 and y < cy + ry * 0.36
            is_sub_hl = (
                d < 0.84
                and y >= cy + ry * 0.26
                and lum > 206
                and (r > 218 and (b > 170 if mode == 'pink' else g > 175))
            )

            t_y = max(0.0, min(1.0, (y - (cy - ry)) / (2.0 * ry)))
            if is_main_hl:
                hm_px[x, y] = (r, g, b, ea)
                if mode == 'pink':
                    ir_px[x, y] = (int(138 + t_y * 92), int(38 + t_y * 78), int(118 + t_y * 72), ea)
                else:
                    ir_px[x, y] = (int(182 + t_y * 68), int(105 + t_y * 95), int(26 + t_y * 55), ea)
            elif is_sub_hl:
                hs_px[x, y] = (r, g, b, int(round(ea * 0.82)))
                if mode == 'pink':
                    ir_px[x, y] = (int(r * 0.68 + 235 * 0.32), int(g * 0.58 + 110 * 0.42), int(b * 0.72 + 185 * 0.28), ea)
                else:
                    ir_px[x, y] = (int(r * 0.76 + 245 * 0.24), int(g * 0.68 + 178 * 0.32), int(b * 0.52 + 62 * 0.48), ea)
            else:
                ir_px[x, y] = (r, g, b, ea)

    # Step 4: Fill top cap of iris slightly upward (+6px behind upper lash) so pitching head down NEVER shows a white gap above the iris!
    for y in range(int(cy - ry * 1.06), int(cy - ry * 0.68)):
        for x in range(int(cx - rx * 0.85), int(cx + rx * 0.85)):
            dx = (x - cx) / (rx * 0.94)
            dy = (y - (cy - 4)) / (ry * 1.04)
            if math.hypot(dx, dy) <= 0.96 and ir_px[x, y][3] < 200:
                if mode == 'pink':
                    ir_px[x, y] = (92, 26, 98, 255)
                else:
                    ir_px[x, y] = (128, 66, 22, 255)

    # Clean tiny dust islands from lashes & crease
    lashes_upper = keep_largest_components(lashes_upper, min_pixels=18)
    crease = keep_largest_components(crease, min_pixels=8)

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


def split_open_mouth_clean(expr_alt):
    """Split open smiling mouth cleanly: crisp outer lip outline ONLY on mouth_lip_open, smooth interior on cavity/teeth/tongue."""
    w, h = expr_alt.size
    epx = expr_alt.load()

    # Build mouth silhouette mask
    mask = bytearray(w * h)
    for y in range(592, 654):
        for x in range(388, 472):
            if epx[x, y][3] > 35:
                mask[y * w + x] = 1

    cavity = new_empty(w, h)
    teeth = new_empty(w, h)
    tongue = new_empty(w, h)
    lip_open = new_empty(w, h)
    cpx, tpx, gpx, lpx = cavity.load(), teeth.load(), tongue.load(), lip_open.load()

    for y in range(592, 654):
        for x in range(388, 472):
            r, g, b, a = epx[x, y]
            if a < 18:
                continue
            lum = 0.299 * r + 0.587 * g + 0.114 * b
            # Outer contour: within 3px of transparent exterior AND dark!
            near_edge = any(
                not mask[(y + dy) * w + (x + dx)]
                for dy in range(-3, 4) for dx in range(-3, 4)
                if 0 <= y + dy < h and 0 <= x + dx < w
            )
            is_outline = near_edge and (lum < 125)
            is_teeth = (not is_outline) and lum > 205 and abs(r - b) < 35 and y <= 616
            is_tongue = (not is_outline) and (not is_teeth) and r > 180 and g > 105 and y >= 618

            if is_outline:
                # Despill olive tint into rich warm dark-berry outline
                lpx[x, y] = (min(110, r), min(68, int(min(g, r * 0.72))), min(88, b), a)
                cpx[x, y] = (145, 56, 74, int(round(a * 0.90)))
            else:
                cpx[x, y] = (156, 62, 82, a)
                if is_teeth:
                    tpx[x, y] = (min(255, r + 4), min(255, g + 4), min(255, b + 6), a)
                elif is_tongue:
                    gpx[x, y] = (r, g, b, a)
                else:
                    cpx[x, y] = (r, g, b, a)
    return cavity, teeth, tongue, lip_open


def render_supersampled_pout_mouth(w, h, mcx, mcy):
    ss = 4
    box = 64
    canvas = Image.new('RGBA', (box * ss, box * ss), (0, 0, 0, 0))
    draw = ImageDraw.Draw(canvas)
    c = (box * ss) // 2
    rx, ry = 13 * ss, 11 * ss
    draw.ellipse([c - rx - 3 * ss, c - ry - 3 * ss, c + rx + 3 * ss, c + ry + 3 * ss], fill=(72, 34, 58, 255))
    draw.ellipse([c - rx, c - ry, c + rx, c + ry], fill=(168, 66, 92, 255))
    draw.ellipse([c - int(rx * 0.78), c - int(ry * 0.15), c + int(rx * 0.78), c + int(ry * 0.98)], fill=(238, 128, 146, 255))
    draw.ellipse([c - int(rx * 0.42), c - int(ry * 0.55), c - int(rx * 0.08), c - int(ry * 0.22)], fill=(255, 224, 232, 210))
    small = canvas.resize((box, box), Image.Resampling.LANCZOS)
    out = new_empty(w, h)
    out.alpha_composite(small, (int(round(mcx - box / 2)), int(round(mcy - box / 2))))
    return out


def render_supersampled_starry_eye(w, h, ecx, ecy, tint='pink'):
    ss = 4
    box = 96
    canvas = Image.new('RGBA', (box * ss, box * ss), (0, 0, 0, 0))
    draw = ImageDraw.Draw(canvas)
    c = (box * ss) // 2
    glow_col = (255, 210, 245, 115) if tint == 'pink' else (255, 238, 175, 115)
    draw.ellipse([c - 24 * ss, c - 24 * ss, c + 24 * ss, c + 24 * ss], fill=glow_col)
    canvas = canvas.filter(ImageFilter.GaussianBlur(radius=4 * ss))
    draw = ImageDraw.Draw(canvas)
    outer_pts = star4_polygon(c, c, 24 * ss, 26 * ss, 7 * ss)
    outer_col = (255, 220, 120, 245) if tint == 'pink' else (255, 246, 170, 245)
    draw.polygon(outer_pts, fill=outer_col)
    inner_pts = star4_polygon(c, c, 19 * ss, 21 * ss, 5 * ss)
    draw.polygon(inner_pts, fill=(255, 255, 255, 255))
    mini1 = star4_polygon(c - 17 * ss, c - 14 * ss, 7 * ss, 8 * ss, 2.2 * ss)
    mini2 = star4_polygon(c + 16 * ss, c + 15 * ss, 6 * ss, 7 * ss, 2.0 * ss)
    draw.polygon(mini1, fill=(255, 255, 255, 240))
    draw.polygon(mini2, fill=(255, 242, 196, 235))
    small = canvas.resize((box, box), Image.Resampling.LANCZOS)
    out = new_empty(w, h)
    out.alpha_composite(small, (int(round(ecx - box / 2)), int(round(ecy - box / 2))))
    return out


def build_neck_shadow(body_inner):
    w, h = body_inner.size
    bpx = body_inner.load()
    out = new_empty(w, h)
    opx = out.load()
    ncx, ncy, nrx, nry = 432.0, 655.0, 42.0, 24.0
    for y in range(int(ncy - 28), int(ncy + 30)):
        for x in range(int(ncx - 48), int(ncx + 48)):
            if bpx[x, y][3] < 100:
                continue
            d = math.hypot((x - ncx) / nrx, (y - ncy) / nry)
            if d < 1.0:
                falloff = (1.0 - d) ** 1.5
                opx[x, y] = (115, 76, 132, int(round(falloff * 115)))
    return out


def split_skirt_clean(body_inner):
    """
    Extract ONLY the starry dress skirt + white frills cleanly from body_inner,
    strictly stripping ALL thigh skin AND dark thigh/sock outline stubs below the white frill!
    """
    w, h = body_inner.size
    bpx = body_inner.load()
    skirt = new_empty(w, h)
    spx = skirt.load()

    # For each column x, scan upward from y=932 to find the bottom of the white frill!
    # The white frill sits above y=922 and has high luminance + cool/neutral tint (b >= 195),
    # whereas thighs below it have warm peach skin (r - b > 16) and dark boot/sock lines below y=924.
    for x in range(255, 608):
        # Find lowest white-frill or navy-skirt pixel above the thigh/sock zone
        frill_bot = -1
        for y in range(922, 762, -1):
            r, g, b, a = bpx[x, y]
            if a < 60:
                continue
            is_white_frill = (r > 200 and g > 195 and b > 205 and (r - b) < 16)
            is_navy_skirt = (b > 75 and b > r + 15)
            if is_white_frill or is_navy_skirt:
                # Include +4px below the white frill for its crisp dark-indigo bottom hem outline!
                frill_bot = min(924, y + 4)
                break
        if frill_bot < 780:
            continue
        for y in range(765, frill_bot + 1):
            r, g, b, a = bpx[x, y]
            if a == 0:
                continue
            # Exclude warm peach thigh skin peeking right under frill curve
            if y > 888 and r > 205 and b < 208 and (r - b) > 18:
                continue
            if y < 782:
                fade = (y - 765) / 17.0
                spx[x, y] = (r, g, b, int(round(a * fade)))
            else:
                spx[x, y] = (r, g, b, a)

    return keep_largest_components(skirt, min_pixels=200)


def split_cape_upper_lower(cape_torso):
    w, h = cape_torso.size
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
            if y <= sy:
                upx[x, y] = (r, g, b, a)
            elif y <= sy + 14:
                fade = max(0.0, 1.0 - (y - sy) / 14.0)
                upx[x, y] = (r, g, b, int(round(a * fade)))
            if y >= sy - 30:
                if y < sy - 14:
                    fade = max(0.0, (y - (sy - 30)) / 16.0)
                    lpx[x, y] = (r, g, b, int(round(a * fade)))
                else:
                    lpx[x, y] = (r, g, b, a)
    return cape_collar, cape_lower


def split_bangs_sides_buns_clean(bangs_buns):
    """
    Split nb3_hair_bangs_buns with:
      - Upward-extended (+24px) hair root cap tucked safely behind hood_main so nodding/pitching NEVER exposes pale forehead!
      - Generous soft overlap between hair_bangs and hair_side_R/L so swaying NEVER opens a gap!
    """
    w, h = bangs_buns.size
    bpx = bangs_buns.load()

    # First create a version with +24px upward root extension along the top contour (hidden under hood_main!)
    ext = bangs_buns.copy()
    epx = ext.load()
    for x in range(180, 685):
        top_y = next((y for y in range(395, 520) if bpx[x, y][3] > 200), None)
        if top_y is None:
            continue
        # Sample clean lavender hair color 8px below top_y
        sr, sg, sb, _ = bpx[x, min(h - 1, top_y + 8)]
        for dy in range(1, 25):
            ty = top_y - dy
            if ty >= 380 and epx[x, ty][3] < 200:
                epx[x, ty] = (sr, sg, sb, 255)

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
            r, g, b, a = epx[x, y]
            if a == 0:
                continue

            # Braided buns (only from original bangs_buns pixels, not upward bangs extension)
            oa = bpx[x, y][3]
            if oa > 0 and x <= 252 and y >= 455:
                fade = 1.0 if x <= 236 else max(0.0, 1.0 - (x - 236) / 16.0)
                br_px[x, y] = (bpx[x, y][0], bpx[x, y][1], bpx[x, y][2], int(round(oa * fade)))
            if oa > 0 and x >= 598 and y >= 450:
                fade = 1.0 if x >= 614 else max(0.0, (x - 598) / 16.0)
                bl_px[x, y] = (bpx[x, y][0], bpx[x, y][1], bpx[x, y][2], int(round(oa * fade)))

            # Left & Right framing side locks (generous tuck under center bangs!)
            if 220 <= x <= 362:
                fade_l = 1.0 if x >= 232 else max(0.0, (x - 220) / 12.0)
                fade_r = 1.0 if x <= 338 else max(0.0, 1.0 - (x - 338) / 24.0)
                sr_px[x, y] = (r, g, b, int(round(a * fade_l * fade_r)))
            if 502 <= x <= 630:
                fade_r = 1.0 if x <= 618 else max(0.0, 1.0 - (x - 618) / 12.0)
                fade_l = 1.0 if x >= 526 else max(0.0, (x - 502) / 24.0)
                sl_px[x, y] = (r, g, b, int(round(a * fade_l * fade_r)))

            # Center bangs (with upward root extension tucked behind hood_main!)
            if 312 <= x <= 552 and y <= 575:
                fade_l = 1.0 if x >= 332 else max(0.0, (x - 312) / 20.0)
                fade_r = 1.0 if x <= 532 else max(0.0, 1.0 - (x - 532) / 20.0)
                bg_px[x, y] = (r, g, b, int(round(a * fade_l * fade_r)))

    return bun_R, bun_L, side_R, side_L, bangs


def split_belt_and_star_charm(belt_acc):
    w, h = belt_acc.size
    apx = belt_acc.load()
    pouch_belt = new_empty(w, h)
    star_charm = new_empty(w, h)
    pb_px = pouch_belt.load()
    sc_px = star_charm.load()
    for y in range(h):
        for x in range(w):
            r, g, b, a = apx[x, y]
            if a == 0:
                continue
            is_charm = (x <= 398 and y >= 826) or (x <= 388 and y >= 816 and (r > 180 and g > 140))
            if is_charm:
                sc_px[x, y] = (r, g, b, a)
            else:
                pb_px[x, y] = (r, g, b, a)
    return pouch_belt, star_charm


def main():
    print('Running v2 QA-polished 47-part Chibi Live2D extraction...')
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
    MID_X = W // 2

    master.save(os.path.join(OUT_MODEL_DIR, 'master_front.png'))

    # 1. Hood, cat ears & star hairpins (strict ear isolation + clean underpaint!)
    hood_main, cat_ear_R, cat_ear_L, star_hairpin = extract_hood_ears_and_stars(master)

    # 2. Body, arms, cape, clean skirt, belt & charms
    arm_R = filter_copy(arms, lambda x, y, r, g, b, a: x < MID_X)
    arm_L = filter_copy(arms, lambda x, y, r, g, b, a: x >= MID_X)
    cape_collar, cape_lower = split_cape_upper_lower(cape_torso)
    skirt_pleated = split_skirt_clean(body_inner)
    pouch_belt, star_charm = split_belt_and_star_charm(belt_acc)
    neck_shadow = build_neck_shadow(body_inner)

    # 3. Bangs, side hair (with upward root extension tucked under hood!), and hair buns
    bun_R, bun_L, hair_side_R, hair_side_L, hair_bangs = split_bangs_sides_buns_clean(bangs_buns)

    # 4. Eyebrows, 7-layer heterochromia jelly eyes, STRICTLY isolated closed eyes, starry eyes
    def tint_brow(x, y, r, g, b, a):
        if not (455 <= y <= 495):
            return False
        lum = 0.299 * r + 0.587 * g + 0.114 * b
        strength = max(0.35, min(1.0, (255 - lum) / 140.0 + 0.45))
        return (int(96 * strength + 35), int(62 * strength + 22), int(146 * strength + 42), a)

    brow_R = keep_largest_components(
        filter_copy(feat_neutral, lambda x, y, r, g, b, a: tint_brow(x, y, r, g, b, a) if x < MID_X else False),
        min_pixels=12,
    )
    brow_L = keep_largest_components(
        filter_copy(feat_neutral, lambda x, y, r, g, b, a: tint_brow(x, y, r, g, b, a) if x >= MID_X else False),
        min_pixels=12,
    )

    eye_R = split_heterochromia_eye_clean(feat_neutral, 260, MID_X - 10, 502, 608, mode='pink')
    eye_L = split_heterochromia_eye_clean(feat_neutral, MID_X + 10, 600, 502, 608, mode='amber')

    # FIX #1: Strictly exclude open-mouth zone (x in 390..470, y >= 590) from closed eyes!
    eye_R_closed = keep_largest_components(
        filter_copy(expr_alt, lambda x, y, r, g, b, a: 520 <= y <= 592 and x <= 394),
        min_pixels=30,
    )
    eye_L_closed = keep_largest_components(
        filter_copy(expr_alt, lambda x, y, r, g, b, a: 520 <= y <= 592 and x >= 468),
        min_pixels=30,
    )

    eye_R_starry = render_supersampled_starry_eye(W, H, eye_R['center_px'][0], eye_R['center_px'][1], tint='pink')
    eye_L_starry = render_supersampled_starry_eye(W, H, eye_L['center_px'][0], eye_L['center_px'][1], tint='amber')

    # 5. Clean 6-layer mouth kit
    mouth_closed = extract_cat_mouth_closed(master)
    mouth_cavity, mouth_teeth, mouth_tongue, mouth_lip_open = split_open_mouth_clean(expr_alt)
    mouth_pout = render_supersampled_pout_mouth(W, H, 430, 621)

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
        {'id': 'bun_R', 'name': 'Right Braided Hair Bun', 'nameZh': '右侧麻花丸子头', 'group': 'hair', 'zIndex': 11, 'pivot': [225 / W, 535 / H], 'meshCols': 6, 'meshRows': 6, **saved['bun_R']},
        {'id': 'bun_L', 'name': 'Left Braided Hair Bun', 'nameZh': '左侧麻花丸子头', 'group': 'hair', 'zIndex': 12, 'pivot': [638 / W, 530 / H], 'meshCols': 6, 'meshRows': 6, **saved['bun_L']},
        {'id': 'face_base', 'name': 'Chibi Face (4x4 Bezier)', 'nameZh': 'Q版脸部底模（四阶贝塞尔）', 'group': 'head', 'zIndex': 13, 'pivot': head_pivot, 'meshCols': 14, 'meshRows': 14, **saved['face_base']},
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
        {'id': 'mouth_cavity', 'name': 'Mouth Cavity (Mask)', 'nameZh': '口腔内壁（蒙版）', 'group': 'face', 'zIndex': 32, 'pivot': mouth_center, 'meshCols': 8, 'meshRows': 6, **saved['mouth_cavity']},
        {'id': 'mouth_tongue', 'name': 'Mouth Tongue', 'nameZh': '舌头（蒙版裁剪）', 'group': 'face', 'zIndex': 33, 'pivot': mouth_center, 'meshCols': 6, 'meshRows': 4, 'clipBy': 'mouth_cavity', **saved['mouth_tongue']},
        {'id': 'mouth_teeth', 'name': 'Upper Teeth', 'nameZh': '上排牙齿（蒙版裁剪）', 'group': 'face', 'zIndex': 34, 'pivot': mouth_center, 'meshCols': 6, 'meshRows': 2, 'clipBy': 'mouth_cavity', **saved['mouth_teeth']},
        {'id': 'mouth_lip_open', 'name': 'Open Lip Outline', 'nameZh': '张口唇线（A/I/E）', 'group': 'face', 'zIndex': 35, 'pivot': mouth_center, 'meshCols': 8, 'meshRows': 6, **saved['mouth_lip_open']},
        {'id': 'mouth_pout', 'name': 'Rounded Pout O/U', 'nameZh': '嘟嘴圆唇（O/U 专用）', 'group': 'face', 'zIndex': 36, 'pivot': mouth_center, 'meshCols': 6, 'meshRows': 6, **saved['mouth_pout']},
        {'id': 'mouth_closed', 'name': 'Cat Smile Mouth (ω)', 'nameZh': '闭口猫猫嘴（ω）', 'group': 'face', 'zIndex': 37, 'pivot': mouth_center, 'meshCols': 8, 'meshRows': 4, **saved['mouth_closed']},
        {'id': 'brow_R', 'name': 'Right Eyebrow (Path)', 'nameZh': '右眉毛（三点曲线）', 'group': 'face', 'zIndex': 38, 'pivot': [338 / W, 474 / H], 'meshCols': 8, 'meshRows': 2, **saved['brow_R']},
        {'id': 'brow_L', 'name': 'Left Eyebrow (Path)', 'nameZh': '左眉毛（三点曲线）', 'group': 'face', 'zIndex': 39, 'pivot': [500 / W, 470 / H], 'meshCols': 8, 'meshRows': 2, **saved['brow_L']},
        {'id': 'hair_side_R', 'name': 'Right Framing Hair', 'nameZh': '右修脸侧发（独立物理）', 'group': 'hair', 'zIndex': 40, 'pivot': [290 / W, 435 / H], 'meshCols': 10, 'meshRows': 12, **saved['hair_side_R']},
        {'id': 'hair_side_L', 'name': 'Left Framing Hair', 'nameZh': '左修脸侧发（独立物理）', 'group': 'hair', 'zIndex': 41, 'pivot': [574 / W, 435 / H], 'meshCols': 10, 'meshRows': 12, **saved['hair_side_L']},
        {'id': 'hair_bangs', 'name': 'Center Lavender Bangs', 'nameZh': '中分淡紫刘海', 'group': 'hair', 'zIndex': 42, 'pivot': [0.5, 422 / H], 'meshCols': 14, 'meshRows': 10, **saved['hair_bangs']},
        {'id': 'cat_ear_R', 'name': 'Right Plush Cat Ear', 'nameZh': '右软萌猫耳（弹性物理）', 'group': 'accessory', 'zIndex': 43, 'pivot': [315 / W, 265 / H], 'meshCols': 8, 'meshRows': 8, **saved['cat_ear_R']},
        {'id': 'cat_ear_L', 'name': 'Left Plush Cat Ear', 'nameZh': '左软萌猫耳（弹性物理）', 'group': 'accessory', 'zIndex': 44, 'pivot': [550 / W, 265 / H], 'meshCols': 8, 'meshRows': 8, **saved['cat_ear_L']},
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
        'modelName': '星猫小魔女 · NB3 Chibi Live2D v2',
        'version': '2.0.0-chibi-nb3-47-polished',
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

    # Generate 4x4 zoomed AFTER parts audit sheet (exact same layout as qa_01_before_parts_audit.png!)
    inspect_ids = [
        'eye_R_sclera', 'eye_R_iris', 'eye_R_lashes_upper', 'eye_R_closed',
        'eye_L_sclera', 'eye_L_iris', 'eye_L_lashes_upper', 'eye_L_closed',
        'hood_main', 'cat_ear_R', 'cat_ear_L', 'star_hairpin',
        'skirt_pleated', 'body_inner', 'mouth_lip_open', 'mouth_pout',
    ]
    cols, rows = 4, 4
    cell_w, cell_h = 260, 260
    sheet = Image.new('RGBA', (cols * cell_w, rows * cell_h), (28, 32, 44, 255))
    draw = ImageDraw.Draw(sheet)
    for idx, pid in enumerate(inspect_ids):
        r, c = divmod(idx, cols)
        ox, oy = c * cell_w, r * cell_h
        for y in range(oy + 24, oy + cell_h - 6, 12):
            for x in range(ox + 6, ox + cell_w - 6, 12):
                col = (52, 58, 74, 255) if ((x // 12 + y // 12) % 2 == 0) else (38, 43, 56, 255)
                draw.rectangle([x, y, min(ox + cell_w - 7, x + 11), min(oy + cell_h - 7, y + 11)], fill=col)
        im = Image.open(os.path.join(OUT_PARTS_DIR, f'{pid}.png')).convert('RGBA')
        max_s = cell_w - 28
        scale = min(max_s / im.width, (cell_h - 44) / im.height, 3.0)
        nw, nh = max(1, int(im.width * scale)), max(1, int(im.height * scale))
        resized = im.resize((nw, nh), Image.Resampling.NEAREST if scale >= 2 else Image.Resampling.LANCZOS)
        px = ox + (cell_w - nw) // 2
        py = oy + 26 + ((cell_h - 32) - nh) // 2
        sheet.alpha_composite(resized, (px, py))
        draw.text((ox + 10, oy + 6), f'{pid} ({im.width}x{im.height})', fill=(130, 245, 190, 255))

    out_audit = os.path.join(ART_DIR, 'qa_02_after_parts_audit.png')
    sheet.save(out_audit)
    print(f'Emitted {len(clean_parts)} v2 polished parts + saved {out_audit}')


if __name__ == '__main__':
    main()
