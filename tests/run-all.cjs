// Runs every regression test one after another and prints a short summary.
// Environment (PLAYWRIGHT_MODULE, CHROME_PATH, screenshot folders) passes through.
// Usage: node tests/run-all.cjs [name-prefix ...]
const {spawnSync}=require('node:child_process'),fs=require('node:fs'),path=require('node:path');
const only=process.argv.slice(2);
const files=fs.readdirSync(__dirname).filter(f=>f.endsWith('.cjs')&&f!==path.basename(__filename)&&(!only.length||only.some(n=>f.startsWith(n)))).sort();
let failed=0;
for(const file of files){
 const started=Date.now(),run=spawnSync(process.execPath,[path.join(__dirname,file)],{encoding:'utf8',timeout:300000});
 const ok=run.status===0;
 console.log(`${ok?'PASS':'FAIL'} ${file} · ${Math.round((Date.now()-started)/1000)} с`);
 if(!ok){failed++;console.log(`${run.stdout}${run.stderr}${run.error?run.error.message:''}`.trim().split('\n').slice(-15).join('\n'));}
}
console.log(failed?`Не прошло: ${failed} из ${files.length}`:`Прошли все тесты: ${files.length}`);
process.exit(failed?1:0);
