import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {After, Before, Given, Then, When, setDefaultTimeout} from '@cucumber/cucumber';
import {chromium} from 'playwright';
import {openRelay} from './network.js';

const boardUrl = process.env.BOARD_URL ?? 'http://app:8080';
const heldText = 'Review the design';
const firstText = 'Alice saved this';
const secondText = 'Bob edited during the outage';
const maxWait = 5000;
setDefaultTimeout(20_000);

function logFrames(page, list) {
  page.on('websocket', socket => {
    for (const [event, direction] of [['framesent', 'out'], ['framereceived', 'in']]) {
      socket.on(event, ({payload}) => {
        const message = JSON.parse(payload.toString());
        if (direction === 'out' && message.type === 'join') delete message.participantKey;
        list.push({time: Date.now(), direction, ...message});
      });
    }
  });
}

async function observed(find, timeout = maxWait) {
  const expires = performance.now() + timeout;
  do {
    const result = find();
    if (result) return result;
    await delay(20);
  } while (performance.now() < expires);
  assert.fail('Expected browser or network observation within the test window.');
}

function connected(page) {
  return page.locator('#connection[data-state="Connected"]').waitFor();
}

function note(page, name) {
  return page.getByRole('article', {name, exact: true});
}

async function enter(page, name, url, create) {
  await page.goto(url);
  await page.getByLabel('Display name').fill(name);
  await page.getByRole('button', {name: create ? 'Create room' : /^Join room/}).click();
  await connected(page);
}

async function addNote(page, text) {
  await page.getByLabel('Note text').fill(text);
  await page.getByRole('button', {name: /Add note/}).click();
}

Before(async function ({pickle}) {
  this.key = pickle.tags[0].name.slice(1);
  this.frames = {};
  this.pages = {};
  this.errors = [];
  this.relay = await openRelay(boardUrl);
  this.browser = await chromium.launch();
  for (const name of ['Alice', 'Bob', 'Charlie']) {
    const context = await this.browser.newContext({viewport: {width: 1320, height: 900}});
    const page = this.pages[name] = await context.newPage();
    this.frames[name] = [];
    page.setDefaultTimeout(maxWait);
    logFrames(page, this.frames[name]);
    page.on('pageerror', error => this.errors.push(`${name}: ${error.message}`));
  }
});

After(async function ({result}) {
  try {
    await writeFile(`.reports/${this.key}-frames.json`, JSON.stringify({
      frames: this.frames, network: this.relay?.evidence, browserErrors: this.errors,
      observations: this.observations
    }, null, 2));
    if (result.status !== 'PASSED' || this.errors.length) {
      await Promise.all(Object.entries(this.pages).map(([name, page]) =>
        page.screenshot({path: `.reports/${this.key}-${name}.png`, fullPage: true}).catch(console.error)
      ));
    }
    assert.deepEqual(this.errors, [], 'Browser exceptions');
  } finally {
    await this.browser?.close();
    await this.relay?.close();
  }
});

Given('Alice and Bob share a new room and Charlie has a separate room', async function () {
  const {Alice, Bob, Charlie} = this.pages;
  await enter(Alice, 'Alice', this.relay.url, true);
  const invite = new URL(await Alice.getByRole('link', {name: /Open participant tab/}).getAttribute('href'));
  this.room = invite.searchParams.get('room');
  await Promise.all([
    enter(Bob, 'Bob', new URL(invite.pathname + invite.search, boardUrl).href, false),
    enter(Charlie, 'Charlie', boardUrl, true)
  ]);
  this.otherRoom = new URL(Charlie.url()).searchParams.get('room');
  assert.notEqual(this.room, this.otherRoom);
  await addNote(Charlie, 'Private to Charlie');
  await note(Charlie, 'Private to Charlie').waitFor();
  await Alice.getByText('Bob', {exact: true}).waitFor();
  await Bob.getByText('Alice', {exact: true}).waitFor();
  await Alice.locator('#trace li[data-type="join"] summary').click();
  const joinDetails = await Alice.locator('#trace li[data-type="join"] pre').textContent();
  assert.equal(Object.hasOwn(JSON.parse(joinDetails).message, 'participantKey'), false);
});

