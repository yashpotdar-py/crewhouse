// The tree: grown, not drawn. Branches reach for points of light; each room hangs from its own branch.
const $=s=>document.querySelector(s),c0=$('#c0'),c1=$('#c1');let R={},W=0,H=0,D=1,paths={},fall=[];
const rnd=a=>()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296};
// An evening in blue, and lanterns in the tree.
const S0={sky:[15,19,33],sky2:[46,50,78],wood:[170,146,128],leaf:[[255,196,116],[242,152,72],[206,104,60],[112,126,170]],core:[255,200,128],mist:[122,130,168],land:'#090c15'};
const C=(a,o)=>`rgba(${a[0]},${a[1]},${a[2]},${o})`;
function noise(seed){const r=rnd(seed),g=Array.from({length:4096},r);const v=(x,y)=>{const i=Math.floor(x),j=Math.floor(y),f=x-i,h=y-j,s=f*f*(3-2*f),t=h*h*(3-2*h),q=(a,b)=>g[((a&63)+(b&63)*64)];return(q(i,j)*(1-s)+q(i+1,j)*s)*(1-t)+(q(i,j+1)*(1-s)+q(i+1,j+1)*s)*t};return(x,y)=>v(x,y)*.5+v(x*2.1,y*2.1)*.27+v(x*4.3,y*4.3)*.15+v(x*8.7,y*8.7)*.08}
function skeleton(){const r=rnd(12),n=()=>(r()+r()+r()-1.5)/1.5,bx=W*.5,d=Math.max(3.4,H*.0088),X=[],Y=[],P=[],top=H*.62,clump=noise(21),wx=noise(31),wy=noise(32);
 // trunk
 let px=bx,py=H*.985,k=0;while(py>top){X.push(px);Y.push(py);P.push(k-1);k++;const u=(H*.985-py)/(H*.985-top);py-=d;px=bx+(Math.sin(u*3)*W*.004-u*W*.006)}
 // points to reach for: a wide crown, thinner in the middle, and a trail to every room
 const ax=[],ay=[];const N=Math.min(5200,1800+W*3);
 for(let i=0;i<N;i++){const a=Math.PI*(1+r()),q=Math.sqrt(.05+.95*r()),lx=Math.cos(a)*W*.41*q,ly=Math.sin(a)*H*.6*q;if(clump(lx/W*9+20,ly/H*7+20)<.4&&q>.35)continue;const droop=Math.pow(Math.abs(lx)/(W*.42),2)*H*.12;ax.push(X[k-1]+lx);ay.push(top-H*.01+ly*.98+droop+n()*6)}
 for(const id in R){const e=R[id],ex=e.x*W,ey=e.y*H;for(let i=1;i<=26;i++){const t=i/26,u=1-t,mx=X[k-1]+(ex-X[k-1])*.42,my=Math.min(top,ey)-H*.24;ax.push(u*u*X[k-1]+2*u*t*mx+t*t*ex+n()*5);ay.push(u*u*top+2*u*t*my+t*t*ey+n()*4)}}
 const M=ax.length,near=new Int32Array(M).fill(-1),nd=new Float32Array(M).fill(1e9),live=new Uint8Array(M).fill(1);
 const look=(from)=>{for(let i=0;i<M;i++){if(!live[i])continue;for(let j=from;j<X.length;j++){const q=(X[j]-ax[i])**2+(Y[j]-ay[i])**2;if(q<nd[i]){nd[i]=q;near[i]=j}}if(nd[i]<(d*1.7)**2)live[i]=0}};
 look(Math.max(0,k-3));const reach=(H*.17)**2;
 for(let it=0;it<320&&X.length<16000;it++){const gx=new Map;for(let i=0;i<M;i++){if(!live[i]||nd[i]>reach)continue;const j=near[i],q=Math.sqrt(nd[i])||1,o=gx.get(j)||[0,0];o[0]+=(ax[i]-X[j])/q;o[1]+=(ay[i]-Y[j])/q;gx.set(j,o)}
  if(!gx.size)break;const from=X.length;for(const[j,o]of gx){const l=Math.hypot(...o)||1;let dx=o[0]/l+n()*.55,dy=o[1]/l+n()*.55;const m=Math.hypot(dx,dy)||1;X.push(X[j]+dx/m*d);Y.push(Y[j]+dy/m*d);P.push(j)}look(from)}
 const hold=(a,b)=>{let m=1;for(const id in R)m=Math.min(m,Math.hypot(a-R[id].x*W,b-R[id].y*H)/(W*.05));return m};
 for(let i=k;i<X.length;i++){const a=X[i],b=Y[i],o=Math.min(1,Math.hypot(a-X[k-1],b-top)/(H*.2))*hold(a,b);X[i]=a+((wx(a/62,b/62)-.5)*W*.062+(wy(a/17+9,b/17)-.5)*W*.013)*o;Y[i]=b+((wy(a/62+7,b/62)-.5)*H*.1+(wx(a/17,b/17+5)-.5)*H*.02)*o}
 const L=X.length,kids=new Uint16Array(L),w=new Float32Array(L);for(let i=L-1;i>0;i--){if(!kids[i])w[i]=1;kids[P[i]]++;w[P[i]]+=w[i]}
 const big=w[0]||1,T0=W*.042;const rad=i=>Math.max(.34,T0*Math.pow(w[i]/big,.6)*(i<k*.16?1+(1-i/(k*.16))**2*.5:1));
 for(const id in R){const e=R[id];let b=0,q=1e9;for(let i=k;i<L;i++){const z=(X[i]-e.x*W)**2+(Y[i]-e.y*H)**2;if(z<q){q=z;b=i}}const p=[];for(let i=b;i>=0;i=P[i])p.push([X[i],Y[i]]);p.reverse();paths[id]=p}
 return{X,Y,P,L,k,kids,w,rad,top,cx:X[k-1]}}
