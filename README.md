# Skysense3D – Slop Ljungbyhed

**Live:** https://rohith8272.github.io/Skysense3D/

A browser 3D model of Ljungbyhed and the ESTL airfield, built from Lantmäteriet's 2025 laser scan, in the style of the [Slop Cities](https://zz85.github.io/slop-cities/) remixes of mrdoob's Slop New York. It's a single `index.html` using three.js, plus about 9 MB of preprocessed data in `lidar/`.

## What comes from the laser scan

Source: Laserdata Nedladdning, skog, tiles `62150_3875` and `62150_3900` (scanned 2025, about 3 points/m²). The covered area is E 387 500–392 500, N 6 215 000–6 217 500 in SWEREF 99 TM.

| Layer | How it's made |
|---|---|
| Terrain | 2 m grid from ground-classified points, with gaps filled |
| Ground image | Laser intensity of last returns (it works like an aerial photo), coloured as asphalt, grass, forest floor or water |
| Building heights and roofs | For every footprint, the page fits flat, gabled, cross-gabled and hipped roof models to the 1 m height-above-ground grid, then keeps the best fit. A fit only counts if it beats flat by 20%. |
| Building footprints | OpenStreetMap when the page can reach it. Buildings OSM is missing (and every building, if OSM is down) come from laser detection: surfaces above 2.2 m that are locally planar and mostly single-return. |
| Trees | About 37,000, one per crown top found in the canopy height model, each with its measured height and crown radius |

Live in the browser:
- buildings and roads from OpenStreetMap (Overpass API, cached in `localStorage`)
- cars driving on the OSM road graph
- a trainer aircraft flying left-hand circuits on the longest runway (OSM, or the runway traced from the intensity image as a fallback)
- a quadcopter loitering over the village.

## Run it

The page has to be served over HTTP. Opening `index.html` directly won't work.

```bash
python3 -m http.server 8000     # then open http://localhost:8000
```

The site is published to GitHub Pages by `.github/workflows/pages.yml` on every push to `main`. three.js 0.187 and its loaders are included in `vendor/three/`, so nothing is loaded from a CDN. Buildings and roads are still fetched live from Overpass. To make the page independent of Overpass, also bake the OSM data next to it:

```bash
curl -s https://overpass-api.de/api/interpreter --data-urlencode 'data=[out:json][timeout:90];(
way["building"](56.0665,13.1915,56.0910,13.2737);relation["building"](56.0665,13.1915,56.0910,13.2737);
way["highway"](56.0665,13.1915,56.0910,13.2737);way["aeroway"="runway"](56.0665,13.1915,56.0910,13.2737););out geom;' \
  -o osm-ljungbyhed.json
```

## Controls

**Camera:** drag to orbit, right-drag to pan, scroll to zoom. The camera can't go below the ground, roofs or tree tops. Zoom-out is capped at 2 km, and the centre of the view stays inside the scanned area. Beyond the scan, a flat outer ground fades into haze, so the edge of the data isn't seen. Change `controls.maxDistance` and the `scene.fog` distances in `index.html` to adjust this. The buttons switch to auto-orbit or to following the aircraft or the drone.

**Getting started card:** each time Free Flight starts, a small card at the top right explains how to take off (TAKEOFF in the Operation tab, or `T`), the flying keys, and the controls for a connected gamepad or RC transmitter. Step 1 gets a tick once the drone is armed. Tick *Don't show again* to stop it appearing. To bring it back, use the link under *Keys* in the Settings tab. The Drone Academy doesn't show the card.

**Gamepad or RC transmitter:** plug in a controller and press any button (browsers only show a controller to the page after a button press). The simulator uses the browser Gamepad API, and its status, layout and live stick meters are in the planner's *Settings* tab.

- *Xbox / PlayStation pads* (Mode 2): left stick throttle and yaw, right stick pitch and roll. A takes off (or holds and resumes), B lands, X starts the AUTO mission, Y RTL, RB drops the payload, LB flies faster, D-pad up/down tilts the gimbal, D-pad left/right selects ALT_HOLD/LOITER, View cycles the camera and Menu opens or closes the planner.
- *RC transmitters in USB joystick mode* (EdgeTX/OpenTX, AETR or TAER): ArduPilot-style. With the throttle at centre the drone holds its height. To arm, hold the throttle down and yaw right for 1.5 s; to disarm on the ground, hold the throttle down and yaw left. If you arm but don't take off, the drone disarms itself after 10 s. If a stick moves the wrong way, tick *rev* next to its meter. The layout and reverse settings are saved in the browser.

