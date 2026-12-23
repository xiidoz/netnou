// Keeps the regional timetable in sync with the static GTFS feed, which
// gtfs.de republishes once a day.

import fs from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { scopeId } from './area.js';
import { DATASET_VERSION, datasetFrom, loadDataset } from './dataset.js';
import { download, publicUrl, reason } from './files.js';
import { FOOTPATHS_VERSION } from './footpaths.js';
import { NETWORKS_VERSION } from './network.js';
import { Timetable } from './timetable.js';

const HEAD_TIMEOUT_MS = 30_000;

// After a feed version could not be downloaded completely or imported, or the
// OSM data for the route geometry could not be had, the next attempt waits: an
// hour at first, then twice as long every time, up to a day. (A new feed
// version is tried at once and starts with an hour again.) Each attempt
// downloads hundreds of MB, and a failure that is down to the settings or the
// machine (an area without stops, extracts that do not cover it, a full disk)
// does not go away by itself.
const RETRY_MIN_MS = 3600_000;
const RETRY_MAX_MS = 86_400_000;
const nextWait = (waitMs) => Math.min(waitMs ? waitMs * 2 : RETRY_MIN_MS, RETRY_MAX_MS);
const minutes = (ms) => `${Math.round(ms / 60_000)} min`;

export class FeedUpdater {
  /**
   * @param area the area of the instance, or null if it has none
   * @param agencies the operators whose trips it keeps, [{ name, key }], or null for all
   */
  constructor({ url, dataDir, area, agencies = null, checkMs, downloadTimeoutMs, osm, onTimetable, log }) {
    this.url = url;
    this.area = area;
    this.agencies = agencies;
    // What the instance covers: a stored dataset made for anything else is not used.
    this.scope = scopeId(area, agencies?.map(({ key }) => key) ?? null);
    this.osm = osm; // { urls, maxAgeMs }
    this.checkMs = checkMs;
    this.downloadTimeoutMs = downloadTimeoutMs;
    this.onTimetable = onTimetable;
    this.log = log;
    this.datasetPath = path.join(dataDir, 'dataset.bin');
    this.zipPath = path.join(dataDir, 'feed.zip');
    this.dataDir = dataDir;
    this.current = null; // `source` of the loaded dataset
    // state: 'starting', 'loading' (first import), 'ready' or 'error' (nothing
    //   loaded and the last attempt failed).
    // step: what is being done right now – 'download' (the feed), 'import'
    //   (the worker reads it), 'routes' (OSM data is loaded and routed) – or null.
    // message and error are English texts for operators; the page picks its
    // own wording by state and step.
    this.status = { state: 'starting', step: null, message: 'starting', checkedAt: null, error: null };
    this.busy = false;
    this.failed = null; // { version, waitMs, until } once a feed version has failed, see RETRY_MIN_MS
    // The dataset has no route geometry although OSM extracts are configured.
    this.routesMissing = false;
    this.routesWaitMs = 0;
    this.routesRetryAt = 0;
  }

  /** Rejects only if the data directory cannot be used; a failed update is retried by the next check. */
  async start() {
    try {
      fs.mkdirSync(this.dataDir, { recursive: true });
      // Better to find out now than after the download.
      const probe = path.join(this.dataDir, '.write-test');
      fs.writeFileSync(probe, '');
      fs.rmSync(probe);
    } catch (err) {
      throw new Error(`the data directory ${this.dataDir} cannot be created or written (${err.message})`, { cause: err });
    }
    // Left behind if the process was stopped in the middle of an import.
    fs.rmSync(this.zipPath, { force: true });
    fs.rmSync(`${this.datasetPath}.tmp`, { force: true });
    // What the dataset was stored as up to version 0.8.
    fs.rmSync(path.join(this.dataDir, 'region.json.gz'), { force: true });
    // (nothing is downloaded or routed then, and no other line would say why)
    if (!this.osm.urls.length) this.log('Routes: no OSM extracts set (NETNOU_OSM_PBF_URLS), so straight lines between stops and no towns in the search');
    if (fs.existsSync(this.datasetPath)) {
      try {
        this.load();
      } catch (err) {
        this.log(`Timetable: stored dataset unusable (${err.message}), importing again`);
      }
    }
    await this.check();
    setInterval(() => this.check(), this.checkMs).unref();
  }

  load() {
    // (in memory that threads share: the one that reads the realtime feed lays its own schedule over it)
    const shared = loadDataset(this.datasetPath);
    const data = datasetFrom(shared);
    if (data.version !== DATASET_VERSION) throw new Error('written by another version');
    if (data.area !== this.scope) throw new Error('made for another area or other operators');
    const timetable = new Timetable(data, shared);
    this.current = data.source;
    // (as are routes found on networks of an older kind, such as before ferries had one: they are shown until the new ones are there)
    this.routesMissing = this.osm.urls.length > 0 && (!data.segments || data.source.networks !== NETWORKS_VERSION || data.source.footpaths !== FOOTPATHS_VERSION);
    this.routesOutdated = this.routesMissing && Boolean(data.segments);
    this.status.state = 'ready';
    this.status.message = `${timetable.tripCount} trips, ${timetable.stations.length} stations, ${timetable.segmentCount} routed hops`;
    this.log(`Timetable loaded: ${this.status.message}, feed of ${data.source.lastModified ?? 'unknown date'}`);
    this.onTimetable(timetable);
  }

