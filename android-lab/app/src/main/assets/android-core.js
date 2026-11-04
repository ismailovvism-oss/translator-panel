/* Adapter between the maintained proofreading engine and the native paragraph editor. */
(() => {
  const oldGet = IDB.get.bind(IDB);
  IDB.get = async key => androidRevive(await oldGet(key));
  const oldToast = toast;
  toast = (message, warn) => { oldToast(message, warn); NativeCore.notice(String(message), !!warn); };
  let session = null, draftFromNative = false;
  const clone = value => JSON.parse(JSON.stringify(value));
  const cleanOriginal = value => value.replace(/<!--[\s\S]*?-->/g, '').trim();
  const locationKey = () => 'android.focus:' + notebook.id + ':' + state.current?.label;

  function units() {
    const out = [], catalog = reviewCatalogue(), text = alignmentSlot('translation')?.editor.value || '';
    for (const entry of catalog.entries) {
      const paired = !!workPair(entry);
      if (entry.translation) {
        const sectors = alignmentSectors('translation');
        for (let index = entry.translation.from; index <= entry.translation.to; index++) {
          const sec = sectors[index];
          out.push({key: 'ru:' + index, index, entry, paired, from: sec.start, to: sec.end,
            part: index - entry.translation.from + 1, parts: entry.translation.to - entry.translation.from + 1,
            heading: cleanOriginal(text.slice(sec.leadStart, sec.start)), preview: text.slice(sec.start, sec.end).slice(0,180)});
        }
      } else out.push({key: 'ar:' + entry.source.from, entry, paired: false, index: -1, part: 1, parts: 1, preview: 'Нет русского абзаца'});
    }
    return out;
  }
  function select(key) {
    const all = units(), u = all.find(x => x.key === key) || all[0];
    if (!u) { session = null; return; }
    alignmentMode('off');
    alignment.picks = clone({source: u.entry.source, translation: u.entry.translation});
    alignment.workRole = u.entry.translation ? 'translation' : 'source';
    const ed = alignmentSlot('translation')?.editor;
    // Bounds are looked up by key on every use: a review line or an edit of a
    // neighbouring paragraph shifts document positions.
    session = {key: u.key, label: state.current.label, workspace: notebook.id,
      text: ed && u.index >= 0 ? ed.value.slice(u.from,u.to) : ''};
    if (ed && u.index >= 0) { ed.setSelectionRange(u.from,u.from); state.lastEditor = ed; }
    localStorage.setItem(locationKey(), u.key);
    notebookCapture(true);
  }
  async function ensureChapter(preferredKey) {
    if (!state.fs) { session = null; return; }
    if (!state.current || state.current.draft) {
      const first = state.blocks.find(b => !b.header);
      if (first) await openBlock(first);
    }
    if (state.current && !state.current.draft) select(preferredKey || localStorage.getItem(locationKey()));
  }
  function snapshot() {
    const active = !!state.fs && !!state.current && !state.current.draft;
    if (!active) return {active:false, chapters:state.blocks.filter(b=>!b.header).map(b=>({label:b.label,title:b.title||b.label})), mode:state.mode,
      draft:draftFromNative && state.current?.draft ? {text:alignmentSlot('translation')?.editor.value||'',source:alignmentSlot('source')?.editor.value||''} : null};
    const all = units(), u = session && all.find(x=>x.key===session.key);
    const entry = u?.entry, p = entry ? workPair(entry) : null, ed = alignmentSlot('translation')?.editor;
    if (u && ed && u.index >= 0) session.text = ed.value.slice(u.from,u.to);
    const source = p ? cleanOriginal(p.source) : (!entry?.translation && entry?.source
      ? cleanOriginal(alignmentSlot('source').editor.value.slice(...alignmentRange('source',entry))) : '');
    const reviewed = !!p && workPairReviewed(p);
    return {
      active:true, workspace:notebook.id, label:state.current.label, title:state.current.title||state.current.label,
      mode:state.mode, dirty:anyDirty() || state.drafts.size>0, backupSaved:!notebook.failed, onlyPending:reviewView.onlyPending, savedAt:autoSync.savedAt,
      total:all.length, reviewed:reviewCatalogue().entries.filter(x=>x.reviewed).length,
      chapters:state.blocks.filter(b=>!b.header).map(b=>({label:b.label,title:b.title||b.label,status:b.status})),
      units:all.map(x=>({key:x.key,preview:x.preview,heading:x.heading||'',reviewed:x.entry.reviewed,paired:x.paired})),
      current:session ? {key:session.key, text:session.text, source, heading:u?.heading||'',
        position:all.findIndex(x=>x.key===session.key)+1, editable:!!u && u.index>=0,
        paired:!!p, reviewed, parts:u?.parts||1, part:u?.part||1, questions:entry?.questions?.length||0} : null
    };
  }
  // A paragraph found by its exact text when a merge with the other device moved it.
  function byText(text) {
    const ed = alignmentSlot('translation')?.editor;
    const same = ed ? units().filter(x=>x.index>=0 && ed.value.slice(x.from,x.to)===text) : [];
    return same.length===1 ? same[0] : null;
  }
  // After a merge the session's paragraph may sit at another index: follow its text.
  function relocate() {
    if (!session) return;
    const ed = alignmentSlot('translation')?.editor, u = units().find(x=>x.key===session.key);
    if (!ed || (u && u.index>=0 && ed.value.slice(u.from,u.to)===session.text)) return;
    const moved = byText(session.text);
    if (moved) { session.key = moved.key; localStorage.setItem(locationKey(), moved.key); }
  }
  // An edit may target the previous paragraph: characters typed during a move go
  // where they were typed. Key and exact previous text are both verified; a paragraph
  // moved by a merge is found again by that text.
  function edit(args) {
    if (!session || args.workspace!==session.workspace || args.label!==session.label)
      throw new Error('Раздел или абзац уже изменился. Черновик телефона сохранён отдельно.');
    const slot = alignmentSlot('translation'), ownKey = args.key===session.key;
    let u = units().find(x=>x.key===args.key);
    if (slot && (!u || u.index<0 || slot.editor.value.slice(u.from,u.to)!==args.before)) {
      const moved = byText(args.before);
      if (moved) { u = moved; if (ownKey) { session.key = moved.key; localStorage.setItem(locationKey(), moved.key); } }
    }
    if (!slot || !u || u.index<0) throw new Error('Нет русского абзаца. Добавьте его в полной вычитке.');
    const actual = slot.editor.value.slice(u.from,u.to);
    if (actual !== args.before)
      throw new Error('Абзац изменился в другом режиме. Откройте историю; черновик телефона сохранён.');
    const text = String(args.text);
    if (text !== actual) {
      alignmentMode('off');
      if (!replaceEditorRange(slot,u.from,u.to,text)) throw new Error('Не удалось передать правку в документ');
      slot.editor.dispatchEvent(new Event('input',{bubbles:true}));
      // Confirm that the core accepted exactly the submitted string, including Arabic/diacritics.
      if (slot.editor.value.slice(u.from,u.from+text.length)!==text) throw new Error('Правка не совпала с исходным текстом');
    }
    if (ownKey) {
      session.text = text;
      const caret = u.from + Math.min(Math.max(0,args.caret||0), text.length);
      slot.editor.setSelectionRange(caret,caret); state.lastEditor=slot.editor;
    }
    notebookCapture(true);
  }
  function sessionPair() {
    const u = units().find(x=>x.key===session?.key);
    return u?.paired ? workPair({source:u.entry.source,translation:u.entry.translation}) : null;
  }
  function preparePair() {
    const u = units().find(x=>x.key===session?.key);
    if (!u || !u.paired) throw new Error('Сначала сопоставьте абзацы в «Сверке».');
    alignment.picks = clone({source:u.entry.source,translation:u.entry.translation});
    alignmentMode('focus');
    // Preserve the chosen group even when a pending filter would otherwise jump.
    alignment.picks = clone({source:u.entry.source,translation:u.entry.translation});
    alignment.workRole='translation';alignmentRefresh();
    return workPair();
  }
  async function action(name, args) {
    switch(name) {
      case 'boot':
        await window.androidInit;
        if(args.reopen) { await reopenFolder(); await ensureChapter(); }
        break;
      case 'seedDraft':
        if(!state.fs){
          if(!state.current?.draft)await enterDraft();
          for(const role of PAIR_ROLES){
            const ed=alignmentSlot(role)?.editor;if(!ed)continue;
            ed.value=String(role==='source'?args.source:args.text);
            ed.dispatchEvent(new Event('input',{bubbles:true}));
          }
          draftFromNative=true;notebookCapture(true);
        }
        break;
      case 'openFolder': await pickFolder(); await ensureChapter(); break;
      case 'openBook': await pickBook(); await ensureChapter(); break;
      case 'openFile': await pickFile(); await ensureChapter(); break;
      case 'reopen': await reopenFolder(); await ensureChapter(); break;
      case 'chapter': {
        const b = state.blocks.find(b=>b.label===args.label&&!b.header);
        if(!b)throw new Error('Раздел не найден');
        await openBlock(b);select(localStorage.getItem(locationKey()));break;
      }
      case 'select': select(args.key);break;
      case 'edit': edit(args);break;
      case 'move': {
        const all=units(), visible=all.filter(u=>!reviewView.onlyPending||!u.entry.reviewed);
        const current=all.findIndex(x=>x.key===session?.key);
        const next=args.direction>0 ? visible.find(u=>all.indexOf(u)>current) : visible.findLast(u=>all.indexOf(u)<current);
        if(next)select(next.key);else toast(args.direction>0?'Это последний подходящий абзац раздела':'Это первый подходящий абзац раздела');
        break;
      }
      case 'pending':
        reviewView.onlyPending=!!args.enabled;notebook.data.onlyPending=reviewView.onlyPending;notebookPersist();
        if(args.enabled){const next=units().find(u=>!u.entry.reviewed);if(next)select(next.key);else toast('Все пары раздела проверены');}break;
      case 'review': {
        // The same review line as on the desktop; an ordinary save carries it to other devices.
        const p=sessionPair();
        if(!p)throw new Error('Сначала сопоставьте абзацы в «Сверке».');
        if(!reviewSet(p,args.reviewed!==false))throw new Error('Не удалось записать отметку проверки');
        break;
      }
      case 'save': await saveAll();break;
      // The shell decides when: a pause in typing, leaving the app or the section.
      case 'autosave': if (unsavedMap().size) await saveAll({quiet:true});relocate();break;
      // Back in the app: text changed on another device replaces an unedited section.
      case 'refresh':
        await autoRefresh();relocate();
        if (session && state.current?.label === session.label) select(session.key);
        break;
      case 'native': {
        let preferred;
        if(state.current && !state.current.draft){
          const picked=alignment.picks.translation;
          if(alignment.mode && picked){
            const saved=units().find(u=>u.key===session?.key);
            preferred=saved && saved.index>=picked.from && saved.index<=picked.to ? saved.key : 'ru:'+picked.from;
          }else{
            const caret=alignmentSlot('translation')?.editor.selectionStart;
            const sec=alignmentSectors('translation').find(s=>caret>=s.leadStart && caret<=s.end);
            if(sec)preferred='ru:'+sec.idx;
          }
        }
        closeWorkbench();
        for(const d of document.querySelectorAll('dialog[open]'))d.close();
        await ensureChapter(preferred);break;
      }
      case 'github': openGhModal();break;
      case 'aiSettings': openSettings();break;
      case 'question': preparePair();showPairQuestion();break;
      case 'questions': await showQuestionQueue();break;
      case 'ai': preparePair();showAIReview();break;
      case 'compare': preparePair();showModelComparison();break;
      case 'glossary': showGlossary();break;
      case 'history': notebookShowHistory();break;
      case 'migrate': await showReviewMigration();break;
      case 'check': showChapterCheck();break;
      case 'pairing': {
        const u=units().find(x=>x.key===session?.key);
        if(u)alignmentOpenMatch(u.entry,true);else alignmentMode('match');break;
      }
      case 'pairs': alignmentMode('rows');break;
      case 'autoPairs': showAIPairing();break;
      case 'search': alignmentMode('off');state.lastEditor=state.transSlot?.editor;openFind(false);break;
      case 'all': alignmentMode('off');break;
      case 'capture': notebookCapture(true);break;
      default: throw new Error('Неизвестная команда вычитки: '+name);
    }
    return snapshot();
  }
  window.AndroidCore = {
    snapshot, units,
    async call(id,name,args={}) {
      try { NativeCore.result(id,JSON.stringify({value:await action(name,args)})); }
      catch(error){NativeCore.result(id,JSON.stringify({error:error.message||String(error)}));}
    }
  };
  Promise.resolve(window.androidInit).then(()=>NativeCore.ready()).catch(e=>NativeCore.notice('Не удалось запустить вычитку: '+e.message,true));
})();
