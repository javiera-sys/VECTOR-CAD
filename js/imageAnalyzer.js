// Analizador de imagen: se ejecuta ANTES de vectorizar.
// 1) estima el color de fondo (mediana del borde); 2) separa la figura (distancia al fondo);
// 3) excluye trazos delgados aislados (línea de corte punteada) y motas (marcas de agua);
// 4) rellena la silueta y extrae su contorno exterior completo; 5) mide la imagen y recomienda parámetros.
window.ImageAnalyzer = (function(){
  const odd = n => (n%2===0 ? n+1 : n);
  const med = a => { a.sort((x,y)=>x-y); return a[a.length>>1]; };

  function analyze(cv, imageData){
    const w=imageData.width, h=imageData.height, N=w*h;
    const src=cv.matFromImageData(imageData), rgb=new cv.Mat(), gray=new cv.Mat();
    cv.cvtColor(src, rgb, cv.COLOR_RGBA2RGB); cv.cvtColor(rgb, gray, cv.COLOR_RGB2GRAY);
    const d=rgb.data;

    // 1) fondo
    const S=[[],[],[]], st=Math.max(1,Math.floor(Math.max(w,h)/400));
    const push=(x,y)=>{ const i=(y*w+x)*3; S[0].push(d[i]); S[1].push(d[i+1]); S[2].push(d[i+2]); };
    for (let x=0;x<w;x+=st){ push(x,0); push(x,h-1); }
    for (let y=0;y<h;y+=st){ push(0,y); push(w-1,y); }
    const bg=[med(S[0]),med(S[1]),med(S[2])];

    // 2) figura = píxeles que difieren del fondo
    const dist=new cv.Mat(h,w,cv.CV_8UC1);
    for (let i=0,j=0;i<N;i++,j+=3) dist.data[i]=Math.max(Math.abs(d[j]-bg[0]),Math.abs(d[j+1]-bg[1]),Math.abs(d[j+2]-bg[2]));
    cv.GaussianBlur(dist, dist, new cv.Size(3,3), 0);
    const raw=new cv.Mat(); cv.threshold(dist, raw, 16, 255, cv.THRESH_BINARY);

    // 3) quitar trazos delgados (apertura) y componentes pequeños
    const k=odd(Math.max(3,Math.round(Math.max(w,h)/200)));
    const ker=cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(k,k));
    const op=new cv.Mat(); cv.morphologyEx(raw, op, cv.MORPH_OPEN, ker);
    const lab=new cv.Mat(), stt=new cv.Mat(), cen=new cv.Mat();
    const n=cv.connectedComponentsWithStats(op, lab, stt, cen, 8);
    let big=0; for (let i=1;i<n;i++) big=Math.max(big, stt.data32S[i*5+4]);
    const keep=new Uint8Array(n); let kept=0;
    for (let i=1;i<n;i++) if (stt.data32S[i*5+4]>=big*0.03){ keep[i]=1; kept++; }
    const m=new cv.Mat(h,w,cv.CV_8UC1); const L=lab.data32S;
    for (let i=0;i<N;i++) m.data[i]= keep[L[i]] ? 255 : 0;
    const lab2=new cv.Mat(), st2=new cv.Mat(), c2=new cv.Mat();
    const nRaw=cv.connectedComponentsWithStats(raw, lab2, st2, c2, 8);
    let rawBig=0; for (let i=1;i<nRaw;i++) if (st2.data32S[i*5+4]>=12) rawBig++;

    // 4) silueta rellena + contorno exterior
    const cs=new cv.MatVector(), hi=new cv.Mat();
    cv.findContours(m, cs, hi, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_NONE);
    const filled=new cv.Mat.zeros(h,w,cv.CV_8UC1), silhouette=[];
    cv.drawContours(filled, cs, -1, new cv.Scalar(255), -1);
    for (let i=0;i<cs.size();i++){
      const c=cs.get(i), ap=new cv.Mat(); cv.approxPolyDP(c, ap, 0.7, true);
      const pts=[]; for (let j=0;j<ap.rows;j++) pts.push([ap.data32S[j*2], ap.data32S[j*2+1]]);
      if (pts.length>=3) silhouette.push(pts);
      ap.delete(); c.delete();
    }
    const mask=new Uint8Array(N); let area=0, dark=0;
    for (let i=0;i<N;i++) if (filled.data[i]){ mask[i]=1; area++; if (gray.data[i]<110) dark++; }

    // 5) medición: densidad de bordes (Canny fija) dentro de la figura
    const bl=new cv.Mat(); cv.GaussianBlur(gray, bl, new cv.Size(3,3), 0);
    const ed=new cv.Mat(); cv.Canny(bl, ed, 30, 80, 3, true);
    let e=0; for (let i=0;i<N;i++) if (mask[i] && ed.data[i]) e++;
    const edgeDensity = area? e/area : 0, darkFrac = area? dark/area : 0;

    // ¿hay contorno de tinta oscuro a lo largo de la silueta? (dibujo tipo caricatura) → generador de línea
    let onInk=0, tot=0;
    for (const pts of silhouette) for (let i=0;i<pts.length;i++){ const a=pts[i], b=pts[(i+1)%pts.length], L=Math.hypot(b[0]-a[0],b[1]-a[1]), n=Math.max(1,Math.ceil(L/4));
      for (let s=0;s<n;s++){ const x=Math.round(a[0]+(b[0]-a[0])*s/n), y=Math.round(a[1]+(b[1]-a[1])*s/n); let hit=false;
        for (let dy=-4;dy<=4&&!hit;dy++) for (let dx=-4;dx<=4;dx++){ const xx=x+dx, yy=y+dy; if (xx>=0&&yy>=0&&xx<w&&yy<h&&gray.data[yy*w+xx]<110){ hit=true; break; } }
        tot++; if (hit) onInk++; } }
    const inkOutline = tot? onInk/tot : 0;
    let rec;
    if (!area) rec={edges:false, note:'no se encontró figura'};
    else if (inkOutline>0.8 && darkFrac<0.45) rec={edges:false, lineGen:true, note:'dibujo con contorno de tinta: generador de línea'};
    else if (darkFrac>0.45) rec={edges:false, note:'dibujo de línea/logotipo: umbral global'};
    else rec={edges:true, detail: edgeDensity>0.14?'low' : edgeDensity>0.05?'medium' : 'high', sensitivity:50, note:'ilustración con color/sombreado: bordes avanzados'};

    const rpt={bg, figuraPx:area, componentes:kept, excluidosDelgados:Math.max(0,rawBig-kept), contornoPuntos:silhouette.reduce((a,p)=>a+p.length,0), edgeDensity, darkFrac, inkOutline, kernel:k};
    [src,rgb,gray,dist,raw,ker,op,lab,stt,cen,m,lab2,st2,c2,hi,filled,bl,ed].forEach(x=>x.delete()); cs.delete();
    return {mask, silhouette, recommend:rec, report:rpt};
  }
  return { analyze };
})();
