// Isolated browser and in-memory documents. No real books or API requests.
const assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const ar='التَّوْحِيدُ أَصْلٌ.',ru='Единобожие — основа.';
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:960}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(pathToFileURL(path.join(__dirname,'../vychitka.html')).href);await page.waitForSelector('.editor');
  for(const mode of ['folder','library'])for(const action of ['focus','match'])for(const question of ['note','source','translation']){
   const id=[mode,action,question].join('-');
   await page.evaluate(async({mode,action,question,id,ar,ru})=>{
    await notebookOpen('test',null,id);
    const anchor=action==='match'?'<!-- s001 -->\n':'';
    const source=anchor+ar+(question==='source'?' ==?مَا الْمَعْنَى؟==':''),translation=anchor+ru+(question==='translation'?' ==?Уточнить термин==':'');
    const chapter={file:'test',title:{ru:'Тест'},status:'draft'};
    state.mode=mode;state.book={srcRtl:true,transRtl:false,single:false,data:{chapters:[chapter]},
     handle:{getFileHandle:async()=>({createWritable:async()=>({write:async text=>files.set('book',text),close:async()=>{}})})}};
    window.files=new Map([['ar',source],['ru',mode==='folder'?'---\ntitle: Тест\nstatus: draft\ncustom: сохранить\n---\n\n'+translation+'\n':translation]]);
    state.fs={kind:'test',read:async h=>files.get(h),write:async(h,t)=>files.set(h,t),ensureWrite:async()=>true};
    state.layout=[{role:'source'},{role:'translation'}];
    state.blocks=[{label:'test',title:'Тест',status:'draft',chapter,srcHandle:'ar',trHandle:'ru'}];
    await openBlock(state.blocks[0]);focusPick('translation',0);alignmentMode(action);
    window.originalSource=alignmentSlot('source').editor.value;
    window.originalTranslation=alignmentSlot('translation').editor.value;
    window.originalEditor=alignmentSlot('translation').editor;
    if(question==='note'){
     const p=workPair();
     notebook.data.notes.push({id:'resolved',pair:p,text:'Первый вопрос',resolved:true},
      {id:'open',pair:p,text:'Уточнить термин.',resolved:false});
     notebookPersist();reviewStateChanged();
    }
   },{mode,action,question,id,ar,ru});
   if(action==='focus')await page.locator('#focusReview').click();
   else {await page.locator('#pairMenu summary').click();await page.locator('#pairReview').click();}
   assert.equal(await page.evaluate(()=>!!workPairReviewed(workPair())),true,id+' paragraph can be reviewed');
   assert.equal(await page.evaluate(()=>reviewCatalogue().pending.length),0,id+' excluded from pending paragraphs');
   assert.equal(await page.evaluate(()=>alignmentSlot('source').editor.value===originalSource),true,id+' exact Arabic');
   assert.equal(await page.evaluate(()=>alignmentSlot('translation').editor===originalEditor),true,id+' same editor');
   // Both buttons add one service line; the paragraph text stays exactly the same.
   assert.equal(await page.evaluate(()=>reviewStripMarks(alignmentSlot('translation').editor.value)===originalTranslation),true,id+' only a review line added');
   if(question==='note'){
    assert.equal(await page.evaluate(()=>workPairNote(workPair()).resolved),false);
    await page.evaluate(()=>showQuestionQueue());
    assert.ok((await page.locator('#workbenchContent').textContent()).includes('Уточнить термин.'));
    await page.locator('#workbenchClose').click();
   }else assert.equal(await page.evaluate(question=>hasLiveMarker(alignmentSlot(question).editor.value),question),true);
   const disk=await page.evaluate(()=>[...files]);
   await page.evaluate(()=>setStatus('verified'));
   assert.equal(await page.evaluate(()=>state.current.status),'draft',id+' document remains draft');
   assert.equal(await page.evaluate(()=>state.current.chapter.status),'draft',id+' chapter metadata unchanged');
   assert.deepEqual(await page.evaluate(()=>[...files]),disk,id+' blocked action writes nothing');
   // Only closing the question permits the document-level status.
   await page.evaluate(question=>{
    if(question==='note')notebook.data.notes.find(n=>n.id==='open').resolved=true;
    else {const s=alignmentSlot(question);replaceEditorRange(s,0,s.editor.value.length,s.editor.value.replace(/ ==\?[\s\S]*?==/,''));}
    notebookPersist();reviewStateChanged();
   },question);
   if(question!=='note')assert.equal(await page.evaluate(()=>!!workPairReviewed(workPair())),false,id+' text edits still invalidate review');
   await page.evaluate(()=>setStatus('verified'));
   assert.equal(await page.evaluate(()=>state.current.status),'verified',id+' document can be verified after resolution');
   if(mode==='folder')assert.ok((await page.evaluate(()=>files.get('ru'))).includes('status: verified\ncustom: сохранить'));
   else assert.equal(await page.evaluate(()=>JSON.parse(files.get('book')).chapters[0].status),'verified');
  }
  assert.deepEqual(errors,[]);
  console.log('PASS: independent paragraph review in Focus and Match; notes and inline questions in either text; preserved Arabic/editor/question queue; document guards in folder and library; verification after resolution; text-edit invalidation.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
