import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
test('hosted frontend: exact origin, token, private-network preflight and protected PDF',async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),'jobpilot-hosted-'));
  const port=40000+Math.floor(Math.random()*10000),origin='https://jobpilot.example.workers.dev',token='test-token-not-a-real-secret-1234567890';
  const child=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:String(port),DATA_DIR:dir,OPENAI_API_KEY:'',JOBPILOT_AUTHORIZED_BOARDS:'[]',JOBPILOT_FRONTEND_ORIGIN:origin,JOBPILOT_LOCAL_TOKEN:token},stdio:['ignore','pipe','pipe']});
  try{
    await Promise.race([once(child.stdout,'data'),new Promise((_,reject)=>setTimeout(()=>reject(Error('Server timeout')),6000))]);
    const base='http://127.0.0.1:'+port,auth={Origin:origin,Authorization:'Bearer '+token};
    const preflight=await fetch(base+'/api/profile',{method:'OPTIONS',headers:{Origin:origin,'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'authorization,content-type','Access-Control-Request-Private-Network':'true'}});
    assert.equal(preflight.status,204);
    assert.equal(preflight.headers.get('access-control-allow-origin'),origin);
    assert.equal(preflight.headers.get('access-control-allow-private-network'),'true');
    assert.equal((await fetch(base+'/api/profile',{method:'OPTIONS',headers:{Origin:'https://evil.example','Access-Control-Request-Method':'POST'}})).status,403);
    assert.equal((await fetch(base+'/api/state',{headers:{Origin:origin}})).status,401);
    assert.equal((await fetch(base+'/api/state',{headers:{Origin:'https://evil.example',Authorization:'Bearer '+token}})).status,403);
    const status=await fetch(base+'/api/state',{headers:auth});assert.equal(status.status,200);assert.equal(status.headers.get('access-control-allow-origin'),origin);assert.ok(!(await status.text()).includes(token));
    async function post(route,body){const r=await fetch(base+'/api/'+route,{method:'POST',headers:{...auth,'Content-Type':'application/json'},body:JSON.stringify(body)});const j=await r.json();assert.equal(r.status,200,j.error);return j}
    await post('profile',{name:'Test Candidate',email:'test@example.com'});
    const saved=await post('resume/save',{name:'Test',role:'Java Developer'}),r=saved.state.resumes[0],pdf=base+'/api/resumes/'+r.id+'/versions/'+r.versions[0].id+'/pdf';
    assert.equal((await fetch(pdf,{headers:{Origin:origin}})).status,401);
    const allowed=await fetch(pdf,{headers:auth});assert.equal(allowed.status,200);assert.ok(allowed.headers.get('access-control-expose-headers').includes('Content-Disposition'));assert.ok((await allowed.arrayBuffer()).byteLength>0);
    assert.equal((await fetch(base+'/api/state')).status,200);
  }finally{child.kill();await once(child,'exit');await rm(dir,{recursive:true,force:true})}
});
