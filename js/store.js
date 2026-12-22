/* Data Store, Persistence, Seed Data & Attendance Calculations */
(function (global) {
  "use strict";

  const STORAGE_KEY = "hader_attendance_v1";

  const DAY_NAMES_AR = [
    "الأحد",
    "الاثنين",
    "الثلاثاء",
    "الأربعاء",
    "الخميس",
    "الجمعة",
    "السبت"
  ];

  const DEFAULT_SETTINGS = {
    orgName: "مؤسسة الإتقان للمقاولات والخدمات",
    orgLocation: "الرياض — المقر الرئيسي",
    shiftStart: "08:00",
    shiftEnd: "16:00",
    graceMinutes: 15,
    workDays: [0, 1, 2, 3, 4], // Sun-Thu
    requirePin: false,
    autoGps: false,
    allowSelfie: true,
    showWages: true,
    currency: "ر.س",
    demoNoticeDismissed: false
  };

  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  function toDateKey(date) {
    const d = date instanceof Date ? date : new Date(date);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function addDays(dateKey, delta) {
    const [y, m, d] = dateKey.split("-").map(Number);
    const dt = new Date(y, m - 1, d + delta);
    return toDateKey(dt);
  }

  function getDayOfWeek(dateKey) {
    const [y, m, d] = dateKey.split("-").map(Number);
    return new Date(y, m - 1, d).getDay();
  }

  function formatDateAr(dateKey, withWeekday = true) {
    const [y, m, d] = dateKey.split("-").map(Number);
    const dt = new Date(y, m - 1, d);
    try {
      return new Intl.DateTimeFormat("ar-EG", {
        weekday: withWeekday ? "long" : undefined,
        day: "numeric",
        month: "long",
        year: "numeric"
      }).format(dt);
    } catch (_) {
      return dateKey;
    }
  }

  function formatTimeNow(date = new Date()) {
    return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
  }

  function timeToMinutes(hhmm) {
    if (!hhmm || !hhmm.includes(":")) return null;
    const [h, m] = hhmm.split(":").map(Number);
    if (Number.isNaN(h) || Number.isNaN(m)) return null;
    return h * 60 + m;
  }

  function computeWorkedMinutes(checkIn, checkOut) {
    const a = timeToMinutes(checkIn);
    const b = timeToMinutes(checkOut);
    if (a === null || b === null) return 0;
    let diff = b - a;
    if (diff < 0) diff += 24 * 60;
    return diff;
  }

  function formatMinutesAsHours(mins) {
    if (!mins || mins <= 0) return "—";
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    if (m === 0) return `${h} س`;
    return `${h} س ${m} د`;
  }

  function formatHoursDecimal(mins) {
    return (Math.max(0, mins) / 60).toFixed(1);
  }

  function getShiftDurationMinutes(settings) {
    const s = timeToMinutes(settings.shiftStart);
    const e = timeToMinutes(settings.shiftEnd);
    if (s === null || e === null) return 8 * 60;
    let diff = e - s;
    if (diff <= 0) diff += 24 * 60;
    return diff;
  }

  function classifyCheckInStatus(checkInTime, settings) {
    const inMins = timeToMinutes(checkInTime);
    const startMins = timeToMinutes(settings.shiftStart);
    if (inMins === null || startMins === null) return { status: "present", lateMinutes: 0 };
    const grace = Number(settings.graceMinutes) || 0;
    const lateDiff = inMins - startMins;
    if (lateDiff > grace) {
      return { status: "late", lateMinutes: lateDiff };
    }
    return { status: "present", lateMinutes: 0 };
  }

  function makeId(prefix = "id") {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function generateNextEmployeeCode(workers) {
    let maxNum = 0;
    for (const w of workers) {
      const m = String(w.code || "").match(/(\d+)$/);
      if (m) maxNum = Math.max(maxNum, parseInt(m[1], 10));
    }
    return `EMP-${String(maxNum + 1).padStart(3, "0")}`;
  }

  function createSeedState() {
    const today = toDateKey(new Date());
    const workers = [
      {
        id: "w_1",
        code: "EMP-001",
        name: "أحمد محمد العتيبي",
        role: "مشرف ميداني",
        department: "العمليات الميدانية",
        phone: "0501234561",
        pin: "1234",
        dailyRate: 260,
        active: true,
        color: "#0f766e"
      },
      {
        id: "w_2",
        code: "EMP-002",
        name: "خالد عبدالله الحربي",
        role: "فني كهرباء",
        department: "الصيانة",
        phone: "0552345672",
        pin: "1122",
        dailyRate: 210,
        active: true,
        color: "#0369a1"
      },
      {
        id: "w_3",
        code: "EMP-003",
        name: "سعيد حسن الزهراني",
        role: "فني تكييف وتبريد",
        department: "الصيانة",
        phone: "0543456783",
        pin: "2233",
        dailyRate: 220,
        active: true,
        color: "#4338ca"
      },
      {
        id: "w_4",
        code: "EMP-004",
        name: "محمود علي السيد",
        role: "عامل تشغيل",
        department: "العمليات الميدانية",
        phone: "0564567894",
        pin: "3344",
        dailyRate: 150,
        active: true,
        color: "#b45309"
      },
      {
        id: "w_5",
        code: "EMP-005",
        name: "يوسف إبراهيم القحطاني",
        role: "أمين مستودع",
        department: "الإدارة والمستودع",
        phone: "0535678905",
        pin: "4455",
        dailyRate: 190,
        active: true,
        color: "#047857"
      },
      {
        id: "w_6",
        code: "EMP-006",
        name: "عمر فاروق الشمري",
        role: "سائق نقل ومعدات",
        department: "العمليات الميدانية",
        phone: "0596789016",
        pin: "5566",
        dailyRate: 180,
        active: true,
        color: "#7c3aed"
      },
      {
        id: "w_7",
        code: "EMP-007",
        name: "طارق ناصر الدوسري",
        role: "مساعد صيانة",
        department: "الصيانة",
        phone: "0587890127",
        pin: "6677",
        dailyRate: 145,
        active: true,
        color: "#be123c"
      },
      {
        id: "w_8",
        code: "EMP-008",
        name: "رامي سامي الخطيب",
        role: "منسق إداري",
        department: "الإدارة والمستودع",
        phone: "0518901238",
        pin: "7788",
        dailyRate: 200,
        active: true,
        color: "#0f766e"
      }
    ];

    const records = {};
    const patterns = [
      { in: "07:52", out: "16:08", status: "present", method: "pin" },
      { in: "07:58", out: "16:15", status: "present", method: "qr" },
      { in: "08:09", out: "16:02", status: "present", method: "pin" },
      { in: "08:27", out: "16:30", status: "late", method: "manual", late: 27, note: "ازدحام مروري" },
      { in: "07:48", out: "17:05", status: "present", method: "qr" },
      { in: "08:03", out: "16:00", status: "present", method: "pin" }
    ];

    // Seed last 7 previous days (skip non-working days)
    for (let d = 7; d >= 1; d--) {
      const dk = addDays(today, -d);
      const dow = getDayOfWeek(dk);
      if (!DEFAULT_SETTINGS.workDays.includes(dow)) continue;
      records[dk] = {};
      workers.forEach((w, idx) => {
        const seed = (d * 7 + idx * 3) % 13;
        if (seed === 0) {
          records[dk][w.id] = {
            status: "absent",
            checkIn: null,
            checkOut: null,
            method: "manual",
            note: "غياب بدون إشعار"
          };
        } else if (seed === 5) {
          records[dk][w.id] = {
            status: "leave",
            checkIn: null,
            checkOut: null,
            method: "manual",
            note: "إجازة معتمدة"
          };
        } else {
          const p = patterns[(idx + d) % patterns.length];
          records[dk][w.id] = {
            status: p.status,
            checkIn: p.in,
            checkOut: p.out,
            lateMinutes: p.late || 0,
            method: p.method,
            note: p.note || ""
          };
        }
      });
    }

    // Seed realistic partial records for TODAY so owner can immediately try check-in/out
    records[today] = {
      w_1: {
        status: "present",
        checkIn: "07:49",
        checkOut: null,
        lateMinutes: 0,
        method: "qr",
        gps: { lat: 24.7136, lng: 46.6753, accuracy: 18 },
        note: "بداية الوردية الصباحية"
      },
      w_2: {
        status: "present",
        checkIn: "07:56",
        checkOut: null,
        lateMinutes: 0,
        method: "pin",
        note: ""
      },
      w_3: {
        status: "late",
        checkIn: "08:28",
        checkOut: null,
        lateMinutes: 28,
        method: "qr",
        note: "تأخر 28 دقيقة — ظرف طارئ"
      },
      w_5: {
        status: "present",
        checkIn: "07:53",
        checkOut: "16:04",
        lateMinutes: 0,
        method: "pin",
        note: "تم إقفال جرد المستودع"
      },
      w_8: {
        status: "leave",
        checkIn: null,
        checkOut: null,
        lateMinutes: 0,
        method: "manual",
        note: "إجازة مرضية"
      }
    };

    return {
      version: 1,
      settings: Object.assign({}, DEFAULT_SETTINGS),
      workers,
      records
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        const seeded = createSeedState();
        saveState(seeded);
        return seeded;
      }
      const parsed = JSON.parse(raw);
      return {
        version: 1,
        settings: Object.assign({}, DEFAULT_SETTINGS, parsed.settings || {}),
        workers: Array.isArray(parsed.workers) ? parsed.workers : [],
        records: parsed.records && typeof parsed.records === "object" ? parsed.records : {}
      };
    } catch (_) {
      const seeded = createSeedState();
      return seeded;
    }
  }

  function saveState(state) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch (err) {
      console.warn("Storage save failed:", err);
      return false;
    }
  }

  function getRecord(state, dateKey, workerId) {
    return (state.records[dateKey] && state.records[dateKey][workerId]) || null;
  }

  function setRecord(state, dateKey, workerId, record) {
    if (!state.records[dateKey]) state.records[dateKey] = {};
    if (record === null) {
      delete state.records[dateKey][workerId];
    } else {
      state.records[dateKey][workerId] = record;
    }
  }

  function getDailyStats(state, dateKey) {
    const activeWorkers = state.workers.filter((w) => w.active);
    let present = 0;
    let late = 0;
    let absent = 0;
    let leave = 0;
    let pending = 0;
    let checkedOut = 0;
    let totalMinutes = 0;

    for (const w of activeWorkers) {
      const rec = getRecord(state, dateKey, w.id);
      if (!rec) {
        pending++;
        continue;
      }
      if (rec.status === "present") present++;
      else if (rec.status === "late") late++;
      else if (rec.status === "absent") absent++;
      else if (rec.status === "leave") leave++;
      else pending++;

      if (rec.checkIn && rec.checkOut) {
        checkedOut++;
        totalMinutes += computeWorkedMinutes(rec.checkIn, rec.checkOut);
      }
    }

    const total = activeWorkers.length;
    const attended = present + late;
    const attendanceRate = total > 0 ? Math.round((attended / total) * 100) : 0;

    return {
      total,
      present,
      late,
      absent,
      leave,
      pending,
      attended,
      checkedOut,
      totalMinutes,
      attendanceRate
    };
  }

  function getMonthlySummary(state, yearMonth) {
    // yearMonth: "YYYY-MM"
    const [y, m] = yearMonth.split("-").map(Number);
    const daysInMonth = new Date(y, m, 0).getDate();
    const todayKey = toDateKey(new Date());
    const shiftMins = getShiftDurationMinutes(state.settings);

    const rows = state.workers.map((w) => {
      let presentDays = 0;
      let lateDays = 0;
      let absentDays = 0;
      let leaveDays = 0;
      let totalMinutes = 0;
      let overtimeMinutes = 0;
      let totalLateMinutes = 0;

      for (let d = 1; d <= daysInMonth; d++) {
        const dk = `${yearMonth}-${pad2(d)}`;
        if (dk > todayKey) break;
        const rec = getRecord(state, dk, w.id);
        if (!rec) continue;
        if (rec.status === "present") {
          presentDays++;
        } else if (rec.status === "late") {
          lateDays++;
          totalLateMinutes += Number(rec.lateMinutes) || 0;
        } else if (rec.status === "absent") {
          absentDays++;
        } else if (rec.status === "leave") {
          leaveDays++;
        }

        if (rec.checkIn && rec.checkOut) {
          const worked = computeWorkedMinutes(rec.checkIn, rec.checkOut);
          totalMinutes += worked;
          if (worked > shiftMins + 15) {
            overtimeMinutes += worked - shiftMins;
          }
        }
      }

      const attendedDays = presentDays + lateDays;
      const estimatedPay = Math.round((attendedDays + leaveDays) * (Number(w.dailyRate) || 0));

      return {
        worker: w,
        presentDays,
        lateDays,
        absentDays,
        leaveDays,
        attendedDays,
        totalLateMinutes,
        totalMinutes,
        overtimeMinutes,
        estimatedPay
      };
    });

    return rows;
  }

  function csvCell(val) {
    const str = String(val ?? "");
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  function downloadFile(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportCSV(filename, headers, rows) {
    const lines = [
      headers.map(csvCell).join(","),
      ...rows.map((r) => r.map(csvCell).join(","))
    ];
    // UTF-8 BOM so Microsoft Excel displays Arabic text properly
    downloadFile(filename, "\uFEFF" + lines.join("\r\n"), "text/csv;charset=utf-8;");
  }

  function statusLabel(status) {
    switch (status) {
      case "present": return "حاضر";
      case "late": return "متأخر";
      case "absent": return "غائب";
      case "leave": return "إجازة";
      default: return "لم يسجل بعد";
    }
  }

  function methodLabel(method) {
    switch (method) {
      case "pin": return "رمز PIN";
      case "qr": return "بطاقة QR";
      case "gps": return "موقع GPS";
      case "manual": return "يدوي (المشرف)";
      default: return "مباشر";
    }
  }

  global.HaderStore = {
    STORAGE_KEY,
    DAY_NAMES_AR,
    DEFAULT_SETTINGS,
    pad2,
    toDateKey,
    addDays,
    getDayOfWeek,
    formatDateAr,
    formatTimeNow,
    timeToMinutes,
    computeWorkedMinutes,
    formatMinutesAsHours,
    formatHoursDecimal,
    getShiftDurationMinutes,
    classifyCheckInStatus,
    makeId,
    generateNextEmployeeCode,
    createSeedState,
    loadState,
    saveState,
    getRecord,
    setRecord,
    getDailyStats,
    getMonthlySummary,
    exportCSV,
    downloadFile,
    statusLabel,
    methodLabel
  };
})(window);
