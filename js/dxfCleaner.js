// Análisis, limpieza, unificación y reparación de geometría DXF. Todas las tolerancias están en UNIDADES DEL DIBUJO.
// No modifica los datos de entrada: siempre devuelve copias.
window.DXFCleaner = (function(){
  const D=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
  function defaults(units){ const f = units==='cm' ? 0.1 : units==='in' ? 1/25.4 : 1;
    return { join:0.5*f, dup:0.05*f, ang:2, close:1*f, tiny:0.1*f }; }
  function split(entities){
    const polys=[], curves=[], lines=[];
    for (const e of entities){
      if (e.type==='line'){ lines.push(e); polys.push({type:'polyline',points:[[e.a[0],e.a[1]],[e.b[0],e.b[1]]],closed:false,layer:e.layer}); }
      else if (e.type==='polyline') polys.push({...e, points:e.points.map(p=>[p[0],p[1]])});
      else curves.push({...e});
    }
    return {polys, curves, lines:lines.length};
  }
  function dedupe(pts,closed,eps){
    const o=[pts[0]]; for (let i=1;i<pts.length;i++) if (D(pts[i],o[o.length-1])>eps) o.push(pts[i]);
    if (closed && o.length>2 && D(o[0],o[o.length-1])<=eps) o.pop(); return o;
  }
  function reduce(p,angDeg){   // quita vértices colineales (giro < angDeg); no toca esquinas
    const pts=p.closed?p.points.concat([p.points[0]]):p.points;
    const q=window.GeometryCleaner.mergeCollinear([pts],angDeg)[0];
    if (p.closed && q.length>3 && D(q[0],q[q.length-1])<1e-9) q.pop();
    return {...p, points:q};
  }

  // Fusiona LINE/polilíneas de 2 puntos que están sobre la misma recta (distancia ≤ dup en ambos sentidos), de la misma capa,
  // y que se solapan o se tocan: p. ej. 28 tramos de un rectángulo → 4 lados; 3 líneas parcialmente encimadas → 1. Conserva los extremos originales.
  function mergeLines(L,t){
    const n=L.length; if (n<2) return {polys:L,merged:0};
    const uf=L.map((_,i)=>i), find=x=>{ while(uf[x]!==x){ uf[x]=uf[uf[x]]; x=uf[x]; } return x; };
    let minx=1e18,miny=1e18,maxx=-1e18,maxy=-1e18; L.forEach(p=>p.points.forEach(q=>{ minx=Math.min(minx,q[0]);maxx=Math.max(maxx,q[0]);miny=Math.min(miny,q[1]);maxy=Math.max(maxy,q[1]); }));
    const cell=Math.max(10*t.dup,Math.hypot(maxx-minx,maxy-miny)/150)||1, grid=new Map();
    L.forEach((p,i)=>{ const [a,b]=p.points; for (let x=Math.floor((Math.min(a[0],b[0])-t.dup)/cell);x<=Math.floor((Math.max(a[0],b[0])+t.dup)/cell);x++) for (let y=Math.floor((Math.min(a[1],b[1])-t.dup)/cell);y<=Math.floor((Math.max(a[1],b[1])+t.dup)/cell);y++){ const k=x+','+y; (grid.get(k)||grid.set(k,[]).get(k)).push(i); } });
    const ld=(p,a,b)=>{ const l=D(a,b)||1e-12; return Math.abs((b[0]-a[0])*(a[1]-p[1])-(a[0]-p[0])*(b[1]-a[1]))/l; };
    const seen=new Set();
    for (const ids of grid.values()) for (let x=0;x<ids.length;x++) for (let y=x+1;y<ids.length;y++){
      const i=ids[x], j=ids[y], key=i*n+j; if (seen.has(key)) continue; seen.add(key);
      if (L[i].layer!==L[j].layer) continue;
      const [A0,A1]=L[i].points, [B0,B1]=L[j].points, la=D(A0,A1); if (la<1e-12 || D(B0,B1)<1e-12) continue;
      if (ld(B0,A0,A1)>t.dup || ld(B1,A0,A1)>t.dup || ld(A0,B0,B1)>t.dup || ld(A1,B0,B1)>t.dup) continue;
      const u=[(A1[0]-A0[0])/la,(A1[1]-A0[1])/la], s0=(B0[0]-A0[0])*u[0]+(B0[1]-A0[1])*u[1], s1=(B1[0]-A0[0])*u[0]+(B1[1]-A0[1])*u[1];
      if (Math.max(s0,s1)<-t.dup || Math.min(s0,s1)>la+t.dup) continue;
      uf[find(i)]=find(j); }
    const groups=new Map(); L.forEach((_,i)=>{ const r=find(i); (groups.get(r)||groups.set(r,[]).get(r)).push(i); });
    const out=[]; let merged=0;
    for (const g of groups.values()){
      if (g.length===1){ out.push(L[g[0]]); continue; }
      let ref=g[0], rl=0; g.forEach(i=>{ const l=D(L[i].points[0],L[i].points[1]); if (l>rl){ rl=l; ref=i; } });
      const [R0,R1]=L[ref].points, u=[(R1[0]-R0[0])/rl,(R1[1]-R0[1])/rl]; let lo=null,hi=null,slo=1e18,shi=-1e18;
      g.forEach(i=>L[i].points.forEach(q=>{ const s=(q[0]-R0[0])*u[0]+(q[1]-R0[1])*u[1]; if (s<slo){ slo=s; lo=q; } if (s>shi){ shi=s; hi=q; } }));
      out.push({...L[ref], points:[[lo[0],lo[1]],[hi[0],hi[1]]]}); merged+=g.length-1; }
    return {polys:out, merged};
  }
  const segCount=P=>P.reduce((a,p)=>a+Math.max(0,p.points.length-1)+(p.closed?1:0),0);
  const vtxCount=P=>P.reduce((a,p)=>a+p.points.length,0);

  // distancia de cada extremo abierto al extremo más cercano de OTRA entidad (o de la misma si forma un lazo casi cerrado)
  function endpoints(polys,curves,t){
    const E=[]; polys.forEach((p,i)=>{ if (p.closed||p.points.length<2) return; E.push({o:i,pt:p.points[0],n:p.points.length},{o:i,pt:p.points[p.points.length-1],n:p.points.length}); });
    curves.forEach((c,k)=>{ if (c.type==='arc') E.push({o:-1-k,pt:[c.sx,c.sy],n:2},{o:-1-k,pt:[c.ex,c.ey],n:2}); });
    const cell=(Math.max(t.close,t.join,t.dup)*1.01)||1, m=new Map(), key=(x,y)=>x+','+y;
    E.forEach((e,id)=>{ const k=key(Math.floor(e.pt[0]/cell),Math.floor(e.pt[1]/cell)); (m.get(k)||m.set(k,[]).get(k)).push(id); });
    const info=E.map((a,ia)=>{ let best=Infinity,bj=-1; const cx=Math.floor(a.pt[0]/cell), cy=Math.floor(a.pt[1]/cell);
      for (let x=cx-1;x<=cx+1;x++) for (let y=cy-1;y<=cy+1;y++) for (const ib of (m.get(key(x,y))||[])){
        if (ib===ia) continue; const b=E[ib]; if (b.o===a.o && a.n<3) continue; const d=D(a.pt,b.pt); if (d<best){ best=d; bj=ib; } }
      return {a,d:best,j:bj,ia}; });
    return {E,info};
  }

  function analyze(entities, opts){
    const t=Object.assign(defaults(opts.units),opts.tol||{}), sp=split(entities), P=sp.polys.filter(p=>p.points.length>=2);
    const ov=window.Joiner.overlaps(P,t.dup), ep=endpoints(P,sp.curves,t), markers=[];
    let coinc=0, prox=0, cerrables=0;
    for (const r of ep.info){ if (r.j<0) continue;
      if (r.d<=t.dup){ if (r.j>r.ia) coinc++; }
      else if (r.d<=t.join){ if (r.j>r.ia){ prox++; markers.push({type:'hueco',x:(r.a.pt[0]+ep.E[r.j].pt[0])/2,y:(r.a.pt[1]+ep.E[r.j].pt[1])/2}); } }
      else if (r.d<=t.close){ if (r.j>r.ia){ cerrables++; markers.push({type:'hueco',x:(r.a.pt[0]+ep.E[r.j].pt[0])/2,y:(r.a.pt[1]+ep.E[r.j].pt[1])/2}); } } }
    ov.marks.slice(0,300).forEach(m=>markers.push({type:'duplicado',x:m[0],y:m[1]}));
    let tiny=0, redundant=0; const ar=t.ang*Math.PI/180;
    P.forEach(p=>{ const pts=p.closed?p.points.concat([p.points[0]]):p.points;
      for (let i=1;i<pts.length;i++){ const L=D(pts[i-1],pts[i]); if (L<t.tiny){ tiny++; if (markers.length<2000) markers.push({type:'diminuto',x:pts[i][0],y:pts[i][1]}); } }
      for (let i=1;i<pts.length-1;i++){ const a=Math.atan2(pts[i][1]-pts[i-1][1],pts[i][0]-pts[i-1][0]), b=Math.atan2(pts[i+1][1]-pts[i][1],pts[i+1][0]-pts[i][0]); let d=Math.abs(a-b); if (d>Math.PI) d=2*Math.PI-d; if (d<ar) redundant++; } });
    const stats={ lineas:sp.lines, polilineasAbiertas:P.filter(p=>!p.closed).length-sp.lines, polilineasCerradas:P.filter(p=>p.closed).length,
      arcos:sp.curves.filter(c=>c.type==='arc').length, circulos:sp.curves.filter(c=>c.type==='circle').length, segmentos:segCount(P),
      duplicados:ov.exact, superpuestos:ov.removed-ov.exact, puntosCoincidentes:coinc, extremosProximos:prox, contornosCerrables:cerrables, candidatosUnion:coinc+prox,
      verticesRedundantes:redundant, segmentosDiminutos:tiny };
    return {stats, markers, tol:t};
  }

  function unify(entities, opts){
    const t=Object.assign(defaults(opts.units),opts.tol||{}), sp=split(entities);
    let P=sp.polys.map(p=>({...p, points:dedupe(p.points,p.closed,t.dup/2)})).filter(p=>p.points.length>=2);
    const before={segmentos:segCount(P), polilineas:P.length, vertices:vtxCount(P)};
    const two=P.filter(p=>!p.closed&&p.points.length===2), ml=mergeLines(two,t);
    P=P.filter(p=>p.closed||p.points.length!==2).concat(ml.polys);
    const gap = opts.gap ?? t.join;
    const jr=window.Joiner.run(P,{gap, tol:t.dup, snap:false, maxAngle:opts.maxAngle ?? 0.6, near:t.dup, probe:Math.max(gap*3,t.dup*6), sameLayer:true});
    const out=jr.polys.map(p=>reduce(p,t.ang)).filter(p=>p.points.length>=2);
    const stats={ antesSegmentos:before.segmentos, antesPolilineas:before.polilineas, despuesPolilineas:out.length,
      segmentosUnificados:jr.stats.unidos, duplicadosEliminados:jr.stats.traslapes, lineasColinealesFusionadas:ml.merged, verticesEliminados:Math.max(0,before.vertices-vtxCount(out)),
      cerrados:out.filter(p=>p.closed).length, abiertos:out.filter(p=>!p.closed).length };
    return {entities:out.concat(sp.curves), stats};
  }
  const clean=(entities,opts)=>{ const t=Object.assign(defaults(opts.units),opts.tol||{}); return unify(entities,{...opts, gap:t.dup, maxAngle:Math.PI}); };

  // Reparar contornos: cierra SOLO los abiertos cuyos extremos están a ≤ close y que no son diminutos; el resto se reporta, no se cierra.
  function repair(entities, opts){
    const t=Object.assign(defaults(opts.units),opts.tol||{}), u=unify(entities,opts); let cerrados=0; const markers=[];
    const out=u.entities.map(e=>{
      if (e.type!=='polyline' || e.closed || e.points.length<3) return e;
      const a=e.points[0], b=e.points[e.points.length-1], gap=D(a,b);
      let len=0; for (let i=1;i<e.points.length;i++) len+=D(e.points[i-1],e.points[i]);
      if (gap<=t.close && len>=4*t.close){ cerrados++; const pts=gap<=t.dup?e.points.slice(0,-1):e.points.slice(); return {...e,points:pts,closed:true}; }
      return e; });
    out.forEach(e=>{ if (e.type==='polyline' && !e.closed){ markers.push({type:'abierto',x:e.points[0][0],y:e.points[0][1]},{type:'abierto',x:e.points[e.points.length-1][0],y:e.points[e.points.length-1][1]}); } });
    return {entities:out, stats:{...u.stats, contornosCerrados:cerrados, abiertosPorRevisar:out.filter(e=>e.type==='polyline'&&!e.closed).length, cerrados:out.filter(e=>e.type==='polyline'&&e.closed).length}, markers};
  }
  return { defaults, analyze, unify, clean, repair, split };
})();
