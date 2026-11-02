const fs=require('node:fs'),assert=require('node:assert/strict');
const code=fs.readFileSync(__dirname+'/provider-response.js','utf8');
const run=(json,index=0)=>new Function('$input','$runIndex',code)({first:()=>({json})},index)[0].json;
const response={result:{response:'{"slides_outline":[]}'},success:true};
assert.equal(run({statusCode:200,body:response}).body,response);
assert.equal(run({statusCode:200,body:JSON.stringify(response)})._outdeck_ai.retry,false);
for(const code of [3036,4006,'AI_QUOTA'])assert.throws(()=>run({statusCode:429,body:{success:false,errors:[{code,message:'Quota'}]}}),/AI_QUOTA/);
assert.throws(()=>run({statusCode:429,body:{success:false,errors:[{message:'The daily free allocation has been exceeded'}]}}),/AI_QUOTA/);
for(const code of ['AI_ACCESS','AI_NOT_CONFIGURED','AI_CONFIGURATION'])assert.throws(()=>run({statusCode:502,body:{success:false,errors:[{code}]}}),/AI_ACCESS/);
for(const code of ['AI_LENGTH','AI_EMPTY','AI_STREAM_INTERRUPTED','AI_INPUT'])assert.throws(()=>run({statusCode:502,body:{success:false,errors:[{code}]}}),new RegExp(code));
for(const code of ['AI_BUSY','AI_TIMEOUT','AI_NETWORK'])assert.equal(run({statusCode:503,body:{success:false,errors:[{code}]}})._outdeck_ai.retry,true);
for(const status of [401,403])assert.throws(()=>run({statusCode:status,body:{success:false}}),/AI_ACCESS/);
for(const status of [429,500,502,503]){
 const response={statusCode:status,body:{success:false,errors:[{code:3040}]}};
 assert.equal(run(response,0)._outdeck_ai.delay_seconds,15);
 assert.equal(run(response,1)._outdeck_ai.delay_seconds,45);
 assert.throws(()=>run(response,2),/AI_BUSY/);
}
assert.equal(run({statusCode:429,body:{},headers:{'retry-after':'120'}})._outdeck_ai.delay_seconds,60);
assert.throws(()=>run({statusCode:400,body:{success:false,errors:[{code:5004}]}}),/AI_RESPONSE/);
assert.throws(()=>run({statusCode:200,body:{success:false,errors:[{code:5004}]}}),/AI_RESPONSE/);
console.log(JSON.stringify({status:'passed',daily_quota:'no_retry_including_4006',typed_terminal_errors:'no_retry',temporary_errors:'maximum_3_attempts',successful_body:'preserved'}));
