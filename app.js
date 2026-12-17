// Health Scroll Food — prototype (2026-12-15). Everything is saved on this phone (localStorage), metric units.
// Built from the 72 answers in ../QA_2026-12-14.md. Under-18s get healthy-habit goals only: never a calorie cut.
'use strict';

// ── auto-update (2026-12-16): if a newer version is online, reload once to get it (no more stuck old copies) ──
const BUILD = 'h8';
fetch('version.txt?' + Date.now(), { cache: 'no-store' }).then((r) => r.ok ? r.text() : '').then((v) => {
  v = v.trim(); const q = new URLSearchParams(location.search);
  if (v && v !== BUILD && q.get('v') !== v) { q.set('v', v); location.replace(location.pathname + '?' + q); }
}).catch(() => {});
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const KEY = 'hsf-v1';
const fresh = () => ({ onboarded: false, profile: null, coins: 0, xp: 0, streak: 0, best: 0, stage: 0, goodRun: 0, freezeWeek: '', lastDay: null,
  days: {}, owned: ['default'], outfit: null, codes: [], badges: [], boxes: 0, plan: null, shopTicks: {}, favs: {}, stepGoal: 7000, stepWeeks: 0,
  weights: [], settings: { sound: true, remind: false }, offset: 0, stats: { fv: 0, protDays: 0, waterDays: 0, workouts: 0, reps: 0, planned: 0, perfects: 0, rainbow: false, early: false } });
let S = (() => { try { return { ...fresh(), ...JSON.parse(localStorage.getItem(KEY)) }; } catch (e) { return fresh(); } })();
let demoMode = new URLSearchParams(location.search).has('screen');   // design screens: never save over your real data
const save = () => { if (demoMode) return; try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { toast('your phone is out of space for photos'); } };
const now = () => new Date(Date.now() + S.offset * 864e5);
const keyOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const todayKey = () => keyOf(now());
const addDays = (k, n) => { const d = new Date(k + 'T12:00'); d.setDate(d.getDate() + n); return keyOf(d); };
const day = (k = todayKey()) => (S.days[k] ||= { meals: [], water: 0, steps: 0, ex: [], quests: [], perfect: false, good: false, bonus: {} });
const r0 = (n) => Math.round(n), r1 = (n) => Math.round(n * 10) / 10;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const minor = () => S.profile && S.profile.age < 18;

// ── sounds (effects only, no music) ──
let ac;
function sfx(kind) {
  if (!S.settings.sound) return;
  try {
    ac ||= new (window.AudioContext || window.webkitAudioContext)();
    const notes = { tap: [[660, .05]], coin: [[988, .07], [1319, .12]], good: [[523, .08], [659, .08], [784, .14]], level: [[523, .1], [659, .1], [784, .1], [1047, .25]], bad: [[330, .12], [262, .18]], pop: [[880, .05]] }[kind] || [[600, .05]];
    let t = ac.currentTime;
    for (const [f, d] of notes) { const o = ac.createOscillator(), g = ac.createGain(); o.type = 'triangle'; o.frequency.value = f; g.gain.setValueAtTime(.18, t); g.gain.exponentialRampToValueAtTime(.001, t + d + .05); o.connect(g).connect(ac.destination); o.start(t); o.stop(t + d + .06); t += d; }
  } catch (e) {}
}
let toastT;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 2400); }
function confetti(n = 60) {
  const cols = ['#F5C443', '#30A46C', '#E5484D', '#4A90E2', '#8E4EC6', '#fff'];
  for (let i = 0; i < n; i++) { const c = document.createElement('i'); c.className = 'confetti'; c.style.left = Math.random() * 100 + '%'; c.style.top = -20 - Math.random() * 80 + 'px';
    c.style.background = cols[i % cols.length]; c.style.animationDelay = Math.random() * .5 + 's'; c.style.animationDuration = 1.2 + Math.random() * .9 + 's'; $('#app').appendChild(c); setTimeout(() => c.remove(), 2800); }
}
// coins fly from a spot into the coin counter
function coinFly(from, n = 6) {
  const app = $('#app').getBoundingClientRect(), to = ($('.pill.coins') || $('#tabs')).getBoundingClientRect();
  const f = from ? from.getBoundingClientRect() : { left: app.width / 2, top: app.height / 2, width: 0, height: 0 };
  for (let i = 0; i < n; i++) {
    const c = document.createElement('img'); c.src = 'img/ic/coin.webp'; c.className = 'coin-fly';
    c.style.left = f.left - app.left + f.width / 2 + (Math.random() - .5) * 60 + 'px'; c.style.top = f.top - app.top + f.height / 2 + (Math.random() - .5) * 40 + 'px';
    $('#app').appendChild(c);
    setTimeout(() => { c.style.transform = `translate(${to.left - app.left - parseFloat(c.style.left) + 10}px, ${to.top - app.top - parseFloat(c.style.top)}px) scale(.6)`; c.style.opacity = '.2'; }, 40 + i * 70);
    setTimeout(() => { c.remove(); if (i === n - 1) sfx('coin'); }, 950 + i * 70);
  }
}
// points: coins to spend + XP for levels. Levels unlock outfits, bigger deals and a cutscene.
const levelOf = (xp) => 1 + Math.floor(Math.sqrt(xp / 150));
const xpFor = (lv) => 150 * (lv - 1) ** 2;
function earn(n, why, from) {
  if (n <= 0) return;
  const before = levelOf(S.xp);
  S.coins += n; S.xp += n; save();
  setTimeout(() => { const c = $('.pill.coins'); if (c) c.innerHTML = `<img src="img/ic/coin.webp?v=ic3" alt="">${S.coins.toLocaleString()}`; const l = $$('.top .pill')[2]; if (l) l.innerHTML = `${emo('⭐')} lv ${levelOf(S.xp)}`; }, 900);
  coinFly(from, Math.min(10, 3 + Math.floor(n / 15)));
  if (why) toast(`+${n} coins · ${why}`);
  const after = levelOf(S.xp);
  if (after > before) setTimeout(() => levelUp(after), 1100);
}

// ── your targets: from age, height, weight, sex, activity, goal (official guidelines) ──
// Mifflin–St Jeor for energy; protein g/kg by goal; fat 30% of energy; carbs fill the rest; fibre 25–30 g;
// added sugar under 30 g (UK, age 11+); water ~35 ml/kg (teens 7–9 cups) + 2 on exercise days; 5 fruit & veg.
function targets(k = todayKey()) {
  const P = S.profile; if (!P) return null;
  const d = day(k), sexAdj = P.sex === 'boy' ? 5 : P.sex === 'girl' ? -161 : -78;
  const bmr = 10 * P.w + 6.25 * P.h - 5 * P.age + sexAdj;
  const tdee = bmr * [1.2, 1.375, 1.55, 1.725][P.act ?? 1];
  let kcal = tdee;
  if (P.age >= 18 && P.goal === 'lose') kcal = Math.max(P.sex === 'girl' ? 1200 : 1500, tdee * .85);
  if (P.goal === 'gain' || P.goal === 'muscle') kcal = tdee * (P.age >= 18 ? 1.1 : 1.05);
  const burned = d.ex.reduce((a, e) => a + e.kcal, 0);
  kcal += burned;                                                       // exercise days: refuel (more protein + carbs)
  const pPerKg = P.goal === 'muscle' || P.athlete ? 1.6 : P.goal === 'lose' ? 1.4 : P.age < 18 ? 1.0 : 1.0;
  const p = P.w * pPerKg + burned / 400 * 5, f = kcal * .3 / 9, c = (kcal - p * 4 - f * 9) / 4;
  const water = (P.age < 18 ? (P.age < 14 ? 7 : 8) : Math.min(12, Math.max(8, Math.round(P.w * 35 / 250)))) + (d.ex.length ? 2 : 0);
  return { kcal: r0(kcal), p: r0(p), c: r0(c), f: r0(f), fib: P.age < 16 ? 25 : 30, sug: 30, fv: 5, water, steps: S.stepGoal, exMins: P.age < 18 ? 60 : 30, burned: r0(burned) };
}
function totals(d) {
  const t = { kcal: 0, p: 0, c: 0, f: 0, fib: 0, sug: 0, salt: 0, fv: 0 };
  for (const m of d.meals) for (const k in t) t[k] += m[k] || 0;
  return t;
}
const inRange = (v, goal, lo = .85, hi = 1.2) => v >= goal * lo && v <= goal * hi;
const frac = (v, goal) => Math.max(0, Math.min(1, v / goal));
// the "good amounts" checklist for one day
function checklist(k = todayKey()) {
  const d = day(k), T = targets(k), t = totals(d);
  const exMins = d.ex.reduce((a, e) => a + e.mins, 0);
  const rng = (v, g) => (inRange(v, g) ? 1 : v > g * 1.2 ? Math.max(.3, 1 - (v / g - 1.2)) : frac(v, g * .85));
  const items = [
    ['p', '🍗', 'protein', `${r0(t.p)} / ${T.p} g`, rng(t.p, T.p)],
    ['c', '🍚', 'carbs', `${r0(t.c)} / ${T.c} g`, rng(t.c, T.c)],
    ['f', '🥑', 'fats', `${r0(t.f)} / ${T.f} g`, rng(t.f, T.f)],
    ['kcal', '⚡', minor() ? 'energy (eat enough!)' : 'calories', `${r0(t.kcal)} / ${T.kcal}`, rng(t.kcal, T.kcal)],
    ['fib', '🌾', 'fibre', `${r1(t.fib)} / ${T.fib} g`, frac(t.fib, T.fib)],
    ['sug', '🍬', 'sugar (keep low)', `${r0(t.sug)} / max ${T.sug} g`, t.sug <= T.sug ? 1 : Math.max(0, 1 - (t.sug - T.sug) / T.sug)],
    ['fv', '🥦', 'fruit & veg', `${r1(t.fv)} / ${T.fv}`, frac(t.fv, T.fv)],
    ['water', '💧', 'water', `${d.water} / ${T.water} cups`, frac(d.water, T.water)],
    ['ex', '🏃', 'exercise', `${exMins} / ${T.exMins} min`, frac(exMins, T.exMins)],
    ['steps', '👟', 'steps', `${d.steps.toLocaleString()} / ${T.steps.toLocaleString()}`, frac(d.steps, T.steps)],
    ['meals', '🍽️', 'meals logged', `${d.meals.filter((m) => m.slot !== 'snack').length} / 3`, frac(d.meals.filter((m) => m.slot !== 'snack').length, 3)],
  ];
  const score = r0(items.reduce((a, i) => a + i[4], 0) / items.length * 100);
  const ok = (id) => items.find((i) => i[0] === id)[4] >= .99;
  // a GOOD day (Q13): macros in range + water goal + exercise done + every meal logged
  const good = ok('p') && ok('c') && ok('f') && ok('water') && (ok('ex') || exMins >= 20) && ok('meals');
  const perfect = items.every((i) => i[4] >= .99);
  return { items, score, good, perfect, T, t, d };
}
// a meal's health score out of 100: protein + fibre up, sugar + salt down, fruit & veg bonus, fits your day
function scoreMeal(m, before, T) {
  let s = 45;
  s += Math.min(18, m.p * .7);
  s += Math.min(12, m.fib * 1.6);
  s += Math.min(15, m.fv * 6);
  s -= Math.min(22, Math.max(0, m.sug - 6) * .8);
  s -= Math.min(10, Math.max(0, m.salt - .8) * 6);
  if (m.kcal > T.kcal * .55) s -= 8;                                   // one giant meal
  if (before.p < T.p * .5 && m.p >= 15) s += 6;                        // you were low on protein: this helps
  if (before.fv < 2 && m.fv >= 1) s += 4;
  if (m.items.length && m.items.every((i) => i.cat === 'drink' && i.kcal < 5)) s = 60;
  return Math.max(5, Math.min(100, r0(s)));
}
function mealTip(m, score) {
  if (score >= 85) return ['amazing plate! capi is so proud 🎉', 'party'];
  if (m.fv < 1) return ['nice! add some fruit or veg next time for a bonus 🥦', 'cheer'];
  if (m.sug > 25) return ['treats are fine! a glass of water with it helps 💧', 'cheer'];
  if (m.p < 10) return ['good one! a bit of protein (egg, yoghurt, beans) makes it stronger 💪', 'cheer'];
  if (m.fib < 3) return ['tasty! wholegrains or beans add fibre for a bonus 🌾', 'cheer'];
  return ['good choice! keep going 💚', 'cheer'];
}
const capiImg = () => `img/${S.outfit || ['default', 'runner', 'bodybuilder'][S.stage] || 'default'}.webp`;
const STAGES = ['baby capi', 'sporty capi', 'champion capi'];

// ── a new day: streaks (1 free freeze a week), Capi gets fitter on good days and loses a stage on bad ones ──
const weekOf = (k) => { const d = new Date(k + 'T12:00'); const j = new Date(d.getFullYear(), 0, 1); return d.getFullYear() + '-' + Math.ceil(((d - j) / 864e5 + j.getDay() + 1) / 7); };
function rollover() {
  const tk = todayKey();
  if (!S.lastDay) { S.lastDay = tk; save(); return; }
  const notes = [];
  for (let k = S.lastDay; k < tk; k = addDays(k, 1)) {
    const c = checklist(k);
    if (c.good) {
      S.streak++; S.goodRun++; S.best = Math.max(S.best, S.streak);
      const want = S.goodRun >= 14 ? 2 : S.goodRun >= 5 ? 1 : 0;
      if (want > S.stage) { S.stage = want; notes.push(`capi got fitter: ${STAGES[S.stage]}! 💪`); }
      const T = c.T, t = c.t;
      if (inRange(t.p, T.p)) S.stats.protDays++;
      if (c.d.water >= T.water) S.stats.waterDays++;
      // steps goal grows slowly: +500 each week you hit it
    } else if (S.freezeWeek !== weekOf(k) && S.streak > 0) {
      S.freezeWeek = weekOf(k); notes.push('🧊 a streak freeze saved your streak (1 a week)');
    } else {
      if (S.streak > 0) notes.push('your streak ended. start a new one today! 🔥');
      if (S.stage > 0) { S.stage--; notes.push(`capi lost a stage (now ${STAGES[S.stage]}). eat well to get it back!`); }
      S.streak = 0; S.goodRun = 0;
    }
  }
  const lastWeek = weekOf(addDays(tk, -1));
  if (S.stepWeeks !== lastWeek) {
    let hit = 0; for (let i = 1; i <= 7; i++) if ((S.days[addDays(tk, -i)]?.steps || 0) >= S.stepGoal) hit++;
    if (hit >= 4) { S.stepGoal += 500; notes.push(`👟 new steps goal: ${S.stepGoal.toLocaleString()}`); }
    S.stepWeeks = lastWeek;
  }
  S.lastDay = tk; save();
  if (notes.length) setTimeout(() => notes.forEach((n, i) => setTimeout(() => toast(n), i * 2600)), 800);
}

