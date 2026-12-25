import {python,mkdtemp} from './scratch.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {spawn,execFileSync} from 'node:child_process'
import {readFile,writeFile,rm} from 'node:fs/promises'
import {existsSync} from 'node:fs'
import {once} from 'node:events'
import net from 'node:net'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'

const here=dirname(fileURLToPath(import.meta.url))
const engine=resolve(here,'formal/engine/memory_migration.py')
const assets=resolve(here,'assets')
const tool=(args,env={})=>execFileSync(python,[engine,...args],{encoding:'utf8',env:{...process.env,...env}})
const toolFails=(args,env={})=>{
  try{tool(args,env)}catch(error){return String(error.stderr||error.message)}
  return null
}
async function withStub(store,port=0,fn){
  const child=spawn(python,[engine,'serve-stub','--port',String(port),'--store',store],{stdio:['ignore','pipe','pipe']})
  try{
    const [line]=await once(child.stdout,'data',{signal:AbortSignal.timeout(15000)})
    const match=/STUB_PORT=(\d+)/.exec(String(line))
    assert.ok(match,'stub did not report a port')
    return await fn(Number(match[1]))
  }finally{
    child.kill()
    await once(child.exit,'exit').catch(()=>{})
  }
}
function packageFor(root){
  const rows=[
    {kind:'method',asset_id:'migrate-fix-method-a',title:'固定测试方法甲',scope:'方案答疑通用',conditions:'',content:'先按列点提取再逐条核对，这是固定测试方法甲的正文。',source:{origin:'synthetic-fixtures'}},
    {kind:'method',asset_id:'migrate-fix-method-b',title:'固定测试方法乙',scope:'方案答疑通用',conditions:'',content:'质疑先核依据再表态，这是固定测试方法乙的正文。',source:{origin:'synthetic-fixtures'}},
    {kind:'knowledge',asset_id:'migrate-fix-knowledge-a',title:'固定测试知识',scope:'业务口径',conditions:'',content:'测试知识正文：分析量按约定登记。',source:{origin:'synthetic-fixtures'}},
    {kind:'experience',asset_id:'migrate-fix-exp-a',hindsight_bank:'onboarding-project-fixaaaaaaaaaaaaaaaa',entries:[{memory_id:'11111111-1111-4111-8111-111111111111',content:'固定测试经历一：迁移验证独特口径XYZ只用于本测试。'}]},
    {kind:'experience',asset_id:'migrate-fix-exp-b',hindsight_bank:'onboarding-project-fixbbbbbbbbbbbbbbbb',entries:[{memory_id:'22222222-2222-4222-8222-222222222222',content:'固定测试经历二：替换前先征得同意。'}]}
  ]
  return writeFile(resolve(root,'package.jsonl'),rows.map(row=>JSON.stringify(row)).join('\n')+'\n','utf8')
}

