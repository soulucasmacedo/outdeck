/** One pixel reference used for derived image assets. Editors and every export
 * consume those same immutable PNG bytes instead of separate filter formulas. */
export type CurvePoint=[number,number];
export type ImageAdjustments={exposure_ev:number;contrast:number;highlights:number;shadows:number;whites:number;blacks:number;temperature:number;tint:number;vibrance:number;saturation:number;clarity:number;curves?:Partial<Record<'rgb'|'r'|'g'|'b',CurvePoint[]>>;hsl?:Array<{hue:number;saturation:number;luminance:number}>};
export const NEUTRAL_IMAGE_ADJUSTMENTS:ImageAdjustments={exposure_ev:0,contrast:0,highlights:0,shadows:0,whites:0,blacks:0,temperature:0,tint:0,vibrance:0,saturation:0,clarity:0};
const clamp=(v:number,lo=0,hi=1)=>Math.max(lo,Math.min(hi,v));
export function validateImageAdjustments(input:unknown):ImageAdjustments{
 if(!input||typeof input!=='object'||Array.isArray(input))throw new Error('Ajustes de imagem inválidos.');
 const next={...NEUTRAL_IMAGE_ADJUSTMENTS,...input} as ImageAdjustments;
 for(const key of Object.keys(input))if(![...Object.keys(NEUTRAL_IMAGE_ADJUSTMENTS),'curves','hsl'].includes(key))throw new Error(`Ajuste desconhecido: ${key}`);
 for(const key of Object.keys(NEUTRAL_IMAGE_ADJUSTMENTS) as Array<keyof typeof NEUTRAL_IMAGE_ADJUSTMENTS>){const value=next[key];const max=key==='exposure_ev'?5:1;if(typeof value!=='number'||!Number.isFinite(value)||Math.abs(value)>max)throw new Error(`Valor inválido para ${key}.`);}
 if(next.curves){for(const [channel,points] of Object.entries(next.curves)){if(!['rgb','r','g','b'].includes(channel)||!Array.isArray(points)||points.length<2||points.length>32||points[0][0]!==0||points[points.length-1][0]!==1)throw new Error('Curva inválida: inclua as extremidades 0 e 1.');for(let i=0;i<points.length;i++){const point=points[i];if(!Array.isArray(point)||point.length!==2||point.some(n=>!Number.isFinite(n)||n<0||n>1)||(i>0&&point[0]<=points[i-1][0]))throw new Error('Os pontos da curva devem ter X crescente e valores entre 0 e 1.');}}}
 if(next.hsl&&(next.hsl.length!==8||next.hsl.some(band=>!band||['hue','saturation','luminance'].some(key=>{const value=band[key as keyof typeof band];return typeof value!=='number'||!Number.isFinite(value)||Math.abs(value)>1;})||Object.keys(band).some(key=>!['hue','saturation','luminance'].includes(key)))))throw new Error('Use oito faixas HSL com valores entre -1 e 1.');
 return next;
}
export function isNeutralImageAdjustment(value:ImageAdjustments){return Object.keys(NEUTRAL_IMAGE_ADJUSTMENTS).every(key=>value[key as keyof ImageAdjustments]===0)&&(!value.hsl||value.hsl.every(band=>Object.values(band).every(n=>n===0)))&&(!value.curves||Object.values(value.curves).every(points=>points.every(([x,y])=>x===y)));}