// draw something apart, blur it once, lay it over
function soft(x,px,fn,o=1){const t=document.createElement('canvas');t.width=W/2;t.height=H/2;const y=t.getContext('2d');y.scale(.5,.5);fn(y);x.save();x.globalAlpha=o;x.filter=`blur(${px*D}px)`;x.drawImage(t,0,0,W,H);x.restore()}
function rays(x0,col,cx,cy,r,n,a,len){soft(x0,5,x=>{for(let i=0;i<n;i++){const t=Math.PI*(.13+.74*r()),w=.012+r()*.035,l=len*(.6+r()*.5),g=x.createRadialGradient(cx,cy,H*.1,cx,cy,l);g.addColorStop(0,C(col,a*(.4+r()*.8)));g.addColorStop(1,C(col,0));x.fillStyle=g;x.beginPath();x.moveTo(cx+Math.cos(t)*8,cy);x.lineTo(cx+Math.cos(t-w)*l,cy+Math.sin(t-w)*l);x.lineTo(cx+Math.cos(t+w)*l,cy+Math.sin(t+w)*l);x.fill()}})}
function land(x,s,r){// far walls, an aqueduct and broken towers
 const y=H*.955;x.fillStyle=C(s.mist,.1);for(let l=0;l<2;l++){const base=y-(1-l)*H*.022;x.fillStyle=l?s.land:C(s.sky2,.55);let X=-10;x.beginPath();x.moveTo(-10,H);while(X<W+20){const near=Math.abs(X-W*.5)/W,h=(H*.012+r()*H*.03)*(l?1:1.5)*(near<.09?.3:1),w=6+r()*W*.022;x.lineTo(X,base-h*.35);if(r()<.34){x.lineTo(X,base-h*1.6);x.lineTo(X+w*.16,base-h*1.9);x.lineTo(X+w*.3,base-h*1.5);x.lineTo(X+w*.4,base-h*1.75);x.lineTo(X+w*.5,base-h*.5)}else x.lineTo(X+w*.6,base-h*(.4+r()*.3));X+=w}x.lineTo(W+20,H);x.fill()}
 x.fillStyle=s.land;const a=W*.07,aw=W*.019;for(let i=0;i<7;i++){const q=a+i*aw;x.beginPath();x.rect(q,y-H*.062,aw+.5,H*.012);x.rect(q,y-H*.052,aw*.2,H*.06);x.fill();x.beginPath();x.moveTo(q,y-H*.05);x.lineTo(q+aw,y-H*.05);x.lineTo(q+aw,y-H*.03);x.arc(q+aw*.6,y-H*.03,aw*.4,0,Math.PI,true);x.lineTo(q,y-H*.03);x.fill()}}
