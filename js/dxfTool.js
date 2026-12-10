// Herramienta "Importar y limpiar DXF". Versión robusta: si falta algo en index.html o algún script, lo dice en el Registro
// (en vez de no hacer nada) y crea por sí misma el selector de archivos si no existe.
(function(){
  const $=id=>document.getElementById(id), VE=()=>window.VectorEditor;
  const log=m=>{ const el=$('log'); if (!el){ console.log(m); return; } const d=document.createElement('div'); d.textContent=m; d.className=/^error/i.test(m)?'l-err':/^(aviso|advertencia)/i.test(m)?'l-warn':'l-ok'; el.appendChild(d); el.scrollTop=el.scrollHeight; };
  const st={orig:null,work:null,name:'',loaded:false,markers:[]}, clone=o=>JSON.parse(JSON.stringify(o));
  const readText=f=> f.text ? f.text() : new Promise((res,rej)=>{ const r=new FileReader(); r.onload=()=>res(r.result); r.onerror=()=>rej(new Error('no se pudo leer el archivo')); r.readAsText(f); });

  // comprobación de piezas: devuelve la lista de lo que falta
  function missing(){
    const m=[], need=[['DXFImporter','js/dxfImporter.js'],['DXFCleaner','js/dxfCleaner.js'],['CNCAudit','js/cncAudit.js'],['Joiner','js/joiner.js'],['GeometryCleaner','js/geometryCleaner.js'],['DXFExporter','js/dxfExporter.js'],['VectorEditor','js/vectorEditor.js']];
    need.forEach(([g,f])=>{ if (!window[g]) m.push('no se cargó '+f); });
    if (window.DXFExporter && !window.DXFExporter.validate) m.push('js/dxfExporter.js es la versión anterior (falta validate)');
    if (window.VectorEditor && !(VE().setOverlay && VE().setMarkers && VE().fitBounds)) m.push('js/vectorEditor.js es la versión anterior (faltan setOverlay/setMarkers/fitBounds)');
    ['dxfUnits','dxfJoin','dxfDup','dxfAng','dxfClose','dxfTiny','dxfCompare','dxfMarks','btnDxfAnalyze','btnDxfClean','btnDxfUnify','btnDxfRepair','btnDxfReset','btnDxfExport','audit','stats','overlayMsg','fileInput'].forEach(id=>{ if (!$(id)) m.push('falta en index.html el elemento #'+id+' (panel 6)'); });
    return m;
  }
  function ready(){ const m=missing(); if (m.length){ log('Error: la herramienta DXF no está completa → '+m.join('; ')); return false; } return true; }

  const units=()=>$('dxfUnits').value;
  const tolv=()=>({join:+$('dxfJoin').value, dup:+$('dxfDup').value, ang:+$('dxfAng').value, close:+$('dxfClose').value, tiny:+$('dxfTiny').value});
  function setTol(u){ const d=window.DXFCleaner.defaults(u); $('dxfJoin').value=+d.join.toPrecision(3); $('dxfDup').value=+d.dup.toPrecision(3); $('dxfAng').value=d.ang; $('dxfClose').value=+d.close.toPrecision(3); $('dxfTiny').value=+d.tiny.toPrecision(3); }
  function bounds(L){ let a=1e18,b=1e18,c=-1e18,d=-1e18; const add=(x,y)=>{ a=Math.min(a,x);b=Math.min(b,y);c=Math.max(c,x);d=Math.max(d,y); };
    for (const e of L){ if (e.type==='polyline') e.points.forEach(p=>add(p[0],p[1])); else if (e.type==='line'){ add(e.a[0],e.a[1]); add(e.b[0],e.b[1]); } else if (e.cx!==undefined){ add(e.cx-e.r,e.cy-e.r); add(e.cx+e.r,e.cy+e.r); } }
    return {minx:a,miny:b,maxx:c,maxy:d}; }
  function redraw(){ VE().setEntities(st.work); VE().setOverlay($('dxfCompare').checked ? st.orig : []); VE().setMarkers($('dxfMarks').checked ? st.markers : []); }
  function report(){
    const au=window.CNCAudit.run(st.work,{units:units(),tol:tolv()}), c=au.conteo; st.markers=au.markers;
    $('stats').textContent=`Líneas: ${c.lineas}\nPolilíneas abiertas: ${c.polilineasAbiertas}\nPolilíneas cerradas: ${c.polilineasCerradas}\nArcos: ${c.arcos}\nCírculos: ${c.circulos}\nSegmentos: ${c.segmentos}`;
    $('audit').textContent=`CALIDAD: ${au.calidad}/100 · ${au.lista?'LISTA PARA CNC (sin errores)':'NO LISTA: REVISAR'}\n`+
      `Duplicados: ${c.duplicados} · Superpuestos: ${c.superpuestos}\nPuntos coincidentes: ${c.puntosCoincidentes} · Huecos: ${c.extremosProximos+c.contornosCerrables}\n`+
      `Cruces: ${c.cruces} · Diminutos: ${c.segmentosDiminutos} · Vért. redundantes: ${c.verticesRedundantes}\nExtremos libres: ${c.extremosLibres} · Conectadas: ${c.conectadas} · Aisladas: ${c.desconectadas}\n`+
      (au.errores.length?'\nERRORES:\n- '+au.errores.join('\n- '):'')+(au.avisos.length?'\n\nAVISOS:\n- '+au.avisos.join('\n- '):'');
    redraw(); return au;
  }
  function need(){ if (!ready()) return false; if (!st.loaded){ log('Sin DXF importado.'); return false; } return true; }
  function run(label, fn){ if (!need()) return; try {
    const r=fn(st.work,{units:units(),tol:tolv()}); st.work=r.entities; const s=r.stats;   // (entidades, opciones)
    log(`${label}: ${s.antesPolilineas} → ${s.despuesPolilineas} polilíneas · ${s.segmentosUnificados} uniones · ${s.lineasColinealesFusionadas||0} líneas colineales fusionadas · ${s.duplicadosEliminados} duplicados · ${s.verticesEliminados} vértices menos · cerradas ${s.cerrados}, abiertas ${s.abiertos}`+(s.contornosCerrados!==undefined?` · contornos cerrados por reparación: ${s.contornosCerrados}`:''));
    report(); } catch(err){ log('Error en '+label+': '+err.message); console.error(err); } }

  // selector de archivos: el del index.html o, si no existe, uno creado aquí
  let fi=$('dxfFile'); if (!fi){ fi=document.createElement('input'); fi.type='file'; fi.id='dxfFile'; fi.accept='.dxf'; fi.hidden=true; document.body.appendChild(fi); }
  const top=$('btnImportDxf');
  if (top) top.addEventListener('click',()=>{ if (ready()) fi.click(); });
  else log('Aviso: no se encontró el botón #btnImportDxf en index.html (cambio 3.6.1 de la guía).');

  fi.addEventListener('change', async e=>{
    const f=e.target.files && e.target.files[0]; e.target.value=''; if (!f) return;
    if (!ready()) return;
    try {
      const imp=window.DXFImporter.parse(await readText(f));
      if (!imp.entities.length){ log('Error: el DXF no contiene entidades soportadas (LINE, POLYLINE, LWPOLYLINE, ARC, CIRCLE).'); return; }
      st.orig=clone(imp.entities); st.work=clone(imp.entities); st.name=f.name; st.loaded=true;
      $('dxfUnits').value=imp.units; setTol(imp.units);
      log(`DXF importado: ${f.name} · ${imp.entities.length} entidades · capas: ${imp.layers.join(', ')} · unidades: ${imp.units}${imp.unitsKnown?'':' (no declaradas: confirme las unidades)'}`);
      const un=Object.entries(imp.unsupported); if (un.length) log('Aviso: entidades no soportadas (se ignoran): '+un.map(([k,v])=>k+'×'+v).join(', '));
      VE().setImage(null,0,0); $('overlayMsg').style.display='none';
      VE().resize(); redraw(); VE().fitBounds(bounds(st.work)); report();
    } catch(err){ log('Error importando DXF: '+err.message); console.error(err); }
  });
  const bind=(id,fn)=>{ const b=$(id); if (b) b.addEventListener('click',fn); };
  const fileIn=$('fileInput'); if (fileIn) fileIn.addEventListener('change',()=>{ st.loaded=false; if (VE() && VE().setOverlay){ VE().setOverlay([]); VE().setMarkers([]); } }, true);
  const un=$('dxfUnits'); if (un) un.addEventListener('change',()=>{ if (window.DXFCleaner) setTol(units()); });
  bind('btnDxfAnalyze',()=>{ if (need()){ const au=report(); log(`Análisis DXF: calidad ${au.calidad}/100, ${au.errores.length} tipos de error, ${au.avisos.length} avisos.`); } });
  bind('btnDxfClean',()=>run('Limpieza automática',window.DXFCleaner && window.DXFCleaner.clean));
  bind('btnDxfUnify',()=>run('Unificar geometría',window.DXFCleaner && window.DXFCleaner.unify));
  bind('btnDxfRepair',()=>run('Reparar contornos',window.DXFCleaner && window.DXFCleaner.repair));
  bind('btnDxfReset',()=>{ if (!need()) return; st.work=clone(st.orig); report(); log('Restablecido al archivo importado.'); });
  ['dxfCompare','dxfMarks'].forEach(id=>{ const c=$(id); if (c) c.addEventListener('change',()=>{ if (st.loaded) redraw(); }); });
  bind('btnDxfExport',()=>{
    if (!need()) return; const au=report();
    if (!au.lista) log('Aviso: el DXF aún tiene errores de fabricación ('+au.errores.length+' tipos). Se exporta, pero revíselos antes de cortar.');
    const dec=$('decimals')?parseInt($('decimals').value,10)||3:3, content=window.DXFExporter.build(st.work,{units:units(),raw:true,decimals:dec}), v=window.DXFExporter.validate(content);
    if (!v.ok){ log('Error: el DXF generado no es válido: '+v.errors.join('; ')); return; }
    window.DXFExporter.download(content,'limpio_'+st.name.replace(/\.dxf$/i,'')+'.dxf'); log('DXF limpio exportado (unidades: '+units()+').');
  });
  // [EDITOR] ediciones hechas con lineEditor.js sobre el DXF importado: se adoptan y se vuelve a auditar
  window.addEventListener('vc:edit',e=>{ const d=e.detail; if (!d || !st.loaded || d.before!==st.work || !window.CNCAudit) return; st.work=d.entities; try { report(); } catch(err){ console.error(err); } });
  const m0=missing(); log(m0.length ? 'Aviso: herramienta DXF incompleta → '+m0.join('; ') : 'Herramienta DXF lista (botón «Importar DXF»).');
})();
