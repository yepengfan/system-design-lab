import {bounds, createId, isId} from '/shared/board.js';
import {record, resetTrace} from './inspector.js';

const byId = id => document.getElementById(id);
const lobby = byId('lobby');
const workspace = byId('workspace');
const roomForm = byId('room-form');
const roomField = byId('room');
const roomError = byId('room-error');
const canvas = byId('canvas');
const noteLayer = byId('notes');
const pointerLayer = byId('pointers');
const connectionBadge = byId('connection');
const boardStatus = byId('board-status');

const participantKey = createId();
const pending = new Map();
const noteElements = new Map();
const previews = new Map();
const cursors = new Map();
let session;
let socket;
let clientId;
let retryDelay = 300;
let revision = null;
let state = 'Disconnected';
let notes = [];
let people = [];
let drag;
let lastCursor = -Infinity;
let lastPreview = -Infinity;
let statusMessage = '';

const inviteRoom = new URLSearchParams(location.search).get('room');
if (isId(inviteRoom)) setLobbyRoom(inviteRoom);

function setLobbyRoom(roomId) {
  roomField.value = roomId;
  const join = byId('join-room');
  const create = byId('create-room');
  join.classList.toggle('primary', Boolean(roomId));
  create.classList.toggle('primary', !roomId);
  if (roomId) create.before(join);
  else join.before(create);
}

function roomFrom(value) {
  if (isId(value)) return value;
  try {
    return new URL(value).searchParams.get('room');
  } catch {
    return null;
  }
}

function setConnection(next) {
  state = next;
  connectionBadge.hidden = false;
  connectionBadge.dataset.state = next;
  connectionBadge.lastElementChild.textContent = next;
  record('SYS', {type: 'connection', state: next}, next, revision);
  refreshControls();
}

function refreshControls() {
  const editing = state === 'Connected';
  byId('add-note').disabled = !editing;
  for (const element of noteElements.values()) {
    for (const button of element.querySelectorAll('button')) button.disabled = !editing;
  }
  boardStatus.textContent = statusMessage || (pending.size ? `${pending.size} awaiting acknowledgement` : '');
}

function send(message, {ephemeral = false} = {}) {
  if (socket?.readyState !== WebSocket.OPEN || (ephemeral && socket.bufferedAmount > 32 * 1024)) return;
  const outgoing = {...message, roomId: session.roomId};
  socket.send(JSON.stringify(outgoing));
  record('OUT', outgoing, state, revision);
}

function connect(attempt) {
  setConnection(revision === null ? 'Connecting' : 'Reconnecting');
  const current = new WebSocket(`ws://${location.host}/socket`);
  socket = current;
  current.addEventListener('open', () => {
    if (current !== socket) return;
    setConnection('Syncing');
    send({type: 'join', ...attempt, participantKey});
  });
  current.addEventListener('message', event => {
    if (current !== socket) return;
    const message = JSON.parse(event.data);
    if (message.roomId !== attempt.roomId && message.type !== 'join-error') return;
    record('IN', message, state, revision);
    receive(message);
  });
  current.addEventListener('close', () => {
    if (current !== socket || attempt !== session) return;
    drag = undefined;
    notes.forEach(note => position(noteElements.get(note.id), note, true));
    for (const element of noteElements.values()) element.classList.remove('local-drag');
    previews.clear();
    cursors.clear();
    people = [];
    renderParticipants();
    renderPointers();
    setConnection(revision === null ? 'Connecting' : 'Reconnecting');
    const delay = retryDelay;
    retryDelay = Math.min(retryDelay * 2, 3000);
    window.setTimeout(() => { if (attempt === session && current === socket) connect(attempt); }, delay);
  });
}

