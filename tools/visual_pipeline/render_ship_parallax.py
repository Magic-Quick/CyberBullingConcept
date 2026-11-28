"""Reproducible, local-only 2.5D test. Never writes to the source's Fin folder."""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import time

import cv2
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "media/visual/generated/Fin/Story_Fin/kovcheg_ark_ship_exterior_cistam.png"
OUTPUT = ROOT / "media/visual/generated/Parallax/ship_depth_test_20261119"
CACHE = ROOT / "scratch/parallax-model-cache"
MODEL = "depth-anything/Depth-Anything-V2-Small-hf"


def save_rgb(path: Path, array: np.ndarray):
    Image.fromarray(np.clip(array, 0, 255).astype(np.uint8)).save(path)


def prepare():
    OUTPUT.mkdir(parents=True, exist_ok=True)
    CACHE.mkdir(parents=True, exist_ok=True)
    os.environ.setdefault("HF_HOME", str(CACHE))
    os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")
    os.environ.setdefault("HF_HUB_DISABLE_XET", "1")
    import torch
    from transformers import AutoModelForDepthEstimation

    torch.set_num_threads(min(8, os.cpu_count() or 4))
    start = time.perf_counter()
    original = Image.open(SOURCE).convert("RGB")
    depth_file = OUTPUT / "depth_raw.npy"
    if depth_file.exists():
        depth = np.load(depth_file)
        elapsed = None
        print("Using existing depth prediction", flush=True)
    else:
        print("Loading free depth model into project scratch cache", flush=True)
        model = AutoModelForDepthEstimation.from_pretrained(MODEL, cache_dir=str(CACHE))
        model.eval()
        # Official DPT preprocessor settings, implemented here to avoid installing
        # torchvision solely for image resizing on this existing Python runtime.
        scale = 518 / min(original.size)
        resized_size = tuple(round(d * scale / 14) * 14 for d in original.size)
        pixels = np.asarray(original.resize(resized_size, Image.Resampling.BICUBIC), dtype=np.float32) / 255
        pixels = (pixels - np.array([.485, .456, .406], np.float32)) / np.array([.229, .224, .225], np.float32)
        inputs = {"pixel_values": torch.from_numpy(pixels.transpose(2, 0, 1).copy()).unsqueeze(0)}
        infer_start = time.perf_counter()
        with torch.inference_mode():
            prediction = model(**inputs).predicted_depth
        depth = torch.nn.functional.interpolate(
            prediction.unsqueeze(1), size=(original.height, original.width),
            mode="bicubic", align_corners=False,
        )[0, 0].numpy()
        elapsed = time.perf_counter() - infer_start
        np.save(depth_file, depth)
        print(f"Depth inference: {elapsed:.2f}s", flush=True)
    lo, hi = np.percentile(depth, [1, 99.5])
    normalized = np.clip((depth - lo) / (hi - lo), 0, 1)
    Image.fromarray((normalized * 65535).astype(np.uint16)).save(OUTPUT / "depth_ai_16bit.png")
    cv2.imwrite(str(OUTPUT / "depth_ai_preview.jpg"), cv2.applyColorMap(
        (normalized * 255).astype(np.uint8), cv2.COLORMAP_INFERNO))
    original.save(OUTPUT / "source.png")
    info = {
        "source": str(SOURCE), "source_sha256": hashlib.sha256(SOURCE.read_bytes()).hexdigest(),
        "model": MODEL, "model_license": "Apache-2.0", "device": "cpu",
        "source_size": original.size, "paid_api_calls": 0,
        "depth_inference_seconds": elapsed, "prepare_seconds": time.perf_counter() - start,
        "depth_percentiles": np.percentile(depth, [0, 1, 25, 50, 75, 90, 95, 99, 100]).tolist(),
    }
    (OUTPUT / "metadata.json").write_text(json.dumps(info, indent=2), encoding="utf-8")
    print(json.dumps(info, indent=2), flush=True)


