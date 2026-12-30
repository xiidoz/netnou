// English – the reference: every other language has exactly these keys, and
// what is not found in a language falls back to the text here.
//
// A value is a text, with {placeholders} for what the script puts in. Where the
// wording depends on a number it is an object with one text per plural form of
// the language (English: one, other; see Intl.PluralRules), chosen by {count}.
// A number of its own may have a text of its own beside them, where the
// language has a word for it ("twice an hour"): it goes before the form.
// Numbers are put in formatted for the language.
//
// test/frontend.test.js compares the languages and checks that every key is used.

export default {
  // What the page is called, in the tab of the browser and in the results of a search engine. The name of the area follows it.
  'page.title': 'Live map of public transport',
  // What it says about itself there, without and with the name of the area ({area}).
  'page.description': 'Live map of public transport: buses, trams, metro, suburban and regional trains with their current delays.',
  'page.descriptionIn': '{area}: buses, trams, metro, suburban and regional trains live on a map, with their current delays and departures.',
  // The settings, behind the gear in the title row: the language, and whether the page is light or dark.
  'settings.title': 'Settings',
  'language.label': 'Language',
  'theme.label': 'Appearance',
  // as the device has it
  'theme.auto': 'Automatic',
  'theme.light': 'Light',
  'theme.dark': 'Dark',
  // the small flag on a vehicle on the map that says how many minutes it is early or late
  'delays.label': 'Delay on the vehicles',
  'delays.number': 'Number',
  'delays.color': 'Colour',
  'delays.off': 'Off',
  // how the departures of a stop give their times: the time of day, the minutes until they leave, or both
  'times.label': 'Departure times',
  'times.time': 'Time',
  'times.minutes': 'Minutes',
  'times.both': 'Both',
  // the minutes a rider wants at a stop to change from one trip to the next (#428): what the setting is called,
  // its figure as a screen reader says it, and its − and + as said
  'change.label': 'Minutes to change',
  'change.said': { one: '{count} minute', other: '{count} minutes' },
  'change.less': '1 minute less',
  'change.more': '1 minute more',
  // under it, what these minutes are not: the walk to another stop, which the page counts beside them (#430)
  'change.hint': 'on top of any walk',
  // the pace a rider walks at from stop to stop (#430): what the setting is called, its five steps, each no more than slower
  // or faster than the usual one, its − and + as said, what a step means under it, and the step as a screen reader says it
  'pace.label': 'Walking pace',
  'pace.verySlow': 'Very slow',
  'pace.slow': 'Slow',
  'pace.normal': 'Normal',
  'pace.fast': 'Fast',
  'pace.veryFast': 'Very fast',
  'pace.less': 'Slower',
  'pace.more': 'Faster',
  'pace.speed': '{kmh} km/h · 1 km in {count} min',
  'pace.said': '{step}, {kmh} km/h',
  // the longest walk a rider wants to make to a stop, from one or between two, right below the walking pace: 5, 10, 15, 20
  // or 30 minutes, in five buttons, and below them how far that is at the pace; it holds for each walk, not for all of a
  // connection together
  'longest.label': 'Maximum walking time',
  'longest.reach': '{count} min · up to {metres} m',
  // what connections are searched with (#457): the button that opens it, what is in it, its first row, why the last kind
  // stays on, what is left out as the list says it above its connections, and the button where none are found without it
  'travel.open': 'Connection settings',
  'travel.about': 'Transport, changes, walks',
  'travel.modes': 'Modes of transport',
  'travel.least': 'At least one has to stay selected.',
  'travel.without': 'Without: {modes}',
  'travel.all': 'Search with all modes of transport',
  // the time of day at the top of the board of a stop, which a screen with a clock of its own can do without
  'clock.label': 'Clock on the board',
  'clock.on': 'Show',
  'clock.off': 'Hide',

  'map.label': 'Map with the current positions of the vehicles',
  // read with the map when it has the keyboard focus (its description): what its keys do
  'map.keys': 'Arrow keys move the map, + and − zoom, Enter opens what is under the crosshair.',
  // and then, where the map can be turned ("it" is the map)
  'map.keysShift': 'Shift with the left or right arrow key turns it.',
  'map.skip': 'To the map',
  'map.keysMove': 'move map',
  'map.keysTurn': 'turn',
  'map.keysZoom': 'zoom',
  'map.keyEnter': 'Enter',
  'map.keysOpen': 'open',
  // said for a screen reader when the crosshair has rested on a stop for a moment (a vehicle is named as on its line)
  'map.aimStop': 'Stop {name}',
  // said, and shown beside the crosshair for a moment, when Enter finds nothing under it
  'map.nothing': 'Nothing here to open.',
  'map.zoomIn': 'Zoom in',
  'map.zoomOut': 'Zoom out',
  // the button that folds the credits in the corner of the map away, on narrow screens
  'map.credits': 'Show or hide the credits',
  // the button above the zoom buttons: it shows where the visitor is, and has the map follow them
  'map.locate': 'Show my location',
  // what the same button does once the map is on the visitor, on a phone: it has the map turn with them, so that what is
  // ahead of them is up, and go on doing so; not "in my direction", which might be the way to them
  'map.facing': 'Turn the map as I turn',
  // shown beside it for a moment as the map begins to turn along; short
  'map.facingOn': 'The map turns with you',
  // the button with the compass needle, there only while the map is turned: it turns it back, so that north is up
  'map.north': 'Turn the map north',
  // the card at the edge of the map that points to the vehicle of the open trip, or to the open stop, while it is out of view,
  // and brings the map back to it: what a screen reader hears and a mouse shows. {name}: the line as a rider says it
  // ("bus 84", "U1"), or the name of the stop; the card shows the same words.
  'map.pointer': 'Jump to {name}',
  'map.fullscreen': 'Full screen',
  'map.fullscreenExit': 'Leave full screen',
  // on the marker next to the version in the credits; it leads to the release notes
  'update.available': 'Version {version} is available: release notes',
  'map.unsupported': 'This browser cannot draw the map. It needs WebGL 2, which is switched off or not available here.',
  // followed by the names of those who publish the data (NETNOU_DATA_ATTRIBUTION of the server)
  'attribution.data': 'Timetable and realtime data, processed:',

  // Until the first answer, in the line of the card that then says how many vehicles are under way (line.vehicles).
  'status.connecting': 'Connecting …',
  // The card says nothing of its connection or delays while all is well; these begin a band of their own when not.
  // Without realtime data, once it is clear that there is none:
  'status.outage': 'No delay data right now, all by timetable',
  'status.noTimetable': 'No timetable data',
  'status.noConnection': 'Offline right now',

  // While the server has no timetable yet: what it is doing, by the state and step it reports.
  'loading.starting': 'The server is starting …',
  'loading.download': 'The server is downloading the timetable data …',
  'loading.import': 'The server is processing the timetable data …',
  'loading.routes': 'The server is working out the routes of the lines …',
  'loading.timetable': 'The timetable data is being loaded …',
  'loading.error': 'The timetable data could not be loaded.',

  // Why the visitor's location is not shown after all; these go away by themselves.
  'locate.denied': 'This page may not see your location. The settings of the browser or of the device can change that.',
  'locate.failed': 'Your location could not be found.',
  // (an iPhone has asked whether the page may use its compass, and the visitor said no)
  'locate.noCompass': 'This page is not allowed to see which way the device points.',
  'locate.outside': 'Your location is outside the area of this map.',

  // The search for stops and lines, in the card with the filters. The label is also what the empty field says.
  'search.label': 'Search for a town, a stop or a line',
  // the button with the lens that opens the search on a narrow screen, and the one that shuts it again
  'search.open': 'Search',
  'search.close': 'Close the search',
  'search.results': 'Towns, stops and lines found',
  // the headings in the list of what was found, where it is both
  'search.towns': 'Towns',
  'search.lines': 'Lines',
  'search.stops': 'Stops',
  'search.nearby': 'Nearby',
  'search.favourite': 'Favourite',
  'search.none': 'No town, stop or line of that name.',
  'search.loading': 'Loading stops and lines …',
  'search.failed': 'Stops and lines could not be loaded.',
  // the field where a stop alone is searched for: one for a board, or to go to (#430)
  'search.stop': 'Search for a stop',

  'modes.label': 'Show or hide modes of transport',
  // U-Bahn and S-Bahn are what the signs say
  'mode.subway': 'U-Bahn',
  'mode.tram': 'Tram',
  'mode.bus': 'Bus',
  'mode.suburban': 'S-Bahn',
  'mode.regional': 'Regional train',
  'mode.longdistance': 'Long-distance train',
  'mode.ferry': 'Ferry',
  'mode.cable': 'Cable car & monorail',
  'mode.other': 'Other',
  'mode.coach': 'Long-distance bus',
  // (short, before the name in a badge where a stop has the name in two kinds: "Tram 4", "Bus 4")
  'badge.kind.subway': 'U',
  'badge.kind.tram': 'Tram',
  'badge.kind.bus': 'Bus',
  'badge.kind.suburban': 'S',
  'badge.kind.regional': 'Train',
  'badge.kind.longdistance': 'Intercity',
  'badge.kind.coach': 'Coach',
  'badge.kind.ferry': 'Ferry',
  'badge.kind.cable': 'Cable',
  'badge.kind.other': 'Line',

  // a bus the timetable data gives as a tram or a U-Bahn, shown as a bus from the tracks at its stops (#358): the
  // name of the (i) behind its kind, and the first line of what it opens
  'kind.listed.tram': 'A tram in the timetable data',
  'kind.listed.subway': 'A U-Bahn in the timetable data',
  'kind.listed.both': 'A tram or U-Bahn in the timetable data',
  'kind.listedPartly.tram': 'Partly a tram in the timetable data',
  'kind.listedPartly.subway': 'Partly a U-Bahn in the timetable data',
  'kind.listedPartly.both': 'Partly a tram or U-Bahn in the timetable data',
  'kind.why': 'Why a bus?',
  'kind.because': 'Some buses are listed as a tram or U-Bahn in the timetable data. Where fewer than 6 in 10 of their stops are at tracks, the map shows them as buses.',
  'kind.partly': 'On this line, that holds for some of its trips.',


  // the button with the eye next to the settings: it takes the controls of the page away, and brings them back
  'display.wall': 'As a wall screen',
  'controls.fold': 'Fold or unfold the controls',
  'display.leave': 'Show the controls',

  'delay.early': 'early',
  'delay.onTime': 'on time',
  'delay.from': 'from {minutes} min',
  // {delay} is a signed number of minutes such as +3
  'delay.minutes': '{delay} min',
  'delay.none': 'timetable only',

  // the operator's own links at the foot of the card: who runs the instance, how it treats personal data and the like
  'links.label': 'About this service',

  // The line at the foot of the card: what everybody should know about the markers …
  'about.fact': 'Positions are calculated, not tracked by GPS.',
  // … and, on the button after it and as the heading of the dialog it opens, the way to how the page comes by them.
  'about.title': 'How it works',
  'about.positions': 'Positions',
  'about.positionsText': 'No vehicle reports its position to this map. Each one is drawn where the timetable says it should be right now, moved by the delay reported for it. So a vehicle can be somewhat ahead of or behind its marker. Vehicles without a reported delay carry a question mark and run by the timetable here. Their departures show a question mark instead of the delay.',
  'about.routes': 'Routes',
  'about.routesText': 'The route between two stops is computed too: the shortest plausible way along the roads and tracks of OpenStreetMap, not the official one of the operator. Between stops close to each other it is almost always the same. Where it differs, a vehicle takes another way on the map than in reality; where none is found, it moves in a straight line.',
  // Only shown where the instance has more vehicles than a zoomed-out map can show
  'about.thinned': 'Zoomed out',
  'about.thinnedText': 'Where very many vehicles are under way, the zoomed-out map shows only some of them: a phone could not draw that many at once, and loading them would take long. It shows the same share of every kind of transport, picked by chance, so a city stays much busier on the map than the country around it. A kind with only a few vehicles is shown whole, and a single vehicle far from all others always stays. Zoom in, and all of them are there.',
  'about.outside': 'Outside the area',
  // next to a sample of the grey that lies over the map there
  'about.outsideText': 'Grey: only lines that stop inside the area are shown there, on a straight line between their stops.',
  // {software} is the name of the software, as a link to where it comes from
  'about.source': 'The full details are in the open source code of {software}, the software behind this map.',
  // What a visitor can do, in the dialog after the positions (#226): what to do, then what it does and what it is good for.
  // With a mouse, the four that say "tap" say "click" (…Mouse).
  'about.use': 'What the map can do',
  'about.useVehicle': 'Tap a vehicle:',
  'about.useVehicleMouse': 'Click a vehicle:',
  'about.useVehicleText': 'its trip with every stop, time and delay, to see when it gets where.',
  'about.useStop': 'Zoom in, tap a stop:',
  'about.useStopMouse': 'Zoom in, click a stop:',
  'about.useStopText': 'its next departures with delays, to see whether you will still make it.',
  'about.useDeparture': 'Tap a departure:',
  'about.useDepartureMouse': 'Click a departure:',
  'about.useDepartureText': 'straight to its vehicle on the map, to see where it is now.',
  'about.useSearch': 'Search:',
  'about.useSearchText': 'a town, a stop or a line. A line then shows only its own vehicles.',
  'about.useFavourite': 'Tap the heart:',
  'about.useFavouriteMouse': 'Click the heart:',
  'about.useFavouriteText': 'makes a stop, a line or a connection from A to B a favourite. Favourites come first in the search, even before anything is typed.',
  'about.useBookmark': 'Tap the bookmark:',
  'about.useBookmarkMouse': 'Click the bookmark:',
  'about.useBookmarkText': 'saves a connection with its day and time. It stays at the top of the search until the end of that day.',
  // (the chips with the kinds of transport and their numbers)
  'about.useModes': 'Tap a kind of transport:',
  'about.useModesMouse': 'Click a kind of transport:',
  'about.useModesText': 'hides it or shows it again, for example to see only trains.',
  'about.useColor': 'Colour by delay:',
  'about.useColorText': 'in the settings. Every vehicle in the colour of its delay, to see at a glance where things run late.',
  'about.useShare': 'Share:',
  'about.useShareText': 'a link to a stop, a line or a trip, for example to show someone where the bus is right now.',
  'about.useBoard': 'Show as a board:',
  'about.useBoardText': 'departures in large type, for example on a screen on the wall, for up to four stops.',
  // where favourites and the rest are kept; the last two only in Safari, on an iPhone or iPad and on a Mac, with Apple's own names of what to tap (#475)
  'about.kept': 'What is saved',
  'about.keptText': 'Favourites, saved connections and settings stay in this browser. Other devices do not have them.',
  'about.keptPhone': 'Safari deletes them when you have not used this page for about a month, on older devices after only a week. On the home screen they are kept: {share}, then “Add to Home Screen”. It is best to do that right away, as favourites from Safari do not come along.',
  'about.keptShare': '“Share”',
  'about.keptShareMenu': 'in Safari’s menu “Share”',
  'about.keptMac': 'Safari deletes them when you have not used this page for about a month, on older devices after only a week. In the Dock they are kept: “File”, then “Add to Dock”. It is best to do that right away, as favourites from Safari do not come along.',
  // The one tip, once, on landing at the address of a stop, above its departures; with a mouse the second.
  'tip.departure': 'Tap a departure to see its vehicle on the map',
  'tip.departureMouse': 'Click a departure to see its vehicle on the map',
  'map.vehiclesLoad': 'Vehicles load once back online.',
  // Where the address asks for another language than the visitor's browser (#287): written in this language, offering it
  // on a page in another one. The switch does what choosing the language in the settings does; the other ends the offer.
  'offer.text': 'This page is also available in English.',
  'offer.switch': 'Switch to English',
  'offer.never': 'Don’t ask again',
  // The list of languages (#392), behind the first row of the settings: its search, the headings over the visitor's
  // languages and the others, and what it says where the search finds none; how many are left, for a screen reader.
  'languages.search': 'Search for a language',
  'languages.yours': 'Your languages',
  'languages.more': 'More languages',
  'languages.none': 'Not in the list.',
  'languages.count': { one: '{count} language', other: '{count} languages' },
  // on the row of a language chosen without a connection, and in the bubble below
  'languages.offline': 'Offline right now',
  // under the language in use where the browser keeps nothing a page stores (all its site data blocked)
  'languages.notKept': 'Not kept in this browser',
  // After a language was chosen that the browser asks for none like: the bubble with the way back, written in the
  // language it leads back to. {language} is a language's name in that language as the browser gives it ("Greek",
  // "grec", "Griechisch"): build the sentence so that the name needs no ending of its own.
  'languages.now': 'This page is now in {language}.',
  'languages.back': 'Back to {language}',

  'panel.label': 'Details',
  'panel.close': 'Close',
  'panel.back': 'Back to {name}',
  // on the bar at the top of the details where they are a sheet from the bottom: a tap makes it one step higher, and lower again from the highest
  'panel.resize': 'Make the details larger or smaller',
  'panel.loading': 'Loading …',
  'panel.noData': 'There is no data on this right now.',
  // in place of details that did not load for want of a connection, with panel.retry below it: the page tries again by itself as well
  'panel.loadFailed': 'Offline right now – loads once back online.',
  // the first note under the name of a stop, a trip or a line while their answers do not come: how old what they show is,
  // the time of their last answer ("as of"), whether or not the page saw the connection go
  'panel.offline': 'As of {time} · offline',
  // panel.offline a while after the last answer, once the delays the details show are grey: the last ones known, for as
  // long as the connection stays away
  'panel.offlineStale': 'As of {time} · offline · delays not current',
  // in place of panel.offline where the page shows what it held at a start without a connection and has not yet asked
  // the server itself: whether there is a connection is not known yet
  'panel.connecting': 'As of {time} · connecting …',
  // panel.connecting where the delays the details hold are over 2 minutes old: grey, as with panel.offlineStale
  'panel.connectingStale': 'As of {time} · connecting … · delays not current',
  // {time} of the notes above where what is shown is of another day than today (#375): of yesterday, …
  'when.yesterday': 'yesterday, {time}',
  // … of the six days before, {day} its weekday in full ("Monday"), …
  'when.weekday': '{day}, {time}',
  // … and earlier, {date} its day and month in words, in the order of the visitor's region ("November 9", "9 November")
  'when.date': '{date}, {time}',
  'panel.retry': 'Try again',
  'panel.share': 'Share',
  'panel.copied': 'Address copied',
  // the first lines of what a phone shares of a connection (#477): {when} its day, time and delay, "Wed 30 Dec, 11:05 +2", of a vehicle at the {stop}
  'share.leaves': 'Departure {when} {stop}',
  'share.arrives': 'Arrival {when} {stop}',
  'panel.favourite': 'Add to favourites',
  'panel.unfavourite': 'Remove from favourites',
  'panel.favourited': 'Favourited: at the top of the search',
  // the button that enlarges the details of a stop into a board of its departures, and the one that makes the board the details again
  'panel.enlarge': 'Enlarge',
  // a board of several stops (#163): the button at its foot that adds a stop as a block of its own, and what the search says while it adds one
  'board.another': 'Another stop',
  'board.addTitle': 'Add to the board',
  // the button at the heading of a block that adds a stop to its list (heard, not seen), and what the search says while it does
  'board.own': 'As a list of its own',
  'board.mergeTitle': 'Show together with {stop}',
  // the minus after the name of a stop on a board of several (heard, not seen)
  'board.remove': 'Take {stop} off the board',
  // under each departure of a list of several stops: the stop it leaves from
  'board.from': 'from {stop}',
  // beside it, how long the walk to that stop is from the one whose list it is (#430), and spoken, in words
  'walk.minutes': '{count} min walk',
  'walk.said': { one: '{count} minute\'s walk', other: '{count} minutes\' walk' },
  // how long a walk is, after its minutes: "7 min walk · 510 m"
  'walk.metres': '{metres} m',
  'board.lines': 'Lines',
  // in place of a stop of the board the timetable does not have
  'board.gone': '{stop} is not in the timetable.',

  'trip.realtime': 'with delay data',
  'trip.scheduleOnly': 'timetable only',
  'trip.next': 'next stop',
  // {source} is the operator the delay data of the trip comes from (not who caused the delay)
  'trip.source': 'Delay data from {source}',
  'trip.cancelled': 'Trip cancelled',

  // The notes of the operator about a trip or a stop, in the head of the details. Past the first few, a button
  // names the rest by their number and opens them; it is also the heading of the dialog they open in.
  'notes.more': { one: '{count} more notice', other: '{count} more notices' },
  // the heading of the dialog for a single note that has no headline of its own
  'notes.title': 'Notice',
  // what a screen reader says for the sign of a note that warns, of the reason for a delay for example
  'notes.warning': 'Warning',
  // the same where the sign stands alone, in a list of departures: {text} is what the warning says
  'notes.warningOf': 'Warning: {text}',

  // The view of a line (#256): how many of its vehicles are under way, or that there is none, both behind the name of
  // who runs it ("VAG · 3 vehicles under way"); and its stops in one direction with its vehicles along them; where it
  // goes two ways, a switch between them after "to", each named by its destination. {destination} is where a vehicle
  // goes, for a screen reader. Below a station: that some of its trips start or end there.
  'line.vehicles': { one: '{count} vehicle under way', other: '{count} vehicles under way' },
  'line.noVehicle': 'no vehicle under way right now',
  'line.to': 'to {destination}',
  'line.toward': 'to',
  // what a screen reader calls the switch
  'line.ways': 'Direction',
  'line.starts': 'Some trips start here',
  'line.ends': 'Some trips end here',
  'line.turns': 'Some trips start and end here',
  // the name of the badge at the top of a trip, which leads to its line
  'line.open': 'To line {line}',

  // what the timetable says beyond the minute (#289): "At least every 4 min until 7 PM · last trip 12:58 AM"
  'facts.every': 'every {count} min',
  'facts.atMost': 'at least every {count} min',
  'facts.hourly': 'hourly',
  'facts.everyHours': 'every {count} h',
  'facts.perHour': { one: 'once an hour', 2: 'twice an hour', other: '{count} times an hour' },
  'facts.perHourRange': '{few} to {many} times an hour',
  'facts.perHourAtMost': { one: 'at most once an hour', 2: 'at most twice an hour', other: 'at most {count} times an hour' },
  'facts.none': 'no trips',
  'facts.fromStop': 'From {stop}: {said}',
  'facts.timetableFrom': 'from {stop}',
  'facts.todayMark': 'today',
  'facts.linesToday': { one: '{count} line runs today', other: '{count} lines run today' },
  'facts.linesOfToday': { one: '{count} of {all} lines runs today', other: '{count} of {all} lines run today' },
  // with the stops close by, which a stop opened from a trip lists too (#428)
  'facts.linesNearby': { one: '{count} line runs here and nearby today', other: '{count} lines run here and nearby today' },
  'facts.stopToday': '{lines}, from {first} to {last}',
  // (a stop that something leaves at any hour of the day and the night, #436)
  'facts.stopAllDay': '{lines}, around the clock',
  'facts.until': '{often} until {until}',
  'facts.first': 'first trip {time}',
  'facts.last': 'last trip {time}',
  'facts.overToday': 'No more trips today',
  'facts.noneToday': 'No trips today',
  'facts.stopNone': 'No departures today',
  'facts.timetable': 'Timetable for the next 7 days',
  'facts.trips': { one: '{count} trip', other: '{count} trips' },
  'facts.tripsRange': '{few} to {many} trips',
  'facts.noTrips': 'no trips',
  'facts.during': '{hours} {often}',
  'facts.endToEnd': '{count} min from end to end',
  'facts.stops': { one: '{count} stop', other: '{count} stops' },
  'facts.through': 'Through {towns}',
  'facts.throughMany': 'Through {count} towns from {from} to {to}',
  'facts.towns': 'Its lines go to {towns}.',
  'facts.townsMore': 'Its lines go to {towns} and {count} more towns.',
  'facts.townsOne': 'Its lines stay within {town}.',

  'stop.platform': 'Plat. {platform}',
  'stop.skipped': 'skipped',
  // (the stop a trip or a line was opened from, with the ring of a chosen stop: what a screen reader hears of it)
  'stop.chosen': 'selected',

  // what a stop on a screen on a wall shows, which has nothing to choose
  'departures.title': 'Departures',
  // the switch below the name of a stop (#255): its departures in the order they leave, and every line that leaves there
  // with when it next leaves each way; the label is what a screen reader calls the switch
  'view.label': 'View',
  'view.departures': 'Next departures',
  'view.lines': 'All lines',
  // in the list of all lines, a way with no departure in the next 24 hours: in short where the time stands, and in full
  // under a mouse and for a screen reader
  'lines.later': 'not in 24 h',
  'lines.laterLong': 'Not in the next 24 hours',
  // the chip beside the switch that opens the sheet to choose which lines the departures are of, while all are shown
  'choice.filter': 'Filter',
  // the button in that sheet that shows all of them again
  'choice.all': 'All directions',
  'choice.only': 'Only',
  'choice.several': 'Only {count} directions',
  'choice.clear': 'Show all directions',
  'choice.title': 'Which departures?',
  'choice.hint': 'Tap directions to show only those.',
  'choice.via': '{to} via {stop}',
  'choice.direction': '{line} to {to}',
  'departures.none': 'No departures in the next 24 hours.',
  // after the last departure the page holds while the connection is lost, or alone where all have left: it holds only those of its last answer
  'departures.whenBack': 'More departures once back online.',
  'departures.cancelled': 'cancelled',
  // how long until a departure leaves: under a minute, and in whole minutes
  'departures.now': 'now',
  'departures.planned': 'planned {time}',
  // For a screen reader, where a departure has the question mark of no delay reported.
  'departures.noDelay': 'no delay reported',
  'departures.minutes': '{count} min',
  // the line in a list of departures where the next day begins
  'departures.tomorrow': 'tomorrow',
  // A stop opened from a trip that has not arrived there yet lists what leaves after the trip arrives (#428). Its first
  // row is the arrival: "Arrival", and on the right the minutes a rider wants at a stop to change (a button to set
  // them: "at least 2 min" over "to change"), and a cross that shows the departures from now.
  'arrival.title': 'Arrival',
  'arrival.least': 'at least {count} min',
  // The texts on the right of a departure (from here to "on arrival") stand in a column as wide as its longest line, and
  // the destinations have the rest: one longer than about 13 letters in the first line, or 16 beneath, has a \n where it is
  // to break ("seulement\n2 min" in French). Elsewhere on the page that is a space.
  // under the minutes of each departure, and of the button: what they are
  'arrival.change': 'to change',
  // fewer minutes than the rider set
  'arrival.short': 'only {count} min',
  // a departure the trip misses, by how many minutes, or that leaves in the minute the trip arrives
  'arrival.missed': 'missed',
  'arrival.by': 'by {count} min',
  'arrival.onArrival': 'on arrival',
  'arrival.none': 'No departures in the 24 hours after arriving.',
  // for a screen reader: the minutes of a departure, and the first row and its buttons
  'arrival.said': { one: '{count} minute to change', other: '{count} minutes to change' },
  'arrival.shortSaid': { one: 'only {count} minute to change', other: 'only {count} minutes to change' },
  'arrival.missedSaid': { one: 'missed by {count} minute', other: 'missed by {count} minutes' },
  'arrival.missedOnArrival': 'missed, leaves on arrival',
  'arrival.rowSaid': '{line} arrives here at {time}. Departures from then.',
  'arrival.leastSaid': { one: 'At least {count} minute to change, change it', other: 'At least {count} minutes to change, change it' },
  'arrival.fromNow': 'Show departures from now',
  // the two buttons at the foot of the details of a stop: the connections to it and from it, short (at most about 14 letters), as its name is in the heading; and in small print below both, what they are
  'where.to': 'To this stop',
  'where.from': 'From this stop',
  'where.what': 'Connections',
  // what the second of them asks, and what its field is called for a screen reader
  'where.title': 'Where to?',
  'where.mode': 'Where to from {stop}?',
  // where the search for that stop finds none: "other", as the stop one starts from and those around it are left out
  'where.none': 'No other stop of that name.',
  'start.title': 'To {stop}, from where?',
  'place.mine': 'My location',
  'place.vague': 'Your location is only roughly known.',
  'place.none': 'No stop within a {count} min walk.',
  // (above the connections from where they are, where even the nearest stop is a longer walk than the maximum they have set)
  'place.farther': 'The nearest stop is a {count} min walk away.',
  // (where the nearest one has no connections to there)
  'place.beyond': 'The nearest stop with connections is a {count} min walk away.',
  // The connections from a stop to another (#430). The heading of their list, and the way back to it
  'journeys.to': 'To {stop}',
  'journeys.startSaid': 'Start: {stop}, change',
  'journeys.goalSaid': 'Destination: {stop}, change',
  'journeys.swap': 'Swap start and destination',
  // under the heading, after the stop they start from and the minutes to change: the longest walk; and what a screen reader hears of it as the link it is ({what} longest.label with its minutes)
  'journeys.longest': 'max. {count} min walk',
  'journeys.change': '{what}, change it',
  // how long a connection takes, from an hour on, and the hours as spoken
  'journeys.hours': '{hours} h',
  'journeys.hoursMinutes': '{hours} h {minutes} min',
  'journeys.hoursSaid': { one: '{count} hour', other: '{count} hours' },
  // how often one changes on the way
  'journeys.changes': { 0: 'direct', one: '{count} change', other: '{count} changes' },
  // on the right of a connection, how long until it leaves (in this list alone: other minutes stand beside it), and spoken
  'journeys.in': 'in {count} min',
  'journeys.inSaid': { one: 'in {count} minute', other: 'in {count} minutes' },
  'journeys.go': 'leave in {count} min',
  'journeys.goNow': 'leave now',
  'journeys.goSaid': { one: 'leave in {count} minute', other: 'leave in {count} minutes' },
  'journeys.tight': 'tight',
  // spoken: between the steps of the way, a ride that is late or early, and the sign of a ride that can only be caught because it is late
  'journeys.then': 'then',
  'journeys.lateSaid': { one: '{line} running {count} minute late', other: '{line} running {count} minutes late' },
  'journeys.earlySaid': { one: '{line} running {count} minute early', other: '{line} running {count} minutes early' },
  'journeys.onlyLate': 'you only make it because of the delay',
  // spoken: a whole connection. {way} is its steps, {when} "in 4 minutes" or "now"
  'journeys.rowSaid': '{way}. Leaves {dep}, arrives {arr}, {duration}, {changes}. {when}.',
  // at the end of the list, the next connections
  'journeys.later': 'Later connections',
  // in place of the list: none found, with a button to look for another stop
  'journeys.none': 'No connections to {stop} found in the next 24 hours.',
  'journeys.other': 'Another destination',
  // in place of the list: the server has too many questions for connections just now, and that the page asks again by itself, as long as it does
  'journeys.busy': 'Lots of people are searching right now.',
  'journeys.again': 'Trying again shortly …',
  // in place of journeys.later while the connection is lost
  'journeys.whenBack': 'More connections once back online.',
  // When a list of connections is to leave (#470): the row below start and destination, which opens a window to choose it in. Day and time are in bold; {day} is departures.tomorrow or a date as "Wed, 30 Dec", without one the time is today's
  'leave.now': 'Leave now',
  'leave.at': 'Leave at {time}',
  'leave.dayAt': 'Leave {day} at {time}',
  // or by when it is to be there, the same with another word
  'leave.arrive': 'Arrive by {time}',
  'leave.arriveDay': 'Arrive {day} by {time}',
  // or the last connections of a night: {night} is one of the two below it, in bold; {from} and {to} are weekdays as "Fri" and "Sat", {from} with its date where that is more than a week off, "Fri, 8 Jan". Also alone, as the field where one chooses the night
  'leave.last': 'Last connection {night}',
  'leave.tonight': 'tonight',
  'leave.night': 'night {from} to {to}',
  // on the button beside it that goes back to now, where a screen reader hears leave.now: that has to have this word in it
  'leave.toNow': 'Now',
  // the window: its title; the choice beside leave.now, leave.at without the time; the two fields below it; and the button that closes it
  'leave.when': 'When?',
  'leave.atKind': 'Leave at',
  // the other two choices, leave.arrive and leave.last by themselves
  'leave.arriveKind': 'Arrive by',
  'leave.lastKind': 'Last connection',
  'leave.day': 'Day',
  'leave.time': 'Time',
  // on a touch screen, a button beside the clock the time is chosen on: for a screen reader, its sign is a keyboard
  'leave.type': 'Type the time',
  'leave.show': 'Show connections',
  // why a day of the calendar cannot be chosen, on a tap on it: it is after the last one of the timetable, {day}, "Mon 25 Jan", or before today
  'leave.until': 'The timetable currently ends on {day}.',
  'leave.dayOver': 'This day is over.',
  'leave.none': 'No connections to {stop} found for this time.',
  // above a list for another time, a link that puts the ones before it there, as journeys.later below it
  'leave.earlier': 'Earlier connections',
  // under the last connection that is there in time: those after it are not; and above a list where none is
  'leave.laterArrive': 'Later ones arrive after {time}',
  'leave.tooLate': 'Nothing gets there by {time}. The next ones:',
  // under the last connection of a night: when the next one leaves; and above a list where there is no last one
  'leave.nothingUntil': 'Then nothing until {time}',
  'leave.allNight': 'Connections run all night, so there is no last one.',
  // above the list from now that takes the place of the last connections, once the night is over or the last one has left
  'leave.lastGone': 'The last one has left. Connections from now:',
  // in the row of a connection, and in an open one below its minutes to change (connection.change): the next ride is one not to be missed. {what} is one of those below, in bold: what one is left with then, that evening or night, in the afternoon, or when one is there
  'missed.if': 'If you miss the change, {what}',
  'missed.tonight': 'nothing more tonight',
  'missed.today': 'nothing more today',
  'missed.arrival': 'you are not there before {time}',
  // above the list from now that takes its place once the time is over. {time} is when.*, "yesterday, 18:00", where it was on another day
  'leave.over': '{time} has passed. Connections from now:',
  // an open connection (#430): the minutes left at a stop where one changes, and after a walk to it
  'connection.change': '{count} min to change',
  'connection.then': 'then {count} min to change',
  // under a ride one only catches because it is late: no article before {line}, "S1" or "bus 10"
  'connection.lateWhy': 'You only make it because {line} is running {count} min late',
  // in place of the minutes to change, where the next ride leaves before one is there
  'connection.missed': 'Connection missed',
  // what a screen reader hears of the way back to the list, which shows "To Erlangen"
  'connection.back': 'Back to the connections to {stop}',
  // a shared connection opened after it has run, the button below it, and the list opened in its place once its trips are gone
  'connection.ran': 'This connection has already left.',
  'connection.fromNow': 'Show connections from now',
  'connection.gone': 'The connection at {time} has already left.',
  // a connection kept with the bookmark of its details (#476): its button, and what a note under it says for a moment, as panel.favourited does
  'saved.save': 'Save connection',
  'saved.remove': 'Remove from saved',
  'saved.saved': 'Saved: at the top of the search',
  // the connections kept, as a row at the top of the search and the heading of their list; and the next of them in that row: {when} is "Today 09:34"
  'saved.title': 'Saved connections',
  'saved.next': '{when} to {stop}',
  // what a kept one says for itself in the list: it has run; or a new timetable does not have it
  'saved.left': 'Already left',
  'saved.gone': 'No longer in the timetable',
  // spoken: the bookmark at a kept connection in the list it was found in
  'saved.mark': 'Saved',

  // the page of an address of a stop or a line (#37), for search engines and previews
  'address.stopTitle': '{stop} departures live',
  'address.stopWithTown': '{stop}, {town}',
  'address.stopInTown': '{stop} in {town}',
  'address.stopDescription': 'Departures at {stop} in real time: {lines}, live on the map.',
  'address.stopDescriptionNone': 'Departures at {stop} in real time, live on the map.',
  'address.more': '{lines}, plus {kinds}',
  'address.lineTitle': '{line} {route} live',
    // (#289: "U1: on working days at least every 7 minutes from 5:00 to 20:00, trips between 4:43 and 0:58. 27 stops in Nürnberg and Fürth, live on the map.")
  'address.lineDescribed': '{line}: {days} {often}, trips between {first} and {last}. {stops}{towns}, live on the map.',
  'address.lineCounted': '{line}: {days} {trips} each way between {first} and {last}. {stops}{towns}, live on the map.',
  'address.lineCountedAt': '{line}: {days} {trips} each way at {first}. {stops}{towns}, live on the map.',
  'address.lineDescription': '{line}: {stops}{towns}, live on the map, every trip with its delay.',
  'address.workingDays': 'on working days',
  'address.workingDaysExcept': 'on working days except {days},',
  'address.someWorkingDays': 'on some working days',
  'address.dates': '{from} to {to}',
  'address.oftenHours': '{often} from {from}:00 to {to}:00',
  'address.every': 'every {count} minutes',
  'address.atMost': 'at least every {count} minutes',
  'address.hourly': 'hourly',
  'address.everyHours': 'every {count} hours',
  'address.trips': { one: '{count} trip', other: '{count} trips' },
  'address.tripsRange': '{few} to {many} trips',
  'address.stops': { one: '{count} stop', other: '{count} stops' },
  'address.townsIn': ' in {towns}',
  'address.townsFromTo': ' from {from} to {to}',
  'address.stopGone': 'This stop is not in the timetable.',
  'address.lineGone': 'This line is not in the timetable.',
  // a trip (#178): its line and where it goes, where and when it starts (the time and the day as the language writes them)
  'address.tripTitle': '{line} to {to} live',
  'address.tripDescription': '{line} to {to}, from {from} at {time} on {day}: live on the map, with its delay at every stop.',
  // the title of the page of the connections between two stops (#430)
  'address.journeysTitle': 'Connections from {from} to {to}',
  // the title of the page of one connection (#430): {times} its day and when it leaves and arrives, "Wed 30 Dec, 13:41 – 14:15"
  'address.connectionTitle': '{times} from {from} to {to}',
  'address.tripGone': 'This trip is not in the timetable.',
  'address.gone': 'This page does not exist.',
  // (the kinds of transport within a sentence)
  'address.kind.subway': 'U-Bahn',
  'address.kind.tram': 'tram',
  'address.kind.bus': 'bus',
  'address.kind.suburban': 'S-Bahn',
  'address.kind.regional': 'regional train',
  'address.kind.longdistance': 'long-distance train',
  'address.kind.coach': 'long-distance bus',
  'address.kind.ferry': 'ferry',
  'address.kind.cable': 'cable car and monorail',
  'address.kind.other': 'line',
};
