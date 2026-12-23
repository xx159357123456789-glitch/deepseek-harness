import {build} from 'esbuild'
import {cp,writeFile} from 'node:fs/promises'
import {isBuiltin} from 'node:module'
const result=await build({entryPoints:['taolu/index.mjs'],outfile:'dist/taolu/index.js',format:'esm',platform:'node',target:'node24',bundle:true,packages:'external',metafile:true})
const imports=result.metafile.outputs['dist/taolu/index.js'].imports.map(i=>i.path)
for(const name of imports){
  if(!isBuiltin(name)&&!['@earendil-works/pi-agent-core','@earendil-works/pi-ai','ws','zod','read-excel-file/node','fast-xml-parser','@earendil-works/pi-ai/api/openai-completions'].includes(name))throw Error(name)
  await import(name)
}
for(const file of ['assets','formal','pi.mjs','taolu/index.html','taolu/workbench.mjs'])await cp(file,'dist/'+file,{recursive:true,filter:path=>!path.includes('__pycache__')})
await writeFile('dist/build.json',JSON.stringify({imports}))
console.log(JSON.stringify({imports}))
