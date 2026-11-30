import { execFileSync, spawnSync, spawn } from 'node:child_process';
import { chromium } from 'playwright';
import { mkdtempSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
const temp=mkdtempSync(join(tmpdir(),'zentro-courier-benchmark-'));
const root=join(temp,'frontend','zentro-web');
const zip=join(temp,'baseline.zip');
const api='http://127.0.0.1:28176';
const environment={...process.env,VITE_API_BASE_URL:api,VITE_KEYCLOAK_URL:api,VITE_KEYCLOAK_REALM:'perf-fixture',VITE_KEYCLOAK_CLIENT_ID:'fixture'};
const parcel='11111111-1111-4111-8111-111111111111';
const courier='22222222-2222-4222-8222-222222222222';
const delivery='/courier/deliveries/'+parcel;
const assignedAt='2026-11-30T08:00:00Z';
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const dashboard={data:{courierTodayDashboard:{businessDate:'2026-11-30',timeZone:'Asia/Colombo',
 counts:{assigned:1,delivered:0,failed:0,remaining:1},currentDelivery:null,
 deliveries:[{parcelId:parcel,assignedAt,assignmentState:'ACCEPTED',projectionAvailable:true,trackingRef:'ZT-FIXTURE',status:'OUT_FOR_DELIVERY',recipient:null,weightKg:null,size:null,failureReason:null,proofId:null,completionState:null}],
 pageInfo:{page:1,size:50,totalElements:1,totalPages:1,hasNext:false,hasPrevious:false}}}};
const baseline=process.argv[2] ?? '8b58085426ed8195c9545c42bb2771bd94a387bd';
if (!/^[a-f0-9]{7,40}$/i.test(baseline)) throw Error('Pass a local baseline commit SHA');
function run(cmd,args,opts){
 const answer=spawnSync(cmd,args,{encoding:'utf8',windowsHide:true,...opts});
 if(answer.status!==0) throw Error(cmd+' failed for isolated benchmark');
}
async function ready(app) {
 for(let tries=0;tries<100;tries++){
  if(await fetch(app+'/login').then(r=>r.ok).catch(()=>false)) return;
  await delay(350);
 }
 throw Error('Benchmark server did not become ready');
}
async function measure(browser,app) {
 const sample=[];
  const c=await browser.newContext();
  let graphql=0;
  try{
   await c.addInitScript(({courier})=>{
    window.__E2E__=true;
    sessionStorage.setItem('zentro.e2e-user',JSON.stringify({expired:false,access_token:'synthetic',profile:{sub:courier,name:'Benchmark Fixture',realm_access:{roles:['COURIER']}}}));
   },{courier});
   await c.route('**/*',async route=>{
    const u=new URL(route.request().url());
    if(u.origin===app)return route.continue();
    if(u.origin!==api)return route.abort();
    const headers={'access-control-allow-origin':app,'access-control-allow-credentials':'true',
      'access-control-allow-headers':'authorization,content-type'};
    const fulfill = options => route.fulfill({...options,headers});
    if(route.request().method()==='OPTIONS')return fulfill({status:204});
    if(u.pathname==='/api/v1/users/me')return fulfill({json:{id:courier,name:'Benchmark Fixture',roles:['COURIER'],accountStatus:'ACTIVE'}});
    if(u.pathname==='/graphql'){graphql++; await delay(100); return fulfill({json:dashboard});}
    if(u.pathname.endsWith('/proof')){await delay(60);return fulfill({status:404,json:{code:'PROOF_NOT_FOUND'}});}
    if(u.pathname.endsWith('/'+parcel)){
     await delay(60);
     return fulfill({json:{parcelId:parcel,courierId:courier,assignedAt,assignmentStatus:'ACCEPTED',
      parcelStatus:'OUT_FOR_DELIVERY',trackingRef:'ZT-FIXTURE',proofId:null,completionState:null}});
    }
    return fulfill({status:404,json:{code:'FIXTURE'}});
   });
   const p=await c.newPage();
   for(const kind of ['cold','warm']){
    const before=graphql,t=performance.now();
    await p.goto(app+delivery,{waitUntil:'commit'});
    await p.locator('.courier-detail-summary').first().waitFor({timeout:40000});
    const milliseconds=Math.round(performance.now()-t);
    const scriptBytes=await p.evaluate(()=>performance.getEntriesByType('resource')
      .filter(item=>new URL(item.name).pathname.endsWith('.js'))
      .reduce((size,item)=>size+item.encodedBodySize,0));
    sample.push({kind,ms:milliseconds,dashboardCalls:graphql-before,scriptBytes});
   }
  }finally{await c.close();}
 return sample;
}
async function main(){
 execFileSync('git',['archive','--format=zip','--output='+zip,baseline,'frontend/zentro-web'],{cwd:join(process.cwd(),'..','..'),stdio:'ignore'});
 run('python',['-m','zipfile','-e',zip,temp]);
 symlinkSync(join(process.cwd(),'node_modules'),join(root,'node_modules'),'junction');
 const vite='node_modules/vite/bin/vite.js';
 const beforeDist=join(temp,'before-dist'), afterDist=join(temp,'after-dist');
 run(process.execPath,[vite,'build','--outDir',beforeDist],{cwd:root,env:environment});
 run(process.execPath,[vite,'build','--outDir',afterDist],{env:environment});
 const args=[vite,'preview','--host','127.0.0.1','--strictPort'];
 const before=spawn(process.execPath,[...args,'--port','28177','--outDir',beforeDist],{cwd:root,env:environment,stdio:'ignore',windowsHide:true});
 const after=spawn(process.execPath,[...args,'--port','28178','--outDir',afterDist],{env:environment,stdio:'ignore',windowsHide:true});
 let browser;
 try{
  await Promise.all([ready('http://127.0.0.1:28177'),ready('http://127.0.0.1:28178')]);
  browser=await chromium.launch({channel:'chrome'});
  const samples={baseline:[],current:[]};
  for(let run=0;run<7;run++){
   const entries=[['baseline','http://127.0.0.1:28177'],['current','http://127.0.0.1:28178']];
   if(run%2)entries.reverse();
   for(const [version,app] of entries)samples[version].push(...await measure(browser,app));
  }
  console.log(JSON.stringify(samples));
 }finally{if(browser)await browser.close();before.kill();after.kill();}
}
main().catch(e=>{ console.log(e.message.split('\n')[0]);process.exitCode=1; });