def layers():
    """Depth-assisted GrabCut with a scene-specific ROI; cosmic sky is unreliable depth."""
    rgb = np.asarray(Image.open(SOURCE).convert("RGB"))
    d = np.load(OUTPUT / "depth_raw.npy")
    h, w = d.shape
    # Coarse artistic selection bounds the ship without tracing its final edges.
    polygon = np.array([
        [389,278],[396,247],[402,245],[414,229],[429,244],[449,230],
        [474,250],[476,208],[494,194],[520,204],[563,213],[563,240],
        [575,231],[593,238],[597,251],[639,262],[652,250],[671,260],
        [701,260],[732,280],[772,287],[789,303],[806,317],[814,340],
        [812,364],[802,382],[779,393],[730,401],[684,410],[635,413],
        [598,421],[555,423],[539,438],[500,445],[455,432],[429,420],
        [405,398],[389,368],[382,325],
    ], np.int32)
    rough = np.zeros((h,w), np.uint8)
    cv2.fillPoly(rough, [polygon], 255)
    outer = cv2.dilate(rough, np.ones((19,19),np.uint8))
    inner = cv2.erode(rough, np.ones((17,17),np.uint8))
    mask = np.full((h,w), cv2.GC_BGD, np.uint8)
    mask[outer > 0] = cv2.GC_PR_BGD
    mask[rough > 0] = cv2.GC_PR_FGD
    # AI is used for confident foreground seeds, the final edge comes from RGB.
    mask[(inner > 0) & (d > 1.0)] = cv2.GC_FGD
    cv2.setRNGSeed(13)
    cv2.grabCut(rgb, mask, None, np.zeros((1,65),np.float64),
                np.zeros((1,65),np.float64), 5, cv2.GC_INIT_WITH_MASK)
    ship = np.isin(mask, [cv2.GC_FGD,cv2.GC_PR_FGD]).astype(np.uint8)
    n, labels, stats, _ = cv2.connectedComponentsWithStats(ship, 8)
    ship = (labels == (1+np.argmax(stats[1:,cv2.CC_STAT_AREA]))).astype(np.uint8)
    ship = cv2.morphologyEx(ship, cv2.MORPH_CLOSE, np.ones((3,3),np.uint8))
    alpha = cv2.GaussianBlur(ship.astype(np.float32), (3,3), .45)
    # The dark hemisphere must stay opaque even though its luminance is near black.
    planet = np.zeros_like(alpha)
    cv2.ellipse(planet, (304,222), (41,42), -12, 0,360,1,-1,cv2.LINE_AA)
    ring = np.array([[231,234],[278,220],[348,207],[349,210],[280,225],[242,238]],np.int32)
    cv2.fillPoly(planet,[ring],1)
    planet = cv2.GaussianBlur(planet,(3,3),.5)
    hole = cv2.dilate(((rough/255+planet) > .02).astype(np.uint8),np.ones((31,31),np.uint8))
    # Quiet sky can be restored from an empty part of the same image. Telea was
    # rejected during visual QA because antenna highlights produced bright trails.
    texture = rgb[280:560, 5:225].astype(np.float32)
    tile = np.hstack([texture,texture[:,::-1]])
    tile = np.vstack([tile,tile[::-1]])
    tiled = np.tile(tile,(2,3,1))[:h,:w]
    feather = cv2.GaussianBlur(hole.astype(np.float32),(0,0),3)[...,None]
    bg = np.clip(rgb*(1-feather)+tiled*feather,0,255).astype(np.uint8)
    save_rgb(OUTPUT / "background_inpainted.png", bg)
    Image.fromarray(np.dstack([rgb,(alpha*255).astype(np.uint8)])).save(OUTPUT / "ship_layer.png")
    Image.fromarray(np.dstack([rgb,(planet*255).astype(np.uint8)])).save(OUTPUT / "planet_layer.png")
    Image.fromarray((alpha*255).astype(np.uint8)).save(OUTPUT / "ship_mask.png")
    # Extend hull depth beyond its silhouette for stable remapping of alpha edges.
    from scipy.ndimage import distance_transform_edt
    _, nearest = distance_transform_edt(ship == 0, return_indices=True)
    hull = d[tuple(nearest)]
    hull = cv2.GaussianBlur(hull,(0,0),5)
    low,high = np.percentile(hull[ship>0],[5,95])
    relief = np.clip((hull-low)/(high-low),0,1)-.5
    np.savez_compressed(OUTPUT / "layers.npz",rgb=rgb,background=bg,
                        ship_alpha=alpha,planet_alpha=planet,relief=relief)
    corrected = .02 + planet*.13 + alpha*(.65 + .25*relief)
    Image.fromarray((corrected*65535).astype(np.uint16)).save(OUTPUT / "depth_corrected_16bit.png")
    checker = np.indices((h,w)).sum(axis=0)//16 % 2
    checker_rgb = np.repeat((checker*12+15)[...,None],3,axis=2)
    isolated = rgb*alpha[...,None]+checker_rgb*(1-alpha[...,None])
    save_rgb(OUTPUT / "ship_edge_review.png",isolated)
    print("Prepared depth-assisted ship, planet and reconstructed background",flush=True)


FPS = 60
DURATION = 10


