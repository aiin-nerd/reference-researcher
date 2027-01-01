import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {KIT} from './helpers.mjs';

function pc(){
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'researcher-')),kit=path.join(home,'키트');
  fs.cpSync(KIT,kit,{recursive:true,filter:f=>!/[\\/](\.git|node_modules|analysis|candidates|backups)([\\/]|$)/.test(f)&&!/account\.json/.test(f)&&!/logs[\\/].*\.json$/.test(f)});
  const run=(...a)=>JSON.parse(spawnSync(process.execPath,[path.join(kit,'scripts/after-update.mjs'),...a],{encoding:'utf8',env:{...process.env,HOME:home,USERPROFILE:home}}).stdout);
  return {home,kit,run};
}

test('설치 전 폴더는 실패, 설치한 폴더는 자리를 적고 사이 판의 올리는 법을 차례로 알린다',()=>{
  const p=pc();assert.equal(p.run().ok,false);
  fs.copyFileSync(path.join(p.kit,'config/account.example.json'),path.join(p.kit,'config/account.json'));
  const r=p.run('--from','6.3.0');assert.equal(r.ok,true,r.error);
  assert.match(r.todo[0],/6\.4\.0, 6\.5\.0 판의 "올리는 법"/);assert.ok(r.todo.some(t=>/설정 검사.*통과하지 못했다/.test(t)));
  assert.ok(p.run().todo[0].includes('--from'),'전 판을 모르면 그렇다고 말한다');
  const f=path.join(p.kit,'config/account.json'),c=JSON.parse(fs.readFileSync(f,'utf8'));c.dashboard.preset='standard-kit';fs.writeFileSync(f,JSON.stringify(c));
  const kit=p.run('--from','6.9.1').todo;assert.ok(kit.some(t=>t.includes('sync-dashboard.mjs')&&/\d+\.\d+\.\d+ 이상/.test(t)));assert.ok(kit.some(t=>t.includes('fill-cards.mjs')));
  assert.ok(!p.run('--from','6.6.0').todo.some(t=>t.includes('올리는 법')));
  assert.ok(fs.existsSync(path.join(p.home,'.config/second-brain-tools/reference-researcher.json')));
  fs.rmSync(path.join(p.kit,'prompts/RESEARCH_ROUTINE.md'));assert.match(p.run().error,/파일 점검 실패/);
});

test('회차가 도는 중이면 바쁘다고 한다. 오래 멈춘 기록과 끝난 회차는 아니다',()=>{
  const p=pc(),f=path.join(p.kit,'logs/run-2026-12-30-workspace.json');assert.equal(p.run('--busy').busy,false);
  fs.writeFileSync(f,'{"status":"in-progress"}');assert.equal(p.run('--busy').busy,true);
  const old=new Date(Date.now()-7*3600e3);fs.utimesSync(f,old,old);assert.equal(p.run('--busy').busy,false);
  fs.writeFileSync(f,'{"status":"completed"}');assert.equal(p.run('--busy').busy,false);
});
