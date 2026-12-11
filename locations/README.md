# Locations

Each folder is a location pack in the same format as `lidar/` (Ljungbyhed): a ground-height grid, an above-ground
height grid with buildings and trees, a roof mask, tree points, a ground image, plus `features.json` (building
footprints with measured colours, and roads) and `grass.png` (where grass may grow). The format is described in
`tools/locations/common.py`; the places are listed in `locations.js`.

The packs are generated, not edited by hand:

```sh
git clone --depth 1 https://github.com/martincollignon/copenhagen-twin ../copenhagen-twin
git clone --depth 1 https://github.com/emmanpi/slop-geneva ../slop-geneva
pip install numpy opencv-python cairocffi shapely
python3 tools/locations/build_copenhagen.py ../copenhagen-twin
python3 tools/locations/build_geneva.py ../slop-geneva
```

## copenhagen/ — Søerne and inner Nørrebro, 1.5 × 1.5 km

Converted from [Copenhagen Twin](https://github.com/martincollignon/copenhagen-twin) by Martin Collignon (MIT).
Ground heights from DHM; buildings from GeoDanmark (Bygning) and BBR with LoD2.2 roofs from the DHM point cloud,
rasterised into the height grid so the simulator fits the same roof shapes it fits from Lantmäteriet LiDAR. Wall and
roof colours were measured by Copenhagen Twin on Skråfoto aerial images. Ground painted from Københavns Kommune
surfaces, sidewalks and parks, measured lawns and canopy, the lakes and OpenStreetMap roads. Street trees from the
municipal register, park trees from the measured canopy. Buildings exist only inside Copenhagen Twin's district; the
south-west corner of the square has streets but no buildings.

- Indeholder data fra Klimadatastyrelsen / GeoDanmark (Bygning), DHM, BBR.
- Københavns Kommune open data (kbhkort, CC BY 4.0 / Open Data DK).
- Indeholder data fra Styrelsen for Dataforsyning og Infrastruktur, Skråfoto 2023 and 2025.
- © OpenStreetMap contributors (ODbL).

## geneva/ — city centre and the lake, 4 × 4.8 km

Converted from [Slop Geneva](https://github.com/emmanpi/slop-geneva) by emmanpi (MIT). Terrain swissALTI3D (4 m,
resampled to 2 m); ground the SWISSIMAGE aerial mosaic (1 m, resampled to 4096 px); buildings at their
swissBUILDINGS3D / RegBL heights, with flat roofs (the real roof shapes are only in the 3D Tiles) and roof colours
taken from the aerial image; facade colours from the archetypes Slop Geneva measured on the SITG photomesh; trees
from the SITG cantonal tree inventory; roads from OpenStreetMap.

- © swisstopo (swissALTI3D, SWISSIMAGE, swissBUILDINGS3D), free use with attribution (OGD).
- État de Genève, SITG open data (Inventaire cantonal des arbres isolés; photomaillage 3D).
- © OpenStreetMap contributors (ODbL).

## Licence of the source repositories

Copenhagen Twin and Slop Geneva are both distributed under this licence:

    MIT License

    Copyright (c) 2026 Mr.doob

    
    Permission is hereby granted, free of charge, to any person obtaining a copy
    of this software and associated documentation files (the "Software"), to deal
    in the Software without restriction, including without limitation the rights
    to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
    copies of the Software, and to permit persons to whom the Software is
    furnished to do so, subject to the following conditions:
    
    The above copyright notice and this permission notice shall be included in all
    copies or substantial portions of the Software.
    
    THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
    IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
    FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
    AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
    LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
    OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
    SOFTWARE.
