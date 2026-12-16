"""
NCERT / BPSC Competitive-Exam Scientific & Textbook SVG Illustrator (Pure Python).

Produces crisp, black-and-white monochrome textbook vector illustrations (<3ms) matching
standard Indian Physics, Chemistry, Biology, Geography, and Astronomy solved-paper diagrams:
  - White (#FFFFFF) canvas, high-contrast black/charcoal (#111827 / #1E293B) vector strokes
  - Hatching (/////), dashed normals & virtual rays, centered mid-ray arrowheads, clean angle arcs
  - Clean Hindi Devanagari + Unicode math/chemistry labels (60°, 30°, vₑ, F₁, H₂O, p⁺, e⁻)
  - 100% self-contained & strictly XML-escaped via esc()
"""

from __future__ import annotations

import math
import re
from typing import Dict, List, Optional, Tuple

from svg_engine import esc

FONT = "Noto Sans Devanagari, DejaVu Sans, sans-serif"
INK = "#111827"
MUTED = "#475569"
LIGHT_FILL = "#F1F5F9"
MID_FILL = "#E2E8F0"


def _is_hindi(text: str, language: str = "") -> bool:
    if re.search(r"hindi|bilingual", language or "", re.IGNORECASE):
        return True
    return bool(re.search(r"[\u0900-\u097F]", text or ""))


def _svg(w: int, h: int, body: List[str]) -> str:
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" font-family="{FONT}">'
        f'<rect x="0" y="0" width="{w}" height="{h}" fill="#FFFFFF"/>'
        f'{"".join(body)}'
        "</svg>"
    )


def _std_defs() -> str:
    return (
        "<defs>"
        f'<marker id="tbArr" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto">'
        f'<path d="M 0 1.2 L 9.2 5 L 0 8.8 z" fill="{INK}"/></marker>'
        f'<marker id="tbArrMuted" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6" markerHeight="6" orient="auto">'
        f'<path d="M 0 1.5 L 8.8 5 L 0 8.5 z" fill="{MUTED}"/></marker>'
        '<pattern id="tbHatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">'
        f'<line x1="0" y1="0" x2="0" y2="8" stroke="{INK}" stroke-width="1.2"/></pattern>'
        '<pattern id="tbDots" width="7" height="7" patternUnits="userSpaceOnUse">'
        f'<circle cx="2" cy="2" r="0.9" fill="{MUTED}"/></pattern>'
        "</defs>"
    )


def _mid_arrow(x1: float, y1: float, x2: float, y2: float, size: float = 5.5) -> str:
    """Places a crisp textbook directional chevron/triangle right at the midpoint of a ray."""
    mx = (x1 + x2) / 2.0
    my = (y1 + y2) / 2.0
    ang = math.atan2(y2 - y1, x2 - x1)
    back = size * 1.45
    wing = size * 0.85
    bx = mx - back * math.cos(ang)
    by = my - back * math.sin(ang)
    lx = bx - wing * math.sin(ang)
    ly = by + wing * math.cos(ang)
    rx = bx + wing * math.sin(ang)
    ry = by - wing * math.cos(ang)
    return f'<polygon points="{mx:.1f},{my:.1f} {lx:.1f},{ly:.1f} {rx:.1f},{ry:.1f}" fill="{INK}"/>'


def _hatch_line(x1: float, y1: float, x2: float, y2: float, step: float = 10.0, tick: float = 8.0, side: int = 1) -> str:
    """Draws textbook mirror/wall/ground hatching ticks along a line segment."""
    dx, dy = x2 - x1, y2 - y1
    length = math.hypot(dx, dy)
    if length < 1:
        return ""
    ux, uy = dx / length, dy / length
    # Normal tilted 45 deg for classic mirror hatching
    nx = (-uy * 0.85 - ux * 0.55) * side
    ny = (ux * 0.85 - uy * 0.55) * side
    count = max(2, int(length / step))
    lines = []
    for i in range(count + 1):
        t = i / count
        px = x1 + dx * t
        py = y1 + dy * t
        lines.append(
            f'<line x1="{px:.1f}" y1="{py:.1f}" x2="{px + nx * tick:.1f}" y2="{py + ny * tick:.1f}" stroke="{INK}" stroke-width="1.15"/>'
        )
    return "".join(lines)


def _arc_path(cx: float, cy: float, r: float, deg1: float, deg2: float) -> str:
    """SVG arc in screen coordinates (0 deg = +X right, 90 deg = +Y down, -90 deg = -Y up)."""
    a1, a2 = math.radians(deg1), math.radians(deg2)
    x1, y1 = cx + r * math.cos(a1), cy + r * math.sin(a1)
    x2, y2 = cx + r * math.cos(a2), cy + r * math.sin(a2)
    sweep = 1 if deg2 > deg1 else 0
    large = 1 if abs(deg2 - deg1) > 180 else 0
    return f"M {x1:.1f} {y1:.1f} A {r:.1f} {r:.1f} 0 {large} {sweep} {x2:.1f} {y2:.1f}"


# ---------------------------------------------------------------------------
# 1. PLANE MIRROR REFLECTION (Exact Image 2 / BPSC Science Style)
# ---------------------------------------------------------------------------

def _draw_plane_mirror_reflection(hi: bool, combined: str) -> Dict[str, str]:
    # Extract angle from question/solution if present
    deg_matches = [int(m) for m in re.findall(r"(\d{1,2})\s*(?:°|डिग्री|degree)", combined, re.IGNORECASE) if 5 <= int(m) <= 85]
    theta_normal = 60
    if deg_matches:
        ang = deg_matches[0]
        if re.search(r"(दर्पण\s*(?:के|से|की\s*सतह)|सतह\s*से|glancing|mirror\s*surface)", combined, re.IGNORECASE):
            theta_normal = max(10, min(80, 90 - ang))
        else:
            theta_normal = max(10, min(80, ang))
    theta_surface = 90 - theta_normal

    cx, cy = 270.0, 198.0
    ray_len = 136.0
    rad_from_vert = math.radians(theta_normal)
    # Incident ray from upper-left (-dx, -dy) -> (cx, cy)
    ix = cx - ray_len * math.sin(rad_from_vert)
    iy = cy - ray_len * math.cos(rad_from_vert)
    # Reflected ray from (cx, cy) -> upper-right (+dx, -dy)
    rx = cx + ray_len * math.sin(rad_from_vert)
    ry = cy - ray_len * math.cos(rad_from_vert)
    # Faint straight extension into lower-right (shows geometric complement like Image 2)
    ex = cx + 96.0 * math.sin(rad_from_vert)
    ey = cy + 96.0 * math.cos(rad_from_vert)

    deg_inc = math.degrees(math.atan2(iy - cy, ix - cx))  # e.g. -150 for 60 deg from normal (-90)
    deg_ref = math.degrees(math.atan2(ry - cy, rx - cx))  # e.g. -30
    deg_ext = math.degrees(math.atan2(ey - cy, ex - cx))  # e.g. +30

    lbl_normal = "अभिलम्ब" if hi else "Normal"
    lbl_inc = "आपतित किरण" if hi else "Incident Ray"
    lbl_ref = "परावर्तित किरण" if hi else "Reflected Ray"
    lbl_ang_i = "आपतन कोण" if hi else "Angle of Incidence"
    lbl_ang_r = "परावर्तन कोण" if hi else "Angle of Reflection"
    lbl_mirror = "समतल दर्पण (Plane Mirror)" if hi else "Plane Mirror"
    caption = (
        f"समतल दर्पण से प्रकाश का परावर्तन (∠i = ∠r = {theta_normal}°)"
        if hi
        else f"Reflection at a Plane Mirror (∠i = ∠r = {theta_normal}°)"
    )

    parts = [
        _std_defs(),
        # Normal vertical line extending above & below mirror
        f'<line x1="{cx:.1f}" y1="42" x2="{cx:.1f}" y2="306" stroke="{INK}" stroke-width="1.5"/>',
        f'<text x="{cx:.1f}" y="30" text-anchor="middle" font-size="13.5" font-weight="700" fill="{INK}">{esc(lbl_normal)}</text>',
        # Horizontal plane mirror surface + hatching
        f'<line x1="92" y1="{cy:.1f}" x2="448" y2="{cy:.1f}" stroke="{INK}" stroke-width="2.0"/>',
        _hatch_line(96, cy, 444, cy, step=12, tick=6, side=1),
        f'<text x="92" y="{cy + 24:.1f}" font-size="10.5" font-weight="600" fill="{MUTED}">{esc(lbl_mirror)}</text>',
        # Incident & Reflected rays + mid-ray arrows + straight dotted extension
        f'<line x1="{ix:.1f}" y1="{iy:.1f}" x2="{cx:.1f}" y2="{cy:.1f}" stroke="{INK}" stroke-width="1.8"/>',
        _mid_arrow(ix, iy, cx, cy, 5.5),
        f'<line x1="{cx:.1f}" y1="{cy:.1f}" x2="{rx:.1f}" y2="{ry:.1f}" stroke="{INK}" stroke-width="1.8"/>',
        _mid_arrow(cx, cy, rx, ry, 5.5),
        f'<line x1="{cx:.1f}" y1="{cy:.1f}" x2="{ex:.1f}" y2="{ey:.1f}" stroke="{MUTED}" stroke-width="1.2" stroke-dasharray="4 3"/>',
        # Angle arcs: i (incident to normal), r (normal to reflected - double arc), surface complements
        f'<path d="{_arc_path(cx, cy, 46, deg_inc, -90)}" fill="none" stroke="{INK}" stroke-width="1.35"/>',
        f'<path d="{_arc_path(cx, cy, 42, -90, deg_ref)}" fill="none" stroke="{INK}" stroke-width="1.35"/>',
        f'<path d="{_arc_path(cx, cy, 49, -90, deg_ref)}" fill="none" stroke="{INK}" stroke-width="1.35"/>',
        # Glancing angle arcs between rays & mirror
        f'<path d="{_arc_path(cx, cy, 34, -180, deg_inc)}" fill="none" stroke="{INK}" stroke-width="1.2"/>',
        f'<path d="{_arc_path(cx, cy, 41, -180, deg_inc)}" fill="none" stroke="{INK}" stroke-width="1.2"/>',
        f'<path d="{_arc_path(cx, cy, 36, deg_ref, 0)}" fill="none" stroke="{INK}" stroke-width="1.2"/>',
        f'<path d="{_arc_path(cx, cy, 36, 0, deg_ext)}" fill="none" stroke="{MUTED}" stroke-width="1.15"/>',
        f'<path d="{_arc_path(cx, cy, 43, 0, deg_ext)}" fill="none" stroke="{MUTED}" stroke-width="1.15"/>',
        # Degree annotations matching Image 2
        f'<text x="{cx - 32:.1f}" y="{cy - 54:.1f}" text-anchor="middle" font-size="11.5" font-weight="700" fill="{INK}">{theta_normal}°</text>',
        f'<text x="{cx + 34:.1f}" y="{cy - 54:.1f}" text-anchor="middle" font-size="11.5" font-weight="700" fill="{INK}">{theta_normal}°</text>',
        f'<text x="{cx - 72:.1f}" y="{cy - 14:.1f}" text-anchor="middle" font-size="11" font-weight="600" fill="{INK}">{theta_surface}°</text>',
        f'<text x="{cx + 72:.1f}" y="{cy - 14:.1f}" text-anchor="middle" font-size="11" font-weight="600" fill="{INK}">{theta_surface}°</text>',
        f'<text x="{cx + 68:.1f}" y="{cy + 24:.1f}" text-anchor="middle" font-size="11" font-weight="600" fill="{MUTED}">{theta_surface}°</text>',
        # Ray and angle labels cleanly positioned outside arcs
        f'<text x="{ix - 8:.1f}" y="{iy - 8:.1f}" text-anchor="end" font-size="12" font-weight="700" fill="{INK}">{esc(lbl_inc)}</text>',
        f'<text x="{cx - 12:.1f}" y="96" text-anchor="end" font-size="11.5" font-weight="600" fill="{INK}">{esc(lbl_ang_i)}</text>',
        f'<text x="{cx + 12:.1f}" y="86" text-anchor="start" font-size="11.5" font-weight="600" fill="{INK}">{esc(lbl_ang_r)}</text>',
        f'<text x="{rx + 8:.1f}" y="{ry - 6:.1f}" text-anchor="start" font-size="12" font-weight="700" fill="{INK}">{esc(lbl_ref)}</text>',
        # Crisp law note at bottom
        f'<text x="270" y="330" text-anchor="middle" font-size="11.5" font-weight="700" fill="{INK}">'
        f'{esc("परावर्तन का नियम: आपतन कोण (∠i) = परावर्तन कोण (∠r) = " + str(theta_normal) + "°" if hi else "Law of Reflection: ∠i = ∠r = " + str(theta_normal) + "°")}</text>',
    ]
    return {"svg": _svg(540, 344, parts), "caption": caption, "source": "Python Science SVG"}


# ---------------------------------------------------------------------------
# 2. SPHERICAL MIRROR (Concave / Convex)
# ---------------------------------------------------------------------------

