#!/usr/bin/env node
/**
 * 程序化美术资产生成器（M2 素材批次）：
 * 用 SVG 写死造型 → 无头 Chrome 光栅化 → assets/art/** 下的 PNG/JPEG。
 * 为什么不用图像生成：角色差分需要透明底、跨图一致的比例与线稿，生成模型难以稳定；
 * 程序化方案可复现、可调参、体积可控，且风格与「绘本底 + 表情包魂」一致。
 * 这些仍是 L0–L2 的**可用占位资产**，真人重绘清单见 docs/art-audio-assets.md。
 *
 * 用法：node scripts/gen-art.mjs [--only bg|char|ui|fx|emoji|all]
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'assets', 'art');
const CHROME = process.env.CHROME_PATH || '/opt/google/chrome/chrome';
const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : 'all';
const want = (group) => only === 'all' || only === group;

/** 色板：与 src/ui/theme.ts 同源，保证程序化资产和 UI 配色一致 */
const C = {
  ink: '#3b2f2a',
  sub: '#7a6a5f',
  paper: '#fffaf3',
  cream: '#f7ecdd',
  creamDeep: '#f0dfc8',
  accent: '#d9a27c',
  accentDeep: '#c08a63',
  accentLine: '#b9825f',
  skin: '#f6d3b6',
  skinShade: '#eec0a0',
  blush: '#eeb0a0',
  green: '#8fae7e',
  greenDeep: '#6f8f61',
  blue: '#a9c3cf',
  blueDeep: '#7c9dab',
  pink: '#e7b9ae',
  yellow: '#f0cd8a',
  red: '#d9614f',
  floor: '#e8d3ba',
  wood: '#d3a97e',
  woodDeep: '#b98a5f',
  night: '#3a4358',
  nightDeep: '#2c3446',
  moon: '#f3e2b8',
};

const DEFS = `
<defs>
  <filter id="grain" x="0" y="0" width="100%" height="100%">
    <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="3" stitchTiles="stitch"/>
    <feColorMatrix type="saturate" values="0"/>
  </filter>
  <filter id="soft" x="-40%" y="-40%" width="180%" height="180%">
    <feGaussianBlur stdDeviation="16"/>
  </filter>
  <filter id="soft8" x="-40%" y="-40%" width="180%" height="180%">
    <feGaussianBlur stdDeviation="7"/>
  </filter>
  <radialGradient id="glowWarm" cx="50%" cy="50%" r="50%">
    <stop offset="0%" stop-color="#ffe2b0" stop-opacity="0.85"/>
    <stop offset="55%" stop-color="#f6c98c" stop-opacity="0.28"/>
    <stop offset="100%" stop-color="#f6c98c" stop-opacity="0"/>
  </radialGradient>
  <radialGradient id="glowCool" cx="50%" cy="50%" r="50%">
    <stop offset="0%" stop-color="#dfe9ff" stop-opacity="0.55"/>
    <stop offset="100%" stop-color="#dfe9ff" stop-opacity="0"/>
  </radialGradient>
  <linearGradient id="wallDay" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#fdf6e9"/>
    <stop offset="100%" stop-color="#f2e2cd"/>
  </linearGradient>
  <linearGradient id="wallNight" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#404a61"/>
    <stop offset="100%" stop-color="#333c50"/>
  </linearGradient>
  <linearGradient id="skyDusk" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#2f3d56"/>
    <stop offset="70%" stop-color="#4a5a74"/>
    <stop offset="100%" stop-color="#6d6f83"/>
  </linearGradient>
  <linearGradient id="skyDay" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#cfe6ee"/>
    <stop offset="65%" stop-color="#e8eee2"/>
    <stop offset="100%" stop-color="#f7e9cf"/>
  </linearGradient>
  <linearGradient id="btnWarm" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#e9b892"/>
    <stop offset="55%" stop-color="#dcab84"/>
    <stop offset="100%" stop-color="#cf966d"/>
  </linearGradient>
  <linearGradient id="btnWarmDown" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#c58c66"/>
    <stop offset="100%" stop-color="#b57c56"/>
  </linearGradient>
  <linearGradient id="btnSoft" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#fff8ee"/>
    <stop offset="100%" stop-color="#f3e2cf"/>
  </linearGradient>
  <linearGradient id="btnSoftDown" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#efdcc7"/>
    <stop offset="100%" stop-color="#e3cdb4"/>
  </linearGradient>
  <linearGradient id="blanket" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#f0d4bf"/>
    <stop offset="100%" stop-color="#e0b99f"/>
  </linearGradient>
</defs>`;

