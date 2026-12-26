import {createHash} from 'node:crypto';
const boards = /^[a-zA-Z0-9_-]{1,80}$/;
const ghId = /^\d{1,30}$/;
const leverId = /^[a-zA-Z0-9_-]{1,100}$/;
const safeMessage = 'Provider response could not be verified. Check the employer’s confirmation before applying again.';
export class SubmissionBlocked extends Error {}
export function readAuthorizedBoards(raw=process.env.JOBPILOT_AUTHORIZED_BOARDS||'[]'){
  let value;try{value=JSON.parse(raw)}catch{throw Error('Invalid JOBPILOT_AUTHORIZED_BOARDS JSON')}
  if(!Array.isArray(value))throw Error('JOBPILOT_AUTHORIZED_BOARDS must be a JSON array');
  const configs=new Map();
  for(const item of value){
    if(!item||!['Greenhouse','Lever'].includes(item.platform)||typeof item.board!=='string'||!boards.test(item.board)||typeof item.key!=='string'||!item.key.trim()||item.authorized!==true)throw Error('Invalid authorized board configuration');
    const ids=item.approvedPostings??[];
    if(!Array.isArray(ids)||ids.some(v=>typeof v!=='string'||!(item.platform==='Greenhouse'?ghId:leverId).test(v)))throw Error('Invalid approved posting IDs');
    const config={platform:item.platform,board:item.board,key:item.key,approvedPostings:new Set(ids),scheduled:item.scheduled===true};
    const key=config.platform+':'+config.board;
    if(configs.has(key))throw Error('Duplicate authorized board configuration');
    configs.set(key,config);
  }
  return configs;
}
export function jobTarget(job){
  // Only collector-sourced records carry these provider coordinates.
  const {platform,board,postingId}=job;
  if(typeof board!=='string'||typeof postingId!=='string'||!boards.test(board)||!['Greenhouse','Lever'].includes(platform)||!(platform==='Greenhouse'?ghId:leverId).test(postingId??''))return null;
  return {platform,board,postingId};
}
export function authorization(job,configs,{scheduled=false}={}){
  const target=jobTarget(job);
  if(!target)return null;
  const config=configs.get(target.platform+':'+target.board);
  if(!config)return null;
  // Lever doesn't expose a complete form schema in the public posting API.
  // Only accept specific postings whose required form fields the administrator verified.
  if(config.platform==='Lever'&&!config.approvedPostings.has(target.postingId))return null;
  if(config.approvedPostings.size&&!config.approvedPostings.has(target.postingId))return null;
  // Scheduled submission is explicitly allowed for reviewed, specific posting IDs.
  if(scheduled&&(!config.scheduled||!config.approvedPostings.has(target.postingId)))return null;
  return {target,config};
}
const block=msg=>{throw new SubmissionBlocked(msg)};
function verifySnapshot(app){
  const contact=app.resume?.content?.contact||{};
  const name=String(contact.name||'').trim(), email=String(contact.email||'').trim(), phone=String(contact.phone||'').trim();
  if(!name||name.length>255||!/^\S+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>255)block('The saved PDF needs a valid full name and email.');
  if(/https?:\/\//i.test(name+' '+phone))block('Check the applicant name and phone.');
  const bytes=Buffer.from(app.resume.pdf||'','base64');
  if(bytes.subarray(0,5).toString()!=='%PDF-'||createHash('sha256').update(bytes).digest('hex')!==app.resume.hash)block('Saved resume PDF integrity could not be verified.');
  return {name,email,phone,bytes};
}
function nonempty(value){return Array.isArray(value)?value.length>0:!!value&&typeof value==='object'&&Object.keys(value).length>0}
export async function buildSubmission(app,configs,{scheduled=false,fetcher=fetch}={}){
  const allowed=authorization(app.job,configs,{scheduled});
  if(!allowed)block('This posting has no authorized automatic submission integration. Apply on the employer website.');
  const {target,config}=allowed;
  const {name,email,phone,bytes}=verifySnapshot(app);
  const form=new FormData();
  const nameParts=name.split(/\s+/);
  if(target.platform==='Greenhouse'){
    if(nameParts.length<2)block('Greenhouse requires both first and last name. Update your profile and prepare again.');
    const url='https://boards-api.greenhouse.io/v1/boards/'+target.board+'/jobs/'+target.postingId;
    let job;
    try{
      const response=await fetcher(url+'?questions=true',{signal:AbortSignal.timeout(20000),redirect:'error'});
      if(!response.ok)block('Greenhouse could not verify the live application form.');
      job=await response.json();
    }catch(e){if(e instanceof SubmissionBlocked)throw e;block('Greenhouse form could not be checked. Use manual application.')}
    if(!job||String(job.id)!==target.postingId||!Array.isArray(job.questions))block('Live form schema was not confirmed.');
    if(job.application_deadline&&Date.parse(job.application_deadline)<Date.now())block('The job application deadline has passed.');
    if(String(job.title||'').trim()!==app.job.title.trim())block('The live job title changed. Review the posting before applying.');
    if(nonempty(job.location_questions)||nonempty(job.compliance)||nonempty(job.demographic_questions)||nonempty(job.data_compliance)||job.include_ai_disclaimer)block('The employer has location, compliance, demographic, consent or AI disclosure fields. Review and apply manually.');
    const fields={first_name:nameParts[0],last_name:nameParts.slice(1).join(' '),email,phone};
    let acceptsResume=false;
    for(const q of job.questions){
      if(!Array.isArray(q.fields)||!q.fields.length||typeof q.required!=='boolean')block('The employer form includes an unrecognized field.');
      const usable=q.fields.some(f=>{
        if(f.name==='resume'&&f.type==='input_file'){acceptsResume=true;return true}
        return Object.hasOwn(fields,f.name)&&f.type==='input_text'&&!!fields[f.name];
      });
      // Do not guess answers to custom required questions or silently accept unknown types.
      if(q.required&&!usable)block('Required employer question needs manual input: '+String(q.label||'Unknown').slice(0,150));
      if(q.fields.some(f=>!['first_name','last_name','email','phone','resume','resume_text'].includes(f.name)))block('The form has additional questions. Review and apply manually.');
    }
    if(!acceptsResume)block('The form does not confirm acceptance of a PDF resume.');
    for(const [key,value] of Object.entries(fields))if(value)form.set(key,value);
    form.set('resume',new Blob([bytes],{type:'application/pdf'}),app.resume.filename);
    return {url,headers:{Authorization:'Basic '+Buffer.from(config.key+':').toString('base64')},form,platform:target.platform};
  }
  const url='https://api.lever.co/v0/postings/'+target.board+'/'+target.postingId;
  let job;
  try {
    const response=await fetcher(url+'?mode=json',{signal:AbortSignal.timeout(20000),redirect:'error'});
    if(!response.ok)block('Lever could not verify the live job posting.');
    job=await response.json();
  }catch(e){if(e instanceof SubmissionBlocked)throw e;block('Lever posting could not be checked. Use manual application.')}
  if(!job||String(job.id)!==target.postingId||String(job.text||'').trim()!==app.job.title.trim())block('The live Lever posting changed. Review it before applying.');
  if(nonempty(job.compliance)||nonempty(job.compliancePolicy)||nonempty(job.consent)||nonempty(job.dataCompliance)||Array.isArray(job.categories?.allLocations)&&job.categories.allLocations.length>1)block('The Lever posting has consent or multi-location requirements. Apply manually.');
  form.set('name',name);form.set('email',email);if(phone)form.set('phone',phone);
  form.set('resume',new Blob([bytes],{type:'application/pdf'}),app.resume.filename);
  return {url:url+'?key='+encodeURIComponent(config.key),headers:{},form,platform:target.platform};
}
export async function sendSubmission(request,fetcher=fetch){
  // Never retry automatically, especially after a network error or an HTTP 5xx.
  let response;
  try{response=await fetcher(request.url,{method:'POST',headers:request.headers,body:request.form,signal:AbortSignal.timeout(30000),redirect:'error'})}
  catch{return {status:'Unverified',message:safeMessage}}
  if(!response.ok){
    if(response.status===429)return {status:'Submission failed',message:'Provider rate limit (429). No automatic retry. Review the employer portal.'};
    if(response.status>=400&&response.status<500)return {status:'Submission failed',message:'Provider rejected the request (HTTP '+response.status+'). Review before applying manually.'};
    return {status:'Unverified',message:safeMessage};
  }
  let body;
  try{body=await response.json()}catch{return {status:'Unverified',message:safeMessage}}
  if(!body||typeof body!=='object'||body.error||body.errors?.length||body.ok===false||body.success===false)return {status:'Unverified',message:safeMessage};
  // Lever documents an explicit {ok: true}; require it, not just HTTP success.
  if(request.platform==='Lever'&&(body.ok!==true||!body.applicationId))return {status:'Unverified',message:safeMessage};
  if(request.platform==='Greenhouse'&&!body.id&&!body.application_id&&!body.application?.id&&body.success!==true&&body.ok!==true&&!/^(true|success|application (submitted|received)( successfully)?[.!]?)$/i.test(String(body.success??body.status??'')))return {status:'Unverified',message:safeMessage};
  const receipt=body.application_id??body.application?.id??body.applicationId??body.id??body.candidateId;
  const ref=['string','number'].includes(typeof receipt)?String(receipt).slice(0,150):'';
  return {status:'Applied',message:request.platform+' accepted the application',receipt:ref};
}
