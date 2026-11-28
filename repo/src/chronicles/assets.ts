import { getAudioUrl, getImageUrl } from '../assetsManager';
import type { Project } from './model';
import { artFraming } from './artFraming';

const files=import.meta.glob('../../../media/interactive/**/*.{mp3,wav,png,jpg,jpeg,webp,svg}', {query:'?url',import:'default',eager:true}) as Record<string,string>;
const videos=import.meta.glob('../../../media/interactive/**/*.{mp4,webm}', {query:'?url',import:'default',eager:true}) as Record<string,string>;
const gui=import.meta.glob('../../../media/visual/generated/Gui/**/*.{png,jpg,jpeg,webp,svg}', {query:'?url',import:'default',eager:true}) as Record<string,string>;
const byPath=new Map<string,string>();
for(const [path,url] of Object.entries({...files,...videos,...gui}))byPath.set(path.replace(/^\.\.\/\.\.\/\.\.\//,''),url);
export function assetUrl(project: Project, id: string): string|undefined {
  const a=project.assets.find(a=>a.id===id);if(!a)return undefined;
  if(a.key)return a.kind==='audio'?getAudioUrl(a.key):getImageUrl(a.key);
  if(!a.path)return undefined;
  return byPath.get(a.path.replace(/\\/g,'/').replace(/^\.\//,''));
}
/** Wide background compositions apply to film frames; avatars keep their source. */
export function frameAssetUrl(project:Project,id:string):string|undefined {
  const framed=artFraming(project.assets.find(a=>a.id===id))?.source;
  return framed?byPath.get(framed):assetUrl(project,id);
}