// after anything is logged: quests, good/perfect day, badges
function afterLog(from) {
  const k = todayKey(), d = day(k), c = checklist(k);
  for (const q of todaysQuests()) if (!d.quests.includes(q[0]) && q[3](d, c.T)) { d.quests.push(q[0]); setTimeout(() => { earn(30, `quest done: ${q[2]}`, from); sfx('good'); }, 900); }
  d.bonus ||= {};
  if (!d.bonus.water && d.water >= c.T.water) { d.bonus.water = 1; setTimeout(() => earn(20, 'water goal 💧', from), 1300); }
  if (!d.bonus.p && inRange(c.t.p, c.T.p)) { d.bonus.p = 1; setTimeout(() => earn(20, 'protein in range 💪', from), 1500); }
  if (!d.good && c.good) { d.good = true; setTimeout(() => { earn(50, 'good day! streak safe 🔥', from); }, 1800); }
  if (!d.perfect && c.perfect) { d.perfect = true; S.stats.perfects++; S.boxes++; setTimeout(() => { sfx('level'); confetti(40); toast('💯 Perfect day! +100 coins + a mystery box'); earn(100, null, from); }, 2300); }
  const fvNames = new Set(d.meals.flatMap((m) => m.items.filter((i) => i.fv > 0).map((i) => i.name)));
  if (fvNames.size >= 5) S.stats.rainbow = true;
  save(); checkBadges();
}
function checkBadges() {
  for (const [id, em, name, , test] of BADGES) if (!S.badges.includes(id) && test({ ...S.stats, best: S.best })) {
    S.badges.push(id); save(); setTimeout(() => { sfx('level'); toast(`${em} new badge: ${name}!`); }, 2800);
  }
}
function todaysQuests() {   // 3 a day, the same all day
  const k = todayKey(); let h = 0; for (const ch of k) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const pool = [...QUESTS], out = [];
  while (out.length < 3) { h = (h * 1103515245 + 12345) >>> 0; out.push(pool.splice(h % pool.length, 1)[0]); }
  return out;
}

