import {readFile} from 'node:fs/promises';
import ts from 'typescript';
/** Load several player modules as one, in dependency order, without a bundler. */
export async function loadSources(...names){
  const parts=await Promise.all(names.map(async name=>(await readFile(new URL(name.startsWith('.')?name:`./${name}.ts`,import.meta.url),'utf8')).replace(/^import [\s\S]*?;\r?\n/gm,'')));
  const code=ts.transpileModule(parts.join('\n'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
  return import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
}
