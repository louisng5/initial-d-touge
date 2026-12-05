"""
Blender Python script (bpy) to build the Mt. Akina (秋名山) Downhill Touge Stage:
- Curvature-integrated smooth mountain switchback spline (~2.0 km, ~125m downhill drop)
- Iconic 5 Consecutive Hairpins (五連髮夾彎) with real recessed drainage gutters (水溝)
- W-beam Japanese guardrails, hairpin chevron signs, sodium streetlights, cliff walls,
  mountain valley drop-off, cedar trees, and Start/Finish Akina gantry.
- Exports BOTH:
    1. blend_sources/akina_downhill.blend (editable Blender source)
    2. public/models/akina_downhill.glb (optimized glTF 2.0 for Three.js)
    3. public/data/track_data.json (exact millimeter-matched physics spline, elevation,
       camber, gutter zones, and guardrail bounds in Three.js Y-up coordinates!)

Run headlessly:
  blender --background --python blender_scripts/build_akina_track.py
"""

import json
import math
import os
import random
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
BLEND_OUT = os.path.join(ROOT_DIR, "blend_sources", "akina_downhill.blend")
GLB_OUT = os.path.join(ROOT_DIR, "public", "models", "akina_downhill.glb")
JSON_OUT = os.path.join(ROOT_DIR, "public", "data", "track_data.json")
TEX_DIR = os.path.join(ROOT_DIR, "blend_sources", "textures")

os.makedirs(os.path.dirname(BLEND_OUT), exist_ok=True)
os.makedirs(os.path.dirname(GLB_OUT), exist_ok=True)
os.makedirs(os.path.dirname(JSON_OUT), exist_ok=True)

# Road cross-section parameters (meters)
ROAD_HALF_WIDTH = 4.6       # Total drivable tarmac width = 9.2 m (2 generous touge lanes)
GUTTER_WIDTH = 0.68         # Recessed Japanese concrete drainage gutter width
GUTTER_DEPTH = 0.14         # Real physical drop for Gutter Hook technique!
SHOULDER_WIDTH = 0.95       # Narrow gravel/asphalt strip before guardrail
GUARDRAIL_OFFSET = ROAD_HALF_WIDTH + GUTTER_WIDTH + 0.45  # Distance from centerline to rail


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


def smoothstep(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3.0 - 2.0 * t)


