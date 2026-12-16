"""
Real Python Scientific & Engineering Diagram Engines powered by:
  - matplotlib  : Publication-grade Cartesian graphs, geometry plots, and bar charts (SVG)
  - schemdraw   : Electrical & Physics circuit schematics (Ohm's law, series, parallel, RC)
  - graphviz    : Directed acyclic hierarchies & classification trees (DOT -> SVG)
  - svgwrite    : Clean vector badge/banner & structured textbook diagrams
  - cairosvg    : Crisp SVG -> PNG rasterization
  - svglib + reportlab : Vector SVG -> PDF conversion helper

Security:
  - Zero eval() / exec() / shell=True.
  - Math curves evaluated strictly through svg_engine.evaluate_safe_math_expr (AST allowlist).
  - All Graphviz labels sanitized to prevent DOT injection.
"""

from __future__ import annotations

import base64
import io
import math
import os
import re
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from svg_engine import evaluate_safe_math_expr, esc

LIBRARIES: Dict[str, Optional[str]] = {}

# Probe installed libraries once at import time
try:
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from matplotlib import font_manager
    from matplotlib.patches import Circle as MplCircle
    from matplotlib.patches import Polygon as MplPolygon

    # Register bundled Devanagari & Math fonts so Hindi/Unicode symbols stay sharp
    _FONTS_DIR = Path(__file__).resolve().parent.parent / "backend" / "src" / "assets" / "fonts"
    for _fname in ("NotoSansDevanagari.ttf", "DejaVuSans.ttf", "DejaVuSans-Bold.ttf", "NotoSans.ttf"):
        _fpath = _FONTS_DIR / _fname
        if _fpath.exists():
            try:
                font_manager.fontManager.addfont(str(_fpath))
            except Exception:
                pass

    plt.rcParams["svg.fonttype"] = "none"
    plt.rcParams["font.family"] = ["Noto Sans Devanagari", "DejaVu Sans", "sans-serif"]
    plt.rcParams["axes.unicode_minus"] = False
    LIBRARIES["matplotlib"] = matplotlib.__version__
except Exception:
    plt = None  # type: ignore
    MplCircle = None  # type: ignore
    MplPolygon = None  # type: ignore
    LIBRARIES["matplotlib"] = None

try:
    import schemdraw
    import schemdraw.elements as elm

    LIBRARIES["schemdraw"] = getattr(schemdraw, "__version__", "installed")
except Exception:
    schemdraw = None  # type: ignore
    elm = None  # type: ignore
    LIBRARIES["schemdraw"] = None

try:
    import graphviz

    LIBRARIES["graphviz"] = getattr(graphviz, "__version__", "installed")
except Exception:
    graphviz = None  # type: ignore
    LIBRARIES["graphviz"] = None

try:
    import svgwrite

    LIBRARIES["svgwrite"] = getattr(svgwrite, "__version__", "installed")
except Exception:
    svgwrite = None  # type: ignore
    LIBRARIES["svgwrite"] = None

try:
    import cairosvg

    LIBRARIES["cairosvg"] = getattr(cairosvg, "__version__", "installed")
except Exception:
    cairosvg = None  # type: ignore
    LIBRARIES["cairosvg"] = None

try:
    import reportlab
    from reportlab.graphics import renderPDF
    from svglib.svglib import svg2rlg

    LIBRARIES["reportlab"] = getattr(reportlab, "__version__", "installed")
    LIBRARIES["svglib"] = "installed"
except Exception:
    renderPDF = None  # type: ignore
    svg2rlg = None  # type: ignore
    LIBRARIES["reportlab"] = None
    LIBRARIES["svglib"] = None

CURVE_COLORS = ["#111827", "#334155", "#475569", "#0F172A", "#64748B"]


