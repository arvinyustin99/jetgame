#!/usr/bin/env python3
"""Builds src/gen/charts.js from the reference airport charts in data/charts/ (v1.6).

Each chart is georeferenced on one runway whose threshold coordinates are known (OurAirports, data/airports.json),
then turned into game geometry in the airport's local frame (a = metres along the active runway toward idents[0],
b = metres to its right, origin = middle of the active runway):
  paved   polygons (aprons and taxiways; runways are drawn from the data)      raster charts: colour segmentation
  strips  taxiway centre lines with a width                                   SVG charts: the taxiway strokes
  taxi    taxi network (nodes + edges), runways excluded                      raster: skeleton of the paved mask
  bld     building footprints with a height                                   raster: building colour; SVG: fills
  stands  parking stands (stop point, nose direction, name)                   pier hubs / rows / auto along buildings
Run: python3 tools/charts/build_charts.py   (writes src/gen/charts.js and tools/charts/out/<IATA>.png previews)
"""
import json, math, os, re, sys
import numpy as np, cv2
from skimage.morphology import skeletonize

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
CH = os.path.join(ROOT, 'data', 'charts')
OUT = os.path.join(os.path.dirname(__file__), 'out')
os.makedirs(OUT, exist_ok=True)
AP = json.load(open(os.path.join(ROOT, 'data', 'airports.json')))['airports']
LAT0, LON0 = -0.3, 101.0
MLAT, MLON = 110574.0, 111320.0 * math.cos(math.radians(LAT0))


def project(lat, lon):
    return np.array([(lon - LON0) * MLON, -(lat - LAT0) * MLAT])


class Frame:
    """Local frame of the airport's active runway (same as src/airport.js)."""
    def __init__(self, iata):
        a = AP[iata]
        self.ap = a
        self.o = project(a['lat'], a['lon'])
        h = math.radians(a['runway']['heading_true'])
        self.f = np.array([math.sin(h), -math.cos(h)])
        self.r = np.array([math.cos(h), math.sin(h)])
        self.L2 = a['runway']['length_m'] / 2
        self.W2 = a['runway']['width_m'] / 2

    def local(self, w):
        d = np.asarray(w, float) - self.o
        return np.stack([d @ self.f, d @ self.r], -1)

    def thr(self, ident):
        """World position of a runway threshold by identifier (active or other runway)."""
        rw = self.ap['runway']
        if ident in rw['idents']:
            return self.o + self.f * (-self.L2 if rw['idents'].index(ident) == 0 else self.L2)
        for r in self.ap.get('other_runways', []):
            if ident in r['idents']:
                return project(*(r['le'] if r['idents'][0] == ident else r['he']))
        raise KeyError(ident)

    def runways_local(self):
        """[(c, u, L2, W2)] for every runway in local coordinates."""
        out = [(np.zeros(2), np.array([1.0, 0.0]), self.L2, self.W2)]
        for r in self.ap.get('other_runways', []):
            p = self.local(project(*r['le'])); q = self.local(project(*r['he']))
            d = q - p; L = np.hypot(*d)
            out.append(((p + q) / 2, d / L, r['length_m'] / 2, r['width_m'] / 2))
        return out


def affine(p1, p2, w1, w2, cross=None):
    """Pixel → world affine map (2×3) from two control points; cross = metres per pixel across the axis
    (None: same as along, i.e. a similarity). Pixel y is down and world z is south, so no mirroring."""
    p1, p2, w1, w2 = (np.asarray(v, float) for v in (p1, p2, w1, w2))
    dp, dw = p2 - p1, w2 - w1
    Lp, Lw = np.hypot(*dp), np.hypot(*dw)
    up, uw = dp / Lp, dw / Lw
    npx, nw = np.array([-up[1], up[0]]), np.array([-uw[1], uw[0]])
    sa = Lw / Lp
    sb = cross if cross else sa
    # w = w1 + (d·up)·sa·uw + (d·np)·sb·nw  →  linear part A, offset t
    A = sa * np.outer(uw, up) + sb * np.outer(nw, npx)
    t = w1 - A @ p1
    return np.hstack([A, t[:, None]]), sa


def apply(M, P):
    P = np.asarray(P, float)
    return P @ M[:, :2].T + M[:, 2]


def inverse(M):
    A = M[:, :2]; t = M[:, 2]
    Ai = np.linalg.inv(A)
    return np.hstack([Ai, (-Ai @ t)[:, None]])


def rdp(pts, eps):
    if len(pts) < 3:
        return pts
    c = cv2.approxPolyDP(np.asarray(pts, np.float32).reshape(-1, 1, 2), eps, False)
    return c.reshape(-1, 2)


def r1(v):
    return [int(round(float(v[0]))), int(round(float(v[1])))]


