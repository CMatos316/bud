# The island page after the terrarium week: the experiment's parts are gone, "Who's close" stays.
# Run like the other checks here: views from mkview.mjs (views.json), the helpers in ../royal, a local server on 8790.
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
v1 = copy.deepcopy(v2); v1['run']['day'] = 7; v1['run']['ended'] = True; v1['run']['kind'] = 'run'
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
        i = html.rindex('requestAnimationFrame(frame)'); html = html[:i] + "window.__w = { town, cam, buds, openCard, openListCard, focusOn, distFor, TOWN, setIsland, placeXZ, get island() { return island; }, get T() { return T; }, kinds: () => [...town.homes.values()].map((u) => u.kind), bubbles: () => [...document.querySelectorAll('.bubble')].filter((x) => !x.hidden).map((x) => x.textContent), bubbleEdges: () => [...document.querySelectorAll('.bubble')].filter((x) => !x.hidden).map((x) => { const r = x.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right), x.textContent.slice(0, 18)]; }) };\n" + html[i:]
        r.fulfill(body=html, content_type='text/html')
    ctx.route(re.compile(r'.*/world\.html.*'), page)
    pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    pg.goto(B + '/world.html'); pg.wait_for_function('window.__w && window.__w.buds.length >= 6', timeout=180000); wait_T(pg, 4)
    ok(not errs, 'the page loads after the run without an error: %s' % errs[:3])
    ok(pg.evaluate('window.__w.buds.length') == 6, 'the four blank buds are gone; the six members\' buds are there: %d' % pg.evaluate('window.__w.buds.length'))
    ok(pg.query_selector('#story') is None and pg.query_selector('.st-day') is None, 'no Story button, no day at the top')
    ok(pg.is_visible('#whoClose'), 'the Who\'s close button is there')
    kinds = pg.evaluate('window.__w.kinds()'); ok(kinds.count('tent') == 0, 'homes are as they were drawn, not the run\'s tents: %s' % kinds)
    pg.screenshot(path='after-1.png')
    pg.click('#whoClose'); pg.wait_for_timeout(800); ok(pg.is_visible('#whoClosePanel svg'), 'the map opens'); pg.screenshot(path='after-map.png')
    pg.click('#whoClosePanel .bm-x'); pg.wait_for_timeout(300); ok(not pg.is_visible('#whoClosePanel'), 'and closes')
    pg.evaluate("window.__w.openCard(window.__w.buds.find((b) => b.data.isMe))"); pg.wait_for_timeout(800); txt = pg.inner_text('#card') if pg.query_selector('#card') else pg.inner_text('body')
    ok('Right now' not in txt and 'Whisper' not in txt and 'On the ledger' not in txt, 'your bud\'s card has no run status, ledger or whisper')
    pg.screenshot(path='after-card.png')
    pg.evaluate("window.__w.openListCard()"); pg.wait_for_timeout(800); txt = pg.inner_text('body')
    ok('The island · day' not in txt and 'The ledger' not in txt, 'the list of all buds has no island status at the top')
    wait_T(pg, 25); bub = pg.evaluate('window.__w.bubbles()'); ok(len(bub) >= 0, 'bubbles seen: %s' % bub[:4])
    ok(not errs, 'no errors through all of it: %s' % errs[:4])
    b.close()
