import manifest from '../../../media/visual/generated/Gui/depth-parallax/manifest.json';
import type { Asset } from './model';
import { artFraming } from './artFraming';
import type { PortraitComposition } from './depthGeometry';

export interface DepthLayer { colorUrl:string; depthUrl:string; strength:number; width:number; height:number; }
export interface DepthProfile { depthUrl:string; strength:number; width:number; height:number; position?:number[]; sourceSHA256?:string; fit?:string; zoom?:number; motion?:'drift'|'screamer'; narrationPace?:number; safeY?:number[]; portrait?:PortraitComposition; flight?:'ship'; background?:DepthLayer; foreground?:DepthLayer; }
const maps=import.meta.glob('../../../media/visual/generated/Gui/depth-parallax/*.png',{eager:true,query:'?url',import:'default'}) as Record<string,string>;
const urls=new Map(Object.entries(maps).map(([path,url])=>[path.split('/').pop()!,url]));
const shipFlightMaps=import.meta.glob('../../../media/visual/generated/Gui/ship-flight/*.png',{eager:true,query:'?url',import:'default'}) as Record<string,string>;
const shipUrls=new Map(Object.entries(shipFlightMaps).map(([path,url])=>[path.split('/').pop()!,url]));
const profiles=new Map<string,DepthProfile>();
for(const image of manifest.images){
  const depthUrl=urls.get(image.depth);if(!depthUrl)continue;
  const profile:DepthProfile={depthUrl,strength:image.strength,width:image.width,height:image.height,sourceSHA256:image.sourceSHA256};
  const keys=[image.key,'path' in image?image.path:undefined,image.source];
  for(const key of keys)if(typeof key==='string')profiles.set(key.replace(/\\/g,'/').toLowerCase(),profile);
}
const SYMMETRIC_WIDE_KEYS = [
  'retro_film_ai_lord_throne_room_grand_eyes_v6',
  'retro_film_openspace_ventilation_gemini_v1',
  'retro_film_act2_dashboard_altar_crypt_gemini_v1',
  'retro_film_airlock_gatekeeper_gemini_v1',
  'retro_film_playrium_trap_conveyor_v1',
  'retro_film_clientarch_billionaires_space_freeze_gemini_v10',
  'retro_film_coders_openspace_desiccated_corpse_v13',
  'retro_film_openspace_microwave_fish_smell_gpt_v1',
  'retro_film_warp_daemon_polishing_spirit_v4',
  'retro_film_server_mold_human_teeth_2',
  'ai_lord_concert_arena_wide',
  'new_year_2027/graphics/throne',
];
export function depthProfile(asset:Asset|undefined):DepthProfile|undefined {
  const key=asset?.key??asset?.path;
  const normalized=key?.replace(/\\/g,'/').toLowerCase();
  const stem=normalized?.split('/').pop()?.replace(/\.[^.]+$/,'');
  // Frames recompressed to WebP keep the depth map that was made from their PNG.
  const profile=normalized?(profiles.get(normalized)??profiles.get(normalized.replace(/\.webp$/,'.png'))??(stem?profiles.get(stem):undefined)):undefined;
  const framed=artFraming(asset);
  // A newly edited color must never be paired with depth from the previous image.
  if(framed?.sourceSHA256&&profile?.sourceSHA256!==framed.sourceSHA256)return undefined;
  if(!profile)return undefined;
  const result:DepthProfile={...profile,strength:framed?.strength??profile.strength,position:framed?.position,fit:framed?.fit,zoom:framed?.zoom,motion:framed?.motion,narrationPace:framed?.narrationPace,safeY:framed?.safeY,portrait:framed?.portrait};
  if(normalized?.includes('kovcheg_ark_ship_exterior_cistam')){
    const bgColor=shipUrls.get('kovcheg_space_bg.png'),bgDepth=shipUrls.get('kovcheg_space_bg_depth.png');
    const fgColor=shipUrls.get('kovcheg_ship_fg.png'),fgDepth=shipUrls.get('kovcheg_ship_fg_depth.png');
    if(bgColor&&bgDepth&&fgColor&&fgDepth){
      result.flight='ship';
      result.background={colorUrl:bgColor,depthUrl:bgDepth,strength:.010,width:1536,height:576};
      result.foreground={colorUrl:fgColor,depthUrl:fgDepth,strength:.015,width:1024,height:576};
    }
  }
  if(normalized?.includes('retro_horror_film_mickey_biovat_slime_gpt_v8')){
    result.motion='screamer';
  } else if (normalized && SYMMETRIC_WIDE_KEYS.some(k => normalized.includes(k))) {
    result.strength = Math.min(result.strength, 0.008);
  }
  return result;
}