const svgDoc = (w, h, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${DEFS}${body}</svg>`;

const grain = (w, h, opacity = 0.12) =>
  `<rect width="${w}" height="${h}" filter="url(#grain)" opacity="${opacity}" style="mix-blend-mode:multiply"/>`;

/* ---------------------------------------------------------------- 背景 */

/** 婴儿房（白天 / 夜晚共用构图，换色板与光源） */
function babyRoom(night) {
  const wall = night ? 'url(#wallNight)' : 'url(#wallDay)';
  const ink = night ? '#20283a' : C.ink;
  const floor = night ? '#39425a' : C.floor;
  const wood = night ? '#8d6f55' : C.wood;
  const woodDeep = night ? '#6f5742' : C.woodDeep;
  const line = night ? 'rgba(20,26,38,0.55)' : 'rgba(59,47,42,0.55)';
  return `
  <rect width="750" height="1334" fill="${wall}"/>
  <!-- 窗与光 -->
  <g>
    <rect x="446" y="128" width="240" height="312" rx="18" fill="${night ? '#5d6d88' : '#e7d4bd'}" stroke="${line}" stroke-width="5"/>
    <rect x="462" y="144" width="208" height="280" rx="10" fill="${night ? 'url(#skyDusk)' : 'url(#skyDay)'}"/>
    ${night
      ? `<circle cx="596" cy="222" r="38" fill="${C.moon}" opacity="0.92"/>
         <circle cx="582" cy="212" r="8" fill="#e6d3a3" opacity="0.7"/>
         <circle cx="610" cy="238" r="5" fill="#e6d3a3" opacity="0.6"/>
         ${[
           [500, 190],
           [520, 250],
           [548, 176],
           [636, 300],
           [508, 330],
           [612, 350],
           [560, 300],
         ]
           .map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="${i % 2 ? 2.4 : 3.4}" fill="#f7eccd" opacity="0.85"/>`)
           .join('')}`
      : `<circle cx="628" cy="196" r="30" fill="#f7df9e" opacity="0.95"/>
         <g fill="#ffffff" opacity="0.9">
           <ellipse cx="536" cy="236" rx="30" ry="15"/><ellipse cx="558" cy="228" rx="20" ry="14"/>
           <ellipse cx="516" cy="230" rx="16" ry="11"/>
         </g>
         <path d="M462 380 Q 540 340 600 372 T 670 356 L 670 424 L 462 424 Z" fill="#bcd6bd" opacity="0.85"/>`}
    <rect x="560" y="144" width="8" height="280" fill="${night ? '#4c5b74' : '#e7d4bd'}" opacity="0.9"/>
    <rect x="462" y="278" width="208" height="8" fill="${night ? '#4c5b74' : '#e7d4bd'}" opacity="0.9"/>
    <rect x="446" y="440" width="240" height="14" rx="7" fill="${night ? '#6f5742' : '#e2cdb3'}" stroke="${line}" stroke-width="3"/>
    ${night ? '' : `<path d="M470 452 L 700 452 L 640 980 L 520 980 Z" fill="#ffe7bd" opacity="0.22"/>`}
  </g>
  <!-- 窗帘 -->
  <path d="M406 120 q 34 90 18 200 q -12 76 6 126 q 26 -10 40 -66 q 18 -120 -2 -260 Z" fill="${night ? '#4d5670' : '#e8c4b4'}" opacity="0.95"/>
  <path d="M446 118 q -22 96 -6 214" stroke="${line}" stroke-width="3" fill="none" opacity="0.5"/>
  <circle cx="452" cy="112" r="8" fill="${night ? '#8a93ab' : C.woodDeep}"/>
  <!-- 墙贴 -->
  <g opacity="${night ? 0.75 : 0.9}">
    <path d="M120 300 q 20 -26 42 -4 q 12 -22 34 -4 q 20 16 -2 30 l -56 0 q -24 -6 -18 -22 Z" fill="${night ? '#55617c' : '#ffffff'}" stroke="${line}" stroke-width="3"/>
    <path d="M214 380 q 14 -18 30 -3 q 9 -16 25 -3 q 15 12 -2 22 l -40 0 q -18 -4 -13 -16 Z" fill="${night ? '#4f5a73' : '#ffffff'}" stroke="${line}" stroke-width="3"/>
    <path d="M96 190 l 8 20 l 22 2 l -17 15 l 5 22 l -18 -12 l -18 12 l 5 -22 l -17 -15 l 22 -2 Z" fill="${night ? '#c9b97e' : '#f3d79b'}" opacity="0.9"/>
    <path d="M300 210 l 6 15 l 16 1 l -13 11 l 4 16 l -13 -9 l -13 9 l 4 -16 l -13 -11 l 16 -1 Z" fill="${night ? '#c9b97e' : '#f3d79b'}" opacity="0.8"/>
  </g>
  <!-- 地板 -->
  <rect y="980" width="750" height="354" fill="${floor}"/>
  <rect y="972" width="750" height="16" fill="${night ? '#5b4a3b' : '#dcc2a2'}"/>
  <g stroke="${night ? 'rgba(30,36,50,0.35)' : 'rgba(163,131,99,0.35)'}" stroke-width="3">
    <path d="M0 1070 H750"/><path d="M0 1168 H750"/><path d="M0 1268 H750"/>
    <path d="M180 1070 V1168"/><path d="M470 1070 V1168"/><path d="M90 1168 V1268"/><path d="M600 1168 V1268"/>
  </g>
  ${night ? '<circle cx="368" cy="1108" r="330" fill="url(#glowWarm)" opacity="0.18"/>' : ''}
  <!-- 地毯 -->
  <ellipse cx="472" cy="1188" rx="232" ry="96" fill="${night ? '#55607a' : '#e9c6b4'}"/>
  <ellipse cx="472" cy="1188" rx="196" ry="76" fill="none" stroke="${night ? '#7b87a2' : '#f6ddcd'}" stroke-width="6" stroke-dasharray="16 16"/>
  <!-- 婴儿床 -->
  <g>
    <rect x="66" y="790" width="352" height="34" rx="14" fill="${wood}" stroke="${line}" stroke-width="5"/>
    <rect x="54" y="816" width="376" height="26" rx="12" fill="${woodDeep}" opacity="0.9"/>
    <rect x="52" y="880" width="382" height="120" rx="16" fill="${night ? '#4c5872' : '#fff5e6'}" stroke="${line}" stroke-width="5"/>
    <rect x="62" y="860" width="362" height="34" rx="14" fill="${wood}" stroke="${line}" stroke-width="5"/>
    ${Array.from({ length: 8 })
      .map((_, i) => `<rect x="${84 + i * 44}" y="856" width="12" height="150" rx="6" fill="${woodDeep}" opacity="0.85"/>`)
      .join('')}
    <rect x="52" y="1000" width="382" height="28" rx="12" fill="${woodDeep}" stroke="${line}" stroke-width="4"/>
    <rect x="72" y="1028" width="18" height="58" rx="8" fill="${wood}" stroke="${line}" stroke-width="4"/>
    <rect x="396" y="1028" width="18" height="58" rx="8" fill="${wood}" stroke="${line}" stroke-width="4"/>
    <circle cx="440" cy="1120" r="26" fill="${night ? '#6a7794' : C.red}" stroke="${line}" stroke-width="4"/>
    <ellipse cx="440" cy="1172" rx="30" ry="10" fill="rgba(40,30,24,0.14)"/>
  </g>
  <!-- 床头摇铃 -->
  <g stroke="${line}" stroke-width="4" fill="none">
    <path d="M368 640 q 6 -120 -34 -156"/>
    <path d="M334 484 l -46 22"/><path d="M334 484 l 40 26"/>
  </g>
  <g>
    <path d="M288 512 l 6 16 l 16 2 l -12 11 l 4 16 l -14 -9 l -14 9 l 4 -16 l -12 -11 l 16 -2 Z" fill="${night ? '#cbbd8a' : '#f3d79b'}" stroke="${line}" stroke-width="3"/>
    <circle cx="374" cy="516" r="14" fill="${night ? '#7c88a4' : C.blue}" stroke="${line}" stroke-width="3"/>
    <path d="M334 484 l -4 -22" stroke="${line}" stroke-width="3"/>
  </g>
  <!-- 玩具架 -->
  <g>
    <rect x="520" y="548" width="190" height="18" rx="8" fill="${wood}" stroke="${line}" stroke-width="4"/>
    <rect x="520" y="676" width="190" height="18" rx="8" fill="${wood}" stroke="${line}" stroke-width="4"/>
    <rect x="520" y="548" width="14" height="150" fill="${woodDeep}"/>
    <rect x="696" y="548" width="14" height="150" fill="${woodDeep}"/>
    <rect x="548" y="590" width="42" height="58" rx="8" fill="${night ? '#6d7894' : '#c9d9e6'}" stroke="${line}" stroke-width="3"/>
    <rect x="600" y="606" width="38" height="42" rx="8" fill="${night ? '#b7a06e' : '#f3d79b'}" stroke="${line}" stroke-width="3"/>
    <circle cx="668" cy="618" r="24" fill="${night ? '#9d8570' : C.red}" stroke="${line}" stroke-width="3"/>
    <path d="M540 676 q 14 -30 30 -6 q 18 -26 34 6 Z" fill="${night ? '#6d7894' : C.green}" stroke="${line}" stroke-width="3"/>
  </g>
  <!-- 夜灯 / 阳光 */
  ${night
    ? `<g>
        <circle cx="214" cy="1088" r="120" fill="url(#glowWarm)" opacity="0.75"/>
        <rect x="186" y="1112" width="56" height="52" rx="14" fill="#f4d79b" stroke="${line}" stroke-width="4"/>
        <rect x="196" y="1160" width="36" height="12" rx="6" fill="#8b6f52" stroke="${line}" stroke-width="3"/>
      </g>`
    : `<circle cx="640" cy="1036" r="26" fill="${C.pink}" stroke="${line}" stroke-width="4"/>
       <path d="M614 1036 q 26 18 52 0" stroke="${line}" stroke-width="3" fill="none"/>`}
  ${grain(750, 1334, night ? 0.16 : 0.1)}
  <rect width="750" height="1334" fill="url(#glowCool)" opacity="0"/>
  <rect width="750" height="1334" fill="none"/>
  `;
}