def generate_akina_spline():
    """
    Generate Mt. Akina downhill spline in Blender Z-up coordinates:
      - Start heading = 0 => forward along +Y (which maps to -Z in Three.js!)
      - Right = +X, Up = +Z
      - Curvature kappa > 0 turns RIGHT (heading increases); kappa < 0 turns LEFT.

    Segment spec: (length_m, turn_deg, grade_pct, gutter_side, name, is_hairpin)
      gutter_side: 0 = none, +1 = right inside gutter, -1 = left inside gutter
    """
    segments = [
        # Opening Start Straight + High-speed touge warm-up sweepers
        (110.0,    0.0, -4.5,  0, "Start Straight", False),
        ( 75.0,   42.0, -5.8,  1, "Sweeper 1 Right", False),
        ( 65.0,  -48.0, -6.2, -1, "Sweeper 2 Left", False),
        ( 85.0,   78.0, -6.5,  1, "Approach Right", False),
        ( 95.0,    0.0, -6.8,  0, "Upper Straight", False),

        # ================================================================
        # THE FAMOUS 5 CONSECUTIVE HAIRPINS (五連髮夾彎)
        # Alternating ±148° tight switchbacks with real inside drainage gutters!
        # Heading enters at ~+72° (east-northeast), zigzags cleanly advancing +Y
        # ================================================================
        ( 52.0, -146.0, -7.8, -1, "Hairpin 1 (Left)", True),
        (115.0,    0.0, -6.8,  0, "Switchback 1-2", False),
        ( 50.0,  146.0, -8.0,  1, "Hairpin 2 (Right)", True),
        (110.0,    0.0, -7.0,  0, "Switchback 2-3", False),
        ( 48.0, -146.0, -8.2, -1, "Hairpin 3 (Left)", True),
        (110.0,    0.0, -7.0,  0, "Switchback 3-4", False),
        ( 48.0,  146.0, -8.2,  1, "Hairpin 4 (Right)", True),
        (105.0,    0.0, -6.8,  0, "Switchback 4-5", False),
        ( 50.0, -142.0, -7.8, -1, "Hairpin 5 (Left)", True),

        # Final High-Speed Technical S-Bends & Finish Dash
        ( 95.0,    0.0, -6.2,  0, "Lower Straight", False),
        ( 70.0,   72.0, -6.0,  1, "Fast Right", False),
        ( 65.0,  -55.0, -5.5, -1, "S-Bend Left", False),
        ( 65.0,   52.0, -5.0,  1, "Final Right", False),
        (135.0,    0.0, -3.5,  0, "Finish Straight", False),
    ]

    ds = 2.0  # 2-meter sample spacing for smooth curves & crisp geometry
    samples = []

    x, y, z = 0.0, 0.0, 118.0  # Start high up on Mt. Akina!
    heading = 0.0              # 0 rad => +Y forward
    total_s = 0.0

    # Pre-compute smooth curvature & grade profile per sample
    raw_steps = []
    for seg_len, turn_deg, grade_pct, gutter_side, seg_name, is_hairpin in segments:
        n_steps = max(2, int(round(seg_len / ds)))
        actual_ds = seg_len / n_steps
        turn_rad = math.radians(turn_deg)
        # Smooth bell-shaped clothoid-like curvature profile whose integral equals turn_rad
        # Weight function w(u) = sin(pi * u)^1.4 gives gentle clothoid entry/exit and firm apex!
        weights = []
        for i in range(n_steps):
            u = (i + 0.5) / n_steps
            w = math.sin(math.pi * u) ** 1.35 if abs(turn_rad) > 1e-6 else 0.0
            weights.append(w)
        w_sum = sum(weights) if sum(weights) > 1e-9 else 1.0

        for i in range(n_steps):
            dtheta = turn_rad * (weights[i] / w_sum)
            kappa = dtheta / actual_ds
            # Gutter active across middle 82% of corner where curvature is significant
            u = (i + 0.5) / n_steps
            gutter_active = gutter_side if (gutter_side != 0 and 0.08 <= u <= 0.92) else 0
            # Subtle realistic banking (camber) into turns: up to ~4.5 degrees on hairpins
            bank_rad = max(-0.085, min(0.085, kappa * 1.65))
            raw_steps.append((actual_ds, kappa, grade_pct / 100.0, bank_rad, gutter_active, seg_name, is_hairpin))

    # Smooth grade & banking slightly with a moving average to avoid slope kinks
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

    # Integrate path
    for i, (step_ds, kappa, _, _, gutter_side, seg_name, is_hairpin) in enumerate(raw_steps):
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
            "gutter": gutter_side,  # -1 left, +1 right, 0 none
            "section": seg_name,
            "is_hairpin": is_hairpin,
        })
        # Midpoint integration for accuracy
        mid_h = heading + 0.5 * kappa * step_ds
        x += math.sin(mid_h) * step_ds
        y += math.cos(mid_h) * step_ds
        z += grade * step_ds
        heading += kappa * step_ds
        total_s += step_ds

    # Final point
    fx, fy = math.sin(heading), math.cos(heading)
    rx, ry = math.cos(heading), -math.sin(heading)
    samples.append({
        "s": total_s,
        "x": x,
        "y": y,
        "z": z,
        "heading": heading,
        "kappa": 0.0,
        "grade": smooth_grades[-1],
        "bank": 0.0,
        "fx": fx,
        "fy": fy,
        "rx": rx,
        "ry": ry,
        "gutter": 0,
        "section": "Finish",
        "is_hairpin": False,
    })

    print(f"[Akina] Generated spline: {len(samples)} pts, length={total_s:.1f}m, end Z={z:.1f}m (drop={118.0 - z:.1f}m)")
    return samples


def sample_point(pt, lateral_offset, dz=0.0):
    """Return 3D Blender Vector at lateral_offset (+right / -left) accounting for road banking."""
    # Positive bank (right turn) lowers right side slightly or raises outer left side
    # Wait: in banked turns, outer edge is HIGHER than inner edge!
    # If turning RIGHT (kappa > 0, bank > 0): inner = +right (lower), outer = -left (higher)
    bank_dz = -lateral_offset * math.sin(pt["bank"])
    return Vector((
        pt["x"] + pt["rx"] * lateral_offset,
        pt["y"] + pt["ry"] * lateral_offset,
        pt["z"] + bank_dz + dz,
    ))


