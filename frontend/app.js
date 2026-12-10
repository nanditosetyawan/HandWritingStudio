// Tidak ada batas jumlah halaman (bebas >25 halaman)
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
    queuedOverflowText: "",
    flowFromPrev: false,
    flowJoiner: " ",
    contIndent: 0,
    autoOverflow: false,
    paperSync: "unchecked",
    styleSync: "unchecked",
    _paperFromSync: false,
    _styleFromSync: false,
    _pendingFittedText: null,
    _pendingOverflowTail: "",
    _pendingOverflowJoiner: " ",
    _pendingOverflowContIndent: 0,
    styleName: defaultStyleName,
    fontScale: 100,
    inkWeight: "normal",
    inkColor: "#141450",
    tableBorder: "grid",
    seedInput: "",
    implicitSeed: Math.floor(Math.random() * 999999),
    chaosAuto: true,
    chaosSliderVal: 65,
    customNaturalAuto: true,
    customNaturalVal: 50,
    fatigueEnabled: false,
    randCapsRate: 0,
    randCapsLetters: "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
    lineFlow: 50,
    variantProb: 50,
    tipexStrokes: [],
    imagePlacements: [],
    _lastRenderedPageIdx: 0,
    chaos: 1.0,
    filter: sharedFilter ? cloneFilter(sharedFilter) : defaultFilterState(),
    activeTab: "result",
    previews: {
      result: null,
      lines: null,
      paper: null,
    },
    stats: null,
    _renderGen: 0,
    _liveEpoch: 0,
    _detectInFlight: false,
    _liveInFlight: false,
    _livePending: false,
    _liveQueued: false,
    _liveAbortController: null,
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
  paperSyncMode: "unchecked",
  paperJustDiverged: false,
  styleSyncMode: "unchecked",
  styleJustDiverged: false,
  watermarkEnabled: true,
  hasEnteredWorkspace: false,
  downloadFormats: new Set(),
  downloadInFlight: false,
  draggedPageId: null,
  tipexMode: false,
  tipexWidthMode: "medium",
  embeddedImages: {},
  selectedEmbedToken: null,
  selectedEmbedPageId: null,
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
  controlsScrollCol: document.getElementById("controls-scroll-col"),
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
  paperSettingsRows: document.getElementById("paper-settings-rows"),
  paperSyncControl: document.getElementById("paper-sync-control"),
  btnSyncPaper: document.getElementById("btn-sync-paper"),
  paperSyncTooltip: document.getElementById("paper-sync-tooltip"),
  styleSyncControl: document.getElementById("style-sync-control"),
  btnSyncStyle: document.getElementById("btn-sync-style"),
  styleSyncTooltip: document.getElementById("style-sync-tooltip"),
  styleLockZone: document.getElementById("style-lock-zone"),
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
  btnInsertImageInline: document.getElementById("btn-insert-image-inline"),
  btnInsertImagePopup: document.getElementById("btn-insert-image-popup"),
  embedImageInput: document.getElementById("embed-image-input"),
  embedOverlayLayer: document.getElementById("embed-overlay-layer"),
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
  fontScaleBox: document.getElementById("font-scale-box"),
  fontScaleSliderWrap: document.getElementById("font-scale-slider-wrap"),
  fontScaleSlider: document.getElementById("font-scale-slider"),
  fontScaleBadge: document.getElementById("font-scale-badge"),
  btnFontScaleDec: document.getElementById("btn-font-scale-dec"),
  btnFontScaleInc: document.getElementById("btn-font-scale-inc"),
  btnFontScaleReset: document.getElementById("btn-font-scale-reset"),
  tipexBox: document.getElementById("tipex-box"),
  btnTipexToggle: document.getElementById("btn-tipex-toggle"),
  tipexSubLabel: document.getElementById("tipex-sub-label"),
  tipexStatusBadge: document.getElementById("tipex-status-badge"),
  tipexToolsRow: document.getElementById("tipex-tools-row"),
  tipexWidthGroup: document.getElementById("tipex-width-group"),
  btnTipexUndo: document.getElementById("btn-tipex-undo"),
  btnTipexClear: document.getElementById("btn-tipex-clear"),
  tipexGestureHint: document.getElementById("tipex-gesture-hint"),
  tipexCursorLayer: document.getElementById("tipex-cursor-layer"),
  tipexShooter: document.getElementById("tipex-shooter"),
  tipexDispenserWrap: document.getElementById("tipex-dispenser-wrap"),
  tipexLiveStrip: document.getElementById("tipex-live-strip"),
  weightGroup: document.getElementById("weight-group"),
  swatchRow: document.getElementById("swatch-row"),
  inkPicker: document.getElementById("ink-picker"),
  seedInput: document.getElementById("seed-input"),
  btnRandomSeed: document.getElementById("btn-random-seed"),
  chaosBox: document.getElementById("chaos-box"),
  chaosTitleLabel: document.getElementById("chaos-title-label"),
  chaosTicks: document.getElementById("chaos-ticks"),
  btnChaosAuto: document.getElementById("btn-chaos-auto"),
  chaosSliderWrap: document.getElementById("chaos-slider-wrap"),
  chaosSlider: document.getElementById("chaos-slider"),
  chaosValueBadge: document.getElementById("chaos-value-badge"),
  btnOpenAdvance: document.getElementById("btn-open-advance"),
  advanceTriggerSub: document.getElementById("advance-trigger-sub"),
  advanceActiveBadge: document.getElementById("advance-active-badge"),
  advanceModal: document.getElementById("advance-modal"),
  advanceCard: document.getElementById("advance-card"),
  advanceTitlebar: document.getElementById("advance-titlebar"),
  advanceBtnClose: document.getElementById("advance-btn-close"),
  advanceBtnMin: document.getElementById("advance-btn-min"),
  advanceBtnMax: document.getElementById("advance-btn-max"),
  advanceSyncNotice: document.getElementById("advance-sync-notice"),
  advanceActiveCount: document.getElementById("advance-active-count"),
  btnResetAdvance: document.getElementById("btn-reset-advance"),
  fatigueBox: document.getElementById("fatigue-box"),
  fatigueToggle: document.getElementById("fatigue-toggle"),
  fatigueStateBadge: document.getElementById("fatigue-state-badge"),
  randcapsCard: document.getElementById("randcaps-card"),
  randcapsSummaryBadge: document.getElementById("randcaps-summary-badge"),
  randcapsCardHint: document.getElementById("randcaps-card-hint"),
  btnOpenRandcaps: document.getElementById("btn-open-randcaps"),
  randcapsModal: document.getElementById("randcaps-modal"),
  randcapsBtnClose: document.getElementById("randcaps-btn-close"),
  randcapsBtnDone: document.getElementById("randcaps-btn-done"),
  randcapsRateSlider: document.getElementById("randcaps-rate-slider"),
  randcapsRateBadge: document.getElementById("randcaps-rate-badge"),
  randcapsPresets: document.getElementById("randcaps-presets"),
  randcapsLettersCount: document.getElementById("randcaps-letters-count"),
  randcapsBtnAll: document.getElementById("randcaps-btn-all"),
  randcapsBtnNone: document.getElementById("randcaps-btn-none"),
  randcapsLettersGrid: document.getElementById("randcaps-letters-grid"),
  randcapsEmptyWarn: document.getElementById("randcaps-empty-warn"),
  randcapsFooterSummary: document.getElementById("randcaps-footer-summary"),
  lineFlowCard: document.getElementById("line-flow-card"),
  lineFlowBadge: document.getElementById("line-flow-badge"),
  lineFlowSlider: document.getElementById("line-flow-slider"),
  lineFlowPresets: document.getElementById("line-flow-presets"),
  variantProbCard: document.getElementById("variant-prob-card"),
  variantProbBadge: document.getElementById("variant-prob-badge"),
  variantProbSlider: document.getElementById("variant-prob-slider"),
  variantProbPresets: document.getElementById("variant-prob-presets"),
  variantProbHint: document.getElementById("variant-prob-hint"),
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
  btnCancelDlProgress: document.getElementById("btn-cancel-dl-progress"),
  notPaperModal: document.getElementById("not-paper-modal"),
  notPaperReason: document.getElementById("not-paper-reason"),
  btnCloseNotPaper: document.getElementById("btn-close-not-paper"),
  btnOkNotPaper: document.getElementById("btn-ok-not-paper"),
  errorBox: document.getElementById("error-box"),
  alertModal: document.getElementById("alert-modal"),
  alertModalCard: document.getElementById("alert-modal-card"),
  alertModalKicker: document.getElementById("alert-modal-kicker"),
  alertModalTitle: document.getElementById("alert-modal-title"),
  alertModalDesc: document.getElementById("alert-modal-desc"),
  alertModalBusyList: document.getElementById("alert-modal-busy-list"),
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
  previewStack: document.getElementById("preview-stack"),
  emptyState: document.getElementById("empty-state"),
  loadingOverlay: document.getElementById("loading-overlay"),
  loadingOverlayText: document.getElementById("loading-overlay-text"),
  liveBadge: document.getElementById("live-badge"),
  statsBar: document.getElementById("stats-bar"),
  statLines: document.getElementById("stat-lines"),
  statConf: document.getElementById("stat-conf"),
  statStyle: document.getElementById("stat-style"),
  mainContainer: document.getElementById("main-container"),
  onboardingStage: document.getElementById("onboarding-stage"),
  heroDropzone: document.getElementById("hero-dropzone"),
  workspaceGrid: document.getElementById("workspace-grid"),
  uploadProcessLoader: document.getElementById("upload-process-loader"),
  uploadProcessTitle: document.getElementById("upload-process-title"),
  uploadProcessSub: document.getElementById("upload-process-sub"),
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
  if (isStyleLockedForPage(page)) return;
  page.styleName = styleId;
  syncStyleSelectionUI(page);
  onPagePropertyEdited("style", page, 0);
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

  const customList = document.getElementById("custom-fonts-list");
  if (customList) {
    customList.querySelectorAll(".custom-font-card[data-style]").forEach((c) => {
      c.classList.toggle("active", c.dataset.style === activeStyle);
    });
  }

  if (page === getActivePage()) updateChaosUI();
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
    const builtInMoreStyles = moreStyles.filter((s) => !s.is_custom);
    const customMoreStyles = moreStyles.filter((s) => Boolean(s.is_custom));

    if (styles.length > 0) {
      state.defaultStyleName = (primaryStyles[0] || styles[0]).id;
      const validIds = new Set(styles.map((s) => s.id));
      state.pages.forEach((p) => {
        if (!validIds.has(p.styleName)) {
          p.styleName = state.defaultStyleName;
        }
      });
    }

    els.styleGrid.innerHTML = "";
    primaryStyles.forEach((s) => {
      const card = createStyleCardEl(s, () => selectStyleForActivePage(s.id));
      els.styleGrid.appendChild(card);
    });

    // Kotak kanan 'More' -> membuka floating window font dari folder fonts/More & Font Saya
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
      builtInMoreStyles.forEach((s) => {
        const card = createStyleCardEl(s, () => selectStyleForActivePage(s.id));
        els.moreFontsGrid.appendChild(card);
      });
    }

    if (window.HWCustomFonts && typeof window.HWCustomFonts.renderLibrary === "function") {
      window.HWCustomFonts.renderLibrary(customMoreStyles);
    }

    syncStyleSelectionUI(getActivePage());
    updateSyncLockUI(getActivePage());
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
  if (els.alertModalCard) els.alertModalCard.classList.remove("is-sync-blocked");
  if (els.alertModalKicker) els.alertModalKicker.textContent = "PERINGATAN";
  if (els.alertModalBusyList) {
    els.alertModalBusyList.innerHTML = "";
    els.alertModalBusyList.classList.add("hidden");
  }
  if (els.btnOkAlert) els.btnOkAlert.textContent = "Oke, Mengerti";
  if (els.alertModalTitle) els.alertModalTitle.textContent = title || "Terjadi Kesalahan";
  if (els.alertModalDesc) els.alertModalDesc.textContent = desc || "";
  if (els.alertModal) els.alertModal.classList.remove("hidden");
}

function showSyncBlockedModal(busyPages = []) {
  if (els.alertModalCard) els.alertModalCard.classList.add("is-sync-blocked");
  if (els.alertModalKicker) els.alertModalKicker.textContent = "PROSES BELUM SELESAI";
  if (els.alertModalTitle) els.alertModalTitle.textContent = "Masih Menyinkronkan Kertas & Teks";
  if (els.alertModalDesc) {
    els.alertModalDesc.textContent =
      'Download tidak dapat dilakukan karena masih ada kertas yang sedang memproses deteksi atau sinkronisasi teks. Harap tunggu hingga status "Menyinkronkan..." di atas selesai.';
  }
  if (els.alertModalBusyList) {
    els.alertModalBusyList.innerHTML = "";
    const rows = busyPages.length > 0
      ? busyPages
      : [{ pageNumber: null, fileName: "", reason: "Sinkronisasi global sedang berjalan" }];
    rows.forEach((item) => {
      const li = document.createElement("li");
      li.className = "alert-busy-item";
      const left = document.createElement("span");
      left.className = "alert-busy-page";
      if (item.pageNumber) {
        left.textContent = item.fileName
          ? `Halaman ${item.pageNumber} (${item.fileName})`
          : `Halaman ${item.pageNumber}`;
      } else {
        left.textContent = "Semua Kertas";
      }
      const right = document.createElement("span");
      right.className = "alert-busy-reason";
      right.textContent = item.reason;
      li.appendChild(left);
      li.appendChild(right);
      els.alertModalBusyList.appendChild(li);
    });
    els.alertModalBusyList.classList.remove("hidden");
  }
  if (els.btnOkAlert) els.btnOkAlert.textContent = "Tutup";
  if (els.alertModal) els.alertModal.classList.remove("hidden");
}

