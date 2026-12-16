"""
Python Fast SVG API Server powered by FastAPI + Uvicorn (with Python 3.11 HTTP fallback).
Integrates: matplotlib, schemdraw, graphviz, svgwrite, cairosvg, svglib, and reportlab.

Endpoints:
  GET  /health
  POST /render/math
  POST /render/science
  POST /render/circuit
  POST /render/graphviz
  POST /render/flowchart
  POST /render/concept
  POST /render/fast-solution
  POST /render/raster

Security:
  - Binds strictly to 127.0.0.1 (loopback only).
  - Requires matching X-Python-Service-Token header when PYTHON_SVG_INTERNAL_TOKEN is set.
  - Enforces strict 256 KB max request body size.
"""

from __future__ import annotations

import hmac
import json
import os
import re
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, Dict, Tuple

from pro_engines import (
    LIBRARIES,
    convert_svg_to_png_b64,
    convert_svg_to_reportlab_pdf_b64,
    detect_circuit_spec_from_text,
    render_graphviz_svg,
    render_matplotlib_svg,
    render_schemdraw_circuit_svg,
    render_svgwrite_formula_card,
)
from science_illustrator import render_domain_science_svg
from svg_engine import (
    render_concept_visual_svg,
    render_fast_solution_svg,
    render_math_plot_svg,
    render_mermaid_flowchart_svg,
    render_vector_scene_svg,
)

HOST = "127.0.0.1"
PORT = int(os.environ.get("PYTHON_SVG_PORT", "8001"))
INTERNAL_TOKEN = os.environ.get("PYTHON_SVG_INTERNAL_TOKEN", "").strip()
MAX_BODY_BYTES = 256 * 1024


def _verify_token(provided: str) -> bool:
    if not INTERNAL_TOKEN:
        return True
    return hmac.compare_digest(INTERNAL_TOKEN, (provided or "").strip())