def build_road_and_gutters(samples, mats):
    """
    Build continuous road asphalt mesh, recessed concrete drainage gutters on both sides
    (deeper/active in gutter zones, flush concrete curb elsewhere), shoulders, cliff walls,
    and outer mountain drop-off embankment.
    """
    # 1. Asphalt Road Surface (with UV mapping along s and across width)
    road_mesh = bpy.data.meshes.new("Akina_Road_Asphalt")
    road_obj = bpy.data.objects.new("Akina_Road_Asphalt", road_mesh)
    bpy.context.collection.objects.link(road_obj)
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    # 5 lateral vertices across road for smooth banking & crown
    u_offsets = [-ROAD_HALF_WIDTH, -ROAD_HALF_WIDTH * 0.5, 0.0, ROAD_HALF_WIDTH * 0.5, ROAD_HALF_WIDTH]
    u_coords = [0.0, 0.25, 0.5, 0.75, 1.0]
    rows = []
    for pt in samples:
        row = []
        for off in u_offsets:
            # Slight road crown (+0.025m at center)
            crown = 0.025 * (1.0 - (off / ROAD_HALF_WIDTH) ** 2)
            row.append(bm.verts.new(sample_point(pt, off, crown)))
        rows.append(row)

    for i in range(len(samples) - 1):
        v0 = samples[i]["s"] / 12.0
        v1 = samples[i + 1]["s"] / 12.0
        for j in range(len(u_offsets) - 1):
            f = bm.faces.new((rows[i][j], rows[i][j + 1], rows[i + 1][j + 1], rows[i + 1][j]))
            f.smooth = True
            uvs = [(u_coords[j], v0), (u_coords[j + 1], v0), (u_coords[j + 1], v1), (u_coords[j], v1)]
            for loop, uv in zip(f.loops, uvs):
                loop[uv_layer].uv = uv

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(road_mesh)
    bm.free()
    road_obj.data.materials.append(mats["asphalt"])

    # 2. Concrete Drainage Gutters (left & right) — recessed in active gutter zones!
    gutter_mesh = bpy.data.meshes.new("Akina_Drainage_Gutters")
    gutter_obj = bpy.data.objects.new("Akina_Drainage_Gutters", gutter_mesh)
    bpy.context.collection.objects.link(gutter_obj)
    bm_g = bmesh.new()

    for side in (-1, 1):
        g_rows = []
        for pt in samples:
            is_recessed = (pt["gutter"] == side)
            depth = -GUTTER_DEPTH if is_recessed else -0.025
            # Profile from road edge outward: lip -> inner drop -> trough floor -> outer wall -> top curb
            o0 = side * ROAD_HALF_WIDTH
            o1 = side * (ROAD_HALF_WIDTH + 0.06)
            o2 = side * (ROAD_HALF_WIDTH + GUTTER_WIDTH - 0.06)
            o3 = side * (ROAD_HALF_WIDTH + GUTTER_WIDTH)
            o4 = side * (ROAD_HALF_WIDTH + GUTTER_WIDTH + SHOULDER_WIDTH)
            pts_lat = [
                (o0, 0.0),
                (o1, depth),
                (o2, depth),
                (o3, 0.04 if is_recessed else 0.01),
                (o4, 0.03),
            ]
            row = [bm_g.verts.new(sample_point(pt, lo, dz)) for lo, dz in pts_lat]
            g_rows.append(row)

        for i in range(len(samples) - 1):
            for j in range(4):
                if side == 1:
                    f = bm_g.faces.new((g_rows[i][j], g_rows[i][j + 1], g_rows[i + 1][j + 1], g_rows[i + 1][j]))
                else:
                    f = bm_g.faces.new((g_rows[i][j + 1], g_rows[i][j], g_rows[i + 1][j], g_rows[i + 1][j + 1]))
                f.smooth = False

    bmesh.ops.recalc_face_normals(bm_g, faces=bm_g.faces)
    bm_g.to_mesh(gutter_mesh)
    bm_g.free()
    gutter_obj.data.materials.append(mats["concrete"])

    # 3. Mountain Terrain Skirts (Left & Right slopes / cliffs)
    terr_mesh = bpy.data.meshes.new("Akina_Mountain_Terrain")
    terr_obj = bpy.data.objects.new("Akina_Mountain_Terrain", terr_mesh)
    bpy.context.collection.objects.link(terr_obj)
    bm_t = bmesh.new()
    rng = random.Random(13954)

    for side in (-1, 1):
        t_rows = []
        base_off = ROAD_HALF_WIDTH + GUTTER_WIDTH + SHOULDER_WIDTH
        for i, pt in enumerate(samples):
            # Alternate cliff side vs valley drop-off feel based on curvature/side
            # Inner side of hairpins rises as rocky cliff; outer side drops into dark night valley!
            # Smoothly vary terrain slope so it looks natural everywhere
            s_val = pt["s"]
            noise1 = math.sin(s_val * 0.037 + side * 1.7) * 1.8
            noise2 = math.cos(s_val * 0.083 - side * 0.9) * 0.9
            if pt["gutter"] == side:
                # Inner mountain cliff wall rising up
                profile = [
                    (side * base_off, 0.02),
                    (side * (base_off + 2.2), 1.8 + noise2 * 0.4),
                    (side * (base_off + 7.5), 6.5 + noise1),
                    (side * (base_off + 18.0), 14.0 + noise1 * 1.4),
                ]
            else:
                # Outer valley drop-off / sloped mountain embankment
                profile = [
                    (side * base_off, 0.02),
                    (side * (base_off + 2.5), -1.6 + noise2 * 0.3),
                    (side * (base_off + 9.0), -8.5 + noise1 * 0.8),
                    (side * (base_off + 22.0), -20.0 + noise1 * 1.2),
                ]
            row = [bm_t.verts.new(sample_point(pt, lo, dz)) for lo, dz in profile]
            t_rows.append(row)

        for i in range(len(samples) - 1):
            for j in range(3):
                if side == 1:
                    f = bm_t.faces.new((t_rows[i][j], t_rows[i][j + 1], t_rows[i + 1][j + 1], t_rows[i + 1][j]))
                else:
                    f = bm_t.faces.new((t_rows[i][j + 1], t_rows[i][j], t_rows[i + 1][j], t_rows[i + 1][j + 1]))
                f.smooth = True

    bmesh.ops.recalc_face_normals(bm_t, faces=bm_t.faces)
    bm_t.to_mesh(terr_mesh)
    bm_t.free()
    terr_obj.data.materials.append(mats["cliff"])


