import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import http from 'node:http';

const files = {
  '/': ['index.html', 'text/html'],
  '/server-push': ['server-push.html', 'text/html'],
  '/polling': ['polling.html', 'text/html'],
  '/app.js': ['app.js', 'text/javascript'],
  '/live.js': ['live.js', 'text/javascript'],
  '/diagram.js': ['diagram.js', 'text/javascript'],
  '/style.css': ['style.css', 'text/css']
};

// Each open page gets its own state, so two tabs do not disturb each other.
const sessions = new Map();
const maxSessions = 200;

// A, B, ... Z, AA, AB, ...
function stateName(index) {
  return (index >= 26 ? stateName(Math.floor(index / 26) - 1) : '') + String.fromCharCode(65 + index % 26);
}

function sendJson(response, status, body) {
  response.writeHead(status, {'content-type': 'application/json', 'cache-control': 'no-store'});
  response.end(JSON.stringify(body));
}

function pushState(stream, session, index) {
  stream.write(`id: ${index}\ndata: ${JSON.stringify({state: session.history[index]})}\n\n`);
}

// Server Push: keep the response open. A client that reconnects names the last event it saw
// and gets every later one. A new client gets the current state.
function subscribe(request, response, session, query) {
  const lastSeen = request.headers['last-event-id'] ?? query.get('after');
  response.writeHead(200, {'content-type': 'text/event-stream', 'cache-control': 'no-store'});
  response.write('retry: 1000\n\n');
  const first = lastSeen === null ? session.history.length - 1 : Number(lastSeen) + 1;
  for (let index = first; index < session.history.length; index++) pushState(response, session, index);
  session.streams.add(response);
  response.on('close', () => session.streams.delete(response));
}

const routes = {
  'GET /api/events': subscribe,

  // Polling: answer with the state at this moment, and nothing about how it got there.
  'GET /api/state': (request, response, session) => sendJson(response, 200, {state: session.history.at(-1)}),

  'POST /api/change': (request, response, session) => {
    session.history.push(stateName(session.history.length));
    for (const stream of session.streams) pushState(stream, session, session.history.length - 1);
    sendJson(response, 200, {state: session.history.at(-1)});
  },

  'POST /api/cut': (request, response, session) => {
    session.cut = true;
    for (const stream of session.streams) stream.destroy();
    sendJson(response, 200, {});
  },

  'POST /api/restore': (request, response, session) => {
    session.cut = false;
    sendJson(response, 200, {});
  }
};

async function handle(request, response) {
  const {pathname, searchParams} = new URL(request.url, 'http://lab');
  if (request.method === 'GET' && Object.hasOwn(files, pathname)) {
    const [name, type] = files[pathname];
    const body = await readFile(new URL(`public/${name}`, import.meta.url));
    response.writeHead(200, {'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-cache'});
    return response.end(body);
  }
  if (request.method === 'POST' && pathname === '/api/sessions') {
    const id = randomUUID();
    sessions.set(id, {history: [stateName(0)], streams: new Set(), cut: false});
    if (sessions.size > maxSessions) sessions.delete(sessions.keys().next().value);
    return sendJson(response, 201, {id});
  }
  const route = `${request.method} ${pathname}`;
  if (!Object.hasOwn(routes, route)) return sendJson(response, 404, {error: 'Not found'});
  const session = sessions.get(searchParams.get('session'));
  if (!session) return sendJson(response, 410, {error: 'This session is gone. Reload the page.'});
  // While the connection is cut, both clients get a dropped connection instead of an answer.
  if (session.cut && request.method === 'GET') return request.socket.destroy();
  routes[route](request, response, session, searchParams);
}

http.createServer((request, response) => {
  handle(request, response).catch(error => {
    console.error(error);
    if (!response.headersSent) sendJson(response, 500, {error: 'Server error'});
    else response.destroy();
  });
}).listen(8080, () => console.log('Listening on 8080'));
