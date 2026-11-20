/* Статья на вычитке — в том же родном поле, что и перевод: один .md без оригинала, замечания
   автора лежат в самом тексте в формате «Базы» ({>>…<<} под абзацем, [к словам: …],
   блок %%замечания). Разбор и запись формата — BazaRemarks, собранный из remarks.ts «Базы»
   (tools/bundle-baza.mjs); здесь своего разбора замечаний нет.
   Этим же видом потом откроется обычная заметка. Откуда берётся документ — отдельный слой
   SOURCES (сейчас GitHub и файл телефона): новый источник добавляется туда, режим не меняется. */
(() => {
  const R = window.BazaRemarks;
  if (!R) { NativeCore.notice('Режим статьи не загрузился', true); return; }
  let coreCall = null;
  const PASS = Symbol('pass');
  const LAST = 'android.article.last', DOC = 'android.article.doc', DRAFT = 'android.article.draft';
  const GH = 'android.article.github', TOKEN = 'android.article.token';
  // Последняя открытая статья (переживает возврат к книге) и последний прочитанный список статей:
  // список «На вычитку» показывается сразу, а свежий подтягивается следом.
  const RECENT = 'android.article.recent', LISTED = 'android.article.list';
  const load = key => { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; } };
  const store = (key, value) => {
    try { if (value == null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(value)); return true; }
    catch { return false; }
  };

  // ---------- источники документа ----------
  // Источник отдаёт документ: {ws, path, name, read() → текст, write(текст)}. ws — имя хранилища
  // (по нему телефон узнаёт свой черновик), path — документ внутри него.
  const SOURCES = {
    github: {
      config() { const c = load(GH); return c && c.owner && c.repo ? c : null; },
      // Свой токен статей, а если его не вводили — тот же, что у книги.
      token() { try { return localStorage.getItem(TOKEN) || getGhToken(); } catch { return ''; } },
      api(cfg) { return `https://api.github.com/repos/${cfg.owner}/${cfg.repo}`; },
      async connect(args) {
        const m = String(args.repo || '').trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '').replace(/\/+$/, '').match(/^([\w.-]+)\/([\w.-]+)$/);
        if (!m) throw new Error('Напишите репозиторий так: владелец/название');
        const token = String(args.token || '').trim() || this.token();
        if (!token) throw new Error('Нужен токен GitHub с доступом к этому репозиторию');
        let info;
        try { info = await ghFetch(token, 'GET', this.api({owner: m[1], repo: m[2]})); }
        catch (e) { throw e.status === 404 ? new Error('Репозиторий не найден, или токен не даёт к нему доступа') : e; }
        store(GH, {owner: m[1], repo: m[2], branch: String(args.branch || '').trim() || info.default_branch || 'main'});
        if (String(args.token || '').trim()) localStorage.setItem(TOKEN, token);
      },
      async list() {
        const cfg = this.config();
        if (!cfg) throw new Error('Сначала подключите репозиторий статей');
        let tree;
        try { tree = await ghFetch(this.token(), 'GET', `${this.api(cfg)}/git/trees/${encodeURIComponent(cfg.branch)}?recursive=1`); }
        catch (e) { if (e.status === 404 || e.status === 409) return []; throw e; }   // пустой репозиторий
        const items = (tree.tree || [])
          .filter(f => f.type === 'blob' && /\.md$/i.test(f.path) && !f.path.split('/').some(part => part.startsWith('.')))
          .map(f => ({path: f.path, name: f.path.replace(/\.md$/i, '')}))
          // Сначала статьи из корня папки, потом подпапки по алфавиту: телефон показывает их группами.
          .sort((a, b) => {
            const fa = a.name.includes('/') ? a.name.slice(0, a.name.lastIndexOf('/')) : '', fb = b.name.includes('/') ? b.name.slice(0, b.name.lastIndexOf('/')) : '';
            return fa === fb ? a.name.localeCompare(b.name, 'ru') : !fa ? -1 : !fb ? 1 : fa.localeCompare(fb, 'ru');
          });
        store(LISTED, {repo: cfg.owner + '/' + cfg.repo, items});
        return items;
      },
      async open(entry) {
        const cfg = this.config();
        if (!cfg) throw new Error('Сначала подключите репозиторий статей');
        const adapter = githubAdapter({...cfg, token: this.token()}), handle = {path: entry.path, sha: null};
        return {
          ws: `article:github:${cfg.owner}/${cfg.repo}@${cfg.branch}`.toLowerCase(), path: entry.path,
          name: entry.path.split('/').pop().replace(/\.md$/i, ''), entry: {path: entry.path},
          read: () => adapter.read(handle), write: text => adapter.write(handle, text),
        };
      },
    },
    file: {
      async pick() {
        const [handle] = await window.showOpenFilePicker({multiple: false});
        if (!handle) throw new Error('Файл не выбран');
        if (!/\.(md|markdown|txt)$/i.test(handle.name)) throw new Error('Нужен текстовый файл .md');
        await IDB.set('article-file', handle);
        return {};
      },
      async open() {
        const handle = await IDB.get('article-file');
        if (!handle) throw new Error('Файл статьи не выбран');
        return {
          ws: 'article:file:' + handle.root, path: handle.path || handle.name, name: handle.name.replace(/\.(md|markdown|txt)$/i, ''), entry: {},
          read: async () => (await handle.getFile()).text(),
          write: async text => { const w = await handle.createWritable(); await w.write(text); await w.close(); },
        };
      },
    },
  };

  // ---------- открытая статья ----------
  // art.text — весь файл как сейчас на телефоне, art.base — как при последнем чтении или записи
  // источника: по этой паре видно несохранённое и сливаются правки двух устройств.
  let art = null, saving = Promise.resolve();
  const dirty = () => !!art && art.text !== art.base;
  const posKey = () => 'android.article.pos:' + art.ws + ':' + art.path;
  // Заголовок файла (frontmatter) не трогаем: места считаются по тексту без него — так же
  // делает сторона Claude (scripts/vychitka.mjs «Базы»).
  const FRONT = /^---[ \t]*\n[\s\S]*?\n---[ \t]*(?:\n|$)/;
  const plain = text => text.replace(/\{>>[\s\S]*?<<\}/g, '').replace(/^\s*(#{1,6}\s+|>\s?|[-*+]\s+|\d+[.)]\s+)/gm, '')
    .replace(/\[\^[^\]\s]+\]/g, '').replace(/[*_~=`]/g, '').replace(/\s+/g, ' ').trim();
  const short = (text, n) => text.length > n ? text.slice(0, n).trimEnd() + '…' : text;

  function persist() {
    if (!art) return;
    let ok = true;
    if (art.stored !== art.base) { ok = store(DOC, {ws: art.ws, path: art.path, base: art.base}); if (ok) art.stored = art.base; }
    ok = store(DRAFT, dirty() ? {ws: art.ws, path: art.path, text: art.text} : null) && ok;
    art.backupFailed = !ok;
  }
  function setText(text) { art.text = text; persist(); }
  const setBody = body => setText(art.text.slice(0, parse().front) + body);

  // Текст места [from, to) без строк замечаний внутри него (как bare() «Базы») и сами эти строки:
  // у каждой группы — сколько строк текста стоит выше неё.
  function strip(body, from, to, remarks) {
    const raw = body.slice(from, to);
    const inside = remarks.filter(r => r.kind === 'par' && !r.inline && r.from >= from && r.to <= to);
    if (!inside.length) return {text: raw, lines: raw.split('\n'), marks: []};
    const lines = [], marks = [];
    let pos = from;
    for (const line of raw.split('\n')) {
      const end = pos + line.length;
      if (inside.some(r => pos >= r.from && end <= r.to)) {
        const last = marks[marks.length - 1];
        if (last && last.after === lines.length) last.lines.push(line); else marks.push({after: lines.length, lines: [line]});
      } else lines.push(line);
      pos = end + 1;
    }
    return {text: lines.join('\n'), lines, marks};
  }
  // Новый текст места со строками замечаний на прежних местах: строка замечания остаётся под
  // той строкой текста, под которой стояла (строки сопоставляются по совпадению).
  function weave(oldLines, marks, text) {
    const lines = text.split('\n');
    if (!marks.length) return {raw: text, lines, marks: []};
    const map = new Map(lcsPairs(oldLines, lines) || []);
    let floor = 1;
    const placed = marks.map(m => {
      let q = m.after - 1;
      while (q >= 0 && !map.has(q)) q--;
      const p = Math.max(floor, Math.min(lines.length, q >= 0 ? map.get(q) + (m.after - q) : m.after));
      floor = p;
      return {after: p, lines: m.lines};
    });
    const out = [];
    for (let i = 0; i <= lines.length; i++) {
      for (const m of placed) if (m.after === i) out.push(...m.lines);
      if (i < lines.length) out.push(lines[i]);
    }
    return {raw: out.join('\n'), lines, marks: placed};
  }
  // Место в сыром тексте (со строками замечаний) для места курсора в тексте поля.
  function rawOffset(s, caret) {
    const at = Math.max(0, Math.min(caret, s.text.length));
    if (!s.marks.length) return at;
    const before = s.text.slice(0, at).split('\n'), line = before.length - 1;
    let offset = 0;
    for (let i = 0; i <= line; i++) {
      for (const m of s.marks) if (m.after === i) for (const l of m.lines) offset += l.length + 1;
      if (i < line) offset += s.lines[i].length + 1;
    }
    return offset + before[line].length;
  }

  // Запасной разбор на абзацы, если разбор «Базы» не сошёлся с текстом: куски между пустыми строками.
  function plainBlocks(body, remarks) {
    const out = [], lone = remarks.filter(r => r.kind === 'par' && !r.inline), gen = R.generalRange(body);
    const re = /[^\n]+(?:\n[^\n]+)*/g;
    for (let m; (m = re.exec(body));) {
      const from = m.index, to = from + m[0].length;
      if (gen && from < gen.to && to > gen.from) continue;
      const mine = lone.filter(r => r.from >= from && r.to <= to);
      const text = strip(body, from, to, remarks).text.trim();
      if (!text) { if (out.length) out[out.length - 1].notes.push(...mine); continue; }
      out.push({from, to, raw: m[0], notes: [], inner: mine});
    }
    return out;
  }
  function parse() {
    if (art.parsed && art.parsed.text === art.text) return art.parsed;
    const text = art.text, front = (text.match(FRONT) || [''])[0].length, body = text.slice(front);
    const remarks = R.parseRemarks(body), units = [];
    const blocks = R.blocksOf(body, remarks) || plainBlocks(body, remarks);
    const add = (from, raw, inner, after, item) => {
      const to = from + raw.replace(/\s+$/, '').length;
      const piece = strip(body, from, to, remarks);
      const inline = remarks.filter(r => r.inline && r.from >= from && r.from < to);
      units.push({key: 'u:' + units.length, from, to, item, text: piece.text, remarks: [...inner, ...after, ...inline],
        head: /^ {0,3}#{1,6}(\s|$)/.test(piece.text) && !piece.text.includes('\n')});
    };
    const loose = [];   // замечания в самом начале текста — до первого абзаца
    for (const b of blocks) {
      if (!b.raw.trim()) { loose.push(...b.notes); continue; }
      if (b.items && b.items.length) {
        const taken = new Set(b.items.flatMap(it => it.notes));
        const rest = b.inner.filter(r => !taken.has(r));
        b.items.forEach((it, i) => add(it.from, it.raw, it.notes, i === b.items.length - 1 ? [...rest, ...b.notes] : [], true));
      } else add(b.from, b.raw, b.inner, b.notes, false);
    }
    const owner = new Map();
    units.forEach(u => u.remarks.forEach(r => owner.set(r, u.key)));
    const defs = new Map(R.parseFootnotes(body).filter(f => f.defFrom !== undefined).map(f => [f.id, f]));
    return art.parsed = {text, front, body, remarks, units, owner, loose, defs};
  }
  const refsIn = (text, defs) => [...new Set([...text.matchAll(/\[\^([^\]\s]+)\](?!:)/g)].map(m => m[1]))].filter(id => defs.has(id));
  const noteNorm = text => text.split('\n').map(l => l.trim()).filter(Boolean).join('\n');

  // ---------- место в статье: абзац, сноска или замечание ----------
  // Сеанс абзаца помнит свой кусок текста точно (raw) — следующая правка поля меняет ровно его,
  // даже если после правки он стал двумя абзацами.
  function sessionOf(P, u) {
    const piece = strip(P.body, u.from, u.to, P.remarks);
    return {key: u.key, from: u.from, to: u.to, raw: P.body.slice(u.from, u.to), text: piece.text, lines: piece.lines,
      marks: piece.marks, origin: piece.text, item: u.item};
  }
  const isUnit = s => !!s && s.key.startsWith('u:');
  const ordinal = key => key ? Number(key.slice(2)) : -1;
  const paragraphKey = () => !art.session ? null : isUnit(art.session) ? art.session.key : art.session.parent;
  function select(key) {
    const P = parse();
    if (key && key.startsWith('fn:')) {
      const note = P.defs.get(key.slice(3));
      if (!note) throw new Error('Сноска не найдена в тексте статьи');
      const parent = paragraphKey() || (P.units.find(u => refsIn(u.text, P.defs).includes(note.id)) || P.units[0] || {}).key;
      art.session = {key, parent, text: note.text};
      return;
    }
    const u = P.units.find(x => x.key === key) || P.units[0];
    if (!u) { art.session = null; return; }
    art.session = sessionOf(P, u);
    try { localStorage.setItem(posKey(), u.key); } catch {}
  }
  // Сеанс абзаца после чужой правки текста (другое устройство, замечание выше): тот же кусок
  // на прежнем месте, иначе абзац с тем же текстом, иначе абзац с тем же номером.
  function resync() {
    const s = art.session;
    if (!s) { select(null); return; }
    const P = parse();
    if (!isUnit(s)) {
      if (!P.units.find(u => u.key === s.parent)) s.parent = (P.units[P.units.length - 1] || {}).key;
      // Замечание, которое сейчас пишут, могло сдвинуться (выше убрали другое, пришли правки
      // с компьютера): то же замечание узнаётся по своим словам.
      if (s.ref && !byRef(P, s.ref)) {
        const same = P.remarks.filter(r => r.kind === s.ref.kind && r.raw === s.ref.raw);
        if (same.length === 1) s.ref = refOf(P, same[0]);
        else if (s.mode === 'new' || s.mode === 'gen') s.ref = null;
        else select(s.parent);   // замечание, на которое отвечали, убрано или изменено
      }
      return;
    }
    if (P.body.slice(s.from, s.to) === s.raw && P.units.some(u => u.from === s.from)) return;
    const same = P.units.filter(u => u.text === s.text), at = P.units.find(u => u.key === s.key);
    const u = at && at.text === s.text ? at : same.length === 1 ? same[0] : at || P.units[P.units.length - 1];
    if (u) { const origin = s.origin; art.session = sessionOf(P, u); if (u.text === s.text) art.session.origin = origin; }
    else art.session = null;
  }
  // Уходим с абзаца, из которого стёрли весь текст: его замечания уходят в общие с началом
  // стёртого текста (как в «Базе»), пустое место убирается. true — абзаца больше нет.
  function leave() {
    const s = art.session;
    if (!isUnit(s) || s.text.trim() || !s.origin.trim()) return false;
    let P = parse(), body = P.body;
    if (body.slice(s.from, s.to) !== s.raw) return false;
    const mine = P.remarks.filter(r => r.kind === 'par' && !r.inline && r.from >= s.from && r.to <= s.to);
    for (let at = s.to; ;) {   // и замечания, стоящие сразу за этим местом
      const gap = body.slice(at).match(/^\s*/)[0].length, next = P.remarks.find(r => r.kind === 'par' && !r.inline && r.from >= at && r.from <= at + gap);
      if (!next) break;
      mine.push(next); at = next.to;
    }
    const gone = short(plain(s.origin), 80), raws = mine.map(r => r.raw);
    for (const raw of raws) {
      const r = R.parseRemarks(body).find(x => x.kind === 'par' && !x.inline && x.raw === raw && x.from >= s.from - 1);
      if (r) body = R.toGeneral(body, r, gone);
    }
    let a = s.from, b = s.from;
    while (a > 0 && /\s/.test(body[a - 1])) a--;
    while (b < body.length && /\s/.test(body[b])) b++;
    // остаток места — только пробелы и пустые строки: соседей разделяет одна пустая строка
    const rest = body.slice(s.from, b);
    if (rest.trim()) return false;
    const glue = a === 0 ? '' : b >= body.length ? '\n' : s.item && /^[ \t]*([-*+]|\d+[.)])\s/.test(body.slice(b)) ? '\n' : '\n\n';
    setBody(body.slice(0, a) + glue + body.slice(b));
    // Абзацы ниже сдвинулись на один номер вверх: на месте стёртого теперь следующий.
    const units = parse().units;
    art.session = null;
    select(units[Math.min(ordinal(s.key), units.length - 1)]?.key);
    return true;
  }
  // Ключ абзаца, выбранного до ухода: если ушли со стёртого абзаца, номера ниже него сдвинулись.
  function leaveFor(key) {
    const from = ordinal(paragraphKey());
    if (!leave() || !key.startsWith('u:')) return key;
    return ordinal(key) > from ? 'u:' + (ordinal(key) - 1) : key;
  }
  function move(direction) {
    const index = ordinal(paragraphKey()), removed = leave(), units = parse().units;
    const next = removed ? (direction > 0 ? index : index - 1) : index + direction;
    if (next < 0 || next >= units.length) {
      toast(direction > 0 ? 'Это последний абзац статьи' : 'Это первый абзац статьи');
      select(units[Math.max(0, Math.min(units.length - 1, removed ? next : index))]?.key);
    } else select(units[next].key);
  }

  // ---------- правка из поля ----------
  function edit(args) {
    if (!art.session || args.workspace !== art.ws || args.label !== art.path)
      throw new Error('Статья или абзац уже другие. Черновик телефона сохранён отдельно.');
    const text = String(args.text), key = String(args.key || ''), own = key === art.session.key;
    if (key.startsWith('r:')) {
      if (!own || args.before !== art.session.text) throw new Error('Замечание уже закрыто. Набранный текст сохранён в черновике телефона.');
      writeRemark(text);
      return;
    }
    if (key.startsWith('fn:')) {
      const P = parse(), note = P.defs.get(key.slice(3));
      if (!note || noteNorm(note.text) !== noteNorm(String(args.before))) throw new Error('Сноска изменилась в другом месте. Черновик телефона сохранён.');
      if (noteNorm(text) !== noteNorm(note.text)) setBody(R.apply(P.body, R.editFootnote(P.body, note, text)));
      if (own) art.session.text = text;
      resyncOthers(own);
      return;
    }
    let P = parse(), s = own ? art.session : null;
    if (s && (s.text !== args.before || P.body.slice(s.from, s.to) !== s.raw)) {
      resync(); P = parse();
      s = art.session && art.session.key === key && art.session.text === args.before ? art.session : null;
    }
    if (!s) {
      // Набранное во время перехода принадлежит абзацу, в котором набиралось: ищем его по ключу
      // и точному прежнему тексту, а сдвинутый слиянием — по тексту.
      const same = P.units.filter(u => u.text === args.before), at = P.units.find(u => u.key === key);
      const u = at && at.text === args.before ? at : same.length === 1 ? same[0] : null;
      if (!u) throw new Error('Абзац изменился в другом месте. Черновик телефона сохранён.');
      s = sessionOf(P, u);
      if (own || !art.session) art.session = s;
    }
    if (text !== s.text) {
      const made = weave(s.lines, s.marks, text);
      setBody(P.body.slice(0, s.from) + made.raw + P.body.slice(s.to));
      Object.assign(s, {to: s.from + made.raw.length, raw: made.raw, text, lines: made.lines, marks: made.marks});
      // Ровно набранная строка, вместе с арабским и огласовками, теперь в тексте статьи.
      if (parse().body.slice(s.from, s.to) !== made.raw) throw new Error('Правка не совпала с исходным текстом');
    }
    resyncOthers(own);
  }
  function resyncOthers(own) { if (!own) resync(); }

  // ---------- замечания ----------
  const gens = P => P.remarks.filter(r => r.kind === 'gen');
  const refOf = (P, r) => r.kind === 'gen' ? {kind: 'gen', index: gens(P).indexOf(r), raw: r.raw} : {kind: 'par', from: r.from, raw: r.raw};
  const byRef = (P, ref) => ref.kind === 'gen' ? gens(P).find((r, i) => i === ref.index && r.raw === ref.raw)
    : P.remarks.find(r => r.kind === 'par' && r.from === ref.from && r.raw === ref.raw);
  function pick(P, args) {
    const n = Number(args.n), raw = String(args.raw ?? '');
    const same = P.remarks.filter(r => r.raw === raw), r = P.remarks.find(x => x.n === n && x.raw === raw) || (same.length === 1 ? same[0] : null);
    if (!r) throw new Error('Замечания изменились — откройте список заново');
    return r;
  }
  function startRemark(args) {
    leave();
    const P = parse(), parent = paragraphKey() || (P.units[0] || {}).key, mode = String(args.mode || 'new');
    if (mode === 'new') {
      if (!P.units.find(u => u.key === parent)) throw new Error('В статье нет абзаца для замечания');
      const selected = String(args.selected || ''), phrase = selected.trim() ? R.phraseOf(selected) : undefined;
      if (selected.trim() && !phrase) toast('Выделено слишком много — замечание будет ко всему абзацу');
      art.session = {key: 'r:new', mode, parent, text: '', phrase, ref: null};
    } else if (mode === 'gen') art.session = {key: 'r:gen', mode, parent, text: '', ref: null};
    else if (mode === 'edit' || mode === 'reply') {
      const r = pick(P, args);
      art.session = {key: 'r:' + mode, mode, parent: P.owner.get(r) || parent, text: mode === 'edit' ? r.text : '', ref: refOf(P, r), thread: r.thread, n: r.n};
    } else throw new Error('Неизвестное действие с замечанием');
  }
  // Замечание пишется в текст статьи по мере набора: первое слово заводит его, стёртый текст
  // убирает (у нового), дальше меняется на месте. «Не то» и ответ — припиской ↩ в переписке.
  function writeRemark(text) {
    const s = art.session, t = text.trim();
    let P = parse(), body = P.body;
    const found = s.ref ? byRef(P, s.ref) : null;
    if (s.ref && !found) throw new Error('Замечание изменилось на другом устройстве. Набранный текст сохранён в черновике телефона.');
    if (s.mode === 'new' || s.mode === 'gen') {
      if (!found) {
        if (t) {
          if (s.mode === 'gen') {
            setBody(R.apply(body, R.writeGeneral(body, [...R.generalItems(body), R.buildInner({text: t})])));
            P = parse(); s.ref = refOf(P, gens(P).pop());
          } else {
            const u = P.units.find(x => x.key === s.parent);
            if (!u) throw new Error('Абзац замечания не найден');
            const change = u.item ? R.remarkInItem(body, u.from, t, s.phrase) : R.remarkAfter(body, u.from, u.to, t, s.phrase);
            setBody(R.apply(body, change));
            P = parse();
            const made = P.remarks.find(r => r.kind === 'par' && !r.inline && r.from >= change.from && r.from <= change.from + change.insert.length);
            if (!made) throw new Error('Не удалось записать замечание в текст');
            s.ref = refOf(P, made);
          }
        }
      } else if (!t) { setBody(R.apply(body, R.removeRemark(body, found))); s.ref = null; }
      else if (t !== found.text) { setBody(R.apply(body, R.editRemark(body, found, t))); s.ref = again(s.ref); }
    } else if (s.mode === 'edit') {
      if (t && t !== found.text) { setBody(R.apply(body, R.editRemark(body, found, t))); s.ref = again(s.ref); }
    } else {
      const thread = t ? [...s.thread, {by: 'author', mark: '↩', text: t}] : s.thread;
      setBody(R.apply(body, R.setRaw(body, found, R.buildInner({...found, thread}))));
      s.ref = again(s.ref);
    }
    s.text = text;
  }
  // То же замечание после записи на своё место: строка та же (у общего — тот же пункт), текст новый.
  function again(ref) {
    const P = parse(), r = ref.kind === 'gen' ? gens(P)[ref.index] : P.remarks.find(x => x.kind === 'par' && x.from === ref.from);
    if (!r) throw new Error('Не удалось записать замечание в текст');
    return refOf(P, r);
  }
  function actRemark(args) {
    const act = String(args.act || '');
    if (act === 'acceptDone') {
      for (let r; (r = parse().remarks.find(x => x.status === 'done'));) setBody(R.apply(parse().body, R.removeRemark(parse().body, r)));
    } else if (act === 'accept' || act === 'remove') {
      const P = parse();
      setBody(R.apply(P.body, R.removeRemark(P.body, pick(P, args))));
    } else throw new Error('Неизвестное действие с замечанием');
    // Число и порядок абзацев от замечаний не зависят: остаёмся на том же абзаце.
    if (isUnit(art.session)) select(art.session.key); else resync();
  }
  function addFootnote(args) {
    const s = art.session;
    if (!isUnit(s)) throw new Error('Вернитесь к абзацу, в котором нужна сноска');
    const P = parse(), made = R.addFootnote(P.body, s.from + rawOffset(s, Number(args.caret) || 0));
    setBody(R.applyAll(P.body, made.changes));
    select(s.key);
    select('fn:' + made.id);
  }

  // ---------- чтение и запись источника ----------
  const normalize = text => { const lf = text.replace(/\r\n/g, '\n'); if (lf !== text) art.crlf = true; return lf; };
  const denormalize = text => art.crlf ? text.replace(/\n/g, '\r\n') : text;
  // Свежий текст источника против нашего: чужие правки принимаются, свои остаются; одно и то же
  // место, изменённое на обоих устройствах, не затирается ни там, ни здесь.
  function pull(fresh) {
    if (fresh === art.base) return true;
    if (!dirty()) { art.text = art.base = fresh; persist(); return true; }
    const merged = mergeThree(art.base, art.text, fresh);
    if (merged == null) return false;
    art.text = merged; art.base = fresh; persist();
    return true;
  }
  const CLASH = 'Это же место статьи изменили на другом устройстве. Правки телефона не отправлены и ничего не затёрли — сверьте текст на компьютере.';
  function save(quiet) {
    const run = saving.then(() => saveNow(quiet));
    saving = run.catch(() => {});
    return run;
  }
  async function saveNow(quiet) {
    if (!art || !dirty()) return;
    const doc = art, mine = doc.text;
    let fresh;
    try { fresh = normalize(await doc.doc.read()); }
    catch (e) {
      if (!quiet) throw e;
      if (!doc.offline) toast('Нет связи — правки остаются на телефоне и уйдут, когда связь появится', true);
      doc.offline = true; return;
    }
    doc.offline = false;
    const target = fresh === doc.base ? mine : mergeThree(doc.base, mine, fresh);
    if (target == null) { if (quiet && !doc.clash) toast(CLASH, true); doc.clash = true; return; }
    doc.clash = false;
    const mergedBoth = fresh !== doc.base && target !== fresh;
    if (target !== fresh) await doc.doc.write(denormalize(target));
    if (art !== doc) return;
    if (doc.text === mine) { doc.text = doc.base = target; }
    else {
      // Набранное во время записи остаётся: общий предок с записанным — отправленный снимок.
      const both = mergeThree(mine, doc.text, target);
      if (both == null) doc.base = mine; else { doc.text = both; doc.base = target; }
    }
    persist(); resync();
    if (mergedBoth) toast('Слиты правки телефона и компьютера');
  }
  async function refresh() {
    let fresh;
    try { fresh = normalize(await art.doc.read()); } catch (e) { art.offline = true; return; }
    art.offline = false;
    if (fresh === art.base) return;
    if (pull(fresh)) { art.clash = false; resync(); }
    else { if (!art.clash) toast(CLASH, true); art.clash = true; }
  }
  // Книгу, открытую в общем ядре, сохраняем перед уходом к статье.
  async function saveBook() {
    try { if (state.fs && autoSyncOn() && (unsavedMap().size || notesFileDirty())) await saveAll({quiet: true}); }
    catch (e) { toast('Книга не сохранилась: ' + e.message, true); }
  }
  async function open(kind, entry) {
    if (art) await close();
    await saveBook();
    const doc = await SOURCES[kind].open(entry || {});
    const meta = load(DOC), draft = load(DRAFT), cached = !!meta && meta.ws === doc.ws && meta.path === doc.path;
    const next = {kind, doc, ws: doc.ws, path: doc.path, name: doc.name, base: '', text: '', crlf: false, session: null, offline: false, clash: false};
    let fresh = null;
    art = next;
    try { fresh = normalize(await doc.read()); }
    catch (e) { if (!cached) { art = null; throw e; } next.offline = true; toast('Нет связи — открыта копия статьи с телефона', true); }
    if (cached) {
      next.base = meta.base;
      next.text = draft && draft.ws === doc.ws && draft.path === doc.path ? draft.text : meta.base;
      if (fresh != null && !pull(fresh)) { next.clash = true; toast(CLASH, true); }
    } else next.base = next.text = fresh;
    persist();
    store(LAST, {kind, entry: doc.entry});
    store(RECENT, {kind, entry: doc.entry, name: doc.name, path: doc.path});
    select(localStorage.getItem(posKey()));
  }
  async function close() {
    if (!art) return;
    leave();
    if (dirty()) {
      await save(false);
      if (dirty()) throw new Error('Статья не сохранена — правки остаются на телефоне. Закройте её, когда они уйдут.');
    }
    art = null; store(LAST, null); store(DRAFT, null); store(DOC, null);
  }

  // Номер версии текста: растёт при любой правке (своей, с компьютера, от слияния). По нему
  // экран чтения узнаёт, что статью пора перерисовать.
  function revision() {
    if (art.revText !== art.text) { art.revText = art.text; art.rev = (art.rev || 0) + 1; }
    return art.rev;
  }
  // Список абзацев с началом текста — только по просьбе (экран «Абзацы статьи»): в снимке после
  // каждой правки он был бы лишним грузом — в статье на 1 МБ это тысячи строк.
  function unitList() {
    const P = parse(), waiting = list => list.filter(r => r.status !== 'open').length;
    return P.units.map(x => ({key: x.key, preview: short(plain(x.text), 120), heading: '', head: x.head, remarks: x.remarks.length, answers: waiting(x.remarks)}));
  }
  // Вся статья для сплошного чтения: абзацы как в поле (без строк замечаний) и сноски.
  function reading() {
    const P = parse();
    return {rev: revision(),
      units: P.units.map(u => ({key: u.key, text: u.text, item: !!u.item, head: u.head ? u.text.match(/^\s*(#+)/)[1].length : 0})),
      notes: [...P.defs.values()].map(f => ({id: f.id, text: f.text}))};
  }

  // ---------- снимок для родного экрана ----------
  function snapshot() {
    const P = parse(), s = art.session, units = P.units, parentKey = paragraphKey();
    const index = Math.min(ordinal(parentKey), units.length - 1);
    const u = units[index] && (!isUnit(s) || units[index].from === s.from) ? units[index] : null;
    const count = status => P.remarks.filter(r => r.status === status).length, open = count('open');
    const waiting = list => list.filter(r => r.status !== 'open').length;
    let heading = art.name;
    for (let i = index; i >= 0; i--) if (units[i].head) { heading = units[i].text.replace(/^\s*#+\s*/, '').trim() || heading; break; }
    const where = new Map(units.map((x, i) => [x.key, i + 1]));
    const fn = s && s.key.startsWith('fn:') ? P.defs.get(s.key.slice(3)) : null;
    const remark = s && s.key.startsWith('r:') ? s : null;
    let current = null;
    if (s) {
      const base = {key: s.key, text: fn && noteNorm(fn.text) !== noteNorm(s.text) ? fn.text : s.text, source: '', heading, position: index + 1,
        editable: true, paired: false, reviewed: false, parts: 1, part: 1, questions: 0, annotations: 0,
        notes: u ? refsIn(u.text, P.defs) : [], service: [], remarks: u ? u.remarks.length : 0, answers: u ? waiting(u.remarks) : 0};
      if (fn) current = {...base, heading: 'Сноска ' + fn.id, note: fn.id, parent: s.parent, markdownNote: false, service: ['[^' + fn.id + ']:']};
      else if (remark) {
        const target = remark.ref ? byRef(P, remark.ref) : null, about = u ? short(plain(u.text), 90) : '';
        current = {...base, parent: s.parent, remark: {mode: remark.mode,
          title: remark.mode === 'gen' ? 'Общее замечание' : remark.mode === 'reply' ? 'Ответ на замечание ' + (target ? target.n : remark.n)
            : remark.mode === 'edit' ? 'Замечание ' + (target ? target.n : remark.n) : 'Замечание · абзац ' + (index + 1),
          about: remark.mode === 'gen' ? 'ко всей статье' : remark.phrase ? 'к словам «' + remark.phrase + '»' : target && target.phrase ? 'к словам «' + target.phrase + '»' : about ? '«' + about + '»' : '',
          written: !!remark.ref}};
      } else current = base;
    }
    return {
      active: true, article: true, mode: 'article', kind: art.kind, workspace: art.ws, label: art.path, title: art.name, rev: revision(),
      dirty: dirty(), textDirty: dirty(), autosaveEnabled: true, backupSaved: !art.backupFailed, offline: !!art.offline, clash: !!art.clash,
      total: units.length,
      chapters: units.filter(x => x.head).map(x => ({label: x.key, title: x.text.replace(/^\s*#+\s*/, '').trim(), level: x.text.match(/^\s*(#+)/)[1].length})),
      remarks: {total: P.remarks.length, open, answers: P.remarks.length - open, done: count('done'),
        list: P.remarks.map(r => ({n: r.n, kind: r.kind, status: r.status, state: R.STATUS_LABEL[r.status], raw: r.raw, text: r.text,
          phrase: r.phrase || '', gone: r.gone || '', anchor: r.kind === 'par' ? r.anchor || '' : '',
          unit: P.owner.get(r) || '', position: where.get(P.owner.get(r)) || 0, thread: r.thread.map(m => ({by: m.by, mark: m.mark, text: m.text}))}))},
      current,
    };
  }

  // ---------- команды родного экрана ----------
  // Свои команды статьи работают всегда; общие (переход, правка, сохранение) — пока статья
  // открыта. Любая другая команда — про перевод: статья сохраняется, закрывается, и команду
  // получает общее ядро.
  const OWN = {
    async articleInfo() {
      const cfg = SOURCES.github.config(), repo = cfg ? cfg.owner + '/' + cfg.repo : '', listed = load(LISTED), recent = load(RECENT);
      return {github: repo, hasToken: !!SOURCES.github.token(), open: !!art, current: art ? art.path : '', kind: art ? art.kind : '',
        recent: recent && recent.kind === 'github' && recent.path ? {path: recent.path, name: recent.name} : null,
        cached: listed && listed.repo === repo ? listed.items : null};
    },
    async articleConnect(args) { await SOURCES.github.connect(args); return {items: await SOURCES.github.list(), github: SOURCES.github.config().owner + '/' + SOURCES.github.config().repo}; },
    async articleList() { return {items: await SOURCES.github.list()}; },
    async articleOpen(args) { await open('github', {path: String(args.path)}); return snapshot(); },
    async articlePick() {
      await SOURCES.file.pick();
      await open('file');
      return snapshot();
    },
    async articleRead() { need(); return reading(); },
    async articleUnits() { need(); return {units: unitList()}; },
    // key — абзац, выбранный в сплошном чтении (иначе замечание к текущему абзацу).
    async articleRemark(args) {
      need();
      const key = String(args.key || '');
      if (key.startsWith('u:') && key !== paragraphKey()) select(leaveFor(key));
      startRemark(args); return snapshot();
    },
    async articleRemarkAct(args) { need(); actRemark(args); return snapshot(); },
    async articleFootnote(args) { need(); addFootnote(args); return snapshot(); },
  };
  const need = () => { if (!art) throw new Error('Статья не открыта'); };
  const SHARED = {
    async select(args) {
      const key = String(args.key || '');
      select(key.startsWith('fn:') ? key : leaveFor(key));
    },
    async edit(args) { edit(args); },
    async move(args) { move(Number(args.direction) || 1); },
    // Раздел статьи — её заголовок; он же приходит при восстановлении черновика телефона.
    async chapter(args) { const key = String(args.label || ''); if (key.startsWith('u:')) select(leaveFor(key)); },
    async save() { await save(false); if (art.clash) throw new Error(CLASH); },
    async autosave() { await save(true); },
    async refresh() { await saving; await refresh(); },
    async status() {},
    async capture() {},
    async native() { resync(); },
  };
  async function route(name, args) {
    if (name === 'boot') {
      const last = load(LAST);
      if (!args.reopen || !last) return PASS;
      await window.androidInit;
      try { await open(last.kind, last.entry); return snapshot(); }
      catch (e) { art = null; toast('Статья не открылась: ' + e.message, true); return PASS; }
    }
    if (OWN[name]) return OWN[name](args);
    if (!art) return PASS;
    if (SHARED[name]) { await SHARED[name](args); return snapshot(); }
    await close();
    return PASS;
  }
  async function call(id, name, args = {}) {
    let value;
    try {
      value = await route(name, args);
      if (value === PASS) return coreCall(id, name, args);
    } catch (error) { NativeCore.result(id, JSON.stringify({error: error.message || String(error)})); return; }
    NativeCore.result(id, JSON.stringify({value}));
  }
  // Этот файл грузится раньше android-core.js и встаёт перед его командами в тот самый миг,
  // когда тот объявляет AndroidCore. Иначе первая команда родного экрана («boot») могла прийти
  // между двумя скриптами — и последняя статья после перезапуска не открывалась.
  const install = core => {
    coreCall = core.call.bind(core);
    core.call = call;
    core.article = {snapshot: () => art ? snapshot() : null, text: () => art ? art.text : null, sources: SOURCES};
    return core;
  };
  if (window.AndroidCore) install(window.AndroidCore);
  else {
    let held;
    Object.defineProperty(window, 'AndroidCore', {configurable: true, get: () => held, set: value => { held = install(value); }});
  }
})();
