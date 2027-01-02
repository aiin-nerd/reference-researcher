import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import {spawnSync} from 'node:child_process'; import {fileURLToPath} from 'node:url'; import {required} from '../scripts/check-package.mjs'; import {v6} from './fixtures.mjs';
const KIT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
function customer(config){
 const base=fs.mkdtempSync(path.join(os.tmpdir(),'rr7-')), dir=path.join(base,'kit'), home=path.join(base,'home');fs.mkdirSync(home);
 for(const f of required){fs.mkdirSync(path.dirname(path.join(dir,f)),{recursive:true});fs.copyFileSync(path.join(KIT,f),path.join(dir,f))}
 fs.writeFileSync(path.join(dir,'config/account.json'),JSON.stringify(config));
 const run=(...a)=>{const r=spawnSync(process.execPath,[path.join(dir,'scripts/after-update.mjs'),...a],{encoding:'utf8',env:{...process.env,HOME:home,USERPROFILE:home}});return JSON.parse(r.stdout)};
 return {dir,home,run,cfg:()=>JSON.parse(fs.readFileSync(path.join(dir,'config/account.json'),'utf8'))};
}
test('6판 고객이 받으면 설정이 옮겨지고, 옛 설정과 기록이 남고, 할 일이 나온다',()=>{
 const c=customer(v6());fs.writeFileSync(path.join(c.dir,'logs/runs.md'),'옛 기록');
 const r=c.run('--from','6.12.1');assert.equal(r.ok,true,r.error);assert.equal(r.moved,true);assert.equal(c.cfg().schemaVersion,7);
 assert.equal(fs.readFileSync(path.join(c.dir,'logs/runs-6판.md'),'utf8'),'옛 기록');
 assert.equal(JSON.parse(fs.readFileSync(path.join(c.dir,'backups',fs.readdirSync(path.join(c.dir,'backups'))[0]),'utf8')).schemaVersion,6);
 const t=r.todo.join('\n');for(const k of ['보는 이유','N1~N7','"장보기" 예시','Opus','빈칸 채우기','kit.version'])assert.ok(t.includes(k),k);
 assert.ok(JSON.parse(fs.readFileSync(path.join(c.home,'.config/second-brain-tools/reference-researcher.json'),'utf8')).path.endsWith('kit'));
 const again=c.run('--from','7.0.0');assert.equal(again.moved,false);assert.ok(!again.todo.join('\n').includes('Opus'));
});
test('틱톡 고객의 설정은 건드리지 않고 머무는 방법을 알려 준다',()=>{
 const o=v6();o.platform='tiktok';const c=customer(o), r=c.run('--from','6.12.1');assert.equal(r.ok,false);assert.match(r.error,/v6/);assert.equal(c.cfg().schemaVersion,6);
});
test('통합판 표시가 없으면 먼저 확인하게 한다',()=>{const o=v6();o.dashboard.preset='';assert.match(customer(o).run().todo[0],/통합판/)});
test('회차가 도는 중인지 안다',()=>{
 const c=customer(v6());assert.equal(c.run('--busy').busy,false);
 const w=path.join(c.dir,'logs/run-2027-01-02-workspace.json');fs.writeFileSync(w,'{"status":"in-progress"}');assert.equal(c.run('--busy').busy,true);fs.rmSync(w);
 fs.mkdirSync(path.join(c.dir,'logs/run.lock'));const own=path.join(c.dir,'logs/run.lock/owner.json');
 fs.writeFileSync(own,JSON.stringify({deadline:new Date(Date.now()+3600e3)}));assert.equal(c.run('--busy').busy,true);
 fs.writeFileSync(own,JSON.stringify({deadline:new Date(Date.now()-3600e3)}));assert.equal(c.run('--busy').busy,false);
});
