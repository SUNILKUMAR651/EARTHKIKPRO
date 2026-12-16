"""
Fast, zero-dependency Python 3.11 SVG diagram & visual illustration engine for exam solutions.

Generates crisp, publication-grade NCERT/Arihant textbook SVG diagrams in <15ms:
  1. math_plot     : Cartesian graphs, geometry polygons/circles/segments, Venn diagrams, Bar charts
  2. flowchart     : Mermaid syntax parser + automatic 2-row landscape serpentine layout for long chains
  3. concept_visual: Structured visual diagrams (cycle, layers/pyramid, mindmap/hub, comparison, timeline)
  4. fast_solution : Instant deterministic visual generator directly from question + solution text/bullets/tables

Security:
  - ZERO eval() / exec() / subprocess calls.
  - Math expressions are evaluated strictly via ast.parse with an explicit safe AST node allowlist.
  - All SVG text content is XML-escaped via html.escape(..., quote=True).
"""

from __future__ import annotations

import ast
import html
import math
import re
from typing import Any, Dict, List, Optional, Sequence, Tuple

FONT_FAMILY = "Noto Sans Devanagari, DejaVu Sans, sans-serif"

PALETTE = [
    {"fill": "#FFFFFF", "stroke": "#111827", "accent": "#0F172A", "text": "#111827"},
    {"fill": "#F8FAFC", "stroke": "#1E293B", "accent": "#0F172A", "text": "#111827"},
    {"fill": "#F1F5F9", "stroke": "#334155", "accent": "#1E293B", "text": "#111827"},
    {"fill": "#FFFFFF", "stroke": "#111827", "accent": "#0F172A", "text": "#111827"},
    {"fill": "#F8FAFC", "stroke": "#334155", "accent": "#0F172A", "text": "#111827"},
    {"fill": "#F1F5F9", "stroke": "#111827", "accent": "#0F172A", "text": "#111827"},
]

CURVE_COLORS = ["#111827", "#334155", "#475569", "#0F172A", "#64748B"]

SAFE_MATH_FUNCS = {
    "sin": math.sin,
    "cos": math.cos,
    "tan": math.tan,
    "sqrt": math.sqrt,
    "abs": abs,
    "log": math.log,
    "exp": math.exp,
}

SAFE_MATH_CONSTS = {
    "pi": math.pi,
    "e": math.e,
}


def esc(value: Any) -> str:
    return html.escape(str(value or ""), quote=True)


def wrap_text(text: str, max_chars: int = 18, max_lines: int = 3) -> List[str]:
    clean = re.sub(r"\s+", " ", str(text or "")).strip()
    if not clean:
        return [""]
    words = clean.split(" ")
    lines: List[str] = []
    cur = ""
    for w in words:
        if not cur:
            cur = w
        elif len(cur) + 1 + len(w) <= max_chars:
            cur = f"{cur} {w}"
        else:
            lines.append(cur)
            cur = w
            if len(lines) >= max_lines - 1:
                break
    if cur and len(lines) < max_lines:
        lines.append(cur)
    # Truncate last line neatly if needed
    if lines and len(lines[-1]) > max_chars + 4:
        lines[-1] = lines[-1][: max_chars + 1].rstrip() + "…"
    return lines[:max_lines]


def _normalize_expr(expr: str) -> str:
    s = str(expr or "").strip()
    s = re.sub(r"^[yf]\s*\(?\s*x?\s*\)?\s*=\s*", "", s, flags=re.IGNORECASE)
    s = s.replace("²", "**2").replace("³", "**3").replace("^", "**")
    s = s.replace("×", "*").replace("·", "*").replace("÷", "/").replace("−", "-")
    # Implicit multiplication: 2x -> 2*x, 2(x+1) -> 2*(x+1), x(x+1) -> x*(x+1), )( -> )*(
    s = re.sub(r"(\d)\s*([a-zA-Z(])", r"\1*\2", s)
    s = re.sub(r"([xX)])\s*(\()", r"\1*\2", s)
    s = re.sub(r"(\))\s*([a-zA-Z0-9])", r"\1*\2", s)
    return s


def _eval_ast_node(node: ast.AST, x_val: float) -> float:
    if isinstance(node, ast.Expression):
        return _eval_ast_node(node.body, x_val)
    if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)):
        return float(node.value)
    if isinstance(node, ast.Name):
        ident = node.id.lower()
        if ident == "x":
            return x_val
        if ident in SAFE_MATH_CONSTS:
            return SAFE_MATH_CONSTS[ident]
        raise ValueError(f"Disallowed identifier: {ident}")
    if isinstance(node, ast.UnaryOp):
        operand = _eval_ast_node(node.operand, x_val)
        if isinstance(node.op, ast.UAdd):
            return +operand
        if isinstance(node.op, ast.USub):
            return -operand
        raise ValueError("Unsupported unary operator")
    if isinstance(node, ast.BinOp):
        left = _eval_ast_node(node.left, x_val)
        right = _eval_ast_node(node.right, x_val)
        if isinstance(node.op, ast.Add):
            return left + right
        if isinstance(node.op, ast.Sub):
            return left - right
        if isinstance(node.op, ast.Mult):
            return left * right
        if isinstance(node.op, ast.Div):
            if abs(right) < 1e-12:
                return float("nan")
            return left / right
        if isinstance(node.op, ast.Pow):
            if abs(right) > 12:
                return float("nan")
            return math.pow(left, right)
        raise ValueError("Unsupported binary operator")
    if isinstance(node, ast.Call) and isinstance(node.func, ast.Name):
        fname = node.func.id.lower()
        if fname not in SAFE_MATH_FUNCS or len(node.args) != 1 or node.keywords:
            raise ValueError(f"Unsupported function: {fname}")
        arg = _eval_ast_node(node.args[0], x_val)
        return float(SAFE_MATH_FUNCS[fname](arg))
    raise ValueError("Unsupported AST node")


def evaluate_safe_math_expr(expr: str, x_val: float) -> float:
    """Safely evaluate a math expression using a strictly allowlisted AST walker."""
    norm = _normalize_expr(expr)
    if not norm or len(norm) > 140:
        return float("nan")
    try:
        tree = ast.parse(norm, mode="eval")
        val = _eval_ast_node(tree, float(x_val))
        return val if math.isfinite(val) else float("nan")
    except Exception:
        return float("nan")


def _nice_step(span: float, target_ticks: int = 6) -> float:
    if span <= 0 or not math.isfinite(span):
        return 1.0
    raw = span / max(target_ticks, 1)
    mag = 10.0 ** math.floor(math.log10(raw))
    norm = raw / mag
    if norm <= 1.5:
        return 1.0 * mag
    if norm <= 3.0:
        return 2.0 * mag
    if norm <= 7.0:
        return 5.0 * mag
    return 10.0 * mag


def _fmt_tick(v: float) -> str:
    if abs(v) < 1e-9:
        return "0"
    if abs(v - round(v)) < 1e-6:
        return str(int(round(v)))
    return f"{v:.1f}".rstrip("0").rstrip(".")


def _wrap_svg(width: int, height: int, inner: Sequence[str]) -> str:
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" '
        f'font-family="{FONT_FAMILY}">{"".join(inner)}</svg>'
    )


# ---------------------------------------------------------------------------
# 1. MATPLOTLIB-STYLE MATH PLOTTER (cartesian, geometry, venn, bar)
# ---------------------------------------------------------------------------