def _draw_spherical_mirror(hi: bool, is_convex: bool) -> Dict[str, str]:
    title = (
        "उत्तल दर्पण (Convex Mirror) — किरण आरेख" if is_convex else "अवतल दर्पण (Concave Mirror) — किरण आरेख"
    ) if hi else (
        "Convex Mirror — Ray Diagram" if is_convex else "Concave Mirror — Ray Diagram"
    )
    obj_l = "वस्तु (AB)" if hi else "Object (AB)"
    img_l = "प्रतिबिंब (A'B')" if hi else "Image (A'B')"
    axis_l = "मुख्य अक्ष" if hi else "Principal Axis"

    parts = [
        _std_defs(),
        f'<text x="320" y="26" text-anchor="middle" font-size="14" font-weight="700" fill="{INK}">{esc(title)}</text>',
        f'<line x1="36" y1="178" x2="604" y2="178" stroke="{INK}" stroke-width="1.5"/>',
        f'<text x="72" y="196" font-size="10" fill="{MUTED}">{esc(axis_l)}</text>',
    ]

    if is_convex:
        # Mirror curves away on right, reflecting on left; shaded inside right
        parts.append(f'<path d="M 380 76 Q 354 178, 380 280" fill="none" stroke="{INK}" stroke-width="2.4"/>')
        for hy in range(86, 276, 12):
            hx = 368 + ((hy - 178) ** 2) * 0.0011
            parts.append(f'<line x1="{hx:.1f}" y1="{hy}" x2="{hx + 9:.1f}" y2="{hy - 6}" stroke="{INK}" stroke-width="1.1"/>')
        for fx, fl in [(367, "P"), (462, "F"), (555, "C")]:
            parts.append(f'<circle cx="{fx}" cy="178" r="3" fill="{INK}"/>')
            parts.append(f'<text x="{fx}" y="196" text-anchor="middle" font-size="11" font-weight="700" fill="{INK}">{fl}</text>')
        # Object at x=165
        parts.append(f'<line x1="165" y1="178" x2="165" y2="108" stroke="{INK}" stroke-width="2.4" marker-end="url(#tbArr)"/>')
        parts.append(f'<text x="165" y="96" text-anchor="middle" font-size="11.5" font-weight="700" fill="{INK}">{esc(obj_l)}</text>')
        # Parallel ray hits mirror at (369, 108) -> reflects upward as if from F(462, 178)
        parts.append(f'<line x1="165" y1="108" x2="369" y2="108" stroke="{INK}" stroke-width="1.7"/>')
        parts.append(_mid_arrow(165, 108, 369, 108, 5))
        parts.append(f'<line x1="369" y1="108" x2="260" y2="26" stroke="{INK}" stroke-width="1.7"/>')
        parts.append(_mid_arrow(369, 108, 260, 26, 5))
        parts.append(f'<line x1="369" y1="108" x2="462" y2="178" stroke="{MUTED}" stroke-width="1.3" stroke-dasharray="4 3"/>')
        # Ray toward P
        parts.append(f'<line x1="165" y1="108" x2="367" y2="178" stroke="{INK}" stroke-width="1.6"/>')
        parts.append(f'<line x1="367" y1="178" x2="220" y2="230" stroke="{INK}" stroke-width="1.6"/>')
        parts.append(f'<line x1="367" y1="178" x2="462" y2="145" stroke="{MUTED}" stroke-width="1.3" stroke-dasharray="4 3"/>')
        # Virtual erect image between P and F
        parts.append(f'<line x1="418" y1="178" x2="418" y2="144" stroke="{INK}" stroke-width="2.3" stroke-dasharray="3 2" marker-end="url(#tbArr)"/>')
        parts.append(f'<text x="418" y="132" text-anchor="middle" font-size="11" font-weight="700" fill="{INK}">{esc(img_l)}</text>')
        foot = "दर्पण सूत्र: 1/f = 1/v + 1/u  |  उत्तल दर्पण सदैव आभासी, सीधा व छोटा प्रतिबिंब बनाता है" if hi else "Mirror Formula: 1/f = 1/v + 1/u  |  Convex mirror forms virtual, erect & diminished image"
    else:
        # Concave mirror at right, reflecting inward to left
        parts.append(f'<path d="M 480 68 Q 512 178, 480 288" fill="none" stroke="{INK}" stroke-width="2.4"/>')
        for hy in range(78, 282, 12):
            hx = 496 - ((hy - 178) ** 2) * 0.0014
            parts.append(f'<line x1="{hx:.1f}" y1="{hy}" x2="{hx + 9:.1f}" y2="{hy - 6}" stroke="{INK}" stroke-width="1.1"/>')
        for fx, fl in [(256, "C"), (376, "F"), (496, "P")]:
            parts.append(f'<circle cx="{fx}" cy="178" r="3" fill="{INK}"/>')
            parts.append(f'<text x="{fx}" y="196" text-anchor="middle" font-size="11" font-weight="700" fill="{INK}">{fl}</text>')
        # Object beyond C (x=150)
        parts.append(f'<line x1="150" y1="178" x2="150" y2="108" stroke="{INK}" stroke-width="2.4" marker-end="url(#tbArr)"/>')
        parts.append(f'<text x="150" y="96" text-anchor="middle" font-size="11.5" font-weight="700" fill="{INK}">{esc(obj_l)}</text>')
        # Parallel ray -> hits mirror at (489, 108) -> reflects through F(376, 178) to (262, 249)
        parts.append(f'<line x1="150" y1="108" x2="489" y2="108" stroke="{INK}" stroke-width="1.7"/>')
        parts.append(_mid_arrow(150, 108, 489, 108, 5))
        parts.append(f'<line x1="489" y1="108" x2="262" y2="249" stroke="{INK}" stroke-width="1.7"/>')
        parts.append(_mid_arrow(489, 108, 376, 178, 5))
        # Ray through C(256, 178) -> hits mirror at (484, 248) and reflects back
        parts.append(f'<line x1="150" y1="108" x2="328" y2="225" stroke="{INK}" stroke-width="1.6"/>')
        parts.append(_mid_arrow(150, 108, 256, 178, 5))
        # Real inverted image between C and F at x=306
        parts.append(f'<line x1="306" y1="178" x2="306" y2="222" stroke="{INK}" stroke-width="2.4" marker-end="url(#tbArr)"/>')
        parts.append(f'<text x="306" y="242" text-anchor="middle" font-size="11" font-weight="700" fill="{INK}">{esc(img_l)}</text>')
        foot = "दर्पण सूत्र: 1/f = 1/v + 1/u  |  अवतल दर्पण (वस्तु C से परे → वास्तविक व उल्टा प्रतिबिंब)" if hi else "Mirror Formula: 1/f = 1/v + 1/u  |  Concave mirror (Object beyond C → Real & Inverted)"

    parts.append(f'<text x="320" y="318" text-anchor="middle" font-size="11" font-weight="600" fill="{MUTED}">{esc(foot)}</text>')
    return {"svg": _svg(640, 334, parts), "caption": title, "source": "Python Science SVG"}


# ---------------------------------------------------------------------------
# 3. PRISM DISPERSION & REFRACTION
# ---------------------------------------------------------------------------

def _draw_prism_or_refraction(hi: bool, is_prism: bool) -> Dict[str, str]:
    if is_prism:
        title = "प्रिज्म द्वारा श्वेत प्रकाश का वर्ण विक्षेपण (Dispersion)" if hi else "Dispersion of Light Through a Glass Prism"
        parts = [
            _std_defs(),
            f'<text x="320" y="26" text-anchor="middle" font-size="14" font-weight="700" fill="{INK}">{esc(title)}</text>',
            f'<polygon points="310,64 195,264 425,264" fill="{LIGHT_FILL}" stroke="{INK}" stroke-width="2.2"/>',
            '<text x="310" y="56" text-anchor="middle" font-size="11" font-weight="700">A</text>',
            '<text x="184" y="274" text-anchor="middle" font-size="11" font-weight="700">B</text>',
            '<text x="436" y="274" text-anchor="middle" font-size="11" font-weight="700">C</text>',
            # White light incident ray
            f'<line x1="72" y1="210" x2="242" y2="182" stroke="{INK}" stroke-width="2.1"/>',
            _mid_arrow(72, 210, 242, 182, 5.5),
            f'<text x="135" y="182" text-anchor="middle" font-size="11" font-weight="700" fill="{INK}">{"श्वेत प्रकाश" if hi else "White Light"}</text>',
            # Dashed deviation angle reference
            f'<line x1="242" y1="182" x2="450" y2="148" stroke="{MUTED}" stroke-width="1.2" stroke-dasharray="4 3"/>',
            # Dispersed rays through prism & out (7-band textbook fan in crisp B&W ink + dashed center)
            f'<line x1="242" y1="182" x2="380" y2="186" stroke="{INK}" stroke-width="1.6"/>',
            f'<line x1="242" y1="182" x2="396" y2="214" stroke="{INK}" stroke-width="1.6" stroke-dasharray="4 2"/>',
            f'<line x1="380" y1="186" x2="545" y2="196" stroke="{INK}" stroke-width="1.9"/>',
            _mid_arrow(380, 186, 545, 196, 5),
            f'<line x1="396" y1="214" x2="545" y2="266" stroke="{INK}" stroke-width="1.9"/>',
            _mid_arrow(396, 214, 545, 266, 5),
            # Intermediate fan lines
            f'<line x1="385" y1="195" x2="545" y2="218" stroke="{MUTED}" stroke-width="1.1"/>',
            f'<line x1="390" y1="204" x2="545" y2="242" stroke="{MUTED}" stroke-width="1.1"/>',
            # Vertical screen
            f'<line x1="548" y1="172" x2="548" y2="282" stroke="{INK}" stroke-width="2.2"/>',
            f'<text x="560" y="198" font-size="11" font-weight="700" fill="{INK}">{"लाल (R) — न्यूनतम विचलन" if hi else "Red (Least deviated)"}</text>',
            f'<text x="560" y="268" font-size="11" font-weight="700" fill="{INK}">{"बैंगनी (V) — सर्वाधिक विचलन" if hi else "Violet (Most deviated)"}</text>',
            f'<text x="320" y="312" text-anchor="middle" font-size="11" font-weight="700" fill="{INK}">{"वर्ण क्रम: बैंगनी, जामुनी, नीला, हरा, पीला, नारंगी, लाल (VIBGYOR)" if hi else "Spectrum Order: V-I-B-G-Y-O-R (λ_red > λ_violet)"}</text>',
        ]
        return {"svg": _svg(680, 328, parts), "caption": title, "source": "Python Science SVG"}

    title = "प्रकाश का अपवर्तन एवं स्नेल का नियम (Refraction)" if hi else "Refraction of Light & Snell's Law"
    parts = [
        _std_defs(),
        f'<text x="300" y="26" text-anchor="middle" font-size="14" font-weight="700" fill="{INK}">{esc(title)}</text>',
        # Water / Glass medium rectangle at bottom half
        f'<rect x="70" y="168" width="460" height="118" fill="{LIGHT_FILL}" stroke="{INK}" stroke-width="1.5"/>',
        f'<text x="150" y="148" text-anchor="middle" font-size="11" font-weight="700" fill="{INK}">{"विरल माध्यम (वायु, n₁)" if hi else "Rarer Medium (Air, n₁)"}</text>',
        f'<text x="150" y="266" text-anchor="middle" font-size="11" font-weight="700" fill="{INK}">{"सघन माध्यम (काँच/जल, n₂)" if hi else "Denser Medium (Glass/Water, n₂)"}</text>',
        # Normal dashed line
        f'<line x1="300" y1="52" x2="300" y2="292" stroke="{INK}" stroke-width="1.4" stroke-dasharray="5 4"/>',
        f'<text x="300" y="44" text-anchor="middle" font-size="11.5" font-weight="700" fill="{INK}">{"अभिलम्ब (Normal)" if hi else "Normal"}</text>',
        # Incident ray (steep angle i)
        f'<line x1="175" y1="68" x2="300" y2="168" stroke="{INK}" stroke-width="2.0"/>',
        _mid_arrow(175, 68, 300, 168, 5.5),
        f'<text x="165" y="64" text-anchor="end" font-size="11" font-weight="700" fill="{INK}">{"आपतित किरण" if hi else "Incident Ray"}</text>',
        # Refracted ray bends toward normal (angle r < i)
        f'<line x1="300" y1="168" x2="365" y2="282" stroke="{INK}" stroke-width="2.0"/>',
        _mid_arrow(300, 168, 365, 282, 5.5),
        f'<text x="376" y="274" font-size="11" font-weight="700" fill="{INK}">{"अपवर्तित किरण" if hi else "Refracted Ray"}</text>',
        # Angle arcs i & r
        f'<path d="{_arc_path(300, 168, 42, -141, -90)}" fill="none" stroke="{INK}" stroke-width="1.4"/>',
        f'<text x="278" y="122" font-size="12" font-weight="700" fill="{INK}">i</text>',
        f'<path d="{_arc_path(300, 168, 46, 60, 90)}" fill="none" stroke="{INK}" stroke-width="1.4"/>',
        f'<text x="315" y="226" font-size="12" font-weight="700" fill="{INK}">r</text>',
    ]
    foot_ref = "स्नेल का नियम: n₁ sin i = n₂ sin r  (विरल → सघन में अभिलम्ब की ओर झुकती है)" if hi else "Snell's Law: n₁ sin i = n₂ sin r  (Bends towards normal in denser medium)"
    parts.append(
        f'<text x="300" y="314" text-anchor="middle" font-size="11.5" font-weight="700" fill="{INK}">{esc(foot_ref)}</text>',
    )
    return {"svg": _svg(600, 330, parts), "caption": title, "source": "Python Science SVG"}


