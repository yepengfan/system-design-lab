import {changes, changeState, cutConnection, latest, Polling, ServerPush, show} from './live.js';
import {formatDuration, formatStates} from './diagram.js';

// One script for all three pages. A page has the push panel, the polling panel, or both.
const cutSeconds = 6;
const byId = id => document.getElementById(id);
const push = byId('push') && new ServerPush(byId('push'));
const polling = byId('polling') && new Polling(byId('polling'), readInterval());
const clients = [push, polling].filter(Boolean);
let cutUntil = null;
let failed = false;

function readInterval() {
  const input = byId('interval');
  input.setAttribute('aria-valuetext', `${input.value} seconds`);
  document.querySelector('output').textContent = `${input.value} s`;
  return input.valueAsNumber * 1000;
}

async function attempt(action) {
  try {
    await action();
    failed = false;
  } catch {
    failed = true;
  }
}

// Clicks are sent one at a time, so each one is a separate change with its own time.
let sending = Promise.resolve();
byId('change').addEventListener('click', () => { sending = sending.then(() => attempt(changeState)); });

byId('cut')?.addEventListener('click', async () => {
  if (cutUntil !== null) return;
  cutUntil = performance.now() + cutSeconds * 1000;
  await attempt(() => cutConnection(cutSeconds * 1000));
  cutUntil = null;
});

byId('interval')?.addEventListener('input', () => polling.setInterval(readInterval()));

// One or two sentences on what just happened, from what the clients recorded.
function story() {
  const state = changes[latest()].state;
  const cut = cutUntil !== null;
  if (failed) return 'The server did not answer. Check that the Lab is running.';
  if (push && polling) return compareStory(cut);
  return push ? pushStory(state, cut) : pollingStory(state);
}

function compareStory(cut) {
  if (cut) return 'Both clients are cut off, the server is not. Change the state a few times before they reconnect.';
  if (latest() === 0) return 'Press Change state and watch how long each client stays out of date.';
  const told = push.known < latest() ? 'Server Push is reconnecting.'
    : push.replayed.length ? `Server Push reconnected and sent ${formatStates(push.replayed)}.`
      : `Server Push told its client in ${formatDuration(push.delay)}.`;
  if (polling.known < latest()) return `${told} Polling will not know until it asks again.`;
  const missed = polling.missed.length ? ` and never saw ${formatStates(polling.missed)}` : '';
  return `${told} Polling found out after ${formatDuration(polling.delay)}${missed}.`;
}

function pushStory(state, cut) {
  if (cut) return 'The connection is cut. Change the state a few times, then watch the client catch up.';
  if (latest() === 0) return 'The client subscribed and now only listens. Press Change state.';
  if (push.known < latest()) return 'The client is reconnecting. It will say which state it saw last.';
  if (push.replayed.length) return `The client said what it saw last, so the server sent what it missed: ${formatStates(push.replayed)}.`;
  return `The server sent ${state} by itself, ${formatDuration(push.delay)} after the change. The client did not have to ask.`;
}

function pollingStory(state) {
  if (latest() === 0) return 'The client asks again and again. Press Change state between two requests.';
  if (polling.known < latest()) return `The server has ${state}, but the client does not know yet. The change waits for the next request.`;
  const missed = polling.missed.length ? ` It never saw ${formatStates(polling.missed)}.` : '';
  return `The client found out about ${state} after ${formatDuration(polling.delay)}, when it asked again.${missed}`;
}

function cost(now) {
  if (push) return push.channel ? `1 connection open for ${Math.floor((now - push.channel.from) / 1000)} s` : 'No connection right now';
  return `${polling.fruitless} of ${polling.requests} requests found nothing`;
}

// What the chosen interval means for one client, before anything happens.
function intervalCost() {
  const seconds = polling.interval / 1000;
  return `Asking every ${seconds} s, a change can wait up to ${seconds} s, and each client sends `
    + `${(3600 / seconds).toLocaleString('en')} requests an hour.`;
}

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
let lastStep = 0;

function frame() {
  const now = performance.now();
  for (const client of clients) client.render(now);
  show(byId('story'), story());
  if (byId('cost')) show(byId('cost'), cost(now));
  if (byId('interval-cost')) show(byId('interval-cost'), intervalCost());
  if (push) {
    byId('connection').dataset.open = push.channel !== null;
    show(byId('connection'), push.channel ? 'Connection open' : push.lastEventId === null ? 'Connecting' : 'Reconnecting');
  }
  if (byId('cut')) {
    const left = Math.max(1, Math.ceil((cutUntil - now) / 1000));
    byId('cut').setAttribute('aria-disabled', cutUntil !== null);
    show(byId('cut'), cutUntil === null ? `Cut the connection for ${cutSeconds} s` : `Cut off for ${left} s`);
  }
  // With reduced motion the picture steps once a second, and whenever something happens.
  if (!reducedMotion.matches || now - lastStep >= 1000 || clients.some(client => client.diagram.dirty)) {
    for (const client of clients) client.diagram.render(now);
    lastStep = now;
  }
  requestAnimationFrame(frame);
}
frame();