function closeAlertModal() {
  if (els.alertModal) els.alertModal.classList.add("hidden");
  if (els.alertModalCard) els.alertModalCard.classList.remove("is-sync-blocked");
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

let uploadLoaderHideTimer = null;
let uploadLoaderShownAt = 0;

function isOnboardingActive() {
  return !state.hasEnteredWorkspace;
}

function isUploadProcessLoaderVisible() {
  return Boolean(
    els.uploadProcessLoader && !els.uploadProcessLoader.classList.contains("hidden")
  );
}

function syncOnboardingVisibility() {
  const onboarding = isOnboardingActive();
  if (els.mainContainer) {
    els.mainContainer.classList.toggle("is-onboarding", onboarding);
  }
  if (els.onboardingStage) {
    els.onboardingStage.classList.toggle("hidden", !onboarding);
  }
  if (els.workspaceGrid) {
    els.workspaceGrid.classList.toggle("hidden", onboarding);
  }
}

function showUploadProcessLoader() {
  if (!els.uploadProcessLoader) return;
  if (uploadLoaderHideTimer) {
    clearTimeout(uploadLoaderHideTimer);
    uploadLoaderHideTimer = null;
  }
  uploadLoaderShownAt = performance.now();
  if (els.uploadProcessTitle) {
    els.uploadProcessTitle.textContent = "Memproses kertas";
  }
  if (els.uploadProcessSub) {
    els.uploadProcessSub.textContent = DETECT_STAGE_MESSAGES[0];
  }
  els.uploadProcessLoader.classList.remove("hidden", "is-leaving");
}

function hideUploadProcessLoader(immediate = false) {
  if (!els.uploadProcessLoader) return;
  if (uploadLoaderHideTimer) {
    clearTimeout(uploadLoaderHideTimer);
    uploadLoaderHideTimer = null;
  }
  if (immediate) {
    els.uploadProcessLoader.classList.remove("is-leaving");
    els.uploadProcessLoader.classList.add("hidden");
    return;
  }
  if (els.uploadProcessLoader.classList.contains("hidden")) return;
  els.uploadProcessLoader.classList.add("is-leaving");
  uploadLoaderHideTimer = setTimeout(() => {
    if (els.uploadProcessLoader) {
      els.uploadProcessLoader.classList.remove("is-leaving");
      els.uploadProcessLoader.classList.add("hidden");
    }
    uploadLoaderHideTimer = null;
  }, 360);
}

function updateProgressiveReveal() {
  syncOnboardingVisibility();
  const page = getActivePage();
  const hasFile = Boolean(page.file);
  const hasText = Boolean(page.text && page.text.trim());

  if (els.sectionText) {
    els.sectionText.classList.toggle("hidden", !hasFile);
  }
  if (els.sectionOptions) {
    const showOptions = Boolean(hasFile && (hasText || state.styleSyncMode !== "unchecked"));
    els.sectionOptions.classList.toggle("hidden", !showOptions);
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

function setDetectStageText(msg) {
  if (els.loadingOverlayText) els.loadingOverlayText.textContent = msg;
  if (els.uploadProcessSub) els.uploadProcessSub.textContent = msg;
}

function startDetectStageMessages() {
  stopDetectStageMessages();
  if (!els.loadingOverlayText && !els.uploadProcessSub) return;
  setDetectStageText(DETECT_STAGE_MESSAGES[0]);
  detectStageTimers.push(
    setTimeout(() => {
      setDetectStageText(DETECT_STAGE_MESSAGES[1]);
    }, 520),
    setTimeout(() => {
      setDetectStageText(DETECT_STAGE_MESSAGES[2]);
    }, 1250)
  );
}

let liveSyncDelayTimer = null;

function getPageSyncBusyReason(page) {
  if (!page) return "";
  if (page._detectInFlight) return "Deteksi kertas & garis";
  if (page._liveInFlight || page._livePending || page._liveQueued || page._liveTimer) {
    return "Sinkronisasi teks & pratinjau";
  }
  if (page.file && page.queuedOverflowText && page.queuedOverflowText.trim()) {
    return "Menyusun lanjutan halaman";
  }
  return "";
}

function getSyncingPagesSnapshot() {
  const busy = [];
  state.pages.forEach((p, idx) => {
    const reason = getPageSyncBusyReason(p);
    if (reason) {
      busy.push({
        pageId: p.id,
        pageNumber: idx + 1,
        fileName: p.fileName || "",
        reason,
      });
    }
  });
  return busy;
}

function hasAnyPageProcessing() {
  return state.pages.some((p) => Boolean(getPageSyncBusyReason(p)));
}

function checkAndBlockDownloadIfSyncing() {
  const busyPages = getSyncingPagesSnapshot();
  const liveBadgeActive = Boolean(els.liveBadge && !els.liveBadge.classList.contains("hidden"));
  if (busyPages.length === 0 && !liveBadgeActive) {
    return false;
  }
  showSyncBlockedModal(busyPages);
  return true;
}

function _applyLiveSyncUI(visible) {
  if (els.liveBadge) els.liveBadge.classList.toggle("hidden", !visible);
  if (els.previewProgress) els.previewProgress.classList.toggle("hidden", !visible);
  if (els.previewStage) els.previewStage.classList.toggle("is-syncing", visible);
  if (els.textEditorSync) els.textEditorSync.classList.toggle("hidden", !visible);
  if (els.btnReloadPreview) {
    const shouldSpin = Boolean(visible || hasAnyPageProcessing());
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
    els.btnDetect.disabled = !Boolean(page && page.file) || isPaperLockedForPage(page);
  }
  if (els.btnReloadPreview) {
    const shouldSpin = Boolean(on || hasAnyPageProcessing());
    els.btnReloadPreview.classList.toggle("is-spinning", shouldSpin);
  }
}

function setLiveSyncing(on, immediate = false) {
  if (liveSyncDelayTimer) {
    clearTimeout(liveSyncDelayTimer);
    liveSyncDelayTimer = null;
  }
  if (!on && !hasAnyPageProcessing()) {
    _applyLiveSyncUI(false);
    return;
  }
  if (immediate) {
    _applyLiveSyncUI(true);
    return;
  }
  liveSyncDelayTimer = setTimeout(() => {
    liveSyncDelayTimer = null;
    if (hasAnyPageProcessing()) {
      _applyLiveSyncUI(true);
    } else {
      _applyLiveSyncUI(false);
    }
  }, 150);
}

function updateButtons() {
  const page = getActivePage();
  const hasFile = Boolean(page.file);
  const paperLocked = isPaperLockedForPage(page);
  const readySingle = Boolean(page.paperId && page.text && page.text.trim());
  const readyMulti = getReadyPagesForExport().some((p) => Boolean(p.paperId && p.text && p.text.trim()));

  els.btnDetect.disabled = !hasFile || Boolean(page._detectInFlight) || paperLocked;
  els.btnReloadPreview.disabled = !hasFile;
  els.btnDownload.disabled = state.pages.length > 1 ? !readyMulti : !readySingle;
}

function isCustomStyleActive(page = getActivePage()) {
  if (!page) return false;
  const s = (state.stylesAll || []).find((x) => x.id === page.styleName);
  return Boolean(s && s.is_custom);
}

function getEffectiveChaosForPage(page) {
  if (!page) return 1.0;
  if (isCustomStyleActive(page)) {
    return page.customNaturalAuto
      ? 0.5
      : Math.max(0, Math.min(1, Number(page.customNaturalVal ?? 50) / 100));
  }
  return page.chaosAuto
    ? 1.0
    : Math.max(0.25, Math.min(1, Number(page.chaosSliderVal ?? 65) / 100));
}

const ALL_AZ_LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

function normalizeRandCapsLetters(raw) {
  if (!raw) return "";
  const seen = new Set();
  const str = String(raw).toUpperCase();
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch >= "A" && ch <= "Z") seen.add(ch);
  }
  return Array.from(seen).sort().join("");
}

function getEffectiveRandCaps(page) {
  if (!page) {
    return { ratePct: 0, rateUnit: 0, letters: ALL_AZ_LETTERS, active: false };
  }
  const ratePct = Math.max(0, Math.min(100, Math.round(Number(page.randCapsRate || 0))));
  const letters = normalizeRandCapsLetters(
    page.randCapsLetters === undefined || page.randCapsLetters === null
      ? ALL_AZ_LETTERS
      : page.randCapsLetters
  );
  const active = ratePct > 0 && letters.length > 0;
  return { ratePct, rateUnit: ratePct / 100, letters, active };
}

function getEffectiveVariantMeta(page) {
  if (!page) {
    return { hasVariants: false, count: 0, chars: "", probPct: 0, probUnit: 0, active: false };
  }
  const s = (state.stylesAll || []).find((x) => x.id === page.styleName);
  const count = s && s.is_custom ? Number(s.variant_count || 0) : 0;
  const chars = s && s.is_custom ? String(s.variant_chars || "") : "";
  const hasVariants = count > 0;
  const rawPct = page.variantProb === undefined || page.variantProb === null ? 50 : Number(page.variantProb);
  const probPct = Math.max(0, Math.min(100, Math.round(rawPct)));
  const active = hasVariants && probPct > 0;
  return { hasVariants, count, chars, probPct, probUnit: active ? probPct / 100 : 0, active };
}

function getEffectiveFontScale(page) {
  const raw = !page || page.fontScale === undefined || page.fontScale === null ? 100 : Number(page.fontScale);
  const pct = Math.max(65, Math.min(135, Math.round(raw / 5) * 5));
  return { pct, unit: Number((pct / 100).toFixed(4)), modified: pct !== 100 };
}

function getEffectiveLineFlow(page) {
  const isCustom = Boolean(page && isCustomStyleActive(page));
  const raw = !page || page.lineFlow === undefined || page.lineFlow === null ? 50 : Number(page.lineFlow);
  const pct = Math.max(0, Math.min(100, Math.round(raw / 5) * 5));
  return {
    isCustom,
    pct,
    unit: isCustom ? Number((pct / 100).toFixed(4)) : 0.5,
    modified: isCustom && pct !== 50,
  };
}

function updateFontScaleUI(page = getActivePage()) {
  if (!page) return;
  const fs = getEffectiveFontScale(page);
  const styleLocked = isStyleLockedForPage(page);
  const fillPct = ((fs.pct - 65) / (135 - 65)) * 100;

  if (els.fontScaleBox) {
    els.fontScaleBox.classList.toggle("is-modified", fs.modified);
  }
  if (els.fontScaleBadge) {
    els.fontScaleBadge.textContent = `${fs.pct}%`;
  }
  if (els.fontScaleSlider) {
    els.fontScaleSlider.value = String(fs.pct);
    els.fontScaleSlider.style.setProperty("--range-pct", `${fillPct}%`);
    els.fontScaleSlider.disabled = styleLocked;
  }
  if (els.fontScaleSliderWrap) {
    els.fontScaleSliderWrap.classList.toggle("disabled", styleLocked);
  }
  if (els.btnFontScaleDec) {
    els.btnFontScaleDec.disabled = styleLocked || fs.pct <= 65;
  }
  if (els.btnFontScaleInc) {
    els.btnFontScaleInc.disabled = styleLocked || fs.pct >= 135;
  }
  if (els.btnFontScaleReset) {
    els.btnFontScaleReset.classList.toggle("hidden", !fs.modified);
    els.btnFontScaleReset.disabled = styleLocked;
  }
}

function buildRandCapsChecklistUI() {
  if (!els.randcapsLettersGrid || els.randcapsLettersGrid.childElementCount > 0) return;
  const frag = document.createDocumentFragment();
  for (let i = 0; i < ALL_AZ_LETTERS.length; i++) {
    const letter = ALL_AZ_LETTERS[i];
    const lbl = document.createElement("label");
    lbl.className = "randcaps-letter-item is-checked";
    lbl.dataset.letter = letter;
    lbl.innerHTML =
      `<input type="checkbox" value="${letter}" checked aria-label="Huruf ${letter}" />` +
      `<span class="randcaps-check-box" aria-hidden="true">` +
      `<svg width="9" height="9" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2.1">` +
      `<polyline points="2.2 6.3 4.8 8.9 9.8 3.3" stroke-linecap="round" stroke-linejoin="round" />` +
      `</svg></span>` +
      `<span>${letter}</span>`;
    frag.appendChild(lbl);
  }
  els.randcapsLettersGrid.appendChild(frag);
}

function updateAdvanceUI(page = getActivePage()) {
  if (!page) return;
  buildRandCapsChecklistUI();

  const styleLocked = isStyleLockedForPage(page);
  const fatigueOn = Boolean(page.fatigueEnabled);
  const pageNum = Math.max(1, getPageIndex(page.id) + 1);
  const rc = getEffectiveRandCaps(page);
  const lf = getEffectiveLineFlow(page);
  const vm = getEffectiveVariantMeta(page);
  const activeCount = (fatigueOn ? 1 : 0) + (rc.active ? 1 : 0) + (lf.modified ? 1 : 0) + (vm.active ? 1 : 0);

  // 1. Trigger Card di Control Panel
  if (els.btnOpenAdvance) {
    els.btnOpenAdvance.disabled = false;
    els.btnOpenAdvance.classList.toggle("is-active", activeCount > 0);
  }
  if (els.advanceTriggerSub) {
    if (activeCount === 0) {
      els.advanceTriggerSub.textContent = lf.isCustom
        ? "Tangan Lelah, Kapital Acak, Alur Baris, Variasi"
        : "Tangan Lelah, Kapital Acak";
    } else {
      const parts = [];
      if (fatigueOn) parts.push("Tangan Lelah");
      if (rc.active) {
        parts.push(
          activeCount === 1 && rc.letters.length < 26
            ? `Kapital ${rc.ratePct}% (${rc.letters.length} huruf)`
            : `Kapital ${rc.ratePct}%`
        );
      }
      if (lf.modified) parts.push(lf.pct === 0 ? "Alur Lurus" : `Alur ${lf.pct}%`);
      if (vm.active) parts.push(`Variasi ${vm.probPct}%`);
      els.advanceTriggerSub.textContent = parts.join(" · ");
    }
  }
  if (els.advanceActiveBadge) {
    els.advanceActiveBadge.textContent = activeCount > 0 ? `${activeCount} aktif` : "Default";
    els.advanceActiveBadge.classList.toggle("is-on", activeCount > 0);
  }

  // 2. Header & Sync Notice di Floating Advance Window
  if (els.advanceSyncNotice) {
    els.advanceSyncNotice.classList.toggle("hidden", !styleLocked);
  }
  if (els.advanceActiveCount) {
    els.advanceActiveCount.textContent = `${activeCount} aktif`;
  }
  if (els.btnResetAdvance) {
    els.btnResetAdvance.disabled =
      styleLocked || (activeCount === 0 && rc.ratePct === 0 && rc.letters.length === 26 && !lf.modified);
  }

  // 3. Item 1: Efek Tangan Lelah
  if (els.fatigueToggle) {
    els.fatigueToggle.checked = fatigueOn;
    els.fatigueToggle.disabled = styleLocked;
  }
  if (els.fatigueBox) {
    els.fatigueBox.classList.toggle("is-active", fatigueOn);
  }
  if (els.fatigueStateBadge) {
    els.fatigueStateBadge.textContent = fatigueOn ? (pageNum > 1 ? `ON · Hal. ${pageNum}` : "ON") : "OFF";
    els.fatigueStateBadge.classList.toggle("is-on", fatigueOn);
  }

  // 4. Item 2: Kapital Acak Awal Kata (Ringkasan Kartu di Advance)
  if (els.randcapsCard) {
    els.randcapsCard.classList.toggle("is-active", rc.active);
  }
  if (els.randcapsSummaryBadge) {
    if (rc.active) {
      els.randcapsSummaryBadge.textContent =
        rc.letters.length === 26 ? `${rc.ratePct}% · Semua` : `${rc.ratePct}% · ${rc.letters.length} huruf`;
      els.randcapsSummaryBadge.classList.add("is-on");
    } else {
      els.randcapsSummaryBadge.textContent = "OFF";
      els.randcapsSummaryBadge.classList.remove("is-on");
    }
  }
  if (els.randcapsCardHint) {
    if (rc.active) {
      if (rc.letters.length === 26) {
        els.randcapsCardHint.textContent = `Semua huruf A–Z (${rc.ratePct}%)`;
      } else {
        const previewList = rc.letters.split("").slice(0, 8).join(", ");
        const suffix = rc.letters.length > 8 ? ", ..." : "";
        els.randcapsCardHint.textContent = `Huruf: ${previewList}${suffix}`;
      }
    } else if (rc.ratePct > 0 && rc.letters.length === 0) {
      els.randcapsCardHint.textContent = "Pilih minimal 1 huruf di checklist";
    } else {
      els.randcapsCardHint.textContent = "Belum diaktifkan (0%)";
    }
  }

  // 5. Sub-Popup: Kapital Acak Awal Kata (Slider + Preset + Checklist A-Z)
  if (els.randcapsRateSlider) {
    els.randcapsRateSlider.value = String(rc.ratePct);
    els.randcapsRateSlider.style.setProperty("--range-pct", `${rc.ratePct}%`);
    els.randcapsRateSlider.disabled = styleLocked;
  }
  if (els.randcapsRateBadge) {
    const tag =
      rc.ratePct === 0
        ? "Nonaktif"
        : rc.ratePct <= 25
          ? "Jarang"
          : rc.ratePct <= 55
            ? "Sedang"
            : rc.ratePct < 100
              ? "Sering"
              : "Selalu";
    els.randcapsRateBadge.textContent = `${rc.ratePct}% · ${tag}`;
    els.randcapsRateBadge.classList.toggle("manual", rc.ratePct > 0);
  }
  if (els.randcapsPresets) {
    els.randcapsPresets.querySelectorAll(".randcaps-preset-btn").forEach((btn) => {
      btn.classList.toggle("active", Number(btn.dataset.rate) === rc.ratePct);
      btn.disabled = styleLocked;
    });
  }
  if (els.randcapsLettersCount) {
    els.randcapsLettersCount.textContent = `${rc.letters.length} / 26`;
  }
  if (els.randcapsBtnAll) els.randcapsBtnAll.disabled = styleLocked || rc.letters.length === 26;
  if (els.randcapsBtnNone) els.randcapsBtnNone.disabled = styleLocked || rc.letters.length === 0;
  if (els.randcapsLettersGrid) {
    const allowedSet = new Set(rc.letters.split(""));
    els.randcapsLettersGrid.querySelectorAll(".randcaps-letter-item").forEach((lbl) => {
      const ch = lbl.dataset.letter;
      const checked = allowedSet.has(ch);
      lbl.classList.toggle("is-checked", checked);
      lbl.classList.toggle("is-disabled", styleLocked);
      const inp = lbl.querySelector("input[type='checkbox']");
      if (inp) {
        inp.checked = checked;
        inp.disabled = styleLocked;
      }
    });
  }
  if (els.randcapsEmptyWarn) {
    els.randcapsEmptyWarn.classList.toggle("hidden", !(rc.ratePct > 0 && rc.letters.length === 0));
  }
  if (els.randcapsFooterSummary) {
    if (rc.active) {
      els.randcapsFooterSummary.textContent =
        rc.letters.length === 26
          ? `Aktif: ${rc.ratePct}% pada semua huruf (A–Z)`
          : `Aktif: ${rc.ratePct}% pada ${rc.letters.length} huruf dipilih`;
    } else if (rc.ratePct > 0 && rc.letters.length === 0) {
      els.randcapsFooterSummary.textContent = "Menunggu pilihan huruf";
    } else {
      els.randcapsFooterSummary.textContent = "Nonaktif (0%)";
    }
  }

  // 6. Item 3 di Advance: Alur Naik-Turun Baris (HANYA muncul jika font custom aktif)
  if (els.lineFlowCard) {
    els.lineFlowCard.classList.toggle("hidden", !lf.isCustom);
    els.lineFlowCard.classList.toggle("is-active", lf.modified);
  }
  if (els.lineFlowBadge && lf.isCustom) {
    const lfTag =
      lf.pct === 0
        ? "Lurus"
        : lf.pct === 50
          ? "Default"
          : lf.pct < 50
            ? "Tenang"
            : lf.pct < 100
              ? "Dinamis"
              : "Bebas";
    els.lineFlowBadge.textContent = `${lf.pct}% · ${lfTag}`;
    els.lineFlowBadge.classList.toggle("is-on", lf.modified);
  }
  if (els.lineFlowSlider) {
    els.lineFlowSlider.value = String(lf.pct);
    els.lineFlowSlider.style.setProperty("--range-pct", `${lf.pct}%`);
    els.lineFlowSlider.disabled = styleLocked || !lf.isCustom;
  }
  if (els.lineFlowPresets) {
    els.lineFlowPresets.querySelectorAll(".line-flow-preset-btn").forEach((btn) => {
      btn.classList.toggle("active", Number(btn.dataset.lflow) === lf.pct);
      btn.disabled = styleLocked || !lf.isCustom;
    });
  }

  // 7. Item 4 di Advance: Variasi Bentuk Huruf (1 kontrol untuk kecil & kapital)
  const varDisabled = styleLocked || !vm.hasVariants;
  if (els.variantProbCard) {
    els.variantProbCard.classList.toggle("is-active", vm.active);
    els.variantProbCard.classList.toggle("is-unavailable", !vm.hasVariants);
  }
  if (els.variantProbBadge) {
    if (!vm.hasVariants) {
      els.variantProbBadge.textContent = "Belum ada";
      els.variantProbBadge.classList.remove("is-on");
    } else if (vm.active) {
      els.variantProbBadge.textContent = `${vm.probPct}% · ${vm.count} variasi`;
      els.variantProbBadge.classList.add("is-on");
    } else {
      els.variantProbBadge.textContent = "OFF";
      els.variantProbBadge.classList.remove("is-on");
    }
  }
  if (els.variantProbSlider) {
    els.variantProbSlider.value = String(vm.probPct);
    els.variantProbSlider.style.setProperty("--range-pct", `${vm.probPct}%`);
    els.variantProbSlider.disabled = varDisabled;
  }
  if (els.variantProbPresets) {
    els.variantProbPresets.querySelectorAll(".variant-preset-btn").forEach((btn) => {
      btn.classList.toggle("active", vm.hasVariants && Number(btn.dataset.vprob) === vm.probPct);
      btn.disabled = varDisabled;
    });
  }
  if (els.variantProbHint) {
    if (vm.hasVariants) {
      const list = vm.chars.split("").slice(0, 14).join(", ");
      const more = vm.chars.length > 14 ? ", ..." : "";
      els.variantProbHint.textContent = `Huruf bervariasi: ${list}${more}`;
    } else if (isCustomStyleActive(page)) {
      els.variantProbHint.textContent = "Font custom ini belum memiliki variasi huruf (tambahkan di tahap Variasi saat buat font)";
    } else {
      els.variantProbHint.textContent = "Khusus font buatan sendiri yang memiliki variasi huruf";
    }
  }
}

function updateChaosUI() {
  const page = getActivePage();
  if (!page) return;
  const custom = isCustomStyleActive(page);
  const styleLocked = isStyleLockedForPage(page);

  els.seedInput.disabled = styleLocked;
  els.btnRandomSeed.disabled = styleLocked;
  els.btnChaosAuto.disabled = styleLocked;

  if (custom) {
    if (els.chaosTitleLabel) els.chaosTitleLabel.textContent = "Intensitas Natural";
    if (els.chaosTicks) {
      els.chaosTicks.innerHTML = "<span>0% Asli Kaku</span><span>50% Natural</span><span>100% Hidup</span>";
    }
    els.chaosSlider.min = "0";
    els.chaosSlider.max = "100";
    els.chaosSlider.step = "5";
    const sliderVal = page.customNaturalAuto ? 50 : Number(page.customNaturalVal ?? 50);
    els.chaosSlider.value = String(sliderVal);
    els.chaosSlider.style.setProperty("--range-pct", `${Math.max(0, Math.min(100, sliderVal))}%`);
    page.chaos = getEffectiveChaosForPage(page);

    if (page.customNaturalAuto) {
      els.btnChaosAuto.classList.add("active");
      els.btnChaosAuto.setAttribute("aria-pressed", "true");
      els.btnChaosAuto.title = "Auto aktif: Ritme natural 50% (identitas huruf tetap utuh). Matikan Auto untuk geser manual 0% sampai 100%.";
      els.chaosBox.classList.remove("manual");
      els.chaosSliderWrap.classList.add("disabled");
      els.chaosSlider.disabled = true;
      els.chaosSliderWrap.title = "Matikan tombol Auto untuk mengatur tingkat natural (0% Asli Kaku hingga 100% Hidup)";
      els.chaosValueBadge.textContent = "Natural · 50%";
      els.chaosValueBadge.classList.remove("manual");
    } else {
      els.btnChaosAuto.classList.remove("active");
      els.btnChaosAuto.setAttribute("aria-pressed", "false");
      els.btnChaosAuto.title = "Aktifkan Auto untuk kembali ke ritme natural rekomendasi 50%";
      els.chaosBox.classList.add("manual");
      els.chaosSliderWrap.classList.toggle("disabled", styleLocked);
      els.chaosSlider.disabled = styleLocked;
      els.chaosSliderWrap.title = "Geser 0% untuk asli kaku tanpa variasi, atau naikkan untuk ritme tulisan lebih hidup";
      const tag =
        sliderVal === 0
          ? "Asli Kaku"
          : sliderVal <= 35
            ? "Halus"
            : sliderVal <= 75
              ? "Natural"
              : "Hidup";
      els.chaosValueBadge.textContent = `${sliderVal}% · ${tag}`;
      els.chaosValueBadge.classList.add("manual");
    }
  } else {
    if (els.chaosTitleLabel) els.chaosTitleLabel.textContent = "Intensitas Acak";
    if (els.chaosTicks) {
      els.chaosTicks.innerHTML = "<span>25% Rapi</span><span>60% Seimbang</span><span>100% Ekstrem</span>";
    }
    els.chaosSlider.min = "25";
    els.chaosSlider.max = "100";
    els.chaosSlider.step = "5";
    els.chaosSlider.value = String(page.chaosSliderVal);
    const fillPct = ((page.chaosSliderVal - 25) / 75) * 100;
    els.chaosSlider.style.setProperty("--range-pct", `${fillPct}%`);
    page.chaos = getEffectiveChaosForPage(page);

    if (page.chaosAuto) {
      els.btnChaosAuto.classList.add("active");
      els.btnChaosAuto.setAttribute("aria-pressed", "true");
      els.btnChaosAuto.title = "Auto aktif: Acak seed bebas 100%. Matikan Auto untuk mengaktifkan batas slider.";
      els.chaosBox.classList.remove("manual");
      els.chaosSliderWrap.classList.add("disabled");
      els.chaosSlider.disabled = true;
      els.chaosSliderWrap.title = "Matikan tombol Auto untuk mengatur batas persentase acak";
      els.chaosValueBadge.textContent = "Bebas · 100%";
      els.chaosValueBadge.classList.remove("manual");
    } else {
      els.btnChaosAuto.classList.remove("active");
      els.btnChaosAuto.setAttribute("aria-pressed", "false");
      els.btnChaosAuto.title = "Aktifkan Auto untuk acak seed bebas 100%";
      els.chaosBox.classList.add("manual");
      els.chaosSliderWrap.classList.toggle("disabled", styleLocked);
      els.chaosSlider.disabled = styleLocked;
      els.chaosSliderWrap.title = "Geser untuk membatasi tingkat keacakan tulisan & penyaringan tombol Acak";
      const tag = page.chaosSliderVal <= 40 ? "Rapi" : page.chaosSliderVal <= 75 ? "Seimbang" : "Ekstrem";
      els.chaosValueBadge.textContent = `${page.chaosSliderVal}% · ${tag}`;
      els.chaosValueBadge.classList.add("manual");
    }
  }
  updateAdvanceUI(page);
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

  if (els.controlsScrollCol) {
    els.controlsScrollCol.classList.toggle("is-controls-scroll", isControls);
  }
  if (!isControls && state.tipexMode) {
    setTipexMode(false);
  }

  if (isMore) {
    renderMoreGrid();
    requestAnimationFrame(() => {
      if (!els.moreGrid) return;
      const activeCard = els.moreGrid.querySelector(`.more-card[data-page-id="${state.activePageId}"]`);
      if (activeCard) scrollMoreGridToCard(activeCard, false);
    });
  }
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

// ── 3-State Sync Controls (Paper & Style 3-5, Keyed by Order #1) ────────────

const TRI_ICON_CHECK = `<svg width="9" height="9" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.6"><polyline points="3.5 8.5 6.8 11.8 12.8 4.8" stroke-linecap="round" stroke-linejoin="round" /></svg>`;
const TRI_ICON_DIFF = `<svg width="9" height="9" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.6"><path d="M3.5 8h9" stroke-linecap="round" /></svg>`;

function getPageIndex(pageId) {
  return state.pages.findIndex((p) => p.id === pageId);
}

function getEffectiveTriStateForPage(page, kind) {
  if (!page) return "unchecked";
  const modeKey = kind === "paper" ? "paperSyncMode" : "styleSyncMode";
  const propKey = kind === "paper" ? "paperSync" : "styleSync";
  const idx = getPageIndex(page.id);
  if (idx <= 0) return state[modeKey];
  if (page[propKey] === "checked") return "checked";
  if (page[propKey] === "different") return "different";
  return state[modeKey] === "unchecked" ? "unchecked" : "different";
}

function getTriSyncLabel(kind, stateVal, isLeader) {
  if (kind !== "paper") return "Apply all (3–5)";
  if (stateVal === "different") return "Different";
  if (!isLeader && stateVal === "unchecked") return "Sync";
  return "Apply for all paper";
}

function getTriSyncTooltip(stateVal, isLeader) {
  if (stateVal === "checked") return "Click for different";
  if (stateVal === "different") {
    return isLeader ? "Click to clear all setup" : "Click to apply from #1";
  }
  return isLeader ? "Click to apply to all" : "Click to apply from #1";
}

function isPaperLockedForPage(page = getActivePage()) {
  if (!page) return false;
  return getPageIndex(page.id) > 0 && getEffectiveTriStateForPage(page, "paper") === "checked";
}

function isStyleLockedForPage(page = getActivePage()) {
  if (!page) return false;
  return getPageIndex(page.id) > 0 && getEffectiveTriStateForPage(page, "style") === "checked";
}

function updateSyncLockUI(page = getActivePage()) {
  const paperLocked = isPaperLockedForPage(page);
  const styleLocked = isStyleLockedForPage(page);

  if (els.dropzone) {
    els.dropzone.classList.toggle("is-sync-locked", paperLocked);
    els.dropzone.setAttribute("aria-disabled", paperLocked ? "true" : "false");
  }
  if (els.fileInput) {
    els.fileInput.disabled = paperLocked;
  }
  if (els.paperSettingsRows) {
    els.paperSettingsRows.classList.toggle("is-sync-locked", paperLocked);
    els.paperSettingsRows.querySelectorAll("button, input").forEach((el) => {
      if (el === els.btnDetect) return;
      el.disabled = paperLocked;
    });
  }
  if (els.styleLockZone) {
    els.styleLockZone.classList.toggle("is-sync-locked", styleLocked);
    els.styleLockZone.querySelectorAll("button, input").forEach((el) => {
      if (el === els.chaosSlider || el === els.btnOpenAdvance) return;
      el.disabled = styleLocked;
    });
  }
  if (els.moreFontsGrid) {
    els.moreFontsGrid.classList.toggle("is-sync-locked", styleLocked);
    els.moreFontsGrid.querySelectorAll("button").forEach((b) => {
      b.disabled = styleLocked;
    });
  }
  const customList = document.getElementById("custom-fonts-list");
  if (customList) {
    customList.querySelectorAll(".custom-font-select-btn").forEach((b) => {
      b.disabled = styleLocked;
      b.classList.toggle("is-sync-locked", styleLocked);
    });
  }

  syncStartLineControls();
  updateFontScaleUI(page);
  updateTipexUI(page);
  updateChaosUI();
  updateButtons();
}

function updateTriSyncUI(page = getActivePage()) {
  const isLeader = getPageIndex(page && page.id) === 0;
  [
    ["paper", els.btnSyncPaper, els.paperSyncTooltip],
    ["style", els.btnSyncStyle, els.styleSyncTooltip],
  ].forEach(([kind, btnEl, tipEl]) => {
    if (!btnEl) return;
    const triState = getEffectiveTriStateForPage(page, kind);
    btnEl.dataset.syncState = triState;
    const iconEl = btnEl.querySelector(".sync-tri-icon");
    if (iconEl) {
      iconEl.innerHTML =
        triState === "checked" ? TRI_ICON_CHECK : triState === "different" ? TRI_ICON_DIFF : "";
    }
    if (tipEl) {
      tipEl.textContent = getTriSyncTooltip(triState, isLeader);
    }
    const ctrlEl = btnEl.closest(".sync-tri-control");
    const labelEl = ctrlEl ? ctrlEl.querySelector(".sync-tri-label") : null;
    if (labelEl) {
      labelEl.textContent = getTriSyncLabel(kind, triState, isLeader);
    }
  });
  updateSyncLockUI(page);
}

function doesPageMatchLeader(page, leader, kind) {
  if (!page || !leader) return false;
  if (kind === "paper") {
    if (!leader.file) return !page.file;
    return (
      page.file === leader.file &&
      page.paperId === leader.paperId &&
      page.mode === leader.mode &&
      page.cropMode === leader.cropMode &&
      page.startLine === leader.startLine
    );
  }
  return (
    page.styleName === leader.styleName &&
    getEffectiveFontScale(page).pct === getEffectiveFontScale(leader).pct &&
    page.inkWeight === leader.inkWeight &&
    String(page.inkColor || "").toLowerCase() === String(leader.inkColor || "").toLowerCase() &&
    String(page.seedInput ?? "") === String(leader.seedInput ?? "") &&
    Boolean(page.chaosAuto) === Boolean(leader.chaosAuto) &&
    (page.chaosAuto || page.chaosSliderVal === leader.chaosSliderVal) &&
    Boolean(page.customNaturalAuto) === Boolean(leader.customNaturalAuto) &&
    (page.customNaturalAuto || page.customNaturalVal === leader.customNaturalVal) &&
    Boolean(page.fatigueEnabled) === Boolean(leader.fatigueEnabled) &&
    Number(page.randCapsRate || 0) === Number(leader.randCapsRate || 0) &&
    normalizeRandCapsLetters(page.randCapsLetters) === normalizeRandCapsLetters(leader.randCapsLetters) &&
    Number(page.lineFlow ?? 50) === Number(leader.lineFlow ?? 50) &&
    Number(page.variantProb ?? 50) === Number(leader.variantProb ?? 50)
  );
}

function copyPaperFields(src, dst, fromSync = true) {
  if (!src || !dst || src.id === dst.id) return;
  dst.file = src.file;
  dst.fileName = src.fileName;
  dst.paperId = src.paperId;
  dst.totalLines = src.totalLines;
  dst.mode = src.mode;
  dst.cropMode = src.cropMode;
  dst.startLine = clampStartLine(src.startLine, src);
  dst.previews.lines = src.previews.lines;
  dst.previews.paper = src.previews.paper;
  if (!src.file) {
    dst.previews.result = null;
    dst.stats = null;
  } else if (!dst.text.trim() && !dst.queuedOverflowText.trim()) {
    dst.previews.result = src.previews.lines || src.previews.result;
    dst.activeTab = "lines";
  } else {
    dst.activeTab = "result";
  }
  dst._paperFromSync = Boolean(fromSync);
  dst._lostSyncedPaper = false;
}

function resetPaperFieldsToBlank(dst, fromCleanSetup = false) {
  if (!dst) return;
  abortPageLiveRender(dst, true);
  if (dst.text && dst.text.trim() && !dst.queuedOverflowText) {
    dst.queuedOverflowText = dst.text;
    dst.text = "";
  }
  dst._lostSyncedPaper = Boolean(fromCleanSetup && dst._paperFromSync);
  dst.file = null;
  dst.fileName = "";
  dst.paperId = null;
  dst.totalLines = null;
  dst.tipexStrokes = [];
  dst.imagePlacements = [];
  dst.previews = { result: null, lines: null, paper: null };
  dst.stats = null;
  dst._paperFromSync = false;
  dst._detectInFlight = false;
  dst._livePending = false;
  dst._liveQueued = false;
  pumpLiveRenderQueue();
}

function collapseDetachedOverflowPages() {
  for (let i = state.pages.length - 1; i >= 1; i--) {
    const cur = state.pages[i];
    const prev = state.pages[i - 1];
    if (!cur || !prev || cur.file || (!cur.flowFromPrev && !cur._lostSyncedPaper)) continue;

    const tail = (cur.queuedOverflowText || cur.text || "").trim();
    const joiner = cur.flowJoiner === "\n" ? "\n" : " ";

    if (!prev.file) {
      if (tail) {
        const baseQ = (prev.queuedOverflowText || prev.text || "").trim();
        prev.queuedOverflowText = baseQ ? joinAdjacentTextJS(baseQ, tail, joiner) : tail;
        prev.text = "";
        if (cur.flowFromPrev) prev.flowFromPrev = true;
      }
      abortPageLiveRender(cur, true);
      if (state.activePageId === cur.id) {
        state.activePageId = prev.id;
      }
      state.pages.splice(i, 1);
      continue;
    }

    if (tail) {
      const fittedPrev =
        prev._pendingFittedText !== null && prev._pendingFittedText !== undefined
          ? prev._pendingFittedText
          : prev.text;
      prev._pendingFittedText = fittedPrev;
      prev._pendingOverflowTail = tail;
      prev._pendingOverflowJoiner = joiner;
      prev.text = fittedPrev.trim() ? joinAdjacentTextJS(fittedPrev, tail, joiner) : tail;
      prev._renderGen++;
      cur.queuedOverflowText = tail;
      cur.text = "";
      cur.flowFromPrev = true;
      cur.autoOverflow = true;
      cur._lostSyncedPaper = false;
    } else if (cur.autoOverflow || cur._lostSyncedPaper) {
      abortPageLiveRender(cur, true);
      if (state.activePageId === cur.id) {
        state.activePageId = prev.id;
      }
      state.pages.splice(i, 1);
    }
  }
}

function copyStyleFields(src, dst, fromSync = true) {
  if (!src || !dst || src.id === dst.id) return;
  dst.styleName = src.styleName;
  dst.fontScale = getEffectiveFontScale(src).pct;
  dst.inkWeight = src.inkWeight;
  dst.inkColor = src.inkColor;
  dst.seedInput = src.seedInput;
  dst.implicitSeed = src.implicitSeed;
  dst.chaosAuto = src.chaosAuto;
  dst.chaosSliderVal = src.chaosSliderVal;
  dst.customNaturalAuto = src.customNaturalAuto;
  dst.customNaturalVal = src.customNaturalVal;
  dst.fatigueEnabled = Boolean(src.fatigueEnabled);
  dst.randCapsRate = Number(src.randCapsRate || 0);
  dst.randCapsLetters = normalizeRandCapsLetters(
    src.randCapsLetters === undefined || src.randCapsLetters === null ? ALL_AZ_LETTERS : src.randCapsLetters
  );
  dst.lineFlow = src.lineFlow === undefined || src.lineFlow === null ? 50 : Number(src.lineFlow);
  dst.variantProb = src.variantProb === undefined || src.variantProb === null ? 50 : Number(src.variantProb);
  dst.chaos = getEffectiveChaosForPage(dst);
  dst._styleFromSync = Boolean(fromSync);
}

function resetStyleFieldsToDefault(dst) {
  if (!dst) return;
  dst.styleName = state.defaultStyleName || "casual";
  dst.fontScale = 100;
  dst.inkWeight = "normal";
  dst.inkColor = "#141450";
  dst.seedInput = "";
  dst.implicitSeed = Math.floor(Math.random() * 999999);
  dst.chaosAuto = true;
  dst.chaosSliderVal = 65;
  dst.customNaturalAuto = true;
  dst.customNaturalVal = 50;
  dst.fatigueEnabled = false;
  dst.randCapsRate = 0;
  dst.randCapsLetters = ALL_AZ_LETTERS;
  dst.lineFlow = 50;
  dst.variantProb = 50;
  dst.chaos = getEffectiveChaosForPage(dst);
  dst._styleFromSync = false;
}

function applySyncInheritanceToNewPage(newPage) {
  const leader = state.pages[0];
  if (!leader) return;
  if (state.styleSyncMode === "checked" && !state.styleJustDiverged) {
    copyStyleFields(leader, newPage, true);
    newPage.styleSync = "checked";
  } else if (state.styleSyncMode !== "unchecked") {
    newPage.styleSync = "different";
  }

  if (state.paperSyncMode === "checked" && !state.paperJustDiverged && leader.file) {
    copyPaperFields(leader, newPage, true);
    newPage.paperSync = "checked";
  } else if (state.paperSyncMode !== "unchecked") {
    newPage.paperSync = "different";
  }
}

function reconcileSyncLeaderAfterReorder() {
  ["paper", "style"].forEach((kind) => {
    const modeKey = kind === "paper" ? "paperSyncMode" : "styleSyncMode";
    const propKey = kind === "paper" ? "paperSync" : "styleSync";
    const leader = state.pages[0];
    if (!leader) return;
    if (state[modeKey] === "unchecked") {
      leader[propKey] = "unchecked";
      state.pages.forEach((p, idx) => {
        if (idx === 0) return;
        if (kind === "paper" && p.file && !p._paperFromSync) {
          p[propKey] = "different";
        } else if (p[propKey] !== "different") {
          p[propKey] = "unchecked";
        }
      });
      return;
    }
    const leaderCur = leader[propKey] === "checked" ? "checked" : "different";
    state[modeKey] = leaderCur;
    leader[propKey] = leaderCur;
    state.pages.forEach((p, idx) => {
      if (idx === 0) return;
      if (p[propKey] === "unchecked") {
        p[propKey] = "different";
      } else if (p[propKey] === "checked" && !doesPageMatchLeader(p, leader, kind)) {
        p[propKey] = "different";
      }
    });
  });
}

function scheduleFollowersRender(followerIds, delayMs = 90) {
  const uniqueIds = followerIds.filter(Boolean);
  if (!uniqueIds.length) return;
  const leader = state.pages[0];
  const baseDelay = Math.max(delayMs, 95);
  uniqueIds.forEach((pid) => {
    const p = getPageById(pid);
    if (!p) return;
    if (p.paperId) {
      promoteOverflowIntoUploadedPage(p);
      if (p.text.trim() || hasCustomFilterActive(p.filter) || p._livePending) {
        triggerLiveRenderForPage(pid, baseDelay);
      }
    } else if (p.file && !p._detectInFlight) {
      const waitsForLeaderDetect = Boolean(
        leader &&
          leader.id !== p.id &&
          leader._detectInFlight &&
          p.file === leader.file &&
          p.mode === leader.mode &&
          p.cropMode === leader.cropMode
      );
      if (!waitsForLeaderDetect) {
        detectPaperForPage(pid, false);
      }
    }
  });
}

function propagateFromLeader(kind, includeOnlyChecked = true, delayMs = 90) {
  const leader = state.pages[0];
  if (!leader) return;
  const propKey = kind === "paper" ? "paperSync" : "styleSync";
  const targets = [];

  state.pages.forEach((p, idx) => {
    if (idx === 0) return;
    if (includeOnlyChecked && p[propKey] !== "checked") return;
    p[propKey] = "checked";
    if (kind === "paper") {
      copyPaperFields(leader, p, true);
    } else {
      copyStyleFields(leader, p, true);
    }
    targets.push(p.id);
  });

  renderPreviewStack();
  renderMoreGrid();
  updateProgressiveReveal();
  scheduleFollowersRender(targets, delayMs);
}

function handleTriSyncClick(kind) {
  const active = getActivePage();
  const leader = state.pages[0];
  if (!active || !leader) return;
  const idx = getPageIndex(active.id);
  const modeKey = kind === "paper" ? "paperSyncMode" : "styleSyncMode";
  const divergedKey = kind === "paper" ? "paperJustDiverged" : "styleJustDiverged";
  const propKey = kind === "paper" ? "paperSync" : "styleSync";
  const fromSyncKey = kind === "paper" ? "_paperFromSync" : "_styleFromSync";

  if (idx === 0) {
    const cur = state[modeKey];
    if (cur === "unchecked") {
      state[modeKey] = "checked";
      state[divergedKey] = false;
      leader[propKey] = "checked";
      leader[fromSyncKey] = false;
      propagateFromLeader(kind, false, 60);
    } else if (cur === "checked") {
      state[modeKey] = "different";
      leader[propKey] = "different";
    } else {
      state[modeKey] = "unchecked";
      state[divergedKey] = false;
      const toRerender = [];
      state.pages.forEach((p, i) => {
        p[propKey] = "unchecked";
        if (i === 0) {
          p[fromSyncKey] = false;
          return;
        }
        if (kind === "paper") {
          if (p._paperFromSync) {
            resetPaperFieldsToBlank(p, true);
          }
        } else if (p._styleFromSync) {
          resetStyleFieldsToDefault(p);
          if (p.paperId) toRerender.push(p.id);
        }
      });
      if (kind === "paper") {
        collapseDetachedOverflowPages();
        syncDomFromActivePage();
      }
      if (toRerender.length) scheduleFollowersRender(toRerender, 60);
    }
  } else {
    const cur = getEffectiveTriStateForPage(active, kind);
    if (cur === "checked") {
      active[propKey] = "different";
      active[fromSyncKey] = false;
      state[divergedKey] = true;
    } else {
      active[propKey] = "checked";
      if (kind === "paper") {
        copyPaperFields(leader, active, true);
      } else {
        copyStyleFields(leader, active, true);
      }
      scheduleFollowersRender([active.id], 20);
      syncDomFromActivePage();
    }
  }

  updateTriSyncUI();
  renderPreviewStack();
  renderMoreGrid();
  updateButtons();
  updateProgressiveReveal();
}

function onPagePropertyEdited(kind, page, renderDelayMs = 0, deferLeaderUntilDetect = false) {
  if (!page) return;
  const idx = getPageIndex(page.id);
  const modeKey = kind === "paper" ? "paperSyncMode" : "styleSyncMode";
  const divergedKey = kind === "paper" ? "paperJustDiverged" : "styleJustDiverged";
  const propKey = kind === "paper" ? "paperSync" : "styleSync";
  const fromSyncKey = kind === "paper" ? "_paperFromSync" : "_styleFromSync";

  if (idx === 0) {
    const hasSyncedFollower = state.pages.some((p, i) => i > 0 && p[propKey] === "checked");
    if (!deferLeaderUntilDetect && (state[modeKey] === "checked" || hasSyncedFollower)) {
      const followerDelay = renderDelayMs >= 100 ? Math.max(renderDelayMs * 2, 320) : Math.max(renderDelayMs, 140);
      propagateFromLeader(kind, true, followerDelay);
    }
  } else if (idx > 0 && (kind === "paper" || getEffectiveTriStateForPage(page, kind) === "checked")) {
    page[propKey] = "different";
    page[fromSyncKey] = false;
    state[divergedKey] = true;
    updateTriSyncUI(page);
  }

  if (kind === "style") {
    triggerLiveRenderForPage(page.id, renderDelayMs);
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

// ── Multi-Page Right Preview Stack, Scroll-Spy & Drag-Scroll ─────────────────

let previewScrollRaf = null;
let scrollSpyTargetPageId = null;
let scrollSpySuppressUntil = 0;
let suppressPreviewCardClickUntil = 0;
let rightScrollResizeObserver = null;

function joinAdjacentTextJS(leftText, rightText, joiner = " ") {
  const left = String(leftText || "").replace(/\r\n/g, "\n");
  let right = String(rightText || "").replace(/\r\n/g, "\n").trimStart();
  if (!right) return left;
  if (!left.trim()) return right;
  const useNl =
    joiner === "\n" ||
    left.endsWith("\n") ||
    right.startsWith("|") ||
    right.startsWith("- ") ||
    right.startsWith("* ");
  if (!useNl) {
    const lastLeftLine = left.slice(left.lastIndexOf("\n") + 1);
    if (ALIGN_RIGHT_TAG_JS_RE.test(lastLeftLine)) {
      right = right.replace(ALIGN_RIGHT_TAG_JS_RE, "");
    }
  }
  return useNl
    ? `${left.replace(/[ \t]+$/, "")}\n${right}`
    : `${left.trimEnd()} ${right}`;
}

function createPreviewCardElement(page) {
  const card = document.createElement("article");
  card.className = "preview-page-card";
  card.dataset.pageId = page.id;

  const bar = document.createElement("div");
  bar.className = "preview-card-bar";

  const tag = document.createElement("span");
  tag.className = "preview-card-page-tag";

  const activePill = document.createElement("span");
  activePill.className = "preview-card-active-pill";
  activePill.textContent = "Active";
  activePill.setAttribute("aria-hidden", "true");

  bar.appendChild(tag);
  bar.appendChild(activePill);

  const body = document.createElement("div");
  body.className = "preview-card-body";

  card.appendChild(bar);
  card.appendChild(body);

  card.addEventListener("click", (e) => {
    if (state.tipexMode) return;
    if (Date.now() < suppressPreviewCardClickUntil) return;
    if (state.activePageId !== page.id) {
      selectPage(page.id, { scrollRight: true });
    }
  });

  card.addEventListener("dragover", (e) => {
    if (page.file || isPaperLockedForPage(page)) return;
    e.preventDefault();
  });

  card.addEventListener("drop", (e) => {
    if (page.file || isPaperLockedForPage(page) || !e.dataTransfer || !e.dataTransfer.files || !e.dataTransfer.files.length) return;
    e.preventDefault();
    if (state.activePageId !== page.id) {
      selectPage(page.id, { scrollRight: false });
    }
    setFile(e.dataTransfer.files[0]);
  });

  return card;
}

function updatePreviewCardContents(card, page, idx) {
  const isActive = page.id === state.activePageId;
  card.classList.toggle("is-active-page", isActive);

  const tagEl = card.querySelector(".preview-card-page-tag");
  if (tagEl) {
    tagEl.textContent = page.fileName
      ? `Halaman ${idx + 1} · ${page.fileName}`
      : `Halaman ${idx + 1}`;
  }

  const body = card.querySelector(".preview-card-body");
  if (!body) return;

  const src = page.previews[page.activeTab] || page.previews.result || page.previews.lines;

  if (page.file && src) {
    let img = body.querySelector("img.preview-card-img");
    if (!img) {
      body.innerHTML = "";
      img = document.createElement("img");
      img.className = "preview-card-img";
      img.draggable = false;
      img.addEventListener("load", () => syncEmbedOverlayBoxes());
      body.appendChild(img);
    }
    img.alt = `Pratinjau halaman ${idx + 1}`;
    if (img.dataset.renderedSrc !== src) {
      img.dataset.renderedSrc = src;
      img.src = src;
    }

    const oldDot = body.querySelector(".preview-card-loading-dot");
    if (oldDot) oldDot.remove();
  } else {
    const paperLocked = isPaperLockedForPage(page);
    const queued = (page.queuedOverflowText || page.text || "").trim();
    const wordsCount = queued ? queued.split(/\s+/).filter(Boolean).length : 0;
    const renderKey = `blank|${page.file ? "busy" : "empty"}|${paperLocked ? "locked" : "open"}|${queued}`;
    if (body.dataset.blankKey !== renderKey) {
      body.dataset.blankKey = renderKey;
      body.innerHTML = "";
      const placeholder = document.createElement("div");
      placeholder.className = `preview-blank-placeholder${paperLocked ? " is-sync-locked" : ""}`;
      placeholder.title = page.file
        ? "Memuat pratinjau kertas..."
        : paperLocked
          ? "Terkunci oleh Apply for all paper (ubah ke Different di kontrol kertas untuk memilih kertas sendiri)"
          : "Belum ada foto kertas — unggah lewat panel 1. Gambar Kertas di kiri";

      const head = document.createElement("div");
      head.className = "preview-blank-head";
      const titleSpan = document.createElement("span");
      titleSpan.className = "preview-blank-title";
      titleSpan.textContent = page.file
        ? `Halaman ${idx + 1} · Memuat kertas`
        : queued
          ? `Halaman ${idx + 1} · Lanjutan Teks`
          : `Halaman ${idx + 1} · Menunggu Kertas`;
      const subSpan = document.createElement("span");
      subSpan.className = "preview-blank-sub";
      subSpan.textContent = queued ? `${wordsCount} kata siap ditulis` : "Slot kosong";
      head.appendChild(titleSpan);
      head.appendChild(subSpan);

      const snippet = document.createElement("div");
      snippet.className = "preview-queued-snippet";
      if (queued) {
        snippet.textContent = queued;
      } else {
        const emptyHint = document.createElement("span");
        emptyHint.className = "preview-queued-empty";
        emptyHint.textContent = "Teks lanjutan akan otomatis tampil di sini sebelum kertas dipilih.";
        snippet.appendChild(emptyHint);
      }

      placeholder.appendChild(head);
      placeholder.appendChild(snippet);
      if (page.file) {
        const cta = document.createElement("span");
        cta.className = "preview-blank-cta";
        cta.textContent = "Memproses deteksi garis...";
        placeholder.appendChild(cta);
      }
      body.appendChild(placeholder);
    }
    delete body.dataset.renderedSrc;
  }

  if (page.file && src) {
    delete body.dataset.blankKey;
  }
}

function renderPreviewStack() {
  if (!els.previewStage || !els.previewStack) return;

  const isMulti = state.pages.length > 1;
  els.previewStage.classList.toggle("is-multi-page", isMulti);

  if (!isMulti) {
    els.previewStage.classList.remove("is-dragging-scroll");
    els.previewStack.classList.add("hidden");
    if (els.previewStack.childElementCount > 0) {
      els.previewStack.innerHTML = "";
    }
    return;
  }

  els.emptyState.classList.add("hidden");
  els.previewImg.classList.add("hidden");
  els.previewImg.removeAttribute("src");
  els.previewStack.classList.remove("hidden");

  const existingById = new Map();
  Array.from(els.previewStack.children).forEach((el) => {
    if (el.dataset && el.dataset.pageId) {
      existingById.set(el.dataset.pageId, el);
    }
  });

  const orderedNodes = state.pages.map((page, idx) => {
    let card = existingById.get(page.id);
    if (!card) {
      card = createPreviewCardElement(page);
    } else {
      existingById.delete(page.id);
    }
    updatePreviewCardContents(card, page, idx);
    return card;
  });

  existingById.forEach((orphan) => orphan.remove());

  orderedNodes.forEach((node, idx) => {
    const currentAtIdx = els.previewStack.children[idx];
    if (currentAtIdx !== node) {
      els.previewStack.insertBefore(node, currentAtIdx || null);
    }
  });
}

function computeTargetScrollTopForCard(card) {
  if (!card || !els.previewStage) return 0;
  const stageH = els.previewStage.clientHeight;
  const cardTop = card.offsetTop;
  const cardH = card.offsetHeight;
  const ideal = cardH <= stageH ? cardTop - (stageH - cardH) / 2 : cardTop - 10;
  const maxScroll = Math.max(0, els.previewStage.scrollHeight - stageH);
  return Math.max(0, Math.min(ideal, maxScroll));
}

function scrollRightPreviewToPage(pageId, smooth = true) {
  if (state.pages.length <= 1 || !els.previewStage || !els.previewStack) return;
  scrollSpyTargetPageId = pageId;
  scrollSpySuppressUntil = performance.now() + (smooth ? 950 : 120);

  requestAnimationFrame(() => {
    const card = els.previewStack.querySelector(`.preview-page-card[data-page-id="${pageId}"]`);
    if (!card) return;
    const targetTop = computeTargetScrollTopForCard(card);
    els.previewStage.scrollTo({
      top: targetTop,
      behavior: smooth ? "smooth" : "auto",
    });
  });
}

function detectVisibleActivePageFromScroll() {
  if (state.pages.length <= 1 || !els.previewStage || !els.previewStack) return;

  if (scrollSpyTargetPageId) {
    const targetCard = els.previewStack.querySelector(
      `.preview-page-card[data-page-id="${scrollSpyTargetPageId}"]`
    );
    const settled =
      !targetCard ||
      Math.abs(els.previewStage.scrollTop - computeTargetScrollTopForCard(targetCard)) <= 8;
    if (!settled && performance.now() < scrollSpySuppressUntil) {
      return;
    }
    scrollSpyTargetPageId = null;
  }

  const stageRect = els.previewStage.getBoundingClientRect();
  if (stageRect.height <= 0) return;
  const stageCenterY = stageRect.top + stageRect.height / 2;

  let bestId = null;
  let bestScore = -1;
  let bestCenterDist = Infinity;

  const cards = els.previewStack.querySelectorAll(".preview-page-card");
  cards.forEach((card) => {
    const rect = card.getBoundingClientRect();
    if (rect.height <= 0) return;
    const overlapTop = Math.max(rect.top, stageRect.top);
    const overlapBot = Math.min(rect.bottom, stageRect.bottom);
    const visiblePx = Math.max(0, overlapBot - overlapTop);
    if (visiblePx <= 0) return;

    const cardFrac = visiblePx / rect.height;
    const stageFrac = visiblePx / stageRect.height;
    // Syarat aktivasi >= 70% kemunculan card / tinggi panel kanan
    if (cardFrac < 0.7 && stageFrac < 0.7) return;

    const cardCenterY = (rect.top + rect.bottom) / 2;
    const centerDist = Math.abs(cardCenterY - stageCenterY);
    if (
      visiblePx > bestScore + 4 ||
      (Math.abs(visiblePx - bestScore) <= 4 && centerDist < bestCenterDist)
    ) {
      bestScore = visiblePx;
      bestCenterDist = centerDist;
      bestId = card.dataset.pageId || null;
    }
  });

  if (bestId && bestId !== state.activePageId && performance.now() >= scrollSpySuppressUntil) {
    selectPage(bestId, { scrollRight: false, syncMoreScroll: true, fromScrollSpy: true });
  }
}

function scheduleScrollSpy() {
  if (performance.now() < scrollSpySuppressUntil && !scrollSpyTargetPageId) return;
  if (previewScrollRaf !== null) return;
  previewScrollRaf = requestAnimationFrame(() => {
    previewScrollRaf = null;
    detectVisibleActivePageFromScroll();
  });
}

(function setupRightStageScrollAndDrag() {
  if (!els.previewStage) return;

  els.previewStage.addEventListener("scroll", scheduleScrollSpy, { passive: true });
  els.previewStage.addEventListener(
    "wheel",
    () => {
      scrollSpyTargetPageId = null;
      scrollSpySuppressUntil = 0;
    },
    { passive: true }
  );

  let dragScroll = null;
  els.previewStage.addEventListener("pointerdown", (e) => {
    if (state.tipexMode) return;
    if (e.target.closest(".embed-box")) return;
    if (state.pages.length <= 1 || e.button !== 0) return;
    if (e.target.closest("button, input, textarea, select, a")) return;
    scrollSpyTargetPageId = null;
    scrollSpySuppressUntil = 0;
    dragScroll = {
      pointerId: e.pointerId,
      startY: e.clientY,
      startTop: els.previewStage.scrollTop,
      moved: false,
    };
  });

  window.addEventListener("pointermove", (e) => {
    if (!dragScroll || e.pointerId !== dragScroll.pointerId) return;
    const dy = e.clientY - dragScroll.startY;
    if (!dragScroll.moved && Math.abs(dy) > 4) {
      dragScroll.moved = true;
      els.previewStage.classList.add("is-dragging-scroll");
    }
    if (dragScroll.moved) {
      els.previewStage.scrollTop = dragScroll.startTop - dy;
    }
  });

  const stopDragScroll = (e) => {
    if (!dragScroll || e.pointerId !== dragScroll.pointerId) return;
    if (dragScroll.moved) {
      suppressPreviewCardClickUntil = Date.now() + 140;
      els.previewStage.classList.remove("is-dragging-scroll");
      scheduleScrollSpy();
    }
    dragScroll = null;
  };
  window.addEventListener("pointerup", stopDragScroll);
  window.addEventListener("pointercancel", stopDragScroll);

  if (typeof ResizeObserver !== "undefined") {
    rightScrollResizeObserver = new ResizeObserver(() => {
      if (state.pages.length > 1) scheduleScrollSpy();
      syncEmbedOverlayBoxes();
    });
    rightScrollResizeObserver.observe(els.previewStage);
  }
})();

function renderActivePreview() {
  if (state.pages.length > 1) {
    renderPreviewStack();
    syncEmbedOverlayBoxes();
    return;
  }
  renderPreviewStack();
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
  syncEmbedOverlayBoxes();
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

  // Text (tampilkan pesan placeholder siap-tulis atau isi teks aktif)
  const effectiveDisplayText = page.text;
  els.textInput.value = effectiveDisplayText;
  if (els.textEditorTextarea && els.textEditorTextarea.value !== effectiveDisplayText) {
    els.textEditorTextarea.value = effectiveDisplayText;
  }
  syncTextEditorMeta(effectiveDisplayText);
  syncTableBorderUI(page);

  // Style (primary + More font card)
  syncStyleSelectionUI(page);
  updateFontScaleUI(page);
  updateTipexUI(page);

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

  // 3-State Sync Indicators (Paper & Style 3-5)
  updateTriSyncUI(page);

  // Filter
  updateFilterUI();

  // Preview, Tabs, Stats, Loaders
  syncTabUI();
  renderActivePreview();
  syncStatsBarUI();
  setDetectLoading(Boolean(page._detectInFlight));
  setLiveSyncing(hasAnyPageProcessing(), hasAnyPageProcessing());

  updateButtons();
  updateProgressiveReveal();
}

// ── Multi-Page Management (More Tab & Right Scroll Stack) ────────────────────

function scrollMoreGridToCard(card, smooth = true) {
  if (!card || !els.moreGrid) return;
  const container = els.moreGrid;
  if (container.scrollHeight <= container.clientHeight + 2) return;
  const cRect = container.getBoundingClientRect();
  const kRect = card.getBoundingClientRect();
  const pad = 8;
  let nextTop = container.scrollTop;
  if (kRect.top < cRect.top + pad) {
    nextTop += kRect.top - (cRect.top + pad);
  } else if (kRect.bottom > cRect.bottom - pad) {
    nextTop += kRect.bottom - (cRect.bottom - pad);
  } else {
    return;
  }
  const maxTop = Math.max(0, container.scrollHeight - container.clientHeight);
  container.scrollTo({
    top: Math.max(0, Math.min(nextTop, maxTop)),
    behavior: smooth ? "smooth" : "auto",
  });
}

function syncMoreGridActiveHighlight(activePageId) {
  if (!els.moreGrid) return false;
  const cards = els.moreGrid.querySelectorAll(".more-card[data-page-id]");
  if (cards.length !== state.pages.length) return false;
  cards.forEach((c) => {
    c.classList.toggle("active", c.dataset.pageId === activePageId);
  });
  return true;
}

function selectPage(pageId, opts = {}) {
  const target = getPageById(pageId);
  if (!target) return;
  const scrollRight = Boolean(opts.scrollRight);
  const syncMoreScroll = Boolean(opts.syncMoreScroll);
  const preserveEditor = Boolean(opts.preserveEditor);
  const fromScrollSpy = Boolean(opts.fromScrollSpy);

  if (!fromScrollSpy) {
    scrollSpyTargetPageId = scrollRight ? target.id : null;
    scrollSpySuppressUntil = performance.now() + (scrollRight ? 950 : 650);
  }

  if (!preserveEditor && isTextEditorOpen() && state.activePageId !== target.id) {
    closeTextEditorModal(true);
  }
  state.activePageId = target.id;
  syncDomFromActivePage();
  if (!(fromScrollSpy && syncMoreGridActiveHighlight(target.id))) {
    renderMoreGrid();
  }

  if (scrollRight && state.pages.length > 1) {
    scrollRightPreviewToPage(target.id, opts.smooth !== false);
  }
  if (syncMoreScroll && state.leftTab === "more" && els.moreGrid) {
    requestAnimationFrame(() => {
      const card = els.moreGrid.querySelector(`.more-card[data-page-id="${target.id}"]`);
      if (card) {
        scrollMoreGridToCard(card, true);
      }
    });
  }
}

function addNewBlankPage(opts = {}) {
  const newPage = createBlankPage(
    state.defaultStyleName,
    state.applyFilterAll ? state.globalFilter : null
  );
  applySyncInheritanceToNewPage(newPage);

  if (opts.autoOverflow) newPage.autoOverflow = true;
  if (opts.flowFromPrev) newPage.flowFromPrev = true;
  if (opts.flowJoiner) newPage.flowJoiner = opts.flowJoiner;

  const insertAt =
    Number.isInteger(opts.insertIndex) && opts.insertIndex >= 0 && opts.insertIndex <= state.pages.length
      ? opts.insertIndex
      : state.pages.length;
  state.pages.splice(insertAt, 0, newPage);

  if (opts.activate !== false) {
    state.activePageId = newPage.id;
    syncDomFromActivePage();
    renderMoreGrid();
    scrollRightPreviewToPage(newPage.id, true);
  } else {
    renderPreviewStack();
    renderMoreGrid();
    updateButtons();
    updateProgressiveReveal();
  }
  return newPage;
}

function deletePage(pageId) {
  if (state.pages.length <= 1) return;
  const idx = state.pages.findIndex((p) => p.id === pageId);
  if (idx === -1) return;

  const target = state.pages[idx];
  abortPageLiveRender(target, true);
  target.file = null;
  target.previews = { result: null, lines: null, paper: null };
  target.stats = null;

  if (idx > 0) {
    const prev = state.pages[idx - 1];
    if (prev && target.flowFromPrev) {
      prev._pendingFittedText = null;
      prev._pendingOverflowTail = "";
    }
  }

  state.pages.splice(idx, 1);
  reconcileSyncLeaderAfterReorder();
  refreshFatiguePagesAfterOrderChange();

  if (state.activePageId === pageId) {
    const nextIdx = Math.min(idx, state.pages.length - 1);
    state.activePageId = state.pages[nextIdx].id;
    syncDomFromActivePage();
  } else {
    updateTriSyncUI();
    renderActivePreview();
    updateButtons();
    updateProgressiveReveal();
  }
  setLiveSyncing(hasAnyPageProcessing(), hasAnyPageProcessing());
  renderMoreGrid();
  pumpLiveRenderQueue();
}

function refreshFatiguePagesAfterOrderChange() {
  state.pages.forEach((p, idx) => {
    if (p.fatigueEnabled && p.paperId && p.text && p.text.trim() && p._lastRenderedPageIdx !== idx) {
      triggerLiveRenderForPage(p.id, 60);
    }
  });
}

function movePageInOrder(draggedId, targetId) {
  if (!draggedId || !targetId || draggedId === targetId) return;
  const fromIdx = state.pages.findIndex((p) => p.id === draggedId);
  const toIdx = state.pages.findIndex((p) => p.id === targetId);
  if (fromIdx === -1 || toIdx === -1) return;

  const [moved] = state.pages.splice(fromIdx, 1);
  state.pages.splice(toIdx, 0, moved);
  reconcileSyncLeaderAfterReorder();
  refreshFatiguePagesAfterOrderChange();
  updateTriSyncUI();
  renderPreviewStack();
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

  const prevMoreScrollTop = els.moreGrid.scrollTop;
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

    // Thumbnail / Blank White Sheet (+ queued text snippet when waiting)
    const thumb = document.createElement("div");
    const isPageBusy = Boolean(page._detectInFlight || page._liveInFlight);
    thumb.className = `more-card-thumb${isPageBusy ? " is-loading" : ""}`;
    const previewSrc = page.previews.result || page.previews.paper || page.previews.lines;

    if (page.file && previewSrc) {
      const img = document.createElement("img");
      img.src = previewSrc;
      img.alt = `Pratinjau halaman ${idx + 1}`;
      img.decoding = "async";
      thumb.appendChild(img);
    } else {
      const queued = (page.queuedOverflowText || page.text || "").trim();
      const blank = document.createElement("div");
      blank.className = "more-blank-sheet";
      if (queued && !page.file) {
        const snEl = document.createElement("div");
        snEl.className = "more-blank-preview";
        snEl.textContent = queued;
        const lblEl = document.createElement("span");
        lblEl.className = "more-blank-label";
        lblEl.textContent = "Menunggu Kertas";
        blank.appendChild(snEl);
        blank.appendChild(lblEl);
      } else {
        blank.innerHTML = `
          <div class="more-blank-lines" aria-hidden="true">
            <span></span><span></span><span></span>
          </div>
          <span class="more-blank-label">${page.file ? "Memuat..." : "Kertas Kosong"}</span>
        `;
      }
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
    const queuedTrim = (page.queuedOverflowText || "").trim();
    const lineCnt = page.text && page.text.trim() ? page.text.split("\n").length : 0;
    metaSpan.textContent = !page.file
      ? queuedTrim
        ? "Lanjutan"
        : "Kosong"
      : lineCnt > 0
        ? `${lineCnt} baris`
        : "Siap isi";
    foot.appendChild(nameSpan);
    foot.appendChild(metaSpan);
    card.appendChild(foot);

    // Select page on click or Enter/Space -> smooth scroll right card to 100% view
    card.addEventListener("click", () => selectPage(page.id, { scrollRight: true }));
    card.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        selectPage(page.id, { scrollRight: true });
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

  // Add (+) card in grid slot (tanpa batas jumlah halaman)
  const addCard = document.createElement("button");
  addCard.type = "button";
  addCard.id = "btn-add-page";
  addCard.className = "more-add-card";
  addCard.title = "Tambah lembar kertas baru yang independen";
  addCard.innerHTML = `
    <span class="more-add-plus" aria-hidden="true">
      <svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.9">
        <path d="M8 3.2v9.6M3.2 8h9.6" stroke-linecap="round" />
      </svg>
    </span>
    <span class="more-add-label">Tambah Kertas</span>
  `;
  addCard.addEventListener("click", () => addNewBlankPage());
  els.moreGrid.appendChild(addCard);
  if (prevMoreScrollTop > 0) {
    els.moreGrid.scrollTop = Math.min(
      prevMoreScrollTop,
      Math.max(0, els.moreGrid.scrollHeight - els.moreGrid.clientHeight)
    );
  }
}

// ── File Upload & Clear (Isolated / Synced via Page #1) ──────────────────────

function clearUploadedFile(targetPageId = null) {
  const page = getPageById(targetPageId || state.activePageId);
  if (!page) return;
  resetPaperFieldsToBlank(page);

  if (page.id === state.activePageId) {
    if (isTextEditorOpen()) closeTextEditorModal(true);
    syncDomFromActivePage();
  } else {
    renderPreviewStack();
  }
  setLiveSyncing(hasAnyPageProcessing(), hasAnyPageProcessing());
  renderMoreGrid();
  pumpLiveRenderQueue();
}

function setFile(file) {
  if (!file) return;
  const page = getActivePage();
  if (isPaperLockedForPage(page)) return;
  const pageId = page.id;

  if (page._liveTimer) {
    clearTimeout(page._liveTimer);
    page._liveTimer = null;
  }
  page.file = file;
  page.fileName = file.name;
  page.paperId = null;
  page.totalLines = null;
  page.tipexStrokes = [];
  page.imagePlacements = [];
  page.stats = null;
  page.previews = { result: null, lines: null, paper: null };
  page._paperFromSync = false;
  page._lostSyncedPaper = false;

  const showOnboardingLoader = !state.hasEnteredWorkspace;
  if (showOnboardingLoader) {
    showUploadProcessLoader();
  }

  onPagePropertyEdited("paper", page, 0, true);
  syncDomFromActivePage();
  renderMoreGrid();

  const reader = new FileReader();
  reader.onload = (e) => {
    const p = getPageById(pageId);
    if (!p || p.file !== file) return;
    p.previews.result = e.target.result;
    if (!p.text.trim() && !p.queuedOverflowText.trim()) {
      p.activeTab = "lines";
    }
    if (state.activePageId === pageId) {
      syncTabUI();
      renderActivePreview();
    } else {
      renderPreviewStack();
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
  const paperLocked = isPaperLockedForPage(page);
  const hasLimit = Number.isFinite(page.totalLines) && page.totalLines >= 1;
  const maxL = getMaxStartLineForPage(page);
  const cur = clampStartLine(page.startLine, page);

  els.startLineInput.min = "1";
  els.startLineInput.max = String(maxL);
  els.startLineInput.disabled = paperLocked;

  if (hasLimit && els.startLineRange) {
    els.startLineRange.textContent = `(1–${page.totalLines})`;
    els.startLineRange.classList.remove("hidden");
  } else if (els.startLineRange) {
    els.startLineRange.textContent = "";
    els.startLineRange.classList.add("hidden");
  }

  if (els.btnLineDec) els.btnLineDec.disabled = paperLocked || cur <= 1;
  if (els.btnLineInc) els.btnLineInc.disabled = paperLocked || cur >= maxL;
}

// ── Text Flow Helper & Auto-Spill / Pull Cascade ─────────────────────────────

function promoteOverflowIntoUploadedPage(targetPage) {
  if (!targetPage || !targetPage.paperId) return false;
  const idx = getPageIndex(targetPage.id);
  let promoted = false;

  if (idx > 0) {
    const prevPage = state.pages[idx - 1];
    if (prevPage && prevPage._pendingOverflowTail && prevPage._pendingOverflowTail.trim()) {
      const tail = prevPage._pendingOverflowTail;
      const fitted = prevPage._pendingFittedText !== null ? prevPage._pendingFittedText : prevPage.text;
      const joiner = prevPage._pendingOverflowJoiner || " ";
      const overflowCont = joiner === " " ? Math.max(0, Number(prevPage._pendingOverflowContIndent || 0)) : 0;

      prevPage.text = fitted;
      prevPage._pendingFittedText = null;
      prevPage._pendingOverflowTail = "";
      prevPage._pendingOverflowContIndent = 0;
      prevPage._renderGen++;

      targetPage.queuedOverflowText = "";
      targetPage.flowFromPrev = true;
      targetPage.flowJoiner = joiner;
      targetPage.contIndent = overflowCont;
      targetPage.text = targetPage.text.trim()
        ? joinAdjacentTextJS(tail, targetPage.text, joiner)
        : tail;
      targetPage._renderGen++;
      promoted = true;

      if (state.activePageId === prevPage.id) {
        els.textInput.value = prevPage.text;
        syncTextEditorMeta(prevPage.text);
      }
      if (state.activePageId === targetPage.id) {
        els.textInput.value = targetPage.text;
        if (els.textEditorTextarea) els.textEditorTextarea.value = targetPage.text;
        syncTextEditorMeta(targetPage.text);
      }
    }
  }

  if (targetPage.queuedOverflowText && targetPage.queuedOverflowText.trim()) {
    const q = targetPage.queuedOverflowText.trim();
    targetPage.text = targetPage.text.trim()
      ? joinAdjacentTextJS(q, targetPage.text, targetPage.flowJoiner || " ")
      : q;
    targetPage.queuedOverflowText = "";
    targetPage._renderGen++;
    promoted = true;
    if (state.activePageId === targetPage.id) {
      els.textInput.value = targetPage.text;
      if (els.textEditorTextarea) els.textEditorTextarea.value = targetPage.text;
      syncTextEditorMeta(targetPage.text);
    }
  }

  return promoted;
}

function applyTextPreserveCaret(page, nextText) {
  const isActive = state.activePageId === page.id;
  const activeInput =
    isActive && isTextEditorOpen() && els.textEditorTextarea
      ? els.textEditorTextarea
      : isActive
        ? els.textInput
        : null;
  let caretS = null;
  let caretE = null;
  const oldLen = (page.text || "").length;
  if (activeInput && document.activeElement === activeInput) {
    caretS = activeInput.selectionStart;
    caretE = activeInput.selectionEnd;
  }

  page.text = String(nextText || "");
  page._renderGen++;

  if (isActive) {
    if (els.textInput && els.textInput.value !== page.text) {
      const prevSt = els.textInput.scrollTop;
      els.textInput.value = page.text;
      els.textInput.scrollTop = prevSt;
    }
    if (els.textEditorTextarea && els.textEditorTextarea.value !== page.text) {
      const prevSt = els.textEditorTextarea.scrollTop;
      els.textEditorTextarea.value = page.text;
      els.textEditorTextarea.scrollTop = prevSt;
    }
    syncTextEditorMeta(page.text);
    if (activeInput && caretS !== null && caretE !== null) {
      const clampedS = Math.min(caretS, Math.min(oldLen, page.text.length));
      const clampedE = Math.min(caretE, Math.min(oldLen, page.text.length));
      try {
        activeInput.setSelectionRange(clampedS, clampedE);
      } catch {
        /* ignore */
      }
    }
  }
}

function hasPrintableHandwritingText(rawText) {
  const s = String(rawText || "").replace(/\r\n?/g, "\n");
  if (!s.trim()) return false;
  return s.split("\n").some((ln) => parseLineIndentPrefix(ln).rest.trim().length > 0);
}

function handleRenderLiveFlowResult(latest, reqText, reqGen, data) {
  if (!latest || latest.text !== reqText || latest._renderGen !== reqGen) return;

  const idx = getPageIndex(latest.id);
  if (idx === -1) return;

  const overflowTxt = String(data.overflow_text || "");
  const overflowJoiner = data.overflow_joiner === "\n" ? "\n" : " ";
  const overflowContIndent = overflowJoiner === " " ? Math.max(0, Number(data.overflow_cont_indent || 0)) : 0;
  const fittedTxt = String(data.fitted_text ?? reqText);

  if (hasPrintableHandwritingText(overflowTxt)) {
    let nextPage = state.pages[idx + 1];
    const canReuseNext =
      nextPage &&
      (nextPage.flowFromPrev ||
        (!nextPage.text.trim() &&
          !nextPage.queuedOverflowText.trim() &&
          (!nextPage.file || nextPage._paperFromSync)));

    if (!canReuseNext) {
      // Cegah loop tak berujung jika kertas tidak memiliki baris tulis sama sekali (fitted kosong)
      if (!hasPrintableHandwritingText(fittedTxt) && overflowTxt.trim() === reqText.trim()) {
        return;
      }
      nextPage = addNewBlankPage({
        insertIndex: idx + 1,
        activate: false,
        autoOverflow: true,
        flowFromPrev: true,
        flowJoiner: overflowJoiner,
        silentLimit: true,
      });
      if (nextPage) {
        nextPage.tableBorder = latest.tableBorder || "grid";
      }
    }
    if (!nextPage) return;

    if (!nextPage.file) {
      // Kertas halaman berikutnya belum ada -> tampilkan placeholder + preview lanjutan
      latest._pendingFittedText = fittedTxt;
      latest._pendingOverflowTail = overflowTxt;
      latest._pendingOverflowJoiner = overflowJoiner;
      latest._pendingOverflowContIndent = overflowContIndent;
      nextPage.flowFromPrev = true;
      nextPage.flowJoiner = overflowJoiner;
      nextPage.contIndent = overflowContIndent;
      nextPage.queuedOverflowText = overflowTxt;
      renderPreviewStack();
      renderMoreGrid();
      updateProgressiveReveal();
      return;
    }

    // Halaman berikutnya SUDAH punya kertas -> pindahkan sisa kata keluar dari halaman ini
    latest._pendingFittedText = null;
    latest._pendingOverflowTail = "";
    latest._pendingOverflowContIndent = 0;
    applyTextPreserveCaret(latest, fittedTxt);

    const existingNextText = String(nextPage.text || "").trim();
    const combinedNext = existingNextText
      ? joinAdjacentTextJS(overflowTxt, nextPage.text, overflowJoiner)
      : overflowTxt;
    nextPage.queuedOverflowText = "";
    nextPage.flowFromPrev = true;
    nextPage.flowJoiner = overflowJoiner;
    nextPage.contIndent = overflowContIndent;
    applyTextPreserveCaret(nextPage, combinedNext);

    renderPreviewStack();
    renderMoreGrid();
    updateButtons();
    updateProgressiveReveal();
    if (nextPage.paperId) {
      triggerLiveRenderForPage(nextPage.id, 30);
    } else if (!nextPage._detectInFlight && nextPage.file) {
      detectPaperForPage(nextPage.id, false);
    }
    return;
  }

  // Tidak overflow di halaman ini
  latest._pendingFittedText = null;
  latest._pendingOverflowTail = "";
  latest._pendingOverflowContIndent = 0;

  const nextPage = state.pages[idx + 1];
  if (data.pulled_remaining_next !== null && data.pulled_remaining_next !== undefined) {
    applyTextPreserveCaret(latest, fittedTxt);
    if (nextPage && nextPage.flowFromPrev) {
      const rem = String(data.pulled_remaining_next || "");
      const pulledCont = overflowJoiner === " " ? Math.max(0, Number(data.pulled_remaining_cont_indent ?? 0)) : 0;
      nextPage.flowJoiner = overflowJoiner;
      nextPage.contIndent = pulledCont;
      if (nextPage.file) {
        applyTextPreserveCaret(nextPage, rem);
        if (nextPage.paperId) {
          triggerLiveRenderForPage(nextPage.id, 30);
        }
      } else {
        nextPage.queuedOverflowText = rem;
        if (!hasPrintableHandwritingText(rem) && nextPage.autoOverflow && !hasPrintableHandwritingText(nextPage.text)) {
          deletePage(nextPage.id);
          return;
        }
      }
      renderPreviewStack();
      renderMoreGrid();
      updateButtons();
      updateProgressiveReveal();
    }
    return;
  }

  // User menghapus teks sebelum placeholder kosong -> bersihkan metadata sambungan & placeholder
  if (nextPage) {
    nextPage.contIndent = 0;
  }
  if (nextPage && !nextPage.file && nextPage.flowFromPrev) {
    nextPage.queuedOverflowText = "";
    if (nextPage.autoOverflow && !hasPrintableHandwritingText(nextPage.text)) {
      deletePage(nextPage.id);
    } else {
      renderPreviewStack();
      renderMoreGrid();
    }
  }
}

// ── Backend API Calls (Scoped by Immutable pageId) ───────────────────────────

async function detectPaperForPage(pageId, showSpinner = true, triggerPill = null) {
  const page = getPageById(pageId);
  if (!page || !page.file) return null;

  const reqFile = page.file;
  const reqCropMode = page.cropMode === "original" ? "original" : "auto";
  const usedOnboardingLoader = !state.hasEnteredWorkspace || isUploadProcessLoaderVisible();
  page._detectInFlight = true;
  if (triggerPill) {
    setButtonLoading(triggerPill, true);
  }
  if (showSpinner && state.activePageId === pageId) {
    setDetectLoading(true);
  }
  setLiveSyncing(true, true);
  renderPreviewStack();
  if (state.leftTab === "more") {
    renderMoreGrid();
  }

  let handledOnboardingError = false;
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
      if (usedOnboardingLoader) {
        hideUploadProcessLoader(true);
        handledOnboardingError = true;
      }
      if (data && data.code === "NOT_A_PAPER") {
        clearUploadedFile(pageId);
        openNotPaperModal(data.detail);
        return null;
      }
      throw new Error(data.detail || "Gagal deteksi kertas");
    }

    if (usedOnboardingLoader && !state.hasEnteredWorkspace) {
      const elapsed = performance.now() - uploadLoaderShownAt;
      const minHoldMs = 520;
      if (elapsed < minHoldMs) {
        await new Promise((r) => setTimeout(r, minHoldMs - elapsed));
      }
      const postHoldPage = getPageById(pageId);
      const postHoldCropMode = postHoldPage && postHoldPage.cropMode === "original" ? "original" : "auto";
      if (!postHoldPage || postHoldPage.file !== reqFile || postHoldCropMode !== reqCropMode) {
        return null;
      }
    }

    latestPage.paperId = data.paper_id;
    latestPage.totalLines = Number(data.total_lines) || null;
    if (latestPage.totalLines && data.start_line) {
      latestPage.startLine = clampStartLine(data.start_line, latestPage);
    }
    latestPage.previews.lines = `data:image/png;base64,${data.line_preview_b64}`;
    latestPage.previews.paper = `data:image/png;base64,${data.paper_preview_b64}`;

    // Pindahkan sisa kata overflow dari halaman sebelumnya bila halaman ini baru mendapat kertas!
    promoteOverflowIntoUploadedPage(latestPage);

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

    // Unlock 2-column studio UI behind the HW loader right after successful paper detection
    state.hasEnteredWorkspace = true;

    // Jika halaman #1 memiliki pengikut tersinkron ("Apply for all paper" / "Sync"), salin hasil deteksi ke pengikut
    if (
      getPageIndex(latestPage.id) === 0 &&
      (state.paperSyncMode === "checked" || state.pages.some((p, i) => i > 0 && p.paperSync === "checked"))
    ) {
      propagateFromLeader("paper", true, 65);
    }

    if (state.activePageId === pageId) {
      els.startLineInput.value = String(latestPage.startLine);
      syncStartLineControls();
      syncStatsBarUI();
      updateButtons();
      updateProgressiveReveal();
      syncTabUI();
      if (!needLiveRender) renderActivePreview();
    } else {
      updateProgressiveReveal();
      renderPreviewStack();
    }

    renderMoreGrid();
    if (needLiveRender) {
      await flushLiveRenderForPage(pageId);
    }
    return data;
  } catch (err) {
    if (usedOnboardingLoader) {
      hideUploadProcessLoader(true);
      handledOnboardingError = true;
      if (!state.hasEnteredWorkspace) {
        clearUploadedFile(pageId);
      }
    }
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
    if (usedOnboardingLoader && !handledOnboardingError) {
      if (state.hasEnteredWorkspace) {
        requestAnimationFrame(() => hideUploadProcessLoader(false));
      } else {
        hideUploadProcessLoader(true);
      }
    }
    if (state.activePageId === pageId) {
      updateButtons();
    }
    setLiveSyncing(hasAnyPageProcessing(), hasAnyPageProcessing());
    renderPreviewStack();
    if (state.leftTab === "more") {
      renderMoreGrid();
    }
    pumpLiveRenderQueue();
    notifyIdleWaitersIfSettled();
  }
}

// ── Priority Global Render Queue + AbortController + Anti-Flicker ────────────

const MAX_CONCURRENT_LIVE_RENDERS = 2;
const liveRenderQueue = new Set();
let liveRenderActiveCount = 0;
const liveRenderMetrics = {
  maxConcurrent: MAX_CONCURRENT_LIVE_RENDERS,
  peakActiveCount: 0,
  abortedCount: 0,
  staleSkippedCount: 0,
};
const liveIdleWaiters = [];

function notifyIdleWaitersIfSettled() {
  if (liveIdleWaiters.length === 0) return;
  if (hasAnyPageProcessing()) return;
  while (liveIdleWaiters.length > 0) {
    const fn = liveIdleWaiters.shift();
    try {
      fn();
    } catch {
      /* ignore */
    }
  }
}

function abortPageLiveRender(page, dropQueue = false) {
  if (!page) return;
  page._liveEpoch = (page._liveEpoch || 0) + 1;
  if (page._liveTimer) {
    clearTimeout(page._liveTimer);
    page._liveTimer = null;
  }
  if (dropQueue) {
    liveRenderQueue.delete(page.id);
    page._liveQueued = false;
    page._livePending = false;
  }
  if (page._liveAbortController) {
    const ctrl = page._liveAbortController;
    page._liveAbortController = null;
    try {
      ctrl.abort();
      liveRenderMetrics.abortedCount += 1;
    } catch {
      /* ignore */
    }
  }
}

function isUpstreamOverflowBusy(pageIdx) {
  if (pageIdx <= 0) return false;
  const cur = state.pages[pageIdx];
  if (!cur || !cur.flowFromPrev) return false;
  const prev = state.pages[pageIdx - 1];
  if (!prev) return false;
  return Boolean(
    prev._detectInFlight ||
      prev._liveInFlight ||
      prev._livePending ||
      prev._liveQueued ||
      prev._liveTimer
  );
}

function pickNextQueuedPageId() {
  if (liveRenderQueue.size === 0) return null;
  const activeIdx = Math.max(0, getPageIndex(state.activePageId));
  let bestId = null;
  let bestScore = Infinity;
  let fallbackLowestIdx = Infinity;
  let fallbackId = null;

  for (const pid of Array.from(liveRenderQueue)) {
    const p = getPageById(pid);
    if (!p || !p.paperId || p._liveInFlight) {
      liveRenderQueue.delete(pid);
      if (p) p._liveQueued = false;
      continue;
    }
    const idx = getPageIndex(pid);
    if (idx < 0) {
      liveRenderQueue.delete(pid);
      p._liveQueued = false;
      continue;
    }
    if (idx < fallbackLowestIdx) {
      fallbackLowestIdx = idx;
      fallbackId = pid;
    }
    if (isUpstreamOverflowBusy(idx)) {
      continue;
    }
    let score;
    if (pid === state.activePageId) {
      score = -1;
    } else if (p.flowFromPrev) {
      // Halaman berantai overflow diprioritaskan urut dari atas ke bawah agar tidak tarik-ulur
      score = 1 + idx;
    } else {
      score = Math.abs(idx - activeIdx) * 2 + (idx < activeIdx ? 0 : 1);
    }
    if (score < bestScore) {
      bestScore = score;
      bestId = pid;
    }
  }

  // Pengaman anti-deadlock mutlak: bila tak ada slot aktif & tak ada timer/deteksi upstream, jalankan indeks terkecil
  if (!bestId && fallbackId && liveRenderActiveCount === 0) {
    const anyUpstreamTrigger = state.pages.some((p) => Boolean(p._detectInFlight || p._liveTimer));
    if (!anyUpstreamTrigger) {
      return fallbackId;
    }
  }
  return bestId;
}

function pumpLiveRenderQueue() {
  while (liveRenderActiveCount < MAX_CONCURRENT_LIVE_RENDERS && liveRenderQueue.size > 0) {
    const nextId = pickNextQueuedPageId();
    if (!nextId) break;
    liveRenderQueue.delete(nextId);
    const p = getPageById(nextId);
    if (!p || !p.paperId || p._liveInFlight) {
      if (p) p._liveQueued = false;
      continue;
    }
    p._liveQueued = false;
    runQueuedLiveRenderForPage(nextId);
  }
  if (!hasAnyPageProcessing()) {
    notifyIdleWaitersIfSettled();
  }
}

function triggerLiveRenderForPage(pageId, delayMs = 45) {
  const page = getPageById(pageId);
  if (!page) return;
  page._liveEpoch = (page._liveEpoch || 0) + 1;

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

  // Jika halaman ini sedang merender request lama, batalkan langsung via AbortController
  if (page._liveInFlight) {
    page._livePending = true;
    if (page._liveAbortController) {
      const ctrl = page._liveAbortController;
      page._liveAbortController = null;
      try {
        ctrl.abort();
        liveRenderMetrics.abortedCount += 1;
      } catch {
        /* ignore */
      }
    }
    setLiveSyncing(true);
    return;
  }

  if (delayMs <= 0) {
    flushLiveRenderForPage(pageId);
  } else {
    setLiveSyncing(true);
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

function flushLiveRenderForPage(pageId) {
  const page = getPageById(pageId);
  if (!page || !page.paperId) return;

  if (page._liveInFlight) {
    page._livePending = true;
    if (page._liveAbortController) {
      const ctrl = page._liveAbortController;
      page._liveAbortController = null;
      try {
        ctrl.abort();
        liveRenderMetrics.abortedCount += 1;
      } catch {
        /* ignore */
      }
    }
    return page._livePromise;
  }

  liveRenderQueue.add(pageId);
  page._liveQueued = true;
  setLiveSyncing(true);
  pumpLiveRenderQueue();
  return page._livePromise || Promise.resolve();
}

function runQueuedLiveRenderForPage(pageId) {
  const page = getPageById(pageId);
  if (!page || !page.paperId || page._liveInFlight) return;

  page._liveInFlight = true;
  page._liveQueued = false;
  liveRenderActiveCount += 1;
  if (liveRenderActiveCount > liveRenderMetrics.peakActiveCount) {
    liveRenderMetrics.peakActiveCount = liveRenderActiveCount;
  }
  setLiveSyncing(true);
  renderPreviewStack();
  if (state.leftTab === "more") {
    renderMoreGrid();
  }

  const runner = (async () => {
    let reenqueueOnExit = false;
    try {
      while (true) {
        const cur = getPageById(pageId);
        if (!cur || !cur.paperId) break;
        const reqPaperId = cur.paperId;
        const reqText = cur.text;
        const reqGen = cur._renderGen;
        const reqEpoch = cur._liveEpoch || 0;
        cur._livePending = false;

        const curIdx = getPageIndex(cur.id);
        const nextPage = curIdx !== -1 ? state.pages[curIdx + 1] : null;
        const sendNextText =
          nextPage && nextPage.flowFromPrev && nextPage.file && nextPage.text && nextPage.text.trim()
            ? nextPage.text
            : "";
        const sendJoiner = nextPage && nextPage.flowJoiner === "\n" ? "\n" : " ";

        const effChaos = getEffectiveChaosForPage(cur);
        cur.chaos = effChaos;
        const effPageIdx = Math.max(0, curIdx);
        cur._lastRenderedPageIdx = effPageIdx;
        const rc = getEffectiveRandCaps(cur);
        const vm = getEffectiveVariantMeta(cur);
        const fs = getEffectiveFontScale(cur);
        const lf = getEffectiveLineFlow(cur);

        const fd = new FormData();
        fd.append("paper_id", reqPaperId);
        fd.append("text", reqText);
        fd.append("style_name", cur.styleName);
        fd.append("ink_color", cur.inkColor);
        fd.append("ink_weight", cur.inkWeight);
        fd.append("table_border", cur.tableBorder || "grid");
        fd.append("chaos", String(effChaos));
        fd.append("fatigue", cur.fatigueEnabled ? "true" : "false");
        fd.append("page_index", String(effPageIdx));
        fd.append("rand_caps_rate", String(rc.active ? rc.rateUnit : 0));
        fd.append("rand_caps_letters", rc.active ? rc.letters : "");
        fd.append("variant_prob", String(vm.active ? vm.probUnit : 0));
        fd.append("font_scale", String(fs.unit));
        fd.append("line_flow", String(lf.unit));
        fd.append("tipex_strokes", serializeTipexStrokes(cur));
        fd.append("embed_images", serializeEmbedImagesJson());
        appendFilterParamsFromObj(fd, cur.filter);
        fd.append("start_line", String(clampStartLine(cur.startLine, cur)));
        fd.append("seed", getEffectiveSeedForPage(cur));
        if (sendNextText) {
          fd.append("next_text", sendNextText);
          fd.append("next_joiner", sendJoiner);
        }
        if (cur.flowFromPrev && Number(cur.contIndent || 0) > 0) {
          fd.append("cont_indent", String(cur.contIndent));
        }

        const ctrl = new AbortController();
        cur._liveAbortController = ctrl;
        let res;
        try {
          res = await fetch("/api/render-live", {
            method: "POST",
            body: fd,
            signal: ctrl.signal,
          });
        } catch (fetchErr) {
          const afterAbort = getPageById(pageId);
          if (afterAbort && afterAbort._liveAbortController === ctrl) {
            afterAbort._liveAbortController = null;
          }
          if (ctrl.signal.aborted || isAbortError(fetchErr)) {
            if (afterAbort && afterAbort.paperId && (afterAbort._livePending || afterAbort._liveEpoch !== reqEpoch)) {
              // Bila halaman ini menunggu upstream overflow, kembalikan ke antrean agar urut rapi
              const aIdx = getPageIndex(pageId);
              if (isUpstreamOverflowBusy(aIdx)) {
                reenqueueOnExit = true;
                break;
              }
              continue;
            }
            break;
          }
          throw fetchErr;
        }

        const latestBeforeJson = getPageById(pageId);
        if (latestBeforeJson && latestBeforeJson._liveAbortController === ctrl) {
          latestBeforeJson._liveAbortController = null;
        }
        if (ctrl.signal.aborted) {
          if (latestBeforeJson && latestBeforeJson.paperId && (latestBeforeJson._livePending || latestBeforeJson._liveEpoch !== reqEpoch)) {
            continue;
          }
          break;
        }

        let data = {};
        try {
          data = await res.json();
        } catch (jsonErr) {
          if (ctrl.signal.aborted || isAbortError(jsonErr)) {
            const afterJ = getPageById(pageId);
            if (afterJ && afterJ.paperId && (afterJ._livePending || afterJ._liveEpoch !== reqEpoch)) {
              const jIdx = getPageIndex(pageId);
              if (isUpstreamOverflowBusy(jIdx)) {
                reenqueueOnExit = true;
                break;
              }
              continue;
            }
            break;
          }
          data = {};
        }

        if (ctrl.signal.aborted) {
          const afterA = getPageById(pageId);
          if (afterA && afterA.paperId && (afterA._livePending || afterA._liveEpoch !== reqEpoch)) {
            const aIdx = getPageIndex(pageId);
            if (isUpstreamOverflowBusy(aIdx)) {
              reenqueueOnExit = true;
              break;
            }
            continue;
          }
          break;
        }

        const latest = getPageById(pageId);
        if (!latest) break;
        if (latest.paperId !== reqPaperId) {
          if (latest.paperId && (latest._livePending || latest._liveEpoch !== reqEpoch)) continue;
          break;
        }

        if (!res.ok) {
          if (res.status === 499) {
            if (latest._livePending || latest._liveEpoch !== reqEpoch) continue;
            break;
          }
          if (res.status === 404 && latest.file) {
            latest._liveInFlight = false;
            latest._livePromise = null;
            await detectPaperForPage(pageId, false);
            return;
          }
          throw new Error(data.detail || "Gagal render live");
        }

        // Anti-flicker: jangan tempel gambar/stats dari setting basi bila sudah ada perubahan baru
        if (latest._liveEpoch !== reqEpoch || latest._livePending) {
          liveRenderMetrics.staleSkippedCount += 1;
          const lIdx = getPageIndex(pageId);
          if (isUpstreamOverflowBusy(lIdx)) {
            reenqueueOnExit = true;
            break;
          }
          continue;
        }

        latest.previews.result = `data:image/jpeg;base64,${data.preview_b64}`;
        latest.imagePlacements = Array.isArray(data.image_placements) ? data.image_placements : [];
        latest.activeTab = "result";

        const latestChaos = getEffectiveChaosForPage(latest);
        const modeLabel = isCustomStyleActive(latest)
          ? latest.customNaturalAuto
            ? "Natural 50%"
            : latestChaos <= 0.001
              ? "Asli Kaku 0%"
              : `Natural ${Math.round(latestChaos * 100)}%`
          : `Acak ${latest.chaosAuto ? "Auto" : `${Math.round(latestChaos * 100)}%`}`;
        const fatigueInfo = latest.fatigueEnabled ? " · Tangan Lelah" : "";
        const rcLatest = getEffectiveRandCaps(latest);
        const capsInfo = rcLatest.active ? ` · Kapital ${rcLatest.ratePct}%` : "";
        const lfLatest = getEffectiveLineFlow(latest);
        const flowInfo = lfLatest.modified ? (lfLatest.pct === 0 ? " · Alur Lurus" : ` · Alur ${lfLatest.pct}%`) : "";
        const vmLatest = getEffectiveVariantMeta(latest);
        const varInfo = vmLatest.active ? ` · Variasi ${vmLatest.probPct}%` : "";
        const fsLatest = getEffectiveFontScale(latest);
        const sizeInfo = fsLatest.modified ? ` · Ukuran ${fsLatest.pct}%` : "";
        const tipexCnt = Array.isArray(latest.tipexStrokes) ? latest.tipexStrokes.length : 0;
        const tipexInfo = tipexCnt > 0 ? ` · Tipe-X ${tipexCnt}` : "";
        const embCnt = Array.isArray(latest.imagePlacements) ? latest.imagePlacements.length : 0;
        const embInfo = embCnt > 0 ? ` · Gambar ${embCnt}` : "";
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
          styleText: `Style: ${state.styleNameById[data.style_used] || data.style_used} · ${data.ink_weight || latest.inkWeight}${sizeInfo} · ${modeLabel}${fatigueInfo}${capsInfo}${flowInfo}${varInfo}${embInfo}${tipexInfo}${filterInfo}`,
        };

        handleRenderLiveFlowResult(latest, reqText, reqGen, data);

        if (state.activePageId === pageId) {
          syncTabUI();
          renderActivePreview();
          syncStatsBarUI();
        } else {
          renderPreviewStack();
          syncEmbedOverlayBoxes();
        }
        if (state.leftTab === "more") {
          renderMoreGrid();
        } else if (els.morePageCount) {
          const readyCount = getReadyPagesForExport().length;
          els.morePageCount.textContent =
            readyCount !== state.pages.length
              ? `${state.pages.length} slot (${readyCount} siap)`
              : `${state.pages.length} halaman`;
        }

        if (!latest._livePending && latest._liveEpoch === reqEpoch) break;
      }
    } catch (err) {
      if (!isAbortError(err) && state.activePageId === pageId) {
        showError(err.message);
      }
    } finally {
      liveRenderActiveCount = Math.max(0, liveRenderActiveCount - 1);
      const p = getPageById(pageId);
      if (p && (!p._livePromise || p._livePromise === runner)) {
        p._liveInFlight = false;
        p._livePromise = null;
        p._liveAbortController = null;
        if (reenqueueOnExit && p.paperId) {
          p._livePending = false;
          liveRenderQueue.add(p.id);
          p._liveQueued = true;
        } else if (p._livePending && p.paperId) {
          p._livePending = false;
          liveRenderQueue.add(p.id);
          p._liveQueued = true;
        } else {
          p._livePending = false;
        }
      }
      pumpLiveRenderQueue();
      const stillBusy = hasAnyPageProcessing();
      setLiveSyncing(stillBusy, stillBusy);
      renderPreviewStack();
      if (state.leftTab === "more") {
        renderMoreGrid();
      }
      notifyIdleWaitersIfSettled();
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
  if (checkAndBlockDownloadIfSyncing()) return;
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
  sync: "Sinkronisasi",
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
let activeDownloadSession = null;

function isAbortError(err) {
  return Boolean(err && (err.name === "AbortError" || err.code === "ABORT_ERR" || err.isCancelled));
}

function createExportCancelledError() {
  const err = new Error("Unduhan dibatalkan.");
  err.name = "AbortError";
  err.isCancelled = true;
  return err;
}

function openDownloadProgressModal(metaText) {
  if (!els.downloadProgressModal) return;
  dlProgCurrentPct = 0;
  if (els.dlProgCard) els.dlProgCard.classList.remove("is-complete");
  if (els.btnCancelDlProgress) els.btnCancelDlProgress.disabled = false;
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
  if (els.btnCancelDlProgress) els.btnCancelDlProgress.disabled = true;
  if (els.dlProgCard) els.dlProgCard.classList.add("is-complete");
  await new Promise((resolve) => setTimeout(resolve, 560));
  closeDownloadProgressModal();
}

function closeDownloadProgressModal() {
  if (!els.downloadProgressModal) return;
  els.downloadProgressModal.classList.add("hidden");
  if (els.dlProgCard) els.dlProgCard.classList.remove("is-complete");
  if (els.btnCancelDlProgress) els.btnCancelDlProgress.disabled = false;
  dlProgCurrentPct = 0;
  if (els.dlProgFill) els.dlProgFill.style.width = "0%";
  if (els.dlProgTrack) els.dlProgTrack.setAttribute("aria-valuenow", "0");
  if (els.dlProgPct) els.dlProgPct.textContent = "0%";
}

function cancelActiveDownload() {
  const session = activeDownloadSession;
  if (!session || session.completed || session.cancelled) return;
  session.cancelled = true;
  try {
    if (session.controller) session.controller.abort();
  } catch {
    /* ignore */
  }
  try {
    if (session.streamReader) session.streamReader.cancel().catch(() => {});
  } catch {
    /* ignore */
  }
  try {
    if (session.fileReader) session.fileReader.cancel().catch(() => {});
  } catch {
    /* ignore */
  }

  activeDownloadSession = null;
  state.downloadInFlight = false;
  closeDownloadProgressModal();
  closeDownloadModal();
  showDownloadError(null);
  setButtonLoading(els.btnConfirmDownload, false);
  if (els.btnCancelDownload) els.btnCancelDownload.disabled = false;
  if (els.btnCloseDownload) els.btnCloseDownload.disabled = false;
  syncDownloadFormatUI();
  updateButtons();
}

async function postFormWithProgressStream(url, formData, onProgress, session = null) {
  const signal = session && session.controller ? session.controller.signal : undefined;
  const res = await fetch(url, { method: "POST", body: formData, signal });
  if (session && (session.cancelled || (signal && signal.aborted))) {
    throw createExportCancelledError();
  }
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
    if (session && (session.cancelled || (signal && signal.aborted))) {
      throw createExportCancelledError();
    }
    return data;
  }

  const reader = res.body.getReader();
  if (session) session.streamReader = reader;
  const decoder = new TextDecoder("utf-8");
  let buffer = "";
  let finalResult = null;

  const processLine = (rawLine) => {
    if (session && (session.cancelled || (signal && signal.aborted))) return;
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

  try {
    while (true) {
      if (session && (session.cancelled || (signal && signal.aborted))) {
        throw createExportCancelledError();
      }
      const { value, done } = await reader.read();
      if (session && (session.cancelled || (signal && signal.aborted))) {
        throw createExportCancelledError();
      }
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let nlIdx;
      while ((nlIdx = buffer.indexOf("\n")) !== -1) {
        const chunkLine = buffer.slice(0, nlIdx);
        buffer = buffer.slice(nlIdx + 1);
        processLine(chunkLine);
      }
    }
    if (session && (session.cancelled || (signal && signal.aborted))) {
      throw createExportCancelledError();
    }
    buffer += decoder.decode();
    if (buffer.trim()) processLine(buffer);

    if (!finalResult) {
      throw new Error("Respons unduhan tidak lengkap dari server.");
    }
    return finalResult;
  } catch (err) {
    if (session && (session.cancelled || (signal && signal.aborted) || isAbortError(err))) {
      try {
        await reader.cancel();
      } catch {
        /* ignore */
      }
      throw createExportCancelledError();
    }
    throw err;
  } finally {
    if (session && session.streamReader === reader) {
      session.streamReader = null;
    }
    try {
      reader.releaseLock();
    } catch {
      /* ignore */
    }
  }
}

async function downloadFileWithProgress(url, downloadName, onProgress, session = null) {
  const signal = session && session.controller ? session.controller.signal : undefined;
  const res = await fetch(url, { signal });
  if (session && (session.cancelled || (signal && signal.aborted))) {
    throw createExportCancelledError();
  }
  if (!res.ok) {
    throw new Error(`Gagal mengunduh file (${res.status}).`);
  }

  if (!res.body || typeof res.body.getReader !== "function") {
    if (onProgress) onProgress(98, "Menyimpan file ke perangkat...");
    const blob = await res.blob();
    if (session && (session.cancelled || (signal && signal.aborted))) {
      throw createExportCancelledError();
    }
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
  if (session) session.fileReader = reader;
  const chunks = [];
  let loaded = 0;

  try {
    while (true) {
      if (session && (session.cancelled || (signal && signal.aborted))) {
        throw createExportCancelledError();
      }
      const { value, done } = await reader.read();
      if (session && (session.cancelled || (signal && signal.aborted))) {
        throw createExportCancelledError();
      }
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

    if (session && (session.cancelled || (signal && signal.aborted))) {
      throw createExportCancelledError();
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
  } catch (err) {
    if (session && (session.cancelled || (signal && signal.aborted) || isAbortError(err))) {
      try {
        await reader.cancel();
      } catch {
        /* ignore */
      }
      throw createExportCancelledError();
    }
    throw err;
  } finally {
    if (session && session.fileReader === reader) {
      session.fileReader = null;
    }
    try {
      reader.releaseLock();
    } catch {
      /* ignore */
    }
  }
}

async function waitForAllPagesSettled(session, onProgress) {
  let stableSince = null;
  while (true) {
    if (session && (session.cancelled || (session.controller && session.controller.signal.aborted))) {
      throw createExportCancelledError();
    }
    const busy = getSyncingPagesSnapshot();
    if (busy.length === 0) {
      if (stableSince === null) {
        stableSince = performance.now();
      } else if (performance.now() - stableSince >= 130) {
        return;
      }
      await new Promise((r) => setTimeout(r, 45));
      continue;
    }
    stableSince = null;
    if (typeof onProgress === "function") {
      onProgress(
        4,
        `Menunggu sinkronisasi & tata letak selesai (${busy.length} halaman tersisa)...`,
        "sync"
      );
    }
    await new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(t);
        resolve();
      };
      const t = setTimeout(finish, 180);
      liveIdleWaiters.push(finish);
    });
  }
}

async function downloadAsImage() {
  if (state.downloadInFlight) return;

  const selected = getSelectedFormats();
  if (selected.length === 0) return;

  const initiallyBusy = hasAnyPageProcessing();
  if (!initiallyBusy && getReadyPagesForExport().length === 0) return;

  showDownloadError(null);
  state.downloadInFlight = true;

  const session = {
    id: `${Date.now()}_${Math.random()}`,
    controller: new AbortController(),
    streamReader: null,
    fileReader: null,
    cancelled: false,
    completed: false,
  };
  activeDownloadSession = session;

  setButtonLoading(els.btnConfirmDownload, true, "Menyiapkan...");
  els.btnCancelDownload.disabled = true;
  els.btnCloseDownload.disabled = true;

  const fmtNames = selected.map((f) => f.toUpperCase()).join(" + ");
  const initReady = getReadyPagesForExport();
  const initMetaText = initiallyBusy
    ? `Menyinkronkan halaman · ${fmtNames}`
    : initReady.length > 1
      ? `${initReady.length} Halaman · ${fmtNames}`
      : `1 Halaman · ${fmtNames}`;
  openDownloadProgressModal(initMetaText);

  let ok = false;
  let cancelled = false;
  try {
    // Auto-wait end-to-end: pastikan seluruh antrean sync/overflow/render selesai 100% sebelum ekspor
    if (hasAnyPageProcessing()) {
      await waitForAllPagesSettled(session, updateDownloadProgress);
    }

    const readyPages = getReadyPagesForExport();
    if (readyPages.length === 0) {
      throw new Error("Belum ada halaman kertas yang siap diekspor.");
    }
    if (els.downloadProgressMeta) {
      els.downloadProgressMeta.textContent =
        readyPages.length > 1 ? `${readyPages.length} Halaman · ${fmtNames}` : `1 Halaman · ${fmtNames}`;
    }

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
        const rcSingle = getEffectiveRandCaps(p);
        const vmSingle = getEffectiveVariantMeta(p);
        const fsSingle = getEffectiveFontScale(p);
        const lfSingle = getEffectiveLineFlow(p);
        fd.append("table_border", p.tableBorder || "grid");
        fd.append("chaos", String(getEffectiveChaosForPage(p)));
        fd.append("fatigue", p.fatigueEnabled ? "true" : "false");
        fd.append("page_index", String(Math.max(0, getPageIndex(p.id))));
        fd.append("rand_caps_rate", String(rcSingle.active ? rcSingle.rateUnit : 0));
        fd.append("rand_caps_letters", rcSingle.active ? rcSingle.letters : "");
        fd.append("variant_prob", String(vmSingle.active ? vmSingle.probUnit : 0));
        fd.append("font_scale", String(fsSingle.unit));
        fd.append("line_flow", String(lfSingle.unit));
        fd.append("tipex_strokes", serializeTipexStrokes(p));
        fd.append("embed_images", serializeEmbedImagesJson());
        appendFilterParamsFromObj(fd, p.filter);
        fd.append("paper_mode", p.mode);
        fd.append("crop_paper", p.cropMode === "original" ? "false" : "true");
        fd.append("start_line", String(clampStartLine(p.startLine, p)));
        fd.append("formats", selected.join(","));
        fd.append("seed", getEffectiveSeedForPage(p));
        fd.append("watermark", wmEnabled ? "true" : "false");
        if (p.flowFromPrev && Number(p.contIndent || 0) > 0) {
          fd.append("cont_indent", String(p.contIndent));
        }
        return fd;
      };

      let data;
      try {
        data = await postFormWithProgressStream(
          "/api/render-stream",
          buildSingleForm(false),
          updateDownloadProgress,
          session
        );
      } catch (err) {
        if (session.cancelled || isAbortError(err)) throw createExportCancelledError();
        if (err && err.status === 404 && p.paperId && p.file) {
          updateDownloadProgress(5, "Mengunggah ulang kertas...", "init");
          data = await postFormWithProgressStream(
            "/api/render-stream",
            buildSingleForm(true),
            updateDownloadProgress,
            session
          );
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
            chaos: getEffectiveChaosForPage(p),
            fatigue: Boolean(p.fatigueEnabled),
            page_index: Math.max(0, getPageIndex(p.id)),
            rand_caps_rate: getEffectiveRandCaps(p).active ? getEffectiveRandCaps(p).rateUnit : 0,
            rand_caps_letters: getEffectiveRandCaps(p).active ? getEffectiveRandCaps(p).letters : "",
            variant_prob: getEffectiveVariantMeta(p).active ? getEffectiveVariantMeta(p).probUnit : 0,
            font_scale: getEffectiveFontScale(p).unit,
            line_flow: getEffectiveLineFlow(p).unit,
            tipex_strokes: Array.isArray(p.tipexStrokes) ? p.tipexStrokes : [],
            embed_images: getEmbedImagesPayloadList(),
            paper_mode: p.mode,
            crop_paper: p.cropMode !== "original",
            start_line: clampStartLine(p.startLine, p),
            seed: getEffectiveSeedForPage(p),
            cont_indent: p.flowFromPrev && Number(p.contIndent || 0) > 0 ? p.contIndent : 0,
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
        data = await postFormWithProgressStream(
          "/api/render-batch-stream",
          buildBatchForm(false),
          updateDownloadProgress,
          session
        );
      } catch (err) {
        if (session.cancelled || isAbortError(err)) throw createExportCancelledError();
        if (err && err.status === 404 && readyPages.some((p) => p.file)) {
          updateDownloadProgress(5, "Mengunggah ulang kertas halaman...", "init");
          data = await postFormWithProgressStream(
            "/api/render-batch-stream",
            buildBatchForm(true),
            updateDownloadProgress,
            session
          );
        } else {
          throw err;
        }
      }

      url = data.download_url;
      downloadName = data.filename || `handwriting.${data.ext || "pdf"}`;
    }

    if (session.cancelled || session.controller.signal.aborted) {
      throw createExportCancelledError();
    }
    if (!url) throw new Error("File unduhan tidak tersedia dari server.");

    updateDownloadProgress(91, "Mengunduh file ke perangkat...", "download");
    await downloadFileWithProgress(
      url,
      downloadName,
      (pct, msg) => {
        updateDownloadProgress(pct, msg, "download");
      },
      session
    );

    if (session.cancelled || session.controller.signal.aborted) {
      throw createExportCancelledError();
    }
    session.completed = true;
    await finishDownloadProgressModal("File berhasil disiapkan & diunduh!");
    ok = true;
  } catch (err) {
    if (session.cancelled || isAbortError(err)) {
      cancelled = true;
    } else {
      closeDownloadProgressModal();
      els.downloadModal.classList.remove("hidden");
      showDownloadError(err.message);
    }
  } finally {
    if (activeDownloadSession === session) {
      activeDownloadSession = null;
      state.downloadInFlight = false;
      closeDownloadProgressModal();
      setButtonLoading(els.btnConfirmDownload, false);
      els.btnCancelDownload.disabled = false;
      els.btnCloseDownload.disabled = false;
      syncDownloadFormatUI();
      updateButtons();
      if (ok || cancelled) closeDownloadModal();
    }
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
        if (p.paperId && (p.text.trim() || hasCustomFilterActive(p.filter) || (Array.isArray(p.tipexStrokes) && p.tipexStrokes.length > 0))) {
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

let heroDragDepth = 0;

function resetHeroDragState() {
  heroDragDepth = 0;
  if (els.heroDropzone) {
    els.heroDropzone.classList.remove("is-dragover");
  }
}

if (els.heroDropzone) {
  els.heroDropzone.addEventListener("click", () => {
    if (isPaperLockedForPage(getActivePage()) || isUploadProcessLoaderVisible()) return;
    els.fileInput.click();
  });

  els.heroDropzone.addEventListener("dragenter", (e) => {
    e.preventDefault();
    if (isPaperLockedForPage(getActivePage()) || isUploadProcessLoaderVisible()) return;
    heroDragDepth += 1;
    els.heroDropzone.classList.add("is-dragover");
  });

  els.heroDropzone.addEventListener("dragover", (e) => {
    e.preventDefault();
    if (isPaperLockedForPage(getActivePage()) || isUploadProcessLoaderVisible()) return;
    if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    els.heroDropzone.classList.add("is-dragover");
  });

  els.heroDropzone.addEventListener("dragleave", () => {
    heroDragDepth = Math.max(0, heroDragDepth - 1);
    if (heroDragDepth === 0) {
      els.heroDropzone.classList.remove("is-dragover");
    }
  });

  els.heroDropzone.addEventListener("drop", (e) => {
    e.preventDefault();
    resetHeroDragState();
    if (isPaperLockedForPage(getActivePage()) || isUploadProcessLoaderVisible()) return;
    const dropped = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    setFile(dropped);
  });

  window.addEventListener("dragend", resetHeroDragState);
  window.addEventListener("blur", resetHeroDragState);
}

els.dropzone.addEventListener("click", (e) => {
  if (e.target.closest("#paper-sync-control")) return;
  if (isPaperLockedForPage(getActivePage())) return;
  els.fileInput.click();
});
els.dropzone.addEventListener("keydown", (e) => {
  if (e.key !== "Enter" && e.key !== " ") return;
  if (e.target.closest("#paper-sync-control")) return;
  e.preventDefault();
  if (isPaperLockedForPage(getActivePage())) return;
  els.fileInput.click();
});
els.fileInput.addEventListener("change", (e) => setFile(e.target.files[0]));

if (els.paperSyncControl) {
  els.paperSyncControl.addEventListener("click", (e) => {
    e.stopPropagation();
    handleTriSyncClick("paper");
  });
}
if (els.styleSyncControl) {
  els.styleSyncControl.addEventListener("click", (e) => {
    e.stopPropagation();
    handleTriSyncClick("style");
  });
}

els.dropzone.addEventListener("dragover", (e) => {
  e.preventDefault();
  if (isPaperLockedForPage(getActivePage())) return;
  els.dropzone.classList.add("dragover");
});
els.dropzone.addEventListener("dragleave", () => {
  els.dropzone.classList.remove("dragover");
});
els.dropzone.addEventListener("drop", (e) => {
  e.preventDefault();
  els.dropzone.classList.remove("dragover");
  if (isPaperLockedForPage(getActivePage())) return;
  setFile(e.dataTransfer.files[0]);
});

els.modeGroup.addEventListener("click", (e) => {
  const btn = e.target.closest(".pill");
  if (!btn) return;
  const page = getActivePage();
  if (isPaperLockedForPage(page)) return;
  page.mode = btn.dataset.mode;
  page.startLine = clampStartLine(page.mode === "blank" ? 1 : 2, page);
  page._paperFromSync = false;

  els.modeGroup.querySelectorAll(".pill").forEach((p) => {
    p.classList.toggle("active", p.dataset.mode === page.mode);
  });
  els.startLineInput.value = String(page.startLine);
  syncStartLineControls();
  onPagePropertyEdited("paper", page, 0, Boolean(page.file));
  if (page.file) detectPaperForPage(page.id, true, btn);
});

if (els.cropGroup) {
  els.cropGroup.addEventListener("click", (e) => {
    const btn = e.target.closest(".pill");
    if (!btn) return;
    const page = getActivePage();
    if (isPaperLockedForPage(page)) return;
    const nextCrop = btn.dataset.crop === "original" ? "original" : "auto";
    if (page.cropMode === nextCrop) return;
    page.cropMode = nextCrop;
    page._paperFromSync = false;
    els.cropGroup.querySelectorAll(".pill").forEach((p) => {
      p.classList.toggle("active", p.dataset.crop === nextCrop);
    });
    onPagePropertyEdited("paper", page, 0, Boolean(page.file));
    if (page.file) detectPaperForPage(page.id, true, btn);
  });
}

function applyValidatedStartLine(nextVal, triggerDetect = true) {
  const page = getActivePage();
  if (triggerDetect && isPaperLockedForPage(page)) return;
  const maxL = getMaxStartLineForPage(page);
  const parsed = parseInt(String(nextVal), 10);

  if (Number.isFinite(parsed) && page.totalLines && parsed > page.totalLines) {
    flashStartLineLimit(`Maksimal ${page.totalLines} baris terdeteksi pada kertas ini.`);
  } else if (Number.isFinite(parsed) && parsed < 1) {
    flashStartLineLimit("Baris mulai minimal baris ke-1.");
  }

  const clamped = Math.max(1, Math.min(Number.isFinite(parsed) ? parsed : 1, maxL));
  page.startLine = clamped;
  page._paperFromSync = false;
  els.startLineInput.value = String(clamped);
  syncStartLineControls();
  onPagePropertyEdited("paper", page, 0);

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
  if (isPaperLockedForPage(page)) return;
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
    if (isPaperLockedForPage(getActivePage())) return;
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
    if (isPaperLockedForPage(page)) return;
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
  if (isStyleLockedForPage(page)) return;
  page.inkWeight = btn.dataset.weight;
  els.weightGroup.querySelectorAll(".pill").forEach((p) => {
    p.classList.toggle("active", p.dataset.weight === page.inkWeight);
  });
  onPagePropertyEdited("style", page, 0);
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

function initStructuredRichEditor(el, source) {
  if (!el || el._hwRichReady) return;
  el._hwRichReady = true;

  let cachedVal = "";
  let lastSelStart = 0;
  let lastSelEnd = 0;
  let isComposing = false;
  let internalSyncing = false;

  const extractLineTextWithoutTags = (lineEl) => {
    let txt = "";
    const walk = (n) => {
      if (!n) return;
      if (n.nodeType === Node.TEXT_NODE) {
        txt += n.nodeValue || "";
        return;
      }
      if (n.nodeType !== Node.ELEMENT_NODE) return;
      if (n.classList && n.classList.contains("hw-indent-tag")) return;
      if (n.tagName === "BR") return;
      Array.from(n.childNodes).forEach(walk);
    };
    Array.from(lineEl.childNodes).forEach(walk);
    return txt;
  };

  const serializeDom = () => {
    const out = [];
    const children = Array.from(el.childNodes);
    if (children.length === 0) return "";

    children.forEach((node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        const parts = String(node.nodeValue || "").split("\n");
        out.push(...parts);
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      if (node.tagName === "BR") {
        out.push("");
        return;
      }
      const isRight = node.dataset && node.dataset.align === "right";
      const tagChild = Array.from(node.children || []).find(
        (c) => c.classList && c.classList.contains("hw-indent-tag")
      );
      const lvl = !isRight && tagChild
        ? Math.min(MAX_INDENT_LEVEL, Math.max(0, parseInt(tagChild.dataset.level || "0", 10) || 0))
        : 0;
      const prefix = isRight ? ALIGN_RIGHT_PREFIX : lvl > 0 ? `[indent ${lvl}] ` : "";
      const body = extractLineTextWithoutTags(node).replace(/\r\n?/g, "\n");
      if (body.includes("\n")) {
        const subLines = body.split("\n");
        subLines.forEach((sl, idx) => {
          out.push((idx === 0 ? prefix : "") + sl);
        });
      } else {
        out.push(prefix + body);
      }
    });

    return out.join("\n");
  };

  const buildLineEl = (rawLine) => {
    const div = document.createElement("div");
    div.className = "hw-ed-line";
    const line = String(rawLine || "");
    const mRight = line.match(ALIGN_RIGHT_TAG_JS_RE);
    if (mRight) {
      let rest = line.slice(mRight[0].length);
      const mSubInd = rest.match(INDENT_TAG_JS_RE);
      if (mSubInd) rest = rest.slice(mSubInd[0].length);
      div.dataset.align = "right";
      div.dataset.indent = "0";
      if (rest.length > 0) {
        div.appendChild(document.createTextNode(rest));
      } else {
        div.appendChild(document.createElement("br"));
      }
      return div;
    }
    const mTag = line.match(INDENT_TAG_JS_RE);
    if (mTag) {
      const lvl = Math.min(MAX_INDENT_LEVEL, Math.max(0, parseInt(mTag[1], 10) || 0));
      const rest = line.slice(mTag[0].length);
      if (lvl > 0) {
        div.dataset.align = "left";
        div.dataset.indent = String(lvl);
        const chip = document.createElement("span");
        chip.className = "hw-indent-tag";
        chip.contentEditable = "false";
        chip.dataset.level = String(lvl);
        chip.textContent = `[indent ${lvl}]`;
        div.appendChild(chip);
        if (rest.length > 0) {
          div.appendChild(document.createTextNode(rest));
        } else {
          div.appendChild(document.createElement("br"));
        }
        return div;
      }
    }
    div.dataset.align = "left";
    div.dataset.indent = "0";
    if (line.length > 0) {
      div.appendChild(document.createTextNode(line));
    } else {
      div.appendChild(document.createElement("br"));
    }
    return div;
  };

  const renderLinesToDom = (val) => {
    const norm = String(val || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    cachedVal = norm;
    el.dataset.empty = norm.length === 0 ? "true" : "false";
    const frag = document.createDocumentFragment();
    const lines = norm.split("\n");
    for (let i = 0; i < lines.length; i++) {
      frag.appendChild(buildLineEl(lines[i]));
    }
    internalSyncing = true;
    el.replaceChildren(frag);
    internalSyncing = false;
  };

  const isDomClean = () => {
    const kids = Array.from(el.childNodes);
    if (kids.length === 0) return false;
    for (const node of kids) {
      if (node.nodeType !== Node.ELEMENT_NODE || !node.classList.contains("hw-ed-line")) {
        return false;
      }
      const isRight = node.dataset.align === "right";
      const lvlAttr = parseInt(node.dataset.indent || "0", 10) || 0;
      const tagChild = Array.from(node.children || []).find(
        (c) => c.classList && c.classList.contains("hw-indent-tag")
      );
      if (isRight && (tagChild || lvlAttr > 0)) return false;
      if (!isRight && lvlAttr > 0 && !tagChild) return false;
      if (!isRight && lvlAttr === 0 && tagChild) return false;
      const bodyNodes = Array.from(node.childNodes).filter((c) => c !== tagChild);
      for (const bn of bodyNodes) {
        if (bn.nodeType === Node.ELEMENT_NODE && bn.tagName !== "BR") return false;
      }
      const bodyTxt = extractLineTextWithoutTags(node);
      if (/^[ \t]*\[(?:indent[ \t]+\d+|right)\][ \t]+/i.test(bodyTxt)) return false;
    }
    return true;
  };

  const collectDomLineInfos = () => {
    const infos = [];
    let offset = 0;
    const kids = Array.from(el.children);
    kids.forEach((lineEl, idx) => {
      const isRight = lineEl.dataset.align === "right";
      const tagEl =
        Array.from(lineEl.children || []).find(
          (c) => c.classList && c.classList.contains("hw-indent-tag")
        ) || null;
      const lvl = !isRight && tagEl
        ? Math.min(MAX_INDENT_LEVEL, Math.max(0, parseInt(tagEl.dataset.level || "0", 10) || 0))
        : 0;
      const prefixLen = isRight ? ALIGN_RIGHT_PREFIX.length : lvl > 0 ? `[indent ${lvl}] `.length : 0;
      const bodyNodes = [];
      const collectText = (n) => {
        if (!n) return;
        if (n.nodeType === Node.TEXT_NODE) {
          bodyNodes.push(n);
          return;
        }
        if (n.nodeType === Node.ELEMENT_NODE && n !== tagEl && n.tagName !== "BR") {
          Array.from(n.childNodes).forEach(collectText);
        }
      };
      Array.from(lineEl.childNodes).forEach(collectText);
      const bodyLen = bodyNodes.reduce((acc, t) => acc + t.nodeValue.length, 0);
      const lineStart = offset;
      const bodyStart = lineStart + prefixLen;
      const lineEnd = bodyStart + bodyLen;
      infos.push({ idx, lineEl, tagEl, prefixLen, lineStart, bodyStart, lineEnd, bodyNodes, bodyLen });
      offset = lineEnd + 1;
    });
    return infos;
  };

  const domPointToLogical = (container, domOffset, infos, clampToBodyIfInsideTag) => {
    if (!infos.length) return 0;
    if (container === el) {
      if (domOffset >= infos.length) return infos[infos.length - 1].lineEnd;
      const targetInfo = infos[Math.max(0, domOffset)];
      return clampToBodyIfInsideTag ? targetInfo.bodyStart : targetInfo.lineStart;
    }

    const lineEl =
      container.nodeType === Node.ELEMENT_NODE && container.classList.contains("hw-ed-line")
        ? container
        : container.parentElement?.closest?.(".hw-ed-line");
    if (!lineEl) {
      const endInfo = infos[infos.length - 1];
      return endInfo ? endInfo.lineEnd : 0;
    }
    const info = infos.find((it) => it.lineEl === lineEl);
    if (!info) return 0;

    if (info.tagEl && (container === info.tagEl || info.tagEl.contains(container))) {
      return clampToBodyIfInsideTag ? info.bodyStart : info.lineStart;
    }

    if (container === info.lineEl) {
      const kids = Array.from(info.lineEl.childNodes);
      const tagIdx = info.tagEl ? kids.indexOf(info.tagEl) : -1;
      if (tagIdx !== -1 && domOffset <= tagIdx) {
        return clampToBodyIfInsideTag ? info.bodyStart : info.lineStart;
      }
      let bodySum = 0;
      for (let i = 0; i < Math.min(domOffset, kids.length); i++) {
        const ch = kids[i];
        if (ch === info.tagEl) continue;
        if (ch.nodeType === Node.TEXT_NODE) bodySum += ch.nodeValue.length;
        else if (ch.nodeType === Node.ELEMENT_NODE && ch.tagName !== "BR") {
          bodySum += (ch.textContent || "").length;
        }
      }
      return info.bodyStart + bodySum;
    }

    let beforeLen = 0;
    for (const tn of info.bodyNodes) {
      if (tn === container) {
        return info.bodyStart + beforeLen + Math.min(domOffset, tn.nodeValue.length);
      }
      beforeLen += tn.nodeValue.length;
    }
    return info.bodyStart + Math.min(beforeLen, info.bodyLen);
  };

  const logicalToDomPoint = (logicalPos, infos) => {
    if (!infos.length) return { node: el, offset: 0 };
    const totalLen = infos[infos.length - 1].lineEnd;
    const target = Math.max(0, Math.min(totalLen, logicalPos));
    let info = infos[infos.length - 1];
    for (let i = 0; i < infos.length; i++) {
      if (target <= infos[i].lineEnd) {
        info = infos[i];
        break;
      }
    }
    if (target <= info.bodyStart) {
      if (info.bodyNodes.length > 0) return { node: info.bodyNodes[0], offset: 0 };
      if (info.tagEl) return { node: info.lineEl, offset: 1 };
      return { node: info.lineEl, offset: 0 };
    }
    let rem = target - info.bodyStart;
    for (const tn of info.bodyNodes) {
      const len = tn.nodeValue.length;
      if (rem <= len) return { node: tn, offset: rem };
      rem -= len;
    }
    const lastTn = info.bodyNodes[info.bodyNodes.length - 1];
    if (lastTn) return { node: lastTn, offset: lastTn.nodeValue.length };
    return { node: info.lineEl, offset: info.tagEl ? 1 : 0 };
  };

  const syncCachedSelection = () => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    if (!el.contains(range.startContainer) || !el.contains(range.endContainer)) return;
    if (!isDomClean()) {
      const maxLen = serializeDom().length;
      const s = computeDirtySelectionOffset(range.startContainer, range.startOffset, maxLen);
      const e = range.collapsed
        ? s
        : computeDirtySelectionOffset(range.endContainer, range.endOffset, maxLen);
      lastSelStart = Math.min(s, e);
      lastSelEnd = Math.max(s, e);
      return;
    }
    const infos = collectDomLineInfos();
    const isColl = range.collapsed;
    const s = domPointToLogical(range.startContainer, range.startOffset, infos, isColl);
    const e = isColl ? s : domPointToLogical(range.endContainer, range.endOffset, infos, false);
    lastSelStart = Math.min(s, e);
    lastSelEnd = Math.max(s, e);
  };

  const ensureCaretVisible = (range) => {
    try {
      const elRect = el.getBoundingClientRect();
      if (!elRect || elRect.height <= 0) return;
      let caretRect = range.getBoundingClientRect();
      if (!caretRect || (caretRect.top === 0 && caretRect.bottom === 0)) {
        const lineEl =
          range.startContainer.nodeType === Node.ELEMENT_NODE
            ? range.startContainer.closest?.(".hw-ed-line") || range.startContainer
            : range.startContainer.parentElement?.closest?.(".hw-ed-line");
        if (lineEl) caretRect = lineEl.getBoundingClientRect();
      }
      if (!caretRect || caretRect.height === 0) return;
      if (caretRect.bottom > elRect.bottom - 10) {
        el.scrollTop += caretRect.bottom - (elRect.bottom - 14);
      } else if (caretRect.top < elRect.top + 10) {
        el.scrollTop -= (elRect.top + 14) - caretRect.top;
      }
    } catch {
      /* ignore */
    }
  };

  const setDomSelection = (startPos, endPos) => {
    const clampedS = Math.max(0, Math.min(cachedVal.length, startPos));
    const clampedE = Math.max(clampedS, Math.min(cachedVal.length, endPos ?? clampedS));
    lastSelStart = clampedS;
    lastSelEnd = clampedE;
    if (document.activeElement !== el) return;
    const sel = window.getSelection();
    if (!sel) return;
    const infos = collectDomLineInfos();
    const pS = logicalToDomPoint(clampedS, infos);
    const pE = clampedS === clampedE ? pS : logicalToDomPoint(clampedE, infos);
    const range = document.createRange();
    range.setStart(pS.node, pS.offset);
    range.setEnd(pE.node, pE.offset);
    internalSyncing = true;
    sel.removeAllRanges();
    sel.addRange(range);
    internalSyncing = false;
    ensureCaretVisible(range);
  };

  Object.defineProperty(el, "value", {
    configurable: true,
    get() {
      if (!isDomClean()) {
        cachedVal = serializeDom();
      } else {
        cachedVal = serializeDom();
      }
      return cachedVal;
    },
    set(nextVal) {
      const str = String(nextVal ?? "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
      if (str === cachedVal && isDomClean()) {
        el.dataset.empty = str.length === 0 ? "true" : "false";
        return;
      }
      renderLinesToDom(str);
      lastSelStart = Math.min(lastSelStart, str.length);
      lastSelEnd = Math.min(lastSelEnd, str.length);
    },
  });

  Object.defineProperty(el, "selectionStart", {
    configurable: true,
    get() {
      syncCachedSelection();
      return lastSelStart;
    },
    set(v) {
      setDomSelection(Number(v) || 0, lastSelEnd);
    },
  });

  Object.defineProperty(el, "selectionEnd", {
    configurable: true,
    get() {
      syncCachedSelection();
      return lastSelEnd;
    },
    set(v) {
      setDomSelection(lastSelStart, Number(v) || 0);
    },
  });

  el.setSelectionRange = (start, end) => {
    setDomSelection(Number(start) || 0, end !== undefined ? Number(end) : Number(start) || 0);
  };

  el.addEventListener("compositionstart", () => {
    isComposing = true;
  });
  el.addEventListener("compositionend", () => {
    isComposing = false;
    const val = serializeDom();
    cachedVal = val;
    el.dataset.empty = val.length === 0 ? "true" : "false";
    if (!isDomClean()) {
      syncCachedSelection();
      renderLinesToDom(val);
      setDomSelection(lastSelStart, lastSelEnd);
    }
    syncAllTouchIndentBars();
  });

  const computeDirtySelectionOffset = (container, domOffset, maxLen) => {
    const range = document.createRange();
    try {
      range.setStart(el, 0);
      range.setEnd(container, domOffset);
    } catch {
      return maxLen;
    }
    const frag = range.cloneContents();
    let acc = 0;
    Array.from(frag.childNodes).forEach((n, idx) => {
      if (n.nodeType === Node.TEXT_NODE) {
        acc += (n.nodeValue || "").length;
      } else if (n.nodeType === Node.ELEMENT_NODE) {
        if (idx > 0) acc += 1;
        if (n.tagName !== "BR") {
          const tagChild = n.classList?.contains("hw-indent-tag")
            ? n
            : n.querySelector?.(".hw-indent-tag");
          if (tagChild) {
            const lvl = Math.min(MAX_INDENT_LEVEL, Math.max(0, parseInt(tagChild.dataset.level || "0", 10) || 0));
            if (lvl > 0) acc += `[indent ${lvl}] `.length;
          }
          acc += extractLineTextWithoutTags(n).length;
        }
      }
    });
    return Math.min(maxLen, acc);
  };

  // Normalisasi DOM kotor akibat pengetikan manual `[indent N] `, `.fill()` eksternal, atau hapus karakter
  el.addEventListener("input", () => {
    if (internalSyncing || isComposing) return;
    const cleanBefore = isDomClean();
    const sel = window.getSelection();
    let caretAfter = lastSelStart;
    if (cleanBefore && sel && sel.rangeCount > 0 && el.contains(sel.anchorNode)) {
      const infos = collectDomLineInfos();
      caretAfter = domPointToLogical(sel.anchorNode, sel.anchorOffset, infos, true);
    }
    const val = serializeDom();
    if (!cleanBefore) {
      caretAfter =
        sel && sel.rangeCount > 0 && el.contains(sel.anchorNode)
          ? computeDirtySelectionOffset(sel.anchorNode, sel.anchorOffset, val.length)
          : val.length;
      renderLinesToDom(val);
      setDomSelection(caretAfter, caretAfter);
    } else {
      Array.from(el.children).forEach((lineEl) => {
        if (!extractLineTextWithoutTags(lineEl).length && !lineEl.querySelector("br")) {
          lineEl.appendChild(document.createElement("br"));
        }
      });
      cachedVal = val;
      el.dataset.empty = val.length === 0 ? "true" : "false";
      lastSelStart = caretAfter;
      lastSelEnd = caretAfter;
    }
  }, true);

  el.addEventListener("copy", (e) => {
    const s = el.selectionStart;
    const end = el.selectionEnd;
    if (s === end) return;
    const selected = el.value.slice(s, end);
    if (e.clipboardData) {
      e.preventDefault();
      e.clipboardData.setData("text/plain", selected);
    }
  });

  el.addEventListener("cut", (e) => {
    const s = el.selectionStart;
    const end = el.selectionEnd;
    if (s === end) return;
    const cur = el.value;
    const selected = cur.slice(s, end);
    if (e.clipboardData) {
      e.preventDefault();
      e.clipboardData.setData("text/plain", selected);
      const nextVal = cur.slice(0, s) + cur.slice(end);
      el.value = nextVal;
      el.setSelectionRange(s, s);
      if (source === "popup") resetClearConfirm();
      handleTextChange(nextVal, source);
    }
  });

  document.addEventListener("selectionchange", () => {
    if (internalSyncing || isComposing || document.activeElement !== el) return;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    if (!el.contains(range.startContainer) || !el.contains(range.endContainer)) return;
    if (!isDomClean()) return;
    const infos = collectDomLineInfos();
    if (range.collapsed) {
      const rawPos = domPointToLogical(range.startContainer, range.startOffset, infos, false);
      const clampedPos = domPointToLogical(range.startContainer, range.startOffset, infos, true);
      if (clampedPos !== rawPos) {
        setDomSelection(clampedPos, clampedPos);
      } else {
        lastSelStart = clampedPos;
        lastSelEnd = clampedPos;
      }
    } else {
      syncCachedSelection();
    }
    syncAllTouchIndentBars();
  });

  renderLinesToDom("");
}

const SPACES_PER_LEVEL = 2;
const MAX_INDENT_LEVEL = 5;
const INDENT_TAG_JS_RE = /^[ \t]*\[indent[ \t]+(\d+)\][ \t]*/i;
const ALIGN_RIGHT_TAG_JS_RE = /^[ \t]*\[right\][ \t]*/i;
const ALIGN_RIGHT_PREFIX = "[right] ";
const INDENT_LIST_MARKER_JS_RE =
  /^(?:\d{1,2}(?:\.\d{1,2})+[.)]|\d{1,3}[.)]|\((?:\d{1,3}|(?=[ivxIVX])(?:x{0,3}(?:ix|iv|v?i{0,3})|X{0,3}(?:IX|IV|V?I{0,3}))|[a-zA-Z])\)|(?=[ivx])(?:x{0,3}(?:ix|iv|v?i{0,3}))[.)]|(?=[IVX])(?:X{0,3}(?:IX|IV|V?I{0,3}))[.)]|[a-zA-Z][.)]|(?:->|=>|[-–—•◦▪▫*+→➤]))[ ]+\S/;

function parseLineIndentPrefix(lineText) {
  const line = String(lineText || "");
  const mRight = line.match(ALIGN_RIGHT_TAG_JS_RE);
  if (mRight) {
    let rawLen = mRight[0].length;
    let rest = line.slice(rawLen);
    const mSub = rest.match(INDENT_TAG_JS_RE);
    if (mSub) {
      rawLen += mSub[0].length;
      rest = line.slice(rawLen);
    }
    return {
      rawPrefixLen: rawLen,
      level: 0,
      align: "right",
      rest,
      hasPrefix: true,
    };
  }
  const mTag = line.match(INDENT_TAG_JS_RE);
  if (mTag) {
    const lvl = Math.min(MAX_INDENT_LEVEL, Math.max(0, parseInt(mTag[1], 10) || 0));
    return {
      rawPrefixLen: mTag[0].length,
      level: lvl,
      align: "left",
      rest: line.slice(mTag[0].length),
      hasPrefix: true,
    };
  }
  const mLead = line.match(/^([ \t]*)/);
  const rawLead = mLead ? mLead[1] : "";
  const normLen = rawLead.replace(/\t/g, "  ").length;
  const lvl = Math.min(MAX_INDENT_LEVEL, Math.floor(normLen / SPACES_PER_LEVEL));
  return {
    rawPrefixLen: rawLead.length,
    level: lvl,
    align: "left",
    rest: line.slice(rawLead.length),
    hasPrefix: rawLead.length > 0,
  };
}

function formatIndentPrefix(level) {
  const clamped = Math.min(MAX_INDENT_LEVEL, Math.max(0, Math.round(level)));
  return clamped > 0 ? `[indent ${clamped}] ` : "";
}

function getActiveLineLayoutInfo(textareaEl) {
  if (!textareaEl) return { level: 0, align: "left" };
  const val = String(textareaEl.value || "");
  const pos = Number.isInteger(textareaEl.selectionStart) ? textareaEl.selectionStart : 0;
  const lineStart = pos > 0 ? val.lastIndexOf("\n", pos - 1) + 1 : 0;
  const rawNl = val.indexOf("\n", lineStart);
  const lineEnd = rawNl === -1 ? val.length : rawNl;
  const info = parseLineIndentPrefix(val.slice(lineStart, lineEnd));
  return { level: info.level, align: info.align || "left" };
}

function getActiveLineIndentLevel(textareaEl) {
  return getActiveLineLayoutInfo(textareaEl).level;
}

function syncAlignBarFor(barEl, textareaEl, isPopup = false) {
  if (!barEl) return;
  const { align } = getActiveLineLayoutInfo(textareaEl);
  const isRight = align === "right";
  const leftBtn = barEl.querySelector('[data-align-action="left"]');
  const rightBtn = barEl.querySelector('[data-align-action="right"]');
  if (leftBtn) {
    leftBtn.classList.toggle("active", !isRight);
    leftBtn.setAttribute("aria-pressed", !isRight ? "true" : "false");
  }
  if (rightBtn) {
    rightBtn.classList.toggle("active", isRight);
    rightBtn.setAttribute("aria-pressed", isRight ? "true" : "false");
  }
  const statusEl = barEl.querySelector("[data-align-status]");
  if (statusEl) {
    statusEl.classList.toggle("is-right-active", isRight);
    statusEl.textContent = isRight
      ? isPopup
        ? "Rata Kanan aktif"
        : "Kanan aktif"
      : isPopup
        ? "Pilih baris/paragraf · Alt+R"
        : "Alt+R";
  }
}

function syncTouchIndentBarFor(barEl, textareaEl) {
  if (!barEl) return;
  const lvl = getActiveLineIndentLevel(textareaEl);
  const tag = barEl.querySelector("[data-indent-level-tag]");
  if (tag) {
    tag.textContent = `Lv ${lvl}`;
    tag.classList.toggle("is-indented", lvl > 0);
  }
  const outBtn = barEl.querySelector('[data-indent-action="outdent"]');
  const resetBtn = barEl.querySelector('[data-indent-action="reset"]');
  const inBtn = barEl.querySelector('[data-indent-action="indent"]');
  if (outBtn) outBtn.disabled = lvl <= 0;
  if (resetBtn) resetBtn.disabled = lvl <= 0;
  if (inBtn) inBtn.disabled = lvl >= MAX_INDENT_LEVEL;
}

function syncAllTouchIndentBars() {
  syncTouchIndentBarFor(document.getElementById("indent-touch-bar-inline"), els.textInput);
  syncTouchIndentBarFor(document.getElementById("indent-touch-bar-popup"), els.textEditorTextarea);
  syncAlignBarFor(document.getElementById("editor-align-bar-popup"), els.textEditorTextarea, true);
}

function applyTextareaAlignAction(textareaEl, source, targetAlign, toggleIfSame = false) {
  if (!textareaEl) return;
  const val = String(textareaEl.value || "");
  const origStart = Number.isInteger(textareaEl.selectionStart) ? textareaEl.selectionStart : val.length;
  const origEnd = Number.isInteger(textareaEl.selectionEnd) ? textareaEl.selectionEnd : origStart;

  const blockStart = origStart > 0 ? val.lastIndexOf("\n", origStart - 1) + 1 : 0;
  const effEnd = origEnd > origStart && val[origEnd - 1] === "\n" ? origEnd - 1 : origEnd;
  const nextNl = val.indexOf("\n", effEnd);
  const blockEnd = nextNl === -1 ? val.length : nextNl;

  const blockText = val.slice(blockStart, blockEnd);
  const lines = blockText.split("\n");
  const infos = lines.map((ln) => parseLineIndentPrefix(ln));

  let resolvedAlign = targetAlign === "right" ? "right" : "left";
  if (toggleIfSame && resolvedAlign === "right" && infos.every((it) => it.align === "right")) {
    resolvedAlign = "left";
  }

  let curLineStart = blockStart;
  let deltaBeforeStart = 0;
  let totalDelta = 0;
  const newLines = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const info = infos[i];
    const nextPrefix = resolvedAlign === "right" ? ALIGN_RIGHT_PREFIX : "";
    const lineDelta = nextPrefix.length - info.rawPrefixLen;
    if (curLineStart <= origStart) {
      const prefixEnd = curLineStart + info.rawPrefixLen;
      if (origStart <= prefixEnd) {
        deltaBeforeStart += (curLineStart + nextPrefix.length) - origStart;
      } else {
        deltaBeforeStart += lineDelta;
      }
    }
    totalDelta += lineDelta;
    newLines.push(nextPrefix + info.rest);
    curLineStart += line.length + 1;
  }

  const replaced = newLines.join("\n");
  const nextVal = val.slice(0, blockStart) + replaced + val.slice(blockEnd);
  const nextStart = Math.max(blockStart, Math.min(nextVal.length, origStart + deltaBeforeStart));
  const nextEnd = Math.max(nextStart, Math.min(nextVal.length, origEnd + totalDelta));

  if (document.activeElement !== textareaEl) {
    try {
      textareaEl.focus({ preventScroll: true });
    } catch {
      textareaEl.focus();
    }
  }
  textareaEl.value = nextVal;
  try {
    textareaEl.setSelectionRange(nextStart, nextEnd);
  } catch {
    /* ignore */
  }
  if (source === "popup") resetClearConfirm();
  handleTextChange(nextVal, source);
  syncAllTouchIndentBars();
}

function applyTextareaIndentAction(textareaEl, source, action) {
  if (!textareaEl) return;
  const val = String(textareaEl.value || "");
  const origStart = Number.isInteger(textareaEl.selectionStart) ? textareaEl.selectionStart : val.length;
  const origEnd = Number.isInteger(textareaEl.selectionEnd) ? textareaEl.selectionEnd : origStart;

  const blockStart = origStart > 0 ? val.lastIndexOf("\n", origStart - 1) + 1 : 0;
  const effEnd = origEnd > origStart && val[origEnd - 1] === "\n" ? origEnd - 1 : origEnd;
  const nextNl = val.indexOf("\n", effEnd);
  const blockEnd = nextNl === -1 ? val.length : nextNl;

  const blockText = val.slice(blockStart, blockEnd);
  const lines = blockText.split("\n");
  let curLineStart = blockStart;
  let deltaBeforeStart = 0;
  let totalDelta = 0;
  const newLines = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const info = parseLineIndentPrefix(line);
    let nextLevel = info.level;

    if (action === "indent") {
      nextLevel = Math.min(MAX_INDENT_LEVEL, info.level + 1);
    } else if (action === "outdent") {
      nextLevel = Math.max(0, info.level - 1);
    } else if (action === "reset") {
      nextLevel = 0;
    }

    const nextPrefix = formatIndentPrefix(nextLevel);
    const lineDelta = nextPrefix.length - info.rawPrefixLen;
    if (curLineStart <= origStart) {
      const prefixEnd = curLineStart + info.rawPrefixLen;
      if (origStart <= prefixEnd) {
        deltaBeforeStart += (curLineStart + nextPrefix.length) - origStart;
      } else {
        deltaBeforeStart += lineDelta;
      }
    }
    totalDelta += lineDelta;
    newLines.push(nextPrefix + info.rest);
    curLineStart += line.length + 1;
  }

  const replaced = newLines.join("\n");
  const nextVal = val.slice(0, blockStart) + replaced + val.slice(blockEnd);
  const nextStart = Math.max(blockStart, Math.min(nextVal.length, origStart + deltaBeforeStart));
  const nextEnd = Math.max(nextStart, Math.min(nextVal.length, origEnd + totalDelta));

  if (document.activeElement !== textareaEl) {
    try {
      textareaEl.focus({ preventScroll: true });
    } catch {
      textareaEl.focus();
    }
  }
  textareaEl.value = nextVal;
  try {
    textareaEl.setSelectionRange(nextStart, nextEnd);
  } catch {
    /* ignore */
  }
  if (source === "popup") resetClearConfirm();
  handleTextChange(nextVal, source);
}

function handleTextareaIndentKeydown(e, textareaEl, source) {
  if (source === "popup" && (e.ctrlKey || e.metaKey) && e.key === "Enter") {
    e.preventDefault();
    closeTextEditorModal();
    return;
  }

  if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.isComposing) {
    const lowKey = String(e.key || "").toLowerCase();
    if (lowKey === "r") {
      e.preventDefault();
      applyTextareaAlignAction(textareaEl, source, "right", true);
      return;
    }
    if (lowKey === "l") {
      e.preventDefault();
      applyTextareaAlignAction(textareaEl, source, "left", false);
      return;
    }
  }

  if (e.key === "Tab" && !e.ctrlKey && !e.altKey && !e.metaKey) {
    e.preventDefault();
    applyTextareaIndentAction(textareaEl, source, e.shiftKey ? "outdent" : "indent");
    return;
  }

  const val = String(textareaEl.value || "");
  const selStart = Number.isInteger(textareaEl.selectionStart) ? textareaEl.selectionStart : val.length;
  const selEnd = Number.isInteger(textareaEl.selectionEnd) ? textareaEl.selectionEnd : selStart;
  const lineStart = selStart > 0 ? val.lastIndexOf("\n", selStart - 1) + 1 : 0;
  const rawNl = val.indexOf("\n", lineStart);
  const lineEnd = rawNl === -1 ? val.length : rawNl;
  const rawLine = val.slice(lineStart, lineEnd);
  const info = parseLineIndentPrefix(rawLine);

  const commitKeyEdit = (nextVal, nextStart, nextEnd = nextStart) => {
    const prevScrollTop = textareaEl.scrollTop;
    textareaEl.value = nextVal;
    textareaEl.scrollTop = prevScrollTop;
    try {
      textareaEl.setSelectionRange(nextStart, nextEnd);
    } catch {
      /* ignore */
    }
    if (source === "popup") resetClearConfirm();
    handleTextChange(nextVal, source);
  };

  if (e.key === "Enter" && !e.ctrlKey && !e.altKey && !e.metaKey && !e.isComposing) {
    e.preventDefault();
    if (!e.shiftKey) {
      // Keluar cepat ke Level 0 saat tekan Enter pada baris yang hanya berisi tag/spasi indentasi:
      // bersihkan tag/spasi baris tersebut dan beri 1 baris kosong sebelum paragraf normal baru.
      if (selStart === selEnd && info.rest === "" && info.hasPrefix) {
        const nextVal = val.slice(0, lineStart) + "\n" + val.slice(lineEnd);
        commitKeyEdit(nextVal, Math.min(nextVal.length, lineStart + 1));
        return;
      }

      // Jika kursor tepat di awal teks baris (sebelum huruf pertama), sisipkan baris kosong di atasnya tanpa menambah tag indent baru.
      if (selStart === selEnd && selStart <= lineStart + info.rawPrefixLen && info.rest !== "") {
        const nextVal = val.slice(0, lineStart) + "\n" + val.slice(lineStart);
        commitKeyEdit(nextVal, Math.min(nextVal.length, lineStart + 1 + info.rawPrefixLen));
        return;
      }

      if (selStart > lineStart + info.rawPrefixLen && info.rest !== "") {
        if (info.align === "right") {
          const ins = "\n" + ALIGN_RIGHT_PREFIX;
          const nextVal = val.slice(0, selStart) + ins + val.slice(selEnd);
          commitKeyEdit(nextVal, Math.min(nextVal.length, selStart + ins.length));
          return;
        }
        const atLineEnd = selStart === lineEnd && selEnd === lineEnd;
        const hasMarker = atLineEnd && INDENT_LIST_MARKER_JS_RE.test(info.rest);
        // Hanya penanda di Lv 0 saat Enter di akhir baris yang turun otomatis ke [indent 1];
        // baris di [indent 1..5] mempertahankan levelnya (naik via Tab).
        const nextLevel =
          info.level > 0
            ? Math.min(MAX_INDENT_LEVEL, info.level)
            : hasMarker
              ? 1
              : 0;
        if (nextLevel > 0) {
          const ins = "\n" + formatIndentPrefix(nextLevel);
          const nextVal = val.slice(0, selStart) + ins + val.slice(selEnd);
          commitKeyEdit(nextVal, Math.min(nextVal.length, selStart + ins.length));
          return;
        }
      }
    }

    const nextVal = val.slice(0, selStart) + "\n" + val.slice(selEnd);
    commitKeyEdit(nextVal, Math.min(nextVal.length, selStart + 1));
    return;
  }

  if (e.key === "Backspace" && !e.isComposing) {
    if (selStart !== selEnd) {
      e.preventDefault();
      commitKeyEdit(val.slice(0, selStart) + val.slice(selEnd), selStart);
      return;
    }
    if (!e.ctrlKey && !e.metaKey && !e.altKey) {
      if (selStart <= lineStart + info.rawPrefixLen && info.hasPrefix) {
        e.preventDefault();
        const nextPrefix = info.align === "right" ? "" : formatIndentPrefix(Math.max(0, info.level - 1));
        const nextVal = val.slice(0, lineStart) + nextPrefix + info.rest + val.slice(lineEnd);
        commitKeyEdit(nextVal, lineStart + nextPrefix.length);
        return;
      }
      if (selStart === lineStart && lineStart > 0) {
        e.preventDefault();
        const mergePos = lineStart - 1;
        const nextVal = val.slice(0, lineStart - 1) + info.rest + val.slice(lineEnd);
        commitKeyEdit(nextVal, mergePos);
        return;
      }
    } else if (selStart <= lineStart + info.rawPrefixLen) {
      e.preventDefault();
      return;
    }
  }

  if (e.key === "Delete" && !e.isComposing) {
    if (selStart !== selEnd) {
      e.preventDefault();
      commitKeyEdit(val.slice(0, selStart) + val.slice(selEnd), selStart);
      return;
    }
    if (!e.ctrlKey && !e.metaKey && !e.altKey && selStart === lineEnd && lineEnd < val.length) {
      e.preventDefault();
      const nextNl = val.indexOf("\n", lineEnd + 1);
      const nextLineEnd = nextNl === -1 ? val.length : nextNl;
      const nextLineInfo = parseLineIndentPrefix(val.slice(lineEnd + 1, nextLineEnd));
      const nextVal = val.slice(0, lineEnd) + nextLineInfo.rest + val.slice(nextLineEnd);
      commitKeyEdit(nextVal, lineEnd);
      return;
    }
  }

  if (e.key === "Home" && !e.ctrlKey && !e.metaKey && !e.altKey && !e.isComposing) {
    const bodyStart = lineStart + info.rawPrefixLen;
    if (info.hasPrefix) {
      e.preventDefault();
      if (e.shiftKey) {
        textareaEl.setSelectionRange(Math.min(bodyStart, selEnd), Math.max(bodyStart, selEnd));
      } else {
        textareaEl.setSelectionRange(bodyStart, bodyStart);
      }
      syncAllTouchIndentBars();
      return;
    }
  }

  if (e.key === "ArrowLeft" && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && !e.isComposing) {
    if (selStart === selEnd && info.hasPrefix && selStart <= lineStart + info.rawPrefixLen) {
      e.preventDefault();
      const targetPos = lineStart > 0 ? lineStart - 1 : lineStart + info.rawPrefixLen;
      textareaEl.setSelectionRange(targetPos, targetPos);
      syncAllTouchIndentBars();
    }
  }
}

function syncTextEditorMeta(textVal) {
  const val = String(textVal || "");
  const lines = val ? val.split("\n").length : 0;
  const visibleText = val
    ? val
        .split("\n")
        .map((ln) => ln.replace(ALIGN_RIGHT_TAG_JS_RE, "").replace(INDENT_TAG_JS_RE, ""))
        .join("\n")
    : "";
  const chars = visibleText.length;
  if (els.lineCount) {
    els.lineCount.textContent = `${lines} baris`;
  }
  if (els.textEditorLines) {
    els.textEditorLines.textContent = `${lines} baris`;
  }
  if (els.textEditorChars) {
    els.textEditorChars.textContent = `${chars.toLocaleString("id-ID")} karakter`;
    els.textEditorChars.classList.remove("is-near-limit", "is-at-limit");
  }
  if (els.btnClearTextEditor) {
    els.btnClearTextEditor.disabled = val.length === 0;
    if (val.length === 0) resetClearConfirm();
  }
  syncTableDetectedUI(val);
  syncAllTouchIndentBars();
}

function handleTextChange(nextText, source = "inline") {
  const page = getActivePage();
  const clamped = String(nextText || "");
  page.text = clamped;
  page._renderGen++;

  if (source !== "inline" && els.textInput && els.textInput.value !== clamped) {
    els.textInput.value = clamped;
  }
  if (source !== "popup" && els.textEditorTextarea && els.textEditorTextarea.value !== clamped) {
    els.textEditorTextarea.value = clamped;
  }

  syncTextEditorMeta(clamped);
  updateButtons();
  updateProgressiveReveal();
  triggerLiveRenderForPage(page.id, 150);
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

initStructuredRichEditor(els.textInput, "inline");
if (els.textEditorTextarea) {
  initStructuredRichEditor(els.textEditorTextarea, "popup");
}

const labelTextInputEl = document.getElementById("label-text-input");
if (labelTextInputEl && els.textInput) {
  labelTextInputEl.addEventListener("click", () => els.textInput.focus());
}

els.textInput.addEventListener("input", () => {
  handleTextChange(els.textInput.value, "inline");
});
els.textInput.addEventListener("paste", (e) => handleSmartPaste(e, "inline"));
els.textInput.addEventListener("keydown", (e) => handleTextareaIndentKeydown(e, els.textInput, "inline"));
els.textInput.addEventListener("keyup", syncAllTouchIndentBars);
els.textInput.addEventListener("click", syncAllTouchIndentBars);
els.textInput.addEventListener("focus", syncAllTouchIndentBars);

if (els.btnExpandText) {
  els.btnExpandText.addEventListener("click", openTextEditorModal);
}

if (els.textEditorTextarea) {
  els.textEditorTextarea.addEventListener("input", () => {
    resetClearConfirm();
    handleTextChange(els.textEditorTextarea.value, "popup");
  });
  els.textEditorTextarea.addEventListener("paste", (e) => handleSmartPaste(e, "popup"));
  els.textEditorTextarea.addEventListener("keydown", (e) => handleTextareaIndentKeydown(e, els.textEditorTextarea, "popup"));
  els.textEditorTextarea.addEventListener("keyup", syncAllTouchIndentBars);
  els.textEditorTextarea.addEventListener("click", syncAllTouchIndentBars);
  els.textEditorTextarea.addEventListener("focus", syncAllTouchIndentBars);
}

["editor-align-bar-popup"].forEach((barId) => {
  const bar = document.getElementById(barId);
  if (!bar) return;
  const preventFocusLoss = (e) => {
    if (e.target.closest(".editor-align-btn")) {
      e.preventDefault();
    }
  };
  bar.addEventListener("pointerdown", preventFocusLoss);
  bar.addEventListener("mousedown", preventFocusLoss);
  bar.addEventListener("click", (e) => {
    const btn = e.target.closest(".editor-align-btn");
    if (!btn) return;
    const action = btn.dataset.alignAction;
    const targetSrc = btn.dataset.alignTarget === "popup" ? "popup" : "inline";
    const targetEl = targetSrc === "popup" ? els.textEditorTextarea : els.textInput;
    if (!action || !targetEl) return;
    applyTextareaAlignAction(targetEl, targetSrc, action, action === "right");
  });
});

["indent-touch-bar-inline", "indent-touch-bar-popup"].forEach((barId) => {
  const bar = document.getElementById(barId);
  if (!bar) return;
  const preventFocusLoss = (e) => {
    if (e.target.closest(".indent-touch-btn")) {
      e.preventDefault();
    }
  };
  bar.addEventListener("pointerdown", preventFocusLoss);
  bar.addEventListener("mousedown", preventFocusLoss);
  bar.addEventListener("click", (e) => {
    const btn = e.target.closest(".indent-touch-btn");
    if (!btn) return;
    const action = btn.dataset.indentAction;
    const targetSrc = btn.dataset.indentTarget === "popup" ? "popup" : "inline";
    const targetEl = targetSrc === "popup" ? els.textEditorTextarea : els.textInput;
    if (!action || !targetEl) return;
    applyTextareaIndentAction(targetEl, targetSrc, action);
  });
});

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

function parsePlainTextTableToMatrix(text, options = {}) {
  const allowMarkerTabTwoCol = Boolean(options && options.allowMarkerTabTwoCol);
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
  // Abaikan leading/trailing tab agar baris indentasi (`\tTeks`) tidak salah dibaca sebagai tabel.
  const tsvRows = [];
  for (const line of lines) {
    const core = line.replace(/^[ \t]+|[ \t]+$/g, "");
    if (!core.includes("\t")) continue;
    const parts = core.split("\t").map((p) => cleanCellText(p));
    if (parts.length >= 2 && parts.some(Boolean)) {
      tsvRows.push(parts);
    }
  }
  if (tsvRows.length >= 2) {
    if (
      !allowMarkerTabTwoCol &&
      tsvRows.every((r) => r.length === 2 && PASTE_LIST_MARKER_ONLY_RE.test(r[0]))
    ) {
      return null;
    }
    return normalizeMatrix(tsvRows);
  }
  return null;
}

const PASTE_LIST_MARKER_ONLY_RE =
  /^(?:\d{1,2}(?:\.\d{1,2})+[.)]|\d{1,3}[.)]|\((?:\d{1,3}|(?=[ivxIVX])(?:x{0,3}(?:ix|iv|v?i{0,3})|X{0,3}(?:IX|IV|V?I{0,3}))|[a-zA-Z])\)|(?=[ivx])(?:x{0,3}(?:ix|iv|v?i{0,3}))[.)]|(?=[IVX])(?:X{0,3}(?:IX|IV|V?I{0,3}))[.)]|[a-zA-Z][.)]|(?:->|=>|[-–—•◦▪▫*+→➤·o\uf000-\uf0ff]))$/;

const PASTE_MARKER_TAB_BODY_RE =
  /^((?:\d{1,2}(?:\.\d{1,2})+[.)]|\d{1,3}[.)]|\((?:\d{1,3}|(?=[ivxIVX])(?:x{0,3}(?:ix|iv|v?i{0,3})|X{0,3}(?:IX|IV|V?I{0,3}))|[a-zA-Z])\)|(?=[ivx])(?:x{0,3}(?:ix|iv|v?i{0,3}))[.)]|(?=[IVX])(?:X{0,3}(?:IX|IV|V?I{0,3}))[.)]|[a-zA-Z][.)]|(?:->|=>|[-–—•◦▪▫*+→➤·\uf000-\uf0ff])))\t+(.+)$/;

