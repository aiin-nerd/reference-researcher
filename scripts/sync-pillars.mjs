// 대시보드 설정 탭의 콘텐츠 기둥을 config/account.json 에 맞춘다. 사이트에는 아무것도 쓰지 않는다.
//   node scripts/sync-pillars.mjs --file <json> --check   달라진 것만 보여 줌
//   node scripts/sync-pillars.mjs --file <json>           설정에 반영하고 검색 계획을 다시 봉인
// <json> 모양: {"pillars":[{"name":"기둥","desc":"한 줄 설명"}],"newQueries":{"새 기둥":["짧은 검색어", …4개 이상]}}
// newQueries 에 이미 있는 기둥을 적으면 그 기둥에 검색어를 더한다. 설명(desc)이 바뀐 기둥은 검색 계획의 설명 칸이 모두 새 설명으로 바뀐다.
// pillars 는 대시보드 /api/state 의 config.accounts[0].pillars 를 그대로 넣는다.
// 콘텐츠 기둥을 꺼 둔 대시보드(설정의 dashboard.cardLabels 에 pillar 없음)는 맞추지 않는다. 설정 탭에 남은 이름이 견본일 수 있다.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {digest} from './validate-evidence.mjs';
import {validateConfig,cardLabels,guidesOf} from './validate-config.mjs';
import {isMain} from './platform.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const text=x=>typeof x==='string'&&x.trim().length>0;
export const MIN_QUERIES=4;
// 기둥의 이름과 한 줄 설명은 대시보드가 원본이다. 검색 계획의 설명 칸은 모두 그 설명을 그대로 쓴다. 예시로 읽은 기준은 discovery.pillarGuides 에 따로 있다.
const meaning=desc=>({topic:desc,audienceProblem:desc,direction:desc,positiveExample:desc,negativeExample:'이 설명에 맞지 않는 영상'});
// 나쁜 예시(negativeExample)는 사용자가 적은 것일 수 있어 견주지도 덮지도 않는다
const same=(p,desc)=>Object.entries(meaning(desc)).every(([k,v])=>k==='negativeExample'||p[k]===v);

const canSync=c=>{if(!cardLabels(c).includes('pillar'))throw Error('콘텐츠 기둥을 쓰지 않는 대시보드라 맞추지 않음 — 기둥을 켰으면 dashboard.cardLabels 에 pillar 를 먼저 적는다')};

