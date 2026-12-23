// Portada inicial: capa sobre el editor. No duplica la carga: entrega el archivo a #fileInput y usa #btnProcess.
(function(){
  const css=`#lp{position:fixed;inset:0;z-index:40;overflow:auto;background:radial-gradient(circle at 50% 0,#1d2a44,#13161b 60%);text-align:center;padding:24px 16px}
#lp[hidden]{display:none}#lp>*{max-width:820px;margin:0 auto 18px}#lp h1{font-size:clamp(26px,5vw,44px);line-height:1.15}#lp p{color:var(--muted);font-size:15px}
#lpDrop{border:2px dashed var(--blue);border-radius:14px;padding:28px 16px;background:var(--panel)}#lpDrop.over{background:var(--panel2)}
#lpImg{max-width:100%;max-height:260px;display:block;margin:0 auto 14px;background:#fff;border-radius:8px}#lp button{height:42px;padding:0 20px;margin:4px;font-size:14px}
.lpg{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px}.lpg div{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:14px}
.lpg svg{width:100%;height:90px;fill:none;stroke:#00e0ff;stroke-width:1.5}`;
  const logo='<svg width="28" height="28" style="vertical-align:middle;color:var(--blue)"><use href="#i-logo"/></svg>';
  const card=(t,d,s)=>`<div>${s?`<svg viewBox="0 0 200 90">${s}</svg>`:''}<b>${t}</b><p>${d}</p></div>`;
  const lp=document.createElement('section'); lp.id='lp';
  lp.innerHTML=`<div>${logo} <b style="letter-spacing:2px;font-size:18px">VECTOR-CAD</b></div>
<h1>IMÁGENES A DXF CON PRECISIÓN CAD</h1><p>Carga una imagen, elige cómo convertirla, revisa los trazos y exporta tu DXF.</p>
<div id="lpDrop"><img id="lpImg" alt="Vista previa" hidden><p id="lpName">Arrastra una imagen aquí o pégala con Ctrl + V</p>
<button id="lpPick">Seleccionar archivo</button><button id="lpGo" class="primary" disabled>VECTORIZAR IMAGEN</button></div>
<div><button id="lpSkip">Ir al editor (importar DXF)</button></div>
<div class="lpg">${card('Tres modos','SMART, CENTERLINE y OUTLINE.')}${card('Limpieza','Unión de trazos y control de duplicados.')}${card('Edición y DXF','Corrige a mano y exporta en mm, cm o pulgadas.')}</div>
<div class="lpg">${card('Tipografías','Contornos interiores y exteriores.','<text x="100" y="65" text-anchor="middle" font-size="56" font-family="cursive">Aabg</text>')}
${card('Logotipos','Formas y huecos.','<path d="M60 75L90 15l22 40 12-20 24 40z"/><circle cx="140" cy="25" r="12"/>')}
${card('Dibujos técnicos','Rectas, arcos y círculos.','<path d="M40 20h100a25 25 0 010 50H40z"/><circle cx="65" cy="45" r="10"/><circle cx="135" cy="45" r="10"/>')}</div>`;
  const st=document.createElement('style'); st.textContent=css; document.head.appendChild(st); document.body.appendChild(lp);
  const $=id=>document.getElementById(id);
  function use(f){
    if (!f || !/^image\/(png|jpeg|webp|bmp)$/.test(f.type)){ $('lpName').textContent='Formato no compatible. Usa JPG, PNG, WEBP o BMP.'; return; }
    const dt=new DataTransfer(); dt.items.add(f); $('fileInput').files=dt.files; $('fileInput').dispatchEvent(new Event('change'));
    URL.revokeObjectURL($('lpImg').src); $('lpImg').src=URL.createObjectURL(f); $('lpImg').hidden=false;
    $('lpName').textContent=f.name||'Imagen pegada'; $('lpGo').disabled=false;
  }
  const close=()=>{ lp.hidden=true; window.VectorEditor.resize(); window.VectorEditor.fit(); };
  const pick=document.createElement('input'); pick.type='file'; pick.accept='image/png,image/jpeg,image/webp,image/bmp';
  pick.onchange=()=>{ use(pick.files[0]); pick.value=''; };
  $('lpPick').onclick=()=>pick.click();
  $('lpGo').onclick=()=>{ close(); $('btnProcess').click(); };
  $('lpSkip').onclick=close;
  lp.ondragover=e=>{ e.preventDefault(); $('lpDrop').classList.add('over'); };
  lp.ondragleave=()=>$('lpDrop').classList.remove('over');
  lp.ondrop=e=>{ e.preventDefault(); $('lpDrop').classList.remove('over'); use(e.dataTransfer.files[0]); };
  window.addEventListener('paste',e=>{ if (lp.hidden) return; const it=[...e.clipboardData.items].find(i=>i.type.startsWith('image/')); if (it) use(it.getAsFile()); });
  // con la portada visible, los atajos del editor no deben actuar
  ['keydown','keyup'].forEach(t=>window.addEventListener(t,e=>{ if (!lp.hidden) e.stopImmediatePropagation(); },true));
})();
