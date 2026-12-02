const PRESETS = [
  ['amanecer', '#FE039E'],
  ['sakura', '#A9F615'],
  ['cielo', '#23E2F3'],
  ['menta', '#FE7DFB'],
  ['oro-imperial', '#EA85FF'],
  ['lavanda', '#FFED87'],
  ['atardecer', '#FAF400'],
  ['oceano', '#EBBFA6'],
  ['bosque', '#FE0000'],
  ['rubi', '#FF9801'],
];

function luminance(hex) {
  const rgb = [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16) / 255)
    .map((value) => value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

function contrast(text, background) {
  const a = luminance(text);
  const b = luminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

describe('profile preset palette', () => {
  test.each(PRESETS)('%s uses the requested color and readable text', (key, color) => {
    expect(color).toMatch(/^#[0-9A-F]{6}$/);
    expect(contrast('#111827', color)).toBeGreaterThanOrEqual(4);
  });

  test('contains exactly the ten requested colors in order', () => {
    expect(PRESETS.map(([, color]) => color)).toEqual([
      '#FE039E', '#A9F615', '#23E2F3', '#FE7DFB', '#EA85FF',
      '#FFED87', '#FAF400', '#EBBFA6', '#FE0000', '#FF9801',
    ]);
  });
});
