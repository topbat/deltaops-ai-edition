// src/config/weapons.js —— 武器数值（严格对齐 docs/00-game-concept.md §5）
// 字段：id,name,slot,damage,fireRate(发/秒),magSize,reloadTime(s),spread(度),
//       bulletSpeed(px/s),range(px),pellets,recoil,ammoType,unlockCost,auto

export const WEAPONS = {
  pistol: {
    id: 'pistol', name: 'M9 手枪', slot: 'secondary',
    damage: 22, fireRate: 4, magSize: 15, reloadTime: 1.2, spread: 3,
    bulletSpeed: 900, range: 620, pellets: 1, recoil: 1.4,
    ammoType: '9mm', unlockCost: 0, auto: false,
  },
  ar: {
    id: 'ar', name: 'M4 突击步枪', slot: 'primary',
    damage: 28, fireRate: 9, magSize: 30, reloadTime: 2.0, spread: 4,
    bulletSpeed: 1100, range: 760, pellets: 1, recoil: 1.8,
    ammoType: '5.56', unlockCost: 0, auto: true,
  },
  smg: {
    id: 'smg', name: 'MP5 冲锋枪', slot: 'primary',
    damage: 18, fireRate: 13, magSize: 32, reloadTime: 1.8, spread: 6,
    bulletSpeed: 1000, range: 600, pellets: 1, recoil: 1.5,
    ammoType: '9mm', unlockCost: 800, auto: true,
  },
  shotgun: {
    id: 'shotgun', name: 'M870 霰弹枪', slot: 'primary',
    damage: 12, fireRate: 1.2, magSize: 6, reloadTime: 2.6, spread: 12,
    bulletSpeed: 850, range: 420, pellets: 8, recoil: 5.5,
    ammoType: '12G', unlockCost: 1200, auto: false,
  },
  sniper: {
    id: 'sniper', name: 'AWM 狙击枪', slot: 'special',
    damage: 120, fireRate: 0.8, magSize: 5, reloadTime: 3.0, spread: 0.5,
    bulletSpeed: 1600, range: 1200, pellets: 1, recoil: 7,
    ammoType: '.338', unlockCost: 2000, auto: false, pierce: 2,
  },
  lmg: {
    id: 'lmg', name: 'M249 机枪', slot: 'special',
    damage: 24, fireRate: 11, magSize: 100, reloadTime: 4.0, spread: 7,
    bulletSpeed: 1050, range: 720, pellets: 1, recoil: 2.2,
    ammoType: '5.56', unlockCost: 2500, auto: true,
  },
};

// 初始默认携带（未解锁的不可装备）
export const DEFAULT_LOADOUT = { primary: 'ar', secondary: 'pistol', special: null };

export function weaponList() {
  return Object.values(WEAPONS);
}