  async check() {
    if (this.busy) return;
    this.busy = true;
    try {
      const head = await fetch(this.url, { method: 'HEAD', signal: AbortSignal.timeout(HEAD_TIMEOUT_MS) });
      if (!head.ok) throw new Error(`HEAD ${publicUrl(this.url)}: HTTP ${head.status}`);
      const version = head.headers.get('etag') ?? head.headers.get('last-modified');
      this.status.checkedAt = Math.floor(Date.now() / 1000);
      if (!this.current || this.current.etag !== version) {
        // Still waiting after a failed attempt at this version; its error stays in the status.
        if (this.failed?.version === version && Date.now() < this.failed.until) return;
        await this.update(version);
      } else if (this.routesMissing && Date.now() >= this.routesRetryAt) {
        // The timetable is current but there was no OSM data last time.
        await this.runImport('routes', this.current);
      }
      this.status.error = null;
    } catch (err) {
      this.status.error = reason(err);
      this.log(`Timetable: update failed: ${this.status.error}`);
      if (!this.current) {
        this.status.state = 'error';
        this.status.message = 'the timetable could not be loaded';
      }
    } finally {
      this.status.step = null;
      this.busy = false;
    }
  }

  /** Notes what is being done, for /api/status and the log. */
  progress(step, message) {
    this.status.step = step;
    // With a timetable loaded the message stays the summary of that one.
    if (!this.current) {
      this.status.state = 'loading';
      this.status.message = message;
    }
    this.log(`${step === 'routes' ? 'Routes' : 'Timetable'}: ${message}`);
  }

  async update(version) {
    let source = null;
    try {
      this.progress('download', `downloading ${publicUrl(this.url)}`);
      const { size, headers } = await download(this.url, this.zipPath, this.downloadTimeoutMs);
      source = {
        // What the HEAD request called this version, not the ETag of the
        // download: check() compares with the next HEAD, and a server that
        // names the file differently in the two answers would otherwise be
        // asked for it again at every check.
        etag: version,
        lastModified: headers.get('last-modified'),
        importedAt: new Date().toISOString(),
      };
      this.progress('import', `reading the feed (${Math.round(size / 1e6)} MB)`);
      await this.runImport('import', source);
      this.failed = null;
    } catch (err) {
      // Only the OSM step failed: the timetable is in use and check() retries that step.
      if (source && this.current?.etag === source.etag) throw err;
      // The download never began (no connection, an HTTP error). That cost
      // nothing, so the next check simply tries again.
      if (!source && !fs.existsSync(this.zipPath)) throw err;
      const waitMs = nextWait(this.failed?.version === version ? this.failed.waitMs : 0);
      this.failed = { version, waitMs, until: Date.now() + waitMs };
      throw new Error(`${reason(err)}; this feed version will be tried again in ${minutes(waitMs)}`, { cause: err });
    } finally {
      fs.rmSync(this.zipPath, { force: true });
    }
  }

  /** Runs the import worker and notes when the OSM step is due again, should it not have delivered. */
  async runImport(mode, source) {
    const before = this.current;
    try {
      await this.runWorker(mode, source);
    } finally {
      // An import that ended before its timetable was loaded never got to the OSM step.
      if (mode === 'routes' || this.current !== before) {
        this.routesWaitMs = this.routesMissing ? nextWait(this.routesWaitMs) : 0;
        this.routesRetryAt = Date.now() + this.routesWaitMs;
        if (this.routesMissing) this.log(`Routes: ${this.routesOutdated ? 'the routes or the walks are not of the present map data' : 'no route geometry'}, next attempt in ${minutes(this.routesWaitMs)}`);
      }
    }
  }

  runWorker(mode, source) {
    return new Promise((resolve, reject) => {
      const worker = new Worker(new URL('./import-worker.js', import.meta.url), {
        // The Area itself cannot be passed to a worker, its polygons can.
        workerData: {
          mode,
          interim: !this.current,
          zipPath: this.zipPath,
          area: this.area?.polygons ?? null,
          agencies: this.agencies,
          scope: this.scope,
          outPath: this.datasetPath,
          dataDir: this.dataDir,
          source,
          osm: this.osm,
          downloadTimeoutMs: this.downloadTimeoutMs,
        },
      });
      // It is over when the worker has stopped, not before: by then every
      // message it sent has been handled. An error it throws comes on a way
      // of its own and may overtake the progress it reported just before
      // (Node hands the worker's messages over before 'exit', not before
      // 'error'); such a message would set the status to loading again after
      // check() had said the import failed. And where the dataset it saved
      // cannot be loaded, the worker is stopped, so that it does not go on to
      // the routes and report that.
      let done = false;
      let failure = null;
      worker.on('message', (msg) => {
        if (failure) return;
        if (msg.progress) this.progress(msg.step, msg.progress);
        if (msg.done) done = true;
        if (msg.saved) {
          try {
            this.load();
          } catch (err) {
            failure = err;
            worker.terminate();
          }
        }
      });
      worker.on('error', (err) => {
        failure ??= err;
      });
      worker.on('exit', (code) => {
        if (failure) reject(failure);
        else if (done) resolve();
        else reject(new Error(`import worker stopped (exit code ${code})`));
      });
    });
  }
}
