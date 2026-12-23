// Reads an OpenStreetMap .osm.pbf extract (the format Geofabrik publishes): a
// sequence of zlib-compressed protobuf blocks, nodes first, then ways, then
// relations. Only what is asked for is decoded:
// - for the route geometry the roads and tracks (readPbfWays);
// - for the towns of the stops the administrative borders, each put together
//   from the ways it is made of (readPbfBoundaries).
//
// A way names its nodes, and the file has the nodes first. So the ways are
// read first, and then the places of the nodes they have and of no others:
// memory grows with what is asked for, not with all that is mapped. Of the
// 441 million nodes of the extract of Germany its roads and tracks have 32
// million.

import fs from 'node:fs';
import zlib from 'node:zlib';
import { giveBack } from './memory.js';
import { Reader } from './pb.js';

function readAt(fd, length, pos) {
  const buf = Buffer.alloc(length);
  if (fs.readSync(fd, buf, 0, length, pos) !== length) throw new Error('osm.pbf: unexpected end of file');
  return buf;
}

/**
 * Where the blocks of data are in a file, each as [position, length], found
 * by going from one to the next without unpacking any; and whether the file
 * says that it has its nodes first, then its ways, then its relations.
 */
function blocksOf(fd) {
  const size = fs.fstatSync(fd).size;
  const blocks = [];
  let sorted = false;
  for (let pos = 0; pos < size;) {
    const headerLen = readAt(fd, 4, pos).readUInt32BE(0);
    const header = new Reader(readAt(fd, headerLen, pos + 4));
    let type = '';
    let dataSize = 0;
    for (let f; (f = header.next());) {
      if (f === 1) type = header.string();
      else if (f === 3) dataSize = header.varint();
      else header.skip(header.wire);
    }
    const dataPos = pos + 4 + headerLen;
    pos = dataPos + dataSize;
    if (type === 'OSMData') blocks.push([dataPos, dataSize]);
    else if (type === 'OSMHeader') {
      // (among what the file says of itself: optional_features)
      const head = new Reader(inflateBlob(readAt(fd, dataSize, dataPos)));
      for (let f; (f = head.next());) {
        if (f === 5) sorted ||= head.string() === 'Sort.Type_then_ID';
        else head.skip(head.wire);
      }
    }
  }
  return { blocks, sorted };
}

const unpacked = (fd, [pos, length]) => inflateBlob(readAt(fd, length, pos));

function inflateBlob(blob) {
  const r = new Reader(blob);
  for (let f; (f = r.next());) {
    if (f === 1) return r.bytes(); // raw
    if (f === 3) return zlib.inflateSync(r.bytes());
    if (f === 4 || f === 6 || f === 7) throw new Error('osm.pbf: only zlib-compressed blocks are supported');
    r.skip(r.wire);
  }
  throw new Error('osm.pbf: empty blob');
}

/**
 * A block as it lies in the file: its groups of nodes, ways or relations,
 * its table of texts (where each begins and ends in `buf`, and `str(i)` for
 * one of them) and what its coordinates are counted in.
 */
function openBlock(buf) {
  const groups = [];
  const strStart = [];
  const strEnd = [];
  let granularity = 100;
  let latOffset = 0;
  let lonOffset = 0;

  const r = new Reader(buf);
  for (let f; (f = r.next());) {
    if (f === 1) {
      const table = r.sub();
      while (table.next()) {
        const len = table.varint();
        strStart.push(table.pos);
        strEnd.push((table.pos += len));
      }
    } else if (f === 2) groups.push(r.sub());
    else if (f === 17) granularity = r.varint();
    else if (f === 19) latOffset = r.int64();
    else if (f === 20) lonOffset = r.int64();
    else r.skip(r.wire);
  }

  const cache = new Array(strStart.length);
  const str = (i) => (cache[i] ??= buf.toString('utf8', strStart[i], strEnd[i]));
  return { groups, strStart, strEnd, str, granularity, latOffset, lonOffset };
}

