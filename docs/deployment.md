# Deployment

- [Requirements](#requirements)
- [Docker](#docker)
- [Without Docker](#without-docker)
- [Reverse proxy, HTTPS and sub-paths](#reverse-proxy-https-and-sub-paths)
- [Monitoring](#monitoring)
- [Running a public instance](#running-a-public-instance)
- [A screen on a wall](#a-screen-on-a-wall)
- [Troubleshooting](#troubleshooting)

## Requirements

- Docker with Compose, or Node.js 22 or newer. Nothing else: no database, no
  npm packages.
- Outbound HTTPS from the server to the feeds: with the defaults
  `download.gtfs.de`, `realtime.gtfs.de` and `download.geofabrik.de`. Once a
  day it also asks `api.github.com` for a newer release, unless that is
  switched off ([Version and updates](configuration.md#version-and-updates)).
- Downloads: about 800 MB at the first start, the timetable (about 300 MB)
  and the OpenStreetMap extracts (about 500 MB). After that the timetable
  whenever gtfs.de publishes a new one, once a day, the extracts every 30
  days, and the realtime feed, 10 to 15 MB a minute while somebody has the
  map open ([Realtime polling and traffic](configuration.md#realtime-polling-and-traffic)).
- Memory: about 1.1 GB for a minute while a timetable is imported, 150 to
  600 MB otherwise.
- Disk: about 850 MB in the data directory while the extracts are read, about
  130 MB afterwards.

The figures are approximate and were measured for the default area in December
2026, where the first start takes about three minutes at 100 Mbit/s; a smaller
area needs less. An instance for all of Germany (`NETNOU_AREA=Germany`)
downloads the extract of Germany instead, 4.9 GB, about seven minutes at
100 Mbit/s. Importing it then takes about 20 minutes and up to 3.6 GB of
memory, at the first start and with every new extract; a new timetable takes
about a minute, and in between the server runs with about 1 GB. It needs
8 GB of disk while the extract is read, 2 GB afterwards.

Visitors' browsers load the map behind the vehicles themselves, by default
from `tiles.openfreemap.org` (see [The map](configuration.md#the-map)), and
need WebGL 2 to draw it.

## Docker

`compose.yaml` in the repository runs the published image
`ghcr.io/xiidoz/netnou` on any Docker host:

```sh
docker compose up -d
```

Then open <http://localhost:8080>. The first start takes a few minutes, see
[What the first start does](../README.md#what-the-first-start-does).

The file needs nothing else from the repository. You can download it on its
own, or paste its content into Portainer (Stacks → Add stack → Web editor) or
a similar tool; there the settings go into the `environment:` block of the
pasted file.

To publish another port than 8080, set `PORT` where Compose reads its
variables (a file `.env` next to `compose.yaml`, the shell, the values of a
stack): `PORT=9000 docker compose up -d`. `PORT` is the port of the host;
the port inside the container is the setting `NETNOU_PORT`, see
[Settings](configuration.md#settings).

To run an image built from a checkout instead, add `compose.build.yaml`:

```sh
docker compose -f compose.yaml -f compose.build.yaml up -d --build
```

What the container looks like:

- It runs as the unprivileged user `node` with a read-only root file system
  and all capabilities dropped.
- The only thing it writes is the cache in the volume `data`, mounted at
  `/data`. The volume can be deleted at any time; the caches are rebuilt on
  the next start. A bind mount instead of the volume has to be writable for
  uid 1000.
- A health check asks `/api/status` once a minute. It reports "healthy" as
  soon as the server answers, also while the first import is still running.
- The image is built for `linux/amd64` and `linux/arm64` and published under
  these tags:

  | Tag | What it is |
  | --- | --- |
  | `latest` | the newest release; what `compose.yaml` uses |
  | `0.3.1` | exactly that release |
  | `0.3` | the newest patch release of 0.3 |
  | `edge` | the main branch, rebuilt with every commit; not a release |
  | `pr-<number>` | an open pull request merged into the main branch, rebuilt with every push to it and deleted once it is closed: for trying a change, not for running ([Trying a pull request](../CONTRIBUTING.md#trying-a-pull-request)) |

  Below version 1.0 a new minor version can change settings or the API, so
  `latest` can bring such a change with an update; a tag like `0.3` cannot.
  The [changelog](../CHANGELOG.md) marks these changes as breaking.

Settings go into the `environment:` block (see
[configuration.md](configuration.md)). Leave `NETNOU_HOST` unset in the container:
the health check talks to `127.0.0.1` inside it.

Settings that belong to your host, such as a container name or the network of
a reverse proxy, go into a `compose.override.yaml` next to `compose.yaml`.
Compose merges it in automatically and git ignores it:

```yaml
services:
  netnou:
    ports: !reset []        # no published port, the proxy reaches the container
    networks:
      - "proxy"
    environment:
      NETNOU_AREA_NAME: "My town"

networks:
  proxy:
    external: true
```

To update:

```sh
# published image
docker compose pull && docker compose up -d
# built from the checkout
git pull && docker compose -f compose.yaml -f compose.build.yaml up -d --build
```

Pages that are open take the new version by themselves. A page asks which
version runs as it comes into view and every five minutes while it is in
view, and once that has changed loads itself again: as it comes into view,
or after two minutes without a touch, a click or a key. What is open stays,
as it is in the address.

Do not give the container a memory limit below about 2 GB, or 4 GB for all of
Germany. If it is killed during an import it restarts and downloads the
timetable again. On a host with little memory, tell Node how much it may use,
for example
`NODE_OPTIONS: "--max-old-space-size=2048"`.

## Without Docker

```sh
git clone https://github.com/xiidoz/netnou.git
cd netnou
npm start
```

There is nothing to install or build. The caches go to `./data` unless
`NETNOU_DATA_DIR` says otherwise.

As a systemd service on Linux, with a user of its own and the checkout in
`/opt/netnou`:

```ini
# /etc/systemd/system/netnou.service
[Unit]
Description=Netnou live public-transport map
After=network-online.target
Wants=network-online.target

[Service]
User=netnou
WorkingDirectory=/opt/netnou
ExecStart=/usr/bin/node server/index.js
Environment=NETNOU_HOST=127.0.0.1
Environment=NETNOU_PORT=8080
Environment=NETNOU_DATA_DIR=/var/lib/netnou
StateDirectory=netnou
Restart=on-failure
RestartSec=30
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
```

```sh
sudo useradd --system --home-dir /opt/netnou --shell /usr/sbin/nologin netnou
sudo systemctl daemon-reload
sudo systemctl enable --now netnou
journalctl -u netnou -f
```

The server writes its log to standard output, one line per event with a UTC
timestamp, and stops cleanly on `SIGTERM`.

## Reverse proxy, HTTPS and sub-paths

The server speaks plain HTTP. Put it behind a reverse proxy for HTTPS and set
`NETNOU_HOST=127.0.0.1` (or do not publish the container port) so that it is only
reachable through the proxy.

- **HTTPS** is needed for installing the page as an app, for its offline
  start and for showing visitors where they are: browsers tell a page its
  location only over HTTPS, so over plain HTTP the page has no button for it.
  The map itself also works over plain HTTP.
- **Sub-paths** work because the page uses relative URLs only. The proxy has
  to strip the prefix, and the address has to end in a slash:

  ```nginx
  location = /netnou { return 301 /netnou/; }
  location /netnou/ {
      proxy_pass http://127.0.0.1:8080/;
  }
  ```

- **The public address**: tell the server under which address visitors reach
  it, `NETNOU_PUBLIC_URL=https://transit.example.org/`. It cannot know that behind
  a proxy, and without it the page cannot name its own address to search
  engines or carry a picture for previews of links
  ([Being found](configuration.md#being-found)).
- **Compression and caching** need no configuration: the server compresses
  its answers and sets cache headers itself. The files of the page go out
  with Brotli to browsers that take it, else with gzip; a reverse proxy has
  to pass `Content-Encoding` and `Vary` on as they are, which is the usual.
  The page itself is sent in the language the browser asks for and says so
  (`Vary: Accept-Language`). A proxy or a content delivery network that is
  set to keep pages has to keep them apart by that header; one that does
  not look at it must not keep the page.
- **Embedding** the page in a frame on another site, such as a dashboard, is
  possible for the sites named in `NETNOU_EMBED_ORIGINS`
  ([On a dashboard](#on-a-dashboard)). For all others the
  Content-Security-Policy says `frame-ancestors 'none'`.

## Monitoring

`GET /api/status` describes the state of the server as JSON (all fields:
[api.md](api.md#get-apistatus)). It always answers 200 while the process
runs, and asking it does not start the fetching of the realtime feed, so it
is safe to poll.

Worth watching:

| Field | Healthy | Otherwise |
| --- | --- | --- |
| `timetable.state` | `ready` | `starting`, `loading`: first import under way. `error`: no timetable could be loaded, see `timetable.error` |
| `timetable.error` | `null` | text of the last failed update; with state `ready` the server keeps running on the previous timetable |
| `timetable.validUntil` | a date in the future | the timetable has run out; the feed has not been updated for weeks |
| `routes.segments` | greater than 0 | no route geometry: vehicles move in straight lines |
| `realtime.error` | `null` | the last fetch of the realtime feed failed (only meaningful while `realtime.polling` is `true`) |
| `realtime.feedTimestamp` | at most a few minutes behind `now` | the feed is fetched, but its provider has stopped renewing it: the page says there are no delay data (only meaningful while `realtime.polling` is `true`) |

## Running a public instance

- **Attribution.** The credits for the map and for the timetable data in the
  corner of the map are required by the licences of the data. Keep them
  visible and adjust them when you change the sources
  ([Attribution](configuration.md#attribution),
  [THIRD-PARTY-NOTICES.md](../THIRD-PARTY-NOTICES.md)).
- **The map.** The default map comes from OpenFreeMap, which allows public
  and commercial use without a limit on requests but promises no
  availability. While it is down, the vehicles move on an empty background.
  For an instance that has to be dependable, use a provider with a service
  agreement or your own tile server ([The map](configuration.md#the-map)).
- **Being found.** Set `NETNOU_PUBLIC_URL`, and `NETNOU_AREA_NAME` to what people call
  the area ([Being found](configuration.md#being-found)). Then tell the
  search engines about the instance: add it to the Google Search Console and
  the Bing Webmaster Tools and hand in `/sitemap.xml` there. Both also show
  what people searched for when the instance was shown to them, without
  anything being added to the page. What helps most is not in the page at
  all: links to the instance from other sites.
- **A test instance next to it,** one that runs the `edge` image for
  example, gets `NETNOU_SEARCH_ENGINES=off`. It stays open to everybody, and a link
  to it keeps its preview if it has its own `NETNOU_PUBLIC_URL`, but search engines
  are asked not to list it. Otherwise they find the same content under two
  addresses and choose one themselves.
- **Load.** The API has no rate limiting of its own. Limit requests to
  `/api/` at the reverse proxy if the instance is exposed to the internet.
  Every client that asks for vehicles also keeps the server fetching the
  realtime feed, 10 to 15 MB a minute with the defaults
  ([Realtime polling and traffic](configuration.md#realtime-polling-and-traffic)).
- **What is stored and logged.** The server sets no cookies, has no accounts
  and writes no access log; it logs a request only when handling it failed
  with an error. Of the languages a browser names with its request it takes
  the language to send the page in, and keeps nothing of them. With
  `NETNOU_VISITS_URL` set, it reads more of a request that opens the page,
  or a stop, a line or a trip in it: the visitor's IP address, the name of their
  browser and the site they came from, which it passes on, with the address
  and the title of the page, to the analytics service named there, and
  keeps nothing of either. Where the report is to say whether the page
  started, it holds them in memory until that is known, for 30 seconds at
  most
  ([Counting visits](configuration.md#counting-visits)). The page stores twelve settings in the browser's
  `localStorage` (`netnou.lang`, `netnou.theme`, `netnou.flags`,
  `netnou.hiddenModes`, `netnou.colorBy`, `netnou.view`, `netnou.times`,
  `netnou.clock`, `netnou.change`, `netnou.pace`, `netnou.walk`, `netnou.without`), whether it has shown its one tip
  (`netnou.tipped`), whether the visitor wants no more offers of the browser's
  language (`netnou.offerLanguage`), the stops and lines the visitor made favourites
  (`netnou.favourites`: their names, places, modes and operators, the
  lines chosen of a stop, and the routes from one stop to another), the
  connections they keep, each until its day is over (`netnou.connections`:
  as they were last known), and its own files in a browser cache whose name begins
  with `netnou-shell-`, for the offline start. Safari deletes all of this once
  its visitor has used it on 30 days (before version 18, on 7) without coming
  back to the page, unless the page is on the home screen or in the Dock; the
  help says so to visitors with Safari. While its controls are hidden, and as a display on a
  wall, it reads and writes none of the settings: its address says them
  ([A screen on a wall](#a-screen-on-a-wall)). The only requests a visitor's browser makes to a
  third party are those for the map: its style, tiles, fonts and icons. With
  the defaults they go to `tiles.openfreemap.org`, which is served through
  Cloudflare; both see the visitor's IP address and the address of your
  site. A reverse proxy in front may log more. What a visitor types into the
  search is matched in the browser against a list of all stops and lines
  and is sent nowhere; a stop or a line they choose from it is asked for
  like one chosen on the map.
- **The visitor's location.** The page asks for it only when the visitor
  touches the button for it, or chooses to start a connection from where they
  are, reads it in the browser and sends it nowhere as such. The same goes
  for the way they face, from the compass of a phone. The connections from
  where they are are asked for from the stop nearest to them, so these
  requests name that stop, as one chosen in the search. And while the map is
  centred on the visitor, or shows such a connection, the requests for
  vehicles, stations and the map are those for the section around them, as
  for any section somebody looks at, and that section is what
  `netnou.view` holds as the last view. Whoever can see these requests, a
  reverse proxy or the provider of the map, can tell roughly where that
  is.
- **Legal notices.** An imprint or a privacy notice, where the law requires
  one, is your responsibility: the pages are yours to write and to host.
  `NETNOU_LINKS` puts links to them, and to any other page of your own, at the
  foot of the header card, in view on a phone as well
  ([Links of your own](configuration.md#links-of-your-own)).

## A screen on a wall

The page can be a display on a screen that nobody operates, in a waiting
room, an office or a hallway. The browser of such a screen often has nothing
stored, so the address says everything that is shown:

```text
https://example.org/?display=fixed&view=49.4478,11.0765,13.4&theme=dark&lang=de
```

| In the address | Meaning | Without it |
| --- | --- | --- |
| `display=fixed` | the page as a display: no buttons, the map stands still | the page with its controls |
| `view=<lat>,<lon>,<zoom>` | the section of the map | the whole area; the stop or the stops of a board; the ways of connections |
| `theme=light` or `theme=dark` | the colour scheme | as the device has it |
| `color=delay` | vehicles coloured by delay, with the legend | coloured by kind of transport |
| `flags=off` | no delay flags on the vehicles | with flags |
| `modes=tram,subway` | only these kinds of transport, of `subway`, `tram`, `bus`, `suburban`, `regional`, `longdistance` (long-distance trains), `coach` (long-distance buses), `ferry`, `cable` and `other` | all |
| `times=time` or `times=minutes` | departure times as the time of day or as the minutes until they leave | both |
| `clock=off` | no clock on a board | with a clock |
| `lang=de` | the language | the language of the browser |

The quick way to such an address: open the page, set it up as the screen
should show it, open the settings with the gear and press "Als
Wandbildschirm" ("As a wall screen") at their foot. The page opens again as
the display, and its address says what is shown: open it on the screen, or
copy it from there. A touch, a click or a key brings up the button that
brings the controls back.

The screen can also show the departures of one stop, as a board beside the
map or on all of the screen. The address is then that of the stop, with the
board in it:

```text
https://example.org/stop/nuernberg-plaerrer?display=fixed&board=50&lang=de
```

| In the address | Meaning | Without it |
| --- | --- | --- |
| `board=<share>` | the departures as a board that takes this share of the screen in percent, from 25 to 75: on the right of the map, or below it on a screen standing upright; `board=100` is all of the screen, without the map | the map alone |

To set it up, open the stop and press the button with the arrows pointing
outward ("Als Tafel zeigen", "Enlarge") in the corner of its details,
beside the share button; on the board the same button, its arrows inward,
goes back. Drag the edge between map and board to where it should be, and set
how the times show and whether the board has a clock behind the gear. Then
press "Als Wandbildschirm" there, as above.

A board can show up to four stops: the bus in front of the house and the
U-Bahn around the corner. Each stop is in a block of its own, or in one list
with others, their departures together in the order they leave and the stop
under each. "Weitere Haltestelle" at the foot of the board asks how to add a
stop: "Als eigene Liste" as a block of its own, or "Mit … zusammen zeigen" into
the list of a stop the board has; the minus after a name takes that stop away. On a wide board the
blocks stand side by side. The address names the further stops after the
board, in its order:

```text
https://example.org/stop/nuernberg-plaerrer?display=fixed&board=60&with=nuernberg-kohlenhof&block=nuernberg-gostenhof-ost
```

| In the address | Meaning |
| --- | --- |
| `with=<stop>` | this stop in the list of the stop before it |
| `block=<stop>` | this stop in a block of its own |

Each is named as its own address names it, without `stop/`. A stop that a
later timetable does not have stays in the address, and the board says so in
its place until it is back. The address of a display set up before #288,
with the place of each stop in it, works as well.

The connections from one stop to another can be a board too, for example at
home for the way to work: which train to take, and when to leave for it.
`board=` means the same there:

```text
https://example.org/stop/nuernberg-plaerrer/to/erlangen?display=fixed&change=3&pace=5&walk=10&home=9&board=100
```

| In the address | Meaning | Without it |
| --- | --- | --- |
| `change=<minutes>` | the least time to change, from 1 to 60 minutes | 3 minutes |
| `pace=<km/h>` | how fast one walks: 3, 4, 5, 6 or 7 | 5 km/h |
| `walk=<minutes>` | the longest walk: 5, 10, 15, 20 or 30 minutes | 10 minutes |
| `without=<kind>,…` | the kinds of transport to leave out: `subway`, `tram`, `bus`, `suburban`, `regional`, `longdistance` (long-distance trains), `coach` (long-distance buses), `ferry`, `cable`, `other` | none left out |
| `home=<minutes>` | how long the walk from the screen to the stop is, from 1 to 99 minutes: the board says it once at its top and counts it in when to leave, and leaves out what can no longer be reached | no walk: the minutes are those until the connection leaves the stop |

To set it up, open the connections, and set what they are searched with: the
round button with the sliders beside the time has the kinds of transport,
the minutes to change, the walking pace and the longest walk. Where the screen hangs at home and you are there,
choose "Mein Standort" ("My location") as their start. Then press "Als
Wandbildschirm" as above, from the list or from its board; from the list they
fill the screen. The page works out the walk and starts from the stop most of
the connections begin at. The address holds only that stop and the minutes to
it, not where you are. To count another walk, change `home` in the address.
A screen on a wall always shows the connections from now on, also where another
time was chosen in the list it was set up from.

Beside such a board the map shows the ways of all connections on it, and goes
to them by itself, also when later ones take another way. To keep it on a
section of your own, move the map before you press "Als Wandbildschirm": the
address then has `view=`, and the map stays there. The walk from home is not on
the map, as the address does not say where it begins.

What a fixed display does by itself:

- It asks the server every five minutes which version runs, and loads the
  page again at once when that has changed.
- It asks the browser to keep the screen on. That needs HTTPS and a browser
  that knows the Screen Wake Lock API; set the screen's own power saving as
  well.
- Without realtime data or without a connection it says so under its title,
  and goes on by itself when they are back. Switched on without a
  connection to the server, a board says so in the place of its rows.
- While the server has no time to search for connections, it keeps those it
  has and asks again every minute. After two minutes their delays turn grey,
  and the board says since when they are not current.
- Where its stop is not in the timetable, it says so and asks for it again
  every five minutes.
- A touch or a key shows a button for a few seconds that leads to the page
  with its controls.

A display is never hidden, so while it shows, the server fetches the realtime
feed day and night
([Realtime polling and traffic](configuration.md#realtime-polling-and-traffic)).
On an instance of your own that is what it is there for. Before you point a
display at somebody else's instance, ask them.

### On a dashboard

A dashboard such as the one of Home Assistant can show the page in a frame
of its own, with a Webpage card or as a Webpage dashboard, at the address of
a display as above. The page lets only the sites named in
`NETNOU_EMBED_ORIGINS` do so. Any other site gets nothing to show; Firefox
says that the page "will not allow Firefox to display the page if another
site has embedded it".

```sh
NETNOU_EMBED_ORIGINS=https://home.example.org,http://homeassistant.local:8123
```

- A site is the address the dashboard is opened under, as the address bar of
  its browser shows it; only scheme, host and port count. A dashboard that is
  opened under two addresses, at home and from outside, needs both.
- `*` lets every site show the page.
- Without the setting no site may: another site could show the page as a
  part of its own, or lay buttons of its own over it.
- In a frame the page works as on its own, with three exceptions that are up
  to the frame: the button for the visitor's position, the map turning with
  the way they face and keeping the screen on. On the frame they need
  `allow="geolocation; accelerometer; gyroscope; magnetometer; screen-wake-lock"`.
  Without that the page goes on without them.

## Troubleshooting

The log lines below are quoted without their timestamp.

| Symptom or log line | Meaning | What to do |
| --- | --- | --- |
| `Configuration error: …`, exit code 1 | A setting has a value that is not acceptable. | The message names the variable; see [Settings](configuration.md#settings). |
| `Cannot listen on … port …`, exit code 1 | The port is in use or may not be opened, or `NETNOU_HOST` is not an address of this machine. | Set another `NETNOU_PORT` or correct `NETNOU_HOST`. |
| `Timetable: cannot start: the data directory … cannot be created or written`, exit code 1 | `NETNOU_DATA_DIR` is not writable for the user the server runs as. | Fix the ownership; in Docker a bind mount must be writable for uid 1000. |
| Page: "The timetable data could not be loaded." Log: `Timetable: update failed: fetch failed (…)` | The feed server cannot be reached. | Check outbound HTTPS and DNS. The next attempt follows after `NETNOU_FEED_CHECK_MINUTES`. |
| `Timetable: update failed: the feed has no stops in the area; check NETNOU_BBOX or NETNOU_AREA_FILE …` | The area lies outside the feed, or latitude and longitude are swapped. | `NETNOU_BBOX` is `south,west,north,east`; GeoJSON positions are `[longitude, latitude]`. |
| `Timetable: update failed: the feed has no operator "…" (it has "…") …` | A name in `NETNOU_AGENCIES` is not in `agency.txt` of the feed. | Write the name as the feed has it; the line names those that are like it. |
| `Timetable: update failed: no trip of the operators in NETNOU_AGENCIES serves a stop in the area …` | The operators run elsewhere than in the area, which is the built-in one unless another is set. | Set the area they run in, or `NETNOU_AREA=Germany`. |
| `… this feed version will be tried again in 60 min` | A download broke off or an import failed. That version of the feed is left alone for an hour, then two, doubling up to a day; a new version is tried at once. | Fix the cause named in the line and restart to try again immediately. |
| `Timetable: update failed: import worker stopped (exit code …)` | The import ran out of memory or crashed. | Give the process more memory, see [Docker](#docker). |
| `Timetable: stored dataset unusable (written by another version), importing again` | Normal after an update of Netnou that changed the cache format, or after changing the area (`made for another area`). | Nothing; the import runs again. |
| `Routes: no OSM extracts set (NETNOU_OSM_PBF_URLS), so straight lines between stops and no towns in the search` | `NETNOU_OSM_PBF_URLS` is empty, or not set for an area of your own (`NETNOU_BBOX`, `NETNOU_AREA_FILE`), which has none by default. | Set extracts that cover the area, see [Example: another region in Germany](configuration.md#example-another-region-in-germany). |
| `Routes: OSM data could not be updated (…), keeping straight lines` | The OpenStreetMap extracts could not be downloaded or do not cover the area. | Check `NETNOU_OSM_PBF_URLS`. The next attempt follows after an hour, then with doubling waits up to a day. |
| Vehicles move in straight lines although extracts are set | The route geometry is still being computed, or the step above failed. | Look at `routes.segments` in `/api/status` and at the log. |
| Page: the warning "no delay data right now, all by timetable" in the header card | No current realtime data: fetching the feed fails, or the feed that comes is more than three minutes old because its provider has stopped renewing it. While the server has no realtime data yet, for at most a minute and a half after the page was opened, shown again or reconnected, it says "loading delays …" instead; once the warning is there, it stays until current data come. | `realtime.error` in `/api/status`; log line `Realtime: update failed: …`. Without an error, `realtime.feedTimestamp` far behind `now`: the feed is old at its source, which the `Last-Modified` of `curl -I <NETNOU_REALTIME_URL>` confirms. Nothing to do on the server; delays come back with the next fetch after the provider renews the feed. |
| Page: some vehicles carry a question mark | The feed has no delay for these trips. Their operators report none. | Nothing; it is how the data is. |
| `Realtime: update failed: GET …: no answer after 90 s and … attempts (connect timeout)` | The feed server did not accept a connection in a minute and a half. If `curl` from the same host gets through, compare the times: the server of gtfs.de is hard to reach at rush hour. | Nothing, if it passes: fetching goes on. `realtime.failures` against `realtime.fetches` in `/api/status` shows how often it happens. |
| `Realtime: update failed: GET …: incomplete after 90 s (… of … MB)` | The feed arrived too slowly, from a busy server or over a slow line. | As above. The feed is over 20 MB per fetch. |
| Page: "Offline right now" | The browser cannot reach the API. | Check the proxy configuration, in particular the trailing slash and the stripped prefix for a sub-path. |
| The vehicles move on an empty background | The browser could not load the map: its server is down or blocked on the visitor's network, or the style takes tiles, fonts or icons from a server the page may not load from. | The console of the browser names the request. For a blocked server see `NETNOU_MAP_ORIGINS` in [The map](configuration.md#the-map). |
| Page: "This browser cannot draw the map." | The browser has no WebGL 2: it is old, or hardware acceleration is switched off or unavailable, as in some remote sessions. | Nothing on the server. Another browser or device shows the map. |
| The container restarts during the first minutes | Killed for exceeding a memory limit during the import. | Raise the limit to 2 GB or more, or set `NODE_OPTIONS`. |

To force a clean import, stop the server, delete the contents of the data
directory (`docker compose down -v` removes the volume) and start it again.