/** Shape-preserving cubic Hermite interpolation, with no overshoot at extrema. */
export function curveLut(points:CurvePoint[]=[[0,0],[1,1]]):Uint8Array{
 const delta=points.slice(1).map((point,i)=>(point[1]-points[i][1])/(point[0]-points[i][0]));
 const slopes=points.map((_,i)=>i===0?delta[0]:i===points.length-1?delta[delta.length-1]:delta[i-1]*delta[i]<=0?0:2/(1/delta[i-1]+1/delta[i]));
 for(let i=0;i<delta.length;i++){if(delta[i]===0){slopes[i]=0;slopes[i+1]=0;continue;}const a=slopes[i]/delta[i],b=slopes[i+1]/delta[i],length=a*a+b*b;if(length>9){const scale=3/Math.sqrt(length);slopes[i]=scale*a*delta[i];slopes[i+1]=scale*b*delta[i];}}
 const result=new Uint8Array(256);let section=0;
 for(let index=0;index<256;index++){const x=index/255;while(section<points.length-2&&x>points[section+1][0])section++;const [x0,y0]=points[section],[x1,y1]=points[section+1],h=x1-x0,t=(x-x0)/h;result[index]=Math.round(clamp((2*t*t*t-3*t*t+1)*y0+(t*t*t-2*t*t+t)*h*slopes[section]+(-2*t*t*t+3*t*t)*y1+(t*t*t-t*t)*h*slopes[section+1])*255);}
 return result;
}
const linear=(v:number)=>v<=.04045?v/12.92:Math.pow((v+.055)/1.055,2.4);
const srgb=(v:number)=>v<=.0031308?12.92*v:1.055*Math.pow(Math.max(0,v),1/2.4)-.055;
function hsv(r:number,g:number,b:number):[number,number,number]{const max=Math.max(r,g,b),min=Math.min(r,g,b),delta=max-min;let h=delta===0?0:max===r?((g-b)/delta)%6:max===g?(b-r)/delta+2:(r-g)/delta+4;return[(h*60+360)%360,max?delta/max:0,max];}
function rgb(h:number,s:number,v:number):[number,number,number]{const c=v*s,x=c*(1-Math.abs((h/60)%2-1)),m=v-c,channels=h<60?[c,x,0]:h<120?[x,c,0]:h<180?[0,c,x]:h<240?[0,x,c]:h<300?[x,0,c]:[c,0,x];return channels.map(n=>n+m) as [number,number,number];}
export function adjustImagePixels(source:Uint8Array|Uint8ClampedArray,width:number,height:number,input:ImageAdjustments):Uint8ClampedArray{
 const a=validateImageAdjustments(input);if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width*height>20_000_000||source.length!==width*height*4)throw new Error('Imagem fora do limite de 20 megapixels.');
 const out=new Uint8ClampedArray(source);if(isNeutralImageAdjustment(a))return out;
 const curves={rgb:curveLut(a.curves?.rgb),r:curveLut(a.curves?.r),g:curveLut(a.curves?.g),b:curveLut(a.curves?.b)},exposure=Math.pow(2,a.exposure_ev);
 for(let at=0;at<out.length;at+=4){if(!out[at+3])continue;let channels=[linear(source[at]/255),linear(source[at+1]/255),linear(source[at+2]/255)];
  channels=channels.map((value,i)=>value*exposure*(i===0?1+a.temperature*.15-a.tint*.04:i===1?1+a.tint*.08:1-a.temperature*.15-a.tint*.04));
  const lum=channels[0]*.2126+channels[1]*.7152+channels[2]*.0722,shadow=Math.pow(1-clamp(lum),2),highlight=Math.pow(clamp(lum),2);
  channels=channels.map(value=>{let v=(value-.18)*(1+a.contrast*.75)+.18;v+=(a.shadows*shadow+a.highlights*highlight)*.3;v+=(a.whites*highlight+a.blacks*shadow)*.18;return clamp(srgb(v));});
  let [h,s,v]=hsv(channels[0],channels[1],channels[2]);s=clamp(s*(1+a.saturation)*(1+a.vibrance*(1-s)));
  if(a.hsl){let dh=0,ds=0,dv=0,total=0;for(let band=0;band<8;band++){const distance=Math.min(Math.abs(h-band*45),360-Math.abs(h-band*45)),weight=distance<90?(1+Math.cos(distance*Math.PI/90))/2:0;dh+=a.hsl[band].hue*weight;ds+=a.hsl[band].saturation*weight;dv+=a.hsl[band].luminance*weight;total+=weight;}if(total){h=(h+dh/total*30+360)%360;s=clamp(s*(1+ds/total));v=clamp(v*(1+dv/total*.5));}}
  channels=rgb(h,s,v);for(let channel=0;channel<3;channel++){const byte=Math.round(clamp(channels[channel])*255),key=(['r','g','b'] as const)[channel];out[at+channel]=curves[key][curves.rgb[byte]];}
 }
 if(a.clarity){const base=new Uint8ClampedArray(out);for(let y=0;y<height;y++)for(let x=0;x<width;x++){const at=(y*width+x)*4;if(!base[at+3])continue;for(let c=0;c<3;c++){let sum=0,weight=0;for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const sx=clamp(x+dx,0,width-1),sy=clamp(y+dy,0,height-1),i=(sy*width+sx)*4,w=base[i+3]/255;sum+=base[i+c]*w;weight+=w;}out[at+c]=base[at+c]+a.clarity*.6*(base[at+c]-(weight?sum/weight:base[at+c]));}}}
 return out;
}
