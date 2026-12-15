import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {readFile, writeFile} from 'node:fs/promises';
import {WebSocket} from 'ws';

const mode = process.argv[2];
const fixture = '.reports/lifecycle-fixture.json';
const peerFixture = '.reports/lifecycle-peer-fixture.json';
const target = new URL('/socket', process.env.BOARD_URL);
target.protocol = 'ws:';

async function withSocket(run) {
  const ws = new WebSocket(target, {handshakeTimeout: 5000});
  try {
    await once(ws, 'open');
    await run(ws);
  } finally {
    if (ws.readyState === WebSocket.OPEN) {
      ws.close();
      await once(ws, 'close');
    }
  }
}

function sendAndWait(ws, message, types) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.off('message', receive);
      reject(new Error(`Timed out waiting for ${types.join(' or ')}.`));
    }, 5000);
    function receive(data) {
      const decoded = JSON.parse(data.toString());
      if (!types.includes(decoded.type)) return;
      clearTimeout(timer);
      ws.off('message', receive);
      resolve(decoded);
    }
    ws.on('message', receive);
    ws.send(JSON.stringify(message));
  });
}

async function seed(path) {
  const roomId = randomUUID();
  const clientId = randomUUID();
  const operation = {
    roomId, type: 'commit', action: 'create', opId: randomUUID(), noteId: randomUUID(),
    text: 'Survives pause and resume', color: 'lemon', x: 32, y: 48
  };
  await withSocket(async ws => {
    const initial = await sendAndWait(ws, {type: 'join', roomId, clientId, name: 'Lifecycle', create: true}, ['snapshot']);
    assert.equal(initial.revision, 0);
    const ack = await sendAndWait(ws, operation, ['ack']);
    assert.equal(ack.revision, 1);
    assert.equal(ack.duplicate, false);
  });
  await writeFile(path, JSON.stringify({roomId, clientId, operation}));
}

async function verifyFixture(path, present) {
  const {roomId, clientId, operation} = JSON.parse(await readFile(path));
  await withSocket(async ws => {
    const snapshot = await sendAndWait(ws, {type: 'join', roomId, clientId, name: 'Lifecycle'}, ['snapshot', 'join-error']);
    if (!present) {
      assert.equal(snapshot.type, 'join-error');
      return;
    }
    assert.equal(snapshot.type, 'snapshot');
    assert.equal(snapshot.revision, 1);
    assert.deepEqual(snapshot.notes, [{id: operation.noteId, text: operation.text, color: operation.color, x: operation.x, y: operation.y}]);
    const receipt = await sendAndWait(ws, operation, ['ack']);
    assert.equal(receipt.duplicate, true);
    assert.equal(receipt.revision, 1);
  });
}

async function verifyRoomBinding() {
  const {roomId, clientId} = JSON.parse(await readFile(fixture));
  await withSocket(async ws => {
    const snapshot = await sendAndWait(ws, {type: 'join', roomId, clientId, name: 'Lifecycle'}, ['snapshot']);
    const closed = once(ws, 'close');
    ws.send(JSON.stringify({type: 'cursor', roomId: randomUUID(), x: 0, y: 0}));
    const [code, reason] = await closed;
    assert.equal(code, 1008);
    assert.equal(reason.toString(), 'Socket is bound to one room.');
    assert.equal(snapshot.roomId, roomId);
  });
}

switch (mode) {
  case 'seed':
    await seed(fixture);
    await verifyRoomBinding();
    console.log('Lifecycle: confirmed a saved note and verified that an attached socket rejects a different room.');
    break;
  case 'persisted':
    await verifyFixture(fixture, true);
    console.log('Lifecycle: the saved note and original operation receipt survived stop/start.');
    break;
  case 'peer':
    await verifyFixture(fixture, false);
    await seed(peerFixture);
    console.log('Lifecycle: the independent project could not join the first project’s room and saved its own note.');
    break;
  case 'absent':
    await verifyFixture(fixture, false);
    console.log('Lifecycle: the original room was absent after teardown and recreation.');
    break;
  case 'peer-persisted':
    await verifyFixture(peerFixture, true);
    console.log('Lifecycle: tearing down the first project preserved the peer project’s room and note.');
    break;
  default:
    throw new Error('Choose a lifecycle verification mode.');
}
