import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {digest} from '../scripts/validate-evidence.mjs';
import {validateRun,actualMix,plainCause,reportHead,summaryLine,RUN_STATUS,FEED_STOP} from '../scripts/validate-run.mjs';
import {feedQuota,searchAllowance} from '../scripts/validate-config.mjs';
import {KIT,makeConfig,makeRun,makeCycle,readJSON} from './helpers.mjs';

const fails=(w,c,re,opts={final:true})=>{const e=validateRun(w,c,opts);assert.ok(e.some(x=>re.test(x)),'기대한 오류가 없음: '+re+'\n받은 오류: '+e.join(' | '))};
const ok=(w,c,opts={final:true})=>assert.deepEqual(validateRun(w,c,opts),[]);

test('정상 완료 회차 기록은 통과하고 실제 피드:검색 비율을 계산한다',async()=>{
  for(const p of ['instagram','tiktok'])for(const dedicated of [true,false]){
    const c=await makeConfig(p,{dedicated});const w=makeRun(c);
    assert.deepEqual(validateRun(w,c,{final:true}),[],p+' dedicated='+dedicated);
    assert.deepEqual(actualMix(w),{feed:7,search:3,feedPercent:70,searchPercent:30});
  }
  assert.deepEqual(Object.values(RUN_STATUS),['진행 중','정상 완료','부분','차단']);
  assert.deepEqual(FEED_STOP,['feed-share-met','max-cycles','time-limit','blocked']);
});
test('기본 바퀴 수는 2, 회차 시간은 240분',async()=>{
  const c=await makeConfig('tiktok',{dedicated:true});
  assert.equal(c.discovery.feedPolicy.maxCycles,2);assert.equal(c.limits.maxMinutes,240);
  // 두 바퀴를 모두 최대 시간(20+75)으로 돌고 검색·등록 50분을 써도 한도 안
  const w=makeRun(c,{cycles:2});w.cycles.forEach(x=>{x.feedMinutes=75});w.minutes.feed=150;w.minutes.search=30;w.minutes.other=20;
  assert.deepEqual(validateRun(w,c,{final:true}),[]);
});
test('피드 몫 계산: 10개면 피드 7·검색 3, 15개면 피드 11·검색 5까지',async()=>{
  const f=(await makeConfig()).discovery.feedPolicy;
  assert.equal(feedQuota(10,f),7);assert.equal(searchAllowance(10,f),3);
  assert.equal(feedQuota(15,f),11);assert.equal(searchAllowance(15,f),5);
  assert.equal(searchAllowance(0,f),0);assert.equal(searchAllowance(4,f),2);
});
test('15개 등록: 피드 10·검색 5, 피드 11·검색 4 는 통과',async()=>{
  const c=await makeConfig('tiktok',{dedicated:true});
  for(const [feed,search] of [[10,5],[11,4]]){const w=makeRun(c,{feed,search});w.funnel.qcPass=15;ok(w,c)}
});
test('피드 몫이 모자란데 바퀴를 다 쓰지 않고 검색으로 메우면 실패',async()=>{
  const c=await makeConfig('tiktok',{dedicated:true});
  // 한 바퀴만 돌고 피드 4 · 검색 6
  let w=makeRun(c,{feed:4,search:6,cycles:1});w.cycles[0].feedPassed=4;
  fails(w,c,/피드 몫\(7개\)을 채우지 못했는데 "피드 몫 충족"으로 끝냄/);
  fails(w,c,/바퀴를 다 쓰지 않고 검색으로 메움/);
  // 이유만 바꿔 적어도 걸린다
  w.feedStop.reason='max-cycles';w.ratioShortfallReason='피드에 맞는 영상이 적었다';
  fails(w,c,/바퀴를 다 쓰지 않았는데 "바퀴 소진"으로 끝냄/);fails(w,c,/바퀴를 다 쓰지 않고 검색으로 메움/);
  w.feedStop.reason='time-limit';
  fails(w,c,/다음 바퀴를 돌 시간이 남았는데 "시간 한도"로 끝냄/);fails(w,c,/바퀴를 다 쓰지 않고 검색으로 메움/);
});
test('바퀴를 다 쓴 뒤에는 검색이 30%를 넘어도 되지만 이유를 적어야 한다',async()=>{
  const c=await makeConfig('tiktok',{dedicated:true});
  const w=makeRun(c,{feed:4,search:6,cycles:2,stop:'max-cycles'});w.cycles.forEach(x=>{x.feedPassed=2});w.minutes.search=15;w.minutes.other=5;
  fails(w,c,/비율 미달 이유\(ratioShortfallReason\) 필요/);
  w.ratioShortfallReason='두 바퀴 모두 피드 적합 비율이 30% 안팎이었다';ok(w,c);
  assert.deepEqual(actualMix(w),{feed:4,search:6,feedPercent:40,searchPercent:60});
});
test('시간이 모자라 바퀴를 덜 돈 경우: 정말 시간이 없을 때만 인정',async()=>{
  const c=await makeConfig('tiktok',{dedicated:true});
  // 한 바퀴를 최대 시간으로 돌아 95분 사용 → 다음 바퀴(70분) + 남겨 둘 30분 = 195 ≤ 240 이라 아직 시간이 있다
  let w=makeRun(c,{feed:4,search:6,cycles:1,stop:'time-limit'});w.cycles[0].feedMinutes=75;w.cycles[0].feedPassed=4;w.minutes.feed=75;w.ratioShortfallReason='시간 부족';
  fails(w,c,/다음 바퀴를 돌 시간이 남았는데/);
  // 회차 한도가 180분이면 95 + 70 + 30 > 180 → 인정
  c.limits.maxMinutes=180;w.minutes.search=10;w.minutes.other=5;ok(w,c);
});
test('피드 몫을 못 채웠으면 검색을 30% 안으로 지켰더라도 "피드 몫 충족"으로 끝낼 수 없다',async()=>{
  const c=await makeConfig('tiktok',{dedicated:true});
  const w=makeRun(c,{feed:3,search:1,cycles:1});w.cycles[0].feedPassed=3;
  fails(w,c,/피드 몫\(7개\)을 채우지 못했는데/);
  // 두 바퀴를 다 돌았으면 통과 (목표 미달 이유와 비율 미달 이유는 적어야 함)
  const v=makeRun(c,{feed:3,search:1,cycles:2,stop:'max-cycles'});v.cycles.forEach(x=>{x.feedPassed=1});v.minutes.search=10;v.minutes.other=5;
  fails(v,c,/피드 몫 미달 이유/);v.ratioShortfallReason='피드에 기준을 넘는 영상이 적었다';ok(v,c);
});
test('바퀴 기록: 수 상한, 바퀴마다 적합 비율, 두 번째부터 새로 받기·다시 길들이기',async()=>{
  const c=await makeConfig('tiktok',{dedicated:true});
  let w=makeRun(c,{cycles:2});w.cycles.push(makeCycle(c,3));fails(w,c,/바퀴 수가 설정\(maxCycles\)을 넘음/);
  w=makeRun(c,{cycles:2});w.cycles[1].fitBefore={sampled:0,fit:0};fails(w,c,/2바퀴: 피드 표본 적합 비율\(fitBefore\) 필요/);
  w=makeRun(c,{cycles:2});w.cycles[1].refreshed=false;fails(w,c,/2바퀴: 두 번째 바퀴부터는 피드를 새로 받은 뒤/);
  w=makeRun(c,{cycles:2});Object.assign(w.cycles[1],{trained:false,trainingSkippedReason:'건너뜀',trainingMinutes:0,fitAfter:null});w.minutes.training=20;fails(w,c,/2바퀴: 두 번째 바퀴부터는 다시 길들인 뒤/);
  w=makeRun(c);w.cycles[0].fitAfter=null;fails(w,c,/길들이기 뒤 피드 표본 적합 비율\(fitAfter\) 필요/);
  w=makeRun(c);w.cycles[0].feedMinutes=80;w.minutes.feed=80;fails(w,c,/피드 탐색 시간이 최대/);
  w=makeRun(c);w.cycles[0].n=2;fails(w,c,/바퀴 번호/);
  w=makeRun(c);w.minutes.feed=10;fails(w,c,/바퀴별 기록의 합과 다름/);
  w=makeRun(c);w.cyclesRun=2;fails(w,c,/돈 바퀴 수\(cyclesRun\)/);
  w=makeRun(c);w.mix={feed:8,search:2};fails(w,c,/실제 피드:검색 등록 수/);
  w=makeRun(c);delete w.feedStop;fails(w,c,/피드 탐색을 끝낸 이유/);
  w=makeRun(c);delete w.cycles;fails(w,c,/cycles 배열/);
});
test('보기 전용 설치: 길들이기 없이 새로 받기·재탐색만, 안내를 보고에 남긴다',async()=>{
  const c=await makeConfig('tiktok',{dedicated:false});
  let w=makeRun(c,{feed:3,search:4,cycles:2,stop:'max-cycles'});w.cycles.forEach(x=>{x.feedPassed=1});w.minutes.search=15;w.ratioShortfallReason='길들이기를 못 해 피드가 주제를 거의 보여 주지 않았다';
  ok(w,c);
  w.viewOnlyNotice='';fails(w,c,/보기 전용 설치는/);
  w=makeRun(c);w.cycles[0].trained=true;w.cycles[0].trainingMinutes=20;w.cycles[0].fitAfter={sampled:30,fit:10};fails(w,c,/전용 계정이 아닌데 길들이기를 했다고 기록됨/);
  w=makeRun(c);w.cycles[0].trainingSkippedReason='';fails(w,c,/길들이기를 하지 않은 이유/);
});
test('전용 계정이 아닌데 좋아요·끝까지 보기·관심 없음·보강을 했으면 실패',async()=>{
  const c=await makeConfig('tiktok',{dedicated:false});
  for(const k of ['like','watch-to-end','not-interested']){const w=makeRun(c);w.trainingActions[k]=1;fails(w,c,/탐색 전용 계정이 아니면/)}
  const w=makeRun(c);w.reinforcement.liked=1;fails(w,c,/탐색 전용 계정이 아니면/);
});
test('금지된 동작(팔로우 등)이 기록에 있으면 실패',async()=>{
  const c=await makeConfig('tiktok',{dedicated:true});const w=makeRun(c);w.trainingActions.follow=1;
  fails(w,c,/길들이기 동작 기록은/);
});
test('리서치용 계정이 아닌 계정으로 로그인돼 있으면 아무것도 하지 않고 로그인을 요청하며 멈춘다',async()=>{
  const c=await makeConfig('tiktok',{dedicated:true});
  let w=makeRun(c);w.accountCheck={expected:c.research.accountId,observed:c.account.targetHandle,ok:false};
  fails(w,c,/로그인 계정이 다르면 탐색·길들이기·등록을 하지 않고 멈춘다/);fails(w,c,/로그인 계정이 다르면 차단으로 보고/);
  w=makeRun(c,{feed:0,search:0,status:'blocked',cycles:0});
  Object.assign(w,{accountCheck:{expected:c.research.accountId,observed:c.account.targetHandle,ok:false},minutes:{training:0,feed:0,search:0,other:1},trainingActions:{like:0,'watch-to-end':0,'not-interested':0},reinforcement:{watched:0,liked:0},feed:{seen:0,opened:0},search:{queriesRun:[],seen:0},funnel:{collected:0,firstCut:0,qcPass:0},paidCalls:0,failures:[{what:'리서치용 계정이 아닌 계정으로 로그인돼 있음',blocking:true}],nextActions:['다른 조치'],shortfallReason:'계정이 달라 시작하지 않음',cause:'리서치용 계정이 아닌 계정으로 로그인돼 있어 시작하지 못했어요.',lookFirst:''});
  fails(w,c,/"리서치용 계정으로 로그인해 주세요"를 다음 행동으로 요청/);
  w.nextActions=['리서치용 계정으로 로그인해 주세요'];ok(w,c);
  w.accountCheck.ok=true;fails(w,c,/로그인 계정 확인 기록/);
});
test('시간 한도: 회차 전체',async()=>{
  const c=await makeConfig('tiktok',{dedicated:true});
  let w=makeRun(c);w.minutes.search=150;w.minutes.other=10;ok(w,c);
  w=makeRun(c);w.minutes.search=180;fails(w,c,/회차 전체 시간이 한도/);
});
test('등록 수: 상한 15, 목표 미달이면 이유 필요',async()=>{
  const c=await makeConfig('tiktok',{dedicated:true});
  let w=makeRun(c,{feed:11,search:5});w.funnel.qcPass=16;fails(w,c,/등록 수가 회차 상한을 넘음/);
  w=makeRun(c,{feed:7,search:2});ok(w,c);
  w.shortfallReason='';fails(w,c,/목표\(10개\)에 못 미친 이유/);
});
test('분석 한도: 회차 호출 수는 기본 20까지, 같은 영상에 3번 넘게 걸지 않는다',async()=>{
  const c=await makeConfig('tiktok',{dedicated:true});
  assert.equal(c.limits.maxPaidAnalyses,20);assert.equal(c.limits.maxAnalyzeAttemptsPerVideo,3);
  let w=makeRun(c);w.paidCalls=20;ok(w,c);
  w.paidCalls=21;fails(w,c,/돈이 드는 호출 수가 한도\(maxPaidAnalyses\)를 넘음/);
  w=makeRun(c);w.registered[0].analyzeAttempts=3;fails(w,c,/분석을 건 횟수\(다시 시도 포함\)의 합 이상/);
  w.paidCalls=12;ok(w,c);
  w.registered[0].analyzeAttempts=4;w.paidCalls=13;fails(w,c,/분석을 3번 넘게 걸지 않는다/);
  w=makeRun(c);delete w.registered[1].analyzeAttempts;fails(w,c,/analyzeAttempts/);
  w=makeRun(c);w.registered[1].analyzeAttempts=0;fails(w,c,/분석 시도 횟수는 1 이상/);
});
test('정상 완료는 모든 등록이 분석·재조회 확인까지 끝나야 한다',async()=>{
  const c=await makeConfig('instagram');
  let w=makeRun(c);w.registered[2].verified=false;fails(w,c,/정상 완료는 등록한 모든 레퍼런스/);
  w.status='partial';w.cause='등록한 영상 1개의 분석 결과를 다시 확인하지 못했어요.';w.shortfallReason='영상 1개는 분석 결과를 아직 확인하지 못했어요.';w.nextActions=['등록한 영상 1개의 분석 결과를 확인해 주세요.'];ok(w,c);
  w=makeRun(c);w.registered[0].analyzed=false;fails(w,c,/재조회 확인 완료는 분석 완료와 카드 번호/);
  w=makeRun(c);w.status='in-progress';fails(w,c,/정상 완료\/부분\/차단 중 하나/);
  ok(w,c,{final:false});
});
test('같은 영상·같은 크리에이터 두 번 등록, 승인 밖 검색, 기준 미달 점수는 실패',async()=>{
  const c=await makeConfig('instagram');
  let w=makeRun(c);w.registered[1]={...w.registered[0]};fails(w,c,/주소\/영상 ID 오류 또는 중복/);
  w=makeRun(c);w.registered[1].account=w.registered[0].account;fails(w,c,/같은 크리에이터 두 번/);
  w=makeRun(c);w.search.queriesRun.push('Q9');fails(w,c,/승인 계획에 없는 검색/);
  w=makeRun(c);w.registered[0].score=6;fails(w,c,/점수 미달/);
  w=makeRun(c);w.registered[0].queryId='Q9';fails(w,c,/승인 계획 연결/);
  w=makeRun(c);w.funnel.firstCut=100;fails(w,c,/수집 ≥ 1차 통과/);
});
test('접속 차단으로 피드를 끝냈으면 정상 완료가 아니다',async()=>{
  const c=await makeConfig('tiktok',{dedicated:true});
  const w=makeRun(c,{feed:2,search:3,cycles:1,stop:'blocked'});w.cycles[0].feedPassed=2;w.ratioShortfallReason='접속이 막혀 피드를 더 못 봤다';
  fails(w,c,/접속 차단으로 피드를 끝냈으면/);
  w.status='partial';w.failures=[{what:'접속 일시 차단',blocking:true}];w.nextActions=['다음 회차에 다시'];w.cause='접속이 잠시 막혀 피드를 끝까지 보지 못했어요.';ok(w,c);
});
test('차단 보고는 막힌 이유와 다음 행동이 있어야 한다',async()=>{
  const c=await makeConfig('tiktok',{dedicated:true});const w=makeRun(c,{feed:7,search:0,status:'blocked'});
  fails(w,c,/차단은 막힌 이유와 다음 행동/);
  w.failures=[{what:'대시보드 로그인 만료',blocking:true}];w.nextActions=['대시보드 재로그인'];w.cause='대시보드 로그인이 풀려 등록을 멈췄어요.';ok(w,c);
});
test('회차 진행 파일 견본에 필요한 칸이 다 있다',async()=>{
  const t=await readJSON('templates/run-workspace.example.json');
  for(const k of ['runId','date','platform','status','startedAt','updatedAt','accountCheck','minutes','cycles','cyclesRun','feedStop','trainingActions','feed','search','funnel','registered','mix','ratioShortfallReason','viewOnlyNotice','reinforcement','paidCalls','held','planChangeProposals','failures','nextActions','shortfallReason','cause','lookFirst'])assert.ok(k in t,k);
  assert.equal(t.status,'in-progress');assert.ok(!('feedFit' in t));
  for(const k of ['n','fitBefore','trained','trainingSkippedReason','trainingMinutes','fitAfter','refreshed','feedMinutes','seen','opened','feedPassed'])assert.ok(k in t.cycles[0],k);
});
test('부분·차단 보고에 원인이 없거나 상태만 적었으면 실패',async()=>{
  const c=await makeConfig('tiktok',{dedicated:true});
  for(const status of ['partial','blocked']){
    const w=makeRun(c,{status});Object.assign(w,{failures:[{what:'대시보드 로그인 만료',blocking:true}],nextActions:['대시보드에 다시 로그인해 주세요.']});
    for(const cause of [undefined,'','  ','실행 실패','원인: 오류','차단','원인 미확인','작업이 끝까지 실행되지 못했어요.','실패했어요.','오류가 났어요.','실행에 실패했어요.','중단됨','알 수 없는 오류','목표를 채우지 못했어요.','목표 10개를 채우지 못했습니다.','ETIMEDOUT 오류로 대시보드에 연결하지 못했어요.','HTTP 401 Unauthorized: session expired','TimeoutError: 시간 초과 at run (scripts/run.js:12:3)','대시보드 로그인이 풀렸어요.\n다시 로그인해 주세요.']){w.cause=cause;fails(w,c,/원인\(cause\) 한 줄 필요/)}
    for(const cause of ['대시보드 로그인이 풀려 등록을 멈췄어요.','원인: 분석 크레딧을 다 써서 멈췄어요.','TikTok 검색이 막혀 더 찾지 못했어요.','정해진 240분 안에 분석을 끝내지 못했어요.','Instagram 로그인이 풀렸어요.','ScrapeCreators 크레딧을 다 써서 멈췄어요.','접속 차단으로 멈췄어요.','Node.js 판이 낮아 검사를 돌리지 못했어요.']){w.cause=cause;ok(w,c)}
    w.cause='';ok(w,c,{final:false});
  }
});
test('부분·차단 보고의 첫 할 일은 빈 칸일 수 없다',async()=>{
  const c=await makeConfig('tiktok',{dedicated:true});
  const w=makeRun(c,{status:'blocked'});Object.assign(w,{failures:[{what:'크레딧 소진',blocking:true}],cause:'분석 크레딧을 다 써서 멈췄어요.'});
  for(const first of ['',' ',null,{},'실행 실패','없음']){w.nextActions=[first];fails(w,c,/첫 할 일\(nextActions\[0\]\)/)}
  w.nextActions=['크레딧을 충전할지 정해 주세요.'];ok(w,c);
  w.nextActions=['할 일: 크레딧을 충전할지 정해 주세요.'];ok(w,c);assert.equal(reportHead(w,c).at(-1),'할 일: 크레딧을 충전할지 정해 주세요.');
});
test('정상 완료라도 목표에 못 미쳤으면 이유가 원인 한 줄이어야 한다',async()=>{
  const c=await makeConfig('tiktok',{dedicated:true});
  const w=makeRun(c,{feed:7,search:2});
  for(const reason of ['목표 미달','미달','목표 미달입니다.','no valid candidates']){w.shortfallReason=reason;fails(w,c,/목표\(10개\)에 못 미친 이유/)}
  w.shortfallReason='기준을 넘는 영상이 적었어요.';ok(w,c);
  // 부분·차단은 원인(cause)이 첫머리에 나가므로 목표 미달 이유는 기록용으로 자세히 적어도 되지만 비울 수는 없다
  Object.assign(w,{status:'partial',cause:'분석이 끝나지 않은 영상이 있어요.',nextActions:['대시보드에서 분석을 눌러 주세요.'],shortfallReason:'R-009 분석 실패, Q2 검색은 건너뜀'});ok(w,c);
  w.shortfallReason='';fails(w,c,/목표\(10개\)에 못 미친 이유/);
});
test('보고 첫머리에 판정·원인·할 일이 나온다',async()=>{
  const c=await makeConfig('tiktok',{dedicated:true});
  const w=makeRun(c,{status:'blocked'});Object.assign(w,{cause:'원인: 대시보드 로그인이 풀려 등록을 멈췄어요.',nextActions:['대시보드에 다시 로그인해 주세요.','다음 일']});
  const head=reportHead(w,c);
  assert.equal(head[0],'판정: 차단');
  assert.deepEqual(head.slice(-2),['원인: 대시보드 로그인이 풀려 등록을 멈췄어요.','할 일: 대시보드에 다시 로그인해 주세요.']);
  const short=makeRun(c,{feed:7,search:2});short.shortfallReason='기준을 넘는 영상이 적었어요.';
  assert.deepEqual(reportHead(short,c).slice(-2),['원인: 기준을 넘는 영상이 적었어요.','할 일: 지금 하실 일은 없어요.']);
  assert.ok(!reportHead(makeRun(c),c).some(x=>/^(원인|할 일):/.test(x)),'목표를 채운 정상 완료에는 원인 줄이 없다');
});
test('오류 문서의 원인 예문은 모두 검사를 통과한다',async()=>{
  const doc=await fs.readFile(path.join(KIT,'docs/오류와_복구.md'),'utf8');
  const rows=doc.slice(doc.indexOf('## 보고 모양')).split('\n').filter(x=>x.startsWith('| ')&&!x.startsWith('| 상황')).map(x=>x.split('|').map(y=>y.trim()));
  assert.ok(rows.length>=8,'예문 표');
  const c=await makeConfig('tiktok',{dedicated:true});
  for(const [,when,cause,action] of rows){const w=makeRun(c,{status:'partial'});Object.assign(w,{cause,nextActions:[action]});assert.deepEqual(validateRun(w,c,{final:true}),[],when)}
  for(const must of ['로그인','크레딧','검색','시간'])assert.ok(rows.some(x=>x[2].includes(must)),must);
  assert.ok((await fs.readFile(path.join(KIT,'templates/final-report.md'),'utf8')).includes('\n원인: '));
  for(const rel of ['prompts/RESEARCH_ROUTINE.md','templates/aside-routine.md','templates/run-log.md','skills/reference-researcher/SKILL.md'])assert.match(await fs.readFile(path.join(KIT,rel),'utf8'),/원인/,rel);
});
test('요약 한 줄은 쉬운 말로 쓴다: 0개 · 일부 · 목표 달성',()=>{
  assert.equal(summaryLine(0,10),'이번 회차에 쓸 만한 레퍼런스를 찾지 못했어요. 목표 10개 중 0개예요.');
  assert.equal(summaryLine(3,10),'이번 회차는 10개 중 3개만 쓸 만했어요.');
  assert.equal(summaryLine(10,10),'이번 회차에 쓸 만한 레퍼런스 10개를 찾았어요. 목표는 10개예요.');
  assert.equal(summaryLine(12,10),'이번 회차에 쓸 만한 레퍼런스 12개를 찾았어요. 목표는 10개예요.');
});
test('보고 첫머리 둘째 줄은 등록 수로 만든 요약이고 카드 번호가 없다',async()=>{
  const c=await makeConfig('tiktok',{dedicated:true});
  assert.deepEqual(reportHead(makeRun(c),c),['판정: 정상 완료','요약: 이번 회차에 쓸 만한 레퍼런스 10개를 찾았어요. 목표는 10개예요.']);
  const w=makeRun(c,{feed:0,search:0,status:'blocked'});Object.assign(w,{cause:'대시보드 로그인이 풀려 등록을 멈췄어요.',nextActions:['대시보드에 다시 로그인해 주세요.']});
  assert.deepEqual(reportHead(w,c),['판정: 차단','요약: 이번 회차에 쓸 만한 레퍼런스를 찾지 못했어요. 목표 10개 중 0개예요.','원인: 대시보드 로그인이 풀려 등록을 멈췄어요.','할 일: 대시보드에 다시 로그인해 주세요.']);
});
test('첫머리에 들어갈 말에 내부 번호·코드 이름·기술 문장이 있으면 실패',async()=>{
  const c=await makeConfig('tiktok',{dedicated:true});
  const tech=['이 회차 유효 0/10(R-번호 없음), 목표 미달 부족 10.','유효 3/10 이라 멈췄어요.','R-003 카드의 분석을 끝내지 못했어요.','Q2 검색이 막혀 더 찾지 못했어요.','maxPaidAnalyses 한도에 닿아 분석을 멈췄어요.','크레딧 부족(sc_credits)으로 분석을 멈췄어요.','피드를 max-cycles 로 끝내서 영상이 모자랐어요.','2026-11-20-run-1 회차에서 로그인이 풀려 멈췄어요.','대시보드가 HTTP 401 을 보내 등록을 멈췄어요.','영상 7300000000000000999 의 분석을 끝내지 못했어요.','q1 검색이 막혀 더 찾지 못했어요.'];
  const w=makeRun(c,{status:'partial'});const good={cause:'대시보드 로그인이 풀려 등록을 멈췄어요.',nextActions:['대시보드에 다시 로그인해 주세요.']};
  const short=makeRun(c,{feed:7,search:2});
  for(const t of tech){
    Object.assign(w,good,{cause:t});fails(w,c,/원인\(cause\) 한 줄 필요/);
    Object.assign(w,good,{nextActions:[t]});fails(w,c,/첫 할 일\(nextActions\[0\]\)/);
    short.shortfallReason=t;fails(short,c,/목표\(10개\)에 못 미친 이유/);
  }
  // 정상 완료에 할 일이 있을 때도 첫머리에 나가므로 같은 기준. 둘째 항목부터와 실패 기록에는 번호·로그를 남겨도 된다
  short.shortfallReason='기준을 넘는 영상이 적었어요.';short.nextActions=['R-003 재조회'];fails(short,c,/첫 할 일\(nextActions\[0\]\)/);
  Object.assign(w,good,{nextActions:[...good.nextActions,'R-003 재조회'],failures:[{what:'HTTP 401 Unauthorized, R-003',blocking:true}]});ok(w,c);
  // 번호 모양이 달라도 설정·회차 기록에 실제로 있는 번호면 걸린다
  const ig=await makeConfig('instagram',{dedicated:true});const v=makeRun(ig,{status:'partial'});Object.assign(v,good,{seenVideoIds:['DaBcDeFgHiJ']});ig.discovery.searchPlan[1].id='plan-02';
  v.search.queriesRun=['Q1'];ig.discovery.planSHA256=digest(ig.discovery.searchPlan);ok(v,ig);
  for(const t of ['plan-02 검색이 막혀 더 찾지 못했어요.','RUNSAMPLE00 영상의 분석을 끝내지 못했어요.','DaBcDeFgHiJ 영상이 열리지 않아 멈췄어요.']){v.cause=t;fails(v,ig,/원인\(cause\) 한 줄 필요/)}
  // 흔한 낱말과 숫자는 걸리지 않는다
  for(const t of ['YouTube 로 넘어가는 영상이 많아 기준을 넘는 것이 적었어요.','영상 600개를 봤지만 기준을 넘는 것이 적었어요.','iPhone 으로 찍은 영상만 나와 주제와 맞지 않았어요.'])assert.ok(plainCause(t),t);
});
test('보고 문서와 견본이 요약 문장을 똑같이 안내한다',async()=>{
  for(const rel of ['docs/오류와_복구.md','templates/final-report.md']){
    const t=await fs.readFile(path.join(KIT,rel),'utf8');
    for(const must of [summaryLine(0,10),summaryLine(3,10),summaryLine(10,10)])assert.ok(t.includes(must),rel+': '+must);
  }
  for(const rel of ['prompts/RESEARCH_ROUTINE.md','templates/aside-routine.md'])assert.ok((await fs.readFile(path.join(KIT,rel),'utf8')).includes('쉬운 말'),rel);
});