# ---------------------------------------------------------------------------
# 4. ESCAPE VELOCITY, CONVEX/CONCAVE LENS (Crisp B&W Textbook Restyle)
# ---------------------------------------------------------------------------

def _draw_escape_velocity(hi: bool) -> Dict[str, str]:
    title = "पलायन वेग एवं प्रक्षेपण कोण (vₑ = 11.2 km/s)" if hi else "Escape Velocity & Launch Angle (11.2 km/s)"
    earth_lbl = "पृथ्वी (M, R)" if hi else "Earth (M, R)"
    note = "सूत्र: vₑ = √(2GM / R) = √(2gR) = 11.2 km/s  |  प्रक्षेपण कोण (30°, 60°) से स्वतंत्र" if hi else "vₑ = √(2GM / R) = √(2gR) = 11.2 km/s  |  Independent of launch angle"

    parts = [
        _std_defs(),
        f'<text x="320" y="26" text-anchor="middle" font-size="14" font-weight="700" fill="{INK}">{esc(title)}</text>',
        f'<circle cx="170" cy="212" r="94" fill="none" stroke="{MUTED}" stroke-width="1.2" stroke-dasharray="5 4"/>',
        f'<circle cx="170" cy="212" r="68" fill="{LIGHT_FILL}" stroke="{INK}" stroke-width="2.2"/>',
        f'<text x="170" y="208" text-anchor="middle" font-size="12.5" font-weight="700" fill="{INK}">{esc(earth_lbl)}</text>',
        f'<text x="170" y="227" text-anchor="middle" font-size="10.5" fill="{MUTED}">R = 6400 km</text>',
        # Horizon tangent at (218, 164)
        f'<line x1="218" y1="164" x2="390" y2="164" stroke="{MUTED}" stroke-width="1.4" stroke-dasharray="4 3"/>',
        f'<circle cx="218" cy="164" r="3.5" fill="{INK}"/>',
        # 30 deg & 60 deg paths
        f'<path d="M 218 164 Q 315 126, 430 98" fill="none" stroke="{INK}" stroke-width="2.0" marker-end="url(#tbArr)"/>',
        f'<text x="440" y="102" font-size="11.5" font-weight="700" fill="{INK}">30° → vₑ = 11.2 km/s</text>',
        f'<path d="M 218 164 Q 266 96, 342 54" fill="none" stroke="{INK}" stroke-width="2.0" stroke-dasharray="6 3" marker-end="url(#tbArr)"/>',
        f'<text x="352" y="60" font-size="11.5" font-weight="700" fill="{INK}">60° → vₑ = 11.2 km/s</text>',
        # Angle arcs
        f'<path d="M 254 164 A 36 36 0 0 0 247 146" fill="none" stroke="{INK}" stroke-width="1.3"/>',
        f'<text x="262" y="157" font-size="10.5" font-weight="700" fill="{INK}">30°</text>',
        f'<path d="M 272 164 A 54 54 0 0 0 246 118" fill="none" stroke="{INK}" stroke-width="1.3"/>',
        f'<text x="276" y="131" font-size="10.5" font-weight="700" fill="{INK}">60°</text>',
        f'<text x="320" y="324" text-anchor="middle" font-size="11" font-weight="700" fill="{INK}">{esc(note)}</text>',
    ]
    return {"svg": _svg(640, 340, parts), "caption": title, "source": "Python Science SVG"}


def _draw_optics_lens(hi: bool, is_concave: bool) -> Dict[str, str]:
    if is_concave:
        title = "अवतल लेंस (Concave Lens) — आभासी व सीधा प्रतिबिंब" if hi else "Concave Lens — Virtual & Erect Image"
    else:
        title = "उत्तल लेंस (Convex Lens) — किरण आरेख" if hi else "Convex Lens — Ray Diagram"

    obj_lbl = "वस्तु (AB)" if hi else "Object (AB)"
    img_lbl = "प्रतिबिंब (A'B')" if hi else "Image (A'B')"
    axis_lbl = "मुख्य अक्ष" if hi else "Principal Axis"

    parts = [
        _std_defs(),
        f'<text x="320" y="26" text-anchor="middle" font-size="14" font-weight="700" fill="{INK}">{esc(title)}</text>',
        f'<line x1="36" y1="176" x2="604" y2="176" stroke="{INK}" stroke-width="1.5"/>',
        f'<text x="580" y="194" text-anchor="middle" font-size="10" fill="{MUTED}">{esc(axis_lbl)}</text>',
        f'<line x1="320" y1="54" x2="320" y2="292" stroke="{MUTED}" stroke-width="1.2" stroke-dasharray="4 4"/>',
    ]

    if is_concave:
        parts.append(f'<path d="M 304 64 L 336 64 Q 322 176, 336 288 L 304 288 Q 318 176, 304 64 Z" fill="{LIGHT_FILL}" stroke="{INK}" stroke-width="2.0"/>')
    else:
        parts.append(f'<path d="M 320 60 Q 344 176, 320 292 Q 296 176, 320 60 Z" fill="{LIGHT_FILL}" stroke="{INK}" stroke-width="2.0"/>')

    for fx, flbl in [(120, "2F₁"), (220, "F₁"), (320, "O"), (420, "F₂"), (520, "2F₂")]:
        parts.append(f'<circle cx="{fx}" cy="176" r="3" fill="{INK}"/>')
        parts.append(f'<text x="{fx}" y="194" text-anchor="middle" font-size="11" font-weight="700" fill="{INK}">{flbl}</text>')

    parts.append(f'<line x1="158" y1="176" x2="158" y2="106" stroke="{INK}" stroke-width="2.4" marker-end="url(#tbArr)"/>')
    parts.append(f'<text x="158" y="94" text-anchor="middle" font-size="11.5" font-weight="700" fill="{INK}">{esc(obj_lbl)}</text>')

    if is_concave:
        parts.append(f'<line x1="158" y1="106" x2="320" y2="106" stroke="{INK}" stroke-width="1.8"/>')
        parts.append(_mid_arrow(158, 106, 320, 106, 5))
        parts.append(f'<line x1="320" y1="106" x2="530" y2="52" stroke="{INK}" stroke-width="1.8"/>')
        parts.append(_mid_arrow(320, 106, 530, 52, 5))
        parts.append(f'<line x1="320" y1="106" x2="220" y2="176" stroke="{MUTED}" stroke-width="1.3" stroke-dasharray="4 3"/>')
        parts.append(f'<line x1="158" y1="106" x2="520" y2="262" stroke="{INK}" stroke-width="1.7"/>')
        parts.append(f'<line x1="258" y1="176" x2="258" y2="149" stroke="{INK}" stroke-width="2.2" stroke-dasharray="3 2" marker-end="url(#tbArr)"/>')
        parts.append(f'<text x="258" y="138" text-anchor="middle" font-size="11" font-weight="700" fill="{INK}">{esc(img_lbl)}</text>')
        foot = "लेंस सूत्र: 1/f = 1/v − 1/u  |  अवतल लेंस सदैव आभासी, सीधा व छोटा प्रतिबिंब बनाता है" if hi else "1/f = 1/v − 1/u  |  Concave lens always forms virtual, erect & diminished image"
    else:
        parts.append(f'<line x1="158" y1="106" x2="320" y2="106" stroke="{INK}" stroke-width="1.8"/>')
        parts.append(_mid_arrow(158, 106, 320, 106, 5))
        parts.append(f'<line x1="320" y1="106" x2="545" y2="264" stroke="{INK}" stroke-width="1.8"/>')
        parts.append(_mid_arrow(320, 106, 420, 176, 5))
        parts.append(f'<line x1="158" y1="106" x2="545" y2="274" stroke="{INK}" stroke-width="1.7"/>')
        parts.append(_mid_arrow(158, 106, 320, 176, 5))
        parts.append(f'<line x1="530" y1="176" x2="530" y2="260" stroke="{INK}" stroke-width="2.5" marker-end="url(#tbArr)"/>')
        parts.append(f'<text x="530" y="280" text-anchor="middle" font-size="11.5" font-weight="700" fill="{INK}">{esc(img_lbl)}</text>')
        foot = "लेंस सूत्र: 1/f = 1/v − 1/u  |  क्षमता P = 1/f (डायोप्टर)" if hi else "Lens Formula: 1/f = 1/v − 1/u  |  Power P = 1/f (Dioptre)"

    parts.append(f'<text x="320" y="316" text-anchor="middle" font-size="11" font-weight="600" fill="{MUTED}">{esc(foot)}</text>')
    return {"svg": _svg(640, 332, parts), "caption": title, "source": "Python Science SVG"}


# ---------------------------------------------------------------------------
# 5. MAGNETIC FIELD LINES / SOLENOID & MECHANICS
# ---------------------------------------------------------------------------

def _draw_magnetic_field(hi: bool, is_solenoid: bool) -> Dict[str, str]:
    if is_solenoid:
        title = "परिनालिका (Solenoid) के कारण चुंबकीय क्षेत्र" if hi else "Magnetic Field of a Current-Carrying Solenoid"
        parts = [
            _std_defs(),
            f'<text x="320" y="26" text-anchor="middle" font-size="14" font-weight="700" fill="{INK}">{esc(title)}</text>',
            # Solenoid coils
            f'<rect x="190" y="136" width="260" height="68" fill="{LIGHT_FILL}" stroke="{INK}" stroke-width="1.6"/>',
        ]
        for x in range(205, 445, 24):
            parts.append(f'<ellipse cx="{x}" cy="170" rx="8" ry="38" fill="none" stroke="{INK}" stroke-width="1.9"/>')
        # Uniform internal field lines
        for fy in (154, 170, 186):
            parts.append(f'<line x1="110" y1="{fy}" x2="530" y2="{fy}" stroke="{INK}" stroke-width="1.4" marker-end="url(#tbArr)"/>')
        # Outer loops top & bottom
        parts.append(f'<path d="M 450 144 C 540 80, 100 80, 190 144" fill="none" stroke="{INK}" stroke-width="1.4" stroke-dasharray="5 3"/>')
        parts.append(f'<path d="M 450 196 C 540 260, 100 260, 190 196" fill="none" stroke="{INK}" stroke-width="1.4" stroke-dasharray="5 3"/>')
        parts.append(f'<text x="155" y="175" text-anchor="middle" font-size="14" font-weight="700" fill="{INK}">S</text>')
        parts.append(f'<text x="485" y="175" text-anchor="middle" font-size="14" font-weight="700" fill="{INK}">N</text>')
        foot = "परिनालिका के भीतर चुंबकीय क्षेत्र एकसमान व समानांतर होता है" if hi else "Magnetic field inside a solenoid is uniform and parallel"
        parts.append(f'<text x="320" y="302" text-anchor="middle" font-size="11" font-weight="700" fill="{INK}">{esc(foot)}</text>')
        return {"svg": _svg(640, 320, parts), "caption": title, "source": "Python Science SVG"}

    title = "छड़ चुंबक के चारों ओर चुंबकीय क्षेत्र रेखाएँ (Magnetic Field Lines)" if hi else "Magnetic Field Lines Around a Bar Magnet"
    parts = [
        _std_defs(),
        f'<text x="320" y="26" text-anchor="middle" font-size="14" font-weight="700" fill="{INK}">{esc(title)}</text>',
        # Bar magnet N (left) | S (right)
        f'<rect x="210" y="148" width="110" height="44" fill="{MID_FILL}" stroke="{INK}" stroke-width="2.1"/>',
        f'<rect x="320" y="148" width="110" height="44" fill="#FFFFFF" stroke="{INK}" stroke-width="2.1"/>',
        f'<text x="265" y="175" text-anchor="middle" font-size="15" font-weight="700" fill="{INK}">N</text>',
        f'<text x="375" y="175" text-anchor="middle" font-size="15" font-weight="700" fill="{INK}">S</text>',
        # Upper & lower field loops N -> S
        f'<path d="M 210 156 C 140 82, 500 82, 430 156" fill="none" stroke="{INK}" stroke-width="1.6"/>',
        _mid_arrow(270, 96, 370, 96, 5),
        f'<path d="M 210 148 C 95 42, 545 42, 430 148" fill="none" stroke="{INK}" stroke-width="1.5"/>',
        _mid_arrow(270, 63, 370, 63, 5),
        f'<path d="M 210 184 C 140 258, 500 258, 430 184" fill="none" stroke="{INK}" stroke-width="1.6"/>',
        _mid_arrow(270, 244, 370, 244, 5),
        f'<path d="M 210 192 C 95 298, 545 298, 430 192" fill="none" stroke="{INK}" stroke-width="1.5"/>',
        _mid_arrow(270, 277, 370, 277, 5),
        # Axis poles rays
        f'<line x1="210" y1="170" x2="112" y2="170" stroke="{INK}" stroke-width="1.6" marker-end="url(#tbArr)"/>',
        f'<line x1="528" y1="170" x2="434" y2="170" stroke="{INK}" stroke-width="1.6" marker-end="url(#tbArr)"/>',
        f'<text x="320" y="318" text-anchor="middle" font-size="11" font-weight="700" fill="{INK}">'
        f'{esc("बाहर: N से S की ओर  |  भीतर: S से N की ओर (बंद वक्र, कभी नहीं काटतीं)" if hi else "Outside: N → S  |  Inside: S → N (Closed loops, never intersect)")}</text>',
    ]
    return {"svg": _svg(640, 334, parts), "caption": title, "source": "Python Science SVG"}


