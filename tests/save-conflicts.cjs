// Real editor in an isolated browser; in-memory disk, no user files or API calls.
const assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const source='التَّوْحِيدُ أَصْلٌ.\n\nثَانِي فِقْرَةٍ.\n';
const body='Первый перевод.\n\nВторой перевод.';
const fm='---\ntitle: Тест\nstatus: draft\ncustom: сохранить\n---\n\n';
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
 try{
  const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(pathToFileURL(path.join(__dirname,'../vychitka.html')).href);await page.waitForSelector('.editor');
  async function fixture(mode,id=mode){
   await page.evaluate(async({mode,id,source,raw})=>{
    await notebookOpen('test',null,'save-'+id);
    window.files=new Map([['ar',source],['ru',raw]]);window.writes=[];
    state.mode=mode;state.book=mode==='library'?{srcRtl:true,transRtl:false,single:false}:null;
    state.fs={read:async h=>files.get(h),write:async(h,t)=>{writes.push([h,t]);files.set(h,t);},ensureWrite:async()=>true,getFile:async dir=>dir==='source'?'ar':'ru'};
    state.layout=[{role:'source'},{role:'translation'}];
    state.blocks=[{label:'test',title:'Тест',status:'draft',srcHandle:'ar',trHandle:'ru'}];
    await openBlock(state.blocks[0]);
   },{mode,id,source,raw:(mode==='folder'?fm:'')+'\n'+body+'\n\n  \n'});
  }
  const edit=async text=>page.evaluate(text=>{const s=alignmentSlot('translation');replaceEditorRange(s,0,s.editor.value.length,text);},text);
  const disk=()=>page.evaluate(()=>files.get('ru'));
  const dirty=()=>page.evaluate(()=>slotDirty(alignmentSlot('translation')));
  const plain=async()=>page.evaluate(()=>state.mode==='folder'?splitFrontmatter(files.get('ru')).body.replace(/^\n+/,''):files.get('ru'));
  // First save of a normal Markdown file ending in a newline, then repeated saves
  // with extra blank lines. The loader and all save paths must agree on the base.
  for(const mode of ['folder','library','file']){
   await fixture(mode);await edit(body.replace('Первый','Исправленный')+'\n\n');
   await page.evaluate(()=>saveAll());assert.equal(await dirty(),false,mode+' first save');
   assert.equal(await plain(),body.replace('Первый','Исправленный')+'\n\n');
   await edit(body+'\n\n');await page.evaluate(()=>saveTranslation());assert.equal(await dirty(),false,mode+' repeat save');
   // A line-ending conversion or boundary blank line alone is not a content conflict.
   await page.evaluate(()=>files.set('ru',files.get('ru').replace(/\n/g,'\r\n')+'\r\n'));
   await edit(body+' После проверки.\n');await page.evaluate(()=>saveAll());assert.equal(await dirty(),false,mode+' CRLF save');
   assert.equal(await page.evaluate(()=>files.get('ar')),source);
   // Recovery of a pre-fix draft: base still contains the editor's trailing newlines,
   // while opening the on-disk body strips them. Reload must keep the user's phrase.
   await edit(body+' Моя несохранённая фраза.\n');
   const before=await disk();
   await page.evaluate(async()=>{notebookCapture(true);await renderSlots({reload:true});});
   assert.equal(await page.evaluate(()=>alignmentSlot('translation').editor.value),body+' Моя несохранённая фраза.\n');
   assert.equal(await page.evaluate(()=>notebook.conflicts.size),0,mode+' draft recovery');
   assert.equal(await disk(),before);
   // Save an inactive chapter draft as well, without rewriting raw file modes as YAML.
   await page.evaluate(async()=>{captureDrafts();await saveDraftByKey('test translation');});
   assert.equal(await plain(),body+' Моя несохранённая фраза.\n');
   if(mode!=='folder')assert.ok(!(await disk()).startsWith('---'));
   // A real edit of the same paragraph elsewhere still blocks every save path, retaining both versions.
   await page.evaluate(async()=>{state.drafts.clear();await renderSlots({reload:true});});
   await edit(body+' Новая правка.');
   await page.evaluate(()=>files.set('ru',files.get('ru').replace('Второй перевод.','Второй перевод из Obsidian.')));
   const external=await disk();
   await page.evaluate(()=>saveAll());assert.equal(await disk(),external);assert.equal(await dirty(),true);
   await page.evaluate(()=>saveTranslation());assert.equal(await disk(),external);
   const blocked=await page.evaluate(async()=>{captureDrafts();try{await saveDraftByKey('test translation');return false;}catch{return true;}});
   assert.equal(blocked,true);assert.equal(await disk(),external);
   assert.ok(await page.evaluate(()=>notebook.data.docs['test translation'].text.includes('Новая правка')));
  }
  // An edit of another paragraph made elsewhere merges with the local one in every save path.
  for(const mode of ['folder','library','file']){
   await fixture(mode,'merge-'+mode);
   await edit(body+' Своя правка.');
   await page.evaluate(()=>files.set('ru',files.get('ru').replace('Первый перевод.','Первый перевод с телефона.')));
   await page.evaluate(()=>saveAll());
   const both='Первый перевод с телефона.\n\nВторой перевод. Своя правка.';
   assert.equal(await dirty(),false,mode+' merged save');assert.equal(await plain(),both,mode+' both edits on disk');
   assert.equal(await page.evaluate(()=>alignmentSlot('translation').editor.value),both,mode+' merged text shown');
   if(mode==='folder')assert.ok((await disk()).includes('custom: сохранить'),'fresh YAML kept');
   // An inactive chapter draft merges the same way.
   await edit(both+' Ещё.');
   await page.evaluate(()=>captureDrafts());
   await page.evaluate(()=>files.set('ru',files.get('ru').replace('Первый перевод с телефона.','Первый — снова телефон.')));
   await page.evaluate(()=>saveDraftByKey('test translation'));
   assert.equal(await plain(),'Первый — снова телефон.\n\nВторой перевод. Своя правка. Ещё.',mode+' draft merged');
   assert.equal(await page.evaluate(()=>files.get('ar')),source);
  }
  // Metadata actions must preserve fresh unknown YAML and never overwrite a text conflict.
  await fixture('folder','metadata');await edit(body+'\n\n');await page.evaluate(()=>saveTranslation());
  await page.evaluate(()=>files.set('ru',files.get('ru').replace('custom: сохранить','custom: новое значение\nadded: оставить')));
  await page.evaluate(()=>setStatus('review'));assert.equal(await dirty(),false);
  assert.ok((await disk()).includes('status: review\ncustom: новое значение\nadded: оставить'));
  await page.evaluate(async()=>{els.bhTitle.value='Новый заголовок';await saveTitle();});
  assert.ok((await disk()).includes('title: Новый заголовок'));assert.ok((await disk()).includes('added: оставить'));
  await edit(body+' Несохранённое.');
  await page.evaluate(()=>files.set('ru',files.get('ru').replace('Первый','Внешний')));const external=await disk();
  await page.evaluate(()=>setStatus('verified'));assert.equal(await disk(),external);
  assert.equal(await page.evaluate(()=>state.current.status),'review');
  await page.evaluate(async()=>{els.bhTitle.value='Другой заголовок';await saveTitle();});assert.equal(await disk(),external);
  assert.equal(await dirty(),true);assert.equal(await page.evaluate(()=>state.current.title),'Новый заголовок');
  // Meaningful internal whitespace, punctuation and Arabic marks are never folded away.
  assert.deepEqual(await page.evaluate(()=>[
   savedBodiesEqual('Слово  слово.','Слово слово.','translation'),
   savedBodiesEqual('فِقْرَةٍ.','فِقْرَة.','translation'),
   savedBodiesEqual('أَوَّلُ\n','أَوَّلُ','source'),
   savedBodiesEqual('Вариант\n','Вариант','variant')
  ]),[false,false,false,false]);
  assert.deepEqual(errors,[]);
  console.log('PASS: first/repeated save in folder/library/file, CRLF + boundary whitespace, old draft recovery, inactive drafts, same-paragraph external conflicts block, other-paragraph edits merge (live and drafts), fresh YAML + metadata guards, Arabic integrity.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
