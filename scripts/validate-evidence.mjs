// 검색 계획과 내 계정 분석 파일이 "확인받은 그대로"인지 본다. 사이트에는 아무것도 쓰지 않는다.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {PLATFORMS,SURFACES,isPlatformUrl,parsePostUrl} from './platform.mjs';

export const digest=x=>crypto.createHash('sha256').update(typeof x==='string'||Buffer.isBuffer(x)?x:JSON.stringify(x)).digest('hex');
export const text=x=>typeof x==='string'&&x.trim().length>0;
const list=x=>Array.isArray(x)&&x.every(text);
export const iso=x=>text(x)&&/T.*(?:Z|[+-]\d\d:\d\d)$/.test(x)&&Number.isFinite(Date.parse(x));
export const normalize=x=>String(x??'').normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim();
export const contains=(body,term)=>normalize(body).includes(normalize(term));
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);

export function validatePlan(c,{allowIncomplete=false}={}) {
 const e=[], need=(ok,msg)=>{if(!ok)e.push(msg)};
 const d=c.discovery??{}, s=c.account??{}, a=s.accountAnalysis??{};
 need(d.mode==='feed-then-approved-search','탐색 방식은 feed-then-approved-search (추천 피드 먼저, 부족분은 승인된 검색)');
 need(Array.isArray(d.searchPlan),'searchPlan 배열 필요');
 const plans=Array.isArray(d.searchPlan)?d.searchPlan:[];
 if(!allowIncomplete) {
  need(plans.length>0&&iso(d.planConfirmedAt),'사용자가 확인한 검색 계획 필요');
  need(hex(d.planSHA256)&&d.planSHA256===digest(plans),'검색 계획이 확인 뒤 바뀌었거나 확인 해시가 없음');
  need(a.observationsPath==='analysis/account-observations.json'&&hex(a.observationsSHA256)&&hex(a.reportSHA256),'분석 파일/관찰 파일 확인 해시 필요');
  if(a.status==='limited')need(iso(a.limitedConfirmedAt),'제한 분석에 대한 사용자 확인 시각 필요');
 }
 const ids=new Set();
 for(const p of plans){
  if(!p||typeof p!=='object'){e.push('검색 계획 객체 필요');continue}
  need(text(p.id)&&!ids.has(p.id),'검색 계획 고유 ID 필요');ids.add(p.id);
  need(s.pillars?.some(x=>x?.name===p.pillar)&&s.topics?.includes(p.topic),'계획이 확정 기둥/주제와 불일치');
  for(const k of ['audienceProblem','direction','query','positiveExample','negativeExample'])need(text(p[k]),'계획 '+k+' 필요');
  need(list(p.anchorTerms)&&p.anchorTerms.length>0,'주제별 검색 앵커 필요');
  need(list(p.excludedTerms),'검색 제외 단어 배열 필요');
  need(Array.isArray(p.anchorTerms)&&p.anchorTerms.some(t=>text(t)&&contains(p.query,t)),'검색어에 승인 주제 앵커 없음');
  need(Array.isArray(p.excludedTerms)&&!p.excludedTerms.some(t=>text(t)&&contains(p.query,t)),'검색어가 제외 단어 포함');
  need(['observed','confirmed-direction'].includes(p.basis)&&list(p.evidenceRefs),'계획 근거 유형/게시물 ID 필요');
  if(p.basis==='observed')need(p.evidenceRefs?.length>0,'관찰 기반 계획은 게시물 근거 필요');
 }
 if(!allowIncomplete){
  need(list(d.searchKeywords)&&JSON.stringify(d.searchKeywords)===JSON.stringify(plans.map(p=>p?.query)),'검색어는 승인 계획 query 목록과 일치해야 함');
  need(s.pillars?.every(p=>plans.some(x=>x?.pillar===p?.name))&&s.topics?.every(t=>plans.some(x=>x?.topic===t)),'모든 기둥/주제에 검색 계획 필요');
 }
 for(const name of ['supabase','vercel']){
  const v=c.integrations?.[name];
  need(v&&['unchecked','connected','needs-auth','not-required','blocked'].includes(v.status)&&typeof v.requiredForWorkflow==='boolean','연동 상태 형식 필요: '+name);
  if(!allowIncomplete){
   need(v&&v.status!=='unchecked'&&iso(v.checkedAt)&&text(v.evidence),'실제 연동 점검 증거 필요: '+name);
   if(v?.requiredForWorkflow)need(v.status==='connected','필수 연동 미완료: '+name);
   if(v?.status==='connected')need(text(v.projectRef)&&text(v.scope),'연동 대상 프로젝트/범위 필요: '+name);
   if(['needs-auth','blocked'].includes(v?.status))need(text(v.nextAction),'미연결 다음 조치 필요: '+name);
  }
 }
 return e;
}

