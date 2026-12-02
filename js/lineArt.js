// Generador de línea: convierte una ilustración a color en un dibujo de líneas ANTES de vectorizar.
// 1) suaviza conservando bordes; 2) agrupa los colores (k-means) y alisa las regiones; 3) detecta TINTA (colores oscuros: contornos, ojos, pezuñas):
// los trazos delgados se conservan y las masas gruesas se reducen a su borde; 4) dibuja las fronteras entre regiones de color distinto
// (sin duplicar las que ya están junto a una tinta); 5) limita todo a la figura (sin la línea punteada) y quita motas.
window.LineArt = (function(){
  const lum=(c)=>0.299*c[0]+0.587*c[1]+0.114*c[2];
  function kmeans(d, N, K){
    const s=Math.max(1,Math.ceil(N/15000)), S=[]; for (let i=0;i<N;i+=s) S.push([d[i*3],d[i*3+1],d[i*3+2]]);
    const dd=(a,b)=>(a[0]-b[0])**2+(a[1]-b[1])**2+(a[2]-b[2])**2;
    const C=[S[0]], md=S.map(p=>dd(p,C[0]));
    while (C.length<K){ let bi=0; for (let i=1;i<S.length;i++) if (md[i]>md[bi]) bi=i; const c=S[bi].slice(); C.push(c); for (let i=0;i<S.length;i++) md[i]=Math.min(md[i],dd(S[i],c)); }
    for (let it=0;it<12;it++){
      const acc=C.map(()=>[0,0,0,0]);
      for (const p of S){ let b=0,bd=1e18; for (let k=0;k<K;k++){ const v=dd(p,C[k]); if (v<bd){bd=v;b=k;} } const a=acc[b]; a[0]+=p[0];a[1]+=p[1];a[2]+=p[2];a[3]++; }
      acc.forEach((a,k)=>{ if (a[3]) C[k]=[a[0]/a[3],a[1]/a[3],a[2]/a[3]]; });
    }
    let err=0; for (const p of S){ let bd=1e18; for (const c of C) bd=Math.min(bd,dd(p,c)); err+=Math.sqrt(bd); }
    return {C, err:err/S.length};
  }

  function generate(cv, imageData, o){
    o=o||{}; const w=imageData.width, h=imageData.height, N=w*h, K=o.colors||8, inkL=o.inkLum||90, thick=o.strokeMax||12;
    const src=cv.matFromImageData(imageData), rgb=new cv.Mat(), bil=new cv.Mat();
    cv.cvtColor(src,rgb,cv.COLOR_RGBA2RGB); cv.bilateralFilter(rgb,bil,7,30,7);
    const km=kmeans(bil.data,N,K), C=km.C, d=bil.data;
    let lab=new Uint8Array(N);
    for (let i=0;i<N;i++){ let b=0,bd=1e18; for (let k=0;k<K;k++){ const c=C[k], v=(d[i*3]-c[0])**2+(d[i*3+1]-c[1])**2+(d[i*3+2]-c[2])**2; if (v<bd){bd=v;b=k;} } lab[i]=b; }
    // moda 5x5: quita ruido de las regiones
    const lb=new Uint8Array(N), cnt=new Uint16Array(K);
    for (let y=2;y<h-2;y++) for (let x=2;x<w-2;x++){
      cnt.fill(0); for (let dy=-2;dy<=2;dy++){ const r=(y+dy)*w+x; for (let dx=-2;dx<=2;dx++) cnt[lab[r+dx]]++; }
      let b=lab[y*w+x]; for (let k=0;k<K;k++) if (cnt[k]>cnt[b]) b=k; lb[y*w+x]=b; }
    lab=lb;
    const minDiff=o.minDiff||55, far=(a,b)=>Math.hypot(C[a][0]-C[b][0],C[a][1]-C[b][1],C[a][2]-C[b][2])>=minDiff;   // sombras suaves no son líneas
    const isInk=C.map(c=>lum(c)<inkL), ink=new cv.Mat(h,w,cv.CV_8UC1);
    for (let i=0;i<N;i++) ink.data[i]=isInk[lab[i]]?255:0;
    // tinta delgada (se conserva) y masas gruesas (solo su borde)
    const kt=cv.getStructuringElement(cv.MORPH_ELLIPSE,new cv.Size(thick+1,thick+1)), k3=cv.getStructuringElement(cv.MORPH_RECT,new cv.Size(3,3));
    const fat=new cv.Mat(); cv.morphologyEx(ink,fat,cv.MORPH_OPEN,kt);
    const thin=new cv.Mat(); cv.subtract(ink,fat,thin);
    const fe=new cv.Mat(); cv.morphologyEx(fat,fe,cv.MORPH_GRADIENT,k3);
    // fronteras entre regiones claras distintas, lejos de la tinta
    const bd=new cv.Mat.zeros(h,w,cv.CV_8UC1);
    for (let y=0;y<h-1;y++) for (let x=0;x<w-1;x++){ const i=y*w+x, a=lab[i]; if (isInk[a]) continue;
      const r=lab[i+1], dn=lab[i+w]; if ((r!==a && !isInk[r] && far(a,r)) || (dn!==a && !isInk[dn] && far(a,dn))) bd.data[i]=255; }
    const nearInk=new cv.Mat(); cv.dilate(ink,nearInk,cv.getStructuringElement(cv.MORPH_RECT,new cv.Size(7,7)));
    const inv=new cv.Mat(); cv.bitwise_not(nearInk,inv); cv.bitwise_and(bd,inv,bd);
    const out=new cv.Mat(); cv.bitwise_or(thin,fe,out); cv.bitwise_or(out,bd,out);
    cv.dilate(out,out,k3);
    if (o.mask){ const mk=new cv.Mat(h,w,cv.CV_8UC1); for (let i=0;i<N;i++) mk.data[i]=o.mask[i]?255:0;
      cv.dilate(mk,mk,cv.getStructuringElement(cv.MORPH_ELLIPSE,new cv.Size(7,7))); cv.bitwise_and(out,mk,out); mk.delete(); }
    // quitar motas por número de píxeles
    const L=new cv.Mat(), St=new cv.Mat(), Ce=new cv.Mat(), n=cv.connectedComponentsWithStats(out,L,St,Ce,8), minA=o.minArea||25, keep=new Uint8Array(n);
    for (let i=1;i<n;i++) keep[i]=St.data32S[i*5+4]>=minA?1:0;
    const data=new Uint8Array(N); for (let i=0;i<N;i++) data[i]=(L.data32S[i]>0&&keep[L.data32S[i]])?255:0;
    [src,rgb,bil,ink,kt,k3,fat,thin,fe,bd,nearInk,inv,out,L,St,Ce].forEach(x=>x.delete());
    return {data,width:w,height:h,quantErr:km.err,colors:C};
  }
  return { generate };
})();
