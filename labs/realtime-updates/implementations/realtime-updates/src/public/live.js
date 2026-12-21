import {Diagram, formatDuration, formatStates} from './diagram.js';

// Every time on these pages comes from this browser's performance.now(). A state change is timed
// when the page sends it, so the server's clock is never compared with this one.
const session = (await (await fetch('/api/sessions', {method: 'POST'})).json()).id;
const url = path => `/api/${path}?session=${session}`;
const start = performance.now();

// The first entry is the state before any change. A change has no state until the server confirms it.
export const changes = [{state: 'A', at: null}];
const clients = [];

export function latest() {
  return changes.at(-1).state === null ? changes.length - 2 : changes.length - 1;
}

async function post(path) {
  const response = await fetch(url(path), {method: 'POST'});
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return response.json();
}

// A client can hear about a change before the reply to the click arrives.
function indexOf(state, at) {
  const index = changes.findIndex(change => change.state === state);
  if (index >= 0) return index;
  if (changes.at(-1).state !== null) changes.push({state: null, at});
  const change = changes.at(-1);
  change.state = state;
  for (const client of clients) client.marks.push(client.diagram.change(change.at, state));
  return changes.length - 1;
}

export async function changeState() {
  changes.push({state: null, at: performance.now()});
  try {
    indexOf((await post('change')).state, performance.now());
  } catch (error) {
    if (changes.at(-1).state === null) changes.pop();
    throw error;
  }
}

// The server drops both kinds of request until the cut ends. State changes still reach it.
export async function cutConnection(duration) {
  const at = performance.now();
  await post('cut');
  const bands = clients.map(client => client.diagram.cut(at));
  await new Promise(resolve => setTimeout(resolve, at + duration - performance.now()));
  await post('restore');
  for (const [index, client] of clients.entries()) client.diagram.close(bands[index], performance.now());
}

const panelContent = `
  <div class="heads">
    <div class="head client"><span>Client knows</span> <b></b></div>
    <div class="head server"><span>Server has</span> <b></b></div>
  </div>
  <svg role="img"></svg>
  <dl>
    <div><dt>Delay of last change</dt><dd class="delay"></dd></div>
    <div><dt>Requests sent</dt><dd class="requests"></dd></div>
    <div><dt>Changes seen</dt><dd class="seen"></dd></div>
  </dl>`;

class Client {
  constructor(panel, label, options) {
    panel.querySelector('.live').innerHTML = panelContent;
    const find = selector => panel.querySelector(selector);
    find('svg').setAttribute('aria-label', label);
    this.diagram = new Diagram(find('svg'), {start, ...options});
    this.view = {
      client: find('.client'), clientState: find('.client b'), serverState: find('.server b'),
      delay: find('.delay'), requests: find('.requests'), seen: find('.seen')
    };
    this.known = 0; // Index in `changes` of the state this client has.
    this.requests = 0;
    this.seen = 0;
    this.delay = null;
    this.missed = [];
    this.marks = [null];
    clients.push(this);
  }

  // The client received this state. A change it jumped over is one it will never see.
  learn(index, at) {
    if (index <= this.known) return;
    this.missed = changes.slice(this.known + 1, index).map(change => change.state);
    for (const mark of this.marks.slice(this.known + 1, index)) mark.missed = true;
    this.known = index;
    this.seen++;
    this.delay = at - changes[index].at;
    if (index === latest()) this.diagram.caughtUp(at, this.missed);
  }

  render(now) {
    const {view, known} = this;
    const last = latest();
    const stale = known < last;
    view.client.classList.toggle('stale', stale);
    view.delay.classList.toggle('stale', stale);
    showState(view.clientState, changes[known].state);
    showState(view.serverState, changes[last].state);
    show(view.delay, stale ? `${formatDuration(now - changes[last].at)}...` : this.delay === null ? '-' : formatDuration(this.delay));
    show(view.requests, String(this.requests));
    show(view.seen, `${this.seen} of ${last}`);
  }
}

export function show(node, text) {
  if (node.textContent === text) return false;
  node.textContent = text;
  return true;
}

function showState(node, state) {
  if (!show(node, state)) return;
  node.classList.remove('changed');
  void node.offsetWidth; // Restarts the animation.
  node.classList.add('changed');
}

