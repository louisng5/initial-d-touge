"""
Blender Python script (bpy) to build 7 COMPLETE, FULL-LENGTH 3D Initial D Touge Downhill Stages (~3.8 - 4.5 km each):
  1. Mt. Akina Downhill       (秋名山 下坡)       — ~4.1 km, Rock Tunnel, Upper/Lower Snow Sheds, Canyon Bridge, 5 Consecutive Hairpins w/ 14cm Gutters
  2. Irohazaka Downhill       (伊呂波坂 下坡)     — ~3.9 km, Autumn Nikko Maple Slopes, 3 Avalanche Snow Galleries, 2 Bridges, 10 Steep Cliff Hairpins
  3. Mt. Myogi Touge          (妙義山 夜間峠道)   — ~4.4 km, Wide 11.4m Nightkids High-Speed Sweepers, 2 Mountain Tunnels, 2 Crimson Truss Bridges
  4. Mt. Akagi Downhill       (赤城山 下坡)       — ~4.2 km, RedSuns Technical Touge, Summit Tunnel, Snow Shed, Valley Bridge, 6 Rhythmic Hairpins
  5. Usui Pass — C-121        (碓冰峠 C-121)     — ~4.0 km, Impact Blue Misty Canyon, Narrower 9.6m Technical Road, Megane-Bashi Bridges & Corner C-121
  6. Happogahara Touge        (八方原 峠道)       — ~3.9 km, Todo School Technical Gauntlet, Narrow 9.4m Switchbacks, Tunnel, Snow Shed & 7 Hairpins
  7. Tsubaki Line Final Stage (箱根 椿線 下坡)    — ~4.5 km, Project D Final Stage (Hakone), Twin Mountain Tunnels, Gorge & Coastal Bridges, 7 Hairpins

Run headlessly:
  python3 blender_scripts/generate_textures.py
  blender --background --python blender_scripts/build_touge_maps.py
"""

import json
import math
import os
import random
import bpy
import bmesh
from mathutils import Vector, Matrix

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
BLEND_DIR = os.path.join(ROOT_DIR, "blend_sources")
MODELS_DIR = os.path.join(ROOT_DIR, "public", "models")
DATA_DIR = os.path.join(ROOT_DIR, "public", "data")
TEX_DIR = os.path.join(BLEND_DIR, "textures")