export async function validateEvidence(c,root){
 const errors=[], need=(ok,msg)=>{if(!ok)errors.push(msg)};
 try{
  const platform=c.platform;
  if(!PLATFORMS.includes(platform))return ['platform 은 instagram 또는 tiktok'];
  const a=c.account.accountAnalysis;
  need(['complete','limited'].includes(a.status),'계정 분석 미완료');
  if(a.status==='complete')need(a.sampleSize===30,'완료 분석은 최근 게시물 30개 필요');
  if(a.status==='limited')need(a.limitations?.length>0&&iso(a.limitedConfirmedAt),'제한 분석 한계와 사용자 확인 필요');
  const report=await fs.readFile(path.join(root,'analysis/account-profile.md'));
  const raw=await fs.readFile(path.join(root,'analysis/account-observations.json'));
  need(digest(report)===a.reportSHA256&&digest(raw)===a.observationsSHA256,'분석/관찰 파일이 확정 후 변경됨');
  const r=report.toString('utf8');
  need(r.includes(c.account.targetHandle)&&r.includes(c.account.strategy.revision),'분석 보고서에 대상 계정/전략 버전 없음');
  const o=JSON.parse(raw.toString('utf8').replace(/^\uFEFF/,''));
  need(o.platform===platform&&o.accountHandle===c.account.targetHandle&&o.dashboardUrl===c.dashboard.url&&o.strategyRevision===c.account.strategy.revision,'관찰 대상 플랫폼/계정/대시보드/전략 불일치');
  need(iso(o.checkedAt),'관찰 확인 시각 필요');
  const posts=Array.isArray(o.posts)?o.posts:[];
  need(Array.isArray(o.posts)&&posts.length===a.sampleSize&&posts.length<=30,'실제 표본 수 불일치/30개 초과');
  const ids=new Set(),keys=new Set();let previous=Infinity;
  for(const p of posts){
   if(!p||typeof p!=='object'){errors.push('관찰 게시물 객체 필요');continue}
   need(text(p.id)&&!ids.has(p.id),'관찰 게시물 ID 중복/누락');ids.add(p.id);
   const key=parsePostUrl(platform,p.sourceUrl)?.id??'';
   need(text(key)&&!keys.has(key)&&a.observedPostUrls?.includes(p.sourceUrl),'게시물 주소 형식 오류/중복/설정 원본 목록 불일치');keys.add(key);
   need(p.status==='published'&&iso(p.publishedAt)&&iso(p.observedAt)&&Date.parse(p.publishedAt)<=Date.parse(p.observedAt),'발행 상태/게시일/관찰일 필요');
   need(Date.parse(p.publishedAt)<=previous,'게시일 최신순 필요');previous=Date.parse(p.publishedAt);
   need(text(p.topic)&&text(p.script)&&['dashboard-script','direct-observation'].includes(p.contentSource),'실제 주제/대본 또는 원본 관찰 필요');
   if(p.contentSource==='dashboard-script')need(text(p.dashboardCardId),'대시보드 대본의 카드 ID 필요');
  }
  for(const k of SURFACES[platform]){
   const x=o.surfaces?.[k];
   need(x&&['observed','absent','inaccessible'].includes(x.status)&&text(x.notes)&&iso(x.checkedAt),'계정 화면 관찰 누락: '+k);
   need(isPlatformUrl(platform,x?.url),'계정 화면 원본 주소 필요: '+k);
   if(k==='profile')need(x?.status==='observed'&&x?.url===a.profileUrl,'프로필 직접 확인 필수');
   if(x?.status==='inaccessible')need(a.status==='limited'&&a.limitations?.length>0,'접근 제한은 한계 확인 필요');
  }
  for(const p of c.discovery.searchPlan??[]){
   need(p.evidenceRefs?.every(id=>ids.has(id)),'검색 계획에 없는 관찰 게시물 ID');
  }
 }catch(e){errors.push('실제 분석/관찰 파일 읽기 실패: '+e.message)}
 return errors;
}
