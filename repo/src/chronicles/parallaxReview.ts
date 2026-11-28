import manifest from '../../../media/visual/generated/Gui/depth-parallax/manifest.json';
import text from './default-project.md?raw';
import { parseProject } from './markdown';
import { frameAssetUrl as assetUrl } from './assets';
import { getImageUrl } from '../assetsManager';
import { depthProfile } from './parallaxAssets';
import { DepthParallax } from './DepthParallax';

const project=parseProject(text).project,images=manifest.images;
const picture=document.querySelector<HTMLImageElement>('#picture')!;
const select=document.querySelector<HTMLSelectElement>('#frame')!;
const status=document.querySelector<HTMLElement>('#status')!;
const flat=document.querySelector<HTMLButtonElement>('#flat')!;
const renderer=new DepthParallax(picture);picture.after(renderer.canvas);
let index=0,disabled=false,running=false,shotStart=performance.now();
const motion=()=>({time:(performance.now()-shotStart)/1000,duration:48,seed:`review-${index}`});
for(const [i,image]of images.entries()){const option=new Option(`Кадр ${String(i+1).padStart(3,'0')}${image.active?' · фильм':''}`,String(i));select.add(option);}
function show(next:number){
  index=(next+images.length)%images.length;select.value=String(index);
  shotStart=performance.now();
  const entry=images[index],asset=project.assets.find(a=>new Set<string>(entry.assetIds).has(a.id));
  const key='key' in entry?entry.key:undefined,path='path' in entry?entry.path:undefined;
  const resource=asset??{id:'review',kind:'image' as const,key:typeof key==='string'?key:undefined,path:typeof path==='string'?path:undefined};
  const url=asset?assetUrl(project,asset.id):resource.key?getImageUrl(resource.key):undefined;
  picture.src=url??'';renderer.setSource(url,depthProfile(resource));
  status.textContent=`Кадр ${index+1}/${images.length} · загрузка карты`;
}
select.onchange=()=>show(Number(select.value));
document.querySelector('#previous')!.addEventListener('click',()=>show(index-1));
document.querySelector('#next')!.addEventListener('click',()=>show(index+1));
flat.onclick=()=>{disabled=!disabled;flat.setAttribute('aria-pressed',String(disabled));};
function tick(){
  renderer.render(disabled,false,motion());
  if(!running)status.textContent=`Кадр ${index+1}/${images.length} · ${renderer.canvas.dataset.depthState??'static'} · камера ${renderer.canvas.dataset.camera??'0,0'}`;
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);show(0);

document.querySelector('#run')!.addEventListener('click',async()=>{
  if(running)return;running=true;disabled=false;flat.setAttribute('aria-pressed','false');
  const results:{index:number;ok:boolean;state:string;error:number;average?:number}[]=[];
  const contact=document.createElement('canvas');contact.width=6*256;contact.height=Math.ceil(images.length/6)*160;
  const context=contact.getContext('2d')!;context.fillStyle='#080e0c';context.fillRect(0,0,contact.width,contact.height);
  for(let i=0;i<images.length;i++){
    show(i);const expected=picture.getAttribute('src'),start=performance.now();
    await new Promise<void>(resolve=>{
      const check=()=>{
        renderer.render(false,false,motion());
        if(renderer.canvas.dataset.depthState==='ready'&&renderer.canvas.dataset.depthSource===expected||performance.now()-start>12000)resolve();
        else requestAnimationFrame(check);
      };check();
    });
    const gl=renderer.canvas.getContext('webgl2'),state=renderer.canvas.dataset.depthState??'missing';
    const error=gl?.getError()??-1,ok=state==='ready'&&renderer.canvas.dataset.depthSource===expected&&error===0;
    const x=i%6*256,y=Math.floor(i/6)*160;
    let average:number|undefined;
    if(ok){
      context.drawImage(renderer.canvas,x,y,256,144);
      const sample=context.getImageData(x,y,256,144).data;let sum=0;
      for(let n=0;n<sample.length;n+=4)sum+=sample[n]+sample[n+1]+sample[n+2];
      average=sum/(256*144*3);
    }
    context.fillStyle=ok?'#b2dfba':'#ff9d8f';context.font='11px sans-serif';context.fillText(`Кадр ${i+1}: ${ok?'GPU OK':state}`,x+6,y+156);
    results.push({index:i+1,ok:ok&&(average??0)>.1,state,error,average});
    status.textContent=`Проверено ${i+1}/${images.length}; ошибок ${results.filter(r=>!r.ok).length}`;
  }
  running=false;
  const report={images:images.length,passed:results.filter(r=>r.ok).length,failed:results.filter(r=>!r.ok),gpu:renderer.canvas.dataset.gpu,results};
  document.querySelector('#result')!.textContent=JSON.stringify(report,null,2);
  status.textContent=`Проверка завершена: ${report.passed}/${images.length} GPU-кадров`;
  const image=document.querySelector<HTMLImageElement>('#contact')!;image.src=contact.toDataURL('image/png');image.hidden=false;
  const download=document.querySelector<HTMLAnchorElement>('#download')!;download.href=image.src;download.hidden=false;
  show(0);
});