// What a block holds, as bits: a file that is in order has all its blocks
// of nodes before those of ways, and those before the ones of relations.
const NODES = 1;
const WAYS = 2;
const RELATIONS = 4;

/** Which of nodes, ways and relations a block has, by the first thing in each of its groups. */
function kindsIn(buf) {
  let kinds = 0;
  const r = new Reader(buf);
  for (let f; (f = r.next());) {
    if (f !== 2) {
      r.skip(r.wire);
      continue;
    }
    const first = r.sub().next();
    kinds |= first === 4 ? RELATIONS : first === 3 ? WAYS : first === 1 || first === 2 ? NODES : 0;
  }
  return kinds;
}

/** An extract, open for reading: its blocks, gone through by what they hold. */
class Extract {
  constructor(path) {
    this.fd = fs.openSync(path, 'r');
    try {
      ({ blocks: this.blocks, sorted: this.sorted } = blocksOf(this.fd));
    } catch (err) {
      fs.closeSync(this.fd);
      throw err;
    }
    this.kinds = new Uint8Array(this.blocks.length); // what each block was found to hold
  }

  /**
   * Hands every block that has `kind` to `read`, with its number, from the
   * end of the file on and as far as blocks of that kind can be.
   */
  through(kind, read) {
    const { blocks, kinds, sorted } = this;
    for (let b = blocks.length - 1; b >= 0; b--) {
      if (kinds[b] && !(kinds[b] & kind)) continue;
      const buf = unpacked(this.fd, blocks[b]);
      // (a block of nothing that is known is looked at every time)
      kinds[b] ||= kindsIn(buf) || (NODES | WAYS | RELATIONS);
      if (kinds[b] & kind) read(openBlock(buf), b);
      // (in order: before a block that has only what comes earlier, there is none of this kind)
      else if (sorted && kinds[b] < kind) break;
    }
  }

  close() {
    fs.closeSync(this.fd);
  }
}

