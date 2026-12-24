export interface FlatView{cover:[number,number];span:number[];center:number[];}
/** What `object-fit` and `object-position` would show, in the same terms as the depth camera. */
export function plainView(imageAspect:number,viewAspect:number,position:number[]=[.5,.5],contain=false):FlatView{
  const wide=viewAspect>imageAspect;
  const cover:[number,number]=contain?(wide?[viewAspect/imageAspect,1]:[1,imageAspect/viewAspect]):(wide?[1,imageAspect/viewAspect]:[viewAspect/imageAspect,1]);
  return {cover,span:[...cover],center:cover.map((size,i)=>size/2+(1-size)*(position[i]??.5))};
}
/** Enlarges and shifts a plain view; the move never reaches past what the plain view shows. */
export function movedView(view:FlatView,move:{zoom:number;panX:number;panY:number}):FlatView{
  return {cover:view.cover,span:view.cover.map(size=>size/move.zoom),
    center:view.center.map((value,i)=>value+(i?move.panY:move.panX)*view.cover[i])};
}
/** Pixel placement of the whole picture so that `span` around `center` fills a width × height box. */
export function flatTransform(view:FlatView,width:number,height:number):{width:number;height:number;x:number;y:number;scale:number}{
  const scale=view.cover[0]/view.span[0];
  return {width:width/view.cover[0],height:height/view.cover[1],scale,
    x:width/2-view.center[0]*width/view.span[0],y:height/2-view.center[1]*height/view.span[1]};
}

/** The same film frame without relief: an ordinary picture moved by the browser's compositor. */
export class FlatPicture{
  readonly element=document.createElement('div');
  source='';
  private image?:HTMLImageElement;
  private css='';private size='';private move='';
  constructor(){this.element.className='chronicles-frame chronicles-flat-frame';this.element.hidden=true;this.element.setAttribute('aria-hidden','true');}
  get aspect():number{return this.image?.naturalWidth&&this.image.naturalHeight?this.image.naturalWidth/this.image.naturalHeight:16/9;}
  /** Swaps to an already decoded picture; the browser paints both changes in one frame. */
  show(url:string,image:HTMLImageElement):void{
    if(this.source===url&&this.image===image)return;
    image.className='chronicles-flat-image';image.alt='';image.decoding='sync';
    this.element.replaceChildren(image);this.image=image;this.source=url;this.size='';this.move='';
  }
  place(css:string,view:FlatView,width:number,height:number,letterbox:boolean):void{
    const style=css+';overflow:hidden;'+(letterbox?'background:#050506;':'');
    if(this.css!==style){this.element.style.cssText=style;this.css=style;}
    const image=this.image;if(!image)return;
    const t=flatTransform(view,width,height),size=`${t.width.toFixed(2)}|${t.height.toFixed(2)}`;
    if(this.size!==size){image.style.width=t.width.toFixed(2)+'px';image.style.height=t.height.toFixed(2)+'px';this.size=size;}
    const move=`translate(${t.x.toFixed(3)}px,${t.y.toFixed(3)}px) scale(${t.scale.toFixed(5)})`;
    if(this.move!==move){image.style.transform=move;this.move=move;}
  }
  clear():void{this.element.hidden=true;this.element.replaceChildren();this.image=undefined;this.source='';}
}
