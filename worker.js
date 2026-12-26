/* Tombola OpenCV worker: tutte le operazioni CV avvengono fuori dal thread UI. */
let cvReady;
function loadOpenCV(){
 if(cvReady)return cvReady;
 cvReady=new Promise((resolve,reject)=>{
  self.Module={
   onRuntimeInitialized(){resolve(self.cv)},
   onAbort(msg){reject(new Error('OpenCV WebAssembly: '+msg))},
   locateFile(path){return 'https://docs.opencv.org/4.10.0/'+path}
  };
  try{importScripts('https://docs.opencv.org/4.10.0/opencv.js')}catch(e){reject(new Error('Impossibile caricare OpenCV.js nel worker: '+(e.message||e)))}
  setTimeout(()=>reject(new Error('Timeout: OpenCV non ha completato l’inizializzazione nel worker entro 60 secondi.')),60000);
 });
 return cvReady;
}
function orderQuad(points){
 const sums=points.map(p=>p.x+p.y),diffs=points.map(p=>p.x-p.y);
 return [points[sums.indexOf(Math.min(...sums))],points[diffs.indexOf(Math.max(...diffs))],points[sums.indexOf(Math.max(...sums))],points[diffs.indexOf(Math.min(...diffs))]];
}
function findCardQuad(src,cvx){
 const gray=new cvx.Mat(),blur=new cvx.Mat(),edges=new cvx.Mat(),closed=new cvx.Mat(),hier=new cvx.Mat(),contours=new cvx.MatVector();
 try{
  cvx.cvtColor(src,gray,cvx.COLOR_RGBA2GRAY);cvx.GaussianBlur(gray,blur,new cvx.Size(5,5),0);cvx.Canny(blur,edges,45,140);
  const kernel=cvx.getStructuringElement(cvx.MORPH_RECT,new cvx.Size(9,9));cvx.morphologyEx(edges,closed,cvx.MORPH_CLOSE,kernel);kernel.delete();
  cvx.findContours(closed,contours,hier,cvx.RETR_LIST,cvx.CHAIN_APPROX_SIMPLE);let best=null,bestArea=0;
  for(let i=0;i<contours.size();i++){
   const cnt=contours.get(i),peri=cvx.arcLength(cnt,true),approx=new cvx.Mat();cvx.approxPolyDP(cnt,approx,.025*peri,true);const area=Math.abs(cvx.contourArea(approx));
   if(approx.rows===4&&area>src.cols*src.rows*.12&&area>bestArea){const pts=[];for(let j=0;j<4;j++)pts.push({x:approx.intAt(j,0),y:approx.intAt(j,1)});const q=orderQuad(pts);const w=Math.max(Math.hypot(q[1].x-q[0].x,q[1].y-q[0].y),Math.hypot(q[2].x-q[3].x,q[2].y-q[3].y));const h=Math.max(Math.hypot(q[3].x-q[0].x,q[3].y-q[0].y),Math.hypot(q[2].x-q[1].x,q[2].y-q[1].y));const ratio=w/Math.max(1,h);if(ratio>1.45&&ratio<4.8){best=q;bestArea=area;}}
   approx.delete();cnt.delete();
  }return best;
 }finally{gray.delete();blur.delete();edges.delete();closed.delete();hier.delete();contours.delete();}
}
function detectGridBounds(src,cvx){
 const gray=new cvx.Mat(),bw=new cvx.Mat(),horizontal=new cvx.Mat(),vertical=new cvx.Mat(),combined=new cvx.Mat(),hier=new cvx.Mat(),contours=new cvx.MatVector();
 try{
  cvx.cvtColor(src,gray,cvx.COLOR_RGBA2GRAY);cvx.adaptiveThreshold(gray,bw,255,cvx.ADAPTIVE_THRESH_GAUSSIAN_C,cvx.THRESH_BINARY_INV,31,9);
  const hk=cvx.getStructuringElement(cvx.MORPH_RECT,new cvx.Size(Math.max(18,Math.round(src.cols/24)),1)),vk=cvx.getStructuringElement(cvx.MORPH_RECT,new cvx.Size(1,Math.max(18,Math.round(src.rows/12))));
  cvx.morphologyEx(bw,horizontal,cvx.MORPH_OPEN,hk);cvx.morphologyEx(bw,vertical,cvx.MORPH_OPEN,vk);cvx.bitwise_or(horizontal,vertical,combined);const dk=cvx.getStructuringElement(cvx.MORPH_RECT,new cvx.Size(5,5));cvx.dilate(combined,combined,dk);hk.delete();vk.delete();dk.delete();
  cvx.findContours(combined,contours,hier,cvx.RETR_EXTERNAL,cvx.CHAIN_APPROX_SIMPLE);let best=null,bestScore=0;
  for(let i=0;i<contours.size();i++){const c=contours.get(i),r=cvx.boundingRect(c),area=r.width*r.height,ratio=r.width/Math.max(1,r.height);if(ratio>2.05&&ratio<3.65&&r.width>src.cols*.42&&r.height>src.rows*.18){const score=area*(1-Math.abs(ratio-3)/3);if(score>bestScore){bestScore=score;best={x:r.x,y:r.y,w:r.width,h:r.height};}}c.delete();}return best;
 }finally{gray.delete();bw.delete();horizontal.delete();vertical.delete();combined.delete();hier.delete();contours.delete();}
}
function imageToMat(bitmap,cvx){
 const canvas=new OffscreenCanvas(bitmap.width,bitmap.height),ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(bitmap,0,0);return cvx.matFromImageData(ctx.getImageData(0,0,bitmap.width,bitmap.height));
}
function prepareGrid(src,cvx){
 let quad=findCardQuad(src,cvx),working=src,warped=null;
 if(quad){const q=quad,w=1200,h=800,sp=cvx.matFromArray(4,1,cvx.CV_32FC2,[q[0].x,q[0].y,q[1].x,q[1].y,q[2].x,q[2].y,q[3].x,q[3].y]),dp=cvx.matFromArray(4,1,cvx.CV_32FC2,[0,0,w-1,0,w-1,h-1,0,h-1]),M=cvx.getPerspectiveTransform(sp,dp);warped=new cvx.Mat();cvx.warpPerspective(src,warped,M,new cvx.Size(w,h),cvx.INTER_CUBIC,cvx.BORDER_REPLICATE);sp.delete();dp.delete();M.delete();working=warped;}
 const b=detectGridBounds(working,cvx);if(!b){if(warped)warped.delete();throw new Error('OpenCV non riesce a individuare la griglia. Prova una foto frontale, con tutta la cartella visibile.');}
 const px=Math.round(b.w*.006),py=Math.round(b.h*.008),x=Math.max(0,b.x+px),y=Math.max(0,b.y+py),w=Math.min(working.cols-x,b.w-2*px),h=Math.min(working.rows-y,b.h-2*py),roi=working.roi(new cvx.Rect(x,y,w,h)),norm=new cvx.Mat();cvx.resize(roi,norm,new cvx.Size(1350,450),0,0,cvx.INTER_CUBIC);roi.delete();if(warped)warped.delete();return norm;
}
let templates=null;
function makeTemplates(cvx){
 if(templates)return templates;templates=[];
 for(let n=1;n<=90;n++){
  const canvas=new OffscreenCanvas(96,96),ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,96,96);ctx.fillStyle='#000';ctx.textAlign='center';ctx.textBaseline='middle';ctx.font=`bold ${n<10?67:55}px Arial`;ctx.fillText(String(n),48,49);
  const m=cvx.matFromImageData(ctx.getImageData(0,0,96,96)),g=new cvx.Mat(),bw=new cvx.Mat();cvx.cvtColor(m,g,cvx.COLOR_RGBA2GRAY);cvx.threshold(g,bw,180,255,cvx.THRESH_BINARY_INV);const pts=cvx.findNonZero(bw),rect=pts?cvx.boundingRect(pts):new cvx.Rect(0,0,1,1);if(pts)pts.delete();const cut=bw.roi(rect),scaled=new cvx.Mat();cvx.resize(cut,scaled,new cvx.Size(64,64),0,0,cvx.INTER_AREA);templates.push({n,mat:scaled});m.delete();g.delete();bw.delete();cut.delete();
 }
 return templates;
}
function normalizeCell(cell,cvx){
 const gray=new cvx.Mat(),blur=new cvx.Mat(),bw=new cvx.Mat();cvx.cvtColor(cell,gray,cvx.COLOR_RGBA2GRAY);cvx.GaussianBlur(gray,blur,new cvx.Size(3,3),0);cvx.threshold(blur,bw,0,255,cvx.THRESH_BINARY_INV+cvx.THRESH_OTSU);const inset=bw.roi(new cvx.Rect(5,5,Math.max(1,bw.cols-10),Math.max(1,bw.rows-10))),pts=cvx.findNonZero(inset);
 if(!pts){gray.delete();blur.delete();bw.delete();inset.delete();return null;}const r=cvx.boundingRect(pts);pts.delete();if(r.width<4||r.height<7){gray.delete();blur.delete();bw.delete();inset.delete();return null;}
 const glyph=inset.roi(r),square=new cvx.Mat(64,64,cvx.CV_8UC1,new cvx.Scalar(0)),scaled=new cvx.Mat(),factor=Math.min(54/r.width,54/r.height),nw=Math.max(1,Math.round(r.width*factor)),nh=Math.max(1,Math.round(r.height*factor));cvx.resize(glyph,scaled,new cvx.Size(nw,nh),0,0,cvx.INTER_AREA);const dst=square.roi(new cvx.Rect(Math.floor((64-nw)/2),Math.floor((64-nh)/2),nw,nh));scaled.copyTo(dst);gray.delete();blur.delete();bw.delete();inset.delete();glyph.delete();scaled.delete();dst.delete();return square;
}
function recognizeCell(cell,cvx,model){
 const normalized=normalizeCell(cell,cvx);if(!normalized)return null;try{let bestN=null,best=-1;for(const t of model){const result=new cvx.Mat();cvx.matchTemplate(normalized,t.mat,result,cvx.TM_CCOEFF_NORMED);const score=result.doubleAt(0,0);result.delete();if(score>best){best=score;bestN=t.n;}}return best>=.42?bestN:null;}finally{normalized.delete();}
}
async function processFile(file,cvx,index,total){
 const bitmap=await createImageBitmap(file);let src=null,grid=null,model;
 try{const scale=Math.min(1.5,2200/Math.max(bitmap.width,bitmap.height));if(scale<1){const c=new OffscreenCanvas(Math.round(bitmap.width*scale),Math.round(bitmap.height*scale));c.getContext('2d').drawImage(bitmap,0,0,c.width,c.height);const resized=await createImageBitmap(c);src=imageToMat(resized,cvx);resized.close();}else src=imageToMat(bitmap,cvx);grid=prepareGrid(src,cvx);model=makeTemplates(cvx);const cells=Array(27).fill(null);
  for(let r=0;r<3;r++)for(let c=0;c<9;c++){const x=Math.round(c*grid.cols/9),y=Math.round(r*grid.rows/3),w=Math.round((c+1)*grid.cols/9)-x,h=Math.round((r+1)*grid.rows/3)-y,roi=grid.roi(new cvx.Rect(x,y,w,h));cells[r*9+c]=recognizeCell(roi,cvx,model);roi.delete();self.postMessage({type:'progress',message:`${file.name}: riconoscimento casella ${r*9+c+1}/27`,progress:((index+(r*9+c+1)/27)/total)*100});}
  return cells;
 }finally{bitmap.close();if(src)src.delete();if(grid)grid.delete();}
}
self.onmessage=async e=>{
 const {files}=e.data||{};try{self.postMessage({type:'status',message:'Avvio OpenCV nel worker…'});const cvx=await loadOpenCV();if(!cvx||!cvx.Mat)throw new Error('OpenCV non inizializzato nel worker');const results=[];for(let i=0;i<files.length;i++){self.postMessage({type:'status',message:`Analisi ${files[i].name}…`});const cells=await processFile(files[i],cvx,i,files.length);results.push({name:files[i].name,cells});}self.postMessage({type:'done',results});}catch(err){self.postMessage({type:'error',message:err&&err.message?err.message:String(err)});}};
