"""Build local depth maps for every production illustration, with resumable hashes."""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import time

import cv2
import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_OUT = ROOT / "media/visual/generated/Gui/depth-parallax"
MODEL = "depth-anything/Depth-Anything-V2-Small-hf"
CACHE = ROOT / "scratch/parallax-model-cache"
VERSION = "depth-v2-small-bilateral-768-v1"


def publish_atomic(source: Path, target: Path):
    """Windows file watchers can briefly hold either JSON file open."""
    for attempt in range(50):
        try:
            source.replace(target)
            return
        except PermissionError:
            if attempt==49:raise
            time.sleep(.1)


def inventory(project_path: Path):
    text = project_path.read_text(encoding="utf-8-sig")
    fence = chr(96)*3
    match = re.search(r"^"+fence+r"chronicles-config\s*\n([\s\S]*?)^"+fence,text,re.M)
    if not match:
        raise ValueError("Missing chronicles-config")
    project = json.loads(match[1])
    assets = {a["id"]:a for a in project["assets"]}
    framing_path=ROOT/'media/visual/generated/Gui/framing/framing.json'
    framing={}
    if framing_path.exists():
        for entry in json.loads(framing_path.read_text(encoding='utf-8'))['artworks']:
            for key in entry['keys']:
                framing[key.replace('\\','/').lower()]=entry
    used = {c["assetId"] for c in project["clips"] if c.get("kind")=="frame" and c.get("enabled") is not False and c.get("assetId")}
    roots = [ROOT/"repo/src/assets/fin",ROOT/"repo/src/assets/images",ROOT/"repo/src/assets/avatars"]
    by_key = {}
    for base in roots:
        for path in sorted(base.rglob("*")):
            if path.suffix.lower() in {".png",".webp",".jpg",".jpeg"} and path.is_file():
                by_key[path.stem.lower()] = path
    records = {}
    missing = []
    for aid in sorted(used):
        asset=assets[aid]
        adjustment=framing.get((asset.get('key') or asset.get('path','')).replace('\\','/').lower(),{})
        path = ROOT/adjustment['source'] if adjustment.get('source') else ROOT/asset["path"] if asset.get("path") else by_key.get(asset.get("key","").lower())
        if not path or not path.is_file():
            missing.append(aid);continue
        key = asset.get("key") or asset.get("path")
        records[key] = {"source":str(path.resolve().relative_to(ROOT)).replace("\\","/"),"key":asset.get("key"),"path":asset.get("path"),"assetIds":[aid],"active":True}
        if adjustment.get('strength') is not None:records[key]['strength']=adjustment['strength']
    # Cover all approved art as well as the currently scheduled frames. UI, logos,
    # avatars and Slack are intentionally outside this production-art inventory.
    fin=ROOT/"media/visual/generated/Fin"
    for base in sorted(fin.iterdir()):
        if not base.is_dir() or any(s in base.name.lower() for s in ["slack","avatar","sound","music","logo","gui"]):
            continue
        for path in sorted(base.rglob("*")):
            if path.is_file() and path.suffix.lower() in {".png",".jpg",".jpeg",".webp"}:
                key=path.stem
                if key not in records:
                    records[key]={"source":str(path.relative_to(ROOT)).replace("\\","/"),"key":key,"assetIds":[],"active":False}
    return list(records.values()),missing


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--project",type=Path,default=ROOT/"repo/src/chronicles/default-project.md")
    parser.add_argument("--out",type=Path,default=DEFAULT_OUT)
    parser.add_argument("--inventory",action="store_true")
    args=parser.parse_args()
    target=args.out.resolve()
    if not target.is_relative_to(ROOT) or "fin" in {p.lower() for p in target.parts}:
        raise ValueError("Output must be in the project, outside Fin")
    target.mkdir(parents=True,exist_ok=True)
    records,missing=inventory(args.project)
    if missing:
        raise ValueError("Unresolved frame assets: "+", ".join(missing))
    print(json.dumps({"artworks":len(records),"active_frame_assets":sum(x["active"] for x in records)},ensure_ascii=False),flush=True)
    if args.inventory:
        (target/"inventory.json").write_text(json.dumps(records,ensure_ascii=False,indent=2),encoding="utf-8")
        return
    os.environ.setdefault("HF_HOME",str(CACHE))
    os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING","1")
    os.environ.setdefault("HF_HUB_DISABLE_XET","1")
    import torch
    from transformers import AutoModelForDepthEstimation
    torch.set_num_threads(min(8,os.cpu_count() or 4))
    old_path=target/"manifest.json"
    old={x["source"]:x for x in json.loads(old_path.read_text(encoding="utf-8")).get("images",[])} if old_path.exists() else {}
    progress_path=target/'manifest.progress.json'
    if progress_path.exists():
        old.update({x['source']:x for x in json.loads(progress_path.read_text(encoding='utf-8')).get('images',[])})
    model=None
    completed=[]
    hashes={}
    start=time.perf_counter()
    for index,record in enumerate(records):
        path=ROOT/record["source"]
        sha=hashlib.sha256(path.read_bytes()).hexdigest()
        digest=hashlib.sha256((sha+VERSION).encode()).hexdigest()[:20]
        name=digest+".png"
        previous=old.get(record["source"])
        reused=bool(previous and previous.get("sourceSHA256")==sha and previous.get("version")==VERSION and (target/previous["depth"]).exists())
        rgb=Image.open(path).convert("RGB")
        elapsed=0
        if sha in hashes:
            name=hashes[sha]
            reused=True
        elif reused:
            name=previous["depth"]
        else:
            if model is None:
                print("Loading cached local model once",flush=True)
                model=AutoModelForDepthEstimation.from_pretrained(MODEL,cache_dir=str(CACHE),local_files_only=True).eval()
            scale=518/min(rgb.size)
            size=tuple(round(d*scale/14)*14 for d in rgb.size)
            pixels=np.asarray(rgb.resize(size,Image.Resampling.BICUBIC),np.float32)/255
            pixels=(pixels-np.array([.485,.456,.406],np.float32))/np.array([.229,.224,.225],np.float32)
            before=time.perf_counter()
            with torch.inference_mode():
                depth=model(pixel_values=torch.from_numpy(pixels.transpose(2,0,1).copy()).unsqueeze(0)).predicted_depth[0].numpy()
            elapsed=time.perf_counter()-before
            lo,hi=np.percentile(depth,[1,99])
            depth=np.clip((depth-lo)/max(hi-lo,1e-6),0,1).astype(np.float32)
            depth=cv2.bilateralFilter(depth,7,.055,4)
            width=min(768,rgb.width)
            height=round(width*rgb.height/rgb.width)
            depth=cv2.resize(depth,(width,height),interpolation=cv2.INTER_CUBIC)
            if any(k in path.stem.lower() for k in ["ship_cistam","ark_ship_exterior"]):
                corrected=ROOT/"media/visual/generated/Parallax/ship_depth_test_20261119/depth_corrected_16bit.png"
                if corrected.exists():
                    clean=np.asarray(Image.open(corrected),np.float32)/65535
                    depth=cv2.resize(clean,(width,height),interpolation=cv2.INTER_LINEAR)
            Image.fromarray(np.rint(np.clip(depth,0,1)*255).astype(np.uint8)).save(target/name,optimize=True)
        hashes[sha]=name
        # All art receives a map. Portraits and technical/fine-detail scenes use a
        # more conservative range; the live renderer can still override it.
        lower=record["source"].lower()
        strength=record.get('strength',.018)
        if "team_fin" in lower or "portrait" in lower or "neutral" in lower:
            strength=.012
        if any(x in lower for x in ["macro","eyes","microchip","coffee","terminal","scoreboard"]):
            strength=.010
        if any(x in lower for x in ["ship_cistam","ark_ship_exterior"]):
            strength=.012
        record.update({"sourceSHA256":sha,"version":VERSION,"depth":name,"width":rgb.width,"height":rgb.height,"strength":strength,"depthBytes":(target/name).stat().st_size,"inferenceSeconds":round(elapsed,3)})
        completed.append(record)
        report={"version":VERSION,"model":MODEL,"license":"Apache-2.0","paidApiCalls":0,"images":completed,"elapsedSeconds":round(time.perf_counter()-start,2)}
        temp=target/"manifest.pending.json"
        temp.write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding="utf-8")
        publish_atomic(temp,progress_path)
        print(f"{index+1}/{len(records)} {'cached' if reused else 'inferred'} {path.name} {elapsed:.2f}s",flush=True)
    # Publish only a complete inventory. Vite/Windows may briefly hold the imported
    # JSON open; retry the atomic replacement without exposing a partial manifest.
    publish_atomic(progress_path,old_path)
    print(json.dumps({"completed":len(completed),"unique_maps":len(set(x["depth"] for x in completed)),"depth_bytes":sum((target/n).stat().st_size for n in set(x["depth"] for x in completed)),"seconds":time.perf_counter()-start}),flush=True)


if __name__=="__main__":
    main()