def _extract_clean_svg(raw_svg: str) -> Optional[str]:
    idx = raw_svg.find("<svg")
    end = raw_svg.rfind("</svg>")
    if idx == -1 or end == -1 or end <= idx:
        return None
    svg = raw_svg[idx : end + 6]
    # Remove RDF/Matplotlib metadata blocks for compact, strictly valid SVG
    svg = re.sub(r"<metadata\b[^>]*>[\s\S]*?</metadata>", "", svg, flags=re.IGNORECASE)
    # Remove XML/DOCTYPE headers and ensure Devanagari font stack on root
    if "font-family=" not in svg[:240]:
        svg = svg.replace("<svg ", '<svg font-family="Noto Sans Devanagari, DejaVu Sans, sans-serif" ', 1)
    return svg


# ---------------------------------------------------------------------------
# 1. REAL MATPLOTLIB ENGINE (Cartesian, Geometry, Bar)
# ---------------------------------------------------------------------------

def render_matplotlib_svg(spec: Dict[str, Any]) -> Optional[str]:
    if plt is None:
        return None

    ptype = str(spec.get("plotType") or "cartesian").lower()
    if ptype == "venn":
        # Let svg_engine handle Venn cleanly (matplotlib doesn't include venn natively)
        return None

    fig = None
    try:
        fig, ax = plt.subplots(figsize=(6.8, 3.7), dpi=100)
        fig.patch.set_facecolor("#FFFFFF")
        ax.set_facecolor("#FFFFFF")

        title = str(spec.get("title") or "").strip()
        if title:
            ax.set_title(title[:76], fontsize=12.5, fontweight="bold", color="#0F172A", pad=12)

        if ptype == "bar":
            bars = spec.get("bars") or []
            if not bars:
                return None
            labels = [str(b.get("label") or "")[:18] for b in bars[:10]]
            vals = [max(0.0, float(b.get("value", 0))) for b in bars[:10]]
            colors = [str(b.get("color") or CURVE_COLORS[i % len(CURVE_COLORS)]) for i, b in enumerate(bars[:10])]

            x_pos = list(range(len(labels)))
            rects = ax.bar(x_pos, vals, color=colors, width=0.56, edgecolor="#FFFFFF", linewidth=1.2, alpha=0.9)
            ax.set_xticks(x_pos)
            ax.set_xticklabels(labels, fontsize=9.5, color="#334155")
            if spec.get("yLabel"):
                ax.set_ylabel(str(spec["yLabel"]), fontsize=10.5, fontweight="bold", color="#1E293B")
            ax.grid(axis="y", linestyle="--", alpha=0.45, color="#CBD5E1")
            ax.set_axisbelow(True)
            max_v = max(vals) if vals and max(vals) > 0 else 10.0
            ax.set_ylim(0, max_v * 1.18)
            for rect, val in zip(rects, vals):
                txt = str(int(round(val))) if abs(val - round(val)) < 1e-6 else f"{val:.1f}"
                ax.text(
                    rect.get_x() + rect.get_width() / 2.0,
                    rect.get_height() + max_v * 0.025,
                    txt,
                    ha="center",
                    va="bottom",
                    fontsize=9.5,
                    fontweight="bold",
                    color="#0F172A",
                )
            for spine in ("top", "right"):
                ax.spines[spine].set_visible(False)

        elif ptype == "geometry":
            shapes = spec.get("shapes") or []
            if not shapes:
                return None
            ax.set_facecolor("#FFFFFF")
            all_x: List[float] = []
            all_y: List[float] = []

            for idx, s in enumerate(shapes[:12]):
                col = str(s.get("stroke") or CURVE_COLORS[idx % len(CURVE_COLORS)])
                kind = s.get("kind")
                if kind == "polygon":
                    raw_pts = s.get("points") or []
                    if len(raw_pts) < 3:
                        continue
                    pts = [(float(p[0]), float(p[1])) for p in raw_pts]
                    for x, y in pts:
                        all_x.append(x)
                        all_y.append(y)
                    poly = MplPolygon(pts, closed=True, facecolor=col, edgecolor=col, alpha=0.18, linewidth=2.2)
                    ax.add_patch(poly)
                    # Draw crisp border
                    xs = [p[0] for p in pts] + [pts[0][0]]
                    ys = [p[1] for p in pts] + [pts[0][1]]
                    ax.plot(xs, ys, color=col, linewidth=2.3)

                    cx = sum(p[0] for p in pts) / len(pts)
                    cy = sum(p[1] for p in pts) / len(pts)
                    v_labels = s.get("vertexLabels") or []
                    for vi, (vx, vy) in enumerate(pts):
                        ax.scatter([vx], [vy], color=col, s=26, zorder=5)
                        if vi < len(v_labels) and v_labels[vi]:
                            dx, dy = vx - cx, vy - cy
                            dist = math.hypot(dx, dy) or 1.0
                            ax.annotate(
                                str(v_labels[vi]),
                                (vx, vy),
                                xytext=(dx / dist * 16, dy / dist * 14),
                                textcoords="offset points",
                                ha="center",
                                va="center",
                                fontsize=10.5,
                                fontweight="bold",
                                color="#0F172A",
                            )
                    s_labels = s.get("sideLabels") or []
                    for si in range(len(pts)):
                        if si < len(s_labels) and s_labels[si]:
                            ax1, ay1 = pts[si]
                            bx1, by1 = pts[(si + 1) % len(pts)]
                            mx, my = (ax1 + bx1) / 2.0, (ay1 + by1) / 2.0
                            dx, dy = mx - cx, my - cy
                            dist = math.hypot(dx, dy) or 1.0
                            ax.annotate(
                                str(s_labels[si]),
                                (mx, my),
                                xytext=(dx / dist * 14, dy / dist * 13),
                                textcoords="offset points",
                                ha="center",
                                va="center",
                                fontsize=9.5,
                                fontweight="bold",
                                color="#1E293B",
                            )
                elif kind == "circle":
                    c = s.get("center") or [0, 0]
                    r = float(s.get("radius") or 1)
                    cx, cy = float(c[0]), float(c[1])
                    all_x.extend([cx - r, cx + r])
                    all_y.extend([cy - r, cy + r])
                    circ = MplCircle((cx, cy), r, facecolor=col, edgecolor=col, alpha=0.16, linewidth=2.2)
                    ax.add_patch(circ)
                    circ_edge = MplCircle((cx, cy), r, fill=False, edgecolor=col, linewidth=2.2)
                    ax.add_patch(circ_edge)
                    ax.scatter([cx], [cy], color="#0F172A", s=24, zorder=5)
                    if s.get("label"):
                        ax.plot([cx, cx + r], [cy, cy], color="#DC2626", linestyle="--", linewidth=1.6)
                        ax.text(cx + r / 2.0, cy + r * 0.1, str(s["label"]), ha="center", fontsize=10, fontweight="bold", color="#DC2626")
                elif kind == "segment":
                    f = s.get("from") or [0, 0]
                    t = s.get("to") or [1, 1]
                    x1, y1, x2, y2 = float(f[0]), float(f[1]), float(t[0]), float(t[1])
                    all_x.extend([x1, x2])
                    all_y.extend([y1, y2])
                    ls = "--" if s.get("dashed") else "-"
                    ax.plot([x1, x2], [y1, y2], color=col, linestyle=ls, linewidth=2.0)
                    if s.get("label"):
                        ax.text((x1 + x2) / 2.0, (y1 + y2) / 2.0, str(s["label"]), fontsize=9.5, fontweight="bold", color="#1E293B")

            if not all_x or not all_y:
                return None
            px_pad = max((max(all_x) - min(all_x)) * 0.24, 0.8)
            py_pad = max((max(all_y) - min(all_y)) * 0.24, 0.8)
            ax.set_xlim(min(all_x) - px_pad, max(all_x) + px_pad)
            ax.set_ylim(min(all_y) - py_pad, max(all_y) + py_pad)
            ax.set_aspect("equal", adjustable="datalim")
            ax.axis("off")

        else:
            # Cartesian curve plot
            xr = spec.get("xRange") or [-5, 5]
            x_min = float(xr[0]) if len(xr) >= 2 else -5.0
            x_max = float(xr[1]) if len(xr) >= 2 and float(xr[1]) > x_min else x_min + 10.0

            curves_in = spec.get("curves") or []
            points_in = spec.get("points") or []
            plotted_any = False

            for idx, c in enumerate(curves_in[:5]):
                col = str(c.get("color") or CURVE_COLORS[idx % len(CURVE_COLORS)])
                label = str(c.get("label") or "").strip() or None
                ls = "--" if c.get("dashed") else "-"
                xs: List[float] = []
                ys: List[float] = []
                raw_pts = c.get("points")
                if isinstance(raw_pts, list) and len(raw_pts) >= 2:
                    for pair in raw_pts[:200]:
                        if isinstance(pair, (list, tuple)) and len(pair) >= 2:
                            px, py = float(pair[0]), float(pair[1])
                            if math.isfinite(px) and math.isfinite(py):
                                xs.append(px)
                                ys.append(py)
                elif isinstance(c.get("expr"), str) and c["expr"].strip():
                    steps = 220
                    for i in range(steps + 1):
                        xv = x_min + (x_max - x_min) * (i / steps)
                        yv = evaluate_safe_math_expr(c["expr"], xv)
                        xs.append(xv)
                        ys.append(yv if math.isfinite(yv) and abs(yv) < 1e5 else float("nan"))
                if any(math.isfinite(v) for v in ys):
                    ax.plot(xs, ys, color=col, linestyle=ls, linewidth=2.4, label=label)
                    plotted_any = True

            if not plotted_any and not points_in:
                return None

            ax.set_xlim(x_min, x_max)
            yr = spec.get("yRange")
            if isinstance(yr, (list, tuple)) and len(yr) >= 2 and float(yr[1]) > float(yr[0]):
                ax.set_ylim(float(yr[0]), float(yr[1]))

            ax.axhline(0, color="#334155", linewidth=1.2)
            ax.axvline(0, color="#334155", linewidth=1.2)
            ax.grid(True, linestyle="--", alpha=0.45, color="#CBD5E1")
            ax.set_xlabel(str(spec.get("xLabel") or "x-अक्ष / x"), fontsize=10.5, fontweight="bold", color="#1E293B")
            ax.set_ylabel(str(spec.get("yLabel") or "y-अक्ष / y"), fontsize=10.5, fontweight="bold", color="#1E293B")

            for p in points_in[:10]:
                try:
                    px, py = float(p["x"]), float(p["y"])
                except Exception:
                    continue
                pcol = str(p.get("color") or "#DC2626")
                if p.get("dropLines"):
                    ax.plot([px, px], [0, py], color="#94A3B8", linestyle=":", linewidth=1.2)
                    ax.plot([0, px], [py, py], color="#94A3B8", linestyle=":", linewidth=1.2)
                ax.scatter([px], [py], color=pcol, edgecolor="#FFFFFF", linewidth=1.2, s=46, zorder=6)
                plbl = str(p.get("label") or "").strip()
                if plbl:
                    ax.annotate(
                        plbl,
                        (px, py),
                        xytext=(7, 7),
                        textcoords="offset points",
                        fontsize=9.5,
                        fontweight="bold",
                        color="#0F172A",
                    )

            handles, lbls = ax.get_legend_handles_labels()
            if handles:
                ax.legend(frameon=True, facecolor="#FFFFFF", edgecolor="#CBD5E1", fontsize=9.5, loc="best")
            for spine in ("top", "right"):
                ax.spines[spine].set_color("#CBD5E1")

        fig.tight_layout(pad=1.0)
        buf = io.StringIO()
        fig.savefig(buf, format="svg", facecolor="#FFFFFF")
        return _extract_clean_svg(buf.getvalue())
    except Exception:
        return None
    finally:
        if fig is not None:
            plt.close(fig)