# ------------------------------------------------------------------ raster helpers
def mask_polys(mask, to_local, eps_px=1.5, min_area=400, holes=True):
    cnts, hier = cv2.findContours(mask, cv2.RETR_CCOMP if holes else cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    out = []
    if hier is None:
        return out
    hier = hier[0]
    for i, c in enumerate(cnts):
        if hier[i][3] != -1:
            continue  # holes are attached to their parent below
        if cv2.contourArea(c) < min_area:
            continue
        o = cv2.approxPolyDP(c, eps_px, True).reshape(-1, 2)
        poly = {'o': [r1(p) for p in to_local(o)]}
        hs = []
        j = hier[i][2]
        while j != -1:
            if cv2.contourArea(cnts[j]) >= min_area * 0.5:
                h = cv2.approxPolyDP(cnts[j], eps_px, True).reshape(-1, 2)
                hs.append([r1(p) for p in to_local(h)])
            j = hier[j][0]
        if hs:
            poly['h'] = hs
        out.append(poly)
    return out


def skeleton_graph(mask, to_local, px_m, prune_m=35.0, eps_px=1.2):
    """Taxi network from a paved mask: skeleton → junction clusters → traced edges → pruned spurs → simplified."""
    sk = skeletonize(mask > 0).astype(np.uint8)
    H, W = sk.shape
    k = np.ones((3, 3), np.uint8); k[1, 1] = 0
    deg = cv2.filter2D(sk, -1, k, borderType=cv2.BORDER_CONSTANT) * sk
    junc = ((deg >= 3) & (sk > 0)).astype(np.uint8)
    nlab, jl = cv2.connectedComponents(junc, connectivity=8)
    nodes = []  # pixel centroid per node
    node_of = -np.ones((H, W), np.int32)
    for i in range(1, nlab):
        ys, xs = np.nonzero(jl == i)
        node_of[ys, xs] = len(nodes)
        nodes.append([xs.mean(), ys.mean()])
    ends = np.argwhere((deg == 1) & (sk > 0))
    for y, x in ends:
        node_of[y, x] = len(nodes)
        nodes.append([x, y])
    visited = np.zeros((H, W), bool)
    edges = []  # (n0, n1, [pixels])
    N8 = [(-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)]
    inb = lambda y, x: 0 <= y < H and 0 <= x < W
    for (y0, x0) in np.argwhere(node_of >= 0):
        n0 = int(node_of[y0, x0])
        for dy, dx in N8:
            y, x = y0 + dy, x0 + dx
            if not inb(y, x) or not sk[y, x]:
                continue
            if node_of[y, x] >= 0:
                if node_of[y, x] != n0:
                    edges.append((n0, int(node_of[y, x]), [(x0, y0), (x, y)]))
                continue
            if visited[y, x]:
                continue
            path = [(x0, y0)]
            prev, cur = (y0, x0), (y, x)
            while True:
                cy, cx = cur
                if node_of[cy, cx] >= 0:
                    path.append((cx, cy))
                    edges.append((n0, int(node_of[cy, cx]), path))
                    break
                visited[cy, cx] = True
                path.append((cx, cy))
                nxt = None
                for ddy, ddx in N8:
                    yy, xx = cy + ddy, cx + ddx
                    if (yy, xx) == prev or not inb(yy, xx) or not sk[yy, xx]:
                        continue
                    if node_of[yy, xx] >= 0:
                        if node_of[yy, xx] != n0 or len(path) > 4:
                            nxt = (yy, xx)
                            break
                        continue
                    if not visited[yy, xx] and nxt is None:
                        nxt = (yy, xx)
                if nxt is None:
                    break
                prev, cur = cur, nxt
    # dedupe edges (each traced from both ends)
    seen, E = set(), []
    for a, b, p in edges:
        key = (min(a, b), max(a, b), len(p))
        if key in seen:
            continue
        seen.add(key)
        E.append([a, b, p])
    # prune spurs: edges ending in a degree-1 node shorter than prune_m (twice)
    for _ in range(3):
        dg = {}
        for a, b, p in E:
            dg[a] = dg.get(a, 0) + 1; dg[b] = dg.get(b, 0) + 1
        keep = []
        for a, b, p in E:
            Lm = len(p) * px_m
            if (dg[a] == 1 or dg[b] == 1) and Lm < prune_m and not (dg[a] == 1 and dg[b] == 1):
                continue
            keep.append([a, b, p])
        if len(keep) == len(E):
            break
        E = keep
    # simplify each edge polyline, emit nodes (shared at the ends) and segments
    outN, idx = [], {}
    def nid(key, P):
        if key not in idx:
            idx[key] = len(outN); outN.append(P)
        return idx[key]
    outE = []
    for a, b, p in E:
        pts = rdp(np.array(p, np.float32), eps_px)
        loc = to_local(pts)
        ids = [nid(('n', a), loc[0])]
        for q in loc[1:-1]:
            ids.append(nid(('p', len(outN)), q))
        ids.append(nid(('n', b), loc[-1]))
        for i in range(len(ids) - 1):
            if ids[i] != ids[i + 1]:
                outE.append([ids[i], ids[i + 1]])
    return [r1(p) for p in outN], outE


def runway_mask(shape, Minv_local_to_px, rws, pad=4.0):
    m = np.zeros(shape, np.uint8)
    for c, u, L2, W2 in rws:
        n = np.array([-u[1], u[0]])
        corners = [c + u * s * (L2 + 60) + n * t * (W2 + pad) for s, t in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        px = apply(Minv_local_to_px, np.array(corners)).astype(np.int32)
        cv2.fillPoly(m, [px], 255)
    return m


# ------------------------------------------------------------------ SVG helpers
def svg_paths(path):
    s = open(path).read()
    out = []
    for d, attrs in re.findall(r'<path\s+(?:[^>]*?\s)?d="([^"]*)"([^>]*)>', s):
        subs = []
        for sg in re.split(r'M', d)[1:]:
            nums = list(map(float, re.findall(r'-?\d+\.?\d*', sg)))
            pts = np.array(nums, float).reshape(-1, 2)
            subs.append((pts, 'Z' in sg))
        out.append((attrs, subs))
    # attributes may also come before d=
    if not out:
        for attrs, d in re.findall(r'<path([^>]*?)d="([^"]*)"', s):
            pass
    return out


def svg_all(path):
    s = open(path).read()
    res = []
    for m in re.finditer(r'<path\b([^>]*)>', s):
        tag = m.group(1)
        d = re.search(r'\sd="([^"]*)"', ' ' + tag)
        if not d:
            continue
        attrs = re.sub(r'\sd="[^"]*"', '', ' ' + tag)
        subs = []
        for sg in re.split(r'M', d.group(1))[1:]:
            nums = list(map(float, re.findall(r'-?\d+\.?\d*', sg)))
            if len(nums) >= 2:
                subs.append((np.array(nums, float).reshape(-1, 2), 'Z' in sg))
        res.append((attrs, subs))
    return res


def polyline_graph(lines, snap=4.0):
    """Graph from polylines (local metres): split at mutual intersections, snap close ends, merge nodes."""
    segs = []
    for L in lines:
        for i in range(len(L) - 1):
            if np.hypot(*(L[i + 1] - L[i])) > 0.2:
                segs.append([L[i], L[i + 1]])
    segs = [np.array(s) for s in segs]
    n = len(segs)
    cuts = [[0.0, 1.0] for _ in range(n)]
    P = np.array([s[0] for s in segs]); Q = np.array([s[1] for s in segs])
    for i in range(n):
        p, r = segs[i][0], segs[i][1] - segs[i][0]
        q = P; s = Q - P
        rxs = r[0] * s[:, 1] - r[1] * s[:, 0]
        qp = q - p
        with np.errstate(divide='ignore', invalid='ignore'):
            t = (qp[:, 0] * s[:, 1] - qp[:, 1] * s[:, 0]) / rxs
            u = (qp[:, 0] * r[1] - qp[:, 1] * r[0]) / rxs
        ok = (np.abs(rxs) > 1e-9) & (t > 1e-6) & (t < 1 - 1e-6) & (u >= -1e-6) & (u <= 1 + 1e-6)
        ok[i] = False
        cuts[i].extend(t[ok].tolist())
        # T-junctions: other segment ends lying on this segment
        for ep in (P, Q):
            d = ep - p
            L2 = r @ r
            tt = (d @ r) / L2
            perp = np.abs(d[:, 0] * r[1] - d[:, 1] * r[0]) / math.sqrt(L2)
            hit = (tt > 0.02) & (tt < 0.98) & (perp < snap)
            hit[i] = False
            cuts[i].extend(tt[hit].tolist())
    pts, edges, grid = [], [], {}
    def node(p):
        gx, gy = int(p[0] // snap), int(p[1] // snap)
        for ix in (gx - 1, gx, gx + 1):
            for iy in (gy - 1, gy, gy + 1):
                for k in grid.get((ix, iy), ()):
                    q = pts[k]
                    if abs(q[0] - p[0]) < snap and abs(q[1] - p[1]) < snap:
                        return k
        pts.append(p); grid.setdefault((gx, gy), []).append(len(pts) - 1)
        return len(pts) - 1
    eset = set()
    for i, s in enumerate(segs):
        ts = sorted(set(round(t, 5) for t in cuts[i]))
        ids = [node(s[0] + (s[1] - s[0]) * t) for t in ts]
        for a, b in zip(ids, ids[1:]):
            if a != b and (min(a, b), max(a, b)) not in eset:
                eset.add((min(a, b), max(a, b))); edges.append([a, b])
    return [r1(p) for p in pts], edges


# ------------------------------------------------------------------ stands
def point_in_polys(p, polys):
    for poly in polys:
        o = np.array(poly['o'], float)
        if cv2.pointPolygonTest(o.astype(np.float32).reshape(-1, 1, 2), (float(p[0]), float(p[1])), False) >= 0:
            inside_hole = any(cv2.pointPolygonTest(np.array(h, np.float32).reshape(-1, 1, 2), (float(p[0]), float(p[1])), False) >= 0 for h in poly.get('h', []))
            if not inside_hole:
                return True
    return False


def auto_stands(blds, aprons, step=70.0, out_d=42.0, check_d=(25.0, 75.0), min_gap=58.0, min_len=40.0):
    """Stands along building edges that face an apron: stop point 42 m out, nose toward the building."""
    cand = []
    bp = [{'o': b['p']} for b in blds]
    for bi, b in enumerate(blds):
        o = np.array(b['p'], float)
        area2 = sum(o[i, 0] * o[(i + 1) % len(o), 1] - o[(i + 1) % len(o), 0] * o[i, 1] for i in range(len(o)))
        ccw = area2 > 0
        for i in range(len(o)):
            A, B = o[i], o[(i + 1) % len(o)]
            d = B - A; L = np.hypot(*d)
            if L < min_len:
                continue
            u = d / L
            nrm = np.array([u[1], -u[0]]) if ccw else np.array([-u[1], u[0]])  # outward
            k = max(1, int(L // step))
            for j in range(k):
                pt = A + u * (L * (j + 0.5) / k)
                stop = pt + nrm * out_d
                if all(point_in_polys(pt + nrm * c, aprons) and not point_in_polys(pt + nrm * c, bp) for c in check_d):
                    cand.append((stop, -nrm, bi))
    out = []
    for stop, nose, bi in cand:
        if all(np.hypot(*(stop - q[0])) >= min_gap for q in out):
            out.append((stop, nose, bi))
    return out


def name_stands(stands, terms):
    """Assign each stand to the nearest terminal anchor and number them along that terminal."""
    groups = {}
    for s in stands:
        ti = int(np.argmin([np.hypot(s['a'] - t['a'], s['b'] - t['b']) for t in terms]))
        s['t'] = ti
        groups.setdefault(ti, []).append(s)
    for ti, g in groups.items():
        t = terms[ti]
        g.sort(key=lambda s: math.atan2(s['b'] - t['b'], s['a'] - t['a']))
        for k, s in enumerate(g):
            s['name'] = f"{t['letter']}{k + 1}" if t['letter'] else f"{k + 1}"
    return stands


def stand_rec(stop, nose):
    n = np.asarray(nose, float); n = n / np.hypot(*n)
    return {'a': round(float(stop[0]), 1), 'b': round(float(stop[1]), 1), 'na': round(float(n[0]), 3), 'nb': round(float(n[1]), 3)}


def obb(poly):
    rect = cv2.minAreaRect(np.array(poly, np.float32))
    (ca, cb), (w, h), ang = rect
    t = math.radians(ang)
    ua, ub = math.cos(t), math.sin(t)
    if w < h:
        w, h = h, w; ua, ub = -ub, ua
    return [round(ca, 1), round(cb, 1), round(ua, 4), round(ub, 4), round(w / 2, 1), round(h / 2, 1)]


def buildings_from_mask(mask, to_local, px_m, min_m2=600, heights=((20000, 24), (6000, 18), (1500, 13), (0, 9)), eps_px=1.5):
    cnts, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    out = []
    for c in cnts:
        a_m2 = cv2.contourArea(c) * px_m * px_m
        if a_m2 < min_m2:
            continue
        o = cv2.approxPolyDP(c, eps_px, True).reshape(-1, 2)
        if len(o) < 3:
            continue
        loc = to_local(o)
        h = next(hh for lim, hh in heights if a_m2 >= lim)
        out.append({'p': [r1(p) for p in loc], 'h': h, 'm2': round(a_m2), 'obb': obb(loc)})
    return out


# ------------------------------------------------------------------ preview
def preview(iata, data, fr):
    pts = []
    for p in data['paved']:
        pts += p['o']
    pts += data['taxi']['n']
    for b in data['bld']:
        pts += b['p']
    P = np.array(pts)
    a0, b0 = P.min(0) - 150; a1, b1 = P.max(0) + 150
    S = 1600 / max(a1 - a0, b1 - b0)
    W, H = int((a1 - a0) * S) + 1, int((b1 - b0) * S) + 1
    img = np.full((H, W, 3), 250, np.uint8)
    T = lambda q: (np.array(q) - [a0, b0]) * S
    for p in data['paved']:
        cv2.fillPoly(img, [T(p['o']).astype(np.int32)], (175, 175, 175))
        for h in p.get('h', []):
            cv2.fillPoly(img, [T(h).astype(np.int32)], (250, 250, 250))
    if data.get('stripW'):
        N0 = data['taxi']['n']
        for i, j in data['taxi']['e']:
            cv2.line(img, tuple(T(N0[i]).astype(int)), tuple(T(N0[j]).astype(int)), (175, 175, 175), max(1, int(data['stripW'] * S)))
    for c, u, L2, W2 in fr.runways_local():
        n = np.array([-u[1], u[0]])
        cs = [c + u * s * L2 + n * t * W2 for s, t in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        cv2.fillPoly(img, [T(cs).astype(np.int32)], (40, 40, 40))
    for b in data['bld']:
        cv2.fillPoly(img, [T(b['p']).astype(np.int32)], (150, 60, 30))
    N = data['taxi']['n']
    for i, j in data['taxi']['e']:
        cv2.line(img, tuple(T(N[i]).astype(int)), tuple(T(N[j]).astype(int)), (0, 170, 230), 1)
    for s in data['stands']:
        p = T([s['a'], s['b']]); q = T([s['a'] + s['na'] * 25, s['b'] + s['nb'] * 25])
        cv2.circle(img, tuple(p.astype(int)), 3, (0, 0, 220), -1)
        cv2.line(img, tuple(p.astype(int)), tuple(q.astype(int)), (0, 0, 220), 1)
        cv2.putText(img, s['name'], tuple((p + 4).astype(int)), cv2.FONT_HERSHEY_SIMPLEX, 0.3, (0, 0, 160), 1)
    for t in data['terms']:
        cv2.putText(img, t['name'], tuple(T([t['a'], t['b']]).astype(int)), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (120, 0, 120), 1)
    cv2.imwrite(os.path.join(OUT, f'{iata}.png'), img)


# ================================================================== airports
def svg_airport(iata, file, ctrl, layers, terms, strip_w=24.0, bld_h=None, extra_stands=None, auto=True, src='',
                explicit=None, extra_aprons=None, min_line=0.0, auto_radius=1e9, auto_min_m2=0.0, max_stands=48, marks=None):
    fr = Frame(iata)
    M, sa = affine(ctrl[0][0], ctrl[1][0], fr.thr(ctrl[0][1]), fr.thr(ctrl[1][1]))
    to_local = lambda P: fr.local(apply(M, P))
    L = svg_all(os.path.join(CH, file))
    pick = lambda key: [subs for attrs, subs in L if key in attrs]
    aprons, strips, lines, blds, rwy = [], [], [], [], []
    for subs in pick(layers['apron']):
        for pts, closed in subs:
            if len(pts) >= 3:
                aprons.append({'o': [r1(p) for p in to_local(pts)]})
    for poly in (extra_aprons or []):
        aprons.append({'o': [r1(p) for p in to_local(np.array(poly, float))]})
    for subs in pick(layers['taxi']):
        for pts, closed in subs:
            if len(pts) >= 2 and np.sum(np.hypot(*np.diff(pts, axis=0).T)) >= min_line:
                loc = to_local(pts)
                lines.append(loc)
                strips.append({'w': strip_w, 'p': [r1(p) for p in loc]})
    for subs in pick(layers['bld']):
        for pts, closed in subs:
            if len(pts) >= 3:
                loc = to_local(pts)
                a2 = abs(cv2.contourArea(loc.astype(np.float32)))
                if a2 < 250:
                    continue
                h = bld_h(a2) if bld_h else (22 if a2 > 20000 else 15 if a2 > 4000 else 9)
                blds.append({'p': [r1(p) for p in loc], 'h': h, 'm2': round(a2), 'obb': obb(loc)})
    # the taxiway lines must not run along the runways: drop line pieces inside a runway strip
    rws = fr.runways_local()
    def on_runway(p):
        for c, u, L2, W2 in rws:
            d = p - c; s_ = d @ u; t = d @ np.array([-u[1], u[0]])
            if abs(s_) < L2 + 20 and abs(t) < W2 - 2:
                return True
        return False
    clean = []
    for Lp in lines:
        cur = [Lp[0]]
        for q in Lp[1:]:
            if on_runway((cur[-1] + q) / 2):
                if len(cur) > 1: clean.append(np.array(cur))
                cur = [q]
            else:
                cur.append(q)
        if len(cur) > 1: clean.append(np.array(cur))
    nodes, edges = polyline_graph(clean, snap=4.0)
    T = [{'name': t[0], 'letter': t[1], **dict(zip(('a', 'b'), r1(to_local(np.array([t[2]]))[0])))} for t in terms]
    st = []
    if auto:
        near = [b for b in blds if b['m2'] >= auto_min_m2 and min(np.hypot(*(np.mean(b['p'], 0) - [t['a'], t['b']])) for t in T) < auto_radius]
        for stop, nose, bi in auto_stands(near, aprons, check_d=(42.0,), step=62.0, min_gap=55.0):
            st.append(stand_rec(stop, nose))
    for (x, y, nx, ny) in (explicit or []):
        stop = to_local(np.array([[x, y]]))[0]
        tip = to_local(np.array([[x + nx * 5, y + ny * 5]]))[0]
        st.append(stand_rec(stop, tip - stop))
    if len(st) > max_stands:
        st = st[:: int(math.ceil(len(st) / max_stands))]
    for e in (extra_stands or []):
        (x0, y0), (x1, y1), n, side = e
        P0, P1 = to_local(np.array([[x0, y0], [x1, y1]]))
        d = P1 - P0; Ld = np.hypot(*d); u = d / Ld; nrm = np.array([-u[1], u[0]]) * side
        for k in range(n):
            face = P0 + d * ((k + 0.5) / n)
            st.append(stand_rec(face + nrm * 42, -nrm))
    name_stands(st, T)
    chk = {}
    for (px, ident) in ctrl:
        chk[ident] = r1(to_local(np.array([px]))[0])
    data = {'src': src, 'mPerUnit': round(sa, 3), 'paved': aprons, 'stripW': strip_w, 'taxi': {'n': nodes, 'e': edges}, 'bld': blds, 'stands': st, 'terms': T}
    for k, v in (marks or {}).items():
        data[k] = r1(to_local(np.array([v], float))[0])
    return data, fr, M


def check_point(fr, M, px, ident):
    loc = fr.local(apply(M, np.array([px])))[0]
    want = fr.local(fr.thr(ident)[None])[0]
    print(f'  check {ident}: chart {loc.round(1)} vs data {want.round(1)}  err {np.hypot(*(loc - want)):.0f} m')


def run_sin():
    ctrl = [((204.2, 958.1), '02C'), ((469.6, 329.2), '20C')]  # the active runway (02L is drawn shorter on this map)
    terms = [('Terminal 1', 'C', (310, 315)), ('Terminal 2', 'E', (290, 470)), ('Terminal 3', 'A', (225, 450)), ('Terminal 4', 'G', (185, 715))]
    data, fr, M = svg_airport('SIN', 'SIN.svg', ctrl, {'apron': '#3a4350', 'taxi': '#e0b341', 'bld': '#97a3b4'}, terms, strip_w=25.0,
                              src='SIN.svg (supplied vector map of Changi)', auto_radius=1100, auto_min_m2=3000,
                              marks={'tower': (252, 425), 'jewel': (289, 373)})
    check_point(fr, M, (61.8, 575.8), '02L'); check_point(fr, M, (272.7, 74.8), '20R')
    return data, fr


def run_bdo():
    ctrl = [((108.8, 455.4), '11'), ((891.2, 725.3), '29')]
    terms = [('Terminal', '', (650, 726)), ('North apron', 'N', (560, 450))]
    # the terminal apron is only outlined on the map (two taxilane edges); stands = the stand markers drawn on it
    apron = [(523.6, 659.1), (524.6, 665), (530, 667), (562.7, 670.8), (674.3, 688.8), (677.7, 688.1), (681, 684.7), (680.1, 687.1),
             (677.6, 690.3), (639.9, 701), (523.2, 684.3), (520, 681.3), (518.6, 673.4)]
    explicit = [(535.0, 676.9, 0, 1), (548.3, 678.7, 0, 1), (561.4, 680.5, 0, 1),
                (517.0, 493.2, 0.3, 0.95), (528.0, 496.7, 0.3, 0.95), (538.6, 500.4, 0.3, 0.95), (551.5, 505.4, 0.3, 0.95), (562.8, 509.0, 0.3, 0.95)]
    data, fr, M = svg_airport('BDO', 'BDO.svg', ctrl, {'apron': '#00F2FF" fill-opacity', 'taxi': 'stroke-width="3"', 'bld': '#FF007A'}, terms,
                              strip_w=23.0, auto=False, explicit=explicit, extra_aprons=[apron], min_line=30.0, bld_h=lambda a2: 14,
                              src='BDO.svg (supplied vector map of Husein Sastranegara)', marks={'tower': (600, 712)})
    return data, fr


def raster_airport(iata, img_file, ctrl, paved_fn, terms, cross=None, navy_fn=None, hubs=(), rows=(), manual_bld=(), src='',
                   bld_heights=None, max_stands=48, prune_m=35.0, marks=None):
    fr = Frame(iata)
    M, sa = affine(ctrl[0][0], ctrl[1][0], fr.thr(ctrl[0][1]), fr.thr(ctrl[1][1]), cross)
    px_m = cross or sa
    to_local = lambda P: fr.local(apply(M, P))
    # local → pixel (for the runway mask)
    Mi = inverse(M)
    loc2px = lambda L: apply(Mi, fr.o + np.outer(np.asarray(L)[:, 0], fr.f) + np.outer(np.asarray(L)[:, 1], fr.r))
    img = cv2.imread(os.path.join(CH, img_file))
    paved = paved_fn(img)
    H, W = paved.shape
    bmask = navy_fn(img) if navy_fn is not None else np.zeros((H, W), np.uint8)
    for poly, h in manual_bld:
        cv2.fillPoly(bmask, [np.array(poly, np.int32)], 255)
    paved = cv2.bitwise_and(paved, cv2.bitwise_not(cv2.dilate(bmask, np.ones((3, 3), np.uint8))))
    rmask = np.zeros((H, W), np.uint8)
    for c, u, L2, W2 in fr.runways_local():
        n = np.array([-u[1], u[0]])
        corners = np.array([c + u * s_ * (L2 + 80) + n * t * (W2 + 8) for s_, t in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
        cv2.fillPoly(rmask, [loc2px(corners).astype(np.int32)], 255)
    taxi = cv2.bitwise_and(paved, cv2.bitwise_not(rmask))
    # keep the connected network (drop isolated blobs: buildings' hatching, labels, stray marks)
    n_, lab_, st_, _ = cv2.connectedComponentsWithStats(taxi, 8)
    if n_ > 1:
        big = st_[1:, cv2.CC_STAT_AREA].max()
        taxi[~np.isin(lab_, [i for i in range(1, n_) if st_[i, cv2.CC_STAT_AREA] >= 0.04 * big])] = 0
    def onto_apron(px0, dpx, extra_m=30.0, max_m=140.0):
        # march from a building point outward until the paved apron starts, then extra_m further (local metres)
        step = 1.0 / px_m
        for k in range(int(max_m / px_m)):
            x, y = int(px0[0] + dpx[0] * k), int(px0[1] + dpx[1] * k)
            if 0 <= x < W and 0 <= y < H and taxi[y, x]:
                q = to_local(np.array([[px0[0] + dpx[0] * k, px0[1] + dpx[1] * k]]))[0]
                return q
        return None
    polys = mask_polys(taxi, to_local, eps_px=1.2, min_area=int(600 / (px_m * px_m)))
    nodes, edges = skeleton_graph(taxi, to_local, px_m, prune_m=prune_m)
    blds = []
    if navy_fn is not None:
        blds = buildings_from_mask(navy_fn(img), to_local, px_m, min_m2=900, heights=bld_heights or ((20000, 24), (6000, 18), (1500, 13), (0, 9)))
    for poly, h in manual_bld:
        loc = to_local(np.array(poly, float))
        blds.append({'p': [r1(p) for p in loc], 'h': h, 'm2': round(abs(cv2.contourArea(loc.astype(np.float32)))), 'obb': obb(loc)})
    T = [{'name': t[0], 'letter': t[1], **dict(zip(('a', 'b'), r1(to_local(np.array([t[2]]))[0])))} for t in terms]
    st = []
    tnav = navy_fn(img) if navy_fn is not None else None
    for (hx, hy), letter, rad_px in hubs:
        # gate squares (jet-bridge heads) around a pier hub: small compact building blobs
        n, lab, stats, cents = cv2.connectedComponentsWithStats(tnav, 8)
        group = []
        for i in range(1, n):
            x, y, w, h, a = stats[i]
            cx, cy = cents[i]
            if 30 <= a <= 600 and max(w, h) <= 26 and np.hypot(cx - hx, cy - hy) < rad_px:
                group.append((cx, cy))
        recs = []
        for cx, cy in group:
            d = np.array([cx - hx, cy - hy]); d /= np.hypot(*d)
            P = to_local(np.array([[cx, cy], [cx + d[0] * 10, cy + d[1] * 10]]))
            out = (P[1] - P[0]) / np.hypot(*(P[1] - P[0]))
            edge = onto_apron((cx, cy), d)
            if edge is None:
                continue
            stop = edge + out * 30
            if any(np.hypot(*(stop - r[0])) < 45 for r in recs):
                continue
            recs.append((stop, -out))
        recs.sort(key=lambda r: math.atan2(r[1][1], r[1][0]))
        for k, (stop, nose) in enumerate(recs):
            rec = stand_rec(stop, nose); rec['name'] = f'{letter}{k + 1}'; rec['hub'] = letter
            st.append(rec)
    for (x0, y0), (x1, y1), n, side, letter in rows:
        P0, P1 = to_local(np.array([[x0, y0], [x1, y1]], float))
        d = P1 - P0; u = d / np.hypot(*d); nrm = np.array([-u[1], u[0]]) * side
        dpx = np.array([x1 - x0, y1 - y0], float); dpx /= np.hypot(*dpx); npx = np.array([-dpx[1], dpx[0]]) * side
        for k in range(n):
            fpx = np.array([x0, y0]) + (np.array([x1, y1]) - np.array([x0, y0])) * ((k + 0.5) / n)
            edge = onto_apron(fpx, npx)
            face = P0 + d * ((k + 0.5) / n) if edge is None else edge
            rec = stand_rec(face + nrm * (30 if edge is not None else 44), -nrm); rec['name'] = f'{letter}{k + 1}'; rec['hub'] = letter
            st.append(rec)
    # terminal index per stand (nearest anchor)
    for s_ in st:
        s_['t'] = int(np.argmin([np.hypot(s_['a'] - t['a'], s_['b'] - t['b']) for t in T]))
    data = {'src': src, 'mPerUnit': round(px_m, 3), 'paved': polys, 'taxi': {'n': nodes, 'e': edges}, 'bld': blds, 'stands': st[:max_stands], 'terms': T}
    for k, v in (marks or {}).items():
        data[k] = r1(to_local(np.array([v], float))[0])
    return data, fr, M


def cgk_paved(im):
    i = im.astype(np.int16)
    d = np.abs(i - np.array([121, 123, 124])).max(axis=2)
    paved = (d < 22).astype(np.uint8) * 255
    h, w = paved.shape
    roi = np.zeros((h, w), np.uint8)
    cv2.fillPoly(roi, [np.array([[260, 360], [3720, 360], [3720, 2420], [3080, 2420], [3080, 2600], [2380, 2600], [2380, 3330], [260, 3330]])], 255)
    paved &= roi
    paved = cv2.morphologyEx(paved, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9)))
    paved = cv2.morphologyEx(paved, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7)))
    return fill_small(paved, 2500, 4000)


def fill_small(paved, hole_px, speck_px):
    inv = 255 - paved
    n, lab, stats, _ = cv2.connectedComponentsWithStats(inv, 8)
    small = np.isin(lab, [i for i in range(1, n) if stats[i, cv2.CC_STAT_AREA] < hole_px])
    paved[small] = 255
    n, lab, stats, _ = cv2.connectedComponentsWithStats(paved, 8)
    tiny = np.isin(lab, [i for i in range(1, n) if stats[i, cv2.CC_STAT_AREA] < speck_px])
    paved[tiny] = 0
    return paved


def cgk_navy(im):
    i = im.astype(np.int16)
    navy = ((i[..., 0] > 70) & (i[..., 2] < 70) & (i[..., 1] < 70)).astype(np.uint8) * 255
    roi = np.zeros(navy.shape, np.uint8)
    cv2.fillPoly(roi, [np.array([[260, 360], [3720, 360], [3720, 2420], [3080, 2420], [3080, 2600], [2380, 2600], [2380, 3330], [260, 3330]])], 255)
    return cv2.morphologyEx(navy & roi, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)))


def run_cgk():
    ctrl = [((1037.0, 3009.2), '07R'), ((3062.4, 2210.0), '25L')]
    terms = [('Terminal 1', 'A', (1790, 2120)), ('Terminal 2', 'D', (1640, 1740)), ('Terminal 3', 'G', (2480, 1430))]
    hubs = [((2044, 2117), 'A', 150), ((1881, 2329), 'B', 150), ((1617, 2270), 'C', 150),
            ((1451, 1749), 'D', 150), ((1603, 1601), 'E', 150), ((1801, 1615), 'F', 150)]
    rows = [((2110, 1556), (2860, 1280), 10, -1, 'G')]
    data, fr, M = raster_airport('CGK', 'CGK.jpg', ctrl, cgk_paved, terms, navy_fn=cgk_navy, hubs=hubs, rows=rows,
                                 src='CGK.jpg (AIP Indonesia WIII AD 2.24-1A aerodrome chart)', max_stands=60, marks={'tower': (2055, 1896)})
    check_point(fr, M, (723.6, 1590.2), '07L'); check_point(fr, M, (2715.6, 804.0), '25R')
    return data, fr


def kno_paved(im):
    i = im.astype(np.int16)
    d = np.abs(i - np.array([175, 174, 176])).max(axis=2)
    paved = (d < 30).astype(np.uint8) * 255
    roi = np.zeros(paved.shape, np.uint8)
    cv2.fillPoly(roi, [np.array([[150, 160], [1800, 160], [1800, 725], [150, 725]])], 255)
    paved &= roi
    paved = cv2.morphologyEx(paved, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7)))
    paved = cv2.morphologyEx(paved, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7)))
    return fill_small(paved, 900, 1200)


