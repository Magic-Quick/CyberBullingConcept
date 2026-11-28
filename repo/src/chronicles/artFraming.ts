import framing from '../../../media/visual/generated/Gui/framing/framing.json';
import type { Asset } from './model';
import type { PortraitComposition } from './depthGeometry';

interface ArtFraming { source?:string; sourceSHA256?:string; position:number[]; strength?:number; zoom?:number; motion?:'drift'; narrationPace?:number; safeY?:number[]; portrait?:PortraitComposition; fit?:string; }
const normalize=(key:string)=>key.replace(/\\/g,'/').replace(/^\.\//,'').toLowerCase();
const entries=new Map<string,ArtFraming>();
for(const entry of framing.artworks)for(const key of entry.keys)entries.set(normalize(key),{...entry,motion:entry.motion==='drift'?'drift':undefined});

/** Shared color/depth replacement; keeps every existing montage reference intact. */
export function artFraming(asset:Asset|undefined):ArtFraming|undefined {
  const key=asset?.key??asset?.path;
  return key?entries.get(normalize(key)):undefined;
}
