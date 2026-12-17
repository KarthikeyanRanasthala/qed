// Same three spatial distributions as the original spike, plus eight motion rates.
export const profiles = [
  [
    'bottom-left camper',
    [0, 0, 0, 0, 1, 1, 1, 1, 10, 9, 3, 1, 46, 19, 6, 2],
    [90, 60, 3, 10, 5, 5, 50, 1],
  ],
  [
    'center weaver',
    [1, 3, 3, 1, 2, 23, 15, 2, 3, 18, 13, 2, 2, 6, 5, 1],
    [10, 30, 75, 60, 42, 15, 2, 48],
  ],
  [
    'right-edge runner',
    [0, 1, 2, 9, 0, 1, 3, 17, 0, 2, 4, 25, 0, 1, 5, 30],
    [5, 10, 91, 20, 77, 10, 85, 36],
  ],
].map(([name, tiles, habits]) => ({
  name,
  profile: [...tiles.map((x) => x / tiles.reduce((a, b) => a + b, 0)), ...habits.map((x) => x / 100)],
}))