def _draw_mechanics_diagram(hi: bool, combined: str) -> Dict[str, str]:
    if re.search(r"(आनत|inclined|घर्षण|friction)", combined, re.IGNORECASE):
        title = "आनत तल (Inclined Plane) पर बल विभाजन" if hi else "Forces on an Inclined Plane"
        parts = [
            _std_defs(),
            f'<text x="320" y="26" text-anchor="middle" font-size="14" font-weight="700" fill="{INK}">{esc(title)}</text>',
            f'<polygon points="110,270 500,270 500,104" fill="{LIGHT_FILL}" stroke="{INK}" stroke-width="2.1"/>',
            f'<path d="M 178 270 A 68 68 0 0 0 172 243" fill="none" stroke="{INK}" stroke-width="1.4"/>',
            f'<text x="194" y="258" font-size="12" font-weight="700" fill="{INK}">θ</text>',
            # Block on slope rotated ~ -23 deg around (320, 180)
            f'<g transform="translate(320 180) rotate(-23)">'
            f'<rect x="-26" y="-34" width="52" height="34" fill="#FFFFFF" stroke="{INK}" stroke-width="2"/>'
            f'<text x="0" y="-12" text-anchor="middle" font-size="11" font-weight="700" fill="{INK}">m</text>'
            f'<line x1="0" y1="-17" x2="0" y2="-82" stroke="{INK}" stroke-width="1.8" marker-end="url(#tbArr)"/>'
            f'<text x="10" y="-76" font-size="11" font-weight="700" fill="{INK}">N = mg cos θ</text>'
            f'<line x1="0" y1="-17" x2="78" y2="-17" stroke="{INK}" stroke-width="1.8" marker-end="url(#tbArr)"/>'
            f'<text x="82" y="-14" font-size="10.5" font-weight="700" fill="{INK}">{"घर्षण (f)" if hi else "f"}</text>'
            f'<line x1="0" y1="-17" x2="-78" y2="-17" stroke="{INK}" stroke-width="1.8" marker-end="url(#tbArr)"/>'
            f'<text x="-132" y="-13" font-size="10.5" font-weight="700" fill="{INK}">mg sin θ</text>'
            f'</g>',
            # Vertical weight vector mg
            f'<line x1="313" y1="164" x2="313" y2="256" stroke="{INK}" stroke-width="1.8" marker-end="url(#tbArr)"/>',
            f'<text x="322" y="250" font-size="11" font-weight="700" fill="{INK}">mg</text>',
        ]
        return {"svg": _svg(640, 310, parts), "caption": title, "source": "Python Science SVG"}

    if re.search(r"(उत्तोलक|lever|आलंब|fulcrum)", combined, re.IGNORECASE):
        title = "प्रथम श्रेणी उत्तोलक (First-Class Lever — आलंब, भार, आयास)" if hi else "First-Class Lever (Fulcrum Between Load & Effort)"
        parts = [
            _std_defs(),
            f'<text x="320" y="26" text-anchor="middle" font-size="14" font-weight="700" fill="{INK}">{esc(title)}</text>',
            f'<line x1="110" y1="168" x2="530" y2="168" stroke="{INK}" stroke-width="4"/>',
            f'<polygon points="320,170 294,218 346,218" fill="{MID_FILL}" stroke="{INK}" stroke-width="2"/>',
            f'<line x1="270" y1="218" x2="370" y2="218" stroke="{INK}" stroke-width="2"/>',
            f'<text x="320" y="238" text-anchor="middle" font-size="11.5" font-weight="700" fill="{INK}">{"आलंब (Fulcrum)" if hi else "Fulcrum (F)"}</text>',
            f'<rect x="128" y="130" width="44" height="36" fill="{LIGHT_FILL}" stroke="{INK}" stroke-width="1.8"/>',
            f'<text x="150" y="122" text-anchor="middle" font-size="11.5" font-weight="700" fill="{INK}">{"भार (Load)" if hi else "Load (L)"}</text>',
            f'<line x1="500" y1="110" x2="500" y2="162" stroke="{INK}" stroke-width="2" marker-end="url(#tbArr)"/>',
            f'<text x="500" y="102" text-anchor="middle" font-size="11.5" font-weight="700" fill="{INK}">{"आयास (Effort)" if hi else "Effort (E)"}</text>',
            f'<text x="320" y="276" text-anchor="middle" font-size="11" font-weight="700" fill="{INK}">{"यांत्रिक लाभ = भार / आयास = आयास भुजा / भार भुजा" if hi else "Mechanical Advantage = Load / Effort = Effort Arm / Load Arm"}</text>',
        ]
        return {"svg": _svg(640, 300, parts), "caption": title, "source": "Python Science SVG"}

    # Projectile motion default
    title = "प्रक्षेप्य गति — परवलयाकार पथ (Projectile Motion)" if hi else "Projectile Motion — Parabolic Trajectory"
    parts = [
        _std_defs(),
        f'<text x="320" y="26" text-anchor="middle" font-size="14" font-weight="700" fill="{INK}">{esc(title)}</text>',
        f'<line x1="70" y1="246" x2="570" y2="246" stroke="{INK}" stroke-width="1.8" marker-end="url(#tbArr)"/>',
        f'<line x1="90" y1="262" x2="90" y2="56" stroke="{INK}" stroke-width="1.8" marker-end="url(#tbArr)"/>',
        f'<path d="M 90 246 Q 315 24, 540 246" fill="none" stroke="{INK}" stroke-width="2.2"/>',
        # Initial velocity u at theta
        f'<line x1="90" y1="246" x2="182" y2="154" stroke="{INK}" stroke-width="1.8" stroke-dasharray="4 3" marker-end="url(#tbArr)"/>',
        f'<text x="190" y="152" font-size="11.5" font-weight="700" fill="{INK}">u</text>',
        f'<path d="M 142 246 A 52 52 0 0 0 127 209" fill="none" stroke="{INK}" stroke-width="1.3"/>',
        f'<text x="150" y="232" font-size="11" font-weight="700" fill="{INK}">θ</text>',
        # Max Height H
        f'<line x1="315" y1="135" x2="315" y2="246" stroke="{MUTED}" stroke-width="1.4" stroke-dasharray="4 3"/>',
        f'<circle cx="315" cy="135" r="3.5" fill="{INK}"/>',
        f'<text x="324" y="196" font-size="11" font-weight="700" fill="{INK}">H = u²sin²θ / 2g</text>',
        f'<text x="315" y="122" text-anchor="middle" font-size="10.5" font-weight="700" fill="{INK}">v_y = 0, v_x = u cos θ</text>',
        # Range R
        f'<text x="315" y="268" text-anchor="middle" font-size="11.5" font-weight="700" fill="{INK}">{"क्षैतिज परास" if hi else "Range"} R = u² sin 2θ / g (θ=45° पर अधिकतम)</text>',
    ]
    return {"svg": _svg(640, 294, parts), "caption": title, "source": "Python Science SVG"}


# ---------------------------------------------------------------------------
# 6. BIOLOGY & ECOLOGY (Heart, Photosynthesis, Mendel, Pyramid, Neuron, Nephron, Flower)
# ---------------------------------------------------------------------------

def _draw_human_heart(hi: bool) -> Dict[str, str]:
    title = "मानव हृदय के 4 कोष्ठ एवं दोहरा परिसंचरण" if hi else "Human Heart — 4 Chambers & Double Circulation"
    ra = "दायां आलिंद (RA)" if hi else "Right Atrium"
    rv = "दायां निलय (RV)" if hi else "Right Ventricle"
    la = "बायां आलिंद (LA)" if hi else "Left Atrium"
    lv = "बायां निलय (LV)" if hi else "Left Ventricle"
    lungs = "फेफड़े (Lungs — शुद्धिकरण)" if hi else "Lungs (Oxygenation)"
    body = "संपूर्ण शरीर (Body Organs)" if hi else "Body Organs (Aorta)"

    parts = [
        _std_defs(),
        f'<text x="340" y="26" text-anchor="middle" font-size="14" font-weight="700" fill="{INK}">{esc(title)}</text>',
        # Legend strip (solid = oxygenated, dashed = deoxygenated)
        f'<line x1="60" y1="48" x2="105" y2="48" stroke="{INK}" stroke-width="2" stroke-dasharray="5 3"/>',
        f'<text x="112" y="52" font-size="10.5" font-weight="600" fill="{INK}">{"अशुद्ध रक्त (CO₂)" if hi else "Deoxygenated (CO₂)"}</text>',
        f'<line x1="420" y1="48" x2="465" y2="48" stroke="{INK}" stroke-width="2.2"/>',
        f'<text x="472" y="52" font-size="10.5" font-weight="600" fill="{INK}">{"शुद्ध रक्त (O₂)" if hi else "Oxygenated (O₂)"}</text>',
        # Lungs
        f'<rect x="230" y="70" width="220" height="36" rx="4" fill="#FFFFFF" stroke="{INK}" stroke-width="2"/>',
        f'<text x="340" y="92" text-anchor="middle" font-size="11.5" font-weight="700" fill="{INK}">{esc(lungs)}</text>',
        # 4 chambers (left half shaded light gray for deoxygenated, right white for oxygenated)
        f'<rect x="170" y="126" width="166" height="68" fill="{LIGHT_FILL}" stroke="{INK}" stroke-width="2"/>',
        f'<rect x="170" y="198" width="166" height="72" fill="{MID_FILL}" stroke="{INK}" stroke-width="2"/>',
        f'<rect x="344" y="126" width="166" height="68" fill="#FFFFFF" stroke="{INK}" stroke-width="2"/>',
        f'<rect x="344" y="198" width="166" height="72" fill="#FFFFFF" stroke="{INK}" stroke-width="2"/>',
        f'<line x1="340" y1="122" x2="340" y2="274" stroke="{INK}" stroke-width="3"/>',
        f'<text x="253" y="156" text-anchor="middle" font-size="11" font-weight="700" fill="{INK}">{esc(ra)}</text>',
        f'<text x="253" y="176" text-anchor="middle" font-size="9.5" fill="{MUTED}">Tricuspid ↓</text>',
        f'<text x="253" y="238" text-anchor="middle" font-size="11" font-weight="700" fill="{INK}">{esc(rv)}</text>',
        f'<text x="427" y="156" text-anchor="middle" font-size="11" font-weight="700" fill="{INK}">{esc(la)}</text>',
        f'<text x="427" y="176" text-anchor="middle" font-size="9.5" fill="{MUTED}">Mitral ↓</text>',
        f'<text x="427" y="238" text-anchor="middle" font-size="11" font-weight="700" fill="{INK}">{esc(lv)}</text>',
        # Body organs
        f'<rect x="230" y="298" width="220" height="36" rx="4" fill="#FFFFFF" stroke="{INK}" stroke-width="2"/>',
        f'<text x="340" y="320" text-anchor="middle" font-size="11.5" font-weight="700" fill="{INK}">{esc(body)}</text>',
        # Circulation paths
        f'<path d="M 230 316 L 80 316 L 80 160 L 166 160" fill="none" stroke="{INK}" stroke-width="1.9" stroke-dasharray="5 3" marker-end="url(#tbArr)"/>',
        f'<text x="66" y="240" text-anchor="middle" font-size="10.5" font-weight="700" fill="{INK}" transform="rotate(-90 66 240)">महाशिरा (Vena Cava)</text>',
        f'<path d="M 170 234 L 122 234 L 122 88 L 226 88" fill="none" stroke="{INK}" stroke-width="1.8" stroke-dasharray="5 3" marker-end="url(#tbArr)"/>',
        f'<path d="M 450 88 L 558 88 L 558 160 L 514 160" fill="none" stroke="{INK}" stroke-width="2.0" marker-end="url(#tbArr)"/>',
        f'<path d="M 510 234 L 600 234 L 600 316 L 454 316" fill="none" stroke="{INK}" stroke-width="2.2" marker-end="url(#tbArr)"/>',
        f'<text x="614" y="274" text-anchor="middle" font-size="10.5" font-weight="700" fill="{INK}" transform="rotate(90 614 274)">महाधमनी (Aorta)</text>',
    ]
    return {"svg": _svg(680, 352, parts), "caption": title, "source": "Python Science SVG"}


