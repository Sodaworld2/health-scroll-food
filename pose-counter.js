// ===== generated from src/services/pose/repCounter.js (the app's tested rep counter) — same rules as the real app =====
(function () {
// Pure pose-analysis logic: turn body keypoints into reps / hold-seconds + form coaching.
//
// This is intentionally framework-agnostic — it knows nothing about cameras or TFLite.
// The native frame processor (usePoseExerciseSession) feeds it normalized MoveNet
// keypoints; this file decides what counts as a rep and what good form looks like.
// Because it's pure, the thresholds can be tuned and unit-tested without a device.
//
// Keypoints: array of 17 { x, y, score } in MoveNet/COCO order, coords normalized 0..1
// with y growing downward (image space).
//
// ANTI-CHEAT DESIGN. The aim is to credit reps only when the person is genuinely performing
// THAT exercise — not just making a vaguely similar motion or moving the phone:
//   • Every measurement is RELATIVE between body joints (joint angles; knee-vs-hip;
//     ankle-vs-ankle; limb spread vs shoulder width). A uniform shift of the whole image —
//     i.e. moving the camera up/down/sideways — cancels out of all of them, so panning the
//     phone can never manufacture a rep.
//   • Each rep must match the whole characteristic SHAPE of the exercise (correct body
//     orientation + full range of motion + the right limbs doing the right thing), so a
//     single joint twitch, a partial movement, or the wrong activity won't count.

const KP = {
  nose: 0,
  leftShoulder: 5,
  rightShoulder: 6,
  leftElbow: 7,
  rightElbow: 8,
  leftWrist: 9,
  rightWrist: 10,
  leftHip: 11,
  rightHip: 12,
  leftKnee: 13,
  rightKnee: 14,
  leftAnkle: 15,
  rightAnkle: 16,
};

const MIN_SCORE = 0.3; // keypoints below this are treated as "not visible"

// Real keypoints jitter frame-to-frame. We smooth the measured angle with an exponential
// moving average (higher = snappier/noisier, lower = smoother/laggier) and debounce reps so a
// single noisy frame near a threshold can't double-count.
const ANGLE_SMOOTHING = 0.5; // at the bench's 15 checks a second; scaled by the real time between checks (see smooth)
const BASE_DT = 66; // ms between checks the frame-based numbers were tuned at. Phones can be slower (5–8 a second):
// smoothing and "held for N frames" rules are converted to TIME so a slow phone doesn't miss reps (2026-12-05).
const MIN_REP_GAP_FRAMES = 3; // no two reps closer together than this many analysed frames
// The whole body must be in frame for this many consecutive analysed frames before counting
// begins (and again after it ever leaves frame). Stops a quick flash of the body — e.g. tilting
// the phone away and snapping it back — from completing a rep.
const READY_FRAMES = 3;
const BLINK_FRAMES = 3; // body lost for up to this many frames in a row (~0.2 s) = a tracking blink, forgiven

// High knees: the lifted foot must be at least this much higher (normalized y) than the
// planted foot — proves the leg is actually lifted rather than the hips being lowered (a crouch).
const FOOT_LIFT_MARGIN = 0.05;

// Parent-set strictness scales the key thresholds. depthDelta raises (easier) or lowers
// (must go deeper) the rep-depth angle; bodyLineDelta loosens/tightens posture tolerance;
// footLift is the high-knee lift margin. Standard = the tuned recipe defaults.
const STRICTNESS = {
  easy: { depthDelta: 15, bodyLineDelta: -15, footLift: 0.03 },
  standard: { depthDelta: 0, bodyLineDelta: 0, footLift: FOOT_LIFT_MARGIN },
  strict: { depthDelta: -12, bodyLineDelta: 15, footLift: 0.07 },
};
// Jumping jacks: thresholds defining "open" vs "closed", measured against shoulder width.
const LEGS_WIDE_FACTOR = 1.4; // ankles wider than shoulders * this → legs out
const FEET_TOGETHER_FACTOR = 1.1; // ankles narrower than shoulders * this → feet together
const ARMS_UP_MARGIN = 0.3; // wrists above shoulders by shoulderWidth * this → arms up

function visible(kp, ...idxs) {
  return idxs.every((i) => kp[i] && kp[i].score >= MIN_SCORE);
}

// Interior angle (degrees) at point b, formed by segments b→a and b→c.
function angleDeg(a, b, c) {
  const abx = a.x - b.x;
  const aby = a.y - b.y;
  const cbx = c.x - b.x;
  const cby = c.y - b.y;
  const dot = abx * cbx + aby * cby;
  const magAb = Math.hypot(abx, aby);
  const magCb = Math.hypot(cbx, cby);
  if (magAb === 0 || magCb === 0) return 180;
  let cos = dot / (magAb * magCb);
  cos = Math.max(-1, Math.min(1, cos));
  return (Math.acos(cos) * 180) / Math.PI;
}

// Per-exercise "form recipe": which joints to watch and the thresholds that define a rep.
// Angles are in degrees; smaller = more bent.
const RECIPES = {
  squats: {
    type: 'reps',
    // knee angle (hip–knee–ankle): deep squat bends the knee well past parallel
    joints: [KP.leftHip, KP.leftKnee, KP.leftAnkle],
    jointsR: [KP.rightHip, KP.rightKnee, KP.rightAnkle],
    downAngle: 100, // must dip below this to count (depth)
    upAngle: 160, // must return above this to finish the rep
    shallowTip: 'pose.tip.squats.shallow',
    // Depth is judged on the HIPS like a powerlifting referee ("hip crease down to the top of the knee"),
    // not just the knee bend: a bent knee alone is easy to fake (kicking a foot up behind you, kneeling).
    deepCheck: squatBottomOK,
    // The top must be REALLY standing: knee straight (upAngle) AND hips back up near your own standing
    // height AND your back upright. Otherwise the rep isn't finished yet ("stand all the way up").
    topCheck: squatTopOK,
    bottomFrames: 2, // the bottom must hold for 2 frames in a row: one glitchy frame (legs merged by the tracker) can't make a rep
    rawDepth: true,
    topTip: 'pose.tip.squats.standTall',
    calibrate: squatCalibrate, // learns your standing leg/thigh size whenever you stand tall (follows you if you step closer/further)
    // Once your standing height is known, depth is HOW FAR YOUR HIPS HAVE DROPPED (as a knee-angle-like number,
    // so the same 100°/160° gates apply). A height looks the same from the front, side or diagonal; a knee
    // angle doesn't (from the front your knees point at the phone and barely seem to bend).
    signal: squatHipSignal,
    requireUpright: true, // must be standing/upright, not bending the knees while lying down
    positionTip: 'pose.tip.stand',
    needJoints: [KP.leftShoulder, KP.rightShoulder, KP.leftHip, KP.rightHip, KP.leftKnee, KP.rightKnee, KP.leftAnkle, KP.rightAnkle],
  },
  pushups: {
    type: 'reps',
    // elbow angle (shoulder–elbow–wrist)
    joints: [KP.leftShoulder, KP.leftElbow, KP.leftWrist],
    jointsR: [KP.rightShoulder, KP.rightElbow, KP.rightWrist],
    downAngle: 85, // full range of motion — chest near the floor, not just parallel
    upAngle: 150, // partial extension is fine to complete the rep (don't demand a hard lockout)
    shallowTip: 'pose.tip.pushups.shallow',
    // Research notes (2026-12): the military standard is "upper arms parallel" (~90° elbow) with a straight body;
    // a JMIR 2026 phone study found diagonal views at 0.9–1.8 m track best. Most people film from the FRONT
    // (head toward the phone), where the legs hide behind the body and a sideways-torso test fails, so:
    //  • position: side-on the torso runs sideways; from the front it looks short (foreshortened) with the hands
    //    below the shoulders. Standing up has neither (the hips hang a full torso below the shoulders).
    //  • depth: once the top (plank) is known, it's how far your SHOULDERS come down toward your hands, which
    //    looks the same from front, side or diagonal and ignores the phone moving (measured from the wrists).
    positionFn: pushupPosition,
    positionTip: 'pose.tip.pushups.position',
    calibrate: pushupCalibrate,
    signal: pushupSignal,
    deepCheck: pushupBottomOK,
    topCheck: pushupTopOK,
    topTip: 'pose.tip.pushups.lockout',
    bottomFrames: 1, // fast push-ups are at the bottom for a single frame at 15 fps
    bodyLineSideOnly: true, // the shoulder–hip–ankle line can only be judged from the side
    // straight body line (shoulder–hip–ankle), checked leniently — only clear sag/pike is rejected
    bodyLineJoints: [KP.leftShoulder, KP.leftHip, KP.leftAnkle],
    bodyLineJointsR: [KP.rightShoulder, KP.rightHip, KP.rightAnkle],
    bodyLineMin: 140,
    bodyLineTip: 'pose.tip.pushups.bodyline',
    // knee push-ups (2026-12-15, for beginners): knees down on the floor → the line is judged shoulder–hip–KNEE
    // instead, and two knee push-ups make one rep ("count as half")
    kneePushups: true,
    kneeDownAngle: 140,
    // the feet are often hidden behind the body from the front, so they aren't required (checked when seen)
    needJoints: [KP.leftShoulder, KP.rightShoulder, KP.leftElbow, KP.rightElbow, KP.leftWrist, KP.rightWrist, KP.leftHip, KP.rightHip],
  },
  lunges: {
    type: 'reps',
    // knee angle (hip–knee–ankle): both knees bend ~90° at the bottom of a lunge
    joints: [KP.leftHip, KP.leftKnee, KP.leftAnkle],
    jointsR: [KP.rightHip, KP.rightKnee, KP.rightAnkle],
    downAngle: 110,
    upAngle: 160,
    shallowTip: 'pose.tip.lunges.shallow',
    requireUpright: true, // must be standing/upright through the lunge
    positionTip: 'pose.tip.stand',
    needJoints: [KP.leftShoulder, KP.rightShoulder, KP.leftHip, KP.rightHip, KP.leftKnee, KP.rightKnee, KP.leftAnkle, KP.rightAnkle],
  },
  highknees: {
    type: 'highknees',
    // a rep = one knee driven above its hip WITH that foot lifted off the floor, legs alternating
    requireUpright: true,
    positionTip: 'pose.tip.stand',
    raiseTip: 'pose.tip.highknees.raise',
    needJoints: [KP.leftShoulder, KP.rightShoulder, KP.leftHip, KP.rightHip, KP.leftKnee, KP.rightKnee, KP.leftAnkle, KP.rightAnkle],
  },
  plank: {
    type: 'hold',
    // straight body line: shoulder–hip–ankle should be near 180°
    joints: [KP.leftShoulder, KP.leftHip, KP.leftAnkle],
    jointsR: [KP.rightShoulder, KP.rightHip, KP.rightAnkle],
    straightMin: 150, // below this the hips are sagging or piking (was 160: too strict on real phones, 2026-12-15)
    sagTip: 'pose.tip.plank.sag',
    requireHorizontal: true, // a straight body is only a plank when it's horizontal, not standing
    positionTip: 'pose.tip.plank.position',
    // Research notes (2026-12): the Army plank (ACFT) ends when a knee touches or the body line breaks; apps use
    // 160–195° for the line. A straight horizontal body ALSO matches lying flat on the floor, so the body must be
    // held up: shoulders above the elbows (forearm plank: upper arm upright; straight-arm: arm under you) and
    // knees straight (a knee plank bends them).
    holdCheck: plankHeldUp,
    needJoints: [KP.leftShoulder, KP.rightShoulder, KP.leftElbow, KP.rightElbow, KP.leftHip, KP.rightHip, KP.leftAnkle, KP.rightAnkle],
  },
  burpees: {
    type: 'burpee',
    // A burpee, kid-friendly version (the research pick: CrossFit lets you step back instead of jumping back;
    // the chest-to-floor push up is optional): stand → hands down → plank (legs straight back) → feet in →
    // stand up → jump or reach your arms up high. Each step has to happen, in order, within a few seconds.
    handsDown: 0.3, // wrists within this × standing hip height of the floor = hands on the floor
    plankHipMax: 0.6, // plank: hips this low or lower (× standing hip height) with straight legs
    stepMs: 5000, // each step must follow within this long, or the burpee starts over
    jumpWindowMs: 1500, // after standing up, the jump / arms up must come within this long
    frontPlankRise: 0.1, // facing the phone: shoulders no more than this × standing hip height above the hips = plank
    positionTip: 'pose.tip.burpees.position',
    needJoints: [KP.leftShoulder, KP.rightShoulder, KP.leftHip, KP.rightHip, KP.leftKnee, KP.rightKnee, KP.leftAnkle, KP.rightAnkle],
  },
  jumpsquats: {
    type: 'jumpsquat',
    // squat down (a shallower squat than a plain squat: hips to ~78% of standing height), then JUMP: both feet
    // clearly off the floor, then land. Counted on landing. Research notes (2026-12): flight time of a 10–30 cm
    // jump is 0.29–0.49 s = 4–7 frames at 15 fps, so the flight check uses raw (unsmoothed) points; going up on
    // tiptoes lifts the ankles only a few cm (ankle rise must be ≥ 10% of the standing leg = ~9 cm).
    loadLevel: 0.78, // hips at or below this fraction of standing hip height = squatted ("loaded")
    loadWindowMs: 1500, // the jump has to come within this long after the squat
    liftFrac: 0.1, // both ankles at least this × standing hip height above the floor…
    liftFrames: 2, // …for at least this many frames in a row (a real jump is in the air 4–7 frames at 15 fps)
    landFrac: 0.04, // back down within this = landed
    requireUpright: true,
    positionTip: 'pose.tip.stand',
    needJoints: [KP.leftShoulder, KP.rightShoulder, KP.leftHip, KP.rightHip, KP.leftKnee, KP.rightKnee, KP.leftAnkle, KP.rightAnkle],
  },
  situps: {
    type: 'reps',
    // Judged on the BACK, like a referee (and like the 98.6%-accurate skeleton method in Qual. Sport
    // 2024, 'Research on sit-up counting … based on human skeleton key point detection'):
    //   θ1 = shoulder–hip–ankle. Bum and feet are on the floor, so hip→ankle IS the floor: θ1 is the
    //        back against the floor. Lying flat (shoulder blades down) ≈ 180°; sitting up ≤ ~100°.
    //   θ2 = shoulder–hip–knee: chest toward the knees, checked at the top (see situpTopOK).
    // Measuring θ2 alone counted sitting up and bouncing the legs; θ1 can't be faked with the legs,
    // because the shoulders must go back down to the floor before the next rep can start.
    angleFn: situpBackAngle,
    deepCheck: situpTopOK,
    downAngle: 105, // sat up: back at least ~75° up off the floor (the paper uses 90°; a little kinder to real people)
    upAngle: 160, // lay back down: shoulders (nearly) on the floor, in line with hips and feet
    shallowTip: 'pose.tip.situps.shallow',
    requireLow: true, // hips must stay down by the feet: bending over while standing isn't a sit up
    positionTip: 'pose.tip.situps.position',
    needJoints: [KP.leftShoulder, KP.rightShoulder, KP.leftHip, KP.rightHip, KP.leftKnee, KP.rightKnee],
  },
  boxing: {
    type: 'punches',
    // Shadow boxing (2026-12-05): straight punches (jab / cross) seen from the SIDE or a diagonal. Boxing coaches: a punch
    // starts from the guard (fists up, elbows bent and tucked) and snaps the arm straight at shoulder height, then comes
    // back to the guard. 2D keypoints: a straight punch toward the camera is invisible (it only gets shorter), so like the
    // plank it needs a side-on view.
    //   guard = elbow 100° or less · punch = elbow 150°+ within punchMs of leaving the guard, fist at shoulder height
    //   (within heightFrac of the arm's length) and out in front (reachFrac of the arm's length away from the shoulder)
    // Each arm counts on its own and has to come back to the guard first. Blocks: arm raises (fist above the shoulder),
    // hanging/swinging straight arms (no guard, fist far below the shoulder), slow stretches, leaning over.
    guardReach: 0.5, // fist within half a torso length of the shoulder = back at the guard
    punchReach: 0.55, // fist out in front by this many torso lengths = a punch (real fast punches: 0.55–0.8)
    heightFrac: 0.45, // …at shoulder height: within this many torso lengths above/below the shoulder
    minElbow: 110, // the arm has opened up (real fast punches read 115–170° in the picture)
    snapReach: 0.22, // it shot out at least this far…
    snapMs: 300, // …within this long (slow stretches don't)
    minGapMs: 120, // one punch can't count twice (both arms' points can jump together)
    armScore: 0.2, // side-on the far arm scores 0.2–0.5 but is tracked fine
    facingWidth: 0.4, // shoulders this wide (× torso) = facing the phone (side-on: 0.05–0.3)
    frontGuardElbow: 0.28, // facing: elbow this far below the shoulder (× torso) = tucked in the guard
    frontPunchElbow: 0.12, // facing: elbow up to about shoulder height = punching at the phone
    maxLean: 35,
    positionTip: 'pose.tip.stand',
    needJoints: [KP.leftShoulder, KP.rightShoulder, KP.leftHip, KP.rightHip],
  },
  jumpingjacks: {
    type: 'jacks',
    // a rep = a full closed→open cycle: arms up AND legs wide together, then back
    requireUpright: true,
    positionTip: 'pose.tip.stand',
    armsUpTip: 'pose.tip.jacks.arms',
    feetTip: 'pose.tip.jacks.feet',
    needJoints: [KP.leftShoulder, KP.rightShoulder, KP.leftWrist, KP.rightWrist, KP.leftHip, KP.rightHip, KP.leftAnkle, KP.rightAnkle],
  },
};

// Is the torso roughly horizontal (lying/plank/pushup) vs vertical (standing)? Used to make
// sure pushups/planks only count when the person is actually in position — a straight
// shoulder–hip–ankle line, or a bending elbow, otherwise also describes someone standing up.
// Returns true/false, or null when the shoulders/hips aren't visible enough to tell.
// Seen side-on (the usual pushup/plank setup) the far shoulder/hip is often hidden behind the body, so each
// point is the average of whichever side(s) are visible.
function sidePoint(kp, l, r) {
  const pts = [kp[l], kp[r]].filter((p) => p && p.score >= MIN_SCORE);
  if (!pts.length) return null;
  return { x: pts.reduce((a, p) => a + p.x, 0) / pts.length, y: pts.reduce((a, p) => a + p.y, 0) / pts.length };
}
function bodyHorizontal(kp) {
  const sh = sidePoint(kp, KP.leftShoulder, KP.rightShoulder), hip = sidePoint(kp, KP.leftHip, KP.rightHip);
  if (!sh || !hip) return null;
  const sx = sh.x, sy = sh.y, hx = hip.x, hy = hip.y;
  // torso runs more sideways than up/down → horizontal
  return Math.abs(sx - hx) > Math.abs(sy - hy);
}

// Are the hips down at floor level, by the feet (sit ups), rather than held up high on standing
// legs? Hip-above-ankle height is compared to the torso length, so it doesn't depend on how far
// away the camera is. Returns null when it can't tell (then sit ups aren't blocked).
function bodyLow(kp) {
  const sh = sidePoint(kp, KP.leftShoulder, KP.rightShoulder);
  const hip = sidePoint(kp, KP.leftHip, KP.rightHip);
  const ankle = sidePoint(kp, KP.leftAnkle, KP.rightAnkle);
  if (!sh || !hip || !ankle) return null;
  const torso = Math.hypot(sh.x - hip.x, sh.y - hip.y);
  if (!torso) return null;
  return ankle.y - hip.y < torso * 0.6;
}

// Squats. Research notes (2026-12): powerlifting judges depth on the hips ("hip crease below the top of
// the knee", IPF); LearnOpenCV's trainer passes a squat at a thigh 70–95° from vertical; 2D knee angles
// read ~14° low at depth (so the knee gate isn't made stricter); a diagonal phone ~2 m away tracks best.
// Sizes are measured against YOUR standing body (calibration), so they work side-on, diagonal or from the
// front, where a thigh pointing at the camera looks short.
function legsSeen(kp) {
  const out = [];
  for (const [h, k, a] of [[KP.leftHip, KP.leftKnee, KP.leftAnkle], [KP.rightHip, KP.rightKnee, KP.rightAnkle]]) {
    if (visible(kp, h, k, a)) out.push({ hip: kp[h], knee: kp[k], ankle: kp[a] });
  }
  return out;
}
const segLen = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
// how high the hips are above the feet (both sides averaged where seen)
function hipHeight(kp) {
  const hip = sidePoint(kp, KP.leftHip, KP.rightHip), ankle = sidePoint(kp, KP.leftAnkle, KP.rightAnkle);
  return hip && ankle ? ankle.y - hip.y : null;
}
// squats' rep signal: hip height as a fraction of your standing hip height, scaled to read like a knee angle
// so the same gates apply: standing 1.0 → 180; hips down to 60% (thighs about level: the hips sit about one
// shin above the feet, half the standing height) → 100 = deep enough; back up to 90% → 160 = stood up.
// Until we've seen you stand tall once, it's the plain knee angle.
function squatHipSignal(kp, cal, kneeAng) {
  if (!cal) return kneeAng;
  const h = hipHeight(kp);
  if (h == null) return kneeAng;
  // (2026-12-14) deep enough = hips down to 62% of standing height (≈ a 100° knee: thighs about level). Leo's real
  // squats from the front (wide stance, kid) bottomed at 58–62% raw, but the SMOOTHED number never got there → 0 reps;
  // so squats judge the bottom on the raw number (rawDepth).
  return 100 + (Math.max(0, Math.min(1.1, h / cal.legH)) - SQUAT_DEEP) * (60 / (0.9 - SQUAT_DEEP));
}
const SQUAT_DEEP = 0.62;
// shoulder-to-hip length: it hardly changes during a squat, so a sudden very different size means the tracker
// jumped to someone else (another person, a reflection in a mirror)
function torsoLen(kp) {
  const sh = sidePoint(kp, KP.leftShoulder, KP.rightShoulder), hip = sidePoint(kp, KP.leftHip, KP.rightHip);
  return sh && hip ? segLen(sh, hip) : null;
}
// back lean from straight up, in degrees (shoulder over hip = 0)
function torsoLean(kp) {
  const sh = sidePoint(kp, KP.leftShoulder, KP.rightShoulder), hip = sidePoint(kp, KP.leftHip, KP.rightHip);
  if (!sh || !hip) return null;
  return (Math.atan2(Math.abs(sh.x - hip.x), Math.abs(hip.y - sh.y)) * 180) / Math.PI;
}
// while you stand tall (knees straight, back upright), remember how big your legs look: thigh length and
// hip height above the feet. Smoothed, so it follows you if you step closer to or further from the phone.
function squatCalibrate(kp, ang, cal) {
  const keep = cal && cal.moveFrames ? { ...cal, moveFrames: 0 } : cal;   // any frame that isn't "moved" starts the wait over
  if (ang == null || ang < 165) return keep;
  const lean = torsoLean(kp);
  if (lean == null || lean > 25) return keep;
  const legs = legsSeen(kp);
  if (!legs.length) return keep;
  const thigh = Math.max(...legs.map((l) => segLen(l.hip, l.knee)));
  const shinH = Math.max(...legs.map((l) => l.ankle.y - l.knee.y)); // knee height above the foot
  const legH = hipHeight(kp);
  if (!(legH > 0)) return keep;
  const torso = torsoLen(kp);
  const feetY = sidePoint(kp, KP.leftAnkle, KP.rightAnkle).y;
  const fresh = { thigh, legH, shinH, torso, feetY, fresh: true };   // fresh: just (re)measured, so the floor is learnt again too
  if (!cal) return fresh;
  // You MOVED (2026-12-14, Leo's video): everyone starts the camera up close, then steps back. You look smaller, so
  // your old standing height made you look crouched forever ("stand back up!") and you were never measured again.
  // Stepping closer/back changes your size AND moves your feet in the picture; a squat moves neither (your feet stay
  // put). The phone usually sits low and looks up, so walking back shrinks your legs more than your torso: check both.
  // Bent over toward the phone (a burpee) can look like straight knees with your feet moved, so it must also be you
  // standing tall (shoulders well above the hips) for about half a second (moveFrames) before you're measured again.
  const resized = (cal.torso && torso && (torso < cal.torso * 0.82 || torso > cal.torso * 1.22)) || legH < cal.legH * 0.85 || legH > cal.legH * 1.18;
  const feetMoved = cal.feetY != null && Math.abs(feetY - cal.feetY) > cal.legH * 0.15;
  const sh = sidePoint(kp, KP.leftShoulder, KP.rightShoulder), hip = sidePoint(kp, KP.leftHip, KP.rightHip);
  const tall = sh && hip && hip.y - sh.y >= legH * 0.6;
  // (someone else entirely: a torso a lot smaller or bigger. Also needs them standing tall for a moment: bending over
  // toward the phone shrinks your torso in the picture just as much)
  const someoneElse = cal.torso && torso && (torso < cal.torso * 0.6 || torso > cal.torso * 1.6);
  if ((someoneElse || (resized && feetMoved)) && tall) {
    const n = (cal.moveFrames || 0) + 1;
    return n >= 8 ? fresh : { ...cal, moveFrames: n };
  }
  cal = keep;
  if (hipHeight(kp) < cal.legH * 0.9) return cal; // a knee that reads straight while the hips are low: not standing
  const mix = (a, b) => (a && b ? a * 0.8 + b * 0.2 : b || a);
  return { thigh: mix(cal.thigh, thigh), legH: mix(cal.legH, legH), shinH: mix(cal.shinH, shinH), torso: mix(cal.torso, torso), feetY: mix(cal.feetY, feetY) };
}
// Bottom of the rep: for every leg we can see, the hips are down near knee height (measured against your
// standing thigh length) AND the shin still stands on the floor (ankle well below the knee). Kicking a foot
// up behind you (shin points up) or kneeling (shin flat, thigh upright) bends the knee just as much, but fails.
function squatBottomOK(kp, S = STRICTNESS.standard, cal = null) {
  const hipDepth = 0.6 + S.depthDelta * 0.015; // (no calibration yet) Easy lets the hips stay a bit higher, Strict wants them lower
  const legs = legsSeen(kp);
  if (!legs.length) return false;
  // a lunge drops the hips too, but one knee goes near the floor while the other stays high; in a squat both
  // knees are at about the same height. Measured on real videos: squat bottoms 0.01–0.15 × standing hip
  // height apart (front, side, diagonal), lunges 0.26. Heights, so it works from any side.
  const torso = torsoLen(kp);
  if (cal && cal.torso && torso && (torso < cal.torso * 0.6 || torso > cal.torso * 1.6)) return false; // tracker jumped to someone else
  if (cal && visible(kp, KP.leftKnee, KP.rightKnee) && Math.abs(kp[KP.leftKnee].y - kp[KP.rightKnee].y) > cal.legH * 0.2) return false;
  for (const { hip, knee, ankle } of legs) {
    const thigh = segLen(hip, knee), shin = segLen(ankle, knee);
    if (!thigh || !shin) return false;
    // (calibrated: the hip-drop signal already proved the depth; a front view makes the thigh look short, so skip this)
    if (!cal && knee.y - hip.y > thigh * hipDepth) return false; // hips still high above the knee: not down yet
    if (ankle.y - knee.y < shin * 0.6) return false; // foot lifted / shin lying flat: not standing on it
    // and the knee stays up: in a squat the shins only tilt forward (knee still ≥ ~70% of its standing height
    // above the foot). A knee down near the floor is a lunge or kneeling (real videos: lunges 0.08 vs 0.18 standing).
    if (cal && cal.shinH > 0 && ankle.y - knee.y < cal.shinH * 0.6) return false;
  }
  return true;
}
// Top of the rep: back up near your standing hip height and your back upright (not still folded over).
// Without a calibration yet, the straight knee (upAngle) has to do.
function squatTopOK(kp, cal = null) {
  const lean = torsoLean(kp);
  if (lean != null && lean > 35) return false;
  if (!cal) return true;
  const h = hipHeight(kp);
  return h == null || h >= cal.legH * 0.85;
}

// Push ups. Position from any side (see the recipe notes). null = can't tell.
function pushupPosition(kp) {
  const sh = sidePoint(kp, KP.leftShoulder, KP.rightShoulder), hip = sidePoint(kp, KP.leftHip, KP.rightHip);
  const wr = sidePoint(kp, KP.leftWrist, KP.rightWrist);
  if (!sh || !wr) return null;
  if (hip && Math.abs(sh.x - hip.x) > Math.abs(sh.y - hip.y)) return true; // side-on: torso runs sideways
  // From the front (head toward the phone) the hips are hidden behind the shoulders and the tracker GUESSES
  // them (real clips put them anywhere, even below the hands), so they're ignored here. What's left:
  //  • the hands are below the shoulders (on the floor), and
  //  • if the feet are seen, they aren't far below the hands — standing up, your feet are a whole leg lower.
  if (wr.y <= sh.y) return false;
  const an = sidePoint(kp, KP.leftAnkle, KP.rightAnkle);
  const sw = visible(kp, KP.leftShoulder, KP.rightShoulder) ? segLen(kp[KP.leftShoulder], kp[KP.rightShoulder]) : null;
  if (an && sw && an.y - wr.y > sw * 1.2) return false;
  return true;
}
// the whole body (shoulders → feet) runs sideways across the picture = filmed side-on, so the body line can be
// judged. From the front the feet are hidden behind you (or straight behind your head) and it can't.
function bodySideways(kp) {
  const sh = sidePoint(kp, KP.leftShoulder, KP.rightShoulder);
  // only feet the tracker is SURE about (half-hidden feet get guessed, often right next to the hips)
  const feet = [kp[KP.leftAnkle], kp[KP.rightAnkle]].filter((p) => p && p.score >= 0.6);
  if (!sh || !feet.length) return false;
  const an = { x: feet.reduce((a, p) => a + p.x, 0) / feet.length, y: feet.reduce((a, p) => a + p.y, 0) / feet.length };
  return Math.abs(an.x - sh.x) > Math.abs(an.y - sh.y) * 2.5;
}
// how high the shoulders are above the hands (both sides averaged where seen)
function shoulderOverHands(kp) {
  const sh = sidePoint(kp, KP.leftShoulder, KP.rightShoulder), wr = sidePoint(kp, KP.leftWrist, KP.rightWrist);
  return sh && wr ? wr.y - sh.y : null;
}
// at the top (arms straight, in position) learn how high your shoulders sit above your hands and where your
// hands are. A big jump in that height = a different person / you moved → start again.
function pushupCalibrate(kp, elbow, cal) {
  // BOTH arms straight (from the front one arm can look straight while it's bent, so the weaker one decides)
  const l = tripleAngle(kp, RECIPES.pushups.joints), r = tripleAngle(kp, RECIPES.pushups.jointsR);
  const straight = Math.min(l ?? 180, r ?? 180);
  if (elbow == null || straight < 150 || pushupPosition(kp) !== true) return cal;
  const armH = shoulderOverHands(kp), wr = sidePoint(kp, KP.leftWrist, KP.rightWrist);
  if (!(armH > 0) || !wr) return cal;
  if (cal && armH < cal.armH * 0.6) return cal; // shoulders low = still mid-rep, not a new top
  if (!cal || armH > cal.armH * 1.6 || Math.abs(wr.y - cal.handY) > cal.armH * 0.4) return { armH, handY: wr.y };
  return { armH: cal.armH * 0.8 + armH * 0.2, handY: cal.handY * 0.8 + wr.y * 0.2 };
}
// rep signal on the elbow-angle scale the gates use: shoulders down to 62% of their top height above the hands
// (dropped ≥ 1/3 of the arm, the research's "upper arm parallel") reads 85 = deep; back to 82% reads 150 = up
// (the top is learned from your highest straight-arm moments, so 82% is still arms straight).
function pushupSignal(kp, cal, elbow) {
  if (!cal) return elbow;
  const h = shoulderOverHands(kp);
  if (h == null) return elbow;
  return 85 + (Math.max(-0.2, Math.min(1.2, h / cal.armH)) - 0.62) * 325;
}
// bottom: the elbows really bend, and the HANDS STAYED PUT on the floor — so standing and curling your arms up
// (hands rise to the shoulders) doesn't count, only the shoulders coming down to the hands does.
function pushupBottomOK(kp, S, cal) {
  const elbow = combineLR(tripleAngle(kp, RECIPES.pushups.joints), tripleAngle(kp, RECIPES.pushups.jointsR));
  if (elbow != null && elbow >= 130) return false;
  if (cal) {
    const wr = sidePoint(kp, KP.leftWrist, KP.rightWrist);
    if (wr && Math.abs(wr.y - cal.handY) > cal.armH * 0.3) return false;
  }
  return true;
}
// top: arms (nearly) straight again, and — when filmed side-on — the hips are up off the floor too (in a
// "cobra" you just push your chest up while your hips stay on the ground)
function pushupTopOK(kp) {
  const elbow = combineLR(tripleAngle(kp, RECIPES.pushups.joints), tripleAngle(kp, RECIPES.pushups.jointsR));
  if (elbow != null && elbow < 140) return false;
  if (bodySideways(kp)) {
    const sh = sidePoint(kp, KP.leftShoulder, KP.rightShoulder), hip = sidePoint(kp, KP.leftHip, KP.rightHip);
    const wr = sidePoint(kp, KP.leftWrist, KP.rightWrist), an = sidePoint(kp, KP.leftAnkle, KP.rightAnkle);
    const line = tripleAngle(kp, RECIPES.pushups.bodyLineJoints) ?? tripleAngle(kp, RECIPES.pushups.bodyLineJointsR);
    // (a clearly bent body is the body-line check's job: it says "keep a straight line" and rejects the rep)
    if (hip && wr && an && (line == null || line >= RECIPES.pushups.bodyLineMin)) {
      // the floor: the line from the hands to the feet. How high are the hips above it (as a share of the body)?
      const t = (hip.x - wr.x) / ((an.x - wr.x) || 1e-6), floorY = wr.y + (an.y - wr.y) * t;
      if (floorY - hip.y < segLen(sh, an) * 0.08) return false;
    }
  }
  return true;
}

// Plank: is the body held UP off the floor (not lying on it), on straight legs? → null if fine, else a tip key
function plankHeldUp(kp) {
  const sh = sidePoint(kp, KP.leftShoulder, KP.rightShoulder), el = sidePoint(kp, KP.leftElbow, KP.rightElbow);
  const an = sidePoint(kp, KP.leftAnkle, KP.rightAnkle);
  if (!sh || !el || !an) return null;
  const L = segLen(sh, an);
  if (el.y - sh.y < L * 0.1) return 'pose.tip.plank.lift';  // shoulders down at elbow height = lying on the floor
  // knees: only judged on a leg the tracker is SURE of (feet cut off by the picture edge get guessed badly)
  const sure = (h, k, a2) => [h, k, a2].every((i) => kp[i] && kp[i].score >= 0.6 && kp[i].x > 0.01 && kp[i].x < 0.99)
    ? tripleAngle(kp, [h, k, a2]) : null;
  const knee = combineLR(sure(KP.leftHip, KP.leftKnee, KP.leftAnkle), sure(KP.rightHip, KP.rightKnee, KP.rightAnkle));
  if (knee != null && knee < 145) return 'pose.tip.plank.knees';
  return null;
}

// Sit ups, θ1: the back against the floor line (shoulder–hip–ankle). If the feet are hidden, the floor is
// taken as level with the hip, toward the knees. Uses whichever side(s) of the body are visible.
function situpBackAngle(kp) {
  const sh = sidePoint(kp, KP.leftShoulder, KP.rightShoulder);
  const hip = sidePoint(kp, KP.leftHip, KP.rightHip);
  const knee = sidePoint(kp, KP.leftKnee, KP.rightKnee);
  const ankle = sidePoint(kp, KP.leftAnkle, KP.rightAnkle);
  if (!sh || !hip || !(ankle || knee)) return null;
  return angleDeg(sh, hip, ankle || { x: knee.x, y: hip.y });
}
// Sit ups, the top of the rep: chest folded toward the knees (θ2 = shoulder–hip–knee small) AND the
// shoulders really up above the hips. The second part stops lying still and pulling the knees or legs
// up (knee tucks / leg raises) from passing as "sitting up".
function situpTopOK(kp) {
  const sh = sidePoint(kp, KP.leftShoulder, KP.rightShoulder);
  const hip = sidePoint(kp, KP.leftHip, KP.rightHip);
  const knee = sidePoint(kp, KP.leftKnee, KP.rightKnee);
  if (!sh || !hip || !knee) return false;
  // a knee and a hip the tracker is SURE of, inside the picture: with the legs cut off (phone too close) the
  // tracker guesses them, and arms behind the head get mistaken for shoulders → crunches looked like sit ups
  const sure = (i) => kp[i] && kp[i].score >= 0.6 && kp[i].x > 0.01 && kp[i].x < 0.99 && kp[i].y < 0.99;
  if (!((sure(KP.leftKnee) && sure(KP.leftHip)) || (sure(KP.rightKnee) && sure(KP.rightHip)))) return false;
  const torso = Math.hypot(sh.x - hip.x, sh.y - hip.y);
  return angleDeg(sh, hip, knee) <= 80 && hip.y - sh.y >= torso * 0.5;
}

// Angle at a joint triple [a,b,c], or null if any of the three isn't visible.
function tripleAngle(kp, idxs) {
  return idxs && visible(kp, ...idxs) ? angleDeg(kp[idxs[0]], kp[idxs[1]], kp[idxs[2]]) : null;
}
// Average of the left/right measurement, tolerating one side being out of view.
function combineLR(l, r) {
  if (l == null && r == null) return null;
  if (l == null) return r;
  if (r == null) return l;
  return (l + r) / 2;
}
function avgAngle(kp, recipe) {
  if (recipe.angleFn) return recipe.angleFn(kp);
  return combineLR(tripleAngle(kp, recipe.joints), tripleAngle(kp, recipe.jointsR));
}
// Body-line angle (shoulder–hip–ankle) for exercises that check posture straightness.
function bodyLineAngle(kp, recipe) {
  return combineLR(tripleAngle(kp, recipe.bodyLineJoints), tripleAngle(kp, recipe.bodyLineJointsR));
}

// Creates a stateful tracker for one exercise session.
// Call update(keypoints, dtMs) each frame → { count, goodForm, message, visible, done }.
function makePoseTracker(exercise, options = {}) {
  const recipe = RECIPES[exercise.id] || RECIPES.squats;
  const target = exercise.target;

  // Effective thresholds after applying parent-set strictness (default Standard = recipe values).
  const S = STRICTNESS[options.strictness] || STRICTNESS.standard;
  const downAngle = recipe.downAngle != null ? recipe.downAngle + S.depthDelta : null;
  const midAngle = downAngle != null ? (downAngle + recipe.upAngle) / 2 : null;
  const bodyLineMin = recipe.bodyLineMin != null ? recipe.bodyLineMin + S.bodyLineDelta : null;
  const footLift = S.footLift;

  let count = 0;
  let phase = 'up'; // reps: 'up' | 'down'; jacks: 'closed' | 'open'
  let bottomedOut = false; // reached full depth this rep
  let dipped = false; // started a partial dip (for "go lower" nudge)
  let heldMs = 0; // hold exercises
  let done = false;
  let smoothAng = null; // EMA of the measured joint angle
  let framesSinceRep = MIN_REP_GAP_FRAMES; // start "armed" so the first rep can count
  const fists = { L: { guard: false, hist: [] }, R: { guard: false, hist: [] } };   // shadow boxing, per arm
  let punchClock = 0, lastPunchAt = -1e9;
  // the picture's width ÷ height (x and y keypoints are shares of each): needed where sideways and up/down lengths mix
  let aspect = options.aspect || 1;   // (update() can pass the real one each frame: the camera's size is known late)
  let leftUp = false; // high knees: is the left leg in a valid "lifted" state?
  let rightUp = false;
  let lastLeg = null; // high knees: last leg counted ('L' | 'R') — enforces alternation
  let readyFrames = 0; // consecutive frames with the whole body in view
  let poorReps = 0; // consecutive rejected (poor-form) reps — drives escalating coaching
  let repFormBad = false; // body line went bad at some point during the current rep
  let repKnee = false, kneeHalves = 0; // knee push-ups: this rep was on the knees · knee reps waiting for a partner
  let missFrames = 0; // frames in a row the body has been out of view (see the whole-body gate)
  let cal = null; // squats: the person's own standing size (see squatCalibrate)
  let deepRun = 0; // how many frames in a row the bottom of the rep has looked right
  let deepRunMs = 0; // …and for how long

  // Whole tracked body in view? (the joints this exercise needs to judge a rep)
  // needJoints come in left/right pairs; side-on, the far limb is often hidden behind the body, so each pair
  // needs at least ONE side visible (the whole body is still in frame: every body part is seen from one side).
  // Exercises that truly need both sides (jumping jacks, high knees) check both themselves.
  function fullBodyVisible(kp) {
    const n = recipe.needJoints;
    for (let i = 0; i < n.length; i += 2) {
      if (!visible(kp, n[i]) && !visible(kp, n[i + 1])) return false;
    }
    return true;
  }

  // Wipe any in-progress rep so it can't be completed after the body leaves & re-enters frame.
  // Deliberately keeps `count`, `heldMs`, and `lastLeg` (real progress is not lost).
  function resetInProgress() {
    fists.L.guard = fists.R.guard = false;
    fists.L.hist = [];
    fists.R.hist = [];
    fists.L.fguard = fists.R.fguard = false;
    phase = recipe.type === 'jacks' ? 'closed' : 'up';
    bottomedOut = false;
    dipped = false;
    smoothAng = null;
    leftUp = false;
    rightUp = false;
    repFormBad = false;
  }

  // Exponential moving average of the joint angle; resets when we lose sight of the body
  // so a stale angle can't leak across a step-away/step-back.
  function smooth(raw, dt = BASE_DT) {
    if (raw == null) {
      smoothAng = null;
      return null;
    }
    // same lag in TIME whatever the frame rate: one slow-phone frame (166 ms) moves further than one 66 ms frame
    const a = 1 - Math.pow(1 - ANGLE_SMOOTHING, Math.min(4, Math.max(0.25, dt / BASE_DT)));
    smoothAng = smoothAng == null ? raw : a * raw + (1 - a) * smoothAng;
    return smoothAng;
  }

  // Body-orientation gate shared by every exercise. Returns a coaching tip when the person is
  // out of position for this recipe (so no rep should count), or null when they're fine.
  // requireHorizontal is strict (must positively read as horizontal); requireUpright is lenient
  // (only blocks when we positively detect a horizontal body) so brief occlusion won't kill reps.
  function positionTip(kp) {
    if (recipe.positionFn) return recipe.positionFn(kp) === false ? recipe.positionTip : null;
    if (recipe.requireLow) return bodyLow(kp) === false ? recipe.positionTip : null;
    if (!recipe.requireHorizontal && !recipe.requireUpright) return null;
    const h = bodyHorizontal(kp);
    if (recipe.requireHorizontal && h !== true) return recipe.positionTip;
    if (recipe.requireUpright && h === true) return recipe.positionTip;
    return null;
  }

  function repUpdate(kp, dt = BASE_DT) {
    const knee = avgAngle(kp, recipe);
    if (recipe.calibrate && knee != null) cal = recipe.calibrate(kp, knee, cal);
    const rawSig = recipe.signal ? recipe.signal(kp, cal, knee) : knee;
    const ang = smooth(rawSig, dt);
    if (ang == null) {
      return { count, goodForm: true, message: 'pose.stepback', visible: false, done };
    }
    // Position gate: pushups must be horizontal, squats/lunges upright. Out of position → no
    // rep, and drop any partial rep so it can't be completed from the wrong posture.
    const tip = positionTip(kp);
    if (tip) {
      phase = 'up';
      bottomedOut = false;
      dipped = false;
      return { count, goodForm: false, message: tip, visible: true, done };
    }
    framesSinceRep += 1;

    // Lenient body-line check (pushups): if posture sags/pikes during the rep, flag it so the
    // rep is rejected on the way up — and give a live cue while it's bad.
    let liveBad = false;
    if (recipe.bodyLineJoints && (!recipe.bodyLineSideOnly || bodySideways(kp))) {
      let line = bodyLineAngle(kp, recipe);
      if (recipe.kneePushups) {   // knees on the floor? then the straight line runs shoulder–hip–knee
        const knee = combineLR(tripleAngle(kp, [KP.leftHip, KP.leftKnee, KP.leftAnkle]), tripleAngle(kp, [KP.rightHip, KP.rightKnee, KP.rightAnkle]));
        const hp = sidePoint(kp, KP.leftHip, KP.rightHip), kn = sidePoint(kp, KP.leftKnee, KP.rightKnee), an = sidePoint(kp, KP.leftAnkle, KP.rightAnkle);
        const between = hp && kn && an && (kn.x - hp.x) * (an.x - kn.x) > 0;   // a real knee sits between the hip and the foot
        if (knee != null && between && knee < recipe.kneeDownAngle) {
          if (phase === 'down' || ang < midAngle) repKnee = true;
          line = combineLR(tripleAngle(kp, [KP.leftShoulder, KP.leftHip, KP.leftKnee]), tripleAngle(kp, [KP.rightShoulder, KP.rightHip, KP.rightKnee]));
        }
      }
      if (line != null && line < bodyLineMin) {
        repFormBad = true;
        liveBad = true;
      }
    }

    let goodForm = true;
    let message = phase === 'down' ? 'pose.pushUp' : 'pose.keepGoing';

    // rawDepth: the bottom is judged on the UNsmoothed number (held for bottomFrames in a row, so one glitchy frame
    // can't do it): smoothing shaves the bottom off a quick squat, so real full squats read as too shallow.
    const depthSig = recipe.rawDepth && rawSig != null ? Math.min(ang, rawSig) : ang;
    const deepNow = depthSig < downAngle && (!recipe.deepCheck || recipe.deepCheck(kp, S, cal));
    deepRun = deepNow ? deepRun + 1 : 0;
    deepRunMs = deepNow ? deepRunMs + dt : 0;
    const need = recipe.bottomFrames || 1;
    // held at the bottom for N frames — or, on a slow phone, for as long as N frames would take
    if (deepNow && (deepRun >= need || deepRunMs >= need * BASE_DT)) {
      bottomedOut = true;
      dipped = true;
      phase = 'down';
      goodForm = !liveBad;
      message = liveBad ? recipe.bodyLineTip : 'pose.goodDepth';
    } else if (ang < midAngle) {
      // mid-range: descending or ascending
      dipped = true;
      phase = 'down';
      if (liveBad) {
        goodForm = false;
        message = recipe.bodyLineTip;
      }
    } else if (ang > recipe.upAngle && phase === 'down' && recipe.topCheck && !recipe.topCheck(kp, cal)) {
      // knees straight but not really standing yet (hips low / still folded over): the rep isn't finished
      if (bottomedOut) message = recipe.topTip;
    } else if (ang > recipe.upAngle) {
      if (phase === 'down') {
        if (bottomedOut && !repFormBad && framesSinceRep >= MIN_REP_GAP_FRAMES && repKnee) {
          kneeHalves += 1;                // a knee push-up: half a rep
          framesSinceRep = 0;
          poorReps = 0;
          if (kneeHalves >= 2) { kneeHalves = 0; count += 1; }
          message = kneeHalves ? 'pose.kneeHalf' : 'pose.kneeRep';
        } else if (bottomedOut && !repFormBad && framesSinceRep >= MIN_REP_GAP_FRAMES) {
          count += 1;
          framesSinceRep = 0;
          poorReps = 0;
          message = count >= target ? 'pose.lastAmazing' : 'pose.niceRep';
        } else if (bottomedOut && repFormBad) {
          // deep enough but body sagged → reject, escalate
          goodForm = false;
          poorReps += 1;
          message = recipe.bodyLineTip;
        } else if (dipped && !bottomedOut) {
          // came back up without reaching depth → reject, escalate
          goodForm = false;
          poorReps += 1;
          message = recipe.shallowTip;
        }
      }
      phase = 'up';
      bottomedOut = false;
      dipped = false;
      repFormBad = false;
      repKnee = false;
    }

    // Escalating enforcement: lenient at first, then firm — after a couple of poor reps, make it
    // clear they won't count until a clean one (matches the "warn, then stop counting" rule).
    if (!goodForm && poorReps >= 3) {
      message = 'pose.wontCount';
    }

    if (count >= target) done = true;
    // level: the rep signal (squats: the hip-drop number once calibrated) so a coach can follow the same depth
    return { count, goodForm, message, visible: true, done, level: ang };
  }

  function holdUpdate(kp, dtMs) {
    const ang = smooth(avgAngle(kp, recipe), dtMs);
    if (ang == null) {
      return { count, goodForm: true, message: 'pose.stepback', visible: false, done };
    }
    // Only accrue time when actually holding the position: in position (horizontal for a plank)
    // AND the body line is straight (no sagging).
    const tip = positionTip(kp) || (recipe.holdCheck && recipe.holdCheck(kp)) || null;
    const straight = ang >= recipe.straightMin;
    const holding = !tip && straight;
    if (holding) {
      heldMs += dtMs;
    }
    const secs = Math.floor(heldMs / 1000);
    count = Math.min(target, secs);
    if (count >= target) done = true;

    let message;
    let messageVars;
    if (tip) message = tip;
    else if (!straight) message = recipe.sagTip;
    else { message = 'pose.holding'; messageVars = { n: count }; }

    return { count, goodForm: holding, message, messageVars, visible: true, done };
  }

  // High knees: a rep is one knee driven above its hip, with that foot genuinely lifted off the
  // floor, while standing upright and ALTERNATING legs. This rejects the common fakes: crouching
  // to bring a hip down to a knee (foot wouldn't lift), "jumping" both knees (only one may be up),
  // and bobbing the same knee over and over (legs must alternate).
  function highKneesUpdate(kp) {
    if (!visible(kp, KP.leftKnee, KP.leftHip, KP.rightKnee, KP.rightHip, KP.leftAnkle, KP.rightAnkle)) {
      return { count, goodForm: true, message: 'pose.stepback', visible: false, done };
    }
    const tip = positionTip(kp);
    if (tip) {
      leftUp = false;
      rightUp = false;
      return { count, goodForm: false, message: tip, visible: true, done };
    }
    framesSinceRep += 1;

    const lKneeUp = kp[KP.leftKnee].y < kp[KP.leftHip].y; // knee above hip (smaller y = higher)
    const rKneeUp = kp[KP.rightKnee].y < kp[KP.rightHip].y;
    // the lifted leg's foot must be clearly higher than the planted foot
    const lFootLifted = kp[KP.leftAnkle].y < kp[KP.rightAnkle].y - footLift;
    const rFootLifted = kp[KP.rightAnkle].y < kp[KP.leftAnkle].y - footLift;
    // a valid lift = exactly that knee up (not both) and that foot off the ground
    const leftValid = lKneeUp && !rKneeUp && lFootLifted;
    const rightValid = rKneeUp && !lKneeUp && rFootLifted;

    let goodForm = true;
    let message = 'pose.kneesUp';
    let counted = false;
    if (leftValid && !leftUp && lastLeg !== 'L' && framesSinceRep >= MIN_REP_GAP_FRAMES) {
      count += 1;
      framesSinceRep = 0;
      lastLeg = 'L';
      counted = true;
    } else if (rightValid && !rightUp && lastLeg !== 'R' && framesSinceRep >= MIN_REP_GAP_FRAMES) {
      count += 1;
      framesSinceRep = 0;
      lastLeg = 'R';
      counted = true;
    } else if ((lKneeUp || rKneeUp) && !leftValid && !rightValid) {
      // a knee is up but it's not a clean lift (crouching, or both knees up) → coach, don't count
      goodForm = false;
      message = recipe.raiseTip;
    }
    leftUp = leftValid;
    rightUp = rightValid;
    if (counted) message = count >= target ? 'pose.lastOne' : 'pose.niceShort';

    if (count >= target) done = true;
    return { count, goodForm, message, visible: true, done };
  }

  // Shadow boxing (rewritten 2026-12-14 from Leo's real video, side-on, 2 punches a second): one count per punch,
  // EITHER arm. The old rule wanted the elbow 150°+ in the very frame the fist was out and the elbow back under 100°
  // between punches; real fast punches read 115–170° out (the tracker lags a quick arm) and come back only part way,
  // and the far arm was dropped for a low score: it counted ~1 in 3. Now, measured in torso lengths (any distance):
  //   guard  = fist near your face: within guardReach of the shoulder (re-arms that arm)
  //   punch  = fist out in FRONT ≥ punchReach, at shoulder height (±heightFrac), elbow opened past minElbow, and FAST:
  //            it shot out ≥ snapReach in the last snapMs (a slow stretch moves just as far, but slowly)
  // Each arm must come back to the guard before it counts again; hanging arms never reach the guard.
  function punchUpdate(kp, dtMs) {
    const lean = torsoLean(kp);
    if (lean != null && lean > recipe.maxLean) {
      fists.L.guard = fists.R.guard = false;
      return { count, goodForm: false, message: 'pose.tip.stand', visible: true, done };
    }
    const A = aspect; // x is a share of the picture's WIDTH, y of its HEIGHT: put both in the same units
    const sh = sidePoint(kp, KP.leftShoulder, KP.rightShoulder), hip = sidePoint(kp, KP.leftHip, KP.rightHip);
    const torso = sh && hip ? Math.hypot((sh.x - hip.x) * A, sh.y - hip.y) : 0;
    if (!torso) return { count, goodForm: true, message: 'pose.tip.boxing.go', visible: true, done };
    punchClock += dtMs;
    let message = 'pose.tip.boxing.go', goodForm = true, armSeen = false;
    const facing = visible(kp, KP.leftShoulder, KP.rightShoulder)
      && Math.hypot((kp[KP.leftShoulder].x - kp[KP.rightShoulder].x) * A, kp[KP.leftShoulder].y - kp[KP.rightShoulder].y) / torso >= recipe.facingWidth;
    for (const [side, s, e, w] of [['L', KP.leftShoulder, KP.leftElbow, KP.leftWrist], ['R', KP.rightShoulder, KP.rightElbow, KP.rightWrist]]) {
      const st = fists[side];
      const ok = (i) => kp[i] && kp[i].score >= recipe.armScore;   // the far arm scores low but is usually right
      if (!ok(w) || !ok(e)) { st.hist = []; continue; }
      armSeen = true;
      const S0 = ok(s) ? kp[s] : sh, wr = kp[w], el = kp[e];
      const dx = (Math.abs(wr.x - S0.x) * A) / torso, dy = (wr.y - S0.y) / torso;
      const reach = Math.hypot(dx, dy);
      const ang = angleDeg({ x: S0.x * A, y: S0.y }, { x: el.x * A, y: el.y }, { x: wr.x * A, y: wr.y });
      const elDy = (el.y - S0.y) / torso;
      st.hist = (st.hist || []).filter((h) => punchClock - h.t <= recipe.snapMs);
      const minRecent = st.hist.length ? Math.min(...st.hist.map((h) => h.dx)) : dx;
      const elLow = st.hist.length ? Math.max(...st.hist.map((h) => h.elDy)) : elDy;
      st.hist.push({ t: punchClock, dx, elDy });
      // FACING the phone (both shoulders wide apart): a punch at the camera hardly moves the fist sideways, but the
      // elbow lifts from tucked by your ribs to shoulder height. Leo's video: guard elbow 0.35–0.46 torso below the
      // shoulder, punch −0.05…+0.1, fist just above the shoulder (the phone looks up from the floor). Arms raised
      // overhead put the fist way above the head; arms out to the side put it far out: neither counts here.
      if (facing) {
        if (elDy >= recipe.frontGuardElbow && dy > -0.3) { st.fguard = true; }
        else if (st.fguard && elDy <= recipe.frontPunchElbow && dy >= -0.6 && dy <= 0.2 && dx <= 0.5) {
          st.fguard = false; st.guard = false;
          if (elLow - elDy < recipe.snapReach) { goodForm = false; message = 'pose.tip.boxing.snap'; continue; }
          if (punchClock - lastPunchAt < recipe.minGapMs) continue;
          lastPunchAt = punchClock;
          count += 1;
          message = count >= target ? 'pose.lastOne' : 'pose.niceShort';
          continue;
        }
      }
      if (reach <= recipe.guardReach && dy > -recipe.heightFrac) { st.guard = true; continue; }
      if (!st.guard || dx < recipe.punchReach) continue;
      // the fist is out in front, coming from the guard
      if (Math.abs(dy) > recipe.heightFrac) { st.guard = false; goodForm = false; message = 'pose.tip.boxing.level'; continue; }
      if (dx - minRecent < recipe.snapReach) { st.guard = false; goodForm = false; message = 'pose.tip.boxing.snap'; continue; }
      if (ang < recipe.minElbow) continue;   // still bent: wait for the arm to open (the next frame)
      st.guard = false;
      if (punchClock - lastPunchAt < recipe.minGapMs) continue;   // the same punch seen on both arms' points
      lastPunchAt = punchClock;
      count += 1;
      message = count >= target ? 'pose.lastOne' : 'pose.niceShort';
    }
    if (!armSeen) return { count, goodForm: false, message: 'pose.tip.boxing.side', visible: true, done };
    if (count >= target) done = true;
    return { count, goodForm, message, visible: true, done };
  }

  // Jumping jacks: a rep is a full closed→open cycle. "Open" requires arms up AND legs wide at
  // the same time; "closed" requires arms down AND feet together. Requiring all four limbs in the
  // right place rejects arms-only flapping, feet-only stepping, and bobbing in place.
  function jacksUpdate(kp) {
    if (!visible(kp, KP.leftWrist, KP.rightWrist, KP.leftShoulder, KP.rightShoulder, KP.leftAnkle, KP.rightAnkle)) {
      return { count, goodForm: true, message: 'pose.stepback', visible: false, done };
    }
    const tip = positionTip(kp);
    if (tip) {
      return { count, goodForm: false, message: tip, visible: true, done };
    }

    const wristY = (kp[KP.leftWrist].y + kp[KP.rightWrist].y) / 2;
    const shoulderY = (kp[KP.leftShoulder].y + kp[KP.rightShoulder].y) / 2;
    const shoulderSpread = Math.abs(kp[KP.leftShoulder].x - kp[KP.rightShoulder].x);
    const ankleSpread = Math.abs(kp[KP.leftAnkle].x - kp[KP.rightAnkle].x);

    const armsUp = wristY < shoulderY - shoulderSpread * ARMS_UP_MARGIN; // wrists clearly above shoulders
    const armsDown = wristY > shoulderY;
    const legsWide = ankleSpread > shoulderSpread * LEGS_WIDE_FACTOR;
    const feetTogether = ankleSpread < shoulderSpread * FEET_TOGETHER_FACTOR;
    const open = armsUp && legsWide;
    const closed = armsDown && feetTogether;

    framesSinceRep += 1;
    let message = 'pose.jump';
    let goodForm = true;
    if (open && phase === 'closed' && framesSinceRep >= MIN_REP_GAP_FRAMES) {
      count += 1;
      framesSinceRep = 0;
      phase = 'open';
      message = count >= target ? 'pose.lastOne' : 'pose.niceShort';
    } else if (open) {
      phase = 'open';
    } else if (closed) {
      phase = 'closed';
    } else if (legsWide && !armsUp) {
      goodForm = false;
      message = recipe.armsUpTip;
    } else if (armsUp && !legsWide) {
      goodForm = false;
      message = recipe.feetTip;
    }

    if (count >= target) done = true;
    return { count, goodForm, message, visible: true, done };
  }

  // both feet clearly off the floor AND the hips higher than when standing, body upright. (Feet that only LOOK
  // higher — in a plank, feet further from the phone sit higher in the picture — don't lift the hips.)
  function airborne(kp, legH, liftFrac) {
    const lA = visible(kp, KP.leftAnkle) ? kp[KP.leftAnkle] : null, rA = visible(kp, KP.rightAnkle) ? kp[KP.rightAnkle] : null;
    const hip = sidePoint(kp, KP.leftHip, KP.rightHip), lean = torsoLean(kp);
    if (!lA || !rA || !hip || jFloor == null || lean == null || lean > 35) return 0;
    const lift = (jFloor - Math.max(lA.y, rA.y)) / legH;
    const hipLift = (jFloor - legH - hip.y) / legH; // hips above their standing height
    return lift >= liftFrac && hipLift >= liftFrac * 0.5 ? lift : 0;
  }

  // ---- jump squats: stand (learn size + floor) → squat (load) → both feet off the floor (flight) → land = 1 rep
  let jAirMs = 0;
  let jState = 'ready', jLoadedMs = 1e9, jAir = 0, jPeak = 0, jFloor = null, jSquatted = false;
  function jumpSquatUpdate(kp, dtMs) {
    const knee = avgAngle(kp, RECIPES.squats);
    cal = squatCalibrate(kp, knee, cal);
    if (cal && cal.fresh) { jFloor = null; jState = 'ready'; cal = { ...cal, fresh: false }; }   // you moved: find the floor again
    const lA = visible(kp, KP.leftAnkle) ? kp[KP.leftAnkle] : null, rA = visible(kp, KP.rightAnkle) ? kp[KP.rightAnkle] : null;
    const h = hipHeight(kp);
    // the floor: where the feet are while you stand still (smoothed, so it follows you)
    if (cal && knee != null && knee >= 165 && jState !== 'air' && lA && rA && h != null && h >= cal.legH * 0.9) {
      const y = Math.max(lA.y, rA.y);
      jFloor = jFloor == null ? y : jFloor * 0.8 + y * 0.2;
    }
    if (!cal || jFloor == null || h == null) return { count, goodForm: true, message: 'pose.tip.stand', visible: true, done, level: null };
    const level = h / cal.legH;
    // feet lift: measured on the LOWER foot, so both feet must leave the floor (one-foot hops don't count)
    const feetUp = lA && rA ? (jFloor - Math.max(lA.y, rA.y)) / cal.legH : 0;
    const lift = airborne(kp, cal.legH, recipe.liftFrac) || Math.min(feetUp, recipe.liftFrac * 0.99);
    jLoadedMs += dtMs;
    let message = 'pose.keepGoing', goodForm = true;
    if (level <= recipe.loadLevel) { jLoadedMs = 0; jSquatted = true; message = 'pose.jump'; }
    if (jState === 'ready') {
      if (lift >= recipe.liftFrac) {
        if (jLoadedMs <= recipe.loadWindowMs) { jState = 'air'; jAir = 1; jAirMs = dtMs; jPeak = lift; }
        else { message = 'pose.tip.jumpsquats.squatFirst'; goodForm = false; }   // jumped without squatting first
      } else if (jSquatted && level > recipe.loadLevel + 0.12 && jLoadedMs > recipe.loadWindowMs && lift < recipe.landFrac) {
        message = 'pose.tip.jumpsquats.jump'; goodForm = false; jSquatted = false;           // squatted and stood up, no jump
      }
    } else if (jState === 'air' && jAirMs > 1200) {
      // nobody stays in the air over a second: the floor was wrong (you moved). Forget it and learn it again.
      jState = 'ready'; jFloor = null; jSquatted = false; jLoadedMs = 1e9;
    } else if (jState === 'air') {
      if (lift >= recipe.liftFrac) { jAir += 1; jAirMs += dtMs; jPeak = Math.max(jPeak, lift); }
      else if (lift <= recipe.landFrac) {                                                   // landed
        // a single quick frame "in the air" is a tracking glitch; on a slow phone one frame can be the whole jump
        const real = jAir >= recipe.liftFrames || jAirMs >= recipe.liftFrames * BASE_DT * 1.5;
        jState = 'ready'; jSquatted = false; jLoadedMs = 1e9;
        if (real) { count += 1; message = count >= target ? 'pose.lastAmazing' : 'pose.niceRep'; }
        else { message = 'pose.tip.jumpsquats.jump'; goodForm = false; }
      }
    }
    if (count >= target) done = true;
    // level on the same scale as squats (100 = deep squat, 160 = stood up) so the coach can follow it
    return { count, goodForm, message, visible: true, done, level: 100 + (Math.min(1.1, level) - 0.6) * 200 };
  }

  // ---- burpees: a little state machine (stand → down → plank → in → up → jump), every step in order
  let bAirMs = 0;
  let bState = 'stand', bMs = 0, bJumped = false, bAir = 0;
  function burpeeUpdate(kp, dtMs) {
    const knee = avgAngle(kp, RECIPES.squats);
    cal = squatCalibrate(kp, knee, cal);
    if (cal && cal.fresh) { jFloor = null; cal = { ...cal, fresh: false }; }   // you moved: find the floor again
    const lA = visible(kp, KP.leftAnkle) ? kp[KP.leftAnkle] : null, rA = visible(kp, KP.rightAnkle) ? kp[KP.rightAnkle] : null;
    const h = hipHeight(kp);
    if (cal && knee != null && knee >= 165 && lA && rA && h != null && h >= cal.legH * 0.9 && bAir === 0) {
      const y = Math.max(lA.y, rA.y);
      jFloor = jFloor == null ? y : jFloor * 0.8 + y * 0.2;
    }
    if (!cal || jFloor == null || h == null) return { count, goodForm: true, message: 'pose.tip.stand', visible: true, done };
    const legH = cal.legH, level = h / legH;
    const wr = sidePoint(kp, KP.leftWrist, KP.rightWrist), sh = sidePoint(kp, KP.leftShoulder, KP.rightShoulder);
    const nose = visible(kp, KP.nose) ? kp[KP.nose] : null;
    const handsDown = wr && jFloor - wr.y < legH * recipe.handsDown;
    const lean = torsoLean(kp);
    const standing = level >= 0.85 && lean != null && lean <= 35;
    // jump: both feet off the floor for 2 frames · or arms up: hands above the head
    if (airborne(kp, legH, 0.1)) { bAir += 1; bAirMs += dtMs; } else { bAir = 0; bAirMs = 0; }
    const armsUp = wr && sh && (nose ? wr.y < nose.y : wr.y < sh.y - legH * 0.25);
    const jumpNow = bAir >= 2 || bAirMs >= 2 * BASE_DT * 1.5 || armsUp;
    // plank: hands down, legs straight out behind you, hips low (or the torso lying flat, seen from the side)
    // (a crouch has the same low hips and hands down, but bent knees; that's why the legs must be straight)
    // and the legs stretched out sideways in the picture: seen from the front, a crouch and a plank look alike
    // (straight-looking legs, hands down), so burpees need a side or diagonal view
    const hipP = sidePoint(kp, KP.leftHip, KP.rightHip), anP = sidePoint(kp, KP.leftAnkle, KP.rightAnkle);
    const legsBack = hipP && anP && Math.abs(anP.x - hipP.x) >= legH * 0.5;
    const plankSide = handsDown && level <= recipe.plankHipMax && knee != null && knee >= 140 && legsBack;
    // FACING the phone (2026-12-14, Leo's video): your legs go straight back, AWAY from the camera, so they don't stretch
    // across the picture; but your head comes down toward the phone and your hips stay up behind you: the shoulders sink to
    // (or below) the hips in the picture. In a crouch your back stays up, so the shoulders stay well above the hips.
    const plankFront = handsDown && sh && hipP && sh.y >= hipP.y - legH * recipe.frontPlankRise;
    const plank = plankSide || plankFront;
    bMs += dtMs;
    let message = 'pose.keepGoing', goodForm = true;
    const next = (st, msg) => { bState = st; bMs = 0; message = msg; };
    // too slow on a step: start over, from standing up (so a long rest in the plank can't be picked up again)
    if (bState !== 'stand' && bState !== 'wait' && bMs > recipe.stepMs) { next('wait', 'pose.tip.burpees.keepMoving'); goodForm = false; }
    else if (bState === 'wait') { if (standing) next('stand', 'pose.keepGoing'); else { message = 'pose.tip.burpees.keepMoving'; goodForm = false; } }
    else if (bState === 'stand') { if (handsDown && level < 0.85) next('down', 'pose.burpee.kickBack'); }
    else if (bState === 'down') { if (plank) next('plank', 'pose.burpee.feetIn'); }
    else if (bState === 'plank') { if (!plank && !handsDown || (!plank && knee != null && knee < 120)) { next('in', 'pose.burpee.standJump'); bJumped = false; } }
    else if (bState === 'in') {
      if (jumpNow && level > 0.7) bJumped = true;
      if (standing) { if (bJumped) { count += 1; next('stand', count >= target ? 'pose.lastAmazing' : 'pose.niceRep'); } else next('up', 'pose.jump'); }
    } else if (bState === 'up') {
      if (jumpNow) { count += 1; next('stand', count >= target ? 'pose.lastAmazing' : 'pose.niceRep'); }
      else if (bMs > recipe.jumpWindowMs) { next('stand', 'pose.tip.burpees.jump'); goodForm = false; }
      else message = 'pose.jump';
    }
    if (count >= target) done = true;
    return { count, goodForm, message, visible: true, done, stage: bState };
  }

  return {
    update(kp, dtMs = 33, asp = null) {
      if (asp > 0) aspect = asp;
      if (done) return { count, goodForm: true, message: 'pose.done', visible: true, done: true };

      // Whole-body gate (shared by every exercise). Nothing counts until the entire tracked
      // body has been in frame for READY_FRAMES straight — and any partial rep is wiped the
      // moment the body leaves frame, so tilting the phone away and back can't sneak a rep.
      if (!fullBodyVisible(kp)) {
        // a short blink (a hand passing the face, motion blur at the bottom of a rep) is forgiven: the rep in
        // progress is kept. Gone for longer than that → start over.
        missFrames += 1;
        if (readyFrames >= READY_FRAMES && missFrames <= BLINK_FRAMES) {
          return { count, goodForm: true, message: 'pose.keepGoing', visible: true, done: false };
        }
        readyFrames = 0;
        resetInProgress();
        return { count, goodForm: false, message: 'pose.frameWhole', visible: false, done: false };
      }
      missFrames = 0;
      readyFrames += 1;
      if (readyFrames < READY_FRAMES) {
        return { count, goodForm: true, message: 'pose.lineUp', visible: true, done: false };
      }

      if (recipe.type === 'hold') return holdUpdate(kp, dtMs);
      if (recipe.type === 'jumpsquat') return jumpSquatUpdate(kp, dtMs);
      if (recipe.type === 'burpee') return burpeeUpdate(kp, dtMs);
      if (recipe.type === 'jacks') return jacksUpdate(kp);
      if (recipe.type === 'highknees') return highKneesUpdate(kp);
      if (recipe.type === 'punches') return punchUpdate(kp, dtMs);
      return repUpdate(kp, dtMs);
    },
    reset() {
      count = 0;
      phase = recipe.type === 'jacks' ? 'closed' : 'up';
      bottomedOut = false;
      dipped = false;
      heldMs = 0;
      done = false;
      smoothAng = null;
      framesSinceRep = MIN_REP_GAP_FRAMES;
      leftUp = false;
      rightUp = false;
      lastLeg = null;
      readyFrames = 0;
      missFrames = 0;
      poorReps = 0;
      repFormBad = false;
    },
  };
}
window.makePoseTracker = makePoseTracker;
})();
