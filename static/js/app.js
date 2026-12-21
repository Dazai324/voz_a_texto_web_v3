(() => {
  "use strict";

  const SpeechRecognitionAPI =
    window.SpeechRecognition || window.webkitSpeechRecognition || null;

  let savedConfig = {};

  function setBadge(badge, textEl, label, kind = "ready") {
    textEl.textContent = label;
    badge.className = `status-badge status-${kind}`;
  }

  function showBanner(banner, msg, type = "error") {
    if (!msg) {
      banner.classList.add("hidden");
      banner.textContent = "";
      return;
    }
    banner.textContent = msg;
    banner.className = `feedback-banner ${type === "info" ? "info" : ""}`;
  }

  async function loadConfig() {
    try {
      const res = await fetch("/api/config");
      if (res.ok) savedConfig = await res.json();
    } catch (_) {}
  }

  async function saveConfig(partial) {
    savedConfig = { ...savedConfig, ...partial };
    try {
      await fetch("/api/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(savedConfig),
      });
    } catch (_) {}
  }

  // Pestañas
  const tabBtns = document.querySelectorAll(".tab-btn");
  const panels = document.querySelectorAll(".module-panel");
  tabBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const t = btn.dataset.tab;
      tabBtns.forEach((b) => {
        const active = b.dataset.tab === t;
        b.classList.toggle("active", active);
        b.setAttribute("aria-selected", String(active));
      });
      panels.forEach((p) => p.classList.toggle("active", p.id === `panel-${t}`));
    });
  });

  // MÓDULO 1: TTS
  const tts = {
    text: document.getElementById("ttsText"),
    count: document.getElementById("ttsCharCount"),
    lang: document.getElementById("ttsLang"),
    voice: document.getElementById("ttsVoice"),
    rate: document.getElementById("ttsRate"),
    rateVal: document.getElementById("ttsRateVal"),
    volume: document.getElementById("ttsVolume"),
    volumeVal: document.getElementById("ttsVolumeVal"),
    btnSpeak: document.getElementById("btnTtsSpeak"),
    btnStop: document.getElementById("btnTtsStop"),
    btnClear: document.getElementById("btnTtsClear"),
    badge: document.getElementById("ttsStatusBadge"),
    statusText: document.getElementById("ttsStatusText"),
    banner: document.getElementById("ttsBanner"),
    voices: [],
    token: 0,
  };

  function populateVoices() {
    if (!("speechSynthesis" in window)) return;
    tts.voices = window.speechSynthesis.getVoices();
    const prefix = tts.lang.value.toLowerCase().slice(0, 2);
    tts.voice.innerHTML = `<option value="">Voz automática según idioma</option>`;
    tts.voices.forEach((v) => {
      const opt = document.createElement("option");
      opt.value = v.name;
      opt.textContent = `${v.lang.toLowerCase().startsWith(prefix) ? "★ " : ""}${v.name} (${v.lang})`;
      tts.voice.appendChild(opt);
    });
    if (savedConfig.tts_voice) tts.voice.value = savedConfig.tts_voice;
  }

  function stopTts() {
    tts.token++;
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    tts.btnSpeak.disabled = false;
    tts.btnStop.disabled = true;
    setBadge(tts.badge, tts.statusText, "Listo", "ready");
  }

  tts.text.addEventListener("input", () => {
    tts.count.textContent = `${tts.text.value.length} caracteres`;
  });
  tts.lang.addEventListener("change", () => {
    populateVoices();
    saveConfig({ tts_language: tts.lang.value });
  });
  tts.voice.addEventListener("change", () => saveConfig({ tts_voice: tts.voice.value }));
  tts.rate.addEventListener("input", () => {
    tts.rateVal.textContent = Number(tts.rate.value).toFixed(1);
    saveConfig({ tts_rate: Number(tts.rate.value) });
  });
  tts.volume.addEventListener("input", () => {
    tts.volumeVal.textContent = String(Math.round(Number(tts.volume.value) * 100));
    saveConfig({ tts_volume: Number(tts.volume.value) });
  });

  tts.btnSpeak.addEventListener("click", () => {
    showBanner(tts.banner, "");
    const content = tts.text.value.trim();
    if (!content) return showBanner(tts.banner, "Escribe o pega un texto para leer.", "info");
    if (!("speechSynthesis" in window)) return showBanner(tts.banner, "SpeechSynthesis no disponible.");
    stopTts();
    const myToken = tts.token;
    const utt = new SpeechSynthesisUtterance(content);
    utt.lang = tts.lang.value;
    utt.rate = Number(tts.rate.value);
    utt.volume = Number(tts.volume.value);
    const chosen = tts.voices.find((v) => v.name === tts.voice.value);
    if (chosen) utt.voice = chosen;
    tts.btnSpeak.disabled = true;
    tts.btnStop.disabled = false;
    setBadge(tts.badge, tts.statusText, "Leyendo...", "speaking");
    utt.onend = () => { if (tts.token === myToken) stopTts(); };
    utt.onerror = () => { if (tts.token === myToken) stopTts(); };
    window.speechSynthesis.speak(utt);
  });
  tts.btnStop.addEventListener("click", stopTts);
  tts.btnClear.addEventListener("click", () => {
    stopTts();
    tts.text.value = "";
    tts.count.textContent = "0 caracteres";
  });

  // MÓDULO 2: UNIFICADO STT + EVALUACIÓN DE PRONUNCIACIÓN
  const sp = {
    lang: document.getElementById("spLang"),
    mic: document.getElementById("spMic"),
    rate: document.getElementById("spModelRate"),
    rateVal: document.getElementById("spModelRateVal"),
    btnPerm: document.getElementById("btnSpPerm"),
    btnTest: document.getElementById("btnSpTestMic"),
    meterFill: document.getElementById("spMeterFill"),
    permState: document.getElementById("spPermState"),
    refText: document.getElementById("spRefText"),
    originalPreview: document.getElementById("spOriginalPreview"),
    recognizedText: document.getElementById("spRecognizedText"),
    btnModel: document.getElementById("btnSpModel"),
    btnRecord: document.getElementById("btnSpRecord"),
    btnStop: document.getElementById("btnSpStop"),
    btnEval: document.getElementById("btnSpEval"),
    btnRepeat: document.getElementById("btnSpRepeat"),
    badge: document.getElementById("spStatusBadge"),
    statusText: document.getElementById("spStatusText"),
    banner: document.getElementById("spBanner"),
    resultCard: document.getElementById("spResultCard"),
    scoreCircle: document.getElementById("spScoreCircle"),
    scoreValue: document.getElementById("spScoreValue"),
    scoreSummary: document.getElementById("spScoreSummary"),
    countCorrect: document.getElementById("spCountCorrect"),
    countOmitted: document.getElementById("spCountOmitted"),
    countErrors: document.getElementById("spCountErrors"),
    breakdown: document.getElementById("spWordsBreakdown"),
    recs: document.getElementById("spRecommendations"),
    rec: null,
    stream: null,
    audioCtx: null,
    rafId: null,
    testing: false,
    token: 0,
  };

  function syncOriginalPreview() {
    sp.originalPreview.textContent = sp.refText.value.trim() || "(Sin frase de referencia)";
  }

  function setPermPill(text, cls = "") {
    sp.permState.textContent = text;
    sp.permState.className = `perm-pill ${cls}`;
  }

  async function refreshMics(askPerm = false) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) {
      setPermPill("Permiso: no compatible", "err");
      return;
    }
    if (askPerm) {
      try {
        const tmp = await navigator.mediaDevices.getUserMedia({ audio: true });
        tmp.getTracks().forEach((t) => t.stop());
        setPermPill("Permiso: concedido", "ok");
      } catch (_) {
        setPermPill("Permiso: denegado", "err");
        showBanner(sp.banner, "Permiso de micrófono denegado o dispositivo no disponible.");
        return;
      }
    }
    const devices = await navigator.mediaDevices.enumerateDevices();
    const inputs = devices.filter((d) => d.kind === "audioinput");
    sp.mic.innerHTML = `<option value="default">Micrófono predeterminado</option>`;
    inputs.forEach((d, i) => {
      const opt = document.createElement("option");
      opt.value = d.deviceId;
      opt.textContent = d.label || `Micrófono ${i + 1}`;
      sp.mic.appendChild(opt);
    });
    if (inputs.some((d) => d.label)) setPermPill("Permiso: concedido", "ok");
    if (savedConfig.stt_pron_device_id) sp.mic.value = savedConfig.stt_pron_device_id;
  }

  async function startMeter() {
    stopMeter();
    const id = sp.mic.value;
    const constraints = { audio: id && id !== "default" ? { deviceId: { exact: id } } : true };
    sp.stream = await navigator.mediaDevices.getUserMedia(constraints);
    setPermPill("Permiso: concedido", "ok");
    const AC = window.AudioContext || window.webkitAudioContext;
    sp.audioCtx = new AC();
    const src = sp.audioCtx.createMediaStreamSource(sp.stream);
    const analyser = sp.audioCtx.createAnalyser();
    analyser.fftSize = 256;
    src.connect(analyser);
    const data = new Uint8Array(analyser.frequencyBinCount);
    const tick = () => {
      analyser.getByteFrequencyData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) sum += data[i];
      sp.meterFill.style.width = `${Math.min(100, Math.round((sum / data.length / 130) * 100))}%`;
      sp.rafId = requestAnimationFrame(tick);
    };
    tick();
  }

  function stopMeter() {
    if (sp.rafId !== null) cancelAnimationFrame(sp.rafId);
    sp.rafId = null;
    if (sp.stream) {
      sp.stream.getTracks().forEach((t) => t.stop());
      sp.stream = null;
    }
    if (sp.audioCtx) {
      sp.audioCtx.close().catch(() => {});
      sp.audioCtx = null;
    }
    sp.meterFill.style.width = "0%";
    sp.testing = false;
    sp.btnTest.textContent = "📶 Probar entrada de audio";
  }

  function stopAllSp() {
    sp.token++;
    if (sp.rec) {
      try { sp.rec.stop(); } catch (_) {}
      sp.rec = null;
    }
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    stopMeter();
    sp.btnModel.disabled = false;
    sp.btnRecord.disabled = false;
    sp.btnStop.disabled = true;
    setBadge(sp.badge, sp.statusText, "Listo", "ready");
  }

  sp.refText.addEventListener("input", syncOriginalPreview);
  sp.lang.addEventListener("change", () => saveConfig({ stt_pron_language: sp.lang.value }));
  sp.mic.addEventListener("change", () => saveConfig({ stt_pron_device_id: sp.mic.value }));
  sp.rate.addEventListener("input", () => {
    sp.rateVal.textContent = Number(sp.rate.value).toFixed(1);
    saveConfig({ stt_pron_model_rate: Number(sp.rate.value) });
  });

  sp.btnPerm.addEventListener("click", () => {
    showBanner(sp.banner, "");
    refreshMics(true);
  });

  sp.btnTest.addEventListener("click", async () => {
    showBanner(sp.banner, "");
    if (sp.testing) return stopMeter();
    try {
      await startMeter();
      sp.testing = true;
      sp.btnTest.textContent = "■ Detener prueba";
    } catch (err) {
      setPermPill("Permiso: denegado", "err");
      showBanner(sp.banner, `No se pudo probar el audio: ${err.message}`);
    }
  });

  sp.btnModel.addEventListener("click", () => {
    showBanner(sp.banner, "");
    const phrase = sp.refText.value.trim();
    if (!phrase) return showBanner(sp.banner, "Introduce una frase de referencia.", "info");
    if (!("speechSynthesis" in window)) return showBanner(sp.banner, "TTS no disponible.");
    stopAllSp();
    const myToken = sp.token;
    const utt = new SpeechSynthesisUtterance(phrase);
    utt.lang = sp.lang.value;
    utt.rate = Number(sp.rate.value);
    sp.btnModel.disabled = true;
    sp.btnStop.disabled = false;
    setBadge(sp.badge, sp.statusText, "Escuchando modelo...", "speaking");
    utt.onend = () => { if (sp.token === myToken) stopAllSp(); };
    window.speechSynthesis.speak(utt);
  });

  sp.btnRecord.addEventListener("click", async () => {
    showBanner(sp.banner, "");
    if (!SpeechRecognitionAPI) {
      return showBanner(sp.banner, "SpeechRecognition no compatible. Usa Chrome o Edge.");
    }
    stopAllSp();
    const myToken = ++sp.token;
    sp.recognizedText.value = "";
    sp.resultCard.classList.add("hidden");
    sp.btnModel.disabled = true;
    sp.btnRecord.disabled = true;
    sp.btnStop.disabled = false;
    setBadge(sp.badge, sp.statusText, "Grabando...", "recording");

    try {
      await startMeter();
    } catch (err) {
      stopAllSp();
      setPermPill("Permiso: denegado", "err");
      return showBanner(sp.banner, `Error de micrófono: ${err.message}`);
    }

    const rec = new SpeechRecognitionAPI();
    rec.lang = sp.lang.value;
    rec.continuous = true;
    rec.interimResults = false;
    sp.rec = rec;

    rec.onresult = (ev) => {
      if (sp.token !== myToken) return;
      let chunk = "";
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        if (ev.results[i].isFinal) chunk += ev.results[i][0].transcript;
      }
      if (chunk.trim()) {
        const prev = sp.recognizedText.value.trim();
        sp.recognizedText.value = prev ? `${prev} ${chunk.trim()}` : chunk.trim();
      }
    };
    rec.onerror = (ev) => {
      if (sp.token !== myToken) return;
      if (ev.error === "network") {
        showBanner(sp.banner, "Error de conexión: Web Speech API requiere Internet.");
      } else if (ev.error === "not-allowed" || ev.error === "audio-capture") {
        setPermPill("Permiso: denegado", "err");
        showBanner(sp.banner, "Permiso denegado o micrófono no disponible.");
      } else {
        showBanner(sp.banner, `Error STT: ${ev.error}`);
      }
    };
    rec.onend = () => { if (sp.token === myToken) stopAllSp(); };
    rec.start();
  });

  sp.btnStop.addEventListener("click", stopAllSp);

  sp.btnRepeat.addEventListener("click", () => {
    stopAllSp();
    sp.recognizedText.value = "";
    sp.resultCard.classList.add("hidden");
    showBanner(sp.banner, "");
  });

  sp.btnEval.addEventListener("click", async () => {
    showBanner(sp.banner, "");
    const reference = sp.refText.value.trim();
    const hypothesis = sp.recognizedText.value.trim();
    syncOriginalPreview();
    if (!reference) return showBanner(sp.banner, "Introduce una frase de referencia.", "info");
    if (!hypothesis) return showBanner(sp.banner, "Graba tu voz primero para evaluar.", "info");

    setBadge(sp.badge, sp.statusText, "Evaluando...", "processing");
    try {
      const res = await fetch("/api/eval", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reference, hypothesis }),
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        setBadge(sp.badge, sp.statusText, "Error", "error");
        return showBanner(sp.banner, data.error || "No se pudo evaluar.");
      }

      sp.scoreValue.textContent = String(data.score);
      sp.scoreCircle.className = "score-circle";
      if (data.score < 60) sp.scoreCircle.classList.add("low");
      else if (data.score < 85) sp.scoreCircle.classList.add("mid");

      sp.scoreSummary.textContent =
        `${data.correct_count} de ${data.total_words} palabras coincidieron (aproximada).`;
      sp.countCorrect.textContent = String(data.correct_count);
      sp.countOmitted.textContent = String((data.omitted_words || []).length);
      sp.countErrors.textContent = String((data.error_words || []).length);

      sp.breakdown.innerHTML = "";
      (data.details || []).forEach((item) => {
        const chip = document.createElement("span");
        chip.className = `chip chip-${item.status}`;
        chip.title = item.note || "";
        chip.textContent = item.heard ? `${item.word} → ${item.heard}` : item.word;
        sp.breakdown.appendChild(chip);
      });

      sp.recs.innerHTML = "";
      (data.recommendations || []).forEach((r) => {
        const li = document.createElement("li");
        li.textContent = r;
        sp.recs.appendChild(li);
      });

      sp.resultCard.classList.remove("hidden");
      setBadge(sp.badge, sp.statusText, "Evaluación lista", "ready");
    } catch (err) {
      setBadge(sp.badge, sp.statusText, "Error", "error");
      showBanner(sp.banner, `Error al consultar /api/eval: ${err.message}`);
    }
  });

  window.addEventListener("beforeunload", () => {
    stopTts();
    stopAllSp();
  });

  (async function init() {
    await loadConfig();
    if (savedConfig.tts_language) tts.lang.value = savedConfig.tts_language;
    if (savedConfig.tts_rate) {
      tts.rate.value = String(savedConfig.tts_rate);
      tts.rateVal.textContent = Number(savedConfig.tts_rate).toFixed(1);
    }
    if (savedConfig.tts_volume !== undefined) {
      tts.volume.value = String(savedConfig.tts_volume);
      tts.volumeVal.textContent = String(Math.round(Number(savedConfig.tts_volume) * 100));
    }
    if (savedConfig.stt_pron_language) sp.lang.value = savedConfig.stt_pron_language;
    if (savedConfig.stt_pron_model_rate) {
      sp.rate.value = String(savedConfig.stt_pron_model_rate);
      sp.rateVal.textContent = Number(savedConfig.stt_pron_model_rate).toFixed(1);
    }
    populateVoices();
    if ("speechSynthesis" in window) window.speechSynthesis.onvoiceschanged = populateVoices;
    refreshMics(false);
    syncOriginalPreview();
  })();
})();