def kno_navy(im):
    i = im.astype(np.int16)
    navy = ((i[..., 0] > 60) & (i[..., 2] < 50) & (i[..., 1] < 50)).astype(np.uint8) * 255
    roi = np.zeros(navy.shape, np.uint8)
    cv2.fillPoly(roi, [np.array([[150, 160], [1800, 160], [1800, 725], [150, 725]])], 255)
    return cv2.morphologyEx(navy & roi, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (3, 3)))


def run_kno():
    ctrl = [((166.0, 184.0), '05'), ((1783.0, 184.0), '23')]
    terms = [('Terminal', '', (1240, 550))]
    rows = [((1257, 430), (1257, 672), 8, -1, '')]
    data, fr, M = raster_airport('KNO', 'KNO.jpg', ctrl, kno_paved, terms, navy_fn=kno_navy, rows=rows,
                                 src='KNO.jpeg (AIP Indonesia WIMM AD 2.24-3C ground movement chart)', prune_m=30, marks={'tower': (1610, 545)})
    return data, fr


def plm_paved(im):
    i = im.astype(np.int16)
    v = i.max(axis=2); mn = i.min(axis=2)
    paved = ((v < 178) & (v > 70) & ((v - mn) < 34)).astype(np.uint8) * 255
    roi = np.zeros(paved.shape, np.uint8)
    cv2.fillPoly(roi, [np.array([[60, 200], [1010, 200], [1010, 700], [60, 700]])], 255)
    paved &= roi
    paved = cv2.morphologyEx(paved, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)))
    paved = cv2.morphologyEx(paved, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)))
    return fill_small(paved, 260, 500)


