const MAX_PAGES = 25;
const MAX_TEXT_CHARS = 15000;
let pageUidSeq = 0;

function defaultFilterState() {
  return {
    paperFilter: "none",
    opacity: 1.0,
    contrast: 0.0,
    brightness: 0.0,
    shadows: 0.0,
    saturation: 0.0,
  };
}

function cloneFilter(src) {
  const f = src || defaultFilterState();
  return {
    paperFilter: f.paperFilter || "none",
    opacity: Number.isFinite(f.opacity) ? f.opacity : 1.0,
    contrast: Number.isFinite(f.contrast) ? f.contrast : 0.0,
    brightness: Number.isFinite(f.brightness) ? f.brightness : 0.0,
    shadows: Number.isFinite(f.shadows) ? f.shadows : 0.0,
    saturation: Number.isFinite(f.saturation) ? f.saturation : 0.0,
  };
}

function createBlankPage(defaultStyleName = "casual", sharedFilter = null) {
  return {
    id: `page_${++pageUidSeq}`,
    file: null,
    fileName: "",
    paperId: null,
    totalLines: null,
    mode: "auto",
    cropMode: "auto",
    startLine: 2,
    text: "",
    styleName: defaultStyleName,
    inkWeight: "normal",
    inkColor: "#141450",
    tableBorder: "grid",
    seedInput: "",
    implicitSeed: Math.floor(Math.random() * 999999),
    chaosAuto: true,
    chaosSliderVal: 65,
    chaos: 1.0,
    filter: sharedFilter ? cloneFilter(sharedFilter) : defaultFilterState(),
    activeTab: "result",
    previews: {
      result: null,
      lines: null,
      paper: null,
    },
    stats: null,
    _detectInFlight: false,
    _liveInFlight: false,
    _livePending: false,
    _liveTimer: null,
  };
}

const initialPage = createBlankPage("casual");

const state = {
  pages: [initialPage],
  activePageId: initialPage.id,
  defaultStyleName: "casual",
  stylesAll: [],
  moreStyleIds: new Set(),
  styleNameById: {},
  leftTab: "controls",
  applyFilterAll: false,
  globalFilter: defaultFilterState(),
  watermarkEnabled: true,
  downloadFormats: new Set(),
  downloadInFlight: false,
  draggedPageId: null,
};

function getPageById(pageId) {
  return state.pages.find((p) => p.id === pageId) || null;
}

function getActivePage() {
  return getPageById(state.activePageId) || state.pages[0];
}

function getReadyPagesForExport() {
  return state.pages.filter((p) => Boolean(p.paperId || p.file));
}

const els = {
  btnAbout: document.getElementById("btn-about"),
  btnHelp: document.getElementById("btn-help"),
  btnHwSecret: document.getElementById("btn-hw-secret"),
  watermarkModal: document.getElementById("watermark-modal"),
  watermarkModalCard: document.getElementById("watermark-modal-card"),
  wmBtnClose: document.getElementById("wm-btn-close"),
  watermarkToggle: document.getElementById("watermark-toggle"),
  watermarkStateText: document.getElementById("watermark-state-text"),
  tabBtnControls: document.getElementById("tab-btn-controls"),
  tabBtnFilter: document.getElementById("tab-btn-filter"),
  tabBtnMore: document.getElementById("tab-btn-more"),
  paneControls: document.getElementById("pane-controls"),
  paneFilter: document.getElementById("pane-filter"),
  paneMore: document.getElementById("pane-more"),
  applyFilterAllRow: document.getElementById("filter-apply-all-row"),
  chkApplyFilterAll: document.getElementById("chk-apply-filter-all"),
  applyAllHint: document.getElementById("apply-all-hint"),
  applyAllBadge: document.getElementById("apply-all-badge"),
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
  morePageCount: document.getElementById("more-page-count"),
  btnMoreReload: document.getElementById("btn-more-reload"),
  moreGrid: document.getElementById("more-grid"),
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
  cropGroup: document.getElementById("crop-group"),
  startLineStepper: document.getElementById("start-line-stepper"),
  startLineInput: document.getElementById("start-line-input"),
  startLineRange: document.getElementById("start-line-range"),
  startLineFeedback: document.getElementById("start-line-feedback"),
  btnLineDec: document.getElementById("btn-line-dec"),
  btnLineInc: document.getElementById("btn-line-inc"),
  btnDetect: document.getElementById("btn-detect"),
  textInput: document.getElementById("text-input"),
  btnOpenTableInline: document.getElementById("btn-open-table-inline"),
  btnOpenTablePopup: document.getElementById("btn-open-table-popup"),
  tableDetectedBar: document.getElementById("table-detected-bar"),
  tableDetectedLabel: document.getElementById("table-detected-label"),
  tableBorderGroup: document.getElementById("table-border-group"),
  tableModalBorderGroup: document.getElementById("table-modal-border-group"),
  tableBuilderModal: document.getElementById("table-builder-modal"),
  btnCloseTableModal: document.getElementById("btn-close-table-modal"),
  btnCancelTableModal: document.getElementById("btn-cancel-table-modal"),
  btnInsertTable: document.getElementById("btn-insert-table"),
  tablePasteInput: document.getElementById("table-paste-input"),
  tablePasteStatus: document.getElementById("table-paste-status"),
  btnTblAddRow: document.getElementById("btn-tbl-add-row"),
  btnTblDelRow: document.getElementById("btn-tbl-del-row"),
  btnTblAddCol: document.getElementById("btn-tbl-add-col"),
  btnTblDelCol: document.getElementById("btn-tbl-del-col"),
  btnTblReset: document.getElementById("btn-tbl-reset"),
  tableBuilderDim: document.getElementById("table-builder-dim"),
  tableBuilderGrid: document.getElementById("table-builder-grid"),
  btnExpandText: document.getElementById("btn-expand-text"),
  textEditorModal: document.getElementById("text-editor-modal"),
  textEditorTextarea: document.getElementById("text-editor-textarea"),
  btnCloseTextEditor: document.getElementById("btn-close-text-editor"),
  btnDoneTextEditor: document.getElementById("btn-done-text-editor"),
  btnClearTextEditor: document.getElementById("btn-clear-text-editor"),
  textEditorLines: document.getElementById("text-editor-lines"),
  textEditorChars: document.getElementById("text-editor-chars"),
  textEditorSync: document.getElementById("text-editor-sync"),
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
  downloadProgressModal: document.getElementById("download-progress-modal"),
  dlProgCard: document.getElementById("dl-prog-card"),
  dlProgTitle: document.getElementById("dl-prog-title"),
  dlProgMsg: document.getElementById("dl-prog-msg"),
  dlProgPct: document.getElementById("dl-prog-pct"),
  dlProgTrack: document.getElementById("dl-prog-track"),
  dlProgFill: document.getElementById("dl-prog-fill"),
  dlProgMeta: document.getElementById("dl-prog-meta"),
  dlProgStage: document.getElementById("dl-prog-stage"),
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
  moreFontsModal: document.getElementById("more-fonts-modal"),
  moreFontsCard: document.getElementById("more-fonts-card"),
  moreFontsTitlebar: document.getElementById("more-fonts-titlebar"),
  moreFontsGrid: document.getElementById("more-styles-grid"),
  moreFontsBtnClose: document.getElementById("more-fonts-btn-close"),
  moreFontsBtnMin: document.getElementById("more-fonts-btn-min"),
  moreFontsBtnMax: document.getElementById("more-fonts-btn-max"),
  previewTabs: document.getElementById("preview-tabs"),
  previewStage: document.getElementById("preview-stage"),
  previewProgress: document.getElementById("preview-progress"),
  btnReloadPreview: document.getElementById("btn-reload-preview"),
  previewImg: document.getElementById("preview-img"),
  emptyState: document.getElementById("empty-state"),
  loadingOverlay: document.getElementById("loading-overlay"),
  loadingOverlayText: document.getElementById("loading-overlay-text"),
  liveBadge: document.getElementById("live-badge"),
  statsBar: document.getElementById("stats-bar"),
  statLines: document.getElementById("stat-lines"),
  statConf: document.getElementById("stat-conf"),
  statStyle: document.getElementById("stat-style"),
};

// ── Init & Splash Loader ─────────────────────────────────────────────────────

const pageLoaderEl = document.getElementById("page-loader");
let loaderDismissed = false;

function dismissPageLoader() {
  if (loaderDismissed || !pageLoaderEl) return;
  loaderDismissed = true;
  pageLoaderEl.classList.add("is-leaving");
  setTimeout(() => {
    pageLoaderEl.classList.add("hidden");
  }, 380);
}

async function init() {
  const loaderStart = performance.now();
  const safetyTimer = setTimeout(dismissPageLoader, 3500);

  state.watermarkEnabled = true;
  if (els.watermarkToggle) els.watermarkToggle.checked = true;
  syncWatermarkUI();
  syncDomFromActivePage();
  renderMoreGrid();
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

  try {
    await loadStyles();
  } finally {
    clearTimeout(safetyTimer);
    const elapsed = performance.now() - loaderStart;
    const remain = Math.max(0, 620 - elapsed);
    setTimeout(dismissPageLoader, remain);
  }
}

function createStyleCardEl(styleMeta, onPick) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "style-card";
  btn.dataset.style = styleMeta.id;
  if (styleMeta.description) btn.title = styleMeta.description;

  const titleEl = document.createElement("span");
  titleEl.className = "style-card-title";
  titleEl.textContent = styleMeta.name;

  const subEl = document.createElement("span");
  subEl.className = "style-card-sub";
  subEl.textContent = `Variasi: ${styleMeta.variation_level}`;

  btn.appendChild(titleEl);
  btn.appendChild(subEl);
  btn.addEventListener("click", onPick);
  return btn;
}

function selectStyleForActivePage(styleId) {
  const page = getActivePage();
  page.styleName = styleId;
  syncStyleSelectionUI(page);
  triggerLiveRenderForPage(page.id, 0);
}

function syncStyleSelectionUI(page = getActivePage()) {
  if (!page) return;
  const activeStyle = page.styleName;
  const isMoreStyle = state.moreStyleIds.has(activeStyle);

  if (els.styleGrid) {
    els.styleGrid.querySelectorAll(".style-card[data-style]").forEach((c) => {
      c.classList.toggle("active", c.dataset.style === activeStyle);
    });
    const moreBtn = document.getElementById("btn-more-styles");
    if (moreBtn) {
      moreBtn.classList.toggle("active", isMoreStyle);
      const subEl = moreBtn.querySelector(".style-card-sub");
      if (subEl) {
        subEl.textContent = isMoreStyle
          ? `Aktif: ${state.styleNameById[activeStyle] || activeStyle}`
          : `${state.moreStyleIds.size} font lainnya`;
      }
    }
  }

  if (els.moreFontsGrid) {
    els.moreFontsGrid.querySelectorAll(".style-card[data-style]").forEach((c) => {
      c.classList.toggle("active", c.dataset.style === activeStyle);
    });
  }
}

function renderStyleSkeletons(count = 6) {
  if (!els.styleGrid) return;
  els.styleGrid.innerHTML = "";
  for (let i = 0; i < count; i++) {
    const skel = document.createElement("div");
    skel.className = "style-card-skeleton";
    skel.setAttribute("aria-hidden", "true");
    skel.innerHTML = `<span class="skel-line skel-title"></span><span class="skel-line skel-sub"></span>`;
    els.styleGrid.appendChild(skel);
  }
}

async function loadStyles() {
  renderStyleSkeletons(6);
  try {
    const res = await fetch("/api/styles");
    const data = await res.json();
    const styles = data.styles || [];

    state.stylesAll = styles;
    state.moreStyleIds = new Set(
      styles.filter((s) => s.category === "more").map((s) => s.id)
    );
    state.styleNameById = {};
    styles.forEach((s) => {
      state.styleNameById[s.id] = s.name;
    });

    const primaryStyles = styles.filter((s) => s.category !== "more");
    const moreStyles = styles.filter((s) => s.category === "more");

    if (styles.length > 0) {
      state.defaultStyleName = (primaryStyles[0] || styles[0]).id;
      const curPage = getActivePage();
      if (!styles.some((s) => s.id === curPage.styleName)) {
        curPage.styleName = state.defaultStyleName;
      }
    }

    els.styleGrid.innerHTML = "";
    primaryStyles.forEach((s) => {
      const card = createStyleCardEl(s, () => selectStyleForActivePage(s.id));
      els.styleGrid.appendChild(card);
    });

    // Kotak kanan 'More' -> membuka floating window font dari folder fonts/More
    const moreBtn = document.createElement("button");
    moreBtn.type = "button";
    moreBtn.id = "btn-more-styles";
    moreBtn.className = "style-card style-card-more";
    moreBtn.innerHTML = `
      <span class="style-card-more-body">
        <span class="style-card-title">More</span>
        <span class="style-card-sub">${moreStyles.length} font lainnya</span>
      </span>
      <svg class="style-card-more-arrow" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
        <path d="M6 3.5L10.5 8 6 12.5" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
    `;
    moreBtn.addEventListener("click", toggleMoreFontsModal);
    els.styleGrid.appendChild(moreBtn);

    if (els.moreFontsGrid) {
      els.moreFontsGrid.innerHTML = "";
      moreStyles.forEach((s) => {
        const card = createStyleCardEl(s, () => selectStyleForActivePage(s.id));
        els.moreFontsGrid.appendChild(card);
      });
    }

    syncStyleSelectionUI(getActivePage());
  } catch {
    showError("Gagal memuat daftar style dari server.");
  }
}

// ── Error & Modal Helpers ────────────────────────────────────────────────────

