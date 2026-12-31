// The search for connections (#429) runs in a thread of its own
// (journeys-worker.js), over the bytes of the dataset that threads share. This
// side of it, in the thread that answers requests, starts that thread for the
// timetable in use, hands it one question at a time – the others wait in the
// order they came – and the live data whenever it has changed, and keeps each
// answer a while: a rider who asks again, or the next rider asking the same,
// gets it without another search.

import { Worker } from 'node:worker_threads';
import { CHANGE_MIN, leavesAt } from '../../public/panel.js';
import { countedMetres } from './journeys.js';
import { serviceDayStart, timeZone } from './time.js';

const round5 = (value) => Math.round(value * 1e5) / 1e5;
/** The minute a planned time with its delay is shown in, counted as one of all minutes. */
const minuteShown = (planned, delay) => Math.floor(leavesAt({ planned, delay }) / 60);

/**
 * The answer of api/journeys: the connections of a search (connections() in
 * journeys.js), or of an open connection (connectionOf in connection.js), with the names, lines and platforms of the timetable it was
 * searched in. Times are planned, with the delays apart, as api/trip gives
 * them; a connection leaves and arrives as expected. `change` is the minutes
 * a rider has from the minute an arrival is shown in, and the walk after it,
 * to that the next departure is shown in (leavesAt), as the page counts them
 * (changeRows in public/panel.js): none before the first ride or riding on.
 * `stranded`, what missing the ride leaves (missed() in journeys.js), is there
 * where nothing more goes that night, and as null where that was looked into
 * for one connection and something does.
 */
export function answerOf(timetable, { connections, also = [], walk, later, earlier = null, inTime, last }, now, twoKinds = () => false) {
  const { stops, stationOf } = timetable;
  const station = (s) => ({ station: stops.id.get(s), name: stops.name[s] });
  const call = (t, p) => {
    const s = timetable.stopsOf(t)[p];
    return { station: stops.id.get(stationOf[s]), name: stops.name[s], platform: stops.platform[s], call: p };
  };
  // (where the vehicle leaves: the way there from where a rider is, the page reckons by itself, #430)
  const placeOf = (t, p) => {
    const s = timetable.stopsOf(t)[p];
    return { lat: round5(stops.lat[s]), lon: round5(stops.lon[s]) };
  };
  const legsOf = (legs) => {
    let before = null; // the ride before: when it is in (`arr`), and the minute that is shown in
    let walked = 0;
    return legs.map(({ ride, walk: onFoot }) => {
      if (onFoot) {
        walked += onFoot.seconds / 60;
        return { kind: 'walk', from: station(onFoot.from), to: station(onFoot.to), metres: countedMetres(onFoot.metres), minutes: onFoot.seconds / 60 };
      }
      const { t, date, board, alight, dep, arr, depDelay, arrDelay, rideOn, stranded } = ride;
      const base = serviceDayStart(date);
      const route = timetable.tripRoute[t];
      const from = { ...call(t, board), dep: base + timetable.schedDep(t, board), depDelay, ...placeOf(t, board) };
      const until = { ...call(t, alight), arr: base + timetable.schedArr(t, alight), arrDelay };
      let change = null;
      if (before && !rideOn) {
        change = minuteShown(from.dep, depDelay) - before.shown - walked;
        // (planned times have seconds, so both may be shown in one minute with a whole one between them: that is not missed)
        if (dep - before.arr - walked * 60 >= CHANGE_MIN * 60) change = Math.max(change, CHANGE_MIN);
      }
      before = { arr, shown: minuteShown(until.arr, arrDelay) };
      walked = 0;
      return {
        kind: 'ride', trip: `${timetable.tripId(t)}_${date}`, line: timetable.lineName(route), mode: timetable.routeModes[route], to: timetable.headsignAt(t, board),
        from, until, change, rideOn,
        ...(stranded === undefined ? {} : { stranded }),
        ...(twoKinds(call(t, board).station, timetable.lineName(route)) ? { twoKinds: true } : {}),
      };
    });
  };
  const given = ({ departure, arrival, changes, legs }) => ({ departure, arrival, changes, legs: legsOf(legs) });
  return {
    now,
    connections: connections.map(given),
    also: also.map(given),
    walk: walk && { metres: countedMetres(walk.metres), minutes: walk.seconds / 60 },
    earlier,
    later,
    ...(inTime === undefined ? {} : { inTime }),
    ...(last === undefined ? {} : { last }),
  };
}

/**
 * The station a rider asks for by its id, as api/departures takes it: the
 * index of a stop that is a station (the timetable has only those something
 * calls at, and their platforms), or null for a platform or an id it has not.
 */
export function stationFor(timetable, id) {
  const s = timetable.stopIndex.get(id);
  return s === undefined || timetable.stationOf[s] !== s ? null : s;
}

const WORKER = new URL('./journeys-worker.js', import.meta.url);
/** How many questions may wait for the thread at once: one more is turned away, so that a burst of them cannot pile up work and memory. */
const MOST_WAITING = 20;