def render_cartesian_svg(spec: Dict[str, Any]) -> Optional[str]:
    W, H = 640, 350
    ml, mr, mt, mb = 64, 34, 46, 52
    pw, ph = W - ml - mr, H - mt - mb

    xr = spec.get("xRange") or [-5, 5]
    x_min = float(xr[0]) if len(xr) >= 2 else -5.0
    x_max = float(xr[1]) if len(xr) >= 2 and float(xr[1]) > x_min else x_min + 10.0

    curves_in = spec.get("curves") or []
    points_in = spec.get("points") or []

    sampled: List[Dict[str, Any]] = []
    all_y: List[float] = []

    for idx, c in enumerate(curves_in[:5]):
        color = str(c.get("color") or CURVE_COLORS[idx % len(CURVE_COLORS)])
        label = str(c.get("label") or "")
        dashed = bool(c.get("dashed"))
        pts: List[Tuple[float, float]] = []
        raw_pts = c.get("points")
        if isinstance(raw_pts, list) and len(raw_pts) >= 2:
            for pair in raw_pts[:200]:
                if isinstance(pair, (list, tuple)) and len(pair) >= 2:
                    px, py = float(pair[0]), float(pair[1])
                    if math.isfinite(px) and math.isfinite(py):
                        pts.append((px, py))
                        all_y.append(py)
        elif isinstance(c.get("expr"), str) and c["expr"].strip():
            steps = 160
            for i in range(steps + 1):
                xv = x_min + (x_max - x_min) * (i / steps)
                yv = evaluate_safe_math_expr(c["expr"], xv)
                if math.isfinite(yv) and abs(yv) < 1e5:
                    pts.append((xv, yv))
                    all_y.append(yv)
                else:
                    pts.append((xv, float("nan")))
        if pts:
            sampled.append({"color": color, "label": label, "dashed": dashed, "pts": pts})

    for p in points_in[:12]:
        try:
            py = float(p.get("y", 0))
            if math.isfinite(py):
                all_y.append(py)
        except Exception:
            pass

    yr = spec.get("yRange")
    if isinstance(yr, (list, tuple)) and len(yr) >= 2 and float(yr[1]) > float(yr[0]):
        y_min, y_max = float(yr[0]), float(yr[1])
    elif all_y:
        lo, hi = min(all_y), max(all_y)
        pad = max((hi - lo) * 0.14, 1.0)
        y_min, y_max = lo - pad, hi + pad
    else:
        y_min, y_max = -5.0, 5.0

    def tx(x: float) -> float:
        return ml + ((x - x_min) / (x_max - x_min)) * pw

    def ty(y: float) -> float:
        return mt + ph - ((y - y_min) / (y_max - y_min)) * ph

    parts: List[str] = [
        f'<rect x="0" y="0" width="{W}" height="{H}" fill="#FFFFFF"/>',
        f'<rect x="{ml}" y="{mt}" width="{pw}" height="{ph}" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1"/>',
    ]

    title = str(spec.get("title") or "").strip()
    if title:
        parts.append(
            f'<text x="{W / 2:.1f}" y="27" text-anchor="middle" font-size="14.5" font-weight="700" fill="#0F172A">{esc(title)}</text>'
        )

    # Grid & ticks
    x_step = _nice_step(x_max - x_min, 7)
    x_tick = math.ceil(x_min / x_step) * x_step
    guard = 0
    while x_tick <= x_max + 1e-9 and guard < 24:
        guard += 1
        gx = tx(x_tick)
        parts.append(
            f'<line x1="{gx:.1f}" y1="{mt}" x2="{gx:.1f}" y2="{mt + ph}" stroke="#E2E8F0" stroke-width="1"/>'
        )
        parts.append(
            f'<text x="{gx:.1f}" y="{mt + ph + 16}" text-anchor="middle" font-size="10.5" fill="#475569">{esc(_fmt_tick(x_tick))}</text>'
        )
        x_tick += x_step

    y_step = _nice_step(y_max - y_min, 6)
    y_tick = math.ceil(y_min / y_step) * y_step
    guard = 0
    while y_tick <= y_max + 1e-9 and guard < 24:
        guard += 1
        gy = ty(y_tick)
        parts.append(
            f'<line x1="{ml}" y1="{gy:.1f}" x2="{ml + pw}" y2="{gy:.1f}" stroke="#E2E8F0" stroke-width="1"/>'
        )
        parts.append(
            f'<text x="{ml - 8}" y="{gy + 3.5:.1f}" text-anchor="end" font-size="10.5" fill="#475569">{esc(_fmt_tick(y_tick))}</text>'
        )
        y_tick += y_step

    # Axes through origin if visible
    parts.append(
        '<defs><marker id="axArr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">'
        '<path d="M 0 1 L 10 5 L 0 9 z" fill="#334155"/></marker>'
        f'<clipPath id="plotClip"><rect x="{ml}" y="{mt}" width="{pw}" height="{ph}"/></clipPath></defs>'
    )
    if y_min <= 0 <= y_max:
        y0 = ty(0.0)
        parts.append(
            f'<line x1="{ml}" y1="{y0:.1f}" x2="{ml + pw + 6}" y2="{y0:.1f}" stroke="#334155" stroke-width="1.6" marker-end="url(#axArr)"/>'
        )
    if x_min <= 0 <= x_max:
        x0 = tx(0.0)
        parts.append(
            f'<line x1="{x0:.1f}" y1="{mt + ph}" x2="{x0:.1f}" y2="{mt - 6}" stroke="#334155" stroke-width="1.6" marker-end="url(#axArr)"/>'
        )

    # Axis labels
    x_label = str(spec.get("xLabel") or "x-अक्ष / x")
    y_label = str(spec.get("yLabel") or "y-अक्ष / y")
    parts.append(
        f'<text x="{ml + pw / 2:.1f}" y="{H - 12}" text-anchor="middle" font-size="12" font-weight="600" fill="#1E293B">{esc(x_label)}</text>'
    )
    parts.append(
        f'<text x="18" y="{mt + ph / 2:.1f}" text-anchor="middle" font-size="12" font-weight="600" fill="#1E293B" transform="rotate(-90 18 {mt + ph / 2:.1f})">{esc(y_label)}</text>'
    )

    # Curves
    curve_paths: List[str] = []
    for c in sampled:
        d_parts: List[str] = []
        pen_down = False
        for px, py in c["pts"]:
            if not math.isfinite(py) or py < y_min - (y_max - y_min) * 2 or py > y_max + (y_max - y_min) * 2:
                pen_down = False
                continue
            sx, sy = tx(px), ty(py)
            d_parts.append(f'{"L" if pen_down else "M"} {sx:.1f} {sy:.1f}')
            pen_down = True
        if d_parts:
            dash = ' stroke-dasharray="6 4"' if c["dashed"] else ""
            curve_paths.append(
                f'<path d="{" ".join(d_parts)}" fill="none" stroke="{esc(c["color"])}" stroke-width="2.5" stroke-linecap="round"{dash}/>'
            )

    if curve_paths:
        parts.append(f'<g clip-path="url(#plotClip)">{"".join(curve_paths)}</g>')

    # Highlighted points
    for p in points_in[:10]:
        try:
            px, py = float(p["x"]), float(p["y"])
        except Exception:
            continue
        sx, sy = tx(px), ty(py)
        if not (ml - 2 <= sx <= ml + pw + 2 and mt - 2 <= sy <= mt + ph + 2):
            continue
        pcolor = str(p.get("color") or "#DC2626")
        if p.get("dropLines"):
            if y_min <= 0 <= y_max:
                parts.append(
                    f'<line x1="{sx:.1f}" y1="{sy:.1f}" x2="{sx:.1f}" y2="{ty(0.0):.1f}" stroke="#94A3B8" stroke-width="1.2" stroke-dasharray="4 3"/>'
                )
            if x_min <= 0 <= x_max:
                parts.append(
                    f'<line x1="{sx:.1f}" y1="{sy:.1f}" x2="{tx(0.0):.1f}" y2="{sy:.1f}" stroke="#94A3B8" stroke-width="1.2" stroke-dasharray="4 3"/>'
                )
        parts.append(
            f'<circle cx="{sx:.1f}" cy="{sy:.1f}" r="4.5" fill="{esc(pcolor)}" stroke="#FFFFFF" stroke-width="1.5"/>'
        )
        plabel = str(p.get("label") or "").strip()
        if plabel:
            anchor = "end" if sx > ml + pw - 95 else "start"
            dx = -8 if anchor == "end" else 8
            dy = -9 if sy > mt + 24 else 16
            parts.append(
                f'<text x="{sx + dx:.1f}" y="{sy + dy:.1f}" text-anchor="{anchor}" font-size="11" font-weight="700" fill="#0F172A">{esc(plabel)}</text>'
            )

    # Legend box
    labeled = [c for c in sampled if c["label"]]
    if labeled:
        lw = min(195, max(108, max(len(c["label"]) for c in labeled) * 7 + 40))
        lh = len(labeled) * 20 + 12
        lx = ml + pw - lw - 8
        ly = mt + 8
        parts.append(
            f'<rect x="{lx:.1f}" y="{ly:.1f}" width="{lw}" height="{lh}" rx="6" fill="#FFFFFF" fill-opacity="0.93" stroke="#CBD5E1" stroke-width="1"/>'
        )
        for idx, c in enumerate(labeled):
            ry = ly + 16 + idx * 20
            parts.append(
                f'<line x1="{lx + 10:.1f}" y1="{ry - 3:.1f}" x2="{lx + 28:.1f}" y2="{ry - 3:.1f}" stroke="{esc(c["color"])}" stroke-width="2.5"/>'
            )
            parts.append(
                f'<text x="{lx + 34:.1f}" y="{ry + 1:.1f}" font-size="11" font-weight="600" fill="#1E293B">{esc(c["label"][:26])}</text>'
            )

    return _wrap_svg(W, H, parts)


