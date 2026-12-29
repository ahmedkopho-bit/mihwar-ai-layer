/* General measured-room furniture. All distances are millimeters. */
((host)=>{'use strict';
const EPS=.00001,FORMAT='mihwar-parametric-furniture-v1';
const uuid32=x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);
const own=(o,k)=>Object.hasOwn(o,k),obj=o=>!!o&&typeof o==='object'&&!Array.isArray(o),num=(x,a,b)=>typeof x==='number'&&Number.isFinite(x)&&x>=a&&x<=b;
const text=(v,n)=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=n&&!/[\x00-\x1f\x7f]/.test(v),id=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/.test(x),wallId=x=>/^W[1-9]\d{0,5}$/.test(x||'');
const refuse=s=>{throw Error(s);},xy=(x,y)=>({x,y}),rot=(p)=>[...p].reverse(),q=x=>Math.round(x*1000)/1000,copy=x=>structuredClone(x);
function fields(o,allowed){if(!obj(o)||Object.keys(o).some(k=>!allowed.includes(k)))refuse('حقول التصميم غير صالحة.');}
function uniq(a){return new Set(a.map(x=>x.id)).size===a.length;}
function label(v,fallback){return text(v,100)?v:fallback;}
const kinds=['straight','corner','chamfer','rounded'],compartments=['open','shelves','short-hang','long-hang','drawer','glass','upper','decor','mirror','fluted','vanity'],doorTypes=['none','hinged','sliding','glass','mirror','sliding-glass','aluminum-glass'];
const area=a=>a.reduce((s,x,i)=>{const y=a[(i+1)%a.length];return s+x.x*y.y-y.x*x.y;},0)/2;
const point=(x,y,z)=>({x:q(x),y:q(y),z:q(z)});
const signed=(a,b,c)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x),on=(a,b,c)=>Math.abs(signed(a,b,c))<=EPS&&c.x>=Math.min(a.x,b.x)-EPS&&c.x<=Math.max(a.x,b.x)+EPS&&c.y>=Math.min(a.y,b.y)-EPS&&c.y<=Math.max(a.y,b.y)+EPS;
function edges(p){return p.map((a,i)=>[a,p[(i+1)%p.length]]);}
function contains(p,q,boundary=true){let b=false;for(const [a,c] of edges(p)){if(on(a,c,q))return boundary;if((a.y>q.y)!==(c.y>q.y)&&a.x+(q.y-a.y)*(c.x-a.x)/(c.y-a.y)>q.x)b=!b;}return b;}
const collinearOverlap=(a,b,c,d)=>{if(Math.abs(signed(a,b,c))>EPS||Math.abs(signed(a,b,d))>EPS)return false;const axis=Math.abs(b.x-a.x)>Math.abs(b.y-a.y)?'x':'y';return Math.min(Math.max(a[axis],b[axis]),Math.max(c[axis],d[axis]))-Math.max(Math.min(a[axis],b[axis]),Math.min(c[axis],d[axis]))>EPS;};
const proper=(a,b,c,d)=>signed(a,b,c)*signed(a,b,d)<-EPS&&signed(c,d,a)*signed(c,d,b)<-EPS;
function enclosed(room,p){return p.every(x=>contains(room,x))&&edges(p).every(([a,b])=>contains(room,xy((a.x+b.x)/2,(a.y+b.y)/2))&&!edges(room).some(([c,d])=>proper(a,b,c,d)));}
function intersects(p,q){if(p.some(x=>contains(q,x,false))||q.some(x=>contains(p,x,false))||edges(p).some(([a,b])=>edges(q).some(([c,d])=>proper(a,b,c,d))))return true;
 // Adjacent or co-linear outline edges may touch. Sampling slightly toward an
 // interior face catches overlapping rectangles with coincident edges.
 for(const r of [p,q]){const t=r===p?q:p,sign=Math.sign(area(r));for(const [a,b] of edges(r)){const l=Math.hypot(b.x-a.x,b.y-a.y);if(l<EPS)continue;const m=xy((a.x+b.x)/2-(b.y-a.y)*sign/l*.001,(a.y+b.y)/2+(b.x-a.x)*sign/l*.001);if(contains(t,m,false))return true;}}return false;}
