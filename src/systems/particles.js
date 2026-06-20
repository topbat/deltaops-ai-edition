// src/systems/particles.js —— 粒子效果生成器（全部从对象池取）。

export function spawnMuzzle(ctx, x, y, angle, owner) {
  const color = owner === 'player' ? '#FFE08A' : '#FF9A6B';
  for (let i = 0; i < 4; i++) {
    const p = ctx.spawnParticle(); if (!p) break;
    const a = angle + (ctx.rng.next() - 0.5) * 0.55;
    const sp = 140 + ctx.rng.next() * 200;
    p.reset(x, y, Math.cos(a) * sp, Math.sin(a) * sp, 0.1 + ctx.rng.next() * 0.08, 2 + ctx.rng.next() * 2, color);
  }
}

export function spawnImpact(ctx, x, y) {
  for (let i = 0; i < 5; i++) {
    const p = ctx.spawnParticle(); if (!p) break;
    const a = ctx.rng.next() * Math.PI * 2;
    const sp = 60 + ctx.rng.next() * 120;
    p.reset(x, y, Math.cos(a) * sp, Math.sin(a) * sp, 0.18 + ctx.rng.next() * 0.12, 1.5 + ctx.rng.next() * 1.5, '#cfd6cc');
  }
}

export function spawnBlood(ctx, x, y, angle, color = '#8a1f24') {
  for (let i = 0; i < 7; i++) {
    const p = ctx.spawnParticle(); if (!p) break;
    const a = angle + (ctx.rng.next() - 0.5) * 1.2;
    const sp = 80 + ctx.rng.next() * 200;
    p.reset(x, y, Math.cos(a) * sp, Math.sin(a) * sp, 0.2 + ctx.rng.next() * 0.2, 2 + ctx.rng.next() * 2.5, color);
  }
}

export function spawnExplosion(ctx, x, y, n = 20) {
  for (let i = 0; i < n; i++) {
    const p = ctx.spawnParticle(); if (!p) break;
    const a = ctx.rng.next() * Math.PI * 2;
    const sp = 100 + ctx.rng.next() * 360;
    const col = ctx.rng.chance(0.5) ? '#F2A026' : '#E23B3B';
    p.reset(x, y, Math.cos(a) * sp, Math.sin(a) * sp, 0.3 + ctx.rng.next() * 0.3, 3 + ctx.rng.next() * 3, col, 0.9);
  }
}

export function spawnPickupBurst(ctx, x, y, color) {
  for (let i = 0; i < 8; i++) {
    const p = ctx.spawnParticle(); if (!p) break;
    const a = ctx.rng.next() * Math.PI * 2;
    const sp = 40 + ctx.rng.next() * 100;
    p.reset(x, y, Math.cos(a) * sp, Math.sin(a) * sp - 40, 0.4, 2 + ctx.rng.next() * 2, color);
  }
}
