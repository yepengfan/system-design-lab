import {randomUUID} from 'node:crypto';
import {createServer} from 'node:http';
import {WebSocket, WebSocketServer} from 'ws';

// Only Alice uses this relay. It can cut her established socket after the server
// emits an acknowledgement, then reject upgrades until the test restores access.
export async function openRelay(upstream) {
  const wss = new WebSocketServer({noServer: true});
  const sockets = new Set();
  let blocked = false;
  let dropNextAck = false;
  let unavailableRoom;
  const evidence = [];
  const server = createServer(async (req, res) => {
    try {
      const response = await fetch(new URL(req.url, upstream));
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch {
      res.writeHead(502).end();
    }
  });

  server.on('upgrade', (req, raw, head) => {
    if (blocked) {
      evidence.push({time: Date.now(), event: 'upgrade-blocked'});
      raw.destroy();
      return;
    }
    wss.handleUpgrade(req, raw, head, browser => {
      const target = new URL('/socket', upstream);
      target.protocol = 'ws:';
      const app = new WebSocket(target);
      sockets.add(browser);
      sockets.add(app);
      const queued = [];
      browser.on('message', frame => {
        let payload = frame.toString();
        if (unavailableRoom) {
          const message = JSON.parse(payload);
          // Let the app issue its normal join-error for a room absent from storage.
          if (message.type === 'join' && !message.create) payload = JSON.stringify({...message, roomId: unavailableRoom});
        }
        if (app.readyState === WebSocket.CONNECTING) queued.push(payload);
        else if (app.readyState === WebSocket.OPEN) app.send(payload);
      });
      app.on('open', () => { for (const frame of queued) app.send(frame); });
      app.on('message', frame => {
        const message = JSON.parse(frame.toString());
        if (dropNextAck && message.type === 'ack') {
          dropNextAck = false;
          blocked = true;
          evidence.push({time: Date.now(), event: 'ack-dropped', message});
          browser.terminate();
          return;
        }
        if (browser.readyState === WebSocket.OPEN) browser.send(frame.toString());
      });
      for (const [socket, peer] of [[browser, app], [app, browser]]) {
        socket.on('error', () => socket.terminate());
        socket.on('close', () => {
          sockets.delete(socket);
          peer.terminate();
        });
      }
    });
  });

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    evidence,
    cutAfterAcknowledgement() { dropNextAck = true; },
    restore({missingRoom = false} = {}) {
      unavailableRoom = missingRoom ? randomUUID() : undefined;
      blocked = false;
      evidence.push({time: Date.now(), event: 'network-restored', missingRoom});
    },
    async close() {
      for (const socket of sockets) socket.terminate();
      await new Promise(resolve => server.close(resolve));
      wss.close();
    }
  };
}