test('migration writes banks and assets and repeats with zero new writes',async t=>{
  const root=resolve(await mkdtemp())
  t.after(()=>rm(root,{recursive:true,force:true}))
  await packageFor(root)
  await withStub(resolve(root,'stub'),0,async port=>{
    const base=`http://127.0.0.1:${port}`
    const args=['migrate','--package',resolve(root,'package.jsonl'),'--data-dir',resolve(root,'data'),'--user-id','alice','--base',base]
    const first=JSON.parse(tool(args))
    assert.equal(first.applied_experiences,2)
    assert.equal(first.applied_assets,3)
    assert.equal(first.skipped_existing,0)
    assert.equal(first.run_dir,resolve(root,'data',createHash('sha256').update('alice').digest('hex')))
    const manifestPath=resolve(first.run_dir,'role-assets.json')
    const manifest=JSON.parse(await readFile(manifestPath,'utf8'))
    assert.equal(manifest.records.length,5)
    const method=manifest.records.find(row=>row.id==='migrate-fix-method-a')
    assert.equal(method.file,'skills/migrate-fix-method-a/SKILL.md')
    const methodBody=await readFile(resolve(first.run_dir,method.file),'utf8')
    assert.match(methodBody,/^# 固定测试方法甲\r?\n/)
    const experience=manifest.records.find(row=>row.id==='migrate-fix-exp-a')
    assert.equal(experience.kind,'experience')
    assert.equal(experience.hindsight_bank,'onboarding-project-fixaaaaaaaaaaaaaaaa')
    assert.equal(experience.active,true)
    assert.ok(!manifest.records.some(row=>row.id==='style'))
    const changes=await readFile(resolve(first.run_dir,'role-changes.jsonl'),'utf8')
    assert.equal(changes.trim().split('\n').length,1)
    const before=await readFile(manifestPath,'utf8')
    const second=JSON.parse(tool(args))
    assert.equal(second.applied_experiences,0)
    assert.equal(second.applied_assets,0)
    assert.equal(second.skipped_existing,5)
    assert.equal(await readFile(manifestPath,'utf8'),before)
    assert.equal((await readFile(resolve(first.run_dir,'role-changes.jsonl'),'utf8')),changes)
    const report=JSON.parse(tool(['count','--base',base]))
    assert.equal(report.total_banks,2)
    assert.deepEqual(report.banks.map(row=>row.valid_memories).sort(),[1,1])
  })
})

test('migration refuses packages with local paths, accounts, or credential text',async t=>{
  const root=resolve(await mkdtemp())
  t.after(()=>rm(root,{recursive:true,force:true}))
  await withStub(resolve(root,'stub'),0,async port=>{
    const base=`http://127.0.0.1:${port}`
    const digest=createHash('sha256').update('alice').digest('hex')
    for(const content of ['路径见 C:\\Users\\admin\\notes','联系 xiaozhan 处理','配置里 app_token=abcdef']){
      const row={kind:'method',asset_id:'migrate-leaky',title:'泄漏样本',scope:'范围',conditions:'',content}
      await writeFile(resolve(root,'leak.jsonl'),JSON.stringify(row)+'\n','utf8')
      const message=toolFails(['migrate','--package',resolve(root,'leak.jsonl'),'--data-dir',resolve(root,'data'),'--user-id','alice','--base',base])
      assert.ok(message,'leaky package must be rejected')
      assert.ok(!existsSync(resolve(root,'data',digest)),'migrate must not create the run directory for rejected packages')
    }
  })
})

test('bank routing matches the memory reader scope derivation',()=>{
  const probe=execFileSync(python,['-c',[
    "import importlib.util,sys",
    `spec=importlib.util.spec_from_file_location('memory_reader',r'${resolve(assets,'memory-reader/memory_reader.py')}')`,
    "reader=importlib.util.module_from_spec(spec);spec.loader.exec_module(reader)",
    `sys.path.insert(0,r'${dirname(engine)}')`,
    "import memory_migration",
    "for bank in ['方案答疑通用带教','onboarding-project-872179289ae3a876']:",
    "    _,_,bank_id,_=reader._scope('教你：【项目：'+bank+'】正文','教你：')",
    "    assert bank_id==memory_migration.bank_id_for(bank),(bank,bank_id)",
    "print('routing-ok')"
  ].join('\n')],{encoding:'utf8'})
  assert.match(probe,/routing-ok/)
})

test('candidate run_turn recalls migrated experiences through the real reader',async t=>{
  const probe=net.createConnection({host:'127.0.0.1',port:18889})
  const busy=await new Promise(resolvePromise=>{probe.on('error',()=>resolvePromise(false));probe.on('connect',()=>{probe.destroy();resolvePromise(true)})})
  assert.ok(!busy,'127.0.0.1:18889 已被占用：候选引擎固定要求该端口运行替身，请先停用本机答疑栈再跑本测试')
  const root=resolve(await mkdtemp())
  t.after(()=>rm(root,{recursive:true,force:true}))
  await packageFor(root)
  const env={TEAM_ENGINE_DATA_DIR:resolve(root,'data'),TEAM_HINDSIGHT_BASE_URL:'http://127.0.0.1:18889',HINDSIGHT_BASE_URL:'http://127.0.0.1:18889',NO_PROXY:'localhost,127.0.0.1',no_proxy:'localhost,127.0.0.1',TEAM_MEMORY_READER_DIR:resolve(assets,'memory-reader'),TEAM_ROLE_ASSETS_DIR:resolve(assets,'qa-role'),TEAM_SUPPORT_SKILLS_DIR:resolve(assets,'support-skills')}
  await withStub(resolve(root,'stub'),18889,async()=>{
    const args=['migrate','--package',resolve(root,'package.jsonl'),'--data-dir',resolve(root,'data'),'--user-id','alice','--base','http://127.0.0.1:18889']
    tool(args)
    const verdict=JSON.parse(tool(['verify','--user-id','alice','--query','迁移验证独特口径XYZ怎么用','--expect','迁移验证独特口径XYZ','--use-asset-id','migrate-fix-method-a','--question','这个口径在答疑里怎么用'],env))
    assert.equal(verdict.passed,true,JSON.stringify(verdict))
    assert.ok(verdict.recall_results>=1)
    assert.ok(verdict.loaded_assets.some(row=>row.id==='migrate-fix-method-a'&&row.kind==='method'))
    const bob=JSON.parse(tool(['verify','--user-id','bob','--query','迁移验证独特口径XYZ怎么用','--expect-zero','--question','这个口径在答疑里怎么用'],env))
    assert.equal(bob.passed,true,JSON.stringify(bob))
    const digest=createHash('sha256').update('alice').digest('hex')
    const runDir=resolve(root,'data',digest)
    const manifest=JSON.parse(await readFile(resolve(runDir,'role-assets.json'),'utf8'))
    assert.equal(manifest.records.length,6)
    assert.ok(manifest.records.some(row=>row.id==='style'&&row.active===true))
    const rerun=JSON.parse(tool(args))
    assert.equal(rerun.applied_experiences,0)
    assert.equal(rerun.applied_assets,0)
    assert.equal(rerun.skipped_existing,5)
    assert.equal(rerun.records,6)
    const after=JSON.parse(await readFile(resolve(runDir,'role-assets.json'),'utf8'))
    assert.ok(after.records.some(row=>row.id==='style'))
    assert.equal(after.records.length,6)
  })
})
