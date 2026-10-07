const SVG_NS='http://www.w3.org/2000/svg';
export const PLAN_PNG_SIZE={width:5000,height:4500};
const FULL_VIEW='-70 -70 1230 1110';

/** SVG images do not reliably load webfonts, including embedded font data.
 * Paint text with the document's loaded font first, keeping each text node's
 * position, wrapping, transform and stacking order in the exported SVG. */
export async function prepareFloorPlanExport(original:SVGSVGElement){
  await Promise.all([document.fonts.load('400 16px "Noto Sans KR"'),document.fonts.load('600 16px "Noto Sans KR"')]);
  await document.fonts.ready;
  const copy=original.cloneNode(true) as SVGSVGElement;
  copy.removeAttribute('id');copy.removeAttribute('class');copy.setAttribute('aria-hidden','true');
  copy.setAttribute('width',String(PLAN_PNG_SIZE.width));copy.setAttribute('height',String(PLAN_PNG_SIZE.height));copy.setAttribute('viewBox',FULL_VIEW);
  Object.assign(copy.style,{position:'fixed',left:'-10000px',top:'0',width:`${PLAN_PNG_SIZE.width}px`,height:`${PLAN_PNG_SIZE.height}px`,pointerEvents:'none'});
  copy.querySelector<SVGGElement>('[data-export-labels]')!.style.display='inline';
  const background=copy.querySelector('[data-map-background]')!;
  Object.entries({x:'-70',y:'-70',width:'1230',height:'1110'}).forEach(([k,v])=>background.setAttribute(k,v));
  document.body.append(copy);
  try{
    for(const text of copy.querySelectorAll<SVGTextElement>('text')){
      const box=text.getBBox();if(!text.textContent?.trim()||!box.width||!box.height)continue;
      const runs=text.querySelectorAll<SVGTSpanElement>('tspan');
      const leaves:SVGTextContentElement[]=runs.length?Array.from(runs):[text];
      const styles=leaves.map(leaf=>getComputedStyle(leaf));
      const padding=Math.max(1,...styles.map(s=>parseFloat(s.strokeWidth)||0));
      const x=box.x-padding,y=box.y-padding,width=box.width+padding*2,height=box.height+padding*2;
      const matrix=text.getCTM()!;
      const resolution=Math.max(1,Math.hypot(matrix.a,matrix.b),Math.hypot(matrix.c,matrix.d));
      const canvas=document.createElement('canvas');canvas.width=Math.ceil(width*resolution);canvas.height=Math.ceil(height*resolution);
      const ctx=canvas.getContext('2d')!;
      ctx.setTransform(canvas.width/width,0,0,canvas.height/height,-x*canvas.width/width,-y*canvas.height/height);
      for(let i=0;i<leaves.length;i++){
        const leaf=leaves[i],style=styles[i];if(!leaf.getNumberOfChars())continue;
        const position=leaf.getStartPositionOfChar(0),content=leaf.textContent??'';
        // Canvas synthesizes bold even when the app disables font synthesis.
        // Use the actual loaded face's weight in that case, as SVG does.
        const faces=Array.from(document.fonts).filter(face=>style.fontFamily.includes(face.family.replace(/["']/g,'')));
        const weights=faces.flatMap(face=>face.weight.split(' ').map(Number)).filter(Number.isFinite);
        const requested=Number(style.fontWeight),supported=faces.some(face=>{const [low,high=low]=face.weight.split(' ').map(Number);return requested>=low&&requested<=high;});
        const weight=style.fontSynthesis==='none'&&!supported&&weights.length?weights.reduce((a,b)=>Math.abs(b-requested)<Math.abs(a-requested)?b:a):style.fontWeight;
        ctx.font=`${style.fontStyle} ${weight} ${style.fontSize} ${style.fontFamily}`;
        ctx.textAlign='left';ctx.textBaseline='alphabetic';ctx.letterSpacing=style.letterSpacing==='normal'?'0px':style.letterSpacing;
        // Character extents account for SVG's dominant-baseline (including
        // central on block labels); convert their top to a canvas baseline.
        const baseline=leaf.getExtentOfChar(0).y+ctx.measureText(content).fontBoundingBoxAscent;
        const fill=()=>{if(style.fill==='none')return;ctx.globalAlpha=Number(style.opacity)*Number(style.fillOpacity);ctx.fillStyle=style.fill;ctx.fillText(content,position.x,baseline);};
        const stroke=()=>{if(style.stroke==='none')return;ctx.globalAlpha=Number(style.opacity)*Number(style.strokeOpacity);ctx.strokeStyle=style.stroke;ctx.lineWidth=parseFloat(style.strokeWidth);ctx.lineJoin=style.strokeLinejoin as CanvasLineJoin;ctx.strokeText(content,position.x,baseline);};
        if(style.paintOrder.startsWith('stroke')){stroke();fill();}else{fill();stroke();}
      }
      const image=document.createElementNS(SVG_NS,'image');
      Object.entries({x,y,width,height}).forEach(([k,v])=>image.setAttribute(k,String(v)));
      if(text.hasAttribute('transform'))image.setAttribute('transform',text.getAttribute('transform')!);
      image.setAttribute('href',canvas.toDataURL('image/png'));
      image.setAttribute('data-export-text',text.textContent);image.setAttribute('data-export-font',styles[0].fontFamily);
      text.replaceWith(image);
    }
    copy.removeAttribute('style');return copy;
  }finally{copy.remove();}
}

export async function floorPlanPng(original:SVGSVGElement){
  const svg=await prepareFloorPlanExport(original);
  const url=URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)],{type:'image/svg+xml;charset=utf-8'}));
  try{
    const image=new Image();image.src=url;await image.decode();
    const canvas=document.createElement('canvas');canvas.width=PLAN_PNG_SIZE.width;canvas.height=PLAN_PNG_SIZE.height;
    canvas.getContext('2d')!.drawImage(image,0,0);
    return await new Promise<Blob>((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('도면 이미지를 만들 수 없습니다.')),'image/png'));
  }finally{URL.revokeObjectURL(url);}
}