function fromSurvey(data){const M=host.MihwarSurveyModel;if(!M||!data)refuse('محتاج رفع مقاسات صالح.');const d=M.read(data);if(d.parked?.length)refuse('اربط عناصر رفع المقاسات المحتفظ بها أولًا.');return M.exportJSON(d);}
function wallAxes(room){const p=room.room.p,dir=Math.sign(area(p)),ids=room.mihwarEditor.walls;return p.map((a,i)=>{const b=p[(i+1)%p.length],length=Math.hypot(b.x-a.x,b.y-a.y),u=xy((b.x-a.x)/length,(b.y-a.y)/length),n=xy(-u.y*dir,u.x*dir);return {id:ids[i],i,a,b,length,u,n};});}
function dimension(o,k,min,max){if(!num(o[k],min,max))refuse(`المقاس ${k} خارج الحدود.`);return o[k];}
function integer(x,a,b){return Number.isInteger(x)&&x>=a&&x<=b;}
function options(v){if(v===undefined)return {doorGap:3,drawerClearance:13,backGroove:6,minimumDivider:120,splitBack:false};fields(v,['doorGap','drawerClearance','backGroove','minimumDivider','splitBack']);if(v.splitBack!==undefined&&typeof v.splitBack!=='boolean')refuse('إعداد تقسيم الضهر غير صالح.');return {splitBack:v.splitBack===true,doorGap:dimension(v,'doorGap',0,30),drawerClearance:dimension(v,'drawerClearance',0,70),backGroove:dimension(v,'backGroove',0,40),minimumDivider:dimension(v,'minimumDivider',80,400)};}
function material(m){fields(m,['id','name','code','thickness','sheetWidth','sheetLength','grain']);if(!id(m.id)||!text(m.name,60)||!text(m.code,40)||!['none','length','width'].includes(m.grain))refuse('خامة أو كود غير صالح.');return {...m,thickness:dimension(m,'thickness',1,100),sheetWidth:dimension(m,'sheetWidth',150,6000),sheetLength:dimension(m,'sheetLength',150,8000)};}
function mount(m){fields(m,['wall','along','inset','z','angle']);if(!wallId(m.wall))refuse('اختار حيطة من رفع المقاسات.');return {wall:m.wall,along:dimension(m,'along',-15000,24000),inset:dimension(m,'inset',-1000,12000),z:dimension(m,'z',0,6000),angle:dimension(m,'angle',-360,360)};}
function band(x){return x===undefined?'':typeof x==='string'&&x.length<=32&&!/[\x00-\x1f\x7f]/.test(x)?x:refuse('قيمة شريط الحافة غير صالحة.');}
function compartment(c){fields(c,['id','name','type','height','count','depth','material','accessory','note','shelfProfile']);if(c.shelfProfile!==undefined&&(c.type!=='shelves'||c.shelfProfile!=='follow-chamfer'))refuse('شكل الرف يتبع الشطف للأرفف فقط.');if(!id(c.id)||!compartments.includes(c.type)||!integer(c.count,0,12)||c.material!==undefined&&!id(c.material)||c.accessory!==undefined&&!text(c.accessory,65)||c.note!==undefined&&!text(c.note,120))refuse('تقسيم داخلي غير صالح.');return {id:c.id,name:label(c.name,c.type),type:c.type,height:dimension(c,'height',60,3990),count:c.count,depth:dimension(c,'depth',40,3000),...(c.material?{material:c.material}:{}),...(c.accessory?{accessory:c.accessory}:{}),...(c.note?{note:c.note}:{}),...(c.shelfProfile?{shelfProfile:c.shelfProfile}:{})};}
function column(c){fields(c,['id','name','width','cells']);if(!id(c.id)||!Array.isArray(c.cells)||c.cells.length>16)refuse('عمود غير صالح.');const cells=c.cells.map(compartment);if(!uniq(cells))refuse('فيه تقسيم مكرر.');return {id:c.id,name:label(c.name,c.id),width:dimension(c,'width',80,7900),cells};}
function door(o){if(o===undefined)return {type:'none',leaves:0};fields(o,['type','leaves','material','handle','hardware','direction','gap','overlap']);if(!doorTypes.includes(o.type)||!integer(o.leaves,0,8)||o.type==='none'&&o.leaves!==0||o.type!=='none'&&o.leaves===0||o.material!==undefined&&!id(o.material)||o.direction!==undefined&&!['left','right'].includes(o.direction)||o.handle!==undefined&&!text(o.handle,70)||o.hardware!==undefined&&!text(o.hardware,70)||o.gap!==undefined&&!num(o.gap,0,60)||o.overlap!==undefined&&!num(o.overlap,0,90))refuse('بيانات الضلفة غير صالحة.');return {...o};}
function unit(u){fields(u,['id','name','type','width','depth','height','returnDepth','returnWidth','chamfer','chamferDepth','rearChamfer','radius','rounding','purpose','side','mount','carcass','back','finish','edge','plinth','ceilingFiller','sideFiller','columns','door','note']);if(!id(u.id)||!text(u.name,100)||!kinds.includes(u.type)||!id(u.carcass)||u.back!==undefined&&!id(u.back)||u.finish!==undefined&&!id(u.finish)||!['left','right'].includes(u.side)||!Array.isArray(u.columns)||u.columns.length>12||u.note!==undefined&&!text(u.note,120))refuse('تعريف الوحدة غير صالح.');
 const W=dimension(u,'width',180,8000),D=dimension(u,'depth',120,2400),H=dimension(u,'height',100,4000),cols=u.columns.map(column);if(!uniq(cols))refuse('فيه أعمدة مكررة.');if(u.type!=='chamfer'&&cols.some(c=>c.cells.some(x=>x.shelfProfile)))refuse('رف تابع للشطف يحتاج وحدة مشطوفة.');const v={id:u.id,name:u.name,type:u.type,width:W,depth:D,height:H,side:u.side,mount:mount(u.mount),carcass:u.carcass,...(u.back?{back:u.back}:{}),...(u.finish?{finish:u.finish}:{}),edge:band(u.edge),plinth:dimension(u,'plinth',0,Math.min(H-90,400)),ceilingFiller:dimension(u,'ceilingFiller',0,400),sideFiller:dimension(u,'sideFiller',0,350),columns:cols,door:door(u.door),...(u.note?{note:u.note}:{})};
 if(u.type==='corner'){v.returnDepth=dimension(u,'returnDepth',D+20,4500);v.returnWidth=dimension(u,'returnWidth',100,W-20);}
 if((u.chamferDepth!==undefined||u.rearChamfer!==undefined)&&u.type!=='chamfer')refuse('معاملات الشطف للوحدات المشطوفة فقط.');if(u.type==='chamfer'){v.chamfer=dimension(u,'chamfer',20,u.chamferDepth===undefined?Math.min(W-15,D-15):W-15);if(u.chamferDepth!==undefined)v.chamferDepth=dimension(u,'chamferDepth',20,D-15);if(u.rearChamfer!==undefined){fields(u.rearChamfer,['width','depth']);v.rearChamfer={width:dimension(u.rearChamfer,'width',20,W-15),depth:dimension(u.rearChamfer,'depth',20,D-15)};}if(v.chamferDepth!==undefined||v.rearChamfer){const q=footprint(v);if(q.some((x,i)=>signed(x,q[(i+1)%q.length],q[(i+2)%q.length])<=EPS)||q.length===6&&(proper(q[1],q[2],q[4],q[5])||on(q[1],q[2],q[4])||on(q[1],q[2],q[5])||on(q[4],q[5],q[1])||on(q[4],q[5],q[2])))refuse('خطوط الشطف متقاطعة أو تلغي أحد أضلاع الوحدة.');}}if(u.rounding!==undefined&&(u.type!=='rounded'||u.rounding!=='front'))refuse('اختار تدوير المقدمة لوحدة بزوايا دائرية.');if(u.type==='rounded'){v.radius=dimension(u,'radius',10,Math.min(W,D)/2-.1);if(u.rounding==='front')v.rounding='front';}if(u.purpose!==undefined){if(!['cabinet','bench','island','vanity','desk','decor'].includes(u.purpose))refuse('استخدام الوحدة غير صالح.');v.purpose=u.purpose;}return v;}
