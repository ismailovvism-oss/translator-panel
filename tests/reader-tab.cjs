// Real reader tab and editor entry points; all book data is in memory.
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const paragraphs = Array.from({length:22}, (_,i) => {
  const id = 's' + String(i+1).padStart(3,'0');
  return '<!-- '+id+' -->\n' + 'Перевод абзаца '+(i+1)+'. '.repeat(10) + 'Слова для прокрутки. '.repeat(6);
});
const arabic = 'فِقْرَةٌ مَعَ تَشْكِيلٍ';
const term = '[`хабар`](glossary.md#%D1%85%D0%B0%D0%B1%D0%B0%D1%80)';
paragraphs[0] = '# Заголовок читателя\n\n<!-- vychitka-reviewed s001 0123456789abcdef -->\n<!-- s001 -->\n'
  + '**Первый** абзац про '+term+'[^имя]. ==?убрать вопрос==\n\n<!-- note -->\n'
  + 'тайная заметка\n> [!caution] Шарх: [[400-О термине|О термине]]\n<!-- /note -->';
paragraphs[1] = '<!-- s002 -->\n> [!tip]- Пояснение\n> *Внутри* цитаты.';
paragraphs[2] += ' <img src=x onerror="window.hacked=true"> [ловушка](javascript:alert(1))';
const translation=paragraphs.join('\n\n')+'\n\n[^имя]: Первая строка.\n\n    Вторая строка '+arabic+'.';
const longNote='Развёрнутый комментарий. '.repeat(135);
const native='<!-- s090a -->\n**Иной раздел**\n\n<!-- s090b -->\nЧитаемый абзац[^7]. Ещё ссылка[^8].\n\n<!-- fn7 -->\nСноска семь. Вложенное примечание[^8].\n\n'+longNote+'Последняя строка.\n\n<!-- fn8 -->\nСноска восемь.';
(async () => {
  const browser = await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
  try {
    const page=await browser.newPage({viewport:{width:1400,height:930}}),errors=[],network=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route(/^https?:/,route=>{network.push(route.request().url());return route.abort();});
    await page.addInitScript(()=>localStorage.setItem('vychitka-autosync','off'));
    await page.goto(pathToFileURL(path.resolve(__dirname,'../vychitka.html')).href);
    await page.waitForSelector('.editor');
    await page.evaluate(async ({translation,arabic})=>{
      await notebookOpen('test',null,'reader-tab');
      state.mode='folder';state.rootHandle=null;state.book=null;
      const files=new Map([['ar',arabic],['ru',translation],['translation/1/glossary.md','## хабар\n**Хабар** — высказывание.[^слово]\n\n[^слово]: Только для статьи.'],
        ['summary/400-О термине.md','---\ntitle: О термине\n---\nПолезный *шарх*.']]);
      window.readerWrites=[];
      state.fs={kind:'test',read:async h=>{if(!files.has(h))throw Error('Нет файла');return files.get(h);},
        list:async dir=>dir==='summary'?[{name:'400-О термине.md',handle:'summary/400-О термине.md'}]:[],
        getFile:async(dir,file)=>[dir,file].filter(Boolean).join('/'),write:async h=>readerWrites.push(h)};
      state.layout=[{role:'source'},{role:'translation'}];
      state.blocks=[{label:'390-395',title:'Раздел для читателя',srcHandle:'ar',trHandle:'ru'}];
      await openBlock(state.blocks[0]);alignmentMode('off');notebook.data.actionRailOpen=true;refreshNormalWork();
      window.trEditor=state.transSlot.editor;
    },{translation,arabic});
    const box=page.locator('#rail-reader-overview');
    await page.locator('#rail-tab-reader').click();
    assert.equal(await box.locator('.reader-sector').count(),22);
    const rail=page.locator('#actionRail'),width=(await rail.boundingBox()).width;
    await page.locator('#readerWidth').click();
    assert.ok((await rail.boundingBox()).width>width+100);
    await page.locator('#rail-tab-actions').click();
    assert.equal((await rail.boundingBox()).width,width);
    await page.locator('#rail-tab-reader').click();
    assert.ok((await rail.boundingBox()).width>width+100);
    await page.locator('#readerWidth').click();
    assert.equal((await rail.boundingBox()).width,width);
    assert.ok(await box.getByText('Заголовок читателя',{exact:true}).isVisible());
    assert.ok(await box.locator('strong',{hasText:'Первый'}).isVisible());
    assert.ok(await box.getByText('Первая строка.',{exact:true}).count());
    assert.ok((await box.innerText()).includes(arabic));
    assert.equal(/vychitka-reviewed|s001|убрать вопрос|тайная заметка|glossary\.md|\[\^имя\]/.test(await box.innerText()),false);
    assert.equal(await box.locator('img[src],a[href^="javascript"]').count(),0);
    await box.locator('.gterm').first().click();
    await box.getByText('высказывание.',{exact:false}).first().waitFor();
    const articleRef=box.locator('.reader-reference .fnref').first();
    await articleRef.click();
    assert.equal(await box.locator('.reader-reference-part .reader-note-open').innerText(),'[1]\n\nТолько для статьи.');
    assert.equal(await box.locator('.reader-body > .reader-footnote').count(),1);
    await box.locator('.reader-reference .mini-btn').click();
    await box.locator('.reader-sharh').click();
    await box.locator('.reader-reference em',{hasText:'шарх'}).waitFor();
    await box.locator('.reader-reference .mini-btn').click();
    await box.getByText('Пояснение',{exact:true}).click();
    assert.ok(await box.locator('details[open] em').isVisible());
    const ref=box.locator('.reader-sector .fnref').first();
    const beforeFootnote=await box.evaluate(el=>el.scrollTop);
    await ref.focus();await page.keyboard.press('Enter');
    assert.equal(await ref.getAttribute('aria-expanded'),'true');
    const openNote=box.locator('.reader-sector .reader-note-open');
    assert.ok((await openNote.innerText()).includes(arabic));
    assert.ok(await ref.evaluate(el=>el.id!==el.getAttribute('aria-controls') && document.getElementById(el.getAttribute('aria-controls'))===el.closest('.reader-sector').querySelector('.reader-note-open')));
    assert.equal(await box.locator('.reader-footnote').count(),1);
    assert.equal(await box.evaluate(el=>el.scrollTop),beforeFootnote);
    await page.keyboard.press('Space');
    assert.equal(await ref.getAttribute('aria-expanded'),'false');
    assert.equal(await box.locator('.reader-body > .reader-footnote').count(),1);
    assert.equal(await box.locator('.reader-note-open,.reader-back').count(),0);
    await page.evaluate(()=>normalOpenEntry(reviewCatalogue().entries[12]));
    assert.equal(await box.locator('.reader-current').getAttribute('data-reader-id'),'s013');
    await box.evaluate(el=>{el.scrollTop=73;refreshNormalWork();});
    assert.equal(await box.evaluate(el=>el.scrollTop),73);
    await page.evaluate(()=>{
      const ed=trEditor;ed.focus({preventScroll:true});
      const at=ed.value.indexOf('Первый')+'Первый'.length;ed.setSelectionRange(at,at);
    });
    await page.keyboard.insertText(' вариант');
    await box.getByText('Первый вариант',{exact:true}).waitFor();
    assert.ok(await page.evaluate(()=>document.activeElement===trEditor&&state.transSlot.editor===trEditor));
    await page.keyboard.press('Control+z');
    await box.getByText('Первый',{exact:true}).first().waitFor();
    assert.equal(await page.evaluate(()=>trEditor.value),translation);
    await page.evaluate(async native=>{
      state.mode='library';state.book={srcRtl:true,transRtl:false,single:false,transLang:'ru'};
      state.fs.read=async h=>h==='ru2'?native:'<!-- s090 -->\nآيَةٌ';
      state.blocks.push({label:'396-400',title:'Продолжение',srcHandle:'ar2',trHandle:'ru2'});
      await openBlock(state.blocks.at(-1));
      alignmentMode('focus');refreshNormalWork();
    },native);
    await page.locator('#rail-tab-reader').click();
    assert.equal(await box.locator('.reader-sector').count(),1);
    assert.equal(await box.locator('.reader-sector').getAttribute('data-reader-id'),'s090');
    const sector=box.locator('.reader-sector'),ref7=sector.getByRole('button',{name:'Сноска 7',exact:true});
    const ref8=sector.locator('.fnref[data-fn="8"]').first();
    await ref7.click();
    const seven=sector.locator('[data-reader-id="fn7"]');
    assert.ok((await seven.innerText()).includes('Последняя строка.'));
    assert.ok(await seven.evaluate(el=>el.scrollHeight<=el.clientHeight+2));
    await seven.getByRole('button',{name:'Сноска 8',exact:true}).click();
    assert.ok((await seven.locator('[data-reader-id="fn8"]').innerText()).includes('Сноска восемь.'));
    assert.equal(await box.locator('.reader-footnote').count(),2);
    await ref8.click();
    assert.equal(await ref7.getAttribute('aria-expanded'),'false');
    assert.equal(await ref8.getAttribute('aria-expanded'),'true');
    assert.equal(await sector.locator('[data-reader-id="fn7"]').count(),0);
    assert.equal(await sector.locator('[data-reader-id="fn8"]').count(),1);
    await ref8.click();
    assert.deepEqual(await box.locator('.reader-body > .reader-footnote').evaluateAll(els=>els.map(el=>el.dataset.readerId)),['fn7','fn8']);
    assert.equal(await box.getByText('Заголовок читателя',{exact:true}).count(),0);
    // Mixed chapters may still rely on ordinary blank-line pairing for some paragraphs.
    await page.evaluate(()=>{
      state.transSlot.editor.value='Старый абзац.\n\n<!-- s090 -->\nЗакреплённый абзац.';
      state.transSlot.editor.dispatchEvent(new Event('input',{bubbles:true}));refreshNormalWork();
    });
    await box.getByText('Старый абзац.',{exact:true}).waitFor();
    assert.equal(await box.locator('.reader-sector').count(),2);
    // If the current layout has only the original, read the selected translation once.
    await page.evaluate(async()=>{
      alignmentMode('off');
      state.layout=[{role:'source'}];
      state.blocks.push({label:'401-404',title:'Без окна перевода',srcHandle:'ar3',trHandle:'ru3'});
      state.fs.read=async h=>h==='ru3'?'<!-- s910 -->\nПеревод в отдельной раскладке.':'<!-- s910 -->\nسَلَامٌ';
      await openBlock(state.blocks.at(-1));refreshNormalWork();
    });
    await box.getByText('Перевод в отдельной раскладке.',{exact:true}).waitFor();
    assert.deepEqual(await page.evaluate(()=>readerWrites),[]);
    assert.deepEqual(errors,[]);assert.deepEqual(network,[]);
    console.log('Reader tab OK: folder and library, live text, glossary, sharh, Arabic, footnotes, scroll, undo and focus.');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
