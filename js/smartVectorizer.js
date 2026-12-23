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

  // SMART por FIGURA COMPLETA: cada componente conectado va entero a CENTERLINE (solo líneas muy finas) o a OUTLINE. Nunca se parte.
  function split(cv, bin, p){
    const N=bin.width*bin.height, m=new cv.Mat(bin.height,bin.width,cv.CV_8UC1);
    for (let i=0;i<N;i++) m.data[i]=bin.data[i]?255:0;
    const L=new cv.Mat(), D=new cv.Mat(); const n=cv.connectedComponents(m,L,8); cv.distanceTransform(m,D,cv.DIST_L2,3);
    const lab=L.data32S, d=D.data32F, max=new Float32Array(n), lim=Math.min(5,p.strokeMax||5);
    for (let i=0;i<N;i++) if (lab[i] && d[i]>max[lab[i]]) max[lab[i]]=d[i];
    const out={thin:new Uint8Array(N), thick:new Uint8Array(N), thinPx:0, thickPx:0};
    for (let i=0;i<N;i++){ const c=lab[i]; if (!c) continue;
      if (2*max[c]-1<=lim){ out.thin[i]=255; out.thinPx++; } else { out.thick[i]=255; out.thickPx++; } }
    m.delete(); L.delete(); D.delete();
    return out;
  }

  return { density, analyze, decide, split };
})();