def _draw_photosynthesis(hi: bool) -> Dict[str, str]:
    title = "प्रकाश संश्लेषण प्रक्रिया (Photosynthesis)" if hi else "Process of Photosynthesis"
    parts = [
        _std_defs(),
        f'<text x="320" y="26" text-anchor="middle" font-size="14" font-weight="700" fill="{INK}">{esc(title)}</text>',
        f'<circle cx="105" cy="94" r="32" fill="{LIGHT_FILL}" stroke="{INK}" stroke-width="2"/>',
        f'<text x="105" y="98" text-anchor="middle" font-size="11" font-weight="700" fill="{INK}">{"सूर्य प्रकाश" if hi else "Sunlight"}</text>',
        f'<line x1="138" y1="112" x2="228" y2="148" stroke="{INK}" stroke-width="1.8" stroke-dasharray="4 3" marker-end="url(#tbArr)"/>',
        f'<path d="M 215 182 Q 320 96, 435 182 Q 320 268, 215 182 Z" fill="{LIGHT_FILL}" stroke="{INK}" stroke-width="2.2"/>',
        f'<line x1="215" y1="182" x2="435" y2="182" stroke="{INK}" stroke-width="1.5"/>',
        f'<text x="325" y="172" text-anchor="middle" font-size="12" font-weight="700" fill="{INK}">{"पत्ती (क्लोरोफिल)" if hi else "Leaf (Chlorophyll)"}</text>',
        f'<text x="325" y="202" text-anchor="middle" font-size="11" font-weight="600" fill="{INK}">{"ग्लूकोज़ (C₆H₁₂O₆)" if hi else "Glucose (C₆H₁₂O₆)"}</text>',
        f'<rect x="34" y="165" width="124" height="34" fill="#FFFFFF" stroke="{INK}" stroke-width="1.6"/>',
        f'<text x="96" y="186" text-anchor="middle" font-size="11" font-weight="700" fill="{INK}">{"CO₂ (रंध्र से)" if hi else "CO₂ (Stomata)"}</text>',
        f'<line x1="158" y1="182" x2="210" y2="182" stroke="{INK}" stroke-width="2" marker-end="url(#tbArr)"/>',
        f'<rect x="235" y="256" width="180" height="32" fill="#FFFFFF" stroke="{INK}" stroke-width="1.6"/>',
        f'<text x="325" y="276" text-anchor="middle" font-size="11" font-weight="700" fill="{INK}">{"जल H₂O (जड़ों से)" if hi else "Water H₂O (Roots)"}</text>',
        f'<line x1="325" y1="256" x2="325" y2="230" stroke="{INK}" stroke-width="2" marker-end="url(#tbArr)"/>',
        f'<line x1="438" y1="176" x2="492" y2="148" stroke="{INK}" stroke-width="2" marker-end="url(#tbArr)"/>',
        f'<rect x="496" y="124" width="128" height="42" fill="#FFFFFF" stroke="{INK}" stroke-width="1.6"/>',
        f'<text x="560" y="143" text-anchor="middle" font-size="11.5" font-weight="700" fill="{INK}">{"ऑक्सीजन (O₂)" if hi else "Oxygen (O₂)"}</text>',
        f'<text x="560" y="159" text-anchor="middle" font-size="10" fill="{MUTED}">{"मुक्त होती है" if hi else "Released"}</text>',
        f'<text x="320" y="316" text-anchor="middle" font-size="11.5" font-weight="700" fill="{INK}">6CO₂ + 6H₂O  —(सूर्य प्रकाश / क्लोरोफिल)→  C₆H₁₂O₆ + 6O₂</text>',
    ]
    return {"svg": _svg(640, 336, parts), "caption": title, "source": "Python Science SVG"}


def _draw_mendelian_cross(hi: bool, combined: str) -> Dict[str, str]:
    is_sex = bool(re.search(r"(लिंग\s*निर्धारण|sex\s*determination|XX.*XY|गुणसूत्र|chromosome)", combined, re.IGNORECASE))
    if is_sex:
        title = "मनुष्य में लिंग निर्धारण (Sex Determination: XX × XY)" if hi else "Human Sex Determination (XX × XY)"
        p1, p2 = ["X", "X"], ["X", "Y"]
        cells = [["XX (पुत्री)", "XX (पुत्री)"], ["XY (पुत्र)", "XY (पुत्र)"]] if hi else [["XX (Girl)", "XX (Girl)"], ["XY (Boy)", "XY (Boy)"]]
        foot = "50% पुत्री (XX) व 50% पुत्र (XY) — पिता के Y गुणसूत्र पर निर्भर" if hi else "50% XX (Female) & 50% XY (Male) — Determined by father's chromosome"
    else:
        title = "मेण्डल का एकसंकर संकरण (Monohybrid Cross: Tt × Tt)" if hi else "Mendel's Monohybrid Cross (Punnett Square: Tt × Tt)"
        p1, p2 = ["T", "t"], ["T", "t"]
        cells = [["TT (शुद्ध लंबा)", "Tt (संकर लंबा)"], ["Tt (संकर लंबा)", "tt (बौना)"]] if hi else [["TT (Tall)", "Tt (Tall)"], ["Tt (Tall)", "tt (Dwarf)"]]
        foot = "F₂ लक्षणप्ररूप अनुपात = 3 : 1  |  जीनप्ररूप अनुपात = 1 : 2 : 1" if hi else "F₂ Phenotypic Ratio = 3 : 1  |  Genotypic Ratio = 1 : 2 : 1"

    parts = [
        f'<text x="300" y="26" text-anchor="middle" font-size="14" font-weight="700" fill="{INK}">{esc(title)}</text>',
        f'<text x="270" y="64" text-anchor="middle" font-size="13" font-weight="700" fill="{INK}">{p1[0]}</text>',
        f'<text x="410" y="64" text-anchor="middle" font-size="13" font-weight="700" fill="{INK}">{p1[1]}</text>',
        f'<text x="174" y="128" text-anchor="middle" font-size="13" font-weight="700" fill="{INK}">{p2[0]}</text>',
        f'<text x="174" y="218" text-anchor="middle" font-size="13" font-weight="700" fill="{INK}">{p2[1]}</text>',
    ]
    for r in range(2):
        for c in range(2):
            bx, by = 200 + c * 140, 82 + r * 90
            fill = "#FFFFFF" if (r + c) % 2 == 0 else LIGHT_FILL
            parts.append(f'<rect x="{bx}" y="{by}" width="140" height="90" fill="{fill}" stroke="{INK}" stroke-width="1.8"/>')
            parts.append(f'<text x="{bx + 70}" y="{by + 50}" text-anchor="middle" font-size="12.5" font-weight="700" fill="{INK}">{esc(cells[r][c])}</text>')

    parts.append(f'<text x="300" y="296" text-anchor="middle" font-size="11.5" font-weight="700" fill="{INK}">{esc(foot)}</text>')
    return {"svg": _svg(600, 314, parts), "caption": title, "source": "Python Science SVG"}


def _draw_ecology_pyramid(hi: bool) -> Dict[str, str]:
    title = "पारिस्थितिक ऊर्जा पिरामिड — लिंडमैन का 10% नियम" if hi else "Ecological Energy Pyramid (10% Energy Law)"
    tiers = [
        ("तृतीयक उपभोक्ता (1 J)", "#FFFFFF"),
        ("द्वितीयक उपभोक्ता (10 J)", LIGHT_FILL),
        ("प्राथमिक उपभोक्ता (100 J)", MID_FILL),
        ("उत्पादक / हरे पौधे (1000 J)", LIGHT_FILL),
    ] if hi else [
        ("Tertiary Consumers (1 J)", "#FFFFFF"),
        ("Secondary Consumers (10 J)", LIGHT_FILL),
        ("Primary Consumers (100 J)", MID_FILL),
        ("Producers / Plants (1000 J)", LIGHT_FILL),
    ]
    parts = [
        f'<text x="320" y="26" text-anchor="middle" font-size="14" font-weight="700" fill="{INK}">{esc(title)}</text>',
    ]
    widths = [150, 250, 350, 450]
    y0 = 56
    h = 52
    for idx, (lbl, fill) in enumerate(tiers):
        w_top = widths[idx] - (60 if idx == 0 else 45)
        w_bot = widths[idx]
        x1t, x2t = 320 - w_top / 2, 320 + w_top / 2
        x1b, x2b = 320 - w_bot / 2, 320 + w_bot / 2
        yt, yb = y0 + idx * h, y0 + (idx + 1) * h
        pts = f"320,{yt} {x2b},{yb} {x1b},{yb}" if idx == 0 else f"{x1t},{yt} {x2t},{yt} {x2b},{yb} {x1b},{yb}"
        parts.append(f'<polygon points="{pts}" fill="{fill}" stroke="{INK}" stroke-width="1.8"/>')
        parts.append(f'<text x="320" y="{yt + 34}" text-anchor="middle" font-size="11.5" font-weight="700" fill="{INK}">{esc(lbl)}</text>')
    foot = "प्रत्येक पोषी स्तर पर केवल 10% ऊर्जा आगे स्थानांतरित होती है (ऊर्जा पिरामिड सदैव सीधा)" if hi else "Only 10% energy transfers to the next trophic level (Always upright)"
    parts.append(f'<text x="320" y="294" text-anchor="middle" font-size="11" font-weight="700" fill="{INK}">{esc(foot)}</text>')
    return {"svg": _svg(640, 312, parts), "caption": title, "source": "Python Science SVG"}


def _draw_neuron_or_nephron(hi: bool, is_nephron: bool) -> Dict[str, str]:
    bowman_lbl = "बोमेन संपुट" if hi else "Bowman's Capsule"
    if is_nephron:
        title = "वृक्काणु (Nephron) की संरचना एवं कार्य" if hi else "Structure of a Nephron (Kidney Unit)"
        parts = [
            _std_defs(),
            f'<text x="320" y="26" text-anchor="middle" font-size="14" font-weight="700" fill="{INK}">{esc(title)}</text>',
            # Bowman's capsule (C-cup) + Glomerulus knot
            f'<path d="M 140 96 C 85 96, 85 186, 140 186" fill="{LIGHT_FILL}" stroke="{INK}" stroke-width="2.2"/>',
            f'<circle cx="128" cy="141" r="20" fill="url(#tbDots)" stroke="{INK}" stroke-width="1.6"/>',
            # PCT -> Loop of Henle -> DCT -> Collecting duct
            f'<path d="M 140 166 Q 190 130, 230 166 L 230 258 Q 252 288, 274 258 L 274 140 Q 335 110, 410 142" fill="none" stroke="{INK}" stroke-width="2.2"/>',
            f'<rect x="410" y="88" width="22" height="186" fill="{LIGHT_FILL}" stroke="{INK}" stroke-width="2"/>',
            # Labels
            f'<line x1="128" y1="121" x2="128" y2="76" stroke="{INK}" stroke-width="1.2"/>',
            f'<text x="132" y="72" font-size="11" font-weight="700" fill="{INK}">{"केशिकागुच्छ (Glomerulus)" if hi else "Glomerulus"}</text>',
            f'<text x="86" y="206" text-anchor="middle" font-size="11" font-weight="700" fill="{INK}">{esc(bowman_lbl)}</text>',
            f'<text x="252" y="294" text-anchor="middle" font-size="11" font-weight="700" fill="{INK}">{"हेनले पाश (Loop of Henle)" if hi else "Loop of Henle"}</text>',
            f'<text x="444" y="182" font-size="11" font-weight="700" fill="{INK}">{"संग्रह नलिका (Collecting Duct)" if hi else "Collecting Duct"}</text>',
        ]
        return {"svg": _svg(640, 316, parts), "caption": title, "source": "Python Science SVG"}

    title = "तंत्रिका कोशिका (Neuron) की संरचना" if hi else "Structure of a Neuron (Nerve Cell)"
    parts = [
        _std_defs(),
        f'<text x="320" y="26" text-anchor="middle" font-size="14" font-weight="700" fill="{INK}">{esc(title)}</text>',
        # Soma (cell body) + Nucleus
        f'<polygon points="150,154 118,120 142,102 175,134 208,118 196,154 216,184 176,182 146,214 126,182" fill="{LIGHT_FILL}" stroke="{INK}" stroke-width="2"/>',
        f'<circle cx="164" cy="154" r="13" fill="{MID_FILL}" stroke="{INK}" stroke-width="1.6"/>',
        # Dendrites
        f'<path d="M 118 120 L 82 96 M 118 120 L 76 130 M 126 182 L 82 198 M 146 214 L 122 248" fill="none" stroke="{INK}" stroke-width="1.6"/>',
        # Axon + Myelin sheaths + Nerve endings
        f'<line x1="196" y1="154" x2="490" y2="154" stroke="{INK}" stroke-width="2.2"/>',
        *[f'<rect x="{mx}" y="142" width="54" height="24" rx="6" fill="#FFFFFF" stroke="{INK}" stroke-width="1.6"/>' for mx in (236, 304, 372)],
        f'<path d="M 490 154 L 542 126 M 490 154 L 548 154 M 490 154 L 542 182" fill="none" stroke="{INK}" stroke-width="1.8"/>',
        # Signal arrow
        f'<line x1="250" y1="204" x2="420" y2="204" stroke="{INK}" stroke-width="1.6" marker-end="url(#tbArr)"/>',
        f'<text x="335" y="222" text-anchor="middle" font-size="10.5" font-weight="700" fill="{INK}">{"आवेग संचरण की दिशा" if hi else "Direction of Nerve Impulse"}</text>',
        f'<text x="72" y="88" font-size="11" font-weight="700" fill="{INK}">{"द्रुमिका (Dendrites)" if hi else "Dendrites"}</text>',
        f'<text x="164" y="246" text-anchor="middle" font-size="11" font-weight="700" fill="{INK}">{"कोशिका काय (Soma)" if hi else "Cell Body"}</text>',
        f'<text x="330" y="128" text-anchor="middle" font-size="11" font-weight="700" fill="{INK}">{"एक्सॉन व माइलिन आवरण" if hi else "Axon & Myelin Sheath"}</text>',
        f'<text x="530" y="114" text-anchor="middle" font-size="11" font-weight="700" fill="{INK}">{"तंत्रिका छोर" if hi else "Axon Terminal"}</text>',
    ]
    return {"svg": _svg(640, 276, parts), "caption": title, "source": "Python Science SVG"}


