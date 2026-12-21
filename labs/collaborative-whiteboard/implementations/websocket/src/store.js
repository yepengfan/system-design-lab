import {DatabaseSync} from 'node:sqlite';
import {applyOperation} from '../../../shared/board.js';

export function openStore(path) {
  const database = new DatabaseSync(path);
  database.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS rooms (
      id TEXT PRIMARY KEY,
      revision INTEGER NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '[]'
    );
    CREATE TABLE IF NOT EXISTS receipts (
      room_id TEXT NOT NULL REFERENCES rooms(id),
      client_id TEXT NOT NULL,
      operation_id TEXT NOT NULL,
      revision INTEGER NOT NULL,
      PRIMARY KEY (room_id, client_id, operation_id)
    );
  `);

  const create = database.prepare('INSERT OR IGNORE INTO rooms (id) VALUES (?)');
  const select = database.prepare('SELECT revision, notes FROM rooms WHERE id = ?');
  const update = database.prepare('UPDATE rooms SET revision = ?, notes = ? WHERE id = ?');
  const receipt = database.prepare('SELECT revision FROM receipts WHERE room_id = ? AND client_id = ? AND operation_id = ?');
  const record = database.prepare('INSERT INTO receipts VALUES (?, ?, ?, ?)');

  function read(roomId) {
    const room = select.get(roomId);
    return room && {revision: room.revision, notes: JSON.parse(room.notes)};
  }

  return {
    create: roomId => create.run(roomId),
    read,
    close: () => database.close(),
    commit(roomId, clientId, operation) {
      const accepted = receipt.get(roomId, clientId, operation.opId);
      if (accepted) return {revision: accepted.revision, duplicate: true};

      const board = read(roomId);
      let notes;
      try {
        notes = applyOperation(board.notes, operation);
      } catch (error) {
        return {reason: error.message, revision: board.revision};
      }

      const revision = board.revision + 1;
      database.exec('BEGIN IMMEDIATE');
      try {
        update.run(revision, JSON.stringify(notes), roomId);
        record.run(roomId, clientId, operation.opId, revision);
        database.exec('COMMIT');
      } catch (error) {
        database.exec('ROLLBACK');
        throw error;
      }
      return {revision, notes, duplicate: false};
    }
  };
}