/** 哄睡专用近景：夜色房间 + 大床，角色贴图会放在床垫上（M2 表现层） */
function babyRoomSleep() {
  return `
  <rect width="750" height="1334" fill="url(#wallNight)"/>
  <g>
    <rect x="446" y="118" width="236" height="300" rx="18" fill="#5d6d88" stroke="rgba(20,26,38,0.55)" stroke-width="5"/>
    <rect x="462" y="134" width="204" height="268" rx="10" fill="url(#skyDusk)"/>
    <circle cx="590" cy="208" r="36" fill="${C.moon}" opacity="0.92"/>
    ${[
      [500, 180],
      [520, 244],
      [548, 170],
      [636, 292],
      [508, 322],
      [612, 342],
      [560, 294],
    ]
      .map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="${i % 2 ? 2.4 : 3.4}" fill="#f7eccd" opacity="0.85"/>`)
      .join('')}
    <rect x="560" y="134" width="8" height="268" fill="#4c5b74" opacity="0.9"/>
    <rect x="462" y="266" width="204" height="8" fill="#4c5b74" opacity="0.9"/>
    <rect x="446" y="418" width="236" height="14" rx="7" fill="#6f5742" stroke="rgba(20,26,38,0.55)" stroke-width="3"/>
  </g>
  <path d="M404 110 q 34 90 18 200 q -12 76 6 126 q 26 -10 40 -66 q 18 -120 -2 -260 Z" fill="#4d5670" opacity="0.95"/>
  <circle cx="450" cy="104" r="8" fill="#8a93ab"/>
  <g opacity="0.7">
    <path d="M120 300 q 20 -26 42 -4 q 12 -22 34 -4 q 20 16 -2 30 l -56 0 q -24 -6 -18 -22 Z" fill="#4f5a73" stroke="rgba(20,26,38,0.55)" stroke-width="3"/>
    <path d="M96 190 l 8 20 l 22 2 l -17 15 l 5 22 l -18 -12 l -18 12 l 5 -22 l -17 -15 l 22 -2 Z" fill="#c9b97e"/>
  </g>
  <rect y="1010" width="750" height="324" fill="#39425a"/>
  <rect y="1002" width="750" height="16" fill="#5b4a3b"/>
  <g stroke="rgba(30,36,50,0.35)" stroke-width="3">
    <path d="M0 1100 H750"/><path d="M0 1200 H750"/><path d="M180 1100 V1200"/><path d="M470 1100 V1200"/>
  </g>
  <circle cx="375" cy="880" r="330" fill="url(#glowWarm)" opacity="0.14"/>
  <!-- 床：床头 + 床垫 + 枕头 -->
  <g>
    <rect x="66" y="676" width="618" height="70" rx="26" fill="#6f5742" stroke="rgba(20,26,38,0.55)" stroke-width="5"/>
    <rect x="46" y="742" width="658" height="248" rx="30" fill="#f3e3cf" stroke="rgba(20,26,38,0.55)" stroke-width="6"/>
    <rect x="58" y="756" width="634" height="52" rx="24" fill="#fff6e8" opacity="0.65"/>
    <path d="M84 792 q 34 -34 92 -26 q 58 8 62 44 l -154 0 Z" fill="#fff6e8" stroke="rgba(20,26,38,0.4)" stroke-width="4"/>
    <path d="M420 986 q 40 -88 150 -92 q 98 -4 104 58 l 6 34 l -260 0 Z" fill="#55607a" stroke="rgba(20,26,38,0.55)" stroke-width="5" opacity="0.9"/>
    <rect x="88" y="990" width="26" height="66" rx="10" fill="#6f5742"/>
    <rect x="636" y="990" width="26" height="66" rx="10" fill="#6f5742"/>
  </g>
  <ellipse cx="430" cy="1176" rx="222" ry="70" fill="#4c5872" opacity="0.85"/>
  <circle cx="164" cy="1128" r="118" fill="url(#glowWarm)" opacity="0.4"/>
  <rect x="140" y="1150" width="48" height="46" rx="12" fill="#f4d79b" stroke="rgba(20,26,38,0.5)" stroke-width="3"/>
  ${grain(750, 1334, 0.16)}
  `;
}

/** 户外：推车晒太阳（L1） */
function outdoorPark() {
  return `
  <rect width="750" height="1334" fill="url(#skyDay)"/>
  <circle cx="596" cy="190" r="64" fill="#f7df9e" opacity="0.9"/>
  <circle cx="596" cy="190" r="96" fill="url(#glowWarm)" opacity="0.55"/>
  <g fill="#ffffff" opacity="0.92">
    <ellipse cx="180" cy="220" rx="62" ry="28"/><ellipse cx="226" cy="206" rx="40" ry="24"/>
    <ellipse cx="138" cy="212" rx="30" ry="20"/>
    <ellipse cx="520" cy="320" rx="52" ry="22"/><ellipse cx="558" cy="308" rx="32" ry="18"/>
  </g>
  <!-- 远山与草地 -->
  <path d="M0 620 Q 150 520 320 606 T 750 588 L 750 1334 L 0 1334 Z" fill="#a9c39a"/>
  <path d="M0 700 Q 180 620 380 690 T 750 660 L 750 1334 L 0 1334 Z" fill="#93b487"/>
  <path d="M0 980 Q 220 920 430 968 T 750 940 L 750 1334 L 0 1334 Z" fill="#84a878"/>
  <!-- 小路 -->
  <path d="M300 1334 Q 330 1080 400 980 Q 430 940 470 926 L 560 926 Q 520 980 500 1080 Q 470 1200 470 1334 Z" fill="#e6d3b6"/>
  <path d="M320 1334 Q 352 1090 418 986" stroke="#d3bb9a" stroke-width="6" fill="none" opacity="0.7"/>
  <!-- 树 -->
  <g>
    <rect x="120" y="760" width="28" height="180" rx="12" fill="${C.woodDeep}"/>
    <circle cx="134" cy="700" r="96" fill="#7fa274"/>
    <circle cx="86" cy="740" r="62" fill="#8fb183"/>
    <circle cx="186" cy="746" r="58" fill="#8fb183"/>
    <circle cx="404" cy="742" r="72" fill="#7fa274"/>
    <rect x="392" y="800" width="24" height="140" rx="10" fill="${C.woodDeep}"/>
    <circle cx="686" cy="790" r="84" fill="#8fb183"/>
    <rect x="676" y="856" width="22" height="120" rx="10" fill="${C.woodDeep}"/>
  </g>
  <!-- 长椅 -->
  <g>
    <rect x="536" y="1010" width="180" height="18" rx="8" fill="${C.wood}" stroke="${C.ink}" stroke-width="4"/>
    <rect x="540" y="1062" width="172" height="16" rx="8" fill="${C.wood}" stroke="${C.ink}" stroke-width="4"/>
    <rect x="552" y="1028" width="12" height="96" fill="${C.woodDeep}"/>
    <rect x="688" y="1028" width="12" height="96" fill="${C.woodDeep}"/>
  </g>
  <!-- 推车 -->
  <g>
    <path d="M150 940 q 10 -74 96 -74 l 96 0 q -8 74 -58 96 l -104 0 q -30 -6 -30 -22 Z" fill="#f3e3cf" stroke="${C.ink}" stroke-width="6"/>
    <path d="M180 880 q 40 -30 96 -18" stroke="#e0c6ac" stroke-width="8" fill="none"/>
    <circle cx="186" cy="1010" r="30" fill="none" stroke="${C.ink}" stroke-width="7"/>
    <circle cx="326" cy="1010" r="30" fill="none" stroke="${C.ink}" stroke-width="7"/>
    <path d="M336 878 q 44 -30 58 -8" stroke="${C.ink}" stroke-width="8" fill="none" stroke-linecap="round"/>
    <circle cx="230" cy="866" r="40" fill="${C.skin}" stroke="${C.ink}" stroke-width="5"/>
    <path d="M204 852 q 14 -26 40 -10" stroke="${C.ink}" stroke-width="7" fill="none" stroke-linecap="round"/>
    <circle cx="216" cy="868" r="5" fill="${C.ink}"/><circle cx="244" cy="868" r="5" fill="${C.ink}"/>
    <path d="M222 884 q 10 8 20 0" stroke="${C.ink}" stroke-width="4" fill="none" stroke-linecap="round"/>
    <ellipse cx="208" cy="882" rx="8" ry="5" fill="${C.blush}" opacity="0.8"/>
    <ellipse cx="252" cy="882" rx="8" ry="5" fill="${C.blush}" opacity="0.8"/>
  </g>
  <!-- 花与草 -->
  <g>
    ${[
      [90, 1180],
      [170, 1250],
      [640, 1200],
      [590, 1280],
      [700, 1140],
      [420, 1210],
    ]
      .map(
        ([x, y]) =>
          `<g><path d="M${x} ${y} q 4 18 0 26" stroke="${C.greenDeep}" stroke-width="4" fill="none"/>
           <circle cx="${x}" cy="${y - 6}" r="9" fill="${C.pink}"/><circle cx="${x}" cy="${y - 6}" r="4" fill="${C.yellow}"/></g>`,
      )
      .join('')}
  </g>
  <!-- 小鸟 -->
  <g stroke="${C.sub}" stroke-width="4" fill="none" stroke-linecap="round" opacity="0.8">
    <path d="M330 250 q 12 -12 24 0 q 12 -12 24 0"/>
    <path d="M420 200 q 10 -10 20 0 q 10 -10 20 0"/>
  </g>
  ${grain(750, 1334, 0.1)}
  `;
}

/** 幼儿园：门口 + 滑梯（L2，stage-kg 分包） */
function kindergarten() {
  return `
  <rect width="750" height="1334" fill="url(#skyDay)"/>
  <circle cx="150" cy="180" r="54" fill="#f7df9e" opacity="0.9"/>
  <g fill="#ffffff" opacity="0.9">
    <ellipse cx="470" cy="200" rx="66" ry="26"/><ellipse cx="520" cy="188" rx="40" ry="20"/>
  </g>
  <path d="M0 620 Q 200 540 420 610 T 750 590 L 750 1334 L 0 1334 Z" fill="#a7c29b"/>
  <path d="M0 940 Q 240 880 460 930 T 750 910 L 750 1334 L 0 1334 Z" fill="#8cae80"/>
  <!-- 教学楼 -->
  <g>
    <rect x="90" y="360" width="520" height="420" rx="18" fill="#f6e4cd" stroke="${C.ink}" stroke-width="6"/>
    <path d="M60 366 L 350 248 L 640 366 Z" fill="#d98b6a" stroke="${C.ink}" stroke-width="6" stroke-linejoin="round"/>
    <rect x="292" y="510" width="116" height="270" rx="12" fill="${C.wood}" stroke="${C.ink}" stroke-width="5"/>
    <circle cx="392" cy="650" r="7" fill="${C.ink}"/>
    <g>
      ${[130, 200, 270, 430, 500, 570]
        .map(
          (x) =>
            `<rect x="${x}" y="424" width="54" height="64" rx="8" fill="#bcd8e3" stroke="${C.ink}" stroke-width="4"/>
             <path d="M${x + 27} 424 V 488 M${x} 456 H ${x + 54}" stroke="${C.ink}" stroke-width="3" opacity="0.6"/>`,
        )
        .join('')}
    </g>
    <rect x="292" y="500" width="116" height="18" rx="8" fill="#e6cbb0"/>
  </g>
  <!-- 滑梯 -->
  <g>
    <path d="M540 760 q 12 -90 84 -96 l 30 0 q 26 6 22 32 l -10 64 Z" fill="#a9c3cf" stroke="${C.ink}" stroke-width="5"/>
    <path d="M560 760 q 24 -64 96 -66" stroke="#cfe0e7" stroke-width="10" fill="none"/>
    <rect x="618" y="700" width="16" height="150" fill="${C.woodDeep}"/>
    <rect x="678" y="700" width="16" height="150" fill="${C.woodDeep}"/>
    <path d="M540 760 L 520 830 L 660 830 L 690 760" fill="#f0d9b5" stroke="${C.ink}" stroke-width="5" stroke-linejoin="round"/>
  </g>
  <!-- 栅栏 -->
  <g stroke="${C.woodDeep}" stroke-width="10" fill="none" stroke-linecap="round">
    <path d="M40 900 V 830"/><path d="M96 900 V 830"/><path d="M152 900 V 830"/>
    <path d="M40 856 H 164"/>
  </g>
  <!-- 路 -->
  <path d="M250 1334 Q 300 1120 340 980 L 470 980 Q 440 1140 430 1334 Z" fill="#e6d3b6"/>
  <!-- 树 -->
  <circle cx="680" cy="560" r="86" fill="#7fa274"/>
  <rect x="668" y="620" width="24" height="120" rx="10" fill="${C.woodDeep}"/>
  ${grain(750, 1334, 0.1)}
  `;
}

/* ---------------------------------------------------------------- 角色 */

/** 婴儿：坐姿（主界面 / 哄睡待机） */
function babyIdle() {
  return `
  <ellipse cx="200" cy="492" rx="124" ry="18" fill="rgba(59,47,42,0.10)"/>
  <!-- 身体 -->
  <path d="M110 306 q 0 -58 50 -70 l 80 0 q 50 12 50 70 l 0 74 q 0 58 -56 58 l -68 0 q -56 0 -56 -58 Z"
        fill="${C.paper}" stroke="${C.ink}" stroke-width="6"/>
  <path d="M150 240 q 50 26 100 0" stroke="${C.ink}" stroke-width="5" fill="none" opacity="0.6"/>
  <circle cx="200" cy="330" r="6" fill="${C.accentDeep}" opacity="0.8"/>
  <circle cx="200" cy="368" r="6" fill="${C.accentDeep}" opacity="0.8"/>
  <path d="M122 372 q 26 12 40 -4" stroke="${C.ink}" stroke-width="3" fill="none" opacity="0.35"/>
  <!-- 腿 -->
  <ellipse cx="152" cy="446" rx="38" ry="24" fill="${C.skin}" stroke="${C.ink}" stroke-width="5"/>
  <ellipse cx="250" cy="446" rx="38" ry="24" fill="${C.skin}" stroke="${C.ink}" stroke-width="5"/>
  <!-- 手臂 -->
  <circle cx="96" cy="330" r="32" fill="${C.skin}" stroke="${C.ink}" stroke-width="5"/>
  <circle cx="304" cy="336" r="32" fill="${C.skin}" stroke="${C.ink}" stroke-width="5"/>
  <!-- 头 -->
  <circle cx="200" cy="150" r="100" fill="${C.skin}" stroke="${C.ink}" stroke-width="6"/>
  <circle cx="100" cy="166" r="16" fill="${C.skin}" stroke="${C.ink}" stroke-width="5"/>
  <circle cx="300" cy="166" r="16" fill="${C.skin}" stroke="${C.ink}" stroke-width="5"/>
  <!-- 头发 -->
  <path d="M112 128 q 14 -74 88 -76 q 76 4 88 76 q -26 -34 -88 -34 q -60 0 -88 34 Z" fill="${C.ink}" opacity="0.92"/>
  <path d="M196 54 q 20 -34 44 -18" stroke="${C.ink}" stroke-width="9" fill="none" stroke-linecap="round"/>
  <!-- 五官 -->
  <ellipse cx="166" cy="156" rx="13" ry="16" fill="${C.ink}"/>
  <ellipse cx="234" cy="156" rx="13" ry="16" fill="${C.ink}"/>
  <circle cx="162" cy="150" r="4.5" fill="#ffffff"/>
  <circle cx="230" cy="150" r="4.5" fill="#ffffff"/>
  <ellipse cx="136" cy="190" rx="17" ry="10" fill="${C.blush}" opacity="0.75"/>
  <ellipse cx="264" cy="190" rx="17" ry="10" fill="${C.blush}" opacity="0.75"/>
  <path d="M186 190 q 14 12 28 0" stroke="${C.ink}" stroke-width="5" fill="none" stroke-linecap="round"/>
  <!-- 红球（单一高饱和点缀） -->
  <circle cx="304" cy="356" r="28" fill="${C.red}" stroke="${C.ink}" stroke-width="5"/>
  <path d="M288 344 q 10 -10 22 -4" stroke="#ffffff" stroke-width="5" fill="none" stroke-linecap="round" opacity="0.7"/>
  `;
}

/** 婴儿：睡觉（哄睡场景，毯子盖住身体） */
function babySleep() {
  return `
  <ellipse cx="240" cy="330" rx="170" ry="20" fill="rgba(20,24,38,0.22)"/>
  <!-- 枕头 -->
  <path d="M56 268 q -6 -46 46 -48 l 68 0 q 34 4 30 44 l -4 26 l -140 0 Z" fill="#fff6e8" stroke="${C.ink}" stroke-width="5"/>
  <!-- 毯子 -->
  <path d="M168 312 q 30 -150 200 -156 q 116 -2 120 94 q 4 48 -20 62 l -300 0 Z" fill="url(#blanket)" stroke="${C.ink}" stroke-width="6"/>
  <path d="M206 306 q 26 -112 158 -122" stroke="#f7e1cf" stroke-width="8" fill="none" opacity="0.85"/>
  <g fill="${C.yellow}" opacity="0.85">
    <path d="M268 232 l 6 13 l 14 1 l -11 9 l 3 14 l -12 -8 l -12 8 l 3 -14 l -11 -9 l 14 -1 Z"/>
    <path d="M372 206 l 5 11 l 12 1 l -9 8 l 3 12 l -11 -7 l -10 7 l 3 -12 l -9 -8 l 12 -1 Z"/>
    <circle cx="330" cy="286" r="5"/>
  </g>
  <!-- 头 -->
  <circle cx="150" cy="228" r="78" fill="${C.skin}" stroke="${C.ink}" stroke-width="6"/>
  <circle cx="78" cy="240" r="13" fill="${C.skin}" stroke="${C.ink}" stroke-width="4"/>
  <!-- 睡帽 -->
  <path d="M78 190 q 22 -88 96 -66 q 40 10 30 50 q -22 -26 -70 -22 q -34 4 -56 38 Z" fill="#f3d79b" stroke="${C.ink}" stroke-width="5"/>
  <path d="M88 178 q -28 -36 -2 -52 q 22 -12 26 16" fill="#f0c9b6" stroke="${C.ink}" stroke-width="5"/>
  <circle cx="86" cy="124" r="14" fill="${C.paper}" stroke="${C.ink}" stroke-width="4"/>
  <!-- 五官（睡） -->
  <path d="M112 228 q 14 12 30 0" stroke="${C.ink}" stroke-width="6" fill="none" stroke-linecap="round"/>
  <path d="M164 228 q 14 12 30 0" stroke="${C.ink}" stroke-width="6" fill="none" stroke-linecap="round"/>
  <ellipse cx="104" cy="256" rx="14" ry="8" fill="${C.blush}" opacity="0.7"/>
  <ellipse cx="196" cy="256" rx="14" ry="8" fill="${C.blush}" opacity="0.7"/>
  <path d="M144 262 q 10 8 18 2" stroke="${C.ink}" stroke-width="5" fill="none" stroke-linecap="round"/>
  `;
}

/** 幼儿园孩子：背书包（L2） */
function kgKid() {
  return `
  <ellipse cx="210" cy="596" rx="110" ry="16" fill="rgba(59,47,42,0.10)"/>
  <!-- 书包 -->
  <rect x="264" y="300" width="96" height="148" rx="34" fill="${C.green}" stroke="${C.ink}" stroke-width="6"/>
  <rect x="284" y="340" width="58" height="44" rx="14" fill="${C.greenDeep}" stroke="${C.ink}" stroke-width="4"/>
  <path d="M288 300 q -10 -34 16 -44" stroke="${C.ink}" stroke-width="8" fill="none"/>
  <!-- 腿 -->
  <rect x="152" y="470" width="44" height="110" rx="22" fill="#8ea9b8" stroke="${C.ink}" stroke-width="5"/>
  <rect x="226" y="470" width="44" height="110" rx="22" fill="#8ea9b8" stroke="${C.ink}" stroke-width="5"/>
  <ellipse cx="168" cy="586" rx="34" ry="18" fill="${C.red}" stroke="${C.ink}" stroke-width="5"/>
  <ellipse cx="248" cy="586" rx="34" ry="18" fill="${C.red}" stroke="${C.ink}" stroke-width="5"/>
  <!-- 身体 -->
  <path d="M126 318 q 0 -56 60 -58 l 48 0 q 60 2 60 58 l 0 96 q 0 50 -54 50 l -60 0 q -54 0 -54 -50 Z"
        fill="#f6dfb2" stroke="${C.ink}" stroke-width="6"/>
  <path d="M164 300 l 0 -18 M256 300 l 0 -18" stroke="${C.ink}" stroke-width="6"/>
  <rect x="176" y="382" width="68" height="46" rx="14" fill="#eacb96" stroke="${C.ink}" stroke-width="4"/>
  <!-- 手臂 -->
  <circle cx="118" cy="368" r="28" fill="${C.skin}" stroke="${C.ink}" stroke-width="5"/>
  <circle cx="302" cy="368" r="28" fill="${C.skin}" stroke="${C.ink}" stroke-width="5"/>
  <!-- 头 -->
  <circle cx="210" cy="182" r="92" fill="${C.skin}" stroke="${C.ink}" stroke-width="6"/>
  <circle cx="118" cy="194" r="14" fill="${C.skin}" stroke="${C.ink}" stroke-width="4"/>
  <circle cx="302" cy="194" r="14" fill="${C.skin}" stroke="${C.ink}" stroke-width="4"/>
  <!-- 蘑菇头 -->
  <path d="M120 162 q 4 -74 90 -74 q 86 0 90 74 q -22 -30 -90 -30 q -66 0 -90 30 Z" fill="${C.ink}" opacity="0.92"/>
  <path d="M210 88 q 22 -26 40 -8" stroke="${C.ink}" stroke-width="8" fill="none" stroke-linecap="round"/>
  <!-- 五官 -->
  <ellipse cx="180" cy="188" rx="12" ry="15" fill="${C.ink}"/>
  <ellipse cx="242" cy="188" rx="12" ry="15" fill="${C.ink}"/>
  <circle cx="176" cy="182" r="4" fill="#ffffff"/>
  <circle cx="238" cy="182" r="4" fill="#ffffff"/>
  <ellipse cx="150" cy="218" rx="15" ry="9" fill="${C.blush}" opacity="0.7"/>
  <ellipse cx="272" cy="218" rx="15" ry="9" fill="${C.blush}" opacity="0.7"/>
  <path d="M196 222 q 14 14 30 0" stroke="${C.ink}" stroke-width="5" fill="none" stroke-linecap="round"/>
  <!-- 创可贴：小细节 -->
  <rect x="250" y="228" width="34" height="12" rx="6" fill="#f4c8b8" stroke="${C.ink}" stroke-width="3" transform="rotate(18 267 234)"/>
  `;
}

/* ---------------------------------------------------------------- 表情 */

function eye(cx, cy, rx, ry) {
  return `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${C.ink}"/><circle cx="${cx - rx * 0.3}" cy="${cy - ry * 0.35}" r="4" fill="#ffffff"/>`;
}
function eyeArc(cx, cy, up = true) {
  return `<path d="M${cx - 15} ${cy} Q ${cx} ${cy + (up ? -16 : 16)} ${cx + 15} ${cy}" stroke="${C.ink}" stroke-width="7" fill="none" stroke-linecap="round"/>`;
}
const HEAD = `
  <circle cx="120" cy="120" r="92" fill="${C.skin}" stroke="${C.ink}" stroke-width="5"/>
  <circle cx="30" cy="132" r="14" fill="${C.skin}" stroke="${C.ink}" stroke-width="4"/>
  <circle cx="210" cy="132" r="14" fill="${C.skin}" stroke="${C.ink}" stroke-width="4"/>
  <path d="M40 104 q 6 -64 80 -66 q 76 2 80 66 q -22 -26 -80 -26 q -56 0 -80 26 Z" fill="${C.ink}" opacity="0.92"/>
  <path d="M116 42 q 16 -26 34 -12" stroke="${C.ink}" stroke-width="7" fill="none" stroke-linecap="round"/>`;

