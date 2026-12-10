const emerald = ['#166244', '#269774', '#41b08c', '#92d5aa', '#134b3b', '#55bc87'];
const gold = ['#d9a452', '#ffdb8b', '#fff0bb', '#c48a48', '#ffcb75'];
const jewels = ['#ffde8e', '#fc987d', '#dbd8ff', '#a4ecbb', '#f5b362'];
const tau = Math.PI * 2;

function seededRandom(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

export function particleField() {
  const random = seededRandom(186241);
  const pick = (palette) => palette[Math.floor(random() * palette.length)];
  const field = { tree: [], nebula: [], colors: [], sizes: [], phases: [] };
  function add(radius, angle, y, color, size) {
    field.tree.push(radius * Math.cos(angle), y, radius * Math.sin(angle));
    const spiral = random() < .88;
    const arm = Math.floor(random() * 2);
    const spread = 4.12 * Math.pow(random(), 1.19) + .07;
    const azimuth = arm * Math.PI + spread * 1.02 + (random() - random()) * (spiral ? .58 : tau);
    const x = Math.cos(azimuth) * spread;
    const z = Math.sin(azimuth) * spread;
    const thickness = (random() - random()) * (spiral ? .42 + .36 * Math.exp(-spread) : 2.75);
    field.nebula.push(x, .18 + thickness, z);
    field.colors.push(color);
    field.sizes.push(size);
    field.phases.push(random() * tau);
  }

  for (let i = 0; i < 7700; i++) {
    const height = 1 - Math.pow(random(), 1.25);
    const angle = random() * tau;
    const tiers = 1 - .24 * ((height * 6.7) % 1);
    const branch = .9 + .11 * Math.cos(8 * angle + height * 19) + .055 * Math.cos(17 * angle);
    const fill = random() < .77 ? .66 + .34 * Math.sqrt(random()) : Math.sqrt(random());
    const radius = (.025 + 3.05 * Math.pow(1 - height, .98)) * tiers * branch * fill;
    const color = random() < .09 ? pick(gold) : pick(emerald);
    add(radius, angle, -2.54 + 5.42 * height + (random() - .5) * .17, color, .75 + random() * 2.35);
  }
  for (let i = 0; i < 1500; i++) {
    const height = (i + random()) / 1500;
    const angle = height * tau * 5.25 + .75 + (random() - .5) * .07;
    const radius = .10 + 2.71 * Math.pow(1 - height, .98) + (random() - .5) * .14;
    add(radius, angle, -2.33 + 5.18 * height + (random() - .5) * .088, pick(gold), 1.25 + 2.65 * random());
  }
  for (let i = 0; i < 220; i++) {
    const height = .035 + random() * .87;
    const radius = (.09 + 2.74 * (1 - height)) * (.85 + .2 * random());
    const size = i < 65 ? 6.5 + random() * 5.2 : 2.3 + random() * 3.7;
    add(radius, random() * tau, -2.52 + 5.31 * height, pick(jewels), size);
  }
  for (let i = 0; i < 440; i++) {
    add(.27 * Math.sqrt(random()), random() * tau, -2.98 + random() * .61, pick(gold), 1.2 + random() * 2.2);
  }
  for (let i = 0; i < 260; i++) {
    const fraction = random();
    const radius = Math.sqrt(fraction) * (i < 180 ? 3.4 : 4.7);
    add(radius, random() * tau, -3.01 + random() * .078, pick(gold), .7 + random() * 2.6);
  }
  return field;
}

export function snowfall() {
  const random = seededRandom(102829);
  return Array.from({ length: 570 }, () => [
    (random() - .5) * 29, (random() - .5) * 16, -8 + random() * 11,
    .65 + random() ** 4 * 4.5, random() * tau,
  ]);
}

export function starTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const halo = ctx.createRadialGradient(128, 128, 2, 128, 128, 111);
  halo.addColorStop(0, '#ffe9acdf');
  halo.addColorStop(.22, '#f9c46c6c');
  halo.addColorStop(.55, '#e99f3829');
  halo.addColorStop(1, '#db9b3000');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, 256, 256);
  ctx.save();
  ctx.translate(128, 128);
  ctx.strokeStyle = '#ffe1a67d';
  ctx.lineWidth = 1;
  for (const angle of [0, Math.PI / 4, Math.PI / 2, 3 * Math.PI / 4]) {
    const length = angle % (Math.PI / 2) < .01 ? 102 : 63;
    ctx.beginPath();
    ctx.moveTo(-Math.cos(angle) * length, -Math.sin(angle) * length);
    ctx.lineTo(Math.cos(angle) * length, Math.sin(angle) * length);
    ctx.stroke();
  }
  const face = ctx.createLinearGradient(-26, -44, 29, 41);
  face.addColorStop(0, '#fffddc');
  face.addColorStop(.57, '#ffe2a0');
  face.addColorStop(1, '#e99e52');
  ctx.fillStyle = face;
  ctx.shadowColor = '#ffd183';
  ctx.shadowBlur = 15;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const angle = -Math.PI / 2 + i * Math.PI / 5;
    const radius = i % 2 === 0 ? (i === 0 ? 56 : 46) : 19;
    ctx.lineTo(Math.cos(angle) * radius, Math.sin(angle) * radius);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  return canvas;
}
