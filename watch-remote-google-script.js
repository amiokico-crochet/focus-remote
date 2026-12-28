// Paste into a NEW script.google.com project, then Deploy > Web app.
// The web app URL works like a password: anyone who has it can use your remote.
const cache = () => CacheService.getScriptCache();

// Called by the Mac: save what Focumon shows, hand back any watch tap
function doPost(e) {
  cache().put('state', JSON.stringify({ at: Date.now(), data: JSON.parse(e.postData.contents) }), 600);
  let command = null;
  for (let i = 0; i < 6 && !command; i++) {
    command = cache().get('command');
    if (!command) Utilities.sleep(500);
  }
  if (command) cache().remove('command');
  return ContentService.createTextOutput(JSON.stringify({ command: command ? JSON.parse(command) : null }));
}

// Called by the watch
function getState() {
  const saved = cache().get('state');
  if (!saved) return null;
  const state = JSON.parse(saved);
  return Date.now() - state.at < 20000 ? state.data : null;
}

function sendCommand(action, id) {
  cache().put('command', JSON.stringify({ action: action, id: id }), 30);
}

function doGet() {
  return HtmlService.createHtmlOutput(PAGE)
    .setTitle('Focus Remote')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)   // lets watch.html show it
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

const PAGE = `<!doctype html>
<style>
  :root{--u:1vmin}
  @media (min-width:1000px){:root{--u:5px}}
  *{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
  [hidden]{display:none !important}
  html{background:#000;scroll-snap-type:y proximity}
  body{margin:0;color:#fff;font:bold calc(var(--u)*8)/1.2 sans-serif;text-align:center}
  .page{min-height:100vh;display:flex;flex-direction:column;justify-content:center;align-items:center;
    padding:calc(var(--u)*3) calc(var(--u)*8);scroll-snap-align:start}
  img{image-rendering:pixelated}
  #me,#pals img{width:calc(var(--u)*26);height:calc(var(--u)*26);cursor:pointer}
  #row{display:flex;justify-content:center;align-items:flex-end;gap:calc(var(--u)*4)}
  #pals span{display:inline-block;vertical-align:bottom;cursor:pointer;font-size:calc(var(--u)*7)}
  #pals b,#pals img{display:block;margin:auto}
  .nolv b{visibility:hidden}
  .hop span{animation:hop 6s ease-out infinite}
  @keyframes hop{0%,80%,88%,96%,100%{transform:translateY(0)}84%{transform:translateY(-14px)}92%{transform:translateY(-8px)}}
  #status{color:#8ee6a8;font-size:calc(var(--u)*7);margin-top:calc(var(--u)*2)}
  #timer{font-size:calc(var(--u)*22);line-height:1.05;letter-spacing:-.02em;font-variant-numeric:tabular-nums}
  #now{max-width:100%;color:#f7b6cf;font-size:calc(var(--u)*9);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .hint{color:#666;font-size:calc(var(--u)*9);line-height:1}
  button{display:block;width:100%;border:0;background:#2e2a36;color:#fff;font:inherit;
    touch-action:manipulation;overflow-wrap:anywhere}
  button:active{transform:scale(.94);filter:brightness(1.4)}
  .main{background:#e088a8 !important}
  #menu{display:flex;flex-direction:column;align-items:center;gap:calc(var(--u)*4);
    min-height:100vh;padding:calc(var(--u)*10) calc(var(--u)*8) calc(var(--u)*30);scroll-snap-align:start}
  #list{display:flex;flex-direction:column;gap:calc(var(--u)*4);width:100%}
  #start,#change,#done,#toggle,#end,#rewards,#list button{flex:none;min-height:calc(var(--u)*36);padding:calc(var(--u)*4) calc(var(--u)*7);
    border-radius:calc(var(--u)*18);font-size:calc(var(--u)*11)}
  #title{color:#999;font-size:calc(var(--u)*7)}
  .idle #toggle{order:1}
  .idle #end,.idle #rewards,.idle #jump,.idle #ver{order:2}
  #jump{width:auto;padding:calc(var(--u)*5) calc(var(--u)*8);border-radius:99px;font-size:calc(var(--u)*7)}
  #ver{color:#777;font-size:calc(var(--u)*5)}
  #box{position:fixed;inset:0;z-index:2;overflow-y:auto;overscroll-behavior:contain;background:#000;
    padding:calc(var(--u)*10) calc(var(--u)*10) calc(var(--u)*30)}
  .col,#choices{display:flex;flex-direction:column;gap:calc(var(--u)*4)}
  #box button{flex:none}
  .pill{min-height:calc(var(--u)*28);border-radius:calc(var(--u)*14);font-size:calc(var(--u)*9)}
  #grid{display:grid;grid-template-columns:1fr 1fr;gap:calc(var(--u)*3);margin-top:calc(var(--u)*5)}
  #grid button{min-width:0;padding:0 0 calc(var(--u)*3);border-radius:calc(var(--u)*7);overflow:hidden;font-size:calc(var(--u)*8)}
  #grid i{display:block;font-style:normal;font-size:calc(var(--u)*6);padding:calc(var(--u)*2);color:#fff}
  #grid img{width:calc(var(--u)*24);height:calc(var(--u)*24)}
  #grid span{display:block;white-space:nowrap}
  #grid span:nth-of-type(1){font-size:calc(var(--u)*6);overflow:hidden;text-overflow:ellipsis}
</style>
<div class="page">
<div id="row"><img id="me" alt="me"><div id="pals"></div></div>
<div id="status"></div>
<div id="timer">--:--</div>
<div id="now">Connecting...</div>
<div class="hint">⌄</div>
</div>
<div id="menu" class="idle">
<button id="start" class="main" hidden>Quick start</button>
<button id="change" hidden>Change buddy</button>
<button id="done" class="main" hidden>Complete</button>
<button id="toggle" hidden></button>
<div id="title">My stack</div>
<div id="list"></div>
<button id="end" hidden>End session</button>
<button id="rewards" class="main" hidden>Get rewards</button>
<button id="jump"></button>
<div id="ver">v8 buddy filters</div>
</div>
<div id="box" hidden>
<div class="col">
<button id="back" class="pill main">Back</button>
<div class="col" id="filters"></div>
</div>
<div id="choices" hidden></div>
<div id="grid"></div>
<div id="note"></div>
</div>
<script>
  const el = (id) => document.getElementById(id);
  let listed = '', state = null, waiting = false, shown = '', hopping = true;
  try { hopping = localStorage.getItem('hop') !== 'off'; } catch (err) {}
  let showLv = true;
  try { showLv = localStorage.getItem('lv') !== 'off'; } catch (err) {}
  function paint() { el('pals').className = (hopping ? 'hop ' : '') + (showLv ? '' : 'nolv'); }
  function setLevel(on) {
    showLv = on;
    paint();
    try { localStorage.setItem('lv', on ? 'on' : 'off'); } catch (err) {}
  }
  function setHop(on) {
    hopping = on;
    paint();
    el('jump').textContent = 'Jumping: ' + (on ? 'on' : 'off');
    try { localStorage.setItem('hop', on ? 'on' : 'off'); } catch (err) {}
  }
  function send(action, id) {
    el('now').textContent = 'Sending...';
    google.script.run.sendCommand(action, id || '');
  }
  const COLORS = { Fairy: '#c4738f', Fighting: '#9c6052', Psychic: '#b5788f', Grass: '#6f949c', Poison: '#5f9440',
    Ground: '#b08355', Fire: '#dd6b6b', Normal: '#7b7b7f', Ghost: '#9d7fca', Dark: '#69505a', Ice: '#6f8df0', Electric: '#a89a2c' };
  const FILTERS = [['type', 'Type'], ['rarity', 'Rarity'], ['shape', 'Shape'], ['fav', 'Hearts'], ['sort', 'Sort']];
  const picked = { type: '', rarity: '', shape: '', fav: '', sort: '' };
  let box = [], asked = 0;
  function pill(label, tap) {
    const b = document.createElement('button');
    b.className = 'pill';
    b.textContent = label;
    b.onclick = tap;
    return b;
  }
  function options(key) {
    if (key === 'fav') return ['', 'Only hearts'];
    if (key === 'sort') return ['', 'Level', 'Name'];
    return [''].concat(Array.from(new Set(box.map((f) => f[key]).filter(Boolean))).sort());
  }
  const shownAs = (key, value) => value || (key === 'sort' ? 'Default' : 'All');
  function showList(on) {
    el('choices').hidden = on;
    el('filters').hidden = el('grid').hidden = !on;
    el('box').scrollTop = 0;
  }
  function choose(key) {
    el('choices').innerHTML = '';
    options(key).forEach((value) => {
      const b = pill(shownAs(key, value), () => { picked[key] = value; showList(true); grid(); });
      if (value === picked[key]) b.className = 'pill main';
      el('choices').appendChild(b);
    });
    showList(false);
  }
  function grid() {
    el('filters').innerHTML = '';
    FILTERS.forEach((f) => el('filters').appendChild(pill(f[1] + ': ' + shownAs(f[0], picked[f[0]]), () => choose(f[0]))));
    const list = box.filter((f) => ['type', 'rarity', 'shape'].every((k) => !picked[k] || f[k] === picked[k])
      && (!picked.fav || f.fav));
    if (picked.sort === 'Level') list.sort((a, b) => b.lv - a.lv);
    if (picked.sort === 'Name') list.sort((a, b) => a.name.localeCompare(b.name));
    el('grid').innerHTML = '';
    list.forEach((f) => {
      const b = document.createElement('button'), top = document.createElement('i'),
        pic = document.createElement('img'), name = document.createElement('span'), lv = document.createElement('span');
      top.textContent = f.type || '?';
      top.style.background = COLORS[f.type] || '#555';
      pic.src = f.img;
      name.textContent = f.name;
      lv.textContent = (f.fav ? '\u2665 ' : '') + 'Lv ' + f.lv;
      [top, pic, name, lv].forEach((part) => b.appendChild(part));
      b.onclick = () => { el('note').textContent = 'Picking is not hooked up yet'; el('note').scrollIntoView(); };
      el('grid').appendChild(b);
    });
    el('note').textContent = list.length ? '' : (box.length ? 'No match' : 'Loading...');
  }
  function openBox() {
    el('box').hidden = false;
    asked = Date.now();
    showList(true);
    grid();
    google.script.run.sendCommand('box', '');
  }
  function draw(s) {
    state = s;
    if (s && s.box && asked) { box = s.box; asked = 0; grid(); }
    el('change').hidden = !s || !s.canStart;
    el('done').hidden = el('toggle').hidden = el('end').hidden = el('rewards').hidden = el('start').hidden = true;
    if (!s) { el('now').textContent = 'Laptop not connected'; el('list').innerHTML = ''; listed = ''; return; }
    if (s.avatar) el('me').src = s.avatar;
    const pals = JSON.stringify(s.buddies || []);
    if (pals !== shown) el('pals').innerHTML = '';
    (pals === shown ? [] : s.buddies || []).forEach((pal) => {
      const box = document.createElement('span'), pic = document.createElement('img');
      pic.src = pal.img;
      const tag = document.createElement('b');
      tag.textContent = pal.lv ? 'Lv ' + pal.lv : '';
      box.appendChild(tag);
      box.appendChild(pic);
      box.onclick = () => setLevel(!showLv);
      el('pals').appendChild(box);
    });
    shown = pals;
    el('status').textContent = s.status;
    el('timer').textContent = s.timer || '--:--';
    const current = s.stack.find((t) => t.id === s.current);
    el('now').textContent = current ? current.name : 'Pick a task';
    el('done').hidden = !current;
    el('menu').className = current ? '' : 'idle';
    el('toggle').hidden = !s.toggle;
    el('toggle').textContent = s.toggle;
    el('rewards').hidden = !s.rewards;
    el('start').hidden = !s.canStart;
    el('title').hidden = !s.stack.length;
    if (s.canStart) el('now').textContent = 'No session yet';
    el('end').hidden = !s.canEnd || s.rewards;
    const key = JSON.stringify([s.stack, s.current]);
    if (key !== listed) el('list').innerHTML = '';
    (key === listed ? [] : s.stack).forEach((task) => {
      const b = document.createElement('button');
      b.textContent = task.name;
      if (task.id === s.current) b.className = 'main';
      b.onclick = () => { send('start', task.id); scrollTo(0, 0); };
      el('list').appendChild(b);
    });
    listed = key;
  }
  function refresh() {
    if (waiting) return;
    waiting = true;
    google.script.run
      .withSuccessHandler((s) => { waiting = false; draw(s); })
      .withFailureHandler(() => { waiting = false; })
      .getState();
  }
  el('done').onclick = () => send('mark_as_completed', state.current);
  el('toggle').onclick = () => send('toggle');
  el('now').onclick = () => el('menu').scrollIntoView({ behavior: 'smooth' });
  el('me').onclick = () => scrollTo(0, 0);
  el('start').onclick = () => send('quick');
  el('change').onclick = openBox;
  el('back').onclick = () => { if (el('choices').hidden) el('box').hidden = true; else showList(true); };
  el('end').onclick = () => send('finish');
  el('rewards').onclick = () => send('rewards');
  el('jump').onclick = () => setHop(!hopping);
  setHop(hopping);
  refresh();
  setInterval(refresh, 3000);
</script>`;
