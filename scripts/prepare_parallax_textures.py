"""Prepare color + relative-depth textures for a live GPU parallax test."""
from __future__ import annotations

import argparse
import importlib.util
import json
from pathlib import Path
import time

import cv2
import numpy as np
from PIL import Image


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    source, target = args.input.resolve(), args.out.resolve()
    if "fin" in {p.lower() for p in target.parts}:
        raise ValueError("Output must not be inside Fin")
    spec = importlib.util.spec_from_file_location("ship_depth", Path(__file__).with_name("render_ship_parallax.py"))
    depth_tool = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(depth_tool)
    depth_tool.SOURCE = source
    depth_tool.OUTPUT = target
    before = time.perf_counter()
    depth_tool.prepare()
    rgb = Image.open(source).convert("RGB")
    rgb.save(target / "color.webp", format="WEBP", quality=92, method=6)
    raw = np.load(target / "depth_raw.npy")
    lo, hi = np.percentile(raw, [1, 99])
    depth = np.clip((raw - lo) / (hi - lo), 0, 1).astype(np.float32)
    # Edge-preserving filtering suppresses noisy ripples without smearing the
    # hand, face and porthole into a single soft plane.
    depth = cv2.bilateralFilter(depth, 7, .055, 4)
    runtime_width = min(1024, rgb.width)
    runtime_height = round(runtime_width * rgb.height / rgb.width)
    depth = cv2.resize(depth, (runtime_width, runtime_height), interpolation=cv2.INTER_AREA)
    runtime = Image.fromarray(np.rint(depth*255).astype(np.uint8))
    runtime.save(target / "depth.png", optimize=True)
    cv2.imwrite(str(target / "depth_runtime_preview.jpg"), cv2.applyColorMap(np.rint(depth*255).astype(np.uint8),cv2.COLORMAP_INFERNO))
    info = json.loads((target / "metadata.json").read_text(encoding="utf-8"))
    info.update({
        "runtime": "PixiJS 8 WebGL custom depth filter; no video, no runtime AI",
        "color_size": list(rgb.size), "depth_size": [runtime_width, runtime_height],
        "color_bytes": (target / "color.webp").stat().st_size,
        "depth_bytes": (target / "depth.png").stat().st_size,
        "total_prepare_seconds": time.perf_counter()-before,
        "depth_direction": "white = near; black = far",
    })
    info["runtime_texture_bytes"] = info["color_bytes"] + info["depth_bytes"]
    (target / "metadata.json").write_text(json.dumps(info,indent=2),encoding="utf-8")
    print(json.dumps(info,indent=2),flush=True)


if __name__ == "__main__":
    main()