// ── screens ──
let tab = 'home';
function show(t = tab) {
  tab = t; const v = $('#view'); v.classList.toggle('full', !S.onboarded); $('#tabs').hidden = !S.onboarded;
  $$('#tabs [data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === t));
  if (!S.onboarded) return onboard();
  ({ home, log: logTab, rewards, plans })[t]();
  v.scrollTop = 0;
}
const topBar = () => `<div class="top"><span class="pill">🔥 ${S.streak}</span><span class="pill coins"><img src="img/ic/coin.webp?v=ic3" alt="">${S.coins.toLocaleString()}</span>
  <span class="pill">⭐ lv ${levelOf(S.xp)}</span><button class="adm" onclick="admin()">admin</button><button class="gear" aria-label="settings" onclick="settings()">⚙️</button></div>`;
function ring(fr, size, stroke, col, track = 'rgba(255,255,255,.25)') {
  const r = (size - stroke) / 2, C = 2 * Math.PI * r;
  return `<svg viewBox="0 0 ${size} ${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${track}" stroke-width="${stroke}"/>
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${col}" stroke-width="${stroke}" stroke-linecap="round" stroke-dasharray="${C * Math.min(1, fr)} ${C}"/></svg>`;
}
function capiLine(c) {
  const h = now().getHours(), d = c.d;
  if (!d.meals.length && h < 11) return 'good morning! what are you having for breakfast? 🥣';
  if (c.perfect) return 'PERFECT day! you did everything 💯';
  if (c.good) return 'good day done! your streak is safe 🔥';
  if (h >= 19) return `streak saver: ${c.items.filter((i) => i[4] < .99 && ['p', 'c', 'f', 'water', 'ex', 'meals'].includes(i[0])).map((i) => i[2]).slice(0, 2).join(' + ') || 'one more thing'} to go tonight!`;
  if (d.water < 2) return "have you had some water yet? tap + 💧";
  const under = { p: c.t.p < c.T.p, c: c.t.c < c.T.c, f: c.t.f < c.T.f, kcal: c.t.kcal < c.T.kcal };
  const low = c.items.filter((i) => i[4] < .5 && i[0] !== 'sug' && under[i[0]] !== false)[0];
  return low ? `next up: ${low[2]} ${low[1]}` : "you're doing great! keep it up 💚";
}
function home() {
  const c = checklist(), T = c.T, t = c.t, d = c.d;
  const exMins = d.ex.reduce((a, e) => a + e.mins, 0);
  const mbar = (lbl, v, g, col) => `<div class="mb"><div class="mb-t"><span>${lbl}</span><b>${r0(v)}<small>/${g}g</small></b></div><div class="bar"><i style="width:${frac(v, g) * 100}%;background:${col}"></i></div></div>`;
  $('#view').innerHTML = `<div class="hhero">${topBar()}
      <div class="hero"><div class="ring">${ring(c.score / 100, 120, 12, c.score >= 80 ? '#F5C443' : '#fff')}<div class="mid"><b>${c.score}</b><span>today's score</span></div></div>
        <div class="capi"><img id="capi" src="${capiImg()}" alt="capi"><br><span class="stage">${STAGES[S.stage]}</span></div></div>
      <div class="bubble">${esc(capiLine(c))}</div></div>
    <div class="acts3"><button class="act a-food" onclick="addFood()"><span>📸</span>food</button><button class="act a-ex" onclick="camReps()"><span>💪</span>exercise</button><button class="act a-water" onclick="addCup(1,this);toast('+1 cup of water 💧');show()"><span>💧</span>+1 water</button></div>
    <div class="card eat"><div class="eat-top"><div><span class="mute">${minor() ? 'energy eaten' : 'calories eaten'}</span><div class="eat-n"><b>${r0(t.kcal).toLocaleString()}</b> / ${T.kcal.toLocaleString()}</div></div>
</div>
      <div class="bar big"><i style="width:${frac(t.kcal, T.kcal) * 100}%"></i></div>
      <div class="mbars">${mbar('protein', t.p, T.p, '#E86A5C')}${mbar('carbs', t.c, T.c, '#F5C443')}${mbar('fat', t.f, T.f, '#7AA6E8')}</div>
      <div class="eat-row"><span>💧 <b>${d.water}/${T.water}</b> cups</span><span>💪 <b>${exMins}/${T.exMins}</b> min</span></div></div>
    <div class="card"><h3>🍽️ today's food <span class="r">${d.meals.length} logged</span></h3>${mealCards(d)}</div>
    <div class="card"><h3>⚔️ daily quests <span class="r">+30 each</span></h3>${todaysQuests().map((q) => `<div class="quest${d.quests.includes(q[0]) ? ' done' : ''}"><span class="q-ic">${q[1]}</span>${q[2]}<span class="r">${d.quests.includes(q[0]) ? '✓' : '+30'}</span></div>`).join('')}</div>
`;
  $('#capi').onclick = () => { $('#capi').classList.remove('bounce'); void $('#capi').offsetWidth; $('#capi').classList.add('bounce'); sfx('pop'); };
}

// ── LOG tab: today's meals, water (type cups), exercise (pick + minutes, camera reps, steps), weight (adults) ──
function logTab() {
  const c = checklist(), d = c.d, T = c.T;
  const exMins = d.ex.reduce((a, e) => a + e.mins, 0);
  $('#view').innerHTML = `${topBar()}<h1>today</h1><p class="sub">${now().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
    <div class="card"><h3>🍽️ food <span class="r">${r0(c.t.kcal)} kcal</span></h3>${mealCards(d)}
      <button class="act a-food wide" onclick="addFood()"><span>📸</span>add food</button></div>
    <div class="card"><h3>💧 water <span class="r">${d.water} / ${T.water} cups</span></h3>
      <div class="cups">${Array.from({ length: Math.max(T.water, d.water) }, (_, i) => `<button class="cup${i < d.water ? ' full' : ''}" onclick="tapCup(${i})" aria-label="cup ${i + 1}">${i < d.water ? '💧' : ''}</button>`).join('')}</div>
      <p class="mute" style="margin:6px 0 0">tap a cup to fill it · 1 cup = 250 ml</p></div>
    <div class="card"><h3>💪 moving <span class="r">${exMins} / ${T.exMins} min</span></h3><div class="bar big"><i style="width:${Math.min(100, exMins / T.exMins * 100)}%"></i></div>${exCards(d)}
      <button class="act a-ex wide" onclick="camReps()"><span>💪</span>start exercise</button></div>
    <div class="card"><h3>👟 steps <span class="r">goal ${S.stepGoal.toLocaleString()}</span></h3>
      <div class="row"><input id="steps" type="number" inputmode="numeric" placeholder="steps today" value="${d.steps || ''}"><button class="btn small go" onclick="setSteps()">save</button><button class="btn small" onclick="syncHealth()">❤️ sync</button></div></div>
    <details class="card fold"><summary><h3>✅ all my good amounts <span class="r">${c.items.filter((i) => i[4] >= .99).length}/${c.items.length} ▾</span></h3></summary>
      ${c.items.map(([id, em, name, val, f]) => `<div class="check ${f >= .99 ? 'ok' : f >= .5 ? 'mid' : ''}"><span class="ic">${f >= .99 ? '✓' : em}</span><div style="flex:1">${name}<div class="bar"><i style="width:${f * 100}%"></i></div></div><span class="v">${val}</span></div>`).join('')}
      <p class="mute" style="margin:8px 0 0">${minor() ? "you're growing, so there's no calorie cutting here: just good amounts of everything 🌱" : 'ranges come from your age, height, weight and activity'}${T.burned ? ` · exercise added ${T.burned} kcal to refuel` : ''}</p></details>
    ${!minor() ? `<div class="card"><h3>⚖️ weight <span class="r">optional</span></h3><div class="row"><input id="wt" type="number" step="0.1" inputmode="decimal" placeholder="kg"><button class="btn small go" onclick="addWeight()">save</button></div></div>` : ''}`;
}
// food + exercise as big tappable cards (home + log)
function mealCards(d) {
  if (!d.meals.length) return '<p class="empty">nothing yet. snap your first meal!</p>';
  return `<div class="mcards">${d.meals.map((m, i) => { const col = m.score >= 70 ? '#30A46C' : m.score >= 45 ? '#E5A00D' : '#E5484D';
    return `<button class="mcard" onclick="viewMeal(${i})">${m.photo || m.pic ? `<img src="${m.photo || m.pic}" alt="">` : `<div class="mcard-em">${m.items[0]?.em || '🍽️'}</div>`}
      <span class="mscore" style="background:${col}">${m.score}</span><b>${m.slot}</b><small>${r0(m.kcal)} kcal</small></button>`; }).join('')}</div>`;
}
function exCards(d) {
  if (!d.ex.length) return '<p class="empty">no moves yet. let\'s go!</p>';
  return `<div class="ecards">${d.ex.map((e, i) => `<div class="ecard"><span class="em">${e.em}</span><div><b>${esc(e.name)}</b><small>${e.reps ? `${e.reps} reps · ` : ''}${e.secs ? `${e.secs}s · ` : ''}${e.mins} min · ${e.kcal} kcal${e.cam ? ' · ✓ capi' : ''}</small></div><button class="x" onclick="delEx(${i})" aria-label="remove">✕</button></div>`).join('')}</div>`;
}
function viewMeal(i) { const m = day().meals[i]; if (m) reveal(m, null, false, i); }
function tapCup(i) { const d = day(), v = i < d.water ? i : i + 1; const up = v > d.water; d.water = v; save(); sfx('pop'); if (up) afterLog(); show(); }
function delMeal(i) { const d = day(); d.meals.splice(i, 1); save(); show(); }
function delEx(i) { const d = day(); d.ex.splice(i, 1); save(); show(); }
function addCup(n = 1, from) { const d = day(); d.water = Math.max(0, d.water + n); save(); sfx('pop'); afterLog(from); show(); }
function setCups() { const v = Math.round(+$('#cups').value); if (!(v >= 0 && v <= 30)) return toast('type a number of cups (0–30)'); day().water = v; save(); sfx('pop'); afterLog($('#cups')); show(); toast(`${v} cups saved 💧`); }
function setSteps() { const v = Math.round(+$('#steps').value); if (!(v >= 0 && v <= 100000)) return toast('type your steps'); day().steps = v; save(); afterLog($('#steps')); show(); toast('steps saved 👟'); }
function syncHealth() { const d = day(); d.steps = Math.max(d.steps, Math.round(1500 + Math.random() * 7000)); save(); afterLog(); show(); toast('test: steps from Apple Health (the real app reads them)'); }
function addWeight() { const v = +$('#wt').value; if (!(v > 25 && v < 300)) return toast('type your weight in kg'); S.weights.push([todayKey(), v]); S.profile.w = v; save(); toast('weight saved ⚖️ targets updated'); show(); }

function sheet(html, cls = '') {
  const ov = document.createElement('div'); ov.className = 'ov ' + cls;
  ov.innerHTML = cls.includes('center') ? html : `<div class="sheet"><button class="close" aria-label="close">✕</button>${html}</div>`;
  ov.addEventListener('click', (e) => { if (e.target === ov || e.target.closest('.close')) close(); });
  const close = () => ov.remove();
  $('#layer').appendChild(ov); ov.close = close; return ov;
}
const closeAll = () => $$('#layer .ov').forEach((o) => o.remove());

// ── + add food: snap a photo, quick buttons, or type it ──
function addFood(pre) {
  const h = now().getHours();
  let slot = h < 11 ? 'breakfast' : h < 15 ? 'lunch' : h >= 17 && h < 22 ? 'dinner' : 'snack';
  const picked = pre ? [...pre] : [];
  let photo = null, cat = null, seen = false, heard = [], brainHits = [];
  const favs = Object.entries(S.favs).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([n]) => FOODS.find((f) => f.name === n)).filter(Boolean);
  const ov = sheet(`<h2>what did you eat?</h2>
    <label class="snap" for="cam"><span>📸</span><div>snap your meal<small>capi reads what's on your plate + double coins</small></div></label>
    <input id="cam" type="file" accept="image/*" capture="environment" hidden>
    <div id="pv"></div>
    <input id="q" placeholder="or type it: 2 eggs, toast and a glass of milk" autocomplete="off" enterkeyhint="done">
    <div id="brain"></div>
    <div class="row cats">${[['fruit', '🍎'], ['veg', '🥦'], ['meal', '🍝'], ['protein', '🍗'], ['snack', '🍫'], ['drink', '🥤'], ['fav', '⭐']].map(([c, e]) => `<button class="chip catb" data-c="${c}">${e} ${c === 'fav' ? 'my favs' : c}</button>`).join('')}</div>
    <div class="results" id="res" style="margin:10px 0"></div>
    <div class="card" style="margin-bottom:10px"><h3>🍽️ your plate</h3><div id="plate"></div><div class="mute" id="pm"></div></div>
    <div class="row" style="flex-wrap:wrap;margin-bottom:10px">${['breakfast', 'lunch', 'dinner', 'snack'].map((s) => `<button class="chip${s === slot ? ' on' : ''}" data-s="${s}">${s}</button>`).join('')}</div>
    <button class="btn go" id="logit">log it</button>`);
  const q = $('#q', ov), res = $('#res', ov);
  const sum = () => picked.reduce((a, f) => { for (const k of ['kcal', 'p', 'c', 'f', 'fib', 'sug', 'salt', 'fv']) a[k] += f[k]; return a; }, { kcal: 0, p: 0, c: 0, f: 0, fib: 0, sug: 0, salt: 0, fv: 0 });
  const draw = () => {
    $('#plate', ov).innerHTML = picked.length ? picked.map((f, i) => `<button class="chip" data-rm="${i}">${f.em} ${esc(f.name)}${f.grams ? ` <span class="x">${esc(f.serving.split(' · ')[0])}</span>` : ''} <span class="x">✕</span></button>`).join('') : '<p class="empty" style="padding:4px">tap foods to add them</p>';
    const s = sum(); $('#pm', ov).textContent = picked.length ? `${r0(s.kcal)} kcal · protein ${r1(s.p)} g · carbs ${r0(s.c)} g · fat ${r0(s.f)} g` : '';
    const term = q.value.trim().toLowerCase();
    // capi's food brain: the whole sentence, with amounts ("2 eggs and toast")
    const B = window.FoodBrain, bx = $('#brain', ov);
    heard = B?.ready && term ? B.parse(term) : [];
    const okH = heard.filter((h) => !h.unknown);
    bx.innerHTML = heard.length ? `<div class="heard"><div class="heard-t">capi understood</div>${heard.map((h) => h.unknown
      ? `<div class="hrow no"><span class="em">❓</span><div><b>${esc(h.text)}</b><small>not in capi's food list. try another word</small></div></div>`
      : `<div class="hrow"><span class="em">${h.item.em}</span><div><b>${esc(h.item.name)}</b><small>${esc(h.amount)} · ${h.grams} g</small></div><span class="k">${h.item.kcal}<small> kcal</small></span></div>`).join('')}
      ${okH.length ? `<button class="btn go small" data-heard="1">add ${okH.length > 1 ? `these ${okH.length}` : 'it'} to my plate</button>` : ''}</div>` : '';
    if (B?.ready && term && !cat) {
      const last = heard[heard.length - 1], st = last && !last.unknown ? last.item.name : last?.text;
      const found = B.search(st || term, 10);
      brainHits = found;
      res.innerHTML = found.map((f, i) => `<button class="chip" data-bh="${i}">${f.em} ${esc(f.name)} <span class="x">${esc(f.amount)}</span></button>`).join('') || `<p class="mute">no "${esc(term)}" yet. try a similar food</p>`;
      return;
    }
    const list = cat === 'fav' ? (favs.length ? favs : FOODS.slice(0, 8)) : FOODS.filter((f) => (cat ? f.cat === cat || (cat === 'snack' && f.cat === 'dairy') : true) && (!term || f.name.includes(term)));
    res.innerHTML = (cat || term ? list : seen ? [] : FOODS.filter((f) => ['banana', 'apple', 'egg', 'toast', 'sandwich', 'rice', 'chicken breast', 'salad', 'pasta', 'greek yoghurt'].includes(f.name))).slice(0, 18)
      .map((f) => `<button class="chip" data-add="${esc(f.name)}">${f.em} ${f.name} <span class="x">${f.serving}</span></button>`).join('') || (term ? `<p class="mute">no "${esc(term)}" in the list yet. try a similar food</p>` : '');
  };
  ov.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.add) { picked.push(FOODS.find((f) => f.name === b.dataset.add)); sfx('tap'); draw(); }
    if (b.dataset.rm) { picked.splice(+b.dataset.rm, 1); draw(); }
    if (b.dataset.heard) { addHeard(); }
    if (b.dataset.bh) { picked.push(brainHits[+b.dataset.bh].item); sfx('tap'); draw(); }
    if (b.dataset.c) { cat = cat === b.dataset.c ? null : b.dataset.c; $$('.catb', ov).forEach((x) => x.classList.toggle('on', x.dataset.c === cat)); draw(); }
    if (b.dataset.w) { addCup(1, b); toast('+1 cup of water 💧'); }
    if (b.dataset.s) { slot = b.dataset.s; $$('[data-s]', ov).forEach((x) => x.classList.toggle('on', x === b)); }
  });
  const addHeard = () => {
    const ok = heard.filter((h) => !h.unknown); if (!ok.length) return;
    picked.push(...ok.map((h) => h.item)); q.value = ''; sfx('good'); draw();
    toast(`added ${ok.length} food${ok.length > 1 ? 's' : ''} 🍽️`);
  };
  q.oninput = draw;
  q.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); addHeard(); } };
  window.FoodBrain?.load().then(() => { if (q.value.trim()) draw(); }).catch(() => {});
  $('#cam', ov).onchange = (e) => {
    const file = e.target.files[0]; if (!file) return;
    const img = new Image(); img.onload = async () => {
      const big = document.createElement('canvas'), bs = 768 / Math.max(img.width, img.height); big.width = img.width * bs; big.height = img.height * bs;
      big.getContext('2d').drawImage(img, 0, 0, big.width, big.height);
      const cv = document.createElement('canvas'), sc = 320 / Math.max(img.width, img.height); cv.width = img.width * sc; cv.height = img.height * sc;
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height); photo = cv.toDataURL('image/jpeg', .72);
      const pv = $('#pv', ov);
      pv.innerHTML = `<div class="scan"><img src="${photo}" alt="your meal"><div class="scan-line"></div><div class="scan-tag">capi is looking…</div></div>`;
      $('.snap', ov).classList.add('small');
      let found = [];
      try { found = window.FoodAI ? await window.FoodAI.read(big) : []; }
      catch (er) { pv.querySelector('.scan').classList.add('done'); pv.querySelector('.scan-tag').textContent = 'capi could not load the food reader (internet?) — tap your foods below'; return; }
      const sc0 = pv.querySelector('.scan'); sc0.classList.add('done');
      const top = found.filter((f, i) => i === 0 || f.sure > .18 || f.sim >= found[0].sim - .022).slice(0, 3);
      if (!top.length) { sc0.querySelector('.scan-tag').textContent = "capi can't see food there. try again closer, or tap it below"; sfx('bad'); return; }
      for (const f of top) { const F = FOODS.find((x) => x.name === f.name); if (F && !picked.includes(F)) picked.push(F); }
      sc0.querySelector('.scan-tag').innerHTML = `capi sees: <b>${top.map((f) => esc(f.name)).join(' + ')}</b>`;
      const alts = found.filter((f) => !top.includes(f)).slice(0, 3);
      pv.insertAdjacentHTML('beforeend', `<p class="mute" style="margin:6px 0 4px">not right? tap ✕ on the plate, or add: ${alts.map((f) => `<button class="chip" data-add="${esc(f.name)}">${FOODS.find((x) => x.name === f.name)?.em || ''} ${esc(f.name)}</button>`).join('')}</p>`);
      seen = true; sfx('good'); draw();
      $('#plate', ov).closest('.card').scrollIntoView({ behavior: 'smooth', block: 'center' });
      smartLook(big, top.map((f) => FOODS.find((x) => x.name === f.name)));
    }; img.src = URL.createObjectURL(file);
  };
  // capi's smart eyes: a closer look that names every food and how much (see food-ai.js)
  async function smartLook(big, quick) {
    const S2 = window.FoodAI?.smart, pv = $('#pv', ov); if (!S2?.can || !pv) return;
    if (!S2.on) {
      pv.insertAdjacentHTML('beforeend', `<button class="eyes-on" id="eyeson"><span>👀</span><div>turn on capi's smart eyes<small>sees every food on your plate and how much. downloads once (about 360 MB, use wifi)</small></div></button>`);
      $('#eyeson', ov).onclick = async (e) => {
        const b = e.currentTarget; b.disabled = true; b.querySelector('small').textContent = 'downloading… 0 MB';
        try { await S2.load((mb, all) => { b.querySelector('small').textContent = `downloading… ${Math.round(mb)} of about ${all} MB`; }); b.remove(); smartLook(big, quick); }
        catch (er) { b.querySelector('small').textContent = "couldn't turn on smart eyes on this phone. the normal reader still works"; }
      };
      return;
    }
    const tag = pv.querySelector('.scan-tag'), sc0 = pv.querySelector('.scan');
    sc0?.classList.remove('done'); if (tag) tag.textContent = 'capi is looking closer…';
    try {
      await window.FoodBrain.load();
      const said = await S2.describe(big), got = window.FoodBrain.find(said);
      sc0?.classList.add('done');
      if (!got.length) { if (tag) tag.innerHTML = `capi sees: <b>${esc(said.split('.').slice(0, 2).join('.'))}</b>`; return; }
      for (const q0 of quick) { const k = picked.indexOf(q0); if (k >= 0) picked.splice(k, 1); }   // the quick guess makes way
      picked.push(...got.map((g) => g.item));
      if (tag) tag.innerHTML = `capi sees: <b>${got.map((g) => esc(g.item.name)).join(' + ')}</b>`;
      pv.querySelector('.said')?.remove();
      pv.insertAdjacentHTML('beforeend', `<p class="said">"${esc(said)}"<br><small>wrong amount? type it above, e.g. "3 eggs"</small></p>`);
      sfx('good'); draw();
    } catch (er) { sc0?.classList.add('done'); if (tag) tag.textContent = 'capi could not look closer this time'; }
  }
  window.FoodAI?.load().catch(() => {});                                  // start fetching the reader while you pick
  $('#logit', ov).onclick = () => {
    if (!picked.length) return toast('add at least one food 🍽️');
    const d = day(), T = targets(), before = totals(d), s = sum();
    const meal = { slot, items: picked.map((f) => ({ name: f.name, em: f.em, cat: f.cat, fv: f.fv, kcal: f.kcal, ...(f.grams ? { grams: f.grams, serving: f.serving, p: f.p, c: f.c, f: f.f } : {}) })), ...s, photo, pic: picked.find((f) => f.pic)?.pic || null, at: Date.now(), planned: pre ? pre.planned : false };
    meal.score = scoreMeal(meal, before, T);
    d.meals.push(meal);
    for (const f of picked) S.favs[f.name] = (S.favs[f.name] || 0) + 1;
    S.stats.fv += s.fv; if (slot === 'breakfast' && now().getHours() < 8) S.stats.early = true;
    const counts = d.meals.length <= 6;                                    // daily cap: 6 meals earn points
    let pts = counts ? r0(meal.score / 2) : 0; if (!photo) pts = r0(pts / 2);
    if (pre && pre.planned && counts) { pts += 20; S.stats.planned++; }
    save(); ov.close(); reveal(meal, pts, !counts);
  };
  draw();
}
// the meal result (2026-12-15, BitePal-style): photo + score ring, calories, the 3 macros, what's inside, what it tracks
function mealFacts(m, T) {
  const good = [], watch = [];
  if (m.p >= 15) good.push('good protein'); else if (m.p < 8) watch.push('low protein');
  if (m.fv >= 1) good.push(`${r1(m.fv)} fruit & veg`); else watch.push('no fruit or veg');
  if (m.fib >= 5) good.push('lots of fibre');
  if (m.sug > 20) watch.push('high sugar'); else if (m.sug <= 6) good.push('low sugar');
  if (m.salt > 1.5) watch.push('salty');
  if (m.kcal > T.kcal * .55) watch.push('very big meal');
  return { good, watch };
}
function reveal(meal, pts, capped, idx) {
  const T = targets(), [tip, face] = mealTip(meal, meal.score), fx = mealFacts(meal, T);
  const col = meal.score >= 70 ? '#30A46C' : meal.score >= 45 ? '#E5A00D' : '#E5484D';
  const word = meal.score >= 85 ? 'amazing' : meal.score >= 70 ? 'great' : meal.score >= 45 ? 'ok' : 'treat';
  const mac = [['protein', 'p', '#E86A5C'], ['carbs', 'c', '#F5C443'], ['fat', 'f', '#7AA6E8']].map(([n, k, c]) => {
    const pc = Math.min(100, r0(meal[k] / T[k] * 100));
    return `<div class="mac"><div class="ring2" style="--p:${pc};--c:${c}"><b>${r0(meal[k])}<small>g</small></b></div><span>${n}</span><small>${pc}% of day</small></div>`; }).join('');
  const items = meal.items.map((i) => { const F = i.grams ? i : FOODS.find((x) => x.name === i.name) || i;
    return `<div class="inside"><span class="em">${i.em}</span><div><b>${esc(i.name)}</b><small>${F.serving || ''}${F.p != null ? ` · P ${r0(F.p)} · C ${r0(F.c)} · F ${r0(F.f)}` : ''}</small></div><span class="k">${r0(i.kcal)}<small> kcal</small></span></div>`; }).join('');
  const tr = [['🔥', 'calories', `${r0(meal.kcal)}`, 'kcal', meal.kcal <= T.kcal * .45], ['🌾', 'fibre', r1(meal.fib), 'g', meal.fib >= 3], ['🍬', 'sugar', r1(meal.sug), 'g', meal.sug <= 15],
    ['🧂', 'salt', r1(meal.salt), 'g', meal.salt <= 1.2], ['🥦', 'fruit & veg', r1(meal.fv), '', meal.fv >= 1], ['🍗', 'protein', r0(meal.p), 'g', meal.p >= 12]]
    .map(([e, n, v, u, ok]) => `<div class="trk ${ok ? 'ok' : 'warn'}"><span>${e}</span><b>${v}<small>${u}</small></b><small>${n}</small></div>`).join('');
  const ov = sheet(`<div class="result">
    <div class="mhero">${meal.photo || meal.pic ? `<img class="hero-img" src="${meal.photo || meal.pic}" alt="">` : `<div class="hero-em">${meal.items.map((i) => i.em).slice(0, 3).join('')}</div>`}
      <div class="score-ring" style="--p:0;--c:${col}"><b id="sc">0</b><small>${word}</small></div></div>
    <h2>${esc(meal.items.map((i) => i.name).join(' + '))}</h2>
    <div class="kcal-big"><b>${r0(meal.kcal)}</b> kcal <small>· ${meal.slot}</small></div>
    <div class="macs">${mac}</div>
    <div class="pills">${fx.good.map((g) => `<span class="pill-g">✓ ${g}</span>`).join('')}${fx.watch.map((w) => `<span class="pill-w">! ${w}</span>`).join('')}</div>
    <h3 class="sec">what's inside</h3><div class="insides">${items}</div>
    <h3 class="sec">what capi tracks</h3><div class="trks">${tr}</div>
    <div class="capi-tip"><img src="img/${face}.webp" alt=""><p class="bubble">${tip}</p></div>
    ${pts === null ? `<button class="btn go" id="ok">done</button><button class="btn" id="rm" style="margin-top:8px">remove this meal</button>` : `<button class="btn gold" id="ok">${capped ? 'ok (6 meals a day earn points)' : `collect +${pts} coins${meal.photo ? '' : ' (photo = double)'}`}</button>`}</div>`, 'tall');
  if (pts === null) { $('#ok', ov).onclick = () => ov.close(); $('#rm', ov).onclick = () => { ov.close(); delMeal(idx); toast('meal removed'); }; }
  if (pts !== null) sfx('good');
  const ring = $('.score-ring', ov), el = $('#sc', ov);
  let n = 0; const step = () => { n = Math.min(meal.score, n + Math.ceil(meal.score / 30)); el.textContent = n; ring.style.setProperty('--p', n); if (n < meal.score) requestAnimationFrame(step); else if (n >= 85) confetti(50); };
  setTimeout(() => requestAnimationFrame(step), 250);
  if (pts !== null) $('#ok', ov).onclick = (e) => { const b = e.currentTarget; earn(pts, null, b); ov.close(); afterLog(b); show(); };
  if (pts === null) sfx('tap');
}