function receive(message) {
  switch (message.type) {
    case 'join-error':
      rejectJoin(message.reason);
      return;
    case 'snapshot':
      session.create = false;
      retryDelay = 300;
      clientId = message.selfId;
      showWorkspace();
      updateBoard(message);
      people = message.participants;
      renderParticipants();
      setConnection('Connected');
      for (const operation of pending.values()) send(operation);
      return;
    case 'presence':
      people = message.participants;
      renderParticipants();
      for (const id of [...cursors.keys(), ...previews.keys()]) {
        if (!people.some(person => person.clientId === id)) {
          cursors.delete(id);
          previews.delete(id);
        }
      }
      renderPointers();
      return;
    case 'cursor':
      cursors.set(message.clientId, message);
      renderPointers();
      return;
    case 'pointer-clear':
      cursors.delete(message.clientId);
      renderPointers();
      return;
    case 'preview':
      if (!notes.some(note => note.id === message.noteId)) return;
      previews.set(message.clientId, message);
      renderPointers();
      return;
    case 'preview-end':
      clearPreview(message);
      return;
    case 'board':
      updateBoard(message);
      clearPreview(message);
      return;
    case 'ack':
    case 'reject':
      pending.delete(message.opId);
      statusMessage = message.type === 'reject' ? message.reason : '';
      refreshControls();
      return;
  }
}

function rejectJoin(reason) {
  session = undefined;
  retryDelay = 300;
  const returning = !workspace.hidden;
  if (returning) {
    workspace.hidden = true;
    lobby.hidden = false;
    pending.clear();
    statusMessage = '';
    clientId = undefined;
    updateBoard({revision: null, notes: []});
    byId('note-text').value = '';
    history.replaceState(null, '', '/');
    setLobbyRoom('');
  }
  setConnection('Disconnected');
  connectionBadge.hidden = true;
  lockLobby(false);
  roomError.textContent = reason;
  roomError.hidden = false;
  if (returning) byId('name').focus();
}

function clearPreview({clientId: id, opId}) {
  if (previews.get(id)?.opId === opId) {
    previews.delete(id);
    renderPointers();
  }
}

function lockLobby(disabled) {
  for (const element of roomForm.elements) element.disabled = disabled;
}

roomForm.addEventListener('submit', event => {
  event.preventDefault();
  if (session) return;
  const name = byId('name').value.trim();
  const create = event.submitter?.value === 'create';
  const roomId = create ? createId() : roomFrom(roomField.value.trim());
  if (!name || !isId(roomId)) {
    roomError.textContent = name ? 'Paste a valid room invite or code.' : 'Enter a display name.';
    roomError.hidden = false;
    return;
  }
  roomError.hidden = true;
  resetTrace();
  lockLobby(true);
  session = {roomId, name, create};
  connect(session);
});

function showWorkspace() {
  if (!workspace.hidden) return;
  lobby.hidden = true;
  workspace.hidden = false;
  const url = new URL('/', location.href);
  url.searchParams.set('room', session.roomId);
  history.replaceState(null, '', url);
  byId('room-code').textContent = session.roomId.slice(0, 8);
  byId('room-code').title = session.roomId;
  byId('open-invite').href = url;
  byId('note-text').focus();
}

byId('copy-invite').addEventListener('click', async () => {
  const button = byId('copy-invite');
  try {
    await navigator.clipboard.writeText(byId('open-invite').href);
    button.textContent = 'Link copied';
    window.setTimeout(() => { button.textContent = 'Copy invite link'; }, 1500);
  } catch {
    statusMessage = 'Copy the invite from the address bar.';
    refreshControls();
  }
});

byId('toggle-inspector').addEventListener('click', event => {
  const inspector = byId('inspector');
  inspector.hidden = !inspector.hidden;
  event.currentTarget.setAttribute('aria-expanded', String(!inspector.hidden));
  event.currentTarget.textContent = inspector.hidden ? 'Show inspector' : 'Hide inspector';
});

function renderParticipants() {
  const list = byId('participants');
  list.replaceChildren();
  for (const person of people) {
    const chip = document.createElement('span');
    chip.className = 'participant';
    chip.style.setProperty('--person', person.color);
    const dot = document.createElement('i');
    chip.append(dot, person.name + (person.clientId === clientId ? ' (you)' : ''));
    list.append(chip);
  }
  byId('people-count').textContent = `${people.length} online`;
}