def build_guardrails(samples, mats):
    """Continuous Japanese W-beam steel guardrails + posts along both sides of the touge."""
    rail_mesh = bpy.data.meshes.new("Akina_Guardrails")
    rail_obj = bpy.data.objects.new("Akina_Guardrails", rail_mesh)
    bpy.context.collection.objects.link(rail_obj)
    bm_r = bmesh.new()

    post_mesh = bpy.data.meshes.new("Akina_Guardrail_Posts")
    post_obj = bpy.data.objects.new("Akina_Guardrail_Posts", post_mesh)
    bpy.context.collection.objects.link(post_obj)
    bm_p = bmesh.new()

    for side in (-1, 1):
        off_in = side * GUARDRAIL_OFFSET
        off_out = side * (GUARDRAIL_OFFSET + 0.14)
        # W-beam rail ribbon (z = 0.44 .. 0.78m)
        rows = []
        for idx, pt in enumerate(samples):
            p_b_in = sample_point(pt, off_in, 0.44)
            p_t_in = sample_point(pt, off_in, 0.78)
            p_t_out = sample_point(pt, off_out, 0.78)
            p_b_out = sample_point(pt, off_out, 0.44)
            rows.append([bm_r.verts.new(p) for p in (p_b_in, p_t_in, p_t_out, p_b_out)])

            # Steel support posts every 6 meters
            if idx % 3 == 0:
                base = sample_point(pt, side * (GUARDRAIL_OFFSET + 0.08), 0.36)
                m = Matrix.Translation(base) @ Matrix.Diagonal((0.10, 0.10, 0.80, 1.0))
                bmesh.ops.create_cube(bm_p, size=1.0, matrix=m)

        for i in range(len(samples) - 1):
            for j in range(4):
                jn = (j + 1) % 4
                try:
                    bm_r.faces.new((rows[i][j], rows[i][jn], rows[i + 1][jn], rows[i + 1][j]))
                except ValueError:
                    pass

    bmesh.ops.recalc_face_normals(bm_r, faces=bm_r.faces)
    bm_r.to_mesh(rail_mesh)
    bm_r.free()
    rail_obj.data.materials.append(mats["guardrail"])

    bmesh.ops.recalc_face_normals(bm_p, faces=bm_p.faces)
    bm_p.to_mesh(post_mesh)
    bm_p.free()
    post_obj.data.materials.append(mats["post_steel"])


