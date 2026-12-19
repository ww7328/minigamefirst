/** 美术资源路径表：与 build/build.mjs 的分组规则一一对应，运行时只认这里 */
export const ART = {
  bgRoomDay: 'assets/art/bg/baby-room-day.jpg',
  bgRoomNight: 'assets/art/bg/baby-room-night.jpg',
  bgRoomSleep: 'assets/art/bg/baby-room-sleep.jpg',
  bgOutdoor: 'assets/art/bg/outdoor-park.jpg',
  bgKindergarten: 'subpackages/stage-kg/art/bg/kindergarten.jpg',
  babyIdle: 'assets/art/char/baby-idle.png',
  babySleep: 'assets/art/char/baby-sleep.png',
  kgIdle: 'subpackages/stage-kg/art/char/kg-idle.png',
  uiPanel: 'assets/art/ui/panel.png',
  btnPrimary: 'assets/art/ui/btn-primary.png',
  btnPrimaryDown: 'assets/art/ui/btn-primary-down.png',
  btnSoft: 'assets/art/ui/btn-soft.png',
  btnSoftDown: 'assets/art/ui/btn-soft-down.png',
  icons: 'assets/art/ui/icons.png',
  fxHeart: 'assets/art/fx/heart.png',
  fxSpark: 'assets/art/fx/spark.png',
  fxGlow: 'assets/art/fx/glow.png',
  fxZzz: 'assets/art/fx/zzz.png',
  fxDust: 'assets/art/fx/dust.png',
  shareCard: 'subpackages/album/art/share-card-1080x1920.jpg',
} as const;

/** 12 个基础表情（婴儿） */
export const BABY_FACE = (key: string): string => `assets/art/char/baby/face-${key}.png`;
/** 9 个表情包专用夸张表情（emoji 分包） */
export const EMOJI = (key: string): string => `subpackages/emoji/art/emoji-${key}.png`;

/** 首屏预加载：L0 必需，失败也不阻断玩法（保留色块兜底） */
export const ART_PRELOAD = [
  ART.bgRoomDay,
  ART.bgRoomNight,
  ART.bgRoomSleep,
  ART.babyIdle,
  ART.babySleep,
  ART.uiPanel,
  ART.btnPrimary,
  ART.btnPrimaryDown,
  ART.btnSoft,
  ART.btnSoftDown,
  ART.fxHeart,
  ART.fxSpark,
];
