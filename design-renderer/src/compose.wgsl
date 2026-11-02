struct Params { width:u32, height:u32, blend:u32, count:u32, opacity:f32, p1:f32,p2:f32,p3:f32 };
struct Condition { channel:u32,p0:u32,p1:u32,p2:u32,source:vec4<f32>,backdrop:vec4<f32> };
@group(0) @binding(0) var<storage,read> backdrop:array<u32>;
@group(0) @binding(1) var<storage,read> source:array<u32>;
@group(0) @binding(2) var<storage,read_write> output:array<u32>;
@group(0) @binding(3) var<uniform> params:Params;
@group(0) @binding(4) var<storage,read> conditions:array<Condition>;
fn threshold(v:f32,t:vec4<f32>)->f32{
 var up=select(0.,1.,v>=t.x);if(t.x!=t.y){up=clamp((v-t.x)/(t.y-t.x),0.,1.);}
 var down=select(0.,1.,v<=t.w);if(t.z!=t.w){down=clamp((t.w-v)/(t.w-t.z),0.,1.);}
 return min(up,down);
}
fn channel(c:vec3<f32>,ch:u32)->f32{switch ch{case 1u:{return c.r;}case 2u:{return c.g;}case 3u:{return c.b;}default:{return dot(c,vec3<f32>(.2126,.7152,.0722));}}}
@compute @workgroup_size(8,8)
fn compose(@builtin(global_invocation_id) pos:vec3<u32>){
 if(pos.x>=params.width||pos.y>=params.height){return;}let index=pos.y*params.width+pos.x;
 let b=unpack4x8unorm(backdrop[index]);let s=unpack4x8unorm(source[index]);var a=s.a*params.opacity;
 for(var i=0u;i<params.count;i++){let c=conditions[i];a*=threshold(channel(s.rgb,c.channel),c.source)*threshold(channel(b.rgb,c.channel),c.backdrop);}
 var blended=s.rgb;
 switch params.blend{
  case 1u:{blended=b.rgb*s.rgb;}case 2u:{blended=b.rgb+s.rgb-b.rgb*s.rgb;}
  case 3u:{blended=select(vec3<f32>(1.)-2.*(vec3<f32>(1.)-b.rgb)*(vec3<f32>(1.)-s.rgb),2.*b.rgb*s.rgb,b.rgb<=vec3<f32>(.5));}
  case 4u:{blended=min(b.rgb,s.rgb);}case 5u:{blended=max(b.rgb,s.rgb);}case 6u:{blended=abs(b.rgb-s.rgb);}case 7u:{blended=b.rgb+s.rgb-2.*b.rgb*s.rgb;}default:{}
 }
 let alpha=a+b.a*(1.-a);var rgb=vec3<f32>(0.);if(alpha>0.){rgb=((1.-a)*b.a*b.rgb+(1.-b.a)*a*s.rgb+a*b.a*blended)/alpha;}
 output[index]=pack4x8unorm(vec4<f32>(rgb,alpha));
}