def build_touge_props(samples, mats):
    """
    Build batched touge environment props along the spline:
    - Streetlamps (especially illuminating all 5 hairpins & sweeping apexes!)
    - Yellow/black reflective hairpin chevron signs on outside of sharp turns
    - Cedar / pine trees lining mountain edges
    - Start & Finish Akina Gantries
    Also returns lamp positions for Three.js dynamic night lighting!
    """
    lamp_positions = []

    bm_poles = bmesh.new()
    bm_bulbs = bmesh.new()
    bm_signs = bmesh.new()
    bm_trunks = bmesh.new()
    bm_foliage = bmesh.new()

    rng = random.Random(4286)

    for i, pt in enumerate(samples):
        h = pt["heading"]
        rot_z = Matrix.Rotation(-h, 4, "Z")

        # 1. Streetlamps: denser at hairpins (every 18m), sparser on straights (every 42m)
        step_mod = 9 if pt["is_hairpin"] else 21
        if i > 2 and i < len(samples) - 3 and (i % step_mod == 0):
            # Place on outer side of corners so sodium glow spills across the hairpin apex
            side = -1 if pt["kappa"] >= 0 else 1
            base = sample_point(pt, side * (GUARDRAIL_OFFSET + 0.55), 0.0)
            # Tall curved lamp pole
            pole_h = 6.2
            m_pole = Matrix.Translation(base + Vector((0, 0, pole_h * 0.5))) @ Matrix.Diagonal((0.14, 0.14, pole_h, 1.0))
            bmesh.ops.create_cube(bm_poles, size=1.0, matrix=m_pole)

            # Overhang arm pointing inward toward road
            arm_dir = Vector((-side * pt["rx"], -side * pt["ry"], 0.0))
            arm_center = base + Vector((0, 0, pole_h - 0.12)) + arm_dir * 1.15
            m_arm = Matrix.Translation(arm_center) @ rot_z @ Matrix.Diagonal((2.3, 0.11, 0.11, 1.0))
            bmesh.ops.create_cube(bm_poles, size=1.0, matrix=m_arm)

            # Glowing sodium lamp head
            bulb_pos = base + Vector((0, 0, pole_h - 0.24)) + arm_dir * 2.15
            m_bulb = Matrix.Translation(bulb_pos) @ rot_z @ Matrix.Diagonal((0.68, 0.28, 0.14, 1.0))
            bmesh.ops.create_cube(bm_bulbs, size=1.0, matrix=m_bulb)

            lamp_positions.append({
                "x": round(bulb_pos.x, 3),
                "y": round(bulb_pos.z, 3),   # Three.js Y = Blender Z
                "z": round(-bulb_pos.y, 3),  # Three.js Z = -Blender Y
                "is_hairpin": pt["is_hairpin"],
            })

        # 2. Reflective Hairpin Chevron Signs on OUTSIDE of sharp corners
        if abs(pt["kappa"]) > 0.018 and (i % 4 == 0):
            out_side = -1 if pt["kappa"] > 0 else 1
            s_base = sample_point(pt, out_side * (GUARDRAIL_OFFSET + 0.42), 0.0)
            # Post
            bmesh.ops.create_cube(
                bm_poles,
                size=1.0,
                matrix=Matrix.Translation(s_base + Vector((0, 0, 0.85))) @ Matrix.Diagonal((0.08, 0.08, 1.7, 1.0)),
            )
            # Reflective yellow chevron panel angled toward oncoming car
            sign_yaw = -h + (0.35 if out_side == -1 else -0.35)
            m_sign = (
                Matrix.Translation(s_base + Vector((0, 0, 1.45)))
                @ Matrix.Rotation(sign_yaw, 4, "Z")
                @ Matrix.Diagonal((0.75, 0.08, 0.75, 1.0))
            )
            bmesh.ops.create_cube(bm_signs, size=1.0, matrix=m_sign)

        # 3. Japanese Cedar / Pine Trees along outer mountain slopes
        if i % 3 == 0:
            for side in (-1, 1):
                if rng.random() < 0.65:
                    dist = GUARDRAIL_OFFSET + rng.uniform(3.2, 11.5)
                    # Estimate terrain Z roughly at that offset
                    dz = 2.8 if pt["gutter"] == side else -2.2
                    t_base = sample_point(pt, side * dist, dz)
                    t_h = rng.uniform(6.5, 13.5)
                    t_r = rng.uniform(1.6, 3.0)
                    # Trunk
                    bmesh.ops.create_cone(
                        bm_trunks,
                        cap_ends=True,
                        cap_tris=False,
                        segments=6,
                        radius1=0.28,
                        radius2=0.14,
                        depth=t_h * 0.45,
                        matrix=Matrix.Translation(t_base + Vector((0, 0, t_h * 0.22))),
                    )
                    # Layered conical pine foliage (2 tiers)
                    for tier, (z_f, r_f, h_f) in enumerate(((0.48, 1.0, 0.55), (0.76, 0.72, 0.45))):
                        bmesh.ops.create_cone(
                            bm_foliage,
                            cap_ends=True,
                            cap_tris=False,
                            segments=7,
                            radius1=t_r * r_f,
                            radius2=0.08,
                            depth=t_h * h_f,
                            matrix=Matrix.Translation(t_base + Vector((0, 0, t_h * z_f))),
                        )

    def finalize_bm(bm, name, mat):
        mesh = bpy.data.meshes.new(name)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(mesh)
        bm.free()
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.collection.objects.link(obj)
        obj.data.materials.append(mat)
        return obj

    finalize_bm(bm_poles, "Akina_LampPoles", mats["post_steel"])
    finalize_bm(bm_bulbs, "Akina_LampBulbs", mats["sodium_lamp"])
    finalize_bm(bm_signs, "Akina_ChevronSigns", mats["chevron_yellow"])
    finalize_bm(bm_trunks, "Akina_TreeTrunks", mats["tree_trunk"])
    finalize_bm(bm_foliage, "Akina_TreeFoliage", mats["tree_foliage"])

    # 4. Start & Finish Overhead Gantries ("秋名山 下坡 / MT. AKINA DOWNHILL")
    for label, idx in (("Start_Gantry", 8), ("Finish_Gantry", len(samples) - 18)):
        pt = samples[idx]
        rot_z = Matrix.Rotation(-pt["heading"], 4, "Z")
        bm_g = bmesh.new()
        span = ROAD_HALF_WIDTH + GUTTER_WIDTH + 1.1
        for side in (-1, 1):
            p = sample_point(pt, side * span, 2.75)
            bmesh.ops.create_cube(bm_g, size=1.0, matrix=Matrix.Translation(p) @ rot_z @ Matrix.Diagonal((0.35, 0.35, 5.5, 1.0)))
        # Top truss beam
        top_c = sample_point(pt, 0.0, 5.3)
        bmesh.ops.create_cube(bm_g, size=1.0, matrix=Matrix.Translation(top_c) @ rot_z @ Matrix.Diagonal((span * 2.0 + 0.5, 0.4, 0.45, 1.0)))
        finalize_bm(bm_g, f"{label}_Frame", mats["post_steel"])

        # Banner sign board with UV mapped texture
        bmesh_b = bmesh.new()
        uv_l = bmesh_b.loops.layers.uv.new("UVMap")
        bw = span * 0.85
        bh = 1.25
        # Faces oncoming cars (pointing -forward)
        c = sample_point(pt, 0.0, 5.25)
        f_vec = Vector((pt["fx"], pt["fy"], 0.0))
        r_vec = Vector((pt["rx"], pt["ry"], 0.0))
        p_off = c - f_vec * 0.24
        v0 = bmesh_b.verts.new(p_off - r_vec * bw - Vector((0, 0, bh * 0.5)))
        v1 = bmesh_b.verts.new(p_off + r_vec * bw - Vector((0, 0, bh * 0.5)))
        v2 = bmesh_b.verts.new(p_off + r_vec * bw + Vector((0, 0, bh * 0.5)))
        v3 = bmesh_b.verts.new(p_off - r_vec * bw + Vector((0, 0, bh * 0.5)))
        face = bmesh_b.faces.new((v0, v1, v2, v3))
        for loop, uv in zip(face.loops, [(0, 0), (1, 0), (1, 1), (0, 1)]):
            loop[uv_l].uv = uv
        finalize_bm(bmesh_b, f"{label}_Banner", mats["akina_banner"])

    return lamp_positions


