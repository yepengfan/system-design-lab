import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {openStore} from '../src/store.js';

test('the server orders conflicting moves and rejects a move after deletion', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  const room = randomUUID();
  const alice = randomUUID();
  const bob = randomUUID();
  const noteId = randomUUID();
  store.create(room);
  store.commit(room, alice, {opId: randomUUID(), action: 'create', noteId, text: 'A note', color: 'mint', x: 10, y: 12});
  store.commit(room, alice, {opId: randomUUID(), action: 'move', noteId, x: 20, y: 30});
  store.commit(room, bob, {opId: randomUUID(), action: 'move', noteId, x: 40, y: 50});
  assert.deepEqual(store.read(room), {revision: 3, notes: [{id: noteId, text: 'A note', color: 'mint', x: 40, y: 50}]});
  store.commit(room, alice, {opId: randomUUID(), action: 'delete', noteId});
  const rejected = store.commit(room, bob, {opId: randomUUID(), action: 'move', noteId, x: 60, y: 70});
  assert.equal(rejected.reason, 'That note has already been removed.');
  assert.deepEqual(store.read(room), {revision: 4, notes: []});
});

test('an operation ID is scoped to its room and participant', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  const room = randomUUID();
  const otherRoom = randomUUID();
  const client = randomUUID();
  const opId = randomUUID();
  const note = {opId, action: 'create', noteId: randomUUID(), text: '<b>Plain text</b>', color: 'rose', x: 0, y: 0};
  store.create(room);
  store.create(otherRoom);
  assert.equal(store.commit(room, client, note).revision, 1);
  assert.equal(store.commit(room, randomUUID(), {...note, noteId: randomUUID()}).revision, 2);
  assert.deepEqual(store.commit(room, client, note), {revision: 1, duplicate: true});
  assert.equal(store.commit(otherRoom, client, note).revision, 1);
  assert.equal(store.read(room).notes[0].text, note.text);
});
