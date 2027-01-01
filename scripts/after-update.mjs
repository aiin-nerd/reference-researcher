#!/usr/bin/env node
// 새 판을 받은 뒤 할 일 — 파일을 점검하고, 대시보드에 맞추기와 예전 카드 채우기를 알려 주고, 사이의 판마다 "올리는 법"을 뽑아 주고, 이 폴더의 자리를 이 PC 에 적어 둔다.
// 세컨드브레인 관리자가 "받기" 뒤에 부르고, 설치할 때도 한 번 돌린다. 결과는 JSON 한 줄이다. 내 설정은 바꾸지 않고, 사이트에는 아무것도 쓰지 않는다.
//
//   node scripts/after-update.mjs [--from 6.6.0]
//   node scripts/after-update.mjs --busy     지금 회차가 도는 중인지
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {isStandardKit} from './validate-config.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const home=process.env.HOME&&process.platform!=='win32'?process.env.HOME:(process.env.USERPROFILE||os.homedir());
const read=f=>{try{return fs.readFileSync(f,'utf8')}catch{return ''}};
const say=o=>{console.log(JSON.stringify(o));process.exit(o.ok?0:1)};
const num=v=>String(v).split('.').map(Number);
const newer=(a,b)=>{const x=num(a),y=num(b);for(let i=0;i<3;i++)if(x[i]!==y[i])return x[i]>y[i];return false};

// 진행 파일이 6시간 안에 움직였고 아직 끝나지 않았으면 도는 중이다(회차는 길어야 5시간)
function busy(){
 let names=[];try{names=fs.readdirSync(path.join(root,'logs'))}catch{}
 return names.filter(n=>/^run-.*-workspace\.json$/.test(n)).some(n=>{
  const f=path.join(root,'logs',n);
  try{return Date.now()-fs.statSync(f).mtimeMs<6*3600e3&&JSON.parse(read(f)).status==='in-progress'}catch{return false}
 });
}
if(process.argv.includes('--busy'))say({ok:true,busy:busy()});
const run=(script,...args)=>spawnSync(process.execPath,[...process.execArgv,path.join(root,'scripts',script),...args],{cwd:root,encoding:'utf8'});
try{
 if(!fs.existsSync(path.join(root,'config/account.json')))throw Error('config/account.json 이 없다. 아직 설치하지 않은 폴더다');
 const pkg=run('check-package.mjs');
 if(pkg.status!==0||!String(pkg.stdout).includes('"valid": true'))throw Error('받은 파일 점검 실패: '+String(pkg.stderr||'아무 말도 없음').trim().slice(0,300));
 const config=JSON.parse(read(path.join(root,'config/account.json')).replace(/^\uFEFF/,''));
 const todo=[],i=process.argv.indexOf('--from'),from=i>0?process.argv[i+1]:'';
 if(/^\d+\.\d+\.\d+$/.test(from)){
  const steps=read(path.join(root,'CHANGELOG.md')).split(/^## /m).slice(1).filter(s=>newer(s.split(/\s/)[0],from)&&s.includes('올리는 법')).map(s=>s.split(/\s/)[0]).reverse();
  if(steps.length)todo.push(`${path.join(root,'CHANGELOG.md')} 에서 ${steps.join(', ')} 판의 "올리는 법"을 이 순서대로 한다. 사용자가 따로 정해 둔 값은 묻고 바꾼다.`);
 }else todo.push('전 판 번호를 몰라 "올리는 법"을 고르지 못했다. 알면 --from <전 판> 을 붙여 다시 돌린다. 새로 설치하는 중이면 넘어간다.');
 if(isStandardKit(config)){
  const need=JSON.parse(read(path.join(root,'새소식.json'))||'{}').versions?.[0]?.dashboard;
  todo.push(`로그인된 대시보드 탭에서 GET /api/state 의 kit.version 이 ${need} 이상인지 본다. 낮으면 사용자에게 "대시보드를 먼저 업데이트해 주세요"라고 알린다. 이어서 prompts/RESEARCH_ROUTINE.md 0절 5번대로 node scripts/sync-dashboard.mjs 를 돌려 카드에 저장하는 칸(기둥·포인트·채점)을 맞춘다.`);
  todo.push('같은 문서 8절 9번대로 node scripts/fill-cards.mjs 로 예전에 담은 카드의 빈칸을 남은 것이 0이 될 때까지 채운다. 레퍼런스 모음의 기둥 단추와 레퍼런싱 요소에 그 카드들이 나오는지 화면에서 확인한다. 크레딧은 들지 않고, 이미 적힌 것은 고치지 않는다.');
 }
 const conf=run('validate-config.mjs','--ready');
 if(conf.status!==0)todo.push('설정 검사(node scripts/validate-config.mjs --ready)가 아직 통과하지 못했다. 통과할 때까지 회차는 시작하자마자 멈춘다. 까닭: '+String(conf.stderr||conf.stdout||'아무 말도 없음').trim().replace(/\s*\n\s*/g,' / ').slice(0,500));
 // Aside 에 넣어 둔 스킬 — 이 폴더를 가리키는 것만 새 것으로 바꾼다
 const base=path.join(home,'.aside','u');let users=[];try{users=fs.readdirSync(base)}catch{}
 for(const u of users){
  const dir=path.join(base,u,'skills','user','reference-researcher');
  if(read(path.join(dir,'package-location.json')).replaceAll('\\\\','/').includes(root.replaceAll('\\','/')))fs.copyFileSync(path.join(root,'skills/reference-researcher/SKILL.md'),path.join(dir,'SKILL.md'));
 }
 const reg=path.join(home,'.config','second-brain-tools');fs.mkdirSync(reg,{recursive:true});
 fs.writeFileSync(path.join(reg,'reference-researcher.json'),JSON.stringify({path:root})+'\n');
 say({ok:true,version:read(path.join(root,'VERSION')).trim(),todo});
}catch(e){say({ok:false,error:e.message})}
