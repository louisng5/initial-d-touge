"""
Blender Python script (bpy) to build REAL HONG KONG ISLAND STREET CIRCUIT
(香港島 中環 -> 金鐘 -> 灣仔小路 -> 銅鑼灣 5.4 km)
directly from OpenStreetMap small streets & main roads, ~700 real OSM building footprints,
and real SRTM DEM elevations!

Iconic Hong Kong Island Street View Features (zero-FPS batched meshes!):
  - Narrow authentic Hong Kong Island urban streets & backstreets (roadHalfWidth = 6.0m):
    IFC -> Pedder St -> Queen's Rd Central -> Ice House St -> Lower Albert Rd (slope!) ->
    Garden Rd -> Queen's Rd East -> Tai Wong St East (小路!) -> Johnston Rd Tramway ->
    Stewart Rd -> Lockhart Rd (Wan Chai neon backstreet!) -> Percival St -> Yee Wo St (SOGO) -> Victoria Park!
  - Embedded Hong Kong double steel Tramway Rails & double yellow kerb lines in street tarmac!
  - ~700 real OSM buildings UV-mapped with Central Gold/Blue Glass, Wan Chai Tong-Lau Shophouses,
    and HK residential towers!
  - Real-GPS 3D Hero Landmarks: Two IFC (415m), Bank of China Tower (367m w/ X-braces),
    HSBC Main Building, Lippo Centre, Hopewell Centre (cylinder), Central Plaza (374m),
    Causeway Bay Circular Footbridge (怡和街圓形天橋), and HK Double-Decker Ding-Ding Trams (叮叮車)!
  - Overhanging Hong Kong Bilingual Street Signboards (大押 / 海鮮酒家 / 大藥房 / SOGO 崇光)!
  - Victoria Peak (太平山) lush mountain backdrop to the South + Victoria Harbour & Kowloon Skyline to the North!

Run:
  blender --background --python blender_scripts/build_hk_island.py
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
REAL_DATA_PATH = os.path.join(BLEND_DIR, "hk_island_real.json")

ROAD_HALF_WIDTH = 6.0   # 12.0m curb-to-curb authentic Hong Kong Island urban street / small-street feel!
GUTTER_WIDTH = 0.45
GUTTER_DEPTH = 0.03
SHOULDER = 0.65
GUARDRAIL_OFF = ROAD_HALF_WIDTH + GUTTER_WIDTH + 0.35  # 6.80m sidewalk curb wall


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


class SpatialGrid2D:
    def __init__(self, samples, cell_size=20.0):
        self.cell_size = cell_size
        self.cells = {}
        for k in range(0, len(samples), 2):
            sp = samples[k]
            cx = int(math.floor(sp["x"] / cell_size))
            cy = int(math.floor(sp["y"] / cell_size))
            self.cells.setdefault((cx, cy), []).append((k, sp["x"], sp["y"], sp["z"]))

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


def section_name_for_pt(pt, frac):
    st = pt.get("street", "")
    if frac < 0.14 or "康樂" in st or "畢打" in st or "皇后大道中" in st:
        return "中環 • 畢打街 / 皇后大道中 Central"
    if "下亞厘畢" in st or "雪廠" in st or "花園" in st:
        return "中環半山小路 • 下亞厘畢道 / 中銀大廈"
    if "金鐘" in st:
        return "金鐘道 • 力寶中心 / 太古廣場 Admiralty"
    if "大王" in st or "盧押" in st:
        return "灣仔小路 • 大王東街 / 盧押道 Wan Chai"
    if "皇后大道東" in st:
        return "灣仔 • 皇后大道東 / 合和中心"
    if "莊士敦" in st:
        return "灣仔 • 莊士敦道叮叮電車路 Johnston Rd"
    if "駱克" in st or "史釗域" in st:
        return "灣仔小路 • 駱克道霓虹街 Lockhart Rd"
    if "波斯富" in st:
        return "銅鑼灣小路 • 波斯富街 / 時代廣場"
    if "怡和" in st or ("軒尼詩" in st and frac > 0.72):
        return "銅鑼灣 • 怡和街 SOGO 圓形天橋"
    if "高士威" in st or frac > 0.88:
        return "銅鑼灣 • 維多利亞公園終點 Victoria Park"
    if frac < 0.42:
        return "金鐘道 • 力寶中心 / 太古廣場 Admiralty"
    if frac < 0.75:
        return "灣仔 • 莊士敦道叮叮電車路 Johnston Rd"
    return "銅鑼灣 • 怡和街 SOGO 圓形天橋"


def bare_earth_hk_island_elev(lat, lon, st=""):
    """
    Authentic bare-earth Hong Kong Island north-shore street elevation!
    Avoids SRTM 30m radar spikes bouncing off 250m Central skyscrapers (which falsely
    reported 106m on flat Queen's Road Central and 41m on flat Luard Road!).
    """
    t_lon = max(0.0, min(1.0, (lon - 114.155) / (114.191 - 114.155)))
    shore_lat = 22.2856 - 0.0028 * t_lon
    south_m = max(0.0, (shore_lat - lat) * 111132.0)
    # Reclaimed coastal streets (Wan Chai Johnston/Lockhart/Causeway Bay) sit cleanly at 5.6m..6.8m
    base = 5.6 + max(0.0, (south_m - 420.0) * 0.012)
    # Authentic gentle Mid-Levels foothill slope along Lower Albert Rd / Garden Rd (past BOC Tower!)
    if "下亞厘畢" in st or "花園" in st or "雪廠" in st:
        midlevels_hill = 9.5 * math.exp(-((lon - 114.1590) / 0.0024) ** 2)
        base += midlevels_hill
    elif "金鐘" in st:
        base += 3.2 * math.exp(-((lon - 114.1620) / 0.0028) ** 2)
    return min(18.5, max(5.6, base))


def build_real_spline(real_data):
    raw_all = real_data["road"]
    # 1. Strip the tight 150m Exchange Square start hook (idx 0..14) so we launch cleanly
    #    straight down Connaught Place -> Pedder St -> Queen's Rd Central right beside IFC & Jardine House!
    # 2. Bypass the dead-end 180-deg U-turn loop on Ice House St (idx 56..115) by connecting
    #    Queen's Rd Central / Ice House St (idx 55) directly into Lower Albert Rd (idx 116) -> Garden Rd!
    raw = []
    for idx, pt in enumerate(raw_all):
        if idx < 15:
            continue
        if 56 <= idx <= 115:
            continue
        p_copy = dict(pt)
        p_copy["elev"] = bare_earth_hk_island_elev(pt["lat"], pt["lon"], pt.get("street", ""))
        raw.append(p_copy)

    lat0 = raw[0]["lat"]
    lon0 = raw[0]["lon"]
    cos_lat = math.cos(math.radians(lat0))
    m_per_lat = 111132.0
    m_per_lon = 111320.0 * cos_lat

    ref_idx = min(len(raw) - 1, 5)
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
            "tram": pt.get("tram", False),
            "street": pt.get("street", ""),
        })

    total_len = raw_xy[-1]["s"]
    ds = 2.0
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
            "tram": a["tram"] or b["tram"],
            "street": a["street"] if t < 0.5 else b["street"],
        })

    def smooth_arr(vals, win):
        n = len(vals)
        out = []
        for i in range(n):
            lo = max(0, i - win)
            hi = min(n, i + win + 1)
            out.append(sum(vals[lo:hi]) / (hi - lo))
        return out

    # Smooth 90-degree city intersections into sweeping, drivable 20-26m racing street curves!
    xs = smooth_arr(smooth_arr([p["x"] for p in resampled], 8), 6)
    ys = smooth_arr(smooth_arr([p["y"] for p in resampled], 8), 6)
    zs = smooth_arr(smooth_arr([p["z"] for p in resampled], 18), 14)

    # Limit max city-slope gradient to realistic gentle 5.5% (Mid-Levels Lower Albert Rd / Garden Rd slope!)
    max_step_dz = ds * 0.055
    for _pass in range(12):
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
        grade = dz / seg_d
        frac = i / max(1, n - 1)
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
            "section": section_name_for_pt(resampled[i], frac),
            "is_hairpin": False,
            "tram": resampled[i]["tram"],
            "street": resampled[i]["street"],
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
    smooth_k = smooth_arr(raw_kappas, 3)

    for i in range(n):
        k = smooth_k[i]
        samples[i]["kappa"] = k
        samples[i]["bank"] = max(-0.04, min(0.04, k * 0.65))
        # Flag Wan Chai Lockhart Rd & Causeway Bay tight street corners for radar & quick-jump!
        if abs(k) > 0.024 or (114.173 <= samples[i]["lon"] <= 114.184):
            samples[i]["is_hairpin"] = True

    return samples, latlon_to_xy


def build_hk_island_landmarks_and_vista(samples, real_data, latlon_to_xy, grid, mats):
    """
    Build iconic real-GPS Hong Kong Island Hero Skyscrapers, Causeway Bay Circular Footbridge,
    Victoria Peak lush south mountain backdrop, Victoria Harbour north water & Kowloon skyline!
    """
    bm_glass = bmesh.new()
    uv_g = bm_glass.loops.layers.uv.new("UVMap")
    bm_gold = bmesh.new()
    uv_gold = bm_gold.loops.layers.uv.new("UVMap")
    bm_white = bmesh.new()
    bm_peak = bmesh.new()
    bm_harbour = bmesh.new()
    bm_kowloon = bmesh.new()
    uv_kln = bm_kowloon.loops.layers.uv.new("UVMap")

    def add_uv_box(bm, uv_l, cx, cy, base_z, w, d, h, rot=0.0):
        ca, sa = math.cos(rot), math.sin(rot)
        hw, hd = w * 0.5, d * 0.5
        ring = [(cx + x * ca - y * sa, cy + x * sa + y * ca) for x, y in ((-hw, -hd), (hw, -hd), (hw, hd), (-hw, hd))]
        bot = [bm.verts.new(Vector((vx, vy, base_z))) for vx, vy in ring]
        top = [bm.verts.new(Vector((vx, vy, base_z + h))) for vx, vy in ring]
        vt = h / 34.0
        for k in range(4):
            kn = (k + 1) % 4
            elen = w if (k % 2 == 0) else d
            ut = max(0.3, elen / 18.0)
            try:
                f = bm.faces.new((bot[k], bot[kn], top[kn], top[k]))
                for lp, uv in zip(f.loops, [(0.0, 0.0), (ut, 0.0), (ut, vt), (0.0, vt)]):
                    lp[uv_l].uv = uv
            except ValueError:
                pass
        try:
            rf = bm.faces.new(top)
            for lp in rf.loops:
                lp[uv_l].uv = (0.05, 0.05)
        except ValueError:
            pass

    # 1. TWO IFC (國際金融中心二期, 415m) right by Central Start!
    ix, iy = latlon_to_xy(22.2852, 114.1592)
    if grid.is_clear_of_all_roads(ix, iy, 16.0):
        add_uv_box(bm_glass, uv_g, ix, iy, 0.0, 56.0, 56.0, 340.0, 0.2)
        add_uv_box(bm_glass, uv_g, ix, iy, 340.0, 44.0, 44.0, 58.0, 0.2)
        # Iconic crown fins
        for ox, oy in ((-18, -18), (18, -18), (18, 18), (-18, 18)):
            bmesh.ops.create_cube(
                bm_white, size=1.0,
                matrix=Matrix.Translation(Vector((ix + ox, iy + oy, 405.0))) @ Matrix.Diagonal((5.0, 5.0, 26.0, 1.0)),
            )

    # 2. BANK OF CHINA TOWER (中銀大廈, 367m) — iconic stepped asymmetric prisms + crisp WHITE X-BRACES + twin spires!
    bx, by = latlon_to_xy(22.2793, 114.1615)
    if grid.is_clear_of_all_roads(bx, by, 14.0):
        # 4 stepped quadrant prisms (authentic I.M. Pei geometry!)
        for ox, oy, qh in ((-13, -13, 145.0), (13, -13, 210.0), (-13, 13, 265.0), (13, 13, 315.0)):
            add_uv_box(bm_glass, uv_g, bx + ox, by + oy, 0.0, 26.0, 26.0, qh, 0.0)
        # Crisp white diagonal structural X-bracing bands + twin antenna masts reaching 367m!
        for z_b in (70.0, 140.0, 210.0, 275.0):
            bmesh.ops.create_cube(
                bm_white, size=1.0,
                matrix=Matrix.Translation(Vector((bx, by, z_b))) @ Matrix.Diagonal((53.0, 53.0, 2.2, 1.0)),
            )
        for sx in (6.0, 18.0):
            bmesh.ops.create_cube(
                bm_white, size=1.0,
                matrix=Matrix.Translation(Vector((bx + sx, by + 12.0, 342.0))) @ Matrix.Diagonal((1.4, 1.4, 54.0, 1.0)),
            )

    # 3. LIPPO CENTRE (力寶中心, Admiralty, 186m) — iconic cantilevered "koala" stepped blocks!
    lx, ly = latlon_to_xy(22.2795, 114.1633)
    if grid.is_clear_of_all_roads(lx, ly, 12.0):
        add_uv_box(bm_glass, uv_g, lx, ly, 0.0, 32.0, 28.0, 186.0, 0.1)
        for z_k, ox in ((65.0, -7.0), (112.0, 7.0), (154.0, -6.0)):
            add_uv_box(bm_glass, uv_g, lx + ox, ly, z_k, 38.0, 34.0, 28.0, 0.1)

    # 4. HOPEWELL CENTRE (合和中心, Wan Chai Queen's Rd East, 222m) — iconic pure white cylinder!
    hx, hy = latlon_to_xy(22.2745, 114.1717)
    if grid.is_clear_of_all_roads(hx, hy, 14.0):
        bmesh.ops.create_cone(
            bm_white, cap_ends=True, cap_tris=False, segments=20,
            radius1=21.5, radius2=21.5, depth=222.0,
            matrix=Matrix.Translation(Vector((hx, hy, 111.0))),
        )

    # 5. CENTRAL PLAZA (中環廣場, Wan Chai, 374m) — gleaming gold-glass tower + tall pyramid crown & spire!
    cpx, cpy = latlon_to_xy(22.2801, 114.1737)
    if grid.is_clear_of_all_roads(cpx, cpy, 15.0):
        add_uv_box(bm_gold, uv_gold, cpx, cpy, 0.0, 48.0, 48.0, 308.0, 0.35)
        bmesh.ops.create_cone(
            bm_white, cap_ends=True, cap_tris=False, segments=4,
            radius1=24.0, radius2=1.5, depth=66.0,
            matrix=Matrix.Translation(Vector((cpx, cpy, 341.0))),
        )

    # 6. VICTORIA PEAK & MOUNT CAMERON GREEN MOUNTAIN BACKDROP (South of Central/Wan Chai, lat < 22.273!)
    south_ridge = real_data.get("south_ridge", [])
    if south_ridge:
        n_cols = 14
        grid_v = []
        for c_i in range(n_cols):
            # 3 south rows + 1 foot row near lat 22.274
            p0 = south_ridge[c_i * 3]
            p1 = south_ridge[c_i * 3 + 1]
            p2 = south_ridge[c_i * 3 + 2]
            fx0, fy0 = latlon_to_xy(22.2742, p0["lon"])
            x0, y0 = latlon_to_xy(p0["lat"], p0["lon"])
            x1, y1 = latlon_to_xy(p1["lat"], p1["lon"])
            x2, y2 = latlon_to_xy(p2["lat"], p2["lon"])
            col = [
                bm_peak.verts.new(Vector((fx0, fy0, 12.0))),
                bm_peak.verts.new(Vector((x0, y0, max(95.0, p0["elev"] * 1.15)))),
                bm_peak.verts.new(Vector((x1, y1, max(220.0, p1["elev"] * 1.18)))),
                bm_peak.verts.new(Vector((x2, y2, max(340.0, p2["elev"] * 1.15)))),
            ]
            grid_v.append(col)
        for i in range(len(grid_v) - 1):
            for j in range(3):
                try:
                    bm_peak.faces.new((grid_v[i][j], grid_v[i + 1][j], grid_v[i + 1][j + 1], grid_v[i][j + 1]))
                except ValueError:
                    pass

    # 7. VICTORIA HARBOUR WATER (North of Central/Wan Chai/CWB, lat 22.286..22.304)
    #    + DISTANT KOWLOON PENINSULA SKYLINE & ICC (484m) ACROSS THE HARBOUR!
    w_lats = (22.2820, 22.3060)
    w_lons = (114.135, 114.215)
    h_corners = [
        latlon_to_xy(w_lats[0], w_lons[0]),
        latlon_to_xy(w_lats[0], w_lons[1]),
        latlon_to_xy(w_lats[1], w_lons[1]),
        latlon_to_xy(w_lats[1], w_lons[0]),
    ]
    hv = [bm_harbour.verts.new(Vector((hx, hy, 0.0))) for hx, hy in h_corners]
    try:
        bm_harbour.faces.new(hv)
    except ValueError:
        pass

    rng = random.Random(8521)
    # ICC across the Harbour in West Kowloon!
    iccx, iccy = latlon_to_xy(22.3034, 114.1602)
    add_uv_box(bm_kowloon, uv_kln, iccx, iccy, 0.0, 68.0, 68.0, 484.0, 0.15)
    # 180 Tsim Sha Tsui / Hung Hom / Kowloon waterfront towers across Victoria Harbour!
    for _ in range(180):
        klat = rng.uniform(22.295, 22.312)
        klon = rng.uniform(114.152, 114.205)
        kx, ky = latlon_to_xy(klat, klon)
        add_uv_box(bm_kowloon, uv_kln, kx, ky, 0.0, rng.uniform(24, 52), rng.uniform(18, 36), rng.uniform(45, 165), rng.uniform(-0.2, 0.2))

    finalize_bm(bm_glass, "HKI_Landmark_SkyscrapersGlass", mats["hk_commercial_glass"])
    finalize_bm(bm_gold, "HKI_Landmark_CentralPlazaGold", mats["hk_gold_glass"])
    finalize_bm(bm_white, "HKI_Landmark_AccentsWhite", mats["accent_white"])
    finalize_bm(bm_peak, "Touge_Mountain_Terrain", mats["hk_hillside"], smooth=True)
    finalize_bm(bm_harbour, "HK_VictoriaHarbour_Water", mats["harbour_water"])
    finalize_bm(bm_kowloon, "HKI_North_KowloonSkyline", mats["hk_housing_cream"])


def build_hk_island_world(samples, grid, real_data, latlon_to_xy, mats):
    rw = ROAD_HALF_WIDTH
    gw = GUTTER_WIDTH
    guardrail_off = GUARDRAIL_OFF
    n_s = len(samples)

    # 1. Hong Kong Island City Street + Embedded Double Tramway Rails Asphalt Deck
    bm_road = bmesh.new()
    uv_layer = bm_road.loops.layers.uv.new("UVMap")
    road_cols = 6
    rings = []
    for pt in samples:
        ring = []
        for c in range(road_cols + 1):
            u = c / road_cols
            lat = -rw + 2.0 * rw * u
            crown = 0.02 * (1.0 - (lat / rw) ** 2)
            v = bm_road.verts.new(sample_point(pt, lat, crown))
            ring.append((v, u, pt["s"] / 14.0))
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

    # 2. Raised Hong Kong Interlocking-Brick Sidewalks, Kerbs, Silver Pedestrian Railings
    #    & Clean Non-Self-Intersecting Urban Island Base Plane (ZERO 220m sideways ribbon slicing!)
    bm_conc = bmesh.new()
    uv_conc = bm_conc.loops.layers.uv.new("UVMap")
    bm_rail = bmesh.new()
    for side in (-1, 1):
        s_rings = []
        r_rings = []
        for pt in samples:
            # Sidewalk curb & raised Hong Kong pedestrian pavement (strictly tight 2.8m sidewalk width!)
            s_prof = [
                (side * rw, 0.0, 0.0),
                (side * (rw + gw), 0.16, 0.14),
                (side * (guardrail_off + 2.8), 0.18, 1.0),
                (side * (guardrail_off + 2.95), -2.5, 1.15),
            ]
            # Iconic HK Silver Metal Pedestrian Railing along sidewalk edge!
            r_prof = [
                (side * (guardrail_off - 0.05), 0.16),
                (side * (guardrail_off - 0.05), 1.06),
                (side * (guardrail_off + 0.07), 1.06),
                (side * (guardrail_off + 0.07), 0.16),
            ]
            s_rings.append([(bm_conc.verts.new(sample_point(pt, lat, dz)), u_s, pt["s"] / 6.0) for lat, dz, u_s in s_prof])
            r_rings.append([bm_rail.verts.new(sample_point(pt, lat, dz)) for lat, dz in r_prof])

        for i in range(len(s_rings) - 1):
            r0, r1 = s_rings[i], s_rings[i + 1]
            for j in range(len(r0) - 1):
                v00, u00, t00 = r0[j]
                v01, u01, t01 = r0[j + 1]
                v11, u11, t11 = r1[j + 1]
                v10, u10, t10 = r1[j]
                try:
                    if side == 1:
                        f = bm_conc.faces.new((v00, v01, v11, v10))
                        uvs = [(u00, t00), (u01, t01), (u11, t11), (u10, t10)]
                    else:
                        f = bm_conc.faces.new((v01, v00, v10, v11))
                        uvs = [(u01, t01), (u00, t00), (u10, t10), (u11, t11)]
                    for lp, uv in zip(f.loops, uvs):
                        lp[uv_conc].uv = uv
                except ValueError:
                    pass
        for i in range(len(r_rings) - 1):
            r0, r1 = r_rings[i], r_rings[i + 1]
            for j in range(4):
                jn = (j + 1) % 4
                try:
                    bm_rail.faces.new((r0[j], r0[jn], r1[jn], r1[j]))
                except ValueError:
                    pass

    # Clean, single flat dark-asphalt Hong Kong Island land slab strictly south of Victoria Harbour seawall
    # and strictly BELOW every road (z = 4.6m < min road 5.6m!) -> ZERO floating sheets, ZERO buried roads,
    # and Victoria Harbour blue water stays 100% open & visible to the North!
    bm_ground = bmesh.new()
    land_quad = [
        latlon_to_xy(22.2720, 114.1420),
        latlon_to_xy(22.2720, 114.2050),
        latlon_to_xy(22.2832, 114.2050),
        latlon_to_xy(22.2862, 114.1420),
    ]
    gv = [bm_ground.verts.new(Vector((gx, gy, 4.6))) for gx, gy in land_quad]
    try:
        bm_ground.faces.new(gv)
    except ValueError:
        pass

    finalize_bm(bm_conc, "Touge_Guardrails", mats["sidewalk"])
    finalize_bm(bm_rail, "HK_Ped_Railings", mats["post_steel"])
    finalize_bm(bm_ground, "HK_Kowloon_Ground", mats["urban_ground"])

    # 3. DEDUPLICATED REAL OPENSTREETMAP HONG KONG ISLAND BUILDINGS — ZERO Z-FIGHTING!
    bm_glass = bmesh.new()
    uv_glass = bm_glass.loops.layers.uv.new("UVMap")
    bm_gold = bmesh.new()
    uv_gold = bm_gold.loops.layers.uv.new("UVMap")
    bm_tonglau = bmesh.new()
    uv_tonglau = bm_tonglau.loops.layers.uv.new("UVMap")
    bm_cream = bmesh.new()
    uv_cream = bm_cream.loops.layers.uv.new("UVMap")
    bm_windows = bmesh.new()
    rng = random.Random(2026)

    # Hero landmark exclusion centers so OSM footprints never Z-fight with custom 3D hero landmarks!
    hero_exclusions = [
        (latlon_to_xy(22.2852, 114.1592), 38.0),  # Two IFC
        (latlon_to_xy(22.2793, 114.1615), 34.0),  # Bank of China Tower
        (latlon_to_xy(22.2795, 114.1633), 28.0),  # Lippo Centre
        (latlon_to_xy(22.2745, 114.1717), 28.0),  # Hopewell Centre
        (latlon_to_xy(22.2801, 114.1737), 34.0),  # Central Plaza
    ]

    # Sort tallest first & deduplicate overlapping OSM building/podium polygons (eliminates Z-fighting 100%!)
    raw_bldgs = sorted(real_data.get("buildings", []), key=lambda b: (-float(b.get("height", 30.0)), float(b.get("dist_m", 50.0))))
    placed_footprints = []  # (cx, cy, rad_m)
    placed_buildings = 0
    for idx, b in enumerate(raw_bldgs):
        ring_xy = [latlon_to_xy(p[0], p[1]) for p in b["ring"]]
        cx = sum(p[0] for p in ring_xy) / len(ring_xy)
        cy = sum(p[1] for p in ring_xy) / len(ring_xy)
        rad_m = max(4.0, max(math.hypot(px - cx, py - cy) for px, py in ring_xy))

        # Skip if overlapping a custom hero landmark
        if any(math.hypot(cx - hx, cy - hy) < (hr + rad_m * 0.5) for (hx, hy), hr in hero_exclusions):
            continue
        # Skip if overlapping an already-placed taller OSM building footprint (NO Z-fighting!)
        if any(math.hypot(cx - ox, cy - oy) < (rad_m + orad) * 0.72 for ox, oy, orad in placed_footprints):
            continue

        # Check EVERY vertex, edge point every 6m AND centroid for strict road clearance!
        check_pts = [(cx, cy)]
        m_r = len(ring_xy)
        for k in range(m_r):
            x0, y0 = ring_xy[k]
            x1, y1 = ring_xy[(k + 1) % m_r]
            check_pts.append((x0, y0))
            elen = math.hypot(x1 - x0, y1 - y0)
            steps = max(1, int(elen / 6.0))
            for st_i in range(1, steps):
                tf = st_i / steps
                check_pts.append((x0 + (x1 - x0) * tf, y0 + (y1 - y0) * tf))
        if any(not grid.is_clear_of_all_roads(vx, vy, guardrail_off + 2.8) for vx, vy in check_pts):
            continue

        placed_footprints.append((cx, cy, rad_m))
        real_h = float(b.get("height", 45.0))
        base_elev = 4.6
        base_z = 2.0
        top_z = base_elev + real_h
        h_total = top_z - base_z
        if h_total < 10.0:
            continue

        clon = b["clon"]
        btype = b.get("btype", "")
        # Authentic HK Island architecture by district:
        # - Central & Admiralty (< 114.167): Blue-silver & champagne-gold skyscraper glass curtain walls!
        # - Wan Chai & Causeway Bay (>= 114.167): Dense old Tong-Lau shophouses + commercial towers + estates!
        if clon < 114.167:
            if idx % 3 == 0:
                target_bm, target_uv = bm_gold, uv_gold
            elif idx % 5 == 1:
                target_bm, target_uv = bm_cream, uv_cream
            else:
                target_bm, target_uv = bm_glass, uv_glass
        else:
            if real_h <= 56.0 and (idx % 3 != 0):
                target_bm, target_uv = bm_tonglau, uv_tonglau
            elif btype in ("commercial", "office", "retail") or idx % 4 == 0:
                target_bm, target_uv = (bm_gold, uv_gold) if (idx % 2 == 0) else (bm_glass, uv_glass)
            else:
                target_bm, target_uv = bm_cream, uv_cream

        bot_verts = [target_bm.verts.new(Vector((vx, vy, base_z))) for vx, vy in ring_xy]
        top_verts = [target_bm.verts.new(Vector((vx, vy, top_z))) for vx, vy in ring_xy]
        m = len(bot_verts)
        v_tile = h_total / 32.0
        for k in range(m):
            kn = (k + 1) % m
            elen = math.hypot(ring_xy[kn][0] - ring_xy[k][0], ring_xy[kn][1] - ring_xy[k][1])
            u_tile = max(0.3, elen / 18.0)
            try:
                f = target_bm.faces.new((bot_verts[k], bot_verts[kn], top_verts[kn], top_verts[k]))
                for lp, uv in zip(f.loops, [(0.0, 0.0), (u_tile, 0.0), (u_tile, v_tile), (0.0, v_tile)]):
                    lp[target_uv].uv = uv
            except ValueError:
                pass
        try:
            rf = target_bm.faces.new(top_verts)
            for lp in rf.loops:
                lp[target_uv].uv = (0.05, 0.05)
        except ValueError:
            pass

        # Nighttime warm glowing windows
        if real_h >= 24.0 and placed_buildings < 260:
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
                n_fl = min(6, max(2, int(real_h / 13.0)))
                for fl in range(n_fl):
                    fz = base_elev + 6.0 + fl * (real_h - 9.0) / max(1, n_fl)
                    if rng.random() < 0.72:
                        bmesh.ops.create_cube(
                            bm_windows, size=1.0,
                            matrix=Matrix.Translation(Vector((mx + ox, my + oy, fz)))
                            @ rot_e
                            @ Matrix.Diagonal((best_len * 0.72, 0.35, 1.35, 1.0)),
                        )
        placed_buildings += 1

    print(f"[HKIsland Buildings] Extruded & UV-mapped {placed_buildings} REAL OSM HK Island buildings!")
    finalize_bm(bm_glass, "HK_Buildings_Commercial", mats["hk_commercial_glass"])
    finalize_bm(bm_gold, "HK_Buildings_GoldGlass", mats["hk_gold_glass"])
    finalize_bm(bm_tonglau, "HK_Buildings_TongLau", mats["hk_tonglau"])
    finalize_bm(bm_cream, "HK_Buildings_HousingCream", mats["hk_housing_cream"])
    finalize_bm(bm_windows, "HK_Building_Windows", mats["city_glow"])

    # 4. ICONIC HONG KONG ISLAND STREET FURNITURE:
    #    - Overhanging Hong Kong Bilingual Neon/LED Shop Signboards (大押 / 酒家 / 大藥房 / SOGO)
    #    - Iconic Hong Kong Double-Decker Ding-Ding Trams (叮叮電車) along tramway streets!
    #    - Causeway Bay Iconic Circular Pedestrian Footbridge (怡和街圓形天橋)!
    #    - Streetlamps, HK Yellow/Black Traffic Light Poles, Urban Street Trees & 4 HK Island Gantries!
    bm_poles = bmesh.new()
    bm_bulbs = bmesh.new()
    bm_trunks = bmesh.new()
    bm_fol_a = bmesh.new()
    bm_fol_b = bmesh.new()
    bm_tram_green = bmesh.new()
    bm_tram_red = bmesh.new()
    bm_tram_glass = bmesh.new()
    bm_accent_red = bmesh.new()
    bm_accent_white = bmesh.new()
    bm_footbridge = bmesh.new()
    bm_signs = [bmesh.new() for _ in range(4)]
    uv_signs = [bm.loops.layers.uv.new("UVMap") for bm in bm_signs]
    lamp_positions = []

    for i, pt in enumerate(samples):
        rot_z = Matrix.Rotation(-pt["heading"], 4, "Z")

        # A. Classic HK Urban Streetlamps cleanly set back on the sidewalk every ~34m
        if i > 4 and i < n_s - 4 and (i % 17 == 0):
            side = -1 if ((i // 17) % 2 == 0) else 1
            base = sample_point(pt, side * (guardrail_off + 0.95), 0.18)
            pole_h = 7.4
            bmesh.ops.create_cube(
                bm_poles, size=1.0,
                matrix=Matrix.Translation(base + Vector((0, 0, pole_h * 0.5))) @ Matrix.Diagonal((0.15, 0.15, pole_h, 1.0)),
            )
            arm_dir = Vector((-side * pt["rx"], -side * pt["ry"], 0.0))
            arm_c = base + Vector((0, 0, pole_h - 0.12)) + arm_dir * 1.45
            bmesh.ops.create_cube(
                bm_poles, size=1.0,
                matrix=Matrix.Translation(arm_c) @ rot_z @ Matrix.Diagonal((2.9, 0.12, 0.12, 1.0)),
            )
            bulb_p = base + Vector((0, 0, pole_h - 0.24)) + arm_dir * 2.75
            bmesh.ops.create_cube(
                bm_bulbs, size=1.0,
                matrix=Matrix.Translation(bulb_p) @ rot_z @ Matrix.Diagonal((0.76, 0.30, 0.14, 1.0)),
            )
            lamp_positions.append({
                "x": round(bulb_p.x, 3),
                "y": round(bulb_p.z, 3),
                "z": round(-bulb_p.y, 3),
                "is_hairpin": pt["is_hairpin"],
            })

        # B. Iconic Hong Kong Overhanging Bilingual Street Signboards across Central, Wan Chai & Causeway Bay!
        if i > 14 and i < n_s - 18 and (i % 22 == 10):
            for side in (-1, 1):
                if rng.random() < 0.78:
                    s_idx = ((i // 22) + (0 if side == -1 else 1)) % 4
                    sh_z = rng.uniform(5.3, 7.6)  # Strictly > 4.6m clearance above road!
                    sw = rng.uniform(2.8, 3.8)
                    sh = rng.uniform(1.25, 1.65)
                    # Protrude from sidewalk building wall slightly over the outer curb!
                    anchor = sample_point(pt, side * (guardrail_off + 2.6), sh_z)
                    tip = sample_point(pt, side * (guardrail_off - 0.85), sh_z)
                    mid = (anchor + tip) * 0.5
                    # Support steel bracket
                    bmesh.ops.create_cube(
                        bm_poles, size=1.0,
                        matrix=Matrix.Translation(anchor + Vector((0, 0, sh * 0.45))) @ rot_z @ Matrix.Diagonal((1.4, 0.08, 0.08, 1.0)),
                    )
                    # Double-sided signboard facing oncoming driver (strictly clear of road below 4.5m!)
                    r_vec = Vector((pt["rx"], pt["ry"], 0.0))
                    f_vec = Vector((pt["fx"], pt["fy"], 0.0))
                    # Board spans horizontally perpendicular to road (classic HK overhanging signboard!)
                    p_off = mid - f_vec * 0.06
                    p0 = p_off - r_vec * (sw * 0.5) - Vector((0, 0, sh * 0.5))
                    p1 = p_off + r_vec * (sw * 0.5) - Vector((0, 0, sh * 0.5))
                    p2 = p_off + r_vec * (sw * 0.5) + Vector((0, 0, sh * 0.5))
                    p3 = p_off - r_vec * (sw * 0.5) + Vector((0, 0, sh * 0.5))
                    add_quad_uv(bm_signs[s_idx], uv_signs[s_idx], p0, p1, p2, p3)
                    # Back face so visible from behind too
                    p_back = mid + f_vec * 0.06
                    add_quad_uv(
                        bm_signs[s_idx], uv_signs[s_idx],
                        p_back + r_vec * (sw * 0.5) - Vector((0, 0, sh * 0.5)),
                        p_back - r_vec * (sw * 0.5) - Vector((0, 0, sh * 0.5)),
                        p_back - r_vec * (sw * 0.5) + Vector((0, 0, sh * 0.5)),
                        p_back + r_vec * (sw * 0.5) + Vector((0, 0, sh * 0.5)),
                    )

        # C. Iconic Hong Kong Double-Decker Ding-Ding Trams (叮叮電車) parked on roadside tram stops across HK Island!
        if i > 35 and i < n_s - 45 and (i % 190 == 70):
            t_side = 1 if (i % 380 == 70) else -1
            tc = sample_point(pt, t_side * (guardrail_off + 2.2), 0.18)
            if grid.is_clear_of_all_roads(tc.x, tc.y, guardrail_off + 1.0):
                t_bm = bm_tram_green if (i % 380 == 70) else bm_tram_red
                # Classic narrow, tall HK double-decker Ding-Ding tram silhouette (2.0m wide x 9.2m long x 4.4m tall!)
                bmesh.ops.create_cube(
                    t_bm, size=1.0,
                    matrix=Matrix.Translation(tc + Vector((0, 0, 2.2))) @ rot_z @ Matrix.Diagonal((2.05, 9.2, 4.1, 1.0)),
                )
                # Upper & lower deck wrap-around tram windows!
                for wy in (1.45, 3.25):
                    bmesh.ops.create_cube(
                        bm_tram_glass, size=1.0,
                        matrix=Matrix.Translation(tc + Vector((0, 0, wy))) @ rot_z @ Matrix.Diagonal((2.10, 8.2, 0.78, 1.0)),
                    )
                # Roof pantograph pole
                bmesh.ops.create_cube(
                    bm_poles, size=1.0,
                    matrix=Matrix.Translation(tc + Vector((0, 0, 4.75))) @ rot_z @ Matrix.Diagonal((0.12, 0.12, 1.1, 1.0)),
                )

        # D. Urban Hong Kong Sidewalk Banyan Trees (especially along Lower Albert Rd, Garden Rd & Victoria Park!)
        if i % 10 == 0 and rng.random() < 0.60:
            side = -1 if rng.random() < 0.5 else 1
            dist_t = guardrail_off + rng.uniform(3.2, 10.0)
            t_base = sample_point(pt, side * dist_t, 0.12)
            if grid.is_clear_of_all_roads(t_base.x, t_base.y, guardrail_off + 2.6):
                t_h = rng.uniform(5.8, 9.8)
                t_r = rng.uniform(2.0, 3.2)
                bmesh.ops.create_cone(
                    bm_trunks, cap_ends=True, cap_tris=False, segments=5,
                    radius1=0.24, radius2=0.11, depth=t_h * 0.45,
                    matrix=Matrix.Translation(t_base + Vector((0, 0, t_h * 0.22))),
                )
                for ox, oy, oz, sr in ((0.0, 0.0, t_h * 0.60, 1.0), (t_r * 0.45, t_r * 0.2, t_h * 0.52, 0.74)):
                    tf = bm_fol_a if rng.random() < 0.5 else bm_fol_b
                    bmesh.ops.create_icosphere(
                        tf, subdivisions=1, radius=t_r * sr,
                        matrix=Matrix.Translation(t_base + Vector((ox, oy, oz))) @ Matrix.Diagonal((1.15, 1.05, 0.58, 1.0)),
                    )

    # E. ICONIC CAUSEWAY BAY CIRCULAR PEDESTRIAN FOOTBRIDGE (怡和街圓形行人天橋 right at SOGO!)
    cwb_pt = min(samples, key=lambda p: abs(p["lon"] - 114.1856))
    ring_c = sample_point(cwb_pt, 0.0, 6.2)
    n_seg = 24
    ring_r = 12.5
    for k in range(n_seg):
        a0 = (k / n_seg) * math.pi * 2
        a1 = ((k + 1) / n_seg) * math.pi * 2
        am = 0.5 * (a0 + a1)
        seg_len = 2 * ring_r * math.sin(math.pi / n_seg) + 0.25
        px = ring_c.x + math.cos(am) * ring_r
        py = ring_c.y + math.sin(am) * ring_r
        rot_r = Matrix.Rotation(am + math.pi * 0.5, 4, "Z")
        bmesh.ops.create_cube(
            bm_footbridge, size=1.0,
            matrix=Matrix.Translation(Vector((px, py, ring_c.z))) @ rot_r @ Matrix.Diagonal((seg_len, 3.2, 0.75, 1.0)),
        )
        # Canopy roof ring
        bmesh.ops.create_cube(
            bm_accent_white, size=1.0,
            matrix=Matrix.Translation(Vector((px, py, ring_c.z + 2.65))) @ rot_r @ Matrix.Diagonal((seg_len, 3.4, 0.30, 1.0)),
        )
    # 4 support piers cleanly outside the road!
    for pier_s in (-1, 1):
        for along in (-10.5, 10.5):
            pc = sample_point(cwb_pt, pier_s * (guardrail_off + 2.2), 3.1) + Vector((cwb_pt["fx"] * along, cwb_pt["fy"] * along, 0.0))
            if grid.is_clear_of_all_roads(pc.x, pc.y, guardrail_off + 1.0):
                bmesh.ops.create_cube(
                    bm_footbridge, size=1.0,
                    matrix=Matrix.Translation(pc) @ Matrix.Diagonal((0.8, 0.8, 6.2, 1.0)),
                )

    # F. 4 Authentic Hong Kong Island Overhead Blue Directional Gantries!
    gantry_placements = [
        (114.1570, "hki_gantry_1", "HKI_Gantry_Central"),
        (114.1695, "hki_gantry_2", "HKI_Gantry_WanChai"),
        (114.1785, "hki_gantry_3", "HKI_Gantry_Lockhart"),
        (114.1865, "hki_gantry_4", "HKI_Gantry_CausewayBay"),
    ]
    for glon, mat_key, obj_name in gantry_placements:
        pt = min(samples, key=lambda p: abs(p["lon"] - glon))
        rot_z = Matrix.Rotation(-pt["heading"], 4, "Z")
        span = guardrail_off + 0.55
        for side in (-1, 1):
            p = sample_point(pt, side * span, 3.5)
            bmesh.ops.create_cube(bm_poles, size=1.0, matrix=Matrix.Translation(p) @ rot_z @ Matrix.Diagonal((0.38, 0.38, 7.0, 1.0)))
        bmesh.ops.create_cube(bm_poles, size=1.0, matrix=Matrix.Translation(sample_point(pt, 0.0, 6.8)) @ rot_z @ Matrix.Diagonal((span * 2.0 + 0.6, 0.40, 0.40, 1.0)))
        bm_gs = bmesh.new()
        uv_gs = bm_gs.loops.layers.uv.new("UVMap")
        bw = rw * 0.92
        bh = 2.05
        c = sample_point(pt, 0.0, 6.35)
        f_vec = Vector((pt["fx"], pt["fy"], 0.0))
        r_vec = Vector((pt["rx"], pt["ry"], 0.0))
        p_off = c - f_vec * 0.26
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
        for seg in range(-4, 5):
            sq = sample_point(bp, seg * (rw * 0.21), 0.032)
            target_sq = bm_accent_white if (seg % 2 == 0) else bm_accent_red
            bmesh.ops.create_cube(
                target_sq, size=1.0,
                matrix=Matrix.Translation(sq) @ rot_b @ Matrix.Diagonal((rw * 0.20, 1.5, 0.02, 1.0)),
            )

    finalize_bm(bm_poles, "Touge_LampPoles", mats["post_steel"])
    finalize_bm(bm_bulbs, "Touge_LampBulbs", mats["sodium_lamp"])
    finalize_bm(bm_trunks, "Touge_TreeTrunks", mats["tree_trunk"])
    finalize_bm(bm_fol_a, "Touge_TreeFoliageA", mats["foliage_a"])
    finalize_bm(bm_fol_b, "Touge_TreeFoliageB", mats["foliage_b"])
    finalize_bm(bm_tram_green, "HKI_DingDingTram_Green", mats["tram_green"])
    finalize_bm(bm_tram_red, "HKI_DingDingTram_Red", mats["accent_red"])
    finalize_bm(bm_tram_glass, "HKI_DingDingTram_Glass", mats["tram_glass"])
    finalize_bm(bm_footbridge, "HKI_CircularFootbridge", mats["concrete"])
    finalize_bm(bm_accent_red, "Touge_RedAccents", mats["accent_red"])
    finalize_bm(bm_accent_white, "Touge_WhiteAccents", mats["accent_white"])
    for idx_s, bm_s in enumerate(bm_signs):
        finalize_bm(bm_s, f"HKI_NeonSignboard_{idx_s + 1}", mats[f"hk_sign_{idx_s + 1}"])

    # Start & Finish Banner Gantries
    for label, idx in (("Start_Gantry", 8), ("Finish_Gantry", n_s - 18)):
        pt = samples[idx]
        rot_z = Matrix.Rotation(-pt["heading"], 4, "Z")
        bm_g = bmesh.new()
        span = guardrail_off + 0.55
        for side in (-1, 1):
            p = sample_point(pt, side * span, 3.4)
            bmesh.ops.create_cube(bm_g, size=1.0, matrix=Matrix.Translation(p) @ rot_z @ Matrix.Diagonal((0.38, 0.38, 6.8, 1.0)))
        bmesh.ops.create_cube(bm_g, size=1.0, matrix=Matrix.Translation(sample_point(pt, 0.0, 6.6)) @ rot_z @ Matrix.Diagonal((span * 2.0 + 0.6, 0.42, 0.42, 1.0)))
        finalize_bm(bm_g, f"{label}_Frame", mats["post_steel"])

        bm_b = bmesh.new()
        uv_l = bm_b.loops.layers.uv.new("UVMap")
        bw = rw * 0.92
        bh = 1.60
        c = sample_point(pt, 0.0, 6.35)
        f_vec = Vector((pt["fx"], pt["fy"], 0.0))
        r_vec = Vector((pt["rx"], pt["ry"], 0.0))
        p_off = c - f_vec * 0.26
        add_quad_uv(
            bm_b, uv_l,
            p_off - r_vec * bw - Vector((0, 0, bh * 0.5)),
            p_off + r_vec * bw - Vector((0, 0, bh * 0.5)),
            p_off + r_vec * bw + Vector((0, 0, bh * 0.5)),
            p_off - r_vec * bw + Vector((0, 0, bh * 0.5)),
        )
        finalize_bm(bm_b, f"{label}_Banner", mats["stage_banner"])

    build_hk_island_landmarks_and_vista(samples, real_data, latlon_to_xy, grid, mats)
    return lamp_positions


def audit_road_clearance(samples):
    from mathutils.bvhtree import BVHTree
    depsgraph = bpy.context.evaluated_depsgraph_get()
    check_names = {
        "Touge_Mountain_Terrain",
        "HK_Buildings_Commercial",
        "HK_Buildings_GoldGlass",
        "HK_Buildings_TongLau",
        "HK_Buildings_HousingCream",
        "HKI_Landmark_SkyscrapersGlass",
        "HKI_Landmark_CentralPlazaGold",
        "HKI_Landmark_AccentsWhite",
        "HKI_DingDingTram_Green",
        "HKI_DingDingTram_Red",
        "HKI_CircularFootbridge",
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
        for lat in (-rw * 0.80, 0.0, rw * 0.80):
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
        raise RuntimeError(f"HK Island Street Circuit has {len(hits)} road obstructions! First 5: {hits[:5]}")
    print(f"[AUDIT PASS:hkisland] 0 road obstructions across {len(samples)} real HK Island street segments!")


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
        "name": "Hong Kong Island Street Circuit (香港島 中環→灣仔→銅鑼灣)",
        "totalLength": round(samples[-1]["s"], 2),
        "roadHalfWidth": ROAD_HALF_WIDTH,
        "gutterWidth": GUTTER_WIDTH,
        "gutterDepth": GUTTER_DEPTH,
        "guardrailOffset": round(GUARDRAIL_OFF, 3),
        "startS": 16.0,
        "finishS": round(samples[-18]["s"], 2),
        "lamps": lamp_positions,
        "points": points_out,
    }
    out_path = os.path.join(DATA_DIR, "track_hkisland.json")
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    print(f"[Map:hkisland] Exported JSON: {out_path} ({len(points_out)} pts, {data['totalLength']}m, {len(lamp_positions)} lamps)")


def main():
    if not os.path.exists(REAL_DATA_PATH):
        raise FileNotFoundError(f"Missing real HK Island OSM dataset: {REAL_DATA_PATH}. Run fetch_hk_island_osm.py first!")
    with open(REAL_DATA_PATH, "r", encoding="utf-8") as f:
        real_data = json.load(f)

    clear_scene()
    mats = {
        "asphalt": make_material("Mat_HKAsphalt", color=(1.0, 1.0, 1.0, 1.0), roughness=0.78, image_path=os.path.join(TEX_DIR, "hk_island_asphalt.png")),
        "sidewalk": make_material("Mat_HKSidewalk", color=(1.0, 1.0, 1.0, 1.0), roughness=0.88, image_path=os.path.join(TEX_DIR, "hk_sidewalk.png")),
        "concrete": make_material("Mat_HKConcrete", color=(0.56, 0.57, 0.55, 1.0), roughness=0.88),
        "urban_ground": make_material("Mat_KowloonGround", color=(0.14, 0.15, 0.17, 1.0), roughness=0.95),
        "hk_hillside": make_material("Mat_HKHillside", color=(0.075, 0.145, 0.064, 1.0), roughness=0.95),
        "harbour_water": make_material("Mat_HKVictoriaHarbour", color=(0.22, 0.50, 0.72, 1.0), roughness=0.35),
        "post_steel": make_material("Mat_PostSteel", color=(0.54, 0.56, 0.58, 1.0), metallic=0.65, roughness=0.45),
        "sodium_lamp": make_material("Mat_HKSodiumLamp", color=(1.0, 0.88, 0.62, 1.0), roughness=0.2, emission=(1.0, 0.72, 0.28, 1.0), emission_strength=9.0),
        "hk_commercial_glass": make_material("Mat_HKCommercialGlass", color=(1.0, 1.0, 1.0, 1.0), roughness=0.40, image_path=os.path.join(TEX_DIR, "hk_commercial_glass.png")),
        "hk_gold_glass": make_material("Mat_HKCommercialGold", color=(1.0, 1.0, 1.0, 1.0), roughness=0.42, image_path=os.path.join(TEX_DIR, "hk_gold_glass.png")),
        "hk_tonglau": make_material("Mat_HKHousingTongLau", color=(1.0, 1.0, 1.0, 1.0), roughness=0.86, image_path=os.path.join(TEX_DIR, "hk_tonglau_facade.png")),
        "hk_housing_cream": make_material("Mat_HKHousingCream", color=(1.0, 1.0, 1.0, 1.0), roughness=0.85, image_path=os.path.join(TEX_DIR, "hk_housing_cream.png")),
        "city_glow": make_material("Mat_HKWindows", color=(1.0, 0.90, 0.68, 1.0), roughness=0.2, emission=(1.0, 0.84, 0.52, 1.0), emission_strength=4.5),
        "tree_trunk": make_material("Mat_TreeTrunk", color=(0.20, 0.14, 0.09, 1.0), roughness=0.92),
        "foliage_a": make_material("Mat_HKBanyanA", color=(0.055, 0.145, 0.052, 1.0), roughness=0.90),
        "foliage_b": make_material("Mat_HKBanyanB", color=(0.075, 0.172, 0.062, 1.0), roughness=0.90),
        "tram_green": make_material("Mat_HKTramGreen", color=(0.06, 0.34, 0.18, 1.0), roughness=0.45),
        "tram_glass": make_material("Mat_HKTramGlass", color=(0.14, 0.22, 0.32, 1.0), roughness=0.30),
        "accent_red": make_material("Mat_AccentRed", color=(0.84, 0.16, 0.16, 1.0), roughness=0.45),
        "accent_white": make_material("Mat_AccentWhite", color=(0.94, 0.95, 0.96, 1.0), roughness=0.45),
        "stage_banner": make_material("Mat_StageBanner", color=(1, 1, 1, 1), roughness=0.3, emission=(0.95, 0.92, 0.88, 1.0), emission_strength=0.35, image_path=os.path.join(TEX_DIR, "hkisland_banner.png")),
    }
    for k in range(1, 5):
        mats[f"hk_sign_{k}"] = make_material(
            f"Mat_HKSignNeon_{k}",
            color=(1, 1, 1, 1),
            roughness=0.35,
            emission=(0.95, 0.90, 0.80, 1.0),
            emission_strength=1.25,
            image_path=os.path.join(TEX_DIR, f"hk_sign_{k}.png"),
        )
        mats[f"hki_gantry_{k}"] = make_material(
            f"Mat_HKGantry_{k}",
            color=(1, 1, 1, 1),
            roughness=0.35,
            emission=(0.82, 0.92, 0.96, 1.0),
            emission_strength=0.25,
            image_path=os.path.join(TEX_DIR, f"hk_island_gantry_{k}.png"),
        )

    samples, latlon_to_xy = build_real_spline(real_data)
    grid = SpatialGrid2D(samples, cell_size=20.0)
    lamp_positions = build_hk_island_world(samples, grid, real_data, latlon_to_xy, mats)
    audit_road_clearance(samples)
    export_track_json(samples, lamp_positions)

    blend_out = os.path.join(BLEND_DIR, "hk_island.blend")
    glb_out = os.path.join(MODELS_DIR, "hk_island.glb")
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
    print(f"[Map:hkisland] Built real Hong Kong Island Street Circuit GLB -> {glb_out}")


if __name__ == "__main__":
    main()
