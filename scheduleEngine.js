/**
 * Haftalık Sabit Çalışma & Spor Düzeni Motoru
 * - Günlük 1 kamp videosu (Mat 55, Fiz 45, Kim 20, Biyo 39 gün -> bitince net Branş Denemesi)
 * - Spor bloğu haftalık programa dahil (Pzt, Sal, Per, Cum, Cmt — Çarşamba ve Pazar spor yok)
 * - "Karma test" gibi belirsiz ifadeler yok; her görev net soru/test/branş denemesi olarak tanımlı
 */
window.ScheduleEngine = (function () {
  const MONTHS_TR = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];

  function parseIsoDate(iso) {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d);
  }

  function addDays(date, days) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
  }

  function toIsoDate(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function formatShortDate(date) {
    return `${date.getDate()} ${MONTHS_TR[date.getMonth()]}`;
  }

  function getCountdownInfo(examDateIso) {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const target = parseIsoDate(examDateIso);
    const diffDays = Math.max(0, Math.round((target - today) / 86400000));
    const weeks = Math.floor(diffDays / 7);
    const remDays = diffDays % 7;
    return { diffDays, weeks, remDays };
  }

  function getLiveCountdownParts(examDateIso, examTimeStr) {
    const [y, m, d] = examDateIso.split("-").map(Number);
    const [hh, mm] = (examTimeStr || "10:15").split(":").map(Number);
    const target = new Date(y, m - 1, d, hh, mm, 0);
    const diffMs = Math.max(0, target.getTime() - Date.now());
    const totalSec = Math.floor(diffMs / 1000);
    const days = Math.floor(totalSec / 86400);
    const hours = Math.floor((totalSec % 86400) / 3600);
    const minutes = Math.floor((totalSec % 3600) / 60);
    const seconds = totalSec % 60;
    return {
      days,
      hours,
      minutes,
      seconds,
      weeks: Math.floor(days / 7),
      remDays: days % 7
    };
  }

  function isBranchExamLabel(label) {
    return String(label || "").includes("Branş Denemesi");
  }

  function makeSportBlock(w, dayId) {
    const isQuick = dayId === "thu" || dayId === "fri";
    if (isQuick) {
      return {
        id: "sport",
        label: "Hızlı Spor (Staj)",
        subject: "5–10 dk Şınav & Mekik",
        subjectKey: "sport",
        topic: "Staj günü hafif rutin — bacak ve koşu yok",
        sportsDayId: dayId,
        tasks: [
          { id: `w${w}_${dayId}_sp_t1`, text: "Şınav (3 set — hızlı rutin)" },
          { id: `w${w}_${dayId}_sp_t2`, text: "Mekik (3 set — hızlı rutin)" }
        ]
      };
    }
    return {
      id: "sport",
      label: "Spor Bloğu",
      subject: "Fiziki Hazırlık & Kondisyon",
      subjectKey: "sport",
      topic: "Şınav + Mekik + Koşu Öncesi Bacak Güçlendirme",
      sportsDayId: dayId,
      tasks: [
        { id: `w${w}_${dayId}_sp_t1`, text: "Şınav (3+ set — tekrarları kaydet)" },
        { id: `w${w}_${dayId}_sp_t2`, text: "Mekik (3+ set — tekrarları kaydet)" },
        { id: `w${w}_${dayId}_sp_t3`, text: "Koşu Öncesi Bacak Güçlendirme (5 egzersiz)" }
      ]
    };
  }

  function makeSubjectTasks(prefixId, label, testCount, extraTasks) {
    if (isBranchExamLabel(label)) {
      return [
        { id: `${prefixId}_t1`, text: `1 adet ${label} çözümü`, tests: 1 },
        { id: `${prefixId}_t2`, text: "Yanlış ve boş soruların tek tek analizi" },
        { id: `${prefixId}_t3`, text: "Eksik konu notlarının çıkarılması" }
      ];
    }
    return [
      { id: `${prefixId}_t1`, text: `${label} kamp videosu izleme` },
      ...(extraTasks || []),
      { id: `${prefixId}_t3`, text: `${testCount} test çözümü`, tests: testCount }
    ];
  }

  function generateWeekSchedule(weekConfig, targetConfig) {
    const w = weekConfig.week;
    const isEvenWeek = w % 2 === 0;
    const cfg = targetConfig || window.EXAM_TARGETS.msu;
    const baseMonday = parseIsoDate(cfg.startMonday);
    const weekStart = addDays(baseMonday, (w - 1) * 7);
    const weekEnd = addDays(weekStart, 6);
    const todayIso = toIsoDate(new Date());

    function dayMeta(offset) {
      const d = addDays(weekStart, offset);
      const iso = toIsoDate(d);
      return {
        isoDate: iso,
        dateLabel: formatShortDate(d),
        isToday: iso === todayIso,
        isMsuDay: iso === window.EXAM_TARGETS.msu.examDate,
        isTytDay: iso === window.EXAM_TARGETS.tyt.examDate
      };
    }

    return {
      week: w,
      isEvenWeek,
      sundayType: isEvenWeek ? "exam" : "practice",
      sundayLabel: isEvenWeek ? "Çift Hafta — Genel Deneme" : "Tek Hafta — Branş Denemeleri",
      dateRangeLabel: `${formatShortDate(weekStart)} – ${formatShortDate(weekEnd)}`,
      topics: weekConfig,
      days: [
        {
          id: "mon",
          name: "Pazartesi",
          shortName: "Pzt",
          ...dayMeta(0),
          subtitle: `${weekConfig.mathMon} • ${weekConfig.physMon} • Spor`,
          isInternship: false,
          blocks: [
            {
              id: "b1",
              label: "Blok 1",
              subject: "Türkçe",
              subjectKey: "turkish",
              topic: "Paragraf Rutini",
              tasks: [
                { id: `w${w}_mon_b1_t1`, text: "20 paragraf sorusu", paragraphs: 20 },
                { id: `w${w}_mon_b1_t2`, text: "Yanlışların kontrolü" }
              ]
            },
            {
              id: "b2",
              label: "Blok 2",
              subject: weekConfig.mathMon,
              subjectKey: "math",
              topic: isBranchExamLabel(weekConfig.mathMon) ? "Matematik Branş Denemesi" : "Matematik 55 Gün Kampı",
              campUrl: window.CAMP_RESOURCES.math.url,
              tasks: makeSubjectTasks(`w${w}_mon_b2`, weekConfig.mathMon, 2, [
                { id: `w${w}_mon_b2_t2`, text: "Önemli formül ve kuralların not edilmesi" },
                { id: `w${w}_mon_b2_t4`, text: "Yanlış soruların tekrar çözümü" }
              ])
            },
            {
              id: "b3",
              label: "Blok 3",
              subject: weekConfig.physMon,
              subjectKey: "physics",
              topic: isBranchExamLabel(weekConfig.physMon) ? "Fizik Branş Denemesi" : "Fizik Kampı",
              campUrl: window.CAMP_RESOURCES.physics.url,
              tasks: makeSubjectTasks(`w${w}_mon_b3`, weekConfig.physMon, 2, [
                { id: `w${w}_mon_b3_t2`, text: "Konu notlarının çıkarılması" }
              ])
            },
            makeSportBlock(w, "mon")
          ]
        },
        {
          id: "tue",
          name: "Salı",
          shortName: "Sal",
          ...dayMeta(1),
          subtitle: `${weekConfig.mathTue} • ${weekConfig.chemTue} • Spor`,
          isInternship: false,
          blocks: [
            {
              id: "b1",
              label: "Blok 1",
              subject: "Türkçe",
              subjectKey: "turkish",
              topic: "Paragraf Rutini",
              tasks: [
                { id: `w${w}_tue_b1_t1`, text: "20 paragraf sorusu", paragraphs: 20 }
              ]
            },
            {
              id: "b2",
              label: "Blok 2",
              subject: weekConfig.mathTue,
              subjectKey: "math",
              topic: isBranchExamLabel(weekConfig.mathTue) ? "Matematik Branş Denemesi" : "Matematik 55 Gün Kampı",
              campUrl: window.CAMP_RESOURCES.math.url,
              tasks: makeSubjectTasks(`w${w}_tue_b2`, weekConfig.mathTue, 2, [
                { id: `w${w}_tue_b2_t2`, text: "Yanlış yapılan soruların tekrar çözülmesi" }
              ])
            },
            {
              id: "b3",
              label: "Blok 3",
              subject: weekConfig.chemTue,
              subjectKey: "chemistry",
              topic: isBranchExamLabel(weekConfig.chemTue) ? "Kimya Branş Denemesi" : "Kimya Kampı",
              campUrl: window.CAMP_RESOURCES.chemistry.url,
              tasks: makeSubjectTasks(`w${w}_tue_b3`, weekConfig.chemTue, 2, [
                { id: `w${w}_tue_b3_t2`, text: "Kısa özet çıkarma" }
              ])
            },
            makeSportBlock(w, "tue")
          ]
        },
        {
          id: "wed",
          name: "Çarşamba",
          shortName: "Çar",
          ...dayMeta(2),
          subtitle: `${weekConfig.mathWed} • Staj (Spor Yok)`,
          isInternship: true,
          blocks: [
            {
              id: "b1",
              label: "Blok 1",
              subject: "Türkçe",
              subjectKey: "turkish",
              topic: "Paragraf Rutini",
              tasks: [
                { id: `w${w}_wed_b1_t1`, text: "20 paragraf sorusu", paragraphs: 20 }
              ]
            },
            {
              id: "b2",
              label: "Blok 2",
              subject: weekConfig.mathWed,
              subjectKey: "math",
              topic: isBranchExamLabel(weekConfig.mathWed) ? "Matematik Branş Denemesi" : "Matematik 55 Gün Kampı",
              campUrl: window.CAMP_RESOURCES.math.url,
              tasks: makeSubjectTasks(`w${w}_wed_b2`, weekConfig.mathWed, 2, [
                { id: `w${w}_wed_b2_t2`, text: "Önceki yanlışların yeniden çözülmesi" }
              ])
            },
            {
              id: "b3",
              label: "Blok 3",
              subject: "Kapalı / Dinlenme",
              subjectKey: "rest",
              isClosed: true,
              topic: "Staj Günü — Dinlenme (Spor Yok)",
              tasks: []
            }
          ]
        },
        {
          id: "thu",
          name: "Perşembe",
          shortName: "Per",
          ...dayMeta(3),
          subtitle: `${weekConfig.bioThu} • Staj • Hızlı Spor`,
          isInternship: true,
          blocks: [
            {
              id: "b1",
              label: "Blok 1",
              subject: "Türkçe",
              subjectKey: "turkish",
              topic: "Paragraf Rutini",
              tasks: [
                { id: `w${w}_thu_b1_t1`, text: "20 paragraf sorusu", paragraphs: 20 }
              ]
            },
            {
              id: "b2",
              label: "Blok 2",
              subject: weekConfig.bioThu,
              subjectKey: "biology",
              topic: isBranchExamLabel(weekConfig.bioThu) ? "Biyoloji Branş Denemesi" : "Biyoloji Kampı",
              campUrl: window.CAMP_RESOURCES.biology.url,
              tasks: makeSubjectTasks(`w${w}_thu_b2`, weekConfig.bioThu, 2, [
                { id: `w${w}_thu_b2_t2`, text: "Önemli kavramların not edilmesi" }
              ])
            },
            {
              id: "b3",
              label: "Blok 3",
              subject: "Kapalı / Dinlenme",
              subjectKey: "rest",
              isClosed: true,
              topic: "Staj Günü — Ders Bloğu Kapalı",
              tasks: []
            },
            makeSportBlock(w, "thu")
          ]
        },
        {
          id: "fri",
          name: "Cuma",
          shortName: "Cum",
          ...dayMeta(4),
          subtitle: `${weekConfig.physFri} • Staj • Hızlı Spor`,
          isInternship: true,
          blocks: [
            {
              id: "b1",
              label: "Blok 1",
              subject: "Türkçe",
              subjectKey: "turkish",
              topic: "Paragraf Rutini",
              tasks: [
                { id: `w${w}_fri_b1_t1`, text: "20 paragraf sorusu", paragraphs: 20 }
              ]
            },
            {
              id: "b2",
              label: "Blok 2",
              subject: weekConfig.physFri,
              subjectKey: "physics",
              topic: isBranchExamLabel(weekConfig.physFri) ? "Fizik Branş Denemesi" : "Fizik Kampı",
              campUrl: window.CAMP_RESOURCES.physics.url,
              tasks: makeSubjectTasks(`w${w}_fri_b2`, weekConfig.physFri, 2, [
                { id: `w${w}_fri_b2_t2`, text: "Yanlışların analizi ve formül tekrarı" }
              ])
            },
            {
              id: "b3",
              label: "Blok 3",
              subject: "Kapalı / Dinlenme",
              subjectKey: "rest",
              isClosed: true,
              topic: "Staj Günü — Ders Bloğu Kapalı",
              tasks: []
            },
            makeSportBlock(w, "fri")
          ]
        },
        {
          id: "sat",
          name: "Cumartesi",
          shortName: "Cmt",
          ...dayMeta(5),
          subtitle: `${weekConfig.mathSat} • ${weekConfig.bioSat} • Spor`,
          isInternship: false,
          blocks: [
            {
              id: "b1",
              label: "Blok 1",
              subject: "Türkçe",
              subjectKey: "turkish",
              topic: "Paragraf Rutini",
              tasks: [
                { id: `w${w}_sat_b1_t1`, text: "25 paragraf sorusu", paragraphs: 25 }
              ]
            },
            {
              id: "b2",
              label: "Blok 2",
              subject: weekConfig.mathSat,
              subjectKey: "math",
              topic: isBranchExamLabel(weekConfig.mathSat) ? "Matematik Branş Denemesi" : "Matematik 55 Gün Kampı + Branş Denemesi",
              campUrl: window.CAMP_RESOURCES.math.url,
              tasks: isBranchExamLabel(weekConfig.mathSat)
                ? [
                    { id: `w${w}_sat_b2_t1`, text: "1 adet TYT Matematik Branş Denemesi (40 soru)", tests: 1 },
                    { id: `w${w}_sat_b2_t2`, text: "3 test problem soru çözümü", tests: 3 },
                    { id: `w${w}_sat_b2_t4`, text: "Haftanın matematik yanlışlarının tek tek analizi" }
                  ]
                : [
                    { id: `w${w}_sat_b2_t1`, text: `${weekConfig.mathSat} kamp videosu izleme` },
                    { id: `w${w}_sat_b2_t2`, text: "3 test çözümü", tests: 3 },
                    { id: `w${w}_sat_b2_t3`, text: "1 adet TYT Matematik Branş Denemesi (40 soru)", tests: 1 },
                    { id: `w${w}_sat_b2_t4`, text: "Haftanın matematik yanlışlarının tek tek analizi" }
                  ]
            },
            {
              id: "b3",
              label: "Blok 3",
              subject: weekConfig.bioSat,
              subjectKey: "biology",
              topic: isBranchExamLabel(weekConfig.bioSat) ? "Biyoloji Branş Denemesi" : "Biyoloji Kampı",
              campUrl: window.CAMP_RESOURCES.biology.url,
              tasks: makeSubjectTasks(`w${w}_sat_b3`, weekConfig.bioSat, 2, [])
            },
            makeSportBlock(w, "sat")
          ]
        },
        {
          id: "sun",
          name: "Pazar",
          shortName: "Paz",
          ...dayMeta(6),
          subtitle: isEvenWeek
            ? "Haftalık Kontrol — Genel TYT/MSÜ Denemesi (Spor Yok)"
            : "Haftalık Kontrol — Branş Denemeleri Günü (Spor Yok)",
          isInternship: false,
          blocks: isEvenWeek
            ? [
                {
                  id: "b1",
                  label: "Çift Hafta Döngüsü",
                  subject: "Genel TYT / MSÜ Denemesi (120 Soru)",
                  subjectKey: "exam",
                  topic: `${w}. Hafta Genel Deneme & Analiz`,
                  tasks: [
                    { id: `w${w}_sun_e1`, text: "1 adet Genel TYT/MSÜ Denemesi (120 soru, 165 dk)" },
                    { id: `w${w}_sun_e2`, text: "Deneme net girişi ve ders bazlı analiz" },
                    { id: `w${w}_sun_e3`, text: "Yanlış ve boş soruların tek tek çözülmesi" },
                    { id: `w${w}_sun_e4`, text: "Eksik konu tespiti" },
                    { id: `w${w}_sun_e5`, text: "Sonraki haftanın çalışma önceliklerinin belirlenmesi" }
                  ]
                }
              ]
            : [
                {
                  id: "b1",
                  label: "Tek Hafta Döngüsü",
                  subject: "Branş Denemeleri & Analiz",
                  subjectKey: "review",
                  topic: `${w}. Hafta Net Branş Deneme Programı`,
                  tasks: [
                    { id: `w${w}_sun_p1`, text: "25 paragraf sorusu", paragraphs: 25 },
                    { id: `w${w}_sun_p2`, text: "1 adet TYT Türkçe Branş Denemesi (40 soru)", tests: 1 },
                    { id: `w${w}_sun_p3`, text: "1 adet TYT Matematik Branş Denemesi (40 soru)", tests: 1 },
                    { id: `w${w}_sun_p4`, text: "1 adet TYT Fen Branş Denemesi (20 soru)", tests: 1 },
                    { id: `w${w}_sun_p5`, text: "Yanlış ve boş soruların tek tek analizi" }
                  ]
                }
              ]
        }
      ]
    };
  }

  function generateAllWeeks(curriculum, targetConfig) {
    return curriculum.map((wk) => generateWeekSchedule(wk, targetConfig));
  }

  function getWeekTasks(weekSchedule) {
    const tasks = [];
    for (const day of weekSchedule.days) {
      for (const block of day.blocks) {
        for (const task of block.tasks) {
          tasks.push(task);
        }
      }
    }
    return tasks;
  }

  function computeNet(correct, wrong) {
    const c = Math.max(0, Number(correct) || 0);
    const w = Math.max(0, Number(wrong) || 0);
    return Math.round((c - w / 4) * 100) / 100;
  }

  return {
    generateWeekSchedule,
    generateAllWeeks,
    getWeekTasks,
    computeNet,
    getCountdownInfo,
    getLiveCountdownParts
  };
})();
