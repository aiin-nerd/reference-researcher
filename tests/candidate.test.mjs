import test from 'node:test';
import assert from 'node:assert/strict';
import {validateCandidate,candidateDigest,viewsVerdict} from '../scripts/validate-candidate.mjs';
import {makeConfig,makeCandidate,review,clone} from './helpers.mjs';

const fails=(cand,c,re)=>{const e=validateCandidate(cand,c);assert.ok(e.some(x=>re.test(x)),'기대한 오류가 없음: '+re+'\n받은 오류: '+e.join(' | '))};
// 숫자를 바꾼 뒤 바이럴 점수·합계·검토 해시를 다시 맞춘다 — 조회수 규칙만 따로 보기 위해
function withViews(c,views,medianViews,source='search'){
  const cand=makeCandidate(c,source);
  Object.assign(cand,{views,medianViews});
  const v=viewsVerdict(cand,c.selection);
  cand.scoreBreakdown={channelFit:3,reproducible:2,viral:v.viralScore,format:2,pillarGap:0};
  cand.score=7+v.viralScore;
  return review(cand,c);
}

test('검사를 통과하는 후보 — 두 플랫폼, 피드·검색 경로',async()=>{
  for(const p of ['instagram','tiktok'])for(const source of ['feed','search']){
    const c=await makeConfig(p,{dedicated:true});
    assert.deepEqual(validateCandidate(makeCandidate(c,source),c),[],p+' '+source);
  }
});
test('조회수 기준: 20만 이상이면 중앙값 배율이 모자라도 통과',async()=>{
  const c=await makeConfig();const cand=withViews(c,250000,100000);
  assert.deepEqual(viewsVerdict(cand,c.selection),{byViews:true,byMedian:false,ratio:2.5,pass:true,viralScore:1});
  assert.deepEqual(validateCandidate(cand,c),[]);
});
test('조회수 기준: 중앙값의 5배 이상이면 20만이 안 돼도 통과',async()=>{
  const c=await makeConfig();const cand=withViews(c,60000,10000);
  assert.deepEqual(viewsVerdict(cand,c.selection),{byViews:false,byMedian:true,ratio:6,pass:true,viralScore:1});
  assert.deepEqual(validateCandidate(cand,c),[]);
});
test('조회수 기준: 둘 다 못 채우면 실패',async()=>{
  const c=await makeConfig();const cand=withViews(c,100000,50000);
  assert.equal(viewsVerdict(cand,c.selection).pass,false);
  fails(cand,c,/조회수 기준 미달/);
});
test('조회수 기준: 경계값 — 정확히 20만, 정확히 5배는 통과, 바로 아래는 실패',async()=>{
  const c=await makeConfig();
  assert.deepEqual(validateCandidate(withViews(c,200000,190000),c),[]);
  assert.deepEqual(validateCandidate(withViews(c,50000,10000),c),[]);
  fails(withViews(c,199999,40001),c,/조회수 기준 미달/);
  fails(withViews(c,49999,10000),c,/조회수 기준 미달/);
});
test('조회수 기준: 20만 이상이면 중앙값을 못 쟀어도 이유를 적으면 통과',async()=>{
  const c=await makeConfig();const cand=withViews(c,300000,null);
  fails(cand,c,/중앙값\(없으면 못 잰 이유\)/);
  cand.medianUnverifiedReason='프로필이 최근 영상 4개뿐';assert.deepEqual(validateCandidate(review(cand,c),c),[]);
});
test('조회수를 끝내 못 본 예외는 좋아요 기준과 이유가 있어야 하고 바이럴 점수는 0',async()=>{
  const c=await makeConfig();const cand=makeCandidate(c,'search');
  Object.assign(cand,{views:null,medianViews:null,likes:c.selection.missingViewsMinLikes,viewsUnverifiedReason:'프로필 조회수 표시가 보이지 않음',score:7,scoreBreakdown:{channelFit:3,reproducible:2,viral:0,format:2,pillarGap:0}});
  assert.deepEqual(validateCandidate(review(cand,c),c),[]);
  cand.likes=c.selection.missingViewsMinLikes-1;fails(review(cand,c),c,/조회수 미확인 예외/);
});
test('바이럴 점수와 합계는 실제 숫자에서 계산한 값과 같아야 한다',async()=>{
  const c=await makeConfig();
  let cand=makeCandidate(c,'search');cand.scoreBreakdown.viral=1;cand.score=7;fails(review(cand,c),c,/바이럴 점수는 조회수 기준에서 계산한 값/);
  cand=makeCandidate(c,'search');cand.score=9;fails(review(cand,c),c,/점수 합계가 내역과 다름/);
  cand=makeCandidate(c,'search');cand.scoreBreakdown={channelFit:1,reproducible:1,viral:2,format:1,pillarGap:0};cand.score=5;fails(review(cand,c),c,/선별 점수 미달/);
});
test('피드 후보: semanticFit 이 없으면 실패',async()=>{
  const c=await makeConfig('tiktok',{dedicated:true});const cand=makeCandidate(c,'feed');
  delete cand.review.semanticFit;fails(cand,c,/의미 적합 설명\(review.semanticFit/);
});
test('피드 후보: semanticFit 이 한마디거나 계획 문구 복사면 실패',async()=>{
  const c=await makeConfig('tiktok',{dedicated:true});
  for(const s of ['적합함','   ',c.discovery.searchPlan[0].topic,c.discovery.searchPlan[0].direction]){
    const cand=makeCandidate(c,'feed');cand.review.semanticFit=s;fails(cand,c,/의미 적합 설명\(review.semanticFit/);
  }
});
test('피드 후보: 의미 적합 설명이 가리키는 원본 관찰이 없거나 틀리면 실패',async()=>{
  const c=await makeConfig('tiktok',{dedicated:true});
  let cand=makeCandidate(c,'feed');cand.review.semanticFitRefs=[];fails(cand,c,/review.semanticFitRefs/);
  cand=makeCandidate(c,'feed');cand.review.semanticFitRefs=['없는관찰'];fails(cand,c,/review.semanticFitRefs/);
});
test('피드 후보: 검색 낱말이 원본에 없어도 통과하지만 제외 단어가 있으면 실패',async()=>{
  const c=await makeConfig('instagram');const cand=makeCandidate(c,'feed');
  const body=cand.evidence.observations.map(o=>o.text).join(' ');
  assert.ok(!c.discovery.searchPlan[0].anchorTerms.some(t=>body.includes(t)),'시험 후보에 앵커가 들어 있으면 안 됨');
  assert.deepEqual(validateCandidate(cand,c),[]);
  cand.evidence.observations[1].text+=' 다이어트 보조제를 권한다';fails(review(cand,c),c,/제외 단어/);
});
test('피드 후보: 좋아요가 피드 열람 기준보다 낮으면 실패',async()=>{
  const c=await makeConfig('tiktok',{dedicated:true});const cand=makeCandidate(c,'feed');
  cand.likes=c.discovery.feedPolicy.openMinLikes-1;cand.comments=c.selection.firstCutMinComments;
  fails(review(cand,c),c,/피드 열람 기준\(openMinLikes\)/);
});
test('피드 후보도 승인 계획 줄에 연결해야 한다',async()=>{
  const c=await makeConfig('tiktok',{dedicated:true});const cand=makeCandidate(c,'feed');
  cand.fit.queryId='없는계획';fails(cand,c,/승인 검색 계획 ID 없음/);
});
test('검색 후보: 승인 주제 낱말이 원본 관찰에 없으면 실패',async()=>{
  const c=await makeConfig('instagram');const cand=makeCandidate(c,'search');
  cand.evidence.observations=makeCandidate(c,'feed').evidence.observations;
  fails(review(cand,c,{feed:false}),c,/승인 주제 앵커 없음/);
  // semanticFit 을 써도 검색 후보는 낱말 일치가 필요하다
  fails(review(cand,c,{feed:true}),c,/승인 주제 앵커 없음/);
});
test('발견 경로는 feed 또는 search 만',async()=>{
  const c=await makeConfig();const cand=makeCandidate(c,'search');cand.source='instagram_search';
  fails(review(cand,c,{feed:false}),c,/발견 경로\(source\)/);
});
test('해시: 후보 내용이 바뀌면 값이 달라지고, 검토 칸만 바뀌면 그대로다',async()=>{
  const c=await makeConfig();const cand=makeCandidate(c,'search');const before=candidateDigest(cand);
  assert.match(before,/^[a-f0-9]{64}$/);
  for(const change of [x=>{x.views+=1},x=>{x.caption+='!'},x=>{x.evidence.observations[0].text+=' '},x=>{x.fit.adaptation='다르게 쓴다'},x=>{x.score=9},x=>{x.source='feed'}]){
    const copy=clone(cand);change(copy);assert.notEqual(candidateDigest(copy),before);
  }
  const copy=clone(cand);copy.review.resolution='검토 문장만 고침';copy.review.subjectSHA256='x';
  assert.equal(candidateDigest(copy),before);
});
test('해시: 검토 뒤에 후보가 바뀌면 검사에서 걸린다',async()=>{
  const c=await makeConfig();const cand=makeCandidate(c,'search');
  cand.caption+=' (검토 뒤 수정)';fails(cand,c,/검토 이후 변경됨/);
  assert.deepEqual(validateCandidate(review(cand,c),c),[]);
  delete cand.review.subjectSHA256;fails(cand,c,/검토 이후 변경됨\/검토 해시 누락/);
});
test('검색 계획이 바뀌면 옛 후보 검토는 못 쓴다',async()=>{
  const c=await makeConfig();const cand=makeCandidate(c,'search');
  cand.fit.planSHA256='0'.repeat(64);fails(review(cand,c),c,/승인 검색 계획과 불일치/);
});
test('별도 반대 검토와 제외 기준별 판정이 있어야 한다',async()=>{
  const c=await makeConfig();
  let cand=makeCandidate(c,'search');delete cand.review;fails(cand,c,/별도 반대 검토 누락/);
  cand=makeCandidate(c,'search');cand.review.exclusionChecks.pop();fails(cand,c,/모든 제외 기준별 근거/);
  cand=makeCandidate(c,'search');cand.review.exclusionChecks[0].verdict='uncertain';fails(cand,c,/모든 제외 기준별 근거/);
  cand=makeCandidate(c,'search');cand.review.mode='same-pass';fails(cand,c,/별도 검토 통과 필요/);
  cand=makeCandidate(c,'search');cand.review.evidenceRefs=['o1','o2'];fails(cand,c,/시작\/중간\/끝 관찰을 참조/);
});
test('원본 주소·영상 ID·계정이 플랫폼 모양과 맞아야 한다',async()=>{
  let c=await makeConfig('tiktok');let cand=makeCandidate(c,'search');
  cand.url='https://www.instagram.com/reel/EXAMPLE1234/';cand.evidence.sourceUrl=cand.url;fails(review(cand,c),c,/원본 주소\/영상 ID 불일치/);
  cand=makeCandidate(c,'search');cand.account='other.creator';fails(review(cand,c),c,/주소의 계정과 다름/);
  cand=makeCandidate(c,'search');cand.url=cand.url.replace('/video/','/photo/');cand.evidence.sourceUrl=cand.url;fails(review(cand,c),c,/원본 주소\/영상 ID 불일치/);
  c=await makeConfig('instagram');cand=makeCandidate(c,'search');
  cand.url='https://www.instagram.com/p/EXAMPLE1234/';cand.evidence.sourceUrl=cand.url;fails(review(cand,c),c,/원본 주소\/영상 ID 불일치/);
  cand=makeCandidate(c,'search');cand.platform='tiktok';fails(review(cand,c),c,/플랫폼이 설정과 다름/);
});
test('내 계정·탐색 계정·제외 소스 계정의 영상은 등록할 수 없다',async()=>{
  const c=await makeConfig('instagram',{dedicated:true});
  for(const who of [c.account.targetHandle,c.research.accountId]){const cand=makeCandidate(c,'search');cand.account=who;fails(review(cand,c),c,/등록 금지/)}
  c.discovery.sourceHandlesToExclude=['@Example.Creator'];fails(makeCandidate(c,'search'),c,/등록 금지/);
});
test('보류·탈락 후보, 1차 기준 미달, 영상 확인 누락은 등록할 수 없다',async()=>{
  const c=await makeConfig();
  let cand=makeCandidate(c,'search');cand.fit.decision='hold';fails(review(cand,c),c,/등록 금지/);
  cand=makeCandidate(c,'search');cand.likes=10;cand.comments=10;fails(review(cand,c),c,/1차 기준 미달/);
  cand=makeCandidate(c,'search');cand.qc.ending='';fails(review(cand,c),c,/영상 확인 ending/);
  cand=makeCandidate(c,'search');cand.qc.ctaDestination='';fails(review(cand,c),c,/영상 확인 ctaDestination/);
});
test('대시보드 메모는 300자 이하, 지역은 확정한 탐색 지역 안',async()=>{
  const c=await makeConfig('tiktok');
  let cand=makeCandidate(c,'search',{dashboardNote:'가'.repeat(300),region:'US'});assert.deepEqual(validateCandidate(cand,c),[]);
  cand=makeCandidate(c,'search',{dashboardNote:'가'.repeat(301)});fails(cand,c,/메모는 300자 이하/);
  cand=makeCandidate(c,'search',{region:'JP'});fails(cand,c,/확정한 탐색 지역에 없음/);
});
test('설정이 잘못돼 있으면 후보 검사도 통과하지 못한다',async()=>{
  const c=await makeConfig();const cand=makeCandidate(c,'search');
  c.selection.minVsMedian=1;assert.ok(validateCandidate(cand,c).some(x=>/조회수 기준은 키트 공통값/.test(x)));
});
