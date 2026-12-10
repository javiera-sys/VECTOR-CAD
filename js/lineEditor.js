// Editor de líneas: seleccionar/eliminar, borrar tramos o zonas, dibujar líneas, suavizar, enderezar y mover nodos.
// Trabaja sobre la geometría que muestra VectorEditor (imagen vectorizada o DXF importado). No modifica las entidades en
// su sitio: cada edición genera una lista nueva y avisa con el evento «vc:edit» para que app.js / dxfTool.js la adopten.
// La parte de operaciones (LineEditor.ops) es geometría pura y no depende de la página.
window.LineEditor = (function(){
  'use strict';
  const TAU = Math.PI*2, LAYER = 'LINEAS_CENTRALES';
  const D = (a,b)=> Math.hypot(a[0]-b[0], a[1]-b[1]);
  const clamp = (v,a,b)=> Math.max(a, Math.min(b, v));
  const lerp = (a,b,t)=> [a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t];

  // ───────────────────────── geometría base ─────────────────────────
  function arcSweep(e){                                   // barrido con signo (dir<0 = sentido antihorario del lienzo)
    const m = (x)=> ((x%TAU)+TAU)%TAU;
    let s = e.dir<0 ? -m(e.a1-e.a2) : m(e.a2-e.a1);
    if (s===0) s = e.dir<0 ? -TAU : TAU;
    return s;
  }
  function arcPoints(e, tol){
    const sw = arcSweep(e), r = Math.max(e.r, 1e-9);
    const step = 2*Math.acos(clamp(1 - (tol||0.2)/r, -1, 1)) || 0.1;
    const n = clamp(Math.ceil(Math.abs(sw)/step), 8, 720), out = [];
    for (let i=0;i<=n;i++){ const a = e.a1 + sw*i/n; out.push([e.cx + r*Math.cos(a), e.cy + r*Math.sin(a)]); }
    return out;
  }
  function circlePoints(e, tol){
    const r = Math.max(e.r, 1e-9), step = 2*Math.acos(clamp(1 - (tol||0.2)/r, -1, 1)) || 0.1;
    const n = clamp(Math.ceil(TAU/step), 16, 720), out = [];
    for (let i=0;i<n;i++){ const a = TAU*i/n; out.push([e.cx + r*Math.cos(a), e.cy + r*Math.sin(a)]); }
    return out;
  }
  // cualquier entidad como polilínea {points, closed, layer} (líneas, arcos y círculos se muestrean)
  function toPoly(e, tol){
    if (e.type==='polyline') return {points:e.points, closed:!!e.closed, layer:e.layer};
    if (e.type==='line') return {points:[e.a, e.b], closed:false, layer:e.layer};
    if (e.type==='arc') return {points:arcPoints(e, tol), closed:false, layer:e.layer};
    if (e.type==='circle') return {points:circlePoints(e, tol), closed:true, layer:e.layer};
    return null;
  }
  const mkPoly = (points, closed, layer)=> ({type:'polyline', points, closed:!!closed, layer: layer || LAYER});

  function segDist(p, a, b){
    const dx=b[0]-a[0], dy=b[1]-a[1], L=dx*dx+dy*dy;
    let t = L ? ((p[0]-a[0])*dx + (p[1]-a[1])*dy)/L : 0; t = clamp(t,0,1);
    const q=[a[0]+dx*t, a[1]+dy*t];
    return {d:D(p,q), t, q};
  }
  function segCount(pl){ const n=pl.points.length; return pl.closed ? n : n-1; }
  function segAt(pl, i){ const n=pl.points.length; return [pl.points[i], pl.points[(i+1)%n]]; }

  // entidad más cercana a p dentro de tol → {i, seg, d, q}
  function hit(ents, p, tol){
    let best = null;
    const take = (i, seg, d, q)=>{ if (d<=tol && (!best || d<best.d)) best = {i, seg, d, q}; };
    ents.forEach((e,i)=>{
      if (e.type==='polyline' || e.type==='line'){
        const pl = toPoly(e); for (let s=0;s<segCount(pl);s++){ const [a,b]=segAt(pl,s), r=segDist(p,a,b); take(i,s,r.d,r.q); }
      } else if (e.type==='circle'){
        const d = Math.abs(D(p,[e.cx,e.cy]) - e.r); const a=Math.atan2(p[1]-e.cy,p[0]-e.cx); take(i,0,d,[e.cx+e.r*Math.cos(a), e.cy+e.r*Math.sin(a)]);
      } else if (e.type==='arc'){
        const pts = arcPoints(e, Math.max(tol*0.3, 1e-6));
        for (let s=0;s<pts.length-1;s++){ const r=segDist(p,pts[s],pts[s+1]); take(i,0,r.d,r.q); }
      }
    });
    return best;
  }
  // nodo (vértice de polilínea o extremo de línea) más cercano a p → {i, v, pt, d}
  function hitNode(ents, p, tol){
    let best=null;
    ents.forEach((e,i)=>{
      const pts = e.type==='polyline' ? e.points : e.type==='line' ? [e.a,e.b] : null; if (!pts) return;
      pts.forEach((q,v)=>{ const d=D(p,q); if (d<=tol && (!best || d<best.d)) best={i,v,pt:q,d}; });
    });
    return best;
  }
  // punto de imán: nodos primero, luego el punto más cercano de cualquier línea → [x,y,tipo] o null
  function snap(ents, p, tol, useSegments){
    let bn=null, bd=tol;
    const node=(q)=>{ const d=D(p,q); if (d<bd){ bd=d; bn=q; } };
    ents.forEach(e=>{
      if (e.type==='polyline') e.points.forEach(node);
      else if (e.type==='line'){ node(e.a); node(e.b); }
      else if (e.type==='arc'){ node([e.sx,e.sy]); node([e.ex,e.ey]); }
    });
    if (bn) return [bn[0], bn[1], 'nodo'];
    if (!useSegments) return null;
    const h = hit(ents, p, tol); return h ? [h.q[0], h.q[1], 'linea'] : null;
  }
  function bbox(pts){ let a=1e18,b=1e18,c=-1e18,d=-1e18; for (const q of pts){ if(q[0]<a)a=q[0]; if(q[0]>c)c=q[0]; if(q[1]<b)b=q[1]; if(q[1]>d)d=q[1]; } return {x0:a,y0:b,x1:c,y1:d}; }

  // ───────────────────────── recorte contra un rectángulo ─────────────────────────
  function clipSeg(a, b, R){                               // Liang–Barsky: tramo [t0,t1] del segmento dentro del rectángulo, o null
    let t0=0, t1=1; const dx=b[0]-a[0], dy=b[1]-a[1];
    const P=[-dx, dx, -dy, dy], Q=[a[0]-R.x0, R.x1-a[0], a[1]-R.y0, R.y1-a[1]];
    for (let k=0;k<4;k++){
      if (P[k]===0){ if (Q[k]<0) return null; }
      else { const t=Q[k]/P[k]; if (P[k]<0){ if (t>t1) return null; if (t>t0) t0=t; } else { if (t<t0) return null; if (t<t1) t1=t; } }
    }
    return t0<=t1 ? [t0,t1] : null;
  }
  function normRect(r){ return {x0:Math.min(r.x0,r.x1), y0:Math.min(r.y0,r.y1), x1:Math.max(r.x0,r.x1), y1:Math.max(r.y0,r.y1)}; }
  function touchesRect(e, R){
    const pl = toPoly(e, 0.5); if (!pl) return false;
    const n=pl.points.length; if (n===1) return pl.points[0][0]>=R.x0&&pl.points[0][0]<=R.x1&&pl.points[0][1]>=R.y0&&pl.points[0][1]<=R.y1;
    for (let s=0;s<segCount(pl);s++){ const [a,b]=segAt(pl,s); if (clipSeg(a,b,R)) return true; }
    return false;
  }

  // quita de una polilínea todo lo que cae dentro del rectángulo → {touched, pieces:[[pts]], keptClosed}
  function eraseInPoly(pl, R){
    const pts=pl.points, n=pts.length, S=segCount(pl), pieces=[]; let cur=null, touched=false, firstStartsAtOrigin=false;
    const push=(q)=>{ if (!cur) cur=[q]; else if (D(cur[cur.length-1],q)>1e-9) cur.push(q); };
    const cut=()=>{ if (cur && cur.length>=2) pieces.push(cur); cur=null; };
    for (let s=0;s<S;s++){
      const a=pts[s], b=pts[(s+1)%n], c=clipSeg(a,b,R);
      if (!c){ if (s===0) firstStartsAtOrigin=true; push(a); push(b); continue; }
      touched=true;
      if (c[0]>1e-9){ if (s===0) firstStartsAtOrigin=true; push(a); push(lerp(a,b,c[0])); }
      cut();
      if (c[1]<1-1e-9){ cur=[lerp(a,b,c[1])]; push(b); }
    }
    if (!touched) return {touched:false, pieces:[], keptClosed:pl.closed};
    if (pl.closed && cur && pieces.length && firstStartsAtOrigin && D(cur[cur.length-1], pts[0])<1e-9){   // el lazo se abrió: une cola y cabeza
      const head=pieces.shift(); cur = cur.concat(head.slice(1));
    }
    cut();
    return {touched:true, pieces, keptClosed:false};
  }

  // ───────────────────────── operaciones de edición (devuelven listas nuevas) ─────────────────────────
  function removeIndices(ents, set){ return ents.filter((_,i)=>!set.has(i)); }

  function eraseSegment(ents, i, seg){
    const e=ents[i]; if (!e) return {entities:ents, changed:0};
    if (e.type!=='polyline') return {entities:removeIndices(ents,new Set([i])), changed:1};   // línea suelta, arco o círculo: se quita completo
    const pts=e.points, n=pts.length, out=ents.slice(), rep=[];
    if (e.closed){ const open=[]; for (let k=1;k<=n;k++) open.push(pts[(seg+k)%n]); rep.push(mkPoly(open,false,e.layer)); }
    else { const A=pts.slice(0,seg+1), B=pts.slice(seg+1); if (A.length>=2) rep.push(mkPoly(A,false,e.layer)); if (B.length>=2) rep.push(mkPoly(B,false,e.layer)); }
    out.splice(i,1,...rep); return {entities:out, changed:1};
  }

  function eraseRect(ents, rect){
    const R=normRect(rect), out=[]; let changed=0;
    for (const e of ents){
      const pl = toPoly(e, 0.2);
      if (!pl){ out.push(e); continue; }
      const r = eraseInPoly(pl, R);
      if (!r.touched){ out.push(e); continue; }
      changed++;
      for (const pts of r.pieces) out.push(mkPoly(pts,false,e.layer));
    }
    return {entities:out, changed};
  }

  function addPolyline(ents, pts, closed){
    const c=[]; for (const q of pts) if (!c.length || D(c[c.length-1],q)>1e-9) c.push([q[0],q[1]]);
    if (closed && c.length>1 && D(c[0],c[c.length-1])<1e-9) c.pop();
    if (c.length<2 || (closed && c.length<3)) return {entities:ents, changed:0};
    return {entities:ents.concat([mkPoly(c, closed, LAYER)]), changed:1};
  }

  function moveNode(ents, from, to, tol){
    let changed=0;
    const out = ents.map(e=>{
      if (e.type==='polyline'){
        let hitAny=false; const pts=e.points.map(q=>{ if (D(q,from)<=tol){ hitAny=true; return [to[0],to[1]]; } return q; });
        if (hitAny){ changed++; return Object.assign({}, e, {points:pts}); }
      } else if (e.type==='line'){
        const ha=D(e.a,from)<=tol, hb=D(e.b,from)<=tol;
        if (ha||hb){ changed++; return Object.assign({}, e, {a:ha?[to[0],to[1]]:e.a, b:hb?[to[0],to[1]]:e.b}); }
      }
      return e;
    });
    return {entities:out, changed};
  }

  // ── pincel: vértices dentro del recorrido del pincel ──
  function nearPath(q, path, r){
    if (path.length===1) return D(q,path[0])<=r;
    for (let k=0;k<path.length-1;k++) if (segDist(q,path[k],path[k+1]).d<=r) return true;
    return false;
  }
  function pinnedMap(ents, q){                              // vértices compartidos entre entidades (uniones) → se conservan fijos
    const m=new Map(), key=(p)=>Math.round(p[0]/q)+','+Math.round(p[1]/q), add=(p)=>{ const k=key(p); m.set(k,(m.get(k)||0)+1); };
    ents.forEach(e=>{ if (e.type==='polyline') e.points.forEach(add); else if (e.type==='line'){ add(e.a); add(e.b); } else if (e.type==='arc'){ add([e.sx,e.sy]); add([e.ex,e.ey]); } });
    return {isPinned:(p)=> (m.get(key(p))||0)>=2};
  }

  // redondea las esquinas marcadas con una curva de Bézier cuadrática (corte máximo = maxCut, nunca más de la mitad del tramo vecino)
  function roundCorners(pts, closed, sel, pinned, maxCut){
    const n=pts.length, out=[], ix=(i)=>((i%n)+n)%n;
    const movable=(i)=> sel(i) && !pinned(i) && (closed || (i>0 && i<n-1));
    for (let i=0;i<n;i++){
      const V=pts[i];
      if (!movable(i)){ out.push(V); continue; }
      const P=pts[ix(i-1)], N=pts[ix(i+1)], l1=D(P,V), l2=D(V,N);
      if (l1<1e-9 || l2<1e-9){ out.push(V); continue; }
      const u=[(P[0]-V[0])/l1,(P[1]-V[1])/l1], w=[(N[0]-V[0])/l2,(N[1]-V[1])/l2];
      const turn = Math.PI - Math.acos(clamp(u[0]*w[0]+u[1]*w[1], -1, 1));           // 0 = recto
      if (turn < 0.035){ out.push(V); continue; }                                    // < 2°: ya está recto
      const c1 = movable(ix(i-1)) ? 0.5*l1 : 0.95*l1, c2 = movable(ix(i+1)) ? 0.5*l2 : 0.95*l2;
      const t = Math.min(maxCut, c1, c2);
      const A=[V[0]+u[0]*t, V[1]+u[1]*t], B=[V[0]+w[0]*t, V[1]+w[1]*t];
      const m = clamp(Math.ceil(turn/(Math.PI/10)), 2, 10);                   // ≈18° por paso: curva suave sin llenar el DXF de puntos
      for (let k=0;k<=m;k++){ const s=k/m, a=(1-s)*(1-s), b=2*s*(1-s), c=s*s; out.push([a*A[0]+b*V[0]+c*B[0], a*A[1]+b*V[1]+c*B[1]]); }
    }
    // el final de una curva y el inicio de la siguiente pueden coincidir: se quitan los puntos repetidos (segmentos de largo cero)
    const clean=[]; for (const q of out) if (!clean.length || D(clean[clean.length-1],q)>1e-9) clean.push(q);
    if (closed && clean.length>1 && D(clean[0],clean[clean.length-1])<=1e-9) clean.pop();
    return clean;
  }

  function brushEdit(ents, path, r, mode, opt){
    opt = opt || {}; const strength = clamp(opt.strength==null ? 0.6 : opt.strength, 0.05, 1), keepJoins = opt.keepJoins!==false;
    const pins = pinnedMap(ents, Math.max(1e-6, r*0.02)), maxCut = r*strength;
    let changed=0;
    const out = ents.map(e=>{
      if (e.type!=='polyline') return e;
      const pts=e.points, n=pts.length; if (n<3 && !e.closed) return e;
      const selA = pts.map(q=>nearPath(q,path,r));
      if (!selA.some(Boolean)) return e;
      const pinned = (i)=> keepJoins && pins.isPinned(pts[((i%n)+n)%n]);
      const sel = (i)=> selA[((i%n)+n)%n];
      let np;
      if (mode==='smooth') np = roundCorners(pts, e.closed, sel, pinned, maxCut);
      else {                                                                          // enderezar: quita los vértices intermedios marcados
        np = pts.filter((q,i)=> !(sel(i) && !pinned(i) && (e.closed || (i>0 && i<n-1))));
        if (np.length < (e.closed?3:2)) return e;
      }
      if (np.length===n && np.every((q,i)=>q===pts[i])) return e;
      changed++; return Object.assign({}, e, {points:np});
    });
    return {entities:out, changed};
  }
  const smooth    = (ents,path,r,opt)=> brushEdit(ents,path,r,'smooth',opt);
  const straighten= (ents,path,r,opt)=> brushEdit(ents,path,r,'straight',opt);

  const ops = { arcPoints, circlePoints, toPoly, hit, hitNode, snap, touchesRect, eraseSegment, eraseRect, addPolyline,
                moveNode, smooth, straighten, removeIndices, clipSeg, normRect, roundCorners, segDist };

  // ───────────────────────── interfaz (solo si hay página) ─────────────────────────
  if (typeof document !== 'undefined' && document.getElementById('view')) init();
  function init(){
    const $ = (id)=>document.getElementById(id), VE = window.VectorEditor;
    const S = { tool:null, sel:new Set(), hover:null, last:null, undo:[], redo:[], drag:null, line:[], cursor:null, brush:[], snapPt:null, shift:false };
    const opts = ()=>({ snap:$('edSnap').checked, keep:$('edKeep').checked, radius:+$('edRadius').value, strength:(+$('edStrength').value)/100 });
    const zoom = ()=> VE.getZoom();
    const tolW = ()=> 8/zoom();                                    // tolerancia de selección: 8 px de pantalla
    const log = (m)=>{ const el=$('log'); if (!el){ console.log(m); return; } const d=document.createElement('div'); d.textContent=m; d.className=/^(aviso|sin )/i.test(m)?'l-warn':'l-ok'; el.appendChild(d); el.scrollTop=el.scrollHeight; };

    // barra de herramientas
    const css = document.createElement('style');
    css.textContent = '.edit-toolbar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:5px 10px;background:var(--panel,#161a22);border-bottom:1px solid var(--line,#2a303c);font-size:12px}'+
      '.edit-toolbar .tg{display:flex;gap:4px;align-items:center}.edit-toolbar .et{color:var(--muted,#8b93a1);font-size:11px;text-transform:uppercase;letter-spacing:.06em}'+
      '.edit-toolbar button.on{background:#1f3558;border-color:var(--blue,#4c8dff);color:#cfe0ff}'+
      '.edit-toolbar button kbd{margin-left:5px;font:10px/1 monospace;opacity:.6}'+
      '.edit-toolbar label{display:flex;align-items:center;gap:5px;color:var(--muted,#8b93a1);margin:0}.edit-toolbar input[type=range]{width:84px}'+
      '.edit-hint{flex-basis:100%;color:var(--muted,#8b93a1);font-size:11px;min-height:14px}';
    document.head.appendChild(css);
    const bar = document.createElement('div'); bar.className='edit-toolbar'; bar.id='editBar';
    bar.innerHTML =
      '<span class="et">Editar</span><div class="tg">'+
      [['select','Seleccionar','V'],['erase','Borrador','B'],['line','Línea','L'],['smooth','Suavizar','S'],['straight','Enderezar','R'],['node','Mover nodo','N']]
        .map(t=>`<button type="button" data-tool="${t[0]}" title="${t[1]} (${t[2]})">${t[1]}<kbd>${t[2]}</kbd></button>`).join('')+
      '</div><div class="tg"><button type="button" id="edDelete" title="Eliminar lo seleccionado (Supr)">Eliminar</button>'+
      '<button type="button" id="edUndo" title="Deshacer edición (Ctrl+Z)">↶</button><button type="button" id="edRedo" title="Rehacer edición (Ctrl+Y)">↷</button></div>'+
      '<label><input type="checkbox" id="edSnap" checked> Imán</label>'+
      '<label><input type="checkbox" id="edKeep" checked title="Los vértices compartidos por varias líneas no se mueven al suavizar o enderezar"> Mantener uniones</label>'+
      '<label>Pincel <input type="range" id="edRadius" min="6" max="120" value="30"></label>'+
      '<label>Fuerza <input type="range" id="edStrength" min="10" max="100" value="60"></label>'+
      '<span class="edit-hint" id="edHint"></span>';
    const tb = document.querySelector('.workspace .toolbar'); (tb && tb.parentNode) ? tb.parentNode.insertBefore(bar, tb.nextSibling) : document.body.appendChild(bar);

    const HINT = {
      none:'Mano: arrastra para mover la vista (rueda = zoom). Elige una herramienta para editar. Barra espaciadora o botón central = mover la vista.',
      select:'Clic: seleccionar · Mayús: sumar o quitar · arrastra una caja para seleccionar varias · Supr: eliminar lo seleccionado.',
      erase:'Clic sobre un tramo: lo borra · arrastra una caja: borra todo lo que quede dentro (corta las líneas en el borde de la caja).',
      line:'Clic: poner puntos (imán a nodos y líneas) · Mayús: 0°/45°/90° · Enter, doble clic o clic derecho: terminar · clic en el primer punto: cerrar · Retroceso: quitar punto · Esc: cancelar.',
      smooth:'Pasa el pincel sobre esquinas o zonas dentadas para redondearlas. «Fuerza» = cuánto se redondea; «Pincel» = tamaño.',
      straight:'Pasa el pincel sobre una zona irregular: se quitan los vértices intermedios y queda recta entre los puntos vecinos.',
      node:'Arrastra un nodo para moverlo (con imán). Las líneas que comparten ese nodo se mueven juntas.' };

    const ents = ()=> VE.getEntities();
    function syncState(){ if (S.last !== ents()){ S.last = ents(); S.sel.clear(); S.hover=null; S.line=[]; S.drag=null; S.brush=[]; } }
    function buttons(){ $('edUndo').disabled = !S.undo.length; $('edRedo').disabled = !S.redo.length; $('edDelete').disabled = !S.sel.size;
      bar.querySelectorAll('[data-tool]').forEach(b=>b.classList.toggle('on', b.dataset.tool===S.tool)); $('edHint').textContent = HINT[S.tool||'none']; }
    function commit(list, label){
      const before = ents(); VE.setEntities(list); S.last = list; S.sel.clear(); S.hover=null;
      S.undo.push({before, after:list}); if (S.undo.length>100) S.undo.shift(); S.redo.length=0;
      window.dispatchEvent(new CustomEvent('vc:edit', {detail:{before, entities:list, label, kind:'edit'}}));
      log('Edición: '+label); buttons(); VE.draw();
    }
    function stale(){ S.undo.length=0; S.redo.length=0; buttons(); log('Aviso: la geometría cambió desde otra herramienta; el historial de edición se reinició.'); }
    function doUndo(){
      syncState(); const st = S.undo[S.undo.length-1]; if (!st) return;
      if (st.after !== ents()){ stale(); return; }
      S.undo.pop(); VE.setEntities(st.before); S.last = st.before; S.sel.clear(); S.redo.push(st);
      window.dispatchEvent(new CustomEvent('vc:edit', {detail:{before:st.after, entities:st.before, label:'undo', kind:'undo'}}));
      log('Edición: deshacer'); buttons(); VE.draw();
    }
    function doRedo(){
      syncState(); const st = S.redo[S.redo.length-1]; if (!st) return;
      if (st.before !== ents()){ stale(); return; }
      S.redo.pop(); VE.setEntities(st.after); S.last = st.after; S.sel.clear(); S.undo.push(st);
      window.dispatchEvent(new CustomEvent('vc:edit', {detail:{before:st.before, entities:st.after, label:'redo', kind:'redo'}}));
      log('Edición: rehacer'); buttons(); VE.draw();
    }

    function snapped(p, e){
      const o=opts(); let q=[p.x,p.y];
      if (o.snap){ const s = snap(ents(), q, 10/zoom(), true); S.snapPt = s; if (s) q=[s[0],s[1]]; } else S.snapPt=null;
      if (S.tool==='line' && S.line.length && e && e.shiftKey){                               // ortogonal / 45°
        const a=S.line[S.line.length-1], dx=q[0]-a[0], dy=q[1]-a[1], L=Math.hypot(dx,dy), ang=Math.round(Math.atan2(dy,dx)/(Math.PI/4))*(Math.PI/4);
        q=[a[0]+L*Math.cos(ang), a[1]+L*Math.sin(ang)]; S.snapPt=null;
      }
      return q;
    }
    const selectedCount = ()=> S.sel.size;

    // ── herramientas ──
    const T = {};
    T.select = {
      cursor:'default',
      down(p,e){ syncState(); S.drag={x:p.x,y:p.y,x1:p.x,y1:p.y,shift:e.shiftKey}; },
      move(p){ if (S.drag){ S.drag.x1=p.x; S.drag.y1=p.y; } else { const h=hit(ents(),[p.x,p.y],tolW()); S.hover = h?h.i:null; } VE.draw(); },
      up(p){
        const d=S.drag; S.drag=null; if (!d) return;
        const moved = Math.hypot(d.x1-d.x, d.y1-d.y)*zoom() > 4;
        if (!moved){ const h=hit(ents(),[d.x,d.y],tolW());
          if (h){ if (d.shift){ S.sel.has(h.i)?S.sel.delete(h.i):S.sel.add(h.i); } else { S.sel.clear(); S.sel.add(h.i); } }
          else if (!d.shift) S.sel.clear(); }
        else { const R=normRect({x0:d.x,y0:d.y,x1:d.x1,y1:d.y1}); if (!d.shift) S.sel.clear(); ents().forEach((en,i)=>{ if (touchesRect(en,R)) S.sel.add(i); }); }
        buttons(); VE.draw();
      },
      draw(ctx,z){ drawSel(ctx,z); if (S.drag) rectBox(ctx,z,S.drag,'#4c8dff'); }
    };
    T.erase = {
      cursor:'crosshair',
      down(p){ syncState(); S.drag={x:p.x,y:p.y,x1:p.x,y1:p.y}; },
      move(p){ if (S.drag){ S.drag.x1=p.x; S.drag.y1=p.y; } else S.hover = hit(ents(),[p.x,p.y],tolW()); VE.draw(); },
      up(p){
        const d=S.drag; S.drag=null; if (!d) return;
        const moved = Math.hypot(d.x1-d.x, d.y1-d.y)*zoom() > 4;
        if (!moved){ const h=hit(ents(),[d.x,d.y],tolW()); if (!h){ VE.draw(); return; }
          const r=eraseSegment(ents(),h.i,h.seg); commit(r.entities,'tramo borrado'); }
        else { const r=eraseRect(ents(),{x0:d.x,y0:d.y,x1:d.x1,y1:d.y1}); if (r.changed) commit(r.entities,`zona borrada (${r.changed} entidades afectadas)`); else { log('Aviso: no había líneas dentro de la caja.'); VE.draw(); } }
      },
      draw(ctx,z){ const h=S.hover; if (h && !S.drag) hiSeg(ctx,z,h,'#ff5d5d'); if (S.drag) rectBox(ctx,z,S.drag,'#ff5d5d'); }
    };
    T.line = {
      cursor:'crosshair',
      down(p,e){ syncState(); const q=snapped(p,e);
        if (S.line.length>=3 && D(q,S.line[0])<=10/zoom()){ finishLine(true); return; }
        if (!S.line.length || D(q,S.line[S.line.length-1])>1e-9) S.line.push(q); S.cursor=q; VE.draw(); },
      move(p,e){ S.cursor=snapped(p,e); VE.draw(); },
      up(){}, dblclick(){ finishLine(false); }, rightclick(){ finishLine(false); },
      draw(ctx,z){
        ctx.save(); ctx.lineWidth=1.5/z; ctx.strokeStyle='#ffd54a'; ctx.setLineDash([6/z,4/z]);
        if (S.line.length){ ctx.beginPath(); ctx.moveTo(S.line[0][0],S.line[0][1]); for (let i=1;i<S.line.length;i++) ctx.lineTo(S.line[i][0],S.line[i][1]); if (S.cursor) ctx.lineTo(S.cursor[0],S.cursor[1]); ctx.stroke(); }
        ctx.setLineDash([]); ctx.fillStyle='#ffd54a'; S.line.forEach(q=>{ ctx.beginPath(); ctx.arc(q[0],q[1],3/z,0,TAU); ctx.fill(); });
        if (S.snapPt){ ctx.strokeStyle='#4dd0e1'; ctx.beginPath(); if (S.snapPt[2]==='nodo') ctx.rect(S.snapPt[0]-5/z,S.snapPt[1]-5/z,10/z,10/z); else ctx.arc(S.snapPt[0],S.snapPt[1],5/z,0,TAU); ctx.stroke(); }
        ctx.restore(); }
    };
    function finishLine(closed){
      const pts=S.line.slice(); S.line=[]; S.cursor=null;
      if (pts.length<2){ VE.draw(); return; }
      const r=addPolyline(ents(),pts,closed); if (r.changed) commit(r.entities, closed?'contorno cerrado agregado':`línea agregada (${pts.length} puntos)`); else VE.draw();
    }
    const brush = (mode)=>({
      cursor:'none',
      down(p){ syncState(); S.brush=[[p.x,p.y]]; S.cursor=[p.x,p.y]; S.drag=true; VE.draw(); },
      move(p){ S.cursor=[p.x,p.y]; if (S.drag){ const l=S.brush[S.brush.length-1], r=opts().radius/zoom(); if (D(l,S.cursor)>r*0.25) S.brush.push(S.cursor); } VE.draw(); },
      up(p){
        if (!S.drag) return; S.drag=false; const path=S.brush.slice(); S.brush=[]; if (!path.length) return;
        const o=opts(), r=o.radius/zoom(), res = mode==='smooth' ? smooth(ents(),path,r,{strength:o.strength,keepJoins:o.keep}) : straighten(ents(),path,r,{keepJoins:o.keep});
        if (res.changed) commit(res.entities, (mode==='smooth'?'suavizado':'enderezado')+` (${res.changed} líneas)`);
        else { log('Aviso: nada que '+(mode==='smooth'?'suavizar':'enderezar')+' ahí'+(o.keep?' (las uniones se mantienen fijas; desmarca «Mantener uniones» si quieres moverlas)':'')+'.'); VE.draw(); }
      },
      draw(ctx,z){
        if (!S.cursor) return; const r=opts().radius/z; ctx.save();
        if (S.brush.length>1){ ctx.strokeStyle='rgba(255,213,74,.25)'; ctx.lineWidth=2*r; ctx.lineCap='round'; ctx.lineJoin='round'; ctx.beginPath(); ctx.moveTo(S.brush[0][0],S.brush[0][1]); S.brush.forEach(q=>ctx.lineTo(q[0],q[1])); ctx.stroke(); }
        ctx.strokeStyle= mode==='smooth' ? '#ffd54a' : '#4dd0e1'; ctx.lineWidth=1.5/z; ctx.beginPath(); ctx.arc(S.cursor[0],S.cursor[1],r,0,TAU); ctx.stroke(); ctx.restore(); }
    });
    T.smooth = brush('smooth'); T.straight = brush('straight');
    T.node = {
      cursor:'crosshair',
      down(p){ syncState(); const h=hitNode(ents(),[p.x,p.y],12/zoom()); if (h){ S.drag={from:h.pt, to:h.pt}; } VE.draw(); },
      move(p,e){ if (S.drag){ S.drag.to=snapped(p,e); } else { const h=hitNode(ents(),[p.x,p.y],12/zoom()); S.hover = h?h.pt:null; } VE.draw(); },
      up(){ const d=S.drag; S.drag=null; if (!d) return; if (D(d.from,d.to)*zoom()<2){ VE.draw(); return; }
        const r=moveNode(ents(), d.from, d.to, Math.max(1e-6, 1/zoom()*0.3)); if (r.changed) commit(r.entities, `nodo movido (${r.changed} entidades)`); else VE.draw(); },
      draw(ctx,z){ ctx.save(); ctx.lineWidth=1.5/z;
        if (S.drag){ ctx.strokeStyle='#ffd54a'; ctx.setLineDash([5/z,4/z]); ctx.beginPath(); ctx.moveTo(S.drag.from[0],S.drag.from[1]); ctx.lineTo(S.drag.to[0],S.drag.to[1]); ctx.stroke(); ctx.setLineDash([]); ctx.beginPath(); ctx.arc(S.drag.to[0],S.drag.to[1],5/z,0,TAU); ctx.stroke(); }
        else if (S.hover && Array.isArray(S.hover)){ ctx.strokeStyle='#4dd0e1'; ctx.beginPath(); ctx.arc(S.hover[0],S.hover[1],6/z,0,TAU); ctx.stroke(); }
        if (S.snapPt && S.drag){ ctx.strokeStyle='#4dd0e1'; ctx.strokeRect(S.snapPt[0]-5/z,S.snapPt[1]-5/z,10/z,10/z); }
        ctx.restore(); }
    };

    // dibujo auxiliar
    function strokeEntity(ctx,e){
      const pl=toPoly(e,0.3); if (!pl||!pl.points.length) return; ctx.beginPath(); ctx.moveTo(pl.points[0][0],pl.points[0][1]);
      for (let i=1;i<pl.points.length;i++) ctx.lineTo(pl.points[i][0],pl.points[i][1]); if (pl.closed) ctx.closePath(); ctx.stroke();
    }
    function drawSel(ctx,z){
      syncState(); ctx.save(); ctx.lineWidth=3/z; ctx.strokeStyle='#ff9f1a'; S.sel.forEach(i=>{ if (ents()[i]) strokeEntity(ctx,ents()[i]); });
      if (S.hover!=null && !S.sel.has(S.hover) && ents()[S.hover]){ ctx.lineWidth=2.5/z; ctx.strokeStyle='rgba(255,159,26,.55)'; strokeEntity(ctx,ents()[S.hover]); } ctx.restore();
    }
    function hiSeg(ctx,z,h,col){
      const e=ents()[h.i]; if (!e) return; ctx.save(); ctx.lineWidth=3.5/z; ctx.strokeStyle=col;
      if (e.type==='polyline'||e.type==='line'){ const pl=toPoly(e), [a,b]=segAt(pl,h.seg); ctx.beginPath(); ctx.moveTo(a[0],a[1]); ctx.lineTo(b[0],b[1]); ctx.stroke(); } else strokeEntity(ctx,e);
      ctx.restore();
    }
    function rectBox(ctx,z,d,col){ ctx.save(); ctx.strokeStyle=col; ctx.fillStyle=col+'22'; ctx.lineWidth=1/z; ctx.setLineDash([5/z,3/z]);
      const x=Math.min(d.x,d.x1), y=Math.min(d.y,d.y1), w=Math.abs(d.x1-d.x), h=Math.abs(d.y1-d.y); ctx.fillRect(x,y,w,h); ctx.strokeRect(x,y,w,h); ctx.restore(); }

    function setTool(name){
      if (name===S.tool) name=null;
      S.tool=name; S.drag=null; S.line=[]; S.brush=[]; S.hover=null; S.cursor=null; S.snapPt=null;
      VE.setTool(name ? T[name] : null); buttons();
    }
    bar.querySelectorAll('[data-tool]').forEach(b=> b.addEventListener('click', ()=> setTool(b.dataset.tool)));
    $('edUndo').addEventListener('click', doUndo); $('edRedo').addEventListener('click', doRedo);
    function deleteSel(){
      syncState(); if (!S.sel.size){ log('Aviso: no hay nada seleccionado.'); return; }
      const n=S.sel.size; commit(removeIndices(ents(), S.sel), `${n} ${n===1?'entidad eliminada':'entidades eliminadas'}`); }
    $('edDelete').addEventListener('click', deleteSel);

    document.addEventListener('keydown', e=>{
      const t=e.target, tag=(t&&t.tagName)||''; if (/INPUT|TEXTAREA|SELECT/.test(tag) && t.type!=='checkbox' && t.type!=='range') return;
      if (document.getElementById('geoModal') && !document.getElementById('geoModal').hidden) return;
      const k=e.key, K=k.length===1?k.toLowerCase():k;
      if ((e.ctrlKey||e.metaKey) && K==='z'){ if (S.undo.length||S.redo.length){ e.preventDefault(); e.shiftKey?doRedo():doUndo(); } return; }
      if ((e.ctrlKey||e.metaKey) && K==='y'){ if (S.redo.length){ e.preventDefault(); doRedo(); } return; }
      if (e.ctrlKey||e.metaKey||e.altKey) return;
      const map={v:'select',b:'erase',l:'line',s:'smooth',r:'straight',n:'node'};
      if (map[K]){ e.preventDefault(); setTool(map[K]); return; }
      if (K==='Escape'){ if (S.line.length||S.drag||S.brush.length){ S.line=[]; S.drag=null; S.brush=[]; VE.draw(); } else if (S.sel.size){ S.sel.clear(); buttons(); VE.draw(); } else if (S.tool) setTool(S.tool); return; }
      if (K==='Enter' && S.tool==='line'){ e.preventDefault(); finishLine(false); return; }
      if (K==='Backspace' && S.tool==='line' && S.line.length){ e.preventDefault(); S.line.pop(); VE.draw(); return; }
      if ((K==='Delete'||K==='Backspace') && S.sel.size){ e.preventDefault(); deleteSel(); }
    });
    ['edRadius','edStrength'].forEach(id=> $(id).addEventListener('input', ()=> VE.draw()));
    buttons(); S.last = ents();
  }

  return { ops };
})();