function showError(msg) {
  if (!msg) return;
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

function openNotPaperModal(reasonText) {
  if (els.notPaperReason) {
    els.notPaperReason.textContent = reasonText || "";
  }
  els.notPaperModal.classList.remove("hidden");
}

function closeNotPaperModal() {
  els.notPaperModal.classList.add("hidden");
}

// ── Per-Page UI & Reveal Sync ────────────────────────────────────────────────

function canOpenFilterTab() {
  return Boolean(getActivePage().file);
}

function canOpenMoreTab() {
  return state.pages.length > 1 || Boolean(state.pages[0] && state.pages[0].file);
}

function updateProgressiveReveal() {
  const page = getActivePage();
  const hasFile = Boolean(page.file);
  const hasText = Boolean(page.text && page.text.trim());

  if (els.sectionText) {
    els.sectionText.classList.toggle("hidden", !hasFile);
  }
  if (els.sectionOptions) {
    els.sectionOptions.classList.toggle("hidden", !(hasFile && hasText));
  }

  const filterDisabled = !canOpenFilterTab();
  if (els.tabBtnFilter) {
    els.tabBtnFilter.disabled = filterDisabled;
    els.tabBtnFilter.classList.toggle("tab-disabled", filterDisabled);
  }
  if (filterDisabled && state.leftTab === "filter") {
    switchLeftTab("controls");
  }

  const moreDisabled = !canOpenMoreTab();
  if (els.tabBtnMore) {
    els.tabBtnMore.disabled = moreDisabled;
    els.tabBtnMore.classList.toggle("tab-disabled", moreDisabled);
  }
  if (moreDisabled && state.leftTab === "more") {
    switchLeftTab("controls");
  }
}

// ── Reusable Loading Helpers ─────────────────────────────────────────────────

function setButtonLoading(btn, isLoading, loadingLabel = null) {
  if (!btn) return;
  if (isLoading) {
    if (!btn.dataset.origHtml) {
      btn.dataset.origHtml = btn.innerHTML;
    }
    const label = loadingLabel !== null ? loadingLabel : btn.textContent.trim();
    btn.classList.add("is-loading");
    btn.disabled = true;
    btn.setAttribute("aria-busy", "true");
    btn.innerHTML = `<span class="spinner-sm" aria-hidden="true"></span>${label ? `<span>${label}</span>` : ""}`;
  } else {
    btn.classList.remove("is-loading");
    btn.removeAttribute("aria-busy");
    if (btn.dataset.origHtml !== undefined) {
      btn.innerHTML = btn.dataset.origHtml;
      delete btn.dataset.origHtml;
    }
  }
}

const DETECT_STAGE_MESSAGES = [
  "Membaca gambar...",
  "Meluruskan kertas...",
  "Mendeteksi garis...",
];
let detectStageTimers = [];

function stopDetectStageMessages() {
  detectStageTimers.forEach((id) => clearTimeout(id));
  detectStageTimers = [];
}

function startDetectStageMessages() {
  stopDetectStageMessages();
  if (!els.loadingOverlayText) return;
  els.loadingOverlayText.textContent = DETECT_STAGE_MESSAGES[0];
  detectStageTimers.push(
    setTimeout(() => {
      if (els.loadingOverlayText) els.loadingOverlayText.textContent = DETECT_STAGE_MESSAGES[1];
    }, 520),
    setTimeout(() => {
      if (els.loadingOverlayText) els.loadingOverlayText.textContent = DETECT_STAGE_MESSAGES[2];
    }, 1250)
  );
}

let liveSyncDelayTimer = null;

function _applyLiveSyncUI(visible) {
  if (els.liveBadge) els.liveBadge.classList.toggle("hidden", !visible);
  if (els.previewProgress) els.previewProgress.classList.toggle("hidden", !visible);
  if (els.previewStage) els.previewStage.classList.toggle("is-syncing", visible);
  if (els.textEditorSync) els.textEditorSync.classList.toggle("hidden", !visible);
  if (els.btnReloadPreview) {
    const page = getActivePage();
    const shouldSpin = Boolean(visible || (page && page._detectInFlight));
    els.btnReloadPreview.classList.toggle("is-spinning", shouldSpin);
  }
}

function setDetectLoading(on) {
  els.loadingOverlay.classList.toggle("hidden", !on);
  if (on) {
    startDetectStageMessages();
  } else {
    stopDetectStageMessages();
  }
  setButtonLoading(els.btnDetect, on, "Mendeteksi...");
  if (!on) {
    const page = getActivePage();
    els.btnDetect.disabled = !Boolean(page && page.file);
  }
  if (els.btnReloadPreview) {
    const page = getActivePage();
    const shouldSpin = Boolean(on || (page && page._liveInFlight));
    els.btnReloadPreview.classList.toggle("is-spinning", shouldSpin);
  }
}

function setLiveSyncing(on, immediate = false) {
  if (liveSyncDelayTimer) {
    clearTimeout(liveSyncDelayTimer);
    liveSyncDelayTimer = null;
  }
  if (!on) {
    _applyLiveSyncUI(false);
    return;
  }
  if (immediate) {
    _applyLiveSyncUI(true);
    return;
  }
  liveSyncDelayTimer = setTimeout(() => {
    liveSyncDelayTimer = null;
    const page = getActivePage();
    if (page && page._liveInFlight) {
      _applyLiveSyncUI(true);
    }
  }, 150);
}

function updateButtons() {
  const page = getActivePage();
  const hasFile = Boolean(page.file);
  const readySingle = Boolean(page.paperId && page.text && page.text.trim());
  const readyMulti = getReadyPagesForExport().some((p) => Boolean(p.paperId && p.text && p.text.trim()));

  els.btnDetect.disabled = !hasFile || Boolean(page._detectInFlight);
  els.btnReloadPreview.disabled = !hasFile;
  els.btnDownload.disabled = state.pages.length > 1 ? !readyMulti : !readySingle;
}

function updateChaosUI() {
  const page = getActivePage();
  els.chaosSlider.value = String(page.chaosSliderVal);
  const fillPct = ((page.chaosSliderVal - 25) / 75) * 100;
  els.chaosSlider.style.setProperty("--range-pct", `${fillPct}%`);

  if (page.chaosAuto) {
    page.chaos = 1.0;
    els.btnChaosAuto.classList.add("active");
    els.btnChaosAuto.setAttribute("aria-pressed", "true");
    els.chaosBox.classList.remove("manual");
    els.chaosSliderWrap.classList.add("disabled");
    els.chaosSlider.disabled = true;
    els.chaosSliderWrap.title = "Matikan tombol Auto untuk mengatur batas persentase acak";
    els.chaosValueBadge.textContent = "Bebas · 100%";
    els.chaosValueBadge.classList.remove("manual");
  } else {
    page.chaos = page.chaosSliderVal / 100;
    els.btnChaosAuto.classList.remove("active");
    els.btnChaosAuto.setAttribute("aria-pressed", "false");
    els.chaosBox.classList.add("manual");
    els.chaosSliderWrap.classList.remove("disabled");
    els.chaosSlider.disabled = false;
    els.chaosSliderWrap.title = "Geser untuk membatasi tingkat keacakan tulisan & penyaringan tombol Acak";
    const tag = page.chaosSliderVal <= 40 ? "Rapi" : page.chaosSliderVal <= 75 ? "Seimbang" : "Ekstrem";
    els.chaosValueBadge.textContent = `${page.chaosSliderVal}% · ${tag}`;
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
  let target = "controls";
  if (tabName === "filter" && canOpenFilterTab()) {
    target = "filter";
  } else if (tabName === "more" && canOpenMoreTab()) {
    target = "more";
  }
  state.leftTab = target;

  const isControls = target === "controls";
  const isFilter = target === "filter";
  const isMore = target === "more";

  els.tabBtnControls.classList.toggle("active", isControls);
  els.tabBtnFilter.classList.toggle("active", isFilter);
  if (els.tabBtnMore) els.tabBtnMore.classList.toggle("active", isMore);

  els.tabBtnControls.setAttribute("aria-selected", isControls ? "true" : "false");
  els.tabBtnFilter.setAttribute("aria-selected", isFilter ? "true" : "false");
  if (els.tabBtnMore) els.tabBtnMore.setAttribute("aria-selected", isMore ? "true" : "false");

  els.paneControls.classList.toggle("hidden", !isControls);
  els.paneFilter.classList.toggle("hidden", !isFilter);
  if (els.paneMore) els.paneMore.classList.toggle("hidden", !isMore);

  if (isMore) renderMoreGrid();
}

function hasCustomFilterActive(filterObj) {
  const f = filterObj || getActivePage().filter;
  return (
    f.paperFilter !== "none" ||
    Math.abs(f.contrast) > 0.005 ||
    Math.abs(f.brightness) > 0.005 ||
    Math.abs(f.shadows) > 0.005 ||
    Math.abs(f.saturation) > 0.005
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

function updateApplyAllUI() {
  if (!els.chkApplyFilterAll) return;
  els.chkApplyFilterAll.checked = state.applyFilterAll;
  if (els.applyFilterAllRow) {
    els.applyFilterAllRow.classList.toggle("checked", state.applyFilterAll);
  }
  if (els.applyAllBadge) {
    els.applyAllBadge.textContent = state.applyFilterAll ? "Semua kertas" : "Kertas ini";
  }
  if (els.applyAllHint) {
    els.applyAllHint.textContent = state.applyFilterAll
      ? `Filter diterapkan ke semua ${state.pages.length} kertas`
      : "Hanya diterapkan pada kertas yang sedang dibuka";
  }
}

function updateFilterUI() {
  const page = getActivePage();
  const f = page.filter;

  const opPct = Math.round((f.opacity ?? 1.0) * 100);
  els.filterOpacitySlider.value = String(opPct);
  els.filterOpacitySlider.style.setProperty("--range-pct", `${opPct}%`);

  const hasPreset = f.paperFilter !== "none";
  els.filterGrid.querySelectorAll(".filter-card").forEach((card) => {
    card.classList.toggle("active", card.dataset.filter === f.paperFilter);
  });

  els.filterOpacityWrap.classList.toggle("disabled", !hasPreset);
  els.opacityBox.classList.toggle("active", hasPreset);
  els.filterOpacitySlider.disabled = !hasPreset;
  els.filterOpacityBadge.textContent = `${opPct}%`;
  els.filterOpacityBadge.classList.toggle("manual", hasPreset);

  const cVal = Math.round((f.contrast ?? 0) * 100);
  const bVal = Math.round((f.brightness ?? 0) * 100);
  const shVal = Math.round((f.shadows ?? 0) * 100);
  const satVal = Math.round((f.saturation ?? 0) * 100);

  els.sliderContrast.value = String(cVal);
  els.sliderBrightness.value = String(bVal);
  els.sliderShadows.value = String(shVal);
  els.sliderSaturation.value = String(satVal);

  syncBipolarSlider(els.sliderContrast, els.badgeContrast, els.cardContrast, cVal);
  syncBipolarSlider(els.sliderBrightness, els.badgeBrightness, els.cardBrightness, bVal);
  syncBipolarSlider(els.sliderShadows, els.badgeShadows, els.cardShadows, shVal);
  syncBipolarSlider(els.sliderSaturation, els.badgeSaturation, els.cardSaturation, satVal);

  const anyActive = hasPreset || cVal !== 0 || bVal !== 0 || shVal !== 0 || satVal !== 0;
  els.btnFilterReset.disabled = !anyActive;
  updateApplyAllUI();
}

function renderActivePreview() {
  const page = getActivePage();
  const src = page.previews[page.activeTab];
  if (src) {
    els.previewImg.src = src;
    els.previewImg.classList.remove("hidden");
    els.emptyState.classList.add("hidden");
  } else {
    els.previewImg.removeAttribute("src");
    els.previewImg.classList.add("hidden");
    els.emptyState.classList.remove("hidden");
  }
}

function syncTabUI() {
  const page = getActivePage();
  document.querySelectorAll(".tab").forEach((t) => {
    t.classList.toggle("active", t.dataset.tab === page.activeTab);
  });
}

function syncStatsBarUI() {
  const page = getActivePage();
  if (page.stats && page.paperId) {
    els.statsBar.classList.remove("hidden");
    els.statLines.textContent = page.stats.linesText;
    els.statConf.textContent = page.stats.confText;
    els.statStyle.textContent = page.stats.styleText;
  } else {
    els.statsBar.classList.add("hidden");
  }
}

function syncDomFromActivePage() {
  const page = getActivePage();

  // Dropzone & filename
  els.fileInput.value = "";
  if (page.file) {
    els.fileName.textContent = page.fileName || page.file.name;
    els.fileName.title = page.fileName || page.file.name;
    els.dropzone.classList.add("has-file");
  } else {
    els.fileName.textContent = "Pilih atau seret foto kertas (JPG / PNG)";
    els.fileName.removeAttribute("title");
    els.dropzone.classList.remove("has-file");
  }

  // Paper mode & crop mode
  els.modeGroup.querySelectorAll(".pill").forEach((p) => {
    p.classList.toggle("active", p.dataset.mode === page.mode);
  });
  if (els.cropGroup) {
    const activeCrop = page.cropMode === "original" ? "original" : "auto";
    els.cropGroup.querySelectorAll(".pill").forEach((p) => {
      p.classList.toggle("active", p.dataset.crop === activeCrop);
    });
  }

  // Start line
  els.startLineInput.value = String(page.startLine);
  syncStartLineControls();

  // Text
  els.textInput.value = page.text;
  if (els.textEditorTextarea && els.textEditorTextarea.value !== page.text) {
    els.textEditorTextarea.value = page.text;
  }
  syncTextEditorMeta(page.text);
  syncTableBorderUI(page);

  // Style (primary + More font card)
  syncStyleSelectionUI(page);

  // Ink weight
  els.weightGroup.querySelectorAll(".pill").forEach((p) => {
    p.classList.toggle("active", p.dataset.weight === page.inkWeight);
  });

  // Color swatches
  els.inkPicker.value = page.inkColor;
  let matchedSwatch = false;
  els.swatchRow.querySelectorAll(".swatch").forEach((s) => {
    const isMatch = s.dataset.color.toLowerCase() === page.inkColor.toLowerCase();
    if (isMatch) matchedSwatch = true;
    s.classList.toggle("active", isMatch);
  });
  if (!matchedSwatch) {
    els.swatchRow.querySelectorAll(".swatch").forEach((s) => s.classList.remove("active"));
  }

  // Seed & Chaos
  els.seedInput.value = page.seedInput;
  updateChaosUI();

  // Filter
  updateFilterUI();

  // Preview, Tabs, Stats, Loaders
  syncTabUI();
  renderActivePreview();
  syncStatsBarUI();
  setDetectLoading(Boolean(page._detectInFlight));
  setLiveSyncing(Boolean(page._liveInFlight), Boolean(page._liveInFlight));

  updateButtons();
  updateProgressiveReveal();
}

// ── Multi-Page Management (More Tab) ─────────────────────────────────────────

function selectPage(pageId) {
  const target = getPageById(pageId);
  if (!target) return;
  if (isTextEditorOpen() && state.activePageId !== target.id) {
    closeTextEditorModal(true);
  }
  state.activePageId = target.id;
  syncDomFromActivePage();
  renderMoreGrid();
}

function addNewBlankPage() {
  if (state.pages.length >= MAX_PAGES) {
    showErrorModal(
      "Batas Halaman Tercapai",
      `Maksimal ${MAX_PAGES} lembar kertas per sesi agar proses ekspor tetap ringan dan stabil.`
    );
    return;
  }
  const newPage = createBlankPage(
    state.defaultStyleName,
    state.applyFilterAll ? state.globalFilter : null
  );
  state.pages.push(newPage);
  state.activePageId = newPage.id;
  syncDomFromActivePage();
  renderMoreGrid();
}

function deletePage(pageId) {
  if (state.pages.length <= 1) return;
  const idx = state.pages.findIndex((p) => p.id === pageId);
  if (idx === -1) return;

  const target = state.pages[idx];
  if (target._liveTimer) {
    clearTimeout(target._liveTimer);
    target._liveTimer = null;
  }

  state.pages.splice(idx, 1);

  if (state.activePageId === pageId) {
    const nextIdx = Math.min(idx, state.pages.length - 1);
    state.activePageId = state.pages[nextIdx].id;
    syncDomFromActivePage();
  } else {
    updateButtons();
    updateProgressiveReveal();
  }
  renderMoreGrid();
}

function movePageInOrder(draggedId, targetId) {
  if (!draggedId || !targetId || draggedId === targetId) return;
  const fromIdx = state.pages.findIndex((p) => p.id === draggedId);
  const toIdx = state.pages.findIndex((p) => p.id === targetId);
  if (fromIdx === -1 || toIdx === -1) return;

  const [moved] = state.pages.splice(fromIdx, 1);
  state.pages.splice(toIdx, 0, moved);
  renderMoreGrid();
}

function renderMoreGrid() {
  if (!els.moreGrid) return;

  if (els.morePageCount) {
    const readyCount = getReadyPagesForExport().length;
    els.morePageCount.textContent =
      readyCount !== state.pages.length
        ? `${state.pages.length} slot (${readyCount} siap)`
        : `${state.pages.length} halaman`;
  }
  updateApplyAllUI();

  els.moreGrid.innerHTML = "";
  const canDelete = state.pages.length > 1;

  state.pages.forEach((page, idx) => {
    const card = document.createElement("div");
    card.className = `more-card ${page.id === state.activePageId ? "active" : ""}`;
    card.dataset.pageId = page.id;
    card.setAttribute("draggable", "true");
    card.setAttribute("role", "button");
    card.tabIndex = 0;

    // Order number badge (kiri atas)
    const orderBadge = document.createElement("span");
    orderBadge.className = "more-order-badge";
    orderBadge.textContent = String(idx + 1);
    orderBadge.title = `Urutan halaman ${idx + 1} (ekspor PDF)`;
    card.appendChild(orderBadge);

    // Optional delete icon (kanan atas saat >1 halaman)
    if (canDelete) {
      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "more-remove-btn";
      delBtn.title = `Hapus halaman ${idx + 1}`;
      delBtn.setAttribute("aria-label", `Hapus halaman ${idx + 1}`);
      delBtn.innerHTML = `
        <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
          <path d="M4 4l8 8M12 4l-8 8" stroke-linecap="round" />
        </svg>
      `;
      delBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        deletePage(page.id);
      });
      card.appendChild(delBtn);
    }

    // Thumbnail / Blank White Sheet
    const thumb = document.createElement("div");
    const isPageBusy = Boolean(page._detectInFlight || page._liveInFlight);
    thumb.className = `more-card-thumb${isPageBusy ? " is-loading" : ""}`;
    const previewSrc = page.previews.result || page.previews.paper || page.previews.lines;

    if (page.file && previewSrc) {
      const img = document.createElement("img");
      img.src = previewSrc;
      img.alt = `Pratinjau halaman ${idx + 1}`;
      thumb.appendChild(img);
    } else {
      const blank = document.createElement("div");
      blank.className = "more-blank-sheet";
      blank.innerHTML = `
        <div class="more-blank-lines" aria-hidden="true">
          <span></span><span></span><span></span>
        </div>
        <span class="more-blank-label">${page.file ? "Memuat..." : "Kertas Kosong"}</span>
      `;
      thumb.appendChild(blank);
    }
    if (isPageBusy) {
      const loadBadge = document.createElement("div");
      loadBadge.className = "more-card-loading-badge";
      loadBadge.setAttribute("aria-hidden", "true");
      loadBadge.innerHTML = `<span class="more-card-spinner"></span>`;
      thumb.appendChild(loadBadge);
    }
    card.appendChild(thumb);

    // Footer status
    const foot = document.createElement("div");
    foot.className = "more-card-foot";
    const nameSpan = document.createElement("span");
    nameSpan.className = "more-card-name";
    nameSpan.textContent = page.file ? (page.fileName || `Kertas ${idx + 1}`) : `Halaman ${idx + 1}`;
    nameSpan.title = nameSpan.textContent;

    const metaSpan = document.createElement("span");
    metaSpan.className = "more-card-meta";
    const lineCnt = page.text && page.text.trim() ? page.text.split("\n").length : 0;
    metaSpan.textContent = !page.file ? "Kosong" : lineCnt > 0 ? `${lineCnt} baris` : "Siap isi";
    foot.appendChild(nameSpan);
    foot.appendChild(metaSpan);
    card.appendChild(foot);

    // Select page on click or Enter/Space
    card.addEventListener("click", () => selectPage(page.id));
    card.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        selectPage(page.id);
      }
    });

    // Drag & Drop handlers
    card.addEventListener("dragstart", (e) => {
      state.draggedPageId = page.id;
      card.classList.add("is-dragging");
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", page.id);
      }
    });

    card.addEventListener("dragend", () => {
      state.draggedPageId = null;
      card.classList.remove("is-dragging");
      els.moreGrid.querySelectorAll(".more-card").forEach((c) => c.classList.remove("drag-over"));
    });

    card.addEventListener("dragover", (e) => {
      if (!state.draggedPageId || state.draggedPageId === page.id) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
      card.classList.add("drag-over");
    });

    card.addEventListener("dragleave", () => {
      card.classList.remove("drag-over");
    });

    card.addEventListener("drop", (e) => {
      e.preventDefault();
      card.classList.remove("drag-over");
      const draggedId = state.draggedPageId || (e.dataTransfer && e.dataTransfer.getData("text/plain"));
      if (draggedId && draggedId !== page.id) {
        movePageInOrder(draggedId, page.id);
      }
    });

    els.moreGrid.appendChild(card);
  });

  // Add (+) card in grid slot
  const atLimit = state.pages.length >= MAX_PAGES;
  const addCard = document.createElement("button");
  addCard.type = "button";
  addCard.id = "btn-add-page";
  addCard.className = "more-add-card";
  addCard.disabled = atLimit;
  addCard.title = atLimit
    ? `Batas maksimal ${MAX_PAGES} kertas tercapai`
    : "Tambah lembar kertas baru yang independen";
  addCard.innerHTML = `
    <span class="more-add-plus" aria-hidden="true">
      <svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.9">
        <path d="M8 3.2v9.6M3.2 8h9.6" stroke-linecap="round" />
      </svg>
    </span>
    <span class="more-add-label">${atLimit ? `Maksimal ${MAX_PAGES} Kertas` : "Tambah Kertas"}</span>
  `;
  if (!atLimit) {
    addCard.addEventListener("click", addNewBlankPage);
  }
  els.moreGrid.appendChild(addCard);
}

