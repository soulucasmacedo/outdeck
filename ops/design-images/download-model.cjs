const fs=require('node:fs'),path=require('node:path'),{Readable,Transform}=require('node:stream'),{pipeline}=require('node:stream/promises'),{createHash}=require('node:crypto');
const model=require('./models.json')['birefnet-general-lite'];
(async()=>{
 const directory=path.resolve(process.argv[2]||'tmp/design-image-models');fs.mkdirSync(directory,{recursive:true});const file=path.join(directory,model.filename);
 const valid=file=>{const data=fs.readFileSync(file);return data.length===model.bytes&&createHash('sha256').update(data).digest('hex')===model.sha256;};
 if(fs.existsSync(file)){if(!valid(file))throw Error('Existing model failed integrity; preserve it for inspection.');console.log('Pinned model is already present.');return;}
 const response=await fetch(model.url,{signal:AbortSignal.timeout(300000)});if(!response.ok)throw Error('Model download failed: '+response.status);
 const partial=file+'.part-'+Date.now();let bytes=0;
 await pipeline(Readable.fromWeb(response.body),new Transform({transform(chunk,_encoding,done){bytes+=chunk.length;done(bytes>model.bytes?Error('Model exceeds expected size'):null,chunk);}}),fs.createWriteStream(partial,{flags:'wx'}));
 if(!valid(partial))throw Error('Downloaded model failed integrity; no model was activated.');fs.renameSync(partial,file);console.log('Pinned model verified.');
})().catch(error=>{console.error(error.message);process.exitCode=1;});