def render_frame(data, seconds, strength=1.0):
    """Analytical camera path: seeking and repeated renders are deterministic."""
    rgb, bg = data["rgb"],data["background"]
    a, p, relief = data["ship_alpha"],data["planet_alpha"],data["relief"]
    h,w = a.shape
    phase = 2*np.pi*seconds/DURATION
    lateral = np.sin(phase)*strength
    approach = (1-np.cos(phase))*.5*strength
    vertical = np.sin(phase+.35)*strength
    yy,xx = np.mgrid[:h,:w].astype(np.float32)
    # Camera movement is shared by all planes, weighted by their depth.
    common = cv2.getRotationMatrix2D((w*.5,h*.5), .05*lateral,1.015+.004*approach)
    common[:,2] += [-1.2*lateral,.45*vertical]
    frame = cv2.warpAffine(bg.astype(np.float32), common,(w,h),flags=cv2.INTER_CUBIC,borderMode=cv2.BORDER_REFLECT_101)
    for alpha,dx,dy,scale,tilt,is_ship in [
        (p,-4.5*lateral,1.3*vertical,1.015+.010*approach,.06*lateral,False),
        (a,-21*lateral,4.4*vertical,1.015+.045*approach,.13*lateral,True),
    ]:
        cx,cy = (w*.5,h*.5) if not is_ship else (600,320)
        matrix = cv2.getRotationMatrix2D((cx,cy),tilt,scale)
        matrix[:,2] += [dx,dy]
        inverse = cv2.invertAffineTransform(matrix).astype(np.float32)
        mx = inverse[0,0]*xx+inverse[0,1]*yy+inverse[0,2]
        my = inverse[1,0]*xx+inverse[1,1]*yy+inverse[1,2]
        if is_ship:
            # A small depth-dependent perspective change within the otherwise
            # rigid hull; much smaller than its whole-layer translation.
            sample = cv2.remap(relief,mx,my,cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE)
            mx -= 7.0*lateral*sample
            my -= 1.3*vertical*sample
        packed = np.dstack([rgb.astype(np.float32)*alpha[...,None],alpha])
        shifted = cv2.remap(packed,mx,my,cv2.INTER_CUBIC,borderMode=cv2.BORDER_CONSTANT)
        opacity = np.clip(shifted[...,3:4],0,1)
        frame = frame*(1-opacity)+np.clip(shifted[...,:3],0,255)
    native = np.clip(frame,0,255).astype(np.uint8)
    return cv2.resize(native,(1920,1080),interpolation=cv2.INTER_LANCZOS4)


def render(strength=1.0, draft=False):
    import imageio_ffmpeg
    cv2.setNumThreads(6)
    data = dict(np.load(OUTPUT / "layers.npz"))
    fps = 24 if draft else FPS
    suffix = "draft" if draft else "1080p60"
    target = OUTPUT / f"ship_parallax_{suffix}.mp4"
    ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
    command = [ffmpeg,"-hide_banner","-loglevel","error","-y","-f","rawvideo",
               "-vcodec","rawvideo","-pix_fmt","rgb24","-s","1920x1080",
               "-r",str(fps),"-i","-","-an","-c:v","libx264","-preset","fast",
               "-crf","18","-pix_fmt","yuv420p","-movflags","+faststart",str(target)]
    start=time.perf_counter()
    with subprocess.Popen(command,stdin=subprocess.PIPE) as pipe:
        for i in range(fps*DURATION):
            frame = render_frame(data,i/fps,strength)
            pipe.stdin.write(frame.tobytes())
            if i%(fps*2)==0:
                print(f"Rendered {i}/{fps*DURATION} frames",flush=True)
        pipe.stdin.close()
        if pipe.wait():
            raise RuntimeError("FFmpeg encoding failed")
    elapsed=time.perf_counter()-start
    print(f"Exported {target.name} in {elapsed:.2f}s",flush=True)
    metadata=json.loads((OUTPUT/"metadata.json").read_text(encoding="utf-8"))
    metadata.update({"export":target.name,"duration":DURATION,"fps":fps,
                     "render_seconds":elapsed,"size":[1920,1080],"audio":False,
                     "strength":strength,"camera":"closed analytical depth-weighted path"})
    (OUTPUT/"metadata.json").write_text(json.dumps(metadata,indent=2),encoding="utf-8")


def inspect_export():
    video = OUTPUT / "ship_parallax_1080p60.mp4"
    cap=cv2.VideoCapture(str(video))
    count=int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    fps=cap.get(cv2.CAP_PROP_FPS)
    panels=[]
    first=last=None
    decoded=0
    pick={0,60,150,300,450,599}
    while True:
        ok,bgr=cap.read()
        if not ok:
            break
        if decoded==0: first=bgr.copy()
        last=bgr
        if decoded in pick:
            panel=cv2.resize(bgr,(640,360),interpolation=cv2.INTER_AREA)
            cv2.putText(panel,f"{decoded/fps:.2f} s",(16,28),cv2.FONT_HERSHEY_SIMPLEX,.6,(210,220,220),1,cv2.LINE_AA)
            panels.append(panel)
        decoded+=1
    cap.release()
    if len(panels)==6:
        cv2.imwrite(str(OUTPUT/"decoded_contact_sheet.jpg"),np.vstack([np.hstack(panels[:3]),np.hstack(panels[3:])]))
    report={"frames_reported":count,"frames_decoded":decoded,"fps":fps,
            "expected_frames":FPS*DURATION,"loop_first_last_mean_abs_difference":float(np.abs(first.astype(float)-last).mean()),
            "all_frames_decoded":decoded==FPS*DURATION}
    (OUTPUT/"export_check.json").write_text(json.dumps(report,indent=2),encoding="utf-8")
    print(json.dumps(report,indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--prepare", action="store_true")
    parser.add_argument("--layers", action="store_true")
    parser.add_argument("--render", action="store_true")
    parser.add_argument("--draft", action="store_true")
    parser.add_argument("--inspect", action="store_true")
    parser.add_argument("--strength", type=float,default=1)
    args = parser.parse_args()
    if args.prepare:
        prepare()
    if args.layers:
        layers()
    if args.render:
        render(args.strength,args.draft)
    if args.inspect:
        inspect_export()
