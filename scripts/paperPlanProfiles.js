// Ring profiles tuned by the optimizer runs of the paper's placement figure (saved 2026-07-24).
// One entry per ring count: the two curves the optimizer moved, 30 anchors each, evenly spaced over
// the gap from Earth's orbit to Mars's (values in %). Ring spacing is the density curve
// (50 everywhere = evenly spaced rings); apsidal orientation is the argument-of-perihelion curve.
// At the time of those runs the optimizer scored every candidate with the relay satellites at one
// instant: its 4- and 16-geometry modes moved the two planets only. The plan items
// fig5-placement-* replay these curves on other dates. Generated file: do not edit.
export const TUNED_PROFILES = {
  10: {
    "adapted_rings.density-anchors": [49.19, 50.02, 69.06, 49.76, 50.01, 50.08, 48.54, 51.23, 48.77, 50, 50.1, 49.98, 49.49, 50.66, 50.43, 38.86, 52.82, 49.42, 47, 50.94, 61.54, 46.21, 49.43, 50, 50, 50, 49.95, 50, 49.86, 57.32].map((y, i) => ({ x: i / 29, y })),
    "adapted_rings.argperi-curve": [0, 21.81, 74.84, 93.69, 53.5, 84.63, 93.47, 78.39, 93.29, 96.39, 90.42, 93.84, 81.79, 95.74, 97.74, 99.05, 97.7, 62.32, 92.56, 99.48, 91.15, 100, 71.51, 86.51, 100, 100, 100, 100, 100, 100].map((y, i) => ({ x: i / 29, y })),
  },
  20: {
    "adapted_rings.density-anchors": [62.45, 70.68, 56.5, 67.58, 60.69, 49.31, 47.27, 44.26, 47.99, 47.62, 40.16, 55.17, 36.51, 53.61, 44.67, 38.1, 49.53, 45.86, 50.77, 40.92, 45.16, 45.82, 49.86, 46.45, 49.77, 37.81, 60.13, 43.14, 49.74, 51.46].map((y, i) => ({ x: i / 29, y })),
    "adapted_rings.argperi-curve": [0, 0, 30.35, 43.93, 66.53, 63.53, 72.58, 74.18, 86.91, 85.11, 88.86, 82.76, 94.1, 92.76, 89.84, 99.08, 96.61, 95.42, 99.77, 98.54, 99.13, 100, 99.23, 99.74, 99.82, 93.7, 100, 85.54, 93.83, 100].map((y, i) => ({ x: i / 29, y })),
  },
  30: {
    "adapted_rings.density-anchors": [68.29, 62.6, 56.85, 55.82, 70.79, 62.33, 50.72, 57.32, 53.61, 48.3, 53.75, 42.65, 49.42, 58.26, 42.23, 43.74, 48.39, 46.84, 34.32, 66.18, 65.4, 31.38, 59.59, 39.97, 30.99, 43.52, 42.3, 47.28, 51.29, 29.14].map((y, i) => ({ x: i / 29, y })),
    "adapted_rings.argperi-curve": [0, 14.15, 58.73, 47.98, 54.64, 63.78, 69.63, 74.65, 80.22, 85.83, 89.71, 92.97, 94.08, 96.2, 100, 100, 99.88, 100, 99.18, 100, 100, 100, 100, 100, 100, 99.74, 98.43, 100, 98.91, 100].map((y, i) => ({ x: i / 29, y })),
  },
  40: {
    "adapted_rings.density-anchors": [64.9, 89.22, 47.76, 75.36, 77.07, 50.89, 55.06, 76.49, 63.46, 58.58, 100, 50.03, 43.45, 35.96, 37.78, 44.1, 54.73, 53.87, 38.72, 45.87, 35.99, 43.9, 35.77, 34.17, 64.86, 38.88, 63.42, 66.1, 27.94, 49.22].map((y, i) => ({ x: i / 29, y })),
    "adapted_rings.argperi-curve": [0, 18.15, 34.54, 50.46, 58.4, 64.37, 66.44, 73.27, 84.55, 83.45, 90.97, 96.69, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 96.58, 97.49, 100, 100, 100].map((y, i) => ({ x: i / 29, y })),
  },
};
