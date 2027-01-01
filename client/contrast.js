// Compare the visible sRGB colors after alpha compositing. Correct only
// rendering, never the saved value or the background.
function rgb(hex) {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
}
function hex(rgb) {
  return (
    '#' + rgb.map((c) => Math.round(c).toString(16).padStart(2, '0')).join('')
  );
}
function mix(a, b, t) {
  return a.map((v, i) => Math.round(v + (b[i] - v) * t));
}
function opaque(color, background) {
  if (color.length === 7) return rgb(color);
  return mix(background, rgb(color), parseInt(color.slice(7), 16) / 255);
}
export function composite(color, background) {
  return hex(opaque(color, rgb(background)));
}
function luminance(color) {
  const [r, g, b] = color.map((channel) => {
    const v = channel / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function readableColor(color, background, minimum = 4.5) {
  const bg = rgb(background);
  const ink = opaque(color, bg);
  const level = luminance(bg);
  function ratio(c) {
    const l = luminance(c);
    return (Math.max(l, level) + 0.05) / (Math.min(l, level) + 0.05);
  }
  if (ratio(ink) >= minimum) return color;
  const black = [0, 0, 0],
    white = [255, 255, 255];
  const end = ratio(black) > ratio(white) ? black : white;
  if (luminance(ink) < 0.012 || luminance(ink) > 0.92) return hex(end);
  // Blend toward the more legible extreme while retaining the token hue.
  let lo = 0,
    hi = 1;
  for (let i = 0; i < 10; i++) {
    const mid = (lo + hi) / 2;
    if (ratio(mix(ink, end, mid)) >= 4.5) hi = mid;
    else lo = mid;
  }
  return hex(mix(ink, end, hi));
}
