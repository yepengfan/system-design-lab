// Draws one live sequence diagram. The caller records what really happened, with times from
// performance.now(), and the diagram shows the most recent seconds. Time runs down.
const pixelsPerSecond = 30;
const legHeight = 5; // Keeps a request and its answer apart when they take only milliseconds.
const legDuration = 280;
const topSpace = 30;
const bottomSpace = 30;
const keepMs = 60_000;

const ms = pixels => pixels / pixelsPerSecond * 1000;

export function formatDuration(duration) {
  return duration < 100 ? `${Math.max(1, Math.round(duration))} ms` : `${(duration / 1000).toFixed(1)} s`;
}

export function formatStates(states, maxLength = 14) {
  const list = states.join(', ');
  return list.length > maxLength ? `${states[0]} to ${states.at(-1)}` : list;
}

function element(name, attributes, text) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', name);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  if (text !== undefined) node.textContent = text;
  return node;
}

export class Diagram {
  constructor(svg, {start, channel = false, waiting = null}) {
    this.svg = svg;
    this.name = svg.closest('.panel').id;
    this.start = start;
    this.hasChannel = channel;
    this.waiting = waiting; // Says why a change has not reached the client yet.
    this.items = [];
    this.dirty = true;
    new ResizeObserver(() => { this.dirty = true; }).observe(svg);
  }

  add(item) {
    this.items.push(item);
    this.dirty = true;
    return item;
  }

  // The connection between the two sides is open, or cut, until close().
  open(at) { return this.add({type: 'channel', from: at, to: null}); }
  cut(at) { return this.add({type: 'cut', from: at, to: null}); }
  close(item, at) {
    item.to = at;
    this.dirty = true;
  }

  // Says what a quiet stretch means, once every few seconds.
  idle(now, text) {
    const busyUntil = Math.max(this.pushes?.at ?? 0, this.lastRequest?.at ?? 0) + 2000;
    if (now < Math.max(busyUntil, (this.note?.at ?? -Infinity) + 5000)) return;
    this.note = this.add({type: 'note', at: now, text, labelled: true});
  }

  // One request, labelled {short, long}. finish() records its answer, or that it was lost.
  request(at, label) {
    const last = this.lastLabelled;
    const previous = this.lastRequest;
    const item = this.add({type: 'request', at, label, end: null, states: [], answer: null});
    // When requests are packed tightly, label only some of them.
    item.dense = Boolean(previous) && at - previous.at < ms(26);
    item.labelled = !last || at - last.at >= ms(item.dense ? 70 : 22);
    if (item.labelled) this.lastLabelled = item;
    // Only a client that asks on a timer waits between its requests.
    if (this.waiting && previous && !previous.lost && at - previous.at > ms(50)) item.waitedSince = previous.at;
    this.lastRequest = item;
    return item;
  }

  finish(item, at, {states = [], answer = null, carries = false, lost = false}) {
    Object.assign(item, {end: at, states, answer, carries, lost});
    if (carries && this.lastLabelled !== item) {
      // A message that carries a change wins over a nearby "no change".
      if (!this.lastLabelled.carries && item.at - this.lastLabelled.at < ms(22)) this.lastLabelled.labelled = false;
      item.labelled = true;
      this.lastLabelled = item;
    }
    this.dirty = true;
  }

  // A message the server sent without a new request. Messages close together share one label.
  push(at, state) {
    if (this.pushes && at - this.pushes.at < ms(24)) {
      this.pushes.states.push(state);
      this.pushes.arrivals.push(at);
      this.dirty = true;
    } else {
      if (this.note && at - this.note.at < ms(22)) this.note.labelled = false;
      this.pushes = this.add({type: 'push', at, states: [state], arrivals: [at]});
    }
  }

  change(at, state) {
    const change = {at, state, missed: false};
    if (this.changes && at - this.changes.at < ms(24)) this.changes.list.push(change);
    else this.changes = this.add({type: 'changes', at, list: [change]});
    if (!this.gap) this.gap = this.add({type: 'gap', from: at, to: null});
    this.dirty = true;
    return change;
  }

  // The client learned the latest state, so it is up to date again.
  caughtUp(at, missed) {
    const free = this.y(at) - (this.lastLateLabel ?? -100);
    const list = formatStates(missed, 8);
    const lines = !missed.length ? [] : this.narrow ? ['missed', list] : [`missed ${list}`];
    Object.assign(this.gap, {to: at, lines, labelled: free >= 16});
    if (this.gap.labelled) this.lastLateLabel = this.y(at) + lines.length * 16;
    this.gap = null;
    this.dirty = true;
  }