When('Alice adds a sticky note and starts dragging it', async function () {
  const {Alice, Bob} = this.pages;
  await addNote(Alice, heldText);
  await note(Bob, heldText).waitFor();
  const handle = Alice.getByRole('button', {name: `Move note: ${heldText}`});
  const box = await handle.boundingBox();
  this.noteId = await note(Alice, heldText).getAttribute('data-note-id');
  this.initial = await note(Bob, heldText).evaluate(element => ({left: element.style.left, top: element.style.top}));
  await Alice.mouse.move(box.x + 9, box.y + 10);
  await Alice.mouse.down();
  await Alice.mouse.move(box.x + 138, box.y + 105, {steps: 8});
});

Then("Bob sees Alice's named cursor and the preview before Alice drops it", async function () {
  const {Bob} = this.pages;
  await Bob.locator('.remote-cursor', {hasText: 'Alice'}).waitFor();
  await Bob.locator(`.preview[data-note-id="${this.noteId}"]`).waitFor();
  assert.equal(await Bob.locator('#revision').textContent(), 'Rev 1');
  const preview = this.frames.Bob.find(frame => frame.direction === 'in' && frame.type === 'preview');
  const outgoing = this.frames.Alice.find(frame => frame.direction === 'out' && frame.type === 'preview');
  assert.equal(preview.opId, outgoing.opId);
  assert.equal(preview.noteId, this.noteId);
  assert.equal(this.frames.Alice.some(frame => frame.type === 'commit' && frame.opId === preview.opId), false);
  this.moveId = preview.opId;
  this.observations = {firstPreviewFrameDeltaMs: preview.time - outgoing.time};
});

When('Alice drops and then deletes the note', async function () {
  const {Alice, Bob} = this.pages;
  await Alice.mouse.up();
  await Bob.waitForFunction(id => document.querySelector(`#revision`).textContent === 'Rev 2'
    && !document.querySelector(`.preview[data-note-id="${id}"]`), this.noteId);
  this.final = await note(Bob, heldText).evaluate(element => ({left: element.style.left, top: element.style.top}));
  await Alice.getByRole('button', {name: `Delete note: ${heldText}`}).click();
});

Then('Bob sees the committed position and deletion without refreshing', async function () {
  const {Alice, Bob} = this.pages;
  assert.notDeepEqual(this.final, this.initial);
  await note(Bob, heldText).waitFor({state: 'detached'});
  assert.equal(await Bob.locator('#revision').textContent(), 'Rev 3');
  const sent = this.frames.Alice.filter(frame => frame.direction === 'out' && frame.type === 'commit' && frame.opId === this.moveId);
  assert.equal(sent.length, 1);
  const received = this.frames.Bob.find(frame => frame.direction === 'in' && frame.type === 'board' && frame.opId === this.moveId);
  const moved = received.notes.find(item => item.id === this.noteId);
  assert.equal(moved.x, sent[0].x);
  assert.equal(moved.y, sent[0].y);
  const ack = await observed(() => this.frames.Alice.find(frame => frame.direction === 'in' && frame.type === 'ack' && frame.opId === this.moveId));
  assert.equal(ack.revision, 2);
  assert.equal(ack.duplicate, false);
  const correlated = Alice.locator(`#trace li[data-opid="${this.moveId}"]`);
  assert.deepEqual(await correlated.evaluateAll(rows => rows.map(row => row.dataset.type)), ['ack', 'board', 'commit', 'preview']);
  const detail = correlated.filter({hasText: 'Acknowledgement'});
  await detail.locator('summary').click();
  const payload = JSON.parse(await detail.locator('pre').textContent());
  assert.equal(payload.observedRevision, 2);
  assert.equal(payload.message.opId, this.moveId);
  assert.equal(payload.connection, 'Connected');
  assert.ok(Number.isFinite(Date.parse(payload.time)));
  this.observations.moveCommitToRemoteFrameMs = received.time - sent[0].time;
  this.observations.moveCommitToAckFrameMs = ack.time - sent[0].time;
});

When('Alice adds a note and loses the connection before its acknowledgement arrives', async function () {
  const {Alice, Bob} = this.pages;
  this.relay.cutAfterAcknowledgement();
  await addNote(Alice, firstText);
  await Alice.locator('#connection[data-state="Reconnecting"]').waitFor();
  await note(Bob, firstText).waitFor();
  await observed(() => this.relay.evidence.some(event => event.event === 'upgrade-blocked'));
  this.dropped = this.relay.evidence.find(event => event.event === 'ack-dropped').message;
  assert.equal(this.dropped.duplicate, false);
  assert.equal(this.dropped.revision, 1);
  assert.equal(this.frames.Alice.some(frame => frame.type === 'ack' && frame.opId === this.dropped.opId), false);
  assert.equal(await Alice.getByRole('button', {name: /Add note/}).isDisabled(), true);
});

