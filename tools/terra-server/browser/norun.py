# The island page at the moment of the switch: no run has been started yet (the island is null), and then one is.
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
members = [b for b in buds if not b.get('blank')]
world = {'me': {'id': '100000', 'name': 'Cesar', 'avatarUrl': '', 'hasProfile': True}, 'buds': members, 'town': town, 'inbox': [], 'diary': [], 'games': [], 'friendships': [], 'island': None}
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
    pg.goto(B + '/world.html'); pg.wait_for_function('window.__w && window.__w.buds.length === 6', timeout=180000); pg.wait_for_timeout(5000)
    ok(not errs, 'with no run started, the page loads with every bud and no error: %s' % errs[:3])
    ok(pg.evaluate('window.__w.island') is None and not pg.is_visible('#story'), 'there is no island to show, and the story layer stays out of the way')
    k = pg.evaluate('window.__w.kinds()'); ok(len(k) >= 6, 'every bud still has a home: %s' % k)
    pg.evaluate('window.__w.openCard(window.__w.buds[0])'); pg.wait_for_timeout(2500); card = pg.inner_text('#cardBody'); pg.screenshot(path='n1.png')
    ok('Cesar' in pg.inner_text('#card'), 'a bud’s card opens')
    ok('Right now' not in card and 'Feeling' not in card, 'and shows nothing about an island life it does not have: ' + card.replace('\n', ' | ')[:160])
    pg.click('#cardClose'); pg.wait_for_timeout(600)
    pg.evaluate('window.__w.openListCard("buds")'); pg.wait_for_timeout(2500); lst = pg.inner_text('#cardBody'); pg.screenshot(path='n2.png')
    ok('going on' not in lst.lower() and 'ledger' not in lst.lower(), 'the list of buds opens, with no island box: ' + lst.replace('\n', ' | ')[:120])
    pg.click('#cardClose'); pg.wait_for_timeout(800)
    # then a rehearsal is started: the page picks the island up on its own refresh
    world['island'] = v1; pg.evaluate('(v) => window.__w.setIsland(v)', v1); pg.wait_for_timeout(4000)
    k = pg.evaluate('window.__w.kinds()'); ok(k.count('tent') >= 6 and pg.is_visible('#story') and 'Day 1' in pg.inner_text('#story .st-day'), 'when a rehearsal starts, the same open page turns into the island: every home a tent, the day shown: %s' % pg.inner_text('#story .st-day'))
    ok(not errs, 'and through all of it the page reports no error: %s' % errs[:4])
    b.close()
