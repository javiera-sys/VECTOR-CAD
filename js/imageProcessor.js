// Preprocesado de imagen con OpenCV.js
window.ImageProcessor = (function(){
  // OpenCV.js 4.x expone `cv` como objeto "thenable": resolver una promesa con él se cuelga para siempre.
  // Por eso solo se espera a que cv.Mat exista y los demás módulos usan window.cv directamente.
  function waitOpenCV(timeoutMs=60000){
    return new Promise((resolve,reject)=>{
      const start = Date.now();
      (function check(){
        if (window.cv && window.cv.Mat) return resolve(true);
        if (Date.now()-start>timeoutMs) return reject(new Error('OpenCV.js no disponible (revisa tu conexión a Internet)'));
        setTimeout(check,100);
      })();
    });
  }

  function loadImageToCanvas(file){
    return new Promise((resolve,reject)=>{
      const img = new Image();
      img.onload = ()=>{
        const c = document.createElement('canvas');
        c.width = img.naturalWidth; c.height = img.naturalHeight;
        const g = c.getContext('2d');
        g.fillStyle = '#fff'; g.fillRect(0,0,c.width,c.height); // PNG/WEBP transparentes: fondo blanco (no negro)
        g.drawImage(img,0,0);
        URL.revokeObjectURL(img.src);
        resolve({canvas:c, imageData: g.getImageData(0,0,c.width,c.height)});
      };
      img.onerror = ()=>reject(new Error('No se pudo cargar la imagen'));
      img.src = URL.createObjectURL(file);
    });
  }

  // Niveles de detalle: k = factor del umbral de Canny (menor = más bordes), block/C = umbral adaptativo local,
  // minArea = mancha mínima (px), prune = longitud mínima de espuelas del esqueleto (px).
  const DETAIL = {
    low:    {k:1.0,  block:41, C:12, minArea:40, prune:10},
    medium: {k:0.6,  block:31, C:9,  minArea:20, prune:7},
    high:   {k:0.4,  block:21, C:7,  minArea:10, prune:5},
    max:    {k:0.25, block:15, C:5,  minArea:5,  prune:3},
  };

  // Mapa de bordes: contraste local (CLAHE) + filtro bilateral (reduce ruido conservando bordes)
  // + Canny (umbral derivado de Otsu) + umbral adaptativo local. Se dilata 1 px para que el esqueletizado dé UNA línea central.
  function edgeMap(cv, gray, p, L){
    const sens = Math.min(1, Math.max(0, (p.sensitivity ?? 50)/100));
    const g = gray.clone();
    try { const cl = cv.createCLAHE(2.0, new cv.Size(8,8)); cl.apply(g, g); cl.delete(); } catch(e){ /* sin CLAHE: se sigue sin él */ }
    const dn = new cv.Mat(); cv.bilateralFilter(g, dn, 5, 25, 5);
    const tmp = new cv.Mat();
    let otsu = cv.threshold(dn, tmp, 0, 255, cv.THRESH_BINARY|cv.THRESH_OTSU);
    if (typeof otsu !== 'number' || !isFinite(otsu)) otsu = 100;
    const hi = Math.max(20, otsu*L.k*(1.5-sens)), lo = hi*0.5;
    const ed = new cv.Mat(); cv.Canny(dn, ed, lo, hi, 3, true);
    const ad = new cv.Mat();
    cv.adaptiveThreshold(dn, ad, 255, cv.ADAPTIVE_THRESH_GAUSSIAN_C, p.invert ? cv.THRESH_BINARY : cv.THRESH_BINARY_INV, L.block, Math.max(1, L.C*(1.5-sens)));
    const out = new cv.Mat(); cv.bitwise_or(ed, ad, out);
    if (p.mask){ // el analizador limita los bordes al interior de la figura (sin línea punteada ni fondo, y sin duplicar la silueta)
      const mk = new cv.Mat(out.rows, out.cols, cv.CV_8UC1); for (let i=0;i<p.mask.length;i++) mk.data[i] = p.mask[i] ? 255 : 0;
      cv.erode(mk, mk, cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(7,7)));
      cv.bitwise_and(out, mk, out); mk.delete();
    }
    const kern = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(3,3));
    cv.dilate(out, out, kern);
    g.delete(); dn.delete(); tmp.delete(); ed.delete(); ad.delete(); kern.delete();
    return out;
  }

  function preprocess(cv, imageData, params){
    const src = cv.matFromImageData(imageData);
    const gray = new cv.Mat();
    cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);

    // contraste / brillo
    const out = new cv.Mat();
    const alpha = params.contrast, beta = params.brightness;
    gray.convertTo(out, -1, alpha, beta);

    if (params.blur>0){
      const k = params.blur*2+1;
      cv.GaussianBlur(out, out, new cv.Size(k,k), 0,0, cv.BORDER_DEFAULT);
    }

    // binarizar: trazo negro sobre fondo blanco => invertir para que trazo sea 1
    const L = DETAIL[params.detail] || DETAIL.medium;
    let bin;
    if (params.edges){
      bin = edgeMap(cv, out, params, L);   // Canny + adaptativo + contraste local (no depende de un umbral global)
    } else {
      bin = new cv.Mat();
      cv.threshold(out, bin, params.threshold, 255, cv.THRESH_BINARY_INV);
      if (params.invert) cv.bitwise_not(bin, bin);
    }
    const minA = params.edges ? Math.min(params.minArea, L.minArea) : params.minArea;

    // eliminar manchas pequeñas por NÚMERO DE PÍXELES (contourArea daba ~0 en líneas finas y las borraba)
    if (minA>0){
      const labels = new cv.Mat(), stats = new cv.Mat(), cent = new cv.Mat();
      const n = cv.connectedComponentsWithStats(bin, labels, stats, cent, 8);
      const keep = new Uint8Array(n);
      for (let i=1;i<n;i++) keep[i] = stats.data32S[i*5+4] >= minA ? 1 : 0;
      const L = labels.data32S, B = bin.data;
      for (let i=0;i<L.length;i++) if (L[i]>0 && !keep[L[i]]) B[i]=0;
      labels.delete(); stats.delete(); cent.delete();
    }

    const result = { width: bin.cols, height: bin.rows, data: new Uint8Array(bin.data) };
    src.delete(); gray.delete(); out.delete(); bin.delete();
    return result;
  }

  return { waitOpenCV, loadImageToCanvas, preprocess, DETAIL };
})();
