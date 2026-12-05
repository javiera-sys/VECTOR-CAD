// Decide método según grosor y estructura
window.SmartVectorizer = (function(){
  // densidad barata (sin esqueletizar): permite descartar imágenes muy llenas antes del trabajo pesado
  function density(binData){
    let area=0;
    for (let i=0;i<binData.length;i++) if (binData[i]) area++;
    return binData.length ? area/binData.length : 0;
  }

  // polys: polilíneas de centerline ya calculadas (se reutilizan, no se vuelve a esqueletizar)
  function analyze(binData, polys){
    let area=0;
    for (let i=0;i<binData.length;i++) if (binData[i]) area++;
    let skLen=0;
    for (const p of polys){
      for (let i=1;i<p.length;i++) skLen += Math.hypot(p[i][0]-p[i-1][0], p[i][1]-p[i-1][1]);
    }
    const avgThickness = skLen>0 ? area/skLen : 0;
    return { avgThickness, density: density(binData), area, skLen };
  }

  function decide(analysis, params){
    const t = analysis.avgThickness;
    if (analysis.area===0) return 'centerline';
    if (t <= (params.strokeMax||12) && analysis.density < 0.35) return 'centerline';
    if (analysis.density > 0.35) return 'outline';
    return 'outline';
  }

  // SMART por regiones: una apertura morfológica del tamaño del grosor máximo separa las MASAS GRUESAS (→ OUTLINE) de los TRAZOS DELGADOS (→ CENTERLINE).
  function split(cv, bin, p){
    const w=bin.width, h=bin.height, N=w*h, m=new cv.Mat(h,w,cv.CV_8UC1);
    for (let i=0;i<N;i++) m.data[i]=bin.data[i]?255:0;
    const k=Math.max(3,Math.round(p.strokeMax||12)+1);
    const ker=cv.getStructuringElement(cv.MORPH_RECT,new cv.Size(k,k)), k3=cv.getStructuringElement(cv.MORPH_RECT,new cv.Size(3,3));
    const thick=new cv.Mat(); cv.morphologyEx(m,thick,cv.MORPH_OPEN,ker);
    const td=new cv.Mat(); cv.dilate(thick,td,k3,new cv.Point(-1,-1),2);
    const inv=new cv.Mat(); cv.bitwise_not(td,inv);
    const thin=new cv.Mat(); cv.bitwise_and(m,inv,thin);
    // quitar restos diminutos pegados al borde de las masas
    const L=new cv.Mat(), S=new cv.Mat(), C=new cv.Mat(), n=cv.connectedComponentsWithStats(thin,L,S,C,8), minA=Math.max(12,p.minArea||0), keep=new Uint8Array(n);
    for (let i=1;i<n;i++) keep[i]=S.data32S[i*5+4]>=minA?1:0;
    const out={thin:new Uint8Array(N), thick:new Uint8Array(thick.data), thinPx:0, thickPx:0};
    for (let i=0;i<N;i++){ if (L.data32S[i]>0 && keep[L.data32S[i]]){ out.thin[i]=255; out.thinPx++; } if (out.thick[i]) out.thickPx++; }
    [m,ker,k3,thick,td,inv,thin,L,S,C].forEach(x=>x.delete());
    return out;
  }

  return { density, analyze, decide, split };
})();
