// Book folder ↔ GitHub service on throwaway repositories: a bare "GitHub", the
// computer's book folder (the service works there) and a phone clone that pushes
// the way the GitHub API commits. No real repository, network or notification.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{execFileSync,spawnSync}=require('node:child_process');
const service=path.join(__dirname,'../sync/vychitka-sync.py');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'vychitka-sync-'));
const env={...process.env,VYCHITKA_SYNC_NOTIFY:'0',GIT_AUTHOR_NAME:'Тест',GIT_AUTHOR_EMAIL:'test@example.invalid',GIT_COMMITTER_NAME:'Тест',GIT_COMMITTER_EMAIL:'test@example.invalid'};
const git=(cwd,...args)=>execFileSync('git',['-c','core.quotePath=false',...args],{cwd,env,encoding:'utf8',stdio:['ignore','pipe','pipe']});
const remote=path.join(tmp,'github.git'),computer=path.join(tmp,'фатава'),phone=path.join(tmp,'phone');
const sync=(...args)=>{const r=spawnSync('python3',[service,...args,'--repo',computer],{env,encoding:'utf8'});assert.equal(r.status,0,r.stderr);return r.stdout;};
const status=()=>JSON.parse(fs.readFileSync(path.join(computer,'.git/vychitka-sync.json'),'utf8'));
const read=(dir,file)=>fs.readFileSync(path.join(dir,file),'utf8');
const write=(dir,file,text)=>{fs.mkdirSync(path.dirname(path.join(dir,file)),{recursive:true});fs.writeFileSync(path.join(dir,file),text);};
const phonePush=(file,text,message='Вычитка: '+file)=>{git(phone,'pull','--quiet','--ff-only');write(phone,file,text);git(phone,'add','-A');git(phone,'commit','--quiet','-m',message);git(phone,'push','--quiet','origin','main');};
const onGitHub=file=>{git(phone,'pull','--quiet','--ff-only');return read(phone,file);};
const ar='<!-- s001 -->\nالتَّوْحِيدُ أَصْلٌ.\n\n<!-- s002 -->\nثَانِي فِقْرَةٍ.\n\n<!-- s003 -->\nخَاتِمَةٌ.\n';
const fm='---\ntitle: Раздел\nstatus: draft\ncustom: сохранить\n---\n\n';
const ru=(a='Первый абзац.',b='Второй абзац.',c='Третий абзац.')=>fm+`<!-- s001 -->\n${a}\n\n<!-- s002 -->\n${b}\n\n<!-- s003 -->\n${c}\n`;
try{
 git(tmp,'init','--quiet','--bare','-b','main',remote);
 const seed=path.join(tmp,'seed');git(tmp,'clone','--quiet',remote,seed);
 write(seed,'source/01.md',ar);write(seed,'translation/01.md',ru());write(seed,'summary/заметки.md','Шарх.\n');
 git(seed,'add','-A');git(seed,'commit','--quiet','-m','Книга');git(seed,'push','--quiet','origin','main');
 git(tmp,'clone','--quiet',remote,computer);git(tmp,'clone','--quiet',remote,phone);
 const tr='translation/01.md';

 // Saved on the computer: kept back while edits are fresh, then committed and pushed.
 write(computer,tr,ru('Первый абзац с компьютера.'));
 sync('once','--quiet','60');
 assert.equal(status().state,'waiting');assert.match(git(computer,'status','--porcelain'),/translation\/01\.md/);
 sync('once','--quiet','0');
 assert.equal(onGitHub(tr),ru('Первый абзац с компьютера.'));
 assert.equal(git(computer,'log','-1','--format=%s').trim(),'Вычитка (компьютер): перевод 01');
 assert.equal(status().state,'ok');assert.ok(status().lastPush);

 // The phone's change arrives in the folder; unrelated session work stays uncommitted.
 write(computer,'summary/заметки.md','Шарх, черновик сессии.\n');
 phonePush(tr,ru('Первый абзац с компьютера.','Второй абзац с телефона.'));
 sync('once','--force');
 assert.equal(read(computer,tr),ru('Первый абзац с компьютера.','Второй абзац с телефона.'));
 assert.ok(status().lastPull);assert.equal(read(computer,'summary/заметки.md'),'Шарх, черновик сессии.\n');
 assert.match(git(computer,'status','--porcelain'),/summary\/заметки\.md/);
 assert.equal(git(computer,'status','--porcelain','--','translation','source'),'');

 // Both sides edited different paragraphs before syncing: merged without touching text.
 phonePush(tr,ru('Первый абзац с компьютера.','Второй абзац с телефона.','Третий — снова телефон.'));
 write(computer,tr,ru('Первый — снова компьютер.','Второй абзац с телефона.'));
 write(computer,'variants/01 gemini.md','Вариант модели.\n');write(computer,'translation/01.md.crswap','временный файл браузера');
 sync('once','--quiet','0');
 const merged=ru('Первый — снова компьютер.','Второй абзац с телефона.','Третий — снова телефон.');
 assert.equal(read(computer,tr),merged);assert.equal(onGitHub(tr),merged);
 assert.equal(onGitHub('variants/01 gemini.md'),'Вариант модели.\n');
 assert.equal(read(computer,'source/01.md'),ar);
 assert.match(git(computer,'status','--porcelain','--untracked-files=all'),/01\.md\.crswap/);
 fs.rmSync(path.join(computer,'translation/01.md.crswap'));

 // Same paragraph on both devices: nothing is overwritten and no conflict markers appear.
 phonePush(tr,ru('Первый — снова компьютер.','Второй: так решил телефон.','Третий — снова телефон.'));
 write(computer,tr,ru('Первый — снова компьютер.','Второй: так решил компьютер.','Третий — снова телефон.'));
 sync('once','--quiet','0');
 assert.equal(status().state,'conflict');assert.deepEqual(status().files,[tr]);
 assert.equal(read(computer,tr),ru('Первый — снова компьютер.','Второй: так решил компьютер.','Третий — снова телефон.'));
 assert.equal(onGitHub(tr),ru('Первый — снова компьютер.','Второй: так решил телефон.','Третий — снова телефон.'));
 assert.ok(!read(computer,tr).includes('<<<<<<<'));
 sync('once','--quiet','0');assert.equal(status().state,'conflict');
 // A session resolves it; while git is merging the service waits, then sends the result.
 spawnSync('git',['merge','--quiet','origin/main'],{cwd:computer,env});
 sync('once','--quiet','0');assert.equal(status().state,'busy');
 write(computer,tr,ru('Первый — снова компьютер.','Второй: решили вместе.','Третий — снова телефон.'));
 git(computer,'add',tr);git(computer,'commit','--quiet','--no-edit');
 sync('once','--force');
 assert.equal(onGitHub(tr),ru('Первый — снова компьютер.','Второй: решили вместе.','Третий — снова телефон.'));
 assert.equal(status().state,'ok');

 // Incoming change to a file a session is still editing: waits, loses nothing.
 phonePush('summary/заметки.md','Шарх с другого компьютера.\n');
 sync('once','--force');
 assert.equal(status().state,'waiting');assert.equal(read(computer,'summary/заметки.md'),'Шарх, черновик сессии.\n');
 git(computer,'checkout','--quiet','--','summary/заметки.md');
 sync('once','--force');assert.equal(read(computer,'summary/заметки.md'),'Шарх с другого компьютера.\n');

 // Another branch (a session's bulk edit) and a pause: the service does nothing.
 git(computer,'checkout','--quiet','-b','массовая-правка');write(computer,tr,ru('На ветке.'));
 const head=git(computer,'rev-parse','HEAD');
 sync('once','--quiet','0');assert.equal(status().state,'branch');assert.equal(git(computer,'rev-parse','HEAD'),head);
 git(computer,'checkout','--quiet','--',tr);git(computer,'checkout','--quiet','main');
 sync('pause','5');write(computer,tr,ru('На паузе.'));
 sync('once','--quiet','0');assert.equal(status().state,'paused');assert.match(git(computer,'status','--porcelain'),/translation/);
 sync('resume');sync('once','--quiet','0');assert.equal(onGitHub(tr),ru('На паузе.'));
 assert.match(sync('status'),/Всё совпадает с GitHub/);

 // «Вычитка» asks for an immediate pass: leaving the window sends at once, without the quiet wait.
 write(computer,tr,ru('Ушёл от компьютера.'));fs.writeFileSync(path.join(computer,'.git/vychitka-sync-now'),'push');
 sync('once','--quiet','600');
 assert.equal(onGitHub(tr),ru('Ушёл от компьютера.'));assert.equal(fs.existsSync(path.join(computer,'.git/vychitka-sync-now')),false);
 write(computer,tr,ru('Ещё правка.'));fs.writeFileSync(path.join(computer,'.git/vychitka-sync-now'),'pull');
 sync('once','--quiet','600');assert.equal(status().state,'waiting');
 sync('once','--quiet','0');

 // Persistent paragraph notes sync on their own, with the same quiet period and exact allowlist.
 const notesFile='vychitka-notes.json';
 const notes=text=>JSON.stringify({format:'vychitka-notes',version:1,notes:[{id:'note-1',text,requiresResolution:true,resolved:false}]},null,2)+'\n';
 const localNotes=notes('Проверить: التَّوْحِيدُ أَصْلٌ.');
 const ignoredJson=['vychitka-settings.json','vychitka-notes.json.crswap','vychitka-notes.backup.json','source/vychitka-notes.json'];
 const trBeforeNotes=read(computer,tr);
 for(const file of ignoredJson)write(computer,file,'{"test":"не отправлять"}\n');
 write(computer,notesFile,localNotes);
 sync('once','--quiet','600');
 assert.equal(status().state,'waiting');assert.equal(status().pending,1);
 assert.equal(git(computer,'ls-tree','--name-only','origin/main','--',notesFile),'');
 sync('once','--quiet','0');
 assert.equal(status().state,'ok');assert.equal(onGitHub(notesFile),localNotes);
 assert.equal(git(computer,'show','--pretty=format:','--name-only','HEAD').trim(),notesFile);
 for(const file of ignoredJson){
  assert.equal(git(computer,'ls-tree','--name-only','origin/main','--',file),'',file+' must stay local');
  assert.equal(read(computer,file),'{"test":"не отправлять"}\n');
 }
 const updatedNotes=notes('Уточнение с компьютера: التَّوْحِيدُ أَصْلٌ.');
 write(computer,notesFile,updatedNotes);sync('once','--quiet','0');
 assert.equal(onGitHub(notesFile),updatedNotes);
 const remoteNotes=notes('Ответ с другого устройства: التَّوْحِيدُ أَصْلٌ.');
 phonePush(notesFile,remoteNotes);sync('once','--force');
 assert.equal(read(computer,notesFile),remoteNotes);assert.equal(status().state,'ok');
 assert.equal(read(computer,tr),trBeforeNotes);
 // A deliberate deletion is sent too, rather than resurrecting the previous file.
 fs.rmSync(path.join(computer,notesFile));sync('once','--quiet','0');
 git(phone,'pull','--quiet','--ff-only');assert.equal(fs.existsSync(path.join(phone,notesFile)),false);
 assert.equal(status().state,'ok');
 // Conflicting note edits stay separate and byte-identical; JSON never receives merge markers.
 write(computer,notesFile,localNotes);sync('once','--quiet','0');
 phonePush(notesFile,remoteNotes);write(computer,notesFile,updatedNotes);
 sync('once','--quiet','0');
 assert.equal(status().state,'conflict');assert.deepEqual(status().files,[notesFile]);
 assert.equal(read(computer,notesFile),updatedNotes);assert.equal(onGitHub(notesFile),remoteNotes);
 assert.equal(JSON.parse(read(computer,notesFile)).notes[0].text,JSON.parse(updatedNotes).notes[0].text);
 sync('once','--quiet','0');assert.equal(status().state,'conflict');
 assert.equal(read(computer,notesFile),updatedNotes);

 // Arabic diacritics and the YAML frontmatter survive every step byte for byte.
 assert.equal(onGitHub('source/01.md'),ar);assert.ok(onGitHub(tr).startsWith(fm));
 console.log('PASS: quiet-period commit + push, phone → folder pull, clean merge of different paragraphs, same-paragraph conflict kept apart without markers, session merge and resolution, dirty session files untouched, temp files ignored, other branch and pause, notes-only create/update/pull/delete and conflicts, exact JSON allowlist, Arabic + frontmatter intact.');
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