# ---------------------------------------------------------------------------
# 2. REAL SCHEMDRAW ENGINE (Physics & Electronics Circuit Schematics)
# ---------------------------------------------------------------------------

def _safe_schemdraw_label(text: Any, max_len: int = 16) -> str:
    raw = str(text or "").strip()[:max_len]
    # Schemdraw parses labels via XML ElementTree internally; escape bare &, <, >
    escaped = re.sub(r"&(?!amp;|lt;|gt;|quot;|apos;|#\d+;|#x[0-9a-fA-F]+;)", "&amp;", raw)
    return escaped.replace("<", "&lt;").replace(">", "&gt;")


def render_schemdraw_circuit_svg(spec: Dict[str, Any]) -> Optional[str]:
    if schemdraw is None or elm is None:
        return None

    circuit_type = str(spec.get("circuitType") or "ohms_law").lower()
    title = str(spec.get("title") or "विद्युत परिपथ आरेख / Electric Circuit").strip()
    voltage = _safe_schemdraw_label(spec.get("voltage") or "V")
    r1 = _safe_schemdraw_label(spec.get("r1") or "R₁")
    r2 = _safe_schemdraw_label(spec.get("r2") or "R₂")
    r3 = _safe_schemdraw_label(spec.get("r3") or "R₃")
    current = _safe_schemdraw_label(spec.get("current") or "I")
    cap = _safe_schemdraw_label(spec.get("capacitor") or "C")

    try:
        with schemdraw.Drawing(show=False) as d:
            d.config(fontsize=11.5, lw=1.8, color="#0F172A", unit=2.6)

            if circuit_type == "parallel":
                d += elm.SourceV().up().label(voltage, color="#111827")
                d += elm.Line().right(1.2)
                d += elm.CurrentLabelInline(direction="in").label(current, color="#111827")
                d.push()
                d += elm.Resistor().down().label(r1, loc="bottom", color="#111827")
                d.pop()
                d += elm.Line().right(2.4)
                d += elm.Resistor().down().label(r2, loc="bottom", color="#111827")
                d += elm.Line().left(3.6)

            elif circuit_type == "series":
                d += elm.SourceV().up().label(voltage, color="#111827")
                d += elm.Resistor().right().label(r1, color="#111827")
                d += elm.Resistor().right().label(r2, color="#111827")
                if spec.get("r3"):
                    d += elm.Resistor().down().label(r3, color="#111827")
                    d += elm.Line().left(5.2)
                else:
                    d += elm.Line().down(2.6)
                    d += elm.Switch().left().label("K", loc="bottom")
                    d += elm.Line().left(2.6)

            elif circuit_type == "rc":
                d += elm.SourceV().up().label(voltage, color="#111827")
                d += elm.Resistor().right().label(r1, color="#111827")
                d += elm.Capacitor().down().label(cap, color="#111827")
                d += elm.Line().left()

            elif circuit_type == "bridge":
                d += elm.Resistor().theta(45).length(2.8).label("P", color="#111827")
                d += elm.Resistor().theta(-45).length(2.8).label("Q", color="#111827")
                d += elm.Resistor().theta(-135).length(2.8).label("S", color="#111827")
                d += elm.Resistor().theta(135).length(2.8).label("R", color="#111827")
                d.move(1.98, 1.98)
                d += elm.MeterArrow().down(3.96).label("G", color="#111827")

            else:
                # Classic Ohm's Law / Ammeter + Voltmeter textbook loop
                d += elm.SourceV().up().label(voltage, color="#111827")
                d += elm.MeterA().right().label("A", color="#111827")
                d.push()
                d += elm.Resistor().right().label(r1, color="#111827")
                d.push()
                d += elm.Line().down(2.6)
                d += elm.Switch().left().label("K (कुंजी)", loc="bottom")
                d += elm.Line().left(2.6)
                d.pop()
                # Voltmeter across resistor
                d.pop()
                d += elm.Line().up(1.3)
                d += elm.MeterV().right().label("V", color="#111827")
                d += elm.Line().down(1.3)

            raw_svg = d.get_imagedata("svg").decode("utf-8", errors="ignore")

        clean = _extract_clean_svg(raw_svg)
        if not clean:
            return None

        # Wrap with a clean white canvas + textbook title header
        vb_match = re.search(r'viewBox="([^"]+)"', clean)
        if vb_match:
            parts = [float(v) for v in vb_match.group(1).split()]
            if len(parts) == 4:
                vx, vy, vw, vh = parts
                inner_start = clean.find(">") + 1
                inner = clean[inner_start : clean.rfind("</svg>")]
                pad = 22.0
                title_h = 34.0
                nw, nh = vw + pad * 2, vh + pad * 2 + title_h
                return (
                    f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {nw:.1f} {nh:.1f}" '
                    f'font-family="Noto Sans Devanagari, DejaVu Sans, sans-serif">'
                    f'<rect x="0" y="0" width="{nw:.1f}" height="{nh:.1f}" fill="#FFFFFF"/>'
                    f'<text x="{nw / 2:.1f}" y="24" text-anchor="middle" font-size="14" font-weight="700" fill="#0F172A">{esc(title[:64])}</text>'
                    f'<g transform="translate({pad - vx:.1f}, {pad + title_h - vy:.1f})">{inner}</g>'
                    f"</svg>"
                )
        return clean
    except Exception:
        return None