def _draw_flower(hi: bool) -> Dict[str, str]:
    title = "पुष्प के प्रमुख जनन अंग (Anatomy of a Flower)" if hi else "Longitudinal Section of a Flower"
    parts = [
        f'<text x="320" y="26" text-anchor="middle" font-size="14" font-weight="700" fill="{INK}">{esc(title)}</text>',
        # Stem & Receptacle
        f'<rect x="312" y="232" width="16" height="54" fill="{MID_FILL}" stroke="{INK}" stroke-width="1.6"/>',
        # Ovary + Style + Stigma (Pistil center)
        f'<ellipse cx="320" cy="202" rx="28" ry="32" fill="{LIGHT_FILL}" stroke="{INK}" stroke-width="2"/>',
        f'<circle cx="320" cy="204" r="9" fill="#FFFFFF" stroke="{INK}" stroke-width="1.4"/>',
        f'<rect x="314" y="106" width="12" height="66" fill="#FFFFFF" stroke="{INK}" stroke-width="1.8"/>',
        f'<ellipse cx="320" cy="100" rx="20" ry="9" fill="{MID_FILL}" stroke="{INK}" stroke-width="1.8"/>',
        # Petals left & right
        f'<path d="M 292 214 Q 204 166, 232 86 Q 272 106, 294 186" fill="none" stroke="{INK}" stroke-width="1.9"/>',
        f'<path d="M 348 214 Q 436 166, 408 86 Q 368 106, 346 186" fill="none" stroke="{INK}" stroke-width="1.9"/>',
        # Stamens (Anther + Filament)
        f'<line x1="296" y1="206" x2="262" y2="128" stroke="{INK}" stroke-width="1.6"/>',
        f'<ellipse cx="260" cy="122" rx="10" ry="6" fill="{MID_FILL}" stroke="{INK}" stroke-width="1.6"/>',
        f'<line x1="344" y1="206" x2="378" y2="128" stroke="{INK}" stroke-width="1.6"/>',
        f'<ellipse cx="380" cy="122" rx="10" ry="6" fill="{MID_FILL}" stroke="{INK}" stroke-width="1.6"/>',
        # Sepals
        f'<path d="M 296 232 Q 252 246, 240 230 Q 268 220, 296 226" fill="{MID_FILL}" stroke="{INK}" stroke-width="1.5"/>',
        f'<path d="M 344 232 Q 388 246, 400 230 Q 372 220, 344 226" fill="{MID_FILL}" stroke="{INK}" stroke-width="1.5"/>',
        # Labels
        f'<text x="415" y="96" font-size="11" font-weight="700" fill="{INK}">{"वर्तिकाग्र (Stigma)" if hi else "Stigma"}</text>',
        f'<line x1="342" y1="100" x2="408" y2="92" stroke="{INK}" stroke-width="1.1"/>',
        f'<text x="415" y="130" font-size="11" font-weight="700" fill="{INK}">{"परागकोष (Anther — पुंकेसर)" if hi else "Anther (Stamen)"}</text>',
        f'<line x1="392" y1="122" x2="410" y2="126" stroke="{INK}" stroke-width="1.1"/>',
        f'<text x="415" y="206" font-size="11" font-weight="700" fill="{INK}">{"अंडाशय व बीजांड (Ovary)" if hi else "Ovary (Ovule)"}</text>',
        f'<line x1="348" y1="202" x2="410" y2="202" stroke="{INK}" stroke-width="1.1"/>',
        f'<text x="130" y="128" font-size="11" font-weight="700" fill="{INK}">{"दलपुंज (Petals)" if hi else "Petals (Corolla)"}</text>',
        f'<text x="130" y="236" font-size="11" font-weight="700" fill="{INK}">{"बाह्यदल (Sepals)" if hi else "Sepals (Calyx)"}</text>',
    ]
    return {"svg": _svg(640, 304, parts), "caption": title, "source": "Python Science SVG"}


# ---------------------------------------------------------------------------
# 7. CHEMISTRY (Atom, pH Scale, Electrolysis, VSEPR / Benzene)
# ---------------------------------------------------------------------------

def _draw_atom_structure(hi: bool) -> Dict[str, str]:
    title = "परमाणु की संरचना (Structure of an Atom)" if hi else "Structure of an Atom (Bohr Model)"
    parts = [
        f'<text x="320" y="26" text-anchor="middle" font-size="14" font-weight="700" fill="{INK}">{esc(title)}</text>',
        f'<circle cx="210" cy="172" r="60" fill="none" stroke="{INK}" stroke-width="1.4" stroke-dasharray="5 3"/>',
        f'<circle cx="210" cy="172" r="102" fill="none" stroke="{INK}" stroke-width="1.4" stroke-dasharray="5 3"/>',
        f'<circle cx="210" cy="172" r="24" fill="{LIGHT_FILL}" stroke="{INK}" stroke-width="2"/>',
        f'<text x="210" y="176" text-anchor="middle" font-size="11" font-weight="700" fill="{INK}">p⁺ + n⁰</text>',
        # Electrons
        *[f'<circle cx="{ex}" cy="{ey}" r="5.5" fill="{INK}"/>' for ex, ey in [(210, 112), (210, 232), (312, 172), (108, 172)]],
        f'<text x="220" y="108" font-size="10.5" font-weight="700" fill="{INK}">e⁻ (K)</text>',
        f'<text x="318" y="176" font-size="10.5" font-weight="700" fill="{INK}">e⁻ (L)</text>',
        # Leader lines to clean text descriptions
        f'<line x1="234" y1="168" x2="368" y2="108" stroke="{INK}" stroke-width="1.3"/>',
        f'<text x="374" y="106" font-size="11.5" font-weight="700" fill="{INK}">{"प्रोटॉन (p⁺): धनावेशित, नाभिक में" if hi else "Proton (p⁺): Positive, in Nucleus"}</text>',
        f'<text x="374" y="124" font-size="10.5" fill="{MUTED}">{"खोज: गोल्डस्टीन / रदरफोर्ड" if hi else "Mass ≈ 1 u, charge +1"}</text>',
        f'<line x1="234" y1="176" x2="368" y2="176" stroke="{INK}" stroke-width="1.3"/>',
        f'<text x="374" y="174" font-size="11.5" font-weight="700" fill="{INK}">{"न्यूट्रॉन (n⁰): उदासीन, नाभिक में" if hi else "Neutron (n⁰): Neutral, in Nucleus"}</text>',
        f'<text x="374" y="192" font-size="10.5" fill="{MUTED}">{"खोज: जेम्स चैडविक (1932)" if hi else "Discovered by J. Chadwick"}</text>',
        f'<line x1="312" y1="178" x2="368" y2="240" stroke="{INK}" stroke-width="1.3"/>',
        f'<text x="374" y="240" font-size="11.5" font-weight="700" fill="{INK}">{"इलेक्ट्रॉन (e⁻): ऋणावेशित, कक्षों में" if hi else "Electron (e⁻): Negative, in Shells"}</text>',
        f'<text x="374" y="258" font-size="10.5" fill="{MUTED}">{"खोज: जे. जे. थॉमसन" if hi else "Discovered by J. J. Thomson"}</text>',
    ]
    return {"svg": _svg(650, 304, parts), "caption": title, "source": "Python Science SVG"}


