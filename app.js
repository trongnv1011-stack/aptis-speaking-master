// APTIS Speaking B2 Master v2 — Full Application Logic
// Architecture: Part-by-Part Mastery (4-Step Learning + Mastery Drill) + Vocab Hub + Backup Sync + Authentic TestReach Exam Room

(function () {
  "use strict";

  const STORAGE_KEY = "aptis_speaking_master_v2";
  const LEGACY_KEY = "aptis_speaking_b2_state_v1";
  const D = window.SPEAKING_DATA;

  if (!D || !Array.isArray(D.tests)) {
    console.error("SPEAKING_DATA not loaded.");
    return;
  }

  // ==================== INDEXEDDB AUDIO STORE ====================
  const RecDB = (function () {
    const DB_NAME = "aptis_speaking_master_v2_rec_db";
    const STORE = "recordings";
    let dbPromise = null;

    function openDB() {
      if (dbPromise) return dbPromise;
      dbPromise = new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      return dbPromise;
    }

    return {
      async save(key, blob) {
        try {
          const db = await openDB();
          return await new Promise((resolve, reject) => {
            const tx = db.transaction(STORE, "readwrite");
            tx.objectStore(STORE).put(blob, key);
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
          });
        } catch (e) {
          console.warn("RecDB save error:", e);
        }
      },
      async get(key) {
        try {
          const db = await openDB();
          return await new Promise((resolve, reject) => {
            const tx = db.transaction(STORE, "readonly");
            const req = tx.objectStore(STORE).get(key);
            req.onsuccess = () => resolve(req.result || null);
            req.onerror = () => reject(req.error);
          });
        } catch {
          return null;
        }
      },
      async remove(key) {
        try {
          const db = await openDB();
          return await new Promise((resolve, reject) => {
            const tx = db.transaction(STORE, "readwrite");
            tx.objectStore(STORE).delete(key);
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
          });
        } catch {}
      },
      async clearAll() {
        try {
          const db = await openDB();
          return await new Promise((resolve, reject) => {
            const tx = db.transaction(STORE, "readwrite");
            tx.objectStore(STORE).clear();
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
          });
        } catch {}
      }
    };
  })();

  // ==================== STATE MANAGEMENT ====================
  function defaultState() {
    return {
      attempts: {},           // { test1_part1: { step1Done, step1Score, step2Score, transcripts: {q1,q2,q3} } }
      masteredParts: {},      // { test1_part1: true }
      masteredPartVocab: {},  // { "word_lower": true }
      savedVocab: [],         // [{ id, word, ipa, meaning, source, mastered, createdAt }]
      gateTipDismissed: false,
      mixCount: 0
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return Object.assign(defaultState(), parsed);
      }
      // Migrate legacy v1 progress gently if present
      const oldRaw = localStorage.getItem(LEGACY_KEY);
      if (oldRaw) {
        const old = JSON.parse(oldRaw);
        const migrated = defaultState();
        if (old.completed) {
          Object.keys(old.completed).forEach((k) => {
            if (old.completed[k]) {
              migrated.masteredParts[k] = true;
              migrated.attempts[k] = { step1Done: true, step1Score: 75, step2Score: null, transcripts: {} };
            }
          });
        }
        if (old.transcripts) {
          Object.keys(old.transcripts).forEach((k) => {
            if (!migrated.attempts[k]) migrated.attempts[k] = { step1Done: true, step1Score: null, step2Score: null, transcripts: {} };
            migrated.attempts[k].transcripts.q1 = old.transcripts[k];
          });
        }
        return migrated;
      }
    } catch {}
    return defaultState();
  }

  let state = loadState();

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      console.warn("localStorage save failed:", e);
    }
  }

  function getAttempt(key) {
    if (!state.attempts[key]) {
      state.attempts[key] = { step1Done: false, step1Score: null, step2Score: null, transcripts: {} };
    }
    if (!state.attempts[key].transcripts) state.attempts[key].transcripts = {};
    return state.attempts[key];
  }

  // ==================== UI NAVIGATION STATE ====================
  let activeNavTab = "overview";     // overview | part1 | part2 | part3 | part4 | vocab
  let activePart = "part1";          // part1 | part2 | part3 | part4
  let activePartMode = "practice4";  // practice4 | drill
  let activeTestIdx = 0;             // 0..9
  let activeStep = 1;                // 1 | 2 | 3 | 4
  let activeInlineQ = 0;             // 0 | 1 | 2 (for Part 4 always 0)
  let currentTreeMode = "full";      // full | keywords | recall
  let showViInStep3 = false;         // HIDDEN by default per skill spec!

  // Drill state
  let activeDrillSub = "cards";      // cards | flashcards | mixquiz
  let drillCardFilter = "all";       // all | unmastered | mastered
  let drillTestFilter = "all";       // all | 0..9
  let partFcFilter = "unmastered";   // unmastered | all | saved
  let partFcDeck = [];
  let partFcIdx = 0;

  // Mix Quiz state
  let currentMixItem = null;
  let mixTimerInterval = null;
  let mixSecLeft = 30;

  // Shadowing B4 state
  let shadowScope = "current";       // current | all10
  let shadowSegments = [];
  let shadowIdx = 0;
  let shadowRate = 1.0;
  let shadowShowEn = true;
  let shadowShowVi = false;
  let shadowLoop = false;
  let shadowAutoNext = true;
  let shadowPlaying = false;
  let shadowRecorder = null;
  let shadowAudioChunks = [];
  let shadowRecUrl = null;

  // Vocab Hub state
  let activeVocabMode = "list";      // list | fc | quiz
  let vocabListFilter = "all";       // all | learning | mastered
  let vocabSearchQuery = "";
  let vhFcFilter = "learning";       // learning | all | mastered
  let vhFcDeck = [];
  let vhFcIdx = 0;
  let vhQuizState = { correct: 0, total: 0, streak: 0, current: null, answered: false };

  // Shared Mic / Audio / Inline Runner state
  let persistentMicStream = null;
  let beepAudioCtx = null;
  let inlineRecorder = null;
  let inlineSpeechRec = null;
  let inlineChunks = [];
  let inlineTimerInterval = null;
  let inlinePhase = "idle";          // idle | prep | speak | done
  let inlineSecLeft = 30;
  let inlineFinalTranscript = "";
  let activeStep2RetryKey = null;    // For quick B2 per-question retry
  let step2RetryRecorder = null;
  let step2RetrySpeech = null;
  let step2RetryTimer = null;
  let objectUrlsToRevoke = [];

  // ==================== HELPERS ====================
  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function countWords(text) {
    const clean = (text || "").trim();
    return clean ? clean.split(/\s+/).filter(Boolean).length : 0;
  }

  function formatSec(sec) {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
  }

  function formatTestReachTime(sec) {
    const s = Math.max(0, Math.floor(sec));
    if (s >= 60) {
      const m = Math.floor(s / 60);
      const r = s % 60;
      return `${m}:${String(r).padStart(2, "0")}`;
    }
    return `${s}s`;
  }

  function getActiveTest() {
    return D.tests[activeTestIdx];
  }

  function getPartKey(testIdx = activeTestIdx, part = activePart) {
    return `${D.tests[testIdx].id}_${part}`;
  }

  function getRecKey(testIdx, part, qIdx) {
    return `${D.tests[testIdx].id}_${part}_q${qIdx + 1}`;
  }

  function stripQPrefix(q) {
    return String(q || "").replace(/^\s*\d+[\.\,\)]\s*/, "").trim();
  }

  function getQuestionSlotsForPart(part) {
    // Parts 1–3 have 3 separate responses; Part 4 is 1 continuous 2-minute response covering all 3 questions
    return part === "part4" ? 1 : 3;
  }

  function showToast(msg, ms = 2400) {
    const el = document.getElementById("appToast");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.add("hidden"), ms);
  }

  function revokeTempUrls() {
    objectUrlsToRevoke.forEach((u) => {
      try { URL.revokeObjectURL(u); } catch {}
    });
    objectUrlsToRevoke = [];
  }

  // ==================== AUDIO: HTML5 MP3 PLAYER + MOBILE-SAFE TTS FALLBACK + MIC GATE ====================
  const isMobileDevice = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || "");
  const isInAppBrowser = /Zalo|FBAN|FBAV|FB_IAB|Messenger|Instagram|Line|TikTok|BytedanceWebview/i.test(navigator.userAgent || "");
  const SILENT_WAV_URI = "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";

  let _ttsVoices = [];
  let _ttsQueue = [];
  let _ttsActive = false;
  let _ttsKeepAlive = null;
  let _ttsKeepAliveTimer = null;
  let _ttsGuardTimer = null;
  let _ttsStartDelayTimer = null;
  let _ttsRunId = 0;
  let _ttsUnlocked = false;
  let _ttsOnDone = null;
  let _ttsRate = 0.96;
  let _mp3Queue = [];
  let _mp3Unlocked = false;

  function normAudioKey(text) {
    return String(text || "")
      .replace(/\bQ[123]:\s*/gi, "")
      .replace(/^\s*\d+[\.\,\)]\s*/, "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  }

  function lookupAudioUrl(text) {
    const map = window.SPEAKING_AUDIO_MAP;
    if (!map) return null;
    return map[normAudioKey(text)] || null;
  }

  function getTtsAudioEl() {
    return document.getElementById("ttsAudioPlayer");
  }

  function loadTTSVoices() {
    if (!("speechSynthesis" in window)) return [];
    try {
      const v = window.speechSynthesis.getVoices() || [];
      if (v.length) _ttsVoices = v;
    } catch {}
    return _ttsVoices;
  }

  function unlockMobileTTS() {
    // Synchronously unlock Web Audio + HTML5 <audio> + SpeechSynthesis inside a user tap for iOS Safari / Android Chrome
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) {
        if (!beepAudioCtx) beepAudioCtx = new Ctx();
        if (beepAudioCtx.state === "suspended") beepAudioCtx.resume();
      }
    } catch {}
    const player = getTtsAudioEl();
    if (player && !_mp3Unlocked) {
      _mp3Unlocked = true;
      try {
        player.src = SILENT_WAV_URI;
        const p = player.play();
        if (p && typeof p.then === "function") {
          p.then(() => { player.pause(); }).catch(() => { _mp3Unlocked = false; });
        }
      } catch {
        _mp3Unlocked = false;
      }
    }
    if (_ttsUnlocked || !("speechSynthesis" in window)) return;
    _ttsUnlocked = true;
    loadTTSVoices();
    try {
      if (!window.speechSynthesis.speaking && !window.speechSynthesis.pending) {
        const primer = new SpeechSynthesisUtterance(" ");
        primer.volume = 0;
        primer.rate = 10;
        primer.lang = "en-US";
        window.speechSynthesis.speak(primer);
      }
    } catch {}
  }

  function setTtsPillVisible(visible, text = "🔊 Đang đọc tiếng Anh...") {
    const pill = document.getElementById("ttsStatusPill");
    const lbl = document.getElementById("ttsStatusText");
    if (!pill) return;
    if (lbl && text) lbl.textContent = text;
    pill.classList.toggle("hidden", !visible);
  }

  function playBeep(freq = 880, duration = 0.26) {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!beepAudioCtx) beepAudioCtx = new Ctx();
      if (beepAudioCtx.state === "suspended") beepAudioCtx.resume();
      const osc = beepAudioCtx.createOscillator();
      const gain = beepAudioCtx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.22, beepAudioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, beepAudioCtx.currentTime + duration);
      osc.connect(gain);
      gain.connect(beepAudioCtx.destination);
      osc.start();
      osc.stop(beepAudioCtx.currentTime + duration);
    } catch {}
  }

  function pickBritishVoice() {
    const voices = loadTTSVoices();
    if (!voices.length) return null;
    const isLocal = (v) => v.localService !== false;
    return (
      voices.find((v) => isLocal(v) && /^en[-_]GB/i.test(v.lang) && /Google|Natural|Daniel|Serena|Martha|Kate|Libby|Sonia|Ryan|UK/i.test(v.name)) ||
      voices.find((v) => isLocal(v) && /^en[-_]GB/i.test(v.lang)) ||
      voices.find((v) => isLocal(v) && /^en[-_]US/i.test(v.lang) && /Google|Samantha|Alex|Natural|US/i.test(v.name)) ||
      voices.find((v) => isLocal(v) && /^en[-_]US/i.test(v.lang)) ||
      voices.find((v) => isLocal(v) && /^en/i.test(v.lang)) ||
      voices.find((v) => /^en[-_]GB/i.test(v.lang)) ||
      voices.find((v) => /^en[-_]US/i.test(v.lang)) ||
      voices.find((v) => /^en/i.test(v.lang)) ||
      null
    );
  }

  function chunkTextForMobileTTS(rawText) {
    const cleaned = String(rawText || "")
      .replace(/\bQ[123]:\s*/gi, "")
      .replace(/[\r\n]+/g, ". ")
      .replace(/\s+/g, " ")
      .trim();
    if (!cleaned) return [];
    const chunks = [];
    const sentences = cleaned.match(/[^.!?]+[.!?]*/g) || [cleaned];
    sentences.forEach((seg) => {
      const s = seg.trim();
      if (!s) return;
      if (s.length <= 155) {
        chunks.push(s);
        return;
      }
      const words = s.split(" ");
      let cur = "";
      words.forEach((w) => {
        if ((cur + " " + w).trim().length > 145) {
          if (cur) chunks.push(cur.trim());
          cur = w;
        } else {
          cur = (cur + " " + w).trim();
        }
      });
      if (cur) chunks.push(cur.trim());
    });
    return chunks;
  }

  function cancelSpeech() {
    _ttsRunId++;
    _ttsActive = false;
    _ttsQueue = [];
    _mp3Queue = [];
    _ttsKeepAlive = null;
    _ttsOnDone = null;
    if (_ttsKeepAliveTimer) { clearInterval(_ttsKeepAliveTimer); _ttsKeepAliveTimer = null; }
    if (_ttsGuardTimer) { clearTimeout(_ttsGuardTimer); _ttsGuardTimer = null; }
    if (_ttsStartDelayTimer) { clearTimeout(_ttsStartDelayTimer); _ttsStartDelayTimer = null; }
    const player = getTtsAudioEl();
    if (player) {
      player.onended = null;
      player.onerror = null;
      player.onloadedmetadata = null;
      try { player.pause(); } catch {}
    }
    setTtsPillVisible(false);
    if ("speechSynthesis" in window) {
      try {
        if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
          window.speechSynthesis.cancel();
        }
      } catch {}
    }
  }

  function finishTtsRun(runId) {
    if (runId !== _ttsRunId) return;
    const cb = _ttsOnDone;
    _ttsActive = false;
    _ttsQueue = [];
    _ttsKeepAlive = null;
    _ttsOnDone = null;
    if (_ttsKeepAliveTimer) { clearInterval(_ttsKeepAliveTimer); _ttsKeepAliveTimer = null; }
    if (_ttsGuardTimer) { clearTimeout(_ttsGuardTimer); _ttsGuardTimer = null; }
    setTtsPillVisible(false);
    if (cb) cb();
  }

  function speakNextTtsChunk(runId, fallbackPlain) {
    if (runId !== _ttsRunId || !_ttsActive) return;
    if (!_ttsQueue.length) {
      finishTtsRun(runId);
      return;
    }

    const chunk = _ttsQueue.shift();
    const u = new SpeechSynthesisUtterance(chunk);
    if (!fallbackPlain) {
      const voice = pickBritishVoice();
      if (voice) {
        u.voice = voice;
        u.lang = voice.lang;
      } else {
        u.lang = "en-US";
      }
    } else {
      u.lang = "en-US";
    }
    u.rate = Math.max(0.6, Math.min(1.5, _ttsRate || 0.96));
    u.volume = 1.0;

    // Strong module-level ref prevents Android Chrome & iOS Safari GC from dropping speech mid-utterance
    _ttsKeepAlive = u;

    let chunkDone = false;
    const clearGuard = () => {
      if (_ttsGuardTimer) { clearTimeout(_ttsGuardTimer); _ttsGuardTimer = null; }
    };

    const advanceChunk = () => {
      if (chunkDone || runId !== _ttsRunId || !_ttsActive) return;
      chunkDone = true;
      clearGuard();
      speakNextTtsChunk(runId, fallbackPlain);
    };

    u.onstart = () => {
      if (runId !== _ttsRunId) return;
      if (!document.body.classList.contains("tr-exam-open")) {
        setTtsPillVisible(true, "🔊 Đang đọc tiếng Anh...");
      }
    };

    u.onend = advanceChunk;

    u.onerror = (ev) => {
      if (chunkDone || runId !== _ttsRunId) return;
      const errCode = ev && ev.error ? String(ev.error) : "";
      if (errCode === "canceled" || errCode === "interrupted") return;
      chunkDone = true;
      clearGuard();
      // Auto-retry once without explicit voice (fixes Android/iOS phones missing en-GB voice pack)
      if (!fallbackPlain) {
        _ttsQueue.unshift(chunk);
        setTimeout(() => speakNextTtsChunk(runId, true), 60);
        return;
      }
      showToast(
        isInAppBrowser
          ? "⚠️ Zalo/Messenger chặn giọng đọc! Bấm ⋮ → Mở bằng Chrome / Safari."
          : "⚠️ Không phát được giọng đọc. Hãy kiểm tra âm lượng / tắt chế độ Im lặng hoặc mở bằng Chrome / Safari!",
        4200
      );
      finishTtsRun(runId);
    };

    const estMs = Math.max(5500, Math.round((countWords(chunk) / Math.max(u.rate, 0.6)) * 750) + 3200);
    clearGuard();
    _ttsGuardTimer = setTimeout(advanceChunk, estMs);

    try {
      if (window.speechSynthesis.paused) window.speechSynthesis.resume();
      window.speechSynthesis.speak(u);
    } catch {
      clearGuard();
      if (!fallbackPlain) {
        _ttsQueue.unshift(chunk);
        setTimeout(() => speakNextTtsChunk(runId, true), 60);
      } else {
        showToast("⚠️ Trình duyệt này chặn giọng đọc. Hãy mở bằng Chrome hoặc Safari!", 3800);
        finishTtsRun(runId);
      }
    }
  }

  function playNextMp3InQueue(runId, fallbackText) {
    if (runId !== _ttsRunId || !_ttsActive) return;
    if (!_mp3Queue.length) {
      finishTtsRun(runId);
      return;
    }
    const player = getTtsAudioEl();
    if (!player) {
      finishTtsRun(runId);
      return;
    }

    const url = _mp3Queue.shift();
    const rate = Math.max(0.6, Math.min(1.5, _ttsRate || 1.0));
    const applyRate = () => {
      try { player.playbackRate = rate; } catch {}
    };

    player.onloadedmetadata = applyRate;
    player.onended = () => {
      if (runId !== _ttsRunId || !_ttsActive) return;
      playNextMp3InQueue(runId, fallbackText);
    };
    player.onerror = () => {
      if (runId !== _ttsRunId || !_ttsActive) return;
      // If MP3 fails to load (e.g. offline), gracefully fall back to Web Speech
      const cb = _ttsOnDone;
      cancelSpeech();
      speakWithWebSpeech(fallbackText, rate, cb);
    };

    player.src = url;
    applyRate();
    const playPromise = player.play();
    if (playPromise && typeof playPromise.then === "function") {
      playPromise
        .then(() => {
          if (runId !== _ttsRunId) return;
          _mp3Unlocked = true;
          applyRate();
          if (!document.body.classList.contains("tr-exam-open")) {
            setTtsPillVisible(true, "🔊 Đang phát giọng Anh-Anh...");
          }
        })
        .catch(() => {
          if (runId !== _ttsRunId) return;
          const cb = _ttsOnDone;
          cancelSpeech();
          speakWithWebSpeech(fallbackText, rate, cb);
        });
    }
  }

  function speakPlaylist(texts, rate = 1.0, onDone = null) {
    const list = (Array.isArray(texts) ? texts : [texts]).filter((t) => String(t || "").trim());
    if (!list.length) {
      if (onDone) setTimeout(onDone, 200);
      return;
    }

    // Release idle mobile mic stream so iOS/Android uses full loudspeaker media output
    if (isMobileDevice && !isAnyRecorderActive()) {
      releaseMicTracksOnMobile();
    }

    const urls = list.map((t) => lookupAudioUrl(t));
    const allHaveMp3 = urls.every(Boolean);
    const player = getTtsAudioEl();

    if (allHaveMp3 && player) {
      cancelSpeech();
      const runId = ++_ttsRunId;
      _ttsActive = true;
      _mp3Queue = urls;
      _ttsRate = rate || 1.0;
      _ttsOnDone = onDone;
      if (!document.body.classList.contains("tr-exam-open")) {
        setTtsPillVisible(true, "🔊 Đang tải giọng đọc...");
      }
      playNextMp3InQueue(runId, list.join(". "));
      return;
    }

    speakWithWebSpeech(list.join(". "), rate, onDone);
  }

  function speakWithWebSpeech(text, rate = 0.96, onDone = null) {
    const chunks = chunkTextForMobileTTS(text);
    if (!chunks.length) {
      if (onDone) setTimeout(onDone, 200);
      return;
    }
    if (!("speechSynthesis" in window)) {
      showToast("⚠️ Trình duyệt này không hỗ trợ đọc từ tự thêm. Hãy mở bằng Chrome / Safari!", 4000);
      if (onDone) setTimeout(onDone, 300);
      return;
    }

    const wasBusy = !!(window.speechSynthesis.speaking || window.speechSynthesis.pending || _ttsActive);
    cancelSpeech();

    const runId = ++_ttsRunId;
    _ttsActive = true;
    _ttsQueue = chunks;
    _ttsRate = rate || 0.96;
    _ttsOnDone = onDone;
    _ttsUnlocked = true;

    if (!document.body.classList.contains("tr-exam-open")) {
      setTtsPillVisible(true, "🔊 Đang đọc giọng máy...");
    }

    // Keep Android/iOS Chrome TTS alive on longer multi-sentence passages
    _ttsKeepAliveTimer = setInterval(() => {
      if (_ttsActive && "speechSynthesis" in window && window.speechSynthesis.paused) {
        try { window.speechSynthesis.resume(); } catch {}
      }
    }, 4000);

    if (wasBusy) {
      _ttsStartDelayTimer = setTimeout(() => {
        _ttsStartDelayTimer = null;
        speakNextTtsChunk(runId, false);
      }, 70);
    } else {
      speakNextTtsChunk(runId, false);
    }
  }

  function speakEnglish(text, rate = 1.0, onDone = null) {
    speakPlaylist([text], rate, onDone);
  }

  function isAnyRecorderActive() {
    return (
      (inlineRecorder && inlineRecorder.state === "recording") ||
      (step2RetryRecorder && step2RetryRecorder.state === "recording") ||
      (shadowRecorder && shadowRecorder.state === "recording")
    );
  }

  function releaseMicTracksOnMobile() {
    if (!isMobileDevice || !persistentMicStream) return;
    try {
      persistentMicStream.getTracks().forEach((t) => t.stop());
    } catch {}
    persistentMicStream = null;
    updateMicUI("off");
  }

  function createRecordedBlob(chunks, recorder) {
    const mime = (recorder && recorder.mimeType) || (chunks[0] && chunks[0].type) || "audio/webm";
    return new Blob(chunks, { type: mime });
  }

  function getAudioExt(blob) {
    const t = (blob && blob.type) || "";
    if (/mp4|m4a|aac/i.test(t)) return "m4a";
    if (/ogg/i.test(t)) return "ogg";
    return "webm";
  }

  async function ensureMicReady(silent = false) {
    if (persistentMicStream && persistentMicStream.active) {
      updateMicUI("ready");
      return true;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      if (!silent) showToast("Trình duyệt không hỗ trợ ghi âm Micro.");
      return false;
    }
    try {
      persistentMicStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      updateMicUI("ready");
      return true;
    } catch {
      if (!silent) {
        showToast("Không thể mở Micro. Hãy cấp quyền Micro cho trình duyệt (chạy qua localhost hoặc HTTPS).");
      }
      updateMicUI("off");
      return false;
    }
  }

  function updateMicUI(mode) {
    const pill = document.getElementById("topMicStatus");
    const btn = document.getElementById("topEnableMicBtn");
    const trBadge = document.getElementById("trPreviewMicBadge");
    pill.className = "mic-pill";
    if (mode === "ready") {
      pill.classList.add("ready");
      pill.textContent = "🎙️ Mic: Sẵn sàng";
      btn.textContent = "✓ Mic đã mở";
      if (trBadge) {
        trBadge.textContent = "🎙️ Mic: Đã sẵn sàng thu âm";
        trBadge.className = "tr-mic-badge ok";
      }
    } else if (mode === "rec") {
      pill.classList.add("rec");
      pill.textContent = "🔴 Đang thu âm...";
    } else {
      pill.textContent = "🎙️ Mic: Chưa bật";
      btn.textContent = "🎙️ Mở Mic";
      if (trBadge) {
        trBadge.textContent = "🎙️ Mic: Chưa bật (bấm Kiểm tra Micro)";
        trBadge.className = "tr-mic-badge";
      }
    }
  }

  // ==================== B2 SPEAKING AUTO-SCORER ====================
  function evaluateSpeech(text, partKey) {
    const clean = (text || "").trim();
    const wc = countWords(clean);
    const targetMap = {
      part1: [35, 65],
      part2: [50, 95],
      part3: [50, 95],
      part4: [140, 220]
    };
    const [minW, maxW] = targetMap[partKey] || [40, 75];

    if (!clean) {
      return {
        score: 0,
        wc: 0,
        minW,
        maxW,
        needsRetry: true,
        level: "Chưa có lời nói",
        notes: ["⚠️ Chưa có bản chép lời (STT). Hãy nghe lại bản thu và gõ nhanh nội dung bạn vừa nói hoặc bấm Thu âm lại câu này."]
      };
    }

    const notes = [];
    let score = 55;

    if (wc >= minW) {
      score += 22;
      notes.push(`✅ Độ dài đạt chuẩn B2 (${wc} từ · mục tiêu ${minW}–${maxW} từ).`);
    } else if (wc >= Math.floor(minW * 0.65)) {
      score += 11;
      notes.push(`⚠️ Hơi ngắn (${wc} từ · mục tiêu ${minW}–${maxW} từ). Thêm 1 câu mở rộng với 'Besides,' hoặc 'Moreover,'.`);
    } else {
      notes.push(`❌ Quá ngắn (${wc} từ · mục tiêu ${minW}–${maxW} từ). Dùng câu kéo giờ và giải thích thêm 'because...' để nói hết giờ.`);
    }

    if (partKey === "part1" && /to be honest|interesting question|keen on|let my hair down|because/i.test(clean)) {
      score += 10;
      notes.push("✅ Dùng tốt cấu trúc mở đầu & phát triển ý Part 1.");
    }
    if (partKey === "part2" && /when i look at|i can see|in the picture|i guess|around them/i.test(clean)) {
      score += 10;
      notes.push("✅ Có khung tả tranh chuẩn B2 (When I look at / I can see / I guess).");
    }
    if (partKey === "part3" && /first picture|second picture|moving on|while|compared|in my opinion/i.test(clean)) {
      score += 10;
      notes.push("✅ Có cấu trúc so sánh 2 bức tranh mạch lạc.");
    }
    if (partKey === "part4" && /undergone|as far as i remember|looking back|moving on|regarding/i.test(clean)) {
      score += 15;
      notes.push("✅ Áp dụng đúng khung Template Part 4 buổi tổng ôn!");
    }

    if (/\b(because|moreover|besides|however|therefore|although|if|while)\b/i.test(clean)) {
      score += 10;
      notes.push("✅ Có từ nối nâng band (because / besides / moreover / however / if).");
    } else {
      notes.push("⚠️ Thiếu từ nối B2. Hãy chèn 'because', 'besides' hoặc 'moreover' ở lần nói lại.");
    }

    let hasTrap = false;
    if (/\bfeel\s+relax\b/i.test(clean)) {
      score -= 10;
      hasTrap = true;
      notes.push("❌ Bẫy ngữ pháp: Sửa 'feel relax' → 'feel relaxed' hoặc 'let my hair down'.");
    }
    if (/\b(can|should|will|must)\s+[a-z]{3,}ing\b/i.test(clean)) {
      score -= 10;
      hasTrap = true;
      notes.push("❌ Bẫy ngữ pháp: Sau can/should/will phải dùng động từ nguyên mẫu V0.");
    }
    if (/\bdo\s+a\s+decision\b/i.test(clean)) {
      score -= 8;
      hasTrap = true;
      notes.push("❌ Bẫy collocation: Sửa 'do a decision' → 'make a decision'.");
    }
    if (/\bit\s+help\b/i.test(clean)) {
      score -= 6;
      hasTrap = true;
      notes.push("❌ Bẫy chia động từ: Sửa 'it help' → 'it helps'.");
    }

    score = Math.max(0, Math.min(100, score));
    const needsRetry = score < 75 || wc < minW || hasTrap;
    const level = score >= 85 ? "B2+ / C1 Rất tốt!" : score >= 75 ? "Đạt chuẩn B2" : "Cần nói lại lần 2";
    return { score, wc, minW, maxW, needsRetry, level, notes };
  }

  function computePartAggregateScore(testIdx, part) {
    const key = getPartKey(testIdx, part);
    const att = getAttempt(key);
    const slots = getQuestionSlotsForPart(part);
    let total = 0;
    let counted = 0;
    for (let i = 0; i < slots; i++) {
      const tr = att.transcripts[`q${i + 1}`] || "";
      if (tr.trim()) {
        total += evaluateSpeech(tr, part).score;
        counted++;
      }
    }
    return counted ? Math.round(total / slots) : null;
  }

  // ==================== VOCABULARY BANK HELPERS ====================
  function getAllBankVocab() {
    const map = new Map();
    D.tests.forEach((t, ti) => {
      ["part1", "part2", "part3", "part4"].forEach((pk) => {
        const p = t.parts[pk];
        (p.vocab || []).forEach((v) => {
          const id = v.word.trim().toLowerCase();
          if (!map.has(id)) {
            map.set(id, {
              id,
              word: v.word,
              ipa: v.ipa || "",
              meaning: v.meaning,
              part: pk,
              testIdx: ti,
              source: `${pk.toUpperCase()} · Đề ${ti + 1}`
            });
          }
        });
        (p.pronTips || []).forEach((pt) => {
          const id = pt.word.trim().toLowerCase();
          if (!map.has(id)) {
            map.set(id, {
              id,
              word: pt.word,
              ipa: pt.ipa || "",
              meaning: pt.note,
              part: pk,
              testIdx: ti,
              source: `IPA ${pk.toUpperCase()} · Đề ${ti + 1}`
            });
          }
        });
      });
    });
    return Array.from(map.values());
  }

  const FULL_VOCAB_BANK = getAllBankVocab();

  function isWordSaved(word) {
    const id = word.trim().toLowerCase();
    return state.savedVocab.some((v) => v.id === id);
  }

  function saveWordToHub(item) {
    const id = item.word.trim().toLowerCase();
    if (!id) return false;
    if (state.savedVocab.some((v) => v.id === id)) return false;
    state.savedVocab.unshift({
      id,
      word: item.word.trim(),
      ipa: (item.ipa || "").trim(),
      meaning: item.meaning.trim(),
      source: item.source || "Tự thêm",
      mastered: false,
      createdAt: Date.now()
    });
    saveState();
    updateGlobalCounters();
    return true;
  }

  function toggleWordInHub(item) {
    const id = item.word.trim().toLowerCase();
    const idx = state.savedVocab.findIndex((v) => v.id === id);
    if (idx >= 0) {
      state.savedVocab.splice(idx, 1);
      saveState();
      updateGlobalCounters();
      showToast(`Đã bỏ "${item.word}" khỏi Sổ Từ Vựng`);
      return false;
    }
    saveWordToHub(item);
    showToast(`✓ Đã lưu "${item.word}" vào Sổ Từ Vựng`);
    return true;
  }

  // ==================== GLOBAL COUNTERS & OVERVIEW ====================
  function updateGlobalCounters() {
    let done = 0;
    let mastered = 0;
    D.tests.forEach((t) => {
      ["part1", "part2", "part3", "part4"].forEach((p) => {
        const k = `${t.id}_${p}`;
        if (state.attempts[k] && state.attempts[k].step1Done) done++;
        if (state.masteredParts[k]) mastered++;
      });
    });

    document.getElementById("topVocabCount").textContent = state.savedVocab.length;
    document.getElementById("ovDoneCount").textContent = `${done}/40`;
    document.getElementById("ovMasterCount").textContent = `${mastered}/40`;
    document.getElementById("ovVocabSaved").textContent = state.savedVocab.length;
    document.getElementById("globalProgressPill").textContent = `Tiến độ: ${done} / 40 phần`;
  }

  function renderOverview() {
    updateGlobalCounters();

    const mapEl = document.getElementById("overviewTestMap");
    mapEl.innerHTML = D.tests
      .map((t, idx) => {
        const doneCount = ["part1", "part2", "part3", "part4"].filter(
          (p) => state.attempts[`${t.id}_${p}`] && state.attempts[`${t.id}_${p}`].step1Done
        ).length;
        const mastCount = ["part1", "part2", "part3", "part4"].filter(
          (p) => state.masteredParts[`${t.id}_${p}`]
        ).length;
        return `
          <div class="test-map-item">
            <div class="test-map-top">
              <span>${escapeHtml(t.title)}</span>
              <span class="test-map-badge ${doneCount === 4 ? "done" : ""}">${doneCount}/4${mastCount ? ` · ★${mastCount}` : ""}</span>
            </div>
            <div class="test-map-actions">
              <button class="btn-mini ov-practice-btn" data-idx="${idx}">📝 Luyện 4 bước</button>
              <button class="btn-mini ov-exam-btn" data-idx="${idx}" style="border-color:#c3c1dd;color:#23085a">🏛️ Thi TestReach</button>
            </div>
          </div>`;
      })
      .join("");

    mapEl.querySelectorAll(".ov-practice-btn").forEach((b) => {
      b.addEventListener("click", () => {
        activeTestIdx = Number(b.dataset.idx);
        activePartMode = "practice4";
        activeStep = 1;
        switchMainTab("part1");
      });
    });
    mapEl.querySelectorAll(".ov-exam-btn").forEach((b) => {
      b.addEventListener("click", () => {
        TestReachEngine.openPreview(Number(b.dataset.idx), "full", "strict");
      });
    });

    // 4 Golden Templates
    const grid = document.getElementById("templatesGrid");
    grid.innerHTML = ["part1", "part2", "part3", "part4"]
      .map((k) => {
        const tpl = D.templates[k];
        return `
          <div class="tpl-card">
            <div class="tpl-head">
              <div>
                <strong>${escapeHtml(tpl.name)}</strong>
                <div class="muted" style="margin:0;font-size:12px">${escapeHtml(tpl.timeLabel)}</div>
              </div>
              <button class="btn-mini speak-tpl-btn" data-key="${k}">🔊 Nghe mẫu</button>
            </div>
            <pre class="tpl-pre">${escapeHtml(tpl.formula)}</pre>
          </div>`;
      })
      .join("");

    grid.querySelectorAll(".speak-tpl-btn").forEach((b) => {
      b.addEventListener("click", () => {
        const quotes = D.templates[b.dataset.key].formula.match(/"([^"]+)"/g);
        if (quotes) speakEnglish(quotes.map((s) => s.replace(/"/g, "")).join(". "), 0.92);
      });
    });

    // 6 Principles
    document.getElementById("speakingTipsGrid").innerHTML = D.speakingTips
      .map(
        (tip) => `
        <div class="tip-card">
          <strong>${escapeHtml(tip.title)}</strong>
          <p>${escapeHtml(tip.desc)}</p>
        </div>`
      )
      .join("");
  }

  // ==================== MAIN TAB SWITCHING ====================
  function switchMainTab(tabId) {
    stopInlineRunner(false);
    stopShadowing();
    stopMixTimer();
    cancelSpeech();

    activeNavTab = tabId;
    document.querySelectorAll("#mainNav .nav-tab").forEach((b) => {
      b.classList.toggle("active", b.dataset.tab === tabId);
    });

    const isPartTab = ["part1", "part2", "part3", "part4"].includes(tabId);
    document.getElementById("tab-overview").classList.toggle("active", tabId === "overview");
    document.getElementById("tab-part").classList.toggle("active", isPartTab);
    document.getElementById("tab-vocab").classList.toggle("active", tabId === "vocab");

    if (tabId === "overview") {
      renderOverview();
    } else if (isPartTab) {
      activePart = tabId;
      activeInlineQ = 0;
      showViInStep3 = false;
      renderPartView();
    } else if (tabId === "vocab") {
      renderVocabHub();
    }
  }

  // ==================== PART MASTERY VIEW ====================
  function renderPartView() {
    const tpl = D.templates[activePart];
    document.getElementById("partMainTitle").textContent = tpl.name;

    // Gentle non-blocking tip if on Part 2/3/4 before finishing Part 1
    const part1Done = D.tests.filter((t) => state.attempts[`${t.id}_part1`] && state.attempts[`${t.id}_part1`].step1Done).length;
    const gateBanner = document.getElementById("partGateTip");
    gateBanner.classList.toggle("hidden", activePart === "part1" || part1Done >= D.tests.length || state.gateTipDismissed);

    // Part Mastery stats
    const partDone = D.tests.filter((t) => state.attempts[`${t.id}_${activePart}`] && state.attempts[`${t.id}_${activePart}`].step1Done).length;
    const partMastered = D.tests.filter((t) => state.masteredParts[`${t.id}_${activePart}`]).length;
    document.getElementById("partMetaLine").textContent =
      `Đã thi ${partDone}/${D.tests.length} đề · Đã thuộc lòng ${partMastered}/${D.tests.length} bộ đề`;
    const pct = Math.round(((partDone * 0.5 + partMastered * 0.5) / D.tests.length) * 100);
    document.getElementById("partProgressFill").style.width = `${pct}%`;

    // Mode Switcher
    document.querySelectorAll("#partModeSwitch .mode-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.mode === activePartMode);
    });
    document.getElementById("modePractice4").classList.toggle("hidden", activePartMode !== "practice4");
    document.getElementById("modeDrill").classList.toggle("hidden", activePartMode !== "drill");

    if (activePartMode === "practice4") {
      renderPractice4Shell();
    } else {
      renderDrillView();
    }
    updateGlobalCounters();
  }

  function renderPractice4Shell() {
    const test = getActiveTest();
    const tpl = D.templates[activePart];

    document.getElementById("activeTestTitle").textContent = test.title;
    document.getElementById("activeTestSubInfo").textContent = tpl.timeLabel;
    document.getElementById("resetCurrentTestPartBtn").textContent = `↺ Làm lại Đề ${activeTestIdx + 1}`;

    // 10 Test Pills
    const pillsRow = document.getElementById("testPillsRow");
    pillsRow.innerHTML = D.tests
      .map((t, idx) => {
        const k = `${t.id}_${activePart}`;
        const done = !!(state.attempts[k] && state.attempts[k].step1Done);
        const mastered = !!state.masteredParts[k];
        const cls = [
          "test-pill",
          idx === activeTestIdx ? "active" : "",
          mastered ? "mastered" : done ? "done" : ""
        ].join(" ");
        const badge = mastered ? " ★" : done ? " ✓" : "";
        return `<button class="${cls}" data-idx="${idx}">Đề ${idx + 1}${badge}</button>`;
      })
      .join("");

    pillsRow.querySelectorAll(".test-pill").forEach((b) => {
      b.addEventListener("click", () => {
        stopInlineRunner(false);
        stopShadowing();
        activeTestIdx = Number(b.dataset.idx);
        activeInlineQ = 0;
        showViInStep3 = false;
        renderPractice4Shell();
      });
    });

    // Step Tabs
    document.querySelectorAll("#stepTabs .step-tab").forEach((b) => {
      b.classList.toggle("active", Number(b.dataset.step) === activeStep);
    });
    for (let s = 1; s <= 4; s++) {
      document.getElementById(`stepPanel-${s}`).classList.toggle("active", s === activeStep);
    }

    if (activeStep === 1) renderStep1();
    else if (activeStep === 2) renderStep2();
    else if (activeStep === 3) renderStep3();
    else if (activeStep === 4) renderStep4();
  }

  // ==================== STEP 1: EXAM MODE (TESTREACH + INLINE) ====================
  async function renderStep1() {
    stopInlineRunner(false);
    const test = getActiveTest();
    const partData = test.parts[activePart];
    const tpl = D.templates[activePart];
    const key = getPartKey();
    const att = getAttempt(key);

    document.getElementById("step1ExamHeading").textContent =
      `Vào Phòng Thi Thật — ${activePart.toUpperCase().replace("PART", "Part ")} (Đề ${activeTestIdx + 1})`;

    const chips = activePart === "part4"
      ? ["3 câu hỏi liên tiếp", "1 phút chuẩn bị (ghi chú)", "2 phút nói liên tục", "50% tổng điểm"]
      : [
          "3 câu hỏi độc lập",
          `${tpl.speakSec} giây / câu`,
          activePart === "part2" ? "1 bức tranh giữ nguyên cả 3 câu" : activePart === "part3" ? "2 bức tranh so sánh giữ nguyên" : "Không có hình ảnh",
          "Tự động lưu 3 bản thu"
        ];
    document.getElementById("step1RuleChips").innerHTML = chips
      .map((c) => `<span class="rule-chip">${escapeHtml(c)}</span>`)
      .join("");

    // Count saved audio clips for this part
    const slots = getQuestionSlotsForPart(activePart);
    let savedClips = 0;
    for (let i = 0; i < slots; i++) {
      if (await RecDB.get(getRecKey(activeTestIdx, activePart, i))) savedClips++;
    }

    const statusSide = document.getElementById("step1StatusSide");
    statusSide.innerHTML = `
      <div style="font-size:12px;font-weight:800;color:#23085a;text-transform:uppercase;margin-bottom:6px">Trạng thái B1 · Đề ${activeTestIdx + 1}</div>
      <div style="font-size:20px;font-weight:800;color:${att.step1Done ? "#16a34a" : "#0f172a"}">
        ${att.step1Done ? "✅ Đã hoàn thành B1" : "⏳ Chưa thi phần này"}
      </div>
      <div style="font-size:13px;color:#475569;margin-top:6px">
        • Bản thu đã lưu: <strong>${savedClips}/${slots}</strong> đoạn audio<br/>
        • Điểm B1 ước lượng: <strong>${att.step1Score !== null ? `${att.step1Score}/100` : "Chưa chấm"}</strong><br/>
        • Điểm B2 sau soát: <strong>${att.step2Score !== null ? `${att.step2Score}/100` : "—"}</strong>
      </div>
      ${att.step1Done ? `<button class="btn btn-primary btn-sm" id="step1QuickGoB2" style="width:100%;margin-top:10px">🔍 Xem kết quả &amp; Soát lại (B2)</button>` : ""}
    `;
    const goB2Btn = document.getElementById("step1QuickGoB2");
    if (goB2Btn) {
      goB2Btn.addEventListener("click", () => {
        activeStep = 2;
        renderPractice4Shell();
      });
    }

    // Inline Quick Runner setup
    if (activeInlineQ >= slots) activeInlineQ = 0;
    const sw = document.getElementById("inlineQSwitcher");
    if (slots === 1) {
      sw.innerHTML = `<button class="btn-mini active" data-qi="0">Full Part 4 (1p chuẩn bị + 2p nói)</button>`;
    } else {
      sw.innerHTML = [0, 1, 2]
        .map((qi) => `<button class="btn-mini ${qi === activeInlineQ ? "active" : ""}" data-qi="${qi}">Câu ${qi + 1} (${tpl.speakSec}s)</button>`)
        .join("");
      sw.querySelectorAll(".btn-mini").forEach((b) => {
        b.addEventListener("click", () => {
          stopInlineRunner(false);
          activeInlineQ = Number(b.dataset.qi);
          renderStep1InlinePrompt();
        });
      });
    }

    // Picture Stage for Part 2 & 3
    const pStage = document.getElementById("step1PictureStage");
    const pImg = document.getElementById("step1PictureImg");
    const pCap = document.getElementById("step1PictureCaption");
    if (activePart === "part2") {
      pImg.src = test.p2Img;
      pCap.textContent = "📷 Hình đề thi Part 2 — Giữ nguyên suốt 3 câu hỏi";
      pStage.classList.remove("hidden");
    } else if (activePart === "part3") {
      pImg.src = test.p3Img;
      pCap.textContent = "📷 Cặp hình đề thi Part 3 — Giữ nguyên suốt 3 câu hỏi";
      pStage.classList.remove("hidden");
    } else {
      pStage.classList.add("hidden");
    }

    document.getElementById("step1RecSummary").textContent =
      `Bản thu đã lưu cho phần này: ${savedClips}/${slots} câu.`;

    await renderStep1InlinePrompt();
  }

  async function renderStep1InlinePrompt() {
    const test = getActiveTest();
    const partData = test.parts[activePart];
    const tpl = D.templates[activePart];

    document.querySelectorAll("#inlineQSwitcher .btn-mini").forEach((b) => {
      b.classList.toggle("active", Number(b.dataset.qi) === activeInlineQ);
    });

    const box = document.getElementById("step1PromptBox");
    if (activePart === "part4") {
      box.innerHTML = partData.questions.map((q) => `<div style="margin-bottom:4px">${escapeHtml(q)}</div>`).join("");
    } else {
      box.textContent = partData.questions[activeInlineQ] || partData.questions[0];
    }

    inlinePhase = "idle";
    inlineSecLeft = tpl.speakSec;
    document.getElementById("runnerTimeInfo").textContent = `Chuẩn bị: ${tpl.prepSec}s • Thời gian nói: ${tpl.speakSec}s`;
    document.getElementById("startRunnerBtn").classList.remove("hidden");
    document.getElementById("startRunnerBtn").textContent = "▶ Bắt đầu đếm ngược & Thu âm";
    document.getElementById("skipPrepBtn").classList.add("hidden");
    document.getElementById("stopRecBtn").classList.add("hidden");
    updateInlineTimerUI();

    const recKey = getRecKey(activeTestIdx, activePart, activeInlineQ);
    const blob = await RecDB.get(recKey);
    const aBox = document.getElementById("inlineAudioBox");
    if (blob) {
      const url = URL.createObjectURL(blob);
      objectUrlsToRevoke.push(url);
      document.getElementById("inlineAudioPlayer").src = url;
      const dl = document.getElementById("inlineDownloadLink");
      const ext = getAudioExt(blob);
      dl.href = url;
      dl.download = `aptis_${recKey}.${ext}`;
      dl.textContent = `⬇️ Tải .${ext}`;
      aBox.classList.remove("hidden");
    } else {
      aBox.classList.add("hidden");
    }
  }

  function updateInlineTimerUI() {
    const str = formatSec(inlineSecLeft);
    const big = document.getElementById("runnerTimerBig");
    const badge = document.getElementById("runnerPhaseBadge");
    const ft = document.getElementById("floatingTimer");
    const ftClock = document.getElementById("ftClock");
    const ftPhase = document.getElementById("ftPhase");
    const ftBtn = document.getElementById("ftActionBtn");

    big.textContent = str;
    ftClock.textContent = str;
    big.className = "runner-timer-big";
    badge.className = "phase-badge";
    ft.className = "floating-timer";

    if (inlinePhase === "prep") {
      big.classList.add("prep");
      badge.classList.add("prep");
      ft.classList.add("prep");
      badge.textContent = "⏳ Đang chuẩn bị...";
      ftPhase.textContent = "Chuẩn bị";
      ftBtn.textContent = "⏭️ Nói luôn";
      ft.classList.remove("hidden");
    } else if (inlinePhase === "speak") {
      big.classList.add("speak");
      badge.classList.add("speak");
      ft.classList.add("speak");
      badge.textContent = "🔴 ĐANG THU ÂM — NÓI TO LÊN!";
      ftPhase.textContent = "Đang thu âm";
      ftBtn.textContent = "⏹️ Dừng";
      ft.classList.remove("hidden");
    } else if (inlinePhase === "done") {
      badge.classList.add("done");
      badge.textContent = "✅ Đã lưu bản thu";
      ftPhase.textContent = "Hoàn thành";
      ftBtn.textContent = "▶ Thu lại";
      ft.classList.add("hidden");
    } else {
      badge.textContent = "Luyện nhanh tại chỗ";
      ftPhase.textContent = "Sẵn sàng";
      ftBtn.textContent = "▶ Bắt đầu";
      ft.classList.add("hidden");
    }
  }

  function stopInlineRunner(saveAudio = false) {
    if (inlineTimerInterval) {
      clearInterval(inlineTimerInterval);
      inlineTimerInterval = null;
    }
    if (inlineSpeechRec) {
      try { inlineSpeechRec.stop(); } catch {}
      inlineSpeechRec = null;
    }
    if (inlineRecorder && inlineRecorder.state !== "inactive") {
      if (!saveAudio) inlineRecorder.onstop = null;
      try { inlineRecorder.stop(); } catch {}
    }
    if (persistentMicStream && persistentMicStream.active) updateMicUI("ready");
    document.getElementById("floatingTimer").classList.add("hidden");
  }

  async function startInlineRunner() {
    const ok = await ensureMicReady();
    if (!ok) return;
    stopInlineRunner(false);
    cancelSpeech();

    const tpl = D.templates[activePart];
    inlinePhase = "prep";
    inlineSecLeft = tpl.prepSec;
    document.getElementById("startRunnerBtn").classList.add("hidden");
    document.getElementById("skipPrepBtn").classList.remove("hidden");
    document.getElementById("stopRecBtn").classList.add("hidden");
    updateInlineTimerUI();

    inlineTimerInterval = setInterval(() => {
      inlineSecLeft--;
      if (inlineSecLeft <= 0) {
        clearInterval(inlineTimerInterval);
        inlineTimerInterval = null;
        beginInlineSpeak();
      } else {
        updateInlineTimerUI();
      }
    }, 1000);
  }

  function beginInlineSpeak() {
    if (inlineTimerInterval) {
      clearInterval(inlineTimerInterval);
      inlineTimerInterval = null;
    }
    const tpl = D.templates[activePart];
    inlinePhase = "speak";
    inlineSecLeft = tpl.speakSec;
    playBeep(880, 0.25);

    document.getElementById("startRunnerBtn").classList.add("hidden");
    document.getElementById("skipPrepBtn").classList.add("hidden");
    document.getElementById("stopRecBtn").classList.remove("hidden");
    updateMicUI("rec");
    updateInlineTimerUI();

    inlineChunks = [];
    const recKey = getRecKey(activeTestIdx, activePart, activeInlineQ);
    const tIdxSnap = activeTestIdx;
    const pSnap = activePart;
    const qSnap = activeInlineQ;

    try {
      inlineRecorder = new MediaRecorder(persistentMicStream);
      inlineRecorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) inlineChunks.push(e.data);
      };
      inlineRecorder.onstop = async () => {
        if (inlineChunks.length > 0) {
          const blob = createRecordedBlob(inlineChunks, inlineRecorder);
          await RecDB.save(recKey, blob);
          releaseMicTracksOnMobile();
          if (tIdxSnap === activeTestIdx && pSnap === activePart && qSnap === activeInlineQ && activeStep === 1) {
            renderStep1InlinePrompt();
          }
        }
      };
      inlineRecorder.start();
    } catch (e) {
      console.warn("Inline MediaRecorder error:", e);
    }

    inlineFinalTranscript = "";
    const sttOn = document.getElementById("autoSttToggle").checked;
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (sttOn && SR) {
      try {
        inlineSpeechRec = new SR();
        inlineSpeechRec.lang = "en-US";
        inlineSpeechRec.continuous = true;
        inlineSpeechRec.interimResults = true;
        inlineSpeechRec.onresult = (event) => {
          let interim = "";
          for (let i = event.resultIndex; i < event.results.length; i++) {
            const tr = event.results[i][0].transcript;
            if (event.results[i].isFinal) inlineFinalTranscript += tr + " ";
            else interim += tr;
          }
          const combined = (inlineFinalTranscript + interim).trim();
          const att = getAttempt(getPartKey(tIdxSnap, pSnap));
          att.transcripts[`q${qSnap + 1}`] = combined;
          saveState();
        };
        inlineSpeechRec.start();
      } catch {}
    }

    inlineTimerInterval = setInterval(() => {
      inlineSecLeft--;
      if (inlineSecLeft <= 0) {
        finishInlineSpeak();
      } else {
        updateInlineTimerUI();
      }
    }, 1000);
  }

  function finishInlineSpeak() {
    playBeep(520, 0.3);
    stopInlineRunner(true);
    inlinePhase = "done";
    document.getElementById("startRunnerBtn").classList.remove("hidden");
    document.getElementById("startRunnerBtn").textContent = "▶ Thu âm lại câu này";
    document.getElementById("skipPrepBtn").classList.add("hidden");
    document.getElementById("stopRecBtn").classList.add("hidden");
    updateInlineTimerUI();

    const att = getAttempt(getPartKey());
    if (!att.step1Done) {
      att.step1Done = true;
      att.step1Score = computePartAggregateScore(activeTestIdx, activePart);
    }
    saveState();
    showToast("✅ Đã lưu bản thu câu này!");
  }

  // ==================== STEP 2: REVIEW & RETRY (ZERO SPOILERS!) ====================
  async function renderStep2() {
    revokeTempUrls();
    stopStep2QuickRetry(false);
    const test = getActiveTest();
    const partData = test.parts[activePart];
    const key = getPartKey();
    const att = getAttempt(key);
    const slots = getQuestionSlotsForPart(activePart);

    const currentAvg = computePartAggregateScore(activeTestIdx, activePart);
    if (att.step1Done && att.step1Score === null && currentAvg !== null) {
      att.step1Score = currentAvg;
      saveState();
    }

    const s1 = att.step1Score;
    const s2 = att.step2Score !== null ? att.step2Score : currentAvg;
    const delta = s1 !== null && s2 !== null ? s2 - s1 : null;
    let answeredSlots = 0;
    for (let i = 0; i < slots; i++) {
      if ((att.transcripts[`q${i + 1}`] || "").trim()) answeredSlots++;
    }

    document.getElementById("step2ScoreCompare").innerHTML = `
      <div class="score-tile">
        <div class="score-tile-lbl">Điểm B1 (Thi lần đầu)</div>
        <div class="score-tile-val">${s1 !== null ? `${s1}/100` : "Chưa có"}</div>
      </div>
      <div class="score-tile highlight">
        <div class="score-tile-lbl">Điểm B2 (Hiện tại · ${answeredSlots}/${slots} câu có STT)</div>
        <div class="score-tile-val" style="color:var(--primary)">${s2 !== null ? `${s2}/100` : "Chưa chấm"}</div>
      </div>
      <div class="score-tile">
        <div class="score-tile-lbl">Mức cải thiện</div>
        <div class="score-tile-val" style="color:${delta > 0 ? "var(--success)" : "#475569"}">
          ${delta !== null ? (delta > 0 ? `+${delta} điểm 🎉` : delta === 0 ? "Ổn định" : `${delta} điểm`) : "—"}
        </div>
      </div>
    `;

    const listEl = document.getElementById("step2ReviewList");
    const htmlParts = [];

    for (let qi = 0; qi < slots; qi++) {
      const qKey = `q${qi + 1}`;
      const recKey = getRecKey(activeTestIdx, activePart, qi);
      const blob = await RecDB.get(recKey);
      let audioUrl = "";
      if (blob) {
        audioUrl = URL.createObjectURL(blob);
        objectUrlsToRevoke.push(audioUrl);
      }

      const tr = att.transcripts[qKey] || "";
      const ev = evaluateSpeech(tr, activePart);
      const cardCls = ev.needsRetry ? "review-q-card needs-retry" : "review-q-card good";
      const badgeCls = !tr ? "status-pill gray" : ev.needsRetry ? "status-pill amber" : "status-pill green";
      const badgeTxt = !tr ? "Chưa có STT" : ev.needsRetry ? `⚠️ ${ev.score}/100 · Cần nói lại` : `✅ ${ev.score}/100 · ${ev.level}`;

      const qLabel =
        activePart === "part4"
          ? partData.questions.map((q) => escapeHtml(q)).join("<br/>")
          : escapeHtml(partData.questions[qi]);

      htmlParts.push(`
        <div class="${cardCls}" data-qi="${qi}">
          <div class="review-q-head">
            <div class="review-q-title">${qLabel}</div>
            <span class="${badgeCls}">${badgeTxt}</span>
          </div>

          ${
            audioUrl
              ? `<div style="margin-bottom:10px">
                  <audio controls src="${audioUrl}" style="width:100%;height:36px"></audio>
                  <div style="display:flex;justify-content:flex-end;margin-top:4px">
                    <a class="btn-mini" href="${audioUrl}" download="aptis_${recKey}.${getAudioExt(blob)}">⬇️ Tải bản thu .${getAudioExt(blob)}</a>
                  </div>
                </div>`
              : `<div class="muted" style="font-size:12.5px;margin-bottom:8px">🔇 Chưa có file ghi âm cho câu này. Bấm nút Thu âm lại bên dưới hoặc vào Phòng thi TestReach!</div>`
          }

          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px;gap:8px">
            <strong style="font-size:12.5px;color:#334155">📝 Lời nói của bạn (tự sửa chính tả STT nếu cần, chưa lộ bài mẫu):</strong>
            <span class="wc-pill" id="s2wc_${qi}">${ev.wc} từ</span>
          </div>
          <textarea class="writing-area s2-tr-area" data-qi="${qi}" rows="${activePart === "part4" ? 5 : 3}" placeholder="Chưa có lời nói STT... Bạn có thể tự gõ lại câu vừa nói hoặc bấm Thu âm lại bên dưới!">${escapeHtml(tr)}</textarea>

          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;align-items:center">
            <button class="btn btn-primary btn-sm s2-rescore-btn" data-qi="${qi}">📊 Chấm lại câu này</button>
            <button class="btn btn-warning-soft btn-sm s2-retry-rec-btn" data-qi="${qi}">🎙️ Thu âm lại câu này (Lần 2)</button>
            <span class="muted s2-retry-timer" id="s2RetryTimer_${qi}" style="margin:0;font-size:12.5px;font-weight:700"></span>
          </div>

          <div class="diag-list">
            ${ev.notes.map((n) => `<div>${escapeHtml(n)}</div>`).join("")}
          </div>
        </div>
      `);
    }

    listEl.innerHTML = htmlParts.join("");

    listEl.querySelectorAll(".s2-tr-area").forEach((ta) => {
      ta.addEventListener("input", () => {
        const qi = Number(ta.dataset.qi);
        document.getElementById(`s2wc_${qi}`).textContent = `${countWords(ta.value)} từ`;
        const a = getAttempt(getPartKey());
        a.transcripts[`q${qi + 1}`] = ta.value;
        saveState();
      });
    });

    listEl.querySelectorAll(".s2-rescore-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const a = getAttempt(getPartKey());
        a.step1Done = true;
        const avg = computePartAggregateScore(activeTestIdx, activePart);
        if (a.step1Score === null) a.step1Score = avg;
        a.step2Score = avg;
        saveState();
        renderStep2();
        showToast("📊 Đã cập nhật điểm soát lại B2!");
      });
    });

    listEl.querySelectorAll(".s2-retry-rec-btn").forEach((btn) => {
      btn.addEventListener("click", () => toggleStep2QuickRetry(Number(btn.dataset.qi), btn));
    });
  }

  function stopStep2QuickRetry(saveAudio = false) {
    if (step2RetryTimer) {
      clearInterval(step2RetryTimer);
      step2RetryTimer = null;
    }
    if (step2RetrySpeech) {
      try { step2RetrySpeech.stop(); } catch {}
      step2RetrySpeech = null;
    }
    if (step2RetryRecorder && step2RetryRecorder.state !== "inactive") {
      if (!saveAudio) step2RetryRecorder.onstop = null;
      try { step2RetryRecorder.stop(); } catch {}
    }
    activeStep2RetryKey = null;
    if (persistentMicStream && persistentMicStream.active) updateMicUI("ready");
  }

  async function toggleStep2QuickRetry(qi, btnEl) {
    const recKey = getRecKey(activeTestIdx, activePart, qi);
    if (activeStep2RetryKey === recKey) {
      playBeep(520, 0.25);
      stopStep2QuickRetry(true);
      return;
    }

    stopStep2QuickRetry(false);
    const ok = await ensureMicReady();
    if (!ok) return;

    activeStep2RetryKey = recKey;
    const tpl = D.templates[activePart];
    let left = tpl.speakSec;
    const timerSpan = document.getElementById(`s2RetryTimer_${qi}`);
    const ta = document.querySelector(`.s2-tr-area[data-qi="${qi}"]`);
    btnEl.textContent = "⏹️ Dừng & Lưu lần 2";
    btnEl.className = "btn btn-danger btn-sm s2-retry-rec-btn";
    updateMicUI("rec");
    playBeep(880, 0.2);

    const chunks = [];
    const tSnap = activeTestIdx;
    const pSnap = activePart;
    try {
      step2RetryRecorder = new MediaRecorder(persistentMicStream);
      step2RetryRecorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };
      step2RetryRecorder.onstop = async () => {
        if (chunks.length > 0) {
          const blob = createRecordedBlob(chunks, step2RetryRecorder);
          await RecDB.save(recKey, blob);
        }
        releaseMicTracksOnMobile();
        const a = getAttempt(getPartKey(tSnap, pSnap));
        a.step1Done = true;
        a.step2Score = computePartAggregateScore(tSnap, pSnap);
        saveState();
        if (tSnap === activeTestIdx && pSnap === activePart && activeStep === 2) {
          renderStep2();
          showToast("✅ Đã lưu bản thu Lần 2 & cập nhật điểm B2!");
        }
      };
      step2RetryRecorder.start();
    } catch {}

    let fin = "";
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (SR && window.location.protocol !== "file:") {
      try {
        step2RetrySpeech = new SR();
        step2RetrySpeech.lang = "en-US";
        step2RetrySpeech.continuous = true;
        step2RetrySpeech.interimResults = true;
        step2RetrySpeech.onresult = (event) => {
          let inter = "";
          for (let i = event.resultIndex; i < event.results.length; i++) {
            const tr = event.results[i][0].transcript;
            if (event.results[i].isFinal) fin += tr + " ";
            else inter += tr;
          }
          const combined = (fin + inter).trim();
          if (ta) ta.value = combined;
          const wcEl = document.getElementById(`s2wc_${qi}`);
          if (wcEl) wcEl.textContent = `${countWords(combined)} từ`;
          const a = getAttempt(getPartKey(tSnap, pSnap));
          a.transcripts[`q${qi + 1}`] = combined;
          saveState();
        };
        step2RetrySpeech.start();
      } catch {}
    }

    if (timerSpan) timerSpan.textContent = `🔴 Đang thu: ${formatSec(left)}`;
    step2RetryTimer = setInterval(() => {
      left--;
      if (timerSpan) timerSpan.textContent = `🔴 Đang thu: ${formatSec(left)}`;
      if (left <= 0) {
        playBeep(520, 0.3);
        stopStep2QuickRetry(true);
      }
    }, 1000);
  }

  // ==================== STEP 3: DEEP STUDY (IDEA TREE + HIDDEN VI + VOCAB) ====================
  function renderStep3() {
    const test = getActiveTest();
    const partData = test.parts[activePart];
    const tpl = D.templates[activePart];
    const key = getPartKey();
    const isMastered = !!state.masteredParts[key];

    document.getElementById("step3PartHeading").textContent = `${test.title} — ${tpl.name}`;

    // Mastered Button
    const mBtn = document.getElementById("markMasteredBtn");
    mBtn.textContent = isMastered ? "★ Đã thuộc lòng phần này" : "☆ Đánh dấu đã thuộc lòng";
    mBtn.className = isMastered ? "btn btn-success btn-sm" : "btn btn-outline btn-sm";

    // VI toggle state (Hidden by default per skill!)
    const viBtn = document.getElementById("toggleViAllBtn");
    viBtn.textContent = showViInStep3 ? "🙈 Ẩn bản dịch tiếng Việt" : "👁️ Hiện bản dịch tiếng Việt";

    // Picture Stage
    const picStage = document.getElementById("step3PictureStage");
    const picImg = document.getElementById("step3PictureImg");
    const picCap = document.getElementById("step3PictureCaption");
    if (activePart === "part2") {
      picImg.src = test.p2Img;
      picCap.textContent = "📷 Hình Part 2 — Dùng Checklist 6 ý (Người → Ở đâu → Đang làm gì V-ing → Xung quanh → Vẻ mặt → Nghề nghiệp)";
      picStage.classList.remove("hidden");
    } else if (activePart === "part3") {
      picImg.src = test.p3Img;
      picCap.textContent = "📷 Cặp hình Part 3 — Dùng khung: When I look at the first picture... Moving on to the second picture...";
      picStage.classList.remove("hidden");
    } else {
      picStage.classList.add("hidden");
    }

    // Memory Tip & Trap
    document.getElementById("step3TipBox").innerHTML =
      `<strong>🧠 Mẹo ghi nhớ &amp; Bẫy đề:</strong> ${escapeHtml(partData.tip || "")}`;

    // Questions with hidden-by-default Vietnamese translation
    document.getElementById("step3QuestionList").innerHTML = partData.questions
      .map((q, idx) => {
        const vi = (partData.questionsVi && partData.questionsVi[idx]) || "";
        return `
          <li>
            <div>${escapeHtml(q)}</div>
            <div class="q-vi-sub ${showViInStep3 ? "" : "hidden"}">🇻🇳 ${escapeHtml(vi)}</div>
          </li>`;
      })
      .join("");

    // Quick Template
    document.getElementById("step3TemplatePre").textContent = tpl.formula;

    // Idea Tree
    renderIdeaTree(partData.tree);

    // Pronunciation Tips
    const pronWrap = document.getElementById("pronTipsWrap");
    pronWrap.innerHTML = partData.pronTips
      .map(
        (p) => `
        <div class="pron-item">
          <div>
            <span class="pron-word">${escapeHtml(p.word)}</span>
            <span class="pron-ipa">${escapeHtml(p.ipa)}</span>
            <div class="pron-note">${escapeHtml(p.note)}</div>
          </div>
          <button class="btn-mini pron-speak-btn" data-word="${escapeHtml(p.word)}">🔊 Nghe</button>
        </div>`
      )
      .join("");
    pronWrap.querySelectorAll(".pron-speak-btn").forEach((b) => {
      b.addEventListener("click", () => speakEnglish(b.dataset.word, 0.85));
    });

    // Vocab Bank for this part
    const vocabGrid = document.getElementById("step3VocabGrid");
    const sourceLabel = `${activePart.toUpperCase()} · Đề ${activeTestIdx + 1}`;
    vocabGrid.innerHTML = (partData.vocab || [])
      .map((v, i) => {
        const saved = isWordSaved(v.word);
        return `
          <div class="vchip-card">
            <div>
              <div class="vchip-word">${escapeHtml(v.word)}</div>
              <div class="vchip-ipa">${escapeHtml(v.ipa || "")}</div>
              <div class="vchip-meaning">${escapeHtml(v.meaning)}</div>
            </div>
            <div class="vchip-actions">
              <button class="btn-mini vchip-speak" data-word="${escapeHtml(v.word)}">🔊</button>
              <button class="btn-mini vchip-save ${saved ? "saved" : ""}" data-vi="${i}">${saved ? "✓ Đã lưu" : "+ Lưu"}</button>
            </div>
          </div>`;
      })
      .join("");

    vocabGrid.querySelectorAll(".vchip-speak").forEach((b) => {
      b.addEventListener("click", () => speakEnglish(b.dataset.word, 0.9));
    });
    vocabGrid.querySelectorAll(".vchip-save").forEach((b) => {
      b.addEventListener("click", () => {
        const item = partData.vocab[Number(b.dataset.vi)];
        toggleWordInHub({ ...item, source: sourceLabel });
        renderStep3();
      });
    });

    // Bilingual Sample (VI hidden by default!)
    document.getElementById("sampleEnText").textContent = partData.sample;
    document.getElementById("sampleViText").textContent = partData.sampleVi;
    syncSampleViVisibility();
  }

  function syncSampleViVisibility() {
    const wrap = document.getElementById("sampleContentWrap");
    const viCol = document.getElementById("sampleViCol");
    const btn = document.getElementById("toggleSampleViBtn");
    viCol.classList.toggle("hidden", !showViInStep3);
    wrap.classList.toggle("show-vi", showViInStep3);
    btn.textContent = showViInStep3 ? "🙈 Ẩn bản dịch bài mẫu" : "👁️ Hiện bản dịch bài mẫu";
  }

  function renderIdeaTree(treeData) {
    const wrap = document.getElementById("ideaTreeWrap");
    wrap.innerHTML = treeData
      .map((b) => {
        const leavesHtml = b.leaves
          .map((leaf) => {
            if (currentTreeMode === "keywords") {
              const short = leaf.split(" ").slice(0, 5).join(" ") + (leaf.split(" ").length > 5 ? "..." : "");
              return `<li>${escapeHtml(short)}</li>`;
            }
            if (currentTreeMode === "recall") {
              return `<li><span class="recall-blur" title="Bấm để xem">${escapeHtml(leaf)}</span></li>`;
            }
            return `<li>${escapeHtml(leaf)}</li>`;
          })
          .join("");
        return `
          <div class="tree-branch">
            <div class="tree-branch-title">🌿 ${escapeHtml(b.branch)}</div>
            <ul class="tree-leaves">${leavesHtml}</ul>
          </div>`;
      })
      .join("");

    wrap.querySelectorAll(".recall-blur").forEach((el) => {
      el.addEventListener("click", () => el.classList.toggle("revealed"));
    });
  }

  // ==================== STEP 4: SHADOWING STUDIO ====================
  function buildShadowSegments() {
    const segs = [];
    const indices = shadowScope === "all10" ? D.tests.map((_, i) => i) : [activeTestIdx];
    indices.forEach((ti) => {
      const t = D.tests[ti];
      const p = t.parts[activePart];
      const enChunks = p.sampleChunks && p.sampleChunks.length ? p.sampleChunks : [p.sample];
      const viChunks = p.sampleViChunks && p.sampleViChunks.length ? p.sampleViChunks : [p.sampleVi];
      enChunks.forEach((en, ci) => {
        const qRef =
          activePart === "part4"
            ? ci === 0
              ? "Mở bài Template Part 4"
              : ci === 1
              ? `Câu 1: ${p.questions[0]}`
              : ci === 2
              ? `Câu 2: ${p.questions[1] || ""}`
              : `Câu 3: ${p.questions[2] || ""}`
            : p.questions[ci] || p.questions[0];
        segs.push({
          testNum: ti + 1,
          chunkNum: ci + 1,
          chunkTotal: enChunks.length,
          qRef,
          en,
          vi: viChunks[ci] || viChunks[0] || ""
        });
      });
    });
    return segs;
  }

  function renderStep4() {
    stopShadowing();
    shadowSegments = buildShadowSegments();
    if (shadowIdx >= shadowSegments.length) shadowIdx = 0;

    document.querySelectorAll("#shadowScopePills .btn-mini").forEach((b) => {
      b.classList.toggle("active", b.dataset.scope === shadowScope);
    });
    document.querySelectorAll("#shadowSpeedPills .btn-mini").forEach((b) => {
      b.classList.toggle("active", Number(b.dataset.rate) === shadowRate);
    });
    const isMastered = !!state.masteredParts[getPartKey()];
    document.getElementById("step4MarkMasterBtn").textContent = isMastered
      ? "★ Đã thuộc lòng Đề này"
      : "☆ Đánh dấu đã thuộc Đề này";
    renderShadowCurrentSegment();
  }

  function renderShadowCurrentSegment() {
    const seg = shadowSegments[shadowIdx];
    if (!seg) return;

    document.getElementById("shadowSegBadge").textContent =
      `Đề ${seg.testNum} · Đoạn ${shadowIdx + 1}/${shadowSegments.length}`;
    document.getElementById("shadowQuestionRef").textContent = `📌 ${seg.qRef}`;

    const enBox = document.getElementById("shadowEnBox");
    enBox.textContent = seg.en;
    enBox.classList.toggle("blind", !shadowShowEn);

    const viBox = document.getElementById("shadowViBox");
    viBox.textContent = `🇻🇳 ${seg.vi}`;
    viBox.classList.toggle("hidden", !shadowShowVi);

    const enBtn = document.getElementById("shadowToggleEnBtn");
    enBtn.textContent = shadowShowEn ? "🇬🇧 Hiện EN" : "🙈 Ẩn EN (Mù chữ)";
    enBtn.classList.toggle("active", shadowShowEn);

    const viBtn = document.getElementById("shadowToggleViBtn");
    viBtn.textContent = shadowShowVi ? "🇻🇳 Hiện VI" : "🇻🇳 Ẩn VI";
    viBtn.classList.toggle("active", shadowShowVi);

    const loopBtn = document.getElementById("shadowLoopBtn");
    loopBtn.textContent = shadowLoop ? "🔁 Lặp 1 đoạn: Bật" : "🔁 Lặp 1 đoạn: Tắt";
    loopBtn.classList.toggle("active", shadowLoop);

    const autoBtn = document.getElementById("shadowAutoNextBtn");
    autoBtn.textContent = shadowAutoNext ? "⏭ Tự chuyển: Bật" : "⏭ Tự chuyển: Tắt";
    autoBtn.classList.toggle("active", shadowAutoNext);

    document.getElementById("shadowPlayBtn").textContent = shadowPlaying ? "⏸ Dừng đọc" : "▶ Nghe & Nhại theo";
  }

  function playShadowSegment() {
    const seg = shadowSegments[shadowIdx];
    if (!seg) return;
    shadowPlaying = true;
    renderShadowCurrentSegment();

    const cleanSpeak = seg.en.replace(/^Q[123]:\s*/i, "");
    speakEnglish(cleanSpeak, shadowRate, () => {
      if (!shadowPlaying) return;
      if (shadowLoop) {
        setTimeout(() => {
          if (shadowPlaying) playShadowSegment();
        }, 700);
      } else if (shadowAutoNext && shadowIdx < shadowSegments.length - 1) {
        shadowIdx++;
        renderShadowCurrentSegment();
        setTimeout(() => {
          if (shadowPlaying) playShadowSegment();
        }, 700);
      } else {
        shadowPlaying = false;
        renderShadowCurrentSegment();
      }
    });
  }

  function stopShadowing() {
    shadowPlaying = false;
    cancelSpeech();
    if (shadowRecorder && shadowRecorder.state !== "inactive") {
      try { shadowRecorder.stop(); } catch {}
    }
    const playBtn = document.getElementById("shadowPlayBtn");
    if (playBtn) playBtn.textContent = "▶ Nghe & Nhại theo";
  }

  async function toggleShadowMicRec() {
    const btn = document.getElementById("shadowRecBtn");
    const status = document.getElementById("shadowRecStatus");
    const audioEl = document.getElementById("shadowRecAudio");

    if (shadowRecorder && shadowRecorder.state === "recording") {
      shadowRecorder.stop();
      btn.textContent = "🎙️ Ghi âm nhại đoạn này";
      btn.className = "btn btn-outline btn-sm";
      return;
    }

    const ok = await ensureMicReady();
    if (!ok) return;

    cancelSpeech();
    shadowPlaying = false;
    renderShadowCurrentSegment();

    shadowAudioChunks = [];
    try {
      shadowRecorder = new MediaRecorder(persistentMicStream);
      shadowRecorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) shadowAudioChunks.push(e.data);
      };
      shadowRecorder.onstop = () => {
        if (shadowAudioChunks.length > 0) {
          if (shadowRecUrl) URL.revokeObjectURL(shadowRecUrl);
          shadowRecUrl = URL.createObjectURL(createRecordedBlob(shadowAudioChunks, shadowRecorder));
          audioEl.src = shadowRecUrl;
          audioEl.classList.remove("hidden");
          status.textContent = "✅ Đã thu xong! Bấm phát để so sánh giọng của bạn với mẫu.";
        }
        releaseMicTracksOnMobile();
        if (persistentMicStream && persistentMicStream.active) updateMicUI("ready");
      };
      shadowRecorder.start();
      updateMicUI("rec");
      btn.textContent = "⏹️ Dừng thu nhại";
      btn.className = "btn btn-danger btn-sm";
      status.textContent = "🔴 Đang ghi âm nhại theo... Nói xong bấm Dừng.";
    } catch {}
  }

  // ==================== MODE 2: MASTERY DRILL (CARDS, FLASHCARDS, MIX QUIZ) ====================
  function renderDrillView() {
    document.querySelectorAll("#drillSubTabs .drill-tab").forEach((b) => {
      b.classList.toggle("active", b.dataset.drill === activeDrillSub);
    });
    ["cards", "flashcards", "mixquiz"].forEach((d) => {
      document.getElementById(`drillPanel-${d}`).classList.toggle("active", d === activeDrillSub);
    });

    if (activeDrillSub === "cards") renderDrillCards();
    else if (activeDrillSub === "flashcards") renderPartFlashcards();
    else if (activeDrillSub === "mixquiz") {
      if (!currentMixItem || currentMixItem.part !== activePart) drawRandomMixItem();
      else renderMixCard();
    }
  }

  function renderDrillCards() {
    const sel = document.getElementById("drillTestFilterSelect");
    sel.innerHTML =
      `<option value="all" ${drillTestFilter === "all" ? "selected" : ""}>Tất cả 10 bộ đề</option>` +
      D.tests
        .map((t, i) => `<option value="${i}" ${String(drillTestFilter) === String(i) ? "selected" : ""}>Đề ${i + 1} — ${escapeHtml(t.shortTag)}</option>`)
        .join("");

    let masteredCount = 0;
    D.tests.forEach((t) => {
      if (state.masteredParts[`${t.id}_${activePart}`]) masteredCount++;
    });
    const pills = document.querySelectorAll("#drillCardFilterPills .btn-mini");
    pills[0].textContent = `Tất cả (${D.tests.length})`;
    pills[1].textContent = `Chưa thuộc (${D.tests.length - masteredCount})`;
    pills[2].textContent = `Đã thuộc (${masteredCount})`;
    pills.forEach((p) => p.classList.toggle("active", p.dataset.filter === drillCardFilter));

    const filtered = D.tests
      .map((t, idx) => ({ t, idx, key: `${t.id}_${activePart}`, mastered: !!state.masteredParts[`${t.id}_${activePart}`] }))
      .filter((x) => {
        if (drillTestFilter !== "all" && String(x.idx) !== String(drillTestFilter)) return false;
        if (drillCardFilter === "mastered") return x.mastered;
        if (drillCardFilter === "unmastered") return !x.mastered;
        return true;
      });

    const grid = document.getElementById("drillCardsGrid");
    if (!filtered.length) {
      grid.innerHTML = `<div class="muted" style="grid-column:1/-1;text-align:center;padding:24px">🎉 Không còn thẻ nào trong bộ lọc này!</div>`;
      return;
    }

    grid.innerHTML = filtered
      .map(({ t, idx, key, mastered }) => {
        const p = t.parts[activePart];
        const thumb = activePart === "part2" ? t.p2Img : activePart === "part3" ? t.p3Img : "";
        return `
          <div class="drill-card ${mastered ? "mastered" : ""}">
            <div class="card-head-flex" style="margin-bottom:2px">
              <strong>Đề ${idx + 1} · ${escapeHtml(t.shortTag)}</strong>
              <button class="btn-mini dc-toggle-master ${mastered ? "saved" : ""}" data-key="${key}">
                ${mastered ? "★ Đã thuộc" : "☆ Đánh dấu thuộc"}
              </button>
            </div>
            ${thumb ? `<img class="drill-card-img" src="${thumb}" alt="Hình đề ${idx + 1}" />` : ""}
            <div style="font-size:13px;font-weight:700;color:#0f172a">
              ${p.questions.map((q) => `<div>${escapeHtml(q)}</div>`).join("")}
            </div>
            <div class="tip-trap-box" style="margin-top:2px;font-size:12.5px;padding:8px 10px">
              <strong>🧠 Mẹo:</strong> ${escapeHtml(p.tip)}
            </div>
            <div style="font-size:12.5px;color:#334155">
              ${p.tree.map((b) => `<div><strong>🌿 ${escapeHtml(b.branch)}:</strong> ${escapeHtml(b.leaves.join(" • "))}</div>`).join("")}
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:auto;padding-top:6px">
              <button class="btn-mini dc-speak-sample" data-idx="${idx}">🔊 Nghe bài mẫu</button>
              <button class="btn-mini dc-open-b3" data-idx="${idx}">📖 Học kỹ B3</button>
              <button class="btn-mini dc-open-tr" data-idx="${idx}" style="color:#23085a;border-color:#c3c1dd">🏛️ Thi TestReach</button>
            </div>
          </div>`;
      })
      .join("");

    grid.querySelectorAll(".dc-toggle-master").forEach((b) => {
      b.addEventListener("click", () => {
        const k = b.dataset.key;
        state.masteredParts[k] = !state.masteredParts[k];
        saveState();
        renderPartView();
      });
    });
    grid.querySelectorAll(".dc-speak-sample").forEach((b) => {
      b.addEventListener("click", () => {
        const p = D.tests[Number(b.dataset.idx)].parts[activePart];
        speakPlaylist(p.sampleChunks && p.sampleChunks.length ? p.sampleChunks : [p.sample], 0.96);
      });
    });
    grid.querySelectorAll(".dc-open-b3").forEach((b) => {
      b.addEventListener("click", () => {
        activeTestIdx = Number(b.dataset.idx);
        activePartMode = "practice4";
        activeStep = 3;
        renderPartView();
      });
    });
    grid.querySelectorAll(".dc-open-tr").forEach((b) => {
      b.addEventListener("click", () => {
        TestReachEngine.openPreview(Number(b.dataset.idx), activePart, "strict");
      });
    });
  }

  // DRILL 2: PART VOCAB & IPA FLASHCARDS
  function buildPartFcDeck() {
    const items = FULL_VOCAB_BANK.filter((v) => v.part === activePart);
    return items.filter((v) => {
      if (partFcFilter === "unmastered") return !state.masteredPartVocab[v.id];
      if (partFcFilter === "saved") return isWordSaved(v.word);
      return true;
    });
  }

  function renderPartFlashcards() {
    document.querySelectorAll("#partFcFilterPills .btn-mini").forEach((b) => {
      b.classList.toggle("active", b.dataset.filter === partFcFilter);
    });
    partFcDeck = buildPartFcDeck();
    if (partFcIdx >= partFcDeck.length) partFcIdx = 0;
    renderCurrentPartFlashcard();
  }

  function renderCurrentPartFlashcard() {
    const card = document.getElementById("partFcCard");
    card.classList.remove("flipped");
    const counter = document.getElementById("partFcCounter");

    if (!partFcDeck.length) {
      counter.textContent = "0 / 0";
      document.getElementById("partFcTag").textContent = activePart.toUpperCase();
      document.getElementById("partFcWord").textContent = "🎉 Đã thuộc hết thẻ trong mục này!";
      document.getElementById("partFcIpa").textContent = "Chuyển bộ lọc sang 'Tất cả' để ôn lại.";
      document.getElementById("partFcMeaning").textContent = "Xuất sắc!";
      document.getElementById("partFcBackWord").textContent = "";
      return;
    }

    const item = partFcDeck[partFcIdx];
    counter.textContent = `${partFcIdx + 1} / ${partFcDeck.length}`;
    document.getElementById("partFcTag").textContent = item.source;
    document.getElementById("partFcWord").textContent = item.word;
    document.getElementById("partFcIpa").textContent = item.ipa || "";
    document.getElementById("partFcMeaning").textContent = item.meaning;
    document.getElementById("partFcBackWord").textContent = `${item.word} ${item.ipa || ""}`;

    const saveBtn = document.getElementById("partFcSaveBtn");
    const saved = isWordSaved(item.word);
    saveBtn.textContent = saved ? "✓ Đã lưu vào sổ" : "+ Lưu vào sổ";
  }

  // DRILL 3: ANTI-ROTE MIXED QUIZ
  function stopMixTimer() {
    if (mixTimerInterval) {
      clearInterval(mixTimerInterval);
      mixTimerInterval = null;
    }
    const tp = document.getElementById("mixTimerPill");
    if (tp) tp.classList.remove("running");
    const startBtn = document.getElementById("mixStartTimerBtn");
    const stopBtn = document.getElementById("mixStopTimerBtn");
    if (startBtn) startBtn.classList.remove("hidden");
    if (stopBtn) stopBtn.classList.add("hidden");
  }

  function drawRandomMixItem() {
    stopMixTimer();
    const tIdx = Math.floor(Math.random() * D.tests.length);
    const qIdx = activePart === "part4" ? 0 : Math.floor(Math.random() * 3);
    currentMixItem = { testIdx: tIdx, part: activePart, qIdx };
    renderMixCard();
  }

  function renderMixCard() {
    if (!currentMixItem) return;
    const t = D.tests[currentMixItem.testIdx];
    const p = t.parts[currentMixItem.part];
    const tpl = D.templates[currentMixItem.part];
    mixSecLeft = tpl.speakSec;

    document.getElementById("mixStatsPill").textContent = `Đã phản xạ: ${state.mixCount} câu`;
    document.getElementById("mixSourceBadge").textContent =
      `Đề ${currentMixItem.testIdx + 1} · ${currentMixItem.part.toUpperCase()} (${t.shortTag})`;
    document.getElementById("mixTimerPill").textContent = formatSec(mixSecLeft);

    const picStage = document.getElementById("mixPictureStage");
    const picImg = document.getElementById("mixPictureImg");
    if (currentMixItem.part === "part2") {
      picImg.src = t.p2Img;
      picStage.classList.remove("hidden");
    } else if (currentMixItem.part === "part3") {
      picImg.src = t.p3Img;
      picStage.classList.remove("hidden");
    } else {
      picStage.classList.add("hidden");
    }

    const promptEl = document.getElementById("mixPromptText");
    if (currentMixItem.part === "part4") {
      promptEl.textContent = p.questions.join("\n");
    } else {
      promptEl.textContent = p.questions[currentMixItem.qIdx] || p.questions[0];
    }

    document.getElementById("mixRevealBox").classList.add("hidden");
    document.getElementById("mixTipBox").innerHTML = `<strong>🧠 Mẹo &amp; Bẫy:</strong> ${escapeHtml(p.tip)}`;
    document.getElementById("mixTreeBox").innerHTML = p.tree
      .map(
        (b) => `
        <div class="tree-branch">
          <div class="tree-branch-title">🌿 ${escapeHtml(b.branch)}</div>
          <ul class="tree-leaves">${b.leaves.map((l) => `<li>${escapeHtml(l)}</li>`).join("")}</ul>
        </div>`
      )
      .join("");
    document.getElementById("mixSampleText").textContent = p.sample;
  }

  // ==================== FULL VOCABULARY HUB ====================
  function renderVocabHub() {
    updateGlobalCounters();
    const total = state.savedVocab.length;
    const mastered = state.savedVocab.filter((v) => v.mastered).length;
    document.getElementById("vhTotal").textContent = total;
    document.getElementById("vhLearning").textContent = total - mastered;
    document.getElementById("vhMastered").textContent = mastered;

    document.querySelectorAll("#vocabModeTabs .drill-tab").forEach((b) => {
      b.classList.toggle("active", b.dataset.vmode === activeVocabMode);
    });
    ["list", "fc", "quiz"].forEach((m) => {
      document.getElementById(`vocabPanel-${m}`).classList.toggle("active", m === activeVocabMode);
    });

    if (activeVocabMode === "list") renderVocabList();
    else if (activeVocabMode === "fc") renderVhFlashcards();
    else if (activeVocabMode === "quiz") renderVhQuiz();
  }

  function renderVocabList() {
    document.querySelectorAll("#vocabListFilterPills .btn-mini").forEach((b) => {
      b.classList.toggle("active", b.dataset.vfilter === vocabListFilter);
    });

    const q = vocabSearchQuery.trim().toLowerCase();
    const filtered = state.savedVocab.filter((v) => {
      if (vocabListFilter === "learning" && v.mastered) return false;
      if (vocabListFilter === "mastered" && !v.mastered) return false;
      if (q && !v.word.toLowerCase().includes(q) && !v.meaning.toLowerCase().includes(q)) return false;
      return true;
    });

    const wrap = document.getElementById("vocabListWrap");
    if (!filtered.length) {
      wrap.innerHTML = `<div class="muted" style="text-align:center;padding:24px">
        ${state.savedVocab.length === 0 ? 'Chưa có từ nào trong Sổ Từ Vựng. Hãy bấm <strong>"✨ Nạp 15 cụm B2 cốt lõi"</strong> hoặc bấm <strong>"+ Lưu"</strong> ở Bước 3!' : "Không tìm thấy từ phù hợp bộ lọc."}
      </div>`;
      return;
    }

    wrap.innerHTML = filtered
      .map(
        (v) => `
        <div class="vlist-item ${v.mastered ? "mastered" : ""}">
          <div class="vlist-main">
            <div>
              <strong style="font-size:15px;color:#0f172a">${escapeHtml(v.word)}</strong>
              <span class="pron-ipa">${escapeHtml(v.ipa || "")}</span>
              <span style="font-size:11px;color:var(--muted);margin-left:6px">(${escapeHtml(v.source || "")})</span>
            </div>
            <div style="font-size:13.5px;color:#334155">${escapeHtml(v.meaning)}</div>
          </div>
          <div class="vlist-actions">
            <button class="btn-mini vl-speak" data-word="${escapeHtml(v.word)}">🔊 Nghe</button>
            <button class="btn-mini vl-master ${v.mastered ? "saved" : ""}" data-id="${escapeHtml(v.id)}">${v.mastered ? "✓ Đã thuộc" : "☆ Đánh dấu thuộc"}</button>
            <button class="btn-mini vl-del" data-id="${escapeHtml(v.id)}">🗑️</button>
          </div>
        </div>`
      )
      .join("");

    wrap.querySelectorAll(".vl-speak").forEach((b) => {
      b.addEventListener("click", () => speakEnglish(b.dataset.word, 0.9));
    });
    wrap.querySelectorAll(".vl-master").forEach((b) => {
      b.addEventListener("click", () => {
        const item = state.savedVocab.find((x) => x.id === b.dataset.id);
        if (item) {
          item.mastered = !item.mastered;
          saveState();
          renderVocabHub();
        }
      });
    });
    wrap.querySelectorAll(".vl-del").forEach((b) => {
      b.addEventListener("click", () => {
        state.savedVocab = state.savedVocab.filter((x) => x.id !== b.dataset.id);
        saveState();
        renderVocabHub();
      });
    });
  }

  function renderVhFlashcards() {
    document.querySelectorAll("#vhFcFilterPills .btn-mini").forEach((b) => {
      b.classList.toggle("active", b.dataset.filter === vhFcFilter);
    });
    vhFcDeck = state.savedVocab.filter((v) => {
      if (vhFcFilter === "learning") return !v.mastered;
      if (vhFcFilter === "mastered") return v.mastered;
      return true;
    });
    if (vhFcIdx >= vhFcDeck.length) vhFcIdx = 0;

    const card = document.getElementById("vhFcCard");
    card.classList.remove("flipped");
    const counter = document.getElementById("vhFcCounter");

    if (!vhFcDeck.length) {
      counter.textContent = "0 / 0";
      document.getElementById("vhFcTag").textContent = "Sổ Từ Vựng";
      document.getElementById("vhFcWord").textContent =
        state.savedVocab.length === 0 ? "Chưa có từ nào được lưu" : "🎉 Đã thuộc hết thẻ trong mục này!";
      document.getElementById("vhFcIpa").textContent =
        state.savedVocab.length === 0 ? "Hãy bấm '✨ Nạp 15 cụm B2 cốt lõi' ở trên để thử ngay!" : "";
      document.getElementById("vhFcMeaning").textContent = "—";
      document.getElementById("vhFcBackWord").textContent = "";
      return;
    }

    const item = vhFcDeck[vhFcIdx];
    counter.textContent = `${vhFcIdx + 1} / ${vhFcDeck.length}`;
    document.getElementById("vhFcTag").textContent = item.source || "Sổ Từ Vựng";
    document.getElementById("vhFcWord").textContent = item.word;
    document.getElementById("vhFcIpa").textContent = item.ipa || "";
    document.getElementById("vhFcMeaning").textContent = item.meaning;
    document.getElementById("vhFcBackWord").textContent = `${item.word} ${item.ipa || ""}`;
  }

  function renderVhQuiz() {
    const scorePill = document.getElementById("vhQuizScorePill");
    scorePill.textContent = `Đúng: ${vhQuizState.correct} / ${vhQuizState.total} · Chuỗi: ${vhQuizState.streak} 🔥`;

    const pool = state.savedVocab.length > 0 ? state.savedVocab : [];
    const optsWrap = document.getElementById("vhQuizOptions");
    const fb = document.getElementById("vhQuizFeedback");
    const nextBtn = document.getElementById("vhQuizNextBtn");

    if (!pool.length) {
      document.getElementById("vhQuizWord").textContent = "Chưa có từ trong Sổ Từ Vựng";
      document.getElementById("vhQuizIpa").textContent = "Hãy lưu từ ở Bước 3 hoặc bấm '✨ Nạp 15 cụm B2 cốt lõi' ở trên!";
      optsWrap.innerHTML = "";
      fb.classList.add("hidden");
      nextBtn.classList.add("hidden");
      return;
    }

    if (!vhQuizState.current) {
      pickNextVhQuizQuestion();
    }
    const q = vhQuizState.current;
    document.getElementById("vhQuizWord").textContent = q.target.word;
    document.getElementById("vhQuizIpa").textContent = q.target.ipa || "";
    fb.classList.add("hidden");
    nextBtn.classList.add("hidden");

    const letters = ["A", "B", "C", "D"];
    optsWrap.innerHTML = q.options
      .map(
        (opt, i) => `
        <button class="vquiz-opt" data-idx="${i}">
          <strong>${letters[i]}.</strong> ${escapeHtml(opt.meaning)}
        </button>`
      )
      .join("");

    optsWrap.querySelectorAll(".vquiz-opt").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (vhQuizState.answered) return;
        vhQuizState.answered = true;
        vhQuizState.total++;
        const chosenIdx = Number(btn.dataset.idx);
        const isCorrect = q.options[chosenIdx].id === q.target.id;

        optsWrap.querySelectorAll(".vquiz-opt").forEach((b, bi) => {
          b.disabled = true;
          if (q.options[bi].id === q.target.id) b.classList.add("correct");
          else if (bi === chosenIdx && !isCorrect) b.classList.add("wrong");
        });

        if (isCorrect) {
          vhQuizState.correct++;
          vhQuizState.streak++;
          fb.style.background = "var(--success-soft)";
          fb.style.color = "var(--success)";
          fb.textContent = `✅ Chính xác! "${q.target.word}" = ${q.target.meaning}`;
        } else {
          vhQuizState.streak = 0;
          fb.style.background = "var(--danger-soft)";
          fb.style.color = "var(--danger)";
          fb.textContent = `❌ Chưa đúng! Đáp án: "${q.target.word}" = ${q.target.meaning}`;
        }
        fb.classList.remove("hidden");
        nextBtn.classList.remove("hidden");
        scorePill.textContent = `Đúng: ${vhQuizState.correct} / ${vhQuizState.total} · Chuỗi: ${vhQuizState.streak} 🔥`;
      });
    });
  }

  function pickNextVhQuizQuestion() {
    const pool = state.savedVocab;
    if (!pool.length) {
      vhQuizState.current = null;
      return;
    }
    const learningPool = pool.filter((v) => !v.mastered);
    const pickFrom = learningPool.length ? learningPool : pool;
    const target = pickFrom[Math.floor(Math.random() * pickFrom.length)];

    // Build 3 distractors from savedVocab + FULL_VOCAB_BANK
    const distractorCandidates = [...state.savedVocab, ...FULL_VOCAB_BANK].filter(
      (v) => v.id !== target.id && v.meaning.toLowerCase() !== target.meaning.toLowerCase()
    );
    const shuffledDist = distractorCandidates.sort(() => Math.random() - 0.5);
    const distractors = [];
    const seenMeaning = new Set([target.meaning.toLowerCase()]);
    for (const d of shuffledDist) {
      const ml = d.meaning.toLowerCase();
      if (!seenMeaning.has(ml)) {
        seenMeaning.add(ml);
        distractors.push(d);
      }
      if (distractors.length === 3) break;
    }
    const options = [target, ...distractors].sort(() => Math.random() - 0.5);
    vhQuizState.current = { target, options };
    vhQuizState.answered = false;
  }

  // ==================== BACKUP & TRANSFER ====================
  function generateBackupCode() {
    const payload = JSON.stringify({ v: 2, exportedAt: new Date().toISOString(), state });
    return btoa(unescape(encodeURIComponent(payload)));
  }

  function restoreFromPayload(rawStr) {
    const trimmed = (rawStr || "").trim();
    if (!trimmed) throw new Error("Vui lòng dán mã sao lưu hoặc chọn file JSON.");
    let jsonStr = trimmed;
    if (!trimmed.startsWith("{")) {
      jsonStr = decodeURIComponent(escape(atob(trimmed)));
    }
    const parsed = JSON.parse(jsonStr);
    const incoming = parsed.state || parsed;
    if (typeof incoming !== "object" || !incoming) throw new Error("Dữ liệu sao lưu không hợp lệ.");
    state = Object.assign(defaultState(), incoming);
    saveState();
    updateGlobalCounters();
    if (activeNavTab === "overview") renderOverview();
    else if (activeNavTab === "vocab") renderVocabHub();
    else renderPartView();
  }

  // ==================== AUTHENTIC TESTREACH EXAM ENGINE ====================
  const TestReachEngine = (function () {
    const overlay = document.getElementById("testreachOverlay");
    const stages = [
      "trStagePreview",
      "trStageLoading",
      "trStageInstructions",
      "trStagePrompt",
      "trStageQuestion",
      "trStageSubmitted"
    ];

    let session = {
      active: false,
      testIdx: 0,
      scope: "full",      // full | part1 | part2 | part3 | part4
      mode: "strict",     // strict | flexible
      queue: [],          // Array of tasks: { partKey, qIdx, isFirstOfPart, totalInPart, speakSec, prepSec }
      queueIdx: 0,
      phase: "preview",   // preview | loading | instructions | prompt | q_instructions | q_prep | q_recording | submit | submitted
      fontScalePx: 0,
      highContrast: false,
      returnToStep2: false
    };

    let trTimer = null;
    let trPrepTimer = null;
    let trSecLeft = 0;
    let trTotalSec = 30;
    let trStartTs = 0;
    let trRecorder = null;
    let trSpeechRec = null;
    let trChunks = [];
    let trTranscriptBuf = "";
    let trAudioCtx = null;
    let trAnalyser = null;
    let trMicSource = null;
    let trWaveRaf = null;
    let trWaveBars = [];
    let trLastLoudTs = 0;
    let trRunToken = 0; // Cancels async transitions safely if user exits

    function showStage(id) {
      stages.forEach((s) => document.getElementById(s).classList.toggle("hidden", s !== id));
      document.getElementById("trModalSubmit").classList.add("hidden");
      document.getElementById("trUtilModal").classList.add("hidden");
    }

    function cleanupMediaAndTimers(saveAudio = false) {
      trRunToken++;
      cancelSpeech();
      if (trTimer) { clearInterval(trTimer); trTimer = null; }
      if (trPrepTimer) { clearInterval(trPrepTimer); trPrepTimer = null; }
      if (trWaveRaf) { cancelAnimationFrame(trWaveRaf); trWaveRaf = null; }
      if (trSpeechRec) {
        try { trSpeechRec.stop(); } catch {}
        trSpeechRec = null;
      }
      if (trRecorder && trRecorder.state !== "inactive") {
        if (!saveAudio) trRecorder.onstop = null;
        try { trRecorder.stop(); } catch {}
      }
      if (trMicSource) {
        try { trMicSource.disconnect(); } catch {}
        trMicSource = null;
      }
      if (trAudioCtx) {
        try { trAudioCtx.close(); } catch {}
        trAudioCtx = null;
      }
      trAnalyser = null;
      if (persistentMicStream && persistentMicStream.active) updateMicUI("ready");
    }

    function buildQueue(scope) {
      const parts = scope === "full" ? ["part1", "part2", "part3", "part4"] : [scope];
      const q = [];
      parts.forEach((pk) => {
        const meta = D.testReachPrompts.partPrompts[pk];
        if (pk === "part4") {
          q.push({
            partKey: "part4",
            qIdx: 0,
            isFirstOfPart: true,
            totalInPart: 1,
            speakSec: meta.speakSec,
            prepSec: meta.prepSec
          });
        } else {
          for (let i = 0; i < 3; i++) {
            q.push({
              partKey: pk,
              qIdx: i,
              isFirstOfPart: i === 0,
              totalInPart: 3,
              speakSec: meta.speakSec,
              prepSec: 0
            });
          }
        }
      });
      return q;
    }

    function syncPreviewSelectors() {
      const sel = document.getElementById("trPreviewTestSelect");
      sel.innerHTML = D.tests
        .map((t, i) => `<option value="${i}" ${i === session.testIdx ? "selected" : ""}>${escapeHtml(t.title)}</option>`)
        .join("");
      document.getElementById("trPreviewScopeSelect").value = session.scope;
      document.getElementById("trPreviewModeSelect").value = session.mode;
      updatePreviewCopy();
    }

    function updatePreviewCopy() {
      const t = D.tests[session.testIdx];
      const isFull = session.scope === "full";
      const scopeName = isFull
        ? `Speaking Practice Test — Đề ${session.testIdx + 1}`
        : `Speaking Practice — ${session.scope.toUpperCase().replace("PART", "Part ")} (Đề ${session.testIdx + 1})`;
      document.getElementById("trPreviewTitle").textContent = scopeName;
      document.getElementById("trPreviewNumQ").textContent = isFull ? "4" : "1";
      document.getElementById("trPreviewDesc").textContent = isFull
        ? `${t.title}. Full Aptis Speaking exam simulation: Part 1 (3 × 30s), Part 2 (3 × 45s with 1 picture), Part 3 (3 × 45s with 2 pictures), and Part 4 (1 min preparation + 2 min continuous response).`
        : `${t.title}. Single-part simulation following official TestReach timing, audio instructions, circular countdown, and real-time voice level monitor.`;
    }

    function openPreview(testIdx, scope = "full", mode = "strict", fromStep2 = false) {
      stopInlineRunner(false);
      stopShadowing();
      stopMixTimer();
      cleanupMediaAndTimers(false);

      session.active = true;
      session.testIdx = testIdx;
      session.scope = scope;
      session.mode = mode;
      session.returnToStep2 = fromStep2;
      session.phase = "preview";

      document.body.classList.add("tr-exam-open");
      overlay.classList.remove("hidden");
      syncPreviewSelectors();
      updateMicUI(persistentMicStream && persistentMicStream.active ? "ready" : "off");
      showStage("trStagePreview");
    }

    function closeExam(goToStep2 = false) {
      cleanupMediaAndTimers(false);
      session.active = false;
      overlay.classList.add("hidden");
      document.body.classList.remove("tr-exam-open");

      if (goToStep2) {
        activeTestIdx = session.testIdx;
        const targetPart = session.scope === "full" ? "part1" : session.scope;
        activePartMode = "practice4";
        activeStep = 2;
        switchMainTab(targetPart);
      } else {
        if (activeNavTab === "overview") renderOverview();
        else if (activeNavTab === "vocab") renderVocabHub();
        else renderPartView();
      }
    }

    function showSplashThen(ms, nextFn) {
      const token = ++trRunToken;
      session.phase = "loading";
      showStage("trStageLoading");
      setTimeout(() => {
        if (token !== trRunToken || !session.active) return;
        nextFn();
      }, ms);
    }

    async function startAssessment() {
      // Synchronously unlock mobile TTS & WebAudio inside user gesture before any await/setTimeout
      unlockMobileTTS();
      // Request mic permission cleanly on user click before exam starts
      await ensureMicReady(true);
      // On mobile, release idle mic tracks during Instructions/Prompt so iOS/Android speaks via full loudspeaker
      releaseMicTracksOnMobile();
      session.queue = buildQueue(session.scope);
      session.queueIdx = 0;

      showSplashThen(450, () => {
        session.phase = "instructions";
        showStage("trStageInstructions");
      });
    }

    function proceedFromInstructions() {
      unlockMobileTTS();
      showSplashThen(360, () => {
        runCurrentQueueItem();
      });
    }

    function runCurrentQueueItem() {
      if (session.queueIdx >= session.queue.length) {
        openSubmitModal();
        return;
      }
      const item = session.queue[session.queueIdx];
      // Parts 1, 2, 3 show a dedicated "Prompt" screen before Q1 (Part 4 skips directly to Question 4 of 4 — exact TestReach behavior!)
      if (item.isFirstOfPart && item.partKey !== "part4") {
        showPartPromptScreen(item);
      } else {
        enterQuestionRoom(item);
      }
    }

    function showPartPromptScreen(item) {
      const token = ++trRunToken;
      session.phase = "prompt";
      const meta = D.testReachPrompts.partPrompts[item.partKey];
      document.getElementById("trPromptPartHeading").textContent = meta.heading;
      document.getElementById("trPromptPartBody").textContent = meta.body;
      document.getElementById("trPromptSignal").textContent = meta.signal;
      document.getElementById("trPromptAudioStatus").textContent = "🔊 Playing part instructions...";

      const skipBtn = document.getElementById("trPromptSkipBtn");
      skipBtn.classList.toggle("hidden", session.mode !== "flexible");

      showStage("trStagePrompt");

      const narration = `${meta.heading}. ${meta.body} ${meta.signal}`;
      speakEnglish(narration, 0.96, () => {
        if (token !== trRunToken || !session.active) return;
        playBeep(880, 0.22);
        document.getElementById("trPromptAudioStatus").textContent = "🔔 Starting questions...";
        setTimeout(() => {
          if (token !== trRunToken || !session.active) return;
          enterQuestionRoom(item);
        }, 700);
      });
    }

    function enterQuestionRoom(item) {
      const token = ++trRunToken;
      session.phase = "q_instructions";
      const test = D.tests[session.testIdx];
      const partData = test.parts[item.partKey];

      // Configure Left Content Canvas
      const titleEl = document.getElementById("trQuestionTitle");
      const p4Intro = document.getElementById("trPart4Intro");
      const imgWrap = document.getElementById("trImageWrap");
      const imgEl = document.getElementById("trQuestionImg");
      const qTextEl = document.getElementById("trQuestionText");
      const p4Notes = document.getElementById("trPart4NotesWrap");

      if (item.partKey === "part4") {
        titleEl.textContent = session.scope === "full" ? "Question 4 of 4" : "Part 4 — Speaking";
        p4Intro.classList.remove("hidden");
        imgWrap.classList.add("hidden");
        p4Notes.classList.remove("hidden");
        document.getElementById("trPart4Scratchpad").value = "";
        qTextEl.innerHTML = partData.questions.map((q) => `<p>${escapeHtml(stripQPrefix(q))}</p>`).join("");
      } else {
        titleEl.textContent = `Part ${item.qIdx + 1} of 3`;
        p4Intro.classList.add("hidden");
        p4Notes.classList.add("hidden");

        if (item.partKey === "part2") {
          imgWrap.className = "tr-image-wrap part2-img";
          imgEl.src = test.p2Img;
        } else if (item.partKey === "part3") {
          imgWrap.className = "tr-image-wrap part3-img";
          imgEl.src = test.p3Img;
        } else {
          imgWrap.className = "tr-image-wrap hidden";
        }
        qTextEl.innerHTML = `<p>${escapeHtml(stripQPrefix(partData.questions[item.qIdx]))}</p>`;
      }

      // Configure Right Floating Sidebar -> State A: Instructions...
      document.getElementById("trSidebarTitle").textContent = "Instructions...";
      const circle = document.getElementById("trCircle");
      circle.classList.remove("recording");
      const spkIcon = document.getElementById("trSpeakerIcon");
      spkIcon.classList.remove("hidden");
      spkIcon.classList.add("playing");
      document.getElementById("trTimerText").classList.add("hidden");
      document.getElementById("trWaveWrap").classList.add("hidden");
      document.getElementById("trAudioWarning").classList.add("hidden");
      document.getElementById("trFinishRecBtn").classList.add("hidden");
      document.getElementById("trPrepSubInfo").classList.add("hidden");
      document.getElementById("trSkipPrepNowBtn").classList.add("hidden");

      showStage("trStageQuestion");

      // Speak Question / Part 4 Intro via TTS
      const readText =
        item.partKey === "part4"
          ? `${D.testReachPrompts.partPrompts.part4.heading}. ${D.testReachPrompts.partPrompts.part4.body} ${partData.questions.map(stripQPrefix).join(". ")}. ${D.testReachPrompts.partPrompts.part4.prepNote}`
          : stripQPrefix(partData.questions[item.qIdx]);

      speakEnglish(readText, 0.95, () => {
        if (token !== trRunToken || !session.active) return;
        if (item.prepSec > 0) {
          startPart4PrepPhase(item, token);
        } else {
          setTimeout(() => {
            if (token !== trRunToken || !session.active) return;
            beginQuestionRecording(item, token);
          }, 450);
        }
      });
    }

    function startPart4PrepPhase(item, token) {
      session.phase = "q_prep";
      let prepLeft = item.prepSec;
      const spkIcon = document.getElementById("trSpeakerIcon");
      spkIcon.classList.remove("playing");

      const prepInfo = document.getElementById("trPrepSubInfo");
      const prepText = document.getElementById("trPrepSubCountdown");
      const skipBtn = document.getElementById("trSkipPrepNowBtn");

      // Authentic TestReach stays in "Instructions..." with speaker circle during 60s prep;
      // in flexible mode show countdown + Start Speaking Now button; in strict mode show subtle countdown only!
      prepInfo.classList.remove("hidden");
      prepText.textContent = `Preparation time: ${formatTestReachTime(prepLeft)}`;
      skipBtn.classList.toggle("hidden", session.mode !== "flexible");

      trPrepTimer = setInterval(() => {
        if (token !== trRunToken || !session.active) {
          clearInterval(trPrepTimer);
          trPrepTimer = null;
          return;
        }
        prepLeft--;
        prepText.textContent = `Preparation time: ${formatTestReachTime(prepLeft)}`;
        if (prepLeft <= 0) {
          clearInterval(trPrepTimer);
          trPrepTimer = null;
          beginQuestionRecording(item, token);
        }
      }, 1000);
    }

    async function beginQuestionRecording(item, token) {
      if (token !== trRunToken || !session.active) return;
      if (trPrepTimer) { clearInterval(trPrepTimer); trPrepTimer = null; }
      cancelSpeech();

      if (!persistentMicStream || !persistentMicStream.active) {
        await ensureMicReady(true);
        if (token !== trRunToken || !session.active) return;
      }

      session.phase = "q_recording";
      trTotalSec = item.speakSec;
      trSecLeft = item.speakSec;
      trStartTs = performance.now();
      trLastLoudTs = performance.now();
      trWaveBars = [];

      // Play authentic start beep
      playBeep(880, 0.25);

      // Update Sidebar -> State B: Recording...
      document.getElementById("trSidebarTitle").textContent = "Recording...";
      document.getElementById("trCircle").classList.add("recording");
      document.getElementById("trSpeakerIcon").classList.add("hidden");
      document.getElementById("trPrepSubInfo").classList.add("hidden");

      const timerEl = document.getElementById("trTimerText");
      timerEl.textContent = formatTestReachTime(trSecLeft);
      timerEl.classList.remove("hidden");

      document.getElementById("trWaveWrap").classList.remove("hidden");
      document.getElementById("trAudioWarning").classList.add("hidden");

      const finishBtn = document.getElementById("trFinishRecBtn");
      // Authentic TestReach reveals Finish Recording after ~10s lock in strict mode!
      const lockSeconds = session.mode === "strict" ? 10 : 0;
      finishBtn.classList.toggle("hidden", lockSeconds > 0);

      // Start MediaRecorder + AnalyserNode waveform + STT
      trChunks = [];
      trTranscriptBuf = "";
      const recKey = getRecKey(session.testIdx, item.partKey, item.qIdx);

      if (persistentMicStream && persistentMicStream.active) {
        updateMicUI("rec");
        try {
          trRecorder = new MediaRecorder(persistentMicStream);
          trRecorder.ondataavailable = (e) => {
            if (e.data && e.data.size > 0) trChunks.push(e.data);
          };
          trRecorder.onstop = async () => {
            if (trChunks.length > 0) {
              const blob = createRecordedBlob(trChunks, trRecorder);
              await RecDB.save(recKey, blob);
            }
            releaseMicTracksOnMobile();
          };
          trRecorder.start();
        } catch (e) {
          console.warn("TR MediaRecorder error:", e);
        }

        // Web Audio Analyser for authentic TestReach live waveform canvas
        try {
          const Ctx = window.AudioContext || window.webkitAudioContext;
          trAudioCtx = new Ctx();
          trMicSource = trAudioCtx.createMediaStreamSource(persistentMicStream);
          trAnalyser = trAudioCtx.createAnalyser();
          trAnalyser.fftSize = 256;
          trMicSource.connect(trAnalyser);
        } catch {}
      }

      // Start live Speech-to-Text so B2 auto-scorer immediately works post-exam
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (SR && window.location.protocol !== "file:") {
        try {
          trSpeechRec = new SR();
          trSpeechRec.lang = "en-US";
          trSpeechRec.continuous = true;
          trSpeechRec.interimResults = true;
          trSpeechRec.onresult = (event) => {
            let interim = "";
            for (let i = event.resultIndex; i < event.results.length; i++) {
              const t = event.results[i][0].transcript;
              if (event.results[i].isFinal) trTranscriptBuf += t + " ";
              else interim += t;
            }
            const combined = (trTranscriptBuf + interim).trim();
            const att = getAttempt(getPartKey(session.testIdx, item.partKey));
            att.transcripts[`q${item.qIdx + 1}`] = combined;
            saveState();
          };
          trSpeechRec.start();
        } catch {}
      }

      startWaveformLoop();

      trTimer = setInterval(() => {
        if (token !== trRunToken || !session.active) {
          clearInterval(trTimer);
          trTimer = null;
          return;
        }
        trSecLeft--;
        timerEl.textContent = formatTestReachTime(trSecLeft);

        const elapsed = trTotalSec - trSecLeft;
        if (lockSeconds > 0 && elapsed >= lockSeconds) {
          finishBtn.classList.remove("hidden");
        }
        if (trSecLeft <= 0) {
          finishCurrentRecording();
        }
      }, 1000);
    }

    function startWaveformLoop() {
      const canvas = document.getElementById("trWaveCanvas");
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      const W = canvas.width;
      const H = canvas.height;
      const midY = H / 2;
      const maxBars = Math.floor(W / 3);
      const dataArray = trAnalyser ? new Uint8Array(trAnalyser.frequencyBinCount) : null;
      const warnEl = document.getElementById("trAudioWarning");

      function draw() {
        if (session.phase !== "q_recording" || !session.active) return;

        const now = performance.now();
        const elapsedSec = (now - trStartTs) / 1000;
        const progress = Math.min(1, elapsedSec / Math.max(1, trTotalSec));
        const targetBarCount = Math.max(1, Math.floor(progress * maxBars));

        let rms = 0;
        if (trAnalyser && dataArray) {
          trAnalyser.getByteTimeDomainData(dataArray);
          let sumSq = 0;
          for (let i = 0; i < dataArray.length; i++) {
            const norm = (dataArray[i] - 128) / 128;
            sumSq += norm * norm;
          }
          rms = Math.sqrt(sumSq / dataArray.length);
        }

        const isLow = rms < 0.018;
        if (!isLow) trLastLoudTs = now;

        while (trWaveBars.length < targetBarCount) {
          const amp = isLow
            ? 2 + Math.random() * 4
            : Math.min(midY - 6, 7 + rms * 185);
          trWaveBars.push({ amp, low: isLow });
        }

        // Show "Audio input too low" after 2.5s of silence (matching TestReach screenshot!)
        if (now - trLastLoudTs > 2500) {
          warnEl.classList.remove("hidden");
        } else {
          warnEl.classList.add("hidden");
        }

        ctx.clearRect(0, 0, W, H);
        // Horizontal center baseline
        ctx.strokeStyle = "#c5c7ce";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(0, midY);
        ctx.lineTo(W, midY);
        ctx.stroke();

        // Draw symmetric vertical bars left-to-right
        for (let i = 0; i < trWaveBars.length; i++) {
          const bar = trWaveBars[i];
          const x = i * 3 + 1;
          ctx.strokeStyle = bar.low ? "#d64545" : "#8b909a";
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(x, midY - bar.amp);
          ctx.lineTo(x, midY + bar.amp);
          ctx.stroke();
        }

        trWaveRaf = requestAnimationFrame(draw);
      }

      trWaveRaf = requestAnimationFrame(draw);
    }

    function finishCurrentRecording() {
      const item = session.queue[session.queueIdx];
      playBeep(520, 0.28);
      cleanupMediaAndTimers(true);

      // Mark attempt progress for this part
      if (item) {
        const key = getPartKey(session.testIdx, item.partKey);
        const att = getAttempt(key);
        const isLastQOfPart = item.partKey === "part4" || item.qIdx === 2;
        if (isLastQOfPart) {
          const avg = computePartAggregateScore(session.testIdx, item.partKey);
          if (!att.step1Done) {
            att.step1Done = true;
            att.step1Score = avg;
          } else {
            att.step2Score = avg;
          }
          saveState();
        }
      }

      session.queueIdx++;
      if (session.queueIdx >= session.queue.length) {
        openSubmitModal();
      } else {
        const nextItem = session.queue[session.queueIdx];
        if (nextItem.isFirstOfPart) {
          showSplashThen(360, () => runCurrentQueueItem());
        } else {
          runCurrentQueueItem();
        }
      }
    }

    function openSubmitModal() {
      session.phase = "submit";
      // Show subtle Instructions state behind modal (matching screenshot step_73)
      document.getElementById("trSidebarTitle").textContent = "Instructions...";
      document.getElementById("trCircle").classList.remove("recording");
      document.getElementById("trSpeakerIcon").classList.remove("hidden");
      document.getElementById("trSpeakerIcon").classList.remove("playing");
      document.getElementById("trTimerText").classList.add("hidden");
      document.getElementById("trWaveWrap").classList.add("hidden");
      document.getElementById("trFinishRecBtn").classList.add("hidden");
      document.getElementById("trModalSubmit").classList.remove("hidden");
    }

    function confirmSubmitTest() {
      document.getElementById("trModalSubmit").classList.add("hidden");
      // Ensure every included part is marked step1Done
      const partsIncluded = session.scope === "full" ? ["part1", "part2", "part3", "part4"] : [session.scope];
      partsIncluded.forEach((pk) => {
        const key = getPartKey(session.testIdx, pk);
        const att = getAttempt(key);
        const avg = computePartAggregateScore(session.testIdx, pk);
        if (!att.step1Done) {
          att.step1Done = true;
          att.step1Score = avg;
        } else if (avg !== null) {
          att.step2Score = avg;
        }
      });
      saveState();
      updateGlobalCounters();

      const label =
        session.scope === "full"
          ? `Speaking Practice Test — Đề ${session.testIdx + 1}`
          : `Speaking Practice — ${session.scope.toUpperCase().replace("PART", "Part ")} (Đề ${session.testIdx + 1})`;
      document.getElementById("trSubmittedSub").textContent = `Thank you for submitting '${label}'`;
      session.phase = "submitted";
      showStage("trStageSubmitted");
    }

    function openUtilModal(kind) {
      const modal = document.getElementById("trUtilModal");
      const title = document.getElementById("trUtilTitle");
      const body = document.getElementById("trUtilBody");

      if (kind === "list") {
        title.textContent = "Question List";
        const parts = session.scope === "full" ? ["part1", "part2", "part3", "part4"] : [session.scope];
        const currentPart = session.queue[session.queueIdx]?.partKey || parts[0];
        body.innerHTML = parts
          .map((pk, idx) => {
            const label = D.templates[pk].name;
            const isCur = pk === currentPart && session.phase !== "instructions";
            return `<div style="padding:8px 10px;border:1px solid #e5e7eb;border-radius:6px;margin-bottom:6px;display:flex;justify-content:space-between;background:${isCur ? "#e7e6f1" : "#fff"}">
              <span><strong>${idx + 1}.</strong> ${escapeHtml(label)}</span>
              <span style="font-size:12px;font-weight:700;color:#23085a">${isCur ? "Current" : "Scheduled"}</span>
            </div>`;
          })
          .join("");
      } else if (kind === "info") {
        title.textContent = "Exam Information";
        const t = D.tests[session.testIdx];
        body.innerHTML = `
          <p style="margin-top:0"><strong>Assessment:</strong> ${escapeHtml(t.title)}</p>
          <p><strong>Format:</strong> Aptis General Speaking (Part 1: 3×30s · Part 2: 3×45s · Part 3: 3×45s · Part 4: 1m prep + 2m response)</p>
          <p style="margin-bottom:0"><strong>Microphone:</strong> ${persistentMicStream && persistentMicStream.active ? "✅ Connected & Ready" : "⚠️ Not granted yet"}</p>
        `;
      } else if (kind === "a11y") {
        title.textContent = "Accessibility Settings";
        body.innerHTML = `
          <div style="margin-bottom:14px">
            <div style="font-weight:700;margin-bottom:6px">Text Size</div>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              <button class="tr-btn-outline-sm tr-a11y-font" data-px="0">Default (100%)</button>
              <button class="tr-btn-outline-sm tr-a11y-font" data-px="3">Large (115%)</button>
              <button class="tr-btn-outline-sm tr-a11y-font" data-px="6">Extra Large (130%)</button>
            </div>
          </div>
          <div>
            <div style="font-weight:700;margin-bottom:6px">Color Contrast</div>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              <button class="tr-btn-outline-sm tr-a11y-contrast" data-hc="0">Default Light</button>
              <button class="tr-btn-outline-sm tr-a11y-contrast" data-hc="1">High Contrast Dark</button>
            </div>
          </div>
        `;
        body.querySelectorAll(".tr-a11y-font").forEach((b) => {
          b.addEventListener("click", () => {
            session.fontScalePx = Number(b.dataset.px);
            document.documentElement.style.setProperty("--tr-font-scale", `${session.fontScalePx}px`);
            showToast("Đã đổi cỡ chữ phòng thi!");
          });
        });
        body.querySelectorAll(".tr-a11y-contrast").forEach((b) => {
          b.addEventListener("click", () => {
            session.highContrast = b.dataset.hc === "1";
            overlay.classList.toggle("tr-high-contrast", session.highContrast);
          });
        });
      } else if (kind === "exit") {
        title.textContent = "Exit Practice Exam?";
        body.innerHTML = `
          <p style="margin-top:0">Bạn muốn thoát phòng thi TestReach và quay về giao diện ôn tập? Các câu bạn đã thu âm xong vẫn được lưu an toàn.</p>
          <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:16px">
            <button class="tr-btn-outline-sm" id="trStayBtn" type="button">Tiếp tục thi</button>
            <button class="tr-btn-primary" id="trLeaveConfirmBtn" type="button">Thoát phòng thi</button>
          </div>
        `;
        body.querySelector("#trStayBtn").addEventListener("click", () => modal.classList.add("hidden"));
        body.querySelector("#trLeaveConfirmBtn").addEventListener("click", () => closeExam(false));
      }

      modal.classList.remove("hidden");
    }

    function bindTestReachEvents() {
      document.getElementById("trPreviewTestSelect").addEventListener("change", (e) => {
        session.testIdx = Number(e.target.value);
        updatePreviewCopy();
      });
      document.getElementById("trPreviewScopeSelect").addEventListener("change", (e) => {
        session.scope = e.target.value;
        updatePreviewCopy();
      });
      document.getElementById("trPreviewModeSelect").addEventListener("change", (e) => {
        session.mode = e.target.value;
      });
      document.getElementById("trPreviewCheckMicBtn").addEventListener("click", () => ensureMicReady(false));
      document.getElementById("trPreviewExitBtn").addEventListener("click", () => closeExam(false));
      document.getElementById("trStartAssessmentBtn").addEventListener("click", startAssessment);
      document.getElementById("trInstNextBtn").addEventListener("click", proceedFromInstructions);

      document.getElementById("trPromptSkipBtn").addEventListener("click", () => {
        if (session.phase === "prompt" && session.queue[session.queueIdx]) {
          cancelSpeech();
          enterQuestionRoom(session.queue[session.queueIdx]);
        }
      });

      document.getElementById("trSkipPrepNowBtn").addEventListener("click", () => {
        if (session.phase === "q_prep" && session.queue[session.queueIdx]) {
          beginQuestionRecording(session.queue[session.queueIdx], trRunToken);
        }
      });

      document.getElementById("trFinishRecBtn").addEventListener("click", () => {
        if (session.phase === "q_recording") finishCurrentRecording();
      });

      document.getElementById("trConfirmSubmitBtn").addEventListener("click", confirmSubmitTest);
      document.getElementById("trRetakeTestBtn").addEventListener("click", () => {
        openPreview(session.testIdx, session.scope, session.mode);
      });
      document.getElementById("trGoReviewAfterSubmitBtn").addEventListener("click", () => closeExam(true));

      document.querySelectorAll("[data-tr-util]").forEach((btn) => {
        btn.addEventListener("click", () => openUtilModal(btn.dataset.trUtil));
      });
      document.getElementById("trUtilCloseBtn").addEventListener("click", () => {
        document.getElementById("trUtilModal").classList.add("hidden");
      });

      // ESC key opens Exit modal cleanly when inside exam
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && session.active) {
          if (session.phase === "preview" || session.phase === "submitted") closeExam(false);
          else openUtilModal("exit");
        }
      });
    }

    return { openPreview, closeExam, bindTestReachEvents };
  })();

  // ==================== EVENT BINDINGS ====================
  function bindEvents() {
    // Topbar
    document.getElementById("topEnableMicBtn").addEventListener("click", () => ensureMicReady(false));
    document.getElementById("topVocabBtn").addEventListener("click", () => switchMainTab("vocab"));
    document.getElementById("topBackupBtn").addEventListener("click", () => {
      document.getElementById("backupMsg").textContent = "";
      document.getElementById("backupModal").classList.remove("hidden");
    });
    document.getElementById("topExamLaunchBtn").addEventListener("click", () => {
      const scope = ["part1", "part2", "part3", "part4"].includes(activeNavTab) ? activePart : "full";
      TestReachEngine.openPreview(activeTestIdx, scope, "strict");
    });

    // Main Nav
    document.querySelectorAll("#mainNav .nav-tab").forEach((b) => {
      b.addEventListener("click", () => switchMainTab(b.dataset.tab));
    });

    // Overview buttons
    document.getElementById("btnLaunchFullExam").addEventListener("click", () => {
      TestReachEngine.openPreview(activeTestIdx, "full", "strict");
    });
    document.getElementById("btnStartPart1").addEventListener("click", () => {
      activePartMode = "practice4";
      activeStep = 1;
      switchMainTab("part1");
    });

    // Part Gate Tip dismiss
    document.getElementById("dismissGateTipBtn").addEventListener("click", () => {
      state.gateTipDismissed = true;
      saveState();
      document.getElementById("partGateTip").classList.add("hidden");
    });

    // Part Mode Switch (Practice 4 Steps vs Mastery Drill)
    document.querySelectorAll("#partModeSwitch .mode-btn").forEach((b) => {
      b.addEventListener("click", () => {
        stopInlineRunner(false);
        stopShadowing();
        stopMixTimer();
        activePartMode = b.dataset.mode;
        renderPartView();
      });
    });

    // Test Bar Actions
    document.getElementById("viewFullImgBtn").addEventListener("click", () => {
      const test = getActiveTest();
      document.getElementById("imgModalTitle").textContent = `${test.title} — Ảnh đề gốc`;
      document.getElementById("fullTestImg").src = test.fullImg;
      document.getElementById("imgModal").classList.remove("hidden");
    });
    document.getElementById("btnLaunchTestFull").addEventListener("click", () => {
      TestReachEngine.openPreview(activeTestIdx, "full", "strict");
    });

    // Per-Test & Part Reset (Preserves ALL other tests and entire Vocab Hub!)
    document.getElementById("resetCurrentTestPartBtn").addEventListener("click", async () => {
      const label = `Đề ${activeTestIdx + 1} (${activePart.toUpperCase()})`;
      if (!confirm(`Làm lại ${label}? Thao tác này chỉ xóa điểm, bản thu và trạng thái của riêng ${label} — giữ nguyên các đề khác và toàn bộ Sổ Từ Vựng.`)) {
        return;
      }
      stopInlineRunner(false);
      const key = getPartKey();
      delete state.attempts[key];
      delete state.masteredParts[key];
      saveState();
      for (let i = 0; i < 3; i++) {
        await RecDB.remove(getRecKey(activeTestIdx, activePart, i));
      }
      activeStep = 1;
      renderPartView();
      showToast(`↺ Đã đặt lại ${label}!`);
    });

    // 4-Step Tabs
    document.querySelectorAll("#stepTabs .step-tab").forEach((b) => {
      b.addEventListener("click", () => {
        stopInlineRunner(false);
        stopShadowing();
        activeStep = Number(b.dataset.step);
        renderPractice4Shell();
      });
    });

    // Step 1 TestReach Launchers
    function getSelectedStep1Mode() {
      const checked = document.querySelector('input[name="step1StrictMode"]:checked');
      return checked ? checked.value : "strict";
    }
    document.getElementById("btnEnterTestReachPart").addEventListener("click", () => {
      TestReachEngine.openPreview(activeTestIdx, activePart, getSelectedStep1Mode(), true);
    });
    document.getElementById("btnEnterTestReachFullFromStep1").addEventListener("click", () => {
      TestReachEngine.openPreview(activeTestIdx, "full", getSelectedStep1Mode(), true);
    });

    // Step 1 Inline Runner
    if (window.location.protocol === "file:") {
      document.getElementById("autoSttToggle").checked = false;
    }
    document.getElementById("startRunnerBtn").addEventListener("click", startInlineRunner);
    document.getElementById("skipPrepBtn").addEventListener("click", beginInlineSpeak);
    document.getElementById("stopRecBtn").addEventListener("click", finishInlineSpeak);
    document.getElementById("resetRunnerBtn").addEventListener("click", () => {
      stopInlineRunner(false);
      renderStep1InlinePrompt();
    });
    document.getElementById("step1ReadQBtn").addEventListener("click", () => {
      const p = getActiveTest().parts[activePart];
      if (activePart === "part4") speakPlaylist(p.questions, 0.96);
      else speakEnglish(p.questions[activeInlineQ], 0.96);
    });
    document.getElementById("inlineDeleteAudioBtn").addEventListener("click", async () => {
      await RecDB.remove(getRecKey(activeTestIdx, activePart, activeInlineQ));
      renderStep1();
      showToast("Đã xóa bản thu câu này.");
    });
    document.getElementById("btnFinishStep1ToStep2").addEventListener("click", () => {
      stopInlineRunner(false);
      const att = getAttempt(getPartKey());
      att.step1Done = true;
      if (att.step1Score === null) att.step1Score = computePartAggregateScore(activeTestIdx, activePart);
      saveState();
      activeStep = 2;
      renderPartView();
    });

    // Floating timer controls
    document.getElementById("ftActionBtn").addEventListener("click", () => {
      if (inlinePhase === "prep") beginInlineSpeak();
      else if (inlinePhase === "speak") finishInlineSpeak();
      else startInlineRunner();
    });
    document.getElementById("ftResetBtn").addEventListener("click", () => {
      stopInlineRunner(false);
      renderStep1InlinePrompt();
    });

    // Step 2 buttons
    document.getElementById("step2RetryTestReachBtn").addEventListener("click", () => {
      TestReachEngine.openPreview(activeTestIdx, activePart, "flexible", true);
    });
    document.getElementById("btnBackStep1").addEventListener("click", () => {
      activeStep = 1;
      renderPractice4Shell();
    });
    document.getElementById("btnGoStep3").addEventListener("click", () => {
      activeStep = 3;
      renderPractice4Shell();
    });

    // Step 3 controls
    document.getElementById("toggleViAllBtn").addEventListener("click", () => {
      showViInStep3 = !showViInStep3;
      renderStep3();
    });
    document.getElementById("toggleSampleViBtn").addEventListener("click", () => {
      showViInStep3 = !showViInStep3;
      renderStep3();
    });
    document.getElementById("markMasteredBtn").addEventListener("click", () => {
      const k = getPartKey();
      state.masteredParts[k] = !state.masteredParts[k];
      saveState();
      renderPartView();
      showToast(state.masteredParts[k] ? "★ Đã đánh dấu thuộc lòng phần này!" : "Đã bỏ đánh dấu thuộc lòng.");
    });
    document.getElementById("step3ReadQuestionsBtn").addEventListener("click", () => {
      speakPlaylist(getActiveTest().parts[activePart].questions, 0.96);
    });
    document.querySelectorAll("#treeModeBtns .btn-mini").forEach((b) => {
      b.addEventListener("click", () => {
        currentTreeMode = b.dataset.mode;
        document.querySelectorAll("#treeModeBtns .btn-mini").forEach((x) => x.classList.toggle("active", x === b));
        renderIdeaTree(getActiveTest().parts[activePart].tree);
      });
    });
    document.getElementById("saveAllPartVocabBtn").addEventListener("click", () => {
      const list = getActiveTest().parts[activePart].vocab || [];
      const src = `${activePart.toUpperCase()} · Đề ${activeTestIdx + 1}`;
      let added = 0;
      list.forEach((v) => {
        if (saveWordToHub({ ...v, source: src })) added++;
      });
      renderStep3();
      showToast(added ? `✓ Đã lưu thêm ${added} cụm vào Sổ Từ Vựng!` : "Tất cả các cụm này đã có sẵn trong Sổ Từ Vựng.");
    });
    document.getElementById("playSampleNormalBtn").addEventListener("click", () => {
      const p = getActiveTest().parts[activePart];
      speakPlaylist(p.sampleChunks && p.sampleChunks.length ? p.sampleChunks : [p.sample], 1.0);
    });
    document.getElementById("playSampleSlowBtn").addEventListener("click", () => {
      const p = getActiveTest().parts[activePart];
      speakPlaylist(p.sampleChunks && p.sampleChunks.length ? p.sampleChunks : [p.sample], 0.78);
    });
    document.getElementById("stopTtsBtn").addEventListener("click", cancelSpeech);
    document.getElementById("btnBackStep2").addEventListener("click", () => {
      activeStep = 2;
      renderPractice4Shell();
    });
    document.getElementById("btnGoStep4").addEventListener("click", () => {
      activeStep = 4;
      renderPractice4Shell();
    });

    // Step 4 Shadowing controls
    document.querySelectorAll("#shadowScopePills .btn-mini").forEach((b) => {
      b.addEventListener("click", () => {
        shadowScope = b.dataset.scope;
        shadowIdx = 0;
        renderStep4();
      });
    });
    document.getElementById("shadowToggleEnBtn").addEventListener("click", () => {
      shadowShowEn = !shadowShowEn;
      renderShadowCurrentSegment();
    });
    document.getElementById("shadowToggleViBtn").addEventListener("click", () => {
      shadowShowVi = !shadowShowVi;
      renderShadowCurrentSegment();
    });
    document.getElementById("shadowLoopBtn").addEventListener("click", () => {
      shadowLoop = !shadowLoop;
      renderShadowCurrentSegment();
    });
    document.getElementById("shadowAutoNextBtn").addEventListener("click", () => {
      shadowAutoNext = !shadowAutoNext;
      renderShadowCurrentSegment();
    });
    document.getElementById("shadowPrevBtn").addEventListener("click", () => {
      if (shadowIdx > 0) shadowIdx--;
      else shadowIdx = shadowSegments.length - 1;
      if (shadowPlaying) playShadowSegment();
      else renderShadowCurrentSegment();
    });
    document.getElementById("shadowNextBtn").addEventListener("click", () => {
      shadowIdx = (shadowIdx + 1) % Math.max(1, shadowSegments.length);
      if (shadowPlaying) playShadowSegment();
      else renderShadowCurrentSegment();
    });
    document.getElementById("shadowPlayBtn").addEventListener("click", () => {
      if (shadowPlaying) {
        stopShadowing();
        renderShadowCurrentSegment();
      } else {
        playShadowSegment();
      }
    });
    document.querySelectorAll("#shadowSpeedPills .btn-mini").forEach((b) => {
      b.addEventListener("click", () => {
        shadowRate = Number(b.dataset.rate);
        document.querySelectorAll("#shadowSpeedPills .btn-mini").forEach((x) => x.classList.toggle("active", x === b));
        if (shadowPlaying) playShadowSegment();
      });
    });
    document.getElementById("shadowRecBtn").addEventListener("click", toggleShadowMicRec);
    document.getElementById("btnBackStep3").addEventListener("click", () => {
      stopShadowing();
      activeStep = 3;
      renderPractice4Shell();
    });
    document.getElementById("step4MarkMasterBtn").addEventListener("click", () => {
      const k = getPartKey();
      state.masteredParts[k] = !state.masteredParts[k];
      saveState();
      renderPartView();
      showToast(state.masteredParts[k] ? "★ Đã đánh dấu thuộc lòng!" : "Đã bỏ đánh dấu thuộc lòng.");
    });
    document.getElementById("step4NextTestBtn").addEventListener("click", () => {
      stopShadowing();
      activeTestIdx = (activeTestIdx + 1) % D.tests.length;
      activeStep = 1;
      showViInStep3 = false;
      renderPartView();
    });

    // Mode 2: Drill Subtabs & Controls
    document.querySelectorAll("#drillSubTabs .drill-tab").forEach((b) => {
      b.addEventListener("click", () => {
        stopMixTimer();
        activeDrillSub = b.dataset.drill;
        renderDrillView();
      });
    });
    document.querySelectorAll("#drillCardFilterPills .btn-mini").forEach((b) => {
      b.addEventListener("click", () => {
        drillCardFilter = b.dataset.filter;
        renderDrillCards();
      });
    });
    document.getElementById("drillTestFilterSelect").addEventListener("change", (e) => {
      drillTestFilter = e.target.value;
      renderDrillCards();
    });

    // Part Flashcards
    document.querySelectorAll("#partFcFilterPills .btn-mini").forEach((b) => {
      b.addEventListener("click", () => {
        partFcFilter = b.dataset.filter;
        partFcIdx = 0;
        renderPartFlashcards();
      });
    });
    document.getElementById("partFcCard").addEventListener("click", () => {
      document.getElementById("partFcCard").classList.toggle("flipped");
    });
    document.getElementById("partFcShuffleBtn").addEventListener("click", () => {
      partFcDeck.sort(() => Math.random() - 0.5);
      partFcIdx = 0;
      renderCurrentPartFlashcard();
      showToast("🔀 Đã trộn bộ thẻ!");
    });
    document.getElementById("partFcSpeakBtn").addEventListener("click", () => {
      if (partFcDeck[partFcIdx]) speakEnglish(partFcDeck[partFcIdx].word, 0.9);
    });
    document.getElementById("partFcSaveBtn").addEventListener("click", () => {
      const item = partFcDeck[partFcIdx];
      if (!item) return;
      toggleWordInHub(item);
      renderCurrentPartFlashcard();
    });
    document.getElementById("partFcAgainBtn").addEventListener("click", () => {
      const item = partFcDeck[partFcIdx];
      if (!item) return;
      state.masteredPartVocab[item.id] = false;
      saveState();
      partFcIdx = (partFcIdx + 1) % Math.max(1, partFcDeck.length);
      renderCurrentPartFlashcard();
    });
    document.getElementById("partFcKnowBtn").addEventListener("click", () => {
      const item = partFcDeck[partFcIdx];
      if (!item) return;
      state.masteredPartVocab[item.id] = true;
      saveState();
      if (partFcFilter === "unmastered") {
        renderPartFlashcards();
      } else {
        partFcIdx = (partFcIdx + 1) % Math.max(1, partFcDeck.length);
        renderCurrentPartFlashcard();
      }
    });

    // Mix Quiz controls
    document.getElementById("mixStartTimerBtn").addEventListener("click", () => {
      if (!currentMixItem) return;
      stopMixTimer();
      mixSecLeft = D.templates[currentMixItem.part].speakSec;
      playBeep(880, 0.2);
      document.getElementById("mixStartTimerBtn").classList.add("hidden");
      document.getElementById("mixStopTimerBtn").classList.remove("hidden");
      const tp = document.getElementById("mixTimerPill");
      tp.classList.add("running");
      tp.textContent = formatSec(mixSecLeft);
      mixTimerInterval = setInterval(() => {
        mixSecLeft--;
        tp.textContent = formatSec(mixSecLeft);
        if (mixSecLeft <= 0) {
          playBeep(520, 0.3);
          stopMixTimer();
          state.mixCount++;
          saveState();
          document.getElementById("mixStatsPill").textContent = `Đã phản xạ: ${state.mixCount} câu`;
          showToast("🔔 Hết giờ! Bấm Hiện Cây ý & Bài mẫu để đối chiếu.");
        }
      }, 1000);
    });
    document.getElementById("mixStopTimerBtn").addEventListener("click", () => {
      stopMixTimer();
      state.mixCount++;
      saveState();
      document.getElementById("mixStatsPill").textContent = `Đã phản xạ: ${state.mixCount} câu`;
    });
    document.getElementById("mixReadBtn").addEventListener("click", () => {
      if (!currentMixItem) return;
      const p = D.tests[currentMixItem.testIdx].parts[currentMixItem.part];
      if (currentMixItem.part === "part4") speakPlaylist(p.questions, 0.96);
      else speakEnglish(p.questions[currentMixItem.qIdx], 0.96);
    });
    document.getElementById("mixOpenTestReachBtn").addEventListener("click", () => {
      if (!currentMixItem) return;
      TestReachEngine.openPreview(currentMixItem.testIdx, currentMixItem.part, "flexible");
    });
    document.getElementById("mixRevealBtn").addEventListener("click", () => {
      document.getElementById("mixRevealBox").classList.toggle("hidden");
    });
    document.getElementById("mixSpeakSampleBtn").addEventListener("click", () => {
      if (!currentMixItem) return;
      const p = D.tests[currentMixItem.testIdx].parts[currentMixItem.part];
      speakPlaylist(p.sampleChunks && p.sampleChunks.length ? p.sampleChunks : [p.sample], 0.98);
    });
    document.getElementById("mixNextBtn").addEventListener("click", drawRandomMixItem);

    // Vocab Hub Controls
    document.getElementById("addVocabForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const w = document.getElementById("newVocabWord").value.trim();
      const ipa = document.getElementById("newVocabIpa").value.trim();
      const m = document.getElementById("newVocabMeaning").value.trim();
      if (!w || !m) return;
      const added = saveWordToHub({ word: w, ipa, meaning: m, source: "Tự thêm" });
      if (added) {
        document.getElementById("newVocabWord").value = "";
        document.getElementById("newVocabIpa").value = "";
        document.getElementById("newVocabMeaning").value = "";
        renderVocabHub();
        showToast(`✓ Đã thêm "${w}" vào Sổ Từ Vựng!`);
      } else {
        showToast(`"${w}" đã có sẵn trong Sổ Từ Vựng.`);
      }
    });

    document.getElementById("vocabQuickSeedBtn").addEventListener("click", () => {
      let added = 0;
      FULL_VOCAB_BANK.slice(0, 15).forEach((v) => {
        if (saveWordToHub(v)) added++;
      });
      renderVocabHub();
      showToast(added ? `✨ Đã nạp thêm ${added} cụm từ B2 cốt lõi!` : "15 cụm cốt lõi đã có sẵn trong sổ của bạn.");
    });

    document.getElementById("vocabCopyListBtn").addEventListener("click", async () => {
      if (!state.savedVocab.length) {
        showToast("Sổ Từ Vựng đang trống!");
        return;
      }
      const txt = state.savedVocab
        .map((v, i) => `${i + 1}. ${v.word}${v.ipa ? ` ${v.ipa}` : ""} — ${v.meaning}`)
        .join("\n");
      try {
        await navigator.clipboard.writeText(txt);
        showToast(`📋 Đã copy ${state.savedVocab.length} từ vào bộ nhớ tạm!`);
      } catch {
        prompt("Copy danh sách từ vựng:", txt);
      }
    });

    document.querySelectorAll("#vocabModeTabs .drill-tab").forEach((b) => {
      b.addEventListener("click", () => {
        activeVocabMode = b.dataset.vmode;
        renderVocabHub();
      });
    });
    document.getElementById("vocabSearchInput").addEventListener("input", (e) => {
      vocabSearchQuery = e.target.value;
      renderVocabList();
    });
    document.querySelectorAll("#vocabListFilterPills .btn-mini").forEach((b) => {
      b.addEventListener("click", () => {
        vocabListFilter = b.dataset.vfilter;
        renderVocabList();
      });
    });

    // Vocab Hub Flashcards
    document.querySelectorAll("#vhFcFilterPills .btn-mini").forEach((b) => {
      b.addEventListener("click", () => {
        vhFcFilter = b.dataset.filter;
        vhFcIdx = 0;
        renderVhFlashcards();
      });
    });
    document.getElementById("vhFcCard").addEventListener("click", () => {
      document.getElementById("vhFcCard").classList.toggle("flipped");
    });
    document.getElementById("vhFcShuffleBtn").addEventListener("click", () => {
      vhFcDeck.sort(() => Math.random() - 0.5);
      vhFcIdx = 0;
      renderVhFlashcards();
      showToast("🔀 Đã trộn thẻ!");
    });
    document.getElementById("vhFcSpeakBtn").addEventListener("click", () => {
      if (vhFcDeck[vhFcIdx]) speakEnglish(vhFcDeck[vhFcIdx].word, 0.9);
    });
    document.getElementById("vhFcAgainBtn").addEventListener("click", () => {
      const item = vhFcDeck[vhFcIdx];
      if (!item) return;
      item.mastered = false;
      saveState();
      vhFcIdx = (vhFcIdx + 1) % Math.max(1, vhFcDeck.length);
      renderVocabHub();
    });
    document.getElementById("vhFcKnowBtn").addEventListener("click", () => {
      const item = vhFcDeck[vhFcIdx];
      if (!item) return;
      item.mastered = true;
      saveState();
      if (vhFcFilter !== "learning") vhFcIdx = (vhFcIdx + 1) % Math.max(1, vhFcDeck.length);
      renderVocabHub();
    });

    // Vocab Hub 4-Option Quiz
    document.getElementById("vhQuizSpeakBtn").addEventListener("click", () => {
      if (vhQuizState.current) speakEnglish(vhQuizState.current.target.word, 0.9);
    });
    document.getElementById("vhQuizNextBtn").addEventListener("click", () => {
      pickNextVhQuizQuestion();
      renderVhQuiz();
    });
    document.getElementById("vhQuizRestartBtn").addEventListener("click", () => {
      vhQuizState = { correct: 0, total: 0, streak: 0, current: null, answered: false };
      renderVhQuiz();
    });

    // Modals (Lightbox + Backup)
    document.getElementById("closeImgModalBtn").addEventListener("click", () => {
      document.getElementById("imgModal").classList.add("hidden");
    });
    document.getElementById("imgModal").addEventListener("click", (e) => {
      if (e.target.id === "imgModal") document.getElementById("imgModal").classList.add("hidden");
    });

    document.getElementById("closeBackupModalBtn").addEventListener("click", () => {
      document.getElementById("backupModal").classList.add("hidden");
    });
    document.getElementById("backupModal").addEventListener("click", (e) => {
      if (e.target.id === "backupModal") document.getElementById("backupModal").classList.add("hidden");
    });

    document.getElementById("btnCopyBackupCode").addEventListener("click", async () => {
      const code = generateBackupCode();
      document.getElementById("backupCodeInput").value = code;
      try {
        await navigator.clipboard.writeText(code);
        document.getElementById("backupMsg").style.color = "var(--success)";
        document.getElementById("backupMsg").textContent = "✅ Đã copy mã sao lưu! Dán qua Zalo/Notes để chuyển máy.";
      } catch {
        document.getElementById("backupMsg").textContent = "Đã tạo mã trong ô bên dưới — hãy bôi đen và Copy.";
      }
    });

    document.getElementById("btnRestoreBackupCode").addEventListener("click", () => {
      const msg = document.getElementById("backupMsg");
      try {
        restoreFromPayload(document.getElementById("backupCodeInput").value);
        msg.style.color = "var(--success)";
        msg.textContent = "✅ Khôi phục dữ liệu thành công!";
        showToast("✅ Đã khôi phục tiến độ & Sổ Từ Vựng!");
      } catch (err) {
        msg.style.color = "var(--danger)";
        msg.textContent = `❌ ${err.message}`;
      }
    });

    document.getElementById("btnExportJson").addEventListener("click", () => {
      const payload = JSON.stringify({ v: 2, exportedAt: new Date().toISOString(), state }, null, 2);
      const blob = new Blob([payload], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `aptis-speaking-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast("📤 Đã tải file sao lưu .json!");
    });

    document.getElementById("inputImportJson").addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const msg = document.getElementById("backupMsg");
        try {
          restoreFromPayload(String(reader.result || ""));
          msg.style.color = "var(--success)";
          msg.textContent = "✅ Nhập file .json thành công!";
          showToast("✅ Đã khôi phục từ file .json!");
        } catch (err) {
          msg.style.color = "var(--danger)";
          msg.textContent = `❌ ${err.message}`;
        }
      };
      reader.readAsText(file);
      e.target.value = "";
    });

    document.getElementById("btnResetAllProgressKeepVocab").addEventListener("click", async () => {
      if (!confirm("Xóa toàn bộ tiến độ thi, điểm số và file ghi âm của 10 đề? Sổ Từ Vựng của bạn sẽ được GIỮ NGUYÊN.")) {
        return;
      }
      const preservedVocab = state.savedVocab || [];
      state = defaultState();
      state.savedVocab = preservedVocab;
      saveState();
      await RecDB.clearAll();
      document.getElementById("backupModal").classList.add("hidden");
      switchMainTab("overview");
      showToast("↺ Đã đặt lại toàn bộ tiến độ (giữ nguyên Sổ Từ Vựng)!");
    });

    TestReachEngine.bindTestReachEvents();
  }

  // ==================== INIT ====================
  if ("speechSynthesis" in window) {
    loadTTSVoices();
    window.speechSynthesis.onvoiceschanged = loadTTSVoices;
  }
  if (isInAppBrowser) {
    const inAppBanner = document.getElementById("inAppBrowserBanner");
    if (inAppBanner) inAppBanner.classList.remove("hidden");
  }
  const dismissInAppBtn = document.getElementById("dismissInAppBannerBtn");
  if (dismissInAppBtn) {
    dismissInAppBtn.addEventListener("click", () => {
      document.getElementById("inAppBrowserBanner").classList.add("hidden");
    });
  }
  const ttsPillStopBtn = document.getElementById("ttsPillStopBtn");
  if (ttsPillStopBtn) {
    ttsPillStopBtn.addEventListener("click", () => {
      stopShadowing();
      cancelSpeech();
    });
  }
  // Pre-warm voices on first tap without interfering with direct speak() clicks
  document.addEventListener("pointerdown", () => { loadTTSVoices(); }, { once: true, passive: true });

  renderOverview();
  bindEvents();
})();
