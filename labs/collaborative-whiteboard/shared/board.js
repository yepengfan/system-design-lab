export const colors = ['lemon', 'rose', 'mint', 'lavender'];
export const bounds = Object.freeze({width: 1200, height: 720, noteWidth: 210, noteHeight: 154});
const idPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;

export function isId(value) {
  return typeof value === 'string' && idPattern.test(value);
}

export function createId() {
  // getRandomValues also works on the port-free HTTP origin in verification.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

export function validPoint(x, y, note = false) {
  return Number.isInteger(x) && Number.isInteger(y)
    && x >= 0 && x <= bounds.width - (note ? bounds.noteWidth : 0)
    && y >= 0 && y <= bounds.height - (note ? bounds.noteHeight : 0);
}

export function applyOperation(notes, operation) {
  const {action, noteId, x, y, color} = operation;
  if (!isId(operation.opId) || !isId(noteId)) throw new Error('Invalid operation or note ID.');
  const index = notes.findIndex(note => note.id === noteId);
  if (action === 'delete') {
    if (index === -1) throw new Error('That note has already been removed.');
    return notes.filter(note => note.id !== noteId);
  }
  if (!validPoint(x, y, true)) throw new Error('The note must stay on the board.');
  if (action === 'move') {
    if (index === -1) throw new Error('That note has already been removed.');
    return notes.map(note => note.id === noteId ? {...note, x, y} : note);
  }
  if (action !== 'create') throw new Error('Unknown board operation.');
  if (index !== -1) throw new Error('That note already exists.');
  if (notes.length >= 100) throw new Error('This room already has 100 notes.');
  const text = typeof operation.text === 'string' ? operation.text.trim() : '';
  if (!text || text.length > 160 || !colors.includes(color)) throw new Error('Enter up to 160 characters and choose a note color.');
  return [...notes, {id: noteId, x, y, color, text}];
}
