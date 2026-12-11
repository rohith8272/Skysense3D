// locations.js — the places SkySense3D can load (?loc=<id>).
// Every location is a data folder in the format of lidar/ (see tools/locations/common.py): a DTM, an nDSM, a roof mask,
// trees and a ground image over a W x H area centred on (0, 0); x east, z south, metres.
// The cities also have features.json (footprints and roads, instead of the live OpenStreetMap download) and grass.png
// (where grass may grow). geo: local metres from WGS84, x|z = c0*a + c1*b + c2*a^2 + c3*a*b + c4*b^2 with
// a = (lat - lat0) * 1000, b = (lon - lon0) * 1000 — fitted to the official projection (UTM 32 / LV95) with pyproj.

export const DEFAULT_LOCATION = 'ljungbyhed';

export const LOCATIONS = {
  ljungbyhed: {
    id: 'ljungbyhed', name: 'Ljungbyhed ESTL', place: 'Skåne, Sweden', icon: '🛫',
    blurb: 'A military airfield and its village, from a 2025 laser scan. The Drone Academy lessons use this place.',
    dir: 'lidar/', W: 5000, H: 2500, lat: 56.0787289, lon: 13.2325698, osm: true, runway: true, academy: true,
    airspace: ['Airspace: Ljungbyhed (ESTL)', 'This area is within 5 km of the runway. You need permission from air traffic services, or you must fly under the conditions of the local UAS zone (TFHS Ljungbyhed). Check LFV Drönarkarta and NOTAMs before every flight.'],
    credits: 'Elevation, roofs, trees &amp; ground: Laserdata Nedladdning, skog ©Lantmäteriet (CC BY 4.0), processed · Buildings &amp; roads © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a> (ODbL)',
  },
  copenhagen: {
    id: 'copenhagen', name: 'Copenhagen', place: 'Søerne and Nørrebro, Denmark', icon: '🏙️',
    blurb: 'Dense city blocks with real roof shapes, the three lakes and 10,000 trees. Fly between courtyards and over the water.',
    dir: 'locations/copenhagen/', W: 1500, H: 1500, lat: 55.6825501, lon: 12.5616955,
    geo: { x: [-5.71732, 62.83377, -3e-05, -0.00161, -1e-05], z: [-111.21311, -3.2302, -1e-05, 4e-05, -0.00045] },
    home: [289.5, 31.5], heading: 30, grassMask: true, fog: [700, 2400],
    airspace: ['Airspace: Copenhagen', 'Central Copenhagen is about 9 km from Copenhagen Airport and has many geographical drone zones. In a drone zone you need permission from the Danish Civil Aviation and Railway Authority (Trafikstyrelsen). Check dronezoner.dk before every flight.'],
    credits: 'Terrain, buildings &amp; LoD2 roofs: GeoDanmark, BBR, DHM (Klimadatastyrelsen) · Surfaces &amp; trees: Københavns Kommune open data · Roads © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a> (ODbL) · Converted from <a href="https://github.com/martincollignon/copenhagen-twin" target="_blank" rel="noopener">Copenhagen Twin</a> (MIT)',
  },
  geneva: {
    id: 'geneva', name: 'Geneva', place: 'City centre and the lake, Switzerland', icon: '⛲',
    blurb: 'The Rade, the old town and the Rhône on real relief, with a swisstopo aerial photo on the ground. Take off from the Plaine de Plainpalais.',
    dir: 'locations/geneva/', W: 4000, H: 4800, lat: 46.1979566, lon: 6.1470328,
    geo: { x: [1.83266, 77.18325, 0, -0.00142, 1e-05], z: [-111.15038, 1.27261, 0, -2e-05, -0.00049] },
    home: [-490.4, 1741.0], heading: 35, grassMask: true, fog: [1400, 4800],
    airspace: ['Airspace: Geneva', 'Geneva Airport is close to the north-west of this area. Within 5 km of the airport a flight needs an assessment and can need an authorisation from Skyguide. Near public buildings and international organisations (300 m) you need a permit from the canton. Check the drone map on map.geo.admin.ch before every flight.'],
    credits: 'Terrain, buildings &amp; aerial photo © swisstopo (swissALTI3D, swissBUILDINGS3D, SWISSIMAGE) · Trees: SITG, État de Genève · Roads © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a> (ODbL) · Converted from <a href="https://github.com/emmanpi/slop-geneva" target="_blank" rel="noopener">Slop Geneva</a> (MIT)',
  },
};

export function currentLocation() {
  const id = new URLSearchParams(location.search).get('loc');
  return LOCATIONS[id] || LOCATIONS[DEFAULT_LOCATION];
}

/** WGS84 -> local metres for a location with a fitted `geo` (the cities). */
export function geoToLocal(L, lat, lon) {
  const a = (lat - L.lat) * 1000, b = (lon - L.lon) * 1000, t = [a, b, a * a, a * b, b * b];
  const f = c => c.reduce((s, k, i) => s + k * t[i], 0);
  return [f(L.geo.x), f(L.geo.z)];
}
