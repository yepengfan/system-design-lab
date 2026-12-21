// Checks in a real browser what the three pages claim about the patterns.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {after, before, test} from 'node:test';
import {setTimeout as sleep} from 'node:timers/promises';
import {chromium} from 'playwright';

const base = process.env.LAB_URL ?? 'http://127.0.0.1:8769';
const reports = process.env.REPORTS ?? '/reports';
let browser;

before(async () => {
  await mkdir(reports, {recursive: true});
  browser = await chromium.launch();
});
after(() => browser?.close());

// Opens a page and records its requests to the server, except the ones that load the page.
async function open(t, path, {width = 1440, height = 900, ...options} = {}) {
  const context = await browser.newContext({viewport: {width, height}, ...options});
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  const requests = [];
  const errors = [];
  page.on('request', request => {
    const name = new URL(request.url()).pathname;
    if (name.startsWith('/api/')) requests.push({name, at: performance.now(), request});
  });
  page.on('pageerror', error => errors.push(error.message));
  t.after(async () => {
    await page.screenshot({path: `${reports}/${t.name.replaceAll(/\W+/g, '-')}.png`});
    await context.close();
    assert.deepEqual(errors, []);
  });
  await page.goto(base + path);
  const sent = name => requests.filter(request => request.name === name);
  const panel = id => ({
    knows: state => page.locator(`#${id} .client b`, {hasText: new RegExp(`^${state}$`)}).waitFor(),
    known: () => page.locator(`#${id} .client b`).textContent(),
    text: name => page.locator(`#${id} .${name}`).textContent(),
    label: text => page.locator(`#${id} svg text`, {hasText: text}).first().waitFor()
  });
  const change = () => page.locator('#change').click();
  const setInterval = seconds => page.locator('#interval').fill(String(seconds));
  const nextAsk = async () => {
    await page.waitForResponse(response => response.url().includes('/api/state'));
    await sleep(50);
  };
  return {page, sent, push: panel('push'), polling: panel('polling'), change, setInterval, nextAsk};
}

const seconds = text => parseFloat(text) / (text.includes('ms') ? 1000 : 1);

test('push arrives without a new request', async t => {
  const {sent, push, change, page} = await open(t, '/server-push');
  await push.knows('A');
  await push.label('subscribe, only once');
  await push.label('connection stays open');
  const before = sent('/api/events').length;
  for (const state of ['B', 'C']) {
    await change();
    await push.knows(state);
    await push.label(`push ${state}`);
    await sleep(900);
  }
  assert.equal(before, 1);
  assert.equal(sent('/api/events').length, 1);
  assert.equal(sent('/api/state').length, 0);
  assert.equal(await push.text('requests'), '1');
  assert.equal(await push.text('seen'), '2 of 2');
  assert.ok(seconds(await push.text('delay')) < 0.5);
  assert.match(await page.locator('#cost').textContent(), /^1 connection open for \d+ s$/);
});

test('polling waits for the next ask', async t => {
  const {sent, polling, change, nextAsk, page} = await open(t, '/polling');
  await polling.knows('A');
  await nextAsk();
  const asks = sent('/api/state').length;
  const changedAt = performance.now();
  await change();
  await polling.label('the change waits for the next ask');
  assert.equal(await polling.known(), 'A');
  assert.equal(sent('/api/state').length, asks);
  await polling.knows('B');
  const learning = sent('/api/state');
  assert.equal(learning.length, asks + 1);
  const waited = (learning.at(-1).at - changedAt) / 1000;
  assert.ok(waited > 2, `Waited only ${waited} s`);
  assert.ok(Math.abs(seconds(await polling.text('delay')) - waited) < 0.3);
  assert.equal(sent('/api/events').length, 0);
  assert.equal(await page.locator('#cut').count(), 0);
});

test('the interval sets the delay and the request count', async t => {
  const {sent, polling, change, setInterval, nextAsk} = await open(t, '/polling');
  const measured = {};
  for (const [interval, state] of [[0.5, 'B'], [4, 'C']]) {
    await setInterval(interval);
    await nextAsk();
    const asks = sent('/api/state').length;
    await change();
    await polling.knows(state);
    const delay = seconds(await polling.text('delay'));
    await sleep(6000);
    measured[interval] = {delay, asks: sent('/api/state').length - asks};
    assert.equal(await polling.text('requests'), String(sent('/api/state').length));
  }
  t.diagnostic(JSON.stringify(measured));
  assert.ok(measured[0.5].delay <= 0.7);
  assert.ok(measured[4].delay > 3 && measured[4].delay <= 4.2);
  assert.ok(measured[0.5].asks >= 10);
  assert.ok(measured[4].asks <= 3);
});

