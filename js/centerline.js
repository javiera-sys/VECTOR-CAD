// Zhang-Suen + extracción de polilíneas centrales (sin dependencias)
(typeof window!=='undefined' ? window : self).Centerline = (function(){

  // Zhang-Suen optimizado: solo reevalúa píxeles de borde (candidatos) en cada pasada,
  // en lugar de recorrer toda la imagen. Mismo resultado, mucho más rápido.
  function zhangSuen(bin, w, h){
    const N = w*h;
    const img = new Uint8Array(N);
    for (let i=0;i<N;i++) img[i] = bin[i] ? 1 : 0;
    const off = [-w-1,-w,-w+1,1,w+1,w,w-1,-1]; // 8 vecinos en sentido horario
    let cand = [];
    for (let y=1;y<h-1;y++) for (let x=1;x<w-1;x++){
      const i=y*w+x;
      if (!img[i]) continue;
      for (let k=0;k<8;k++) if (!img[i+off[k]]){ cand.push(i); break; }
    }
    const mark = new Uint8Array(N);

    function pass(list, p){
      const rem = [];
      for (const i of list){
        if (!img[i]) continue;
        const x=i%w, y=(i-x)/w;
        if (x<1||y<1||x>=w-1||y>=h-1) continue;
        const p2=img[i-w], p3=img[i-w+1], p4=img[i+1], p5=img[i+w+1],
              p6=img[i+w], p7=img[i+w-1], p8=img[i-1], p9=img[i-w-1];
        const B = p2+p3+p4+p5+p6+p7+p8+p9;
        if (B<2 || B>6) continue;
        const A = (!p2&&p3)+(!p3&&p4)+(!p4&&p5)+(!p5&&p6)+
                  (!p6&&p7)+(!p7&&p8)+(!p8&&p9)+(!p9&&p2);
        if (A!==1) continue;
        if (p===0){ if (p2&&p4&&p6) continue; if (p4&&p6&&p8) continue; }
        else      { if (p2&&p4&&p8) continue; if (p2&&p6&&p8) continue; }
        rem.push(i);
      }
      if (!rem.length) return {n:0, list};
      for (const i of rem) img[i]=0;
      // nuevos candidatos: los que siguen vivos + vecinos de lo removido
      const next=[];
      for (const i of list) if (img[i] && !mark[i]){ mark[i]=1; next.push(i); }
      for (const i of rem) for (let k=0;k<8;k++){
        const j=i+off[k];
        if (j>=0 && j<N && img[j] && !mark[j]){ mark[j]=1; next.push(j); }
      }
      for (const j of next) mark[j]=0;
      return {n:rem.length, list:next};
    }

    let guard = 0;
    while (cand.length && guard++ < 5000){
      const r0 = pass(cand,0); cand = r0.list;
      const r1 = pass(cand,1); cand = r1.list;
      if (r0.n + r1.n === 0) break;
    }
    return img;
  }

  // Quita píxeles "de esquina" redundantes (puntos simples) para que las líneas diagonales
  // no se partan en cientos de tramos de 1-2 px. Preserva la conectividad 8.
  function thinCorners(sk, w, h){
    const D=[[-1,-1],[0,-1],[1,-1],[1,0],[1,1],[0,1],[-1,1],[-1,0]];
    for (let it=0; it<2; it++){
      let ch=0;
      for (let y=1;y<h-1;y++) for (let x=1;x<w-1;x++){
        const i=y*w+x;
        if (!sk[i]) continue;
        const nb=[];
        for (const [dx,dy] of D) if (sk[i+dy*w+dx]) nb.push([dx,dy]);
        if (nb.length<2) continue;
        // componentes entre vecinos con adyacencia física 8
        const seen=new Array(nb.length).fill(false);
        let comps=0;
        for (let a=0;a<nb.length;a++){
          if (seen[a]) continue;
          comps++; const st=[a]; seen[a]=true;
          while (st.length){
            const c=st.pop();
            for (let b=0;b<nb.length;b++){
              if (!seen[b] && Math.abs(nb[b][0]-nb[c][0])<=1 && Math.abs(nb[b][1]-nb[c][1])<=1){ seen[b]=true; st.push(b); }
            }
          }
        }
        if (comps===1){ sk[i]=0; ch++; }
      }
      if (!ch) break;
    }
    return sk;
  }

  // Extrae polilíneas del esqueleto como grafo: los nodos son píxeles con grado != 2
  // y cada arista (tramo entre nodos) se recorre exactamente una vez.
  function skeletonToPolylines(sk, w, h){
    const N = w*h;
    const nbrs = (i)=>{
      const x=i%w, y=(i-x)/w, out=[];
      for (let dy=-1; dy<=1; dy++){
        const ny=y+dy; if (ny<0||ny>=h) continue;
        for (let dx=-1; dx<=1; dx++){
          if (!dx && !dy) continue;
          const nx=x+dx; if (nx<0||nx>=w) continue;
          const j=ny*w+nx; if (sk[j]) out.push(j);
        }
      }
      return out;
    };
    const adj = new Map(); // solo píxeles del esqueleto
    const nodes = [];
    for (let i=0;i<N;i++){
      if (!sk[i]) continue;
      const n = nbrs(i); adj.set(i,n);
      if (n.length!==2) nodes.push(i);
    }
    const usedEdge = new Set();
    const ek = (a,b)=> a<b ? a*N+b : b*N+a;
    const onPath = new Uint8Array(N);
    const polylines = [];
    const toPt = (i)=>[i%w, (i-(i%w))/w];

    function trace(start, first){
      const path=[start, first];
      usedEdge.add(ek(start,first));
      onPath[start]=1; onPath[first]=1;
      let prev=start, cur=first;
      while (adj.get(cur).length===2){
        const n = adj.get(cur);
        const nx = n[0]===prev ? n[1] : n[0];
        const k = ek(cur,nx);
        if (usedEdge.has(k)) break;
        usedEdge.add(k);
        path.push(nx); onPath[nx]=1;
        prev=cur; cur=nx;
        if (cur===start) break;
      }
      return path;
    }

    for (const s of nodes){
      for (const n of adj.get(s)){
        if (usedEdge.has(ek(s,n))) continue;
        polylines.push(trace(s,n).map(toPt));
      }
    }
    // ciclos puros (sin nodos), p. ej. círculos
    for (const [i,n] of adj){
      if (onPath[i] || n.length!==2) continue;
      const path = trace(i, n[0]);
      polylines.push(path.map(toPt));
    }
    return polylines;
  }

  function rdp(points, eps){
    if (points.length<3) return points;
    let dmax=0, idx=0;
    const [x1,y1]=points[0], [x2,y2]=points[points.length-1];
    const dx=x2-x1, dy=y2-y1;
    const den = Math.hypot(dx,dy) || 1e-9;
    for (let i=1;i<points.length-1;i++){
      const [px,py]=points[i];
      const d = Math.abs(dy*px - dx*py + x2*y1 - y2*x1)/den;
      if (d>dmax){ dmax=d; idx=i; }
    }
    if (dmax>eps){
      const left = rdp(points.slice(0,idx+1), eps);
      const right = rdp(points.slice(idx), eps);
      return left.slice(0,-1).concat(right);
    }
    return [points[0], points[points.length-1]];
  }

  // Elimina solo espuelas cortas (extremo libre) y motas aisladas; conserva conectores cortos entre nodos.
  function pruneShort(polylines, minLen){
    const cnt = new Map();
    const key = (p)=> p[0]+','+p[1];
    for (const p of polylines){
      for (const e of [p[0], p[p.length-1]]) cnt.set(key(e), (cnt.get(key(e))||0)+1);
    }
    const out=[];
    for (const p of polylines){
      let len=0;
      for (let i=1;i<p.length;i++) len += Math.hypot(p[i][0]-p[i-1][0], p[i][1]-p[i-1][1]);
      const free = cnt.get(key(p[0]))===1 || cnt.get(key(p[p.length-1]))===1;
      if (len>=minLen || !free) out.push(p);
    }
    return out;
  }

  // Suaviza la "escalera" de píxeles del esqueleto conservando esquinas (giro > 35° medido a ±3 puntos) y los extremos.
  function smoothPath(p, iters){
    if (!iters || p.length<7) return p;
    const n=p.length, K=3, corner=new Array(n).fill(false);
    for (let i=K;i<n-K;i++){ const a=p[i-K], b=p[i], c=p[i+K], u=Math.atan2(b[1]-a[1],b[0]-a[0]), v=Math.atan2(c[1]-b[1],c[0]-b[0]); let d=Math.abs(v-u); if (d>Math.PI) d=2*Math.PI-d; corner[i]=d>0.61; }
    let cur=p.map(q=>[q[0],q[1]]);
    for (let it=0;it<iters*2;it++){ const o=cur.map(q=>[q[0],q[1]]); for (let i=1;i<n-1;i++){ if (corner[i]) continue; cur[i]=[(o[i-1][0]+2*o[i][0]+o[i+1][0])/4,(o[i-1][1]+2*o[i][1]+o[i+1][1])/4]; } }
    return cur;
  }


  // ─────────────────────────────────────────────────────────────────────────────────────────
  // [REPARACIÓN DE VÉRTICES] El esqueleto (Zhang-Suen) se deforma donde varios trazos se juntan en ángulo agudo:
  // los trazos se funden en una mancha, el esqueleto no llega al vértice real y deja quiebres, rabitos y lazos diminutos
  // (justo lo que había que borrar a mano en las puntas de una estrella). Aquí se corrige así:
  //   1) de cada rama se toma su CUERPO recto (el tramo colineal más largo) y se descarta la parte deformada cercana a la unión;
  //   2) los extremos de ramas cercanos se agrupan (un grupo = una unión);
  //   3) el vértice de cada grupo es el punto que minimiza la distancia a las rectas de sus cuerpos (mínimos cuadrados),
  //      es decir, donde se cruzarían los trazos si se prolongaran rectos; se descartan las rectas que no concuerdan;
  //   4) cada rama termina EXACTAMENTE en ese vértice (misma coordenada → el Joiner las encadena sin huecos);
  //   5) se eliminan los lazos diminutos y los rabitos cortos que quedaron dentro de la unión.
  function repairJunctions(polys, w0, opt){
    opt = opt || {};
    const Rc = opt.radius ?? Math.max(6, 2.5*w0), minBody = opt.minBody ?? Math.max(8, 3*w0), maxMove = opt.maxMove ?? Math.max(12, 6*w0);
    const tailMax = opt.tailMax ?? Math.max(12, 5*w0), small = opt.small ?? (3*w0+4);
    const resTol = opt.resTol ?? (1.5 + 0.2*w0), straight = (opt.straightDeg ?? 4)*Math.PI/180, eps = opt.simplify ?? 1.2;
    const dist = (a,b)=>Math.hypot(a[0]-b[0], a[1]-b[1]);
    const len = (p,a=0,b=p.length-1)=>{ let l=0; for (let i=a+1;i<=b;i++) l+=dist(p[i],p[i-1]); return l; };
    const same = (a,b)=> a[0]===b[0] && a[1]===b[1];
    const P = polys.map(p=>p.map(q=>[q[0],q[1]]));
    const dead = new Array(P.length).fill(false);
    let nLoops = 0, nSpurs = 0, nJoin = 0;

    // lazos diminutos pegados a una unión (primer punto = último y perímetro corto): artefactos del esqueleto
    P.forEach((p,i)=>{ if (p.length>=3 && same(p[0],p[p.length-1]) && len(p) < 2*small){ dead[i]=true; nLoops++; } });

    // 1) cuerpo recto de cada rama: la cadena colineal (giros ≤ straight) más larga, con la cola deformada hasta el extremo ≤ tailMax
    const chain = new Array(P.length).fill(null);
    P.forEach((p,i)=>{
      if (dead[i] || p.length<2 || same(p[0],p[p.length-1])) return;
      const n=p.length; let best=null, a=0;
      while (a<n-1){
        let b=a+1;
        while (b<n-1){ const u=Math.atan2(p[b][1]-p[b-1][1],p[b][0]-p[b-1][0]), v=Math.atan2(p[b+1][1]-p[b][1],p[b+1][0]-p[b][0]); let d=Math.abs(v-u); if (d>Math.PI) d=2*Math.PI-d; if (d>straight) break; b++; }
        const L=len(p,a,b); if (L>=minBody && (!best || L>best.L)) best={a,b,L};
        a=b;
      }
      if (best){ const A=p[best.a], B=p[best.b], D=dist(A,B)||1; best.A=A; best.d=[(B[0]-A[0])/D,(B[1]-A[1])/D]; chain[i]=best; }
    });

    // extremos: cada rama aporta 2 (e=0 inicio, e=1 final)
    const ends = [];
    P.forEach((p,i)=>{ if (dead[i] || p.length<2 || same(p[0],p[p.length-1])) return;
      for (let e=0;e<2;e++){
        const c=chain[i], pt = e ? p[p.length-1] : p[0];
        const tail = c ? (e ? len(p,c.b) : len(p,0,c.a)) : Infinity;
        ends.push({ i, e, pt, c, valid: !!c && tail<=tailMax });
      } });

    // 2) agrupar extremos cercanos (enlace simple con rejilla)
    const par = ends.map((_,i)=>i), find = (x)=>{ while (par[x]!==x){ par[x]=par[par[x]]; x=par[x]; } return x; };
    const grid = new Map(), key = (x,y)=>x+','+y;
    ends.forEach((E,id)=>{ const k=key(Math.floor(E.pt[0]/Rc),Math.floor(E.pt[1]/Rc)); (grid.get(k)||grid.set(k,[]).get(k)).push(id); });
    ends.forEach((E,ia)=>{ const cx=Math.floor(E.pt[0]/Rc), cy=Math.floor(E.pt[1]/Rc);
      for (let x=cx-1;x<=cx+1;x++) for (let y=cy-1;y<=cy+1;y++) for (const ib of (grid.get(key(x,y))||[]))
        if (ib>ia && dist(E.pt,ends[ib].pt)<=Rc) par[find(ia)]=find(ib); });
    const groups = new Map(); ends.forEach((E,id)=>{ const r=find(id); (groups.get(r)||groups.set(r,[]).get(r)).push(id); });
    const gid = ends.map((_,id)=>find(id));

    // 3) vértice por mínimos cuadrados
    function solve(ms){
      let a=0,b=0,c=0,r1=0,r2=0;                              // M·V = Σ (I − d dᵀ)·p
      for (const E of ms){ const dx=E.c.d[0], dy=E.c.d[1], m11=1-dx*dx, m12=-dx*dy, m22=1-dy*dy, px=E.c.A[0], py=E.c.A[1];
        a+=m11; b+=m12; c+=m22; r1+=m11*px+m12*py; r2+=m12*px+m22*py; }
      const det=a*c-b*b, tr=a+c; if (det/(tr*tr)<0.001) return null;       // rectas casi paralelas: sin cruce fiable
      return [(c*r1-b*r2)/det, (a*r2-b*r1)/det];
    }
    const lineDist=(E,V)=> Math.abs((V[0]-E.c.A[0])*E.c.d[1]-(V[1]-E.c.A[1])*E.c.d[0]);
    const newEnd = P.map(()=>[null,null]);                    // vértice asignado a cada extremo de cada rama
    const fixedGroup = new Set();
    for (const [r,ids] of groups){
      let ms = ids.map(id=>ends[id]).filter(E=>E.valid), V = null;
      // dos puntas de la misma rama no deben fijar el mismo vértice
      const seen=new Set(); ms = ms.filter(E=>{ if (seen.has(E.i)) return false; seen.add(E.i); return true; });
      while (ms.length>=2){
        V = solve(ms); if (!V) break;
        let worst=-1, wd=resTol;
        ms.forEach((E,ix)=>{ const dl=lineDist(E,V), mv=dist(V,E.pt); const bad = dl>resTol ? dl : (mv>maxMove ? resTol+mv : 0); if (bad>wd || (bad>0 && worst<0)){ wd=bad; worst=ix; } });
        if (worst<0) break;
        ms.splice(worst,1); V=null;
      }
      if (!V || ms.length<2) continue;
      nJoin++; fixedGroup.add(r);
      for (const E of ms) newEnd[E.i][E.e] = V;
      // ramas largas sin cuerpo recto (curvas): su extremo se lleva al vértice si está cerca
      for (const id of ids){ const E=ends[id]; if (E.valid || newEnd[E.i][E.e]) continue;
        if (len(P[E.i])>=small && dist(V,E.pt)<=Rc*1.5) newEnd[E.i][E.e]=V; }
    }
    // reescritura: [V0 | P[0..a]] + interior + [V1 | P[b..fin]]
    P.forEach((p,i)=>{ const [V0,V1]=newEnd[i], c=chain[i]; if (dead[i] || (!V0 && !V1)) return;
      let pts;
      if (c && V0 && V1) pts = [V0].concat(p.slice(c.a+1,c.b), [V1]);
      else if (c && V0)  pts = [V0].concat(p.slice(c.a+1));
      else if (c && V1)  pts = p.slice(0,c.b).concat([V1]);
      else { pts = p.slice(); if (V0) pts[0]=V0; if (V1) pts[pts.length-1]=V1; }
      const s0=pts[0], s1=pts[pts.length-1]; pts = rdp(pts, eps); pts[0]=s0; pts[pts.length-1]=s1;
      P[i]=pts; });

    // 5) limpieza dentro de las uniones reparadas: fragmentos cortos que quedaron (rabitos y conectores internos)
    const byPoly = new Map(); ends.forEach((E,id)=>{ (byPoly.get(E.i)||byPoly.set(E.i,[]).get(E.i)).push(id); });
    for (const [i,ids] of byPoly){
      if (dead[i] || newEnd[i][0] || newEnd[i][1]) continue;
      const L=len(P[i]); if (L>=small) continue;
      const gs=ids.map(id=>gid[id]); const inFixed=gs.map(g=>fixedGroup.has(g));
      const free = gs.map(g=>groups.get(g).length===1);
      if ((inFixed[0] && inFixed[1] && gs[0]===gs[1]) || (inFixed[0] && free[1]) || (inFixed[1] && free[0]) || (inFixed[0]&&inFixed[1]&&L<w0*1.5+2)){ dead[i]=true; nSpurs++; }
    }
    const res = P.filter((p,i)=>!dead[i] && p.length>=2 && len(p)>1e-6);
    res.stats = {uniones:nJoin, lazos:nLoops, rabitos:nSpurs};
    return res;
  }

  function run(binData, w, h, params){
    const sk = thinCorners(zhangSuen(binData, w, h), w, h);
    // grosor medio del trazo = área / longitud del esqueleto (sirve para dimensionar la reparación de vértices)
    let area=0, skn=0; for (let i=0;i<binData.length;i++){ if (binData[i]) area++; if (sk[i]) skn++; }
    const w0 = Math.min(40, Math.max(1.5, skn ? area/skn : 1.5));
    let polys = skeletonToPolylines(sk, w, h);
    polys = pruneShort(polys, params.prune ?? 4);
    polys = polys.map(p=>smoothPath(p, params.smooth ?? 1));   // 0 = sin suavizado
    const eps = params.simplify ?? 1.2;
    // [CORRECCIÓN] Lazos cerrados (primer punto = último): rdp() los reducía a 2 puntos idénticos y se perdían.
    // Se dividen en el punto más lejano del inicio y se simplifica cada mitad.
    polys = polys.map(p=>{
      const a=p[0], b=p[p.length-1];
      if (p.length>3 && a[0]===b[0] && a[1]===b[1]){
        let idx=1, dm=-1;
        for (let i=1;i<p.length-1;i++){ const d=Math.hypot(p[i][0]-a[0], p[i][1]-a[1]); if (d>dm){ dm=d; idx=i; } }
        return rdp(p.slice(0,idx+1), eps).slice(0,-1).concat(rdp(p.slice(idx), eps));
      }
      return rdp(p, eps);
    });
    if (params.repair !== false){ const rep = repairJunctions(polys, w0, {simplify:eps}); polys = rep; run.lastStats = Object.assign({grosor:w0}, rep.stats); }
    return polys.map(p=> p.map(([x,y])=>[x,y]));
  }

  return { run, repairJunctions };
})();
