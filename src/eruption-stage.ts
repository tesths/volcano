import type { EruptionStageVisual, EruptionState, InquiryControlKey } from './model';

const SVG_NS = 'http://www.w3.org/2000/svg';
const XLINK_NS = 'http://www.w3.org/1999/xlink';
const SUNSET_TEXTURE = './assets/volcano/sunset-crater.jpg';
const KILAUEA_TEXTURE = './assets/volcano/kilauea-eruption.jpg';

interface EruptionStageRuntime {
  update(nextStage: EruptionStageSnapshot): void;
  replay(): void;
  dispose(): void;
}

export interface EruptionStageSnapshot {
  eruptionState: EruptionState;
  visual: EruptionStageVisual;
  focus?: InquiryControlKey | null;
}

interface Point {
  x: number;
  y: number;
}

interface PathSample {
  points: Point[];
  lengths: number[];
  total: number;
}

interface StageFrameState {
  phase: number;
  motion: number;
  focus: InquiryControlKey | null;
  focusStrength: number;
}

interface SmokePuff {
  node: SVGCircleElement;
  offset: number;
  drift: number;
  rise: number;
}

interface EjectaParticle {
  node: SVGCircleElement;
  offset: number;
  angle: number;
  distance: number;
  radius: number;
}

interface BubbleParticle {
  node: SVGCircleElement;
  offset: number;
  sway: number;
}

interface GlintParticle {
  node: SVGCircleElement;
  offset: number;
  radius: number;
}

interface SvgScene {
  render(visual: EruptionStageVisual, frame: StageFrameState): void;
  destroy(): void;
}

const activeHostDisposers = new WeakMap<HTMLElement, () => void>();

const volcanoSilhouettePath = `
  M70 540
  C131 506 192 452 259 376
  C323 304 388 229 454 175
  C476 157 498 144 519 138
  C527 136 536 136 544 138
  C565 145 586 159 608 179
  C672 236 733 311 790 389
  C845 466 894 516 940 540
  Z
`;

const cutFacePath = `
  M336 540
  C351 494 372 446 397 398
  C422 349 449 305 478 263
  C496 237 510 212 520 187
  C528 170 536 159 542 153
  C551 168 560 193 569 226
  C583 274 596 326 607 380
  C619 432 629 485 640 540
  C592 533 547 528 504 527
  C449 527 394 531 336 540
  Z
`;

const conduitPath = `
  M508 456
  C509 418 511 379 513 340
  C515 302 516 266 516 232
  C516 214 514 197 510 181
  C509 171 509 163 513 156
  C517 151 520 149 522 149
  C524 149 527 151 531 156
  C535 163 535 171 534 181
  C530 198 528 214 528 232
  C528 266 529 302 531 340
  C533 379 535 418 536 456
  C532 463 527 466 522 466
  C517 466 512 463 508 456
  Z
`;

const ventPath = `
  M480 168
  C488 151 502 141 520 139
  C539 137 556 141 570 151
  C582 159 589 170 590 181
  C588 193 579 202 566 208
  C550 215 531 218 513 217
  C497 215 485 209 477 200
  C473 191 474 178 480 168
  Z
`;

const plumePath = `
  M522 176
  C520 154 520 130 523 107
  C526 88 530 74 535 64
  C541 72 546 85 549 103
  C552 124 551 148 548 172
  C555 186 561 201 566 217
  C571 231 571 244 567 256
  C560 268 550 276 539 278
  C527 280 516 276 507 269
  C499 262 493 252 491 240
  C489 228 492 216 498 203
  C505 192 515 183 522 176
  Z
`;

const chamberPath = `
  M352 484
  C367 440 408 414 457 409
  C480 406 497 399 509 386
  C515 378 519 371 522 367
  C526 371 530 378 536 386
  C548 399 565 406 588 409
  C610 412 628 420 640 432
  C651 444 657 462 657 481
  C639 503 621 518 589 528
  C550 540 500 543 451 537
  C405 531 369 516 351 498
  C346 493 347 488 352 484
  Z
`;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function lerp(from: number, to: number, amount: number): number {
  return from + (to - from) * amount;
}

function approach(current: number, target: number, speed: number, deltaSeconds: number): number {
  const amount = 1 - Math.exp(-speed * deltaSeconds);
  return lerp(current, target, amount);
}

function cloneVisual(visual: EruptionStageVisual): EruptionStageVisual {
  return { ...visual };
}

function maxVisualDelta(current: EruptionStageVisual, target: EruptionStageVisual): number {
  return Math.max(
    Math.abs(current.chamber - target.chamber),
    Math.abs(current.conduit - target.conduit),
    Math.abs(current.plume - target.plume),
    Math.abs(current.runoff - target.runoff),
    Math.abs(current.ejecta - target.ejecta),
    Math.abs(current.pressure - target.pressure),
  );
}

function createSvgElement<K extends keyof SVGElementTagNameMap>(
  doc: Document,
  tag: K,
): SVGElementTagNameMap[K] {
  return doc.createElementNS(SVG_NS, tag);
}

function setAttributes(element: Element, attributes: Record<string, number | string | undefined>): void {
  Object.entries(attributes).forEach(([key, value]) => {
    if (value === undefined) {
      return;
    }

    element.setAttribute(key, String(value));
  });
}

function setImageHref(image: SVGImageElement, href: string): void {
  image.setAttribute('href', href);
  image.setAttributeNS(XLINK_NS, 'href', href);
}

