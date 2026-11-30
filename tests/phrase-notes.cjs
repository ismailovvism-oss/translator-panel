// Selected-word annotations share the book notes file. All books here live in memory.
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
  const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
  try{
    const page=await browser.newPage({viewport:{width:1440,height:960}}),errors=[];
    page.on('pageerror',e=>errors.push(e.message));await page.route(/^https?:/,r=>r.abort());
    const ar='<!-- s001 -->\nإِيمَانٌ وَعَمَلٌ.\n\n<!-- s002 -->\nوَالْخَبَرُ حَقٌّ.';
    const ru='<!-- s001 -->\nСмысл слова. Другой смысл слова.\n\n<!-- s002 -->\nЕго высказывание истинно. ==?старый вопрос==';
    const url=pathToFileURL(path.join(__dirname,'../vychitka.html')).href;
    await page.goto(url);await page.waitForSelector('.editor');
    await page.evaluate(async({ar,ru})=>{
      await notebookOpen('test',null,'phrase-annotations');
      window.files=new Map([['ar',ar],['ru',ru]]);window.writes=[];
      state.fs={kind:'local',notesFile:true,read:async key=>files.get(key),write:async(key,v)=>{writes.push(key);files.set(key,v);},
        ensureWrite:async()=>true,getFile:async(dir,name,create)=>{if(dir)throw Error('unexpected path');
          if(!files.has(name)){if(!create)throw new DOMException('missing','NotFoundError');files.set(name,'');}return name;}};
      state.mode='library';state.book={single:false,srcRtl:true,transRtl:false,srcLang:'ar',transLang:'ru'};
      state.layout=[{role:'source'},{role:'translation'}];state.blocks=[{label:'01',title:'Демо',status:'draft',srcHandle:'ar',trHandle:'ru'}];
      await openBlock(state.blocks[0]);alignmentMode('off');normalOpenEntry(reviewCatalogue().entries[0]);await notesFilePull();
    },{ar,ru});
    const select=async(role,phrase,last=false)=>page.evaluate(({role,phrase,last})=>{
      const ed=alignmentSlot(role).editor;ed.focus();const pos=last?ed.value.lastIndexOf(phrase):ed.value.indexOf(phrase);
      if(pos<0)throw Error('Phrase absent');ed.setSelectionRange(pos,pos+phrase.length);if(!alignment.mode)normalPick(alignmentSlot(role));
    },{role,phrase,last});
    const close=()=>page.locator('#workbenchClose').click(),body=()=>page.evaluate(()=>PAIR_ROLES.map(r=>alignmentSlot(r).editor.value));
    const noteForSelection=async()=>{
      await page.locator('#rail-tab-actions').click();
      await page.locator('#rail-pane-actions [data-md="question"]').click();
    };
    await select('translation','слова',true);
    await noteForSelection();
    assert.equal(await page.locator('#workbenchTitle').textContent(),'Заметка к фразе');
    assert.equal(await page.locator('#noteRequiresResolution').isChecked(),true);
    assert.equal(await page.locator('#workbench .note-quote blockquote').innerText(),'слова');
    await page.locator('#pairQuestionText').fill('Уточни это употребление.');
    await page.waitForFunction(()=>JSON.parse(files.get(NOTES_FILE)||'{}').notes?.[0]?.quote?.text==='слова');
    assert.deepEqual(await body(),[ar,ru]);
    await close();
    assert.equal(await page.locator('.bd-note-phrase').count(),1);
    assert.equal(await page.locator('.bd-note-phrase').innerText(),'слова');
    const check=await page.evaluate(()=>{
      const q=reviewCatalogue().notes.find(item=>item.noteId);
      const doc=JSON.parse(files.get(NOTES_FILE));
      const external=notesExternalMarkdown({items:[q],warnings:[],name:'notes.md',at:0,label:'01'});
      const legacy=reviewCatalogue().notes.find(item=>item.kind==='inline');
      return {quote:doc.notes[0].quote,at:q.quoteAt,pos:alignmentSlot('translation').editor.value.lastIndexOf('слова'),
        prompt:JSON.parse(questionPrompt(q).split('Данные для разбора:\n').at(-1)).quote,external,
        legacyStable:questionFingerprint(legacy)===workFingerprint(JSON.stringify([legacy.text,legacy.context,legacy.problem]))};
    });
    assert.equal(check.quote.role,'translation');assert.equal(check.at,check.pos);assert.ok(check.legacyStable);
    assert.deepEqual(check.prompt,{role:'translation',text:'слова',foundInCurrentText:true});assert.match(check.external,/Фраза в переводе/);
    // Reload and reconstruct the notes from the JSON alone, as a separate desktop client would.
    await page.evaluate(async()=>{
      notebook.data.notes=[];delete notebook.data.notesFileBase;notesDisk={};await notesFilePull();
      showSectionQuestions();
    });
    await page.waitForSelector('[data-questions-ready=true]');
    const card=page.locator('.question-card').filter({hasText:'Уточни это употребление.'});
    assert.equal(await card.locator('blockquote').innerText(),'слова');
    await card.getByRole('button',{name:'К фразе',exact:true}).click();
    assert.equal(await page.evaluate(()=>alignmentSlot('translation').editor.selectionStart),ru.lastIndexOf('слова'));
    // The shared form also accepts a source selection in Focus with all diacritics intact.
    await page.evaluate(()=>{reviewOpenEntry(reviewCatalogue().entries[0]);openWorkFocus();});
    await select('source','إِيمَانٌ');
    await page.locator('#rail-tab-notes').click();
    await page.locator('#rail-notes-overview').getByRole('button',{name:'Новая заметка'}).click();
    assert.equal(await page.locator('#workbench .note-quote blockquote').innerText(),'إِيمَانٌ');
    assert.equal(await page.locator('#noteRequiresResolution').isChecked(),false);
    await page.locator('#pairQuestionText').fill('Слово в оригинале.');await close();
    assert.equal(await page.evaluate(()=>notebook.data.notes.length),2);
    assert.deepEqual(await body(),[ar,ru]);
    // An edited excerpt must not silently jump to its surviving identical copy.
    const gone=await page.evaluate(()=>{
      const slot=alignmentSlot('translation');
      slot.editor.value=slot.editor.value.replace('Другой смысл слова','Другая формулировка');
      slot.editor.dispatchEvent(new Event('input',{bubbles:true}));
      return reviewCatalogue().notes.find(n=>n.text==='Уточни это употребление.').quoteAt;
    });
    assert.equal(gone,-1);
    // A note can name the translation alone without guessing the corresponding source.
    await page.evaluate(()=>{
      alignmentMode('off');const e=alignmentSlot('translation').editor;
      e.value+='\n\n<!-- s009 -->\nОсобое слово';e.dispatchEvent(new Event('input',{bubbles:true}));
    });
    await select('translation','Особое слово');
    await noteForSelection();
    assert.equal(await page.locator('#workbenchTitle').textContent(),'Заметка к фразе');
    await page.locator('#pairQuestionText').fill('Уточнить здесь');await close();
    const one=await page.evaluate(()=>{
      const note=notebook.data.notes.find(n=>n.text==='Уточнить здесь'),q=reviewCatalogue().notes.find(n=>n.noteId===note.id);
      return {anchor:note.pair.anchor,other:note.pair.source,pending:q.pending,context:q.context.source.current,
        reason:q.problem,side:q.unpaired,at:q.quoteAt,actual:alignmentSlot('translation').editor.value.indexOf('Особое слово')};
    });
    assert.deepEqual(one.anchor,{role:'translation',id:'s009'});
    assert.deepEqual([one.other,one.context,one.reason,one.side,one.pending,one.at],['','','','translation',true,one.actual]);
    await page.evaluate(()=>showSectionQuestions());
    const oneCard=page.locator('.question-card').filter({hasText:'Уточнить здесь'});
    await oneCard.getByRole('button',{name:'К фразе',exact:true}).click();
    assert.deepEqual(await page.evaluate(()=>({a:alignment.picks.source,s:alignmentSlot('translation').editor.selectionStart})),{a:null,s:one.actual});
    assert.match((await body())[1],/Особое слово$/);
    // After genuine pairing the same note opens with the new opposite side as context.
    await page.evaluate(()=>{
      const e=alignmentSlot('source').editor;e.value+='\n\n<!-- s009 -->\nكَلِمَةٌ خَاصَّةٌ.\n\n<!-- s011 -->\nمُفْرَدَةٌ';
      e.dispatchEvent(new Event('input',{bubbles:true}));
    });
    await select('translation','Особое слово');
    await noteForSelection();
    assert.equal(await page.locator('#pairQuestionText').inputValue(),'Уточнить здесь');await close();
    await select('source','مُفْرَدَةٌ');
    await page.locator('#rail-tab-actions').click();await page.locator('#normalQuestion').click();
    assert.equal(await page.locator('#workbench .note-quote blockquote').innerText(),'مُفْرَدَةٌ');
    await page.locator('#pairQuestionText').fill('Пока только арабский.');await close();
    const sourceOnly=await page.evaluate(()=>{
      const note=notebook.data.notes.find(n=>n.text==='Пока только арабский.');
      const q=reviewCatalogue().notes.find(n=>n.noteId===note.id);
      const other=reviewCatalogue().notes.find(n=>n.text==='Уточнить здесь');
      return [q.unpaired,q.context.translation.current,note.pair.anchor.id,other.context.source.current.includes('كَلِمَةٌ خَاصَّةٌ')];
    });
    assert.deepEqual(sourceOnly,['source','','s011',true]);
    // Cancel an empty selection note, then save it once with a single explicit click.
    const count=()=>page.evaluate(()=>notebook.data.notes.length),initial=await count(),unchanged=await body();
    await select('source','وَعَمَلٌ');await noteForSelection();
    assert.equal(await page.getByRole('button',{name:'Оставить пометку',exact:true}).isVisible(),true);
    await close();assert.equal(await count(),initial);
    await select('source','وَعَمَلٌ');await noteForSelection();
    await page.getByRole('button',{name:'Оставить пометку',exact:true}).click();
    assert.equal(await count(),initial+1);
    const short=await page.evaluate(()=>notebook.data.notes.at(-1));
    assert.equal(short.quote.text,'وَعَمَلٌ');assert.equal(short.text,'Проверить эту фразу.');assert.equal(short.requiresResolution,true);
    await select('source','وَعَمَلٌ');await noteForSelection();
    assert.equal(await page.getByRole('button',{name:'Оставить пометку',exact:true}).count(),0);
    await page.getByRole('button',{name:'Готово',exact:true}).click();assert.equal(await count(),initial+1);
    await select('translation','Смысл');await page.locator('#rail-tab-actions').click();await page.locator('#normalQuestion').click();
    await page.getByRole('button',{name:'Оставить пометку',exact:true}).click();
    const comment=await page.evaluate(()=>notebook.data.notes.at(-1));
    assert.equal(comment.quote.text,'Смысл');assert.equal(comment.requiresResolution,false);assert.equal(comment.text,'Вернуться к этой фразе.');
    assert.deepEqual(await body(),unchanged);assert.deepEqual(errors,[]);
    console.log('Phrase notes OK: exact quote, focus, legacy markers, saved JSON, UI/AI contexts and single-sided notes');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
