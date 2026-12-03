import { TANK_RADIUS, BULLET_RADIUS, WORLD_WIDTH, WORLD_HEIGHT } from './physics.js';

function shadeColor(color, factor) {
  const match = /^#([0-9a-f]{6})$/i.exec(color);
  if (!match) return color;
  const channels = [0, 2, 4].map((offset) => (
    Math.max(0, Math.min(255, Math.round(Number.parseInt(match[1].slice(offset, offset + 2), 16) * factor)))
  ));
  return `rgb(${channels.join(', ')})`;
}

function roundedRect(ctx, x, y, width, height, radius) {
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, width, height, radius);
  } else {
    ctx.rect(x, y, width, height);
  }
}

export function renderWorld(ctx, world) {
  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

  ctx.strokeStyle = '#111111';
  ctx.lineWidth = 4;
  ctx.lineCap = 'square';
  for (const w of world.walls) {
    ctx.beginPath();
    ctx.moveTo(w.x1, w.y1);
    ctx.lineTo(w.x2, w.y2);
    ctx.stroke();
  }

  const colorByOwner = new Map(world.tanks.map((tank) => [tank.id, tank.color]));
  for (const b of world.bullets) {
    if (b.alive === false) continue;
    ctx.fillStyle = colorByOwner.get(b.ownerId) ?? '#111111';
    ctx.beginPath();
    ctx.arc(b.x, b.y, BULLET_RADIUS, 0, Math.PI * 2);
    ctx.fill();
  }

  for (const tank of world.tanks) {
    if (!tank.alive) continue;
    const dark = shadeColor(tank.color, 0.62);
    const bodyStroke = shadeColor(tank.color, 0.48);

    ctx.save();
    ctx.translate(tank.x, tank.y);
    ctx.rotate(tank.heading);
    ctx.fillStyle = dark;
    ctx.beginPath();
    roundedRect(ctx, -12, -8, 5, 16, 2);
    ctx.fill();
    ctx.beginPath();
    roundedRect(ctx, 7, -8, 5, 16, 2);
    ctx.fill();
    ctx.fillStyle = bodyStroke;
    ctx.fillRect(-12, -5, 5, 3);
    ctx.fillRect(-12, 2, 5, 3);
    ctx.fillRect(7, -5, 5, 3);
    ctx.fillRect(7, 2, 5, 3);
    ctx.fillStyle = tank.color;
    ctx.strokeStyle = bodyStroke;
    ctx.lineWidth = 1;
    ctx.beginPath();
    roundedRect(ctx, -8, -7, 16, 14, 3);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.translate(tank.x, tank.y);
    ctx.rotate(tank.turret);
    ctx.fillStyle = dark;
    ctx.beginPath();
    roundedRect(ctx, 2, -2, TANK_RADIUS - 1, 4, 1);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(tank.x, tank.y);
    ctx.rotate(tank.turret);
    ctx.fillStyle = dark;
    ctx.beginPath();
    ctx.arc(0, 0, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = tank.color;
    ctx.beginPath();
    ctx.arc(0, 0, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f5f5f5';
    ctx.beginPath();
    ctx.arc(0, 0, 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.font = '13px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = tank.color;
    ctx.fillText(tank.name, tank.x, tank.y - 22);
  }
  ctx.restore();
}
