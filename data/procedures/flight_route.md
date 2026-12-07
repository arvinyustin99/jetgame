# Flight Route Revamp
I am planning to revamping flight route determination, how to descend and choose the best path to approach the airport etc

First, we need to look into two-dimension of flight route. Flight route is a series of nodes, waypoints, SIDs, STARs, airways, that connecting each other to form an optimal path.
Flight route in this game is divided into six stages: taxiing/pathfinding, departure, en-route/cruising, approach, landing, taxiing/pathfinding.

### Taxiing/pathfinding
This stage is finding the shortest and most optimal path along taxiway in airport. Currently this is in progress. Only WIII airport has been implemented. To implement this is to remap the airport down to its intersection. Taxiing/pathfinding will be out of scope from this session

### Departure
Departure is moments after off the ground until we are leaving airport's aerodrome. In this stage, aircraft will be guided by airspeed, heading, and altitude restrictions into specific leaving point

### Cruising/en-route
In this stage, aircraft will be cruising at specific altitude with gradual and low acceleration of vertical speed and airspeed. Aircraft will be guided into destination airport aerodrome

### Approach
Approach is moments from enterring destination airport aerodrome until touching down. In this stage, aircraft will be guided by airspeed, heading, and altitude restrictions into specific runway

### Landing
Landing is moments from touching down until taxiing/pathfinding.

## Prerequisite
When the game loaded, it will have to specify

1. departure gate as <b>A1</b>
2. departure runway as <b>A2></b>
3. arrival runway as <b>A3</b>
4. arrival gate as <b>A4</b>
5. departure procedures from origin airport aerodrome as <b>A5</b>
6. arrival procedures into destination airport aerodrome as <b>A6</b>

You can determine path gate to runway and runway to gate after A1, A2 are known, and A3 and A4 are known using pathfinding algorithm.

I have provided flight route specific for WIMM to WSSS and back forth. You can find the routes in folder /enroute with format `<origin_airport>_<destination_airport>.json`, where the origin and destination are named in ICAO code.

Sometimes it has several alternatives route. Select the route whose next node is after `<origin_airport>`. If there is none, keep iterate until it found the matching runway. List me the combination of not found path. The path must be optimal, not too much effort to turn extremely to right/left unless the approach/departure file in `/airchart` say so. I want to simulate realistic flight path.

Inside that, there are `<origin_airport>`, airways, `<destination_airport>`  in ICAO code. `<origin_airport>` and `<destination_airport>` is rather aerodrome itself. Keep the next waypoint after `<origin_airport>` as `<departure_waypoint>`. Keep the previous waypoint before `<destination_airport>` as `<arrival_waypoint>`.

1. For `<origin_airport>`, look into folder /airchart with filename `<origin_airport>_airchart.json`. Beforehand, I have asked you to determine A2. Search `DEPT <A2>_*`. There will be a tree of SIDs. Retrieve the list of direct SID from `<A2>` to `<departure_waypoint>` or the nearest waypoint to `<departure_waypoint>`. If there is no departing runway matching `<A2>`, then randomize the value of `<A2>` to match one of the departure runway in `<origin_airport>_airchart.json>`. Then proceed as normal. Then recalculate path from newly formed `<A1>` to `<A2>`.

2. For `<destination_airport>`, look into folder /airchart with filename `<destination_airport>_airchart.json`. Beforehand, I have asked you to determine A3. Search "ARR `<A3>`". There will be a tree of STARs. Retrieve the list of direct STAR from `<arrival_waypoint>` or the nearest waypoint to `<arrival_waypoint>` to `<A3>`. If there is no arriving runway matching `<A3>`, then randomize the value of `<A3>` to match one of the arrival runway in `<destination_airport>_airchart.json>`. Then proceed as normal. Then recalculate path from newly formed `<A3>` to `<A4>`.