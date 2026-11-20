import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {validateEvidence,validatePlan,digest} from '../scripts/validate-evidence.mjs';
import {parsePostUrl,profileUrlMatches,isPlatformUrl,SURFACES} from '../scripts/platform.mjs';
import {sealed,makeConfig} from './helpers.mjs';

const has=(errors,re)=>assert.ok(errors.some(x=>re.test(x)),'기대한 오류가 없음: '+re+'\n받은 오류: '+errors.join(' | '));

test('분석 파일이 설정과 맞물리면 통과 — 두 플랫폼',async()=>{
  for(const p of ['instagram','tiktok']){const {c,root}=await sealed(p);assert.deepEqual(await validateEvidence(c,root),[],p);await fs.rm(root,{recursive:true})}
});
test('분석 파일이 확정 뒤에 바뀌면 걸린다',async()=>{
  const {c,root}=await sealed('tiktok');
  await fs.appendFile(path.join(root,'analysis/account-profile.md'),'\n몰래 고침');
  has(await validateEvidence(c,root),/확정 후 변경됨/);await fs.rm(root,{recursive:true});
});
test('분석 파일이 없으면 걸린다',async()=>{
  const {c,root}=await sealed('instagram');await fs.rm(path.join(root,'analysis'),{recursive:true});
  has(await validateEvidence(c,root),/읽기 실패/);await fs.rm(root,{recursive:true});
});
test('관찰 파일의 플랫폼·계정이 설정과 다르면 걸린다',async()=>{
  const {c,root}=await sealed('instagram');
  const file=path.join(root,'analysis/account-observations.json');
  const o=JSON.parse(await fs.readFile(file,'utf8'));o.platform='tiktok';
  const raw=JSON.stringify(o);await fs.writeFile(file,raw);c.account.accountAnalysis.observationsSHA256=digest(Buffer.from(raw));
  has(await validateEvidence(c,root),/플랫폼\/계정\/대시보드\/전략 불일치/);await fs.rm(root,{recursive:true});
});
test('틱톡은 재생목록, 인스타그램은 하이라이트를 봐야 한다',async()=>{
  assert.deepEqual(SURFACES,{instagram:['profile','highlights','pinned'],tiktok:['profile','playlists','pinned']});
  const {c,root}=await sealed('tiktok');
  const file=path.join(root,'analysis/account-observations.json');
  const o=JSON.parse(await fs.readFile(file,'utf8'));delete o.surfaces.playlists;
  const raw=JSON.stringify(o);await fs.writeFile(file,raw);c.account.accountAnalysis.observationsSHA256=digest(Buffer.from(raw));
  has(await validateEvidence(c,root),/계정 화면 관찰 누락: playlists/);await fs.rm(root,{recursive:true});
});
test('검색 계획: 확인 뒤 바뀌면 걸리고, 검색어에는 승인 낱말이 들어 있어야 한다',async()=>{
  const c=await makeConfig();assert.deepEqual(validatePlan(c),[]);
  c.discovery.searchPlan[0].query='15분 저녁 집밥 레시피';has(validatePlan(c),/확인 뒤 바뀌었거나/);
  const d=await makeConfig();d.discovery.searchPlan[1].anchorTerms=['마트'];d.discovery.planSHA256=digest(d.discovery.searchPlan);has(validatePlan(d),/검색어에 승인 주제 앵커 없음/);
  const e=await makeConfig();e.discovery.mode='approved-plan-first';has(validatePlan(e),/feed-then-approved-search/);
});
test('주소 모양 — 게시물·프로필',()=>{
  assert.deepEqual(parsePostUrl('instagram','https://www.instagram.com/reel/EXAMPLE1234/'),{id:'EXAMPLE1234',handle:null,kind:'video'});
  assert.equal(parsePostUrl('instagram','https://www.instagram.com/p/EXAMPLE1234/').kind,'post');
  assert.deepEqual(parsePostUrl('tiktok','https://www.tiktok.com/@example.creator/video/7300000000000000999'),{id:'7300000000000000999',handle:'example.creator',kind:'video'});
  assert.equal(parsePostUrl('tiktok','https://www.tiktok.com/@example.creator/photo/7300000000000000999').kind,'post');
  for(const bad of ['http://www.tiktok.com/@a/video/7300000000000000999','https://www.tiktok.com/@a/video/7300000000000000999?lang=ko','https://vm.tiktok.com/ZSAMPLE/','https://www.tiktok.com/@a/video/abc','https://example.invalid/@a/video/7300000000000000999'])assert.equal(parsePostUrl('tiktok',bad),null,bad);
  assert.equal(parsePostUrl('instagram','https://www.tiktok.com/@a/video/7300000000000000999'),null);
  assert.ok(profileUrlMatches('tiktok','https://www.tiktok.com/@My.Sample','my.sample'));
  assert.ok(profileUrlMatches('instagram','https://www.instagram.com/my.sample/','My.Sample'));
  assert.ok(!profileUrlMatches('tiktok','https://www.tiktok.com/my.sample','my.sample'));
  assert.ok(!profileUrlMatches('instagram','https://www.instagram.com/other/','my.sample'));
  assert.ok(!isPlatformUrl('instagram','https://user:pw'+'@'+'www.instagram.com/my.sample/'));
});