// ── exercise: pick + minutes, or count reps with the camera (Health Scroll's rep counter) ──
function addExercise() {
  let pick = ACTIVITIES[0];
  const ov = sheet(`<h2>what did you do?</h2><div class="qgrid">${ACTIVITIES.map((a, i) => `<button class="qbtn" data-a="${i}"><span>${a[0]}</span>${a[1]}</button>`).join('')}</div>
    <label class="f">how many minutes?</label><input id="mins" type="number" inputmode="numeric" placeholder="e.g. 45">
    <p class="mute" id="kc"></p><button class="btn go" id="save">save</button>`);
  const upd = () => { const m = +$('#mins', ov).value || 0; $('#kc', ov).textContent = m ? `${pick[0]} ${pick[1]}: about ${r0(pick[2] * S.profile.w * m / 60)} kcal used. your food targets go up to refuel` : ''; };
  ov.addEventListener('click', (e) => { const b = e.target.closest('[data-a]'); if (!b) return; pick = ACTIVITIES[+b.dataset.a]; $$('[data-a]', ov).forEach((x) => x.style.background = x === b ? '#F5C443' : ''); upd(); });
  $('#mins', ov).oninput = upd;
  $('[data-a="0"]', ov).style.background = '#F5C443';
  $('#save', ov).onclick = (e) => {
    const m = Math.round(+$('#mins', ov).value); if (!(m >= 1 && m <= 300)) return toast('type the minutes (1–300)');
    const d = day(); d.ex.push({ em: pick[0], name: pick[1], mins: m, kcal: r0(pick[2] * S.profile.w * m / 60) });
    S.stats.workouts++; const counts = d.ex.length <= 3;                                  // daily cap: 3 workouts earn points
    save(); ov.close(); if (counts) earn(Math.min(40, 10 + m), `${pick[1]} logged 🏃`, e.currentTarget); else toast('saved (3 workouts a day earn points)');
    afterLog(); show();
  };
}
// ── CAMERA REP COUNTER (2026-12-15): the same tested counter + Capi coach as Health Scroll, all on the phone ──
// pick an exercise → the camera watches you → every clean rep counts (plank = seconds held) → "done" adds it to today
const CAM_LIST = [['pushups', 'push ups', '💪', 'reps'], ['squats', 'squats', '🏃', 'reps'], ['situps', 'sit ups', '🧘', 'reps'],
  ['jumpingjacks', 'jumping jacks', '🎉', 'reps'], ['boxing', 'shadow boxing', '🥊', 'punches'], ['lunges', 'lunges', '🚶', 'reps'],
  ['highknees', 'high knees', '👟', 'reps'], ['jumpsquats', 'jump squats', '⚡', 'reps'], ['burpees', 'burpees', '🔥', 'reps'], ['plank', 'plank', '⭐', 'seconds']];
const CAM_GOAL = { pushups: 10, squats: 15, situps: 10, jumpingjacks: 30, boxing: 40, lunges: 12, highknees: 40, jumpsquats: 10, burpees: 8, plank: 30 };
const CAM_TIP = { pushups: 'phone on the floor, side-on, about 1.5 m away', plank: 'phone on the floor, side-on, about 1.5 m away', situps: 'phone on the floor beside you, side-on',
  boxing: 'phone at chest height, stand side-on, fists up', default: 'phone propped up about 2 m away, whole body in view' };
function camReps() {
  const ov = sheet(`<h2>💪 let's move!</h2><p class="bubble">pick one, prop your phone up and capi's camera counts every rep</p>
    <div class="grid2 camgrid">${CAM_LIST.map(([id, name, em, unit]) => `<button class="btn camex" data-id="${id}"><span class="em">${em}</span>${name}<small>goal ${CAM_GOAL[id]} ${unit}${S.exBest?.[id] ? ` · best ${S.best[id]}` : ''}</small></button>`).join('')}</div>
    <button class="btn" id="mins" style="margin-top:12px">⏱️ other sport (pick + minutes)</button>
    <details class="mute" style="margin-top:12px"><summary>no camera? type your reps</summary>
      <div class="row" style="margin-top:8px"><select id="rx">${CAM_LIST.map(([, n]) => `<option>${n}</option>`).join('')}</select><input id="rn" type="number" inputmode="numeric" placeholder="reps"></div>
      <button class="btn" id="save" style="margin-top:8px">add to today</button></details>`);
  $$('.camex', ov).forEach((b) => b.onclick = () => { ov.close(); camRun(b.dataset.id); });
  $('#mins', ov).onclick = () => { ov.close(); addExercise(); };
  $('#save', ov).onclick = (e) => {
    const n = Math.round(+$('#rn', ov).value); if (!(n >= 1 && n <= 1000)) return toast('type the reps');
    ov.close(); saveReps($('#rx', ov).value, n, false, e.currentTarget);
  };
}
function saveReps(name, n, plank, from, counted, pts) {
  const d = day(), mins = Math.max(1, Math.round(plank ? n / 60 : n / 15));
  d.ex.push({ em: (CAM_LIST.find((x) => x[1] === name) || [])[2] || '💪', name, mins, reps: plank ? 0 : n, secs: plank ? n : 0, cam: !!counted, kcal: r0(7 * S.profile.w * mins / 60) });
  if (!plank) S.stats.reps += n; S.stats.workouts++;
  save(); if (d.ex.length <= 3) earn(pts ?? Math.min(50, plank ? Math.round(n / 2) : n), `${n} ${plank ? 's ' : ''}${name} 💪`, from); afterLog(); show();
}
function exResult(id, name, unit, n, plank) {
  const goal = CAM_GOAL[id], hit = n >= goal; S.exBest ||= {}; const best = n > (S.exBest[id] || 0); if (best) S.exBest[id] = n;
  const mins = Math.max(1, Math.round(plank ? n / 60 : n / 15)), kcal = r0(7 * S.profile.w * mins / 60);
  const pts = Math.min(60, (plank ? Math.round(n / 2) : n) + (hit ? 15 : 0)), em = CAM_LIST.find((x) => x[0] === id)[2];
  const ov = sheet(`<div class="exres"><img src="img/${hit ? 'party' : 'cheer'}.webp" alt=""><div class="exbig"><b>${n}</b><small>${unit}</small></div>
    <h2>${em} ${name}${hit ? ' — goal smashed!' : ''}</h2>
    <div class="trks"><div class="trk ok"><span>⏱️</span><b>${mins}<small>min</small></b><small>moving</small></div><div class="trk ok"><span>🔥</span><b>${kcal}<small>kcal</small></b><small>burned</small></div>
      <div class="trk ${hit ? 'ok' : 'warn'}"><span>🎯</span><b>${n}/${goal}</b><small>goal</small></div></div>
    ${best ? '<p class="pill-g" style="display:inline-block;margin-bottom:12px">⭐ new personal best!</p>' : ''}
    <button class="btn gold" id="ok">collect +${pts} coins</button></div>`, 'center');
  sfx(hit ? 'level' : 'good'); if (hit) confetti(60);
  $('#ok', ov).onclick = (e) => { const b = e.currentTarget; ov.close(); saveReps(name, n, plank, b, true, pts); };
}
function camRun(id) {
  const [, name, , unit] = CAM_LIST.find((x) => x[0] === id); const plank = id === 'plank';
  const ov = document.createElement('div'); ov.className = 'camfs';
  ov.innerHTML = `<video playsinline muted autoplay></video><canvas></canvas>
    <div class="cam-top"><div class="cam-count"><b>0</b><span>/ ${CAM_GOAL[id]} ${unit}</span><div class="cam-bar"><i></i></div></div><div class="cam-name">${name}</div></div>
    <div class="cam-num"></div><div class="cam-say">starting the camera…</div>
    <div class="cam-bot"><button class="btn cam-x">✕</button><button class="btn cam-flip">↺ camera</button><button class="btn go cam-done">done</button></div>
    <p class="cam-tip">${CAM_TIP[id] || CAM_TIP.default}</p>`;
  document.body.appendChild(ov);
  const say = $('.cam-say', ov), cnt = $('.cam-count b', ov), num = $('.cam-num', ov);
  let count = 0, stop = null, lastNum = null, facing = localStorage.getItem('hsf-cam') || 'user';
  const end = () => { stop?.(); ov.remove(); };
  const run = () => {
    stop?.(); lastNum = null;
    if (!window.PoseCam || !window.makeCoach) { say.textContent = 'the rep counter did not load. check your internet'; say.classList.add('bad'); return; }
    const coach = window.makeCoach(id);
    stop = window.PoseCam.start({ video: $('video', ov), canvas: $('canvas', ov), exercise: id, facing,
      analyze: (kp, dt, aspect, env) => coach.frame(kp, dt, aspect, env),
      onState: (st, why) => {
        if (st === 'loading') say.textContent = 'starting the camera…';
        if (st === 'stream') say.textContent = 'loading body tracking… (first time takes a few seconds)';
        if (st === 'nocam' || st === 'error') { say.textContent = (st === 'nocam' ? why.replace(/ \(.*\)/, '') : why) + ' — tap ✕ and type your reps instead'; say.classList.add('bad'); }
      },
      onUpdate: (o) => {
        if (o.count > count) { count = o.count; cnt.textContent = count; sfx(plank ? 'tap' : 'pop'); navigator.vibrate?.(18);
          $('.cam-bar i', ov).style.width = Math.min(100, count / CAM_GOAL[id] * 100) + '%';
          if (count === CAM_GOAL[id]) { sfx('level'); confetti(70); ov.classList.add('goal'); say.textContent = 'GOAL! keep going for a bonus 🎉'; }
          if (!plank) { const b = document.createElement('div'); b.className = 'cam-pop'; b.textContent = count; ov.appendChild(b); setTimeout(() => b.remove(), 800); } }
        if (say.dataset.t !== o.text + o.good) { say.dataset.t = o.text + o.good; say.textContent = o.text || ''; }
        say.classList.toggle('bad', !o.good);
        if (o.num !== lastNum) { lastNum = o.num; num.textContent = o.num || ''; if (o.num) sfx(o.num === 'go!' ? 'good' : 'tap'); }
      } });
  };
  $('.cam-x', ov).onclick = end;
  $('.cam-flip', ov).onclick = () => { facing = facing === 'user' ? 'environment' : 'user'; localStorage.setItem('hsf-cam', facing); run(); };
  $('.cam-done', ov).onclick = () => { end(); if (count > 0) exResult(id, name, unit, count, plank); else toast('no reps counted yet. try again!'); };
  run();
}

