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
  const age = Date.now() - state.at;
  if (age >= 20000) return null;
  state.data.at = state.at;
  state.data.age = age;
  return state.data;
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
  #jump{width:auto;padding:calc(var(--u)*5) calc(var(--u)*8);border-radius:99px;font-size:calc(var(--u)*7)}
  #ver{color:#777;font-size:calc(var(--u)*5)}
  #box{position:fixed;inset:0;z-index:2;overflow-y:auto;overscroll-behavior:contain;background:#000;
    padding:calc(var(--u)*10) calc(var(--u)*10) calc(var(--u)*30)}
  #box button{flex:none}
  #back{width:100%}
  .pill{min-height:calc(var(--u)*28);border-radius:calc(var(--u)*14);font-size:calc(var(--u)*9)}
  #grid{display:grid;grid-template-columns:1fr 1fr;gap:calc(var(--u)*3);margin-top:calc(var(--u)*5)}
  #grid button{min-width:0;padding:0 0 calc(var(--u)*3);border-radius:calc(var(--u)*7);overflow:hidden;font-size:calc(var(--u)*8)}
  #grid i{display:block;font-style:normal;font-size:calc(var(--u)*6);padding:calc(var(--u)*2);color:#fff}
  #grid img{width:calc(var(--u)*24);height:calc(var(--u)*24)}
  #grid span{display:block}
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
<button id="end" hidden>End session</button>
<button id="rewards" class="main" hidden>Get rewards</button>
<div id="title">My stack</div>
<div id="list"></div>
<button id="jump"></button>
<div id="ver">v11 quick wake</div>
</div>
<div id="box" hidden>
<button id="back" class="pill main">Back</button>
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
  let asked = false;
  function grid(list, note) {
    el('grid').innerHTML = '';
    list.forEach((f) => {
      const b = document.createElement('button'), top = document.createElement('i'),
        pic = document.createElement('img'), lv = document.createElement('span');
      top.textContent = f.type || '?';
      const color = Object.keys(COLORS).find((k) => k.toLowerCase() === f.type.toLowerCase());
      top.style.background = COLORS[color] || '#555';
      pic.src = f.img;
      lv.textContent = (f.fav ? '\\u2665 ' : '') + 'Lv ' + f.lv;
      [top, pic, lv].forEach((part) => b.appendChild(part));
      b.onclick = () => { el('box').hidden = true; send('pick', f.id); scrollTo(0, 0); };
      el('grid').appendChild(b);
    });
    el('note').textContent = note;
  }
  function openBox() {
    el('box').hidden = false;
    el('box').scrollTop = 0;
    asked = true;
    grid([], 'Loading...');
    google.script.run.sendCommand('box', '');
  }
  // Count on the watch between updates, so the time is right as soon as it wakes
  let clock = null;
  const seconds = (t) => String(t || '').split(':').reduce((sum, n) => sum * 60 + Number(n), 0);
  function readTimer(s) {
    if (clock && clock.at === s.at) return;
    const value = s.timer ? seconds(s.timer) : NaN;
    const way = clock && value ? Math.sign(value - clock.value) : 0;
    clock = { at: s.at, value: value, way: way, text: s.timer, since: Date.now() - (s.age || 0) };
    tick();
  }
  function tick() {
    if (!clock) return;
    if (!clock.way) { el('timer').textContent = clock.text || '--:--'; return; }
    const now = Math.max(0, clock.value + clock.way * Math.floor((Date.now() - clock.since) / 1000));
    const two = (n) => String(n).padStart(2, '0');
    const hours = Math.floor(now / 3600);
    el('timer').textContent = (clock.text.split(':').length > 2 ? two(hours) + ':' + two(Math.floor(now / 60) % 60)
      : two(Math.floor(now / 60))) + ':' + two(now % 60);
  }
  function draw(s) {
    state = s;
    if (s && s.box && asked) { asked = false; grid(s.box, s.boxError || ''); }
    el('change').hidden = !s || !s.canChange;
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
    readTimer(s);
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
  let asking = 0;
  function refresh() {
    if (waiting && Date.now() - asking < 8000) return;   // a request can get stuck while asleep
    waiting = true;
    asking = Date.now();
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
  el('back').onclick = () => { el('box').hidden = true; asked = false; google.script.run.sendCommand('unbox', ''); };
  el('end').onclick = () => { send('finish'); el('now').textContent = 'Ending...'; };
  el('rewards').onclick = () => send('rewards');
  el('jump').onclick = () => setHop(!hopping);
  setHop(hopping);
  refresh();
  setInterval(refresh, 3000);
  setInterval(tick, 500);
  // waking the watch: show the right time and ask the laptop straight away
  function wake() { if (document.hidden) return; tick(); waiting = false; refresh(); }
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('focus', wake);
  window.addEventListener('pageshow', wake);
</script>`;
