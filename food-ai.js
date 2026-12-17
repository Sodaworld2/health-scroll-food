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
  // ── capi's SMART EYES (2026-12-17): Florence-2, a small vision AI (~360 MB, downloaded once, then cached by the browser).
  // It writes what's in the photo ("two hard boiled eggs and a pile of carrots"); FoodBrain.find() turns that into foods + amounts.
  // Runs on the phone's graphics chip (WebGPU): ~2 s a photo. Without WebGPU it would take 30 s+, so it's only offered with it.
  const FLO = 'onnx-community/Florence-2-base-ft', FLO_DT = { embed_tokens: 'fp16', vision_encoder: 'fp16', encoder_model: 'q4', decoder_model_merged: 'q4' };
  let flo = null;
  const smart = {
    get can() { return !!navigator.gpu; },
    get on() { return localStorage.getItem('hsf-smart-eyes') === '1'; },
    load(onProgress) {
      if (flo) return flo;
      const got = {};
      flo = (async () => {
        if (!navigator.gpu || !(await navigator.gpu.requestAdapter())) throw new Error('no WebGPU');
        const T = await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.1');
        const progress_callback = (e) => { if (e.status === 'progress' && e.total) { got[e.file] = [e.loaded, e.total]; const v = Object.values(got);
          onProgress?.(v.reduce((a, x) => a + x[0], 0) / 1e6, 357); } };
        const [model, proc, tok] = await Promise.all([
          T.Florence2ForConditionalGeneration.from_pretrained(FLO, { dtype: FLO_DT, device: 'webgpu', progress_callback }),
          T.AutoProcessor.from_pretrained(FLO), T.AutoTokenizer.from_pretrained(FLO)]);
        localStorage.setItem('hsf-smart-eyes', '1');
        return { T, model, proc, tok };
      })();
      flo.catch(() => { flo = null; });
      return flo;
    },
    async describe(canvas) {
      const { T, model, proc, tok } = await smart.load();
      const img = T.RawImage.fromCanvas(canvas), task = '<MORE_DETAILED_CAPTION>';
      const ids = await model.generate({ ...(await proc(img, proc.construct_prompts(task))), max_new_tokens: 70 });
      return proc.post_process_generation(tok.batch_decode(ids, { skip_special_tokens: false })[0], task, img.size)[task].trim();
    },
  };
  window.FoodAI = { load, read, smart };
})();
