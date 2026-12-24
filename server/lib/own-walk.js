// What a page needs to find the walk from where its visitor is to the stops
// around them (#449): the footpaths of their surroundings (api/footpaths). The
// server is not told where they are, only in which square of about a kilometre
// the stop next to them is (squareOf), which holds many others. So it sends
// the footpaths as far as one may walk from anywhere that a stop of the square
// is the nearest one, and the page finds the way (FootpathsAround).

import crypto from 'node:crypto';
import { SAME_PLACE, SQUARE, squareOf } from '../../public/footpaths.js';

/** How many nodes of the footpaths are sent at the most: in a city those of 2 to 3 km around the square. */
export const MOST_NODES = 40_000;
// How far a stop may be for one to start there, in metres: half an hour at
// the fastest pace, as the crow flies (startFrom in public/panel.js).
const FARTHEST_M = 2700;
// In how many directions around a stop is looked how far it is the nearest one.
const DIRECTIONS = 24;
// The answers for the squares asked for last are kept, up to so many: each is
// put together from thousands of footpaths, and the same for everybody there.
// Most are of 50 to 400 kB, in the middle of a large city of up to 700.
const KEPT = 30;

const M_PER_DEG = 111_320;

export class OwnWalks {
  /** @param footpaths Footpaths @param timetable the stations with their places and platforms */
  constructor(footpaths, timetable) {
    this.footpaths = footpaths;
    this.timetable = timetable;
    this.kept = new Map();
  }

  /** What around finds as it is sent, { body, etag }: the same object for as long as it is kept. */
  answer(square, reach) {
    const key = `${square} ${reach}`;
    let answer = this.kept.get(key);
    this.kept.delete(key);
    if (!answer) {
      const body = Buffer.from(JSON.stringify(this.around(square, reach)));
      answer = { body, etag: `"${crypto.createHash('sha1').update(body).digest('hex').slice(0, 16)}"` };
      if (this.kept.size >= KEPT) this.kept.delete(this.kept.keys().next().value);
    }
    this.kept.set(key, answer);
    return answer;
  }

  /**
   * The footpaths around a square, and the platforms of the stops on them.
   * @param square [lat, lon] of its middle (squareOf)
   * @param reach how far one walks at the most, in metres (reachStep)
   * @returns { at, radius, nodes, links, steps, stops }, see docs/api.md
   */
  around(square, reach) {
    const [lat, lon] = square;
    const east = M_PER_DEG * Math.cos((lat * Math.PI) / 180);
    // The stations around, each with how far it is to the north and to the east: any that can be on the footpaths, or bound how far one is from a stop.
    const around = this.#stationsWithin(square, east, 2 * FARTHEST_M + reach);
    const half = Math.hypot((SQUARE / 2) * M_PER_DEG, (SQUARE / 2) * east);
    const found = this.footpaths.within({ lat, lon }, Math.round(half + farthest(around) + reach), MOST_NODES);
    if (!found) return { at: square, radius: 0, nodes: [], links: { from: [], to: [], points: [] }, steps: [], stops: [] };
    return { at: square, ...found, stops: this.#platforms(square, around.filter(({ north, aside }) => Math.hypot(north, aside) <= found.radius)) };
  }

  #stationsWithin([lat, lon], east, metres) {
    const { stations, stationService } = this.timetable;
    const [up, aside] = [metres / M_PER_DEG, metres / east];
    const square = String([lat, lon]);
    const list = [];
    stations.forEach((station, i) => {
      if (Math.abs(station.lat - lat) > up || Math.abs(station.lon - lon) > aside) return;
      list.push({ station, served: stationService[i] > 0, own: String(squareOf(station)) === square, north: (station.lat - lat) * M_PER_DEG, aside: (station.lon - lon) * east });
    });
    return list;
  }

  /**
   * The platforms of the stations that have them elsewhere than where they
   * are themselves: of each its place and those of its platforms, as one list
   * of steps from the middle of the square in units of 1e-5 degrees. And of
   * those whose only platform is where they are, the ones beside such a
   * station: the page tells them by their place.
   */
  #platforms([lat, lon], around) {
    const { stops, stopIndex } = this.timetable;
    const from = (place) => [Math.round((place.lat - lat) * 1e5), Math.round((place.lon - lon) * 1e5)];
    const [list, alone] = [[], []];
    for (const { station } of around) {
      const own = from(station);
      const platforms = new Map();
      for (const stop of this.timetable.platformsOf(stopIndex.get(station.id))) {
        const place = from({ lat: stops.lat[stop], lon: stops.lon[stop] });
        platforms.set(String(place), place);
      }
      if (platforms.size > 1 || (platforms.size && !platforms.has(String(own)))) list.push([...own, ...[...platforms.values()].flat()]);
      else alone.push(own);
    }
    const beside = new Set();
    for (const [north, east] of list) for (let i = -SAME_PLACE; i <= SAME_PLACE; i++) for (let k = -SAME_PLACE; k <= SAME_PLACE; k++) beside.add(String([north + i, east + k]));
    return [...list, ...alone.filter((own) => beside.has(String(own))).map((own) => [...own, ...own])];
  }
}

/**
 * How far from a stop of the square one can be, in metres, that is the
 * nearest where one is, or the next nearest: the page leaves out the one they
 * go to.
 */
function farthest(around) {
  const served = around.filter((one) => one.served);
  let most = 0;
  for (const { north, aside } of served.filter(({ own }) => own)) {
    const others = served.map((other) => [other.north - north, other.aside - aside, Math.hypot(other.north - north, other.aside - aside)]).filter(([, , metres]) => metres > 0).sort((a, b) => a[2] - b[2]);
    for (let k = 0; k < DIRECTIONS; k++) {
      const [up, right] = [Math.cos((2 * Math.PI * k) / DIRECTIONS), Math.sin((2 * Math.PI * k) / DIRECTIONS)];
      // Another stop is as near from where the line in the middle between the two is crossed.
      let [first, second] = [FARTHEST_M, FARTHEST_M];
      for (const [n, a, metres] of others) {
        if (metres / 2 >= second) break;
        const towards = n * up + a * right;
        if (towards <= 0) continue;
        const crossed = metres ** 2 / (2 * towards);
        if (crossed < first) [first, second] = [crossed, first];
        else if (crossed < second) second = crossed;
      }
      most = Math.max(most, second);
    }
  }
  return most;
}