function createTextureImage(
  doc: Document,
  href: string,
  preserveAspectRatio = 'xMidYMid slice',
): SVGImageElement {
  const image = createSvgElement(doc, 'image');
  setImageHref(image, href);
  image.setAttribute('preserveAspectRatio', preserveAspectRatio);
  return image;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function configureRuntimeCanvas(canvas: HTMLCanvasElement): HTMLCanvasElement {
  canvas.dataset.role = 'cross-section-canvas';
  canvas.classList.add('cross-section-canvas');
  canvas.style.position = 'absolute';
  canvas.style.inset = '0';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.opacity = '0';
  canvas.style.pointerEvents = 'none';
  canvas.style.zIndex = '0';
  canvas.setAttribute('aria-hidden', 'true');
  return canvas;
}

function ensureCanvas(host: HTMLElement, preferredCanvas?: HTMLCanvasElement): HTMLCanvasElement {
  if (preferredCanvas) {
    return configureRuntimeCanvas(preferredCanvas);
  }

  const exactMatch = host.querySelector('canvas[data-role="cross-section-canvas"]');

  if (exactMatch instanceof HTMLCanvasElement) {
    return configureRuntimeCanvas(exactMatch);
  }

  const canvas = host.ownerDocument.createElement('canvas');
  configureRuntimeCanvas(canvas);
  host.insertBefore(canvas, host.firstChild);
  return canvas;
}

function buildPathSample(points: Point[]): PathSample {
  const lengths: number[] = [0];
  let total = 0;

  for (let index = 1; index < points.length; index += 1) {
    total += Math.hypot(points[index].x - points[index - 1].x, points[index].y - points[index - 1].y);
    lengths.push(total);
  }

  return {
    points,
    lengths,
    total,
  };
}

function samplePath(path: PathSample, progress: number): Point {
  if (path.points.length === 0) {
    return { x: 0, y: 0 };
  }

  if (path.points.length === 1 || path.total === 0) {
    return path.points[0];
  }

  const target = clamp(progress, 0, 1) * path.total;
  let segmentIndex = 0;

  while (segmentIndex < path.lengths.length - 2 && path.lengths[segmentIndex + 1] < target) {
    segmentIndex += 1;
  }

  const startLength = path.lengths[segmentIndex];
  const endLength = path.lengths[segmentIndex + 1] ?? path.total;
  const span = endLength - startLength || 1;
  const amount = (target - startLength) / span;
  const start = path.points[segmentIndex];
  const end = path.points[Math.min(segmentIndex + 1, path.points.length - 1)];

  return {
    x: lerp(start.x, end.x, amount),
    y: lerp(start.y, end.y, amount),
  };
}

function createRuntimeSvg(host: HTMLElement, anchorCanvas: HTMLCanvasElement): SVGSVGElement {
  const existing = host.querySelector<SVGSVGElement>('svg[data-runtime-node="stage-svg"]');

  if (existing) {
    existing.remove();
  }

  const svg = createSvgElement(host.ownerDocument, 'svg');
  svg.dataset.runtimeNode = 'stage-svg';
  setAttributes(svg, {
    viewBox: '0 0 1000 640',
    preserveAspectRatio: 'xMidYMid meet',
    'aria-hidden': 'true',
  });
  svg.style.position = 'absolute';
  svg.style.inset = '0';
  svg.style.width = '100%';
  svg.style.height = '100%';
  svg.style.display = 'block';
  svg.style.zIndex = '1';
  svg.style.overflow = 'visible';

  if (anchorCanvas.nextSibling) {
    host.insertBefore(svg, anchorCanvas.nextSibling);
  } else if (anchorCanvas) {
    host.appendChild(svg);
  } else {
    host.prepend(svg);
  }

  return svg;
}

function buildScene(host: HTMLElement, anchorCanvas: HTMLCanvasElement): SvgScene {
  const doc = host.ownerDocument;
  const svg = createRuntimeSvg(host, anchorCanvas);
  const uid = `volcano-${Math.random().toString(36).slice(2, 9)}`;
  const runoffPrimaryPath = buildPathSample([
    { x: 554, y: 180 },
    { x: 589, y: 199 },
    { x: 624, y: 228 },
    { x: 664, y: 272 },
    { x: 707, y: 330 },
    { x: 750, y: 397 },
    { x: 791, y: 467 },
    { x: 827, y: 528 },
    { x: 840, y: 540 },
  ]);
  const runoffBranchPath = buildPathSample([
    { x: 561, y: 186 },
    { x: 595, y: 209 },
    { x: 632, y: 243 },
    { x: 673, y: 290 },
    { x: 712, y: 346 },
    { x: 747, y: 408 },
    { x: 779, y: 466 },
    { x: 804, y: 511 },
  ]);
  const strataBands = [
    '364,492 415,451 468,410 523,371 578,333 624,297',
    '348,457 400,416 454,376 510,336 567,296 616,256',
    '334,423 386,381 441,340 499,299 556,258 607,218',
    '327,390 379,348 434,306 491,265 548,224 599,184',
    '322,357 373,315 427,273 483,231 537,190 586,158',
  ];
  const crackLines = [
    '402,472 433,439 468,407',
    '456,405 491,371 528,339',
    '514,338 550,305 584,274',
    '560,280 588,248 611,216',
  ];

  const defs = createSvgElement(doc, 'defs');
  svg.appendChild(defs);

  const skyGradient = createSvgElement(doc, 'linearGradient');
  setAttributes(skyGradient, {
    id: `${uid}-sky`,
    x1: '0%',
    y1: '0%',
    x2: '0%',
    y2: '100%',
  });
  skyGradient.innerHTML = `
    <stop offset="0%" stop-color="#fffaf2"></stop>
    <stop offset="30%" stop-color="#ffe1b0"></stop>
    <stop offset="64%" stop-color="#d69a68"></stop>
    <stop offset="100%" stop-color="#4f3026"></stop>
  `;
  defs.appendChild(skyGradient);

  const rockGradient = createSvgElement(doc, 'linearGradient');
  setAttributes(rockGradient, {
    id: `${uid}-rock`,
    x1: '0%',
    y1: '0%',
    x2: '100%',
    y2: '100%',
  });
  rockGradient.innerHTML = `
    <stop offset="0%" stop-color="#b48366"></stop>
    <stop offset="42%" stop-color="#745041"></stop>
    <stop offset="100%" stop-color="#2f1f19"></stop>
  `;
  defs.appendChild(rockGradient);

  const cutGradient = createSvgElement(doc, 'linearGradient');
  setAttributes(cutGradient, {
    id: `${uid}-cut`,
    x1: '0%',
    y1: '0%',
    x2: '100%',
    y2: '100%',
  });
  cutGradient.innerHTML = `
    <stop offset="0%" stop-color="#f0caa6"></stop>
    <stop offset="42%" stop-color="#ca956e"></stop>
    <stop offset="100%" stop-color="#825845"></stop>
  `;
  defs.appendChild(cutGradient);

  const lavaGradient = createSvgElement(doc, 'linearGradient');
  setAttributes(lavaGradient, {
    id: `${uid}-lava`,
    x1: '0%',
    y1: '0%',
    x2: '0%',
    y2: '100%',
  });
  lavaGradient.innerHTML = `
    <stop offset="0%" stop-color="#fff6c9"></stop>
    <stop offset="18%" stop-color="#ffd56c"></stop>
    <stop offset="52%" stop-color="#ff8b2d"></stop>
    <stop offset="100%" stop-color="#b93a16"></stop>
  `;
  defs.appendChild(lavaGradient);

  const smokeGradient = createSvgElement(doc, 'radialGradient');
  setAttributes(smokeGradient, {
    id: `${uid}-smoke`,
    cx: '50%',
    cy: '50%',
    r: '50%',
  });
  smokeGradient.innerHTML = `
    <stop offset="0%" stop-color="#fff8ee" stop-opacity="0.94"></stop>
    <stop offset="45%" stop-color="#d8c5b3" stop-opacity="0.7"></stop>
    <stop offset="100%" stop-color="#645147" stop-opacity="0"></stop>
  `;
  defs.appendChild(smokeGradient);

  const apronGradient = createSvgElement(doc, 'linearGradient');
  setAttributes(apronGradient, {
    id: `${uid}-apron`,
    x1: '0%',
    y1: '0%',
    x2: '100%',
    y2: '100%',
  });
  apronGradient.innerHTML = `
    <stop offset="0%" stop-color="#4b3029"></stop>
    <stop offset="44%" stop-color="#2e1d18"></stop>
    <stop offset="100%" stop-color="#150d0b"></stop>
  `;
  defs.appendChild(apronGradient);

  const blurSoft = createSvgElement(doc, 'filter');
  setAttributes(blurSoft, { id: `${uid}-blur-soft`, x: '-30%', y: '-30%', width: '160%', height: '160%' });
  blurSoft.innerHTML = '<feGaussianBlur stdDeviation="8"></feGaussianBlur>';
  defs.appendChild(blurSoft);

  const blurWide = createSvgElement(doc, 'filter');
  setAttributes(blurWide, { id: `${uid}-blur-wide`, x: '-40%', y: '-40%', width: '180%', height: '180%' });
  blurWide.innerHTML = '<feGaussianBlur stdDeviation="18"></feGaussianBlur>';
  defs.appendChild(blurWide);

  const blurPlume = createSvgElement(doc, 'filter');
  setAttributes(blurPlume, { id: `${uid}-blur-plume`, x: '-40%', y: '-40%', width: '180%', height: '180%' });
  blurPlume.innerHTML = '<feGaussianBlur stdDeviation="14"></feGaussianBlur>';
  defs.appendChild(blurPlume);

  const blurTiny = createSvgElement(doc, 'filter');
  setAttributes(blurTiny, { id: `${uid}-blur-tiny`, x: '-25%', y: '-25%', width: '150%', height: '150%' });
  blurTiny.innerHTML = '<feGaussianBlur stdDeviation="2.2"></feGaussianBlur>';
  defs.appendChild(blurTiny);

  const volcanoClip = createSvgElement(doc, 'clipPath');
  setAttributes(volcanoClip, { id: `${uid}-volcano-clip`, clipPathUnits: 'userSpaceOnUse' });
  volcanoClip.innerHTML = `<path d="${volcanoSilhouettePath}"></path>`;
  defs.appendChild(volcanoClip);

  const cutClip = createSvgElement(doc, 'clipPath');
  setAttributes(cutClip, { id: `${uid}-cut-clip`, clipPathUnits: 'userSpaceOnUse' });
  cutClip.innerHTML = `<path d="${cutFacePath}"></path>`;
  defs.appendChild(cutClip);

  const conduitClip = createSvgElement(doc, 'clipPath');
  setAttributes(conduitClip, { id: `${uid}-conduit-clip`, clipPathUnits: 'userSpaceOnUse' });
  conduitClip.innerHTML = `<path d="${conduitPath}"></path>`;
  defs.appendChild(conduitClip);

  const chamberClip = createSvgElement(doc, 'clipPath');
  setAttributes(chamberClip, { id: `${uid}-chamber-clip`, clipPathUnits: 'userSpaceOnUse' });
  chamberClip.innerHTML = `<path d="${chamberPath}"></path>`;
  defs.appendChild(chamberClip);

  const plumeClip = createSvgElement(doc, 'clipPath');
  setAttributes(plumeClip, { id: `${uid}-plume-clip`, clipPathUnits: 'userSpaceOnUse' });
  plumeClip.innerHTML = `<path d="${plumePath}"></path>`;
  defs.appendChild(plumeClip);

  const sceneGroup = createSvgElement(doc, 'g');
  svg.appendChild(sceneGroup);

  const background = createSvgElement(doc, 'rect');
  setAttributes(background, { x: 0, y: 0, width: 1000, height: 640, fill: `url(#${uid}-sky)` });
  sceneGroup.appendChild(background);

  const skyGlow = createSvgElement(doc, 'ellipse');
  setAttributes(skyGlow, {
    cx: 514,
    cy: 128,
    rx: 226,
    ry: 112,
    fill: '#ffd27a',
    opacity: 0.3,
    filter: `url(#${uid}-blur-wide)`,
  });
  sceneGroup.appendChild(skyGlow);

  const horizonMist = createSvgElement(doc, 'ellipse');
  setAttributes(horizonMist, {
    cx: 510,
    cy: 220,
    rx: 360,
    ry: 92,
    fill: '#fff0cf',
    opacity: 0.12,
    filter: `url(#${uid}-blur-wide)`,
  });
  sceneGroup.appendChild(horizonMist);

  const apron = createSvgElement(doc, 'path');
  setAttributes(apron, {
    d: `
      M0 540
      C88 522 172 515 255 520
      C344 526 429 541 520 545
      C615 549 707 538 798 524
      C876 512 940 508 1000 518
      L1000 640
      L0 640
      Z
    `,
    fill: `url(#${uid}-apron)`,
    opacity: 0.96,
  });
  sceneGroup.appendChild(apron);

  const apronGlow = createSvgElement(doc, 'ellipse');
  setAttributes(apronGlow, {
    cx: 828,
    cy: 500,
    rx: 264,
    ry: 84,
    fill: '#ffb665',
    opacity: 0.08,
    filter: `url(#${uid}-blur-wide)`,
  });
  sceneGroup.appendChild(apronGlow);

  const volcanoGroup = createSvgElement(doc, 'g');
  sceneGroup.appendChild(volcanoGroup);

  const volcanoBase = createSvgElement(doc, 'path');
  setAttributes(volcanoBase, {
    d: volcanoSilhouettePath,
    fill: `url(#${uid}-rock)`,
    stroke: '#8f6854',
    'stroke-width': 2,
    'stroke-linejoin': 'round',
  });
  volcanoGroup.appendChild(volcanoBase);

  const volcanoTexture = createTextureImage(doc, SUNSET_TEXTURE);
  setAttributes(volcanoTexture, {
    x: 0,
    y: 54,
    width: 1000,
    height: 500,
    opacity: 0.18,
    'clip-path': `url(#${uid}-volcano-clip)`,
  });
  volcanoTexture.style.filter = 'saturate(0.38) brightness(0.8) contrast(1.04)';
  volcanoGroup.appendChild(volcanoTexture);

  const volcanoShade = createSvgElement(doc, 'path');
  setAttributes(volcanoShade, {
    d: volcanoSilhouettePath,
    fill: '#221512',
    opacity: 0.16,
    filter: `url(#${uid}-blur-soft)`,
  });
  volcanoGroup.appendChild(volcanoShade);

  const volcanoRidge = createSvgElement(doc, 'path');
  setAttributes(volcanoRidge, {
    d: 'M542 126 C595 185 648 261 699 344 C742 413 781 479 818 540',
    fill: 'none',
    stroke: '#d6ae8e',
    'stroke-opacity': 0.14,
    'stroke-width': 6,
    'stroke-linecap': 'round',
    filter: `url(#${uid}-blur-tiny)`,
  });
  volcanoGroup.appendChild(volcanoRidge);

  const cutFace = createSvgElement(doc, 'path');
  setAttributes(cutFace, {
    d: cutFacePath,
    fill: `url(#${uid}-cut)`,
    opacity: 0.98,
    stroke: '#f6ddbf',
    'stroke-opacity': 0.2,
    'stroke-width': 2,
    'stroke-linejoin': 'round',
  });
  volcanoGroup.appendChild(cutFace);

  const cutTexture = createTextureImage(doc, SUNSET_TEXTURE);
  setAttributes(cutTexture, {
    x: 332,
    y: 124,
    width: 320,
    height: 430,
    opacity: 0.06,
    'clip-path': `url(#${uid}-cut-clip)`,
  });
  cutTexture.style.filter = 'grayscale(1) brightness(0.7) contrast(1.04) saturate(0.18)';
  volcanoGroup.appendChild(cutTexture);

  const crackNodes = crackLines.map((points, index) => {
    const crack = createSvgElement(doc, 'polyline');
    setAttributes(crack, {
      points,
      fill: 'none',
      stroke: index % 2 === 0 ? '#f5d6b2' : '#8d614d',
      'stroke-opacity': index % 2 === 0 ? 0.14 : 0.1,
      'stroke-width': index % 2 === 0 ? 1.8 : 1.2,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    });
    volcanoGroup.appendChild(crack);
    return crack;
  });

  const strataNodes = strataBands.map((points, index) => {
    const band = createSvgElement(doc, 'polyline');
    setAttributes(band, {
      points,
      fill: 'none',
      stroke: index % 2 === 0 ? '#f1cfaa' : '#b57f60',
      'stroke-opacity': index % 2 === 0 ? 0.16 : 0.1,
      'stroke-width': index % 2 === 0 ? 1.8 : 1.2,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    });
    volcanoGroup.appendChild(band);
    return band;
  });

  const chamberShadow = createSvgElement(doc, 'ellipse');
  setAttributes(chamberShadow, {
    cx: 505,
    cy: 474,
    rx: 136,
    ry: 72,
    fill: '#3a2017',
    opacity: 0.42,
    filter: `url(#${uid}-blur-soft)`,
  });
  volcanoGroup.appendChild(chamberShadow);

  const chamberGlow = createSvgElement(doc, 'ellipse');
  setAttributes(chamberGlow, {
    cx: 505,
    cy: 470,
    rx: 184,
    ry: 100,
    fill: '#ff993d',
    opacity: 0.18,
    filter: `url(#${uid}-blur-wide)`,
  });
  volcanoGroup.appendChild(chamberGlow);

  const chamberShell = createSvgElement(doc, 'path');
  setAttributes(chamberShell, {
    d: chamberPath,
    fill: '#341e18',
    stroke: '#a06d57',
    'stroke-width': 2.2,
    'stroke-linejoin': 'round',
  });
  volcanoGroup.appendChild(chamberShell);

  const chamberFillGlow = createSvgElement(doc, 'rect');
  setAttributes(chamberFillGlow, {
    x: 338,
    y: 454,
    width: 332,
    height: 92,
    rx: 22,
    ry: 22,
    fill: '#ffab44',
    opacity: 0.16,
    filter: `url(#${uid}-blur-soft)`,
    'clip-path': `url(#${uid}-chamber-clip)`,
  });
  volcanoGroup.appendChild(chamberFillGlow);

  const chamberFill = createSvgElement(doc, 'rect');
  setAttributes(chamberFill, {
    x: 344,
    y: 468,
    width: 320,
    height: 78,
    rx: 18,
    ry: 18,
    fill: `url(#${uid}-lava)`,
    opacity: 0.86,
    'clip-path': `url(#${uid}-chamber-clip)`,
  });
  volcanoGroup.appendChild(chamberFill);

  const chamberSurface = createSvgElement(doc, 'ellipse');
  setAttributes(chamberSurface, {
    cx: 522,
    cy: 476,
    rx: 84,
    ry: 18,
    fill: '#fff3bf',
    opacity: 0.3,
    'clip-path': `url(#${uid}-chamber-clip)`,
  });
  volcanoGroup.appendChild(chamberSurface);

  const chamberFeedGlow = createSvgElement(doc, 'path');
  setAttributes(chamberFeedGlow, {
    d: `
      M488 474
      C495 448 503 425 513 402
      C518 392 521 384 522 379
      C523 384 526 392 531 402
      C541 425 549 448 556 474
      C548 482 537 486 522 486
      C507 486 496 482 488 474
      Z
    `,
    fill: '#ffb356',
    opacity: 0,
    filter: `url(#${uid}-blur-soft)`,
  });
  volcanoGroup.appendChild(chamberFeedGlow);

  const chamberFeedFill = createSvgElement(doc, 'path');
  setAttributes(chamberFeedFill, {
    d: `
      M496 472
      C502 448 509 427 517 406
      C520 397 521 390 522 386
      C523 390 524 397 527 406
      C535 427 542 448 548 472
      C542 478 533 482 522 482
      C511 482 502 478 496 472
      Z
    `,
    fill: `url(#${uid}-lava)`,
    opacity: 0,
  });
  volcanoGroup.appendChild(chamberFeedFill);

  const chamberRim = createSvgElement(doc, 'path');
  setAttributes(chamberRim, {
    d: `
      M368 484
      C384 453 418 432 462 426
      C485 422 501 414 513 400
      C517 395 520 390 522 387
      C525 390 528 395 532 400
      C544 414 561 422 584 426
      C605 429 621 437 632 448
      C641 458 646 470 646 483
      C641 496 628 505 606 512
      C578 521 540 524 501 521
      C460 518 421 506 392 491
    `,
    fill: 'none',
    stroke: '#fff0bf',
    'stroke-opacity': 0.22,
    'stroke-width': 2.4,
    'stroke-linecap': 'round',
  });
  volcanoGroup.appendChild(chamberRim);

  const conduitShell = createSvgElement(doc, 'path');
  setAttributes(conduitShell, {
    d: conduitPath,
    fill: '#34211a',
    stroke: '#b37b5f',
    'stroke-width': 2.4,
    'stroke-linejoin': 'round',
  });
  volcanoGroup.appendChild(conduitShell);

  const conduitGlow = createSvgElement(doc, 'rect');
  setAttributes(conduitGlow, {
    x: 503,
    y: 182,
    width: 38,
    height: 298,
    rx: 14,
    ry: 14,
    fill: '#ffb74f',
    opacity: 0.12,
    filter: `url(#${uid}-blur-soft)`,
    'clip-path': `url(#${uid}-conduit-clip)`,
  });
  volcanoGroup.appendChild(conduitGlow);

  const conduitFill = createSvgElement(doc, 'rect');
  setAttributes(conduitFill, {
    x: 506,
    y: 428,
    width: 32,
    height: 18,
    rx: 13,
    ry: 13,
    fill: `url(#${uid}-lava)`,
    opacity: 0.76,
    'clip-path': `url(#${uid}-conduit-clip)`,
  });
  volcanoGroup.appendChild(conduitFill);

  const conduitSurface = createSvgElement(doc, 'ellipse');
  setAttributes(conduitSurface, {
    cx: 522,
    cy: 428,
    rx: 15,
    ry: 7,
    fill: '#fff4c3',
    opacity: 0.68,
    'clip-path': `url(#${uid}-conduit-clip)`,
  });
  volcanoGroup.appendChild(conduitSurface);

  const bubbleNodes: BubbleParticle[] = Array.from({ length: 6 }, (_, index) => {
    const bubble = createSvgElement(doc, 'circle');
    setAttributes(bubble, {
      cx: 522,
      cy: 428,
      r: 3.5,
      fill: '#fff2ba',
      opacity: 0.22,
    });
    volcanoGroup.appendChild(bubble);

    return {
      node: bubble,
      offset: index / 6,
      sway: index % 2 === 0 ? -5 : 5,
    };
  });

  const ventHalo = createSvgElement(doc, 'circle');
  setAttributes(ventHalo, {
    cx: 522,
    cy: 178,
    r: 40,
    fill: '#ffcb78',
    opacity: 0.14,
    filter: `url(#${uid}-blur-wide)`,
  });
  volcanoGroup.appendChild(ventHalo);

  const shockRing = createSvgElement(doc, 'ellipse');
  setAttributes(shockRing, {
    cx: 522,
    cy: 178,
    rx: 42,
    ry: 16,
    fill: 'none',
    stroke: '#ffd891',
    'stroke-width': 2.6,
    opacity: 0.08,
    filter: `url(#${uid}-blur-soft)`,
  });
  volcanoGroup.appendChild(shockRing);

  const ventRim = createSvgElement(doc, 'path');
  setAttributes(ventRim, {
    d: ventPath,
    fill: '#22130f',
    stroke: '#cc8f67',
    'stroke-width': 2,
    'stroke-linejoin': 'round',
  });
  volcanoGroup.appendChild(ventRim);

  const ventCore = createSvgElement(doc, 'path');
  setAttributes(ventCore, {
    d: `
      M498 175
      C505 164 517 158 531 158
      C546 158 558 164 565 174
      C561 183 553 189 542 193
      C529 196 516 196 505 193
      C499 189 495 182 498 175
      Z
    `,
    fill: '#0f0705',
    opacity: 0.9,
  });
  volcanoGroup.appendChild(ventCore);

  const runoffChannel = createSvgElement(doc, 'path');
  setAttributes(runoffChannel, {
    d: 'M554 180 C589 199 624 228 664 272 C707 330 750 397 791 467 C811 503 826 526 840 540',
    fill: 'none',
    stroke: '#140c0a',
    'stroke-width': 30,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    opacity: 0.14,
    filter: `url(#${uid}-blur-soft)`,
  });
  volcanoGroup.appendChild(runoffChannel);

  const runoffChannelRim = createSvgElement(doc, 'path');
  setAttributes(runoffChannelRim, {
    d: 'M554 180 C589 199 624 228 664 272 C707 330 750 397 791 467 C811 503 826 526 840 540',
    fill: 'none',
    stroke: '#8c5736',
    'stroke-width': 3.5,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    opacity: 0.14,
  });
  volcanoGroup.appendChild(runoffChannelRim);

  const runoffPrimaryOuter = createSvgElement(doc, 'path');
  setAttributes(runoffPrimaryOuter, {
    d: 'M554 180 C589 199 624 228 664 272 C707 330 750 397 791 467 C811 503 826 526 840 540',
    fill: 'none',
    stroke: '#ff6421',
    'stroke-width': 22,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    opacity: 0,
    filter: `url(#${uid}-blur-soft)`,
  });
  volcanoGroup.appendChild(runoffPrimaryOuter);

  const runoffPrimaryCore = createSvgElement(doc, 'path');
  setAttributes(runoffPrimaryCore, {
    d: 'M554 180 C589 199 624 228 664 272 C707 330 750 397 791 467 C811 503 826 526 840 540',
    fill: 'none',
    stroke: `url(#${uid}-lava)`,
    'stroke-width': 6.5,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    opacity: 0,
  });
  volcanoGroup.appendChild(runoffPrimaryCore);

  const runoffBranchOuter = createSvgElement(doc, 'path');
  setAttributes(runoffBranchOuter, {
    d: 'M561 186 C595 209 632 243 673 290 C712 346 747 408 779 466 C793 490 801 504 804 511',
    fill: 'none',
    stroke: '#ff8c37',
    'stroke-width': 13.5,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    opacity: 0,
    filter: `url(#${uid}-blur-soft)`,
  });
  volcanoGroup.appendChild(runoffBranchOuter);

  const runoffBranchCore = createSvgElement(doc, 'path');
  setAttributes(runoffBranchCore, {
    d: 'M561 186 C595 209 632 243 673 290 C712 346 747 408 779 466 C793 490 801 504 804 511',
    fill: 'none',
    stroke: '#ffe9a9',
    'stroke-width': 4.4,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    opacity: 0,
  });
  volcanoGroup.appendChild(runoffBranchCore);

  const runoffLip = createSvgElement(doc, 'ellipse');
  setAttributes(runoffLip, {
    cx: 567,
    cy: 192,
    rx: 24,
    ry: 9,
    fill: '#ffc95c',
    opacity: 0,
    filter: `url(#${uid}-blur-soft)`,
  });
  volcanoGroup.appendChild(runoffLip);

  const runoffGlints: GlintParticle[] = Array.from({ length: 6 }, (_, index) => {
    const glint = createSvgElement(doc, 'circle');
    setAttributes(glint, {
      cx: 554,
      cy: 180,
      r: index % 2 === 0 ? 4.8 : 3.8,
      fill: '#fff3c8',
      opacity: 0,
      filter: `url(#${uid}-blur-tiny)`,
    });
    volcanoGroup.appendChild(glint);

    return {
      node: glint,
      offset: index / 6,
      radius: index % 2 === 0 ? 5.4 : 4.4,
    };
  });

  const plumeGroup = createSvgElement(doc, 'g');
  sceneGroup.appendChild(plumeGroup);

  const plumeHalo = createSvgElement(doc, 'circle');
  setAttributes(plumeHalo, {
    cx: 522,
    cy: 120,
    r: 50,
    fill: '#ffcb72',
    opacity: 0.05,
    filter: `url(#${uid}-blur-wide)`,
  });
  plumeGroup.appendChild(plumeHalo);

  const plumeTexture = createTextureImage(doc, KILAUEA_TEXTURE, 'xMaxYMid slice');
  setAttributes(plumeTexture, {
    x: 412,
    y: 26,
    width: 220,
    height: 280,
    opacity: 0.01,
    'clip-path': `url(#${uid}-plume-clip)`,
  });
  plumeTexture.style.filter = 'saturate(1.08) brightness(1.02) contrast(1.08)';
  plumeGroup.appendChild(plumeTexture);

  const plumeOuter = createSvgElement(doc, 'path');
  setAttributes(plumeOuter, {
    d: plumePath,
    fill: '#ff9d3e',
    opacity: 0.06,
    filter: `url(#${uid}-blur-plume)`,
  });
  plumeGroup.appendChild(plumeOuter);

  const plumeCore = createSvgElement(doc, 'path');
  setAttributes(plumeCore, {
    d: `
      M512 175
      C508 148 509 123 514 100
      C519 82 524 72 530 70
      C537 72 542 82 547 100
      C552 123 553 148 548 175
      C556 189 562 203 568 219
      C573 234 574 247 570 259
      C564 272 555 280 543 283
      C530 286 518 284 507 278
      C496 272 489 263 487 250
      C487 236 491 222 497 209
      C503 195 508 183 512 175
      Z
    `,
    fill: `url(#${uid}-lava)`,
    opacity: 0.16,
  });
  plumeGroup.appendChild(plumeCore);

  const jetOuter = createSvgElement(doc, 'path');
  setAttributes(jetOuter, {
    d: 'M522 178 C520 151 520 126 523 102 C525 80 529 59 535 40',
    fill: 'none',
    stroke: '#ff8f2f',
    'stroke-width': 14,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    opacity: 0,
    filter: `url(#${uid}-blur-soft)`,
  });
  plumeGroup.appendChild(jetOuter);

  const jetCore = createSvgElement(doc, 'path');
  setAttributes(jetCore, {
    d: 'M522 178 C521 151 522 126 525 101 C527 80 531 59 537 41',
    fill: 'none',
    stroke: '#fff4c3',
    'stroke-width': 4.5,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    opacity: 0,
  });
  plumeGroup.appendChild(jetCore);

  const jetLeftOuter = createSvgElement(doc, 'path');
  setAttributes(jetLeftOuter, {
    d: 'M520 178 C512 157 502 141 490 126 C478 110 467 96 455 82',
    fill: 'none',
    stroke: '#ff8f2f',
    'stroke-width': 10,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    opacity: 0,
    filter: `url(#${uid}-blur-soft)`,
  });
  plumeGroup.appendChild(jetLeftOuter);

  const jetLeftCore = createSvgElement(doc, 'path');
  setAttributes(jetLeftCore, {
    d: 'M520 178 C513 158 503 142 492 127 C481 112 470 97 459 84',
    fill: 'none',
    stroke: '#fff4c3',
    'stroke-width': 3.2,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    opacity: 0,
  });
  plumeGroup.appendChild(jetLeftCore);

  const jetRightOuter = createSvgElement(doc, 'path');
  setAttributes(jetRightOuter, {
    d: 'M524 178 C534 156 545 139 557 124 C569 109 582 94 595 80',
    fill: 'none',
    stroke: '#ff8f2f',
    'stroke-width': 10,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    opacity: 0,
    filter: `url(#${uid}-blur-soft)`,
  });
  plumeGroup.appendChild(jetRightOuter);

  const jetRightCore = createSvgElement(doc, 'path');
  setAttributes(jetRightCore, {
    d: 'M524 178 C533 157 544 140 556 125 C568 111 580 97 592 84',
    fill: 'none',
    stroke: '#fff4c3',
    'stroke-width': 3.2,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    opacity: 0,
  });
  plumeGroup.appendChild(jetRightCore);

  const fountainCrown = createSvgElement(doc, 'path');
  setAttributes(fountainCrown, {
    d: 'M487 156 C499 146 511 140 523 139 C536 140 549 146 563 158',
    fill: 'none',
    stroke: '#ffd891',
    'stroke-width': 4.2,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    opacity: 0,
    filter: `url(#${uid}-blur-tiny)`,
  });
  plumeGroup.appendChild(fountainCrown);

  const plumeCloudA = createSvgElement(doc, 'circle');
  setAttributes(plumeCloudA, {
    cx: 522,
    cy: 48,
    r: 30,
    fill: `url(#${uid}-smoke)`,
    opacity: 0.12,
  });
  plumeGroup.appendChild(plumeCloudA);

  const plumeCloudB = createSvgElement(doc, 'circle');
  setAttributes(plumeCloudB, {
    cx: 502,
    cy: 68,
    r: 22,
    fill: `url(#${uid}-smoke)`,
    opacity: 0.1,
  });
  plumeGroup.appendChild(plumeCloudB);

  const plumeCloudC = createSvgElement(doc, 'circle');
  setAttributes(plumeCloudC, {
    cx: 544,
    cy: 60,
    r: 26,
    fill: `url(#${uid}-smoke)`,
    opacity: 0.1,
  });
  plumeGroup.appendChild(plumeCloudC);

  const smokeNodes: SmokePuff[] = Array.from({ length: 7 }, (_, index) => {
    const puff = createSvgElement(doc, 'circle');
    setAttributes(puff, {
      cx: 522,
      cy: 178,
      r: 10,
      fill: `url(#${uid}-smoke)`,
      opacity: 0,
    });
    plumeGroup.appendChild(puff);

    return {
      node: puff,
      offset: index / 7,
      drift: 10 + index * 3.2,
      rise: 70 + index * 16,
    };
  });

  const ejectaNodes: EjectaParticle[] = Array.from({ length: 32 }, (_, index) => {
    const particle = createSvgElement(doc, 'circle');
    const fill =
      index % 5 === 0 ? '#fff7df' : index % 5 === 1 ? '#ffd17b' : index % 5 === 2 ? '#ff9a3a' : index % 5 === 3 ? '#ff6b2b' : '#fff1bf';

    setAttributes(particle, {
      cx: 522,
      cy: 178,
      r: index % 5 === 0 ? 6.8 : index % 2 === 0 ? 5 : 4.2,
      fill,
      opacity: 0,
    });
    particle.setAttribute('filter', `url(#${uid}-blur-tiny)`);
    plumeGroup.appendChild(particle);

    const angle = (-144 + index * 4.9) * (Math.PI / 180);

    return {
      node: particle,
      offset: index / 32,
      angle,
      distance: 54 + index * 8.9,
      radius: index % 5 === 0 ? 6.8 : index % 2 === 0 ? 5 : 4.2,
    };
  });

  return {
    render(visual: EruptionStageVisual, frame: StageFrameState) {
      const { phase, motion, focus, focusStrength } = frame;
      const chamberFocus = focus === 'chamberDepthLevel' ? focusStrength : 0;
      const waterFocus = focus === 'waterContentLevel' ? focusStrength : 0;
      const crustFocus = focus === 'crustThicknessLevel' ? focusStrength : 0;
      const pulse = 0.92 + Math.sin(phase * (2.9 + motion * 1.2)) * (0.06 + motion * 0.05);
      const chamberFillLevel = clamp(Math.max(visual.chamber, visual.conduit * 0.84), 0, 1);
      const chamberFeedLevel = clamp((chamberFillLevel - 0.28) / 0.72, 0, 1);
      const chamberFillTop = lerp(526, 348, chamberFillLevel);
      const chamberFillHeight = 546 - chamberFillTop;
      const chamberSurfaceWidth = lerp(118, 16, chamberFillLevel);
      const conduitTop = lerp(448, 168, visual.conduit);
      const conduitHeight = 470 - conduitTop;
      const plumeScaleX = 0.12 + visual.plume * 0.14 + waterFocus * 0.02;
      const plumeScaleY = 0.18 + visual.plume * 0.52 + waterFocus * 0.06;
      const plumeLift = -visual.plume * 10 + Math.sin(phase * 0.62) * (0.4 + motion * 1.2);
      const plumeDrift = Math.sin(phase * 0.84) * (0.2 + motion * 1.6 + visual.plume * 2.4);
      const runoffVisible = 20 + visual.runoff * runoffPrimaryPath.total;
      const runoffBranchVisible = 12 + visual.runoff * runoffBranchPath.total;

      setAttributes(skyGlow, {
        rx: 226 + visual.plume * 34 + waterFocus * 12,
        ry: 112 + visual.plume * 20 + waterFocus * 6,
        opacity: 0.18 + visual.plume * 0.12 + waterFocus * 0.06,
      });
      setAttributes(horizonMist, {
        opacity: 0.05 + visual.plume * 0.04 + motion * 0.02,
      });
      setAttributes(apronGlow, {
        opacity: 0.03 + visual.runoff * 0.1 + visual.plume * 0.04 + motion * 0.02,
      });

      setAttributes(volcanoBase, {
        opacity: 0.94 + visual.pressure * 0.04,
      });
      setAttributes(volcanoTexture, {
        opacity: 0.14 + visual.pressure * 0.05,
      });
      setAttributes(cutTexture, {
        opacity: 0.05 + visual.pressure * 0.04 + chamberFocus * 0.02,
      });
      setAttributes(cutFace, {
        opacity: 0.94 + visual.pressure * 0.04,
      });
      setAttributes(volcanoShade, {
        opacity: 0.1 + visual.chamber * 0.05 + visual.pressure * 0.04,
      });
      setAttributes(volcanoRidge, {
        'stroke-opacity': 0.12 + visual.pressure * 0.05 + crustFocus * 0.06,
      });

      crackNodes.forEach((crack, index) => {
        setAttributes(crack, {
          'stroke-opacity':
            (index % 2 === 0 ? 0.1 : 0.08) + visual.pressure * 0.06 + crustFocus * 0.08,
        });
      });

      strataNodes.forEach((band, index) => {
        setAttributes(band, {
          'stroke-opacity':
            (index % 2 === 0 ? 0.13 : 0.09) + visual.pressure * 0.03 + chamberFocus * 0.05,
        });
      });

      setAttributes(chamberGlow, {
        rx: 176 + visual.chamber * 38 * pulse + chamberFocus * 16,
        ry: 98 + visual.chamber * 20 * pulse + chamberFocus * 9,
        opacity: 0.14 + visual.chamber * 0.32 + chamberFocus * 0.16,
      });
      setAttributes(chamberShadow, {
        rx: 132 + visual.chamber * 12,
        ry: 72 + visual.chamber * 7,
        opacity: 0.32 + visual.chamber * 0.14 + visual.pressure * 0.04,
      });
      setAttributes(chamberShell, {
        opacity: 0.82 + chamberFocus * 0.18,
      });
      setAttributes(chamberFillGlow, {
        y: chamberFillTop - 20,
        height: chamberFillHeight + 34,
        opacity: 0.1 + chamberFillLevel * 0.24 + chamberFocus * 0.16,
      });
      setAttributes(chamberFill, {
        y: chamberFillTop,
        height: chamberFillHeight,
        opacity: 0.72 + chamberFillLevel * 0.22,
      });
      setAttributes(chamberSurface, {
        cy: chamberFillTop + Math.sin(phase * 5.2) * (1 + motion * 2.8),
        rx: chamberSurfaceWidth,
        ry: 8 + (1 - chamberFillLevel) * 8,
        opacity: 0.12 + chamberFillLevel * 0.24 + chamberFocus * 0.12,
      });
      setAttributes(chamberFeedGlow, {
        opacity: chamberFeedLevel * (0.18 + chamberFocus * 0.18),
      });
      setAttributes(chamberFeedFill, {
        opacity: chamberFeedLevel * (0.72 + chamberFocus * 0.16),
      });
      setAttributes(chamberRim, {
        opacity: 0.18 + visual.pressure * 0.16 + chamberFocus * 0.16 + crustFocus * 0.1,
      });

      setAttributes(conduitGlow, {
        y: conduitTop - 22,
        height: conduitHeight + 38,
        opacity: 0.1 + visual.conduit * 0.28 + waterFocus * 0.18,
      });
      setAttributes(conduitFill, {
        y: conduitTop,
        height: conduitHeight,
        opacity: 0.76 + visual.conduit * 0.22,
      });
      setAttributes(conduitSurface, {
        cx: 522 + Math.sin(phase * 1.8) * (0.4 + motion * 1.8),
        cy: conduitTop + Math.sin(phase * 6.8) * (0.8 + motion * 4.2),
        opacity: 0.42 + visual.conduit * 0.46 + waterFocus * 0.08,
      });

      bubbleNodes.forEach((bubble, index) => {
        const cycle = (phase * 0.16 + bubble.offset) % 1;
        const y = lerp(446, conduitTop + 12, cycle);
        const x = 522 + Math.sin(phase * 3.4 + index) * bubble.sway * (0.14 + visual.conduit * 0.4);
        const radius = 2.4 + Math.sin((cycle + index * 0.2) * Math.PI) * (1.2 + motion * 1.4);
        const opacity = (visual.conduit * 0.26 + waterFocus * 0.18) * Math.sin(cycle * Math.PI);

        setAttributes(bubble.node, {
          cx: x,
          cy: y,
          r: radius,
          opacity,
        });
      });

      setAttributes(ventHalo, {
        r: 40 + visual.plume * 22 * pulse + visual.pressure * 14 + waterFocus * 10,
        opacity: 0.08 + visual.plume * 0.16 + visual.pressure * 0.08 + waterFocus * 0.1,
      });
      setAttributes(shockRing, {
        rx: 42 + visual.pressure * 22 * pulse + crustFocus * 12,
        ry: 16 + visual.pressure * 7 * pulse + crustFocus * 3,
        opacity: 0.06 + visual.pressure * 0.18 + crustFocus * 0.12,
      });
      setAttributes(ventRim, {
        'stroke-width': 2 + crustFocus * 0.9,
        'stroke-opacity': 0.84 + crustFocus * 0.16,
      });
      setAttributes(ventCore, {
        opacity: 0.9 + visual.plume * 0.08 + visual.pressure * 0.02,
      });

      setAttributes(runoffChannel, {
        opacity: 0.1 + visual.runoff * 0.08,
      });
      setAttributes(runoffChannelRim, {
        opacity: 0.14 + visual.runoff * 0.18,
      });
      setAttributes(runoffLip, {
        opacity: visual.runoff * (0.82 + motion * 0.12),
      });
      setAttributes(runoffPrimaryOuter, {
        opacity: visual.runoff * 0.88,
        'stroke-dasharray': `${runoffVisible} 999`,
      });
      setAttributes(runoffPrimaryCore, {
        opacity: visual.runoff,
        'stroke-dasharray': `${Math.max(10, runoffVisible - 8)} 999`,
      });
      setAttributes(runoffBranchOuter, {
        opacity: visual.runoff * 0.72,
        'stroke-dasharray': `${runoffBranchVisible} 999`,
      });
      setAttributes(runoffBranchCore, {
        opacity: visual.runoff * 0.92,
        'stroke-dasharray': `${Math.max(8, runoffBranchVisible - 6)} 999`,
      });

      runoffGlints.forEach((glint, index) => {
        const progress = clamp(((phase * 0.11 + glint.offset) % 1) * Math.max(0.1, visual.runoff), 0, 1);
        const point = samplePath(runoffPrimaryPath, progress);
        const opacity =
          visual.runoff > 0.02
            ? (0.18 + Math.sin((phase + index) * 4.8) * 0.08 + motion * 0.04) * visual.runoff
            : 0;

        setAttributes(glint.node, {
          cx: point.x,
          cy: point.y,
          r: glint.radius + motion * 0.6,
          opacity,
        });
      });

      setAttributes(plumeHalo, {
        opacity: 0.04 + visual.plume * 0.14 + waterFocus * 0.08,
      });
      setAttributes(plumeTexture, {
        opacity: visual.plume * 0.02 + waterFocus * 0.01,
      });
      plumeGroup.setAttribute(
        'transform',
        `translate(${plumeDrift.toFixed(2)} ${plumeLift.toFixed(2)}) translate(522 178) scale(${plumeScaleX.toFixed(3)} ${plumeScaleY.toFixed(3)}) translate(-522 -178)`,
      );

      setAttributes(jetOuter, {
        opacity: visual.plume * 0.86 + waterFocus * 0.1,
        'stroke-dasharray': `${14 + visual.plume * 124} 999`,
        'stroke-dashoffset': `${-phase * (40 + visual.plume * 20 + waterFocus * 14)}`,
      });
      setAttributes(jetCore, {
        opacity: Math.min(1, visual.plume * 1.02 + waterFocus * 0.12),
        'stroke-dasharray': `${10 + visual.plume * 108} 999`,
        'stroke-dashoffset': `${-phase * (50 + visual.plume * 24 + waterFocus * 16)}`,
      });
      setAttributes(jetLeftOuter, {
        opacity: visual.plume * 0.64 + visual.ejecta * 0.12,
        'stroke-dasharray': `${10 + visual.plume * 84} 999`,
        'stroke-dashoffset': `${-phase * (30 + visual.ejecta * 18 + waterFocus * 12)}`,
      });
      setAttributes(jetLeftCore, {
        opacity: visual.plume * 0.74 + waterFocus * 0.08,
        'stroke-dasharray': `${8 + visual.plume * 72} 999`,
        'stroke-dashoffset': `${-phase * (34 + visual.ejecta * 16 + waterFocus * 12)}`,
      });
      setAttributes(jetRightOuter, {
        opacity: visual.plume * 0.64 + visual.ejecta * 0.12,
        'stroke-dasharray': `${10 + visual.plume * 84} 999`,
        'stroke-dashoffset': `${-phase * (31 + visual.ejecta * 18 + waterFocus * 12)}`,
      });
      setAttributes(jetRightCore, {
        opacity: visual.plume * 0.74 + waterFocus * 0.08,
        'stroke-dasharray': `${8 + visual.plume * 72} 999`,
        'stroke-dashoffset': `${-phase * (35 + visual.ejecta * 16 + waterFocus * 12)}`,
      });
      setAttributes(fountainCrown, {
        opacity: visual.plume * (0.14 + 0.08 * pulse) + waterFocus * 0.08,
      });
      setAttributes(plumeOuter, {
        opacity: 0.02 + visual.plume * 0.06 + waterFocus * 0.03,
      });
      setAttributes(plumeCore, {
        opacity: 0.04 + visual.plume * 0.08 + waterFocus * 0.04,
      });
      setAttributes(plumeCloudA, {
        opacity: 0.03 + visual.plume * 0.08,
      });
      setAttributes(plumeCloudB, {
        opacity: 0.02 + visual.plume * 0.06,
      });
      setAttributes(plumeCloudC, {
        opacity: 0.02 + visual.plume * 0.06,
      });

      smokeNodes.forEach((smoke, index) => {
        const cycle = (phase * (0.08 + index * 0.01) + smoke.offset) % 1;
        const spread = Math.sin(phase * 1.3 + index * 0.8) * smoke.drift * (visual.plume + waterFocus * 0.16);
        const y = 178 - cycle * smoke.rise * (0.45 + visual.plume * 0.8);
        const r = 10 + cycle * 18 * (0.4 + visual.plume * 0.76);
        const opacity = visual.plume * Math.sin(cycle * Math.PI) * (0.08 + motion * 0.06);

        setAttributes(smoke.node, {
          cx: 522 + spread,
          cy: y,
          r,
          opacity,
        });
      });

      ejectaNodes.forEach((particle, index) => {
        const cycle = (phase * (0.34 + index * 0.024) + particle.offset) % 1;
        const distance = cycle * particle.distance * (0.7 + visual.ejecta * 0.98 + motion * 0.12);
        const arc = Math.sin(cycle * Math.PI);
        const x =
          522 +
          Math.cos(particle.angle) * distance +
          Math.sin(phase * 3.4 + index) * (visual.ejecta * 4.6 + waterFocus * 2.4);
        const y = 178 + Math.sin(particle.angle) * distance - arc * (28 + visual.ejecta * 42);
        const opacity = visual.ejecta * arc * (0.82 + waterFocus * 0.14);

        setAttributes(particle.node, {
          cx: x,
          cy: y,
          r: particle.radius * (1 + visual.ejecta * 0.26 + motion * 0.06),
          opacity,
        });
      });
    },
    destroy() {
      svg.remove();
    },
  };
}

function createNoopRuntime(): EruptionStageRuntime {
  return {
    update: () => undefined,
    replay: () => undefined,
    dispose: () => undefined,
  };
}

function bootCrossSectionStage(
  host: HTMLElement,
  initialStage: EruptionStageSnapshot,
  loadingBadge?: HTMLElement,
  preferredCanvas?: HTMLCanvasElement,
): EruptionStageRuntime {
  if (!host.ownerDocument || typeof host.ownerDocument.createElementNS !== 'function') {
    loadingBadge?.replaceChildren('当前环境不支持火山剖面运行时。');
    return createNoopRuntime();
  }

  activeHostDisposers.get(host)?.();

  const runtimeCanvas = ensureCanvas(host, preferredCanvas);
  host.dataset.runtime = 'svg';

  const badge = loadingBadge ?? (host.querySelector('[data-role="eruption-loading"]') as HTMLElement | null) ?? undefined;
  const scene = buildScene(host, runtimeCanvas);
  const mediaQuery =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;
  let motionReduced = mediaQuery?.matches ?? prefersReducedMotion();
  const canAnimate =
    typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function';
  let target = cloneVisual(initialStage.visual);
  let live = cloneVisual(initialStage.visual);
  let focus = initialStage.focus ?? null;
  let focusStrength = focus ? 0.68 : 0;
  let disposed = false;
  let frame = 0;
  let lastTime = 0;
  let phase = 0;
  let motion = 0;

  host.dataset.focus = focus ?? '';

  const stopAnimation = (): void => {
    if (frame && typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
      window.cancelAnimationFrame(frame);
    }

    frame = 0;
    lastTime = 0;
  };

  const startAnimation = (): void => {
    if (!disposed && !motionReduced && canAnimate && frame === 0) {
      frame = window.requestAnimationFrame(tick);
    }
  };

  const renderOnce = (): void => {
    scene.render(live, {
      phase,
      motion,
      focus,
      focusStrength,
    });
  };

  const settleVisual = (): void => {
    live = cloneVisual(target);
    motion = 0;
    focusStrength = 0;
    renderOnce();
  };

  function tick(timestamp: number): void {
    if (disposed) {
      return;
    }

    const deltaSeconds = lastTime === 0 ? 1 / 60 : Math.min(0.05, (timestamp - lastTime) / 1000);
    lastTime = timestamp;
    phase += deltaSeconds * (0.55 + motion * 1.35 + focusStrength * 0.45);
    motion = Math.max(0, motion - deltaSeconds * 1.15);
    focusStrength = Math.max(0, focusStrength - deltaSeconds * 0.92);

    live = {
      chamber: approach(live.chamber, target.chamber, 4.8, deltaSeconds),
      conduit: approach(live.conduit, target.conduit, 5.8, deltaSeconds),
      plume: approach(live.plume, target.plume, 4.4, deltaSeconds),
      runoff: approach(live.runoff, target.runoff, 4.2, deltaSeconds),
      ejecta: approach(live.ejecta, target.ejecta, 5.2, deltaSeconds),
      pressure: approach(live.pressure, target.pressure, 5, deltaSeconds),
    };

    renderOnce();

    if (!motionReduced && canAnimate && (maxVisualDelta(live, target) > 0.003 || motion > 0.03 || focusStrength > 0.03)) {
      frame = window.requestAnimationFrame(tick);
    } else {
      stopAnimation();
      settleVisual();
    }
  }

  const handleMotionChange = (event: MediaQueryListEvent): void => {
    motionReduced = event.matches;

    if (motionReduced) {
      stopAnimation();
      settleVisual();
      return;
    }
  };

  renderOnce();
  badge?.replaceChildren('火山剖面已就绪 · 拖动或重播查看变化');

  if (mediaQuery) {
    if (typeof mediaQuery.addEventListener === 'function') {
      mediaQuery.addEventListener('change', handleMotionChange);
    } else if (typeof mediaQuery.addListener === 'function') {
      mediaQuery.addListener(handleMotionChange);
    }
  }

  const applySnapshot = (nextStage: EruptionStageSnapshot, shouldReplay = false): void => {
    focus = nextStage.focus ?? null;
    host.dataset.focus = focus ?? '';
    target = cloneVisual(nextStage.visual);

    if (motionReduced || !canAnimate) {
      live = cloneVisual(target);
      motion = 0;
      focusStrength = focus ? 0.4 : 0;
      renderOnce();
      return;
    }

    const visualDelta = maxVisualDelta(live, target);

    if (focus) {
      focusStrength = Math.max(focusStrength, 1);
    }

    if (visualDelta <= 0.002 && !shouldReplay && !focus) {
      settleVisual();
      stopAnimation();
      return;
    }

    motion = Math.max(
      motion,
      shouldReplay ? 1.08 : 0.42 + visualDelta * 0.9 + (focus ? 0.18 : 0),
    );
    startAnimation();
  };

  const disposeRuntime = (): void => {
    if (disposed) {
      return;
    }

    disposed = true;

    if (mediaQuery) {
      if (typeof mediaQuery.removeEventListener === 'function') {
        mediaQuery.removeEventListener('change', handleMotionChange);
      } else if (typeof mediaQuery.removeListener === 'function') {
        mediaQuery.removeListener(handleMotionChange);
      }
    }

    stopAnimation();
    scene.destroy();

    if (activeHostDisposers.get(host) === disposeRuntime) {
      activeHostDisposers.delete(host);
    }
  };

  activeHostDisposers.set(host, disposeRuntime);

  return {
    update(nextStage: EruptionStageSnapshot) {
      applySnapshot(nextStage);
    },
    replay() {
      if (motionReduced || !canAnimate) {
        phase += 0.24;
        focusStrength = focus ? 0.45 : 0;
        renderOnce();
        return;
      }

      motion = Math.max(motion, 1.08);
      focusStrength = Math.max(focusStrength, focus ? 0.95 : 0.34);
      startAnimation();
    },
    dispose: disposeRuntime,
  };
}

export function createCrossSectionStage(
  host: HTMLElement,
  initialStage: EruptionStageSnapshot,
): EruptionStageRuntime {
  return bootCrossSectionStage(host, initialStage);
}

export function createEruptionStage(
  canvas: HTMLCanvasElement,
  loadingBadge: HTMLElement,
  initialStage: EruptionStageSnapshot,
): EruptionStageRuntime {
  loadingBadge.textContent = '火山剖面启动中。';
  return bootCrossSectionStage(canvas.parentElement ?? canvas, initialStage, loadingBadge, canvas);
}