def run_plm():
    # the chart shows the runway at its old 2,500 m; the real runway is 3,000 m (data), so the chart is
    # stretched along the runway only (taxiways A and F stay at the two ends), true chart scale across it
    p11, p29 = (176.0, 296.0), (932.0, 610.0)
    cross = 2500.0 / math.hypot(p29[0] - p11[0], p29[1] - p11[1])
    terms = [('Terminal', '', (735, 312))]
    rows = [((652, 326), (795, 386), 7, 1, '')]
    manual = [([(696, 286), (772, 300), (764, 342), (700, 330)], 18), ([(705, 316), (762, 328), (756, 346), (704, 336)], 12)]
    data, fr, M = raster_airport('PLM', 'PLM.png', [(p11, '11'), (p29, '29')], plm_paved, terms, cross=cross, rows=rows, manual_bld=manual,
                                 src='PLM.png (aerodrome chart of Sultan Mahmud Badaruddin II; runway drawn at its former 2,500 m)', prune_m=40,
                                 marks={'tower': (488, 522)})
    return data, fr


# ------------------------------------------------------------------ v1.7: Central Java, Yogyakarta, West Java
def fill_dark_marks(paved, mx, roi_m, max_area=1500, ring=6, frac=0.55):
    """Black arrows and labels printed on a taxiway cut it in two: give back small dark blobs mostly surrounded by pavement."""
    dark = ((mx < 110) & (roi_m > 0)).astype(np.uint8)
    n, lab, st, _ = cv2.connectedComponentsWithStats(dark, 8)
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * ring + 1, 2 * ring + 1))
    H, W = paved.shape
    for c in range(1, n):
        x, y, w, h, a = st[c]
        if a > max_area:
            continue
        x0, y0, x1, y1 = max(0, x - ring - 1), max(0, y - ring - 1), min(W, x + w + ring + 1), min(H, y + h + ring + 1)
        comp = (lab[y0:y1, x0:x1] == c).astype(np.uint8)
        dil = cv2.dilate(comp, k)
        rg = (dil > 0) & (comp == 0)
        if rg.any() and (paved[y0:y1, x0:x1][rg] > 0).mean() > frac:
            paved[y0:y1, x0:x1][dil > 0] = 255
    return paved


