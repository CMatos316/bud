# The island page opened on the morning of day 2: the day before, written down, comes first, once.
# Run like story.py (see its first lines): views from mkview.mjs, a local server on 8790.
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
v1 = copy.deepcopy(v2); v1['run']['day'] = 2; v1['turn'] += 1
v1['recaps'] = [{'n': 1, 'title': 'A loan, a promise and a first burrow', 'text': 'Cesar lent Liv two wood, with three to come back the next day. Momo promised Cesar two fish by the evening.', 'buds': [{'id': '100000', 'name': 'Cesar', 'line': 'Lent Liv two wood.'}, {'id': '100001', 'name': 'Liv', 'line': 'Borrowed wood.'}], 'moments': [h for h in v2['highlights'] if h['k'] in ('loan', 'talk')][:2]}]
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
    ok(not errs, 'the page loads on the morning of day 2 without an error: %s' % errs[:3])
    wait_T(pg, 2); vis = pg.is_visible('#story .st-away'); txt = pg.inner_text('#story .st-away') if vis else ''
    ok(vis and 'Day 1: A loan, a promise and a first burrow' in txt and 'Play it back' in txt, 'the first thing shown on a new day is the day before, written down: ' + txt.replace('\n', ' | ')[:110])
    pg.click('#story .st-away details summary'); pg.wait_for_timeout(500); txt = pg.inner_text('#story .st-away'); pg.screenshot(path='f1.png')
    ok('Lent Liv two wood.' in txt and 'Borrowed wood.' in txt, 'each bud’s line opens under it')
    pg.click('#story .st-away .st-btn:not(.primary)'); pg.wait_for_timeout(500); ok(not pg.is_visible('#story .st-away'), 'it closes')
    pg.reload(); pg.wait_for_function('window.__w && window.__w.buds.length === 10', timeout=180000); wait_T(pg, 3)
    vis = pg.is_visible('#story .st-away'); txt = pg.inner_text('#story .st-away') if vis else ''
    ok('Day 1: A loan' not in txt, 'coming back the same day, it is not put in front of you a second time: ' + (txt.replace('\n', ' | ')[:80] or 'no panel'))
    if vis: pg.click('#story .st-away .st-btn:not(.primary)'); pg.wait_for_timeout(400)
    pg.click('#story .st-day'); wait_T(pg, 1); ok('Day 1: A loan, a promise and a first burrow' in pg.inner_text('#story .st-away'), 'but it is always behind the day at the top')
    # mood in how a bud carries itself: its own word for its mood, nothing worked out for it
    pg.click('#story .st-away .st-btn:not(.primary)'); pg.wait_for_timeout(400)
    vm = copy.deepcopy(v1); ids = ['100000', '100001', '100002']
    vm['agents'][ids[0]]['mood'] = {'word': 'lonely', 'why': 'nobody came by', 'low': True}; vm['agents'][ids[1]]['mood'] = {'word': 'glad', 'why': 'the burrow is done', 'low': False}; vm['agents'][ids[2]]['mood'] = {'word': 'calm', 'why': 'a quiet day', 'low': False}
    for i in ids: vm['agents'][i].update(at='square', act='go', doing='stayed at the square, by the fire')
    world['island'] = vm; pg.evaluate('(v) => window.__w.setIsland(v)', vm); wait_T(pg, 6)
    tilt = pg.evaluate('(ids) => ids.map((id) => { const b = window.__w.buds.find((x) => x.data.id === id); return Math.round((b.tilt || 0) * 1000) / 1000; })', ids)
    ok(tilt[0] > 0.06 and tilt[1] < 0 and abs(tilt[2]) < 0.02, 'a bud that calls itself low leans as it goes, a glad one stands a little taller, and a calm one stands as ever: %s' % tilt)
    ok(not errs, 'and through all of it the page reports no error: %s' % errs[:4])
    b.close()