When('Bob adds a note while Alice is disconnected', async function () {
  const {Alice, Bob} = this.pages;
  await addNote(Bob, secondText);
  await note(Bob, secondText).waitFor();
  assert.equal(await Bob.locator('#revision').textContent(), 'Rev 2');
  assert.equal(await note(Alice, secondText).count(), 0);
});

Then('Alice reconnects to the latest board with exactly one copy of each note', async function () {
  const {Alice, Bob} = this.pages;
  this.relay.restore();
  await connected(Alice);
  await note(Alice, secondText).waitFor();
  for (const page of [Alice, Bob]) {
    assert.equal(await note(page, firstText).count(), 1);
    assert.equal(await note(page, secondText).count(), 1);
    assert.equal(await page.locator('#revision').textContent(), 'Rev 2');
  }
  const frames = this.frames.Alice;
  const duplicate = await observed(() => frames.find(frame => frame.type === 'ack' && frame.opId === this.dropped.opId));
  assert.equal(duplicate.duplicate, true);
  assert.equal(duplicate.revision, 1);
  const joins = frames.filter(frame => frame.type === 'join');
  assert.equal(joins.length, 2);
  assert.equal(joins[1].roomId, joins[0].roomId);
  const snapshots = frames.filter(frame => frame.type === 'snapshot');
  assert.deepEqual(snapshots.map(frame => frame.revision), [0, 2]);
  assert.equal(snapshots[1].selfId, snapshots[0].selfId);
  const retries = frames.filter(frame => frame.type === 'commit' && frame.opId === this.dropped.opId);
  assert.equal(retries.length, 2);
  assert.equal(retries[1].noteId, retries[0].noteId);
  assert.ok(frames.indexOf(retries[1]) > frames.indexOf(snapshots[1]));
  assert.equal(this.frames.Bob.filter(frame => frame.type === 'board' && frame.opId === this.dropped.opId).length, 1);
  this.observations = {afterRecoveryRevision: snapshots[1].revision, receiptRevision: duplicate.revision};
});

Then('Charlie sees only his own room throughout', async function () {
  const {Charlie} = this.pages;
  assert.equal(await Charlie.locator('#people-count').textContent(), '1 online');
  assert.equal(await Charlie.locator('.sticky').count(), 1);
  assert.equal(await note(Charlie, 'Private to Charlie').count(), 1);
  assert.equal(await Charlie.locator('#revision').textContent(), 'Rev 1');
  const charlieFrames = this.frames.Charlie.filter(frame => frame.direction === 'in');
  assert.deepEqual(charlieFrames.map(frame => frame.type), ['snapshot', 'board', 'ack']);
  assert.ok(charlieFrames.every(frame => frame.roomId === this.otherRoom));
  for (const participant of ['Alice', 'Bob']) {
    const received = this.frames[participant].filter(frame => frame.direction === 'in');
    assert.ok(received.every(frame => frame.roomId === this.room));
  }
});

When('Alice reconnects after her room becomes unavailable', function () {
  this.relay.restore({missingRoom: true});
});

Then('Alice sees the room error and can create a fresh board without carrying over the pending note', async function () {
  const {Alice} = this.pages;
  const error = Alice.getByRole('alert');
  await error.waitFor();
  assert.match(await error.textContent(), /That room could not be found/);
  assert.equal(await Alice.locator('#workspace').isHidden(), true);
  assert.equal(await Alice.locator('.sticky').count(), 0);
  assert.equal(new URL(Alice.url()).search, '');
  const create = Alice.getByRole('button', {name: 'Create room'});
  assert.equal(await create.isEnabled(), true);
  await create.click();
  await connected(Alice);
  assert.notEqual(new URL(Alice.url()).searchParams.get('room'), this.room);
  assert.equal(await Alice.locator('#revision').textContent(), 'Rev 0');
  assert.equal(await Alice.locator('.sticky').count(), 0);
  assert.equal(this.frames.Alice.filter(frame => frame.type === 'commit' && frame.opId === this.dropped.opId).length, 1);
});