def grey_paved(lo, hi, roi, sat=16, close=7, open_=5, hole=600, speck=900, marks=False, open_first=False, add=()):
    """Paved = neutral grey between lo and hi inside the ROI polygon (labels and arrows filled back in)."""
    def fn(im):
        i = im.astype(np.int16); mx = i.max(axis=2); mn = i.min(axis=2)
        paved = ((mx >= lo) & (mx <= hi) & ((mx - mn) <= sat)).astype(np.uint8) * 255
        m = np.zeros(paved.shape, np.uint8); cv2.fillPoly(m, [np.array(roi, np.int32)], 255)
        paved &= m
        if marks:
            paved = fill_dark_marks(paved, mx, m)
        for poly in add:  # hand patches where a label sits right across a taxiway
            cv2.fillPoly(paved, [np.array(poly, np.int32)], 255)
        ops = [('o', open_), ('c', close)] if open_first else [('c', close), ('o', open_)]
        for op, k in ops:
            if k:
                paved = cv2.morphologyEx(paved, cv2.MORPH_OPEN if op == 'o' else cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k)))
        return fill_small(paved, hole, speck)
    return fn


def rect(x0, y0, x1, y1):
    return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]


def run_jog():
    roi = [(330, 215), (1800, 215), (1800, 700), (890, 700), (890, 1122), (590, 1122), (590, 740), (330, 740)]
    manual = [(rect(1203, 228, 1352, 255), 15), (rect(1072, 240, 1150, 265), 12), (rect(535, 563, 612, 576), 12), (rect(657, 572, 698, 584), 9),
              (rect(708, 536, 768, 549), 11), (rect(700, 820, 722, 950), 12), (rect(623, 808, 641, 842), 9), (rect(626, 885, 645, 920), 9),
              (rect(626, 970, 648, 1005), 9), (rect(618, 1050, 640, 1085), 9)]
    data, fr, M = raster_airport('JOG', 'JOG.png', [((380.0, 407.0), '09'), ((1550.0, 365.0), '27')], grey_paved(160, 200, roi), [('Terminal', '', (1280, 242))],
                                 rows=[((1075, 262), (1395, 256), 11, 1, '')], manual_bld=manual, prune_m=30,
                                 src='JOG.png (supplied aerodrome chart of Adisutjipto, WAHH)', marks={'tower': (945, 270)})
    return data, fr


