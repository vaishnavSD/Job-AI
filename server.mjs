import http from 'node:http';
import {readFile,writeFile,mkdir,rename} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {sections,clean,safeUrl,makeJobKey,match,tailor,buildResume,snapshot,collect} from './engine.mjs';
const root=path.dirname(fileURLToPath(import.meta.url)), dataDir=process.env.DATA_DIR||path.join(root,'data'), dbFile=path.join(dataDir,'state.json');
const blank=()=>({profile:{name:'',email:'',phone:'',location:'',links:'',summary:'',...Object.fromEntries(sections.map(s=>[s,[]]))},resumes:[],jobs:[],sources:[],applications:[],settings:{autoPrepare:false,intervalMinutes:60,dailyLimit:10,minScore:15,targetRoles:'',location:''},lastSync:null,logs:[]});
await mkdir(dataDir,{recursive:true,mode:0o700});
let state=existsSync(dbFile)?JSON.parse(await readFile(dbFile,'utf8')):blank();
const id=()=>randomUUID(), now=()=>new Date().toISOString();
const log=(message)=>{state.logs.unshift({id:id(),date:now(),message});state.logs=state.logs.slice(0,100)};
let writeQueue=Promise.resolve();
const save=()=>{const data=JSON.stringify(state,null,2);writeQueue=writeQueue.catch(()=>{}).then(async()=>{await writeFile(dbFile+'.tmp',data,{mode:0o600});await rename(dbFile+'.tmp',dbFile)});return writeQueue};
const fail=(message,status=400)=>Object.assign(new Error(message),{status});
const get=(arr,key)=>{const x=arr.find(r=>r.id===key);if(!x)throw fail('Record not found',404);return x};
const limited=(v,min,max,d)=>Number.isFinite(Number(v))?Math.max(min,Math.min(max,Math.round(Number(v)))):d;
function publicState(){return {...state,resumes:state.resumes.map(r=>({...r,versions:r.versions.map(({pdf,...v})=>v)})),applications:state.applications.map(a=>({...a,resume:(({pdf,...r})=>r)(a.resume)})),jobs:state.jobs.map(j=>({...j,match:match(state.profile,j).score})),aiConfigured:!!process.env.OPENAI_API_KEY}}
function ensureProfile(){if(!state.profile.name||!state.profile.email)throw fail('Add your name and email in My Profile first.')}
function findJob(key){return get(state.jobs,key)}
const appExists=job=>state.applications.find(x=>x.jobId===job.id||x.jobKey===makeJobKey(job));
let busy=false;
async function prepare(job,baseId,mode='manual'){
  ensureProfile();const existing=appExists(job);if(existing)return existing;
  const base=baseId?get(state.resumes,baseId):state.resumes.find(r=>r.isDefault&&!r.archived)||state.resumes.find(r=>!r.archived);if(base?.archived)throw fail('Choose an active resume');
  const content=await tailor(structuredClone(state.profile),base,job);
  const duplicate=appExists(job);if(duplicate)return duplicate;
  const app={id:id(),jobId:job.id,jobKey:makeJobKey(job),job:structuredClone(job),mode,status:'Ready',createdAt:now(),updatedAt:now(),submittedAt:null,confirmation:'',history:[{status:'Ready',date:now()}],resume:snapshot(content)};
  state.applications.unshift(app);log('Prepared '+job.title+' at '+job.company);await save();return app;
}
async function sync(){
  if(busy)throw fail('Sync/automation already running',409);busy=true;
  try{const results=[];for(const source of state.sources){try{const incoming=await collect(source);let added=0;for(const job of incoming){const known=state.jobs.find(j=>j.id===job.id||makeJobKey(j)===makeJobKey(job));if(known){Object.assign(known,{...job,id:known.id})}else{state.jobs.push(job);added++}}source.lastResult=added+' new / '+incoming.length+' found';source.lastSync=now();results.push({source:source.company,status:source.lastResult})}catch(e){source.lastResult=e.message;results.push({source:source.company,status:e.message})}}state.lastSync=now();log('Synced '+state.sources.length+' feeds');await save();return results}finally{busy=false}
}
async function autoPrepare(){
  if(!state.settings.autoPrepare||busy||!state.profile.name||!state.profile.email)return;busy=true;
  try{const s=state.settings,day=now().slice(0,10),count=state.applications.filter(x=>x.mode==='automatic preparation'&&x.createdAt.slice(0,10)===day).length;const roles=s.targetRoles.split(',').map(x=>x.trim().toLowerCase()).filter(Boolean);const candidates=state.jobs.filter(j=>!appExists(j)&&(!roles.length||roles.some(r=>j.title.toLowerCase().includes(r)))&&(!s.location||j.location.toLowerCase().includes(s.location.toLowerCase()))).map(j=>({j,score:match(state.profile,j).score})).filter(x=>x.score>=s.minScore).sort((a,b)=>b.score-a.score).slice(0,Math.max(0,s.dailyLimit-count));for(const {j} of candidates){if(!state.settings.autoPrepare)break;await prepare(j,null,'automatic preparation')}}finally{busy=false}
}
async function json(req){let chunks=[],size=0;for await(const chunk of req){size+=chunk.length;if(size>1_000_000)throw fail('Request too large',413);chunks.push(chunk)}try{return JSON.parse(Buffer.concat(chunks).toString()||'{}')}catch{throw fail('Invalid JSON')}}
function response(res,data,status=200){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data))}
function pdfResponse(res,s){res.writeHead(200,{'Content-Type':'application/pdf','Content-Disposition':'inline; filename="'+s.filename+'"','Cache-Control':'no-store'});res.end(Buffer.from(s.pdf,'base64'))}
const files={'/':'index.html','/app.js':'app.js','/styles.css':'styles.css'};
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8'};
const server=http.createServer(async(req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  try{const url=new URL(req.url,'http://localhost'),p=url.pathname,m=req.method;
    // Local-only website: reject cross-origin write attempts and DNS rebinding.
    if(!/^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(req.headers.host||''))throw fail('Local access only',403);
    if(!['GET','HEAD'].includes(m)&&((req.headers.origin&&req.headers.origin!=='http://'+req.headers.host)||!String(req.headers['content-type']||'').startsWith('application/json')))throw fail('Origin or content type rejected',403);
    if(m==='GET'&&files[p]){const file=files[p];res.writeHead(200,{'Content-Type':types[path.extname(file)]});return res.end(await readFile(path.join(root,'public',file)))}
    if(m==='GET'&&p==='/api/state')return response(res,publicState());
    let q=p.match(/^\/api\/applications\/([^/]+)\/pdf$/);if(m==='GET'&&q)return pdfResponse(res,get(state.applications,q[1]).resume);
    q=p.match(/^\/api\/resumes\/([^/]+)\/versions\/([^/]+)\/pdf$/);if(m==='GET'&&q)return pdfResponse(res,get(get(state.resumes,q[1]).versions,q[2]));
    if(m!=='POST')throw fail('Not found',404);const b=await json(req);
    if(p==='/api/profile'){const next={};for(const k of ['name','email','phone','location','links','summary'])next[k]=clean(b[k],k==='summary'?5000:1000);for(const s of sections){next[s]=Array.isArray(b[s])?b[s].slice(0,100).map(x=>({id:clean(x.id,100)||id(),title:clean(x.title,500),detail:clean(x.detail,6000)})).filter(x=>x.title):[]}state.profile=next}
    else if(p==='/api/resume/save'){ensureProfile();const old=b.id?get(state.resumes,b.id):null;if(old?.archived)throw fail('Resume is archived');const r={id:old?.id||id(),name:clean(b.name,150),role:clean(b.role,150),summary:clean(b.summary,5000),selectedIds:Array.isArray(b.selectedIds)?b.selectedIds.map(x=>clean(x,100)):[],isDefault:!!b.isDefault,archived:false,versions:old?.versions||[]};if(!r.name||!r.role)throw fail('Resume name and role are required');if(r.isDefault)state.resumes.forEach(x=>x.isDefault=false);r.versions.unshift({id:id(),number:r.versions.length+1,createdAt:now(),...snapshot(buildResume(state.profile,r))});if(old)Object.assign(old,r);else state.resumes.unshift(r)}
    else if(p==='/api/resume/delete'){get(state.resumes,b.id).archived=true;get(state.resumes,b.id).isDefault=false}
    else if(p==='/api/source/add'){const platform=clean(b.platform),board=clean(b.board,80);if(!['Greenhouse','Lever'].includes(platform)||!/^[a-zA-Z0-9_-]+$/.test(board))throw fail('Pick a platform and valid board identifier');if(state.sources.some(s=>s.platform===platform&&s.board===board))throw fail('Source already exists');state.sources.push({id:id(),platform,board,company:clean(b.company,150)||board,lastResult:'Not synced'})}
    else if(p==='/api/source/delete'){state.sources=state.sources.filter(x=>x.id!==b.id)}
    else if(p==='/api/jobs/sync'){const results=await sync();await autoPrepare();return response(res,{results,state:publicState()})}
    else if(p==='/api/job/add'){const job={id:id(),platform:clean(b.platform,80)||'Manual',company:clean(b.company,150),title:clean(b.title,200),location:clean(b.location,200),url:safeUrl(b.url),description:clean(b.description),collectedAt:now()};if(!job.company||!job.title||!job.url||!job.description)throw fail('Company, title, valid application link and description are required');if(state.jobs.some(j=>makeJobKey(j)===makeJobKey(job)))throw fail('Job already exists');state.jobs.unshift(job)}
    else if(p==='/api/application/prepare'){const app=await prepare(findJob(b.jobId),b.baseId);return response(res,{id:app.id,state:publicState()})}
    else if(p==='/api/application/edit'){const a=get(state.applications,b.id);if(a.submittedAt)throw fail('Submitted resumes cannot be changed');const content=structuredClone(a.resume.content);content.summary=clean(b.summary,5000);a.resume=snapshot(content);a.updatedAt=now()}
    else if(p==='/api/application/status'){const a=get(state.applications,b.id),status=clean(b.status);if(!['Ready','Applied','Interview','Assessment','Rejected','Offered','Withdrawn','Unverified'].includes(status))throw fail('Invalid status');if(status==='Ready'&&a.submittedAt)throw fail('Cannot reopen submitted application');if(status==='Applied'&&!a.submittedAt){if(!b.confirmed)throw fail('Confirm that you submitted the exact saved PDF');a.submittedAt=now();a.confirmation=clean(b.confirmation,1000)}if(!a.submittedAt&&!['Ready','Applied','Unverified'].includes(status))throw fail('Record application submission first');a.status=status;a.updatedAt=now();a.history.push({status,date:now()})}
    else if(p==='/api/settings'){const s=b;state.settings={autoPrepare:!!s.autoPrepare,intervalMinutes:limited(s.intervalMinutes,15,1440,60),dailyLimit:limited(s.dailyLimit,1,30,10),minScore:limited(s.minScore,0,100,15),targetRoles:clean(s.targetRoles,500),location:clean(s.location,200)}}
    else if(p==='/api/automation/run'){await autoPrepare()}
    else throw fail('Not found',404);
    await save();response(res,{state:publicState()})
  }catch(e){response(res,{error:e.status?e.message:'Request failed: '+e.message},e.status||500)}
});
const interval=setInterval(async()=>{try{if(state.settings.autoPrepare&&(!state.lastSync||Date.now()-Date.parse(state.lastSync)>=state.settings.intervalMinutes*60_000)){await sync();await autoPrepare()}}catch(e){log('Automation stopped: '+e.message);await save()}},60_000);interval.unref();
const port=Number(process.env.PORT)||3000;server.listen(port,'127.0.0.1',()=>console.log('JobPilot AI at http://localhost:'+port));
