"""
Fetch REAL Hong Kong Lung Cheung Road (龍翔道) geometry, real SRTM elevations,
real northern Kowloon mountain terrain (Beacon Hill 457m / Lion Rock 495m),
and REAL OpenStreetMap building footprints & heights along the corridor!

Saves clean cached dataset to: blend_sources/hk_lungcheung_real.json
"""

import json
import math
import os
import time
import urllib.parse
import urllib.request

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
OUT_PATH = os.path.join(ROOT_DIR, "blend_sources", "hk_lungcheung_real.json")
os.makedirs(os.path.dirname(OUT_PATH), exist_ok=True)

OVERPASS_MIRRORS = [
    "https://overpass-api.de/api/interpreter",
    "https://lz4.overpass-api.de/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
]


def query_overpass(ql: str, label: str):
    payload = ("data=" + urllib.parse.quote(ql)).encode("utf-8")
    last_err = None
    for url in OVERPASS_MIRRORS:
        for attempt in range(2):
            try:
                print(f"[OSM:{label}] Trying {url} (attempt {attempt + 1})...")
                req = urllib.request.Request(url, data=payload)
                req.add_header("User-Agent", "InitialD-Touge-HK-MapBuilder/1.0")
                with urllib.request.urlopen(req, timeout=45) as resp:
                    data = json.loads(resp.read().decode("utf-8"))
                    print(f"[OSM:{label}] Success! {len(data.get('elements', []))} elements from {url}")
                    return data
            except Exception as exc:
                last_err = exc
                print(f"[OSM:{label}] Failed on {url}: {exc}")
                time.sleep(1.5)
    raise RuntimeError(f"All Overpass mirrors failed for {label}: {last_err}")


def fetch_elevations(lat_lon_pairs):
    """Fetch real SRTM/DEM elevations (meters above sea level) with gentle pacing & OpenTopoData fallback."""
    elevs = []
    batch_size = 95
    for i in range(0, len(lat_lon_pairs), batch_size):
        batch = lat_lon_pairs[i : i + batch_size]
        lats = ",".join(f"{lat:.5f}" for lat, _ in batch)
        lons = ",".join(f"{lon:.5f}" for _, lon in batch)
        om_url = f"https://api.open-meteo.com/v1/elevation?latitude={lats}&longitude={lons}"
        otd_locs = "|".join(f"{lat:.5f},{lon:.5f}" for lat, lon in batch)
        otd_url = f"https://api.opentopodata.org/v1/srtm30m?locations={otd_locs}"

        got = None
        for url, parser in (
            (om_url, lambda d: d["elevation"]),
            (otd_url, lambda d: [r["elevation"] for r in d["results"]]),
        ):
            for attempt in range(2):
                try:
                    req = urllib.request.Request(url)
                    req.add_header("User-Agent", "InitialD-Touge-HK-MapBuilder/1.0")
                    with urllib.request.urlopen(req, timeout=25) as resp:
                        got = parser(json.loads(resp.read().decode("utf-8")))
                        break
                except Exception as exc:
                    print(f"[ELEV] {url[:42]}... batch {i} attempt {attempt + 1} failed: {exc}")
                    time.sleep(2.5)
            if got is not None:
                break
        if got is None:
            raise RuntimeError(f"All elevation APIs failed on batch {i}")
        elevs.extend(got)
        time.sleep(1.5)
    return elevs


def haversine_m(lat1, lon1, lat2, lon2):
    R = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * R * math.asin(math.sqrt(a))