# ---------------------------------------------------------------------------
# 3. REAL GRAPHVIZ ENGINE (Directed Hierarchies & Branching DAGs)
# ---------------------------------------------------------------------------

def _sanitize_dot_label(text: str) -> str:
    return re.sub(r'["\\<>|{}]', "", str(text or "")).strip()[:44]


def render_graphviz_svg(spec: Dict[str, Any]) -> Optional[str]:
    if graphviz is None:
        return None

    nodes = spec.get("nodes") or []
    edges = spec.get("edges") or []
    if len(nodes) < 2:
        return None

    rankdir = "LR" if str(spec.get("direction") or "TB").upper() == "LR" else "TB"
    title = _sanitize_dot_label(str(spec.get("title") or ""))

    try:
        dot = graphviz.Digraph(format="svg")
        dot.attr(
            rankdir=rankdir,
            bgcolor="#FFFFFF",
            fontname="Noto Sans Devanagari",
            pad="0.25",
            nodesep="0.4",
            ranksep="0.55",
        )
        if title:
            dot.attr(label=title, labelloc="t", fontsize="14", fontcolor="#0F172A")

        fills = ["#FFFFFF", "#F8FAFC", "#F1F5F9"]
        strokes = ["#111827", "#1E293B", "#334155"]

        for idx, n in enumerate(nodes[:16]):
            nid = re.sub(r"[^A-Za-z0-9_]", "", str(n.get("id") or f"N{idx}")) or f"N{idx}"
            lbl = _sanitize_dot_label(str(n.get("label") or nid))
            shape = "diamond" if n.get("shape") == "diamond" else "box"
            style = "filled,rounded" if shape == "box" else "filled"
            dot.node(
                nid,
                label=lbl,
                shape=shape,
                style=style,
                fillcolor=fills[idx % len(fills)],
                color=strokes[idx % len(strokes)],
                penwidth="1.6",
                fontname="Noto Sans Devanagari",
                fontsize="11",
                fontcolor="#111827",
            )

        for e in edges[:24]:
            fid = re.sub(r"[^A-Za-z0-9_]", "", str(e.get("from") or ""))
            tid = re.sub(r"[^A-Za-z0-9_]", "", str(e.get("to") or ""))
            if fid and tid:
                elbl = _sanitize_dot_label(str(e.get("label") or ""))
                dot.edge(
                    fid,
                    tid,
                    label=elbl if elbl else None,
                    color="#475569",
                    penwidth="1.6",
                    fontname="Noto Sans Devanagari",
                    fontsize="9.5",
                    fontcolor="#334155",
                )

        raw_svg = dot.pipe(format="svg").decode("utf-8", errors="ignore")
        return _extract_clean_svg(raw_svg)
    except Exception:
        return None


