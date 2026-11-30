// Two isolated clients and an in-memory notes file. LEGACY_VYCHITKA_HTML optionally
// exercises the actual v0.6 serializer instead of its frozen wire-format behavior.
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const term = (id, ar, ru) => ({id, term:ar, translation:ru, alternatives:'', avoid:'', note:''});
const a = term('a','الْخَبَرُ','высказывание'), b = term('b','العلم','знание');
const unrelated = {id:'keep', text:'Посторонняя заметка', pair:{label:'другой раздел',source:'أَصْلٌ.',translation:'Текст.',before:'',id:null}};
const initial = {format:'vychitka-notes',version:1,glossary:[a],notes:[unrelated],apiAnswers:{},externalAnswers:{},otherTool:{keep:true}};
(async () => {
  const browser = await chromium.launch({headless:true,...(process.env.CHROME_PATH ? {executablePath:process.env.CHROME_PATH} : {})});
  const requests = [], errors = [];
  async function open(file){
    const page = await browser.newPage();
    await page.addInitScript(() => localStorage.setItem('vychitka-autosync','off'));
    await page.route(/^https?:/, route => {requests.push(route.request().url());return route.abort();});
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(pathToFileURL(file).href);
    await page.waitForSelector('.editor');
    return page;
  }
  try {
    const page = await open(path.join(__dirname,'../vychitka.html'));
    const disk = () => page.evaluate(() => JSON.parse(window.termFile));
    await page.evaluate(async ({doc,local}) => {
      await notebookOpen('test',null,'term-storage');
      window.termFile = JSON.stringify(doc);
      window.noteWrites = 0;
      state.mode = 'folder';state.blocks = [];
      state.fs = {notesFile:true,kind:'local',ensureWrite:async()=>true,
        getFile:async(dir,file) => {if(dir || file !== NOTES_FILE)throw Error('Unexpected path: '+file);return file;},
        read:async h => {if(h !== NOTES_FILE)throw Error('Unexpected read');return termFile;},
        write:async(h,raw) => {if(h !== NOTES_FILE)throw Error('Unexpected write');window.termFile=raw;window.noteWrites++;}};
      notebook.data.glossary=[local];
      notebook.data.notesFileBase={notes:{},apiAnswers:{},externalAnswers:{}};
      await notesFilePull();
    },{doc:initial,local:b});
    assert.deepEqual(await page.evaluate(()=>notebook.data.glossary.map(g=>g.id).sort()),['a','b']);
    assert.equal(await page.evaluate(()=>noteWrites),0,'reading an old snapshot never writes to disk');
    assert.equal(await page.evaluate(()=>notesFileDirty()),true);
    await page.evaluate(()=>saveAll());
    let doc = await disk();
    assert.deepEqual(doc.termRegistry.entries,{a,b});
    assert.deepEqual(doc.notes,[unrelated]);assert.deepEqual(doc.otherTool,{keep:true});
    assert.match(doc.termRegistry.instructions,/termRegistry.entries/);
    assert.ok(doc.instructions.some(s=>s.includes('termRegistry.entries')));

    // A pristine browser imports an old disk snapshot with an ID-less term. A clean
    // semantic merge still has to write its first canonical registry on explicit save.
    const migrate = await page.evaluate(async ({a,b})=>{
      const book=notebook.data,fs=state.fs,raw=termFile;
      const orphan={...a};delete orphan.id;
      window.termFile=JSON.stringify({format:'vychitka-notes',version:1,notes:[],glossary:[orphan]});
      await notebookOpen('test',null,'term-storage-legacy');state.fs=fs;
      await notesFilePull();await saveAll();const next=JSON.parse(termFile);
      window.termFile=raw;await notebookOpen('test',null,'term-storage');state.fs=fs;await notesFilePull();
      return next;
    },{a,b});
    assert.equal(Object.keys(migrate.termRegistry.entries).length,1);
    const generated = Object.values(migrate.termRegistry.entries)[0];
    assert.ok(generated.id);assert.equal(generated.term,a.term);

    // The old client reads notes normally, writes its stale local glossary snapshot
    // during an unrelated note edit and preserves the canonical, unknown top-level key.
    let oldWrite;
    if(process.env.LEGACY_VYCHITKA_HTML){
      const older = await open(path.resolve(process.env.LEGACY_VYCHITKA_HTML));
      oldWrite = await older.evaluate(async doc=>{
        await notebookOpen('test',null,'legacy-registry-writer');state.blocks=[];
        notebook.data.glossary=[];
        const result=notesFileParse(JSON.stringify(doc));
        if(Object.hasOwn(result.model,'termRegistry'))throw Error('Expected a pre-registry writer');
        result.model.notes.keep.text='Исправлено старым клиентом';
        return JSON.parse(notesFileDocument(result.model,result.doc));
      },doc);
      await older.close();
    }else{
      oldWrite = {...doc,instructions:['Прежние инструкции'],glossary:[],notes:[{...unrelated,text:'Исправлено старым клиентом'}]};
    }
    assert.deepEqual(oldWrite.termRegistry,doc.termRegistry);assert.deepEqual(oldWrite.glossary,[]);
    await page.evaluate(async changed=>{window.termFile=JSON.stringify(changed);await notesFilePull();},oldWrite);
    assert.deepEqual(await page.evaluate(()=>notebook.data.glossary.map(g=>g.id).sort()),['a','b']);
    assert.equal(await page.evaluate(()=>notebook.data.notes[0].text),oldWrite.notes[0].text);

    // Terminal and browser change separate fields of one term and one exception.
    await page.evaluate(async ()=>{
      const fresh=JSON.parse(termFile);
      fresh.termRegistry.entries.a.keys=['الخبر النفساني'];fresh.termRegistry.entries.a.related=['خبر'];
      fresh.termRegistry.exceptions['пара-1']='отпечаток пары';
      window.termFile=JSON.stringify(fresh);
      notebook.data.glossary.find(g=>g.id==='a').avoid='сообщение';
      await saveAll();
    });
    doc=await disk();
    assert.deepEqual(doc.termRegistry.entries.a,{...a,avoid:'сообщение',keys:['الخبر النفساني'],related:['خبر']});
    assert.deepEqual(doc.termRegistry.exceptions,{'пара-1':'отпечаток пары'});
    assert.deepEqual(doc.glossary.find(g=>g.id==='a'),doc.termRegistry.entries.a);
    assert.deepEqual(doc.notes,oldWrite.notes);

    // Conflicting edits to one field require the same explicit resolution as notes.
    await page.evaluate(async ()=>{
      notebook.data.glossary.find(g=>g.id==='a').translation='мой вариант';
      const fresh=JSON.parse(termFile);fresh.termRegistry.entries.a.translation='вариант терминала';
      window.termFile=JSON.stringify(fresh);window.beforeConflict=termFile;
      await saveAll();
    });
    assert.deepEqual(await page.evaluate(()=>notesDisk.conflicts.map(c=>c.path)),[['termRegistry','entries','a','translation']]);
    assert.equal(await page.evaluate(()=>beforeConflict===termFile),true);
    await page.evaluate(()=>showNotesFileConflict());
    await page.getByRole('button',{name:'Взять из файла',exact:true}).click();
    await page.locator('#notesConflictApply').click();
    await page.waitForFunction(()=>notebook.data.glossary.find(g=>g.id==='a')?.translation==='вариант терминала');
    await page.evaluate(()=>closeWorkbench());
    // Canonical deletion wins over stale mirror; local exception and term removal travel separately.
    await page.evaluate(async ()=>{
      const fresh=JSON.parse(termFile);delete fresh.termRegistry.entries.a;
      window.termFile=JSON.stringify(fresh);await notesFilePull();
      delete notebook.data.termExceptions['пара-1'];
      notebook.data.glossary=notebook.data.glossary.filter(g=>g.id!=='b');
      await saveAll();
    });
    doc=await disk();
    assert.deepEqual(doc.termRegistry.entries,{});assert.deepEqual(doc.termRegistry.exceptions,{});assert.deepEqual(doc.glossary,[]);
    assert.deepEqual(doc.notes,oldWrite.notes);
    // Unknown formats and inconsistent IDs survive intact for manual repair.
    for(const registry of [{version:2,entries:{},exceptions:{}},{version:1,entries:{wrong:a},exceptions:{}}]){
      const malformed={...doc,termRegistry:registry};
      const outcome=await page.evaluate(async data=>{
        window.termFile=JSON.stringify(data);const raw=termFile,count=noteWrites;
        const ok=await notesFileSync(true);
        return {ok,intact:termFile===raw && noteWrites===count,error:notesDisk.error};
      },malformed);
      assert.equal(outcome.ok,false);assert.ok(outcome.intact&&outcome.error);
    }
    assert.deepEqual(requests,[]);assert.deepEqual(errors,[]);
    console.log('PASS: old local + file migration, stable IDs, v0.6 writer round-trip, terminal edits, per-field merge and conflict resolution, exceptions, deletion, unrelated notes intact, malformed registry protection. Old writer: '+(process.env.LEGACY_VYCHITKA_HTML?'actual HTML':'frozen wire fixture'));
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