test('after a cut push sees every change and polling only the latest', async t => {
  const {page, sent, push, polling, change, setInterval} = await open(t, '/');
  await setInterval(1);
  await change();
  await push.knows('B');
  await polling.knows('B');
  await page.locator('#cut').click();
  await push.label('connection cut');
  for (let count = 0; count < 3; count++) {
    await change();
    await sleep(700);
  }
  assert.equal(await push.known(), 'B');
  assert.equal(await polling.known(), 'B');
  await push.knows('E');
  await polling.knows('E');
  assert.equal(await push.text('seen'), '4 of 4');
  assert.equal(await polling.text('seen'), '2 of 4');
  await push.label('C, D, E');
  assert.equal(await page.locator('#push svg text', {hasText: 'waits'}).count(), 0);
  await polling.label('missed C, D');
  assert.equal(await page.locator('#push .mark.missed').count(), 0);
  assert.equal(await page.locator('#polling .mark.missed').count(), 2);
  const headers = await sent('/api/events').at(-1).request.allHeaders();
  assert.equal(headers['last-event-id'], '1');
  const story = await page.locator('#story').textContent();
  assert.match(story, /sent C, D, E\..*never saw C, D\./);
});

test('works from the keyboard and with reduced motion', async t => {
  const {page, push} = await open(t, '/', {reducedMotion: 'reduce', colorScheme: 'dark'});
  await push.knows('A');
  await page.locator('#change').focus();
  await page.keyboard.press('Enter');
  await push.knows('B');
  await page.locator('#interval').focus();
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.locator('output').textContent(), '3.5 s');
  assert.equal(await page.evaluate(() => document.getAnimations().length), 0);
  await page.getByRole('link', {name: 'See how Polling works'}).click();
  await page.getByRole('heading', {level: 1, name: 'Polling'}).waitFor();
  await page.getByRole('link', {name: 'Back to the comparison'}).click();
  await page.getByRole('heading', {level: 1, name: /How does the client find out/}).waitFor();
});

// Pairs of diagram labels that cover each other, and labels cut off at the side.
function labelProblems() {
  const problems = [];
  for (const svg of document.querySelectorAll('.live svg')) {
    const frame = svg.getBoundingClientRect();
    const labels = [...svg.querySelectorAll('text')]
      .filter(node => node.textContent && node.getAttribute('visibility') !== 'hidden')
      .map(node => ({text: node.textContent, box: node.getBoundingClientRect()}))
      .filter(({box}) => box.bottom > frame.top && box.top < frame.bottom);
    labels.forEach(({text, box}, index) => {
      if (box.left < frame.left - 1 || box.right > frame.right + 1) problems.push(`cut off: ${text}`);
      for (const other of labels.slice(index + 1)) {
        const across = Math.min(box.right, other.box.right) - Math.max(box.left, other.box.left);
        const down = Math.min(box.bottom, other.box.bottom) - Math.max(box.top, other.box.top);
        if (across > 1 && down > 5) problems.push(`overlap: ${text} / ${other.text}`);
      }
    });
  }
  return problems;
}

for (const path of ['/', '/server-push', '/polling']) {
  for (const [width, height] of [[1440, 900], [1100, 800], [390, 844]]) {
    test(`labels stay readable on ${path} at ${width}`, async t => {
      const {page, change} = await open(t, path, {width, height});
      const check = async () => assert.deepEqual(await page.evaluate(labelProblems), []);
      await sleep(3500);
      await check();
      const size = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight]);
      assert.ok(size[0] <= width, `Page is ${size[0]} wide`);
      if (width > 390) assert.ok(size[1] <= height, `Page is ${size[1]} high`);
      if (path !== '/polling') {
        await page.locator('#cut').click();
        for (let count = 0; count < 4; count++) {
          await change();
          await sleep(800);
        }
        await sleep(5500);
        await check();
      }
      for (let count = 0; count < 15; count++) {
        await change();
        await sleep(80);
      }
      await sleep(3500);
      await check();
    });
  }
}