**Drone Academy:** click *Drone Academy* (or open `index.html?academy`). A tutorial panel walks students through eight lessons on introductory UAS operations in the EASA open category:

1. The open category: limits, registration, drönarkort, airspace at ESTL.
2. Classes (C0–C4, legacy drones) and subcategories A1/A2/A3, with the distance buffer drawn on the map.
3. Know your aircraft: a labelled parts tour of the M300 RTK, with specs and a walk-around checklist.
4. Attitude: roll, pitch and yaw tasks with axis arrows and an attitude indicator.
5. Plan and fly a mission: waypoints, relative altitude, the pre-flight check, AUTO mode, export.
6. Geofence: FENCE_* parameters, polygons and exclusion zones, and a deliberate breach.
7. Rally points and RTL: RTL_* and RALLY_* parameters, and an RTL that picks a rally point.
8. Final exercise: plan, check and fly a full A3 operation, then a debrief.

**Instructor:** a small animated robot stands beside the lesson panel and reads each step aloud, using the browser's own speech synthesis (no audio files or server; the voice depends on the browser and operating system). It waves when a lesson starts, nods when a task is done, gives a thumbs-up for a correct answer, shakes its head for a wrong one, and reacts to crashes, fence breaches and refused arming. The buttons under it turn the voice on or off, repeat the last line, stop talking, or hide the robot. The robot is *RobotExpressive* by Tomás Laulhé (Quaternius), CC0, with face morphs by Don McCurdy, as used in the three.js example `webgl_animation_skinning_morph` (`models/RobotExpressive.glb`).

Tasks are checked automatically from what happens in the simulator. Each one has a *Skip* button. Quizzes must be answered correctly to go on. Progress is saved in the browser's localStorage.

**Locations:** Free Flight can start in three places. Pick one on the home page, or open the page with `?loc=<id>&fly`:

| Location | `?loc=` | Area | Data |
|---|---|---|---|
| Ljungbyhed ESTL, Sweden | `ljungbyhed` (default) | 5 × 2.5 km | Lantmäteriet 2025 laser scan, OpenStreetMap |
| Copenhagen, Søerne and Nørrebro | `copenhagen` | 1.5 × 1.5 km | GeoDanmark / BBR / DHM with LoD2 roofs, Københavns Kommune, via Copenhagen Twin |
| Geneva, city centre and the lake | `geneva` | 4 × 4.8 km | swisstopo terrain, aerial photo and buildings, SITG trees, via Slop Geneva |

Each place has its own home pad, airspace note in the pre-flight check and credits. The Drone Academy lessons are written for Ljungbyhed, so the Academy (and the tutorial buttons) always open there. The city data is converted by `tools/locations/` into the same layers as `lidar/`; see [locations/README.md](locations/README.md) for sources, licences and how to rebuild it.

**Free Flight:** click *Free Flight* on the home page (or open the page with `?fly`; `?academy` opens the Drone Academy). The drone waits on a yellow home pad in a patch of grass beside the runway, with the remote pilot next to it. The planner opens with the flight data at the top (HUD and quick values, like the Flight Data screen in Mission Planner), then the map and tabs. **M** or ▾ collapses the planner to the flight data only. *⌂ Home*, **P** or **Esc** goes back to the home page.

| Key | Action |
|---|---|
| T | arm and take off to 5 m, then LOITER |
| W/S, A/D | forward/back, left/right (LOITER: velocity control) |
| ↑ / ↓ | climb / descend (hold ↓ on the ground to disarm) |
| ← / → or Q / E | yaw |
| Shift (hold) | fast: 17 m/s, up to 30° tilt |
| G | take off if needed and fly the mission (AUTO) |
| Space | pause or resume the mission; stops RTL, LAND or BRAKE and holds (LOITER) |
| H | RTL (to home or the best rally point) |
| L | LAND where you are |
| C | camera: chase, pilot view (VLOS), gimbal (Z/X tilts it), top-down, free orbit |
| B | show or hide the drone marker in the pilot view |
| M | collapse the planner to flight data, or open it again |
| P or Esc | back to the home page |

