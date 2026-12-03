import { TANK_RADIUS, BULLET_RADIUS, WORLD_WIDTH, WORLD_HEIGHT } from './physics.js';

function shadeColor(color, factor) {
  const match = /^#([0-9a-f]{6})$/i.exec(color);
  if (!match) return color;
  const channels = [0, 2, 4].map((offset) => (
    Math.max(0, Math.min(255, Math.round(Number.parseInt(match[1].slice(offset, offset + 2), 16) * factor)))
  ));
  return `rgb(${channels.join(', ')})`;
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

    const half = TANK_RADIUS;
    ctx.save();
    ctx.translate(tank.x, tank.y);
    ctx.rotate(tank.heading);
    ctx.fillStyle = tank.color;
    ctx.fillRect(-half, -half, half * 2, half * 2);
    ctx.strokeStyle = bodyStroke;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(-half, -half, half * 2, half * 2);
    ctx.fillStyle = dark;
    ctx.fillRect(-half, -half, half * 2, 5);
    ctx.fillRect(-half, half - 5, half * 2, 5);
    ctx.fillStyle = bodyStroke;
    for (const treadY of [-half + 1.5, half - 3.5]) {
      ctx.fillRect(-9, treadY, 4, 2);
      ctx.fillRect(-1, treadY, 4, 2);
      ctx.fillRect(7, treadY, 4, 2);
    }
    ctx.restore();

    ctx.save();
    ctx.translate(tank.x, tank.y);
    ctx.rotate(tank.turret);
    ctx.fillStyle = dark;
    ctx.fillRect(2, -2, TANK_RADIUS - 1, 4);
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