def run_kjt():
    # schematic drawing (not to scale, north towards the upper left): RWY 14 at the left end, 32 at the right (N1)
    roi = [(315, 465), (2070, 465), (2070, 935), (1300, 935), (1300, 1135), (315, 1135)]
    manual = [(rect(1050, 885, 1120, 1000), 22), (rect(1120, 890, 1145, 995), 14)]
    data, fr, M = raster_airport('KJT', 'KJT.png', [((505.0, 518.0), '14'), ((1830.0, 518.0), '32')], grey_paved(160, 200, roi, hole=1500, marks=True, add=[rect(862, 686, 884, 740)]),
                                 [('Terminal', '', (1095, 945))], rows=[((1050, 840), (1050, 1100), 8, 1, '')], manual_bld=manual, prune_m=40,
                                 src='KJT.png (supplied taxi-routing diagram of Kertajati, WICA; schematic, scaled to the 3,000 m runway)', marks={'tower': (845, 915)})
    return data, fr


def run_pcb():
    # drawn rotated: runway 18 at the left end, 36 at the right; scale bar 500 m = 478 px
    roi = [(100, 472), (2450, 472), (2450, 900), (100, 900)]
    manual = [(rect(1062, 720, 1125, 800), 12), (rect(1195, 722, 1305, 800), 14), (rect(1375, 737, 1440, 792), 10), (rect(1470, 737, 1540, 800), 10),
              (rect(1585, 737, 1660, 810), 12), (rect(1785, 688, 1900, 718), 10), (rect(655, 620, 735, 700), 10), (rect(735, 790, 815, 840), 10)]
    data, fr, M = raster_airport('PCB', 'PCB.png', [((330.0, 506.0), '18'), ((2240.0, 506.0), '36')], grey_paved(219, 238, roi, sat=10, close=11, open_=5, open_first=True, speck=4000),
                                 [('Apron', '', (1250, 760))], rows=[((1130, 712), (1720, 712), 8, -1, '')], manual_bld=manual, prune_m=30,
                                 src='PCB.png (supplied aerodrome chart of Pondok Cabe, WIHP; drawn rotated, RWY 18 at the left)', marks={'tower': (1097, 632)})
    return data, fr


