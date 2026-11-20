import test from 'node:test';
import assert from 'node:assert/strict';
import {validateRun,actualMix,RUN_STATUS} from '../scripts/validate-run.mjs';
import {makeConfig,makeRun,readJSON} from './helpers.mjs';

const fails=(w,c,re,opts={final:true})=>{const e=validateRun(w,c,opts);assert.ok(e.some(x=>re.test(x)),'기대한 오류가 없음: '+re+'\n받은 오류: '+e.join(' | '))};

test('정상 완료 회차 기록은 통과하고 실제 피드:검색 비율을 계산한다',async()=>{
  for(const p of ['instagram','tiktok'])for(const dedicated of [true,false]){
    const c=await makeConfig(p,{dedicated});const w=makeRun(c);
    assert.deepEqual(validateRun(w,c,{final:true}),[],p+' dedicated='+dedicated);
    assert.deepEqual(actualMix(w),{feed:7,search:3,feedPercent:70,searchPercent:30});
  }
  assert.deepEqual(Object.values(RUN_STATUS),['진행 중','정상 완료','부분','차단']);
});
test('전용 계정이 아닌데 좋아요·끝까지 보기·관심 없음·보강을 했으면 실패',async()=>{
  const c=await makeConfig('tiktok',{dedicated:false});
  for(const k of ['like','watch-to-end','not-interested']){const w=makeRun(c);w.trainingActions[k]=1;fails(w,c,/탐색 전용 계정이 아니면/)}
  let w=makeRun(c);w.reinforcement.liked=1;fails(w,c,/탐색 전용 계정이 아니면/);
  w=makeRun(c);w.minutes.training=5;fails(w,c,/탐색 전용 계정이 아니면/);
});
test('금지된 동작(팔로우 등)이 기록에 있으면 실패',async()=>{
  const c=await makeConfig('tiktok',{dedicated:true});const w=makeRun(c);w.trainingActions.follow=1;
  fails(w,c,/길들이기 동작 기록은/);
});
test('로그인 계정이 다르면 아무것도 하지 않고 차단으로 보고해야 한다',async()=>{
  const c=await makeConfig('tiktok',{dedicated:true});
  let w=makeRun(c);w.accountCheck={expected:c.research.accountId,observed:'someone.else',ok:false};
  fails(w,c,/로그인 계정이 다르면 탐색·길들이기·등록을 하지 않고 멈춘다/);fails(w,c,/로그인 계정이 다르면 차단으로 보고/);
  w=makeRun(c,{feed:0,search:0,status:'blocked'});
  Object.assign(w,{accountCheck:{expected:c.research.accountId,observed:'someone.else',ok:false},minutes:{training:0,feed:0,search:0,other:1},trainingActions:{like:0,'watch-to-end':0,'not-interested':0},reinforcement:{watched:0,liked:0},feed:{seen:0,opened:0},search:{queriesRun:[],seen:0},funnel:{collected:0,firstCut:0,qcPass:0},paidCalls:0,failures:[{what:'다른 계정으로 로그인돼 있음',blocking:true}],nextActions:['탐색 계정으로 다시 로그인'],shortfallReason:'계정이 달라 시작하지 않음',lookFirst:''});
  assert.deepEqual(validateRun(w,c,{final:true}),[]);
  // 거짓으로 ok 를 적어도 걸린다
  w.accountCheck.ok=true;fails(w,c,/로그인 계정 확인 기록/);
});
test('시간 한도: 피드 최대, 전체 한도',async()=>{
  const c=await makeConfig('tiktok',{dedicated:true});
  let w=makeRun(c);w.minutes.feed=75;w.minutes.search=15;w.minutes.other=3;assert.deepEqual(validateRun(w,c,{final:true}),[]);
  w=makeRun(c);w.minutes.feed=80;fails(w,c,/피드 탐색 시간이 최대/);
  w=makeRun(c);w.minutes.search=60;fails(w,c,/회차 전체 시간이 한도/);
});
test('등록 수: 상한 15, 목표 미달이면 이유 필요',async()=>{
  const c=await makeConfig('tiktok',{dedicated:true});
  let w=makeRun(c,{feed:11,search:5});w.funnel.qcPass=16;fails(w,c,/등록 수가 회차 상한을 넘음/);
  w=makeRun(c,{feed:3,search:1});assert.deepEqual(validateRun(w,c,{final:true}),[]);
  w.shortfallReason='';fails(w,c,/목표\(10개\)에 못 미친 이유/);
});
test('정상 완료는 모든 등록이 분석·재조회 확인까지 끝나야 한다',async()=>{
  const c=await makeConfig('instagram');
  let w=makeRun(c);w.registered[2].verified=false;fails(w,c,/정상 완료는 등록한 모든 레퍼런스/);
  w.status='partial';w.nextActions=['R-003 재조회'];assert.deepEqual(validateRun(w,c,{final:true}),[]);
  w=makeRun(c);w.registered[0].analyzed=false;fails(w,c,/재조회 확인 완료는 분석 완료와 카드 번호/);
  w=makeRun(c);w.status='in-progress';fails(w,c,/정상 완료\/부분\/차단 중 하나/);
  assert.deepEqual(validateRun(w,c,{final:false}),[]);
});
test('같은 영상·같은 크리에이터 두 번 등록, 승인 밖 검색, 기준 미달 점수는 실패',async()=>{
  const c=await makeConfig('instagram');
  let w=makeRun(c);w.registered[1]={...w.registered[0]};fails(w,c,/주소\/영상 ID 오류 또는 중복/);
  w=makeRun(c);w.registered[1].account=w.registered[0].account;fails(w,c,/같은 크리에이터 두 번/);
  w=makeRun(c);w.search.queriesRun.push('Q9');fails(w,c,/승인 계획에 없는 검색/);
  w=makeRun(c);w.registered[0].score=6;fails(w,c,/점수 미달/);
  w=makeRun(c);w.registered[0].queryId='Q9';fails(w,c,/승인 계획 연결/);
});
test('피드 표본 비율(길들이기 전후)과 길들이기 여부가 있어야 한다',async()=>{
  let c=await makeConfig('tiktok',{dedicated:true});
  let w=makeRun(c);w.feedFit.after=null;fails(w,c,/길들이기 뒤 피드 표본 적합 비율/);
  w=makeRun(c);w.feedFit.before={sampled:0,fit:0};fails(w,c,/길들이기 전 피드 표본 적합 비율/);
  c=await makeConfig('tiktok',{dedicated:false});
  w=makeRun(c);w.feedFit.trainingSkippedReason='';fails(w,c,/길들이기를 하지 않은 이유/);
});
test('돈이 드는 호출 한도, 수집 순서',async()=>{
  const c=await makeConfig('tiktok');
  let w=makeRun(c);w.paidCalls=16;fails(w,c,/돈이 드는 호출 수가 한도/);
  w=makeRun(c);w.funnel.firstCut=100;fails(w,c,/수집 ≥ 1차 통과/);
});
test('차단 보고는 막힌 이유와 다음 행동이 있어야 한다',async()=>{
  const c=await makeConfig('tiktok');const w=makeRun(c,{feed:2,search:0,status:'blocked'});
  fails(w,c,/차단은 막힌 이유와 다음 행동/);
  w.failures=[{what:'대시보드 로그인 만료',blocking:true}];w.nextActions=['대시보드 재로그인'];
  assert.deepEqual(validateRun(w,c,{final:true}),[]);
});
test('회차 진행 파일 견본에 필요한 칸이 다 있다',async()=>{
  const t=await readJSON('templates/run-workspace.example.json');
  for(const k of ['runId','date','platform','status','startedAt','updatedAt','accountCheck','minutes','feedFit','trainingActions','feed','search','funnel','registered','reinforcement','paidCalls','held','planChangeProposals','failures','nextActions','shortfallReason','lookFirst'])assert.ok(k in t,k);
  assert.equal(t.status,'in-progress');
});
