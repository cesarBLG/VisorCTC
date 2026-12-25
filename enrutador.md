Enrutador is a CTC tool that automatically executes routes for the trains, signal by signal, according to their timetable, the stations' rules and the topology. It gets train numbers from the numerador, which must be active. By default enrutador is active if possible (i.e. numerador is also active and there is something to route).

For each "zona", the enrutador can be activated or deactivated from the client. When it's activated, there's a second green bar below the "numerador" one.

In the client, the number of a train the enrutador takes care of is shown in orange instead of red:
- On the line toward a station of the stop records, after leaving the previous station, once its record there gives routes from the entry signal it reaches next, even before it enters that signal's proximity.
- At a signal of a station (for example the exit of its platform), once its record gives routes from that signal, even before its departure time.

In both cases the enrutador must be active in the zona of one of those routes. A train with no record, or ending at that station, stays red. On the line, the train's direction on its CV gives the entry signal it is heading to. If its direction is unknown, it is the station it didn't go through last.

The database is in JSON format.

# Model

The basic element is the **stop record**: how a train goes through a station. It holds:
- `Desde`: the station it comes from, or the track it arrives by.
- `Hacia`: the station it goes to, or the track it leaves by.

`Desde` and `Hacia` name a station (`"CL"`), or one inter-station track to a station next to it, written as the station's block for it is named, the same as route destinations (`"CL2"`: track 2 to CL, as in `I HM S1/1 CL2`):
- `Desde: "CL2"` only takes the trains whose last block was that track. `Desde: "CL"` takes trains from either track.
- `Hacia: "CL1"` only leaves by that track. `Hacia: "CL"` (the default) leaves by the normal track first (the block's `SentidoPreferente` equals the direction of travel), else by the other one.
- A name that is neither a station nor a block of the station is warned about at load.
- `Vías`: the platforms it may use, by priority.
- Whether it stops there: in the timetable, its departure time (`Salida`); in a station rule, the seconds of its stop (`Parada`).

The same record type drives every signal of the station the train meets:
- **Before its platform**, a stopping train is routed onto one of the listed platforms. A train that passes is routed out toward `Hacia`, over one of the listed platforms.
- **Past its platform**, the train is routed out toward `Hacia`. At the exit of the platform where a train stops, nothing is requested until it may leave.

Routing works signal by signal. A train is *at* a signal when it occupies the CV just behind it (going toward it), or when that CV is reserved for it (the route up to the signal is set for it). So when an entry route `E → A` is set, the train counts as being at `A`, and `A` requests the next route of the chain. Routes are requested starting from the one closest to the train. Each signal decides from the stop record and the topology alone: nothing is carried from one signal to the next, because the field (occupations and reservations) already shows where the train is and what is set for it.

- A signal entering the station from a block counts trains with the reservation only once they are in its proximity (from its `InicioProximidad` to the CV behind it). Otherwise a block reservation would make it count trains far away.
- **Per-signal settings** (`Estaciones.<dep>.Señales.<signal>`), to request a route earlier or later than this:
  ```json
  "HM": { "Señales": {
    "E1": { "Proximidad": ["BS:CV100", "CV120"] },
    "S1/1": { "Retardo": 45 }
  } }
  ```
  - `Proximidad`: the CVs where the train counts as being at the signal. They replace the derived proximity, for any signal. Another station's CVs are written `DEP:CV`. The CV behind the signal always counts, and that CV must still be occupied or reserved for the train. To request in advance, list CVs further back, for example the exit of the previous station (it only works once the route into the block is set, because that is what reserves the CV behind). To request late, list only the last CVs: `[]` leaves just the CV behind. An exit signal with a `Proximidad` no longer counts a passing train when its entry route is set, but only when the train reaches one of the listed CVs.
  - `Retardo`: seconds the train waits at the signal before requesting, so the dispatcher can set the route first. Requesting only starts after that, with its conditions on top. If the dispatcher sets a route from the signal in the meantime, the train is no longer at it and nothing is requested. While the train waits, it doesn't hold the destination against other trains.
  - Unknown signals, CVs or settings are warned about at load.
- A train that already has a route from the signal is no longer at it. That route may have been set by the enrutador, by the operator, or be a through route set by hand that passes the signal. If that route is cancelled, the train is at the signal again and the route is requested again. So the enrutador sticks to whatever chain is already set, and never cancels routes.

# Sources of stop records

## Timetable (per train)

Inline in `Trenes`, or in its own file named by `Horario` (`{ "Trenes": {...} }`). The file is reloaded when it changes, and the trains waiting for a route take their plan again. Each train lists its stations in order:

```json
"Trenes": {
  "T18002": [
    { "Estación": "GZ", "Salida": "08:10", "Vías": ["1"] },
    { "Estación": "BS" },
    { "Estación": "HM", "Llegada": "08:22", "Salida": "08:23", "Vías": ["2", "3"] },
    { "Estación": "CL" }
  ]
}
```

- `Desde` and `Hacia` are the previous and next stations, unless given.
- A train **stops** at a station that has `Salida` (`HH:MM[:SS]`), and its exit route is requested once it has arrived and that time is 30 seconds away, however short its stop. Otherwise it passes through. `Llegada` is informative: nothing waits for it. `Parada` is not used in the timetable (it is warned about and ignored).
- A train **ends** at its last station, unless that entry gives `Hacia`. Past its platform there, nothing is requested.
- The listed stations are visited in order: the entry used at a station is the next one the train hasn't gone through yet. A station it passes (without `Salida`) may be missing from the stations it went through (for example, where the numerador lost it), but one it stops at may not. A train placed halfway (spawned at a station) starts from the first listed station it is at. A station may be listed twice, for example the start and end of a circular line, or a station passed on the way and stopped at on the way back.
- A train with a timetable reaching a station not listed in it, or listed only later, passes through toward its next listed station. That station's rule, if any, gives the platforms and stop. This covers bifurcations left out of the timetable.
- **Way between stations**: toward a station not next to it, the train takes the way through fewest stations. Where there is more than one way (for example PS to ES, by Filella or by Santa Ana), list the stations it passes, without `Salida`. Loading the timetable warns about each pair of consecutive stations joined by more than one way, with the way assumed. A listed station it passes without `Vías` takes them from its station rule (for example the direct pass of a generated rule) if that rule leads to the same next station.
- A renumbered train keeps the tracking of its old number (where it comes from), but a number in the timetable starts its own list of stations gone through.
- `ERTMS: true`: the train uses the ERTMS routes (`ER…`). Otherwise only the conventional ones (`I`, `A…`).
- `Condiciones`: conditions for the train to leave the station (see *Conditions*), for example waiting for a crossing.
- Timetable train numbers are the numerador's.

## Station rules (fallback)

These are for trains without an entry in the timetable, in `Estaciones.<dep>.Reglas`. The first rule that matches the train number (`Tren` regex, the whole number), its direction (`Sentido`) and the station it comes from (`Desde`) gives the record. A rule has the same fields as a timetable entry but no times: `Hacia`, `Vías`, `Parada`, `ERTMS`, `Condiciones`, plus `Termina: true` for trains ending there. Without `Hacia`, any exit in the train's direction is valid.

```json
"Estaciones": {
  "HM": {
    "Vías": { "1": "CV1", "2": "CV2" },
    "Reglas": [
      { "Tren": "T18\\d\\d[02468]", "Desde": "CL", "Hacia": "BS", "Vías": ["2", "1"] },
      { "Tren": "M.*", "Vías": ["7"], "Parada": 120 },
      { "Generada": true, "Tren": "[^*].*", "Sentido": "Impar", "Desde": "BS1", "Hacia": "CL", "Vías": ["1"] }
    ]
  }
}
```

A train without a stop record at a station isn't routed there. The enrutador acts at the stations listed in `Estaciones` and at the stations in the timetable.

### Generated rules (direct passes)

TDB2ence (generar.py --enrutador, or banda.py --enrutador) writes the rules of the direct passes, which replace the interlocking's automatic FAI. They go last in each station's `Reglas`, marked `"Generada": true` (the enrutador ignores the mark), as a catch-all for every train but the unknown ones the numerador numbers with an asterisk (`"Tren": "[^*].*"`):
- One rule per direction (`Sentido`) and station the pass comes from, with the track it arrives by (`Desde`: the vía preferente for arriving trains, e.g. `"BS1"`; the station alone on a single-track line), the platform of the pass (`Vías`) and the station it leads to (`Hacia`, by its normal track).
- With `Desde`, a rule only applies to trains that arrived along the pass: not to trains arriving by the other track, nor to trains spawned or starting at the station (they have no `Desde`). Those need a timetable entry, a hand-written rule or the dispatcher.
- Passes with no platform (bifurcations) get no `Vías`.
- A pass whose entry signal has no block behind it (for example, from a siding or depot track) gets no rule, and the generator warns.

It also writes each generated station's `Andenes`: its vías with a platform in the TDB (not flagged 'disable platform') and their length. Regenerating replaces only the `Generada` rules and `Andenes` of the generated stations, and keeps the hand-written rules (placed first) and the stations' `Vías`. A pass that only leaves a platform, with no entry pass onto it (trains starting there), can't be written as a rule: the generator warns, and those trains need a timetable entry or a hand-written rule.

# Topology

The planner (planificador.js) takes everything else from the ENCEs:

- **Route graph**: the nodes are signals and route destinations (`Colateral`, `FinalVía`), and the edges are the itineraries. From the signal, it searches the paths that fulfil the record:
  - A stopping train before its platform needs a path ending on a listed platform: at its exit signal, or at a `FinalVía` for stub tracks.
  - Otherwise, a path ending at a `Colateral` toward `Hacia`, going over a listed platform (if the train hasn't passed it yet).
- **Platforms** (`Vías`): by default, the CV behind each `Salida` signal named `S<n>/<vía>`. Grouped signals such as `S2/3-5-7` are not platforms. A station's `Vías` replaces them all (`{ "vía": "CV" | ["CV", …] }`), which is needed for stub tracks and other names. A record may also name a CV directly instead of a vía.
- **Platforms of a station** (`Andenes`: `{ "vía": metres }`, the length of its platform): where a station gives them, stopping trains only stop on those tracks, even if their record lists others (warned at load). The other tracks are still used by passing trains. A station without `Andenes` has a platform on every vía. TDB2ence writes them from the Open Rails platform markers, leaving out those with the 'disable platform' flag and those shorter than 30 m (markers, not platforms); a vía with several platforms (`Vía 15 A`, `Vía 15 B`) takes the longest.
- **Exits toward `Hacia`**: the blocks (`Bloqueos`) give each station's neighbours (`Colateral`). With a track (`"CL1"`), only the routes to that block. If `Hacia` isn't a neighbour, the exit goes to the neighbour nearest to it (not going back through the station), which picks the line at junctions. If no neighbour leads to it, nothing is requested.
- **Where the train comes from** (`Desde`): the last block the train went over, and its track (`Vía`). A train numbered by hand (for example an unknown `*N`) keeps the tracking of its old number. A train spawned at a station has none.
- **Platform ends**: a stopping train ends at the exit signal of a platform, at a `FinalVía`, or at a signal that starts no itinerary (toward a line not in the ENCEs, such as the far end of a terminus): the CV behind it is the platform. At a halt with no route ending at a platform (no exit signals), the stopping train is routed as if passing, over one of its platforms.
- **Past the platforms**: a signal is past the platforms when the CV behind it is a platform, or when every route ending at it starts past the platforms (for example, `S2/3 → S2/3-5-7 → PA2`).

The routes from the signal are ranked by their best path:
1. For a train stopping on its way (not ending there), a platform it can leave from toward `Hacia` before one it can't.
2. The priority of the platform used.
3. The normal track before the wrong one: the block's `SentidoPreferente` equals the direction of travel.
4. Fewer alternative routes (`I` before `A`, `A1`, …).
5. Fewer routes.

Routes always go from signal to signal: through routes, which go past another signal starting itineraries in their direction (such as `E1 → CL1` past the exit signal of track 1), are never planned. A train that passes gets the entry route to the platform's exit signal, then the exit route from it as soon as it is at that signal. A route ending at a `Colateral` from an entry signal is used only when there is no signal on the way (for example, at a bifurcation such as `BS E2 → AR2`).

# Conditions

- `Condiciones` of a stop record (`{ "Tipo": …, "Estación": "BS", "Tren": "T18001" }`; without `Tren`, the train itself), using the timetable tracking (horario.js). They hold the exit from the platform where the train is, or the first route at a station without platforms:
  - `Llegada`: the train arrived at the station (occupied one of its platforms, or any CV of a station without platforms).
  - `Salida`: the train left the station after arriving.
  - `Aproximación`: the train is in the proximity of an entry signal of the station.
  - `HoraSalida`: the train's scheduled departure from the station is reached.
- **Departure**: at the exit of the platform where a train stops, the route is requested only once the train has arrived and its departure has come: 30 seconds before the `Salida` of its timetable entry (so the signal is open at its departure time), or for a station rule its `Parada` elapsed since its arrival. A time is considered reached during the 12 hours after it.
- Once met, conditions are not checked again, and the request goes on even if they stop holding.

# Requests

- The routes are requested by priority. If the first route is rejected, the second is tried.
- **Platform taken**: a route toward a platform is skipped while another train holds that track (any of its CVs): an unknown train (`*N`), a train in the opposite direction (a train never stops facing another one), or a train leaving the station later than this one (its `Salida`, or a rule's `Parada` from its arrival), including one ending there or without a known departure. A train passing over it, or leaving first, doesn't hold it: the train keeps its preferred platform and the interlocking decides. If every platform is taken, the train waits until the occupation changes. If none is accepted, the process restarts after 10 seconds.
- To determine whether a route has been accepted, the Enclavamiento sends a "RespuestaÓrdenes" MQTT message, with a timeout of 5 seconds. A route needing a mando especial is cancelled (`BL`) and counts as rejected.
- Once a route is accepted, there are no more retries for that train at that signal.
- If the train leaves the signal, requests are cancelled.
- If two trains with their conditions met may request the same destination, the train that reached its signal first gets priority. The second won't request that destination until the first is granted a route. A train still waiting for its conditions (for example its departure time) doesn't hold the destination, so a later train can overtake it.
- With a record but no route possible from a signal (for example, no listed platform can be reached from it), the planner is retried while the train stays there, and the log warns once.
