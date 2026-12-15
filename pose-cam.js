// ===== real exercise tracking: the phone's camera → MediaPipe body tracking (on the phone, nothing is uploaded)
// → the app's rep counter (pose-counter.js). Used by the push-up camera screen.
//
// PoseCam.start({ video, canvas, exercise, onUpdate, onState }) → returns stop()
//   onState('loading' | 'ready' | 'nocam' | 'error', detail)
//   onUpdate(result, keypoints)   result = { count, goodForm, message, visible, done } from the rep counter
(function () {
  // what Capi says (the counter gives keys; lowercase, short, friendly)
  const SAY = {
    'pose.tip.stand': 'stand up tall to start',
    'pose.tip.squats.shallow': 'go a little lower!',
    'pose.tip.squats.standTall': 'stand all the way up',
    'pose.tip.pushups.shallow': 'lower your chest closer to the floor',
    'pose.tip.pushups.position': 'get into a push up position',
    'pose.tip.pushups.bodyline': 'keep a straight line, no sagging',
    'pose.tip.lunges.shallow': 'drop into a deeper lunge',
    'pose.tip.highknees.raise': 'drive your knees higher',
    'pose.tip.plank.sag': "don't let your hips sag",
    'pose.tip.plank.position': 'get into a plank position',
    'pose.tip.plank.lift': 'lift your body off the floor',
    'pose.tip.boxing.go': 'punch! fists back up between punches',
    'pose.tip.boxing.snap': 'snap it out faster, like a real punch',
    'pose.tip.boxing.level': 'punch straight out at shoulder height',
    'pose.tip.boxing.side': 'fists up by your face so capi can see your arms',
    'pose.tip.plank.knees': 'knees off the floor, legs straight',
    'pose.tip.pushups.lockout': 'push all the way up, straight arms',
    'pose.tip.jumpsquats.squatFirst': 'squat down first, then jump',
    'pose.tip.jumpsquats.jump': 'jump! both feet off the floor',
    'pose.tip.burpees.position': 'stand up to start',
    'pose.tip.burpees.keepMoving': 'too slow! stand up and start a new one',
    'pose.tip.burpees.jump': 'finish with a jump, arms up high!',
    'pose.burpee.kickBack': 'kick your feet back',
    'pose.burpee.feetIn': 'now feet back in',
    'pose.burpee.standJump': 'stand up and jump!',
    'pose.tip.situps.shallow': 'sit all the way up!',
    'pose.tip.situps.position': 'lie on your back, knees bent',
    'pose.tip.jacks.arms': 'get your arms all the way up',
    'pose.tip.jacks.feet': 'jump your feet out wider',
    'pose.stepback': 'step back so capi can see you',
    'pose.done': 'done! amazing work',
    'pose.pushUp': 'push back up!',
    'pose.keepGoing': 'nice, keep going',
    'pose.goodDepth': 'good depth, now up!',
    'pose.lastAmazing': 'last one, amazing!',
    'pose.kneeHalf': 'knee push up! one more = 1 rep',
    'pose.kneeRep': '2 knee push ups = 1 rep!',
    'pose.niceRep': 'nice rep!',
    'pose.wontCount': "capi won't count those. one clean, full rep!",
    'pose.holding': 'hold it… {n}s',
    'pose.kneesUp': 'knees up!',
    'pose.lastOne': 'last one!',
    'pose.niceShort': 'nice!',
    'pose.jump': 'jump!',
    'pose.frameWhole': 'get your whole body in the camera',
    'pose.lineUp': 'hold still, lining you up…',
    'light.dark': "it's too dark for capi. turn on a light",
    'light.backlit': 'too much light behind you. turn so the window is behind the phone',
    'pose.tooFar': 'come a little closer to the phone',
  };
  const say = (key, vars) => (SAY[key] || '').replace(/\{(\w+)\}/g, (_, k) => (vars && vars[k] != null ? vars[k] : ''));

  // MediaPipe gives 33 body points; the counter uses the 17 MoveNet/COCO ones, in this order
  const MP_TO_COCO = [0, 2, 5, 7, 8, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];
  const toCoco = (lm) => MP_TO_COCO.map((i) => ({ x: lm[i].x, y: lm[i].y, score: lm[i].visibility ?? 1 }));
  // a body point that blinks out for a frame or two (a hand passing in front, a blurry frame) shouldn't cancel a rep:
  // its confidence fades over ~4 frames instead of dropping at once. A point that's really gone still drops out.
  const steady = (kp, prev) => prev ? kp.map((p, i) => ({ ...p, score: Math.max(p.score, prev[i].score * 0.75) })) : kp;
  // bones to draw (COCO indices)
  const BONES = [[5, 6], [5, 7], [7, 9], [6, 8], [8, 10], [5, 11], [6, 12], [11, 12], [11, 13], [13, 15], [12, 14], [14, 16]];

  let landmarker = null, loading = null, ts = 0;
  // give up on a step that never finishes (some iPhones hang instead of failing)
  const within = (ms, p, what) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error(what + ' took too long')), ms))]);
  function loadModel() {
    if (landmarker) return Promise.resolve(landmarker);
    if (loading) return loading;
    // the tracker's files: from the app's own folder (vendor/, not in git: it's 20MB) or, if they're not there, from the web
    const local = new URL('vendor/mediapipe/', location.href).href, CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/',
      MODEL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task';
    const pick = () => fetch(local + 'pose_landmarker_lite.task', { method: 'HEAD' }).then((r) => r.ok && !(r.headers.get('content-type') || '').includes('text/html')).catch(() => false);
    loading = pick().then(async (here) => {
      const base = here ? local : CDN;
      const { FilesetResolver, PoseLandmarker } = await within(20000, import(base + 'vision_bundle.mjs'), 'tracker code');
      const files = await within(20000, FilesetResolver.forVisionTasks(base + 'wasm'), 'tracker files');
      const make = (delegate) => PoseLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: here ? local + 'pose_landmarker_lite.task' : MODEL, delegate },
        runningMode: 'VIDEO', numPoses: 1, minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5, minTrackingConfidence: 0.5,
      });
      try { landmarker = await within(15000, make('GPU'), 'gpu'); } catch (e) { landmarker = await within(30000, make('CPU'), 'cpu'); }   // no / stuck GPU in the web view: the slower CPU way
      return landmarker;
    });
    loading.catch(() => { loading = null; });
    return loading;
  }

  // draw the skeleton over the video, lined up with how the video is shown (object-fit: cover or contain, mirrored for the front camera)
  function draw(canvas, video, kp, mirror, good) {
    const r = canvas.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
    if (canvas.width !== Math.round(r.width * dpr)) { canvas.width = Math.round(r.width * dpr); canvas.height = Math.round(r.height * dpr); }
    const c = canvas.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, r.width, r.height);
    if (!kp) return;
    const vw = video.videoWidth || 1, vh = video.videoHeight || 1, s = (getComputedStyle(video).objectFit === 'cover' ? Math.max : Math.min)(r.width / vw, r.height / vh), ox = (r.width - vw * s) / 2, oy = (r.height - vh * s) / 2;
    const P = (p) => [mirror ? r.width - (ox + p.x * vw * s) : ox + p.x * vw * s, oy + p.y * vh * s];
    const col = good ? '#3DD8D4' : '#FFB347';   // the design's turquoise; orange while the form is off
    c.lineCap = 'round'; c.lineWidth = 5; c.strokeStyle = col;
    BONES.forEach(([a, b]) => { if (kp[a].score < .3 || kp[b].score < .3) return; const [x1, y1] = P(kp[a]), [x2, y2] = P(kp[b]); c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke(); });
    kp.forEach((p, i) => { if ((i > 0 && i < 5) || p.score < .3) return; const [x, y] = P(p); c.beginPath(); c.arc(x, y, 7, 0, 7); c.fillStyle = col; c.fill(); });
  }

  // analyze(keypoints, dtMs, aspect) → { good, … }: a coach that takes over from the plain counter (push ups use pushup-coach.js)
  function start({ video, canvas, exercise = 'pushups', target = 999, facing = 'user', analyze, onUpdate, onState }) {
    let stopped = false, stream = null, raf = 0, last = 0, prevKp = null, errs = 0;
    // what the camera sees besides you: how bright it is (to warn about dark rooms / a window behind you) and how
    // many checks a second this phone manages (shown in the test readout)
    const env = { light: null, fps: 15 }; let lightAt = -1e9; const lc = document.createElement('canvas'); lc.width = 32; lc.height = 24;
    const measureLight = () => {
      try {
        const x = lc.getContext('2d', { willReadFrequently: true }); x.drawImage(video, 0, 0, 32, 24);
        const d = x.getImageData(0, 0, 32, 24).data; let all = 0, mid = 0, nm = 0, edge = 0, ne = 0;
        for (let i = 0, p = 0; i < d.length; i += 4, p++) {
          const l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2], cx = p % 32, cy = (p / 32) | 0;
          all += l; if (cx >= 8 && cx < 24 && cy >= 6 && cy < 18) { mid += l; nm++; } else { edge += l; ne++; }
        }
        env.light = { mean: all / (32 * 24), center: mid / nm, edge: edge / ne };
      } catch (e) {}
    };
    const tracker = analyze ? null : window.makePoseTracker({ id: exercise, target });
    const stop = () => { stopped = true; cancelAnimationFrame(raf); stream?.getTracks().forEach((t) => t.stop()); if (video) video.srcObject = null; };
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) { onState?.('nocam', 'no camera here (needs a secure https link)'); return; }
      onState?.('loading');
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: facing, width: { ideal: 640 }, height: { ideal: 480 }, aspectRatio: { ideal: 4 / 3 } } });
      } catch (e) { if (!stopped) onState?.('nocam', e.name === 'NotAllowedError' ? 'camera not allowed' : 'no camera'); return; }
      if (stopped) { stream.getTracks().forEach((t) => t.stop()); return; }
      video.srcObject = stream; video.muted = true; video.playsInline = true; video.setAttribute('playsinline', '');
      try { await within(4000, video.play(), 'video'); } catch (e) {}
      onState?.('stream');                                               // you can see yourself now; the tracker is still loading
      let lm;
      try { lm = await loadModel(); } catch (e) { if (!stopped) onState?.('error', 'body tracking could not load (' + (e && e.message || e) + ')'); return; }
      if (stopped) return;
      const mirror = (stream.getVideoTracks()[0]?.getSettings?.().facingMode || facing) !== 'environment';
      video.classList.toggle('mirror', mirror);
      onState?.('ready');
      const tick = (now) => {
        if (stopped) return;
        raf = requestAnimationFrame(tick);
        if (video.readyState < 2 || !video.videoWidth || now - last < 66) return;            // ~15 checks a second is plenty for counting reps
        const dt = last ? now - last : 66; last = now;
        env.fps = env.fps * 0.9 + (1000 / Math.max(16, dt)) * 0.1;
        if (now - lightAt > 500) { lightAt = now; measureLight(); }
        let kp = null;
        // the tracker needs ever-increasing times, for as long as the page is open (it's shared between visits)
        ts = Math.max(ts + 1, Math.round(now));
        try { const res = lm.detectForVideo(video, ts); if (res.landmarks?.[0]) kp = steady(toCoco(res.landmarks[0]), prevKp); }
        catch (e) {                                                      // keeps failing? say why instead of sitting there silently
          window.__poseErr = String(e && e.message || e);
          if (++errs === 20) onState?.('error', 'body tracking stopped (' + window.__poseErr.slice(0, 60) + ')');
          return;
        }
        prevKp = kp;
        const out = analyze ? analyze(kp, dt, video.videoWidth / video.videoHeight, env) : tracker.update(kp || MP_TO_COCO.map(() => ({ x: 0, y: 0, score: 0 })), dt, video.videoWidth / video.videoHeight);
        draw(canvas, video, kp, mirror, analyze ? out.good : out.goodForm);
        window.__pose = { kp, out, n: (window.__pose?.n || 0) + 1 };   // (for testing)
        onUpdate?.(out, kp);
      };
      raf = requestAnimationFrame(tick);
    })();
    return stop;
  }

  window.PoseCam = { start, say, loadModel };
})();