const shopPartId=k=>/^[a-zA-Z0-9_-]{1,44}-P[1-9][0-9]{0,4}$/.test(k);
function shopFingerprint(v){if(typeof v!=='string'||v.length<4||v.length>512||/[\x00-\x1f\x7f]/.test(v))refuse('بصمة القطعة غير صالحة.');return v;}
function faceDrill(entry){fields(entry,['fingerprint','faceA','cornerA','holes']);const fingerprint=shopFingerprint(entry.fingerprint);if(!text(entry.faceA,96)||!text(entry.cornerA,120)||!Array.isArray(entry.holes)||entry.holes.length>32)refuse('حدّد وجه A وركنه الفعلي، والحد ٣٢ فتحة للقطعة.');const holes=entry.holes.map(h=>{fields(h,['face','u','v','diameter','depth']);if(!['A','B'].includes(h.face))refuse('وجه الفتحة يجب أن يكون A أو B.');return {face:h.face,u:q(dimension(h,'u',0,10000)),v:q(dimension(h,'v',0,10000)),diameter:q(dimension(h,'diameter',.5,120)),depth:q(dimension(h,'depth',.5,100))};});return {fingerprint,faceA:entry.faceA,cornerA:entry.cornerA,holes};}
function shopConfig(x){fields(x,['kerf','gap','trim','allowance','edges','drilling']);const out={kerf:dimension(x,'kerf',0,15),gap:dimension(x,'gap',0,30),trim:dimension(x,'trim',0,80),allowance:dimension(x,'allowance',0,20),edges:{}};if(x.edges!==undefined){if(!obj(x.edges)||Object.keys(x.edges).length>400)refuse('عدد قواعد الحواف أكبر من المسموح.');for(const [k,v] of Object.entries(x.edges)){if(!shopPartId(k))refuse('رقم القطعة لشريط الحافة غير صالح.');fields(v,['fingerprint','l1','l2','w1','w2']);out.edges[k]={fingerprint:shopFingerprint(v.fingerprint),l1:band(v.l1),l2:band(v.l2),w1:band(v.w1),w2:band(v.w2)};}}if(x.drilling!==undefined){if(!obj(x.drilling)||Object.keys(x.drilling).length>80)refuse('حد ملفات مراجعة التخريم ٨٠ قطعة.');out.drilling={};let total=0;for(const [k,v] of Object.entries(x.drilling)){if(!shopPartId(k))refuse('رقم قطعة التخريم غير صالح.');const d=faceDrill(v);total+=d.holes.length;if(total>640)refuse('حد ملف التصميم ٦٤٠ فتحة يدوية.');out.drilling[k]=d;}}return out;}
function read(d){fields(d,['format','room','materials','units','options','source','shop']);if(d.format!==FORMAT||!Array.isArray(d.materials)||!d.materials.length||d.materials.length>24||!Array.isArray(d.units)||d.units.length>45)refuse('ملف تصميم بارامتري غير صالح.');const mats=d.materials.map(material),us=d.units.map(unit),room=fromSurvey(d.room);const budget=us.reduce((n,u)=>n+16+u.columns.reduce((v,col)=>v+2+col.cells.reduce((a,c)=>a+7*Math.max(1,c.count),0),0),0);if(budget>1600)refuse('ملف التصميم كبير جدًا على المعاينة الحالية.');if(!uniq(mats)||!uniq(us))refuse('فيه تكرار في رمز وحدات أو خامات.');let source;if(d.source!==undefined){fields(d.source,['project','item','version']);if(!Object.values(d.source).every(uuid32)||Object.keys(d.source).length!==3)refuse('مرجع مقاسات المشروع غير صالح.');source={project:d.source.project,item:d.source.item,version:d.source.version};}return {format:FORMAT,room,materials:mats,units:us,options:options(d.options),...(d.shop!==undefined?{shop:shopConfig(d.shop)}:{}),...(source?{source}:{})};}
function footprint(u){const W=u.width,D=u.depth,R=u.radius;let p;
 if(u.type==='rounded'){const front=u.rounding==='front';p=front?[xy(0,0),xy(W,0)]:[];const arcs=front?[[W-R,D-R,0],[R,D-R,90]]:[[W-R,R,-90],[W-R,D-R,0],[R,D-R,90],[R,R,180]];for(const [cx,cy,a] of arcs)for(let i=0;i<=6;i++){const angle=(a+i*15)*Math.PI/180,qx=q(cx+R*Math.cos(angle)),qy=q(cy+R*Math.sin(angle));if(!p.length||Math.hypot(qx-p.at(-1).x,qy-p.at(-1).y)>EPS)p.push(xy(qx,qy));}}
 else p=u.type==='corner'?[xy(0,0),xy(W,0),xy(W,D),xy(u.returnWidth,D),xy(u.returnWidth,u.returnDepth),xy(0,u.returnDepth)]:u.type==='chamfer'?(u.rearChamfer?[xy(0,0),xy(W-u.rearChamfer.width,0),xy(W,u.rearChamfer.depth),xy(W,D),xy(u.chamfer,D),xy(0,D-(u.chamferDepth??u.chamfer))]:[xy(0,0),xy(W,0),xy(W,D),xy(u.chamfer,D),xy(0,D-(u.chamferDepth??u.chamfer))]):[xy(0,0),xy(W,0),xy(W,D),xy(0,D)];
 if(u.side==='right'&&['corner','chamfer'].includes(u.type))p=rot(p.map(x=>xy(W-x.x,x.y)));return p;}