function position(element, {x, y}, note = false) {
  if (!element) return;
  element.style.left = `${100 * x / bounds.width}%`;
  element.style.top = `${100 * y / bounds.height}%`;
  if (!note) {
    element.classList.toggle('flip-x', x > bounds.width * .82);
    element.classList.toggle('flip-y', y > bounds.height * .9);
  }
}

function noteElement(note) {
  const card = document.createElement('article');
  card.className = `sticky ${note.color}`;
  card.dataset.noteId = note.id;
  card.setAttribute('aria-label', note.text);
  const head = document.createElement('div');
  head.className = 'note-head';
  const handle = document.createElement('button');
  handle.type = 'button';
  handle.className = 'handle';
  handle.textContent = '⠿';
  handle.setAttribute('aria-label', `Move note: ${note.text}`);
  handle.title = 'Drag or use arrow keys to move';
  handle.addEventListener('pointerdown', event => startDrag(event, note.id));
  handle.addEventListener('pointermove', moveDrag);
  handle.addEventListener('pointerup', event => finishDrag(event, true));
  handle.addEventListener('pointercancel', event => finishDrag(event, false));
  handle.addEventListener('lostpointercapture', event => finishDrag(event, false));
  handle.addEventListener('keydown', event => keyMove(event, note.id));
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'delete';
  remove.textContent = '×';
  remove.setAttribute('aria-label', `Delete note: ${note.text}`);
  remove.addEventListener('click', () => commit({action: 'delete', noteId: note.id}));
  head.append(handle, remove);
  const text = document.createElement('p');
  text.className = 'note-content';
  text.textContent = note.text;
  card.append(head, text);
  return card;
}

function updateBoard(board) {
  revision = board.revision;
  notes = board.notes;
  byId('revision').textContent = revision === null ? 'Waiting for board' : `Rev ${revision}`;
  byId('empty-board').hidden = notes.length > 0;
  byId('note-count').textContent = `${notes.length} ${notes.length === 1 ? 'note' : 'notes'}`;
  for (const note of notes) {
    if (!noteElements.has(note.id)) {
      const element = noteElement(note);
      noteElements.set(note.id, element);
      noteLayer.append(element);
    }
    if (drag?.noteId !== note.id) position(noteElements.get(note.id), note, true);
  }
  const ids = new Set(notes.map(note => note.id));
  for (const [id, element] of noteElements) {
    if (ids.has(id)) continue;
    if (drag?.noteId === id) cancelDrag();
    element.remove();
    noteElements.delete(id);
  }
  refreshControls();
}

function renderPointers() {
  const elements = [];
  const moved = new Set();
  for (const person of people) {
    const preview = previews.get(person.clientId);
    const note = preview && notes.find(note => note.id === preview.noteId);
    if (note) {
      moved.add(note.id);
      const ghost = document.createElement('div');
      ghost.className = `preview ${note.color}`;
      ghost.dataset.noteId = note.id;
      ghost.style.setProperty('--person', person.color);
      const text = document.createElement('p');
      text.className = 'note-content';
      text.textContent = note.text;
      ghost.append(text);
      position(ghost, preview, true);
      elements.push(ghost);
    }
    const cursor = cursors.get(person.clientId);
    if (cursor) {
      const marker = document.createElement('div');
      marker.className = 'remote-cursor';
      marker.style.setProperty('--person', person.color);
      const arrow = document.createElement('span');
      arrow.className = 'cursor-arrow';
      const label = document.createElement('span');
      label.className = 'cursor-label';
      label.textContent = person.name;
      marker.append(arrow, label);
      position(marker, cursor);
      elements.push(marker);
    }
  }
  for (const [id, element] of noteElements) element.classList.toggle('remote-drag', moved.has(id));
  pointerLayer.replaceChildren(...elements);
}

function clamp(value, max) {
  return Math.min(max, Math.max(0, Math.round(value)));
}

function point(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (event.clientX - rect.left) * bounds.width / rect.width,
    y: (event.clientY - rect.top) * bounds.height / rect.height
  };
}

function notePoint(x, y) {
  return {x: clamp(x, bounds.width - bounds.noteWidth), y: clamp(y, bounds.height - bounds.noteHeight)};
}