// rooms: {id:{x,y}} as parts of the width and height
export function grow(rooms){R=rooms;paths={};const b=$('#sky').getBoundingClientRect();if(!b.width)return;const key=[b.width,b.height,devicePixelRatio,JSON.stringify(R)].join();if(key===grow.key){paths=grow.paths;return}grow.key=key;const t0=performance.now();W=b.width;H=b.height;D=Math.min(devicePixelRatio||1,2);for(const c of[c0,c1]){c.width=W*D;c.height=H*D;c.getContext('2d').setTransform(D,0,0,D,0,0)}
 const x=c0.getContext('2d'),r=rnd(5),n=()=>(r()+r()+r()-1.5)/1.5,s=S0,bg=getComputedStyle(document.body).getPropertyValue('--bg').trim();
 // sky
 const sw=Math.ceil(W/5),sh=Math.ceil(H/5),im=new ImageData(sw,sh),f=noise(9);for(let j=0;j<sh;j++)for(let i=0;i<sw;i++){const u=i/sw,v=j/sh,c=f(u*7+v*2.2,v*9),dx=(u-.5)/.62,dy=(v-.34)/.7,l=Math.max(0,1-Math.sqrt(dx*dx+dy*dy)),m=Math.max(0,Math.min(1,(c-.36)*2.4))*(.25+l*1.05),o=(j*sw+i)*4;for(let q=0;q<3;q++)im.data[o+q]=s.sky[q]*.62+(s.sky2[q]-s.sky[q]*.4)*m+s.core[q]*l*l*.1;im.data[o+3]=255}
 const t=document.createElement('canvas');t.width=sw;t.height=sh;t.getContext('2d').putImageData(im,0,0);x.imageSmoothingQuality='high';x.drawImage(t,0,0,W,H);
 const S=skeleton(),{X,Y,P,L,k,kids,w:wt,rad,top,cx}=S,cy=top-H*.24;
 // the light behind the crown
 x.globalCompositeOperation='lighter';let g=x.createRadialGradient(cx,cy,0,cx,cy,H*.62);g.addColorStop(0,C(s.core,.34));g.addColorStop(.4,C(s.core,.12));g.addColorStop(1,C(s.core,0));x.fillStyle=g;x.fillRect(0,0,W,H);
 rays(x,s.core,cx,cy+H*.05,r,24,.15,H*1.02);
 x.globalCompositeOperation='source-over';land(x,s,r);
 // wood
 const wood=(w,o,col,x=c0.getContext('2d'))=>{x.lineCap='round';for(let i=1;i<L;i++){const p=P[i],q=rad(i);const e=Math.min(1,.42+q*.13)*o;x.strokeStyle=`rgb(${col.map((v,z)=>Math.round(v*e+s.sky2[z]*(1-e)))})`;x.lineWidth=q*w;x.beginPath();x.moveTo(X[p],Y[p]);x.lineTo(X[i],Y[i]);x.stroke()}};
 // fine twigs at every end
 const ends=[],twigs=(col,o)=>{const rt=rnd(8);x.strokeStyle=C(col,o);x.lineWidth=.55;x.beginPath();const go=(a,b,t,l,n)=>{const e=a+Math.cos(t)*l,g=b+Math.sin(t)*l;x.moveTo(a,b);x.quadraticCurveTo((a+e)/2+(rt()-.5)*l*.5,(b+g)/2+(rt()-.5)*l*.5,e,g);if(n){go(e,g,t+.25+rt()*.6,l*.72,n-1);go(e,g,t-.25-rt()*.6,l*.72,n-1)}else ends.push([e,g])};
  for(let i=k;i<L;i++){if(wt[i]>7||rt()>(wt[i]===1?.4:.3))continue;const t=Math.atan2(Y[i]-Y[P[i]],X[i]-X[P[i]]);go(X[i],Y[i],t+(rt()-.5)*2.2,H*(.012+rt()*.016),2)}x.stroke()};
 // roots
 const root=(col,o)=>{for(let i=0;i<34;i++){const a=n(),q=W*.034;x.strokeStyle=C(col,o*(.4+r()*.6));x.lineWidth=.8+r()*3.2;x.beginPath();x.moveTo(X[0]+a*q*.55,H*.9);x.quadraticCurveTo(X[0]+a*q*.8,H*.965,X[0]+a*q*(2+r()*1.6),H*1.01);x.stroke()}};
 {x.globalCompositeOperation='lighter';soft(x,6,y=>wood(1.9,.9,s.core,y),.3);x.globalCompositeOperation='source-over';wood(1,.86,s.wood);twigs(s.wood,.5);root(s.wood,.4);
  // veins of light in the trunk
  x.globalCompositeOperation='lighter';for(let m=0;m<44;m++){const o=n()*W*.017;x.strokeStyle=C([255,250,225],.03+r()*.09);x.lineWidth=.4+r()*.8;x.beginPath();for(let j=0;j<k;j+=3){const a=X[j]+o*(1+Math.max(0,.18-j/k)*2)+Math.sin(j*.22+m)*1.3;j?x.lineTo(a,Y[j]):x.moveTo(a,Y[j])}x.stroke()}
  // leaves gather at the ends of the twigs
  x.globalCompositeOperation='source-over';for(const[ex,ey]of ends){if(ey>top+H*.09)continue;const far=Math.min(1.1,Math.hypot((ex-cx)/(W*.4),(ey-cy)/(H*.42))),cl=f(ex/W*15+3,ey/H*10);if(cl<.43)continue;const c=s.leaf[far+n()*.3<.4?0:far+n()*.35<.86?1:r()<.84?2:3];for(let q=0;q<2+(r()*3|0);q++){const z=.7+r()*1.35;x.fillStyle=C(c,.25+r()*.55);x.beginPath();x.ellipse(ex+n()*8,ey+n()*7,z*1.4,z*.75,r()*3.14,0,7);x.fill()}}
  x.globalCompositeOperation='lighter';g=x.createRadialGradient(cx,cy-H*.04,0,cx,cy-H*.04,H*.36);g.addColorStop(0,C([255,240,180].map((v,i)=>(v+s.core[i])/2),.3));g.addColorStop(1,C(s.core,0));x.fillStyle=g;x.fillRect(0,0,W,H)}
 // the tree rests in half dark, so that the only bright thing on it is work
 {x.globalCompositeOperation='source-over';x.globalAlpha=.56;x.fillStyle=bg;x.fillRect(0,0,W,H);x.globalAlpha=1;x.globalCompositeOperation='lighter';g=x.createRadialGradient(cx,cy,0,cx,cy,H*.3);g.addColorStop(0,C(s.core,.16));g.addColorStop(1,C(s.core,0));x.fillStyle=g;x.fillRect(0,0,W,H)}
 // bloom, mist at the foot, and darker edges so words stay readable
 x.save();x.setTransform(1,0,0,1,0,0);x.globalCompositeOperation='lighter';x.globalAlpha=.14;x.filter=`blur(${10*D}px)`;x.drawImage(c0,0,0);x.restore();
 x.globalCompositeOperation='source-over';g=x.createLinearGradient(0,H*.8,0,H);g.addColorStop(0,C(s.mist,0));g.addColorStop(.7,C(s.mist,.13));g.addColorStop(1,C(s.mist,.05));x.fillStyle=g;x.fillRect(0,H*.8,W,H*.2);
 for(const[ax,ay,rx,ry,o]of[[.0,.0,.52,.34,.8],[0,1,.42,.62,.5],[1,1,.42,.62,.5],[1,0,.3,.4,.4]]){x.save();x.translate(ax*W,ay*H);x.scale(rx*W,ry*H);g=x.createRadialGradient(0,0,0,0,0,1);g.addColorStop(0,bg);g.addColorStop(1,bg+'00');x.globalAlpha=o;x.fillStyle=g;x.fillRect(-1,-1,2,2);x.restore()}
 const q=rnd(77);fall=Array.from({length:20},()=>({x:q(),y:q(),v:.5+q()*.8,p:q()*6.3,c:s.leaf[q()*3|0],z:.8+q()*1.3}));grow.paths=paths;grow.ms=performance.now()-t0}
