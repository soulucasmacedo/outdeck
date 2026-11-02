struct Params {width:u32,height:u32,blend:u32,count:u32,opacity:f32,p1:f32,p2:f32,p3:f32};
@group(0) @binding(0) var<storage,read> pixels:array<u32>;
@group(0) @binding(1) var<uniform> params:Params;
@vertex fn vertex(@builtin(vertex_index) index:u32)->@builtin(position) vec4<f32>{let points=array<vec2<f32>,3>(vec2<f32>(-1.,-1.),vec2<f32>(3.,-1.),vec2<f32>(-1.,3.));return vec4<f32>(points[index],0.,1.);}
@fragment fn fragment(@builtin(position) pos:vec4<f32>)->@location(0) vec4<f32>{
 let p=vec2<u32>(pos.xy);
 let color=unpack4x8unorm(pixels[p.y*params.width+p.x]);
 // Editor presentation only; exported scene alpha remains unchanged.
 let paper=vec3<f32>(0.92549,0.93333,0.91373);
 return vec4<f32>(color.rgb*color.a+paper*(1.-color.a),1.);
}
