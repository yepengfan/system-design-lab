import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {WebSocket, WebSocketServer} from 'ws';
import {isId, validPoint} from '../../../shared/board.js';
import {openStore} from './store.js';

const database = openStore(process.env.BOARD_DB ?? '/data/whiteboard.db');
const socketServer = new WebSocketServer({noServer: true, maxPayload: 4096});
const membersByRoom = new Map();
const active = new WeakMap();
const palette = ['#6846e9', '#a22a70', '#007a69', '#a64318', '#285ba8', '#56368a'];

const assets = new Map([
  ['/', ['text/html', './public/index.html']],
  ['/board.css', ['text/css', './public/board.css']],
  ['/board.js', ['text/javascript', './public/board.js']],
  ['/inspector.js', ['text/javascript', './public/inspector.js']],
  ['/shared/board.js', ['text/javascript', '../../../shared/board.js']]
].map(([path, [type, file]]) => [path, {type, body: readFileSync(new URL(file, import.meta.url))}]));

const server = createServer((request, response) => {
  const path = request.url?.split('?')[0];
  if (path === '/healthz') {
    response.writeHead(200).end('ok');
    return;
  }
  const asset = assets.get(path);
  if (!asset || !['GET', 'HEAD'].includes(request.method)) {
    response.writeHead(404).end('Not found');
    return;
  }
  response.writeHead(200, {
    'Content-Type': `${asset.type}; charset=utf-8`,
    'Cache-Control': 'no-store',
    'Content-Security-Policy': "default-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'",
    'X-Content-Type-Options': 'nosniff'
  }).end(asset.body);
});

server.on('upgrade', (request, socket, head) => {
  const expectedOrigin = `http://${request.headers.host}`;
  if (request.url !== '/socket' || (request.headers.origin && request.headers.origin !== expectedOrigin)) {
    socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    return;
  }
  socketServer.handleUpgrade(request, socket, head, ws => socketServer.emit('connection', ws));
});

function send(socket, roomId, message) {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({...message, roomId}));
}

function broadcast(roomId, message, except) {
  for (const {socket} of membersByRoom.get(roomId)?.values() ?? []) {
    if (socket === except) continue;
    if (socket.bufferedAmount > 256 * 1024) {
      if (!['cursor', 'preview'].includes(message.type)) socket.terminate();
      continue;
    }
    send(socket, roomId, message);
  }
}

function participants(roomId) {
  return Array.from(membersByRoom.get(roomId).values(), ({clientId, name, color}) => ({clientId, name, color}));
}

function join(socket, message) {
  const {roomId, participantKey, create} = message;
  const name = typeof message.name === 'string' ? message.name.trim() : '';
  if (message.type !== 'join' || !isId(roomId) || !isId(participantKey) || !name || name.length > 24) {
    send(socket, null, {type: 'join-error', reason: 'Provide a valid room and a name up to 24 characters.'});
    socket.close(1008);
    return;
  }
  if (create === true) database.create(roomId);
  const board = database.read(roomId);
  if (!board) {
    send(socket, roomId, {type: 'join-error', reason: 'That room could not be found. Check the invite or create a new room.'});
    socket.close(1008);
    return;
  }

  if (!membersByRoom.has(roomId)) membersByRoom.set(roomId, new Map());
  const members = membersByRoom.get(roomId);
  // Presence exposes only the derived ID. Reclaiming it requires the private page key.
  const clientId = createHash('sha256').update(roomId).update(participantKey).digest('hex');
  const previous = members.get(clientId);
  const used = new Set(Array.from(members.values(), member => member.color));
  const color = previous?.color ?? palette.find(value => !used.has(value)) ?? palette[members.size % palette.length];
  members.set(clientId, {socket, clientId, name, color});
  active.set(socket, {roomId, clientId});
  if (previous) {
    previous.socket.terminate();
    broadcast(roomId, {type: 'pointer-clear', clientId}, socket);
  }

  const people = participants(roomId);
  send(socket, roomId, {type: 'snapshot', ...board, participants: people, selfId: clientId});
  broadcast(roomId, {type: 'presence', participants: people, revision: board.revision}, socket);
}

function receive(socket, message, {roomId, clientId}) {
  if (membersByRoom.get(roomId)?.get(clientId)?.socket !== socket) return;
  if (message.roomId !== roomId || message.type === 'join') {
    socket.close(1008, 'Socket is bound to one room.');
    return;
  }

  const {type, x, y, opId, noteId} = message;
  if (type === 'cursor' && validPoint(x, y)) {
    broadcast(roomId, {type, clientId, x, y}, socket);
  }
  if (type === 'pointer-clear') broadcast(roomId, {type, clientId}, socket);
  if (type === 'preview' && isId(opId) && isId(noteId) && validPoint(x, y, true)) {
    broadcast(roomId, {type, clientId, opId, noteId, x, y}, socket);
  }
  if (type === 'preview-end' && isId(opId)) {
    broadcast(roomId, {type, clientId, opId}, socket);
  }
  if (type !== 'commit') return;
  if (!isId(opId)) {
    socket.close(1008, 'Invalid operation ID.');
    return;
  }

  const result = database.commit(roomId, clientId, message);
  if (result.reason) {
    send(socket, roomId, {type: 'reject', opId, ...result});
    broadcast(roomId, {type: 'preview-end', clientId, opId}, socket);
    return;
  }
  if (!result.duplicate) {
    broadcast(roomId, {type: 'board', clientId, opId, action: message.action, noteId, revision: result.revision, notes: result.notes});
  }
  send(socket, roomId, {type: 'ack', opId, revision: result.revision, duplicate: result.duplicate});
}

socketServer.on('connection', socket => {
  socket.alive = true;
  socket.on('pong', () => { socket.alive = true; });
  socket.on('error', () => {}); // ws releases membership through close.
  socket.on('message', data => {
    let message;
    try {
      message = JSON.parse(data.toString());
    } catch {
      socket.close(1008, 'Invalid JSON.');
      return;
    }
    if (!message || typeof message !== 'object' || Array.isArray(message)) {
      socket.close(1008, 'Expected a message object.');
      return;
    }
    try {
      const membership = active.get(socket);
      if (membership) receive(socket, message, membership);
      else join(socket, message);
    } catch (error) {
      console.error('Whiteboard message failed:', error);
      socket.close(1011, 'Server error.');
    }
  });
  socket.on('close', () => {
    const membership = active.get(socket);
    if (!membership) return;
    const {roomId, clientId} = membership;
    const members = membersByRoom.get(roomId);
    if (members?.get(clientId)?.socket !== socket) return;
    members.delete(clientId);
    if (!members.size) membersByRoom.delete(roomId);
    else broadcast(roomId, {type: 'presence', participants: participants(roomId), revision: database.read(roomId).revision});
  });
});

const heartbeat = setInterval(() => {
  for (const socket of socketServer.clients) {
    if (!socket.alive) socket.terminate();
    else {
      socket.alive = false;
      socket.ping();
    }
  }
}, 10_000);

server.listen(8080, '0.0.0.0', () => console.log('Whiteboard listening on port 8080.'));
process.on('SIGTERM', () => {
  clearInterval(heartbeat);
  for (const socket of socketServer.clients) socket.terminate();
  server.close(() => database.close());
});