const line=(x,p,a,b)=>{x.beginPath();const i0=Math.max(0,Math.floor(a*(p.length-1))),i1=Math.min(p.length-1,Math.ceil(b*(p.length-1)));for(let i=i0;i<=i1;i++)i===i0?x.moveTo(p[i][0],p[i][1]):x.lineTo(p[i][0],p[i][1])};
// lights: {id:'work'|'need'|'done'|'still'}
export function motes(now,lights,still){if(!W)return;const x=c1.getContext('2d');x.clearRect(0,0,W,H);x.globalCompositeOperation='lighter';x.lineCap=x.lineJoin='round';const hi=[255,246,206],g=S0.core;
 for(const f of fall){const u=still?f.y:(f.y+now/1000*.012*f.v)%1,X=f.x*W+Math.sin(u*9+f.p)*22,Y=H*(.3+u*.68);x.save();x.translate(X,Y);x.rotate(Math.sin(u*14+f.p)*1.4);x.fillStyle=C(f.c,.65*Math.min(1,(1-u)*5,u*5));x.beginPath();x.ellipse(0,0,f.z*1.6,f.z*.75,0,0,7);x.fill();x.restore()}
 for(const k in R){const o={[lights[k]]:1},p=paths[k];if(!lights[k]||!p)continue;const w=o.work,e=p[p.length-1],nc=[238,112,62],col=o.need?nc:g;
  for(const[lw,a]of o.done||o.still?[[7,.06],[2.4,.2]]:[[13,.1],[6,.2],[2.6,.62]]){x.strokeStyle=C(col,a);x.lineWidth=lw;line(x,p,.16,1);x.stroke()}
  if(w)for(let m=0;m<3;m++){const t=still?.5+m*.16:(now/7200+m/3+k.length*.13)%1;for(let j=0;j<9;j++){const a=t-j*.016;if(a<0)break;x.strokeStyle=C(hi,.5*(1-j/9)*Math.min(1,(1-t)*8));x.lineWidth=3.2*(1-j/12);line(x,p,Math.max(0,a-.018),a);x.stroke()}}
  const z=o.done?15:o.still?9:w?20:24,gr=x.createRadialGradient(e[0],e[1],0,e[0],e[1],z||.1);gr.addColorStop(0,C(o.need?nc:hi,.85));gr.addColorStop(.16,C(o.need?nc:hi,.4));gr.addColorStop(1,C(col,0));x.fillStyle=gr;x.beginPath();x.arc(e[0],e[1],z,0,7);x.fill()}}
