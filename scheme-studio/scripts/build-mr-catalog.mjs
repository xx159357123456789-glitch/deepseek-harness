import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const text=v=>v == null ? '' : String(v).trim();
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');

/** Normalize public workbook rows without inventing missing metadata; UKB sex/file identify strata. */
export function normalizeRows(source, rows) {
  const records=[], identities=new Map(), keys=new Set();
  let invalidId=0, exactDuplicates=0;
  const missing={trait:0,population:0,sex:0,cases:0,controls:0};
  for(const [index,r] of rows.entries()) {
    const id=text(source==='ebi'?r.accessionId:source==='ukb'?r['Phenotype Code']:r.phenocode);
    if(!id || /^(?:N\/?A|null|undefined)$/i.test(id)){invalidId++;continue;}
    const sex=source==='ukb'?text(r.Sex):'';
    const file=source==='ukb'?text(r.File):'';
    const key=[source,id,sex,file].map(encodeURIComponent).join(':');
    if(keys.has(key)){exactDuplicates++;continue;}
    keys.add(key);
    const record={key,source,id,trait:text(source==='ebi'?r.reportedTrait:source==='ukb'?r['Phenotype Description']:r.phenotype),population:source==='ebi'?text(r.discoverySampleAncestry):'',sex,cases:source==='finngen'&&r.num_cases!==''&&r.num_cases!=null?Number(r.num_cases):null,controls:source==='finngen'&&r.num_controls!==''&&r.num_controls!=null?Number(r.num_controls):null,sourceRow:Number.isInteger(r.__rowNum__)?r.__rowNum__+1:index+2};
    if(file)record.stratumFile=file;
    if(source==='ebi' && r.publicationDate){
      const value=r.publicationDate;
      const year=typeof value==='number'?new Date(Date.UTC(1899,11,30)+value*86400000).getUTCFullYear():Number(/^(\d{4})/.exec(text(value))?.[1]);
      if(year>=1900&&year<=2100)record.year=year;
    }
    for(const field of Object.keys(missing))if(record[field]===''||record[field]==null)missing[field]++;
    identities.set(id,(identities.get(id)||0)+1);
    records.push(record);
  }
  return {records,report:{inputRows:rows.length,invalidId,exactDuplicates,validRecords:records.length,distinctIds:identities.size,duplicateIdGroups:[...identities.values()].filter(n=>n>1).length,missing}};
}

/** Build independent runtime JSONL snapshots. XLSX parser and source paths are explicit offline inputs. */
export function buildCatalog({xlsxModule,sourceDir,tissueWorkbook,outputDir}) {
  const XLSX=createRequire(import.meta.url)(xlsxModule);
  fs.mkdirSync(outputDir,{recursive:true});
  const report={formatVersion:1,sources:{},gtex:null};
  for(const [source,file] of [['ebi','ebi-250523.xlsx'],['ukb','ukb.xlsx'],['finngen','R12_manifest (1).xlsx']]){
    const bytes=fs.readFileSync(path.join(sourceDir,file));
    const wb=XLSX.read(bytes,{type:'buffer',cellDates:false});
    const rows=XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{defval:'',raw:true});
    const result=normalizeRows(source,rows);
    const snapshot=result.records.map(r=>JSON.stringify(r)).join('\n')+'\n';
    fs.writeFileSync(path.join(outputDir,source+'.jsonl'),snapshot);
    report.sources[source]={file,sourceSha256:sha(bytes),snapshotSha256:sha(snapshot),...result.report};
  }
  const bytes=fs.readFileSync(tissueWorkbook);
  const wb=XLSX.read(bytes,{type:'buffer',cellDates:false});
  const rows=XLSX.utils.sheet_to_json(wb.Sheets['GTEx-Tissue'],{header:1,defval:'',raw:true});
  const tissues=rows.slice(1).map((r,i)=>({id:text(r[1]),en:text(r[1]),zh:text(r[2]),category:text(r[0]),sourceRow:i+2})).filter(r=>r.id);
  if(tissues.length!==48||new Set(tissues.map(r=>r.id)).size!==48||!tissues.some(r=>r.id==='Whole Blood'))throw Error('GTEx workbook must contain 48 unique details including Whole Blood');
  const catalog=JSON.stringify({formatVersion:1,sourceSha256:sha(bytes),tissues},null,2)+'\n';
  fs.writeFileSync(path.join(outputDir,'gtex.json'),catalog);
  report.gtex={sourceSha256:sha(bytes),snapshotSha256:sha(catalog),validRecords:tissues.length,missingChinese:tissues.filter(r=>!r.zh).length,brainDetails:tissues.filter(r=>r.en.startsWith('Brain - ')).length,wholeBlood:tissues.filter(r=>r.id==='Whole Blood').length};
  fs.writeFileSync(path.join(outputDir,'coverage.json'),JSON.stringify(report,null,2)+'\n');
  return report;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [xlsxModule,sourceDir,tissueWorkbook,outputDir]=process.argv.slice(2);
  if(!outputDir)throw Error('Usage: node build-mr-catalog.mjs <xlsx-module> <source-dir> <tissue-workbook> <output-dir>');
  console.log(JSON.stringify(buildCatalog({xlsxModule,sourceDir,tissueWorkbook,outputDir}),null,2));
}
