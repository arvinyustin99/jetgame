// v1.19: adds the four islands of Krakatau (OpenStreetMap, from data/coast-detail.json) to data/coast.json, which has no island that
// small (Natural Earth): the 1 km land mask, the minimap and the route map read them there. Run it after tools/extract-coast.mjs.
import fs from 'node:fs';
const c=JSON.parse(fs.readFileSync('data/coast.json')),D=JSON.parse(fs.readFileSync('data/coast-detail.json'));
const dec=(e,q)=>{let x=0,y=0,o=[];for(let i=0;i<e.length;i+=2){x+=e[i];y+=e[i+1];o.push([x/q,y/q])}return o};
const ways=D.lines.map(e=>dec(e,D.q)).filter(p=>p.every(([lo,la])=>lo>105.3&&lo<105.54&&la>-6.22&&la<-6.02)),rings=[];
const eq=(a,b)=>a[0]===b[0]&&a[1]===b[1];
while(ways.length){let p=ways.pop(),k;while(!eq(p[0],p.at(-1))&&(k=ways.findIndex(q=>eq(q[0],p.at(-1))))>=0)p=p.concat(ways.splice(k,1)[0].slice(1));if(!eq(p[0],p.at(-1)))throw 'open';rings.push(p)}
let n=0;for(const p of rings){let a=0;for(let i=0;i<p.length-1;i++)a+=(p[i][0]*p[i+1][1]-p[i+1][0]*p[i][1])/2;a*=110.6*110.7;if(a<0.5)continue;
 const out=[];let px=0,py=0;for(const[lo,la]of p.slice(0,-1)){const x=Math.round(lo*c.q),y=Math.round(la*c.q);if(out.length&&x===px&&y===py)continue;out.push(x-px,y-py);px=x;py=y}
 if(c.land.some(l=>l.join()===out.join()))continue;c.land.push(out);n++;console.log('ring',a.toFixed(2),'km2',out.length/2,'points')}
fs.writeFileSync('data/coast.json',JSON.stringify(c));console.log(n,'added',c.land.length);
