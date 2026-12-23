// Exportador DXF ASCII formato R12 (AC1009): POLYLINE/VERTEX/SEQEND, LINE, CIRCLE, ARC.
// R12 no exige handles, subclases (100) ni BLOCK_RECORD/OBJECTS. Conserva los nombres de capa de las entidades.
// opts.raw=true: las coordenadas ya están en unidades del dibujo (DXF importado) y NO se escalan (solo se declara $INSUNITS).
window.DXFExporter = (function(){
  function unitFactor(units){ return units==='cm' ? 10 : units==='in' ? 25.4 : 1; } // mm por unidad CAD
  const BASE = ['0','CONTORNOS','LINEAS_CENTRALES','GEOMETRIA_INTERIOR'];
  const fin = (...v)=> v.every(x=> typeof x==='number' && isFinite(x));
  const layerOf = e => String(e.layer||'LINEAS_CENTRALES').replace(/[<>\/\\":;?*|=`']/g,'_');

  function header(units, layers){
    const ins = units==='cm' ? 5 : units==='in' ? 1 : 4;
    const L = ['0','SECTION','2','HEADER','9','$ACADVER','1','AC1009','9','$INSUNITS','70',String(ins),'0','ENDSEC',
      '0','SECTION','2','TABLES',
      '0','TABLE','2','LTYPE','70','1','0','LTYPE','2','CONTINUOUS','70','0','3','Solid line','72','65','73','0','40','0.0','0','ENDTAB',
      '0','TABLE','2','LAYER','70',String(layers.length)];
    for (const n of layers) L.push('0','LAYER','2',n,'70','0','62','7','6','CONTINUOUS');
    L.push('0','ENDTAB','0','ENDSEC','0','SECTION','2','ENTITIES');
    return L;
  }
  function num(v, dec){ const s = Number(v).toFixed(dec); return /^-0(\.0*)?$/.test(s) ? s.slice(1) : s; }

  function polyline(e, k, dec){
    // si la geometría no se editó, se exportan los vértices compactos con bulge (arcos reales, código 42)
    const c = e.dxf && window.CurveFitter && window.CurveFitter.sig(e.points)===e.dxf.sig ? e.dxf.v : null;
    let pts=[];
    for (const p of c||e.points||[]){
      if (!p || !fin(p[0],p[1])) continue;
      const q=pts[pts.length-1];
      if (q && Math.abs(q[0]-p[0])<1e-9 && Math.abs(q[1]-p[1])<1e-9) continue;
      pts.push(p);
    }
    let closed = !!e.closed;
    if (closed && pts.length>1){ const a=pts[0], b=pts[pts.length-1]; if (Math.abs(a[0]-b[0])<1e-9 && Math.abs(a[1]-b[1])<1e-9) pts.pop(); }
    if (pts.length<2) return [];
    if (closed && pts.length<3) closed=false;
    const ly=layerOf(e);
    const o=['0','POLYLINE','8',ly,'66','1','10','0.0','20','0.0','30','0.0','70',closed?'1':'0'];
    for (const [x,y,b] of pts){ o.push('0','VERTEX','8',ly,'10',num(x*k,dec),'20',num(-y*k,dec),'30','0.0'); if (b) o.push('42',b.toFixed(6)); }
    o.push('0','SEQEND','8',ly);
    return o;
  }

  function build(entities, opts){
    const k = opts.raw ? 1 : (opts.scale>0 ? opts.scale : 1) / unitFactor(opts.units);
    const dec = Math.min(6, Math.max(0, opts.decimals ?? 3));
    const names = new Set(BASE); entities.forEach(e=>names.add(layerOf(e)));
    const L = header(opts.units, [...names]);
    for (const e of entities){
      const ly=layerOf(e);
      if (e.type==='polyline') L.push(...polyline(e,k,dec));
      else if (e.type==='circle'){
        if (!fin(e.cx,e.cy,e.r) || e.r<=0) continue;
        L.push('0','CIRCLE','8',ly,'10',num(e.cx*k,dec),'20',num(-e.cy*k,dec),'30','0.0','40',num(e.r*k,dec));
      } else if (e.type==='arc'){
        if (!fin(e.cx,e.cy,e.r,e.sx,e.sy,e.ex,e.ey) || e.r<=0) continue;
        const ang=(x,y)=>{ const d=Math.atan2(-y,x)*180/Math.PI; return ((d%360)+360)%360; };
        const aS=ang(e.sx-e.cx,e.sy-e.cy), aE=ang(e.ex-e.cx,e.ey-e.cy);
        const [st,en]= e.dir>0 ? [aE,aS] : [aS,aE];
        L.push('0','ARC','8',ly,'10',num(e.cx*k,dec),'20',num(-e.cy*k,dec),'30','0.0','40',num(e.r*k,dec),'50',num(st,Math.max(dec,4)),'51',num(en,Math.max(dec,4)));
      } else if (e.type==='line'){
        if (!fin(e.a[0],e.a[1],e.b[0],e.b[1])) continue;
        L.push('0','LINE','8',ly,'10',num(e.a[0]*k,dec),'20',num(-e.a[1]*k,dec),'30','0.0','11',num(e.b[0]*k,dec),'21',num(-e.b[1]*k,dec),'31','0.0');
      }
    }
    L.push('0','ENDSEC','0','EOF');
    return L.join('\r\n')+'\r\n';
  }

  // Comprobación de estructura ANTES de descargar
  function validate(content){
    const err=[], L=content.split(/\r?\n/); if (L[L.length-1]==='') L.pop();
    if (L.length%2) err.push('número impar de líneas (pares código/valor incompletos)');
    if (L[0]!=='0' || L[1]!=='SECTION') err.push('no empieza con SECTION');
    if (L[L.length-2]!=='0' || L[L.length-1]!=='EOF') err.push('no termina con EOF');
    if (/NaN|Infinity|undefined/.test(content)) err.push('contiene NaN/Infinity/undefined');
    let sec=0; for (let i=0;i+1<L.length;i+=2){ if (!/^\s*-?\d+$/.test(L[i])) { err.push('código de grupo inválido en la línea '+(i+1)); break; }
      if (L[i]==='0'&&L[i+1]==='SECTION') sec++; if (L[i]==='0'&&L[i+1]==='ENDSEC') sec--; }
    if (sec!==0) err.push('secciones SECTION/ENDSEC sin cerrar');
    return {ok:err.length===0, errors:err};
  }

  function download(content, filename='output.dxf'){
    const blob = new Blob([content], {type:'application/dxf'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href=url; a.download=filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(()=>URL.revokeObjectURL(url), 1000);
  }
  return { build, download, validate };
})();
