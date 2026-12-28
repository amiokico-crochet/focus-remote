// ==UserScript==
// @name         Focumon Watch Remote (Mac side)
// @namespace    amioki
// @version      2.9
// @description  Shows your Focumon stack on your watch and runs the buttons you tap there
// @match        https://www.focumon.com/*
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_registerMenuCommand
// @grant        GM_setClipboard
// @connect      script.google.com
// @connect      script.googleusercontent.com
// @connect      ntfy.sh
// ==/UserScript==

(function () {
  'use strict';

  const ACTION = /\/stack_items\/(\d+)\/(start|mark_as_completed)(?:\?|$)/;
  const $ = (s) => document.querySelector(s);
  const text = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');

  const sessionId = () => {
    const link = document.querySelector('a[href$="/conclusion_review"]');
    const found = link && /focus_sessions\/(\d+)/.exec(link.getAttribute('href'));
    return found ? found[1] : '';
  };
  // A started block only counts for the session it was started in
  function currentTask() {
    const id = sessionId();
    const saved = GM_getValue('currentSession', null);
    const over = !id && !!document.querySelector('form[action$="/focus_sessions/quick_create"] button');
    // a start with no session yet only carries into a session that begins within a minute
    const age = Date.now() - GM_getValue('currentAt', 0);
    const stale = age > 12 * 3600000 || (saved === '' && age > 60000);
    if (over || stale || (id && saved !== '' && saved !== id)) GM_deleteValue('current');
    else if (id && saved === '') GM_setValue('currentSession', id);
    return GM_getValue('current', '');
  }

  // remember which block was started, from the Mac or from the watch
  document.addEventListener('click', (e) => {
    const link = e.target.closest && e.target.closest('a[href]');
    const match = link && ACTION.exec(link.getAttribute('href'));
    if (!match) return;
    if (match[2] === 'start') {
      GM_setValue('current', match[1]);
      GM_setValue('currentSession', sessionId());
      GM_setValue('currentAt', Date.now());
    }
    else if (GM_getValue('current', '') === match[1]) GM_deleteValue('current');
  }, true);

  // Level comes from the buddy's own page ("LV.64"), looked up once per focus session
  const levels = {};
  function level(session, path) {
    const key = session + path;
    if (!levels[key]) {
      const known = levels[key] = { lv: '' };
      const retry = () => setTimeout(() => delete levels[key], 60000);
      fetch(path, { credentials: 'same-origin' })
        .then((res) => res.text())
        .then((html) => {
          const page = new DOMParser().parseFromString(html, 'text/html');
          const found = /\bLV\.\s*(\d+)/i.exec(page.body.textContent);
          if (found) known.lv = found[1];
          else retry();
        })
        .catch(retry);
    }
    return levels[key].lv;
  }

  function buddies() {
    return [...document.querySelectorAll('[id^="mini_display_self_"] a[href*="/focumons/"]')].map((a) => {
      const img = a.querySelector('img');
      const session = a.closest('[id^="mini_display_self_"]').id;
      return { img: img ? img.src : '', lv: level(session, new URL(a.href).pathname) };
    });
  }

  const flag = () => $('a[href$="/conclusion_review"]');
  // the button on the finish screen that actually ends the session
  const rewards = () => [...document.querySelectorAll('button, a, input[type="submit"]')]
    .find((el) => /get\s+(your\s+)?rewards?/i.test(el.value || el.textContent))
    || [...document.querySelectorAll('#conclusion_review [type="submit"]')]
      .find((el) => /reward|claim|finish|conclude/i.test(el.value || el.textContent));
  // after End session on the watch, press Get rewards as soon as it appears
  setInterval(() => {
    if (Date.now() - GM_getValue('ending', 0) > 20000) return;
    const button = rewards();
    if (!button) return;
    GM_deleteValue('ending');
    button.click();
  }, 500);

  const quick = () => $('form[action$="/focus_sessions/quick_create"] button');
  // on the home page, find your own sprite by way of the Profile link
  function myAvatar() {
    const me = $('.btm-nav a[href^="/trainers/"]');
    const img = me && $('a[href="' + me.getAttribute('href') + '"] img[src*="trainer/mini"]');
    return $('[id^="mini_display_self_"] img') || img;
  }

  // Quick change: press Focumon's own Change button, copy its list, tap your pick
  let box = null, boxError = '', boxUntil = 0, tiles = [];
  function changeButton() {
    // by its tooltip, or else by the paw icon next to the binoculars
    let tip = $('[data-tip="Change" i], [title="Change" i], [aria-label="Change" i]');
    if (!tip) {
      const paw = [...document.querySelectorAll('path[d^="M240,108a28"]')]
        .map((p) => p.closest('a, button, label, [data-action*="click"]'))
        .find((el) => el && !el.closest('header, .btm-nav, .focumon-index-link, .grid-cols-7'));
      // or the link that opens a buddy list (the habit ones are a different list)
      tip = paw || $('a[href*="/focumons/select"]:not([href*="for=habit"])');
    }
    if (!tip) return null;
    return tip.matches('a, button') ? tip : tip.querySelector('a, button') || tip.closest('a, button') || tip;
  }
  const buddyTiles = () => [...document.querySelectorAll('a, button, label')]
    .filter((el) => el.querySelector('img[src*="/focumon/mini/"]') && !el.closest('#habits, header'));
  function tileInfo(el, i) {
    const bits = [...el.querySelectorAll('*')].filter((n) => !n.children.length).map((n) => n.textContent.trim());
    const numbers = bits.filter((t) => /^\d+$/.test(t));
    const words = bits.filter((t) => /^[A-Za-z]{3,}$/.test(t) && !/^lv$/i.test(t));
    return {
      id: String(i),
      type: words[0] || '',
      lv: numbers.length ? Number(numbers[0]) : '',
      fav: [...el.querySelectorAll('path')].some((p) => (p.getAttribute('d') || '').startsWith('M240,94')),
      img: el.querySelector('img[src*="/focumon/mini/"]').src,
    };
  }
  function share(list, error) {
    box = list;
    boxError = error;
    boxUntil = Date.now() + 15000;
  }
  function openChange() {
    const button = changeButton();
    if (!button) return share([], 'Laptop cannot find Change. Use Copy buddy list info');
    const before = new Set(buddyTiles());
    let tries = 0;
    button.click();
    (function wait() {
      let found = buddyTiles().filter((el) => !before.has(el));
      // the list may already have been open on the laptop
      if (!found.length && tries > 5) found = buddyTiles().filter((el) => el.closest('#focumon_select_tag, dialog'));
      if (found.length) {
        tiles = found;
        return share(found.map(tileInfo), '');
      }
      if (++tries > 20) return share([], 'The list did not open on the laptop');
      setTimeout(wait, 300);
    })();
  }
  function closeChange() {
    const cancel = [...document.querySelectorAll('#focumon_select_tag *, dialog *')]
      .find((el) => !el.children.length && /^cancel$/i.test(el.textContent.trim()));
    if (cancel) cancel.click();
  }

  // The "My Focus Buddy" card on the home page: sprite, level and an EXP bar
  function focusBuddy() {
    let card = [...document.querySelectorAll('[data-tip="My Focus Buddy" i]')]
      .find((el) => el.querySelector('img[src*="/focumon/mini/"]'));
    for (const img of document.querySelectorAll('#daily_logs_home_view img[src*="/focumon/mini/"]')) {
      if (card) break;
      let el = img.parentElement;
      for (let up = 0; el && up < 4 && !el.closest('#habits'); up++, el = el.parentElement) {
        if (/EXP\s*\d+\s*\//i.test(el.textContent)) { card = el; break; }
      }
    }
    if (!card) return null;
    const level = /LV\.?\s*(\d+)/i.exec(card.textContent);
    return { img: card.querySelector('img[src*="/focumon/mini/"]').src, lv: level ? level[1] : '' };
  }

  // In a session: what Focumon shows. Before one: your focus buddy.
  function myBuddies() {
    const live = buddies();
    if (live.length) {
      const last = JSON.stringify({ img: live[0].img, lv: live[0].lv });
      if (GM_getValue('picked', '') !== last) GM_setValue('picked', last);
      return live;
    }
    const mine = focusBuddy();
    if (mine) return [mine];
    const last = GM_getValue('picked', '');
    return quick() && last ? [JSON.parse(last)] : [];
  }

  function readState() {
    const stack = [...document.querySelectorAll('#stack_items > [id^="stack_item_"]')].map((el) => ({
      id: el.id.replace('stack_item_', ''),
      name: text(el.querySelector('.text-lg > p')),
    }));
    const avatar = myAvatar();
    const meta = $('#logo-timer-status-text');
    return {
      stack: stack.slice(0, 30),
      current: currentTask(),
      timer: text($('[data-logo-timer-target="body"]')),
      status: meta ? meta.content : '',
      toggle: text($('form[action$="/toggle_state"] button p')),
      avatar: avatar ? avatar.src : '',
      buddies: myBuddies(),
      canStart: !!quick(),
      canEnd: !!flag(),
      rewards: !!rewards(),
      canChange: !!changeButton() || !!quick(),   // never just vanish; say why instead
      box: Date.now() < boxUntil ? box : undefined,
      boxError: Date.now() < boxUntil ? boxError : undefined,
    };
  }

  function run(command) {
    let target = null;
    if (command.action === 'box') return openChange();
    if (command.action === 'unbox') return closeChange();
    if (command.action === 'pick') {
      const tile = tiles[Number(command.id)];
      if (tile && tile.isConnected) {
        // remember it, so the watch can show it before a session starts
        const info = tileInfo(tile, 0);
        GM_setValue('picked', JSON.stringify({ img: info.img, lv: info.lv }));
        tile.click();
      }
      return;
    }
    if (command.action === 'quick') {
      GM_deleteValue('current'); // a quick start is a blank session
      target = quick();
    }
    else if (command.action === 'finish') {
      target = flag();
      if (target) GM_setValue('ending', Date.now());
    }
    else if (command.action === 'rewards') target = rewards();
    else if (command.action === 'toggle') target = $('form[action$="/toggle_state"] button');
    else if (/^\d+$/.test(command.id) && (command.action === 'start' || command.action === 'mark_as_completed')) {
      target = $('a[href$="/stack_items/' + command.id + '/' + command.action + '"]');
    }
    if (target) target.click();
  }

  function url() { return GM_getValue('url', ''); }

  // small label on the Focumon page, so you can see what the remote is doing
  function note(message) {
    let tag = document.getElementById('watch-remote-note');
    if (!tag) {
      if (!document.body) return;
      tag = document.createElement('div');
      tag.id = 'watch-remote-note';
      tag.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:99999;padding:4px 10px;border-radius:99px;'
        + 'background:#2c282a;color:#fff;font:12px sans-serif;pointer-events:none';
      document.body.appendChild(tag);
    }
    const next = 'Watch 2.9: ' + message;
    if (tag.textContent !== next) tag.textContent = next;
  }

  // "Time's up!" alerts through the ntfy app. ntfy.sh holds them until they are due,
  // so they arrive even if this page is asleep by then. Task names are never sent.
  const channel = () => GM_getValue('ntfy', '');
  function ntfy(method, path, delay) {
    const headers = { Priority: '5', Title: 'Focus timer' };
    if (delay) headers.Delay = delay + 's';
    const failed = () => GM_setValue('alarmError', Date.now());
    GM_xmlhttpRequest({
      method: method,
      anonymous: true,
      url: 'https://ntfy.sh/' + channel() + path,
      headers: method === 'POST' ? headers : {},
      data: method === 'POST' ? "Time's up!" : null,
      onload: (res) => { if (method === 'POST' && res.status >= 300) failed(); },
      onerror: failed,
      ontimeout: failed,
    });
  }
  const cancelAlarm = (alarm) => (alarm.ids || []).forEach((id) => ntfy('DELETE', '/' + id));
  function scheduleAlarm(alarm, ms) {
    const now = Date.now();
    // one buzz unless you ask for more: dismissing a notification cannot cancel the later ones
    alarm.ids = Array.from({ length: GM_getValue('buzzes', 1) }, (_, i) => 't' + now + '-' + i);
    alarm.ids.forEach((id, i) => ntfy('POST', '/' + id, Math.max(10, Math.round(ms / 1000)) + i * 60));
    alarm.endsAt = now + ms;
  }

  // When Focumon's own alarm is due (0 if the page has none)
  function focumonAlarmEnd() {
    const meta = (name) => {
      const el = $('meta#logo-timer-' + name);
      return el ? Number(el.content) : 0;
    };
    const set = meta('alarm-set-at-ms'), length = meta('alarm-duration-seconds');
    return set && length ? set + length * 1000 : 0;
  }
  // Otherwise the block's "Time estimate" (hours:minutes) less time spent, or "(15 min)" in its name
  function blockMs(id) {
    const block = document.getElementById('stack_item_' + id);
    const read = (tip) => {
      const found = block && /(\d+):(\d+)/.exec(text(block.querySelector('[data-tip="' + tip + '"]')));
      return found ? (Number(found[1]) * 60 + Number(found[2])) * 60000 : 0;
    };
    const estimate = read('Time estimate');
    if (estimate) return Math.max(0, estimate - read('Time spent'));
    const named = block && /(\d+)\s*min/i.exec(block.textContent);
    return named ? Number(named[1]) * 60000 : 0;
  }

  // Finishing, switching or ending cancels; a break pauses the countdown.
  function syncAlarm(s) {
    if (!channel()) return;
    let alarm = JSON.parse(GM_getValue('alarm', 'null'));
    const drop = () => {
      if (alarm) cancelAlarm(alarm);
      GM_deleteValue('alarm');
      alarm = null;
    };
    if (s.rewards) return drop();
    if (alarm && alarm.task && s.current !== alarm.task) {
      GM_setValue('alarmIgnore', alarm.focumon || 0); // that timer belonged to the task you left
      drop();
    }
    const save = () => { if (alarm) GM_setValue('alarm', JSON.stringify(alarm)); };
    if (!!s.toggle && !/take a break/i.test(s.toggle)) {
      if (alarm && alarm.endsAt) {
        alarm.left = Math.max(0, alarm.endsAt - Date.now());
        alarm.endsAt = 0;
        cancelAlarm(alarm);
      }
      return save();
    }
    const due = focumonAlarmEnd();
    if (due > Date.now() + 5000 && due !== GM_getValue('alarmIgnore', 0)) {
      if (!alarm || !alarm.endsAt || Math.abs(alarm.endsAt - due) > 15000) {
        drop();
        alarm = { task: s.current, focumon: due };
        scheduleAlarm(alarm, due - Date.now());
      }
    } else if (!alarm && s.current) {
      const ms = blockMs(s.current);
      if (ms) {
        alarm = { task: s.current };
        scheduleAlarm(alarm, ms);
      }
    } else if (alarm && !alarm.endsAt && alarm.left > 0) {
      scheduleAlarm(alarm, alarm.left);
    }
    save();
  }
  function alarmNote() {
    if (!channel()) return '';
    if (Date.now() - GM_getValue('alarmError', 0) < 60000) return ', alert FAILED';
    const alarm = JSON.parse(GM_getValue('alarm', 'null'));
    const left = alarm && alarm.endsAt - Date.now();
    return left > 0 ? ', alert in ' + Math.ceil(left / 60000) + ' min' : ', no alert set';
  }

  let busy = false;
  // Each reply starts the next request, so a background tab is not slowed down
  function loop() {
    if (busy) return;
    if (!url()) return note('no link saved (Tampermonkey menu > Set watch remote URL)');
    // Narrow (phone) screens hide My Stack, so ask Focumon to load it anyway
    const frame = $('turbo-frame#my_stack[loading="lazy"]');
    if (frame) frame.setAttribute('loading', 'eager');
    // Pages with nothing to show or press stay silent, so they cannot overwrite the good one
    if (!($('#stack_items') || quick() || flag() || rewards())) {
      note('idle on this page. Open Focumon home or your session');
      return void setTimeout(loop, 3000);
    }
    let state;
    try {
      state = readState();
    } catch (err) {
      note('could not read this page: ' + err.message);
      return void setTimeout(loop, 5000);
    }
    syncAlarm(state);
    busy = true;
    const retry = (why) => { busy = false; note(why); setTimeout(loop, 5000); };
    GM_xmlhttpRequest({
      method: 'POST',
      anonymous: true,   // no Google cookies, so multiple accounts don't matter
      url: url(),
      headers: { 'Content-Type': 'text/plain' },
      data: JSON.stringify(state),
      timeout: 20000,
      onload: (res) => {
        let reply;
        try { reply = JSON.parse(res.responseText); } catch (err) {
          return retry('Google did not accept it (code ' + res.status + '). Check the /exec link');
        }
        busy = false;
        note('connected' + alarmNote());
        if (reply.command) run(reply.command);
        loop();
      },
      onerror: () => retry('cannot reach Google (allow it if Tampermonkey asks)'),
      ontimeout: () => retry('Google is slow, trying again'),
    });
  }

  function askUrl() {
    const value = (window.prompt('Paste the watch remote web app URL (ends in /exec):', url()) || '').trim();
    if (value) { GM_setValue('url', value); loop(); }
  }

  GM_registerMenuCommand('Set watch remote URL', askUrl);
  GM_registerMenuCommand("Set time's-up channel", () => {
    const value = window.prompt('ntfy channel name (leave empty to turn alerts off):', channel());
    if (value !== null) GM_setValue('ntfy', value.trim().replace(/[^\w-]/g, ''));
  });
  GM_registerMenuCommand("Set number of time's-up buzzes", () => {
    const value = window.prompt('How many buzzes, a minute apart? (1 to 5)', GM_getValue('buzzes', 1));
    if (value !== null) GM_setValue('buzzes', Math.min(5, Math.max(1, parseInt(value, 10) || 1)));
  });
  GM_registerMenuCommand("Send test time's-up", () => (channel() ? ntfy('POST', '', 0) : note('set a channel first')));
  // if the buddy list still won't show, this copies just that part of the page
  GM_registerMenuCommand('Copy buddy list info', () => {
    const parts = [...document.querySelectorAll('#daily_logs_home_view, #focumon_select_tag, dialog')]
      .map((el) => el.outerHTML).join('\n')
      .replace(/(authenticity_token" value=")[^"]*/g, '$1')
      .replace(/( d="[^"]{12})[^"]*/g, '$1');
    GM_setClipboard(parts);
    note('copied. Paste it into the chat');
  });
  GM_registerMenuCommand('Turn watch remote off', () => GM_deleteValue('url'));
  loop();
})();
