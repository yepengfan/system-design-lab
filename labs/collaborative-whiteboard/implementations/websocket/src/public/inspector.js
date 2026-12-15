const trace = document.querySelector('#trace');
const empty = document.querySelector('#trace-empty');
const includeCursors = document.querySelector('#include-cursors');
const titles = {
  join: 'Join room', snapshot: 'Board snapshot', presence: 'Presence',
  'join-error': 'Join rejected', cursor: 'Cursor sample', 'pointer-clear': 'Pointer left canvas',
  preview: 'Drag preview', 'preview-end': 'Preview ended', commit: 'Commit',
  board: 'Board update', ack: 'Acknowledgement', reject: 'Edit rejected', connection: 'Connection'
};
const sampled = new Map();
const outgoingPreview = new Set();
const incomingPreview = new Set();

document.querySelector('#clear-log').addEventListener('click', resetTrace);

export function resetTrace() {
  trace.replaceChildren();
  empty.hidden = false;
  sampled.clear();
  outgoingPreview.clear();
  incomingPreview.clear();
}

function sample(direction, message) {
  if (message.type === 'cursor' || message.type === 'pointer-clear') {
    if (!includeCursors.checked) return false;
    const key = `${direction}/${message.clientId ?? 'self'}`;
    const now = performance.now();
    if (message.type === 'cursor' && now - (sampled.get(key) ?? -Infinity) < 1000) return false;
    sampled.set(key, now);
  }
  if (message.type === 'presence') {
    const current = new Set(message.participants.map(person => person.clientId));
    for (const key of sampled.keys()) {
      if (key.startsWith('IN/') && !current.has(key.slice(3))) sampled.delete(key);
    }
  }
  const previews = direction === 'IN' ? incomingPreview : outgoingPreview;
  const key = direction === 'IN' ? `${message.clientId}/${message.opId}` : message.opId;
  if (message.type === 'preview') {
    if (previews.has(key)) return false;
    if (previews.size >= 100) previews.delete(previews.values().next().value);
    previews.add(key);
  }
  if (['preview-end', 'commit', 'board'].includes(message.type)) {
    previews.delete(key);
    if (message.type === 'board') outgoingPreview.delete(message.opId);
  }
  if (message.type === 'snapshot') {
    incomingPreview.clear();
    outgoingPreview.clear();
  }
  return true;
}

export function record(direction, message, connection, revision) {
  if (!sample(direction, message)) return;
  const now = new Date();
  const time = now.toISOString().slice(11, 23);
  const row = document.createElement('li');
  row.dataset.type = message.type;
  row.dataset.direction = direction;
  if (message.opId) row.dataset.opid = message.opId;
  const details = document.createElement('details');
  const summary = document.createElement('summary');
  const badge = document.createElement('span');
  badge.className = 'trace-direction';
  badge.dataset.direction = direction;
  badge.textContent = direction;
  const title = document.createElement('span');
  title.className = 'trace-title';
  title.textContent = titles[message.type] + (message.action ? ` · ${message.action}` : '');
  const timestamp = document.createElement('time');
  timestamp.className = 'trace-time';
  timestamp.dateTime = now.toISOString();
  timestamp.textContent = time;
  const meta = document.createElement('span');
  meta.className = 'trace-meta';
  const observedRevision = message.revision ?? revision;
  meta.textContent = [
    message.opId && `op ${message.opId.slice(0, 8)}`,
    observedRevision !== null && `rev ${observedRevision}`,
    message.duplicate && 'duplicate',
    message.type === 'connection' ? message.state : ''
  ].filter(Boolean).join(' · ');
  summary.append(badge, title, timestamp, meta);
  const payload = document.createElement('pre');
  const detailsMessage = {...message};
  delete detailsMessage.participantKey;
  if (message.type === 'board') {
    delete detailsMessage.notes;
    detailsMessage.noteCount = message.notes.length;
    detailsMessage.note = message.notes.find(note => note.id === message.noteId) ?? null;
  }
  payload.textContent = JSON.stringify({time: now.toISOString(), direction, connection, observedRevision, message: detailsMessage}, null, 2);
  details.append(summary, payload);
  row.append(details);
  trace.prepend(row);
  if (trace.children.length > 72) trace.lastElementChild.remove();
  empty.hidden = true;
}
