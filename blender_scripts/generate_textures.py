"""
Pre-generate crisp Initial D textures (Fujiwara Tofu Shop door decal, Gunma 55 license plate,
and seamless asphalt road surface with Japanese touge lane markings) using Pillow.
"""

import os
import random
from PIL import Image, ImageDraw, ImageFont, ImageFilter

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
TEX_DIR = os.path.join(ROOT_DIR, "blend_sources", "textures")
os.makedirs(TEX_DIR, exist_ok=True)


def find_jp_font():
    candidates = [
        "/System/Library/Fonts/ヒラギノ角ゴシック W6.ttc",
        "/System/Library/Fonts/ヒラギノ角ゴシック W8.ttc",
        "/System/Library/Fonts/ヒラギノ角ゴシック W4.ttc",
        "/System/Library/Fonts/Hiragino Sans GB.ttc",
        "/System/Library/Fonts/Supplemental/Songti.ttc",
        "/Library/Fonts/Arial Unicode.ttf",
    ]
    for p in candidates:
        if os.path.exists(p):
            return p
    return None


def make_tofu_decal(font_path):
    out = os.path.join(TEX_DIR, "fujiwara_tofu_decal.png")
    w, h = 1024, 256
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    if font_path:
        f_main = ImageFont.truetype(font_path, 100)
        f_sub = ImageFont.truetype(font_path, 56)
        draw.text((28, 66), "藤原とうふ店", fill=(16, 16, 20, 248), font=f_main)
        draw.text((668, 94), "(自家用)", fill=(16, 16, 20, 240), font=f_sub)
    else:
        draw.text((60, 100), "FUJIWARA TOFU SHOP", fill=(16, 16, 20, 248))
    img.save(out)
    print(f"[Tex] Saved {out}")


def make_gunma_plate(font_path):
    out = os.path.join(TEX_DIR, "gunma_plate.png")
    w, h = 512, 256
    img = Image.new("RGBA", (w, h), (242, 244, 236, 255))
    draw = ImageDraw.Draw(img)
    draw.rectangle([6, 6, w - 7, h - 7], outline=(28, 68, 42, 255), width=6)
    # Two plate bolt circles
    draw.ellipse([102, 24, 120, 42], fill=(160, 165, 160, 255))
    draw.ellipse([392, 24, 410, 42], fill=(160, 165, 160, 255))
    if font_path:
        f_top = ImageFont.truetype(font_path, 56)
        f_kana = ImageFont.truetype(font_path, 66)
        f_num = ImageFont.truetype(font_path, 108)
        draw.text((146, 20), "群馬 55", fill=(18, 74, 36, 255), font=f_top)
        draw.text((28, 126), "お", fill=(18, 74, 36, 255), font=f_kana)
        draw.text((112, 102), "13-954", fill=(18, 74, 36, 255), font=f_num)
    else:
        draw.text((110, 110), "GUNMA 55 13-954", fill=(18, 74, 36, 255))
    img.save(out)
    print(f"[Tex] Saved {out}")


def make_road_asphalt():
    """
    Seamless Japanese Touge asphalt texture (U = across road 0..1, V = along road).
    Includes dark weathered tarmac grain, tire groove wear, white side edge lines,
    and iconic Japanese orange-yellow center line!
    """
    out = os.path.join(TEX_DIR, "touge_asphalt.png")
    w, h = 1024, 1024
    rng = random.Random(86)
    img = Image.new("RGB", (w, h), (38, 40, 44))
    px = img.load()

    # Procedural fine tarmac noise + subtle wheel-track polish
    for y in range(h):
        for x in range(w):
            u = x / w
            # Wheel tracks around u=0.25..0.38 and u=0.62..0.75 are slightly darker/smoother
            track_darken = 0
            for tc in (0.28, 0.72):
                d = abs(u - tc)
                if d < 0.14:
                    track_darken -= int(7 * (1.0 - d / 0.14))
            n = rng.randint(-9, 9)
            base = 42 + track_darken + n
            px[x, y] = (
                max(14, min(90, base)),
                max(14, min(92, base + 1)),
                max(16, min(96, base + 3)),
            )

    draw = ImageDraw.Draw(img)

    # Subtle cracks / tar seams
    for _ in range(14):
        sx = rng.randint(80, w - 80)
        sy = rng.randint(0, h - 1)
        pts = [(sx, sy)]
        for _ in range(8):
            sx += rng.randint(-14, 14)
            sy += rng.randint(15, 45)
            pts.append((sx, sy % h))
        draw.line(pts, fill=(22, 23, 26), width=2)

    # White solid edge lines (Japanese touge shoulder markers)
    edge_l = int(w * 0.055)
    edge_r = int(w * 0.945)
    draw.rectangle([edge_l - 8, 0, edge_l + 8, h], fill=(208, 210, 205))
    draw.rectangle([edge_r - 8, 0, edge_r + 8, h], fill=(208, 210, 205))

    # Iconic Japanese Touge solid orange-yellow center no-passing line
    cx = w // 2
    draw.rectangle([cx - 10, 0, cx + 10, h], fill=(218, 152, 28))

    # Slight weathering speckle over paint
    for _ in range(1800):
        rx = rng.choice([rng.randint(cx - 12, cx + 12), rng.randint(edge_l - 10, edge_l + 10), rng.randint(edge_r - 10, edge_r + 10)])
        ry = rng.randint(0, h - 1)
        draw.point((rx, ry), fill=(46, 48, 52))

    img = img.filter(ImageFilter.GaussianBlur(radius=0.5))
    img.save(out)
    print(f"[Tex] Saved {out}")