def _dispatch(path: str, payload: Dict[str, Any]) -> Tuple[int, Dict[str, Any]]:
    t0 = time.perf_counter()

    if path == "/render/math":
        # Prefer real Matplotlib for Cartesian, Geometry, and Bar charts; fallback to fast pure SVG for Venn/edge cases
        mpl_svg = render_matplotlib_svg(payload)
        svg = mpl_svg or render_math_plot_svg(payload)
        if not svg:
            return 422, {"error": "Could not render math plot from provided specification."}
        ms = round((time.perf_counter() - t0) * 1000, 2)
        return 200, {
            "svg": svg,
            "caption": str(payload.get("caption") or payload.get("title") or "गणितीय आरेख / Math Graph")[:160],
            "visualKind": "math_plot",
            "source": "Python Matplotlib" if mpl_svg else "Python Fast SVG",
            "renderMs": ms,
        }

    if path == "/render/science":
        question = str(payload.get("questionText") or "")
        explanation = str(payload.get("explanation") or "")
        topic = str(payload.get("topic") or "")
        subject = str(payload.get("subject") or "")
        language = str(payload.get("language") or "")
        sci = render_domain_science_svg(
            question=question,
            explanation=explanation,
            topic=topic,
            subject=subject,
            language=language,
        )
        if not sci:
            return 200, {"matched": False}
        ms = round((time.perf_counter() - t0) * 1000, 2)
        return 200, {
            "matched": True,
            "svg": sci["svg"],
            "caption": str(sci.get("caption") or topic or "वैज्ञानिक चित्र / Scientific Diagram")[:160],
            "visualKind": "scientific_svg",
            "source": str(sci.get("source") or "Python Science SVG"),
            "renderMs": ms,
        }

    if path == "/render/circuit":
        svg = render_schemdraw_circuit_svg(payload)
        if not svg:
            return 422, {"error": "Could not render circuit schematic via Schemdraw."}
        ms = round((time.perf_counter() - t0) * 1000, 2)
        return 200, {
            "svg": svg,
            "caption": str(payload.get("caption") or payload.get("title") or "विद्युत परिपथ / Electric Circuit")[:160],
            "visualKind": "scientific_svg",
            "source": "Python Schemdraw",
            "renderMs": ms,
        }

    if path == "/render/graphviz":
        svg = render_graphviz_svg(payload)
        if not svg:
            return 422, {"error": "Could not render Graphviz diagram."}
        ms = round((time.perf_counter() - t0) * 1000, 2)
        return 200, {
            "svg": svg,
            "caption": str(payload.get("caption") or payload.get("title") or "आरेख / Graphviz Diagram")[:160],
            "visualKind": "flowchart_mermaid",
            "source": "Python Graphviz",
            "renderMs": ms,
        }

    if path == "/render/flowchart":
        code = str(payload.get("mermaid") or payload.get("code") or "")
        title = str(payload.get("title") or payload.get("caption") or "")
        svg = render_mermaid_flowchart_svg(code, title)
        if not svg:
            return 422, {"error": "Could not parse Mermaid flowchart syntax."}
        ms = round((time.perf_counter() - t0) * 1000, 2)
        return 200, {
            "svg": svg,
            "caption": (title or "फ्लोचार्ट / Flowchart")[:160],
            "visualKind": "flowchart_mermaid",
            "source": "Python Fast SVG",
            "renderMs": ms,
        }

    if path == "/render/concept":
        if payload.get("formula"):
            sw_svg = render_svgwrite_formula_card(payload)
            if sw_svg:
                ms = round((time.perf_counter() - t0) * 1000, 2)
                return 200, {
                    "svg": sw_svg,
                    "caption": str(payload.get("caption") or payload.get("title") or "सूत्र एवं अवधारणा")[:160],
                    "visualKind": "python_fast_svg",
                    "source": "Python svgwrite",
                    "renderMs": ms,
                }
        svg = render_concept_visual_svg(payload)
        if not svg:
            return 422, {"error": "Could not render concept visual from provided items."}
        ms = round((time.perf_counter() - t0) * 1000, 2)
        return 200, {
            "svg": svg,
            "caption": str(payload.get("caption") or payload.get("title") or "अवधारणा चित्र / Concept Visual")[:160],
            "visualKind": "python_fast_svg",
            "source": "Python Fast SVG",
            "renderMs": ms,
        }

    if path == "/render/vector-scene":
        svg = render_vector_scene_svg(payload)
        if not svg:
            return 422, {"error": "Could not render vector scene from provided primitives."}
        ms = round((time.perf_counter() - t0) * 1000, 2)
        return 200, {
            "svg": svg,
            "caption": str(payload.get("caption") or payload.get("title") or "वैज्ञानिक आरेख / Textbook Diagram")[:160],
            "visualKind": "scientific_svg",
            "source": "Python Vector SVG",
            "renderMs": ms,
        }

    if path == "/render/fast-solution":
        question = str(payload.get("questionText") or "")
        explanation = str(payload.get("explanation") or "")
        topic = str(payload.get("topic") or "")
        subject = str(payload.get("subject") or "")
        language = str(payload.get("language") or "")

        # 1. Domain NCERT Scientific & Geography Illustrator (<3ms exact labeled figures)
        sci = render_domain_science_svg(
            question=question,
            explanation=explanation,
            topic=topic,
            subject=subject,
            language=language,
        )
        if sci:
            ms = round((time.perf_counter() - t0) * 1000, 2)
            return 200, {
                "svg": sci["svg"],
                "caption": str(sci.get("caption") or topic or "वैज्ञानिक चित्र / Scientific Diagram")[:160],
                "visualKind": "scientific_svg",
                "source": str(sci.get("source") or "Python Science SVG"),
                "renderMs": ms,
            }

        # 2. Electrical / Physics Circuit -> real Schemdraw schematic
        circuit_spec = detect_circuit_spec_from_text(question, explanation, topic)
        if circuit_spec:
            circ_svg = render_schemdraw_circuit_svg(circuit_spec)
            if circ_svg:
                ms = round((time.perf_counter() - t0) * 1000, 2)
                return 200, {
                    "svg": circ_svg,
                    "caption": str(circuit_spec["title"])[:160],
                    "visualKind": "scientific_svg",
                    "source": "Python Schemdraw",
                    "renderMs": ms,
                }

        # 3. Explicit y = f(x) equation -> real Matplotlib curve
        combined = f"{question}\n{explanation}"
        eq_match = re.search(r"y\s*=\s*([0-9xX+\-*/^²³().\s]{2,28})", combined)
        if eq_match and re.search(r"[xX]", eq_match.group(1)):
            expr = eq_match.group(1).strip().rstrip(".,;।")
            caption = topic or f"ग्राफ / Graph: y = {expr}"
            mpl_svg = render_matplotlib_svg({
                "plotType": "cartesian",
                "title": caption,
                "xRange": [-5, 5],
                "xLabel": "x-अक्ष",
                "yLabel": "y-अक्ष",
                "curves": [{"expr": expr, "label": f"y = {expr}"}],
            })
            if mpl_svg:
                ms = round((time.perf_counter() - t0) * 1000, 2)
                return 200, {
                    "svg": mpl_svg,
                    "caption": caption[:160],
                    "visualKind": "math_plot",
                    "source": "Python Matplotlib",
                    "renderMs": ms,
                }

        # 4. General fast solution diagram (Comparison, Layers, Process Flowchart, Formula Card, Hub)
        res = render_fast_solution_svg(payload)
        ms = round((time.perf_counter() - t0) * 1000, 2)
        res["renderMs"] = ms
        return 200, res

    if path == "/render/raster":
        svg_markup = str(payload.get("svg") or "").strip()
        if not svg_markup.startswith("<svg"):
            return 400, {"error": "Valid SVG markup required."}
        fmt = str(payload.get("format") or "png").lower()
        if fmt == "pdf":
            pdf_b64 = convert_svg_to_reportlab_pdf_b64(svg_markup)
            if not pdf_b64:
                return 422, {"error": "ReportLab/svglib conversion failed."}
            return 200, {"pdfBase64": pdf_b64, "engine": "svglib+reportlab"}
        png_b64 = convert_svg_to_png_b64(svg_markup, int(payload.get("width") or 1100))
        if not png_b64:
            return 422, {"error": "CairoSVG PNG conversion failed."}
        return 200, {"pngBase64": png_b64, "engine": "cairosvg"}

    return 404, {"error": "Unknown endpoint"}


