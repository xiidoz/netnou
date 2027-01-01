# Changelog

All notable changes to Netnou, newest first. Versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

This file is written by
[release-please](https://github.com/googleapis/release-please) from the commit
messages when a release is made. Do not edit it by hand; see
[Releases](CONTRIBUTING.md#releases).

## [0.37.1](https://github.com/xiidoz/netnou/compare/v0.37.0...v0.37.1) – The Change Minutes Fix

In an open connection, the minutes to change between two rides now match the times shown above and below, delays included, and the warnings for a tight or missed change go by the same number. On many phones, the arrow at the end of the row of filters no longer covers the last filter's count.


### Bug Fixes

* **page:** count the minutes to change between the times shown, delays included ([#489](https://github.com/xiidoz/netnou/issues/489)) ([986de44](https://github.com/xiidoz/netnou/commit/986de446e08e857bf792296c3423161fff4626f6))
* **page:** the arrow at the end of the row of filters no longer hides the last filter's count ([#488](https://github.com/xiidoz/netnou/issues/488)) ([5ad7bbe](https://github.com/xiidoz/netnou/commit/5ad7bbe3b769989a2b3a4224b2529d4e5372a462))

## [0.37.0](https://github.com/xiidoz/netnou/compare/v0.36.0...v0.37.0) – The One Journey Release

In the details of a connection, riders now see one line from the first stop to the last, solid while riding and dashed on foot, with signs on it for a tight or missed change, a ride caught only because it is late, a cancelled ride and a skipped stop. On a zoomed-out map, vehicles no longer jump.


### Features

* **page:** draw an open connection as one line, with a sign on it where something is wrong ([#485](https://github.com/xiidoz/netnou/issues/485)) ([5709561](https://github.com/xiidoz/netnou/commit/5709561bc39c448a2fbba89eda3ed1cd0923c338))


### Bug Fixes

* **map:** vehicles on a zoomed-out map no longer jump every ten seconds ([#487](https://github.com/xiidoz/netnou/issues/487)) ([3b1c2c4](https://github.com/xiidoz/netnou/commit/3b1c2c4259d6207f2105443c2ae3b1c1c0671f44))

## [0.36.0](https://github.com/xiidoz/netnou/compare/v0.35.2...v0.36.0) – The Plan Ahead Release

Riders now ask for connections leaving at or arriving by a chosen time, or the last of a night, leave out kinds of transport, save connections, favourite frequent ways and share one as a message. The map draws all listed connections' ways, lists open as a board or wall screen, and long-distance buses get their own colour.


### ⚠ BREAKING CHANGES

* **page:** api/vehicles, api/line, api/trip and the other answers report a long-distance bus as "coach" instead of "bus". The address of a wall display that names its kinds of transport (modes=bus,…) needs "coach" as well to keep showing long-distance buses.

### Features

* **map:** an open line or connection has the map to its own vehicles again ([#467](https://github.com/xiidoz/netnou/issues/467)) ([b5c274d](https://github.com/xiidoz/netnou/commit/b5c274dc5f492fe458532050d965b7d4b2302636))
* **map:** the connections to a stop open as a large board, also on a wall screen ([#460](https://github.com/xiidoz/netnou/issues/460)) ([01092d2](https://github.com/xiidoz/netnou/commit/01092d2d69fc2f24418013a1d6dc6ace5a04fd15))
* **map:** the map shows the ways of all connections of a list at once, on a wall as well ([#466](https://github.com/xiidoz/netnou/issues/466)) ([6af2306](https://github.com/xiidoz/netnou/commit/6af230665b766b2c8350bb683aacfc8db14ab33c))
* **page:** be there by a time you choose, or take the last connection of a night ([#474](https://github.com/xiidoz/netnou/issues/474)) ([d26016e](https://github.com/xiidoz/netnou/commit/d26016e8fea3061c15fc3d6aecfb7c901bbec7e9))
* **page:** connections from a day and a time you choose, not only from now on ([#472](https://github.com/xiidoz/netnou/issues/472)) ([6138e80](https://github.com/xiidoz/netnou/commit/6138e80e8dfc71a610054b59eadd0c2903bc47fd))
* **page:** leave out long-distance trains or any other kind of transport from connections ([#480](https://github.com/xiidoz/netnou/issues/480)) ([4615a20](https://github.com/xiidoz/netnou/commit/4615a202593afe051fd61213cd9de167b8c2a811))
* **page:** save connections for later, and favourite the ways you travel often ([#478](https://github.com/xiidoz/netnou/issues/478)) ([9423b5b](https://github.com/xiidoz/netnou/commit/9423b5be7394ccf3899cd14eac21db3cd5fa90e3))
* **page:** say in the help that Safari forgets favourites, and how to keep them ([#482](https://github.com/xiidoz/netnou/issues/482)) ([dd2d7a7](https://github.com/xiidoz/netnou/commit/dd2d7a71aa855e21328361d85fe29e45c18fe859)), refs [#475](https://github.com/xiidoz/netnou/issues/475)
* **page:** share a connection as a message with all its rides, and with a short link ([#479](https://github.com/xiidoz/netnou/issues/479)) ([c8f3c77](https://github.com/xiidoz/netnou/commit/c8f3c77bc426107e81aeb4494fcbbb86b154e5cb))
* **page:** show long-distance buses in a colour of their own, with a filter of their own ([#481](https://github.com/xiidoz/netnou/issues/481)) ([ab51db6](https://github.com/xiidoz/netnou/commit/ab51db64f27f18c037ba37da5ee63bb20486edae))
* **page:** the details of a line say when none of its vehicles is under way ([#469](https://github.com/xiidoz/netnou/issues/469)) ([aa5ee44](https://github.com/xiidoz/netnou/commit/aa5ee44fcd57fcc4ef46b7431b328c8920c5c7a7))


### Bug Fixes

* **i18n:** dates, numbers and names of languages are in Bosnian in Chrome as well ([#471](https://github.com/xiidoz/netnou/issues/471)) ([a8c1ba0](https://github.com/xiidoz/netnou/commit/a8c1ba0f0348225f6be1d17c94cda596d264004b))
* **map:** the line badges on the ways of a list of connections are all the same size ([#468](https://github.com/xiidoz/netnou/issues/468)) ([9ec728b](https://github.com/xiidoz/netnou/commit/9ec728bae3cd76ef14ac09a8e62d61eca8decefa))

## [0.35.2](https://github.com/xiidoz/netnou/compare/v0.35.1...v0.35.2)


### Bug Fixes

* **map:** details opened after a pause no longer say "?" for delays the server already has ([#463](https://github.com/xiidoz/netnou/issues/463)) ([9dea12a](https://github.com/xiidoz/netnou/commit/9dea12a98d28fbe6998442cd6a72a53dafe39d17)), refs [#462](https://github.com/xiidoz/netnou/issues/462)

## [0.35.1](https://github.com/xiidoz/netnou/compare/v0.35.0...v0.35.1)


### Bug Fixes

* **map:** some stops had no connections because their coordinates were rounded differently ([#458](https://github.com/xiidoz/netnou/issues/458)) ([6955dc8](https://github.com/xiidoz/netnou/commit/6955dc838b5083b55d1d2d655d8f5ca948f5d3eb))

## [0.35.0](https://github.com/xiidoz/netnou/compare/v0.34.0...v0.35.0) – The Connections Release

Riders now find connections from a stop, or to it from where they are, with changes, live delays and walks along streets and footpaths up to a length they set, and open one with its whole way on the map. Stops opened from a trip list departures from its arrival. Operators' servers import once more for footpaths, needing more disk.


### Features

* **api:** connections between two stations, with changes, walks and live data ([#437](https://github.com/xiidoz/netnou/issues/437)) ([9600c2d](https://github.com/xiidoz/netnou/commit/9600c2d66981ca07e28d879c4205a03c1f6b4de1))
* **map:** "Where to?" asks in the details of the stop, where its button is ([#447](https://github.com/xiidoz/netnou/issues/447)) ([b61f096](https://github.com/xiidoz/netnou/commit/b61f096f7f7309356b371e0afa494f76ca5de848))
* **map:** "Where to?" on a stop lists the connections leaving now ([#440](https://github.com/xiidoz/netnou/issues/440)) ([c164d2d](https://github.com/xiidoz/netnou/commit/c164d2dd16d0f78fadd8a59e36699afbaa72b1eb))
* **map:** a connection opens with all its rides, walks and changes, on the map as well ([#441](https://github.com/xiidoz/netnou/issues/441)) ([07ea1b8](https://github.com/xiidoz/netnou/commit/07ea1b889e201c3f573af71edcfe7191063ae0dc))
* **map:** a stop opened from a trip lists departures from its arrival with minutes to change ([#432](https://github.com/xiidoz/netnou/issues/432)) ([a4afcaa](https://github.com/xiidoz/netnou/commit/a4afcaaffbdc6546e179fcf853fabadb4708b747))
* **map:** a walking pace, minutes left after a walk and 3 minutes to change by default ([#439](https://github.com/xiidoz/netnou/issues/439)) ([e19f340](https://github.com/xiidoz/netnou/commit/e19f3407492770dde796e18ba8ba54040071c27d))
* **map:** an open line fades the other vehicles instead of hiding them ([#442](https://github.com/xiidoz/netnou/issues/442)) ([#443](https://github.com/xiidoz/netnou/issues/443)) ([1edd58b](https://github.com/xiidoz/netnou/commit/1edd58be3fb57c6d31b263f331ae809c5305fdbd))
* **map:** connections to a stop from where you are, with the walk there as the first step ([#448](https://github.com/xiidoz/netnou/issues/448)) ([101954b](https://github.com/xiidoz/netnou/commit/101954ba8641e8598e06abff91418834649b6890))
* **map:** set the longest walk you want in a connection, from 5 to 30 minutes ([#449](https://github.com/xiidoz/netnou/issues/449)) ([#452](https://github.com/xiidoz/netnou/issues/452)) ([13442ef](https://github.com/xiidoz/netnou/commit/13442effad57757f26a9ad2b0e615bd0cbe3e955))
* **map:** the walk from your location follows the streets and footpaths ([#449](https://github.com/xiidoz/netnou/issues/449)) ([#453](https://github.com/xiidoz/netnou/issues/453)) ([10bc8f6](https://github.com/xiidoz/netnou/commit/10bc8f6c374acdbc32388eb59b6f73dea3f51327))
* **map:** walks in connections go along the real footpaths, and take as long as those do ([#450](https://github.com/xiidoz/netnou/issues/450)) ([3dcf54d](https://github.com/xiidoz/netnou/commit/3dcf54d090127fe6fd5955e3f1aef291f3c7610a))


### Bug Fixes

* **api:** to a stop close by, no connection walks as far as going all the way on foot ([#446](https://github.com/xiidoz/netnou/issues/446)) ([827e82a](https://github.com/xiidoz/netnou/commit/827e82a092c6e7e7c582094329a2ee6f268f457d))
* **map:** a trip you board at a stop close by opens at that stop, with its ring ([#435](https://github.com/xiidoz/netnou/issues/435)) ([#455](https://github.com/xiidoz/netnou/issues/455)) ([0cd0d49](https://github.com/xiidoz/netnou/commit/0cd0d49cdbbf11067f3122577c3aa7ed573fa33f))
* **map:** an open connection highlights only vehicles on the stretches it takes ([#444](https://github.com/xiidoz/netnou/issues/444)) ([7eb51c1](https://github.com/xiidoz/netnou/commit/7eb51c13a78fbb22ad6522d1f0a24860119c67b4))
* **map:** the minutes to change no longer cut destinations short in some languages ([#434](https://github.com/xiidoz/netnou/issues/434)) ([#454](https://github.com/xiidoz/netnou/issues/454)) ([e77f8e6](https://github.com/xiidoz/netnou/commit/e77f8e66a5b7038893a140cc786fead5bb503d58))

## [0.34.0](https://github.com/xiidoz/netnou/compare/v0.33.0...v0.34.0) – The Compass Release

Riders now turn the map with two fingers, and a compass needle turns it back to north. A second press on the location button turns the map with the way a rider faces, from the phone's compass or, on board, the vehicle's movement. On phones held sideways, the map's buttons stay free, and operators' visit reports say whether the page started.


### Features

* **map:** pressed again, the location button turns the map with the way the visitor faces ([#421](https://github.com/xiidoz/netnou/issues/421)) ([1723642](https://github.com/xiidoz/netnou/commit/172364242e48a08c2c8eaa374561aa35b57195ea))
* **map:** two fingers turn the map, and a compass needle turns it back to north ([#419](https://github.com/xiidoz/netnou/issues/419)) ([1f9a963](https://github.com/xiidoz/netnou/commit/1f9a9632118b32b15015177da585039b79b76152))
* **server:** say with each visit whether the page started, to tell people from programs ([#426](https://github.com/xiidoz/netnou/issues/426)) ([aefb1dd](https://github.com/xiidoz/netnou/commit/aefb1dd538c915a62d5d375e5e4ee97bf9fd3652)), closes [#425](https://github.com/xiidoz/netnou/issues/425)


### Bug Fixes

* **map:** the header card makes room for the map's buttons on a phone held sideways ([#427](https://github.com/xiidoz/netnou/issues/427)) ([842e47c](https://github.com/xiidoz/netnou/commit/842e47c739bf09018aaa678aa4a9c4e3d5638b75)), closes [#424](https://github.com/xiidoz/netnou/issues/424)
* **map:** the language offer covers no buttons or cards on a phone held sideways ([#423](https://github.com/xiidoz/netnou/issues/423)) ([c01b272](https://github.com/xiidoz/netnou/commit/c01b2726fb9f289374ed8c278ad1be0da91a1472)), closes [#422](https://github.com/xiidoz/netnou/issues/422)

## [0.33.0](https://github.com/xiidoz/netnou/compare/v0.32.0...v0.33.0) – The Follow Release

The map now follows a vehicle a rider taps, gliding after it in small steps as it drives on. When the open trip's vehicle or stop is out of view, a card at the map's edge names it and, pressed, brings the map back to it. A double tap on the map now zooms in without closing what is open.


### Features

* **map:** a card at the map's edge points to the open trip's vehicle or stop out of view ([#415](https://github.com/xiidoz/netnou/issues/415)) ([51005a6](https://github.com/xiidoz/netnou/commit/51005a6aa8d4464fe886efc63a7858a0e817ad67))


### Bug Fixes

* **map:** a double tap on the map zooms in and leaves what is open as it is ([#417](https://github.com/xiidoz/netnou/issues/417)) ([3d154fe](https://github.com/xiidoz/netnou/commit/3d154fecc1cb2db98992debd1fecb252d6958f46))
* **map:** the map follows a tapped vehicle as it drives on, until it is dragged ([#413](https://github.com/xiidoz/netnou/issues/413)) ([3eb3502](https://github.com/xiidoz/netnou/commit/3eb3502c6e5aa3cd3d0706e5acd531f7dd44e130))

## [0.32.0](https://github.com/xiidoz/netnou/compare/v0.31.0...v0.32.0) – The Touch Release

On every touch screen, riders now reach vehicles, stop names, chips and search results with a finger. On a phone, the details make way for the unfolded card instead of lying under it, so their buttons stay within reach. While all is well, the start card stays silent, and the count of vehicles under way heads the caveat.


### Features

* **page:** a calmer start card, silent while all is well, the count above the caveat ([#405](https://github.com/xiidoz/netnou/issues/405)) ([0a9c508](https://github.com/xiidoz/netnou/commit/0a9c508c598cf162cb169ce808ce0a78a3b58621))
* **page:** a finger finds vehicles, stop names, chips and results on every touch screen ([#410](https://github.com/xiidoz/netnou/issues/410)) ([6ae5ae7](https://github.com/xiidoz/netnou/commit/6ae5ae788dc9b2810264959fcaf68268bc3e35ad))


### Bug Fixes

* **page:** on a phone the details make way for the card and never lie under it ([#408](https://github.com/xiidoz/netnou/issues/408)) ([5e7baed](https://github.com/xiidoz/netnou/commit/5e7baeda47c16f009b1694a1498b3b28c1e25156))

## [0.31.0](https://github.com/xiidoz/netnou/compare/v0.30.0...v0.31.0) – The World Languages Release

The page now speaks 54 languages, four right to left, and riders find theirs by any name, even in a script they cannot read. Times and days follow the page's language in Chrome too, timetables tell morning from afternoon, and wall screens keep their language. Operators can choose pages and languages for search engines, and give an email address.


### Features

* **i18n:** the page in 15 languages of the world, 50 in all ([#390](https://github.com/xiidoz/netnou/issues/390)) ([fb51499](https://github.com/xiidoz/netnou/commit/fb5149908d322f1652f42cb651bad529bc5c5644)), closes [#384](https://github.com/xiidoz/netnou/issues/384)
* **i18n:** the page in Arabic, Hebrew, Persian and Urdu, read right to left ([#403](https://github.com/xiidoz/netnou/issues/403)) ([3d16c17](https://github.com/xiidoz/netnou/commit/3d16c174f237944f1a146dc54d29a849779b4865))
* **settings:** a list of the languages that finds one by any of its names ([#394](https://github.com/xiidoz/netnou/issues/394)) ([ad95f33](https://github.com/xiidoz/netnou/commit/ad95f33748e5b6b032028ca7f5e03b65535562d2))
* **settings:** choose which pages search engines are led to, and in which languages ([#400](https://github.com/xiidoz/netnou/issues/400)) ([804c091](https://github.com/xiidoz/netnou/commit/804c091b287fa095794f51af0344248f2a8aa3d3)), closes [#398](https://github.com/xiidoz/netnou/issues/398)
* **settings:** let an operator's link be an email address ([#397](https://github.com/xiidoz/netnou/issues/397)) ([f6faa0f](https://github.com/xiidoz/netnou/commit/f6faa0fc031bbade117c42b45cbb445c4fcf70f7))


### Bug Fixes

* **i18n:** times, days and language names where Chrome has no formats of a language ([#399](https://github.com/xiidoz/netnou/issues/399)) ([0845fea](https://github.com/xiidoz/netnou/commit/0845fea897b7320469498ddd353601d034996e9a))
* **page:** the row of chips takes every tap, on its arrows and on the chips beside them ([#401](https://github.com/xiidoz/netnou/issues/401)) ([ac339a2](https://github.com/xiidoz/netnou/commit/ac339a29c2db53cf715132e0b2d37291879871f0))
* **server:** the main language's ?lang= goes to the plain address only where that shows it too ([#393](https://github.com/xiidoz/netnou/issues/393)) ([58778be](https://github.com/xiidoz/netnou/commit/58778be79fbcda2d44c68ec9da58efa96a5621d7)), closes [#391](https://github.com/xiidoz/netnou/issues/391)
* **timetable:** the hours say the half of the day in every 12-hour language ([#402](https://github.com/xiidoz/netnou/issues/402)) ([1f25253](https://github.com/xiidoz/netnou/commit/1f252537721415f4d6f60178736d36ad4ccf06a7))

## [0.30.0](https://github.com/xiidoz/netnou/compare/v0.29.0...v0.30.0) – The European Languages Release

Riders can now read the page in 35 languages of Europe, German and English among them. The installed app keeps only the texts of the languages a rider's browser uses, so new versions no longer bring every language with them. Line descriptions in search engines and link previews also write a stretch of non-running days within one month correctly.


### Features

* **i18n:** the page in the languages of Europe, 35 with German and English ([#387](https://github.com/xiidoz/netnou/issues/387)) ([fcfb00b](https://github.com/xiidoz/netnou/commit/fcfb00bc322eb6963647057afe23365b0f85d9b2)), closes [#384](https://github.com/xiidoz/netnou/issues/384)
* **page:** the installed app keeps the texts of the languages a browser uses, not of all ([#385](https://github.com/xiidoz/netnou/issues/385)) ([bcf145f](https://github.com/xiidoz/netnou/commit/bcf145f546049efe1e1003830e3f4817a43f677e)), closes [#384](https://github.com/xiidoz/netnou/issues/384)


### Bug Fixes

* **server:** a stretch of days in one month writes its first day with the dot of the date ([#386](https://github.com/xiidoz/netnou/issues/386)) ([094bf36](https://github.com/xiidoz/netnou/commit/094bf36b1c41bda3cd9bc2bbac3b4f85ca8d7b6f))

## [0.29.0](https://github.com/xiidoz/netnou/compare/v0.28.0...v0.29.0) – The Offline Release

Riders without a connection keep what they had: started offline, the page shows what was open and streets seen before within seconds, and search finds stops and lines. A stop holds two hours of departures, and the page catches up between tunnels. The note gives the data's time and day, known delays stay grey, and no banner covers the map.


### Features

* **page:** a board block with nothing left says so as large and as dark as its rows ([#380](https://github.com/xiidoz/netnou/issues/380)) ([9814453](https://github.com/xiidoz/netnou/commit/9814453f611ab9fb5270bec1d85f67cc16fe666b)), closes [#374](https://github.com/xiidoz/netnou/issues/374)
* **page:** a start without a connection shows what was open, as the page held it ([#371](https://github.com/xiidoz/netnou/issues/371)) ([13a54f0](https://github.com/xiidoz/netnou/commit/13a54f0d43b7af3a22724a6fb265aa863aa44bba)), closes [#362](https://github.com/xiidoz/netnou/issues/362)
* **page:** a stop holds two hours of departures for when the connection is lost ([#376](https://github.com/xiidoz/netnou/issues/376)) ([6664e4a](https://github.com/xiidoz/netnou/commit/6664e4a6d0f2ddf44b4b88adcf64116c43000544)), closes [#364](https://github.com/xiidoz/netnou/issues/364)
* **page:** details held from the day before say so, and no longer speak of today ([#381](https://github.com/xiidoz/netnou/issues/381)) ([4719aea](https://github.com/xiidoz/netnou/commit/4719aeae0ee099ee40981638c6b63e078ef7c4a1)), closes [#375](https://github.com/xiidoz/netnou/issues/375)
* **page:** the app starts within seconds on a connection that hangs ([#373](https://github.com/xiidoz/netnou/issues/373)) ([f069ae4](https://github.com/xiidoz/netnou/commit/f069ae4d5dad249306d243af4c51d32c31525c8b))
* **page:** the base map draws its streets without a connection ([#378](https://github.com/xiidoz/netnou/issues/378)) ([c7f700f](https://github.com/xiidoz/netnou/commit/c7f700f63a3609dd29b334463efda2f89cc60598)), closes [#366](https://github.com/xiidoz/netnou/issues/366)
* **page:** the page catches up in the short windows between tunnels ([#377](https://github.com/xiidoz/netnou/issues/377)) ([d9fb318](https://github.com/xiidoz/netnou/commit/d9fb318d108afdc30e79aba8443dc8abefa3fe89)), closes [#365](https://github.com/xiidoz/netnou/issues/365)
* **page:** the search finds stops and lines without a connection ([#379](https://github.com/xiidoz/netnou/issues/379)) ([028afc8](https://github.com/xiidoz/netnou/commit/028afc8b69c717134109e2d4a16721a0895ec6f4)), closes [#367](https://github.com/xiidoz/netnou/issues/367)


### Bug Fixes

* **page:** offline, the note gives the time of the data and known delays stay grey ([#368](https://github.com/xiidoz/netnou/issues/368)) ([bdccb47](https://github.com/xiidoz/netnou/commit/bdccb4718a087c096973c24eaf31490ac8c3fed2)), closes [#361](https://github.com/xiidoz/netnou/issues/361)
* **page:** without a connection the card says so, and no banner covers the map ([#383](https://github.com/xiidoz/netnou/issues/383)) ([a136082](https://github.com/xiidoz/netnou/commit/a136082af0c97611a6dc0df9f220f21bc2a38252)), closes [#382](https://github.com/xiidoz/netnou/issues/382)

## [0.28.0](https://github.com/xiidoz/netnou/compare/v0.27.3...v0.28.0)


### Features

* **timetable:** a bus the feed gives as a tram or U-Bahn is a bus, with an (i) that says so ([#359](https://github.com/xiidoz/netnou/issues/359)) ([7022a3d](https://github.com/xiidoz/netnou/commit/7022a3dc5b2cc18d9a51e5c15f65d0624ce951b9)), closes [#358](https://github.com/xiidoz/netnou/issues/358)

## [0.27.3](https://github.com/xiidoz/netnou/compare/v0.27.2...v0.27.3)


### Bug Fixes

* **page:** an upright wall board shows whole destinations, and says which lines it shows ([#355](https://github.com/xiidoz/netnou/issues/355)) ([5e0fcc5](https://github.com/xiidoz/netnou/commit/5e0fcc541618426938f6198e5188490a29855b33)), closes [#352](https://github.com/xiidoz/netnou/issues/352)
* **page:** the map shows its keys while it has the keyboard, and a first Tab leads there ([#357](https://github.com/xiidoz/netnou/issues/357)) ([86d3231](https://github.com/xiidoz/netnou/commit/86d3231a1fd80cf6299117278ebaad845331cffd))

## [0.27.2](https://github.com/xiidoz/netnou/compare/v0.27.1...v0.27.2)


### Bug Fixes

* **page:** offline, the map says vehicles load once it is back; a trip keeps its row's time ([#353](https://github.com/xiidoz/netnou/issues/353)) ([7bd0da4](https://github.com/xiidoz/netnou/commit/7bd0da492b3952d1a923bf319f23ea31ff3f1083))
* **page:** on a touch screen every control takes a finger over 44 px ([#351](https://github.com/xiidoz/netnou/issues/351)) ([d4b2b25](https://github.com/xiidoz/netnou/commit/d4b2b258ce0d3b19cba0c04d0fab66a7acc69aad))
* **page:** the filter names each line by its badge, and a phone board shows whole destinations ([#350](https://github.com/xiidoz/netnou/issues/350)) ([fca0f0a](https://github.com/xiidoz/netnou/commit/fca0f0a760b6585ad8da3507aa0a90ee6469be90))

## [0.27.1](https://github.com/xiidoz/netnou/compare/v0.27.0...v0.27.1)


### Bug Fixes

* **page:** on a phone the sheet's grip takes every tap, and all of its top edge drags it ([#348](https://github.com/xiidoz/netnou/issues/348)) ([01ba44e](https://github.com/xiidoz/netnou/commit/01ba44e28c9c4719563431f23c483812f02247cd))

## [0.27.0](https://github.com/xiidoz/netnou/compare/v0.26.3...v0.27.0)


### Features

* **timetable:** a line's timetable lists every hour as at the stop, today's at the hour it is ([#347](https://github.com/xiidoz/netnou/issues/347)) ([a654d26](https://github.com/xiidoz/netnou/commit/a654d26f8ff9777e5b518869443a37208c167957)), closes [#316](https://github.com/xiidoz/netnou/issues/316)


### Bug Fixes

* **page:** the filter names a whole line chosen by the address, and unticks its directions ([#343](https://github.com/xiidoz/netnou/issues/343)) ([efcbda4](https://github.com/xiidoz/netnou/commit/efcbda4d8e56aea043e11a142d723ca2ca5d2eee))
* **timetable:** a last trip written as 0:36 ends the hours of its day, not begins them ([#346](https://github.com/xiidoz/netnou/issues/346)) ([57aea42](https://github.com/xiidoz/netnou/commit/57aea420d888fcc677ea7de99fbc4c4e6b05e334)), closes [#345](https://github.com/xiidoz/netnou/issues/345)

## [0.26.3](https://github.com/xiidoz/netnou/compare/v0.26.2...v0.26.3)


### Bug Fixes

* **page:** a stop, line or trip opened from a link works offline from its start ([#341](https://github.com/xiidoz/netnou/issues/341)) ([624e853](https://github.com/xiidoz/netnou/commit/624e853521bf0d4d4b9dbf049ecdbba33b3db227)), closes [#333](https://github.com/xiidoz/netnou/issues/333)
* **page:** say "no delay data" at once when the realtime feed the server has is old ([#340](https://github.com/xiidoz/netnou/issues/340)) ([28cc330](https://github.com/xiidoz/netnou/commit/28cc3303fb47d55234eadacffe7f0408e4bdb33e))
* **page:** the map's crosshair opens what it aims at; a line and the help work at 200 % ([#338](https://github.com/xiidoz/netnou/issues/338)) ([b721cc8](https://github.com/xiidoz/netnou/commit/b721cc858c6113fd8f1137615b3892dacac29c6a))

## [0.26.2](https://github.com/xiidoz/netnou/compare/v0.26.1...v0.26.2)


### Bug Fixes

* **page:** offline, delays go grey, then the timetable alone, and Back shows what it held ([#334](https://github.com/xiidoz/netnou/issues/334)) ([c7f4b0e](https://github.com/xiidoz/netnou/commit/c7f4b0e4410185aa8fa4ce11700db392c406c3ca))
* **page:** the map shows the keyboard focus, Escape goes back to where it came from ([#337](https://github.com/xiidoz/netnou/issues/337)) ([eb77b5f](https://github.com/xiidoz/netnou/commit/eb77b5f0c638520ae64bacec834db8401e0bf153))

## [0.26.1](https://github.com/xiidoz/netnou/compare/v0.26.0...v0.26.1)


### Bug Fixes

* **page:** departures that have left go by themselves, and a lost connection says so ([#330](https://github.com/xiidoz/netnou/issues/330)) ([a155d57](https://github.com/xiidoz/netnou/commit/a155d57cc1cbdde1a8caf7bd947d6f1a9d3bbee2))
* **page:** keyboard focus in the details stays in sight, and skips the credits under them ([#332](https://github.com/xiidoz/netnou/issues/332)) ([717fe3f](https://github.com/xiidoz/netnou/commit/717fe3f78c913737d8c5727f58b4e5c2ac6ed2f9))

## [0.26.0](https://github.com/xiidoz/netnou/compare/v0.25.1...v0.26.0)


### Features

* **page:** "Tafel" is a round button in the corner of a stop, apart from views and filter ([#326](https://github.com/xiidoz/netnou/issues/326)) ([8906554](https://github.com/xiidoz/netnou/commit/890655433627fc97a897ee3b3ee7a9de41640ef4))
* **page:** a departure without a delay reported has the map's "?", not taken for one on time ([#321](https://github.com/xiidoz/netnou/issues/321)) ([ed6f4d7](https://github.com/xiidoz/netnou/commit/ed6f4d7bc490a7c073a07f615f8a74c65cd35d8a))
* **page:** a trip's and a line's stops as the map draws them, their vehicles as its discs ([#327](https://github.com/xiidoz/netnou/issues/327)) ([b564b7a](https://github.com/xiidoz/netnou/commit/b564b7af474382da3713a4a23957424674335a28))
* **page:** the search tells tram 10 from bus 10 by their badges, as the departures do ([#325](https://github.com/xiidoz/netnou/issues/325)) ([e3a0e73](https://github.com/xiidoz/netnou/commit/e3a0e73f51978a3be138bdbc59e63e287e4368d2))
* **page:** the stop a trip or line was opened from has its ring, in the list and on the map ([#328](https://github.com/xiidoz/netnou/issues/328)) ([d09aee4](https://github.com/xiidoz/netnou/commit/d09aee4e9900b69b0c59d7a29b7983414c557af4))
* **page:** tram 4 and bus 4 at one stop say their kind in the badge, not by colour alone ([#322](https://github.com/xiidoz/netnou/issues/322)) ([352f084](https://github.com/xiidoz/netnou/commit/352f084be199621b083251bd25cfb8228aeeafe6))


### Bug Fixes

* **page:** a trip opened on a phone keeps its way back and buttons in sight ([#319](https://github.com/xiidoz/netnou/issues/319)) ([b255b0e](https://github.com/xiidoz/netnou/commit/b255b0e4ded2aaff7903c09e9df7ad988b6a7bc3))
* **page:** the filter checks the directions chosen instead of crossing out all others ([#323](https://github.com/xiidoz/netnou/issues/323)) ([2fbd947](https://github.com/xiidoz/netnou/commit/2fbd947235a03cff30fd5abece3deef8bc54f017))
* **page:** wider details on a wide screen, how-often lines kept whole, headings in order ([#324](https://github.com/xiidoz/netnou/issues/324)) ([0952a95](https://github.com/xiidoz/netnou/commit/0952a9524318a1c8cb533e87b43617521e62248b))

## [0.25.1](https://github.com/xiidoz/netnou/compare/v0.25.0...v0.25.1)


### Bug Fixes

* **timetable:** a line's towns end with the town it ends in, its "bis" where it goes ([#315](https://github.com/xiidoz/netnou/issues/315)) ([013b65e](https://github.com/xiidoz/netnou/commit/013b65e90670c7c82b76e71f91a515ecaf55680f))

## [0.25.0](https://github.com/xiidoz/netnou/compare/v0.24.0...v0.25.0)


### Features

* **timetable:** hours on a beat say its minutes, "alle 20 Min.", not "dreimal pro Stunde" ([#312](https://github.com/xiidoz/netnou/issues/312)) ([70e2561](https://github.com/xiidoz/netnou/commit/70e2561ed94292dc911d5d59a3473d4eee2b4291))


### Bug Fixes

* **timetable:** a bus every 40 minutes is every 40 minutes also in the hours it leaves once ([#311](https://github.com/xiidoz/netnou/issues/311)) ([265f65e](https://github.com/xiidoz/netnou/commit/265f65e213493c6fc08663e6d45a4a22f32058cd))
* **timetable:** one to three departures an hour are counted, never "spätestens alle N Min." ([#314](https://github.com/xiidoz/netnou/issues/314)) ([387ee81](https://github.com/xiidoz/netnou/commit/387ee81e238c43dda20019d0fdcb6ea4b099074a))

## [0.24.0](https://github.com/xiidoz/netnou/compare/v0.23.1...v0.24.0)


### Features

* **page:** the heading of a line's timetable waits at the foot of its stops, a tap away ([#310](https://github.com/xiidoz/netnou/issues/310)) ([8379cba](https://github.com/xiidoz/netnou/commit/8379cbae642cea5b36b8bc2ca5c78489ce0fe18b))


### Bug Fixes

* **map:** the lines in a bubble of vehicles stay centred where a favourite's name is shown ([#308](https://github.com/xiidoz/netnou/issues/308)) ([0a3be0c](https://github.com/xiidoz/netnou/commit/0a3be0c33b0705a8b41412931a2e2cfd830335ea))

## [0.23.1](https://github.com/xiidoz/netnou/compare/v0.23.0...v0.23.1)


### Bug Fixes

* **timetable:** an operator is named without the code a feed writes before its name ([#306](https://github.com/xiidoz/netnou/issues/306)) ([aa39959](https://github.com/xiidoz/netnou/commit/aa399590400d57800c21b2d09efafc20e3c37bc9)), closes [#305](https://github.com/xiidoz/netnou/issues/305)

## [0.23.0](https://github.com/xiidoz/netnou/compare/v0.22.2...v0.23.0)


### ⚠ BREAKING CHANGES

* **server:** the address of every stop changes once, in the sitemap, in the `path` of /api/departures, /api/address and the stops of /api/line: stop/<name> with the town where the name does not say it, the town or district after it where stops of the name are in several towns, and /<number> where they are more than one in a town. Addresses as they were, stop/<name>@<latitude>,<longitude> with four decimals, are answered with 301 to the new one, and /api/address still takes them.

### Features

* **page:** lines and stops say how often they run, from when to when and where to ([#303](https://github.com/xiidoz/netnou/issues/303)) ([0e3445a](https://github.com/xiidoz/netnou/commit/0e3445a4a36fc8264b526923a1678e3fa983136a))
* **page:** the page offers the browser's language where its link asked for another one ([#297](https://github.com/xiidoz/netnou/issues/297)) ([fb114aa](https://github.com/xiidoz/netnou/commit/fb114aac45ace0baf92c6ed26f520668681bb259)), closes [#287](https://github.com/xiidoz/netnou/issues/287)
* **server:** a stop's address is its name and town, kept when a timetable moves it ([#301](https://github.com/xiidoz/netnou/issues/301)) ([0b5dc1b](https://github.com/xiidoz/netnou/commit/0b5dc1b9db98f2d5c3fb253fef3e4f6d29f47b05)), closes [#288](https://github.com/xiidoz/netnou/issues/288)
* **server:** the page in the main language has one address, the plain one, and keeps to it ([#295](https://github.com/xiidoz/netnou/issues/295)) ([6d4397f](https://github.com/xiidoz/netnou/commit/6d4397fbbaa77c08b9574f55a0b8005b6f25ef64)), closes [#287](https://github.com/xiidoz/netnou/issues/287)
* **server:** the platforms of one stop that the feed lists apart are one stop ([#300](https://github.com/xiidoz/netnou/issues/300)) ([32ffa20](https://github.com/xiidoz/netnou/commit/32ffa20d2cd17ce10e777a096bcda928147140ab))


### Bug Fixes

* **timetable:** a line named U and a number is a U-Bahn, also where the feed says tram ([#304](https://github.com/xiidoz/netnou/issues/304)) ([4e3603c](https://github.com/xiidoz/netnou/commit/4e3603c9158ec44222d4c1d7d2a7ceb3d5d19273))

## [0.22.2](https://github.com/xiidoz/netnou/compare/v0.22.1...v0.22.2)


### Bug Fixes

* **map:** a place whose icon the map's style lacks gets the style's plain circle, no warning ([#293](https://github.com/xiidoz/netnou/issues/293)) ([7651621](https://github.com/xiidoz/netnou/commit/76516216dcbaeaa8a458bd9b5379f90c7ced80a9))
* **page:** a folded card is its title row alone, and a trip names its delay data once ([#292](https://github.com/xiidoz/netnou/issues/292)) ([b65c276](https://github.com/xiidoz/netnou/commit/b65c27619bdf9bd3aca331d0ea0bb363de985077))

## [0.22.1](https://github.com/xiidoz/netnou/compare/v0.22.0...v0.22.1)


### Bug Fixes

* **page:** the keyboard reaches the details first and the map last, and a row's ring is whole ([#290](https://github.com/xiidoz/netnou/issues/290)) ([a9c8704](https://github.com/xiidoz/netnou/commit/a9c8704ed65590e68f3fe8a97fabeda28a7a4cdd))

## [0.22.0](https://github.com/xiidoz/netnou/compare/v0.21.0...v0.22.0)


### Features

* **page:** a close button on every sheet, the board as a chip there and back, one way to add ([#278](https://github.com/xiidoz/netnou/issues/278)) ([46c6884](https://github.com/xiidoz/netnou/commit/46c6884aef66cdc6d655c2dafa2eee710f585dd7))
* **page:** a dot of the zoomed-out map shows its vehicle in full while a mouse rests on it ([#285](https://github.com/xiidoz/netnou/issues/285)) ([178e554](https://github.com/xiidoz/netnou/commit/178e554499bc0cb75b5c7eaa4b845420b76d8c71))
* **page:** departures in two lines, with when a train leaves and its delay as a sum ([#276](https://github.com/xiidoz/netnou/issues/276)) ([dd08573](https://github.com/xiidoz/netnou/commit/dd08573b6fb63e323fc2f5e4ccebd79422c773ae))
* **page:** details opened from other details have the way back to them above their name ([#280](https://github.com/xiidoz/netnou/issues/280)) ([dfb6bc3](https://github.com/xiidoz/netnou/commit/dfb6bc3a02c209bf48efa7d1e0606d54c2d369c7))
* **page:** the card folds away for the map, and a wall screen starts in the settings ([#274](https://github.com/xiidoz/netnou/issues/274)) ([5c31965](https://github.com/xiidoz/netnou/commit/5c3196594325fba96d18b966c72a44ff7af9b366))


### Bug Fixes

* **page:** a board on a phone shows the sum alone under the minutes, so destinations have room ([#277](https://github.com/xiidoz/netnou/issues/277)) ([113e9fd](https://github.com/xiidoz/netnou/commit/113e9fdc5918e6fa796d09180725ee92f54a60a7))
* **page:** on a phone every button takes a finger over 44 by 44 px, share and close apart ([#281](https://github.com/xiidoz/netnou/issues/281)) ([2463ef2](https://github.com/xiidoz/netnou/commit/2463ef2d0f41294e6a390a4804ed720ec0920c88))
* **page:** the card grip's strip stops short of the details, whose bar is the sheet's again ([#279](https://github.com/xiidoz/netnou/issues/279)) ([19fed85](https://github.com/xiidoz/netnou/commit/19fed850a7c2a86f7fe923a3987be7cb7e125faf))
* **page:** the way back says Tram 10 or Bus 36 where the name of a line is a number ([#282](https://github.com/xiidoz/netnou/issues/282)) ([bad82a1](https://github.com/xiidoz/netnou/commit/bad82a15fe4b13c9fbb0c2c3c38e23fce88d1070))
* **page:** with several directions chosen, the chip says how many, not just their signs ([#284](https://github.com/xiidoz/netnou/issues/284)) ([5ae9191](https://github.com/xiidoz/netnou/commit/5ae91912608cffa944533bace935adb5902c3a19))
* **timetable:** a failed import stays failed: a late report of its worker cannot undo that ([#286](https://github.com/xiidoz/netnou/issues/286)) ([2d57b51](https://github.com/xiidoz/netnou/commit/2d57b51c76d33717cf07f9eb5ae3c68a3dd47cc2))


### Performance Improvements

* **page:** the map draws as often as its fastest vehicle in view moves half a screen pixel ([#283](https://github.com/xiidoz/netnou/issues/283)) ([de4f58c](https://github.com/xiidoz/netnou/commit/de4f58cef741872f3d94f51c99b9f88e31f59812))

## [0.21.0](https://github.com/xiidoz/netnou/compare/v0.20.1...v0.21.0)


### Features

* **routes:** between two stops a vehicle goes at the speeds of its roads and tracks ([#269](https://github.com/xiidoz/netnou/issues/269)) ([cdc6ce8](https://github.com/xiidoz/netnou/commit/cdc6ce88df5bcd73edeb006ed1d5179f2accaaed)), closes [#264](https://github.com/xiidoz/netnou/issues/264)


### Bug Fixes

* **page:** a g or an Ü in the two lines of a row is no longer cut off ([#268](https://github.com/xiidoz/netnou/issues/268)) ([e8b91ce](https://github.com/xiidoz/netnou/commit/e8b91ceacf71de914e093f251427b477552cc21e))

## [0.20.1](https://github.com/xiidoz/netnou/compare/v0.20.0...v0.20.1)


### Bug Fixes

* **page:** the line beside a branch stays drawn under the pointer ([#265](https://github.com/xiidoz/netnou/issues/265)) ([8584df6](https://github.com/xiidoz/netnou/commit/8584df60e25cd669637b76c804823943169f38d1))
* **page:** the stops of a selected trip or line are the map's own marks, in a ring of its colour ([#267](https://github.com/xiidoz/netnou/issues/267)) ([c380dad](https://github.com/xiidoz/netnou/commit/c380dadf5228b2b6c0b2f37813f4da0db719f5e2))

## [0.20.0](https://github.com/xiidoz/netnou/compare/v0.19.0...v0.20.0)


### Features

* **page:** a stop's town below its name and in its title, where the name does not say it ([#263](https://github.com/xiidoz/netnou/issues/263)) ([d719d0b](https://github.com/xiidoz/netnou/commit/d719d0bd285eeefda04668df038f63e5096e05b2)), closes [#254](https://github.com/xiidoz/netnou/issues/254)
* **page:** every line of a stop with its next departure each way, beside its next departures ([#260](https://github.com/xiidoz/netnou/issues/260)) ([471f841](https://github.com/xiidoz/netnou/commit/471f841d49a6bd51f9698cfd65540f3c5682006c))
* **page:** stations near the map in the empty search, and links to them in the page as sent ([#257](https://github.com/xiidoz/netnou/issues/257)) ([#262](https://github.com/xiidoz/netnou/issues/262)) ([864b23a](https://github.com/xiidoz/netnou/commit/864b23acbf227b3f96ed65a59ea8e2eddc57cd18))
* **page:** stop and line pages carry their details as sent, with dates in the sitemap ([#258](https://github.com/xiidoz/netnou/issues/258)) ([8b25eef](https://github.com/xiidoz/netnou/commit/8b25eefab077e1bcb361ac8692498e2553b97c7c))
* **page:** the stops of a line in each direction, with its vehicles along them as on the map ([#261](https://github.com/xiidoz/netnou/issues/261)) ([217a856](https://github.com/xiidoz/netnou/commit/217a85689650c45688c3e8f5509665a35a81687b))

## [0.19.0](https://github.com/xiidoz/netnou/compare/v0.18.0...v0.19.0)


### Features

* **page:** favourites with a heart, first in the search and on the map ([#252](https://github.com/xiidoz/netnou/issues/252)) ([17db59c](https://github.com/xiidoz/netnou/commit/17db59c72715dbd5b1cb7366ad1e530c840cef8b))
* **page:** only some lines and directions of a stop, chosen beside its departures ([#253](https://github.com/xiidoz/netnou/issues/253)) ([6f7d0fe](https://github.com/xiidoz/netnou/commit/6f7d0fee0f9efd4f379dbcfdb168a0f90750ee6a))


### Bug Fixes

* **page:** the town below a stop whose name does not say it, in a trip through several towns ([#251](https://github.com/xiidoz/netnou/issues/251)) ([7c0866b](https://github.com/xiidoz/netnou/commit/7c0866bd63189af8bf02abd1020ddeb8da90c778)), closes [#246](https://github.com/xiidoz/netnou/issues/246)
* **routes:** trains on the tracks of trams and narrow gauge where theirs do not lead ([#249](https://github.com/xiidoz/netnou/issues/249)) ([382d9f9](https://github.com/xiidoz/netnou/commit/382d9f9d4dd68ecde282e70412aaab42df384487)), closes [#248](https://github.com/xiidoz/netnou/issues/248)

## [0.18.0](https://github.com/xiidoz/netnou/compare/v0.17.1...v0.18.0)


### Features

* **page:** a large station marked where each kind of transport stops, its marks joined ([#241](https://github.com/xiidoz/netnou/issues/241)) ([eefc6b7](https://github.com/xiidoz/netnou/commit/eefc6b7fbc5381868b3d7a65395641dfe590f662)), closes [#234](https://github.com/xiidoz/netnou/issues/234)


### Bug Fixes

* **routes:** trains do not turn back at a switch between two stops ([#244](https://github.com/xiidoz/netnou/issues/244)) ([3cb747f](https://github.com/xiidoz/netnou/commit/3cb747f87e24e9e83b35aaacd941b0105d11ec6c)), closes [#243](https://github.com/xiidoz/netnou/issues/243)

## [0.17.1](https://github.com/xiidoz/netnou/compare/v0.17.0...v0.17.1)


### Bug Fixes

* **page:** no tooltip on a stop whose name is on the map ([#239](https://github.com/xiidoz/netnou/issues/239)) ([6d05ea7](https://github.com/xiidoz/netnou/commit/6d05ea7f2f7c5927a8cfbee249dd96a551b0eab1))

## [0.17.0](https://github.com/xiidoz/netnou/compare/v0.16.1...v0.17.0)


### Features

* **page:** bring the vehicle of a tapped departure into view ([#228](https://github.com/xiidoz/netnou/issues/228)) ([7f7aa7c](https://github.com/xiidoz/netnou/commit/7f7aa7cf0826174ffedf51738ce0e981d13902bc))
* **page:** lead the links to the software to its README, in German for a German page ([#218](https://github.com/xiidoz/netnou/issues/218)) ([a6c281b](https://github.com/xiidoz/netnou/commit/a6c281b182bfacb4274f9fae4a909834425c03c0))
* **page:** name every stop on the map from zoom 15 ([#236](https://github.com/xiidoz/netnou/issues/236)) ([b326b24](https://github.com/xiidoz/netnou/commit/b326b245b3f07fd133735a6859a16d91ee2ac771))
* **page:** say what the map can do, and give one tip on landing at a stop ([#229](https://github.com/xiidoz/netnou/issues/229)) ([53bbf3f](https://github.com/xiidoz/netnou/commit/53bbf3fbe0fd0058f6ea4cf87bea584fd3af01e6)), closes [#226](https://github.com/xiidoz/netnou/issues/226)
* **page:** stops on the map as pills with the dots of their kinds, named, easier to tap ([#235](https://github.com/xiidoz/netnou/issues/235)) ([60e1d52](https://github.com/xiidoz/netnou/commit/60e1d52bf5ac7cd8272838126fc8cbc2841bfc87)), closes [#222](https://github.com/xiidoz/netnou/issues/222)
* **page:** the search in sight on a phone, and one setting for the delays on the map ([#233](https://github.com/xiidoz/netnou/issues/233)) ([04c287f](https://github.com/xiidoz/netnou/commit/04c287f0d1c06a6fa818f37afa0c39b5eb09d3f7)), closes [#220](https://github.com/xiidoz/netnou/issues/220)


### Bug Fixes

* **page:** every line's name at 4.5:1 to its badge, in the details and on the map ([#214](https://github.com/xiidoz/netnou/issues/214)) ([ed749b1](https://github.com/xiidoz/netnou/commit/ed749b1eec55114b8f2c33e25f703a7e51862b09)), closes [#203](https://github.com/xiidoz/netnou/issues/203)
* **page:** name every icon button in a tooltip as well ([#217](https://github.com/xiidoz/netnou/issues/217)) ([5b4c126](https://github.com/xiidoz/netnou/commit/5b4c12689be655051f32120e9b6964e467a5c7ef))
* **page:** say that the positions come without GPS, and that the delays are what is live ([#227](https://github.com/xiidoz/netnou/issues/227)) ([6978b61](https://github.com/xiidoz/netnou/commit/6978b6181f951d367371ba364620911a26d77e89))
* **page:** white letters on every colour of the map, each colour dark enough for them ([#230](https://github.com/xiidoz/netnou/issues/230)) ([59a552f](https://github.com/xiidoz/netnou/commit/59a552fe39a4aa5e589d57f7c1134c1c13b873da)), closes [#215](https://github.com/xiidoz/netnou/issues/215)
* **server:** send odd forms of an address on, and show a page where nothing is ([#213](https://github.com/xiidoz/netnou/issues/213)) ([b8ce283](https://github.com/xiidoz/netnou/commit/b8ce283a59f9f9f0cffcacf509f04edb1bf116d9)), closes [#198](https://github.com/xiidoz/netnou/issues/198)
* **timetable:** destinations and stop names without the line-break marks of signs ([#237](https://github.com/xiidoz/netnou/issues/237)) ([ee84626](https://github.com/xiidoz/netnou/commit/ee8462679545f8a499bcbd58473f076a9343308d)), closes [#223](https://github.com/xiidoz/netnou/issues/223)
* **timetable:** the destination of a trip as the operator gives it at each stop ([#231](https://github.com/xiidoz/netnou/issues/231)) ([f312dac](https://github.com/xiidoz/netnou/commit/f312dacfe9b8f0e7c39be1cae86adf3161695a5b)), closes [#225](https://github.com/xiidoz/netnou/issues/225)

## [0.16.1](https://github.com/xiidoz/netnou/compare/v0.16.0...v0.16.1)


### Bug Fixes

* **page:** "tomorrow" only before the next day's departures, not before a late train ([#207](https://github.com/xiidoz/netnou/issues/207)) ([5a6d514](https://github.com/xiidoz/netnou/commit/5a6d51486779776ad3eabb36111cbb354922a597)), closes [#193](https://github.com/xiidoz/netnou/issues/193)
* **page:** a board of several stops shows a departure in every block and keeps its lists ([#200](https://github.com/xiidoz/netnou/issues/200)) ([92a532d](https://github.com/xiidoz/netnou/commit/92a532de35ebb63261d4143147272adc19ea88e7)), closes [#191](https://github.com/xiidoz/netnou/issues/191) [#192](https://github.com/xiidoz/netnou/issues/192)
* **page:** draw the delays as text dark or light enough to read ([#202](https://github.com/xiidoz/netnou/issues/202)) ([27c3e33](https://github.com/xiidoz/netnou/commit/27c3e339f5445e3698de5c3eb711bee50badd45b)), closes [#196](https://github.com/xiidoz/netnou/issues/196)
* **page:** give the keyboard focus back when details close or the search is left ([#208](https://github.com/xiidoz/netnou/issues/208)) ([5a1d5d9](https://github.com/xiidoz/netnou/commit/5a1d5d9856baf30c126d147b3b38ab69d7e97097)), closes [#194](https://github.com/xiidoz/netnou/issues/194)
* **page:** give the map's zoom buttons and the board's button names of their own in German ([#201](https://github.com/xiidoz/netnou/issues/201)) ([3c14092](https://github.com/xiidoz/netnou/commit/3c140922ba6d8f57e2f3f45880d1b6277aecd2e7)), closes [#197](https://github.com/xiidoz/netnou/issues/197)
* **page:** go back to what was open in one step, a board with all its stops ([#209](https://github.com/xiidoz/netnou/issues/209)) ([101ab2d](https://github.com/xiidoz/netnou/commit/101ab2d6c4534aad541d2bac6bf1519ea5b5791a)), closes [#188](https://github.com/xiidoz/netnou/issues/188) [#190](https://github.com/xiidoz/netnou/issues/190)
* **page:** keep the map's buttons beside open details, and above the sheet on a phone ([#204](https://github.com/xiidoz/netnou/issues/204)) ([28a0152](https://github.com/xiidoz/netnou/commit/28a01525bfbddf45fb000a5d767121a4fea4f7f6)), closes [#187](https://github.com/xiidoz/netnou/issues/187)
* **page:** no ring around the sheet that a result opens on a phone ([#211](https://github.com/xiidoz/netnou/issues/211)) ([fd6be9f](https://github.com/xiidoz/netnou/commit/fd6be9f76bd1eef14131e4c2968a341bceb48ba6))
* **page:** title a stop, line or trip in the language chosen in the settings ([#212](https://github.com/xiidoz/netnou/issues/212)) ([2cc1d09](https://github.com/xiidoz/netnou/commit/2cc1d0995cddbebce0877cbf818d09042f7882c3)), closes [#195](https://github.com/xiidoz/netnou/issues/195)
* **server:** leave out a compression the client refuses with q=0 ([#206](https://github.com/xiidoz/netnou/issues/206)) ([1d4cb4e](https://github.com/xiidoz/netnou/commit/1d4cb4eaa7b64b70674dd55a36523002c27a8331)), closes [#199](https://github.com/xiidoz/netnou/issues/199)
* **timetable:** show where a night line runs after midnight as well ([#210](https://github.com/xiidoz/netnou/issues/210)) ([1ddd78e](https://github.com/xiidoz/netnou/commit/1ddd78e2dd47860899ff3c8efb07e92c52c42c69)), closes [#189](https://github.com/xiidoz/netnou/issues/189)

## [0.16.0](https://github.com/xiidoz/netnou/compare/v0.15.2...v0.16.0)


### Features

* **page:** up to four stops on one board, each in a block of its own or in one list ([#185](https://github.com/xiidoz/netnou/issues/185)) ([7e5210f](https://github.com/xiidoz/netnou/commit/7e5210f92e0212b8f430ca5d71e0f6342b0feb52)), closes [#163](https://github.com/xiidoz/netnou/issues/163)

## [0.15.2](https://github.com/xiidoz/netnou/compare/v0.15.1...v0.15.2)


### Bug Fixes

* **page:** name the icons by addresses that change with them, and answer /favicon.ico ([#183](https://github.com/xiidoz/netnou/issues/183)) ([8a09cc7](https://github.com/xiidoz/netnou/commit/8a09cc706f18e08c86700f82a44da5407209f400))

## [0.15.1](https://github.com/xiidoz/netnou/compare/v0.15.0...v0.15.1)


### Bug Fixes

* **page:** give the card's links and colour buttons the room Lighthouse asks of a target ([#180](https://github.com/xiidoz/netnou/issues/180)) ([d953e07](https://github.com/xiidoz/netnou/commit/d953e074e7e312a6c7b8970cf03379711ac53317))


### Performance Improvements

* **page:** stop asking for a frame at every refresh while nothing on the page changes ([#181](https://github.com/xiidoz/netnou/issues/181)) ([9e5fe3f](https://github.com/xiidoz/netnou/commit/9e5fe3f3c95388c994a8c74b393ea5177235d272))

## [0.15.0](https://github.com/xiidoz/netnou/compare/v0.14.0...v0.15.0)


### Features

* **map:** draw the border of Germany, and grey out beyond it, for NETNOU_AREA=Germany ([#177](https://github.com/xiidoz/netnou/issues/177)) ([24538a2](https://github.com/xiidoz/netnou/commit/24538a2ab6fdda42c0b0e2466de70b33c14501a3))
* **page:** give a trip an address of its own, to share it and follow it ([#179](https://github.com/xiidoz/netnou/issues/179)) ([389d405](https://github.com/xiidoz/netnou/commit/389d405fd56dc053536e84c251d2f372a0886bab)), closes [#178](https://github.com/xiidoz/netnou/issues/178)
* **page:** load a new version by itself while nobody is using the page ([#173](https://github.com/xiidoz/netnou/issues/173)) ([aacb794](https://github.com/xiidoz/netnou/commit/aacb7948a122cead3bd9baaabbb52416a603e8be))


### Bug Fixes

* **page:** keep the section of the map a display's address names at a stop ([#172](https://github.com/xiidoz/netnou/issues/172)) ([1923527](https://github.com/xiidoz/netnou/commit/19235277350621c90f1d7ece192a89eb90726d28))


### Performance Improvements

* **page:** draw the vehicles only as often as the zoom needs ([#175](https://github.com/xiidoz/netnou/issues/175)) ([50bae10](https://github.com/xiidoz/netnou/commit/50bae10a78b1bc93b012acd8766a8f196d7ca8d0))
* **page:** paint the header card before the scripts have arrived ([#176](https://github.com/xiidoz/netnou/issues/176)) ([1965a36](https://github.com/xiidoz/netnou/commit/1965a36fcbbf5a91962adcb17918abe14b0b563b))

## [0.14.0](https://github.com/xiidoz/netnou/compare/v0.13.0...v0.14.0)


### Features

* **departures:** go on with the next ones where two hours hold few ([#171](https://github.com/xiidoz/netnou/issues/171)) ([0a3af68](https://github.com/xiidoz/netnou/commit/0a3af68918ca73d856e78aeaa67515a216451046)), closes [#165](https://github.com/xiidoz/netnou/issues/165)
* **page:** enlarge the departures of a stop into a board, for a dashboard or a wall ([#167](https://github.com/xiidoz/netnou/issues/167)) ([df25cec](https://github.com/xiidoz/netnou/commit/df25cec6efafa17cb3f5e222ef6f09e10386681b)), closes [#81](https://github.com/xiidoz/netnou/issues/81)
* **page:** open the settings beside the header card on a wide screen ([#169](https://github.com/xiidoz/netnou/issues/169)) ([b000bbc](https://github.com/xiidoz/netnou/commit/b000bbc2b28ac08f178ff5e80f77888795031ffb))
* **search:** find a town by its name and show all its stations on the map ([#161](https://github.com/xiidoz/netnou/issues/161)) ([92a8344](https://github.com/xiidoz/netnou/commit/92a83443a469729c7ac5214963fa8b91df8206a2)), closes [#24](https://github.com/xiidoz/netnou/issues/24)
* **settings:** let named sites show the page in a frame, such as a dashboard ([#170](https://github.com/xiidoz/netnou/issues/170)) ([3222d71](https://github.com/xiidoz/netnou/commit/3222d7163fd6cb66326d0b186ff04d4f5d66388b))


### Bug Fixes

* **page:** keep the open stop or line in the address while the controls are hidden ([#166](https://github.com/xiidoz/netnou/issues/166)) ([6b35934](https://github.com/xiidoz/netnou/commit/6b35934c628cb29d5acd876dc286922b48824d04))

## [0.13.0](https://github.com/xiidoz/netnou/compare/v0.12.0...v0.13.0)


### Features

* **server:** count a stop or a line opened in the page as a visit of its address ([#159](https://github.com/xiidoz/netnou/issues/159)) ([d87a525](https://github.com/xiidoz/netnou/commit/d87a5256b2701ef5c9faca54108d5c56d27b9e2b)), closes [#158](https://github.com/xiidoz/netnou/issues/158)

## [0.12.0](https://github.com/xiidoz/netnou/compare/v0.11.0...v0.12.0)


### Features

* **server:** report visits to an analytics service the operator names ([#156](https://github.com/xiidoz/netnou/issues/156)) ([0d94780](https://github.com/xiidoz/netnou/commit/0d94780c6d8a6faa3668c7df2547df90d0795e90)), closes [#114](https://github.com/xiidoz/netnou/issues/114)

## [0.11.0](https://github.com/xiidoz/netnou/compare/v0.10.0...v0.11.0)


### Features

* **page:** draw where a line runs, under its vehicles ([#151](https://github.com/xiidoz/netnou/issues/151)) ([f056c3e](https://github.com/xiidoz/netnou/commit/f056c3ed378bb7c30d0d7afad468a1aafefca440)), closes [#148](https://github.com/xiidoz/netnou/issues/148)
* **page:** give every stop and line an address of its own ([#146](https://github.com/xiidoz/netnou/issues/146)) ([629fe8a](https://github.com/xiidoz/netnou/commit/629fe8aec7a30f8ed0e298e0775766c7b7fa6090)), closes [#37](https://github.com/xiidoz/netnou/issues/37)
* **page:** let the badge of a trip lead to its line ([#149](https://github.com/xiidoz/netnou/issues/149)) ([6bae293](https://github.com/xiidoz/netnou/commit/6bae293811700ea47e2298915ae989cdc31a2874)), closes [#147](https://github.com/xiidoz/netnou/issues/147)
* **routes:** route long hops on roads, as coaches have them, along the main roads ([#144](https://github.com/xiidoz/netnou/issues/144)) ([c4c2861](https://github.com/xiidoz/netnou/commit/c4c286130e77f18713c783ee4d005a35500b94c9)), closes [#131](https://github.com/xiidoz/netnou/issues/131)
* **search:** without the visitor's position, put what the map shows first ([#155](https://github.com/xiidoz/netnou/issues/155)) ([cc48ec5](https://github.com/xiidoz/netnou/commit/cc48ec5b443f96822933f203e6a7d8fbbc8a8c76)), closes [#154](https://github.com/xiidoz/netnou/issues/154)


### Bug Fixes

* **page:** fit a line opened on a phone between the card and the details ([#150](https://github.com/xiidoz/netnou/issues/150)) ([fb05523](https://github.com/xiidoz/netnou/commit/fb055235f56344c9f622fc8e913e866d33505423))
* **timetable:** make lines of one name in places apart lines of their own ([#153](https://github.com/xiidoz/netnou/issues/153)) ([0d5049f](https://github.com/xiidoz/netnou/commit/0d5049fef9690f6f25d320eb43b050d61198d493)), closes [#152](https://github.com/xiidoz/netnou/issues/152)

## [0.10.0](https://github.com/xiidoz/netnou/compare/v0.9.0...v0.10.0)


### Features

* **map:** fold chips of more than two rows to a row and a half on wide screens ([#140](https://github.com/xiidoz/netnou/issues/140)) ([61c4e26](https://github.com/xiidoz/netnou/commit/61c4e261b3a1fc3d749299278441a19018993963)), closes [#139](https://github.com/xiidoz/netnou/issues/139)
* **map:** give ferries and cable cars & monorails kinds of their own, with chips and colours ([#137](https://github.com/xiidoz/netnou/issues/137)) ([ac43d4d](https://github.com/xiidoz/netnou/commit/ac43d4d01d635db2fb45789723dcefa226df90fd)), closes [#113](https://github.com/xiidoz/netnou/issues/113)
* **routes:** route ferries and cable cars & monorails along ways of their own ([#141](https://github.com/xiidoz/netnou/issues/141)) ([4a1d565](https://github.com/xiidoz/netnou/commit/4a1d565b61d31daf4e36aaaf03636e12c90be8cb)), closes [#136](https://github.com/xiidoz/netnou/issues/136)


### Bug Fixes

* **map:** fade the half row of folded chips out down to where it is cut ([#142](https://github.com/xiidoz/netnou/issues/142)) ([a6d1808](https://github.com/xiidoz/netnou/commit/a6d1808f08012d284a5429a71749e6c4a68de742))
* **routes:** let the U-Bahn and trams run on each other's tracks and on the light rail ([#143](https://github.com/xiidoz/netnou/issues/143)) ([f113b6b](https://github.com/xiidoz/netnou/commit/f113b6b8cb68da62f54f5bd98ab0c1ec37def4af)), closes [#128](https://github.com/xiidoz/netnou/issues/128)

## [0.9.0](https://github.com/xiidoz/netnou/compare/v0.8.0...v0.9.0)


### ⚠ BREAKING CHANGES

* **search:** /api/search sends the stations and lines in another form, described in docs/api.md: the names of the stations as one text, places as whole numbers of 1e-5 degrees that are differences from the entry before, modes and operators as numbers, the stations in another order and without ids. To get the departures of a station of that list, ask /api/departures for its place (at=latitude,longitude). station=<id> works as before for the stations of /api/stations and of a trip.
* **page:** in the answers of `/api/trip` and `/api/departures` a note is an object `{ "title": …, "text": … }` where it was a text. `text` is what the note was before; `title` is the headline the feed gives the alert, or `null`.

### Features

* **map:** thin out a zoomed-out map where a screen cannot take every vehicle ([#115](https://github.com/xiidoz/netnou/issues/115)) ([e45b3f2](https://github.com/xiidoz/netnou/commit/e45b3f2823321f0707851178d1ae48e66f1b59c8))
* **page:** put warnings first among the notices and give them a sign ([#119](https://github.com/xiidoz/netnou/issues/119)) ([91e49b4](https://github.com/xiidoz/netnou/commit/91e49b45fc8b741f39f7b783e08ce345b0563a44))
* **page:** show the warning sign of a train in the lists of a station and of a line ([#120](https://github.com/xiidoz/netnou/issues/120)) ([5c0e69f](https://github.com/xiidoz/netnou/commit/5c0e69fd194d3fcf939ad9c4228e622817577dd4))
* **routes:** keep a point of route geometry in 6 bytes, not 16 ([#132](https://github.com/xiidoz/netnou/issues/132)) ([48cd674](https://github.com/xiidoz/netnou/commit/48cd674484254779d46bfc2ce9dd86ef56eb5093))
* **routes:** keep the routes from one import to the next ([#130](https://github.com/xiidoz/netnou/issues/130)) ([ba47284](https://github.com/xiidoz/netnou/commit/ba4728499f678913db9dbfc580b7832fb2a617f9))
* **routes:** route the roads of a whole country in tiles ([#129](https://github.com/xiidoz/netnou/issues/129)) ([86eafa3](https://github.com/xiidoz/netnou/commit/86eafa3d496d6a61af8c36e1e8c5a0c98a593b7f))
* **routes:** say at start when no OpenStreetMap extracts are set ([#133](https://github.com/xiidoz/netnou/issues/133)) ([704e132](https://github.com/xiidoz/netnou/commit/704e132f8827bd903ff5b6f37efbabb71c10a548))
* **search:** find a stop by its town and show the town where the name does not say it ([#126](https://github.com/xiidoz/netnou/issues/126)) ([d0bc9ef](https://github.com/xiidoz/netnou/commit/d0bc9ef640a4d7a13d74e592c5d9477e958441f4)), closes [#121](https://github.com/xiidoz/netnou/issues/121)
* **search:** let an abbreviation that is typed find the word it stands for ([#125](https://github.com/xiidoz/netnou/issues/125)) ([83b0903](https://github.com/xiidoz/netnou/commit/83b090386ba5cb1881ca40fa905239974bd3aa20))
* **settings:** fetch the realtime feed once a minute unless set otherwise ([#117](https://github.com/xiidoz/netnou/issues/117)) ([de0e1df](https://github.com/xiidoz/netnou/commit/de0e1df853a91c740b5754e42cd695d389515b48))
* **settings:** let an instance cover the whole feed or single operators ([#112](https://github.com/xiidoz/netnou/issues/112)) ([a524b91](https://github.com/xiidoz/netnou/commit/a524b9195db1cd42abd6f4359698ca7af7c64374)), closes [#102](https://github.com/xiidoz/netnou/issues/102)
* **settings:** let NETNOU_AREA=Germany show all of Germany with its extract, name and view ([#134](https://github.com/xiidoz/netnou/issues/134)) ([b03d5d5](https://github.com/xiidoz/netnou/commit/b03d5d58c84aedefba97c270420254bbbba221a7))


### Bug Fixes

* **page:** keep long notices from pushing the timetable out of the details ([#118](https://github.com/xiidoz/netnou/issues/118)) ([35932bd](https://github.com/xiidoz/netnou/commit/35932bd8baa045ca58b9114d65d4d67976aa3993))


### Performance Improvements

* **realtime:** read the realtime feed in a thread of its own ([#116](https://github.com/xiidoz/netnou/issues/116)) ([c3e5521](https://github.com/xiidoz/netnou/commit/c3e552147b21c0ceab813ec5b628510591136fa7))
* **search:** load a smaller list of stops and search it without holding up the page ([#122](https://github.com/xiidoz/netnou/issues/122)) ([27ffb1d](https://github.com/xiidoz/netnou/commit/27ffb1de07d29a40b961d9bbfd5ef25961694e55))
* **timetable:** store each stop sequence and each set of running times once ([#110](https://github.com/xiidoz/netnou/issues/110)) ([9a48ebf](https://github.com/xiidoz/netnou/commit/9a48ebfe30c90fc74b3d5b98fe29e5cf3da34bac)), closes [#101](https://github.com/xiidoz/netnou/issues/101)

## [0.8.0](https://github.com/xiidoz/netnou/compare/v0.7.0...v0.8.0)


### ⚠ BREAKING CHANGES

* **settings:** every setting has a new name, the old one with NETNOU_ in front of it (SITE_NAME is NETNOU_SITE_NAME, BBOX is NETNOU_BBOX). The names without the prefix are no longer read: rename them in your compose file, stack or service unit before you update, or the instance runs with its defaults. In compose.yaml, PORT is now the port the host publishes.

### Features

* **settings:** put NETNOU_ in front of every setting ([#107](https://github.com/xiidoz/netnou/issues/107)) ([3920068](https://github.com/xiidoz/netnou/commit/3920068cab95de42da67bbed2cb1e893bb99a0e5)), closes [#98](https://github.com/xiidoz/netnou/issues/98)

## [0.7.0](https://github.com/xiidoz/netnou/compare/v0.6.3...v0.7.0)


### Features

* **settings:** let an operator set the title and description of the page ([#99](https://github.com/xiidoz/netnou/issues/99)) ([28b7f19](https://github.com/xiidoz/netnou/commit/28b7f19ae7a1830d1aa4550dcca7268c1aac1dfe))

## [0.6.3](https://github.com/xiidoz/netnou/compare/v0.6.2...v0.6.3)


### Performance Improvements

* **map:** load the map in a few frames instead of dozens ([#91](https://github.com/xiidoz/netnou/issues/91)) ([5131081](https://github.com/xiidoz/netnou/commit/51310817fe4a25208ef813e4d424ff4d7b2f7b71)), closes [#87](https://github.com/xiidoz/netnou/issues/87)
* **page:** fetch the scripts, the area and the map style at once ([#93](https://github.com/xiidoz/netnou/issues/93)) ([595b26f](https://github.com/xiidoz/netnou/commit/595b26fd5c836a405e648d96b9050a7cc01d2f28)), closes [#88](https://github.com/xiidoz/netnou/issues/88)
* **page:** send the page in the language the browser asks for ([#97](https://github.com/xiidoz/netnou/issues/97)) ([6c9c1b8](https://github.com/xiidoz/netnou/commit/6c9c1b803d6d15df87243f565765340f8dfd3e5f)), closes [#95](https://github.com/xiidoz/netnou/issues/95)
* **page:** show the header card before the scripts have run ([#96](https://github.com/xiidoz/netnou/issues/96)) ([ce172b9](https://github.com/xiidoz/netnou/commit/ce172b916fe508eca7dc2541d6327096f86f386f)), closes [#90](https://github.com/xiidoz/netnou/issues/90)
* **server:** send the files of the page compressed with Brotli ([#94](https://github.com/xiidoz/netnou/issues/94)) ([7b1dd9a](https://github.com/xiidoz/netnou/commit/7b1dd9a7542099a335e28abf28e834d6aa523f66))

## [0.6.2](https://github.com/xiidoz/netnou/compare/v0.6.1...v0.6.2)


### Bug Fixes

* **page:** tell previews of links how large the operator's picture is ([#84](https://github.com/xiidoz/netnou/issues/84)) ([074ebcc](https://github.com/xiidoz/netnou/commit/074ebcc2792c48246fd4cf43ffd43140eb9ae6db))

## [0.6.1](https://github.com/xiidoz/netnou/compare/v0.6.0...v0.6.1)


### Bug Fixes

* **page:** open the operator's links to pages on the same host in the same tab ([#82](https://github.com/xiidoz/netnou/issues/82)) ([5a2cb81](https://github.com/xiidoz/netnou/commit/5a2cb818c27798c205e8e3e89bc2c6627e0bbbca))

## [0.6.0](https://github.com/xiidoz/netnou/compare/v0.5.1...v0.6.0)


### Features

* **page:** hide the controls, go full screen, or run as a display on a wall ([#80](https://github.com/xiidoz/netnou/issues/80)) ([c64dbb3](https://github.com/xiidoz/netnou/commit/c64dbb3198e47ec92f3cc516ba0f01b1aaaaf7c8)), closes [#70](https://github.com/xiidoz/netnou/issues/70)
* **settings:** let a visitor hide the delay flags on the vehicles ([#78](https://github.com/xiidoz/netnou/issues/78)) ([fbb55a9](https://github.com/xiidoz/netnou/commit/fbb55a9507adabcc8f020198ebe0efd0b388324c)), closes [#74](https://github.com/xiidoz/netnou/issues/74)

## [0.5.1](https://github.com/xiidoz/netnou/compare/v0.5.0...v0.5.1)


### Bug Fixes

* **routes:** no long way round to a stop where the map data ends at the border ([#76](https://github.com/xiidoz/netnou/issues/76)) ([e29b0e3](https://github.com/xiidoz/netnou/commit/e29b0e3842575abba47f922700803e47837fb052)), closes [#75](https://github.com/xiidoz/netnou/issues/75)

## [0.5.0](https://github.com/xiidoz/netnou/compare/v0.4.1...v0.5.0)


### Features

* **map:** flag every vehicle that is early or late, from a single minute ([#72](https://github.com/xiidoz/netnou/issues/72)) ([366ea61](https://github.com/xiidoz/netnou/commit/366ea61380b4e7787591d592407dee2c11ea8cf0)), closes [#71](https://github.com/xiidoz/netnou/issues/71)

## [0.4.1](https://github.com/xiidoz/netnou/compare/v0.4.0...v0.4.1)


### Bug Fixes

* **realtime:** keep the portions of a coupled train together when their delays differ ([#67](https://github.com/xiidoz/netnou/issues/67)) ([cdbc638](https://github.com/xiidoz/netnou/commit/cdbc638b019578b29131049047cecfaef05add90)), closes [#66](https://github.com/xiidoz/netnou/issues/66)

## [0.4.0](https://github.com/xiidoz/netnou/compare/v0.3.0...v0.4.0)


### Features

* let an instance have a name of its own ([#47](https://github.com/xiidoz/netnou/issues/47)) ([ba565f4](https://github.com/xiidoz/netnou/commit/ba565f40c450b5c51db1fa3b89358ca386399c4e)), closes [#42](https://github.com/xiidoz/netnou/issues/42)
* let an operator bring icons and a preview picture of their own ([#49](https://github.com/xiidoz/netnou/issues/49)) ([9704de9](https://github.com/xiidoz/netnou/commit/9704de993c9212bfbd02f9872e8d99479e379be6)), closes [#44](https://github.com/xiidoz/netnou/issues/44)
* let an operator keep an instance out of search engines ([#41](https://github.com/xiidoz/netnou/issues/41)) ([b9ae576](https://github.com/xiidoz/netnou/commit/b9ae5764d38d346406d373e6623d653f0d130206)), closes [#40](https://github.com/xiidoz/netnou/issues/40)
* **map:** mark vehicles without a reported delay with a question mark, not a paler colour ([#54](https://github.com/xiidoz/netnou/issues/54)) ([5ea6f63](https://github.com/xiidoz/netnou/commit/5ea6f630887078d270668eee95b66f94f4a33245)), closes [#52](https://github.com/xiidoz/netnou/issues/52)
* **map:** show coupled trains as one marker and other vehicles at one place in a bubble ([#58](https://github.com/xiidoz/netnou/issues/58)) ([0b77d52](https://github.com/xiidoz/netnou/commit/0b77d5265fb5309935e2773fb6ab3ec39c73cf1b)), closes [#56](https://github.com/xiidoz/netnou/issues/56)
* **page:** keep the head of the details in sight and let the sheet on a phone be dragged ([#63](https://github.com/xiidoz/netnou/issues/63)) ([fa09e1f](https://github.com/xiidoz/netnou/commit/fa09e1f3be40b3fda19f5f4a5e4f37100d60102f)), closes [#46](https://github.com/xiidoz/netnou/issues/46)
* **page:** let visitors choose light or dark, in settings that also hold the language ([#55](https://github.com/xiidoz/netnou/issues/55)) ([42456c4](https://github.com/xiidoz/netnou/commit/42456c4aa3144c6a9f8b03e60dbce25c385d0677)), closes [#53](https://github.com/xiidoz/netnou/issues/53)
* **page:** say that the positions are estimated, and behind a link how it works ([#51](https://github.com/xiidoz/netnou/issues/51)) ([9a4e457](https://github.com/xiidoz/netnou/commit/9a4e457f3b1a7b3dd267df41a14a887063e37192)), closes [#45](https://github.com/xiidoz/netnou/issues/45)
* **page:** show links of the operator at the foot of the header card ([#48](https://github.com/xiidoz/netnou/issues/48)) ([2623d91](https://github.com/xiidoz/netnou/commit/2623d9139e1daf5cd084b5a5425356a7b2dc79cf)), closes [#43](https://github.com/xiidoz/netnou/issues/43)
* tell search engines and link previews what an instance shows ([#38](https://github.com/xiidoz/netnou/issues/38)) ([3196836](https://github.com/xiidoz/netnou/commit/3196836a663ce830d6f1676d1f3c0442d583a938)), closes [#35](https://github.com/xiidoz/netnou/issues/35)


### Bug Fixes

* **map:** draw the ring of the chosen vehicle in its colour, under its arrow and its flag ([#64](https://github.com/xiidoz/netnou/issues/64)) ([3c40dce](https://github.com/xiidoz/netnou/commit/3c40dce1138a0d31895d811becc421186f22f500))
* **map:** take the tooltip away once a vehicle is chosen or the map moves ([#62](https://github.com/xiidoz/netnou/issues/62)) ([00a1fd1](https://github.com/xiidoz/netnou/commit/00a1fd1b571c893b4f8cae099712a0457dc94423))
* **page:** show the settings as a small box at the gear and align the status line with the card ([#57](https://github.com/xiidoz/netnou/issues/57)) ([21f0505](https://github.com/xiidoz/netnou/commit/21f0505440972f460bc6aebcda79cf9452be19d3))

## [0.3.0](https://github.com/xiidoz/netnou/compare/v0.2.0...v0.3.0)


### Features

* **map:** show the visitor's own location on request ([#21](https://github.com/xiidoz/netnou/issues/21)) ([d50d062](https://github.com/xiidoz/netnou/commit/d50d0627933b8483f559d8ddffe09dfe39c6e0fc)), closes [#8](https://github.com/xiidoz/netnou/issues/8)
* **page:** find lines in the search and show their vehicles ([#27](https://github.com/xiidoz/netnou/issues/27)) ([7e5c58a](https://github.com/xiidoz/netnou/commit/7e5c58a1e9cd049bc12d949a231e79a718c58f75)), closes [#23](https://github.com/xiidoz/netnou/issues/23)
* **page:** find stops by name with a search field ([#25](https://github.com/xiidoz/netnou/issues/25)) ([a17e24d](https://github.com/xiidoz/netnou/commit/a17e24dbacba0ee784c8bcd27aced03702f01449)), closes [#9](https://github.com/xiidoz/netnou/issues/9)


### Bug Fixes

* **page:** centre the lens on the search button ([#26](https://github.com/xiidoz/netnou/issues/26)) ([a97d2ac](https://github.com/xiidoz/netnou/commit/a97d2acabb1728ac3100560f91e09db18fe49be6))
* **page:** keep the way back to a line in view ([#29](https://github.com/xiidoz/netnou/issues/29)) ([a80593c](https://github.com/xiidoz/netnou/commit/a80593cb7f4663aecf8c9d61894072c50a4c3814))
* **page:** take the buttons' icons from Material Design Icons ([#28](https://github.com/xiidoz/netnou/issues/28)) ([f2d936f](https://github.com/xiidoz/netnou/commit/f2d936fd8dbb2971fa3595d6453c534f8177b1a0))

## [0.2.0](https://github.com/xiidoz/netnou/compare/v0.1.0...v0.2.0)


### ⚠ BREAKING CHANGES

* **map:** Browsers now load the map from tiles.openfreemap.org instead of tile.openstreetmap.org and need WebGL 2. TILE_URL has no default any more and selects raster tiles instead of the default style; with it unset, TILE_ATTRIBUTION is shown in addition to the credits of the style. /api/area reports styleUrl next to tileUrl, one of them null. Zoom levels in the page are those of MapLibre, one less than before.

### Features

* **map:** draw the map from vector tiles with MapLibre GL JS ([#13](https://github.com/xiidoz/netnou/issues/13)) ([479e29c](https://github.com/xiidoz/netnou/commit/479e29cd13b2afc6b2c447e6e7b452f4ccf1beda)), closes [#10](https://github.com/xiidoz/netnou/issues/10)
* show the version in the page and point out a newer release ([#18](https://github.com/xiidoz/netnou/issues/18)) ([f1fce12](https://github.com/xiidoz/netnou/commit/f1fce124d16b4ed5dfa7e828ae3ed43309b68c22)), closes [#12](https://github.com/xiidoz/netnou/issues/12)


### Bug Fixes

* **page:** show on small screens that the row of filters goes on ([#20](https://github.com/xiidoz/netnou/issues/20)) ([a4fe5c9](https://github.com/xiidoz/netnou/commit/a4fe5c9880833dc2356b394bdaf4b6a088ffee82)), closes [#6](https://github.com/xiidoz/netnou/issues/6)
* **realtime:** wait for a busy feed server instead of giving up after 10 s ([#16](https://github.com/xiidoz/netnou/issues/16)) ([fb76406](https://github.com/xiidoz/netnou/commit/fb76406c1561bea922ed80cebe9feb470f3e410d)), closes [#5](https://github.com/xiidoz/netnou/issues/5)

## 0.1.0


### Features

* **docker:** publish releases as latest and the main branch as edge ([#3](https://github.com/xiidoz/netnou/issues/3)) ([1f44fbe](https://github.com/xiidoz/netnou/commit/1f44fbe33a309616a6160929fba495f6608282e7))
* initial public release ([a131275](https://github.com/xiidoz/netnou/commit/a131275e0917e1ecd3b0c6b1bfb0436389d8e220))


### Bug Fixes

* **deps:** bump node from 24-alpine to 26-alpine ([#1](https://github.com/xiidoz/netnou/issues/1)) ([bc23827](https://github.com/xiidoz/netnou/commit/bc23827b2f759d3c0b3525355acaa68912b6ce2b))
* **docker:** make compose.yaml usable without a checkout ([#4](https://github.com/xiidoz/netnou/issues/4)) ([b4c67c1](https://github.com/xiidoz/netnou/commit/b4c67c17238707aa48b3e30c895bc67d6cc13073))

## 0.0.0

Development before the first release is not recorded here.
