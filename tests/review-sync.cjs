// Two isolated browser contexts = two devices with empty storage. Files live only
// behind an in-test fake GitHub API; no real account, network or user book is used.
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs'),vm=require('node:vm'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const url=pathToFileURL(path.join(__dirname,'../vychitka.html')).href;
const fm='---\ntitle: Раздел\nstatus: draft\ncustom: сохранить\n---\n\n';
const ar1='<!-- s001 -->\nالتَّوْحِيدُ أَصْلٌ.\n\n<!-- s002a -->\nالْجُزْءُ الْأَوَّلُ.\n\n<!-- s002b -->\nالْجُزْءُ الثَّانِي.\n\nفِقْرَةٌ بِلَا رَقْمٍ.\n\n<!-- s004 -->\nنِهَايَةٌ.';
const ru1='<!-- s001 -->\n## Заголовок\n\nЕдинобожие — основа.[^1]\n\n<!-- s002a -->\nПервая часть связки.\n\n<!-- s002b -->\nВторая часть связки.\n\nАбзац по порядку.\n\n<!-- s004 -->\nКонец.\n\n[^1]: Сноска к первому абзацу.';
const ar2='قَالَ.\n\nقَالَ.\n\nقَالَ.\n\nنِهَايَةُ الْبَابِ.\n\nخَاتِمَةٌ.';
const ru2='Сказал.\n\nСказал.\n\nСказал.\n\nКонец главы.\n\nЗаключение.';
const repo=new Map(Object.entries({'source/01.md':ar1,'translation/01.md':fm+ru1+'\n','source/02.md':ar2,'translation/02.md':'---\ntitle: Повторы\n---\n\n'+ru2+'\n'}).map(([k,text],i)=>[k,{text,sha:'init-'+i}]));
let shas=0;const puts=[];
async function github(route){
 const req=route.request(),u=new URL(req.url()),method=req.method(),prefix='/repos/fixture/book';
 const json=(body,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
 if(req.headers().authorization!=='Bearer test-token')return json({message:'Bad credentials'},401);
 if(u.pathname===prefix)return json({default_branch:'main'});
 const p=decodeURIComponent(u.pathname.slice((prefix+'/contents/').length));
 if(method==='GET'){
  const f=repo.get(p);
  if(f)return json({sha:f.sha,encoding:'base64',content:Buffer.from(f.text,'utf8').toString('base64')});
  const list=[...repo.keys()].filter(k=>k.startsWith(p+'/'));
  return list.length?json(list.map(k=>({name:k.split('/').at(-1),path:k,sha:repo.get(k).sha,type:'file'}))):json({message:'Not Found'},404);
 }
 if(method==='PUT'){
  const body=req.postDataJSON(),f=repo.get(p);
  if(f&&body.sha!==f.sha)return json({message:'sha does not match'},409);
  const sha='put-'+(++shas);repo.set(p,{text:Buffer.from(body.content,'base64').toString('utf8'),sha});puts.push(p);
  return json({content:{sha}});
 }
 return json({message:'unexpected'},405);
}
const marks=t=>t.match(/^<!-- vychitka-reviewed (?:s\d+ )?[a-f0-9]+ -->$/gm)||[];
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
 try{
  const errors=[];
  async function device(){
   const context=await browser.newContext({viewport:{width:1440,height:960}});await context.route('https://api.github.com/**',github);
   const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
   await page.goto(url);await page.waitForSelector('.editor');
   await page.evaluate(async()=>{await connectGitHub('fixture','book','main','test-token');});
   return page;
  }
  const open=(page,label)=>page.evaluate(async label=>{alignmentMode('off');await openBlock(state.blocks.find(b=>b.label===label));},label);
  const state=page=>page.evaluate(()=>reviewCatalogue().entries.map(e=>e.reviewed));
  const ruFile=label=>repo.get(`translation/${label}.md`).text;
  // ---- Computer (device A), before this version: an old ID mark in the file and browser-only marks.
  const a=await device();await open(a,'01');
  await a.evaluate(()=>{
   const docs=reviewLiveDocs(),entry=reviewCatalogue().entries.find(e=>e.translation?.id==='s004'),p=workPair(entry);
   const old=`<!-- vychitka-reviewed s004 ${reviewLegacyHash(reviewPairText(docs,p.picks,true))} -->\n`;
   const s=alignmentSlot('translation'),at=s.editor.value.indexOf('<!-- s004 -->');replaceEditorRange(s,at,at,old);
  });
  await a.evaluate(()=>saveAll());
  assert.deepEqual(await state(a),[false,false,false,true],'old-format file mark is still valid');
  await a.evaluate(()=>{
   const entries=reviewCatalogue().entries,r=notebook.data.reviews,pair=i=>workPair(entries[i]);
   r[workPairKey(pair(0))]=workPairSnapshot(pair(0));           // linked pair with a heading and a footnote
   r[workPairKey(pair(1))]='12:0badc0ffee';                     // the N:M text changed after review
   r[workPairKey(pair(2))]=workPairSnapshot(pair(2));           // ordinal pair without anchor
   r[workPairKey(pair(3))]=false;                               // unreviewed here, but marked in the book
   notebookPersist();
  });
  await open(a,'02');
  await a.evaluate(()=>{
   const entries=reviewCatalogue().entries,r=notebook.data.reviews,pair=i=>workPair(entries[i]);
   r[workPairKey(pair(0))]=workPairSnapshot(pair(0));
   r[workPairKey(pair(1))]=workPairSnapshot(pair(1));           // identical to pair 2: ambiguous
   r[workPairKey(pair(3))]='9:0123456789abcdef';
   // The same book opened earlier as a folder in this browser; and a different book with label 01.
   localStorage.setItem('vychitka.notebook.v1:folder:old-copy',JSON.stringify({docs:{},history:[],reviews:{[workPairKey(pair(4))]:workPairSnapshot(pair(4))}}));
   localStorage.setItem('vychitka.notebook.v1:folder:other-book',JSON.stringify({docs:{},history:[],reviews:{[JSON.stringify(['01','s001','',''])]:'5:other'}}));
   notebookPersist();
  });
  assert.deepEqual(await state(a),[false,false,false,false,false],'browser records alone never mark the book');
  await open(a,'01');
  assert.deepEqual(await state(a),[false,false,false,true],'old local false does not hide the book mark');
  // The notice offers migration; the report explains each kind of record.
  assert.match(await a.locator('#reviewMigrationNotice').innerText(),/прежние отметки проверки \(6\)/);
  await a.locator('#reviewMigrationNotice').getByRole('button',{name:'Перенести в книгу…'}).click();
  await a.waitForFunction(()=>/Можно перенести/.test($('reviewMigrationStatus').textContent));
  const report=await a.locator('#workbenchContent').innerText();
  assert.match(report,/Можно перенести отметок: 4/);assert.match(report,/другой рабочей копии/);
  assert.match(report,/01 · Раздел — перенести: 2 · текст изменился после проверки: 1 · в книге отмечено, в браузере снято: 1/);
  assert.match(report,/02 · Повторы — перенести: 2 · текст изменился после проверки: 1 · неоднозначно: 1/);
  assert.ok(!report.includes('other'),'another book with the same label is ignored');
  const putsBefore=puts.length;
  await a.locator('#reviewMigrationRun').click();
  await a.waitForFunction(()=>/Перенесено отметок: 4/.test($('reviewMigrationStatus').textContent));
  assert.match(await a.locator('#reviewMigrationStatus').innerText(),/Записано файлов: 2\./);
  assert.deepEqual(puts.slice(putsBefore).sort(),['translation/01.md','translation/02.md']);
  assert.equal(repo.get('source/01.md').text,ar1);assert.equal(repo.get('source/02.md').text,ar2);
  assert.ok(ruFile('01').startsWith(fm),'front matter and unknown keys preserved');
  assert.equal(marks(ruFile('01')).length,3);assert.equal(marks(ruFile('02')).length,2);
  assert.ok(ruFile('01').includes('<!-- vychitka-reviewed s001 '),'linked pair keeps its ID');
  assert.deepEqual(await state(a),[true,false,true,true]);
  assert.equal(await a.evaluate(()=>slotDirty(alignmentSlot('translation'))),false,'open clean section saved by the same action');
  // Repeat: nothing new, no duplicates.
  await a.locator('#workbenchClose').click();await a.evaluate(()=>showReviewMigration());
  await a.waitForFunction(()=>/уже в книге/.test($('reviewMigrationStatus').textContent));
  assert.match(await a.locator('#reviewMigrationStatus').innerText(),/Все действительные отметки уже в книге: 4/);
  assert.equal(await a.locator('#reviewMigrationRun').count(),0);
  // Explicit choice: remove the book mark that was unreviewed in this browser.
  await a.locator('#reviewMigrationUnmark').click();
  await a.waitForFunction(()=>/Снято отметок в книге: 1/.test($('reviewMigrationStatus').textContent));
  assert.equal(marks(ruFile('01')).length,2);assert.deepEqual(await state(a),[true,false,true,false]);
  await a.locator('#workbenchClose').click();
  // ---- Phone (device B): clean storage, the same saved version.
  const b=await device();await open(b,'01');
  assert.deepEqual(await state(b),[true,false,true,false]);
  await open(b,'02');assert.deepEqual(await state(b),[true,false,false,false,true]);
  // Review the two-paragraph link once, unreview the ordinal pair, save.
  await open(b,'01');
  await b.evaluate(()=>{focusPick('translation',1);alignmentMode('focus');workReviewNext();});
  assert.equal(await b.evaluate(()=>(alignmentSlot('translation').editor.value.match(/vychitka-reviewed s002 /g)||[]).length),1);
  await b.evaluate(()=>{focusPick('translation',3);workUnreview();});
  assert.deepEqual(await state(b),[true,true,false,false]);
  await b.evaluate(()=>saveAll());
  assert.equal(marks(ruFile('01')).length,2);assert.ok(ruFile('01').includes('vychitka-reviewed s002 '));
  // ---- Computer reopens the section: both the mark and the removal arrived.
  await open(a,'01');assert.deepEqual(await state(a),[true,true,false,false]);
  // Any change of either side of a pair requires review again; restoring the text restores it.
  const change=async(role,from,to,expected,message)=>{
   await a.evaluate(({role,from,to})=>{const s=alignmentSlot(role),i=s.editor.value.indexOf(from);replaceEditorRange(s,i,i+from.length,to);},{role,from,to});
   assert.deepEqual(await state(a),expected,message);
   await a.evaluate(({role,from,to})=>{const s=alignmentSlot(role),i=s.editor.value.indexOf(to);replaceEditorRange(s,i,i+to.length,from);},{role,from,to});
   assert.deepEqual(await state(a),[true,true,false,false],message+' (restored)');
  };
  await change('translation','Вторая часть связки.','Вторая часть связки!',[true,false,false,false],'second part of the link');
  await change('translation','## Заголовок','## Новый заголовок',[false,true,false,false],'heading');
  await change('translation','Сноска к первому абзацу.','Другая сноска.',[false,true,false,false],'referenced footnote');
  await change('source','الْجُزْءُ الْأَوَّلُ.','الْجُزْءُ الْأَوَّلُ،',[true,false,false,false],'Arabic original');
  // A review line itself does not reset any review.
  // Translation paragraphs: 0 s001, 1–2 the s002 link, 3 ordinal pair, 4 s004.
  await a.evaluate(()=>{focusPick('translation',4);alignmentMode('focus');workReviewNext();});
  assert.deepEqual(await state(a),[true,true,false,true]);
  await a.evaluate(()=>{focusPick('translation',3);workReviewNext();});
  assert.deepEqual(await state(a),[true,true,true,true]);
  // ---- Conflict: the phone saved first; the computer's save must not overwrite it.
  await b.evaluate(()=>{const s=alignmentSlot('translation'),i=s.editor.value.indexOf('Конец.');replaceEditorRange(s,i,i,'Итак. ');});
  await b.evaluate(()=>saveAll());
  const phoneVersion=ruFile('01');
  await a.evaluate(()=>saveAll());
  assert.equal(ruFile('01'),phoneVersion,'external change is never overwritten');
  assert.equal(await a.evaluate(()=>slotDirty(alignmentSlot('translation'))),true,'computer keeps its marks unsaved');
  assert.ok(await a.evaluate(()=>Object.values(notebook.data.docs).some(d=>d.label==='01'&&(d.text.match(/vychitka-reviewed/g)||[]).length===4)));
  await open(a,'01');
  assert.equal(await a.locator('#draftConflictNotice').isVisible(),true,'conflict copy offered for comparison');
  // ---- Library format: review lines never land inside a sector or footnote for the reader.
  const lib=await a.evaluate(()=>{
   const text='<!-- s001 -->\nОдин.\n<!-- s002 -->\nДва.\n\n<!-- fn1 -->\nСноска.\n\n<!-- s003 -->\nТри.',src='<!-- s001 -->\nوَاحِدٌ.\n\n<!-- s002 -->\nاثْنَانِ.\n\n<!-- s003 -->\nثَلَاثَةٌ.';
   const docs=reviewDocs({source:src,translation:text});let out=text;
   const picks=id=>withAlignmentDocs(docs,()=>({source:alignmentGroup('source',id),translation:alignmentGroup('translation',id)}));
   out=reviewApplyText(out,[...reviewMarkEdits(docs,picks('s002'),'s002',true),...reviewMarkEdits(docs,picks('s003'),'s003',true)]);
   const after=reviewDocs({source:src,translation:out});
   return {out,valid:['s002','s003'].map(id=>reviewPairValid(after,withAlignmentDocs(after,()=>({source:alignmentGroup('source',id),translation:alignmentGroup('translation',id)})),id))};
  });
  assert.deepEqual(lib.valid,[true,true]);assert.match(lib.out,/^<!-- vychitka-reviewed s003 [a-f0-9]{16} -->\n<!-- vychitka-reviewed s002 /);
  const parser=path.join(__dirname,'../../chitalka-parallel/parser.js');
  if(fs.existsSync(parser)){
   const reader={};vm.createContext(reader);vm.runInContext(fs.readFileSync(parser,'utf8'),reader);
   const items=reader.parseFile(lib.out);assert.ok(items.every(i=>!i.paras.join('\n').includes('vychitka')),'reader shows no service line');
   assert.deepEqual(JSON.parse(JSON.stringify(items.map(i=>i.paras.join('|')))),['Один.','Два.','Сноска.','Три.']);
  }
  if(process.env.REVIEW_SYNC_DUMP)fs.writeFileSync(process.env.REVIEW_SYNC_DUMP,[...repo].map(([k,f])=>`=== ${k}\n${f.text}`).join('\n')+`\n=== library\n${lib.out}\n`);
  assert.deepEqual(errors,[]);
  console.log('PASS: review lines in book files; save + clean second device via fake GitHub; unreview travels; N:M link once; heading/footnote/Arabic/text edits invalidate; review lines never reset reviews; legacy browser marks migrate (own + other copy, other sections, stale, ambiguous, repeat without duplicates, explicit unmark); old ID marks valid; conflicts never overwrite; reader-safe placement.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