function cleanPastedLineBody(bodyText) {
  let s = String(bodyText || "").replace(/\u00a0/g, " ");
  // Konversi bullet Private-Use/Symbol dari Word (`\uf0b7`, `o\t`, `·\t`) agar terbaca sebagai penanda `- `
  s = s.replace(/^[\uf000-\uf0ff]+[ \t]+/, "- ");
  s = s.replace(/^o\t+/, "- ");
  s = s.replace(/^·[ \t]+/, "- ");
  const mTab = s.match(PASTE_MARKER_TAB_BODY_RE);
  if (mTab) {
    s = `${mTab[1]} ${mTab[2].trimStart()}`;
  }
  return s;
}

function splitTsvCellsForPaste(line) {
  const core = String(line || "").replace(/^[ \t]+|[ \t]+$/g, "");
  if (!core || !core.includes("\t")) return null;
  const parts = core.split("\t").map((p) => cleanCellText(p));
  if (parts.length < 2 || !parts.some(Boolean)) return null;
  return parts;
}

function normalizeTextBlockLinesToIndentTags(lines) {
  if (!Array.isArray(lines) || lines.length === 0) return [];

  // Kumpulkan jumlah spasi awal positif (dari baris tanpa tab & belum bertag) untuk mengenali langkah 2 vs 3/4 spasi.
  const spaceCounts = [];
  for (const rawLine of lines) {
    const line = String(rawLine || "").replace(/\u00a0/g, " ");
    if (!line.trim() || INDENT_TAG_JS_RE.test(line)) continue;
    const mLead = line.match(/^([ \t]*)/);
    const lead = mLead ? mLead[1] : "";
    if (!lead.includes("\t") && lead.length >= 2) {
      spaceCounts.push(lead.length);
    }
  }
  const minPosSpaces = spaceCounts.length ? Math.min(...spaceCounts) : 0;
  const fixedStep2 = minPosSpaces === 2;
  const tabUnit = minPosSpaces >= 2 ? minPosSpaces : SPACES_PER_LEVEL;

  let stack = [0];
  const out = [];

  for (const rawLine of lines) {
    const line = String(rawLine || "").replace(/\u00a0/g, " ");
    const mTag = line.match(INDENT_TAG_JS_RE);
    if (mTag) {
      const lvl = Math.min(MAX_INDENT_LEVEL, Math.max(0, parseInt(mTag[1], 10) || 0));
      const restCleaned = cleanPastedLineBody(line.slice(mTag[0].length));
      out.push(formatIndentPrefix(lvl) + restCleaned);
      stack = [0];
      for (let k = 1; k <= lvl; k++) stack.push(k * tabUnit);
      continue;
    }

    if (!line.trim()) {
      out.push("");
      continue;
    }

    const mLead = line.match(/^([ \t]*)(.*)$/);
    const lead = mLead ? mLead[1] : "";
    const rest = mLead ? mLead[2] : line;

    // Abaikan 1 spasi nyasar tanpa tab agar tidak memunculkan [indent 1] secara keliru
    if (!lead.includes("\t") && lead.length === 1) {
      stack = [0];
      const cleaned = cleanPastedLineBody(rest);
      out.push(cleaned !== rest ? ` ${cleaned}` : line);
      continue;
    }

    const width = lead.replace(/\t/g, " ".repeat(tabUnit)).length;
    let level = 0;
    if (width === 0) {
      stack = [0];
      level = 0;
    } else if (fixedStep2) {
      level = Math.min(MAX_INDENT_LEVEL, Math.floor(width / 2));
      stack = [0];
      for (let k = 1; k <= level; k++) stack.push(k * 2);
    } else {
      if (width > stack[stack.length - 1]) {
        stack.push(width);
      } else {
        while (stack.length > 1 && stack[stack.length - 1] > width) {
          stack.pop();
        }
        if (width > stack[stack.length - 1]) {
          stack.push(width);
        }
      }
      level = Math.min(MAX_INDENT_LEVEL, stack.length - 1);
    }

    out.push(formatIndentPrefix(level) + cleanPastedLineBody(rest));
  }

  return out;
}

