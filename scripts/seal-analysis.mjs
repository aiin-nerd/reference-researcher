// 사용자가 방향과 검색 계획을 확인한 뒤에만 실행한다. 분석 파일과 검색 계획의 해시를 설정에 적어, 나중에 바뀌면 검사가 알아채게 한다.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {digest,validateEvidence,validatePlan} from './validate-evidence.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
try{
 const file=path.join(root,'config/account.json');
 const raw=await fs.readFile(file,'utf8');const c=JSON.parse(raw.replace(/^\uFEFF/,''));
 if(c.account?.profileConfirmed!==true||!c.account?.strategy?.confirmedAt||!c.discovery?.planConfirmedAt)throw Error('사용자가 방향과 검색 계획을 확인한 뒤에만 실행한다');
 c.account.accountAnalysis.reportSHA256=digest(await fs.readFile(path.join(root,'analysis/account-profile.md')));
 c.account.accountAnalysis.observationsSHA256=digest(await fs.readFile(path.join(root,'analysis/account-observations.json')));
 c.discovery.planSHA256=digest(c.discovery.searchPlan);
 // 대시보드 쓰기 설정 전에도 분석은 고정할 수 있다. 여기서는 근거와 계획만 본다.
 // 탐색·등록 전에는 validate-config 전체 검사가 따로 필요하다.
 const evidenceErrors=await validateEvidence(c,root);
 const own=validatePlan(c);
 if(evidenceErrors.length||own.length)throw Error([...own,...evidenceErrors].join('\n'));
 await fs.mkdir(path.join(root,'backups'),{recursive:true});
 await fs.writeFile(path.join(root,'backups',`account-before-seal-${Date.now()}.json`),raw,{flag:'wx'});
 const temp=file+'.'+randomUUID()+'.tmp';
 try{await fs.writeFile(temp,JSON.stringify(c,null,2)+'\n',{flag:'wx'});await fs.rename(temp,file)}
 finally{await fs.unlink(temp).catch(e=>{if(e.code!=='ENOENT')throw e})}
 console.log('분석 파일/계획 해시 저장. 사용자 확인이 사실인지, 실제 연결·등록·예약은 따로 확인해야 합니다.');
}catch(e){console.error(e.message);process.exitCode=1}
