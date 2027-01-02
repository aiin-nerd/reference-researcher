#!/usr/bin/env node
// 새 판을 받은 뒤 한 번 돌린다(설치할 때도 한 번). 파일을 점검하고, 6판 설정이면 7판으로 옮기고, 이어서 할 일을 알려 준다.
// 세컨드브레인 관리자가 "받기" 뒤에 부른다. 결과는 JSON 한 줄이다. 사이트에는 아무것도 쓰지 않는다.
//   node scripts/after-update.mjs [--from 6.12.1]
//   node scripts/after-update.mjs --busy     지금 회차가 도는 중인지
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
import {spawnSync} from 'node:child_process'; import {fileURLToPath} from 'node:url';
import {validateConfig,readJson} from './validate-config.mjs'; import {migrate,staysOn6} from './migrate-config.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'), at=(...a)=>path.join(root,...a);
const home=process.env.HOME&&process.platform!=='win32'?process.env.HOME:(process.env.USERPROFILE||os.homedir());
const read=f=>{try{return fs.readFileSync(f,'utf8')}catch{return ''}};
const say=o=>{console.log(JSON.stringify(o));process.exit(o.ok?0:1)};
const num=v=>String(v).split('.').map(Number), newer=(a,b)=>{const x=num(a),y=num(b);for(let i=0;i<3;i++)if(x[i]!==y[i])return x[i]>y[i];return false};
// 잠금이 있고 마감에서 30분이 지나지 않았으면 도는 중이다. 6판 회차는 진행 파일로 본다
function busy(){
 try{if(Date.now()<Date.parse(readJson(at('logs/run.lock/owner.json')).deadline)+30*60e3)return true}catch{}
 let names=[];try{names=fs.readdirSync(at('logs'))}catch{}
 return names.filter(n=>/^run-.*-workspace\.json$/.test(n)).some(n=>{try{return Date.now()-fs.statSync(at('logs',n)).mtimeMs<6*3600e3&&readJson(at('logs',n)).status==='in-progress'}catch{return false}});
}
if(process.argv.includes('--busy'))say({ok:true,busy:busy()});
try{
 const file=at('config/account.json'); if(!fs.existsSync(file))throw Error('config/account.json 이 없다. 아직 설치하지 않은 폴더다');
 const pkg=spawnSync(process.execPath,[...process.execArgv,at('scripts/check-package.mjs')],{cwd:root,encoding:'utf8'});
 if(pkg.status!==0||!String(pkg.stdout).includes('"valid":true'))throw Error('받은 파일 점검 실패: '+String(pkg.stderr||'아무 말도 없음').trim().slice(0,300));
 const i=process.argv.indexOf('--from'), from=i>0?process.argv[i+1]:'', todo=[];
 let c=readJson(file), moved=false;
 if(c.schemaVersion===6){
  const why=staysOn6(c);
  if(why)throw Error('7판은 인스타그램 전용이다('+why+'). 쓰던 판에 머문다: git fetch origin v6:v6 && git switch v6 을 하고 그 판의 node scripts/after-update.mjs 를 돌린다. 설정과 예약은 그대로 두면 된다');
  const standard=c.dashboard?.preset==='standard-kit'?'':'로그인된 대시보드 탭의 GET /api/state 에 kit.version 이 있는지 본다. 없으면 통합판이 아니라 이 판을 쓸 수 없다. backups 의 설정을 config/account.json 으로 되돌리고 git fetch origin v6:v6 && git switch v6 을 한다.';
  const next=migrate(c); fs.mkdirSync(at('backups'),{recursive:true}); fs.copyFileSync(file,at('backups','account-6판-'+Date.now()+'.json'));
  fs.writeFileSync(file,JSON.stringify(next,null,2)+'\n'); if(fs.existsSync(at('logs/runs.md')))fs.renameSync(at('logs/runs.md'),at('logs/runs-6판.md')); // 기준이 달라 회차에서는 읽지 않는다
  c=next; moved=true;
  if(standard)todo.push(standard);
  todo.push('옮긴 기둥마다 이름, 보는 이유(why), 예시 수를 한 줄씩 사용자에게 보여 준다. 대시보드 설정 탭의 기둥 이름과 글자까지 같은지 본다. 틀린 것만 고친다.');
 }
 const v=validateConfig(c); v.errors.forEach(x=>todo.push('설정을 고친다: '+x)); v.warnings.forEach(x=>todo.push(x));
 const need=(()=>{try{return readJson(at('새소식.json')).versions[0].dashboard}catch{return null}})();
 if(need)todo.push('로그인된 대시보드 탭에서 GET /api/state 의 kit.version 이 '+need+' 이상인지 본다. 낮으면 사용자에게 대시보드를 먼저 업데이트해 달라고 한다.');
 if(moved||(from&&!newer(from,'6.99.99')))todo.push('예약 지시문과 모델을 templates/aside-routine.md 대로 바꾼다. 예약은 새로 만들지 않고 일정은 그대로 둔다. 모델은 고를 수 있는 가장 새 Claude Opus 다. 바꾼 뒤 다시 조회해 확인한다. 고칠 수 없으면 사용자에게 예약 화면에서 바꿔 달라고 하고 넣을 글과 모델 이름을 준다.','설치.md 6절 3번대로 Aside 의 자동 메모리를 끄자고 권한다. 이미 꺼져 있으면 넘어간다.','이 예약의 전용 기억을 비운다. REPL 에서 aside.routines.get(operation.routineId).metadata.memoryPath 로 파일을 찾아, 제목 줄 말고 적힌 것이 있으면 backups/ 에 사본을 두고 제목 줄만 남긴다. 옛 기준이 적혀 있으면 새 판이 그쪽으로 끌린다.','docs/오류와_복구.md 의 "예전 카드 빈칸 채우기"를 left 가 0이 될 때까지 한다.');
 if(/^\d+\.\d+\.\d+$/.test(from)){const steps=read(at('CHANGELOG.md')).split(/^## /m).slice(1).filter(s=>newer(s.split(/\s/)[0],from)&&newer(s.split(/\s/)[0],'7.0.0')&&s.includes('올리는 법')).map(s=>s.split(/\s/)[0]).reverse();if(steps.length)todo.push('CHANGELOG.md 에서 '+steps.join(', ')+' 의 "올리는 법"을 이 순서대로 한다.')}
 // Aside 에 넣어 둔 스킬: 이 폴더를 가리키는 것만 새 것으로 바꾼다
 const base=path.join(home,'.aside','u');let users=[];try{users=fs.readdirSync(base)}catch{}
 for(const u of users){const dir=path.join(base,u,'skills','user','reference-researcher');if(read(path.join(dir,'package-location.json')).replaceAll('\\\\','/').includes(root.replaceAll('\\','/')))fs.copyFileSync(at('skills/reference-researcher/SKILL.md'),path.join(dir,'SKILL.md'))}
 const reg=path.join(home,'.config','second-brain-tools');fs.mkdirSync(reg,{recursive:true});
 fs.writeFileSync(path.join(reg,'reference-researcher.json'),JSON.stringify({path:root})+'\n');
 say({ok:true,version:read(at('VERSION')).trim(),moved,pillars:c.pillars.map(p=>p.name+' (예시 '+(p.examples?.length??0)+', 검색어 '+(p.queries?.length??0)+')'),todo});
}catch(e){say({ok:false,error:e.message})}
