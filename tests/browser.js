// Full walk-through in a headless phone-sized browser.
// Local: checks index.html. With SITE=https://876lab.github.io/Scribble/ it checks the live site.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const OUT = path.resolve(__dirname, 'out'); fs.mkdirSync(OUT, { recursive: true });
const URL_ = process.env.SITE || 'file://' + path.resolve(__dirname, '..', 'index.html');

(async () => {
  let pass = 0, fail = 0; const errors = [];
  const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  await page.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/ERR_FAILED|fonts|net::/.test(m.text())) errors.push(m.text()); });
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  const lessons = () => page.evaluate(() => JSON.parse(localStorage.getItem('scribble.v1.lessons') || '[]'));

  await page.goto(URL_);
  await page.waitForSelector('.home');

  if (process.env.SITE) {
    for (const f of ['media/walkthrough.mp4', 'media/walkthrough-poster.jpg']) {
      const r = await page.request.get(new URL(f, URL_).href); ok(r.ok(), 'live file reachable: ' + f);
    }
  }

  // ---- Home Screen icon and app manifest ----
  { const base = process.env.SITE ? URL_ : 'file://' + path.resolve(__dirname, '..') + '/';
    const head = await page.evaluate(() => ({ apple: document.querySelector('link[rel=apple-touch-icon]')?.getAttribute('href'), manifest: document.querySelector('link[rel=manifest]')?.getAttribute('href'), icon: document.querySelector('link[rel=icon][type="image/svg+xml"]')?.getAttribute('href'), title: document.querySelector('meta[name=apple-mobile-web-app-title]')?.content }));
    ok(head.apple === 'icons/apple-touch-icon.png' && head.manifest === 'manifest.webmanifest' && head.icon === 'icons/favicon.svg' && head.title === 'Scribble', 'page names its Home Screen icon, favicon and manifest');
    const man = process.env.SITE ? await (await page.request.get(new URL('manifest.webmanifest', base).href)).json() : JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', 'manifest.webmanifest'), 'utf8'));
    ok(man.name === 'Scribble' && man.display === 'standalone' && man.icons.some(i => i.purpose === 'maskable') && man.icons.some(i => i.sizes === '512x512'), 'manifest has the name, standalone display and icons');
    for (const f of ['icons/apple-touch-icon.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/favicon-32.png', 'icons/favicon.svg', ...man.icons.map(i => i.src)]) {
      if (process.env.SITE) { const r = await page.request.get(new URL(f, base).href); ok(r.ok(), 'icon reachable: ' + f); }
      else ok(fs.existsSync(path.resolve(__dirname, '..', f)), 'icon file exists: ' + f);
    }
    const dims = await page.evaluate(async () => { const load = s => new Promise(r => { const i = new Image(); i.onload = () => r(i.naturalWidth + 'x' + i.naturalHeight); i.onerror = () => r('error'); i.src = s; }); return [await load('icons/apple-touch-icon.png'), await load('icons/icon-512.png')]; });
    ok(dims[0] === '180x180' && dims[1] === '512x512', 'icon sizes are right: ' + dims.join(', '));
    ok(await page.isVisible('.brand .brand-mark svg'), 'the header shows the same mark'); }

  // ---- Home screen ----
  ok(await page.isVisible('text=Watch first.'), 'home screen shows the headline');
  ok(await page.isVisible('#demoVideo'), 'walkthrough video on the home screen');
  ok(await page.isVisible('text=Open an example lesson'), 'example lesson button');
  ok(!(await overflow()), 'home: no sideways scrolling');

  // ---- What's new ----
  const CH = await page.evaluate(() => window.SCRIBBLE.CHANGES.map(c => ({ id: c.id, t: c.t, d: c.d, n: c.b.length })));
  ok(CH.length >= 1 && CH.every(c => /^\d{4}-\d\d-\d\d$/.test(c.d) && c.n >= 1 && c.n <= 4), 'CHANGES entries are dated with 1-4 bullets');
  ok(new Set(CH.map(c => c.id)).size === CH.length, 'CHANGES ids are unique');
  ok(CH.every((c, i) => i === 0 || CH[i - 1].d >= c.d), 'CHANGES newest first');
  ok(await page.isVisible('#newsbtn') && await page.isVisible('#newdot'), "what's new dot shows on first visit");
  ok(new RegExp(CH.length + ' new update').test(await page.getAttribute('#newsbtn', 'aria-label')), "what's new button says how many are new");
  await page.click('#newsbtn');
  ok(await page.isVisible('#news'), "what's new panel opens");
  ok((await page.locator('#news .newsitem strong').first().innerText()) === CH[0].t, 'panel lists the newest entry first');
  ok(await page.locator('#news .newsitem').count() === CH.length, 'panel lists every entry');
  ok(await page.locator('#news .pill.new').count() === CH.length, 'every entry marked New on first visit');
  ok(await page.isHidden('#newdot'), 'dot clears after opening');
  await page.screenshot({ path: OUT + '/news.png' });
  await page.keyboard.press('Escape');
  ok(await page.isHidden('#news'), 'Escape closes the panel');
  await page.reload(); await page.waitForSelector('.home');
  ok(await page.isHidden('#newdot'), 'dot stays cleared after reload');
  await page.screenshot({ path: OUT + '/home.png', fullPage: true });

  // ---- Logic: sections and cards ----
  const logic = await page.evaluate(() => {
    const { normalize, sectionGroups, buildDeck, toMarkdown } = window.SCRIBBLE;
    const N = (id, tag, text, t, level = 0) => ({ id, tag, text, t, level });
    const a = normalize({ id: 'a', title: 'Cells', notes: [N('x', '', 'Intro idea', 5), N('s1', 'section', 'Parts', 10), N('n1', 'key', 'Nucleus holds DNA', 20, 1), N('r', 'rewatch', 'Missed something here', 25, 1), N('n2', 'def', 'Ribosome: makes protein', 30, 1), N('s2', 'section', 'Empty part', 40), N('s3', 'section', 'Energy', 50), N('n3', 'test', 'Mitochondria make ATP', 60, 1)] });
    const g = sectionGroups(a), d = buildDeck(a);
    const c2 = buildDeck(normalize({ id: 'c', title: 'Colon', notes: [N('s', 'section', 'Data Sources:', 0), N('k', '', 'Surveys', 0, 1)] })).find(x => x.sec);
    const b = normalize({ id: 'b', title: 'No sections', notes: [N('m1', '', 'one', 1), N('m2', 'rewatch', 'Missed something here', 2), N('m3', 'q', 'why?', 3)] });
    const gb = sectionGroups(b), db = buildDeck(b);
    const old = normalize({ id: 'o', title: 'Old', notes: [] });
    const md = toMarkdown(normalize({ ...a, dump: 'Nucleus and DNA', dumpAt: Date.parse('2026-10-30T12:00:00') }));
    return {
      groups: g.map(x => [x.id, x.title, x.notes.length, x.real]),
      secCards: d.filter(c => c.sec).map(c => [c.sec, c.front, c.back]),
      defCard: d.some(c => c.front === 'Define: Ribosome'),
      noRewatch: !g.some(x => x.notes.some(n => n.tag === 'rewatch')),
      gb: gb.map(x => [x.id, x.title, x.notes.length, x.real]), dbSec: db.filter(c => c.sec).length, dbQ: db.filter(c => c.src === 'Your question').length,
      colon: c2.front === 'What do you remember about “Data Sources”?' && c2.src === 'Section recall',
      oldOk: old.dump === '' && old.dumpAt === 0 && JSON.stringify(old.dumpMarks) === '{}',
      badMarks: JSON.stringify(normalize({ id: 'z', dumpMarks: ['x'] }).dumpMarks),
      md: /## Brain dump/.test(md) && /Nucleus and DNA/.test(md)
    };
  });
  ok(JSON.stringify(logic.groups) === JSON.stringify([['_start', 'Start of the lesson', 1, false], ['s1', 'Parts', 2, true], ['s3', 'Energy', 1, true]]), 'sections group notes, skip empty sections: ' + JSON.stringify(logic.groups));
  ok(logic.noRewatch, 'rewatch markers are not part of any section');
  ok(logic.secCards.length === 2 && logic.secCards[0][0] === 's1' && logic.secCards[0][1] === 'What do you remember about “Parts”?' && logic.secCards[0][2] === '• Nucleus holds DNA\n• Ribosome: makes protein', 'one recall card per real section with its notes as the answer');
  ok(logic.defCard, 'definition cards still made');
  ok(logic.colon, 'section card drops a trailing colon and hides an unset 00:00 time');
  ok(JSON.stringify(logic.gb) === JSON.stringify([['_start', 'No sections', 2, false]]) && logic.dbSec === 0 && logic.dbQ === 1, 'lesson without sections: one group named after the lesson, no section cards, question card kept');
  ok(logic.oldOk && logic.badMarks === '{}', 'older saved lessons load with empty brain-dump fields');
  ok(logic.md, 'export includes the brain dump');

  // ---- Example lesson ----
  await page.click('text=Open an example lesson');
  await page.waitForSelector('.tabs');
  ok(await page.isVisible('#newsbtn'), "what's new button in the lesson header");
  ok(!(await overflow()), 'lesson header: no sideways scrolling');
  for (const t of ['capture', 'organize', 'summary', 'quiz']) {
    await page.click(`[data-tab=${t}]`);
    ok((await page.locator('#main').innerText()).length > 80, 'tab renders ' + t);
    ok(!(await overflow()), 'no sideways scrolling on ' + t);
  }

  // ---- Take notes ----
  await page.click('[data-tab=capture]');
  await page.fill('#draft', '# Wrap-up'); await page.press('#draft', 'Enter');
  await page.fill('#draft', '! Know the overall equation'); await page.press('#draft', 'Enter');
  await page.click('[data-act=missed]');
  let L = (await lessons())[0];
  const last3 = L.notes.slice(-3).map(n => [n.tag, n.text]);
  ok(JSON.stringify(last3) === JSON.stringify([['section', 'Wrap-up'], ['test', 'Know the overall equation'], ['rewatch', 'Missed something here']]), 'shortcuts and Missed that save the right note types: ' + JSON.stringify(last3));

  // ---- Brain dump ----
  await page.click('[data-tab=quiz]');
  ok(await page.isVisible('#dumpCard >> text=Before your test: brain dump'), 'quiz tab offers the brain dump');
  ok(await page.isVisible('.flash'), 'flashcards still shown under it');
  const deckSize = await page.evaluate(() => window.SCRIBBLE.buildDeck(JSON.parse(localStorage.getItem('scribble.v1.lessons'))[0]).length);
  ok(new RegExp(deckSize + ' cards').test(await page.locator('[data-tab=quiz] small').innerText()), 'tab shows the card count including section cards');
  await page.click('text=Start 2-minute brain dump');
  ok(await page.isVisible('#dumpText'), 'brain dump writing box opens');
  ok(await page.evaluate(() => document.activeElement && document.activeElement.id === 'dumpText'), 'writing box has the cursor');
  ok(/^(2:00|1:5\d) left$/.test((await page.innerText('#dumpLeft')).replace(/^0/, '')), 'two-minute countdown shows: ' + await page.innerText('#dumpLeft'));
  ok(await page.isHidden('.flash'), 'flashcards hidden while writing (no peeking)');
  ok(!(await page.isVisible('text=Mitochondria')), 'notes hidden while writing');
  await page.screenshot({ path: OUT + '/dump-write.png' });
  await page.fill('#dumpText', 'Glycolysis splits glucose. Most ATP from the electron transport chain.');
  await page.click('text=Check against my notes');
  const secs = await page.locator('.sec').count();
  const expectSecs = await page.evaluate(() => window.SCRIBBLE.sectionGroups(JSON.parse(localStorage.getItem('scribble.v1.lessons'))[0]).length);
  ok(secs === expectSecs && secs >= 2, `compare view lists every section (${secs})`);
  ok(await page.isVisible('.dump-mine >> text=Glycolysis splits glucose'), 'compare view shows what was written');
  L = (await lessons())[0];
  ok(L.dump.startsWith('Glycolysis') && L.dumpAt > 0, 'brain dump saved with the lesson');
  await page.locator('.sec').nth(0).locator('[data-m=missed]').click();
  await page.locator('.sec').nth(1).locator('[data-m=had]').click();
  ok(await page.locator('.sec.missed').count() === 1 && await page.locator('.sec.had').count() === 1, 'sections can be marked missed or had');
  ok(await page.isVisible('text=2 of ' + secs + ' checked'), 'progress line counts checked sections');
  await page.locator('.sec').nth(1).locator('[data-m=had]').click();
  ok(await page.locator('.sec.had').count() === 0, 'tapping again clears a mark');
  await page.locator('.sec').nth(1).locator('[data-m=had]').click();
  ok(!(await overflow()), 'compare view: no sideways scrolling');
  await page.screenshot({ path: OUT + '/dump-compare.png', fullPage: true });
  L = (await lessons())[0];
  ok(Object.values(L.dumpMarks).sort().join() === 'had,missed', 'marks saved with the lesson');
  await page.click('text=Quiz me on the 1 I missed');
  ok(await page.isVisible('.flash >> text=What do you remember about'), 'missed-section quiz shows a section card');
  ok(/Card 1 of 1/.test(await page.innerText('.progress')), 'missed-section quiz has just the missed one');
  await page.click('text=Show answer'); await page.click('[data-act=grade][data-g="1"]');
  ok(await page.isVisible('text=Round finished'), 'missed-section round finishes');
  // Answer box on quiz cards
  await page.click('text=Start over');
  ok(await page.isVisible('#quizAns'), 'quiz card has a box to type the answer');
  await page.fill('#quizAns', 'My typed answer\nsecond line');
  await page.click('.btn[data-act=flip]');
  ok(await page.isVisible('.flash .mine >> text=My typed answer') && await page.isVisible('.flash .mine-lbl >> text=From your notes'), 'Show answer puts the typed answer above the real one');
  ok(await page.isHidden('#quizAns'), 'answer box hides once the answer shows');
  await page.click('[data-act=grade][data-g="0"]');
  ok((await page.inputValue('#quizAns')) === '', 'next card starts with an empty answer box');
  await page.fill('#quizAns', 'quick'); await page.press('#quizAns', 'Control+Enter');
  ok(await page.isVisible('.flash .mine >> text=quick'), 'Ctrl+Enter in the answer box shows the answer');
  await page.screenshot({ path: OUT + '/quiz-answer.png' });
  await page.reload(); await page.waitForSelector('.home'); await page.click('.lesson');
  await page.click('[data-tab=summary]'); await page.click('[data-tab=quiz]');
  ok(await page.isVisible('text=Last one') && await page.isVisible('text=See last check'), 'quiz tab remembers the last brain dump');
  await page.click('text=See last check');
  ok(await page.locator('.sec.missed').count() === 1, 'last check reopens with its marks');
  await page.click('[data-act=dumpClose]');
  // Leaving mid-dump keeps what was typed
  await page.click('text=Start 2-minute brain dump'); await page.fill('#dumpText', 'Draft that should survive');
  await page.click('[data-tab=organize]');
  ok((await lessons())[0].dump === 'Draft that should survive', 'switching tabs mid-dump keeps the text');
  await page.click('[data-tab=quiz]'); await page.click('text=Start 2-minute brain dump');
  ok((await page.inputValue('#dumpText')) === 'Draft that should survive', 'next brain dump starts from the saved text');
  await page.click('text=Cancel');

  // ---- Search ----
  { const L = await page.evaluate(() => { const { searchTerms, hl, matchesAll } = window.SCRIBBLE; return [searchTerms('"Electron transport"  ATP  '), hl('Café au lait', ['cafe']), hl('<b>x</b>', ['b']), matchesAll('The Krebs cycle', ['cycle', 'krebs']), matchesAll('The Krebs cycle', ['krebs', 'atp']), hl('Résumé résumé', ['resume'])]; });
    ok(JSON.stringify(L[0]) === '["electron transport","atp"]', 'search words and "quoted phrases" are read correctly');
    ok(L[1] === '<mark class="hl">Café</mark> au lait', 'accents ignored and the original text highlighted');
    ok(L[2] === '&lt;<mark class="hl">b</mark>&gt;x&lt;/<mark class="hl">b</mark>&gt;', 'highlighting never lets note text become page code');
    ok(L[3] === true && L[4] === false, 'every word must appear');
    ok(L[5] === '<mark class="hl">Résumé</mark> <mark class="hl">résumé</mark>', 'every occurrence highlighted'); }
  await page.click('[data-act=home]');
  await page.click('text=+ New lesson'); await page.fill('#nfTitle', 'Photosynthesis'); await page.fill('#nfCourse', 'BIO 101'); await page.click('text=Start taking notes');
  for (const x of ['# Light reactions', 'Chlorophyll absorbs light in the thylakoid', 'Café-au-lait colour example', 'Plant cells have mitochondria too', '<img src=x onerror="window.__xss=1">']) { await page.fill('#draft', x); await page.press('#draft', 'Enter'); }
  await page.click('[data-act=home]');
  ok(await page.isVisible('#libSearch'), 'search box on the home screen');
  const libSearch = async q => { await page.fill('#libSearch', q); await page.waitForTimeout(250); };
  await libSearch('mitochondria');
  ok(/in 2 lessons/.test(await page.textContent('#searchCount')), 'search finds matches across lessons: ' + await page.textContent('#searchCount'));
  ok((await page.locator('#libBody mark.hl').allInnerTexts()).every(x => x.toLowerCase() === 'mitochondria') && await page.locator('#libBody mark.hl').count() >= 2, 'matches highlighted');
  ok(await page.locator('.lesson-list').count() === 0, 'lesson list replaced by results while searching');
  ok(await page.$eval('#libBody mark.hl', el => getComputedStyle(el).display) === 'inline', 'highlights stay inside the sentence');
  ok(await page.isVisible('[data-act=clearSearch][data-for=libSearch]'), 'clear button shows while searching');
  ok(!(await overflow()), 'search results: no sideways scrolling');
  await page.screenshot({ path: OUT + '/search.png', fullPage: true });
  await libSearch('CAFE');
  ok(/^1 match in 1 lesson/.test(await page.textContent('#searchCount')) && (await page.locator('#libBody mark.hl').first().innerText()) === 'Café', 'capitals and accents ignored');
  await libSearch('glucose oxygen');
  ok(await page.isVisible('#libBody >> text=Overall: glucose'), 'two words find the note containing both');
  await libSearch('"electron transport"');
  ok(await page.locator('.hit').count() >= 1, 'quoted phrase matches');
  await libSearch('"transport electron"');
  ok(await page.isVisible('text=No matches for'), 'quoted words must appear together');
  await libSearch('onerror');
  ok(await page.isVisible('#libBody >> text=<img src=x'), 'unsafe-looking note text shows as plain text');
  ok(await page.locator('#libBody img').count() === 0 && !(await page.evaluate(() => window.__xss)), 'unsafe-looking note text never runs');
  await libSearch('three stages');
  ok(await page.isVisible('#libBody .hit b >> text=The three stages'), 'section headings are searched too');
  await libSearch('krebs');
  await page.locator('.hit').first().click();
  ok(await page.isVisible('#noteSearch') && await page.getAttribute('[data-tab=organize]', 'aria-selected') === 'true', 'tapping a match opens the lesson in Organize');
  { const j = page.locator('.note.jump'); ok(await j.count() === 1 && /Krebs/i.test(await j.innerText()), 'the matching note is marked');
    ok(await j.evaluate(el => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }), 'the matching note is scrolled into view'); }
  await page.click('[data-act=home]');
  ok((await page.inputValue('#libSearch')) === 'krebs' && await page.locator('.res').count() >= 1, 'home search stays until cleared');
  await page.locator('.res-head').first().click();
  ok((await page.inputValue('#noteSearch')) === 'krebs' && /<b>2<\/b> notes match/.test(await page.innerHTML('#orgHint')) && await page.locator('#orgList mark.hl').count() === 2, 'opening a result carries the search into the lesson');
  // Search within a lesson
  const noteSearch = async q => { await page.fill('#noteSearch', q); await page.waitForTimeout(250); };
  await noteSearch('glycolysis');
  { const rows = await page.locator('#orgList .note').allInnerTexts();
    ok(rows.length === 3 && /The three stages/.test(rows[0]) && rows.slice(1).every(r => /glycolysis/i.test(r)), 'lesson search shows matching notes with their section: ' + rows.length);
    ok(/2<\/b> notes match/.test(await page.innerHTML('#orgHint')), 'lesson search counts the matches'); }
  await page.locator('#orgList .note:not(.section)').first().click();
  ok(await page.isDisabled('.actionbar [data-act=mv][data-d="-1"]') && await page.isDisabled('.actionbar [data-act=mv][data-d="1"]'), 'moving notes is off while searching');
  await page.locator('#orgList .note:not(.section)').first().click();
  await page.click('[data-act=filter][data-f=key]');
  ok((await page.locator('#orgList .note:not(.section)').allInnerTexts()).every(r => /Key idea/i.test(r) && /glycolysis/i.test(r)) && await page.locator('#orgList .note:not(.section)').count() === 1, 'search and type filter work together');
  await page.click('[data-act=filter][data-f=all]');
  await noteSearch('zzzz');
  ok(await page.isVisible('#orgList >> text=No notes match'), 'lesson search says when nothing matches');
  await page.click('[data-act=clearSearch][data-for=noteSearch]'); await page.waitForTimeout(250);
  { const total = await page.evaluate(() => JSON.parse(localStorage.getItem('scribble.v1.lessons')).find(x => x.example).notes.length);
    ok(await page.locator('#orgList .note').count() === total && await page.isHidden('[data-act=clearSearch][data-for=noteSearch]'), 'clearing the search shows every note again'); }
  await noteSearch('atp'); await page.press('#noteSearch', 'Escape'); await page.waitForTimeout(250);
  ok((await page.inputValue('#noteSearch')) === '', 'Escape clears the search');
  await page.click('[data-act=home]'); await page.click('[data-act=clearSearch][data-for=libSearch]'); await page.waitForTimeout(250);
  ok(await page.locator('.lesson').count() === 2, 'clearing the home search brings back the lesson list');
  await page.keyboard.press('/');
  ok(await page.evaluate(() => document.activeElement.id) === 'libSearch', 'the / key jumps to search');
  await page.locator('.lesson', { hasText: 'Cellular respiration' }).click();

  // ---- Export: PDF and Word ----
  await page.click('[data-tab=summary]');
  ok(await page.isVisible('.gloss >> text=Cellular respiration'), 'Summary shows a Key terms table built from definitions');
  await page.click('[data-act=export]');
  ok(await page.isVisible('#exportPanel'), 'export panel opens');
  ok(await page.isVisible('[data-fmt=pdf]') && await page.isVisible('[data-fmt=docx]'), 'PDF and Word buttons shown');
  ok(!(await overflow()), 'export panel: no sideways scrolling');
  await page.screenshot({ path: OUT + '/export.png' });
  const grab = async fmtx => { const [dl] = await Promise.all([page.waitForEvent('download'), page.click(`[data-fmt=${fmtx}]`)]); const f = path.join(OUT, 'export-' + fmtx + path.extname(dl.suggestedFilename())); await dl.saveAs(f); return { name: dl.suggestedFilename(), buf: fs.readFileSync(f) }; };
  const pdf = await grab('pdf');
  ok(pdf.name === 'Cellular respiration.pdf', 'PDF file name from the lesson title: ' + pdf.name);
  { const s = pdf.buf.toString('latin1');
    ok(s.startsWith('%PDF-1.4') && s.trimEnd().endsWith('%%EOF'), 'PDF has a header and end marker');
    const xref = +s.match(/startxref\n(\d+)/)[1], rows = s.slice(xref).split('\n').slice(3).filter(r => / 00000 n $/.test(r)).map(r => +r.slice(0, 10));
    ok(rows.length > 6 && rows.every((o, i) => s.startsWith(`${i + 1} 0 obj`, o)), 'every PDF object is where the index says');
    const lens = [...s.matchAll(/<< \/Length (\d+) >>\nstream\n/g)];
    ok(lens.length >= 1 && lens.every(m => s.substr(m.index + m[0].length + +m[1], 10) === '\nendstream'), 'PDF page streams have the right lengths');
    ok(/\(Cellular respiration\)/.test(s) && /Most of it happens in the mitochondria/.test(s), 'PDF contains the notes');
    ok(/Key terms/.test(s) && /Rewatch before the test/.test(s), 'PDF has the Key terms table and rewatch list'); }
  const doc = await grab('docx');
  ok(doc.name === 'Cellular respiration.docx', 'Word file name: ' + doc.name);
  { const b = doc.buf, zlib = require('zlib'), files = {};
    const eocd = b.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06])); let p = b.readUInt32LE(eocd + 16);
    for (let i = 0; i < b.readUInt16LE(eocd + 10); i++) { const crc = b.readUInt32LE(p + 16), size = b.readUInt32LE(p + 20), nl = b.readUInt16LE(p + 28), off = b.readUInt32LE(p + 42), name = b.toString('utf8', p + 46, p + 46 + nl); const ln = b.readUInt16LE(off + 26), data = b.subarray(off + 30 + ln, off + 30 + ln + size); files[name] = { ok: !zlib.crc32 || zlib.crc32(data) === crc, text: data.toString('utf8') }; p += 46 + nl; }
    ok(['[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'word/styles.xml', 'docProps/core.xml'].every(n => files[n]), 'Word file has its parts: ' + Object.keys(files).join(','));
    ok(Object.values(files).every(f => f.ok), 'Word file checksums match');
    const bad = await page.evaluate(parts => parts.filter(x => new DOMParser().parseFromString(x, 'application/xml').getElementsByTagName('parsererror').length).length, Object.values(files).map(f => f.text));
    ok(bad === 0, 'every Word part is well-formed XML');
    const d = files['word/document.xml'].text;
    ok(/<w:pStyle w:val="Title"\/>/.test(d) && /Heading2/.test(d) && /<w:tbl>/.test(d) && /w:highlight w:val="yellow"/.test(d), 'Word file has title, section headings, Key terms table and highlighted test notes'); }
  await page.uncheck('#exportExtras');
  const pdf2 = await grab('pdf');
  ok(!/My summary|Rewatch before the test/.test(pdf2.buf.toString('latin1')) && /Key terms/.test(pdf2.buf.toString('latin1')), 'unticking extras leaves out summaries but keeps notes and key terms');
  await page.click('#exportPanel summary');
  ok((await page.inputValue('#exportText')).startsWith('# Cellular respiration'), 'plain text still available');
  await page.keyboard.press('Escape');
  ok(await page.isHidden('#exportPanel'), 'Escape closes the export panel');

  // ---- Flashcards for Anki (CSV) and Quizlet (pasted text) ----
  { const parseCSV = t => { const rows = []; let row = [], f = '', i = 0, inq = false; for (; i < t.length; i++) { const c = t[i]; if (inq) { if (c === '"' && t[i + 1] === '"') { f += '"'; i++; } else if (c === '"') inq = false; else f += c; } else if (c === '"') inq = true; else if (c === ',') { row.push(f); f = ''; } else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; } else f += c; } if (f || row.length) { row.push(f); rows.push(row); } return rows; };
    const savedBefore = await page.evaluate(() => localStorage.getItem('scribble.v1.lessons'));
    const deckN = await page.evaluate(() => { const S = window.SCRIBBLE, l = JSON.parse(localStorage.getItem('scribble.v1.lessons')).map(S.normalize).find(x => x.title === 'Cellular respiration'); return S.buildDeck(l).length; });
    await page.click('[data-act=export]');
    ok(await page.isVisible('#flashExp') && new RegExp(`· ${deckN} cards?$`).test(await page.textContent('#flashExp .label')), 'export panel offers flashcards with the Quiz me card count: ' + deckN);
    ok(await page.isVisible('[data-fmt=csv]') && await page.isVisible('[data-act=copyQuizlet]'), 'Save for Anki and Copy for Quizlet buttons shown');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-fmt=csv]')]);
    const csvPath = path.join(OUT, 'flashcards.csv'); await dl.saveAs(csvPath);
    ok(dl.suggestedFilename() === 'Cellular respiration - flashcards.csv', 'Anki file name: ' + dl.suggestedFilename());
    const csv = fs.readFileSync(csvPath, 'utf8'), lines = csv.split('\n');
    ok(lines[0] === '#separator:Comma' && lines[1] === '#html:false' && /^#deck:Scribble::\S/.test(lines[2]) && lines[3] === '#columns:Front,Back,Tags' && lines[4] === '#tags column:3', 'Anki file headers: ' + lines.slice(0, 5).join(' / '));
    ok(csv.charCodeAt(0) === 35, 'Anki file starts with the header, no byte-order mark');
    const rows = parseCSV(csv.split('\n').filter(x => !x.startsWith('#')).join('\n'));
    const fronts = await page.evaluate(() => { const S = window.SCRIBBLE, l = JSON.parse(localStorage.getItem('scribble.v1.lessons')).map(S.normalize).find(x => x.title === 'Cellular respiration'); return S.buildDeck(l).map(c => c.front.trim()); });
    ok(rows.length === deckN && rows.every(r => r.length === 3), 'one row of Front, Back, Tags per card: ' + rows.length);
    ok(rows.every((r, i) => r[0] === fronts[i]) && rows.every(r => r[2].split(' ')[0] === 'Scribble' && !/\s{2}/.test(r[2])), 'fronts match Quiz me, tags start with Scribble');
    ok(rows.some(r => r[1].includes('\n')), 'multi-line answers keep their line breaks');
    const qt = await page.inputValue('#quizletText');
    ok(qt.split('\n').length === deckN && qt.split('\n').every(x => x.split('\t').length === 2), 'Quizlet text: one line per card, one tab each');
    await page.click('#flashHow summary');
    ok(await page.isVisible('#flashHow >> text=File → Import') && await page.isVisible('#flashHow >> text=New line'), 'import steps for Anki and Quizlet');
    ok(!(await overflow()), 'flashcards section: no sideways scrolling');
    await page.locator('#flashExp').scrollIntoViewIfNeeded(); await page.screenshot({ path: OUT + '/export-flashcards.png' });
    await page.emulateMedia({ colorScheme: 'dark' }); await page.waitForTimeout(100);
    await page.locator('#flashExp').scrollIntoViewIfNeeded(); await page.screenshot({ path: OUT + '/export-flashcards-dark.png' });
    ok(!(await overflow()), 'flashcards section in dark mode: no sideways scrolling');
    await page.emulateMedia({ colorScheme: 'light' });
    await page.click('[data-act=copyQuizlet]');
    ok(await page.waitForFunction(() => /Copied \d+ cards|Selected/.test(document.querySelector('.toast')?.textContent || ''), null, { timeout: 3000 }).then(() => true, () => false), 'Copy for Quizlet copies (or selects) the cards');
    await page.keyboard.press('Escape');
    const T = await page.evaluate(() => { const S = window.SCRIBBLE, N = x => S.normalize(x);
      const a = N({ id: 'fa', title: 'Glycolysis, part "one"', course: 'Bio: 101', notes: [
        { text: 'Why, "really"?', tag: 'q', t: 0 }, { text: 'Where?', tag: 'q', t: 75 }, { text: 'ATP: energy\tcurrency', tag: 'def' },
        { text: 'Steps', tag: 'section' }, { text: 'one, two', level: 1 }, { text: 'three', level: 1 }] });
      const b = N({ id: 'fb', title: 'Krebs', course: 'Bio: 101', notes: [{ text: 'NADH = carrier', tag: 'def' }] });
      const c = { isCourse: true, title: 'Bio: 101', course: 'Bio: 101', lessons: [a, b] };
      return { cards: S.flashCards(a), csv: S.ankiCSV(a), ql: S.quizletText(a), ccsv: S.ankiCSV(c), cN: S.flashCards(c).length, aN: S.buildDeck(a).length, bN: S.buildDeck(b).length, empty: S.ankiCSV(N({ id: 'fe', title: 'E', notes: [] })) }; });
    ok(T.cards[0].back === 'Answer from memory, then check your notes.' && T.cards[1].back === 'Answer from memory, then check the video at 01:15.', 'a question without an answer: no 00:00 time on its card, real times kept');
    const tr = parseCSV(T.csv.split('\n').filter(x => !x.startsWith('#')).join('\n'));
    ok(tr[0][0] === 'Why, "really"?' && tr.find(r => r[0] === 'Define: ATP')?.[1] === 'energy\tcurrency' && tr.some(r => r[1] === '• one, two\n• three'), 'commas, quotes, tabs and line breaks survive the CSV');
    ok(/^#deck:Scribble::Bio 101$/m.test(T.csv) && tr[0][2] === 'Scribble Bio_101 Glycolysis_part_one', 'deck from the course (colons removed) and safe tags: ' + tr[0][2]);
    ok(T.ql.split('\n').every(x => x.split('\t').length === 2) && T.ql.includes('Define: ATP\tenergy currency') && T.ql.includes('• one, two • three'), 'Quizlet text flattens tabs and line breaks inside a card');
    const cr = parseCSV(T.ccsv.split('\n').filter(x => !x.startsWith('#')).join('\n'));
    ok(T.cN === T.aN + T.bN && cr.length === T.cN && /^#deck:Scribble::Bio 101$/m.test(T.ccsv) && cr[cr.length - 1][2] === 'Scribble Bio_101 Krebs', 'whole course: every lesson\'s cards, tagged by lesson');
    ok(T.empty.split('\n').filter(x => x && !x.startsWith('#')).length === 0, 'a lesson with no cards gives headers only');
    await page.click('[data-tab=quiz]');
    await page.click('[data-act=export][data-to=flash]');
    ok(await page.isVisible('#exportPanel') && await page.locator('#flashExp').isVisible() && await page.evaluate(() => { const r = document.querySelector('#flashExp').getBoundingClientRect(); return r.top < innerHeight && r.bottom > 0; }), 'Quiz me → Use in Anki or Quizlet opens Export at the flashcards');
    await page.keyboard.press('Escape');
    ok(await page.evaluate(() => localStorage.getItem('scribble.v1.lessons')) === savedBefore, 'flashcard export changes no saved lesson'); }
  const enc = await page.evaluate(() => [window.SCRIBBLE.toWin('“Café” — ★ → μ 🧠'), window.SCRIBBLE.crc32(new TextEncoder().encode('123456789'))]);
  ok(enc[0] === '\x93Café\x94 \x97 * -> \xB5 ?' && enc[1] === 0xCBF43926, 'PDF text encoding and zip checksum are correct: ' + JSON.stringify(enc[0]));

  // ---- Select several notes, move/delete together, undo ----
  { const mm = await page.evaluate(() => { const { moveMany, canMoveMany } = window.SCRIBBLE; const mk = ids => ({ notes: [...ids].map(id => ({ id })) }); const ord = l => l.notes.map(n => n.id).join('');
      const a = mk('abcdef'); moveMany(a, new Set(['c', 'd']), -1); const r1 = ord(a);
      const b = mk('abcdef'); moveMany(b, new Set(['a', 'b', 'e']), -1); const r2 = ord(b);
      const c = mk('abcdef'); moveMany(c, new Set(['b', 'd']), 1); const r3 = ord(c);
      return [r1, r2, r3, canMoveMany(mk('abc'), new Set(['a', 'b']), -1), canMoveMany(mk('abc'), new Set(['b', 'c']), 1), canMoveMany(mk('abc'), new Set(['b', 'c']), -1)]; });
    ok(mm[0] === 'acdbef', 'a block of selected notes moves up together: ' + mm[0]);
    ok(mm[1] === 'abcedf', 'notes already at the top stay, the others move: ' + mm[1]);
    ok(mm[2] === 'acbedf', 'separate selected notes each move down: ' + mm[2]);
    ok(mm[3] === false && mm[4] === false && mm[5] === true, 'up/down know when a selection cannot move'); }
  await page.click('[data-tab=organize]');
  const exNotes = async () => (await lessons()).find(x => x.example).notes;
  const before = await exNotes();
  ok(await page.isVisible('#multiBtn'), 'Select several button in Organize');
  await page.click('#multiBtn');
  ok(await page.isVisible('.actionbar.multi') && /Tap notes to select/.test(await page.innerText('#selCount')), 'select mode shows its toolbar');
  ok(await page.locator('#orgList .note.pick[role=checkbox]').count() === before.length, 'every note gets a tick box');
  const pickIdx = [3, 4, 5];
  for (const i of pickIdx) await page.locator(`#orgList .note[data-id="${before[i].id}"]`).click();
  ok(/3 notes selected/.test(await page.innerText('#selCount')), 'counts selected notes');
  ok(await page.locator('#orgList .note[aria-checked=true]').count() === 3, 'selected notes are ticked');
  await page.click('[data-act=mvMany][data-d="-1"]');
  { const n = (await exNotes()).map(x => x.id); ok(n.slice(2, 5).join() === pickIdx.map(i => before[i].id).join() && n[5] === before[2].id, 'Up moves the 3 notes together'); }
  await page.click('[data-act=mvMany][data-d="1"]'); await page.click('[data-act=mvMany][data-d="1"]');
  { const n = (await exNotes()).map(x => x.id); ok(n.slice(4, 7).join() === pickIdx.map(i => before[i].id).join(), 'Down moves them together, twice'); }
  await page.click('[data-act=mvMany][data-d="-1"]');
  ok(JSON.stringify((await exNotes()).map(x => x.id)) === JSON.stringify(before.map(x => x.id)), 'back where they started');
  await page.click('[data-act=retagMany][data-tag=key]');
  ok((await exNotes()).filter(x => pickIdx.map(i => before[i].id).includes(x.id)).every(x => x.tag === 'key'), 'one tap retypes all selected notes');
  const tagged = await exNotes();
  await page.click('[data-act=delMany]');
  ok((await exNotes()).length === before.length - 3, 'Delete removes all selected notes');
  ok(await page.isVisible('.toast >> text=3 notes deleted') && await page.isVisible('.toast [data-act=undo]'), 'message says how many were deleted, with Undo');
  ok(await page.isVisible('#undoBtn'), 'Undo delete button stays in Organize');
  ok(await page.evaluate(() => { const a = document.querySelector('.toast').getBoundingClientRect(), b = document.querySelector('.actionbar').getBoundingClientRect(); return a.bottom <= b.top; }), 'the message sits above the toolbar, not on it');
  await page.click('.toast [data-act=undo]');
  ok(JSON.stringify(await exNotes()) === JSON.stringify(tagged), 'Undo puts the notes back exactly where they were');
  ok(await page.isHidden('#undoBtn'), 'nothing left to undo');
  // two deletes in a row, undone one at a time with the Organize button
  const ids = (await exNotes()).map(x => x.id);
  await page.locator(`#orgList .note[data-id="${ids[1]}"]`).click(); await page.click('[data-act=delMany]');
  await page.locator(`#orgList .note[data-id="${ids[7]}"]`).click(); await page.locator(`#orgList .note[data-id="${ids[8]}"]`).click(); await page.click('[data-act=delMany]');
  ok((await exNotes()).length === ids.length - 3 && /Undo delete \(2\)/.test(await page.innerText('#undoBtn')), 'two deletes can be undone: ' + await page.innerText('#undoBtn'));
  await page.waitForTimeout(8200);
  ok(await page.isVisible('#undoBtn'), 'Undo delete is still there after the message goes away');
  await page.click('#undoBtn'); ok((await exNotes()).length === ids.length - 1, 'first undo brings back the latest delete');
  await page.click('#undoBtn'); ok(JSON.stringify((await exNotes()).map(x => x.id)) === JSON.stringify(ids), 'second undo brings back the earlier one, in order');
  await page.locator(`#orgList .note[data-id="${ids[0]}"]`).click();
  ok(await page.isDisabled('[data-act=mvMany][data-d="-1"]'), 'Up is off when the selection is already at the top');
  await page.screenshot({ path: OUT + '/multi-select.png' });
  ok(!(await overflow()), 'select mode: no sideways scrolling');
  await page.click('.actionbar [data-act=multiToggle]');
  ok(await page.isHidden('.actionbar') && await page.locator('#orgList .note.pick').count() === 0, 'Done leaves select mode');
  // From a single note: Select, then edit-to-empty is undoable
  await page.locator(`#orgList .note[data-id="${ids[2]}"]`).click();
  await page.click('.actionbar [data-act=multiFrom]');
  ok(/1 note selected/.test(await page.innerText('#selCount')), 'Select on a note starts select mode with that note ticked');
  await page.click('.actionbar [data-act=multiToggle]');
  await page.locator(`#orgList .note[data-id="${ids[2]}"]`).click(); await page.click('.actionbar [data-act=edit]');
  await page.fill('#editText', ''); await page.click('[data-act=editSave]');
  ok((await exNotes()).length === ids.length - 1 && await page.isVisible('#undoBtn'), 'emptying a note deletes it, and that can be undone too');
  await page.click('#undoBtn'); ok((await exNotes()).length === ids.length, 'restored');

  // ---- Take notes: add notes in between ----
  await page.click('[data-tab=capture]');
  ok(await page.isVisible('text=Tip: tap any note'), 'Take notes explains how to add in between');
  if (await page.isVisible('[data-act=showAll]')) await page.click('[data-act=showAll]');
  const cap0 = await exNotes(), anchor = cap0.find(x => x.tag !== 'section' && x.level === 2) || cap0[3], ai = cap0.indexOf(cap0.find(x => x.id === anchor.id));
  await page.locator(`#recent .note[data-id="${anchor.id}"]`).click();
  ok(await page.isVisible('#insBanner') && (await page.innerText('#insBanner')).includes(anchor.text.slice(0, 20)), 'banner shows where new notes will go');
  ok(await page.locator(`#recent .note.anchor[data-id="${anchor.id}"]`).count() === 1, 'the chosen note is marked');
  ok(await page.evaluate(() => document.activeElement.id) === 'draft', 'cursor jumps to the note box');
  await page.fill('#draft', 'Inserted one'); await page.press('#draft', 'Enter');
  await page.fill('#draft', 'Inserted two'); await page.press('#draft', 'Enter');
  { const n = await exNotes(); ok(n[ai + 1].text === 'Inserted one' && n[ai + 2].text === 'Inserted two', 'new notes go right below the chosen note, in order');
    ok(n[ai + 1].t === anchor.t && n[ai + 1].level === anchor.level, 'they take its video time and indent');
    ok(n.length === cap0.length + 2, 'nothing else changed'); }
  ok(await page.locator('#recent .note.anchor', { hasText: 'Inserted two' }).count() === 1, 'the insert point follows the newest note');
  { const sec = cap0.find(x => x.tag === 'section'); await page.locator(`#recent .note[data-id="${sec.id}"]`).click();
    await page.fill('#draft', 'Right under the heading'); await page.press('#draft', 'Enter');
    const n = await exNotes(), si = n.findIndex(x => x.id === sec.id); ok(n[si + 1].text === 'Right under the heading' && n[si + 1].level === 1, 'adding below a section heading makes a point under it'); }
  await page.click('[data-act=insertCancel]');
  ok(await page.isHidden('#insBanner'), '"Add at the end instead" turns it off');
  await page.fill('#draft', 'Back at the end'); await page.press('#draft', 'Enter');
  ok((await exNotes()).slice(-1)[0].text === 'Back at the end', 'new notes go at the end again');
  await page.screenshot({ path: OUT + '/insert.png' });

  // ---- Dark theme and reload ----
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.click('[data-tab=quiz]');
  await page.click('text=Start 2-minute brain dump'); await page.click('text=Check against my notes');
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  ok(bg !== 'rgb(237, 241, 247)' && bg !== 'rgba(0, 0, 0, 0)', 'dark theme repaints the page: ' + bg);
  ok(!(await overflow()), 'dark theme: no sideways scrolling');
  await page.screenshot({ path: OUT + '/dump-compare-dark.png', fullPage: true });
  await page.click('[data-act=home]');
  await page.screenshot({ path: OUT + '/home-dark.png' });
  await page.reload(); await page.waitForSelector('.home');
  ok(await page.locator('.lesson').count() === 2, 'lessons survive a reload');

  // ---- Home screen for returning users ----
  { const ns = await page.evaluate(() => { const { normalize, nextStep, dateGroup } = window.SCRIBBLE; const N = (id, tag, text) => ({ id, tag, text, level: 1, t: 0 });
      const b = { id: 'b', title: 'B', notes: [N('s', 'section', 'S'), N('x', '', 'x')] };
      const steps = [normalize({ id: 'a', title: 'A', notes: [] }), normalize(b), normalize({ ...b, dumpAt: 1, dumpMarks: { s: 'missed' } }), normalize({ ...b, dumpAt: 1 }), normalize({ ...b, dumpAt: 1, quizAt: 1 })].map(x => nextStep(x).tab + ':' + nextStep(x).btn);
      const now = Date.now(); return { steps, groups: [dateGroup(now), dateGroup(now - 864e5), dateGroup(now - 3 * 864e5), dateGroup(now - 40 * 864e5)] }; });
    ok(JSON.stringify(ns.steps) === JSON.stringify(['capture:Take notes', 'quiz:Start brain dump', 'quiz:Review what I missed', 'quiz:Quiz me', 'quiz:Quiz me again']), 'next step follows the study routine: ' + ns.steps.join(', '));
    ok(ns.groups[0] === 'Today' && ns.groups[1] === 'Yesterday' && ns.groups[2] === 'Last 7 days' && /\d{4}$/.test(ns.groups[3]), 'date groups: ' + ns.groups.join(', ')); }
  ok((await lessons()).find(x => x.example).quizAt > 0, 'finishing a quiz round is remembered');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.evaluate(() => { const ls = JSON.parse(localStorage.getItem('scribble.v1.lessons')), now = Date.now();
    ls.push({ id: 'old1', title: 'Market research basics', course: 'Business Strategy', createdAt: now - 40 * 864e5, updatedAt: now - 40 * 864e5, notes: [{ id: 'o1', text: 'Surveys and interviews', tag: '', level: 0, t: 0 }] });
    ls.push({ id: 'old2', title: 'Pricing', course: 'Business Strategy', createdAt: now - 3 * 864e5, updatedAt: now - 3 * 864e5, notes: [] });
    localStorage.setItem('scribble.v1.lessons', JSON.stringify(ls)); localStorage.removeItem('scribble.home.view'); });
  await page.reload(); await page.waitForSelector('.home');
  ok(await page.isHidden('.hero'), 'returning users skip the big intro');
  ok(await page.isVisible('#continue'), 'continue card shows');
  { const recent = (await lessons()).sort((a, b) => b.updatedAt - a.updatedAt)[0]; ok((await page.innerText('#contTitle')) === recent.title, 'continue card shows the most recently used lesson: ' + recent.title); }
  ok(await page.locator('#continue .steps li').count() === 4 && await page.locator('#continue .next .btn.primary').count() === 1, 'continue card shows the four steps and one main button');
  { const heads = await page.locator('.grp-h').allTextContents();
    ok(heads[0].startsWith('Today') && heads.some(h => h.startsWith('Last 7 days')) && heads.some(h => /\d{4}/.test(h)), 'lessons grouped by date: ' + heads.join(' | ')); }
  ok(await page.locator('.lesson').count() === 4, 'every lesson listed once');
  ok(!(await page.locator('.lesson').allInnerTexts()).some(x => /\b0 ★/.test(x)), 'zero counts are hidden');
  ok(await page.locator('#howCard').evaluate(d => !d.open) && await page.locator('#howCard #demoVideo').count() === 1, 'video and routine tucked into How Scribble works');
  await page.screenshot({ path: OUT + '/home-returning.png', fullPage: true });
  await page.click('#howCard summary'); ok(await page.isVisible('#demoVideo'), 'How Scribble works opens');
  await page.click('[data-act=homeView][data-v=course]');
  { const h = await page.locator('.grp-h').allTextContents(); ok(h.some(x => x.startsWith('Business Strategy')) && h.some(x => x.startsWith('BIO 101')), 'grouped by course: ' + h.join(' | '));
    const bs = page.locator('.grp', { hasText: 'Business Strategy' }), titles = await bs.locator('.lesson .title').allInnerTexts();
    ok(titles[0] === 'Market research basics' && titles[1] === 'Pricing' && (await bs.locator('.lnum').first().innerText()) === 'Lesson 1', 'course lessons in the order watched, numbered: ' + titles.join(', ')); }
  await page.reload(); await page.waitForSelector('.home');
  ok(await page.getAttribute('[data-act=homeView][data-v=course]', 'aria-selected') === 'true', 'grouping choice remembered on this device');
  ok(!(await overflow()), 'home: no sideways scrolling');
  await page.screenshot({ path: OUT + '/home-course.png', fullPage: true });
  { const recent = (await lessons()).sort((a, b) => b.updatedAt - a.updatedAt)[0];
    const tab = await page.evaluate(id => window.SCRIBBLE.nextStep(window.SCRIBBLE.normalize(JSON.parse(localStorage.getItem('scribble.v1.lessons')).find(x => x.id === id))).tab, recent.id);
    await page.click('#continue .next .btn.primary');
    ok(await page.getAttribute(`[data-tab=${tab}]`, 'aria-selected') === 'true', 'next-step button opens the right tab: ' + tab); }
  await page.click('[data-act=home]');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.screenshot({ path: OUT + '/home-returning-dark.png', fullPage: true });
  ok(!(await overflow()), 'home dark: no sideways scrolling');

  // ---- Backup and restore ----
  await page.emulateMedia({ colorScheme: 'light' });
  await page.reload(); await page.waitForSelector('.home');
  ok(await page.isVisible('#backupCard') && /No backup yet/.test(await page.innerText('#bkLast')), 'home shows the backup card, with no backup yet');
  const savedBefore = await lessons();
  const [bdl] = await Promise.all([page.waitForEvent('download'), page.click('[data-act=backupSave]')]);
  const bfile = path.join(OUT, 'backup.json'); await bdl.saveAs(bfile);
  ok(/^scribble-backup-\d{4}-\d\d-\d\d\.json$/.test(bdl.suggestedFilename()), 'backup file is named with the date: ' + bdl.suggestedFilename());
  { const bk = JSON.parse(fs.readFileSync(bfile, 'utf8'));
    ok(bk.app === 'Scribble' && bk.version === 1 && bk.lessons.length === savedBefore.length, 'backup holds every lesson');
    const byId = a => JSON.stringify([...a].sort((x, y) => x.id < y.id ? -1 : 1).map(l => [l.id, l.title, l.notes]));
    ok(byId(bk.lessons) === byId(savedBefore), 'backup has every note exactly'); }
  ok(/Last backup: today/.test(await page.innerText('#bkLast')), 'card shows the backup was saved today');
  // Lose everything, as if the Home Screen icon was removed
  await page.evaluate(() => { localStorage.removeItem('scribble.v1.lessons'); localStorage.removeItem('scribble.lastBackup'); });
  await page.reload(); await page.waitForSelector('.home');
  ok(await page.locator('.lesson').count() === 0 && await page.isVisible('#backupCard >> text=Have a backup?'), 'a fresh start offers to restore');
  await page.click('[data-act=restoreOpen]');
  ok(await page.isVisible('#restorePanel'), 'restore panel opens');
  await page.setInputFiles('#restoreFile', bfile);
  await page.waitForSelector('#restorePreview .bk-preview');
  ok(new RegExp(savedBefore.length + ' lessons').test(await page.innerText('#restorePreview')) && /adds 4 lessons you don't have/.test(await page.innerText('#restoreWhat')), 'preview says what the backup holds and what it will add: ' + await page.innerText('#restoreWhat'));
  ok(!(await overflow()), 'restore panel: no sideways scrolling');
  await page.screenshot({ path: OUT + '/restore.png' });
  await page.click('[data-act=restoreGo]');
  { const now = await lessons(); const byId = a => JSON.stringify([...a].sort((x, y) => x.id < y.id ? -1 : 1));
    const pick = a => JSON.stringify([...a].sort((x, y) => x.id < y.id ? -1 : 1).map(l => [l.id, l.title, l.course, l.createdAt, l.updatedAt, l.notes, l.dump || '', l.mySummary || '']));
    ok(pick(now) === pick(savedBefore), 'restore brings back every lesson and note exactly'); }
  ok(await page.locator('.lesson').count() === savedBefore.length, 'lessons are back on the home screen');
  ok(await page.isVisible('[data-act=restoreUndo]'), 'restore can be undone');
  await page.click('[data-act=restoreUndo]');
  ok((await lessons()).length === 0, 'undo restore goes back to how it was');
  await page.click('[data-act=restoreOpen]'); await page.setInputFiles('#restoreFile', bfile); await page.waitForSelector('#restorePreview .bk-preview'); await page.click('[data-act=restoreGo]');
  // Merge: a newer copy here is kept; a lesson missing here is added; nothing is deleted
  await page.evaluate(() => { const ls = JSON.parse(localStorage.getItem('scribble.v1.lessons')); const ex = ls.find(x => x.example); ex.title = 'Edited after backup'; ex.updatedAt = Date.now() + 1000; const keep = ls.filter(x => x.id !== 'old1'); keep.push({ id: 'brandnew', title: 'Made after backup', course: '', createdAt: Date.now(), updatedAt: Date.now(), notes: [] }); localStorage.setItem('scribble.v1.lessons', JSON.stringify(keep)); });
  await page.reload(); await page.waitForSelector('.home');
  await page.click('[data-act=restoreOpen]'); await page.setInputFiles('#restoreFile', bfile); await page.waitForSelector('#restorePreview .bk-preview');
  ok(/adds 1 lesson you don't have/.test(await page.innerText('#restoreWhat')), 'merge only adds what is missing: ' + await page.innerText('#restoreWhat'));
  await page.click('[data-act=restoreGo]');
  { const now = await lessons(); ok(now.length === savedBefore.length + 1 && now.find(x => x.example).title === 'Edited after backup' && now.some(x => x.id === 'old1') && now.some(x => x.id === 'brandnew'), 'newer notes here are kept, missing lessons come back, nothing is deleted'); }
  // Bad file and pasted backup
  fs.writeFileSync(path.join(OUT, 'not-a-backup.json'), 'hello');
  await page.click('[data-act=restoreOpen]'); await page.setInputFiles('#restoreFile', path.join(OUT, 'not-a-backup.json'));
  await page.waitForSelector('#restorePreview .ai-err');
  ok(/isn't a Scribble backup/.test(await page.innerText('#restorePreview')), 'a wrong file gets a plain message');
  await page.click('#restorePanel summary'); await page.fill('#restoreCode', fs.readFileSync(bfile, 'utf8')); await page.click('[data-act=restoreCheck]');
  ok(/already here and up to date|updates/.test(await page.innerText('#restorePreview')), 'a pasted backup is read too');
  await page.keyboard.press('Escape');

  // ---- Tables typed into notes ----
  { const t = await page.evaluate(() => {
      const { tableCells, noteTable, tableRun, normalize, exportModel, toMarkdown } = window.SCRIBBLE;
      const N = (id, tag, text, t, level = 1) => ({ id, tag, text, t, level });
      const l = normalize({ id: 'tb', title: 'Tables', notes: [N('s', 'section', 'Stages', 0, 0), N('h', '', 'Stage | Where | ATP', 10), N('d', '', '---|---|---', 11), N('r1', '', 'Glycolysis | Cytoplasm | 2', 12), N('r2', 'test', '| Electron transport chain | Inner membrane | about 34 |', 13), N('p', '', 'A plain note | not a table?', 14, 2), N('m', '', 'Food | Calories\nRice | 200\nBeans | 120', 15)] });
      const em = exportModel(l).filter(b => b.k === 'grid');
      return {
        cells: [tableCells('a | b | c'), tableCells('| a | b |'), tableCells('a |'), tableCells('either || or'), tableCells('no pipes'), tableCells('--- | :---:'), tableCells('x | | z')].map(r => r && (r.sep ? 'sep' : r.cells.join('/'))),
        multi: noteTable('Food | Calories\nRice | 200')?.length, mixed: noteTable('Heading\nRice | 200'),
        run: (r => [r.head.join('/'), r.rows.map(x => x.join('/')).join(';'), r.cols, r.notes.length])(tableRun(l.notes, 1)),
        none: tableRun(l.notes, 0),
        grids: em.map(b => [b.head.length, b.rows.length, b.ts, b.level]),
        md: toMarkdown(l)
      }; });
    ok(JSON.stringify(t.cells) === JSON.stringify(['a/b/c', 'a/b', null, 'either//or', null, 'sep', 'x//z']), 'table rows are read from lines with | : ' + JSON.stringify(t.cells));
    ok(t.multi === 2 && t.mixed === null, 'a note with several | lines is a table; mixed text is not');
    ok(JSON.stringify(t.run) === JSON.stringify(['Stage/Where/ATP', 'Glycolysis/Cytoplasm/2;★ Electron transport chain/Inner membrane/about 34', 3, 4]), 'consecutive row notes join into one table (divider dropped, ★ kept): ' + JSON.stringify(t.run));
    ok(t.none === null, 'section headings never become tables');
    ok(JSON.stringify(t.grids) === JSON.stringify([[3, 2, '00:10', 0], [2, 0, '00:14', 1], [2, 2, '00:15', 0]]), 'export has a table for each run (a different indent starts a new one): ' + JSON.stringify(t.grids));
    ok(/\| Stage \| Where \| ATP \|\n\| --- \| --- \| --- \|\n\| Glycolysis \| Cytoplasm \| 2 \|/.test(t.md), 'Markdown export writes a real table'); }
  await page.evaluate(() => { const ls = JSON.parse(localStorage.getItem('scribble.v1.lessons')); ls.push({ id: 'tbl', title: 'Table lesson', course: 'BIO 101', createdAt: Date.now(), updatedAt: Date.now() + 5000, notes: [{ id: 's', tag: 'section', text: 'Stages', t: 0, level: 0 }, { id: 'h', tag: '', text: 'Stage | Where | ATP', t: 10, level: 1 }, { id: 'r1', tag: '', text: 'Glycolysis | Cytoplasm | 2', t: 12, level: 1 }, { id: 'r2', tag: 'test', text: 'Electron transport chain | Inner membrane | about 34', t: 13, level: 1 }, { id: 'm', tag: '', text: 'Food | Calories\nRice | 200', t: 15, level: 1 }] }); localStorage.setItem('scribble.v1.lessons', JSON.stringify(ls)); });
  await page.reload(); await page.waitForSelector('.home');
  await page.locator('.lesson', { hasText: 'Table lesson' }).first().click(); await page.waitForSelector('.tabs');
  await page.click('[data-tab=organize]');
  ok(await page.locator('#orgList .note.trow-note .trow .tc').count() === 9, 'Organize shows each row note as cells');
  { const pos = await page.evaluate(() => [...document.querySelectorAll('#orgList .trow-note')].map(li => [...li.querySelectorAll('.tc')].map(c => Math.round(c.getBoundingClientRect().left))));
    ok(pos.length === 3 && pos.every(p => JSON.stringify(p) === JSON.stringify(pos[0])), 'columns line up from row to row: ' + JSON.stringify(pos)); }
  ok(await page.locator('#orgList .trow-note').first().evaluate(li => +getComputedStyle(li.querySelector('.trow')).fontWeight >= 600) && await page.locator('#orgList .trow-note').nth(1).evaluate(li => +getComputedStyle(li.querySelector('.trow')).fontWeight < 600), 'the first row is the header');
  ok(await page.locator('#orgList .note .ntable th').count() === 2 && await page.locator('#orgList .note .ntable td').count() === 2, 'a note with several lines shows as a small table');
  ok(!(await overflow()), 'tables: no sideways scrolling');
  await page.screenshot({ path: OUT + '/tables.png', fullPage: true });
  await page.click('#orgList .note[data-id=r1]');
  ok(await page.isVisible('.actionbar') || await page.locator('#orgList .note.sel[data-id=r1]').count() === 1, 'a table row can still be selected and moved like any note');
  await page.click('[data-tab=capture]');
  ok(/table row/.test(await page.innerText('.comp-foot')), 'Take notes mentions table rows');
  await page.fill('#draft', 'Krebs cycle | Matrix | 2'); await page.press('#draft', 'Enter');
  ok(await page.locator('#recent .trow-note', { hasText: 'Matrix' }).count() === 1, 'a typed row shows as cells right away');
  ok(!(await overflow()), 'take notes with tables: no sideways scrolling');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.click('[data-tab=organize]');
  await page.screenshot({ path: OUT + '/tables-dark.png', fullPage: true });
  ok(!(await overflow()), 'tables dark: no sideways scrolling');
  await page.emulateMedia({ colorScheme: 'light' });
  { const bufs = await page.evaluate(() => { const l = JSON.parse(localStorage.getItem('scribble.v1.lessons')).find(x => x.id === 'tbl'); const L = window.SCRIBBLE.normalize(l); return [Array.from(window.SCRIBBLE.makePDF(L)), Array.from(window.SCRIBBLE.makeDOCX(L))]; });
    const s = Buffer.from(bufs[0]).toString('latin1');
    const xref = +s.match(/startxref\n(\d+)/)[1], rows = s.slice(xref).split('\n').slice(3).filter(r => / 00000 n $/.test(r)).map(r => +r.slice(0, 10));
    ok(rows.every((o, i) => s.startsWith(`${i + 1} 0 obj`, o)) && /\(Stage\) Tj/.test(s) && /\(Inner membrane\) Tj/.test(s) && /\(Krebs cycle\) Tj/.test(s), 'PDF draws the table cells');
    ok(!/Stage \| Where/.test(s), 'PDF shows cells, not the | text');
    fs.writeFileSync(path.join(OUT, 'tables.pdf'), Buffer.from(bufs[0]));
    const b = Buffer.from(bufs[1]), files = {};
    const eocd = b.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06])); let p = b.readUInt32LE(eocd + 16);
    for (let i = 0; i < b.readUInt16LE(eocd + 10); i++) { const size = b.readUInt32LE(p + 20), nl = b.readUInt16LE(p + 28), off = b.readUInt32LE(p + 42), name = b.toString('utf8', p + 46, p + 46 + nl); const ln = b.readUInt16LE(off + 26); files[name] = b.subarray(off + 30 + ln, off + 30 + ln + size).toString('utf8'); p += 46 + nl; }
    fs.writeFileSync(path.join(OUT, 'tables.docx'), b);
    const d = files['word/document.xml'];
    const bad = await page.evaluate(x => new DOMParser().parseFromString(x, 'application/xml').getElementsByTagName('parsererror').length, d);
    ok(bad === 0 && (d.match(/<w:tbl>/g) || []).length === 3 && /<w:gridCol w:w="\d+"\/><w:gridCol w:w="\d+"\/><w:gridCol w:w="\d+"\/><\/w:tblGrid>/.test(d) && />Inner membrane</.test(d), 'Word file has real tables with the right columns'); }

  // ---- Lesson map (Summary) ----
  { const m = await page.evaluate(() => { const S = window.SCRIBBLE, N = (id, t, tag = '', text = 'note ' + id) => ({ id, t, tag, text, level: 0 });
      const a = S.lessonMap(S.normalize({ id: 'x', elapsed: 1500, notes: [N('a', 240), N('b', 300, 'test'), N('c', 330), N('d', 700, 'rewatch'), N('e', 720), N('f', 60, 'section')] }));
      const none = S.lessonMap(S.normalize({ id: 'y', notes: [N('a', 0), N('b', 0)] }));
      const edge = S.lessonMap(S.normalize({ id: 'z', elapsed: 599, notes: [N('a', 20), N('b', 199), N('c', 379), N('d', 420)] }));
      const empty = S.lessonMap(S.normalize({ id: 'w', notes: [] }));
      return { q: a.quiet.map(q => [q.from, q.to, q.before && q.before.id, q.after && q.after.id]), order: a.notes.map(n => n.id), len: a.len, t: a.tests.length, r: a.rewatch.length, s: a.sections.length, none: none.ok, edge: edge.quiet.map(q => [q.from, q.to]), empty: empty.ok, Q: S.QUIET_SECS }; });
    ok(m.Q === 180, 'a quiet stretch is 3 minutes');
    ok(JSON.stringify(m.order) === '["f","a","b","c","d","e"]', 'map sorts notes by video time, not list order');
    ok(JSON.stringify(m.q) === '[[60,240,"f","a"],[330,700,"c","d"],[720,1500,"e",null]]', 'quiet stretches found between notes and up to the end of the clock: ' + JSON.stringify(m.q));
    ok(m.len === 1500 && m.t === 1 && m.r === 1 && m.s === 1, 'map counts test notes, rewatch marks and sections and spans the clock');
    ok(JSON.stringify(m.edge) === '[[199,379]]', 'exactly 3 minutes counts as quiet, just under does not: ' + JSON.stringify(m.edge));
    ok(m.none === false && m.empty === false, 'no map without the lesson clock or without notes'); }
  await page.evaluate(() => { const ls = JSON.parse(localStorage.getItem('scribble.v1.lessons')); const N = (id, t, tag, text) => ({ id, t, tag, text, level: tag === 'section' ? 0 : 1 });
    ls.push({ id: 'map', title: 'Map lesson', course: 'BIO 101', createdAt: Date.now(), updatedAt: Date.now() + 9000, elapsed: 2400, notes: [N('m1', 30, 'section', 'Intro'), N('m2', 60, 'key', 'Cells need energy'), N('m3', 150, 'test', 'ATP is the energy currency'), N('m4', 600, 'key', 'Glycolysis splits glucose'), N('m5', 640, 'rewatch', 'Missed something here'), N('m6', 700, 'section', 'Krebs cycle'), N('m7', 760, '', 'Runs in the matrix'), N('m8', 1500, 'test', 'Makes NADH and FADH2'), N('m9', 1560, '', 'Two turns per glucose')] });
    ls.push({ id: 'noclock', title: 'No clock lesson', course: 'BIO 101', createdAt: Date.now(), updatedAt: Date.now() + 8000, notes: [{ id: 'k1', t: 0, tag: '', text: 'typed without the clock', level: 0 }] });
    localStorage.setItem('scribble.v1.lessons', JSON.stringify(ls)); });
  await page.reload(); await page.waitForSelector('.home');
  await page.locator('.lesson', { hasText: 'Map lesson' }).first().click(); await page.waitForSelector('.tabs');
  await page.click('[data-tab=summary]');
  ok(await page.isVisible('#lessonMap'), 'Summary shows the lesson map');
  ok(/7 notes over 40:00 · 3 quiet stretches/.test(await page.innerText('#lessonMap .lm-sum')), 'map summary line: ' + await page.innerText('#lessonMap .lm-sum'));
  ok(await page.locator('#lessonMap .lm-m.lm-note').count() === 4 && await page.locator('#lessonMap .lm-m.lm-test').count() === 2 && await page.locator('#lessonMap .lm-m.lm-rw').count() === 1 && await page.locator('#lessonMap .lm-m.lm-sec').count() === 2, 'map draws notes, ★ test notes, rewatch marks and section starts');
  ok(await page.locator('#lessonMap .lm-quiet').count() === 9, 'quiet stretches shaded on all three lanes');
  { const pos = await page.evaluate(() => { const tr = document.querySelector('#lessonMap .lm-in').getBoundingClientRect(); return [...document.querySelectorAll('#lessonMap .lm-m.lm-test')].map(e => { const r = e.getBoundingClientRect(); return (r.left + r.width / 2 - tr.left) / tr.width; }); });
    ok(Math.abs(pos[0] - 150 / 2400) < 0.02 && Math.abs(pos[1] - 1500 / 2400) < 0.02, 'markers sit at their video time: ' + pos.map(x => x.toFixed(3)).join(', ')); }
  ok(/Lesson map\. 7 notes over 40:00, 3 quiet stretches\. 2 test notes, 1 marked to rewatch\./.test(await page.getAttribute('#lessonMap .lm', 'aria-label')), 'map has a spoken description');
  { const items = await page.locator('#lessonMap .lm-list li').allInnerTexts();
    ok(items.length === 3 && /02:30–10:00/.test(items[0]) && /8 min/.test(items[0]) && /between “ATP is the energy currency” and “Glycolysis splits glucose”/.test(items[0]) && /after your last note/.test(items[2]), 'quiet stretches listed with times and the notes around them: ' + JSON.stringify(items)); }
  ok(!(await overflow()), 'lesson map: no sideways scrolling');
  await page.locator('#lessonMap').scrollIntoViewIfNeeded();
  await page.locator('#lessonMap').screenshot({ path: OUT + '/lesson-map.png' });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.locator('#lessonMap').screenshot({ path: OUT + '/lesson-map-dark.png' });
  ok(!(await overflow()), 'lesson map dark: no sideways scrolling');
  { const c = await page.evaluate(() => { const e = document.querySelector('#lessonMap .lm-m.lm-note'), t = document.querySelector('#lessonMap .lm-track'); return [getComputedStyle(e).backgroundColor, getComputedStyle(t).backgroundColor]; });
    ok(c[0] !== c[1], 'map markers stand out from the track in dark mode'); }
  await page.emulateMedia({ colorScheme: 'light' });
  await page.locator('#lessonMap .lm-list .hit').nth(1).click();
  await page.waitForSelector('#orgList');
  ok(await page.isVisible('#orgList .note[data-id=m4]'), 'tapping a quiet stretch jumps to the note after it in Organize');
  await page.click('[data-tab=summary]');
  { const ex = await page.evaluate(() => { const S = window.SCRIBBLE; return S.lessonMap(S.normalize({ id: 'e', elapsed: 742, notes: [40, 65, 110, 190, 270, 285, 340, 435, 482, 570, 605, 680, 705].map((t, i) => ({ id: 'n' + i, t, text: 'x' })) })).quiet.length; });
    ok(ex === 0, 'the example lesson has no quiet stretches'); }
    await page.reload(); await page.waitForSelector('.home');
  await page.locator('.lesson', { hasText: 'No clock lesson' }).first().click(); await page.waitForSelector('.tabs');
  await page.click('[data-tab=summary]');
  ok(await page.locator('#lessonMap').count() === 0, 'without the clock there is no lesson map card');
  ok(await page.locator('#makeCard').count() === 0, 'no Claude table or chart card where Claude is not available');

  // ---- Make a table / Make a chart (claude.ai version, with a stand-in for Claude) ----
  { const u = await page.evaluate(() => { const S = window.SCRIBBLE, N = (t, tag = '') => ({ id: Math.random() + '', t: 0, tag, text: t, level: 0 });
      const L = x => S.normalize({ id: 'u', notes: x.map(t => N(t)) });
      const t = S.cleanTable({ title: 'T', columns: ['Stage', 'Where | how', ''], rows: [['Glycolysis', 'Cytoplasm'], ['', ''], 'bad'] });
      const c = S.cleanChart({ title: 'ATP', unit: 'ATP', points: [{ label: 'Glycolysis', value: 2 }, { label: 'Krebs', value: '2' }, { label: 'ETC', value: 34 }, { label: 'Made up', value: 99 }] }, L(['Glycolysis makes 2 ATP', 'Krebs makes 2', 'ETC makes about 34 ATP']));
      const c2 = S.cleanChart({ points: [{ label: 'a', value: 5 }, { label: 'b', value: 6 }] }, L(['no numbers here 1']));
      return { a: S.hasNumbers(L(['1. First point', '2. Second point'])), b: S.hasNumbers(L(['Glycolysis makes 2 ATP', 'ETC makes 34'])), d: S.hasNumbers(L(['Only 1 number'])),
        nums: [...S.notesNumbers(L(['Population 1,200 and 3.5%', '1. Listed']))].sort((x, y) => x - y), t, c, c2, def: [S.normalize({ id: 'q' }).aiTable, S.normalize({ id: 'q' }).aiChart] }; });
    ok(u.a === false && u.b === true && u.d === false, 'chart offered only when two or more notes have numbers (list numbers ignored): ' + [u.a, u.b, u.d]);
    ok(JSON.stringify(u.nums) === '[3.5,1200]', 'numbers read from notes (commas, decimals, list numbers skipped): ' + JSON.stringify(u.nums));
    ok(u.t && JSON.stringify(u.t.cols) === '["Stage","Where / how"]' && JSON.stringify(u.t.rows) === '[["Glycolysis","Cytoplasm"]]', 'table from Claude is cleaned (| removed, empty rows dropped): ' + JSON.stringify(u.t));
    ok(u.c.points.length === 3 && u.c.dropped === 1 && u.c.points[1].value === 2, 'chart keeps only numbers that are in the notes');
    ok(/aren't in your notes/.test(u.c2.error), 'a chart made of outside numbers is refused');
    ok(u.def[0] === null && u.def[1] === null, 'old lessons get empty table and chart fields'); }
  { const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    await ctx2.addInitScript(() => {
      window.__prompts = [];
      const sample = { json: async (prompt) => { window.__prompts.push(prompt); await new Promise(r => setTimeout(r, 150));
        if (/comparison table/.test(prompt)) return { title: 'Stages of respiration', columns: ['Stage', 'Where', 'ATP made'], rows: [['Glycolysis', 'Cytoplasm', '2'], ['Krebs cycle', 'Mitochondrial matrix', '2'], ['Electron transport chain', 'Inner membrane', 'about 34']], missing: '' };
        return { title: 'ATP made at each stage', unit: 'ATP', points: [{ label: 'Glycolysis', value: 2 }, { label: 'Krebs cycle', value: 2 }, { label: 'Electron transport chain', value: 34 }, { label: 'Invented', value: 120 }], note: 'Most ATP comes from the electron transport chain.' }; } };
      window.claude = { use: async n => { if (n === 'sample') return sample; throw { code: 'not_declared' }; } };
    });
    const p2 = await ctx2.newPage();
    await p2.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
    p2.on('pageerror', e => errors.push('claude page: ' + e.message));
    const of2 = () => p2.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    await p2.goto(URL_); await p2.waitForSelector('.home');
    await p2.click('text=Open an example lesson'); await p2.waitForSelector('.tabs');
    await p2.click('[data-tab=summary]');
    ok(await p2.isVisible('#makeCard') && await p2.isVisible('[data-act=make][data-kind=table]') && await p2.isVisible('[data-act=make][data-kind=chart]'), 'claude.ai version offers Make a table and Make a chart');
    ok(/Only your notes are used/.test(await p2.innerText('#makeCard')), 'card says only the notes are used');
    await p2.click('[data-act=make][data-kind=table]');
    ok(await p2.isVisible('#makeCard .thinking'), 'shows that Claude is working');
    await p2.waitForSelector('#mkTable');
    ok(await p2.locator('#mkTable th').count() === 3 && await p2.locator('#mkTable tbody tr').count() === 3, 'the table shows with its columns and rows');
    ok(/use only facts in the notes/.test(await p2.evaluate(() => window.__prompts[0])) && /Glycolysis happens in the cytoplasm/.test(await p2.evaluate(() => window.__prompts[0])), 'the request sends the notes and asks for notes-only facts');
    await p2.click('[data-act=make][data-kind=chart]');
    await p2.waitForSelector('#mkChart');
    ok(await p2.locator('#mkChart .bars li').count() === 3 && /1 number wasn't in your notes/.test(await p2.innerText('#mkChart')), 'the chart shows only numbers from the notes and says one was left out');
    { const w = await p2.evaluate(() => [...document.querySelectorAll('#mkChart .bb')].map(b => b.getBoundingClientRect().width)); ok(w[2] > w[0] * 5 && Math.abs(w[0] - w[1]) < 1, 'bar lengths match the values: ' + w.map(Math.round)); }
    ok(/Electron transport chain: 34 ATP/.test(await p2.getAttribute('#mkChart .bars', 'aria-label')), 'chart has a spoken description with the values');
    ok(!(await of2()), 'tables and charts: no sideways scrolling');
    await p2.locator('#makeCard').screenshot({ path: OUT + '/make-table-chart.png' });
    await p2.emulateMedia({ colorScheme: 'dark' });
    await p2.locator('#makeCard').screenshot({ path: OUT + '/make-table-chart-dark.png' });
    ok(!(await of2()), 'tables and charts dark: no sideways scrolling');
    await p2.emulateMedia({ colorScheme: 'light' });
    await p2.click('[data-act=mkAdd][data-kind=table]');
    ok(/Added to your notes/.test(await p2.innerText('#mkTable')), 'Add to my notes confirms');
    const saved = await p2.evaluate(() => JSON.parse(localStorage.getItem('scribble.v1.lessons'))[0]);
    ok(saved.aiTable && saved.aiTable.rows.length === 3 && saved.aiChart && saved.aiChart.points.length === 3, 'table and chart are saved with the lesson');
    ok(saved.notes.some(n => n.tag === 'section' && n.text === 'Table: Stages of respiration') && saved.notes.some(n => n.text === 'Stage | Where | ATP made'), 'the table is added to the notes as table rows');
    await p2.click('[data-act=mkAdd][data-kind=chart]');
    await p2.click('[data-tab=organize]');
    ok(await p2.locator('#orgList .trow-note', { hasText: 'Electron transport chain' }).count() >= 2, 'added rows show as tables in Organize');
    await p2.reload(); await p2.waitForSelector('.home');
    await p2.locator('.lesson').first().click(); await p2.waitForSelector('.tabs'); await p2.click('[data-tab=summary]');
    ok(await p2.isVisible('#mkTable') && await p2.isVisible('#mkChart'), 'table and chart are still there after reopening');
    await p2.evaluate(() => { window.__prompts = []; });
    await ctx2.close(); }

  // ---- Course export: every lesson of a course in one PDF or Word file ----
  { const ctx3 = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, acceptDownloads: true });
    const day = 864e5, now = Date.now();
    const seed = [
      { id: 'c2', title: 'Krebs cycle', course: 'BIO 101', createdAt: now - 2 * day, updatedAt: now - 2 * day, elapsed: 900, mySummary: 'The Krebs cycle makes NADH.', notes: [{ id: 'a1', tag: 'section', text: 'Steps', t: 10, level: 0 }, { id: 'a2', tag: 'def', text: 'NADH: an electron carrier', t: 20, level: 1 }, { id: 'a3', tag: 'test', text: 'Two turns per glucose', t: 30, level: 1 }, { id: 'a4', tag: 'rewatch', text: 'Missed something here', t: 40, level: 1 }] },
      { id: 'c1', title: 'Glycolysis', course: 'Bio 101', createdAt: now - 5 * day, updatedAt: now - 5 * day, notes: [{ id: 'b1', tag: 'def', text: 'ATP: energy currency of the cell', t: 0, level: 0 }, { id: 'b2', tag: '', text: 'Stage | Where | ATP', t: 0, level: 0 }, { id: 'b3', tag: '', text: 'Glycolysis | Cytoplasm | 2', t: 0, level: 0 }, { id: 'b4', tag: 'def', text: 'nadh: repeated term', t: 0, level: 0 }] },
      { id: 'c3', title: 'Electron transport', course: 'BIO  101 ', createdAt: now - 1 * day, updatedAt: now - 1 * day, notes: [] },
      { id: 'solo', title: 'Pricing', course: 'Business', createdAt: now, updatedAt: now, notes: [{ id: 's1', tag: '', text: 'Price on value', t: 0, level: 0 }] },
      { id: 'none', title: 'Loose lesson', course: '', createdAt: now, updatedAt: now, notes: [{ id: 'n1', tag: '', text: 'No course here', t: 0, level: 0 }] }
    ];
    await ctx3.addInitScript(s => { if (!localStorage.getItem('scribble.v1.lessons')) { localStorage.setItem('scribble.v1.lessons', JSON.stringify(s)); localStorage.setItem('scribble.home.view', 'course'); } }, seed);
    const p3 = await ctx3.newPage();
    await p3.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
    p3.on('pageerror', e => errors.push('course page: ' + e.message));
    const of3 = () => p3.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    await p3.goto(URL_); await p3.waitForSelector('.home');
    const before = await p3.evaluate(() => localStorage.getItem('scribble.v1.lessons'));
    const cm = await p3.evaluate(() => { const { courseLessons, courseDoc, courseModel, toMarkdown } = window.SCRIBBLE; const ls = courseLessons('BIO 101'); const c = courseDoc('BIO 101');
      const B = courseModel(c), B2 = courseModel(c, false);
      return { order: ls.map(l => l.id), lessonsB: B.filter(b => b.k === 'lesson').map(b => b.t), title: B[0].t, meta: B[1].t, toc: B.find(b => b.k === 'bullets').items.length,
        kinds: [...new Set(B.map(b => b.k))], terms: B.filter(b => b.k === 'table').map(b => b.rows), titles: B.filter(b => b.k === 'title').length,
        h3: B.filter(b => b.k === 'h3').map(b => b.t), h3off: B2.filter(b => b.k === 'h3').map(b => b.t), md: toMarkdown(c), none: courseLessons('').length }; });
    ok(cm.order.join() === 'c1,c2,c3', 'course export takes the course lessons oldest first (capitals and extra spaces in the course name still match): ' + cm.order);
    ok(cm.title === 'BIO 101' && /^3 lessons  ·  7 notes  ·  /.test(cm.meta) && cm.titles === 1 && cm.toc === 3, 'course export has one title, a summary line and a list of lessons: ' + cm.meta);
    ok(JSON.stringify(cm.lessonsB) === JSON.stringify(['Lesson 1: Glycolysis', 'Lesson 2: Krebs cycle', 'Lesson 3: Electron transport', 'Key terms for the whole course']), 'each lesson gets its own numbered heading: ' + cm.lessonsB.join(' | '));
    ok(cm.kinds.includes('grid') && cm.kinds.includes('h2') && cm.kinds.includes('note'), 'lesson notes keep their sections and tables in a course export');
    ok(cm.terms.length === 1 && cm.terms[0].length === 2 && cm.terms[0][0][0] === 'ATP' && /\(Lesson 1\)$/.test(cm.terms[0][0][1]) && /\(Lesson 1\)$/.test(cm.terms[0][1][1]), 'one Key terms table for the whole course, repeated terms once, with the lesson: ' + JSON.stringify(cm.terms));
    ok(cm.h3.includes('My summary') && cm.h3.includes('Rewatch before the test') && cm.h3off.length === 0, 'each lesson keeps its summary and rewatch list (and they can be left out)');
    ok(/^# BIO 101\n/.test(cm.md) && /\n## Lesson 2: Krebs cycle\n/.test(cm.md) && /\n### Steps\n/.test(cm.md) && /\n### My summary\n/.test(cm.md) && cm.none === 0, 'plain text course export nests lessons under the course');
    { const g = await p3.evaluate(() => [...document.querySelectorAll('.grp-h')].map(h => h.textContent)); const fold = await p3.evaluate(() => window.SCRIBBLE.courseFold('  Bio   101 '));
      ok(g.filter(x => /^bio 101/i.test(x)).length === 1 && g.some(x => x.startsWith('BIO 101 3 lessons')) && fold === 'bio 101', 'By course puts "Bio 101" and "BIO  101" under one heading, spelled as in the newest lesson: ' + g.join(' | ')); }
    // Home screen: Export on each course heading (not on "No course").
    ok(await p3.locator('[data-act=exportCourse][data-course="BIO 101"]').isVisible() && await p3.locator('[data-act=exportCourse][data-course="Business"]').count() === 1 && await p3.locator('[data-act=exportCourse]').count() === 2, 'By course: each course heading has an Export button, No course has none');
    ok(!(await of3()), 'home by course with Export buttons: no sideways scrolling');
    await p3.screenshot({ path: OUT + '/course-export-home.png' });
    await p3.click('[data-act=exportCourse][data-course="BIO 101"]');
    ok(await p3.isVisible('#exportPanel') && (await p3.innerText('#exportTitle')) === 'Export course' && /BIO 101 · 3 lessons, oldest first/.test(await p3.innerText('#expCourse')), 'Export on a course opens the course export');
    ok(await p3.locator('#exportPanel .exp-scope').count() === 0, 'from home there is no lesson/course choice');
    ok(!(await of3()), 'course export panel: no sideways scrolling');
    await p3.screenshot({ path: OUT + '/course-export.png' });
    const grab3 = async fmtx => { const [dl] = await Promise.all([p3.waitForEvent('download'), p3.click(`#exportPanel [data-fmt=${fmtx}]`)]); const f = path.join(OUT, 'course-export-' + fmtx + path.extname(dl.suggestedFilename())); await dl.saveAs(f); return { name: dl.suggestedFilename(), buf: fs.readFileSync(f) }; };
    const cp = await grab3('pdf');
    { const s = cp.buf.toString('latin1');
      ok(cp.name === 'BIO 101 - all lessons.pdf', 'course PDF file name: ' + cp.name);
      const xref = +s.match(/startxref\n(\d+)/)[1], rows = s.slice(xref).split('\n').slice(3).filter(r => / 00000 n $/.test(r)).map(r => +r.slice(0, 10));
      ok(rows.length > 6 && rows.every((o, i) => s.startsWith(`${i + 1} 0 obj`, o)) && s.trimEnd().endsWith('%%EOF'), 'course PDF objects are where the index says');
      const pages = +s.match(/\/Count (\d+)/)[1];
      ok(pages >= 5, 'each lesson (and the key terms) starts on a new page: ' + pages + ' pages');
      ok(/\(Lesson 1: Glycolysis\)/.test(s) && /\(Lesson 3: Electron transport\)/.test(s) && /Two turns per glucose/.test(s) && /\(Cytoplasm\)/.test(s) && /Key terms for the whole course/.test(s), 'course PDF has every lesson, its notes, tables and the key terms'); }
    const cd = await grab3('docx');
    { const b = cd.buf, files = {};
      const eocd = b.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06])); let q = b.readUInt32LE(eocd + 16);
      for (let i = 0; i < b.readUInt16LE(eocd + 10); i++) { const size = b.readUInt32LE(q + 20), nl = b.readUInt16LE(q + 28), off = b.readUInt32LE(q + 42), name = b.toString('utf8', q + 46, q + 46 + nl); const ln = b.readUInt16LE(off + 26); files[name] = b.subarray(off + 30 + ln, off + 30 + ln + size).toString('utf8'); q += 46 + nl; }
      ok(cd.name === 'BIO 101 - all lessons.docx', 'course Word file name: ' + cd.name);
      const bad = await p3.evaluate(parts => parts.filter(x => new DOMParser().parseFromString(x, 'application/xml').getElementsByTagName('parsererror').length).length, Object.values(files));
      ok(bad === 0 && files['word/document.xml'], 'every part of the course Word file is well-formed XML');
      const d = files['word/document.xml'];
      ok((d.match(/<w:pageBreakBefore\/>/g) || []).length === 4 && /Heading3/.test(d) && /Heading3/.test(files['word/styles.xml']) && /Lesson 2: Krebs cycle/.test(d) && (d.match(/<w:tbl>/g) || []).length >= 2, 'course Word file: each lesson on a new page, lesson extras as small headings, tables kept'); }
    await p3.emulateMedia({ colorScheme: 'dark' });
    await p3.screenshot({ path: OUT + '/course-export-dark.png' });
    ok(!(await of3()), 'course export dark: no sideways scrolling');
    await p3.emulateMedia({ colorScheme: 'light' });
    await p3.keyboard.press('Escape');
    // From a lesson: choose This lesson or Whole course.
    await p3.locator('.lesson', { hasText: 'Krebs cycle' }).click(); await p3.waitForSelector('.tabs');
    await p3.click('[data-tab=summary]'); await p3.click('[data-act=export]');
    ok(await p3.isVisible('#exportPanel .exp-scope') && await p3.getAttribute('[data-act=expScope][data-v=lesson]', 'aria-selected') === 'true' && /Whole course · 3 lessons/.test(await p3.innerText('[data-act=expScope][data-v=course]')), 'a lesson in a course offers This lesson or Whole course, This lesson first');
    await p3.click('#exportPanel summary');
    ok((await p3.inputValue('#exportText')).startsWith('# Krebs cycle'), 'This lesson exports just the lesson');
    await p3.uncheck('#exportExtras');
    await p3.click('[data-act=expScope][data-v=course]');
    ok((await p3.innerText('#exportTitle')) === 'Export course' && await p3.getAttribute('[data-act=expScope][data-v=course]', 'aria-selected') === 'true', 'switching to Whole course updates the panel');
    ok(!(await p3.isChecked('#exportExtras')), 'the extras choice is kept when switching');
    await p3.click('#exportPanel summary');
    ok((await p3.inputValue('#exportText')).startsWith('# BIO 101'), 'plain text switches to the whole course');
    ok(!(await of3()), 'lesson export with the course choice: no sideways scrolling');
    await p3.screenshot({ path: OUT + '/course-export-from-lesson.png' });
    const cp2 = await grab3('pdf');
    ok(cp2.name === 'BIO 101 - all lessons.pdf' && !/My summary/.test(cp2.buf.toString('latin1')) && /Lesson 1: Glycolysis/.test(cp2.buf.toString('latin1')), 'whole course from a lesson, without extras');
    await p3.click('[data-act=expScope][data-v=lesson]');
    ok((await p3.innerText('#exportTitle')) === 'Export notes', 'and back to This lesson');
    await p3.keyboard.press('Escape');
    await p3.click('[data-act=export]');
    ok(await p3.getAttribute('[data-act=expScope][data-v=lesson]', 'aria-selected') === 'true', 'opening Export again starts on This lesson');
    await p3.keyboard.press('Escape');
    for (const t of ['Pricing', 'Loose lesson']) {
      await p3.click('[data-act=home]'); await p3.locator('.lesson', { hasText: t }).click(); await p3.waitForSelector('.tabs');
      await p3.click('[data-tab=summary]'); await p3.click('[data-act=export]');
      ok(await p3.locator('#exportPanel .exp-scope').count() === 0, 'no course choice for a lesson that is alone or has no course: ' + t);
      await p3.keyboard.press('Escape');
    }
    ok(await p3.evaluate(() => localStorage.getItem('scribble.v1.lessons')) === before, 'exporting a course changes no saved lesson');
    await ctx3.close(); }

  // ---- Typing habits: "- " lines become sub-points; no 00:00 times when the clock was never used ----
  { const ctx4 = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, acceptDownloads: true });
    const now = Date.now();
    const seed = [
      { id: 'nc', title: 'No clock lesson', course: 'HIST 1', createdAt: now, updatedAt: now, notes: [{ id: 'k1', tag: 'q', text: 'Why did the war start?', t: 0, level: 0 }, { id: 'k2', tag: 'rewatch', text: 'Missed something here', t: 0, level: 0 }, { id: 'k3', tag: 'key', text: 'Trade routes mattered', t: 0, level: 0 }] },
      { id: 'wc', title: 'Timed lesson', course: 'HIST 1', createdAt: now - 1000, updatedAt: now - 1000, elapsed: 600, notes: [{ id: 'w1', tag: 'q', text: 'Who won?', t: 75, level: 0 }, { id: 'w2', tag: 'key', text: 'Treaty signed', t: 90, level: 0 }] }
    ];
    await ctx4.addInitScript(s => { if (!localStorage.getItem('scribble.v1.lessons')) localStorage.setItem('scribble.v1.lessons', JSON.stringify(s)); }, seed);
    const p4 = await ctx4.newPage(); const e4 = []; p4.on('pageerror', e => e4.push(e.message));
    await p4.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
    await p4.goto(URL_); await p4.waitForSelector('.home');
    const of4 = () => p4.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    const saved4 = id => p4.evaluate(id => JSON.parse(localStorage.getItem('scribble.v1.lessons')).find(l => l.id === id), id);
    // Logic: exports and cards leave out 00:00 only for lessons without the clock.
    const L = await p4.evaluate(() => { const S = window.SCRIBBLE, ls = JSON.parse(localStorage.getItem('scribble.v1.lessons')).map(S.normalize), a = ls.find(l => l.id === 'nc'), b = ls.find(l => l.id === 'wc');
      return { mdA: S.toMarkdown(a), mdB: S.toMarkdown(b), tsA: S.exportModel(a).filter(x => 'ts' in x).map(x => x.ts), tsB: S.exportModel(b).filter(x => 'ts' in x).map(x => x.ts), rwA: S.exportModel(a).find(x => x.k === 'bullets')?.items, deckA: S.buildDeck(a).find(c => c.src === 'Your question')?.back, deckB: S.buildDeck(b).find(c => c.src === 'Your question')?.back }; });
    ok(!/00:00/.test(L.mdA) && /^- Trade routes mattered/m.test(L.mdA), 'plain text export of a clockless lesson has no 00:00 times');
    ok(/- \[01:15\] Who won\?/.test(L.mdB), 'plain text export keeps real times');
    ok(L.tsA.length && L.tsA.every(t => t === '') && L.tsB.every(t => /^\d\d:\d\d$/.test(t)), 'PDF/Word blocks: no times without the clock, real times with it');
    ok(Array.isArray(L.rwA) && L.rwA[0] === 'Missed something here', 'rewatch list in the export has no 00:00');
    ok(L.deckA === 'Answer from memory, then check your notes.' && /check the video at 01:15/.test(L.deckB), 'Quiz me card says "check your notes" without the clock');
    const files = await p4.evaluate(() => { const S = window.SCRIBBLE, a = S.normalize(JSON.parse(localStorage.getItem('scribble.v1.lessons')).find(l => l.id === 'nc')); const d = Array.from(S.makeDOCX(a)), p = Array.from(S.makePDF(a)); return { pdf: String.fromCharCode(...p.slice(0, 5)), pdfText: String.fromCharCode(...p), docLen: d.length }; });
    ok(files.pdf === '%PDF-' && !/00:00/.test(files.pdfText) && files.docLen > 1000, 'PDF and Word export build without 00:00 times');
    // Screen: no 00:00 in the note lists of a clockless lesson.
    await p4.locator('.lesson', { hasText: 'No clock lesson' }).click(); await p4.waitForSelector('.tabs');
    await p4.click('[data-tab=capture]');
    ok(await p4.evaluate(() => [...document.querySelectorAll('#recent .note .ts')].every(s => s.textContent === '')), 'Take notes: no 00:00 beside notes without the clock');
    ok(/sub-point/.test(await p4.innerText('.comp-foot')), 'shortcut hint mentions sub-points');
    for (const x of ['- first sub-point', '• bullet sub-point', '-5 degrees is cold', '- ? why trade', '– en dash point']) { await p4.fill('#draft', x); await p4.press('#draft', 'Enter'); }
    let s4 = await saved4('nc'); const byText = t => s4.notes.find(n => n.text === t);
    ok(byText('first sub-point')?.level === 1 && byText('bullet sub-point')?.level === 1 && byText('en dash point')?.level === 1, '"- ", "• " and "– " lines become sub-points with the mark removed');
    ok(byText('-5 degrees is cold')?.level === 0, 'a minus sign with no space after it stays a normal note');
    ok(byText('why trade')?.tag === 'q' && byText('why trade')?.level === 1, '"- ? text" is a sub-point question');
    ok(s4.notes.every(n => n.t === 0), 'clockless lesson still has no times');
    await p4.fill('#draft', '? What caused it'); await p4.press('#draft', 'Enter');
    await p4.fill('#draft', '- high taxes'); await p4.press('#draft', 'Enter');
    ok(await p4.evaluate(() => { const S = window.SCRIBBLE, a = S.normalize(JSON.parse(localStorage.getItem('scribble.v1.lessons')).find(l => l.id === 'nc')); return S.buildDeck(a).find(c => c.front === 'What caused it')?.back; }) === 'high taxes', 'a question followed by a "- " line gives a Quiz me card with that answer');
    await p4.fill('#draft', '# Causes'); await p4.press('#draft', 'Enter');
    await p4.fill('#draft', 'Main point'); await p4.press('#draft', 'Enter');
    await p4.fill('#draft', '- detail under it'); await p4.press('#draft', 'Enter');
    await p4.fill('#draft', '# - Not a sub-point'); await p4.press('#draft', 'Enter');
    s4 = await saved4('nc');
    ok(byText('Main point')?.level === 1 && byText('detail under it')?.level === 2, 'under a section, a dash line goes one step in from normal notes');
    ok(s4.notes.find(n => n.tag === 'section' && n.text === 'Not a sub-point')?.level === 0, 'a section is never indented');
    ok(await p4.locator('#recent .note[data-level="2"]', { hasText: 'detail under it' }).count() === 1, 'the sub-point shows indented');
    ok(!(await of4()), 'Take notes with sub-points: no sideways scrolling');
    await p4.screenshot({ path: OUT + '/subpoints-capture.png' });
    // Organize: no times; editing a note to start with "- " indents it.
    await p4.click('[data-tab=organize]');
    ok(await p4.evaluate(() => [...document.querySelectorAll('#orgList .note .ts')].every(s => s.textContent === '')), 'Organize: no 00:00 beside notes without the clock');
    await p4.locator('#orgList .note', { hasText: 'Trade routes mattered' }).click();
    await p4.click('[data-act=edit]'); await p4.fill('#editText', '- Trade routes mattered'); await p4.click('[data-act=editSave]');
    s4 = await saved4('nc');
    ok(byText('Trade routes mattered')?.level === 1 && byText('Trade routes mattered')?.tag === 'key', 'editing a note to start with "- " makes it a sub-point (one step in, above the first section)');
    await p4.screenshot({ path: OUT + '/subpoints-organize.png' });
    await p4.emulateMedia({ colorScheme: 'dark' });
    await p4.screenshot({ path: OUT + '/subpoints-organize-dark.png' });
    ok(!(await of4()), 'Organize with sub-points in dark mode: no sideways scrolling');
    await p4.emulateMedia({ colorScheme: 'light' });
    // Summary: key points and rewatch list without times.
    await p4.click('[data-tab=summary]');
    ok(!/00:00/.test(await p4.innerText('main')), 'Summary shows no 00:00 times without the clock');
    // Missed that: toast without a time.
    await p4.click('[data-tab=capture]'); await p4.click('[data-act=missed]');
    ok(/^Marked to rewatch/.test(await p4.innerText('.toast')), '"Missed that" toast has no 00:00 without the clock');
    // A lesson with the clock still shows its times.
    await p4.click('[data-act=home]'); await p4.locator('.lesson', { hasText: 'Timed lesson' }).click(); await p4.waitForSelector('.tabs');
    await p4.click('[data-tab=organize]');
    ok(await p4.locator('#orgList .note .ts', { hasText: '01:15' }).count() === 1, 'a lesson with the clock keeps its times');
    const other = await saved4('wc');
    ok(other.notes.length === 2 && other.notes.every(n => n.level === 0), 'the other lesson is unchanged');
    ok(e4.length === 0, 'typing habits: no page errors: ' + e4.join(' | '));
    await ctx4.close(); }

  // ---- Offline use (website version): sw.js keeps a copy of the app; the claude.ai build never registers it ----
  if (process.env.SITE) {
    const r = await page.request.get(new URL('sw.js', URL_).href); ok(r.ok() && /scribble-v\d/.test(await r.text()), 'live sw.js reachable');
  } else {
    const http = require('http'), ROOT = path.resolve(__dirname, '..');
    const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.mp4': 'video/mp4' };
    let hits = 0;
    const server = http.createServer((req, res) => {
      hits++;
      let f = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (f.endsWith('/')) f += 'index.html';
      const file = path.join(ROOT, f);
      if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('not found'); }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' }); fs.createReadStream(file).pipe(res);
    });
    const sockets = new Set(); server.on('connection', s => { sockets.add(s); s.on('close', () => sockets.delete(s)); });
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${server.address().port}/`;
    const ctx5 = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    const p5 = await ctx5.newPage(); const e5 = [];
    await p5.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
    p5.on('pageerror', e => e5.push(e.message));
    await p5.goto(base); await p5.waitForSelector('.home');
    const ready = await p5.evaluate(async () => { const reg = await Promise.race([navigator.serviceWorker.ready, new Promise(r => setTimeout(() => r(null), 10000))]); return !!reg && /sw\.js$/.test(reg.active?.scriptURL || ''); });
    ok(ready, 'website version registers sw.js');
    const cached = await p5.evaluate(async () => { const c = await caches.open('scribble-v1'); return (await c.keys()).map(r => new URL(r.url).pathname); });
    ok(['/', '/manifest.webmanifest', '/icons/apple-touch-icon.png', '/icons/icon-192.png', '/media/walkthrough-poster.jpg'].every(p => cached.includes(p)), 'the app, manifest, icons and poster are kept for offline: ' + cached.join(' '));
    ok(!cached.some(p => /\.mp4$/.test(p)), 'the walkthrough video is not kept (too big)');
    await p5.reload(); await p5.waitForSelector('.home');
    ok(await p5.evaluate(() => !!navigator.serviceWorker.controller), 'sw.js controls the page after a reload');
    await p5.click('text=Open an example lesson'); await p5.waitForSelector('.tabs'); await p5.click('[data-act=home]'); await p5.waitForSelector('.home');
    const before = await p5.evaluate(() => localStorage.getItem('scribble.v1.lessons'));
    // Go offline: stop the server and also tell the browser it's offline.
    server.close(); for (const s of sockets) s.destroy(); await ctx5.setOffline(true);
    const hitsOffline = hits;
    await p5.reload(); await p5.waitForSelector('.home', { timeout: 15000 }).catch(() => {});
    ok(await p5.isVisible('.home'), 'opens offline after one visit');
    ok(await p5.locator('.lesson').count() >= 1, 'saved lessons show offline');
    ok(hits === hitsOffline, 'nothing reached the server while offline');
    ok((await p5.evaluate(() => localStorage.getItem('scribble.v1.lessons'))) === before, 'going offline changes no saved lesson');
    await p5.locator('.lesson').first().click(); await p5.waitForSelector('.tabs');
    await p5.click('[data-tab=capture]'); await p5.fill('#draft', 'Written with no internet'); await p5.press('#draft', 'Enter');
    ok(/Written with no internet/.test(await p5.evaluate(() => localStorage.getItem('scribble.v1.lessons'))), 'a note typed offline is saved on the device');
    await p5.click('[data-act=home]'); await p5.waitForSelector('.home');
    await p5.evaluate(() => { const d = document.getElementById('howCard'); if (d) d.open = true; });
    ok(await p5.isVisible('#offlineNote'), 'How Scribble works says it opens without internet');
    for (const scheme of ['light', 'dark']) { await p5.emulateMedia({ colorScheme: scheme }); ok(!(await p5.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), 'offline home: no sideways scrolling (' + scheme + ')'); }
    await p5.locator('#offlineNote').scrollIntoViewIfNeeded(); await p5.screenshot({ path: OUT + '/offline-home.png' });
    ok(e5.length === 0, 'offline: no page errors: ' + e5.join(' | '));
    await ctx5.close();
    // The claude.ai build (no manifest link) never registers a service worker and shows no offline line.
    const server2 = http.createServer((req, res) => { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<!doctype html><meta charset="utf-8"><body>' + fs.readFileSync(path.join(ROOT, 'dist', 'artifact.html'), 'utf8') + '</body>'); });
    await new Promise(r => server2.listen(0, '127.0.0.1', r));
    const ctx6 = await browser.newContext({ viewport: { width: 390, height: 844 } }); const p6 = await ctx6.newPage();
    await p6.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
    await p6.goto(`http://127.0.0.1:${server2.address().port}/`); await p6.waitForSelector('.home'); await p6.waitForTimeout(500);
    ok((await p6.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)) === 0, 'claude.ai build registers no service worker');
    await p6.click('text=Open an example lesson').catch(() => {}); await p6.click('[data-act=home]').catch(() => {});
    ok((await p6.locator('#offlineNote').count()) === 0, 'claude.ai build shows no offline line');
    await ctx6.close(); server2.close();
  }

  ok(errors.length === 0, 'no page errors: ' + errors.join(' | '));
  await browser.close();
  console.log(`browser: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('FAIL', e.message); process.exit(1); });
