// ===== Capi's food reader (2026-12-15): a small picture AI (Apple's MobileCLIP, ~12 MB) runs ON the phone.
// It compares your photo with "food words" worked out ahead of time (food-words.json) and says what's on the plate.
// Nothing is uploaded. FoodAI.read(imgOrCanvas) → [{ name, sure }] best first ([] = no food seen)
(function () {
  let ready = null;
  function load() {
    if (ready) return ready;
    ready = (async () => {
      const T = await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.1');
      T.env.allowLocalModels = false;
      const [proc, model, words] = await Promise.all([
        T.AutoProcessor.from_pretrained('Xenova/mobileclip_s0'),
        T.CLIPVisionModelWithProjection.from_pretrained('Xenova/mobileclip_s0', { dtype: window.__aiDtype || 'fp16' }),
        fetch('food-words.json?v=ai2').then((r) => r.json()),
      ]);
      return { T, proc, model, words };
    })();
    ready.catch(() => { ready = null; });
    return ready;
  }
  async function read(canvas) {
    const { T, proc, model, words } = await load();
    const img = T.RawImage.fromCanvas(canvas);
    const { image_embeds } = await model(await proc(img));
    const v = image_embeds.normalize().tolist()[0];
    const dot = (e) => e.reduce((a, x, i) => a + x * v[i], 0);
    const names = Object.keys(words.foods);
    const sims = names.map((n) => dot(words.foods[n]));
    const notBest = Math.max(...words.not.map(dot));
    // softmax over foods + "not food" (CLIP's usual ×100 sharpness)
    const all = [...sims, notBest], mx = Math.max(...all), ex = all.map((s) => Math.exp(100 * (s - mx))), sum = ex.reduce((a, b) => a + b, 0);
    const p = ex.map((x) => x / sum);
    if (p[p.length - 1] > 0.5) return [];                                   // looks more like "not food"
    return names.map((name, i) => ({ name, sure: p[i], sim: sims[i] })).sort((a, b) => b.sure - a.sure).slice(0, 5);
  }
  window.FoodAI = { load, read };
})();
