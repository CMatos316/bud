# The island page during a run of the terrarium, against views made by the real engine (mkview.mjs).
import sys, json, re, math, time, copy
sys.path.insert(0, '../royal')
from rlib import paint, shape, EYES, COLS, NAMES, B
from playwright.sync_api import sync_playwright
ok = lambda c, m: print(('ok   ' if c else 'FAIL ') + m)
def wait_T(pg, secs):
    t0 = pg.evaluate('window.__w.T'); pg.wait_for_function('(t) => window.__w.T >= t', arg=t0 + secs, timeout=400000)
D = json.load(open('views.json')); v1, v2, town = D['view1'], D['view2'], D['town']
nowms = time.time() * 1000
for v in (v1, v2): v['run']['waiting'] = False; v['at'] = nowms - 20e3; v['asleep'] = False
buds = [dict(shape(i * 7 + 3, EYES[i]), id=str(100000 + i), trueName=NAMES[i], nickname=None, ownerName=NAMES[i], paint=paint(COLS[i], i), isMe=(i == 0), friend=(i == 1), porch=[], stickies=[], sheet={'mode': 'both', 'identity': '%s is a small steady bud.' % NAMES[i], 'values': ['mornings'], 'wants': '', 'avoids': '', 'role': 'fisher', 'ties': [], 'provisional': i > 2}) for i in range(6)]
rnd = [[round(math.cos(i / 64 * math.tau) * 58, 1), round(math.sin(i / 64 * math.tau) * 56, 1)] for i in range(64)]
buds += [dict(id=b['id'], isMe=False, ownerName=None, r=rnd, eyeRel={'x': 0, 'y': -8}, eyeR=16, eyes='classic', trueName=b['name'], nickname='', voice=0, paint=None, stickies=[], myNote=None, friend=False, wear=None, common=None, sheet=None, porch=[], blank=True) for b in D['blanks']]
world = {'me': {'id': '100000', 'name': 'Cesar', 'avatarUrl': '', 'hasProfile': True}, 'buds': buds, 'town': town, 'inbox': [], 'diary': [], 'games': [], 'friendships': [], 'island': v1}
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']); ctx = b.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, device_scale_factor=1)
    ctx.route('https://fonts.g*/**', lambda r: r.fulfill(body='', content_type='text/css'))
    ctx.route('https://cdnjs.cloudflare.com/**', lambda r: r.fulfill(path='/home/claude/bud/js/vendor/three.r128.min.js', content_type='text/javascript'))
    ctx.route('https://cdn.jsdelivr.net/**', lambda r: r.fulfill(path='/home/claude/bud/js/vendor/delaunator-5.0.1.min.js', content_type='text/javascript'))
    ctx.route(re.compile(r'.*/api/.*'), lambda r: r.fulfill(body=json.dumps(world if '/api/world' in r.request.url and r.request.method == 'GET' and 'island=1' not in r.request.url else ({'island': world['island']} if 'island=1' in r.request.url else {})), content_type='application/json'))
    def page(r):
        html = open('/home/claude/bud/world.html').read()
        i = html.rindex('requestAnimationFrame(frame)'); html = html[:i] + "window.__w = { town, cam, buds, openCard, openListCard, focusOn, distFor, TOWN, setIsland, story, placeXZ, get island() { return island; }, get T() { return T; }, kinds: () => [...town.homes.values()].map((u) => u.kind), bubbles: () => [...document.querySelectorAll('.bubble')].filter((x) => !x.hidden).map((x) => x.textContent), bubbleEdges: () => [...document.querySelectorAll('.bubble')].filter((x) => !x.hidden).map((x) => { const r = x.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right), x.textContent.slice(0, 18)]; }) };\n" + html[i:]
        r.fulfill(body=html, content_type='text/html')
    ctx.route(re.compile(r'.*/world\.html.*'), page)
    pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    pg.goto(B + '/world.html'); pg.wait_for_function('window.__w && window.__w.buds.length === 10', timeout=180000); pg.wait_for_timeout(5000)
    ok(not errs, 'the page loads with the new island and ten buds (six members, four blank) without an error: %s' % errs[:3])
    k = pg.evaluate('window.__w.kinds()'); ok(len(k) == 10 and all(x == 'tent' for x in k), 'every home is the same tent: %s' % k)
    ok(pg.inner_text('#story .st-day') == 'Day 1 · rehearsal', 'the day is shown: ' + pg.inner_text('#story .st-day'))
    chips = pg.eval_on_selector_all('#story .st-chip:not(.map)', 'els => els.map(e => e.textContent)'); ok(len(chips) == 2 and 'Liv owes Cesar 3 wood' in chips[0], 'the threads going on are along the top: %s' % chips)
    away = pg.inner_text('#story .st-away') if pg.is_visible('#story .st-away') else ''
    ok('So far on the island' in away and 'Cesar lends Liv 2 wood' in away and 'Play it back' in away, 'someone opening the page is offered the moments so far: ' + away.replace('\n', ' | ')[:160])
    pg.screenshot(path='s1.png')
    t0 = pg.evaluate('window.__w.T'); w0 = time.time(); pg.click('#story .st-away .st-btn.primary'); wait_T(pg, 3); print('island clock: %.2f island seconds per real second' % ((pg.evaluate('window.__w.T') - t0) / (time.time() - w0)))
    cap = pg.inner_text('#story .st-cap'); ok(pg.eval_on_selector('#story .st-cap', 'e => e.classList.contains("show")') and len(cap) > 8, 'playing it back shows each moment with a caption: ' + cap)
    pg.screenshot(path='s2.png')
    pg.reload(); pg.wait_for_function('window.__w && window.__w.buds.length === 10', timeout=180000); pg.wait_for_timeout(3000)
    if pg.is_visible('#story .st-away'): pg.click('#story .st-away .st-btn:not(.primary)')
    ok(not pg.is_visible('#story .st-away'), 'coming back within a few minutes, nothing is offered again (or it closes when asked)')
    # the next turn arrives: a deposit, a gift, and a conversation of four lines
    world['island'] = v2; pg.evaluate('(v) => window.__w.setIsland(v)', v2)
    seen = set(); caps = set(); cut_off = []
    t0 = pg.evaluate('window.__w.T'); shot = False
    while pg.evaluate('window.__w.T') < t0 + 34:
        pg.wait_for_timeout(400)
        for t in pg.evaluate('window.__w.bubbles()'): seen.add(t)
        cut_off += [e for e in pg.evaluate('window.__w.bubbleEdges()') if (e[0] < 0 < e[1]) or (e[0] < 390 < e[1])]   # (partly on the screen and partly off it)
        c = pg.inner_text('#story .st-cap')
        if c: caps.add(c)
        if not shot and any('what would you give' in t for t in pg.evaluate('window.__w.bubbles()')): pg.screenshot(path='s3.png'); shot = True
    ok(any('would you sell me some of your berries' in t for t in seen) and any('done. here, take it now' in t for t in seen), 'the conversation is played out line by line over the two buds: %s' % sorted(seen))
    ok(not any(t in seen for t in ['hey!', 'yo', 'hiii', 'oh hi', 'hi!', 'hello!']) and len(seen) == 4, 'and the buds say nothing that was not really said: %s' % sorted(seen))
    ok(not cut_off, 'and no line is cut off by the edge of the screen: %s' % cut_off[:4])
    ok(any('Cesar and Kyle talk' in c for c in caps) and any('Momo gives Ava 1 wood' in c for c in caps), 'with a plain caption for what is happening: %s' % sorted(caps))
    pg.evaluate('window.__w.openCard(window.__w.buds[0])'); pg.wait_for_timeout(2500); card = pg.inner_text('#cardBody')
    ok('Feeling worried: nothing left to eat' in card and 'Home: a tent (step 1 of 4)' in card and 'Has had to do with' in card and 'In all: 6 things, counting 3 it is owed' in card, 'a bud’s card shows its mood in its own words, its home, what it has and who it has had to do with')
    pg.screenshot(path='s4.png'); pg.click('#cardClose'); pg.wait_for_timeout(600)
    pg.evaluate('window.__w.openCard(window.__w.buds[6])'); pg.wait_for_timeout(2000); card = pg.inner_text('#cardBody'); ok('one of the blank buds' in card and 'Visit' not in card and 'note' not in card.lower(), 'a blank bud’s card says what it is, and offers nothing a member’s bud has: ' + card.replace('\n', ' | ')[:120]); pg.click('#cardClose'); pg.wait_for_timeout(600)
    pg.evaluate('window.__w.openListCard("buds")'); pg.wait_for_timeout(2500); lst = pg.inner_text('#cardBody')
    ok('going on' in lst.lower() and 'the ledger' in lst.lower() and 'The shared store:' in lst and 'Cesar lends Liv 2 wood' in lst, 'the island’s own box lists what is going on, the shared store and the ledger')
    pg.screenshot(path='s5.png'); pg.click('#cardClose'); pg.wait_for_timeout(600)
    # the relationship map: every bud a dot, a line for each pair that have had to do with each other
    vb = copy.deepcopy(v2); bd = lambda i, o: next(x for x in vb['agents'][i]['bonds'] if x['id'] == o)
    bd('100000', '100001').update(warm=1, why='she asked plainly'); bd('100001', '100000').update(warm=2, why='lent me wood when i was short')
    bd('100000', '100002').update(warm=-1, why='wanted a lot for his berries'); bd('100002', '100000').update(warm=-2, why='haggled over one fish')
    world['island'] = vb; pg.evaluate('(v) => window.__w.setIsland(v)', vb); wait_T(pg, 1)
    ok(pg.inner_text('#story .st-strip .st-chip.map') == 'Who’s close', 'the strip of what is going on starts with the way to the relationship map')
    pg.click('#story .st-chip.map'); wait_T(pg, 1); bm = pg.inner_text('#story .st-away')
    dots = pg.eval_on_selector_all('#story .bm svg g[role="button"]', 'els => els.length'); lines = pg.eval_on_selector_all('#story .bm svg line[stroke="transparent"]', 'els => els.length')
    off = pg.eval_on_selector_all('#story .bm svg text', 'els => els.map((t) => { const b = t.getBBox(); return [t.textContent, Math.round(b.x), Math.round(b.x + b.width), Math.round(b.y), Math.round(b.y + b.height)]; }).filter((b) => b[1] < 0 || b[2] > 340 || b[3] < 0 || b[4] > 340)')
    ok('Who is close to whom' in bm and dots == 10 and lines == 5 and 'Tap a bud, or a line' in bm and 'Warmest: Cesar and Liv' in bm and 'Coldest: Cesar and Kyle' in bm, 'the map shows every bud as a dot and a line for each pair that have had to do with each other, and names the warmest and the coldest: %s dots, %s lines' % (dots, lines))
    ok(not off, 'every name fits inside the picture: %s' % off)
    pg.screenshot(path='m1.png')
    pg.click('#story .bm svg g[aria-label="Cesar"] circle:last-of-type'); pg.wait_for_timeout(500); bm = pg.inner_text('#story .st-away')
    dim = pg.eval_on_selector_all('#story .bm svg g[stroke-linecap] > g', 'els => els.filter((g) => Number(g.getAttribute("opacity")) < 0.2).length')
    ok('Follow Cesar' in bm and 'Cesar feels friendly toward Liv (“she asked plainly”). Liv feels warm toward Cesar (“lent me wood when i was short”).' in bm and 'Cesar feels cool toward Kyle' in bm and 'Kyle feels cold toward Cesar (“haggled over one fish”)' in bm and 'day 1: Cesar lent Liv 2 wood' in bm and dim == 2, 'tapping a bud tells how it stands with each bud it has had to do with, both ways round and in their own words, with what passed between them; the other lines fade')
    pg.screenshot(path='m2.png')
    pg.dispatch_event('#story .bm svg g[stroke-linecap] > g:nth-child(4) line[stroke="transparent"]', 'click'); pg.wait_for_timeout(400); bm2 = pg.inner_text('#story .st-away'); head = pg.inner_text('#story .bm .bm-who b')
    lit = pg.eval_on_selector_all('#story .bm svg g[stroke-linecap] > g', 'els => els.filter((g) => Number(g.getAttribute("opacity")) > 0.5).length')
    ok(' and ' in head and 'Follow' not in bm2 and ' feels ' in bm2 and lit == 1, 'tapping a line tells how those two stand, and only that line stays lit: ' + head)
    pg.click('#story .bm svg g[aria-label="Cesar"] circle:last-of-type'); pg.wait_for_timeout(400); pg.click('#story .bm .st-btn.primary'); pg.wait_for_timeout(2500)
    ok(not pg.is_visible('#story .st-away') and pg.is_visible('#card') and 'Cesar' in pg.inner_text('#card'), 'and "Follow" closes the map and goes to that bud')
    pg.click('#cardClose'); pg.wait_for_timeout(600)
    # a home takes its next step, and a workshop goes up as somebody's own
    v3 = copy.deepcopy(v2); v3['turn'] += 1; v3['agents']['100001']['home'] = {'step': 1, 'shape': 'burrow', 'put': 0}
    v3['built'] = {'workshop': {'n': 1, 'owner': '100002', 'mode': 'fee', 'fee': {'n': 1, 'what': 'berries'}, 'by': ['Kyle'], 'pledged': False, 'at': 'works', 'name': 'the workshop'}, 'lamp': {'n': 1, 'owner': None, 'mode': 'everyone', 'fee': None, 'by': ['Ava'], 'pledged': False, 'at': 'square', 'name': 'a glow lamp'}}
    v3['events'] = v2['events'] + [{'k': 'home', 't': v3['turn'], 'who': '100001', 'step': 1, 'shape': 'burrow', 'at': nowms + 1, 'i': 0, 'day': 1, 'place': None}, {'k': 'built', 't': v3['turn'], 'who': '100002', 'kind': 'workshop', 'owner': '100002', 'at': nowms + 1, 'i': 1, 'day': 1, 'place': 'works', 'started': False}]
    world['island'] = v3; pg.evaluate('(v) => window.__w.setIsland(v)', v3); wait_T(pg, 3); k = pg.evaluate('window.__w.kinds()')   # (the stand-in server answers the page's own refresh with the same view)
    ok(k.count('burrow') == 1 and k.count('tent') == 9, 'a bud that has put enough into its home sees it change shape, and only that one: %s' % k)
    wait_T(pg, 5); pg.screenshot(path='s6.png')
    pg.evaluate("() => { const p = window.__w.placeXZ('works'); window.__w.focusOn({ x: p.x, y: 1, z: p.z }, 30, window.__w.distFor(12)); }"); wait_T(pg, 4); pg.screenshot(path='s7.png')
    pg.evaluate("() => window.__w.story.play({ k: 'decided', t: 1, who: null, n: 1, text: 'no building may charge a fee', yes: 6, no: 2, passed: true, place: 'board', at: Date.now(), i: 9, day: 1 })"); wait_T(pg, 2)
    tgt = pg.evaluate('[window.__w.cam.target.x, window.__w.cam.target.y, window.__w.cam.target.z]'); cap = pg.inner_text('#story .st-cap')
    ok(all(isinstance(v, (int, float)) and v == v for v in tgt) and 'The vote is in' in cap, 'the camera can go to a place as well as to a bud, and the picture holds: %s / %s' % (tgt, cap))
    # the next morning: yesterday's recap is there to read and to play back
    v4 = copy.deepcopy(v3); v4['run']['day'] = 2; v4['turn'] += 1
    v4['recaps'] = [{'n': 1, 'title': 'A loan, a promise and a first burrow', 'text': 'Cesar lent Liv two wood, with three to come back the next day. Momo promised Cesar two fish by the evening. Kyle gave Pip two berries. Liv put her wood into her home, which is now a burrow, and Kyle finished the workshop as his own.', 'buds': [{'id': '100000', 'name': 'Cesar', 'line': 'Lent Liv two wood and asked Kyle for berries.'}, {'id': '100001', 'name': 'Liv', 'line': 'Borrowed wood and turned her tent into a burrow.'}], 'moments': [h for h in v2['highlights'] if h['k'] in ('loan', 'talk')][:2]}]
    world['island'] = v4; pg.evaluate('(v) => window.__w.setIsland(v)', v4); wait_T(pg, 1)
    ok(pg.inner_text('#story .st-day') == 'Day 2 · rehearsal', 'the next day is shown: ' + pg.inner_text('#story .st-day'))
    pg.click('#story .st-day'); wait_T(pg, 1); rc = pg.inner_text('#story .st-away')
    ok(not pg.eval_on_selector('#story .st-cap', 'e => e.classList.contains("show")'), 'a caption that was showing steps aside while the panel is open')
    ok('Day 1: A loan, a promise and a first burrow' in rc and 'Cesar lent Liv two wood' in rc and 'Each bud’s day' in rc and 'Play it back' in rc, 'tapping the day opens yesterday told plainly, with a line for each bud and its moments to play back: ' + rc.replace('\n', ' | ')[:120])
    pg.screenshot(path='s8.png'); pg.click('#story .st-away .st-btn.primary'); wait_T(pg, 3); cap = pg.inner_text('#story .st-cap')
    ok(not pg.is_visible('#story .st-away') and pg.eval_on_selector('#story .st-cap', 'e => e.classList.contains("show")') and 'Cesar lends Liv 2 wood' in cap, 'and playing it back shows those moments on the island, whatever was on screen before: ' + cap)
    ok(not errs, 'and through all of it the page reports no error: %s' % errs[:4])
    b.close()
from PIL import Image
for name, files in (('story-a.png', ['s1.png', 's2.png', 's3.png']), ('story-b.png', ['s4.png', 's5.png', 's6.png', 's7.png']), ('story-c.png', ['s3.png', 's5.png', 's6.png']), ('story-d.png', ['s1.png', 's3.png', 's4.png', 's8.png']), ('story-e.png', ['m1.png', 'm2.png'])):
    im = Image.new('RGB', (390 * len(files), 844), 'white')
    for i, f in enumerate(files): im.paste(Image.open(f).resize((390, 844)), (i * 390, 0))
    im.save(name)