def export_track_json(samples, lamp_positions):
    """
    Export millimeter-exact spline & surface metadata converted to Three.js Y-up space:
      Blender (x, y, z) -> Three.js (x, z, -y)
    """
    points_out = []
    for pt in samples:
        points_out.append({
            "s": round(pt["s"], 3),
            "x": round(pt["x"], 4),
            "y": round(pt["z"], 4),      # Elevation (Three.js Y)
            "z": round(-pt["y"], 4),     # Depth (Three.js Z = -Blender Y)
            "fx": round(pt["fx"], 5),
            "fz": round(-pt["fy"], 5),
            "rx": round(pt["rx"], 5),
            "rz": round(-pt["ry"], 5),
            "heading": round(pt["heading"], 5),
            "kappa": round(pt["kappa"], 6),
            "grade": round(pt["grade"], 5),
            "bank": round(pt["bank"], 5),
            "gutter": pt["gutter"],      # -1 left inside, +1 right inside, 0 none
            "section": pt["section"],
            "isHairpin": pt["is_hairpin"],
        })

    data = {
        "name": "Mt. Akina Downhill (秋名山 下坡)",
        "totalLength": round(samples[-1]["s"], 2),
        "roadHalfWidth": ROAD_HALF_WIDTH,
        "gutterWidth": GUTTER_WIDTH,
        "gutterDepth": GUTTER_DEPTH,
        "guardrailOffset": GUARDRAIL_OFFSET,
        "startS": 16.0,
        "finishS": round(samples[-18]["s"], 2),
        "lamps": lamp_positions,
        "points": points_out,
    }
    with open(JSON_OUT, "w", encoding="utf-8") as f:
        json.dump(data, f, separators=(",", ":"))
    print(f"[Akina] Exported physics track data: {JSON_OUT} ({len(points_out)} pts, {len(lamp_positions)} lamps)")