def render_geometry_svg(spec: Dict[str, Any]) -> Optional[str]:
    shapes = spec.get("shapes") or []
    if not shapes:
        return None
    W, H = 640, 340
    all_x: List[float] = []
    all_y: List[float] = []

    for s in shapes:
        kind = s.get("kind")
        if kind == "polygon":
            for pt in s.get("points") or []:
                if len(pt) >= 2:
                    all_x.append(float(pt[0]))
                    all_y.append(float(pt[1]))
        elif kind == "circle":
            c = s.get("center") or [0, 0]
            r = float(s.get("radius") or 1)
            all_x.extend([float(c[0]) - r, float(c[0]) + r])
            all_y.extend([float(c[1]) - r, float(c[1]) + r])
        elif kind == "segment":
            f = s.get("from") or [0, 0]
            t = s.get("to") or [1, 1]
            all_x.extend([float(f[0]), float(t[0])])
            all_y.extend([float(f[1]), float(t[1])])

    if not all_x or not all_y:
        return None

    min_x, max_x = min(all_x), max(all_x)
    min_y, max_y = min(all_y), max(all_y)
    span_x = max(max_x - min_x, 1.0)
    span_y = max(max_y - min_y, 1.0)
    scale = min((W - 150) / span_x, (H - 125) / span_y)
    off_x = (W - span_x * scale) / 2.0 - min_x * scale
    off_y = (H + 22 + span_y * scale) / 2.0 + min_y * scale

    def px(x: float) -> float:
        return off_x + x * scale

    def py(y: float) -> float:
        return off_y - y * scale

    parts: List[str] = [f'<rect x="0" y="0" width="{W}" height="{H}" fill="#FFFFFF"/>']
    title = str(spec.get("title") or "").strip()
    if title:
        parts.append(
            f'<text x="{W / 2:.1f}" y="28" text-anchor="middle" font-size="14.5" font-weight="700" fill="#0F172A">{esc(title)}</text>'
        )

    for idx, s in enumerate(shapes[:12]):
        pal = PALETTE[idx % len(PALETTE)]
        stroke = str(s.get("stroke") or pal["stroke"])
        fill = str(s.get("fill") or pal["fill"])
        kind = s.get("kind")

        if kind == "polygon":
            raw_pts = s.get("points") or []
            if len(raw_pts) < 3:
                continue
            pts_px = [(px(float(p[0])), py(float(p[1]))) for p in raw_pts]
            cx = sum(p[0] for p in pts_px) / len(pts_px)
            cy = sum(p[1] for p in pts_px) / len(pts_px)
            pts_str = " ".join(f"{x:.1f},{y:.1f}" for x, y in pts_px)
            parts.append(
                f'<polygon points="{pts_str}" fill="{esc(fill)}" fill-opacity="0.72" stroke="{esc(stroke)}" stroke-width="2.4" stroke-linejoin="round"/>'
            )

            v_labels = s.get("vertexLabels") or []
            for vi, (vx, vy) in enumerate(pts_px):
                parts.append(f'<circle cx="{vx:.1f}" cy="{vy:.1f}" r="3.8" fill="{esc(stroke)}"/>')
                if vi < len(v_labels) and v_labels[vi]:
                    dx, dy = vx - cx, vy - cy
                    dist = math.hypot(dx, dy) or 1.0
                    lx, ly = vx + (dx / dist) * 20, vy + (dy / dist) * 18
                    parts.append(
                        f'<text x="{lx:.1f}" y="{ly + 4:.1f}" text-anchor="middle" font-size="12.5" font-weight="700" fill="#0F172A">{esc(v_labels[vi])}</text>'
                    )

            s_labels = s.get("sideLabels") or []
            for si in range(len(pts_px)):
                if si < len(s_labels) and s_labels[si]:
                    ax, ay = pts_px[si]
                    bx, by = pts_px[(si + 1) % len(pts_px)]
                    mx, my = (ax + bx) / 2.0, (ay + by) / 2.0
                    dx, dy = mx - cx, my - cy
                    dist = math.hypot(dx, dy) or 1.0
                    lx, ly = mx + (dx / dist) * 18, my + (dy / dist) * 16
                    parts.append(
                        f'<text x="{lx:.1f}" y="{ly + 4:.1f}" text-anchor="middle" font-size="11.5" font-weight="600" fill="#1E293B">{esc(s_labels[si])}</text>'
                    )

        elif kind == "circle":
            c = s.get("center") or [0, 0]
            r = float(s.get("radius") or 1)
            cx, cy = px(float(c[0])), py(float(c[1]))
            rr = r * scale
            parts.append(
                f'<circle cx="{cx:.1f}" cy="{cy:.1f}" r="{rr:.1f}" fill="{esc(fill)}" fill-opacity="0.55" stroke="{esc(stroke)}" stroke-width="2.4"/>'
            )
            parts.append(f'<circle cx="{cx:.1f}" cy="{cy:.1f}" r="3.5" fill="#0F172A"/>')
            if s.get("label"):
                parts.append(
                    f'<line x1="{cx:.1f}" y1="{cy:.1f}" x2="{cx + rr:.1f}" y2="{cy:.1f}" stroke="#DC2626" stroke-width="1.8" stroke-dasharray="5 3"/>'
                )
                parts.append(
                    f'<text x="{cx + rr / 2:.1f}" y="{cy - 8:.1f}" text-anchor="middle" font-size="12" font-weight="700" fill="#DC2626">{esc(s["label"])}</text>'
                )

        elif kind == "segment":
            f = s.get("from") or [0, 0]
            t = s.get("to") or [1, 1]
            x1, y1, x2, y2 = px(float(f[0])), py(float(f[1])), px(float(t[0])), py(float(t[1]))
            dash = ' stroke-dasharray="6 4"' if s.get("dashed") else ""
            parts.append(
                f'<line x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}" stroke="{esc(stroke)}" stroke-width="2.2"{dash}/>'
            )
            if s.get("label"):
                parts.append(
                    f'<text x="{(x1 + x2) / 2:.1f}" y="{(y1 + y2) / 2 - 8:.1f}" text-anchor="middle" font-size="11.5" font-weight="600" fill="#1E293B">{esc(s["label"])}</text>'
                )

    return _wrap_svg(W, H, parts)


def render_venn_svg(spec: Dict[str, Any]) -> Optional[str]:
    circles = spec.get("vennCircles") or []
    if len(circles) < 2:
        return None
    W, H = 640, 320
    parts: List[str] = [
        f'<rect x="0" y="0" width="{W}" height="{H}" fill="#FFFFFF"/>',
        f'<rect x="36" y="44" width="{W - 72}" height="{H - 68}" rx="10" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1.5"/>',
    ]
    title = str(spec.get("title") or "").strip()
    if title:
        parts.append(
            f'<text x="{W / 2:.1f}" y="28" text-anchor="middle" font-size="14.5" font-weight="700" fill="#0F172A">{esc(title)}</text>'
        )
    if spec.get("vennUniversal"):
        parts.append(
            f'<text x="{W - 48}" y="66" text-anchor="end" font-size="11.5" font-weight="600" fill="#475569">{esc(spec["vennUniversal"])}</text>'
        )

    if len(circles) == 2:
        c1, c2 = circles[0], circles[1]
        parts.append('<circle cx="255" cy="182" r="88" fill="#0D9488" fill-opacity="0.18" stroke="#0D9488" stroke-width="2.4"/>')
        parts.append('<circle cx="385" cy="182" r="88" fill="#0284C7" fill-opacity="0.18" stroke="#0284C7" stroke-width="2.4"/>')
        parts.append(f'<text x="210" y="84" text-anchor="middle" font-size="13" font-weight="700" fill="#0F766E">{esc(c1.get("label"))}</text>')
        parts.append(f'<text x="430" y="84" text-anchor="middle" font-size="13" font-weight="700" fill="#0369A1">{esc(c2.get("label"))}</text>')
        if c1.get("onlyText"):
            parts.append(f'<text x="216" y="186" text-anchor="middle" font-size="15" font-weight="700" fill="#0F172A">{esc(c1["onlyText"])}</text>')
        if c2.get("onlyText"):
            parts.append(f'<text x="424" y="186" text-anchor="middle" font-size="15" font-weight="700" fill="#0F172A">{esc(c2["onlyText"])}</text>')
        if spec.get("vennIntersection"):
            parts.append(f'<text x="320" y="186" text-anchor="middle" font-size="15" font-weight="700" fill="#0F172A">{esc(spec["vennIntersection"])}</text>')
    else:
        coords = [(265, 160, "#0D9488"), (375, 160, "#0284C7"), (320, 224, "#D97706")]
        for idx, c in enumerate(circles[:3]):
            cx, cy, col = coords[idx]
            parts.append(f'<circle cx="{cx}" cy="{cy}" r="72" fill="{col}" fill-opacity="0.18" stroke="{col}" stroke-width="2.2"/>')
            ly = cy - 78 if idx < 2 else cy + 84
            lx = cx - 42 if idx == 0 else (cx + 42 if idx == 1 else cx)
            parts.append(f'<text x="{lx}" y="{ly}" text-anchor="middle" font-size="12" font-weight="700" fill="{col}">{esc(c.get("label"))}</text>')
            if c.get("onlyText"):
                tx_v = cx - 26 if idx == 0 else (cx + 26 if idx == 1 else cx)
                ty_v = cy - 6 if idx < 2 else cy + 28
                parts.append(f'<text x="{tx_v}" y="{ty_v}" text-anchor="middle" font-size="13" font-weight="700" fill="#0F172A">{esc(c["onlyText"])}</text>')
        if spec.get("vennIntersection"):
            parts.append(f'<text x="320" y="186" text-anchor="middle" font-size="13.5" font-weight="700" fill="#0F172A">{esc(spec["vennIntersection"])}</text>')

    return _wrap_svg(W, H, parts)


def render_bar_svg(spec: Dict[str, Any]) -> Optional[str]:
    bars = spec.get("bars") or []
    if not bars:
        return None
    W, H = 640, 330
    ml, mr, mt, mb = 64, 30, 48, 66
    pw, ph = W - ml - mr, H - mt - mb
    vals = [max(0.0, float(b.get("value", 0))) for b in bars[:10]]
    max_v = max(vals) if vals and max(vals) > 0 else 10.0
    max_v *= 1.15

    parts: List[str] = [
        f'<rect x="0" y="0" width="{W}" height="{H}" fill="#FFFFFF"/>',
        f'<rect x="{ml}" y="{mt}" width="{pw}" height="{ph}" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1"/>',
    ]
    title = str(spec.get("title") or "").strip()
    if title:
        parts.append(
            f'<text x="{W / 2:.1f}" y="27" text-anchor="middle" font-size="14.5" font-weight="700" fill="#0F172A">{esc(title)}</text>'
        )

    step = _nice_step(max_v, 5)
    t = 0.0
    guard = 0
    while t <= max_v + 1e-9 and guard < 16:
        guard += 1
        gy = mt + ph - (t / max_v) * ph
        parts.append(f'<line x1="{ml}" y1="{gy:.1f}" x2="{ml + pw}" y2="{gy:.1f}" stroke="#E2E8F0" stroke-width="1"/>')
        parts.append(f'<text x="{ml - 8}" y="{gy + 3.5:.1f}" text-anchor="end" font-size="10.5" fill="#475569">{esc(_fmt_tick(t))}</text>')
        t += step

    slot = pw / len(bars[:10])
    bw = min(64.0, slot * 0.62)
    for idx, b in enumerate(bars[:10]):
        val = max(0.0, float(b.get("value", 0)))
        bh = (val / max_v) * ph
        bx = ml + idx * slot + (slot - bw) / 2.0
        by = mt + ph - bh
        col = str(b.get("color") or CURVE_COLORS[idx % len(CURVE_COLORS)])
        parts.append(f'<rect x="{bx:.1f}" y="{by:.1f}" width="{bw:.1f}" height="{bh:.1f}" rx="5" fill="{esc(col)}" fill-opacity="0.88"/>')
        parts.append(
            f'<text x="{bx + bw / 2:.1f}" y="{by - 6:.1f}" text-anchor="middle" font-size="11.5" font-weight="700" fill="#0F172A">{esc(_fmt_tick(val))}</text>'
        )
        lbl_lines = wrap_text(str(b.get("label") or ""), 13, 2)
        for li, line in enumerate(lbl_lines):
            parts.append(
                f'<text x="{bx + bw / 2:.1f}" y="{mt + ph + 18 + li * 14:.1f}" text-anchor="middle" font-size="11" font-weight="600" fill="#334155">{esc(line)}</text>'
            )

    if spec.get("yLabel"):
        parts.append(
            f'<text x="18" y="{mt + ph / 2:.1f}" text-anchor="middle" font-size="12" font-weight="600" fill="#1E293B" transform="rotate(-90 18 {mt + ph / 2:.1f})">{esc(spec["yLabel"])}</text>'
        )

    return _wrap_svg(W, H, parts)