// ── File Upload & Clear (Isolated per Page) ──────────────────────────────────

function clearUploadedFile(targetPageId = null) {
  const page = getPageById(targetPageId || state.activePageId);
  if (!page) return;
  if (page._liveTimer) {
    clearTimeout(page._liveTimer);
    page._liveTimer = null;
  }
  page.file = null;
  page.fileName = "";
  page.paperId = null;
  page.totalLines = null;
  page.previews = { result: null, lines: null, paper: null };
  page.stats = null;
  page._detectInFlight = false;
  page._liveInFlight = false;
  page._livePending = false;

  if (page.id === state.activePageId) {
    if (isTextEditorOpen()) closeTextEditorModal(true);
    syncDomFromActivePage();
  }
  renderMoreGrid();
}

function setFile(file) {
  if (!file) return;
  const page = getActivePage();
  const pageId = page.id;

  if (page._liveTimer) {
    clearTimeout(page._liveTimer);
    page._liveTimer = null;
  }
  page.file = file;
  page.fileName = file.name;
  page.paperId = null;
  page.totalLines = null;
  page.stats = null;
  page.previews = { result: null, lines: null, paper: null };

  syncDomFromActivePage();
  renderMoreGrid();

  const reader = new FileReader();
  reader.onload = (e) => {
    const p = getPageById(pageId);
    if (!p || p.file !== file) return;
    p.previews.result = e.target.result;
    if (!p.text.trim()) {
      p.activeTab = "lines";
    }
    if (state.activePageId === pageId) {
      syncTabUI();
      renderActivePreview();
    }
    renderMoreGrid();
  };
  reader.readAsDataURL(file);

  detectPaperForPage(pageId, true);
}

// ── Start Line Safety Bounds (Isolated per Page) ─────────────────────────────