// ── REWARDS: level, store discounts (pretend for now), mystery boxes, outfits, badges ──
function rewards() {
  const lv = levelOf(S.xp), into = S.xp - xpFor(lv), need = xpFor(lv + 1) - xpFor(lv);
  $('#view').innerHTML = `${topBar()}<h1>rewards</h1><p class="sub">eat well + move = coins → real discounts</p>
    <div class="card"><div class="lvl"><div class="n">${lv}</div><div style="flex:1"><b>level ${lv}</b><div class="bar"><i style="width:${into / need * 100}%"></i></div><span class="mute">${need - into} xp to level ${lv + 1}: new outfits + bigger deals</span></div>
      <img src="${capiImg()}" style="width:64px" alt=""></div></div>
    <div class="card"><h3>🏷️ store discounts <span class="r">sample deals</span></h3>
      ${DEALS.map((d) => { const locked = d.lv > lv || (d.age && S.profile.age < d.age), have = S.codes.find((c) => c.id === d.id);
        return `<div class="deal"><div class="logo" style="background:${d.bg}">${d.logo}</div><div><b>${d.what}</b><span>${d.shop} · ${d.kind}${locked ? ` · 🔒 level ${d.lv}` : ''}</span></div>
          ${have ? `<button class="btn small go" onclick="showCode('${d.id}')">code</button>` : `<button class="btn small" ${locked ? 'disabled' : ''} onclick="buyDeal('${d.id}')"><img src="img/ic/coin.webp?v=ic3" style="width:14px;vertical-align:-2px"> ${d.cost.toLocaleString()}</button>`}</div>`; }).join('')}
      <p class="mute" style="margin:8px 0 0">needs a 3-day streak to unlock a deal. these shops are examples until real partner deals are signed</p></div>
    <div class="card" style="text-align:center"><h3>❓ mystery boxes <span class="r">${S.boxes} ready</span></h3>
      <div class="box" style="${S.boxes ? '' : 'animation:none;filter:grayscale(1);opacity:.5'}"><img src="img/ic/box.webp?v=ic3" alt="mystery box" style="width:110px;height:110px"></div>
      <div class="grid2"><button class="btn gold" ${S.boxes ? '' : 'disabled'} onclick="openBox()">open a box</button><button class="btn" onclick="buyBox()">buy · 300 🪙</button></div>
      <p class="mute">a perfect day gives you one free</p></div>
    <div class="card"><h3>👕 capi's outfits</h3><div class="grid3">
      <div class="tile${!S.outfit ? ' r-edge4' : ''}" onclick="wear(null)"><img src="img/${['default', 'runner', 'bodybuilder'][S.stage]}.webp" alt=""><div>${STAGES[S.stage]}</div><span class="mute">${!S.outfit ? 'wearing' : 'tap to wear'}</span></div>
      ${OUTFITS.map(([id, name, rar, price, theme]) => { const own = S.owned.includes(id), lockLv = 1 + rar * 2, locked = !own && lv < lockLv;
        return `<div class="tile r-edge${rar}${locked ? ' lock' : ''}" onclick="${own ? `wear('${id}')` : locked ? `toast('reach level ${lockLv} to unlock')` : `buyOutfit('${id}')`}">${own ? '<span class="own">✓</span>' : ''}<span class="rar r${rar}">${RARITY[rar]}</span><img src="img/${id}.webp" alt="">
          <div>${name}</div>${own ? `<span class="mute">${S.outfit === id ? 'wearing' : 'tap to wear'}</span>` : `<span class="price">${locked ? `🔒 lv ${lockLv}` : `<img src="img/ic/coin.webp?v=ic3">${price}`}</span>`}</div>`; }).join('')}</div></div>
    <div class="card"><h3>🏅 badges <span class="r">${S.badges.length}/${BADGES.length}</span></h3><div class="badges">
      ${BADGES.map(([id, em, name, how, , secret]) => { const got = S.badges.includes(id); return `<div class="badge${got ? '' : ' no'}" onclick="toast('${got ? name + ' ✓' : secret ? 'secret badge: keep exploring 👀' : how}')"><span>${got || !secret ? em : '❓'}</span>${got || !secret ? name : 'secret'}</div>`; }).join('')}</div></div>`;
}
function buyDeal(id) {
  const d = DEALS.find((x) => x.id === id);
  if (S.best < 3 && S.streak < 3) return toast('deals need a 3-day streak first 🔥 (stops cheating)');
  if (S.coins < d.cost) return toast(`you need ${(d.cost - S.coins).toLocaleString()} more coins`);
  S.coins -= d.cost; const code = 'HSF-' + Math.random().toString(36).slice(2, 8).toUpperCase();
  S.codes.push({ id, code, at: todayKey() }); save(); sfx('level'); confetti(40); show(); showCode(id);
}
function showCode(id) {
  const d = DEALS.find((x) => x.id === id), c = S.codes.find((x) => x.id === id);
  const ov = sheet(`<h2>${d.logo} ${d.what}</h2><p class="mute" style="text-align:center">${d.shop} · SAMPLE code (not a real shop yet)</p>
    <img src="img/ic/ticket.webp?v=ic3" alt="" style="display:block;width:84px;height:84px;margin:6px auto -4px"><div class="code">${c.code}</div><div class="grid2"><button class="btn go" id="cp">copy code</button><button class="btn" onclick="toast('the real app opens the shop here')">open shop ↗</button></div>
    <p class="mute" style="text-align:center;margin-top:14px">or show this in a shop:</p>${qr(c.code)}`);
  $('#cp', ov).onclick = () => { navigator.clipboard?.writeText(c.code).then(() => toast('code copied ✓'), () => toast(c.code)); };
}
function qr(text) {   // a QR-style picture of the code (the real app uses a proper QR library)
  let h = 0; for (const ch of text) h = (h * 131 + ch.charCodeAt(0)) >>> 0;
  const N = 21; let cells = '';
  const finder = (x, y) => { for (const [ox, oy] of [[0, 0], [N - 7, 0], [0, N - 7]]) { const a = x - ox, b = y - oy; if (a >= 0 && a < 7 && b >= 0 && b < 7) return a === 0 || a === 6 || b === 0 || b === 6 || (a >= 2 && a <= 4 && b >= 2 && b <= 4) ? 1 : 0; } return -1; };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { let v = finder(x, y); if (v < 0) { h = (h * 1103515245 + 12345) >>> 0; v = (h >>> 16) & 1; } if (v) cells += `<rect x="${x}" y="${y}" width="1" height="1"/>`; }
  return `<svg class="qr" viewBox="0 0 ${N} ${N}" shape-rendering="crispEdges">${cells}</svg>`;
}
function buyBox() { if (S.coins < 300) return toast('a box costs 300 coins'); S.coins -= 300; S.boxes++; save(); sfx('coin'); show(); }
function openBox() {
  if (!S.boxes) return; S.boxes--;
  const r = Math.random(), notOwned = OUTFITS.filter((o) => !S.owned.includes(o[0]) && o[2] <= 2);
  let prize;
  if (r < .25 && notOwned.length) { const o = notOwned[Math.floor(Math.random() * notOwned.length)]; S.owned.push(o[0]); prize = [`<img src="img/${o[0]}.webp" style="width:120px">`, `${RARITY[o[2]]} outfit: ${o[1]}!`]; }
  else { const n = [100, 150, 200, 300, 500][Math.floor(Math.random() * (r > .95 ? 5 : 4))]; S.coins += n; prize = ['<img src="img/ic/coin.webp?v=ic3" alt="" style="width:96px;height:96px">', `${n} coins!`]; }
  save(); sfx('level'); confetti(70);
  const ov = sheet(`<div class="reveal">${prize[0]}<h2 style="margin:10px 0">${prize[1]}</h2><button class="btn gold" id="ok">yay!</button></div>`, 'center');
  $('#ok', ov).onclick = () => { ov.close(); show(); };
}
function buyOutfit(id) {
  const o = OUTFITS.find((x) => x[0] === id); if (S.coins < o[3]) return toast(`you need ${o[3] - S.coins} more coins`);
  S.coins -= o[3]; S.owned.push(id); S.outfit = id; save(); sfx('level'); confetti(30); toast(`capi is wearing ${o[1]}!`); show();
}
function wear(id) { S.outfit = id; save(); sfx('tap'); show(); }
function levelUp(lv) {
  sfx('level'); confetti(90);
  const ov = sheet(`<div class="reveal"><img src="img/party.webp" alt=""><div class="big" style="color:#F5C443">LEVEL ${lv}!</div>
    <p class="tip">new outfits and bigger discounts unlocked 🎉</p><button class="btn gold" id="ok">let's go!</button></div>`, 'center');
  $('#ok', ov).onclick = () => { ov.close(); show(); };
}

