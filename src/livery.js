import * as THREE from 'three';

// Fuselage texture layout: u = along fuselage (0 = nose), v = angle around (0 = belly,
// 0.25 = right side, 0.5 = top, 0.75 = left side). Canvas y = (1 - v) * H.
export const FUS = { zN: -18, zT: 21.5, W: 2048, H: 512 };
export const FIN = { z0: 11.5, z1: 21.5, y0: 1.2, y1: 7.8, S: 512 };

function cnv(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.min(255, Math.round(((n >> 16) & 255) * f)),
    g = Math.min(255, Math.round(((n >> 8) & 255) * f)),
    b = Math.min(255, Math.round((n & 255) * f));
  return `rgb(${r},${g},${b})`;
}

// The fuselage is painted in the aircraft's own coordinates (F = aircraftFrame(spec)): u runs nose → tail
// over the real length, so windows keep their real pitch on every type. Livery shapes are drawn in the
// 737 template's coordinates and mapped through F.fz (nose and tail scale with the fuselage radius,
// the cabin barrel stretches).
const TEMPLATE = { zN: -18, zT: 21.5, L: 39.5, R: 1, fz: (z) => z, zW: -5.6, C: 1, fusR: 1.88 };
export function paintFuselage(liv, F = TEMPLATE, spec = null, opts = {}) {
  const g = (spec && spec.geo) || {};
  const H = FUS.H, W = Math.round(Math.min(4096, FUS.W * Math.max(1, F.L / 39.5)));
  const c = cnv(W, H), x = c.getContext('2d');
  const XT = (z) => ((z - F.zN) / F.L) * W; // real z → px
  const X = (z) => XT(F.fz(z)); // template z → px
  const zN = -18, zT = 21.5; // template ends (mapped by X)
  const Y = (deg) => (1 - deg / 360) * H;
  // polygon in (z, deg) for right side and mirrored (360-deg) for left side
  const poly = (pts, color, both = true) => {
    x.fillStyle = color;
    for (const side of both ? [0, 1] : [0]) {
      x.beginPath();
      pts.forEach(([z, d], i) => {
        const dd = side ? 360 - d : d;
        i ? x.lineTo(X(z), Y(dd)) : x.moveTo(X(z), Y(dd));
      });
      x.closePath();
      x.fill();
    }
  };
  x.fillStyle = liv.body;
  x.fillRect(0, 0, W, H);
  // belly band around 0/360 deg
  const bellyDeg = liv.style === 'belly' ? 78 : 58;
  poly([[zN, 0], [zT, 0], [zT, bellyDeg], [zN, bellyDeg]], liv.belly);

  switch (liv.style) {
    case 'stripe': {
      poly([[zN, 74], [zT, 74], [zT, 88], [zN, 88]], liv.primary);
      poly([[zN, 69], [zT, 69], [zT, 72], [zN, 72]], liv.secondary);
      poly([[8, 74], [zT, 160], [zT, 180], [5, 88]], liv.primary);
      break;
    }
    case 'swoosh': {
      const pts = [[-6, 50], [2, 58], [9, 80], [14, 120], [18, 165], [zT, 180], [zT, 0], [4, 0], [-2, 30]];
      poly(pts, liv.primary);
      poly(
        [
          [-6, 50],
          [2, 58],
          [9, 80],
          [14, 120],
          [18, 165],
          [zT, 180],
          [zT, 172],
          [17.4, 160],
          [13, 113],
          [8, 74],
          [1, 53],
          [-5, 46]
        ],
        liv.accent
      );
      break;
    }
    case 'tailwrap': {
      poly([[9, 0], [12.5, 120], [14.5, 180], [zT, 180], [zT, 0]], liv.primary);
      poly([[8.2, 0], [9, 0], [12.5, 120], [14.5, 180], [13.7, 180], [11.7, 120]], liv.secondary);
      poly([[zN, 66], [7, 66], [7.6, 70], [zN, 70]], liv.primary);
      break;
    }
    case 'belly': {
      poly([[zN, 78], [zT, 78], [zT, 82], [zN, 82]], liv.secondary);
      poly([[10, 78], [zT, 150], [zT, 180], [16, 180], [9, 82]], liv.primary);
      break;
    }
    default: {
      poly([[zN, 80], [zT, 80], [zT, 83], [zN, 83]], liv.primary);
    }
  }
  // nose cone (radome) slightly darker
  poly([[zN, 0], [-17.55, 0], [-17.55, 360], [zN, 360]], shade(liv.body, 0.92), false);

  // doors (real z): front, rear, any extra main doors, and the overwing exits over the wing root
  const doorsZ = [F.fz(-12.9), F.fz(10.9), ...(g.doors || [])];
  const owZ = g.owExits === false ? [] : [F.zW + 5.05 * F.C, F.zW + 6.05 * F.C];
  // passenger windows (real pitch), skipping door positions (opts.windows === false: a model with its own, v1.12)
  if (opts.windows !== false) {
    x.fillStyle = '#18222e';
    const winDeg = 99;
    const pitch = g.winPitch || 0.508, winW = g.winW || 0.25, winH = g.winH || 0.36;
    const ww = (winW / F.L) * W, wh = (winH / F.fusR / (2 * Math.PI)) * H;
    const z0 = F.fz(-11.9), z1 = F.fz(10.6);
    for (let z = z0; z < z1; z += pitch) {
      if (doorsZ.slice(2).some((d) => Math.abs(z - d) < 0.75)) continue;
      if (owZ.length && z > owZ[0] - 0.55 && z < owZ[1] + 0.55) continue;
      for (const d of [winDeg, 360 - winDeg]) {
        const cx = XT(z), cy = Y(d);
        roundRect(x, cx - ww / 2, cy - wh / 2, ww, wh, Math.min(ww, wh) * 0.45);
        x.fill();
      }
    }
    x.strokeStyle = 'rgba(40,48,60,0.65)';
    x.lineWidth = 2;
    const door = (z, w, hgt, dc) => {
      for (const d of [dc, 360 - dc]) {
        const wpx = (w / F.L) * W, hpx = (hgt / F.fusR / (2 * Math.PI)) * H;
        roundRect(x, XT(z) - wpx / 2, Y(d) - hpx / 2, wpx, hpx, 5);
        x.stroke();
      }
    };
    for (const z of doorsZ) door(z, 0.86, 1.83, 93);
    for (const z of owZ) door(z, 0.5, 0.95, 98);
  }
  // cockpit windows
  // (a GLB model with its own windshield shape paints that instead: opts.cockpit === false)
  const cock = [
    [-16.95, 168],
    [-16.35, 132],
    [-14.75, 112],
    [-14.4, 116],
    [-14.55, 124],
    [-15.6, 132],
    [-16.45, 176],
    [-16.45, 180],
    [-16.95, 180]
  ];
  if (opts.cockpit !== false) poly(cock, '#121a24');
  x.strokeStyle = liv.body;
  x.lineWidth = 3;
  if (opts.cockpit !== false)
    for (const side of [0, 1]) {
      for (const [za, d0, zb, d1] of [[-16.62, 150, -16.12, 140], [-15.85, 128, -15.4, 129]]) {
        x.beginPath();
        x.moveTo(X(za), Y(side ? 360 - d0 : d0));
        x.lineTo(X(zb), Y(side ? 360 - d1 : d1));
        x.stroke();
      }
    }
  // titles (right side mirrored horizontally, left side flipped vertically)
  const titleDeg = 123;
  const font = (px) => `900 ${px}px "Arial Black", "Helvetica Neue", Arial, sans-serif`;
  const fitText = (txt, maxW, px) => {
    x.font = font(px);
    const w = x.measureText(txt).width;
    return w > maxW ? px * (maxW / w) : px;
  };
  const title = liv.name.toUpperCase();
  const tk = Math.min(1.7, F.R); // keep letter aspect on wider fuselages (v spans a bigger circumference)
  const tpx = fitText(title, (X(1.5) - X(-11)) / tk, 48);
  const zc = -4.5;
  x.fillStyle = liv.title;
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.font = font(tpx);
  x.save();
  x.translate(X(zc), Y(titleDeg));
  x.scale(-tk, 1);
  x.fillText(title, 0, 0);
  x.restore();
  x.save();
  x.translate(X(zc), Y(360 - titleDeg));
  x.scale(tk, -1);
  x.fillText(title, 0, 0);
  x.restore();
  // registration near tail
  x.font = '700 20px Arial, sans-serif';
  x.fillStyle = liv.style === 'tailwrap' || liv.style === 'swoosh' ? '#ffffff' : liv.title;
  x.save();
  x.translate(X(15.2), Y(110));
  x.scale(-1, 1);
  x.fillText(liv.reg, 0, 0);
  x.restore();
  x.save();
  x.translate(X(15.2), Y(250));
  x.scale(1, -1);
  x.fillText(liv.reg, 0, 0);
  x.restore();

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function roundRect(x, px, py, w, h, r) {
  x.beginPath();
  x.moveTo(px + r, py);
  x.arcTo(px + w, py, px + w, py + h, r);
  x.arcTo(px + w, py + h, px, py + h, r);
  x.arcTo(px, py + h, px, py, r);
  x.arcTo(px, py, px + w, py, r);
  x.closePath();
}

// Tail fin texture is two halves: left face [0, 0.5] and right face [0.5, 1] of u.
// Both halves map un-mirrored, so the right half gets a mirrored copy of the fin art
// (symbol logos then face forward on both sides), while an uploaded image is drawn
// un-mirrored on each half so any text in it reads correctly.
export function paintTail(liv) {
  const S = FIN.S;
  const F = cnv(S, S), x = F.getContext('2d');
  const X = (z) => ((z - FIN.z0) / (FIN.z1 - FIN.z0)) * S;
  const Y = (y) => (1 - (y - FIN.y0) / (FIN.y1 - FIN.y0)) * S;
  x.fillStyle = liv.style === 'plain' ? liv.body : liv.primary;
  x.fillRect(0, 0, S, S);
  if (liv.style === 'plain') {
    x.fillStyle = liv.primary;
    x.fillRect(0, Y(3.2), S, Y(2.6) - Y(3.2));
  }
  if (liv.style === 'stripe') {
    x.fillStyle = liv.secondary;
    x.beginPath();
    x.moveTo(X(13), Y(1.2));
    x.lineTo(X(21.5), Y(1.2));
    x.lineTo(X(21.5), Y(3.4));
    x.lineTo(X(15.2), Y(3.4));
    x.closePath();
    x.fill();
  }
  const cx = X(17.4), cy = Y(4.7), R = (S / (FIN.y1 - FIN.y0)) * 1.55;
  if (!liv.logoImg) {
    x.save();
    x.translate(cx, cy);
    drawLogo(x, liv, R);
    x.restore();
  }
  const c = cnv(2 * S, S), y = c.getContext('2d');
  y.drawImage(F, 0, 0);
  y.save();
  y.translate(2 * S, 0);
  y.scale(-1, 1);
  y.drawImage(F, 0, 0);
  y.restore();
  if (liv.logoImg) {
    const im = liv.logoImg, k = (R * 2.1) / Math.max(im.width, im.height);
    const w = im.width * k, h = im.height * k;
    for (const px of [cx, 2 * S - cx]) y.drawImage(im, px - w / 2, cy - h / 2, w, h);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function drawLogo(x, liv, R) {
  const fg = liv.style === 'plain' ? liv.primary : liv.accent;
  x.fillStyle = fg;
  x.strokeStyle = fg;
  x.lineCap = 'round';
  switch (liv.logo) {
    case 'wave': {
      x.beginPath();
      x.arc(-R * 0.15, -R * 0.3, R * 0.38, 0, Math.PI * 2);
      x.fill();
      x.lineWidth = R * 0.16;
      x.strokeStyle = '#ffffff';
      for (let i = 0; i < 3; i++) {
        const yy = R * (0.15 + i * 0.3);
        x.beginPath();
        x.moveTo(-R * 0.9, yy);
        x.bezierCurveTo(-R * 0.45, yy - R * 0.35, -R * 0.05, yy + R * 0.3, R * 0.8, yy - R * 0.15);
        x.stroke();
      }
      break;
    }
    case 'bird': {
      x.beginPath();
      x.moveTo(-R * 0.95, -R * 0.05);
      x.quadraticCurveTo(-R * 0.1, -R * 0.35, R * 0.85, -R * 0.95);
      x.quadraticCurveTo(R * 0.3, -R * 0.15, R * 0.15, R * 0.05);
      x.quadraticCurveTo(R * 0.55, R * 0.35, R * 0.9, R * 0.85);
      x.quadraticCurveTo(R * 0.1, R * 0.3, -R * 0.95, -R * 0.05);
      x.fill();
      break;
    }
    case 'sun': {
      x.beginPath();
      x.arc(0, 0, R * 0.42, 0, Math.PI * 2);
      x.fill();
      x.lineWidth = R * 0.11;
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        x.beginPath();
        x.moveTo(Math.cos(a) * R * 0.58, Math.sin(a) * R * 0.58);
        x.lineTo(Math.cos(a) * R * 0.88, Math.sin(a) * R * 0.88);
        x.stroke();
      }
      break;
    }
    case 'petal': {
      for (let i = 0; i < 5; i++) {
        x.save();
        x.rotate((i / 5) * Math.PI * 2);
        x.beginPath();
        x.ellipse(0, -R * 0.45, R * 0.22, R * 0.45, 0, 0, Math.PI * 2);
        x.fill();
        x.restore();
      }
      x.fillStyle = liv.secondary;
      x.beginPath();
      x.arc(0, 0, R * 0.18, 0, Math.PI * 2);
      x.fill();
      break;
    }
    case 'globe': {
      x.lineWidth = R * 0.1;
      x.beginPath();
      x.arc(0, 0, R * 0.75, 0, Math.PI * 2);
      x.stroke();
      x.beginPath();
      x.ellipse(0, 0, R * 0.32, R * 0.75, 0, 0, Math.PI * 2);
      x.stroke();
      x.beginPath();
      x.moveTo(-R * 0.75, 0);
      x.lineTo(R * 0.75, 0);
      x.stroke();
      x.beginPath();
      x.moveTo(-R * 1.05, R * 0.35);
      x.quadraticCurveTo(0, -R * 0.45, R * 1.05, -R * 0.2);
      x.stroke();
      break;
    }
    default: {
      x.lineWidth = R * 0.16;
      for (let i = -1; i <= 1; i++) {
        x.beginPath();
        x.moveTo(-R * 0.8 + i * R * 0.35, R * 0.8);
        x.lineTo(R * 0.2 + i * R * 0.35, -R * 0.8);
        x.stroke();
      }
    }
  }
}

// Small logo badge for menus
export function logoDataUrl(liv, size = 64) {
  const c = cnv(size, size), x = c.getContext('2d');
  x.fillStyle = liv.style === 'plain' ? '#e8ebef' : liv.primary;
  x.beginPath();
  x.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
  x.fill();
  if (liv.logoImg) {
    x.save();
    x.beginPath();
    x.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
    x.clip();
    const im = liv.logoImg, k = (size * 0.8) / Math.max(im.width, im.height);
    x.drawImage(
      im,
      size / 2 - (im.width * k) / 2,
      size / 2 - (im.height * k) / 2,
      im.width * k,
      im.height * k
    );
    x.restore();
    return c.toDataURL();
  }
  x.translate(size / 2, size / 2);
  drawLogo(x, liv, size * 0.36);
  return c.toDataURL();
}