The autopilot behaves like ArduPilot Copter 4.7, with the flight modes LOITER, AUTO, RTL, SmartRTL, BRAKE and LAND. Moving the sticks during AUTO or RTL hands control to the pilot in LOITER, and Space resumes the mission. Performance roughly follows a Matrice 300 RTK: 12.5 m/s normally, 17 m/s with Shift, and about 40 minutes of battery. A battery failsafe triggers RTL at 20 %, and the drone is forced to LAND at 6 %. The laser scan gives the shape of the ground, roofs and tree crowns, so the drone can land on a roof or hit a tree. Above 3 m/s, that counts as a crash and resets you at home.

**Pilot view (VLOS):** the camera sits at eye height (1.65 m) next to the pad, where the remote pilot stands, and turns to follow the drone. The drone looks as small as it would in real life: the M300 is about 5 px wide at 135 m. A thin ring marks it as a training aid; press B to hide the ring. The HUD gives the distance, the apparent size, and whether the drone is tail-in, side-on or nose-in (left and right reversed). Every 0.2 s the line from the pilot's eye to the drone is checked against the laser scan. When trees, a roof or the ground are in the way, the HUD warns and the ring turns red. The pre-flight check runs the same test along the planned route, and the debrief counts the seconds the line of sight was blocked.

**Flight-mode buttons and planner layout:** the HUD has ALT HOLD, LOITER, RTL and AUTO buttons. LOITER holds position and height. ALT HOLD holds height only: the sticks lean the drone and it keeps drifting when you let go, so you cancel the drift yourself (the ArduPilot Copter behaviour). Before take-off, ALT HOLD / LOITER choose the mode used after take-off (T). RTL needs the drone to be armed; AUTO starts or resumes the planned mission. The planner sits on the left. Resize it by dragging its top-right corner, or dock it as a sidebar on the left with **Dock** (drag its right edge to change the width); the 3D view shrinks to make room. The choice is remembered. The **Settings** tab holds the Enter VR button (shown when the browser supports WebXR), the payload option, the Light controls and the credits. The small pilot figure by the pad was removed; the pilot position (pilot view, line-of-sight check, VR) is unchanged.

**VR mode (Meta Quest 3 and other WebXR headsets):** open the site in the headset's browser and press **Enter VR (Quest)** (the button only appears in browsers that support immersive VR). You stand at the remote pilot's position next to the home pad, at your real eye height, and fly the M300 by sight at true size. The Touch controllers work as a Mode 2 radio:

| Control | Action |
|---|---|
| Left stick | up/down = climb/descend, left/right = yaw |
| Right stick | up/down = forward/back, left/right = sideways (any stick input in AUTO or RTL hands control to you in LOITER) |
| Right A | take off when disarmed; otherwise hold / resume the mission |
| Right B | RTL |
| Left X | LAND |
| Left Y | fly the planned mission |
| Right trigger (hold) | fast mode |
| Left grip | drone marker ring on/off (red when the line of sight is blocked) |
| Right grip | turn to face the drone |
| Left stick press | hide/show the controller screen |

A screen on the left controller shows the flight mode, battery, height, distance, speeds, the attitude indicator, the drone's aspect (tail-in / nose-in) and the same warnings as the desktop HUD. Controllers vibrate on a crash, a fence breach or a refused arming. Plan the mission, fence and rally points on the desktop first; they are kept when you enter VR. To keep the frame rate up in the headset, VR turns off sun shadows, brings the haze closer and limits the detailed trees to about 150 around you. The Drone Academy panels and the robot instructor are not shown in VR (the voice still plays where the browser supports speech). Tested in a Quest 3 emulator (IWER); frame rate and feel need checking on the real headset — use `chrome://inspect` with the Quest connected over USB to see errors.

