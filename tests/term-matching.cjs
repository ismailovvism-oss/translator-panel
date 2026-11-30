// UTF-16 offsets, conservative Arabic keys, explicit Cyrillic stems and glossary editing.
const assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
  const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
  try{
    const page=await browser.newPage();
    const errors=[];page.on('pageerror',err=>errors.push(err.message));
    await page.goto(pathToFileURL(path.join(__dirname,'../vychitka.html')).href);
    await page.waitForSelector('.editor');
    const checks=await page.evaluate(()=>{
      const entry={id:'g',term:'خبر',keys:['الخبر النفساني','خبر الكاذب','الإقرار الخبري'],related:['خبر','كلام النفس'],translation:'высказывание',alternatives:'высказывани*',avoid:'сообщени*'};
      function find(source,ru,rule=entry){
        const [f]=termFindings(source,ru,[rule]);if(!f)return null;
        return [f.kind,f.sourceHits.map(h=>source.slice(h.start,h.end)),f.translationHits.map(h=>[h.kind,ru.slice(h.start,h.end)])];
      }
      const ar='وَالْخَـبَرُ النَّفْسانِيّ',strong='وقد '+ar+' حق', exact={id:'old',term:'خبر',translation:'весть'};
      const variant={id:'known',term:'علم',keys:['معلوم بالاضطرار'],translation:'непреложно известно',alternatives:'непреложно известн*',avoid:'с необходимостью'};
      return {
        ar,anchor:find('🔖 '+strong,'📝 [`высказываниями`](glossary.md#сообщение)'),
        subject:find('مخبر أخبر يخبر خبراء خبره','весть',exact),
        clitics:['والخبر','فبالخبر','للخبر','وكالخبر','بخبر'].map(x=>find(x,'весть',exact)?.[0]),
        advisory:find('كلام النفس','сообщение'),coexist:find('خبر الكاذب','И сообщение, и высказывание'),
        accents:find('الاقرار الخبري','подтверждения сообщения'),
        noHe:find('رحمه','',{id:'x',term:'رحمة',translation:'милость'}),noYa:find('علي','',{id:'x',term:'على',translation:'на'}),
        old:find('بخبر','вестью',exact),noMiddle:find('خبر الكاذب','предвысказывание высказывани123'),
        twoLetters:find('وَالضِّدُّ','противоположность',{term:'ضد',translation:'противоположность'}),
        phrase:find('من المعلوم بالاضطرار','Это _непреложно_ [`известна`](https://example.org/сообщение)',variant),
        broken:find('معلوم، بالاضطرار','непреложно известно',variant),
        boundaries:find('معلوم بالاضطرار','непреложно\n\nизвестно',variant),
        markup:find('خبر الكاذب','---\ntitle: сообщение\n---\n<!-- заметка о сообщении -->\n<!-- note -->\nсообщения\n<!-- /note -->\n==? сообщение ==\n%% сообщение %% `glossary.md#сообщение` #сообщение\n[лейбл](путь/(сообщение)/сообщение) [лейбл][сообщение] [[путь#сообщение|лейбл]] [^сообщение]\n\n[^2]: сообщение\n    сообщение\n\n```\nсообщение\n```'),
        falseSource:find('<!-- fn1 -->\nخبر الكاذب\n<!-- s002 -->\nأخبر',''),
        sourceInNote:find('<!-- note --> خبر الكاذب <!-- /note -->',''),
        precedence:find('خبر. خبر الكاذب','высказыванием')};
    });
    assert.deepEqual(checks.anchor,['preferred',[checks.ar],[['preferred','высказываниями']]]);
    assert.deepEqual(checks.clitics,Array(5).fill('preferred'));
    for(const key of ['subject','noHe','noYa','broken','falseSource','sourceInNote'])assert.equal(checks[key],null,key);
    assert.deepEqual(checks.advisory,['related',['كلام النفس'],[['avoid','сообщение']]]);
    assert.deepEqual(checks.coexist,['avoid',['خبر الكاذب'],[['avoid','сообщение'],['preferred','высказывание']]]);
    assert.deepEqual(checks.accents,['avoid',['الاقرار الخبري'],[['avoid','сообщения']]]);
    assert.deepEqual(checks.precedence,['preferred',['خبر الكاذب'],[['preferred','высказыванием']]]);
    assert.equal(checks.phrase[0],'preferred');assert.equal(checks.twoLetters[0],'preferred');
    for(const key of ['old','noMiddle','boundaries','markup'])assert.equal(checks[key][0],'missing',key);
    await page.evaluate(async()=>{await notebookOpen('test',null,'term-matching');showGlossary();});
    const form=page.locator('#workbenchContent form');
    await form.locator('[name=term]').fill('خبر');await form.locator('[name=translation]').fill('высказывание');
    await form.locator('summary').click();
    await form.locator('[name=keys]').fill('خبر الكاذب\nالخبر النفساني');
    await form.locator('[name=related]').fill('خبر');await form.locator('[name=alternatives]').fill('высказывани*');
    await form.locator('button[type=submit]').click();
    const g=await page.evaluate(()=>notebook.data.glossary[0]);assert.deepEqual(g.keys,['خبر الكاذب','الخبر النفساني']);assert.deepEqual(g.related,['خبر']);
    await page.evaluate(()=>{showGlossary(notebook.data.glossary[0].id);notebook.data.glossary[0]={...notebook.data.glossary[0],note:'Изменено во внешнем файле'};});
    await form.locator('[name=translation]').fill('весть');await form.locator('button[type=submit]').click();
    assert.deepEqual(await page.evaluate(()=>[notebook.data.glossary[0].translation,notebook.data.glossary[0].note]),['высказывание','Изменено во внешнем файле']);
    assert.deepEqual(errors,[]);console.log('term-matching OK');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