# ---------------------------------------------------------------------------
# 4. REAL SVGWRITE ENGINE (Structured Comparison & Layered Textbook Diagrams)
# ---------------------------------------------------------------------------

def render_svgwrite_formula_card(spec: Dict[str, Any]) -> Optional[str]:
    if svgwrite is None:
        return None

    title = str(spec.get("title") or "प्रमुख सूत्र एवं तथ्य").strip()[:68]
    formula = str(spec.get("formula") or "").strip()[:70]
    items = spec.get("items") or []
    if not formula and not items:
        return None

    W, H = 660, 320
    try:
        dwg = svgwrite.Drawing(size=(f"{W}px", f"{H}px"), viewBox=f"0 0 {W} {H}")
        dwg.add(dwg.rect(insert=(0, 0), size=(W, H), fill="#FFFFFF"))
        dwg.add(
            dwg.text(
                title,
                insert=(W / 2, 30),
                text_anchor="middle",
                font_size="15px",
                font_weight="bold",
                fill="#0F172A",
                font_family="Noto Sans Devanagari, DejaVu Sans, sans-serif",
            )
        )

        y_cursor = 52
        if formula:
            dwg.add(
                dwg.rect(
                    insert=(80, y_cursor),
                    size=(W - 160, 52),
                    rx=12,
                    ry=12,
                    fill="#E6F4F1",
                    stroke="#0D9488",
                    stroke_width=2.2,
                )
            )
            dwg.add(
                dwg.text(
                    formula,
                    insert=(W / 2, y_cursor + 32),
                    text_anchor="middle",
                    font_size="16px",
                    font_weight="bold",
                    fill="#0F766E",
                    font_family="Noto Sans Devanagari, DejaVu Sans, sans-serif",
                )
            )
            y_cursor += 70

        cols = 2
        card_w = 290
        card_h = 62
        gap_x, gap_y = 24, 14
        start_x = (W - (cols * card_w + gap_x)) / 2
        fills = ["#EFF6FF", "#FEF3C7", "#F3E8FF", "#ECFDF5"]
        strokes = ["#0284C7", "#D97706", "#7C3AED", "#059669"]

        for idx, it in enumerate(items[:4]):
            r, c = divmod(idx, cols)
            bx = start_x + c * (card_w + gap_x)
            by = y_cursor + r * (card_h + gap_y)
            dwg.add(
                dwg.rect(
                    insert=(bx, by),
                    size=(card_w, card_h),
                    rx=9,
                    ry=9,
                    fill=fills[idx % len(fills)],
                    stroke=strokes[idx % len(strokes)],
                    stroke_width=1.8,
                )
            )
            dwg.add(
                dwg.text(
                    str(it.get("title") or "")[:32],
                    insert=(bx + 14, by + 24),
                    font_size="12px",
                    font_weight="bold",
                    fill="#0F172A",
                    font_family="Noto Sans Devanagari, DejaVu Sans, sans-serif",
                )
            )
            dwg.add(
                dwg.text(
                    str(it.get("detail") or "")[:38],
                    insert=(bx + 14, by + 45),
                    font_size="10.8px",
                    fill="#334155",
                    font_family="Noto Sans Devanagari, DejaVu Sans, sans-serif",
                )
            )

        return _extract_clean_svg(dwg.tostring())
    except Exception:
        return None