export class JourneyThread {
  /**
   * @param getTimetable () => the timetable in use, or null
   * @param cacheMs how long an answer is kept
   * @param makeWorker (url, options) => a Worker (tests watch what reaches it)
   */
  constructor({ getTimetable, cacheMs = 30_000, makeWorker = (url, options) => new Worker(url, options) }) {
    this.getTimetable = getTimetable;
    this.cacheMs = cacheMs;
    this.makeWorker = makeWorker;
    this.thread = null;
  }

  /**
   * The connections for a question, searched in the timetable in use.
   * @param question { from, to: indexes of stations; since: epoch seconds;
   *   change: seconds; pace: km/h; longest: minutes; without: kinds of
   *   transport left out; arriveBy, before, night }
   *   as connections() in journeys.js takes them; or, with `changes`, as
   *   missed() there does: then the answer is { missed }
   * @param snapshot the live data to count (Snapshot, with its `timestamp`), or null
   * @returns a promise of the answer of connections(), with the timetable it
   *   was searched in and when the live data it counts are of (`realtimeAt`,
   *   null without any); rejected where that timetable is no longer in use,
   *   or where MOST_WAITING questions wait already
   */
  ask(question, snapshot) {
    try {
      const timetable = this.getTimetable();
      if (!timetable) throw new Error('there is no timetable yet');
      if (this.thread && this.thread.timetable !== timetable) this.reset();
      this.thread ??= this.#start(timetable);
      const thread = this.thread;
      // (a question is the same within its minute: departures are by the minute)
      const asked = question.changes ? question : { ...question, since: Math.floor(question.since / 60) * 60 };
      // (and another one once there are live data: the first rider after a pause, who got the answer without, asks again for them, #462)
      const key = `${JSON.stringify(asked)} ${snapshot ? 'live' : 'planned'}`;
      const now = Date.now();
      // (kept in the order they were asked: the oldest go first)
      for (const [old, kept] of thread.kept) {
        if (now - kept.at < this.cacheMs) break;
        thread.kept.delete(old);
      }
      const kept = thread.kept.get(key);
      if (kept) return kept.answer;
      if (thread.waiting.length >= MOST_WAITING) throw new Error('too many questions wait for the search');
      const answer = new Promise((resolve, reject) => {
        thread.waiting.push({ question: asked, snapshot, resolve, reject });
      });
      thread.kept.set(key, { at: now, answer });
      // (a failed search is not kept)
      answer.catch(() => {
        if (thread.kept.get(key)?.answer === answer) thread.kept.delete(key);
      });
      this.#next(thread);
      return answer;
    } catch (err) {
      return Promise.reject(err);
    }
  }

  /** End the thread, for a new timetable or none: what waits for it is rejected. */
  reset() {
    if (this.thread) this.#end(this.thread, new Error('the timetable was replaced or the search ended'));
  }

  #start(timetable) {
    if (!timetable.shared) throw new Error('the timetable is not in memory that threads share');
    // (the kinds of the routes are told by their names, which the thread does not read)
    const worker = this.makeWorker(WORKER, { workerData: { shared: timetable.shared, timeZone: timeZone(), rideKinds: timetable.rideKinds } });
    const thread = { worker, timetable, waiting: [], asking: null, posted: null, kept: new Map(), ids: 0, ended: false };
    worker.on('message', ({ id, answer, error }) => {
      const asking = thread.asking;
      if (!asking || asking.id !== id) return;
      // An answer is in the indexes of the timetable it was searched in: of no
      // use, and misleading, once another one is in use.
      if (this.getTimetable() !== timetable) return this.#end(thread, new Error('the timetable was replaced'));
      thread.asking = null;
      if (error) asking.reject(new Error(error));
      else asking.resolve({ ...answer, timetable, realtimeAt: asking.snapshot?.timestamp ?? null });
      this.#next(thread);
    });
    // A thread that fails or ends is not used again: the next question starts another.
    const gone = (err) => this.#end(thread, err);
    worker.on('error', gone);
    worker.on('exit', (code) => gone(new Error(`the thread that searches connections stopped (exit code ${code})`)));
    // (it keeps the server from ending only while it searches: #next)
    worker.unref();
    return thread;
  }

  /** Hand the thread the next question that waits, and before it the live data if that has changed. */
  #next(thread) {
    if (thread.asking || thread.ended) return;
    const job = thread.waiting.shift();
    if (!job) {
      thread.worker.unref();
      return;
    }
    if (job.snapshot !== thread.posted) {
      // (copied, not moved: this thread goes on reading them)
      thread.worker.postMessage({ realtime: job.snapshot ? job.snapshot.columns : null });
      thread.posted = job.snapshot;
    }
    job.id = ++thread.ids;
    thread.asking = job;
    thread.worker.ref();
    thread.worker.postMessage({ id: job.id, question: job.question });
  }

  #end(thread, err) {
    if (this.thread === thread) this.thread = null;
    if (thread.ended) return;
    thread.ended = true;
    const left = [thread.asking, ...thread.waiting].filter(Boolean);
    thread.asking = null;
    thread.waiting = [];
    thread.kept.clear();
    for (const job of left) job.reject(err);
    thread.worker.terminate();
  }
}