The HUD shows the mode, battery, altitude above home and above the ground (AGL), distance, speed, and roll/pitch/yaw, next to an attitude indicator. It warns when you go above 120 m AGL, get too close to buildings for the selected subcategory, go past the VLOS guide ring, or approach the fence.

**Planner tabs:**
- **Mission:** click to add a waypoint, drag a waypoint to move it, and right-click one to delete it. Drag the empty map to pan, and use the mouse wheel to zoom. Altitudes are relative to home, like Mission Planner's default frame. *Move home* works only while the drone is disarmed. *Export* saves a Mission Planner / QGC WPL 110 `.waypoints` file. *Import* reads `.waypoints` and `.param` files back in.
- **Geofence:** an inclusion polygon (green), exclusion zones (red), and the FENCE_RADIUS circle (blue). It is dashed while FENCE_ENABLE = 0.
- **Rally:** up to any number of rally points, each with its own altitude (relative to home).
- **Parameters:** FENCE_*, RALLY_*, RTL_* and WP_* with ArduPilot 4.7 names, defaults, ranges and 4.6 names. *Save .param* writes a Mission Planner parameter file.
- **Pre-flight check:** checks the plan against the open-category rules (120 m AGL along the whole route, A2/A3 distances, VLOS), obstacle clearance, the fence, rally points, RTL altitude and battery.
- **Operation:** the aircraft class and subcategory, the VLOS guide distance, and the map overlays.