  y(at) { return topSpace + (at - this.start) / 1000 * pixelsPerSecond; }

  render(now) {
    if (this.dirty) this.draw(now);
    const y = this.y(now);
    for (const update of this.live) update(y, now);
    this.group.setAttribute('transform', `translate(0 ${-Math.max(0, y - this.height + bottomSpace)})`);
  }

  draw(now) {
    this.dirty = false;
    this.items = this.items.filter(item => item.to === null || (item.to ?? item.at) > now - keepMs);
    const {width, height} = this.svg.getBoundingClientRect();
    this.height = height;
    this.clientX = parseFloat(getComputedStyle(this.svg).getPropertyValue('--gutter'));
    this.serverX = width - this.clientX;
    this.narrow = this.clientX < 100;
    this.now = now;
    this.live = [];
    this.group = element('g', {});
    const pattern = element('pattern', {id: `hatch-${this.name}`, width: 10, height: 10, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)'});
    pattern.append(element('line', {class: 'hatch', x1: 0, y1: 0, x2: 0, y2: 10}));
    this.svg.replaceChildren(pattern, this.group);

    for (const type of ['channel', 'cut']) this.each(type, item => this.band(item));
    const nowLine = this.append('line', {class: 'now', x1: 0, x2: width});
    const nowText = this.append('text', {class: 'now', x: width, 'text-anchor': 'end'}, 'now');
    for (const x of [this.clientX, this.serverX]) {
      const lane = this.append('line', {class: 'lane', x1: x, x2: x, y1: 0});
      this.live.push(y => lane.setAttribute('y2', y));
    }
    this.live.push(y => {
      nowLine.setAttribute('y1', y);
      nowLine.setAttribute('y2', y);
      nowText.setAttribute('y', y + 13);
    });
    this.each('gap', item => this.drawGap(item));
    this.each('note', item => {
      if (item.labelled) this.label((this.clientX + this.serverX) / 2, this.y(item.at), item.text, 'open-note halo on-open', 'middle');
    });
    this.each('request', item => this.drawRequest(item));
    this.each('push', item => this.drawPush(item));
    this.each('changes', item => this.drawChanges(item));
  }

  each(type, visit) { for (const item of this.items) if (item.type === type) visit(item); }

  append(name, attributes, text) {
    const node = element(name, attributes, text);
    this.group.append(node);
    return node;
  }

  label(x, y, text, className, anchor = 'start') {
    return this.append('text', {x, y, class: className, 'text-anchor': anchor}, text);
  }

  band({type, from, to}) {
    const top = this.y(from);
    const rect = this.append('rect', {class: type, x: this.clientX, width: this.serverX - this.clientX, y: top, height: 0});
    if (type === 'cut') rect.setAttribute('fill', `url(#hatch-${this.name})`);
    if (to === null) this.live.push(y => rect.setAttribute('height', Math.max(0, y - top)));
    else rect.setAttribute('height', this.y(to) - top);
    if (type === 'cut') this.label(this.serverX - 12, top + 14, this.narrow ? 'cut' : 'connection cut', 'lost halo', 'end');
  }

  // While the client is out of date its line turns amber.
  drawGap(gap) {
    const top = this.y(gap.from);
    const x = this.clientX - 12;
    const bar = this.append('rect', {class: 'gap', x: this.clientX - 4, width: 8, y: top, rx: 2, height: 0});
    const showHeight = y => bar.setAttribute('height', Math.max(0, y - top));
    const cutOff = this.items.some(item => item.type === 'cut' && item.from < (gap.to ?? Infinity) && (item.to ?? Infinity) > gap.from);
    const explain = this.waiting && !cutOff && this.serverX - this.clientX > 280;
    const waiting = explain && this.label((this.clientX + this.serverX) / 2, top + 20, this.waiting, 'late halo', 'middle');
    const showWaiting = y => waiting && waiting.setAttribute('visibility', y - top > 50 ? 'visible' : 'hidden');
    if (gap.to === null) {
      this.guide(top);
      const late = this.label(x, 0, '', 'late', 'end');
      this.live.push((y, now) => {
        showHeight(y);
        showWaiting(y);
        late.setAttribute('y', y - 8);
        const covered = y - 8 - (this.lastLateLabel ?? -100) < 16;
        late.textContent = covered || now - gap.from < 100 ? '' : `${formatDuration(now - gap.from)} late`;
      });
      return;
    }
    const end = this.y(gap.to);
    if (end - top > 12) this.guide(top);
    showHeight(end);
    showWaiting(end);
    if (!gap.labelled) return;
    this.label(x, end, `${formatDuration(gap.to - gap.from)} late`, 'late', 'end');
    gap.lines.forEach((line, index) => this.label(x, end + 16 * (index + 1), line, '', 'end'));
  }

  guide(y) { this.append('line', {class: 'guide', x1: this.clientX, x2: this.serverX, y1: y, y2: y}); }

  drawRequest(item) {
    const {clientX, serverX} = this;
    const top = this.y(item.at);
    // Use the longer wording when the request and its answer both fit on one row.
    const longest = (item.label.long ?? item.label.short) + (item.answer?.long ?? item.answer?.short ?? 'changed: AA');
    const long = longest.length * 7.5 + 70 < serverX - clientX;
    const text = label => long && label.long || label.short;
    if (item.labelled && !(item.dense && item.carries)) this.label(clientX + 12, top - 9, `${text(item.label)} \u2192`, item.lost ? 'lost halo' : 'halo');
    if (item.waitedSince && serverX - clientX > 400) {
      const seconds = Math.round((item.at - item.waitedSince) / 100) / 10;
      this.label(clientX + 12, (top + this.y(item.waitedSince)) / 2, `waits ${seconds} s`, 'halo');
    }
    if (item.lost) return this.arrow(clientX, top, (clientX + serverX) / 2, top + legHeight / 2, item.at, 'lost');

    // An answer that really took long is drawn that long.
    const turn = item.answer ? Math.max(top + legHeight, this.y(item.end) - legHeight) : top + legHeight;
    this.arrow(clientX, top, serverX, turn, item.at, '');
    if (!item.answer) return;
    const kind = item.carries ? 'carries' : '';
    const answeredAt = Math.max(item.end, item.at + legDuration);
    const spacing = Math.min(5, 30 / item.states.length);
    item.states.forEach((state, index) => {
      const y = turn + index * spacing;
      this.arrow(serverX, y, clientX, y + legHeight, answeredAt + index * 60, kind);
    });
    if (item.labelled) this.label(serverX - 12, top - 9, `\u2190 ${text(item.answer)}`, `${kind} halo`, 'end');
  }

  drawPush(item) {
    for (const at of item.arrivals) this.arrow(this.serverX, this.y(at), this.clientX, this.y(at) + legHeight, at, 'carries');
    this.label((this.clientX + this.serverX) / 2, this.y(item.at) - 9, `← push ${formatStates(item.states)}`, 'carries halo on-open', 'middle');
  }

  drawChanges({at, list}) {
    for (const change of list) {
      this.append('circle', {class: change.missed ? 'mark missed' : 'mark', cx: this.serverX, cy: this.y(change.at), r: 5});
    }
    this.label(this.serverX + 13, this.y(at), `${this.narrow ? '' : 'changed to '}${list.at(-1).state}`, 'mark-label');
  }

  // Animates a message once, from the time it was sent. Redrawing continues the same animation.
  arrow(x1, y1, x2, y2, startedAt, kind) {
    const delay = `animation-delay: ${Math.round(startedAt - this.now)}ms`;
    const tipDelay = `animation-delay: ${Math.round(startedAt - this.now + legDuration)}ms`;
    this.append('line', {class: `arrow ${kind}`, x1, y1, x2, y2, pathLength: 1, style: delay});
    if (kind === 'lost') {
      this.append('path', {class: `arrow ${kind}`, d: `M${x2 - 5} ${y2 - 5}l10 10m0 -10l-10 10`, style: 'animation: none'});
      return;
    }
    const back = x2 > x1 ? -9 : 9;
    this.append('path', {class: `arrow-tip ${kind}`, d: `M${x2} ${y2}l${back} -4.5v9z`, style: tipDelay});
    if (startedAt + legDuration > this.now) {
      this.append('circle', {class: `token ${kind}`, r: 5, style: `offset-path: path("M${x1} ${y1}L${x2} ${y2}"); ${delay}`});
    }
  }
}