const BLUSH = `
  <ellipse cx="62" cy="150" rx="15" ry="9" fill="${C.blush}" opacity="0.75"/>
  <ellipse cx="178" cy="150" rx="15" ry="9" fill="${C.blush}" opacity="0.75"/>`;

const MOUTH_SMILE = `<path d="M104 158 q 16 16 32 0" stroke="${C.ink}" stroke-width="6" fill="none" stroke-linecap="round"/>`;
const MOUTH_FLAT = `<path d="M104 164 l 32 0" stroke="${C.ink}" stroke-width="6" fill="none" stroke-linecap="round"/>`;

function faceBody(kind) {
  switch (kind) {
    case 'smile':
      return `${BLUSH}${eyeArc(88, 118)}${eyeArc(152, 118)}${MOUTH_SMILE}`;
    case 'laugh':
      return `${BLUSH}${eyeArc(88, 116)}${eyeArc(152, 116)}
        <path d="M94 152 q 26 40 52 0 q -26 12 -52 0 Z" fill="#8a4a42" stroke="${C.ink}" stroke-width="5" stroke-linejoin="round"/>
        <path d="M110 168 q 10 12 20 0" fill="${C.pink}"/>
        <path d="M46 92 l -18 -12 M194 92 l 18 -12" stroke="${C.ink}" stroke-width="5" stroke-linecap="round" opacity="0.7"/>`;
    case 'sad':
      return `${BLUSH}
        <ellipse cx="88" cy="120" rx="11" ry="14" fill="${C.ink}"/>
        <ellipse cx="152" cy="120" rx="11" ry="14" fill="${C.ink}"/>
        <path d="M66 96 q 20 -12 40 -2 M134 94 q 20 -10 40 2" stroke="${C.ink}" stroke-width="6" fill="none" stroke-linecap="round"/>
        <path d="M106 170 q 14 -14 28 0" stroke="${C.ink}" stroke-width="6" fill="none" stroke-linecap="round"/>`;
    case 'proud':
      return `${BLUSH}
        <path d="M72 116 q 16 -10 32 0" stroke="${C.ink}" stroke-width="7" fill="none" stroke-linecap="round"/>
        <path d="M136 116 q 16 -10 32 0" stroke="${C.ink}" stroke-width="7" fill="none" stroke-linecap="round"/>
        <path d="M104 162 q 20 10 34 -6" stroke="${C.ink}" stroke-width="6" fill="none" stroke-linecap="round"/>
        <path d="M186 74 l 6 14 l 15 1 l -12 10 l 4 15 l -13 -8 l -13 8 l 4 -15 l -12 -10 l 15 -1 Z" fill="${C.yellow}" stroke="${C.ink}" stroke-width="3"/>`;
    case 'sleepy':
      return `<ellipse cx="62" cy="150" rx="15" ry="9" fill="${C.blush}" opacity="0.7"/>
        <ellipse cx="178" cy="150" rx="15" ry="9" fill="${C.blush}" opacity="0.7"/>
        ${eyeArc(88, 120, false)}${eyeArc(152, 120, false)}
        <ellipse cx="120" cy="166" rx="8" ry="10" fill="#8a4a42" stroke="${C.ink}" stroke-width="4"/>
        <path d="M188 46 h 18 l -18 20 h 20" stroke="${C.ink}" stroke-width="6" fill="none" stroke-linejoin="round"/>
        <path d="M170 22 h 12 l -12 14 h 13" stroke="${C.ink}" stroke-width="5" fill="none" stroke-linejoin="round"/>`;
    case 'angry':
      return `<ellipse cx="88" cy="120" rx="12" ry="13" fill="${C.ink}"/>
        <ellipse cx="152" cy="120" rx="12" ry="13" fill="${C.ink}"/>
        <path d="M64 94 l 38 12 M176 94 l -38 12" stroke="${C.ink}" stroke-width="7" stroke-linecap="round"/>
        <rect x="100" y="154" width="40" height="18" rx="6" fill="#fff" stroke="${C.ink}" stroke-width="5"/>
        <path d="M100 163 h 40" stroke="${C.ink}" stroke-width="3"/>
        <path d="M196 60 l 12 -12 l 12 12 l -12 12 Z" fill="${C.red}" stroke="${C.ink}" stroke-width="3"/>`;
    case 'surprised':
      return `${BLUSH}
        <circle cx="88" cy="118" r="21" fill="#fff" stroke="${C.ink}" stroke-width="5"/><circle cx="88" cy="118" r="9" fill="${C.ink}"/>
        <circle cx="152" cy="118" r="21" fill="#fff" stroke="${C.ink}" stroke-width="5"/><circle cx="152" cy="118" r="9" fill="${C.ink}"/>
        <path d="M68 88 q 20 -14 40 -4 M132 84 q 20 -10 40 4" stroke="${C.ink}" stroke-width="5" fill="none" stroke-linecap="round"/>
        <ellipse cx="120" cy="164" rx="14" ry="18" fill="#8a4a42" stroke="${C.ink}" stroke-width="5"/>`;
    case 'cry':
      return `${BLUSH}${eyeArc(88, 116)}${eyeArc(152, 116)}
        <path d="M70 128 q -8 34 2 56 q 10 -22 4 -56 Z" fill="#9ec7dd" stroke="${C.ink}" stroke-width="3"/>
        <path d="M170 128 q 8 34 -2 56 q -10 -22 -4 -56 Z" fill="#9ec7dd" stroke="${C.ink}" stroke-width="3"/>
        <path d="M104 168 q 8 -10 16 0 q 8 10 16 0" stroke="${C.ink}" stroke-width="6" fill="none" stroke-linecap="round"/>`;
    case 'guilty':
      return `${BLUSH}
        <ellipse cx="94" cy="120" rx="12" ry="15" fill="${C.ink}"/><circle cx="98" cy="114" r="4" fill="#fff"/>
        <ellipse cx="146" cy="120" rx="12" ry="15" fill="${C.ink}"/><circle cx="150" cy="114" r="4" fill="#fff"/>
        <path d="M70 98 q 18 -8 34 -2 M136 96 q 16 -6 34 2" stroke="${C.ink}" stroke-width="5" fill="none" stroke-linecap="round"/>
        <path d="M104 168 q 8 -8 16 0 q 8 8 16 0" stroke="${C.ink}" stroke-width="5" fill="none" stroke-linecap="round"/>
        <path d="M182 84 q 12 6 8 22 q -14 4 -18 -10 Z" fill="#9ec7dd" stroke="${C.ink}" stroke-width="3"/>`;
    case 'tired':
      return `<path d="M70 118 q 18 10 36 0" stroke="${C.ink}" stroke-width="7" fill="none" stroke-linecap="round"/>
        <path d="M134 118 q 18 10 36 0" stroke="${C.ink}" stroke-width="7" fill="none" stroke-linecap="round"/>
        <path d="M64 134 q 24 8 44 2 M132 136 q 20 6 44 -2" stroke="${C.sub}" stroke-width="3" fill="none" opacity="0.7"/>
        <path d="M106 168 q 14 6 28 0" stroke="${C.ink}" stroke-width="5" fill="none" stroke-linecap="round"/>
        <path d="M190 150 q 16 6 10 18" stroke="${C.sub}" stroke-width="4" fill="none" stroke-linecap="round" opacity="0.7"/>`;
    case 'miss':
      return `${BLUSH}
        <ellipse cx="88" cy="118" rx="14" ry="17" fill="${C.ink}"/><circle cx="83" cy="111" r="5" fill="#fff"/><circle cx="93" cy="122" r="3" fill="#fff"/>
        <ellipse cx="152" cy="118" rx="14" ry="17" fill="${C.ink}"/><circle cx="147" cy="111" r="5" fill="#fff"/><circle cx="157" cy="122" r="3" fill="#fff"/>
        <path d="M104 158 q 16 12 32 0" stroke="${C.ink}" stroke-width="6" fill="none" stroke-linecap="round"/>
        <path d="M186 78 q -14 -10 -22 0 q -8 10 6 20 l 16 12 l 16 -12 q 14 -10 6 -20 q -8 -10 -22 0 Z" fill="${C.pink}" stroke="${C.ink}" stroke-width="3" transform="translate(-8 -4) scale(0.8)"/>`;
    case 'calm':
      return `${BLUSH}${eyeArc(88, 120, false)}${eyeArc(152, 120, false)}${MOUTH_SMILE}`;
    /* ---- 表情包 9 件套（夸张幅度） ---- */
    case 'smug':
      return `<path d="M68 110 q 18 -8 36 -2" stroke="${C.ink}" stroke-width="7" fill="none" stroke-linecap="round"/>
        <path d="M136 108 q 18 -6 36 2" stroke="${C.ink}" stroke-width="7" fill="none" stroke-linecap="round"/>
        <ellipse cx="88" cy="122" rx="10" ry="10" fill="${C.ink}"/>
        <ellipse cx="152" cy="122" rx="10" ry="10" fill="${C.ink}"/>
        <path d="M98 160 q 28 12 48 -16" stroke="${C.ink}" stroke-width="7" fill="none" stroke-linecap="round"/>
        ${BLUSH}
        <path d="M192 62 l 5 12 l 13 1 l -10 8 l 3 13 l -11 -7 l -11 7 l 3 -13 l -10 -8 l 13 -1 Z" fill="${C.yellow}" stroke="${C.ink}" stroke-width="3"/>
        <path d="M40 70 l 12 8 M200 78 l -12 8" stroke="${C.ink}" stroke-width="4" stroke-linecap="round" opacity="0.6"/>`;
    case 'guilty':
      return `<ellipse cx="94" cy="122" rx="13" ry="16" fill="${C.ink}"/><circle cx="99" cy="116" r="4" fill="#fff"/>
        <ellipse cx="146" cy="122" rx="13" ry="16" fill="${C.ink}"/><circle cx="151" cy="116" r="4" fill="#fff"/>
        <path d="M68 96 q 20 -10 38 0 M134 96 q 18 -10 38 0" stroke="${C.ink}" stroke-width="6" fill="none" stroke-linecap="round"/>
        <path d="M102 168 q 9 -10 18 0 q 9 10 18 0" stroke="${C.ink}" stroke-width="6" fill="none" stroke-linecap="round"/>
        <path d="M186 74 q 16 8 10 28 q -18 4 -24 -12 Z" fill="#9ec7dd" stroke="${C.ink}" stroke-width="3"/>
        <ellipse cx="62" cy="152" rx="18" ry="10" fill="${C.blush}" opacity="0.9"/>
        <ellipse cx="178" cy="152" rx="18" ry="10" fill="${C.blush}" opacity="0.9"/>`;
    case 'fake-sleep':
      return `${eyeArc(88, 120, false)}${eyeArc(152, 120, false)}
        <path d="M104 162 q 20 12 34 -4" stroke="${C.ink}" stroke-width="6" fill="none" stroke-linecap="round"/>
        ${BLUSH}
        <path d="M186 52 h 20 l -20 22 h 22" stroke="${C.ink}" stroke-width="6" fill="none" stroke-linejoin="round"/>
        <path d="M162 28 h 13 l -13 15 h 14" stroke="${C.ink}" stroke-width="5" fill="none" stroke-linejoin="round"/>
        <path d="M28 208 q 92 26 184 0 l 0 24 l -184 0 Z" fill="${C.blue}" stroke="${C.ink}" stroke-width="4" opacity="0.9"/>`;
    case 'breakdown':
      return `<path d="M74 106 l 28 28 M102 106 l -28 28 M138 106 l 28 28 M166 106 l -28 28" stroke="${C.ink}" stroke-width="8" stroke-linecap="round"/>
        <path d="M92 158 q 12 -18 28 0 q 12 18 28 0 q -10 30 -28 30 q -20 0 -28 -30 Z" fill="#8a4a42" stroke="${C.ink}" stroke-width="5"/>
        <path d="M66 130 q -8 44 6 66 q 10 -30 2 -66 Z" fill="#9ec7dd" stroke="${C.ink}" stroke-width="3"/>
        <path d="M174 130 q 8 44 -6 66 q -10 -30 -2 -66 Z" fill="#9ec7dd" stroke="${C.ink}" stroke-width="3"/>
        <path d="M196 56 l -16 -18 M200 66 l -22 -8" stroke="${C.ink}" stroke-width="4" stroke-linecap="round"/>`;
    case 'stubborn':
      return `<ellipse cx="88" cy="118" rx="12" ry="14" fill="${C.ink}"/><ellipse cx="152" cy="118" rx="12" ry="14" fill="${C.ink}"/>
        <path d="M62 94 l 40 14 M178 94 l -40 14" stroke="${C.ink}" stroke-width="8" stroke-linecap="round"/>
        <path d="M108 164 q 12 -8 24 0" stroke="${C.ink}" stroke-width="6" fill="none" stroke-linecap="round"/>
        <ellipse cx="56" cy="156" rx="22" ry="13" fill="${C.blush}" opacity="0.95"/>
        <ellipse cx="184" cy="156" rx="22" ry="13" fill="${C.blush}" opacity="0.95"/>
        <path d="M192 74 q 16 6 12 20 M200 104 q 6 10 -2 16" stroke="${C.ink}" stroke-width="4" fill="none" stroke-linecap="round" opacity="0.7"/>`;
    case 'sneaky-eat':
      return `<circle cx="88" cy="116" r="20" fill="#fff" stroke="${C.ink}" stroke-width="5"/><circle cx="94" cy="118" r="9" fill="${C.ink}"/>
        <circle cx="152" cy="116" r="20" fill="#fff" stroke="${C.ink}" stroke-width="5"/><circle cx="158" cy="118" r="9" fill="${C.ink}"/>
        <ellipse cx="120" cy="162" rx="18" ry="12" fill="#8a4a42" stroke="${C.ink}" stroke-width="5"/>
        <circle cx="96" cy="150" r="14" fill="${C.skin}" stroke="${C.ink}" stroke-width="3" opacity="0.9"/>
        <circle cx="146" cy="150" r="14" fill="${C.skin}" stroke="${C.ink}" stroke-width="3" opacity="0.9"/>
        <circle cx="76" cy="176" r="4" fill="${C.woodDeep}"/><circle cx="166" cy="180" r="3.5" fill="${C.woodDeep}"/>
        <path d="M100 74 q 20 -14 40 0" stroke="${C.ink}" stroke-width="5" fill="none" stroke-linecap="round"/>`;
    case 'perfunctory':
      return `${eyeArc(88, 120, false)}${eyeArc(152, 120, false)}
        <path d="M104 164 q 16 4 32 0" stroke="${C.ink}" stroke-width="6" fill="none" stroke-linecap="round"/>
        <circle cx="64" cy="152" r="3" fill="${C.sub}"/><circle cx="82" cy="152" r="3" fill="${C.sub}"/><circle cx="100" cy="152" r="3" fill="${C.sub}"/>
        <path d="M188 152 q 10 0 14 8" stroke="${C.sub}" stroke-width="4" fill="none" stroke-linecap="round" opacity="0.6"/>`;
    case 'confused':
      return `<ellipse cx="88" cy="118" rx="12" ry="15" fill="${C.ink}"/><circle cx="84" cy="112" r="4" fill="#fff"/>
        <path d="M136 118 q 16 -12 32 0" stroke="${C.ink}" stroke-width="7" fill="none" stroke-linecap="round"/>
        <path d="M64 92 q 20 -10 38 -2" stroke="${C.ink}" stroke-width="6" fill="none" stroke-linecap="round"/>
        <path d="M152 88 q 18 -6 28 8" stroke="${C.ink}" stroke-width="6" fill="none" stroke-linecap="round"/>
        <path d="M104 164 q 10 -8 18 0 q 8 8 16 0" stroke="${C.ink}" stroke-width="6" fill="none" stroke-linecap="round"/>
        <path d="M176 44 q 18 -4 18 12 q 0 12 -12 14 l 0 8" stroke="${C.ink}" stroke-width="7" fill="none" stroke-linecap="round"/>
        <circle cx="182" cy="88" r="4" fill="${C.ink}"/>`;
    case 'beg':
      return `<circle cx="88" cy="116" r="22" fill="#fff" stroke="${C.ink}" stroke-width="5"/><circle cx="88" cy="120" r="11" fill="${C.ink}"/>
        <circle cx="82" cy="112" r="5" fill="#fff"/><circle cx="92" cy="124" r="3" fill="#fff"/>
        <circle cx="152" cy="116" r="22" fill="#fff" stroke="${C.ink}" stroke-width="5"/><circle cx="152" cy="120" r="11" fill="${C.ink}"/>
        <circle cx="146" cy="112" r="5" fill="#fff"/><circle cx="156" cy="124" r="3" fill="#fff"/>
        <path d="M104 164 q 8 -10 16 0 q 8 10 16 0" stroke="${C.ink}" stroke-width="6" fill="none" stroke-linecap="round"/>
        <path d="M104 196 q 8 -14 16 0 q 8 14 16 0 q 8 -14 16 0" stroke="${C.ink}" stroke-width="5" fill="none" stroke-linecap="round" opacity="0.9"/>
        <path d="M186 74 l 6 14 l 15 1 l -12 10 l 4 15 l -13 -8 l -13 8 l 4 -15 l -12 -10 l 15 -1 Z" fill="${C.yellow}" stroke="${C.ink}" stroke-width="3"/>
        <ellipse cx="60" cy="154" rx="18" ry="10" fill="${C.blush}" opacity="0.9"/>
        <ellipse cx="180" cy="154" rx="18" ry="10" fill="${C.blush}" opacity="0.9"/>`;
    default:
      return `${BLUSH}${eye(88, 118, 12, 15)}${eye(152, 118, 12, 15)}${MOUTH_SMILE}`;
  }
}

