import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {KIT,readJSON} from './helpers.mjs';

const run=(...args)=>spawnSync(process.execPath,args,{cwd:KIT,encoding:'utf8'});
const read=rel=>fs.readFile(path.join(KIT,rel),'utf8');

test('배포 파일 점검이 통과한다',()=>{
  const r=run('scripts/check-package.mjs');
  assert.equal(r.status,0,r.stderr);assert.match(r.stdout,/"valid": true/);
});
test('배포 원본 점검(--distribution): 목록 밖 파일이 없다',()=>{
  const r=run('scripts/check-package.mjs','--distribution');
  assert.equal(r.status,0,r.stderr);
});
test('VERSION · CHANGELOG · package.json 의 판이 같다',async()=>{
  const v=(await read('VERSION')).trim();
  assert.equal(v,'6.11.0');
  assert.ok((await read('CHANGELOG.md')).includes('## '+v));
  const pkg=await readJSON('package.json');
  assert.equal(pkg.version,v);assert.equal(pkg.scripts.test,'node --test tests/*.test.mjs');
  assert.equal(pkg.dependencies,undefined);assert.equal(pkg.devDependencies,undefined);
});
test('검사 도구는 Node 표준 기능만 쓴다',async()=>{
  for(const dir of ['scripts','tools','tests'])for(const f of await fs.readdir(path.join(KIT,dir))){
    if(!f.endsWith('.mjs'))continue;
    const src=await read(dir+'/'+f);
    for(const m of src.matchAll(/from\s+'([^']+)'/g))assert.ok(m[1].startsWith('node:')||m[1].startsWith('.'),dir+'/'+f+' 가 외부 꾸러미를 씀: '+m[1]);
  }
});
test('내보내기 도구·스크립트 문법이 맞다',async()=>{
  for(const f of ['tools/release.mjs','scripts/seal-analysis.mjs','scripts/validate-run.mjs','scripts/check-package.mjs']){
    const r=run('--check',f);assert.equal(r.status,0,f+'\n'+r.stderr);
  }
  const rel=await read('tools/release.mjs');
  for(const must of ['KIT_FORBIDDEN',"!== 'dev'",'status','noreply','VERSION','CHANGELOG.md',"'test'","'dev:main'","'tag'"])assert.ok(rel.includes(must),must);
  assert.ok(!rel.includes('FEATURES.json')&&!rel.includes('config.json'));
});
test('바로가기(링크) 폴더에서 실행해도 검사가 글자를 낸다',async t=>{
  const os=await import('node:os');
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'ref-researcher-link-'));
  const link=path.join(dir,'kit');
  try{await fs.symlink(KIT,link,'dir')}catch{t.skip('이 컴퓨터에서는 링크를 만들 수 없음');return}
  const plain=spawnSync(process.execPath,[path.join(link,'scripts/validate-config.mjs'),'--example'],{encoding:'utf8'});
  assert.equal(plain.status,0,plain.stderr);assert.match(plain.stdout,/"valid": true/);
  const flagged=spawnSync(process.execPath,['--preserve-symlinks-main','--preserve-symlinks',path.join(link,'scripts/validate-config.mjs'),'--example'],{encoding:'utf8'});
  assert.equal(flagged.status,0,flagged.stderr);assert.match(flagged.stdout,/"valid": true/);
  await fs.rm(dir,{recursive:true});
});
test('문서가 통일 기준과 같은 말을 한다',async()=>{
  const routine=await read('prompts/RESEARCH_ROUTINE.md');
  assert.match(routine,/조회수가 200,000 이상이거나, 그 크리에이터 최근 약 12개 영상 조회수 중앙값의 5배 이상/);
  assert.match(routine,/하나만 충족하면 1점, 둘 다\(20만 이상이면서 중앙값 5배 이상\) 충족하면 2점/);
  assert.ok(!/minVsMedian.{0,4}1(?!\d)|중앙값×|AND 최근/.test(routine),'옛 조회수 기준 문구가 남아 있음');
  for(const must of ['passport/web/account/info','--preserve-symlinks-main --preserve-symlinks','대시보드 재로그인 필요','run-<오늘 날짜>-workspace.json','정상 완료','부분','차단','review.semanticFit','dedicatedAccount'])
    assert.ok((routine+await read('docs/탐색과_길들이기.md')+await read('docs/오류와_복구.md')).includes(must),must);
  const install=await read('설치.md');
  const order=['## 0. 준비물 점검','## 1. 질문','## 2. 계정 분석 · 방향 확정','## 3. 기둥별 예시와 검색 계획 승인','## 4. 기준 설정','## 5. 대시보드 연결 확인','## 6. 실제 1건 시험','## 7. 첫 전체 회차','## 8. 예약'].map(h=>install.indexOf(h));
  assert.ok(order.every((n,i)=>n>=0&&(i===0||n>order[i-1])),'설치 단계 순서');
  assert.ok(install.indexOf('인스타 / 틱톡')<install.indexOf('내 계정 아이디는?'),'첫 질문은 플랫폼');
  assert.ok((await read('START_PROMPT.md')).includes('설치.md'));
  assert.ok((await read('START_PROMPT.md')).length<4000,'시작 지시문은 짧게');
  const preset=await read('docs/대시보드_연결_통합판.md');
  for(const must of ['GET /api/discoveries?sc=','POST /api/ref-add','"action": "add"','"action": "analyze"','GET /api/state','cardNumbers','"origin": "keyword"','300자','existed','sc_key','sc_credits','대시보드 재로그인 필요'])assert.ok(preset.includes(must),must);
});
test('6.1.0 규칙이 문서에 들어 있고 옛 숫자가 남아 있지 않다',async()=>{
  const {required}=await import('../scripts/check-package.mjs');
  for(const rel of required){
    if(rel.startsWith('tests/')||rel==='CHANGELOG.md'||rel==='docs/검증_결과.md')continue;
    const text=await read(rel);
    assert.ok(!/115분|최대 115|목표일 뿐|3바퀴/.test(text),rel+' 에 옛 숫자·문구');
  }
  const routine=await read('prompts/RESEARCH_ROUTINE.md');
  for(const must of ['리서치용 계정으로 로그인해 주세요','300분, 최대 5시간','selection.perPillarMin','selection.koreanMaxSharePercent','pillarShortfall','search.extraQueries','sync-pillars.mjs','레퍼런싱 포인트','limits.maxPaidAnalyses`(30)','limits.maxAnalyzeAttemptsPerVideo`(3)','시간보다 정확함이 우선','보기 전용 설치','feedStop.reason'])assert.ok(routine.includes(must),must);
  const install=await read('설치.md');
  for(const must of ['"보기만"으로 넘어가지 않는다','리서치용 계정으로 로그인해 달라고 요청한다','끝내 리서치용 계정을 쓰지 않겠다고 할 때만','ratioWarningShown','기둥마다 하루 최소 2개','최대 300분','한 줄로 알리기만 한다','limits.maxPaidAnalyses: 30','apply-preset.mjs'])assert.ok(install.includes(must),must);
  assert.ok(!install.includes('몇 건까지 써도 되나요'),'크레딧 건수 질문이 남아 있음');
  for(const rel of ['docs/탐색과_길들이기.md','docs/오류와_복구.md','docs/검증체크리스트.md','templates/aside-routine.md','skills/reference-researcher/SKILL.md','README.md']){
    const text=await read(rel);
    assert.ok(/리서치용 계정/.test(text),rel+' 리서치용 계정 규칙');
    assert.ok(/2바퀴|바퀴 수/.test(text),rel+' 바퀴 규칙');
  }
  for(const must of ['바퀴','피드 n개 : 검색 n개','바퀴별 적합 비율'])assert.ok((await read('templates/final-report.md')).includes(must),must);
});
test('6.2.0: 대시보드마다 다른 것(cardLabels)과 소식 남기기가 문서에 들어 있다',async()=>{
  const has=async(rel,list)=>{const text=await read(rel);for(const must of list)assert.ok(text.includes(must),rel+' 에 '+must)};
  await has('prompts/RESEARCH_ROUTINE.md',['dashboard.cardLabels','kit.modules.pillars','견본일 수 있다','대시보드에 소식을 남긴다','옛 권장값','"country"','"labeled"']);
 await has('prompts/RESEARCH_ROUTINE.md',['가져다 쓸 만한가','`structure` 대본 구조','taught=1','내 계정에서는','ref_deleted']);
 await has('docs/대시보드_연결_통합판.md',['"grades"','taught=1','ref_deleted','0.30.0']);
  await has('docs/대시보드_연결_통합판.md',['kit.modules','cardLabels','"action": "report"','"source": "레퍼런스 리서처"','"staleAfterHours": 50','"resolve": ["run"]','404 면 인박스가 꺼진 것','설정에 없는 콘텐츠 기둥이에요','"action": "label"','0.25.0']);
  await has('설치.md',['dashboard.cardLabels','["point"]','discovery.seedHandles','docs/실전도구.md','0 이면 한 개도 담지 않는다']);
  await has('docs/오류와_복구.md',['apply-preset.mjs','옛 권장값','limits.maxPaidAnalyses`(권장 30)']);
  await has('docs/대시보드_연결.md',['dashboard.cardLabels']);
  await has('templates/aside-routine.md',['소식']);
  const {required}=await import('../scripts/check-package.mjs');
  for(const rel of required){
    if(rel.startsWith('tests/')||rel==='CHANGELOG.md'||rel==='docs/검증_결과.md')continue;
    assert.ok(!/비율을 지키기 어렵|기본 20\)|검색 몫\(30%\)/.test(await read(rel)),rel+' 에 6.1 문구');
  }
});
test('6.4.0: 기둥별 예시 요청이 설치·시작 지시문·회차·예약 문서에 있고, 부딪치는 옛 규칙이 없다',async()=>{
  const install=await read('설치.md');
  const order=['### 3-1.','### 3-2. 기둥별 예시 요청','### 3-3.','### 3-4. 검색 계획','### 3-5.'].map(h=>install.indexOf(h));
  assert.ok(order.every((n,i)=>n>=0&&(i===0||n>order[i-1])),'예시 요청은 검색 계획보다 먼저');
  assert.match(install,/링크를 \*\*3~5개씩\*\*/);
  assert.match(await read('START_PROMPT.md'),/3~5개씩/);
  for(const rel of ['prompts/RESEARCH_ROUTINE.md','docs/주제적합성_검증.md','templates/aside-routine.md','skills/reference-researcher/SKILL.md'])assert.ok((await read(rel)).includes('discovery.pillarGuides'),rel);
  for(const must of ['fit.closestExample','`waiting`','`declined`'])assert.ok((await read('prompts/RESEARCH_ROUTINE.md')).includes(must),must);
  const {required}=await import('../scripts/check-package.mjs');
  for(const rel of required){
    if(rel.startsWith('tests/')||rel==='CHANGELOG.md')continue;
    assert.ok(!/다른 분야도 본다|한 줄 설명 하나만 기준|이번 달 부족한 기둥/.test(await read(rel)),rel+' 에 옛 규칙');
  }
});
test('"학생" 표현과 옛 설정 이름이 배포 문서에 남아 있지 않다',async()=>{
  const {required}=await import('../scripts/check-package.mjs');
  for(const rel of required){
    if(rel.startsWith('tests/'))continue;
    const text=await read(rel);
    if(rel==='CHANGELOG.md')continue; // 변경 기록은 옛 이름을 설명한다
    assert.ok(!/학생|강사/.test(text),rel+' 에 옛 표현');
    assert.ok(!/student|targetInstagramHandle|reelsTabEnabled|maxUniqueReels/.test(text),rel+' 에 옛 설정 이름');
  }
});