def render_math_plot_svg(spec: Dict[str, Any]) -> Optional[str]:
    ptype = str(spec.get("plotType") or "cartesian").lower()
    if ptype == "geometry":
        return render_geometry_svg(spec)
    if ptype == "venn":
        return render_venn_svg(spec)
    if ptype == "bar":
        return render_bar_svg(spec)
    return render_cartesian_svg(spec)


# ---------------------------------------------------------------------------
# 2. MERMAID FLOWCHART PARSER + SERPENTINE LANDSCAPE SVG ENGINE
# ---------------------------------------------------------------------------

def _clean_mermaid_label(raw: str) -> str:
    s = str(raw or "").strip().strip("\"'`")
    s = re.sub(r"<br\s*/?>", " / ", s, flags=re.IGNORECASE)
    return re.sub(r"\s+", " ", s).strip()


def _parse_node_token(tok: str, nodes: Dict[str, Dict[str, str]]) -> Optional[str]:
    t = tok.strip()
    if not t:
        return None
    patterns = [
        (r"^([A-Za-z0-9_]+)\s*\(\[([\s\S]+?)\]\)$", "stadium"),
        (r"^([A-Za-z0-9_]+)\s*\{\{?([\s\S]+?)\}?\}$", "diamond"),
        (r"^([A-Za-z0-9_]+)\s*\(\(?([\s\S]+?)\)?\)$", "rounded"),
        (r"^([A-Za-z0-9_]+)\s*\[([\s\S]+?)\]$", "rect"),
    ]
    for pat, shape in patterns:
        m = re.match(pat, t)
        if m:
            nid = m.group(1)
            lbl = _clean_mermaid_label(m.group(2)) or nid
            nodes[nid] = {"id": nid, "label": lbl, "shape": shape}
            return nid
    m = re.match(r"^([A-Za-z0-9_]+)$", t)
    if m:
        nid = m.group(1)
        if nid not in nodes:
            nodes[nid] = {"id": nid, "label": nid, "shape": "rect"}
        return nid
    return None


