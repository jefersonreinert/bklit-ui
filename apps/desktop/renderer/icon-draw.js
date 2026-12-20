/**
 * Draws one frame of the app icon on a square canvas: monochrome, the mark
 * in the theme's text colour on its background tile.
 * k = intensity, 0..1 (animated as a breathing loop for the taskbar).
 */
window.drawIconFrame = (ctx, size, theme, k) => {
  const r = size * 0.22;
  const logo = new Path2D(window.LOGO_PATH);

  ctx.save();
  ctx.clearRect(0, 0, size, size);

  // Rounded tile in the theme background
  ctx.beginPath();
  ctx.roundRect(0, 0, size, size, r);
  ctx.fillStyle = theme.bgHex;
  ctx.fill();

  // Faint outline so a light tile still reads on a light taskbar
  ctx.beginPath();
  ctx.roundRect(size * 0.02, size * 0.02, size * 0.96, size * 0.96, r * 0.92);
  ctx.strokeStyle = `${theme.fgHex}26`;
  ctx.lineWidth = Math.max(1, size * 0.03);
  ctx.stroke();

  // Mark, breathing in opacity with a soft glow of its own colour
  const pad = size * 0.19;
  const scale = (size - pad * 2) / 24;
  ctx.translate(pad, pad);
  ctx.scale(scale, scale);
  ctx.shadowColor = `${theme.fgHex}80`;
  ctx.shadowBlur = size * 0.1 * k;
  ctx.globalAlpha = 0.6 + 0.4 * k;
  ctx.fillStyle = theme.fgHex;
  ctx.fill(logo);

  ctx.restore();
};

/** Renders a full breathing loop as PNG data URLs. */
window.renderIconFrames = (theme, size = 64, count = 24) => {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const ctx = c.getContext("2d");
  const frames = [];
  for (let i = 0; i < count; i++) {
    const k = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / count);
    window.drawIconFrame(ctx, size, theme, k);
    frames.push(c.toDataURL("image/png"));
  }
  return frames;
};
