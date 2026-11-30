const state = {
  file: null,
  paperId: null,
  totalLines: null,
  mode: "auto",
  styleName: "casual",
  inkWeight: "normal",
  inkColor: "#141450",
  implicitSeed: Math.floor(Math.random() * 999999),
  chaosAuto: true,
  chaos: 1.0,
  leftTab: "controls",
  paperFilter: "none",
  filterOpacity: 1.0,
  filterContrast: 0.0,
  filterBrightness: 0.0,
  filterShadows: 0.0,
  filterSaturation: 0.0,
  downloadFormats: new Set(),
  downloadInFlight: false,
  activeTab: "result",
  previews: {
    result: null,
    lines: null,
    paper: null,
  },
  detectInFlight: false,
  liveInFlight: false,
  livePending: false,
  liveTimer: null,
};

const els = {
  btnAbout: document.getElementById("btn-about"),
  btnHelp: document.getElementById("btn-help"),
  tabBtnControls: document.getElementById("tab-btn-controls"),
  tabBtnFilter: document.getElementById("tab-btn-filter"),
  paneControls: document.getElementById("pane-controls"),
  paneFilter: document.getElementById("pane-filter"),
  filterGrid: document.getElementById("filter-grid"),
  opacityBox: document.getElementById("opacity-box"),
  filterOpacityWrap: document.getElementById("filter-opacity-wrap"),
  filterOpacitySlider: document.getElementById("filter-opacity-slider"),
  filterOpacityBadge: document.getElementById("filter-opacity-badge"),
  sliderContrast: document.getElementById("slider-contrast"),
  badgeContrast: document.getElementById("badge-contrast"),
  cardContrast: document.getElementById("card-contrast"),
  sliderBrightness: document.getElementById("slider-brightness"),
  badgeBrightness: document.getElementById("badge-brightness"),
  cardBrightness: document.getElementById("card-brightness"),
  sliderShadows: document.getElementById("slider-shadows"),
  badgeShadows: document.getElementById("badge-shadows"),
  cardShadows: document.getElementById("card-shadows"),
  sliderSaturation: document.getElementById("slider-saturation"),
  badgeSaturation: document.getElementById("badge-saturation"),
  cardSaturation: document.getElementById("card-saturation"),
  btnFilterReset: document.getElementById("btn-filter-reset"),
  guideModal: document.getElementById("guide-modal"),
  btnCloseGuide: document.getElementById("btn-close-guide"),
  btnStartWriting: document.getElementById("btn-start-writing"),
  demoPhaseLabel: document.getElementById("demo-phase-label"),
  demoChip: document.getElementById("demo-chip"),
  demoTypedSource: document.getElementById("demo-typed-source"),
  demoInkRow1: document.getElementById("demo-ink-row-1"),
  demoInkRow2: document.getElementById("demo-ink-row-2"),
  demoInkRow3: document.getElementById("demo-ink-row-3"),
  demoMetaStyle: document.getElementById("demo-meta-style"),
  demoMetaWeight: document.getElementById("demo-meta-weight"),
  demoMetaSeed: document.getElementById("demo-meta-seed"),
  dropzone: document.getElementById("dropzone"),
  fileInput: document.getElementById("file-input"),
  fileName: document.getElementById("file-name"),
  modeGroup: document.getElementById("mode-group"),
  startLineStepper: document.getElementById("start-line-stepper"),
  startLineInput: document.getElementById("start-line-input"),
  startLineRange: document.getElementById("start-line-range"),
  startLineFeedback: document.getElementById("start-line-feedback"),
  btnLineDec: document.getElementById("btn-line-dec"),
  btnLineInc: document.getElementById("btn-line-inc"),
  btnDetect: document.getElementById("btn-detect"),
  textInput: document.getElementById("text-input"),
  lineCount: document.getElementById("line-count"),
  styleGrid: document.getElementById("style-grid"),
  weightGroup: document.getElementById("weight-group"),
  swatchRow: document.getElementById("swatch-row"),
  inkPicker: document.getElementById("ink-picker"),
  seedInput: document.getElementById("seed-input"),
  btnRandomSeed: document.getElementById("btn-random-seed"),
  chaosBox: document.getElementById("chaos-box"),
  btnChaosAuto: document.getElementById("btn-chaos-auto"),
  chaosSliderWrap: document.getElementById("chaos-slider-wrap"),
  chaosSlider: document.getElementById("chaos-slider"),
  chaosValueBadge: document.getElementById("chaos-value-badge"),
  btnDownload: document.getElementById("btn-download"),
  downloadModal: document.getElementById("download-modal"),
  btnCloseDownload: document.getElementById("btn-close-download"),
  btnCancelDownload: document.getElementById("btn-cancel-download"),
  btnConfirmDownload: document.getElementById("btn-confirm-download"),
  formatGrid: document.getElementById("format-grid"),
  formatCounter: document.getElementById("format-counter"),
  downloadModeHint: document.getElementById("download-mode-hint"),
  downloadErrorBox: document.getElementById("download-error-box"),
  notPaperModal: document.getElementById("not-paper-modal"),
  notPaperReason: document.getElementById("not-paper-reason"),
  btnCloseNotPaper: document.getElementById("btn-close-not-paper"),
  btnOkNotPaper: document.getElementById("btn-ok-not-paper"),
  errorBox: document.getElementById("error-box"),
  alertModal: document.getElementById("alert-modal"),
  alertModalTitle: document.getElementById("alert-modal-title"),
  alertModalDesc: document.getElementById("alert-modal-desc"),
  btnCloseAlert: document.getElementById("btn-close-alert"),
  btnOkAlert: document.getElementById("btn-ok-alert"),
  sectionText: document.getElementById("section-text"),
  sectionOptions: document.getElementById("section-options"),
  aboutModal: document.getElementById("about-modal"),
  aboutModalCard: document.getElementById("about-modal-card"),
  macBtnClose: document.getElementById("mac-btn-close"),
  macBtnMin: document.getElementById("mac-btn-min"),
  macBtnMax: document.getElementById("mac-btn-max"),
  previewTabs: document.getElementById("preview-tabs"),
  btnReloadPreview: document.getElementById("btn-reload-preview"),
  previewImg: document.getElementById("preview-img"),
  emptyState: document.getElementById("empty-state"),
  loadingOverlay: document.getElementById("loading-overlay"),
  liveBadge: document.getElementById("live-badge"),
  statsBar: document.getElementById("stats-bar"),
  statLines: document.getElementById("stat-lines"),
  statConf: document.getElementById("stat-conf"),
  statStyle: document.getElementById("stat-style"),
};

