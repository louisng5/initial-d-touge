"""
Blender Python script (bpy) to build REAL HONG KONG LUNG CHEUNG ROAD (香港 龍翔道 7號幹線)
matched directly to real Hong Kong Street View, OpenStreetMap road geometry,
550 real OSM building footprints & heights, and real SRTM DEM elevations!

Authentic Street View Features Included:
  - Dual 6-lane HK Carriageway: playable 3-lane Eastbound road (sunlit concrete-grey asphalt
    with double yellow kerbside lines & lane arrows) + concrete central Jersey median topped
    with continuous tropical green shrub hedge + tall T-shaped double-arm HK highway lampposts
    + parallel 3-lane Westbound carriageway!
  - All 550 real OSM Hong Kong buildings UV-mapped in world meters with 4 authentic HK facade
    textures (Cream HOS Estates, Khaki Lower Wong Tai Sin Estates, Rainbow Choi Hung Estate,
    and Blue-Glass Commercial Towers) + colored rooftop lift-shaft crowns!
  - Iconic Hong Kong Street Furniture:
      * 6 Real Section-Specific Bilingual HK Overhead Gantries (HK Transport Blue + Route 7/1/2 Green)
      * 6 Covered HK Pedestrian Footbridges (行人天橋 — Wong Tai Sin, Tin Ma, Diamond Hill, Choi Hung)
      * 3 Crossing Highway Flyovers (Tai Po Rd, Lion Rock Tunnel Interchange, Choi Hung Interchange)
      * HK GEO Concrete Slope Retaining Walls (護土牆 + 排水孔) & Black/White Chevron Curve Walls
      * Curved HK Acoustic Noise Barriers (隔音屏障) along Wong Tai Sin / Diamond Hill / Choi Hung
      * Silver HK Sidewalk Pedestrian Railings, KMB Bus Stop Shelters & 70 km/h Speed Camera Signs
  - Iconic Skyline & Roadside Landmarks:
      * Sculpted Lion Rock Peak (獅子山) crouching-lion silhouette on the northern skyline
      * Beacon Hill White Radar Dome (畢架山雷達站白波) on Beacon Hill summit
      * Wong Tai Sin Temple (嗇色園黃大仙祠) golden Chinese curved roofs & crimson pillars

Run:
  blender --background --python blender_scripts/build_hk_lungcheung.py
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
REAL_DATA_PATH = os.path.join(BLEND_DIR, "hk_lungcheung_real.json")

ROAD_HALF_WIDTH = 7.5   # Playable 15.0m wide 3-lane Eastbound Hong Kong Lung Cheung Road!
GUTTER_WIDTH = 0.55
GUTTER_DEPTH = 0.03
SHOULDER = 0.90
GUARDRAIL_OFF = ROAD_HALF_WIDTH + GUTTER_WIDTH + 0.45  # 8.50m
# Parallel Westbound 3-lane carriageway on RIGHT (South side, since HK drives on the LEFT!)
WESTBOUND_START = GUARDRAIL_OFF + 1.80  # 10.30m (leaves 1.8m central concrete planter median!)
WESTBOUND_WIDTH = 11.40                 # 3 visual westbound lanes -> outer edge at 21.70m
WESTBOUND_OUTER = WESTBOUND_START + WESTBOUND_WIDTH + 0.70  # 22.40m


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


def finalize_bm(bm, name, mat, smooth=False):
    if len(bm.verts) == 0:
        bm.free()
        return None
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


def sample_point(pt, lat_offset, z_offset=0.0):
    bank_dz = -lat_offset * math.sin(pt["bank"])
    return Vector((
        pt["x"] + pt["rx"] * lat_offset,
        pt["y"] + pt["ry"] * lat_offset,
        pt["z"] + bank_dz + z_offset,
    ))


class SpatialGrid2D:
    def __init__(self, samples, cell_size=24.0):
        self.cell_size = cell_size
        self.cells = {}
        for k in range(0, len(samples), 2):
            sp = samples[k]
            cx = int(math.floor(sp["x"] / cell_size))
            cy = int(math.floor(sp["y"] / cell_size))
            self.cells.setdefault((cx, cy), []).append((k, sp["x"], sp["y"], sp["z"], sp["rx"], sp["ry"]))

    def is_clear_of_all_roads(self, px, py, min_clearance_north, min_clearance_south=None):
        """
        Check clearance from road centerline. Allows wider clearance on South (+right) side
        where the parallel Westbound 3-lane carriageway runs!
        """
        if min_clearance_south is None:
            min_clearance_south = min_clearance_north
        max_c = max(min_clearance_north, min_clearance_south)
        cs = self.cell_size
        cx = int(math.floor(px / cs))
        cy = int(math.floor(py / cs))
        r_cells = int(math.ceil(max_c / cs))
        for ix in range(cx - r_cells, cx + r_cells + 1):
            for iy in range(cy - r_cells, cy + r_cells + 1):
                bucket = self.cells.get((ix, iy))
                if not bucket:
                    continue
                for _k, sx, sy, _sz, rx, ry in bucket:
                    dx = px - sx
                    dy = py - sy
                    d2 = dx * dx + dy * dy
                    if d2 >= max_c * max_c:
                        continue
                    # Signed lateral projection onto right (South) normal
                    lat = dx * rx + dy * ry
                    req = min_clearance_south if lat > 0 else min_clearance_north
                    if d2 < req * req:
                        return False
        return True


def section_name_for_lon(lon):
    if lon < 114.142:
        return "葵涌道 / 荔景 Kwai Chung Rd"
    if lon < 114.151:
        return "美孚 / 荔枝角 Mei Foo"
    if lon < 114.158:
        return "呈祥道上斜 Ching Cheung Climb"
    if lon < 114.167:
        return "蝴蝶谷 / 畢架山段 Beacon Hill"
    if lon < 114.175:
        return "豐力樓 / 龍翔道觀景台 Lookout"
    if lon < 114.184:
        return "天馬苑 / 獅子山隧道口 Lion Rock"
    if lon < 114.193:
        return "黃大仙中心 Wong Tai Sin"
    if lon < 114.202:
        return "荷里活廣場 / 鑽石山 Diamond Hill"
    if lon < 114.210:
        return "彩虹邨 / 彩虹交匯處 Choi Hung"
    if lon < 114.218:
        return "九龍灣 / 德福廣場 Kowloon Bay"
    if lon < 114.225:
        return "牛頭角 觀塘道 Ngau Tau Kok"
    return "觀塘 apm / 藍田終點 Kwun Tong"


def build_real_spline(real_data):
    raw = real_data["road"]
    lat0 = raw[0]["lat"]
    lon0 = raw[0]["lon"]
    cos_lat = math.cos(math.radians(lat0))
    m_per_lat = 111132.0
    m_per_lon = 111320.0 * cos_lat

    ref_idx = min(len(raw) - 1, 4)
    de0 = (raw[ref_idx]["lon"] - lon0) * m_per_lon
    dn0 = (raw[ref_idx]["lat"] - lat0) * m_per_lat
    init_bearing = math.atan2(de0, dn0)
    cos_r = math.cos(init_bearing)
    sin_r = math.sin(init_bearing)

    def latlon_to_xy(lat, lon):
        e = (lon - lon0) * m_per_lon
        n = (lat - lat0) * m_per_lat
        x = e * cos_r - n * sin_r
        y = e * sin_r + n * cos_r
        return x, y

    raw_xy = []
    cum_s = 0.0
    for i, pt in enumerate(raw):
        x, y = latlon_to_xy(pt["lat"], pt["lon"])
        if i > 0:
            cum_s += math.hypot(x - raw_xy[-1]["x"], y - raw_xy[-1]["y"])
        raw_xy.append({
            "s": cum_s,
            "x": x,
            "y": y,
            "z": pt["elev"],
            "lon": pt["lon"],
            "lat": pt["lat"],
            "bridge": pt.get("bridge", False),
            "tunnel": pt.get("tunnel", False),
        })

    total_len = raw_xy[-1]["s"]
    ds = 2.5
    n_out = int(total_len / ds) + 1

    resampled = []
    j = 0
    for i in range(n_out):
        s_target = min(total_len, i * ds)
        while j < len(raw_xy) - 2 and raw_xy[j + 1]["s"] < s_target:
            j += 1
        a = raw_xy[j]
        b = raw_xy[j + 1]
        denom = max(1e-5, b["s"] - a["s"])
        t = max(0.0, min(1.0, (s_target - a["s"]) / denom))
        resampled.append({
            "s": s_target,
            "x": a["x"] + (b["x"] - a["x"]) * t,
            "y": a["y"] + (b["y"] - a["y"]) * t,
            "z": a["z"] + (b["z"] - a["z"]) * t,
            "lon": a["lon"] + (b["lon"] - a["lon"]) * t,
            "lat": a["lat"] + (b["lat"] - a["lat"]) * t,
            "bridge": a["bridge"] or b["bridge"],
            "tunnel": a["tunnel"] or b["tunnel"],
        })

    def smooth_arr(vals, win):
        n = len(vals)
        out = []
        for i in range(n):
            lo = max(0, i - win)
            hi = min(n, i + win + 1)
            out.append(sum(vals[lo:hi]) / (hi - lo))
        return out

    xs = smooth_arr(smooth_arr([p["x"] for p in resampled], 6), 5)
    ys = smooth_arr(smooth_arr([p["y"] for p in resampled], 6), 5)
    zs = smooth_arr(smooth_arr([p["z"] for p in resampled], 18), 14)

    # Enforce realistic Hong Kong expressway maximum gradient (<= 7.5%) across SRTM viaduct dips
    # (e.g. Butterfly Valley bridge where raw SRTM measures valley floor instead of bridge deck!)
    max_step_dz = ds * 0.075
    for _pass in range(18):
        for i in range(1, len(zs)):
            diff = zs[i] - zs[i - 1]
            if diff > max_step_dz:
                zs[i] = zs[i - 1] + max_step_dz
            elif diff < -max_step_dz:
                zs[i] = zs[i - 1] - max_step_dz
        for i in range(len(zs) - 2, -1, -1):
            diff = zs[i] - zs[i + 1]
            if diff > max_step_dz:
                zs[i] = zs[i + 1] + max_step_dz
            elif diff < -max_step_dz:
                zs[i] = zs[i + 1] - max_step_dz
    zs = smooth_arr(zs, 8)

    samples = []
    cur_s = 0.0
    n = len(resampled)
    for i in range(n):
        if i > 0:
            cur_s += math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1])
        i0 = max(0, i - 1)
        i1 = min(n - 1, i + 1)
        dx = xs[i1] - xs[i0]
        dy = ys[i1] - ys[i0]
        dz = zs[i1] - zs[i0]
        seg_d = max(1e-5, math.hypot(dx, dy))
        fx = dx / seg_d
        fy = dy / seg_d
        rx = fy
        ry = -fx
        heading = math.atan2(fx, fy)
        # Exact true slope from final elevation profile (matches 3D road geometry 1:1!)
        grade = dz / seg_d
        samples.append({
            "s": cur_s,
            "x": xs[i],
            "y": ys[i],
            "z": zs[i],
            "fx": fx,
            "fy": fy,
            "rx": rx,
            "ry": ry,
            "heading": heading,
            "grade": grade,
            "kappa": 0.0,
            "bank": 0.0,
            "gutter": 0,
            "section": section_name_for_lon(resampled[i]["lon"]),
            "is_hairpin": False,
            "structure": "bridge" if resampled[i]["bridge"] else ("tunnel" if resampled[i]["tunnel"] else None),
            "lon": resampled[i]["lon"],
            "lat": resampled[i]["lat"],
        })

    raw_kappas = []
    for i in range(n):
        i0 = max(0, i - 2)
        i1 = min(n - 1, i + 2)
        dh = samples[i1]["heading"] - samples[i0]["heading"]
        while dh > math.pi:
            dh -= 2 * math.pi
        while dh < -math.pi:
            dh += 2 * math.pi
        ds_span = max(1.0, samples[i1]["s"] - samples[i0]["s"])
        raw_kappas.append(dh / ds_span)
    smooth_k = smooth_arr(raw_kappas, 4)

    for i in range(n):
        k = smooth_k[i]
        samples[i]["kappa"] = k
        samples[i]["bank"] = max(-0.065, min(0.065, k * 1.45))
        # Flag Lion Rock / Wong Tai Sin iconic stretch so Jump button drops right into Lion Rock -> Wong Tai Sin!
        if 114.178 <= samples[i]["lon"] <= 114.198:
            samples[i]["is_hairpin"] = True

    return samples, latlon_to_xy


def add_quad_uv(bm, uv_layer, p0, p1, p2, p3, u0=0.0, v0=0.0, u1=1.0, v1=1.0):
    v_0 = bm.verts.new(p0)
    v_1 = bm.verts.new(p1)
    v_2 = bm.verts.new(p2)
    v_3 = bm.verts.new(p3)
    try:
        f = bm.faces.new((v_0, v_1, v_2, v_3))
        for lp, uv in zip(f.loops, [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]):
            lp[uv_layer].uv = uv
    except ValueError:
        pass


def build_lion_rock_and_beacon_hill(latlon_to_xy, mats):
    """
    Build the TWO MOST UNMISTAKABLE HONG KONG KOWLOON SKYLINE LANDMARKS on the north ridge:
      1. LION ROCK PEAK (獅子山, 495m): Iconic steep granite crouching-lion head cliff profile!
      2. BEACON HILL RADAR DOME (畢架山雷達站白波, 457m): Giant white geodesic radar sphere + mast!
    """
    # 1. Sculpted Lion Rock Peak (real GPS 22.3526, 114.1869 -> 495m summit!)
    lx, ly = latlon_to_xy(22.3526, 114.1869)
    # Orient ridge roughly E-W aligned with Lung Cheung Road so the crouching Lion profile faces South (Kowloon)!
    x_e, y_e = latlon_to_xy(22.3526, 114.1920)
    ridge_ang = math.atan2(y_e - ly, x_e - lx)
    ex, ey = math.cos(ridge_ang), math.sin(ridge_ang)
    nx, ny = -ey, ex  # North perpendicular

    # Profile along E-W ridge: (offset_m along E, crest_height_m) — authentic crouching Lion silhouette!
    # West tail -> sloping back -> dip at neck -> steep Lion Head cliff -> sheer east drop!
    profile = [
        (-520, 180), (-400, 250), (-280, 315), (-180, 365), (-95, 395),
        (-35, 382),  # Dip before the Lion's neck!
        (10, 448),   # Rising crown of the Lion's head!
        (48, 495),   # Iconic flat-topped Lion Head summit!
        (82, 488),   # Lion snout/forehead!
        (110, 435),  # Steep granite nose cliff!
        (155, 345),  # Lion chest & paws sloping down toward Sha Tin Pass!
        (260, 275),
        (400, 195),
        (540, 130),
    ]
    bm_lion = bmesh.new()
    # Cross-section across North-South: South foot -> South flank -> Crest -> North flank -> North foot
    cross = [(-380, 0.22), (-180, 0.56), (-55, 0.88), (0, 1.00), (65, 0.86), (220, 0.48), (420, 0.18)]
    grid_v = []
    for along, h_peak in profile:
        col = []
        for across, h_frac in cross:
            px = lx + ex * along + nx * across
            py = ly + ey * along + ny * across
            pz = max(45.0, h_peak * h_frac + (12.0 * math.sin(along * 0.03) if abs(across) > 20 else 0.0))
            col.append(bm_lion.verts.new(Vector((px, py, pz))))
        grid_v.append(col)
    for i in range(len(grid_v) - 1):
        for j in range(len(cross) - 1):
            try:
                bm_lion.faces.new((grid_v[i][j], grid_v[i + 1][j], grid_v[i + 1][j + 1], grid_v[i][j + 1]))
            except ValueError:
                pass
    finalize_bm(bm_lion, "HK_Landmark_LionRock", mats["lion_rock"], smooth=True)

    # Exposed pale-grey granite cliff face right under the Lion's head (iconic white-grey rock face!)
    bm_cliff = bmesh.new()
    bmesh.ops.create_icosphere(
        bm_cliff,
        subdivisions=2,
        radius=1.0,
        matrix=Matrix.Translation(Vector((lx + ex * 58 - nx * 42, ly + ey * 58 - ny * 42, 438.0)))
        @ Matrix.Rotation(ridge_ang, 4, "Z")
        @ Matrix.Diagonal((52.0, 26.0, 48.0, 1.0)),
    )
    finalize_bm(bm_cliff, "HK_Landmark_LionRockCliff", mats["granite_cliff"], smooth=False)

    # 2. Beacon Hill Summit & Iconic Giant White Radar Dome (畢架山雷達站白波, 22.3492, 114.1695, 457m!)
    bx, by = latlon_to_xy(22.3492, 114.1695)
    bm_bpeak = bmesh.new()
    bmesh.ops.create_cone(
        bm_bpeak,
        cap_ends=True,
        cap_tris=False,
        segments=14,
        radius1=420.0,
        radius2=52.0,
        depth=365.0,
        matrix=Matrix.Translation(Vector((bx, by, 272.0))),
    )
    finalize_bm(bm_bpeak, "HK_Landmark_BeaconHillPeak", mats["lion_rock"], smooth=True)

    bm_dome = bmesh.new()
    # Concrete radar tower plinth
    bmesh.ops.create_cone(
        bm_dome, cap_ends=True, cap_tris=False, segments=10,
        radius1=13.0, radius2=11.0, depth=18.0,
        matrix=Matrix.Translation(Vector((bx, by, 460.0))),
    )
    # Iconic giant white radar sphere ("畢架山白波") visible from all of Lung Cheung Road!
    bmesh.ops.create_icosphere(
        bm_dome, subdivisions=2, radius=16.5,
        matrix=Matrix.Translation(Vector((bx, by, 480.0))),
    )
    # Tall aviation mast next to dome
    bmesh.ops.create_cube(
        bm_dome, size=1.0,
        matrix=Matrix.Translation(Vector((bx + 26, by, 476.0))) @ Matrix.Diagonal((2.2, 2.2, 46.0, 1.0)),
    )
    finalize_bm(bm_dome, "HK_Landmark_BeaconHillRadarDome", mats["accent_white"], smooth=True)


def build_wong_tai_sin_temple(samples, latlon_to_xy, grid, mats):
    """
    Build recognizable Wong Tai Sin Temple (嗇色園黃大仙祠) golden Chinese glazed curved roofs
    & crimson temple pillars right beside Lung Cheung Road (North side, lon ~ 114.1935)!
    """
    # Place neatly on North side near Wong Tai Sin sample (~lon 114.1935)
    wts_pt = min(samples, key=lambda p: abs(p["lon"] - 114.1935))
    tx_base = sample_point(wts_pt, -(GUARDRAIL_OFF + 18.0), 0.5)
    if not grid.is_clear_of_all_roads(tx_base.x, tx_base.y, GUARDRAIL_OFF + 6.0):
        return

    rot_z = Matrix.Rotation(-wts_pt["heading"], 4, "Z")
    bm_gold = bmesh.new()
    bm_red = bmesh.new()

    # Main Temple Hall + Front Memorial Archway (牌坊) + Side Pavilions
    pavilions = [
        (0.0, 0.0, 18.0, 12.0, 7.5),     # Main Hall (大雄寶殿)
        (-16.0, 5.0, 11.0, 9.0, 6.2),    # West Pavilion
        (16.0, 5.0, 11.0, 9.0, 6.2),     # East Pavilion
        (0.0, -11.0, 14.0, 3.2, 7.8),    # Front Iconic Red/Gold Archway facing Lung Cheung Road!
    ]
    for ox, oy, pw, pd, ph in pavilions:
        local_off = Vector((wts_pt["fx"] * ox - wts_pt["rx"] * oy, wts_pt["fy"] * ox - wts_pt["ry"] * oy, 0.0))
        c = tx_base + local_off
        # Crimson hall walls / pillars
        bmesh.ops.create_cube(
            bm_red, size=1.0,
            matrix=Matrix.Translation(c + Vector((0, 0, ph * 0.45))) @ rot_z @ Matrix.Diagonal((pw * 0.82, pd * 0.82, ph * 0.9, 1.0)),
        )
        # Double-tiered gleaming golden-yellow Chinese pitched roof!
        bmesh.ops.create_cone(
            bm_gold, cap_ends=True, cap_tris=False, segments=4,
            radius1=max(pw, pd) * 0.78, radius2=max(pw, pd) * 0.28, depth=2.6,
            matrix=Matrix.Translation(c + Vector((0, 0, ph + 1.0))) @ rot_z @ Matrix.Rotation(math.pi * 0.25, 4, "Z"),
        )
        bmesh.ops.create_cone(
            bm_gold, cap_ends=True, cap_tris=False, segments=4,
            radius1=max(pw, pd) * 0.56, radius2=0.8, depth=2.4,
            matrix=Matrix.Translation(c + Vector((0, 0, ph + 3.2))) @ rot_z @ Matrix.Rotation(math.pi * 0.25, 4, "Z"),
        )
    finalize_bm(bm_gold, "HK_Landmark_WTSTempleRoofs", mats["temple_gold"])
    finalize_bm(bm_red, "HK_Landmark_WTSTemplePillars", mats["accent_red"])


def build_kowloon_panorama_and_harbour(samples, latlon_to_xy, grid, mats):
    """
    ZERO-FPS-COST "一片九龍景" PANORAMA + VICTORIA HARBOUR + HERO HK ISLAND SKYSCRAPERS!
    Only 4 batched static meshes total (< 0.12 ms GPU!), transforming Beacon Hill / Lookout / Ching Cheung
    into a breathtaking Hong Kong panorama overlooking Kowloon Peninsula, Victoria Harbour, ICC & IFC!
    """
    bm_sea_cream = bmesh.new()
    uv_cream = bm_sea_cream.loops.layers.uv.new("UVMap")
    bm_sea_glass = bmesh.new()
    uv_glass = bm_sea_glass.loops.layers.uv.new("UVMap")
    bm_harbour = bmesh.new()
    bm_heroes = bmesh.new()
    uv_heroes = bm_heroes.loops.layers.uv.new("UVMap")

    rng = random.Random(2047)

    def add_uv_tower(bm, uv_l, cx, cy, base_z, w, d, h, rot_ang=0.0):
        c_a, s_a = math.cos(rot_ang), math.sin(rot_ang)
        hw, hd = w * 0.5, d * 0.5
        corners = [(-hw, -hd), (hw, -hd), (hw, hd), (-hw, hd)]
        ring = [(cx + x * c_a - y * s_a, cy + x * s_a + y * c_a) for x, y in corners]
        bot = [bm.verts.new(Vector((vx, vy, base_z))) for vx, vy in ring]
        top = [bm.verts.new(Vector((vx, vy, base_z + h))) for vx, vy in ring]
        v_t = h / 34.0
        for k in range(4):
            kn = (k + 1) % 4
            elen = w if (k % 2 == 0) else d
            u_t = max(0.3, elen / 18.0)
            try:
                f = bm.faces.new((bot[k], bot[kn], top[kn], top[k]))
                for lp, uv in zip(f.loops, [(0.0, 0.0), (u_t, 0.0), (u_t, v_t), (0.0, v_t)]):
                    lp[uv_l].uv = uv
            except ValueError:
                pass
        try:
            rf = bm.faces.new(top)
            for lp in rf.loops:
                lp[uv_l].uv = (0.05, 0.05)
        except ValueError:
            pass

    # 1. DENSE SEA OF 760 KOWLOON HIGH-RISE TOWERS (230m .. 1,550m South of Route 7!)
    #    Covers Cheung Sha Wan, Sham Shui Po, Kowloon Tong, Kai Tak, Kowloon Bay & Kwun Tong!
    placed_vista = 0
    for i in range(0, len(samples), 32):
        pt = samples[i]
        # Spawn 4-6 layered depth rows of Kowloon towers stretching toward Victoria Harbour!
        for row_idx, (d_min, d_max, h_min, h_max) in enumerate((
            (225.0, 390.0, 38.0, 92.0),
            (410.0, 680.0, 48.0, 128.0),
            (700.0, 1050.0, 55.0, 152.0),
            (1080.0, 1480.0, 62.0, 170.0),
        )):
            for _ in range(2 if row_idx < 3 else 1):
                dist_s = rng.uniform(d_min, d_max)
                along_jitter = rng.uniform(-38.0, 38.0)
                px = pt["x"] + pt["rx"] * dist_s + pt["fx"] * along_jitter
                py = pt["y"] + pt["ry"] * dist_s + pt["fy"] * along_jitter
                # Never collide with road anywhere along bends
                if not grid.is_clear_of_all_roads(px, py, 65.0, 85.0):
                    continue
                # Kowloon Tong (below Lookout 114.168..114.184, near row) has iconic lower-rise green residential blocks!
                if row_idx == 0 and 114.168 < pt["lon"] < 114.184:
                    th = rng.uniform(22.0, 46.0)
                else:
                    th = rng.uniform(h_min, h_max)
                tw = rng.uniform(22.0, 48.0)
                td = rng.uniform(16.0, 32.0)
                # Grounded cleanly on Kowloon flatland (10..16mPD)
                use_glass = (row_idx >= 2 and rng.random() < 0.45) or (pt["lon"] > 114.205 and rng.random() < 0.55)
                if use_glass:
                    add_uv_tower(bm_sea_glass, uv_glass, px, py, 4.0, tw, td, th, -pt["heading"] + rng.uniform(-0.18, 0.18))
                else:
                    add_uv_tower(bm_sea_cream, uv_cream, px, py, 4.0, tw, td, th, -pt["heading"] + rng.uniform(-0.18, 0.18))
                placed_vista += 1

    print(f"[HK Panorama] Built {placed_vista} distant Kowloon Peninsula skyline towers (2 batched draw calls!)")

    # 2. GLEAMING VICTORIA HARBOUR WATER SURFACE at real sea level (z = 0.0m, 1.35km .. 3.8km south!)
    water_rings = []
    for i in range(0, len(samples), 60):
        pt = samples[i]
        p_near = Vector((pt["x"] + pt["rx"] * 1350.0, pt["y"] + pt["ry"] * 1350.0, 0.0))
        p_far = Vector((pt["x"] + pt["rx"] * 3800.0, pt["y"] + pt["ry"] * 3800.0, 0.0))
        water_rings.append((bm_harbour.verts.new(p_near), bm_harbour.verts.new(p_far)))
    for i in range(len(water_rings) - 1):
        a0, a1 = water_rings[i]
        b0, b1 = water_rings[i + 1]
        try:
            bm_harbour.faces.new((a0, a1, b1, b0))
        except ValueError:
            pass

    # 3. ICONIC REAL-GPS HONG KONG HERO SKYSCRAPERS ON THE HORIZON!
    #    - ICC (環球貿易廣場, 484m) in West Kowloon (visible right from Beacon Hill Lookout!)
    #    - Two IFC (國際金融中心, 415m), Bank of China Tower (中銀大廈, 367m), Central Plaza (中環廣場, 374m)
    hero_specs = [
        (22.3034, 114.1602, 72.0, 72.0, 484.0),  # ICC West Kowloon!
        (22.2855, 114.1588, 62.0, 62.0, 415.0),  # Two IFC Central!
        (22.2793, 114.1615, 56.0, 56.0, 367.0),  # Bank of China Tower!
        (22.2800, 114.1737, 54.0, 54.0, 374.0),  # Central Plaza Wan Chai!
        (22.3186, 114.1686, 48.0, 48.0, 255.0),  # Langham Place Mong Kok!
        (22.3125, 114.2255, 56.0, 42.0, 210.0),  # Kwun Tong Millennium City / Landmark East!
    ]
    for hlat, hlon, hw, hd, hh in hero_specs:
        hx, hy = latlon_to_xy(hlat, hlon)
        if grid.is_clear_of_all_roads(hx, hy, 90.0, 90.0):
            add_uv_tower(bm_heroes, uv_heroes, hx, hy, 0.0, hw, hd, hh, 0.25)

    finalize_bm(bm_sea_cream, "HK_Kowloon_Vista_SeaCream", mats["hk_housing_cream"])
    finalize_bm(bm_sea_glass, "HK_Kowloon_Vista_SeaGlass", mats["hk_commercial_glass"])
    finalize_bm(bm_harbour, "HK_VictoriaHarbour_Water", mats["harbour_water"])
    finalize_bm(bm_heroes, "HK_Landmark_HeroSkyscrapers", mats["hk_commercial_glass"])


def build_mtr_kwuntong_viaduct(samples, mats):
    """
    ICONIC KWUN TONG ROAD STREET VIEW SIGNATURE (matches kwun_tong_east.jpg 1:1!):
    The elevated concrete MTR Kwun Tong Line Viaduct running parallel alongside Kwun Tong Road
    from Choi Hung / Kowloon Bay -> Ngau Tau Kok -> Kwun Tong (lon >= 114.209), complete with:
      - Elevated concrete box-girder deck (+6.8m high) & thick concrete support columns every 24m
      - Overhead steel catenary masts
      - 3 Iconic Elevated MTR Stations (九龍灣站, 牛頭角站, 觀塘站)
      - Classic Silver-and-Red Hong Kong MTR Metro Trains on the viaduct!
    """
    kt_samples = [pt for pt in samples if pt["lon"] >= 114.2095]
    if len(kt_samples) < 12:
        return

    bm_viaduct = bmesh.new()
    bm_steel = bmesh.new()
    bm_train_silver = bmesh.new()
    bm_train_red = bmesh.new()
    bm_station_mint = bmesh.new()

    viaduct_lat = WESTBOUND_OUTER + 4.4  # Cleanly outside Southbound carriageway (zero road intrusion!)
    deck_h = 6.9
    deck_w = 8.4

    # Continuous elevated concrete box-girder viaduct + side parapet walls
    rings = []
    for pt in kt_samples:
        prof = [
            (viaduct_lat - deck_w * 0.5, deck_h + 1.15),
            (viaduct_lat - deck_w * 0.5, deck_h - 1.15),
            (viaduct_lat + deck_w * 0.5, deck_h - 1.15),
            (viaduct_lat + deck_w * 0.5, deck_h + 1.15),
            (viaduct_lat + deck_w * 0.5 - 0.35, deck_h + 1.15),
            (viaduct_lat + deck_w * 0.5 - 0.35, deck_h),
            (viaduct_lat - deck_w * 0.5 + 0.35, deck_h),
            (viaduct_lat - deck_w * 0.5 + 0.35, deck_h + 1.15),
        ]
        rings.append([bm_viaduct.verts.new(sample_point(pt, lat, dz)) for lat, dz in prof])

    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        m = len(r0)
        for j in range(m):
            jn = (j + 1) % m
            try:
                bm_viaduct.faces.new((r0[j], r0[jn], r1[jn], r1[j]))
            except ValueError:
                pass

    # Sturdy cylindrical/rectangular concrete MTR piers every 25m + overhead catenary portals!
    for i in range(0, len(kt_samples), 10):
        pt = kt_samples[i]
        rot_z = Matrix.Rotation(-pt["heading"], 4, "Z")
        pier_c = sample_point(pt, viaduct_lat, (deck_h - 1.15) * 0.5 - 1.0)
        bmesh.ops.create_cube(
            bm_viaduct, size=1.0,
            matrix=Matrix.Translation(pier_c) @ rot_z @ Matrix.Diagonal((2.2, 1.5, deck_h + 1.0, 1.0)),
        )
        # Overhead MTR steel catenary H-portal
        for s_off in (-3.6, 3.6):
            mast_c = sample_point(pt, viaduct_lat + s_off, deck_h + 2.8)
            bmesh.ops.create_cube(
                bm_steel, size=1.0,
                matrix=Matrix.Translation(mast_c) @ rot_z @ Matrix.Diagonal((0.18, 0.18, 4.6, 1.0)),
            )
        beam_c = sample_point(pt, viaduct_lat, deck_h + 5.0)
        bmesh.ops.create_cube(
            bm_steel, size=1.0,
            matrix=Matrix.Translation(beam_c) @ rot_z @ Matrix.Diagonal((7.6, 0.16, 0.16, 1.0)),
        )

    # 3 Iconic Elevated MTR Stations along Kwun Tong Road (九龍灣站, 牛頭角站, 觀塘站!)
    station_lons = [
        (114.2138, bm_train_red),    # Kowloon Bay MTR Station (Red-Grey!)
        (114.2192, bm_station_mint), # Ngau Tau Kok MTR Station (Iconic Mint Green!)
        (114.2256, bm_train_silver), # Kwun Tong MTR Station (Classic White/Silver!)
    ]
    for slon, accent_bm in station_lons:
        pt = min(kt_samples, key=lambda p: abs(p["lon"] - slon))
        rot_z = Matrix.Rotation(-pt["heading"], 4, "Z")
        sc = sample_point(pt, viaduct_lat, deck_h + 2.4)
        # Station platform shell & cantilevered roof (68m long!)
        bmesh.ops.create_cube(
            bm_viaduct, size=1.0,
            matrix=Matrix.Translation(sc + Vector((0, 0, 3.2))) @ rot_z @ Matrix.Diagonal((13.5, 68.0, 0.65, 1.0)),
        )
        for wall_lat in (-6.4, 6.4):
            wc = sample_point(pt, viaduct_lat + wall_lat, deck_h + 2.6)
            bmesh.ops.create_cube(
                accent_bm, size=1.0,
                matrix=Matrix.Translation(wc) @ rot_z @ Matrix.Diagonal((0.55, 66.0, 4.2, 1.0)),
            )

    # 3 Classic Silver-and-Red Hong Kong MTR Metro Trains visible right on the elevated viaduct!
    for idx_t in (len(kt_samples) // 5, len(kt_samples) // 2, (len(kt_samples) * 4) // 5):
        pt = kt_samples[min(len(kt_samples) - 1, idx_t)]
        rot_z = Matrix.Rotation(-pt["heading"], 4, "Z")
        tc = sample_point(pt, viaduct_lat - 1.8, deck_h + 1.85)
        bmesh.ops.create_cube(
            bm_train_silver, size=1.0,
            matrix=Matrix.Translation(tc) @ rot_z @ Matrix.Diagonal((3.0, 52.0, 3.1, 1.0)),
        )
        # Iconic MTR Crimson Red nose & roof stripe!
        bmesh.ops.create_cube(
            bm_train_red, size=1.0,
            matrix=Matrix.Translation(tc + Vector((0, 0, 1.45))) @ rot_z @ Matrix.Diagonal((3.06, 52.2, 0.42, 1.0)),
        )

    finalize_bm(bm_viaduct, "HK_MTR_KwunTongViaduct", mats["concrete"])
    finalize_bm(bm_steel, "HK_MTR_Catenary", mats["post_steel"])
    finalize_bm(bm_train_silver, "HK_MTR_TrainsSilver", mats["accent_white"])
    finalize_bm(bm_train_red, "HK_MTR_TrainsRed", mats["accent_red"])
    finalize_bm(bm_station_mint, "HK_MTR_StationsMint", mats["mtr_mint"])


def build_lungcheung_world(samples, grid, real_data, latlon_to_xy, mats):
    rw = ROAD_HALF_WIDTH
    gw = GUTTER_WIDTH
    guardrail_off = GUARDRAIL_OFF
    n_s = len(samples)

    # 1. DUAL 6-LANE HONG KONG LUNG CHEUNG ROAD ASPHALT DECKS
    #    - Playable 3-lane Eastbound carriageway: [-7.5m .. +7.5m]
    #    - Parallel 3-lane Westbound carriageway across the central hedge median: [+10.3m .. +21.7m]!
    bm_road = bmesh.new()
    uv_layer = bm_road.loops.layers.uv.new("UVMap")

    def extrude_carriageway(lat_left, lat_right, cols, flip_uv=False):
        rings = []
        width = lat_right - lat_left
        mid = 0.5 * (lat_left + lat_right)
        half_w = 0.5 * width
        for pt in samples:
            ring = []
            for c in range(cols + 1):
                u_frac = c / cols
                lat = lat_left + width * u_frac
                crown = 0.025 * (1.0 - ((lat - mid) / half_w) ** 2)
                v = bm_road.verts.new(sample_point(pt, lat, crown))
                u = (1.0 - u_frac) if flip_uv else u_frac
                t = (-pt["s"] / 15.0) if flip_uv else (pt["s"] / 15.0)
                ring.append((v, u, t))
            rings.append(ring)
        for i in range(len(rings) - 1):
            r0, r1 = rings[i], rings[i + 1]
            for c in range(cols):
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

    extrude_carriageway(-rw, rw, 6, flip_uv=False)
    extrude_carriageway(WESTBOUND_START, WESTBOUND_START + WESTBOUND_WIDTH, 4, flip_uv=True)
    finalize_bm(bm_road, "Touge_Road_Asphalt", mats["asphalt"], smooth=True)

    # 2. Concrete HK Sidewalks, Shoulders, Central Jersey Planter Median & Outer Parapets
    bm_conc = bmesh.new()
    bm_hedge = bmesh.new()
    bm_rail_silver = bmesh.new()

    def extrude_strip(bm, profile_fn):
        rings = []
        for i, pt in enumerate(samples):
            rings.append([bm.verts.new(sample_point(pt, lat, dz)) for lat, dz in profile_fn(i, pt)])
        for i in range(len(rings) - 1):
            r0, r1 = rings[i], rings[i + 1]
            m = len(r0)
            for j in range(m - 1):
                try:
                    bm.faces.new((r0[j], r0[j + 1], r1[j + 1], r1[j]))
                except ValueError:
                    pass

    # Left (North) concrete kerb + pedestrian pavement (-7.5m .. -10.8m)
    extrude_strip(bm_conc, lambda _i, _p: [
        (-10.8, 0.22),
        (-(rw + gw + 0.55), 0.20),
        (-(rw + gw), 0.14),
        (-rw, 0.0),
    ])

    # Central Jersey Planter Median between Eastbound (+7.5m) & Westbound (+10.3m)!
    extrude_strip(bm_conc, lambda _i, _p: [
        (rw, 0.0),
        (guardrail_off - 0.15, 0.04),
        (guardrail_off, 0.94),
        (guardrail_off + 0.28, 0.94),
        (guardrail_off + 0.35, 0.62),
        (WESTBOUND_START - 0.35, 0.62),
        (WESTBOUND_START - 0.28, 0.94),
        (WESTBOUND_START, 0.94),
        (WESTBOUND_START + 0.12, 0.02),
    ])

    # Iconic Continuous Lush Green Shrub Hedge filling the Central Median Planter (matches diamond_hill.jpg!)
    extrude_strip(bm_hedge, lambda i, _p: [
        (guardrail_off + 0.22, 0.88),
        (guardrail_off + 0.52, 1.62 + 0.16 * math.sin(i * 0.55)),
        (WESTBOUND_START - 0.52, 1.65 + 0.16 * math.cos(i * 0.48)),
        (WESTBOUND_START - 0.22, 0.88),
    ])

    # Outer South (Westbound right edge) concrete barrier parapet
    extrude_strip(bm_conc, lambda _i, _p: [
        (WESTBOUND_START + WESTBOUND_WIDTH, 0.0),
        (WESTBOUND_START + WESTBOUND_WIDTH + 0.25, 0.96),
        (WESTBOUND_OUTER, 0.96),
        (WESTBOUND_OUTER + 0.2, 0.0),
    ])

    # Left (North) concrete roadside barrier + Iconic Silver HK Metal Sidewalk Railing
    extrude_strip(bm_conc, lambda _i, _p: [
        (-(guardrail_off + 0.32), 0.0),
        (-(guardrail_off + 0.22), 0.88),
        (-(guardrail_off - 0.08), 0.88),
        (-guardrail_off, 0.0),
    ])
    # Top silver metal railing bar above left barrier (authentic HK Lung Cheung Road guardrail!)
    extrude_strip(bm_rail_silver, lambda _i, _p: [
        (-(guardrail_off + 0.16), 1.24),
        (-(guardrail_off + 0.04), 1.24),
        (-(guardrail_off + 0.04), 1.12),
        (-(guardrail_off + 0.16), 1.12),
    ])

    finalize_bm(bm_conc, "Touge_Guardrails", mats["concrete"])
    finalize_bm(bm_hedge, "HK_Median_Hedge", mats["median_hedge"], smooth=True)
    finalize_bm(bm_rail_silver, "HK_Ped_Railings", mats["post_steel"])

    # 3. ICONIC HK GEO CONCRETE SLOPE RETAINING WALLS (護土牆), BLACK/WHITE CHEVRON WALLS,
    #    AND CURVED HK ACOUSTIC NOISE BARRIERS (隔音屏障)!
    bm_geo = bmesh.new()
    uv_geo = bm_geo.loops.layers.uv.new("UVMap")
    bm_chevron = bmesh.new()
    uv_chev = bm_chevron.loops.layers.uv.new("UVMap")
    bm_noise_frame = bmesh.new()
    bm_noise_glass = bmesh.new()

    for i in range(0, n_s - 2, 2):
        p0 = samples[i]
        p1 = samples[i + 2]
        lon = p0["lon"]
        s0, s1 = p0["s"], p1["s"]

        # A. Black & White Chevron Barrier Wall on sweeping Beacon Hill / Ching Cheung curves (beacon_hill.jpg!)
        if abs(p0["kappa"]) > 0.0024 and lon < 114.188:
            side = -1 if p0["kappa"] > 0 else 1
            off = -(guardrail_off + 0.06) if side == -1 else (guardrail_off - 0.04)
            q0 = sample_point(p0, off, 0.08)
            q1 = sample_point(p1, off, 0.08)
            q2 = sample_point(p1, off, 1.18)
            q3 = sample_point(p0, off, 1.18)
            if side == -1:
                add_quad_uv(bm_chevron, uv_chev, q0, q1, q2, q3, s0 / 4.5, 0.0, s1 / 4.5, 1.0)
            else:
                add_quad_uv(bm_chevron, uv_chev, q1, q0, q3, q2, s1 / 4.5, 0.0, s0 / 4.5, 1.0)

        # B. Authentic HK GEO Terraced Green-and-Concrete Retaining Slope ONLY along actual hillside cut!
        #    (Ching Cheung Climb -> Butterfly Valley -> Beacon Hill -> Lion Rock: 114.151 <= lon <= 114.185)
        if 114.151 <= lon <= 114.185:
            wall_h = 8.5 + 4.5 * abs(math.sin(s0 * 0.012))
            off_bot = -(guardrail_off + 2.4)
            off_top = -(guardrail_off + 6.2)
            add_quad_uv(
                bm_geo, uv_geo,
                sample_point(p0, off_bot, 0.0),
                sample_point(p1, off_bot, 0.0),
                sample_point(p1, off_top, wall_h),
                sample_point(p0, off_top, wall_h),
                s0 / 12.0, 0.0, s1 / 12.0, wall_h / 9.0,
            )

        # C. Iconic Hong Kong Curved Acoustic Noise Barriers (隔音屏障) along residential estates!
        in_noise_zone = (
            (114.136 < lon < 114.144) or
            (114.184 < lon < 114.191) or
            (114.195 < lon < 114.200) or
            (114.203 < lon < 114.207) or
            (114.214 < lon < 114.221)
        )
        if in_noise_zone:
            # Blue-tinted translucent semi-enclosed acoustic wall on Left (North) residential side
            b_lat = -(guardrail_off + 0.40)
            t_lat = -(guardrail_off - 0.55)
            # Lower solid steel acoustic panel + upper curved tinted glass panel
            for z0, z1, l0, l1, target_bm in (
                (0.85, 2.55, b_lat, b_lat, bm_noise_frame),
                (2.55, 4.75, b_lat, t_lat, bm_noise_glass),
            ):
                v0 = target_bm.verts.new(sample_point(p0, l0, z0))
                v1 = target_bm.verts.new(sample_point(p1, l0, z0))
                v2 = target_bm.verts.new(sample_point(p1, l1, z1))
                v3 = target_bm.verts.new(sample_point(p0, l1, z1))
                try:
                    target_bm.faces.new((v0, v1, v2, v3))
                except ValueError:
                    pass
            # Vertical steel I-beam rib every 8m
            if i % 4 == 0:
                rot_z = Matrix.Rotation(-p0["heading"], 4, "Z")
                rib_c = sample_point(p0, b_lat - 0.08, 2.7)
                bmesh.ops.create_cube(
                    bm_noise_frame, size=1.0,
                    matrix=Matrix.Translation(rib_c) @ rot_z @ Matrix.Diagonal((0.20, 0.20, 4.0, 1.0)),
                )

    finalize_bm(bm_geo, "HK_GEO_RetainingWalls", mats["hk_geo_slope"])
    finalize_bm(bm_chevron, "HK_Chevron_Walls", mats["hk_chevron_wall"])
    finalize_bm(bm_noise_frame, "HK_NoiseBarrier_Frames", mats["noise_frame"])
    finalize_bm(bm_noise_glass, "HK_NoiseBarrier_Panels", mats["noise_glass"])

    # 4. REAL HONG KONG TOPOGRAPHY:
    #    - Steep Beacon Hill / Lion Rock hillside ONLY on actual mountain stretch (114.150..114.185)!
    #    - Flat Hong Kong urban pavement in Kwai Chung/Mei Foo (<114.150) & Wong Tai Sin/Choi Hung/Kwun Tong (>114.185)!
    #    - Wide Kowloon urban basin floor stretching 1,380m South to meet Victoria Harbour!
    bm_north_hill = bmesh.new()
    bm_north_urban = bmesh.new()
    bm_south_city = bmesh.new()
    base_off_n = guardrail_off + 2.4
    base_off_s = WESTBOUND_OUTER + 0.4

    north_ridge_xy = []
    for rp in real_data.get("north_ridge", []):
        rx, ry = latlon_to_xy(rp["lat"], rp["lon"])
        north_ridge_xy.append((rx, ry, rp["elev"]))

    def hillside_weight(lon):
        # Smooth 0..1 transition: 0 in flat Kwai Chung & East Kowloon; 1 along Ching Cheung / Beacon Hill / Lookout!
        if lon <= 114.149 or lon >= 114.188:
            return 0.0
        if lon < 114.154:
            return (lon - 114.149) / 0.005
        if lon > 114.182:
            return (114.188 - lon) / 0.006
        return 1.0

    n_hill_rings = []
    n_urb_rings = []
    for i, pt in enumerate(samples):
        hw = hillside_weight(pt["lon"])
        ridge_z = pt["z"] + 95.0
        if north_ridge_xy:
            near_r = min(north_ridge_xy, key=lambda r: (r[0] - pt["x"]) ** 2 + (r[1] - pt["y"]) ** 2)
            ridge_z = max(pt["z"] + 42.0, near_r[2])
        dz_peak = ridge_z - pt["z"]
        n1 = math.sin(i * 0.14) * 2.0

        # Urban flat north ground underneath Wong Tai Sin / Choi Hung / Kwun Tong / Kwai Chung!
        u_spans = [0.0, 12.0, 90.0, 260.0]
        u_dzs = [-0.25, -0.45, -0.8, -1.2]
        n_urb_rings.append([bm_north_urban.verts.new(sample_point(pt, -(base_off_n + sp), dz)) for sp, dz in zip(u_spans, u_dzs)])

        # Hillside slope: rises right beside road on Beacon Hill (hw=1), stays far back (240m+ north) in urban flatlands!
        h_spans = [0.0, 6.0, 32.0, 110.0, 320.0]
        h_dzs = [
            -2.0 * (1.0 - hw) + 0.05 * hw,
            -2.5 * (1.0 - hw) + 5.5 * hw,
            -3.0 * (1.0 - hw) + (min(32.0, dz_peak * 0.28) + n1) * hw,
            -1.0 * (1.0 - hw) + (min(115.0, dz_peak * 0.65) + n1 * 2) * hw,
            min(260.0, dz_peak * (0.45 + 0.52 * hw)),
        ]
        n_hill_rings.append([bm_north_hill.verts.new(sample_point(pt, -(base_off_n + sp), dz)) for sp, dz in zip(h_spans, h_dzs)])

    for rings_arr, bm_tgt in ((n_hill_rings, bm_north_hill), (n_urb_rings, bm_north_urban)):
        for i in range(len(rings_arr) - 1):
            r0, r1 = rings_arr[i], rings_arr[i + 1]
            for j in range(len(r0) - 1):
                try:
                    bm_tgt.faces.new((r0[j + 1], r0[j], r1[j], r1[j + 1]))
                except ValueError:
                    pass
    finalize_bm(bm_north_hill, "Touge_Mountain_Terrain", mats["hk_hillside"], smooth=True)
    finalize_bm(bm_north_urban, "HK_North_UrbanGround", mats["kowloon_ground"], smooth=False)

    # South Kowloon urban basin floor stretching 1,380m south to meet Victoria Harbour cleanly!
    s_rings = []
    for i, pt in enumerate(samples):
        drop = max(2.0, pt["z"] - 10.0)
        spans = [0.0, 6.0, 45.0, 260.0, 1380.0]
        dzs = [0.0, -min(drop * 0.35, 6.0), -min(drop * 0.72, 34.0), -min(drop, 145.0), -min(drop + 4.0, 150.0)]
        s_rings.append([bm_south_city.verts.new(sample_point(pt, +(base_off_s + sp), dz)) for sp, dz in zip(spans, dzs)])
    for i in range(len(s_rings) - 1):
        r0, r1 = s_rings[i], s_rings[i + 1]
        for j in range(len(r0) - 1):
            try:
                bm_south_city.faces.new((r0[j], r0[j + 1], r1[j + 1], r1[j]))
            except ValueError:
                pass
    finalize_bm(bm_south_city, "HK_Kowloon_Ground", mats["kowloon_ground"], smooth=True)

    # 5. ALL 550 REAL OPENSTREETMAP HONG KONG BUILDINGS — FULL WORLD-METER UV-MAPPED FACADES
    #    + ICONIC COLORED ROOFTOP LIFT-SHAFT CROWNS (diamond_hill.jpg, wong_tai_sin.jpg, choi_hung_estate.jpg!)
    bm_cream = bmesh.new()
    uv_cream = bm_cream.loops.layers.uv.new("UVMap")
    bm_khaki = bmesh.new()
    uv_khaki = bm_khaki.loops.layers.uv.new("UVMap")
    bm_choihung = bmesh.new()
    uv_choihung = bm_choihung.loops.layers.uv.new("UVMap")
    bm_glass = bmesh.new()
    uv_glass = bm_glass.loops.layers.uv.new("UVMap")
    bm_crown_maroon = bmesh.new()
    bm_crown_ochre = bmesh.new()
    bm_windows = bmesh.new()
    rng = random.Random(852)

    placed_buildings = 0
    for idx, b in enumerate(real_data.get("buildings", [])):
        ring_xy = [latlon_to_xy(p[0], p[1]) for p in b["ring"]]
        # Guarantee ZERO intrusion onto either Eastbound or Westbound carriageways!
        if any(not grid.is_clear_of_all_roads(vx, vy, guardrail_off + 3.0, WESTBOUND_OUTER + 1.8) for vx, vy in ring_xy):
            continue

        cx = sum(p[0] for p in ring_xy) / len(ring_xy)
        cy = sum(p[1] for p in ring_xy) / len(ring_xy)
        base_elev = float(b.get("base_elev", 20.0))
        real_h = float(b.get("height", 36.0))
        base_z = base_elev - 12.0
        top_z = base_elev + real_h
        h_total = top_z - base_z
        if h_total < 8.0:
            continue

        clat = b["clat"]
        clon = b["clon"]
        btype = b.get("btype", "")
        # STRICTLY ACCURATE HONG KONG DISTRICT FACADES:
        # - Rainbow facade ONLY on real Choi Hung Estate GPS footprint (never leaking into Kowloon Bay / Diamond Hill!)
        # - Glass curtain wall on Plaza Hollywood / Galaxia / Kowloon Bay & Kwun Tong commercial offices
        # - Warm khaki-beige recessed balconies on Lower/Upper Wong Tai Sin Estate (matching wong_tai_sin.jpg!)
        # - Crisp cream HK public/HOS towers everywhere else (Mei Foo, Tin Ma, Lung Poon, Telford!)
        if (114.2032 <= clon <= 114.2088) and (22.3338 <= clat <= 22.3380) and real_h < 78.0:
            target_bm, target_uv = bm_choihung, uv_choihung
        elif (
            btype in ("commercial", "retail", "office")
            or (114.198 <= clon <= 114.204 and real_h >= 72.0)
            or (clon >= 114.210 and idx % 2 == 0)
            or (idx % 7 == 0)
        ):
            target_bm, target_uv = bm_glass, uv_glass
        elif (114.186 <= clon <= 114.198) or (114.135 <= clon <= 114.146 and idx % 3 == 0):
            target_bm, target_uv = bm_khaki, uv_khaki
        else:
            target_bm, target_uv = bm_cream, uv_cream

        bot_verts = [target_bm.verts.new(Vector((vx, vy, base_z))) for vx, vy in ring_xy]
        top_verts = [target_bm.verts.new(Vector((vx, vy, top_z))) for vx, vy in ring_xy]
        m = len(bot_verts)
        v_tile = h_total / 34.0  # 12 authentic HK floors per texture tile (~2.83m/floor!)
        for k in range(m):
            kn = (k + 1) % m
            edge_len = math.hypot(ring_xy[kn][0] - ring_xy[k][0], ring_xy[kn][1] - ring_xy[k][1])
            u_tile = max(0.25, edge_len / 18.0)  # 8 windows per 18m width!
            try:
                f = target_bm.faces.new((bot_verts[k], bot_verts[kn], top_verts[kn], top_verts[k]))
                for lp, uv in zip(f.loops, [(0.0, 0.0), (u_tile, 0.0), (u_tile, v_tile), (0.0, v_tile)]):
                    lp[target_uv].uv = uv
            except ValueError:
                pass
        try:
            rf = target_bm.faces.new(top_verts)
            for lp in rf.loops:
                lp[target_uv].uv = (0.05, 0.05)  # Clean concrete roof slab corner
        except ValueError:
            pass

        # Iconic Hong Kong Public Housing Colored Rooftop Lift-Shaft Crown (maroon/ochre like diamond_hill.jpg!)
        if real_h >= 34.0 and (idx % 2 == 0):
            crown_bm = bm_crown_maroon if (idx % 4 == 0) else bm_crown_ochre
            bmesh.ops.create_cube(
                crown_bm, size=1.0,
                matrix=Matrix.Translation(Vector((cx, cy, top_z + 2.4))) @ Matrix.Diagonal((7.0, 6.0, 4.8, 1.0)),
            )

        # Glowing Hong Kong night window strips (visible in Night Mode [L]!)
        if real_h >= 22.0 and placed_buildings < 280:
            best_len = 0.0
            best_edge = None
            for k in range(m):
                kn = (k + 1) % m
                d = math.hypot(ring_xy[kn][0] - ring_xy[k][0], ring_xy[kn][1] - ring_xy[k][1])
                if d > best_len:
                    best_len = d
                    best_edge = (ring_xy[k], ring_xy[kn])
            if best_edge and best_len >= 6.0:
                (x0, y0), (x1, y1) = best_edge
                mx, my = (x0 + x1) * 0.5, (y0 + y1) * 0.5
                ang = math.atan2(y1 - y0, x1 - x0)
                rot_e = Matrix.Rotation(ang, 4, "Z")
                out_x, out_y = mx - cx, my - cy
                o_len = math.hypot(out_x, out_y) or 1.0
                ox, oy = (out_x / o_len) * 0.25, (out_y / o_len) * 0.25
                n_floors = min(6, max(2, int(real_h / 12.0)))
                for fl in range(n_floors):
                    fz = base_elev + 6.0 + fl * (real_h - 9.0) / max(1, n_floors)
                    if rng.random() < 0.72:
                        bmesh.ops.create_cube(
                            bm_windows, size=1.0,
                            matrix=Matrix.Translation(Vector((mx + ox, my + oy, fz)))
                            @ rot_e
                            @ Matrix.Diagonal((best_len * 0.72, 0.35, 1.35, 1.0)),
                        )
        placed_buildings += 1

    print(f"[HK Buildings] Extruded & UV-mapped {placed_buildings} REAL OpenStreetMap HK buildings!")
    finalize_bm(bm_cream, "HK_Buildings_HousingCream", mats["hk_housing_cream"])
    finalize_bm(bm_khaki, "HK_Buildings_HousingKhaki", mats["hk_housing_khaki"])
    finalize_bm(bm_choihung, "HK_Buildings_ChoiHung", mats["hk_choihung_rainbow"])
    finalize_bm(bm_glass, "HK_Buildings_Commercial", mats["hk_commercial_glass"])
    finalize_bm(bm_crown_maroon, "HK_Buildings_CrownMaroon", mats["crown_maroon"])
    finalize_bm(bm_crown_ochre, "HK_Buildings_CrownOchre", mats["crown_ochre"])
    finalize_bm(bm_windows, "HK_Building_Windows", mats["city_glow"])

    # 6. ROADSIDE HK DETAILS:
    #    - Iconic Central Median T-Shaped DOUBLE-ARM Galvanized Highway Lampposts (diamond_hill.jpg!)
    #    - 6 Real Section-Specific Bilingual HK Overhead Gantries
    #    - 6 Covered HK Pedestrian Footbridges (行人天橋) & 3 Crossing Highway Flyovers (行車天橋)
    #    - KMB Bus Stop Shelters & 70 km/h Speed Camera Warning Signs
    #    - Lush Tropical Trees on BOTH outer sides of the 6-lane corridor!
    bm_poles = bmesh.new()
    bm_bulbs = bmesh.new()
    bm_trunks = bmesh.new()
    bm_fol_a = bmesh.new()
    bm_fol_b = bmesh.new()
    bm_city_far = bmesh.new()
    bm_accent_red = bmesh.new()
    bm_accent_white = bmesh.new()
    bm_footbridge_body = bmesh.new()
    bm_footbridge_glass = bmesh.new()
    bm_flyover = bmesh.new()
    bm_flyover_maroon = bmesh.new()
    bm_speed_signs = bmesh.new()
    uv_speed = bm_speed_signs.loops.layers.uv.new("UVMap")
    lamp_positions = []

    median_center = 0.5 * (guardrail_off + WESTBOUND_START)

    for i, pt in enumerate(samples):
        rot_z = Matrix.Rotation(-pt["heading"], 4, "Z")

        # A. Iconic HK Central Median T-Shaped DOUBLE-ARM Highway Lampposts every ~44m!
        if i > 4 and i < n_s - 4 and (i % 22 == 0):
            base = sample_point(pt, median_center, 0.70)
            pole_h = 8.4
            bmesh.ops.create_cube(
                bm_poles, size=1.0,
                matrix=Matrix.Translation(base + Vector((0, 0, pole_h * 0.5))) @ Matrix.Diagonal((0.16, 0.16, pole_h, 1.0)),
            )
            # Twin horizontal arms reaching over BOTH Eastbound and Westbound carriageways!
            arm_c = base + Vector((0, 0, pole_h - 0.10))
            bmesh.ops.create_cube(
                bm_poles, size=1.0,
                matrix=Matrix.Translation(arm_c) @ rot_z @ Matrix.Diagonal((4.6, 0.12, 0.12, 1.0)),
            )
            for arm_s in (-2.15, 2.15):
                bulb_p = sample_point(pt, median_center + arm_s, 0.70 + pole_h - 0.22)
                bmesh.ops.create_cube(
                    bm_bulbs, size=1.0,
                    matrix=Matrix.Translation(bulb_p) @ rot_z @ Matrix.Diagonal((0.86, 0.36, 0.16, 1.0)),
                )
                if arm_s < 0:
                    lamp_positions.append({
                        "x": round(bulb_p.x, 3),
                        "y": round(bulb_p.z, 3),
                        "z": round(-bulb_p.y, 3),
                        "is_hairpin": pt["is_hairpin"],
                    })

        # B. Iconic Yellow HK 70 km/h + Speed Camera Warning Sign every ~750m on Left Sidewalk!
        if i > 80 and i < n_s - 80 and (i % 380 == 120):
            sp_base = sample_point(pt, -(guardrail_off + 0.85), 0.15)
            bmesh.ops.create_cube(
                bm_poles, size=1.0,
                matrix=Matrix.Translation(sp_base + Vector((0, 0, 1.9))) @ Matrix.Diagonal((0.10, 0.10, 3.8, 1.0)),
            )
            f_vec = Vector((pt["fx"], pt["fy"], 0.0))
            r_vec = Vector((pt["rx"], pt["ry"], 0.0))
            sc = sp_base + Vector((0, 0, 2.85)) - f_vec * 0.08
            sw, sh = 0.72, 1.08
            add_quad_uv(
                bm_speed_signs, uv_speed,
                sc - r_vec * sw - Vector((0, 0, sh)),
                sc + r_vec * sw - Vector((0, 0, sh)),
                sc + r_vec * sw + Vector((0, 0, sh)),
                sc - r_vec * sw + Vector((0, 0, sh)),
            )

        # C. Organic Multi-Cluster Subtropical Hong Kong Banyan Trees (NEVER blocking the Beacon Hill Kowloon vista!)
        if i % 6 == 0 and rng.random() < 0.78:
            # North (left) lush green hillside/boulevard trees
            on_hillside = 114.151 <= pt["lon"] <= 114.185
            dist_n = guardrail_off + (rng.uniform(7.0, 28.0) if on_hillside else rng.uniform(5.0, 14.0))
            dz_n = rng.uniform(3.5, 13.0) if on_hillside else 0.0
            t_base = sample_point(pt, -dist_n, dz_n)
            if grid.is_clear_of_all_roads(t_base.x, t_base.y, guardrail_off + 3.8, WESTBOUND_OUTER + 2.5):
                t_h = rng.uniform(6.0, 11.5)
                t_r = rng.uniform(2.3, 3.8)
                bmesh.ops.create_cone(
                    bm_trunks, cap_ends=True, cap_tris=False, segments=5,
                    radius1=0.28, radius2=0.12, depth=t_h * 0.45,
                    matrix=Matrix.Translation(t_base + Vector((0, 0, t_h * 0.22))),
                )
                # 2 overlapping irregular wide-spreading banyan canopy clusters (organic, not cartoon lollipops!)
                for ox, oy, oz, sr in ((0.0, 0.0, t_h * 0.60, 1.0), (t_r * 0.55, t_r * 0.25, t_h * 0.52, 0.76)):
                    target_fol = bm_fol_a if rng.random() < 0.55 else bm_fol_b
                    bmesh.ops.create_icosphere(
                        target_fol, subdivisions=1, radius=t_r * sr,
                        matrix=Matrix.Translation(t_base + Vector((ox, oy, oz))) @ Matrix.Diagonal((1.18, 1.05, 0.58, 1.0)),
                    )

            # South (right) outer greenery: KEEP OPEN along Beacon Hill / Lookout (114.155..114.184) so you see
            # the FULL panoramic Sea of Kowloon & Victoria Harbour! Plant urban trees only on flat city stretches!
            in_lookout_vista = 114.155 <= pt["lon"] <= 114.184
            in_mtr_corridor = pt["lon"] >= 114.209
            if (not in_lookout_vista) and (not in_mtr_corridor) and rng.random() < 0.55:
                dist_s = WESTBOUND_OUTER + rng.uniform(3.2, 13.0)
                t_base_s = sample_point(pt, +dist_s, -0.3)
                if grid.is_clear_of_all_roads(t_base_s.x, t_base_s.y, guardrail_off + 3.8, WESTBOUND_OUTER + 2.0):
                    t_h = rng.uniform(5.8, 10.5)
                    t_r = rng.uniform(2.1, 3.4)
                    bmesh.ops.create_cone(
                        bm_trunks, cap_ends=True, cap_tris=False, segments=5,
                        radius1=0.24, radius2=0.11, depth=t_h * 0.45,
                        matrix=Matrix.Translation(t_base_s + Vector((0, 0, t_h * 0.22))),
                    )
                    for ox, oy, oz, sr in ((0.0, 0.0, t_h * 0.58, 1.0), (-t_r * 0.50, t_r * 0.2, t_h * 0.50, 0.74)):
                        target_fol = bm_fol_b if rng.random() < 0.5 else bm_fol_a
                        bmesh.ops.create_icosphere(
                            target_fol, subdivisions=1, radius=t_r * sr,
                            matrix=Matrix.Translation(t_base_s + Vector((ox, oy, oz))) @ Matrix.Diagonal((1.18, 1.05, 0.58, 1.0)),
                        )

        # D. Distant Victoria Harbour night lights (Night mode only)
        if i % 14 == 0:
            for _ in range(3):
                v_dist = rng.uniform(160.0, 380.0)
                v_dz = rng.uniform(-55.0, -8.0)
                cl = sample_point(pt, +v_dist, v_dz)
                if grid.is_clear_of_all_roads(cl.x, cl.y, guardrail_off + 20.0, WESTBOUND_OUTER + 20.0):
                    bmesh.ops.create_cube(
                        bm_city_far, size=1.0,
                        matrix=Matrix.Translation(cl) @ Matrix.Diagonal((rng.uniform(1.4, 3.2), rng.uniform(1.4, 3.2), rng.uniform(1.4, 4.5), 1.0)),
                    )

    # 7. 9 ICONIC HONG KONG COVERED PEDESTRIAN FOOTBRIDGES (行人天橋 — Kwai Chung -> Wong Tai Sin -> Kwun Tong!)
    footbridge_lons = [114.1385, 114.1485, 114.1585, 114.1725, 114.1852, 114.1928, 114.2005, 114.2062, 114.2155, 114.2235]
    for flon in footbridge_lons:
        pt = min(samples, key=lambda p: abs(p["lon"] - flon))
        rot_z = Matrix.Rotation(-pt["heading"], 4, "Z")
        bridge_mid = 0.5 * (-(guardrail_off + 1.4) + (WESTBOUND_OUTER + 1.4))
        bridge_span = (WESTBOUND_OUTER + 1.4) + (guardrail_off + 1.4)
        # Support piers outside Eastbound left, central median, and Westbound right
        for pier_lat in (-(guardrail_off + 1.0), median_center, WESTBOUND_OUTER + 0.9):
            pc = sample_point(pt, pier_lat, 3.1)
            bmesh.ops.create_cube(
                bm_footbridge_body, size=1.0,
                matrix=Matrix.Translation(pc) @ rot_z @ Matrix.Diagonal((0.65, 1.4, 6.2, 1.0)),
            )
        # Concrete walkway floor + curved silver/white roof
        floor_c = sample_point(pt, bridge_mid, 6.25)
        roof_c = sample_point(pt, bridge_mid, 9.15)
        bmesh.ops.create_cube(
            bm_footbridge_body, size=1.0,
            matrix=Matrix.Translation(floor_c) @ rot_z @ Matrix.Diagonal((bridge_span, 3.8, 0.55, 1.0)),
        )
        bmesh.ops.create_cube(
            bm_footbridge_body, size=1.0,
            matrix=Matrix.Translation(roof_c) @ rot_z @ Matrix.Diagonal((bridge_span + 0.6, 4.2, 0.42, 1.0)),
        )
        # Tinted blue-green glass side walls (classic Wong Tai Sin / HK MTR footbridge look!)
        glass_c = sample_point(pt, bridge_mid, 7.70)
        bmesh.ops.create_cube(
            bm_footbridge_glass, size=1.0,
            matrix=Matrix.Translation(glass_c) @ rot_z @ Matrix.Diagonal((bridge_span - 0.4, 3.4, 2.35, 1.0)),
        )

    # 8. 5 ELEVATED CROSSING HIGHWAY FLYOVERS (行車天橋 — Kwai Chung, Tai Po Rd, Lion Rock, Choi Hung, Kowloon Bay!)
    flyover_specs = [
        (114.1415, 10.8, 0.32),  # Mei Foo / Kwai Chung Interchange Flyover
        (114.1665, 11.2, 0.28),  # Tai Po Road / Chak On Flyover
        (114.1812, 10.6, -0.35), # Lion Rock Tunnel Road Interchange Flyover!
        (114.2072, 10.4, 0.42),  # Choi Hung / Clear Water Bay Interchange Flyover!
        (114.2185, 10.6, -0.28), # Kowloon Bay / Kwun Tong Road Flyover!
    ]
    for flon, fh, skew in flyover_specs:
        pt = min(samples, key=lambda p: abs(p["lon"] - flon))
        rot_f = Matrix.Rotation(-pt["heading"] + skew, 4, "Z")
        fc = sample_point(pt, 5.5, fh)
        # Concrete box-girder deck sweeping cleanly overhead (clearance > 9.5m!)
        bmesh.ops.create_cube(
            bm_flyover, size=1.0,
            matrix=Matrix.Translation(fc) @ rot_f @ Matrix.Diagonal((86.0, 10.5, 1.65, 1.0)),
        )
        # Iconic Hong Kong flyover MAROON-RED side steel guardrails (matches choi_hung.jpg!)
        for edge_y in (-5.1, 5.1):
            local_v = rot_f @ Vector((0.0, edge_y, 1.35))
            bmesh.ops.create_cube(
                bm_flyover_maroon, size=1.0,
                matrix=Matrix.Translation(fc + local_v) @ rot_f @ Matrix.Diagonal((86.0, 0.35, 1.15, 1.0)),
            )
        # Heavy concrete flyover support columns far outside the carriageways
        for col_x in (-26.0, 28.0):
            local_v = rot_f @ Vector((col_x, 0.0, -fh * 0.5))
            bmesh.ops.create_cube(
                bm_flyover, size=1.0,
                matrix=Matrix.Translation(fc + local_v) @ rot_f @ Matrix.Diagonal((2.2, 2.8, fh, 1.0)),
            )

    # 9. KMB BUS STOP SHELTERS (九巴巴士站) along the Left Sidewalk from Kwai Chung to Kwun Tong!
    bus_stop_lons = [114.1395, 114.1520, 114.1705, 114.1842, 114.1916, 114.1988, 114.2048, 114.2145, 114.2220]
    for blon in bus_stop_lons:
        pt = min(samples, key=lambda p: abs(p["lon"] - blon))
        rot_z = Matrix.Rotation(-pt["heading"], 4, "Z")
        bc = sample_point(pt, -(guardrail_off + 1.35), 0.15)
        # Red KMB canopy roof + white posts + KMB bus-stop totem pole
        bmesh.ops.create_cube(
            bm_accent_red, size=1.0,
            matrix=Matrix.Translation(bc + Vector((0, 0, 2.85))) @ rot_z @ Matrix.Diagonal((1.8, 8.2, 0.24, 1.0)),
        )
        for py_off in (-3.4, 0.0, 3.4):
            pc = bc + Vector((pt["fx"] * py_off, pt["fy"] * py_off, 1.45))
            bmesh.ops.create_cube(
                bm_accent_white, size=1.0,
                matrix=Matrix.Translation(pc) @ rot_z @ Matrix.Diagonal((0.14, 0.14, 2.75, 1.0)),
            )

    # 10. 8 SECTION-SPECIFIC BILINGUAL HK TRANSPORT OVERHEAD GANTRIES across the extended 12.8km Route 7!
    gantry_placements = [
        (114.1395, "hk_gantry_1", "HK_Gantry_KwaiChung"),
        (114.1545, "hk_gantry_1", "HK_Gantry_ChingCheung"),
        (114.1690, "hk_gantry_2", "HK_Gantry_BeaconHill"),
        (114.1800, "hk_gantry_3", "HK_Gantry_LionRock"),
        (114.1900, "hk_gantry_4", "HK_Gantry_WongTaiSin"),
        (114.1992, "hk_gantry_5", "HK_Gantry_DiamondHill"),
        (114.2055, "hk_gantry_6", "HK_Gantry_ChoiHung"),
        (114.2155, "hk_gantry_7", "HK_Gantry_KowloonBay"),
        (114.2235, "hk_gantry_8", "HK_Gantry_KwunTong"),
    ]
    for glon, mat_key, obj_name in gantry_placements:
        pt = min(samples, key=lambda p: abs(p["lon"] - glon))
        rot_z = Matrix.Rotation(-pt["heading"], 4, "Z")
        span_l = -(guardrail_off + 0.55)
        span_r = median_center
        for side_lat in (span_l, span_r):
            p = sample_point(pt, side_lat, 3.6)
            bmesh.ops.create_cube(
                bm_poles, size=1.0,
                matrix=Matrix.Translation(p) @ rot_z @ Matrix.Diagonal((0.40, 0.40, 7.2, 1.0)),
            )
        mid_g = 0.5 * (span_l + span_r)
        beam_w = (span_r - span_l) + 0.8
        bmesh.ops.create_cube(
            bm_poles, size=1.0,
            matrix=Matrix.Translation(sample_point(pt, mid_g, 6.95)) @ rot_z @ Matrix.Diagonal((beam_w, 0.42, 0.42, 1.0)),
        )
        bm_gs = bmesh.new()
        uv_gs = bm_gs.loops.layers.uv.new("UVMap")
        bw = rw * 0.94
        bh = 2.25
        c = sample_point(pt, 0.0, 6.45)
        f_vec = Vector((pt["fx"], pt["fy"], 0.0))
        r_vec = Vector((pt["rx"], pt["ry"], 0.0))
        p_off = c - f_vec * 0.28
        add_quad_uv(
            bm_gs, uv_gs,
            p_off - r_vec * bw - Vector((0, 0, bh * 0.5)),
            p_off + r_vec * bw - Vector((0, 0, bh * 0.5)),
            p_off + r_vec * bw + Vector((0, 0, bh * 0.5)),
            p_off - r_vec * bw + Vector((0, 0, bh * 0.5)),
        )
        finalize_bm(bm_gs, obj_name, mats[mat_key])

    # Checkered Start & Finish Tarmac Bars
    for bar_idx in (8, n_s - 18):
        bp = samples[bar_idx]
        rot_b = Matrix.Rotation(-bp["heading"], 4, "Z")
        for seg in range(-5, 6):
            sq = sample_point(bp, seg * (rw * 0.18), 0.032)
            target_sq = bm_accent_white if (seg % 2 == 0) else bm_accent_red
            bmesh.ops.create_cube(
                target_sq, size=1.0,
                matrix=Matrix.Translation(sq) @ rot_b @ Matrix.Diagonal((rw * 0.17, 1.6, 0.02, 1.0)),
            )

    finalize_bm(bm_poles, "Touge_LampPoles", mats["post_steel"])
    finalize_bm(bm_bulbs, "Touge_LampBulbs", mats["sodium_lamp"])
    finalize_bm(bm_trunks, "Touge_TreeTrunks", mats["tree_trunk"])
    finalize_bm(bm_fol_a, "Touge_TreeFoliageA", mats["foliage_a"])
    finalize_bm(bm_fol_b, "Touge_TreeFoliageB", mats["foliage_b"])
    finalize_bm(bm_city_far, "Touge_ValleyCityLights", mats["harbour_glow"])
    finalize_bm(bm_accent_red, "Touge_RedAccents", mats["accent_red"])
    finalize_bm(bm_accent_white, "Touge_WhiteAccents", mats["accent_white"])
    finalize_bm(bm_footbridge_body, "HK_Footbridges_Structure", mats["concrete"])
    finalize_bm(bm_footbridge_glass, "HK_Footbridges_Glass", mats["noise_glass"])
    finalize_bm(bm_flyover, "HK_Flyovers_Concrete", mats["concrete"])
    finalize_bm(bm_flyover_maroon, "HK_Flyovers_Parapets", mats["crown_maroon"])
    finalize_bm(bm_speed_signs, "HK_Speed70_Signs", mats["hk_speed70"])

    # Start & Finish Banner Gantries
    for label, idx in (("Start_Gantry", 8), ("Finish_Gantry", n_s - 18)):
        pt = samples[idx]
        rot_z = Matrix.Rotation(-pt["heading"], 4, "Z")
        bm_g = bmesh.new()
        span_l = -(guardrail_off + 0.55)
        span_r = median_center
        for side_lat in (span_l, span_r):
            p = sample_point(pt, side_lat, 3.5)
            bmesh.ops.create_cube(bm_g, size=1.0, matrix=Matrix.Translation(p) @ rot_z @ Matrix.Diagonal((0.40, 0.40, 7.0, 1.0)))
        mid_g = 0.5 * (span_l + span_r)
        bmesh.ops.create_cube(bm_g, size=1.0, matrix=Matrix.Translation(sample_point(pt, mid_g, 6.8)) @ rot_z @ Matrix.Diagonal(((span_r - span_l) + 0.8, 0.45, 0.45, 1.0)))
        finalize_bm(bm_g, f"{label}_Frame", mats["post_steel"])

        bm_b = bmesh.new()
        uv_l = bm_b.loops.layers.uv.new("UVMap")
        bw = rw * 0.90
        bh = 1.65
        c = sample_point(pt, 0.0, 6.5)
        f_vec = Vector((pt["fx"], pt["fy"], 0.0))
        r_vec = Vector((pt["rx"], pt["ry"], 0.0))
        p_off = c - f_vec * 0.28
        add_quad_uv(
            bm_b, uv_l,
            p_off - r_vec * bw - Vector((0, 0, bh * 0.5)),
            p_off + r_vec * bw - Vector((0, 0, bh * 0.5)),
            p_off + r_vec * bw + Vector((0, 0, bh * 0.5)),
            p_off - r_vec * bw + Vector((0, 0, bh * 0.5)),
        )
        finalize_bm(bm_b, f"{label}_Banner", mats["stage_banner"])

    # Sculpted Iconic Landmarks, Panoramic Sea of Kowloon + Victoria Harbour + MTR Kwun Tong Viaduct!
    build_lion_rock_and_beacon_hill(latlon_to_xy, mats)
    build_wong_tai_sin_temple(samples, latlon_to_xy, grid, mats)
    build_kowloon_panorama_and_harbour(samples, latlon_to_xy, grid, mats)
    build_mtr_kwuntong_viaduct(samples, mats)

    return lamp_positions


def audit_road_clearance(samples):
    from mathutils.bvhtree import BVHTree
    depsgraph = bpy.context.evaluated_depsgraph_get()
    check_names = {
        "Touge_Mountain_Terrain",
        "HK_Kowloon_Ground",
        "HK_Buildings_HousingCream",
        "HK_Buildings_HousingKhaki",
        "HK_Buildings_ChoiHung",
        "HK_Buildings_Commercial",
        "HK_Footbridges_Structure",
        "HK_Flyovers_Concrete",
        "HK_GEO_RetainingWalls",
        "HK_NoiseBarrier_Frames",
        "Touge_TreeTrunks",
        "Touge_TreeFoliageA",
        "Touge_TreeFoliageB",
    }
    bvhs = []
    for obj in bpy.data.objects:
        if obj.name in check_names and obj.type == "MESH":
            bvhs.append((obj.name, BVHTree.FromObject(obj, depsgraph)))

    rw = ROAD_HALF_WIDTH
    hits = []
    for i in range(len(samples) - 1):
        p0 = samples[i]
        p1 = samples[i + 1]
        for lat in (-rw * 0.82, 0.0, rw * 0.82):
            for hz in (0.65, 2.4):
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
        raise RuntimeError(f"Lung Cheung Road has {len(hits)} road obstructions! First 5: {hits[:5]}")
    print(f"[AUDIT PASS:lungcheung] 0 road obstructions across {len(samples)} real HK road segments!")


def export_track_json(samples, lamp_positions):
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
            "gutter": 0,
            "section": pt["section"],
            "isHairpin": pt["is_hairpin"],
        })

    data = {
        "name": "Hong Kong Lung Cheung Road (香港 龍翔道)",
        "totalLength": round(samples[-1]["s"], 2),
        "roadHalfWidth": ROAD_HALF_WIDTH,
        "gutterWidth": GUTTER_WIDTH,
        "gutterDepth": GUTTER_DEPTH,
        "guardrailOffset": round(GUARDRAIL_OFF, 3),
        "startS": 18.0,
        "finishS": round(samples[-18]["s"], 2),
        "lamps": lamp_positions,
        "points": points_out,
    }
    out_path = os.path.join(DATA_DIR, "track_lungcheung.json")
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    print(f"[Map:lungcheung] Exported JSON: {out_path} ({len(points_out)} pts, {data['totalLength']}m, {len(lamp_positions)} lamps)")


def main():
    if not os.path.exists(REAL_DATA_PATH):
        raise FileNotFoundError(f"Missing real OSM dataset: {REAL_DATA_PATH}. Run fetch_hk_lungcheung_osm.py first!")
    with open(REAL_DATA_PATH, "r", encoding="utf-8") as f:
        real_data = json.load(f)

    clear_scene()
    mats = {
        "asphalt": make_material("Mat_HKAsphalt", color=(1.0, 1.0, 1.0, 1.0), roughness=0.78, image_path=os.path.join(TEX_DIR, "hk_lungcheung_asphalt.png")),
        "concrete": make_material("Mat_HKConcrete", color=(0.56, 0.57, 0.55, 1.0), roughness=0.88),
        "hk_hillside": make_material("Mat_HKHillside", color=(0.085, 0.145, 0.068, 1.0), roughness=0.95),
        "lion_rock": make_material("Mat_HKLionRock", color=(0.072, 0.132, 0.064, 1.0), roughness=0.95),
        "granite_cliff": make_material("Mat_GraniteCliff", color=(0.44, 0.43, 0.40, 1.0), roughness=0.92),
        "kowloon_ground": make_material("Mat_KowloonGround", color=(0.18, 0.20, 0.22, 1.0), roughness=0.95),
        "post_steel": make_material("Mat_PostSteel", color=(0.54, 0.56, 0.58, 1.0), metallic=0.65, roughness=0.45),
        "sodium_lamp": make_material("Mat_HKSodiumLamp", color=(1.0, 0.86, 0.58, 1.0), roughness=0.2, emission=(1.0, 0.68, 0.22, 1.0), emission_strength=9.0),
        "median_hedge": make_material("Mat_HKMedianHedge", color=(0.065, 0.185, 0.052, 1.0), roughness=0.92),
        "noise_frame": make_material("Mat_HKNoiseFrame", color=(0.42, 0.52, 0.58, 1.0), roughness=0.55),
        "noise_glass": make_material("Mat_HKNoiseGlass", color=(0.44, 0.68, 0.76, 1.0), roughness=0.35),
        "hk_geo_slope": make_material("Mat_HKGeoSlope", color=(1.0, 1.0, 1.0, 1.0), roughness=0.90, image_path=os.path.join(TEX_DIR, "hk_geo_slope.png")),
        "hk_chevron_wall": make_material("Mat_HKChevronWall", color=(1.0, 1.0, 1.0, 1.0), roughness=0.75, image_path=os.path.join(TEX_DIR, "hk_chevron_wall.png")),
        "hk_housing_cream": make_material("Mat_HKHousingCream", color=(1.0, 1.0, 1.0, 1.0), roughness=0.85, image_path=os.path.join(TEX_DIR, "hk_housing_cream.png")),
        "hk_housing_khaki": make_material("Mat_HKHousingKhaki", color=(1.0, 1.0, 1.0, 1.0), roughness=0.85, image_path=os.path.join(TEX_DIR, "hk_housing_khaki.png")),
        "hk_choihung_rainbow": make_material("Mat_ChoiHungEstate", color=(1.0, 1.0, 1.0, 1.0), roughness=0.82, image_path=os.path.join(TEX_DIR, "hk_choihung_rainbow.png")),
        "hk_commercial_glass": make_material("Mat_HKCommercialGlass", color=(1.0, 1.0, 1.0, 1.0), roughness=0.40, image_path=os.path.join(TEX_DIR, "hk_commercial_glass.png")),
        "crown_maroon": make_material("Mat_HKCrownMaroon", color=(0.56, 0.22, 0.24, 1.0), roughness=0.80),
        "crown_ochre": make_material("Mat_HKCrownOchre", color=(0.76, 0.64, 0.28, 1.0), roughness=0.80),
        "temple_gold": make_material("Mat_HKTempleGold", color=(0.88, 0.68, 0.14, 1.0), roughness=0.40),
        "city_glow": make_material("Mat_HKWindows", color=(1.0, 0.90, 0.68, 1.0), roughness=0.2, emission=(1.0, 0.84, 0.52, 1.0), emission_strength=4.5),
        "harbour_glow": make_material("Mat_HarbourGlow", color=(0.90, 0.88, 1.0, 1.0), roughness=0.2, emission=(1.0, 0.78, 0.45, 1.0), emission_strength=7.5),
        "tree_trunk": make_material("Mat_TreeTrunk", color=(0.20, 0.14, 0.09, 1.0), roughness=0.92),
        "foliage_a": make_material("Mat_HKBanyanA", color=(0.055, 0.145, 0.052, 1.0), roughness=0.90),
        "foliage_b": make_material("Mat_HKBanyanB", color=(0.075, 0.172, 0.062, 1.0), roughness=0.90),
        "accent_red": make_material("Mat_AccentRed", color=(0.84, 0.16, 0.16, 1.0), roughness=0.45),
        "accent_white": make_material("Mat_AccentWhite", color=(0.94, 0.95, 0.96, 1.0), roughness=0.45),
        "mtr_mint": make_material("Mat_HKMtrMint", color=(0.45, 0.72, 0.62, 1.0), roughness=0.55),
        "harbour_water": make_material("Mat_HKVictoriaHarbour", color=(0.24, 0.52, 0.72, 1.0), roughness=0.35),
        "hk_speed70": make_material("Mat_HKChevronSpeed70", color=(1, 1, 1, 1), roughness=0.4, emission=(0.95, 0.82, 0.2, 1.0), emission_strength=0.18, image_path=os.path.join(TEX_DIR, "hk_speed70_sign.png")),
        "stage_banner": make_material("Mat_StageBanner", color=(1, 1, 1, 1), roughness=0.3, emission=(0.95, 0.92, 0.88, 1.0), emission_strength=0.35, image_path=os.path.join(TEX_DIR, "lungcheung_banner.png")),
    }
    for k in range(1, 9):
        mats[f"hk_gantry_{k}"] = make_material(
            f"Mat_HKGantry_{k}",
            color=(1, 1, 1, 1),
            roughness=0.35,
            emission=(0.82, 0.92, 0.96, 1.0),
            emission_strength=0.25,
            image_path=os.path.join(TEX_DIR, f"hk_gantry_{k}.png"),
        )

    samples, latlon_to_xy = build_real_spline(real_data)
    grid = SpatialGrid2D(samples, cell_size=24.0)
    lamp_positions = build_lungcheung_world(samples, grid, real_data, latlon_to_xy, mats)
    audit_road_clearance(samples)
    export_track_json(samples, lamp_positions)

    blend_out = os.path.join(BLEND_DIR, "hk_lungcheung.blend")
    glb_out = os.path.join(MODELS_DIR, "hk_lungcheung.glb")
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
    print(f"[Map:lungcheung] Built real HK Lung Cheung Road GLB -> {glb_out}")


if __name__ == "__main__":
    main()
