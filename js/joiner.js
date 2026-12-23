// Unión de trazos (se aplica a los 3 modos): 1) elimina segmentos traslapados; 2) cierra huecos uniendo extremos
// con la MEJOR pareja (cercanía + continuidad de dirección); 3) pega los extremos sueltos a la línea más cercana;
// 4) encadena polilíneas que comparten extremo en trazos continuos y cierra los lazos.
window.Joiner = (function(){
  const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
  function psd(p,a,b){ const dx=b[0]-a[0], dy=b[1]-a[1], L2=dx*dx+dy*dy;
    let t=L2?((p[0]-a[0])*dx+(p[1]-a[1])*dy)/L2:0; t=Math.max(0,Math.min(1,t));
    const q=[a[0]+t*dx,a[1]+t*dy]; return {d:dist(p,q),q}; }
  const plen=p=>{ let l=0; for (let i=1;i<p.length;i++) l+=dist(p[i-1],p[i]); return l; };

  function grid(cell){ const m=new Map(), segs=[];
    const each=(x0,x1,y0,y1,f)=>{ for(let x=x0;x<=x1;x++) for(let y=y0;y<=y1;y++) f(x+','+y); };
    return { segs,
      add(a,b,owner,k,n){ const id=segs.length; segs.push([a,b,owner,k,n]);
        each(Math.floor(Math.min(a[0],b[0])/cell),Math.floor(Math.max(a[0],b[0])/cell),Math.floor(Math.min(a[1],b[1])/cell),Math.floor(Math.max(a[1],b[1])/cell),
          k=>{ let l=m.get(k); if(!l) m.set(k,l=[]); l.push(id); }); },
      near(p,r){ const s=new Set(); each(Math.floor((p[0]-r)/cell),Math.floor((p[0]+r)/cell),Math.floor((p[1]-r)/cell),Math.floor((p[1]+r)/cell),
          k=>{ const l=m.get(k); if(l) for(const id of l) s.add(id); }); return s; } };
  }

  // 1) traslapes: se procesa primero lo más largo; un segmento con sus dos extremos a ≤tol de otro ya conservado se descarta
  function overlaps(polys, tol){
    const order=polys.map((_,i)=>i).sort((a,b)=>plen(polys[b].points)-plen(polys[a].points));
    const g=grid(Math.max(4,tol*3)), out=[]; let removed=0, exact=0; const marks=[];
    for (const i of order){
      const P=polys[i], pts=P.closed&&P.points.length>2 ? P.points.concat([P.points[0]]) : P.points;
      const runs=[], mine=[]; let cur=null, drops=0;
      for (let k=1;k<pts.length;k++){
        const a=pts[k-1], b=pts[k]; let dup=false; const L=dist(a,b);
        if (L>=tol*1.5) for (const id of g.near(a,tol)){ const s=g.segs[id];   // los segmentos diminutos (nodos) no se tocan
          if (psd(a,s[0],s[1]).d>tol || psd(b,s[0],s[1]).d>tol) continue;
          const sl=dist(s[0],s[1])||1, cos=Math.abs(((b[0]-a[0])*(s[1][0]-s[0][0])+(b[1]-a[1])*(s[1][1]-s[0][1]))/(L*sl));
          if (cos>0.9){ dup=true; if (Math.abs(L-sl)<=tol*2) exact++; break; } }       // además deben ser casi paralelos
        if (dup){ drops++; marks.push([(a[0]+b[0])/2,(a[1]+b[1])/2]); cur=null; continue; }
        mine.push([a,b]); if(!cur){ cur=[a]; runs.push(cur); } cur.push(b);
      }
      mine.forEach(([a,b])=>g.add(a,b,i)); removed+=drops;
      if (!drops) out.push(P); else for (const r of runs) if (r.length>=2) out.push({...P, points:r, closed:false});
    }
    return {polys:out, removed, exact, marks};
  }

  function outDir(pts,e,probe){ const n=pts.length, base=e?pts[n-1]:pts[0]; let j=e?n-2:1;
    while (j>0 && j<n-1 && dist(pts[j],base)<probe) j+=e?-1:1;
    const q=pts[Math.max(0,Math.min(n-1,j))], d=dist(base,q)||1; return [(base[0]-q[0])/d,(base[1]-q[1])/d]; }
  const angle=(u,v)=>Math.acos(Math.max(-1,Math.min(1,u[0]*v[0]+u[1]*v[1])));

  function run(entities, opts){
    const gap=Math.max(1e-6,opts.gap??4), tol=opts.tol??1;
    // opciones para trabajar en cualquier unidad (DXF en mm/cm/in) y para CNC
    const snapOn=opts.snap!==false, maxA=opts.maxAngle??1.3, near=opts.near??0.5, probe=opts.probe??3, sameLayer=!!opts.sameLayer;
    const before=entities.length;
    const all=entities.filter(e=>e.type==='polyline'&&e.points.length>=2), keep=opts.keepClosed?all.filter(e=>e.closed):[];
    const ov=overlaps(all.filter(e=>!keep.includes(e)), tol); ov.polys.push(...keep);
    const closed=ov.polys.filter(p=>p.closed).map(p=>({...p,points:p.points.map(q=>[q[0],q[1]])}));
    const open=ov.polys.filter(p=>!p.closed).map(p=>({...p,points:p.points.map(q=>[q[0],q[1]])}));
    const E=[]; open.forEach((p,i)=>[0,1].forEach(e=>{ const n=p.points.length;
      E.push({i,e,pt:p.points[e?n-1:0],dir:outDir(p.points,e,probe),len:plen(p.points)}); }));
    // 2) emparejar extremos: candidatos dentro de 'gap' con dirección compatible; se elige primero el de menor coste
    const cell=gap*1.01, cm=new Map(), key=(x,y)=>x+','+y;
    E.forEach((x,id)=>{ const k=key(Math.floor(x.pt[0]/cell),Math.floor(x.pt[1]/cell)); (cm.get(k)||cm.set(k,[]).get(k)).push(id); });
    const cand=[];
    E.forEach((A,ia)=>{ const cx=Math.floor(A.pt[0]/cell), cy=Math.floor(A.pt[1]/cell);
      for (let x=cx-1;x<=cx+1;x++) for (let y=cy-1;y<=cy+1;y++) for (const ib of (cm.get(key(x,y))||[])){
        if (ib<=ia) continue; const B=E[ib]; if (A.i===B.i && (A.e===B.e || A.len<3*gap)) continue;
        if (sameLayer && open[A.i].layer!==open[B.i].layer) continue;      // nunca unir capas distintas
        const d=dist(A.pt,B.pt); if (d>gap) continue;
        let aA=0,aB=0;
        if (d>near){ const v=[(B.pt[0]-A.pt[0])/d,(B.pt[1]-A.pt[1])/d]; aA=angle(A.dir,v); aB=angle(B.dir,[-v[0],-v[1]]); if (aA>maxA||aB>maxA) continue; }
        else { aA=aB=angle(A.dir,[-B.dir[0],-B.dir[1]])/2; }   // extremos coincidentes: se prefiere la pareja más colineal (solo ordena, no rechaza)
        cand.push([d+2*(aA+aB),ia,ib]); } });
    cand.sort((a,b)=>a[0]-b[0]);
    const link=new Map(); let joined=0;
    for (const [,ia,ib] of cand){ if (link.has(ia)||link.has(ib)) continue; link.set(ia,ib); link.set(ib,ia); joined++;
      const A=E[ia],B=E[ib], m=[(A.pt[0]+B.pt[0])/2,(A.pt[1]+B.pt[1])/2]; A.pt[0]=B.pt[0]=m[0]; A.pt[1]=B.pt[1]=m[1]; }
    // 3) extremos sueltos: se pegan al punto más cercano de otra línea (o de otro extremo suelto)
    const g=grid(Math.max(4,gap*2)); open.forEach((p,i)=>{ for(let k=1;k<p.points.length;k++) g.add(p.points[k-1],p.points[k],i,k-1,p.points.length); });
    closed.forEach((p,i)=>{ const q=p.points.concat([p.points[0]]); for(let k=1;k<q.length;k++) g.add(q[k-1],q[k],-1-i); });
    let snapped=0;
    if (snapOn) E.forEach((A,ia)=>{ if (link.has(ia)) return; let best=null, bd=gap;
      for (const id of g.near(A.pt,gap)){ const s=g.segs[id]; if (s[2]===A.i){ const idx=A.e===0 ? s[3] : s[4]-2-s[3]; if (idx<4) continue; }   // la propia línea solo si está lejos del extremo (cierra lazos)
        const r=psd(A.pt,s[0],s[1]); if (r.d<bd){ bd=r.d; best=r.q; } }
      if (best && bd>1e-9){ A.pt[0]=best[0]; A.pt[1]=best[1]; snapped++; } });
    // 4) encadenar
    const vis=new Array(open.length).fill(false), res=[];
    function walk(i0,from0){
      let pts=[], i=i0, from=from0, closedLoop=false;
      for(;;){ vis[i]=true; let seq=open[i].points; if (from===1) seq=seq.slice().reverse();
        pts.push(...(pts.length?seq.slice(1):seq));
        const l=link.get(i*2+(from===0?1:0)); if (l===undefined) break;
        const j=l>>1; if (vis[j]){ closedLoop = j===i0; break; } i=j; from=l&1; }
      if (closedLoop && pts.length>3){ pts.pop(); res.push({...open[i0],points:pts,closed:true}); }
      else res.push({...open[i0],points:pts,closed:false});
    }
    open.forEach((_,i)=>{ if(vis[i]) return; if(!link.has(i*2)) walk(i,0); else if(!link.has(i*2+1)) walk(i,1); });
    open.forEach((_,i)=>{ if(!vis[i]) walk(i,0); });
    const out=closed.concat(res);
    return {polys:out, stats:{unidos:joined, ajustados:snapped, traslapes:ov.removed, exactos:ov.exact, antes:before, despues:out.length}};
  }
  return { run, overlaps };
})();
