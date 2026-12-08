// Auditoría para fabricación CNC. Distingue geometría cerrada/abierta, duplicada, superpuesta, conectada/desconectada y detecta
// cruces, huecos, segmentos diminutos y vértices redundantes. No cierra nada automáticamente: solo informa.
window.CNCAudit = (function(){
  const D=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
  function psd(p,a,b){ const dx=b[0]-a[0],dy=b[1]-a[1],L2=dx*dx+dy*dy; let t=L2?((p[0]-a[0])*dx+(p[1]-a[1])*dy)/L2:0; t=Math.max(0,Math.min(1,t)); return Math.hypot(p[0]-a[0]-t*dx,p[1]-a[1]-t*dy); }
  function run(entities, opts){
    const A=window.DXFCleaner.analyze(entities,opts), t=A.tol, st=A.stats, markers=A.markers.slice();
    const sp=window.DXFCleaner.split(entities), P=sp.polys.filter(p=>p.points.length>=2);
    // segmentos
    const segs=[]; P.forEach((p,i)=>{ const q=p.closed?p.points.concat([p.points[0]]):p.points; for (let k=1;k<q.length;k++) segs.push([q[k-1],q[k],i,k-1,q.length-1,p.closed]); });
    let minx=1e18,miny=1e18,maxx=-1e18,maxy=-1e18; for (const s of segs) for (const p of [s[0],s[1]]){ minx=Math.min(minx,p[0]);maxx=Math.max(maxx,p[0]);miny=Math.min(miny,p[1]);maxy=Math.max(maxy,p[1]); }
    const cell=Math.max(10*t.dup, Math.hypot(maxx-minx,maxy-miny)/150)||1, grid=new Map();
    segs.forEach((s,id)=>{ const x0=Math.floor((Math.min(s[0][0],s[1][0])-t.dup)/cell), x1=Math.floor((Math.max(s[0][0],s[1][0])+t.dup)/cell), y0=Math.floor((Math.min(s[0][1],s[1][1])-t.dup)/cell), y1=Math.floor((Math.max(s[0][1],s[1][1])+t.dup)/cell);
      for (let x=x0;x<=x1;x++) for (let y=y0;y<=y1;y++){ const k=x+','+y; (grid.get(k)||grid.set(k,[]).get(k)).push(id); } });
    // cruces propios (t<->u interiores); los contactos en extremos/uniones no cuentan
    let cruces=0; const seen=new Set(); let iter=0;
    for (const ids of grid.values()) for (let a=0;a<ids.length&&iter<300000;a++) for (let b=a+1;b<ids.length&&iter<300000;b++,iter++){
      const i=ids[a], j=ids[b], key=i*segs.length+j; if (seen.has(key)) continue; seen.add(key);
      const s=segs[i], u=segs[j]; if (s[2]===u[2]){ const dk=Math.abs(s[3]-u[3]); if (dk<=1 || (s[5]&&dk===s[4]-1)) continue; }
      const r=[s[1][0]-s[0][0],s[1][1]-s[0][1]], q=[u[1][0]-u[0][0],u[1][1]-u[0][1]], den=r[0]*q[1]-r[1]*q[0]; if (Math.abs(den)<1e-12) continue;
      const w=[u[0][0]-s[0][0],u[0][1]-s[0][1]], tt=(w[0]*q[1]-w[1]*q[0])/den, uu=(w[0]*r[1]-w[1]*r[0])/den, L1=Math.hypot(r[0],r[1]), L2=Math.hypot(q[0],q[1]);
      if (tt*L1>t.dup && (1-tt)*L1>t.dup && uu*L2>t.dup && (1-uu)*L2>t.dup){ cruces++; if (markers.length<2500) markers.push({type:'cruce',x:s[0][0]+tt*r[0],y:s[0][1]+tt*r[1]}); } }
    // extremos libres (sin ninguna geometría a ≤ dup, ni extremos ni segmentos de otras polilíneas)
    let libres=0; const uf=P.map((_,i)=>i), find=x=>{ while(uf[x]!==x){ uf[x]=uf[uf[x]]; x=uf[x]; } return x; };
    P.forEach((p,i)=>{ if (p.closed) return; for (const e of [p.points[0],p.points[p.points.length-1]]){
      const cx=Math.floor(e[0]/cell), cy=Math.floor(e[1]/cell); let touch=false;
      for (let x=cx-1;x<=cx+1&&!touch;x++) for (let y=cy-1;y<=cy+1&&!touch;y++) for (const id of (grid.get(x+','+y)||[])){ const s=segs[id]; if (s[2]===i) continue; if (psd(e,s[0],s[1])<=t.dup){ touch=true; uf[find(i)]=find(s[2]); break; } }
      if (!touch){ libres++; if (markers.length<2500) markers.push({type:'libre',x:e[0],y:e[1]}); } } });
    const comp=new Map(); P.forEach((_,i)=>{ const r=find(i); comp.set(r,(comp.get(r)||0)+1); });
    const conectadas=[...comp.values()].filter(n=>n>1).reduce((a,n)=>a+n,0), desconectadas=[...comp.values()].filter(n=>n===1).length;
    const errores=[], avisos=[];
    if (st.duplicados) errores.push(`${st.duplicados} segmentos duplicados (cortes repetidos)`);
    if (st.superpuestos) errores.push(`${st.superpuestos} segmentos superpuestos`);
    if (st.extremosProximos+st.contornosCerrables) errores.push(`${st.extremosProximos+st.contornosCerrables} extremos separados por un hueco pequeño (no conectados)`);
    if (cruces) errores.push(`${cruces} cruces entre trazos`);
    if (st.segmentosDiminutos) errores.push(`${st.segmentosDiminutos} segmentos más cortos que ${t.tiny.toPrecision(2)}`);
    if (st.candidatosUnion-st.extremosProximos>0 && st.puntosCoincidentes) avisos.push(`${st.puntosCoincidentes} puntos coincidentes entre entidades distintas (trayectorias fragmentadas, se pueden unificar)`);
    if (st.verticesRedundantes) avisos.push(`${st.verticesRedundantes} vértices redundantes`);
    if (st.polilineasAbiertas+st.lineas) avisos.push(`${st.polilineasAbiertas+st.lineas} trayectorias abiertas: confirme que son intencionales (no se cierran solas)`);
    if (libres) avisos.push(`${libres} extremos libres`);
    const issues=st.duplicados+st.superpuestos+st.extremosProximos+st.contornosCerrables+cruces+st.segmentosDiminutos;
    const calidad=Math.round(100*Math.exp(-issues/Math.max(5,st.segmentos*0.02)));
    return { conteo:{...st, cruces, extremosLibres:libres, conectadas, desconectadas}, errores, avisos, calidad, lista:errores.length===0, markers };
  }
  return { run };
})();
