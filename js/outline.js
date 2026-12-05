// Contornos con OpenCV.js: RETR_CCOMP (exteriores + huecos), contorno completo (sin CHAIN_APPROX_SIMPLE),
// suavizado que CONSERVA esquinas y simplificación Douglas-Peucker controlada.
window.Outline = (function(){
  const ang=(a,b,c)=>{ const u=Math.atan2(b[1]-a[1],b[0]-a[0]), v=Math.atan2(c[1]-b[1],c[0]-b[0]); let d=Math.abs(v-u); if (d>Math.PI) d=2*Math.PI-d; return d; };
  // [1,2,1]/4 dos veces; los puntos de esquina (giro > 50° medido a ±K px) no se mueven
  function smooth(P){
    const n=P.length, K=4; if (n<3*K) return P;
    const at=(i)=>P[((i%n)+n)%n], corner=new Array(n);
    for (let i=0;i<n;i++) corner[i]= ang(at(i-K),P[i],at(i+K)) > 50*Math.PI/180;
    let cur=P.map(p=>[p[0],p[1]]);
    for (let it=0;it<2;it++){
      const o=cur.map(p=>[p[0],p[1]]);
      for (let i=0;i<n;i++){ if (corner[i]) continue; const a=o[(i-1+n)%n], b=o[i], c=o[(i+1)%n]; cur[i]=[(a[0]+2*b[0]+c[0])/4,(a[1]+2*b[1]+c[1])/4]; }
    }
    return cur;
  }
  function run(cv, binData, w, h, params){
    const mat = new cv.Mat(h, w, cv.CV_8UC1); mat.data.set(binData);
    const contours = new cv.MatVector(), hier = new cv.Mat();
    cv.findContours(mat, contours, hier, cv.RETR_CCOMP, cv.CHAIN_APPROX_NONE);
    const eps = params.simplify ?? 1.2, result = [];
    for (let i=0;i<contours.size();i++){
      const c = contours.get(i);
      if (cv.contourArea(c) < (params.minArea||0) && c.rows<12){ c.delete(); continue; }
      let P=[]; for (let j=0;j<c.rows;j++) P.push([c.data32S[j*2], c.data32S[j*2+1]]);
      c.delete();
      if (P.length<3) continue;
      P = smooth(P);
      const flat=[]; for (const p of P) flat.push(p[0],p[1]);
      const src=cv.matFromArray(P.length,1,cv.CV_32FC2,flat), ap=new cv.Mat();
      cv.approxPolyDP(src, ap, eps, true);
      const pts=[]; for (let j=0;j<ap.rows;j++) pts.push([ap.data32F[j*2], ap.data32F[j*2+1]]);
      src.delete(); ap.delete();
      if (pts.length>=3) result.push({ points:pts, closed:true, hole: hier.data32S[i*4+3] >= 0 });
      else if (P.length>=4){   // contorno degenerado (línea de 1-2 px: el borde va y vuelve): se emite como polilínea ABIERTA
        let far=0, fd=-1; for (let j=1;j<P.length;j++){ const d=Math.hypot(P[j][0]-P[0][0],P[j][1]-P[0][1]); if (d>fd){ fd=d; far=j; } }
        if (fd>=3){ const half=P.slice(0,far+1), fl=[]; for (const p of half) fl.push(p[0],p[1]);
          const s2=cv.matFromArray(half.length,1,cv.CV_32FC2,fl), a2=new cv.Mat(); cv.approxPolyDP(s2,a2,eps,false);
          const op=[]; for (let j=0;j<a2.rows;j++) op.push([a2.data32F[j*2],a2.data32F[j*2+1]]); s2.delete(); a2.delete();
          if (op.length>=2) result.push({ points:op, closed:false, hole:false }); } }
    }
    contours.delete(); hier.delete(); mat.delete();
    return result;
  }
  return { run };
})();
