import type { SaveState } from '../types';
import { debris, growth } from '../data/harbour';

const colours = ['#87ffe1','#ff956a','#d49eff','#ffdb7c'];

export function drawGarden(ctx: CanvasRenderingContext2D, save: SaveState, width: number, sand: number, time: number) {
  const garden = save.harbour?.gardens[save.activeTankId];
  const crest = save.harbour?.displayed ?? -1;
  if (crest >= 0) {
    ctx.save();
    ctx.translate(width * 0.78,sand - 18);
    ctx.fillStyle = '#12384a';
    ctx.strokeStyle = ['#ffcd6f','#8ef6b6','#ecafff'][crest];
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(0,0,17,0,Math.PI*2);
    ctx.fill();
    ctx.stroke();
    for (let i=0;i<4+crest*2;i++) {
      ctx.rotate(Math.PI*2/(4+crest*2));
      ctx.beginPath();
      ctx.moveTo(0,0); ctx.lineTo(3,-5); ctx.lineTo(0,-13); ctx.lineTo(-3,-5); ctx.closePath();
      ctx.stroke();
    }
    ctx.restore();
  }
  if (!garden) return;
  const now = Date.now();
  const progress = growth(garden,now);
  const height = 35 + progress * 66;
  ctx.save();
  ctx.translate(width * 0.36,sand + 4);
  for (let j = -1; j <= 1; j++) {
    const tip = j * 25 + Math.sin(time * 1.4 + j) * 6;
    const y = -height * (j === 0 ? 1 : 0.74);
    ctx.strokeStyle = '#2db69d';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(j * 6,0);
    ctx.quadraticCurveTo(j * 18,y * 0.5,tip,y);
    ctx.stroke();
    const leaves = progress >= 0.5 ? 5 : 2;
    for (let i = 1; i <= leaves; i++) {
      const t = i / (leaves + 1);
      const dir = i % 2 ? 1 : -1;
      ctx.fillStyle = dir > 0 ? '#5ddba6' : '#249585';
      ctx.beginPath();
      ctx.ellipse(j * 6 * (1-t) + tip*t + dir*6,y*t,10,4,-dir*0.64,0,Math.PI*2);
      ctx.fill();
    }
    if (progress === 1) {
      ctx.fillStyle = colours[save.harbour?.palette ?? 0];
      for (let i=0;i<5;i++) {
        const a = i*Math.PI*0.4 + 0.2*Math.sin(time);
        ctx.beginPath();
        ctx.ellipse(tip+6*Math.cos(a),y+6*Math.sin(a),6,3,a,0,Math.PI*2);
        ctx.fill();
      }
      ctx.fillStyle = '#fff5bf';
      ctx.beginPath(); ctx.arc(tip,y,4,0,Math.PI*2); ctx.fill();
    }
  }
  ctx.fillStyle = '#b68953';
  for (let n=0;n<debris(garden,now);n++) {
    ctx.beginPath(); ctx.ellipse(41+n*14,3+4*(n%2),7,3,n-1,0,Math.PI*2); ctx.fill();
  }
  ctx.restore();
}