def stitch_eastbound_road(road_data):
    """
    Extract connected Eastbound carriageway of Lung Cheung Road (龍翔道) from Tai Wo Ping /
    Beacon Hill (west, lon ~114.162) to Choi Hung / Kwun Tong Road (east, lon ~114.209).
    """
    nodes = {}
    for el in road_data["elements"]:
        if el["type"] == "node":
            nodes[el["id"]] = (el["lat"], el["lon"])

    ways = []
    for el in road_data["elements"]:
        if el["type"] == "way":
            tags = el.get("tags", {})
            hw = tags.get("highway", "")
            if hw not in ("trunk", "primary", "secondary", "motorway"):
                continue
            nds = [nid for nid in el.get("nodes", []) if nid in nodes]
            if len(nds) < 2:
                continue
            lat0, lon0 = nodes[nds[0]]
            lat1, lon1 = nodes[nds[-1]]
            # Keep eastbound ways (increasing longitude) for our clean 3-lane eastbound run!
            if lon1 > lon0 - 0.0002:
                ways.append({
                    "id": el["id"],
                    "nodes": nds,
                    "tags": tags,
                    "start_lon": lon0,
                    "end_lon": lon1,
                    "lat0": lat0,
                    "lat1": lat1,
                })

    print(f"[Road] Candidate eastbound trunk/primary ways: {len(ways)}")
    if not ways:
        raise RuntimeError("No Lung Cheung Road ways found in OSM response!")

    # Build adjacency by start node id AND fallback nearest-endpoint stitching (handles small slip-road gaps!)
    by_start = {}
    for w in ways:
        by_start.setdefault(w["nodes"][0], []).append(w)

    # Pick westernmost Lung Cheung Road trunk way near Tai Wo Ping / Beacon Hill (lon ~114.160..114.172)
    start_candidates = sorted(ways, key=lambda w: w["start_lon"])
    best_chain = []
    for start_w in start_candidates[:12]:
        chain = [start_w]
        used = {start_w["id"]}
        cur = start_w
        while True:
            end_nd = cur["nodes"][-1]
            el_lat, el_lon = nodes[end_nd]
            nxt_list = [w for w in by_start.get(end_nd, []) if w["id"] not in used]
            if nxt_list:
                # Prefer continuing east on main trunk road
                nxt = max(nxt_list, key=lambda w: (w["tags"].get("highway") == "trunk", w["end_lon"] - w["start_lon"]))
            else:
                # Fallback: jump small junction gap (< 85m) continuing east!
                best_gap = 85.0
                nxt = None
                for w in ways:
                    if w["id"] in used:
                        continue
                    w_lat, w_lon = nodes[w["nodes"][0]]
                    if w_lon < el_lon - 0.0003:
                        continue
                    d = haversine_m(el_lat, el_lon, w_lat, w_lon)
                    if d < best_gap:
                        best_gap = d
                        nxt = w
            if nxt is None:
                break
            chain.append(nxt)
            used.add(nxt["id"])
            cur = nxt
            if cur["end_lon"] >= 114.210:
                break
        if len(chain) > len(best_chain):
            best_chain = chain

    coords = []
    for w in best_chain:
        is_bridge = w["tags"].get("bridge") == "yes"
        is_tunnel = w["tags"].get("tunnel") == "yes"
        for idx, nid in enumerate(w["nodes"]):
            lat, lon = nodes[nid]
            if coords and haversine_m(coords[-1]["lat"], coords[-1]["lon"], lat, lon) < 1.5:
                continue
            coords.append({
                "lat": lat,
                "lon": lon,
                "bridge": is_bridge,
                "tunnel": is_tunnel,
            })

    total_len = sum(
        haversine_m(coords[i]["lat"], coords[i]["lon"], coords[i + 1]["lat"], coords[i + 1]["lon"])
        for i in range(len(coords) - 1)
    )
    print(f"[Road] Stitched {len(best_chain)} ways -> {len(coords)} GPS pts, total length = {total_len:.1f} m!")
    print(f"[Road] Start: ({coords[0]['lat']:.5f}, {coords[0]['lon']:.5f}) -> End: ({coords[-1]['lat']:.5f}, {coords[-1]['lon']:.5f})")
    return coords