// Review-only shelf contour: clip the requested bay and depth to the cabinet model.
// The modeled left/right/diagonal panels use carcass thickness. Horizontal edges
// keep the existing shelf depth datums; no groove, inset, or joint is inferred.
function chamferShelf(p,outline,thickness){let points=p;
 for(const [a,b] of edges(outline)){
  const L=Math.hypot(b.x-a.x,b.y-a.y),setback=Math.abs(b.y-a.y)>EPS?thickness:0;
  const d=v=>signed(a,b,v)/L-setback,next=[];
  for(const [v,w] of edges(points)){const dv=d(v),dw=d(w),inV=dv>=-EPS,inW=dw>=-EPS;if(inV)next.push(v);if(inV!==inW&&Math.abs(dv-dw)>EPS){const t=Math.max(0,Math.min(1,dv/(dv-dw)));next.push(xy(v.x+(w.x-v.x)*t,v.y+(w.y-v.y)*t));}}
  points=next.filter((v,i)=>!i||Math.hypot(v.x-next[i-1].x,v.y-next[i-1].y)>EPS);
  if(points.length>1&&Math.hypot(points[0].x-points.at(-1).x,points[0].y-points.at(-1).y)<=EPS)points.pop();
  if(points.length<3)return [];
 }
 return area(points)>EPS?points:[];
}
function frame(w,m){const a=m.angle*Math.PI/180,c=Math.cos(a),s=Math.sin(a),o=xy(w.a.x+m.along*w.u.x+m.inset*w.n.x,w.a.y+m.along*w.u.y+m.inset*w.n.y);return {at:(x,y,z=0)=>point(o.x+(x*c-y*s)*w.u.x+(x*s+y*c)*w.n.x,o.y+(x*c-y*s)*w.u.y+(x*s+y*c)*w.n.y,m.z+z)};}
function empty(room){return {format:FORMAT,room:fromSurvey(room),materials:[{id:'panel',name:'لوح 18 مم',code:'P18',thickness:18,sheetWidth:1220,sheetLength:2440,grain:'length'},{id:'back',name:'ضهر 6 مم',code:'B06',thickness:6,sheetWidth:1220,sheetLength:2440,grain:'none'}],units:[],options:options()};}
function addUnit(design,{id:key,wall,type='straight',width=600,depth=560,height=2100,along=0,side='left',...extra}){const d=read(design),material=d.materials[0].id;d.units.push(unit({id:key,name:key,type,width,depth,height,side,mount:{wall,along,inset:0,z:0,angle:0},carcass:material,back:d.materials.find(m=>m.id==='back')?.id,edge:'',plinth:100,ceilingFiller:0,sideFiller:0,columns:[],door:{type:'none',leaves:0},...extra}));return read(d);}
function derive(raw){const d=read(raw),walls=wallAxes(d.room),room=d.room.room,site=host.MihwarSite.marks(d.room),material=new Map(d.materials.map(m=>[m.id,m])),parts=[],hardware=[],warnings=[],placed=[],shelfChecks=[],drawerChecks=[],doorChecks=[],panelChecks=[],backChecks=[];
 const warn=(u,code,detail,blocking=true)=>warnings.push({unit:u.id,code,detail,blocking});
 for(const u of d.units){const w=walls.find(x=>x.id===u.mount.wall),board=material.get(u.carcass);if(!w){warn(u,'missing_wall','حيطة الوحدة مش موجودة في رفع المقاس الحالي.');continue;}const F=frame(w,u.mount),local=footprint(u),p=local.map(({x,y})=>F.at(x,y)),H=u.height,t=board?.thickness??0;placed.push({id:u.id,name:u.name,plan:p,wall:w.id,z:u.mount.z,top:u.mount.z+H+u.ceilingFiller});if(!board){warn(u,'missing_material','خامة الهيكل مش معرفة.');continue;}
  if(!enclosed(room.p,p)||u.mount.z+H+u.ceilingFiller>room.h)warn(u,'outside_room','الوحدة تتعدى حدود مسقط الغرفة أو ارتفاعها.');
  for(const s of site){if(!s.p||u.mount.z>=s.top||u.mount.z+H<=s.bottom)continue;const hit=s.opening?edges(p).some(([a,b])=>proper(a,b,s.p[0],s.p[1])||collinearOverlap(a,b,s.p[0],s.p[1]))||s.p.some(x=>contains(p,x,true)):intersects(p,s.p);if(hit)warn(u,'site_collision',`تعارض مع ${s.label} على حيطة ${s.wall+1}.`);}
  if(H-u.plinth<3*t||Math.min(u.width,u.depth)<3*t)warn(u,'invalid_carcass','المقاسات الداخلية بعد خصم سماكات الهيكل غير صالحة.');
  let partNo=0;const emit=(name,mat,len,width,shape,z=0,meta={})=>{const m=material.get(mat);if(!m){warn(u,'missing_material',`خامة ${name} مش معرفة.`);return;}const L=q(len),W=q(width);if(!(L>0&&W>0)){warn(u,'invalid_part',`قطعة ${name} لها مقاس غير موجب.`);return;}
   const canFit=(x,y)=>x<=m.sheetLength+EPS&&y<=m.sheetWidth+EPS,fits=m.grain==='width'?canFit(W,L):m.grain==='length'?canFit(L,W):canFit(L,W)||canFit(W,L);if(!fits)warn(u,'oversized_part',`قطعة ${name} أكبر من اللوح المحدد.`);
   parts.push({id:`${u.id}-P${++partNo}`,unit:u.id,name,material:m.id,code:m.code,thickness:m.thickness,length:L,width:W,grain:m.grain,edge:meta.edge||'',role:meta.role||'panel',plan:shape.map(({x,y})=>F.at(x,y,z)),elevation:{bottom:q(u.mount.z+z),top:q(u.mount.z+z+(meta.verticalHeight||m.thickness))},...(meta.trim?{trim:meta.trim}:{})});};
  const r=(x,y,W,D)=>[xy(x,y),xy(x+W,y),xy(x+W,y+D),xy(x,y+D)],z0=u.plinth,innerHeight=H-z0-2*t;
  emit('قاعدة',u.carcass,u.width,u.type==='corner'?u.returnDepth:u.depth,local,z0,{edge:u.edge,role:'base',...(u.type==='rounded'?{trim:(u.rounding==='front'?'rounded front R':'rounded R')+u.radius}: {})});emit('قرصة',u.carcass,u.width,u.type==='corner'?u.returnDepth:u.depth,local,H-t,{edge:u.edge,role:'top',...(u.type==='rounded'?{trim:(u.rounding==='front'?'rounded front R':'rounded R')+u.radius}:{})});
  const full=Math.max(0,H-z0-2*t);if(u.type==='chamfer'&&(u.chamferDepth!==undefined||u.rearChamfer))warn(u,'angled_profile_review','الشطف مضبوط من إزاحات المسقط للمراجعة. راجع محاور القياس ووجه الضلفة والتجميع قبل القص.');if(u.type==='straight'){
   emit('جنب يمين',u.carcass,full,u.depth,r(u.width-t,0,t,u.depth),z0+t,{verticalHeight:full,edge:u.edge,role:'side'});emit('جنب يسار',u.carcass,full,u.depth,r(0,0,t,u.depth),z0+t,{verticalHeight:full,edge:u.edge,role:'side'});
  }else if(u.type==='rounded'){warn(u,'rounded_join_review','نصف قطر الوحدة محفوظ. تفاصيل دعم المنحنى وتجميعه تحتاج مراجعة خاصة قبل الإنتاج.');const innerX=u.radius,axial=u.width-2*u.radius;if(axial>20){emit('دعامة داخلية',u.carcass,full,axial,r(innerX,u.depth/2,axial,t),z0+t,{verticalHeight:full,role:'rounded-support'});} }else{const pts=local,sideEdges=edges(pts).filter(([a,b])=>Math.abs(a.x-b.x)<EPS||Math.abs(a.y-b.y)>EPS&&Math.abs(a.x-b.x)>EPS);
   for(const [a,b] of sideEdges){const dx=b.x-a.x,dy=b.y-a.y,L=Math.hypot(dx,dy),inside=xy(-dy*t/L,dx*t/L);const cut=[a,b,xy(b.x+inside.x,b.y+inside.y),xy(a.x+inside.x,a.y+inside.y)];emit('جنب مسار',u.carcass,full,L,cut,z0+t,{verticalHeight:full,edge:u.edge,role:'side',trim:Math.abs(dx)>EPS&&Math.abs(dy)>EPS?'chamfer':undefined});}
  }
  if(u.back){const bk=material.get(u.back);if(bk){const H=full+2*d.options.backGroove,W=u.width-2*t+2*d.options.backGroove;
   const fits=(L,S)=>H<=L+EPS&&W<=S+EPS,rotated=bk.grain==='width'||bk.grain==='none'&&!fits(bk.sheetLength,bk.sheetWidth)&&fits(bk.sheetWidth,bk.sheetLength),L=rotated?bk.sheetWidth:bk.sheetLength,S=rotated?bk.sheetLength:bk.sheetWidth;
   const count=(v,cap)=>Math.max(1,Math.ceil((v-EPS)/cap)),rows=count(H,L),cols=count(W,S),split=d.options.splitBack&&rows*cols>1;
   backChecks.push({unit:u.id,rotated,rows,cols,state:rows*cols===1?'single':!split?'oversized':rows*cols>16?'limit':'split'});
   if(split){if(rows*cols>16)warn(u,'back_split_limit','تقسيم الضهر يحتاج قطع كثيرة؛ الضهر مش ضمن المخرجات. راجع مقاس اللوح واتجاه الثمرة.');else{for(let j=0;j<rows;j++)for(let i=0;i<cols;i++)emit(`ضهر ${j+1}.${i+1}`,bk.id,H/rows,W/cols,r(t+(u.width-2*t)*i/cols,0,(u.width-2*t)/cols,Math.min(bk.thickness,u.depth)),z0+t+full*j/rows,{verticalHeight:full/rows,role:'back',trim:'seam'});warn(u,'back_join_review','الضهر متقسم على المقاس الاسمي للوح واتجاه الثمرة. راجع الفواصل والدعامات وملاءمة الخام قبل التصنيع.',false);}}
   else emit('ضهر',bk.id,H,W,r(t,0,u.width-2*t,Math.min(bk.thickness,u.depth)),z0+t,{verticalHeight:full,role:'back'});}else warn(u,'missing_material','خامة الضهر غير معرفة.');}
  if(u.plinth>0)emit('نعلة',u.carcass,u.width,u.plinth,r(0,Math.max(0,u.depth-t),u.width,t),0,{verticalHeight:u.plinth,edge:u.edge,role:'plinth'});
  if(u.ceilingFiller>0)emit('فيلر سقف',u.finish||u.carcass,u.width,u.ceilingFiller,r(0,Math.max(0,u.depth-t),u.width,t),H,{verticalHeight:u.ceilingFiller,role:'filler'});
  if(u.sideFiller>0)emit('فيلر جانبي',u.finish||u.carcass,H,u.sideFiller,r(u.side==='left'?0:u.width-u.sideFiller,u.depth-t,u.sideFiller,t),0,{verticalHeight:H,role:'filler'});
  const capacity=u.width-(u.columns.length+1)*t,used=u.columns.reduce((sum,x)=>sum+x.width,0);if(u.columns.length&&Math.abs(used-capacity)>.1)warn(u,'division_width','مجموع عروض الأعمدة لا يساوي العرض الداخلي بعد القواطيع والجوانب.');
  let x=t;for(const [j,column] of u.columns.entries()){const W=column.width;if(W<d.options.minimumDivider)warn(u,'divider_narrow',`${column.name}: العرض أقل من الحد المسموح.`);if(j>0)emit('قاطع '+column.name,u.carcass,innerHeight,u.depth,r(x-t,0,t,u.depth),z0+t,{verticalHeight:innerHeight,edge:u.edge,role:'divider'});let z=z0+t;
   const remaining=innerHeight-column.cells.reduce((sum,c)=>sum+c.height,0);if(remaining<-.1)warn(u,'division_height',`${column.name}: أجزاء العمود أطول من الارتفاع الداخلي.`);
   for(const c of column.cells){const m=c.material||u.carcass,depth=c.depth,mat=material.get(m);if(!mat)warn(u,'missing_material',`${c.name}: خامة الجزء مش معرفة.`);const shelf=(name,at,dep=depth,role='shelf')=>{const rect=r(x,0,W,dep);if(c.shelfProfile){const plan=dep<=u.depth?chamferShelf(rect,local,t):[];
     if(!plan.length||!enclosed(local,plan)){warn(u,'division_outside',`${c.name}: العمق أو موضع الرف لا يسمح بمحيط داخل الوحدة.`);return;}
     const W1=Math.max(...plan.map(p=>p.x))-Math.min(...plan.map(p=>p.x)),D1=Math.max(...plan.map(p=>p.y))-Math.min(...plan.map(p=>p.y));
     emit(name,m,W1,D1,plan,at,{edge:u.edge,role,trim:'chamfer-shelf-review'});return;}
    if(!enclosed(local,rect)){warn(u,'division_outside',`${c.name}: حدود الجزء تتعدى بصمة الوحدة.`);return;}emit(name,m,W,dep,rect,at,{edge:u.edge,role,...(c.type==='glass'?{trim:'glass-review'}:{})});};
    if(c.shelfProfile&&c.count)warn(u,'chamfer_shelf_review',`${c.name}: الأبعاد المعروضة حدود محيط الرف للمراجعة. راجع خلوص الرف والحواف والتركيب قبل القص.`);
    if(['shelves','glass','upper','decor'].includes(c.type)&&c.count&&mat){
     const pitch=c.height/(c.count+1),limit=Math.min(z+c.height,z0+t+innerHeight),last=z+c.count*pitch+mat.thickness;
     const minClear=Math.min(pitch-mat.thickness,limit-last),ok=minClear>=.001-EPS;
     shelfChecks.push({unit:u.id,column:column.id,cell:c.id,count:c.count,thickness:mat.thickness,minClear:q(minClear),ok});
     if(ok){for(let k=0;k<c.count;k++)shelf(c.name+' '+(k+1),z+(k+1)*c.height/(c.count+1));}
     else warn(u,'shelf_clearance',`${c.name}: العدد ${c.count} مع سمك ${mat.thickness} مم لا يترك خلوصًا رأسيًا داخل الحيز. قلّل العدد أو السمك، أو زوّد ارتفاع الجزء.`);
    }
    if(c.type==='mirror'||c.type==='fluted'){
     const pt=mat?.thickness,plan=pt!==undefined?r(x,depth-pt,W,pt):[];
     const ok=pt!==undefined&&depth>=pt&&depth<=u.depth&&z+c.height<=z0+t+innerHeight+EPS&&enclosed(local,plan);
     panelChecks.push({unit:u.id,column:column.id,cell:c.id,ok,...(pt!==undefined?{thickness:pt}:{})});
     if(ok)emit(c.name,m,c.height,W,plan,z,{verticalHeight:c.height,edge:u.edge,role:c.type,...(c.type==='fluted'?{trim:'pattern-review'}:{})});
     else warn(u,'finish_panel_incomplete',`${c.name}: البانل مش مدرج في المخرجات. راجع الخامة والسمك والعمق والارتفاع داخل الحيز.`);
    }
    if(c.type==='vanity'){const depth=Math.min(u.depth,Math.max(20,c.depth));if(enclosed(local,r(x,depth-t,W,t)))emit(c.name,m,c.height,W,r(x,depth-t,W,t),z,{verticalHeight:c.height,edge:u.edge,role:c.type});else warn(u,'division_outside',`${c.name}: البانل خارج بصمة الوحدة.`);}
    if(['short-hang','long-hang'].includes(c.type)){if(!c.accessory)warn(u,'missing_rod',`${c.name}: حدّد العلّاقة قبل الإنتاج.`);else hardware.push({unit:u.id,kind:'rod',name:c.accessory,count:1,length:q(W-2*t)});}
    if(c.type==='drawer'){
     if(!c.accessory)warn(u,'missing_slide',`${c.name}: حدّد المجرى قبل الإنتاج.`);
     const gaps=d.options.drawerClearance,clear=W-2*gaps,ct=Math.max(1,c.count),ht=c.height/ct,dt=mat?.thickness,fh=ht-d.options.doorGap;
     const dimsOk=dt!==undefined&&[clear-2*dt,depth-dt,ht-dt,fh].every(v=>q(v)>0)&&z+c.height<=z0+t+innerHeight+EPS;
     const plans=dimsOk?[r(x+gaps,0,clear,depth),r(x,depth-dt,W,dt),r(x+gaps+dt,0,clear-2*dt,dt),r(x+gaps,0,dt,depth),r(x+W-gaps-dt,0,dt,depth)]:[];
     const ok=dimsOk&&plans.every(v=>enclosed(local,v));
     drawerChecks.push({unit:u.id,column:column.id,cell:c.id,ok,count:ct,...(dt!==undefined?{thickness:dt}:{})});
     if(!ok)warn(u,'drawer_review_incomplete',`${c.name}: الأدراج غير مدرجة في المخرجات. راجع الخامة والخلوص وعرض العمود والارتفاع والعمق.`);
     else {
      if(c.accessory)hardware.push({unit:u.id,kind:'drawer-slide',name:c.accessory,count:ct});
      for(let k=0;k<ct;k++){const dz=z+k*ht;emit(c.name+' · قاع',m,clear,depth,plans[0],dz,{role:'drawer-bottom'});emit(c.name+' · وش',m,W,fh,plans[1],dz,{verticalHeight:fh,edge:u.edge,role:'drawer-front'});emit(c.name+' · ضهر درج',m,clear-2*dt,ht-dt,plans[2],dz+dt,{verticalHeight:ht-dt,role:'drawer-back'});for(let a=0;a<2;a++)emit(c.name+' · جنب '+(a+1),m,depth,ht-dt,plans[3+a],dz+dt,{verticalHeight:ht-dt,role:'drawer-side'});}
     }
    }
    z+=c.height;
   }x+=W+t;
  }
  const door=u.door;if(door.type!=='none'){
   if(u.type!=='straight'){warn(u,'door_angled_review','وضع الضلف هنا يحتاج تحديد وجه صالح مستقل قبل الإنتاج.');}
   else {
    const m=door.material||u.finish||u.carcass,g=door.gap??d.options.doorGap,sliding=['sliding','sliding-glass'].includes(door.type),overlap=sliding?(door.overlap??0):0;
    const DW=(u.width-g*(door.leaves+1)+overlap*(door.leaves-1))/door.leaves,DH=H-z0-2*g,mt=material.get(m)?.thickness;
    const leaves=Array.from({length:door.leaves},(_,k)=>({at:g+k*(DW+g-overlap),track:sliding?k%2:0}));
    const goodDims=mt!==undefined&&q(DW)>0&&q(DH)>0&&leaves.every((v,k)=>v.at>=-EPS&&v.at+DW<=u.width+EPS&&(!k||q(v.at-leaves[k-1].at)>0));
    const blockedTrack=sliding&&goodDims&&leaves.some((a,k)=>leaves.slice(0,k).some(b=>a.track===b.track&&a.at<b.at+DW-EPS));
    const ok=goodDims&&!blockedTrack,cause=mt===undefined?'material':blockedTrack?'track':!goodDims?'dimensions':null;
    doorChecks.push({unit:u.id,ok,cause,...(ok?{width:q(DW),height:q(DH),thickness:mt,...(sliding&&door.leaves>1?{modeledOverlap:q(overlap-g)}:{})}:{})});
    if(!ok){warn(u,'door_review_incomplete',cause==='track'?'الضلف على نفس المسار بتتداخل؛ الضلف مش مدرجة في المخرجات.':'الخامة أو الأبعاد لا تسمح بالضلف المطلوبة؛ الضلف مش مدرجة في المخرجات.');}
    else {
     for(const [k,v] of leaves.entries())emit('ضلفة '+(k+1),m,DH,DW,r(v.at,u.depth+v.track*mt,DW,mt),z0+g,{verticalHeight:DH,edge:u.edge,role:door.type});
     if(!door.hardware)warn(u,'missing_door_hardware','حدّد المفصلات أو المجرى للضلف.');else hardware.push({unit:u.id,kind:sliding?'door-track':'hinge',name:door.hardware,count:sliding?1:door.leaves});if(door.handle)hardware.push({unit:u.id,kind:'handle',name:door.handle,count:door.leaves});
    }
   }
  }
 }
 for(let i=0;i<placed.length;i++)for(let j=0;j<i;j++){const a=placed[j],b=placed[i];if(a.z<b.top-EPS&&b.z<a.top-EPS&&intersects(a.plan,b.plan))warnings.push({unit:b.id,otherUnit:a.id,code:'overlap',detail:`تداخل بين ${a.name} و${b.name}.`,blocking:true});}
 return {design:d,wall:walls.map(({id,length})=>({id,length:q(length)})),placed,parts,hardware,warnings,shelfChecks,drawerChecks,doorChecks,panelChecks,backChecks,valid:!warnings.some(w=>w.blocking)};
}
// A wall label is not proof of an unchanged physical mounting datum in a free outline.
function reviewMeasuredRoom(raw, room, source){
 const before=read(raw), result=derive({...before,room,source}),after=result.design;
 const held=[];
 if([before.room.room.mode,after.room.room.mode].includes('custom')){
  const W=new Map(wallAxes(before.room).map(w=>[w.id,w])), N=new Map(wallAxes(after.room).map(w=>[w.id,w]));
  const same=(l,r)=>l.x===r.x&&l.y===r.y;
  for(const unit of before.units){
   const id=unit.mount.wall,a=W.get(id),b=N.get(id);
   if(!a||!b||!same(a.a,b.a)||!same(a.b,b.b)||!same(a.n,b.n))held.push({unit:unit.id,wall:id,code:'mount_datum_changed'});
  }
  const placement=new Set(['outside_room','site_collision','overlap']);
  for(const warning of result.warnings){
   if(placement.has(warning.code))held.push({unit:warning.unit,wall:before.units.find(u=>u.id===warning.unit)?.mount.wall,code:warning.code,detail:warning.detail});
  }
 }
 return {design:after,warnings:result.warnings,held};
}
const api={FORMAT,kinds,compartments,doorTypes,read,empty,fromSurvey,addUnit,derive,reviewMeasuredRoom,footprint,wallAxes,contains,intersects,enclosed};host.MihwarParametricFurniture=Object.freeze(api);
})(globalThis);
