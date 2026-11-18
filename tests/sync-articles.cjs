// Папка статей на вычитку ↔ GitHub: та же служба, вид папки «md» (все *.md, кроме скрытых).
// Временные репозитории: пустой «GitHub», папка на компьютере (её связывает `link`) и клон
// телефона, который пишет так же, как приложение через API. Без настоящего GitHub и сети.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{execFileSync,spawnSync}=require('node:child_process');
const service=path.join(__dirname,'../sync/vychitka-sync.py');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'vychitka-articles-'));
const config=path.join(tmp,'config/vychitka-sync.json');
const env={...process.env,VYCHITKA_SYNC_NOTIFY:'0',VYCHITKA_SYNC_CONFIG:config,GIT_AUTHOR_NAME:'Тест',GIT_AUTHOR_EMAIL:'test@example.invalid',GIT_COMMITTER_NAME:'Тест',GIT_COMMITTER_EMAIL:'test@example.invalid'};
const git=(cwd,...args)=>execFileSync('git',['-c','core.quotePath=false',...args],{cwd,env,encoding:'utf8',stdio:['ignore','pipe','pipe']});
const remote=path.join(tmp,'github.git'),folder=path.join(tmp,'заметки/На вычитку'),phone=path.join(tmp,'phone');
const sync=(...args)=>{const r=spawnSync('python3',[service,...args],{env,encoding:'utf8'});assert.equal(r.status,0,r.stderr+r.stdout);return r.stdout;};
const status=()=>JSON.parse(fs.readFileSync(path.join(folder,'.git/vychitka-sync.json'),'utf8'));
const read=(dir,file)=>fs.readFileSync(path.join(dir,file),'utf8');
const write=(dir,file,text)=>{fs.mkdirSync(path.dirname(path.join(dir,file)),{recursive:true});fs.writeFileSync(path.join(dir,file),text);};
const phonePush=(file,text)=>{git(phone,'pull','--quiet','--ff-only');write(phone,file,text);git(phone,'add','-A');git(phone,'commit','--quiet','-m','Вычитка: '+file);git(phone,'push','--quiet','origin','main');};
const onGitHub=file=>{git(phone,'pull','--quiet','--ff-only');return read(phone,file);};
const AR='بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ';
const front='---\ntags: [статья]\n---\n';
const text=(a='Первый абзац.',b=AR,c='Третий абзац.')=>front+`# Статья\n\n${a}\n\n${b}\n\n${c}\n`;
try{
 git(tmp,'init','--quiet','--bare','-b','main',remote);
 // Чужая книга уже стоит в настройках: связывание её не трогает.
 write(tmp,'config/vychitka-sync.json',JSON.stringify({repos:[{path:path.join(tmp,'книга'),branch:'main'}]}));

 // Связать новую папку с пустым репозиторием: папка создаётся, настройки дописываются.
 const linked=sync('link',folder,remote,'--content','md');
 assert.ok(fs.existsSync(path.join(folder,'.git')),'folder became a repository');
 assert.deepEqual(JSON.parse(read(tmp,'config/vychitka-sync.json')).repos,[{path:path.join(tmp,'книга'),branch:'main'},{path:folder,branch:'main',content:'md'}]);
 assert.equal(status().state,'ok',linked);
 sync('link',folder,remote,'--content','md');
 assert.equal(JSON.parse(read(tmp,'config/vychitka-sync.json')).repos.length,2,'linking twice adds nothing');

 // Положили статью в папку: в GitHub уходят все .md (и из подпапок), но не скрытое и не картинки.
 write(folder,'Статья.md',text());write(folder,'Черновики/Вторая.md','Вторая статья.\n');
 write(folder,'.obsidian/workspace.md','служебное');write(folder,'картинка.png','png');write(folder,'заметка.txt','не md');
 sync('once','--quiet','600');
 assert.equal(status().state,'waiting','fresh edits wait for a quiet moment');
 sync('once','--quiet','0');
 assert.equal(status().state,'ok',JSON.stringify(status()));
 git(tmp,'clone','--quiet',remote,phone);
 assert.deepEqual(git(phone,'ls-files').trim().split('\n').sort(),['Статья.md','Черновики/Вторая.md'].sort());
 assert.equal(read(phone,'Статья.md'),text());
 assert.equal(git(folder,'log','-1','--format=%s').trim(),'Вычитка (компьютер): Статья, Вторая');

 // Телефон оставил замечание: оно появляется в файле на компьютере.
 const withRemark=text('Первый абзац.\n\n{>>Довод слабый<<}');
 phonePush('Статья.md',withRemark);
 sync('once','--force');
 assert.equal(read(folder,'Статья.md'),withRemark);assert.ok(status().lastPull);

 // Claude на компьютере ответил, телефон в это время правил другой абзац: слилось.
 phonePush('Статья.md',text('Первый абзац.\n\n{>>Довод слабый<<}',AR,'Третий абзац, телефон.'));
 write(folder,'Статья.md',text('Первый абзац, исправлен.\n\n{>>Довод слабый\n✓ Заменил довод<<}'));
 sync('once','--quiet','0');
 const merged=text('Первый абзац, исправлен.\n\n{>>Довод слабый\n✓ Заменил довод<<}',AR,'Третий абзац, телефон.');
 assert.equal(read(folder,'Статья.md'),merged);assert.equal(onGitHub('Статья.md'),merged);

 // Одно и то же место на двух устройствах: ничего не затёрто, знаков конфликта в тексте нет.
 phonePush('Статья.md',merged.replace('Третий абзац, телефон.','Третий — телефон.'));
 write(folder,'Статья.md',merged.replace('Третий абзац, телефон.','Третий — компьютер.'));
 sync('once','--quiet','0');
 assert.equal(status().state,'conflict');assert.deepEqual(status().files,['Статья.md']);
 assert.ok(read(folder,'Статья.md').includes('Третий — компьютер.')&&!read(folder,'Статья.md').includes('<<<<<<<'));
 assert.ok(onGitHub('Статья.md').includes('Третий — телефон.'));
 // Сессия разрешает столкновение обычным слиянием; служба отправляет итог.
 spawnSync('git',['merge','--quiet','origin/main'],{cwd:folder,env});
 write(folder,'Статья.md',merged.replace('Третий абзац, телефон.','Третий — решили вместе.'));
 git(folder,'add','Статья.md');git(folder,'commit','--quiet','--no-edit');
 sync('once','--force');
 assert.ok(onGitHub('Статья.md').includes('Третий — решили вместе.'));assert.equal(status().state,'ok');

 // Вычитка закончена — статью убрали из папки: в телефоне её больше нет.
 fs.rmSync(path.join(folder,'Черновики/Вторая.md'));
 sync('once','--quiet','0');
 git(phone,'pull','--quiet','--ff-only');
 assert.equal(fs.existsSync(path.join(phone,'Черновики/Вторая.md')),false);assert.equal(status().state,'ok');
 // Скрытое, картинка и не-md так и остались только на компьютере.
 for(const file of ['.obsidian/workspace.md','картинка.png','заметка.txt']){
  assert.equal(git(folder,'ls-tree','-r','--name-only','origin/main','--',file),'',file+' must stay local');
  assert.ok(fs.existsSync(path.join(folder,file)));
 }

 // Пустая папка на втором компьютере, связанная с тем же репозиторием, получает статьи.
 const second=path.join(tmp,'второй/На вычитку');
 sync('link',second,remote,'--content','md');
 assert.ok(read(second,'Статья.md').includes('Третий — решили вместе.'),'articles pulled into an empty linked folder');

 // Арабский с огласовками и заголовок файла целы на всех шагах.
 assert.ok(Buffer.from(onGitHub('Статья.md')).includes(Buffer.from(AR)));assert.ok(onGitHub('Статья.md').startsWith(front));
 assert.match(sync('status'),/На вычитку: Всё совпадает с GitHub/);
 console.log('PASS: articles folder — link to an empty repository, config kept, every .md sent and nothing else, phone remark pulled, clean merge of an answer and a phone edit, same-place conflict kept apart without markers, removed article leaves GitHub, empty linked folder receives articles, Arabic and front matter intact.');
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