const faceSvg = (kind) => svgDoc(240, 240, `${HEAD}${faceBody(kind)}`);

/* ---------------------------------------------------------------- UI */

function panel() {
  return svgDoc(
    120,
    120,
    `<rect x="4" y="4" width="112" height="112" rx="24" fill="${C.paper}"/>
     <rect x="4" y="4" width="112" height="112" rx="24" fill="none" stroke="#e2d3c3" stroke-width="5"/>
     <rect x="14" y="14" width="92" height="92" rx="16" fill="none" stroke="#ecdcc9" stroke-width="3" stroke-dasharray="7 7" opacity="0.9"/>`,
  );
}

function button(tone) {
  const warm = tone.startsWith('primary');
  const down = tone.endsWith('down');
  const fill = warm ? (down ? '#c08a63' : '#d9a27c') : down ? '#eddbc7' : '#fff6ea';
  const edge = warm ? '#a9714c' : '#c9ac8e';
  return svgDoc(
    160,
    160,
    // 九宫格切图不能留透明边距，否则四边切片会带上 padding，按钮会被“压扁”
    `<rect x="3" y="3" width="154" height="154" rx="40" fill="${fill}" stroke="${edge}" stroke-width="6"/>
     <rect x="17" y="17" width="126" height="126" rx="30" fill="none" stroke="#ffffff" stroke-width="3" opacity="${warm ? 0.3 : 0.65}"/>`,
  );
}

