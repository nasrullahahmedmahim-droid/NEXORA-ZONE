"""Bounded, local image extraction worker. One JSON request and response per line."""
import base64
import contextlib
import io
import json
import math
import os
import sys

import cv2
import numpy as np
from PIL import Image, ImageOps

cv2.setNumThreads(2)
Image.MAX_IMAGE_PIXELS = 40_000_000
_ocr = None
_detector = None
_sam = None


def optional_objects(image, warnings):
    """Optional local-only Grounding DINO and SAM. No checkpoints are downloaded."""
    global _detector, _sam
    config = os.environ.get("NVIE_DINO_CONFIG", "")
    weights = os.environ.get("NVIE_DINO_WEIGHTS", "")
    if not config or not weights:
        return []
    if not os.path.isfile(config) or not os.path.isfile(weights):
        warnings.append("Configured object detection files are unavailable.")
        return []
    try:
        os.environ["HF_HUB_OFFLINE"] = "1"
        os.environ["TRANSFORMERS_OFFLINE"] = "1"
        import torch
        import groundingdino.datasets.transforms as T
        from groundingdino.util.inference import load_model, predict
        device = "cuda" if os.environ.get("NVIE_DEVICE") == "cuda" and torch.cuda.is_available() else "cpu"
        if _detector is None:
            _detector = load_model(config, weights, device=device)
        rgb = cv2.cvtColor(image, cv2.COLOR_BGR2RGB)
        pil = Image.fromarray(rgb)
        transform = T.Compose([T.RandomResize([800], max_size=1333), T.ToTensor(),
                               T.Normalize([.485, .456, .406], [.229, .224, .225])])
        tensor, _ = transform(pil, None)
        labels = os.environ.get("NVIE_OBJECT_LABELS", "object").strip()[:500]
        boxes, logits, phrases = predict(model=_detector, image=tensor, caption=labels,
                                         box_threshold=.35, text_threshold=.25, device=device)
        h, w = image.shape[:2]
        sam_weights = os.environ.get("NVIE_SAM_WEIGHTS", "")
        if sam_weights and os.path.isfile(sam_weights) and _sam is None:
            from segment_anything import sam_model_registry, SamPredictor
            sam = sam_model_registry["vit_b"](checkpoint=sam_weights).to(device=device)
            _sam = SamPredictor(sam)
        if _sam is not None:
            _sam.set_image(rgb)
        result = []
        for bounds, confidence, label in zip(boxes[:40], logits[:40], phrases[:40]):
            cx, cy, bw, bh = bounds.tolist()
            x1, y1 = max(0, int((cx-bw/2)*w)), max(0, int((cy-bh/2)*h))
            x2, y2 = min(w, int((cx+bw/2)*w)), min(h, int((cy+bh/2)*h))
            if x2 <= x1 or y2 <= y1:
                continue
            polygon = []
            if _sam is not None:
                masks, _, _ = _sam.predict(box=np.array([x1, y1, x2, y2]), multimask_output=False)
                contours, _ = cv2.findContours(masks[0].astype("uint8"), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
                if contours:
                    contour = max(contours, key=cv2.contourArea)
                    polygon = cv2.approxPolyDP(contour, 2, True).reshape(-1, 2).tolist()[:64]
            result.append({"label": str(label)[:100], "confidence": round(float(confidence), 3),
                           "box": box(x1, y1, x2-x1, y2-y1), "polygon": polygon})
        return result
    except Exception:
        warnings.append("Optional local object detection or segmentation is unavailable.")
        return []


def box(x, y, w, h):
    return {"x": int(x), "y": int(y), "width": int(w), "height": int(h)}


def line_angle(line):
    x1, y1, x2, y2 = line
    return math.degrees(math.atan2(y2 - y1, x2 - x1)) % 180


def hough(edges):
    height, width = edges.shape
    found = cv2.HoughLinesP(edges, 1, np.pi / 180, max(20, min(width, height) // 12),
                            minLineLength=max(15, min(width, height) // 12), maxLineGap=8)
    return [] if found is None else [tuple(map(int, item[0])) for item in found[:160]]


def intersection(a, b):
    x1, y1, x2, y2 = a
    x3, y3, x4, y4 = b
    d = (x1-x2)*(y3-y4)-(y1-y2)*(x3-x4)
    if abs(d) < 1e-6:
        return None
    x = ((x1*y2-y1*x2)*(x3-x4)-(x1-x2)*(x3*y4-y3*x4))/d
    y = ((x1*y2-y1*x2)*(y3-y4)-(y1-y2)*(x3*y4-y3*x4))/d
    if all(min(p[0], p[2])-5 <= x <= max(p[0], p[2])+5 and
           min(p[1], p[3])-5 <= y <= max(p[1], p[3])+5 for p in (a, b)):
        return {"x": round(x, 1), "y": round(y, 1), "estimated": True}
    return None


def recognize(image):
    global _ocr
    if _ocr is None:
        from rapidocr_onnxruntime import RapidOCR
        _ocr = RapidOCR(intra_op_num_threads=2, inter_op_num_threads=1)
    result, _ = _ocr(image)
    lines = []
    for item in (result or [])[:300]:
        points, text, confidence = item
        coords = np.asarray(points, dtype=float)
        x, y = np.min(coords, axis=0)
        right, bottom = np.max(coords, axis=0)
        lines.append({"text": str(text)[:500], "confidence": round(float(confidence), 3),
                      "box": box(x, y, max(1, right-x), max(1, bottom-y))})
    return sorted(lines, key=lambda item: (round(item["box"]["y"] / 12), item["box"]["x"]))


def rectify_page(image):
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    edges = cv2.Canny(gray, 60, 160)
    contours, _ = cv2.findContours(edges, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    height, width = gray.shape
    for contour in sorted(contours, key=cv2.contourArea, reverse=True)[:8]:
        area = cv2.contourArea(contour)
        if not width*height*.5 < area < width*height*.95:
            continue
        poly = cv2.approxPolyDP(contour, .02*cv2.arcLength(contour, True), True)
        if len(poly) != 4 or not cv2.isContourConvex(poly):
            continue
        pts = poly.reshape(4, 2).astype("float32")
        sums, diffs = pts.sum(axis=1), np.diff(pts, axis=1).reshape(4)
        ordered = np.array([pts[np.argmin(sums)], pts[np.argmin(diffs)],
                            pts[np.argmax(sums)], pts[np.argmax(diffs)]], dtype="float32")
        if len(set(map(tuple, ordered))) != 4:
            continue
        tl, tr, br, bl = ordered
        w = int(max(np.linalg.norm(tr-tl), np.linalg.norm(br-bl)))
        h = int(max(np.linalg.norm(bl-tl), np.linalg.norm(br-tr)))
        if min(w, h) < 100:
            continue
        dest = np.array([[0, 0], [w-1, 0], [w-1, h-1], [0, h-1]], dtype="float32")
        return cv2.warpPerspective(image, cv2.getPerspectiveTransform(ordered, dest), (w, h)), True
    return image, False


def chart_values(horizontal, vertical, shapes, text, width):
    # Estimate only when at least two high-confidence numeric y-axis labels calibrate consistently.
    if not horizontal or not vertical:
        return []
    axis = max(horizontal, key=lambda l: abs(l[2]-l[0]))
    upright = max(vertical, key=lambda l: abs(l[3]-l[1]))
    x0, y0 = (upright[0]+upright[2])/2, (axis[1]+axis[3])/2
    ticks = []
    for item in text:
        b = item["box"]
        try:
            value = float(item["text"].strip())
        except ValueError:
            continue
        if item["confidence"] >= .65 and b["x"]+b["width"] <= x0+8 and x0-(b["x"]+b["width"]) < 100:
            ticks.append((b["y"]+b["height"]/2, value))
    if len(ticks) < 2 or len(set(round(t[0]) for t in ticks)) < 2:
        return []
    ys, values = np.array(ticks).T
    slope, intercept = np.polyfit(ys, values, 1)
    if slope >= 0 or np.max(np.abs(slope*ys+intercept-values)) > max(1, np.ptp(values)*.1):
        return []
    results = []
    for shape in shapes:
        b = shape["box"]
        if shape["kind"] != "rectangle" or not (8 < b["width"] < width*.3):
            continue
        if b["x"] < x0-5 or abs(b["y"]+b["height"]-y0) > 12 or b["height"] < 15:
            continue
        results.append(round(float(slope*b["y"]+intercept), 2))
    return results[:40]


def analyze(request):
    raw = base64.b64decode(request["data"], validate=True)
    with Image.open(io.BytesIO(raw)) as original:
        if original.width * original.height > 40_000_000:
            raise ValueError("dimensions")
        source = {"width": original.width, "height": original.height, "format": original.format}
        rgb = np.asarray(ImageOps.exif_transpose(original).convert("RGB"))
    image = cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)
    height, width = image.shape[:2]
    scale = min(1.0, 1600 / max(width, height))
    if scale < 1:
        image = cv2.resize(image, (max(1, round(width*scale)), max(1, round(height*scale))), interpolation=cv2.INTER_AREA)
    rectified = False
    if request.get("task") == "notes":
        image, rectified = rectify_page(image)
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    gray = cv2.fastNlMeansDenoising(gray, None, 7, 7, 21)
    gray = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8)).apply(gray)
    gray = cv2.addWeighted(gray, 1.5, cv2.GaussianBlur(gray, (0, 0), 1.2), -0.5, 0)
    warnings = []
    if min(gray.shape) < 160 or cv2.Laplacian(gray, cv2.CV_64F).var() < 35:
        warnings.append("Low resolution or blur may reduce extraction accuracy.")
    edges = cv2.Canny(gray, 60, 160)
    initial_lines = hough(edges)
    slopes = [((line_angle(l)+90) % 180)-90 for l in initial_lines]
    slopes = [a for a in slopes if 0.7 < abs(a) < 12]
    transforms = ["orientation", "resize" if scale < 1 else "native", "grayscale", "denoise", "contrast", "sharpen"]
    if rectified:
        transforms.append("estimated-perspective")
    if len(slopes) >= 3 and np.std(slopes) < 3:
        angle = float(np.median(slopes))
        h, w = gray.shape
        matrix = cv2.getRotationMatrix2D((w/2, h/2), angle, 1)
        gray = cv2.warpAffine(gray, matrix, (w, h), borderValue=255)
        image = cv2.warpAffine(image, matrix, (w, h), borderValue=(255, 255, 255))
        transforms.append("estimated-deskew")
        edges = cv2.Canny(gray, 60, 160)
    binary = cv2.adaptiveThreshold(gray, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY_INV, 31, 11)
    transforms.append("adaptive-threshold")
    h, w = gray.shape
    text = []
    try:
        text = recognize(gray)
    except Exception:
        warnings.append("Local OCR is unavailable or failed.")
    requested = str(request.get("task", "auto"))
    structural = requested in ("auto", "geometry", "chart", "flowchart")
    lines = hough(edges) if structural else []
    contours = []
    if structural:
        contours, _ = cv2.findContours(binary, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)
    shapes = []
    for contour in sorted(contours, key=cv2.contourArea, reverse=True)[:300]:
        area = cv2.contourArea(contour)
        if area < 250 or area > w*h*0.85:
            continue
        perimeter = cv2.arcLength(contour, True)
        poly = cv2.approxPolyDP(contour, 0.025*perimeter, True)
        x, y, bw, bh = cv2.boundingRect(poly)
        if min(bw, bh) < 12:
            continue
        vertices = [[int(p[0][0]), int(p[0][1])] for p in poly]
        kind = "triangle" if len(poly) == 3 else "rectangle" if len(poly) == 4 and cv2.isContourConvex(poly) else None
        if not kind and len(poly) >= 7 and perimeter and 4*math.pi*area/(perimeter*perimeter) > 0.78:
            kind = "circle"
        if kind:
            shapes.append({"kind": kind, "box": box(x, y, bw, bh), "vertices": vertices[:24], "estimated": True})
        if len(shapes) >= 80:
            break
    intersections = []
    for i, a in enumerate(lines if requested in ("auto", "geometry", "chart") else []):
        for b in lines[i+1:]:
            p = intersection(a, b)
            if p and not any(abs(p["x"]-q["x"]) < 6 and abs(p["y"]-q["y"]) < 6 for q in intersections):
                intersections.append(p)
            if len(intersections) >= 80:
                break
        if len(intersections) >= 80:
            break
    task = str(request.get("task", "auto"))
    category = task if task in ("notes", "geometry", "chart", "flowchart", "photo") else "auto"
    horizontal = [l for l in lines if abs(l[3]-l[1]) < 5 and abs(l[2]-l[0]) > w*.25]
    vertical = [l for l in lines if abs(l[2]-l[0]) < 5 and abs(l[3]-l[1]) > h*.25]
    if category == "auto":
        if horizontal and vertical and text:
            category = "chart"
        elif sum(s["kind"] == "rectangle" and s["box"]["width"] > 45 for s in shapes) >= 2 and text:
            category = "flowchart"
        elif any(s["kind"] in ("triangle", "circle") for s in shapes):
            category = "geometry"
        else:
            category = "notes" if text else "photo"
        warnings.append("Image category is a heuristic estimate.")
    measurements = []
    if category in ("geometry", "chart"):
        circles = cv2.HoughCircles(gray, cv2.HOUGH_GRADIENT, 1.2, 40, param1=120, param2=35,
                                   minRadius=15, maxRadius=min(w, h)//2)
        if circles is not None:
            for cx, cy, radius in np.round(circles[0][:12]).astype(int):
                if cx-radius < 0 or cy-radius < 0 or cx+radius >= w or cy+radius >= h:
                    continue
                if not any(s["kind"] == "circle" and abs(s["box"]["x"]-(cx-radius)) < 8
                           and abs(s["box"]["y"]-(cy-radius)) < 8 for s in shapes):
                    shapes.append({"kind": "circle", "box": box(cx-radius, cy-radius, radius*2, radius*2),
                                   "vertices": [], "estimated": True})
            shapes = shapes[:80]
        for index, shape in enumerate(shapes):
            vertices = shape["vertices"]
            if shape["kind"] not in ("triangle", "rectangle") or len(vertices) not in (3, 4):
                continue
            angles = []
            for i, vertex in enumerate(vertices):
                a = np.array(vertices[i-1], dtype=float) - vertex
                b = np.array(vertices[(i+1) % len(vertices)], dtype=float) - vertex
                divisor = np.linalg.norm(a)*np.linalg.norm(b)
                if divisor:
                    angles.append(round(math.degrees(math.acos(float(np.clip(np.dot(a, b)/divisor, -1, 1)))), 1))
            if len(angles) == len(vertices):
                measurements.append({"shapeIndex": index, "angles": angles, "estimated": True})
    rows = []
    for item in text:
        y = item["box"]["y"] + item["box"]["height"]/2
        if rows and abs(rows[-1][0]-y) < max(8, item["box"]["height"]*.6):
            rows[-1][1].append(item)
        else:
            rows.append([y, [item]])
    paragraphs = [" ".join(t["text"] for t in sorted(row, key=lambda t: t["box"]["x"]))[:4000] for _, row in rows[:100]]
    tables = []
    if category in ("notes", "chart"):
        multi = [sorted(row, key=lambda t: t["box"]["x"]) for _, row in rows if len(row) >= 2]
        if len(multi) >= 2 and len(set(len(row) for row in multi)) == 1:
            tables.append({"rows": [[t["text"] for t in row] for row in multi[:100]], "estimated": True})
    nodes, connectors, chart = [], [], None
    if category == "flowchart":
        for shape in shapes:
            if shape["kind"] != "rectangle":
                continue
            b = shape["box"]
            if b["width"] < 45 or b["height"] < 25:
                continue
            labels = [t["text"] for t in text if b["x"] <= t["box"]["x"] and b["y"] <= t["box"]["y"]
                      and t["box"]["x"]+t["box"]["width"] <= b["x"]+b["width"]
                      and t["box"]["y"]+t["box"]["height"] <= b["y"]+b["height"]]
            if labels:
                nodes.append({"id": str(len(nodes)), "box": b, "label": " ".join(labels)[:500]})
        for line in lines:
            ends = [(line[0], line[1]), (line[2], line[3])]
            near = []
            for px, py in ends:
                matches = [n["id"] for n in nodes if n["box"]["x"]-12 <= px <= n["box"]["x"]+n["box"]["width"]+12
                           and n["box"]["y"]-12 <= py <= n["box"]["y"]+n["box"]["height"]+12]
                near.append(matches[0] if len(matches) == 1 else None)
            if None not in near and near[0] != near[1]:
                pair = sorted(near)
                if not any(c["nodes"] == pair for c in connectors):
                    connectors.append({"nodes": pair, "direction": "unknown"})
    if category == "chart":
        if horizontal and vertical:
            bars = [s["box"] for s in shapes if s["kind"] == "rectangle"
                    and 8 < s["box"]["width"] < w*.3 and s["box"]["height"] > 20][:40]
            diagonal = any(12 < line_angle(l) < 168 and abs(l[3]-l[1]) > h*.1 for l in lines)
            kind = "bar" if len(bars) >= 2 else "line" if diagonal else "coordinate"
            x0 = (vertical[0][0]+vertical[0][2])/2
            y0 = (horizontal[0][1]+horizontal[0][3])/2
            ticks = [t for t in text if abs(t["box"]["x"]+t["box"]["width"]-x0) < 100
                     or abs(t["box"]["y"]-y0) < 50][:60]
            chart = {"axisCandidates": [list(horizontal[0]), list(vertical[0])],
                     "barCandidates": bars, "kind": kind, "tickCandidates": ticks,
                     "legendCandidates": [t["text"] for t in text if t not in ticks][:20],
                     "values": chart_values(horizontal, vertical, shapes, text, w), "estimated": True}
            warnings.append("Chart axes, bars and any calibrated values are estimates; verify against the original.")
        elif any(s["kind"] == "circle" for s in shapes):
            chart = {"axisCandidates": [], "barCandidates": [], "kind": "pie",
                     "tickCandidates": [], "legendCandidates": [t["text"] for t in text][:20],
                     "values": [], "estimated": True}
            warnings.append("A circular chart is possible. Slice values could not be calibrated.")
    if category == "photo":
        warnings.append("Object labels require a semantic model.")
    objects = optional_objects(image, warnings) if category == "photo" else []
    if category == "photo":
        shapes, lines, intersections = [], [], []
    warnings.append("Coordinates refer to the processed image; shapes and connectors are geometric candidates.")
    return {"version": 1, "source": source, "processed": {"width": w, "height": h},
            "category": category, "transforms": transforms, "text": text, "shapes": shapes,
            "lines": [list(l) for l in lines], "intersections": intersections,
            "measurements": measurements, "paragraphs": paragraphs, "tables": tables,
            "nodes": nodes, "connections": connectors, "objects": objects, "chart": chart, "warnings": warnings,
            "semanticAnswer": False}


for line in sys.stdin:
    try:
        request = json.loads(line)
        with contextlib.redirect_stdout(sys.stderr):
            result = analyze(request)
        print(json.dumps({"ok": True, "result": result}, separators=(",", ":")), flush=True)
    except Exception:
        print('{"ok":false,"error":"Local image processing failed."}', flush=True)
