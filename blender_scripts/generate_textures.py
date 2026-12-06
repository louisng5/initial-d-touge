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
    Seamless 3-lane Hong Kong Lung Cheung Road (龍翔道 Route 7) asphalt texture:
    3 crisp HK expressway lanes with 2 dashed white lane dividers and white edge shoulder lines.
    """
    out = os.path.join(TEX_DIR, "hk_lungcheung_asphalt.png")
    w, h = 1024, 1024
    rng = random.Random(700)
    img = Image.new("RGB", (w, h), (36, 38, 42))
    px = img.load()

    for y in range(h):
        for x in range(w):
            u = x / w
            # 3 polished wheel-wear lane centers at 0.19, 0.50, 0.81
            darken = 0
            for lc in (0.19, 0.50, 0.81):
                d = abs(u - lc)
                if d < 0.10:
                    darken -= int(6 * (1.0 - d / 0.10))
            n = rng.randint(-8, 8)
            base = 42 + darken + n
            px[x, y] = (
                max(15, min(88, base)),
                max(15, min(90, base + 1)),
                max(17, min(94, base + 3)),
            )

    draw = ImageDraw.Draw(img)
    # Crisp white outer edge lines (HK expressway hard-shoulder markings)
    edge_l = int(w * 0.042)
    edge_r = int(w * 0.958)
    draw.rectangle([edge_l - 7, 0, edge_l + 7, h], fill=(224, 226, 228))
    draw.rectangle([edge_r - 7, 0, edge_r + 7, h], fill=(224, 226, 228))

    # 2 crisp dashed white lane dividers (authentic 3-lane Lung Cheung Road!)
    for frac in (0.345, 0.655):
        lx = int(w * frac)
        for seg_y in range(0, h, 256):
            draw.rectangle([lx - 6, seg_y + 20, lx + 6, seg_y + 150], fill=(228, 230, 234))

    img = img.filter(ImageFilter.GaussianBlur(radius=0.45))
    img.save(out)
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