const ICONS = [
  ['coin', (x, y) => `<circle cx="${x}" cy="${y}" r="17" fill="#f3d79b" stroke="${C.ink}" stroke-width="4"/><circle cx="${x}" cy="${y}" r="8" fill="none" stroke="${C.ink}" stroke-width="3"/>`],
  ['energy', (x, y) => `<path d="M${x + 3} ${y - 20} l -14 22 l 11 0 l -4 18 l 16 -24 l -11 0 Z" fill="#f0cd8a" stroke="${C.ink}" stroke-width="3" stroke-linejoin="round"/>`],
  ['heart', (x, y) => `<path d="M${x} ${y + 14} q -20 -14 -12 -24 q 8 -9 12 -1 q 4 -8 12 1 q 8 10 -12 24 Z" fill="#e59b8f" stroke="${C.ink}" stroke-width="3"/>`],
  ['book', (x, y) => `<rect x="${x - 16}" y="${y - 15}" width="32" height="32" rx="4" fill="#f6e4cd" stroke="${C.ink}" stroke-width="3"/><path d="M${x - 8} ${y - 15} V ${y + 17} M${x - 8} ${y - 7} h 20" stroke="${C.ink}" stroke-width="3" fill="none"/>`],
  ['moon', (x, y) => `<path d="M${x + 6} ${y - 18} q -20 4 -20 20 q 0 16 20 20 q -10 -10 -10 -20 q 0 -12 10 -20 Z" fill="#c9d6ea" stroke="${C.ink}" stroke-width="3"/>`],
  ['sun', (x, y) => `<circle cx="${x}" cy="${y}" r="10" fill="#f3d79b" stroke="${C.ink}" stroke-width="3"/><g stroke="${C.ink}" stroke-width="3" stroke-linecap="round"><path d="M${x} ${y - 21} V ${y - 15} M${x} ${y + 15} V ${y + 21} M${x - 21} ${y} H ${x - 15} M${x + 15} ${y} H ${x + 21} M${x - 15} ${y - 15} l 4 4 M${x + 11} ${y + 11} l 4 4 M${x + 15} ${y - 15} l -4 4 M${x - 11} ${y + 11} l -4 4"/></g>`],
  ['gear', (x, y) => `<circle cx="${x}" cy="${y}" r="11" fill="none" stroke="${C.ink}" stroke-width="4"/><circle cx="${x}" cy="${y}" r="3" fill="${C.ink}"/><g stroke="${C.ink}" stroke-width="5" stroke-linecap="round"><path d="M${x} ${y - 20} V ${y - 14} M${x} ${y + 14} V ${y + 20} M${x - 20} ${y} H ${x - 14} M${x + 14} ${y} H ${x + 20} M${x - 14} ${y - 14} l 4 4 M${x + 10} ${y + 10} l 4 4 M${x + 14} ${y - 14} l -4 4 M${x - 10} ${y + 10} l -4 4"/></g>`],
  ['camera', (x, y) => `<rect x="${x - 18}" y="${y - 12}" width="36" height="26" rx="7" fill="#e9d7c2" stroke="${C.ink}" stroke-width="3"/><path d="M${x - 7} ${y - 12} l 4 -6 h 8 l 4 6" fill="#e9d7c2" stroke="${C.ink}" stroke-width="3"/><circle cx="${x}" cy="${y + 1}" r="8" fill="#bcd8e3" stroke="${C.ink}" stroke-width="3"/>`],
  ['star', (x, y) => `<path d="M${x} ${y - 20} l 5 13 l 14 1 l -11 9 l 4 14 l -12 -8 l -12 8 l 4 -14 l -11 -9 l 14 -1 Z" fill="#f3d79b" stroke="${C.ink}" stroke-width="3"/>`],
  ['lock', (x, y) => `<rect x="${x - 14}" y="${y - 4}" width="28" height="22" rx="6" fill="#f3d79b" stroke="${C.ink}" stroke-width="3"/><path d="M${x - 8} ${y - 4} v -8 a 8 8 0 0 1 16 0 v 8" fill="none" stroke="${C.ink}" stroke-width="3"/>`],
  ['clock', (x, y) => `<circle cx="${x}" cy="${y}" r="17" fill="#fff6e8" stroke="${C.ink}" stroke-width="3"/><path d="M${x} ${y - 9} V ${y} l 8 6" stroke="${C.ink}" stroke-width="3" fill="none" stroke-linecap="round"/>`],
  ['home', (x, y) => `<path d="M${x - 18} ${y - 2} L ${x} ${y - 18} L ${x + 18} ${y - 2} L ${x + 14} ${y - 2} L ${x + 14} ${y + 16} L ${x - 14} ${y + 16} L ${x - 14} ${y - 2} Z" fill="#f6e4cd" stroke="${C.ink}" stroke-width="3"/><rect x="${x - 5}" y="${y + 4}" width="10" height="12" fill="#d9a27c" stroke="${C.ink}" stroke-width="2"/>`],
];

