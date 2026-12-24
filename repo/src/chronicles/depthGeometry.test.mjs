import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import ts from 'typescript';
const code=ts.transpileModule(await readFile(new URL('./depthGeometry.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext}}).outputText;
const {depthCover,depthViewport,depthFramingZoom,depthPointer,depthEase,depthMotion,shipFlightMotion,depthControlBlend,stillMotion,DEPTH_ORBIT_SECONDS}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));

test('art-directed framing keeps full ray footprints inside the image at camera limits',()=>{
  for(const image of [1,1.5,16/9])for(const view of [9/16,1,16/9,2535/1165,2.4])
  for(const position of [[.5,.5],[.5,.12],[0,0],[1,1]])for(const sign of [-1,1]){
    const strength=.018;
    const {cover,span,center}=depthViewport(image,view,strength,1.047,sign*.007,sign*.007,position);
    assert.ok(Math.abs(image*span[0]/span[1]-view)<1e-10);
    for(const axis of [0,1]){
      const ray=strength*(axis===1?view:1)*cover[axis]*.5;
      assert.ok(center[axis]-span[axis]/2-ray>=0,'near ray remains inside the texture');
      assert.ok(center[axis]+span[axis]/2+ray<=1,'far ray remains inside the texture');
    }
  }
});
test('a higher composition preserves crowns that a centred ultrawide crop would cut',()=>{
  const args=[16/9,2535/1165,.012,1.047,0,0];
  const centred=depthViewport(...args),portrait=depthViewport(...args,[.5,.14]);
  const top=layout=>layout.center[1]-layout.span[1]/2;
  assert.ok(top(centred)>.1);
  assert.ok(top(portrait)<.05);
  assert.equal(centred.span[1],portrait.span[1],'the image scale stays unchanged');
});
test('portrait fitting keeps both edges and multiple subjects visible through the camera move',()=>{
  for(const image of [1.5,16/9])for(const view of [9/16,414/896])for(const zoom of [1.012,1.047]){
    const {span,center}=depthViewport(image,view,.018,zoom,.007,-.007,[.5,.14],true);
    assert.ok(Math.abs(image*span[0]/span[1]-view)<1e-10);
    for(const axis of [0,1]){
      assert.ok(center[axis]-span[axis]/2<0,'the complete image fits inside the viewport');
      assert.ok(center[axis]+span[axis]/2>1,'both original edges have camera headroom');
    }
  }
});

test('depth cover matches existing object-fit cover without exposing outside pixels',()=>{
  for(const image of [2/3,1,3/2,16/9,2.4])for(const view of [414/896,1,16/9,2.4]){
    const [x,y]=depthCover(image,view);
    assert.ok(x>0&&x<=1&&y>0&&y<=1);
    assert.ok(Math.abs(image*x/y-view)<1e-10);
    assert.ok(x===1||y===1);
  }
});
test('cursor stays bounded on stage edges and returns an exact centre',()=>{
  assert.deepEqual(depthPointer(600,350,100,50,1000,600),[0,0]);
  assert.deepEqual(depthPointer(-500,900,100,50,1000,600),[-1,1]);
});
test('camera smoothing is frame-rate independent and settles without overshoot',()=>{
  const advance=fps=>{let x=0;for(let i=0;i<fps;i++)x=depthEase(x,1,1/fps);return x;};
  assert.ok(Math.abs(advance(30)-advance(144))<1e-6);
  assert.ok(advance(60)>0&&advance(60)<1);
  assert.equal(depthEase(.99999,1,1/60),1);
  assert.equal(depthEase(0,1,0),0);
});
test('automatic shots travel between opposite limits with restrained scale and pan',()=>{
  const start=depthMotion({time:0,duration:14,seed:'frame-one'}),end=depthMotion({time:14,duration:14,seed:'frame-one'});
  assert.ok(Math.abs(start.x+end.x)<1e-10&&Math.abs(start.y+end.y)<1e-10);
  assert.ok(Math.hypot(start.x,start.y)>.5);
  assert.ok(Math.abs(start.zoom-end.zoom)>.03);
  for(let time=0;time<=14;time+=.5){
    const point=depthMotion({time,duration:14,seed:'frame-one'});
    assert.ok(point.zoom>=1.01&&point.zoom<=1.05);
    assert.ok(Math.abs(point.panX)<.01&&Math.abs(point.panY)<.01);
  }
});
test('shot directions vary, short inserts use full depth range, and seek is reproducible',()=>{
  const directions=new Set(Array.from({length:20},(_,i)=>{const p=depthMotion({time:0,duration:24,seed:`frame-${i}`});return `${Math.sign(p.x)},${Math.sign(p.y)}`;}));
  assert.ok(directions.size>=4);
  const shortStart=depthMotion({time:0,duration:3,seed:'same'}),shortEnd=depthMotion({time:3,duration:3,seed:'same'});
  assert.ok(Math.hypot(shortStart.x,shortStart.y)>1,'short insert reaches full depth amplitude');
  assert.ok(Math.abs(shortStart.x+shortEnd.x)<1e-10&&Math.abs(shortStart.y+shortEnd.y)<1e-10);
  const position=()=>depthMotion({time:12,duration:24,seed:'same'});
  assert.deepEqual(position(),position());
  assert.deepEqual(depthMotion({time:100,duration:14,seed:'same'}),depthMotion({time:14,duration:14,seed:'same'}));
});
test('long stills orbit through both axes with a seamless repeating scale and pan',()=>{
  const point=time=>depthMotion({time,duration:120,seed:'long-still'});
  const a=point(0),b=point(DEPTH_ORBIT_SECONDS),c=point(2*DEPTH_ORBIT_SECONDS);
  for(const field of ['x','y','zoom','panX','panY']){
    assert.ok(Math.abs(a[field]-b[field])<1e-12,field);
    assert.ok(Math.abs(a[field]-c[field])<1e-12,field);
  }
  const quarter=point(DEPTH_ORBIT_SECONDS/4),half=point(DEPTH_ORBIT_SECONDS/2);
  assert.ok(Math.hypot(a.x-quarter.x,a.y-quarter.y)>.5);
  assert.ok(Math.abs(a.x+half.x)<1e-12&&Math.abs(a.y+half.y)<1e-12);
  assert.notDeepEqual(point(100),point(101),'a long-held image never settles at an endpoint');
});
test('orbit velocity is continuous at its seam and position is seek-reproducible',()=>{
  const point=time=>depthMotion({time,duration:120,seed:'seam'}),h=.001;
  const before=point(DEPTH_ORBIT_SECONDS-h),seam=point(DEPTH_ORBIT_SECONDS),after=point(DEPTH_ORBIT_SECONDS+h);
  for(const field of ['x','y','zoom','panX','panY'])assert.ok(Math.abs((seam[field]-before[field])/h-(after[field]-seam[field])/h)<.0001,field);
  assert.deepEqual(point(1000),point(1000));
});
test('manual takeover and automatic return interpolate continuously at different rates',()=>{
  const manual=depthControlBlend(0,true,1/60),automatic=depthControlBlend(1,false,1/60);
  assert.ok(manual>0&&manual<.06,'manual control starts with less than six percent weight per frame');
  assert.ok(automatic>.95&&automatic<1);
  assert.ok(manual>1-automatic,'manual response is faster than automatic recovery');
  let blend=1;for(let i=0;i<120;i++)blend=depthControlBlend(blend,false,1/60);
  assert.ok(blend<.04&&blend>0);
  let takeover=0;for(let i=0;i<60;i++)takeover=depthControlBlend(takeover,true,1/60);
  assert.ok(takeover>.95&&takeover<1,'manual takeover blends for about one second');
});

test('close portraits travel visibly while keeping their chosen size around the middle of the move',()=>{
  const framing={zoom:1.5,motion:'drift'};
  const point=time=>depthMotion({time,duration:14,seed:'portrait'},framing);
  const first=point(0),last=point(14);
  assert.ok(Math.min(first.zoom,last.zoom)>=1.44&&Math.abs(last.zoom-first.zoom)>.1);
  assert.ok(Math.abs(last.panX-first.panX)>.05,'the image visibly travels sideways');
  assert.ok(Math.abs(last.panY-first.panY)<.005,'vertical movement remains restrained');
  assert.ok(Math.abs(first.x)<.7&&Math.abs(last.x)<.7,'depth warping stays gentle at a larger scale');
  const short=depthMotion({time:0,duration:3,seed:'portrait'},framing);
  assert.ok(Math.abs(short.panX)<Math.abs(first.panX)/2,'short cuts travel less while retaining visible motion');
  assert.deepEqual(point(7),point(7),'seeking uses the same film time');
  assert.equal(depthMotion({time:7,duration:14,seed:'cow'},{zoom:1}).zoom,1,'existing fixed compositions retain their scale');
});

test('long close portraits loop continuously without losing the closer composition',()=>{
  const point=time=>depthMotion({time,duration:120,seed:'portrait-long'},{zoom:1.48,motion:'drift'});
  const first=point(0),seam=point(DEPTH_ORBIT_SECONDS),h=.001;
  for(const field of ['x','y','zoom','panX','panY']){
    assert.ok(Math.abs(first[field]-seam[field])<1e-12,field);
    const before=point(DEPTH_ORBIT_SECONDS-h),after=point(DEPTH_ORBIT_SECONDS+h);
    assert.ok(Math.abs((seam[field]-before[field])/h-(after[field]-seam[field])/h)<.0001,field);
  }
  for(let time=0;time<DEPTH_ORBIT_SECONDS;time+=.25){
    const sample=point(time);
    assert.ok(sample.zoom>=1.48*.96&&sample.zoom<=1.48*1.04);
    assert.ok(Math.abs(sample.panX)<=.06/1.48&&Math.abs(sample.panY)<=.004/1.48);
    const viewport=depthViewport(16/9,2.4,.012,sample.zoom,sample.panX,sample.panY,[.48,.16]);
    for(const axis of [0,1]){
      const ray=.012*(axis===1?2.4:1)*viewport.cover[axis]*.5;
      assert.ok(viewport.center[axis]-viewport.span[axis]/2-ray>=0);
      assert.ok(viewport.center[axis]+viewport.span[axis]/2+ray<=1);
    }
  }
});

test('real three-second song cuts have visible screen travel and scale change from their first second',()=>{
  const framing={zoom:1.85,motion:'drift'};
  for(const duration of [3,5.6,12]){
    const point=time=>depthMotion({time,duration,seed:'song-frame'},framing);
    const start=point(0),end=point(duration),one=point(1);
    const project=p=>{
      const {span,center}=depthViewport(16/9,1280/588,.012,p.zoom,p.panX,p.panY,[.5,.5],false,undefined,{focus:[.522,.31],anchor:[.4,.26]});
      return (.522-center[0])/span[0]+.5;
    };
    assert.ok(Math.abs(project(end)-project(start))>.05,'a short shot travels at least five percent of the screen');
    assert.ok(Math.abs(project(one)-project(start))>.008,'the first second already moves visibly');
    assert.ok(Math.max(start.zoom,end.zoom)/Math.min(start.zoom,end.zoom)>1.035,'even a three-second shot changes scale');
  }
});

test('protected head and prop crops still change scale when their chosen base exceeds the safe ceiling',()=>{
  const safeY=[.265,.73],view=2.4,strength=.012,maxZoom=depthFramingZoom(16/9,view,strength,Infinity,safeY);
  for(const duration of [3,14,120]){
    const zooms=[];
    for(let time=0;time<=Math.min(duration,32);time+=.25){
      const p=depthMotion({time,duration,seed:'limited-portrait'},{zoom:1.45,motion:'drift',maxZoom});
      const zoom=depthFramingZoom(16/9,view,strength,p.zoom,safeY);zooms.push(zoom);
      assert.ok(zoom<=maxZoom+1e-10);
    }
    assert.ok(Math.max(...zooms)/Math.min(...zooms)>1.035,'the crop limit must not flatten the entire zoom animation');
  }
});

test('an off-center portrait anchor leaves room for actual travel at the image boundary',()=>{
  const safeY=[.3,.87],view=2.4,strength=.012;
  const maxZoom=depthFramingZoom(16/9,view,strength,Infinity,safeY);
  const project=time=>{
    const p=depthMotion({time,duration:3,seed:'cinematic-check'},{zoom:1.28,motion:'drift',maxZoom});
    const {center,span}=depthViewport(16/9,view,strength,p.zoom,p.panX,p.panY,[.5,.5],false,safeY,{focus:[.5,.39],anchor:[.4,.31]},p.panRangeX);
    return (.5-center[0])/span[0]+.5;
  };
  assert.ok(Math.abs(project(3)-project(0))>.03,'the boundary clamp must not swallow the planned screen travel');
});

test('narration slows portrait movement while preserving the approved song and Gorin reference',()=>{
  for(const duration of [3,10,14,32,120])for(const time of [0,1,3,8]){
    const input={time,duration,seed:'reference'},framing={zoom:1.5,motion:'drift'};
    const approved=depthMotion(input,framing),song=depthMotion({...input,pace:'song'},framing);
    assert.deepEqual(song,approved,'song motion is exactly unchanged');
    assert.deepEqual(depthMotion({...input,pace:'narration'},{...framing,narrationPace:1}),approved,'Gorin remains exactly at the approved pace');
    const narration=depthMotion({...input,pace:'narration'},framing);
    for(const field of ['panX','panY','x','y'])assert.ok(Math.abs(narration[field]-approved[field]*.6)<1e-12,field);
    assert.ok(Math.abs(narration.zoom-1.5)<=Math.abs(approved.zoom-1.5)*.600001+1e-12,'narrative scale movement is calmer too');
  }
});

test('wide close crops keep both a head and the protected story prop inside the moving viewport',()=>{
  for(const safeY of [[.19,.75],[.18,.87],[.2,.57]])for(const view of [16/9,1280/588,2.4])for(const pan of [-.028,.028]){
    const strength=.012,zoom=depthFramingZoom(16/9,view,strength,1.6,safeY);
    const {cover,span,center}=depthViewport(16/9,view,strength,zoom,pan,.0015,[.5,.16],false,safeY);
    const ray=strength*view*cover[1]*.5;
    assert.ok(center[1]-span[1]/2+ray<safeY[0],'the top of the head is inside the picture');
    assert.ok(center[1]+span[1]/2-ray>safeY[1],'the bottom of the prop is inside the picture');
  }
  assert.equal(depthFramingZoom(16/9,.5,.012,1.5,[.18,.87]),1.5,'portrait contain is not cropped');
  assert.equal(depthFramingZoom(16/9,2.4,.012,1.5),1.5,'unprotected compositions retain their chosen scale');
});

test('portrait framing anchors the eye line and leaves intentional looking room',()=>{
  const portrait={focus:[.522,.31],anchor:[.4,.26]};
  for(const view of [16/9,1280/588,2.4]){
    const {span,center}=depthViewport(16/9,view,.012,1.85,0,0,[.5,.5],false,undefined,portrait);
    const eye=portrait.focus.map((p,i)=>(p-center[i])/span[i]+.5);
    assert.ok(Math.abs(eye[0]-.4)<1e-10,'the face leaves more space in front of the rightward gaze');
    assert.ok(Math.abs(eye[1]-.26)<1e-10,'eyes stay above frame center at different aspect ratios');
    assert.ok(center[1]+span[1]/2>.45,'the chin and shoulders remain inside');
    if(view===2.4)assert.ok(center[1]-span[1]/2>.2,'a tight portrait may crop the top of the hair');
  }
  const contain=depthViewport(16/9,.5,.012,1.02,0,0,[.5,.5],true,undefined,portrait);
  assert.deepEqual(contain.center,[.5,.5],'vertical contain keeps the complete picture');
});

test('ship flight moves space background while keeping the ship steady',()=>{
  const start=shipFlightMotion({time:0,duration:8}),mid=shipFlightMotion({time:4,duration:8}),end=shipFlightMotion({time:8,duration:8});
  assert.deepEqual(start.fg,mid.fg);
  assert.deepEqual(mid.fg,end.fg);
  assert.ok(Math.abs(end.bg.panX-start.bg.panX)>.05,'space background travels across the frame');
});

test('short depth shots move at constant velocity without slowing down at the end',()=>{
  const firstStep=depthMotion({time:1,duration:10,seed:'steady'}).x-depthMotion({time:0,duration:10,seed:'steady'}).x;
  const lastStep=depthMotion({time:10,duration:10,seed:'steady'}).x-depthMotion({time:9,duration:10,seed:'steady'}).x;
  assert.ok(Math.abs(firstStep-lastStep)<1e-12);
  assert.ok(Math.abs(lastStep)>.05);
});

test('pictures without a depth map keep moving slowly and never show an edge',()=>{
  const kinds=new Set();
  for(let n=0;n<64;n++){
    const seed='picture-'+n;let sideways=0,upright=0,scaled=0,previous;
    for(let time=0;time<=120;time+=.25){
      const p=stillMotion(time,seed),limit=(1-1/p.zoom)/2;
      assert.ok(p.zoom>1&&p.zoom<1.1);
      assert.ok(Math.abs(p.panX)<=limit+1e-12&&Math.abs(p.panY)<=limit+1e-12,'the frame edge stays outside the screen');
      if(previous){
        const step=Math.abs(p.panX-previous.panX)+Math.abs(p.panY-previous.panY)+Math.abs(p.zoom-previous.zoom);
        assert.ok(step<.004,'no jumps');
      }
      if(time<=5){sideways=Math.max(sideways,Math.abs(p.panX));upright=Math.max(upright,Math.abs(p.panY));scaled=Math.max(scaled,Math.abs(p.zoom-1.065));}
      previous=p;
    }
    assert.ok(Math.max(sideways,upright,scaled)>.01,'a five-second shot visibly moves');
    kinds.add(scaled>.02?'scale':upright>sideways?'vertical':upright>.005?'diagonal':'horizontal');
  }
  assert.equal(kinds.size,4);
});