Geofence behaviour follows ArduPilot (AC_Fence and Copter's fence handling):
- Arming is refused while outside an enabled fence.
- A breach runs FENCE_ACTION.
- A drone more than 100 m outside the fence lands.
- A backup fence is set 20 m further out.
- "Fence breach cleared" is reported once the drone is back inside.

RTL follows AP_Rally:
- It goes to the closest rally point at that point's altitude.
- It goes home instead if RALLY_INCL_HOME = 1 and home is closer, or if the rally point is beyond RALLY_LIMIT_KM.
- It climbs to RTL_ALT_M (capped by the fence ceiling), loiters for RTL_LOIT_TIME, then lands or holds at RTL_ALT_FINAL_M.

The ambient aircraft still flies its circuit around the field.

## Your own drone model

Put a glTF binary at `models/matrice_300_rtk.glb` and it replaces the built-in quadcopter. If the file is missing, the built-in one stays. Draco- and meshopt-compressed files work too.

The model is centred and scaled automatically to a real height of 0.43 m, which is the M300 RTK's height. The whole drone is then drawn at 3× so it can be seen from a distance. Settings are in `DRONE_MODEL` in `index.html`:
- `height`: real height in metres. If you remove it, `span` is used instead, the model's largest horizontal size.
- `yaw`: degrees to turn the model so its nose points forward.
- `spinProps`: spins any parts whose names contain prop, rotor or blade. On by default, and the bundled M300's `prop_1`…`prop_4` are found automatically. The drone also gets DJI-style lights: front arm LEDs steady red, rear arm LEDs blinking green, and top and bottom white beacons that strobe while the motors run. They brighten at night.

You can try settings from the URL before editing anything: `?droneYaw=90`, `?spin`, `?drone=models/other.glb`, or `?drone=none`. If you swap in a different model, check its licence and credit the author in the credits line.

## Trees and runway

**Detailed trees:** the scan finds about 37,600 tree crowns, each with a measured height and crown radius. Far away they are drawn as light low-poly cones and blobs. The ~520 trees within ~220 m of the camera are swapped for [EZ-Tree](https://www.eztree.dev) models (Dan Greenheck, MIT licence, vendored in `vendor/ez-tree/`). These have real branches, bark and leaves, scaled to each tree's measured size. Conifers use the Pine presets. Broadleaves use Oak, Ash and Aspen presets with green leaves (birch-like bark on the aspens). The presets are made lighter (fewer segments) so the near trees total about 2.5 M triangles.

URL options: `?treeNear=150` changes the radius, `?treeMax=200` the number of detailed trees (use lower values on weak laptops), and `?simpleTrees` turns EZ-Tree off.

**Runway markings:** runway 11/29 gets a painted asphalt surface with ICAO-style markings: threshold stripes, runway designators, centreline, aiming point, touchdown zone and side stripes. The runway's width and true centreline are measured automatically from the laser-intensity image, where the asphalt is darker than the grass; here they come out at about 40 m. The numbers come from the OSM `ref` tag, or from the runway's heading with about 5° of magnetic declination. The markings are drawn on a canvas, so they need no image files. They are generic ICAO-style marks, not a survey of the real paint at ESTL.

## Light and time of day

The *Light* panel (top right) puts the sun where it really is over Ljungbyhed (56.08 N, 13.23 E) for the chosen date and local Swedish time, with summer time handled. The presets (sunrise, midday, golden hour, blue hour, night) are worked out for that date. *Overcast* flattens the light and brings in haze. As it gets dark, the runway edge lights, street lights, car lights, aircraft navigation lights and lit windows come on.

You can also set the light from the URL: `index.html?time=21:30&date=2026-06-21&overcast`.



## Rebuilding the data, or covering more area

The village continues south of N 6 215 000. To include it, download tiles `62125_3875` and `62125_3900` as well. Then change the bounds (`E0, N0, E1, N1` in `tools/rasterise.py`, and the matching constants in `detect.py` and `export.py`) and the frame constants at the top of `index.html`. Run:

```bash
pip install "laspy[lazrs]" numpy scipy scikit-image pillow
python3 tools/rasterise.py path/to/*.copc.laz   # 1 m grids → work/grids.npz
python3 tools/fill.py                            # gap filling, nDSM, hillshade preview
python3 tools/detect.py                          # building mask (+ work/detect_*.png previews)
python3 tools/export.py                          # → out/lidar/*  (copy into lidar/)
```

Run the scripts from a folder containing `work/` and `out/lidar/`.

## Known limitations

- The simulator is a teaching aid, not ArduPilot. Modes and parameters behave like Copter 4.7 in the cases covered here, but the flight model is simplified: no wind, no EKF, no GCS or radio failsafes.
- The A2/A3 distance checks use buildings as a stand-in for places with uninvolved people and for residential, commercial, industrial and recreational areas. A real operation looks at the actual area on the day.
- The VLOS ring (500 m by default) is a rule of thumb, not a legal distance.
- The fence and rally *export* files use the MAV_CMD_NAV_FENCE_* (5001/5002) and MAV_CMD_NAV_RALLY_POINT (5100) items in QGC WPL 110 format. They have not been tested in Mission Planner. If Mission Planner rejects them, draw the fence there from the same coordinates.
- EASA and Transportstyrelsen rules change. Check the current rules before teaching from the lesson text.
- Roof shapes are simple models (flat, gable, cross-gable, hip) fitted to 1 m cells. L-shaped and complex buildings get a flat roof at the measured height. Real per-face roofs would need Roofer, as the Copenhagen twin uses.
- Walls are coloured from a palette, because there's no open facade imagery for Sweden.
- Tree species is a guess from crown shape, so conifers and broadleaves are approximate.

## Credits

- Elevation, roofs, trees and ground: Laserdata Nedladdning, skog ©Lantmäteriet (CC BY 4.0), processed
- Buildings and roads © OpenStreetMap contributors (ODbL)
- three.js (MIT), included in `vendor/three/`
- EZ-Tree by Dan Greenheck (MIT), included in `vendor/ez-tree/`
- Instructor robot: RobotExpressive by Tomás Laulhé (Quaternius), CC0 1.0, face morphs by Don McCurdy
- After Slop New York by mrdoob (MIT)

The bundled `models/matrice_300_rtk.glb` (DJI Matrice 300 RTK model) is distributed under the **Apache License 2.0**. See [`models/LICENSE-matrice_300_rtk.txt`](models/LICENSE-matrice_300_rtk.txt) for the licence and [`models/NOTICE-matrice_300_rtk.txt`](models/NOTICE-matrice_300_rtk.txt) for the changes made: it was compressed from 57 MB to 5 MB with `gltf-transform optimize --compress meshopt --simplify-ratio 0.15 --texture-compress webp --texture-size 1024`. DJI and Matrice are trademarks of SZ DJI Technology Co., Ltd.; this project is not affiliated with DJI.