function iconsSheet() {
  const cols = 4;
  const cell = 64;
  const rows = Math.ceil(ICONS.length / cols);
  const body = ICONS.map(([, draw], i) => {
    const x = (i % cols) * cell + cell / 2;
    const y = Math.floor(i / cols) * cell + cell / 2;
    return `<g transform="translate(0,0)">${draw(x, y)}</g>`;
  }).join('');
  return {
    svg: svgDoc(cols * cell, rows * cell, body),
    meta: {
      cell,
      cols,
      rows,
      icons: Object.fromEntries(ICONS.map(([name], i) => [name, [i % cols, Math.floor(i / cols)]])),
    },
  };
}

/* ---------------------------------------------------------------- 粒子/光效 */

function heartFx() {
  return svgDoc(
    64,
    64,
    `<path d="M32 54 q -24 -16 -24 -30 q 0 -14 12 -14 q 8 0 12 8 q 4 -8 12 -8 q 12 0 12 14 q 0 14 -24 30 Z" fill="#f3b7ab" stroke="#c98b80" stroke-width="3"/>`,
  );
}
function sparkFx() {
  return svgDoc(
    64,
    64,
    `<path d="M32 4 q 4 20 28 28 q -24 8 -28 28 q -4 -20 -28 -28 q 24 -8 28 -28 Z" fill="#ffe6b8"/>`,
  );
}
function glowFx() {
  return svgDoc(
    256,
    256,
    `<circle cx="128" cy="128" r="126" fill="url(#glowWarm)"/><circle cx="128" cy="128" r="60" fill="#fff3d6" opacity="0.55" filter="url(#soft8)"/>`,
  );
}
function zzzFx() {
  return svgDoc(
    96,
    96,
    `<g stroke="${C.paper}" stroke-width="7" fill="none" stroke-linejoin="round" stroke-linecap="round" opacity="0.95">
       <path d="M20 66 h 22 l -22 22 h 24"/>
       <path d="M52 30 h 16 l -16 16 h 17"/>
     </g>`,
  );
}
function dustFx() {
  return svgDoc(32, 32, `<circle cx="16" cy="16" r="12" fill="#fff6e0" filter="url(#soft8)"/>`);
}