# Real FastAPI ASGI app when FastAPI + Uvicorn are installed (standard in .venv)
try:
    from fastapi import FastAPI, Header, HTTPException, Request  # type: ignore

    app = FastAPI(title="Earthpuls Python Fast SVG API", version="2.0.0")

    @app.get("/health")
    def health_check() -> Dict[str, Any]:
        return {
            "ok": True,
            "engine": "fastapi-python",
            "fastapiInstalled": True,
            "python": sys.version.split()[0],
            "libraries": LIBRARIES,
        }

    @app.post("/render/{mode}")
    async def render_endpoint(
        mode: str,
        request: Request,
        x_python_service_token: str = Header(default=""),
    ) -> Dict[str, Any]:
        if not _verify_token(x_python_service_token):
            raise HTTPException(status_code=401, detail="Unauthorized internal token")
        raw = await request.body()
        if len(raw) > MAX_BODY_BYTES:
            raise HTTPException(status_code=413, detail="Payload too large")
        try:
            payload = json.loads(raw.decode("utf-8"))
        except Exception as exc:
            raise HTTPException(status_code=400, detail="Invalid JSON") from exc
        status, data = _dispatch(f"/render/{mode}", payload if isinstance(payload, dict) else {})
        if status != 200:
            raise HTTPException(status_code=status, detail=data.get("error", "Render failed"))
        return data

    HAS_FASTAPI = True
except Exception:
    app = None
    HAS_FASTAPI = False


class FastSvgHandler(BaseHTTPRequestHandler):
    def log_message(self, format: str, *args: Any) -> None:
        return

    def _send_json(self, status: int, body: Dict[str, Any]) -> None:
        raw = json.dumps(body, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self) -> None:
        if self.path == "/health":
            self._send_json(
                200,
                {
                    "ok": True,
                    "engine": "python-fast-svg",
                    "fastapiInstalled": HAS_FASTAPI,
                    "python": sys.version.split()[0],
                    "libraries": LIBRARIES,
                },
            )
            return
        self._send_json(404, {"error": "Not found"})

    def do_POST(self) -> None:
        if not _verify_token(self.headers.get("X-Python-Service-Token", "")):
            self._send_json(401, {"error": "Unauthorized"})
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            self._send_json(400, {"error": "Invalid Content-Length"})
            return
        if length <= 0 or length > MAX_BODY_BYTES:
            self._send_json(413, {"error": "Payload size out of bounds"})
            return

        try:
            raw = self.rfile.read(length)
            payload = json.loads(raw.decode("utf-8"))
            if not isinstance(payload, dict):
                self._send_json(400, {"error": "JSON body must be an object"})
                return
        except Exception:
            self._send_json(400, {"error": "Malformed JSON payload"})
            return

        status, data = _dispatch(self.path, payload)
        self._send_json(status, data)


class ReusableThreadingHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True


def main() -> None:
    if HAS_FASTAPI:
        try:
            import uvicorn  # type: ignore

            print(
                f"Python FastAPI SVG service starting on http://{HOST}:{PORT} "
                f"(Python {sys.version.split()[0]}, libs={list(k for k, v in LIBRARIES.items() if v)})",
                flush=True,
            )
            uvicorn.run(app, host=HOST, port=PORT, log_level="warning")
            return
        except Exception:
            pass

    server = ReusableThreadingHTTPServer((HOST, PORT), FastSvgHandler)
    print(f"Python Fast SVG API listening on http://{HOST}:{PORT} (Python {sys.version.split()[0]})", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
