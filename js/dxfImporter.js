// Importador DXF ASCII (sin librerías). Soporta LINE, LWPOLYLINE, POLYLINE/VERTEX/SEQEND, ARC, CIRCLE, con capas y $INSUNITS.
// Los arcos de bulge de las polilíneas se aproximan con puntos cada ~5°. Lo no soportado (SPLINE, ELLIPSE, TEXT, INSERT…) se cuenta y se avisa.
// Coordenadas internas: X igual, Y invertida (como el resto de la app), en las unidades del dibujo (sin escalar).
window.DXFImporter = (function(){
  const D2R=Math.PI/180, UN={1:'in',4:'mm',5:'cm'};
  function pairs(t){ const L=t.split(/\r?\n/), o=[]; for (let i=0;i+1<L.length;i+=2) o.push([parseInt(L[i].trim(),10), L[i+1].trim()]); return o; }
  function bulgePts(p,q,b){            // puntos intermedios + q, en coordenadas DXF (Y arriba)
    const dx=q[0]-p[0], dy=q[1]-p[1], c=Math.hypot(dx,dy); if (!c || !b) return [q];
    const th=4*Math.atan(b), h=(c/2)/Math.tan(th/2), mx=(p[0]+q[0])/2, my=(p[1]+q[1])/2;
    const cx=mx+(-dy/c)*h, cy=my+(dx/c)*h, a0=Math.atan2(p[1]-cy,p[0]-cx), R=Math.hypot(p[0]-cx,p[1]-cy);
    const n=Math.max(2,Math.ceil(Math.abs(th)/(5*D2R))), out=[];
    for (let i=1;i<n;i++){ const a=a0+th*i/n; out.push([cx+R*Math.cos(a), cy+R*Math.sin(a)]); }
    out.push(q); return out;
  }
  function parse(text){
    const P=pairs(text); let sec='', ins=0, cur=null, pl=null;
    const layers=new Set(), ents=[], unsupported={};
    const flipP=a=>[a[0],-a[1]];
    const g=(r,c)=>{ const x=r.data.find(d=>d[0]===c); return x?x[1]:undefined; };
    const gf=(r,c,def=0)=>{ const v=g(r,c); return v===undefined?def:parseFloat(v); };
    function build(verts,closed,layer){ // verts: [{p:[x,y],b}] en DXF
      const pts=[]; const n=verts.length;
      for (let i=0;i<n;i++){ pts.push(verts[i].p);
        if (i<n-1 || closed){ const q=verts[(i+1)%n].p; if (verts[i].b){ const m=bulgePts(verts[i].p,q,verts[i].b); if (i<n-1) pts.push(...m); else pts.push(...m.slice(0,-1)); } } }
      if (pts.length>=2) ents.push({type:'polyline', points:pts.map(flipP), closed:!!closed, layer});
    }
    function handle(r){
      const layer=g(r,8)||'0'; layers.add(layer);
      if (r.type==='LINE') ents.push({type:'line', a:flipP([gf(r,10),gf(r,20)]), b:flipP([gf(r,11),gf(r,21)]), layer});
      else if (r.type==='CIRCLE') ents.push({type:'circle', cx:gf(r,10), cy:-gf(r,20), r:gf(r,40), layer});
      else if (r.type==='ARC'){
        const cx=gf(r,10), cy=gf(r,20), R=gf(r,40), s=gf(r,50)*D2R, e=gf(r,51)*D2R;
        ents.push({type:'arc', cx, cy:-cy, r:R, a1:-s, a2:-e, dir:-1, sx:cx+R*Math.cos(s), sy:-(cy+R*Math.sin(s)), ex:cx+R*Math.cos(e), ey:-(cy+R*Math.sin(e)), layer});
      } else if (r.type==='LWPOLYLINE'){
        const verts=[]; for (const [c,v] of r.data){ if (c===10) verts.push({p:[parseFloat(v),0],b:0}); else if (c===20 && verts.length) verts[verts.length-1].p[1]=parseFloat(v); else if (c===42 && verts.length) verts[verts.length-1].b=parseFloat(v); }
        build(verts,(parseInt(g(r,70)||'0',10)&1)===1,layer);
      } else if (r.type==='POLYLINE'){ pl={verts:[],closed:(parseInt(g(r,70)||'0',10)&1)===1,layer}; }
      else if (r.type==='VERTEX'){ if (pl) pl.verts.push({p:[gf(r,10),gf(r,20)],b:gf(r,42)}); }
      else if (r.type==='SEQEND'){ if (pl){ build(pl.verts,pl.closed,pl.layer); layers.add(pl.layer); pl=null; } }
      else unsupported[r.type]=(unsupported[r.type]||0)+1;
    }
    const flush=()=>{ if (cur){ handle(cur); cur=null; } };
    for (let i=0;i<P.length;i++){
      const [c,v]=P[i];
      if (c===0 && v==='SECTION'){ sec=P[i+1]?P[i+1][1]:''; continue; }
      if (c===0 && v==='ENDSEC'){ flush(); sec=''; continue; }
      if (sec==='HEADER'){ if (c===9 && v==='$INSUNITS' && P[i+1]) ins=parseInt(P[i+1][1],10)||0; }
      else if (sec==='TABLES'){ if (c===2 && i>0 && P[i-1][0]===0 && P[i-1][1]==='LAYER') layers.add(v); }
      else if (sec==='ENTITIES'){ if (c===0){ flush(); cur={type:v,data:[]}; } else if (cur) cur.data.push([c,v]); }
    }
    flush();
    return { entities:ents, layers:[...layers], insunits:ins, units:UN[ins]||'mm', unitsKnown:!!UN[ins], unsupported };
  }
  return { parse };
})();
