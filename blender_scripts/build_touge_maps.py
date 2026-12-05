"""
Blender Python script (bpy) to build 3 COMPLETE 3D Initial D Touge Downhill Stages:
  1. Mt. Akina Downhill (秋名山 下坡)       — ~2.35 km, Start staging bay, mountain tunnel, 5 Consecutive Hairpins w/ drainage gutters, distant valley city lights
  2. Irohazaka Downhill (伊呂波坂 下坡)     — ~2.25 km, 7 Steep Cliffside Hairpins, 2 concrete avalanche snow-shed galleries, autumn maple/cedar slopes
  3. Mt. Myogi Touge    (妙義山 夜間峠道)   — ~2.65 km, Wide 11.4m Nightkids high-speed sweepers, illuminated mountain tunnel, steel truss bridge overpass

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
# 3 COMPLETE INITIAL D TOUGE STAGE DEFINITIONS
# Segment format: (length_m, turn_deg, grade_pct, gutter_side, name, is_hairpin, structure)
#   structure: None | "tunnel" | "snowshed" | "bridge"
# ==============================================================================

MAPS = [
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
        "start_z": 165.0,
        "seed": 4286,
        "palette": {
            "cliff": (0.072, 0.086, 0.078, 1.0),
            "foliage_a": (0.032, 0.076, 0.048, 1.0),
            "foliage_b": (0.045, 0.095, 0.055, 1.0),
            "lamp_emit": (1.0, 0.72, 0.24, 1.0),
            "struct_color": (0.20, 0.21, 0.23, 1.0),
        },
        "segments": [
            # Start Staging Area + Lake Haruna High-Speed Opening
            (130.0,    0.0, -4.2,  0, "Haruna Start Straight", False, None),
            ( 85.0,   46.0, -5.5,  1, "Sweeper 1 Right", False, None),
            ( 75.0,  -52.0, -6.0, -1, "Sweeper 2 Left", False, None),
            ( 90.0,    0.0, -6.0,  0, "Akina Rock Tunnel", False, "tunnel"),
            ( 90.0,   82.0, -6.4,  1, "Ridge Approach Right", False, None),
            ( 85.0,  -45.0, -6.5, -1, "Mid-Mountain S-Left", False, None),
            (105.0,    0.0, -6.8,  0, "Upper Straight", False, None),

            # Iconic 5 Consecutive Hairpins (五連髮夾彎) with Recessed Drainage Gutters!
            ( 78.0, -144.0, -6.8, -1, "Hairpin 1 (Left)", True, None),
            (120.0,    0.0, -6.2,  0, "Switchback 1-2", False, None),
            ( 76.0,  144.0, -7.0,  1, "Hairpin 2 (Right)", True, None),
            (115.0,    0.0, -6.4,  0, "Switchback 2-3", False, None),
            ( 74.0, -144.0, -7.0, -1, "Hairpin 3 (Left)", True, None),
            (115.0,    0.0, -6.4,  0, "Switchback 3-4", False, None),
            ( 74.0,  144.0, -7.0,  1, "Hairpin 4 (Right)", True, None),
            (110.0,    0.0, -6.2,  0, "Switchback 4-5", False, None),
            ( 76.0, -140.0, -6.8, -1, "Hairpin 5 (Left)", True, None),

            # Lower Technical Touge Gallery & High-Speed Finish Dash
            ( 95.0,    0.0, -6.2,  0, "Lower Straight", False, None),
            ( 78.0,   76.0, -6.0,  1, "Fast Cliff Right", False, None),
            ( 75.0,    0.0, -5.8,  0, "Lower Snow Shed", False, "snowshed"),
            ( 72.0,  -68.0, -5.6, -1, "Chicane Left", False, None),
            ( 72.0,   64.0, -5.2,  1, "Final Right", False, None),
            (155.0,    0.0, -3.5,  0, "Finish Straight", False, None),
        ],
    },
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
        "start_z": 185.0,
        "seed": 7733,
        "palette": {
            "cliff": (0.11, 0.085, 0.075, 1.0),
            "foliage_a": (0.18, 0.055, 0.032, 1.0),  # Autumn Nikko crimson maple!
            "foliage_b": (0.20, 0.11, 0.032, 1.0),   # Autumn golden foliage!
            "lamp_emit": (1.0, 0.62, 0.18, 1.0),
            "struct_color": (0.24, 0.22, 0.20, 1.0),
        },
        "segments": [
            # Nikko Cliffside Entry
            (105.0,    0.0, -5.8,  0, "Akechidaira Start", False, None),
            ( 72.0,   52.0, -6.8,  1, "Cliff Entry Right", False, None),
            ( 75.0,    0.0, -7.2,  0, "Upper Snow Gallery", False, "snowshed"),

            # 7 Consecutive Steep Cliffside Switchbacks!
            ( 72.0, -148.0, -7.8, -1, "Iroha Hairpin 1 (Left)", True, None),
            (105.0,    0.0, -7.4,  0, "Cliff Chute 1-2", False, None),
            ( 70.0,  148.0, -8.0,  1, "Iroha Hairpin 2 (Right)", True, None),
            (100.0,    0.0, -7.5,  0, "Cliff Chute 2-3", False, None),
            ( 70.0, -148.0, -8.0, -1, "Iroha Hairpin 3 (Left)", True, None),
            ( 98.0,    0.0, -7.4,  0, "Mid Cliff Gallery", False, "snowshed"),
            ( 70.0,  148.0, -8.0,  1, "Iroha Hairpin 4 (Right)", True, None),
            (100.0,    0.0, -7.4,  0, "Cliff Chute 4-5", False, None),
            ( 70.0, -148.0, -8.0, -1, "Iroha Hairpin 5 (Left)", True, None),
            (102.0,    0.0, -7.2,  0, "Cliff Chute 5-6", False, None),
            ( 72.0,  146.0, -7.8,  1, "Iroha Hairpin 6 (Right)", True, None),
            (105.0,    0.0, -6.8,  0, "Final Drop Straight", False, None),
            ( 74.0, -138.0, -7.2, -1, "Iroha Hairpin 7 (Left)", True, None),

            # Valley Bridge Exit & Finish
            ( 90.0,    0.0, -5.4,  0, "Nikko Canyon Bridge", False, "bridge"),
            ( 65.0,   42.0, -4.5,  1, "Exit Sweeper Right", False, None),
            (130.0,    0.0, -3.2,  0, "Umagaeshi Finish", False, None),
        ],
    },
    {
        "id": "myogi",
        "title": "Mt. Myogi Touge (妙義山 夜間峠道)",
        "blend_name": "myogi_touge.blend",
        "glb_name": "myogi_touge.glb",
        "json_name": "track_myogi.json",
        "legacy_json": None,
        "banner_tex": "myogi_banner.png",
        "road_half_width": 5.7,  # Wider 11.4m Nightkids high-speed highway touge!
        "gutter_width": 0.68,
        "gutter_depth": 0.12,
        "start_z": 138.0,
        "seed": 9932,
        "palette": {
            "cliff": (0.068, 0.072, 0.095, 1.0),
            "foliage_a": (0.030, 0.065, 0.062, 1.0),
            "foliage_b": (0.042, 0.082, 0.074, 1.0),
            "lamp_emit": (0.78, 0.90, 1.0, 1.0),     # Crisp white-blue mercury Nightkids highway lamps!
            "struct_color": (0.28, 0.10, 0.10, 1.0), # Iconic crimson Japanese steel truss bridge!
        },
        "segments": [
            # High-Speed Nightkids Blast
            (140.0,    0.0, -4.0,  0, "Myogi Start Straight", False, None),
            (110.0,   64.0, -4.8,  1, "High-Speed Right 1", False, None),
            (105.0,  -68.0, -5.0, -1, "High-Speed Left 1", False, None),
            (120.0,    0.0, -4.8,  0, "Myogi Mountain Tunnel", False, "tunnel"),
            (115.0,   88.0, -5.2,  1, "Sweeping Apex Right", False, None),
            (110.0,  -78.0, -5.4, -1, "Flowing S-Left", False, None),
            (130.0,    0.0, -4.5,  0, "Crimson Truss Bridge", False, "bridge"),
            (105.0,   92.0, -5.5,  1, "Bridge Exit Sweeper", False, None),
            (110.0,    0.0, -5.8,  0, "Nightkids Backstraight", False, None),

            # Twin Wide Power-Drift Hairpins
            ( 86.0, -136.0, -6.2, -1, "Myogi Hairpin 1 (Left)", True, None),
            (135.0,    0.0, -5.8,  0, "Mid-Pass Blast", False, None),
            ( 86.0,  136.0, -6.2,  1, "Myogi Hairpin 2 (Right)", True, None),

            # Blistering High-Speed S-Chicane & Finish
            (115.0,    0.0, -5.2,  0, "Lower Canyon Straight", False, None),
            ( 95.0,  -72.0, -5.0, -1, "Fast Double-Apex Left", False, None),
            ( 95.0,   66.0, -4.6,  1, "Final Sweeper Right", False, None),
            (165.0,    0.0, -3.0,  0, "Myogi Finish Blast", False, None),
        ],
    },
]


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


def min_dist_to_other_road(samples, px, py, self_idx, ignore_radius=12):
    """Return (min_dist_2d, nearest_road_z) to any road sample outside [self_idx - ignore_radius, self_idx + ignore_radius]."""
    best_d2 = 1e18
    best_z = None
    n = len(samples)
    for k in range(0, n, 2):
        if abs(k - self_idx) <= ignore_radius:
            continue
        sp = samples[k]
        dx = px - sp["x"]
        dy = py - sp["y"]
        d2 = dx * dx + dy * dy
        if d2 < best_d2:
            best_d2 = d2
            best_z = sp["z"]
    return math.sqrt(best_d2), best_z


def is_clear_of_all_roads(samples, px, py, min_clearance):
    """Return True iff (px, py) is at least min_clearance away in 2D from EVERY road centerline sample."""
    c2 = min_clearance * min_clearance
    for k in range(0, len(samples), 2):
        sp = samples[k]
        dx = px - sp["x"]
        dy = py - sp["y"]
        if dx * dx + dy * dy < c2:
            return False
    return True


def build_road_and_terrain(samples, cfg, mats):
    rw = cfg["road_half_width"]
    gw = cfg["gutter_width"]
    gd = cfg["gutter_depth"]
    shoulder = 0.95
    guardrail_off = rw + gw + 0.45

    # 1. Asphalt Road Deck
    bm_road = bmesh.new()
    uv_layer = bm_road.loops.layers.uv.new("UVMap")
    road_cols = 8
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
    # CRITICAL:
    # - Smoothly blend cliff vs valley height along the spline (no sudden 68m vertical wall flips!).
    # - Limit inner reach on tight hairpins so terrain NEVER folds past the hairpin center onto the opposite lane!
    # - Clamp EVERY terrain vertex strictly BELOW any nearby switchback road segment (zero road obstructions!).
    bm_ter = bmesh.new()
    base_off = rw + gw + shoulder

    # Pre-compute smooth mountain-side blend factor in [-1 (valley), +1 (cliff)] for each side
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
        # Wide 28-sample (~56m) smoothing window prevents any abrupt vertical cliff seam!
        smooth_w = []
        win = 14
        for i in range(n_s):
            lo = max(0, i - win)
            hi = min(n_s, i + win + 1)
            smooth_w.append(sum(raw_w[lo:hi]) / (hi - lo))

        t_rings = []
        for i, pt in enumerate(samples):
            w = smooth_w[i]  # -1..+1
            is_bridge = (pt["structure"] == "bridge")
            n1 = math.sin(i * 0.21 + side * 2.0) * 1.1
            n2 = math.cos(i * 0.13 - side * 1.4) * 1.8

            # When on the INSIDE of a curve (kappa * side > 0), cap lateral reach well inside the turning radius R = 1/|kappa|
            # so terrain triangles NEVER cross the center of a hairpin into the opposite leg!
            inside_curv = max(0.0, pt["kappa"] * side)
            if inside_curv > 0.008:
                max_lat_span = max(3.5, min(32.0, 0.58 / inside_curv - base_off))
            else:
                max_lat_span = 36.0

            if is_bridge:
                spans = [0.0, 2.0, 9.0, 20.0, 34.0]
                dzs = [-0.35, -11.0, -19.0 + n2 * 0.4, -27.0 + n2, -36.0 + n1]
            else:
                # Smoothly interpolate between valley drop-off (w=-1) and mountain cliff (w=+1)
                t_cliff = max(0.0, min(1.0, (w + 1.0) * 0.5))
                spans = [
                    0.0,
                    min(2.6, max_lat_span * 0.14),
                    min(8.5, max_lat_span * 0.36),
                    min(19.0, max_lat_span * 0.68),
                    max_lat_span,
                ]
                # Blend heights smoothly: outer valley slopes down, inner cliff rises gently
                dz_val = [0.04, -2.2 + n1 * 0.2, -9.5 + n2 * 0.5, -20.0 + n1, -32.0 + n2]
                dz_clf = [0.04, 2.6 + n1 * 0.3, 8.2 + n2 * 0.6, 15.0 + n1, 21.0 + n2]
                dzs = [dv * (1.0 - t_cliff) + dc * t_cliff for dv, dc in zip(dz_val, dz_clf)]

            ring_verts = []
            for j, (sp_off, dz) in enumerate(zip(spans, dzs)):
                p3 = sample_point(pt, side * (base_off + sp_off), dz)
                # Global clearance guard: if this terrain vertex is near ANY other road section (e.g. adjacent switchback),
                # push it cleanly BELOW that road so no cliff can EVER poke through or block any lane!
                if j > 0:
                    d_other, other_z = min_dist_to_other_road(samples, p3.x, p3.y, i, ignore_radius=10)
                    safe_r = guardrail_off + 6.5
                    if other_z is not None and d_other < safe_r:
                        # Smoothly push below other road's elevation
                        max_allowed_z = other_z - 3.2
                        if d_other > guardrail_off + 2.0:
                            blend = (d_other - (guardrail_off + 2.0)) / 4.5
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

    # 4. W-Beam Japanese Guardrails + Steel Posts
    bm_rail = bmesh.new()
    bm_post = bmesh.new()
    for side in (-1, 1):
        r_rings = []
        for pt in samples:
            prof = [
                (side * guardrail_off, 0.44),
                (side * (guardrail_off - side * 0.06), 0.56),
                (side * guardrail_off, 0.68),
                (side * (guardrail_off - side * 0.06), 0.80),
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

        for i in range(0, len(samples), 2):
            pt = samples[i]
            p = sample_point(pt, side * (guardrail_off + side * 0.09), 0.42)
            mat_p = Matrix.Translation(p) @ Matrix.Rotation(-pt["heading"], 4, "Z") @ Matrix.Diagonal((0.10, 0.10, 0.90, 1.0))
            bmesh.ops.create_cube(bm_post, size=1.0, matrix=mat_p)

    finalize_bm(bm_rail, "Touge_Guardrails", mats["guardrail"])
    finalize_bm(bm_post, "Touge_GuardrailPosts", mats["post_steel"])


def build_structures_and_props(samples, cfg, mats):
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
    bm_accent_red = bmesh.new()
    bm_accent_white = bmesh.new()

    rng = random.Random(cfg["seed"] + 101)

    for i, pt in enumerate(samples):
        h = pt["heading"]
        rot_z = Matrix.Rotation(-h, 4, "Z")
        struct = pt["structure"]

        # ------------------------------------------------------------------
        # A. Iconic Japanese Touge Structures: Tunnel / Snow-Shed / Truss Bridge
        # ------------------------------------------------------------------
        if struct == "tunnel":
            # Full arched concrete tunnel ring every 2m (walls + roof!)
            if i < len(samples) - 1 and samples[i + 1]["structure"] == "tunnel":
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
                        # Inward-facing tunnel interior wall
                        bm_tunnel_wall.faces.new((v_cur[k + 1], v_cur[k], v_nxt[k], v_nxt[k + 1]))
                        # Outward-facing shell
                        bm_tunnel_wall.faces.new((v_cur[k], v_cur[k + 1], v_nxt[k + 1], v_nxt[k]))
                    except ValueError:
                        pass
            # Overhead bright tunnel strip lights every 12m
            if i % 6 == 0:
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
            # Open-sided Japanese avalanche gallery: cliffside wall + concrete roof + valley-side pillars!
            if i < len(samples) - 1 and samples[i + 1]["structure"] == "snowshed":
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
            if i % 4 == 0:
                pil = sample_point(pt, guardrail_off + 0.35, 2.4)
                bmesh.ops.create_cube(
                    bm_tunnel_wall,
                    size=1.0,
                    matrix=Matrix.Translation(pil) @ rot_z @ Matrix.Diagonal((0.45, 0.45, 5.0, 1.0)),
                )
            if i % 6 == 0:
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
            # Japanese Steel Truss Bridge Overpass (vertical girders + overhead cross-bracing!)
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
            if i < len(samples) - 1 and samples[i + 1]["structure"] == "bridge":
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
            if i % 8 == 0:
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
            step_mod = 8 if pt["is_hairpin"] else 18
            if i > 2 and i < len(samples) - 3 and (i % step_mod == 0):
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
        # C. Crisp UV-Mapped Yellow/Black Chevron Hairpin Warning Signs!
        # ------------------------------------------------------------------
        if struct is None and abs(pt["kappa"]) > 0.015 and (i % 4 == 0):
            out_side = -1 if pt["kappa"] > 0 else 1
            s_base = sample_point(pt, out_side * (guardrail_off + 0.42), 0.0)
            bmesh.ops.create_cube(
                bm_poles,
                size=1.0,
                matrix=Matrix.Translation(s_base + Vector((0, 0, 0.90))) @ Matrix.Diagonal((0.08, 0.08, 1.8, 1.0)),
            )
            # Quad facing oncoming driver with crisp chevron arrow UV (flipped for left vs right turn!)
            c = s_base + Vector((0, 0, 1.55))
            r_vec = Vector((pt["rx"], pt["ry"], 0.0))
            f_vec = Vector((pt["fx"], pt["fy"], 0.0))
            # Slightly angled toward oncoming lane
            ang = 0.28 if out_side == -1 else -0.28
            rx2 = r_vec * math.cos(ang) + f_vec * math.sin(ang)
            hw = 0.44
            v0 = bm_signs.verts.new(c - rx2 * hw - Vector((0, 0, hw)))
            v1 = bm_signs.verts.new(c + rx2 * hw - Vector((0, 0, hw)))
            v2 = bm_signs.verts.new(c + rx2 * hw + Vector((0, 0, hw)))
            v3 = bm_signs.verts.new(c - rx2 * hw + Vector((0, 0, hw)))
            try:
                f = bm_signs.faces.new((v0, v1, v2, v3))
                # Flip U horizontally when turning left so arrow always points INTO the corner!
                uvs = [(0, 0), (1, 0), (1, 1), (0, 1)] if pt["kappa"] > 0 else [(1, 0), (0, 0), (0, 1), (1, 1)]
                for lp, uv in zip(f.loops, uvs):
                    lp[uv_signs].uv = uv
            except ValueError:
                pass

        # ------------------------------------------------------------------
        # D. Roadside Reflective Cat's-Eye Bollards on Curve Exits & Edges
        # ------------------------------------------------------------------
        if struct is None and i % 7 == 0:
            for side in (-1, 1):
                bp = sample_point(pt, side * (guardrail_off - side * 0.08), 0.98)
                bmesh.ops.create_cube(
                    bm_accent_red if side == 1 else bm_accent_white,
                    size=1.0,
                    matrix=Matrix.Translation(bp) @ rot_z @ Matrix.Diagonal((0.09, 0.09, 0.16, 1.0)),
                )

        # ------------------------------------------------------------------
        # E. Lush Multi-Tone Cedar / Pine / Autumn Maple Forest (strictly clear of ALL roads!)
        # ------------------------------------------------------------------
        if struct is None and i % 3 == 0:
            for side in (-1, 1):
                if rng.random() < 0.72:
                    dist = guardrail_off + rng.uniform(3.8, 13.5)
                    is_inner = (pt["gutter"] == side) or (pt["kappa"] * side > 0.005)
                    dz = rng.uniform(1.6, 4.8) if is_inner else rng.uniform(-5.5, -1.2)
                    t_base = sample_point(pt, side * dist, dz)
                    # Guarantee tree trunk & canopy NEVER encroach on any road or switchback!
                    if not is_clear_of_all_roads(samples, t_base.x, t_base.y, guardrail_off + 3.2):
                        continue
                    t_h = rng.uniform(6.5, 14.5)
                    t_r = rng.uniform(1.7, 3.0)
                    bmesh.ops.create_cone(
                        bm_trunks,
                        cap_ends=True,
                        cap_tris=False,
                        segments=6,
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
                            segments=7,
                            radius1=t_r * r_f,
                            radius2=0.08,
                            depth=t_h * h_f,
                            matrix=Matrix.Translation(t_base + Vector((0, 0, t_h * z_f))),
                        )

        # ------------------------------------------------------------------
        # F. Distant Glowing Mountain Valley Town Lights (strictly clear of ALL roads!)
        # ------------------------------------------------------------------
        if i % 10 == 0:
            valley_side = 1 if pt["kappa"] <= 0 else -1
            for _ in range(3):
                v_dist = rng.uniform(55.0, 145.0)
                v_dz = rng.uniform(-58.0, -24.0)
                cl = sample_point(pt, valley_side * v_dist, v_dz)
                if not is_clear_of_all_roads(samples, cl.x, cl.y, guardrail_off + 12.0):
                    continue
                bmesh.ops.create_cube(
                    bm_city_lights,
                    size=1.0,
                    matrix=Matrix.Translation(cl) @ Matrix.Diagonal((rng.uniform(0.6, 1.6), rng.uniform(0.6, 1.6), rng.uniform(0.6, 1.4), 1.0)),
                )

    # ------------------------------------------------------------------
    # G. Start Staging Bay (Japanese Vending Machine Glow + Spectator Cones + Checkered Start/Finish Stripes!)
    # ------------------------------------------------------------------
    pt_start = samples[5]
    rot_start = Matrix.Rotation(-pt_start["heading"], 4, "Z")
    # Glowing Japanese vending machine booth beside start straight (+right)
    vm_pos = sample_point(pt_start, guardrail_off + 2.0, 1.05)
    bmesh.ops.create_cube(
        bm_accent_white,
        size=1.0,
        matrix=Matrix.Translation(vm_pos) @ rot_start @ Matrix.Diagonal((1.1, 2.2, 2.1, 1.0)),
    )
    vm_top = sample_point(pt_start, guardrail_off + 2.0, 2.25)
    bmesh.ops.create_cube(
        bm_accent_red,
        size=1.0,
        matrix=Matrix.Translation(vm_top) @ rot_start @ Matrix.Diagonal((1.2, 2.4, 0.32, 1.0)),
    )
    # Roadside racing cones lining the start bay
    for c_idx in range(3, 14, 2):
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

    # Painted Start & Finish Tarmac Bars
    for bar_idx in (8, len(samples) - 18):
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
    finalize_bm(bm_city_lights, "Touge_ValleyCityLights", mats["city_glow"])
    finalize_bm(bm_accent_red, "Touge_RedAccents", mats["accent_red"])
    finalize_bm(bm_accent_white, "Touge_WhiteAccents", mats["accent_white"])

    # H. Start & Finish Overhead Stage Gantries
    for label, idx in (("Start_Gantry", 8), ("Finish_Gantry", len(samples) - 18)):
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
    Exact 3D BVH raycast audit along the entire road corridor (left lane, center, right lane at car height 0.5m..2.5m)
    against terrain & trees to guarantee ZERO cliffs/walls/trees EVER block or intrude onto the drivable road!
    """
    from mathutils.bvhtree import BVHTree
    depsgraph = bpy.context.evaluated_depsgraph_get()
    check_names = {"Touge_Mountain_Terrain", "Touge_TreeTrunks", "Touge_TreeFoliageA", "Touge_TreeFoliageB"}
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
    asphalt_tex = os.path.join(TEX_DIR, "touge_asphalt.png")
    chevron_tex = os.path.join(TEX_DIR, "chevron_arrow.png")
    banner_tex = os.path.join(TEX_DIR, cfg["banner_tex"])
    pal = cfg["palette"]

    mats = {
        "asphalt": make_material("Mat_TougeAsphalt", color=(0.14, 0.145, 0.16, 1.0), roughness=0.78, image_path=asphalt_tex),
        "concrete": make_material("Mat_GutterConcrete", color=(0.26, 0.27, 0.28, 1.0), roughness=0.88),
        "cliff": make_material("Mat_MountainCliff", color=pal["cliff"], roughness=0.95),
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
        "stage_banner": make_material("Mat_StageBanner", color=(1, 1, 1, 1), roughness=0.3, emission=(0.95, 0.92, 0.88, 1.0), emission_strength=0.5, image_path=banner_tex),
    }

    samples = generate_spline(cfg)
    build_road_and_terrain(samples, cfg, mats)
    lamp_positions = build_structures_and_props(samples, cfg, mats)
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
    for m in MAPS:
        build_map(m)
