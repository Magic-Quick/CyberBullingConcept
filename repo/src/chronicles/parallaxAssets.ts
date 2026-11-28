import manifest from '../../../media/visual/generated/Gui/depth-parallax/manifest.json';
import type { Asset } from './model';
import { artFraming } from './artFraming';
import type { PortraitComposition } from './depthGeometry';

export interface DepthProfile { depthUrl:string; strength:number; width:number; height:number; position?:number[]; sourceSHA256?:string; fit?:string; zoom?:number; motion?:'drift'; narrationPace?:number; safeY?:number[]; portrait?:PortraitComposition; }
const maps=import.meta.glob('../../../media/visual/generated/Gui/depth-parallax/*.png',{eager:true,query:'?url',import:'default'}) as Record<string,string>;
const urls=new Map(Object.entries(maps).map(([path,url])=>[path.split('/').pop()!,url]));
const profiles=new Map<string,DepthProfile>();
for(const image of manifest.images){
  const depthUrl=urls.get(image.depth);if(!depthUrl)continue;
  const profile={depthUrl,strength:image.strength,width:image.width,height:image.height,sourceSHA256:image.sourceSHA256};
  const keys=[image.key,'path' in image?image.path:undefined,image.source];
  for(const key of keys)if(typeof key==='string')profiles.set(key.replace(/\\/g,'/').toLowerCase(),profile);
}
export function depthProfile(asset:Asset|undefined):DepthProfile|undefined {
  const key=asset?.key??asset?.path;
  const profile=key?profiles.get(key.replace(/\\/g,'/').toLowerCase()):undefined;
  const framed=artFraming(asset);
  // A newly edited color must never be paired with depth from the previous image.
  if(framed?.sourceSHA256&&profile?.sourceSHA256!==framed.sourceSHA256)return undefined;
  return profile?{...profile,strength:framed?.strength??profile.strength,position:framed?.position,fit:framed?.fit,zoom:framed?.zoom,motion:framed?.motion,narrationPace:framed?.narrationPace,safeY:framed?.safeY,portrait:framed?.portrait}:undefined;
}
