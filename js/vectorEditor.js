// Visualizador con zoom, pan y dibujo
window.VectorEditor = (function(){
  let state = {
    zoom:1, tx:0, ty:0,
    image:null, imageW:0, imageH:0,
    entities:[],
    color:'#00e0ff',
    showImage:true, showVectors:true, showNodes:false,
  };

  const canvas = document.getElementById('view');
  const ctx = canvas.getContext('2d');

  function resize(){
    const wrap = document.getElementById('canvasWrap');
    canvas.width = wrap.clientWidth * devicePixelRatio;
    canvas.height = wrap.clientHeight * devicePixelRatio;
    canvas.style.width = wrap.clientWidth+'px';
    canvas.style.height = wrap.clientHeight+'px';
    ctx.setTransform(devicePixelRatio,0,0,devicePixelRatio,0,0);
    draw();
  }

  function fit(){
    if (!state.image) return;
    const wrap = document.getElementById('canvasWrap');
    const zx = wrap.clientWidth / state.imageW;
    const zy = wrap.clientHeight / state.imageH;
    state.zoom = Math.min(zx,zy)*0.95;
    state.tx = (wrap.clientWidth - state.imageW*state.zoom)/2;
    state.ty = (wrap.clientHeight - state.imageH*state.zoom)/2;
    draw();
  }

  // [DXF] dibujo de la geometría original (comparación) y de los marcadores de problemas
  function strokeEnt(e){
    if (e.type==='polyline'){ const p=e.points; if (!p.length) return; ctx.beginPath(); ctx.moveTo(p[0][0],p[0][1]); for (let i=1;i<p.length;i++) ctx.lineTo(p[i][0],p[i][1]); if (e.closed) ctx.closePath(); ctx.stroke(); }
    else if (e.type==='line'){ ctx.beginPath(); ctx.moveTo(e.a[0],e.a[1]); ctx.lineTo(e.b[0],e.b[1]); ctx.stroke(); }
    else if (e.type==='arc'){ ctx.beginPath(); ctx.arc(e.cx,e.cy,e.r,e.a1,e.a2,e.dir<0); ctx.stroke(); }
    else if (e.type==='circle'){ ctx.beginPath(); ctx.arc(e.cx,e.cy,e.r,0,Math.PI*2); ctx.stroke(); }
  }
  const MK={hueco:'#ffd54a',duplicado:'#ff4d4d',cruce:'#ff9f1a',diminuto:'#c77dff',libre:'#4dd0e1',abierto:'#4dd0e1'};
  function drawExtras(){
    if (state.overlay && state.overlay.length){ ctx.save(); ctx.strokeStyle='rgba(255,110,110,0.9)'; ctx.lineWidth=1/state.zoom; ctx.setLineDash([5/state.zoom,4/state.zoom]); state.overlay.forEach(strokeEnt); ctx.restore(); }
    if (state.markers && state.markers.length){ const r=5/state.zoom; ctx.save(); ctx.lineWidth=1.5/state.zoom; for (const m of state.markers){ ctx.strokeStyle=MK[m.type]||'#fff'; ctx.beginPath(); ctx.arc(m.x,m.y,r,0,Math.PI*2); ctx.stroke(); } ctx.restore(); }
  }

  function draw(){
    const w = canvas.width/devicePixelRatio, h = canvas.height/devicePixelRatio;
    ctx.clearRect(0,0,w,h);
    // [REDISEÑO] fondo opaco retirado: la rejilla técnica la dibuja el CSS detrás del canvas.
    ctx.save();
    ctx.translate(state.tx, state.ty);
    ctx.scale(state.zoom, state.zoom);

    if (state.showImage && state.image){
      ctx.globalAlpha = state.showVectors ? 0.35 : 1;
      ctx.drawImage(state.image, 0,0, state.imageW, state.imageH);
      ctx.globalAlpha = 1;
    }

    if (state.showVectors && state.entities.length){
      ctx.strokeStyle = state.color;
      ctx.lineWidth = 1/state.zoom;
      for (const e of state.entities){
        if (e.type==='polyline'){
          ctx.beginPath();
          const p = e.points;
          if (!p.length) continue;
          ctx.moveTo(p[0][0], p[0][1]);
          for (let i=1;i<p.length;i++) ctx.lineTo(p[i][0], p[i][1]);
          if (e.closed) ctx.closePath();
          ctx.stroke();
        } else if (e.type==='line'){
          ctx.beginPath();
          ctx.moveTo(e.a[0], e.a[1]);
          ctx.lineTo(e.b[0], e.b[1]);
          ctx.stroke();
        } else if (e.type==='arc'){ // [CURVAS] arco real (el ángulo crece de a1 a a2 si dir>0)
          ctx.beginPath(); ctx.arc(e.cx, e.cy, e.r, e.a1, e.a2, e.dir<0); ctx.stroke();
        } else if (e.type==='circle'){
          ctx.beginPath(); ctx.arc(e.cx, e.cy, e.r, 0, Math.PI*2); ctx.stroke();
        }
      }
      if (state.showNodes){
        ctx.fillStyle = '#ff4d4d';
        const r = 2/state.zoom;
        for (const e of state.entities){
          const pts = e.type==='polyline'? e.points : e.type==='arc'? [[e.sx,e.sy],[e.ex,e.ey]] : e.type==='circle'? [[e.cx+e.r,e.cy]] : [e.a,e.b];
          for (const [x,y] of pts){ ctx.beginPath(); ctx.arc(x,y,r,0,Math.PI*2); ctx.fill(); }
        }
      }
    }
    drawExtras();
    ctx.restore();
  }

  function setImage(img, w, h){ state.image=img; state.imageW=w; state.imageH=h; fit(); }
  function setEntities(e){ state.entities=e; draw(); }
  function getEntities(){ return state.entities; }
  function setColor(c){ state.color=c; draw(); }
  function setShowImage(v){ state.showImage=v; draw(); }
  function setShowVectors(v){ state.showVectors=v; draw(); }
  function setShowNodes(v){ state.showNodes=v; draw(); }
  function zoomBy(f, cx, cy){
    const w = canvas.width/devicePixelRatio, h = canvas.height/devicePixelRatio;
    cx = cx ?? w/2; cy = cy ?? h/2;
    const newZ = Math.max(0.05, Math.min(20, state.zoom*f));
    const k = newZ/state.zoom;
    state.tx = cx - (cx - state.tx)*k;
    state.ty = cy - (cy - state.ty)*k;
    state.zoom = newZ;
    draw();
  }
  function pan(dx,dy){ state.tx+=dx; state.ty+=dy; draw(); }

  // eventos pan
  let dragging=false, last=null;
  canvas.addEventListener('mousedown', e=>{ dragging=true; last={x:e.clientX,y:e.clientY}; });
  window.addEventListener('mouseup', ()=> dragging=false);
  canvas.addEventListener('mousemove', e=>{
    if (!dragging) return;
    const dx=e.clientX-last.x, dy=e.clientY-last.y;
    last={x:e.clientX,y:e.clientY};
    pan(dx,dy);
  });
  canvas.addEventListener('wheel', e=>{
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    zoomBy(e.deltaY<0?1.1:0.9, e.clientX-rect.left, e.clientY-rect.top);
  }, {passive:false});

  // [REDISEÑO] Soporte táctil aditivo (un dedo = desplazar, dos dedos = pellizco). No altera ratón ni rueda.
  let tch=null;
  function tsnap(ts){
    const r=canvas.getBoundingClientRect(), a={x:ts[0].clientX-r.left,y:ts[0].clientY-r.top};
    if (ts.length<2) return {n:1,x:a.x,y:a.y};
    const b={x:ts[1].clientX-r.left,y:ts[1].clientY-r.top};
    return {n:2,x:(a.x+b.x)/2,y:(a.y+b.y)/2,d:Math.hypot(a.x-b.x,a.y-b.y)};
  }
  canvas.addEventListener('touchstart', e=>{ e.preventDefault(); tch=tsnap(e.touches); }, {passive:false});
  canvas.addEventListener('touchmove', e=>{
    e.preventDefault(); if (!tch || !e.touches.length) return;
    const c=tsnap(e.touches);
    if (c.n===tch.n){ pan(c.x-tch.x, c.y-tch.y); if (c.n===2 && tch.d>0) zoomBy(c.d/tch.d, c.x, c.y); }
    tch=c;
  }, {passive:false});
  canvas.addEventListener('touchend', e=>{ tch = e.touches.length ? tsnap(e.touches) : null; });

  function setOverlay(l){ state.overlay=l||[]; draw(); }
  function setMarkers(l){ state.markers=l||[]; draw(); }
  function fitBounds(b){   // encaja un rectángulo {minx,miny,maxx,maxy} (unidades del dibujo) en el lienzo
    const wrap=document.getElementById('canvasWrap'), bw=Math.max(1e-9,b.maxx-b.minx), bh=Math.max(1e-9,b.maxy-b.miny);
    state.zoom=Math.min(wrap.clientWidth/bw, wrap.clientHeight/bh)*0.9;
    state.tx=(wrap.clientWidth-bw*state.zoom)/2-b.minx*state.zoom; state.ty=(wrap.clientHeight-bh*state.zoom)/2-b.miny*state.zoom; draw();
  }

  window.addEventListener('resize', resize);

  return {
    setOverlay, setMarkers, fitBounds,
    resize, fit, draw, setImage, setEntities, getEntities,
    setColor, setShowImage, setShowVectors, setShowNodes, zoomBy
  };
})();