def build_akina():
    clear_scene()
    asphalt_tex = os.path.join(TEX_DIR, "touge_asphalt.png")
    banner_tex = os.path.join(TEX_DIR, "akina_banner.png")

    mats = {
        "asphalt": make_material("Mat_TougeAsphalt", color=(0.14, 0.145, 0.16, 1.0), roughness=0.78, image_path=asphalt_tex),
        "concrete": make_material("Mat_GutterConcrete", color=(0.26, 0.27, 0.28, 1.0), roughness=0.88),
        "cliff": make_material("Mat_MountainCliff", color=(0.075, 0.088, 0.078, 1.0), roughness=0.95),
        "guardrail": make_material("Mat_Guardrail", color=(0.76, 0.78, 0.80, 1.0), metallic=0.65, roughness=0.38),
        "post_steel": make_material("Mat_PostSteel", color=(0.25, 0.27, 0.30, 1.0), metallic=0.75, roughness=0.45),
        "sodium_lamp": make_material("Mat_SodiumLamp", color=(1.0, 0.78, 0.35, 1.0), roughness=0.2, emission=(1.0, 0.72, 0.24, 1.0), emission_strength=8.0),
        "chevron_yellow": make_material("Mat_ChevronSign", color=(0.98, 0.82, 0.08, 1.0), roughness=0.25, emission=(0.98, 0.78, 0.05, 1.0), emission_strength=1.4),
        "tree_trunk": make_material("Mat_TreeTrunk", color=(0.12, 0.08, 0.055, 1.0), roughness=0.92),
        "tree_foliage": make_material("Mat_TreeFoliage", color=(0.035, 0.078, 0.048, 1.0), roughness=0.90),
        "akina_banner": make_material("Mat_AkinaBanner", color=(1, 1, 1, 1), roughness=0.3, emission=(0.95, 0.92, 0.88, 1.0), emission_strength=0.45, image_path=banner_tex),
    }

    samples = generate_akina_spline()
    build_road_and_gutters(samples, mats)
    build_guardrails(samples, mats)
    lamp_positions = build_touge_props(samples, mats)
    export_track_json(samples, lamp_positions)

    # Save .blend source file
    bpy.ops.wm.save_as_mainfile(filepath=BLEND_OUT)
    print(f"[Akina] Saved Blender source: {BLEND_OUT}")

    # Export .glb for Three.js
    bpy.ops.export_scene.gltf(
        filepath=GLB_OUT,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
        export_texcoords=True,
        export_normals=True,
    )
    print(f"[Akina] Exported glTF GLB: {GLB_OUT}")


if __name__ == "__main__":
    build_akina()