/** Where a number is among numbers in order, of those from `low` to `high` - 1, or would be. */
function placeAmong(numbers, number, low, high) {
  while (low < high) {
    const middle = (low + high) >> 1;
    if (numbers[middle] < number) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** The same, looked for from a place on: the nodes of a way were mostly mapped one after the other, and so their ids are near each other. */
function placeNear(numbers, number, start, end, near) {
  let low = near;
  let high = near;
  let step = 1;
  if (near < end && numbers[near] < number) {
    while (high < end && numbers[high] < number) {
      low = high + 1;
      high += step;
      step *= 2;
    }
    high = Math.min(high, end);
  } else {
    while (low > start && numbers[low - 1] >= number) {
      high = low - 1;
      low = Math.max(start, low - 1 - step);
      step *= 2;
    }
  }
  return placeAmong(numbers, number, low, high);
}

const ABOVE = 2 ** 32;
const NO_PART = { start: 0, end: 0 };

/**
 * The ids of nodes in their order, each once. They are kept in 32 bits each,
 * for there are a hundred million of them on the footpaths of all of Germany:
 * what an id has above those is the same for a whole part of the list, of
 * which there are four, the ids of OpenStreetMap being at 13 billion.
 */
class Ids {
  /** @param eachId hands every id to the function it is given, the same ones each time, and any of them as often as it likes */
  constructor(eachId) {
    this.parts = new Map(); // by what the ids of a part have above 32 bits: where it starts and ends
    this.above = NaN; // (the part that was asked for last)
    this.part = NO_PART;
    let total = 0;
    eachId((id) => {
      let part = this.partOf(id);
      if (part === NO_PART) this.parts.set(this.above, (part = this.part = { start: 0, end: 0 }));
      part.end++;
      total++;
    });
    const low = new Uint32Array(total);
    const parts = [...this.parts].sort(([a], [b]) => a - b).map(([, part]) => part);
    let count = 0;
    for (const part of parts) {
      part.start = count;
      count += part.end;
      part.end = part.start;
    }
    eachId((id) => (low[this.partOf(id).end++] = id));
    count = 0;
    for (const part of parts) {
      const { start, end } = part;
      low.subarray(start, end).sort();
      part.start = count;
      for (let i = start; i < end; i++) if (i === start || low[i] !== low[i - 1]) low[count++] = low[i];
      part.end = count;
    }
    this.low = low;
    this.length = count;
  }

  /** The part with the ids that have the same above 32 bits as this one: from `start` to `end` - 1 in `low`. */
  partOf(id) {
    const above = Math.floor(id / ABOVE);
    if (above !== this.above) {
      this.above = above;
      this.part = this.parts.get(above) ?? NO_PART;
    }
    return this.part;
  }

  /** Which of them an id is that is one of them, looked for from a place on. */
  indexOf(id, near = 0) {
    const { start, end } = this.partOf(id);
    return placeNear(this.low, id >>> 0, start, end, Math.min(Math.max(near, start), end));
  }

  /** Those that are marked, as they are. */
  marked(marks, count) {
    const ids = new Float64Array(count);
    let n = 0;
    for (const [above, { start, end }] of [...this.parts].sort(([a], [b]) => a - b)) for (let i = start; i < end; i++) if (marks.has(i)) ids[n++] = above * ABOVE + this.low[i];
    return ids;
  }
}

/** Marks on the numbers from 0 to count - 1, a bit each, and how many there are before one. */
export class Marks {
  constructor(count) {
    this.bits = new Uint32Array((count >> 5) + 1);
    this.before = null; // of every eighth word: the marks before it, once they are counted
  }

  set(i) {
    this.bits[i >> 5] |= 1 << (i & 31);
  }

  has(i) {
    return ((this.bits[i >> 5] >>> (i & 31)) & 1) === 1;
  }

  /** Counts them, once all are set. @returns how many there are */
  count() {
    this.before = new Int32Array((this.bits.length >> 3) + 1);
    let sum = 0;
    for (let word = 0; word < this.bits.length; word++) {
      if ((word & 7) === 0) this.before[word >> 3] = sum;
      sum += ones(this.bits[word]);
    }
    return sum;
  }

  /** How many marks there are before i, after count(): what number i has among those marked. */
  rank(i) {
    const word = i >> 5;
    let sum = this.before[word >> 3];
    for (let w = word & ~7; w < word; w++) sum += ones(this.bits[w]);
    return sum + ones(this.bits[word] & ((1 << (i & 31)) - 1));
  }
}

/** How many bits of a word are set. */
function ones(word) {
  let v = word - ((word >>> 1) & 0x55555555);
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return Math.imul((v + (v >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
}

/**
 * Where the nodes with these ids are.
 * @param ids the Ids of them
 * @param keep (lat, lon) in degrees: whether a node there is wanted
 * @returns { lat, lon, found }: in 1e-7 degrees, and the Marks of those that
 *   the extract has and that are wanted
 */
function placesOf(extract, ids, keep = () => true) {
  const count = ids.length;
  const { low } = ids;
  const lat = new Int32Array(count);
  const lon = new Int32Array(count);
  const found = new Marks(count);
  if (!count) return { lat, lon, found };
  extract.through(NODES, ({ groups, granularity, latOffset, lonOffset }) => {
    for (const group of groups) {
      for (let f; (f = group.next());) {
        if (f !== 2) {
          if (f === 1) throw new Error('osm.pbf: files without dense nodes are not supported');
          group.skip(group.wire);
          continue;
        }
        const dense = group.sub();
        let idDeltas;
        let latDeltas;
        let lonDeltas;
        for (let g; (g = dense.next());) {
          if (g === 1) idDeltas = dense.sub();
          else if (g === 8) latDeltas = dense.sub();
          else if (g === 9) lonDeltas = dense.sub();
          else dense.skip(dense.wire);
        }
        if (!idDeltas || !latDeltas || !lonDeltas) continue;
        // (the ids of a block go up, as a rule, and with them the place among the wanted ones: it is looked for anew only where they do not)
        let [id, y, x, at] = [0, 0, 0, 0];
        let part = null;
        while (idDeltas.pos < idDeltas.end) {
          const step = idDeltas.sint();
          id += step;
          y += latDeltas.sint();
          x += lonDeltas.sint();
          const own = ids.partOf(id);
          const lowId = id >>> 0;
          if (own !== part || step < 0) {
            part = own;
            at = placeAmong(low, lowId, part.start, part.end);
          }
          while (at < part.end && low[at] < lowId) at++;
          if (at === part.end || low[at] !== lowId) continue;
          // (what the block counts in is a billionth of a degree times its granularity)
          const [north, east] = [latOffset + granularity * y, lonOffset + granularity * x];
          if (!keep(1e-9 * north, 1e-9 * east)) continue;
          lat[at] = Math.round(north / 100);
          lon[at] = Math.round(east / 100);
          found.set(at);
        }
      }
    }
  });
  return { lat, lon, found };
}

/**
 * The ways of an extract that `classify` takes, and the places of their
 * nodes: of the ways that have one of the tag `keys` those for which
 * classify(tags) is not null, and of their nodes those for which
 * keepNode(lat, lon), in degrees, is true.
 * @param ids whether the ids of the ways and of the nodes are wanted, which is
 *   for putting several extracts together (mergeReadings): they take as much
 *   memory as the places
 * @returns { kinds, ways: { id, kind, start }, nodes, places }:
 *   - `kinds` what classify gave, each once: a way has the number of its own;
 *   - `places` the nodes that are kept, { id, lat, lon } in the order of their
 *     ids, in 1e-7 degrees;
 *   - the ways in the order of the file, the nodes of way w from
 *     nodes[start[w]] to nodes[start[w + 1] - 1], each as its number in
 *     `places`: -1 for one that was not kept, or that the extract does not
 *     have.
 *   Without `ids`, both `id` are null.
 */
export function readPbfWays(path, { keys, classify, keepNode = () => true, ids: withIds = true }) {
  const extract = new Extract(path);
  try {
    const kinds = [];
    const kindOf = new Map(); // a kind as JSON: its number
    const chunks = []; // by block: its ways
    let wayCount = 0;
    let nodeCount = 0;
    extract.through(WAYS, ({ groups, strStart, strEnd, str }, b) => {
      // (most ways have none of the keys: they are told apart by a few numbers of the block's table of texts)
      const wanted = [];
      for (let i = 0; i < strStart.length; i++) if (strEnd[i] - strStart[i] <= 16 && keys.includes(str(i))) wanted.push(i);
      if (!wanted.length) return;
      // (the nodes of a way as the file has them, each as its step from the one before: some two bytes for each)
      const chunk = { ids: [], kinds: [], lengths: [], refs: null };
      const taken = [];
      for (const group of groups) {
        for (let f; (f = group.next());) {
          if (f !== 3) {
            group.skip(group.wire);
            continue;
          }
          const way = group.sub();
          let id = 0;
          let tagKeys = null;
          let values = null;
          let refs = null;
          for (let g; (g = way.next());) {
            if (g === 1) id = way.varint();
            else if (g === 2) tagKeys = way.sub();
            else if (g === 3) values = way.sub();
            else if (g === 8) refs = way.sub();
            else way.skip(way.wire);
          }
          if (!tagKeys || !values || !refs) continue;
          const keysStart = tagKeys.pos;
          let any = false;
          while (tagKeys.pos < tagKeys.end && !any) any = wanted.includes(tagKeys.varint());
          if (!any) continue;
          tagKeys.pos = keysStart;
          const tags = {};
          while (tagKeys.pos < tagKeys.end) tags[str(tagKeys.varint())] = str(values.varint());
          const kind = classify(tags);
          if (kind === null) continue;
          const text = JSON.stringify(kind);
          if (!kindOf.has(text)) kindOf.set(text, kinds.push(kind) - 1);
          let length = 0;
          // (a number ends with the byte that has no more after it)
          for (let at = refs.pos; at < refs.end; at++) if (refs.buf[at] < 0x80) length++;
          taken.push(refs.buf.subarray(refs.pos, refs.end));
          nodeCount += length;
          if (withIds) chunk.ids.push(id);
          chunk.kinds.push(kindOf.get(text));
          chunk.lengths.push(length);
        }
      }
      wayCount += chunk.kinds.length;
      // (as lists of numbers of a fixed size, which take a third of what they are gathered in)
      Object.assign(chunk, { ids: Float64Array.from(chunk.ids), kinds: Uint16Array.from(chunk.kinds), lengths: Uint32Array.from(chunk.lengths) });
      chunk.refs = new Uint8Array(taken.reduce((sum, refs) => sum + refs.length, 0));
      let filled = 0;
      for (const refs of taken) {
        chunk.refs.set(refs, filled);
        filled += refs.length;
      }
      chunks[b] = chunk;
    });

    // (the blocks were read from the end: their ways are put in the order of the file)
    const ways = { id: withIds ? new Float64Array(wayCount) : null, kind: new Uint16Array(wayCount), start: new Int32Array(wayCount + 1) };
    let w = 0;
    for (const chunk of chunks) {
      if (!chunk) continue;
      for (let k = 0; k < chunk.kinds.length; k++, w++) {
        if (withIds) ways.id[w] = chunk.ids[k];
        ways.kind[w] = chunk.kinds[k];
        ways.start[w + 1] = ways.start[w] + chunk.lengths[k];
      }
      giveBack(chunk.ids, chunk.kinds);
    }
    /** Hands each node of each way, in the order of the file, to `take` by its id. */
    const eachNode = (take) => {
      let k = 0;
      for (const chunk of chunks) {
        if (!chunk) continue;
        const refs = new Reader(chunk.refs);
        for (const length of chunk.lengths) for (let i = 0, ref = 0; i < length; i++) take((ref += refs.sint()), k++);
      }
    };

    // The nodes of the ways in the order of their ids, each once, and each node of a way as its number in them.
    // (Memory is at its fullest here and while the places are read, with the footpaths of all of Germany.)
    const ids = new Ids(eachNode);
    const numbers = new Int32Array(nodeCount);
    let near = 0;
    eachNode((id, k) => (numbers[k] = near = ids.indexOf(id, near)));
    for (const chunk of chunks) if (chunk) giveBack(chunk.refs, chunk.lengths);
    const { lat, lon, found } = placesOf(extract, ids, keepNode);
    // Of those the ones that are kept, and the nodes of the ways as numbers among those.
    const kept = found.count();
    for (let i = 0, n = 0; i < ids.length; i++) {
      if (!found.has(i)) continue;
      lat[n] = lat[i];
      lon[n++] = lon[i];
    }
    for (let k = 0; k < nodeCount; k++) numbers[k] = found.has(numbers[k]) ? found.rank(numbers[k]) : -1;
    const places = { id: withIds ? ids.marked(found, kept) : null, lat: lat.subarray(0, kept), lon: lon.subarray(0, kept) };
    giveBack(ids.low);
    return { kinds, ways, nodes: numbers, places };
  } finally {
    extract.close();
  }
}

/** Gives the memory of what readPbfWays read back, once something was made of it. */
export function giveBackReading({ ways, nodes, places }) {
  giveBack(...Object.values(ways), nodes, ...Object.values(places));
}

/**
 * The administrative borders in an extract that have a name and one of the
 * wanted levels (admin_level, as texts: '8' is a municipality in Germany),
 * and the ways they are made of. A border is a relation of ways, and two
 * neighbours share the ways between them, so every way is given once. Where
 * an extract ends, a border has ways that the extract does not have, which
 * another extract may.
 *
 * Relations name ways and ways name nodes, and the file has them the other
 * way round, so it is gone through three times: for the relations, for
 * their ways, for the nodes of those. In a file that is in order each block
 * is unpacked for one of the three only.
 * @returns { borders: [{ id, level, name, ways }], ways }: for a border the
 *   ids of its ways, whatever their role: around it, or around what lies in
 *   it and is not of it. `ways` is a Map from the id of such a way to its
 *   points, as latitude, longitude, latitude, … in 1e-7 degrees, for every
 *   one that the extract has whole.
 */
export function readPbfBoundaries(path, levels) {
  const extract = new Extract(path);
  try {
    const through = (kind, read) => extract.through(kind, read);
    const borders = [];
    const nodesOfWay = new Map(); // by the id of a way that a border has: its nodes, once read
    through(RELATIONS, ({ groups, strStart, strEnd, str }) => {
      const find = (text) => strStart.findIndex((start, i) => strEnd[i] - start === Buffer.byteLength(text) && str(i) === text);
      const [boundary, administrative, adminLevel, nameKey] = ['boundary', 'administrative', 'admin_level', 'name'].map(find);
      if (boundary < 0 || administrative < 0 || adminLevel < 0 || nameKey < 0) return;
      for (const group of groups) {
        for (let f; (f = group.next());) {
          if (f !== 4) {
            group.skip(group.wire);
            continue;
          }
          const relation = group.sub();
          let id = 0;
          let keys = null;
          let vals = null;
          let members = null;
          let types = null;
          for (let g; (g = relation.next());) {
            if (g === 1) id = relation.varint();
            else if (g === 2) keys = relation.sub();
            else if (g === 3) vals = relation.sub();
            else if (g === 9) members = relation.sub();
            else if (g === 10) types = relation.sub();
            else relation.skip(relation.wire);
          }
          if (!keys || !vals || !members || !types) continue;
          let is = false;
          let level = null;
          let name = null;
          while (keys.pos < keys.end) {
            const [key, value] = [keys.varint(), vals.varint()];
            if (key === boundary) is = value === administrative;
            else if (key === adminLevel) level = str(value);
            else if (key === nameKey) name = str(value);
          }
          if (!is || !name || !levels.includes(level)) continue;
          // (of its members the ways: 1, where 0 is a node and 2 a relation; each once, should it be named twice)
          const ways = new Set();
          let member = 0;
          while (members.pos < members.end) {
            member += members.sint();
            if (types.varint() === 1) ways.add(member);
          }
          for (const way of ways) nodesOfWay.set(way, null);
          borders.push({ id, level, name, ways: [...ways] });
        }
      }
    });
    if (!borders.length) return { borders, ways: new Map() };

    let count = 0; // of the nodes of all those ways
    through(WAYS, ({ groups }) => {
      for (const group of groups) {
        for (let f; (f = group.next());) {
          if (f !== 3) {
            group.skip(group.wire);
            continue;
          }
          const way = group.sub();
          let id = 0;
          let refs = null;
          for (let g; (g = way.next());) {
            if (g === 1) id = way.varint();
            else if (g === 8) refs = way.sub();
            else way.skip(way.wire);
          }
          if (!refs || nodesOfWay.get(id) !== null) continue;
          const nodes = [];
          for (let ref = 0; refs.pos < refs.end;) nodes.push((ref += refs.sint()));
          if (nodes.length < 2) continue;
          nodesOfWay.set(id, nodes);
          count += nodes.length;
        }
      }
    });
    if (!count) return { borders, ways: new Map() };

    // The nodes of those ways in the order of their ids, each once, and where each is.
    const ids = new Ids((take) => {
      for (const nodes of nodesOfWay.values()) nodes?.forEach((id) => take(id));
    });
    const { lat, lon, found } = placesOf(extract, ids);

    const ways = new Map();
    for (const [id, nodes] of nodesOfWay) {
      if (!nodes) continue;
      const points = new Int32Array(2 * nodes.length);
      let whole = true;
      for (let i = 0; i < nodes.length && whole; i++) {
        const at = ids.indexOf(nodes[i]);
        whole = found.has(at);
        points[2 * i] = lat[at];
        points[2 * i + 1] = lon[at];
      }
      if (whole) ways.set(id, points);
    }
    giveBack(ids.low, lat, lon);
    return { borders, ways };
  } finally {
    extract.close();
  }
}
