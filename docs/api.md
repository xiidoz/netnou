# HTTP API

The page talks to the server through eleven read-only JSON endpoints. They are
open to other clients as well.

- [Conventions](#conventions)
- [Status codes](#status-codes)
- [`GET /api/status`](#get-apistatus)
- [`GET /api/area`](#get-apiarea)
- [`GET /api/vehicles`](#get-apivehicles)
- [`GET /api/stations`](#get-apistations)
- [`GET /api/search`](#get-apisearch)
- [`GET /api/line`](#get-apiline)
- [`GET /api/trip`](#get-apitrip)
- [`GET /api/departures`](#get-apidepartures)
- [`GET /api/footpaths`](#get-apifootpaths)
- [`GET /api/journeys`](#get-apijourneys)
- [`GET /api/connection`](#get-apiconnection)
- [`GET /api/ways`](#get-apiways)
- [`GET /api/address`](#get-apiaddress)
- [Knots](#knots)
- [Modes](#modes)
- [Stability and licence](#stability-and-licence)

The examples are taken from an instance with the default settings and are
shortened where marked with `…`.

## Conventions

- Only `GET` and `HEAD`. There is no authentication and there are no CORS
  headers, so a page on another origin cannot call the API from a browser.
- Answers are JSON in UTF-8, compressed with gzip when the client accepts it
  and the body is larger than 1 kB. The list for the search and the
  footpaths around a stop, which are the same for everybody, come with Brotli
  where the client accepts that.
- Answers carry `Cache-Control: no-store`, except `/api/area`,
  `/api/search` and `/api/footpaths`, which have an `ETag` and answer `304` to a matching
  `If-None-Match`.
- Answers carry `X-Robots-Tag: noindex`: search engines may fetch them, as
  the page does, but are asked not to list them.
- **Times** are Unix time in seconds. **Delays** are in seconds, positive when
  late. **Coordinates** are WGS 84 degrees. A **box** is
  `south,west,north,east`.
- A **service day** is a date `yyyymmdd` in the time zone of the feed
  (`NETNOU_TIMEZONE`). As in GTFS, a trip that starts after midnight can belong to
  the service day before.
- A **trip id** is `<trip_id>_<service day>`, for example `671753_20261004`,
  where `trip_id` is the one of the GTFS feed (it may itself contain
  underscores). It names one run of a trip on one day and is what
  `/api/vehicles` and `/api/departures` hand out and `/api/trip` takes. Trip
  ids change when the feed is republished.

## Status codes

| Code | When | Body |
| --- | --- | --- |
| 200 | success | see the endpoints |
| 304 | `/api/area`, `/api/search` or `/api/footpaths` with a matching `If-None-Match` | none |
| 400 | the URL cannot be decoded; for `/api/journeys`, `/api/connection`, `/api/ways` and `/api/footpaths`, what they need is missing | none; `{ "error": "…" }` for those four |
| 404 | unknown trip, station, line, connection or path | `{ "error": "…" }` |
| 405 | any method other than `GET` and `HEAD`; the `Allow` header names them | none |
| 500 | an error in the server | none |
| 503 | no timetable is loaded yet; for `/api/journeys` also while its search cannot be made | see below; `{ "error": "…" }` for `/api/journeys` |

While the server has no timetable, right after the first start or when the
feed cannot be loaded, every `/api/` path except `/api/status` and `/api/area`
answers 503. An instance of all of Germany
([`NETNOU_AREA=Germany`](configuration.md#all-of-germany-and-single-operators))
does not know what it covers until it has a timetable: there `/api/area`
answers 503 as well.

```json
{ "state": "loading", "step": "download", "message": "downloading https://download.gtfs.de/germany/free/latest.zip" }
```

| Field | Values |
| --- | --- |
| `state` | `starting` (the feed has not been looked at yet), `loading`, `error` (the last attempt failed; the next one follows by itself) |
| `step` | with `loading`: `download`, `import` or `routes`; otherwise `null` |
| `message` | English text for operators, the same as in the log |

A client should show its own text for `state` and `step` and try again after
a few seconds.

## `GET /api/status`

The state of the server, meant for monitoring. Always 200. It does not start
the fetching of the realtime feed.

```json
{
  "version": "0.2.0",
  "commit": "479e29cd13b2afc6b2c447e6e7b452f4ccf1beda",
  "pageVersion": "3f2a9c1e5b7d",
  "homepage": "https://github.com/xiidoz/netnou",
  "update": { "version": "0.3.0", "url": "https://github.com/xiidoz/netnou/releases/tag/v0.3.0" },
  "now": 1791148705,
  "timetable": {
    "state": "ready",
    "step": null,
    "message": "98147 trips, 13489 stations, 53399 routed hops",
    "checkedAt": 1791148692,
    "error": null,
    "feedLastModified": "Sat, 03 Oct 2026 08:30:51 GMT",
    "importedAt": "2026-10-04T16:33:08.002Z",
    "trips": 98147,
    "validFrom": "20261003",
    "validUntil": "20261102"
  },
  "routes": { "segments": 53399, "osmFetchedAt": "2026-10-04T16:34:20.781Z" },
  "realtime": { "polling": true, "fetchedAt": 1791148697, "feedTimestamp": 1791148698, "matchedTrips": 800, "error": null, "fetches": 412, "failures": 3 },
  "area": { "name": "Großraum Nürnberg (VGN)", "bbox": [48.5842, 10.0399, 50.5232, 12.5939], "agencies": null },
  "view": [49.376, 10.916, 49.604, 11.204]
}
```

| Field | Type | Meaning |
| --- | --- | --- |
| `version` | string | what runs: the number of a release (`0.2.0`), `edge` for a build of the main branch between two releases, or a number with `+dev` for a checkout or an image built by hand |
| `commit` | string or null | the commit an image was built from; `null` for a development build |
| `pageVersion` | string | the version of the page's files: a few characters that change with each of them and with `version` and `commit`. The page is sent with it and compares it with its own, and the service worker keeps the files by it ([architecture](architecture.md#the-page)) |
| `homepage` | string | where the software comes from, as `package.json` says |
| `update` | object or null | the latest release, if it is newer than what runs: its `version` and the `url` of its notes. `null` if there is none, none is known, or the check is switched off ([Version and updates](configuration.md#version-and-updates)) |
| `now` | time | clock of the server |
| `timetable.state` | string | `starting`, `loading`, `ready` or `error` |
| `timetable.step` | string or null | as in the 503 answer; also set while a newer feed is imported in the background |
| `timetable.message` | string | what the server is doing, or a summary of the loaded timetable |
| `timetable.checkedAt` | time or null | when the feed was last successfully asked for its version |
| `timetable.error` | string or null | why the last update failed. Can be set while `state` is `ready`: the previous timetable stays in use |
| `timetable.feedLastModified` | string or null | `Last-Modified` header of the imported feed |
| `timetable.importedAt` | string or null | when it was imported, ISO 8601 |
| `timetable.trips` | integer | trips of the instance |
| `timetable.validFrom`, `validUntil` | service day or null | first and last day the timetable covers |
| `routes.segments` | integer | hops that have route geometry; 0 means straight lines everywhere |
| `routes.osmFetchedAt` | string or null | age of the OpenStreetMap data, ISO 8601 |
| `realtime.polling` | boolean | whether the realtime feed is being fetched right now |
| `realtime.fetchedAt` | time or null | last successful fetch |
| `realtime.feedTimestamp` | time or null | timestamp inside the realtime feed |
| `realtime.matchedTrips` | integer | trip updates that matched a trip of the timetable |
| `realtime.error` | string or null | why the last fetch failed |
| `realtime.fetches`, `realtime.failures` | integer | fetches begun and fetches failed since the server started |
| `area.name`, `area.bbox`, `view` | | as in `/api/area`; `bbox` is `null` for an instance of all of Germany until it has a timetable |
| `area.agencies` | array of strings or null | the operators whose trips the instance keeps, as they are set (`NETNOU_AGENCIES`); `null` for all |

## `GET /api/area`

What a client needs to know about the instance. With an area it does not
change while the server runs and is available while the timetable is still
loading. Without one, `bbox` and with it `view` follow the timetable: the
answer is there once a timetable is loaded and may be another with the next.

```json
{
  "siteName": "Netnou",
  "name": "Großraum Nürnberg (VGN)",
  "siteTitle": { "de": null, "en": null },
  "siteDescription": { "de": null, "en": null },
  "bbox": [48.5842, 10.0399, 50.5232, 12.5939],
  "view": [49.376, 10.916, 49.604, 11.204],
  "outline": [[[49.22, 11.9362], [49.2145, 11.9445], …]],
  "timeZone": "Europe/Berlin",
  "styleUrl": "https://tiles.openfreemap.org/styles/bright",
  "tileUrl": null,
  "attribution": {
    "map": "",
    "data": "<a href=\"https://gtfs.de\">GTFS.DE</a> / <a href=\"https://www.delfi.de\">DELFI e.V.</a> (<a href=\"https://creativecommons.org/licenses/by-sa/4.0/\">CC BY-SA 4.0</a>)"
  }
}
```

| Field | Type | Meaning |
| --- | --- | --- |
| `siteName` | string | what the instance calls itself (`NETNOU_SITE_NAME`); "Netnou" unless the operator chose another name |
| `name` | string | name of the area, `""` if it has none |
| `siteTitle` | object | the operator's own title of the page (`NETNOU_SITE_TITLE`), by the languages of the page: for each a text to be shown as it is, or `null` where they have none and the page words its own |
| `siteDescription` | object | the same for what the page says about itself (`NETNOU_SITE_DESCRIPTION`) |
| `bbox` | box | rectangle around the area; for all of Germany, around all stops of the instance |
| `view` | box | map section to show first |
| `outline` | array of rings | the edge of the area, each ring an array of `[latitude, longitude]`. Note the order: the GeoJSON file the area comes from has longitude first. Empty for all of Germany |
| `timeZone` | string | IANA name of the zone all times of day are meant in |
| `styleUrl` | string or `null` | URL of the [MapLibre style](https://maplibre.org/maplibre-style-spec/) of the map behind the vehicles; `null` if the instance uses raster tiles |
| `tileUrl` | string or `null` | URL template of raster tiles, with `{z}`, `{x}`, `{y}` and possibly `{s}` and `{r}`; `null` if the instance uses a style |
| `attribution.map`, `attribution.data` | string (HTML) | credits for the map and for the timetable data, to be shown with the map. `map` is empty where the style names its sources itself |

## `GET /api/vehicles`

The vehicles under way right now. Starts the fetching of the realtime feed or
keeps it going.

| Parameter | Meaning |
| --- | --- |
| `bbox` | box; only vehicles currently inside are returned |
| `detail=lite` | the reduced form of [knots](#knots) |
| `detail=minimal` | [the smallest form](#the-smallest-form): what a map needs to draw a dot for each vehicle |
| `zoom` | the zoom of the map the answer is for, as MapLibre counts it (the world is 512 px wide at zoom 0): where a screen cannot take every vehicle, the answer is [thinned out](#zoomed-out), and the reduced form of [knots](#knots) is as close as that map can show |
| `modes` | the [modes](#modes) a map shows, separated by commas: the answer has no others, and where it is thinned out they take no room |
| `line`, `mode`, `agency`, `at` | a line as `/api/line` takes it (`line` for its `name`): its vehicles are in the answer whatever is left out |
| `vehicle` | the id of a vehicle: it is in the answer whatever is left out, also outside `bbox`, so that a map can keep it in sight; up to 60 times, for the vehicles of a connection or of those of a list |
| `lines=1` | with `vehicle`: all vehicles of the lines of those are in the answer as well, whatever is left out, but only inside `bbox` |

Without a valid `bbox`, all vehicles are returned, always in a reduced
form.

```json
{
  "now": 1791148705,
  "realtime": 1791148698,
  "counts": { "bus": 219, "tram": 17, "subway": 18, "regional": 75, "longdistance": 23, "suburban": 15, "coach": 6 },
  "thinned": {},
  "kinds": ["subway", "tram", "bus", "suburban", "regional", "longdistance", "coach"],
  "vehicles": [
    {
      "id": "671753_20261004",
      "line": "10",
      "mode": "tram",
      "to": "Dutzendteich",
      "delay": 41,
      "knots": [1791148701.8, 49.45362, 11.0696, 1791148708.8, 49.45331, 11.0695, 1791148720.5, 49.4528, 11.06928, …]
    },
    …
  ]
}
```

| Field | Type | Meaning |
| --- | --- | --- |
| `now` | time | clock of the server; positions are computed against it, so a client should follow it instead of its own clock |
| `realtime` | time or null | timestamp of the realtime feed in use; `null` means the answer is based on the timetable alone |
| `counts` | object | vehicles per [mode](#modes) in the whole instance, whatever the `bbox` and the `zoom`; a mode without vehicles is absent |
| `thinned` | object | for each [mode](#modes) of which the answer leaves vehicles out, the share of them it holds, see [Zoomed out](#zoomed-out); empty where nothing is left out |
| `kinds` | array of strings | the [modes](#modes) the timetable has, in the order of that table: a mode of which at least one trip runs. The page shows a filter for each of them and for no other |
| `vehicles[].id` | trip id | for `/api/trip` |
| `vehicles[].line` | string | name of the line |
| `vehicles[].mode` | string | see [Modes](#modes) |
| `vehicles[].to` | string | where it goes from the stop ahead, as the operator gives it there. It can change on the way: once a "via" is behind it, round a ring line, for the last part of the way. On the way to its last stop it is the one it had at the stop before: what an operator gives at the last stop ("Fahrt endet hier") is no destination |
| `vehicles[].delay` | delay or null | delay at the next stop; `null` if there is no realtime data for the trip. The portions of a coupled train have the same one on the way they share, whichever of them the feed reports it for |
| `vehicles[].unit` | string | only for a train that runs coupled with others right now: the same value for each of them, and no meaning beyond that. Such trains are a trip each and are at the same place |
| `vehicles[].knots` | array of numbers | where the vehicle is from now on, see [Knots](#knots) |

A vehicle appears 30 seconds before it leaves its first stop and disappears
15 seconds after it has reached its last one. The server computes the
vehicles at most once a second.

### Zoomed out

A large instance has more vehicles than a zoomed-out map can show: the feed
of all of Germany has 35,000 under way on a weekday morning. With `zoom`,
an answer leaves vehicles out where a screen at that zoom cannot take them
all.

- **Nothing is left out while it fits.** The measure is the busiest screen
  of a phone, which may hold 2,500 vehicles: about what an instance for one
  transit network has at its busiest. Such an instance is not thinned out
  at any zoom, and a large one from the zoom at which its busiest place
  fits, for all of Germany from zoom 9. From zoom 12 nothing is left out
  anywhere, and without `zoom` neither.
- **Where it does not fit, the same share of every mode is shown,** picked
  by chance, and the same vehicles from one moment to the next. Where there
  are twice as many buses as trams, the answer has twice as many, and a
  city with ten times the buses of the country around it has ten times as
  many. For all of Germany on a weekday morning the share is 7 % at zoom
  5, 11 % at zoom 6, 25 % at zoom 7 and 47 % at zoom 8.
- **What there is little of stays.** A mode with no more than 125 vehicles
  on a screen, a twentieth of what it may hold, is shown whole, and of a
  larger one at least about as many: three long-distance trains among a
  thousand buses are all there. For all of Germany that is every
  long-distance train from zoom 6 on, and at zoom 5 a quarter of the U-Bahn
  trains beside the 7 % of the buses.
- **A vehicle far from all others is always shown:** the map is cut into
  squares of 32 px, and the first vehicle of a mode in a square is in the
  answer whatever its chance.
- **Only the modes a map shows count.** With `modes` the answer has no
  others, and more of those it has fit: with the buses switched off, the
  room they took goes to the rest.
- **Zooming in adds vehicles and takes none away.** Quarters of a zoom
  count: the share grows from each whole zoom to the next.
- A line or a vehicle that the request names (`line`, `vehicle`) is in the
  answer whatever is left out: what somebody has picked stays on the map.

`thinned` says what share of which modes the answer holds, here for all of
Germany at zoom 7:

```json
"thinned": { "subway": 0.786, "tram": 0.252, "bus": 0.252, "suburban": 0.498, "regional": 0.442 }
```

The shares follow the number of vehicles under way and are worked out again
every minute: at night more is shown of fewer.

### The smallest form

Zoomed out, a map draws a dot for each vehicle, and thousands of them. With
`detail=minimal` an answer has no more than that takes: one column for each
property instead of one object for each vehicle, the places of the reduced
form as whole numbers, and not where a vehicle goes. That is about half the
size of the reduced form. The page asks for it while it is zoomed
out on a device without a pointer that could rest on a vehicle and ask where
it goes, and on any device while an answer holds thousands of vehicles.

```json
{
  "now": 1791148705,
  "realtime": 1791148698,
  "counts": { "bus": 29202, "regional": 1639, "longdistance": 201, "suburban": 781, "subway": 625, "tram": 1846, "coach": 213 },
  "thinned": { "subway": 0.259, "tram": 0.088, "bus": 0.067, "suburban": 0.219, "regional": 0.102, "longdistance": 0.718, "coach": 0.704 },
  "kinds": ["subway", "tram", "bus", "suburban", "regional", "longdistance", "coach", "ferry", "cable"],
  "ahead": 60,
  "vehicles": {
    "id": ["2713340_20261013", "1503271_20261013", …],
    "line": ["RE 19", "ICE 29", …],
    "mode": ["regional", "longdistance", …],
    "delay": [null, 120, …],
    "unit": [null, null, …],
    "at": [4945362, 1106960, -31, 12, 5212044, 1338517, 208, -377, …],
    "between": [null, [18.5, 208, -377, 48.5, 208, -377], …]
  }
}
```

`now`, `realtime`, `counts`, `thinned` and `kinds` are as in the other forms.

| Field | Type | Meaning |
| --- | --- | --- |
| `ahead` | seconds | how far ahead the second position of each vehicle is |
| `vehicles.id`, `line`, `mode`, `delay` | arrays | as in the other forms, one entry for each vehicle |
| `vehicles.unit` | array | as in the other forms; `null` for a vehicle that is on its own |
| `vehicles.at` | array of whole numbers | four for each vehicle: its latitude and longitude now in 1e-5 degrees, and how far north and east of there it is `ahead` seconds on. The first and the last knot of the reduced form are made of them |
| `vehicles.between` | array | the knots of the reduced form between those two, one entry for each vehicle: an array with three numbers for each knot, the seconds from `now` and how far north and east of where it is now it is by then, in 1e-5 degrees; `null` for a vehicle without any |

## `GET /api/stations`

The stations of the area, optionally within `bbox`. A station groups the
platforms of one stop. Does not touch the realtime feed.

```json
[
  { "id": "258216", "name": "Nürnberg Tiergärtnertor", "lat": 49.45812, "lon": 11.07301, "modes": ["tram", "bus"] },
  {
    "id": "451556", "name": "Nürnberg Hbf", "lat": 49.44561, "lon": 11.08299,
    "modes": ["subway", "tram", "bus", "suburban", "regional", "longdistance"],
    "places": [
      { "lat": 49.44675, "lon": 11.08206, "modes": ["subway"] },
      { "lat": 49.44737, "lon": 11.08284, "modes": ["tram"] },
      { "lat": 49.44562, "lon": 11.08299, "modes": ["suburban", "regional", "longdistance"] },
      { "lat": 49.44733, "lon": 11.08204, "modes": ["bus"] }
    ]
  },
  …
]
```

The answer is a plain array. `id` is for `/api/departures`; `modes` lists the
modes that call at the station. Like the ids of trips, those of stations
change when the feed is republished.

`places` is there only for a station whose modes stop at places apart, such
as a main station with the U-Bahn under the square in front: each mode at the
middle of the stops it calls at, weighted by how often its trips call there,
and modes within 25 m of each other at one place; the busiest place first. A
station whose modes stop at one place has none, and its `lat` and `lon` are
where it is.

## `GET /api/search`

All stations and lines of the area at once, for the search of the page. The
search itself happens in the browser, so the endpoint takes no query: what
somebody types is nothing the server gets to see. Does not touch the
realtime feed.

```json
{
  "modes": ["subway", "tram", "bus", "suburban", "regional", "longdistance", "coach", "ferry", "cable", "other"],
  "stations": {
    "names": "Harra, Sportplatz\nProbstzella, Bahnhof\nProbstzella\n…",
    "lat": [5041383, 11499, -55, …],
    "lon": [1168584, -30253, 47, …],
    "modes": [4, 4, 16, …],
    "service": [15, 49, 54, …],
    "town": [-1, -1, -1, …, 0, 0, 1, …],
    "towns": ["Ludwigsstadt", "Steinbach am Wald", …],
    "districts": ["", "", …]
  },
  "lines": {
    "name": ["750 Anrufsammeltaxi Wüstenbruck", "750 Rufbus Wüstenbruck - AN Bf.", …],
    "mode": [2, 2, …],
    "agencies": ["Ansbacher Bäder und Verkehrs GmbH", "Arverio Bayern GmbH", …],
    "agency": [0, 0, …],
    "to": [["Ansbach Wüstenbruck", "Ansbach Bahnhof"], ["Ansbach Bahnhof", "Ansbach Wüstenbruck"], …],
    "lat": [4928809, 190, …],
    "lon": [1055474, -377, …],
    "service": [46, 54, …]
  }
}
```

Every visitor who searches loads this list, and for a whole country it is a
quarter of a million stations, so it is written to be small: one column for
each property, in which the n-th entries belong to one station or one line,
and numbers in place of what repeats. Compressed it is about 200 kB for the
default area with its 13,412 stations and 1,500 lines, and about 3 MB for
all of Germany.

`modes` names the [modes](#modes) once; a mode is its number in that list.

The stations:

| Field | Type | Meaning |
| --- | --- | --- |
| `names` | string | the names of all stations, one on each line |
| `lat`, `lon` | arrays of whole numbers | where a station is, in 1e-5 degrees, as the difference from the station before it; the first is as it is |
| `modes` | array of whole numbers | the modes that call at the station: the bit with the number of a mode is set if it does, so `6` is tram and bus |
| `service` | array of whole numbers | how often a trip stops at the station over the whole timetable; a measure of how much is going on there compared with other stations, not a number of departures per day |
| `town` | array of whole numbers | the town the station is in, as the number of it in `towns`; `-1` where none is known |
| `towns` | array of strings | the towns that have a station, each once; towns of one name are towns apart, unless they are in one district |
| `districts` | array of strings | for each town of `towns` the name of its district, where another town of the list has the name too; `""` for all others |

The stations are in an order in which each is near the one before it, which
keeps the differences small; it is not the order of `/api/stations`. They
have no ids. The departures of a station of this list are asked for by its
place, [`/api/departures?at=`](#get-apidepartures), and so every station has
a place of its own: where the feed has several at one place, all but one are
listed a metre further east each.

A town is the municipality whose border in OpenStreetMap is around the
station, under the name it has there. The feed does not name towns, so they
are known as far as the [OpenStreetMap extracts](configuration.md#settings)
of the instance reach: a station beyond them has none, and an instance
without extracts has an empty `towns`. The page finds a station by its town
as well as by its name and shows the town where the name does not say it,
as it does in the stops of a trip ([`/api/trip`](#get-apitrip)).
It finds the towns themselves too, and shows one with all its stations in
view. The district of a town is the area of the next level of borders
around it, `admin_level` 6 in Germany: what tells apart the Neuenkirchen of
Kreis Steinfurt from that of Landkreis Osnabrück.

A line is the routes of the feed that have the same name, the same mode and
the same agency. The name alone does not say which line it is: agencies
number their lines independently, and a replacement bus runs under the name
of its train. Lines without a stop in the area are left out.

| Field | Type | Meaning |
| --- | --- | --- |
| `name` | array of strings | what the line is called, as `line` of a vehicle |
| `mode` | array of whole numbers | its mode, as the number of it in `modes` |
| `agencies` | array of strings | all who run lines, each once |
| `agency` | array of whole numbers | who runs the line, as the number of it in `agencies` |
| `to` | array of arrays | the one or two destinations most of its trips have; the feed has no other description of a line |
| `lat`, `lon` | arrays of whole numbers | the middle of its stops inside the area, written as the places of the stations are |
| `service` | array of whole numbers | the number of its trips in the whole timetable |
| `listed` | object | only where there is one: of a line the timetable gives as another kind (see [Modes](#modes)), by its number in these arrays, those kinds as numbers in `modes` |

The answer only changes with the timetable. It carries an `ETag`, and a
request with a matching `If-None-Match` is answered with 304.

## `GET /api/line`

The vehicles of one line that are under way, and its stops in each
direction with its vehicles along them.

| Parameter | Meaning |
| --- | --- |
| `name`, `mode`, `agency` | the line, as [`/api/search`](#get-apisearch) lists it; all three are needed |
| `at` | `lat,lon`: of the lines of that name, mode and operator in places apart, the one whose place (`at` of the answer) is nearest; without it the busiest |
| `route` | `1`: with `route`, where the line runs today (below) |
| `trip` | the id of a trip of the line (as `/api/trip` takes it): with `way`, which of its `ways` that trip goes, for the page that opens the line from it |
| `open` | `1`: the page's first request for a line it opens, which counts as a visit of its address where [visits are counted](configuration.md#counting-visits) |

```json
{
  "now": 1791287110,
  "realtimeAt": 1791287081,
  "name": "U1",
  "mode": "subway",
  "agency": "VerkehrsAG Nürnberg",
  "at": [49.44391, 11.0599],
  "path": "line/verkehrsag-nuernberg/subway/u1",
  "vehicles": [
    { "id": "1441544_20261006", "to": "Eberhardshof", "next": "Nürnberg Plärrer", "delay": null, "lat": 49.44936, "lon": 11.06877, "warnings": [] },
    { "id": "1362834_20261006", "to": "Eberhardshof", "next": "Nürnberg Hasenbuck", "delay": null, "lat": 49.42065, "lon": 11.09807, "warnings": [] },
    …
  ]
}
```

| Field | Type | Meaning |
| --- | --- | --- |
| `realtimeAt` | time or null | timestamp of the realtime feed the answer was made with, as `realtime` of [`/api/vehicles`](#get-apivehicles); `null` where it was made with the timetable alone, as the first answers after the server has [paused](configuration.md#realtime-polling-and-traffic) fetching the feed: a delay that is `null` says nothing then (#462) |
| `at` | `[lat, lon]` | the place of the line, the middle of its stations: what asks for it among those of its name |
| `path` | string | its address, see [`/api/address`](#get-apiaddress) |
| `listed` | object | only for a line the timetable gives as another kind, see [Modes](#modes): `modes`, the kinds it gives (`tram`, `subway`; `bus` for a long-distance bus), and `partly`, true where it gives only some of the line's trips so |
| `vehicles[].id` | string | for `/api/trip` |
| `vehicles[].to` | string | where the vehicle goes from the stop ahead, as for [`/api/vehicles`](#get-apivehicles) |
| `vehicles[].next` | string | the name of the stop ahead of it |
| `vehicles[].delay` | integer or `null` | seconds at that stop; `null` without realtime data |
| `vehicles[].lat`, `lon` | numbers | where it is at `now` |
| `vehicles[].warnings` | array of notes | those of the notes of its trip that warn, as [`/api/departures`](#get-apidepartures) has them; empty for most |

The vehicles are sorted by destination and, among those with the same one,
by how many stops they have left. A line with no vehicle under way answers
with an empty list; a line that does not exist with 404. Asking keeps the
server fetching the realtime feed, like `/api/vehicles`.

`ways` are the stops of the line in each of its directions, with its
vehicles along them (#256): two for most lines, one for a line that goes one
way only, as around a ring. The stops of a direction are those of the run
most of its trips take, with those of runs that go further added at its ends
and those that some runs have between two of its stations put in their
place, from the trips of all days of the timetable. What is left of a run is
a branch: the stations it has after it leaves the list, or before it joins
it. A direction is named by the destination its trips show over most of the
way they go.

```json
"ways": [
  {
    "to": "Langwasser Süd",
    "stops": [
      { "id": "1041", "name": "Fürth Hardhöhe", "town": "Fürth", "path": "stop/fuerth-hardhoehe", "modes": ["subway", "bus"], "lat": 49.48352, "lon": 10.96339, "start": false, "end": false },
      …,
      { "id": "384784", "name": "Nürnberg Eberhardshof", "town": "Nürnberg", "path": "stop/nuernberg-eberhardshof", "modes": ["subway", "bus"], "lat": 49.45573, "lon": 11.03564, "start": true, "end": false },
      …
    ],
    "branches": [],
    "vehicles": [
      { "id": "640168_20261022", "to": "Langwasser Süd", "delay": 60, "warnings": [], "branch": null, "from": 2, "until": 3, "come": 0.78,
        "track": [1792669023, 2, 1792669096, 3, 1792669096, 3, 1792669191, 4, …] },
      …
    ]
  },
  { "to": "Fürth Hardhöhe", … }
]
```

| Field | Type | Meaning |
| --- | --- | --- |
| `stops[].modes` | array of strings | the [modes](#modes) that call at the station, in the order of that table, which the page draws it with as the map does: empty where it is beyond the area |
| `stops[].lat`, `lon` | number | where the station is, which the page knows a favourite by |
| `stops[].start`, `end` | boolean | whether at least a twentieth of the trips of the direction start or end there, on the way: at its first and last stops they all do |
| `branches[].after`, `before` | integer or `null` | the place in `stops` of the station the branch leaves the line after, and of the one it joins it before; `null` where it does not |
| `branches[].stops` | array | its stations, as in `stops` without `start` and `end` |
| `vehicles[].from`, `until` | integers | the places of the two stops it is between, in `stops`, or in those of branch number `branch` where that is not `null`: there -1 is the station it leaves the line at and the length of the branch the one it joins it at; the same twice where it stands at that stop |
| `vehicles[].come` | number | how far it has come between them, from 0 to 1 |
| `vehicles[].track` | array | where it will be when, from the stop it left on for a quarter of an hour: `[time, position, …]`, a time in seconds and a place as `from` has it, from its arrival at each station to its departure; for the page to move it along between two answers |

With `route=1` the answer also says where the line runs: the routes of its
trips of the day, each stretch between two stops once. The page asks for it
once, when it opens the line, and draws it under the vehicles.

```json
"route": {
  "paths": [[49.48016, 10.98173, 49.47998, 10.98252, …], …],
  "stations": [49.48029, 10.98143, 49.47765, 10.98859, …],
  "bounds": [49.3985, 10.95678, 49.4824, 11.14132]
}
```

| Field | Type | Meaning |
| --- | --- | --- |
| `paths` | array of arrays of numbers | lines `lat, lon, lat, lon, …`: one goes on as long as the stretches of a trip are new, so branches and the ways of some trips are lines of their own |
| `stations` | array of numbers | the places of the stations the trips call at, `lat, lon, …` |
| `bounds` | array of numbers or `null` | `[south, west, north, east]` around those of the stations in the area, or around all where none is in it: what to show of the line |

For a line none of whose trips runs today, `paths` and `stations` are empty
and `bounds` is `null`.

The answer also has `facts`: what the timetable says of the line beyond the
minute (#289), as its page says it below its operator and after its stops.

```json
"facts": {
  "date": "20261111",
  "ways": [
    { "stop": "Nürnberg Aufseßplatz",
      "today": { "date": "20261111", "first": 1794369075, "last": 1794441435,
        "runs": [{ "from": 1794369600, "to": 1794376800, "atMost": 7 }, { "from": 1794376800, "to": 1794380400, "atMost": 4 }, …] },
      "week": [
        { "dates": ["20261111", "20261112", "20261113", "20261116", "20261117"], "first": 1794369075, "last": 1794441435,
          "often": { "from": 1794369600, "to": 1794423600, "atMost": 7 }, "trips": [245, 284], "runs": […] },
        …
      ] },
    …
  ],
  "minutes": 36,
  "stops": 27,
  "towns": ["Nürnberg", "Fürth"]
}
```

| Field | Type | Meaning |
| --- | --- | --- |
| `date` | string | the service day it is, `yyyymmdd`: yesterday's while its last trip after midnight is still to leave |
| `last` | time or null | that last trip of the service day `date`, where it sets out: until it has left, `date` is still that day after midnight (#375); `null` where the line does not run that day |
| `ways` | array | one for each way the page switches between, in the order of `ways` above |
| `ways[].stop` | string or null | the stop all figures of the way are of: the one most of its trips of the coming 7 days leave from. A first or last trip is when it leaves there |
| `ways[].today` | object or null | of the service day `date`: the first and last trip and how often it runs hour by hour; `null` where it does not run that way that day |
| `ways[].week` | array | the 7 days from `date` on, by their kind as a timetable has them (Monday to Friday, Saturday, Sunday), apart where the first or last trip differs |
| `week[].dates` | array of strings | those days, `yyyymmdd`; days of a kind are apart also where their departures differ |
| `week[].first`, `last` | time or null | the first and last trip, at the time of day it has on each of the days, written for the first of them; `null` where it does not run that way on them |
| `week[].often` | run or null | the longest stretch of hours of which `every` or `atMost` holds on all of the days, where that is at least 3 hours and half of those it runs through; else `null` |
| `week[].trips` | `[few, many]` or null | how many trips it makes on the fewest and on the most of the days; two that leave in the same minute are one |
| `week[].start` | time | the start of the service day of the first of the days (its midnight) |
| `week[].departures` | array of integers | every departure on each of the days (#316), as the timetable at a stop lists them: minutes from `start`, read as `first` and `last` are (1476 is 0:36 after its midnight); two in the same minute once |
| `today.runs`, `week[].runs` | array of runs | its hours from the first it runs in to the last, those that say the same as one; empty where it does not run. A day is read as `first` and `last` read it: a trip before the first, as 0:36, leaves after midnight, at the end |
| `minutes` | integer | how long its busiest way takes from end to end: the middle of its trips that do |
| `stops` | integer | the stations of that way |
| `towns` | array of strings | the towns along it, in order, the one it ends in last |

A run is `from` and `to`, whole hours as times, and how often trips leave
in those hours, which holds for each of them on every day it is of:
`every`, minutes from one to the next, each the same; `atMost`, the
longest of differing gaps, never more than 15 minutes, where more than three
leave in each of those hours; `perHour`, `[few,
many]`, how many leave in each of those hours, `few` 0 where none does on
some of the days; `none`, `true`, where none leaves on any. Once an hour
is said one way in all of `facts`: where it counts one an hour (`perHour`
`[1, 1]`), hours that are `every` 60 minutes are that `perHour` too.
Several an hour on a beat stay `every` beside hours of as many off it. The
hour of the last departure on a beat is `every` with those before it where
no departure of the beat is missing in it; how long the wait after it is,
the next run says.

## `GET /api/trip`

One run of a trip: `?id=<trip id>`. Keeps the fetching of the realtime feed
going. 404 `{ "error": "trip not found" }` for a malformed id, an unknown
trip or a day on which the trip does not run. The page marks its first
request for a trip it opens with `open=1`, which counts as a visit of its
address where visits are counted ([Counting visits](configuration.md#counting-visits)).

```json
{
  "now": 1791148705,
  "realtimeAt": 1791148698,
  "id": "671753_20261004",
  "line": "10",
  "mode": "tram",
  "to": "Dutzendteich",
  "agency": "VerkehrsAG Nürnberg",
  "lineAt": [49.45347, 11.07805],
  "realtime": true,
  "source": "VAG Nürnberg",
  "cancelled": false,
  "notes": [],
  "address": "trip/verkehrsag-nuernberg/tram/10/2026-10-04/1546-nuernberg-am-wegfeld",
  "path": [49.49253, 11.05405, 49.49195, 11.0543, 49.49181, 11.05421, …],
  "stops": [
    { "station": "637231", "name": "Nürnberg Am Wegfeld", "modes": ["tram", "bus"], "town": "Nürnberg", "platform": "", "lat": 49.492527, "lon": 11.05403,
      "arr": 1791147960, "dep": 1791147960, "arrDelay": null, "depDelay": null, "skipped": false, "to": "Dutzendteich" },
    { "station": "56536", "name": "Nürnberg Bamberger Str.", "modes": ["tram", "bus"], "town": "Nürnberg", "platform": "", "lat": 49.483826, "lon": 11.059016,
      "arr": 1791148080, "dep": 1791148080, "arrDelay": 41, "depDelay": 41, "skipped": false, "to": "Dutzendteich" },
    …
  ]
}
```

| Field | Type | Meaning |
| --- | --- | --- |
| `realtimeAt` | time or null | when the realtime data the answer was made with are of, as for [`/api/line`](#get-apiline) |
| `line`, `mode` | | as for a vehicle |
| `listedMode` | string | only for a trip the timetable gives as another kind, see [Modes](#modes): that kind |
| `to` | string | where the trip sets out for: the destination at its first stop, which the title of its page has as well |
| `agency` | string | operator, from the timetable |
| `lineAt` | `[lat, lon]` | the place of its line: `at` for [`/api/line`](#get-apiline), which tells it from lines of its name in places apart |
| `realtime` | boolean | whether there is realtime data for this run |
| `source` | string or null | who provides the realtime data of the trip, where the feed says so |
| `cancelled` | boolean | the whole run is cancelled |
| `notes` | array of objects | notes of the feed about the trip, in the language of the feed, see below |
| `address` | string | the address of this run (#178), see [`/api/address`](#get-apiaddress) |
| `path` | array of numbers | the whole route as a flat list `lat, lon, lat, lon, …` |
| `stops[].station` | string | id for `/api/departures` |
| `stops[].name`, `platform` | string | name of the stop; platform, `""` if unknown |
| `stops[].modes` | array of strings | the [modes](#modes) that call at its station, in the order of that table, which the page draws it with as the map does: empty where it is beyond the area |
| `stops[].town` | string or null | the town its station is in, as in [`/api/search`](#get-apisearch); `null` where none is known. The page shows it below the name where the trip runs through more than one town and the name does not say it |
| `stops[].arr`, `dep` | time | arrival and departure according to the timetable |
| `stops[].arrDelay`, `depDelay` | delay or null | reported delays; `null` where nothing is known. Where the trip runs coupled with others, the delays all of them share (see `unit` of [`/api/vehicles`](#get-apivehicles)) |
| `stops[].skipped` | boolean | the run does not call here today |
| `stops[].to` | string | where the trip goes from this stop, as the operator gives it there; at the last stop the one it arrives with. The page shows the one of the stop ahead |

The expected time is the timetable time plus the delay.

A note is what an alert of the realtime feed says:

```json
{ "title": "Stuttgart-Degerloch: Haltestelle Peregrinastraße stadteinwärts entfällt",
  "text": "Noch bis voraussichtlich Sonntag, 18. Oktober 2026, wird die Haltestelle Peregrinastraße …",
  "severity": "info" }
```

| Field | Type | Meaning |
| --- | --- | --- |
| `title` | string or null | the headline the feed gives the alert, in one line; `null` where it has none or it is the same as the text |
| `text` | string | what the alert says, in full: it can be a word (`"Niederflur"`) or several pages, with line breaks (`\n`) between its lines and paragraphs |
| `severity` | string or null | how serious the feed says the alert is: `"info"`, `"warning"` or `"severe"`; `null` where it does not say |

Notes that warn come first, the severe ones before the others; the rest
follows in the order of the feed. With the feed of gtfs.de a warning is what
is wrong with a trip right now, such as the reason for a delay; what a
vehicle offers and what an operator announces is information.

## `GET /api/departures`

The departure board of a station. Keeps the fetching of the realtime feed
going.

| Parameter | Meaning |
| --- | --- |
| `station` | the id of the station, as [`/api/stations`](#get-apistations) and the stops of [a trip](#get-apitrip) have it |
| `at` | in place of the id, where the station is: `latitude,longitude` as [`/api/search`](#get-apisearch) lists it, in degrees, for example `at=49.44561,11.08299`. It is the station at that very place, not the nearest one |
| `open` | `1`: the page's first request for a stop it opens, which counts as a visit of its address where [visits are counted](configuration.md#counting-visits) |
| `lines` | only these lines and directions, comma-separated: `<mode>/<line>` for a line both ways, `<mode>/<line>~<next station>` for one direction, the names written as in addresses, e.g. `lines=subway/u1~nuernberg-weisser-turm,tram/4`. They are chosen before the departures are counted, so the 40 and the further ones are all of them (#164) |
| `directions` | `1`: also list the lines of the station and their directions (`directions` below), for choosing among them |
| `list` | `lines`: also list every line of the station with the next departure each way (`lines` below), of all lines, whatever `lines` chooses (#255) |
| `later` | `1`: also the departures after those listed, within the next two hours (`later` below), for while a connection is lost (#364) |
| `trip` | the id of a trip that calls at the station, as `/api/trip` takes it: the departures from its arrival there (`arrival` below, #428), with `call` |
| `call` | with `trip`: which of the trip's stops, counted from 0 as the `stops` of [`/api/trip`](#get-apitrip); a stop it calls at twice is two calls |
| `change` | with `trip`: the minutes to change, whole minutes from 1 to 60, the nearest of them for less or more; 3 where it is missing or no number |
| `since` | with `trip`: where the list from the arrival started when it was first asked for, in epoch seconds, as `arrival.start` said; a later start is not taken, so the list only ever starts earlier |
| `near` | `1`: also the departures of the stops close by (below), as with `trip`; the page asks so for as long as a stop is open from a trip |
| `pace` | with `trip` or `near`: the walking pace in km/h for the walks to those stops, as [`/api/journeys`](#get-apijourneys) takes it: 3, 4, 5, 6 or 7; 5 where it is another or none (#430) |
| `walk` | with `trip` or `near`: the longest walk to those stops in minutes, as `/api/journeys` takes it: 5, 10, 15, 20 or 30; 10 where it is another or none (#449) |

404 `{ "error": "station not found" }` for an unknown id and for a place
without a station.

```json
{
  "now": 1791148705,
  "realtimeAt": 1791148698,
  "id": "184578",
  "name": "Nürnberg Obere Turnstr.",
  "town": "Nürnberg",
  "lat": 49.45108,
  "lon": 11.066786,
  "notes": [],
  "path": "stop/nuernberg-obere-turnstr",
  "departures": [
    { "trip": "21032_20261004", "line": "4", "mode": "tram", "to": "Am Wegfeld", "platform": "", "planned": 1791148680, "delay": 0, "cancelled": false, "warnings": [] },
    { "trip": "671753_20261004", "line": "10", "mode": "tram", "to": "Dutzendteich", "platform": "", "planned": 1791148740, "delay": 41, "cancelled": false,
      "warnings": [{ "title": null, "text": "Technische Störung am Zug", "severity": "warning" }] },
    …
  ]
}
```

`realtimeAt` is when the realtime data the answer was made with are of, as
for [`/api/line`](#get-apiline), or `null`: a `delay` that is `null` means that
none is reported only where there are such data.

The board covers the next two hours with at most 40 departures from all
platforms of the station. Where those are fewer than ten, it goes on with
the next ones up to ten, from the next 24 hours: a quiet stop late in the
evening has its first departures of the morning. They are sorted by
expected time (`planned` + `delay`). A
departure stays on the board until 30 seconds after its expected time.
`to` is where it goes from this station, as the operator gives it for this
stop: it can be another place than where the trip set out for, such as
where a "via" is behind it.
`town` is the town the station is in, as in [`/api/search`](#get-apisearch), or `null` where
none is known; the page shows it below the name where the name does not say
it (#254). `path` is the address of the station's page, as
[`/api/address`](#get-apiaddress) describes it (#288).
`today` is what leaves the station on the service day it is (#289), as the
line below its name on the page says it: `date`, that day (yyyymmdd), which
the page lets go of in what it holds once it is over (#375); `first` and `last`, the times of
its first and last departure, `null` where nothing leaves it that day;
`allDay`, `true` where something leaves it at least every two hours, day and
night: such a day goes from midnight to midnight, and the page says that
instead of the two times (#436);
`lines`, how many lines leave it that day, and `all`, how many on any day
of the timetable; `twoKinds`, the names it has that day in more than one
kind, such as tram 4 and a bus 4 that stands in for it, whose badges on the
page then say their kind. Yesterday's service day counts while its last departure
after midnight is still to come.
`cancelled` is true when the run is cancelled or skips this station. `notes`
are notes of the feed about the station, such as a lift out of order, each
with a `title`, a `text` and a `severity` as for [a trip](#get-apitrip).
With `directions=1` the answer also has `directions`: every line that
leaves the station on any day of the timetable, with each of its directions
(#164). The feed says nothing of a direction, and the destinations of a
line vary from trip to trip, so a direction is a line with the station its
trips come to next; trips that end earlier on the same way are in it.

```json
"directions": [
  { "mode": "subway", "line": "U1", "next": "Nürnberg Weißer Turm", "to": "Langwasser Süd", "heading": 65, "key": "subway/u1~nuernberg-weisser-turm" },
  { "mode": "subway", "line": "U1", "next": "Nürnberg Gostenhof", "to": "Fürth Hardhöhe", "heading": 294, "key": "subway/u1~nuernberg-gostenhof" },
  …
]
```

| Field | Type | Meaning |
| --- | --- | --- |
| `next` | string | the next station of its trips from here |
| `to` | string | the destination most of them have here |
| `heading` | integer | where it leaves the stop: the bearing to `next` in degrees, clockwise from north |
| `key` | string | what `lines` takes for this direction |
| `also` | array of strings | only for a bus the timetable gives as another kind, see [Modes](#modes): the keys of that kind, which `lines` takes for it as well |

They are sorted by mode, then by line, then the busier direction first.

With `list=lines` the answer also has `lines`: every line that leaves the
station on any day of the timetable, each with the ways it goes from there
and the next departure each way (#255). A way is a direction as above,
named by the destination most of its trips have here; the directions of a
line with the same name are one way, as a train that leaves for one place
by several next stations goes there all the same. Its `departure` is the
next one within 24 hours that is not cancelled, as the board has it, which
may go somewhere else than the way is named after (a run that ends
earlier), or `null` where none leaves that way within 24 hours.

```json
"lines": [
  { "name": "U1", "mode": "subway", "agency": "VerkehrsAG Nürnberg", "at": [49.44, 11.06], "path": "line/verkehrsag-nuernberg/subway/u1",
    "ways": [
      { "to": "Langwasser Süd", "departure": { "trip": "816501_20261022", "line": "U1", "mode": "subway", "to": "Langwasser Süd", "platform": "", "planned": 1792669140, "delay": 0, "cancelled": false, "warnings": [] } },
      { "to": "Fürth Hardhöhe", "departure": { … } }
    ] },
  { "name": "N9", "mode": "bus", "agency": "VerkehrsAG Nürnberg", "at": [49.46, 10.99], "path": "line/verkehrsag-nuernberg/bus/n9",
    "ways": [{ "to": "Burgfarrnbach ü.Fürth Rathaus", "departure": null }, { "to": "Hauptbahnhof", "departure": null }] },
  …
]
```

| Field | Type | Meaning |
| --- | --- | --- |
| `at` | [latitude, longitude] | the middle of the line's stations, as [`/api/line`](#get-apiline) takes it |
| `path` | string | the address of the line's page |
| `ways[].to` | string | the destination most of its trips have here |
| `ways[].departure` | object or null | the next departure that way, as in `departures` |
| `ways[].facts` | object or null | how often it leaves here that way on the service day of `today` (#289): `first`, `last` and `runs` as `today` of a way in the `facts` of [`/api/line`](#get-apiline), one way of saying each number an hour in all of `lines`; `null` where it does not leave that way that day |
| `ways[].later` | array | only with `later=1`: the departures that way after `departure` within the next two hours, not cancelled, as in `departures` |

They are sorted by mode, then by line, then the busier way first. With
them comes `towns`: `towns`, the names of up to eight towns the lines go to, the
nearest first, and `more`, how many more there are.

With `later=1` the answer also has `later`: the departures after those in
`departures` within the next two hours, of the lines chosen where `lines`
chooses some, as in `departures` and with the delays known now; empty where
`departures` reach further, as at a quiet stop. The page asks for them now
and then, not with every refresh, and keeps them for while its connection is
lost, when they move up as others leave (#364). At the busiest stations of
Germany they are about 400 departures, about 5 KB compressed; with
`list=lines`, each way's as well, about twice that.

With `trip` and `call` the answer also has `arrival`, where the trip calls
at the station by that call (#428); not where it does not, or where the trip
is unknown or does not run that day.

```json
"arrival": { "line": "U1", "mode": "subway", "to": "Langwasser Süd", "planned": 1794832840, "delay": 120, "platform": "1", "start": 1794833040, "state": "ahead" }
```

| Field | Type | Meaning |
| --- | --- | --- |
| `planned` | integer | when the trip is to get there by its timetable, epoch seconds |
| `delay` | integer or null | the delay reported for its arrival there, in seconds, or `null` where none is |
| `platform` | string | the platform it gets to, as for a stop of [a trip](#get-apitrip) |
| `start` | integer or null | where the list starts: the minute the arrival is shown in (the planned time moved by the delay in whole minutes) plus `change` minutes, or `since` where that is earlier; `null` unless `state` is `ahead` |
| `state` | string | `ahead`; `arrived` once the expected arrival has passed; `skipped` where the trip skips the stop, `cancelled` where it is cancelled |

While the arrival is `ahead`, `departures` and `later` start at `start`,
or at now once that has passed: those shown to leave in its minute or after
it. Where `since` is the earlier, what leaves before the start the list
would have without it comes on top of the 40, so a busy station still lists
as many departures to change to. Each way of `lines` has its next departure
from that start without `since`. All of them leave out the trip itself
(its other runs, on other days, are other trips). Otherwise
they start at now, as without `trip`. Either way they include the
departures of the stops close by: those that something leaves from with a
way there of no more than 520 m on foot, nor more than `walk` minutes. All the
station's own departures are listed. A trip of a stop close by is listed
only where it goes on from there to a stop that is neither the station nor
one of them, as a town bus that loops back to where it started does, and only from the nearest of the
station and those stops where it does so: from where it needs the shortest
walk. Each departure of
such a stop has `stop`, the name of its stop, `station`, the id of it, `at`,
where it is as `[lat, lon]`, and `walk`, the walk there as
`{ metres, minutes }`, as a walk of [`/api/journeys`](#get-apijourneys) to it
has them. While the arrival is `ahead`, the list has those that leave
once the rider has walked there from `start`, so that the `change` minutes
are what is left after the walk (#430). The 40 then count the
station's own departures, and those of the stops close by in that time come
on top, up to 120 in all, so a busy station lists as far ahead as it would
alone. `directions` and `lines`
then cover their lines too, and `today` counts the lines of them
all, has the times of the day they make together, says `"nearby": true`, and has no `all`. `name`, `path` and the
rest stay those of the station asked for.

`warnings` of a departure are those of the notes of its trip that warn, the
ones with the `severity` `"warning"` or `"severe"`: what is wrong with it
right now, such as the reason for a delay. For most departures there are
none.

## `GET /api/footpaths`

The footpaths around a stop, for a page to find the walk from where its
visitor is by itself (#449): where that is goes to no server. The page says
only in which square of about a kilometre the stop next to them is, and gets
what is on the way from anywhere such a stop is the nearest one. Does not touch
the realtime feed, and the server logs nothing of it.

| Parameter | Meaning |
| --- | --- |
| `at` | `lat,lon` in that square; it is taken as its middle, to 0.01 degrees |
| `reach` | how far one walks at the most, in metres: taken as the next step of 500, from 500 to 3500; 1000 without it |

```json
{
  "at": [49.45, 11.08],
  "radius": 2301,
  "nodes": [-1204, -388, 3, 21, …],
  "links": { "from": [0, 0, 1, …], "to": [1, 4, 2, …], "points": [0, 2, 0, …] },
  "steps": [4, 11, -2, 9, …],
  "stops": [[-439, 299, -325, 206, -263, 284, …], …]
}
```

Places are in units of 0.00001 degrees, about a metre, latitude first.

| Field | Type | Meaning |
| --- | --- | --- |
| `at` | array | the middle of the square, `[lat, lon]` in degrees |
| `radius` | number | how far around it the footpaths are complete, in metres. A walk that leaves this circle may be there without being in the answer |
| `nodes` | array | the places where footpaths meet or end, `lat, lon, …`: the first from `at`, each of the others from the one before |
| `links` | object | the footpaths between two nodes: `from` the number of the one, as what it is more than that of the link before; `to` how much more the number of the other is; `points` how many points are between them |
| `steps` | array | those points of all links one after the other, `lat, lon, …`: each from the one before, the first of a link from its `from` |
| `stops` | array | the stations on them whose platforms are elsewhere than the station itself: of each its place, as [`/api/stations`](#get-apistations) has it, and those of its platforms, all from `at` |

A footpath is as long as its line. The answer is the smaller the fewer
footpaths there are: with 1000 m some 25 kB compressed around most stops and
about 100 kB in the middle of a large city, with 2500 m or more up to 200 kB. It
has no more than about 40,000 nodes: where there are more, `radius` is what is
left with them. Without any, as on an instance that reads no
OpenStreetMap, `radius` is 0 and the lists are empty.

400 `{ "error": "at is needed" }` where it is missing or no place.

## `GET /api/journeys`

The connections from one station to another (#429): up to five, leaving
within the next 24 hours, or the last three that are there by a time or
before the end of a night (#470), in the order they leave. Keeps the fetching
of the realtime feed going.

| Parameter | Meaning |
| --- | --- |
| `from`, `to` | the two stations: the id of each, as [`/api/departures`](#get-apidepartures) takes `station`, or where it is, `latitude,longitude`, as it takes `at` |
| `change` | the minutes to change, as `/api/departures` takes them: whole minutes from 1 to 60, the nearest of them for less or more; 3 where it is missing or no number |
| `walk` | the longest walk the rider wants, in minutes: to the first ride, for a change and after the last ride, each by itself; 5, 10, 15, 20 or 30; 10 where it is another or none (#449) |
| `pace` | the walking pace in km/h: 3, 4, 5, 6 or 7; 5 where it is another or none |
| `without` | the kinds of transport to leave out, with a comma between them: any of the [modes](#modes); anything else is passed over (#457) |
| `since` | leaving no earlier than the minute of this, in epoch seconds; now where it is earlier, missing or not a number, and a year ahead at the most. To ask for the next connections, `later` of the answer before |
| `arrive` | there by the minute of this, in epoch seconds: the last three connections that are, of those leaving from `since` on and within the 24 hours before it. Where none is, those from `since` on, or from 24 hours before, with `inTime` `false` (#470) |
| `last` | the last three connections of the night from this date (`yyyymmdd`) to the next, see below (#470). Not with `arrive` or `before`; one that is no date is as none |
| `before` | the last five connections leaving before this, in epoch seconds, from `since` on; with `arrive` those of them that are there by then. To ask for the ones before a list, `earlier` of it |

400 `{ "error": "from and to are needed" }` where one is missing, and
`{ "error": "from and to are the same" }`; 404 `{ "error": "station not found" }`
for an id that is no station of the timetable (a platform is none); 503
while the search cannot be made, as right after a new timetable has been
loaded, or while 20 questions wait for it already. Where somebody goes is theirs: the server logs nothing of it.

An answer, with the first of its five connections:

```json
{
  "now": 1797840000,
  "realtimeAt": 1797839968,
  "from": { "id": "93194", "name": "Nürnberg Plärrer", "town": "Nürnberg", "lat": 49.44809, "lon": 11.0648, "modes": ["subway", "tram", "bus"], "path": "stop/nuernberg-plaerrer" },
  "to": { "id": "332347", "name": "Erlangen", "town": "Erlangen", "lat": 49.59589, "lon": 11.00201, "modes": ["bus", "suburban", "regional", "longdistance"], "path": "stop/erlangen" },
  "path": "stop/nuernberg-plaerrer/to/erlangen",
  "connections": [
    {
      "departure": 1797840240,
      "arrival": 1797843000,
      "changes": 1,
      "path": "c/1mhddt9byd565w2twbwd9snxs9c62kkps60ncp6",
      "legs": [
        {
          "kind": "ride",
          "trip": "2716400051_20261221",
          "line": "U1",
          "mode": "subway",
          "to": "Langwasser Süd",
          "from": { "station": "184577", "name": "Nürnberg Plärrer", "platform": "1", "call": 11, "dep": 1797840240, "depDelay": null, "lat": 49.44809, "lon": 11.0648 },
          "until": { "station": "184578", "name": "Nürnberg Hbf", "platform": "2", "call": 13, "arr": 1797840480, "arrDelay": 60 },
          "change": null,
          "rideOn": false
        },
        { "kind": "walk", "from": { "station": "184578", "name": "Nürnberg Hbf" }, "to": { "station": "9001", "name": "Nürnberg ZOB" }, "metres": 540, "minutes": 7 },
        {
          "kind": "ride",
          "trip": "FLX-063_20261221",
          "line": "063",
          "mode": "bus",
          "to": "Warszawa Zachodnia",
          "from": { "station": "9001", "name": "Nürnberg ZOB", "platform": "", "call": 0, "dep": 1797841200, "depDelay": 0, "lat": 49.44752, "lon": 11.08636 },
          "until": { "station": "9002", "name": "Regensburg Hbf", "platform": "", "call": 1, "arr": 1797843000, "arrDelay": null },
          "change": 4,
          "rideOn": false
        }
      ]
    }
  ],
  "also": [],
  "walk": null,
  "later": 1797844860
}
```

| Field | Type | Meaning |
| --- | --- | --- |
| `realtimeAt` | time or null | when the realtime data the search counted are of, as for [`/api/line`](#get-apiline) |
| `from`, `to` | object | the two stations: `id`, `name`, `town` (`null` where none is known), `lat`, `lon`, `modes` as [`/api/stations`](#get-apistations) has them and `path`, the address of its page (#430) |
| `path` | string | the address of the page with these connections, from where the instance is: `stop/nuernberg-plaerrer/to/erlangen` |
| `connections` | array | the connections, in the order they leave; none where the 24 hours hold none |
| `also` | array | beside them connections for a rider who starts near `from`, not at it, up to ten, each as those (see below, #449) |
| `departure`, `arrival` | integer | when the connection leaves the station `from` (with a walk at the start, when that walk begins) and gets to `to` (with a walk at the end, when it ends), as expected with the delays reported, epoch seconds |
| `changes` | integer | how many times the rider changes; riding on in the same vehicle is none |
| `legs` | array | the rides and walks in their order |
| `path` | string | in a connection its own address (#430), short enough to be passed on in a message (#477), see [`/api/address`](#get-apiaddress) |
| `start` | string | in a connection the address of the stop its first ride leaves from, which is another than `from` where it begins with a walk |
| `walk` | object or null | `{ metres, minutes, path }` where `to` is a walk of no more than `walk` minutes away, or of 30 where there are no connections: the walk alone, as long as a walk below says, apart from the connections, and its way for a map as in [`/api/connection`](#get-apiconnection) |
| `later` | integer or null | `since` for the next connections; `null` where the 24 hours hold no more |
| `earlier` | integer or null | `before` for the connections before these; `null` where none leaves from `since` on, or from now on |
| `inTime` | boolean | only with `arrive`: whether these connections are there by then, or the next ones, as none is |
| `last` | object | only with `last`: what comes after these connections, or that they are not the last ones, see below |

A rider who is near the station `from`, not at it, may be too far from the
stop a connection walks to first, or close to another one. `also` has what
such a rider needs beside the connections, in the order they leave: where
some connections begin with a walk, those without one that leave in the same
time, before `later`, though another of the connections leaves later and
arrives earlier; and where there are no connections, those that begin with a
walk longer than `walk`, up to twice as long and 30 minutes at the most. So
with `arrive` or `last`, where none is there by then, or that night: the last
ones that begin with such a walk and are. The server gives them to every question: it neither asks nor is told where a
rider is (#449).

A ride (`"kind": "ride"`):

| Field | Type | Meaning |
| --- | --- | --- |
| `trip` | string | the id of the trip, as [`/api/trip`](#get-apitrip) takes it |
| `line`, `mode`, `to` | string | its line, [mode](#modes) and where it goes, as at a stop of the trip |
| `from`, `until` | object | where the ride begins and ends: `station`, `name` and `platform` as a stop of a trip has them, `call`, which of the stops of the trip it is, from 0, and `dep` and `arr` as planned, epoch seconds, with `depDelay` and `arrDelay` the delays reported in seconds, `null` where none is; `from` with `lat` and `lon` as well, where the platform it leaves from is |
| `change` | integer or null | the minutes from the minute the arrival before is shown in (the planned time moved by the delay in whole minutes), and the walk after it, to the minute this departure is shown in, as the page counts the minutes to change from an arrival (#428), and at least 1 where there is a whole minute between them; `null` for the first ride and for riding on |
| `rideOn` | boolean | the vehicle of the ride before goes on as this trip (`block_id` in the timetable): the rider stays on, needing no minutes to change |
| `stranded` | object or null | what missing the change to this ride leaves, only where nothing more is there that night, see below (#470); `null` only in [`/api/connection`](#get-apiconnection) |
| `twoKinds` | `true` | only where the station `from` has the name of the line in more than one kind that day, such as tram 10 and bus 10 |

A walk (`"kind": "walk"`) from one station to another: `from` and `to` with
`station` and `name`, `metres` how long the shortest way between two of their
platforms is on the footpaths and streets of OpenStreetMap, to 10 m, and
`minutes` how long that takes at the pace, in whole minutes, rounded up. Where
there is no footpath near one of the two, or the instance has no
OpenStreetMap extracts, the way is reckoned from the straight line, 30 %
longer (#449).

The last connections of a night (`last`, #470) are those before the longest
pause between two arrivals in it, of the pauses that are over two hours long,
over midnight or from before 5 in the morning on, and begin from now on. What
leaves late and waits at a change for the first train of the morning is so no
last connection, but a later one. In the answer `last` is:

- `{ "until": 1797910440 }`: nothing leaves after these connections until
  then; `null` where nothing does within 24 hours. Without connections, nor any
  in `also`, there are none that day;
- `{ "after": 1797912000 }`: some do, but wait on the way for the morning: all
  the later ones arrive after this full hour. After 5 in the morning, where
  the longest pause has begun already, but others are still there that night:
  then these are the last ones of the rest of it;
- `{ "gone": true }`: the last one has left, nothing more is there before 5 in
  the morning, and these are those from now on;
- `{ "allNight": true }`: there is no such pause, so no last one, and these are
  those from midnight on, or from now on where it is later.

What missing a change leaves (`stranded`, #470) is said of a ride one changes
to where nothing else is at `to` before midnight, nor within two hours after
the connection would have been there. Any other way counts, from the stop one
gets on at and the one got off at, with a minute to change and walks of up to
30 minutes, whatever `change`, `walk` and `without` are, also walking all the
way from there. On the last day of the timetable nothing is said, as it does
not know what goes after midnight. It is
`{ "until": 1797910440, "arrival": 1797913500 }`: when the next vehicle leaves,
and when one is there. Where none leaves within 24 hours, `until` is `null` and
`arrival` missing; where the next one still leaves that night and waits on the
way for the morning, there is `arrival` alone. When one is there goes by
`change`, `walk` and `without`, as the next connection a rider then finds
does; where none of those is there within a day, by any other way.

How the connections are found:

- **Rides and changes.** The search finds, from a time on, the earliest
  arrival with one ride, with two and so on, up to eight rides. A connection
  with one change more is offered only where it arrives at least 10 minutes
  earlier than each with fewer. Each then leaves as late as it can and still
  arrives as early, so that none begins with a long wait on the way. The next
  search starts a minute after the earliest of them.
- **Changing.** At a station the rider needs `change` minutes from an arrival
  to a departure; the minute of an arrival is never enough. Stations no more
  than `walk` minutes apart can be walked between: at a
  change the walk and then `change` minutes, at the start or the end the walk
  alone. Where `to` is a walk away itself, only rides that spare a part of
  that walk are offered beside it (`walk`): none with as many minutes on foot,
  or more.
- **Live data.** The times are those expected with the delays reported; a
  cancelled trip is not used, and at a stop a trip skips nobody gets on or
  off. Answers are kept for 30 seconds, so delays can be that old; one made without realtime data only until there are some.

## `GET /api/connection`

One connection as it is now (#430): the same rides, whatever has become of
them. Keeps the fetching of the realtime feed going.

| Parameter | Meaning |
| --- | --- |
| `rides` | its rides, one to eight, with a comma between them: `<trip>.<call>.<call>`, the id of the trip and which of its stops one gets on and off at, as `trip`, `from.call` and `until.call` of a ride of [`/api/journeys`](#get-apijourneys) have them |
| `from`, `to` | the two stations it is between, as `/api/journeys` takes them |
| `pace` | the walking pace, as `/api/journeys` takes it |
| `change`, `walk`, `without` | the minutes to change, the longest walk and the kinds of transport left out, as `/api/journeys` takes them, for what missing a change leaves (`stranded`); its own rides stay whatever they are |

```json
{
  "now": 1797840060,
  "realtimeAt": 1797840028,
  "from": { "id": "93194", "name": "Nürnberg Plärrer", … },
  "to": { "id": "332347", "name": "Erlangen", … },
  "list": "stop/nuernberg-plaerrer/to/erlangen",
  "path": "c/1mhddt9byd565w2twbwd9snxs9c62kkps60ncp6",
  "connection": { "departure": 1797840240, "arrival": 1797843000, "changes": 1, "path": "…", "legs": [ … ] },
  "rides": [
    { "trip": "2716400051_20261221", "realtime": true, "cancelled": false, "path": [49.44809, 11.0648, …], "stops": [ … ], "before": { "path": [49.44201, 10.94879, …], "calls": [[0, -1140], [9, -1020], …] } },
    …
  ],
  "vehicles": [{ "id": "2716400051_20261221", "from": 1797840240, "until": 1797840480 }, …]
}
```

| Field | Type | Meaning |
| --- | --- | --- |
| `realtimeAt` | time or null | when the realtime data the answer was made with are of, as for [`/api/line`](#get-apiline) |
| `from`, `to` | object | the two stations, as `/api/journeys` has them |
| `list` | string | the address of the page with the connections between them |
| `path` | string | the address of the page with this connection |
| `connection` | object | the connection, as one of `/api/journeys`; a walk of it has its way as `path` as well, `[lat, lon, lat, lon, …]`, from the platform where the ride before it ends to the one the next ride leaves from (#449). No `path` where there is no way on the footpaths: the walk is then reckoned from the straight line |
| `rides` | array | what [`/api/trip`](#get-apitrip) says of each ride, in their order, from where one gets on to where one gets off: `realtime`, `cancelled` and `stops` as there, and `path`, the way between them; `before`, how its vehicle gets to where one gets on, as in [`/api/ways`](#get-apiways), `null` where its trip begins there and once it has left |
| `vehicles` | array | the vehicles under way on the lines of its rides, in either direction, as far as they are or come between the stops where one gets on and off: `id` as in [`/api/vehicles`](#get-apivehicles), and `from` and `until`, the times it is there, so that a map can make it stand out for as long. One that is there twice is in the list twice |

No other connection is searched for: where a ride is late, `change` of the one after it
can fall below the minutes to change and below 0, and then it leaves before
one is there. A trip that is cancelled, or passes the stop where one gets on
or off, has the times it would have; its stops in `rides` say so.

Only what missing a change leaves is looked for, for the changes to come: a
ride one changes to has `stranded`, as in `/api/journeys`, or `null` where
something else goes in time (#470). Where the search has no answer to that
within 0.4 seconds, as it may be busy with another question, the ride is
without it.

400 `{ "error": "rides are needed" }` where they are missing, more than
eight or not written so, and as `/api/journeys` for `from` and `to`; 404
`{ "error": "station not found" }`, and `{ "error": "connection not found" }`
where the timetable does not have one of the trips on its day, or they are no
connection of these two stations: no more than 3.5 km to walk to the first ride,
between two and after the last, half an hour at the fastest pace, however short
the longest walk of whoever opens it is. The server logs nothing of it.

## `GET /api/ways`

The ways of several connections between the same two stations at once, for a
map that shows all those of a list (#438). Those of a list are mostly of the
same lines, which take the same way from one trip to the next: each way is in
the answer once. Of the timetable alone, so it is the same as long as that is.

| Parameter | Meaning |
| --- | --- |
| `rides` | the rides of a connection as for [`/api/connection`](#get-apiconnection); given once for each connection, up to eight |
| `from`, `to`, `pace` | as for `/api/connection` |

```json
{ "connections": [{ "rides": [0, 1], "walks": [null, null, [49.59601, 11.0019, …]], "before": [0, null] }, null], "ways": [{ "mode": "subway", "path": [49.44809, 11.0648, …], "stops": [{ "station": "544129", "lat": 49.44809, "lon": 11.0648 }, …] }, …], "before": [{ "path": [49.44201, 10.94879, …], "calls": [[0, -1140], [9, -1020], …] }] }
```

| Field | Type | Meaning |
| --- | --- | --- |
| `connections` | array | one entry for each `rides`, in their order; `null` for one the timetable does not have |
| `connections[].rides` | array | for each of its rides the index of its way in `ways` |
| `connections[].walks` | array | the ways of its walks, `[lat, lon, lat, lon, …]`: one entry for the walk before each ride and one for the walk after the last, `null` where there is none, or no way on the footpaths |
| `connections[].before` | array | for each of its rides the index in `before` of how its vehicle gets to where one gets on, `null` where its trip begins there |
| `ways` | array | `mode`, the [kind of transport](#modes); `path`, the way from where one gets on to where one gets off, `[lat, lon, lat, lon, …]`; and `stops`, the places of these two, each with the id of its station |
| `before` | array | the ways of the vehicles to where one gets on, once for all trips that run there alike: `path`, from where the trip begins to there, `[lat, lon, lat, lon, …]`, and `calls`, for each stop before that one which point of `path` it is, from 0, and the seconds from when the vehicle leaves there to when it leaves this stop by the timetable, below 0 |

400 `{ "error": "rides are needed" }` without any, with more than eight, or
where one is not written so, and as `/api/journeys` for `from` and `to`; 404
`{ "error": "station not found" }`. The server logs nothing of it.

## `GET /api/address`

What the address of a stop, a line or a trip names now. The page at such
an address has this answer written into it, with the first answer of its
details (#333); the page asks for it where it goes to such an address
itself, as with Back ([Addresses](architecture.md#the-page)):
the ids of a feed change with every timetable, so a stop is named by its
name and its town, and by a number where stops of the name are more than
one in a town, a line by its operator, its kind and its name, and by its
place where lines of that name are in places apart, and a trip by its line,
its day and when and where it starts.

| Parameter | Meaning |
| --- | --- |
| `path` | the address from where the instance is: `stop/<name>`, with `/<number>` after it where stops of the name are more than one in a town (see below), or as addresses of stops were written until #288, `stop/<name>@<latitude>,<longitude>` with the place to four decimals; `line/<operator>/<kind>/<name>`, with `@<latitude>,<longitude>` after it where lines of the name are in places apart; or `trip/<operator>/<kind>/<line>/<YYYY-MM-DD>/<HHMM>-<first stop>`, the day and the time those of the clock where the instance is, of the planned departure from its first stop; `stop/<name>/to/<name>` for the connections between two stops, each name as in its own address, with its number (#430); or `c/<code>` for one of them, in letters and digits (#477), or as addresses of connections were written until then, after that of the list `/<YYYY-MM-DD>` and for each ride, up to eight, `/<HHMM>-<line>/<name>/<name>`: when it is planned to leave, and the stops where one gets on and off |

```json
{ "type": "stop", "name": "Nürnberg Plärrer", "lat": 49.44809, "lon": 11.0648, "path": "stop/nuernberg-plaerrer" }
```

```json
{ "type": "line", "name": "U1", "mode": "subway", "agency": "VerkehrsAG Nürnberg", "at": [49.44391, 11.0599], "path": "line/verkehrsag-nuernberg/subway/u1" }
```

```json
{ "type": "trip", "id": "671753_20261004", "path": "trip/verkehrsag-nuernberg/tram/10/2026-10-04/1546-nuernberg-am-wegfeld" }
```

```json
{ "type": "journeys", "from": { "name": "Nürnberg Plärrer", "lat": 49.44809, "lon": 11.0648, "path": "stop/nuernberg-plaerrer" }, "to": { "name": "Erlangen", "lat": 49.59589, "lon": 11.00201, "path": "stop/erlangen" }, "path": "stop/nuernberg-plaerrer/to/erlangen" }
```

```json
{ "type": "connection", "rides": "2716400051_20261221.11.13,FLX-063_20261221.0.1", "from": { "name": "Nürnberg Plärrer", … }, "to": { "name": "Erlangen", … }, "list": "stop/nuernberg-plaerrer/to/erlangen", "path": "c/1mhddt9byd565w2twbwd9snxs9c62kkps60ncp6" }
```

From a stop to itself it names the stop. Of a connection, `rides` is what
[`/api/connection`](#get-apiconnection) takes and `list` the address of the
connections between its two stops. The rides are found by their lines, their
times and their stops, so also in a later timetable. Where one is not found,
or the connection has run and the realtime feed no longer has all its trips,
the answer is that of the list, `"type": "journeys"`, with `ran` where the
time in the address is past: when the connection was to leave, in epoch
seconds. What stands in a code and how it is found again is in
[architecture.md](architecture.md#the-page) ("The address of a connection").

The address of a stop is its name as the title of its page has it: with
its town after it where the name does not say it, `stop/bruck-er-rotes-kreuz-erlangen`
for "Bruck/ER Rotes Kreuz" in Erlangen. So it stays when a new timetable
moves the stop by some metres (#288). Stops of a name in several towns have
the town after the name, or its district where towns of one name are among
them, all but those in the town of the busiest:
`stop/altdorf-friedhof-landkreis-esslingen`. Stops of a name in one town
further apart than the platforms of one stop (#299) have a number after the
name from the second on, `stop/lingen-moss/2`, which they keep from one
timetable to the next. The stop is the one whose address it is, or was
before; else of those whose addresses have that name, without a place in
it the one of the lowest number, with one the nearest up to 1 km away; else
the same of those of that name, as addresses had it before; else one of any
name within 10 m of the place. `lat` and `lon` are its place as
`/api/departures` takes it with `at`. Of lines of a name in places apart
the line is the one whose address it is, else the one nearest the place in
it, and without a place the busiest; `at` is its place as `/api/line`
takes it. The operator in the address of a line or a trip is its name as
`agency.txt` gives it, without a code before it: a first word of six
letters and digits with a digit in it, as "800714 DB Regio AG Bayern" has
(#305). An address of a line that a newer timetable names otherwise names
it still: of a line on rails whose kind the feed has changed, the line of
that operator and name of the one other kind on rails (#302); of a line
whose operator's name has gained or lost words before it, the lines of that
kind and name of the operators whose name in an address ends with the one
asked for, or that it ends with. A trip is the run of its line that leaves its first stop at that
day and time, from the stop of that name, else the only run of the line
that leaves then; `id` is its id for [`/api/trip`](#get-apitrip), which
lasts as long as the timetable. `path` is the address of what was
found as it is now, which may differ from the one asked for. A name in an
address is written in small letters, with ä as ae and the words joined by
hyphens; the kind of a line is one of the [modes](#modes). 404
`{ "error": "not found" }` for an address that names nothing; of the
connections between two stops with `gone`, the address of the one that is
not in the timetable: `{ "error": "not found", "gone": "stop/erlangen" }`
(but for a `c/<code>`, which has no names in it).

## Knots

The realtime feed has no vehicle positions. The server works out where each
vehicle should be and sends that as knots: a flat array of triples

```text
[time, latitude, longitude, time, latitude, longitude, …]
```

A client finds the two knots around the current server time and interpolates
linearly between them. Two successive knots with the same position mean the
vehicle is standing at a stop.

- **Full form** (with `bbox`, without `detail`): the knots follow the
  route geometry. They start at or before `now` and reach at least 90 seconds
  ahead, or to the end of the trip. A client therefore has to ask again well
  within 90 seconds; the page does so every 10.
- **Reduced form** (`detail=lite`): the position now, the position in 60
  seconds, and between them as few knots as a map at that `zoom` can do with:
  those without which the vehicle would at some moment be drawn more than a
  quarter of a pixel off, as where it stops or turns. Without a `zoom` they
  are those for zoom 12. It is meant for zoomed-out views with many vehicles,
  where most of the route geometry is smaller than a pixel.
- [The smallest form](#the-smallest-form) (`detail=minimal`) has the same
  positions, written as whole numbers and not as knots.

`positionAt` in `public/app.js` is a reference implementation.

## Modes

| Id | Meaning |
| --- | --- |
| `subway` | underground (U-Bahn) |
| `tram` | tram |
| `bus` | bus |
| `suburban` | suburban train (S-Bahn) |
| `regional` | regional train |
| `longdistance` | long-distance train |
| `coach` | long-distance bus, see [below](#long-distance-buses) |
| `ferry` | ferry |
| `cable` | cable car and monorail: also funiculars, suspension railways such as the one of Wuppertal, and rack railways |
| `other` | anything else |

The mode comes from the GTFS `route_type` of the line. All trains share one
route type, so the three kinds of train are told apart by the name of the
line, see
[Other feeds and other countries](configuration.md#other-feeds-and-other-countries).
Ferries are route type 4, cable cars and monorails 5, 6, 7 and 12 (the feed of
Germany gives all of them the type of a funicular, 7), trolleybuses (11) are
buses, and the extended route types of the same things count likewise. A line
named U and a number (`U1`, `U 43`) is a `subway` also where the feed gives
it the route type of a tram: so are all U-Bahn and Stadtbahn lines called in
Germany and Austria, and their route type changes from one version of a feed
to the next.

A line the timetable gives as a `tram` or a `subway` is a `bus` where
fewer than 6 in 10 of its stops are within 30 m of a railway track of any
kind in the OpenStreetMap data (#358): rail and light rail, U-Bahn, tram,
narrow gauge, monorail, funicular. Feeds have given whole networks of buses
the route type of a tram from one version to the next. A stop counts only
where the map data reaches it, and without OpenStreetMap data every line
keeps its kind. Such a line and its trips say the kind the timetable gives
(`listed` of [`/api/line`](#get-apiline), `listedMode` of
[`/api/trip`](#get-apitrip)), and `/api/line` and the addresses find it
by that kind as well.

### Long-distance buses

A long-distance bus is a `coach`, not a `bus`, as a ticket for local transport
is none for it (#457). The route type of a coach service (200 to 299) says so;
most feeds give it the one of any other bus. It is then told by where it goes:
a line with a trip that has two stops at least 110 km apart as the crow flies,
and at least 10 km between one stop and the next for half of its stretches. A
bus that has the name of a regional train (`RE1`, `S3`) is none.

Such a line and its trips say that the timetable gives them as a `bus`
(`listed` and `listedMode`, as above), and `/api/line` and the addresses find
it by that kind as well: a link or a favourite made while they were buses
still leads to it.

## Stability and licence

There is no version in the path. The project follows semantic versioning:
removing or renaming an endpoint or a field counts as a breaking change, and
every change to the API is listed in the [changelog](../CHANGELOG.md).

Netnou is still at version 0.x, where the API is not settled: a breaking
change can come with any new minor version (0.3 to 0.4) and is marked as
breaking in the changelog. Patch versions (0.3.1 to 0.3.2) do not break.

What the API returns is derived from the timetable and realtime feeds and
from OpenStreetMap and stays under their terms; with the default sources
those are CC BY-SA 4.0 and ODbL 1.0
(see [THIRD-PARTY-NOTICES.md](../THIRD-PARTY-NOTICES.md)).
