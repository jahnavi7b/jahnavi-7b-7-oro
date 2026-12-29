/* ==========================================================================
   StillDesk — Shared Interactive Script (Vanilla JS, Zero Dependencies)
   CMR School, Kundapally & Powered by Oroindia.com
   ========================================================================== */

(function () {
  "use strict";

  const STORAGE_KEY = "stilldesk_v1";
  const DEFAULT_STATE = {
    settings: {
      focus: 25,
      short: 5,
      long: 15,
      dailyGoal: 120,
      chime: true,
      ambient: "off"
    },
    tasks: [],
    activeTaskId: null,
    logs: []
  };

  /* ------------------------------------------------------------------------
     Storage helpers
     ------------------------------------------------------------------------ */
  function loadState() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return structuredCloneSafe(DEFAULT_STATE);
      const parsed = JSON.parse(raw);
      return {
        settings: Object.assign({}, DEFAULT_STATE.settings, parsed.settings || {}),
        tasks: Array.isArray(parsed.tasks) ? parsed.tasks : [],
        activeTaskId: parsed.activeTaskId || null,
        logs: Array.isArray(parsed.logs) ? parsed.logs : []
      };
    } catch (_err) {
      return structuredCloneSafe(DEFAULT_STATE);
    }
  }

  function saveState(state) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_err) {
      /* Ignore storage quota errors in restricted browsing contexts */
    }
  }

  function structuredCloneSafe(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function todayKey(dateObj) {
    const d = dateObj || new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function formatMMSS(totalSeconds) {
    const clamped = Math.max(0, Math.ceil(totalSeconds));
    const mins = Math.floor(clamped / 60);
    const secs = clamped % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }

  function getTodayStats(state) {
    const today = todayKey();
    let focusMinutes = 0;
    let focusBlocks = 0;
    let breakBlocks = 0;
    state.logs.forEach(function (entry) {
      if (entry.date === today) {
        if (entry.mode === "focus") {
          focusMinutes += Number(entry.minutes) || 0;
          focusBlocks += 1;
        } else {
          breakBlocks += 1;
        }
      }
    });
    const goal = Math.max(15, Number(state.settings.dailyGoal) || 120);
    const pct = Math.min(100, Math.round((focusMinutes / goal) * 100));
    return { focusMinutes, focusBlocks, breakBlocks, goal, pct };
  }

  /* ------------------------------------------------------------------------
     Mobile navigation drawer
     ------------------------------------------------------------------------ */
  function initMobileNav() {
    const toggle = document.getElementById("menu-toggle");
    const drawer = document.getElementById("mobile-drawer");
    if (!toggle || !drawer) return;

    toggle.addEventListener("click", function () {
      const open = drawer.classList.toggle("is-open");
      toggle.setAttribute("aria-expanded", String(open));
    });

    drawer.querySelectorAll("a").forEach(function (link) {
      link.addEventListener("click", function () {
        drawer.classList.remove("is-open");
        toggle.setAttribute("aria-expanded", "false");
      });
    });
  }

  /* ------------------------------------------------------------------------
     Web Audio Chime & Ambient Soundscape (zero external files)
     ------------------------------------------------------------------------ */
  let audioCtx = null;
  let ambientNodes = null;

  function ensureAudioContext() {
    if (!audioCtx) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return null;
      audioCtx = new AudioContextClass();
    }
    if (audioCtx.state === "suspended") {
      audioCtx.resume().catch(function () {});
    }
    return audioCtx;
  }

  function playBellChime(mode) {
    const ctx = ensureAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const baseFreq = mode === "focus" ? 523.25 : 440;
    const partials = [
      { ratio: 1, gain: 0.16, decay: 1.8 },
      { ratio: 2, gain: 0.055, decay: 1.1 },
      { ratio: 2.98, gain: 0.025, decay: 0.7 }
    ];

    partials.forEach(function (p) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(baseFreq * p.ratio, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(p.gain, now + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + p.decay);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + p.decay + 0.05);
    });
  }

  function stopAmbient() {
    if (!ambientNodes) return;
    try {
      ambientNodes.source.stop();
    } catch (_err) {}
    try {
      ambientNodes.gain.disconnect();
    } catch (_err) {}
    ambientNodes = null;
  }

  function startAmbient(type) {
    stopAmbient();
    if (type === "off") return;

    const ctx = ensureAudioContext();
    if (!ctx) return;

    const sampleRate = ctx.sampleRate;
    const bufferLength = sampleRate * 2;
    const buffer = ctx.createBuffer(1, bufferLength, sampleRate);
    const data = buffer.getChannelData(0);

    // Gentle pink-ish noise
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < bufferLength; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      data[i] = (b0 + b1 + b2 + white * 0.02) * 0.55;
    }

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;

    const filter = ctx.createBiquadFilter();
    if (type === "rain") {
      filter.type = "bandpass";
      filter.frequency.value = 920;
      filter.Q.value = 0.55;
    } else {
      filter.type = "lowpass";
      filter.frequency.value = 260;
      filter.Q.value = 0.7;
    }

    const gain = ctx.createGain();
    gain.gain.value = type === "rain" ? 0.08 : 0.06;

    source.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    source.start();

    ambientNodes = { source, gain };
  }

  /* ------------------------------------------------------------------------
     HOME PAGE (index.html)
     ------------------------------------------------------------------------ */
  function initHomePage() {
    const minutesEl = document.getElementById("home-stat-minutes");
    if (!minutesEl) return;

    const state = loadState();
    const stats = getTodayStats(state);

    const blocksEl = document.getElementById("home-stat-blocks");
    const goalTextEl = document.getElementById("home-stat-goal");
    const goalFillEl = document.getElementById("home-goal-fill");
    const tasksEl = document.getElementById("home-stat-tasks");

    minutesEl.textContent = `${stats.focusMinutes} min`;
    if (blocksEl) blocksEl.textContent = String(stats.focusBlocks);
    if (goalTextEl) goalTextEl.textContent = `${stats.pct}% of ${stats.goal} min`;
    if (goalFillEl) goalFillEl.style.width = `${stats.pct}%`;
    if (tasksEl) {
      const remaining = state.tasks.filter(function (t) { return !t.done; }).length;
      tasksEl.textContent = String(remaining);
    }

    // Quick interactive preview ring
    const previewRoot = document.getElementById("home-preview");
    if (!previewRoot) return;

    const progressArc = document.getElementById("mini-ring-arc");
    const markerGroup = document.getElementById("mini-ring-marker");
    const timeLabel = document.getElementById("mini-ring-time");
    const modeLabel = document.getElementById("mini-ring-label");
    const descTitle = document.getElementById("preview-title");
    const descText = document.getElementById("preview-desc");
    const launchBtn = document.getElementById("preview-launch-btn");

    const radius = 98;
    const circumference = 2 * Math.PI * radius;
    if (progressArc) {
      progressArc.style.strokeDasharray = `${circumference}`;
    }

    const modes = {
      focus: {
        label: "Focus Block",
        minutes: state.settings.focus,
        sweep: 0.72,
        title: "Single-task concentration without background noise",
        desc: "Work on one concrete item until the ring closes. A quiet forest-teal canvas keeps contrast gentle during long evening or morning study blocks.",
        cta: "Start Focus Block",
        href: "./timer.html?mode=focus"
      },
      short: {
        label: "Short Break",
        minutes: state.settings.short,
        sweep: 0.42,
        title: "Step away from the screen for a real mental reset",
        desc: "Stand up, drink water, and look toward a distant window. The timer shifts to calm slate-sky so your eyes immediately recognize recovery mode.",
        cta: "Open Short Break",
        href: "./timer.html?mode=short"
      },
      long: {
        label: "Long Break",
        minutes: state.settings.long,
        sweep: 0.85,
        title: "Consolidate what you studied after four full blocks",
        desc: "Every fourth completed block unlocks a restorative olive-ochre pause to stretch, walk, or jot down quick questions before starting another set.",
        cta: "Open Long Break",
        href: "./timer.html?mode=long"
      }
    };

    const buttons = previewRoot.querySelectorAll("[data-preview-mode]");
    function selectPreview(key) {
      const cfg = modes[key] || modes.focus;
      previewRoot.setAttribute("data-mode", key);
      buttons.forEach(function (btn) {
        const active = btn.getAttribute("data-preview-mode") === key;
        btn.setAttribute("aria-pressed", String(active));
      });
      if (progressArc) {
        progressArc.style.transition = "stroke-dashoffset 0.55s cubic-bezier(0.16, 1, 0.3, 1), stroke 0.25s ease";
        progressArc.style.strokeDashoffset = `${circumference * (1 - cfg.sweep)}`;
      }
      if (markerGroup) {
        markerGroup.style.transition = "transform 0.55s cubic-bezier(0.16, 1, 0.3, 1)";
        markerGroup.style.transform = `rotate(${cfg.sweep * 360}deg)`;
      }
      if (timeLabel) timeLabel.textContent = `${String(cfg.minutes).padStart(2, "0")}:00`;
      if (modeLabel) modeLabel.textContent = cfg.label;
      if (descTitle) descTitle.textContent = cfg.title;
      if (descText) descText.textContent = cfg.desc;
      if (launchBtn) {
        launchBtn.textContent = cfg.cta;
        launchBtn.setAttribute("href", cfg.href);
      }
    }

    buttons.forEach(function (btn) {
      btn.addEventListener("click", function () {
        selectPreview(btn.getAttribute("data-preview-mode"));
      });
    });

    selectPreview("focus");
  }

  /* ------------------------------------------------------------------------
     TIMER PAGE (timer.html) — High-Precision Working Pomodoro Ring
     ------------------------------------------------------------------------ */
  function initTimerPage() {
    const ringProgress = document.getElementById("ring-progress");
    if (!ringProgress) return;

    const state = loadState();
    const timerRoot = document.getElementById("timer-root");
    const ringTicks = document.getElementById("ring-ticks");
    const ringMarker = document.getElementById("ring-marker");
    const timeDisplay = document.getElementById("ring-time");
    const phaseLabel = document.getElementById("ring-phase");
    const substatus = document.getElementById("ring-substatus");
    const cycleDotsEl = document.getElementById("cycle-dots");
    const cycleLabelEl = document.getElementById("cycle-label");
    const startPauseBtn = document.getElementById("btn-start-pause");
    const resetBtn = document.getElementById("btn-reset");
    const skipBtn = document.getElementById("btn-skip");
    const speedSelect = document.getElementById("speed-select");
    const chimeToggle = document.getElementById("toggle-chime");
    const ambientSelect = document.getElementById("ambient-select");
    const customToggle = document.getElementById("btn-custom-toggle");
    const customDrawer = document.getElementById("custom-settings");
    const focusToggleBtn = document.getElementById("btn-desk-focus");
    const noticeBox = document.getElementById("completion-notice");
    const noticeText = document.getElementById("completion-notice-text");
    const noticeDismiss = document.getElementById("completion-notice-dismiss");
    const activeTaskLabel = document.getElementById("active-task-label");

    const modeButtons = Array.from(document.querySelectorAll("[data-timer-mode]"));
    const presetButtons = Array.from(document.querySelectorAll("[data-preset]"));

    // Build 60 subtle analog dial tick marks around the bezel
    if (ringTicks) {
      const svgNS = "http://www.w3.org/2000/svg";
      for (let i = 0; i < 60; i++) {
        const angle = (i / 60) * 2 * Math.PI - Math.PI / 2;
        const isMajor = i % 5 === 0;
        const rOuter = 158;
        const rInner = isMajor ? 148 : 153;
        const line = document.createElementNS(svgNS, "line");
        line.setAttribute("x1", (170 + Math.cos(angle) * rInner).toFixed(2));
        line.setAttribute("y1", (170 + Math.sin(angle) * rInner).toFixed(2));
        line.setAttribute("x2", (170 + Math.cos(angle) * rOuter).toFixed(2));
        line.setAttribute("y2", (170 + Math.sin(angle) * rOuter).toFixed(2));
        if (isMajor) line.classList.add("is-major");
        ringTicks.appendChild(line);
      }
    }

    const radius = 132;
    const circumference = 2 * Math.PI * radius;
    ringProgress.style.strokeDasharray = `${circumference}`;

    // Parse URL parameters (?mode=focus&focus=45&short=10)
    const params = new URLSearchParams(window.location.search);
    const paramFocus = Number(params.get("focus"));
    const paramShort = Number(params.get("short"));
    const paramLong = Number(params.get("long"));
    if (paramFocus >= 5 && paramFocus <= 90) state.settings.focus = Math.round(paramFocus);
    if (paramShort >= 1 && paramShort <= 30) state.settings.short = Math.round(paramShort);
    if (paramLong >= 5 && paramLong <= 45) state.settings.long = Math.round(paramLong);
    saveState(state);

    let currentMode = ["focus", "short", "long"].includes(params.get("mode"))
      ? params.get("mode")
      : "focus";
    let speedMultiplier = 1; // 1 = real time, 60 = fast preview (1s = 1m)
    let isRunning = false;
    let rafId = null;
    let lastTickPerf = 0;

    function getModeDurationSeconds(mode) {
      const m = Number(state.settings[mode]) || DEFAULT_STATE.settings[mode];
      return Math.max(60, Math.round(m * 60));
    }

    let totalSeconds = getModeDurationSeconds(currentMode);
    let remainingSeconds = totalSeconds;
    const originalTitle = document.title;

    const MODE_META = {
      focus: { label: "Focus Block", ready: "Ready when you are", running: "In progress — stay with one task" },
      short: { label: "Short Break", ready: "Pause and rest your eyes", running: "Short recovery in progress" },
      long: { label: "Long Break", ready: "Set complete — recharge fully", running: "Restorative break in progress" }
    };

    function getCyclePosition() {
      const stats = getTodayStats(state);
      const completedInSet = stats.focusBlocks % 4;
      return { completedInSet, totalFocusToday: stats.focusBlocks };
    }

    function renderCycleDots() {
      if (!cycleDotsEl) return;
      const { completedInSet } = getCyclePosition();
      cycleDotsEl.innerHTML = "";
      for (let i = 0; i < 4; i++) {
        const dot = document.createElement("span");
        dot.className = "cycle-dot";
        if (i < completedInSet) {
          dot.classList.add("is-complete");
        } else if (i === completedInSet && currentMode === "focus") {
          dot.classList.add("is-current");
        }
        cycleDotsEl.appendChild(dot);
      }
      if (cycleLabelEl) {
        cycleLabelEl.textContent = `Block ${Math.min(4, completedInSet + 1)} of 4`;
      }
    }

    function renderRingFrame() {
      const progress = totalSeconds > 0 ? Math.min(1, Math.max(0, 1 - remainingSeconds / totalSeconds)) : 0;
      const dashOffset = circumference * (1 - progress);
      ringProgress.style.strokeDashoffset = dashOffset.toFixed(3);
      if (ringMarker) {
        ringMarker.style.transform = `rotate(${(progress * 360).toFixed(3)}deg)`;
      }
      const formatted = formatMMSS(remainingSeconds);
      if (timeDisplay) timeDisplay.textContent = formatted;
      if (isRunning) {
        document.title = `${formatted} · ${MODE_META[currentMode].label} — StillDesk`;
      } else {
        document.title = originalTitle;
      }
    }

    function renderStatusText() {
      if (timerRoot) timerRoot.setAttribute("data-mode", currentMode);
      if (phaseLabel) phaseLabel.textContent = MODE_META[currentMode].label;
      if (substatus) {
        if (isRunning) {
          substatus.textContent = speedMultiplier > 1
            ? `${MODE_META[currentMode].running} (${speedMultiplier}× preview)`
            : MODE_META[currentMode].running;
        } else if (remainingSeconds < totalSeconds) {
          substatus.textContent = "Paused — press Start to resume";
        } else {
          substatus.textContent = MODE_META[currentMode].ready;
        }
      }
      if (startPauseBtn) {
        startPauseBtn.textContent = isRunning ? "Pause" : (remainingSeconds < totalSeconds ? "Resume" : "Start");
      }
      modeButtons.forEach(function (btn) {
        btn.setAttribute("aria-pressed", String(btn.getAttribute("data-timer-mode") === currentMode));
      });
    }

    function syncPresetHighlights() {
      const f = Number(state.settings.focus);
      const s = Number(state.settings.short);
      presetButtons.forEach(function (btn) {
        const pair = btn.getAttribute("data-preset").split("-").map(Number);
        btn.classList.toggle("is-active", pair[0] === f && pair[1] === s);
      });
    }

    function showNotice(msg) {
      if (!noticeBox || !noticeText) return;
      noticeText.textContent = msg;
      noticeBox.hidden = false;
    }

    function hideNotice() {
      if (noticeBox) noticeBox.hidden = true;
    }

    function pauseTimer() {
      isRunning = false;
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      stopAmbient();
      renderStatusText();
      renderRingFrame();
    }

    function switchMode(newMode, autoStart) {
      pauseTimer();
      currentMode = newMode;
      totalSeconds = getModeDurationSeconds(currentMode);
      remainingSeconds = totalSeconds;
      renderCycleDots();
      renderStatusText();
      renderRingFrame();
      if (autoStart) startTimer();
    }

    function completeCurrentPhase() {
      const finishedMode = currentMode;
      const finishedMinutes = Math.round(totalSeconds / 60);
      const activeTask = state.tasks.find(function (t) { return t.id === state.activeTaskId; });

      pauseTimer();

      // Record completed session in localStorage
      state.logs.unshift({
        id: `${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
        date: todayKey(),
        time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        mode: finishedMode,
        minutes: finishedMinutes,
        task: activeTask ? activeTask.text : (finishedMode === "focus" ? "General study block" : "Recovery pause")
      });
      if (state.logs.length > 200) state.logs.length = 200;
      saveState(state);
      renderLogs();

      if (state.settings.chime) {
        playBellChime(finishedMode);
      }

      if (finishedMode === "focus") {
        const stats = getTodayStats(state);
        const nextMode = stats.focusBlocks > 0 && stats.focusBlocks % 4 === 0 ? "long" : "short";
        showNotice(`Completed a ${finishedMinutes}-minute Focus Block. Switching to ${MODE_META[nextMode].label}.`);
        switchMode(nextMode, false);
      } else {
        showNotice(`${MODE_META[finishedMode].label} complete. Ready for your next Focus Block.`);
        switchMode("focus", false);
      }
    }

    function tick(nowPerf) {
      if (!isRunning) return;
      const deltaSeconds = Math.max(0, (nowPerf - lastTickPerf) / 1000) * speedMultiplier;
      lastTickPerf = nowPerf;
      remainingSeconds = Math.max(0, remainingSeconds - deltaSeconds);

      renderRingFrame();

      if (remainingSeconds <= 0.001) {
        completeCurrentPhase();
        return;
      }
      rafId = requestAnimationFrame(tick);
    }

    function startTimer() {
      if (isRunning) return;
      hideNotice();
      if (remainingSeconds <= 0) {
        remainingSeconds = totalSeconds;
      }
      isRunning = true;
      lastTickPerf = performance.now();
      if (state.settings.ambient && state.settings.ambient !== "off") {
        startAmbient(state.settings.ambient);
      }
      renderStatusText();
      renderRingFrame();
      rafId = requestAnimationFrame(tick);
    }

    // Event wiring: transport
    if (startPauseBtn) {
      startPauseBtn.addEventListener("click", function () {
        if (isRunning) pauseTimer();
        else startTimer();
      });
    }

    if (resetBtn) {
      resetBtn.addEventListener("click", function () {
        pauseTimer();
        hideNotice();
        totalSeconds = getModeDurationSeconds(currentMode);
        remainingSeconds = totalSeconds;
        renderRingFrame();
        renderStatusText();
      });
    }

    if (skipBtn) {
      skipBtn.addEventListener("click", function () {
        if (currentMode === "focus") {
          const { completedInSet } = getCyclePosition();
          switchMode(completedInSet === 3 ? "long" : "short", false);
        } else {
          switchMode("focus", false);
        }
      });
    }

    if (noticeDismiss) {
      noticeDismiss.addEventListener("click", hideNotice);
    }

    modeButtons.forEach(function (btn) {
      btn.addEventListener("click", function () {
        hideNotice();
        switchMode(btn.getAttribute("data-timer-mode"), false);
      });
    });

    presetButtons.forEach(function (btn) {
      btn.addEventListener("click", function () {
        const parts = btn.getAttribute("data-preset").split("-").map(Number);
        state.settings.focus = parts[0];
        state.settings.short = parts[1];
        state.settings.long = parts[2];
        saveState(state);
        syncCustomSliders();
        syncPresetHighlights();
        if (!isRunning) {
          totalSeconds = getModeDurationSeconds(currentMode);
          remainingSeconds = totalSeconds;
          renderRingFrame();
          renderStatusText();
        }
      });
    });

    if (speedSelect) {
      speedSelect.addEventListener("change", function () {
        speedMultiplier = Number(speedSelect.value) || 1;
        renderStatusText();
      });
    }

    if (chimeToggle) {
      chimeToggle.checked = Boolean(state.settings.chime);
      chimeToggle.addEventListener("change", function () {
        state.settings.chime = chimeToggle.checked;
        saveState(state);
        if (chimeToggle.checked) playBellChime("focus");
      });
    }

    if (ambientSelect) {
      ambientSelect.value = state.settings.ambient || "off";
      ambientSelect.addEventListener("change", function () {
        state.settings.ambient = ambientSelect.value;
        saveState(state);
        if (isRunning) startAmbient(state.settings.ambient);
        else stopAmbient();
      });
    }

    // Custom duration sliders
    const sliderFocus = document.getElementById("slider-focus");
    const sliderShort = document.getElementById("slider-short");
    const sliderLong = document.getElementById("slider-long");
    const valFocus = document.getElementById("val-focus");
    const valShort = document.getElementById("val-short");
    const valLong = document.getElementById("val-long");

    function syncCustomSliders() {
      if (sliderFocus) sliderFocus.value = String(state.settings.focus);
      if (sliderShort) sliderShort.value = String(state.settings.short);
      if (sliderLong) sliderLong.value = String(state.settings.long);
      if (valFocus) valFocus.textContent = `${state.settings.focus} min`;
      if (valShort) valShort.textContent = `${state.settings.short} min`;
      if (valLong) valLong.textContent = `${state.settings.long} min`;
    }

    function bindSlider(el, key, labelEl) {
      if (!el) return;
      el.addEventListener("input", function () {
        const v = Number(el.value);
        state.settings[key] = v;
        if (labelEl) labelEl.textContent = `${v} min`;
        saveState(state);
        syncPresetHighlights();
        if (!isRunning && currentMode === key) {
          totalSeconds = getModeDurationSeconds(currentMode);
          remainingSeconds = totalSeconds;
          renderRingFrame();
        }
      });
    }

    bindSlider(sliderFocus, "focus", valFocus);
    bindSlider(sliderShort, "short", valShort);
    bindSlider(sliderLong, "long", valLong);
    syncCustomSliders();
    syncPresetHighlights();

    if (customToggle && customDrawer) {
      customToggle.addEventListener("click", function () {
        const nextHidden = !customDrawer.hidden;
        customDrawer.hidden = nextHidden;
        customToggle.setAttribute("aria-expanded", String(!nextHidden));
      });
    }

    if (focusToggleBtn) {
      focusToggleBtn.addEventListener("click", function () {
        const active = document.body.classList.toggle("desk-focused");
        focusToggleBtn.textContent = active ? "Exit Focus View" : "Focus View";
        focusToggleBtn.setAttribute("aria-pressed", String(active));
      });
    }

    // Keyboard shortcuts
    document.addEventListener("keydown", function (ev) {
      const tag = (ev.target && ev.target.tagName) ? ev.target.tagName.toLowerCase() : "";
      if (tag === "input" || tag === "textarea" || tag === "select") return;
      if (ev.code === "Space") {
        ev.preventDefault();
        if (isRunning) pauseTimer();
        else startTimer();
      } else if (ev.key === "r" || ev.key === "R") {
        ev.preventDefault();
        if (resetBtn) resetBtn.click();
      } else if (ev.key === "f" || ev.key === "F") {
        ev.preventDefault();
        if (focusToggleBtn) focusToggleBtn.click();
      }
    });

    /* Task list & session log */
    const taskForm = document.getElementById("task-form");
    const taskInput = document.getElementById("task-input");
    const taskListEl = document.getElementById("task-list");
    const taskCountEl = document.getElementById("task-count");
    const taskEmptyEl = document.getElementById("task-empty");
    const logListEl = document.getElementById("log-list");
    const logSummaryEl = document.getElementById("log-summary");
    const logEmptyEl = document.getElementById("log-empty");
    const clearLogBtn = document.getElementById("btn-clear-log");

    function renderActiveTaskLabel() {
      if (!activeTaskLabel) return;
      const found = state.tasks.find(function (t) { return t.id === state.activeTaskId && !t.done; });
      if (found) {
        activeTaskLabel.textContent = found.text;
      } else {
        activeTaskLabel.textContent = "Choose or add a task on the right";
      }
    }

    function renderTasks() {
      if (!taskListEl) return;
      taskListEl.innerHTML = "";
      const openCount = state.tasks.filter(function (t) { return !t.done; }).length;
      if (taskCountEl) taskCountEl.textContent = `${openCount} open`;
      if (taskEmptyEl) taskEmptyEl.hidden = state.tasks.length > 0;

      state.tasks.forEach(function (task) {
        const li = document.createElement("li");
        li.className = "task-item";
        if (task.done) li.classList.add("is-done");
        if (task.id === state.activeTaskId && !task.done) li.classList.add("is-pinned");

        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.className = "task-check";
        checkbox.checked = Boolean(task.done);
        checkbox.setAttribute("aria-label", `Mark "${task.text}" complete`);
        checkbox.addEventListener("change", function () {
          task.done = checkbox.checked;
          if (task.done && state.activeTaskId === task.id) {
            state.activeTaskId = null;
          }
          saveState(state);
          renderTasks();
          renderActiveTaskLabel();
        });

        const textBtn = document.createElement("button");
        textBtn.type = "button";
        textBtn.className = "task-text-btn";
        textBtn.textContent = task.text;
        textBtn.title = "Set as active focus task";
        textBtn.addEventListener("click", function () {
          if (task.done) return;
          state.activeTaskId = state.activeTaskId === task.id ? null : task.id;
          saveState(state);
          renderTasks();
          renderActiveTaskLabel();
        });

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "task-remove-btn";
        delBtn.setAttribute("aria-label", `Remove "${task.text}"`);
        delBtn.textContent = "×";
        delBtn.addEventListener("click", function () {
          state.tasks = state.tasks.filter(function (t) { return t.id !== task.id; });
          if (state.activeTaskId === task.id) state.activeTaskId = null;
          saveState(state);
          renderTasks();
          renderActiveTaskLabel();
        });

        li.appendChild(checkbox);
        li.appendChild(textBtn);
        li.appendChild(delBtn);
        taskListEl.appendChild(li);
      });
    }

    function renderLogs() {
      if (!logListEl) return;
      logListEl.innerHTML = "";
      const today = todayKey();
      const todayLogs = state.logs.filter(function (l) { return l.date === today; });
      const stats = getTodayStats(state);

      if (logSummaryEl) {
        logSummaryEl.textContent = `${stats.focusMinutes} min today`;
      }
      if (logEmptyEl) {
        logEmptyEl.hidden = todayLogs.length > 0;
      }
      if (clearLogBtn) {
        clearLogBtn.hidden = todayLogs.length === 0;
      }

      todayLogs.slice(0, 8).forEach(function (entry) {
        const li = document.createElement("li");
        li.className = "log-item";

        const main = document.createElement("span");
        main.className = "log-main";
        const modeName = entry.mode === "focus" ? "Focus" : (entry.mode === "short" ? "Short Break" : "Long Break");
        main.textContent = `${modeName} — ${entry.task}`;

        const meta = document.createElement("span");
        meta.className = "log-meta tabular";
        meta.textContent = `${entry.minutes}m · ${entry.time}`;

        li.appendChild(main);
        li.appendChild(meta);
        logListEl.appendChild(li);
      });
    }

    if (taskForm && taskInput) {
      taskForm.addEventListener("submit", function (ev) {
        ev.preventDefault();
        const value = taskInput.value.trim();
        if (!value) return;
        const newTask = {
          id: `${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
          text: value,
          done: false
        };
        state.tasks.unshift(newTask);
        if (!state.activeTaskId) state.activeTaskId = newTask.id;
        taskInput.value = "";
        saveState(state);
        renderTasks();
        renderActiveTaskLabel();
      });
    }

    if (clearLogBtn) {
      clearLogBtn.addEventListener("click", function () {
        const today = todayKey();
        state.logs = state.logs.filter(function (l) { return l.date !== today; });
        saveState(state);
        renderLogs();
        renderCycleDots();
      });
    }

    // Initial render
    renderCycleDots();
    renderStatusText();
    renderRingFrame();
    renderTasks();
    renderActiveTaskLabel();
    renderLogs();
  }

  /* ------------------------------------------------------------------------
     SCIENCE PAGE (science.html)
     ------------------------------------------------------------------------ */
  function initSciencePage() {
    const curveSvg = document.getElementById("attention-curve-svg");
    if (!curveSvg) return;

    // 1. Attention Curve Interactive Explorer
    const durationSlider = document.getElementById("curve-duration");
    const durationVal = document.getElementById("curve-duration-val");
    const pathUnbroken = document.getElementById("curve-path-unbroken");
    const pathPaced = document.getElementById("curve-path-paced");
    const breakBands = document.getElementById("curve-break-bands");
    const markerPaced = document.getElementById("curve-marker-paced");
    const markerUnbroken = document.getElementById("curve-marker-unbroken");
    const metricEl = document.getElementById("curve-metric");
    const adviceEl = document.getElementById("curve-advice");
    const curveModeBtns = Array.from(document.querySelectorAll("[data-curve-mode]"));
    const xEndLabel = document.getElementById("curve-x-end");

    let activeView = "compare";

    const chart = { left: 52, right: 612, top: 24, bottom: 218 };
    const plotW = chart.right - chart.left;
    const plotH = chart.bottom - chart.top;

    function xForMin(m, maxM) {
      return chart.left + (m / maxM) * plotW;
    }
    function yForScore(score) {
      const clamped = Math.max(20, Math.min(100, score));
      return chart.bottom - ((clamped - 20) / 80) * plotH;
    }

    function unbrokenAttention(t) {
      // Gradual mental fatigue curve illustrating why unbroken sessions dip
      return 92 * Math.exp(-0.0085 * t) + 12 * Math.sin(Math.min(t, 20) / 20) - 6;
    }

    function pacedAttention(t) {
      // 25-min focus / 5-min recovery rhythm resets vigilance
      const cycle = t % 30;
      const cycleIdx = Math.floor(t / 30);
      const slightDrift = cycleIdx * 2.2;
      if (cycle <= 25) {
        return Math.max(40, 95 - slightDrift - (cycle / 25) * 14);
      }
      // recovery climb during the 5-minute pause
      return Math.max(40, 81 - slightDrift + ((cycle - 25) / 5) * 12);
    }

    function updateCurve() {
      const maxMin = Number(durationSlider.value) || 90;
      if (durationVal) durationVal.textContent = `${maxMin} min`;
      if (xEndLabel) xEndLabel.textContent = `${maxMin} min`;

      let dUnbroken = "";
      let dPaced = "";
      const step = 1;
      for (let t = 0; t <= maxMin; t += step) {
        const x = xForMin(t, maxMin).toFixed(1);
        const yU = yForScore(unbrokenAttention(t)).toFixed(1);
        const yP = yForScore(pacedAttention(t)).toFixed(1);
        dUnbroken += (t === 0 ? "M" : "L") + `${x},${yU} `;
        dPaced += (t === 0 ? "M" : "L") + `${x},${yP} `;
      }

      if (pathUnbroken) {
        pathUnbroken.setAttribute("d", dUnbroken.trim());
        pathUnbroken.style.opacity = activeView === "paced" ? "0.2" : "1";
      }
      if (pathPaced) {
        pathPaced.setAttribute("d", dPaced.trim());
        pathPaced.style.opacity = activeView === "unbroken" ? "0.2" : "1";
      }

      // Draw shaded break intervals
      if (breakBands) {
        breakBands.innerHTML = "";
        const svgNS = "http://www.w3.org/2000/svg";
        if (activeView !== "unbroken") {
          for (let bStart = 25; bStart < maxMin; bStart += 30) {
            const bEnd = Math.min(maxMin, bStart + 5);
            const rect = document.createElementNS(svgNS, "rect");
            rect.setAttribute("x", xForMin(bStart, maxMin).toFixed(1));
            rect.setAttribute("y", String(chart.top));
            rect.setAttribute("width", Math.max(2, xForMin(bEnd, maxMin) - xForMin(bStart, maxMin)).toFixed(1));
            rect.setAttribute("height", String(plotH));
            rect.setAttribute("fill", "rgba(46, 89, 112, 0.11)");
            breakBands.appendChild(rect);
          }
        }
      }

      const endU = Math.round(unbrokenAttention(maxMin));
      const endP = Math.round(pacedAttention(maxMin));
      if (markerUnbroken) {
        markerUnbroken.setAttribute("cx", xForMin(maxMin, maxMin).toFixed(1));
        markerUnbroken.setAttribute("cy", yForScore(endU).toFixed(1));
      }
      if (markerPaced) {
        markerPaced.setAttribute("cx", xForMin(maxMin, maxMin).toFixed(1));
        markerPaced.setAttribute("cy", yForScore(endP).toFixed(1));
      }

      const breaksNeeded = Math.max(0, Math.floor((maxMin - 1) / 25));
      if (metricEl) {
        metricEl.textContent = activeView === "unbroken"
          ? `${endU}% conceptual focus`
          : `${endP}% with ${breaksNeeded} ${breaksNeeded === 1 ? "break" : "breaks"}`;
      }
      if (adviceEl) {
        if (maxMin <= 25) {
          adviceEl.textContent = "A single 25-minute block keeps vigilance high with no break interruption needed before completion.";
        } else {
          adviceEl.textContent = `This illustrative model compares continuous study against timed 5-minute resets across ${maxMin} minutes.`;
        }
      }
    }

    curveModeBtns.forEach(function (btn) {
      btn.addEventListener("click", function () {
        activeView = btn.getAttribute("data-curve-mode");
        curveModeBtns.forEach(function (b) {
          b.setAttribute("aria-pressed", String(b === btn));
        });
        updateCurve();
      });
    });

    if (durationSlider) {
      durationSlider.addEventListener("input", updateCurve);
      updateCurve();
    }

    // 2. Study Session Schedule Calculator
    const hoursSelect = document.getElementById("plan-hours");
    const cadenceSelect = document.getElementById("plan-cadence");
    const startTimeInput = document.getElementById("plan-start");
    const scheduleBody = document.getElementById("plan-tbody");
    const planLaunchLink = document.getElementById("plan-launch-link");

    function formatClock(totalMinutes) {
      const m = ((totalMinutes % 1440) + 1440) % 1440;
      const hh = String(Math.floor(m / 60)).padStart(2, "0");
      const mm = String(m % 60).padStart(2, "0");
      return `${hh}:${mm}`;
    }

    function renderPlan() {
      if (!scheduleBody || !hoursSelect || !cadenceSelect || !startTimeInput) return;
      const totalMins = Math.round(Number(hoursSelect.value) * 60);
      const parts = cadenceSelect.value.split("-").map(Number);
      const focusLen = parts[0];
      const shortLen = parts[1];
      const longLen = parts[2];

      const startParts = (startTimeInput.value || "16:00").split(":").map(Number);
      let cursor = (startParts[0] || 16) * 60 + (startParts[1] || 0);
      let elapsed = 0;
      let blockIdx = 0;
      const rows = [];

      while (elapsed + focusLen <= totalMins + 5 && rows.length < 16) {
        blockIdx += 1;
        rows.push({
          window: `${formatClock(cursor)}–${formatClock(cursor + focusLen)}`,
          label: `Focus Block ${blockIdx}`,
          len: `${focusLen} min`,
          kind: "kind-focus"
        });
        cursor += focusLen;
        elapsed += focusLen;

        if (elapsed >= totalMins - 5) break;

        const isLong = blockIdx % 4 === 0;
        const pauseLen = isLong ? longLen : shortLen;
        rows.push({
          window: `${formatClock(cursor)}–${formatClock(cursor + pauseLen)}`,
          label: isLong ? "Long Break" : "Short Break",
          len: `${pauseLen} min`,
          kind: isLong ? "kind-long" : "kind-break"
        });
        cursor += pauseLen;
        elapsed += pauseLen;
      }

      scheduleBody.innerHTML = "";
      rows.forEach(function (r) {
        const tr = document.createElement("tr");
        const td1 = document.createElement("td");
        td1.className = "tabular";
        td1.textContent = r.window;
        const td2 = document.createElement("td");
        td2.className = r.kind;
        td2.textContent = r.label;
        const td3 = document.createElement("td");
        td3.className = "tabular";
        td3.textContent = r.len;
        tr.appendChild(td1);
        tr.appendChild(td2);
        tr.appendChild(td3);
        scheduleBody.appendChild(tr);
      });

      if (planLaunchLink) {
        planLaunchLink.setAttribute("href", `./timer.html?mode=focus&focus=${focusLen}&short=${shortLen}&long=${longLen}`);
      }
    }

    if (hoursSelect) hoursSelect.addEventListener("change", renderPlan);
    if (cadenceSelect) cadenceSelect.addEventListener("change", renderPlan);
    if (startTimeInput) startTimeInput.addEventListener("change", renderPlan);
    renderPlan();

    // 3. 4-7-8 Breathing Reset Guide
    const breathBtn = document.getElementById("btn-breath-toggle");
    const breathOrb = document.getElementById("breath-orb");
    const breathLabel = document.getElementById("breath-label");
    const breathSub = document.getElementById("breath-sub");

    if (breathBtn && breathOrb && breathLabel && breathSub) {
      let breathTimer = null;
      let breathRunning = false;
      const phases = [
        { name: "Inhale", sec: 4, scale: 1.55, note: "Breathe in steadily through your nose" },
        { name: "Hold", sec: 7, scale: 1.55, note: "Rest your shoulders and hold gently" },
        { name: "Exhale", sec: 8, scale: 0.82, note: "Release slowly through parted lips" }
      ];
      let phaseIdx = 0;
      let countdown = 0;

      function applyPhase() {
        const p = phases[phaseIdx];
        countdown = p.sec;
        breathOrb.style.transition = `transform ${p.sec}s ease-in-out`;
        breathOrb.style.transform = `scale(${p.scale})`;
        breathLabel.textContent = `${p.name} · ${countdown}s`;
        breathSub.textContent = p.note;
      }

      function stopBreath() {
        breathRunning = false;
        if (breathTimer) clearInterval(breathTimer);
        breathTimer = null;
        breathOrb.style.transition = "transform 0.5s ease";
        breathOrb.style.transform = "scale(0.82)";
        breathLabel.textContent = "Ready to reset";
        breathSub.textContent = "One calm 4-7-8 cycle takes 19 seconds.";
        breathBtn.textContent = "Start Breath Guide";
      }

      breathBtn.addEventListener("click", function () {
        if (breathRunning) {
          stopBreath();
          return;
        }
        breathRunning = true;
        phaseIdx = 0;
        breathBtn.textContent = "Stop Guide";
        applyPhase();
        breathTimer = setInterval(function () {
          countdown -= 1;
          if (countdown <= 0) {
            phaseIdx = (phaseIdx + 1) % phases.length;
            applyPhase();
          } else {
            breathLabel.textContent = `${phases[phaseIdx].name} · ${countdown}s`;
          }
        }, 1000);
      });
    }
  }

  /* ------------------------------------------------------------------------
     ABOUT PAGE (about.html) — Local Data Export & Inline Reset Confirmation
     ------------------------------------------------------------------------ */
  function initAboutPage() {
    const summaryEl = document.getElementById("about-data-summary");
    const exportBtn = document.getElementById("btn-export-csv");
    const resetTrigger = document.getElementById("btn-reset-data");
    const resetConfirmBox = document.getElementById("reset-confirm-box");
    const resetYes = document.getElementById("btn-reset-yes");
    const resetCancel = document.getElementById("btn-reset-cancel");
    const statusEl = document.getElementById("data-status");

    if (!summaryEl) return;

    function refreshSummary() {
      const state = loadState();
      const totalMins = state.logs.reduce(function (sum, l) {
        return l.mode === "focus" ? sum + (Number(l.minutes) || 0) : sum;
      }, 0);
      summaryEl.textContent = `${state.logs.length} saved sessions · ${totalMins} total focus minutes · ${state.tasks.length} study tasks stored in this browser.`;
    }

    refreshSummary();

    if (exportBtn) {
      exportBtn.addEventListener("click", function () {
        const state = loadState();
        const header = "Date,Time,Mode,Minutes,Task\n";
        const rows = state.logs.map(function (entry) {
          const safeTask = `"${String(entry.task || "").replace(/"/g, '""')}"`;
          return `${entry.date},${entry.time},${entry.mode},${entry.minutes},${safeTask}`;
        }).join("\n");
        const blob = new Blob([header + rows], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `stilldesk-study-log-${todayKey()}.csv`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
        if (statusEl) {
          statusEl.textContent = state.logs.length
            ? "CSV study log exported."
            : "Empty CSV template exported (complete a session on the Timer page to populate it).";
        }
      });
    }

    if (resetTrigger && resetConfirmBox && resetYes && resetCancel) {
      resetTrigger.addEventListener("click", function () {
        resetConfirmBox.hidden = false;
        resetTrigger.hidden = true;
      });
      resetCancel.addEventListener("click", function () {
        resetConfirmBox.hidden = true;
        resetTrigger.hidden = false;
      });
      resetYes.addEventListener("click", function () {
        try {
          window.localStorage.removeItem(STORAGE_KEY);
        } catch (_err) {}
        resetConfirmBox.hidden = true;
        resetTrigger.hidden = false;
        refreshSummary();
        if (statusEl) statusEl.textContent = "All local StillDesk tasks, settings, and logs have been cleared.";
      });
    }
  }

  /* ------------------------------------------------------------------------
     Boot all applicable modules
     ------------------------------------------------------------------------ */
  document.addEventListener("DOMContentLoaded", function () {
    initMobileNav();
    initHomePage();
    initTimerPage();
    initSciencePage();
    initAboutPage();
  });
})();
