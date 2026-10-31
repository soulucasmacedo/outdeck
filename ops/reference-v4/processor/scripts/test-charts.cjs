const assert=require('node:assert/strict');
process.env.PROCESSOR_MAX_CHARTS='1';
const {CHART_TYPES,ChartElementSchema,ThemeConfigSchema}=require('../dist/schemas/render.schema.js');
const {normalizeTheme}=require('../dist/pptx/theme.js');
const {buildChartOption,renderChartSvg,svgToPng}=require('../dist/pptx/visuals/echarts-visual.js');
function data(type){
  if(type==='gauge')return {value:76,max:100};
  if(['scatter','bubble'].includes(type))return {points:[{x:10,y:20,size:5},{x:20,y:30,size:8}]};
  if(['treemap','sunburst'].includes(type))return {tree:[{name:'A',children:[{name:'A1',value:30},{name:'A2',value:20}]},{name:'B',value:50}]};
  if(type==='sankey')return {nodes:[{name:'A'},{name:'B'}],links:[{source:'A',target:'B',value:50}]};
  return {categories:['Jan','Fev','Mar'],series:[{name:'Receita',values:type==='waterfall'?[100,40,-15]:[80,110,125]}]};
}
const luminance=hex=>hex.replace('#','').match(/../g).map(v=>parseInt(v,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
const ratio=(a,b)=>{a=luminance(a);b=luminance(b);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);};
let cases=0;
for(const dark of [false,true])for(const design of ['editorial','bold','minimal'])for(const chart_type of CHART_TYPES){
  const raw={background_color:dark?'151B2A':'F4EDE2',font_header:'Poppins',font_body:'Manrope',brand_palette:{background:dark?'151B2A':'F4EDE2',ink:'382824',primary:'7A3444',secondary:'A96D58'}};
  const theme=normalizeTheme(ThemeConfigSchema.passthrough().parse(raw));
  const chart=ChartElementSchema.parse({id:'test',type:'chart',chart_type,design,title:'Ação e referência',frame:{x:0,y:0,width:1,height:1},...data(chart_type)});
  const option=buildChartOption(chart,theme,raw);
  const svg=renderChartSvg(chart,theme,raw,8,4.5);
  assert.match(svg,/<svg/);assert.ok(svg.length>500);
  if(['funnel','heatmap'].includes(chart_type))for(const item of option.series[0].data)assert.ok(ratio(item.label.color,item.itemStyle.color)>=4.5,`${chart_type}: unreadable inside label`);
  if(['treemap','sunburst'].includes(chart_type)){
    const check=nodes=>nodes.forEach(node=>{assert.ok(ratio(node.label.color,node.itemStyle.color)>=4.5);if(node.children)check(node.children);});
    check(option.series[0].data);
  }
  cases++;
}
const {EventEmitter}=require('node:events'),{PassThrough}=require('node:stream');
const childProcess=require('node:child_process'),originalSpawn=childProcess.spawn;
let active=0,peak=0,conversions=0;
childProcess.spawn=()=>{
  const child=new EventEmitter();child.stdout=new PassThrough();child.stderr=new PassThrough();child.stdin=new PassThrough();child.kill=()=>{};
  const index=conversions++;active++;peak=Math.max(peak,active);
  child.stdin.on('finish',()=>setTimeout(()=>{child.stdout.write(Buffer.from('png'));active--;child.emit('close',index===1?1:0);},5));
  return child;
};
Promise.allSettled([svgToPng('<svg/>'),svgToPng('<svg/>'),svgToPng('<svg/>'),svgToPng('<svg/>')]).then(results=>{
  assert.equal(peak,1);assert.equal(conversions,4);assert.equal(results.filter(r=>r.status==='fulfilled').length,3);
  console.log(JSON.stringify({status:'passed',chartCases:cases,backgrounds:2,designs:3,types:CHART_TYPES.length,boundedRasterizers:true,errorReleasesPermit:true}));
}).catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>{childProcess.spawn=originalSpawn;});