// ── PLANS + PROGRESS ──
let plansSeg = 'plan', planDay = 0;
function plans() {
  $('#view').innerHTML = `${topBar()}<h1>${plansSeg === 'plan' ? 'meal plan' : 'progress'}</h1><p class="sub">${plansSeg === 'plan' ? 'a week of meals made for you' : 'how your weeks are going'}</p>
    <div class="seg"><button class="${plansSeg === 'plan' ? 'on' : ''}" onclick="plansSeg='plan';show()">📅 plans</button><button class="${plansSeg === 'prog' ? 'on' : ''}" onclick="plansSeg='prog';show()">📈 progress</button></div><div id="pp"></div>`;
  plansSeg === 'plan' ? planView($('#pp')) : progressView($('#pp'));
}
function makePlan(opts) {
  const P = S.profile, veg = P.diet.includes('veggie'), noNuts = P.diet.includes('no nuts'), noDairy = P.diet.includes('no dairy');
  const have = (opts.fridge || '').toLowerCase().split(/[,\s]+/).filter((w) => w.length > 2);
  const ok = (r) => (!veg || r.tags.includes('veggie')) && (!noNuts || !r.tags.includes('nuts')) && (!noDairy || !r.ing.some((i) => /milk|yoghurt|cheese|mozzarella/.test(i[0])))
    && r.budget <= opts.budget && (!opts.quick || r.mins <= 15 || r.slot === 'dinner' && r.mins <= 20);
  const pickFor = (slot, i) => {
    let pool = RECIPES.filter((r) => r.slot === slot && ok(r)); if (!pool.length) pool = RECIPES.filter((r) => r.slot === slot && (!veg || r.tags.includes('veggie')));
    pool = pool.map((r) => [r, r.ing.filter((g) => have.some((w) => g[0].includes(w))).length]).sort((a, b) => b[1] - a[1]);   // use what's in your fridge first
    const best = pool.filter((p) => p[1] === pool[0][1]).map((p) => p[0]), all = pool.map((p) => p[0]);
    return (i < 2 && best.length ? best : all)[(i + slot.length) % (i < 2 && best.length ? best.length : all.length)].name;
  };
  const start = todayKey();
  return { start, opts, days: Array.from({ length: 7 }, (_, i) => ({ key: addDays(start, i), meals: ['breakfast', 'lunch', 'dinner', 'snack'].map((s) => ({ slot: s, name: pickFor(s, i), ate: false })) })) };
}
function planView(el) {
  if (!S.plan || S.plan.days[6].key < todayKey()) {
    el.innerHTML = `<div class="card"><h3>🤖 make my week plan <span class="pro">PRO</span></h3>
      <p class="bubble" style="margin-top:4px">i'll plan 7 days of meals for your goal${S.profile.diet.length ? ` (${S.profile.diet.join(', ')})` : ''}, with recipes and one shopping list</p>
      <label class="f">budget</label><div id="bud">${['cheap', 'normal', 'fancy'].map((b, i) => `<button class="chip${i === 1 ? ' on' : ''}" data-b="${i + 1}">${b}</button>`).join('')}</div>
      <label class="f">cooking time</label><div id="tm"><button class="chip on" data-q="0">any</button><button class="chip" data-q="1">quick (under 15 min)</button></div>
      <label class="f">what's in your fridge? (optional)</label><input id="fr" placeholder="e.g. eggs, pasta, tuna">
      <button class="btn go" id="gen" style="margin-top:12px">✨ make my plan</button></div>`;
    let budget = 2, quick = false;
    el.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.b) { budget = +b.dataset.b; $$('[data-b]', el).forEach((x) => x.classList.toggle('on', x === b)); }
      if (b.dataset.q) { quick = b.dataset.q === '1'; $$('[data-q]', el).forEach((x) => x.classList.toggle('on', x === b)); } });
    $('#gen', el).onclick = () => { $('#gen', el).textContent = '🤖 planning your week…'; $('#gen', el).disabled = true;
      setTimeout(() => { S.plan = makePlan({ budget, quick, fridge: $('#fr', el).value }); S.shopTicks = {}; planDay = 0; save(); sfx('good'); show(); }, 1100); };
    return;
  }
  const P = S.plan, D = P.days[planDay], R = (n) => RECIPES.find((r) => r.name === n);
  const dayTot = D.meals.reduce((a, m) => { const r = R(m.name); a.kcal += r.kcal; a.p += r.p; return a; }, { kcal: 0, p: 0 });
  const isToday = D.key === todayKey();
  el.innerHTML = `<div class="days">${P.days.map((d, i) => `<button class="${i === planDay ? 'on' : ''}" data-d="${i}">${d.key === todayKey() ? 'today' : new Date(d.key + 'T12:00').toLocaleDateString(undefined, { weekday: 'short' })}</button>`).join('')}</div>
    <div class="card"><h3>🍽️ ${isToday ? 'today' : new Date(D.key + 'T12:00').toLocaleDateString(undefined, { weekday: 'long' })} <span class="r">${dayTot.kcal} kcal · ${dayTot.p} g protein</span></h3>
      <div class="pcards">${D.meals.map((m, i) => { const r = R(m.name); return `<div class="pcard${m.ate ? ' ate' : ''}">
        <button class="pimg" data-r="${i}"><img src="${mealPic(r.name)}" alt="${esc(r.name)}" loading="lazy"><span class="slot">${m.slot}</span><span class="pmins">⏱️ ${r.mins} min</span>${m.ate ? '<span class="eaten">✓ eaten</span>' : ''}</button>
        <div class="pbody"><b>${r.name}</b><div class="pmac"><span class="k">${r.kcal} kcal</span><span class="mp">P ${r.p}g</span><span class="mc">C ${r.c}g</span><span class="mf">F ${r.f}g</span></div>
        <div class="pacts"><button class="btn small" data-sw="${i}">🔄 swap</button>${isToday && !m.ate ? `<button class="btn small go" data-ate="${i}">I ate it +20</button>` : `<button class="btn small" data-r="${i}">recipe</button>`}</div></div></div>`; }).join('')}</div></div>
    <div class="card"><h3>🛒 shopping list <span class="r">for the week</span></h3>${shopList().map(([item, qty], i) => `<label class="shop-item${S.shopTicks[item] ? ' got' : ''}"><input type="checkbox" data-t="${esc(item)}" ${S.shopTicks[item] ? 'checked' : ''}>${esc(item)} <span class="mute" style="margin-left:auto">${qty}</span></label>`).join('')}</div>
    <button class="btn" id="newp">🤖 make a new plan</button>`;
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.d) { planDay = +b.dataset.d; show(); }
    if (b.dataset.r) recipe(R(D.meals[+b.dataset.r].name));
    if (b.dataset.sw) { const m = D.meals[+b.dataset.sw], others = RECIPES.filter((r) => r.slot === m.slot && r.name !== m.name && (!S.profile.diet.includes('veggie') || r.tags.includes('veggie')));
      if (others.length) { m.name = others[Math.floor(Math.random() * others.length)].name; save(); sfx('tap'); show(); } }
    if (b.dataset.ate) { const m = D.meals[+b.dataset.ate], r = R(m.name); m.ate = true; save();
      const f = { name: r.name, em: r.em, pic: mealPic(r.name), cat: 'meal', kcal: r.kcal, p: r.p, c: r.c, f: r.f, fib: r.fib, sug: r.sug, salt: r.salt, fv: r.fv, serving: '1' };
      addFood(Object.assign([f], { planned: true })); }
  });
  el.addEventListener('change', (e) => { if (e.target.dataset.t) { S.shopTicks[e.target.dataset.t] = e.target.checked; save(); e.target.parentElement.classList.toggle('got', e.target.checked); } });
  $('#newp', el).onclick = () => { S.plan = null; save(); show(); };
}
const mealPic = (n) => `img/meals/${n.toLowerCase().replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '')}.webp?v=m1`;
function shopList() {
  const m = new Map();
  for (const d of S.plan.days) for (const meal of d.meals) for (const [item, qty] of RECIPES.find((r) => r.name === meal.name).ing) m.set(item, m.has(item) ? m.get(item) + ' + ' + qty : qty);
  return [...m.entries()].sort();
}
function recipe(r) {
  sheet(`<div class="rhero"><img src="${mealPic(r.name)}" alt=""></div><h2>${r.name}</h2>
    <div class="pmac big"><span class="k">${r.kcal} kcal</span><span class="mp">protein ${r.p}g</span><span class="mc">carbs ${r.c}g</span><span class="mf">fat ${r.f}g</span><span>⏱️ ${r.mins} min</span><span>🌾 fibre ${r.fib}g</span></div>
    <div class="card"><h3>🧺 you need</h3>${r.ing.map(([i, q]) => `<div class="shop-item">• ${i}<span class="mute" style="margin-left:auto">${q}</span></div>`).join('')}</div>
    <div class="card"><h3>👩‍🍳 steps</h3>${r.steps.map((s, i) => `<p style="margin:6px 0;font-weight:600"><b>${i + 1}.</b> ${s}</p>`).join('')}</div>`);
}
function progressView(el) {
  const keys = Array.from({ length: 7 }, (_, i) => addDays(todayKey(), i - 6));
  const W = 320, H = 150, bw = 12;
  const mx = Math.max(1, ...keys.map((k) => { const t = totals(day(k)); return Math.max(t.p, t.c, t.f); }));
  const bars = keys.map((k, i) => { const t = totals(day(k)), x = 20 + i * 43;
    return [['p', '#30A46C'], ['c', '#F5C443'], ['f', '#FFB259']].map(([m, col], j) => `<rect x="${x + j * bw}" y="${H - 20 - t[m] / mx * (H - 30)}" width="${bw - 2}" height="${t[m] / mx * (H - 30)}" rx="2" fill="${col}"/>`).join('')
      + `<text x="${x + 17}" y="${H - 5}" font-size="10" text-anchor="middle" fill="currentColor" font-weight="700">${new Date(k + 'T12:00').toLocaleDateString(undefined, { weekday: 'narrow' })}</text>`; }).join('');
  const cal = Array.from({ length: 35 }, (_, i) => addDays(todayKey(), i - 34)).map((k) => { const d = S.days[k]; return `<i class="${d?.perfect ? 'p' : d?.good ? 'g' : ''}"${k === todayKey() ? ' style="outline:2.5px solid currentColor"' : ''}>${+k.slice(8)}</i>`; }).join('');
  const sk = Array.from({ length: 14 }, (_, i) => addDays(todayKey(), i - 13)), pts = sk.map((k, i) => [20 + i * 21.5, 130 - checklist(k).score * 1.1]);
  const wts = S.weights.slice(-12);
  const fam = [['you', S.xp, true], ['mum', 820 + (S.xp % 300)], ['dad', 610], ['sis', 940], ['grandpa', 300]].sort((a, b) => b[1] - a[1]);
  const goodMonth = Object.entries(S.days).filter(([k, d]) => k.slice(0, 7) === todayKey().slice(0, 7) && d.good).length;
  el.innerHTML = `<div class="card"><h3>📊 this week's macros <span class="r"><span style="color:#30A46C">■</span> P <span style="color:#E5A00D">■</span> C <span style="color:#FFB259">■</span> F</span></h3><svg class="chart" viewBox="0 0 ${W} ${H}">${bars}</svg></div>
    <div class="card"><h3>🔥 streak calendar <span class="r">best ${S.best} days</span></h3><div class="cal">${cal}</div><p class="mute" style="margin:8px 0 0">green = good day · gold = perfect day · 🧊 freeze ${S.freezeWeek === weekOf(todayKey()) ? 'used this week' : 'ready'}</p></div>
    <div class="card"><h3>📈 healthy score, 2 weeks</h3><svg class="chart" viewBox="0 0 320 140"><polyline fill="none" stroke="#30A46C" stroke-width="3" stroke-linejoin="round" points="${pts.map((p) => p.join(',')).join(' ')}"/>${pts.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3.5" fill="#30A46C"/>`).join('')}<line x1="20" x2="300" y1="130" y2="130" stroke="#c9d2bd"/></svg></div>
    ${!minor() ? `<div class="card"><h3>⚖️ weight <span class="r">adults only</span></h3>${wts.length > 1 ? (() => { const lo = Math.min(...wts.map((w) => w[1])) - 1, hi = Math.max(...wts.map((w) => w[1])) + 1;
      return `<svg class="chart" viewBox="0 0 320 120"><polyline fill="none" stroke="#4A90E2" stroke-width="3" points="${wts.map((w, i) => `${20 + i * 280 / Math.max(1, wts.length - 1)},${110 - (w[1] - lo) / (hi - lo) * 100}`).join(' ')}"/></svg><p class="mute">${wts[0][1]} kg → ${wts.at(-1)[1]} kg</p>`; })() : '<p class="empty">add weigh-ins on the log tab to see a gentle line here</p>'}</div>` : ''}
    <div class="card"><h3>👨‍👩‍👧 family <span class="r">example family</span></h3>
      <p style="margin:0 0 6px;font-weight:700">shared goal: 20 good days this month → family mystery box</p><div class="bar" style="height:12px"><i style="width:${Math.min(100, (goodMonth + 9) / 20 * 100)}%"></i></div><p class="mute">${goodMonth + 9}/20 (your good days + the family's)</p>
      ${fam.map(([n, p, me], i) => `<div class="lb${me ? ' me' : ''}"><span class="pos">${['🥇', '🥈', '🥉'][i] || i + 1}</span>${n}<span class="pts">${p.toLocaleString()} pts</span></div>`).join('')}
      <p class="mute">parents see habits (water, veg, moving), never weight</p></div>
    <div class="card"><h3>🤝 friends <span class="r">example friends</span></h3>
      <div class="check"><span class="ic">💧</span>most water this week<span class="v">you: ${keys.reduce((a, k) => a + (S.days[k]?.water || 0), 0)} · sam: 38 · alex: 31</span></div>
      <div class="check"><span class="ic">🥦</span>veg challenge (weekend)<span class="v">join →</span></div>
      <div class="grid2" style="margin-top:10px"><button class="btn" onclick="toast('the real app: add friends by username')">+ add friends</button><button class="btn gold" onclick="shareCard()">📤 share my week</button></div></div>`;
}
function shareCard() {
  const cv = document.createElement('canvas'); cv.width = 1080; cv.height = 1350; const g = cv.getContext('2d');
  g.fillStyle = '#6C7D5B'; g.fillRect(0, 0, 1080, 1350); g.fillStyle = '#FDF2DE'; g.beginPath(); g.roundRect(60, 60, 960, 1230, 60); g.fill();
  g.fillStyle = '#1C2024'; g.textAlign = 'center'; g.font = '700 84px Fredoka, sans-serif'; g.fillText('my healthy week', 540, 210);
  const keys = Array.from({ length: 7 }, (_, i) => addDays(todayKey(), i - 6));
  g.font = '600 52px Inter, sans-serif';
  [[`🔥 ${S.streak}-day streak`], [`✅ ${keys.filter((k) => S.days[k]?.good).length}/7 good days`], [`🥦 ${r0(keys.reduce((a, k) => a + totals(day(k)).fv, 0))} fruit & veg`], [`💧 ${keys.reduce((a, k) => a + (S.days[k]?.water || 0), 0)} cups of water`], [`⭐ level ${levelOf(S.xp)}`]]
    .forEach(([t], i) => g.fillText(t, 540, 360 + i * 110));
  const img = new Image(); img.onload = () => { g.drawImage(img, 340, 900, 400, 400 * img.height / img.width); g.font = '700 44px Fredoka, sans-serif'; g.fillText('health scroll food · healthy yet?', 540, 1250);
    cv.toBlob(async (b) => { const f = new File([b], 'my-healthy-week.png', { type: 'image/png' });
      if (navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f], title: 'my healthy week' }); } catch (e) {} }
      else { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'my-healthy-week.png'; a.click(); toast('saved your share card 📤'); } }); };
  img.src = capiImg();
}

// ── settings ──
function settings() {
  const ov = sheet(`<h2>⚙️ settings</h2>
    <div class="card"><h3>👤 you</h3><p style="margin:0;font-weight:600">${esc(S.profile.name || 'you')} · ${S.profile.age} yrs · ${S.profile.h} cm · ${minor() ? '' : S.profile.w + ' kg · '}${S.profile.diet.join(', ') || 'eats everything'}</p>
      <button class="btn small" style="margin-top:8px" id="redo">redo setup</button></div>
    <div class="card"><h3>🔔 reminders</h3>${[['remind', 'meal times, water, streak saver, new rewards']].map(([k, l]) => `<label class="shop-item"><input type="checkbox" id="rem" ${S.settings.remind ? 'checked' : ''}>${l}</label>`).join('')}
      <label class="shop-item"><input type="checkbox" id="snd" ${S.settings.sound ? 'checked' : ''}>sound effects</label></div>
    <div class="card"><h3>💎 Pro <span class="pro">PREVIEW</span></h3><p class="mute" style="margin:0">free: logging, points, discounts. Pro: AI meal plans, photo AI, deeper stats. everything is unlocked in this test</p></div>
    <div class="card"><h3>☁️ account</h3><p class="mute" style="margin:0 0 8px">your data is only on this phone. make an account to back it up and keep your rewards</p>
      <div class="grid3"><button class="btn small" onclick="toast('coming in the real app')"> Apple</button><button class="btn small" onclick="toast('coming in the real app')">G Google</button><button class="btn small" onclick="toast('coming in the real app')">✉️ email</button></div></div>
    <div class="card"><h3>🧪 test tools</h3><div class="grid2"><button class="btn small" id="t1">+2,000 coins</button><button class="btn small" id="t2">next day →</button><button class="btn small" id="t3">fill today</button><button class="btn small" id="t4" style="color:#E5484D">reset all</button></div></div>
    <p class="mute" style="text-align:center">health scroll food · healthy yet? · metric · light/dark follows your phone</p>`);
  $('#snd', ov).onchange = (e) => { S.settings.sound = e.target.checked; save(); };
  $('#rem', ov).onchange = async (e) => { S.settings.remind = e.target.checked; save(); if (e.target.checked && window.Notification && Notification.permission === 'default') { try { await Notification.requestPermission(); } catch (er) {} } toast(e.target.checked ? 'reminders on 🔔' : 'reminders off'); };
  $('#redo', ov).onclick = () => { S.onboarded = false; save(); ov.close(); ob = 0; show(); };
  $('#t1', ov).onclick = () => { earn(2000, 'test coins'); show(); };
  $('#t2', ov).onclick = () => { S.offset++; save(); ov.close(); rollover(); show(); toast('test: it is now the next day'); };
  $('#t3', ov).onclick = () => { const d = day(), T = targets(); d.water = T.water; d.steps = T.steps; d.ex = [{ em: '⚽', name: 'football', mins: 60, kcal: 400 }];
    const T2 = targets(), mk = (slot, names) => { const it = names.map((n) => FOODS.find((f) => f.name === n)); const m = { slot, items: it.map((f) => ({ name: f.name, em: f.em, cat: f.cat, fv: f.fv, kcal: f.kcal })), at: Date.now(), photo: null };
      for (const k of ['kcal', 'p', 'c', 'f', 'fib', 'sug', 'salt', 'fv']) m[k] = it.reduce((a, f) => a + f[k], 0); m.score = scoreMeal(m, totals(d), T2); return m; };
    d.meals = [mk('breakfast', ['porridge', 'greek yoghurt', 'banana', 'blueberries']), mk('lunch', ['chicken breast', 'rice', 'salad', 'apple']), mk('dinner', ['salmon', 'potatoes', 'broccoli', 'peas']), mk('snack', ['nuts', 'orange', 'carrot sticks', 'milk'])];
    save(); ov.close(); afterLog(); show(); toast('test: filled today with a healthy day'); };
  $('#t4', ov).onclick = () => { if (!confirmReset) { confirmReset = true; toast('tap reset again to delete everything'); return; } localStorage.removeItem(KEY); S = fresh(); ov.close(); show('home'); };
}
let confirmReset = false;

// ── admin panel (2026-12-16): replay onboarding + test tools, for trying things out ──
function admin() {
  const ov = sheet(`<h2>🛠️ admin</h2>
    <button class="btn go" id="a1">▶ replay onboarding</button><p class="mute" style="text-align:center;margin:6px 0 14px">see the setup again. your coins and meals stay</p>
    <div class="grid2"><button class="btn small" id="a2">+2,000 coins</button><button class="btn small" id="a3">next day →</button>
      <button class="btn small" id="a4">fill today</button><button class="btn small" id="a5">🔄 reload app</button></div>
    <button class="btn" id="a6" style="margin-top:14px;color:#E5484D">reset everything</button>`);
  $('#a1', ov).onclick = () => { ov.close(); S.onboarded = false; ob = 0; obBuilt = false; save(); show(); };
  $('#a2', ov).onclick = () => { ov.close(); earn(2000, 'admin coins'); show(); };
  $('#a3', ov).onclick = () => { S.offset++; save(); ov.close(); rollover(); show(); toast('it is now the next day'); };
  $('#a4', ov).onclick = () => { ov.close(); settings(); $('#t3').click(); };
  $('#a5', ov).onclick = () => { location.replace(location.pathname + '?r=' + Date.now()); };
  $('#a6', ov).onclick = (e) => { if (!e.currentTarget.dataset.sure) { e.currentTarget.dataset.sure = 1; e.currentTarget.textContent = 'tap again to delete everything'; return; } localStorage.removeItem(KEY); S = fresh(); ov.close(); ob = 0; obBuilt = false; show('home'); };
}

// ── onboarding (2026-12-16, soft BitePal-style but short): Capi asks 6 quick things, builds your plan, you hold to start ──
let ob = 0, P0 = null, obBuilt = false;
function onboard() {
  P0 ||= S.profile ? { ...S.profile, diet: [...S.profile.diet] } : { name: '', age: 14, sex: 'boy', h: 165, w: 55, goal: 'healthy', act: 1, diet: [], likes: '' };
  const v = $('#view');
  const goals = P0.age < 18
    ? [['healthy', '🥦', 'eat healthier', 'good amounts of everything'], ['energy', '⚡', 'more energy', 'for school and sport'], ['muscle', '💪', 'get stronger', 'more protein for muscles'], ['sport', '⚽', 'better at sport', 'fuel for training']]
    : [['healthy', '🥦', 'eat healthier', 'good amounts of everything'], ['lose', '📉', 'lose weight', 'a gentle, safe deficit'], ['keep', '⚖️', 'keep my weight', 'stay where you are'], ['muscle', '💪', 'build muscle', 'more protein'], ['gain', '📈', 'gain weight', 'a gentle surplus']];
  if (!goals.some((g) => g[0] === P0.goal)) P0.goal = 'healthy';
  const hi = P0.name ? `, ${esc(P0.name)}` : '';
  const say = (t, img = 'head') => `<div class="ob-say"><img src="img/${img}.webp" alt=""><div class="bubble">${t}</div></div>`;
  const opt = (attr, val, on, em, l, s) => `<button class="opt${on ? ' on' : ''}" data-${attr}="${val}"><span>${em}</span><div>${l}${s ? `<small>${s}</small>` : ''}</div><i class="tick"></i></button>`;
  const num = (id, val, unit, min, max) => `<div class="ob-num"><button class="nb" data-nb="${id}" data-d="-1" aria-label="less">−</button><div><b id="${id}v">${val}</b><span>${unit}</span></div><button class="nb" data-nb="${id}" data-d="1" aria-label="more">+</button></div>
    <input type="range" id="${id}" min="${min}" max="${max}" value="${val}">`;
  // one row per number: label, − value +, and a thin slider under it (hold − or + to go fast)
  const mini = (id, label, val, unit, min, max) => `<div class="ob-mini"><div class="ob-mini-t"><span>${label}</span><button class="nb" data-nb="${id}" data-d="-1" aria-label="less">−</button><b><i id="${id}v">${val}</i><small>${unit}</small></b><button class="nb" data-nb="${id}" data-d="1" aria-label="more">+</button></div>
    <input type="range" id="${id}" min="${min}" max="${max}" value="${val}"></div>`;
  const earnRow = (ic, l, c) => `<div class="ob-earn"><img class="emo" src="img/ic/${ic}.webp?v=ic3" alt=""><span>${l}</span><b><img src="img/ic/coin.webp?v=ic3" alt="">${c}</b></div>`;
  const pages = [
    () => `<div class="ob-hello"><img src="img/party.webp" alt=""><h1>health scroll <span>food</span></h1><p>eat well, earn coins, swap them for real stuff</p></div>
      ${say("hi! i'm capi 👋 what should i call you?", 'wave')}<input id="nm" placeholder="your first name" value="${esc(P0.name)}" autocomplete="off">`,
    () => `${say(`nice to meet you${hi}! tell me about you`)}
      <div class="grid3">${[['boy', '👦', 'boy'], ['girl', '👧', 'girl'], ['other', '🙂', 'other']].map(([k, e, l]) => `<button class="opt mini-opt${P0.sex === k ? ' on' : ''}" data-sex="${k}"><span>${e}</span>${l}</button>`).join('')}</div>
      <div class="ob-minis">${mini('age', 'age', P0.age, 'yrs', 13, 80)}${mini('h', 'height', P0.h, 'cm', 130, 210)}${mini('w', 'weight', P0.w, 'kg', 30, 160)}</div>
      <p class="ob-note">${P0.age < 18 ? "🌱 you're still growing: no dieting here, and your weight is never shown" : 'only used to work out your amounts'}</p>`,
    () => `${say("what's your main goal?", 'cheer')}${goals.map(([k, e, l, s]) => opt('goal', k, P0.goal === k, e, l, s)).join('')}`,
    () => `${say('how much do you move?', 'cheer')}<div class="grid2">${[['🛋️', 'not much'], ['🚶', 'a bit'], ['🏃', 'quite a lot'], ['🏆', 'loads']]
      .map(([e, l], i) => `<button class="opt mini-opt${P0.act === i ? ' on' : ''}" data-act="${i}"><span>${e}</span>${l}</button>`).join('')}</div>
      <label class="f">anything you don't eat? <span class="mute">skip if nothing</span></label>
      <div class="ob-chips">${['veggie', 'no nuts', 'no dairy', 'no gluten', 'halal'].map((d) => `<button class="chip${P0.diet.includes(d) ? ' on' : ''}" data-diet="${d}">${d}</button>`).join('')}</div>`,
    () => `${say('the fun part: good food = coins!', 'party')}
      <div class="card ob-earns">${earnRow('camera', 'snap a good meal', '+40')}${earnRow('water', 'drink your water', '+20')}${earnRow('exercise', 'move with capi', '+50')}${earnRow('flame', 'good day streak', '+50')}</div>
      <div class="card ob-spend"><b>spend them on</b><div class="ob-fits">${['ninja', 'astronaut', 'wizard'].map((o) => `<img src="img/${o}.webp" alt="">`).join('')}<div class="ob-deal">real<br>shop<br>deals</div></div></div>`,
    () => planPage(),
  ];
  const last = pages.length - 1;
  function planPage() {
    if (!obBuilt) return `<div class="ob-build"><img src="img/chef.webp" alt=""><h2>capi is making your plan…</h2><div class="ob-pct"><b id="pct">0</b>%</div><div class="bar big"><i id="pbar" style="width:0"></i></div>
      <div class="ob-steps">${['working out your amounts', 'picking your daily quests', 'filling your reward chest'].map((s) => `<div>${s}<i></i></div>`).join('')}</div></div>`;
    S.profile = { ...P0, athlete: P0.act === 3 || P0.goal === 'sport' }; const T = targets();
    const tile = (em, l, val, u) => `<div class="ob-t"><span>${em}</span><b>${val}<small>${u}</small></b><small>${l}</small></div>`;
    return `<div class="ob-ready"><img src="img/party.webp" alt=""><h2>your plan is ready${hi}!</h2><p class="mute">${minor() ? 'growing bodies need enough food: no cutting, just good amounts' : 'from your age, height, weight and activity'}</p></div>
      <div class="ob-tiles">${tile('⚡', minor() ? 'energy' : 'calories', T.kcal.toLocaleString(), '')}${tile('🍗', 'protein', T.p, 'g')}${tile('💧', 'water', T.water, ' cups')}</div>
      <div class="ob-reward"><img src="img/ic/box.webp?v=ic3" alt=""><div><b>welcome gift: 50 coins</b><small>they land in your wallet when you start</small></div></div>`;
  }
  const building = ob === last && !obBuilt;
  v.innerHTML = `<div class="ob${ob === 0 ? ' first' : ''}">
    ${ob && !building ? `<div class="ob-top"><button class="ob-back" id="bk" aria-label="back">‹</button><div class="ob-bar"><i style="width:${ob / last * 100}%"></i></div></div>` : ''}
    ${pages[ob]()}<div class="spacer"></div>
    ${building ? '' : ob === last ? `<button class="hold" id="hold"><i></i><span>press and hold to start ✨</span></button>` : `<button class="btn go" id="nx">${ob === 0 ? "let's go" : ob === last - 1 ? 'make my plan' : 'continue'} ›</button>`}</div>`;
  // numbers: slider or − / +
  for (const id of ['age', 'h', 'w']) {
    const el = $('#' + id); if (!el) continue;
    const setV = (val) => { const was = P0.age < 18; P0[id] = Math.max(+el.min, Math.min(+el.max, val)); el.value = P0[id]; $('#' + id + 'v').textContent = P0[id]; if (id === 'age' && was !== P0.age < 18) onboard(); };
    el.oninput = () => setV(+el.value); el._set = setV;
  }
  $$('.nb', v).forEach((b) => {   // hold − or + and the number runs
    let t = 0; const stop = () => { clearTimeout(t); clearInterval(t); };
    b.onpointerdown = () => { t = setTimeout(() => { b._held = true; t = setInterval(() => { const el = $('#' + b.dataset.nb); el._set(+el.value + +b.dataset.d); }, 60); }, 350); };
    b.onpointerup = b.onpointerleave = b.onpointercancel = stop;
  });
  if (building) {   // the "making your plan" moment: 2.4 s, then the plan
    let p = 0; const rows = $$('.ob-steps div', v);
    const tick = setInterval(() => {
      p = Math.min(100, p + 3); const pc = $('#pct'); if (!pc) return clearInterval(tick);
      pc.textContent = p; $('#pbar').style.width = p + '%'; rows.forEach((r, i) => r.classList.toggle('ok', p >= (i + 1) * 32));
      if (p >= 100) { clearInterval(tick); sfx('good'); setTimeout(() => { obBuilt = true; onboard(); }, 350); }
    }, 70);
  }
  const hold = $('#hold');
  if (hold) {   // hold for 1 second to commit (like a promise to capi)
    let t0 = 0, raf = 0; const fill = $('i', hold);
    const stop = () => { cancelAnimationFrame(raf); t0 = 0; fill.style.width = '0'; };
    const step = () => { const f = Math.min(1, (performance.now() - t0) / 1000); fill.style.width = f * 100 + '%'; if (f < 1) raf = requestAnimationFrame(step); else finish(); };
    hold.onpointerdown = (e) => { e.preventDefault(); t0 = performance.now(); sfx('tap'); raf = requestAnimationFrame(step); };
    hold.onpointerup = hold.onpointerleave = hold.onpointercancel = stop;
    hold.oncontextmenu = (e) => e.preventDefault();
  }
  function finish() {
    const first = !S.best && !S.coins && !S.xp;
    S.profile = { ...P0, athlete: P0.act === 3 || P0.goal === 'sport' }; S.onboarded = true; P0 = null; ob = 0; obBuilt = false; v.onclick = null; save(); rollover();
    confetti(60); sfx('level'); show('home');
    if (first) setTimeout(() => earn(50, "welcome gift from capi 🎉"), 500);
  }
  v.onclick = (e) => {
    const b = e.target.closest('button'); if (!b || S.onboarded) return;
    if (b.dataset.nb) { if (!b._held) { const el = $('#' + b.dataset.nb); el._set(+el.value + +b.dataset.d); sfx('tap'); } b._held = false; return; }
    if (b.dataset.sex) { P0.sex = b.dataset.sex; sfx('tap'); onboard(); }
    if (b.dataset.goal) { P0.goal = b.dataset.goal; sfx('tap'); onboard(); }
    if (b.dataset.act) { P0.act = +b.dataset.act; sfx('tap'); onboard(); }
    if (b.dataset.diet) { P0.diet = P0.diet.includes(b.dataset.diet) ? P0.diet.filter((x) => x !== b.dataset.diet) : [...P0.diet, b.dataset.diet]; sfx('tap'); onboard(); }
    if (b.id === 'bk') { if (ob === last) obBuilt = false; ob--; onboard(); }
    if (b.id === 'nx') {
      if ($('#nm')) P0.name = $('#nm').value.trim().slice(0, 20);
      sfx('tap'); ob++; onboard();
    }
  };
}

// tabs + the big + in the middle
$$('#tabs [data-tab]').forEach((b) => b.onclick = () => { sfx('tap'); show(b.dataset.tab); });
$('#plus').onclick = () => { sfx('tap'); const ov = sheet(`<h2>what do you want to add?</h2><div class="acts3 big"><button class="act a-food" data-k="f"><span>📸</span>food</button><button class="act a-ex" data-k="e"><span>💪</span>exercise</button><button class="act a-water" data-k="w"><span>💧</span>+1 water</button></div>`);
  ov.addEventListener('click', (e) => { const b = e.target.closest('[data-k]'); if (!b) return; ov.close(); const k = b.dataset.k; if (k === 'f') addFood(); else if (k === 'e') camReps(); else { addCup(1, b); toast('+1 cup of water 💧'); show(); } }); };
// DEMO / design export (2026-12-15): ?screen=home|add|score|log|exercise|reps|rewards|code|box|levelup|perfect|plan-make|plan-week|recipe|progress|settings
// opens that screen with example data (not saved), so each one can be imported into Figma
const DEMO = new URLSearchParams(location.search).get('screen');
if (DEMO) {
  const k = todayKey();
  S = { ...fresh(), onboarded: true, profile: { name: 'leo', age: 14, sex: 'boy', h: 165, w: 55, goal: 'muscle', act: 2, diet: [], likes: '', athlete: false },
    coins: 2350, xp: 700, streak: 6, best: 9, stage: 1, goodRun: 6, lastDay: k, owned: ['default', 'runner', 'chef', 'boxer'], outfit: null, boxes: 1, settings: { sound: false, remind: true },
    badges: ['s3', 'veg', 'water', 'rainbow'], codes: [{ id: 'd2', code: 'HSF-7KQ2ZD', at: k }], favs: { banana: 5, egg: 4, 'greek yoghurt': 3 }, weights: [], stats: { ...fresh().stats, fv: 30 } };
  const mk = (slot, names, photo) => { const it = names.map((n) => FOODS.find((f) => f.name === n)); const m = { slot, items: it.map((f) => ({ name: f.name, em: f.em, cat: f.cat, fv: f.fv, kcal: f.kcal })), at: 0, photo: null };
    for (const x of ['kcal', 'p', 'c', 'f', 'fib', 'sug', 'salt', 'fv']) m[x] = it.reduce((a, f) => a + f[x], 0); m.score = scoreMeal(m, { p: 0, fv: 0 }, targets(k) || { kcal: 2400, p: 55 }); return m; };
  for (let i = 1; i <= 13; i++) { const kk = addDays(k, -i); S.days[kk] = { meals: [mk('breakfast', ['porridge', 'banana']), mk('lunch', ['sandwich', 'apple']), mk('dinner', i % 3 ? ['stir fry'] : ['pizza slice', 'salad'])], water: 5 + (i % 4), steps: 6000 + i * 300, ex: [], quests: [], good: i % 4 !== 0, perfect: i === 3, bonus: {} }; }
  const d = day(k); d.water = 5; d.steps = 6200; d.ex = [{ em: '⚽', name: 'football', mins: 45, kcal: 290 }]; d.quests = ['water6'];
  d.meals = [mk('breakfast', ['porridge', 'greek yoghurt', 'blueberries']), mk('lunch', ['chicken breast', 'rice', 'salad'])];
  S.plan = makePlan({ budget: 2, quick: false, fridge: 'eggs pasta' });
  const scr = DEMO;
  const tabFor = { home: 'home', add: 'home', score: 'home', log: 'log', exercise: 'log', reps: 'log', rewards: 'rewards', code: 'rewards', box: 'rewards', levelup: 'rewards', perfect: 'home', 'plan-make': 'plans', 'plan-week': 'plans', recipe: 'plans', progress: 'plans', settings: 'home' }[scr] || 'home';
  if (scr === 'plan-make') S.plan = null;
  if (scr === 'progress') plansSeg = 'prog';
  show(tabFor);
  window.earn = () => {}; window.sfx = () => {}; window.confetti = () => {};
  ({ add: () => addFood([FOODS.find((f) => f.name === 'banana'), FOODS.find((f) => f.name === 'greek yoghurt')]),
    score: () => { const m = mk('snack', ['banana', 'greek yoghurt']); reveal(m, r0(m.score / 2), false); },
    exercise: addExercise, reps: camReps, code: () => showCode('d2'), levelup: () => levelUp(4),
    box: () => sheet(`<div class="reveal"><img src="img/chef.webp" style="width:120px"><h2 style="margin:10px 0">uncommon outfit: chef!</h2><button class="btn gold">yay!</button></div>`, 'center'),
    perfect: () => sheet(`<div class="reveal"><img src="img/party.webp" alt=""><div class="big" style="font-size:56px">💯 perfect day!</div><p class="tip">+100 coins and a mystery box ❓</p><button class="btn gold">collect</button></div>`, 'center'),
    recipe: () => recipe(RECIPES[0]), settings }[scr] || (() => {}))();
} else { rollover(); show('home'); }
// reminders while the app is open (the real app sends phone notifications)
setInterval(() => {
  if (!S.settings.remind || !S.onboarded) return;
  const h = now().getHours(), m = now().getMinutes(), d = day(), k = `${todayKey()}-${h}`;
  if (m !== 0 || S._r === k) return; S._r = k;
  const msg = [8, 12, 18].includes(h) ? `${h === 8 ? 'breakfast' : h === 12 ? 'lunch' : 'dinner'} time! log it for points 🍽️` : [10, 14, 16].includes(h) && d.water < targets().water ? 'water break! 💧' : h === 20 && !d.good ? 'streak saver: a few goals left today 🔥' : null;
  if (msg) { toast(msg); if (window.Notification && Notification.permission === 'granted') try { new Notification('Health Scroll Food', { body: msg, icon: 'img/icon.png' }); } catch (e) {} }
}, 30000);


// ---- Capi icon pictures (2026-12-15): swap these emoji for the drawn icons everywhere on screen ----
const EMO_IC = { '🏠': 'home', '📝': 'log', '🎁': 'rewards', '📅': 'plans', '💧': 'water', '🍗': 'protein', '🔥': 'flame',
  '💪': 'exercise', '🏋️': 'exercise', '🏋': 'exercise', '⭐': 'level', '📈': 'progress', '⚙️': 'settings', '⚙': 'settings',
  '📷': 'camera', '📸': 'camera', '❓': 'box', '🪙': 'coin', '🎟️': 'ticket', '🎫': 'ticket',
  '🍚': 'carbs', '🥑': 'fats', '⚡': 'energy', '🌾': 'fibre', '🍬': 'sugar', '🥦': 'veg', '🏃': 'exercise', '👟': 'steps',
  '🍽️': 'meals', '🍽': 'meals', '✅': 'done', '💚': 'health', '❤️': 'fav', '❤': 'fav',
  '🍎': 'apple', '🍌': 'banana', '🍊': 'orange', '🍇': 'grapes', '🍓': 'strawberry', '🫐': 'blueberries', '🥕': 'carrot', '🥗': 'salad', '🥒': 'cucumber', '🌽': 'corn', '🫛': 'peas', '🍅': 'tomato', '🥚': 'egg', '🐟': 'fish', '🥩': 'steak', '🧈': 'butter', '🫘': 'beans', '🥛': 'milk', '🧀': 'cheese', '🥣': 'porridge', '🍞': 'toast', '🍝': 'pasta', '🌯': 'wrap', '🥔': 'potato', '🥪': 'sandwich', '🍕': 'pizza', '🍔': 'burger', '🍟': 'fries', '🍣': 'sushi', '🍜': 'ramen', '🥘': 'stew', '🍛': 'curry', '🍫': 'chocolate', '🍪': 'cookie', '🥜': 'peanuts', '🍿': 'popcorn', '🍨': 'icecream', '🍦': 'icecream', '🍰': 'cake', '🥙': 'kebab', '🥤': 'soda', '🧃': 'juice', '☕': 'cocoa', '🍳': 'pan', '🫓': 'flatbread', '🌶️': 'chili', '🌶': 'chili', '🧊': 'ice', '🌱': 'sprout', '✨': 'sparkles', '🌈': 'rainbow', '🌟': 'star2', '⚽': 'football', '🏀': 'basketball', '🚴': 'cycling', '🏊': 'swimming', '💃': 'dancing', '🧘': 'yoga', '🎾': 'tennis', '🥊': 'boxing', '🚶': 'walking', '🛹': 'skate', '👩‍🍳': 'chef', '🤖': 'robot', '🏆': 'trophy', '🥇': 'gold', '🥈': 'silver', '🥉': 'bronze', '🏅': 'medal', '👑': 'crown', '💯': 'hundred', '🎉': 'party', '🎮': 'game', '🎬': 'film', '👕': 'shirt', '🛒': 'cart', '🧺': 'basket', '⚔️': 'swords', '⚔': 'swords', '⚖️': 'scales', '⚖': 'scales', '🏷️': 'tag', '🏷': 'tag', '🔒': 'lock', '👀': 'eyes', '🔄': 'refresh', '📊': 'chart', '👨‍👩‍👧': 'family', '🤝': 'handshake', '📤': 'share', '👤': 'person', '🔔': 'bell', '💎': 'diamond', '☁️': 'cloud', '☁': 'cloud', '✉️': 'mail', '✉': 'mail', '🧪': 'test', '📉': 'down', '👋': 'wave', '👦': 'boy', '👧': 'girl', '🙂': 'smile', '🛋️': 'sofa', '🛋': 'sofa', '🐦': 'bird', '🚫': 'no', '🍃': 'leaf' };
const EMO_RE = new RegExp(Object.keys(EMO_IC).sort((a, b) => b.length - a.length).join('|'), 'g');
function emo(e) { return `<img class="emo" src="img/ic/${EMO_IC[e]}.webp?v=ic3" alt="">`; }
function swapEmoji(root) {
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: (n) => {
    const p = n.parentNode; if (!p || /^(SCRIPT|STYLE|TEXTAREA|OPTION|TITLE)$/.test(p.nodeName)) return NodeFilter.FILTER_REJECT;
    EMO_RE.lastIndex = 0; return EMO_RE.test(n.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT; } });
  const hits = []; while (w.nextNode()) hits.push(w.currentNode);
  for (const n of hits) {
    const span = document.createElement('span'); span.className = 'emo-wrap';
    span.innerHTML = n.nodeValue.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])).replace(EMO_RE, emo);
    n.replaceWith(...span.childNodes);
  }
}
swapEmoji(document.body);
new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) {
  if (n.nodeType === 1) swapEmoji(n); else if (n.nodeType === 3 && n.parentNode) swapEmoji(n.parentNode); } })
  .observe(document.body, { childList: true, subtree: true });

// ── moving pictures (2026-12-16): LottieFiles loops made in Lottie Creator from these same pictures (img/lottie/*.json).
// Each one is laid exactly over its <img> and the picture hides once the Lottie is ready. Scene 600x600, picture 400 px on its
// long side, bottom-centre at (300, 540). The JSONs point at the app's own pictures (../NAME.webp), so they are tiny.
const LOT_CAPI = new Set(["astronaut", "banana", "basketball", "bodybuilder", "boxer", "cheer", "chef", "default", "detective", "dino", "gamer", "head", "ninja", "party", "punk", "robot", "runner", "santa", "snowboarder", "superhero", "surfer", "swimmer", "wave", "wizard", "yoga"]), LOT_IC = new Set(["box", "camera", "coin", "energy", "exercise", "flame", "level", "water"]);
const LOT_IC_WHERE = '.act img.emo, .pill img, .ob-t img.emo, .ob-reward img, .hero-em img.emo';
const LOT_FOOD = new Set(["apple", "banana", "beans", "blueberries", "burger", "butter", "cake", "carbs", "carrot", "cheese", "chili", "chocolate", "cocoa", "cookie", "corn", "cucumber", "curry", "egg", "fats", "fibre", "fish", "flatbread", "fries", "grapes", "icecream", "juice", "kebab", "milk", "orange", "pan", "pasta", "peanuts", "peas", "pizza", "popcorn", "porridge", "potato", "protein", "ramen", "salad", "sandwich", "soda", "steak", "stew", "strawberry", "sugar", "sushi", "toast", "tomato", "veg", "wrap"]);   // food + nutrient icons move wherever they are (not tiny ones in a line of text)
const lotAnims = new Set();
// only play the ones on screen (a food list can have 50 of them)
const lotSeen = new IntersectionObserver((es) => es.forEach((e) => { const a = [...lotAnims].find((x) => x._box === e.target); e.target._off = !e.isIntersecting; if (a && a.isLoaded) e.isIntersecting ? a.play() : a.pause(); }));
function lotFor(img) {
  const src = img.getAttribute('src') || '';
  let m = src.match(/(?:^|\/)img\/ic\/([a-z]+)\.webp/); if (m) return (LOT_IC.has(m[1]) && img.matches(LOT_IC_WHERE)) || (LOT_FOOD.has(m[1]) && img.offsetWidth >= 14) ? 'ic-' + m[1] : null;
  m = src.match(/(?:^|\/)img\/([a-z]+)\.webp/); return m && LOT_CAPI.has(m[1]) ? m[1] : null;
}
function lotOver(img) {
  if (img._lot || !window.lottie || img.closest('.still-lot')) return;
  const n = lotFor(img); if (!n) return;
  if (!img.complete || !img.naturalWidth) { img.addEventListener('load', () => lotOver(img), { once: true }); return; }
  img._lot = 1;
  const par = img.parentElement; if (getComputedStyle(par).position === 'static') par.style.position = 'relative';
  const box = document.createElement('div'); box.className = 'still-lot'; img.after(box);
  const place = () => {
    const cs = getComputedStyle(img), px = (p) => parseFloat(cs[p]) || 0, nw = img.naturalWidth, nh = img.naturalHeight;
    const cw = img.clientWidth - px('paddingLeft') - px('paddingRight'), ch = img.clientHeight - px('paddingTop') - px('paddingBottom');
    if (cw <= 0 || ch <= 0) return;
    const f = Math.min(cw / nw, ch / nh), dw = nw * f, dh = nh * f;
    const x0 = img.offsetLeft + px('borderLeftWidth') + px('paddingLeft') + (cw - dw) / 2, y0 = img.offsetTop + px('borderTopWidth') + px('paddingTop') + (ch - dh) / 2;
    const q = dw / (400 * nw / Math.max(nw, nh));
    Object.assign(box.style, { width: 600 * q + 'px', height: 600 * q + 'px', left: x0 + dw / 2 - 300 * q + 'px', top: y0 + dh - 540 * q + 'px' });
  };
  place(); new ResizeObserver(place).observe(img);
  const anim = lottie.loadAnimation({ container: box, renderer: 'svg', loop: true, autoplay: true, path: `img/lottie/${n}.json?v=${BUILD}`, rendererSettings: { preserveAspectRatio: 'xMidYMid meet' } });
  anim._box = box; lotAnims.add(anim); lotSeen.observe(box);
  anim.addEventListener('DOMLoaded', () => { place(); img.style.visibility = 'hidden'; anim.goToAndPlay(Math.floor(Math.random() * anim.totalFrames), true); if (box._off) anim.pause(); });
  anim.addEventListener('data_failed', () => { box.remove(); lotAnims.delete(anim); img.style.visibility = ''; });
}
document.querySelectorAll('img').forEach(lotOver);
new MutationObserver((ms) => {
  lotAnims.forEach((a) => { if (!a._box.isConnected) { lotSeen.unobserve(a._box); a.destroy(); lotAnims.delete(a); } });
  for (const m of ms) for (const el of m.addedNodes) if (el.nodeType === 1) (el.tagName === 'IMG' ? [el] : el.querySelectorAll('img')).forEach(lotOver);
}).observe(document.body, { childList: true, subtree: true });
