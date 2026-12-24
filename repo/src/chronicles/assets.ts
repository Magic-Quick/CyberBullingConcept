import { getAudioUrl, getImageUrl } from '../assetsManager';
import type { Project } from './model';
import { artFraming } from './artFraming';

const files=import.meta.glob('../../../media/interactive/**/*.{mp3,wav,png,jpg,jpeg,webp,svg}', {query:'?url',import:'default',eager:true}) as Record<string,string>;
const videos=import.meta.glob('../../../media/interactive/**/*.{mp4,webm}', {query:'?url',import:'default',eager:true}) as Record<string,string>;
const gui=import.meta.glob('../../../media/visual/generated/Gui/**/*.{png,jpg,jpeg,webp,svg}', {query:'?url',import:'default',eager:true}) as Record<string,string>;
const byPath=new Map<string,string>();
for(const [path,url] of Object.entries({...files,...videos,...gui}))byPath.set(path.replace(/^\.\.\/\.\.\/\.\.\//,''),url);
// Only the same-origin presenter tab owns the optional rehearsal cache.
function prepared(url:string|undefined):string|undefined {
  if(!url||typeof window==='undefined'||window.parent===window)return url;
  try {
    const cache=(window.parent as Window & {oscarMedia?:Map<string,string>}).oscarMedia;
    return cache?.get(new URL(url,document.baseURI).href)??url;
  }catch{return url;}
}
export function assetUrl(project: Project, id:string):string|undefined{
  return prepared(originalUrl(project,id));
}
function originalUrl(project: Project, id: string): string|undefined {
  const a=project.assets.find(a=>a.id===id);if(!a)return undefined;
  if(a.key)return a.kind==='audio'?getAudioUrl(a.key):getImageUrl(a.key);
  if(!a.path)return undefined;
  return byPath.get(a.path.replace(/\\/g,'/').replace(/^\.\//,''));
}
/** Wide background compositions apply to film frames; avatars keep their source. */
export function frameAssetUrl(project:Project,id:string):string|undefined {
  const framed=artFraming(project.assets.find(a=>a.id===id))?.source;
  return framed?prepared(byPath.get(framed)):assetUrl(project,id);
}