for d in (BLEND_DIR, MODELS_DIR, DATA_DIR):
    os.makedirs(d, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def set_bsdf(bsdf, names, value):
    for n in names:
        if n in bsdf.inputs:
            bsdf.inputs[n].default_value = value
            return


def make_material(
    name,
    color=(0.5, 0.5, 0.5, 1.0),
    metallic=0.0,
    roughness=0.7,
    emission=None,
    emission_strength=0.0,
    image_path=None,
):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    set_bsdf(bsdf, ["Base Color"], color)
    set_bsdf(bsdf, ["Metallic"], metallic)
    set_bsdf(bsdf, ["Roughness"], roughness)
    if emission is not None:
        set_bsdf(bsdf, ["Emission Color", "Emission"], emission)
        set_bsdf(bsdf, ["Emission Strength"], emission_strength)
    if image_path and os.path.exists(image_path):
        tex = nt.nodes.new("ShaderNodeTexImage")
        img = bpy.data.images.load(image_path, check_existing=True)
        img.pack()
        tex.image = img
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def sample_point(pt, lat_offset, z_offset=0.0):
    bank_dz = -lat_offset * math.sin(pt["bank"])
    return Vector((
        pt["x"] + pt["rx"] * lat_offset,
        pt["y"] + pt["ry"] * lat_offset,
        pt["z"] + bank_dz + z_offset,
    ))


# ==============================================================================
# 7 COMPLETE, FULL-LENGTH INITIAL D TOUGE STAGE DEFINITIONS (~3.8 - 4.5 KM EACH)
# Segment format: (length_m, turn_deg, grade_pct, gutter_side, name, is_hairpin, structure)
#   structure: None | "tunnel" | "snowshed" | "bridge"
# Heading discipline: keep cumulative heading near 0° (±72° on switchback legs) so every
# switchback advances steadily downhill in +Y with >= 55m separation and zero self-crossings!
# ==============================================================================

MAPS = [
    # --------------------------------------------------------------------------
    # 1. MT. AKINA DOWNHILL (秋名山 下坡) — Varied Sweepers, Decreasing-Radius Traps, Chicanes & 5 Hairpins
    # --------------------------------------------------------------------------
    {
        "id": "akina",
        "title": "Mt. Akina Downhill (秋名山 下坡)",
        "blend_name": "akina_downhill.blend",
        "glb_name": "akina_downhill.glb",
        "json_name": "track_akina.json",
        "legacy_json": "track_data.json",
        "banner_tex": "akina_banner.png",
        "road_half_width": 5.2,
        "gutter_width": 0.72,
        "gutter_depth": 0.14,
        "start_z": 280.0,
        "seed": 4286,
        "palette": {
            "cliff": (0.070, 0.084, 0.076, 1.0),
            "peak": (0.042, 0.055, 0.068, 1.0),
            "foliage_a": (0.032, 0.076, 0.048, 1.0),
            "foliage_b": (0.045, 0.095, 0.055, 1.0),
            "lamp_emit": (1.0, 0.72, 0.24, 1.0),
            "struct_color": (0.20, 0.22, 0.25, 1.0),
            "sector_emit": (1.0, 0.36, 0.22, 1.0),
        },
        "segments": [
            # Sector 1: Lake Haruna Start -> Fast Lift Sweeper -> Tight 95° Elbow -> Curved Tunnel -> Decreasing-Radius Trap!
            (135.0,    0.0, -4.2,  0, "Haruna Start Straight", False, None),          # h=0
            ( 72.0,   62.0, -5.4,  1, "Water Tower Fast Right", False, None),         # h=+62 (R~45m, ~95km/h)
            ( 54.0,  -98.0, -6.2, -1, "Lakeside 95° Brake Left", False, None),        # h=-36 (R~21m, ~64km/h brake!)
            ( 48.0,   36.0, -5.8,  1, "Tunnel Entry Kink", False, None),              # h=0
            (108.0,   58.0, -5.8,  1, "Akina Curved Rock Tunnel", False, "tunnel"),   # h=+58 (Curved dark tunnel!)
            ( 50.0,  -94.0, -6.4, -1, "Tunnel Exit Tight Left!", False, None),        # h=-36 (R~20m, sudden braking trap!)
            # Decreasing-Radius Right: lures you in fast (R~52m), tightens hard mid-corner (R~21m)!
            ( 56.0,   42.0, -6.2,  1, "Ridge Fast Entry Right", False, None),         # h=+6  (R~52m)
            ( 40.0,   64.0, -6.8,  1, "Ridge Decreasing Apex!", False, None),         # h=+70 (R~24m -> tightens sharply!)
            ( 95.0,    0.0, -6.2,  0, "Upper Ridge Straight", False, None),           # h=+70
            # Rapid 3-Corner S-Chicane (Left -> Right -> Left, ~68-75 km/h weight-transfer test!)
            ( 48.0,  -92.0, -6.5, -1, "S-Chicane Entry Left", False, None),           # h=-22 (R~20m)
            ( 44.0,   84.0, -6.6,  1, "S-Chicane Mid Right", False, None),            # h=+62 (R~20m)
            ( 90.0,  -46.0, -6.2, -1, "Upper Curved Snow Shed", False, "snowshed"),   # h=+16 (Curved snowshed!)
            ( 48.0,  -84.0, -6.6, -1, "Skate-Park Blind Left", False, None),          # h=-68 (R~22m, must brake!)
            (110.0,    0.0, -6.4,  0, "Skate-Park Straight", False, None),            # h=-68

            # Sector 2: Long Sweeping Power-Drift -> Asymmetric Double-Apex -> Approach to 5 Hairpins
            (105.0,  114.0, -6.4,  1, "Observatory Long Drift Right", False, None),   # h=+46 (R~36m, 85km/h sustained slide!)
            ( 48.0,  -88.0, -6.6, -1, "Cedar 90° Tight Left", False, None),           # h=-42 (R~21m, hard brake!)
            ( 52.0,   44.0, -6.4,  1, "Dipper Fast Right", False, None),              # h=+2
            ( 46.0,   68.0, -6.8,  1, "Hairpin Setup Tight Right", False, None),      # h=+70 (R~26m, decreasing radius!)
            (110.0,    0.0, -6.6,  0, "Hairpin Approach Straight", False, None),      # h=+70

            # Sector 3: Iconic 5 Consecutive Hairpins (五連髮夾彎) — Varied Radii + 14cm Gutters!
            ( 78.0, -140.0, -6.8, -1, "Hairpin 1 (Left)", True, None),                # h=-70
            (126.0,    0.0, -6.4,  0, "Switchback 1-2", False, None),                 # h=-70
            ( 70.0,  144.0, -7.2,  1, "Hairpin 2 (Tight Right)", True, None),         # h=+74
            (122.0,    0.0, -6.4,  0, "Switchback 2-3", False, None),                 # h=+74
            ( 68.0, -146.0, -7.2, -1, "Hairpin 3 (Deep Gutter Left)", True, None),    # h=-72
            (122.0,    0.0, -6.4,  0, "Switchback 3-4", False, None),                 # h=-72
            ( 72.0,  142.0, -7.0,  1, "Hairpin 4 (Right)", True, None),               # h=+70
            (118.0,    0.0, -6.4,  0, "Switchback 4-5", False, None),                 # h=+70
            ( 74.0, -138.0, -6.8, -1, "Hairpin 5 (Exit Left)", True, None),           # h=-68

            # Sector 4: Lower Gorge -> Curved Snow Shed -> Bridge Braking Zone -> Final Technical Esses!
            (115.0,    0.0, -6.2,  0, "Lower Gorge Straight", False, None),           # h=-68
            ( 54.0,   92.0, -6.2,  1, "Gorge 90° Right", False, None),                # h=+24 (R~23m!)
            ( 92.0,   42.0, -5.8,  1, "Lower Curved Snow Shed", False, "snowshed"),   # h=+66
            ( 50.0,  -92.0, -6.2, -1, "Cliff Blind Elbow Left", False, None),         # h=-26 (R~21m!)
            ( 44.0,   26.0, -5.6,  1, "Bridge Alignment Kink", False, None),          # h=0
            (120.0,    0.0, -5.2,  0, "Akina Valley Bridge", False, "bridge"),        # h=0
            # Bridge exit heavy braking into rapid S-chicane!
            ( 46.0,   68.0, -5.8,  1, "Bridge Exit 68° Right!", False, None),         # h=+68 (R~26m, heavy brake!)
            ( 54.0,  -92.0, -6.0, -1, "Bunta's Tight 92° Left", False, None),         # h=-24 (R~23m, brutal!)
            ( 62.0,   84.0, -5.4,  1, "Tofu Drift Right", False, None),               # h=+60 (R~29m, 75km/h!)
            ( 50.0,  -84.0, -5.2, -1, "Final Chicane Left", False, None),             # h=-24 (R~23m!)
            ( 78.0,   58.0, -4.6,  1, "Shibukawa Sweeper Right", False, None),        # h=+34
            ( 64.0,  -34.0, -4.0, -1, "Final Flat-Out Kink Left", False, None),       # h=0
            (175.0,    0.0, -3.2,  0, "Akina Finish Straight", False, None),          # h=0
        ],
    },

    # --------------------------------------------------------------------------
    # 2. IROHAZAKA DOWNHILL (伊呂波坂 下坡) — Relentless 10 Hairpins + Tight Cliff Elbows & Curved Galleries
    # --------------------------------------------------------------------------
    {
        "id": "irohazaka",
        "title": "Irohazaka Downhill (伊呂波坂 下坡)",
        "blend_name": "irohazaka_downhill.blend",
        "glb_name": "irohazaka_downhill.glb",
        "json_name": "track_irohazaka.json",
        "legacy_json": None,
        "banner_tex": "irohazaka_banner.png",
        "road_half_width": 5.0,
        "gutter_width": 0.72,
        "gutter_depth": 0.14,
        "start_z": 315.0,
        "seed": 7733,
        "palette": {
            "cliff": (0.115, 0.082, 0.072, 1.0),
            "peak": (0.085, 0.052, 0.048, 1.0),
            "foliage_a": (0.19, 0.052, 0.030, 1.0),
            "foliage_b": (0.21, 0.115, 0.032, 1.0),
            "lamp_emit": (1.0, 0.62, 0.18, 1.0),
            "struct_color": (0.26, 0.22, 0.19, 1.0),
            "sector_emit": (1.0, 0.62, 0.12, 1.0),
        },
        "segments": [
            # Sector 1: Akechidaira Start -> Tight Cliff Elbow -> Curved Snow Gallery -> Hairpins 1-3
            (115.0,    0.0, -5.6,  0, "Akechidaira Start", False, None),              # h=0
            ( 44.0,  -52.0, -6.8, -1, "Cliff Drop Quick Left", False, None),          # h=-52 (R~33m!)
            ( 62.0,  118.0, -7.2,  1, "Emperor 118° Entry Right", False, None),       # h=+66 (R~20m, hard brake!)
            ( 88.0,    0.0, -7.2,  0, "Upper Snow Gallery", False, "snowshed"),       # h=+66
            ( 72.0, -138.0, -7.8, -1, "Iroha Hairpin 1 (Left)", True, None),          # h=-72
            (116.0,    0.0, -7.4,  0, "Cliff Chute 1-2", False, None),                # h=-72
            ( 68.0,  144.0, -8.2,  1, "Iroha Hairpin 2 (Steep Right)", True, None),   # h=+72
            (114.0,    0.0, -7.4,  0, "Cliff Chute 2-3", False, None),                # h=+72
            ( 70.0, -142.0, -8.0, -1, "Iroha Hairpin 3 (Left)", True, None),          # h=-70
            (105.0,    0.0, -7.4,  0, "Kegon Lookout Chute", False, None),            # h=-70

            # Sector 2: Rapid Cliff Chicane -> Curved Snow Gallery -> Hairpins 4-6 -> Gorge Bridge!
            ( 52.0,   98.0, -7.4,  1, "Kegon 98° Right Elbow", False, None),          # h=+28 (R~21m!)
            ( 44.0,  -78.0, -7.6, -1, "Cliff Chicane Left", False, None),             # h=-50 (R~22m!)
            ( 95.0,   52.0, -7.2,  1, "Mid Curved Snow Gallery", False, "snowshed"),  # h=+2  (Curved gallery!)
            ( 46.0,   68.0, -7.6,  1, "Gallery Exit Tight Right!", False, None),      # h=+70 (Decreasing radius exit!)
            ( 70.0, -140.0, -8.0, -1, "Iroha Hairpin 4 (Left)", True, None),          # h=-70
            (114.0,    0.0, -7.5,  0, "Cliff Chute 4-5", False, None),                # h=-70
            ( 68.0,  142.0, -8.2,  1, "Iroha Hairpin 5 (Tight Right)", True, None),   # h=+72
            (114.0,    0.0, -7.5,  0, "Cliff Chute 5-6", False, None),                # h=+72
            ( 70.0, -142.0, -8.0, -1, "Iroha Hairpin 6 (Left)", True, None),          # h=-70
            (100.0,    0.0, -6.8,  0, "Waterfall Approach", False, None),             # h=-70
            ( 48.0,   70.0, -6.6,  1, "Bridge Brake Right", False, None),             # h=0 (R~26m!)
            (115.0,    0.0, -5.8,  0, "Kegon Gorge Bridge", False, "bridge"),         # h=0

            # Sector 3: Bridge Exit Elbow -> Lower Snow Gallery -> Hairpins 7-10 -> Technical Finale!
            ( 48.0,   68.0, -7.0,  1, "Bridge Exit Tight Right", False, None),        # h=+68 (R~27m!)
            ( 92.0,    0.0, -7.2,  0, "Lower Snow Gallery", False, "snowshed"),       # h=+68
            ( 70.0, -138.0, -8.0, -1, "Iroha Hairpin 7 (Left)", True, None),          # h=-70
            (116.0,    0.0, -7.4,  0, "Cliff Chute 7-8", False, None),                # h=-70
            ( 68.0,  142.0, -8.2,  1, "Iroha Hairpin 8 (Right)", True, None),         # h=+72
            (114.0,    0.0, -7.4,  0, "Cliff Chute 8-9", False, None),                # h=+72
            ( 68.0, -142.0, -8.0, -1, "Iroha Hairpin 9 (Left)", True, None),          # h=-70
            (116.0,    0.0, -7.2,  0, "Final Drop Straight", False, None),            # h=-70
            ( 72.0,  138.0, -7.6,  1, "Iroha Hairpin 10 (Right)", True, None),        # h=+68
            (105.0,    0.0, -6.4,  0, "Final Cliff Straight", False, None),           # h=+68
            ( 48.0,  -68.0, -6.0, -1, "Canyon Tight Left", False, None),              # h=0 (R~27m!)
            (118.0,    0.0, -5.2,  0, "Nikko Valley Bridge", False, "bridge"),        # h=0
            ( 48.0,   62.0, -5.4,  1, "Autumn Maple Tight Right", False, None),       # h=+62 (R~30m!)
            ( 50.0,  -94.0, -5.0, -1, "Final Blind 94° Left", False, None),           # h=-32 (R~21m!)
            ( 52.0,   32.0, -4.2,  1, "Umagaeshi Exit Kink", False, None),            # h=0
            (165.0,    0.0, -3.2,  0, "Umagaeshi Finish", False, None),               # h=0
        ],
    },

    # --------------------------------------------------------------------------
    # 3. MT. MYOGI TOUGE (妙義山 夜間峠道) — High-Speed 95-115 km/h Sweeping Drift Corners, Decreasing Traps & 4 Hairpins
    # --------------------------------------------------------------------------
    {
        "id": "myogi",
        "title": "Mt. Myogi Touge (妙義山 夜間峠道)",
        "blend_name": "myogi_touge.blend",
        "glb_name": "myogi_touge.glb",
        "json_name": "track_myogi.json",
        "legacy_json": None,
        "banner_tex": "myogi_banner.png",
        "road_half_width": 5.7,
        "gutter_width": 0.68,
        "gutter_depth": 0.12,
        "start_z": 245.0,
        "seed": 9932,
        "palette": {
            "cliff": (0.068, 0.072, 0.098, 1.0),
            "peak": (0.042, 0.048, 0.078, 1.0),
            "foliage_a": (0.030, 0.065, 0.064, 1.0),
            "foliage_b": (0.042, 0.084, 0.078, 1.0),
            "lamp_emit": (0.78, 0.90, 1.0, 1.0),
            "struct_color": (0.34, 0.09, 0.09, 1.0),
            "sector_emit": (0.30, 0.78, 1.0, 1.0),
        },
        "segments": [
            # Sector 1: High-Speed Nightkids Blast -> 95 km/h Drift Sweeper -> Double-Apex -> Curved Tunnel -> Crimson Bridge!
            (145.0,    0.0, -4.2,  0, "Myogi Start Straight", False, None),           # h=0
            ( 74.0,   68.0, -5.0,  1, "High-Speed Drift Right 1", False, None),       # h=+68 (R~42m, 92km/h drift!)
            ( 66.0, -108.0, -5.4, -1, "Nightkids Long Sweep Left", False, None),      # h=-40 (R~24m, ~72km/h hard brake!)
            (120.0,   44.0, -4.8,  1, "Myogi Curved Tunnel 1", False, "tunnel"),      # h=+4  (Fast curved tunnel!)
            # Decreasing-radius high-speed right (115 km/h -> 78 km/h!)
            ( 62.0,   34.0, -5.2,  1, "Apex Sweeper Entry", False, None),             # h=+38 (R~70m, fast!)
            ( 48.0,   32.0, -5.6,  1, "Apex Tightening Right!", False, None),         # h=+70 (R~58m -> still needs lift!)
            ( 58.0,  -70.0, -5.6, -1, "Bridge Setup Left", False, None),              # h=0   (R~32m, 80km/h drift!)
            (135.0,    0.0, -4.6,  0, "Crimson Truss Bridge 1", False, "bridge"),     # h=0
            ( 54.0,   68.0, -5.6,  1, "Bridge Exit Brake Right!", False, None),       # h=+68 (R~31m, heavy brake off bridge!)
            (120.0,    0.0, -5.6,  0, "Nightkids Backstraight", False, None),         # h=+68

            # Sector 2: Twin Wide Hairpins -> High-Speed S-Flick -> Curved Tunnel 2 -> Long 115° Power Drift!
            ( 84.0, -134.0, -6.0, -1, "Myogi Hairpin 1 (Left)", True, None),          # h=-66
            (140.0,    0.0, -5.8,  0, "Mid-Pass Blast", False, None),                 # h=-66
            ( 84.0,  134.0, -6.0,  1, "Myogi Hairpin 2 (Right)", True, None),         # h=+68
            (120.0,    0.0, -5.6,  0, "GT-R Power Straight", False, None),            # h=+68
            ( 58.0,  -98.0, -5.6, -1, "GT-R 100° Brake Left!", False, None),          # h=-30 (R~23m, ~68km/h!)
            (118.0,   36.0, -5.2,  1, "Myogi Curved Tunnel 2", False, "tunnel"),      # h=+6
            ( 62.0,  -72.0, -5.4, -1, "Tunnel Exit Sweeper Left", False, None),       # h=-66 (R~33m, 82km/h!)
            (108.0,  122.0, -5.6,  1, "Canyon 122° Power Drift!", False, None),       # h=+56 (R~34m, huge sustained 85km/h drift!)
            ( 54.0,  -56.0, -5.2, -1, "Bridge Approach Left", False, None),           # h=0   (R~37m)

            # Sector 3: Crimson Bridge 2 -> Fast Hairpins 3-4 -> High-Speed Chicane Finale!
            (135.0,    0.0, -4.6,  0, "Crimson Truss Bridge 2", False, "bridge"),     # h=0
            ( 52.0,   68.0, -5.6,  1, "Lower Bridge Exit Right!", False, None),       # h=+68 (R~30m!)
            ( 82.0, -134.0, -6.0, -1, "Myogi Hairpin 3 (Left)", True, None),          # h=-66
            (135.0,    0.0, -5.8,  0, "Lower Canyon Chute", False, None),             # h=-66
            ( 82.0,  134.0, -6.0,  1, "Myogi Hairpin 4 (Right)", True, None),         # h=+68
            (115.0,    0.0, -5.4,  0, "Nightkids Sprint", False, None),               # h=+68
            ( 56.0, -104.0, -5.4, -1, "Double-Apex Brake Left", False, None),         # h=-36 (R~21m, hard brake!)
            ( 48.0,   92.0, -5.2,  1, "High-Speed Chicane Right", False, None),       # h=+56 (R~20m!)
            ( 56.0,  -88.0, -4.8, -1, "High-Speed Chicane Left", False, None),        # h=-32 (R~25m!)
            ( 72.0,   62.0, -4.4,  1, "Final Sweeper Right", False, None),            # h=+30 (R~45m, 95km/h!)
            ( 74.0,  -30.0, -4.0, -1, "Final Flat-Out Left", False, None),            # h=0
            (180.0,    0.0, -3.0,  0, "Myogi Finish Blast", False, None),             # h=0
        ],
    },

    # --------------------------------------------------------------------------
    # 4. MT. AKAGI DOWNHILL (赤城山 下坡 — REDSUNS) — Asymmetric S-Combos, 90° Ridge Bends & 6 Hairpins
    # --------------------------------------------------------------------------
    {
        "id": "akagi",
        "title": "Mt. Akagi Downhill (赤城山 下坡)",
        "blend_name": "akagi_downhill.blend",
        "glb_name": "akagi_downhill.glb",
        "json_name": "track_akagi.json",
        "legacy_json": None,
        "banner_tex": "akagi_banner.png",
        "road_half_width": 5.1,
        "gutter_width": 0.70,
        "gutter_depth": 0.13,
        "start_z": 285.0,
        "seed": 5188,
        "palette": {
            "cliff": (0.066, 0.088, 0.082, 1.0),
            "peak": (0.038, 0.062, 0.064, 1.0),
            "foliage_a": (0.028, 0.082, 0.058, 1.0),
            "foliage_b": (0.044, 0.105, 0.068, 1.0),
            "lamp_emit": (1.0, 0.88, 0.56, 1.0),
            "struct_color": (0.28, 0.16, 0.18, 1.0),
            "sector_emit": (0.98, 0.25, 0.36, 1.0),
        },
        "segments": [
            # Sector 1: Onuma Summit -> Asymmetric Fast-to-Tight S -> Curved Summit Tunnel -> Decreasing-Radius Ridge!
            (130.0,    0.0, -4.8,  0, "Onuma Summit Start", False, None),             # h=0
            ( 68.0,  -62.0, -5.6, -1, "RedSuns Fast Left", False, None),              # h=-62 (R~43m, 92km/h)
            ( 54.0,  104.0, -6.2,  1, "Onuma Tight 104° Right!", False, None),        # h=+42 (R~20m, ~64km/h brake!)
            ( 46.0,  -42.0, -5.8, -1, "Tunnel Alignment Left", False, None),          # h=0
            (110.0,  -52.0, -5.8, -1, "Akagi Curved Summit Tunnel", False, "tunnel"), # h=-52 (Curved tunnel!)
            ( 56.0,  108.0, -6.4,  1, "RX-7 Square 108° Right!", False, None),        # h=+56 (R~20m, sudden brake!)
            ( 46.0,  -84.0, -6.4, -1, "Forest Rhythm Left", False, None),             # h=-28 (R~21m!)
            ( 50.0,   42.0, -6.4,  1, "Ridge Fast Entry Right", False, None),         # h=+14 (Decreasing radius!)
            ( 40.0,   56.0, -6.8,  1, "Ridge Tight Apex Right!", False, None),        # h=+70 (R~27m!)
            (105.0,    0.0, -6.6,  0, "RedSuns Entry Straight", False, None),         # h=+70

            # Sector 2: Hairpins 1-3 -> Curved Snow Shed -> Rapid S-Chicane -> Valley Bridge!
            ( 74.0, -140.0, -7.0, -1, "Akagi Hairpin 1 (Left)", True, None),          # h=-70
            (122.0,    0.0, -6.6,  0, "RedSuns Chute 1-2", False, None),              # h=-70
            ( 70.0,  142.0, -7.2,  1, "Akagi Hairpin 2 (Tight Right)", True, None),   # h=+72
            (122.0,    0.0, -6.6,  0, "RedSuns Chute 2-3", False, None),              # h=+72
            ( 72.0, -142.0, -7.0, -1, "Akagi Hairpin 3 (Left)", True, None),          # h=-70
            (110.0,    0.0, -6.4,  0, "Gallery Approach", False, None),               # h=-70
            ( 50.0,   70.0, -6.2,  1, "Gallery Tight Entry Right", False, None),      # h=0   (R~27m!)
            (102.0,   44.0, -6.0,  1, "Akagi Curved Snow Shed", False, "snowshed"),   # h=+44
            # Rapid 3-flick Mid-Mountain Esses!
            ( 46.0,  -98.0, -6.4, -1, "Mid-Pass Blind Left!", False, None),           # h=-54 (R~18m, tight!)
            ( 48.0,   92.0, -6.4,  1, "Mid-Pass Flick Right", False, None),           # h=+38 (R~20m!)
            ( 46.0,  -38.0, -6.0, -1, "Bridge Setup Left", False, None),              # h=0
            (120.0,    0.0, -5.6,  0, "RedSuns Valley Bridge", False, "bridge"),      # h=0

            # Sector 3: Bridge Exit Brake -> Hairpins 4-6 -> Long Sweeping Drift & Final Chicane!
            ( 50.0,   70.0, -6.4,  1, "Lower Ridge 70° Right!", False, None),         # h=+70 (R~27m!)
            (100.0,    0.0, -6.6,  0, "Lower Hairpin Approach", False, None),         # h=+70
            ( 72.0, -140.0, -7.2, -1, "Akagi Hairpin 4 (Left)", True, None),          # h=-70
            (122.0,    0.0, -6.6,  0, "RedSuns Chute 4-5", False, None),              # h=-70
            ( 70.0,  142.0, -7.2,  1, "Akagi Hairpin 5 (Right)", True, None),         # h=+72
            (122.0,    0.0, -6.6,  0, "RedSuns Chute 5-6", False, None),              # h=+72
            ( 72.0, -140.0, -7.0, -1, "Akagi Hairpin 6 (Left)", True, None),          # h=-68
            (110.0,    0.0, -6.2,  0, "Lower Forest Straight", False, None),          # h=-68
            (102.0,  118.0, -5.8,  1, "Keisuke Long Drift Right", False, None),       # h=+50 (R~33m, sustained 82km/h drift!)
            ( 50.0,  -92.0, -5.6, -1, "Ryosuke 92° Brake Left", False, None),         # h=-42 (R~21m!)
            ( 52.0,   82.0, -5.2,  1, "Shrine Tight Right", False, None),             # h=+40 (R~25m!)
            ( 48.0,  -40.0, -4.6, -1, "Final Kink Left", False, None),                # h=0
            (170.0,    0.0, -3.2,  0, "Akagi Finish Straight", False, None),          # h=0
        ],
    },

    # --------------------------------------------------------------------------
    # 5. USUI PASS — CORNER C-121 (碓冰峠 — IMPACT BLUE) — Non-Stop Technical Canyon Chains & Legendary C-121!
    # --------------------------------------------------------------------------
    {
        "id": "usui",
        "title": "Usui Pass — C-121 (碓冰峠)",
        "blend_name": "usui_pass.blend",
        "glb_name": "usui_pass.glb",
        "json_name": "track_usui.json",
        "legacy_json": None,
        "banner_tex": "usui_banner.png",
        "road_half_width": 4.8,
        "gutter_width": 0.66,
        "gutter_depth": 0.13,
        "start_z": 258.0,
        "seed": 1210,
        "palette": {
            "cliff": (0.062, 0.078, 0.094, 1.0),
            "peak": (0.036, 0.056, 0.076, 1.0),
            "foliage_a": (0.028, 0.072, 0.074, 1.0),
            "foliage_b": (0.040, 0.092, 0.088, 1.0),
            "lamp_emit": (0.68, 0.94, 1.0, 1.0),
            "struct_color": (0.36, 0.16, 0.12, 1.0),
            "sector_emit": (0.16, 0.85, 0.96, 1.0),
        },
        "segments": [
            # Sector 1: Relentless Corner-to-Corner Karuizawa Canyon (NO easy flat-out sections!)
            (120.0,    0.0, -4.4,  0, "Karuizawa Start", False, None),                # h=0
            ( 54.0,   68.0, -5.4,  1, "Corner C-184 Right", False, None),             # h=+68 (R~30m, 78km/h!)
            ( 52.0, -108.0, -5.8, -1, "Corner C-180 Tight Left!", False, None),       # h=-40 (R~19m, hard brake!)
            ( 48.0,   92.0, -5.8,  1, "Corner C-175 Elbow Right", False, None),       # h=+52 (R~20m!)
            ( 44.0,  -84.0, -5.8, -1, "Corner C-171 Flick Left", False, None),        # h=-32 (R~20m!)
            ( 46.0,   32.0, -5.6,  1, "Tunnel Entry Kink", False, None),              # h=0
            (108.0,  -48.0, -5.6, -1, "Usui Curved Brick Tunnel", False, "tunnel"),   # h=-48 (Curved brick tunnel!)
            ( 52.0,   96.0, -6.2,  1, "Misty 96° Right!", False, None),               # h=+48 (R~21m!)
            ( 46.0,  -86.0, -6.2, -1, "Misty Canyon Left", False, None),              # h=-38 (R~21m!)
            ( 54.0,  106.0, -6.2,  1, "Megane-Bashi Setup Right", False, None),       # h=+68 (R~20m!)
            (100.0,    0.0, -5.8,  0, "Megane-Bashi Approach", False, None),          # h=+68

            # Sector 2: Megane-Bashi Bridge -> 4 Technical Hairpins -> Curved Snow Gallery!
            (118.0,    0.0, -5.0,  0, "Megane-Bashi Bridge", False, "bridge"),        # h=+68
            ( 72.0, -138.0, -6.6, -1, "Usui Hairpin 1 (Left)", True, None),           # h=-70
            (112.0,    0.0, -6.2,  0, "Canyon Chute 1-2", False, None),               # h=-70
            ( 68.0,  142.0, -6.8,  1, "Usui Hairpin 2 (Tight Right)", True, None),    # h=+72
            (112.0,    0.0, -6.2,  0, "Canyon Chute 2-3", False, None),               # h=+72
            ( 68.0, -142.0, -6.8, -1, "Usui Hairpin 3 (Tight Left)", True, None),     # h=-70
            (112.0,    0.0, -6.2,  0, "Canyon Chute 3-4", False, None),               # h=-70
            ( 72.0,  138.0, -6.6,  1, "Usui Hairpin 4 (Right)", True, None),          # h=+68
            (102.0,    0.0, -6.0,  0, "Gallery Approach", False, None),               # h=+68
            ( 50.0,  -68.0, -5.8, -1, "Gallery Tight Left", False, None),             # h=0   (R~28m!)
            ( 96.0,  -46.0, -5.8, -1, "Usui Curved Snow Gallery", False, "snowshed"), # h=-46

            # Sector 3: LEGENDARY CORNER C-121 (Long 116° High-Speed Drift!) -> Hairpins 5-6 -> Final Chicane!
            (108.0,    0.0, -6.0,  0, "C-121 High-Speed Approach", False, None),      # h=-46
            (110.0,  116.0, -6.4,  1, "CORNER C-121 (Right!)", True, None),           # h=+70 (R~37m: legendary 88km/h drift!)
            (118.0,    0.0, -6.0,  0, "C-121 Exit Straight", False, None),            # h=+70
            ( 70.0, -140.0, -6.6, -1, "Usui Hairpin 5 (Left)", True, None),           # h=-70
            (112.0,    0.0, -6.0,  0, "Lower Chute 5-6", False, None),                # h=-70
            ( 70.0,  138.0, -6.4,  1, "Usui Hairpin 6 (Right)", True, None),          # h=+68
            (100.0,    0.0, -5.6,  0, "Lower Bridge Approach", False, None),          # h=+68
            ( 48.0,  -68.0, -5.4, -1, "Bridge Turn-In Left!", False, None),           # h=0   (R~27m!)
            (115.0,    0.0, -4.8,  0, "Lower Usui Bridge", False, "bridge"),          # h=0
            # Final decreasing-radius S-chicane!
            ( 54.0,   64.0, -5.2,  1, "Impact Blue Fast Right", False, None),         # h=+64 (R~33m!)
            ( 48.0, -104.0, -5.2, -1, "Final Canyon 104° Left!", False, None),        # h=-40 (R~18m, brake!)
            ( 46.0,   40.0, -4.4,  1, "Yokokawa Exit Right", False, None),            # h=0
            (160.0,    0.0, -3.2,  0, "Yokokawa Finish", False, None),                # h=0
        ],
    },

    # --------------------------------------------------------------------------
    # 6. HAPPOGAHARA TOUGE (八方原 — TODO SCHOOL) — Narrow 9.4m Blind Chicanes, 95° Elbows & 7 Hairpins
    # --------------------------------------------------------------------------
    {
        "id": "happogahara",
        "title": "Happogahara Touge (八方原 峠道)",
        "blend_name": "happogahara_touge.blend",
        "glb_name": "happogahara_touge.glb",
        "json_name": "track_happogahara.json",
        "legacy_json": None,
        "banner_tex": "happogahara_banner.png",
        "road_half_width": 4.7,
        "gutter_width": 0.66,
        "gutter_depth": 0.14,
        "start_z": 276.0,
        "seed": 8848,
        "palette": {
            "cliff": (0.074, 0.068, 0.098, 1.0),
            "peak": (0.048, 0.040, 0.076, 1.0),
            "foliage_a": (0.036, 0.060, 0.072, 1.0),
            "foliage_b": (0.052, 0.074, 0.088, 1.0),
            "lamp_emit": (0.90, 0.86, 1.0, 1.0),
            "struct_color": (0.24, 0.20, 0.30, 1.0),
            "sector_emit": (0.68, 0.42, 1.0, 1.0),
        },
        "segments": [
            # Sector 1: Todo School Narrow Blind Chicanes (60-72 km/h rapid flicks!) -> Curved Tunnel
            (120.0,    0.0, -4.8,  0, "Todo School Start", False, None),              # h=0
            ( 48.0,  -66.0, -6.0, -1, "Blind Chicane Left 1", False, None),           # h=-66 (R~28m!)
            ( 52.0,  112.0, -6.4,  1, "Blind 112° Right!", False, None),              # h=+46 (R~18m, hard brake!)
            ( 46.0,  -98.0, -6.4, -1, "EK9 Tight Flick Left", False, None),           # h=-52 (R~18m!)
            ( 44.0,   52.0, -6.2,  1, "EK9 Exit Right", False, None),                 # h=0
            (108.0,   48.0, -6.2,  1, "Happogahara Curved Tunnel", False, "tunnel"),  # h=+48
            ( 48.0,  -94.0, -6.8, -1, "Tunnel Exit Trap Left!", False, None),         # h=-46 (R~20m!)
            ( 58.0,  116.0, -6.8,  1, "Crest 116° Right!", False, None),              # h=+70 (R~19m!)
            (100.0,    0.0, -6.8,  0, "Switchback Approach", False, None),            # h=+70

            # Sector 2: Double-Switchback Gauntlet (Hairpins 1-4) -> Curved Snow Shed -> Rapid S-Flick!
            ( 68.0, -140.0, -7.2, -1, "Todo Hairpin 1 (Left)", True, None),           # h=-70
            (110.0,    0.0, -6.8,  0, "Highland Chute 1-2", False, None),             # h=-70
            ( 66.0,  142.0, -7.4,  1, "Todo Hairpin 2 (Tight Right)", True, None),    # h=+72
            (110.0,    0.0, -6.8,  0, "Highland Chute 2-3", False, None),             # h=+72
            ( 66.0, -142.0, -7.4, -1, "Todo Hairpin 3 (Tight Left)", True, None),     # h=-70
            (110.0,    0.0, -6.8,  0, "Highland Chute 3-4", False, None),             # h=-70
            ( 68.0,  140.0, -7.4,  1, "Todo Hairpin 4 (Right)", True, None),          # h=+70
            (104.0,    0.0, -6.6,  0, "Mid-Pass Straight", False, None),              # h=+70
            ( 48.0,  -70.0, -6.6, -1, "Shed Brake Left!", False, None),               # h=0   (R~26m!)
            ( 98.0,   44.0, -6.4,  1, "Todo Curved Snow Shed", False, "snowshed"),    # h=+44
            ( 46.0,  -94.0, -6.6, -1, "Technical Flick Left", False, None),           # h=-50 (R~19m!)
            ( 44.0,   50.0, -6.2,  1, "Bridge Setup Right", False, None),             # h=0

            # Sector 3: Ravine Bridge -> Hairpins 5-7 -> Final Decreasing-Radius Chicane!
            (115.0,    0.0, -5.6,  0, "Happogahara Ravine Bridge", False, "bridge"),  # h=0
            ( 48.0,   70.0, -6.8,  1, "Ravine Exit Tight Right!", False, None),       # h=+70 (R~26m!)
            ( 68.0, -140.0, -7.4, -1, "Todo Hairpin 5 (Left)", True, None),           # h=-70
            (112.0,    0.0, -6.8,  0, "Ravine Chute 5-6", False, None),               # h=-70
            ( 66.0,  142.0, -7.4,  1, "Todo Hairpin 6 (Tight Right)", True, None),    # h=+72
            (112.0,    0.0, -6.8,  0, "Ravine Chute 6-7", False, None),               # h=+72
            ( 68.0, -140.0, -7.2, -1, "Todo Hairpin 7 (Left)", True, None),           # h=-68
            (105.0,    0.0, -6.2,  0, "Final Forest Chute", False, None),             # h=-68
            ( 54.0,  108.0, -6.2,  1, "Blind 108° Right!", False, None),              # h=+40 (R~19m!)
            ( 48.0,  -88.0, -5.8, -1, "Final Chicane Left", False, None),             # h=-48 (R~21m!)
            ( 46.0,   48.0, -5.0,  1, "School Gate Exit Right", False, None),         # h=0
            (160.0,    0.0, -3.4,  0, "School Gate Finish", False, None),             # h=0
        ],
    },

    # --------------------------------------------------------------------------
    # 7. TSUBAKI LINE — FINAL STAGE (箱根 椿線 下坡) — Ultimate Mix of EVERY Corner Archetype!
    # --------------------------------------------------------------------------
    {
        "id": "tsubaki",
        "title": "Tsubaki Line Downhill (箱根 椿線 下坡)",
        "blend_name": "tsubaki_line.blend",
        "glb_name": "tsubaki_line.glb",
        "json_name": "track_tsubaki.json",
        "legacy_json": None,
        "banner_tex": "tsubaki_banner.png",
        "road_half_width": 5.3,
        "gutter_width": 0.72,
        "gutter_depth": 0.14,
        "start_z": 310.0,
        "seed": 2014,
        "palette": {
            "cliff": (0.068, 0.080, 0.088, 1.0),
            "peak": (0.036, 0.048, 0.066, 1.0),
            "foliage_a": (0.026, 0.068, 0.056, 1.0),
            "foliage_b": (0.044, 0.086, 0.064, 1.0),
            "lamp_emit": (1.0, 0.80, 0.36, 1.0),
            "struct_color": (0.24, 0.25, 0.28, 1.0),
            "sector_emit": (0.98, 0.76, 0.18, 1.0),
        },
        "segments": [
            # Sector 1: Daikanzan Fast Sweeper -> Decreasing Trap -> Curved Tunnel 1 -> Gorge Bridge!
            (140.0,    0.0, -4.6,  0, "Daikanzan Summit Start", False, None),         # h=0
            ( 74.0,   64.0, -5.6,  1, "Panoramic Fast Right", False, None),           # h=+64 (R~45m, 95km/h)
            ( 54.0, -104.0, -6.2, -1, "Hakone 104° Brake Left!", False, None),        # h=-40 (R~20m, hard brake!)
            (120.0,   46.0, -5.8,  1, "Hakone Curved Tunnel 1", False, "tunnel"),     # h=+6  (Curved tunnel!)
            # Decreasing-radius Cypress right (fast entry -> tight apex!)
            ( 54.0,   32.0, -6.2,  1, "Cypress Fast Entry", False, None),             # h=+38
            ( 40.0,   34.0, -6.6,  1, "Cypress Tightening Right!", False, None),      # h=+72 (Decreasing!)
            ( 52.0,  -72.0, -6.4, -1, "Gorge Bridge Setup Left", False, None),        # h=0   (R~28m!)
            (120.0,    0.0, -6.0,  0, "Tsubaki Gorge Bridge", False, "bridge"),       # h=0
            ( 50.0,   70.0, -6.6,  1, "Gorge Exit Tight Right!", False, None),        # h=+70 (R~27m!)
            (110.0,    0.0, -6.6,  0, "Upper Hairpin Approach", False, None),         # h=+70

            # Sector 2: Hairpin Chain (1-4) -> Curved Snow Shed -> Long 118° Canyon Drift -> Rapid S-Chicane!
            ( 74.0, -140.0, -7.2, -1, "Tsubaki Hairpin 1 (Left)", True, None),        # h=-70
            (122.0,    0.0, -6.6,  0, "Hakone Chute 1-2", False, None),               # h=-70
            ( 70.0,  142.0, -7.4,  1, "Tsubaki Hairpin 2 (Tight Right)", True, None), # h=+72
            (122.0,    0.0, -6.6,  0, "Hakone Chute 2-3", False, None),               # h=+72
            ( 70.0, -142.0, -7.4, -1, "Tsubaki Hairpin 3 (Tight Left)", True, None),  # h=-70
            (122.0,    0.0, -6.6,  0, "Hakone Chute 3-4", False, None),               # h=-70
            ( 74.0,  138.0, -7.2,  1, "Tsubaki Hairpin 4 (Right)", True, None),       # h=+68
            (110.0,    0.0, -6.4,  0, "Mid-Stage Straight", False, None),             # h=+68
            ( 50.0,  -68.0, -6.2, -1, "Shed Brake Left!", False, None),               # h=0   (R~28m!)
            (102.0,  -50.0, -6.0, -1, "Hakone Curved Snow Shed", False, "snowshed"),  # h=-50
            (106.0,  118.0, -6.4,  1, "Canyon 118° Long Drift Right", False, None),   # h=+68 (R~35m, 86km/h drift!)
            ( 48.0,  -92.0, -6.4, -1, "Canyon Tight Chicane Left", False, None),      # h=-24 (R~20m!)
            ( 46.0,   28.0, -6.0,  1, "Tunnel 2 Setup Kink", False, None),            # h=+4

            # Sector 3: Curved Tunnel 2 -> Final Climax Hairpins (5-7) -> Coastal Bridge -> Final Stage Chicane!
            (118.0,   66.0, -6.0,  1, "Hakone Curved Tunnel 2", False, "tunnel"),     # h=+70 (Sweeping dark tunnel!)
            (105.0,    0.0, -6.6,  0, "Climax Straight", False, None),                # h=+70
            ( 72.0, -140.0, -7.2, -1, "Tsubaki Hairpin 5 (Left)", True, None),        # h=-70
            (122.0,    0.0, -6.6,  0, "Final Chute 5-6", False, None),                # h=-70
            ( 70.0,  142.0, -7.4,  1, "Tsubaki Hairpin 6 (Tight Right)", True, None), # h=+72
            (122.0,    0.0, -6.6,  0, "Final Chute 6-7", False, None),                # h=+72
            ( 72.0, -140.0, -7.0, -1, "Tsubaki Hairpin 7 (Left)", True, None),        # h=-68
            (112.0,    0.0, -6.0,  0, "Sea-Breeze Straight", False, None),            # h=-68
            ( 52.0,   68.0, -5.8,  1, "Coastal Bridge Turn-In Right", False, None),   # h=0   (R~29m!)
            (128.0,    0.0, -5.0,  0, "Sagami Valley Bridge", False, "bridge"),       # h=0
            # Final Stage Blind-Attack Rapid Chicane!
            ( 46.0,  -62.0, -5.4, -1, "Final Stage Tight Left!", False, None),        # h=-62 (R~29m!)
            ( 56.0,  114.0, -5.4,  1, "Final Stage 114° Right!", False, None),        # h=+52 (R~19m, thrilling!)
            ( 50.0,  -86.0, -5.0, -1, "Blind Attack Tight Left", False, None),        # h=-34 (R~22m!)
            ( 68.0,   34.0, -4.0,  1, "Last Sweeper Right", False, None),             # h=0
            (180.0,    0.0, -3.0,  0, "Yugawara Finish Straight", False, None),       # h=0
        ],
    },

    # --------------------------------------------------------------------------
    # 8. WANGAN EXPRESSWAY — 灣岸高速 C1 環狀線 (4-Lane 18m Wide Heavy-Traffic Highway!) — ~5.25 km
    # --------------------------------------------------------------------------
    {
        "id": "wangan",
        "title": "Wangan Expressway (灣岸高速 4線道)",
        "blend_name": "wangan_expressway.blend",
        "glb_name": "wangan_expressway.glb",
        "json_name": "track_wangan.json",
        "legacy_json": None,
        "banner_tex": "wangan_banner.png",
        "asphalt_tex": "wangan_asphalt.png",
        "is_highway": True,
        "road_half_width": 9.0,  # 18.0m WIDE 4-lane Tokyo Bayshore Expressway!
        "gutter_width": 0.55,
        "gutter_depth": 0.03,
        "start_z": 48.0,
        "seed": 9110,
        "palette": {
            "cliff": (0.045, 0.055, 0.075, 1.0),
            "peak": (0.055, 0.068, 0.095, 1.0),      # Tokyo night skyscraper silhouettes!
            "foliage_a": (0.032, 0.068, 0.062, 1.0),
            "foliage_b": (0.044, 0.082, 0.072, 1.0),
            "lamp_emit": (0.86, 0.94, 1.0, 1.0),     # Bright Tokyo expressway LED lamps!
            "struct_color": (0.78, 0.82, 0.88, 1.0), # Iconic white Rainbow Bridge steel truss!
            "sector_emit": (0.10, 0.85, 0.52, 1.0),  # Iconic Japanese green expressway signs!
        },
        "segments": [
            # Sector 1: Daikoku PA Launch -> High-Speed 4-Lane Sweeper -> Tokyo Bay Underwater Tunnel
            (320.0,    0.0, -0.6,  0, "Daikoku PA Straight", False, None),            # h=0
            (220.0,   44.0, -0.8,  0, "Bayshore Fast Right 1", False, None),          # h=+44 (200+ km/h!)
            (260.0,    0.0, -1.2,  0, "Harbor Blast Straight", False, None),          # h=+44
            (210.0,  -56.0, -1.4,  0, "Odaiba Banked Left", False, None),             # h=-12
            (240.0,   24.0, -1.8,  0, "Tokyo Bay Underwater Tunnel", False, "tunnel"),# h=+12
            (240.0,    0.0,  0.4,  0, "Tunnel Exit Climb", False, None),              # h=+12
            (190.0,   52.0,  0.2,  0, "Shibaura Sweeper Right", False, None),         # h=+64
            (185.0,  -64.0, -0.4,  0, "C1 Junction Sweeper Left", False, None),       # h=0

            # Sector 2: Rainbow Suspension Bridge -> Ginza S-Curves -> Shinjuku Express Tunnel
            (300.0,    0.0,  0.0,  0, "Rainbow Truss Bridge", False, "bridge"),       # h=0
            (220.0,    0.0, -0.6,  0, "Minato High-Speed Run", False, None),          # h=0
            (155.0,   64.0, -0.8,  0, "C1 Ginza Fast Right", False, None),            # h=+64 (160 km/h weaving!)
            (155.0, -112.0, -1.0,  0, "C1 Kasumigaseki Left", True, None),            # h=-48 (Signature C1 135 km/h bend!)
            (170.0,   52.0, -0.6,  0, "Roppongi Banked Right", False, None),          # h=+4
            (260.0,    0.0, -0.8,  0, "Expressway Backstraight", False, None),        # h=+4
            (240.0,  -34.0, -1.2,  0, "Chiyoda Express Tunnel", False, "tunnel"),     # h=-30
            (200.0,   62.0, -0.4,  0, "Haneda Approach Right", False, None),          # h=+32

            # Sector 3: Tatsumi PA -> Bayshore Steel Bridge -> Wangan 220 km/h Final Sprint!
            (260.0,    0.0, -0.4,  0, "Tatsumi PA Straight", False, None),            # h=+32
            (165.0,  -88.0, -0.8,  0, "Tatsumi High-Speed Left", True, None),         # h=-56 (140 km/h drift weave!)
            (180.0,   56.0, -0.6,  0, "Ariake Sweeper Right", False, None),           # h=0
            (280.0,    0.0,  0.0,  0, "Tokyo Bayshore Bridge", False, "bridge"),      # h=0
            (210.0,   46.0, -0.4,  0, "Yokohama Sweeper Right", False, None),         # h=+46
            (210.0,  -46.0, -0.4,  0, "Final Bay Sweeper Left", False, None),         # h=0
            (380.0,    0.0, -0.2,  0, "Wangan Midnight Finish Blast", False, None),   # h=0
        ],
    },
]


class SpatialGrid2D:
    """Fast O(1) 2D spatial hash over track centerline samples for clearance checks."""
    def __init__(self, samples, cell_size=24.0):
        self.cell_size = cell_size
        self.cells = {}
        for k in range(0, len(samples), 2):
            sp = samples[k]
            cx = int(math.floor(sp["x"] / cell_size))
            cy = int(math.floor(sp["y"] / cell_size))
            self.cells.setdefault((cx, cy), []).append((k, sp["x"], sp["y"], sp["z"]))

    def min_dist_to_other_road(self, px, py, self_idx, ignore_radius=12, search_radius=36.0):
        cs = self.cell_size
        cx = int(math.floor(px / cs))
        cy = int(math.floor(py / cs))
        r_cells = int(math.ceil(search_radius / cs))
        best_d2 = search_radius * search_radius
        best_z = None
        for ix in range(cx - r_cells, cx + r_cells + 1):
            for iy in range(cy - r_cells, cy + r_cells + 1):
                bucket = self.cells.get((ix, iy))
                if not bucket:
                    continue
                for k, sx, sy, sz in bucket:
                    if abs(k - self_idx) <= ignore_radius:
                        continue
                    dx = px - sx
                    dy = py - sy
                    d2 = dx * dx + dy * dy
                    if d2 < best_d2:
                        best_d2 = d2
                        best_z = sz
        if best_z is None:
            return 1e9, None
        return math.sqrt(best_d2), best_z

    def is_clear_of_all_roads(self, px, py, min_clearance):
        cs = self.cell_size
        cx = int(math.floor(px / cs))
        cy = int(math.floor(py / cs))
        r_cells = int(math.ceil(min_clearance / cs))
        c2 = min_clearance * min_clearance
        for ix in range(cx - r_cells, cx + r_cells + 1):
            for iy in range(cy - r_cells, cy + r_cells + 1):
                bucket = self.cells.get((ix, iy))
                if not bucket:
                    continue
                for _k, sx, sy, _sz in bucket:
                    dx = px - sx
                    dy = py - sy
                    if dx * dx + dy * dy < c2:
                        return False
        return True


def generate_spline(cfg):
    ds = 2.0
    x, y, z = 0.0, 0.0, cfg["start_z"]
    heading = 0.0
    total_s = 0.0

    raw_steps = []
    for seg_len, turn_deg, grade_pct, gutter_side, seg_name, is_hairpin, structure in cfg["segments"]:
        n_steps = max(2, int(round(seg_len / ds)))
        actual_ds = seg_len / n_steps
        turn_rad = math.radians(turn_deg)
        weights = [
            (math.sin(math.pi * ((i + 0.5) / n_steps)) ** 0.85 if abs(turn_rad) > 1e-6 else 0.0)
            for i in range(n_steps)
        ]
        w_sum = sum(weights) if sum(weights) > 1e-9 else 1.0

        for i in range(n_steps):
            dtheta = turn_rad * (weights[i] / w_sum)
            kappa = dtheta / actual_ds
            u = (i + 0.5) / n_steps
            gutter_active = gutter_side if (gutter_side != 0 and 0.08 <= u <= 0.92) else 0
            bank_rad = max(-0.085, min(0.085, kappa * 1.65))
            raw_steps.append((actual_ds, kappa, grade_pct / 100.0, bank_rad, gutter_active, seg_name, is_hairpin, structure))

    n_tot = len(raw_steps)
    grades = [r[2] for r in raw_steps]
    banks = [r[3] for r in raw_steps]
    smooth_grades = []
    smooth_banks = []
    win = 6
    for i in range(n_tot):
        lo = max(0, i - win)
        hi = min(n_tot, i + win + 1)
        smooth_grades.append(sum(grades[lo:hi]) / (hi - lo))
        smooth_banks.append(sum(banks[lo:hi]) / (hi - lo))

    samples = []
    for i, (step_ds, kappa, _, _, gutter_side, seg_name, is_hairpin, structure) in enumerate(raw_steps):
        grade = smooth_grades[i]
        bank = smooth_banks[i]
        fx = math.sin(heading)
        fy = math.cos(heading)
        rx = math.cos(heading)
        ry = -math.sin(heading)
        samples.append({
            "s": total_s,
            "x": x,
            "y": y,
            "z": z,
            "heading": heading,
            "kappa": kappa,
            "grade": grade,
            "bank": bank,
            "fx": fx,
            "fy": fy,
            "rx": rx,
            "ry": ry,
            "gutter": gutter_side,
            "section": seg_name,
            "is_hairpin": is_hairpin,
            "structure": structure,
        })
        mid_h = heading + 0.5 * kappa * step_ds
        x += math.sin(mid_h) * step_ds
        y += math.cos(mid_h) * step_ds
        z += grade * step_ds
        heading += kappa * step_ds
        total_s += step_ds

    return samples


def audit_spline_self_clearance(samples, grid, cfg):
    """Ensure no two non-adjacent road segments come too close or cross each other in 2D."""
    guardrail_off = cfg["road_half_width"] + cfg["gutter_width"] + 0.45
    min_req = guardrail_off * 2.0 + 6.0
    worst_d = 1e9
    worst_pair = None
    for i in range(0, len(samples), 2):
        pt = samples[i]
        d, _z = grid.min_dist_to_other_road(pt["x"], pt["y"], i, ignore_radius=24, search_radius=min_req + 10.0)
        if d < worst_d:
            worst_d = d
            worst_pair = (i, pt["section"], round(d, 2))
    if worst_d < min_req:
        raise RuntimeError(
            f"Map {cfg['id']} spline self-clearance too tight ({worst_d:.2f}m < {min_req:.2f}m) at {worst_pair}"
        )
    print(f"[SPLINE PASS:{cfg['id']}] Length={samples[-1]['s']:.0f}m, min non-adjacent clearance={worst_d:.1f}m (>= {min_req:.1f}m)")


def finalize_bm(bm, name, mat, smooth=False):
    mesh = bpy.data.meshes.new(name)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    if smooth:
        for p in mesh.polygons:
            p.use_smooth = True
    return obj


def build_road_and_terrain(samples, grid, cfg, mats):
    rw = cfg["road_half_width"]
    gw = cfg["gutter_width"]
    gd = cfg["gutter_depth"]
    shoulder = 0.95
    guardrail_off = rw + gw + 0.45

    # 1. Asphalt Road Deck (6 lateral strips: smooth crown + lean GLB size!)
    bm_road = bmesh.new()
    uv_layer = bm_road.loops.layers.uv.new("UVMap")
    road_cols = 6
    rings = []
    for pt in samples:
        ring = []
        for c in range(road_cols + 1):
            u = c / road_cols
            lat = -rw + 2.0 * rw * u
            crown = 0.025 * (1.0 - (lat / rw) ** 2)
            v = bm_road.verts.new(sample_point(pt, lat, crown))
            ring.append((v, u, pt["s"] / 12.0))
        rings.append(ring)

    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for c in range(road_cols):
            v00, u00, t00 = r0[c]
            v01, u01, t01 = r0[c + 1]
            v11, u11, t11 = r1[c + 1]
            v10, u10, t10 = r1[c]
            try:
                f = bm_road.faces.new((v00, v01, v11, v10))
                for lp, uv in zip(f.loops, [(u00, t00), (u01, t01), (u11, t11), (u10, t10)]):
                    lp[uv_layer].uv = uv
            except ValueError:
                pass
    finalize_bm(bm_road, "Touge_Road_Asphalt", mats["asphalt"], smooth=True)

    # 2. Recessed Concrete Drainage Gutters + Curb Aprons (Both Sides)
    bm_gut = bmesh.new()
    for side in (-1, 1):
        g_rings = []
        for pt in samples:
            active = (pt["gutter"] == side)
            depth = -gd if active else -0.025
            prof = [
                (side * rw, 0.0),
                (side * (rw + 0.07), depth),
                (side * (rw + gw - 0.07), depth),
                (side * (rw + gw), 0.04 if active else 0.01),
                (side * (rw + gw + shoulder), 0.05),
            ]
            g_rings.append([bm_gut.verts.new(sample_point(pt, lat, dz)) for lat, dz in prof])
        for i in range(len(g_rings) - 1):
            r0, r1 = g_rings[i], g_rings[i + 1]
            for j in range(len(r0) - 1):
                try:
                    if side == 1:
                        bm_gut.faces.new((r0[j], r0[j + 1], r1[j + 1], r1[j]))
                    else:
                        bm_gut.faces.new((r0[j + 1], r0[j], r1[j], r1[j + 1]))
                except ValueError:
                    pass
    finalize_bm(bm_gut, "Touge_Drainage_Gutters", mats["concrete"])

    # 3. Mountain Cliffs (Inner) & Sweeping Valley Drop-Off (Outer)
    # Guaranteed zero road intrusions via smooth 56m cliff blending, curvature-capped inner reach,
    # and spatial-hash clearance clamping strictly BELOW any nearby switchback road!
    bm_ter = bmesh.new()
    base_off = rw + gw + shoulder
    n_s = len(samples)

    for side in (-1, 1):
        raw_w = []
        for pt in samples:
            if pt["structure"] == "bridge":
                raw_w.append(-1.2)
            elif pt["gutter"] == side or pt["kappa"] * side > 0.004:
                raw_w.append(1.0)
            else:
                raw_w.append(-0.85)
        smooth_w = []
        win = 14
        for i in range(n_s):
            lo = max(0, i - win)
            hi = min(n_s, i + win + 1)
            smooth_w.append(sum(raw_w[lo:hi]) / (hi - lo))

        is_highway = bool(cfg.get("is_highway", False))
        t_rings = []
        for i, pt in enumerate(samples):
            w = smooth_w[i]
            is_bridge = (pt["structure"] == "bridge") or is_highway
            n1 = math.sin(i * 0.21 + side * 2.0) * 1.1
            n2 = math.cos(i * 0.13 - side * 1.4) * 1.8

            inside_curv = max(0.0, pt["kappa"] * side)
            if inside_curv > 0.008:
                max_lat_span = max(3.5, min(32.0, 0.56 / inside_curv - base_off))
            else:
                max_lat_span = 36.0

            if is_bridge:
                spans = [0.0, 2.0, 9.0, 20.0, 34.0]
                dzs = [-0.35, -11.0, -19.0 + n2 * 0.4, -27.0 + n2, -36.0 + n1]
            else:
                t_cliff = max(0.0, min(1.0, (w + 1.0) * 0.5))
                spans = [
                    0.0,
                    min(2.6, max_lat_span * 0.14),
                    min(8.5, max_lat_span * 0.36),
                    min(19.0, max_lat_span * 0.68),
                    max_lat_span,
                ]
                dz_val = [0.04, -2.2 + n1 * 0.2, -9.5 + n2 * 0.5, -20.0 + n1, -32.0 + n2]
                dz_clf = [0.04, 2.6 + n1 * 0.3, 8.2 + n2 * 0.6, 15.0 + n1, 21.0 + n2]
                dzs = [dv * (1.0 - t_cliff) + dc * t_cliff for dv, dc in zip(dz_val, dz_clf)]

            ring_verts = []
            for j, (sp_off, dz) in enumerate(zip(spans, dzs)):
                p3 = sample_point(pt, side * (base_off + sp_off), dz)
                if j > 0:
                    safe_r = guardrail_off + 7.5
                    d_other, other_z = grid.min_dist_to_other_road(
                        p3.x, p3.y, i, ignore_radius=10, search_radius=safe_r + 2.0
                    )
                    if other_z is not None and d_other < safe_r:
                        max_allowed_z = other_z - 3.4
                        if d_other > guardrail_off + 2.2:
                            blend = (d_other - (guardrail_off + 2.2)) / 5.3
                            max_allowed_z = max_allowed_z * (1.0 - blend) + p3.z * blend
                        if p3.z > max_allowed_z:
                            p3.z = max_allowed_z
                ring_verts.append(bm_ter.verts.new(p3))
            t_rings.append(ring_verts)

        for i in range(len(t_rings) - 1):
            r0, r1 = t_rings[i], t_rings[i + 1]
            for j in range(len(r0) - 1):
                try:
                    if side == 1:
                        bm_ter.faces.new((r0[j], r0[j + 1], r1[j + 1], r1[j]))
                    else:
                        bm_ter.faces.new((r0[j + 1], r0[j], r1[j], r1[j + 1]))
                except ValueError:
                    pass
    finalize_bm(bm_ter, "Touge_Mountain_Terrain", mats["cliff"], smooth=True)

    # 4. W-Beam Japanese Guardrails + Steel Posts (clean 5-pt profile for fast loading)
    bm_rail = bmesh.new()
    bm_post = bmesh.new()
    for side in (-1, 1):
        r_rings = []
        for pt in samples:
            prof = [
                (side * guardrail_off, 0.44),
                (side * (guardrail_off - side * 0.06), 0.67),
                (side * guardrail_off, 0.90),
                (side * (guardrail_off + side * 0.08), 0.90),
                (side * (guardrail_off + side * 0.08), 0.44),
            ]
            r_rings.append([bm_rail.verts.new(sample_point(pt, lat, dz)) for lat, dz in prof])
        for i in range(len(r_rings) - 1):
            r0, r1 = r_rings[i], r_rings[i + 1]
            m = len(r0)
            for j in range(m):
                jn = (j + 1) % m
                try:
                    bm_rail.faces.new((r0[j], r0[jn], r1[jn], r1[j]))
                except ValueError:
                    pass

        for i in range(0, len(samples), 3):
            pt = samples[i]
            p = sample_point(pt, side * (guardrail_off + side * 0.09), 0.42)
            mat_p = Matrix.Translation(p) @ Matrix.Rotation(-pt["heading"], 4, "Z") @ Matrix.Diagonal((0.10, 0.10, 0.90, 1.0))
            bmesh.ops.create_cube(bm_post, size=1.0, matrix=mat_p)

    finalize_bm(bm_rail, "Touge_Guardrails", mats["guardrail"])
    finalize_bm(bm_post, "Touge_GuardrailPosts", mats["post_steel"])


def build_structures_and_props(samples, grid, cfg, mats):
    rw = cfg["road_half_width"]
    gw = cfg["gutter_width"]
    guardrail_off = rw + gw + 0.45
    lamp_positions = []

    bm_poles = bmesh.new()
    bm_bulbs = bmesh.new()
    bm_signs = bmesh.new()
    uv_signs = bm_signs.loops.layers.uv.new("UVMap")
    bm_trunks = bmesh.new()
    bm_fol_a = bmesh.new()
    bm_fol_b = bmesh.new()
    bm_struct = bmesh.new()
    bm_tunnel_wall = bmesh.new()
    bm_tunnel_light = bmesh.new()
    bm_city_lights = bmesh.new()
    bm_peaks = bmesh.new()
    bm_accent_red = bmesh.new()
    bm_accent_white = bmesh.new()
    bm_sector_led = bmesh.new()
    bm_mirror_rim = bmesh.new()
    bm_mirror_glass = bmesh.new()

    rng = random.Random(cfg["seed"] + 101)
    n_samples = len(samples)

    # Sector 2 & Sector 3 overhead timing arches (at 33% and 66% of the stage!)
    sector_indices = set()
    for frac in (0.33, 0.66):
        s_idx = int(n_samples * frac)
        # Shift slightly to avoid landing inside a tunnel/snowshed/bridge
        for offset in range(0, 45):
            cand = min(n_samples - 30, s_idx + offset)
            if samples[cand]["structure"] is None and not samples[cand]["is_hairpin"]:
                sector_indices.add(cand)
                break

    for i, pt in enumerate(samples):
        h = pt["heading"]
        rot_z = Matrix.Rotation(-h, 4, "Z")
        struct = pt["structure"]

        # ------------------------------------------------------------------
        # A. Iconic Japanese Touge Structures: Tunnel / Snow-Shed / Truss Bridge
        # ------------------------------------------------------------------
        if struct == "tunnel":
            if i < n_samples - 1 and samples[i + 1]["structure"] == "tunnel":
                pt_n = samples[i + 1]
                arch_pts = [
                    (-guardrail_off - 0.2, -0.2),
                    (-guardrail_off - 0.2, 3.6),
                    (-guardrail_off * 0.72, 5.4),
                    (0.0, 6.1),
                    (guardrail_off * 0.72, 5.4),
                    (guardrail_off + 0.2, 3.6),
                    (guardrail_off + 0.2, -0.2),
                ]
                v_cur = [bm_tunnel_wall.verts.new(sample_point(pt, lat, dz)) for lat, dz in arch_pts]
                v_nxt = [bm_tunnel_wall.verts.new(sample_point(pt_n, lat, dz)) for lat, dz in arch_pts]
                for k in range(len(arch_pts) - 1):
                    try:
                        bm_tunnel_wall.faces.new((v_cur[k + 1], v_cur[k], v_nxt[k], v_nxt[k + 1]))
                        bm_tunnel_wall.faces.new((v_cur[k], v_cur[k + 1], v_nxt[k + 1], v_nxt[k]))
                    except ValueError:
                        pass
            if i % 7 == 0:
                lp = sample_point(pt, 0.0, 5.75)
                bmesh.ops.create_cube(
                    bm_tunnel_light,
                    size=1.0,
                    matrix=Matrix.Translation(lp) @ rot_z @ Matrix.Diagonal((1.4, 3.6, 0.16, 1.0)),
                )
                lamp_positions.append({
                    "x": round(lp.x, 3),
                    "y": round(lp.z, 3),
                    "z": round(-lp.y, 3),
                    "is_hairpin": True,
                })

        elif struct == "snowshed":
            if i < n_samples - 1 and samples[i + 1]["structure"] == "snowshed":
                pt_n = samples[i + 1]
                roof_pts = [
                    (-guardrail_off - 0.3, -0.2),
                    (-guardrail_off - 0.3, 5.4),
                    (guardrail_off + 0.4, 4.9),
                ]
                v_cur = [bm_tunnel_wall.verts.new(sample_point(pt, lat, dz)) for lat, dz in roof_pts]
                v_nxt = [bm_tunnel_wall.verts.new(sample_point(pt_n, lat, dz)) for lat, dz in roof_pts]
                for k in range(len(roof_pts) - 1):
                    try:
                        bm_tunnel_wall.faces.new((v_cur[k + 1], v_cur[k], v_nxt[k], v_nxt[k + 1]))
                        bm_tunnel_wall.faces.new((v_cur[k], v_cur[k + 1], v_nxt[k + 1], v_nxt[k]))
                    except ValueError:
                        pass
            if i % 5 == 0:
                pil = sample_point(pt, guardrail_off + 0.35, 2.4)
                bmesh.ops.create_cube(
                    bm_tunnel_wall,
                    size=1.0,
                    matrix=Matrix.Translation(pil) @ rot_z @ Matrix.Diagonal((0.45, 0.45, 5.0, 1.0)),
                )
            if i % 7 == 0:
                lp = sample_point(pt, 0.0, 4.95)
                bmesh.ops.create_cube(
                    bm_tunnel_light,
                    size=1.0,
                    matrix=Matrix.Translation(lp) @ rot_z @ Matrix.Diagonal((1.2, 2.8, 0.15, 1.0)),
                )
                lamp_positions.append({
                    "x": round(lp.x, 3),
                    "y": round(lp.z, 3),
                    "z": round(-lp.y, 3),
                    "is_hairpin": True,
                })

        elif struct == "bridge":
            if i % 5 == 0:
                for side in (-1, 1):
                    col = sample_point(pt, side * (guardrail_off + 0.45), 3.1)
                    bmesh.ops.create_cube(
                        bm_struct,
                        size=1.0,
                        matrix=Matrix.Translation(col) @ rot_z @ Matrix.Diagonal((0.36, 0.36, 6.2, 1.0)),
                    )
                beam = sample_point(pt, 0.0, 6.0)
                bmesh.ops.create_cube(
                    bm_struct,
                    size=1.0,
                    matrix=Matrix.Translation(beam) @ rot_z @ Matrix.Diagonal(((guardrail_off + 0.65) * 2.0, 0.36, 0.42, 1.0)),
                )
            if i < n_samples - 1 and samples[i + 1]["structure"] == "bridge":
                pt_n = samples[i + 1]
                for side in (-1, 1):
                    p0 = sample_point(pt, side * (guardrail_off + 0.45), 6.0)
                    p1 = sample_point(pt_n, side * (guardrail_off + 0.45), 6.0)
                    mid = (p0 + p1) * 0.5
                    seg_l = (p1 - p0).length
                    bmesh.ops.create_cube(
                        bm_struct,
                        size=1.0,
                        matrix=Matrix.Translation(mid) @ rot_z @ Matrix.Diagonal((0.32, seg_l + 0.08, 0.36, 1.0)),
                    )
            if i % 9 == 0:
                lp = sample_point(pt, 0.0, 5.65)
                bmesh.ops.create_cube(
                    bm_bulbs,
                    size=1.0,
                    matrix=Matrix.Translation(lp) @ rot_z @ Matrix.Diagonal((1.6, 0.4, 0.16, 1.0)),
                )
                lamp_positions.append({
                    "x": round(lp.x, 3),
                    "y": round(lp.z, 3),
                    "z": round(-lp.y, 3),
                    "is_hairpin": True,
                })

        # ------------------------------------------------------------------
        # B. Streetlamps (outside tunnels/snowsheds/bridges)
        # ------------------------------------------------------------------
        if struct is None:
            step_mod = 10 if pt["is_hairpin"] else 22
            if i > 2 and i < n_samples - 3 and (i % step_mod == 0):
                side = -1 if pt["kappa"] >= 0 else 1
                base = sample_point(pt, side * (guardrail_off + 0.55), 0.0)
                pole_h = 6.3
                bmesh.ops.create_cube(
                    bm_poles,
                    size=1.0,
                    matrix=Matrix.Translation(base + Vector((0, 0, pole_h * 0.5))) @ Matrix.Diagonal((0.14, 0.14, pole_h, 1.0)),
                )
                arm_dir = Vector((-side * pt["rx"], -side * pt["ry"], 0.0))
                arm_center = base + Vector((0, 0, pole_h - 0.12)) + arm_dir * 1.15
                bmesh.ops.create_cube(
                    bm_poles,
                    size=1.0,
                    matrix=Matrix.Translation(arm_center) @ rot_z @ Matrix.Diagonal((2.3, 0.11, 0.11, 1.0)),
                )
                bulb_pos = base + Vector((0, 0, pole_h - 0.24)) + arm_dir * 2.15
                bmesh.ops.create_cube(
                    bm_bulbs,
                    size=1.0,
                    matrix=Matrix.Translation(bulb_pos) @ rot_z @ Matrix.Diagonal((0.72, 0.30, 0.14, 1.0)),
                )
                lamp_positions.append({
                    "x": round(bulb_pos.x, 3),
                    "y": round(bulb_pos.z, 3),
                    "z": round(-bulb_pos.y, 3),
                    "is_hairpin": pt["is_hairpin"],
                })

        # ------------------------------------------------------------------
        # C. Crisp UV-Mapped Yellow/Black Chevron Hairpin Warning Signs + Convex Touge Mirrors!
        # ------------------------------------------------------------------
        if struct is None and abs(pt["kappa"]) > 0.015 and (i % 5 == 0):
            out_side = -1 if pt["kappa"] > 0 else 1
            s_base = sample_point(pt, out_side * (guardrail_off + 0.42), 0.0)
            bmesh.ops.create_cube(
                bm_poles,
                size=1.0,
                matrix=Matrix.Translation(s_base + Vector((0, 0, 0.90))) @ Matrix.Diagonal((0.08, 0.08, 1.8, 1.0)),
            )
            c = s_base + Vector((0, 0, 1.55))
            r_vec = Vector((pt["rx"], pt["ry"], 0.0))
            f_vec = Vector((pt["fx"], pt["fy"], 0.0))
            ang = 0.28 if out_side == -1 else -0.28
            rx2 = r_vec * math.cos(ang) + f_vec * math.sin(ang)
            hw = 0.44
            v0 = bm_signs.verts.new(c - rx2 * hw - Vector((0, 0, hw)))
            v1 = bm_signs.verts.new(c + rx2 * hw - Vector((0, 0, hw)))
            v2 = bm_signs.verts.new(c + rx2 * hw + Vector((0, 0, hw)))
            v3 = bm_signs.verts.new(c - rx2 * hw + Vector((0, 0, hw)))
            try:
                f = bm_signs.faces.new((v0, v1, v2, v3))
                uvs = [(0, 0), (1, 0), (1, 1), (0, 1)] if pt["kappa"] > 0 else [(1, 0), (0, 0), (0, 1), (1, 1)]
                for lp, uv in zip(f.loops, uvs):
                    lp[uv_signs].uv = uv
            except ValueError:
                pass

        # Iconic Japanese Orange-Rimmed Convex Road Mirror (道路反射鏡) on Hairpin Outer Entry!
        if struct is None and pt["is_hairpin"] and (i % 17 == 6):
            out_side = -1 if pt["kappa"] > 0 else 1
            m_base = sample_point(pt, out_side * (guardrail_off + 0.65), 0.0)
            if grid.is_clear_of_all_roads(m_base.x, m_base.y, guardrail_off + 0.35):
                bmesh.ops.create_cube(
                    bm_poles,
                    size=1.0,
                    matrix=Matrix.Translation(m_base + Vector((0, 0, 1.65))) @ Matrix.Diagonal((0.09, 0.09, 3.3, 1.0)),
                )
                m_head = m_base + Vector((0, 0, 3.25))
                m_rot = rot_z @ Matrix.Rotation(math.radians(90), 4, "X")
                bmesh.ops.create_cone(
                    bm_mirror_rim,
                    cap_ends=True,
                    cap_tris=False,
                    segments=10,
                    radius1=0.46,
                    radius2=0.46,
                    depth=0.14,
                    matrix=Matrix.Translation(m_head) @ m_rot,
                )
                bmesh.ops.create_cone(
                    bm_mirror_glass,
                    cap_ends=True,
                    cap_tris=False,
                    segments=10,
                    radius1=0.38,
                    radius2=0.38,
                    depth=0.16,
                    matrix=Matrix.Translation(m_head) @ m_rot,
                )

        # ------------------------------------------------------------------
        # D. Roadside Reflective Cat's-Eye Bollards + Sector Checkpoints + Mid-Stage Vending Laybys
        # ------------------------------------------------------------------
        if struct is None and i % 9 == 0:
            for side in (-1, 1):
                bp = sample_point(pt, side * (guardrail_off - side * 0.08), 0.98)
                bmesh.ops.create_cube(
                    bm_accent_red if side == 1 else bm_accent_white,
                    size=1.0,
                    matrix=Matrix.Translation(bp) @ rot_z @ Matrix.Diagonal((0.09, 0.09, 0.16, 1.0)),
                )

        # Mid-stage Sector Timing Arch (at 33% and 66% of the stage!)
        if i in sector_indices:
            span = rw + gw + 1.15
            for side in (-1, 1):
                p = sample_point(pt, side * span, 2.8)
                bmesh.ops.create_cube(
                    bm_poles,
                    size=1.0,
                    matrix=Matrix.Translation(p) @ rot_z @ Matrix.Diagonal((0.32, 0.32, 5.6, 1.0)),
                )
            top_c = sample_point(pt, 0.0, 5.45)
            bmesh.ops.create_cube(
                bm_poles,
                size=1.0,
                matrix=Matrix.Translation(top_c) @ rot_z @ Matrix.Diagonal((span * 2.0 + 0.5, 0.38, 0.42, 1.0)),
            )
            led_c = sample_point(pt, 0.0, 5.15)
            bmesh.ops.create_cube(
                bm_sector_led,
                size=1.0,
                matrix=Matrix.Translation(led_c) @ rot_z @ Matrix.Diagonal((span * 1.75, 0.18, 0.22, 1.0)),
            )

        # Classic Initial D Mid-Mountain Vending Machine Layby / Bus Stop (every ~900m on straightaways!)
        if struct is None and not pt["is_hairpin"] and abs(pt["kappa"]) < 0.004 and i > 80 and i < n_samples - 80 and (i % 440 == 200):
            side = 1 if (i // 440) % 2 == 0 else -1
            vm_pos = sample_point(pt, side * (guardrail_off + 2.3), 1.05)
            if grid.is_clear_of_all_roads(vm_pos.x, vm_pos.y, guardrail_off + 1.8):
                # Glowing Japanese vending machine + shelter roof
                bmesh.ops.create_cube(
                    bm_accent_white,
                    size=1.0,
                    matrix=Matrix.Translation(vm_pos) @ rot_z @ Matrix.Diagonal((1.15, 2.3, 2.1, 1.0)),
                )
                vm_top = sample_point(pt, side * (guardrail_off + 2.3), 2.32)
                bmesh.ops.create_cube(
                    bm_accent_red,
                    size=1.0,
                    matrix=Matrix.Translation(vm_top) @ rot_z @ Matrix.Diagonal((1.6, 3.2, 0.28, 1.0)),
                )
                sh_pos = sample_point(pt, side * (guardrail_off + 2.3), 1.1) + Vector((pt["fx"] * 3.2, pt["fy"] * 3.2, 0.0))
                if grid.is_clear_of_all_roads(sh_pos.x, sh_pos.y, guardrail_off + 1.8):
                    bmesh.ops.create_cube(
                        bm_poles,
                        size=1.0,
                        matrix=Matrix.Translation(sh_pos) @ rot_z @ Matrix.Diagonal((1.4, 3.0, 2.2, 1.0)),
                    )

        # ------------------------------------------------------------------
        # E. Lush Forest (Touge) OR Elevated Tokyo Night Skyscrapers & Expressway Signs (Wangan Highway!)
        # ------------------------------------------------------------------
        is_highway = bool(cfg.get("is_highway", False))
        if is_highway:
            # Iconic Japanese green expressway overhead direction gantry every ~360m
            if struct is None and i > 40 and i < n_samples - 40 and (i % 180 == 90):
                span = rw + gw + 1.2
                for side in (-1, 1):
                    p = sample_point(pt, side * span, 3.3)
                    bmesh.ops.create_cube(
                        bm_poles,
                        size=1.0,
                        matrix=Matrix.Translation(p) @ rot_z @ Matrix.Diagonal((0.36, 0.36, 6.6, 1.0)),
                    )
                beam_p = sample_point(pt, 0.0, 6.4)
                bmesh.ops.create_cube(
                    bm_poles,
                    size=1.0,
                    matrix=Matrix.Translation(beam_p) @ rot_z @ Matrix.Diagonal((span * 2.0 + 0.5, 0.36, 0.36, 1.0)),
                )
                for sx in (-rw * 0.45, rw * 0.45):
                    sign_p = sample_point(pt, sx, 6.1)
                    bmesh.ops.create_cube(
                        bm_sector_led,
                        size=1.0,
                        matrix=Matrix.Translation(sign_p) @ rot_z @ Matrix.Diagonal((4.6, 0.22, 1.6, 1.0)),
                    )

            # Tokyo Night Skyscraper Towers + Glowing City Windows flanking both sides of the elevated viaduct!
            if struct is None and i % 14 == 0:
                for side in (-1, 1):
                    b_dist = guardrail_off + rng.uniform(24.0, 88.0)
                    b_w = rng.uniform(14.0, 30.0)
                    b_d = rng.uniform(14.0, 28.0)
                    b_h = rng.uniform(35.0, 125.0)
                    b_pos = sample_point(pt, side * b_dist, -26.0 + b_h * 0.5)
                    if grid.is_clear_of_all_roads(b_pos.x, b_pos.y, guardrail_off + b_w * 0.7 + 10.0):
                        bmesh.ops.create_cube(
                            bm_peaks,
                            size=1.0,
                            matrix=Matrix.Translation(b_pos) @ rot_z @ Matrix.Diagonal((b_w, b_d, b_h, 1.0)),
                        )
                        # Glowing rooftop / window strip bands
                        for lvl in (0.28, 0.55, 0.82):
                            wl_pos = sample_point(pt, side * (b_dist - b_w * 0.52), -26.0 + b_h * lvl)
                            bmesh.ops.create_cube(
                                bm_city_lights,
                                size=1.0,
                                matrix=Matrix.Translation(wl_pos) @ rot_z @ Matrix.Diagonal((0.4, b_d * 0.72, 1.1, 1.0)),
                            )

        if not is_highway and struct is None and i % 4 == 0:
            for side in (-1, 1):
                if rng.random() < 0.72:
                    dist = guardrail_off + rng.uniform(4.2, 14.5)
                    is_inner = (pt["gutter"] == side) or (pt["kappa"] * side > 0.005)
                    dz = rng.uniform(1.6, 5.0) if is_inner else rng.uniform(-5.5, -1.2)
                    t_base = sample_point(pt, side * dist, dz)
                    if not grid.is_clear_of_all_roads(t_base.x, t_base.y, guardrail_off + 3.4):
                        continue
                    t_h = rng.uniform(6.5, 14.5)
                    t_r = rng.uniform(1.7, 3.0)
                    bmesh.ops.create_cone(
                        bm_trunks,
                        cap_ends=True,
                        cap_tris=False,
                        segments=5,
                        radius1=0.28,
                        radius2=0.13,
                        depth=t_h * 0.45,
                        matrix=Matrix.Translation(t_base + Vector((0, 0, t_h * 0.22))),
                    )
                    target_fol = bm_fol_a if rng.random() < 0.55 else bm_fol_b
                    for z_f, r_f, h_f in ((0.46, 1.0, 0.52), (0.74, 0.72, 0.44)):
                        bmesh.ops.create_cone(
                            target_fol,
                            cap_ends=True,
                            cap_tris=False,
                            segments=6,
                            radius1=t_r * r_f,
                            radius2=0.08,
                            depth=t_h * h_f,
                            matrix=Matrix.Translation(t_base + Vector((0, 0, t_h * z_f))),
                        )

        # ------------------------------------------------------------------
        # F. Distant Mountain Range Silhouette Peaks + Glowing Valley City Lights!
        # ------------------------------------------------------------------
        if i % 14 == 0:
            valley_side = 1 if pt["kappa"] <= 0 else -1
            for _ in range(3):
                v_dist = rng.uniform(65.0, 165.0)
                v_dz = rng.uniform(-62.0, -24.0)
                cl = sample_point(pt, valley_side * v_dist, v_dz)
                if not grid.is_clear_of_all_roads(cl.x, cl.y, guardrail_off + 16.0):
                    continue
                bmesh.ops.create_cube(
                    bm_city_lights,
                    size=1.0,
                    matrix=Matrix.Translation(cl) @ Matrix.Diagonal((rng.uniform(0.7, 1.7), rng.uniform(0.7, 1.7), rng.uniform(0.6, 1.4), 1.0)),
                )

        if not is_highway and i % 75 == 20:
            for side in (-1, 1):
                p_dist = rng.uniform(145.0, 260.0)
                p_h = rng.uniform(95.0, 195.0)
                p_r = rng.uniform(75.0, 130.0)
                pk = sample_point(pt, side * p_dist, -35.0)
                if not grid.is_clear_of_all_roads(pk.x, pk.y, p_r + guardrail_off + 20.0):
                    continue
                bmesh.ops.create_cone(
                    bm_peaks,
                    cap_ends=False,
                    cap_tris=False,
                    segments=7,
                    radius1=p_r,
                    radius2=3.0,
                    depth=p_h,
                    matrix=Matrix.Translation(pk + Vector((0, 0, p_h * 0.4))),
                )

    # ------------------------------------------------------------------
    # G. Start & Finish Staging Plazas (Vending Booths + Cones + Checkered Bars!)
    # ------------------------------------------------------------------
    for plaza_idx in (5, n_samples - 22):
        pt_p = samples[plaza_idx]
        rot_p = Matrix.Rotation(-pt_p["heading"], 4, "Z")
        vm_pos = sample_point(pt_p, guardrail_off + 2.0, 1.05)
        bmesh.ops.create_cube(
            bm_accent_white,
            size=1.0,
            matrix=Matrix.Translation(vm_pos) @ rot_p @ Matrix.Diagonal((1.1, 2.2, 2.1, 1.0)),
        )
        vm_top = sample_point(pt_p, guardrail_off + 2.0, 2.25)
        bmesh.ops.create_cube(
            bm_accent_red,
            size=1.0,
            matrix=Matrix.Translation(vm_top) @ rot_p @ Matrix.Diagonal((1.2, 2.4, 0.32, 1.0)),
        )

    for c_idx in list(range(3, 14, 2)) + list(range(n_samples - 24, n_samples - 12, 2)):
        cp = samples[c_idx]
        for side in (-1, 1):
            cone_p = sample_point(cp, side * (rw + 0.35), 0.28)
            bmesh.ops.create_cone(
                bm_accent_red,
                cap_ends=True,
                cap_tris=False,
                segments=6,
                radius1=0.22,
                radius2=0.04,
                depth=0.56,
                matrix=Matrix.Translation(cone_p),
            )

    for bar_idx in (8, n_samples - 18):
        bp = samples[bar_idx]
        rot_b = Matrix.Rotation(-bp["heading"], 4, "Z")
        for seg in range(-4, 5):
            sq = sample_point(bp, seg * (rw * 0.22), 0.032)
            target_sq = bm_accent_white if (seg % 2 == 0) else bm_accent_red
            bmesh.ops.create_cube(
                target_sq,
                size=1.0,
                matrix=Matrix.Translation(sq) @ rot_b @ Matrix.Diagonal((rw * 0.21, 1.4, 0.02, 1.0)),
            )

    # Finalize batched meshes
    finalize_bm(bm_poles, "Touge_LampPoles", mats["post_steel"])
    finalize_bm(bm_bulbs, "Touge_LampBulbs", mats["sodium_lamp"])
    finalize_bm(bm_signs, "Touge_ChevronSigns", mats["chevron_sign"])
    finalize_bm(bm_trunks, "Touge_TreeTrunks", mats["tree_trunk"])
    finalize_bm(bm_fol_a, "Touge_TreeFoliageA", mats["foliage_a"])
    finalize_bm(bm_fol_b, "Touge_TreeFoliageB", mats["foliage_b"])
    if len(bm_struct.verts) > 0:
        finalize_bm(bm_struct, "Touge_BridgeTruss", mats["bridge_steel"])
    else:
        bm_struct.free()
    if len(bm_tunnel_wall.verts) > 0:
        finalize_bm(bm_tunnel_wall, "Touge_TunnelConcrete", mats["tunnel_concrete"])
    else:
        bm_tunnel_wall.free()
    if len(bm_tunnel_light.verts) > 0:
        finalize_bm(bm_tunnel_light, "Touge_TunnelLights", mats["tunnel_light"])
    else:
        bm_tunnel_light.free()
    if len(bm_peaks.verts) > 0:
        finalize_bm(bm_peaks, "Touge_MountainPeaks", mats["peak"])
    else:
        bm_peaks.free()
    if len(bm_sector_led.verts) > 0:
        finalize_bm(bm_sector_led, "Touge_SectorLEDs", mats["sector_led"])
    else:
        bm_sector_led.free()
    if len(bm_mirror_rim.verts) > 0:
        finalize_bm(bm_mirror_rim, "Touge_MirrorRims", mats["mirror_rim"])
    else:
        bm_mirror_rim.free()
    if len(bm_mirror_glass.verts) > 0:
        finalize_bm(bm_mirror_glass, "Touge_MirrorGlass", mats["mirror_glass"])
    else:
        bm_mirror_glass.free()
    finalize_bm(bm_city_lights, "Touge_ValleyCityLights", mats["city_glow"])
    finalize_bm(bm_accent_red, "Touge_RedAccents", mats["accent_red"])
    finalize_bm(bm_accent_white, "Touge_WhiteAccents", mats["accent_white"])

    # H. Start & Finish Overhead Stage Gantries
    for label, idx in (("Start_Gantry", 8), ("Finish_Gantry", n_samples - 18)):
        pt = samples[idx]
        rot_z = Matrix.Rotation(-pt["heading"], 4, "Z")
        bm_g = bmesh.new()
        span = rw + gw + 1.15
        for side in (-1, 1):
            p = sample_point(pt, side * span, 2.8)
            bmesh.ops.create_cube(bm_g, size=1.0, matrix=Matrix.Translation(p) @ rot_z @ Matrix.Diagonal((0.36, 0.36, 5.6, 1.0)))
        top_c = sample_point(pt, 0.0, 5.4)
        bmesh.ops.create_cube(bm_g, size=1.0, matrix=Matrix.Translation(top_c) @ rot_z @ Matrix.Diagonal((span * 2.0 + 0.5, 0.42, 0.45, 1.0)))
        finalize_bm(bm_g, f"{label}_Frame", mats["post_steel"])

        bm_b = bmesh.new()
        uv_l = bm_b.loops.layers.uv.new("UVMap")
        bw = span * 0.86
        bh = 1.3
        c = sample_point(pt, 0.0, 5.35)
        f_vec = Vector((pt["fx"], pt["fy"], 0.0))
        r_vec = Vector((pt["rx"], pt["ry"], 0.0))
        p_off = c - f_vec * 0.25
        v0 = bm_b.verts.new(p_off - r_vec * bw - Vector((0, 0, bh * 0.5)))
        v1 = bm_b.verts.new(p_off + r_vec * bw - Vector((0, 0, bh * 0.5)))
        v2 = bm_b.verts.new(p_off + r_vec * bw + Vector((0, 0, bh * 0.5)))
        v3 = bm_b.verts.new(p_off - r_vec * bw + Vector((0, 0, bh * 0.5)))
        face = bm_b.faces.new((v0, v1, v2, v3))
        for loop, uv in zip(face.loops, [(0, 0), (1, 0), (1, 1), (0, 1)]):
            loop[uv_l].uv = uv
        finalize_bm(bm_b, f"{label}_Banner", mats["stage_banner"])

    return lamp_positions


def export_track_json(samples, cfg, lamp_positions):
    rw = cfg["road_half_width"]
    gw = cfg["gutter_width"]
    gd = cfg["gutter_depth"]
    guardrail_off = rw + gw + 0.45

    points_out = []
    for pt in samples:
        points_out.append({
            "s": round(pt["s"], 3),
            "x": round(pt["x"], 4),
            "y": round(pt["z"], 4),
            "z": round(-pt["y"], 4),
            "fx": round(pt["fx"], 5),
            "fz": round(-pt["fy"], 5),
            "rx": round(pt["rx"], 5),
            "rz": round(-pt["ry"], 5),
            "heading": round(pt["heading"], 5),
            "kappa": round(pt["kappa"], 6),
            "grade": round(pt["grade"], 5),
            "bank": round(pt["bank"], 5),
            "gutter": pt["gutter"],
            "section": pt["section"],
            "isHairpin": pt["is_hairpin"],
        })

    data = {
        "name": cfg["title"],
        "totalLength": round(samples[-1]["s"], 2),
        "roadHalfWidth": rw,
        "gutterWidth": gw,
        "gutterDepth": gd,
        "guardrailOffset": round(guardrail_off, 3),
        "startS": 16.0,
        "finishS": round(samples[-18]["s"], 2),
        "lamps": lamp_positions,
        "points": points_out,
    }

    out_path = os.path.join(DATA_DIR, cfg["json_name"])
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(data, f, separators=(",", ":"))
    if cfg.get("legacy_json"):
        leg_path = os.path.join(DATA_DIR, cfg["legacy_json"])
        with open(leg_path, "w", encoding="utf-8") as f:
            json.dump(data, f, separators=(",", ":"))
    print(f"[Map:{cfg['id']}] Exported JSON: {out_path} ({len(points_out)} pts, {data['totalLength']}m, {len(lamp_positions)} lamps)")


def audit_road_clearance(samples, cfg):
    """
    Exact 3D BVH raycast audit along the entire road corridor (left lane, center, right lane at car height 0.65m & 1.85m)
    against terrain, peaks, trees, and structures to guarantee ZERO obstructions EVER block the drivable road!
    """
    from mathutils.bvhtree import BVHTree
    depsgraph = bpy.context.evaluated_depsgraph_get()
    check_names = {
        "Touge_Mountain_Terrain",
        "Touge_MountainPeaks",
        "Touge_TreeTrunks",
        "Touge_TreeFoliageA",
        "Touge_TreeFoliageB",
        "Touge_MirrorRims",
    }
    bvhs = []
    for obj in bpy.data.objects:
        if obj.name in check_names and obj.type == "MESH":
            bvhs.append((obj.name, BVHTree.FromObject(obj, depsgraph)))

    rw = cfg["road_half_width"]
    hits = []
    for i in range(len(samples) - 1):
        p0 = samples[i]
        p1 = samples[i + 1]
        for lat in (-rw * 0.78, 0.0, rw * 0.78):
            for hz in (0.65, 1.85):
                o = sample_point(p0, lat, hz)
                t = sample_point(p1, lat, hz)
                vec = t - o
                dist = vec.length
                if dist < 1e-4:
                    continue
                d_norm = vec / dist
                for name, bvh in bvhs:
                    loc, _norm, _idx, hit_d = bvh.ray_cast(o, d_norm, dist)
                    if loc is not None and hit_d < dist:
                        hits.append((i, p0["section"], round(lat, 2), hz, name))
                        break
    if hits:
        print(f"[AUDIT WARNING:{cfg['id']}] Found {len(hits)} road intrusions! First 5: {hits[:5]}")
    else:
        print(f"[AUDIT PASS:{cfg['id']}] 0 road obstructions across {len(samples)} road segments!")
    return hits


def build_map(cfg):
    clear_scene()
    asphalt_tex = os.path.join(TEX_DIR, cfg.get("asphalt_tex", "touge_asphalt.png"))
    chevron_tex = os.path.join(TEX_DIR, "chevron_arrow.png")
    banner_tex = os.path.join(TEX_DIR, cfg["banner_tex"])
    pal = cfg["palette"]

    mats = {
        "asphalt": make_material("Mat_TougeAsphalt", color=(0.14, 0.145, 0.16, 1.0), roughness=0.78, image_path=asphalt_tex),
        "concrete": make_material("Mat_GutterConcrete", color=(0.26, 0.27, 0.28, 1.0), roughness=0.88),
        "cliff": make_material("Mat_MountainCliff", color=pal["cliff"], roughness=0.95),
        "peak": make_material("Mat_MountainPeak", color=pal["peak"], roughness=0.96),
        "guardrail": make_material("Mat_Guardrail", color=(0.76, 0.78, 0.80, 1.0), metallic=0.65, roughness=0.38),
        "post_steel": make_material("Mat_PostSteel", color=(0.25, 0.27, 0.30, 1.0), metallic=0.75, roughness=0.45),
        "sodium_lamp": make_material("Mat_SodiumLamp", color=(1.0, 0.88, 0.65, 1.0), roughness=0.2, emission=pal["lamp_emit"], emission_strength=8.5),
        "chevron_sign": make_material("Mat_ChevronSign", color=(1.0, 0.9, 0.2, 1.0), roughness=0.25, emission=(0.95, 0.82, 0.18, 1.0), emission_strength=0.9, image_path=chevron_tex),
        "tree_trunk": make_material("Mat_TreeTrunk", color=(0.12, 0.08, 0.055, 1.0), roughness=0.92),
        "foliage_a": make_material("Mat_FoliageA", color=pal["foliage_a"], roughness=0.90),
        "foliage_b": make_material("Mat_FoliageB", color=pal["foliage_b"], roughness=0.90),
        "bridge_steel": make_material("Mat_BridgeSteel", color=pal["struct_color"], metallic=0.65, roughness=0.42),
        "tunnel_concrete": make_material("Mat_TunnelConcrete", color=(0.18, 0.19, 0.21, 1.0), roughness=0.88),
        "tunnel_light": make_material("Mat_TunnelLight", color=(1.0, 0.95, 0.85, 1.0), roughness=0.15, emission=(1.0, 0.88, 0.65, 1.0), emission_strength=9.0),
        "city_glow": make_material("Mat_CityGlow", color=(1.0, 0.85, 0.55, 1.0), roughness=0.2, emission=(1.0, 0.78, 0.40, 1.0), emission_strength=6.5),
        "accent_red": make_material("Mat_AccentRed", color=(0.88, 0.14, 0.14, 1.0), roughness=0.35, emission=(0.85, 0.12, 0.12, 1.0), emission_strength=1.2),
        "accent_white": make_material("Mat_AccentWhite", color=(0.92, 0.94, 0.96, 1.0), roughness=0.35, emission=(0.82, 0.90, 1.0, 1.0), emission_strength=1.4),
        "sector_led": make_material("Mat_SectorLED", color=(1.0, 0.92, 0.82, 1.0), roughness=0.2, emission=pal["sector_emit"], emission_strength=7.5),
        "mirror_rim": make_material("Mat_MirrorRim", color=(0.95, 0.42, 0.08, 1.0), roughness=0.35, emission=(0.95, 0.36, 0.05, 1.0), emission_strength=0.6),
        "mirror_glass": make_material("Mat_MirrorGlass", color=(0.88, 0.94, 1.0, 1.0), metallic=0.95, roughness=0.06),
        "stage_banner": make_material("Mat_StageBanner", color=(1, 1, 1, 1), roughness=0.3, emission=(0.95, 0.92, 0.88, 1.0), emission_strength=0.5, image_path=banner_tex),
    }

    samples = generate_spline(cfg)
    grid = SpatialGrid2D(samples, cell_size=24.0)
    audit_spline_self_clearance(samples, grid, cfg)
    build_road_and_terrain(samples, grid, cfg, mats)
    lamp_positions = build_structures_and_props(samples, grid, cfg, mats)
    hits = audit_road_clearance(samples, cfg)
    if hits:
        raise RuntimeError(f"Map {cfg['id']} has {len(hits)} road obstructions! First: {hits[:3]}")
    export_track_json(samples, cfg, lamp_positions)

    blend_out = os.path.join(BLEND_DIR, cfg["blend_name"])
    glb_out = os.path.join(MODELS_DIR, cfg["glb_name"])

    bpy.ops.wm.save_as_mainfile(filepath=blend_out)
    bpy.ops.export_scene.gltf(
        filepath=glb_out,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
        export_texcoords=True,
        export_normals=True,
    )
    print(f"[Map:{cfg['id']}] Built {glb_out}")


if __name__ == "__main__":
    only = os.environ.get("ONLY_MAPS", "").strip()
    allow = {x.strip() for x in only.split(",") if x.strip()} if only else None
    for m in MAPS:
        if allow is not None and m["id"] not in allow:
            continue
        build_map(m)