function getMaxStartLineForPage(page) {
  const p = page || getActivePage();
  return Number.isFinite(p.totalLines) && p.totalLines >= 1 ? p.totalLines : 200;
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

function clampStartLine(rawVal, page = null) {
  const p = page || getActivePage();
  const maxL = getMaxStartLineForPage(p);
  const parsed = parseInt(String(rawVal ?? "").trim(), 10);
  if (!Number.isFinite(parsed)) {
    const defVal = p.mode === "blank" ? 1 : 2;
    return Math.max(1, Math.min(defVal, maxL));
  }
  return Math.max(1, Math.min(parsed, maxL));
}

function getStartLine() {
  return clampStartLine(els.startLineInput.value);
}

function syncStartLineControls() {
  const page = getActivePage();
  const hasLimit = Number.isFinite(page.totalLines) && page.totalLines >= 1;
  const maxL = getMaxStartLineForPage(page);
  const cur = clampStartLine(page.startLine, page);

  els.startLineInput.min = "1";
  els.startLineInput.max = String(maxL);

  if (hasLimit && els.startLineRange) {
    els.startLineRange.textContent = `(1–${page.totalLines})`;
    els.startLineRange.classList.remove("hidden");
  } else if (els.startLineRange) {
    els.startLineRange.textContent = "";
    els.startLineRange.classList.add("hidden");
  }

  if (els.btnLineDec) els.btnLineDec.disabled = cur <= 1;
  if (els.btnLineInc) els.btnLineInc.disabled = cur >= maxL;
}

// ── Backend API Calls (Scoped by Immutable pageId) ───────────────────────────

async function detectPaperForPage(pageId, showSpinner = true, triggerPill = null) {
  const page = getPageById(pageId);
  if (!page || !page.file) return null;

  const reqFile = page.file;
  const reqCropMode = page.cropMode === "original" ? "original" : "auto";
  page._detectInFlight = true;
  if (triggerPill) {
    setButtonLoading(triggerPill, true);
  }
  if (showSpinner && state.activePageId === pageId) {
    setDetectLoading(true);
  }
  if (state.leftTab === "more") {
    renderMoreGrid();
  }

  try {
    const fd = new FormData();
    fd.append("file", reqFile);
    fd.append("mode", page.mode);
    fd.append("start_line", String(clampStartLine(page.startLine, page)));
    fd.append("crop_paper", reqCropMode === "original" ? "false" : "true");

    const res = await fetch("/api/detect-paper", { method: "POST", body: fd });
    const data = await res.json();

    const latestPage = getPageById(pageId);
    const latestCropMode = latestPage && latestPage.cropMode === "original" ? "original" : "auto";
    if (!latestPage || latestPage.file !== reqFile || latestCropMode !== reqCropMode) return null;

    if (!res.ok) {
      if (data && data.code === "NOT_A_PAPER") {
        clearUploadedFile(pageId);
        openNotPaperModal(data.detail);
        return null;
      }
      throw new Error(data.detail || "Gagal deteksi kertas");
    }

    latestPage.paperId = data.paper_id;
    latestPage.totalLines = Number(data.total_lines) || null;
    if (latestPage.totalLines && data.start_line) {
      latestPage.startLine = clampStartLine(data.start_line, latestPage);
    }
    latestPage.previews.lines = `data:image/png;base64,${data.line_preview_b64}`;
    latestPage.previews.paper = `data:image/png;base64,${data.paper_preview_b64}`;
    const needLiveRender = Boolean(
      latestPage.text.trim() || latestPage._livePending || hasCustomFilterActive(latestPage.filter)
    );
    latestPage.stats = {
      linesText: `Baris terdeteksi: ${data.total_lines} (mulai #${latestPage.startLine})`,
      confText: `${(data.paper_method || "cv").toUpperCase()} · ${Math.round(data.paper_confidence * 100)}%`,
      styleText:
        needLiveRender && latestPage.stats && latestPage.stats.styleText
          ? latestPage.stats.styleText
          : `Mode: ${latestPage.mode}`,
    };
    if (needLiveRender) {
      latestPage.activeTab = "result";
    } else if (showSpinner) {
      latestPage.activeTab = "lines";
    }

    if (state.activePageId === pageId) {
      els.startLineInput.value = String(latestPage.startLine);
      syncStartLineControls();
      syncStatsBarUI();
      updateButtons();
      updateProgressiveReveal();
      syncTabUI();
      if (!needLiveRender) renderActivePreview();
    }

    renderMoreGrid();
    if (needLiveRender) {
      await flushLiveRenderForPage(pageId);
    }
    return data;
  } catch (err) {
    if (state.activePageId === pageId) {
      showError(err.message);
    }
    return null;
  } finally {
    const p = getPageById(pageId);
    if (p) p._detectInFlight = false;
    if (triggerPill) {
      setButtonLoading(triggerPill, false);
      triggerPill.disabled = false;
    }
    if (showSpinner && state.activePageId === pageId) {
      setDetectLoading(false);
    }
    if (state.activePageId === pageId) {
      updateButtons();
    }
    if (state.leftTab === "more") {
      renderMoreGrid();
    }
  }
}

function triggerLiveRenderForPage(pageId, delayMs = 45) {
  const page = getPageById(pageId);
  if (!page) return;
  if (!page.paperId) {
    if (page.file && page._detectInFlight) {
      page._livePending = true;
    }
    return;
  }

  if (page._liveTimer) {
    clearTimeout(page._liveTimer);
    page._liveTimer = null;
  }

  if (delayMs <= 0) {
    flushLiveRenderForPage(pageId);
  } else {
    page._liveTimer = setTimeout(() => {
      const p = getPageById(pageId);
      if (p) p._liveTimer = null;
      flushLiveRenderForPage(pageId);
    }, delayMs);
  }
}

function getEffectiveSeedForPage(page) {
  const raw = String(page.seedInput ?? "").trim();
  return raw !== "" ? raw : String(page.implicitSeed);
}

function appendFilterParamsFromObj(fd, filterObj) {
  const f = filterObj || defaultFilterState();
  fd.append("paper_filter", f.paperFilter || "none");
  fd.append("filter_opacity", String(f.opacity ?? 1.0));
  fd.append("filter_contrast", String(f.contrast ?? 0.0));
  fd.append("filter_brightness", String(f.brightness ?? 0.0));
  fd.append("filter_shadows", String(f.shadows ?? 0.0));
  fd.append("filter_saturation", String(f.saturation ?? 0.0));
}

async function flushLiveRenderForPage(pageId) {
  const page = getPageById(pageId);
  if (!page || !page.paperId) return;

  if (page._liveInFlight) {
    page._livePending = true;
    if (page._livePromise) return page._livePromise;
    return;
  }

  page._liveInFlight = true;
  if (state.activePageId === pageId) {
    setLiveSyncing(true);
  }
  if (state.leftTab === "more") {
    renderMoreGrid();
  }

  const runner = (async () => {
    try {
      while (true) {
        const cur = getPageById(pageId);
        if (!cur || !cur.paperId) break;
        const reqPaperId = cur.paperId;
        cur._livePending = false;

        const fd = new FormData();
        fd.append("paper_id", reqPaperId);
        fd.append("text", cur.text);
        fd.append("style_name", cur.styleName);
        fd.append("ink_color", cur.inkColor);
        fd.append("ink_weight", cur.inkWeight);
        fd.append("table_border", cur.tableBorder || "grid");
        fd.append("chaos", String(cur.chaos));
        appendFilterParamsFromObj(fd, cur.filter);
        fd.append("start_line", String(clampStartLine(cur.startLine, cur)));
        fd.append("seed", getEffectiveSeedForPage(cur));

        const res = await fetch("/api/render-live", {
          method: "POST",
          body: fd,
        });
        const data = await res.json();

        const latest = getPageById(pageId);
        if (!latest) break;
        if (latest.paperId !== reqPaperId) {
          if (latest._livePending) continue;
          break;
        }

        if (!res.ok) {
          if (res.status === 404 && latest.file) {
            latest._liveInFlight = false;
            latest._livePromise = null;
            await detectPaperForPage(pageId, false);
            return;
          }
          throw new Error(data.detail || "Gagal render live");
        }

        latest.previews.result = `data:image/jpeg;base64,${data.preview_b64}`;
        latest.activeTab = "result";

        const chaosLabel = latest.chaosAuto ? "Auto" : `${Math.round(latest.chaos * 100)}%`;
        const f = latest.filter;
        const filterInfo =
          f.paperFilter !== "none"
            ? ` · ${FILTER_LABELS[f.paperFilter] || f.paperFilter}`
            : hasCustomFilterActive(f)
              ? " · Filter Kustom"
              : "";
        latest.stats = {
          linesText: `Baris: ${data.lines_filled} / ${data.lines_detected}`,
          confText: `${(data.paper_method || "cv").toUpperCase()} · ${Math.round(data.paper_confidence * 100)}%`,
          styleText: `Style: ${state.styleNameById[data.style_used] || data.style_used} · ${data.ink_weight || latest.inkWeight} · Acak ${chaosLabel}${filterInfo}`,
        };

        if (state.activePageId === pageId) {
          syncTabUI();
          renderActivePreview();
          syncStatsBarUI();
        }
        renderMoreGrid();

        if (!latest._livePending) break;
      }
    } catch (err) {
      if (state.activePageId === pageId) {
        showError(err.message);
      }
    } finally {
      const p = getPageById(pageId);
      if (p && p._livePromise === runner) {
        p._liveInFlight = false;
        p._livePromise = null;
        p._livePending = false;
        if (state.activePageId === pageId) {
          setLiveSyncing(false);
        }
      } else if (!p && state.activePageId === pageId) {
        setLiveSyncing(false);
      }
      if (state.leftTab === "more") {
        renderMoreGrid();
      }
    }
  })();

  page._livePromise = runner;
  return runner;
}

// ── Filter Propagation (Per Page OR Apply for All) ───────────────────────────

function applyFilterMutation(mutatorFn, delayMs = 0) {
  const active = getActivePage();
  mutatorFn(active.filter);

  if (state.applyFilterAll) {
    state.globalFilter = cloneFilter(active.filter);
    state.pages.forEach((p) => {
      if (p.id !== active.id) {
        p.filter = cloneFilter(state.globalFilter);
      }
    });
  }

  updateFilterUI();
  triggerLiveRenderForPage(active.id, delayMs);

  if (state.applyFilterAll) {
    state.pages.forEach((p) => {
      if (p.id !== active.id && p.paperId) {
        triggerLiveRenderForPage(p.id, Math.max(delayMs, 110));
      }
    });
  }
}

// ── Download & Multi-Page PDF / ZIP Export ───────────────────────────────────

const FORMAT_ORDER = ["png", "jpg", "pdf"];

function getSelectedFormats() {
  return FORMAT_ORDER.filter((fmt) => state.downloadFormats.has(fmt));
}

function syncDownloadFormatUI() {
  const selected = getSelectedFormats();
  const count = selected.length;
  const readyCount = getReadyPagesForExport().length;
  const isMulti = readyCount >= 2;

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
    els.downloadModeHint.textContent = isMulti
      ? `${readyCount} halaman dari tab More siap diekspor berurutan ke 1 PDF atau arsip ZIP.`
      : "Pilih 1 format untuk file langsung, atau lebih dari 1 untuk diunduh sebagai arsip ZIP.";
  } else if (count === 1) {
    const ext = selected[0];
    els.btnConfirmDownload.disabled = false;
    if (isMulti && ext === "pdf") {
      els.btnConfirmDownload.textContent = `Download PDF (${readyCount} Hal)`;
      els.downloadModeHint.textContent = `${readyCount} kertas akan digabung ke 1 file PDF sesuai urutan (1 kotak = 1 halaman).`;
    } else if (isMulti) {
      els.btnConfirmDownload.textContent = `Download ZIP (${readyCount} ${ext.toUpperCase()})`;
      els.downloadModeHint.textContent = `${readyCount} gambar berurutan (01.${ext}, 02.${ext}, ...) dikemas menjadi 1 arsip .zip.`;
    } else {
      els.btnConfirmDownload.textContent = `Download ${ext.toUpperCase()}`;
      els.downloadModeHint.textContent = `Siap mengunduh 1 file format .${ext} (klik format lain untuk gabung ke ZIP).`;
    }
  } else {
    const names = selected.map((f) => f.toUpperCase()).join(" + ");
    els.btnConfirmDownload.disabled = false;
    els.btnConfirmDownload.textContent = isMulti
      ? `Download ZIP (${readyCount} Hal)`
      : `Download ZIP (${count} File)`;
    els.downloadModeHint.textContent = isMulti
      ? `${readyCount} halaman (${names}): tiap format gambar di-zip per folder/format (01, 02, ...) lalu digabung jadi 1 .zip.`
      : `Format terpilih (${names}) langsung dikemas bersama dalam 1 arsip .zip.`;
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
  if (getReadyPagesForExport().length === 0) return;
  showDownloadError(null);
  state.downloadFormats.clear();
  syncDownloadFormatUI();
  els.downloadModal.classList.remove("hidden");
}

function closeDownloadModal() {
  if (state.downloadInFlight) return;
  els.downloadModal.classList.add("hidden");
}

const DL_STAGE_LABELS = {
  init: "Memulai",
  render: "Render Tinta",
  composite: "Komposisi",
  watermark: "Watermark",
  encode: "Ekspor File",
  zip: "Kemas ZIP",
  download: "Mengunduh",
  done: "Selesai",
};

let dlProgCurrentPct = 0;

function openDownloadProgressModal(metaText) {
  if (!els.downloadProgressModal) return;
  dlProgCurrentPct = 0;
  if (els.dlProgCard) els.dlProgCard.classList.remove("is-complete");
  if (els.dlProgTitle) els.dlProgTitle.textContent = "Menyiapkan Unduhan";
  if (els.dlProgMeta) els.dlProgMeta.textContent = metaText || "—";
  updateDownloadProgress(2, "Menghubungi server...", "init");
  els.downloadModal.classList.add("hidden");
  els.downloadProgressModal.classList.remove("hidden");
}

function updateDownloadProgress(percent, message, stage = "render") {
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  const pct = Math.max(dlProgCurrentPct, clamped);
  dlProgCurrentPct = pct;
  if (els.dlProgFill) els.dlProgFill.style.width = `${pct}%`;
  if (els.dlProgTrack) els.dlProgTrack.setAttribute("aria-valuenow", String(pct));
  if (els.dlProgPct) els.dlProgPct.textContent = `${pct}%`;
  if (message && els.dlProgMsg) els.dlProgMsg.textContent = message;
  if (els.dlProgStage) els.dlProgStage.textContent = DL_STAGE_LABELS[stage] || "Memproses";
}

async function finishDownloadProgressModal(message = "File berhasil diunduh!") {
  if (!els.downloadProgressModal) return;
  updateDownloadProgress(100, message, "done");
  if (els.dlProgTitle) els.dlProgTitle.textContent = "Unduhan Selesai";
  if (els.dlProgCard) els.dlProgCard.classList.add("is-complete");
  await new Promise((resolve) => setTimeout(resolve, 560));
  closeDownloadProgressModal();
}

function closeDownloadProgressModal() {
  if (!els.downloadProgressModal) return;
  els.downloadProgressModal.classList.add("hidden");
  if (els.dlProgCard) els.dlProgCard.classList.remove("is-complete");
}

async function postFormWithProgressStream(url, formData, onProgress) {
  const res = await fetch(url, { method: "POST", body: formData });
  if (!res.ok) {
    let errBody = null;
    try {
      errBody = await res.json();
    } catch {
      /* ignore */
    }
    const err = new Error((errBody && errBody.detail) || `Gagal memproses unduhan (${res.status})`);
    err.status = res.status;
    err.code = errBody && errBody.code;
    throw err;
  }

  if (!res.body || typeof res.body.getReader !== "function") {
    const data = await res.json();
    return data;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";
  let finalResult = null;

  const processLine = (rawLine) => {
    const line = rawLine.trim();
    if (!line) return;
    let ev;
    try {
      ev = JSON.parse(line);
    } catch {
      return;
    }
    if (ev.type === "progress") {
      const mappedPct = 4 + (Number(ev.percent || 0) * 0.86);
      if (onProgress) onProgress(mappedPct, ev.message || "Memproses...", ev.stage || "render");
    } else if (ev.type === "error") {
      const err = new Error(ev.detail || "Gagal memproses ekspor");
      err.status = ev.status || 500;
      err.code = ev.code;
      throw err;
    } else if (ev.type === "done") {
      finalResult = ev.result;
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let nlIdx;
    while ((nlIdx = buffer.indexOf("\n")) !== -1) {
      const chunkLine = buffer.slice(0, nlIdx);
      buffer = buffer.slice(nlIdx + 1);
      processLine(chunkLine);
    }
  }
  buffer += decoder.decode();
  if (buffer.trim()) processLine(buffer);

  if (!finalResult) {
    throw new Error("Respons unduhan tidak lengkap dari server.");
  }
  return finalResult;
}

async function downloadFileWithProgress(url, downloadName, onProgress) {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Gagal mengunduh file (${res.status}).`);
  }

  if (!res.body || typeof res.body.getReader !== "function") {
    if (onProgress) onProgress(98, "Menyimpan file ke perangkat...");
    const blob = await res.blob();
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = blobUrl;
    a.download = downloadName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 2500);
    return;
  }

  const totalBytes = Number(res.headers.get("Content-Length") || 0);
  const reader = res.body.getReader();
  const chunks = [];
  let loaded = 0;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.byteLength;
    if (onProgress) {
      if (totalBytes > 0) {
        const dlFrac = Math.min(1, loaded / totalBytes);
        const pct = 90 + dlFrac * 9;
        const mbDone = (loaded / (1024 * 1024)).toFixed(1);
        const mbTot = (totalBytes / (1024 * 1024)).toFixed(1);
        onProgress(pct, `Mengunduh file (${mbDone} / ${mbTot} MB)...`);
      } else {
        onProgress(95, "Mengunduh file ke perangkat...");
      }
    }
  }

  const blob = new Blob(chunks, { type: res.headers.get("Content-Type") || "application/octet-stream" });
  const blobUrl = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = blobUrl;
  a.download = downloadName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 2500);
}

async function downloadAsImage() {
  const readyPages = getReadyPagesForExport();
  if (readyPages.length === 0 || state.downloadInFlight) return;

  const selected = getSelectedFormats();
  if (selected.length === 0) return;

  showDownloadError(null);
  state.downloadInFlight = true;

  setButtonLoading(els.btnConfirmDownload, true, "Menyiapkan...");
  els.btnCancelDownload.disabled = true;
  els.btnCloseDownload.disabled = true;

  const fmtNames = selected.map((f) => f.toUpperCase()).join(" + ");
  const metaText = readyPages.length > 1
    ? `${readyPages.length} Halaman · ${fmtNames}`
    : `1 Halaman · ${fmtNames}`;
  openDownloadProgressModal(metaText);

  let ok = false;
  try {
    let url;
    let downloadName;

    const wmEnabled = els.watermarkToggle
      ? Boolean(els.watermarkToggle.checked)
      : Boolean(state.watermarkEnabled);
    state.watermarkEnabled = wmEnabled;

    if (readyPages.length === 1) {
      const p = readyPages[0];
      const buildSingleForm = (forceFile) => {
        const fd = new FormData();
        if (!forceFile && p.paperId) {
          fd.append("paper_id", p.paperId);
        } else if (p.file) {
          fd.append("file", p.file);
        }
        fd.append("text", p.text);
        fd.append("style_name", p.styleName);
        fd.append("ink_color", p.inkColor);
        fd.append("ink_weight", p.inkWeight);
        fd.append("table_border", p.tableBorder || "grid");
        fd.append("chaos", String(p.chaos));
        appendFilterParamsFromObj(fd, p.filter);
        fd.append("paper_mode", p.mode);
        fd.append("crop_paper", p.cropMode === "original" ? "false" : "true");
        fd.append("start_line", String(clampStartLine(p.startLine, p)));
        fd.append("formats", selected.join(","));
        fd.append("seed", getEffectiveSeedForPage(p));
        fd.append("watermark", wmEnabled ? "true" : "false");
        return fd;
      };

      let data;
      try {
        data = await postFormWithProgressStream("/api/render-stream", buildSingleForm(false), updateDownloadProgress);
      } catch (err) {
        if (err && err.status === 404 && p.paperId && p.file) {
          updateDownloadProgress(5, "Mengunggah ulang kertas...", "init");
          data = await postFormWithProgressStream("/api/render-stream", buildSingleForm(true), updateDownloadProgress);
        } else {
          throw err;
        }
      }

      const ext = selected.length >= 2 ? "zip" : selected[0];
      url =
        selected.length >= 2
          ? data.download_zip
          : ext === "png"
            ? data.download_png
            : ext === "pdf"
              ? data.download_pdf
              : data.download_jpg;
      downloadName = `handwriting.${ext}`;
    } else {
      const buildBatchForm = (forceFiles) => {
        const fd = new FormData();
        const pagesMeta = readyPages.map((p, idx) => {
          if ((forceFiles || !p.paperId) && p.file) {
            fd.append(`file_${idx}`, p.file);
          }
          return {
            paper_id: p.paperId || null,
            text: p.text || "",
            style_name: p.styleName,
            ink_color: p.inkColor,
            ink_weight: p.inkWeight,
            table_border: p.tableBorder || "grid",
            chaos: p.chaos,
            paper_mode: p.mode,
            crop_paper: p.cropMode !== "original",
            start_line: clampStartLine(p.startLine, p),
            seed: getEffectiveSeedForPage(p),
            paper_filter: p.filter.paperFilter,
            filter_opacity: p.filter.opacity,
            filter_contrast: p.filter.contrast,
            filter_brightness: p.filter.brightness,
            filter_shadows: p.filter.shadows,
            filter_saturation: p.filter.saturation,
          };
        });
        fd.append("pages_json", JSON.stringify(pagesMeta));
        fd.append("formats", selected.join(","));
        fd.append("watermark", wmEnabled ? "true" : "false");
        return fd;
      };

      let data;
      try {
        data = await postFormWithProgressStream("/api/render-batch-stream", buildBatchForm(false), updateDownloadProgress);
      } catch (err) {
        if (err && err.status === 404 && readyPages.some((p) => p.file)) {
          updateDownloadProgress(5, "Mengunggah ulang kertas halaman...", "init");
          data = await postFormWithProgressStream("/api/render-batch-stream", buildBatchForm(true), updateDownloadProgress);
        } else {
          throw err;
        }
      }

      url = data.download_url;
      downloadName = data.filename || `handwriting.${data.ext || "pdf"}`;
    }

    if (!url) throw new Error("File unduhan tidak tersedia dari server.");

    updateDownloadProgress(91, "Mengunduh file ke perangkat...", "download");
    await downloadFileWithProgress(url, downloadName, (pct, msg) => {
      updateDownloadProgress(pct, msg, "download");
    });

    await finishDownloadProgressModal("File berhasil disiapkan & diunduh!");
    ok = true;
  } catch (err) {
    closeDownloadProgressModal();
    els.downloadModal.classList.remove("hidden");
    showDownloadError(err.message);
  } finally {
    state.downloadInFlight = false;
    setButtonLoading(els.btnConfirmDownload, false);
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
if (els.tabBtnMore) {
  els.tabBtnMore.addEventListener("click", () => {
    if (els.tabBtnMore.disabled) return;
    switchLeftTab("more");
  });
}

if (els.chkApplyFilterAll) {
  els.chkApplyFilterAll.addEventListener("change", () => {
    const checked = Boolean(els.chkApplyFilterAll.checked);
    state.applyFilterAll = checked;
    const active = getActivePage();

    if (checked) {
      state.globalFilter = cloneFilter(active.filter);
      state.pages.forEach((p) => {
        if (p.id !== active.id) {
          p.filter = cloneFilter(state.globalFilter);
        }
      });
      updateFilterUI();
      state.pages.forEach((p) => {
        if (p.paperId) triggerLiveRenderForPage(p.id, p.id === active.id ? 0 : 80);
      });
    } else {
      updateFilterUI();
    }
  });
}

if (els.btnMoreReload) {
  els.btnMoreReload.addEventListener("click", async () => {
    els.btnMoreReload.classList.add("is-spinning");
    const minSpin = new Promise((resolve) => setTimeout(resolve, 600));
    const queue = [...state.pages];
    const workerCount = Math.min(3, Math.max(1, queue.length));
    const workers = Array.from({ length: workerCount }, async () => {
      while (queue.length > 0) {
        const p = queue.shift();
        if (!p) break;
        if (p.paperId) {
          await flushLiveRenderForPage(p.id);
        } else if (p.file) {
          await detectPaperForPage(p.id, false);
        }
      }
    });
    await Promise.all([minSpin, ...workers]);
    renderMoreGrid();
    els.btnMoreReload.classList.remove("is-spinning");
  });
}

els.filterGrid.addEventListener("click", (e) => {
  const card = e.target.closest(".filter-card");
  if (!card) return;
  const nextFilter = card.dataset.filter;
  applyFilterMutation((f) => {
    f.paperFilter = nextFilter;
    if (nextFilter !== "none" && f.opacity === 0) {
      f.opacity = 1.0;
    }
  }, 0);
});

els.filterOpacitySlider.addEventListener("input", () => {
  const page = getActivePage();
  if (page.filter.paperFilter === "none") return;
  const nextOp = Number(els.filterOpacitySlider.value) / 100;
  applyFilterMutation((f) => {
    f.opacity = nextOp;
  }, 35);
});

[
  [els.sliderContrast, "contrast"],
  [els.sliderBrightness, "brightness"],
  [els.sliderShadows, "shadows"],
  [els.sliderSaturation, "saturation"],
].forEach(([sliderEl, fieldKey]) => {
  sliderEl.addEventListener("input", () => {
    const val = Number(sliderEl.value) / 100;
    applyFilterMutation((f) => {
      f[fieldKey] = val;
    }, 35);
  });
});

els.btnFilterReset.addEventListener("click", () => {
  applyFilterMutation((f) => {
    f.paperFilter = "none";
    f.opacity = 1.0;
    f.contrast = 0.0;
    f.brightness = 0.0;
    f.shadows = 0.0;
    f.saturation = 0.0;
  }, 0);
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
  const page = getActivePage();
  page.mode = btn.dataset.mode;
  page.startLine = clampStartLine(page.mode === "blank" ? 1 : 2, page);

  els.modeGroup.querySelectorAll(".pill").forEach((p) => {
    p.classList.toggle("active", p.dataset.mode === page.mode);
  });
  els.startLineInput.value = String(page.startLine);
  syncStartLineControls();
  if (page.file) detectPaperForPage(page.id, true, btn);
});

if (els.cropGroup) {
  els.cropGroup.addEventListener("click", (e) => {
    const btn = e.target.closest(".pill");
    if (!btn) return;
    const page = getActivePage();
    const nextCrop = btn.dataset.crop === "original" ? "original" : "auto";
    if (page.cropMode === nextCrop) return;
    page.cropMode = nextCrop;
    els.cropGroup.querySelectorAll(".pill").forEach((p) => {
      p.classList.toggle("active", p.dataset.crop === nextCrop);
    });
    if (page.file) detectPaperForPage(page.id, true, btn);
  });
}

function applyValidatedStartLine(nextVal, triggerDetect = true) {
  const page = getActivePage();
  const maxL = getMaxStartLineForPage(page);
  const parsed = parseInt(String(nextVal), 10);

  if (Number.isFinite(parsed) && page.totalLines && parsed > page.totalLines) {
    flashStartLineLimit(`Maksimal ${page.totalLines} baris terdeteksi pada kertas ini.`);
  } else if (Number.isFinite(parsed) && parsed < 1) {
    flashStartLineLimit("Baris mulai minimal baris ke-1.");
  }

  const clamped = Math.max(1, Math.min(Number.isFinite(parsed) ? parsed : 1, maxL));
  page.startLine = clamped;
  els.startLineInput.value = String(clamped);
  syncStartLineControls();

  if (triggerDetect && page.file) {
    if (page.text.trim()) {
      triggerLiveRenderForPage(page.id, 40);
    }
    detectPaperForPage(page.id, false);
  }
}

els.startLineInput.addEventListener("keydown", (e) => {
  if (["e", "E", "+", "-", ".", ","].includes(e.key)) {
    e.preventDefault();
  }
});

els.startLineInput.addEventListener("input", () => {
  const page = getActivePage();
  const raw = els.startLineInput.value.trim();
  if (raw === "") {
    syncStartLineControls();
    return;
  }
  const maxL = getMaxStartLineForPage(page);
  const num = parseInt(raw, 10);
  if (!Number.isFinite(num) || num < 1) {
    applyValidatedStartLine(1, true);
    return;
  }
  if (num > maxL) {
    applyValidatedStartLine(maxL, true);
    return;
  }
  page.startLine = num;
  syncStartLineControls();
  if (page.file) {
    if (page.text.trim()) {
      triggerLiveRenderForPage(page.id, 40);
    }
    detectPaperForPage(page.id, false);
  }
});

els.startLineInput.addEventListener("blur", () => {
  const page = getActivePage();
  const raw = els.startLineInput.value.trim();
  const fallback = page.mode === "blank" ? 1 : 2;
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
    const page = getActivePage();
    const cur = getStartLine();
    const maxL = getMaxStartLineForPage(page);
    if (cur >= maxL) {
      flashStartLineLimit(
        page.totalLines
          ? `Maksimal ${page.totalLines} baris terdeteksi pada kertas ini.`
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
  const page = getActivePage();
  page.inkWeight = btn.dataset.weight;
  els.weightGroup.querySelectorAll(".pill").forEach((p) => {
    p.classList.toggle("active", p.dataset.weight === page.inkWeight);
  });
  triggerLiveRenderForPage(page.id, 0);
});

// ── Unified Text Input & Popup Text Editor ───────────────────────────────────

let clearConfirmTimer = null;
let textEditorCloseTimer = null;

function isTextEditorOpen() {
  return Boolean(els.textEditorModal && !els.textEditorModal.classList.contains("hidden"));
}

function resetClearConfirm() {
  if (clearConfirmTimer) {
    clearTimeout(clearConfirmTimer);
    clearConfirmTimer = null;
  }
  if (els.btnClearTextEditor) {
    els.btnClearTextEditor.classList.remove("is-confirming");
    els.btnClearTextEditor.textContent = "Bersihkan";
  }
}

function syncTextEditorMeta(textVal) {
  const val = String(textVal || "");
  const lines = val ? val.split("\n").length : 0;
  const chars = val.length;
  if (els.lineCount) {
    els.lineCount.textContent = `${lines} baris`;
  }
  if (els.textEditorLines) {
    els.textEditorLines.textContent = `${lines} baris`;
  }
  if (els.textEditorChars) {
    els.textEditorChars.textContent = `${chars.toLocaleString("id-ID")} / ${MAX_TEXT_CHARS.toLocaleString("id-ID")} karakter`;
    els.textEditorChars.classList.toggle("is-near-limit", chars >= MAX_TEXT_CHARS * 0.9 && chars < MAX_TEXT_CHARS);
    els.textEditorChars.classList.toggle("is-at-limit", chars >= MAX_TEXT_CHARS);
  }
  if (els.btnClearTextEditor) {
    els.btnClearTextEditor.disabled = chars === 0;
    if (chars === 0) resetClearConfirm();
  }
  syncTableDetectedUI(val);
}

function handleTextChange(nextText, source = "inline") {
  const page = getActivePage();
  const clamped = String(nextText || "").slice(0, MAX_TEXT_CHARS);
  page.text = clamped;

  if (source !== "inline" && els.textInput && els.textInput.value !== clamped) {
    els.textInput.value = clamped;
  }
  if (source !== "popup" && els.textEditorTextarea && els.textEditorTextarea.value !== clamped) {
    els.textEditorTextarea.value = clamped;
  }

  syncTextEditorMeta(clamped);
  updateButtons();
  updateProgressiveReveal();
  triggerLiveRenderForPage(page.id, 45);
}

function openTextEditorModal() {
  if (!els.textEditorModal || !els.textEditorTextarea) return;
  if (textEditorCloseTimer) {
    clearTimeout(textEditorCloseTimer);
    textEditorCloseTimer = null;
  }
  const page = getActivePage();
  resetClearConfirm();

  const selStart = els.textInput ? els.textInput.selectionStart : page.text.length;
  const selEnd = els.textInput ? els.textInput.selectionEnd : page.text.length;
  const scrollTop = els.textInput ? els.textInput.scrollTop : 0;

  els.textEditorTextarea.value = page.text || "";
  syncTextEditorMeta(page.text || "");
  if (els.textEditorSync) {
    els.textEditorSync.classList.toggle("hidden", !Boolean(page._liveInFlight));
  }

  els.textEditorModal.classList.remove("is-closing", "hidden");
  requestAnimationFrame(() => {
    if (textEditorWindow) textEditorWindow.clamp();
    els.textEditorTextarea.focus();
    try {
      els.textEditorTextarea.setSelectionRange(selStart, selEnd);
    } catch {
      /* ignore */
    }
    els.textEditorTextarea.scrollTop = scrollTop;
  });
}

function closeTextEditorModal(immediate = false) {
  if (!els.textEditorModal || els.textEditorModal.classList.contains("hidden")) return;
  resetClearConfirm();

  const selStart = els.textEditorTextarea ? els.textEditorTextarea.selectionStart : null;
  const selEnd = els.textEditorTextarea ? els.textEditorTextarea.selectionEnd : null;
  const scrollTop = els.textEditorTextarea ? els.textEditorTextarea.scrollTop : 0;

  const finalizeClose = () => {
    textEditorCloseTimer = null;
    els.textEditorModal.classList.add("hidden");
    els.textEditorModal.classList.remove("is-closing");
    if (!immediate && els.textInput && !els.sectionText.classList.contains("hidden")) {
      els.textInput.focus();
      if (selStart !== null && selEnd !== null) {
        try {
          els.textInput.setSelectionRange(selStart, selEnd);
        } catch {
          /* ignore */
        }
      }
      els.textInput.scrollTop = scrollTop;
    }
  };

  if (immediate || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    finalizeClose();
    return;
  }

  els.textEditorModal.classList.add("is-closing");
  textEditorCloseTimer = setTimeout(finalizeClose, 140);
}

els.textInput.addEventListener("input", () => {
  handleTextChange(els.textInput.value, "inline");
});
els.textInput.addEventListener("paste", (e) => handleSmartPaste(e, "inline"));

if (els.btnExpandText) {
  els.btnExpandText.addEventListener("click", openTextEditorModal);
}

if (els.textEditorTextarea) {
  els.textEditorTextarea.addEventListener("input", () => {
    resetClearConfirm();
    handleTextChange(els.textEditorTextarea.value, "popup");
  });
  els.textEditorTextarea.addEventListener("paste", (e) => handleSmartPaste(e, "popup"));
  els.textEditorTextarea.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      closeTextEditorModal();
    }
  });
}

// ── Smart Paste & Table Builder Modal ────────────────────────────────────────

const MD_SEP_CELL_RE = /^:?-{2,}:?$/;
const MAX_TABLE_COLS = 8;
const MAX_TABLE_ROWS = 30;

function cleanCellText(str) {
  return String(str || "")
    .replace(/\r?\n+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function escapePipeCell(str) {
  return cleanCellText(str).replace(/\|/g, "\\|");
}

function splitPipeCells(line) {
  const s = String(line || "").trim();
  if (!s || !s.includes("|")) return null;
  const cells = [];
  let buf = "";
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "\\" && i + 1 < s.length && s[i + 1] === "|") {
      buf += "|";
      i++;
      continue;
    }
    if (s[i] === "|") {
      cells.push(buf.trim());
      buf = "";
      continue;
    }
    buf += s[i];
  }
  cells.push(buf.trim());
  if (s.startsWith("|") && cells.length && cells[0] === "") cells.shift();
  if (s.endsWith("|") && cells.length && cells[cells.length - 1] === "") cells.pop();
  return cells.length >= 2 ? cells : null;
}

function isMdSeparatorCells(cells) {
  return cells.length >= 2 && cells.every((c) => MD_SEP_CELL_RE.test(c.replace(/\s+/g, "")));
}

function normalizeMatrix(rawRows) {
  if (!rawRows || rawRows.length === 0) return null;
  const rows = rawRows
    .map((r) => r.map((c) => cleanCellText(c)))
    .filter((r) => r.some((c) => c.length > 0))
    .slice(0, MAX_TABLE_ROWS);
  if (rows.length === 0) return null;
  const cols = Math.min(Math.max(...rows.map((r) => r.length)), MAX_TABLE_COLS);
  if (cols < 2) return null;
  return rows.map((r) => {
    if (r.length < cols) return r.concat(Array(cols - r.length).fill(""));
    if (r.length > cols) {
      return r.slice(0, cols - 1).concat([r.slice(cols - 1).filter(Boolean).join(" ")]);
    }
    return r;
  });
}

function extractTableMatrixFromElement(tableEl) {
  const trs = Array.from(tableEl.querySelectorAll("tr"));
  const raw = [];
  trs.forEach((tr) => {
    const cells = Array.from(tr.children)
      .filter((el) => el.tagName === "TD" || el.tagName === "TH")
      .map((el) => cleanCellText(el.innerText || el.textContent || ""));
    if (cells.length >= 2 && cells.some(Boolean)) {
      raw.push(cells);
    }
  });
  return normalizeMatrix(raw);
}

function matrixToMarkdownTable(matrix) {
  const norm = normalizeMatrix(matrix);
  if (!norm) return "";
  const cols = norm[0].length;
  const headerLine = `| ${norm[0].map(escapePipeCell).join(" | ")} |`;
  const sepLine = `| ${Array(cols).fill("---").join(" | ")} |`;
  const bodyLines = norm.slice(1).map((r) => `| ${r.map(escapePipeCell).join(" | ")} |`);
  return [headerLine, sepLine, ...bodyLines].join("\n");
}

function parsePlainTextTableToMatrix(text) {
  const lines = String(text || "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split("\n")
    .map((l) => l.trimEnd())
    .filter((l) => l.trim().length > 0);
  if (lines.length < 2) return null;

  // 1. Coba Markdown pipe table
  const pipeRows = [];
  let hasPipe = false;
  for (const line of lines) {
    const cells = splitPipeCells(line);
    if (!cells) continue;
    hasPipe = true;
    if (isMdSeparatorCells(cells)) continue;
    pipeRows.push(cells);
  }
  if (hasPipe && pipeRows.length >= 2) {
    return normalizeMatrix(pipeRows);
  }

  // 2. Coba TSV (Tab-Separated dari Excel / Sheets / Word / Web)
  const tsvRows = [];
  for (const line of lines) {
    if (!line.includes("\t")) continue;
    const parts = line.split("\t").map((p) => cleanCellText(p));
    if (parts.length >= 2 && parts.some(Boolean)) {
      tsvRows.push(parts);
    }
  }
  if (tsvRows.length >= 2) {
    return normalizeMatrix(tsvRows);
  }
  return null;
}

function convertHtmlClipboardToSmartText(html) {
  if (!html || !/<table[\s>]/i.test(html)) return null;
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, "text/html");
    if (!doc || !doc.body || !doc.body.querySelector("table")) return null;

    const pieces = [];
    const walkNode = (node) => {
      if (!node) return;
      if (node.nodeType === Node.TEXT_NODE) {
        const t = node.textContent.replace(/\s+/g, " ").trim();
        if (t) pieces.push(t);
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      const tag = node.tagName.toUpperCase();
      if (tag === "STYLE" || tag === "SCRIPT" || tag === "META" || tag === "LINK") return;

      if (tag === "TABLE") {
        const mat = extractTableMatrixFromElement(node);
        if (mat) {
          pieces.push(`\n${matrixToMarkdownTable(mat)}\n`);
        }
        return;
      }

      if (node.querySelector && node.querySelector("table")) {
        Array.from(node.childNodes).forEach(walkNode);
        return;
      }

      if (tag === "UL" || tag === "OL") {
        Array.from(node.children).forEach((li, idx) => {
          const txt = cleanCellText(li.textContent || "");
          if (txt) {
            pieces.push(tag === "OL" ? `${idx + 1}. ${txt}` : `- ${txt}`);
          }
        });
        return;
      }

      const blockText = (node.innerText || node.textContent || "")
        .replace(/\r\n/g, "\n")
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean)
        .join("\n");
      if (blockText) pieces.push(blockText);
    };

    Array.from(doc.body.childNodes).forEach(walkNode);
    const joined = pieces
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    return joined || null;
  } catch {
    return null;
  }
}

function insertTextAtCursor(textareaEl, snippet, source) {
  if (!textareaEl) return;
  const cur = textareaEl.value || "";
  const start = Number.isFinite(textareaEl.selectionStart) ? textareaEl.selectionStart : cur.length;
  const end = Number.isFinite(textareaEl.selectionEnd) ? textareaEl.selectionEnd : cur.length;
  const nextVal = (cur.slice(0, start) + snippet + cur.slice(end)).slice(0, MAX_TEXT_CHARS);
  textareaEl.value = nextVal;
  const newPos = Math.min(start + snippet.length, nextVal.length);
  try {
    textareaEl.setSelectionRange(newPos, newPos);
  } catch {
    /* ignore */
  }
  handleTextChange(nextVal, source);
}

function handleSmartPaste(e, source) {
  const dt = e.clipboardData || window.clipboardData;
  if (!dt) return;
  const html = dt.getData("text/html") || "";
  const plain = dt.getData("text/plain") || "";
  const targetEl = source === "popup" ? els.textEditorTextarea : els.textInput;

  // 1. Jika clipboard membawa <table> HTML (mis. salin langsung dari ChatGPT/Gemini/Word)
  const convertedHtml = convertHtmlClipboardToSmartText(html);
  if (convertedHtml) {
    e.preventDefault();
    if (source === "popup") resetClearConfirm();
    insertTextAtCursor(targetEl, convertedHtml, source);
    return;
  }

  // 2. Jika teks biasa berupa TSV murni (Excel/Sheets), konversi ke Markdown pipe rapi
  if (plain.includes("\t") && !plain.includes("|")) {
    const tsvMat = parsePlainTextTableToMatrix(plain);
    if (tsvMat) {
      e.preventDefault();
      if (source === "popup") resetClearConfirm();
      insertTextAtCursor(targetEl, matrixToMarkdownTable(tsvMat), source);
    }
  }
}

function detectTablesSummary(text) {
  if (!text || (!text.includes("|") && !text.includes("\t"))) {
    return { count: 0, cols: 0, rows: 0 };
  }
  const lines = String(text).replace(/\r\n/g, "\n").split("\n");
  let count = 0;
  let lastCols = 0;
  let lastRows = 0;
  let i = 0;

  while (i < lines.length) {
    const firstPipe = splitPipeCells(lines[i]);
    if (firstPipe && !isMdSeparatorCells(firstPipe) && i + 1 < lines.length) {
      const secondPipe = splitPipeCells(lines[i + 1]);
      if (secondPipe && (isMdSeparatorCells(secondPipe) || Math.abs(secondPipe.length - firstPipe.length) <= 1)) {
        let rows = 1;
        let maxC = firstPipe.length;
        let j = i + 1;
        if (isMdSeparatorCells(secondPipe)) {
          j++;
        } else {
          rows++;
          maxC = Math.max(maxC, secondPipe.length);
          j++;
        }
        while (j < lines.length) {
          const c = splitPipeCells(lines[j]);
          if (!c) break;
          if (!isMdSeparatorCells(c)) {
            rows++;
            maxC = Math.max(maxC, c.length);
          }
          j++;
        }
        count++;
        lastCols = Math.min(maxC, MAX_TABLE_COLS);
        lastRows = rows;
        i = j;
        continue;
      }
    }

    if (lines[i].includes("\t")) {
      const p1 = lines[i].split("\t").map((s) => s.trim());
      if (p1.length >= 2 && p1.some(Boolean)) {
        let rows = 1;
        let maxC = p1.length;
        let j = i + 1;
        while (j < lines.length && lines[j].includes("\t")) {
          const pj = lines[j].split("\t").map((s) => s.trim());
          if (pj.length < 2 || Math.abs(pj.length - p1.length) > 1) break;
          rows++;
          maxC = Math.max(maxC, pj.length);
          j++;
        }
        if (rows >= 2) {
          count++;
          lastCols = Math.min(maxC, MAX_TABLE_COLS);
          lastRows = rows;
          i = j;
          continue;
        }
      }
    }
    i++;
  }

  return { count, cols: lastCols, rows: lastRows };
}

function syncTableDetectedUI(textVal) {
  if (!els.tableDetectedBar) return;
  const info = detectTablesSummary(textVal);
  const hasTable = info.count > 0;
  els.tableDetectedBar.classList.toggle("hidden", !hasTable);
  if (hasTable && els.tableDetectedLabel) {
    els.tableDetectedLabel.textContent =
      info.count === 1
        ? `Tabel · ${info.cols}×${info.rows}`
        : `${info.count} tabel terdeteksi`;
  }
}

function syncTableBorderUI(page = getActivePage()) {
  if (!page) return;
  const activeBorder = page.tableBorder || "grid";
  [els.tableBorderGroup, els.tableModalBorderGroup].forEach((grp) => {
    if (!grp) return;
    grp.querySelectorAll(".pill").forEach((p) => {
      p.classList.toggle("active", p.dataset.tableBorder === activeBorder);
    });
  });
}

function setTableBorderForActivePage(nextBorder) {
  if (!["grid", "minimal", "none"].includes(nextBorder)) return;
  const page = getActivePage();
  if (page.tableBorder === nextBorder) return;
  page.tableBorder = nextBorder;
  syncTableBorderUI(page);
  triggerLiveRenderForPage(page.id, 0);
}

[els.tableBorderGroup, els.tableModalBorderGroup].forEach((grp) => {
  if (!grp) return;
  grp.addEventListener("click", (e) => {
    const btn = e.target.closest(".pill");
    if (!btn) return;
    setTableBorderForActivePage(btn.dataset.tableBorder);
  });
});

// ── Table Builder Modal State & Handlers ─────────────────────────────────────

function createDefaultTableMatrix() {
  return [
    ["Aspek", "Kolom 1", "Kolom 2"],
    ["Baris 1", "", ""],
    ["Baris 2", "", ""],
  ];
}

let tableBuilderMatrix = createDefaultTableMatrix();
let tableBuilderSource = "inline";
let tableBuilderSelStart = null;
let tableBuilderSelEnd = null;
let tablePasteStatusTimer = null;

function isTableBuilderOpen() {
  return Boolean(els.tableBuilderModal && !els.tableBuilderModal.classList.contains("hidden"));
}

function showTablePasteStatus(msg, isWarn = false) {
  if (!els.tablePasteStatus) return;
  clearTimeout(tablePasteStatusTimer);
  els.tablePasteStatus.textContent = msg;
  els.tablePasteStatus.classList.toggle("is-warn", isWarn);
  els.tablePasteStatus.classList.remove("hidden");
  tablePasteStatusTimer = setTimeout(() => {
    if (els.tablePasteStatus) els.tablePasteStatus.classList.add("hidden");
  }, 3600);
}

function renderTableBuilderGrid() {
  if (!els.tableBuilderGrid) return;
  const rows = tableBuilderMatrix.length;
  const cols = rows > 0 ? tableBuilderMatrix[0].length : 0;

  if (els.tableBuilderDim) {
    els.tableBuilderDim.textContent = `${cols} kolom × ${rows} baris`;
  }
  if (els.btnTblAddRow) els.btnTblAddRow.disabled = rows >= MAX_TABLE_ROWS;
  if (els.btnTblDelRow) els.btnTblDelRow.disabled = rows <= 2;
  if (els.btnTblAddCol) els.btnTblAddCol.disabled = cols >= MAX_TABLE_COLS;
  if (els.btnTblDelCol) els.btnTblDelCol.disabled = cols <= 2;

  els.tableBuilderGrid.innerHTML = "";
  const thead = document.createElement("thead");
  const tbody = document.createElement("tbody");

  tableBuilderMatrix.forEach((rowArr, rIdx) => {
    const tr = document.createElement("tr");
    rowArr.forEach((cellVal, cIdx) => {
      const cellEl = document.createElement(rIdx === 0 ? "th" : "td");
      const ta = document.createElement("textarea");
      ta.className = "table-cell-input";
      ta.rows = rIdx === 0 ? 1 : 2;
      ta.value = cellVal;
      ta.placeholder = rIdx === 0 ? `Judul ${cIdx + 1}` : "Isi sel...";
      ta.addEventListener("input", () => {
        tableBuilderMatrix[rIdx][cIdx] = ta.value;
      });
      cellEl.appendChild(ta);
      tr.appendChild(cellEl);
    });
    if (rIdx === 0) {
      thead.appendChild(tr);
    } else {
      tbody.appendChild(tr);
    }
  });

  els.tableBuilderGrid.appendChild(thead);
  els.tableBuilderGrid.appendChild(tbody);
}

function openTableBuilderModal(source = "inline") {
  if (!els.tableBuilderModal) return;
  tableBuilderSource = source;
  const refEl = source === "popup" ? els.textEditorTextarea : els.textInput;
  tableBuilderSelStart = refEl && Number.isFinite(refEl.selectionStart) ? refEl.selectionStart : null;
  tableBuilderSelEnd = refEl && Number.isFinite(refEl.selectionEnd) ? refEl.selectionEnd : null;

  if (els.tablePasteInput) els.tablePasteInput.value = "";
  if (els.tablePasteStatus) els.tablePasteStatus.classList.add("hidden");
  syncTableBorderUI(getActivePage());
  renderTableBuilderGrid();

  els.tableBuilderModal.classList.remove("hidden");
  requestAnimationFrame(() => {
    if (tableBuilderWindow) tableBuilderWindow.clamp();
    if (els.tablePasteInput) els.tablePasteInput.focus();
  });
}

function closeTableBuilderModal() {
  if (!els.tableBuilderModal) return;
  els.tableBuilderModal.classList.add("hidden");
}

function handleTableBuilderPastePayload(html, plain) {
  let mat = null;
  if (html && /<table[\s>]/i.test(html)) {
    try {
      const doc = new DOMParser().parseFromString(html, "text/html");
      const tbl = doc && doc.body && doc.body.querySelector("table");
      if (tbl) mat = extractTableMatrixFromElement(tbl);
    } catch {
      /* ignore */
    }
  }
  if (!mat && plain) {
    mat = parsePlainTextTableToMatrix(plain);
  }
  if (mat && mat.length >= 2 && mat[0].length >= 2) {
    tableBuilderMatrix = mat;
    renderTableBuilderGrid();
    showTablePasteStatus(`Berhasil menempel ${mat[0].length} kolom × ${mat.length} baris.`);
    if (els.tablePasteInput) els.tablePasteInput.value = "";
    return true;
  }
  showTablePasteStatus("Format tabel belum terbaca — pastikan menyalin tabel utuh (minimal 2 kolom × 2 baris).", true);
  return false;
}

if (els.btnOpenTableInline) {
  els.btnOpenTableInline.addEventListener("click", () => openTableBuilderModal("inline"));
}
if (els.btnOpenTablePopup) {
  els.btnOpenTablePopup.addEventListener("click", () => openTableBuilderModal("popup"));
}
if (els.btnCloseTableModal) {
  els.btnCloseTableModal.addEventListener("click", closeTableBuilderModal);
}
if (els.btnCancelTableModal) {
  els.btnCancelTableModal.addEventListener("click", closeTableBuilderModal);
}
if (els.tableBuilderModal) {
  els.tableBuilderModal.addEventListener("click", (e) => {
    const justInteracted = Date.now() - Number(els.tableBuilderModal.dataset.winDragEndAt || 0) < 220;
    if (!justInteracted && e.target === els.tableBuilderModal) closeTableBuilderModal();
  });
}

if (els.tablePasteInput) {
  els.tablePasteInput.addEventListener("paste", (e) => {
    const dt = e.clipboardData || window.clipboardData;
    if (!dt) return;
    e.preventDefault();
    handleTableBuilderPastePayload(dt.getData("text/html") || "", dt.getData("text/plain") || "");
  });
  els.tablePasteInput.addEventListener("input", () => {
    const val = els.tablePasteInput.value;
    if (val.includes("\n") && (val.includes("|") || val.includes("\t"))) {
      handleTableBuilderPastePayload("", val);
    }
  });
}

if (els.btnTblAddRow) {
  els.btnTblAddRow.addEventListener("click", () => {
    if (tableBuilderMatrix.length >= MAX_TABLE_ROWS) return;
    const cols = tableBuilderMatrix[0].length;
    tableBuilderMatrix.push(Array(cols).fill(""));
    renderTableBuilderGrid();
  });
}
if (els.btnTblDelRow) {
  els.btnTblDelRow.addEventListener("click", () => {
    if (tableBuilderMatrix.length <= 2) return;
    tableBuilderMatrix.pop();
    renderTableBuilderGrid();
  });
}
if (els.btnTblAddCol) {
  els.btnTblAddCol.addEventListener("click", () => {
    if (tableBuilderMatrix[0].length >= MAX_TABLE_COLS) return;
    const nextNum = tableBuilderMatrix[0].length + 1;
    tableBuilderMatrix.forEach((row, idx) => {
      row.push(idx === 0 ? `Kolom ${nextNum}` : "");
    });
    renderTableBuilderGrid();
  });
}
if (els.btnTblDelCol) {
  els.btnTblDelCol.addEventListener("click", () => {
    if (tableBuilderMatrix[0].length <= 2) return;
    tableBuilderMatrix.forEach((row) => row.pop());
    renderTableBuilderGrid();
  });
}
if (els.btnTblReset) {
  els.btnTblReset.addEventListener("click", () => {
    tableBuilderMatrix = createDefaultTableMatrix();
    if (els.tablePasteInput) els.tablePasteInput.value = "";
    renderTableBuilderGrid();
  });
}

if (els.btnInsertTable) {
  els.btnInsertTable.addEventListener("click", () => {
    const md = matrixToMarkdownTable(tableBuilderMatrix);
    if (!md) {
      showTablePasteStatus("Isi minimal 1 sel di tabel sebelum menyisipkan.", true);
      return;
    }
    const targetEl = tableBuilderSource === "popup" ? els.textEditorTextarea : els.textInput;
    const cur = (targetEl && targetEl.value) || "";
    const start = tableBuilderSelStart !== null ? tableBuilderSelStart : cur.length;
    const end = tableBuilderSelEnd !== null ? tableBuilderSelEnd : cur.length;
    const before = cur.slice(0, start);
    const after = cur.slice(end);
    const leadNl = before.length === 0 ? "" : before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n";
    const trailNl = after.length === 0 ? "\n" : after.startsWith("\n\n") ? "" : after.startsWith("\n") ? "\n" : "\n\n";
    const snippet = `${leadNl}${md}${trailNl}`;

    if (targetEl) {
      try {
        targetEl.setSelectionRange(start, end);
      } catch {
        /* ignore */
      }
      insertTextAtCursor(targetEl, snippet, tableBuilderSource);
      targetEl.focus();
    }
    closeTableBuilderModal();
  });
}

if (els.btnCloseTextEditor) {
  els.btnCloseTextEditor.addEventListener("click", () => closeTextEditorModal());
}
if (els.btnDoneTextEditor) {
  els.btnDoneTextEditor.addEventListener("click", () => closeTextEditorModal());
}
if (els.textEditorModal) {
  els.textEditorModal.addEventListener("click", (e) => {
    const justInteracted = Date.now() - Number(els.textEditorModal.dataset.winDragEndAt || 0) < 220;
    if (!justInteracted && e.target === els.textEditorModal) closeTextEditorModal();
  });
}
if (els.btnClearTextEditor) {
  els.btnClearTextEditor.addEventListener("click", () => {
    if (els.btnClearTextEditor.disabled) return;
    if (!els.btnClearTextEditor.classList.contains("is-confirming")) {
      els.btnClearTextEditor.classList.add("is-confirming");
      els.btnClearTextEditor.textContent = "Yakin hapus?";
      clearConfirmTimer = setTimeout(resetClearConfirm, 3000);
      return;
    }
    resetClearConfirm();
    handleTextChange("", "popup");
    if (els.textEditorTextarea) {
      els.textEditorTextarea.value = "";
      els.textEditorTextarea.focus();
    }
  });
}

els.swatchRow.addEventListener("click", (e) => {
  const sw = e.target.closest(".swatch");
  if (!sw) return;
  const page = getActivePage();
  page.inkColor = sw.dataset.color;
  els.inkPicker.value = page.inkColor;
  els.swatchRow.querySelectorAll(".swatch").forEach((s) => s.classList.remove("active"));
  sw.classList.add("active");
  triggerLiveRenderForPage(page.id, 0);
});

els.inkPicker.addEventListener("input", (e) => {
  const page = getActivePage();
  page.inkColor = e.target.value;
  els.swatchRow.querySelectorAll(".swatch").forEach((s) => s.classList.remove("active"));
  triggerLiveRenderForPage(page.id, 45);
});

els.seedInput.addEventListener("input", () => {
  const page = getActivePage();
  page.seedInput = els.seedInput.value;
  if (page.seedInput.trim() === "") {
    page.implicitSeed = Math.floor(Math.random() * 999999);
  }
  triggerLiveRenderForPage(page.id, 55);
});

let randomSeedInFlight = false;

els.btnRandomSeed.addEventListener("click", async () => {
  const page = getActivePage();
  const pageId = page.id;
  if (page.chaosAuto) {
    const newSeed = String(Math.floor(Math.random() * 999999));
    page.seedInput = newSeed;
    if (state.activePageId === pageId) els.seedInput.value = newSeed;
    triggerLiveRenderForPage(pageId, 0);
    return;
  }

  if (randomSeedInFlight) return;
  randomSeedInFlight = true;
  setButtonLoading(els.btnRandomSeed, true, "Mengacak...");
  try {
    const params = new URLSearchParams({
      chaos: String(page.chaos),
      style_name: page.styleName,
    });
    const res = await fetch(`/api/random-seed?${params.toString()}`);
    const seedVal = res.ok
      ? String((await res.json()).seed)
      : String(Math.floor(Math.random() * 999999));
    const target = getPageById(pageId);
    if (target) {
      target.seedInput = seedVal;
      if (state.activePageId === pageId) els.seedInput.value = seedVal;
      triggerLiveRenderForPage(pageId, 0);
    }
  } catch {
    const fallback = String(Math.floor(Math.random() * 999999));
    const target = getPageById(pageId);
    if (target) {
      target.seedInput = fallback;
      if (state.activePageId === pageId) els.seedInput.value = fallback;
      triggerLiveRenderForPage(pageId, 0);
    }
  } finally {
    randomSeedInFlight = false;
    setButtonLoading(els.btnRandomSeed, false);
    els.btnRandomSeed.disabled = false;
  }
});

els.btnChaosAuto.addEventListener("click", () => {
  const page = getActivePage();
  page.chaosAuto = !page.chaosAuto;
  updateChaosUI();
  triggerLiveRenderForPage(page.id, 0);
});

els.chaosSlider.addEventListener("input", () => {
  const page = getActivePage();
  if (page.chaosAuto) return;
  page.chaosSliderVal = Number(els.chaosSlider.value);
  updateChaosUI();
  triggerLiveRenderForPage(page.id, 35);
});

els.btnDetect.addEventListener("click", () => {
  const page = getActivePage();
  if (page.file) detectPaperForPage(page.id, true);
});

els.btnReloadPreview.addEventListener("click", () => {
  const page = getActivePage();
  if (!page.file) return;
  if (page.activeTab === "result" && page.text.trim() && page.paperId) {
    setLiveSyncing(true, true);
    triggerLiveRenderForPage(page.id, 0);
  } else {
    detectPaperForPage(page.id, true);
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
  const page = getActivePage();
  page.activeTab = tab.dataset.tab;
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

    els.demoPhaseLabel.textContent = "Ubah Gaya Seketika";
    applyDemoLook('"HWCursive", cursive', "400", "#141450", "Cursive", "Normal", 48219);
    await demoWait(1100);
    if (demoStopFlag) return;

    els.demoPhaseLabel.textContent = "Ubah Ketebalan & Warna";
    applyDemoLook('"HWCursive", cursive', "700", "#111111", "Cursive", "Bold", 48219);
    await demoWait(1100);
    if (demoStopFlag) return;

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

// ── Modal More Fonts (macOS Floating & Draggable Window) ─────────────────────

let moreFontsHasCustomPos = false;

function clampMoreFontsWindow() {
  if (!els.moreFontsCard) return;
  const card = els.moreFontsCard;
  const rect = card.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return;

  const pad = 8;
  const maxX = Math.max(pad, window.innerWidth - rect.width - pad);
  const maxY = Math.max(pad, window.innerHeight - rect.height - pad);
  const curLeft = parseFloat(card.style.left);
  const curTop = parseFloat(card.style.top);

  const clampedLeft = Math.min(Math.max(pad, Number.isFinite(curLeft) ? curLeft : rect.left), maxX);
  const clampedTop = Math.min(Math.max(pad, Number.isFinite(curTop) ? curTop : rect.top), maxY);
  card.style.left = `${Math.round(clampedLeft)}px`;
  card.style.top = `${Math.round(clampedTop)}px`;
}

function openMoreFontsModal() {
  if (!els.moreFontsModal || !els.moreFontsCard) return;
  els.moreFontsModal.classList.remove("hidden");
  if (!moreFontsHasCustomPos) {
    els.moreFontsCard.style.left = "24px";
    els.moreFontsCard.style.top = "82px";
  }
  syncStyleSelectionUI(getActivePage());
  requestAnimationFrame(clampMoreFontsWindow);
}

function closeMoreFontsModal() {
  if (!els.moreFontsModal) return;
  els.moreFontsModal.classList.add("hidden");
}

function toggleMoreFontsModal() {
  if (!els.moreFontsModal) return;
  if (els.moreFontsModal.classList.contains("hidden")) {
    openMoreFontsModal();
  } else {
    closeMoreFontsModal();
  }
}

if (els.moreFontsBtnClose) {
  els.moreFontsBtnClose.addEventListener("click", closeMoreFontsModal);
}
if (els.moreFontsBtnMin && els.moreFontsCard) {
  els.moreFontsBtnMin.addEventListener("click", () => {
    els.moreFontsCard.classList.toggle("is-compact");
    requestAnimationFrame(clampMoreFontsWindow);
  });
}
if (els.moreFontsBtnMax && els.moreFontsCard) {
  els.moreFontsBtnMax.addEventListener("click", () => {
    els.moreFontsCard.classList.toggle("is-expanded");
    setTimeout(clampMoreFontsWindow, 240);
  });
}

if (els.moreFontsTitlebar && els.moreFontsCard) {
  let dragState = null;

  els.moreFontsTitlebar.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    if (e.target.closest(".mac-dot")) return;

    const card = els.moreFontsCard;
    const rect = card.getBoundingClientRect();
    card.style.left = `${Math.round(rect.left)}px`;
    card.style.top = `${Math.round(rect.top)}px`;
    card.classList.add("is-dragging");

    dragState = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originLeft: rect.left,
      originTop: rect.top,
      width: rect.width,
      height: rect.height,
    };

    try {
      els.moreFontsTitlebar.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    e.preventDefault();
  });

  els.moreFontsTitlebar.addEventListener("pointermove", (e) => {
    if (!dragState || e.pointerId !== dragState.pointerId) return;
    const pad = 8;
    const maxX = Math.max(pad, window.innerWidth - dragState.width - pad);
    const maxY = Math.max(pad, window.innerHeight - dragState.height - pad);
    const nextX = Math.min(Math.max(pad, dragState.originLeft + (e.clientX - dragState.startX)), maxX);
    const nextY = Math.min(Math.max(pad, dragState.originTop + (e.clientY - dragState.startY)), maxY);
    els.moreFontsCard.style.left = `${Math.round(nextX)}px`;
    els.moreFontsCard.style.top = `${Math.round(nextY)}px`;
    moreFontsHasCustomPos = true;
  });

  const endDrag = (e) => {
    if (!dragState || e.pointerId !== dragState.pointerId) return;
    els.moreFontsCard.classList.remove("is-dragging");
    try {
      els.moreFontsTitlebar.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    dragState = null;
  };

  els.moreFontsTitlebar.addEventListener("pointerup", endDrag);
  els.moreFontsTitlebar.addEventListener("pointercancel", endDrag);
  window.addEventListener("resize", () => {
    if (els.moreFontsModal && !els.moreFontsModal.classList.contains("hidden")) {
      clampMoreFontsWindow();
    }
  });
}

// ── Jendela Pop-Up Draggable & Resizable (Editor Teks + Susun Tabel) ──────

function setupWindowDragAndResize(modalEl, { minWidth = 380, minHeight = 280 } = {}) {
  if (!modalEl) return null;
  const card = modalEl.querySelector(".modal-card");
  const header = card ? card.querySelector(".modal-header") : null;
  if (!card || !header) return null;

  card.classList.add("win-window-card");
  header.classList.add("win-window-header");

  const CURSOR_MAP = {
    nw: "nwse-resize",
    se: "nwse-resize",
    ne: "nesw-resize",
    sw: "nesw-resize",
    n: "ns-resize",
    s: "ns-resize",
    e: "ew-resize",
    w: "ew-resize",
  };

  function detectResizeDirs(e) {
    const grip = e.target && e.target.closest ? e.target.closest(".win-resize-grip") : null;
    if (grip) return "se";
    const rect = card.getBoundingClientRect();
    const outTol = 8;
    if (
      e.clientX < rect.left - outTol ||
      e.clientX > rect.right + outTol ||
      e.clientY < rect.top - outTol ||
      e.clientY > rect.bottom + outTol
    ) {
      return "";
    }
    if (e.clientX >= rect.right - 20 && e.clientY >= rect.bottom - 20) return "se";
    const edge = 8;
    const nearN = e.clientY <= rect.top + edge;
    const nearS = e.clientY >= rect.bottom - edge;
    const nearW = e.clientX <= rect.left + edge;
    const nearE = e.clientX >= rect.right - edge;
    return (nearN ? "n" : nearS ? "s" : "") + (nearW ? "w" : nearE ? "e" : "");
  }

  function promoteToFloating() {
    if (card.classList.contains("is-window-managed")) return;
    card.classList.add("is-window-settled");
    const rect = card.getBoundingClientRect();
    card.style.left = `${Math.round(rect.left)}px`;
    card.style.top = `${Math.round(rect.top)}px`;
    card.style.width = `${Math.round(rect.width)}px`;
    card.style.height = `${Math.round(rect.height)}px`;
    card.classList.add("is-window-managed");
  }

  function clampToViewport() {
    if (!card.classList.contains("is-window-managed") || modalEl.classList.contains("hidden")) return;
    const pad = 8;
    const maxAvailW = Math.max(220, window.innerWidth - pad * 2);
    const maxAvailH = Math.max(200, window.innerHeight - pad * 2);
    const effMinW = Math.min(minWidth, maxAvailW);
    const effMinH = Math.min(minHeight, maxAvailH);
    const rect = card.getBoundingClientRect();
    const nextW = Math.min(Math.max(effMinW, rect.width), maxAvailW);
    const nextH = Math.min(Math.max(effMinH, rect.height), maxAvailH);
    const nextX = Math.min(Math.max(pad, rect.left), Math.max(pad, window.innerWidth - nextW - pad));
    const nextY = Math.min(Math.max(pad, rect.top), Math.max(pad, window.innerHeight - nextH - pad));
    card.style.width = `${Math.round(nextW)}px`;
    card.style.height = `${Math.round(nextH)}px`;
    card.style.left = `${Math.round(nextX)}px`;
    card.style.top = `${Math.round(nextY)}px`;
  }

  let dragState = null;
  let resizeState = null;

  modalEl.addEventListener("pointerdown", (e) => {
    if (modalEl.classList.contains("hidden")) return;
    if (e.button !== 0 && e.pointerType === "mouse") return;
    const dirs = detectResizeDirs(e);
    if (dirs) {
      promoteToFloating();
      const rect = card.getBoundingClientRect();
      resizeState = {
        pointerId: e.pointerId,
        dirs,
        startX: e.clientX,
        startY: e.clientY,
        originLeft: rect.left,
        originTop: rect.top,
        originRight: rect.right,
        originBottom: rect.bottom,
        originW: rect.width,
        originH: rect.height,
      };
      card.classList.add("is-window-interacting");
      try {
        modalEl.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      e.preventDefault();
      return;
    }

    if (!header.contains(e.target)) return;
    if (e.target.closest("button, a, input, textarea, select, label")) return;

    promoteToFloating();
    const rect = card.getBoundingClientRect();
    dragState = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originLeft: rect.left,
      originTop: rect.top,
      width: rect.width,
      height: rect.height,
    };
    card.classList.add("is-window-interacting", "is-window-dragging");
    try {
      modalEl.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    e.preventDefault();
  });

  modalEl.addEventListener("pointermove", (e) => {
    if (modalEl.classList.contains("hidden")) return;
    if (resizeState && e.pointerId === resizeState.pointerId) {
      const pad = 8;
      const effMinW = Math.min(minWidth, window.innerWidth - pad * 2);
      const effMinH = Math.min(minHeight, window.innerHeight - pad * 2);
      const dx = e.clientX - resizeState.startX;
      const dy = e.clientY - resizeState.startY;
      const dirs = resizeState.dirs;

      let left = resizeState.originLeft;
      let top = resizeState.originTop;
      let w = resizeState.originW;
      let h = resizeState.originH;

      if (dirs.includes("e")) {
        w = Math.min(Math.max(effMinW, resizeState.originW + dx), window.innerWidth - left - pad);
      } else if (dirs.includes("w")) {
        const nextL = Math.min(Math.max(pad, resizeState.originLeft + dx), resizeState.originRight - effMinW);
        left = nextL;
        w = resizeState.originRight - nextL;
      }

      if (dirs.includes("s")) {
        h = Math.min(Math.max(effMinH, resizeState.originH + dy), window.innerHeight - top - pad);
      } else if (dirs.includes("n")) {
        const nextT = Math.min(Math.max(pad, resizeState.originTop + dy), resizeState.originBottom - effMinH);
        top = nextT;
        h = resizeState.originBottom - nextT;
      }

      card.style.left = `${Math.round(left)}px`;
      card.style.top = `${Math.round(top)}px`;
      card.style.width = `${Math.round(w)}px`;
      card.style.height = `${Math.round(h)}px`;
      return;
    }

    if (dragState && e.pointerId === dragState.pointerId) {
      const pad = 8;
      const maxX = Math.max(pad, window.innerWidth - dragState.width - pad);
      const maxY = Math.max(pad, window.innerHeight - dragState.height - pad);
      const nextX = Math.min(Math.max(pad, dragState.originLeft + (e.clientX - dragState.startX)), maxX);
      const nextY = Math.min(Math.max(pad, dragState.originTop + (e.clientY - dragState.startY)), maxY);
      card.style.left = `${Math.round(nextX)}px`;
      card.style.top = `${Math.round(nextY)}px`;
      return;
    }

    const hoverDirs = detectResizeDirs(e);
    const cur = CURSOR_MAP[hoverDirs] || "";
    card.style.cursor = cur;
    modalEl.style.cursor = cur;
  });

  const endInteraction = (e) => {
    const activeDrag = dragState && e.pointerId === dragState.pointerId;
    const activeResize = resizeState && e.pointerId === resizeState.pointerId;
    if (!activeDrag && !activeResize) return;
    dragState = null;
    resizeState = null;
    card.classList.remove("is-window-interacting", "is-window-dragging");
    card.style.cursor = "";
    modalEl.style.cursor = "";
    modalEl.dataset.winDragEndAt = String(Date.now());
    try {
      modalEl.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  };

  modalEl.addEventListener("pointerup", endInteraction);
  modalEl.addEventListener("pointercancel", endInteraction);
  window.addEventListener("resize", clampToViewport);
  return { clamp: clampToViewport };
}

const textEditorWindow = setupWindowDragAndResize(els.textEditorModal, { minWidth: 380, minHeight: 280 });
const tableBuilderWindow = setupWindowDragAndResize(els.tableBuilderModal, { minWidth: 440, minHeight: 340 });

// ── Modal Hidden Watermark (Trigger via Icon HW di Header) ─────────────────

function syncWatermarkUI() {
  const on = els.watermarkToggle
    ? Boolean(els.watermarkToggle.checked)
    : Boolean(state.watermarkEnabled);
  state.watermarkEnabled = on;
  if (els.watermarkStateText) {
    els.watermarkStateText.textContent = on ? "ON" : "OFF";
    els.watermarkStateText.classList.toggle("is-on", on);
  }
}

function openWatermarkModal() {
  if (!els.watermarkModal) return;
  syncWatermarkUI();
  els.watermarkModal.classList.remove("hidden");
}

function closeWatermarkModal() {
  if (!els.watermarkModal) return;
  els.watermarkModal.classList.add("hidden");
}

if (els.btnHwSecret) {
  els.btnHwSecret.addEventListener("click", openWatermarkModal);
}
if (els.wmBtnClose) {
  els.wmBtnClose.addEventListener("click", closeWatermarkModal);
}
if (els.watermarkModal) {
  els.watermarkModal.addEventListener("click", (e) => {
    if (e.target === els.watermarkModal) closeWatermarkModal();
  });
}
if (els.watermarkToggle) {
  els.watermarkToggle.addEventListener("change", () => {
    state.watermarkEnabled = Boolean(els.watermarkToggle.checked);
    syncWatermarkUI();
  });
}

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    if (els.alertModal && !els.alertModal.classList.contains("hidden")) {
      closeAlertModal();
    } else if (!els.notPaperModal.classList.contains("hidden")) {
      closeNotPaperModal();
    } else if (isTableBuilderOpen()) {
      closeTableBuilderModal();
    } else if (isTextEditorOpen()) {
      closeTextEditorModal();
    } else if (els.watermarkModal && !els.watermarkModal.classList.contains("hidden")) {
      closeWatermarkModal();
    } else if (els.aboutModal && !els.aboutModal.classList.contains("hidden")) {
      closeAboutModal();
    } else if (els.moreFontsModal && !els.moreFontsModal.classList.contains("hidden")) {
      closeMoreFontsModal();
    } else if (!els.guideModal.classList.contains("hidden")) {
      closeGuideModal();
    } else if (!els.downloadModal.classList.contains("hidden")) {
      closeDownloadModal();
    }
  }
});

init();
