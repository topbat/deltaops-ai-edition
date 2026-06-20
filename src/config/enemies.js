// src/config/enemies.js —— 敌人数值（严格对齐 docs/00-game-concept.md §6）
// 字段：id,name,hp,speed(px/s),damage,fireRate,viewRange(px),fov(度),
//       hearRange(px),accuracy,behavior,score,color,bulletSpeed,radius

export const ENEMIES = {
  grunt: {
    id: 'grunt', name: '步兵', hp: 60, speed: 90, damage: 10, fireRate: 2.2,
    viewRange: 380, fov: 90, hearRange: 240, accuracy: 0.78,
    behavior: 'standard', score: 100, color: '#c0563b', bulletSpeed: 760, radius: 12,
  },
  rusher: {
    id: 'rusher', name: '突击兵', hp: 45, speed: 160, damage: 9, fireRate: 3.2,
    viewRange: 320, fov: 110, hearRange: 260, accuracy: 0.66,
    behavior: 'flank', score: 120, color: '#d98b2b', bulletSpeed: 820, radius: 11,
  },
  marksman: {
    id: 'marksman', name: '射手', hp: 50, speed: 70, damage: 22, fireRate: 1.1,
    viewRange: 520, fov: 70, hearRange: 220, accuracy: 0.9,
    behavior: 'keepdist', score: 150, color: '#b2487f', bulletSpeed: 1200, radius: 12,
  },
  heavy: {
    id: 'heavy', name: '重装', hp: 180, speed: 60, damage: 14, fireRate: 4.5,
    viewRange: 340, fov: 80, hearRange: 200, accuracy: 0.7,
    behavior: 'suppress', score: 250, color: '#7a6f55', bulletSpeed: 740, radius: 15,
  },
  drone: {
    id: 'drone', name: '无人机', hp: 30, speed: 130, damage: 6, fireRate: 1.8,
    viewRange: 460, fov: 360, hearRange: 0, accuracy: 0.8,
    behavior: 'recon', score: 80, color: '#46b0c8', bulletSpeed: 900, radius: 9,
    flying: true,
  },
  hvt: {
    id: 'hvt', name: '高价值目标', hp: 220, speed: 80, damage: 16, fireRate: 2.0,
    viewRange: 400, fov: 100, hearRange: 240, accuracy: 0.82,
    behavior: 'standard', score: 500, color: '#e0c341', bulletSpeed: 800, radius: 13,
    carriesIntel: true,
  },
};

export function enemyDef(id) {
  return ENEMIES[id] || ENEMIES.grunt;
}
