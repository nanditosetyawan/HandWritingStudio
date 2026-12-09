/* custom-fonts.js - Modul Frontend Custom Handwriting Font Generator (Localhost) */

(function () {
  "use strict";

  const CHARSET_GUIDES = {
    basic_latin: {
      count: 52,
      rows: [
        "A B C D E F G H I J",
        "K L M N O P Q R S T",
        "U V W X Y Z",
        "a b c d e f g h i j",
        "k l m n o p q r s t",
        "u v w x y z",
      ],
    },
    lowercase: {
      count: 26,
      rows: [
        "a b c d e f g h i j",
        "k l m n o p q r s t",
        "u v w x y z",
      ],
    },
    uppercase: {
      count: 26,
      rows: [
        "A B C D E F G H I J",
        "K L M N O P Q R S T",
        "U V W X Y Z",
      ],
    },
  };

  const STAGE_ORDER = ["upload", "segmentation", "review", "build", "completed"];

  const cfEls = {
    btnOpen: document.getElementById("btn-open-custom-font-creator"),
    list: document.getElementById("custom-fonts-list"),
    countBadge: document.getElementById("custom-fonts-count"),
    modal: document.getElementById("custom-font-modal"),
    btnClose: document.getElementById("cf-btn-close"),
    stepper: document.getElementById("cf-stepper"),
    errorBanner: document.getElementById("cf-error-banner"),

    stepUpload: document.getElementById("cf-step-upload"),
    stepProcessing: document.getElementById("cf-step-processing"),
    stepReview: document.getElementById("cf-step-review"),
    stepVariants: document.getElementById("cf-step-variants"),
    stepDone: document.getElementById("cf-step-done"),

    fontNameInput: document.getElementById("cf-font-name"),
    charsetGroup: document.getElementById("cf-charset-group"),
    targetCountBadge: document.getElementById("cf-target-count-badge"),
    guideRows: document.getElementById("cf-guide-rows"),
    photoInput: document.getElementById("cf-photo-input"),
    dropzone: document.getElementById("cf-dropzone"),
    photoPreviewWrap: document.getElementById("cf-photo-preview-wrap"),
    photoPreviewImg: document.getElementById("cf-photo-preview-img"),
    photoFileName: document.getElementById("cf-photo-file-name"),
    photoFileMeta: document.getElementById("cf-photo-file-meta"),
    btnChangePhoto: document.getElementById("cf-btn-change-photo"),

    processingTitle: document.getElementById("cf-processing-title"),
    processingMsg: document.getElementById("cf-processing-msg"),
    stageList: document.getElementById("cf-stage-list"),

    statExpected: document.getElementById("cf-stat-expected"),
    statDetected: document.getElementById("cf-stat-detected"),
    statActive: document.getElementById("cf-stat-active"),
    reviewStatusPill: document.getElementById("cf-review-status-pill"),
    reviewErrors: document.getElementById("cf-review-errors"),
    contactImg: document.getElementById("cf-contact-img"),
    mergeLevelGroup: document.getElementById("cf-merge-level-group"),
    btnAutoShift: document.getElementById("cf-btn-autoshift"),
    btnResetLabels: document.getElementById("cf-btn-reset-labels"),
    btnFilterIssues: document.getElementById("cf-btn-filter-issues"),
    chkAutoShift: document.getElementById("cf-chk-autoshift"),
    reviewGrid: document.getElementById("cf-review-grid"),

    doneName: document.getElementById("cf-done-name"),
    doneMeta: document.getElementById("cf-done-meta"),
    linkDlTtf: document.getElementById("cf-link-dl-ttf"),
    linkDlWoff: document.getElementById("cf-link-dl-woff"),
    linkDlWoff2: document.getElementById("cf-link-dl-woff2"),
    liveSampleInput: document.getElementById("cf-live-sample-input"),
    liveSampleRender: document.getElementById("cf-live-sample-render"),
    donePreviewTabs: document.getElementById("cf-done-preview-tabs"),
    donePreviewImg: document.getElementById("cf-done-preview-img"),
    doneGlyphsImg: document.getElementById("cf-done-glyphs-img"),

    btnCancel: document.getElementById("cf-btn-cancel"),
    btnReupload: document.getElementById("cf-btn-reupload"),
    btnBackReview: document.getElementById("cf-btn-back-review"),
    btnBackLibrary: document.getElementById("cf-btn-back-library"),
    btnAnalyze: document.getElementById("cf-btn-analyze"),
    btnNextVariants: document.getElementById("cf-btn-next-variants"),
    btnVariantsBuild: document.getElementById("cf-btn-variants-build"),
    btnUseEditor: document.getElementById("cf-btn-use-editor"),

    varTotalBadge: document.getElementById("cf-var-total-badge"),
    varTabs: document.getElementById("cf-var-tabs"),
    varPillLower: document.getElementById("cf-var-pill-lower"),
    varPillUpper: document.getElementById("cf-var-pill-upper"),
    varPhotoInput: document.getElementById("cf-var-photo-input"),
    varUploadWrap: document.getElementById("cf-var-upload-wrap"),
    varDropzone: document.getElementById("cf-var-dropzone"),
    varDropTitle: document.getElementById("cf-var-drop-title"),
    varDropSub: document.getElementById("cf-var-drop-sub"),
    varLoading: document.getElementById("cf-var-loading"),
    varReviewWrap: document.getElementById("cf-var-review-wrap"),
    varStatDetected: document.getElementById("cf-var-stat-detected"),
    varStatMapped: document.getElementById("cf-var-stat-mapped"),
    varStatusPill: document.getElementById("cf-var-status-pill"),
    varBtnReplace: document.getElementById("cf-var-btn-replace"),
    varBtnClear: document.getElementById("cf-var-btn-clear"),
    varErrors: document.getElementById("cf-var-errors"),
    varContactImg: document.getElementById("cf-var-contact-img"),
    varMergeGroup: document.getElementById("cf-var-merge-group"),
    varCaseHint: document.getElementById("cf-var-case-hint"),
    varReviewGrid: document.getElementById("cf-var-review-grid"),
  };

  const cfState = {
    step: "upload",
    charsetMode: "basic_latin",
    selectedFile: null,
    selectedPreviewUrl: null,
    jobId: null,
    activeJobId: null,
    isMutating: false,
    reviewData: null,
    varTab: "lower",
    varBusy: false,
    variants: { lower: null, upper: null },
    builtFont: null,
    filterIssuesOnly: false,
    pollTimer: null,
    labelSaveTimer: null,
    loadedFamilies: new Set(),
    pendingDeleteFontId: null,
    renamingFontId: null,
    libraryItems: [],
  };

  const ACTIVE_JOB_STORAGE_KEY = "hw_cf_active_job_id";

  function readStoredActiveJobId() {
    try {
      return sessionStorage.getItem(ACTIVE_JOB_STORAGE_KEY) || null;
    } catch {
      return null;
    }
  }

  function setActiveJobId(jobId) {
    cfState.activeJobId = jobId || null;
    try {
      if (jobId) sessionStorage.setItem(ACTIVE_JOB_STORAGE_KEY, jobId);
      else sessionStorage.removeItem(ACTIVE_JOB_STORAGE_KEY);
    } catch {
      /* ignore storage quota */
    }
  }

  function getApp() {
    return window.HWApp || null;
  }

  function clearPolling() {
    if (cfState.pollTimer) {
      clearInterval(cfState.pollTimer);
      cfState.pollTimer = null;
    }
  }

  function showBannerError(msg) {
    if (!cfEls.errorBanner) return;
    if (!msg) {
      cfEls.errorBanner.textContent = "";
      cfEls.errorBanner.classList.add("hidden");
      return;
    }
    cfEls.errorBanner.textContent = msg;
    cfEls.errorBanner.classList.remove("hidden");
  }

  async function ensureFontFaceLoaded(family, woff2Url) {
    if (!family || !woff2Url) return false;
    if (cfState.loadedFamilies.has(family)) return true;
    try {
      const face = new FontFace(family, `url("${woff2Url}") format("woff2")`, {
        style: "normal",
        weight: "400",
        display: "swap",
      });
      await face.load();
      document.fonts.add(face);
      cfState.loadedFamilies.add(family);
      return true;
    } catch {
      return false;
    }
  }

  function formatShortDate(isoStr) {
    if (!isoStr) return "";
    try {
      const d = new Date(isoStr);
      if (Number.isNaN(d.getTime())) return "";
      return d.toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" });
    } catch {
      return "";
    }
  }

  // ── Font Library inside More Fonts Modal ──────────────────────────────────

  function renderLibrary(customStyles) {
    cfState.libraryItems = Array.isArray(customStyles) ? customStyles : [];
    if (cfEls.countBadge) {
      cfEls.countBadge.textContent = String(cfState.libraryItems.length);
    }
    if (!cfEls.list) return;
    cfEls.list.innerHTML = "";

    if (cfState.libraryItems.length === 0) {
      const empty = document.createElement("p");
      empty.className = "custom-fonts-empty";
      empty.textContent =
        'Belum ada font pribadi. Klik "+ Buat Font Saya" untuk membuatnya dari foto tulisan tanganmu.';
      cfEls.list.appendChild(empty);
      return;
    }

    const app = getApp();
    const activeStyleId = app && app.getActivePage() ? app.getActivePage().styleName : "";
    const isLocked = Boolean(app && typeof app.isStyleLockedForPage === "function" && app.isStyleLockedForPage());

    cfState.libraryItems.forEach((s) => {
      const fid = s.custom_font_id;
      const card = document.createElement("div");
      card.className = "custom-font-card" + (s.id === activeStyleId ? " active" : "");
      card.dataset.style = s.id;
      card.dataset.fontId = fid;

      const selectBtn = document.createElement("button");
      selectBtn.type = "button";
      selectBtn.className = "custom-font-select-btn" + (isLocked ? " is-sync-locked" : "");
      selectBtn.disabled = isLocked;
      selectBtn.title = isLocked ? "Terkunci oleh sinkronisasi Halaman 1" : `Pakai gaya ${s.name}`;

      const nameRow = document.createElement("span");
      nameRow.className = "custom-font-card-name";
      nameRow.textContent = s.name;

      const sampleRow = document.createElement("span");
      sampleRow.className = "custom-font-card-sample";
      sampleRow.textContent = "Abcdefg · Tulisan tangan";
      if (s.family && s.woff2_url) {
        ensureFontFaceLoaded(s.family, s.woff2_url).then((ok) => {
          if (ok) {
            sampleRow.style.fontFamily = `"${s.family}", sans-serif`;
          }
        });
      }

      const metaRow = document.createElement("span");
      metaRow.className = "custom-font-card-meta";
      const dt = formatShortDate(s.created_at);
      const varPart = Number(s.variant_count || 0) > 0 ? ` · +${s.variant_count} variasi` : "";
      metaRow.textContent = `${s.glyph_count || 0} huruf${varPart}${dt ? " · " + dt : ""}`;

      selectBtn.appendChild(nameRow);
      selectBtn.appendChild(sampleRow);
      selectBtn.appendChild(metaRow);
      selectBtn.addEventListener("click", () => {
        if (app) app.selectStyleForActivePage(s.id);
      });

      const actions = document.createElement("div");
      actions.className = "custom-font-card-actions";

      // Rename button
      const renameBtn = document.createElement("button");
      renameBtn.type = "button";
      renameBtn.className = "cf-icon-btn";
      renameBtn.title = "Ganti nama font";
      renameBtn.setAttribute("aria-label", `Ganti nama ${s.name}`);
      renameBtn.innerHTML =
        '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M11.6 2.4 13.6 4.4 5.2 12.8 2.4 13.6 3.2 10.8Z" stroke-linejoin="round"/></svg>';
      renameBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        cfState.renamingFontId = cfState.renamingFontId === fid ? null : fid;
        cfState.pendingDeleteFontId = null;
        renderLibrary(cfState.libraryItems);
      });

      // Download TTF link
      const dlLink = document.createElement("a");
      dlLink.className = "cf-icon-btn";
      dlLink.href = s.ttf_url || `/api/custom-fonts/${fid}/file/ttf`;
      dlLink.setAttribute("download", "");
      dlLink.title = "Unduh TTF";
      dlLink.setAttribute("aria-label", `Unduh TTF ${s.name}`);
      dlLink.innerHTML =
        '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M8 2.5v7.5M5 7.5 8 10.5l3-3M2.5 12.5h11" stroke-linecap="round" stroke-linejoin="round"/></svg>';
      dlLink.addEventListener("click", (e) => e.stopPropagation());

      // Delete button (2-click safe confirm)
      const isConfirmDel = cfState.pendingDeleteFontId === fid;
      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "cf-icon-btn cf-icon-btn--danger" + (isConfirmDel ? " is-confirm" : "");
      delBtn.title = isConfirmDel ? "Klik lagi untuk menghapus permanen" : "Hapus font";
      delBtn.setAttribute("aria-label", isConfirmDel ? `Konfirmasi hapus ${s.name}` : `Hapus ${s.name}`);
      if (isConfirmDel) {
        delBtn.textContent = "Hapus?";
      } else {
        delBtn.innerHTML =
          '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M3 4.5h10M6 4.5V3h4v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
      }
      delBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        if (cfState.pendingDeleteFontId !== fid) {
          cfState.pendingDeleteFontId = fid;
          cfState.renamingFontId = null;
          renderLibrary(cfState.libraryItems);
          return;
        }
        delBtn.disabled = true;
        await handleDeleteFont(fid, s.id);
      });

      actions.appendChild(renameBtn);
      actions.appendChild(dlLink);
      actions.appendChild(delBtn);

      card.appendChild(selectBtn);
      card.appendChild(actions);

      // Inline rename form when active
      if (cfState.renamingFontId === fid) {
        const renameBar = document.createElement("form");
        renameBar.className = "cf-inline-rename";
        const inp = document.createElement("input");
        inp.type = "text";
        inp.className = "cf-inline-rename-input";
        inp.value = s.name;
        inp.maxLength = 48;
        inp.setAttribute("aria-label", "Nama font baru");

        const saveBtn = document.createElement("button");
        saveBtn.type = "submit";
        saveBtn.className = "btn-outline btn-sm";
        saveBtn.textContent = "Simpan";

        renameBar.addEventListener("submit", async (ev) => {
          ev.preventDefault();
          const nextName = inp.value.trim();
          if (!nextName) return;
          saveBtn.disabled = true;
          await handleRenameFont(fid, nextName);
        });
        renameBar.appendChild(inp);
        renameBar.appendChild(saveBtn);
        card.appendChild(renameBar);
        setTimeout(() => inp.focus(), 20);
      }

      cfEls.list.appendChild(card);
    });
  }

  async function handleRenameFont(fontId, newName) {
    try {
      const res = await fetch(`/api/custom-fonts/${encodeURIComponent(fontId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newName }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || "Gagal mengganti nama font.");
      }
      cfState.renamingFontId = null;
      const app = getApp();
      if (app) await app.loadStyles();
    } catch (err) {
      const app = getApp();
      if (app) app.showError(err.message);
    }
  }

  async function handleDeleteFont(fontId, styleId) {
    try {
      const res = await fetch(`/api/custom-fonts/${encodeURIComponent(fontId)}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || "Gagal menghapus font.");
      }
      cfState.pendingDeleteFontId = null;
      const app = getApp();
      if (app) {
        if (typeof app.handleDeletedCustomStyle === "function") {
          await app.handleDeletedCustomStyle(styleId);
        } else {
          await app.loadStyles();
        }
      }
    } catch (err) {
      const app = getApp();
      if (app) app.showError(err.message);
    }
  }

  // ── Wizard Step & UI Controls ─────────────────────────────────────────────

  function renderGuideRows() {
    if (!cfEls.guideRows) return;
    const info = CHARSET_GUIDES[cfState.charsetMode] || CHARSET_GUIDES.basic_latin;
    if (cfEls.targetCountBadge) {
      cfEls.targetCountBadge.textContent = `${info.count} karakter`;
    }
    cfEls.guideRows.innerHTML = "";
    info.rows.forEach((line, idx) => {
      const rowEl = document.createElement("div");
      rowEl.className = "cf-guide-row";
      const lbl = document.createElement("span");
      lbl.className = "cf-guide-row-num";
      lbl.textContent = `Baris ${idx + 1}`;
      const chars = document.createElement("code");
      chars.className = "cf-guide-row-chars";
      chars.textContent = line;
      rowEl.appendChild(lbl);
      rowEl.appendChild(chars);
      cfEls.guideRows.appendChild(rowEl);
    });
  }

  function setProcessingStage(stageKey, titleText, msgText) {
    if (cfEls.processingTitle && titleText) cfEls.processingTitle.textContent = titleText;
    if (cfEls.processingMsg && msgText) cfEls.processingMsg.textContent = msgText;
    if (!cfEls.stageList) return;
    const activeIdx = Math.max(0, STAGE_ORDER.indexOf(stageKey));
    cfEls.stageList.querySelectorAll("li[data-stage]").forEach((li) => {
      const idx = STAGE_ORDER.indexOf(li.dataset.stage);
      li.classList.toggle("is-done", idx < activeIdx);
      li.classList.toggle("is-current", idx === activeIdx);
    });
  }

  function setStep(nextStep) {
    cfState.step = nextStep;
    showBannerError("");

    const panels = {
      upload: cfEls.stepUpload,
      processing: cfEls.stepProcessing,
      review: cfEls.stepReview,
      variants: cfEls.stepVariants,
      done: cfEls.stepDone,
    };
    Object.entries(panels).forEach(([k, el]) => {
      if (el) el.classList.toggle("hidden", k !== nextStep);
    });

    if (cfEls.stepper) {
      const indStep = nextStep === "processing" ? (cfState.reviewData ? "variants" : "upload") : nextStep;
      const order = ["upload", "review", "variants", "done"];
      const curIdx = order.indexOf(indStep);
      cfEls.stepper.querySelectorAll("[data-cf-step-ind]").forEach((pill) => {
        const idx = order.indexOf(pill.dataset.cfStepInd);
        pill.classList.toggle("is-active", idx === curIdx);
        pill.classList.toggle("is-done", idx < curIdx);
      });
    }

    // Footer buttons per step
    if (cfEls.btnCancel) cfEls.btnCancel.classList.toggle("hidden", nextStep === "done" || nextStep === "variants");
    if (cfEls.btnReupload) cfEls.btnReupload.classList.toggle("hidden", nextStep !== "review");
    if (cfEls.btnBackReview) cfEls.btnBackReview.classList.toggle("hidden", nextStep !== "variants");
    if (cfEls.btnBackLibrary) cfEls.btnBackLibrary.classList.toggle("hidden", nextStep !== "done");
    if (cfEls.btnAnalyze) cfEls.btnAnalyze.classList.toggle("hidden", nextStep !== "upload");
    if (cfEls.btnNextVariants) cfEls.btnNextVariants.classList.toggle("hidden", nextStep !== "review");
    if (cfEls.btnVariantsBuild) cfEls.btnVariantsBuild.classList.toggle("hidden", nextStep !== "variants");
    if (cfEls.btnUseEditor) cfEls.btnUseEditor.classList.toggle("hidden", nextStep !== "done");
  }

  function resetWizardToUpload() {
    clearPolling();
    cfState.jobId = null;
    setActiveJobId(null);
    cfState.isMutating = false;
    cfState.reviewData = null;
    cfState.varTab = "lower";
    cfState.varBusy = false;
    cfState.variants = { lower: null, upper: null };
    clearDirtyVariantLabels();
    cfState.builtFont = null;
    cfState.filterIssuesOnly = false;
    if (cfEls.btnFilterIssues) {
      cfEls.btnFilterIssues.setAttribute("aria-pressed", "false");
      cfEls.btnFilterIssues.classList.remove("active");
    }
    setStep("upload");
    if (cfEls.btnAnalyze) cfEls.btnAnalyze.disabled = !cfState.selectedFile;
  }

  function clearSelectedPhoto() {
    cfState.selectedFile = null;
    if (cfState.selectedPreviewUrl) {
      URL.revokeObjectURL(cfState.selectedPreviewUrl);
      cfState.selectedPreviewUrl = null;
    }
    if (cfEls.photoInput) cfEls.photoInput.value = "";
    if (cfEls.photoPreviewWrap) cfEls.photoPreviewWrap.classList.add("hidden");
    if (cfEls.dropzone) cfEls.dropzone.classList.remove("hidden");
    if (cfEls.btnAnalyze) cfEls.btnAnalyze.disabled = true;
  }

  function handleSelectedPhoto(file) {
    if (!file) return;
    showBannerError("");
    const lower = (file.name || "").toLowerCase();
    const okType =
      file.type === "image/jpeg" ||
      file.type === "image/png" ||
      lower.endsWith(".jpg") ||
      lower.endsWith(".jpeg") ||
      lower.endsWith(".png");
    if (!okType) {
      showBannerError("Gunakan file JPG atau PNG.");
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      showBannerError("Ukuran foto terlalu besar (maksimal 15 MB). Pilih foto yang lebih kecil.");
      return;
    }

    if (cfState.selectedPreviewUrl) {
      URL.revokeObjectURL(cfState.selectedPreviewUrl);
    }
    cfState.selectedFile = file;
    cfState.selectedPreviewUrl = URL.createObjectURL(file);

    if (cfEls.photoPreviewImg) cfEls.photoPreviewImg.src = cfState.selectedPreviewUrl;
    if (cfEls.photoFileName) cfEls.photoFileName.textContent = file.name;
    if (cfEls.photoFileMeta) {
      const kb = (file.size / 1024).toFixed(0);
      const mb = (file.size / (1024 * 1024)).toFixed(2);
      cfEls.photoFileMeta.textContent = file.size >= 1024 * 1024 ? `${mb} MB` : `${kb} KB`;
    }
    if (cfEls.dropzone) cfEls.dropzone.classList.add("hidden");
    if (cfEls.photoPreviewWrap) cfEls.photoPreviewWrap.classList.remove("hidden");
    if (cfEls.btnAnalyze) cfEls.btnAnalyze.disabled = false;
  }

  async function openModal() {
    if (!cfEls.modal) return;
    cfEls.modal.classList.remove("hidden");

    // Pulihkan job aktif dari memori atau sessionStorage agar klik di luar jendela / tutup tak sengaja tidak menghilangkan hasil deteksi
    const resumeId = cfState.activeJobId || readStoredActiveJobId();
    if (resumeId) {
      setActiveJobId(resumeId);
      try {
        const jRes = await fetch(`/api/custom-fonts/jobs/${encodeURIComponent(resumeId)}`);
        if (jRes.ok) {
          const jData = await jRes.json();
          if (jData.status === "uploaded" || jData.status === "segmenting" || jData.status === "building") {
            cfState.jobId = resumeId;
            setStep("processing");
            setProcessingStage(
              jData.status === "building" ? "build" : "segmentation",
              jData.status === "building" ? "Membuat file font pribadi" : "Mendeteksi potongan karakter",
              jData.message || "Melanjutkan pemrosesan font..."
            );
            startJobPolling(resumeId);
            return;
          }
          if (jData.status === "review_required") {
            const wasVariants = cfState.step === "variants" && cfState.jobId === resumeId;
            cfState.jobId = resumeId;
            if (wasVariants && cfState.reviewData && cfState.reviewData.job_id === resumeId) {
              await openVariantsStep();
              return;
            }
            if (cfState.reviewData && cfState.reviewData.job_id === resumeId && cfEls.reviewGrid && cfEls.reviewGrid.children.length > 0) {
              setStep("review");
              return;
            }
            await loadAndRenderReview(resumeId);
            return;
          }
          if (jData.status === "completed" && jData.font) {
            setActiveJobId(null);
            await showDoneStep(jData.font);
            return;
          }
        }
      } catch {
        /* fallback ke upload baru */
      }
      setActiveJobId(null);
    }

    // Jika sedang di tahap upload dan user sudah memilih foto sebelumnya, pertahankan preview fotonya
    const keepSelected = cfState.step === "upload" && Boolean(cfState.selectedFile);
    resetWizardToUpload();
    if (!keepSelected) {
      clearSelectedPhoto();
    }
    renderGuideRows();

    // Preflight engine health check
    try {
      const res = await fetch("/api/custom-fonts/health");
      if (res.ok) {
        const data = await res.json();
        if (!data.ready) {
          showBannerError(data.message || "Engine pembuat font lokal belum siap.");
        }
      }
    } catch {
      /* ignore transient */
    }
  }

  function closeModal() {
    clearPolling();
    if (cfState.labelSaveTimer) {
      clearTimeout(cfState.labelSaveTimer);
      cfState.labelSaveTimer = null;
    }
    if (cfEls.modal) cfEls.modal.classList.add("hidden");
  }

  function isOpen() {
    return Boolean(cfEls.modal && !cfEls.modal.classList.contains("hidden"));
  }

  // ── Upload & Polling Flow ─────────────────────────────────────────────────

  async function submitAnalyzeJob() {
    if (!cfState.selectedFile || cfState.step === "processing") return;
    showBannerError("");
    const fontName = (cfEls.fontNameInput ? cfEls.fontNameInput.value : "").trim() || "Tulisan Tanganku";
    const fd = new FormData();
    fd.append("photo", cfState.selectedFile);
    fd.append("charset_mode", cfState.charsetMode);
    fd.append("font_name", fontName);

    setStep("processing");
    setProcessingStage("upload", "Mengunggah foto tulisan tangan", "Menyimpan foto dan memeriksa tulisan...");

    try {
      const res = await fetch("/api/custom-fonts/jobs", { method: "POST", body: fd });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setStep("upload");
        showBannerError(data.detail || "Gagal mengunggah foto.");
        return;
      }
      cfState.jobId = data.job_id;
      setActiveJobId(data.job_id);
      setProcessingStage("segmentation", "Mendeteksi potongan karakter", data.message || "Memisahkan setiap huruf...");
      startJobPolling(cfState.jobId);
    } catch {
      setStep("upload");
      showBannerError("Gagal terhubung ke server lokal. Pastikan aplikasi masih berjalan.");
    }
  }

  function startJobPolling(jobId) {
    clearPolling();
    const pollOnce = async () => {
      if (!isOpen() || cfState.jobId !== jobId) {
        clearPolling();
        return;
      }
      try {
        const res = await fetch(`/api/custom-fonts/jobs/${encodeURIComponent(jobId)}`);
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          clearPolling();
          setStep(cfState.reviewData ? "review" : "upload");
          showBannerError(data.detail || "Status proses tidak dapat dibaca.");
          return;
        }

        if (data.status === "uploaded" || data.status === "segmenting") {
          setProcessingStage("segmentation", "Mendeteksi potongan karakter", data.message);
          return;
        }
        if (data.status === "building") {
          setProcessingStage("build", "Membuat file font pribadi", data.message);
          return;
        }
        if (data.status === "review_required") {
          clearPolling();
          setProcessingStage("review", "Menyiapkan review karakter", "Memuat contact sheet dan potongan huruf...");
          await loadAndRenderReview(jobId);
          return;
        }
        if (data.status === "completed") {
          clearPolling();
          setActiveJobId(null);
          setProcessingStage("completed", "Font selesai dibuat", "Menyimpan ke pustaka font lokal...");
          await showDoneStep(data.font);
          return;
        }
        if (data.status === "failed" || data.status === "cancelled") {
          clearPolling();
          setActiveJobId(null);
          setStep(cfState.reviewData ? "review" : "upload");
          showBannerError(data.message || "Proses gagal dijalankan.");
        }
      } catch {
        clearPolling();
        setStep(cfState.reviewData ? "review" : "upload");
        showBannerError("Koneksi lokal terputus saat memeriksa status font.");
      }
    };

    pollOnce();
    cfState.pollTimer = setInterval(pollOnce, 1200);
  }

  // ── Review & Correction Panel ─────────────────────────────────────────────

  async function loadAndRenderReview(jobId) {
    try {
      const res = await fetch(`/api/custom-fonts/jobs/${encodeURIComponent(jobId)}/review`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setStep("upload");
        showBannerError(data.detail || "Gagal memuat data review karakter.");
        return;
      }
      cfState.reviewData = data;
      setStep("review");
      renderReviewData(data);
    } catch {
      setStep("upload");
      showBannerError("Gagal mengambil hasil segmentasi dari server lokal.");
    }
  }

  function renderReviewData(data) {
    if (!data) return;
    if (cfEls.statExpected) cfEls.statExpected.textContent = String(data.expected_count || 0);
    if (cfEls.statDetected) cfEls.statDetected.textContent = String(data.detected_count || 0);
    if (cfEls.statActive) cfEls.statActive.textContent = String(data.active_count || 0);

    if (cfEls.reviewStatusPill) {
      cfEls.reviewStatusPill.textContent = data.can_build ? "Siap Dibuat" : "Perlu Koreksi";
      cfEls.reviewStatusPill.classList.toggle("is-ready", Boolean(data.can_build));
    }
    if (cfEls.btnNextVariants) {
      cfEls.btnNextVariants.disabled = !data.can_build;
    }

    if (cfEls.reviewErrors) {
      const errs = data.validation_errors || [];
      if (errs.length > 0) {
        cfEls.reviewErrors.innerHTML = "";
        errs.forEach((msg) => {
          const p = document.createElement("p");
          p.textContent = msg;
          cfEls.reviewErrors.appendChild(p);
        });
        cfEls.reviewErrors.classList.remove("hidden");
      } else {
        cfEls.reviewErrors.innerHTML = "";
        cfEls.reviewErrors.classList.add("hidden");
      }
    }

    if (cfEls.contactImg && data.contact_sheet_url) {
      cfEls.contactImg.src = data.contact_sheet_url;
    }
    if (cfEls.mergeLevelGroup) {
      const curLvl = data.merge_level || "normal";
      cfEls.mergeLevelGroup.querySelectorAll(".pill[data-merge-level]").forEach((p) => {
        p.classList.toggle("active", p.dataset.mergeLevel === curLvl);
      });
    }

    if (!cfEls.reviewGrid) return;
    cfEls.reviewGrid.innerHTML = "";

    const dupSet = new Set(data.duplicate_chars || []);
    const blobs = data.blobs || [];
    let renderedCount = 0;

    blobs.forEach((b, idx) => {
      const hasDup = !b.ignored && b.label && dupSet.has(b.label);
      const isUnlabeled = !b.ignored && !b.label;
      const hints = b.hints || [];
      const hasIssue = hasDup || isUnlabeled || hints.length > 0;

      if (cfState.filterIssuesOnly && !hasIssue) return;
      renderedCount += 1;

      const card = document.createElement("div");
      card.className = "cf-blob-card";
      if (b.ignored) card.classList.add("is-ignored");
      if (hasDup || isUnlabeled) card.classList.add("is-error");
      else if (hints.length > 0) card.classList.add("is-warn");

      const top = document.createElement("div");
      top.className = "cf-blob-top";
      const idSpan = document.createElement("span");
      idSpan.className = "cf-blob-id";
      idSpan.textContent = `#${b.id} · B${b.row + 1}`;
      top.appendChild(idSpan);

      if (hints.includes("tiny_mark")) {
        const badge = document.createElement("span");
        badge.className = "cf-blob-hint";
        badge.textContent = "Tanda kecil";
        top.appendChild(badge);
      } else if (hints.includes("wide_touching")) {
        const badge = document.createElement("span");
        badge.className = "cf-blob-hint cf-blob-hint--warn";
        badge.textContent = "Lebar";
        top.appendChild(badge);
      }

      const imgWrap = document.createElement("div");
      imgWrap.className = "cf-blob-img-wrap";
      const img = document.createElement("img");
      img.className = "cf-blob-img";
      img.src = b.crop_url;
      img.alt = `Potongan karakter nomor ${b.id}`;
      img.decoding = "sync";
      imgWrap.appendChild(img);

      const inputRow = document.createElement("div");
      inputRow.className = "cf-blob-input-row";
      const inp = document.createElement("input");
      inp.type = "text";
      inp.className = "cf-char-input";
      inp.value = b.ignored ? "" : b.label || "";
      inp.disabled = Boolean(b.ignored);
      inp.maxLength = 2;
      inp.placeholder = b.ignored ? "Diabaikan" : "?";
      inp.setAttribute("aria-label", `Label huruf potongan nomor ${b.id}`);
      inp.addEventListener("change", () => {
        const val = inp.value.trim();
        sendLabelsUpdate([{ blob_id: b.id, label: val, ignored: false }], false);
      });
      inputRow.appendChild(inp);

      const btnRow = document.createElement("div");
      btnRow.className = "cf-blob-actions";

      const ignBtn = document.createElement("button");
      ignBtn.type = "button";
      ignBtn.className = "cf-blob-btn" + (b.ignored ? " is-active" : "");
      ignBtn.textContent = b.ignored ? "Aktifkan" : "Abaikan";
      ignBtn.title = b.ignored ? "Aktifkan kembali potongan ini" : "Tandai sebagai noda / bukan huruf";
      ignBtn.addEventListener("click", () => {
        const nextIgnored = !b.ignored;
        const doShift = Boolean(cfEls.chkAutoShift && cfEls.chkAutoShift.checked);
        sendLabelsUpdate([{ blob_id: b.id, label: nextIgnored ? "" : b.suggested_char || "", ignored: nextIgnored }], doShift);
      });
      btnRow.appendChild(ignBtn);

      if (idx > 0 && !b.ignored) {
        const prevBlob = blobs[idx - 1];
        const canMergePrev = (() => {
          if (!prevBlob || prevBlob.ignored) return false;
          if (prevBlob.row === b.row) return true;
          const pb = prevBlob.box || {};
          const cb = b.box || {};
          if (pb.x0 === undefined || cb.x0 === undefined) return false;
          const hGap = Math.max(0, Math.max(pb.x0, cb.x0) - Math.min(pb.x1, cb.x1));
          const maxDim = Math.max(
            pb.x1 - pb.x0 + 1,
            pb.y1 - pb.y0 + 1,
            cb.x1 - cb.x0 + 1,
            cb.y1 - cb.y0 + 1,
            24
          );
          return hGap <= maxDim * 1.8;
        })();
        if (canMergePrev) {
          const mergeBtn = document.createElement("button");
          mergeBtn.type = "button";
          mergeBtn.className = "cf-blob-btn cf-blob-btn--merge";
          mergeBtn.textContent = "Gabung ←";
          mergeBtn.title = `Gabungkan potongan #${b.id} ke potongan #${prevBlob.id} (cocok untuk titik i/j yang terpisah)`;
          mergeBtn.addEventListener("click", () => {
            sendMergeBlobs(prevBlob.id, b.id);
          });
          btnRow.appendChild(mergeBtn);
        }
      }

      card.appendChild(top);
      card.appendChild(imgWrap);
      card.appendChild(inputRow);
      card.appendChild(btnRow);
      cfEls.reviewGrid.appendChild(card);
    });

    if (renderedCount === 0 && cfState.filterIssuesOnly) {
      const okMsg = document.createElement("p");
      okMsg.className = "cf-filter-empty";
      okMsg.textContent = "Tidak ada potongan bermasalah. Matikan filter untuk melihat semua huruf.";
      cfEls.reviewGrid.appendChild(okMsg);
    }
  }

  async function sendLabelsUpdate(items, autoShift = false, resetOrder = false) {
    if (!cfState.jobId || cfState.isMutating) return;
    cfState.isMutating = true;
    showBannerError("");
    try {
      const res = await fetch(`/api/custom-fonts/jobs/${encodeURIComponent(cfState.jobId)}/labels`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items,
          auto_shift: autoShift,
          reset_order: resetOrder,
          font_name: cfEls.fontNameInput ? cfEls.fontNameInput.value.trim() : undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showBannerError(data.detail || "Gagal menyimpan perubahan label.");
        return;
      }
      cfState.reviewData = data;
      renderReviewData(data);
    } catch {
      showBannerError("Gagal terhubung ke server saat menyimpan label.");
    } finally {
      cfState.isMutating = false;
    }
  }

  async function sendMergeBlobs(targetBlobId, sourceBlobId) {
    if (!cfState.jobId || cfState.isMutating) return;
    cfState.isMutating = true;
    showBannerError("");
    try {
      const doShift = Boolean(cfEls.chkAutoShift && cfEls.chkAutoShift.checked);
      const res = await fetch(`/api/custom-fonts/jobs/${encodeURIComponent(cfState.jobId)}/merge`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          target_blob_id: targetBlobId,
          source_blob_id: sourceBlobId,
          auto_shift: doShift,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showBannerError(data.detail || "Gagal menggabungkan dua potongan huruf.");
        return;
      }
      cfState.reviewData = data;
      renderReviewData(data);
    } catch {
      showBannerError("Gagal terhubung ke server saat menggabungkan potongan huruf.");
    } finally {
      cfState.isMutating = false;
    }
  }

  async function sendRemergeLevel(level) {
    if (!cfState.jobId || cfState.isMutating) return;
    cfState.isMutating = true;
    showBannerError("");
    if (cfEls.mergeLevelGroup) {
      cfEls.mergeLevelGroup.querySelectorAll(".pill[data-merge-level]").forEach((p) => {
        p.disabled = true;
      });
    }
    try {
      const doShift = Boolean(cfEls.chkAutoShift && cfEls.chkAutoShift.checked);
      const res = await fetch(`/api/custom-fonts/jobs/${encodeURIComponent(cfState.jobId)}/remerge`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ merge_level: level, auto_shift: doShift }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showBannerError(data.detail || "Gagal menyesuaikan toleransi coretan putus.");
        return;
      }
      cfState.reviewData = data;
      renderReviewData(data);
    } catch {
      showBannerError("Gagal terhubung ke server saat mengatur toleransi coretan.");
    } finally {
      cfState.isMutating = false;
      if (cfEls.mergeLevelGroup) {
        cfEls.mergeLevelGroup.querySelectorAll(".pill[data-merge-level]").forEach((p) => {
          p.disabled = false;
        });
      }
    }
  }

  async function submitBuildJob() {
    if (!cfState.jobId || cfState.step === "processing") return;
    if (cfState.step === "variants") {
      await flushPendingVariantSaves();
    }
    if (cfState.isMutating) return;
    showBannerError("");
    const prevStep = cfState.step === "variants" ? "variants" : "review";
    const fontName = (cfEls.fontNameInput ? cfEls.fontNameInput.value : "").trim() || "Tulisan Tanganku";
    setStep("processing");
    setProcessingStage("build", "Membuat file font pribadi", "Menyusun kurva vektor menjadi TTF, WOFF, dan WOFF2...");

    try {
      const res = await fetch(`/api/custom-fonts/jobs/${encodeURIComponent(cfState.jobId)}/build`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ font_name: fontName, smooth: 1, weight: 0 }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setStep(prevStep);
        showBannerError(data.detail || "Gagal memulai proses pembuatan font.");
        return;
      }
      setActiveJobId(cfState.jobId);
      startJobPolling(cfState.jobId);
    } catch {
      setStep(prevStep);
      showBannerError("Gagal terhubung ke server lokal saat membuat font.");
    }
  }

  // ── Done Step & Editor Integration ────────────────────────────────────────

  async function showDoneStep(fontObj) {
    setActiveJobId(null);
    clearSelectedPhoto();
    cfState.builtFont = fontObj || null;
    const app = getApp();
    if (app) {
      await app.loadStyles();
    }

    setStep("done");
    if (!fontObj) return;

    if (cfEls.doneName) cfEls.doneName.textContent = fontObj.name;
    if (cfEls.doneMeta) {
      const vCnt = Number(fontObj.variant_count || 0);
      const vTxt = vCnt > 0 ? ` + ${vCnt} variasi` : "";
      cfEls.doneMeta.textContent = `${fontObj.glyph_count || 0} huruf${vTxt} berhasil dibuat · Format TTF, WOFF, WOFF2`;
    }
    if (cfEls.linkDlTtf) cfEls.linkDlTtf.href = fontObj.ttf_url;
    if (cfEls.linkDlWoff) cfEls.linkDlWoff.href = fontObj.woff_url;
    if (cfEls.linkDlWoff2) cfEls.linkDlWoff2.href = fontObj.woff2_url;

    const bust = `?v=${Date.now()}`;
    if (cfEls.donePreviewImg) {
      cfEls.donePreviewImg.src = `${fontObj.preview_url}${bust}`;
      cfEls.donePreviewImg.classList.remove("hidden");
    }
    if (cfEls.doneGlyphsImg) {
      cfEls.doneGlyphsImg.src = `${fontObj.glyphs_url}${bust}`;
      cfEls.doneGlyphsImg.classList.add("hidden");
    }
    if (cfEls.donePreviewTabs) {
      cfEls.donePreviewTabs.querySelectorAll(".pill").forEach((p) => {
        p.classList.toggle("active", p.dataset.doneView === "preview");
      });
    }

    const ok = await ensureFontFaceLoaded(fontObj.family, fontObj.woff2_url);
    if (cfEls.liveSampleRender) {
      if (ok) {
        cfEls.liveSampleRender.style.fontFamily = `"${fontObj.family}", sans-serif`;
      } else {
        cfEls.liveSampleRender.style.fontFamily = "";
        showBannerError("Font dibuat, tetapi preview browser belum termuat. Font tetap siap dipakai untuk dicetak ke kertas.");
      }
    }
  }

  async function applyBuiltFontInEditor() {
    const built = cfState.builtFont;
    const app = getApp();
    if (built && app) {
      await app.loadStyles();
      app.selectStyleForActivePage(built.style_id);
      closeModal();
      app.closeMoreFontsModal();
    } else {
      closeModal();
    }
  }

  // ── Optional Step 3: Variasi Huruf (Lowercase a-z & Uppercase A-Z) ───────

  function validateVariantCharClient(rawVal, caseType) {
    const ch = String(rawVal || "").trim();
    if (!ch) return { ok: true, msg: "", fix: "" };
    if (ch.length !== 1 || /\s/.test(ch)) {
      return { ok: false, msg: "Ketik tepat 1 huruf saja.", fix: "" };
    }
    if (caseType === "lower") {
      if (ch >= "a" && ch <= "z") return { ok: true, msg: "", fix: "" };
      if (ch >= "A" && ch <= "Z") {
        return {
          ok: false,
          msg: `Khusus huruf kecil (a\u2011z), bukan '${ch}'`,
          fix: ch.toLowerCase(),
        };
      }
      return { ok: false, msg: "Ketik 1 huruf kecil (a\u2011z).", fix: "" };
    }
    if (ch >= "A" && ch <= "Z") return { ok: true, msg: "", fix: "" };
    if (ch >= "a" && ch <= "z") {
      return {
        ok: false,
        msg: `Khusus huruf kapital (A\u2011Z), bukan '${ch}'`,
        fix: ch.toUpperCase(),
      };
    }
    return { ok: false, msg: "Ketik 1 huruf kapital (A\u2011Z).", fix: "" };
  }

  async function openVariantsStep() {
    if (!cfState.jobId || !cfState.reviewData || !cfState.reviewData.can_build) return;
    setStep("variants");
    await Promise.all([loadVariantSlot("lower"), loadVariantSlot("upper")]);
    renderVariantStepUI();
  }

  async function loadVariantSlot(caseType) {
    if (!cfState.jobId) return;
    try {
      const res = await fetch(`/api/custom-fonts/jobs/${encodeURIComponent(cfState.jobId)}/variants/${caseType}`);
      if (res.ok) {
        cfState.variants[caseType] = await res.json();
      }
    } catch {
      /* ignore transient */
    }
  }

  function updateVariantSummaryButtons() {
    const lo = cfState.variants.lower;
    const up = cfState.variants.upper;
    const loCount = lo && lo.uploaded ? Number(lo.active_count || 0) : 0;
    const upCount = up && up.uploaded ? Number(up.active_count || 0) : 0;
    const totalMapped = loCount + upCount;

    const loInvalid = Boolean(lo && lo.uploaded && !lo.is_valid);
    const upInvalid = Boolean(up && up.uploaded && !up.is_valid);
    const anyInvalid = loInvalid || upInvalid;

    if (cfEls.varTotalBadge) {
      cfEls.varTotalBadge.textContent = `${totalMapped} variasi`;
    }
    if (cfEls.varPillLower) {
      cfEls.varPillLower.classList.toggle("has-error", loInvalid);
      cfEls.varPillLower.textContent = loInvalid
        ? "Perlu Cek"
        : loCount > 0
          ? `+${loCount} huruf`
          : lo && lo.uploaded
            ? "0 diisi"
            : "Opsional";
    }
    if (cfEls.varPillUpper) {
      cfEls.varPillUpper.classList.toggle("has-error", upInvalid);
      cfEls.varPillUpper.textContent = upInvalid
        ? "Perlu Cek"
        : upCount > 0
          ? `+${upCount} huruf`
          : up && up.uploaded
            ? "0 diisi"
            : "Opsional";
    }
    if (cfEls.btnVariantsBuild) {
      cfEls.btnVariantsBuild.disabled = Boolean(cfState.varBusy || anyInvalid);
      cfEls.btnVariantsBuild.textContent = anyInvalid
        ? "Perbaiki Variasi Dulu"
        : totalMapped > 0
          ? `Buat Font (+${totalMapped} Variasi)`
          : "Lewati & Buat Font";
    }
  }

  function renderVariantStepUI() {
    const ctype = cfState.varTab;
    const data = cfState.variants[ctype];
    const isLower = ctype === "lower";

    if (cfEls.varTabs) {
      cfEls.varTabs.querySelectorAll(".cf-var-tab-btn").forEach((btn) => {
        const active = btn.dataset.varTab === ctype;
        btn.classList.toggle("active", active);
        btn.setAttribute("aria-selected", active ? "true" : "false");
      });
    }
    if (cfEls.varDropTitle) {
      cfEls.varDropTitle.textContent = isLower
        ? "Pilih atau seret foto variasi huruf kecil (JPG / PNG)"
        : "Pilih atau seret foto variasi huruf kapital (JPG / PNG)";
    }
    if (cfEls.varDropSub) {
      cfEls.varDropSub.textContent = isLower
        ? "Cukup tulis huruf kecil (a–z) yang ingin divariasikan saja di kertas putih (boleh mulai dari 1 huruf)"
        : "Cukup tulis huruf kapital (A–Z) yang ingin divariasikan saja di kertas putih (boleh mulai dari 1 huruf)";
    }
    if (cfEls.varCaseHint) {
      cfEls.varCaseHint.textContent = isLower
        ? "Ketik huruf kecil (a–z) · Panah / Home / End / Enter untuk geser kotak."
        : "Ketik huruf kapital (A–Z) · Panah / Home / End / Enter untuk geser kotak.";
    }

    updateVariantSummaryButtons();

    if (cfState.varBusy) {
      if (cfEls.varUploadWrap) cfEls.varUploadWrap.classList.add("hidden");
      if (cfEls.varReviewWrap) cfEls.varReviewWrap.classList.add("hidden");
      if (cfEls.varLoading) cfEls.varLoading.classList.remove("hidden");
      return;
    }
    if (cfEls.varLoading) cfEls.varLoading.classList.add("hidden");

    const uploaded = Boolean(data && data.uploaded);
    if (cfEls.varUploadWrap) cfEls.varUploadWrap.classList.toggle("hidden", uploaded);
    if (cfEls.varReviewWrap) cfEls.varReviewWrap.classList.toggle("hidden", !uploaded);
    if (!uploaded) return;

    updateVariantSlotHeaderDOM(ctype);

    if (!cfEls.varReviewGrid) return;
    cfEls.varReviewGrid.innerHTML = "";
    const blobs = data.blobs || [];
    blobs.forEach((b, idx) => {
      const hints = b.hints || [];

      const card = document.createElement("div");
      card.className = "cf-blob-card";
      card.dataset.varBlobId = String(b.id);
      if (b.ignored) card.classList.add("is-ignored");

      const top = document.createElement("div");
      top.className = "cf-blob-top";
      const idSpan = document.createElement("span");
      idSpan.className = "cf-blob-id";
      idSpan.textContent = `#${b.id}`;
      top.appendChild(idSpan);
      if (hints.includes("tiny_mark")) {
        const badge = document.createElement("span");
        badge.className = "cf-blob-hint";
        badge.textContent = "Tanda kecil";
        top.appendChild(badge);
      }

      const imgWrap = document.createElement("div");
      imgWrap.className = "cf-blob-img-wrap";
      const img = document.createElement("img");
      img.className = "cf-blob-img";
      img.src = b.crop_url;
      img.alt = `Potongan variasi nomor ${b.id}`;
      img.decoding = "sync";
      imgWrap.appendChild(img);

      const inputRow = document.createElement("div");
      inputRow.className = "cf-blob-input-row";
      const inp = document.createElement("input");
      inp.type = "text";
      inp.className = "cf-char-input cf-var-char-input";
      inp.value = b.ignored ? "" : b.label || "";
      inp.disabled = Boolean(b.ignored);
      inp.maxLength = 2;
      inp.placeholder = b.ignored ? "Diabaikan" : isLower ? "a–z" : "A–Z";
      inp.setAttribute("aria-label", `Huruf variasi nomor ${b.id}`);
      inp.addEventListener("focus", () => {
        if (inp.value) inp.select();
      });
      inp.addEventListener("input", () => {
        // Jika kotak sudah terisi 1 huruf lalu user ketik huruf baru tanpa blok, langsung ganti ke huruf terbaru
        let raw = String(inp.value || "").replace(/\s+/g, "");
        if (raw.length > 1) {
          raw = raw.slice(-1);
          inp.value = raw;
        }
        applyVariantLabelLive(ctype, b.id, card, inp, raw, false);
      });
      inp.addEventListener("change", () => {
        const raw = String(inp.value || "").trim().slice(-1);
        if (inp.value !== raw) inp.value = raw;
        applyVariantLabelLive(ctype, b.id, card, inp, raw, true);
      });
      inp.addEventListener("keydown", (ev) => {
        const key = ev.key;
        let navDir = null;
        if (key === "ArrowRight" || key === "End" || key === "Enter") {
          navDir = "next";
        } else if (key === "ArrowLeft" || key === "Home") {
          navDir = "prev";
        } else if (key === "ArrowDown" || key === "PageDown") {
          navDir = "down";
        } else if (key === "ArrowUp" || key === "PageUp") {
          navDir = "up";
        }
        if (navDir) {
          ev.preventDefault();
          const raw = String(inp.value || "").trim().slice(-1);
          applyVariantLabelLive(ctype, b.id, card, inp, raw, true);
          navigateVariantGridInput(inp, navDir);
        }
      });
      inputRow.appendChild(inp);

      const btnRow = document.createElement("div");
      btnRow.className = "cf-blob-actions";

      const ignBtn = document.createElement("button");
      ignBtn.type = "button";
      ignBtn.className = "cf-blob-btn" + (b.ignored ? " is-active" : "");
      ignBtn.textContent = b.ignored ? "Aktifkan" : "Abaikan";
      ignBtn.addEventListener("click", async () => {
        await flushPendingVariantSaves();
        sendVariantLabelsUpdate(ctype, [{ blob_id: b.id, label: "", ignored: !b.ignored }]);
      });
      btnRow.appendChild(ignBtn);

      if (idx > 0 && !b.ignored && blobs[idx - 1] && !blobs[idx - 1].ignored) {
        const mergeBtn = document.createElement("button");
        mergeBtn.type = "button";
        mergeBtn.className = "cf-blob-btn cf-blob-btn--merge";
        mergeBtn.textContent = "Gabung ←";
        mergeBtn.title = `Gabungkan potongan #${b.id} ke potongan #${blobs[idx - 1].id}`;
        mergeBtn.addEventListener("click", async () => {
          await flushPendingVariantSaves();
          sendVariantMerge(ctype, blobs[idx - 1].id, b.id);
        });
        btnRow.appendChild(mergeBtn);
      }

      card.appendChild(top);
      card.appendChild(imgWrap);
      card.appendChild(inputRow);
      card.appendChild(btnRow);
      updateVariantCardStateInPlace(card, b, inp, ctype);
      cfEls.varReviewGrid.appendChild(card);
    });
  }

  function recomputeVariantSlotClient(caseType) {
    const data = cfState.variants[caseType];
    if (!data || !data.uploaded) return;
    const blobs = data.blobs || [];
    const wrongCase = [];
    const invalidIds = [];
    const unlabeledIds = [];
    let activeCount = 0;

    blobs.forEach((b) => {
      if (b.ignored) {
        b.case_error = "";
        b.case_fix = "";
        return;
      }
      const ch = String(b.label || "").trim();
      if (!ch) {
        b.case_error = "";
        b.case_fix = "";
        unlabeledIds.push(b.id);
        return;
      }
      const check = validateVariantCharClient(ch, caseType);
      if (!check.ok) {
        b.case_error = check.msg;
        b.case_fix = check.fix;
        if (check.fix) {
          wrongCase.push({ blob_id: b.id, char: ch, fix: check.fix });
        } else {
          invalidIds.push(b.id);
        }
        return;
      }
      b.case_error = "";
      b.case_fix = "";
      activeCount += 1;
    });

    const errs = [];
    if (wrongCase.length > 0) {
      const first = wrongCase[0];
      const kindLbl = caseType === "lower" ? "huruf kecil (a–z)" : "huruf kapital (A–Z)";
      errs.push(
        `Ada ${wrongCase.length} huruf salah kapitalisasi (misal #${first.blob_id}: '${first.char}' seharusnya '${first.fix}'). Bagian ini khusus ${kindLbl}.`
      );
    }
    if (invalidIds.length > 0) {
      const kindShort = caseType === "lower" ? "a–z" : "A–Z";
      errs.push(`Label harus tepat 1 huruf ${kindShort} (periksa kotak #${invalidIds.slice(0, 5).join(", #")}).`);
    }
    if (unlabeledIds.length > 0) {
      errs.push(
        `Ada ${unlabeledIds.length} potongan variasi yang belum diketik hurufnya. Ketik hurufnya atau klik 'Abaikan' jika bukan huruf.`
      );
    }

    data.active_count = activeCount;
    data.is_valid = wrongCase.length === 0 && invalidIds.length === 0 && unlabeledIds.length === 0;
    data.validation_errors = errs;
  }

  function updateVariantSlotHeaderDOM(caseType) {
    const data = cfState.variants[caseType];
    updateVariantSummaryButtons();
    if (!data || !data.uploaded || cfState.varTab !== caseType) return;

    if (cfEls.varStatDetected) cfEls.varStatDetected.textContent = String(data.detected_count || 0);
    if (cfEls.varStatMapped) cfEls.varStatMapped.textContent = String(data.active_count || 0);
    if (cfEls.varStatusPill) {
      cfEls.varStatusPill.textContent = data.is_valid ? "Siap" : "Perlu Cek";
      cfEls.varStatusPill.classList.toggle("is-ready", Boolean(data.is_valid));
    }
    if (cfEls.varContactImg && data.contact_sheet_url) {
      if (cfEls.varContactImg.getAttribute("src") !== data.contact_sheet_url) {
        cfEls.varContactImg.src = data.contact_sheet_url;
      }
    }
    if (cfEls.varMergeGroup) {
      const lvl = data.merge_level || "normal";
      cfEls.varMergeGroup.querySelectorAll(".pill[data-var-merge]").forEach((p) => {
        p.classList.toggle("active", p.dataset.varMerge === lvl);
      });
    }
    if (cfEls.varErrors) {
      const errs = data.validation_errors || [];
      if (errs.length > 0) {
        cfEls.varErrors.innerHTML = "";
        errs.forEach((msg) => {
          const p = document.createElement("p");
          p.textContent = msg;
          cfEls.varErrors.appendChild(p);
        });
        cfEls.varErrors.classList.remove("hidden");
      } else {
        cfEls.varErrors.innerHTML = "";
        cfEls.varErrors.classList.add("hidden");
      }
    }
  }

  function updateVariantCardStateInPlace(card, blob, inp, caseType) {
    if (!card || !blob) return;
    const check = blob.ignored ? { ok: true, msg: "", fix: "" } : validateVariantCharClient(blob.label, caseType);
    const isEmptyActive = !blob.ignored && !String(blob.label || "").trim();
    const hasCaseErr = !blob.ignored && (!check.ok || Boolean(blob.case_error));
    const hints = blob.hints || [];

    card.classList.toggle("is-ignored", Boolean(blob.ignored));
    card.classList.toggle("is-error", Boolean(hasCaseErr || isEmptyActive));
    card.classList.toggle("is-warn", !hasCaseErr && !isEmptyActive && hints.length > 0);

    const existingErr = card.querySelector(".cf-case-err-box");
    if (!hasCaseErr) {
      if (existingErr) existingErr.remove();
      return;
    }

    const errMsgText = check.msg || blob.case_error || "Format huruf tidak sesuai.";
    const fixChar = check.fix || blob.case_fix || "";
    const errKey = `${errMsgText}|${fixChar}`;
    if (existingErr && existingErr.dataset.errKey === errKey) {
      return;
    }
    if (existingErr) existingErr.remove();

    const errBox = document.createElement("div");
    errBox.className = "cf-case-err-box";
    errBox.dataset.errKey = errKey;
    const errSpan = document.createElement("span");
    errSpan.textContent = errMsgText;
    errBox.appendChild(errSpan);
    if (fixChar) {
      const fixBtn = document.createElement("button");
      fixBtn.type = "button";
      fixBtn.className = "cf-case-fix-btn";
      fixBtn.textContent = `Ubah ke '${fixChar}'`;
      fixBtn.addEventListener("mousedown", (ev) => {
        ev.preventDefault();
      });
      fixBtn.addEventListener("click", () => {
        if (inp) inp.value = fixChar;
        applyVariantLabelLive(caseType, blob.id, card, inp, fixChar, true);
        if (inp) {
          inp.focus();
          inp.select();
        }
      });
      errBox.appendChild(fixBtn);
    }
    const btnRow = card.querySelector(".cf-blob-actions");
    if (btnRow) {
      card.insertBefore(errBox, btnRow);
    } else {
      card.appendChild(errBox);
    }
  }

  function navigateVariantGridInput(currentInp, direction) {
    if (!cfEls.varReviewGrid || !currentInp) return;
    const inputs = Array.from(cfEls.varReviewGrid.querySelectorAll(".cf-var-char-input:not(:disabled)"));
    const curPos = inputs.indexOf(currentInp);
    if (curPos < 0 || inputs.length <= 1) return;

    let target = null;
    if (direction === "next") {
      if (curPos + 1 < inputs.length) target = inputs[curPos + 1];
    } else if (direction === "prev") {
      if (curPos - 1 >= 0) target = inputs[curPos - 1];
    } else if (direction === "up" || direction === "down") {
      // Kelompokkan kartu menjadi baris visual berdasarkan posisi Y aktual di grid CSS
      const rows = [];
      inputs.forEach((el) => {
        const cardEl = el.closest(".cf-blob-card") || el;
        const rect = cardEl.getBoundingClientRect();
        const cx = rect.left + rect.width * 0.5;
        let row = rows.find((r) => Math.abs(r.top - rect.top) <= 14);
        if (!row) {
          row = { top: rect.top, items: [] };
          rows.push(row);
        }
        row.items.push({ el, cx });
      });
      rows.sort((a, b) => a.top - b.top);
      let curRowIdx = -1;
      let curCx = 0;
      for (let r = 0; r < rows.length; r += 1) {
        const hit = rows[r].items.find((it) => it.el === currentInp);
        if (hit) {
          curRowIdx = r;
          curCx = hit.cx;
          break;
        }
      }
      const nextRowIdx = direction === "down" ? curRowIdx + 1 : curRowIdx - 1;
      if (curRowIdx >= 0 && nextRowIdx >= 0 && nextRowIdx < rows.length) {
        let best = rows[nextRowIdx].items[0];
        let bestDist = Math.abs(best.cx - curCx);
        rows[nextRowIdx].items.forEach((it) => {
          const d = Math.abs(it.cx - curCx);
          if (d < bestDist) {
            bestDist = d;
            best = it;
          }
        });
        target = best.el;
      }
    }

    if (target) {
      target.focus();
      if (target.value) target.select();
      const targetCard = target.closest(".cf-blob-card");
      if (targetCard && typeof targetCard.scrollIntoView === "function") {
        targetCard.scrollIntoView({ block: "nearest", behavior: "smooth" });
      }
    }
  }

  const _dirtyVariantLabels = { lower: new Map(), upper: new Map() };
  let _variantAutoSaveTimer = null;
  let _variantSavePromise = null;

  function clearDirtyVariantLabels(caseType = null) {
    if (_variantAutoSaveTimer) {
      clearTimeout(_variantAutoSaveTimer);
      _variantAutoSaveTimer = null;
    }
    if (caseType && _dirtyVariantLabels[caseType]) {
      _dirtyVariantLabels[caseType].clear();
    } else {
      _dirtyVariantLabels.lower.clear();
      _dirtyVariantLabels.upper.clear();
    }
  }

  function findLiveVariantBlob(caseType, blobId) {
    const slot = cfState.variants[caseType];
    if (!slot || !Array.isArray(slot.blobs)) return null;
    return slot.blobs.find((x) => Number(x.id) === Number(blobId)) || null;
  }

  function applyVariantLabelLive(caseType, blobId, card, inp, newLabel, immediateSave = false) {
    const blob = findLiveVariantBlob(caseType, blobId);
    if (!blob) return;
    const clean = String(newLabel || "").trim();
    const prev = String(blob.label || "");
    blob.label = clean;
    blob.ignored = false;

    recomputeVariantSlotClient(caseType);
    updateVariantCardStateInPlace(card, blob, inp, caseType);
    updateVariantSlotHeaderDOM(caseType);

    if (clean !== prev || _dirtyVariantLabels[caseType].has(blob.id)) {
      _dirtyVariantLabels[caseType].set(blob.id, {
        blob_id: blob.id,
        label: clean,
        ignored: false,
      });
    }

    if (_variantAutoSaveTimer) {
      clearTimeout(_variantAutoSaveTimer);
      _variantAutoSaveTimer = null;
    }
    if (immediateSave) {
      flushPendingVariantSaves();
    } else if (_dirtyVariantLabels[caseType].size > 0) {
      _variantAutoSaveTimer = setTimeout(() => {
        _variantAutoSaveTimer = null;
        flushPendingVariantSaves();
      }, 160);
    }
  }

  async function flushPendingVariantSaves() {
    if (_variantAutoSaveTimer) {
      clearTimeout(_variantAutoSaveTimer);
      _variantAutoSaveTimer = null;
    }
    if (_variantSavePromise) {
      await _variantSavePromise;
    }
    if (!cfState.jobId) return;

    const runFlush = (async () => {
      for (const ctype of ["lower", "upper"]) {
        while (_dirtyVariantLabels[ctype].size > 0 && cfState.jobId) {
          const items = Array.from(_dirtyVariantLabels[ctype].values());
          _dirtyVariantLabels[ctype].clear();
          try {
            const res = await fetch(
              `/api/custom-fonts/jobs/${encodeURIComponent(cfState.jobId)}/variants/${ctype}/labels`,
              {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ items }),
              }
            );
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
              showBannerError(data.detail || "Gagal menyimpan huruf variasi.");
              return;
            }
            // Merge status server tanpa menimpa ketikan lokal yang lebih baru
            const curSlot = cfState.variants[ctype];
            if (curSlot && Array.isArray(curSlot.blobs) && Array.isArray(data.blobs)) {
              const srvById = new Map(data.blobs.map((sb) => [Number(sb.id), sb]));
              curSlot.blobs.forEach((lb) => {
                if (_dirtyVariantLabels[ctype].has(lb.id)) return;
                const sb = srvById.get(Number(lb.id));
                if (!sb) return;
                lb.label = sb.label;
                lb.ignored = sb.ignored;
                lb.case_error = sb.case_error;
                lb.case_fix = sb.case_fix;
              });
              recomputeVariantSlotClient(ctype);
              updateVariantSlotHeaderDOM(ctype);
            } else if (_dirtyVariantLabels[ctype].size === 0) {
              cfState.variants[ctype] = data;
              updateVariantSlotHeaderDOM(ctype);
            }
          } catch {
            showBannerError("Gagal terhubung ke server saat menyimpan huruf variasi.");
            return;
          }
        }
      }
    })();

    _variantSavePromise = runFlush;
    try {
      await runFlush;
    } finally {
      if (_variantSavePromise === runFlush) {
        _variantSavePromise = null;
      }
    }
  }

  async function uploadVariantFile(file) {
    if (!file || !cfState.jobId || cfState.varBusy) return;
    showBannerError("");
    const ctype = cfState.varTab;
    const lower = (file.name || "").toLowerCase();
    const okType =
      file.type === "image/jpeg" ||
      file.type === "image/png" ||
      lower.endsWith(".jpg") ||
      lower.endsWith(".jpeg") ||
      lower.endsWith(".png");
    if (!okType) {
      showBannerError("Gunakan file JPG atau PNG untuk foto variasi.");
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      showBannerError("Ukuran foto variasi terlalu besar (maksimal 15 MB).");
      return;
    }

    cfState.varBusy = true;
    renderVariantStepUI();
    try {
      const fd = new FormData();
      fd.append("photo", file);
      const res = await fetch(`/api/custom-fonts/jobs/${encodeURIComponent(cfState.jobId)}/variants/${ctype}`, {
        method: "POST",
        body: fd,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showBannerError(data.detail || "Gagal menganalisis foto variasi huruf.");
        return;
      }
      cfState.variants[ctype] = data;
      clearDirtyVariantLabels(ctype);
    } catch {
      showBannerError("Gagal terhubung ke server lokal saat mengunggah foto variasi.");
    } finally {
      cfState.varBusy = false;
      if (cfEls.varPhotoInput) cfEls.varPhotoInput.value = "";
      renderVariantStepUI();
      if (cfEls.varReviewGrid && cfState.varTab === ctype) {
        const firstInp = cfEls.varReviewGrid.querySelector(".cf-var-char-input:not(:disabled)");
        if (firstInp) firstInp.focus();
      }
    }
  }

  let _pendingVariantUpdates = null;

  async function sendVariantLabelsUpdate(caseType, items, focusBlobId = null) {
    if (!cfState.jobId) return;
    if (cfState.isMutating) {
      if (!_pendingVariantUpdates || _pendingVariantUpdates.caseType !== caseType) {
        _pendingVariantUpdates = { caseType, items: [...items], focusBlobId };
      } else {
        const byId = new Map(_pendingVariantUpdates.items.map((it) => [it.blob_id, it]));
        items.forEach((it) => byId.set(it.blob_id, it));
        _pendingVariantUpdates.items = Array.from(byId.values());
        if (focusBlobId !== null) _pendingVariantUpdates.focusBlobId = focusBlobId;
      }
      return;
    }
    cfState.isMutating = true;
    showBannerError("");
    try {
      const res = await fetch(`/api/custom-fonts/jobs/${encodeURIComponent(cfState.jobId)}/variants/${caseType}/labels`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showBannerError(data.detail || "Gagal menyimpan huruf variasi.");
        return;
      }
      cfState.variants[caseType] = data;
      renderVariantStepUI();
      if (focusBlobId !== null && cfEls.varReviewGrid && cfState.varTab === caseType) {
        const nextCard = cfEls.varReviewGrid.querySelector(`.cf-blob-card[data-var-blob-id="${focusBlobId}"] .cf-var-char-input:not(:disabled)`);
        if (nextCard) {
          nextCard.focus();
          nextCard.select();
        }
      }
    } catch {
      showBannerError("Gagal terhubung ke server saat menyimpan huruf variasi.");
    } finally {
      cfState.isMutating = false;
      if (_pendingVariantUpdates) {
        const queued = _pendingVariantUpdates;
        _pendingVariantUpdates = null;
        sendVariantLabelsUpdate(queued.caseType, queued.items, queued.focusBlobId);
      }
    }
  }

  async function sendVariantMerge(caseType, targetBlobId, sourceBlobId) {
    if (!cfState.jobId || cfState.isMutating) return;
    cfState.isMutating = true;
    showBannerError("");
    try {
      const res = await fetch(`/api/custom-fonts/jobs/${encodeURIComponent(cfState.jobId)}/variants/${caseType}/merge`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target_blob_id: targetBlobId, source_blob_id: sourceBlobId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showBannerError(data.detail || "Gagal menggabungkan potongan variasi.");
        return;
      }
      cfState.variants[caseType] = data;
      renderVariantStepUI();
    } catch {
      showBannerError("Gagal terhubung ke server saat menggabungkan potongan variasi.");
    } finally {
      cfState.isMutating = false;
    }
  }

  async function sendVariantRemerge(caseType, mergeLevel) {
    if (!cfState.jobId || cfState.isMutating) return;
    cfState.isMutating = true;
    showBannerError("");
    try {
      const res = await fetch(`/api/custom-fonts/jobs/${encodeURIComponent(cfState.jobId)}/variants/${caseType}/remerge`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ merge_level: mergeLevel }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showBannerError(data.detail || "Gagal mengatur toleransi coretan putus variasi.");
        return;
      }
      cfState.variants[caseType] = data;
      renderVariantStepUI();
    } catch {
      showBannerError("Gagal terhubung ke server saat mengatur toleransi variasi.");
    } finally {
      cfState.isMutating = false;
    }
  }

  async function clearVariantSlot(caseType) {
    if (!cfState.jobId || cfState.isMutating) return;
    clearDirtyVariantLabels(caseType);
    cfState.isMutating = true;
    showBannerError("");
    try {
      const res = await fetch(`/api/custom-fonts/jobs/${encodeURIComponent(cfState.jobId)}/variants/${caseType}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        cfState.variants[caseType] = data;
      }
      renderVariantStepUI();
    } catch {
      showBannerError("Gagal menghapus slot variasi.");
    } finally {
      cfState.isMutating = false;
    }
  }

  // ── Event Binding ─────────────────────────────────────────────────────────

  if (cfEls.btnOpen) {
    cfEls.btnOpen.addEventListener("click", openModal);
  }
  if (cfEls.btnClose) {
    cfEls.btnClose.addEventListener("click", closeModal);
  }
  if (cfEls.btnCancel) {
    cfEls.btnCancel.addEventListener("click", closeModal);
  }
  if (cfEls.modal) {
    cfEls.modal.addEventListener("click", (e) => {
      // Cegah tutup tak sengaja saat sedang memproses, review basic, atau pemetaan variasi
      if (
        e.target === cfEls.modal &&
        cfState.step !== "processing" &&
        cfState.step !== "review" &&
        cfState.step !== "variants"
      ) {
        closeModal();
      }
    });
  }

  if (cfEls.charsetGroup) {
    cfEls.charsetGroup.addEventListener("click", (e) => {
      const pill = e.target.closest(".pill[data-charset]");
      if (!pill) return;
      cfState.charsetMode = pill.dataset.charset;
      cfEls.charsetGroup.querySelectorAll(".pill").forEach((p) => {
        p.classList.toggle("active", p.dataset.charset === cfState.charsetMode);
      });
      renderGuideRows();
    });
  }

  if (cfEls.dropzone && cfEls.photoInput) {
    cfEls.dropzone.addEventListener("click", () => cfEls.photoInput.click());
    cfEls.dropzone.addEventListener("dragover", (e) => {
      e.preventDefault();
      cfEls.dropzone.classList.add("is-dragover");
    });
    cfEls.dropzone.addEventListener("dragleave", () => {
      cfEls.dropzone.classList.remove("is-dragover");
    });
    cfEls.dropzone.addEventListener("drop", (e) => {
      e.preventDefault();
      cfEls.dropzone.classList.remove("is-dragover");
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      handleSelectedPhoto(f);
    });
  }
  if (cfEls.photoInput) {
    cfEls.photoInput.addEventListener("change", (e) => {
      const f = e.target.files && e.target.files[0];
      handleSelectedPhoto(f);
    });
  }
  if (cfEls.btnChangePhoto && cfEls.photoInput) {
    cfEls.btnChangePhoto.addEventListener("click", () => cfEls.photoInput.click());
  }

  if (cfEls.btnAnalyze) cfEls.btnAnalyze.addEventListener("click", submitAnalyzeJob);
  if (cfEls.btnNextVariants) cfEls.btnNextVariants.addEventListener("click", openVariantsStep);
  if (cfEls.btnBackReview) {
    cfEls.btnBackReview.addEventListener("click", () => {
      setStep("review");
      if (cfState.reviewData) renderReviewData(cfState.reviewData);
    });
  }
  if (cfEls.btnVariantsBuild) cfEls.btnVariantsBuild.addEventListener("click", submitBuildJob);
  if (cfEls.btnUseEditor) cfEls.btnUseEditor.addEventListener("click", applyBuiltFontInEditor);
  if (cfEls.btnReupload) cfEls.btnReupload.addEventListener("click", resetWizardToUpload);

  if (cfEls.varTabs) {
    cfEls.varTabs.addEventListener("click", async (e) => {
      const btn = e.target.closest(".cf-var-tab-btn[data-var-tab]");
      if (!btn || cfState.varBusy) return;
      await flushPendingVariantSaves();
      cfState.varTab = btn.dataset.varTab;
      renderVariantStepUI();
    });
  }
  if (cfEls.varDropzone && cfEls.varPhotoInput) {
    cfEls.varDropzone.addEventListener("click", () => cfEls.varPhotoInput.click());
    cfEls.varDropzone.addEventListener("dragover", (e) => {
      e.preventDefault();
      cfEls.varDropzone.classList.add("is-dragover");
    });
    cfEls.varDropzone.addEventListener("dragleave", () => {
      cfEls.varDropzone.classList.remove("is-dragover");
    });
    cfEls.varDropzone.addEventListener("drop", (e) => {
      e.preventDefault();
      cfEls.varDropzone.classList.remove("is-dragover");
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      uploadVariantFile(f);
    });
  }
  if (cfEls.varPhotoInput) {
    cfEls.varPhotoInput.addEventListener("change", (e) => {
      const f = e.target.files && e.target.files[0];
      uploadVariantFile(f);
    });
  }
  if (cfEls.varBtnReplace && cfEls.varPhotoInput) {
    cfEls.varBtnReplace.addEventListener("click", () => cfEls.varPhotoInput.click());
  }
  if (cfEls.varBtnClear) {
    cfEls.varBtnClear.addEventListener("click", () => clearVariantSlot(cfState.varTab));
  }
  if (cfEls.varMergeGroup) {
    cfEls.varMergeGroup.addEventListener("click", async (e) => {
      const btn = e.target.closest(".pill[data-var-merge]");
      if (!btn) return;
      await flushPendingVariantSaves();
      sendVariantRemerge(cfState.varTab, btn.dataset.varMerge);
    });
  }
  if (cfEls.varContactImg) {
    cfEls.varContactImg.addEventListener("click", () => cfEls.varContactImg.classList.toggle("is-zoomed"));
  }
  if (cfEls.btnBackLibrary) {
    cfEls.btnBackLibrary.addEventListener("click", () => {
      closeModal();
      const app = getApp();
      if (app) app.openMoreFontsModal();
    });
  }

  if (cfEls.mergeLevelGroup) {
    cfEls.mergeLevelGroup.addEventListener("click", (e) => {
      const btn = e.target.closest(".pill[data-merge-level]");
      if (!btn) return;
      sendRemergeLevel(btn.dataset.mergeLevel);
    });
  }
  if (cfEls.btnAutoShift) {
    cfEls.btnAutoShift.addEventListener("click", () => sendLabelsUpdate([], true, false));
  }
  if (cfEls.btnResetLabels) {
    cfEls.btnResetLabels.addEventListener("click", () => sendLabelsUpdate([], false, true));
  }
  if (cfEls.btnFilterIssues) {
    cfEls.btnFilterIssues.addEventListener("click", () => {
      cfState.filterIssuesOnly = !cfState.filterIssuesOnly;
      cfEls.btnFilterIssues.setAttribute("aria-pressed", cfState.filterIssuesOnly ? "true" : "false");
      cfEls.btnFilterIssues.classList.toggle("active", cfState.filterIssuesOnly);
      if (cfState.reviewData) renderReviewData(cfState.reviewData);
    });
  }
  if (cfEls.contactImg) {
    cfEls.contactImg.addEventListener("click", () => {
      cfEls.contactImg.classList.toggle("is-zoomed");
    });
  }

  if (cfEls.liveSampleInput && cfEls.liveSampleRender) {
    cfEls.liveSampleInput.addEventListener("input", () => {
      cfEls.liveSampleRender.textContent = cfEls.liveSampleInput.value || " ";
    });
  }
  if (cfEls.donePreviewTabs) {
    cfEls.donePreviewTabs.addEventListener("click", (e) => {
      const btn = e.target.closest(".pill[data-done-view]");
      if (!btn) return;
      const v = btn.dataset.doneView;
      cfEls.donePreviewTabs.querySelectorAll(".pill").forEach((p) => {
        p.classList.toggle("active", p.dataset.doneView === v);
      });
      if (cfEls.donePreviewImg) cfEls.donePreviewImg.classList.toggle("hidden", v !== "preview");
      if (cfEls.doneGlyphsImg) cfEls.doneGlyphsImg.classList.toggle("hidden", v !== "glyphs");
    });
  }

  renderGuideRows();

  window.HWCustomFonts = {
    openModal,
    closeModal,
    isOpen,
    renderLibrary,
  };

  // Sinkronisasi langsung bila app.js sudah lebih dulu memuat /api/styles
  const app = getApp();
  if (app && app.state && Array.isArray(app.state.stylesAll) && app.state.stylesAll.length > 0) {
    renderLibrary(app.state.stylesAll.filter((s) => Boolean(s.is_custom)));
  }
})();

