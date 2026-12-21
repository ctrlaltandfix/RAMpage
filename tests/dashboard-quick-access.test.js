'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require(process.env.RAMPAGE_JSDOM_MODULE || 'jsdom');

const src = path.join(process.env.RAMPAGE_APP_ROOT, 'src');
const read = file => fs.readFileSync(path.join(src, file), 'utf8');
const tick = () => new Promise(resolve => setImmediate(resolve));

async function boot(t, { overlay = false, games = [], api = {} } = {}) {
  const dom = new JSDOM(read('renderer/index.html'), {
    url: 'https://rampage.test/' + (overlay ? '#overlay' : ''), runScripts: 'outside-only',
  });
  t.after(() => dom.window.close());
  const w = dom.window;
  const events = {};
  const library = { games, settings: { bgMotion: false, introAnimation: false } };
  w.rampage = new Proxy({ info: async () => ({}), getLibrary: async () => library, ...api }, {
    get(target, name) {
      if (name in target) return target[name];
      if (name.startsWith('on')) return callback => { events[name] = callback; };
      return () => {};
    },
  });
  w.matchMedia = () => ({ matches: true });
  w.requestAnimationFrame = () => 0;
  w.HTMLElement.prototype.scrollIntoView = () => {};
  w.HTMLElement.prototype.scrollTo = () => {};
  w.eval(read('platforms.js'));
  w.eval(read('renderer/app.js'));
  await tick();
  const doc = w.document;
  const find = selector => doc.querySelector(selector);
  const key = (key, opts = {}) => w.dispatchEvent(new w.KeyboardEvent('keydown', {key, bubbles: true, ...opts}));
  return { doc, find, key, events, library };
}

test('collection tiles count visible games and open the matching library filter', async t => {
  const {find} = await boot(t, {games: [
    {id:'a', name:'First', favorite:true}, {id:'b', name:'Second'}, {id:'c', name:'Hidden', hidden:true, favorite:true},
  ]});
  assert.equal(find('.collection-tile[data-see="all"] small').textContent, '2 games');
  assert.equal(find('.collection-tile[data-see="favorites"] small').textContent, '1 game');
  find('.collection-tile[data-see="favorites"]').click();
  assert.equal(find('#lib-title').textContent, 'Favourites');
  assert.equal(find('#view-library').hidden, false);
});

test('toolbar owns input, preserves the action across updates, and returns focus', async t => {
  const {doc, find, key, events, library} = await boot(t);
  assert.ok(find('#view-home .empty'));
  const opener = find('#desktop [data-quick-access]');
  opener.focus();
  opener.click();
  assert.equal(doc.activeElement.dataset.qa, 'resume');
  key('Tab');
  assert.equal(doc.activeElement.dataset.qa, 'enter-bp');
  events.onLibrary(library);
  assert.equal(doc.activeElement.dataset.qa, 'enter-bp');
  key('Home', {repeat:true});
  assert.equal(doc.activeElement.dataset.qa, 'enter-bp');
  key('Escape');
  assert.equal(doc.activeElement, opener);
  key('Home');
  key('Tab');
  key('Enter');
  assert.equal(find('#bigpicture').hidden, false);
  find('#bigpicture [data-quick-access]').click();
  assert.equal(doc.activeElement.dataset.qa, 'resume');
});

test('floating toolbar becomes ready after subscriptions, keeps confirmation, and retries failed actions', async t => {
  let ready = 0, attempts = 0, powerCalls = 0;
  const {doc, find, events, library, key} = await boot(t, {overlay:true, api:{
    quickAccessReady() { ready++; },
    disconnectPad: async () => { attempts++; throw new Error('Controller unavailable'); },
    power: async () => { powerCalls++; return {ok:true}; },
  }});
  assert.equal(ready, 1);
  assert.equal(find('#qa').hidden, true);
  events.onQuickAccess();
  assert.equal(doc.activeElement.dataset.qa, 'resume');
  find('[data-qa="pad-off"]').click();
  await tick();
  assert.match(find('.qa-hint').textContent, /Controller unavailable/);
  events.onLibrary(library);
  events.onQuickAccessKey('activate');
  await tick();
  assert.equal(attempts, 2);
  find('[data-qa="sleep"]').click();
  assert.equal(doc.activeElement.dataset.qa, 'sleep');
  events.onLibrary(library);
  assert.match(doc.activeElement.textContent, /Are you sure/);
  key('Enter', {repeat:true});
  assert.equal(powerCalls, 0);
  events.onQuickAccessHidden();
  events.onQuickAccess();
  assert.equal(doc.activeElement.dataset.qa, 'resume');
  assert.equal(find('#qa .confirm'), null);
});