def render_mermaid_flowchart_svg(mermaid_code: str, title: str = "") -> Optional[str]:
    cleaned = re.sub(r"```mermaid|```", "", str(mermaid_code or ""), flags=re.IGNORECASE).strip()
    if not cleaned:
        return None

    direction = "TD"
    node_map: Dict[str, Dict[str, str]] = {}
    edges: List[Dict[str, Any]] = []

    for raw_line in cleaned.replace("\r\n", "\n").split("\n"):
        line = re.sub(r"%%.*$", "", raw_line).strip()
        if not line:
            continue
        dm = re.match(r"^(?:flowchart|graph)\s+(TD|TB|LR|RL)\b", line, flags=re.IGNORECASE)
        if dm:
            d = dm.group(1).upper()
            direction = "LR" if d in ("LR", "RL") else "TD"
            continue
        if re.match(r"^(?:subgraph|end|style|classDef|class|linkStyle|click)\b", line, flags=re.IGNORECASE):
            continue

        for stmt in [s.strip() for s in line.split(";") if s.strip()]:
            edge_re = re.compile(r"\s*(-->|-\.->|==>|---)\s*(?:\|([^|]+)\|)?\s*")
            parts_tok: List[str] = []
            conns: List[Tuple[str, Optional[str]]] = []
            last = 0
            for m in edge_re.finditer(stmt):
                parts_tok.append(stmt[last : m.start()].strip())
                conns.append((m.group(1), _clean_mermaid_label(m.group(2)) if m.group(2) else None))
                last = m.end()
            parts_tok.append(stmt[last:].strip())

            if not conns:
                _parse_node_token(stmt, node_map)
                continue

            for idx, (op, elbl) in enumerate(conns):
                lefts = [x.strip() for x in re.split(r"\s*&\s*", parts_tok[idx]) if x.strip()]
                rights = [x.strip() for x in re.split(r"\s*&\s*", parts_tok[idx + 1]) if x.strip()]
                for lt in lefts:
                    fid = _parse_node_token(lt, node_map)
                    for rt in rights:
                        tid = _parse_node_token(rt, node_map)
                        if fid and tid:
                            edges.append({"from": fid, "to": tid, "label": elbl, "dashed": op == "-.->"})

    node_list = list(node_map.values())
    if len(node_list) < 2:
        return None

    # Topological BFS layering (cycle-safe)
    in_deg = {n["id"]: 0 for n in node_list}
    out_adj: Dict[str, List[str]] = {n["id"]: [] for n in node_list}
    for e in edges:
        if e["from"] != e["to"]:
            out_adj[e["from"]].append(e["to"])
            in_deg[e["to"]] = in_deg.get(e["to"], 0) + 1

    layer_of: Dict[str, int] = {}
    queue: List[str] = [n["id"] for n in node_list if in_deg.get(n["id"], 0) == 0]
    if not queue:
        queue = [node_list[0]["id"]]
    for qid in queue:
        layer_of[qid] = 0

    guard = 0
    while queue and guard < len(node_list) * 6:
        guard += 1
        cur = queue.pop(0)
        cl = layer_of.get(cur, 0)
        for nxt in out_adj.get(cur, []):
            ex = layer_of.get(nxt)
            if ex is None or (cl + 1 > ex and cl + 1 < len(node_list)):
                layer_of[nxt] = cl + 1
                queue.append(nxt)

    for n in node_list:
        layer_of.setdefault(n["id"], 0)

    layers_dict: Dict[int, List[Dict[str, str]]] = {}
    for n in node_list:
        layers_dict.setdefault(layer_of[n["id"]], []).append(n)
    compact_layers = [layers_dict[k] for k in sorted(layers_dict.keys())]
    max_cols = max((len(l) for l in compact_layers), default=1)

    use_serpentine = direction == "TD" and len(compact_layers) >= 5 and max_cols <= 2
    title_off = 40 if title else 18
    pad_x, pad_y = 28, 24
    boxes: Dict[str, Dict[str, Any]] = {}

    if use_serpentine:
        row1_count = math.ceil(len(compact_layers) / 2)
        cols = row1_count
        gap_x, gap_y, sub_gap = 44, 58, 12
        box_w = min(182, max(146, int((760 - (cols - 1) * gap_x) / cols)))
        total_w = max(660, cols * box_w + (cols - 1) * gap_x + pad_x * 2)

        measured = []
        for l_idx, l_nodes in enumerate(compact_layers):
            items = []
            for n in l_nodes:
                lines = wrap_text(n["label"], max(13, int(box_w / 8.2)), 3)
                bh = max(46, len(lines) * 17 + (24 if n["shape"] == "diamond" else 18))
                items.append((n, lines, bh))
            stack_h = sum(it[2] for it in items) + (len(items) - 1) * sub_gap
            measured.append((l_idx, items, stack_h))

        r1, r2 = measured[:row1_count], measured[row1_count:]
        r1_h = max((m[2] for m in r1), default=56)
        r2_h = max((m[2] for m in r2), default=56)
        start_x = (total_w - (cols * box_w + (cols - 1) * gap_x)) / 2.0
        r1_y = title_off + pad_y
        r2_y = r1_y + r1_h + gap_y

        for c_idx, (l_idx, items, sh) in enumerate(r1):
            x = start_x + c_idx * (box_w + gap_x)
            y = r1_y + (r1_h - sh) / 2.0
            for n, lines, bh in items:
                boxes[n["id"]] = {"x": x, "y": y, "w": box_w, "h": bh, "lines": lines, "layer": l_idx, "shape": n["shape"], "row": 0}
                y += bh + sub_gap

        for idx, (l_idx, items, sh) in enumerate(r2):
            c_idx = cols - 1 - idx
            x = start_x + c_idx * (box_w + gap_x)
            y = r2_y + (r2_h - sh) / 2.0
            for n, lines, bh in items:
                boxes[n["id"]] = {"x": x, "y": y, "w": box_w, "h": bh, "lines": lines, "layer": l_idx, "shape": n["shape"], "row": 1}
                y += bh + sub_gap

        total_h = max(290, int(r2_y + r2_h + pad_y))
    elif direction == "TD":
        gap_x, gap_y = 24, 42
        box_w = 230 if max_cols == 1 else min(195, max(132, int((600 - (max_cols - 1) * gap_x) / max_cols)))
        total_w = max(500, max_cols * box_w + (max_cols - 1) * gap_x + pad_x * 2)
        cur_y = float(title_off + pad_y)
        for l_idx, l_nodes in enumerate(compact_layers):
            meas = []
            for n in l_nodes:
                lines = wrap_text(n["label"], max(13, int(box_w / 8.2)), 3)
                bh = max(44, len(lines) * 17 + (24 if n["shape"] == "diamond" else 18))
                meas.append((n, lines, bh))
            row_h = max(m[2] for m in meas)
            sx = (total_w - (len(l_nodes) * box_w + (len(l_nodes) - 1) * gap_x)) / 2.0
            for i, (n, lines, bh) in enumerate(meas):
                boxes[n["id"]] = {"x": sx + i * (box_w + gap_x), "y": cur_y + (row_h - bh) / 2.0, "w": box_w, "h": bh, "lines": lines, "layer": l_idx, "shape": n["shape"]}
            cur_y += row_h + gap_y
        total_h = max(250, int(cur_y - gap_y + pad_y))
    else:
        gap_x, gap_y, box_w, box_h = 48, 22, 156, 56
        cols = len(compact_layers)
        total_w = max(640, cols * box_w + (cols - 1) * gap_x + pad_x * 2)
        total_h = max(260, title_off + max_cols * box_h + (max_cols - 1) * gap_y + pad_y * 2)
        sx = (total_w - (cols * box_w + (cols - 1) * gap_x)) / 2.0
        for l_idx, l_nodes in enumerate(compact_layers):
            ch = len(l_nodes) * box_h + (len(l_nodes) - 1) * gap_y
            sy = title_off + (total_h - title_off - ch) / 2.0
            for r_idx, n in enumerate(l_nodes):
                lines = wrap_text(n["label"], 16, 3)
                boxes[n["id"]] = {"x": sx + l_idx * (box_w + gap_x), "y": sy + r_idx * (box_h + gap_y), "w": box_w, "h": box_h, "lines": lines, "layer": l_idx, "shape": n["shape"]}

    parts: List[str] = [
        f'<rect x="0" y="0" width="{total_w}" height="{total_h}" fill="#FFFFFF"/>',
        '<defs><marker id="pyFlowArr" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">'
        '<path d="M 0 1 L 10 5 L 0 9 z" fill="#475569"/></marker></defs>',
    ]
    if title:
        max_chars = max(28, int((total_w - 44) / 7.8))
        fit_title = title if len(title) <= max_chars else title[: max_chars - 1].rstrip() + "…"
        t_font = 13.0 if len(fit_title) > max_chars - 8 else 14.5
        parts.append(
            f'<text x="{total_w / 2:.1f}" y="27" text-anchor="middle" font-size="{t_font}" font-weight="700" fill="#0F172A">{esc(fit_title)}</text>'
        )

    edge_labels: List[str] = []
    for e in edges:
        a, b = boxes.get(e["from"]), boxes.get(e["to"])
        if not a or not b:
            continue
        is_horiz = False
        if use_serpentine:
            same_row = a.get("row") == b.get("row")
            if same_row and b["x"] > a["x"]:
                is_horiz = True
                x1, y1, x2, y2 = a["x"] + a["w"], a["y"] + a["h"] / 2, b["x"], b["y"] + b["h"] / 2
                mx = (x1 + x2) / 2
                d = f"M {x1:.1f} {y1:.1f} C {mx:.1f} {y1:.1f}, {mx:.1f} {y2:.1f}, {x2 - 2:.1f} {y2:.1f}"
            elif same_row and b["x"] < a["x"]:
                is_horiz = True
                x1, y1, x2, y2 = a["x"], a["y"] + a["h"] / 2, b["x"] + b["w"], b["y"] + b["h"] / 2
                mx = (x1 + x2) / 2
                d = f"M {x1:.1f} {y1:.1f} C {mx:.1f} {y1:.1f}, {mx:.1f} {y2:.1f}, {x2 + 2:.1f} {y2:.1f}"
            elif b["y"] > a["y"]:
                x1, y1, x2, y2 = a["x"] + a["w"] / 2, a["y"] + a["h"], b["x"] + b["w"] / 2, b["y"]
                my = (y1 + y2) / 2
                d = f"M {x1:.1f} {y1:.1f} C {x1:.1f} {my:.1f}, {x2:.1f} {my:.1f}, {x2:.1f} {y2 - 2:.1f}"
            else:
                x1, y1, x2, y2 = a["x"] + a["w"] / 2, a["y"], b["x"] + b["w"] / 2, b["y"] + b["h"]
                my = (y1 + y2) / 2
                d = f"M {x1:.1f} {y1:.1f} C {x1:.1f} {my:.1f}, {x2:.1f} {my:.1f}, {x2:.1f} {y2 + 2:.1f}"
        elif direction == "TD":
            x1, y1, x2, y2 = a["x"] + a["w"] / 2, a["y"] + a["h"], b["x"] + b["w"] / 2, b["y"]
            if y2 < y1:
                side_x = max(a["x"] + a["w"], b["x"] + b["w"]) + 26
                d = f'M {a["x"] + a["w"]:.1f} {a["y"] + a["h"] / 2:.1f} C {side_x:.1f} {a["y"] + a["h"] / 2:.1f}, {side_x:.1f} {b["y"] + b["h"] / 2:.1f}, {b["x"] + b["w"]:.1f} {b["y"] + b["h"] / 2:.1f}'
            else:
                my = (y1 + y2) / 2
                d = f"M {x1:.1f} {y1:.1f} C {x1:.1f} {my:.1f}, {x2:.1f} {my:.1f}, {x2:.1f} {y2 - 2:.1f}"
        else:
            is_horiz = True
            x1, y1, x2, y2 = a["x"] + a["w"], a["y"] + a["h"] / 2, b["x"], b["y"] + b["h"] / 2
            mx = (x1 + x2) / 2
            d = f"M {x1:.1f} {y1:.1f} C {mx:.1f} {y1:.1f}, {mx:.1f} {y2:.1f}, {x2 - 2:.1f} {y2:.1f}"

        dash = ' stroke-dasharray="5 4"' if e.get("dashed") else ""
        parts.append(f'<path d="{d}" fill="none" stroke="#475569" stroke-width="1.9"{dash} marker-end="url(#pyFlowArr)"/>')

        if e.get("label"):
            sl = str(e["label"])[:18]
            mx_l = (x1 + x2) / 2.0
            my_l = (y1 + y2) / 2.0 - (14.0 if is_horiz else 0.0)
            lw = max(36.0, len(sl) * 6.8 + 12.0)
            edge_labels.append(
                f'<rect x="{mx_l - lw / 2:.1f}" y="{my_l - 9:.1f}" width="{lw:.1f}" height="18" rx="4" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1"/>'
            )
            edge_labels.append(
                f'<text x="{mx_l:.1f}" y="{my_l + 3.5:.1f}" text-anchor="middle" font-size="10" font-weight="600" fill="#334155">{esc(sl)}</text>'
            )

    for n in node_list:
        box = boxes.get(n["id"])
        if not box:
            continue
        pal = PALETTE[box["layer"] % len(PALETTE)]
        cx, cy = box["x"] + box["w"] / 2.0, box["y"] + box["h"] / 2.0
        if box["shape"] == "diamond":
            pts = f'{cx:.1f},{box["y"]:.1f} {box["x"] + box["w"]:.1f},{cy:.1f} {cx:.1f},{box["y"] + box["h"]:.1f} {box["x"]:.1f},{cy:.1f}'
            parts.append(f'<polygon points="{pts}" fill="#FEF3C7" stroke="#D97706" stroke-width="2"/>')
        elif box["shape"] == "stadium":
            rx = int(round(box["h"] / 2))
            parts.append(f'<rect x="{box["x"]:.1f}" y="{box["y"]:.1f}" width="{box["w"]:.1f}" height="{box["h"]:.1f}" rx="{rx}" fill="{pal["fill"]}" stroke="{pal["stroke"]}" stroke-width="2"/>')
        elif box["shape"] == "rounded":
            parts.append(f'<rect x="{box["x"]:.1f}" y="{box["y"]:.1f}" width="{box["w"]:.1f}" height="{box["h"]:.1f}" rx="12" fill="{pal["fill"]}" stroke="{pal["stroke"]}" stroke-width="2"/>')
        else:
            parts.append(f'<rect x="{box["x"]:.1f}" y="{box["y"]:.1f}" width="{box["w"]:.1f}" height="{box["h"]:.1f}" rx="6" fill="{pal["fill"]}" stroke="{pal["stroke"]}" stroke-width="2"/>')

        line_h = 16.0
        sy = cy - ((len(box["lines"]) - 1) * line_h) / 2.0 + 4.5
        for idx, ln in enumerate(box["lines"]):
            parts.append(
                f'<text x="{cx:.1f}" y="{sy + idx * line_h:.1f}" text-anchor="middle" font-size="12" font-weight="600" fill="{pal["text"]}">{esc(ln)}</text>'
            )

    parts.extend(edge_labels)
    return _wrap_svg(int(round(total_w)), int(round(total_h)), parts)


# ---------------------------------------------------------------------------
# 3. STRUCTURED CONCEPT VISUAL ENGINE (hub, cycle, layers, comparison, formula)
# ---------------------------------------------------------------------------

