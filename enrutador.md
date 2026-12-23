Enrutador is a CTC tool that automatically executes routes when a train occupies a CV, according to some conditions and priorities. It gets train numbers from the numerador, which must be active. By default enrutador is active if possible (i.e. numerador is also active and the zone contains triggers).

For each "zona", the enrutador can be activated or deactivated from the client. When it's activated, there's a second green bar below the "numerador" one.

For each triggering CV (it can be a list of multiple CVs that trigger the same rules, or a single CV), there is a set of rules that apply to different trains. The match can be a regex regarding the train number, and/or its direction (Par/Impar). The first rule that matches is taken.

Each rule contains a set of additional conditions, taken from a real-time timetable tracking interface: a whether a specific train arrived/departed/is approaching a station, departure time is reached (but at the moment they will evaluate to false since the timetable interface is not set). When all conditions are met, a route is requested. Once conditions are met, route request continues even if they stop holding.
Each rule contains a list of routes sorted by priority, if the first route is rejected the second is tried. If none is accepted, the process restarts after 10 seconds.

To determine whether a route has been accepted, the Enclavamiento sends a "RespuestaÓrdenes" MQTT message, with a timeout of 5 seconds.

Once a route is accepted, there are no more retries for that train, even if it occupies another of the listed CVs.

If the train leaves all the triggering CVs, requests are cancelled.

If two trains with active trigger require the same destination, the train which activated the trigger first gets priority, and the second will not request a route until the first is granted one.

The database is in JSON format.
