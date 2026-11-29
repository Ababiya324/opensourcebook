// Deterministic synthetic map for renderer tests. No real location or source evidence.
import { createCanvas } from '@napi-rs/canvas';
import { writeFileSync } from 'node:fs';
const c = createCanvas(1200, 1320), g = c.getContext('2d');
let seed = 31;
const random = () => ((seed = (1664525 * seed + 1013904223) >>> 0) / 4294967296);
g.fillStyle = '#ddcfac'; g.fillRect(0, 0, 1200, 1320);
for(let i=0;i<42000;i++){g.fillStyle=`rgba(75,50,28,${random()*.10})`;g.fillRect(random()*1200,random()*1320,1+random()*3,1+random()*3);}
g.strokeStyle='#b5a782';g.lineWidth=1;
for(let x=60;x<1200;x+=90){g.beginPath();g.moveTo(x,0);g.lineTo(x,1320);g.stroke();}
for(let y=30;y<1320;y+=90){g.beginPath();g.moveTo(0,y);g.lineTo(1200,y);g.stroke();}
// A broad river and irregular blocks supply landmarks at multiple scales.
g.beginPath();g.moveTo(850,-60);g.bezierCurveTo(400,320,1100,600,550,850);g.bezierCurveTo(340,1000,550,1200,320,1400);g.strokeStyle='#6b8990';g.lineWidth=120;g.stroke();
g.lineWidth=2;
for(let y=190;y<1150;y+=110)for(let x=100;x<1100;x+=125){if((x>600&&y<720)||(x<520&&y>830))continue;g.save();g.translate(x,y);g.rotate((random()-.5)*.18);g.fillStyle=['#8c8169','#a1977e','#716d60'][Math.floor(random()*3)];g.fillRect(-32,-30,60+random()*30,45+random()*25);g.strokeStyle='#554c3d';g.strokeRect(-32,-30,75,60);g.restore();}
g.strokeStyle='#f7ead0';g.lineWidth=24;g.beginPath();g.moveTo(80,920);g.lineTo(1080,580);g.stroke();g.strokeStyle='#5d5040';g.lineWidth=3;g.stroke();
g.save();g.translate(600,744);g.rotate(-.33);g.fillStyle='#4e4436';g.fillRect(-90,-19,180,38);for(let x=-80;x<90;x+=20){g.fillStyle='#cfbd94';g.fillRect(x,-17,7,34);}g.restore();
g.fillStyle='#302e27';g.font='bold 36px serif';g.fillText('SYNTHETIC TEST MAP',70,85);g.font='24px sans-serif';g.fillText('No real place • no source evidence',70,125);
g.font='25px serif';g.fillText('A',125,1030);g.fillText('B',1000,520);
g.strokeStyle='#6f3c2b';g.lineWidth=5;g.beginPath();g.arc(600,744,115,0,Math.PI*2);g.stroke();
g.strokeStyle='#514a3c';g.lineWidth=4;g.strokeRect(36,36,1128,1248);
g.font='22px sans-serif';g.fillText('0',80,1230);g.fillText('TEST SCALE',185,1230);g.fillRect(80,1245,240,5);
writeFileSync(new URL('./documentary-map.png',import.meta.url),c.toBuffer('image/png'));
