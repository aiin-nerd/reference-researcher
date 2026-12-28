import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {validateConfig,configWarnings,STANDARD,MARKER} from '../scripts/validate-config.mjs';
import {KIT,readJSON,makeConfig} from './helpers.mjs';

const run=(...args)=>spawnSync(process.execPath,args,{cwd:KIT,encoding:'utf8'});
const fails=(c,re,opts)=>{const e=validateConfig(c,opts);assert.ok(e.some(x=>re.test(x)),'기대한 오류가 없음: '+re+'\n받은 오류: '+e.join(' | '))};

test('견본 설정은 구조 검사를 통과한다',async()=>{
  const c=await readJSON('config/account.example.json');
  assert.deepEqual(validateConfig(c,{allowIncomplete:true}),[]);
  assert.equal(c.schemaVersion,6);assert.equal(c.installationMarker,MARKER);
});
test('견본 설정은 명령으로 돌려도 통과한다',()=>{
  const r=run('scripts/validate-config.mjs','--example');
  assert.equal(r.status,0,r.stderr);assert.match(r.stdout,/"valid": true/);
});
test('빈 견본은 --ready 에서 실패한다',async()=>{
  const r=run('scripts/validate-config.mjs','--example','--ready');
  assert.equal(r.status,1);assert.match(r.stderr,/견본 검사는 예약 준비 검사를 대신할 수 없음/);
  assert.ok(validateConfig(await readJSON('config/account.example.json'),{allowIncomplete:true,requireReady:true}).length>0);
});
test('빈 견본은 완성 설정으로는 실패한다',async()=>{
  assert.ok(validateConfig(await readJSON('config/account.example.json')).length>5);
});
test('다 채운 설정은 통과한다 — 인스타그램·틱톡, 전용 계정 유무',async()=>{
  for(const p of ['instagram','tiktok'])for(const dedicated of [false,true])
    assert.deepEqual(validateConfig(await makeConfig(p,{dedicated})),[],p+' dedicated='+dedicated);
});
test('--ready 는 첫 실제 등록 증거와 예약 ID 가 있어야 통과한다',async()=>{
  fails(await makeConfig('tiktok'),/실제 1건 등록 검증/,{requireReady:true});
  assert.deepEqual(validateConfig(await makeConfig('tiktok',{ready:true}),{requireReady:true}),[]);
  const c=await makeConfig('instagram',{ready:true});c.dashboard.firstRun.uniqueCount=2;
  fails(c,/유일 1건 증거/,{requireReady:true});
});
test('platform 은 instagram 또는 tiktok 만',async()=>{
  for(const bad of ['youtube','Instagram','',null,undefined]){const c=await makeConfig();c.platform=bad;fails(c,/platform 은 instagram 또는 tiktok/)}
  const ex=await readJSON('config/account.example.json');ex.platform='youtube';
  fails(ex,/platform 은 instagram 또는 tiktok/,{allowIncomplete:true});
});
test('플랫폼과 내 프로필·게시물 주소가 맞아야 한다',async()=>{
  const c=await makeConfig('instagram');c.platform='tiktok';c.research.measured.subtitles='잰 방법';
  fails(c,/내 프로필 주소 불일치/);fails(c,/실제 관찰 게시물 원본 주소 필요/);
});
test('조회수 기준은 키트 공통값(20만 또는 중앙값 5배)이어야 한다',async()=>{
  assert.deepEqual({...STANDARD},{minViews:200000,minVsMedian:5,viewsRule:'either',maxPerRunCap:15,maxMinutesCap:360,feedExtendFactor:1.5,maxCyclesCap:3,maxPaidCap:40,maxAnalyzeAttemptsCap:3});
  for(const [k,v] of [['minViews',100000],['minVsMedian',1],['viewsRule','both'],['viewsRule',undefined]]){const c=await makeConfig();c.selection[k]=v;fails(c,/조회수 기준은 키트 공통값/)}
  const ex=await readJSON('config/account.example.json');
  assert.equal(ex.selection.minViews,200000);assert.equal(ex.selection.minVsMedian,5);assert.equal(ex.selection.viewsRule,'either');
});
test('회차 목표와 등록 상한의 범위',async()=>{
  const ex=await readJSON('config/account.example.json');
  assert.equal(ex.selection.goalMin,10);assert.equal(ex.selection.maxPerRun,15);
  const set=async(goalMin,maxPerRun)=>{const c=await makeConfig();Object.assign(c.selection,{goalMin,maxPerRun,searchRegistrationMax:Math.min(c.selection.searchRegistrationMax,Math.max(0,maxPerRun))});return c};
  assert.deepEqual(validateConfig(await set(10,15)),[]);
  assert.deepEqual(validateConfig(await set(1,1)),[]);
  fails(await set(10,16),/회차 등록 상한은 1~15/);
  fails(await set(1,0),/회차 등록 상한은 1~15/);
  fails(await set(12,10),/회차 목표는 1 이상, 등록 상한 이하/);
  fails(await set(0,15),/회차 목표는 1 이상/);
  const c=await makeConfig();c.selection.searchRegistrationMax=16;fails(c,/검색 경로 등록 상한/);
});
test('시간 한도: 기본 240분·상한 360분, 피드 연장은 기본의 1.5배까지, 한 바퀴 + 남겨 둘 시간은 한도 안',async()=>{
  const ex=await readJSON('config/account.example.json');
  assert.equal(ex.limits.maxMinutes,240);assert.equal(ex.limits.reserveMinutes,30);assert.equal(ex.discovery.feedPolicy.maxCycles,2);assert.equal(ex.discovery.feedPolicy.feedMinutes,50);assert.equal(ex.discovery.feedPolicy.feedMinutesMax,75);assert.equal(ex.discovery.feedPolicy.trainingMinutes,20);
  let c=await makeConfig();c.limits.maxMinutes=361;fails(c,/회차 시간 상한은 1~360분/);
  c=await makeConfig();c.limits.maxMinutes=360;assert.deepEqual(validateConfig(c),[]);
  c=await makeConfig();c.discovery.feedPolicy.maxCycles=0;fails(c,/피드 바퀴 수\(maxCycles\)는 1~3/);
  c=await makeConfig();c.discovery.feedPolicy.maxCycles=4;fails(c,/피드 바퀴 수/);
  c=await makeConfig();c.discovery.feedPolicy.maxCycles=3;assert.deepEqual(validateConfig(c),[]);
  c=await makeConfig();c.discovery.feedPolicy.feedMinutesMax=76;fails(c,/최대는 기본의 1.5배까지/);
  c=await makeConfig();c.discovery.feedPolicy.feedMinutesMax=40;fails(c,/피드 탐색 시간/);
  c=await makeConfig('tiktok',{dedicated:true});c.limits.maxMinutes=120;fails(c,/한 바퀴\(길들이기 \+ 피드 최대 시간\) \+ 남겨 둘 시간이 회차 시간 상한을 넘음/);
  c=await makeConfig('tiktok',{dedicated:false});c.limits.maxMinutes=120;assert.deepEqual(validateConfig(c),[]);
});
test('피드:검색 비율은 합계 100, 견본은 70:30',async()=>{
  const ex=await readJSON('config/account.example.json');
  assert.equal(ex.discovery.feedPolicy.feedSharePercent,70);assert.equal(ex.discovery.feedPolicy.searchSharePercent,30);
  const c=await makeConfig();c.discovery.feedPolicy.searchSharePercent=40;fails(c,/피드:검색 비율 합계 100/);
  const d=await makeConfig();d.discovery.searchEnabled=false;fails(d,/승인된 검색은 항상 켜 둔다/);
  const f=await makeConfig();f.discovery.feedPolicy.fitThresholdPercent=0;fails(f,/피드 적합 기준/);
  assert.equal(ex.discovery.feedPolicy.fitThresholdPercent,50);assert.equal(ex.discovery.feedPolicy.fitMinFirstCutCandidates,1);
  const g=await makeConfig();g.discovery.searchRegions=[];fails(g,/탐색 지역/);g.discovery.searchRegions=['kr'];fails(g,/탐색 지역/);
});
test('전용 계정 규칙: 확인 없이 길들이기 동작을 켜면 실패한다',async()=>{
  for(const act of ['like','watch-to-end','not-interested']){const c=await makeConfig('tiktok');c.research.trainingActions=[act];fails(c,/탐색 전용 계정을 확인하지 않았으면 길들이기/)}
  let c=await makeConfig('tiktok');c.research.reinforceAfterRegistration=true;fails(c,/탐색 전용 계정을 확인하지 않았으면 길들이기/);
  // 견본(미완성) 검사에서도 같은 규칙
  const ex=await readJSON('config/account.example.json');ex.research.trainingActions=['like'];
  fails(ex,/탐색 전용 계정을 확인하지 않았으면 길들이기/,{allowIncomplete:true});
  // 전용 계정이 없으면 보기만으로 넘어갈 수 없다 — 거절 기록과 안내 표시가 있어야 한다
  c=await makeConfig('tiktok');c.research.viewOnly={declined:false,declinedAt:'',ratioWarningShown:false};fails(c,/탐색 전용 계정이 필요함/);
  c=await makeConfig('tiktok');c.research.viewOnly.ratioWarningShown=false;fails(c,/탐색 전용 계정이 필요함/);
  c=await makeConfig('tiktok');c.research.viewOnly.declinedAt='';fails(c,/탐색 전용 계정이 필요함/);
  c=await makeConfig('tiktok');delete c.research.viewOnly;fails(c,/research.viewOnly 칸/);
  c=await makeConfig('tiktok');assert.deepEqual(validateConfig(c),[]);assert.ok(configWarnings(c).some(x=>/보기 전용 설치/.test(x)));
  c=await makeConfig('tiktok',{dedicated:true});c.research.viewOnly.declined=true;fails(c,/거절 표시가 함께 있을 수 없음/);
  assert.equal(ex.research.viewOnly.declined,false);
  // 전용 계정이면 허용
  assert.deepEqual(validateConfig(await makeConfig('tiktok',{dedicated:true})),[]);
  // 전용 계정은 내 실제 계정과 달라야 하고, 확인 시각이 있어야 한다
  c=await makeConfig('tiktok',{dedicated:true});c.research.accountId=c.account.targetHandle;fails(c,/전용 계정은 내 실제 계정과 달라야 함/);
  c=await makeConfig('tiktok',{dedicated:true});c.research.confirmedAt='';fails(c,/전용 계정 아이디와 사용자 확인 시각 필요/);
  c=await makeConfig('tiktok',{dedicated:true});c.research.accountId='';fails(c,/전용 계정 아이디와 사용자 확인 시각 필요/);
});
test('팔로우·댓글·DM·저장·공유·게시는 전용 계정이어도 금지',async()=>{
  for(const act of ['follow','comment','dm','save','share','post']){const c=await makeConfig('tiktok',{dedicated:true});c.research.trainingActions=['like',act];fails(c,/길들이기 동작은 like·watch-to-end·not-interested 만 허용/)}
});
test('요청은 한 번에 하나씩, 1초 이상 간격',async()=>{
  let c=await makeConfig('tiktok');c.research.requests.parallel=true;fails(c,/요청은 한 번에 하나씩/);
  c=await makeConfig('tiktok');c.research.requests.minSpacingSeconds=0.2;fails(c,/요청은 한 번에 하나씩/);
});
test('이 PC에서 직접 잰 방법이 비어 있으면 실패한다 (틱톡은 자막까지)',async()=>{
  let c=await makeConfig('tiktok');c.research.measured.loginCheck='';fails(c,/이 PC에서 직접 재서 기록/);
  c=await makeConfig('tiktok');c.research.measured.subtitles='';fails(c,/틱톡 자막 읽는 방법/);
  c=await makeConfig('instagram');assert.equal(c.research.measured.subtitles,'');assert.deepEqual(validateConfig(c),[]);
  c=await makeConfig('tiktok',{dedicated:true});c.research.measured.notInterested='';fails(c,/"관심 없음" 누르는 방법/);
});
test('설정에 키·비밀번호 칸이 있으면 실패한다',async()=>{
  const c=await makeConfig();c.dashboard.password='x';fails(c,/인증정보 칸 금지/);
  const d=await makeConfig();d.dashboard.url='https://dashboard.example.invalid/?token=abc';fails(d,/대시보드 주소 필요\/인증정보 포함 금지/);
});
test('대시보드는 연결 틀을 써도 실제 확인 표시가 있어야 한다',async()=>{
  const c=await makeConfig();c.dashboard.preset='standard-kit';c.dashboard.kind='unverified';fails(c,/실제 사이트에서 확인해야 함/);
  const d=await makeConfig();d.dashboard.preset='other';fails(d,/dashboard.preset/);
});
test('윈도우 절대 경로도 패키지 폴더로 받는다',async()=>{
  const c=await makeConfig();c.operation.packageRoot='D:\\work\\reference-researcher';assert.deepEqual(validateConfig(c),[]);
  c.operation.packageRoot='reference-researcher';fails(c,/절대 경로 필요/);
});
test('분석 한도: 기본 20, 0 은 경고, 상한 40',async()=>{
  const ex=await readJSON('config/account.example.json');
  assert.equal(ex.limits.maxPaidAnalyses,20);assert.equal(ex.limits.maxAnalyzeAttemptsPerVideo,3);
  // 권장값을 안 넣은 설정이라 "옛 권장값" 알림 하나만 나온다(그 알림은 pillar-rules 시험에서 본다)
  let c=await makeConfig('tiktok',{dedicated:true});assert.deepEqual(configWarnings(c).filter(x=>!x.startsWith('옛 권장값')),[]);
  c.limits.maxPaidAnalyses=0;assert.deepEqual(validateConfig(c),[]);assert.ok(configWarnings(c).some(x=>/한 건도 등록되지 않음/.test(x)));
  c.limits.maxPaidAnalyses=10;assert.ok(configWarnings(c).some(x=>/상한까지 등록하지 못할 수 있음/.test(x)));
  c.limits.maxPaidAnalyses=40;assert.deepEqual(validateConfig(c),[]);
  c.limits.maxPaidAnalyses=41;fails(c,/돈이 드는 호출 상한은 0~40/);
  c=await makeConfig();c.limits.maxAnalyzeAttemptsPerVideo=4;fails(c,/분석 횟수 상한은 1~3/);
  c=await makeConfig('tiktok',{dedicated:true});c.limits.maxMinutes=150;assert.deepEqual(validateConfig(c),[]);assert.ok(configWarnings(c).some(x=>/바퀴를 전부 기본 시간으로 돌아도/.test(x)));
});
test('검사 명령은 경고를 함께 출력한다',()=>{
  const r=run('scripts/validate-config.mjs','--example');
  assert.equal(r.status,0);assert.deepEqual(JSON.parse(r.stdout).warnings,[]);
});