def run_soc():
    roi = [(330, 600), (620, 600), (620, 790), (1180, 650), (1180, 705), (620, 950), (330, 950)]
    manual = [(rect(418, 625, 500, 668), 14), (rect(510, 622, 530, 640), 10)]
    data, fr, M = raster_airport('SOC', 'SOC.png', [((366.0, 853.0), '08'), ((1128.0, 681.0), '26')], grey_paved(160, 200, roi),
                                 [('Terminal', '', (460, 645))], rows=[((396, 673), (530, 656), 9, 1, '')], manual_bld=manual, prune_m=25,
                                 src='SOC.png (supplied aerodrome chart of Adi Soemarmo, WAHQ; the stand inset is not used)', marks={'tower': (596, 876)})
    return data, fr


def run_srg():
    roi = [(240, 240), (660, 240), (660, 450), (1170, 450), (1170, 1160), (490, 1160), (490, 520), (240, 520)]
    manual = [(rect(805, 880, 865, 897), 12), ([(612, 712), (650, 735), (640, 752), (602, 728)], 10), ([(655, 738), (700, 766), (690, 782), (645, 754)], 10),
              ([(705, 770), (760, 803), (750, 818), (695, 786)], 10)]
    data, fr, M = raster_airport('SRG', 'SRG.png', [((270.0, 279.0), '13'), ((965.0, 860.0), '31')], grey_paved(150, 195, roi),
                                 [('Terminal', '', (835, 890)), ('Main apron', 'M', (700, 770))],
                                 rows=[((806, 878), (862, 878), 3, -1, ''), ((622, 712), (785, 815), 5, -1, 'M')], manual_bld=manual, prune_m=25,
                                 src='SRG.png (supplied aerodrome chart of Ahmad Yani, WAHS; civil apron south of the runway)', marks={'tower': (792, 868)})
    return data, fr