// ── Init ─────────────────────────────────────────────────────────────────────

async function init() {
  updateChaosUI();
  updateFilterUI();
  updateProgressiveReveal(); // state awal: tanpa file, section 2&3 hidden
  syncStartLineControls();
  try {
    const res = await fetch("/api/health");
    if (res.ok && els.btnAbout) {
      els.btnAbout.dataset.apiReady = "true";
    }
  } catch {
    if (els.btnAbout) {
      els.btnAbout.dataset.apiReady = "false";
    }
  }

  await loadStyles();
}

async function loadStyles() {
  try {
    const res = await fetch("/api/styles");
    const data = await res.json();
    const styles = data.styles || [];

    els.styleGrid.innerHTML = "";
    styles.forEach((s, idx) => {
      if (idx === 0) state.styleName = s.id;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `style-card ${s.id === state.styleName ? "active" : ""}`;
      btn.dataset.style = s.id;
      btn.innerHTML = `
        <span class="style-card-title">${s.name}</span>
        <span class="style-card-sub">Variasi: ${s.variation_level}</span>
      `;
      btn.addEventListener("click", () => {
        state.styleName = s.id;
        document.querySelectorAll(".style-card").forEach((c) => c.classList.remove("active"));
        btn.classList.add("active");
        triggerLiveRender(0);
      });
      els.styleGrid.appendChild(btn);
    });
  } catch {
    showError("Gagal memuat daftar style dari server.");
  }
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function showError(msg) {
  if (!msg) {
    // pastikan modal juga tertutup jika ada
    return;
  }
  // Tampilkan sebagai modal, bukan inline
  showErrorModal("Gagal Memproses", msg);
}

function showErrorModal(title, desc) {
  if (els.alertModalTitle) els.alertModalTitle.textContent = title || "Terjadi Kesalahan";
  if (els.alertModalDesc) els.alertModalDesc.textContent = desc || "";
  if (els.alertModal) els.alertModal.classList.remove("hidden");
}

function closeAlertModal() {
  if (els.alertModal) els.alertModal.classList.add("hidden");
}

// Progressive reveal: tampilkan section berdasarkan state
function updateProgressiveReveal() {
  const hasFile = Boolean(state.file);
  const hasText = Boolean(els.textInput && els.textInput.value.trim());

  // Section 2 (Teks) — muncul setelah file diupload
  if (els.sectionText) {
    els.sectionText.classList.toggle("hidden", !hasFile);
  }

  // Section 3+ (Options) — muncul setelah teks diisi
  if (els.sectionOptions) {
    els.sectionOptions.classList.toggle("hidden", !(hasFile && hasText));
  }

  // Filter tab — disable kalau belum ada file
  if (els.tabBtnFilter) {
    els.tabBtnFilter.disabled = !hasFile;
    els.tabBtnFilter.classList.toggle("tab-disabled", !hasFile);
  }
}

function setDetectLoading(on) {
  els.loadingOverlay.classList.toggle("hidden", !on);
}

function setLiveSyncing(on) {
  els.liveBadge.classList.toggle("hidden", !on);
}

function updateButtons() {
  const hasFile = Boolean(state.file);
  const ready = Boolean(state.paperId);
  const hasText = Boolean(els.textInput && els.textInput.value.trim());
  els.btnDetect.disabled = !hasFile;
  els.btnReloadPreview.disabled = !hasFile;
  // Download aktif hanya jika sudah deteksi kertas DAN ada teks
  els.btnDownload.disabled = !(ready && hasText);
}

function updateChaosUI() {
  const sliderVal = Number(els.chaosSlider.value);
  const fillPct = ((sliderVal - 25) / 75) * 100;
  els.chaosSlider.style.setProperty("--range-pct", `${fillPct}%`);

  if (state.chaosAuto) {
    state.chaos = 1.0;
    els.btnChaosAuto.classList.add("active");
    els.btnChaosAuto.setAttribute("aria-pressed", "true");
    els.chaosBox.classList.remove("manual");
    els.chaosSliderWrap.classList.add("disabled");
    els.chaosSlider.disabled = true;
    els.chaosSliderWrap.title = "Matikan tombol Auto untuk mengatur batas persentase acak";
    els.chaosValueBadge.textContent = "Bebas · 100%";
    els.chaosValueBadge.classList.remove("manual");
  } else {
    state.chaos = sliderVal / 100;
    els.btnChaosAuto.classList.remove("active");
    els.btnChaosAuto.setAttribute("aria-pressed", "false");
    els.chaosBox.classList.add("manual");
    els.chaosSliderWrap.classList.remove("disabled");
    els.chaosSlider.disabled = false;
    els.chaosSliderWrap.title = "Geser untuk membatasi tingkat keacakan tulisan & penyaringan tombol Acak";
    const tag = sliderVal <= 40 ? "Rapi" : sliderVal <= 75 ? "Seimbang" : "Ekstrem";
    els.chaosValueBadge.textContent = `${sliderVal}% · ${tag}`;
    els.chaosValueBadge.classList.add("manual");
  }
}

const FILTER_LABELS = {
  none: "Asli",
  scan: "Scan Fotokopi",
  bright: "Putih Cerah",
  warm: "Kertas Kuning",
  cool: "Biru Sejuk",
  contrast: "Kontras Tajam",
};

function switchLeftTab(tabName) {
  state.leftTab = tabName === "filter" ? "filter" : "controls";
  const isControls = state.leftTab === "controls";
  els.tabBtnControls.classList.toggle("active", isControls);
  els.tabBtnFilter.classList.toggle("active", !isControls);
  els.tabBtnControls.setAttribute("aria-selected", isControls ? "true" : "false");
  els.tabBtnFilter.setAttribute("aria-selected", !isControls ? "true" : "false");
  els.paneControls.classList.toggle("hidden", !isControls);
  els.paneFilter.classList.toggle("hidden", isControls);
}

function hasCustomFilterActive() {
  return (
    state.paperFilter !== "none" ||
    Math.abs(state.filterContrast) > 0.005 ||
    Math.abs(state.filterBrightness) > 0.005 ||
    Math.abs(state.filterShadows) > 0.005 ||
    Math.abs(state.filterSaturation) > 0.005
  );
}

function syncBipolarSlider(sliderEl, badgeEl, cardEl, valInt) {
  const pct = ((valInt + 100) / 200) * 100;
  const startPct = Math.min(50, pct);
  const endPct = Math.max(50, pct);
  sliderEl.style.setProperty("--bi-start", `${startPct}%`);
  sliderEl.style.setProperty("--bi-end", `${endPct}%`);
  const active = valInt !== 0;
  badgeEl.textContent = valInt > 0 ? `+${valInt}%` : `${valInt}%`;
  badgeEl.classList.toggle("edited", active);
  cardEl.classList.toggle("edited", active);
}

function updateFilterUI() {
  const opPct = Number(els.filterOpacitySlider.value);
  state.filterOpacity = opPct / 100;
  els.filterOpacitySlider.style.setProperty("--range-pct", `${opPct}%`);

  const hasPreset = state.paperFilter !== "none";
  els.filterGrid.querySelectorAll(".filter-card").forEach((card) => {
    card.classList.toggle("active", card.dataset.filter === state.paperFilter);
  });

  els.filterOpacityWrap.classList.toggle("disabled", !hasPreset);
  els.opacityBox.classList.toggle("active", hasPreset);
  els.filterOpacitySlider.disabled = !hasPreset;
  els.filterOpacityBadge.textContent = `${opPct}%`;
  els.filterOpacityBadge.classList.toggle("manual", hasPreset);

  const cVal = Number(els.sliderContrast.value);
  const bVal = Number(els.sliderBrightness.value);
  const shVal = Number(els.sliderShadows.value);
  const satVal = Number(els.sliderSaturation.value);

  state.filterContrast = cVal / 100;
  state.filterBrightness = bVal / 100;
  state.filterShadows = shVal / 100;
  state.filterSaturation = satVal / 100;

  syncBipolarSlider(els.sliderContrast, els.badgeContrast, els.cardContrast, cVal);
  syncBipolarSlider(els.sliderBrightness, els.badgeBrightness, els.cardBrightness, bVal);
  syncBipolarSlider(els.sliderShadows, els.badgeShadows, els.cardShadows, shVal);
  syncBipolarSlider(els.sliderSaturation, els.badgeSaturation, els.cardSaturation, satVal);

  const anyActive = hasPreset || cVal !== 0 || bVal !== 0 || shVal !== 0 || satVal !== 0;
  els.btnFilterReset.disabled = !anyActive;
}

function renderActivePreview() {
  const src = state.previews[state.activeTab];
  if (src) {
    els.previewImg.src = src;
    els.previewImg.classList.remove("hidden");
    els.emptyState.classList.add("hidden");
  } else {
    els.previewImg.classList.add("hidden");
    els.emptyState.classList.remove("hidden");
  }
}

function syncTabUI() {
  document.querySelectorAll(".tab").forEach((t) => {
    t.classList.toggle("active", t.dataset.tab === state.activeTab);
  });
}

function clearUploadedFile() {
  state.file = null;
  state.paperId = null;
  state.totalLines = null;
  state.previews = { result: null, lines: null, paper: null };
  els.fileInput.value = "";
  els.fileName.textContent = "Pilih atau seret foto kertas (JPG / PNG)";
  els.fileName.removeAttribute("title");
  els.dropzone.classList.remove("has-file");
  els.statsBar.classList.add("hidden");
  renderActivePreview();
  syncStartLineControls();
  updateButtons();
  updateProgressiveReveal();
  // Jika filter tab aktif, kembalikan ke control panel
  if (state.leftTab === "filter") {
    switchLeftTab("controls");
  }
}

function openNotPaperModal(reasonText) {
  if (els.notPaperReason) {
    els.notPaperReason.textContent = reasonText || "";
  }
  els.notPaperModal.classList.remove("hidden");
}

function closeNotPaperModal() {
  els.notPaperModal.classList.add("hidden");
}

function setFile(file) {
  if (!file) return;
  state.file = file;
  state.paperId = null;
  state.totalLines = null;
  els.fileName.textContent = file.name;
  els.fileName.title = file.name;
  els.dropzone.classList.add("has-file");
  syncStartLineControls();
  updateButtons();
  updateProgressiveReveal();

  const reader = new FileReader();
  reader.onload = (e) => {
    if (state.file !== file) return;
    state.previews.result = e.target.result;
    if (!els.textInput.value.trim()) {
      state.activeTab = "lines";
      syncTabUI();
    }
    renderActivePreview();
  };
  reader.readAsDataURL(file);

  detectPaper(true);
}

// ── API Calls ────────────────────────────────────────────────────────────────

function getMaxStartLine() {
  return Number.isFinite(state.totalLines) && state.totalLines >= 1 ? state.totalLines : 200;
}

let startLineFeedbackTimer = null;

function flashStartLineLimit(msg) {
  if (els.startLineStepper) {
    els.startLineStepper.classList.add("limit-hit");
    setTimeout(() => els.startLineStepper && els.startLineStepper.classList.remove("limit-hit"), 340);
  }
  if (els.startLineFeedback) {
    els.startLineFeedback.textContent = msg;
    els.startLineFeedback.classList.remove("hidden");
    clearTimeout(startLineFeedbackTimer);
    startLineFeedbackTimer = setTimeout(() => {
      if (els.startLineFeedback) els.startLineFeedback.classList.add("hidden");
    }, 2200);
  }
}

function clampStartLine(rawVal) {
  const maxL = getMaxStartLine();
  const parsed = parseInt(String(rawVal ?? "").trim(), 10);
  if (!Number.isFinite(parsed)) {
    const defVal = state.mode === "blank" ? 1 : 2;
    return Math.max(1, Math.min(defVal, maxL));
  }
  return Math.max(1, Math.min(parsed, maxL));
}

function getStartLine() {
  return clampStartLine(els.startLineInput.value);
}

function syncStartLineControls() {
  const hasLimit = Number.isFinite(state.totalLines) && state.totalLines >= 1;
  const maxL = getMaxStartLine();
  const cur = clampStartLine(els.startLineInput.value);

  els.startLineInput.min = "1";
  els.startLineInput.max = String(maxL);

  if (hasLimit && els.startLineRange) {
    els.startLineRange.textContent = `(1–${state.totalLines})`;
    els.startLineRange.classList.remove("hidden");
  } else if (els.startLineRange) {
    els.startLineRange.textContent = "";
    els.startLineRange.classList.add("hidden");
  }

  if (els.btnLineDec) els.btnLineDec.disabled = cur <= 1;
  if (els.btnLineInc) els.btnLineInc.disabled = cur >= maxL;
}

async function detectPaper(showSpinner = true) {
  if (!state.file) return;
  showError(null);
  state.detectInFlight = true;
  if (showSpinner) setDetectLoading(true);

  try {
    const fd = new FormData();
    fd.append("file", state.file);
    fd.append("mode", state.mode);
    fd.append("start_line", String(getStartLine()));

    const res = await fetch("/api/detect-paper", { method: "POST", body: fd });
    const data = await res.json();
    if (!res.ok) {
      if (data && data.code === "NOT_A_PAPER") {
        clearUploadedFile();
        openNotPaperModal(data.detail);
        return;
      }
      throw new Error(data.detail || "Gagal deteksi kertas");
    }

    state.paperId = data.paper_id;
    state.totalLines = Number(data.total_lines) || null;
    if (state.totalLines && data.start_line) {
      els.startLineInput.value = String(data.start_line);
    }
    syncStartLineControls();

    state.previews.lines = `data:image/png;base64,${data.line_preview_b64}`;
    state.previews.paper = `data:image/png;base64,${data.paper_preview_b64}`;

    els.statsBar.classList.remove("hidden");
    els.statLines.textContent = `Baris terdeteksi: ${data.total_lines} (mulai #${data.start_line})`;
    els.statConf.textContent = `${(data.paper_method || "cv").toUpperCase()} · ${Math.round(data.paper_confidence * 100)}%`;
    els.statStyle.textContent = `Mode: ${state.mode}`;

    updateButtons();
    updateProgressiveReveal();

    if (els.textInput.value.trim() || state.livePending || hasCustomFilterActive()) {
      state.activeTab = "result";
      syncTabUI();
      triggerLiveRender(0);
    } else if (showSpinner) {
      state.activeTab = "lines";
      syncTabUI();
      renderActivePreview();
    }
  } catch (err) {
    showError(err.message);
  } finally {
    state.detectInFlight = false;
    if (showSpinner) setDetectLoading(false);
  }
}

// Coalescing realtime pump: tidak membatalkan request yang sedang jalan sehingga
// hasil di panel kanan terus diperbarui mulus setiap ketikan & klik kontrol.
function triggerLiveRender(delayMs = 45) {
  if (!state.paperId) {
    if (state.file && state.detectInFlight) {
      state.livePending = true;
    }
    return;
  }

  if (state.liveTimer) {
    clearTimeout(state.liveTimer);
    state.liveTimer = null;
  }

  if (delayMs <= 0) {
    flushLiveRender();
  } else {
    state.liveTimer = setTimeout(() => {
      state.liveTimer = null;
      flushLiveRender();
    }, delayMs);
  }
}

function getEffectiveSeed() {
  const raw = els.seedInput.value.trim();
  return raw !== "" ? raw : String(state.implicitSeed);
}

function appendFilterParams(fd) {
  fd.append("paper_filter", state.paperFilter);
  fd.append("filter_opacity", String(state.filterOpacity));
  fd.append("filter_contrast", String(state.filterContrast));
  fd.append("filter_brightness", String(state.filterBrightness));
  fd.append("filter_shadows", String(state.filterShadows));
  fd.append("filter_saturation", String(state.filterSaturation));
}

async function flushLiveRender() {
  if (!state.paperId) return;

  if (state.liveInFlight) {
    state.livePending = true;
    return;
  }

  state.liveInFlight = true;
  state.livePending = false;
  setLiveSyncing(true);
  showError(null);

  try {
    const fd = new FormData();
    fd.append("paper_id", state.paperId);
    fd.append("text", els.textInput.value);
    fd.append("style_name", state.styleName);
    fd.append("ink_color", state.inkColor);
    fd.append("ink_weight", state.inkWeight);
    fd.append("chaos", String(state.chaos));
    appendFilterParams(fd);
    fd.append("start_line", String(getStartLine()));
    fd.append("seed", getEffectiveSeed());

    const res = await fetch("/api/render-live", {
      method: "POST",
      body: fd,
    });
    const data = await res.json();
    if (!res.ok) {
      if (res.status === 404 && state.file) {
        state.liveInFlight = false;
        await detectPaper(false);
        return;
      }
      throw new Error(data.detail || "Gagal render live");
    }

    state.previews.result = `data:image/jpeg;base64,${data.preview_b64}`;
    if (state.activeTab !== "result") {
      state.activeTab = "result";
      syncTabUI();
    }
    renderActivePreview();

    els.statsBar.classList.remove("hidden");
    els.statLines.textContent = `Baris: ${data.lines_filled} / ${data.lines_detected}`;
    els.statConf.textContent = `${(data.paper_method || "cv").toUpperCase()} · ${Math.round(data.paper_confidence * 100)}%`;
    const chaosLabel = state.chaosAuto ? "Auto" : `${Math.round(state.chaos * 100)}%`;
    const filterInfo =
      state.paperFilter !== "none"
        ? ` · ${FILTER_LABELS[state.paperFilter] || state.paperFilter}`
        : hasCustomFilterActive()
          ? " · Filter Kustom"
          : "";
    els.statStyle.textContent = `Style: ${data.style_used} · ${data.ink_weight || state.inkWeight} · Acak ${chaosLabel}${filterInfo}`;
  } catch (err) {
    showError(err.message);
  } finally {
    state.liveInFlight = false;
    if (state.livePending) {
      state.livePending = false;
      flushLiveRender();
    } else {
      setLiveSyncing(false);
    }
  }
}

const FORMAT_ORDER = ["png", "jpg", "pdf"];

function getSelectedFormats() {
  return FORMAT_ORDER.filter((fmt) => state.downloadFormats.has(fmt));
}

function syncDownloadFormatUI() {
  const selected = getSelectedFormats();
  const count = selected.length;

  els.formatGrid.querySelectorAll(".format-card").forEach((card) => {
    const isActive = state.downloadFormats.has(card.dataset.format);
    card.classList.toggle("active", isActive);
    card.setAttribute("aria-pressed", isActive ? "true" : "false");
  });

  els.formatCounter.textContent = `${count}/3`;
  els.formatCounter.classList.toggle("active", count > 0);

  if (count === 0) {
    els.btnConfirmDownload.disabled = true;
    els.btnConfirmDownload.textContent = "Pilih Format";
    els.downloadModeHint.textContent =
      "Pilih 1 format untuk file langsung, atau lebih dari 1 untuk diunduh sebagai arsip ZIP.";
  } else if (count === 1) {
    const ext = selected[0];
    els.btnConfirmDownload.disabled = false;
    els.btnConfirmDownload.textContent = `Download ${ext.toUpperCase()}`;
    els.downloadModeHint.textContent =
      `Siap mengunduh 1 file format .${ext} (klik format lain untuk gabung ke ZIP).`;
  } else {
    const names = selected.map((f) => f.toUpperCase()).join(" + ");
    els.btnConfirmDownload.disabled = false;
    els.btnConfirmDownload.textContent = `Download ZIP (${count} File)`;
    els.downloadModeHint.textContent =
      `Format terpilih (${names}) akan dikemas menjadi 1 arsip .zip.`;
  }
}

function showDownloadError(msg) {
  if (!msg) {
    els.downloadErrorBox.classList.add("hidden");
    els.downloadErrorBox.textContent = "";
    return;
  }
  els.downloadErrorBox.textContent = msg;
  els.downloadErrorBox.classList.remove("hidden");
}

function openDownloadModal() {
  if (!state.paperId && !state.file) return;
  showDownloadError(null);
  state.downloadFormats.clear();
  syncDownloadFormatUI();
  els.downloadModal.classList.remove("hidden");
}

function closeDownloadModal() {
  if (state.downloadInFlight) return;
  els.downloadModal.classList.add("hidden");
}

async function downloadAsImage() {
  if (!state.paperId && !state.file) return;
  if (state.downloadInFlight) return;

  const selected = getSelectedFormats();
  if (selected.length === 0) return;

  showError(null);
  showDownloadError(null);
  state.downloadInFlight = true;

  els.btnConfirmDownload.disabled = true;
  els.btnCancelDownload.disabled = true;
  els.btnCloseDownload.disabled = true;
  els.btnConfirmDownload.textContent =
    selected.length >= 2 ? "Menyiapkan ZIP..." : "Menyiapkan file...";

  let ok = false;
  try {
    const fd = new FormData();
    if (state.paperId) {
      fd.append("paper_id", state.paperId);
    } else if (state.file) {
      fd.append("file", state.file);
    }
    fd.append("text", els.textInput.value);
    fd.append("style_name", state.styleName);
    fd.append("ink_color", state.inkColor);
    fd.append("ink_weight", state.inkWeight);
    fd.append("chaos", String(state.chaos));
    appendFilterParams(fd);
    fd.append("paper_mode", state.mode);
    fd.append("start_line", String(getStartLine()));
    fd.append("formats", selected.join(","));
    fd.append("seed", getEffectiveSeed());

    const res = await fetch("/api/render", { method: "POST", body: fd });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Gagal export hasil");

    let ext;
    let url;
    if (selected.length >= 2) {
      ext = "zip";
      url = data.download_zip;
    } else {
      ext = selected[0];
      url = ext === "png" ? data.download_png : ext === "pdf" ? data.download_pdf : data.download_jpg;
    }
    if (!url) throw new Error(`File format ${ext.toUpperCase()} tidak tersedia dari server.`);

    const a = document.createElement("a");
    a.href = url;
    a.download = `handwriting.${ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    ok = true;
  } catch (err) {
    showDownloadError(err.message);
  } finally {
    state.downloadInFlight = false;
    els.btnCancelDownload.disabled = false;
    els.btnCloseDownload.disabled = false;
    syncDownloadFormatUI();
    updateButtons();
    if (ok) closeDownloadModal();
  }
}

// ── Events ───────────────────────────────────────────────────────────────────

els.tabBtnControls.addEventListener("click", () => switchLeftTab("controls"));
els.tabBtnFilter.addEventListener("click", () => {
  if (els.tabBtnFilter.disabled) return;
  switchLeftTab("filter");
});

els.filterGrid.addEventListener("click", (e) => {
  const card = e.target.closest(".filter-card");
  if (!card) return;
  const nextFilter = card.dataset.filter;
  state.paperFilter = nextFilter;
  if (nextFilter !== "none" && Number(els.filterOpacitySlider.value) === 0) {
    els.filterOpacitySlider.value = "100";
  }
  updateFilterUI();
  triggerLiveRender(0);
});

els.filterOpacitySlider.addEventListener("input", () => {
  if (state.paperFilter === "none") return;
  updateFilterUI();
  triggerLiveRender(35);
});

[
  els.sliderContrast,
  els.sliderBrightness,
  els.sliderShadows,
  els.sliderSaturation,
].forEach((sliderEl) => {
  sliderEl.addEventListener("input", () => {
    updateFilterUI();
    triggerLiveRender(35);
  });
});

els.btnFilterReset.addEventListener("click", () => {
  state.paperFilter = "none";
  els.filterOpacitySlider.value = "100";
  els.sliderContrast.value = "0";
  els.sliderBrightness.value = "0";
  els.sliderShadows.value = "0";
  els.sliderSaturation.value = "0";
  updateFilterUI();
  triggerLiveRender(0);
});

els.dropzone.addEventListener("click", () => els.fileInput.click());
els.fileInput.addEventListener("change", (e) => setFile(e.target.files[0]));

els.dropzone.addEventListener("dragover", (e) => {
  e.preventDefault();
  els.dropzone.classList.add("dragover");
});
els.dropzone.addEventListener("dragleave", () => {
  els.dropzone.classList.remove("dragover");
});
els.dropzone.addEventListener("drop", (e) => {
  e.preventDefault();
  els.dropzone.classList.remove("dragover");
  setFile(e.dataTransfer.files[0]);
});

els.modeGroup.addEventListener("click", (e) => {
  const btn = e.target.closest(".pill");
  if (!btn) return;
  state.mode = btn.dataset.mode;
  els.modeGroup.querySelectorAll(".pill").forEach((p) => p.classList.remove("active"));
  btn.classList.add("active");
  els.startLineInput.value = String(clampStartLine(state.mode === "blank" ? 1 : 2));
  syncStartLineControls();
  if (state.file) detectPaper(true);
});

function applyValidatedStartLine(nextVal, triggerDetect = true) {
  const maxL = getMaxStartLine();
  const parsed = parseInt(String(nextVal), 10);
  if (Number.isFinite(parsed) && state.totalLines && parsed > state.totalLines) {
    flashStartLineLimit(`Maksimal ${state.totalLines} baris terdeteksi pada kertas ini.`);
  } else if (Number.isFinite(parsed) && parsed < 1) {
    flashStartLineLimit("Baris mulai minimal baris ke-1.");
  }

  const clamped = Math.max(1, Math.min(Number.isFinite(parsed) ? parsed : 1, maxL));
  els.startLineInput.value = String(clamped);
  syncStartLineControls();

  if (triggerDetect && state.file) {
    if (els.textInput.value.trim()) {
      triggerLiveRender(40);
    }
    detectPaper(false);
  }
}

els.startLineInput.addEventListener("keydown", (e) => {
  if (["e", "E", "+", "-", ".", ","].includes(e.key)) {
    e.preventDefault();
  }
});

els.startLineInput.addEventListener("input", () => {
  const raw = els.startLineInput.value.trim();
  if (raw === "") {
    syncStartLineControls();
    return;
  }
  const maxL = getMaxStartLine();
  const num = parseInt(raw, 10);
  if (!Number.isFinite(num) || num < 1) {
    applyValidatedStartLine(1, true);
    return;
  }
  if (num > maxL) {
    applyValidatedStartLine(maxL, true);
    return;
  }
  syncStartLineControls();
  if (state.file) {
    if (els.textInput.value.trim()) {
      triggerLiveRender(40);
    }
    detectPaper(false);
  }
});

els.startLineInput.addEventListener("blur", () => {
  const raw = els.startLineInput.value.trim();
  const fallback = state.mode === "blank" ? 1 : 2;
  applyValidatedStartLine(raw === "" ? fallback : raw, true);
});

if (els.btnLineDec) {
  els.btnLineDec.addEventListener("click", () => {
    const cur = getStartLine();
    if (cur <= 1) {
      flashStartLineLimit("Baris mulai minimal baris ke-1.");
      return;
    }
    applyValidatedStartLine(cur - 1, true);
  });
}

if (els.btnLineInc) {
  els.btnLineInc.addEventListener("click", () => {
    const cur = getStartLine();
    const maxL = getMaxStartLine();
    if (cur >= maxL) {
      flashStartLineLimit(
        state.totalLines
          ? `Maksimal ${state.totalLines} baris terdeteksi pada kertas ini.`
          : `Batas sementara ${maxL} baris.`
      );
      return;
    }
    applyValidatedStartLine(cur + 1, true);
  });
}

els.weightGroup.addEventListener("click", (e) => {
  const btn = e.target.closest(".pill");
  if (!btn) return;
  state.inkWeight = btn.dataset.weight;
  els.weightGroup.querySelectorAll(".pill").forEach((p) => p.classList.remove("active"));
  btn.classList.add("active");
  triggerLiveRender(0);
});

els.textInput.addEventListener("input", () => {
  const lines = els.textInput.value ? els.textInput.value.split("\n").length : 0;
  els.lineCount.textContent = `${lines} baris`;
  updateButtons();
  updateProgressiveReveal();
  triggerLiveRender(45);
});

els.swatchRow.addEventListener("click", (e) => {
  const sw = e.target.closest(".swatch");
  if (!sw) return;
  state.inkColor = sw.dataset.color;
  els.inkPicker.value = state.inkColor;
  els.swatchRow.querySelectorAll(".swatch").forEach((s) => s.classList.remove("active"));
  sw.classList.add("active");
  triggerLiveRender(0);
});

els.inkPicker.addEventListener("input", (e) => {
  state.inkColor = e.target.value;
  els.swatchRow.querySelectorAll(".swatch").forEach((s) => s.classList.remove("active"));
  triggerLiveRender(45);
});

els.seedInput.addEventListener("input", () => {
  if (els.seedInput.value.trim() === "") {
    state.implicitSeed = Math.floor(Math.random() * 999999);
  }
  triggerLiveRender(55);
});

let randomSeedInFlight = false;

els.btnRandomSeed.addEventListener("click", async () => {
  if (state.chaosAuto) {
    // Auto aktif: acak seed sepenuhnya bebas 0..999999 seperti semula
    els.seedInput.value = Math.floor(Math.random() * 999999);
    triggerLiveRender(0);
    return;
  }

  if (randomSeedInFlight) return;
  randomSeedInFlight = true;
  try {
    const params = new URLSearchParams({
      chaos: String(state.chaos),
      style_name: state.styleName,
    });
    const res = await fetch(`/api/random-seed?${params.toString()}`);
    if (res.ok) {
      const data = await res.json();
      els.seedInput.value = data.seed;
    } else {
      els.seedInput.value = Math.floor(Math.random() * 999999);
    }
  } catch {
    els.seedInput.value = Math.floor(Math.random() * 999999);
  } finally {
    randomSeedInFlight = false;
  }
  triggerLiveRender(0);
});

els.btnChaosAuto.addEventListener("click", () => {
  state.chaosAuto = !state.chaosAuto;
  updateChaosUI();
  triggerLiveRender(0);
});

els.chaosSlider.addEventListener("input", () => {
  if (state.chaosAuto) return;
  updateChaosUI();
  triggerLiveRender(35);
});

els.btnDetect.addEventListener("click", () => detectPaper(true));
els.btnReloadPreview.addEventListener("click", () => {
  if (!state.file) return;
  if (state.activeTab === "result" && els.textInput.value.trim() && state.paperId) {
    triggerLiveRender(0);
  } else {
    detectPaper(true);
  }
});
els.btnDownload.addEventListener("click", openDownloadModal);
els.formatGrid.addEventListener("click", (e) => {
  const card = e.target.closest(".format-card");
  if (!card) return;
  const fmt = card.dataset.format;
  if (state.downloadFormats.has(fmt)) {
    state.downloadFormats.delete(fmt);
  } else {
    state.downloadFormats.add(fmt);
  }
  syncDownloadFormatUI();
});
els.btnConfirmDownload.addEventListener("click", downloadAsImage);
els.btnCancelDownload.addEventListener("click", closeDownloadModal);
els.btnCloseDownload.addEventListener("click", closeDownloadModal);
els.downloadModal.addEventListener("click", (e) => {
  if (e.target === els.downloadModal) closeDownloadModal();
});

els.previewTabs.addEventListener("click", (e) => {
  const tab = e.target.closest(".tab");
  if (!tab) return;
  state.activeTab = tab.dataset.tab;
  syncTabUI();
  renderActivePreview();
});

// ── Modal Petunjuk & Animasi Mengetik Live ───────────────────────────────────

let demoStopFlag = false;
let demoTimers = [];

function clearDemoTimers() {
  demoTimers.forEach((id) => clearTimeout(id));
  demoTimers = [];
}

function demoWait(ms) {
  return new Promise((resolve) => {
    const id = setTimeout(resolve, ms);
    demoTimers.push(id);
  });
}

function setActiveGuideStep(stepIdx) {
  document.querySelectorAll(".guide-step").forEach((el) => {
    el.classList.toggle("active", Number(el.dataset.step) === stepIdx);
  });
}

function buildOrganicCharSpan(ch, seedJitter) {
  const span = document.createElement("span");
  span.className = "demo-ch";
  span.textContent = ch;
  // Variasi kecil per karakter agar tampak seperti tulisan tangan nyata di demo
  const rot = ((Math.sin(seedJitter * 12.9898) * 43758.5453) % 1) * 10 - 5;
  const dy = ((Math.sin(seedJitter * 78.233) * 19341.13) % 1) * 2.4 - 1.2;
  const sx = 0.93 + Math.abs(Math.sin(seedJitter * 3.1)) * 0.14;
  const sy = 0.93 + Math.abs(Math.cos(seedJitter * 5.7)) * 0.14;
  span.style.setProperty("--rot", `${rot.toFixed(1)}deg`);
  span.style.setProperty("--dy", `${dy.toFixed(1)}px`);
  span.style.setProperty("--sx", sx.toFixed(2));
  span.style.setProperty("--sy", sy.toFixed(2));
  return span;
}

function applyDemoLook(fontFamily, weightVal, colorHex, styleLabel, weightLabel, seedVal) {
  [els.demoInkRow1, els.demoInkRow2, els.demoInkRow3].forEach((row) => {
    row.style.fontFamily = fontFamily;
    row.style.fontWeight = weightVal;
    row.style.color = colorHex;
  });
  els.demoMetaStyle.textContent = styleLabel;
  els.demoMetaWeight.textContent = weightLabel;
  els.demoMetaSeed.textContent = String(seedVal);
  els.demoChip.textContent = `${styleLabel} · ${weightLabel}`;
}

async function runGuideDemoLoop() {
  demoStopFlag = false;
  const lines = [
    "Catatan Praktikum MPTI",
    "Setiap huruf otomatis",
    "mengikuti garis kertas!",
  ];

  while (!demoStopFlag) {
    // Reset kanvas demo
    els.demoTypedSource.textContent = "";
    els.demoInkRow1.innerHTML = "";
    els.demoInkRow2.innerHTML = "";
    els.demoInkRow3.innerHTML = "";

    setActiveGuideStep(1);
    els.demoPhaseLabel.textContent = "Ketik = Muncul Realtime";
    applyDemoLook('"HWCasual", cursive', "400", "#141450", "Casual", "Normal", 48219);

    const rowEls = [els.demoInkRow1, els.demoInkRow2, els.demoInkRow3];
    let charCounter = 1;

    for (let r = 0; r < lines.length; r++) {
      if (demoStopFlag) return;
      const lineStr = lines[r];
      for (let i = 0; i < lineStr.length; i++) {
        if (demoStopFlag) return;
        const ch = lineStr[i];
        els.demoTypedSource.textContent =
          r === 0 ? lineStr.slice(0, i + 1) : `${lines[r - 1].slice(0, 10)}... ${lineStr.slice(0, i + 1)}`;
        rowEls[r].appendChild(buildOrganicCharSpan(ch, charCounter++));
        await demoWait(55);
      }
      await demoWait(160);
    }

    if (demoStopFlag) return;
    setActiveGuideStep(2);

    // Demo ubah gaya ke Cursive
    els.demoPhaseLabel.textContent = "Ubah Gaya Seketika";
    applyDemoLook('"HWCursive", cursive', "400", "#141450", "Cursive", "Normal", 48219);
    await demoWait(1100);
    if (demoStopFlag) return;

    // Demo ubah ketebalan ke Bold + warna Hitam
    els.demoPhaseLabel.textContent = "Ubah Ketebalan & Warna";
    applyDemoLook('"HWCursive", cursive', "700", "#111111", "Cursive", "Bold", 48219);
    await demoWait(1100);
    if (demoStopFlag) return;

    // Demo acak seed (bentuk ulang semua huruf)
    els.demoPhaseLabel.textContent = "Acak Seed Variasi";
    applyDemoLook('"HWNeat", cursive', "400", "#141450", "Neat", "Tipis", 793104);
    await demoWait(1300);
    if (demoStopFlag) return;

    setActiveGuideStep(3);
    els.demoPhaseLabel.textContent = "Siap Download PNG / JPG / PDF";
    await demoWait(1200);
  }
}

function openGuideModal() {
  els.guideModal.classList.remove("hidden");
  clearDemoTimers();
  runGuideDemoLoop();
}

function closeGuideModal() {
  demoStopFlag = true;
  clearDemoTimers();
  els.guideModal.classList.add("hidden");
}

els.btnHelp.addEventListener("click", openGuideModal);
els.btnCloseGuide.addEventListener("click", closeGuideModal);
els.btnStartWriting.addEventListener("click", closeGuideModal);
els.guideModal.addEventListener("click", (e) => {
  if (e.target === els.guideModal) closeGuideModal();
});
els.btnCloseNotPaper.addEventListener("click", closeNotPaperModal);
els.btnOkNotPaper.addEventListener("click", closeNotPaperModal);
els.notPaperModal.addEventListener("click", (e) => {
  if (e.target === els.notPaperModal) closeNotPaperModal();
});

// Alert modal listeners
if (els.btnCloseAlert) els.btnCloseAlert.addEventListener("click", closeAlertModal);
if (els.btnOkAlert) els.btnOkAlert.addEventListener("click", closeAlertModal);
if (els.alertModal) {
  els.alertModal.addEventListener("click", (e) => {
    if (e.target === els.alertModal) closeAlertModal();
  });
}

// ── Modal About Me (macOS Controls + Interaksi Profil) ───────────────────────

function openAboutModal() {
  if (!els.aboutModal) return;
  els.aboutModal.classList.remove("hidden");
}

function closeAboutModal() {
  if (!els.aboutModal) return;
  els.aboutModal.classList.add("hidden");
  if (els.aboutModalCard) {
    els.aboutModalCard.classList.remove("is-compact", "is-expanded");
  }
}

if (els.btnAbout) els.btnAbout.addEventListener("click", openAboutModal);
if (els.macBtnClose) els.macBtnClose.addEventListener("click", closeAboutModal);
if (els.aboutModal) {
  els.aboutModal.addEventListener("click", (e) => {
    if (e.target === els.aboutModal) closeAboutModal();
  });
}
if (els.macBtnMin && els.aboutModalCard) {
  els.macBtnMin.addEventListener("click", () => {
    els.aboutModalCard.classList.toggle("is-compact");
  });
}
if (els.macBtnMax && els.aboutModalCard) {
  els.macBtnMax.addEventListener("click", () => {
    els.aboutModalCard.classList.toggle("is-expanded");
  });
}

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    if (els.alertModal && !els.alertModal.classList.contains("hidden")) {
      closeAlertModal();
    } else if (!els.notPaperModal.classList.contains("hidden")) {
      closeNotPaperModal();
    } else if (els.aboutModal && !els.aboutModal.classList.contains("hidden")) {
      closeAboutModal();
    } else if (!els.guideModal.classList.contains("hidden")) {
      closeGuideModal();
    } else if (!els.downloadModal.classList.contains("hidden")) {
      closeDownloadModal();
    }
  }
});

init();
