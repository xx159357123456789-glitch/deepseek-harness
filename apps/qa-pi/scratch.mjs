import {execFileSync} from 'node:child_process'
export async function mkdtemp(){
  return execFileSync(process.platform==='win32'?'py':'python3',[...(process.platform==='win32'?['-3.11']:[]),'-c',"import tempfile,os;print(tempfile.mkdtemp(dir=os.getcwd(),prefix='run-'))"],{encoding:'utf8'}).trim()
}
export const python=execFileSync(process.platform==='win32'?'py':'python3',[...(process.platform==='win32'?['-3.11']:[]),'-c','import sys;print(sys.executable)'],{encoding:'utf8'}).trim()
