// 회차 진행 파일(logs/run-<날짜>-workspace.json)을 본다. 최종 보고 전에 실행한다. 사이트에는 아무것도 쓰지 않는다.
//   node scripts/validate-run.mjs --file logs/run-<날짜>-workspace.json           진행 중 점검
//   node scripts/validate-run.mjs --file logs/run-<날짜>-workspace.json --final   최종 보고 전 점검
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {validateConfig,TRAINING_ACTIONS} from './validate-config.mjs';
import {text,iso} from './validate-evidence.mjs';
import {parsePostUrl,isMain} from './platform.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
export const RUN_STATUS={'in-progress':'진행 중',complete:'정상 완료',partial:'부분',blocked:'차단'};
const count=x=>Number.isInteger(x)&&x>=0;
const lower=x=>String(x??'').replace(/^@/,'').toLowerCase();

// 등록된 것 중 피드:검색 실제 비율(%)
export function actualMix(w){
 const reg=Array.isArray(w?.registered)?w.registered:[];
 const feed=reg.filter(x=>x?.source==='feed').length, search=reg.filter(x=>x?.source==='search').length, total=feed+search;
 return {feed,search,feedPercent:total?Math.round(feed/total*100):0,searchPercent:total?Math.round(search/total*100):0};
}

export function validateRun(w,config,{final=false}={}){
 const errors=validateConfig(config);
 if(errors.length)return errors;
 const need=(ok,msg)=>{if(!ok)errors.push(msg)};
 if(!w||typeof w!=='object')return ['회차 진행 파일은 JSON 객체여야 합니다'];
 const r=config.research, f=config.discovery.feedPolicy, q=config.selection, l=config.limits;
 need(text(w.runId)&&/^\d{4}-\d{2}-\d{2}$/.test(w.date??'')&&iso(w.startedAt)&&iso(w.updatedAt),'runId/날짜/시작·갱신 시각 필요');
 need(w.platform===config.platform,'회차의 플랫폼이 설정과 다름');
 need(Object.keys(RUN_STATUS).includes(w.status),'status 는 in-progress|complete|partial|blocked');

 // 계정 확인 — 다른 계정이면 탐색·길들이기·등록 모두 없어야 한다
 const ac=w.accountCheck??{};
 need(text(ac.observed)&&lower(ac.expected)===lower(r.accountId)&&typeof ac.ok==='boolean'&&ac.ok===(lower(ac.observed)===lower(r.accountId)),'로그인 계정 확인 기록(accountCheck) 필요; 설정의 탐색 계정과 대조');
 const t=w.trainingActions??{}, used=TRAINING_ACTIONS.filter(k=>(t[k]??0)>0);
 need(TRAINING_ACTIONS.every(k=>count(t[k]??0))&&Object.keys(t).every(k=>TRAINING_ACTIONS.includes(k)),'길들이기 동작 기록은 like·watch-to-end·not-interested 횟수만');
 const re=w.reinforcement??{};
 need(count(re.watched??0)&&count(re.liked??0),'등록 뒤 보강 횟수 형식');
 const m=w.minutes??{};
 need(['training','feed','search'].every(k=>Number.isFinite(m[k])&&m[k]>=0),'분 기록(training/feed/search) 필요');
 const reg=Array.isArray(w.registered)?w.registered:[];
 need(Array.isArray(w.registered),'registered 배열 필요');
 if(ac.ok!==true){
  need(used.length===0&&(re.watched??0)===0&&(re.liked??0)===0&&reg.length===0&&(w.feed?.seen??0)===0,'로그인 계정이 다르면 탐색·길들이기·등록을 하지 않고 멈춘다');
  if(final)need(w.status==='blocked','로그인 계정이 다르면 차단으로 보고');
 }
 // 전용 계정 규칙
 if(r.dedicatedAccount!==true)need(used.length===0&&(re.watched??0)===0&&(re.liked??0)===0&&m.training===0,'탐색 전용 계정이 아니면 좋아요·끝까지 보기·관심 없음·등록 뒤 보강을 할 수 없음');
 else{
  need(used.every(k=>r.trainingActions.includes(k)),'설정에서 허용하지 않은 길들이기 동작');
  if(!r.reinforceAfterRegistration)need((re.watched??0)===0&&(re.liked??0)===0,'설정에서 등록 뒤 보강을 켜지 않았음');
  need((re.watched??0)<=reg.length&&(re.liked??0)<=reg.length,'등록 뒤 보강은 등록한 레퍼런스에만');
 }
 // 시간
 need(m.training<=f.trainingMinutes+1,'길들이기 시간이 설정을 넘음');
 need(m.feed<=f.feedMinutesMax+1,'피드 탐색 시간이 최대(feedMinutesMax)를 넘음');
 need(m.training+m.feed+m.search+(Number.isFinite(m.other)?m.other:0)<=l.maxMinutes+2,'회차 전체 시간이 한도(maxMinutes)를 넘음');
 // 피드 표본
 const ff=w.feedFit??{}, share=x=>x&&count(x.sampled)&&count(x.fit)&&x.fit<=x.sampled;
 if(config.discovery.feedEnabled&&ac.ok===true&&((w.feed?.seen??0)>0||final&&w.status==='complete')){
  need(share(ff.before)&&ff.before.sampled>0,'길들이기 전 피드 표본 적합 비율 필요');
  need(typeof ff.trainingDone==='boolean','길들이기 실행 여부 필요');
  if(ff.trainingDone){need(r.dedicatedAccount===true&&share(ff.after)&&ff.after.sampled>0,'길들이기 뒤 피드 표본 적합 비율 필요');}
  else need(text(ff.trainingSkippedReason),'길들이기를 하지 않은 이유 필요');
 }
 need(count(w.feed?.seen??0)&&count(w.feed?.opened??0)&&count(w.search?.seen??0)&&Array.isArray(w.search?.queriesRun??[]),'피드/검색 본 수 형식');
 const planQueries=config.discovery.searchPlan.map(p=>p.id);
 need((w.search?.queriesRun??[]).every(id=>planQueries.includes(id)),'승인 계획에 없는 검색을 실행함');
 const fn=w.funnel??{};
 need(count(fn.collected)&&count(fn.firstCut)&&count(fn.qcPass)&&fn.firstCut<=fn.collected&&fn.qcPass<=fn.firstCut&&reg.length<=fn.qcPass,'수집 ≥ 1차 통과 ≥ 확인 통과 ≥ 등록 순서가 맞아야 함');
 need(fn.collected<=l.maxUniqueVideos,'수집 수가 한도를 넘음');
 // 등록 목록
 need(reg.length<=q.maxPerRun,'등록 수가 회차 상한을 넘음');
 need(reg.filter(x=>x?.source==='search').length<=q.searchRegistrationMax,'검색 경로 등록이 상한을 넘음');
 const ids=new Set(), creators=new Set();
 for(const x of reg){
  if(!x||typeof x!=='object'){errors.push('등록 항목 객체 필요');continue}
  const p=parsePostUrl(config.platform,x.url||'');
  need(text(x.videoId)&&p&&p.id===x.videoId&&!ids.has(x.videoId),'등록 항목의 원본 주소/영상 ID 오류 또는 중복');ids.add(x.videoId);
  need(text(x.account)&&!creators.has(lower(x.account)),'같은 회차에 같은 크리에이터 두 번 등록 금지');creators.add(lower(x.account));
  need(['feed','search'].includes(x.source)&&planQueries.includes(x.queryId),'등록 항목의 발견 경로/승인 계획 연결 필요');
  need(config.account.pillars.some(pl=>pl.name===x.pillar),'등록 항목의 기둥이 확정 기둥이 아님');
  need(Number.isFinite(x.score)&&x.score>=q.minScore&&x.score<=10,'등록 항목 점수 미달/형식 오류');
  need(x.ratio===null||Number.isFinite(x.ratio)&&x.ratio>=0,'등록 항목 배율(조회수÷중앙값, 못 쟀으면 null)');
  need(text(x.reason),'등록 항목 한 줄 이유 필요');
  need(typeof x.analyzed==='boolean'&&typeof x.verified==='boolean','등록 항목의 분석/재조회 확인 여부 필요');
  if(x.verified)need(x.analyzed===true&&text(x.cardNo),'재조회 확인 완료는 분석 완료와 카드 번호가 있어야 함');
 }
 need(count(w.paidCalls??0)&&(w.paidCalls??0)<=l.maxPaidAnalyses,'돈이 드는 호출 수가 한도를 넘음');
 for(const k of ['held','planChangeProposals','failures','nextActions'])need(Array.isArray(w[k]),k+' 배열 필요');
 if(final){
  need(w.status!=='in-progress','최종 보고에는 정상 완료/부분/차단 중 하나');
  if(reg.length<q.goalMin)need(text(w.shortfallReason),'목표('+q.goalMin+'개)에 못 미친 이유 필요 — 기준을 낮춰 채우지 않는다');
  if(reg.length>0)need(text(w.lookFirst)&&reg.some(x=>x.cardNo===w.lookFirst||x.videoId===w.lookFirst),'먼저 볼 1개(등록 목록의 카드 번호 또는 영상 ID) 필요');
  if(w.status==='complete'){
   need(ac.ok===true&&reg.length>0&&reg.every(x=>x.analyzed&&x.verified),'정상 완료는 등록한 모든 레퍼런스가 분석·재조회 확인까지 끝나야 함');
   need(w.failures.length===0||w.failures.every(x=>x&&x.blocking!==true),'회차를 멈춘 실패가 있으면 정상 완료가 아님');
  }
  if(w.status==='blocked')need(w.failures.length>0&&w.nextActions.length>0,'차단은 막힌 이유와 다음 행동 필요');
  if(w.status==='partial')need(w.nextActions.length>0,'부분 완료는 남은 일 필요');
 }
 return errors;
}

if(isMain(import.meta.url)){
 try{
  const i=process.argv.indexOf('--file');
  if(i<0||!process.argv[i+1]||process.argv[i+1].startsWith('--'))throw Error('--file 회차 진행 파일 경로 필요');
  const read=async p=>JSON.parse((await fs.readFile(p,'utf8')).replace(/^﻿/,''));
  const w=await read(path.resolve(root,process.argv[i+1]));
  const config=await read(path.join(root,'config/account.json'));
  const final=process.argv.includes('--final');
  const errors=validateRun(w,config,{final});
  if(errors.length){console.error(errors.join('\n'));process.exitCode=1}
  else console.log(JSON.stringify({valid:true,final,status:RUN_STATUS[w.status],mix:actualMix(w),note:'기록의 앞뒤가 맞는지만 봄. 기록이 사실인지는 직접 확인해야 함'},null,2));
 }catch(e){console.error(e.message);process.exitCode=1}
}
