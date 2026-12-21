/**
 * The wallpapers of the start and lock screens, drawn as the designer's
 * prototype draws them: seeded, so every launch paints the same scene.
 */
export type WallpaperId = "valley" | "islands" | "cypherpunk" | "none";
export const WALLPAPERS: readonly WallpaperId[] = ["valley", "islands", "cypherpunk", "none"];

const mulberry32 = (seed: number): (() => number) => {
  let a = seed;
  return () => {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const ridgePath = (
  width: number,
  baseY: number,
  amp: number,
  freq: number,
  phase: number,
  seed: number,
  step = 12,
): string => {
  const r = mulberry32(seed);
  let d = `M0 ${baseY}`;
  for (let x = 0; x <= width + step; x += step) {
    const y =
      baseY - Math.sin(x * freq + phase) * amp - Math.sin(x * freq * 2.1 + phase) * (amp * 0.35) + (r() - 0.5) * 6;
    d += ` L${x} ${y.toFixed(1)}`;
  }
  return d + ` L${width} 960 L0 960 Z`;
};

const valley = (): string => {
  const r = mulberry32(303);
  const firRow = (
    baseY: number,
    amp: number,
    freq: number,
    phase: number,
    color: string,
    count: number,
    minS: number,
    maxS: number,
    seed: number,
  ): string => {
    const rr = mulberry32(seed);
    let trees = "";
    for (let i = 0; i < count; i++) {
      const x = Math.floor((i / count) * 1620 - 10 + (rr() - 0.5) * 14);
      const y = baseY - Math.sin(x * freq + phase) * amp - Math.sin(x * freq * 2.1 + phase) * (amp * 0.35);
      const s = minS + rr() * (maxS - minS);
      trees += `<use href="#fir-t" transform="translate(${x} ${(y - s * 80).toFixed(1)}) scale(${s.toFixed(2)} ${(s * 1.12).toFixed(2)})"/>`;
    }
    return `<g fill="${color}">${trees}<path d="${ridgePath(1600, baseY, amp, freq, phase, seed, 16)}"/></g>`;
  };
  let grass = "";
  [0, 210, 1340, 1500].forEach((gx) => {
    let blades = "";
    for (let i = 0; i < 18; i++) {
      const x = Math.floor((r() - 0.5) * 240);
      const h = 90 + Math.floor(r() * 130);
      const bend = Math.floor((r() - 0.5) * 140);
      blades += `<path d="M${x} 0 q0 -${Math.floor(h * 0.8)} ${bend} -${h} q${Math.floor(-bend * 0.6)} ${Math.floor(h * 0.4)} ${Math.floor(-bend * 0.85)} ${h}Z"/>`;
    }
    grass += `<g class="grass" fill="#06151b" transform="translate(${gx} 930)">${blades}</g>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice">STYLE
    <defs>
      <linearGradient id="skyV" x2="0" y2="1">
        <stop stop-color="#183c49"/><stop offset=".44" stop-color="#83a7a1"/><stop offset=".72" stop-color="#496e6c"/><stop offset="1" stop-color="#123342"/>
      </linearGradient>
      <radialGradient id="lightV">
        <stop stop-color="#e4edd0" stop-opacity=".66"/><stop offset="1" stop-color="#b0d5bf" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="fogV">
        <stop stop-color="#b6ddd3" stop-opacity=".42"/><stop offset="1" stop-color="#83a7a1" stop-opacity="0"/>
      </radialGradient>
      <linearGradient id="waterV" x2=".1" y2="1">
        <stop stop-color="#d4e3c9"/><stop offset=".43" stop-color="#83a7a1"/><stop offset="1" stop-color="#315667"/>
      </linearGradient>
      <path id="fir-t" d="M0 0L-5 24 -3 23 -10 39 -6 38 -14 55 -9 54 -18 72 -12 70 -21 89 -3 86 -2 100 2 100 3 87 19 91 12 73 18 75 8 53 13 56 5 36 9 39 3 21 5 23Z"/>
    </defs>
    <rect width="1600" height="900" fill="url(#skyV)"/>
    <ellipse cx="1220" cy="288" rx="580" ry="380" fill="url(#lightV)"/>
    <circle cx="1220" cy="270" r="49" fill="#e2ebd3" opacity=".67"/>
    <ellipse class="mist" cx="1210" cy="304" rx="460" ry="34" fill="url(#fogV)"/>
    <ellipse class="mist" cx="264" cy="210" rx="440" ry="46" fill="url(#fogV)"/>
    <path fill="#5c8181" d="${ridgePath(1600, 290, 62, 0.006, 0.4, 41, 16)}"/>
    <ellipse class="mist" cx="900" cy="372" rx="950" ry="95" fill="url(#fogV)"/>
    ${firRow(365, 58, 0.005, 1.3, "#315667", 75, 0.07, 0.16, 42)}
    <ellipse class="mist" cx="620" cy="438" rx="1050" ry="125" fill="url(#fogV)"/>
    ${firRow(445, 55, 0.0045, 2.2, "#204a50", 70, 0.18, 0.4, 43)}
    <ellipse class="mist" cx="1180" cy="511" rx="790" ry="108" fill="url(#fogV)"/>
    <path fill="#396461" d="${ridgePath(1600, 515, 24, 0.004, 0.9, 44, 16)}"/>
    <path fill="url(#waterV)" d="M1130 509 C1570 535 905 567 1170 596 C1610 642 1440 718 882 760 Q396 798 896 930 H128 Q184 735 773 724 C1260 701 1520 655 1124 609 C864 556 1510 541 1130 509Z"/>
    <ellipse class="mist" cx="1200" cy="545" rx="350" ry="30" fill="url(#fogV)"/>
    ${firRow(710, 95, 0.0036, 0.1, "#0e3036", 55, 0.35, 0.72, 45)}
    ${firRow(820, 90, 0.0034, 0.3, "#06151b", 50, 0.45, 0.85, 46)}
    <use fill="#081e24" href="#fir-t" transform="translate(52 409) scale(4.01)"/>
    <use fill="#081e24" href="#fir-t" transform="translate(119 514) scale(2.96)"/>
    <use fill="#081e24" href="#fir-t" transform="translate(230 576) scale(2.34)"/>
    <use fill="#081e24" href="#fir-t" transform="translate(1475 615) scale(1.95)"/>
    <use fill="#081e24" href="#fir-t" transform="translate(1550 507) scale(3.03)"/>
    ${grass}
  </svg>`;
};

const islands = (): string => {
  const r = mulberry32(101);
  let waterRects = "";
  for (let i = 0; i < 120; i++) {
    const x = Math.floor(r() * 1280);
    const y = 516 + Math.floor(r() * 200);
    const w = 10 + Math.floor(r() * 56);
    const h = 1 + Math.floor(r() * 3);
    const fill = r() > 0.5 ? "#ffe7a6" : "#a8d3c8";
    waterRects += `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" opacity="${(0.06 + r() * 0.22).toFixed(2)}"/>`;
  }
  let reeds = "";
  for (let i = 0; i < 40; i++) {
    const left = i % 2 === 0;
    const x = left ? Math.floor(r() * 290) : 990 + Math.floor(r() * 290);
    const h = 45 + Math.floor(r() * 115);
    const sway = Math.floor((r() - 0.5) * 60);
    reeds += `<path fill="#06212b" d="M${x} 735 q0 -${h * 0.5} ${sway} -${h} Q${x + 10} 675 ${x + 10} 735"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720" preserveAspectRatio="xMidYMid slice">STYLE
    <defs>
      <linearGradient id="skyI" x2="0" y2="1">
        <stop offset="0" stop-color="#164256"/><stop offset="0.33" stop-color="#649f9b"/><stop offset="0.67" stop-color="#d1d9ad"/><stop offset="1" stop-color="#5d9593"/>
      </linearGradient>
      <linearGradient id="seaI" x2="0" y2="1">
        <stop offset="0" stop-color="#76a6a0"/><stop offset="0.5" stop-color="#245e70"/><stop offset="1" stop-color="#061b31"/>
      </linearGradient>
      <radialGradient id="sunI">
        <stop stop-color="#fff3bb" stop-opacity=".68"/><stop offset="1" stop-color="#fff3bb" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="1280" height="510" fill="url(#skyI)"/>
    <rect y="510" width="1280" height="210" fill="url(#seaI)"/>
    <circle cx="979" cy="205" r="293" fill="url(#sunI)"/>
    <circle cx="979" cy="205" r="56" fill="#fff5cc"/>
    <path fill="#79a19b" d="${ridgePath(1280, 330, 42, 0.0085, 0.2, 11)}"/>
    <path fill="#4b8182" d="${ridgePath(1280, 395, 38, 0.009, 1.4, 22)}"/>
    <path fill="#295e69" d="${ridgePath(1280, 460, 34, 0.01, 2.7, 33)}"/>
    <g transform="translate(104 475) scale(1.05 1.38)"><path fill="#174859" d="M-200 0 Q-125 -22 -116 -121 Q-113 -172 -61 -169 Q-5 -229 36 -181 Q92 -187 103 -94 Q111 -56 146 -31 L200 0Z"/></g>
    <g transform="translate(1190 485) scale(0.72 0.96)"><path fill="#164656" d="M-200 0 Q-125 -22 -116 -121 Q-113 -172 -61 -169 Q-5 -229 36 -181 Q92 -187 103 -94 Q111 -56 146 -31 L200 0Z"/></g>
    <g transform="translate(325 522) scale(0.55 0.62)"><path fill="#123947" d="M-200 0 Q-125 -22 -116 -121 Q-113 -172 -61 -169 Q-5 -229 36 -181 Q92 -187 103 -94 Q111 -56 146 -31 L200 0Z"/></g>
    <g class="mist">
      <ellipse cx="220" cy="450" rx="360" ry="26" fill="url(#sunI)" opacity=".34"/>
      <ellipse cx="730" cy="360" rx="360" ry="26" fill="url(#sunI)" opacity=".34"/>
      <ellipse cx="1100" cy="320" rx="340" ry="26" fill="url(#sunI)" opacity=".34"/>
    </g>
    <path d="M891 269 q8 -2 12 5 q4 -9 13 -10 M920 266 q8 -2 12 5 q4 -9 13 -10 M864 280 q8 -2 12 5 q4 -9 13 -10" fill="none" stroke="#204e59" stroke-width="2.5"/>
    <g class="water">${waterRects}</g>
    <path fill="#041e2a" d="M0 580Q185 630 288 720H0ZM1280 616Q1140 625 977 720H1280Z"/>
    ${reeds}
  </svg>`;
};

const cypherpunk = (): string => {
  const r = mulberry32(202);
  const winColors = ["#35edac", "#47bee3", "#9ef585"];
  let bldgs = "";
  const layers = [
    { fill: "#12405a", minY: 110, maxY: 360, count: 18 },
    { fill: "#0b243c", minY: 190, maxY: 420, count: 15 },
    { fill: "#050f23", minY: 265, maxY: 465, count: 15 },
  ];
  layers.forEach((L) => {
    let x = -10;
    for (let i = 0; i < L.count; i++) {
      const w = 42 + Math.floor(r() * 58);
      const y = L.minY + Math.floor(r() * (L.maxY - L.minY));
      const h = 514 - y;
      const wc = winColors[Math.floor(r() * winColors.length)];
      bldgs += `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${L.fill}"/>`;
      bldgs += `<rect x="${x + 8}" y="${y - 12}" width="${Math.floor(w * 0.55)}" height="14" fill="${L.fill}"/>`;
      bldgs += `<rect x="${x + 13}" y="${y - 46}" width="2" height="46" fill="${L.fill}"/>`;
      if (r() > 0.45)
        bldgs += `<rect x="${x + 2}" y="${y + 2}" width="2" height="${Math.floor(h * 0.65)}" fill="${wc}" opacity="0.78"/>`;
      for (let wy = y + 12; wy < 504; wy += 14) {
        for (let wx = x + 6; wx < x + w - 10; wx += 12) {
          if (r() > 0.68)
            bldgs += `<rect x="${wx}" y="${wy}" width="6" height="3" fill="${wc}" opacity="${(0.2 + r() * 0.5).toFixed(2)}"/>`;
        }
      }
      x += w + 3;
    }
  });
  let heroTowers = "";
  [108, 1104].forEach((tx) => {
    heroTowers += `<rect x="${tx}" y="100" width="72" height="404" fill="#061328"/>`;
    heroTowers += `<rect x="${tx + 17}" y="74" width="38" height="28" fill="#07162b"/>`;
    heroTowers += `<rect x="${tx + 34}" y="15" width="3" height="64" fill="#55e6ca"/>`;
    heroTowers += `<rect x="${tx + 4}" y="103" width="3" height="270" fill="#38f895"/>`;
    for (let wy = 111; wy < 475; wy += 14) {
      heroTowers += `<rect x="${tx + 15}" y="${wy}" width="50" height="2" fill="#20deae" opacity="${(0.2 + r() * 0.5).toFixed(2)}"/>`;
    }
  });
  let water = "";
  for (let i = 0; i < 110; i++) {
    const x = Math.floor(r() * 1280);
    const y = 516 + Math.floor(r() * 200);
    const w = 8 + Math.floor(r() * 48);
    const h = 1 + Math.floor(r() * 3);
    water += `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${r() > 0.6 ? "#25feb1" : "#349bcb"}" opacity="${(0.06 + r() * 0.2).toFixed(2)}"/>`;
  }
  let rain = "";
  for (let i = 0; i < 95; i++) {
    const x = Math.floor(r() * 1340);
    const y = -160 + Math.floor(r() * 880);
    rain += `<path d="M${x} ${y} l-4 19"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720" preserveAspectRatio="xMidYMid slice">STYLE
    <defs>
      <linearGradient id="skyC" x2="0" y2="1">
        <stop offset="0" stop-color="#02091c"/><stop offset="0.33" stop-color="#0d2a49"/><stop offset="0.67" stop-color="#13746f"/><stop offset="1" stop-color="#041625"/>
      </linearGradient>
      <linearGradient id="seaC" x2="0" y2="1">
        <stop offset="0" stop-color="#104251"/><stop offset="0.5" stop-color="#060f22"/><stop offset="1" stop-color="#020815"/>
      </linearGradient>
      <radialGradient id="sunC">
        <stop stop-color="#39ffcc" stop-opacity=".62"/><stop offset="1" stop-color="#1ceea3" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="1280" height="510" fill="url(#skyC)"/>
    <rect y="510" width="1280" height="210" fill="url(#seaC)"/>
    <circle cx="979" cy="205" r="293" fill="url(#sunC)"/>
    ${bldgs}
    ${heroTowers}
    <g transform="translate(1139 214)" stroke="#68ffc4" stroke-width="3.5" fill="#062335">
      <path d="M0 -40 L33 -26 V6 Q31 29 0 45 Q-31 29 -33 6 V-26Z"/>
      <path d="M-14 -14H14L-14 16H14" fill="none" stroke-width="6"/>
    </g>
    <g class="water">${water}</g>
    <g class="rain" stroke="#94f7ff" opacity=".21">${rain}</g>
  </svg>`;
};

/** The scene's own motion: mist drifts, water flows, rain falls, grass sways; none with reduced motion. */
const MOTION = `<style>
.mist{animation:drift 22s ease-in-out infinite alternate}
.water{animation:flow 8s ease-in-out infinite alternate}
.rain{animation:rain 3.6s linear infinite}
.grass path{animation:sway 8s ease-in-out infinite alternate;transform-origin:bottom center;transform-box:fill-box}
@keyframes flow{from{transform:translateX(-12px)}to{transform:translateX(12px)}}
@keyframes drift{from{transform:translateX(-44px)}to{transform:translateX(44px)}}
@keyframes sway{from{transform:skewX(-2deg)}to{transform:skewX(3deg)}}
@keyframes rain{0%{opacity:0}15%,85%{opacity:.25}100%{opacity:0;transform:translate(-36px,175px)}}
@media (prefers-reduced-motion:reduce){*{animation:none!important}}
</style>`;

const BUILDERS: Record<Exclude<WallpaperId, "none">, () => string> = { valley, islands, cypherpunk };
const cache = new Map<string, string>();

/** The scene as an image URL, moving or still; empty for none. */
export const wallpaperUrl = (id: WallpaperId, animate: boolean): string => {
  if (id === "none") return "";
  const key = `${id}-${animate}`;
  let url = cache.get(key);
  if (!url) {
    const svg = BUILDERS[id]().replace("STYLE", animate ? MOTION : "");
    url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    cache.set(key, url);
  }
  return url;
};