def render_concept_visual_svg(spec: Dict[str, Any]) -> Optional[str]:
    layout = str(spec.get("layout") or "hub").lower()
    title = str(spec.get("title") or "अवधारणा चित्र / Concept Visual").strip()
    center_label = str(spec.get("centerLabel") or title).strip()
    subtitle = str(spec.get("subtitle") or "").strip()
    items_raw = spec.get("items") or []
    items = [
        {
            "title": str(it.get("title") or it.get("label") or "").strip(),
            "detail": str(it.get("detail") or it.get("value") or "").strip(),
        }
        for it in items_raw
        if isinstance(it, dict) and (it.get("title") or it.get("label") or it.get("detail"))
    ][:6]

    if not items:
        return None

    W, H = 680, 360
    parts: List[str] = [
        f'<rect x="0" y="0" width="{W}" height="{H}" fill="#FFFFFF"/>',
        '<defs><marker id="cArr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">'
        '<path d="M 0 1 L 10 5 L 0 9 z" fill="#0D9488"/></marker></defs>',
        f'<text x="{W / 2:.1f}" y="28" text-anchor="middle" font-size="15" font-weight="700" fill="#0F172A">{esc(title[:70])}</text>',
    ]
    if subtitle:
        parts.append(
            f'<text x="{W / 2:.1f}" y="47" text-anchor="middle" font-size="11.5" font-weight="500" fill="#475569">{esc(subtitle[:85])}</text>'
        )

    if layout == "cycle" and 3 <= len(items) <= 6:
        cx, cy = W / 2.0, 200.0
        rx_orb, ry_orb = 215.0, 108.0
        n = len(items)
        centers: List[Tuple[float, float]] = []
        for i in range(n):
            ang = -math.pi / 2.0 + (2.0 * math.pi * i) / n
            centers.append((cx + rx_orb * math.cos(ang), cy + ry_orb * math.sin(ang)))

        # Draw curved cycle arrows
        for i in range(n):
            x1, y1 = centers[i]
            x2, y2 = centers[(i + 1) % n]
            mx, my = (x1 + x2) / 2.0, (y1 + y2) / 2.0
            # Push midpoint slightly outward for clean arc
            dx, dy = mx - cx, my - cy
            dist = math.hypot(dx, dy) or 1.0
            ctrl_x, ctrl_y = mx + (dx / dist) * 18.0, my + (dy / dist) * 18.0
            parts.append(
                f'<path d="M {x1:.1f} {y1:.1f} Q {ctrl_x:.1f} {ctrl_y:.1f}, {x2:.1f} {y2:.1f}" fill="none" stroke="#0D9488" stroke-width="2" stroke-dasharray="5 3" marker-end="url(#cArr)"/>'
            )

        # Center hub
        parts.append(f'<ellipse cx="{cx:.1f}" cy="{cy:.1f}" rx="86" ry="38" fill="#0D9488" fill-opacity="0.12" stroke="#0D9488" stroke-width="2"/>')
        clines = wrap_text(center_label, 18, 2)
        for li, ln in enumerate(clines):
            parts.append(
                f'<text x="{cx:.1f}" y="{cy - (len(clines) - 1) * 8 + li * 16 + 4:.1f}" text-anchor="middle" font-size="12" font-weight="700" fill="#0F766E">{esc(ln)}</text>'
            )

        bw, bh = 156.0, 56.0
        for i, it in enumerate(items):
            pal = PALETTE[i % len(PALETTE)]
            bx, by = centers[i][0] - bw / 2.0, centers[i][1] - bh / 2.0
            parts.append(f'<rect x="{bx:.1f}" y="{by:.1f}" width="{bw:.1f}" height="{bh:.1f}" rx="10" fill="{pal["fill"]}" stroke="{pal["stroke"]}" stroke-width="2"/>')
            t_lines = wrap_text(it["title"], 18, 2)
            for li, ln in enumerate(t_lines):
                parts.append(
                    f'<text x="{centers[i][0]:.1f}" y="{by + 20 + li * 15:.1f}" text-anchor="middle" font-size="11.5" font-weight="700" fill="#0F172A">{esc(ln)}</text>'
                )
            if it["detail"]:
                d_line = wrap_text(it["detail"], 22, 1)[0]
                parts.append(
                    f'<text x="{centers[i][0]:.1f}" y="{by + bh - 8:.1f}" text-anchor="middle" font-size="10" fill="#334155">{esc(d_line)}</text>'
                )
        return _wrap_svg(W, H, parts)

    if layout == "layers":
        # Clean textbook layered stack (e.g., atmosphere layers, earth crust/mantle/core, hierarchy)
        count = len(items)
        top_y = 64.0
        avail_h = H - top_y - 24.0
        gap = 8.0
        layer_h = min(56.0, (avail_h - (count - 1) * gap) / count)
        for i, it in enumerate(items):
            pal = PALETTE[i % len(PALETTE)]
            # Subtle trapezoid/layered width progression for visual polish
            w_bar = 440.0 + (i * (160.0 / max(count - 1, 1)))
            bx = (W - w_bar) / 2.0
            by = top_y + i * (layer_h + gap)
            parts.append(f'<rect x="{bx:.1f}" y="{by:.1f}" width="{w_bar:.1f}" height="{layer_h:.1f}" rx="8" fill="{pal["fill"]}" stroke="{pal["stroke"]}" stroke-width="2"/>')
            parts.append(f'<circle cx="{bx + 22:.1f}" cy="{by + layer_h / 2:.1f}" r="12" fill="{pal["stroke"]}"/>')
            parts.append(f'<text x="{bx + 22:.1f}" y="{by + layer_h / 2 + 4:.1f}" text-anchor="middle" font-size="11" font-weight="700" fill="#FFFFFF">{i + 1}</text>')
            parts.append(f'<text x="{bx + 44:.1f}" y="{by + 21:.1f}" font-size="12.5" font-weight="700" fill="#0F172A">{esc(it["title"][:44])}</text>')
            if it["detail"]:
                parts.append(f'<text x="{bx + 44:.1f}" y="{by + 39:.1f}" font-size="11" fill="#334155">{esc(it["detail"][:62])}</text>')
        return _wrap_svg(W, H, parts)

    if layout == "comparison":
        # Crisp side-by-side comparison cards (ideal for Match-the-Following / Pair / Difference questions)
        cols = 2
        rows = math.ceil(len(items) / cols)
        card_w = 296.0
        gap_x, gap_y = 24.0, 14.0
        start_x = (W - (cols * card_w + gap_x)) / 2.0
        top_y = 66.0
        card_h = min(84.0, (H - top_y - 22.0 - (rows - 1) * gap_y) / max(rows, 1))
        for i, it in enumerate(items):
            r, c = divmod(i, cols)
            pal = PALETTE[i % len(PALETTE)]
            bx = start_x + c * (card_w + gap_x)
            by = top_y + r * (card_h + gap_y)
            parts.append(f'<rect x="{bx:.1f}" y="{by:.1f}" width="{card_w:.1f}" height="{card_h:.1f}" rx="10" fill="{pal["fill"]}" stroke="{pal["stroke"]}" stroke-width="1.8"/>')
            parts.append(f'<rect x="{bx:.1f}" y="{by:.1f}" width="6" height="{card_h:.1f}" rx="3" fill="{pal["stroke"]}"/>')
            t_lines = wrap_text(it["title"], 28, 2)
            parts.append(f'<text x="{bx + 18:.1f}" y="{by + 23:.1f}" font-size="12.5" font-weight="700" fill="#0F172A">{esc(t_lines[0])}</text>')
            if it["detail"]:
                d_lines = wrap_text(it["detail"], 34, 2)
                for di, dl in enumerate(d_lines):
                    parts.append(f'<text x="{bx + 18:.1f}" y="{by + 43 + di * 15:.1f}" font-size="11" fill="#334155">{esc(dl)}</text>')
        return _wrap_svg(W, H, parts)

    # Default: "hub" / Mindmap visual — Center Concept Pillar + Left & Right Branches
    cx, cy = W / 2.0, 202.0
    hub_w, hub_h = 184.0, 88.0
    left_items = items[: math.ceil(len(items) / 2)]
    right_items = items[math.ceil(len(items) / 2) :]

    card_w = 200.0
    left_x = 24.0
    right_x = W - 24.0 - card_w

    def draw_side(side_items: List[Dict[str, str]], bx: float, is_left: bool, offset: int) -> None:
        if not side_items:
            return
        cnt = len(side_items)
        ch = min(74.0, (256.0 - (cnt - 1) * 14.0) / cnt)
        total_h = cnt * ch + (cnt - 1) * 14.0
        sy = 72.0 + (260.0 - total_h) / 2.0
        for idx, it in enumerate(side_items):
            pal = PALETTE[(offset + idx) % len(PALETTE)]
            by = sy + idx * (ch + 14.0)
            # Connector curve from hub to card
            ax = cx - hub_w / 2.0 if is_left else cx + hub_w / 2.0
            tx_c = bx + card_w if is_left else bx
            ty_c = by + ch / 2.0
            mx = (ax + tx_c) / 2.0
            parts.append(
                f'<path d="M {ax:.1f} {cy:.1f} C {mx:.1f} {cy:.1f}, {mx:.1f} {ty_c:.1f}, {tx_c:.1f} {ty_c:.1f}" fill="none" stroke="{pal["stroke"]}" stroke-width="2" marker-end="url(#cArr)"/>'
            )
            parts.append(
                f'<rect x="{bx:.1f}" y="{by:.1f}" width="{card_w:.1f}" height="{ch:.1f}" rx="9" fill="{pal["fill"]}" stroke="{pal["stroke"]}" stroke-width="1.8"/>'
            )
            t_lines = wrap_text(it["title"], 22, 2)
            parts.append(f'<text x="{bx + 12:.1f}" y="{by + 21:.1f}" font-size="11.8" font-weight="700" fill="#0F172A">{esc(t_lines[0])}</text>')
            if it["detail"]:
                d_lines = wrap_text(it["detail"], 25, 2)
                for di, dl in enumerate(d_lines):
                    parts.append(f'<text x="{bx + 12:.1f}" y="{by + 39 + di * 14:.1f}" font-size="10.5" fill="#334155">{esc(dl)}</text>')

    draw_side(left_items, left_x, True, 0)
    draw_side(right_items, right_x, False, len(left_items))

    # Central Hub Pill drawn on top (crisp B&W textbook box)
    parts.append(
        f'<rect x="{cx - hub_w / 2:.1f}" y="{cy - hub_h / 2:.1f}" width="{hub_w:.1f}" height="{hub_h:.1f}" rx="8" fill="#111827" stroke="#111827" stroke-width="2"/>'
    )
    hub_lines = wrap_text(center_label, 18, 3)
    h_start = cy - ((len(hub_lines) - 1) * 16.0) / 2.0 + 5.0
    for li, ln in enumerate(hub_lines):
        parts.append(
            f'<text x="{cx:.1f}" y="{h_start + li * 16.0:.1f}" text-anchor="middle" font-size="13" font-weight="700" fill="#FFFFFF">{esc(ln)}</text>'
        )

    return _wrap_svg(W, H, parts)