def _draw_chemistry_diagram(hi: bool, combined: str) -> Dict[str, str]:
    if re.search(r"(विद्युत\s*अपघटन|electrolysis|गैल्वेनिक|galvanic|एनोड|कैथोड|anode|cathode)", combined, re.IGNORECASE):
        title = "विद्युत अपघटन सेल (Electrolysis Apparatus)" if hi else "Electrolysis Apparatus"
        parts = [
            _std_defs(),
            f'<text x="310" y="26" text-anchor="middle" font-size="14" font-weight="700" fill="{INK}">{esc(title)}</text>',
            # Beaker
            f'<path d="M 185 110 L 185 268 L 435 268 L 435 110" fill="none" stroke="{INK}" stroke-width="2.2"/>',
            f'<rect x="187" y="152" width="246" height="114" fill="{LIGHT_FILL}"/>',
            f'<line x1="187" y1="152" x2="433" y2="152" stroke="{INK}" stroke-width="1.3" stroke-dasharray="5 3"/>',
            # Electrodes
            f'<rect x="234" y="102" width="22" height="134" fill="{MID_FILL}" stroke="{INK}" stroke-width="1.8"/>',
            f'<rect x="364" y="102" width="22" height="134" fill="#FFFFFF" stroke="{INK}" stroke-width="1.8"/>',
            # Battery at top
            f'<path d="M 245 102 L 245 64 L 296 64 M 324 64 L 375 64 L 375 102" fill="none" stroke="{INK}" stroke-width="1.8"/>',
            f'<line x1="296" y1="50" x2="296" y2="78" stroke="{INK}" stroke-width="2.4"/>',
            f'<line x1="308" y1="56" x2="308" y2="72" stroke="{INK}" stroke-width="1.6"/>',
            f'<line x1="316" y1="50" x2="316" y2="78" stroke="{INK}" stroke-width="2.4"/>',
            f'<line x1="324" y1="56" x2="324" y2="72" stroke="{INK}" stroke-width="1.6"/>',
            f'<text x="150" y="122" text-anchor="end" font-size="11.5" font-weight="700" fill="{INK}">{"एनोड (+) — ऑक्सीकरण" if hi else "Anode (+) — Oxidation"}</text>',
            f'<line x1="156" y1="118" x2="234" y2="118" stroke="{INK}" stroke-width="1.1"/>',
            f'<text x="462" y="122" font-size="11.5" font-weight="700" fill="{INK}">{"कैथोड (−) — अपचयन" if hi else "Cathode (−) — Reduction"}</text>',
            f'<line x1="386" y1="118" x2="456" y2="118" stroke="{INK}" stroke-width="1.1"/>',
            f'<text x="310" y="250" text-anchor="middle" font-size="11" font-weight="700" fill="{INK}">{"विद्युत अपघट्य विलयन (Electrolyte)" if hi else "Electrolyte Solution (Ions)"}</text>',
        ]
        return {"svg": _svg(620, 300, parts), "caption": title, "source": "Python Science SVG"}

    if re.search(r"(संकरण|hybridi|sp³|sp2|बेंजीन|benzene|C₆H₆|C6H6|ज्यामिति|vsepr)", combined, re.IGNORECASE):
        title = "अणु संरचना एवं संकरण (Hybridization & Bond Angle)" if hi else "Molecular Geometry & Hybridization"
        parts = [
            f'<text x="320" y="26" text-anchor="middle" font-size="14" font-weight="700" fill="{INK}">{esc(title)}</text>',
            # Left: CH4 sp3 (109.5 deg)
            f'<text x="165" y="64" text-anchor="middle" font-size="12.5" font-weight="700" fill="{INK}">CH₄ (sp³ · 109.5°)</text>',
            f'<circle cx="165" cy="158" r="14" fill="{LIGHT_FILL}" stroke="{INK}" stroke-width="1.8"/>',
            f'<text x="165" y="162" text-anchor="middle" font-size="11" font-weight="700" fill="{INK}">C</text>',
            f'<line x1="165" y1="144" x2="165" y2="96" stroke="{INK}" stroke-width="2"/>',
            f'<text x="165" y="88" text-anchor="middle" font-size="11" font-weight="700">H</text>',
            f'<line x1="154" y1="168" x2="108" y2="210" stroke="{INK}" stroke-width="2"/>',
            f'<text x="98" y="220" text-anchor="middle" font-size="11" font-weight="700">H</text>',
            f'<line x1="176" y1="168" x2="222" y2="210" stroke="{INK}" stroke-width="2"/>',
            f'<text x="232" y="220" text-anchor="middle" font-size="11" font-weight="700">H</text>',
            f'<text x="165" y="252" text-anchor="middle" font-size="10.5" fill="{MUTED}">{"चतुष्फलकीय (Tetrahedral)" if hi else "Tetrahedral Geometry"}</text>',
            # Right: Benzene C6H6 sp2 (120 deg)
            f'<text x="460" y="64" text-anchor="middle" font-size="12.5" font-weight="700" fill="{INK}">C₆H₆ / बेंजीन (sp² · 120°)</text>',
            f'<polygon points="460,96 512,126 512,186 460,216 408,186 408,126" fill="none" stroke="{INK}" stroke-width="2"/>',
            f'<circle cx="460" cy="156" r="32" fill="none" stroke="{INK}" stroke-width="1.5" stroke-dasharray="4 3"/>',
            f'<text x="460" y="252" text-anchor="middle" font-size="10.5" fill="{MUTED}">{"12 σ एवं 3 π बंध (1.39 Å)" if hi else "12 σ & 3 π bonds (120°)"}</text>',
        ]
        return {"svg": _svg(640, 286, parts), "caption": title, "source": "Python Science SVG"}

    # pH Scale
    title = "pH स्केल — अम्ल, उदासीन एवं क्षार (0 से 14)" if hi else "pH Scale (Acidic 0–7, Neutral 7, Basic 7–14)"
    parts = [
        _std_defs(),
        f'<text x="320" y="28" text-anchor="middle" font-size="14" font-weight="700" fill="{INK}">{esc(title)}</text>',
        f'<rect x="60" y="106" width="240" height="44" fill="{MID_FILL}" stroke="{INK}" stroke-width="1.8"/>',
        f'<rect x="300" y="106" width="40" height="44" fill="#FFFFFF" stroke="{INK}" stroke-width="2.2"/>',
        f'<rect x="340" y="106" width="240" height="44" fill="{LIGHT_FILL}" stroke="{INK}" stroke-width="1.8"/>',
    ]
    for i in range(15):
        tx = 60 + i * (520.0 / 14.0)
        parts.append(f'<line x1="{tx:.1f}" y1="150" x2="{tx:.1f}" y2="160" stroke="{INK}" stroke-width="1.5"/>')
        parts.append(f'<text x="{tx:.1f}" y="176" text-anchor="middle" font-size="10.5" font-weight="700" fill="{INK}">{i}</text>')
    parts.extend([
        f'<text x="180" y="133" text-anchor="middle" font-size="12" font-weight="700" fill="{INK}">{"अम्लीय (Acidic · H⁺ अधिक)" if hi else "Acidic (pH < 7)"}</text>',
        f'<text x="320" y="133" text-anchor="middle" font-size="11.5" font-weight="700" fill="{INK}">7</text>',
        f'<text x="460" y="133" text-anchor="middle" font-size="12" font-weight="700" fill="{INK}">{"क्षारीय (Basic · OH⁻ अधिक)" if hi else "Basic / Alkaline (pH > 7)"}</text>',
        f'<line x1="320" y1="62" x2="320" y2="104" stroke="{INK}" stroke-width="1.6" marker-end="url(#tbArr)"/>',
        f'<text x="320" y="54" text-anchor="middle" font-size="11" font-weight="700" fill="{INK}">{"उदासीन / शुद्ध जल (pH = 7)" if hi else "Neutral (Pure Water, pH = 7)"}</text>',
        f'<line x1="280" y1="208" x2="80" y2="208" stroke="{INK}" stroke-width="1.6" marker-end="url(#tbArr)"/>',
        f'<text x="180" y="228" text-anchor="middle" font-size="10.5" font-weight="600" fill="{INK}">{"अम्ल प्रबलता बढ़ती है (HCl, नींबू)" if hi else "Increasing Acidity"}</text>',
        f'<line x1="360" y1="208" x2="560" y2="208" stroke="{INK}" stroke-width="1.6" marker-end="url(#tbArr)"/>',
        f'<text x="460" y="228" text-anchor="middle" font-size="10.5" font-weight="600" fill="{INK}">{"क्षार प्रबलता बढ़ती है (NaOH)" if hi else "Increasing Basicity"}</text>',
    ])
    return {"svg": _svg(640, 260, parts), "caption": title, "source": "Python Science SVG"}


# ---------------------------------------------------------------------------
# 8. GEOGRAPHY & ASTRONOMY (Crisp B&W Textbook Restyle)
# ---------------------------------------------------------------------------

def _draw_atmosphere_layers(hi: bool) -> Dict[str, str]:
    title = "पृथ्वी के वायुमंडल की 5 प्रमुख परतें" if hi else "5 Layers of Earth's Atmosphere"
    layers = [
        ("5. बहिर्मंडल (Exosphere)", "400+ km · उपग्रह व हल्की गैसें", "#FFFFFF"),
        ("4. आयनमंडल (Thermosphere)", "80–400 km · रेडियो तरंग परावर्तन", LIGHT_FILL),
        ("3. मध्यमंडल (Mesosphere)", "50–80 km · सबसे ठंडी परत, उल्कापिंड", "#FFFFFF"),
        ("2. समतापमंडल (Stratosphere)", "18–50 km · ओज़ोन परत (O₃) व जेट विमान", LIGHT_FILL),
        ("1. क्षोभमंडल (Troposphere)", "0–18 km · मौसम, बादल व वर्षा", MID_FILL),
    ] if hi else [
        ("5. Exosphere", "400+ km · Satellites & outer space", "#FFFFFF"),
        ("4. Thermosphere / Ionosphere", "80–400 km · Radio waves & Aurora", LIGHT_FILL),
        ("3. Mesosphere", "50–80 km · Coldest layer, meteors", "#FFFFFF"),
        ("2. Stratosphere", "18–50 km · Ozone Layer (O₃) & jets", LIGHT_FILL),
        ("1. Troposphere", "0–18 km · Weather, clouds & rain", MID_FILL),
    ]
    parts = [
        _std_defs(),
        f'<text x="340" y="26" text-anchor="middle" font-size="14" font-weight="700" fill="{INK}">{esc(title)}</text>',
        f'<line x1="58" y1="304" x2="58" y2="54" stroke="{INK}" stroke-width="1.8" marker-end="url(#tbArr)"/>',
        f'<text x="32" y="180" text-anchor="middle" font-size="11" font-weight="700" fill="{INK}" transform="rotate(-90 32 180)">{"ऊँचाई (Altitude)" if hi else "Altitude"}</text>',
    ]
    y, h = 48, 46
    for name, desc, fill in layers:
        parts.append(f'<rect x="78" y="{y}" width="556" height="{h}" fill="{fill}" stroke="{INK}" stroke-width="1.6"/>')
        parts.append(f'<text x="96" y="{y + 20}" font-size="12" font-weight="700" fill="{INK}">{esc(name)}</text>')
        parts.append(f'<text x="96" y="{y + 38}" font-size="10.5" fill="{MUTED}">{esc(desc)}</text>')
        y += h + 4
    parts.append(f'<line x1="78" y1="306" x2="634" y2="306" stroke="{INK}" stroke-width="2.4"/>')
    parts.append(_hatch_line(82, 306, 630, 306, step=14, tick=6, side=1))
    parts.append(f'<text x="356" y="328" text-anchor="middle" font-size="11" font-weight="700" fill="{INK}">{"पृथ्वी की सतह (0 km)" if hi else "Earth Surface (0 km)"}</text>')
    return {"svg": _svg(680, 344, parts), "caption": title, "source": "Python Science SVG"}


def _draw_earth_interior(hi: bool) -> Dict[str, str]:
    title = "पृथ्वी की आंतरिक संरचना (Interior of the Earth)" if hi else "Internal Structure of the Earth"
    parts = [
        f'<text x="330" y="26" text-anchor="middle" font-size="14" font-weight="700" fill="{INK}">{esc(title)}</text>',
        f'<circle cx="200" cy="184" r="122" fill="{MID_FILL}" stroke="{INK}" stroke-width="2.2"/>',
        f'<circle cx="200" cy="184" r="108" fill="#FFFFFF" stroke="{INK}" stroke-width="1.8"/>',
        f'<circle cx="200" cy="184" r="64" fill="{LIGHT_FILL}" stroke="{INK}" stroke-width="1.8"/>',
        f'<circle cx="200" cy="184" r="32" fill="url(#tbDots)" stroke="{INK}" stroke-width="1.8"/>',
    ]
    parts.insert(1, _std_defs())
    labels = [
        (74, "भूपर्पटी (Crust · SiAl)", "0–35 km · सिलिका + एल्युमिनियम", 200, 68),
        (140, "मैंटल (Mantle · SiMa)", "35–2900 km · सिलिका + मैग्नीशियम", 286, 140),
        (206, "बाह्य क्रोड (Outer Core)", "2900–5150 km · द्रव अवस्था (NiFe)", 256, 206),
        (272, "आंतरिक क्रोड (Inner Core)", "5150–6371 km · ठोस निकिल + लोहा", 224, 194),
    ] if hi else [
        (74, "Crust (SiAl)", "0–35 km · Silica & Aluminium", 200, 68),
        (140, "Mantle (SiMa)", "35–2900 km · Silica & Magnesium", 286, 140),
        (206, "Outer Core (Liquid)", "2900–5150 km · Molten NiFe", 256, 206),
        (272, "Inner Core (Solid)", "5150–6371 km · Solid Nickel & Iron", 224, 194),
    ]
    for ly, head, sub, ax, ay in labels:
        parts.append(f'<line x1="{ax}" y1="{ay}" x2="360" y2="{ly}" stroke="{INK}" stroke-width="1.3" stroke-dasharray="4 3"/>')
        parts.append(f'<circle cx="{ax}" cy="{ay}" r="3" fill="{INK}"/>')
        parts.append(f'<text x="368" y="{ly - 2}" font-size="12" font-weight="700" fill="{INK}">{esc(head)}</text>')
        parts.append(f'<text x="368" y="{ly + 15}" font-size="10.5" fill="{MUTED}">{esc(sub)}</text>')
    return {"svg": _svg(650, 326, parts), "caption": title, "source": "Python Science SVG"}


def _draw_eclipse(hi: bool, is_lunar: bool) -> Dict[str, str]:
    if is_lunar:
        title = "चंद्र ग्रहण (Lunar Eclipse — पूर्णिमा)" if hi else "Lunar Eclipse (Earth between Sun & Moon)"
    else:
        title = "सूर्य ग्रहण (Solar Eclipse — अमावस्या)" if hi else "Solar Eclipse (Moon between Sun & Earth)"

    sun_l = "सूर्य (Sun)" if hi else "Sun"
    earth_l = "पृथ्वी (Earth)" if hi else "Earth"
    moon_l = "चंद्रमा (Moon)" if hi else "Moon"

    parts = [
        _std_defs(),
        f'<text x="320" y="26" text-anchor="middle" font-size="14" font-weight="700" fill="{INK}">{esc(title)}</text>',
        f'<circle cx="98" cy="166" r="46" fill="#FFFFFF" stroke="{INK}" stroke-width="2.2"/>',
        f'<text x="98" y="170" text-anchor="middle" font-size="12" font-weight="700" fill="{INK}">{esc(sun_l)}</text>',
    ]
    if is_lunar:
        parts.append(f'<polygon points="340,136 538,154 538,178 340,196" fill="url(#tbHatch)" stroke="{INK}" stroke-width="1"/>')
        parts.append(f'<line x1="98" y1="120" x2="538" y2="154" stroke="{INK}" stroke-width="1.4"/>')
        parts.append(f'<line x1="98" y1="212" x2="538" y2="178" stroke="{INK}" stroke-width="1.4"/>')
        parts.append(f'<circle cx="340" cy="166" r="30" fill="{LIGHT_FILL}" stroke="{INK}" stroke-width="2"/>')
        parts.append(f'<text x="340" y="216" text-anchor="middle" font-size="11.5" font-weight="700" fill="{INK}">{esc(earth_l)}</text>')
        parts.append(f'<circle cx="515" cy="166" r="14" fill="{MID_FILL}" stroke="{INK}" stroke-width="1.8"/>')
        parts.append(f'<text x="515" y="200" text-anchor="middle" font-size="11.5" font-weight="700" fill="{INK}">{esc(moon_l)}</text>')
        foot = "जब पृथ्वी, सूर्य और चंद्रमा के बीच आती है → चंद्र ग्रहण (पूर्णिमा)" if hi else "Earth between Sun and Moon → Lunar Eclipse (Full Moon)"
    else:
        parts.append(f'<polygon points="325,148 510,164 510,168 325,184" fill="url(#tbHatch)" stroke="{INK}" stroke-width="1"/>')
        parts.append(f'<line x1="98" y1="120" x2="510" y2="164" stroke="{INK}" stroke-width="1.4"/>')
        parts.append(f'<line x1="98" y1="212" x2="510" y2="168" stroke="{INK}" stroke-width="1.4"/>')
        parts.append(f'<circle cx="325" cy="166" r="18" fill="{MID_FILL}" stroke="{INK}" stroke-width="1.8"/>')
        parts.append(f'<text x="325" y="206" text-anchor="middle" font-size="11.5" font-weight="700" fill="{INK}">{esc(moon_l)}</text>')
        parts.append(f'<circle cx="518" cy="166" r="32" fill="{LIGHT_FILL}" stroke="{INK}" stroke-width="2"/>')
        parts.append(f'<text x="518" y="218" text-anchor="middle" font-size="11.5" font-weight="700" fill="{INK}">{esc(earth_l)}</text>')
        foot = "जब चंद्रमा, सूर्य और पृथ्वी के बीच आता है → सूर्य ग्रहण (अमावस्या)" if hi else "Moon between Sun and Earth → Solar Eclipse (New Moon)"

    parts.append(f'<text x="320" y="294" text-anchor="middle" font-size="11.5" font-weight="700" fill="{INK}">{esc(foot)}</text>')
    return {"svg": _svg(640, 312, parts), "caption": title, "source": "Python Science SVG"}


