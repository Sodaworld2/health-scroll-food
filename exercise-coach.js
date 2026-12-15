// ===== Capi the exercise coach: gets you into position, counts you in (3 2 1 go), then watches every rep / second.
// Sits on top of the app's tested rep counter (pose-counter.js): the counter decides what counts,
// the coach tells you WHY something's off ("capi can't see your feet", "lift your knees", "lower your hips"…).
// Exercises: 'pushups' (reps), 'plank' (seconds held, only while your body is straight and held up), 'squats',
// 'jumpsquats' and 'burpees' (reps, starting standing) and 'situps' (reps, lying on your back).
//
//   const coach = makeCoach('pushups');
//   coach.frame(keypoints, dtMs, aspect) → { phase, text, good, count, num, speak }
//     phase: 'setup' (getting into position) · 'countdown' · 'count'
//     text:  what Capi says right now · good: form is fine (skeleton turquoise, not orange)
//     num:   the big countdown number to show ('3', '2', '1', 'go!') or null
//     speak: say this out loud now (or null)
(function () {
  const OK = 0.4;                         // how sure the tracker must be that it sees a body point
  const L = { sh: 5, el: 7, wr: 9, hip: 11, kn: 13, an: 15 }, R = { sh: 6, el: 8, wr: 10, hip: 12, kn: 14, an: 16 };
  const SETUP_FRAMES = 6;                  // ~half a second in a good position before the countdown
  const HOLD_MS = 1300;                    // keep a tip on screen at least this long, so it can be read

  // what's different per exercise
  const EX = {
    // joint: the angle that makes a rep · deep: bent past this = went low · top: back up past this = finished
    // push ups: side-on, diagonal or head toward the phone all work (the counter judges how far your shoulders
    // come down to your hands); the counter runs from the start to learn your top position
    pushups: { arms: true, warm: true, line: 140, knees: true, go: 'lower your chest to the floor', joint: 'elbow', deep: 100, top: 150, partial: 'push all the way up, straight arms', shallow: 'lower your chest closer to the floor' },
    plank: { arms: false, line: 150, go: 'hold it! keep your body straight', hold: true },   // forearms or straight arms, both fine
    // sit ups: judged on your back against the floor (shoulder–hip–feet), like a referee: "deep" = sat up, "top" = shoulders back on the floor
    situps: { lie: true, go: 'sit up, then lie back down', joint: 'back', deep: 105, top: 160, partial: 'lie back until your shoulders touch the floor', shallow: 'sit all the way up!',
      words: { 'pose.goodDepth': 'nice! now lie back down', 'pose.pushUp': 'lie back down' } },
    // jump squats: squat, then both feet off the floor (the counter needs to see you stand still first: your size + the floor)
    jumpsquats: { stand: true, words: { 'pose.jump': 'now jump!', 'pose.goodDepth': 'now jump!' }, go: 'squat down, then jump up high!', joint: 'hips', deep: 136, top: 160, partial: 'stand up between jumps', shallow: 'squat a bit lower before you jump' },
    // shadow boxing (2026-12-05): straight punches, side-on (a punch straight at the camera can't be seen). The counter
    // counts each arm's punch from the guard; capi gets you sideways and standing first
    boxing: { box: true, go: 'fists up! punch fast, then back to your guard', rep: 'nice punch!',
      words: { 'pose.tip.boxing.go': 'punch! straight out, then fists back up' } },
    // burpees: the counter walks you through each step (down, plank, feet in, stand, jump); side or diagonal view
    burpees: { stand: true, flow: true, go: 'hands down, kick back, feet in, stand up and jump!',
      words: { 'pose.burpee.kickBack': 'kick your feet back', 'pose.burpee.feetIn': 'now feet back in', 'pose.burpee.standJump': 'stand up and jump!', 'pose.jump': 'jump!' } },
    // 2026-12-15: the counter already knew these three; standing, phone ~2 m away, facing or side-on
    jumpingjacks: { stand: true, go: 'jump! arms up and feet wide, then back', rep: 'nice jack!' },
    lunges: { stand: true, go: 'step forward and drop your back knee, then stand', rep: 'nice lunge!' },
    highknees: { stand: true, go: 'run on the spot, knees up high!', rep: 'knees up!' },
    squats: { stand: true, words: { 'pose.goodDepth': 'good depth, now stand up!', 'pose.pushUp': 'stand back up!' }, go: 'squat down low, then stand up tall', joint: 'hips', deep: 100, top: 160, partial: 'stand all the way up', shallow: 'go a little lower!' },
  };

  function makeCoach(id = 'pushups') {
    const ex = EX[id];
    let phase = 'setup', goodFrames = 0, t = 0, cdStart = 0, tracker = null, count = 0;
    // squats: the counter runs from the very start, so it learns your standing size while you get into position
    // (you stand still then); only reps after "go" count (base = its count at that moment)
    let base = 0;
    if (ex.stand || ex.warm) tracker = window.makePoseTracker({ id, target: 9999 });
    const blank = () => Array.from({ length: 17 }, () => ({ x: 0, y: 0, score: 0 }));
    let msg = { text: '', at: -1e9, prio: 0 };
    let level = null;   // the counter's depth number this frame (squats: hip drop)
    let deep = false, peak = 0, lastElbow = null, tipUntil = 0, tip = null, low = 999;   // low: the most you bent since you were last all the way back

    let envNow = null, lastOut = null;
    function frame(kp, dt, aspect = 0.75, env = null) {
      t += dt || 66; envNow = env;
      const P = (p) => ({ x: p.x * aspect, y: p.y });   // true proportions (the video isn't square)
      const vis = (i) => kp && kp[i] && kp[i].score >= OK;
      const dist = (a, b) => Math.hypot(P(a).x - P(b).x, P(a).y - P(b).y);
      const ang = (a, b, c) => {
        const A = P(a), B = P(b), C = P(c), ux = A.x - B.x, uy = A.y - B.y, vx = C.x - B.x, vy = C.y - B.y, d = Math.hypot(ux, uy) * Math.hypot(vx, vy);
        return d ? Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy) / d))) * 180 / Math.PI : null;
      };

      // what's wrong right now? (first problem wins: no point talking about hips when capi can't see your legs)
      function check(counting) {
        // the room: too dark, or a bright window behind you, makes the tracker unsure → say so (only when it IS unsure,
        // or it's really dark), instead of tips about your body that are really about the light
        const Lt = envNow && envNow.light;
        if (Lt) {
          const pts = [5, 6, 11, 12, 13, 14, 15, 16].map((i) => (kp && kp[i] ? kp[i].score : 0));
          const sure = pts.reduce((a, b) => a + b, 0) / pts.length;
          if (Lt.mean < 25 || (Lt.mean < 45 && sure < 0.6)) return { text: window.PoseCam.say('light.dark') };
          if (sure < 0.6 && Lt.edge > 170 && Lt.center < Lt.edge - 60) return { text: window.PoseCam.say('light.backlit') };
        }
        if (!kp || !(vis(5) || vis(6))) return { text: ex.stand ? "capi can't see you yet. lean your phone against something about 2 big steps away, a bit to your side" : "capi can't see you yet. put your phone on the floor and step back" };
        // side-on is best; use the side nearest the phone, the far side fills any gaps
        const score = (S) => Object.values(S).reduce((a, i) => a + (kp[i]?.score || 0), 0);
        const [near, far] = score(L) >= score(R) ? [L, R] : [R, L];
        const g = (part) => (vis(near[part]) ? kp[near[part]] : vis(far[part]) ? kp[far[part]] : null);
        const sh = g('sh'), el = g('el'), wr = g('wr'), hip = g('hip'), kn = g('kn'), an = g('an');
        if (ex.box) {   // shadow boxing: standing, arms in view; side-on OR facing the phone (both count since 2026-12-14)
          if (!hip) return { text: "capi can't see your body. move the phone further away" };
          if (!(vis(near.el) && vis(near.wr))) return { text: 'fists up by your face so capi can see your arms' };
          const lean = Math.atan2(Math.abs(P(sh).x - P(hip).x), Math.abs(P(hip).y - P(sh).y)) * 180 / Math.PI;
          if (lean > 35) return { text: 'stand up tall', form: true };
          return { ok: true, angle: null };
        }
        if (ex.stand) return standCheck(counting, g, near);
        if (ex.lie) return lieCheck(counting, g);
        // facing the phone head-on (shoulders much wider than the body is long, because the body points at the camera).
        // plank: capi can't see your body line from there. push ups: fine, the counter watches your shoulders come down.
        if (vis(5) && vis(6)) {
          const w = dist(kp[5], kp[6]), torso = Math.max(vis(11) ? dist(kp[5], kp[11]) : 0, vis(12) ? dist(kp[6], kp[12]) : 0);
          if (torso ? w > torso * 1.2 : w > 0.3 * aspect) {
            if (!ex.arms) return { text: 'turn sideways, so your side faces the phone' };
            return frontPushCheck(counting, sh, el, wr);
          }
        }
        if (!hip) return { text: "capi can't see your body. move the phone further away" };
        if (!kn && !an) return { text: "capi can't see your legs. move the phone further away" };
        if (!an) return { text: "capi can't see your feet. move the phone back a bit" };
        if (ex.arms && (!el || !wr)) return { text: "capi can't see your arms. keep your side facing the phone" };
        // lying flat? (shoulder → feet close to horizontal)
        const tilt = Math.abs(Math.atan2(P(an).y - P(sh).y, P(an).x - P(sh).x) * 180 / Math.PI), fromFlat = Math.min(tilt, 180 - tilt);
        if (fromFlat > 45) return { text: id === 'plank' ? 'get down into a plank' : 'get down into a push up position' };
        // small on the screen (phone far away): the tracker loses your arms, so push ups can't be seen (2026-12-15,
        // from a real video at ~4 m, at night: the elbow read 30° then 176° frame to frame). Side-on at ~1.5 m you fill the width.
        if (!counting && Math.abs(an.x - sh.x) < 0.45) return { text: 'bring the phone closer, about 1.5 m, side-on to you' };
        const knee = kn ? ang(hip, kn, an) : null;
        // push ups: knees down is OK (a knee push-up = half a rep, 2026-12-15); then the line is shoulder–hip–knee
        const onKnees = knee != null && knee < 140;
        if (onKnees && !ex.knees) return { text: 'lift your knees off the floor, legs straight', form: true };
        const line = onKnees ? ang(sh, hip, kn) : ang(sh, hip, an);
        if (line != null && line < ex.line) {
          // hips below the shoulder–feet line = sagging, above = sticking up (screen y grows downward)
          const f = (P(hip).x - P(sh).x) / ((P(an).x - P(sh).x) || 1e-6), y = P(sh).y + (P(an).y - P(sh).y) * f;
          return P(hip).y > y ? { text: 'lift your hips, keep your body straight', form: true } : { text: 'lower your hips, make a straight line', form: true };
        }
        const elbow = el && wr ? ang(sh, el, wr) : null;
        if (!counting && ex.arms) {
          if (elbow != null && elbow < 150) return { text: 'straighten your arms to start', form: true };
          if (Math.abs(P(wr).x - P(sh).x) > dist(sh, wr) * 0.7) return { text: 'put your hands under your shoulders', form: true };
        }
        return { ok: true, angle: ex.arms && level != null ? level : elbow };   // push ups: the counter's own depth number
      }

      // push ups with your head toward the phone: the legs are hidden behind you, so it's all about the arms
      function frontPushCheck(counting, sh, el, wr) {
        if (!el || !wr) return { text: "capi can't see your arms. move the phone back a little" };
        if (P(wr).y <= P(sh).y) return { text: 'get down into a push up position' };
        const arm = (s, e, w) => (vis(s) && vis(e) && vis(w) ? ang(kp[s], kp[e], kp[w]) : null);
        const eL = arm(5, 7, 9), eR = arm(6, 8, 10), elbow = eL != null && eR != null ? Math.min(eL, eR) : eL ?? eR;
        if (!counting && elbow != null && elbow < 150) return { text: 'straighten your arms to start', form: true };
        return { ok: true, angle: level != null ? level : elbow };
      }

      // sit ups: phone on the floor beside you, you on your back side-on to it, knees bent, feet flat
      function lieCheck(counting, g) {
        const sh = g('sh'), hip = g('hip'), kn = g('kn'), an = g('an');
        // head or feet pointing at the phone: capi sees you end-on and can't see you fold up
        if (vis(5) && vis(6) && hip) {
          const w = dist(kp[5], kp[6]), torso = Math.max(vis(11) ? dist(kp[5], kp[11]) : 0, vis(12) ? dist(kp[6], kp[12]) : 0);
          if (torso && w > torso * 0.9) return { text: 'lie sideways to the phone, so it sees your side' };
        }
        if (!hip) return { text: "capi can't see your body. move the phone further away" };
        if (!kn) return { text: "capi can't see your legs. move the phone further away" };
        const torsoUp = Math.atan2(Math.abs(P(hip).y - P(sh).y), Math.abs(P(sh).x - P(hip).x)) * 180 / Math.PI;   // 0 = flat, 90 = sitting tall
        const hipHigh = an && P(an).y - P(hip).y > dist(sh, hip) * 0.6;    // hips up on standing legs
        if (hipHigh) return { text: 'lie down on your back, knees bent' };
        const knee = an ? ang(hip, kn, an) : null;
        if (knee != null && knee > (counting ? 155 : 135)) return { text: 'bend your knees, feet flat on the floor', form: true };
        // the back against the floor line (hip → feet; feet hidden: level with the hip). legs can't fake this one
        const back = ang(sh, hip, an || { x: kn.x, y: hip.y, score: 1 });
        if (!counting && (torsoUp > 35 || back < 150)) return { text: 'lie back, shoulders on the floor, to start', form: true };
        return { ok: true, angle: back };
      }

      // standing exercises (squats): phone leaning against something ~2 m away, the whole body in view.
      // Any direction works: the counter judges depth by how far your hips drop, which looks the same from the
      // front, side or diagonal (a study found diagonal at ~2 m tracks best: JMIR mHealth 2026).
      function standCheck(counting, g) {
        if (ex.flow && counting) return { ok: true, angle: null };   // burpees: you'll be on the floor too, the counter leads
        const sh = g('sh'), hip = g('hip'), kn = g('kn'), an = g('an');
        if (!hip) return { text: "capi can't see your body. move the phone further away" };
        if (!kn && !an) return { text: "capi can't see your legs. move the phone further away" };
        if (!kn || !an) return { text: "capi can't see your feet. tilt the phone down or step back" };
        // lying or kneeling down?
        const tilt = Math.abs(Math.atan2(P(an).y - P(sh).y, P(an).x - P(sh).x) * 180 / Math.PI);
        if (Math.min(tilt, 180 - tilt) < 40) return { text: 'stand up to start' };
        const knee = ang(hip, kn, an);
        // chest up: the back leans forward in a squat, but not folded over (angle of shoulder→hip from straight up)
        const lean = Math.atan2(Math.abs(P(sh).x - P(hip).x), Math.abs(P(hip).y - P(sh).y)) * 180 / Math.PI;
        if (!counting) {
          // tiny in the picture (head to feet under a third of the screen): the tracker can't see the joints well
          const top = vis(0) ? kp[0] : sh;
          if (top && an && P(an).y - P(top).y < 0.33) return { text: window.PoseCam.say('pose.tooFar') };
          // burpees: capi has to see you kick back into the plank, which only shows from the side (or diagonal)
          // (burpees used to need side-on here; the counter sees a front-facing plank too since 2026-12-14)
          if (knee != null && knee < 160) return { text: 'stand up straight to start', form: true };
          if (lean > 25) return { text: 'stand up tall to start', form: true };
        } else if (level != null && level < 140 && lean > 55) return { text: 'keep your chest up', form: true };
        return { ok: true, angle: level != null ? level : knee };   // the counter's own depth number, so the tips match what counts
      }

      // a new line replaces the old one only once it's been up long enough (or it matters more)
      const say = (text, prio = 0) => {
        if (text === msg.text) return;
        if (t - msg.at < HOLD_MS && prio <= msg.prio) return;
        msg = { text, at: t, prio };
      };
      let num = null, speak = null, good = true;
      const prevText = msg.text;
      if ((ex.stand || ex.warm) && phase !== 'count') {   // warming up: learning your size / top position
        const w = tracker.update(kp || blank(), dt, aspect); base = w.count; level = w.level != null ? w.level : null; lastOut = w;
      }   // warming up: learning your size

      if (phase === 'setup') {
        const c = check(false);
        good = !c.form;
        if (c.ok) { goodFrames++; say('perfect, hold that…', 1); } else { goodFrames = Math.max(0, goodFrames - 2); if (!goodFrames) say(c.text, 1); }   // one wobbly frame doesn't start over
        if (goodFrames >= SETUP_FRAMES) { phase = 'countdown'; cdStart = t; msg = { text: "you're in! ✓", at: t, prio: 3 }; }
      }
      if (phase === 'countdown') {
        const s = t - cdStart, steps = ['3', '2', '1', 'go!'], i = Math.floor((s - 800) / 700);
        if (s >= 800 && i < 4) {
          num = steps[i];
          const was = Math.floor((s - (dt || 66) - 800) / 700);
          if (was !== i) speak = num.replace('!', '');
        }
        if (i >= 4) { phase = 'count'; if (!ex.stand && !ex.warm) tracker = window.makePoseTracker({ id, target: 9999 }); msg = { text: ex.go, at: t, prio: 1 }; speak = null; }
      } else if (phase === 'count') {
        const raw = tracker.update(kp || blank(), dt, aspect), out = { ...raw, count: raw.count - base }; lastOut = raw;
        level = out.level != null ? out.level : null;
        const c = check(true);
        good = c.ok ? out.goodForm : !c.form;
        if (ex.hold) {                                 // plank: the counter adds seconds only while you hold it straight
          const before = count; count = out.count;
          if (!c.ok) say(c.text, 1);
          else if (!out.goodForm) say(window.PoseCam.say(out.message) || 'keep your body straight', 1);
          else say(count >= 45 ? 'amazing! keep going if you can' : 'hold it! keep your body straight', 0);
          if (count > before && count % 5 === 0) speak = count === 45 ? '45 seconds! amazing' : String(count);
        } else if (out.count > count) {                       // a rep!
          count = out.count; deep = false; peak = 0; low = 999; if (tip === ex.partial) tip = null;   // a form tip (chest up…) still shows after the rep
          msg = { text: `${count}! ${count % 5 === 0 ? 'amazing!' : ex.rep || 'nice rep!'}`, at: t, prio: 2 };
          if (lastOut && lastOut.message === 'pose.kneeRep') msg.text = `${count}! 2 knee push ups = 1 rep`;
          speak = String(count);
        } else if (out.message === 'pose.kneeHalf') {
          say('knee push up! one more = 1 rep', 2);
        } else if (!c.ok) {
          if (c.form) { tip = c.text; tipUntil = t + 2500; }   // form tips stay up long enough to read (the bottom of a rep is quick)
          say(c.text, 1);
        } else {
          // did you come all the way up? (went low, came up part way, then went down again: that rep won't count)
          const e = c.angle;
          if (e != null) {
            if (e < ex.deep) deep = true;
            if (deep && lastElbow != null && e > lastElbow) peak = Math.max(peak, e);
            if (deep && peak > ex.deep + 10 && peak < ex.top && e < peak - 15) { tip = ex.partial; tipUntil = t + 2500; peak = 0; }
            // a small one: started the rep, never got deep enough, went back → tell them what a full one is
            // (the counter only notices once you're past half way; this catches the little ones too)
            low = Math.min(low, e);
            if (e > ex.top) { if (!deep && low < ex.top - 15 && low > ex.deep) { tip = ex.shallow; tipUntil = t + 2500; } low = 999; deep = false; }
            lastElbow = e;
          }
          // the counter's own tips ("go a little lower!") come for one frame only: keep them up too
          if (out.message && out.message.startsWith('pose.tip') && !(tip === ex.partial && t < tipUntil)) {
            // squats: the counter reads a folded-over back as "not standing" → that's really "chest up"
            tip = ex.stand && out.message === 'pose.tip.stand' && c.angle != null && c.angle < 150 ? 'keep your chest up' : window.PoseCam.say(out.message, out.messageVars);
            tipUntil = t + 2500;
          }
          if (tip && t < tipUntil) say(tip, 1);
          else {
            const m = (ex.words && ex.words[out.message]) || window.PoseCam.say(out.message, out.messageVars);
            if (m && out.message !== 'pose.lineUp' && out.message !== 'pose.frameWhole') say(m, out.message.startsWith('pose.tip') ? 1 : 0);
          }
        }
      }
      // say setup / form tips out loud when they change (the phone is on the floor: you can't read it)
      if (!speak && msg.text !== prevText && msg.prio >= 1 && !/^\d/.test(msg.text)) speak = msg.text;
      // test readout (turn on by tapping the screen 3 times): what capi measures right now
      const L2 = envNow && envNow.light;
      const dbg = `${envNow ? Math.round(envNow.fps) : '?'}/s · light ${L2 ? Math.round(L2.mean) : '?'}${L2 ? ` (middle ${Math.round(L2.center)} edge ${Math.round(L2.edge)})` : ''}`
        + (lastOut ? ` · ${ex.joint || 'reading'} ${lastOut.level != null ? Math.round(lastOut.level) : '-'}${ex.deep ? '/' + ex.deep : ''} · ${lastOut.message || ''}` : '') + ` · ${phase}`;
      return { phase, text: msg.text, good, count, num, speak, dbg };
    }
    return { frame };
  }
  window.makeCoach = makeCoach;
})();