def make_highway_asphalt():
    """
    Seamless 4-lane Tokyo Wangan / Shutoko C1 Expressway asphalt texture:
    4 dark high-speed tarmac lanes, solid white outer shoulders, and 3 crisp dashed Japanese lane dividers!
    """
    out = os.path.join(TEX_DIR, "wangan_asphalt.png")
    w, h = 1024, 1024
    rng = random.Random(300)
    img = Image.new("RGB", (w, h), (34, 37, 43))
    px = img.load()

    for y in range(h):
        for x in range(w):
            u = x / w
            # 4 polished lane centers at 0.14, 0.38, 0.62, 0.86
            darken = 0
            for lc in (0.14, 0.38, 0.62, 0.86):
                d = abs(u - lc)
                if d < 0.08:
                    darken -= int(6 * (1.0 - d / 0.08))
            n = rng.randint(-7, 7)
            base = 40 + darken + n
            px[x, y] = (
                max(14, min(86, base)),
                max(15, min(89, base + 2)),
                max(18, min(95, base + 5)),
            )

    draw = ImageDraw.Draw(img)
    # Solid white outer highway edge lines
    edge_l = int(w * 0.035)
    edge_r = int(w * 0.965)
    draw.rectangle([edge_l - 6, 0, edge_l + 6, h], fill=(220, 224, 228))
    draw.rectangle([edge_r - 6, 0, edge_r + 6, h], fill=(220, 224, 228))

    # 3 crisp dashed white lane dividers (4 full highway lanes!)
    for frac in (0.267, 0.500, 0.733):
        lx = int(w * frac)
        for seg_y in range(0, h, 256):
            draw.rectangle([lx - 5, seg_y + 24, lx + 5, seg_y + 152], fill=(222, 226, 232))

    img = img.filter(ImageFilter.GaussianBlur(radius=0.45))
    img.save(out)
    print(f"[Tex] Saved {out}")


def make_hk_lungcheung_asphalt():
    """
    Authentic sunlit Hong Kong Lung Cheung Road (龍翔道 Route 7) 3-lane carriageway texture:
    Matches real HK Street View: medium-light sunlit concrete-grey asphalt (not pitch black!),
    iconic HK DOUBLE YELLOW no-stopping lines along left kerb, crisp dashed white lane lines,
    solid white right fast-lane edge line, and white HK directional lane arrows!
    """
    out = os.path.join(TEX_DIR, "hk_lungcheung_asphalt.png")
    w, h = 1024, 1024
    rng = random.Random(700)
    # Real HK sunlit tarmac is warm medium-light slate grey (~108..126 RGB)!
    img = Image.new("RGB", (w, h), (112, 114, 118))
    px = img.load()

    for y in range(h):
        for x in range(w):
            u = x / w
            # 3 subtle tire-wear bands along lane centers (0.19, 0.50, 0.81)
            darken = 0
            for lc in (0.19, 0.50, 0.81):
                d = abs(u - lc)
                if d < 0.11:
                    darken -= int(11 * (1.0 - d / 0.11))
            n = rng.randint(-9, 9)
            base = 116 + darken + n
            px[x, y] = (
                max(62, min(156, base)),
                max(62, min(156, base + 1)),
                max(64, min(160, base + 2)),
            )

    draw = ImageDraw.Draw(img)

    # Subtle asphalt expansion joints & patch seams
    for sy in (256, 768):
        draw.line([(0, sy), (w, sy)], fill=(86, 88, 92), width=2)

    # Iconic HK DOUBLE YELLOW no-stopping lines on LEFT kerbside (since HK drives on the LEFT!)
    yl1 = int(w * 0.032)
    yl2 = int(w * 0.052)
    draw.rectangle([yl1 - 4, 0, yl1 + 4, h], fill=(238, 192, 34))
    draw.rectangle([yl2 - 4, 0, yl2 + 4, h], fill=(238, 192, 34))

    # Crisp white fast-lane edge line on RIGHT side (next to central median barrier)
    edge_r = int(w * 0.958)
    draw.rectangle([edge_r - 7, 0, edge_r + 7, h], fill=(240, 242, 244))

    # 2 crisp dashed white lane dividers (authentic 3-lane HK expressway!)
    for frac in (0.355, 0.660):
        lx = int(w * frac)
        for seg_y in range(0, h, 256):
            draw.rectangle([lx - 6, seg_y + 22, lx + 6, seg_y + 148], fill=(242, 244, 246))

    # Subtle weathered white forward lane arrows (HK Transport Dept elongated arrow style)
    for frac in (0.20, 0.505, 0.81):
        ax = int(w * frac)
        ay = 560
        draw.rectangle([ax - 7, ay - 35, ax + 7, ay + 55], fill=(224, 226, 228))
        draw.polygon([(ax - 22, ay - 30), (ax + 22, ay - 30), (ax, ay - 88)], fill=(224, 226, 228))

    img = img.filter(ImageFilter.GaussianBlur(radius=0.4))
    img.save(out)
    print(f"[Tex] Saved {out}")