# ---------------------------------------------------------------------------
# 4. INSTANT DETERMINISTIC FAST-SOLUTION VISUAL GENERATOR (ZERO LLM LATENCY)
# ---------------------------------------------------------------------------

def render_fast_solution_svg(payload: Dict[str, Any]) -> Dict[str, str]:
    """
    Deterministically builds an exam-grade SVG visual directly from a question + solution
    in ~5ms with zero external API call. Automatically picks:
      - Cartesian curve if a y = f(x) equation is present
      - Bar chart if numeric comparison pairs exist (e.g., speeds / years / values)
      - Flowchart if numbered steps / arrow sequence exists
      - Comparison cards if a markdown table or List-I/List-II pairs exist
      - Layered / Hub concept visual from key bullet points + correct answer
    """
    question = str(payload.get("questionText") or "").strip()
    answer = str(payload.get("correctAnswerText") or "").strip()
    explanation = str(payload.get("explanation") or "").strip()
    topic = str(payload.get("topic") or "").strip()
    subject = str(payload.get("subject") or "").strip()

    combined = f"{question}\n{answer}\n{explanation}"

    # A) Detect explicit equation y = ... with x
    eq_match = re.search(r"y\s*=\s*([0-9xX+\-*/^²³().\s]{2,28})", combined)
    if eq_match and re.search(r"[xX]", eq_match.group(1)):
        expr = eq_match.group(1).strip().rstrip(".,;।")
        caption = topic or f"ग्राफ / Graph: y = {expr}"
        svg = render_cartesian_svg({
            "plotType": "cartesian",
            "title": caption,
            "xRange": [-5, 5],
            "xLabel": "x-अक्ष",
            "yLabel": "y-अक्ष",
            "curves": [{"expr": expr, "label": f"y = {expr}"}],
        })
        if svg:
            return {"svg": svg, "caption": caption, "visualKind": "math_plot", "source": "Python Fast SVG"}

    # B) Detect markdown table rows inside explanation or question -> Comparison or Bar chart
    table_rows: List[Tuple[str, str]] = []
    for line in combined.split("\n"):
        ln = line.strip()
        if ln.startswith("|") and ln.endswith("|") and not re.match(r"^\|[\s:\-|]+\|$", ln):
            cells = [c.strip() for c in ln.strip("|").split("|")]
            if len(cells) >= 2 and cells[0] and cells[1]:
                # Skip header row heuristics
                if not re.match(r"^(सूची|list|क्रम|sl\.?|तथ्य|विशेषता|प्रक्रिया|बिंदु|विषय)", cells[0], re.IGNORECASE):
                    table_rows.append((cells[0], " — ".join(cells[1:3])))

    if len(table_rows) >= 2:
        # Check if 2nd column has clean numeric values for a Bar Chart
        numeric_bars = []
        for k, v in table_rows[:6]:
            nm = re.search(r"(\d+(?:\.\d+)?)", v)
            if nm and not re.search(r"(अनुच्छेद|article|19\d\d|20\d\d)", v, re.IGNORECASE):
                numeric_bars.append({"label": k[:22], "value": float(nm.group(1))})
        if len(numeric_bars) >= 3 and re.search(r"(चाल|speed|गति|प्रतिशत|%|तापमान|दूरी|km|मान|अनुपात)", combined, re.IGNORECASE):
            caption = topic or "तुलनात्मक ग्राफ / Comparison Chart"
            svg = render_bar_svg({"title": caption, "bars": numeric_bars})
            if svg:
                return {"svg": svg, "caption": caption, "visualKind": "math_plot", "source": "Python Fast SVG"}

        caption = topic or "मुख्य तुलना / Key Comparison"
        svg = render_concept_visual_svg({
            "layout": "comparison",
            "title": caption,
            "subtitle": f"सही उत्तर: {answer}" if answer else subject,
            "items": [{"title": k[:40], "detail": v[:70]} for k, v in table_rows[:6]],
        })
        if svg:
            return {"svg": svg, "caption": caption, "visualKind": "python_fast_svg", "source": "Python Fast SVG"}

    # C) Extract structured bullets/points from explanation (skipping bare section headings)
    section_heading_re = re.compile(
        r"^(?:उत्तर|answer|सही उत्तर|प्रश्न संख्या|महत्वपूर्ण तथ्य|important facts|परीक्षा के लिए|exam tips|तालिका|table|गणना|calculation|चित्र|```)\s*:?$",
        re.IGNORECASE,
    )
    bullets: List[str] = []
    for line in explanation.split("\n"):
        ln = re.sub(r"^\s*(?:[•\-\*▪▸]|\d+[.)])\s*", "", line).strip()
        if not ln or len(ln) < 8:
            continue
        if section_heading_re.match(ln):
            continue
        if re.match(r"^(?:उत्तर|answer|सही उत्तर|तालिका|चित्र|```)", ln, re.IGNORECASE):
            continue
        # Strip inline section prefixes like "मूल अवधारणा:" if followed by rich content
        ln = re.sub(
            r"^(?:मूल अवधारणा|विस्तृत स्पष्टीकरण|core concept|detailed explanation)\s*:\s*",
            "",
            ln,
            flags=re.IGNORECASE,
        ).strip()
        if len(ln) >= 8:
            bullets.append(ln)

    # Detect process / cycle / layers keywords
    is_process = bool(re.search(r"(प्रक्रिया|चरण|क्रम|process|step|pathway|पारित|cycle|चक्र)", combined, re.IGNORECASE))
    is_layers = bool(re.search(r"(परत|मंडल|layer|troposphere|क्षोभमंडल|क्रस्ट|पदानुक्रम|hierarchy|स्तर)", combined, re.IGNORECASE))

    if is_process and len(bullets) >= 3:
        steps = bullets[:6]
        mermaid_lines = ["flowchart TD"]
        for idx, st in enumerate(steps):
            lbl = re.sub(r"[\[\]{}()|\"`]", "", st).strip()[:44]
            node_def = f"S{idx + 1}([{lbl}])" if idx in (0, len(steps) - 1) else f"S{idx + 1}[{lbl}]"
            if idx == 0:
                mermaid_lines.append(f"  {node_def}")
            else:
                mermaid_lines.append(f"  S{idx} --> {node_def}")
        caption = topic or "प्रक्रिया फ्लोचार्ट / Process Flowchart"
        svg = render_mermaid_flowchart_svg("\n".join(mermaid_lines), caption)
        if svg:
            return {"svg": svg, "caption": caption, "visualKind": "flowchart_mermaid", "source": "Python Fast SVG"}

    # Build crisp Hub / Layers concept visual
    items: List[Dict[str, str]] = []
    for b in bullets[:6]:
        if ":" in b and b.index(":") < 38:
            k, v = b.split(":", 1)
            if v.strip():
                items.append({"title": k.strip()[:34], "detail": v.strip()[:62]})
                continue
        if "=" in b and b.index("=") < 32:
            k, v = b.split("=", 1)
            items.append({"title": k.strip()[:30], "detail": f"= {v.strip()}"[:60]})
        else:
            words = b.split()
            items.append({
                "title": " ".join(words[:4])[:32],
                "detail": " ".join(words[4:])[:60] if len(words) > 4 else "",
            })

    if not items:
        items = [
            {"title": "सही उत्तर / Answer", "detail": answer or "Key Concept"},
            {"title": "विषय / Subject", "detail": subject or "General Studies"},
            {"title": "मुख्य अवधारणा", "detail": question[:64]},
        ]

    caption = topic or (answer[:54] if answer else "अवधारणा आरेख / Concept Visual")
    layout = "layers" if is_layers else ("cycle" if re.search(r"(चक्र|cycle)", combined, re.IGNORECASE) and len(items) >= 3 else "hub")
    svg = render_concept_visual_svg({
        "layout": layout,
        "title": caption,
        "centerLabel": answer[:38] if answer else caption[:38],
        "subtitle": f"{subject} · {topic}".strip(" ·") if (subject or topic) else "",
        "items": items[:6],
    })
    return {
        "svg": svg or _wrap_svg(640, 260, ['<rect width="640" height="260" fill="#FFFFFF"/>']),
        "caption": caption,
        "visualKind": "python_fast_svg",
        "source": "Python Fast SVG",
    }


# ---------------------------------------------------------------------------
# 5. GENERAL-PURPOSE TEXTBOOK VECTOR SCENE RENDERER (Crisp B&W Primitives)
# ---------------------------------------------------------------------------

def _clamp_num(val: Any, default: float, lo: float = -2000.0, hi: float = 2000.0) -> float:
    try:
        v = float(val)
        if math.isfinite(v):
            return max(lo, min(hi, v))
    except Exception:
        pass
    return default


def _safe_color(raw: Any, default: str = "#111827") -> str:
    s = str(raw or "").strip()
    if s.lower() == "none":
        return "none"
    if re.match(r"^#[0-9a-fA-F]{3,8}$", s):
        return s
    return default


