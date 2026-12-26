import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createHash} from 'node:crypto';

test('one-click and scheduled authorized submissions, cap and duplicate lock',async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),'jobpilot-auto-'));
  const mock=path.join(dir,'mock.mjs'), calls=path.join(dir,'posts.jsonl');
  await writeFile(mock,`
import {appendFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const realFetch=globalThis.fetch;
const jobs=[123,124,125].map(id=>({id,title:'Java Developer '+id,absolute_url:'https://example.com/jobs/'+id,location:{name:'Pune'},content:'Java backend developer'}));
globalThis.fetch=async(url,opts={})=>{
  const u=new URL(url);
  if(u.hostname!=='boards-api.greenhouse.io')return realFetch(url,opts);
  if(u.pathname==='/v1/boards/example/jobs')return Response.json({jobs});
  const id=Number(u.pathname.split('/').at(-1));
  if(opts.method==='POST'){
    const pdf=Buffer.from(await opts.body.get('resume').arrayBuffer());
    await appendFile(process.env.MOCK_POST_LOG,JSON.stringify({id,name:opts.body.get('first_name'),hash:createHash('sha256').update(pdf).digest('hex')})+'\\n');
    if(id===124)throw Error('simulated connection lost');
    return Response.json({success:true,application_id:'receipt-'+id});
  }
  return Response.json({id,title:'Java Developer '+id,questions:[{required:true,label:'Resume',fields:[{name:'resume',type:'input_file'}]}]});
};
`);
  const port=30000+Math.floor(Math.random()*10000);
  const config=JSON.stringify([{platform:'Greenhouse',board:'example',key:'secret-only-on-server',authorized:true,scheduled:true,approvedPostings:['123','124']}]);
  const child=spawn(process.execPath,['--import',mock,'server.mjs'],{env:{...process.env,PORT:String(port),DATA_DIR:dir,MOCK_POST_LOG:calls,OPENAI_API_KEY:'',JOBPILOT_AUTHORIZED_BOARDS:config},stdio:['ignore','pipe','pipe']});
  try{
    await Promise.race([once(child.stdout,'data'),new Promise((_,reject)=>setTimeout(()=>reject(Error('Server timeout')),6000))]);
    const base='http://127.0.0.1:'+port;
    async function post(p,b,status=200){const r=await fetch(base+'/api/'+p,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)});const j=await r.json();assert.equal(r.status,status,j.error);return j}
    await post('profile',{name:'Test Candidate',email:'test@example.com',skills:[{title:'Java'}]});
    await post('source/add',{platform:'Greenhouse',board:'example',company:'Example'});
    const found=await post('jobs/sync',{});
    assert.equal(found.state.jobs.length,3);
    assert.ok(!JSON.stringify(found).includes('secret-only-on-server'));
    const prepared=await post('application/prepare',{jobId:found.state.jobs.find(j=>j.postingId==='123').id});
    const a=prepared.state.applications.find(a=>a.id===prepared.id);
    assert.equal(a.canSubmit,true);
    await post('application/submit',{id:a.id,resumeHash:a.resume.hash},400);
    await post('application/submit',{id:a.id,approved:true,resumeHash:'wrong'},400);
    const submitted=await post('application/submit',{id:a.id,approved:true,resumeHash:a.resume.hash});
    assert.equal(submitted.state.applications[0].status,'Applied');
    assert.equal(submitted.state.applications[0].confirmation,'receipt-123');
    const bytes=Buffer.from(await (await fetch(base+'/api/applications/'+a.id+'/pdf')).arrayBuffer());
    assert.equal(createHash('sha256').update(bytes).digest('hex'),a.resume.hash);
    await post('application/submit',{id:a.id,approved:true,resumeHash:a.resume.hash},409);
    await post('settings',{autoPrepare:true,autoSubmit:true,acknowledged:true,targetRoles:'Java Developer',minScore:0,dailyLimit:10,submissionLimit:2});
    const ran=await post('automation/run',{});
    const second=ran.state.applications.find(a=>a.job.postingId==='124');
    const third=ran.state.applications.find(a=>a.job.postingId==='125');
    assert.equal(second.status,'Unverified');
    assert.ok(second.submissionAttemptedAt);
    assert.equal(second.canSubmit,false);
    assert.equal(third.status,'Ready');
    assert.equal(third.canSubmit,false);
    await post('application/edit',{id:second.id,summary:'Changed'},400);
    await post('automation/run',{});
    const posts=(await readFile(calls,'utf8')).trim().split('\n').map(JSON.parse);
    assert.deepEqual(posts.map(p=>p.id),[123,124]);
    assert.equal(posts[0].hash,a.resume.hash);
    assert.equal(posts[1].hash,second.resume.hash);
    assert.equal(posts[0].name,'Test');
  }finally{child.kill();await once(child,'exit');await rm(dir,{recursive:true,force:true})}
});