// One EventSource. The browser reconnects by itself and sends the last event ID it saw.
export class ServerPush extends Client {
  constructor(panel) {
    super(panel, 'Live sequence diagram of Server Push messages. Time runs down.', {channel: true});
    this.channel = null;
    this.lastEventId = null;
    this.replayed = [];
    this.subscribe();
  }

  subscribe() {
    const source = new EventSource(url('events') + (this.lastEventId === null ? '' : `&after=${this.lastEventId}`));
    source.addEventListener('open', () => this.opened(performance.now()));
    source.addEventListener('message', event => this.received(event, performance.now()));
    source.addEventListener('error', () => {
      this.failed(performance.now());
      if (source.readyState === EventSource.CLOSED) this.resubscribe();
    });
  }

  // The browser gave up: either the server restarted and forgot this page, or this browser
  // does not retry after a dropped connection.
  async resubscribe() {
    const response = await fetch(url('state')).catch(() => null);
    if (response?.status === 410) location.reload();
    else setTimeout(() => this.subscribe(), 1000);
  }

  opened(at) {
    const again = this.lastEventId !== null;
    this.requests++;
    this.channel = this.diagram.open(at);
    this.subscription = this.diagram.request(at, again
      ? {short: 'reconnect', long: `reconnect: I last saw ${changes[this.known].state}`}
      : {short: 'subscribe', long: 'subscribe, only once'});
    this.replayed = [];
  }

  received({data, lastEventId}, at) {
    const {state} = JSON.parse(data);
    const index = indexOf(state, at);
    const first = this.lastEventId === null;
    this.lastEventId = lastEventId;
    if (first) {
      this.diagram.finish(this.subscription, at, {states: [state], answer: {short: `state ${state}`}});
    } else if (changes[index].at < this.subscription.at) {
      this.replayed.push(state);
      const list = formatStates(this.replayed);
      this.diagram.finish(this.subscription, at, {
        states: this.replayed, carries: true, answer: {short: list, long: `you missed ${list}`}
      });
    } else {
      this.replayed = [];
      this.diagram.push(at, state);
    }
    this.learn(index, at);
  }

  failed(at) {
    if (this.channel) {
      this.diagram.close(this.channel, at);
      this.channel = null;
    } else {
      this.requests++;
      this.diagram.finish(this.diagram.request(at, {short: 'reconnect'}), at, {lost: true});
    }
  }

  render(now) {
    if (this.channel) this.diagram.idle(now, 'connection stays open');
    super.render(now);
  }
}

// Ask, wait for the interval, ask again.
export class Polling extends Client {
  constructor(panel, interval) {
    super(panel, 'Live sequence diagram of Polling messages. Time runs down.', {waiting: 'the change waits for the next ask'});
    this.askedAt = -Infinity;
    this.asking = false;
    this.fruitless = 0;
    this.setInterval(interval);
  }

  setInterval(interval) {
    this.interval = interval;
    this.schedule();
  }

  schedule() {
    clearTimeout(this.timer);
    if (!this.asking) this.timer = setTimeout(() => this.ask(), Math.max(0, this.askedAt + this.interval - performance.now()));
  }

  async ask() {
    this.asking = true;
    this.askedAt = performance.now();
    this.requests++;
    const request = this.diagram.request(this.askedAt, {short: 'ask', long: 'ask: anything new?'});
    try {
      const response = await fetch(url('state'), {cache: 'no-store', signal: AbortSignal.timeout(5000)});
      if (response.status === 410) return location.reload(); // The server restarted.
      const {state} = await response.json();
      this.answered(request, state, performance.now());
    } catch {
      this.diagram.finish(request, performance.now(), {lost: true});
    }
    this.asking = false;
    this.schedule();
  }

  answered(request, state, at) {
    const index = indexOf(state, at);
    const changed = index > this.known;
    if (!changed && this.requests > 1) this.fruitless++;
    this.diagram.finish(request, at, {
      states: [state], carries: changed,
      answer: {short: changed ? `changed: ${state}` : this.requests === 1 ? `state ${state}` : 'no change'}
    });
    this.learn(index, at);
  }
}