def extract_buildings(bldg_data, road_coords):
    """
    Extract real OSM building polygons & heights within ~240m of Lung Cheung Road!
    """
    nodes = {}
    for el in bldg_data["elements"]:
        if el["type"] == "node":
            nodes[el["id"]] = (el["lat"], el["lon"])

    # Compute road bounding box + sampled points for fast proximity check
    road_pts = [(c["lat"], c["lon"]) for c in road_coords[::2]]
    buildings = []

    for el in bldg_data["elements"]:
        if el["type"] != "way":
            continue
        tags = el.get("tags", {})
        if "building" not in tags:
            continue
        nds = el.get("nodes", [])
        if len(nds) < 4:
            continue
        ring = []
        for nid in nds[:-1]:
            if nid in nodes:
                ring.append(nodes[nid])
        if len(ring) < 3:
            continue

        clat = sum(p[0] for p in ring) / len(ring)
        clon = sum(p[1] for p in ring) / len(ring)

        # Keep buildings within 240m of Lung Cheung Road (and at least 14m from centerline)
        min_d = min(haversine_m(clat, clon, rlat, rlon) for rlat, rlon in road_pts)
        if min_d > 240.0 or min_d < 13.0:
            continue

        # Parse real height or building:levels!
        height = None
        if "height" in tags:
            try:
                h_str = str(tags["height"]).replace("m", "").strip().split(";")[0]
                height = float(h_str)
            except Exception:
                pass
        if height is None and "building:levels" in tags:
            try:
                lv = float(str(tags["building:levels"]).strip().split(";")[0])
                height = max(6.0, lv * 3.15)
            except Exception:
                pass
        if height is None:
            # Hong Kong realistic default by building type
            btype = tags.get("building", "yes")
            if btype in ("apartments", "residential"):
                height = 54.0  # Classic HK public/private housing tower (~18-25F)
            elif btype in ("commercial", "retail", "office"):
                height = 38.0
            elif btype in ("school", "civic", "hospital", "temple"):
                height = 18.0
            else:
                height = 32.0

        name = tags.get("name:zh") or tags.get("name") or tags.get("name:en") or ""
        # Simplify polygon to max 12 verts to keep GLB crisp & fast
        if len(ring) > 12:
            step = max(1, len(ring) // 10)
            ring = ring[::step]

        buildings.append({
            "name": name,
            "btype": tags.get("building", "yes"),
            "height": round(min(185.0, max(6.0, height)), 1),
            "clat": round(clat, 6),
            "clon": round(clon, 6),
            "dist_m": round(min_d, 1),
            "ring": [[round(p[0], 6), round(p[1], 6)] for p in ring],
        })

    # Sort closest + tallest buildings first, cap at 550 real HK buildings so Three.js runs 120fps silky smooth!
    buildings.sort(key=lambda b: (b["dist_m"] > 130.0, -b["height"], b["dist_m"]))
    buildings = buildings[:550]
    named = [b["name"] for b in buildings if b["name"]][:15]
    print(f"[Buildings] Kept {len(buildings)} real OSM buildings along Lung Cheung Road! Sample named: {named}")
    return buildings


def main():
    # 1. Fetch real Lung Cheung Road & Ching Cheung Road eastern approach from OpenStreetMap
    road_ql = """
    [out:json][timeout:35];
    (
      way["name:en"~"Lung Cheung Road|Ching Cheung Road",i](22.330,114.150,22.352,114.215);
      way["name"~"龍翔道|呈祥道"](22.330,114.150,22.352,114.215);
    );
    out body;
    >;
    out skel qt;
    """
    road_data = query_overpass(road_ql, "Road")
    road_coords = stitch_eastbound_road(road_data)

    # 2. Fetch REAL OSM building footprints & heights along the Lung Cheung Road corridor
    min_lat = min(c["lat"] for c in road_coords) - 0.0028
    max_lat = max(c["lat"] for c in road_coords) + 0.0028
    min_lon = min(c["lon"] for c in road_coords) - 0.0025
    max_lon = max(c["lon"] for c in road_coords) + 0.0025
    bldg_ql = f"""
    [out:json][timeout:45];
    (
      way["building"]({min_lat:.5f},{min_lon:.5f},{max_lat:.5f},{max_lon:.5f});
    );
    out body;
    >;
    out skel qt;
    """
    bldg_data = query_overpass(bldg_ql, "Buildings")
    buildings = extract_buildings(bldg_data, road_coords)

    # 3. Fetch REAL topographic SRTM elevation efficiently (only 2-3 API batches total!):
    #    - Every 6th road point (~80 pts, linearly interpolated in-between)
    #    - Real DEM grid north (Beacon Hill / Lion Rock) & south (Kowloon flatlands) for exact terrain + building bases!
    print("[ELEV] Fetching real Hong Kong SRTM elevations (road + Beacon Hill/Lion Rock ridge + Kowloon grid)...")
    road_sample_idx = list(range(0, len(road_coords), 6))
    if road_sample_idx[-1] != len(road_coords) - 1:
        road_sample_idx.append(len(road_coords) - 1)
    road_sample_elevs = fetch_elevations([(road_coords[k]["lat"], road_coords[k]["lon"]) for k in road_sample_idx])

    # Interpolate road elevations smoothly between sampled indices
    for seg_i in range(len(road_sample_idx) - 1):
        i0, i1 = road_sample_idx[seg_i], road_sample_idx[seg_i + 1]
        z0, z1 = float(road_sample_elevs[seg_i]), float(road_sample_elevs[seg_i + 1])
        for k in range(i0, i1 + 1):
            t = (k - i0) / max(1, i1 - i0)
            road_coords[k]["elev"] = round(z0 + (z1 - z0) * t, 2)

    # Sample real north ridge (Beacon Hill 457m / Lion Rock 495m) AND south Kowloon urban elevation in 1 batch!
    dem_pts = []
    ridge_count = 0
    for lon_step in range(14):
        lon = min_lon + (max_lon - min_lon) * (lon_step / 13.0)
        nearest_c = min(road_coords, key=lambda c: abs(c["lon"] - lon))
        for lat_off in (0.0035, 0.0075, 0.0120):
            dem_pts.append((nearest_c["lat"] + lat_off, lon))
            ridge_count += 1
        # South Kowloon urban bench (~180m south of road)
        dem_pts.append((nearest_c["lat"] - 0.0016, lon))
    dem_elevs = fetch_elevations(dem_pts)

    ridge_samples = []
    south_samples = []
    idx_e = 0
    for lon_step in range(14):
        for _ in range(3):
            p = dem_pts[idx_e]
            ridge_samples.append({"lat": round(p[0], 6), "lon": round(p[1], 6), "elev": round(float(dem_elevs[idx_e]), 1)})
            idx_e += 1
        p = dem_pts[idx_e]
        south_samples.append({"lat": round(p[0], 6), "lon": round(p[1], 6), "elev": round(float(dem_elevs[idx_e]), 1)})
        idx_e += 1

    # Assign exact real ground elevation to each of the 550 OSM buildings from nearest road & north/south DEM!
    for b in buildings:
        nr = min(road_coords[::3], key=lambda c: (c["lat"] - b["lat"] if "lat" in b else c["lat"] - b["clat"]) ** 2 + (c["lon"] - b["clon"]) ** 2)
        if b["clat"] < nr["lat"]:
            # South (Kowloon) side: blend toward real South Kowloon DEM!
            ns = min(south_samples, key=lambda s: abs(s["lon"] - b["clon"]))
            frac = min(1.0, b["dist_m"] / 150.0)
            b["base_elev"] = round(nr["elev"] * (1.0 - frac) + ns["elev"] * frac, 1)
        else:
            # North (hillside) side: slightly elevated hillside bench
            b["base_elev"] = round(nr["elev"] + min(18.0, b["dist_m"] * 0.08), 1)

    road_elevs = [c["elev"] for c in road_coords]
    ridge_elevs = [r["elev"] for r in ridge_samples]

    out = {
        "source": "OpenStreetMap Overpass API + Open-Meteo SRTM DEM",
        "origin": {"lat": road_coords[0]["lat"], "lon": road_coords[0]["lon"]},
        "road": road_coords,
        "buildings": buildings,
        "north_ridge": ridge_samples,
    }
    with open(OUT_PATH, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    print(
        f"[DONE] Saved real HK Lung Cheung Road data -> {OUT_PATH}\n"
        f"  Road pts: {len(road_coords)} (elev {min(road_elevs):.1f}m .. {max(road_elevs):.1f}m)\n"
        f"  Real OSM Buildings: {len(buildings)}\n"
        f"  North Ridge DEM samples: {len(ridge_samples)} (peak {max(ridge_elevs):.1f}m!)"
    )


if __name__ == "__main__":
    main()
