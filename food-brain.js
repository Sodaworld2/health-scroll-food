// ===== Capi's food brain (2026-12-17): reads what you type ("2 eggs, toast and a glass of milk") and works out
// which foods and how much, from food-db.json (7,000+ foods from the USDA's free FoodData Central, values per 100 g).
// Everything runs on the phone: no server, no account, works offline once loaded.
//   FoodBrain.load()            -> Promise (fetches the food list once)
//   FoodBrain.parse(text)       -> [{ text, item, grams, amount, sure }]   item = { name, em, cat, kcal, p, c, f, fib, sug, salt, fv, serving }
//                                  or { text, unknown: true } when no food matched
//   FoodBrain.search(text, n)   -> [{ name, em, cat, grams, amount, item }]  foods whose names match, best first
//   FoodBrain.find(text)        -> foods named in a sentence (for the photo reader): [{ text, item, grams, amount }]
(function () {
  let DB = null, loading = null, TOK = null;
  const BUILD = (window.BUILD || '');
  function load() {
    if (DB) return Promise.resolve(DB);
    loading ||= fetch('food-db.json?v=' + BUILD).then((r) => r.json()).then((d) => {
      DB = d; TOK = d.foods.map((f) => {
        const low = f[0].toLowerCase().replace(/\(.*?\)/g, ' '), first = low.split(',')[0];
        return { all: new Set(words(low).map(stem)), first: new Set(words(first).map(stem)), n: words(low).length, low };
      });
      return d;
    }).catch((e) => { loading = null; throw e; });
    return loading;
  }

  // ── words ──
  const words = (s) => s.toLowerCase().match(/[a-z0-9&'%]+/g) || [];
  const stem = (w) => w.length < 4 ? w : w.replace(/ies$/, 'y').replace(/(ch|sh|x|ss|o)es$/, '$1').replace(/([^s])s$/, '$1');
  const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
    couple: 2, pair: 2, few: 3, several: 3, some: 1, dozen: 12, half: 0.5, quarter: 0.25, third: 1 / 3 };
  const SIZE = { tiny: 0.5, small: 0.7, little: 0.7, medium: 1, normal: 1, regular: 1, large: 1.3, big: 1.3, huge: 1.6, giant: 1.8, massive: 1.8 };
  // unit -> [grams for 1, word to look for in the food's own portions]
  const UNIT = {
    g: [1], gram: [1], grams: [1], gr: [1], kg: [1000], kilo: [1000], mg: [0.001], oz: [28.35], ounce: [28.35], ounces: [28.35], lb: [453.6], lbs: [453.6], pound: [453.6],
    ml: [1], millilitre: [1], milliliter: [1], cl: [10], l: [1000], litre: [1000], liter: [1000], pint: [568],
    tbsp: [15, 'tbsp'], tablespoon: [15, 'tbsp'], tsp: [5, 'tsp'], teaspoon: [5, 'tsp'], spoon: [15, 'tbsp'], spoonful: [15, 'tbsp'],
    cup: [240, 'cup'], glass: [250, 'glass'], mug: [250, 'mug'], bowl: [250, 'bowl'], plate: [300, 'plate'], handful: [30, 'handful'],
    slice: [30, 'slice'], piece: [null, 'piece'], can: [330, 'can'], tin: [330, 'can'], bottle: [500, 'bottle'], bar: [50, 'bar'],
    scoop: [66, 'scoop'], serving: [null, ''], portion: [null, ''], pack: [null, 'pack'], packet: [null, 'pack'], bag: [null, 'bag'], pot: [150, 'pot'],
    carton: [250, 'carton'], box: [null, 'box'], sandwich: [null, 'sandwich'], rasher: [null, 'rasher'], fillet: [null, 'fillet'],
  };
  const unitOf = (w) => UNIT[w] ? w : UNIT[w.replace(/e?s$/, '')] ? w.replace(/e?s$/, '') : null;
  const FILL = new Set(['of', 'the', 'my', 'some', 'bit', 'lots', 'lot', 'i', 'ate', 'had', 'eaten', 'drank', 'for', 'breakfast', 'lunch', 'dinner', 'tea', 'snack', 'just', 'like', 'about', 'around', 'roughly', 'approx', 'x']);

  const num = (s) => { s = s.replace('½', '.5').replace('¼', '.25').replace('¾', '.75'); if (/^\d+\/\d+$/.test(s)) { const [a, b] = s.split('/'); return +a / +b; } return +s; };

  // ── which food? ──
  function aliasFor(phrase) {
    const A = DB.alias; if (A[phrase]) return [phrase, 1];
    const st = words(phrase).map(stem).join(' ');
    for (const k in A) if (words(k).map(stem).join(' ') === st) return [k, 1];
    let best = null, bestLeft = 99;   // the everyday word inside the phrase that leaves least over ("grilled chicken breast" -> "chicken breast")
    const qs = st.split(' ');
    for (const k in A) {
      const kk = words(k).map(stem); if (!(' ' + st + ' ').includes(' ' + kk.join(' ') + ' ')) continue;
      const left = qs.filter((w) => !kk.includes(w) && !COOK.has(w)).length;
      if (left < bestLeft || (left === bestLeft && k.length > best.length)) { best = k; bestLeft = left; }
    }
    return best ? [best, 0.8] : null;
  }
  const ODD = ['human', 'indian', 'buffalo', 'sheep', 'goat', 'imitation', 'emu', 'ostrich', 'bear', 'moose', 'elk', 'caribou', 'seal', 'whale', 'squirrel', 'raccoon', 'beaver', 'opossum', 'by-product', 'infant', 'formula', 'giblet', 'liver', 'kidney', 'brain', 'tongue', 'heart', 'lung', 'spleen', 'variety', 'tripe', 'restaurant', 'latino', 'chinese', 'mexican', 'family'];
  const BAD = ['dry', 'dehydrated', 'powder', 'unprepared', 'mix', 'babyfood', 'frozen', 'canned', 'flour', 'concentrate', 'uncooked', 'raw', 'nfs', 'school', 'industrial'];
  function scoreAll(phrase) {
    const q = words(phrase).map(stem).filter((w) => !FILL.has(w)).map((w) => SYN[w] || w); if (!q.length) return [];
    const res = [];
    for (let i = 0; i < TOK.length; i++) {
      const T = TOK[i]; let s = 0, miss = 0;
      for (const w of q) {
        if (T.first.has(w)) s += 2; else if (T.all.has(w)) s += 1;
        else if (w.length > 3 && [...T.all].some((t) => t.startsWith(w))) s += 0.6; else miss++;
      }
      if (miss === q.length) continue;
      s -= miss * 1.5 + T.n * 0.05;
      const cat = DB.foods[i][1];
      for (const b of BAD) if (T.all.has(b) && !q.includes(b) && !(b === 'raw' && (cat === 'fruit' || cat === 'veg'))) s -= 0.6;
      for (const b of ODD) if (T.all.has(b) && !q.includes(b)) s -= 2;
      res.push([s, i]);
    }
    return res.sort((a, b) => b[0] - a[0]);
  }

  // ── a food + an amount -> an item the app can log ──
  const NOISE = /^(commercially prepared|enriched|unenriched|without (added )?salt|with (added )?salt|regular|all commercial varieties|year round average|includes .*|with added .*|ready-to-eat|ready-to-serve|fluid|separable lean and fat|choice|select|all grades|meat only|solids and liquids)$/;
  function nice(d) {
    const parts = d.toLowerCase().replace(/\(.*?\)/g, '').split(',').map((x) => x.trim()).filter((x) => x && !NOISE.test(x));
    return parts.slice(0, 3).join(', ').replace(/\s+/g, ' ');
  }
  function item(i, grams, amount, name) {
    const [d, cat, em, kcal, p, c, f, fib, sug, salt] = DB.foods[i], k = grams / 100, r1 = (x) => Math.round(x * k * 10) / 10;
    const isFv = (cat === 'fruit' || cat === 'veg') && !/potato|fries|chips|juice|jam|pie/.test(d.toLowerCase());
    const juice = /juice|smoothie/.test(d.toLowerCase());
    return { name: name || nice(d), em, cat: cat === 'extra' ? 'snack' : cat, kcal: Math.round(kcal * k), p: r1(p), c: r1(c), f: r1(f), fib: r1(fib), sug: r1(sug), salt: r1(salt),
      fv: isFv ? Math.min(2, Math.round(grams / 80 * 2) / 2) : juice ? 1 : 0, serving: `${amount} · ${Math.round(grams)} g`, grams: Math.round(grams), usda: d };
  }
  function portionGrams(i, want) {   // the food's own USDA portions: "1 cup" = 158 g
    const por = DB.foods[i][10] || [];
    const hit = want ? por.find(([l]) => l.toLowerCase().includes(want)) : por[0];
    if (!hit) return null;
    if (!want) return hit[1];
    const n = num((hit[0].match(/^[\d.\/]+/) || ['1'])[0]) || 1;
    return hit[1] / n;
  }

  // ── one piece of text: "2 large eggs", "200g rice", "a bowl of cereal" ──
  function one(seg) {
    const t = seg.toLowerCase().replace(/(\d)([a-z])/g, '$1 $2').replace(/[½¼¾]/g, (m) => ' ' + m).trim();
    let w = t.match(/[\d.\/½¼¾]+|[a-z&'%-]+/g) || [];
    let qty = null, unit = null, size = 1, explicitG = null; const food = [], sizeW = [];
    for (let j = 0; j < w.length; j++) {
      const x = w[j];
      if (/^[\d.\/½¼¾]+$/.test(x)) { const v = num(x); if (!isNaN(v)) { if (qty != null && v < 1) qty += v; else if (qty == null) qty = v; else qty *= v; } continue; }
      if (x === 'half' && (qty == null)) { qty = 0.5; continue; }
      if (NUM[x] != null && (qty == null || x === 'half') && food.length === 0) { qty = qty == null ? NUM[x] : qty * NUM[x]; continue; }
      if (SIZE[x] && food.length === 0) { size = SIZE[x]; sizeW.push(x); continue; }
      const u = unitOf(x);
      if (u && (food.length === 0 || qty != null) && !(u === 'sandwich' && food.length)) {
        if (UNIT[u][0] && !UNIT[u][1]) explicitG = (qty ?? 1) * UNIT[u][0]; else unit = u;
        continue;
      }
      if (FILL.has(x) && food.length === 0) continue;
      food.push(x);
    }
    let phrase = food.join(' ').replace(/^(of|a|an)\s+/, '').trim();
    if (sizeW.length && DB.alias[sizeW.join(' ') + ' ' + phrase]) { phrase = sizeW.join(' ') + ' ' + phrase; size = 1; }   // "big mac" is a food, not a big mac
    if (!phrase) return null;
    let al = aliasFor(phrase);
    if (al && al[1] < 1) {   // only part of it is an everyday word ("lentil soup" has "lentils"): a closer database food wins
      const extra = words(phrase).map(stem).filter((w) => !words(al[0]).map(stem).includes(w) && !COOK.has(w));
      const top = extra.length ? scoreAll(phrase)[0] : null;
      if (top && top[0] >= 2.4 && extra.map((w) => SYN[w] || w).every((w) => TOK[top[1]].all.has(w))) al = null;
    }
    let i, grams, amount, name, sure;
    if (al) { const [word, s] = al; [i, grams, amount] = DB.alias[word]; name = s === 1 ? phrase : word; sure = s; }
    else { const top = scoreAll(phrase)[0]; if (!top || top[0] < 1) return { text: seg.trim(), unknown: true }; i = top[1]; sure = Math.min(0.75, top[0] / 6); name = null;
      grams = portionGrams(i) || 100; amount = (DB.foods[i][10]?.[0]?.[0]) || '100 g'; }
    // the amount
    if (explicitG != null) { grams = explicitG; amount = (qty ?? 1) + ' ' + (t.match(/\b(kg|g|ml|l|oz|lb|cl)\b/)?.[0] || 'g'); }
    else if (unit) {
      const [g1, look] = UNIT[unit];
      const per = (look && portionGrams(i, look)) || (look && amount.includes(look) ? grams / (num((amount.match(/^[\d.\/]+/) || ['1'])[0]) || 1) : null) || g1 || grams;
      grams = per * (qty ?? 1) * size; amount = `${fmt(qty ?? 1)} ${unit}${(qty ?? 1) > 1 ? 's' : ''}`;
    } else if (qty != null && qty < 1 && WHOLE[name || '']) { grams = WHOLE[name] * qty; amount = `${fmt(qty)} ${name}`;
    } else if ((qty != null && qty !== 1) || size !== 1) {
      const n = num((amount.match(/^[\d.\/]+/) || ['1'])[0]) || 1;      // "6 nuggets" = 96 g -> 1 nugget = 16 g
      const per = /^(half|1 )?(portion|bowl|plate|cup|glass|mug|can|bag|bottle|pot|slice|small|medium)/.test(amount) && n === 1 ? grams : grams / n;
      grams = per * (qty ?? 1) * size; amount = `${fmt(qty ?? 1)}${size !== 1 ? ' ' + Object.keys(SIZE).find((k) => SIZE[k] === size) : ''} × ${name || nice(DB.foods[i][0]).split(',')[0]}`;
    }
    return { text: seg.trim(), item: item(i, grams, amount, name), grams: Math.round(grams), amount, sure };
  }
  const SYN = { fry: 'fried', yoghurt: 'yogurt', courgette: 'zucchini', aubergine: 'eggplant', crisp: 'chip', prawn: 'shrimp', mince: 'ground', biscuit: 'cookie', sweetcorn: 'corn', jelly: 'gelatin' };
  const COLOUR = new Set(['orange', 'lime', 'peach', 'plum', 'cherry', 'chocolate', 'lemon', 'cream', 'butter', 'pepper', 'ham']);
  const COOK = new Set(['grilled', 'roast', 'roasted', 'fried', 'baked', 'boiled', 'steamed', 'fresh', 'homemade', 'cooked', 'plain', 'hot', 'cold', 'warm', 'sliced', 'chopped', 'mashed', 'toasted', 'whole']);
  const WHOLE = { pizza: 880, 'pepperoni pizza': 880, cake: 760, 'chocolate cake': 760, pie: 1000, watermelon: 4500, melon: 1000 };   // "half a pizza" = half of a whole one
  const fmt = (q) => q === 0.5 ? '½' : q === 0.25 ? '¼' : Math.round(q * 100) / 100;

  // ── a whole sentence: split it into foods ──
  function parse(text) {
    if (!DB || !text.trim()) return [];
    let s = ' ' + text.toLowerCase().replace(/[!?]/g, ' ') + ' ';
    // "2 eggs 1 toast" -> "2 eggs, 1 toast" (but keep "chicken 200g" together)
    s = s.replace(/([a-z])\s+(?=\d+(?:[.\/]\d+)?\s*(?!g\b|kg\b|ml\b|l\b|oz\b|lb\b|grams?\b)[a-z])/g, '$1, ');
    const parts = s.split(/(\s*(?:,|;|\+|&(?![a-z])|\n|\band\b|\bwith\b|\bplus\b|\balso\b|\bthen\b|\bon\b)\s*)/);
    const segs = [];
    for (let k = 0; k < parts.length; k += 2) {
      const seg = parts[k].trim(); if (!seg) continue;
      const prev = segs[segs.length - 1], joiner = parts[k - 1]?.trim();
      // keep dishes whole: "mac and cheese", "fish and chips"
      if (prev && joiner && /^(and|with|&)$/.test(joiner) && DB.alias[(prev + ' ' + joiner + ' ' + seg).replace(/\s+/g, ' ')]) { segs[segs.length - 1] = prev + ' ' + joiner + ' ' + seg; continue; }
      // a bare amount belongs to the food before it: "rice 200g"
      if (prev && /^[\d.\/\s]*(g|kg|ml|l|oz|grams?)?$/.test(seg)) { segs[segs.length - 1] = seg + ' ' + prev; continue; }
      segs.push(seg);
    }
    return segs.map(one).filter(Boolean);
  }

  function search(text, n = 12) {
    if (!DB) return [];
    const q = text.toLowerCase().trim(); if (!q) return [];
    const out = [], seen = new Set();
    for (const k in DB.alias) if (k.startsWith(q) || (q.length > 2 && k.includes(q))) {
      const [i, g, a] = DB.alias[k]; if (seen.has(i + k)) continue; seen.add(i + k);
      out.push({ name: k, em: DB.foods[i][2], grams: g, amount: a, item: item(i, g, a, k) });
      if (out.length >= 6) break;
    }
    for (const [, i] of scoreAll(q).slice(0, n)) {
      if (out.some((o) => o.item.usda === DB.foods[i][0])) continue;
      const g = portionGrams(i) || 100, a = DB.foods[i][10]?.[0]?.[0] || '100 g';
      out.push({ name: nice(DB.foods[i][0]), em: DB.foods[i][2], grams: g, amount: a, item: item(i, g, a) });
      if (out.length >= n) break;
    }
    return out;
  }

  // foods named anywhere in a sentence, e.g. the photo reader's "a plate of rice with grilled chicken and two eggs"
  function find(sentence) {
    if (!DB) return [];
    const toks = words(sentence).map(stem), keys = Object.keys(DB.alias).sort((a, b) => b.length - a.length);
    const foodWord = new Set(keys.flatMap((k) => words(k).map(stem)));
    const used = new Array(toks.length).fill(false), found = [], got = new Set();
    for (const k of keys) {
      const kk = words(k).map(stem);
      for (let i = 0; i + kk.length <= toks.length; i++) {
        if (kk.some((w, j) => toks[i + j] !== w || used[i + j])) continue;
        const next = toks[i + kk.length];
        if (COLOUR.has(kk.join(' ')) && next && foodWord.has(next)) continue;      // "orange carrots": orange is a colour here
        kk.forEach((_, j) => { used[i + j] = true; });
        const r0 = one(k); if (!r0 || r0.unknown) continue;
        const key = r0.item.usda; if (got.has(key)) continue;                     // "two eggs ... next to the eggs" = the same eggs
        got.add(key);
        // how many: a number word up to 3 words before ("two white eggs")
        const back = toks.slice(Math.max(0, i - 3), i).reverse().find((w) => /^\d+$/.test(w) || ['two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'couple', 'few', 'several', 'half'].includes(w));
        const r = back ? one(back + ' ' + k) : r0;
        found.push(r && !r.unknown ? r : r0);
      }
    }
    return found;
  }

  window.FoodBrain = { load, parse, search, find, get ready() { return !!DB; } };
})();