# ---------------------------------------------------------------------------
# 5. REAL CAIROSVG & SVGLIB+REPORTLAB CONVERTERS
# ---------------------------------------------------------------------------

def convert_svg_to_png_b64(svg_markup: str, output_width: int = 1100) -> Optional[str]:
    if cairosvg is None:
        return None
    try:
        png_bytes = cairosvg.svg2png(bytestring=svg_markup.encode("utf-8"), output_width=min(max(output_width, 320), 1800))
        return base64.b64encode(png_bytes).decode("ascii")
    except Exception:
        return None


def convert_svg_to_reportlab_pdf_b64(svg_markup: str) -> Optional[str]:
    if svg2rlg is None or renderPDF is None:
        return None
    try:
        drawing = svg2rlg(io.BytesIO(svg_markup.encode("utf-8")))
        if drawing is None:
            return None
        out = io.BytesIO()
        renderPDF.drawToFile(drawing, out)
        return base64.b64encode(out.getvalue()).decode("ascii")
    except Exception:
        return None


def detect_circuit_spec_from_text(question: str, explanation: str, topic: str = "") -> Optional[Dict[str, Any]]:
    combined = f"{question}\n{topic}\n{explanation}"
    if not re.search(
        r"(ओम\s*का\s*नियम|ohm'?s?\s*law|प्रतिरोधक|प्रतिरोध|resistor|विद्युत\s*परिपथ|electric\s*circuit|श्रेणीक्रम|समांतर\s*क्रम|series\s*circuit|parallel\s*circuit|संधारित्र|capacitor|एम्पीयर|अमीटर|वोल्टमीटर)",
        combined,
        re.IGNORECASE,
    ):
        return None

    # Extract resistor/voltage values from question first (avoid duplicating values repeated in solution steps)
    q_ohms = re.findall(r"(\d+(?:\.\d+)?\s*(?:Ω|ohm|ओम))", question, re.IGNORECASE)
    ohms = q_ohms if q_ohms else re.findall(r"(\d+(?:\.\d+)?\s*(?:Ω|ohm|ओम))", combined, re.IGNORECASE)
    q_volts = re.findall(r"(\d+(?:\.\d+)?\s*(?:V|वोल्ट))", question, re.IGNORECASE)
    volts = q_volts if q_volts else re.findall(r"(\d+(?:\.\d+)?\s*(?:V|वोल्ट))", combined, re.IGNORECASE)
    r1 = ohms[0] if len(ohms) >= 1 else "R₁"
    r2 = ohms[1] if len(ohms) >= 2 else "R₂"
    r3 = ohms[2] if len(ohms) >= 3 else ""
    voltage = volts[0] if volts else "V"

    q_and_topic = f"{question}\n{topic}"
    if re.search(r"(व्हीटस्टोन|wheatstone)", combined, re.IGNORECASE):
        ctype = "bridge"
        title = topic or "व्हीटस्टोन सेतु (Wheatstone Bridge)"
    elif re.search(r"(श्रेणीक्रम|श्रेणी\s*क्रम|series)", q_and_topic, re.IGNORECASE):
        ctype = "series"
        title = topic or "श्रेणीक्रम परिपथ (Series Circuit)"
    elif re.search(r"(समांतर|समानांतर|parallel)", q_and_topic, re.IGNORECASE):
        ctype = "parallel"
        title = topic or "समांतर क्रम परिपथ (Parallel Circuit)"
    elif re.search(r"(संधारित्र|capacitor|\bRC\b)", q_and_topic, re.IGNORECASE):
        ctype = "rc"
        title = topic or "RC परिपथ आरेख (RC Circuit)"
    elif re.search(r"(समांतर|समानांतर|parallel)", combined, re.IGNORECASE):
        ctype = "parallel"
        title = topic or "समांतर क्रम परिपथ (Parallel Circuit)"
    elif re.search(r"(श्रेणीक्रम|श्रेणी\s*क्रम|series)", combined, re.IGNORECASE):
        ctype = "series"
        title = topic or "श्रेणीक्रम परिपथ (Series Circuit)"
    elif re.search(r"(संधारित्र|capacitor|\bRC\b)", combined, re.IGNORECASE):
        ctype = "rc"
        title = topic or "RC परिपथ आरेख (RC Circuit)"
    else:
        ctype = "ohms_law"
        title = topic or "ओम का नियम - विद्युत परिपथ (Ohm's Law)"

    return {
        "circuitType": ctype,
        "title": title,
        "voltage": voltage,
        "r1": r1,
        "r2": r2,
        "r3": r3,
    }
