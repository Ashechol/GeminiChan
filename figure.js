/**
 * Gemini Catgirl (Gemini猫娘) — Coopanion API v2 Live2D Sprite-Rig Figure Pack.
 *
 * Uses Coopanion's `kit.createRig` (WebGL textured mesh deformer tree) and `kit.createBody`
 * with a bespoke hand-drawn anime expression engine (13 pixel-aligned hand-drawn face &
 * through-bangs brow layers, natural lashed blink crossfading, live heterochromia iris
 * gaze tracking, and hand-drawn fang/open lip-sync), supporting all 19 standard expressions,
 * 18 standard motions, and 3 signature Gemini words (`starry`, `starcast`, `wag`).
 *
 * Coordinate convention: rig space = kit logo units (x=128 body center, y=256 soles on floor),
 * facing three-quarters right; the kit mirrors the whole SVG group when she turns left.
 */
const f1 = n => Math.round(n * 100) / 100;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, k) => a + (b - a) * k;
const ease = (rate, dt) => 1 - Math.exp(-rate * dt);
const smooth = (a, b, x) => { const k = clamp((x - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
const SVGNS = 'http://www.w3.org/2000/svg';

/** Rigid rotation below the hip pivot, smoothly fading to 0 above so bloomers stay tucked under the skirt. */
function hinge([px, py], a, ty) {
  const c = Math.cos(a * Math.PI / 180), s = Math.sin(a * Math.PI / 180);
  return (u, v, x, y) => {
    const w = smooth(py - 5, py + 14, y), lx = x - px, ly = y - py;
    return [(lx * c - ly * s - lx) * w, ((lx * s + ly * c - ly) + ty) * w];
  };
}

/* ---------- springs ---------- */
let badTargetLogged = false;
function spring(k, c, lim = Infinity) {
  return {
    x: 0, v: 0,
    step(target, dt) {
      if (!Number.isFinite(target) || !Number.isFinite(dt)) {
        if (!badTargetLogged) { badTargetLogged = true; console.warn(`[Gemini猫娘] 弹簧目标异常: target=${target} dt=${dt}`); }
        return this.x;
      }
      this.v += ((target - this.x) * k - this.v * c) * dt;
      this.x += this.v * dt;
      if (Math.abs(this.x) > lim) { this.x = Math.sign(this.x) * lim; this.v = 0; }
      return this.x;
    },
  };
}

function defaultLoadImage(url) {
  return new Promise((ok, bad) => {
    const im = new Image();
    im.crossOrigin = 'anonymous';
    im.onload = () => ok(im);
    im.onerror = bad;
    im.src = url;
  });
}

/**
 * Creates the Gemini Star figure renderer object for `kit.createBody`.
 * Strictly uses `opts.asset`, `opts.loadImage`, `opts.model`, and `opts.kit.createRig`
 * for full compatibility with Coopanion's sandboxed figure frame.
 */
export async function createGeminiFigure(base = new URL('./', import.meta.url), opts = {}) {
  const createRig = opts.kit?.createRig;
  if (!createRig) throw new Error('opts.kit.createRig is required');
  const asset = opts.asset || (p => new URL(p, base));
  const load = opts.loadImage || defaultLoadImage;
  const model = opts.model || await (await fetch(asset('model.json'))).json();

  const { S, X0, FEET } = model.units;
  const U = x => 128 + (x - X0) * S;
  const V = y => 256 - (FEET - y) * S;
  const VIEW = model.view || [-14, -16, 270, 280];
  const HEAD = model.headRect || [54, 22, 196, 140];
  const feat = model.feat;
  const FACE = feat.faceRect;
  const TALK_BOX = feat.talkBox || [566, 422, 646, 474];
  const EYE = feat.eyes;
  const EYES = ['eyeL', 'eyeR'];
  const EXPRS = feat.expressions || [
    'neutral', 'happy', 'love', 'angry', 'sad', 'cry',
    'shy', 'smug', 'surprised', 'sleep', 'sleepy', 'drag', 'dizzy', 'starry',
  ];
  const ACCENT = model.schemes?.[0]?.accent || '#7C6BF5';

  // Load all body textures, 13 hand-drawn expression face/brow layers, lip-sync mouths, and eye-tracking parts
  const tex = {};
  const faceImg = {};
  const browImg = {};
  const img = {};
  const eyePartNames = EYES.flatMap(k => ['ball', 'iris', 'hl', 'lash'].map(n => `${k}_${n}`));
  const talkNames = ['talk_happy', 'talk_open', 'mouth_cover'];

  await Promise.all([
    ...model.parts.map(async p => { tex[p.tex] = await load(asset(p.src || `tex/${p.tex}.png`)); }),
    ...EXPRS.map(async e => {
      faceImg[e] = await load(asset(`feat/face_${e}.png`));
      browImg[e] = await load(asset(`feat/brow_${e}.png`));
    }),
    ...eyePartNames.map(async n => { img[n] = await load(asset(`feat/${n}.png`)); }),
    ...talkNames.map(async n => { img[n] = await load(asset(`feat/${n}.png`)); }),
  ]);

  /* ---------- rig deformer tree & parts ---------- */
  const PV = model.pivots;
  const box = Object.fromEntries(model.parts.map(p => [p.id, p.box]));
  const rectOf = id => { const [x, y, w, h] = box[id]; return [x, y, x + w, y + h]; };

  const deformers = {
    body:      { kind: 'rot',  pivot: PV.body },
    skirt:     { kind: 'warp', parent: 'body',     rect: rectOf('skirt') },
    skirtSit:  { kind: 'warp', parent: 'body',     rect: rectOf('skirt_sit') },
    waist:     { kind: 'rot',  parent: 'body',     pivot: PV.waist },
    armNear:   { kind: 'rot',  parent: 'waist',    pivot: PV.armNear },
    armFar:    { kind: 'rot',  parent: 'waist',    pivot: PV.armFar },
    legBack:   { kind: 'warp', parent: 'body',     rect: rectOf('leg_back') },
    legFront:  { kind: 'warp', parent: 'body',     rect: rectOf('leg_front') },
    tail:      { kind: 'rot',  parent: 'body',     pivot: PV.tail },
    tailBend:  { kind: 'warp', parent: 'tail',     rect: rectOf('tail') },
    neck:      { kind: 'rot',  parent: 'waist',    pivot: PV.neck },
    headBack:  { kind: 'warp', parent: 'neck',     rect: HEAD },
    headMid:   { kind: 'warp', parent: 'neck',     rect: HEAD },
    headFeat:  { kind: 'warp', parent: 'neck',     rect: HEAD },
    headFront: { kind: 'warp', parent: 'neck',     rect: HEAD },
    hairSway:  { kind: 'warp', parent: 'headBack', rect: rectOf('hair_back') },
    bangsSway: { kind: 'warp', parent: 'headFront',rect: rectOf('bangs') },
    earNear:   { kind: 'rot',  parent: 'headFront',pivot: PV.earNear },
    earFar:    { kind: 'rot',  parent: 'headFront',pivot: PV.earFar },
    starClip:  { kind: 'rot',  parent: 'headFront',pivot: PV.starClip },
    ahoge:     { kind: 'rot',  parent: 'headFront',pivot: PV.ahoge },
  };

  const parts = model.parts.map(p => ({ ...p }));
  // Hand-drawn anime expression canvas rides on headFeat above face skin and beneath bangs
  parts.push({
    id: 'faceFx', tex: 'faceFx',
    box: [U(FACE.x), V(FACE.y), FACE.w * S, FACE.h * S],
    z: 9, parent: 'headFeat', grid: [4, 4],
  });
  // Authentic hand-drawn through-bangs eyebrows rendered delicately over bangs
  parts.push({
    id: 'browsOver', tex: 'browsOver',
    box: [U(FACE.x), V(FACE.y), FACE.w * S, FACE.h * S],
    z: 13.3, parent: 'headFeat', alpha: 0.85, grid: [4, 2],
  });

  /* ---------- bespoke hand-drawn anime expression canvases ---------- */
  const faceCv = document.createElement('canvas');
  faceCv.width = FACE.w; faceCv.height = FACE.h;
  const fg = faceCv.getContext('2d');

  const browCv = document.createElement('canvas');
  browCv.width = FACE.w; browCv.height = FACE.h;
  const bg = browCv.getContext('2d');

  // Offscreen helper canvases for eye-tracking & seamless eye-band blink/wink compositing
  const eyeCv = document.createElement('canvas');
  const tmpCv = document.createElement('canvas');
  tmpCv.width = FACE.w; tmpCv.height = FACE.h;
  const tg = tmpCv.getContext('2d');

  // Soft vertical eye-band mask (top of face down to just above mouth, y in [0..136] in faceCv coords)
  // so blinking smoothly crossfades ONLY the eyes into hand-drawn lashed `face_sleep` without touching the mouth!
  const eyeBandMask = document.createElement('canvas');
  eyeBandMask.width = FACE.w; eyeBandMask.height = FACE.h;
  {
    const mg = eyeBandMask.getContext('2d');
    const gr = mg.createLinearGradient(0, 120, 0, 144);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    mg.fillStyle = gr;
    mg.fillRect(0, 0, FACE.w, 146);
  }

  // Soft right-eye mask for authentic anime `wink` (left eye jewel open + right eye curved happy smile!)
  const winkRightMask = document.createElement('canvas');
  winkRightMask.width = FACE.w; winkRightMask.height = FACE.h;
  {
    const mg = winkRightMask.getContext('2d');
    const splitX = 598 - FACE.x; // nose bridge between left & right eyes
    const gr = mg.createLinearGradient(splitX - 10, 0, splitX + 10, 0);
    gr.addColorStop(0, 'rgba(255,255,255,0)');
    gr.addColorStop(1, 'rgba(255,255,255,1)');
    mg.fillStyle = gr;
    mg.fillRect(splitX - 10, 0, FACE.w - (splitX - 10), 140);
  }

  // Map every Coopanion standard + internal face to bespoke hand-drawn anime expression layers
  // { base, brow, gaze?, blink?, drowsy?, wink?, pulse?, twinkle?, openTalk? }
  const EXPR_SPEC = {
    neutral:    { base: 'neutral',   brow: 'neutral',   gaze: true, blink: true },
    listening:  { base: 'neutral',   brow: 'neutral',   gaze: true, blink: true },
    thinking:   { base: 'neutral',   brow: 'smug',      gaze: true, blink: true },
    confused:   { base: 'neutral',   brow: 'shy',       gaze: true, blink: true },
    happy:      { base: 'happy',     brow: 'happy' },
    run:        { base: 'happy',     brow: 'happy' },
    wink:       { base: 'neutral',   brow: 'happy',     gaze: true, wink: true },
    love:       { base: 'love',      brow: 'love',      pulse: true },
    starry:     { base: 'starry',    brow: 'starry',    twinkle: true },
    excited:    { base: 'starry',    brow: 'starry',    twinkle: true },
    angry:      { base: 'angry',     brow: 'angry' },
    determined: { base: 'smug',      brow: 'angry' },
    pout:       { base: 'shy',       brow: 'angry',     openTalk: true },
    shy:        { base: 'shy',       brow: 'shy',       openTalk: true },
    smug:       { base: 'smug',      brow: 'smug' },
    sad:        { base: 'sad',       brow: 'sad',       openTalk: true },
    worried:    { base: 'sad',       brow: 'sad',       openTalk: true },
    cry:        { base: 'cry',       brow: 'cry',       openTalk: true },
    surprised:  { base: 'surprised', brow: 'surprised', openTalk: true },
    scared:     { base: 'surprised', brow: 'sad',       openTalk: true },
    sleep:      { base: 'sleep',     brow: 'sleep',     openTalk: true },
    bowing:     { base: 'sleep',     brow: 'sleep' },
    sleepy:     { base: 'sleepy',    brow: 'sleepy',    blink: true, openTalk: true },
    content:    { base: 'sleepy',    brow: 'sleep',     blink: true },
    waking:     { base: 'sleepy',    brow: 'sleepy',    blink: true, openTalk: true },
    dragged:    { base: 'drag',      brow: 'drag',      openTalk: true },
    flustered:  { base: 'drag',      brow: 'drag',      openTalk: true },
    squeeze:    { base: 'drag',      brow: 'drag',      openTalk: true },
    dizzy:      { base: 'dizzy',     brow: 'dizzy',     openTalk: true },
  };

  const hl = { dx: 0, dy: 0 };

  /** Subtle live heterochromia iris gaze shift inside the open eye socket (zero eyelid slicing!). */
  function paintLiveIris(k, ix, iy, hdx, hdy) {
    const e = EYE[k];
    if (!e || !img[`${k}_ball`] || !img[`${k}_iris`]) return;
    const [bx0, by0, bx1, by1] = e.ball;
    const w = bx1 - bx0, h = by1 - by0;
    if (eyeCv.width !== w + 24 || eyeCv.height !== h + 24) {
      eyeCv.width = w + 24; eyeCv.height = h + 24;
    }
    const g = eyeCv.getContext('2d');
    g.setTransform(1, 0, 0, 1, 12 - bx0, 12 - by0);
    g.clearRect(bx0 - 12, by0 - 12, w + 24, h + 24);

    g.globalCompositeOperation = 'source-over';
    g.drawImage(img[`${k}_ball`], bx0, by0);
    g.globalCompositeOperation = 'source-atop';
    g.drawImage(img[`${k}_iris`], e.iris[0] + ix, e.iris[1] + iy);

    const hlImg = img[`${k}_hl`];
    if (hlImg && e.hl) {
      const gx = e.sx ?? 1;
      const hcx = (e.hl[0] + e.hl[2]) / 2 + ix + hdx * gx;
      const hcy = (e.hl[1] + e.hl[3]) / 2 + iy + hdy;
      g.drawImage(hlImg, hcx - hlImg.width / 2, hcy - hlImg.height / 2);
    }

    g.globalCompositeOperation = 'source-over';
    fg.drawImage(eyeCv, bx0 - 12 - FACE.x, by0 - 12 - FACE.y);
    if (img[`${k}_lash`] && e.lash) {
      fg.drawImage(img[`${k}_lash`], e.lash[0] - FACE.x, e.lash[1] - FACE.y);
    }
  }

  /** Draws a soft twinkling four-pointed star sparkle inside both irises for `starry` / `excited`. */
  function paintIrisSparkle(phase) {
    EYES.forEach((k, i) => {
      const e = EYE[k];
      if (!e) return;
      const sc = e.sx ?? 1;
      const R = 10.5 * (0.78 + 0.34 * Math.sin(phase * 7.5 + i * 1.9));
      const rw = R * 0.25;
      const sx = e.cx - 4 * sc - FACE.x;
      const sy = e.cy - 6 - FACE.y;
      fg.save();
      fg.translate(sx, sy);
      fg.scale(sc, 1);
      fg.fillStyle = 'rgba(255,255,255,0.92)';
      fg.beginPath();
      fg.moveTo(0, -R);
      fg.quadraticCurveTo(rw, -rw, R, 0);
      fg.quadraticCurveTo(rw, rw, 0, R);
      fg.quadraticCurveTo(-rw, rw, -R, 0);
      fg.quadraticCurveTo(-rw, -rw, 0, -R);
      fg.fill();
      fg.restore();
    });
  }

  /** Smoothly composites the eye band of `srcImg` over `fg` using a feathered mask (no hard seams). */
  function blendMasked(srcImg, maskCanvas, alpha) {
    if (!srcImg || alpha <= 0.01) return;
    tg.setTransform(1, 0, 0, 1, 0, 0);
    tg.globalCompositeOperation = 'source-over';
    tg.globalAlpha = 1;
    tg.clearRect(0, 0, FACE.w, FACE.h);
    tg.drawImage(srcImg, 0, 0);
    tg.globalCompositeOperation = 'destination-in';
    tg.drawImage(maskCanvas, 0, 0);
    fg.save();
    fg.globalAlpha = clamp(alpha, 0, 1);
    fg.drawImage(tmpCv, 0, 0);
    fg.restore();
  }

  /** Authentic hand-drawn lip-sync mouth modulation using `mouth_cover` + `talk_happy` / `talk_open`. */
  function paintTalkMouth(open, useOpen) {
    const [tx0, ty0, tx1, ty1] = TALK_BOX;
    const tw = tx1 - tx0, th = ty1 - ty0;
    const cx = tx0 + tw / 2 - FACE.x;
    const cy = ty0 + th / 2 - FACE.y;
    const cover = img.mouth_cover;
    const mouth = useOpen ? img.talk_open : img.talk_happy;
    if (cover) fg.drawImage(cover, tx0 - FACE.x, ty0 - FACE.y);
    if (mouth) {
      const sy = 0.42 + 0.58 * open;
      const sx = 0.88 + 0.12 * open;
      fg.save();
      fg.translate(cx, cy);
      fg.scale(sx, sy);
      fg.drawImage(mouth, -tw / 2, -th / 2);
      fg.restore();
    }
  }

  function buildFaceState(fc, face, o, t) {
    const spec = EXPR_SPEC[face] || EXPR_SPEC.neutral;
    const shut = clamp(Math.max(o.blink || 0, o.eyeClose || 0), 0, 1);
    const lx = clamp(o.look?.[0] || 0, -6, 6);
    const ly = clamp(o.look?.[1] || 0, -5, 5);

    // 3-stage 100%-opaque cel-animated blink (0=open, 1=hand-drawn half-lidded sleepy, 2=hand-drawn closed sleep)
    // Eliminates translucent double-exposure ghosting completely!
    let blinkStage = 0;
    if (spec.blink) {
      if (spec.base === 'sleepy') {
        blinkStage = shut >= 0.55 ? 2 : 0;
      } else {
        blinkStage = shut >= 0.65 ? 2 : shut >= 0.25 ? 1 : 0;
      }
    }

    // Subtle iris gaze shift only when eyes are fully open in neutral/wink/thinking/listening/confused
    let gaze = null;
    if (spec.gaze && blinkStage === 0) {
      const ex = (face === 'thinking' ? 2.4 : face === 'confused' ? -1.8 : 0);
      const ey = (face === 'thinking' ? -2.2 : 0);
      const ixL = f1(clamp((lx + ex) * 1.05, -5.8, 5.8));
      const iyL = f1(clamp((ly + ey) * 0.72, -3.8, 3.8));
      const gxR = EYE.eyeR?.sx ?? 0.78;
      const ixR = f1(clamp((lx + ex) * gxR * 1.05, -5.8 * gxR, 5.8 * gxR));
      const iyR = iyL;
      if (Math.abs(ixL) > 0.15 || Math.abs(iyL) > 0.15 || Math.abs(hl.dx) > 0.15 || Math.abs(hl.dy) > 0.15) {
        gaze = [ixL, iyL, ixR, iyR, f1(hl.dx), f1(hl.dy)];
      }
    }

    // Lip-sync talk modulation
    const talk = o.talk || 0;
    const gapOpen = fc?.gap ? clamp((Math.max(fc.gap[0], fc.gap[1]) - 50) / 14, 0, 1) : 0;
    const rawOpen = Math.max(
      talk * (0.45 + 0.55 * Math.abs(Math.sin(t * 16))),
      (face === 'sleepy' || face === 'waking') ? gapOpen : 0,
    );
    const talkOpen = rawOpen > 0.12 ? f1(clamp(rawOpen, 0, 1)) : 0;

    return {
      base: spec.base,
      brow: spec.brow,
      wink: !!spec.wink,
      gaze,
      blinkStage,
      talkOpen,
      openTalk: !!spec.openTalk,
      pulse: spec.pulse ? f1(Math.sin(t * 6.5)) : 0,
      twinkle: spec.twinkle ? f1(t % 6.28) : 0,
    };
  }

  function paintFaceState(s) {
    fg.setTransform(1, 0, 0, 1, 0, 0);
    fg.globalAlpha = 1;
    fg.clearRect(0, 0, FACE.w, FACE.h);

    // 1. Paint full authentic hand-drawn anime expression layer
    const baseIm = faceImg[s.base] || faceImg.neutral;
    if (baseIm) {
      if (s.pulse) {
        const sc = 1 + 0.012 * s.pulse;
        fg.save();
        fg.translate(FACE.w / 2, FACE.h * 0.48);
        fg.scale(sc, sc);
        fg.drawImage(baseIm, -FACE.w / 2, -FACE.h * 0.48);
        fg.restore();
      } else {
        fg.drawImage(baseIm, 0, 0);
      }
    }

    // 2. Live subtle heterochromia iris gaze tracking when eyes are open
    if (s.gaze) {
      const [ixL, iyL, ixR, iyR, hdx, hdy] = s.gaze;
      paintLiveIris('eyeL', ixL, iyL, hdx, hdy);
      if (!s.wink) paintLiveIris('eyeR', ixR, iyR, hdx, hdy);
    }

    // 3. Authentic anime wink: feather right eye from hand-drawn `face_happy` + cute smiling mouth!
    if (s.wink) {
      blendMasked(faceImg.happy, winkRightMask, 1);
      if (!s.talkOpen) paintTalkMouth(0.62, false);
    }

    // 4. Crisp 100%-opaque cel-animated blink eye-band swap (ZERO ghosting!)
    if (s.blinkStage === 1) {
      blendMasked(faceImg.sleepy, eyeBandMask, 1);
    } else if (s.blinkStage === 2) {
      blendMasked(faceImg.sleep, eyeBandMask, 1);
    }

    // 5. Starry iris twinkle shimmer for `starry` & `excited`
    if (s.twinkle) {
      paintIrisSparkle(s.twinkle);
    }

    // 6. Authentic hand-drawn lip-sync talking mouth
    if (s.talkOpen > 0) {
      paintTalkMouth(s.talkOpen, s.openTalk);
    }

    // 7. Paint authentic hand-drawn through-bangs eyebrow layer (`browsOver` at z=13.3)
    bg.setTransform(1, 0, 0, 1, 0, 0);
    bg.globalAlpha = 1;
    bg.clearRect(0, 0, FACE.w, FACE.h);
    const bIm = browImg[s.brow] || browImg.neutral;
    if (bIm) bg.drawImage(bIm, 0, 0);
  }

  /* ---------- mounting WebGL rig inside petG ---------- */
  let fo = null, canvas = null, fxG = null, rig = null, mountedIn = null, pxScale = 0, frameN = 0;
  function mount(petG) {
    petG.textContent = '';
    rig?.dispose();
    rig = null;
    const boxEl = el => {
      el.setAttribute('x', VIEW[0]); el.setAttribute('y', VIEW[1]);
      el.setAttribute('width', VIEW[2] - VIEW[0]); el.setAttribute('height', VIEW[3] - VIEW[1]);
      return el;
    };
    canvas = document.createElementNS('http://www.w3.org/1999/xhtml', 'canvas');
    if (opts.raster) {
      fo = boxEl(document.createElementNS(SVGNS, 'image'));
    } else {
      fo = boxEl(document.createElementNS(SVGNS, 'foreignObject'));
      canvas.style.cssText = 'width:100%;height:100%;display:block';
      fo.appendChild(canvas);
    }
    fxG = document.createElementNS(SVGNS, 'g');
    // Hide the kit's oversized flat-blue `.tearf` drops while this figure is mounted;
    // Gemini draws her own delicate glossy anime teardrops inside `fxG` (auto-removed on unmount).
    const styleEl = document.createElementNS(SVGNS, 'style');
    styleEl.textContent = '.tearf{display:none!important}';
    petG.append(styleEl, fo, fxG);
    rig = createRig(canvas, { deformers, parts, view: VIEW });
    for (const n in tex) rig.upload(n, tex[n]);
    mountedIn = petG; pxScale = 0;
  }

  let fixedRes = 0;
  function fitCanvas() {
    const m = fixedRes ? null : mountedIn.getScreenCTM();
    if (!m && !fixedRes) return;
    const k = fixedRes || Math.hypot(m.c, m.d) * (window.devicePixelRatio || 1) * 1.25;
    if (Math.abs(k - pxScale) / (pxScale || 1) < 0.08) return;
    pxScale = k;
    canvas.width = Math.max(16, Math.round((VIEW[2] - VIEW[0]) * Math.min(k, 6)));
    canvas.height = Math.max(16, Math.round((VIEW[3] - VIEW[1]) * Math.min(k, 6)));
  }

  /* ---------- per-frame physics & expressive state ---------- */
  const sp = {
    hair: spring(52, 6.5, 1.9), hairY: spring(48, 7.5, 1.3), bangs: spring(105, 9.5, 1.6),
    skirt: spring(95, 8.5, 1.6), skirtY: spring(88, 9.5, 1.1),
    tail: spring(38, 4.6, 36), earN: spring(95, 8.5, 11), earF: spring(92, 8.5, 11),
    ahoge: spring(145, 5.6, 40), head: spring(72, 9.5, 16),
    armN: spring(62, 8.8, 128), armF: spring(62, 8.8, 105),
    hlX: spring(160, 9, 2.8), hlY: spring(160, 9, 2.8),
    clip: spring(110, 7.5, 18),
  };
  let lastT = null, prevTilt = 0, prevYaw = 0, prevLow = 0, headTilt = 0, fx = '';
  let prevLook = null, prevShut = 0;
  let painted = { key: '', rig: null };
  const GROUP = { air: [1, 1], drag: [1, 1], crouch: [1, 1], land: [1, 1], walk: [1, 0.45], run: [1, 0.5], dance: [0.6, 0] };
  let wTilt = 0, wLean = 0, facing = 1;
  let earMood = 0, tailMood = 0, wagAmp = 0, sitK = 0, walkK = 0, runK = 0, swingK = 0;
  const groupTilt = (mode, tilt, lean) => tilt * wTilt + lean * wLean + runK * 13 * facing;
  const st = { z: {}, alpha: {}, tint: {} };

  // [earMood (+ perked, - drooped), tailWagAmplitude]
  const MOOD = {
    happy: [0.85, 1.0], starry: [1.0, 1.1], love: [0.95, 1.1], wink: [0.55, 0.7],
    surprised: [1.0, 0.2], angry: [-0.85, 0.25], sad: [-1.0, 0], shy: [-0.55, 0.35],
    sleepy: [-0.75, 0], sleep: [-0.95, 0], dizzy: [-0.35, 0], dragged: [0.6, 0.7],
    content: [-0.15, 0.3], listening: [0.75, 0.25], thinking: [0.15, 0.15],
    run: [0.25, 0.45], waking: [-0.4, 0], squeeze: [-0.3, 0], neutral: [0, 0.3],
    smug: [0.55, 0.65], pout: [-0.35, 0.1], worried: [-0.5, 0.1], determined: [0.9, 0.35],
    flustered: [0.45, 0.8], scared: [-1.0, 0], excited: [1.0, 1.1], cry: [-1.0, 0],
    confused: [0.25, 0.15], bowing: [-0.2, 0.2],
  };
  const HEAD_TILT = { shy: 7, thinking: -8, smug: -6, pout: -7, confused: -8, worried: 4, cry: 5, starry: -4, wink: 5 };
  const HEAD_PITCH = { sad: 0.35, cry: 0.45, worried: 0.15 };

  function draw(petG, fc, o) {
    if (mountedIn !== petG || !petG.contains(fo)) mount(petG);
    if (frameN++ % 20 === 0) fitCanvas();
    const t = o.t, dt = lastT == null ? 1 / 60 : clamp(t - lastT, 0, 0.05);
    lastT = t;
    const mode = o.mode || 'idle', face = o.face || 'neutral';
    facing = Math.sign(o.facing || 1);
    const walking = mode === 'walk' || mode === 'run', held = mode === 'drag', airborne = mode === 'air';

    sitK = lerp(sitK, clamp(o.sit ?? 0, 0, 1), ease(12, dt));
    const low = o.low || 0;
    const lowV = (low - prevLow) / Math.max(dt, 1e-3); prevLow = low;
    const breath = Math.sin(t * (mode === 'sleep' ? 1.7 : 2.4));

    // Short gestures (standard + Gemini custom gestures: starcast, wag)
    const g = o.gesture, gk = g ? g.k : 0;
    const env = (a, b) => smooth(0, a, gk) * (1 - smooth(b, 1, gk));
    const nod = g?.kind === 'nod' ? Math.sin(gk * Math.PI * 2) ** 2 * (1 - 0.3 * gk) : 0;
    const shake = g?.kind === 'shake' ? Math.sin(gk * Math.PI * 6) * smooth(0, 0.12, gk) * (1 - gk) : 0;
    const wave = g?.kind === 'wave' ? env(0.15, 0.8) : 0;
    const bow = g?.kind === 'bow' ? env(0.25, 0.7) : 0;
    const shiver = g?.kind === 'shiver' ? env(0.08, 0.85) : 0;
    const flap = g?.kind === 'flap' ? env(0.05, 0.75) : 0;
    const starcast = g?.kind === 'starcast' ? env(0.14, 0.82) : 0;
    const wag = g?.kind === 'wag' ? env(0.1, 0.85) : 0;

    // Head tilt & 2.5D parallax angles
    let tiltT = o.look[0] * 0.7 + Math.sin(t * 0.9) * 1.2 + o.look[1] * 0.4;
    if (mode === 'sleep') tiltT += 6;
    tiltT += HEAD_TILT[face] || 0;
    if (face === 'dizzy') tiltT += 3.5 * Math.sin(t * 4.5);
    if (held) tiltT += o.swing * 0.25;
    if (wag) tiltT += 9 * Math.sin(t * 6.5) * wag;
    if (starcast) tiltT += -6 * starcast;
    headTilt = sp.head.step(tiltT, dt);

    const [gT, gL] = GROUP[mode] || [0, 0];
    const bend = (o.tilt ?? 0) * (1 - wTilt) + (o.lean ?? 0) * Math.sign(o.facing || 1) * (1 - wLean);
    wTilt = lerp(wTilt, gT, ease(10, dt));
    wLean = lerp(wLean, gL, ease(10, dt));

    const gNeck = nod * 7 + shake * 2.5 + bow * 10 + wave * 4;
    const gYaw = shake * 1.1;
    const headA = headTilt + gNeck;
    const tiltVel = (headA - prevTilt) / Math.max(dt, 1e-3); prevTilt = headA;
    const yawVel = (gYaw - prevYaw) / Math.max(dt, 1e-3); prevYaw = gYaw;
    const angleX = clamp(clamp(o.look[0] / 5, -1, 1) * 0.9 + gYaw + (face === 'pout' ? -0.45 : 0), -1.4, 1.4);
    const angleY = clamp(clamp(o.look[1] / 4, -1, 1) * 0.7 + (mode === 'sleep' ? 0.8 : 0) + (HEAD_PITCH[face] || 0) + nod * 0.9 + bow * 0.5 - starcast * 0.35, -1.4, 1.4);

    // Secondary motion springs
    const sway = clamp(o.swing / 26, -1.6, 1.6);
    const up = airborne || held ? 1 : 0;
    const hair = sp.hair.step(sway * 1.15 - tiltVel * 0.004 - yawVel * 0.02 + (walking ? -0.25 : 0) - runK * 0.55, dt);
    const hairY = sp.hairY.step(up * -1 + lowV * 0.006 - starcast * 0.4, dt);
    const bangs = sp.bangs.step(sway * 0.7 - tiltVel * 0.004 - yawVel * 0.03, dt);
    const skirt = sp.skirt.step(sway * 0.8 + (walking ? -0.22 : 0), dt);
    const flare = sp.skirtY.step(up * 0.85 + sitK * 0.5 + clamp(-lowV * 0.01, -0.3, 0.6) + starcast * 0.35, dt);

    const [em, wg] = MOOD[face] || MOOD.neutral;
    earMood = lerp(earMood, lerp(em, -0.7, shiver), ease(6, dt));
    wagAmp = lerp(wagAmp, wg, ease(3.5, dt));
    tailMood = lerp(tailMood, mode === 'sleep' || face === 'sad' || face === 'cry' || face === 'scared' ? -1 : 0, ease(3, dt));

    // Cute periodic cat ear twitch & gentle wag bounce (clamped safely so ears never detach from crown!)
    const twitch = Math.pow(Math.max(0, Math.sin(t * 0.73) * Math.sin(t * 3.1)), 12) * 7.5;
    const earN = clamp(
      sp.earN.step(earMood * 6.5 + sway * 4.5 + (confusedEar(face) ? -7 : 0), dt)
      + (face === 'angry' ? 1.8 * Math.sin(t * 38) : 0)
      + (flap * 6 + wag * 4.5) * Math.sin(t * 22) + twitch,
      -12, 12
    );
    const earF = clamp(
      sp.earF.step(earMood * 6.0 + sway * 4.0 + (confusedEar(face) ? 6 : 0), dt)
      + (face === 'angry' ? 1.8 * Math.sin(t * 38 + 0.7) : 0)
      + (flap * 5.5 + wag * 4.2) * Math.sin(t * 22 + 0.9),
      -12, 12
    );
    const ahoge = sp.ahoge.step(-tiltVel * 0.13 - yawVel * 0.5 + sway * 18 + (face === 'surprised' ? -16 : 0) + (face === 'confused' ? 22 : 0) + (mode === 'sleep' ? 20 : 0) - hairY * 12, dt)
      + (flap + wag * 0.8) * 12 * Math.sin(t * 19) + starcast * 8 * Math.sin(t * 14);
    const tail = sp.tail.step(sway * 14 + tailMood * 14, dt)
      + wagAmp * 13 * Math.sin(t * (4 + 4.5 * wagAmp))
      + Math.sin(t * 1.4) * 3.2
      + flap * 14 * Math.sin(t * 17)
      + wag * 26 * Math.sin(t * 15);
    const clipRot = sp.clip.step(-tiltVel * 0.05 + sway * 6, dt) + (starcast || face === 'starry' ? 6 * Math.sin(t * 10) : 0);

    // Legs & sitting swap
    const legA = o.legs.map(l => -Math.atan2(l[2] - l[0], Math.max(4, l[3] - l[1])) * 180 / Math.PI);
    const lift = o.legs.map(l => clamp(29 - Math.hypot(l[2] - l[0], l[3] - l[1]), -8, 20));
    const sitIn = smooth(0.42, 0.54, sitK);
    const plop = Math.sin(Math.PI * smooth(0.3, 0.8, sitK));

    // Arms (walk swing, ninja run, wave, starcast magic raise, dance, held flail)
    walkK = lerp(walkK, walking ? 1 : 0, ease(8, dt));
    runK = lerp(runK, mode === 'run' ? 1 : 0, ease(7, dt));
    let aN = 3, aF = -3, swing = walking ? 1 : 0;
    if (airborne) { aN = 32; aF = -26; }
    if (held) { aN = 54 + 12 * Math.sin(t * 13); aF = -38 - 10 * Math.sin(t * 13 + 1.3); }
    if (sitK > 0.5 && !walking) { aN = lerp(aN, -5, sitK); aF = lerp(aF, -5, sitK); }
    if (face === 'happy' || face === 'love' || face === 'starry') { aN += 11 + 5 * Math.sin(t * 8); aF -= 9 + 4 * Math.sin(t * 8); }
    if (face === 'angry') { aN = 18 + 3 * Math.sin(t * 30); aF = -18 - 3 * Math.sin(t * 30); swing = 0; }
    if (face === 'determined') { aN = 12; aF = -10; swing = 0; }
    if (face === 'excited') { aN += 16; aF -= 12; }
    if (mode === 'dance') {
      const b = Math.sin((o.modeT || 0) * Math.PI * 2 * 1.1);
      aN = 16 + 24 * Math.max(0, b); aF = -10 - 22 * Math.max(0, -b);
    }
    if (runK > 0.001) { aN = lerp(aN, 32, runK); aF = lerp(aF, 26, runK); }
    if (wave) aN = lerp(aN, 76, wave);
    if (starcast) {
      aN = lerp(aN, 72 + 7 * Math.sin(t * 10), starcast);
      aF = lerp(aF, -64 - 6 * Math.sin(t * 10 + 0.6), starcast);
    }
    if (wag) {
      aN = lerp(aN, 14 + 8 * Math.sin(t * 12), wag);
      aF = lerp(aF, -12 - 8 * Math.sin(t * 12 + 0.5), wag);
    }
    if (shiver) { aN = lerp(aN, -10, shiver); aF = lerp(aF, 8, shiver); }
    swingK = lerp(swingK, swing, ease(8, dt));
    const gait = swingK * (1 - runK) * (1 - wave) * (1 - starcast) * (1 - shiver) * 0.5;
    const armN = sp.armN.step(aN, dt) - legA[0] * gait + wave * 11 * Math.sin(t * 15) + shiver * 1.4 * Math.sin(t * 47) + flap * 9 * Math.sin(t * 24);
    const armF = sp.armF.step(aF, dt) - legA[1] * gait - shiver * 1.2 * Math.sin(t * 43 + 1) - flap * 9 * Math.sin(t * 24 + 1);

    /* ---------- deformer states ---------- */
    st.body = {
      a: -sway * 1.2 + (held ? o.swing * 0.15 : 0) + wag * 3.5 * Math.sin(t * 11),
      ty: low - 16.5 * sitK - starcast * 3.5,
      sx: (1 + 0.006 * breath + 0.04 * plop) * (1 - 0.03 * shiver),
      sy: 1 - 0.012 * breath - 0.055 * plop,
    };
    st.waist = { a: bow * 20 };
    st.skirt = {
      fn: (u, v) => {
        const k = v * v;
        return [skirt * 4 * k + flare * (u - 0.48) * 8 * v + sitK * (u - 0.48) * 9 * v, -flare * k * 2.8 - sitK * k * 7];
      },
    };
    st.skirtSit = { fn: (u, v) => [skirt * 1.4 * v * v, -Math.max(0, breath) * 0.4 * v] };
    st.alpha.skirt = st.alpha.skirt_shadow = 1 - sitIn;
    st.alpha.leg_back = st.alpha.leg_front = 1 - sitIn;
    st.alpha.skirt_sit = sitIn;

    st.armNear = { a: armN };
    st.armFar = { a: armF };
    st.legBack = { fn: hinge(PV.legBack, legA[0] * 0.85, -lift[0] * 0.72) };
    st.legFront = { fn: hinge(PV.legFront, legA[1] * 0.85, -lift[1] * 0.72) };
    st.tail = { a: tail * 0.65 };
    st.tailBend = {
      fn: (u, v) => {
        const tip = (1 - u) * (1 - u);
        return [0, tail * 0.45 * tip + Math.sin(t * 5 + u * 3) * (1.2 + wag * 4.5) * tip];
      },
    };

    const neckA = clamp(headA * 0.85 + bend * 0.8 - runK * 8, -22, 22);
    st.neck = { a: neckA, ty: -breath * 0.65 };

    // Cohesive 2.5D head parallax (ears/ahoge/starClip ride on headFront with bangs so crown never splits!)
    const px = angleX * 3.4, py = angleY * 2.4;
    st.headBack  = { fn: () => [-px * 0.36, -py * 0.10] };
    st.headMid   = { fn: () => [px * 0.28, py * 0.26] };
    st.headFront = { fn: () => [px * 0.48, py * 0.36] };
    st.headFeat  = { fn: () => [px * 0.64, py * 0.46] };

    st.hairSway = {
      fn: (u, v) => {
        const k = v * v;
        return [hair * 8.5 * k + Math.sin(t * 2.2 + u * 4) * 0.8 * k, hairY * 5.5 * k];
      },
    };
    st.bangsSway = {
      fn: (u, v) => {
        const k = smooth(0.35, 1, v);
        return [bangs * 3.8 * k + Math.sin(t * 2.5 + u * 3) * 0.45 * k, hairY * 1.6 * k];
      },
    };
    st.earNear = { a: -earN };
    st.earFar  = { a: earF };
    st.ahoge   = { a: ahoge };
    const clipScale = 1 + (starcast * 0.14 + (face === 'starry' ? 0.08 : 0)) * (0.5 + 0.5 * Math.sin(t * 10));
    st.starClip = { a: clipRot, sx: clipScale, sy: clipScale };

    const starGlow = Math.max(starcast, face === 'starry' ? 0.45 : 0);
    st.tint.star_clip = starGlow > 0.01 ? [1.25, 1.2, 1.35, 0.55 * starGlow] : [1, 1, 1, 0];

    // Eye highlight spring physics for neutral live gaze tracking
    const look = o.look || [0, 0];
    const was = prevLook || look; prevLook = [look[0], look[1]];
    const shut = Math.max(o.blink || 0, o.eyeClose || 0);
    const shutV = (shut - prevShut) / Math.max(dt, 1e-3); prevShut = shut;
    hl.dx = sp.hlX.step(-(look[0] - was[0]) / Math.max(dt, 1e-3) * 0.032 - yawVel * 0.035, dt);
    hl.dy = sp.hlY.step(-(look[1] - was[1]) / Math.max(dt, 1e-3) * 0.032 + shutV * 0.1, dt);

    // Only repaint & upload face textures when facial state actually changes!
    const fState = buildFaceState(fc, face, o, t);
    const key = JSON.stringify(fState);
    if (key !== painted.key || rig !== painted.rig) {
      paintFaceState(fState);
      rig.upload('faceFx', faceCv);
      rig.upload('browsOver', browCv);
      painted = { key, rig };
    }

    rig.render(st);
    if (opts.raster) fo.setAttribute('href', canvas.toDataURL('image/png'));
    drawFx(fc, t, face, starcast, wag);
  }

  function confusedEar(face) { return face === 'confused' || face === 'thinking'; }

  /* ---------- SVG overlays: standard kit marks + Gemini starry magic effects ---------- */
  const at = (x, y) => rig.point('neck', st, x, y);
  function star4Path(cx, cy, R, rot = 0) {
    const r = R * 0.28;
    const pts = [];
    for (let i = 0; i < 8; i++) {
      const a = rot + i * Math.PI / 4 - Math.PI / 2;
      const rad = i % 2 === 0 ? R : r;
      pts.push(`${f1(cx + Math.cos(a) * rad)} ${f1(cy + Math.sin(a) * rad)}`);
    }
    return `M${pts[0]}L${pts.slice(1).join('L')}Z`;
  }

  function drawFx(fc, t, face, starcast, wag) {
    let s = '';
    const top = at(130, 26), side = at(194, 52);

    if (fc.orbit) {
      for (let i = 0; i < 3; i++) {
        const a = t * 3.2 + i * 2.094, sn = Math.sin(a);
        s += `<path fill="#FFD95E" stroke="#44223A" stroke-width="1.5" stroke-linejoin="round" opacity="${sn < 0 ? 0.55 : 1}" transform="translate(${f1(top[0] + 54 * Math.cos(a))} ${f1(top[1] - 2 + 10 * sn)}) scale(${sn < 0 ? 0.72 : 1})" d="${star4Path(0, 0, 8)}"/>`;
      }
    }
    if (fc.listen) {
      for (let i = 0; i < 3; i++) {
        const p = (t * 0.9 + i / 3) % 1, r = 34 - 22 * p, c = at(204, 102);
        s += `<path fill="none" stroke="${ACCENT}" stroke-width="4.5" stroke-linecap="round" opacity="${f1(Math.sin(Math.PI * p))}" d="M${f1(c[0] + r * Math.cos(-0.55))} ${f1(c[1] + r * Math.sin(-0.55))}A${f1(r)} ${f1(r)} 0 0 1 ${f1(c[0] + r * Math.cos(0.55))} ${f1(c[1] + r * Math.sin(0.55))}"/>`;
      }
    }
    if (fc.think) {
      for (let i = 0; i < 3; i++) {
        const k = (t * 0.8 + i / 3) % 1;
        s += `<circle fill="#F3EEFF" stroke="${ACCENT}" stroke-width="2.8" cx="${f1(side[0] + 9 * i)}" cy="${f1(side[1] - 18 * i - 6 * k)}" r="${4 + 2.8 * i}" opacity="${f1(0.4 + 0.6 * Math.sin(Math.PI * k))}"/>`;
      }
    }
    if (fc.sweat) {
      const c = at(184, 82 + 3 * Math.sin(t * 7));
      s += `<path fill="#9CE0FF" stroke="#44306B" stroke-width="1.4" transform="translate(${f1(c[0])} ${f1(c[1])}) scale(1.35)" d="M0 -9C4 -3 6 0 6 3.5A6 6 0 0 1 -6 3.5C-6 0 -4 -3 0 -9Z"/>`;
    }
    if (fc.anger) {
      const c = at(180, 56), k = 1 + 0.12 * Math.sin(t * 10);
      s += `<g transform="translate(${f1(c[0])} ${f1(c[1])}) scale(${f1(k)})" fill="none" stroke="#EC4B78" stroke-width="4.8" stroke-linecap="round"><path d="M-10 -3Q-3 -3 -3 -10M3 -10Q3 -3 10 -3M10 3Q3 3 3 10M-3 10Q-3 3 -10 3"/></g>`;
    }
    if (fc.bang) {
      const c = at(196, 36);
      s += `<g transform="translate(${f1(c[0])} ${f1(c[1])})"><path fill="none" stroke="#44223A" stroke-width="7.5" stroke-linecap="round" d="M0 -15V3"/><circle fill="#44223A" cx="0" cy="14" r="4.2"/></g>`;
    }
    if (fc.question) {
      const c = at(196, 36), k = 1 + 0.06 * Math.sin(t * 3);
      s += `<g transform="translate(${f1(c[0])} ${f1(c[1])}) scale(${f1(k)})"><path fill="none" stroke="#44223A" stroke-width="6.8" stroke-linecap="round" stroke-linejoin="round" d="M-8 -9Q-8 -19 0 -19Q9 -19 9 -11Q9 -4 0 -1V4"/><circle fill="#44223A" cx="0" cy="14" r="4.2"/></g>`;
    }

    // Delicate glossy anime teardrops for `cry` & `sad` (matching her hand-drawn cel-shaded style)
    if (face === 'cry' || face === 'sad') {
      s += '<defs><linearGradient id="gemTearG" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#E8FAFF" stop-opacity="0.92"/><stop offset="55%" stop-color="#9BE3FF" stop-opacity="0.86"/><stop offset="100%" stop-color="#76C8FF" stop-opacity="0.72"/></linearGradient></defs>';
      const tearL = at(U(496), V(406)), tearR = at(U(684), V(404));
      if (face === 'cry') {
        // 4 staggered delicate glittering droplets arcing gently outward from both outer eye corners
        const drops = [
          { o: tearL, dir: -1, ph: 0.00, vx: 30, vy0: -26, g: 135, sc: 0.92, dur: 0.88 },
          { o: tearR, dir:  1, ph: 0.25, vx: 26, vy0: -24, g: 135, sc: 0.85, dur: 0.88 },
          { o: tearL, dir: -1, ph: 0.52, vx: 20, vy0: -14, g: 120, sc: 0.72, dur: 0.82 },
          { o: tearR, dir:  1, ph: 0.76, vx: 18, vy0: -14, g: 120, sc: 0.68, dur: 0.82 },
        ];
        for (const d of drops) {
          const p = (t / d.dur + d.ph) % 1;
          const x = d.o[0] + d.dir * d.vx * p;
          const y = d.o[1] + d.vy0 * p + 0.5 * d.g * p * p;
          const vx = d.dir * d.vx;
          const vy = d.vy0 + d.g * p;
          const ang = Math.atan2(vy, vx) * 180 / Math.PI - 90;
          const op = smooth(0, 0.14, p) * (1 - smooth(0.62, 1, p));
          const k = d.sc * (0.75 + 0.3 * Math.sin(Math.PI * p));
          s += `<g transform="translate(${f1(x)} ${f1(y)}) rotate(${f1(ang)}) scale(${f1(k)})" opacity="${f1(op)}"><path fill="url(#gemTearG)" stroke="#5E7BB8" stroke-width="1.2" stroke-linejoin="round" d="M0 -6.2C2.3 -2.2 3.8 0 3.8 2.4A3.8 3.8 0 0 1 -3.8 2.4C-3.8 0 -2.3 -2.2 0 -6.2Z"/><ellipse fill="#FFFFFF" opacity="0.9" cx="-1.1" cy="1.1" rx="0.9" ry="1.5" transform="rotate(-18 -1.1 1.1)"/></g>`;
        }
      } else {
        // Soft single shimmering teardrop rolling gently down her cheek for `sad`
        const p = (t / 1.55) % 1;
        const x = tearL[0] - 2 * p;
        const y = tearL[1] + 2 + 28 * p * p;
        const op = smooth(0, 0.18, p) * (1 - smooth(0.65, 1, p)) * 0.9;
        const k = 0.62 + 0.2 * Math.sin(Math.PI * p);
        s += `<g transform="translate(${f1(x)} ${f1(y)}) scale(${f1(k)})" opacity="${f1(op)}"><path fill="url(#gemTearG)" stroke="#5E7BB8" stroke-width="1.2" stroke-linejoin="round" d="M0 -6.2C2.3 -2.2 3.8 0 3.8 2.4A3.8 3.8 0 0 1 -3.8 2.4C-3.8 0 -2.3 -2.2 0 -6.2Z"/><ellipse fill="#FFFFFF" opacity="0.92" cx="-1.1" cy="1.1" rx="0.9" ry="1.5" transform="rotate(-18 -1.1 1.1)"/></g>`;
      }
    }

    // Signature Gemini Starry Aura & Four-Pointed Sparkles (starry expression or starcast motion!)
    const starFx = Math.max(starcast, face === 'starry' ? 0.8 : 0);
    if (starFx > 0.02) {
      const cols = ['#B9A8FF', '#FF9ED8', '#FFE47A', '#8AE8FF'];
      if (starcast > 0.05) {
        const ringC = at(132, 112);
        const rr = 66 + 12 * starcast;
        s += `<ellipse cx="${f1(ringC[0])}" cy="${f1(ringC[1])}" rx="${f1(rr)}" ry="${f1(rr * 0.34)}" fill="none" stroke="#B7A3FF" stroke-width="2.4" stroke-dasharray="10 8" opacity="${f1(0.75 * starcast)}" transform="rotate(${f1(-12 + 8 * Math.sin(t * 3))} ${f1(ringC[0])} ${f1(ringC[1])})"/>`;
      }
      for (let i = 0; i < 6; i++) {
        const ang = t * (starcast ? 2.6 : 1.1) + i * (Math.PI / 3);
        const radX = 64 + 18 * Math.sin(t * 2.2 + i);
        const radY = 58 + 14 * Math.cos(t * 1.9 + i);
        const sx = 130 + Math.cos(ang) * radX;
        const sy = 104 + Math.sin(ang) * radY * 0.72 - (starcast ? 14 * starcast : 0);
        const pulse = 0.55 + 0.45 * Math.sin(t * 8 + i * 1.7);
        const R = (5.5 + (i % 2) * 4.5) * pulse * starFx;
        const fill = cols[i % cols.length];
        s += `<path fill="${fill}" stroke="#593B8A" stroke-width="1.2" opacity="${f1(0.9 * starFx * pulse)}" d="${star4Path(sx, sy, R, t * 0.8 + i)}"/>`;
      }
    }

    // Signature Wag Sparkles around left-side fluffy tail!
    if (wag > 0.05) {
      for (let i = 0; i < 4; i++) {
        const phase = (t * 1.4 + i * 0.25) % 1;
        const sx = 36 + i * 18 + Math.sin(t * 6 + i) * 7;
        const sy = 212 - phase * 62;
        const op = Math.sin(Math.PI * phase) * wag;
        const fill = i % 2 === 0 ? '#FF94C8' : '#C5B3FF';
        s += `<path fill="${fill}" stroke="#5A3370" stroke-width="1" opacity="${f1(op)}" d="${star4Path(sx, sy, 6 * (0.7 + 0.4 * phase))}"/>`;
      }
    }

    if (fx !== s) { fxG.innerHTML = s; fx = s; }
  }

  return {
    draw,
    groupTilt,
    gestures: ['nod', 'shake', 'wave', 'bow', 'starcast', 'wag'],
    setScheme() { return Promise.resolve(); },
    dispose() {
      rig?.dispose();
      rig = null; canvas = null; fo = null; fxG = null; mountedIn = null;
    },
    reset() {
      for (const k in sp) { sp[k].x = 0; sp[k].v = 0; }
      lastT = null; prevTilt = 0; prevYaw = 0; prevLow = 0; headTilt = 0;
      wTilt = 0; wLean = 0; earMood = 0; tailMood = 0; wagAmp = 0; sitK = 0; walkK = 0; runK = 0; swingK = 0;
      prevLook = null; prevShut = 0;
      Object.assign(hl, { dx: 0, dy: 0 });
    },
    get scheme() { return 'starlight'; },
    get colors() { return { z: ACCENT }; },
    extent: [32, 20, 206, 256],
    hits: [[134, 96, 68], [130, 184, 54]],
    anchors: {
      gaze: [U(596), V(389)],
      tear: [U(534), V(422)],
      tears: [[U(534), V(422)], [U(658), V(422)]],
      z: [198, 44],
      hearts: [92, 178, 44],
      bubble: [132, 16],
    },
    model,
  };
}

/** Pack entry point declared in figure.json (`entry: "figure.js"`, `export: "createGeminiBody"`). */
export async function createGeminiBody(base, opts) {
  const figure = await createGeminiFigure(base, opts);
  return opts.kit.createBody(opts.host, {
    figure,
    words: {
      starry:   { expression: { like: 'excited', seconds: 3.6, sound: 'sparkle' } },
      starcast: { motion: { seconds: 2.2, face: 'starry', sound: 'sparkle' } },
      wag:      { motion: { seconds: 2.0, face: 'happy',  sound: 'purr' } },
    },
  });
}
