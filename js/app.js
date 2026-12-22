/* Main Application Controller for حاضر (Arabic Daily Worker Attendance System) */
(function () {
  "use strict";

  const S = window.HaderStore;
  const QR = window.HaderQR;

  const state = {
    data: S.loadState(),
    view: "dashboard",
    // Dashboard filters
    dashFilter: "all",
    dashSearch: "",
    // Kiosk state
    kioskTab: "pick", // "pick" | "qr"
    kioskSelectedId: null,
    kioskPin: "",
    kioskQrInput: "",
    kioskNote: "",
    kioskGps: null,
    kioskGpsStatus: "",
    kioskPhoto: null,
    kioskCameraActive: false,
    kioskStream: null,
    kioskLastReceipt: null,
    // QR camera scan
    qrScanActive: false,
    qrScanStream: null,
    qrScanTimer: null,
    // Workers filters
    workersSearch: "",
    workersDept: "all",
    // Reports state
    reportTab: "daily", // "daily" | "monthly"
    reportDate: S.toDateKey(new Date()),
    reportMonth: S.toDateKey(new Date()).slice(0, 7)
  };

  const AVATAR_COLORS = [
    "#0f766e", "#0369a1", "#4338ca", "#047857",
    "#b45309", "#7c3aed", "#be123c", "#0e7490"
  ];

  const VIEW_META = {
    dashboard: {
      title: "لوحة اليوم",
      subtitle: "متابعة فورية لحضور وانصراف العمال"
    },
    kiosk: {
      title: "بوابة تسجيل الحضور",
      subtitle: "إثبات الحضور والانصراف عبر الرمز السري أو بطاقة QR أو الموقع والصورة"
    },
    workers: {
      title: "العمال والبطاقات",
      subtitle: "إدارة بيانات العمال وإصدار بطاقات الهوية برمز QR"
    },
    reports: {
      title: "السجل والتقارير",
      subtitle: "مراجعة الكشوف اليومية والملخص الشهري والتصدير والطباعة"
    },
    settings: {
      title: "الإعدادات والنسخ الاحتياطي",
      subtitle: "تخصيص بيانات المؤسسة ومواعيد الدوام وطرق التحقق"
    }
  };

  // ==================== HELPERS ====================
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function initials(name) {
    const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return "ع";
    if (parts.length === 1) return parts[0].slice(0, 2);
    return parts[0][0] + " " + parts[parts.length - 1][0];
  }

  function persist() {
    const ok = S.saveState(state.data);
    if (!ok) {
      toast("تعذر الحفظ المحلي: مساحة المتصفح ممتلئة (جرب حذف الصور القديمة أو تصدير نسخة احتياطية).", "warning");
    }
  }

  function toast(message, type = "default") {
    const box = $("#toastContainer");
    const el = document.createElement("div");
    el.className = `toast ${type}`;
    el.textContent = message;
    box.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transition = "opacity 0.22s";
      setTimeout(() => el.remove(), 240);
    }, 3200);
  }

  function getActiveWorkers() {
    return state.data.workers.filter((w) => w.active);
  }

  function getWorkerById(id) {
    return state.data.workers.find((w) => w.id === id) || null;
  }

  function getDepartments() {
    const set = new Set();
    for (const w of state.data.workers) {
      if (w.department) set.add(w.department.trim());
    }
    return Array.from(set);
  }

  function statusBadgeHTML(rec) {
    if (!rec) {
      return `<span class="badge badge-pending">لم يسجل بعد</span>`;
    }
    if (rec.status === "present" && rec.checkOut) {
      return `<span class="badge badge-completed">منصرف</span>`;
    }
    if (rec.status === "late" && rec.checkOut) {
      return `<span class="badge badge-completed">متأخر • منصرف</span>`;
    }
    if (rec.status === "present") {
      return `<span class="badge badge-present">حاضر الآن</span>`;
    }
    if (rec.status === "late") {
      const lm = rec.lateMinutes ? ` (${rec.lateMinutes} د)` : "";
      return `<span class="badge badge-late">متأخر${lm}</span>`;
    }
    if (rec.status === "absent") {
      return `<span class="badge badge-absent">غائب</span>`;
    }
    if (rec.status === "leave") {
      return `<span class="badge badge-leave">إجازة</span>`;
    }
    return `<span class="badge badge-pending">لم يسجل بعد</span>`;
  }

  function proofTagsHTML(rec) {
    if (!rec) return `<span class="form-hint">—</span>`;
    const tags = [];
    if (rec.method) tags.push(`<span class="proof-tag">${esc(S.methodLabel(rec.method))}</span>`);
    if (rec.gps) tags.push(`<span class="proof-tag">📍 GPS</span>`);
    if (rec.photo) tags.push(`<span class="proof-tag">📷 صورة</span>`);
    if (rec.note) tags.push(`<span class="proof-tag" title="${esc(rec.note)}">ملاحظة</span>`);
    return tags.length ? `<div class="proof-tags">${tags.join("")}</div>` : `<span class="form-hint">—</span>`;
  }

  function stopKioskCamera() {
    if (state.kioskStream) {
      state.kioskStream.getTracks().forEach((t) => t.stop());
      state.kioskStream = null;
    }
    state.kioskCameraActive = false;
  }

  function stopQrScanner() {
    if (state.qrScanTimer) {
      clearInterval(state.qrScanTimer);
      state.qrScanTimer = null;
    }
    if (state.qrScanStream) {
      state.qrScanStream.getTracks().forEach((t) => t.stop());
      state.qrScanStream = null;
    }
    state.qrScanActive = false;
  }

  // ==================== CHROME & CLOCK ====================
  function updateChrome() {
    const s = state.data.settings;
    const orgShort = s.orgName || "حاضر";
    $("#sidebarOrgName").textContent = orgShort;
    $("#sidebarShiftTime").textContent = `${s.shiftStart} — ${s.shiftEnd}`;
    $("#navWorkersCount").textContent = String(getActiveWorkers().length);

    const meta = VIEW_META[state.view] || VIEW_META.dashboard;
    $("#pageTitle").textContent = meta.title;
    $("#pageSubtitle").textContent = meta.subtitle;

    $$(".nav-item, .bottom-nav-item").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.view === state.view);
    });
  }

  function updateClock() {
    const now = new Date();
    const hhmmss = `${S.pad2(now.getHours())}:${S.pad2(now.getMinutes())}:${S.pad2(now.getSeconds())}`;
    const dateKey = S.toDateKey(now);
    const dateText = S.formatDateAr(dateKey, true);

    const topTime = $("#liveClockTime");
    const topDate = $("#liveClockDate");
    if (topTime) topTime.textContent = hhmmss;
    if (topDate) topDate.textContent = dateText;

    const kioskTime = $("#kioskLiveTime");
    const kioskDate = $("#kioskLiveDate");
    if (kioskTime) kioskTime.textContent = hhmmss;
    if (kioskDate) kioskDate.textContent = dateText;
  }

  function navigate(view) {
    if (state.view === "kiosk" && view !== "kiosk") {
      stopKioskCamera();
      stopQrScanner();
    }
    state.view = view;
    if (view === "kiosk" && state.data.settings.autoGps && !state.kioskGps) {
      captureGps(true);
    }
    render();
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  // ==================== MODAL ====================
  function openModal(title, bodyHTML, onMount) {
    $("#modalTitle").textContent = title;
    $("#modalBody").innerHTML = bodyHTML;
    $("#modalBackdrop").hidden = false;
    document.body.style.overflow = "hidden";
    if (typeof onMount === "function") onMount($("#modalBody"));
  }

  function closeModal() {
    $("#modalBackdrop").hidden = true;
    $("#modalBody").innerHTML = "";
    document.body.style.overflow = "";
  }

  // ==================== GPS & CAMERA ====================
  function captureGps(silent = false) {
    if (!navigator.geolocation) {
      state.kioskGpsStatus = "المتصفح لا يدعم تحديد الموقع الجغرافي.";
      if (!silent) toast(state.kioskGpsStatus, "warning");
      if (state.view === "kiosk") updateKioskProofBox();
      return;
    }
    state.kioskGpsStatus = "جاري تحديد الموقع...";
    if (state.view === "kiosk") updateKioskProofBox();
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        state.kioskGps = {
          lat: Number(pos.coords.latitude.toFixed(5)),
          lng: Number(pos.coords.longitude.toFixed(5)),
          accuracy: Math.round(pos.coords.accuracy || 0)
        };
        state.kioskGpsStatus = `تم تحديد الموقع (دقة ±${state.kioskGps.accuracy} م)`;
        if (!silent) toast("تم إرفاق الموقع الجغرافي بنجاح.", "success");
        if (state.view === "kiosk") updateKioskProofBox();
      },
      () => {
        state.kioskGpsStatus = "تعذر الحصول على الموقع (تحقق من صلاحية المتصفح).";
        if (!silent) toast(state.kioskGpsStatus, "warning");
        if (state.view === "kiosk") updateKioskProofBox();
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }
    );
  }

  function updateKioskProofBox() {
    const gpsEl = $("#kioskGpsStatusText");
    if (gpsEl) {
      gpsEl.textContent = state.kioskGps
        ? `📍 ${state.kioskGps.lat}, ${state.kioskGps.lng} (±${state.kioskGps.accuracy}م)`
        : state.kioskGpsStatus || "غير مرفق (اختياري)";
    }
  }

  async function startKioskCamera() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      toast("الكاميرا غير مدعومة في هذا المتصفح.", "warning");
      return;
    }
    try {
      stopQrScanner();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 480 }, height: { ideal: 360 } },
        audio: false
      });
      state.kioskStream = stream;
      state.kioskCameraActive = true;
      state.kioskPhoto = null;
      renderKiosk();
      const video = $("#kioskVideo");
      if (video) {
        video.srcObject = stream;
        await video.play();
      }
    } catch (_) {
      toast("تعذر فتح الكاميرا. يرجى السماح بصلاحية الكاميرا.", "warning");
    }
  }

  function takeKioskSnapshot() {
    const video = $("#kioskVideo");
    if (!video || !video.videoWidth) return;
    const maxW = 360;
    const scale = Math.min(1, maxW / video.videoWidth);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext("2d");
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    state.kioskPhoto = canvas.toDataURL("image/jpeg", 0.68);
    stopKioskCamera();
    renderKiosk();
    toast("تم التقاط صورة التحقق بنجاح.", "success");
  }

  async function startQrScanner() {
    if (!("BarcodeDetector" in window)) {
      toast("المسح المباشر بالكاميرا غير مدعوم في هذا المتصفح — يمكنك كتابة الرقم الوظيفي مباشرة.", "warning");
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      toast("الكاميرا غير متاحة في هذا الجهاز.", "warning");
      return;
    }
    try {
      stopKioskCamera();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
        audio: false
      });
      state.qrScanStream = stream;
      state.qrScanActive = true;
      renderKiosk();
      const video = $("#qrScanVideo");
      if (video) {
        video.srcObject = stream;
        await video.play();
      }
      const detector = new window.BarcodeDetector({ formats: ["qr_code"] });
      state.qrScanTimer = setInterval(async () => {
        if (!video || video.readyState < 2) return;
        try {
          const codes = await detector.detect(video);
          if (codes.length && codes[0].rawValue) {
            const val = codes[0].rawValue.trim();
            stopQrScanner();
            selectWorkerByCode(val);
          }
        } catch (_) {
          // ignore frame detection error
        }
      }, 350);
    } catch (_) {
      toast("تعذر تشغيل كاميرا المسح.", "warning");
    }
  }

  function selectWorkerByCode(rawCode) {
    const code = String(rawCode || "").trim().toUpperCase();
    if (!code) return false;
    const worker = getActiveWorkers().find(
      (w) => String(w.code).toUpperCase() === code || w.id.toUpperCase() === code
    );
    if (!worker) {
      toast(`لم يتم العثور على عامل نشط بالرمز: ${rawCode}`, "error");
      return false;
    }
    state.kioskSelectedId = worker.id;
    state.kioskQrInput = worker.code;
    toast(`تم التعرف على العامل: ${worker.name}`, "success");
    renderKiosk();
    return true;
  }

  // ==================== CHECK-IN / CHECK-OUT LOGIC ====================
  function performAttendanceAction(workerId, action, opts = {}) {
    const worker = getWorkerById(workerId);
    if (!worker) return;
    const dateKey = opts.dateKey || S.toDateKey(new Date());
    const nowTime = opts.time || S.formatTimeNow(new Date());
    const existing = S.getRecord(state.data, dateKey, workerId);

    if (action === "checkin") {
      if (existing && existing.checkIn && !opts.override) {
        toast(`${worker.name} مسجل حضوره بالفعل الساعة ${existing.checkIn}`, "warning");
        return;
      }
      const cls = S.classifyCheckInStatus(nowTime, state.data.settings);
      const record = {
        status: cls.status,
        checkIn: nowTime,
        checkOut: null,
        lateMinutes: cls.lateMinutes,
        method: opts.method || "pin",
        gps: opts.gps || null,
        photo: opts.photo || null,
        note: opts.note || ""
      };
      S.setRecord(state.data, dateKey, workerId, record);
      persist();
      const msg =
        cls.status === "late"
          ? `تم تسجيل حضور ${worker.name} الساعة ${nowTime} (تأخر ${cls.lateMinutes} دقيقة)`
          : `تم تسجيل حضور ${worker.name} الساعة ${nowTime} في الموعد`;
      toast(msg, cls.status === "late" ? "warning" : "success");
      return { worker, record, action: "checkin" };
    }

    if (action === "checkout") {
      if (!existing || !existing.checkIn) {
        toast(`لم يُسجل حضور ${worker.name} اليوم بعد.`, "warning");
        return;
      }
      const updated = Object.assign({}, existing, {
        checkOut: nowTime,
        checkoutGps: opts.gps || existing.checkoutGps || null,
        note: opts.note ? (existing.note ? `${existing.note} | ${opts.note}` : opts.note) : existing.note
      });
      S.setRecord(state.data, dateKey, workerId, updated);
      persist();
      const mins = S.computeWorkedMinutes(updated.checkIn, updated.checkOut);
      toast(`تم تسجيل انصراف ${worker.name} الساعة ${nowTime} (المدة: ${S.formatMinutesAsHours(mins)})`, "success");
      return { worker, record: updated, action: "checkout" };
    }
  }

  // ==================== VIEW 1: DASHBOARD ====================
  function renderDashboard() {
    const today = S.toDateKey(new Date());
    const stats = S.getDailyStats(state.data, today);
    const workers = getActiveWorkers();
    const s = state.data.settings;

    // 7-day trend
    const weekDays = [];
    for (let i = 6; i >= 0; i--) {
      const dk = S.addDays(today, -i);
      const dow = S.getDayOfWeek(dk);
      const isWorkday = s.workDays.includes(dow);
      const st = S.getDailyStats(state.data, dk);
      weekDays.push({ dk, dow, isWorkday, st, isToday: i === 0 });
    }

    // Filtered list
    const q = state.dashSearch.trim().toLowerCase();
    const filtered = workers.filter((w) => {
      const rec = S.getRecord(state.data, today, w.id);
      if (state.dashFilter === "pending" && rec) return false;
      if (state.dashFilter === "present" && (!rec || rec.status !== "present" || rec.checkOut)) return false;
      if (state.dashFilter === "late" && (!rec || rec.status !== "late")) return false;
      if (state.dashFilter === "completed" && (!rec || !rec.checkOut)) return false;
      if (state.dashFilter === "absent" && (!rec || rec.status !== "absent")) return false;
      if (state.dashFilter === "leave" && (!rec || rec.status !== "leave")) return false;

      if (q) {
        const hay = `${w.name} ${w.code} ${w.role} ${w.department}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const pPct = stats.total ? (stats.present / stats.total) * 100 : 0;
    const lPct = stats.total ? (stats.late / stats.total) * 100 : 0;
    const lvPct = stats.total ? (stats.leave / stats.total) * 100 : 0;
    const aPct = stats.total ? (stats.absent / stats.total) * 100 : 0;

    const demoBanner = !s.demoNoticeDismissed
      ? `<div class="notice-banner">
          <div><strong>بيانات تجريبية جاهزة:</strong> التطبيق يعمل الآن مع عينة تجريبية من العمال والسجلات المحفوظة محلياً في متصفحك. يمكنك تعديلها أو مسحها من صفحة الإعدادات.</div>
          <button class="btn btn-sm btn-outline" id="dismissDemoBtn" type="button">حسناً</button>
        </div>`
      : "";

    const html = `
      <div class="stack-lg">
        ${demoBanner}

        <section class="kpi-grid">
          <div class="kpi-card">
            <div>
              <div class="kpi-label">إجمالي العمال النشطين</div>
              <div class="kpi-value">${stats.total}</div>
              <div class="kpi-meta">${stats.leave ? `${stats.leave} في إجازة معتمدة` : `نسبة الحضور اليوم ${stats.attendanceRate}%`}</div>
            </div>
            <div class="kpi-icon teal">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
            </div>
          </div>

          <div class="kpi-card">
            <div>
              <div class="kpi-label">حاضرون في الموعد</div>
              <div class="kpi-value" style="color:var(--success)">${stats.present}</div>
              <div class="kpi-meta">${stats.checkedOut ? `${stats.checkedOut} سجلوا انصرافاً` : `الدوام يبدأ ${s.shiftStart}`}</div>
            </div>
            <div class="kpi-icon green">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
            </div>
          </div>

          <div class="kpi-card">
            <div>
              <div class="kpi-label">متأخرون اليوم</div>
              <div class="kpi-value" style="color:var(--warning)">${stats.late}</div>
              <div class="kpi-meta">فترة السماح ${s.graceMinutes} دقيقة</div>
            </div>
            <div class="kpi-icon amber">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
            </div>
          </div>

          <div class="kpi-card">
            <div>
              <div class="kpi-label">لم يسجلوا / غائبون</div>
              <div class="kpi-value" style="color:${stats.absent ? "var(--danger)" : "var(--text)"}">${stats.pending + stats.absent}</div>
              <div class="kpi-meta">${stats.pending} بانتظار التسجيل • ${stats.absent} غائب</div>
            </div>
            <div class="kpi-icon red">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>
            </div>
          </div>
        </section>

        <section class="dashboard-split">
          <div class="card">
            <div class="card-header">
              <div>
                <h2 class="card-title">ملخص التزام اليوم</h2>
                <p class="card-subtitle">${esc(S.formatDateAr(today, true))}</p>
              </div>
              <span class="badge no-dot ${stats.attendanceRate >= 80 ? "badge-present" : stats.attendanceRate >= 50 ? "badge-late" : "badge-pending"}">نسبة الحضور ${stats.attendanceRate}%</span>
            </div>
            <div class="card-body progress-card-content">
              <div class="attendance-bar-track" aria-label="شريط توزيع الحضور">
                <div class="bar-seg present" style="width:${pPct}%"></div>
                <div class="bar-seg late" style="width:${lPct}%"></div>
                <div class="bar-seg leave" style="width:${lvPct}%"></div>
                <div class="bar-seg absent" style="width:${aPct}%"></div>
              </div>
              <div class="legend-row">
                <span class="legend-item"><span class="legend-dot" style="background:#10b981"></span>حاضر (${stats.present})</span>
                <span class="legend-item"><span class="legend-dot" style="background:#f59e0b"></span>متأخر (${stats.late})</span>
                <span class="legend-item"><span class="legend-dot" style="background:#6366f1"></span>إجازة (${stats.leave})</span>
                <span class="legend-item"><span class="legend-dot" style="background:#ef4444"></span>غائب (${stats.absent})</span>
                <span class="legend-item"><span class="legend-dot" style="background:#cbd5e1"></span>لم يسجل (${stats.pending})</span>
              </div>
              <div class="toolbar" style="padding-top:6px;border-top:1px solid var(--border)">
                <div class="form-hint">الدوام الرسمي: <strong class="tabular">${esc(s.shiftStart)} — ${esc(s.shiftEnd)}</strong></div>
                <div class="row-actions">
                  <button class="btn btn-sm btn-primary" id="dashGoKioskBtn" type="button">فتح بوابة التسجيل</button>
                  ${stats.pending > 0 ? `<button class="btn btn-sm btn-outline" id="markPendingAbsentBtn" type="button">تسجيل الباقي غائب (${stats.pending})</button>` : ""}
                </div>
              </div>
            </div>
          </div>

          <div class="card">
            <div class="card-header">
              <div>
                <h2 class="card-title">الحضور خلال آخر 7 أيام</h2>
                <p class="card-subtitle">مقارنة يومية للحضور والتأخير</p>
              </div>
            </div>
            <div class="card-body">
              <div class="weekly-chart">
                ${weekDays
                  .map((item) => {
                    const tot = item.st.total || 1;
                    const ph = item.isWorkday ? Math.round((item.st.present / tot) * 100) : 0;
                    const lh = item.isWorkday ? Math.round((item.st.late / tot) * 100) : 0;
                    const lvh = item.isWorkday ? Math.round((item.st.leave / tot) * 100) : 0;
                    return `
                      <div class="chart-col ${item.isToday ? "today" : ""}" title="${esc(S.formatDateAr(item.dk, true))} — ${item.isWorkday ? `حضور ${item.st.attendanceRate}%` : "عطلة أسبوعية"}">
                        <span class="chart-pct">${item.isWorkday ? `${item.st.attendanceRate}%` : "عطلة"}</span>
                        <div class="chart-stack-wrap ${item.isWorkday ? "" : "offday"}">
                          ${item.isWorkday ? `
                            <div class="chart-seg leave" style="height:${lvh}%"></div>
                            <div class="chart-seg late" style="height:${lh}%"></div>
                            <div class="chart-seg present" style="height:${ph}%"></div>
                          ` : ""}
                        </div>
                        <span class="chart-day">${S.DAY_NAMES_AR[item.dow]}</span>
                      </div>
                    `;
                  })
                  .join("")}
              </div>
            </div>
          </div>
        </section>

        <section class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">كشف حضور اليوم المباشر</h2>
              <p class="card-subtitle">اضغط على زر الحضور أو الانصراف لتحديث السجل فوراً</p>
            </div>
            <div class="search-box">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
              <input type="search" id="dashSearchInput" placeholder="بحث بالاسم أو الرقم أو القسم..." value="${esc(state.dashSearch)}" />
            </div>
          </div>
          <div class="card-body" style="padding-bottom:10px;padding-top:12px;border-bottom:1px solid var(--border)">
            <div class="chips" id="dashFilterChips">
              ${[
                ["all", `الكل (${workers.length})`],
                ["pending", `لم يسجل (${stats.pending})`],
                ["present", `حاضر الآن (${workers.filter((w) => { const r = S.getRecord(state.data, today, w.id); return r && r.status === "present" && !r.checkOut; }).length})`],
                ["late", `متأخر (${stats.late})`],
                ["completed", `منصرف (${stats.checkedOut})`],
                ["absent", `غائب (${stats.absent})`],
                ["leave", `إجازة (${stats.leave})`]
              ]
                .map(([key, label]) => `<button class="chip ${state.dashFilter === key ? "active" : ""}" data-filter="${key}" type="button">${label}</button>`)
                .join("")}
            </div>
          </div>
          <div class="table-wrap">
            ${filtered.length === 0 ? `
              <div class="empty-state">
                <h3>لا توجد نتائج مطابقة</h3>
                <p>جرب تغيير الفلتر أو البحث بكلمة أخرى.</p>
              </div>
            ` : `
              <table class="data-table">
                <thead>
                  <tr>
                    <th>العامل</th>
                    <th>الحالة</th>
                    <th>وقت الحضور</th>
                    <th>وقت الانصراف</th>
                    <th>ساعات العمل</th>
                    <th>طريقة الإثبات</th>
                    <th>إجراء سريع</th>
                  </tr>
                </thead>
                <tbody>
                  ${filtered
                    .map((w) => {
                      const rec = S.getRecord(state.data, today, w.id);
                      const mins = rec && rec.checkIn && rec.checkOut ? S.computeWorkedMinutes(rec.checkIn, rec.checkOut) : 0;
                      return `
                        <tr>
                          <td>
                            <div class="worker-cell">
                              <div class="avatar" style="background:${esc(w.color || "#0f766e")}1a;color:${esc(w.color || "#0f766e")}">${esc(initials(w.name))}</div>
                              <div>
                                <div class="worker-name">${esc(w.name)}</div>
                                <div class="worker-meta">
                                  <span class="mono-code">${esc(w.code)}</span>
                                  <span>${esc(w.department || w.role)}</span>
                                </div>
                              </div>
                            </div>
                          </td>
                          <td>${statusBadgeHTML(rec)}</td>
                          <td class="tabular">${rec && rec.checkIn ? esc(rec.checkIn) : "—"}</td>
                          <td class="tabular">${rec && rec.checkOut ? esc(rec.checkOut) : "—"}</td>
                          <td class="tabular">${mins ? esc(S.formatMinutesAsHours(mins)) : "—"}</td>
                          <td>${proofTagsHTML(rec)}</td>
                          <td>
                            <div class="row-actions">
                              ${!rec ? `
                                <button class="btn btn-sm btn-success" data-action="quick-in" data-id="${esc(w.id)}" type="button">حضور</button>
                              ` : rec.checkIn && !rec.checkOut ? `
                                <button class="btn btn-sm btn-warning" data-action="quick-out" data-id="${esc(w.id)}" type="button">انصراف</button>
                              ` : ``}
                              ${rec ? `<button class="btn btn-sm btn-outline" data-action="view-proof" data-date="${today}" data-id="${esc(w.id)}" type="button">الإثبات</button>` : ""}
                              <button class="icon-btn" title="تعديل الحالة" data-action="edit-record" data-date="${today}" data-id="${esc(w.id)}" type="button">
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
                              </button>
                            </div>
                          </td>
                        </tr>
                      `;
                    })
                    .join("")}
                </tbody>
              </table>
            `}
          </div>
        </section>
      </div>
    `;

    $("#mainContent").innerHTML = html;

    // Bind events
    $("#dismissDemoBtn")?.addEventListener("click", () => {
      state.data.settings.demoNoticeDismissed = true;
      persist();
      renderDashboard();
    });

    $("#dashGoKioskBtn")?.addEventListener("click", () => navigate("kiosk"));

    $("#markPendingAbsentBtn")?.addEventListener("click", () => {
      openModal(
        "تأكيد تسجيل الغياب",
        `<p>هل تريد تحديد جميع العمال الذين لم يسجلوا اليوم (${stats.pending} عمال) كـ <strong>غائبين</strong>؟ يمكنك تعديل أي حالة لاحقاً.</p>
         <div class="modal-footer">
           <button class="btn btn-outline" id="cancelAbsentBtn" type="button">إلغاء</button>
           <button class="btn btn-danger" id="confirmAbsentBtn" type="button">نعم، تسجيل غياب</button>
         </div>`,
        (body) => {
          $("#cancelAbsentBtn", body).addEventListener("click", closeModal);
          $("#confirmAbsentBtn", body).addEventListener("click", () => {
            for (const w of getActiveWorkers()) {
              if (!S.getRecord(state.data, today, w.id)) {
                S.setRecord(state.data, today, w.id, {
                  status: "absent",
                  checkIn: null,
                  checkOut: null,
                  lateMinutes: 0,
                  method: "manual",
                  note: "تم التحديد جماعياً من لوحة اليوم"
                });
              }
            }
            persist();
            closeModal();
            toast("تم تسجيل العمال غير المسجلين كغائبين.", "success");
            renderDashboard();
          });
        }
      );
    });

    $("#dashSearchInput")?.addEventListener("input", (e) => {
      state.dashSearch = e.target.value;
      const caret = e.target.selectionStart;
      renderDashboard();
      const input = $("#dashSearchInput");
      if (input) {
        input.focus();
        input.setSelectionRange(caret, caret);
      }
    });

    $$("#dashFilterChips .chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        state.dashFilter = chip.dataset.filter;
        renderDashboard();
      });
    });

    bindAttendanceTableActions(today, renderDashboard);
  }

  function bindAttendanceTableActions(dateKey, onAfterChange) {
    $$('[data-action="quick-in"]').forEach((btn) => {
      btn.addEventListener("click", () => {
        performAttendanceAction(btn.dataset.id, "checkin", { dateKey, method: "manual" });
        onAfterChange();
      });
    });
    $$('[data-action="quick-out"]').forEach((btn) => {
      btn.addEventListener("click", () => {
        performAttendanceAction(btn.dataset.id, "checkout", { dateKey, method: "manual" });
        onAfterChange();
      });
    });
    $$('[data-action="view-proof"]').forEach((btn) => {
      btn.addEventListener("click", () => {
        openProofModal(btn.dataset.date, btn.dataset.id);
      });
    });
    $$('[data-action="edit-record"]').forEach((btn) => {
      btn.addEventListener("click", () => {
        openEditRecordModal(btn.dataset.date, btn.dataset.id, onAfterChange);
      });
    });
  }

  // ==================== VIEW 2: KIOSK ====================
  function renderKiosk() {
    const today = S.toDateKey(new Date());
    const workers = getActiveWorkers();
    const s = state.data.settings;
    if (!state.kioskSelectedId || !workers.some((w) => w.id === state.kioskSelectedId)) {
      state.kioskSelectedId = workers[0]?.id || null;
    }
    const selected = workers.find((w) => w.id === state.kioskSelectedId) || null;
    const selectedRec = selected ? S.getRecord(state.data, today, selected.id) : null;

    // Today's latest activity
    const activity = workers
      .map((w) => ({ w, rec: S.getRecord(state.data, today, w.id) }))
      .filter((x) => x.rec && (x.rec.checkIn || x.rec.status === "absent" || x.rec.status === "leave"))
      .sort((a, b) => {
        const ta = a.rec.checkOut || a.rec.checkIn || "00:00";
        const tb = b.rec.checkOut || b.rec.checkIn || "00:00";
        return tb.localeCompare(ta);
      });

    const html = `
      <div class="stack-lg">
        <section class="kiosk-clock-banner">
          <div>
            <div class="kiosk-big-time tabular" id="kioskLiveTime">--:--:--</div>
            <div class="kiosk-big-date" id="kioskLiveDate">${esc(S.formatDateAr(today, true))}</div>
          </div>
          <div class="kiosk-shift-info">
            <div>الدوام الرسمي: <strong class="tabular">${esc(s.shiftStart)} — ${esc(s.shiftEnd)}</strong></div>
            <div>فترة السماح: <strong>${s.graceMinutes} دقيقة</strong> • ${s.requirePin ? "التحقق برمز PIN مفعل" : "التسجيل السريع مفعل"}</div>
          </div>
        </section>

        ${state.kioskLastReceipt ? `
          <div class="kiosk-receipt ${state.kioskLastReceipt.record.status === "late" && state.kioskLastReceipt.action === "checkin" ? "warn" : ""}">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
              <div>
                <strong>✓ ${state.kioskLastReceipt.action === "checkin" ? "تم إثبات الحضور بنجاح" : "تم إثبات الانصراف بنجاح"}</strong>
                <div style="font-size:13px;margin-top:2px">
                  ${esc(state.kioskLastReceipt.worker.name)} (<span class="mono-code">${esc(state.kioskLastReceipt.worker.code)}</span>) —
                  الساعة <strong class="tabular">${esc(state.kioskLastReceipt.action === "checkin" ? state.kioskLastReceipt.record.checkIn : state.kioskLastReceipt.record.checkOut)}</strong>
                  ${state.kioskLastReceipt.record.gps ? " • مرفق بالموقع الجغرافي" : ""}
                  ${state.kioskLastReceipt.record.photo ? " • مرفق بصورة التحقق" : ""}
                </div>
              </div>
              <button class="btn btn-sm btn-outline" id="dismissReceiptBtn" type="button">إخفاء</button>
            </div>
          </div>
        ` : ""}

        <section class="kiosk-grid">
          <div class="card">
            <div class="card-header">
              <div>
                <h2 class="card-title">1. تحديد العامل والتحقق</h2>
                <p class="card-subtitle">اختر اسمك أو استخدم الرقم الوظيفي / بطاقة QR</p>
              </div>
            </div>
            <div class="card-body stack-md">
              <div class="tabs">
                <button class="tab-btn ${state.kioskTab === "pick" ? "active" : ""}" data-kiosk-tab="pick" type="button">اختيار العامل</button>
                <button class="tab-btn ${state.kioskTab === "qr" ? "active" : ""}" data-kiosk-tab="qr" type="button">بطاقة QR / الرقم الوظيفي</button>
              </div>

              ${state.kioskTab === "pick" ? `
                ${workers.length === 0 ? `<div class="empty-state"><h3>لا يوجد عمال نشطون</h3><p>أضف عمالاً أولاً من صفحة «العمال والبطاقات».</p></div>` : `
                  <div class="worker-pick-grid">
                    ${workers
                      .map((w) => {
                        const r = S.getRecord(state.data, today, w.id);
                        return `
                          <button class="worker-pick-card ${w.id === state.kioskSelectedId ? "selected" : ""}" data-pick-worker="${esc(w.id)}" type="button">
                            <div class="avatar" style="background:${esc(w.color || "#0f766e")}1a;color:${esc(w.color || "#0f766e")};width:34px;height:34px;font-size:12px">${esc(initials(w.name))}</div>
                            <div class="worker-pick-info">
                              <div class="worker-pick-name">${esc(w.name)}</div>
                              <div class="worker-pick-sub">${r ? (r.checkOut ? "منصرف" : r.checkIn ? `حضر ${r.checkIn}` : S.statusLabel(r.status)) : "لم يسجل بعد"}</div>
                            </div>
                          </button>
                        `;
                      })
                      .join("")}
                  </div>
                `}
              ` : `
                <div class="stack-md">
                  <div class="form-field">
                    <label for="kioskQrCodeInput">أدخل أو امسح الرقم الوظيفي (مثال: EMP-001)</label>
                    <div style="display:flex;gap:8px">
                      <input id="kioskQrCodeInput" type="text" placeholder="EMP-001" value="${esc(state.kioskQrInput)}" style="direction:ltr;text-align:center;font-weight:600" />
                      <button class="btn btn-primary" id="lookupQrBtn" type="button">بحث</button>
                    </div>
                  </div>
                  ${state.qrScanActive ? `
                    <div class="camera-preview-wrap">
                      <video id="qrScanVideo" playsinline muted></video>
                    </div>
                    <button class="btn btn-outline btn-sm" id="stopQrScanBtn" type="button">إيقاف الكاميرا</button>
                  ` : `
                    <button class="btn btn-outline" id="startQrScanBtn" type="button">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><path d="M14 14h3v3h-3zM20 14v3M14 20h6"/></svg>
                      <span>مسح بطاقة QR بالكاميرا</span>
                    </button>
                  `}
                </div>
              `}

              ${selected ? `
                <div class="proof-panel">
                  <div class="proof-panel-row">
                    <div>
                      <strong>${esc(selected.name)}</strong>
                      <div class="form-hint">${esc(selected.role)} • ${esc(selected.department)} • <span class="mono-code">${esc(selected.code)}</span></div>
                    </div>
                    ${statusBadgeHTML(selectedRec)}
                  </div>
                </div>

                ${s.requirePin ? `
                  <div>
                    <div style="text-align:center;font-size:13px;font-weight:600;color:var(--text-secondary)">أدخل الرمز السري (PIN) الخاص بالعامل</div>
                    <div class="pin-display">
                      ${[0, 1, 2, 3].map((i) => `<div class="pin-dot ${state.kioskPin.length > i ? "filled" : ""}">${state.kioskPin.length > i ? "•" : ""}</div>`).join("")}
                    </div>
                    <div class="keypad">
                      ${["1","2","3","4","5","6","7","8","9","clear","0","back"].map((k) => {
                        const label = k === "clear" ? "مسح" : k === "back" ? "⌫" : k;
                        return `<button class="key-btn" data-key="${k}" type="button">${label}</button>`;
                      }).join("")}
                    </div>
                  </div>
                ` : ""}

                <div class="proof-panel">
                  <div class="proof-panel-row">
                    <span id="kioskGpsStatusText">${state.kioskGps ? `📍 ${state.kioskGps.lat}, ${state.kioskGps.lng} (±${state.kioskGps.accuracy}م)` : esc(state.kioskGpsStatus || "الموقع الجغرافي غير مرفق (اختياري)")}</span>
                    <button class="btn btn-sm btn-outline" id="captureGpsBtn" type="button">إرفاق الموقع GPS</button>
                  </div>
                  ${s.allowSelfie ? `
                    <div class="proof-panel-row" style="border-top:1px solid var(--border);padding-top:9px">
                      <span>${state.kioskPhoto ? "📷 تم إرفاق صورة التحقق" : "صورة التحقق بالكاميرا (اختياري)"}</span>
                      <div class="row-actions">
                        ${!state.kioskCameraActive ? `<button class="btn btn-sm btn-outline" id="startCameraBtn" type="button">${state.kioskPhoto ? "إعادة الالتقاط" : "التقاط صورة"}</button>` : ""}
                        ${state.kioskPhoto ? `<button class="btn btn-sm btn-ghost" id="clearPhotoBtn" type="button">حذف</button>` : ""}
                      </div>
                    </div>
                    ${state.kioskCameraActive ? `
                      <div class="camera-preview-wrap">
                        <video id="kioskVideo" playsinline muted></video>
                      </div>
                      <div class="row-actions" style="justify-content:center">
                        <button class="btn btn-sm btn-primary" id="takePhotoBtn" type="button">التقاط الآن</button>
                        <button class="btn btn-sm btn-outline" id="cancelCameraBtn" type="button">إلغاء</button>
                      </div>
                    ` : state.kioskPhoto ? `
                      <img src="${state.kioskPhoto}" alt="صورة التحقق" class="proof-photo" style="max-height:170px" />
                    ` : ""}
                  ` : ""}
                </div>

                <div class="form-field">
                  <label for="kioskNoteInput">ملاحظة إضافية (اختياري)</label>
                  <input id="kioskNoteInput" type="text" placeholder="مثال: موقع المشروع الشمالي، وردية إضافية..." value="${esc(state.kioskNote)}" />
                </div>

                <div class="kiosk-action-bar">
                  <button class="btn btn-lg btn-success" id="kioskCheckInBtn" type="button" ${selectedRec && selectedRec.checkIn ? "disabled style='opacity:0.55;cursor:not-allowed'" : ""}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><polyline points="10 17 15 12 10 7"/><line x1="15" y1="12" x2="3" y2="12"/></svg>
                    <span>تسجيل حضور</span>
                  </button>
                  <button class="btn btn-lg btn-warning" id="kioskCheckOutBtn" type="button" ${!selectedRec || !selectedRec.checkIn || selectedRec.checkOut ? "disabled style='opacity:0.55;cursor:not-allowed'" : ""}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
                    <span>تسجيل انصراف</span>
                  </button>
                </div>
              ` : ""}
            </div>
          </div>

          <div class="card">
            <div class="card-header">
              <div>
                <h2 class="card-title">أحدث حركات اليوم</h2>
                <p class="card-subtitle">سجل فوري لعمليات الإثبات (${activity.length})</p>
              </div>
            </div>
            <div class="card-body">
              ${activity.length === 0 ? `
                <div class="empty-state">
                  <h3>لا توجد حركات مسجلة اليوم بعد</h3>
                  <p>ابدأ بتسجيل حضور أول عامل من النموذج المجاور.</p>
                </div>
              ` : `
                <div class="activity-list">
                  ${activity
                    .map(({ w, rec }) => `
                      <div class="activity-item">
                        <div class="avatar" style="background:${esc(w.color || "#0f766e")}1a;color:${esc(w.color || "#0f766e")};width:36px;height:36px;font-size:12px">${esc(initials(w.name))}</div>
                        <div class="activity-body">
                          <div class="activity-title">${esc(w.name)}</div>
                          <div class="activity-sub">
                            ${rec.checkIn ? `حضور <strong class="tabular">${esc(rec.checkIn)}</strong>` : S.statusLabel(rec.status)}
                            ${rec.checkOut ? ` • انصراف <strong class="tabular">${esc(rec.checkOut)}</strong>` : ""}
                            ${rec.gps ? " • 📍" : ""}
                            ${rec.photo ? " • 📷" : ""}
                          </div>
                        </div>
                        <button class="btn btn-sm btn-ghost" data-action="view-proof" data-date="${today}" data-id="${esc(w.id)}" type="button">عرض</button>
                      </div>
                    `)
                    .join("")}
                </div>
              `}
            </div>
          </div>
        </section>
      </div>
    `;

    $("#mainContent").innerHTML = html;
    updateClock();

    // Events
    $("#dismissReceiptBtn")?.addEventListener("click", () => {
      state.kioskLastReceipt = null;
      renderKiosk();
    });

    $$("[data-kiosk-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (btn.dataset.kioskTab !== "qr") stopQrScanner();
        state.kioskTab = btn.dataset.kioskTab;
        renderKiosk();
      });
    });

    $$("[data-pick-worker]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.kioskSelectedId = btn.dataset.pickWorker;
        state.kioskPin = "";
        renderKiosk();
      });
    });

    $("#lookupQrBtn")?.addEventListener("click", () => {
      state.kioskQrInput = $("#kioskQrCodeInput").value;
      selectWorkerByCode(state.kioskQrInput);
    });

    $("#kioskQrCodeInput")?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        state.kioskQrInput = e.target.value;
        selectWorkerByCode(state.kioskQrInput);
      }
    });

    $("#startQrScanBtn")?.addEventListener("click", startQrScanner);
    $("#stopQrScanBtn")?.addEventListener("click", () => {
      stopQrScanner();
      renderKiosk();
    });

    $$("[data-key]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const k = btn.dataset.key;
        if (k === "clear") state.kioskPin = "";
        else if (k === "back") state.kioskPin = state.kioskPin.slice(0, -1);
        else if (state.kioskPin.length < 4) state.kioskPin += k;
        renderKiosk();
      });
    });

    $("#captureGpsBtn")?.addEventListener("click", () => captureGps(false));
    $("#startCameraBtn")?.addEventListener("click", startKioskCamera);
    $("#cancelCameraBtn")?.addEventListener("click", () => {
      stopKioskCamera();
      renderKiosk();
    });
    $("#takePhotoBtn")?.addEventListener("click", takeKioskSnapshot);
    $("#clearPhotoBtn")?.addEventListener("click", () => {
      state.kioskPhoto = null;
      renderKiosk();
    });

    $("#kioskNoteInput")?.addEventListener("input", (e) => {
      state.kioskNote = e.target.value;
    });

    const handleSubmit = (action) => {
      if (!selected) return;
      if (s.requirePin) {
        if (state.kioskPin !== String(selected.pin || "")) {
          toast("الرمز السري (PIN) غير صحيح. يرجى المحاولة مرة أخرى.", "error");
          state.kioskPin = "";
          renderKiosk();
          return;
        }
      }
      const method = state.kioskTab === "qr" ? "qr" : s.requirePin ? "pin" : state.kioskGps ? "gps" : "manual";
      const receipt = performAttendanceAction(selected.id, action, {
        method,
        gps: state.kioskGps,
        photo: state.kioskPhoto,
        note: state.kioskNote.trim()
      });
      if (receipt) {
        state.kioskLastReceipt = receipt;
        state.kioskPin = "";
        state.kioskNote = "";
        state.kioskPhoto = null;
        stopKioskCamera();
        renderKiosk();
      }
    };

    $("#kioskCheckInBtn")?.addEventListener("click", () => handleSubmit("checkin"));
    $("#kioskCheckOutBtn")?.addEventListener("click", () => handleSubmit("checkout"));

    $$('[data-action="view-proof"]').forEach((btn) => {
      btn.addEventListener("click", () => openProofModal(btn.dataset.date, btn.dataset.id));
    });
  }

  // ==================== VIEW 3: WORKERS ====================
  function renderWorkers() {
    const depts = getDepartments();
    const q = state.workersSearch.trim().toLowerCase();
    const showWages = state.data.settings.showWages;
    const currency = state.data.settings.currency || "ر.س";

    const list = state.data.workers.filter((w) => {
      if (state.workersDept !== "all" && w.department !== state.workersDept) return false;
      if (q) {
        const hay = `${w.name} ${w.code} ${w.role} ${w.department} ${w.phone}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const html = `
      <div class="stack-lg">
        <div class="card">
          <div class="card-body">
            <div class="toolbar">
              <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;flex:1">
                <div class="search-box">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
                  <input type="search" id="workersSearchInput" placeholder="بحث بالاسم أو الرقم أو الجوال..." value="${esc(state.workersSearch)}" />
                </div>
                <select id="workersDeptSelect" style="padding:8px 12px;border:1px solid var(--border);border-radius:var(--radius-sm);background:var(--surface-muted);font-size:13px">
                  <option value="all" ${state.workersDept === "all" ? "selected" : ""}>جميع الأقسام (${state.data.workers.length})</option>
                  ${depts.map((d) => `<option value="${esc(d)}" ${state.workersDept === d ? "selected" : ""}>${esc(d)}</option>`).join("")}
                </select>
              </div>
              <button class="btn btn-primary" id="addWorkerBtn" type="button">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                <span>إضافة عامل جديد</span>
              </button>
            </div>
          </div>
        </div>

        ${list.length === 0 ? `
          <div class="card">
            <div class="empty-state">
              <h3>لا يوجد عمال مطابقون</h3>
              <p>أضف عاملاً جديداً أو غيّر خيارات البحث.</p>
            </div>
          </div>
        ` : `
          <div class="workers-grid">
            ${list
              .map(
                (w) => `
                  <article class="worker-card ${w.active ? "" : "inactive"}">
                    <div class="worker-card-top">
                      <div class="avatar lg" style="background:${esc(w.color || "#0f766e")}1a;color:${esc(w.color || "#0f766e")}">${esc(initials(w.name))}</div>
                      <div class="worker-card-info">
                        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
                          <div class="worker-name" style="font-size:15px">${esc(w.name)}</div>
                          <span class="badge ${w.active ? "badge-present" : "badge-pending"}" style="font-size:11px;padding:2px 8px">${w.active ? "نشط" : "موقف"}</span>
                        </div>
                        <div class="worker-meta" style="margin-top:3px">
                          <span class="mono-code">${esc(w.code)}</span>
                          <span>${esc(w.role)}</span>
                        </div>
                      </div>
                    </div>

                    <div class="worker-card-details">
                      <div class="detail-item">
                        <span>القسم / الموقع</span>
                        <strong>${esc(w.department || "—")}</strong>
                      </div>
                      <div class="detail-item">
                        <span>رقم الجوال</span>
                        <strong class="tabular" style="direction:ltr;display:inline-block">${esc(w.phone || "—")}</strong>
                      </div>
                      <div class="detail-item">
                        <span>الرمز السري (PIN)</span>
                        <strong class="mono-code">${esc(w.pin || "—")}</strong>
                      </div>
                      ${showWages ? `
                        <div class="detail-item">
                          <span>الأجر اليومي</span>
                          <strong class="tabular">${w.dailyRate ? `${esc(w.dailyRate)} ${esc(currency)}` : "—"}</strong>
                        </div>
                      ` : `
                        <div class="detail-item">
                          <span>حالة الحساب</span>
                          <strong>${w.active ? "مفعل للحضور" : "مؤرشف"}</strong>
                        </div>
                      `}
                    </div>

                    <div class="worker-card-actions">
                      <button class="btn btn-sm btn-primary" style="flex:1" data-worker-action="badge" data-id="${esc(w.id)}" type="button">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><path d="M14 14h3v3h-3zM20 14v3M14 20h6"/></svg>
                        <span>بطاقة QR</span>
                      </button>
                      <button class="btn btn-sm btn-outline" data-worker-action="edit" data-id="${esc(w.id)}" type="button">تعديل</button>
                      <button class="icon-btn" title="حذف العامل" data-worker-action="delete" data-id="${esc(w.id)}" type="button" style="color:var(--danger)">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
                      </button>
                    </div>
                  </article>
                `
              )
              .join("")}
          </div>
        `}
      </div>
    `;

    $("#mainContent").innerHTML = html;

    $("#addWorkerBtn")?.addEventListener("click", () => openWorkerModal(null));

    $("#workersSearchInput")?.addEventListener("input", (e) => {
      state.workersSearch = e.target.value;
      const caret = e.target.selectionStart;
      renderWorkers();
      const input = $("#workersSearchInput");
      if (input) {
        input.focus();
        input.setSelectionRange(caret, caret);
      }
    });

    $("#workersDeptSelect")?.addEventListener("change", (e) => {
      state.workersDept = e.target.value;
      renderWorkers();
    });

    $$("[data-worker-action]").forEach((btn) => {
      const id = btn.dataset.id;
      const act = btn.dataset.workerAction;
      btn.addEventListener("click", () => {
        if (act === "badge") openBadgeModal(id);
        else if (act === "edit") openWorkerModal(getWorkerById(id));
        else if (act === "delete") confirmDeleteWorker(id);
      });
    });
  }

  function openWorkerModal(worker) {
    const isEdit = !!worker;
    const nextCode = isEdit ? worker.code : S.generateNextEmployeeCode(state.data.workers);
    const defaultPin = isEdit ? worker.pin : String(Math.floor(1000 + Math.random() * 9000));
    const showWages = state.data.settings.showWages;
    const currency = state.data.settings.currency || "ر.س";

    openModal(
      isEdit ? "تعديل بيانات العامل" : "إضافة عامل جديد",
      `
        <form id="workerForm">
          <div class="form-grid">
            <div class="form-field full">
              <label for="wfName">الاسم الكامل *</label>
              <input id="wfName" type="text" required placeholder="مثال: محمد سالم الغامدي" value="${esc(worker?.name || "")}" />
            </div>
            <div class="form-field">
              <label for="wfCode">الرقم الوظيفي *</label>
              <input id="wfCode" type="text" required value="${esc(nextCode)}" style="direction:ltr;text-align:right" />
            </div>
            <div class="form-field">
              <label for="wfPin">الرمز السري (PIN — 4 أرقام)</label>
              <input id="wfPin" type="text" maxlength="6" pattern="\\d{4,6}" value="${esc(defaultPin)}" style="direction:ltr;text-align:right" />
            </div>
            <div class="form-field">
              <label for="wfRole">المسمى الوظيفي</label>
              <input id="wfRole" type="text" placeholder="مثال: فني كهرباء" value="${esc(worker?.role || "")}" />
            </div>
            <div class="form-field">
              <label for="wfDept">القسم / الموقع</label>
              <input id="wfDept" type="text" placeholder="مثال: الصيانة" value="${esc(worker?.department || "")}" />
            </div>
            <div class="form-field">
              <label for="wfPhone">رقم الجوال</label>
              <input id="wfPhone" type="tel" placeholder="05XXXXXXXX" value="${esc(worker?.phone || "")}" style="direction:ltr;text-align:right" />
            </div>
            ${showWages ? `
              <div class="form-field">
                <label for="wfRate">الأجر اليومي (${esc(currency)})</label>
                <input id="wfRate" type="number" min="0" step="1" value="${esc(worker?.dailyRate ?? "")}" />
              </div>
            ` : ""}
            <div class="form-field full">
              <label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-weight:500">
                <input id="wfActive" type="checkbox" ${!isEdit || worker.active ? "checked" : ""} style="width:auto" />
                <span>عامل نشط (يظهر في قائمة الحضور اليومي)</span>
              </label>
            </div>
          </div>
          <div class="modal-footer">
            <button class="btn btn-outline" id="wfCancelBtn" type="button">إلغاء</button>
            <button class="btn btn-primary" type="submit">${isEdit ? "حفظ التعديلات" : "إضافة العامل"}</button>
          </div>
        </form>
      `,
      (body) => {
        $("#wfCancelBtn", body).addEventListener("click", closeModal);
        $("#workerForm", body).addEventListener("submit", (e) => {
          e.preventDefault();
          const name = $("#wfName", body).value.trim();
          const code = $("#wfCode", body).value.trim();
          if (!name || !code) return;

          const duplicate = state.data.workers.find(
            (w) => w.code.toLowerCase() === code.toLowerCase() && (!isEdit || w.id !== worker.id)
          );
          if (duplicate) {
            toast(`الرقم الوظيفي ${code} مستخدم بالفعل للعامل ${duplicate.name}.`, "error");
            return;
          }

          const payload = {
            name,
            code,
            pin: $("#wfPin", body).value.trim() || "1234",
            role: $("#wfRole", body).value.trim() || "عامل",
            department: $("#wfDept", body).value.trim() || "عام",
            phone: $("#wfPhone", body).value.trim(),
            dailyRate: showWages ? Number($("#wfRate", body)?.value || 0) : worker?.dailyRate || 0,
            active: $("#wfActive", body).checked
          };

          if (isEdit) {
            Object.assign(worker, payload);
            toast("تم تحديث بيانات العامل بنجاح.", "success");
          } else {
            state.data.workers.push(
              Object.assign(
                {
                  id: S.makeId("w"),
                  color: AVATAR_COLORS[state.data.workers.length % AVATAR_COLORS.length]
                },
                payload
              )
            );
            toast("تمت إضافة العامل بنجاح.", "success");
          }

          persist();
          closeModal();
          updateChrome();
          renderWorkers();
        });
      }
    );
  }

  function confirmDeleteWorker(id) {
    const w = getWorkerById(id);
    if (!w) return;
    openModal(
      "تأكيد حذف العامل",
      `<p>هل أنت متأكد من حذف <strong>${esc(w.name)}</strong> (<span class="mono-code">${esc(w.code)}</span>)؟ يمكنك بدلاً من ذلك تعطيل حالته للاحتفاظ بسجله السابق.</p>
       <div class="modal-footer">
         <button class="btn btn-outline" id="delCancelBtn" type="button">إلغاء</button>
         <button class="btn btn-danger" id="delConfirmBtn" type="button">حذف نهائياً</button>
       </div>`,
      (body) => {
        $("#delCancelBtn", body).addEventListener("click", closeModal);
        $("#delConfirmBtn", body).addEventListener("click", () => {
          state.data.workers = state.data.workers.filter((x) => x.id !== id);
          for (const dk of Object.keys(state.data.records)) {
            if (state.data.records[dk]) delete state.data.records[dk][id];
          }
          persist();
          closeModal();
          updateChrome();
          toast("تم حذف العامل من النظام.", "success");
          renderWorkers();
        });
      }
    );
  }

  function buildBadgeHTML(worker) {
    const qrSvg = QR.renderQRSVG(worker.code, { size: 162, quiet: 3 });
    return `
      <div class="id-badge-card">
        <div class="id-badge-header">
          <div class="id-badge-org">${esc(state.data.settings.orgName)}</div>
          <div class="id-badge-label">بطاقة إثبات الحضور اليومي</div>
        </div>
        <div class="id-badge-body">
          <div class="id-badge-qr">${qrSvg}</div>
          <div class="id-badge-name">${esc(worker.name)}</div>
          <div class="id-badge-role">${esc(worker.role)} — ${esc(worker.department)}</div>
          <div class="id-badge-footer">
            <span>الرقم الوظيفي: <strong class="mono-code">${esc(worker.code)}</strong></span>
            <span>PIN: <strong class="mono-code">${esc(worker.pin || "—")}</strong></span>
          </div>
        </div>
      </div>
    `;
  }

  function openBadgeModal(workerId) {
    const w = getWorkerById(workerId);
    if (!w) return;
    const badgeMarkup = buildBadgeHTML(w);
    openModal(
      "بطاقة العامل (QR)",
      `
        ${badgeMarkup}
        <p class="form-hint" style="text-align:center;margin-top:12px">يمكن للعامل مسح هذا الرمز أو إدخال الرقم الوظيفي في بوابة تسجيل الحضور.</p>
        <div class="modal-footer">
          <button class="btn btn-outline" id="badgeCloseBtn" type="button">إغلاق</button>
          <button class="btn btn-primary" id="badgePrintBtn" type="button">طباعة البطاقة</button>
        </div>
      `,
      (body) => {
        $("#badgeCloseBtn", body).addEventListener("click", closeModal);
        $("#badgePrintBtn", body).addEventListener("click", () => {
          $("#printArea").innerHTML = `<div style="display:grid;place-items:center;padding:24px">${badgeMarkup}</div>`;
          window.print();
        });
      }
    );
  }

  // ==================== VIEW 4: REPORTS ====================
  function renderReports() {
    const s = state.data.settings;
    const showWages = s.showWages;
    const currency = s.currency || "ر.س";

    let bodyHTML = "";
    if (state.reportTab === "daily") {
      const dk = state.reportDate;
      const stats = S.getDailyStats(state.data, dk);
      const workers = state.data.workers.filter((w) => w.active || S.getRecord(state.data, dk, w.id));

      bodyHTML = `
        <div class="toolbar" style="margin-bottom:14px">
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
            <label for="reportDateInput" style="font-weight:600;font-size:13px">التاريخ:</label>
            <input id="reportDateInput" type="date" value="${esc(dk)}" style="padding:7px 10px;border:1px solid var(--border-strong);border-radius:var(--radius-xs);background:var(--surface)" />
            <span class="form-hint">${esc(S.formatDateAr(dk, true))}</span>
          </div>
          <div class="row-actions">
            <button class="btn btn-sm btn-outline" id="exportDailyCsvBtn" type="button">تصدير Excel (CSV)</button>
            <button class="btn btn-sm btn-primary" id="printDailyBtn" type="button">طباعة الكشف</button>
          </div>
        </div>

        <section class="kpi-grid" style="margin-bottom:16px">
          <div class="kpi-card"><div><div class="kpi-label">الحاضرون</div><div class="kpi-value" style="color:var(--success)">${stats.present}</div></div></div>
          <div class="kpi-card"><div><div class="kpi-label">المتأخرون</div><div class="kpi-value" style="color:var(--warning)">${stats.late}</div></div></div>
          <div class="kpi-card"><div><div class="kpi-label">الغائبون</div><div class="kpi-value" style="color:var(--danger)">${stats.absent}</div></div></div>
          <div class="kpi-card"><div><div class="kpi-label">إجمالي ساعات العمل</div><div class="kpi-value">${S.formatHoursDecimal(stats.totalMinutes)} <span style="font-size:14px;font-weight:500">س</span></div></div></div>
        </section>

        <div class="table-wrap" style="border:1px solid var(--border);border-radius:var(--radius-sm)">
          <table class="data-table">
            <thead>
              <tr>
                <th>العامل</th>
                <th>القسم</th>
                <th>الحالة</th>
                <th>دخول</th>
                <th>خروج</th>
                <th>الساعات</th>
                <th>الإثبات</th>
                <th>إجراء</th>
              </tr>
            </thead>
            <tbody>
              ${workers
                .map((w) => {
                  const rec = S.getRecord(state.data, dk, w.id);
                  const mins = rec && rec.checkIn && rec.checkOut ? S.computeWorkedMinutes(rec.checkIn, rec.checkOut) : 0;
                  return `
                    <tr>
                      <td>
                        <div class="worker-name">${esc(w.name)}</div>
                        <div class="worker-meta"><span class="mono-code">${esc(w.code)}</span></div>
                      </td>
                      <td>${esc(w.department || "—")}</td>
                      <td>${statusBadgeHTML(rec)}</td>
                      <td class="tabular">${rec?.checkIn || "—"}</td>
                      <td class="tabular">${rec?.checkOut || "—"}</td>
                      <td class="tabular">${mins ? S.formatMinutesAsHours(mins) : "—"}</td>
                      <td>${proofTagsHTML(rec)}</td>
                      <td>
                        <div class="row-actions">
                          ${rec ? `<button class="btn btn-sm btn-outline" data-action="view-proof" data-date="${esc(dk)}" data-id="${esc(w.id)}" type="button">عرض</button>` : ""}
                          <button class="btn btn-sm btn-ghost" data-action="edit-record" data-date="${esc(dk)}" data-id="${esc(w.id)}" type="button">تعديل</button>
                        </div>
                      </td>
                    </tr>
                  `;
                })
                .join("")}
            </tbody>
          </table>
        </div>
      `;
    } else {
      const rows = S.getMonthlySummary(state.data, state.reportMonth);
      const totals = rows.reduce(
        (acc, r) => {
          acc.attended += r.attendedDays;
          acc.late += r.lateDays;
          acc.absent += r.absentDays;
          acc.mins += r.totalMinutes;
          acc.pay += r.estimatedPay;
          return acc;
        },
        { attended: 0, late: 0, absent: 0, mins: 0, pay: 0 }
      );

      bodyHTML = `
        <div class="toolbar" style="margin-bottom:14px">
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
            <label for="reportMonthInput" style="font-weight:600;font-size:13px">الشهر:</label>
            <input id="reportMonthInput" type="month" value="${esc(state.reportMonth)}" style="padding:7px 10px;border:1px solid var(--border-strong);border-radius:var(--radius-xs);background:var(--surface)" />
          </div>
          <div class="row-actions">
            <button class="btn btn-sm btn-outline" id="exportMonthlyCsvBtn" type="button">تصدير Excel (CSV)</button>
            <button class="btn btn-sm btn-primary" id="printMonthlyBtn" type="button">طباعة التقرير</button>
          </div>
        </div>

        <section class="kpi-grid" style="margin-bottom:16px">
          <div class="kpi-card"><div><div class="kpi-label">إجمالي أيام الحضور</div><div class="kpi-value" style="color:var(--success)">${totals.attended}</div></div></div>
          <div class="kpi-card"><div><div class="kpi-label">حالات التأخير</div><div class="kpi-value" style="color:var(--warning)">${totals.late}</div></div></div>
          <div class="kpi-card"><div><div class="kpi-label">إجمالي الساعات</div><div class="kpi-value">${S.formatHoursDecimal(totals.mins)} <span style="font-size:14px;font-weight:500">س</span></div></div></div>
          <div class="kpi-card"><div><div class="kpi-label">${showWages ? "المستحقات التقديرية" : "أيام الغياب"}</div><div class="kpi-value" style="color:${showWages ? "var(--primary)" : "var(--danger)"}">${showWages ? `${totals.pay.toLocaleString("en-US")} <span style="font-size:14px">${esc(currency)}</span>` : totals.absent}</div></div></div>
        </section>

        <div class="table-wrap" style="border:1px solid var(--border);border-radius:var(--radius-sm)">
          <table class="data-table">
            <thead>
              <tr>
                <th>العامل</th>
                <th>حضور منتظم</th>
                <th>تأخير</th>
                <th>غياب</th>
                <th>إجازة</th>
                <th>ساعات العمل</th>
                <th>إضافي</th>
                ${showWages ? `<th>المستحق التقديري</th>` : ""}
              </tr>
            </thead>
            <tbody>
              ${rows
                .map(
                  (r) => `
                    <tr>
                      <td>
                        <div class="worker-name">${esc(r.worker.name)}</div>
                        <div class="worker-meta"><span class="mono-code">${esc(r.worker.code)}</span> • ${esc(r.worker.department)}</div>
                      </td>
                      <td class="tabular">${r.presentDays}</td>
                      <td class="tabular" style="color:${r.lateDays ? "var(--warning)" : "inherit"}">${r.lateDays}${r.totalLateMinutes ? ` (${r.totalLateMinutes}د)` : ""}</td>
                      <td class="tabular" style="color:${r.absentDays ? "var(--danger)" : "inherit"}">${r.absentDays}</td>
                      <td class="tabular">${r.leaveDays}</td>
                      <td class="tabular">${S.formatHoursDecimal(r.totalMinutes)} س</td>
                      <td class="tabular">${r.overtimeMinutes ? `${S.formatHoursDecimal(r.overtimeMinutes)} س` : "—"}</td>
                      ${showWages ? `<td class="tabular"><strong>${r.estimatedPay.toLocaleString("en-US")} ${esc(currency)}</strong></td>` : ""}
                    </tr>
                  `
                )
                .join("")}
            </tbody>
          </table>
        </div>
      `;
    }

    const html = `
      <div class="stack-lg">
        <div class="card">
          <div class="card-header">
            <div class="tabs" style="max-width:340px;width:100%">
              <button class="tab-btn ${state.reportTab === "daily" ? "active" : ""}" data-report-tab="daily" type="button">كشف الحضور اليومي</button>
              <button class="tab-btn ${state.reportTab === "monthly" ? "active" : ""}" data-report-tab="monthly" type="button">التقرير الشهري</button>
            </div>
          </div>
          <div class="card-body">
            ${bodyHTML}
          </div>
        </div>
      </div>
    `;

    $("#mainContent").innerHTML = html;

    $$("[data-report-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.reportTab = btn.dataset.reportTab;
        renderReports();
      });
    });

    $("#reportDateInput")?.addEventListener("change", (e) => {
      if (e.target.value) {
        state.reportDate = e.target.value;
        renderReports();
      }
    });

    $("#reportMonthInput")?.addEventListener("change", (e) => {
      if (e.target.value) {
        state.reportMonth = e.target.value;
        renderReports();
      }
    });

    bindAttendanceTableActions(state.reportDate, renderReports);

    $("#exportDailyCsvBtn")?.addEventListener("click", () => {
      const dk = state.reportDate;
      const headers = ["الرقم الوظيفي", "الاسم", "القسم", "الوظيفة", "الحالة", "وقت الحضور", "وقت الانصراف", "الساعات", "طريقة الإثبات", "الملاحظات"];
      const rows = state.data.workers.map((w) => {
        const rec = S.getRecord(state.data, dk, w.id);
        const mins = rec && rec.checkIn && rec.checkOut ? S.computeWorkedMinutes(rec.checkIn, rec.checkOut) : 0;
        return [
          w.code,
          w.name,
          w.department,
          w.role,
          rec ? S.statusLabel(rec.status) : "لم يسجل",
          rec?.checkIn || "",
          rec?.checkOut || "",
          mins ? S.formatHoursDecimal(mins) : "",
          rec ? S.methodLabel(rec.method) : "",
          rec?.note || ""
        ];
      });
      S.exportCSV(`attendance-${dk}.csv`, headers, rows);
      toast("تم تصدير الكشف اليومي بنجاح.", "success");
    });

    $("#exportMonthlyCsvBtn")?.addEventListener("click", () => {
      const ym = state.reportMonth;
      const data = S.getMonthlySummary(state.data, ym);
      const headers = ["الرقم الوظيفي", "الاسم", "القسم", "حضور منتظم", "تأخير", "دقائق التأخير", "غياب", "إجازة", "ساعات العمل", "ساعات إضافية"];
      if (showWages) headers.push(`المستحق التقديري (${currency})`);
      const rows = data.map((r) => {
        const base = [
          r.worker.code,
          r.worker.name,
          r.worker.department,
          r.presentDays,
          r.lateDays,
          r.totalLateMinutes,
          r.absentDays,
          r.leaveDays,
          S.formatHoursDecimal(r.totalMinutes),
          S.formatHoursDecimal(r.overtimeMinutes)
        ];
        if (showWages) base.push(r.estimatedPay);
        return base;
      });
      S.exportCSV(`monthly-report-${ym}.csv`, headers, rows);
      toast("تم تصدير التقرير الشهري بنجاح.", "success");
    });

    $("#printDailyBtn")?.addEventListener("click", () => printDailyReport(state.reportDate));
    $("#printMonthlyBtn")?.addEventListener("click", () => printMonthlyReport(state.reportMonth));
  }

  function printDailyReport(dk) {
    const s = state.data.settings;
    const stats = S.getDailyStats(state.data, dk);
    const workers = state.data.workers.filter((w) => w.active || S.getRecord(state.data, dk, w.id));
    $("#printArea").innerHTML = `
      <div class="print-header">
        <div>
          <h1>${esc(s.orgName)}</h1>
          <p>كشف الحضور اليومي — ${esc(S.formatDateAr(dk, true))}</p>
        </div>
        <div style="text-align:left;font-size:12px">
          <div>الدوام: ${esc(s.shiftStart)} — ${esc(s.shiftEnd)}</div>
          <div>${esc(s.orgLocation)}</div>
        </div>
      </div>
      <div class="print-kpis">
        <div class="print-kpi"><span>إجمالي العمال</span><strong>${stats.total}</strong></div>
        <div class="print-kpi"><span>الحاضرون</span><strong>${stats.present}</strong></div>
        <div class="print-kpi"><span>المتأخرون</span><strong>${stats.late}</strong></div>
        <div class="print-kpi"><span>الغائبون</span><strong>${stats.absent}</strong></div>
      </div>
      <table class="print-table">
        <thead>
          <tr><th>الرقم</th><th>اسم العامل</th><th>القسم</th><th>الحالة</th><th>دخول</th><th>خروج</th><th>الساعات</th><th>ملاحظات</th></tr>
        </thead>
        <tbody>
          ${workers
            .map((w) => {
              const r = S.getRecord(state.data, dk, w.id);
              const mins = r && r.checkIn && r.checkOut ? S.computeWorkedMinutes(r.checkIn, r.checkOut) : 0;
              return `<tr><td>${esc(w.code)}</td><td>${esc(w.name)}</td><td>${esc(w.department)}</td><td>${r ? S.statusLabel(r.status) : "لم يسجل"}</td><td>${r?.checkIn || "—"}</td><td>${r?.checkOut || "—"}</td><td>${mins ? S.formatHoursDecimal(mins) + " س" : "—"}</td><td>${esc(r?.note || "")}</td></tr>`;
            })
            .join("")}
        </tbody>
      </table>
    `;
    window.print();
  }

  function printMonthlyReport(ym) {
    const s = state.data.settings;
    const rows = S.getMonthlySummary(state.data, ym);
    const showWages = s.showWages;
    const currency = s.currency || "ر.س";
    $("#printArea").innerHTML = `
      <div class="print-header">
        <div>
          <h1>${esc(s.orgName)}</h1>
          <p>ملخص الحضور الشهري — شهر ${esc(ym)}</p>
        </div>
        <div style="text-align:left;font-size:12px">
          <div>${esc(s.orgLocation)}</div>
          <div>تاريخ الطباعة: ${esc(S.toDateKey(new Date()))}</div>
        </div>
      </div>
      <table class="print-table">
        <thead>
          <tr><th>الرقم</th><th>اسم العامل</th><th>حضور</th><th>تأخير</th><th>غياب</th><th>إجازة</th><th>الساعات</th><th>إضافي</th>${showWages ? `<th>المستحق (${esc(currency)})</th>` : ""}</tr>
        </thead>
        <tbody>
          ${rows
            .map((r) => `<tr><td>${esc(r.worker.code)}</td><td>${esc(r.worker.name)}</td><td>${r.presentDays}</td><td>${r.lateDays}</td><td>${r.absentDays}</td><td>${r.leaveDays}</td><td>${S.formatHoursDecimal(r.totalMinutes)} س</td><td>${S.formatHoursDecimal(r.overtimeMinutes)} س</td>${showWages ? `<td>${r.estimatedPay.toLocaleString("en-US")}</td>` : ""}</tr>`)
            .join("")}
        </tbody>
      </table>
    `;
    window.print();
  }

  // ==================== PROOF & EDIT RECORD MODALS ====================
  function openProofModal(dateKey, workerId) {
    const w = getWorkerById(workerId);
    const rec = S.getRecord(state.data, dateKey, workerId);
    if (!w || !rec) return;
    const mins = rec.checkIn && rec.checkOut ? S.computeWorkedMinutes(rec.checkIn, rec.checkOut) : 0;

    openModal(
      `إثبات الحضور — ${w.name}`,
      `
        <div class="stack-md">
          <div class="proof-panel">
            <div class="proof-panel-row"><span>العامل</span><strong>${esc(w.name)} (<span class="mono-code">${esc(w.code)}</span>)</strong></div>
            <div class="proof-panel-row"><span>التاريخ</span><strong>${esc(S.formatDateAr(dateKey, true))}</strong></div>
            <div class="proof-panel-row"><span>الحالة</span>${statusBadgeHTML(rec)}</div>
            <div class="proof-panel-row"><span>وقت الحضور</span><strong class="tabular">${rec.checkIn || "—"}</strong></div>
            <div class="proof-panel-row"><span>وقت الانصراف</span><strong class="tabular">${rec.checkOut || "—"}</strong></div>
            <div class="proof-panel-row"><span>إجمالي الساعات</span><strong class="tabular">${mins ? S.formatMinutesAsHours(mins) : "—"}</strong></div>
            <div class="proof-panel-row"><span>وسيلة التحقق</span><strong>${esc(S.methodLabel(rec.method))}</strong></div>
            ${rec.gps ? `<div class="proof-panel-row"><span>الموقع الجغرافي</span><a href="https://maps.google.com/?q=${rec.gps.lat},${rec.gps.lng}" target="_blank" rel="noopener" style="color:var(--primary);font-weight:600;direction:ltr">${rec.gps.lat}, ${rec.gps.lng} ↗</a></div>` : ""}
            ${rec.note ? `<div class="proof-panel-row"><span>ملاحظة</span><span>${esc(rec.note)}</span></div>` : ""}
          </div>
          ${rec.photo ? `
            <div>
              <div style="font-size:12.5px;font-weight:600;margin-bottom:6px;color:var(--text-secondary)">صورة التحقق الملتقطة</div>
              <img src="${rec.photo}" alt="صورة التحقق" class="proof-photo" />
            </div>
          ` : ""}
          <div class="modal-footer">
            <button class="btn btn-primary" id="proofCloseBtn" type="button">إغلاق</button>
          </div>
        </div>
      `,
      (body) => {
        $("#proofCloseBtn", body).addEventListener("click", closeModal);
      }
    );
  }

  function openEditRecordModal(dateKey, workerId, onSave) {
    const w = getWorkerById(workerId);
    if (!w) return;
    const rec = S.getRecord(state.data, dateKey, workerId);

    openModal(
      `تعديل سجل — ${w.name}`,
      `
        <form id="editRecForm">
          <div class="form-hint" style="margin-bottom:12px">التاريخ: <strong>${esc(S.formatDateAr(dateKey, true))}</strong></div>
          <div class="form-grid">
            <div class="form-field full">
              <label for="erStatus">الحالة</label>
              <select id="erStatus">
                <option value="present" ${rec?.status === "present" ? "selected" : ""}>حاضر</option>
                <option value="late" ${rec?.status === "late" ? "selected" : ""}>متأخر</option>
                <option value="absent" ${rec?.status === "absent" ? "selected" : ""}>غائب</option>
                <option value="leave" ${rec?.status === "leave" ? "selected" : ""}>إجازة معتمدة</option>
                <option value="clear" ${!rec ? "selected" : ""}>مسح السجل (لم يسجل)</option>
              </select>
            </div>
            <div class="form-field">
              <label for="erIn">وقت الحضور</label>
              <input id="erIn" type="time" value="${esc(rec?.checkIn || "")}" />
            </div>
            <div class="form-field">
              <label for="erOut">وقت الانصراف</label>
              <input id="erOut" type="time" value="${esc(rec?.checkOut || "")}" />
            </div>
            <div class="form-field full">
              <label for="erNote">ملاحظة المشرف</label>
              <textarea id="erNote" rows="2" placeholder="سبب التأخير أو الغياب أو أي ملاحظة...">${esc(rec?.note || "")}</textarea>
            </div>
          </div>
          <div class="modal-footer">
            <button class="btn btn-outline" id="erCancelBtn" type="button">إلغاء</button>
            <button class="btn btn-primary" type="submit">حفظ التعديل</button>
          </div>
        </form>
      `,
      (body) => {
        $("#erCancelBtn", body).addEventListener("click", closeModal);
        $("#editRecForm", body).addEventListener("submit", (e) => {
          e.preventDefault();
          const status = $("#erStatus", body).value;
          if (status === "clear") {
            S.setRecord(state.data, dateKey, workerId, null);
          } else {
            const checkIn = $("#erIn", body).value || null;
            const checkOut = $("#erOut", body).value || null;
            let lateMinutes = rec?.lateMinutes || 0;
            if (status === "late" && checkIn) {
              lateMinutes = Math.max(0, (S.timeToMinutes(checkIn) || 0) - (S.timeToMinutes(state.data.settings.shiftStart) || 0));
            } else if (status !== "late") {
              lateMinutes = 0;
            }
            S.setRecord(state.data, dateKey, workerId, {
              status,
              checkIn: status === "absent" || status === "leave" ? null : checkIn,
              checkOut: status === "absent" || status === "leave" ? null : checkOut,
              lateMinutes,
              method: rec?.method || "manual",
              gps: rec?.gps || null,
              photo: rec?.photo || null,
              note: $("#erNote", body).value.trim()
            });
          }
          persist();
          closeModal();
          toast("تم تحديث سجل الحضور.", "success");
          if (typeof onSave === "function") onSave();
        });
      }
    );
  }

  // ==================== VIEW 5: SETTINGS ====================
  function renderSettings() {
    const s = state.data.settings;
    const html = `
      <div class="stack-lg">
        <form id="settingsForm" class="stack-lg">
          <div class="card">
            <div class="card-header">
              <div>
                <h2 class="card-title">بيانات المؤسسة والدوام</h2>
                <p class="card-subtitle">تظهر في التقارير المطبوعة وبطاقات الهوية وتُستخدم لحساب التأخير</p>
              </div>
            </div>
            <div class="card-body">
              <div class="form-grid">
                <div class="form-field">
                  <label for="stOrgName">اسم المؤسسة</label>
                  <input id="stOrgName" type="text" value="${esc(s.orgName)}" />
                </div>
                <div class="form-field">
                  <label for="stOrgLocation">الموقع / الفرع</label>
                  <input id="stOrgLocation" type="text" value="${esc(s.orgLocation)}" />
                </div>
                <div class="form-field">
                  <label for="stShiftStart">بداية الدوام الرسمي</label>
                  <input id="stShiftStart" type="time" value="${esc(s.shiftStart)}" />
                </div>
                <div class="form-field">
                  <label for="stShiftEnd">نهاية الدوام الرسمي</label>
                  <input id="stShiftEnd" type="time" value="${esc(s.shiftEnd)}" />
                </div>
                <div class="form-field">
                  <label for="stGrace">فترة السماح للتأخير (بالدقائق)</label>
                  <input id="stGrace" type="number" min="0" max="120" value="${esc(s.graceMinutes)}" />
                </div>
                <div class="form-field">
                  <label for="stCurrency">العملة</label>
                  <input id="stCurrency" type="text" maxlength="10" value="${esc(s.currency)}" />
                </div>
                <div class="form-field full">
                  <label>أيام العمل الأسبوعية</label>
                  <div class="workday-chips" id="workdayChips">
                    ${S.DAY_NAMES_AR.map((name, idx) => `<button type="button" class="day-chip ${s.workDays.includes(idx) ? "active" : ""}" data-dow="${idx}">${name}</button>`).join("")}
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div class="card">
            <div class="card-header">
              <div>
                <h2 class="card-title">خيارات التحقق وإثبات الحضور</h2>
                <p class="card-subtitle">تحكم بالوسائل المتاحة والمطلوبة عند تسجيل الحضور</p>
              </div>
            </div>
            <div class="card-body">
              <div class="switch-row">
                <div>
                  <div class="switch-title">إلزام الرمز السري (PIN)</div>
                  <div class="switch-desc">يطلب من كل عامل إدخال رمزه السري المكون من 4 أرقام لتأكيد هويته عند التسجيل.</div>
                </div>
                <label class="toggle"><input id="stRequirePin" type="checkbox" ${s.requirePin ? "checked" : ""} /><span class="toggle-slider"></span></label>
              </div>
              <div class="switch-row">
                <div>
                  <div class="switch-title">التقاط الموقع الجغرافي (GPS) تلقائياً</div>
                  <div class="switch-desc">يحاول النظام إرفاق الإحداثيات الجغرافية تلقائياً عند فتح بوابة التسجيل.</div>
                </div>
                <label class="toggle"><input id="stAutoGps" type="checkbox" ${s.autoGps ? "checked" : ""} /><span class="toggle-slider"></span></label>
              </div>
              <div class="switch-row">
                <div>
                  <div class="switch-title">إتاحة التقاط صورة التحقق بالكاميرا</div>
                  <div class="switch-desc">يسمح بالتقاط صورة سريعة للتحقق وحفظها مع سجل الحضور.</div>
                </div>
                <label class="toggle"><input id="stAllowSelfie" type="checkbox" ${s.allowSelfie ? "checked" : ""} /><span class="toggle-slider"></span></label>
              </div>
              <div class="switch-row">
                <div>
                  <div class="switch-title">إظهار الأجر اليومي والمستحقات التقديرية</div>
                  <div class="switch-desc">يعرض حساباً تقديرياً لمستحقات كل عامل في التقرير الشهري.</div>
                </div>
                <label class="toggle"><input id="stShowWages" type="checkbox" ${s.showWages ? "checked" : ""} /><span class="toggle-slider"></span></label>
              </div>

              <div style="margin-top:18px;display:flex;justify-content:flex-end">
                <button class="btn btn-primary" type="submit">حفظ الإعدادات</button>
              </div>
            </div>
          </div>
        </form>

        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">النسخ الاحتياطي وإدارة البيانات</h2>
              <p class="card-subtitle">جميع البيانات محفوظة محلياً في متصفحك — ننصح بتصدير نسخة احتياطية دورياً</p>
            </div>
          </div>
          <div class="card-body">
            <div class="row-actions" style="flex-wrap:wrap;gap:10px">
              <button class="btn btn-outline" id="exportJsonBtn" type="button">تصدير نسخة احتياطية (JSON)</button>
              <label class="btn btn-outline" style="cursor:pointer">
                <span>استيراد نسخة احتياطية</span>
                <input id="importJsonInput" type="file" accept=".json,application/json" hidden />
              </label>
              <button class="btn btn-outline" id="resetDemoBtn" type="button">إعادة تحميل بيانات تجريبية</button>
              <button class="btn btn-danger-outline" id="wipeAllBtn" type="button">مسح جميع البيانات</button>
            </div>
          </div>
        </div>
      </div>
    `;

    $("#mainContent").innerHTML = html;

    let selectedDays = new Set(s.workDays);
    $$("#workdayChips .day-chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        const d = Number(chip.dataset.dow);
        if (selectedDays.has(d)) selectedDays.delete(d);
        else selectedDays.add(d);
        chip.classList.toggle("active", selectedDays.has(d));
      });
    });

    $("#settingsForm")?.addEventListener("submit", (e) => {
      e.preventDefault();
      state.data.settings = Object.assign({}, state.data.settings, {
        orgName: $("#stOrgName").value.trim() || "مؤسستي",
        orgLocation: $("#stOrgLocation").value.trim(),
        shiftStart: $("#stShiftStart").value || "08:00",
        shiftEnd: $("#stShiftEnd").value || "16:00",
        graceMinutes: Math.max(0, Number($("#stGrace").value || 0)),
        currency: $("#stCurrency").value.trim() || "ر.س",
        workDays: Array.from(selectedDays).sort(),
        requirePin: $("#stRequirePin").checked,
        autoGps: $("#stAutoGps").checked,
        allowSelfie: $("#stAllowSelfie").checked,
        showWages: $("#stShowWages").checked
      });
      persist();
      updateChrome();
      toast("تم حفظ الإعدادات بنجاح.", "success");
    });

    $("#exportJsonBtn")?.addEventListener("click", () => {
      const stamp = S.toDateKey(new Date());
      S.downloadFile(`hader-backup-${stamp}.json`, JSON.stringify(state.data, null, 2), "application/json");
      toast("تم تنزيل النسخة الاحتياطية.", "success");
    });

    $("#importJsonInput")?.addEventListener("change", (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result));
          if (!parsed || !Array.isArray(parsed.workers)) throw new Error("invalid");
          state.data = {
            version: 1,
            settings: Object.assign({}, S.DEFAULT_SETTINGS, parsed.settings || {}),
            workers: parsed.workers,
            records: parsed.records || {}
          };
          persist();
          updateChrome();
          toast("تم استيراد النسخة الاحتياطية بنجاح.", "success");
          renderSettings();
        } catch (_) {
          toast("ملف النسخة الاحتياطية غير صالح.", "error");
        }
      };
      reader.readAsText(file);
    });

    $("#resetDemoBtn")?.addEventListener("click", () => {
      state.data = S.createSeedState();
      persist();
      updateChrome();
      toast("تمت إعادة تحميل البيانات التجريبية.", "success");
      renderSettings();
    });

    $("#wipeAllBtn")?.addEventListener("click", () => {
      openModal(
        "مسح جميع البيانات",
        `<p>هل أنت متأكد من مسح جميع العمال وسجلات الحضور والبدء بمؤسسة فارغة؟ <strong>لا يمكن التراجع بعد ذلك.</strong></p>
         <div class="modal-footer">
           <button class="btn btn-outline" id="wipeCancelBtn" type="button">إلغاء</button>
           <button class="btn btn-danger" id="wipeConfirmBtn" type="button">نعم، مسح الكل</button>
         </div>`,
        (body) => {
          $("#wipeCancelBtn", body).addEventListener("click", closeModal);
          $("#wipeConfirmBtn", body).addEventListener("click", () => {
            state.data.workers = [];
            state.data.records = {};
            state.data.settings.demoNoticeDismissed = true;
            state.kioskSelectedId = null;
            state.kioskLastReceipt = null;
            persist();
            closeModal();
            updateChrome();
            toast("تم مسح جميع البيانات.", "success");
            renderSettings();
          });
        }
      );
    });
  }

  // ==================== MASTER RENDER & BOOTSTRAP ====================
  function render() {
    updateChrome();
    switch (state.view) {
      case "dashboard": renderDashboard(); break;
      case "kiosk": renderKiosk(); break;
      case "workers": renderWorkers(); break;
      case "reports": renderReports(); break;
      case "settings": renderSettings(); break;
      default: renderDashboard();
    }
  }

  function init() {
    $$(".nav-item, .bottom-nav-item").forEach((btn) => {
      btn.addEventListener("click", () => navigate(btn.dataset.view));
    });
    $("#quickCheckInBtn")?.addEventListener("click", () => navigate("kiosk"));
    $("#modalCloseBtn")?.addEventListener("click", closeModal);
    $("#modalBackdrop")?.addEventListener("click", (e) => {
      if (e.target === $("#modalBackdrop")) closeModal();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !$("#modalBackdrop").hidden) closeModal();
    });

    updateClock();
    setInterval(updateClock, 1000);
    render();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