def render_vector_scene_svg(spec: Dict[str, Any]) -> Optional[str]:
    """
    Renders a crisp, textbook-style black-and-white vector diagram from structured JSON primitives.
    Supported elements:
      - line / arrow / dashed / mid_arrow : x1, y1, x2, y2
      - hatch_line                        : x1, y1, x2, y2, side (+1/-1)
      - angle_arc                         : cx, cy, r, startDeg, endDeg, label?, double?
      - circle                            : cx, cy, r
      - ellipse                           : cx, cy, rx, ry
      - rect                              : x, y, w, h, rx?
      - polygon / polyline                : points: [[x, y], ...]
      - curve                             : d (safe numeric M/L/Q/C/A/Z path commands)
      - text                              : x, y, text, anchor?, size?, bold?, rotate?
    """
    elements = spec.get("elements")
    if not isinstance(elements, list) or len(elements) == 0:
        return None

    W = int(_clamp_num(spec.get("width"), 600, 320, 860))
    H = int(_clamp_num(spec.get("height"), 340, 200, 540))
    title = str(spec.get("title") or "").strip()[:80]
    footer = str(spec.get("footer") or "").strip()[:100]

    parts: List[str] = [
        f'<rect x="0" y="0" width="{W}" height="{H}" fill="#FFFFFF"/>',
        '<defs>'
        '<marker id="vecArr" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto">'
        '<path d="M 0 1.2 L 9.2 5 L 0 8.8 z" fill="#111827"/></marker>'
        '<marker id="vecArrStart" viewBox="0 0 10 10" refX="1.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto">'
        '<path d="M 10 1.2 L 0.8 5 L 10 8.8 z" fill="#111827"/></marker>'
        '</defs>',
    ]

    if title:
        parts.append(
            f'<text x="{W / 2:.1f}" y="24" text-anchor="middle" font-size="13.5" font-weight="700" fill="#111827">{esc(title)}</text>'
        )

    rendered_count = 0
    for el in elements[:90]:
        if not isinstance(el, dict):
            continue
        kind = str(el.get("type") or "").lower().strip()
        stroke = _safe_color(el.get("stroke"), "#111827")
        fill = _safe_color(el.get("fill"), "none")
        sw = _clamp_num(el.get("strokeWidth"), 1.7, 0.5, 6.0)
        dash = ' stroke-dasharray="5 3.5"' if el.get("dashed") or kind == "dashed" else ""

        if kind in ("line", "arrow", "dashed", "mid_arrow"):
            x1 = _clamp_num(el.get("x1"), 0)
            y1 = _clamp_num(el.get("y1"), 0)
            x2 = _clamp_num(el.get("x2"), 0)
            y2 = _clamp_num(el.get("y2"), 0)
            m_end = ' marker-end="url(#vecArr)"' if (kind == "arrow" or el.get("arrowEnd")) else ""
            m_start = ' marker-start="url(#vecArrStart)"' if el.get("arrowStart") else ""
            parts.append(
                f'<line x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}" '
                f'stroke="{stroke}" stroke-width="{sw:.2f}"{dash}{m_end}{m_start}/>'
            )
            if kind == "mid_arrow" or el.get("midArrow"):
                mx, my = (x1 + x2) / 2.0, (y1 + y2) / 2.0
                ang = math.atan2(y2 - y1, x2 - x1)
                bx, by = mx - 7.5 * math.cos(ang), my - 7.5 * math.sin(ang)
                lx, ly = bx - 4.5 * math.sin(ang), by + 4.5 * math.cos(ang)
                rx, ry = bx + 4.5 * math.sin(ang), by - 4.5 * math.cos(ang)
                parts.append(f'<polygon points="{mx:.1f},{my:.1f} {lx:.1f},{ly:.1f} {rx:.1f},{ry:.1f}" fill="{stroke}"/>')
            rendered_count += 1

        elif kind == "hatch_line":
            x1 = _clamp_num(el.get("x1"), 0)
            y1 = _clamp_num(el.get("y1"), 0)
            x2 = _clamp_num(el.get("x2"), 0)
            y2 = _clamp_num(el.get("y2"), 0)
            side = -1 if _clamp_num(el.get("side"), 1) < 0 else 1
            parts.append(f'<line x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}" stroke="{stroke}" stroke-width="{sw:.2f}"/>')
            dx, dy = x2 - x1, y2 - y1
            length = math.hypot(dx, dy)
            if length >= 4:
                ux, uy = dx / length, dy / length
                nx = (-uy * 0.85 - ux * 0.55) * side
                ny = (ux * 0.85 - uy * 0.55) * side
                cnt = max(2, int(length / 11))
                for i in range(cnt + 1):
                    t = i / cnt
                    px, py = x1 + dx * t, y1 + dy * t
                    parts.append(
                        f'<line x1="{px:.1f}" y1="{py:.1f}" x2="{px + nx * 6.5:.1f}" y2="{py + ny * 6.5:.1f}" stroke="{stroke}" stroke-width="1.15"/>'
                    )
            rendered_count += 1

        elif kind in ("angle_arc", "arc"):
            cx = _clamp_num(el.get("cx"), W / 2)
            cy = _clamp_num(el.get("cy"), H / 2)
            r = _clamp_num(el.get("r"), 36, 6, 300)
            d1 = _clamp_num(el.get("startDeg"), -90, -360, 360)
            d2 = _clamp_num(el.get("endDeg"), 0, -360, 360)
            radii = [r, r + 6.0] if el.get("double") else [r]
            for rr in radii:
                a1, a2 = math.radians(d1), math.radians(d2)
                x1, y1 = cx + rr * math.cos(a1), cy + rr * math.sin(a1)
                x2, y2 = cx + rr * math.cos(a2), cy + rr * math.sin(a2)
                sweep = 1 if d2 > d1 else 0
                large = 1 if abs(d2 - d1) > 180 else 0
                parts.append(
                    f'<path d="M {x1:.1f} {y1:.1f} A {rr:.1f} {rr:.1f} 0 {large} {sweep} {x2:.1f} {y2:.1f}" '
                    f'fill="none" stroke="{stroke}" stroke-width="{sw:.2f}"{dash}/>'
                )
            lbl = str(el.get("label") or "").strip()
            if lbl:
                amid = math.radians((d1 + d2) / 2.0)
                lr = (radii[-1]) + 14.0
                parts.append(
                    f'<text x="{cx + lr * math.cos(amid):.1f}" y="{cy + lr * math.sin(amid) + 4:.1f}" '
                    f'text-anchor="middle" font-size="11" font-weight="700" fill="{stroke}">{esc(lbl)}</text>'
                )
            rendered_count += 1

        elif kind == "circle":
            cx = _clamp_num(el.get("cx"), W / 2)
            cy = _clamp_num(el.get("cy"), H / 2)
            r = _clamp_num(el.get("r"), 24, 1, 300)
            parts.append(f'<circle cx="{cx:.1f}" cy="{cy:.1f}" r="{r:.1f}" fill="{fill}" stroke="{stroke}" stroke-width="{sw:.2f}"{dash}/>')
            rendered_count += 1

        elif kind == "ellipse":
            cx = _clamp_num(el.get("cx"), W / 2)
            cy = _clamp_num(el.get("cy"), H / 2)
            rx = _clamp_num(el.get("rx"), 30, 1, 350)
            ry = _clamp_num(el.get("ry"), 18, 1, 250)
            parts.append(f'<ellipse cx="{cx:.1f}" cy="{cy:.1f}" rx="{rx:.1f}" ry="{ry:.1f}" fill="{fill}" stroke="{stroke}" stroke-width="{sw:.2f}"{dash}/>')
            rendered_count += 1

        elif kind == "rect":
            x = _clamp_num(el.get("x"), 0)
            y = _clamp_num(el.get("y"), 0)
            w = _clamp_num(el.get("w"), 40, 1, W)
            h = _clamp_num(el.get("h"), 24, 1, H)
            rx = _clamp_num(el.get("rx"), 0, 0, 40)
            parts.append(f'<rect x="{x:.1f}" y="{y:.1f}" width="{w:.1f}" height="{h:.1f}" rx="{rx:.1f}" fill="{fill}" stroke="{stroke}" stroke-width="{sw:.2f}"{dash}/>')
            rendered_count += 1

        elif kind in ("polygon", "polyline"):
            raw_pts = el.get("points") or []
            pts_str = []
            for p in raw_pts[:30]:
                if isinstance(p, (list, tuple)) and len(p) >= 2:
                    pts_str.append(f"{_clamp_num(p[0], 0):.1f},{_clamp_num(p[1], 0):.1f}")
            if len(pts_str) >= 2:
                tag = "polygon" if kind == "polygon" else "polyline"
                f_attr = fill if kind == "polygon" else "none"
                parts.append(f'<{tag} points="{" ".join(pts_str)}" fill="{f_attr}" stroke="{stroke}" stroke-width="{sw:.2f}"{dash}/>')
                rendered_count += 1

        elif kind == "curve":
            d = str(el.get("d") or "").strip()
            if d and re.match(r"^[MLQCAZHVmlqcazhv0-9.,\-\s]+$", d):
                parts.append(f'<path d="{d}" fill="{fill}" stroke="{stroke}" stroke-width="{sw:.2f}"{dash}/>')
                rendered_count += 1

        elif kind == "text":
            txt = str(el.get("text") or "").strip()
            if not txt:
                continue
            tx = _clamp_num(el.get("x"), W / 2)
            ty = _clamp_num(el.get("y"), H / 2)
            anchor = el.get("anchor") if el.get("anchor") in ("start", "middle", "end") else "middle"
            fs = _clamp_num(el.get("size"), 11.5, 8, 22)
            fw = "700" if el.get("bold") is not False else "500"
            tfill = _safe_color(el.get("color") or el.get("fill"), "#111827")
            if tfill == "none":
                tfill = "#111827"
            rot = el.get("rotate")
            rot_attr = f' transform="rotate({_clamp_num(rot, 0, -180, 180):.1f} {tx:.1f} {ty:.1f})"' if rot is not None else ""
            parts.append(
                f'<text x="{tx:.1f}" y="{ty:.1f}" text-anchor="{anchor}" font-size="{fs:.1f}" '
                f'font-weight="{fw}" fill="{tfill}"{rot_attr}>{esc(txt[:72])}</text>'
            )
            rendered_count += 1

    if rendered_count == 0:
        return None

    if footer:
        parts.append(
            f'<text x="{W / 2:.1f}" y="{H - 12:.1f}" text-anchor="middle" font-size="11" font-weight="600" fill="#334155">{esc(footer)}</text>'
        )

    return _wrap_svg(W, H, parts)