def make_hk_building_facades():
    """
    Generate 4 authentic Hong Kong architectural building facade textures (tileable in world meters!)
    based directly on real Lung Cheung Road Street View (Wong Tai Sin, Tin Ma, Diamond Hill, Choi Hung):
      1. hk_housing_cream.png   — White/cream HK HOS & public estates (天馬苑, 龍蟠苑, 畢架山)
      2. hk_housing_khaki.png   — Warm khaki-beige & dark recessed balcony grid (黃大仙下邨 / 上邨)
      3. hk_choihung_rainbow.png — Iconic Choi Hung Estate white grid with pastel rainbow balcony panels!
      4. hk_commercial_glass.png — Modern HK blue-silver glass curtain wall (荷里活廣場, 星河明居)
    """
    rng = random.Random(8520)

    # 1. Cream/White HK Public Housing / HOS Towers (matches bus_view_25.jpg & diamond_hill.jpg!)
    out1 = os.path.join(TEX_DIR, "hk_housing_cream.png")
    w, h = 512, 512
    img = Image.new("RGB", (w, h), (222, 218, 206))
    draw = ImageDraw.Draw(img)
    cols, rows = 8, 12
    cw, rh = w // cols, h // rows
    for r in range(rows):
        y0 = r * rh
        # Floor slab horizontal shadow band
        draw.rectangle([0, y0, w, y0 + 4], fill=(182, 178, 166))
        for c in range(cols):
            x0 = c * cw
            # Vertical concrete fin / column
            draw.rectangle([x0, y0, x0 + 6, y0 + rh], fill=(208, 204, 192))
            if c == 3:
                # Classic dark recessed HK estate staircase/ventilation slot!
                draw.rectangle([x0 + 8, y0 + 6, x0 + cw - 6, y0 + rh - 4], fill=(74, 78, 84))
                draw.rectangle([x0 + 12, y0 + 10, x0 + cw - 10, y0 + rh - 10], fill=(46, 50, 56))
            else:
                # Window frame + dark interior glass + white AC unit box!
                draw.rectangle([x0 + 8, y0 + 8, x0 + cw - 6, y0 + rh - 10], fill=(82, 92, 102))
                # Glass reflection / blind variation
                glass = rng.choice([(52, 64, 76), (68, 82, 94), (96, 112, 124), (44, 54, 66)])
                draw.rectangle([x0 + 11, y0 + 11, x0 + cw - 9, y0 + rh - 13], fill=glass)
                # Window mullion bar
                draw.line([(x0 + cw // 2, y0 + 11), (x0 + cw // 2, y0 + rh - 13)], fill=(195, 198, 202), width=2)
                # Iconic HK window-mounted AC unit!
                if rng.random() < 0.72:
                    draw.rectangle([x0 + 10, y0 + rh - 18, x0 + 24, y0 + rh - 11], fill=(232, 232, 228))
    img.save(out1)
    print(f"[Tex] Saved {out1}")

    # 2. Warm Khaki-Beige & Dark Recessed Balcony HK Estate (matches wong_tai_sin.jpg!)
    out2 = os.path.join(TEX_DIR, "hk_housing_khaki.png")
    img = Image.new("RGB", (w, h), (192, 178, 148))
    draw = ImageDraw.Draw(img)
    for r in range(rows):
        y0 = r * rh
        draw.rectangle([0, y0, w, y0 + 5], fill=(154, 142, 116))
        for c in range(cols):
            x0 = c * cw
            if c == 0 or c == cols - 1:
                # Warm sandstone-beige concrete end-wall pillar (like Lower Wong Tai Sin!)
                draw.rectangle([x0, y0, x0 + cw, y0 + rh], fill=(202, 190, 158))
                draw.rectangle([x0 + 14, y0 + 10, x0 + cw - 14, y0 + rh - 12], fill=(64, 58, 52))
            else:
                # Deep dark-brown recessed balcony/corridor shadow bay
                draw.rectangle([x0 + 4, y0 + 5, x0 + cw - 4, y0 + rh - 4], fill=(82, 72, 62))
                draw.rectangle([x0 + 8, y0 + 9, x0 + cw - 8, y0 + rh - 14], fill=(48, 44, 42))
                # Concrete balcony parapet + occasional colorful drying clothes dot!
                draw.rectangle([x0 + 6, y0 + rh - 13, x0 + cw - 6, y0 + rh - 5], fill=(166, 154, 128))
                if rng.random() < 0.35:
                    col = rng.choice([(210, 72, 68), (72, 148, 210), (235, 235, 228), (232, 188, 64)])
                    draw.rectangle([x0 + 16, y0 + 12, x0 + 26, y0 + 20], fill=col)
    img.save(out2)
    print(f"[Tex] Saved {out2}")

    # 3. Iconic Choi Hung Estate Rainbow Pastel Facade (matches choi_hung_estate.jpg!)
    out3 = os.path.join(TEX_DIR, "hk_choihung_rainbow.png")
    img = Image.new("RGB", (w, h), (236, 238, 240))
    draw = ImageDraw.Draw(img)
    rainbow = [
        (236, 126, 116),  # Coral Red
        (244, 174, 96),   # Warm Orange
        (246, 224, 112),  # Pastel Yellow
        (146, 212, 142),  # Mint Green
        (114, 198, 224),  # Sky Cyan
        (124, 156, 228),  # Pastel Blue
        (178, 146, 218),  # Soft Lavender
        (242, 158, 178),  # Rose Pink
    ]
    for r in range(rows):
        y0 = r * rh
        draw.rectangle([0, y0, w, y0 + 5], fill=(224, 228, 232))
        for c in range(cols):
            x0 = c * cw
            # White vertical concrete fins
            draw.rectangle([x0, y0, x0 + 7, y0 + rh], fill=(242, 244, 246))
            # Dark upper window recess
            draw.rectangle([x0 + 8, y0 + 7, x0 + cw - 5, y0 + rh // 2 + 2], fill=(64, 74, 86))
            # Iconic pastel rainbow balcony panel!
            pcol = rainbow[(c + (r // 3)) % len(rainbow)]
            draw.rectangle([x0 + 8, y0 + rh // 2 + 2, x0 + cw - 5, y0 + rh - 5], fill=pcol)
    img.save(out3)
    print(f"[Tex] Saved {out3}")

    # 4. Modern HK Commercial / Private Residential Glass Curtain Wall (Plaza Hollywood / Galaxia)
    out4 = os.path.join(TEX_DIR, "hk_commercial_glass.png")
    img = Image.new("RGB", (w, h), (96, 134, 168))
    draw = ImageDraw.Draw(img)
    for r in range(rows):
        y0 = r * rh
        # Metallic spandrel band
        draw.rectangle([0, y0, w, y0 + 10], fill=(158, 174, 188))
        for c in range(cols):
            x0 = c * cw
            # Reflective sky-tinted blue-teal glass pane
            pane = rng.choice([(78, 118, 154), (92, 136, 174), (108, 152, 188), (68, 104, 138)])
            draw.rectangle([x0 + 4, y0 + 11, x0 + cw - 4, y0 + rh - 3], fill=pane)
            # Subtle sky glare diagonal highlight
            draw.line([(x0 + 8, y0 + 14), (x0 + cw - 8, y0 + rh - 8)], fill=(142, 184, 216), width=2)
            # Aluminum vertical mullion
            draw.rectangle([x0, y0, x0 + 4, y0 + rh], fill=(186, 196, 206))
    img.save(out4)
    print(f"[Tex] Saved {out4}")


def make_hk_street_textures(font_path):
    """
    Generate authentic Hong Kong Lung Cheung Road street furniture textures:
      - hk_geo_slope.png: Light-grey concrete GEO retaining wall with weep drainage holes!
      - hk_chevron_wall.png: Iconic black-and-white chevron barrier wall (beacon_hill.jpg!)
      - hk_gantry_1..6.png: 6 REAL section-specific bilingual HK overhead gantry signs!
    """
    # 1. Authentic HK GEO Terraced Concrete + Vegetated Green Berm Slope (matches ching_cheung_1.jpg!)
    out_geo = os.path.join(TEX_DIR, "hk_geo_slope.png")
    w, h = 512, 512
    rng = random.Random(11)
    img = Image.new("RGB", (w, h), (168, 170, 165))
    px = img.load()
    for y in range(h):
        # Upper half of each 256px band: terraced green grass catch-slope; lower half: HK shotcrete wall!
        band_y = y % 256
        is_green_berm = band_y < 112
        for x in range(w):
            n = rng.randint(-10, 10)
            if is_green_berm:
                px[x, y] = (
                    max(42, min(118, 72 + n)),
                    max(78, min(152, 114 + n)),
                    max(38, min(96, 58 + n)),
                )
            else:
                v = max(124, min(204, 168 + n))
                px[x, y] = (v, v + 1, v - 2)
    draw = ImageDraw.Draw(img)
    for by in (0, 256):
        # Crisp concrete berm ledge separating green slope & concrete wall
        draw.rectangle([0, by + 106, w, by + 122], fill=(192, 194, 188))
        draw.line([(0, by + 122), (w, by + 122)], fill=(112, 114, 110), width=4)
        # Concrete panel seams & drainage weep holes on shotcrete wall half
        for x in range(0, w, 128):
            draw.line([(x, by + 122), (x, by + 256)], fill=(122, 124, 120), width=3)
            draw.rectangle([x + 60, by + 178, x + 68, by + 236], fill=(138, 140, 134))
            draw.ellipse([x + 58, by + 172, x + 70, by + 184], fill=(54, 58, 56))
    img.save(out_geo)
    print(f"[Tex] Saved {out_geo}")

    # 2. Iconic Hong Kong Black & White Chevron Curve Wall (matches beacon_hill.jpg!)
    out_ch = os.path.join(TEX_DIR, "hk_chevron_wall.png")
    cw, ch = 512, 128
    img = Image.new("RGB", (cw, ch), (226, 228, 226))
    draw = ImageDraw.Draw(img)
    # Concrete top & bottom cap bands
    draw.rectangle([0, 0, cw, 16], fill=(176, 178, 176))
    draw.rectangle([0, ch - 16, cw, ch], fill=(166, 168, 166))
    # Bold black directional chevrons across the wall
    for cx in range(-32, cw + 64, 96):
        draw.polygon([
            (cx, 18), (cx + 44, 18), (cx + 76, ch // 2),
            (cx + 44, ch - 18), (cx, ch - 18), (cx + 32, ch // 2),
        ], fill=(32, 34, 38))
    img.save(out_ch)
    print(f"[Tex] Saved {out_ch}")

    # 3. 8 Real Section-Specific Hong Kong Bilingual Overhead Gantry Signs
    #    Authentic HK Transport Dept layout (matches ching_cheung_1.jpg!): English ABOVE Chinese + 3 Yellow Route Shields!
    gantries = [
        ("hk_gantry_1.png", (12, 86, 164), "7", "Choi Hung & Kwun Tong", "沙田   黃大仙   彩虹及觀塘"),
        ("hk_gantry_2.png", (4, 104, 70), "1", "Lion Rock Tunnel (Sha Tin) ↗  |  Kwun Tong", "獅子山隧道 沙田 ↗  |  黃大仙 觀塘"),
        ("hk_gantry_3.png", (12, 86, 164), "7", "Wong Tai Sin & Diamond Hill", "天馬苑   竹園   黃大仙及鑽石山"),
        ("hk_gantry_4.png", (12, 86, 164), "7", "Wong Tai Sin Temple ↗  |  Choi Hung", "黃大仙祠 ↗  |  鑽石山  彩虹  觀塘"),
        ("hk_gantry_5.png", (4, 104, 70), "2", "Tate's Cairn Tunnel ↗  |  Kwun Tong", "大老山隧道 沙田 ↗  |  彩虹  觀塘"),
        ("hk_gantry_6.png", (12, 86, 164), "7", "Clear Water Bay ↗  |  Kowloon Bay & Kwun Tong", "清水灣 彩虹邨 ↗  |  九龍灣  觀塘"),
        ("hk_gantry_7.png", (12, 86, 164), "7", "Kowloon Bay  •  Ngau Tau Kok  •  Kwun Tong", "九龍灣   牛頭角   觀塘及藍田"),
        ("hk_gantry_8.png", (4, 104, 70), "7", "Kwun Tong  •  Tseung Kwan O  •  EHC Tunnel", "觀塘   將軍澳   東區海底隧道"),
    ]
    for fname, bg_rgb, route_num, en_text, zh_text in gantries:
        out = os.path.join(TEX_DIR, fname)
        gw, gh = 1024, 320
        img = Image.new("RGB", (gw, gh), bg_rgb)
        draw = ImageDraw.Draw(img)
        draw.rectangle([10, 10, gw - 11, gh - 11], outline=(246, 248, 250), width=8)
        if font_path:
            f_en = ImageFont.truetype(font_path, 36)
            f_zh = ImageFont.truetype(font_path, 54)
            f_num = ImageFont.truetype(font_path, 42)
            draw.text((48, 34), en_text, fill=(242, 248, 252), font=f_en)
            draw.text((48, 94), zh_text, fill=(252, 254, 255), font=f_zh)
        else:
            draw.text((60, 60), f"{route_num} {en_text}", fill=(255, 255, 255))
        # Iconic HK bottom row: Yellow Route Shield + crisp downward white arrow per lane (matches ching_cheung_1.jpg!)
        for ax in (210, 512, 814):
            draw.rectangle([ax - 88, 206, ax - 32, 262], fill=(248, 198, 24), outline=(18, 20, 22), width=4)
            if font_path:
                draw.text((ax - 73, 210), route_num, fill=(16, 18, 20), font=f_num)
            draw.rectangle([ax - 8, 198, ax + 8, 250], fill=(248, 250, 252))
            draw.polygon([(ax - 28, 244), (ax + 28, 244), (ax, 286)], fill=(248, 250, 252))
        img.save(out)
        print(f"[Tex] Saved {out}")

    # 4. Authentic HK 70 km/h Speed Limit + Speed Camera Yellow Sign
    out_spd = os.path.join(TEX_DIR, "hk_speed70_sign.png")
    img = Image.new("RGB", (256, 384), (242, 202, 22))
    draw = ImageDraw.Draw(img)
    draw.rectangle([6, 6, 249, 377], outline=(18, 20, 22), width=8)
    # White/red 70 roundel on upper half
    draw.ellipse([48, 28, 208, 188], fill=(248, 248, 248), outline=(216, 28, 32), width=18)
    if font_path:
        f70 = ImageFont.truetype(font_path, 74)
        fcam = ImageFont.truetype(font_path, 34)
        fcam_en = ImageFont.truetype(font_path, 22)
        draw.text((82, 66), "70", fill=(18, 20, 22), font=f70)
        draw.text((28, 214), "前有偵速攝影", fill=(18, 20, 22), font=fcam)
        draw.text((34, 272), "SPEED CAMERA", fill=(18, 20, 22), font=fcam_en)
        draw.text((64, 310), "AHEAD", fill=(18, 20, 22), font=fcam_en)
    img.save(out_spd)
    print(f"[Tex] Saved {out_spd}")


def make_hk_island_textures(font_path):
    """
    Generate authentic Hong Kong Island (Central -> Wan Chai -> Causeway Bay) Street View textures:
      - hk_island_asphalt.png: City tarmac with iconic HK double steel TRAM RAILS (電車路軌) & double yellow kerbs!
      - hk_tonglau_facade.png: Classic Wan Chai / Causeway Bay shophouse / tong-lau facade with ground-floor shops!
      - hk_gold_glass.png: Iconic Central / Wan Chai warm gold-champagne glass skyscraper curtain wall!
      - hk_signboard_1..4.png: Iconic overhanging Hong Kong neon/LED bilingual street signboards!
      - hk_island_gantry_1..4.png: Authentic HK Island blue overhead directional signs!
    """
    rng = random.Random(2025)

    # 1. HK Island Street + Tramway Rails Asphalt
    out_road = os.path.join(TEX_DIR, "hk_island_asphalt.png")
    w, h = 1024, 1024
    img = Image.new("RGB", (w, h), (104, 106, 110))
    px = img.load()
    for y in range(h):
        for x in range(w):
            u = x / w
            darken = 0
            for lc in (0.28, 0.72):
                d = abs(u - lc)
                if d < 0.14:
                    darken -= int(12 * (1.0 - d / 0.14))
            n = rng.randint(-8, 8)
            b = max(46, min(118, 80 + darken + n))
            px[x, y] = (b, b + 1, b + 3)
    draw = ImageDraw.Draw(img)
    # Double yellow no-stopping kerbside lines on BOTH sides of HK Island city streets!
    for base_x in (int(w * 0.032), int(w * 0.944)):
        draw.rectangle([base_x - 3, 0, base_x + 3, h], fill=(238, 192, 34))
        draw.rectangle([base_x + 14, 0, base_x + 20, h], fill=(238, 192, 34))
    # Center dashed white divider
    cx = w // 2
    for seg_y in range(0, h, 256):
        draw.rectangle([cx - 5, seg_y + 24, cx + 5, seg_y + 150], fill=(238, 240, 242))
    # Iconic gleaming steel HONG KONG TRAMWAY RAILS (叮叮電車雙軌!) embedded right in the tarmac!
    for rail_u in (0.22, 0.34, 0.66, 0.78):
        rx = int(w * rail_u)
        draw.rectangle([rx - 5, 0, rx + 5, h], fill=(54, 58, 64))
        draw.rectangle([rx - 2, 0, rx + 2, h], fill=(176, 184, 194))
    # Authentic Hong Kong LEFT-HAND TRAFFIC lane arrows!
    # Left lane (0.28) points FORWARD (up), Right lane (0.72) points ONCOMING (down)!
    ax_l = int(w * 0.28)
    ay = 560
    draw.rectangle([ax_l - 6, ay - 28, ax_l + 6, ay + 48], fill=(224, 226, 228))
    draw.polygon([(ax_l - 20, ay - 24), (ax_l + 20, ay - 24), (ax_l, ay - 76)], fill=(224, 226, 228))
    ax_r = int(w * 0.72)
    draw.rectangle([ax_r - 6, ay - 48, ax_r + 6, ay + 28], fill=(210, 212, 216))
    draw.polygon([(ax_r - 20, ay + 24), (ax_r + 20, ay + 24), (ax_r, ay + 76)], fill=(210, 212, 216))
    img = img.filter(ImageFilter.GaussianBlur(radius=0.35))
    img.save(out_road)
    print(f"[Tex] Saved {out_road}")

    # 1b. Classic Hong Kong Interlocking Grey-Brick Pedestrian Sidewalk Texture (NO untextured white slabs!)
    out_sw = os.path.join(TEX_DIR, "hk_sidewalk.png")
    sw_im = Image.new("RGB", (512, 512), (138, 140, 142))
    sw_d = ImageDraw.Draw(sw_im)
    brick_w, brick_h = 32, 16
    for row in range(512 // brick_h):
        y0 = row * brick_h
        x_off = (brick_w // 2) if (row % 2 == 1) else 0
        for col in range(-1, 512 // brick_w + 1):
            x0 = col * brick_w + x_off
            shade = rng.randint(126, 152)
            tint = rng.randint(-4, 6)
            sw_d.rectangle([x0 + 1, y0 + 1, x0 + brick_w - 1, y0 + brick_h - 1], fill=(shade + tint, shade + tint, shade))
    # Subtle kerbstone border strip along left edge (u=0..0.12)
    for ky in range(0, 512, 64):
        sw_d.rectangle([0, ky, 44, ky + 62], fill=(166, 168, 170), outline=(104, 106, 110), width=2)
    sw_im.save(out_sw)
    print(f"[Tex] Saved {out_sw}")

    # 2. Classic Wan Chai / Causeway Bay Shophouse & Tong-Lau Facade (clean tiling upper floors, zero mid-air shop stripes!)
    out_tl = os.path.join(TEX_DIR, "hk_tonglau_facade.png")
    w, h = 512, 512
    img = Image.new("RGB", (w, h), (206, 194, 172))
    draw = ImageDraw.Draw(img)
    cols, rows = 8, 10
    cw, rh = w // cols, h // rows
    for r in range(rows):
        y0 = r * rh
        band_col = rng.choice([(208, 196, 176), (196, 186, 168), (212, 202, 184), (192, 184, 172)])
        draw.rectangle([0, y0, w, y0 + rh], fill=band_col)
        draw.rectangle([0, y0, w, y0 + 5], fill=(154, 144, 128))
        for c in range(cols):
            x0 = c * cw
            draw.rectangle([x0 + 7, y0 + 9, x0 + cw - 7, y0 + rh - 10], fill=(58, 64, 72))
            win_col = rng.choice([(44, 52, 64), (68, 82, 96), (98, 110, 120), (216, 192, 134)])
            draw.rectangle([x0 + 11, y0 + 13, x0 + cw - 11, y0 + rh - 14], fill=win_col)
            # Window grille crossbars + white AC condenser unit
            draw.line([(x0 + cw // 2, y0 + 13), (x0 + cw // 2, y0 + rh - 14)], fill=(178, 180, 182), width=2)
            if rng.random() < 0.78:
                draw.rectangle([x0 + 8, y0 + rh - 19, x0 + 24, y0 + rh - 10], fill=(224, 226, 222))
    img.save(out_tl)
    print(f"[Tex] Saved {out_tl}")

    # 3. Iconic Central / Admiralty / Wan Chai Warm Gold-Champagne Glass Skyscraper Facade
    out_gg = os.path.join(TEX_DIR, "hk_gold_glass.png")
    img = Image.new("RGB", (w, h), (168, 152, 118))
    draw = ImageDraw.Draw(img)
    rows_g = 12
    rh_g = h // rows_g
    for r in range(rows_g):
        y0 = r * rh_g
        draw.rectangle([0, y0, w, y0 + 10], fill=(198, 184, 152))
        for c in range(cols):
            x0 = c * cw
            pane = rng.choice([(138, 126, 96), (156, 144, 112), (120, 112, 88), (172, 160, 126)])
            draw.rectangle([x0 + 4, y0 + 11, x0 + cw - 4, y0 + rh_g - 3], fill=pane)
            draw.line([(x0 + 8, y0 + 14), (x0 + cw - 8, y0 + rh_g - 8)], fill=(214, 202, 172), width=2)
            draw.rectangle([x0, y0, x0 + 4, y0 + rh_g], fill=(208, 198, 174))
    img.save(out_gg)
    print(f"[Tex] Saved {out_gg}")

    # 4. 4 Iconic Hong Kong Overhanging Neon / LED Street Signboards (Wan Chai Lockhart Rd & Causeway Bay!)
    signs = [
        ("hk_sign_1.png", (196, 26, 36), (254, 240, 138), "香港大押", "PAWN SHOP"),
        ("hk_sign_2.png", (14, 92, 168), (255, 255, 255), "龍門海鮮酒家", "SEAFOOD REST."),
        ("hk_sign_3.png", (16, 138, 76), (254, 249, 195), "灣仔大藥房", "DISPENSARY"),
        ("hk_sign_4.png", (218, 142, 14), (24, 20, 18), "SOGO 崇光", "CAUSEWAY BAY"),
    ]
    for fname, bg, fg, zh, en in signs:
        out = os.path.join(TEX_DIR, fname)
        sw, sh = 512, 224
        im = Image.new("RGB", (sw, sh), bg)
        d = ImageDraw.Draw(im)
        d.rectangle([8, 8, sw - 9, sh - 9], outline=fg, width=8)
        if font_path:
            f_z = ImageFont.truetype(font_path, 74)
            f_e = ImageFont.truetype(font_path, 34)
            d.text((34, 34), zh, fill=fg, font=f_z)
            d.text((38, 142), en, fill=(255, 255, 255) if bg != (218, 142, 14) else (24, 20, 18), font=f_e)
        im.save(out)
        print(f"[Tex] Saved {out}")

    # 5. 4 Authentic HK Island Blue Directional Overhead Gantries
    hki_gantries = [
        ("hk_island_gantry_1.png", (12, 86, 164), "4", "Central  •  Queen's Rd Central", "中環   皇后大道中   金鐘"),
        ("hk_island_gantry_2.png", (12, 86, 164), "4", "Wan Chai  •  Queen's Rd East", "灣仔   皇后大道東   合和中心"),
        ("hk_island_gantry_3.png", (12, 86, 164), "4", "Lockhart Rd  •  Causeway Bay", "駱克道   時代廣場   銅鑼灣"),
        ("hk_island_gantry_4.png", (4, 104, 70), "4", "SOGO  •  Victoria Park  •  Eastern Corridor", "崇光百貨   維多利亞公園   東區走廊"),
    ]
    for fname, bg_rgb, route_num, en_text, zh_text in hki_gantries:
        out = os.path.join(TEX_DIR, fname)
        gw, gh = 1024, 320
        im = Image.new("RGB", (gw, gh), bg_rgb)
        d = ImageDraw.Draw(im)
        d.rectangle([10, 10, gw - 11, gh - 11], outline=(246, 248, 250), width=8)
        if font_path:
            f_en = ImageFont.truetype(font_path, 36)
            f_zh = ImageFont.truetype(font_path, 52)
            f_num = ImageFont.truetype(font_path, 42)
            d.text((48, 34), en_text, fill=(242, 248, 252), font=f_en)
            d.text((48, 94), zh_text, fill=(252, 254, 255), font=f_zh)
            for ax in (256, 768):
                d.rectangle([ax - 88, 206, ax - 32, 262], fill=(248, 198, 24), outline=(18, 20, 22), width=4)
                d.text((ax - 73, 210), route_num, fill=(16, 18, 20), font=f_num)
                d.rectangle([ax - 8, 198, ax + 8, 250], fill=(248, 250, 252))
                d.polygon([(ax - 28, 244), (ax + 28, 244), (ax, 286)], fill=(248, 250, 252))
        im.save(out)
        print(f"[Tex] Saved {out}")


def make_hk_gantry_sign(font_path):
    """
    Authentic Hong Kong Transport Department dark-green Route 7 overhead gantry sign:
    [7] 黃大仙 / 鑽石山 / 觀塘 — WONG TAI SIN / KWUN TONG with downward lane arrows!
    """
    out = os.path.join(TEX_DIR, "hk_route7_gantry.png")
    w, h = 1024, 320
    # Iconic HK Expressway deep British/HK green (#006241)
    img = Image.new("RGB", (w, h), (4, 98, 66))
    draw = ImageDraw.Draw(img)
    # Crisp white rounded border
    draw.rectangle([10, 10, w - 11, h - 11], outline=(244, 248, 246), width=8)
    # Iconic yellow Route 7 shield on top-left
    draw.rectangle([40, 34, 140, 134], fill=(248, 198, 24), outline=(18, 22, 20), width=5)
    if font_path:
        f_num = ImageFont.truetype(font_path, 74)
        f_zh = ImageFont.truetype(font_path, 66)
        f_en = ImageFont.truetype(font_path, 38)
        draw.text((68, 42), "7", fill=(16, 18, 20), font=f_num)
        draw.text((170, 34), "黃大仙   鑽石山   觀塘", fill=(248, 252, 250), font=f_zh)
        draw.text((172, 122), "WONG TAI SIN  •  KWUN TONG", fill=(236, 244, 240), font=f_en)
    else:
        draw.text((70, 60), "7  WONG TAI SIN / KWUN TONG", fill=(255, 255, 255))

    # 3 crisp white downward lane arrows across bottom!
    for ax in (210, 512, 814):
        draw.rectangle([ax - 10, 198, ax + 10, 252], fill=(246, 250, 248))
        draw.polygon([(ax - 32, 246), (ax + 32, 246), (ax, 290)], fill=(246, 250, 248))

    img.save(out)
    print(f"[Tex] Saved {out}")


def make_banner_texture(font_path, filename, jp_title, en_subtitle, accent_rgba):
    out = os.path.join(TEX_DIR, filename)
    w, h = 1024, 256
    img = Image.new("RGBA", (w, h), (16, 20, 28, 255))
    draw = ImageDraw.Draw(img)
    # Racing accent bars
    draw.rectangle([0, 0, w, 18], fill=accent_rgba)
    draw.rectangle([0, h - 18, w, h], fill=accent_rgba)
    if font_path:
        f_jp = ImageFont.truetype(font_path, 88)
        f_en = ImageFont.truetype(font_path, 40)
        draw.text((54, 42), jp_title, fill=(248, 248, 245, 255), font=f_jp)
        draw.text((54, 156), en_subtitle, fill=(245, 196, 48, 255), font=f_en)
    else:
        draw.text((60, 90), en_subtitle, fill=(248, 248, 245, 255))
    img.save(out)
    print(f"[Tex] Saved {out}")


def make_chevron_texture():
    """Crisp Japanese yellow/black hairpin warning chevron sign texture."""
    out = os.path.join(TEX_DIR, "chevron_arrow.png")
    w, h = 256, 256
    img = Image.new("RGB", (w, h), (242, 198, 18))
    draw = ImageDraw.Draw(img)
    # Black border
    draw.rectangle([4, 4, w - 5, h - 5], outline=(16, 16, 18), width=12)
    # Bold black chevron arrow pointing right (rotatable in 3D)
    draw.polygon([(64, 38), (138, 38), (206, 128), (138, 218), (64, 218), (132, 128)], fill=(18, 18, 22))
    img.save(out)
    print(f"[Tex] Saved {out}")


if __name__ == "__main__":
    fp = find_jp_font()
    print(f"[Tex] Using font: {fp}")
    make_tofu_decal(fp)
    make_gunma_plate(fp)
    make_road_asphalt()
    make_highway_asphalt()
    make_hk_lungcheung_asphalt()
    make_hk_building_facades()
    make_hk_street_textures(fp)
    make_hk_island_textures(fp)
    make_hk_gantry_sign(fp)
    make_chevron_texture()
    make_banner_texture(
        fp,
        "akina_banner.png",
        "秋名山 下坡",
        "MT. AKINA DOWNHILL  •  4.1 KM  •  5 HAIRPINS",
        (210, 28, 36, 255),
    )
    make_banner_texture(
        fp,
        "irohazaka_banner.png",
        "伊呂波坂 下坡",
        "IROHAZAKA PASS  •  3.8 KM  •  10 CLIFF HAIRPINS",
        (235, 128, 24, 255),
    )
    make_banner_texture(
        fp,
        "myogi_banner.png",
        "妙義山 夜間峠道",
        "MT. MYOGI NIGHTKIDS  •  4.4 KM  •  HIGH-SPEED",
        (56, 168, 245, 255),
    )
    make_banner_texture(
        fp,
        "akagi_banner.png",
        "赤城山 下坡",
        "MT. AKAGI REDSUNS  •  4.2 KM  •  TECHNICAL",
        (220, 48, 72, 255),
    )
    make_banner_texture(
        fp,
        "usui_banner.png",
        "碓冰峠 C-121",
        "USUI PASS IMPACT BLUE  •  4.0 KM  •  CORNER C-121",
        (45, 198, 218, 255),
    )
    make_banner_texture(
        fp,
        "happogahara_banner.png",
        "八方原 峠道",
        "HAPPOGAHARA TODO SCHOOL  •  3.9 KM  •  SWITCHBACKS",
        (154, 96, 248, 255),
    )
    make_banner_texture(
        fp,
        "tsubaki_banner.png",
        "箱根 椿線 下坡",
        "TSUBAKI LINE FINAL STAGE  •  4.5 KM  •  HAKONE",
        (242, 184, 36, 255),
    )
    make_banner_texture(
        fp,
        "wangan_banner.png",
        "灣岸高速 C1 環狀線",
        "WANGAN EXPRESSWAY  •  4-LANE HEAVY TRAFFIC",
        (16, 185, 129, 255),
    )
    make_banner_texture(
        fp,
        "lungcheung_banner.png",
        "香港 龍翔道 7號幹線",
        "LUNG CHEUNG ROAD HK  •  BEACON HILL TO KWUN TONG",
        (220, 38, 38, 255),
    )
    make_banner_texture(
        fp,
        "hkisland_banner.png",
        "香港島 中環→灣仔→銅鑼灣",
        "HONG KONG ISLAND STREET CIRCUIT  •  CENTRAL TO CAUSEWAY BAY",
        (245, 158, 11, 255),
    )