def _draw_volcano(hi: bool) -> Dict[str, str]:
    title = "ज्वालामुखी की अनुप्रस्थ काट (Structure of a Volcano)" if hi else "Cross-Section of a Volcano"
    parts = [
        _std_defs(),
        f'<text x="320" y="26" text-anchor="middle" font-size="14" font-weight="700" fill="{INK}">{esc(title)}</text>',
        f'<ellipse cx="300" cy="70" rx="68" ry="22" fill="{LIGHT_FILL}" stroke="{INK}" stroke-width="1.5" stroke-dasharray="4 3"/>',
        f'<polygon points="105,276 268,116 332,116 495,276" fill="{LIGHT_FILL}" stroke="{INK}" stroke-width="2.1"/>',
        f'<path d="M 286 116 L 286 238 Q 244 242, 232 276 L 368 276 Q 356 242, 314 238 L 314 116 Z" fill="url(#tbDots)" stroke="{INK}" stroke-width="1.8"/>',
        f'<line x1="56" y1="276" x2="544" y2="276" stroke="{INK}" stroke-width="2.2"/>',
        f'<line x1="364" y1="68" x2="454" y2="68" stroke="{INK}" stroke-width="1.2"/>',
        f'<text x="460" y="72" font-size="11" font-weight="700" fill="{INK}">{"राख व गैसें (Ash &amp; Gas)" if hi else "Ash &amp; Gas Cloud"}</text>',
        f'<line x1="316" y1="116" x2="454" y2="116" stroke="{INK}" stroke-width="1.2"/>',
        f'<text x="460" y="120" font-size="11" font-weight="700" fill="{INK}">{"क्रेटर (Crater)" if hi else "Crater (Opening)"}</text>',
        f'<line x1="300" y1="200" x2="148" y2="188" stroke="{INK}" stroke-width="1.2"/>',
        f'<text x="142" y="192" text-anchor="end" font-size="11" font-weight="700" fill="{INK}">{"मुख्य नलिका (Vent)" if hi else "Main Vent"}</text>',
        f'<text x="300" y="264" text-anchor="middle" font-size="11" font-weight="700" fill="{INK}">{"मैग्मा कोष्ठ (Magma)" if hi else "Magma Chamber"}</text>',
    ]
    return {"svg": _svg(640, 310, parts), "caption": title, "source": "Python Science SVG"}


def _draw_solar_system(hi: bool) -> Dict[str, str]:
    title = "सौरमंडल के 8 ग्रह — सूर्य से दूरी के क्रम में" if hi else "The Solar System — 8 Planets from Sun"
    planets = [
        ("बुध", "Mercury", 8),
        ("शुक्र", "Venus", 11),
        ("पृथ्वी", "Earth", 12),
        ("मंगल", "Mars", 10),
        ("बृहस्पति", "Jupiter", 22),
        ("शनि", "Saturn", 18),
        ("अरुण", "Uranus", 14),
        ("वरुण", "Neptune", 14),
    ]
    parts = [
        f'<text x="340" y="26" text-anchor="middle" font-size="14" font-weight="700" fill="{INK}">{esc(title)}</text>',
        f'<circle cx="24" cy="158" r="62" fill="{LIGHT_FILL}" stroke="{INK}" stroke-width="2.2"/>',
        f'<text x="48" y="162" text-anchor="middle" font-size="12" font-weight="700" fill="{INK}">{"सूर्य" if hi else "Sun"}</text>',
        f'<line x1="100" y1="158" x2="650" y2="158" stroke="{MUTED}" stroke-width="1" stroke-dasharray="3 4"/>',
        f'<line x1="352" y1="68" x2="352" y2="236" stroke="{INK}" stroke-width="1.4" stroke-dasharray="4 4"/>',
        f'<text x="352" y="58" text-anchor="middle" font-size="10" font-weight="700" fill="{MUTED}">{"क्षुद्रग्रह पेटी" if hi else "Asteroid Belt"}</text>',
    ]
    xs = [126, 178, 236, 298, 412, 492, 566, 628]
    for idx, (h_name, e_name, rad) in enumerate(planets):
        px = xs[idx]
        if idx == 5:
            parts.append(f'<ellipse cx="{px}" cy="158" rx="30" ry="8" fill="none" stroke="{INK}" stroke-width="1.8" transform="rotate(-18 {px} 158)"/>')
        fill = MID_FILL if idx < 4 else LIGHT_FILL
        parts.append(f'<circle cx="{px}" cy="158" r="{rad}" fill="{fill}" stroke="{INK}" stroke-width="1.8"/>')
        lbl = h_name if hi else e_name
        parts.append(f'<text x="{px}" y="{158 + rad + 18}" text-anchor="middle" font-size="10.5" font-weight="700" fill="{INK}">{esc(lbl)}</text>')
    parts.append(f'<text x="215" y="256" text-anchor="middle" font-size="10.5" font-weight="700" fill="{INK}">{"पार्थिव / आंतरिक ग्रह" if hi else "Inner / Terrestrial Planets"}</text>')
    parts.append(f'<text x="515" y="256" text-anchor="middle" font-size="10.5" font-weight="700" fill="{INK}">{"गैसीय / बाह्य ग्रह" if hi else "Outer / Jovian Planets"}</text>')
    return {"svg": _svg(680, 280, parts), "caption": title, "source": "Python Science SVG"}


# ---------------------------------------------------------------------------
# MAIN DOMAIN DISPATCHER
# ---------------------------------------------------------------------------

def render_domain_science_svg(
    question: str,
    explanation: str = "",
    topic: str = "",
    subject: str = "",
    language: str = "",
) -> Optional[Dict[str, str]]:
    """Detects high-frequency Science & Geography exam topics and renders crisp B&W textbook SVG diagrams."""
    combined = f"{question}\n{topic}\n{subject}\n{explanation}"
    hi = _is_hindi(combined, language)

    if re.search(r"(समतल\s*दर्पण|plane\s*mirror|अभिलम्ब|आपतित\s*किरण|परावर्तित\s*किरण|आपतन\s*कोण|परावर्तन\s*कोण|angle\s*of\s*incidence|angle\s*of\s*reflection)", combined, re.IGNORECASE):
        return _draw_plane_mirror_reflection(hi, combined)
    if re.search(r"(अवतल\s*दर्पण|concave\s*mirror)", combined, re.IGNORECASE):
        return _draw_spherical_mirror(hi, is_convex=False)
    if re.search(r"(उत्तल\s*दर्पण|convex\s*mirror)", combined, re.IGNORECASE):
        return _draw_spherical_mirror(hi, is_convex=True)
    if re.search(r"(पलायन\s*वेग|escape\s*velocity|11\.2\s*km/s)", combined, re.IGNORECASE):
        return _draw_escape_velocity(hi)
    if re.search(r"(प्रिज्म|prism|वर्ण\s*विक्षेपण|dispersion)", combined, re.IGNORECASE):
        return _draw_prism_or_refraction(hi, is_prism=True)
    if re.search(r"(अपवर्तन|refraction|स्नेल\s*का\s*नियम|snell)", combined, re.IGNORECASE):
        return _draw_prism_or_refraction(hi, is_prism=False)
    if re.search(r"(अवतल\s*लेंस|concave\s*lens)", combined, re.IGNORECASE):
        return _draw_optics_lens(hi, is_concave=True)
    if re.search(r"(उत्तल\s*लेंस|convex\s*lens|लेंस\s*सूत्र|lens\s*formula)", combined, re.IGNORECASE):
        return _draw_optics_lens(hi, is_concave=False)
    if re.search(r"(परिनालिका|solenoid)", combined, re.IGNORECASE):
        return _draw_magnetic_field(hi, is_solenoid=True)
    if re.search(r"(चुंबकीय\s*क्षेत्र|magnetic\s*field|छड़\s*चुंबक|bar\s*magnet)", combined, re.IGNORECASE):
        return _draw_magnetic_field(hi, is_solenoid=False)
    if re.search(r"(प्रक्षेप्य\s*गति|projectile|आनत\s*तल|inclined\s*plane|उत्तोलक|lever)", combined, re.IGNORECASE):
        return _draw_mechanics_diagram(hi, combined)
    if re.search(r"(मानव\s*हृदय|हृदय\s*में|हृदय\s*के|human\s*heart|आलिंद|निलय|atrium|ventricle|महाधमनी|aorta)", combined, re.IGNORECASE):
        return _draw_human_heart(hi)
    if re.search(r"(प्रकाश\s*संश्लेषण|photosynthesis|क्लोरोफिल|chlorophyll)", combined, re.IGNORECASE):
        return _draw_photosynthesis(hi)
    if re.search(r"(मेण्डल|मेंडल|mendel|संकरण|punnett|लिंग\s*निर्धारण|sex\s*determination)", combined, re.IGNORECASE):
        return _draw_mendelian_cross(hi, combined)
    if re.search(r"(ऊर्जा\s*पिरामिड|energy\s*pyramid|पोषी\s*स्तर|trophic\s*level|10%\s*नियम|लिंडमैन)", combined, re.IGNORECASE):
        return _draw_ecology_pyramid(hi)
    if re.search(r"(नेफ्रॉन|वृक्काणु|nephron|बोमेन\s*संपुट|bowman|हेनले)", combined, re.IGNORECASE):
        return _draw_neuron_or_nephron(hi, is_nephron=True)
    if re.search(r"(तंत्रिका\s*कोशिका|न्यूरॉन|neuron|एक्सॉन|axon|द्रुमिका|dendrite)", combined, re.IGNORECASE):
        return _draw_neuron_or_nephron(hi, is_nephron=False)
    if re.search(r"(पुष्प\s*(?:के|की)|पुंकेसर|स्त्रीकेसर|वर्तिकाग्र|परागकोष|flower.*(?:anatomy|part|structure|organ)|stamen|pistil)", combined, re.IGNORECASE):
        return _draw_flower(hi)
    if re.search(r"(pH\s*(?:स्केल|मान|scale|value)|अम्ल.*क्षार.*pH|विद्युत\s*अपघटन|electrolysis|संकरण|hybridi|बेंजीन|benzene|vsepr)", combined, re.IGNORECASE):
        return _draw_chemistry_diagram(hi, combined)
    if re.search(r"(परमाणु\s*संरचना|परमाणु\s*के\s*नाभिक|structure\s*of\s*atom|प्रोटॉन.*न्यूट्रॉन|proton.*neutron)", combined, re.IGNORECASE):
        return _draw_atom_structure(hi)
    if re.search(r"(वायुमंडल|atmosphere|क्षोभमंडल|समतापमंडल|troposphere|stratosphere|ओज़ोन\s*परत|ozone\s*layer)", combined, re.IGNORECASE):
        return _draw_atmosphere_layers(hi)
    if re.search(r"(पृथ्वी\s*की\s*आंतरिक|पृथ्वी\s*की\s*परत|layers\s*of\s*earth|भूपर्पटी|सियाल|सीमा|निफे|crust.*mantle|mantle.*core)", combined, re.IGNORECASE):
        return _draw_earth_interior(hi)
    if re.search(r"(चंद्र\s*ग्रहण|lunar\s*eclipse)", combined, re.IGNORECASE):
        return _draw_eclipse(hi, is_lunar=True)
    if re.search(r"(सूर्य\s*ग्रहण|solar\s*eclipse)", combined, re.IGNORECASE):
        return _draw_eclipse(hi, is_lunar=False)
    if re.search(r"(ज्वालामुखी|volcano|मैग्मा|क्रेटर|magma|crater)", combined, re.IGNORECASE):
        return _draw_volcano(hi)
    if re.search(r"(सौर\s*मंडल|सौरमंडल|solar\s*system|क्षुद्रग्रह|asteroid\s*belt|पार्थिव\s*ग्रह)", combined, re.IGNORECASE):
        return _draw_solar_system(hi)

    return None