export function syncPillars(config,input,{now=new Date().toISOString()}={}){
 const c=JSON.parse(JSON.stringify(config));
 canSync(c);
 const want=(Array.isArray(input?.pillars)?input.pillars:[]).map(p=>({name:String(p?.name??'').trim(),desc:String(p?.desc??'').trim()}));
 if(!want.length||want.some(p=>!p.name)||new Set(want.map(p=>p.name)).size!==want.length)throw Error('대시보드 기둥 목록이 비었거나 이름이 겹침');
 const names=want.map(p=>p.name), before=c.account.pillars.map(p=>p.name);
 const added=names.filter(n=>!before.includes(n)), removed=before.filter(n=>!names.includes(n));
 const d=c.discovery;
 const descOf=n=>want.find(p=>p.name===n).desc;
 const described=names.filter(n=>before.includes(n)&&text(descOf(n))&&d.searchPlan.some(p=>p.pillar===n&&!same(p,descOf(n))));
 const clean=n=>[...new Set((input.newQueries?.[n]??[]).map(q=>String(q).trim()).filter(Boolean))];
 const more=names.filter(n=>before.includes(n)&&clean(n).some(q=>!d.searchPlan.some(p=>p.query===q)));
 if(!added.length&&!removed.length&&!described.length&&!more.length)return {config:c,added,removed,described,changed:false};
 const kept=d.searchPlan.filter(p=>names.includes(p.pillar));
 // 지운 기둥의 검색 계획은 버리지 않고 옮겨 둔다. 같은 이름이 돌아오면 그대로 되살린다.
 const archive=[...(Array.isArray(d.archivedPlan)?d.archivedPlan:[]),...d.searchPlan.filter(p=>!names.includes(p.pillar))];
 const plans=[...kept];
 for(const n of added){
  const old=archive.filter(p=>p.pillar===n);
  if(old.length){plans.push(...old);continue}
  const desc=descOf(n);
  if(!text(desc))throw Error('새 기둥 "'+n+'"의 한 줄 설명이 없음 — 대시보드 설정 탭에서 적어야 함');
  const qs=clean(n);
  if(qs.length<MIN_QUERIES)throw Error('새 기둥 "'+n+'"의 검색어(newQueries)가 '+MIN_QUERIES+'개 이상 필요');
  const used=new Set([...plans,...archive].map(p=>p.id));let k=1;
  for(const q of qs){
   while(used.has('N'+k))k++;
   used.add('N'+k);
   plans.push({id:'N'+k,pillar:n,...meaning(desc),excludedTerms:[],query:q,anchorTerms:[q],basis:'confirmed-direction',evidenceRefs:[]});
  }
 }
 // 이미 있는 기둥에 검색어 더하기: 그 기둥 첫 줄의 설명 칸을 이어 쓴다
 for(const n of more){
  const base=plans.find(p=>p.pillar===n), head=String(base.id).replace(/\d+$/,'')||'N';
  const used=new Set([...plans,...archive].map(p=>p.id));let k=1;
  for(const q of clean(n)){
   if(plans.some(p=>p.query===q))continue;
   let id;do{id=head+String(k++).padStart(2,'0')}while(used.has(id));
   used.add(id);
   plans.push({...base,id,query:q,anchorTerms:[q],basis:'confirmed-direction',evidenceRefs:[]});
  }
 }
 // 설명이 바뀌면 그 기둥의 모든 줄이 함께 바뀐다
 plans.forEach((p,i)=>{const t=descOf(p.pillar);if(text(t)&&!same(p,t))plans[i]={...p,...meaning(t),...(text(p.negativeExample)?{negativeExample:p.negativeExample}:{})}});
 const each=Math.floor(100/names.length);
 c.account.pillars=names.map((n,i)=>({name:n,targetPercent:i===0?100-each*(names.length-1):each}));
 c.account.topics=[...new Set(plans.map(p=>p.topic))];
 d.searchPlan=plans;
 d.searchKeywords=plans.map(p=>p.query);
 d.archivedPlan=archive.filter(p=>!names.includes(p.pillar));
 d.planConfirmedAt=now;
 d.planSHA256=digest(plans);
 // 기둥별 예시: 지운 기둥 것은 옮겨 두었다가 돌아오면 되살리고, 새 기둥은 예시를 기다린다
 if(Array.isArray(d.pillarGuides)){
  const old=[...(Array.isArray(d.archivedGuides)?d.archivedGuides:[]),...d.pillarGuides.filter(g=>!names.includes(g.pillar))];
  d.pillarGuides=names.map(n=>d.pillarGuides.find(g=>g.pillar===n)??old.findLast(g=>g.pillar===n)??{pillar:n,status:'waiting',examples:[]});
  d.archivedGuides=old.filter(g=>!names.includes(g.pillar));
 }
 if(Number.isInteger(c.selection.perPillarMin))c.selection.goalMin=Math.min(c.selection.maxPerRun,c.selection.perPillarMin*names.length);
 const errors=validateConfig(c,{allowWaitingGuides:true});
 if(errors.length)throw Error(errors.join('\n'));
 return {config:c,added,removed,described,changed:true};
}

if(isMain(import.meta.url)){
 try{
  const i=process.argv.indexOf('--file');
  if(i<0||!process.argv[i+1]||process.argv[i+1].startsWith('--'))throw Error('--file 기둥 JSON 경로 필요');
  const input=JSON.parse((await fs.readFile(path.resolve(root,process.argv[i+1]),'utf8')).replace(/^\uFEFF/,''));
  const file=path.join(root,'config/account.json');
  const raw=await fs.readFile(file,'utf8');
  const c=JSON.parse(raw.replace(/^\uFEFF/,''));
  canSync(c);
  if(process.argv.includes('--check')){
   const names=(input.pillars??[]).map(p=>String(p.name).trim()), before=c.account.pillars.map(p=>p.name);
   const described=(input.pillars??[]).filter(p=>before.includes(String(p.name).trim())&&text(p.desc)&&c.discovery.searchPlan.some(x=>x.pillar===String(p.name).trim()&&!same(x,p.desc.trim()))).map(p=>p.name);
   console.log(JSON.stringify({added:names.filter(n=>!before.includes(n)),removed:before.filter(n=>!names.includes(n)),described}));
  }else{
   const r=syncPillars(c,input);
   if(r.changed){
    await fs.mkdir(path.join(root,'backups'),{recursive:true});
    await fs.writeFile(path.join(root,'backups',`account-before-pillars-${Date.now()}.json`),raw,{flag:'wx'});
    const temp=file+'.'+randomUUID()+'.tmp';
    try{await fs.writeFile(temp,JSON.stringify(r.config,null,2)+'\n',{flag:'wx'});await fs.rename(temp,file)}
    finally{await fs.unlink(temp).catch(e=>{if(e.code!=='ENOENT')throw e})}
   }
   console.log(JSON.stringify({changed:r.changed,added:r.added,removed:r.removed,described:r.described,queries:r.config.discovery.searchPlan.length,pillars:r.config.account.pillars.map(p=>p.name),goalMin:r.config.selection.goalMin,needExamples:guidesOf(r.config).filter(g=>g.status==='waiting').map(g=>g.pillar)}));
  }
 }catch(e){console.error(e.message);process.exitCode=1}
}