canvas.addEventListener('pointermove', event => {
  if (state !== 'Connected' || performance.now() - lastCursor < 45) return;
  lastCursor = performance.now();
  const {x, y} = point(event);
  send({type: 'cursor', x: clamp(x, bounds.width), y: clamp(y, bounds.height)}, {ephemeral: true});
});
canvas.addEventListener('pointerleave', () => {
  if (state === 'Connected') send({type: 'pointer-clear'}, {ephemeral: true});
});

function startDrag(event, noteId) {
  if (event.button !== 0 || state !== 'Connected' || drag) return;
  const note = notes.find(note => note.id === noteId);
  const {x, y} = point(event);
  event.currentTarget.setPointerCapture(event.pointerId);
  drag = {
    pointerId: event.pointerId, noteId, opId: createId(),
    offsetX: x - note.x, offsetY: y - note.y, x: note.x, y: note.y, moved: false
  };
  noteElements.get(noteId).classList.add('local-drag');
  lastPreview = -Infinity;
}

function moveDrag(event) {
  if (drag?.pointerId !== event.pointerId || state !== 'Connected') return;
  const {x, y} = point(event);
  const next = notePoint(x - drag.offsetX, y - drag.offsetY);
  if (next.x === drag.x && next.y === drag.y) return;
  Object.assign(drag, next, {moved: true});
  position(noteElements.get(drag.noteId), drag, true);
  if (performance.now() - lastPreview < 45) return;
  lastPreview = performance.now();
  send({type: 'preview', opId: drag.opId, noteId: drag.noteId, ...next}, {ephemeral: true});
}

function finishDrag(event, confirmed) {
  if (drag?.pointerId !== event.pointerId) return;
  const {noteId, opId, offsetX, offsetY, moved} = drag;
  const note = notes.find(note => note.id === noteId);
  drag = undefined;
  noteElements.get(noteId)?.classList.remove('local-drag');
  if (!note) return;
  position(noteElements.get(noteId), note, true);
  if (!moved || state !== 'Connected') return;
  if (!confirmed) {
    send({type: 'preview-end', opId});
    return;
  }
  const {x, y} = point(event);
  commit({action: 'move', noteId, opId, ...notePoint(x - offsetX, y - offsetY)});
}

function cancelDrag() {
  const {opId} = drag;
  drag = undefined;
  send({type: 'preview-end', opId});
}

function keyMove(event, noteId) {
  const offsets = {ArrowLeft: [-24, 0], ArrowRight: [24, 0], ArrowUp: [0, -24], ArrowDown: [0, 24]};
  if (!Object.hasOwn(offsets, event.key) || state !== 'Connected') return;
  event.preventDefault();
  const [dx, dy] = offsets[event.key];
  const note = notes.find(note => note.id === noteId);
  commit({action: 'move', noteId, ...notePoint(note.x + dx, note.y + dy)});
}

function commit({opId = createId(), ...fields}) {
  if (state !== 'Connected') return;
  const operation = {type: 'commit', opId, ...fields};
  statusMessage = '';
  pending.set(opId, operation);
  refreshControls();
  send(operation);
}

byId('note-form').addEventListener('submit', event => {
  event.preventDefault();
  const field = byId('note-text');
  const text = field.value.trim();
  if (!text || state !== 'Connected') return;
  const color = new FormData(event.currentTarget).get('color');
  const slots = Array.from({length: 12}, (_, index) => ({
    x: 35 + (index % 4) * 270,
    y: 38 + Math.floor(index / 4) * 186
  }));
  const free = slots.find(slot => [...notes, ...pending.values()].every(note =>
    Math.abs(slot.x - note.x) >= bounds.noteWidth || Math.abs(slot.y - note.y) >= bounds.noteHeight
    || note.action === 'delete'
  ));
  const position = free ?? notePoint(35 + (notes.length * 23) % 140, 38 + (notes.length * 19) % 130);
  commit({action: 'create', noteId: createId(), text, color, ...position});
  field.value = '';
  field.focus();
});
