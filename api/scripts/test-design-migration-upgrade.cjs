// Run only against an isolated database with migrations 000–006 applied.
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto'),{readFile}=require('node:fs/promises'),path=require('node:path');
const {Client}=require('pg');
const uri=process.env.DATABASE_URL;
assert.ok(uri);assert.match(new URL(uri).pathname.slice(1),/^outdeck_(design|reliability)_test_[a-z0-9_]+$/);
(async()=>{
 const c=new Client({connectionString:uri});await c.connect();
 try{
  const [owner,design,task,message,first,second]=Array.from({length:6},randomUUID);
  await c.query("INSERT INTO users(id,email,password_hash,name,role) VALUES($1,$2,'offline','Migration test','member')",[owner,owner+'@test.invalid']);
  await c.query("INSERT INTO design_documents(id,owner_id,document,version) VALUES($1,$2,$3,0)",[design,owner,JSON.stringify({schema:'outdeck.design/1',version:0})]);
  await c.query("INSERT INTO design_agent_tasks(id,design_id,actor_id,status) VALUES($1,$2,$3,'completed')",[task,design,owner]);
  await c.query("INSERT INTO design_agent_messages(id,task_id,design_id,actor_id,request_hash,message,status) VALUES($1,$2,$3,$4,'test','test','completed')",[message,task,design,owner]);
  await c.query("INSERT INTO design_briefing_images(id,design_id,actor_id,name,mime,sha256,data) VALUES($1,$2,$3,'before.png','image/png','old',$4)",[first,design,owner,Buffer.from('existing')]);
  await c.query("INSERT INTO design_briefing_jobs(message_id,image_id,status,usage) VALUES($1,$2,'completed',$3)",[message,first,JSON.stringify({neurons:42})]);
  await c.query(await readFile(path.resolve(__dirname,'../migrations/007_multiple_briefing_images.sql'),'utf8'));
  await c.query(await readFile(path.resolve(__dirname,'../migrations/008_design_edit_reviews.sql'),'utf8'));
  const saved=await c.query('SELECT status,usage FROM design_briefing_jobs WHERE message_id=$1 AND image_id=$2',[message,first]);
  assert.deepEqual(saved.rows,[{status:'completed',usage:{neurons:42}}]);
  await c.query("INSERT INTO design_briefing_images(id,design_id,actor_id,name,mime,sha256,data) VALUES($1,$2,$3,'after.png','image/png','new',$4)",[second,design,owner,Buffer.alloc(2*1024*1024+1,1)]);
  await c.query("INSERT INTO design_briefing_jobs(message_id,image_id,status) VALUES($1,$2,'completed')",[message,second]);
  assert.equal((await c.query('SELECT count(*)::int AS count FROM design_briefing_jobs WHERE message_id=$1',[message])).rows[0].count,2);
  await assert.rejects(c.query("INSERT INTO design_briefing_jobs(message_id,image_id,status) VALUES($1,$2,'completed')",[message,second]),e=>e.code==='23505');
  await c.query('DELETE FROM design_agent_messages WHERE id=$1',[message]);
  assert.equal((await c.query('SELECT count(*)::int AS count FROM design_briefing_jobs WHERE message_id=$1',[message])).rows[0].count,0,'Existing message foreign key still cascades');
  await c.query('DELETE FROM design_documents WHERE id=$1',[design]);await c.query('DELETE FROM users WHERE id=$1',[owner]);
  console.log('Migration 007 preserved the previous job, allowed multiple images and retained cascading cleanup.');
 }finally{await c.end();}
})().catch(error=>{console.error(error);process.exitCode=1;});
