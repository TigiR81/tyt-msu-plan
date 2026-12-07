/**
 * TYT / MSÜ 16 Haftalık Sabit Çalışma Programı — Uygulama Mantığı
 */
(function () {
  const STORAGE_KEY = "tyt_msu_16w_planner_v6";
  const LEGACY_KEYS = [
    "tyt_msu_16w_planner_v5",
    "tyt_msu_16w_planner_v4",
    "tyt_msu_16w_planner_v3",
    "tyt_msu_16w_planner_v2",
    "tyt_msu_16w_planner_v1"
  ];
  const LOCAL_AUTH_KEY = "tyt_msu_local_auth_v1";
  const LOCAL_LOCK_KEY = "tyt_msu_local_lock_v1";
  const LOCAL_SESSION_KEY = "tyt_msu_local_session_v1";

  const EXAM_SUBJECTS = [
    { key: "tr", label: "Türkçe", max: 40 },
    { key: "sos", label: "Sosyal Bilimler", max: 20 },
    { key: "mat", label: "Matematik", max: 40 },
    { key: "fen", label: "Fen Bilimleri", max: 20 }
  ];

  function getTargetConfig(targetId) {
    return window.EXAM_TARGETS[targetId] || window.EXAM_TARGETS.msu;
  }

  function createDefaultState() {
    const target = window.EXAM_TARGETS.msu;
    return {
      examTarget: target.id,
      currentWeek: 1,
      sportsDay: "mon",
      activeTab: "weekly",
      theme: "light",
      campStartDays: {
        math: 1,
        physics: 1,
        chemistry: 1,
        biology: 1
      },
      curriculum: window.buildCampCurriculum({ math: 1, physics: 1, chemistry: 1, biology: 1 }, target.totalWeeks),
      completedTasks: {},
      dayNotes: {},
      exams: {},
      branchExams: [],
      sports: {},
      dailyQuote: { date: "", index: 0, usedIndices: [] }
    };
  }

  function ensureCurriculumMatchesTarget(st) {
    const target = getTargetConfig(st.examTarget);
    if (!Array.isArray(st.curriculum) || st.curriculum.length !== target.totalWeeks) {
      const rebuilt = window.buildCampCurriculum(st.campStartDays, target.totalWeeks);
      if (Array.isArray(st.curriculum)) {
        for (let i = 0; i < Math.min(st.curriculum.length, rebuilt.length); i++) {
          if (st.curriculum[i] && st.curriculum[i].mathMon) {
            rebuilt[i] = { ...rebuilt[i], ...st.curriculum[i], week: i + 1 };
          }
        }
      }
      st.curriculum = rebuilt;
    }
    if (st.currentWeek > target.totalWeeks) st.currentWeek = target.totalWeeks;
    if (st.currentWeek < 1) st.currentWeek = 1;
    return st;
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        const base = createDefaultState();
        return ensureCurriculumMatchesTarget({
          ...base,
          ...parsed,
          campStartDays: { ...base.campStartDays, ...(parsed.campStartDays || {}) }
        });
      }
      for (const oldKey of LEGACY_KEYS) {
        const legacyRaw = localStorage.getItem(oldKey);
        if (legacyRaw) {
          const legacy = JSON.parse(legacyRaw);
          const base = createDefaultState();
          return ensureCurriculumMatchesTarget({
            ...base,
            currentWeek: legacy.currentWeek || 1,
            theme: legacy.theme || "light",
            completedTasks: legacy.completedTasks || {},
            dayNotes: legacy.dayNotes || {},
            exams: legacy.exams || {},
            sports: legacy.sports || {}
          });
        }
      }
      return createDefaultState();
    } catch {
      return createDefaultState();
    }
  }

  let state = loadState();
  let toastTimer = null;
  let dbSaveTimer = null;
  let dbSyncEnabled = false;
  let authBackend = "server"; // "server" | "local" (Netlify statik mod)
  let authMode = "login"; // "setup" | "login"
  let lockoutTimerId = null;
  let heroCountdownTimerId = null;

  function setSyncBadge(text, mode) {
    const el = document.getElementById("sync-badge");
    if (!el) return;
    el.textContent = text;
    el.className = `sync-badge sync-badge-btn${mode ? ` ${mode}` : ""}`;
  }

  async function pushStateToCloudDb() {
    if (!window.PlannerDB || !window.PlannerDB.isCloudConfigured()) return;
    setSyncBadge("Buluta Kaydediliyor...", "saving");
    try {
      await window.PlannerDB.pushCloud(state);
      const cfg = window.PlannerDB.getCloudConfig();
      setSyncBadge(cfg.provider === "supabase" ? "Supabase DB ✓" : "Bulut DB ✓", "");
    } catch {
      setSyncBadge("IndexedDB ✓ (Bulut Hata)", "error");
    }
  }

  async function pushStateToDb() {
    if (!dbSyncEnabled) return;
    setSyncBadge("Kaydediliyor...", "saving");
    try {
      const res = await fetch("/api/state", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ state })
      });
      if (res.status === 401) {
        dbSyncEnabled = false;
        showAuthGate("login", 0, "Oturum süresi doldu, tekrar giriş yapın.");
        return;
      }
      if (!res.ok) throw new Error("DB save error");
      setSyncBadge("SQLite DB ✓", "");
    } catch {
      setSyncBadge("IndexedDB ✓", "error");
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      showToast("Tarayıcı depolama alanına kaydedilemedi.");
    }
    if (window.PlannerDB) {
      window.PlannerDB.saveLocalState(state, false).catch(() => {});
    }
    if (dbSyncEnabled) {
      setSyncBadge("Kaydediliyor...", "saving");
      clearTimeout(dbSaveTimer);
      dbSaveTimer = setTimeout(pushStateToDb, 350);
    } else if (window.PlannerDB && window.PlannerDB.isCloudConfigured()) {
      setSyncBadge("Buluta Kaydediliyor...", "saving");
      clearTimeout(dbSaveTimer);
      dbSaveTimer = setTimeout(pushStateToCloudDb, 800);
    }
  }

  function showToast(message) {
    const el = document.getElementById("toast");
    el.textContent = message;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function getExamRecord(weekNum) {
    if (!state.exams[weekNum]) {
      state.exams[weekNum] = {
        tr: { c: "", w: "" },
        sos: { c: "", w: "" },
        mat: { c: "", w: "" },
        fen: { c: "", w: "" },
        missingTopics: "",
        nextPriorities: ""
      };
    }
    return state.exams[weekNum];
  }

  function getExamTotalNet(examRecord) {
    if (!examRecord) return null;
    let hasAny = false;
    let total = 0;
    for (const s of EXAM_SUBJECTS) {
      const row = examRecord[s.key];
      if (row && (row.c !== "" || row.w !== "")) {
        hasAny = true;
        total += window.ScheduleEngine.computeNet(row.c, row.w);
      }
    }
    return hasAny ? Math.round(total * 100) / 100 : null;
  }

  function calculateStats(allWeeks) {
    let totalTasks = 0;
    let doneTasks = 0;
    let solvedParagraphs = 0;
    let solvedTests = 0;

    let currentWeekTotal = 0;
    let currentWeekDone = 0;

    for (const wk of allWeeks) {
      const tasks = window.ScheduleEngine.getWeekTasks(wk);
      for (const t of tasks) {
        totalTasks++;
        const isDone = !!state.completedTasks[t.id];
        if (isDone) {
          doneTasks++;
          if (t.paragraphs) solvedParagraphs += t.paragraphs;
          if (t.tests) solvedTests += t.tests;
        }
        if (wk.week === state.currentWeek) {
          currentWeekTotal++;
          if (isDone) currentWeekDone++;
        }
      }
    }

    let latestExamNet = null;
    let latestExamWeek = null;
    const totalWeeks = allWeeks.length;
    for (let w = 2; w <= totalWeeks; w += 2) {
      const net = getExamTotalNet(state.exams[w]);
      if (net !== null) {
        latestExamNet = net;
        latestExamWeek = w;
      }
    }

    return {
      totalTasks,
      doneTasks,
      overallPct: totalTasks ? Math.round((doneTasks / totalTasks) * 100) : 0,
      currentWeekTotal,
      currentWeekDone,
      currentWeekPct: currentWeekTotal ? Math.round((currentWeekDone / currentWeekTotal) * 100) : 0,
      solvedParagraphs,
      solvedTests,
      latestExamNet,
      latestExamWeek
    };
  }

  function applyTheme() {
    document.documentElement.setAttribute("data-theme", state.theme);
    const btn = document.getElementById("btn-theme");
    btn.textContent = state.theme === "dark" ? "Açık Tema" : "Koyu Tema";
  }

  function getTodayKey() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function getOrPickDailyQuote() {
    const quotes = window.DAILY_MOTIVATION_QUOTES || [];
    if (!quotes.length) return { text: "UYURSAN ÖLÜRSÜN.", author: "Askeri Disiplin" };

    const today = getTodayKey();
    if (!state.dailyQuote || typeof state.dailyQuote !== "object") {
      state.dailyQuote = { date: "", index: 0, usedIndices: [] };
    }
    const dq = state.dailyQuote;
    if (!Array.isArray(dq.usedIndices)) dq.usedIndices = [];

    if (dq.date !== today) {
      let available = [];
      for (let i = 0; i < quotes.length; i++) {
        if (!dq.usedIndices.includes(i)) available.push(i);
      }
      if (available.length === 0) {
        // Tüm 65 söz tüketildiyse son çıkanı hariç tutup yeni tur başlat
        dq.usedIndices = Number.isInteger(dq.index) ? [dq.index] : [];
        available = [];
        for (let i = 0; i < quotes.length; i++) {
          if (!dq.usedIndices.includes(i)) available.push(i);
        }
      }
      const picked = available[Math.floor(Math.random() * available.length)];
      dq.date = today;
      dq.index = picked;
      dq.usedIndices.push(picked);
      saveState();
    }

    return quotes[dq.index] || quotes[0];
  }

  function renderDailyQuote() {
    const box = document.getElementById("daily-quote-box");
    if (!box) return;
    const q = getOrPickDailyQuote();
    const usedCount = state.dailyQuote?.usedIndices?.length || 1;
    const totalCount = (window.DAILY_MOTIVATION_QUOTES || []).length;
    box.innerHTML = `
      <div class="quote-kicker">Günün Emri • ${usedCount}/${totalCount}</div>
      <div class="quote-text">“${escapeHtml(q.text)}”</div>
      <div class="quote-author">— ${escapeHtml(q.author)}</div>
    `;
  }

  function updateHeroDigits() {
    const target = getTargetConfig(state.examTarget);
    const parts = window.ScheduleEngine.getLiveCountdownParts(target.examDate, target.examTime);
    const dEl = document.getElementById("hero-days-val");
    const hEl = document.getElementById("hero-hours-val");
    const mEl = document.getElementById("hero-mins-val");
    const sEl = document.getElementById("hero-secs-val");
    const metaEl = document.getElementById("hero-meta-line");
    if (!dEl) return;

    dEl.textContent = String(parts.days);
    hEl.textContent = String(parts.hours).padStart(2, "0");
    mEl.textContent = String(parts.minutes).padStart(2, "0");
    sEl.textContent = String(parts.seconds).padStart(2, "0");
    if (metaEl) {
      metaEl.textContent = `${parts.weeks} Hafta ${parts.remDays} Gün kaldı • Program: ${target.totalWeeks} Haftalık Sabit Düzen`;
    }
  }

  function renderHeroCountdown() {
    const container = document.getElementById("hero-countdown");
    if (!container) return;
    const target = getTargetConfig(state.examTarget);
    const parts = window.ScheduleEngine.getLiveCountdownParts(target.examDate, target.examTime);
    const targets = [window.EXAM_TARGETS.msu, window.EXAM_TARGETS.tyt];

    container.innerHTML = `
      <div class="hero-target-switch">
        ${targets
          .map(
            (t) => `
              <button type="button" class="hero-switch-btn ${t.id === state.examTarget ? "active" : ""}" data-exam-target="${t.id}">
                ${escapeHtml(t.shortLabel)} (${t.totalWeeks} Hafta)
              </button>
            `
          )
          .join("")}
      </div>
      <div class="hero-subtitle">${escapeHtml(target.label)} Geri Sayım</div>
      <div class="hero-digits">
        <div class="hero-unit hero-days">
          <div class="hero-num" id="hero-days-val">${parts.days}</div>
          <div class="hero-unit-label">Gün</div>
        </div>
        <div class="hero-unit">
          <div class="hero-num" id="hero-hours-val">${String(parts.hours).padStart(2, "0")}</div>
          <div class="hero-unit-label">Saat</div>
        </div>
        <div class="hero-unit">
          <div class="hero-num" id="hero-mins-val">${String(parts.minutes).padStart(2, "0")}</div>
          <div class="hero-unit-label">Dakika</div>
        </div>
        <div class="hero-unit hero-sec">
          <div class="hero-num" id="hero-secs-val">${String(parts.seconds).padStart(2, "0")}</div>
          <div class="hero-unit-label">Saniye</div>
        </div>
      </div>
      <div class="hero-meta-line" id="hero-meta-line">${parts.weeks} Hafta ${parts.remDays} Gün kaldı • Program: ${target.totalWeeks} Haftalık Sabit Düzen</div>
    `;

    container.querySelectorAll(".hero-switch-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const nextTarget = btn.dataset.examTarget;
        if (nextTarget === state.examTarget) return;
        state.examTarget = nextTarget;
        ensureCurriculumMatchesTarget(state);
        saveState();
        renderAll();
        showToast(`${getTargetConfig(nextTarget).label} programına geçildi.`);
      });
    });

    clearInterval(heroCountdownTimerId);
    heroCountdownTimerId = setInterval(updateHeroDigits, 1000);
  }

  function renderStats(allWeeks) {
    const stats = calculateStats(allWeeks);
    const totalWeeks = allWeeks.length;
    const container = document.getElementById("stats-grid");
    container.innerHTML = `
      <div class="stat-card">
        <div class="stat-label">Genel ${totalWeeks} Hafta İlerlemesi</div>
        <div class="stat-value">%${stats.overallPct}</div>
        <div class="stat-sub">${stats.doneTasks} / ${stats.totalTasks} görev tamamlandı</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">${state.currentWeek}. Hafta İlerlemesi</div>
        <div class="stat-value">%${stats.currentWeekPct}</div>
        <div class="stat-sub">${stats.currentWeekDone} / ${stats.currentWeekTotal} görev tamamlandı</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Çözülen Paragraf</div>
        <div class="stat-value">${stats.solvedParagraphs}</div>
        <div class="stat-sub">Tamamlanan Türkçe bloklarından</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Çözülen Konu Testi</div>
        <div class="stat-value">${stats.solvedTests}</div>
        <div class="stat-sub">Matematik &amp; Fen testleri toplamı</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Son Genel Deneme Neti</div>
        <div class="stat-value">${stats.latestExamNet !== null ? stats.latestExamNet : "—"}</div>
        <div class="stat-sub">${stats.latestExamWeek ? `${stats.latestExamWeek}. Hafta TYT/MSÜ Denemesi` : "Henüz deneme girilmedi"}</div>
      </div>
    `;
  }

  function renderWeekPills(allWeeks) {
    const titleEl = document.getElementById("week-selector-title");
    if (titleEl) {
      titleEl.textContent = `Hafta Seçimi (1–${allWeeks.length})`;
    }
    const container = document.getElementById("week-pills");
    container.innerHTML = allWeeks
      .map((wk) => {
        const tasks = window.ScheduleEngine.getWeekTasks(wk);
        const done = tasks.filter((t) => state.completedTasks[t.id]).length;
        const pct = tasks.length ? Math.round((done / tasks.length) * 100) : 0;
        const active = wk.week === state.currentWeek ? "active" : "";
        const tag = wk.isEvenWeek ? "Deneme" : "Pratik";
        return `
          <button class="week-pill ${active}" data-week="${wk.week}">
            <span class="week-pill-num">${wk.week}. Hafta</span>
            <span class="week-pill-tag">${escapeHtml(wk.dateRangeLabel)}</span>
            <span class="week-pill-tag">${tag} • %${pct}</span>
            <span class="week-pill-bar"><span style="width:${pct}%"></span></span>
          </button>
        `;
      })
      .join("");

    container.querySelectorAll(".week-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.currentWeek = Number(btn.dataset.week);
        saveState();
        renderAll();
      });
    });

    document.getElementById("btn-prev-week").disabled = state.currentWeek <= 1;
    document.getElementById("btn-next-week").disabled = state.currentWeek >= allWeeks.length;
  }

  function renderWeekBanner(weekSchedule) {
    const t = weekSchedule.topics;
    const badgeClass = weekSchedule.isEvenWeek ? "badge-exam" : "badge-practice";
    const container = document.getElementById("week-banner");
    container.innerHTML = `
      <div class="week-banner-top">
        <div>
          <div class="week-banner-title">
            <h2>${weekSchedule.week}. Hafta Sabit Çalışma Programı</h2>
            <span class="badge ${badgeClass}">${escapeHtml(weekSchedule.sundayLabel)}</span>
          </div>
          <p class="muted">Pazartesi–Pazar blok mantığı sabittir; yalnızca bu haftanın konu başlıkları uygulanır.</p>
        </div>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <button class="btn btn-secondary btn-sm" id="btn-jump-today" title="Bugünün bulunduğu haftaya git">Bugüne Git</button>
          <button class="btn btn-secondary btn-sm" id="btn-shift-missed" title="Bugünden önce yapmadığın kamp günlerini bugünden itibaren ileriye kaydır">Yapılmayanları Kaydır ↷</button>
          ${
            weekSchedule.isEvenWeek
              ? `<button class="btn btn-secondary btn-sm" id="btn-jump-exam">Deneme Analizini Aç</button>`
              : ""
          }
          <button class="btn btn-primary btn-sm" id="btn-edit-week-topics">Hafta Konularını Düzenle</button>
        </div>
      </div>
      <div class="topic-chips">
        <div class="topic-chip math">
          <div class="topic-chip-head">
            <div class="topic-chip-label">Matematik (Pzt • Sal • Çar • Cmt)</div>
            <a class="camp-link" href="${window.CAMP_RESOURCES.math.url}" target="_blank" rel="noopener noreferrer">▶ Kamp</a>
          </div>
          <div class="topic-chip-value">${escapeHtml(t.mathMon)}, ${escapeHtml(t.mathTue.replace("Matematik ", ""))}, ${escapeHtml(t.mathWed.replace("Matematik ", ""))}, ${escapeHtml(t.mathSat.replace("Matematik ", ""))}</div>
        </div>
        <div class="topic-chip physics">
          <div class="topic-chip-head">
            <div class="topic-chip-label">Fizik (Pzt • Cum)</div>
            <a class="camp-link" href="${window.CAMP_RESOURCES.physics.url}" target="_blank" rel="noopener noreferrer">▶ Kamp</a>
          </div>
          <div class="topic-chip-value">${escapeHtml(t.physMon)} / ${escapeHtml(t.physFri)}</div>
        </div>
        <div class="topic-chip chemistry">
          <div class="topic-chip-head">
            <div class="topic-chip-label">Kimya (Sal)</div>
            <a class="camp-link" href="${window.CAMP_RESOURCES.chemistry.url}" target="_blank" rel="noopener noreferrer">▶ Kamp</a>
          </div>
          <div class="topic-chip-value">${escapeHtml(t.chemTue)}</div>
        </div>
        <div class="topic-chip biology">
          <div class="topic-chip-head">
            <div class="topic-chip-label">Biyoloji (Per • Cmt)</div>
            <a class="camp-link" href="${window.CAMP_RESOURCES.biology.url}" target="_blank" rel="noopener noreferrer">▶ Kamp</a>
          </div>
          <div class="topic-chip-value">${escapeHtml(t.bioThu)} / ${escapeHtml(t.bioSat)}</div>
        </div>
      </div>
    `;

    document.getElementById("btn-edit-week-topics").addEventListener("click", () => {
      openTopicModal(weekSchedule.week);
    });

    document.getElementById("btn-jump-today").addEventListener("click", () => {
      jumpToTodayWeek();
    });

    document.getElementById("btn-shift-missed").addEventListener("click", () => {
      shiftUncompletedDays();
    });

    const jumpBtn = document.getElementById("btn-jump-exam");
    if (jumpBtn) {
      jumpBtn.addEventListener("click", () => switchTab("exams"));
    }
  }

  function findTodayWeekNumber(allWeeks) {
    const todayIso = getTodayKey();
    for (const wk of allWeeks) {
      if (wk.days.some((d) => d.isoDate === todayIso)) return wk.week;
    }
    return 1;
  }

  function jumpToTodayWeek() {
    const targetConfig = getTargetConfig(state.examTarget);
    const allWeeks = window.ScheduleEngine.generateAllWeeks(state.curriculum, targetConfig);
    state.currentWeek = findTodayWeekNumber(allWeeks);
    saveState();
    renderAll();
    showToast(`${state.currentWeek}. haftaya (bugün) geçildi.`);
  }

  async function shiftUncompletedDays() {
    const targetConfig = getTargetConfig(state.examTarget);
    const allWeeks = window.ScheduleEngine.generateAllWeeks(state.curriculum, targetConfig);
    const todayIso = getTodayKey();

    const tracks = [
      {
        name: "Matematik",
        slots: [
          { dayId: "mon", blockId: "b2", field: "mathMon" },
          { dayId: "tue", blockId: "b2", field: "mathTue" },
          { dayId: "wed", blockId: "b2", field: "mathWed" },
          { dayId: "sat", blockId: "b2", field: "mathSat" }
        ]
      },
      {
        name: "Fizik",
        slots: [
          { dayId: "mon", blockId: "b3", field: "physMon" },
          { dayId: "fri", blockId: "b2", field: "physFri" }
        ]
      },
      {
        name: "Kimya",
        slots: [{ dayId: "tue", blockId: "b3", field: "chemTue" }]
      },
      {
        name: "Biyoloji",
        slots: [
          { dayId: "thu", blockId: "b2", field: "bioThu" },
          { dayId: "sat", blockId: "b3", field: "bioSat" }
        ]
      }
    ];

    const plan = [];
    let totalMissed = 0;

    for (const track of tracks) {
      const missed = [];
      const future = [];

      for (const wk of allWeeks) {
        const currItem = state.curriculum[wk.week - 1];
        for (const s of track.slots) {
          const day = wk.days.find((d) => d.id === s.dayId);
          if (!day) continue;
          const label = currItem[s.field] || "";
          if (day.isoDate < todayIso) {
            if (String(label).startsWith("Kaydırıldı")) continue;
            const block = day.blocks.find((b) => b.id === s.blockId);
            const blockDone = block && block.tasks.some((t) => state.completedTasks[t.id]);
            if (!blockDone) {
              missed.push({ weekIdx: wk.week - 1, field: s.field, label });
            }
          } else {
            future.push({ weekIdx: wk.week - 1, field: s.field, label });
          }
        }
      }

      if (missed.length > 0 && future.length > 0) {
        totalMissed += missed.length;
        plan.push({ name: track.name, missed, future });
      }
    }

    if (totalMissed === 0) {
      showToast("Bugünden önce yapılmamış kamp günü bulunamadı!");
      return;
    }

    const summary = plan.map((p) => `${p.name}: ${p.missed.length} gün`).join(", ");
    if (
      !confirm(
        `Bugünden (${todayIso}) önce tamamlanmamış ${totalMissed} kamp günü bulundu (${summary}).\n\nBunlar bugünden itibaren sırayla ileriye kaydırılsın mı?\n(Mevcut verilerin önce otomatik yedeklenir.)`
      )
    ) {
      return;
    }

    if (window.PlannerDB) {
      await window.PlannerDB.createSnapshot(state, "Kaydırma Öncesi Otomatik Yedek");
    }

    for (const p of plan) {
      const shiftedQueue = [...p.missed.map((m) => m.label), ...p.future.map((f) => f.label)];
      for (const m of p.missed) {
        state.curriculum[m.weekIdx][m.field] = "Kaydırıldı →";
      }
      for (let i = 0; i < p.future.length; i++) {
        state.curriculum[p.future[i].weekIdx][p.future[i].field] = shiftedQueue[i];
      }
    }

    state.currentWeek = findTodayWeekNumber(allWeeks);
    saveState();
    renderAll();
    showToast(`${totalMissed} yapılmayan gün bugünden itibaren kaydırıldı!`);
  }

  function renderDaysGrid(weekSchedule) {
    const container = document.getElementById("days-grid");
    container.innerHTML = weekSchedule.days
      .map((day) => {
        const dayTasks = day.blocks.flatMap((b) => b.tasks);
        const doneCount = dayTasks.filter((t) => state.completedTasks[t.id]).length;
        const allDone = dayTasks.length > 0 && doneCount === dayTasks.length;
        const noteKey = `w${weekSchedule.week}_${day.id}`;
        const noteVal = state.dayNotes[noteKey] || "";

        const blocksHtml = day.blocks
          .map((block) => {
            if (block.isClosed) {
              return `
                <div class="block-card closed subj-rest">
                  <div class="block-header">
                    <div class="block-title-group">
                      <span class="block-tag">${escapeHtml(block.label)}</span>
                      <span class="block-subject">${escapeHtml(block.subject)}</span>
                    </div>
                  </div>
                  <div class="block-topic">${escapeHtml(block.topic)}</div>
                </div>
              `;
            }

            const tasksHtml = block.tasks
              .map((task) => {
                const checked = !!state.completedTasks[task.id];
                return `
                  <li>
                    <label class="task-item ${checked ? "checked" : ""}">
                      <input type="checkbox" data-task-id="${task.id}" ${checked ? "checked" : ""} />
                      <span>${escapeHtml(task.text)}</span>
                    </label>
                  </li>
                `;
              })
              .join("");

            return `
              <div class="block-card subj-${block.subjectKey}">
                <div class="block-header">
                  <div class="block-title-group">
                    <span class="block-tag">${escapeHtml(block.label)}</span>
                    <span class="block-subject">${escapeHtml(block.subject)}</span>
                  </div>
                  ${
                    block.campUrl
                      ? `<a class="camp-link" href="${block.campUrl}" target="_blank" rel="noopener noreferrer">▶ Kamp Videosu</a>`
                      : ""
                  }
                  ${
                    block.sportsDayId
                      ? `<button type="button" class="sport-jump-link" data-jump-sport-day="${block.sportsDayId}">Spor Takibini Aç →</button>`
                      : ""
                  }
                </div>
                <div class="block-topic">${escapeHtml(block.topic)}</div>
                ${block.ruleNote ? `<div class="rule-alert">Kural: ${escapeHtml(block.ruleNote)}</div>` : ""}
                <ul class="task-list">${tasksHtml}</ul>
              </div>
            `;
          })
          .join("");

        const extraDayClass = [
          allDone ? "day-completed" : "",
          day.id === "sun" ? "day-sunday" : "",
          day.isToday ? "day-today" : "",
          day.isMsuDay || day.isTytDay ? "day-exam" : ""
        ]
          .filter(Boolean)
          .join(" ");

        return `
          <article class="day-card ${extraDayClass}">
            <div class="day-header">
              <div>
                <div class="day-title-row">
                  <span class="day-name">${escapeHtml(day.name)}</span>
                  <span class="day-date-chip">${escapeHtml(day.dateLabel)}</span>
                  ${day.isToday ? `<span class="badge badge-today">Bugün</span>` : ""}
                  ${day.isMsuDay ? `<span class="badge badge-exam">2027 MSÜ SINAVI</span>` : ""}
                  ${day.isTytDay ? `<span class="badge badge-exam">2027 TYT SINAVI</span>` : ""}
                  ${day.isInternship ? `<span class="badge badge-staj">Staj</span>` : ""}
                </div>
                <div class="day-subtitle">${escapeHtml(day.subtitle)}</div>
              </div>
              <div style="display:flex; align-items:center; gap:6px;">
                <span class="day-progress-pill ${allDone ? "done" : ""}">${doneCount}/${dayTasks.length}</span>
                <button class="btn btn-ghost btn-sm btn-toggle-day" data-day-id="${day.id}" title="Tüm gün görevlerini işaretle / kaldır">
                  ${allDone ? "Geri Al" : "Tamamla"}
                </button>
              </div>
            </div>
            ${blocksHtml}
            <div class="day-note-wrap">
              <textarea
                class="day-note-input"
                data-note-key="${noteKey}"
                placeholder="Günlük not, yanlış soru analizi veya eksik başlıklar..."
              >${escapeHtml(noteVal)}</textarea>
            </div>
          </article>
        `;
      })
      .join("");

    // Görev checkbox olayları
    container.querySelectorAll('input[type="checkbox"][data-task-id]').forEach((cb) => {
      cb.addEventListener("change", () => {
        const id = cb.dataset.taskId;
        if (cb.checked) {
          state.completedTasks[id] = true;
        } else {
          delete state.completedTasks[id];
        }
        saveState();
        renderAll();
      });
    });

    // Günlük toplu tamamla butonu
    container.querySelectorAll(".btn-toggle-day").forEach((btn) => {
      btn.addEventListener("click", () => {
        const dayObj = weekSchedule.days.find((d) => d.id === btn.dataset.dayId);
        if (!dayObj) return;
        const tasks = dayObj.blocks.flatMap((b) => b.tasks);
        const allDone = tasks.every((t) => state.completedTasks[t.id]);
        for (const t of tasks) {
          if (allDone) {
            delete state.completedTasks[t.id];
          } else {
            state.completedTasks[t.id] = true;
          }
        }
        saveState();
        renderAll();
      });
    });

    // Spor bloğundan doğrudan Spor sekmesine geçiş
    container.querySelectorAll(".sport-jump-link").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.sportsDay = btn.dataset.jumpSportDay;
        saveState();
        switchTab("sports");
        renderAll();
      });
    });

    // Günlük notlar
    container.querySelectorAll(".day-note-input").forEach((ta) => {
      ta.addEventListener("input", () => {
        state.dayNotes[ta.dataset.noteKey] = ta.value;
        saveState();
      });
    });
  }

  function renderCurriculumTab(allWeeks) {
    // Kamp Gün Sayısı Ayarları & YouTube Linkleri
    const campConfigEl = document.getElementById("camp-config-grid");
    const campKeys = [
      { key: "math", name: "Matematik Kampı" },
      { key: "physics", name: "Fizik Kampı" },
      { key: "chemistry", name: "Kimya Kampı" },
      { key: "biology", name: "Biyoloji Kampı" }
    ];
    campConfigEl.innerHTML = campKeys
      .map((c) => {
        const res = window.CAMP_RESOURCES[c.key];
        const startVal = state.campStartDays?.[c.key] ?? 1;
        return `
          <div class="camp-config-item">
            <div class="camp-config-row">
              <strong>${c.name}</strong>
              <a class="camp-link" href="${res.url}" target="_blank" rel="noopener noreferrer">▶ YouTube</a>
            </div>
            <div class="camp-config-row">
              <span class="muted">Başlangıç Günü:</span>
              <input type="number" min="1" max="200" class="camp-days-input" id="camp-days-${c.key}" value="${startVal}" />
            </div>
          </div>
        `;
      })
      .join("");

    // Matematik Sabit Kural Tablosu
    const ruleTbody = document.querySelector("#math-rule-table tbody");
    ruleTbody.innerHTML = window.MATH_FIXED_RULE_TABLE.map(
      (row) => `
        <tr>
          <td><strong>${escapeHtml(row.day)}</strong></td>
          <td>${escapeHtml(row.stage)}</td>
          <td>
            ${
              !row.hasMath
                ? `<span class="badge badge-staj">Matematik Yok</span>`
                : row.newTopicAllowed
                  ? `<span class="badge badge-ok">Evet (Sadece 1. Gün)</span>`
                  : `<span class="badge badge-rule">Hayır — Kesinlikle Yasak</span>`
            }
          </td>
        </tr>
      `
    ).join("");

    // 16 Haftalık Kamp Planı Tablosu
    const currTbody = document.querySelector("#curriculum-table tbody");
    currTbody.innerHTML = allWeeks
      .map((wk) => {
        const tasks = window.ScheduleEngine.getWeekTasks(wk);
        const done = tasks.filter((t) => state.completedTasks[t.id]).length;
        const pct = tasks.length ? Math.round((done / tasks.length) * 100) : 0;
        const c = wk.topics;
        return `
          <tr>
            <td>
              <button class="btn btn-secondary btn-sm btn-goto-week" data-week="${wk.week}">
                ${wk.week}. Hafta
              </button>
            </td>
            <td>
              <span class="badge ${wk.isEvenWeek ? "badge-exam" : "badge-practice"}">
                ${wk.isEvenWeek ? "Genel Deneme" : "Konu & Pratik"}
              </span>
            </td>
            <td>${escapeHtml(c.mathMon)} • ${escapeHtml(c.mathTue.replace("Matematik ", ""))} • ${escapeHtml(c.mathWed.replace("Matematik ", ""))} • ${escapeHtml(c.mathSat.replace("Matematik ", ""))}</td>
            <td>${escapeHtml(c.physMon)} • ${escapeHtml(c.physFri.replace("Fizik ", ""))}</td>
            <td>${escapeHtml(c.chemTue)}</td>
            <td>${escapeHtml(c.bioThu)} • ${escapeHtml(c.bioSat.replace("Biyoloji ", ""))}</td>
            <td><strong>%${pct}</strong></td>
          </tr>
        `;
      })
      .join("");

    currTbody.querySelectorAll(".btn-goto-week").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.currentWeek = Number(btn.dataset.week);
        saveState();
        switchTab("weekly");
        renderAll();
      });
    });
  }

  function getEvenWeeks(totalWeeks) {
    const list = [];
    for (let w = 2; w <= totalWeeks; w += 2) list.push(w);
    return list;
  }

  function renderExamChart(totalWeeks) {
    const container = document.getElementById("exam-chart-container");
    const evenWeeks = getEvenWeeks(totalWeeks);
    const points = evenWeeks.map((w) => ({
      week: w,
      net: getExamTotalNet(state.exams[w])
    }));

    const filled = points.filter((p) => p.net !== null);
    if (filled.length === 0) {
      container.innerHTML = `<p class="muted">Çift haftalardaki (2, 4, 6, ..., 16. hafta) TYT/MSÜ deneme sonuçlarınızı aşağıdan girdikçe net gelişim grafiğiniz burada otomatik oluşacaktır.</p>`;
      return;
    }

    const width = 760;
    const height = 210;
    const padL = 44;
    const padR = 24;
    const padT = 22;
    const padB = 34;
    const maxNet = 120;

    const xForIndex = (idx) => padL + (idx / (evenWeeks.length - 1)) * (width - padL - padR);
    const yForNet = (net) => padT + (1 - Math.max(0, Math.min(maxNet, net)) / maxNet) * (height - padT - padB);

    const gridLines = [0, 30, 60, 90, 120]
      .map((val) => {
        const y = yForNet(val);
        return `
          <line x1="${padL}" y1="${y}" x2="${width - padR}" y2="${y}" stroke="var(--border)" stroke-dasharray="3 3" />
          <text x="${padL - 8}" y="${y + 4}" text-anchor="end" font-size="11" fill="var(--muted)">${val}</text>
        `;
      })
      .join("");

    const pathCoords = points
      .map((p, idx) => (p.net !== null ? { x: xForIndex(idx), y: yForNet(p.net), ...p } : null))
      .filter(Boolean);

    const polyline = pathCoords.map((p) => `${p.x},${p.y}`).join(" ");

    const circles = pathCoords
      .map(
        (p) => `
          <circle cx="${p.x}" cy="${p.y}" r="5" fill="var(--primary)" stroke="var(--surface)" stroke-width="2" />
          <text x="${p.x}" y="${p.y - 10}" text-anchor="middle" font-size="11" font-weight="700" fill="var(--text)">${p.net}</text>
        `
      )
      .join("");

    const xLabels = evenWeeks
      .map(
        (w, idx) =>
          `<text x="${xForIndex(idx)}" y="${height - 10}" text-anchor="middle" font-size="11" fill="var(--muted)">H${w}</text>`
      )
      .join("");

    container.innerHTML = `
      <svg viewBox="0 0 ${width} ${height}" style="width:100%; max-width:860px; height:auto;">
        ${gridLines}
        ${pathCoords.length > 1 ? `<polyline fill="none" stroke="var(--primary)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" points="${polyline}" />` : ""}
        ${circles}
        ${xLabels}
      </svg>
    `;
  }

  function renderBranchExams() {
    const listEl = document.getElementById("branch-exams-list");
    if (!listEl) return;
    if (!Array.isArray(state.branchExams)) state.branchExams = [];

    if (state.branchExams.length === 0) {
      listEl.innerHTML = `<p class="muted">Henüz branş denemesi eklenmedi. Yukarıdaki formdan Türkçe, Matematik, Fen veya Sosyal branş denemelerinizi kaydedebilirsiniz.</p>`;
      return;
    }

    listEl.innerHTML = state.branchExams
      .map((item) => {
        const net = window.ScheduleEngine.computeNet(item.correct, item.wrong);
        return `
          <div class="branch-row">
            <div class="branch-row-main">
              <strong>${escapeHtml(item.subject)}</strong>
              <span class="branch-net-pill">${net} Net</span>
              <span class="muted">${item.correct}D / ${item.wrong}Y</span>
              <span class="day-date-chip">${escapeHtml(item.date)}</span>
              ${item.note ? `<span class="muted">• ${escapeHtml(item.note)}</span>` : ""}
            </div>
            <button type="button" class="btn btn-ghost btn-sm btn-del-branch" data-branch-id="${escapeHtml(item.id)}">Sil</button>
          </div>
        `;
      })
      .join("");

    listEl.querySelectorAll(".btn-del-branch").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.branchId;
        state.branchExams = state.branchExams.filter((x) => x.id !== id);
        saveState();
        renderBranchExams();
        showToast("Branş denemesi silindi.");
      });
    });
  }

  function renderExamsTab(totalWeeks) {
    renderBranchExams();
    renderExamChart(totalWeeks);
    const container = document.getElementById("exams-grid");
    const evenWeeks = getEvenWeeks(totalWeeks);

    container.innerHTML = evenWeeks
      .map((w) => {
        const rec = getExamRecord(w);
        const totalNet = getExamTotalNet(rec);

        const subjectRows = EXAM_SUBJECTS.map((s) => {
          const row = rec[s.key] || { c: "", w: "" };
          const hasVal = row.c !== "" || row.w !== "";
          const net = hasVal ? window.ScheduleEngine.computeNet(row.c, row.w) : "—";
          return `
            <div>${s.label} <span class="muted">(${s.max})</span></div>
            <input type="number" min="0" max="${s.max}" class="exam-num-input" data-week="${w}" data-subj="${s.key}" data-part="c" value="${escapeHtml(row.c)}" placeholder="D" />
            <input type="number" min="0" max="${s.max}" class="exam-num-input" data-week="${w}" data-subj="${s.key}" data-part="w" value="${escapeHtml(row.w)}" placeholder="Y" />
            <div class="exam-net-cell">${net}</div>
          `;
        }).join("");

        return `
          <article class="exam-card">
            <div class="exam-card-header">
              <div>
                <h3>${w}. Hafta — Genel TYT / MSÜ Denemesi</h3>
                <span class="muted">Pazar Çift Hafta Döngüsü</span>
              </div>
              <div class="exam-total-net">${totalNet !== null ? `${totalNet} Net` : "—"}</div>
            </div>
            <div class="exam-subjects">
              <div class="exam-subjects-head">Ders</div>
              <div class="exam-subjects-head" style="text-align:center">Doğru</div>
              <div class="exam-subjects-head" style="text-align:center">Yanlış</div>
              <div class="exam-subjects-head" style="text-align:right">Net</div>
              ${subjectRows}
            </div>
            <div class="exam-notes-grid">
              <label>
                Eksik Konu Tespiti (Yanlış &amp; Boş Analizi)
                <textarea class="day-note-input exam-note-input" data-week="${w}" data-field="missingTopics" placeholder="Örn: Mutlak değer eşitsizlikleri, optik aynalar...">${escapeHtml(rec.missingTopics)}</textarea>
              </label>
              <label>
                Sonraki Haftanın Çalışma Öncelikleri
                <textarea class="day-note-input exam-note-input" data-week="${w}" data-field="nextPriorities" placeholder="Örn: Problem pratiğine +10 soru, fizik formül tekrarı...">${escapeHtml(rec.nextPriorities)}</textarea>
              </label>
            </div>
          </article>
        `;
      })
      .join("");

    container.querySelectorAll(".exam-num-input").forEach((input) => {
      input.addEventListener("change", () => {
        const w = Number(input.dataset.week);
        const subj = input.dataset.subj;
        const part = input.dataset.part;
        const rec = getExamRecord(w);
        rec[subj][part] = input.value === "" ? "" : Math.max(0, Number(input.value));
        saveState();
        renderAll();
      });
    });

    container.querySelectorAll(".exam-note-input").forEach((ta) => {
      ta.addEventListener("input", () => {
        const w = Number(ta.dataset.week);
        const field = ta.dataset.field;
        const rec = getExamRecord(w);
        rec[field] = ta.value;
        saveState();
      });
    });
  }

  /* =========================================================
     SPOR & FİZİKİ HAZIRLIK MODÜLÜ
     ========================================================= */
  let restTimer = {
    totalSeconds: 60,
    remainingSeconds: 60,
    running: false,
    intervalId: null
  };

  function playTimerBeep() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.18, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.45);
    } catch {
      // Ses çalınamazsa sessizce devam et
    }
  }

  function formatTimer(sec) {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
  }

  function updateTimerUI() {
    const display = document.getElementById("rest-timer-display");
    const bar = document.getElementById("rest-timer-bar");
    const toggleBtn = document.getElementById("btn-timer-toggle");
    if (!display || !bar || !toggleBtn) return;

    display.textContent = formatTimer(restTimer.remainingSeconds);
    display.classList.toggle("finished", restTimer.remainingSeconds === 0);
    const pct = restTimer.totalSeconds > 0 ? (restTimer.remainingSeconds / restTimer.totalSeconds) * 100 : 0;
    bar.style.width = `${pct}%`;

    if (restTimer.running) {
      toggleBtn.disabled = false;
      toggleBtn.textContent = "Duraklat";
    } else if (restTimer.remainingSeconds > 0 && restTimer.remainingSeconds < restTimer.totalSeconds) {
      toggleBtn.disabled = false;
      toggleBtn.textContent = "Devam Et";
    } else {
      toggleBtn.disabled = true;
      toggleBtn.textContent = "Duraklat";
    }
  }

  function stopTimerInterval() {
    if (restTimer.intervalId) {
      clearInterval(restTimer.intervalId);
      restTimer.intervalId = null;
    }
    restTimer.running = false;
  }

  function startRestTimer(seconds) {
    stopTimerInterval();
    restTimer.totalSeconds = seconds;
    restTimer.remainingSeconds = seconds;
    restTimer.running = true;
    updateTimerUI();

    restTimer.intervalId = setInterval(() => {
      restTimer.remainingSeconds--;
      if (restTimer.remainingSeconds <= 0) {
        restTimer.remainingSeconds = 0;
        stopTimerInterval();
        updateTimerUI();
        playTimerBeep();
        showToast(`${restTimer.totalSeconds} sn dinlenme süresi doldu! Yeni sete geçebilirsin.`);
      } else {
        updateTimerUI();
      }
    }, 1000);
  }

  function toggleRestTimer() {
    if (restTimer.running) {
      stopTimerInterval();
      updateTimerUI();
    } else if (restTimer.remainingSeconds > 0) {
      restTimer.running = true;
      updateTimerUI();
      restTimer.intervalId = setInterval(() => {
        restTimer.remainingSeconds--;
        if (restTimer.remainingSeconds <= 0) {
          restTimer.remainingSeconds = 0;
          stopTimerInterval();
          updateTimerUI();
          playTimerBeep();
          showToast(`${restTimer.totalSeconds} sn dinlenme süresi doldu!`);
        } else {
          updateTimerUI();
        }
      }, 1000);
    }
  }

  function resetRestTimer() {
    stopTimerInterval();
    restTimer.remainingSeconds = restTimer.totalSeconds;
    updateTimerUI();
  }

  function getSportsKey(weekNum, dayId) {
    return `w${weekNum}_${dayId}`;
  }

  function normalizeSetItem(item) {
    if (item && typeof item === "object") {
      return {
        reps: item.reps === undefined || item.reps === null ? "" : String(item.reps),
        kg: item.kg === undefined || item.kg === null ? "" : String(item.kg)
      };
    }
    return { reps: item === undefined || item === null ? "" : String(item), kg: "" };
  }

  function getSportsRecord(weekNum, dayId) {
    if (!state.sports) state.sports = {};
    const key = getSportsKey(weekNum, dayId);
    if (!state.sports[key]) {
      state.sports[key] = {
        pushups: [{ reps: "", kg: "" }, { reps: "", kg: "" }, { reps: "", kg: "" }],
        situps: [{ reps: "", kg: "" }, { reps: "", kg: "" }, { reps: "", kg: "" }],
        weighted: [],
        legs: {}
      };
    }
    const rec = state.sports[key];
    if (!Array.isArray(rec.pushups) || rec.pushups.length === 0) {
      rec.pushups = [{ reps: "", kg: "" }, { reps: "", kg: "" }, { reps: "", kg: "" }];
    } else {
      rec.pushups = rec.pushups.map(normalizeSetItem);
    }
    if (!Array.isArray(rec.situps) || rec.situps.length === 0) {
      rec.situps = [{ reps: "", kg: "" }, { reps: "", kg: "" }, { reps: "", kg: "" }];
    } else {
      rec.situps = rec.situps.map(normalizeSetItem);
    }
    if (!Array.isArray(rec.weighted)) rec.weighted = [];
    rec.weighted = rec.weighted.map((ex) => ({
      id: ex.id || `wex_${Math.random().toString(36).slice(2, 8)}`,
      name: ex.name || "Ağırlık Hareketi",
      sets: Array.isArray(ex.sets) && ex.sets.length ? ex.sets.map(normalizeSetItem) : [{ reps: "", kg: "" }, { reps: "", kg: "" }, { reps: "", kg: "" }]
    }));
    if (!rec.legs) rec.legs = {};
    return rec;
  }

  function sumReps(arr) {
    return arr.reduce((acc, item) => {
      const s = normalizeSetItem(item);
      const n = Number(s.reps);
      return acc + (Number.isFinite(n) && n > 0 ? n : 0);
    }, 0);
  }

  function sumWeightedVolume(arr) {
    const total = arr.reduce((acc, item) => {
      const s = normalizeSetItem(item);
      const r = Number(s.reps);
      const k = Number(s.kg);
      if (Number.isFinite(r) && r > 0 && Number.isFinite(k) && k > 0) {
        return acc + r * k;
      }
      return acc;
    }, 0);
    return Math.round(total * 10) / 10;
  }

  function renderSportsTab() {
    const weekNum = state.currentWeek;
    const validDayIds = window.SPORTS_DAYS.map((d) => d.id);
    if (!validDayIds.includes(state.sportsDay)) {
      state.sportsDay = validDayIds[0];
    }
    const dayId = state.sportsDay;
    const rec = getSportsRecord(weekNum, dayId);

    // Hafta dropdown
    const totalWeeks = getTargetConfig(state.examTarget).totalWeeks;
    const weekSelect = document.getElementById("sports-week-select");
    weekSelect.innerHTML = Array.from({ length: totalWeeks }, (_, i) => {
      const w = i + 1;
      return `<option value="${w}" ${w === weekNum ? "selected" : ""}>${w}. Hafta</option>`;
    }).join("");

    // Gün butonları (Çarşamba ve Pazar hariç)
    const dayPills = document.getElementById("sports-day-pills");
    dayPills.innerHTML = window.SPORTS_DAYS.map(
      (d) => `<button class="day-pill ${d.id === dayId ? "active" : ""}" data-sports-day="${d.id}">${d.name}</button>`
    ).join("");

    dayPills.querySelectorAll(".day-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.sportsDay = btn.dataset.sportsDay;
        saveState();
        renderSportsTab();
      });
    });

    // A) Şınav & Mekik Kartları (Kilolu Set Destekli)
    const repConfigs = [
      { key: "pushups", title: "Şınav", totalLabel: "Günün Toplam Şınavı" },
      { key: "situps", title: "Mekik", totalLabel: "Günün Toplam Mekiği" }
    ];

    const repsGrid = document.getElementById("sports-reps-grid");
    repsGrid.innerHTML = repConfigs
      .map((cfg) => {
        const sets = rec[cfg.key];
        const total = sumReps(sets);
        const volume = sumWeightedVolume(sets);
        const setsHtml = sets
          .map(
            (setObj, idx) => `
              <div class="set-box ${Number(setObj.kg) > 0 ? "set-weighted" : ""}">
                <div class="set-box-top">
                  <span>Set ${idx + 1}</span>
                  ${
                    sets.length > 1
                      ? `<button type="button" class="set-remove-btn" data-rep-key="${cfg.key}" data-set-idx="${idx}" title="Seti sil">✕</button>`
                      : ""
                  }
                </div>
                <div class="set-dual-inputs">
                  <div class="set-field-mini">
                    <span class="mini-lbl">Tekrar</span>
                    <input
                      type="number"
                      min="0"
                      max="999"
                      class="set-input"
                      data-rep-key="${cfg.key}"
                      data-set-idx="${idx}"
                      data-set-part="reps"
                      value="${escapeHtml(setObj.reps)}"
                      placeholder="0"
                    />
                  </div>
                  <div class="set-field-mini">
                    <span class="mini-lbl">+kg</span>
                    <input
                      type="number"
                      min="0"
                      max="500"
                      step="0.5"
                      class="set-input set-kg-input"
                      data-rep-key="${cfg.key}"
                      data-set-idx="${idx}"
                      data-set-part="kg"
                      value="${escapeHtml(setObj.kg)}"
                      placeholder="0"
                    />
                  </div>
                </div>
              </div>
            `
          )
          .join("");

        return `
          <article class="rep-card">
            <div class="rep-card-header">
              <div>
                <h3>${cfg.title}</h3>
                <span class="muted">Tekrar + opsiyonel ağırlık (+kg) girin</span>
              </div>
              <div class="rep-total-badge">
                <span class="rep-total-label">${cfg.totalLabel}</span>
                <span class="rep-total-value" id="total-${cfg.key}">${total}</span>
                <span class="rep-volume-sub" id="vol-${cfg.key}">${volume > 0 ? `Kilolu hacim: ${volume} kg` : "Vücut ağırlığı"}</span>
              </div>
            </div>
            <div class="sets-list">${setsHtml}</div>
            <div class="rep-card-footer">
              <span class="muted">${sets.length} set aktif</span>
              <button type="button" class="btn btn-secondary btn-sm btn-add-set" data-rep-key="${cfg.key}">+ Set Ekle</button>
            </div>
          </article>
        `;
      })
      .join("");

    // Tekrar & kg input olayları (odak kaybetmeden anlık toplam ve hacim güncelleme)
    repsGrid.querySelectorAll(".set-input").forEach((input) => {
      input.addEventListener("input", () => {
        const key = input.dataset.repKey;
        const idx = Number(input.dataset.setIdx);
        const part = input.dataset.setPart;
        const val = input.value === "" ? "" : String(Math.max(0, Number(input.value)));
        rec[key][idx][part] = val;
        if (part === "kg") {
          const box = input.closest(".set-box");
          if (box) box.classList.toggle("set-weighted", Number(val) > 0);
        }
        saveState();
        const totalEl = document.getElementById(`total-${key}`);
        if (totalEl) totalEl.textContent = String(sumReps(rec[key]));
        const volEl = document.getElementById(`vol-${key}`);
        if (volEl) {
          const v = sumWeightedVolume(rec[key]);
          volEl.textContent = v > 0 ? `Kilolu hacim: ${v} kg` : "Vücut ağırlığı";
        }
      });
    });

    // + Set Ekle
    repsGrid.querySelectorAll(".btn-add-set").forEach((btn) => {
      btn.addEventListener("click", () => {
        const key = btn.dataset.repKey;
        const last = rec[key][rec[key].length - 1];
        rec[key].push({ reps: "", kg: last ? last.kg : "" });
        saveState();
        renderSportsTab();
      });
    });

    // Set Sil
    repsGrid.querySelectorAll(".set-remove-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const key = btn.dataset.repKey;
        const idx = Number(btn.dataset.setIdx);
        if (rec[key].length > 1) {
          rec[key].splice(idx, 1);
          saveState();
          renderSportsTab();
        }
      });
    });

    // B) Ekstra Kilolu Hareketler (Ağırlık Setleri)
    const weightedCard = document.getElementById("sports-weighted-card");
    weightedCard.innerHTML = `
      <div class="card-header">
        <div>
          <h2>Kilolu Setler (Ağırlık Antrenmanı)</h2>
          <p class="muted">Barfiks (+kg), Dips (+kg), Dumbbell Curl, Omuz Press vb. ağırlıklı hareketlerini ekle</p>
        </div>
      </div>
      <form id="weighted-add-form" class="weighted-add-form">
        <input type="text" id="weighted-ex-name" class="leg-track-input" placeholder="Hareket adı (Örn: Kilolu Barfiks, Dips, Dumbbell Squat)" required />
        <input type="number" id="weighted-ex-kg" class="exam-num-input" min="0" max="500" step="0.5" placeholder="Başlangıç kg" />
        <button type="submit" class="btn btn-primary btn-sm">+ Hareket Ekle</button>
      </form>
      <div class="weighted-ex-list">
        ${
          rec.weighted.length === 0
            ? `<p class="muted">Bu gün için ekstra kilolu hareket eklenmedi.</p>`
            : rec.weighted
                .map((ex) => {
                  const exReps = sumReps(ex.sets);
                  const exVol = sumWeightedVolume(ex.sets);
                  return `
                    <div class="weighted-ex-card">
                      <div class="weighted-ex-head">
                        <div>
                          <strong>${escapeHtml(ex.name)}</strong>
                          <span class="muted" id="wex-stat-${ex.id}"> • ${exReps} tekrar • ${exVol} kg hacim</span>
                        </div>
                        <div style="display:flex; gap:6px;">
                          <button type="button" class="btn btn-secondary btn-sm btn-wex-add-set" data-wex-id="${ex.id}">+ Set</button>
                          <button type="button" class="btn btn-ghost btn-sm btn-wex-del" data-wex-id="${ex.id}">Sil</button>
                        </div>
                      </div>
                      <div class="sets-list">
                        ${ex.sets
                          .map(
                            (s, idx) => `
                              <div class="set-box ${Number(s.kg) > 0 ? "set-weighted" : ""}">
                                <div class="set-box-top">
                                  <span>Set ${idx + 1}</span>
                                  ${
                                    ex.sets.length > 1
                                      ? `<button type="button" class="set-remove-btn btn-wex-rm-set" data-wex-id="${ex.id}" data-set-idx="${idx}">✕</button>`
                                      : ""
                                  }
                                </div>
                                <div class="set-dual-inputs">
                                  <div class="set-field-mini">
                                    <span class="mini-lbl">Tekrar</span>
                                    <input type="number" min="0" max="999" class="set-input wex-input" data-wex-id="${ex.id}" data-set-idx="${idx}" data-set-part="reps" value="${escapeHtml(s.reps)}" placeholder="0" />
                                  </div>
                                  <div class="set-field-mini">
                                    <span class="mini-lbl">kg</span>
                                    <input type="number" min="0" max="500" step="0.5" class="set-input set-kg-input wex-input" data-wex-id="${ex.id}" data-set-idx="${idx}" data-set-part="kg" value="${escapeHtml(s.kg)}" placeholder="0" />
                                  </div>
                                </div>
                              </div>
                            `
                          )
                          .join("")}
                      </div>
                    </div>
                  `;
                })
                .join("")
        }
      </div>
    `;

    weightedCard.querySelector("#weighted-add-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const nameInput = weightedCard.querySelector("#weighted-ex-name");
      const kgInput = weightedCard.querySelector("#weighted-ex-kg");
      const name = nameInput.value.trim();
      if (!name) return;
      const defaultKg = kgInput.value === "" ? "" : String(Math.max(0, Number(kgInput.value)));
      rec.weighted.push({
        id: `wex_${Date.now()}`,
        name,
        sets: [
          { reps: "", kg: defaultKg },
          { reps: "", kg: defaultKg },
          { reps: "", kg: defaultKg }
        ]
      });
      saveState();
      renderSportsTab();
      showToast(`${name} eklendi.`);
    });

    weightedCard.querySelectorAll(".wex-input").forEach((input) => {
      input.addEventListener("input", () => {
        const ex = rec.weighted.find((x) => x.id === input.dataset.wexId);
        if (!ex) return;
        const idx = Number(input.dataset.setIdx);
        const part = input.dataset.setPart;
        const val = input.value === "" ? "" : String(Math.max(0, Number(input.value)));
        ex.sets[idx][part] = val;
        if (part === "kg") {
          const box = input.closest(".set-box");
          if (box) box.classList.toggle("set-weighted", Number(val) > 0);
        }
        saveState();
        const statEl = document.getElementById(`wex-stat-${ex.id}`);
        if (statEl) statEl.textContent = ` • ${sumReps(ex.sets)} tekrar • ${sumWeightedVolume(ex.sets)} kg hacim`;
      });
    });

    weightedCard.querySelectorAll(".btn-wex-add-set").forEach((btn) => {
      btn.addEventListener("click", () => {
        const ex = rec.weighted.find((x) => x.id === btn.dataset.wexId);
        if (!ex) return;
        const last = ex.sets[ex.sets.length - 1];
        ex.sets.push({ reps: "", kg: last ? last.kg : "" });
        saveState();
        renderSportsTab();
      });
    });

    weightedCard.querySelectorAll(".btn-wex-rm-set").forEach((btn) => {
      btn.addEventListener("click", () => {
        const ex = rec.weighted.find((x) => x.id === btn.dataset.wexId);
        if (!ex || ex.sets.length <= 1) return;
        ex.sets.splice(Number(btn.dataset.setIdx), 1);
        saveState();
        renderSportsTab();
      });
    });

    weightedCard.querySelectorAll(".btn-wex-del").forEach((btn) => {
      btn.addEventListener("click", () => {
        rec.weighted = rec.weighted.filter((x) => x.id !== btn.dataset.wexId);
        saveState();
        renderSportsTab();
        showToast("Hareket silindi.");
      });
    });

    // C) Koşu Öncesi Bacak Güçlendirme Programı (Perşembe & Cuma staj günlerinde kapalı)
    const activeDayObj = window.SPORTS_DAYS.find((d) => d.id === dayId);
    const isQuickDay = activeDayObj && activeDayObj.mode === "quick";
    const legsCard = document.getElementById("sports-legs-card");

    if (isQuickDay) {
      legsCard.innerHTML = `
        <div class="card-header" style="margin-bottom:0;">
          <div>
            <h2>Koşu Öncesi Bacak Güçlendirme — Staj Günü Kapalı</h2>
            <p class="muted">Perşembe ve Cuma staj yoğunluğu nedeniyle bacak ve koşu dinlenmede. Bugün sadece 5–10 dk hızlı Şınav + Mekik yeterli.</p>
          </div>
          <span class="badge badge-staj">Staj • Hızlı Mod</span>
        </div>
      `;
    } else {
      const legsDoneCount = window.LEG_STRENGTH_EXERCISES.filter((ex) => rec.legs[ex.id]?.done).length;
      legsCard.innerHTML = `
        <div class="card-header">
          <div>
            <h2>Koşu Öncesi Bacak Güçlendirme Programı</h2>
            <p class="muted">Hazır 5 egzersiz listesi — set/tekrar ve varsa ağırlık (+kg) kaydedin</p>
          </div>
          <span class="badge ${legsDoneCount === window.LEG_STRENGTH_EXERCISES.length ? "badge-ok" : "badge-practice"}">
            ${legsDoneCount} / ${window.LEG_STRENGTH_EXERCISES.length} Tamamlandı
          </span>
        </div>
        <div class="leg-list">
          ${window.LEG_STRENGTH_EXERCISES.map((ex, i) => {
            const item = rec.legs[ex.id] || { done: false, log: "", kg: "" };
            return `
              <div class="leg-row ${item.done ? "done" : ""}">
                <label class="leg-check-label">
                  <input type="checkbox" class="leg-checkbox" data-leg-id="${ex.id}" ${item.done ? "checked" : ""} />
                  <span class="leg-name">${i + 1}. ${escapeHtml(ex.name)}</span>
                </label>
                <div class="leg-target">Hedef: ${escapeHtml(ex.target)}</div>
                <div class="leg-inputs-group">
                  <input
                    type="text"
                    class="leg-track-input"
                    data-leg-id="${ex.id}"
                    data-leg-field="log"
                    value="${escapeHtml(item.log || "")}"
                    placeholder="${escapeHtml(ex.placeholder)}"
                  />
                  <input
                    type="number"
                    min="0"
                    max="300"
                    step="0.5"
                    class="leg-kg-input"
                    data-leg-id="${ex.id}"
                    data-leg-field="kg"
                    value="${escapeHtml(item.kg || "")}"
                    placeholder="+kg"
                  />
                </div>
              </div>
            `;
          }).join("")}
        </div>
      `;

      legsCard.querySelectorAll(".leg-checkbox").forEach((cb) => {
        cb.addEventListener("change", () => {
          const id = cb.dataset.legId;
          if (!rec.legs[id]) rec.legs[id] = { done: false, log: "", kg: "" };
          rec.legs[id].done = cb.checked;
          saveState();
          renderSportsTab();
        });
      });

      legsCard.querySelectorAll(".leg-track-input, .leg-kg-input").forEach((input) => {
        input.addEventListener("input", () => {
          const id = input.dataset.legId;
          const field = input.dataset.legField || "log";
          if (!rec.legs[id]) rec.legs[id] = { done: false, log: "", kg: "" };
          rec.legs[id][field] = input.value;
          saveState();
        });
      });
    }

    updateTimerUI();
  }

  function openTopicModal(weekNum) {
    const item = state.curriculum.find((x) => x.week === weekNum);
    if (!item) return;
    document.getElementById("modal-title").textContent = `${weekNum}. Hafta Kamp Günlerini Düzenle`;
    document.getElementById("edit-week-num").value = weekNum;
    document.getElementById("edit-math-mon").value = item.mathMon;
    document.getElementById("edit-math-tue").value = item.mathTue;
    document.getElementById("edit-math-wed").value = item.mathWed;
    document.getElementById("edit-math-sat").value = item.mathSat;
    document.getElementById("edit-phys-mon").value = item.physMon;
    document.getElementById("edit-phys-fri").value = item.physFri;
    document.getElementById("edit-chem-tue").value = item.chemTue;
    document.getElementById("edit-bio-thu").value = item.bioThu;
    document.getElementById("edit-bio-sat").value = item.bioSat;
    document.getElementById("topic-modal").hidden = false;
  }

  function closeTopicModal() {
    document.getElementById("topic-modal").hidden = true;
  }

  function switchTab(tabName) {
    state.activeTab = tabName;
    saveState();
    document.querySelectorAll(".tab").forEach((t) => {
      const isActive = t.dataset.tab === tabName;
      t.classList.toggle("active", isActive);
      t.setAttribute("aria-selected", String(isActive));
    });
    document.querySelectorAll(".tab-panel").forEach((p) => {
      p.classList.toggle("active", p.id === `tab-${tabName}`);
    });
  }

  function renderAll() {
    applyTheme();
    ensureCurriculumMatchesTarget(state);
    const targetConfig = getTargetConfig(state.examTarget);
    const allWeeks = window.ScheduleEngine.generateAllWeeks(state.curriculum, targetConfig);
    const currentWeekSchedule = allWeeks[state.currentWeek - 1];

    renderHeroCountdown();
    renderDailyQuote();
    renderStats(allWeeks);
    renderWeekPills(allWeeks);
    renderWeekBanner(currentWeekSchedule);
    renderDaysGrid(currentWeekSchedule);
    renderCurriculumTab(allWeeks);
    renderExamsTab(allWeeks.length);
    renderSportsTab();
  }

  function bindGlobalEvents() {
    // Sekme geçişleri
    document.querySelectorAll(".tab").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    // Spor hafta seçici ve dinlenme sayacı butonları
    document.getElementById("sports-week-select").addEventListener("change", (e) => {
      state.currentWeek = Number(e.target.value);
      saveState();
      renderAll();
    });
    document.getElementById("btn-timer-60").addEventListener("click", () => startRestTimer(60));
    document.getElementById("btn-timer-90").addEventListener("click", () => startRestTimer(90));
    document.getElementById("btn-timer-toggle").addEventListener("click", toggleRestTimer);
    document.getElementById("btn-timer-reset").addEventListener("click", resetRestTimer);

    // Önceki / Sonraki hafta
    document.getElementById("btn-prev-week").addEventListener("click", () => {
      if (state.currentWeek > 1) {
        state.currentWeek--;
        saveState();
        renderAll();
      }
    });

    document.getElementById("btn-next-week").addEventListener("click", () => {
      const maxWeeks = getTargetConfig(state.examTarget).totalWeeks;
      if (state.currentWeek < maxWeeks) {
        state.currentWeek++;
        saveState();
        renderAll();
      }
    });

    // Tema değiştir
    document.getElementById("btn-theme").addEventListener("click", () => {
      state.theme = state.theme === "dark" ? "light" : "dark";
      saveState();
      applyTheme();
    });

    // Kilitle / Çıkış Yap
    document.getElementById("btn-logout").addEventListener("click", async () => {
      if (authBackend === "server") {
        try {
          await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" });
        } catch {
          // ignore
        }
      } else {
        sessionStorage.removeItem(LOCAL_SESSION_KEY);
      }
      dbSyncEnabled = false;
      showAuthGate("login", 0, "");
      showToast("Oturum kilitlendi.");
    });

    // Branş denemesi ekleme formu
    document.getElementById("branch-exam-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const subject = document.getElementById("branch-subject").value;
      const correct = Math.max(0, Number(document.getElementById("branch-correct").value) || 0);
      const wrong = Math.max(0, Number(document.getElementById("branch-wrong").value) || 0);
      const note = document.getElementById("branch-note").value.trim();
      if (!Array.isArray(state.branchExams)) state.branchExams = [];
      state.branchExams.unshift({
        id: `br_${Date.now()}`,
        subject,
        correct,
        wrong,
        note,
        date: getTodayKey()
      });
      saveState();
      document.getElementById("branch-correct").value = "";
      document.getElementById("branch-wrong").value = "";
      document.getElementById("branch-note").value = "";
      renderBranchExams();
      showToast(`${subject} branş denemesi kaydedildi.`);
    });

    // Şifre giriş / kurulum formu
    document.getElementById("auth-form").addEventListener("submit", handleAuthSubmit);

    // Yazdır
    document.getElementById("btn-print").addEventListener("click", () => window.print());

    // Yedekle (JSON Export)
    document.getElementById("btn-export").addEventListener("click", () => {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `tyt-msu-16hafta-yedek.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast("İlerleme yedeği indirildi.");
    });

    // Yükle (JSON Import)
    document.getElementById("input-import").addEventListener("change", (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(reader.result);
          if (!Array.isArray(parsed.curriculum) || parsed.curriculum.length < 1) {
            throw new Error("Geçersiz dosya");
          }
          state = ensureCurriculumMatchesTarget({ ...createDefaultState(), ...parsed });
          saveState();
          switchTab(state.activeTab || "weekly");
          renderAll();
          showToast("Yedek başarıyla yüklendi.");
        } catch {
          showToast("Geçersiz JSON yedek dosyası.");
        }
      };
      reader.readAsText(file);
      e.target.value = "";
    });

    // Kamp başlangıç günlerini aktif hedef haftalarına tek tek uygula
    document.getElementById("btn-apply-camp-days").addEventListener("click", () => {
      const totalWeeks = getTargetConfig(state.examTarget).totalWeeks;
      const newStarts = {
        math: Math.max(1, Number(document.getElementById("camp-days-math").value) || 1),
        physics: Math.max(1, Number(document.getElementById("camp-days-physics").value) || 1),
        chemistry: Math.max(1, Number(document.getElementById("camp-days-chemistry").value) || 1),
        biology: Math.max(1, Number(document.getElementById("camp-days-biology").value) || 1)
      };
      state.campStartDays = newStarts;
      state.curriculum = window.buildCampCurriculum(newStarts, totalWeeks);
      saveState();
      renderAll();
      showToast(`Kamp günleri ${totalWeeks} haftaya tek tek uygulandı.`);
    });

    // Müfredatı sıfırla
    document.getElementById("btn-reset-curriculum").addEventListener("click", () => {
      const totalWeeks = getTargetConfig(state.examTarget).totalWeeks;
      if (!confirm(`${totalWeeks} haftalık kamp günleri 1. Günden başlayacak şekilde sıfırlansın mı?`)) return;
      state.campStartDays = { math: 1, physics: 1, chemistry: 1, biology: 1 };
      state.curriculum = window.buildCampCurriculum(state.campStartDays, totalWeeks);
      saveState();
      renderAll();
      showToast("Kamp planı 1. Günden başlayacak şekilde sıfırlandı.");
    });

    // Veritabanı & Bulut Senkronizasyon Modalı
    document.getElementById("sync-badge").addEventListener("click", openDbModal);
    document.getElementById("btn-close-db-modal").addEventListener("click", closeDbModal);
    document.getElementById("btn-cancel-db-modal").addEventListener("click", closeDbModal);
    document.getElementById("db-modal").addEventListener("click", (e) => {
      if (e.target.id === "db-modal") closeDbModal();
    });
    document.getElementById("cloud-provider").addEventListener("change", (e) => {
      updateCloudFieldsVisibility(e.target.value);
    });
    document.getElementById("btn-create-snapshot").addEventListener("click", async () => {
      if (!window.PlannerDB) return;
      await window.PlannerDB.createSnapshot(state, "Manuel Yedek");
      await renderSnapshotsList();
      showToast("Güncel veriler IndexedDB'ye yedeklendi.");
    });
    document.getElementById("cloud-db-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!window.PlannerDB) return;
      const provider = document.getElementById("cloud-provider").value;
      const cfg = {
        provider,
        gistToken: document.getElementById("cloud-gist-token").value.trim(),
        gistId: document.getElementById("cloud-gist-id").value.trim(),
        supabaseUrl: document.getElementById("cloud-sb-url").value.trim(),
        supabaseKey: document.getElementById("cloud-sb-key").value.trim()
      };
      window.PlannerDB.saveCloudConfig(cfg);
      if (provider === "none") {
        setSyncBadge("IndexedDB ✓", "");
        showToast("Sadece yerel IndexedDB modu aktif edildi.");
        closeDbModal();
        return;
      }
      try {
        setSyncBadge("Buluta Gönderiliyor...", "saving");
        const res = await window.PlannerDB.pushCloud(state);
        if (res && res.gistId) {
          document.getElementById("cloud-gist-id").value = res.gistId;
        }
        setSyncBadge(provider === "supabase" ? "Supabase DB ✓" : "Bulut DB ✓", "");
        showToast("Mevcut veriler silinmeden bulut veritabanına kaydedildi!");
      } catch (err) {
        setSyncBadge("Bulut Hatası", "error");
        showToast(err.message || "Bulut veritabanına bağlanılamadı.");
      }
    });
    document.getElementById("btn-cloud-pull").addEventListener("click", async () => {
      if (!window.PlannerDB) return;
      const provider = document.getElementById("cloud-provider").value;
      const cfg = {
        provider,
        gistToken: document.getElementById("cloud-gist-token").value.trim(),
        gistId: document.getElementById("cloud-gist-id").value.trim(),
        supabaseUrl: document.getElementById("cloud-sb-url").value.trim(),
        supabaseKey: document.getElementById("cloud-sb-key").value.trim()
      };
      window.PlannerDB.saveCloudConfig(cfg);
      try {
        const cloudState = await window.PlannerDB.pullCloud();
        if (!cloudState) {
          showToast("Bulut veritabanında henüz kayıtlı veri bulunamadı.");
          return;
        }
        // Çekmeden önce mevcut veriyi kaybetmemek için güvenlik yedeği al
        await window.PlannerDB.createSnapshot(state, "Buluttan Çekme Öncesi Yedek");
        state = ensureCurriculumMatchesTarget({ ...createDefaultState(), ...cloudState });
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
        await window.PlannerDB.saveLocalState(state, false);
        renderAll();
        await renderSnapshotsList();
        setSyncBadge(provider === "supabase" ? "Supabase DB ✓" : "Bulut DB ✓", "");
        showToast("Bulut veritabanındaki güncel veriler yüklendi.");
      } catch (err) {
        showToast(err.message || "Buluttan veri çekilemedi.");
      }
    });

    // Modal olayları
    document.getElementById("btn-close-modal").addEventListener("click", closeTopicModal);
    document.getElementById("btn-cancel-modal").addEventListener("click", closeTopicModal);
    document.getElementById("topic-modal").addEventListener("click", (e) => {
      if (e.target.id === "topic-modal") closeTopicModal();
    });

    document.getElementById("topic-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const weekNum = Number(document.getElementById("edit-week-num").value);
      const item = state.curriculum.find((x) => x.week === weekNum);
      if (item) {
        item.mathMon = document.getElementById("edit-math-mon").value.trim();
        item.mathTue = document.getElementById("edit-math-tue").value.trim();
        item.mathWed = document.getElementById("edit-math-wed").value.trim();
        item.mathSat = document.getElementById("edit-math-sat").value.trim();
        item.physMon = document.getElementById("edit-phys-mon").value.trim();
        item.physFri = document.getElementById("edit-phys-fri").value.trim();
        item.chemTue = document.getElementById("edit-chem-tue").value.trim();
        item.bioThu = document.getElementById("edit-bio-thu").value.trim();
        item.bioSat = document.getElementById("edit-bio-sat").value.trim();
        saveState();
        closeTopicModal();
        renderAll();
        showToast(`${weekNum}. hafta kamp günleri güncellendi.`);
      }
    });
  }

  function setAuthError(msg) {
    const errEl = document.getElementById("auth-error");
    if (!msg) {
      errEl.hidden = true;
      errEl.textContent = "";
    } else {
      errEl.hidden = false;
      errEl.textContent = msg;
    }
  }

  function startLockoutCountdown(seconds) {
    clearInterval(lockoutTimerId);
    const submitBtn = document.getElementById("auth-submit-btn");
    const pwInput = document.getElementById("auth-password");
    let rem = Math.max(0, Math.ceil(seconds));

    if (rem <= 0) {
      submitBtn.disabled = false;
      pwInput.disabled = false;
      return;
    }

    submitBtn.disabled = true;
    pwInput.disabled = true;
    setAuthError(`Çok fazla hatalı deneme! ${rem} saniye sonra tekrar deneyebilirsiniz.`);

    lockoutTimerId = setInterval(() => {
      rem--;
      if (rem <= 0) {
        clearInterval(lockoutTimerId);
        submitBtn.disabled = false;
        pwInput.disabled = false;
        setAuthError("");
      } else {
        setAuthError(`Çok fazla hatalı deneme! ${rem} saniye sonra tekrar deneyebilirsiniz.`);
      }
    }, 1000);
  }

  function showAuthGate(mode, lockedSeconds, errorMsg) {
    authMode = mode;
    document.getElementById("app-shell").hidden = true;
    document.getElementById("auth-gate").hidden = false;
    document.getElementById("auth-form").hidden = false;

    const titleEl = document.getElementById("auth-title");
    const subEl = document.getElementById("auth-subtitle");
    const pwLabel = document.getElementById("auth-pw-label");
    const confirmWrap = document.getElementById("auth-confirm-wrap");
    const confirmInput = document.getElementById("auth-password-confirm");
    const submitBtn = document.getElementById("auth-submit-btn");
    const pwInput = document.getElementById("auth-password");

    pwInput.value = "";
    confirmInput.value = "";

    if (mode === "setup") {
      titleEl.textContent = "Tek Hesap Şifre Oluştur";
      subEl.textContent = "İlk kurulum: Sadece tek bir hesap oluşturulur ve tüm verileriniz veritabanında saklanır.";
      pwLabel.textContent = "Yeni Şifre (en az 6 karakter)";
      confirmWrap.hidden = false;
      confirmInput.required = true;
      submitBtn.textContent = "Hesabı Oluştur ve Başla";
    } else {
      titleEl.textContent = "Şifre ile Giriş";
      subEl.textContent = "TYT / MSÜ Çalışma & Spor verilerinize erişmek için şifrenizi girin.";
      pwLabel.textContent = "Şifre";
      confirmWrap.hidden = true;
      confirmInput.required = false;
      submitBtn.textContent = "Giriş Yap";
    }

    setAuthError(errorMsg || "");
    if (lockedSeconds > 0) {
      startLockoutCountdown(lockedSeconds);
    } else {
      clearInterval(lockoutTimerId);
      submitBtn.disabled = false;
      pwInput.disabled = false;
      setTimeout(() => pwInput.focus(), 50);
    }
  }

  async function unlockAppFromDb() {
    dbSyncEnabled = true;
    setSyncBadge("Yükleniyor...", "saving");
    try {
      const res = await fetch("/api/state", { credentials: "same-origin" });
      if (res.status === 401) {
        dbSyncEnabled = false;
        showAuthGate("login", 0, "");
        return;
      }
      const data = await res.json();
      if (data && data.state && typeof data.state === "object") {
        state = ensureCurriculumMatchesTarget({ ...createDefaultState(), ...data.state });
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
        setSyncBadge("DB Kaydedildi", "");
      } else {
        // İlk girişte mevcut yerel veriyi veritabanına kaydet
        await pushStateToDb();
      }
    } catch {
      setSyncBadge("Çevrimdışı", "error");
    }

    document.getElementById("auth-gate").hidden = true;
    document.getElementById("app-shell").hidden = false;
    switchTab(state.activeTab || "weekly");
    renderAll();
  }

  /* =========================================================
     NETLIFY STATİK MODU: YEREL KRİPTOGRAFİK TEK HESAP + BRUTE-FORCE
     ========================================================= */
  async function localHashPassword(password, saltHex) {
    const enc = new TextEncoder();
    const data = enc.encode(`${saltHex}:${password}`);
    if (window.crypto && window.crypto.subtle) {
      let buf = await window.crypto.subtle.digest("SHA-256", data);
      for (let i = 0; i < 4000; i++) {
        const next = new Uint8Array(buf.byteLength + saltHex.length);
        next.set(new Uint8Array(buf), 0);
        next.set(enc.encode(saltHex), buf.byteLength);
        buf = await window.crypto.subtle.digest("SHA-256", next);
      }
      return Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
    }
    // WebCrypto yoksa (bazı eski HTTP bağlantıları) deterministik yedek hash
    let h = 2166136261;
    const str = `${saltHex}:${password}`;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(16).padStart(8, "0");
  }

  function localGenerateSalt() {
    const arr = new Uint8Array(16);
    if (window.crypto && window.crypto.getRandomValues) {
      window.crypto.getRandomValues(arr);
    } else {
      for (let i = 0; i < arr.length; i++) arr[i] = Math.floor(Math.random() * 256);
    }
    return Array.from(arr)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }

  function localGetAccount() {
    try {
      const raw = localStorage.getItem(LOCAL_AUTH_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function localGetLockState() {
    try {
      const raw = localStorage.getItem(LOCAL_LOCK_KEY);
      return raw ? JSON.parse(raw) : { failedCount: 0, lockedUntil: 0, lastAttempt: 0 };
    } catch {
      return { failedCount: 0, lockedUntil: 0, lastAttempt: 0 };
    }
  }

  function localGetLockoutRemaining() {
    const lock = localGetLockState();
    return Math.max(0, Math.ceil((lock.lockedUntil - Date.now()) / 1000));
  }

  function localRecordFailedAttempt() {
    const now = Date.now();
    const lock = localGetLockState();
    const prev = now - (lock.lastAttempt || 0) < 1800000 ? lock.failedCount || 0 : 0;
    const nextCount = prev + 1;
    let lockSec = 0;
    if (nextCount >= 10) lockSec = 900;
    else if (nextCount >= 8) lockSec = 300;
    else if (nextCount >= 5) lockSec = 60;

    localStorage.setItem(
      LOCAL_LOCK_KEY,
      JSON.stringify({
        failedCount: nextCount,
        lockedUntil: lockSec > 0 ? now + lockSec * 1000 : 0,
        lastAttempt: now
      })
    );
    return { remTries: Math.max(0, 5 - nextCount), lockSec };
  }

  function localClearFailedAttempts() {
    localStorage.removeItem(LOCAL_LOCK_KEY);
  }

  async function renderSnapshotsList() {
    const listEl = document.getElementById("db-snapshots-list");
    if (!listEl || !window.PlannerDB) return;
    const snaps = await window.PlannerDB.listSnapshots();
    if (!snaps.length) {
      listEl.innerHTML = `<p class="muted">Henüz kayıtlı yedek noktası yok.</p>`;
      return;
    }
    listEl.innerHTML = snaps
      .map((s) => {
        const dt = new Date(s.createdAt).toLocaleString("tr-TR");
        return `
          <div class="snapshot-row">
            <div>
              <strong>${escapeHtml(s.label || "Yedek")}</strong>
              <span class="muted"> • ${escapeHtml(dt)}</span>
            </div>
            <button type="button" class="btn btn-secondary btn-sm btn-restore-snap" data-snap-id="${escapeHtml(s.id)}">Geri Yükle</button>
          </div>
        `;
      })
      .join("");

    listEl.querySelectorAll(".btn-restore-snap").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!confirm("Seçili yedek noktasına dönülsün mü? (Mevcut haliniz önce otomatik yedeklenecektir.)")) return;
        const snap = await window.PlannerDB.getSnapshot(btn.dataset.snapId);
        if (!snap || !snap.value) return;
        await window.PlannerDB.createSnapshot(state, "Geri Yükleme Öncesi Otomatik Yedek");
        state = ensureCurriculumMatchesTarget({ ...createDefaultState(), ...snap.value });
        saveState();
        renderAll();
        await renderSnapshotsList();
        showToast("Yedek noktası geri yüklendi.");
      });
    });
  }

  function updateCloudFieldsVisibility(provider) {
    document.getElementById("cloud-gist-fields").hidden = provider !== "gist";
    document.getElementById("cloud-supabase-fields").hidden = provider !== "supabase";
    document.getElementById("btn-cloud-pull").disabled = provider === "none";
  }

  async function openDbModal() {
    const cfg = window.PlannerDB ? window.PlannerDB.getCloudConfig() : { provider: "none" };
    document.getElementById("cloud-provider").value = cfg.provider || "none";
    document.getElementById("cloud-gist-token").value = cfg.gistToken || "";
    document.getElementById("cloud-gist-id").value = cfg.gistId || "";
    document.getElementById("cloud-sb-url").value = cfg.supabaseUrl || "";
    document.getElementById("cloud-sb-key").value = cfg.supabaseKey || "";
    updateCloudFieldsVisibility(cfg.provider || "none");
    await renderSnapshotsList();
    document.getElementById("db-modal").hidden = false;
  }

  function closeDbModal() {
    document.getElementById("db-modal").hidden = true;
  }

  async function unlockLocalApp() {
    dbSyncEnabled = false;
    setSyncBadge("IndexedDB Yükleniyor...", "saving");

    // Mevcut localStorage verisini ASLA silmeden IndexedDB ile senkronize et
    if (window.PlannerDB) {
      const idbState = await window.PlannerDB.loadLocalState();
      if (idbState && typeof idbState === "object") {
        state = ensureCurriculumMatchesTarget({ ...createDefaultState(), ...idbState });
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
        } catch {
          // ignore
        }
      } else {
        // İlk geçiş: Mevcut güncel localStorage verilerini IndexedDB'ye koruyarak aktar
        await window.PlannerDB.saveLocalState(state, true);
      }

      if (window.PlannerDB.isCloudConfigured()) {
        try {
          const cloudState = await window.PlannerDB.pullCloud();
          if (cloudState && typeof cloudState === "object") {
            state = ensureCurriculumMatchesTarget({ ...createDefaultState(), ...cloudState });
            localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
            await window.PlannerDB.saveLocalState(state, false);
          } else {
            await window.PlannerDB.pushCloud(state);
          }
          const cfg = window.PlannerDB.getCloudConfig();
          setSyncBadge(cfg.provider === "supabase" ? "Supabase DB ✓" : "Bulut DB ✓", "");
        } catch {
          setSyncBadge("IndexedDB ✓", "");
        }
      } else {
        setSyncBadge("IndexedDB ✓", "");
      }
    } else {
      setSyncBadge("Yerel Kayıt Aktif", "");
    }

    document.getElementById("auth-gate").hidden = true;
    document.getElementById("app-shell").hidden = false;
    switchTab(state.activeTab || "weekly");
    renderAll();
  }

  async function handleAuthSubmit(e) {
    e.preventDefault();
    const password = document.getElementById("auth-password").value;
    const confirmPw = document.getElementById("auth-password-confirm").value;
    const submitBtn = document.getElementById("auth-submit-btn");

    if (authMode === "setup" && password !== confirmPw) {
      setAuthError("Şifreler birbiriyle eşleşmiyor.");
      return;
    }

    setAuthError("");
    submitBtn.disabled = true;

    if (authBackend === "local") {
      if (authMode === "setup") {
        if (localGetAccount()) {
          submitBtn.disabled = false;
          setAuthError("Tek hesap zaten oluşturulmuş.");
          return;
        }
        const salt = localGenerateSalt();
        const hash = await localHashPassword(password, salt);
        localStorage.setItem(LOCAL_AUTH_KEY, JSON.stringify({ salt, hash, createdAt: Date.now() }));
        sessionStorage.setItem(LOCAL_SESSION_KEY, "1");
        await unlockLocalApp();
        showToast("Tek hesap oluşturuldu ve giriş yapıldı.");
        return;
      }

      const lockedSec = localGetLockoutRemaining();
      if (lockedSec > 0) {
        startLockoutCountdown(lockedSec);
        return;
      }
      const acc = localGetAccount();
      if (!acc) {
        showAuthGate("setup", 0, "");
        return;
      }
      const computed = await localHashPassword(password, acc.salt);
      if (computed !== acc.hash) {
        await new Promise((r) => setTimeout(r, 450));
        const { remTries, lockSec } = localRecordFailedAttempt();
        if (lockSec > 0) {
          startLockoutCountdown(lockSec);
        } else {
          submitBtn.disabled = false;
          setAuthError(`Hatalı şifre. Kalan deneme hakkı: ${remTries}`);
        }
        return;
      }

      localClearFailedAttempts();
      sessionStorage.setItem(LOCAL_SESSION_KEY, "1");
      await unlockLocalApp();
      showToast("Giriş yapıldı.");
      return;
    }

    try {
      const endpoint = authMode === "setup" ? "/api/auth/setup" : "/api/auth/login";
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ password })
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        if (res.status === 429 && data.lockedSeconds) {
          startLockoutCountdown(data.lockedSeconds);
        } else {
          submitBtn.disabled = false;
          setAuthError(data.error || "Giriş başarısız.");
        }
        return;
      }

      await unlockAppFromDb();
      showToast(authMode === "setup" ? "Tek hesap oluşturuldu ve veritabanına bağlandı." : "Giriş yapıldı.");
    } catch {
      submitBtn.disabled = false;
      setAuthError("Sunucuya bağlanılamadı.");
    }
  }

  async function initAuthFlow() {
    applyTheme();
    try {
      const res = await fetch("/api/auth/status", { credentials: "same-origin" });
      const contentType = res.headers.get("content-type") || "";
      if (!res.ok || !contentType.includes("application/json")) throw new Error("Static host");
      const status = await res.json();
      authBackend = "server";
      if (!status.initialized) {
        showAuthGate("setup", 0, "");
      } else if (status.authenticated) {
        await unlockAppFromDb();
      } else {
        showAuthGate("login", status.lockedSeconds || 0, "");
      }
    } catch {
      // Netlify statik barındırma modu (tek hesap + brute-force koruması tarayıcıda aktif)
      authBackend = "local";
      const acc = localGetAccount();
      if (!acc) {
        showAuthGate("setup", 0, "");
      } else if (sessionStorage.getItem(LOCAL_SESSION_KEY) === "1") {
        await unlockLocalApp();
      } else {
        showAuthGate("login", localGetLockoutRemaining(), "");
      }
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    bindGlobalEvents();
    initAuthFlow();

    if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    }
  });
})();