def yia_navy(im):
    i = im.astype(np.int16)
    navy = ((i[..., 0] > 100) & (i[..., 2] < 90) & (i[..., 1] < 90)).astype(np.uint8) * 255
    roi = np.zeros(navy.shape, np.uint8)
    cv2.fillPoly(roi, [np.array([(430, 320), (2200, 320), (2200, 470), (2460, 470), (2460, 1390), (460, 1390), (460, 960), (430, 960)], np.int32)], 255)
    return cv2.morphologyEx(navy & roi, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (3, 3)))


def run_yia():
    roi = [(430, 320), (2200, 320), (2200, 470), (2460, 470), (2460, 1390), (460, 1390), (460, 960), (430, 960)]
    rows = [((1190, 590), (1450, 678), 8, 1, ''), ((1015, 552), (1175, 605), 5, 1, 'W'), ((1460, 690), (1575, 730), 3, 1, 'E')]
    data, fr, M = raster_airport('YIA', 'YIA.png', [((485.0, 649.0), '11'), ((1985.0, 1164.0), '29')], grey_paved(80, 140, roi, sat=12),
                                 [('Terminal', '', (1320, 560))], navy_fn=yia_navy, rows=rows, prune_m=35,
                                 src='YIA.png (supplied AIP aerodrome chart of Yogyakarta International, WAHI)', marks={'tower': (1693, 738)})
    return data, fr


def main():
    out = {}
    runs = (('SIN', run_sin), ('BDO', run_bdo), ('CGK', run_cgk), ('KNO', run_kno), ('PLM', run_plm),
            ('YIA', run_yia), ('JOG', run_jog), ('SOC', run_soc), ('SRG', run_srg), ('PCB', run_pcb), ('KJT', run_kjt))
    only = sys.argv[1:]
    path = os.path.join(ROOT, 'src', 'gen', 'charts.js')
    if only and os.path.exists(path):  # partial run: keep the other airports from the last full build
        txt = open(path).read()
        out = json.loads(txt[txt.index('export const CHARTS = ') + 22:].rstrip().rstrip(';'))
    for iata, fn in runs:
        if only and iata not in only:
            continue
        data, fr = fn()
        preview(iata, data, fr)
        P = np.array([p for poly in data['paved'] for p in poly['o']] + list(data['taxi']['n']) + [p for b in data['bld'] for p in b['p']])
        data['bbox'] = [round(float(v)) for v in (*(P.min(0) - 60), *(P.max(0) + 60))]
        out[iata] = data
        print(f"{iata}: paved {len(data['paved'])} taxi {len(data['taxi']['n'])}/{len(data['taxi']['e'])} bld {len(data['bld'])} stands {len(data['stands'])} bbox {data['bbox']}")
    js = '// Generated by tools/charts/build_charts.py from the reference charts in data/charts/ (v1.6, v1.7). Do not edit.\n'
    js += '// Local airport frame: a = metres along the active runway (toward idents[0]), b = metres to its right.\n'
    js += 'export const CHARTS = ' + json.dumps(out, separators=(',', ':')) + ';\n'
    out = {k: out[k] for k, _ in runs if k in out}
    js = js.replace('export const CHARTS = ' + '', 'export const CHARTS = ')
    js = js[:js.index('export const CHARTS = ')] + 'export const CHARTS = ' + json.dumps(out, separators=(',', ':')) + ';\n'
    open(path, 'w').write(js)
    print('wrote', path, round(len(js) / 1024), 'KB')


if __name__ == '__main__':
    main()
