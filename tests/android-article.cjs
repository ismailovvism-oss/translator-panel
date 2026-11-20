// Режим статьи телефона (android-article.js) в настольном браузере: core.html собирается так же,
// как в Gradle, формат замечаний — из remarks.ts «Базы» (tools/bundle-baza.mjs), родной мост —
// заглушка, статья лежит за подставным GitHub. Без APK, устройства, учётной записи и сети.
// Текст статьи после работы телефона разбирается настоящим parseRemarks из remarks.ts.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {execFileSync}=require('node:child_process');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assets=path.join(__dirname,'../android-lab/app/src/main/assets');
const baza=process.env.BAZA_DIR||path.join(__dirname,'../../../work/notoducal');
const AR='بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ';
const front='---\ntags: [статья]\ntitle: Проба\n---\n';
const article=front+'# Проба вычитки\n\nПервый абзац о доводе.\nВторая строка абзаца.\n\n'+AR+'\n\n## Раздел со списком\n\n- пункт один\n- пункт два\n  продолжение пункта\n- пункт три\n\n'+
 '> [!note] Выноска\n> Текст выноски.\n\nАбзац со сноской.[^1] И ещё слова.\n\nПоследний абзац.\n\n[^1]: Текст сноски.\n';
const repo=new Map([['Статья.md',{text:article,sha:'a1'}],['Черновики/Вторая.md',{text:'Вторая статья.\n',sha:'b1'}],['.obsidian/skip.md',{text:'x',sha:'c1'}],['картинка.png',{text:'',sha:'d1'}]]);
let shas=0,offline=false;
async function github(route){
 const req=route.request(),u=new URL(req.url()),method=req.method(),prefix='/repos/fixture/articles';
 const json=(body,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
 if(offline)return route.abort('internetdisconnected');
 if(req.headers().authorization!=='Bearer test-token')return json({message:'Bad credentials'},401);
 if(u.pathname===prefix)return json({default_branch:'main'});
 if(u.pathname===prefix+'/git/trees/main')return json({tree:[...repo.entries()].map(([p,f])=>({path:p,type:'blob',sha:f.sha}))});
 if(!u.pathname.startsWith(prefix+'/contents/'))return json({message:'Not Found'},404);
 const p=decodeURIComponent(u.pathname.slice((prefix+'/contents/').length));
 if(method==='GET'){
  const f=repo.get(p);
  return f?json({sha:f.sha,encoding:'base64',content:Buffer.from(f.text,'utf8').toString('base64')}):json({message:'Not Found'},404);
 }
 if(method==='PUT'){
  const body=req.postDataJSON(),f=repo.get(p);
  if(f&&body.sha!==f.sha)return json({message:'sha does not match'},409);
  repo.set(p,{text:Buffer.from(body.content,'base64').toString('utf8'),sha:'put-'+(++shas)});
  return json({content:{sha:'put-'+shas}});
 }
 return json({message:'unexpected'},405);
}
const file=()=>repo.get('Статья.md').text;
// Компьютер меняет статью на GitHub (как это сделала бы служба синхронизации после правки Claude).
const computer=change=>{const f=repo.get('Статья.md');repo.set('Статья.md',{text:change(f.text),sha:'pc-'+(++shas)});};
(async()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'vychitka-article-'));
 const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
 try{
  // Источник правды формата: те же функции, которыми пользуются «База» и `zametki вычитка`.
  const Rz=await import(pathToFileURL(path.join(baza,'src/lib/kb/remarks.ts')).href);
  const body=text=>text.slice(front.length);
  const remarks=()=>Rz.parseRemarks(body(file()));
  let html=fs.readFileSync(path.join(__dirname,'../vychitka.html'),'utf8');
  assert.ok(html.includes('(async function init(){'),'core init hook (as in app/build.gradle)');
  html=html.replace('(async function init(){','window.androidInit = (async function init(){')
   .replace('<head>','<head>\n<script src="android-files.js"></script>')
   .replace('</head>','<link rel="stylesheet" href="android-core.css"></head>')
   .replace('</body>','<script src="baza-remarks.js"></script><script src="android-article.js"></script><script src="android-core.js"></script></body>');
  fs.writeFileSync(path.join(tmp,'core.html'),html);
  for(const f of ['android-files.js','android-core.js','android-core.css','android-article.js'])fs.copyFileSync(path.join(assets,f),path.join(tmp,f));
  execFileSync(process.execPath,[path.join(__dirname,'../android-lab/tools/bundle-baza.mjs'),baza,path.join(tmp,'baza-remarks.js')],{stdio:'inherit'});
  const context=await browser.newContext({viewport:{width:412,height:860}});await context.route('https://api.github.com/**',github);
  await context.addInitScript(()=>{
   window.__results={};window.__notices=[];
   window.NativeCore={ready(){window.__ready=true;},changed(){},notice(text){window.__notices.push(String(text));},result(id,json){window.__results[id]=JSON.parse(json);}};
   window.NativeFiles={request(){}};
  });
  let page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(pathToFileURL(path.join(tmp,'core.html')).href);await page.waitForFunction(()=>window.__ready===true);
  let seq=0;
  const call=async(name,args={})=>{
   const id=++seq;await page.evaluate(([id,name,args])=>AndroidCore.call(id,name,args),[id,name,args]);
   await page.waitForFunction(id=>window.__results[id]!==undefined,id);
   const r=await page.evaluate(id=>window.__results[id],id);if(r.error)throw new Error(name+': '+r.error);return r.value;
  };
  const notices=()=>page.evaluate(()=>window.__notices.splice(0));
  const doc=()=>page.evaluate(()=>AndroidCore.article.text());

  // Вход «Статьи»: репозиторий, список .md (скрытые папки и не-md не показываются), открытие.
  let v=await call('boot',{reopen:false});
  assert.equal(v.active,false,'no book and no article at first');
  await assert.rejects(call('articleConnect',{repo:'не репозиторий',token:'test-token'}),/владелец\/название/);
  v=await call('articleConnect',{repo:'https://github.com/fixture/articles.git',token:'test-token'});
  assert.deepEqual(v.items.map(i=>i.path),['Статья.md','Черновики/Вторая.md']);
  v=await call('articleOpen',{path:'Статья.md'});
  const at={workspace:v.workspace,label:v.label};
  const edit=(key,before,text)=>call('edit',{...at,key,before,text,caret:0});
  assert.deepEqual([v.active,v.article,v.title,v.total,v.dirty],[true,true,'Статья',10,false]);
  assert.deepEqual([v.current.key,v.current.text,v.current.editable,v.current.source],['u:0','# Проба вычитки',true,'']);
  assert.deepEqual(v.chapters.map(c=>[c.label,c.title]),[['u:0','Проба вычитки'],['u:3','Раздел со списком']]);
  assert.equal(v.units,undefined,'the snapshot does not carry every paragraph');
  assert.deepEqual((await call('articleUnits')).units.map(u=>u.preview).slice(4,8),['пункт один','пункт два продолжение пункта','пункт три','[!note] Выноска Текст выноски.']);
  assert.deepEqual(v.remarks,{total:0,open:0,answers:0,done:0,list:[]});
  // Сплошное чтение: вся статья разом, абзацы без строк замечаний, сноски отдельно.
  let read=await call('articleRead');
  assert.equal(read.rev,v.rev);
  assert.deepEqual(read.units.map(u=>[u.key,u.head,u.item]).slice(0,5),[['u:0',1,false],['u:1',0,false],['u:2',0,false],['u:3',2,false],['u:4',0,true]]);
  assert.deepEqual([read.units[2].text,read.units[5].text,read.notes],[AR,'- пункт два\n  продолжение пункта',[{id:'1',text:'Текст сноски.'}]]);

  // Правка абзаца в том же поле; арабский абзац цел посимвольно; заголовок файла не тронут.
  v=await call('move',{direction:1});
  assert.deepEqual([v.current.key,v.current.text,v.current.heading,v.current.position],['u:1','Первый абзац о доводе.\nВторая строка абзаца.','Проба вычитки',2]);
  v=await edit('u:1','Первый абзац о доводе.\nВторая строка абзаца.','Первый абзац о доводе, исправлен.\nВторая строка абзаца.');
  assert.equal(v.dirty,true);
  v=await call('move',{direction:1});assert.equal(v.current.text,AR);
  const AR2=AR+' — وَالْحَمْدُ لِلَّهِ';
  v=await edit('u:2',AR,AR2);
  assert.equal(v.current.text,AR2);
  v=await call('autosave');
  assert.equal(v.dirty,false);
  assert.ok(file().startsWith(front+'# Проба вычитки\n\nПервый абзац о доводе, исправлен.\nВторая строка абзаца.\n\n'+AR2+'\n\n## Раздел'),'paragraph edits saved in place: '+file());
  assert.ok(Buffer.from(file()).includes(Buffer.from(AR2)),'Arabic bytes exact');

  // Замечание к абзацу: пишется в том же поле, ложится строкой после абзаца.
  v=await call('select',{key:'u:1'});
  v=await call('articleRemark',{mode:'new'});
  assert.deepEqual([v.current.key,v.current.text,v.current.parent,v.current.remark.mode,v.current.remark.title,v.current.remark.written],['r:new','','u:1','new','Замечание · абзац 2',false]);
  assert.equal(await doc(),file(),'an empty remark writes nothing');
  v=await edit('r:new','','Довод слаб');
  v=await edit('r:new','Довод слаб','Довод слабый, найди другой');
  assert.equal(v.current.remark.written,true);
  assert.ok((await doc()).includes('Вторая строка абзаца.\n\n{>>Довод слабый, найди другой<<}\n\n'+AR2),'remark follows its paragraph: '+await doc());
  v=await call('select',{key:v.current.parent});
  assert.deepEqual([v.current.key,v.current.text,v.current.remarks],['u:1','Первый абзац о доводе, исправлен.\nВторая строка абзаца.',1]);

  // Экран чтения узнаёт о правке по номеру версии; строк замечаний в тексте для чтения нет.
  read=await call('articleRead');
  assert.ok(read.rev>1&&read.rev===v.rev,'revision grows with every change');
  assert.equal(read.units[1].text,'Первый абзац о доводе, исправлен.\nВторая строка абзаца.');
  assert.ok(!read.units.some(u=>u.text.includes('{>>')),'remark lines never reach the reading text');
  // Замечание к выделенным словам — к абзацу, на который нажали в чтении (ключ), даже если
  // текущим был другой.
  v=await call('select',{key:'u:4'});
  v=await call('articleRemark',{mode:'new',key:'u:1',selected:'  исправлен. '});
  assert.equal(v.current.parent,'u:1');
  assert.equal(v.current.remark.about,'к словам «исправлен.»');
  v=await edit('r:new','','Слово лишнее');
  v=await call('select',{key:'u:1'});
  assert.ok((await doc()).includes('{>>[к словам: исправлен.] Слово лишнее<<}'),'phrase remark: '+await doc());
  assert.equal(v.current.remarks,2);

  // Замечание к пункту списка — строкой под пунктом, с его отступом; список остаётся плотным.
  v=await call('select',{key:'u:5'});assert.equal(v.current.text,'- пункт два\n  продолжение пункта');
  v=await call('articleRemark',{mode:'new'});v=await edit('r:new','','Пункт непонятен');
  assert.ok((await doc()).includes('- пункт один\n- пункт два\n  продолжение пункта\n  {>>Пункт непонятен<<}\n- пункт три'),'item remark: '+await doc());
  v=await call('move',{direction:-1});assert.deepEqual([v.current.key,v.current.text],['u:4','- пункт один']);
  // Правка пункта, под которым стоит замечание: строка замечания остаётся под ним.
  v=await call('select',{key:'u:5'});assert.equal(v.current.text,'- пункт два\n  продолжение пункта','remark lines never reach the field');
  v=await edit('u:5','- пункт два\n  продолжение пункта','- пункт два, уточнён\n  продолжение пункта');
  assert.ok((await doc()).includes('- пункт два, уточнён\n  продолжение пункта\n  {>>Пункт непонятен<<}\n- пункт три'),'remark kept under the edited item: '+await doc());

  // Общее замечание ко всей статье.
  v=await call('articleRemark',{mode:'gen'});
  assert.deepEqual([v.current.remark.title,v.current.remark.about],['Общее замечание','ко всей статье']);
  v=await edit('r:gen','','Нет вывода в конце');
  v=await call('select',{key:v.current.parent});
  assert.ok((await doc()).endsWith('[^1]: Текст сноски.\n\n%%замечания\n1. Нет вывода в конце\n%%\n'),'general block: '+await doc());
  assert.deepEqual([v.remarks.total,v.remarks.open,v.remarks.answers],[4,4,0]);
  v=await call('autosave');
  // Источник правды читает те же замечания, что видит телефон.
  assert.deepEqual(remarks().map(r=>[r.n,r.kind,r.status,r.phrase||'',r.text,r.anchor||'']),[
   [1,'gen','open','','Нет вывода в конце',''],
   [2,'par','open','исправлен.','Слово лишнее','Первый абзац о доводе, исправлен. Вторая строка абзаца.'],
   [3,'par','open','','Довод слабый, найди другой','Первый абзац о доводе, исправлен. Вторая строка абзаца.'],
   [4,'par','open','','Пункт непонятен','пункт два, уточнён продолжение пункта']]);
  assert.deepEqual(v.remarks.list.map(r=>[r.n,r.kind,r.status,r.phrase,r.text,r.unit,r.position]),[
   [1,'gen','open','','Нет вывода в конце','',0],[2,'par','open','исправлен.','Слово лишнее','u:1',2],
   [3,'par','open','','Довод слабый, найди другой','u:1',2],[4,'par','open','','Пункт непонятен','u:5',6]]);

  // Claude на компьютере отвечает теми же функциями, что `zametki вычитка ответ`; телефон видит ответы.
  computer(t=>{
   let b=body(t);
   const by=text=>Rz.parseRemarks(b).find(r=>r.text===text);
   b=Rz.apply(b,Rz.replyRemark(b,by('Довод слабый, найди другой'),'✓','Заменил на хадис Ибн Умара'));
   b=Rz.apply(b,Rz.replyRemark(b,by('Слово лишнее'),'✓','Убрал слово'));
   b=Rz.apply(b,Rz.replyRemark(b,by('Пункт непонятен'),'❓','Что именно неясно?'));
   b=Rz.apply(b,Rz.replyRemark(b,by('Нет вывода в конце'),'✗','Вывод есть в разделе 3'));
   return front+b;
  });
  v=await call('refresh');
  assert.deepEqual(v.remarks.list.map(r=>[r.n,r.status,r.state,r.thread.map(m=>m.mark+' '+m.text).join('|')]),[
   [1,'no','не принято','✗ Вывод есть в разделе 3'],[2,'done','учтено','✓ Убрал слово'],
   [3,'done','учтено','✓ Заменил на хадис Ибн Умара'],[4,'ask','вопрос','❓ Что именно неясно?']]);
  assert.deepEqual([v.remarks.total,v.remarks.open,v.remarks.answers,v.remarks.done],[4,0,4,2]);
  assert.deepEqual([v.current.key,v.current.answers],['u:5',1]);

  // «Принять» — замечание убирается из текста.
  let r=v.remarks.list[2];
  v=await call('articleRemarkAct',{act:'accept',n:r.n,raw:r.raw});
  assert.ok(!(await doc()).includes('Довод слабый'),'accepted remark removed');
  assert.ok((await doc()).includes('Вторая строка абзаца.\n\n{>>[к словам: исправлен.] Слово лишнее\n✓ Убрал слово<<}\n\n'+AR2),'neighbours keep one blank line: '+await doc());
  assert.deepEqual([v.remarks.total,v.current.key],[3,'u:5']);
  await assert.rejects(call('articleRemarkAct',{act:'accept',n:r.n,raw:r.raw}),/откройте список заново/,'a stale card cannot remove another remark');
  // «Не то» с припиской — замечание снова открыто; приписка пишется в том же поле.
  r=v.remarks.list.find(x=>x.text==='Слово лишнее');
  v=await call('articleRemark',{mode:'reply',n:r.n,raw:r.raw});
  assert.deepEqual([v.current.key,v.current.text,v.current.parent,v.current.remark.title],['r:reply','','u:1','Ответ на замечание 2']);
  v=await edit('r:reply','','Не то: убери');
  v=await edit('r:reply','Не то: убери','Не то: убери всё предложение');
  assert.ok((await doc()).includes('{>>[к словам: исправлен.] Слово лишнее\n✓ Убрал слово\n↩ Не то: убери всё предложение<<}'),'one author line, rewritten in place: '+await doc());
  v=await call('select',{key:v.current.parent});
  assert.equal(v.remarks.list.find(x=>x.text==='Слово лишнее').status,'open');
  // Ответ на вопрос к пункту списка: отступ пункта у каждой строки замечания.
  r=v.remarks.list.find(x=>x.text==='Пункт непонятен');
  v=await call('articleRemark',{mode:'reply',n:r.n,raw:r.raw});v=await edit('r:reply','','Неясно, о каком хадисе речь');
  assert.ok((await doc()).includes('  продолжение пункта\n  {>>Пункт непонятен\n  ❓ Что именно неясно?\n  ↩ Неясно, о каком хадисе речь<<}\n- пункт три'),'item reply keeps the indent: '+await doc());
  // Изменить свои слова; общее «не принято» — «Согласен» убирает его вместе с блоком.
  v=await call('articleRemark',{mode:'edit',n:r.n,raw:v.remarks.list.find(x=>x.text==='Пункт непонятен').raw});
  assert.equal(v.current.text,'Пункт непонятен');
  v=await edit('r:edit','Пункт непонятен','Пункт два непонятен');
  r=v.remarks.list.find(x=>x.kind==='gen');
  v=await call('articleRemarkAct',{act:'remove',n:r.n,raw:r.raw});
  assert.ok(!(await doc()).includes('%%замечания'),'empty general block removed: '+await doc());
  v=await call('autosave');
  assert.deepEqual(remarks().map(x=>[x.kind,x.status,x.text,x.thread.map(m=>m.mark).join('')]),[['par','open','Слово лишнее','✓↩'],['par','open','Пункт два непонятен','❓↩']]);

  // Сноска абзаца — в том же поле, как в переводе; новая сноска в месте курсора.
  v=await call('select',{key:'u:8'});
  assert.deepEqual([v.current.text,v.current.notes],['Абзац со сноской.[^1] И ещё слова.',['1']]);
  v=await call('select',{key:'fn:1'});
  assert.deepEqual([v.current.key,v.current.text,v.current.note,v.current.parent,v.current.heading],['fn:1','Текст сноски.','1','u:8','Сноска 1']);
  v=await edit('fn:1','Текст сноски.','Текст сноски, исправлен.\nВторая строка.');
  assert.ok((await doc()).includes('[^1]: Текст сноски, исправлен.\n    Вторая строка.'),'footnote edited in place: '+await doc());
  v=await call('select',{key:'u:8'});
  v=await call('articleFootnote',{caret:'Абзац со сноской.[^1] И ещё'.length});
  assert.deepEqual([v.current.key,v.current.parent,v.current.text],['fn:2','u:8','']);
  v=await edit('fn:2','','Новая сноска');
  v=await call('select',{key:'u:8'});
  assert.deepEqual([v.current.text,v.current.notes],['Абзац со сноской.[^1] И ещё[^2] слова.',['1','2']]);
  assert.ok((await doc()).includes('    Вторая строка.\n\n[^2]: Новая сноска\n'),'new definition after the others, placed by «База»: '+await doc());

  // Телефон и компьютер правят разное — сливается; одно и то же место — ничего не затирается.
  v=await edit('u:8','Абзац со сноской.[^1] И ещё[^2] слова.','Абзац со сноской.[^1] И ещё[^2] слова, телефон.');
  computer(t=>t.replace('Последний абзац.','Последний абзац, компьютер.'));
  v=await call('autosave');
  assert.equal(v.dirty,false);
  for(const part of ['слова, телефон.','Последний абзац, компьютер.'])assert.ok(file().includes(part),'merged on GitHub: '+part);
  assert.ok((await notices()).some(n=>/Слиты правки/.test(n)));
  v=await edit('u:8','Абзац со сноской.[^1] И ещё[^2] слова, телефон.','Абзац — телефон.[^1][^2]');
  computer(t=>t.replace('слова, телефон.','слова, компьютер.'));
  const kept=file();
  v=await call('autosave');
  assert.deepEqual([file(),v.dirty,v.clash,v.current.text],[kept,true,true,'Абзац — телефон.[^1][^2]'],'the same paragraph on both devices: nothing overwritten');
  assert.ok((await notices()).some(n=>/на другом устройстве/.test(n)));
  await assert.rejects(call('articleOpen',{path:'Черновики/Вторая.md'}),/не сохранена|другом устройстве/,'an unsent article is not closed');
  // Компьютер вернул абзац как был — правка телефона уходит.
  computer(t=>t.replace('слова, компьютер.','слова, телефон.'));
  v=await call('autosave');assert.deepEqual([v.dirty,v.clash],[false,false]);
  assert.ok(file().includes('Абзац — телефон.[^1][^2]'));

  // Стёрли абзац с замечанием: замечание уходит в общие с началом стёртого текста.
  v=await call('select',{key:'u:1'});
  const gone=v.current.text;
  v=await edit('u:1',gone,'');
  v=await call('move',{direction:1});
  assert.deepEqual([v.current.key,v.current.text,v.total],['u:1',AR2,9],'the next paragraph takes the place');
  assert.ok((await doc()).includes('# Проба вычитки\n\n'+AR2+'\n\n## Раздел'),'no hole left: '+await doc());
  assert.ok((await doc()).includes('%%замечания\n1. [к удалённому: Первый абзац о доводе, исправлен. Вторая строка абзаца.] [к словам: исправлен.] Слово лишнее\n   ✓ Убрал слово\n   ↩ Не то: убери всё предложение\n%%'),'remark of a deleted paragraph goes to the general block: '+await doc());

  // Без связи: правка остаётся на телефоне и переживает перезапуск приложения.
  v=await edit('u:1',AR2,AR2+'.');
  offline=true;
  v=await call('autosave');assert.deepEqual([v.dirty,v.offline],[true,true]);
  assert.ok((await notices()).some(n=>/Нет связи/.test(n)));
  await page.close();page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
  await page.goto(pathToFileURL(path.join(tmp,'core.html')).href);await page.waitForFunction(()=>window.__ready===true);
  v=await call('boot',{reopen:true});
  assert.deepEqual([v.article,v.current.key,v.current.text,v.dirty,v.offline],[true,'u:1',AR2+'.',true,true],'reopened from the phone copy, on the same paragraph');
  offline=false;
  v=await call('autosave');assert.deepEqual([v.dirty,v.offline],[false,false]);
  assert.ok(file().includes(AR2+'.\n\n## Раздел'));

  // Итог: заголовок файла цел, арабский цел посимвольно, источник правды читает те же замечания.
  assert.ok(file().startsWith(front),'front matter kept');
  assert.ok(Buffer.from(file()).includes(Buffer.from(AR2+'.')),'Arabic bytes exact after everything');
  assert.deepEqual(remarks().map(x=>[x.kind,x.status,x.gone||'',x.phrase||'',x.text]),[
   ['gen','open','Первый абзац о доводе, исправлен. Вторая строка абзаца.','исправлен.','Слово лишнее'],['par','open','','','Пункт два непонятен']]);
  assert.deepEqual(v.remarks.list.map(x=>[x.kind,x.status,x.gone,x.phrase,x.text]),remarks().map(x=>[x.kind,x.status,x.gone||'',x.phrase||'',x.text]),'phone and source of truth agree');
  // Сторона Claude (`zametki вычитка все <файл>`) читает получившийся файл как обычную статью.
  const out=path.join(tmp,'Статья.md');fs.writeFileSync(out,file());
  const listed=execFileSync(process.execPath,[path.join(baza,'scripts/vychitka.mjs'),'все',out],{encoding:'utf8',env:{...process.env,ZAMETKI_REVIEW:path.join(tmp,'review')}});
  for(const part of ['Слово лишнее','Не то: убери всё предложение','Пункт два непонятен','Неясно, о каком хадисе речь'])assert.ok(listed.includes(part),'vychitka.mjs lists: '+part+'\n'+listed);

  // Любая команда перевода закрывает статью и уходит общему ядру.
  v=await call('native');assert.equal(v.article,true);
  v=await call('aiSettings');assert.ok(!v.article,'a translation command leaves the article');
  v=await call('status');assert.ok(!v.article);
  assert.deepEqual(errors,[]);
  console.log('PASS: phone article mode — list and open from GitHub; paragraph, list item and Arabic edits in place; remarks to a paragraph, to selected words, to a list item and general, written into the text in the «База» format and read back by remarks.ts; replies from the computer, accept, «не то», answer, edit; footnotes; merge with the computer, same-place clash never overwrites; deleted paragraph keeps its remark; offline copy survives a restart; front matter and Arabic intact; vychitka.mjs reads the result.');
 }finally{await browser.close();fs.rmSync(tmp,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exit(1);});
