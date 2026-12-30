# Architecture

How Netnou turns a timetable, a list of delays and a road map into moving
vehicles. Read this before changing the server; the comments in the code
assume its terms.

- [Overview](#overview)
- [Why positions are computed](#why-positions-are-computed)
- [Modules](#modules)
- [The area](#the-area)
- [Import](#import)
- [Route geometry](#route-geometry)
- [Realtime](#realtime)
- [Connections](#connections)
- [Failures and retries](#failures-and-retries)
- [Caches and format versions](#caches-and-format-versions)
- [The page](#the-page)
- [Known limits](#known-limits)
- [Glossary](#glossary)

## Overview

```mermaid
flowchart LR
  feed[(GTFS timetable<br>zip, whole country)] --> worker
  osm[(OpenStreetMap<br>extracts)] --> worker
  subgraph server [Node.js process]
    worker[import worker<br>thread] --> dataset[(dataset.bin)]
    dataset --> timetable[Timetable<br>in memory]
    dataset --> rt
    rt[realtime thread] --> snapshot[delays per trip]
    dataset --> js[connections<br>thread]
    snapshot --> js
    timetable --> api[HTTP API]
    snapshot --> api
    js --> api
  end
  realtime[(GTFS-Realtime<br>feed)] --> rt
  api --> page[page in the browser]
  tiles[(map: style and<br>vector tiles)] --> page
```

One Node.js process does everything. A worker thread cuts the nationwide
timetable down to the area and computes the route geometry; the result is one
file. The main thread loads that file into memory and answers the API. While
somebody is looking, another thread fetches the realtime feed and reads it
against the same memory. A third searches the connections from one station
to another there (#429), when somebody asks for them, with the delays the
realtime thread read. The page asks every ten seconds where the vehicles
in view will be and animates them in between.

There is no database and there are no npm dependencies at run time: the zip,
CSV, Protocol Buffers and OpenStreetMap PBF formats are read by small readers
in `server/lib`, each limited to what this project needs.

## Why positions are computed

The realtime feed of gtfs.de carries trip updates (delays) and alerts, but no
vehicle positions. A position is therefore derived:

1. For every stop of a trip, the expected arrival and departure are the
   timetable times plus the reported delay. A delay carries forward to later
   stops until the feed says otherwise. The times are forced to be
   non-decreasing.
2. Between two stops the vehicle moves along the route geometry of that
   hop in the time the timetable gives it, slower where its roads or tracks
   are slow and faster where they are fast (see *Speeds* below). Where there
   is no route it moves at constant speed along a straight line.
3. Without realtime data for a trip, the timetable alone is used. The page
   marks such a vehicle with a question mark while others have a delay
   reported. Without any realtime data it says so once, as a warning in the
   header card.
4. Trains that run coupled are a trip each, in the timetable and in the
   feed, and the feed may report a delay for one portion and not for the
   others. One train cannot be at two places: on the way the portions share
   from one stop to the next, all of them get the same delay at either end.
   What the feed reports for that stop itself counts before what is carried
   forward from an earlier stop. Of those that count it is the delay most
   portions have, and the largest where as many have one as the other. A
   portion the feed has no word on gets what the others say for that way.
   The delays of a trip, at its stops and on a departure board, are these
   too, so that they agree with the map.

The server does not send positions but *knots*: points in time and space along
the way ahead (see [Knots](api.md#knots)). The browser interpolates, so the
animation is smooth without a request per frame.

## Modules

Server (`server/`):

| File | Responsibility |
| --- | --- |
| `index.js` | HTTP server: static files, the API, the page at the address of a stop, a line or a trip, security headers, start and shutdown |
| `config.js` | reads and checks the settings (`loadConfig`) |
| `lib/area.js` | the area as a grid of cells with their distance to it (`Area`, `NEAR`) |
| `lib/feed.js` | keeps the timetable current: version check, download, worker, retries (`FeedUpdater`) |
| `lib/import-worker.js` | worker thread: import, route geometry, the towns of the stations, the walks between them, writing the dataset |
| `lib/importer.js` | cuts the GTFS feed down to the area and stores what repeats in it once (`buildDataset`); documents the dataset layout |
| `lib/dataset.js` | the dataset as a binary file (`writeDataset`, `readDataset`), loaded into memory that threads share (`loadDataset`, `datasetFrom`), texts as one block (`Texts`) and lists that are stored once (`SharedLists`) |
| `lib/zip.js`, `lib/csv.js` | read entries straight out of the zip (including zip64) and split CSV lines |
| `lib/osmpbf.js` | reads an `.osm.pbf` extract, the ways first and then the places of their nodes: its roads and tracks or its footpaths (`readPbfWays`) and its administrative borders (`readPbfBoundaries`) |
| `lib/network.js` | builds routable networks from the ways (`classifyWay`, `buildNetworks`), cuts the roads of a country into tiles (`tilesOf`, `windowOf`) and finds paths (`Network`) |
| `lib/shapes.js` | route geometry for every hop (`loadNetworks`, `buildSegments`) |
| `lib/footpaths.js` | the network one can walk on (`footWay`, `buildFootpaths`), kept in a file of which only the tiles around a place are read (`Footpaths`); the shortest ways on it are found by `FootNetwork` in the page's file of the same name |
| `lib/walks.js` | the walks between stations: how long the way from each to those around it is, kept from one import to the next (`buildWalks`), and the way of one of them for the map (`WalkWays`) |
| `lib/own-walk.js` | the footpaths around a stop, for the page to find the walk from where its visitor is (`OwnWalks`), for `/api/footpaths` |
| `lib/memory.js` | gives the memory of large lists back as soon as they are done with (`giveBack`) |
| `lib/kept-routes.js` | the routes of the hops, kept from one import to the next by the places of their stops (`KeptRoutes`) |
| `lib/towns.js` | which town a station is in: the towns among the borders of the extracts with their districts (`townsAmong`), kept between imports, and the town around a place (`townsOf`) |
| `lib/timetable.js` | the loaded dataset and the queries of the API (`Timetable`), and the part of it that realtime data is matched against (`Schedule`); finds the trains that run coupled (`findSharedWays`) |
| `lib/coaches.js` | tells the long-distance buses from the others by where they go (`findCoaches`): the feed gives them the route type of a bus, and a list of operators would be out of date with the next one |
| `lib/realtime.js` | says when the realtime feed is fetched (`RealtimePoller`), matches it to the trips and gives the portions of a coupled train the same delays where they share their way |
| `lib/realtime-worker.js` | the thread that fetches the feed, reads it and matches it |
| `lib/journeys.js` | the search for connections (`Journeys`): the routes of the timetable with their trips in order, lower bounds of the time to a destination, the earliest arrivals by number of rides with live data, and the connections of an answer, each from its latest departure |
| `lib/journeys-thread.js` | starts the thread that searches connections for the timetable in use, hands it one question at a time and the live data when it has changed, keeps answers 30 s (`JourneyThread`); the answer of `/api/journeys` (`answerOf`) |
| `lib/connection.js` | one connection as it is now, put together again from its rides without a search (`connectionOf`), and the way of its walks (`waysOnFoot`), for `/api/connection`; the ways of several at once (`waysOf`), for `/api/ways` |
| `lib/journeys-worker.js` | the thread that searches connections over the dataset's shared memory |
| `lib/snapshot.js` | the realtime data of one fetch in columns: filled while the feed is read (`Gathering`), read by the timetable (`Snapshot`) |
| `lib/search-list.js` | the list the page searches in, as small as it gets: the stations in an order in which neighbours follow each other, with their places as differences and their towns named once, and the lines by operator (`searchList`); finds the station the list has at a place |
| `lib/http.js` | the GET the realtime feed is fetched with: patient with a busy server (`get`) |
| `lib/pb.js` | decodes the GTFS-Realtime message (`decodeFeed`) |
| `lib/update.js` | what the server calls itself (`describeBuild`) and the daily look-out for a newer release (`UpdateChecker`) |
| `lib/visits.js` | the visits of the page and of the stops, lines and trips opened in it, reported to the analytics service the operator names: what counts as one (`isVisit`, `isOpened`), its facts (`factsOf`), the request the patterns make of them (`reportOf`), and sending it, where the pattern asks for it once it shows whether the page started (`Visits`) |
| `lib/time.js` | service days and the time zone of the feed |
| `lib/addresses.js` | what the address of a stop, a line, a trip or a connection names in the timetable, found again by the name and the place of the stop, the operator, kind and name of the line, the line, day and start of the trip, or the rides of the connection; what its page says of it (`Addresses`, `connectionWords`) |
| `lib/connection-code.js` | the code of letters and digits that is the address of a connection (`writeCode`, `readCode`) |
| `lib/page.js` | which language the page is sent in, and what the server writes into it before it sends it: for search engines and previews of links, the header card as a visitor first sees it, and what the page is to fetch right away; `robots.txt` and the sitemap; which files of the operator's own take the place of built-in icons |
| `lib/files.js` | downloads, gzipped JSON files (the networks from OpenStreetMap), error texts |
| `areas/vgn.geojson` | outline of the default area, see [its README](../server/areas/README.md) |
| `areas/germany.geojson` | border of Germany, drawn as the edge of `NETNOU_AREA=Germany` |

Page (`public/`):

| File | Responsibility |
| --- | --- |
| `index.html`, `style.css` | structure and appearance; colours for canvas and DOM live in the style sheet |
| `app.js` | map, polling, animation, drawing on a canvas, detail panel |
| `display.js` | display mode and the board of a stop or of connections in the address of the page: what an address asks for, and the address for what is shown |
| `address.js` | the addresses of stops, lines and trips, for the page and the server: how a name is written in one, and what an address names (`stopPath`, `linePath`, `tripPath`, `parseAddress`); that of a connection is a code the server alone writes and reads |
| `stops.js` | the stops on the map: how large the mark of one is, and the heart of a favourite, from which zoom which stops carry their names and where those go so that none lies on another, the marks of a station at its places and the lines that join them, the style of the map without stops of its own, and whether the name of a stop says its town |
| `clock.js` | the clock a time of day is chosen on where the screen is touched (#470): its dial with one ring or two, what a finger on it picks, and the time as it is typed |
| `leave.js` | what time a list of connections is for (#470): when they are to leave, by when to be there, or the night whose last ones they are, as the address has it, the days to choose from and their calendar, and when a time is over (`readWhen`, `whenOf`, `leaveDays`, `leaveWeeks`, `isOver`) |
| `choice.js` | the lines and directions of a stop chosen to be shown (#164): their keys, as the address and `/api/departures` take them, and what a tap does; for the page and the server |
| `favourites.js` | the stops, the lines and the routes a visitor marks with the heart (#245, #476): what is kept of them in the browser, and when a stop or a line of another timetable is the one kept |
| `saved.js` | the connections a visitor keeps with the bookmark (#476): what is kept of them in the browser and for how long, how one stands, what the server says of it now, how they are drawn in their list, in the search and on the header card, and whether this browser deletes what is kept after a while (`safariForgets`, #475) |
| `panel.js` | what the details of a stop and of a line list, as a tree of elements: the page makes it into its own, the server writes it into the page of an address as it is at that moment (#254); for the page and the server |
| `search.js` | finding stops, lines and towns by name: matching and order, the favourites first, without the page around it |
| `footpaths.js` | the shortest ways on foot in a network of footpaths (`FootNetwork`), for the server and the page, and for the page the walks from where its visitor is (`WalksFrom`); loaded with the first connections from there |
| `nearby.js` | the stations the search suggests near the map before anything is typed (#257): stations close together as one place, the biggest places near the map or the busiest towns in view; for the page and the server |
| `search-worker.js` | the thread that loads the list of stops, lines and towns and searches it |
| `strands.js` | the ways of several connections on the map (#438): where kinds of transport share their way, side by side (`layOut`), and where the names of the lines go on them (`placeLabels`); loaded with the first list of connections |
| `i18n.js`, `locales/`, `languages.js` | texts in the visitor's language, and the list of languages behind the gear (#392); see [translating.md](translating.md) |
| `first.js` | what is settled before the page is drawn: light or dark, by the visitor's choice or else the scheme of the device, whether the header card shows at once and in which language, and where the instance is (the base of the page) |
| `sw.js`, `manifest.webmanifest`, `icons/` | installable app and offline start |
| `vendor/maplibre-gl/` | the map library, vendored, see [its README](../public/vendor/maplibre-gl/README.md) |
| `vendor/material-design-icons/` | the shapes of the icons on the page's own buttons, see [its README](../public/vendor/material-design-icons/README.md) |

`tools/` holds eight scripts that are run by hand: `measure-feed.mjs` imports a
feed as the server does and prints what it comes to (trips, what repeats,
size, the time to say which vehicles are under way); `check-routes.mjs`
checks the routes of an import, or of two side by side (see [Route
geometry](#route-geometry)); `build-vgn-area.mjs`
regenerates the default area and `build-germany-outline.mjs` the border of
Germany; `build-icons.mjs` renders the app icons from `favicon.svg`,
`build-pictures.mjs` takes the pictures of the page for the READMEs, and
`build-social-preview.mjs` renders the image for link previews from them.
These three find their browser with `chrome.mjs`. The pictures come from a
server on the data in `tools/pictures/`, whose clock `frozen-clock.mjs`
holds at one moment; `build-picture-data.mjs` makes that data from a feed
and an OpenStreetMap extract.

## The area

The area is a set of polygons (`NETNOU_AREA_FILE`, or the built-in VGN) or a
rectangle (`NETNOU_BBOX`). `Area` rasters it into cells of about 1.1 km and stores
for each cell its distance to the area in cells, up to 8. "Is this point
inside, or within a few kilometres?" is then a table lookup, which matters
because it is asked for every stop of a national timetable and for tens of
millions of OpenStreetMap nodes.

Three distances, in cells, decide what counts (`NEAR` in `lib/area.js`):

| Name | Cells | Meaning |
| --- | --- | --- |
| `region` | 1 | a stop this close belongs to the area |
| `exit` | 4 | routes to stops far outside follow the network this far, then go straight |
| `osm` | 7 | OpenStreetMap data is kept up to here |

An instance may have no area (`NETNOU_AREA=Germany`) and may keep the trips of
some operators only (`NETNOU_AGENCIES`). The import then decides by the
operator of a trip, read from `agency.txt`, `routes.txt` and `trips.txt`
before the stop times, and where there is no area every stop counts.

What the area is asked for besides, which OpenStreetMap data to keep and
where routes follow the network, is asked of the **extent** in such an
instance: an `Area` without polygons, made in the import worker from the
dataset (`Area.covering`). A cell is inside if it has a stop of a trip or
lies on the straight line from a stop to the next, so that the tracks
between two stations far apart are kept as well. The main thread only needs
the rectangle around the stops, which the `Timetable` works out.

An area has an id, a hash of its polygons and the grid constants. Cached data
is tied to what the instance covers (`scopeId`): the id of its area alone
where that is all, else the area, or none, and the operators together. A
change to either invalidates the caches. The networks from OpenStreetMap
that were read for an extent carry its grid with them: they are used again
for as long as the extent of a new timetable lies within `exit` cells of
it, and read again when a trip reaches further.

## Import

`lib/import-worker.js` runs in a worker thread, because reading 40 million
rows keeps a core busy for a while. For the default area it reduces the feed
of all of Germany to about 98,000 trips and 13,500 stations.

1. **Stops in the area.** `stops.txt` is read once to find the stops within
   `NEAR.region` of the area.
2. **Trips.** `stop_times.txt` is streamed. Only the trip and stop ids of
   each row are looked at; a trip is kept if one of its stops is in the area,
   and only kept trips are parsed in full. This relies on the rows of a trip
   being next to each other; a trip whose rows come in two runs is put
   together. Missing times are filled in from their neighbours. A trip is
   stored as soon as it is whole, see [The dataset](#the-dataset).
3. **The rest.** `trips.txt`, `routes.txt`, `agency.txt`, `calendar.txt` and
   `calendar_dates.txt` are read for the kept trips, then `stops.txt` again
   for every stop they call at, also outside the area, and their parent
   stations. Many stops are the platforms of one stop that the feed lists
   apart, each with the same name and no parent station: Sankt Augustin Ort
   is two, 85 m apart, one for each direction of tram 66. Stops of one name
   without a parent station are one station where they stand within 300 m
   of the busiest of them (`joinPlatforms`,
   [#299](https://github.com/xiidoz/netnou/issues/299)): the others become
   its platforms, as those of a parent station of the feed are, and a stop
   of the name beside a parent station becomes one of its platforms. Once
   the towns are known (step 5) the same is done with the names as an
   address writes them, with the town where the name does not say it:
   "Wilhelmsbau" in Stuttgart and "Wilhelmsbau, Stuttgart" at the same
   place are one then. In all of Germany (November 2026) 1,043 stops become
   platforms by their names and 102 more by their names with their towns,
   in 1,083 stations, a median 80 m from the others. Further apart a stop of the same
   name is mostly another place: a train station and the bus stop of its
   village, the two ends of a long street.
4. **Interim dataset.** If the server has nothing to show yet, the dataset is
   saved without route geometry and loaded, so that the map works with
   straight lines while the next step runs.
5. **Route geometry**, see below, then the towns of the stations, and the
   [walks](#walks) between them.
6. **Dataset.** The trains that run coupled are looked for
   (`findSharedWays`), the result is written to `dataset.bin` and the main
   thread loads it.

Destinations and stop names are kept as the operators wrote them, but for
the marks their signs turn into a line break or a gap (`tidyName`, #223): a
word broken at the end of a line is one word again ("Meistersinger- _halle"),
with its hyphen where a capital goes on; `_` and a written `\n` or `\t` are a
gap; spaces count once. Nothing is mended for one operator: such fixes would
never end, and would go wrong once the operator corrects the text.

## The dataset

A timetable repeats itself: most trips run the same way as others, and many
at the same pace. The dataset holds what repeats once.

- **A pattern** is a sequence of stops. Every different one is stored once.
- **A profile** is a set of running times: for every stop the arrival and the
  departure in seconds, counted from the first departure of the trip. Every
  different one is stored once.
- **A trip** is a row of numbers: its pattern, its profile, its first
  departure, its service, its route and its headsign. Its
  `stop_sequence` numbers are a third kind of shared list, kept only where
  they do not count 0, 1, 2, …. The headsigns of its stops are a fourth,
  kept only where they change before its last stop (#225): 10,861 such
  lists for the 1.7 million trips of all of Germany, 246,000 numbers or 1 MB.

For the default area that is 16,000 patterns and 19,000 profiles for 93,000
trips with 1.8 million stop times; for the feed of all of Germany 241,000
and 272,000 for 1.9 million trips with 39 million.

While the import reads, a pattern or a profile is found again by a hash of
its numbers (`SharedLists`). Two different lists can have the same hash, so
on a hit the numbers are compared.

Everything is columns: a typed array for each property of all trips, all
patterns, all stops. Nothing holds an array for every trip. Texts that are
many and looked up, the ids of the trips and of the stops, are one block of
UTF-8 each (`Texts`). A trip or a stop is found by its id in a list of them
all in the order of their ids, which is stored with them; there is no map
with an entry for each.

The file is those columns as they are, after a head of JSON with everything
small (`lib/dataset.js`). Loading reads it into memory and lays the typed
arrays over it; nothing is parsed but the head. The memory is such that
threads share it: the one that reads the realtime feed lays its own arrays
over the same bytes (see [Realtime](#realtime)). The dataset of the default
area is 26 MB, 12 of them route geometry, and is loaded in a tenth of a
second.

What the API asks goes by pattern, not by trip:

- **A station knows the patterns that stop at it,** each with the position
  of the stop in the pattern, and a pattern knows its trips in the order of
  their first departures. A departure board looks among those for the trips
  that leave in the next two hours, and where they are fewer than ten, a
  second time for those of the next 24 hours: only at a quiet stop, so a
  busy one costs no more than before
  ([#165](https://github.com/xiidoz/netnou/issues/165)).
- **The vehicles under way:** the trips of a service day are put in the order
  of their first departures when the day is first asked for. That list is
  gone through up to the trips that have not started yet. A trip with
  realtime data may be under way outside the times of the timetable and is
  looked at by itself.
- **Where a vehicle is** is worked out from its profile and the geometry of
  the hop it is on. Its knots are only made when an answer needs them.
- **A zoomed-out map of a large instance** does not get every vehicle
  (`lib/thinning.js`). Once a minute the server counts the vehicles under
  way on the busiest screen of a phone, for every zoom; where that is more
  than a phone draws without trouble, an answer holds the same share of
  every kind of transport, picked by a number of chance that a trip keeps
  while it runs. So the kinds keep their proportions and a city stays as
  crowded beside the country as it is. A kind of which there are only a
  few is there whole, and so is the first vehicle of a kind in every square
  of the map: a single bus far out stays on it. `docs/api.md` has the rule.

Lines, stations and how much service a station has are worked out from the
columns when the dataset is loaded, which takes a few hundredths of a second
for the default area. The layout is described field by field above
`buildDataset` in `lib/importer.js`.

## Route geometry

The feed has no `shapes.txt`, so the path of every *hop* (two consecutive
stops of a trip, on one network) is found by routing over OpenStreetMap. For
the default area that is about 60,000 distinct hops, for all of Germany
790,000.

- **Reading an extract.** A way names its nodes, and an extract has its
  nodes first. `readPbfWays` therefore reads the ways first, keeps those
  that `classifyWay` takes, and then the places of just their nodes: of the
  441 million nodes of the extract of Germany, 32 million. That takes the
  extract of Germany (4.9 GB) two minutes and at most 1.8 GB of memory, and
  one of 100 MB a second or two. The [footpaths](#walks) are read the same
  way before them, of which there are more: five minutes for Germany.
- **Networks.** `classifyWay` sorts OpenStreetMap ways into six networks:
  `road` for buses; `tram`, `subway` and `rail` for vehicles on tracks;
  `ferry` for ferries, on the ways of their routes (`route=ferry`); and
  `cable` for cable cars and monorails, on monorails, funiculars, narrow
  gauge, tracks with a rack and aerial lifts that carry people. The U-Bahn
  and trams also run on each other's tracks and on those of the light rail
  (which `rail` has as well), at one and a half times the cost, so that a
  line keeps to tracks of its own kind where it can. The Stadtbahn of
  Stuttgart, Frankfurt, Düsseldorf and the Ruhr is U-Bahn in the feed, that of
  Cologne, Bonn and Bielefeld is tram, and both run on tracks that
  OpenStreetMap has as light rail, subway and tram
  ([#128](https://github.com/xiidoz/netnou/issues/128)). Trains share the
  tracks of trams and narrow gauge without a rack in the same way, and take
  them only where a hop has no route on tracks of rail, or no stop on them:
  the tram-trains in the streets of Karlsruhe, Kassel and Chemnitz, and the
  narrow gauge of the Harz and of Saxony, whose lines the feed gives the
  route type of rail ([#248](https://github.com/xiidoz/netnou/issues/248)).
  A stop is on tracks of rail where the nearest of them is no more than
  100 m further away than the nearest track it shares: a station of trains
  with the tracks of trams before it is, a stop of tram-trains in a street
  with a railway some hundred metres away is not. Roads carry a
  cost factor so that buses prefer main roads, and respect one-way streets,
  access restrictions and the exemptions for buses. The networks are kept in
  `osm-networks.bin`, as columns that are read again in a second, and built
  again when the OpenStreetMap data is older than
  `NETNOU_OSM_MAX_AGE_DAYS`, when the area or the list of extracts changes,
  and when `NETWORKS_VERSION` does: a timetable whose routes were found on
  networks of an older version is routed anew at the next start, and shows
  its routes until then.
- **Tiles.** The roads of a region are one network, as those of the default
  area are with 2 million nodes. Those of a country are too many for that:
  above 4 million nodes (`ROADS_AT_ONCE`) they are cut into tiles of a
  quarter of a degree (`tilesOf`), and a hop is routed on the roads of the
  tile its middle is in and of the eight tiles around it. A hop that has a
  stop more than half a tile beyond the tile of its middle is too long for
  that: in all of Germany 2,154 of the 756,709 hops on roads, nearly all of
  them of long-distance coaches. These are routed on one network of the
  main roads of the whole instance (motorways, trunk and primary roads with
  their links, which `classifyWay` marks: 2 million of the 30 million nodes
  of the roads of Germany) and of all roads near their stops, within 2 km of
  each or as far as the nearest main road and 2 km beyond it, at most 15 km
  (`routeLong`). Their search heads for the last stop (A*) and is not begun
  between parts of the network that are not connected. A stop beyond the
  extract is headed for as far as the roads lead, as from an area (see
  below). In all of Germany that gives 843 of the 849 of these hops with
  both stops on its roads a route, about 1.2 times as long as the straight
  line, and 306 of the 311 with one stop abroad; the 994 with both abroad
  stay straight. It takes a minute and 0.2 GB of memory more. The tracks of
  a country are one network each.
- **Lengths.** A network lies on a plane that is right at one latitude, that
  of the middle of the area or of the tile. A metre from west to east is
  measured at the latitude of each edge, and the distance of a stop from a
  way at the latitude of the stop: from the middle of Germany to its north
  and to its south that differs by a tenth.
- **Snapping.** A stop is rarely exactly on its road or track. Candidates on
  nearby edges are considered, up to 70 m away for buses, up to 400 m for
  trains (whose stop is often the centre of the station) and up to 600 m for
  ferries (whose pier can be far from where the line of their route ends),
  with a penalty per metre of offset. A stop keeps the six nearest on tracks
  of the network's own kind and as many on tracks it shares, so that where
  those are nearer they do not crowd out its own. A stop of trains keeps
  every edge of rail up to 100 m further away than the nearest, at most 64:
  in a large station the track a train takes need not be among the nearest
  few (at Frankfurt (Main) Hbf the 30th, 61 m away, for the line to
  Niederrad). Of the two stops of a hop, each keeps those nearer to it than
  to the other, or two stops close together would meet on one. An edge is found by the
  cells of a grid it lies in; a long one, as a ferry across the sea has, by
  the cells along it rather than all those of its rectangle.
- **Search.** A search from the candidates of stop A finds the cheapest path
  to one of stop B (Dijkstra's). On tracks it goes from edge to edge and knows
  which way it came: at a node a route turns at most 120°, so that a train
  does not go into a switch on one branch and out on the other, as if it
  could turn there like a car at a crossroads; it turns back at a stop, which
  every hop begins and ends at. No track that only goes on turns so much at a
  node (on rail 99.99 % of them less than 71°), and that turn is some 170°
  ([#243](https://github.com/xiidoz/netnou/issues/243)). Where no route keeps
  to that, the train does turn back between two stops, at a station it
  passes without a stop, or a corner is mapped sharper than it is: the route
  is then found as on roads. In all of Germany (feed of 20 October 2026)
  the routes of 11 of the 20,294 hops of trains with a route still turn
  back, and of 7 of trams, where 484 and 19 did before.
- **Plausibility.** A path much longer than the straight line (more than 2 to
  2.5 times plus a few hundred metres, depending on the network; for trains
  3 km, as they leave a terminus the way they face and come round: München
  Hbf to München Ost is 9.5 km for 4 km as the crow flies) is thrown
  away. This is a shortest-path guess, not the operator's official route;
  between stops a few hundred metres apart it is almost always the same.
- **Beyond the area.** Where one stop of a hop is outside the area, the path
  follows the network to about 4 km beyond the edge and continues in a
  straight line. The OpenStreetMap data may end before that, as the extracts
  of a federal state do at its border: the straight line then begins where
  the network stops leading towards the stop. The limit on the length applies
  here as well. Hops entirely outside mostly have no geometry. The same is
  done for a stop inside the area that is not near the network, or only near
  tracks of another kind, which need not lead there: a stop of trams above a
  tunnel of the U-Bahn.
- **Speeds** ([#264](https://github.com/xiidoz/netnou/issues/264)). A hop
  takes the time of the timetable, but not at one speed: every edge has the
  speed of its way, and the vehicle goes slower where that is slow and
  faster where it is fast, in the same proportion. The speed of a way is its
  `maxspeed` (or that of one direction, or an implied limit such as
  `DE:urban`), else one for its kind (`ROAD_SPEED`, `RAIL_SPEED`): 50 km/h
  on a primary road, 30 in a residential street, 100 on rail, 40 for a tram.
  A bus goes no faster than 80 km/h, 100 on motorways and trunk roads, and
  slower than the limit in town, as junctions, lights and traffic have it:
  60 % of a limit up to 50 km/h, 80 % of one of 60 or 70 (`TOWN_SHARE`).
  The straight line beyond the extract is as fast as the fastest part of
  the route. Pulling away and braking at a stop are not part of it. The
  networks keep the speed of every edge as half its km/h in a byte. In all
  of Germany (October 2026) a speed is tagged on 93 % of main lines of rail,
  90 % of motorways and 93 % of primary roads, but on a third of the tracks
  of the U-Bahn and 40 % of those of trams. A vehicle is then, at some
  moment of the hop, more than a kilometre from where one speed would have
  had it on 97 % of the hops of coaches longer than 20 km, 10 % of those of
  trains and 1.7 % of the other hops of buses: the ICE from Köln Hbf to
  Frankfurt Flughafen leaves Köln at 39 km/h, where it went 183 before, and
  is up to 14 km from where it was.
- **Fallback.** A hop without a path is a straight line. In October 2026 that
  was the case for about 1 % of the hops inside the default area. For all of
  Germany it was 1.1 % of the hops on roads, 11 % on rail, 2 % of trams and
  4 of the 2,908 hops of the U-Bahn. Of the 2,529 on rail (feed of 20 October
  2026), 2,346 have a stop with no track of rail within 5 km, abroad, beyond
  the extract of Germany (in Poland and the Czech Republic, Austria, France);
  149 have a stop more than 400 m from one, most of them near the border too;
  34 have none within the limit on the length, or none at all.
  `tools/check-routes.mjs` counts them, with the routes that turn back and
  those far longer than the straight line, and lists the worst.
- **Storage.** Paths are simplified to 1.5 m accuracy and stored once per
  hop, shared by all trips that use it. A hop is gone through from its
  first point on, so that point is stored as it is and each of the others as
  its step from the one before, in 16 bits each way; a step longer than a
  third of a degree is cut into shorter ones. The share of the hop's time up
  to a point, by the speeds of its parts, is stored in 16 bits as well, and a
  point is kept where the speed changes. That is 6 bytes a point: for all of
  Germany 18.3 million points, 126 MB with where every hop begins. A
  65,535th of the time of a long hop is a few metres: a vehicle is drawn up
  to 10 m from where a share of 64 bits would have it, on a coach from
  Warsaw to Berlin.
- **Time and memory.** For the default area the route step of an import
  takes the test machine about 75 seconds, the server at most 1.1 GB of
  memory. For all of Germany it takes 17 minutes, 8 to read the extract, 6
  to route and 3 for the walks, when none of them are kept, and the server at
  most 3.6 GB: it holds the timetable it serves meanwhile. The speeds of the
  edges take 0.2 GB of that. Routing the tracks from edge to
  edge, with the tracks that trains share, takes 38 seconds of that where it
  took 27, and 0.1 GB more while they are routed.
- **Kept from one import to the next.** A route is found again by its
  network and the places of its two stops (`KeptRoutes`), and only the hops
  that are new are routed; a hop without a route is kept as such, so that it
  is not tried again either. The routes belong to the networks they were
  found on: with new OpenStreetMap data all of them are routed anew, while
  the server goes on with the routes it has. They are added to
  `osm-routes.bin` as they are found, so that a restart in the middle of
  routing goes on from there, and when routing is done the routes of the
  hops of the timetable are written anew. For all of Germany that file is
  240 MB. An import whose hops are all kept takes seconds for its routes and
  reads no networks, a minute in all and at most 2.4 GB. One in a hundred
  hops new, spread over the whole country, takes 2 minutes: the network of a
  tile is built for however few hops it has.

If no OpenStreetMap data can be loaded at all, the map works with straight
lines.

## Walks

How far it is from one station to another on foot
([#449](https://github.com/xiidoz/netnou/issues/449)) is found as the routes of
the vehicles are: on OpenStreetMap, in the import, and kept.

- **What one can walk on.** `footWay` takes the streets, footpaths, steps,
  squares and platforms of the extracts, and leaves out what OpenStreetMap
  says is closed to people on foot: motorways, private ways, a bridge that is
  shut (`access` or `foot` with `no`, `private`, `military` or
  `emergency`). A cycle path counts where it is one for
  people on foot as well, a trunk road where it has a pavement. So does a
  street whose pavement is mapped as a way of its own beside it
  (`foot=use_sidepath`): the way along both is as long, and such a pavement
  often ends where no other way begins. Everything can be walked both ways and
  at the same pace; steps, crossings and traffic lights cost nothing extra.
- **The network** is in `osm-footpaths.bin`, in tiles of a fortieth of a
  degree, so that the import takes the stations square by square with the
  paths around them, and the server reads the few tiles around one walk. A
  part of fewer than 100 points that hangs together with nothing else is left
  out: a platform mapped apart from the paths around it would otherwise be
  the nearest footpath, and lead nowhere.
- **From station to station.** From every platform a trip calls at one gets
  on the nearest footpath within 100 m, straight, and from there on the
  shortest way to the platforms of the other stations. Where other footpaths
  are no more than 3 m further away, one gets on whichever is best: two ways
  side by side may meet only far away. A walk is as long as the shortest of
  those between two stations. A platform more than 5 km from the others of
  its station, a mistake of the timetable, does not count. A station with no
  footpath near any of its platforms has its walks by the straight line, 30 %
  longer (`estimated`), and so have all without extracts.
- **What is kept.** The dataset has for every station the others it is a walk
  of up to 3.5 km to, half an hour at the fastest pace a rider can set, with
  the metres of the way (`walks`). `osm-walks.bin` has the same by the places
  of the platforms, and as long as the footpaths are the same, only the walks
  of new stations are looked for.
- **The way itself** is looked for when somebody opens a connection
  (`WalkWays`), which takes milliseconds: all of them kept would be twice as
  large as the timetable. It goes from the platform where one gets
  off to the one where one gets on. At the two ends of a connection the map
  draws it on to the mark of the stop (`walkLine`), which is between its
  platforms. It is looked for no further than 300 m beyond the length of the
  walk, which is what keeps it quick.
- **From where a visitor is** the page finds the way itself, as their place
  stays in the browser. It loads the footpaths around the stop next to them
  (`/api/footpaths`), as far as they walk at the most, and searches them with
  the code the server has (`public/footpaths.js`). The server learns which
  square of a hundredth of a degree that stop is in, about a kilometre,
  besides the stop the connections are asked from. Mostly the two are the same
  stop; where another one is the shorter walk, it can tell that the visitor is
  where the one is nearest in a straight line and the other on foot. The
  answer is the same for all who are in that square, so that it is put
  together once and kept compressed. They are some 25 kB around most stops,
  100 kB in the middle of a large city, once for as long as the visitor is
  around there. Between two footpaths that meet far away a position that is a
  few metres off would have the minutes jump: as long as the visitor can still
  be where they were, by how exact their position is, the walks stay those
  from there (`LEAP_M`).
- **Time and memory.** The stations of all of Germany have 5.1 million pairs
  within 3.5 km of way. The import finds them in three minutes, or takes
  them from `osm-walks.bin` (71 MB) in two seconds; the footpaths take five minutes to
  read and 3.4 GB of memory, and the file with them is 540 MB. In the dataset
  the walks are 62 MB. The way of one walk takes 7 ms to find, one in ten
  more than 17 ms, the longest about 50 ms. For the default area it is
  260,000 pairs in nine seconds, 37 MB of footpaths, and 1 to 2 ms for a way.

## Towns

The feed has the name of a stop and its place, and no town. Many names do
not say where they are: of the 245,000 stations that gtfs.de had for
Germany in October 2026, 38 % have a name without their town in it, and in
Munich, Stuttgart and Düsseldorf nearly all. The search is to find
"Marienplatz" by "münchen marienplatz" and to tell it from the one in
Stuttgart, so every station gets its town when the timetable is imported
(`lib/towns.js`).

- **Where the towns come from.** From the administrative borders of
  OpenStreetMap, in the extracts that are read for the route geometry
  anyway: no further download, and nobody else to credit. A municipality
  has `admin_level` 8 in Germany and in most of its neighbours. A city that
  is a district of its own has level 6, as the districts have, and Berlin
  and Hamburg have level 4, as the states have: of the areas above the
  municipalities those are towns that have no municipality in them. The
  name is the one OpenStreetMap has as `name`, the one on the signs.
- **Reading the borders.** A border is a relation that names ways, and a way
  names nodes, and an extract has its nodes first and its relations last.
  `readPbfBoundaries` therefore goes through the file three times, from its
  end: for the relations, for their ways, for the nodes of those. An extract
  says of itself that it is in that order, and each block is then unpacked
  for one of the three only. That takes a good second for an extract of
  100 MB, and for the one of all of Germany (4.9 GB, 11,000 towns) 55
  seconds and half a gigabyte of memory.
- **A border is its ways, not rings.** Two neighbours share the ways between
  them, so each way is kept once, and whether a place is inside a border is
  a matter of how many of its ways a line from there to the east crosses,
  in whatever order they are. A border counts if it is whole: all its ways
  are there, and at every point where one ends, an even number do. A way is
  the same in every extract that has it, so a town that lies across two
  extracts is whole with both, though with neither alone.
- **Finding the town of a station.** The borders are sorted into cells of a
  twentieth of a degree, and a station is tested against the few of its
  cell: a quarter of a million stations take two seconds. Where a place is
  in a municipality and in an area above, it is in the municipality.
- **What is kept.** The towns of an instance are kept beside its networks,
  in `osm-towns.json.gz`, and belong to the same reading of the extracts: a
  new timetable gets its towns from there, and when the extracts are read
  again, both files are written anew. For all of Germany that file is 19 MB.
- **Where no town is known.** Outside the extracts, and where OpenStreetMap
  has no whole border on the day: such a station is found by its name, as
  before. An instance without extracts has no towns. What is mapped like a
  town counts as one, so a stop in a forest or on a lake that belongs to no
  municipality has the name of that area.

In the dataset a station has the number of its town (`stops.town`), and the
towns that have a station are named once (`towns`), towns of one name apart.
Each has the name of its district beside it (`districts`): the area of the
next level of borders around it, which tells such towns apart, as the
search finds towns themselves (#24). The list of the search has them the
same way, with the district only for a name that more than one town has;
two of one name in one district are one town there, as OpenStreetMap has a
few places twice, a municipality and a forest beside it that belongs to
none.

## Realtime

`RealtimePoller` has the GTFS-Realtime feed fetched every
`NETNOU_REALTIME_INTERVAL_SECONDS`, but only while the API is in use (see
[Realtime polling and traffic](configuration.md#realtime-polling-and-traffic)).

Fetching, reading and matching the feed are the work of a thread of their
own (`lib/realtime-worker.js`). The feed covers a whole country whatever the
instance covers: reading it takes a third of a second for one transit
network and more than a second for all of Germany, which the thread that
answers requests would otherwise stand still for.

- **The timetable is not copied.** The dataset is loaded into memory that
  threads share, and the realtime thread lays a schedule of its own over it
  (`Schedule`, the part of `Timetable` that matching needs), without the
  lists of texts.
- **What a fetch comes to is columns of numbers** (`lib/snapshot.js`): for
  each service day the trips with realtime data in their order, so that one
  is found by looking through them, and for each of their stops the two
  delays as 16-bit numbers. The trip updates are taken one by one as the
  feed is read and written into the columns; none is kept. For all of
  Germany that is 10 MB, which change hands between the threads without a
  copy.
- **The thread lives for as long as there is polling for one timetable.** A
  new timetable ends it and the next fetch starts another, and so does the
  pause when nobody is looking. A thread that fails counts as a failed
  fetch.

Each fetch produces a new snapshot:

- **Matching.** A trip update is matched by `trip_id` and `start_date`. It is
  ignored if the trip does not run that day, or if a stop id in it differs
  from the timetable's; that protects against a mismatch on the day a new
  timetable is published. A predicted time more than six hours off the
  schedule is ignored as well.
- **Delays** per stop follow the GTFS-Realtime rule that a delay applies to
  later stops until the next update. Skipped stops and cancelled trips are
  recorded.
- **Alerts** addressed to a trip or a stop become notes, shown while one of
  their active periods is current. A note is the text of the alert and,
  where it has one of its own, its headline, with how serious the feed says
  it is; notes that warn come first. gtfs.de also uses an alert to
  name the operator who provides a trip's realtime data; that is recognised
  and offered as the trip's `source` instead of a note.
- **Staleness.** When fetching fails, the last delays are used until they are
  three minutes old; after that the server falls back to the timetable. When
  nobody is looking, the snapshot is dropped.

The feed is fetched with `get` of `lib/http.js`, not with `fetch()`. The
provider's server is slow to accept connections and slow to deliver at busy
times, and `fetch()` gives up on a connection after ten seconds, which cannot
be changed without a dependency. `get` has one limit for the whole request,
90 seconds for the realtime feed:

- While the server has not accepted the connection, it is asked again: after
  ten seconds without an answer, or after a pause that grows from one to
  eight seconds if the attempt failed at once.
- Once the connection is accepted, nothing is started over. The request waits
  for the answer and for the whole of it, however slowly it comes.
- A fetch may therefore outlast the polling interval. The turns of the
  interval that come meanwhile are left out.

## Connections

`/api/journeys` searches in a thread of its own (`lib/journeys-worker.js`),
started at the first question for a timetable, over the same shared memory;
one question at a time, at most 20 waiting (one more is answered 503 at
once), answers kept for 30 seconds, one made without realtime data only until
there are some (`lib/journeys-thread.js`).

`/api/connection` searches for nothing
([#430](https://github.com/xiidoz/netnou/issues/430)): it is asked for by the
rides of a connection and says how they are now, so one a rider has chosen
stays the same connection when a train is late and the search would by now
offer another (`lib/connection.js`). It takes about as long as the details of
its trips, and is answered in the server's own thread. Its address names each
ride as people do, by its line, when it is planned to leave and the stops
where one gets on and off, as ids change with every timetable. A ride one
only catches because it is late can be planned before the one ahead of it
comes in, so each is looked for from three hours before that.

- **Round by round.** The search (RAPTOR: Delling, Pajor and Werneck, 2012)
  goes round by round, one ride more in each, over routes whose trips keep
  their order. The import prepares only the [walks](#walks): the routes and
  the hops between stations are laid out when the thread starts. No walk of a
  connection is longer than the longest one the rider has set, 5 to 30
  minutes at their pace (`reachOf`): of the walks of a station, nearest
  first, a search takes those up to that far.
- **What cannot arrive in time is left out.** Before a search, a lower bound
  of the time from every station to the destination: a search backwards over
  the shortest time of each hop between two stations, as planned or by the
  live data, and the walks at the rider's pace, up to the longest they want,
  without the minutes to change. A station from which the destination cannot
  be reached before the best arrival found so far is not looked into. The bounds are kept for the
  last four searches.
- **Without some kinds of transport.** What a rider leaves out
  ([#457](https://github.com/xiidoz/netnou/issues/457)) is left out route by
  route: a route of the search has trips of one kind alone, and a stop has no
  routes but those that are ridden. One stays on a vehicle only as far as it is
  of a kind that is ridden. The lower bounds still count every kind: they are
  only lower for it, and kept for whoever searches next. Without long-distance
  trains the way across a country is much longer than its bound, and the
  search looks at more of it: 3 to 10 seconds between cities far apart in all
  of Germany.
- **Each connection from its latest departure.** A search back from the
  arrival finds the latest one can leave. It looks only at stations one
  could get to in time leaving no earlier than the latest departure found so
  far, by the same lower bounds from the start, and the search again from
  that departure is bounded by the arrival it has to match.
- **To be there by a time, and the ones before.** With `arrive` or `before`
  ([#470](https://github.com/xiidoz/netnou/issues/470)) the search back from
  an arrival comes first: it finds the latest departure that is there in time,
  from there the one before it, and so on (`#latestBy`, `#lastLeaving`). Each
  look goes back half an hour, then twice as far, up to a day: most ways are
  short, and a search of a few hours costs a small part of one of a day.
- **The last connection of a night.** It is the one before the longest pause
  of more than two hours between two arrivals around midnight (`#endOf`).
  Arrivals tell it, not departures: of what leaves half an hour after
  midnight, some waits at a change for the first train of the morning. Such a
  pause has midnight, two, four or five o'clock in it, so four searches back
  from these find each there can be. Without one, connections run all night.
  Asked in that pause or after it, the last one has left only where nothing
  more is there before five; else it is the last that is, as a night bus.
- **What a missed change leaves.** `missed` looks for any other way from the
  stop one gets on at and the one got off at, with the least time to change
  and the longest walk there is and by every kind of transport, whatever the
  rider has set: it is said to somebody who may then not get home, so it has
  to be true. So does walking the rest, even where that is further than from
  the start. One search back from the destination tells it for all changes of
  a connection. An open connection asks for it again as it goes on, and is answered without it where
  the search is busy for longer than 0.4 seconds: the page then keeps what the
  list said (`keepMissed`).
- **For one who starts near the stop.** A connection that walks to another
  stop first can take the place of one from the stop itself, but may be of
  no use to a rider who is near the stop, not at it. An answer has those as
  well, beside its connections (`also`,
  [#449](https://github.com/xiidoz/netnou/issues/449)): where some of these
  begin with a walk, a second search without any for the same time, and
  where there are none, one with a first walk of up to twice the longest
  one. Every question gets them, so that the server cannot tell the
  questions of riders who are asking from where they are
  ([The page](#the-page)).
- **Time and memory.** For all of Germany (the feed of 14 December 2026) the
  thread adds about 300 MB and gives its first answer 1.5
  to 2.5 seconds after it starts. An answer of five connections takes 0.05
  to 0.4 seconds within a region or between two cities, up to 0.7 seconds
  from a village with few buses, and 1.7 to 2.6 seconds from Berlin to the
  Black Forest. About a quarter of that, on average, is for what it has
  beside them. Those that are there by a time take up to twice as long; the
  last ones of a night 0.2 to 0.5 seconds within a region, 1 to 3 seconds
  between two cities and 5 to 7 seconds from Berlin to the Black Forest. Of
  any of these, a tenth to a third is for what a missed change leaves.

## Failures and retries

- **Feed version check** (`HEAD`, every `NETNOU_FEED_CHECK_MINUTES`): a failure is
  logged and the check simply runs again next time. The loaded timetable
  stays in use.
- **Download refused** (HTTP error, no connection): tried again at the next
  check, since nothing was transferred.
- **Download broken off or import failed:** that version of the feed is left
  alone for an hour, then two hours, doubling up to a day. A new version is
  tried at once. This keeps a server whose import cannot succeed from
  downloading 300 MB every 15 minutes.
- **No route geometry:** the OpenStreetMap step is tried again after an hour,
  with the same doubling.
- **Start:** a setting that is not acceptable, a port that cannot be opened
  or a data directory that cannot be written ends the process with exit
  code 1.
- **Damaged cache files** are discarded and rebuilt. Cache files are written
  under a temporary name and renamed, so a crash cannot leave half a file.

The waits are kept in memory; a restart tries everything again at once.

## Caches and format versions

The data directory (`NETNOU_DATA_DIR`) holds:

| File | Content | Lifetime |
| --- | --- | --- |
| `dataset.bin` | the dataset: timetable of the area with route geometry | until a new feed version is imported |
| `osm-networks.bin` | the routable networks | `NETNOU_OSM_MAX_AGE_DAYS` |
| `osm-routes.bin` | the routes of the hops, by the places of their stops | as the networks they were found on |
| `osm-towns.json.gz` | the borders of the towns in the extracts | as the networks, with which they are read |
| `osm-footpaths.bin` | the footpaths | as the networks, with which they are read |
| `osm-walks.bin` | the walks between stations, by the places of their platforms | as the footpaths they were found on |
| `stop-numbers.json` | the numbers in the addresses of stops of one name in a town (#288), with their places | kept, and written anew with each timetable; without it the numbers are given anew |
| `feed.zip`, `osm-<n>.pbf` | downloads | only during an import |

Everything can be deleted at any time and is rebuilt.

Six constants guard the formats. Bump them when you change what is stored;
otherwise a server would load a file written by older code:

- `DATASET_VERSION` in `lib/dataset.js`: the layout or meaning of anything
  in the dataset, including the route geometry.
- `NETWORKS_VERSION` in `lib/network.js`: `classifyWay`, the cost factors or
  the output of `buildNetworks`. The dataset says which version its routes
  were found on (`source.networks`).
- `TOWNS_VERSION` in `lib/towns.js`: what is kept of the borders.
- `FOOTPATHS_VERSION` in `lib/footpaths.js`: `footWay` or the output of
  `buildFootpaths`. The dataset says which version its walks were found on
  (`source.footpaths`).
- `WALKS_VERSION` in `lib/walks.js`: the rules by which walks are found.
- `KEPT_VERSION` in `lib/kept-routes.js`: the rules of routing, in
  `lib/network.js` and `lib/shapes.js`, or how routes are kept.

## The page

- **Map.** MapLibre GL JS draws the map with WebGL, from the vector tiles of
  the configured style or from raster tiles. Everything else is drawn by
  `app.js` on one canvas lying on top: the veil outside the area, the route
  of the selected trip or line, stations, the visitor's own position,
  vehicles. The route of a line is where its trips of the day run, each
  stretch between two stops once
  ([#148](https://github.com/xiidoz/netnou/issues/148)): the page asks for it
  once, when it opens the line, and shows it as far as it lies in the area.
  A route lies under the stops and their names, and its stops are the marks
  of the stations it calls at, each in a ring of the colour of its mode: the
  platform where a trip stops is not where the mark of its station is, the
  middle of its platforms, a median 21 m away at a bus stop, and a dot of
  its own would stand beside the mark or cover it. Where the map has no
  mark of a station, as zoomed out, a dot shows where the route stops; a
  station it passes keeps its mark as it is.
  Two fingers turn the map, or the right mouse button
  ([#418](https://github.com/xiidoz/netnou/issues/418)); it is never
  tilted. While it is turned, a button with a compass needle on top of its
  others turns it back to north, around the open stop or vehicle; let go
  within 10° of north, it goes there by itself. The names of stops and the
  marks of the vehicles stay upright, as the canvas places them by where
  the map has their points (`map.project`). Which way it is turned is not
  kept and in no address. A map of picture tiles (`NETNOU_TILE_URL`) cannot
  be turned: the names are part of its pictures.
- **Polling.** Every 10 seconds the page asks for the vehicles in the visible
  section plus a margin, in full detail from zoom level 12 and in a reduced
  form below: with where each vehicle goes where a pointer can rest on it
  and ask, and in the smallest form on a touch screen and among thousands
  of vehicles. (Zoom levels are those of MapLibre, one less than the number
  in the address of a raster tile.) The page names its zoom and the kinds
  that are switched on, for which a large instance thins out its answer.
  Moving the map beyond what is loaded asks again at once, and so do
  switching a kind and zooming while vehicles are left out. A tab in the
  background stops asking, which lets the server pause the realtime feed.
  The first answers after such a pause are without delays: the page asks for
  the vehicles again every 3 seconds then, and for the open details at once
  when the vehicles have them. Each answer says when its realtime data are of
  (`realtimeAt`), and only one that has some says with a question mark that a
  departure has no delay reported
  ([#462](https://github.com/xiidoz/netnou/issues/462)).
- **Animation.** Vehicles are placed along their knots against the server's
  clock, and eased towards a new position when a changed delay moves them.
  The reduced form for a zoomed-out map has every stop and turn that shows at
  its zoom (`lite` in `timetable.js`), so that a dot is already where the
  next answer has it.
- **Several at one place.** Markers that would hide each other are drawn as
  one. Trains that run coupled are a trip each in the feed, which has no
  word on that they belong together; the server finds them by the way from
  stop to stop that they share at the same times of the timetable, and
  gives them the same `unit`. The page draws such a unit as one marker with
  the name of each train, one arrow and one delay, and each name opens its
  own trip. Whatever else is at one place, buses at a stop or trains at the
  same platform, is in a bubble above a dot that marks the place. "At one
  place" means at most 4 px apart on the screen, and standing there or
  heading the same way: vehicles that only pass each other are not, and
  those that stand near each other part when the map is zoomed in.
- **Detail panel.** A click on a vehicle shows its trip, a click on a station
  its departures, a line chosen in the search its vehicles under way; all
  refresh every 15 seconds. While a line is shown, the map draws its vehicles
  alone, with their names at any zoom and whatever the filters say (`own` in
  `draw`), so that nothing takes the eye off the line. From one line or list
  of connections to the next the others stay away until its first answer is
  there (`standingOut`), and as they come back each is where it belongs by then.
  The badge at the top of a trip leads to its line, however the trip was
  opened. What the details are of, their head, stays at the top while what
  is listed scrolls below it.
- **Addresses.** A stop and a line each have an address of their own
  ([#37](https://github.com/xiidoz/netnou/issues/37)), to be passed on,
  kept and found by a search: `stop/nuernberg-plaerrer`,
  `line/verkehrsag-nuernberg/subway/u1` (`address.js`). The ids of a feed
  change with every timetable, so a stop is named by its name as the title
  of its page has it, with its town after it where the name does not say it
  (`stop/bruck-er-rotes-kreuz-erlangen`, #254), and a line by its operator,
  its kind and its name. Stops of a name in several towns have the town
  after the name, or its district where towns of one name are among them,
  all but those in the town of the busiest:
  `stop/altdorf-friedhof-landkreis-esslingen`. Stops of a name in one town
  further apart than the platforms of one stop (#299) have a number from the
  second on: `stop/lingen-moss/2`, two stops called Lingen Moß 3.2 km apart.
  Lines of a name in places apart have their place instead:
  `line/db-regio-ag-bayern/suburban/s1@49.56,11.14`. The words of an
  address are English, the names in it as the timetable has them, in small
  letters, ä as ae. Of the 250,912 stops of all of Germany (November 2026,
  with #299) each has an address of its own; 38 % have their town in it as
  their title does, 67 a town or district more because stops of their name
  are in other towns, and 78 a number.
- **Numbers kept.** A stop keeps its number from one timetable to the next
  where one of its name stands within 300 m of where it stood: the numbers
  are kept in `stop-numbers.json` with the places of their stops. A new
  stop of the name gets a number none of the name had, so none takes over
  the number of another; one that is gone keeps its own for when it comes
  back, and one left alone of its name keeps its number too. Where a name
  is numbered for the first time, the stop that had it alone in the
  timetable before keeps it (the server still has that timetable when the
  next comes), else the busiest; the others are numbered along the line on
  which they lie apart, from the south or from the west, which is also
  what they get where the file is gone.
- **Kept from one timetable to the next**
  ([#288](https://github.com/xiidoz/netnou/issues/288)). Until then the
  address of a stop had its place to four decimals, about 10 m, and a new
  timetable moves many stops by a few metres: each such move gave the stop
  a new address, which search engines took for a page that had moved. Of
  the stations of January 2026 that had the same name in November, 70.7 %
  kept that address; with its name and town, the platforms of a stop
  joined (#299) and the numbers kept, 99.99 %. What changes still is the
  address of a stop whose places come together or part, and a stop that is
  renamed gets a new address either way (1.6 % of them).
- **Found again.** The server takes the stop whose address it is, or was
  before #288 (its name and its place to four decimals); else of the stops
  whose addresses have that name, the one nearest the place in it, up to
  1 km away, or without a place the one of the lowest number;
  else the same of the stops of that name, as addresses had it before; else
  a stop of any name within 10 m of the place, renamed (`lib/addresses.js`).
  The first matters where two stops of a name stand either side of where
  their places round apart: the place in the address of the one may be
  nearer the other. The names in the addresses of all stations are sorted
  once a timetable, in a second for all of Germany, the names of before
  only when an address is first asked for that is not a stop's own.
  Measured from January to October 2026, that finds
  about 96 in 100 stops again after nine months. A line is found by its
  operator, kind and name; of lines of a name in places apart, the one
  whose address it is, else the one nearest its place, and without a place
  the busiest. A trip ([#178](https://github.com/xiidoz/netnou/issues/178))
  is named by its line, its day and when and where it starts,
  `trip/vag/bus/34/2026-10-17/0512-frd-ebert-platz`, and found as the run of
  its line that leaves its first stop then, from the stop of that name, else
  the only one that leaves then; it lives for its day, so its page is not
  for search engines. An address that names a stop or a line otherwise than its
  own address does now sends the browser on to that (301), and so does one
  with a slash at its end; one that names nothing is the page saying so,
  with 404, and with the search for the name in it. A browser that asks for
  a page at any other path where there is no file gets the page saying so
  as well (what asks for data gets JSON), and a path with a slash twice in
  a row is sent on to its clean form
  ([#198](https://github.com/xiidoz/netnou/issues/198)).
- **The address of a connection**
  ([#477](https://github.com/xiidoz/netnou/issues/477)) is a code,
  `c/1mhddt9byd565w2twbwd9snxs9c62kkps60ncp6`, as it is passed on in
  messages: with the names of all its stops, as it was until #477, it went
  over nine lines of a phone. The code holds the connection itself, so the
  server keeps nothing: its two ends, and of each ride the day and the minute
  it is planned to leave, its line, and where one gets on and off where that
  does not follow from what is before it (`lib/connection-code.js`). A stop
  is in it as a number made of its own address, an end in seven letters,
  others in four, and a line as one made of its name, with the day and the
  minute in five: of the trips at a stop these nearly always leave one, and
  the stop where one gets off tells apart those that are left. A code that is
  cut off names nothing, also where a ride ends, as each says whether it is
  the last. It is written in 30 letters and digits, without vowels, so that no
  code spells a word, and without l, which looks like 1. That of a regional
  journey has 40 to 50 of them. Two stops of 250,000 may have the same
  number: the server tries both, and takes the one the rides call at. It finds
  each ride again as the trip of that line that leaves the stop at that
  minute, in a later timetable as well, and also where one changes at a stop
  outside the area. Addresses as they were written before lead to the short
  one (301).
- **The address in the page.** Opening a stop, a line or a trip puts its
  address into the address bar, back closes it again, and a reload keeps it.
  A trip opened at its address brings the map to it: between the stop it
  left last and the next one, or to all of its run where it is not under way. The page finds its files and data from where the instance is,
  which `first.js` makes the base of the page: the server sends the page at
  an address with a `<base>` as many steps up as the address is deep. A
  button beside the close button of the details passes the address on: on a
  phone with the phone's own sheet, on a computer copied, which a note says
  for two seconds. Of an open connection a phone passes on a message with the
  link in it (`connectionMessage`, #477): the title of the connection as its
  headline, with how long it takes and how often one changes, then each ride
  with when and where one gets on and off, its line and direction, the walks
  between them, the delays known by then, and what is wrong, so that it can be
  read without a network. As one text, as many a messenger takes the link alone
  where it is given beside a text. The title of a connection
  has its date, and a preview of its link its lines, how long it takes and
  how often one changes (`connectionWords`); that of a list for a chosen time
  that time. Installed as an app, the page has no address bar of its
  own, so the button is the way to share there.
- **What search engines get.** At an address the server writes the title
  and the description of what it names into the page ("Abfahrten Nürnberg
  Plärrer live", with up to six of its lines, the busiest first, and the
  other kinds that call there; a stop whose name does not say its town
  with the town, "Abfahrten Bruck/ER Rotes Kreuz, Erlangen live"), its
  address as the canonical one, and the details opened as the page shows
  them at that moment ([#254](https://github.com/xiidoz/netnou/issues/254)):
  of a stop its name with that town below it, its departures, and its lines
  as links to their pages (#255); of a line its stops as links to theirs,
  with its vehicles along them (#256); either name the main heading of the
  page. The plain page links the stations near where the map first opens
  (#257). Before, the pages of all stops and lines were one
  page with a few words of their own, and no search engine had reason to
  keep them. Both are drawn by one module, `panel.js`, which the page
  makes into its own elements and the server into HTML, so that what a
  search engine reads is what a rider sees; the script takes the details
  over and keeps them live. For that the server writes, beside them, the
  answer they are made of into the page as data
  ([#333](https://github.com/xiidoz/netnou/issues/333)): what
  `/api/address` says of the address and what the details' first question
  would get, a line's without where it runs, which can be as large as the
  page. The script takes it as its first answer, so the details are open
  details from its start, also where no answer comes after the page, as
  with a link opened on a train before a tunnel: their way back, Back to
  them, their switches and their filter work, and they say that the
  connection is lost as other details do. It costs a stop's page 2.5 to
  12 KB more as it is sent, gzipped (about 50 KB without; Frankfurt (Main)
  Hauptbahnhof the most), a line's 2.5 to 5 KB. A row says in its data
  what it opens, as the
  server's page has no script: the page listens to the details for it. The
  sitemap lists every stop and line, 14,228 addresses for the default area
  in one file, and the 269,995 of all of Germany in six files under an
  index, as a file may hold 50,000, each dated by its timetable.
- **Notes in the head.** Some operators write whole pages into one note and
  attach dozens to one trip, and the head does not scroll. So a note that
  does not fit shows its headline, or its first lines where it has none, on
  a button that opens it in full in a dialog, and the notes there is no room
  for are a line that names their number and opens them. On a narrow
  screen, where the details are a sheet, every note is one line and there
  are four lines for all of them, the page's own among them. On a wide one
  a note of up to 120 characters stands there in full and a longer one has
  two lines, and the notes of the feed may take a quarter of the height the
  details have by themselves, four lines in any case. What warns comes
  first, with the sign of a warning where the other notes have a bullet:
  that the trip is cancelled, then the notes the feed marks as warnings.
  In the lists of trains, the departures of a station and the vehicles of
  a line, a train with such a note has the sign after its delay, which the
  warning mostly explains; a pointer on the sign is shown what the warning
  says.
- **The details as a sheet.** On a narrow screen the details are a sheet
  from the bottom. The bar at its top and its head move it between three
  heights: its head alone, about half the screen, and up to the header
  card. Dragged and let go of slowly it comes to rest at the nearest of
  them; flicked, at the next one in that direction. Below the lowest it
  closes. A tap on the bar takes it one height up, and from the highest
  back to the middle. The height holds while the details stay open, and
  what is chosen on the map is moved into the part the sheet leaves free.
  Its button to close is in sight, as on a wide screen, beside the share
  button and the heart; between them, for a stop, the button that makes the
  details its board. "How it works" is such a sheet too, with its button to close,
  and closes when it is dragged down as well. Details opened from other
  details have the way back to them above their name, named after them
  ("‹ Nürnberg Plärrer", "‹ 84 → Dr. Erler Kliniken"): the step back the
  device's Back takes too, whose entry in the history keeps the name
  (`history.state.from`), also after a reload. All of
  this is plain pointer events in `app.js`.
- **The header card folds.** A grip at its foot folds it to its title row
  and the line that says positions are calculated, and unfolds it again: a
  tap or a click, or pulled and pushed as the bar of the sheet is, coming to
  rest folded or unfolded. Folded, a lens in the title row opens the search
  in its place. With a mouse the grip is a row with a chevron. On a phone
  the card folds by itself while details are open, so that the map between
  card and sheet has room; the grip unfolds it over the map for the search
  and the filters, and a touch on the map folds it again and does nothing
  else (one on a button of the map works that button first). Held sideways it
  folds as well ([#424](https://github.com/xiidoz/netnou/issues/424)): the
  details stand beside it there, and the map's buttons below it. Where they
  have no room on top of each other, in a low window or under the card
  unfolded again, the zoom keeps its place and the others stand beside it
  (`sideways` in `app.js`), so a press on one of them leaves the card
  unfolded there; in a window too low even for the zoom they are hidden, and
  none is ever covered in part. The fold lasts as long as the page is open.
- **The lines of a stop to show** ([#164](https://github.com/xiidoz/netnou/issues/164)).
  Beside the departures a chip says which lines they are of, all ("Filter",
  #255) or only those chosen, and opens a sheet to choose them in: the directions of
  each line, where a direction is the line with the station it goes to next
  (`public/choice.js`), as the feed has no directions and the destinations of
  a line vary (the U1 has eleven at Nürnberg Plärrer). Each shows as the line
  is drawn as a vehicle on the map, its arrowhead turned to where it leaves
  the stop. A direction chosen has a check mark, and "All directions" comes
  first, chosen while none is: a tap chooses, so nothing is crossed out there
  as a kind switched off in the legend is. The server chooses among the departures before it counts them
  (`/api/departures?lines=`): the 40 of a busy station would hold few of a
  line that comes twice an hour. The choice is in the address of the stop
  and of its board, and a favourite stop keeps it and opens with it; a
  further stop of a board shows all its lines. A screen on a wall
  (`display=fixed`) has no chip: it shows its stop as it was set up, at a
  platform the departures from that platform. Below the name it says
  nothing where it shows every line, and where a choice was kept for it,
  which lines it shows: "Linien" and their badges, of a line some of its
  directions with an arrow and where they go, as nobody passing it can open
  the filter ([#352](https://github.com/xiidoz/netnou/issues/352)).
- **All lines of a stop** ([#255](https://github.com/xiidoz/netnou/issues/255)).
  A switch below the name shows either the next departures, by when they
  leave, or all lines of the stop, by kind and name, each beside its ways
  with the next departure each way. A way is a direction as for choosing
  (#164), named by where most of its trips go from here; the directions of
  a line with the same name are one way, as the RE1 leaves Nürnberg Hbf for
  München by six next stations. A way with no departure within 24 hours
  says so where the time stands: night buses on a weekday, replacement
  buses, trains to a stadium. The badge of a line leads to it, a link to
  its page that the page opens in its details. The server works the ways
  and their departures out of a day's departures of the station
  (`Timetable.linesAt`, a few milliseconds at the busiest), only while the
  page shows them (`/api/departures?list=lines`), and writes them into the
  page of the stop behind the switch, so that a search engine finds the
  lines as links. The chip beside the departures says "Filter" while every
  line is shown, as "All lines" is the switch beside it, and chooses among
  the departures only: the list of all lines shows them all. A board and a
  screen on a wall have no switch.
- **The stops of a line** ([#256](https://github.com/xiidoz/netnou/issues/256)).
  The details of a line list its stations in one direction at a time, a
  switch after "nach" naming the two by their destinations; on a line with
  a ring for each station, as a trip has its stops, each a link to its page,
  with the town below a name that does not say it. Only 22 % of lines call
  at the same stations both ways, so each direction has a list of its own:
  the run most of its trips take, with those of runs that go further added
  at its ends and the stations some runs have between two of its stations
  put in their place (`Timetable.lineWays`, worked out once for each line).
  That holds 90 % of the stations of all of Germany; what is left is on
  branches, drawn where they leave the line or join it, the line going on
  beside them. Below a station where a twentieth of the trips of the
  direction start or end, a line says so: half of all directions end at
  more than one station. A direction is named by the destination its
  trips show over most of the way they go, not by that of its short runs.
  Its vehicles are drawn on that line where they are, between the middles
  of the rows of their two stations as far as they have come, as the map
  draws them with their flags. In the page as sent they are an SVG over the
  list, placed by its attributes, as the CSP of the page allows no style
  attributes. In the page they are drawn as the map draws its own, with
  its helpers, on a canvas over the line of the list, along the times the
  server sends for each, every frame of the map's loop while they are
  shown; over each is a button that cannot be seen, for a tap, the
  keyboard and a screen reader, and the ring of the keyboard focus is drawn
  last on the canvas. An element that moves a third of a pixel a second
  went by whole pixels in Firefox and in Chrome on a phone, whether a
  transform set every frame, a layer of its own or an animation moved it;
  a canvas draws it where it is. Each opens its trip, and from a trip the
  line opens in its direction.
- **To and from a stop**
  ([#430](https://github.com/xiidoz/netnou/issues/430)). At the foot of a
  stop's details are two buttons, for the connections to it and from it. They
  do without its name, which can be long and stays in sight in the heading; a
  screen reader gets it. Each asks for the other end in those details, where
  the button was and where the answer comes
  ([#445](https://github.com/xiidoz/netnou/issues/445)): the question lies
  over them (`state.asking`), with a way back to them, and they stay as they
  are under it. On a phone their sheet goes up as far as it can meanwhile, as
  the keyboard takes the lower half of the screen; a screen as low as a small
  phone held sideways has the sheet over the header card. The question has a
  field of its own; one thread searches for it and for the header card
  (`searchIn` in `app.js`). It lists stops alone: not the one that is the
  other end, but those a short walk away, whose list begins with the walk and
  has the rides that spare it; none raised for being near the map, and once
  the name of a town is typed in full its station first, as the trams and
  buses of a town run far more often than its trains (`stationOfTown` in
  `search.js`). The question is a step of the history of its own at the same
  address, so that Back ends it and nothing else; the list takes the step's
  place. What is opened over it, from the map or the header card's search,
  leaves the step with what was typed, and Back brings the question again.
  The head of the list has both ends in a box: a tap on one asks for another
  in its place, and a button beside them swaps them.
  The list (`journeyLists` in `panel.js`) is
  details of their own, at `stop/<from>/to/<to>`: what `/api/journeys` answers
  from now on, asked again every minute, as often as the realtime feed is
  fetched. The later ones a visitor has asked for stay after the new answer
  as they came (`mergeConnections`), unless they were for other minutes to
  change, another walking pace, another longest walk or other kinds of
  transport; each day to come has its own heading. These four are set in a
  sheet of their own ([#457](https://github.com/xiidoz/netnou/issues/457)),
  which opens from a button beside the time and from the settings, and the
  list is asked for once it closes. Its button has a dot where one of them
  differs from the usual, and the head of the list says which, but for the
  walking pace. A kind of transport left out stays in a
  connection that is opened from a link or was kept. A
  ride has its delay as the flag a vehicle has on the map, and the sign of a
  warning where one only catches it because it is late: without its delay
  less than a minute would be left to change to it, after the ride and the
  walk before (`caughtOnlyLate`). Fewer minutes than the visitor wants to
  change bring no sign in the list: the ride is caught all the same. Where a
  visitor goes is theirs: the search is in the browser, of the address the server reports
  the visit as one of the stop it starts from, and the list is not among what
  the browser keeps for a start without a connection.
- **From where the visitor is** ([#430](https://github.com/xiidoz/netnou/issues/430)).
  The question where from has the visitor's own place first. With their
  position shown on the map, the button "to this stop" opens the list at
  once; it waits for the position where it is on its way, for 4 seconds at the
  most for a better one where the first is a rough one, and offers their
  place again if that comes later. The server is not told where they are: the
  page looks for the served stop that is the shortest walk from them, among
  the eight nearest in the list of all stops it has for the search
  (`stopsNear`, `startFrom`), asks for the connections from that stop, and
  puts the walk from their place before the first ride itself (`fromPlace` in
  `panel.js`), for each ride to the stop it leaves from. It finds these walks
  on the [footpaths](#walks) around, which it loads for that, and draws them
  on the map. Where the nearest stop is further than the longest walk, it
  loads more of them before it settles on one, as a stop at their edge may
  be further than it looks. Until they are there, for 2 seconds at the most
  before the list opens, and without them the walk is reckoned from the
  straight line, 30 % longer (`estimated`). It is as well
  where they have no way of half an hour to any stop around, as they then
  have a gap at that place. A stop without such a way, as across a river, is
  not started from where another one has one.
  That walk is counted anew as they move, and a connection says in how many
  minutes to set off; one they would no longer reach says that it is tight,
  and later ones are fetched where few of the others are left (`fillUp`). The
  address is that of the connections from the stop, and only the step in the
  history knows that they are from where the visitor is (`mine`): whoever
  gets the link sees them from the stop, as the visitor does whose position is
  not shown, or who is further than 1.5 km from it by then, or half as far
  again as it was when it was found (`placeOf`). The nearest stop is taken
  also where it is a longer walk than the visitor wants, up to 30 minutes
  ([#449](https://github.com/xiidoz/netnou/issues/449)): the list then says
  so above the connections, and has none from a stop further still. Else it
  has only connections that begin with a walk no longer than the longest one,
  as counted from their place, and puts in what the answer has beside its
  connections for that ([Connections](#connections)). Where none of those can
  be reached any more, and no later one is found in four answers, it has
  those from stops further away, up to 30 minutes, rather than none, and says
  how far the nearest of these is. Where no
  stop is as near as that, or the position is a rough one, the question says
  so and lists the nearest stops to choose from.
- **When to leave, or to be there** ([#470](https://github.com/xiidoz/netnou/issues/470)).
  The third row in the box of the two ends says what time the list is for:
  from now on, from a day and a time the rider has chosen, for an arrival by
  then, or for the last connections of a night, chosen in a window like that of
  the lines of a stop (`leave.js`, `openLeave`). Every choice there counts at
  once, and the list behind it is asked for once the choices pause. The day
  folds a calendar out under its field (`renderCalendar`): every day of the
  timetable from today on, up to a year, in weeks that run on across the
  months, so that the days around the end of one stand together. More than six
  weeks scroll, below the name of the month at their top and an arrow to the
  one before and the one after it (`leaveMonths`, `showMonth`): how far a
  timetable goes is up to the feed of the installation. That name opens all
  months it has in place of the weeks (`openMonths`). A day that cannot be
  chosen says why once it is pressed, or where the arrow keys end: the
  timetable ends before it, or it is over (`explainGrey`); of days beyond the
  year the calendar has at most it says nothing.
  The time is a field of the browser's to type in; where the screen is touched
  a clock folds out under it in place of the calendar (`clock.js`,
  `drawClock`), as a page cannot say whether a phone's own begins with a dial
  or with digits. A finger picks the hour on its dial and then the minute, by
  fives with a tap and every one while it moves, and what it is lifted from
  counts; the button beside the two numbers has them typed instead. The hand
  is always on a number and glides to the next one, whether that is tapped or
  a finger moves over it (`glided`, in frames of its own); a number counts once
  the hand is there (`pickNumber`), as it would stand still while the list is
  drawn anew, or as soon as anything else is pressed. Where the visitor's clocks go to 24 the
  hours stand in two rings, else in one beside the two halves of the day
  (`dayHalves`).
  A week begins as in the visitor's region (`weekStart`). The time
  is kept with the open list and in its address
  (`?leave=2026-12-29T18:00` or `?arrive=`, by the clocks of the area, whatever
  zone the visitor's device is in, and `?last=2026-12-29` for the night after
  that day, which ends at five in the morning), so that it is there for Back,
  after a reload and for whoever gets the link; it stays as the ends change or
  are swapped. For a time to leave the question to `/api/journeys` is the one
  for later connections, `since`: the server knows nothing of it. What a rider
  can reach from where they are is measured from that time as well
  (`fromHere`). A time that has passed, on the way or in an old link, or a
  last connection that has left, gives the connections from now, says so and
  goes from the address (`passWhen`). The minutes until a connection leaves show within
  the hour only, delays only where they are known; where none of a list has
  one, there is no question mark at each (`byTimetable`), nor at the stops of
  an open connection that leaves in more than an hour. That one is without the
  other vehicles of its lines as well, as where these are now says nothing of
  then (`hoursAhead`); a list for another time that has no connections has no
  vehicles on the map at all, for the same reason. The board of a list keeps
  the time, a wall is always from now on.
- **The end of a list.** A list of arrivals or of last connections is about
  the ones at its end, so it says there what comes then: that later ones
  arrive after the time, or until when nothing goes; and above it where none
  is in time, or connections run all night (`aboutTime`). Where the next one
  leaves about a day later there is no "until", here or after a missed change:
  the time alone would be read as that of today. As the last one listed
  leaves, what comes then is asked for at once (`tickTimes`). As it comes, the
  sheet rises by what it takes to have that end in sight, and where that is
  not enough the list begins there (`showEnd`); a board drops the first rows
  where it has no room for all (`keepEnd`), and a screen reader hears the last
  connection in time instead of the first (`listHeard`). They stay in the
  order they leave. Above a list for another time a link brings the ones before
  it (`loadEarlierConnections`), and the list stays where it is as they come. A
  connection where missing a change leaves nothing more that night, or gets one
  there only in the morning, says so in its row, also in a list from now, in
  its sentence and at the change once it is open (`missedSaid`): that nothing
  more goes that night, or when one is there then. The server looks for any
  other way before it says so, with the least time to change and the longest
  walk, and for when one is there with those the rider has set (`missed`), as
  the list then has it.
- **The ways of a list** ([#438](https://github.com/xiidoz/netnou/issues/438)).
  The map shows the ways of all connections of a list, or of those a board
  beside it has rows for (`connectionsOnMap`). The list comes without them: the
  page asks `/api/ways` for up to eight connections at a time by their rides,
  once the list is there, and keeps the answers for an hour, as the connections
  of the next minutes mostly take the same ways (`askWays`, `waysShown`).
  Without an answer the list and its board work as before. A way that several
  rides take is drawn once. Where kinds of transport share their tracks each
  has a strand of its own beside the others, as wide on the screen at any zoom;
  two ways count as together up to 250 m apart, and closer in each goes over to
  its own tracks (`layOut` in `strands.js`, worked out for a list, and again
  only as other ways come in; `strand` for a zoom). All are equally wide, and
  those of the next connection lie on top (`strokesOf`). Each line has its
  name on its way once, in the badge of the rows, which is square where a
  vehicle is round; one that has no room clear of the cards, the open stops,
  the visitor's position and the other names is left out until there is some,
  and one that has a place keeps it while the map moves (`placeLabels`). All
  are equally large, as in the rows; that of a line of the next connection goes
  on the way that takes, and to another of the line only where there is no room
  on that. The names appear once the page has put the map on the ways, well apart from
  each other where the ways are long enough. A tap on one, or on the way itself
  (`wayHit`), opens the next connection that takes this line there, and a
  finger that covers several side by side the first of them; a mouse and the
  crosshair are told which one (`connectionInShort`). Beside a board, whose
  rows open nothing either, it does nothing. The names of the two ends go
  beside the ways, not across them:
  to whichever side of their sign is in sight, clear of where one changes and
  of the vehicles of the next connection, and covers the least of the ways, and
  of those of the next connection least of all (`placeStopNames`). Where one
  gets on, changes and gets off with the connections has its ring at any zoom,
  and with the next of them its name as well where there is room. It lies over
  the other stops, here and with one open connection, as the names of the
  lines do, and under the vehicles (`raised` in `draw`). Beside a
  board the ways, the walks and the names are larger, as far as its rows are
  (`boardSize`), as it is read from as far away. The vehicles of the
  connections are the only ones on the map, as beside one open connection, and
  those of the next one have the ring. A vehicle that is still to come to
  where one gets on with it has a thin line from it to that stop, here and with
  one open connection, so that it does not stand out beside no line: how it
  gets there comes with the ways (`before`), and which part of that it has
  still to go say the timetable, its delay and where it is (`drawComing`,
  `wayThere`). Around the ways one rides these lines are laid out with them,
  so that each lies beside the others there as well (`coming` of `layOut`,
  `comingLine`). The map is not put on these lines, only on what one rides and
  walks: that of a vehicle outside it leads to its edge. The map goes to the ways as the list
  or the board opens, as the edge of the board is let go, and when a new way is
  out of sight (`fitList`), beside the header card or below it, whichever shows
  them larger (`fitClear`). Once the rider has moved the map or had it follow
  their position, it stays where it is (`keepMap`) until the list or the board
  is opened anew. As a result of a search is tapped, a phone's keyboard may
  still be up and the page only as high as what it leaves of the screen: once
  the map has the rest of it, it goes to the ways again, as it does to a line
  or a town (`bring`).
- **An open connection** ([#430](https://github.com/xiidoz/netnou/issues/430)).
  A connection of the list opens with all its rides, as details at an address
  of their own (`connectionHead`, `connectionTimeline`): the stops where one
  gets on, changes and gets off, as those of a trip, between them each ride,
  which leads to its trip, each walk, and the minutes left to change. The
  line beside them is one from the first stop to the last: a ride in the
  colour of its kind, dashed where one is on foot, on a walk as at a change.
  What is wrong has its sign on that line, beside its words (`railSign`): a
  warning where fewer minutes are left than the visitor wants to change, and
  at a ride one only catches because it is late; a cross at a change that is
  missed, a ride that is cancelled and a stop that is left out. A stop
  where one gets off leads to what leaves after the arrival there. It opens
  at once with what the list says of it and then asks `/api/connection` by
  its rides, not by a search, so that it stays the one that was chosen: a
  change that no longer works, a ride that is cancelled or a stop left out is
  said in its place. The map draws all its rides, and its walks along the
  footpaths, rings each of its
  vehicles, and is put once on all of it (`wholeWay`), as on a line. There the
  vehicles it rides with are the only ones on the map, each until one has got
  off it (`gotOff`), and of the others of its lines each for as
  long as it is on a stretch one rides, in either direction (`standingOut`):
  the server says from when until when that is, by the stops of its trip
  (`alongRides`, `vehicles` in `/api/connection`), and keeps them where it
  thins out (`lines` in `/api/vehicles`). They carry their line at any zoom,
  whatever kinds are shown. Opened after its
  last arrival it says that it has run and leads to the connections from now.
  Once the live data of its trips is gone its address opens the list, which
  says so: the server keeps no history of delays, and by the planned times
  alone a change could be shown that only worked because a train was late. It
  is kept for a day for a start without a connection, as a trip is.
- **The board of a stop.** The button with outward arrows in the corner of
  a stop's details, between the heart and the share button, makes them a
  board of its departures; in the same place on the board, its arrows
  inward, it makes them the details again. It is in the corner, with what
  changes what the details are, and not beside the switch of the views and
  the filter of the departures, which change what they show
  ([#81](https://github.com/xiidoz/netnou/issues/81)), the same on every
  screen: beside the map on a screen wider than high, below it on one
  standing upright, a phone among them. The map gives the board its share of
  the screen and keeps the stop in its middle; the edge between them is
  dragged by a grip in its middle, or moved with the arrow keys, from a
  quarter of the screen to three quarters, and from there to all of it, where
  the map is gone and the board names the timetable data at its foot. Its
  type grows with it (container query units), and it shows as many rows as
  it has room for, whole ones; a row is not a button. Where a board is less
  than 21 of its type wide, as on a phone, alone on a screen standing
  upright or on 40 % of a wide one, a row puts the time and the delay below
  the minutes and a destination may take two lines; one with no delay
  reported has "13:40+?" there, in line with "13:39+1"
  ([#352](https://github.com/xiidoz/netnou/issues/352)). The board is part of
  the address of the stop (`board=<share>`), also with the controls, so that
  the address opens it again and `display=fixed` puts it on a wall. How
  departure times show is one setting for every list of them: the time of
  day a train leaves, the minutes until it leaves, counting down between
  two answers of the server, or both; on the board a clock can be switched
  off. Every time shown is when the train leaves or arrives, the planned
  time moved by its delay: beside it the delay is a sum with the planned
  time, "13:37 13:36+1", the planned time grey and without the "PM" of a
  12-hour clock, which the time before it says ("1:37 PM 1:36+1"), so that a
  rider sees when to be there, and that the delay is already in it; on time
  "±0" alone. Beside
  minutes the delay stands alone. Minutes go up to an hour; a train further
  off shows the time it leaves in their place, and where the next day
  begins, a line says "morgen". A departure in the details is a row in two
  lines, in the order of the board: the line's badge, where it goes and on
  the right when it leaves, the minutes or the time; below where it goes, in
  small print, the time it leaves, the delay and the platform. Where it goes
  has the width of the row, and a row is a finger high. A board has up to four stops
  ([#163](https://github.com/xiidoz/netnou/issues/163)), each in a block of
  its own or merged into the list of the block before it, the address naming
  them in the board's order (`with=`, `block=`). A merged list orders the
  departures of its stops by when they leave and ends at the earliest last
  departure of a stop whose answer the server's limit cut short, so that a
  busy stop does not seem to stop running. The blocks share the board's
  height, and stand side by side in columns where the board is wide enough
  for type of a readable size. The map rings every stop of the board; a stop
  a later timetable does not have stays in the address and says so in its
  place.
- **The board of connections** ([#438](https://github.com/xiidoz/netnou/issues/438)).
  The list of connections has the same button and becomes the same board
  (`canBeBoard`), for a screen at home that says which train to take and when
  to leave. A row has the way in large type, when it leaves and arrives and
  how long it takes, and in how many minutes to leave; below, smaller, the
  stop where a walk comes first and the changes (`journeysBoard`). Rows are
  read, not tapped. What does not fit a row goes in steps: first the walks
  after the first ride, then the planned time, never a ride (`fitWays`). The
  board asks for later connections by itself until it is full, and once more
  for those it holds from an earlier answer, whose delays an answer from now
  does not renew (`fillBoard`, `renewConnections`), four times after an
  answer at the most; for those given without realtime data as soon as the
  list has some. A connection caught only because of a delay says so in words
  beside its sign. Each such question starts right after the connection
  before the first old one (`boardNeeds`): a late train that has made up time
  leaves earlier than it is held with. On a wall the address keeps what it was
  set up with, its board, its lines and its section of the map, also while its
  stop is gone or the server does not answer (`boardOfWall`). With connections
  it has a section only where the rider had moved the map before
  (`displaySearch`): else the map of the wall goes to their ways, on a screen
  of any size, and the address says nothing of it.
- **The walk from home.** A screen on a wall does not know where it hangs,
  and its address may be passed on, so `home=` holds only the minutes to the
  stop. They count as the walk before each connection (`fromHome`): in when
  to leave, in what can still be reached, and in the longest walk, as in a
  list from where the visitor is; and the connections are asked for from that
  many minutes on. "As a wall screen" from such a list starts at the stop most
  of its connections begin at (`homeStart`), not at the nearest one, where the
  search began: the walk by way of that one would be longer than the
  one the list says.
- **Search.** The field in the header card finds stops and lines by name.
  The list of all of them is fetched when the field is first used, and
  searched in the browser: what is typed stays there, and so do the
  visitor's position and what the map shows, which the order of the
  results makes use of. A stop matches if every word
  typed begins one of the words of its name, in any order; matches inside a
  word come after those, and close spellings are tried where nothing else is
  found. Among equally close matches the stop with more service comes
  first, and with the visitor's position known, service counts for less the
  further away a stop is. Without it, what the map shows is near
  ([#154](https://github.com/xiidoz/netnou/issues/154)): what is in view
  counts in full, and what is outside the less the further it is, at the
  scale of the view: as far outside it again as it reaches from its middle,
  a sixteenth. With the map on Hersbruck its Plärrer comes before the busier
  one of Nuremberg; with all of the country in view, service decides. The
  same holds for lines. `search.js` holds all of that and knows nothing of
  the page, so the tests run it as it is. Choosing a stop moves the map
  there and opens its departure board. A line is found by the beginning of
  its name, with its mode in front if somebody types one ("bus 33"), and is
  told from others of the same name by where it goes and who runs it.
- **Favourites.** A stop or a line becomes a favourite with the heart in its
  details ([#245](https://github.com/xiidoz/netnou/issues/245)), and is
  kept in the browser (`netnou.favourites`) by what its address says: its
  name and its place, and for a line its mode and operator as well, not by
  its id, which changes with every timetable. The search thread looks them
  up in its list as `/api/address` would, the stop of the name nearest the
  place within 1 km, and the line nearest within 10 km; one that a timetable
  no longer has is not listed. With nothing typed, the search lists the
  favourites, under the headings it has, the stops among them that are on
  the map first, then the others, each in the order they were marked
  ([#257](https://github.com/xiidoz/netnou/issues/257)): with thirty of
  them, those of the town on the map are at the top. While typing, a favourite that
  matches as closely as the search goes comes first among the stops or the
  lines, with a heart at the end of its row. The order of towns, lines and
  stops stays as it is. On the map a favourite stop is a heart in place of
  its pill, white with the dots of its kinds in rows that narrow as the heart
  does (`heartMark` in `stops.js`), at every zoom, with its name from zoom 11.
  Below zoom 14, where the map has no stops of its own, it lies above the
  vehicles, and a tap finds it before them; from there it lies with the other
  stops, under them. For that a stop is kept with its kinds, which the map
  has no stations to take them from when zoomed out. An open favourite has
  its ring in the shape of the heart, at the same distance all round, cut
  once on a canvas of its own. A screen on a wall shows none.
  A list of connections has the heart too: its route
  ([#476](https://github.com/xiidoz/netnou/issues/476)) is kept by the names
  and the places of its two stops, or, where it starts at the visitor's own
  place, by its destination alone, and starts from wherever they are when it
  is opened. The routes come before the lines, without a heading; opened,
  each is the connections from now.
- **Kept connections**
  ([#476](https://github.com/xiidoz/netnou/issues/476)). The bookmark at the
  top of an open connection keeps it in the browser (`netnou.connections`),
  under its address, with all that its list drew of it: it can be drawn
  without the server. It stays until the end of the day it leaves on, or
  until it has arrived. They are one row at the top of the search, which
  names the next of them; the row opens their list, by day. From three hours
  before it leaves until it arrives the next one is on the header card, below
  the search. The list has no address, since nobody else could open it: it is
  a step of the history at the address of the map, whose state says what it
  is, so that Back and a reload open it again. One that has left says so in
  the list and still opens until it has arrived; after that it opens the
  connections from now on.
  What is known of them is asked anew by their rides, as an open connection
  is, one after the other: of the one on the card each minute, with the list
  open of all that leave within those three hours each minute and of the
  others once. Where a new timetable has given the trips other ids, or
  their ids to other trips, the address finds the connection by its lines and
  times; where it is not in the
  timetable any more, the row says so, and opens the connections around its
  time. A screen on a wall shows none.
- **Stations near the map**
  ([#257](https://github.com/xiidoz/netnou/issues/257)). Below the
  favourites, with nothing typed, the search suggests stations a rider is
  likely to look for, under "In der Nähe": five, as many fewer as there are
  favourites beyond two, and two from five favourites on, so that together
  they fill the seven rows the list shows on a phone. Trips alone would
  bring up bus stations: the feed splits most main stations into several
  stations, Hamburg Hbf into seven, and the one with the long-distance
  trains has the fewest trips of them. So the stations within 300 m of each
  other are one place, which counts their trips, each station's times the
  number of kinds that stop there, so that an interchange outweighs a bus
  station; and a place is suggested by its station with the
  furthest-reaching kind, long distance first. Zoomed out further than a
  town (the view reaches more than 15 km from its middle) the towns with the
  most trips near the map are suggested, each by its biggest place: Berlin,
  Hamburg, München, Frankfurt and Düsseldorf Hbf for all of Germany; zoomed
  in, the biggest places near the map, at least 600 m apart or a tenth of
  how far the view reaches. Near is what it is for the order of the search,
  the visitor where their position is shown. `nearby.js` holds the rule,
  for the search thread, which works out the places once for its list
  (0.4 s for all of Germany on a desktop, a few milliseconds for each
  question then), and for the server, which writes the suggestions of the
  instance's first view into every page it sends, as links to their pages
  in the list of the search, not shown until the search is opened: from
  them a search engine finds its way to the lines of each and on to all
  their stops (#254).
- **What a line is.** The trips of a name, mode and operator that share
  stations, also through others
  ([#152](https://github.com/xiidoz/netnou/issues/152)): DB Regio runs an
  S1 in Nuremberg and one in Munich, and one operator runs the trams of
  Chemnitz and of Zwickau. In all of Germany (feed of 14 October 2026) 1,020
  of the 24,558 names of lines are lines in more than one place, in the
  default area 11. A line that runs in pieces, such as around works, is its
  pieces, each with its own destinations. A line has
  the middle of its stations as its place, and among those of its name it
  is asked for by that (`/api/line?at=`); a trip names the place of its
  line (`lineAt`), so that its badge opens the one it is on.
- **The town of a stop.** A word typed may also be a word of the [town](#towns)
  a stop is in, whether its name says the town or not, and it may be typed
  as a word of a name may: in part, without its umlauts, with a slip. A
  result has its town below its name where the name does not say it, which
  is where a word of the name is the town, or the first long word of it:
  "Marienplatz" has "München" below it, "Nürnberg Plärrer" has nothing, and
  "Nürnberger Straße" has its town, since many towns have one; so has
  "D-Froschenteich", whose D says Düsseldorf only to whoever knows it. The
  stops of a trip through more than one town have their towns below their
  names by the same rule
  ([#246](https://github.com/xiidoz/netnou/issues/246)): Erfurt's
  "Hauptbahnhof" on the way from Berlin to München. Those of a trip within
  one town have none.
- **The list of the search.** All of Germany is a quarter of a million
  stations, and every visitor who searches loads the list of them. It is
  therefore as small as it gets (`lib/search-list.js`,
  [`/api/search`](api.md#get-apisearch)): one column for each property, the
  names as one text and the places as whole numbers. The stations are in the
  order of a curve that goes through every place of the map (Hilbert's), so
  each is near the one before it, and a place is written as the small
  difference from that one. The towns are named once, and a station has the
  number of its own: in that order the stations of a town follow each
  other, and the towns add 3 to 4 %. Compressed the list is 3.0 MB for all
  of Germany and 170 kB for the default area.
- **A station of the search has no id.** The ids of a feed need not outlast
  one version of it: of the 112,000 stations that gtfs.de had under the same
  name at the same place in January and in October 2026, not one had kept
  its id. In the list they would be a quarter of its size. The departures of
  a station found by the search are asked for by its place instead, and the
  list gives every station a place of its own.
- **The search has a thread of its own.** `search-worker.js` loads the
  list, gets it ready and searches it, so that none of this holds up the
  page: with the list of a country, getting it ready takes a phone about a
  second. Of the questions that come in while the thread is busy it answers
  the last.
- **A word is looked for by reading through the names.** Nothing is built
  for each stop. The words of all names, as they are compared, are one text,
  and a word typed is looked for in it from end to end. The longest word
  typed comes first, as the fewest names have it, and the other words are
  looked for only in the names it left. What a name abbreviates ("Hbf",
  "…str.") is found by the forms of the word typed that such a name answers
  to, and an abbreviation that is typed is looked for as the word it stands
  for as well: "hbf" finds a "Hauptbahnhof". For the list of a country a search takes a few milliseconds on a
  desktop machine.
- **A town is a result of its own** (#24), and choosing it shows all its
  stations on the map. It is found where a word of its name begins with each
  word typed, from three letters on; not by a word inside its name or with a
  slip, as a stop is, since the towns come before the stops and would push
  them aside. Of exactly the name typed it comes first, the others by the
  service of their stations, near the visitor or the map as a stop is, and
  three at most. Its service and the rectangle around its stations are
  added up from the stations when the list is got ready.
- **Own position.** A button above the zoom buttons shows where the visitor
  is and has the map follow them, until they move the map themselves: on a
  phone in the middle of what the header card and the details leave free of
  the map, or as near to it as keeps an open stop in view with them. It is
  off at every start, and a visitor outside the area is told so while the
  map stays where it is. The marker lies under the vehicles, with a ring
  wider than their markers, so that both show when the visitor is in one.
  The button and the following are the page's own, not MapLibre's
  `GeolocateControl`: that control moves the map before it says where the
  visitor is. The position stays in the browser ([what the server gets to
  see](deployment.md#running-a-public-instance)).
- **The way the visitor faces.** On a phone a cone at the visitor's
  position shows which way they face, and a second press on the button has
  the map turn with them
  ([#418](https://github.com/xiidoz/netnou/issues/418)), as the map apps of
  phones do; one more press, or the compass needle, has north up again. The
  icon of the button is a crosshair: empty, with a dot while the map
  follows the visitor, with an arrow on blue while it turns with them too.
  Dragged or turned by hand, the map stops turning with them. On foot the
  way is that of the phone's compass: its upper edge lying flat, what is
  behind it held up. On board, from 9 km/h on, it is the way the position
  moves, as steel bends a compass and few hold their phone the way the bus
  goes; that way is kept while the vehicle waits and in a tunnel, for a
  minute after the last one or until the visitor has walked for five
  seconds. The map follows the readings as on a spring, a little with every
  frame, as they come seldom and unevenly. An iPhone asks the visitor with
  that second press whether the page may use the compass. Where the device
  has none, as most computers, or the map cannot be turned, the second
  press switches the function off.
- **Offline start.** The service worker keeps the page's files per version:
  the server writes the version of the files (`pageVersion`, a few characters
  of what they hold) into `sw.js` as it sends it, so that a browser installs
  it anew whenever one of them has changed, with a cache of its own that it
  fills with all of them at once. A start asks the network first, so that an
  update shows at once. Where no answer has come in time, as on a connection
  that hangs in a tunnel, where the network fails, or where the server behind
  it does (a 5xx, as while it is restarted), it takes the page it has kept, in
  whatever language that came, and marks it as kept (#363). In time is about
  twice as long as the page took to start coming at the slowest of the last
  five starts, at least ¾ s and at most 3 s, and 3 s while that is not known:
  a start where the network answers as it usually does shows its page, without
  a held one first, and one where it does not shows the kept page soon. A page
  then takes all its files from its own version, and so do the workers it
  starts: from those kept of that version, which most pages from the network
  are of as well, and from the network where it is a newer one. So two
  versions do not mix: a page that opens its search later takes those files
  from where it took the others, also after the browser has stopped the
  service worker meanwhile, and after a newer version has taken over, which
  keeps the files of each version that a page still open is of. A page the
  service worker did not start, as at the first visit, tells it its version. Of
  the texts of the languages (`locales/`), a version keeps English, which
  fills any gaps, and those this browser has used: as the page fetches them,
  as a page it did not start says which one it is in, and, for a new version,
  those kept with the versions before it. So a start without a connection is
  in the visitor's language, and a new version does not bring every
  language's texts. A
  page that the network sends too late for its start is kept for the next one
  where it is of the kept version; of a newer one, it has the browser look for
  the service worker that keeps that. Each instance of an origin keeps its
  own. API answers are never cached by it, nor the map's tiles; what the map
  needs to start it keeps (below). What open details last
  had the page keeps itself, in the browser's Cache Storage (`held.js`, #362):
  the last 25 addresses for a day, with the area and the server's clock. At a
  start from the kept page, the address opens what is held for it at once (at
  the address of a stop by its name and place, as a favourite's link has it,
  what is held of that stop under its own address), with a note that says how
  old it is and that the page connects ("Stand 13:37 · Verbinde …"); the
  page's own first question then decides, with its answer or with "keine
  Verbindung". The installed app, which starts at the map, opens again what
  was open when it went away, where any of it lies ahead. Back and Forward
  reach the stored addresses after a reload too.
- **Departures for while the connection is lost.** A stop's answer lists its
  next 40 departures, at a busy stop a quarter of an hour. Right after a
  stop's first answer, so that the first question is as small as before, and
  every five minutes after, the page asks also for those of the next two hours
  after them (`later=1`); where "Alle Linien" can be shown, also for each
  direction's after its next. The answers between keep them. While the
  connection is lost they move up as others leave: in the stop's list as many
  as the last answer listed, on boards and in "Alle Linien" likewise; rows of
  an answer older than the list's grey as theirs. The line that more come once
  it is back stands only after the last of what is held (#364). They are held
  with the details (`held.js`), so that a start without a connection has them
  too.
- **What is held of another day.** A screen on a wall can be without a
  connection since the afternoon before, and details held from the evening
  before open the next morning. The note then names the day before the time,
  by the calendar where the area is: "Stand gestern 13:37", within the week
  before its weekday, earlier its date (`formatWhen` in `i18n.js`). What an
  answer held while the connection is lost says of its own service day
  ("heute" below a stop's name, under each direction of "Alle Linien" and in a
  line's head) stays while that day holds as the server counts days, until
  midnight or after it until its last departure, and then goes (`dayHolds` in
  `panel.js`; a stop's answer gives its day, `today.date`, and lines kept from
  an earlier answer keep theirs; a line's facts give the last trip of the day,
  `facts.last`). A line's timetable then marks the kind of day of the page's
  own date as today's, and its hour from that day's own start. "nicht in 24 h"
  is said only as far as the two hours held reach. The details are drawn anew
  as a day begins and as the held one ends, without a screen reader hearing the
  note again; the line it heard is emptied where it says an older note (#375).
- **Saying that the connection is lost.** The card's line says it, "Gerade
  offline", which holds whether the internet or the server is
  away, as dark as the text while it does; nothing covers the map, which goes
  on with what it has (#382). A screen reader hears the line once as the
  connection goes (`#status-said`), where no details are open, which say it
  themselves, and not again as they close. An empty map, with details or
  without, says that its vehicles load once the connection is back, where any
  kind is shown (#353).
- **The map without a connection.** The service worker keeps what the map
  needs to start: its style (`NETNOU_MAP_STYLE_URL`, which the server writes
  into `sw.js`), and the lists of tiles, the icons and the fonts that the style
  names, as the map asks for them; nothing is fetched ahead (#366). The
  browser itself keeps OpenFreeMap's style for a day and its list of tiles for
  an hour, and after that a start without a connection could not set the map
  up, even with its tiles at hand. Each file comes from the network first, as
  a start does, waiting about as long; where the network fails, or does not
  answer in time, the kept one comes, and for a minute after a start or a file
  found the network away, it comes at once. A file that comes later is kept
  for the next time; a new style lets go of what it no longer names. A page
  that the service worker did not serve, as at the first visit, lists the files
  it fetched once the map has drawn, and the service worker keeps those the
  style names from the browser's cache, as it does where another one takes
  over after an update. At a start from the kept page, and wherever the
  server cannot say its area yet (no connection, or no timetable yet), the
  map shows the area as the page holds it (`held.js`), with its style;
  before #366 it waited for the server's answer, and stayed without streets.
  Where a part of the map's setup failed even so, nothing kept and the
  browser's copy stale, the map is set up anew as the server answers. The
  tiles stay with the browser's
  cache, for as long as their server lets it: OpenFreeMap's ten years. So the
  map draws the streets of the places seen before, as far as their tiles are
  under the list of tiles kept: OpenFreeMap renews its tiles about once a week,
  under a new list. Raster tiles (`NETNOU_TILE_URL`) need no style: there it
  keeps nothing.
- **The search without a connection.** The search's thread keeps the list
  it searches (`api/search`) in the browser's Cache Storage, with its tag
  (ETag), each instance under its own address (#367). It asks for the list
  with that tag, and an unchanged one is a short "not modified"; a new
  timetable's list takes the place of the kept one. Where the network fails,
  the server has no timetable yet, or the network has not brought its list
  within three seconds, it searches the kept list, at once where the page
  knows its connection to be lost; the network's takes its place once it is
  in, however late. Once the connection is back, it asks for the list again
  beside the search. A kept list that cannot be read is let go of. So towns, stops and lines are found
  without a connection, also after a restart, and the favourites and the
  stations nearby show. A stop it found, which opens by its place, opens what
  the page holds of it at that place. For all of Germany the list is 12.5 MB (3 MB
  compressed); a phone reads it and makes it ready in about a second.
- **Catching up between tunnels.** On a train the connection comes back for
  seconds between tunnels, mostly without the browser noticing (#365). While
  the questions fail, the page tries again 2, 4 and 8 seconds after a try
  began, then every 10 seconds, each time up to a fifth sooner or later by
  chance, so that pages do not all ask at once after a restart of the server.
  A try waits at most 8 seconds for its answer to begin; one that has begun,
  on a slow connection, may take 20 as always. The open details try first,
  the smaller question and the one looked at: while no answer comes at all,
  the map's waits for theirs, and follows any answer of theirs at once, an
  error too. With a connection the page asks as often as before.
- **A new version.** A page that stays open runs the version it was loaded
  with: a tab, a phone that brings its tab back without loading it, the
  installed app, a screen on a wall. And what it loads later, such as the
  thread of the search, would be of the new version. The page is sent with
  the version of its files (`pageVersion`), and kept with it, so it knows
  its version also where it starts from the service worker's cache. It asks
  `api/status` which version runs, as it comes into view and every five
  minutes while it is, and once that differs from its own loads itself again
  where nobody is using it: as it comes into view, after two minutes without
  a touch, a click or a key, and on a wall at once. What is open is in the
  address and stays.
- **Texts** come from locale files through `t()`; nothing a visitor reads is
  written out in `app.js` or in the server, apart from data such as
  names of stops and notes of the feed. See [translating.md](translating.md).
- **Before any script runs** the page already says what and where the
  instance is: the server writes the title, the description, the name of the
  instance and the name of the area into `index.html` when it sends it, in the language the
  address asks for (`?lang=de`), else in the one the browser asks for, else in the main language
  of the instance, with the tags for
  previews of links and, if it knows its public address, the canonical
  address and the versions in other languages. That is what search engines
  and chats read. The script puts the same texts in for the visitor, in
  their language; both take them from `pageTexts` in `i18n.js`. A title or
  a description of the operator's own (`NETNOU_SITE_TITLE`, `NETNOU_SITE_DESCRIPTION`)
  takes the place of the page's in both, as it is: one for every language,
  or one for each. At the address of a stop, a line or a trip the script
  keeps the title and the description the server wrote of it, unless the
  visitor chose another language in the settings, which the server knows
  nothing of: then it writes its own, in that language. The
  manifest of the installed app gets the name, the language and the
  description of the instance the same way.
- **The header card comes with the page.** The scripts are large, the map
  library above all, and on a phone they take seconds to arrive. Until they
  have run, a visitor sees the page as the server sent it. So the server
  sends the header card whole: its texts in the language of the page, its
  icons drawn, a chip for every mode its timetable has (`renderPage`). Where the address
  names no language, the page is sent in the one its own script would pick
  for the browser that asks, from the languages the browser names with its
  request (`languageFor`); the answer says that it depends on them
  (`Vary: Accept-Language`). `first.js`, the one script the page waits
  for, picks the visitor's language as `i18n.js` does and shows the card
  with the first paint where the page came as this visitor gets it. Where
  the language alone is another – a browser that names none, a language
  chosen in the settings – it fetches the texts, a small module, and shows
  the card in them long before `app.js` has arrived. Where more is another
  – modes switched off, colours by delay, a display – the card stays out of
  sight until `app.js` has made it so: it would change under the eyes of
  who reads it otherwise. What `app.js` adds to a card that shows already
  is what its buttons do, the numbers on the chips and the state of the
  connection.
- **The page paints as soon as it has arrived.** Its style sheets and
  `first.js` are what a browser has to have before it paints, and each
  would be a request of its own, most of a second on a phone. The server
  writes them into the page as it sends it, byte for byte (`PAGE_INLINE` and
  `renderPage` in `lib/page.js`), and the answer allows them by their
  hashes in its Content-Security-Policy (`inlineHashes`, `securityPolicy`).
  `index.html` names them as files all the same, and they are served as
  files too: the page works from a plain web server as well.
- **What the page fetches at its start** it would learn of step by step: of
  `app.js` from the page, of the map library from `app.js`, of the area and
  the style of the map only once the script runs. The server names all of it
  in the head of the page (`PAGE_MODULES` and `renderPage` in `lib/page.js`):
  the scripts with the texts of the page's language, `api/area` and
  `api/status`, and the style of the map, or with raster tiles the
  connection to their server. The browser then asks for everything at once –
  the texts and `i18n.js` first, which the header card of a visitor whose
  language is another than the page's waits for, the rest, the map library
  above all, with less urgency (`fetchpriority`).
- **Security.** The Content-Security-Policy allows scripts, styles, workers
  and connections from the page's own origin only. The one exception is the
  map, which may be fetched from the server of its style or tiles and from
  those in `NETNOU_MAP_ORIGINS`. The only inline script and styles are the
  page's own `first.js` and style sheets, which the answer that is the page
  allows by their hashes; every other answer allows none. No other site may
  show the page in a frame, unless it is named in `NETNOU_EMBED_ORIGINS`
  (`securityPolicy` in `lib/page.js`).
- **Browsers.** There is no build step, so the page runs as written. The map
  library sets the floor: it needs WebGL 2 and the JavaScript of 2022,
  roughly Chrome and Edge 94, Firefox 114, Safari 16.4 and newer.
- **Accessibility.** Filters, the settings, the search, the dialogs, the detail
  panel and its lists are ordinary controls and work with the keyboard; the
  search is the way to a station without a pointer. The map takes the
  keyboard too: a crosshair in its free middle, the arrow keys move it from
  mark to mark, + and − zoom there, Enter opens what lies under it; while it
  has the keyboard, these keys show at its foot. Shift and the arrow keys to
  the left and right turn it around the crosshair. It comes last in the order
  of the page, after the details and the card; "Zur Karte", the first stop
  of the Tab key and seen only then, leads there at once. Right after it
  comes the card at the edge of the map that names the open vehicle or stop
  while it is out of view ("Bus 84"), and leads back to it.
  On a narrow screen the filters are one row that scrolls sideways; arrows at
  its ends show that it goes on and move it. On a wide screen they wrap onto
  as many rows as they need. The arrows are left out of the tab order and
  hidden from screen readers, which reach every filter directly.

## Known limits

- Positions are estimates. Between two stops the speed follows the speeds
  of the roads and tracks, not the vehicle's own, with no time to pull away
  or to brake, and a route is a shortest-path guess.
- The feed's own `shapes.txt` is ignored.
- Kinds of train are recognised by line names as used in Germany.
- One time zone for the whole feed (`NETNOU_TIMEZONE`); `agency_timezone` is not
  read.
- A timetable server without `ETag` and `Last-Modified` is never refreshed.
- Alerts for whole agencies, routes or route types are not shown. Of an alert
  in several languages the German text is used.
- The departure board is fixed at two hours and 40 entries, or the next ten
  within 24 hours.
- The grid of the area assumes a latitude of about 49–50° north.
- The installed app's name and description (web app manifest) are in English
  only. Right-to-left languages are not prepared.
- The API has no rate limiting.

What these mean for other feeds and countries, and where to change them:
[configuration.md](configuration.md#other-feeds-and-other-countries).

## Glossary

| Term | Meaning |
| --- | --- |
| area | the region covered, from `NETNOU_BBOX` or `NETNOU_AREA_FILE` |
| stop | a row of `stops.txt`, often a single platform |
| station | the stop that groups platforms (`parent_station`, or stops of its name nearby, #299); what the map shows and a departure board is for |
| pattern | a sequence of stops, stored once for all the trips that run it |
| profile | a set of running times, stored once: arrival and departure at every stop, counted from the first departure |
| hop | two consecutive stops of a trip |
| network, net | one of the six routable graphs: `road`, `rail`, `subway`, `tram`, `ferry`, `cable` |
| segment | the routed path of a hop on one network |
| knots | `[time, lat, lon, …]` along a vehicle's way ahead |
| mode | kind of transport as the page shows it, see [Modes](api.md#modes) |
| service day | the day a trip belongs to in the timetable; its times can exceed 24:00 |
| dataset | the timetable of the area with its route geometry, as stored in `dataset.bin`, see [The dataset](#the-dataset) |