function normalizePlainTextForPaste(plain) {
  const norm = String(plain || "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/\u00a0/g, " ");
  if (!norm) return "";

  const lines = norm.split("\n");
  const pieces = [];
  let textBuf = [];
  const flushTextBuf = () => {
    if (!textBuf.length) return;
    pieces.push(...normalizeTextBlockLinesToIndentTags(textBuf));
    textBuf = [];
  };

  let i = 0;
  while (i < lines.length) {
    // 1. Blok tabel Markdown pipe (termasuk lanjutan tanpa header diawali `| --- | --- |`)
    const p1 = splitPipeCells(lines[i]);
    if (p1 && i + 1 < lines.length) {
      const p2 = splitPipeCells(lines[i + 1]);
      const isContHeadless = isMdSeparatorCells(p1) && p2 && !isMdSeparatorCells(p2) && Math.abs(p2.length - p1.length) <= 1;
      const isNormalPipe = !isMdSeparatorCells(p1) && p2 && (isMdSeparatorCells(p2) || Math.abs(p2.length - p1.length) <= 1);
      if (isContHeadless || isNormalPipe) {
        flushTextBuf();
        pieces.push(lines[i].trim());
        pieces.push(lines[i + 1].trim());
        i += 2;
        while (i < lines.length) {
          const pc = splitPipeCells(lines[i]);
          if (!pc) break;
          pieces.push(lines[i].trim());
          i++;
        }
        continue;
      }
    }

    // 2. Blok tabel TSV internal (Excel / Sheets), tidak termasuk Word `marker\ttext` list
    const t1 = splitTsvCellsForPaste(lines[i]);
    if (t1) {
      const tsvRows = [t1];
      const baseCols = t1.length;
      let j = i + 1;
      while (j < lines.length) {
        const tj = splitTsvCellsForPaste(lines[j]);
        if (!tj || Math.abs(tj.length - baseCols) > 1) break;
        tsvRows.push(tj);
        j++;
      }
      const isWordList =
        tsvRows.length >= 2 && tsvRows.every((r) => r.length === 2 && PASTE_LIST_MARKER_ONLY_RE.test(r[0]));
      if (tsvRows.length >= 2 && !isWordList) {
        flushTextBuf();
        const mdTbl = matrixToMarkdownTable(tsvRows);
        if (mdTbl) pieces.push(mdTbl);
        i = j;
        continue;
      }
    }

    textBuf.push(lines[i]);
    i++;
  }

  flushTextBuf();
  return pieces.join("\n");
}

function toAlphaMarker(num) {
  let n = Math.max(1, Math.floor(num));
  let res = "";
  while (n > 0) {
    n--;
    res = String.fromCharCode(65 + (n % 26)) + res;
    n = Math.floor(n / 26);
  }
  return res || "A";
}

function toRomanMarker(num) {
  const n = Math.floor(num);
  if (n < 1 || n > 39) return null;
  const table = [
    [10, "X"],
    [9, "IX"],
    [5, "V"],
    [4, "IV"],
    [1, "I"],
  ];
  let rem = n;
  let res = "";
  for (const [val, sym] of table) {
    while (rem >= val) {
      res += sym;
      rem -= val;
    }
  }
  return res;
}

function getOlListType(olEl) {
  const attr = (olEl.getAttribute("type") || "").trim();
  if (attr) return attr;
  const style = olEl.getAttribute("style") || "";
  const m = style.match(/list-style-type\s*:\s*([^;]+)/i);
  if (!m) return "1";
  const st = m[1].trim().toLowerCase();
  if (st === "lower-alpha" || st === "lower-latin") return "a";
  if (st === "upper-alpha" || st === "upper-latin") return "A";
  if (st === "lower-roman") return "i";
  if (st === "upper-roman") return "I";
  return "1";
}

function formatOrderedListMarker(num, olType) {
  if (olType === "a") return `${toAlphaMarker(num).toLowerCase()}.`;
  if (olType === "A") return `${toAlphaMarker(num).toUpperCase()}.`;
  if (olType === "i") return `${toRomanMarker(num)?.toLowerCase() || num}.`;
  if (olType === "I") return `${toRomanMarker(num)?.toUpperCase() || num}.`;
  return `${num}.`;
}

function getGoogleDocsListLevel(el) {
  const cls = String(el.className || "");
  const m = cls.match(/\blst-kix_[^"\s]+-(\d+)\b/);
  return m ? Math.max(0, parseInt(m[1], 10) || 0) : null;
}

function getAriaIndentLevel(el) {
  const raw = el.getAttribute && el.getAttribute("aria-level");
  if (!raw) return null;
  const n = parseInt(raw, 10);
  return Number.isFinite(n) && n >= 1 ? n - 1 : null;
}

function parseCssLengthToPt(valStr) {
  const m = String(valStr || "").match(/([\d.]+)\s*(pt|px|in|cm|mm|em|rem)/i);
  if (!m) return 0;
  const num = parseFloat(m[1]);
  if (!Number.isFinite(num) || num <= 0) return 0;
  const unit = m[2].toLowerCase();
  if (unit === "pt") return num;
  if (unit === "px") return num * 0.75;
  if (unit === "in") return num * 72;
  if (unit === "cm") return num * 28.35;
  if (unit === "mm") return num * 2.835;
  if (unit === "em" || unit === "rem") return num * 12;
  return 0;
}

function getWordParagraphInfo(el) {
  const styleAttr = (el.getAttribute && el.getAttribute("style")) || "";
  const cls = String((el.getAttribute && el.getAttribute("class")) || "");
  const hasIgnoreSpan = Boolean(el.querySelector && el.querySelector('[style*="mso-list"]'));

  const mMso = styleAttr.match(/mso-list\s*:[^;]*\blevel(\d+)/i);
  if (mMso) {
    const lvl = Math.min(MAX_INDENT_LEVEL, Math.max(0, (parseInt(mMso[1], 10) || 1) - 1));
    return { isWordList: true, level: lvl, hasIgnoreSpan };
  }
  const mMargin = styleAttr.match(/margin-left\s*:\s*([^;]+)/i);
  const marginPt = mMargin ? parseCssLengthToPt(mMargin[1]) : 0;
  if (/\bMsoListParagraph/i.test(cls)) {
    const lvl = marginPt > 0 ? Math.min(MAX_INDENT_LEVEL, Math.max(0, Math.round(marginPt / 36) - 1)) : 0;
    return { isWordList: true, level: lvl, hasIgnoreSpan };
  }
  if (/\bMso/i.test(cls) && marginPt >= 18) {
    const lvl = Math.min(MAX_INDENT_LEVEL, Math.max(0, Math.round(marginPt / 36)));
    return { isWordList: false, level: lvl, hasIgnoreSpan: false };
  }
  return null;
}

function collectHtmlInlineLines(rootNode) {
  const lines = [];
  let buf = "";

  const pushText = (txt) => {
    buf += String(txt || "").replace(/\r?\n/g, " ").replace(/\t+/g, " ").replace(/\u00a0/g, " ");
  };

  const walkInline = (node, insideMsoIgnore = false) => {
    if (!node) return;
    if (node.nodeType === Node.TEXT_NODE) {
      pushText(node.textContent || "");
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const tag = node.tagName.toUpperCase();
    if (tag === "STYLE" || tag === "SCRIPT" || tag === "META" || tag === "LINK") return;
    if (tag === "BR") {
      lines.push(buf);
      buf = "";
      return;
    }
    const styleStr = (node.getAttribute && node.getAttribute("style")) || "";
    const isMsoIgnore = insideMsoIgnore || /mso-list\s*:\s*Ignore/i.test(styleStr);
    if (isMsoIgnore && !insideMsoIgnore) {
      const rawTxt = (node.textContent || "").replace(/\u00a0/g, " ").trim();
      if (rawTxt) {
        const cleanMarker =
          /^[\uf000-\uf0ff·o•◦▪▫*+→➤\-]+$/.test(rawTxt) || /^[]+$/.test(rawTxt)
            ? "- "
            : `${rawTxt} `;
        buf += cleanMarker;
        return;
      }
    }
    Array.from(node.childNodes).forEach((ch) => walkInline(ch, isMsoIgnore));
  };

  walkInline(rootNode, false);
  lines.push(buf);
  return lines
    .map((l) => cleanPastedLineBody(l.replace(/[ \t]+/g, " ").trim()))
    .filter(Boolean);
}

function convertHtmlClipboardToSmartText(html) {
  const hasRichStructure =
    /<(table|ol|ul|li)\b/i.test(html || "") ||
    /mso-list\s*:|MsoListParagraph|\baria-level\s*=/i.test(html || "");
  if (!html || !hasRichStructure) return null;

  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, "text/html");
    if (!doc || !doc.body) return null;

    const pieces = [];

    const hasNestedStructure = (el) => {
      if (!el || !el.querySelector) return false;
      if (el.querySelector("table, ol, ul, pre, .MsoListParagraph, [aria-level]")) return true;
      return Array.from(el.querySelectorAll('[style*="mso-list"]')).some(
        (child) => !/mso-list\s*:\s*Ignore/i.test(child.getAttribute("style") || "")
      );
    };

    const emitListItem = (liEl, marker, itemLevel) => {
      const hasWordIgnore = Boolean(liEl.querySelector && liEl.querySelector('[style*="mso-list"]'));
      let emittedPrimary = false;
      let inlineParts = [];

      const emitItemLines = (lines) => {
        lines.forEach((ln) => {
          const usePrefix = emittedPrimary
            ? formatIndentPrefix(Math.min(MAX_INDENT_LEVEL, itemLevel + 1))
            : formatIndentPrefix(itemLevel);
          if (!emittedPrimary) {
            emittedPrimary = true;
            const alreadyHasBullet = marker === "-" && /^[-–—•◦▪▫*+→➤]\s/.test(ln);
            const alreadyHasOl = marker !== "-" && ln.startsWith(`${marker} `);
            if (hasWordIgnore || alreadyHasBullet || alreadyHasOl) {
              pieces.push(`${usePrefix}${ln}`);
            } else {
              pieces.push(`${usePrefix}${marker} ${ln}`);
            }
          } else {
            pieces.push(`${usePrefix}${ln}`);
          }
        });
      };

      const flushInline = () => {
        if (!inlineParts.length) return;
        const container = doc.createElement("div");
        inlineParts.forEach((n) => container.appendChild(n.cloneNode(true)));
        inlineParts = [];
        emitItemLines(collectHtmlInlineLines(container));
      };

      const walkLiChild = (node) => {
        if (!node) return;
        if (node.nodeType === Node.TEXT_NODE) {
          if ((node.textContent || "").trim()) inlineParts.push(node);
          return;
        }
        if (node.nodeType !== Node.ELEMENT_NODE) return;
        const tag = node.tagName.toUpperCase();
        if (tag === "STYLE" || tag === "SCRIPT" || tag === "META" || tag === "LINK") return;

        if (tag === "UL" || tag === "OL") {
          flushInline();
          walkListElement(node, itemLevel + 1);
          return;
        }
        if (tag === "TABLE") {
          flushInline();
          const mat = extractTableMatrixFromElement(node);
          if (mat) pieces.push(`\n${matrixToMarkdownTable(mat)}\n`);
          return;
        }
        if (tag === "PRE") {
          flushInline();
          const preLines = (node.textContent || "").replace(/\r\n/g, "\n").split("\n");
          pieces.push(...normalizeTextBlockLinesToIndentTags(preLines));
          return;
        }
        if (tag === "P" || tag === "DIV" || tag === "BLOCKQUOTE" || /^H[1-6]$/.test(tag)) {
          flushInline();
          if (hasNestedStructure(node)) {
            Array.from(node.childNodes).forEach(walkLiChild);
            flushInline();
          } else {
            emitItemLines(collectHtmlInlineLines(node));
          }
          return;
        }
        inlineParts.push(node);
      };

      Array.from(liEl.childNodes).forEach(walkLiChild);
      flushInline();
    };

    const walkListElement = (listEl, listDepth) => {
      const isOrdered = listEl.tagName.toUpperCase() === "OL";
      const olType = isOrdered ? getOlListType(listEl) : "";
      let counter = isOrdered ? parseInt(listEl.getAttribute("start") || "1", 10) || 1 : 1;
      const gDocsLevel = getGoogleDocsListLevel(listEl);

      Array.from(listEl.children).forEach((child) => {
        const tag = child.tagName.toUpperCase();
        if (tag === "OL" || tag === "UL") {
          walkListElement(child, listDepth + 1);
          return;
        }
        if (tag !== "LI") return;
        if (isOrdered) {
          const valAttr = parseInt(child.getAttribute("value") || "", 10);
          if (Number.isFinite(valAttr) && valAttr >= 1) counter = valAttr;
        }
        const marker = isOrdered ? formatOrderedListMarker(counter++, olType) : "-";
        const ariaLvl = getAriaIndentLevel(child);
        const rawLevel =
          ariaLvl !== null
            ? Math.max(listDepth, ariaLvl)
            : gDocsLevel !== null
              ? Math.max(listDepth, gDocsLevel)
              : listDepth;
        const itemLevel = Math.min(MAX_INDENT_LEVEL, Math.max(0, rawLevel));
        emitListItem(child, marker, itemLevel);
      });
    };

    const walkNode = (node) => {
      if (!node) return;
      if (node.nodeType === Node.TEXT_NODE) {
        const t = cleanPastedLineBody((node.textContent || "").replace(/\s+/g, " ").trim());
        if (t) pieces.push(t);
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      const tag = node.tagName.toUpperCase();
      if (tag === "STYLE" || tag === "SCRIPT" || tag === "META" || tag === "LINK") return;

      if (tag === "TABLE") {
        const mat = extractTableMatrixFromElement(node);
        if (mat) pieces.push(`\n${matrixToMarkdownTable(mat)}\n`);
        return;
      }

      if (tag === "UL" || tag === "OL") {
        walkListElement(node, 0);
        return;
      }

      if (tag === "LI") {
        const ariaLvl = getAriaIndentLevel(node);
        emitListItem(node, "-", Math.min(MAX_INDENT_LEVEL, ariaLvl ?? 0));
        return;
      }

      if (tag === "PRE") {
        const preLines = (node.textContent || "").replace(/\r\n/g, "\n").split("\n");
        pieces.push(...normalizeTextBlockLinesToIndentTags(preLines));
        return;
      }

      const wordInfo = getWordParagraphInfo(node);
      if (wordInfo && !(node.querySelector && node.querySelector("table, ol, ul, pre"))) {
        const wLines = collectHtmlInlineLines(node);
        wLines.forEach((ln, idx) => {
          const lvl = idx === 0 ? wordInfo.level : Math.min(MAX_INDENT_LEVEL, wordInfo.level + 1);
          pieces.push(formatIndentPrefix(lvl) + ln);
        });
        return;
      }

      if (hasNestedStructure(node)) {
        Array.from(node.childNodes).forEach(walkNode);
        return;
      }

      const lines = collectHtmlInlineLines(node);
      if (lines.length) pieces.push(...lines);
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

  // Cegah tag ganda (`[indent 1] [indent 1] `) atau tabel Markdown rusak saat menempel pada baris indent kosong
  let effectiveStart = start;
  const lineStart = start > 0 ? cur.lastIndexOf("\n", start - 1) + 1 : 0;
  const beforeCaretOnLine = cur.slice(lineStart, start);
  const firstSnippetLine = String(snippet || "").split("\n")[0] || "";
  if (
    beforeCaretOnLine.length > 0 &&
    parseLineIndentPrefix(beforeCaretOnLine).rest === "" &&
    (INDENT_TAG_JS_RE.test(firstSnippetLine) || Boolean(splitPipeCells(firstSnippetLine)))
  ) {
    effectiveStart = lineStart;
  }

  const nextVal = cur.slice(0, effectiveStart) + snippet + cur.slice(end);
  textareaEl.value = nextVal;
  const newPos = Math.min(effectiveStart + snippet.length, nextVal.length);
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

  // 1. Jika clipboard membawa struktur kaya HTML (<table>, <ol>/<ul>, daftar MS Word / Google Docs)
  const convertedHtml = convertHtmlClipboardToSmartText(html);
  if (convertedHtml) {
    e.preventDefault();
    if (source === "popup") resetClearConfirm();
    insertTextAtCursor(targetEl, convertedHtml, source);
    return;
  }

  // 2. Normalisasi teks biasa & cegah HTML kaya eksternal masuk mentah ke contenteditable
  if (plain || html) {
    e.preventDefault();
    const normalizedPlain = normalizePlainTextForPaste(plain);
    if (source === "popup") resetClearConfirm();
    insertTextAtCursor(targetEl, normalizedPlain, source);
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
    if (firstPipe && i + 1 < lines.length) {
      const secondPipe = splitPipeCells(lines[i + 1]);
      const isContHeadless =
        isMdSeparatorCells(firstPipe) &&
        secondPipe &&
        !isMdSeparatorCells(secondPipe) &&
        Math.abs(secondPipe.length - firstPipe.length) <= 1;
      const isNormalPipe =
        !isMdSeparatorCells(firstPipe) &&
        secondPipe &&
        (isMdSeparatorCells(secondPipe) || Math.abs(secondPipe.length - firstPipe.length) <= 1);
      if (isContHeadless || isNormalPipe) {
        let rows = isContHeadless ? 0 : 1;
        let maxC = firstPipe.length;
        let j = i + 1;
        if (isContHeadless) {
          rows++;
          maxC = Math.max(maxC, secondPipe.length);
          j++;
        } else if (isMdSeparatorCells(secondPipe)) {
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
    mat = parsePlainTextTableToMatrix(plain, { allowMarkerTabTwoCol: true });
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
  if (isStyleLockedForPage(page)) return;
  page.inkColor = sw.dataset.color;
  els.inkPicker.value = page.inkColor;
  els.swatchRow.querySelectorAll(".swatch").forEach((s) => s.classList.remove("active"));
  sw.classList.add("active");
  onPagePropertyEdited("style", page, 0);
});

els.inkPicker.addEventListener("input", (e) => {
  const page = getActivePage();
  if (isStyleLockedForPage(page)) return;
  page.inkColor = e.target.value;
  els.swatchRow.querySelectorAll(".swatch").forEach((s) => s.classList.remove("active"));
  onPagePropertyEdited("style", page, 45);
});

els.seedInput.addEventListener("input", () => {
  const page = getActivePage();
  if (isStyleLockedForPage(page)) return;
  page.seedInput = els.seedInput.value;
  if (page.seedInput.trim() === "") {
    page.implicitSeed = Math.floor(Math.random() * 999999);
  }
  onPagePropertyEdited("style", page, 55);
});

let randomSeedInFlight = false;

els.btnRandomSeed.addEventListener("click", async () => {
  const page = getActivePage();
  if (isStyleLockedForPage(page)) return;
  const pageId = page.id;
  const custom = isCustomStyleActive(page);
  if (custom || page.chaosAuto) {
    const newSeed = String(Math.floor(Math.random() * 999999));
    page.seedInput = newSeed;
    if (state.activePageId === pageId) els.seedInput.value = newSeed;
    onPagePropertyEdited("style", page, 0);
    return;
  }

  if (randomSeedInFlight) return;
  randomSeedInFlight = true;
  setButtonLoading(els.btnRandomSeed, true, "Mengacak...");
  try {
    const params = new URLSearchParams({
      chaos: String(getEffectiveChaosForPage(page)),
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
      onPagePropertyEdited("style", target, 0);
    }
  } catch {
    const fallback = String(Math.floor(Math.random() * 999999));
    const target = getPageById(pageId);
    if (target) {
      target.seedInput = fallback;
      if (state.activePageId === pageId) els.seedInput.value = fallback;
      onPagePropertyEdited("style", target, 0);
    }
  } finally {
    randomSeedInFlight = false;
    setButtonLoading(els.btnRandomSeed, false);
    els.btnRandomSeed.disabled = isStyleLockedForPage(getActivePage());
  }
});

els.btnChaosAuto.addEventListener("click", () => {
  const page = getActivePage();
  if (isStyleLockedForPage(page)) return;
  if (isCustomStyleActive(page)) {
    page.customNaturalAuto = !page.customNaturalAuto;
  } else {
    page.chaosAuto = !page.chaosAuto;
  }
  updateChaosUI();
  onPagePropertyEdited("style", page, 0);
});

els.chaosSlider.addEventListener("input", () => {
  const page = getActivePage();
  if (isStyleLockedForPage(page)) return;
  if (isCustomStyleActive(page)) {
    if (page.customNaturalAuto) return;
    page.customNaturalVal = Number(els.chaosSlider.value);
  } else {
    if (page.chaosAuto) return;
    page.chaosSliderVal = Number(els.chaosSlider.value);
  }
  updateChaosUI();
  onPagePropertyEdited("style", page, 160);
});
els.chaosSlider.addEventListener("change", () => {
  const page = getActivePage();
  if (isStyleLockedForPage(page)) return;
  if (isCustomStyleActive(page) ? page.customNaturalAuto : page.chaosAuto) return;
  onPagePropertyEdited("style", page, 0);
});

if (els.fatigueToggle) {
  els.fatigueToggle.addEventListener("change", () => {
    const page = getActivePage();
    if (isStyleLockedForPage(page)) {
      els.fatigueToggle.checked = Boolean(page.fatigueEnabled);
      return;
    }
    page.fatigueEnabled = Boolean(els.fatigueToggle.checked);
    updateAdvanceUI(page);
    onPagePropertyEdited("style", page, 0);
  });
}

els.btnDetect.addEventListener("click", () => {
  const page = getActivePage();
  if (page.file && !isPaperLockedForPage(page)) detectPaperForPage(page.id, true);
});

els.btnReloadPreview.addEventListener("click", () => {
  const page = getActivePage();
  if (!page.file) return;
  if (
    page.activeTab === "result" &&
    page.paperId &&
    (page.text.trim() || hasCustomFilterActive(page.filter) || (Array.isArray(page.tipexStrokes) && page.tipexStrokes.length > 0))
  ) {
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
if (els.btnCancelDlProgress) {
  els.btnCancelDlProgress.addEventListener("click", cancelActiveDownload);
}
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

// ── Modal More Fonts (macOS Floating, Draggable & 8-Way Resizable Window) ────

let moreFontsHasCustomPos = false;
const MORE_FONTS_MIN_W = 340;
const MORE_FONTS_MIN_H = 260;

function clampMoreFontsWindow() {
  if (!els.moreFontsCard) return;
  const card = els.moreFontsCard;
  const rect = card.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return;

  const pad = 8;
  const maxAvailW = Math.max(260, window.innerWidth - pad * 2);
  const maxAvailH = Math.max(220, window.innerHeight - pad * 2);
  const effMinW = Math.min(MORE_FONTS_MIN_W, maxAvailW);
  const effMinH = Math.min(MORE_FONTS_MIN_H, maxAvailH);

  let width = rect.width;
  let height = rect.height;
  if (card.style.width) {
    width = Math.min(Math.max(effMinW, width), maxAvailW);
    card.style.width = `${Math.round(width)}px`;
  }
  if (card.style.height) {
    height = Math.min(Math.max(effMinH, height), maxAvailH);
    card.style.height = `${Math.round(height)}px`;
  }

  const maxX = Math.max(pad, window.innerWidth - width - pad);
  const maxY = Math.max(pad, window.innerHeight - height - pad);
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
    els.moreFontsCard.style.height = "";
    els.moreFontsCard.classList.remove("is-expanded");
    els.moreFontsCard.classList.toggle("is-compact");
    setTimeout(clampMoreFontsWindow, 240);
  });
}
if (els.moreFontsBtnMax && els.moreFontsCard) {
  els.moreFontsBtnMax.addEventListener("click", () => {
    els.moreFontsCard.style.width = "";
    els.moreFontsCard.style.height = "";
    els.moreFontsCard.classList.remove("is-compact");
    els.moreFontsCard.classList.toggle("is-expanded");
    setTimeout(clampMoreFontsWindow, 240);
  });
}

if (els.moreFontsTitlebar && els.moreFontsCard) {
  const card = els.moreFontsCard;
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

  function detectMoreFontsResizeDirs(e) {
    if (e.target && e.target.closest && e.target.closest(".win-resize-grip")) return "se";
    if (e.target && e.target.closest && e.target.closest(".mac-dot")) return "";
    const rect = card.getBoundingClientRect();
    if (
      e.clientX < rect.left - 4 ||
      e.clientX > rect.right + 4 ||
      e.clientY < rect.top - 4 ||
      e.clientY > rect.bottom + 4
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

  let dragState = null;
  let resizeState = null;

  card.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    const dirs = detectMoreFontsResizeDirs(e);
    if (dirs) {
      const rect = card.getBoundingClientRect();
      card.classList.remove("is-compact", "is-expanded");
      card.style.left = `${Math.round(rect.left)}px`;
      card.style.top = `${Math.round(rect.top)}px`;
      card.style.width = `${Math.round(rect.width)}px`;
      card.style.height = `${Math.round(rect.height)}px`;
      card.classList.add("is-resizing");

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
      try {
        card.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      e.preventDefault();
      return;
    }

    if (!els.moreFontsTitlebar.contains(e.target)) return;
    if (e.target.closest(".mac-dot")) return;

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
      card.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    e.preventDefault();
  });

  card.addEventListener("pointermove", (e) => {
    if (resizeState && e.pointerId === resizeState.pointerId) {
      const pad = 8;
      const effMinW = Math.min(MORE_FONTS_MIN_W, window.innerWidth - pad * 2);
      const effMinH = Math.min(MORE_FONTS_MIN_H, window.innerHeight - pad * 2);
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
      moreFontsHasCustomPos = true;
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
      moreFontsHasCustomPos = true;
      return;
    }

    const hoverDirs = detectMoreFontsResizeDirs(e);
    const cur = CURSOR_MAP[hoverDirs] || "";
    card.style.cursor = cur;
    els.moreFontsTitlebar.style.cursor = cur;
  });

  card.addEventListener("pointerleave", () => {
    if (!dragState && !resizeState) {
      card.style.cursor = "";
      els.moreFontsTitlebar.style.cursor = "";
    }
  });

  const endInteraction = (e) => {
    const activeDrag = dragState && e.pointerId === dragState.pointerId;
    const activeResize = resizeState && e.pointerId === resizeState.pointerId;
    if (!activeDrag && !activeResize) return;
    card.classList.remove("is-dragging", "is-resizing");
    card.style.cursor = "";
    els.moreFontsTitlebar.style.cursor = "";
    try {
      card.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    dragState = null;
    resizeState = null;
  };

  card.addEventListener("pointerup", endInteraction);
  card.addEventListener("pointercancel", endInteraction);
  window.addEventListener("resize", () => {
    if (els.moreFontsModal && !els.moreFontsModal.classList.contains("hidden")) {
      clampMoreFontsWindow();
    }
  });
}

// ── Floating Advance Window (macOS Draggable & 8-Dir Resizable) + Sub-Popup Kapital Acak ──

let advanceHasCustomPos = false;
const ADVANCE_MIN_W = 320;
const ADVANCE_MIN_H = 250;

function clampAdvanceWindow() {
  if (!els.advanceCard) return;
  const pad = 8;
  const rect = els.advanceCard.getBoundingClientRect();
  const maxW = Math.max(280, window.innerWidth - pad * 2);
  const maxH = Math.max(220, window.innerHeight - pad * 2);
  if (rect.width > maxW) els.advanceCard.style.width = `${Math.round(maxW)}px`;
  if (rect.height > maxH) els.advanceCard.style.height = `${Math.round(maxH)}px`;
  const r2 = els.advanceCard.getBoundingClientRect();
  const maxX = Math.max(pad, window.innerWidth - r2.width - pad);
  const maxY = Math.max(pad, window.innerHeight - r2.height - pad);
  const clampedX = Math.min(Math.max(pad, r2.left), maxX);
  const clampedY = Math.min(Math.max(pad, r2.top), maxY);
  els.advanceCard.style.left = `${Math.round(clampedX)}px`;
  els.advanceCard.style.top = `${Math.round(clampedY)}px`;
}

function openAdvanceModal() {
  if (!els.advanceModal || !els.advanceCard) return;
  els.advanceModal.classList.remove("hidden");
  if (!advanceHasCustomPos) {
    const moreOpen = els.moreFontsModal && !els.moreFontsModal.classList.contains("hidden");
    els.advanceCard.style.left = moreOpen ? "56px" : "24px";
    els.advanceCard.style.top = moreOpen ? "106px" : "82px";
  }
  updateAdvanceUI(getActivePage());
  requestAnimationFrame(clampAdvanceWindow);
}

function closeAdvanceModal() {
  closeRandcapsModal();
  if (!els.advanceModal) return;
  els.advanceModal.classList.add("hidden");
}

function toggleAdvanceModal() {
  if (!els.advanceModal) return;
  if (els.advanceModal.classList.contains("hidden")) {
    openAdvanceModal();
  } else {
    closeAdvanceModal();
  }
}

function openRandcapsModal() {
  if (!els.randcapsModal) return;
  buildRandCapsChecklistUI();
  updateAdvanceUI(getActivePage());
  els.randcapsModal.classList.remove("hidden");
}

function closeRandcapsModal() {
  if (!els.randcapsModal) return;
  els.randcapsModal.classList.add("hidden");
}

if (els.btnOpenAdvance) {
  els.btnOpenAdvance.addEventListener("click", toggleAdvanceModal);
}
if (els.advanceBtnClose) {
  els.advanceBtnClose.addEventListener("click", closeAdvanceModal);
}
if (els.advanceBtnMin && els.advanceCard) {
  els.advanceBtnMin.addEventListener("click", () => {
    els.advanceCard.style.height = "";
    els.advanceCard.classList.remove("is-expanded");
    els.advanceCard.classList.toggle("is-compact");
    setTimeout(clampAdvanceWindow, 240);
  });
}
if (els.advanceBtnMax && els.advanceCard) {
  els.advanceBtnMax.addEventListener("click", () => {
    els.advanceCard.style.width = "";
    els.advanceCard.style.height = "";
    els.advanceCard.classList.remove("is-compact");
    els.advanceCard.classList.toggle("is-expanded");
    setTimeout(clampAdvanceWindow, 240);
  });
}
if (els.btnResetAdvance) {
  els.btnResetAdvance.addEventListener("click", () => {
    const page = getActivePage();
    if (isStyleLockedForPage(page)) return;
    page.fatigueEnabled = false;
    page.randCapsRate = 0;
    page.randCapsLetters = ALL_AZ_LETTERS;
    page.lineFlow = 50;
    page.variantProb = 0;
    updateAdvanceUI(page);
    onPagePropertyEdited("style", page, 0);
  });
}
if (els.fontScaleSlider) {
  els.fontScaleSlider.addEventListener("input", () => {
    const page = getActivePage();
    if (isStyleLockedForPage(page)) return;
    const pct = Math.max(65, Math.min(135, Math.round(Number(els.fontScaleSlider.value || 100) / 5) * 5));
    page.fontScale = pct;
    updateFontScaleUI(page);
    onPagePropertyEdited("style", page, 160);
  });
  els.fontScaleSlider.addEventListener("change", () => {
    const page = getActivePage();
    if (isStyleLockedForPage(page)) return;
    onPagePropertyEdited("style", page, 0);
  });
}
if (els.btnFontScaleDec) {
  els.btnFontScaleDec.addEventListener("click", () => {
    const page = getActivePage();
    if (isStyleLockedForPage(page)) return;
    const cur = getEffectiveFontScale(page).pct;
    if (cur <= 65) return;
    page.fontScale = Math.max(65, cur - 5);
    updateFontScaleUI(page);
    onPagePropertyEdited("style", page, 0);
  });
}
if (els.btnFontScaleInc) {
  els.btnFontScaleInc.addEventListener("click", () => {
    const page = getActivePage();
    if (isStyleLockedForPage(page)) return;
    const cur = getEffectiveFontScale(page).pct;
    if (cur >= 135) return;
    page.fontScale = Math.min(135, cur + 5);
    updateFontScaleUI(page);
    onPagePropertyEdited("style", page, 0);
  });
}
if (els.btnFontScaleReset) {
  els.btnFontScaleReset.addEventListener("click", () => {
    const page = getActivePage();
    if (isStyleLockedForPage(page)) return;
    page.fontScale = 100;
    updateFontScaleUI(page);
    onPagePropertyEdited("style", page, 0);
  });
}
if (els.lineFlowSlider) {
  els.lineFlowSlider.addEventListener("input", () => {
    const page = getActivePage();
    if (isStyleLockedForPage(page) || !isCustomStyleActive(page)) return;
    page.lineFlow = Math.max(0, Math.min(100, Math.round(Number(els.lineFlowSlider.value || 50) / 5) * 5));
    updateAdvanceUI(page);
    onPagePropertyEdited("style", page, 160);
  });
  els.lineFlowSlider.addEventListener("change", () => {
    const page = getActivePage();
    if (isStyleLockedForPage(page) || !isCustomStyleActive(page)) return;
    onPagePropertyEdited("style", page, 0);
  });
}
if (els.lineFlowPresets) {
  els.lineFlowPresets.addEventListener("click", (e) => {
    const btn = e.target.closest(".line-flow-preset-btn");
    if (!btn) return;
    const page = getActivePage();
    if (isStyleLockedForPage(page) || !isCustomStyleActive(page)) return;
    page.lineFlow = Math.max(0, Math.min(100, Number(btn.dataset.lflow || 50)));
    updateAdvanceUI(page);
    onPagePropertyEdited("style", page, 0);
  });
}
if (els.variantProbSlider) {
  els.variantProbSlider.addEventListener("input", () => {
    const page = getActivePage();
    if (isStyleLockedForPage(page) || !getEffectiveVariantMeta(page).hasVariants) return;
    page.variantProb = Math.max(0, Math.min(100, Number(els.variantProbSlider.value || 0)));
    updateAdvanceUI(page);
    onPagePropertyEdited("style", page, 160);
  });
  els.variantProbSlider.addEventListener("change", () => {
    const page = getActivePage();
    if (isStyleLockedForPage(page) || !getEffectiveVariantMeta(page).hasVariants) return;
    onPagePropertyEdited("style", page, 0);
  });
}
if (els.variantProbPresets) {
  els.variantProbPresets.addEventListener("click", (e) => {
    const btn = e.target.closest(".variant-preset-btn");
    if (!btn) return;
    const page = getActivePage();
    if (isStyleLockedForPage(page) || !getEffectiveVariantMeta(page).hasVariants) return;
    page.variantProb = Math.max(0, Math.min(100, Number(btn.dataset.vprob || 0)));
    updateAdvanceUI(page);
    onPagePropertyEdited("style", page, 0);
  });
}
if (els.btnOpenRandcaps) {
  els.btnOpenRandcaps.addEventListener("click", (e) => {
    e.stopPropagation();
    openRandcapsModal();
  });
}
if (els.randcapsCard) {
  els.randcapsCard.addEventListener("click", (e) => {
    if (e.target.closest("button, input, label")) return;
    openRandcapsModal();
  });
}
if (els.randcapsBtnClose) {
  els.randcapsBtnClose.addEventListener("click", closeRandcapsModal);
}
if (els.randcapsBtnDone) {
  els.randcapsBtnDone.addEventListener("click", closeRandcapsModal);
}
if (els.randcapsModal) {
  els.randcapsModal.addEventListener("click", (e) => {
    if (e.target === els.randcapsModal) closeRandcapsModal();
  });
}
if (els.randcapsRateSlider) {
  els.randcapsRateSlider.addEventListener("input", () => {
    const page = getActivePage();
    if (isStyleLockedForPage(page)) return;
    page.randCapsRate = Math.max(0, Math.min(100, Number(els.randcapsRateSlider.value || 0)));
    updateAdvanceUI(page);
    onPagePropertyEdited("style", page, 160);
  });
  els.randcapsRateSlider.addEventListener("change", () => {
    const page = getActivePage();
    if (isStyleLockedForPage(page)) return;
    onPagePropertyEdited("style", page, 0);
  });
}
if (els.randcapsPresets) {
  els.randcapsPresets.addEventListener("click", (e) => {
    const btn = e.target.closest(".randcaps-preset-btn");
    if (!btn) return;
    const page = getActivePage();
    if (isStyleLockedForPage(page)) return;
    page.randCapsRate = Math.max(0, Math.min(100, Number(btn.dataset.rate || 0)));
    updateAdvanceUI(page);
    onPagePropertyEdited("style", page, 0);
  });
}
if (els.randcapsLettersGrid) {
  els.randcapsLettersGrid.addEventListener("change", (e) => {
    const inp = e.target.closest("input[type='checkbox']");
    if (!inp) return;
    const page = getActivePage();
    if (isStyleLockedForPage(page)) {
      updateAdvanceUI(page);
      return;
    }
    const ch = String(inp.value || "").toUpperCase();
    const curSet = new Set(getEffectiveRandCaps(page).letters.split("").filter(Boolean));
    if (inp.checked) {
      curSet.add(ch);
    } else {
      curSet.delete(ch);
    }
    page.randCapsLetters = Array.from(curSet).sort().join("");
    updateAdvanceUI(page);
    onPagePropertyEdited("style", page, 35);
  });
}
if (els.randcapsBtnAll) {
  els.randcapsBtnAll.addEventListener("click", () => {
    const page = getActivePage();
    if (isStyleLockedForPage(page)) return;
    page.randCapsLetters = ALL_AZ_LETTERS;
    updateAdvanceUI(page);
    onPagePropertyEdited("style", page, 0);
  });
}
if (els.randcapsBtnNone) {
  els.randcapsBtnNone.addEventListener("click", () => {
    const page = getActivePage();
    if (isStyleLockedForPage(page)) return;
    page.randCapsLetters = "";
    updateAdvanceUI(page);
    onPagePropertyEdited("style", page, 0);
  });
}

if (els.advanceTitlebar && els.advanceCard) {
  const card = els.advanceCard;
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

  function detectAdvanceResizeDirs(e) {
    if (e.target && e.target.closest && e.target.closest(".win-resize-grip")) return "se";
    if (e.target && e.target.closest && e.target.closest(".mac-dot")) return "";
    const rect = card.getBoundingClientRect();
    if (
      e.clientX < rect.left - 4 ||
      e.clientX > rect.right + 4 ||
      e.clientY < rect.top - 4 ||
      e.clientY > rect.bottom + 4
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

  let dragState = null;
  let resizeState = null;

  card.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    const dirs = detectAdvanceResizeDirs(e);
    if (dirs) {
      const rect = card.getBoundingClientRect();
      card.classList.remove("is-compact", "is-expanded");
      card.style.left = `${Math.round(rect.left)}px`;
      card.style.top = `${Math.round(rect.top)}px`;
      card.style.width = `${Math.round(rect.width)}px`;
      card.style.height = `${Math.round(rect.height)}px`;
      card.classList.add("is-resizing");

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
      try {
        card.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      e.preventDefault();
      return;
    }

    if (!els.advanceTitlebar.contains(e.target)) return;
    if (e.target.closest(".mac-dot")) return;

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
      card.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    e.preventDefault();
  });

  card.addEventListener("pointermove", (e) => {
    if (resizeState && e.pointerId === resizeState.pointerId) {
      const pad = 8;
      const effMinW = Math.min(ADVANCE_MIN_W, window.innerWidth - pad * 2);
      const effMinH = Math.min(ADVANCE_MIN_H, window.innerHeight - pad * 2);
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
      advanceHasCustomPos = true;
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
      advanceHasCustomPos = true;
      return;
    }

    const hoverDirs = detectAdvanceResizeDirs(e);
    const cur = CURSOR_MAP[hoverDirs] || "";
    card.style.cursor = cur;
    els.advanceTitlebar.style.cursor = cur;
  });

  card.addEventListener("pointerleave", () => {
    if (!dragState && !resizeState) {
      card.style.cursor = "";
      els.advanceTitlebar.style.cursor = "";
    }
  });

  const endAdvanceInteraction = (e) => {
    const activeDrag = dragState && e.pointerId === dragState.pointerId;
    const activeResize = resizeState && e.pointerId === resizeState.pointerId;
    if (!activeDrag && !activeResize) return;
    card.classList.remove("is-dragging", "is-resizing");
    card.style.cursor = "";
    els.advanceTitlebar.style.cursor = "";
    try {
      card.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    dragState = null;
    resizeState = null;
  };

  card.addEventListener("pointerup", endAdvanceInteraction);
  card.addEventListener("pointercancel", endAdvanceInteraction);
  window.addEventListener("resize", () => {
    if (els.advanceModal && !els.advanceModal.classList.contains("hidden")) {
      clampAdvanceWindow();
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
    if (window.HWCustomFonts && window.HWCustomFonts.isOpen()) {
      window.HWCustomFonts.closeModal();
    } else if (els.downloadProgressModal && !els.downloadProgressModal.classList.contains("hidden")) {
      cancelActiveDownload();
    } else if (els.alertModal && !els.alertModal.classList.contains("hidden")) {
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
    } else if (els.randcapsModal && !els.randcapsModal.classList.contains("hidden")) {
      closeRandcapsModal();
    } else if (els.advanceModal && !els.advanceModal.classList.contains("hidden")) {
      closeAdvanceModal();
    } else if (els.moreFontsModal && !els.moreFontsModal.classList.contains("hidden")) {
      closeMoreFontsModal();
    } else if (!els.guideModal.classList.contains("hidden")) {
      closeGuideModal();
    } else if (!els.downloadModal.classList.contains("hidden")) {
      closeDownloadModal();
    } else if (state.tipexMode) {
      setTipexMode(false);
    } else if (state.selectedEmbedToken) {
      selectEmbeddedImage(null);
    }
  } else if ((e.key === "Delete" || e.key === "Backspace") && state.selectedEmbedToken) {
    const tag = document.activeElement && document.activeElement.tagName;
    const isEditable =
      tag === "INPUT" ||
      tag === "TEXTAREA" ||
      (document.activeElement && document.activeElement.isContentEditable);
    if (!isEditable) {
      e.preventDefault();
      removeEmbeddedImageFromPage(state.selectedEmbedPageId || state.activePageId, state.selectedEmbedToken);
    }
  } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "z") {
    const tag = document.activeElement && document.activeElement.tagName;
    const isEditable =
      tag === "INPUT" ||
      tag === "TEXTAREA" ||
      (document.activeElement && document.activeElement.isContentEditable);
    if (!isEditable && state.tipexMode) {
      const activeP = getActivePage();
      if (activeP && Array.isArray(activeP.tipexStrokes) && activeP.tipexStrokes.length > 0) {
        e.preventDefault();
        undoTipexStroke(activeP.id);
      }
    }
  }
});

// ── Tipe-X Kertas Controller (Dispenser Cursor, Shooter Reticle, Mouse & Touchpad 2-Finger) ──

function serializeTipexStrokes(page) {
  const arr = page && Array.isArray(page.tipexStrokes) ? page.tipexStrokes : [];
  if (!arr.length) return "[]";
  return JSON.stringify(arr);
}

function getTipexWidthRatioForPage(page) {
  const totalLines = page && Number.isFinite(page.totalLines) && page.totalLines >= 8 ? page.totalLines : 32;
  const base = Math.max(0.014, Math.min(0.031, 0.72 / totalLines));
  const scale =
    state.tipexWidthMode === "thin" ? 0.74 : state.tipexWidthMode === "wide" ? 1.38 : 1.0;
  return Math.max(0.008, Math.min(0.055, base * scale));
}

function hideTipexOverlayVisuals() {
  if (els.tipexCursorLayer) {
    els.tipexCursorLayer.classList.add("hidden");
    els.tipexCursorLayer.classList.remove("is-drawing");
  }
  if (els.tipexLiveStrip) {
    els.tipexLiveStrip.classList.add("hidden");
  }
}

function updateTipexUI(page = getActivePage()) {
  if (!els.tipexBox) return;
  const p = page || getActivePage();
  const hasPaper = Boolean(p && (p.paperId || p.file));
  const strokes = p && Array.isArray(p.tipexStrokes) ? p.tipexStrokes : [];
  const count = strokes.length;

  if (!hasPaper && state.tipexMode) {
    state.tipexMode = false;
    document.body.classList.remove("tipex-mode-active");
    hideTipexOverlayVisuals();
  }

  const active = Boolean(state.tipexMode && hasPaper);
  els.tipexBox.classList.toggle("is-active", active);
  els.tipexBox.classList.toggle("has-strokes", count > 0);

  if (els.btnTipexToggle) {
    els.btnTipexToggle.disabled = !hasPaper;
    els.btnTipexToggle.setAttribute("aria-pressed", active ? "true" : "false");
  }
  if (els.tipexStatusBadge) {
    els.tipexStatusBadge.textContent = active ? "AKTIF" : count > 0 ? `${count} pita` : "OFF";
  }
  if (els.tipexSubLabel) {
    if (active) {
      els.tipexSubLabel.textContent =
        count > 0
          ? `${count} pita · Seret lagi di kertas`
          : "Arahkan shooter & seret di kertas";
    } else if (count > 0) {
      els.tipexSubLabel.textContent = `${count} pita putih di bawah tulisan`;
    } else {
      els.tipexSubLabel.textContent = "Tempel pita putih lurus di bawah teks";
    }
  }

  if (els.tipexToolsRow) {
    els.tipexToolsRow.classList.toggle("hidden", !active && count === 0);
  }
  if (els.tipexGestureHint) {
    els.tipexGestureHint.classList.toggle("hidden", !active);
  }
  if (els.tipexWidthGroup) {
    els.tipexWidthGroup.querySelectorAll(".pill").forEach((pill) => {
      pill.classList.toggle("active", pill.dataset.tipexWidth === state.tipexWidthMode);
    });
  }
  if (els.btnTipexUndo) {
    els.btnTipexUndo.disabled = count === 0;
  }
  if (els.btnTipexClear) {
    els.btnTipexClear.disabled = count === 0;
  }
}

function setTipexMode(enabled) {
  const page = getActivePage();
  const hasPaper = Boolean(page && (page.paperId || page.file));
  const next = Boolean(enabled && hasPaper);
  state.tipexMode = next;
  document.body.classList.toggle("tipex-mode-active", next);
  if (!next) {
    hideTipexOverlayVisuals();
  } else if (page && page.activeTab !== "result" && page.previews.result) {
    page.activeTab = "result";
    syncTabUI();
    renderActivePreview();
  }
  updateTipexUI(page);
}

function undoTipexStroke(pageId = null) {
  const page = getPageById(pageId || state.activePageId);
  if (!page || !Array.isArray(page.tipexStrokes) || page.tipexStrokes.length === 0) return;
  page.tipexStrokes.pop();
  updateTipexUI(getActivePage());
  if (page.paperId) {
    triggerLiveRenderForPage(page.id, 0);
  }
}

function clearTipexStrokes(pageId = null) {
  const page = getPageById(pageId || state.activePageId);
  if (!page || !Array.isArray(page.tipexStrokes) || page.tipexStrokes.length === 0) return;
  page.tipexStrokes = [];
  updateTipexUI(getActivePage());
  if (page.paperId) {
    triggerLiveRenderForPage(page.id, 0);
  }
}

(function setupTipexController() {
  if (!els.previewStage) return;

  if (els.btnTipexToggle) {
    els.btnTipexToggle.addEventListener("click", () => {
      setTipexMode(!state.tipexMode);
    });
  }
  if (els.tipexWidthGroup) {
    els.tipexWidthGroup.addEventListener("click", (e) => {
      const pill = e.target.closest(".pill[data-tipex-width]");
      if (!pill) return;
      const mode = pill.dataset.tipexWidth;
      if (mode === "thin" || mode === "medium" || mode === "wide") {
        state.tipexWidthMode = mode;
        updateTipexUI(getActivePage());
      }
    });
  }
  if (els.btnTipexUndo) {
    els.btnTipexUndo.addEventListener("click", () => undoTipexStroke());
  }
  if (els.btnTipexClear) {
    els.btnTipexClear.addEventListener("click", () => clearTipexStrokes());
  }

  let pointerSession = null;

  const clampNum = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const round4 = (v) => Math.round(v * 10000) / 10000;

  function resolveTipexTargetFromElement(node) {
    if (!node || !(node instanceof Element)) return null;
    if (node.id === "preview-img" && !node.classList.contains("hidden")) {
      const page = getActivePage();
      if (page && page.paperId) return { img: node, page };
      return null;
    }
    const cardImg = node.classList.contains("preview-card-img") ? node : null;
    if (cardImg) {
      const card = cardImg.closest(".preview-page-card[data-page-id]");
      const page = card ? getPageById(card.dataset.pageId) : null;
      if (page && page.paperId) return { img: cardImg, page };
    }
    return null;
  }

  function resolveTipexTargetAtPoint(clientX, clientY) {
    const el = document.elementFromPoint(clientX, clientY);
    const direct = resolveTipexTargetFromElement(el);
    if (direct) return direct;
    // Fallback cek bounding box gambar pratinjau yang aktif
    if (state.pages.length <= 1 && els.previewImg && !els.previewImg.classList.contains("hidden")) {
      const r = els.previewImg.getBoundingClientRect();
      if (clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) {
        const page = getActivePage();
        if (page && page.paperId) return { img: els.previewImg, page };
      }
    } else if (els.previewStack) {
      const imgs = els.previewStack.querySelectorAll("img.preview-card-img");
      for (const img of imgs) {
        const r = img.getBoundingClientRect();
        if (clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) {
          const card = img.closest(".preview-page-card[data-page-id]");
          const page = card ? getPageById(card.dataset.pageId) : null;
          if (page && page.paperId) return { img, page };
        }
      }
    }
    return null;
  }

  function computeTapePxHeight(rect, wRatio) {
    return Math.max(10, Math.min(68, Math.round(wRatio * Math.max(1, rect.height))));
  }

  function positionTipexCursor(clientX, clientY, tapePxH, angleDeg = 0, isDrawing = false) {
    if (!els.tipexCursorLayer) return;
    if (els.tipexShooter) {
      els.tipexShooter.style.setProperty("--tipex-h", `${tapePxH}px`);
      els.tipexShooter.style.transform = `translate(-1px, -50%) rotate(${angleDeg.toFixed(2)}deg)`;
    }
    els.tipexCursorLayer.style.transform = `translate3d(${clientX.toFixed(1)}px, ${clientY.toFixed(1)}px, 0)`;
    els.tipexCursorLayer.classList.toggle("is-drawing", Boolean(isDrawing));
    els.tipexCursorLayer.classList.remove("hidden");
  }

  function renderTipexLiveStrip(x0, y0, x1, y1, tapePxH) {
    if (!els.tipexLiveStrip) return;
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = Math.hypot(dx, dy);
    if (len < 3) {
      els.tipexLiveStrip.classList.add("hidden");
      return;
    }
    const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
    els.tipexLiveStrip.style.width = `${len.toFixed(1)}px`;
    els.tipexLiveStrip.style.height = `${tapePxH}px`;
    els.tipexLiveStrip.style.transform = `translate3d(${x0.toFixed(1)}px, ${(y0 - tapePxH / 2).toFixed(1)}px, 0) rotate(${angleDeg.toFixed(2)}deg)`;
    els.tipexLiveStrip.classList.remove("hidden");
  }

  function createDragSession(target, startClientX, startClientY) {
    const rect = target.img.getBoundingClientRect();
    const wRatio = getTipexWidthRatioForPage(target.page);
    const tapePxH = computeTapePxHeight(rect, wRatio);
    const sx = clampNum(startClientX, rect.left, rect.right);
    const sy = clampNum(startClientY, rect.top, rect.bottom);
    return {
      img: target.img,
      page: target.page,
      rect,
      wRatio,
      tapePxH,
      startX: sx,
      startY: sy,
      rawX: sx,
      rawY: sy,
      endX: sx,
      endY: sy,
      angleDeg: 0,
      hasMoved: false,
    };
  }

  function updateDragSessionEndpoint(session, rawClientX, rawClientY, shiftKey = false) {
    const r = session.rect;
    const cx = clampNum(rawClientX, r.left, r.right);
    const cy = shiftKey ? session.startY : clampNum(rawClientY, r.top, r.bottom);
    session.rawX = cx;
    session.rawY = cy;

    // Anti-jitter EMA stabilization agar gerak selalu lurus bebas getar di sudut mana pun
    const rawDist = Math.hypot(cx - session.startX, cy - session.startY);
    if (!session.hasMoved || rawDist < 8) {
      session.endX = cx;
      session.endY = cy;
    } else {
      const alpha = 0.36;
      session.endX = session.endX + (cx - session.endX) * alpha;
      session.endY = session.endY + (cy - session.endY) * alpha;
    }
    session.hasMoved = true;

    const dx = session.endX - session.startX;
    const dy = session.endY - session.startY;
    const dist = Math.hypot(dx, dy);
    session.angleDeg = dist >= 4 ? (Math.atan2(dy, dx) * 180) / Math.PI : 0;

    renderTipexLiveStrip(session.startX, session.startY, session.endX, session.endY, session.tapePxH);
    positionTipexCursor(session.endX, session.endY, session.tapePxH, session.angleDeg, true);
  }

  function commitDragSession(session) {
    if (els.tipexLiveStrip) els.tipexLiveStrip.classList.add("hidden");
    if (!session || !session.page) return false;

    const r = session.rect;
    if (r.width <= 4 || r.height <= 4) return false;

    // Gunakan endpoint stabil yang lurus sempurna (x0,y0 -> x1,y1)
    const pxLen = Math.hypot(session.endX - session.startX, session.endY - session.startY);
    if (pxLen < 6) return false;

    const x0 = clampNum((session.startX - r.left) / r.width, 0, 1);
    const y0 = clampNum((session.startY - r.top) / r.height, 0, 1);
    const x1 = clampNum((session.endX - r.left) / r.width, 0, 1);
    const y1 = clampNum((session.endY - r.top) / r.height, 0, 1);
    if (Math.hypot(x1 - x0, y1 - y0) < 0.005) return false;

    const page = getPageById(session.page.id);
    if (!page || !page.paperId) return false;
    if (!Array.isArray(page.tipexStrokes)) page.tipexStrokes = [];
    if (page.tipexStrokes.length >= 120) {
      page.tipexStrokes.shift();
    }
    page.tipexStrokes.push({
      x0: round4(x0),
      y0: round4(y0),
      x1: round4(x1),
      y1: round4(y1),
      w: round4(session.wRatio),
    });

    page.activeTab = "result";
    suppressPreviewCardClickUntil = Date.now() + 200;
    if (page.id === state.activePageId) {
      syncTabUI();
    }
    updateTipexUI(getActivePage());
    triggerLiveRenderForPage(page.id, 0);
    return true;
  }

  function cancelAllTipexSessions() {
    pointerSession = null;
    if (els.tipexLiveStrip) els.tipexLiveStrip.classList.add("hidden");
    if (els.tipexCursorLayer) els.tipexCursorLayer.classList.remove("is-drawing");
  }

  // Hover tracking untuk Dispenser Cursor + Shooter Reticle
  els.previewStage.addEventListener("pointermove", (e) => {
    if (!state.tipexMode) return;
    if (pointerSession) return;
    const target = resolveTipexTargetAtPoint(e.clientX, e.clientY);
    if (!target) {
      if (els.tipexCursorLayer) els.tipexCursorLayer.classList.add("hidden");
      return;
    }
    const rect = target.img.getBoundingClientRect();
    const wRatio = getTipexWidthRatioForPage(target.page);
    const tapePxH = computeTapePxHeight(rect, wRatio);
    positionTipexCursor(e.clientX, e.clientY, tapePxH, 0, false);
  });

  els.previewStage.addEventListener("pointerleave", () => {
    if (!pointerSession) {
      if (els.tipexCursorLayer) els.tipexCursorLayer.classList.add("hidden");
    }
  });

  // Mouse klik kiri + seret, serta Touchpad tap 1 jari 2× lalu tahan + seret (keduanya button 0)
  els.previewStage.addEventListener("pointerdown", (e) => {
    if (!state.tipexMode) return;
    if (e.button !== 0) return;
    const target = resolveTipexTargetAtPoint(e.clientX, e.clientY);
    if (!target) return;

    e.preventDefault();
    e.stopPropagation();

    pointerSession = createDragSession(target, e.clientX, e.clientY);
    pointerSession.pointerId = e.pointerId;
    positionTipexCursor(pointerSession.startX, pointerSession.startY, pointerSession.tapePxH, 0, true);
  });

  window.addEventListener("pointermove", (e) => {
    if (!pointerSession || e.pointerId !== pointerSession.pointerId) return;
    updateDragSessionEndpoint(pointerSession, e.clientX, e.clientY, e.shiftKey);
  });

  const finishPointerDrag = (e) => {
    if (!pointerSession || e.pointerId !== pointerSession.pointerId) return;
    const session = pointerSession;
    pointerSession = null;
    if (e.type !== "pointercancel") {
      updateDragSessionEndpoint(session, e.clientX, e.clientY, e.shiftKey);
      commitDragSession(session);
    } else if (els.tipexLiveStrip) {
      els.tipexLiveStrip.classList.add("hidden");
    }
    if (state.tipexMode) {
      const hoverTarget = resolveTipexTargetAtPoint(e.clientX, e.clientY);
      if (hoverTarget) {
        const r = hoverTarget.img.getBoundingClientRect();
        const tapePxH = computeTapePxHeight(r, getTipexWidthRatioForPage(hoverTarget.page));
        positionTipexCursor(e.clientX, e.clientY, tapePxH, 0, false);
      } else {
        hideTipexOverlayVisuals();
      }
    } else {
      hideTipexOverlayVisuals();
    }
  };
  window.addEventListener("pointerup", finishPointerDrag);
  window.addEventListener("pointercancel", finishPointerDrag);

  window.addEventListener("blur", cancelAllTipexSessions);
})();

// ── Inline Embedded Image Controller (+ Gambar, [namafile], 4-Corner Resize, Move X, Rotate) ──

const EMBED_ALLOWED_MIMES = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
  "image/gif",
  "image/bmp",
]);
const EMBED_ALLOWED_EXT_RE = /\.(png|jpe?g|webp|gif|bmp)$/i;
const EMBED_MAX_BYTES = 25 * 1024 * 1024;

let embedUploadSource = "inline";
let embedUploadPageId = null;
let embedUploadSelStart = null;
let embedUploadSelEnd = null;
let embedActiveDrag = null;

function getEmbedImagesPayloadList() {
  const map = state.embeddedImages || {};
  const list = [];
  Object.values(map).forEach((item) => {
    if (!item || !item.token || !item.imageId) return;
    list.push({
      token: item.token,
      image_id: item.imageId,
      x_offset: Number.isFinite(item.xOffset) ? item.xOffset : 0.5,
      width_ratio: Number.isFinite(item.widthRatio) ? item.widthRatio : 0.42,
      height_ratio: Number.isFinite(item.heightRatio) ? item.heightRatio : 0.0,
      rotation: Number.isFinite(item.rotation) ? item.rotation : 0.0,
    });
  });
  return list;
}

function serializeEmbedImagesJson() {
  const list = getEmbedImagesPayloadList();
  return list.length ? JSON.stringify(list) : "[]";
}

function buildUniqueEmbedToken(rawFileName) {
  const base = String(rawFileName || "gambar.png")
    .replace(/[\[\]\r\n\t<>:"/\\|?*]+/g, "_")
    .trim() || "gambar.png";
  const first = `[${base}]`;
  if (!state.embeddedImages[first]) return first;
  const dotIdx = base.lastIndexOf(".");
  const stem = dotIdx > 0 ? base.slice(0, dotIdx) : base;
  const ext = dotIdx > 0 ? base.slice(dotIdx) : "";
  for (let n = 2; n <= 99; n++) {
    const cand = `[${stem} (${n})${ext}]`;
    if (!state.embeddedImages[cand]) return cand;
  }
  return `[${stem}_${Date.now()}${ext}]`;
}

function verifyFileDecodesAsImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      if (img.naturalWidth >= 2 && img.naturalHeight >= 2) {
        resolve({ url, width: img.naturalWidth, height: img.naturalHeight });
      } else {
        URL.revokeObjectURL(url);
        reject(new Error("Dimensi gambar tidak valid."));
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("File rusak atau bukan gambar yang valid."));
    };
    img.src = url;
  });
}

function selectEmbeddedImage(token, pageId = null) {
  state.selectedEmbedToken = token || null;
  state.selectedEmbedPageId = token ? (pageId || state.activePageId) : null;
  syncEmbedOverlayBoxes();
}

function removeEmbeddedImageFromPage(pageId, token) {
  const page = getPageById(pageId || state.activePageId);
  if (!page || !token) return;
  const lines = String(page.text || "").replace(/\r\n/g, "\n").split("\n");
  let removed = false;
  const nextLines = [];
  for (const ln of lines) {
    const stripped = ln.replace(/^[ \t]*(?:\[indent[ \t]+\d+\][ \t]*)*/i, "").trim();
    if (!removed && stripped === token) {
      removed = true;
      continue;
    }
    nextLines.push(ln);
  }
  if (!removed) return;
  const nextText = nextLines.join("\n");
  selectEmbeddedImage(null);
  if (page.id === state.activePageId) {
    handleTextChange(nextText, isTextEditorOpen() ? "popup" : "inline");
  } else {
    page.text = nextText;
    page._renderGen = (page._renderGen || 0) + 1;
    if (page.paperId) triggerLiveRenderForPage(page.id, 0);
  }
}

function getPreviewImgElementForPage(page) {
  if (!page) return null;
  if (state.pages.length <= 1) {
    if (page.id === state.activePageId && els.previewImg && !els.previewImg.classList.contains("hidden")) {
      return els.previewImg;
    }
    return null;
  }
  if (!els.previewStack) return null;
  const card = els.previewStack.querySelector(`.preview-page-card[data-page-id="${page.id}"]`);
  return card ? card.querySelector("img.preview-card-img") : null;
}

function syncEmbedOverlayBoxes() {
  if (!els.embedOverlayLayer || !els.previewStage) return;
  if (embedActiveDrag) return;

  const stageRect = els.previewStage.getBoundingClientRect();
  if (stageRect.width <= 0 || stageRect.height <= 0) {
    els.embedOverlayLayer.innerHTML = "";
    return;
  }
  const scrollL = els.previewStage.scrollLeft || 0;
  const scrollT = els.previewStage.scrollTop || 0;

  const targetPages = state.pages.length > 1 ? state.pages : [getActivePage()];
  const frag = document.createDocumentFragment();
  let stillHasSelected = false;

  targetPages.forEach((page) => {
    if (!page || page.activeTab !== "result") return;
    const placements = Array.isArray(page.imagePlacements) ? page.imagePlacements : [];
    if (!placements.length) return;
    const imgEl = getPreviewImgElementForPage(page);
    if (!imgEl) return;
    const imgRect = imgEl.getBoundingClientRect();
    if (imgRect.width < 20 || imgRect.height < 20) return;

    const imgOffX = imgRect.left - stageRect.left + scrollL;
    const imgOffY = imgRect.top - stageRect.top + scrollT;

    placements.forEach((pl) => {
      const asset = state.embeddedImages[pl.token];
      const isSelected =
        state.selectedEmbedToken === pl.token &&
        (!state.selectedEmbedPageId || state.selectedEmbedPageId === page.id);
      if (isSelected) stillHasSelected = true;

      const cxPx = imgOffX + pl.cx * imgRect.width;
      const cyPx = imgOffY + pl.cy * imgRect.height;
      const wPx = Math.max(18, pl.w * imgRect.width);
      const hPx = Math.max(18, pl.h * imgRect.height);
      const rotDeg = Number(pl.rotation || 0);

      const box = document.createElement("div");
      box.className = `embed-box${isSelected ? " is-selected" : ""}`;
      box.dataset.token = pl.token;
      box.dataset.pageId = page.id;
      box.style.left = `${cxPx.toFixed(1)}px`;
      box.style.top = `${cyPx.toFixed(1)}px`;
      box.style.width = `${wPx.toFixed(1)}px`;
      box.style.height = `${hPx.toFixed(1)}px`;
      box.style.transform = `translate(-50%, -50%) rotate(${rotDeg.toFixed(2)}deg)`;
      box.title = `${pl.token} · Geser kanan/kiri, tarik 4 sudut untuk ubah ukuran, atau putar`;

      // Ghost image untuk pratinjau mulus 60fps saat sedang drag/resize/putar
      if (asset && asset.previewUrl) {
        const ghost = document.createElement("img");
        ghost.className = "embed-drag-ghost";
        ghost.src = asset.previewUrl;
        ghost.alt = "";
        ghost.draggable = false;
        box.appendChild(ghost);
      }

      const hoverTag = document.createElement("span");
      hoverTag.className = "embed-hover-tag";
      hoverTag.textContent = (asset && asset.fileName) || pl.token.slice(1, -1);
      box.appendChild(hoverTag);

      // 4 corner resize handles
      ["nw", "ne", "sw", "se"].forEach((corner) => {
        const hEl = document.createElement("span");
        hEl.className = `embed-handle h-${corner}`;
        hEl.dataset.embedHandle = corner;
        hEl.title = "Tarik sudut untuk ubah ukuran gambar";
        box.appendChild(hEl);
      });

      // Top rotate handle
      const stem = document.createElement("span");
      stem.className = "embed-rotate-stem";
      box.appendChild(stem);

      const rotBtn = document.createElement("button");
      rotBtn.type = "button";
      rotBtn.className = "embed-rotate-handle";
      rotBtn.dataset.embedRotate = "1";
      rotBtn.title = "Tarik untuk memutar gambar";
      rotBtn.setAttribute("aria-label", "Putar gambar");
      rotBtn.innerHTML = `<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 8a5 5 0 1 1-1.35-3.42"/><polyline points="13 2.5 13 5.2 10.3 5.2"/></svg>`;
      box.appendChild(rotBtn);

      // Bottom HUD pill (counter-rotated so text always reads upright)
      const hud = document.createElement("div");
      hud.className = "embed-hud";
      hud.style.transform = `translateX(-50%) rotate(${(-rotDeg).toFixed(2)}deg)`;

      const meta = document.createElement("span");
      meta.className = "embed-hud-meta";
      const roundedDeg = Math.round(rotDeg);
      meta.textContent = `${pl.lines_consumed} baris${roundedDeg !== 0 ? ` · ${roundedDeg}°` : ""}`;
      hud.appendChild(meta);

      if (Math.abs(rotDeg) >= 0.5) {
        const resetBtn = document.createElement("button");
        resetBtn.type = "button";
        resetBtn.className = "embed-hud-btn";
        resetBtn.dataset.embedResetRot = "1";
        resetBtn.textContent = "0°";
        resetBtn.title = "Luruskan sudut rotasi ke 0°";
        hud.appendChild(resetBtn);
      }

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "embed-hud-btn embed-hud-btn--danger";
      delBtn.dataset.embedDelete = "1";
      delBtn.textContent = "Hapus";
      delBtn.title = "Hapus gambar ini dari kertas & editor";
      hud.appendChild(delBtn);

      box.appendChild(hud);
      frag.appendChild(box);
    });
  });

  if (state.selectedEmbedToken && !stillHasSelected) {
    state.selectedEmbedToken = null;
    state.selectedEmbedPageId = null;
  }

  els.embedOverlayLayer.innerHTML = "";
  els.embedOverlayLayer.appendChild(frag);
}

(function setupEmbeddedImageController() {
  function openEmbedPicker(source) {
    const page = getActivePage();
    if (!page || (!page.file && !page.paperId)) {
      showError("Unggah foto kertas terlebih dahulu sebelum menyisipkan gambar.");
      return;
    }
    if (state.tipexMode) setTipexMode(false);
    const refEl = source === "popup" ? els.textEditorTextarea : els.textInput;
    embedUploadSource = source;
    embedUploadPageId = page.id;
    embedUploadSelStart = refEl && Number.isFinite(refEl.selectionStart) ? refEl.selectionStart : (page.text || "").length;
    embedUploadSelEnd = refEl && Number.isFinite(refEl.selectionEnd) ? refEl.selectionEnd : embedUploadSelStart;
    if (els.embedImageInput) {
      els.embedImageInput.value = "";
      els.embedImageInput.click();
    }
  }

  if (els.btnInsertImageInline) {
    els.btnInsertImageInline.addEventListener("mousedown", (e) => e.preventDefault());
    els.btnInsertImageInline.addEventListener("click", () => openEmbedPicker("inline"));
  }
  if (els.btnInsertImagePopup) {
    els.btnInsertImagePopup.addEventListener("mousedown", (e) => e.preventDefault());
    els.btnInsertImagePopup.addEventListener("click", () => openEmbedPicker("popup"));
  }

  if (els.embedImageInput) {
    els.embedImageInput.addEventListener("change", async () => {
      const file = els.embedImageInput.files && els.embedImageInput.files[0];
      els.embedImageInput.value = "";
      if (!file) return;

      // Pengaman ketat sisi klien: hanya gambar raster sah (tolak PDF, DOC, TXT, SVG, dll.)
      const mime = String(file.type || "").toLowerCase();
      const name = String(file.name || "");
      const mimeOk = mime ? EMBED_ALLOWED_MIMES.has(mime) : EMBED_ALLOWED_EXT_RE.test(name);
      const extOk = EMBED_ALLOWED_EXT_RE.test(name) || EMBED_ALLOWED_MIMES.has(mime);
      if (!mimeOk || !extOk || mime.includes("svg") || /\.svg$/i.test(name)) {
        showError("Hanya file gambar (PNG, JPG, WEBP, GIF, BMP) yang dapat dimasukkan ke kertas.");
        return;
      }
      if (file.size > EMBED_MAX_BYTES) {
        showError("Ukuran gambar maksimal 25 MB.");
        return;
      }

      let decoded;
      try {
        decoded = await verifyFileDecodesAsImage(file);
      } catch (err) {
        showError(err.message || "File bukan gambar yang valid.");
        return;
      }

      const btnRef = embedUploadSource === "popup" ? els.btnInsertImagePopup : els.btnInsertImageInline;
      setButtonLoading(btnRef, true, "Mengunggah...");
      try {
        const fd = new FormData();
        fd.append("file", file);
        const res = await fetch("/api/embed-images/upload", { method: "POST", body: fd });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          URL.revokeObjectURL(decoded.url);
          throw new Error(data.detail || "Gagal mengunggah gambar.");
        }

        const token = buildUniqueEmbedToken(data.file_name || file.name);
        state.embeddedImages[token] = {
          token,
          imageId: data.image_id,
          fileName: data.file_name || file.name,
          naturalW: data.width || decoded.width,
          naturalH: data.height || decoded.height,
          hasTransparency: Boolean(data.has_transparency),
          previewUrl: decoded.url,
          xOffset: 0.5,
          widthRatio: Number.isFinite(data.default_width_ratio) ? data.default_width_ratio : 0.42,
          heightRatio: 0.0,
          rotation: 0.0,
        };

        // Pastikan halaman target aktif & sisipkan [namafile] tepat di baris kursor
        const targetPage = getPageById(embedUploadPageId) || getActivePage();
        if (targetPage && targetPage.id !== state.activePageId) {
          selectPage(targetPage.id, { scrollRight: false });
        }
        const targetEl = embedUploadSource === "popup" && isTextEditorOpen() ? els.textEditorTextarea : els.textInput;
        const cur = (targetEl && targetEl.value) || "";
        const s = Math.max(0, Math.min(cur.length, embedUploadSelStart !== null ? embedUploadSelStart : cur.length));
        const e = Math.max(s, Math.min(cur.length, embedUploadSelEnd !== null ? embedUploadSelEnd : s));

        const before = cur.slice(0, s);
        const after = cur.slice(e);
        const lineStartIdx = before.lastIndexOf("\n") + 1;
        const textBeforeOnLine = before.slice(lineStartIdx).replace(/^[ \t]*(?:\[indent[ \t]+\d+\][ \t]*)*/i, "").trim();
        const nextNlIdx = after.indexOf("\n");
        const textAfterOnLine = (nextNlIdx === -1 ? after : after.slice(0, nextNlIdx)).trim();

        const leadNl = textBeforeOnLine.length > 0 ? "\n" : "";
        const trailNl = after.length === 0 ? "\n" : textAfterOnLine.length > 0 ? "\n" : after.startsWith("\n") ? "" : "\n";
        const snippet = `${leadNl}${token}${trailNl}`;

        state.selectedEmbedToken = token;
        state.selectedEmbedPageId = targetPage ? targetPage.id : state.activePageId;

        if (targetEl) {
          try {
            targetEl.setSelectionRange(s, e);
          } catch {
            /* ignore */
          }
          insertTextAtCursor(targetEl, snippet, embedUploadSource === "popup" && isTextEditorOpen() ? "popup" : "inline");
          targetEl.focus();
        }
      } catch (err) {
        showError(err.message || "Gagal menyisipkan gambar.");
      } finally {
        setButtonLoading(btnRef, false);
        if (btnRef) btnRef.disabled = false;
      }
    });
  }

  // Re-sync overlay saat gambar preview selesai load / scroll / resize
  if (els.previewImg) {
    els.previewImg.addEventListener("load", () => syncEmbedOverlayBoxes());
  }
  window.addEventListener("resize", () => syncEmbedOverlayBoxes());

  // Klik di luar gambar preview -> batal pilih box transform (biarkan tetap terpilih saat menutup modal Editor Teks)
  document.addEventListener("pointerdown", (e) => {
    if (!state.selectedEmbedToken) return;
    if (e.target.closest(".embed-box, #text-editor-modal")) return;
    selectEmbeddedImage(null);
  });

  if (!els.embedOverlayLayer) return;

  els.embedOverlayLayer.addEventListener("pointerdown", (e) => {
    if (state.tipexMode) return;
    const box = e.target.closest(".embed-box");
    if (!box) return;
    const token = box.dataset.token;
    const pageId = box.dataset.pageId;
    const page = getPageById(pageId);
    const asset = state.embeddedImages[token];
    if (!page || !asset) return;

    // Tombol cepat pada HUD (Reset 0° / Hapus)
    if (e.target.closest("[data-embed-reset-rot]")) {
      e.preventDefault();
      e.stopPropagation();
      asset.rotation = 0;
      triggerLiveRenderForPage(page.id, 0);
      return;
    }
    if (e.target.closest("[data-embed-delete]")) {
      e.preventDefault();
      e.stopPropagation();
      removeEmbeddedImageFromPage(page.id, token);
      return;
    }

    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    const placement = (page.imagePlacements || []).find((p) => p.token === token);
    const imgEl = getPreviewImgElementForPage(page);
    if (!placement || !imgEl) return;

    const imgRect = imgEl.getBoundingClientRect();
    const stageRect = els.previewStage.getBoundingClientRect();
    const scrollL = els.previewStage.scrollLeft || 0;
    const scrollT = els.previewStage.scrollTop || 0;
    const imgOffX = imgRect.left - stageRect.left + scrollL;
    const imgOffY = imgRect.top - stageRect.top + scrollT;

    // Aktifkan seleksi langsung pada DOM box ini (tanpa rebuild DOM di tengah drag)
    state.selectedEmbedToken = token;
    state.selectedEmbedPageId = page.id;
    els.embedOverlayLayer.querySelectorAll(".embed-box").forEach((b) => {
      b.classList.toggle("is-selected", b === box);
    });

    const handleCorner = e.target.closest("[data-embed-handle]")?.dataset.embedHandle || null;
    const isRotate = Boolean(e.target.closest("[data-embed-rotate]"));
    const mode = isRotate ? "rotate" : handleCorner ? "resize" : "move";

    const boxLeft = parseFloat(box.style.left) || 0;
    const boxTop = parseFloat(box.style.top) || 0;
    const boxW = parseFloat(box.style.width) || 40;
    const boxH = parseFloat(box.style.height) || 40;
    const startRot = Number(asset.rotation || 0);
    const lineSpanPx = Math.max(20, (placement.x_max - placement.x_min) * imgRect.width);
    const xMinStagePx = imgOffX + placement.x_min * imgRect.width;
    const yTopStagePx = imgOffY + placement.y_top * imgRect.height;

    const cxScreen = stageRect.left - scrollL + boxLeft;
    const cyScreen = stageRect.top - scrollT + boxTop;
    const startRad = (startRot * Math.PI) / 180;
    const startDx = e.clientX - cxScreen;
    const startDy = e.clientY - cyScreen;
    const startLocalX = startDx * Math.cos(-startRad) - startDy * Math.sin(-startRad);
    const startLocalY = startDx * Math.sin(-startRad) + startDy * Math.cos(-startRad);

    embedActiveDrag = {
      pointerId: e.pointerId,
      mode,
      corner: handleCorner,
      box,
      pageId: page.id,
      token,
      asset,
      placement,
      imgRect,
      stageRect,
      scrollL,
      scrollT,
      lineSpanPx,
      xMinStagePx,
      yTopStagePx,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startBoxLeft: boxLeft,
      startBoxTop: boxTop,
      startBoxW: boxW,
      startBoxH: boxH,
      aspect: boxH / Math.max(boxW, 1),
      startXOffset: Number.isFinite(asset.xOffset) ? asset.xOffset : 0.5,
      startWidthRatio: Number.isFinite(asset.widthRatio) ? asset.widthRatio : 0.42,
      startRot,
      startLocalAbsX: Math.max(12, Math.abs(startLocalX)),
      startLocalAbsY: Math.max(12, Math.abs(startLocalY)),
      nextXOffset: Number.isFinite(asset.xOffset) ? asset.xOffset : 0.5,
      nextWidthRatio: Number.isFinite(asset.widthRatio) ? asset.widthRatio : 0.42,
      nextRot: startRot,
      moved: false,
    };
  });

  window.addEventListener("pointermove", (e) => {
    if (!embedActiveDrag || e.pointerId !== embedActiveDrag.pointerId) return;
    const d = embedActiveDrag;
    const dx = e.clientX - d.startClientX;
    const dy = e.clientY - d.startClientY;
    if (!d.moved && Math.hypot(dx, dy) > 3) {
      d.moved = true;
      d.box.classList.add("is-dragging");
    }
    if (!d.moved) return;

    const hudMeta = d.box.querySelector(".embed-hud-meta");
    const hudEl = d.box.querySelector(".embed-hud");

    if (d.mode === "move") {
      // Geser KANAN–KIRI saja (vertikal tetap di baris editor; Enter di editor untuk turun)
      const rad = (d.startRot * Math.PI) / 180;
      const rotW = d.startBoxW * Math.abs(Math.cos(rad)) + d.startBoxH * Math.abs(Math.sin(rad));
      const availX = Math.max(1, d.lineSpanPx - rotW);
      const nextXOff = Math.max(0, Math.min(1, d.startXOffset + dx / availX));
      d.nextXOffset = Math.round(nextXOff * 10000) / 10000;
      const newLeft = d.xMinStagePx + nextXOff * Math.max(0, d.lineSpanPx - rotW) + rotW * 0.5;
      d.box.style.left = `${newLeft.toFixed(1)}px`;
      if (hudMeta) {
        hudMeta.textContent = `Geser X ${Math.round(nextXOff * 100)}% · Enter utk turun`;
      }
    } else if (d.mode === "resize") {
      // Tarik 4 sudut secara proporsional (jaga puncak atas tetap di baris editor)
      const cxScreen = d.stageRect.left - d.scrollL + d.startBoxLeft;
      const cyScreen = d.stageRect.top - d.scrollT + d.startBoxTop;
      const rad = (d.startRot * Math.PI) / 180;
      const vx = e.clientX - cxScreen;
      const vy = e.clientY - cyScreen;
      const lx = vx * Math.cos(-rad) - vy * Math.sin(-rad);
      const ly = vx * Math.sin(-rad) + vy * Math.cos(-rad);

      const signX = d.corner === "nw" || d.corner === "sw" ? -1 : 1;
      const signY = d.corner === "nw" || d.corner === "ne" ? -1 : 1;
      const projX = (lx * signX) / d.startLocalAbsX;
      const projY = (ly * signY) / d.startLocalAbsY;
      const rawScale = Math.max(0.2, Math.max(projX, projY));
      const nextWR = Math.max(0.08, Math.min(0.96, d.startWidthRatio * rawScale));
      d.nextWidthRatio = Math.round(nextWR * 10000) / 10000;

      const scaleApplied = nextWR / Math.max(d.startWidthRatio, 0.01);
      const newW = Math.max(18, d.startBoxW * scaleApplied);
      const newH = Math.max(18, d.startBoxH * scaleApplied);
      const rotW = newW * Math.abs(Math.cos(rad)) + newH * Math.abs(Math.sin(rad));
      const rotH = newW * Math.abs(Math.sin(rad)) + newH * Math.abs(Math.cos(rad));
      const newLeft = d.xMinStagePx + d.startXOffset * Math.max(0, d.lineSpanPx - rotW) + rotW * 0.5;
      const newTop = d.yTopStagePx + rotH * 0.5;

      d.box.style.width = `${newW.toFixed(1)}px`;
      d.box.style.height = `${newH.toFixed(1)}px`;
      d.box.style.left = `${newLeft.toFixed(1)}px`;
      d.box.style.top = `${newTop.toFixed(1)}px`;
      if (hudMeta) {
        const estLines = Math.max(1, Math.ceil((d.placement.lines_consumed || 3) * scaleApplied));
        hudMeta.textContent = `~${estLines} baris · ${Math.round(nextWR * 100)}%`;
      }
    } else if (d.mode === "rotate") {
      const cxScreen = d.stageRect.left - d.scrollL + d.startBoxLeft;
      const cyScreen = d.stageRect.top - d.scrollT + d.startBoxTop;
      let deg = (Math.atan2(e.clientY - cyScreen, e.clientX - cxScreen) * 180) / Math.PI + 90;
      while (deg > 180) deg -= 360;
      while (deg < -180) deg += 360;
      if (!e.altKey) {
        for (const snap of [0, 90, -90, 180, -180]) {
          if (Math.abs(deg - snap) <= 2.5) {
            deg = snap === -180 ? 180 : snap;
            break;
          }
        }
      }
      d.nextRot = Math.round(deg * 10) / 10;
      d.box.style.transform = `translate(-50%, -50%) rotate(${d.nextRot.toFixed(1)}deg)`;
      if (hudEl) {
        hudEl.style.transform = `translateX(-50%) rotate(${(-d.nextRot).toFixed(1)}deg)`;
      }
      if (hudMeta) {
        hudMeta.textContent = `Putar ${Math.round(d.nextRot)}°`;
      }
    }
  });

  const finishEmbedDrag = (e) => {
    if (!embedActiveDrag || e.pointerId !== embedActiveDrag.pointerId) return;
    const d = embedActiveDrag;
    embedActiveDrag = null;
    d.box.classList.remove("is-dragging");

    if (d.moved && e.type !== "pointercancel") {
      d.asset.xOffset = d.nextXOffset;
      d.asset.widthRatio = d.nextWidthRatio;
      d.asset.rotation = d.nextRot;
      triggerLiveRenderForPage(d.pageId, 0);
    } else {
      syncEmbedOverlayBoxes();
    }
  };
  window.addEventListener("pointerup", finishEmbedDrag);
  window.addEventListener("pointercancel", finishEmbedDrag);
})();

async function handleDeletedCustomStyle(styleId) {
  const affectedPages = state.pages.filter((p) => p.styleName === styleId);
  await loadStyles();
  const fallback = state.defaultStyleName || "casual";
  affectedPages.forEach((p) => {
    p.styleName = fallback;
    if (p.paperId) {
      triggerLiveRenderForPage(p.id, 0);
    }
  });
  syncStyleSelectionUI(getActivePage());
}

window.HWApp = {
  state,
  loadStyles,
  selectStyleForActivePage,
  getActivePage,
  isStyleLockedForPage,
  handleDeletedCustomStyle,
  syncStyleSelectionUI,
  openMoreFontsModal,
  closeMoreFontsModal,
  setTipexMode,
  undoTipexStroke,
  clearTipexStrokes,
  updateTipexUI,
  selectEmbeddedImage,
  syncEmbedOverlayBoxes,
  removeEmbeddedImageFromPage,
  showError,
  getRenderQueueMetrics: () => ({
    maxConcurrent: liveRenderMetrics.maxConcurrent,
    activeCount: liveRenderActiveCount,
    peakActiveCount: liveRenderMetrics.peakActiveCount,
    queueSize: liveRenderQueue.size,
    abortedCount: liveRenderMetrics.abortedCount,
    staleSkippedCount: liveRenderMetrics.staleSkippedCount,
  }),
};

init();
