// ==UserScript==
// @name         Focumon Watch Remote (Mac side)
// @namespace    amioki
// @version      1.8
// @description  Shows your Focumon stack on your watch and runs the buttons you tap there
// @match        https://www.focumon.com/*
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_registerMenuCommand
// @connect      script.google.com
// @connect      script.googleusercontent.com
// ==/UserScript==

(function () {
  'use strict';

  const ACTION = /\/stack_items\/(\d+)\/(start|mark_as_completed)(?:\?|$)/;
  const $ = (s) => document.querySelector(s);
  const text = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');

  // remember which block was started, from the Mac or from the watch
  document.addEventListener('click', (e) => {
    const link = e.target.closest && e.target.closest('a[href]');
    const match = link && ACTION.exec(link.getAttribute('href'));
    if (!match) return;
    if (match[2] === 'start') GM_setValue('current', match[1]);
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
    .find((el) => /get\s+(your\s+)?rewards?/i.test(el.value || el.textContent));

  const quick = () => $('form[action$="/focus_sessions/quick_create"] button');
  // on the home page, find your own sprite by way of the Profile link
  function myAvatar() {
    const me = $('.btm-nav a[href^="/trainers/"]');
    const img = me && $('a[href="' + me.getAttribute('href') + '"] img[src*="trainer/mini"]');
    return $('[id^="mini_display_self_"] img') || img;
  }

  // your whole collection, read from the My Focumon page only when the watch asks
  let box = null, boxUntil = 0;
  const SHAPES = { 'M236.78': 'Triangle', 'M240,128': 'Diamond', 'M231.26': 'Pentagon' };
  function parseBox(html) {
    const page = new DOMParser().parseFromString(html, 'text/html');
    return [...page.querySelectorAll('a.group[href^="/focumons/"]')].map((card) => {
      const img = card.querySelector('img[src*="/focumon/"]');
      if (!img) return null;
      const paths = [...card.querySelectorAll('path')].map((p) => p.getAttribute('d') || '');
      const shape = Object.keys(SHAPES).find((k) => paths.some((d) => d.startsWith(k)));
      return {
        id: card.getAttribute('href').split('/').pop().split('-')[0],
        name: text(card.querySelector('p.line-clamp-1')),
        lv: Number((/LV\.\s*(\d+)/i.exec(card.textContent) || [])[1] || 0),
        type: text(card.querySelector('.absolute.top-0 > div')),
        rarity: text(card.querySelector('.absolute.top-1 > div')),
        shape: shape ? SHAPES[shape] : '',
        fav: paths.some((d) => d.startsWith('M240,94')),
        img: new URL(img.getAttribute('src'), 'https://www.focumon.com/').href,
      };
    }).filter(Boolean);
  }
  function loadBox() {
    fetch('/focumons', { credentials: 'same-origin' })
      .then((res) => res.text())
      .then((html) => { box = parseBox(html); boxUntil = Date.now() + 15000; })
      .catch(() => {});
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
      current: GM_getValue('current', ''),
      timer: text($('[data-logo-timer-target="body"]')),
      status: meta ? meta.content : '',
      toggle: text($('form[action$="/toggle_state"] button p')),
      avatar: avatar ? avatar.src : '',
      buddies: buddies(),
      canStart: !!quick(),
      canEnd: !!flag(),
      rewards: !!rewards(),
      box: Date.now() < boxUntil ? box : undefined,
    };
  }

  function run(command) {
    let target = null;
    if (command.action === 'box') return loadBox();
    if (command.action === 'quick') target = quick();
    else if (command.action === 'finish') target = flag();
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
    const next = 'Watch 1.8: ' + message;
    if (tag.textContent !== next) tag.textContent = next;
  }

  let busy = false;
  // Each reply starts the next request, so a background tab is not slowed down
  function loop() {
    if (busy) return;
    if (!url()) return note('no link saved (Tampermonkey menu > Set watch remote URL)');
    // Narrow (phone) screens hide My Stack, so ask Focumon to load it anyway
    const frame = $('turbo-frame#my_stack[loading="lazy"]');
    if (frame) frame.setAttribute('loading', 'eager');
    const useful = !!($('#stack_items') || quick());
    // other Focumon pages only check in when no home or session tab has lately
    if (useful) GM_setValue('useful', Date.now());
    else if (Date.now() - GM_getValue('useful', 0) < 12000) return void setTimeout(loop, 3000);
    let state;
    try {
      state = readState();
    } catch (err) {
      note('could not read this page: ' + err.message);
      return void setTimeout(loop, 5000);
    }
    if (!useful) state.status = 'Open Focumon home on laptop';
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
        note(useful ? 'connected' : 'connected. Open Focumon home or your session');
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
  GM_registerMenuCommand('Turn watch remote off', () => GM_deleteValue('url'));
  loop();
})();