/* ---------------------------------------------------------------- 分享卡模板 */

function shareCard() {
  return svgDoc(
    1080,
    1920,
    `<rect width="1080" height="1920" fill="#f7efe4"/>
     ${grain(1080, 1920, 0.09)}
     <!-- 顶部胶带与装饰 -->
     <g>
       <rect x="120" y="70" width="300" height="52" rx="8" fill="#e8c4b4" opacity="0.85" transform="rotate(-4 270 96)"/>
       <rect x="680" y="86" width="220" height="46" rx="8" fill="#c9d9c2" opacity="0.85" transform="rotate(5 790 110)"/>
     </g>
     <circle cx="140" cy="250" r="12" fill="${C.yellow}"/>
     <circle cx="948" cy="232" r="9" fill="${C.pink}"/>
     <path d="M900 286 l 7 17 l 18 1 l -14 12 l 5 18 l -16 -10 l -16 10 l 5 -18 l -14 -12 l 18 -1 Z" fill="${C.yellow}" opacity="0.9"/>
     <!-- 标题区（文字由游戏离屏画布叠加，这里只留底板） -->
     <rect x="150" y="180" width="780" height="150" rx="30" fill="#fffaf3" stroke="#e2d3c3" stroke-width="4"/>
     <rect x="180" y="214" width="520" height="26" rx="13" fill="#efe0cd"/>
     <rect x="180" y="262" width="340" height="20" rx="10" fill="#f3e7d6"/>
     <!-- 图片区（放表情包 / 场景截图） -->
     <rect x="110" y="380" width="860" height="880" rx="36" fill="#fffaf3" stroke="#d8c3ac" stroke-width="6" stroke-dasharray="18 14"/>
     <g opacity="0.5">
       <path d="M110 380 h 60 v 60 h -60 Z" fill="none" stroke="#d8c3ac" stroke-width="6"/>
       <path d="M970 380 h -60 v 60 h 60 Z" fill="none" stroke="#d8c3ac" stroke-width="6"/>
       <path d="M110 1260 h 60 v -60 h -60 Z" fill="none" stroke="#d8c3ac" stroke-width="6"/>
       <path d="M970 1260 h -60 v -60 h 60 Z" fill="none" stroke="#d8c3ac" stroke-width="6"/>
     </g>
     <!-- 配文区 -->
     <rect x="150" y="1320" width="780" height="150" rx="28" fill="#fffaf3" stroke="#e2d3c3" stroke-width="4"/>
     <rect x="186" y="1360" width="600" height="24" rx="12" fill="#efe0cd"/>
     <rect x="186" y="1404" width="420" height="18" rx="9" fill="#f3e7d6"/>
     <!-- 底部品牌条 -->
     <g>
       <rect x="110" y="1580" width="860" height="150" rx="30" fill="#f0dfc8" stroke="#e2d3c3" stroke-width="4"/>
       <circle cx="200" cy="1655" r="42" fill="#f6d3b6" stroke="${C.ink}" stroke-width="5"/>
       <path d="M176 1640 q 14 -18 34 -8" stroke="${C.ink}" stroke-width="6" fill="none" stroke-linecap="round"/>
       <circle cx="188" cy="1652" r="5" fill="${C.ink}"/><circle cx="212" cy="1652" r="5" fill="${C.ink}"/>
       <path d="M192 1668 q 8 7 16 0" stroke="${C.ink}" stroke-width="4" fill="none" stroke-linecap="round"/>
       <rect x="270" y="1622" width="360" height="24" rx="12" fill="#e2cdb3"/>
       <rect x="270" y="1662" width="240" height="18" rx="9" fill="#ead9c3"/>
       <circle cx="900" cy="1655" r="14" fill="${C.pink}"/>
     </g>
     <path d="M120 1850 q 200 -30 420 -8 q 220 22 420 -6" stroke="#ddc8b0" stroke-width="8" fill="none" stroke-linecap="round"/>`,
  );
}

/* ---------------------------------------------------------------- 输出 */

const TASKS = [];
const add = (group, rel, w, h, svg, opts = {}) => TASKS.push({ group, rel, w, h, svg, ...opts });

if (want('bg')) {
  add('bg', 'bg/baby-room-day.jpg', 750, 1334, svgDoc(750, 1334, babyRoom(false)), { jpeg: true });
  add('bg', 'bg/baby-room-night.jpg', 750, 1334, svgDoc(750, 1334, babyRoom(true)), { jpeg: true });
  add('bg', 'bg/baby-room-sleep.jpg', 750, 1334, svgDoc(750, 1334, babyRoomSleep()), { jpeg: true });
  add('bg', 'bg/outdoor-park.jpg', 750, 1334, svgDoc(750, 1334, outdoorPark()), { jpeg: true });
  add('bg', 'stage-kg/bg/kindergarten.jpg', 750, 1334, svgDoc(750, 1334, kindergarten()), { jpeg: true });
}
if (want('char')) {
  add('char', 'char/baby-idle.png', 400, 520, svgDoc(400, 520, babyIdle()), { scale: 2 });
  add('char', 'char/baby-sleep.png', 480, 360, svgDoc(480, 360, babySleep()), { scale: 2 });
  add('char', 'stage-kg/char/kg-idle.png', 420, 620, svgDoc(420, 620, kgKid()), { scale: 2 });
  const basics = ['smile', 'laugh', 'sad', 'proud', 'sleepy', 'angry', 'surprised', 'cry', 'guilty', 'tired', 'miss', 'calm'];
  for (const k of basics) add('char', `char/baby/face-${k}.png`, 240, 240, faceSvg(k), { scale: 2 });
}
if (want('emoji')) {
  const emojis = ['smug', 'guilty', 'fake-sleep', 'breakdown', 'stubborn', 'sneaky-eat', 'perfunctory', 'confused', 'beg'];
  for (const k of emojis) add('emoji', `emoji/emoji-${k}.png`, 240, 240, faceSvg(k), { scale: 2 });
  add('emoji', 'album/share-card-1080x1920.jpg', 1080, 1920, shareCard(), { jpeg: true, quality: 84 });
}
if (want('ui')) {
  add('ui', 'ui/panel.png', 120, 120, panel(), { scale: 2 });
  for (const tone of ['primary', 'primary-down', 'soft', 'soft-down']) {
    add('ui', `ui/btn-${tone}.png`, 160, 160, button(tone), { scale: 2 });
  }
  const sheet = iconsSheet();
  add('ui', 'ui/icons.png', 256, 192, sheet.svg, { scale: 2 });
  add('ui', 'ui/icons.json', 0, 0, null, { json: sheet.meta });
}
if (want('fx')) {
  add('fx', 'fx/heart.png', 64, 64, heartFx(), { scale: 3 });
  add('fx', 'fx/spark.png', 64, 64, sparkFx(), { scale: 3 });
  add('fx', 'fx/glow.png', 256, 256, glowFx(), {});
  add('fx', 'fx/zzz.png', 96, 96, zzzFx(), { scale: 2 });
  add('fx', 'fx/dust.png', 32, 32, dustFx(), { scale: 3 });
}

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--force-color-profile=srgb'],
});

let bytes = 0;
try {
  for (const t of TASKS) {
    if (t.json) {
      const file = path.join(OUT, t.rel);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, JSON.stringify(t.json, null, 2), 'utf8');
      console.log(`[art] ${t.rel}  (json)`);
      continue;
    }
    const scale = t.scale ?? 1;
    const w = t.w * scale;
    const h = t.h * scale;
    const page = await browser.newPage();
    await page.setViewport({ width: w, height: h, deviceScaleFactor: 1 });
    await page.setContent(
      `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;background:transparent;overflow:hidden}svg{display:block}</style></head><body>${t.svg.replace(
        `width="${t.w}" height="${t.h}"`,
        `width="${w}" height="${h}"`,
      )}</body></html>`,
      { waitUntil: 'load' },
    );
    const file = path.join(OUT, t.rel);
    await mkdir(path.dirname(file), { recursive: true });
    if (process.env.DEBUG_SVG) await writeFile(`${file}.svg`, t.svg, 'utf8');
    if (t.jpeg) {
      await page.screenshot({ path: file, type: 'jpeg', quality: t.quality ?? 88, clip: { x: 0, y: 0, width: w, height: h } });
    } else {
      await page.screenshot({ path: file, type: 'png', omitBackground: true, clip: { x: 0, y: 0, width: w, height: h } });
    }
    await page.close();
    const { stat } = await import('node:fs/promises');
    const size = (await stat(file)).size;
    bytes += size;
    console.log(`[art] ${t.rel.padEnd(40)} ${(size / 1024).toFixed(1)}KB`);
  }
} finally {
  await browser.close();
}
console.log(`[art] 完成 ${TASKS.length} 项，合计 ${(bytes / 1024).toFixed(1)}KB → ${path.relative(ROOT, OUT)}`);
