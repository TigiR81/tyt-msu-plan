/**
 * TYT / MSÜ Kamp Bazlı Dinamik Haftalık Planlama Verisi
 * 2027 ÖSYM Sınav Takvimine göre (Başlangıç: 30 Kasım 2026 Pazartesi):
 * - 2027 MSÜ (20 Mart 2027): 16 Hafta
 * - 2027 TYT / YKS (19 Haziran 2027): 29 Hafta
 */
window.EXAM_TARGETS = {
  msu: {
    id: "msu",
    label: "2027 MSÜ (20 Mart 2027)",
    shortLabel: "2027 MSÜ",
    examDate: "2027-03-20",
    examTime: "10:15",
    startMonday: "2026-11-30",
    totalWeeks: 16
  },
  tyt: {
    id: "tyt",
    label: "2027 TYT / YKS (19 Haziran 2027)",
    shortLabel: "2027 TYT",
    examDate: "2027-06-19",
    examTime: "10:15",
    startMonday: "2026-11-30",
    totalWeeks: 29
  }
};

window.CAMP_RESOURCES = {
  math: {
    label: "Matematik Kampı (55 Gün)",
    defaultStartDay: 1,
    maxDays: 55,
    afterCampLabel: "TYT Matematik Branş Denemesi",
    url: "https://www.youtube.com/watch?v=bxT6Aq0oKnE&list=PL2wqvRc1FjTlt-yzGniaw8APzbPI4fTxm"
  },
  physics: {
    label: "Fizik Kampı (45 Gün)",
    defaultStartDay: 1,
    maxDays: 45,
    afterCampLabel: "TYT Fizik Branş Denemesi",
    url: "https://www.youtube.com/watch?v=XpL2sYzSwRs&list=PLjMK0Mww73Cc4v8HI329cVSd7U4cMAEVZ"
  },
  chemistry: {
    label: "Kimya Kampı (20 Gün)",
    defaultStartDay: 1,
    maxDays: 20,
    afterCampLabel: "TYT Kimya Branş Denemesi",
    url: "https://www.youtube.com/watch?v=ayDKtjR1Rm8&list=PLYLBaDBvPgfo"
  },
  biology: {
    label: "Biyoloji Kampı (39 Gün)",
    defaultStartDay: 1,
    maxDays: 39,
    afterCampLabel: "TYT Biyoloji Branş Denemesi",
    url: "https://www.youtube.com/watch?v=lKs4pNGfrUQ&list=PLqLwBmByktJV_bGw_3YwmJ4YUBoJzG4Yk"
  }
};

/**
 * Her dersin işlendiği her gün kamp 1 gün (1 video) ilerler.
 * Kamp toplam gününü (Mat 55, Fiz 45, Kim 20, Biyo 39) tamamladıktan sonra
 * otomatik olarak net "Branş Denemesi" aşamasına geçer.
 */
window.buildCampCurriculum = function buildCampCurriculum(startDays, totalWeeks) {
  const weeks = Math.max(1, Number(totalWeeks) || 16);
  let m = Math.max(1, Number(startDays?.math) || 1);
  let p = Math.max(1, Number(startDays?.physics) || 1);
  let c = Math.max(1, Number(startDays?.chemistry) || 1);
  let b = Math.max(1, Number(startDays?.biology) || 1);

  function nextLabel(prefix, current, maxDays, afterLabel) {
    if (current <= maxDays) {
      return `${prefix} ${current}. Gün`;
    }
    return afterLabel;
  }

  return Array.from({ length: weeks }, (_, idx) => {
    const mathMon = nextLabel("Matematik", m++, window.CAMP_RESOURCES.math.maxDays, window.CAMP_RESOURCES.math.afterCampLabel);
    const mathTue = nextLabel("Matematik", m++, window.CAMP_RESOURCES.math.maxDays, window.CAMP_RESOURCES.math.afterCampLabel);
    const mathWed = nextLabel("Matematik", m++, window.CAMP_RESOURCES.math.maxDays, window.CAMP_RESOURCES.math.afterCampLabel);
    const mathSat = nextLabel("Matematik", m++, window.CAMP_RESOURCES.math.maxDays, window.CAMP_RESOURCES.math.afterCampLabel);

    const physMon = nextLabel("Fizik", p++, window.CAMP_RESOURCES.physics.maxDays, window.CAMP_RESOURCES.physics.afterCampLabel);
    const physFri = nextLabel("Fizik", p++, window.CAMP_RESOURCES.physics.maxDays, window.CAMP_RESOURCES.physics.afterCampLabel);

    const chemTue = nextLabel("Kimya", c++, window.CAMP_RESOURCES.chemistry.maxDays, window.CAMP_RESOURCES.chemistry.afterCampLabel);

    const bioThu = nextLabel("Biyoloji", b++, window.CAMP_RESOURCES.biology.maxDays, window.CAMP_RESOURCES.biology.afterCampLabel);
    const bioSat = nextLabel("Biyoloji", b++, window.CAMP_RESOURCES.biology.maxDays, window.CAMP_RESOURCES.biology.afterCampLabel);

    return {
      week: idx + 1,
      mathMon,
      mathTue,
      mathWed,
      mathSat,
      physMon,
      physFri,
      chemTue,
      bioThu,
      bioSat
    };
  });
};

window.DEFAULT_CURRICULUM = window.buildCampCurriculum(
  { math: 1, physics: 1, chemistry: 1, biology: 1 },
  window.EXAM_TARGETS.msu.totalWeeks
);

window.MATH_FIXED_RULE_TABLE = [
  { day: "Pazartesi", stage: "Sıradaki kamp videosu (1–55. Gün) + 2 test", hasMath: true, newTopicAllowed: true },
  { day: "Salı", stage: "Sıradaki kamp videosu + 2 test", hasMath: true, newTopicAllowed: true },
  { day: "Çarşamba", stage: "Sıradaki kamp videosu + 2 test (Staj)", hasMath: true, newTopicAllowed: true },
  { day: "Perşembe", stage: "Matematik yok", hasMath: false, newTopicAllowed: false },
  { day: "Cuma", stage: "Matematik yok", hasMath: false, newTopicAllowed: false },
  { day: "Cumartesi", stage: "Sıradaki kamp videosu + 3 test + 1 Matematik Branş Denemesi", hasMath: true, newTopicAllowed: true },
  { day: "Pazar", stage: "Tek hafta: Branş denemeleri | Çift hafta: Genel TYT/MSÜ Denemesi", hasMath: true, newTopicAllowed: false }
];

window.LEG_STRENGTH_EXERCISES = [
  { id: "squat", name: "Bodyweight Squat", target: "3 Set x 15-20", placeholder: "Örn: 3x18" },
  { id: "lunge", name: "Walking Lunge", target: "3 Set x 12 Her bacak", placeholder: "Örn: 3x12" },
  { id: "calf_raise", name: "Standing Calf Raise", target: "3 Set x 20-25", placeholder: "Örn: 3x22" },
  { id: "glute_bridge", name: "Glute Bridge", target: "3 Set x 15", placeholder: "Örn: 3x15" },
  { id: "wall_sit", name: "Wall Sit", target: "3 Set x 30-45 sn", placeholder: "Örn: 3x40 sn" }
];

// Spor günleri: Çarşamba ve Pazar spor yok; Perşembe ve Cuma sadece hızlı Şınav + Mekik (Staj)
window.SPORTS_DAYS = [
  { id: "mon", name: "Pazartesi", mode: "full" },
  { id: "tue", name: "Salı", mode: "full" },
  { id: "thu", name: "Perşembe (Hızlı)", mode: "quick" },
  { id: "fri", name: "Cuma (Hızlı)", mode: "quick" },
  { id: "sat", name: "Cumartesi", mode: "full" }
];

/**
 * Her gün 1 tane gösterilen, tekrar etmeyen sert askeri disiplin & MSÜ/TYT motivasyon sözleri (65 adet)
 */
window.DAILY_MOTIVATION_QUOTES = [
  { text: "UYURSAN ÖLÜRSÜN.", author: "Askeri Disiplin İlkesi" },
  { text: "TER DÖKMEYEN, SAVAŞTA KAN DÖKER.", author: "Harbiye Geleneği" },
  { text: "DİNLENMEMEK ÜZERE YÜRÜMEYE KARAR VERENLER ASLA YORULMAZLAR.", author: "Mustafa Kemal Atatürk" },
  { text: "KOMUTAN OLMAK İSTEYEN, ÖNCE KENDİ NEFSİNE HÜKMEDER.", author: "MSÜ Ruhu" },
  { text: "BAHANELER ZAYIFLARIN SIĞINAĞIDIR. KALK VE GÖREVİNİ YAP.", author: "Askeri Disiplin" },
  { text: "DİSİPLİN, MOTİVASYON BİTTİĞİNDE BAŞLAR.", author: "Özel Kuvvetler Prensibi" },
  { text: "VAZGEÇMEK BİR SEÇENEK DEĞİL. YA BAŞARIRSIN YA DA BAŞARIRSIN.", author: "Savaşçı Zihniyeti" },
  { text: "RAKİBİN UYURKEN SEN ÇALIŞIYORSAN, ZAFER ZATEN SENİNDİR.", author: "MSÜ Hedefi" },
  { text: "ZOR OLANI SEÇ; KOLAYI HERKES YAPAR.", author: "Komando İlkesi" },
  { text: "ZAFER, ZAFER BENİMDİR DİYEBİLENİNDİR.", author: "Mustafa Kemal Atatürk" },
  { text: "ACI GEÇİCİDİR, PİŞMANLIK ÖMÜR BOYU SÜRER.", author: "Disiplin Kuralı" },
  { text: "BUGÜN YAPMADIĞIN HER SET, SINAV GÜNÜ KARŞINA ENGEL OLARAK ÇIKAR.", author: "MSÜ Hazırlık" },
  { text: "KENDİNİ ZORLAMADIĞIN HER GÜN GERİYE GİDERSİN.", author: "Savaşçı İlkesi" },
  { text: "UMUTSUZ DURUMLAR YOKTUR, UMUTSUZ İNSANLAR VARDIR.", author: "Mustafa Kemal Atatürk" },
  { text: "SADECE İSTEYENLER DEĞİL, BEDELİNİ ÖDEYENLER KAZANIR.", author: "Harbiye Ruhu" },
  { text: "YORGUNUM DİYE BIRAKMA; İŞİN BİTTİĞİNDE BIRAK.", author: "Askeri Disiplin" },
  { text: "KORKU AKLI ÖLDÜRÜR, DİSİPLİN KORKUYU ÖLDÜRÜR.", author: "Saha Kuralı" },
  { text: "HER GÜN 1 ADIM DAHA İLERİ. DURMAK YOK.", author: "MSÜ 2027" },
  { text: "MASA BAŞINDA SAVAŞMAYAN, MEYDANDA KAZANAMAZ.", author: "Harbiye Disiplini" },
  { text: "ÜSTÜN OLMAK İSTİYORSAN, SIRADAN İNSANLARIN YAPMADIĞINI YAP.", author: "Özel Kuvvetler" },
  { text: "BİR GÜN DEĞİL, HER GÜN AYNI SERTLİKLE DEVAM ET.", author: "Süreklilik Kuralı" },
  { text: "ZİHNİN PES ET DEDİĞİNDE, VÜCUDUN HENÜZ %40'INDADIR.", author: "Dayanıklılık İlkesi" },
  { text: "İMKANSIZ, SADECE YETERİNCE ÇALIŞMAYANLARIN KELİMESİDİR.", author: "Askeri Ruh" },
  { text: "GÖREVİNİ ERTELEME; ERTELEDİĞİN HER SAAT HEDEFİNDEN ÇALAR.", author: "Komuta İlkesi" },
  { text: "KENDİNE ACIYAN, ZİRVEYİ SADECE AŞAĞIDAN İZLER.", author: "Sert Gerçek" },
  { text: "ÇELİK ATEŞTE DÖVÜLÜR, İRADE ZORLUKTA BİLENİR.", author: "Harbiye" },
  { text: "NEFES ALIYORSAN MÜCADELE BİTMEMİŞTİR.", author: "Komando Ruhu" },
  { text: "HER YANLIŞ SORU, GERÇEK SINAVDA KURTARILMIŞ BİR CAN DEMEKTİR.", author: "Strateji" },
  { text: "BÜYÜK HEDEFLER, KÜÇÜK KONFOR ALANLARINA SIĞMAZ.", author: "MSÜ 2027" },
  { text: "SABAH KALKTIĞINDA İKİ SEÇENEĞİN VAR: RÜYANA DEVAM ET YA DA ONU GERÇEKLEŞTİR.", author: "Disiplin" },
  { text: "GÜÇ, RAHAT GÜNLERDE DEĞİL; ZOR GÜNLERDE KAZANILIR.", author: "Askeri Eğitim" },
  { text: "HIZLI BAŞLAMAK ÖNEMLİ DEĞİL, ASLA DURMAMAK ÖNEMLİDİR.", author: "Maraton Kuralı" },
  { text: "KENDİ KADERİNİN KOMUTANI SENSİN. EMRİ VER VE UYGULA.", author: "Harbiye Ruhu" },
  { text: "ŞİKAYET ETME, ÇÖZÜM ÜRET VE DEVAM ET.", author: "Saha Disiplini" },
  { text: "BİR ASKER ASLA BAHANE ÜRETMEZ; YA YOL BULUR YA YOL AÇAR.", author: "Askeri İlke" },
  { text: "TEKRAR, USTALIĞIN ANASIDIR. BIKMADAN ÇÖZ, BIKMADAN BAS.", author: "Eğitim Kuralı" },
  { text: "DÜŞERSEN KALK. KANASA DA DEVAM ET. HEDEFE VARANA KADAR DURMA.", author: "Savaşçı Ruhu" },
  { text: "GÖZÜNÜ HEDEFTEN AYIRIRSAN, SADECE ENGELLERİ GÖRÜRSÜN.", author: "Nişancı Kuralı" },
  { text: "BUGÜNÜN ACISI, YARININ GÜCÜDÜR.", author: "Kondisyon İlkesi" },
  { text: "KARARLI BİR İRADENİN ÖNÜNDE HİÇBİR BARİKAT DURAMAZ.", author: "Mustafa Kemal Atatürk" },
  { text: "KAZANMAK TESADÜF DEĞİL, HER GÜN TEKRARLANAN DİSİPLİNİN SONUCUDUR.", author: "MSÜ Hedefi" },
  { text: "SESSİZCE ÇALIŞ, SONUÇLARIN GÜRÜLTÜ KOPARSIN.", author: "Özel Harekat Ruhu" },
  { text: "RAHATINA DÜŞKÜN OLAN, ÜNİFORMANIN AĞIRLIĞINI TAŞIYAMAZ.", author: "Harbiye" },
  { text: "SON SET, SON TEST, SON DEPAR: GERÇEK FARK ORADA ATILIR.", author: "Zirve Kuralı" },
  { text: "HER GÜN KENDİNİN BİR ÖNCEKİ HALİNİ YEN.", author: "Gelişim İlkesi" },
  { text: "KÜÇÜK İHMALLER BÜYÜK YENİLGİLER DOĞURUR. HİÇBİR BLOĞU ATLA-MA.", author: "Taktik Kural" },
  { text: "ZAMAN AKIYOR; YA ONU KULLANIRSIN YA DA O SENİ HARCAR.", author: "Geri Sayım" },
  { text: "YAPABİLİR MİYİM DİYE SORMA; NASIL YAPACAĞIM DE VE BAŞLA.", author: "Komuta Zihniyeti" },
  { text: "SAVAŞ MEYDANINDA ŞANS, EN ÇOK HAZIRLANANIN YANINDADIR.", author: "Strateji" },
  { text: "BİR DAKİKA BİLE BOŞA HARCAMA; SAYACIN DURMUYOR.", author: "MSÜ 2027" },
  { text: "İRADENİ KONTROL EDEMEZSEN, HAYATINI BAŞKALARI KONTROL EDER.", author: "Disiplin" },
  { text: "YARIM BIRAKILAN HİÇBİR GÖREV ZAFER GETİRMEZ.", author: "Görev Bilinci" },
  { text: "EN KARANLIK AN, ŞAFAKTAN HEMEN ÖNCEDİR. DAYAN.", author: "Saha Ruhu" },
  { text: "BAŞARI, HER GÜN KENDİNLE YAPTIĞIN SAVAŞI KAZANMAKTIR.", author: "Harbiye" },
  { text: "SERT ANTRENMAN, KOLAY SINAV DEMEKTİR.", author: "Askeri Doktrin" },
  { text: "PES ETMEYİ AKLINDAN BİLE GEÇİRME; BU YOLUN DÖNÜŞÜ YOK.", author: "MSÜ Ruhu" },
  { text: "KENDİNE VERDİĞİN SÖZÜ TUTMAYAN, KİMSEYE LİDERLİK EDEMEZ.", author: "Liderlik İlkesi" },
  { text: "HER TEST BİR MEVZİDİR. MEVZİYİ TERK ETME.", author: "Taktik" },
  { text: "KÜÇÜK ADIMLARLA DEĞİL, KARARLI ADIMLARLA YÜRÜ.", author: "Disiplin" },
  { text: "KORKUYORSAN BİLE YAP; CESARET KORKUSUZLUK DEĞİL, DEVAM ETMEKTİR.", author: "Savaşçı" },
  { text: "ÜŞENDİĞİN AN, RAKİBİNİN SENİ GEÇTİĞİ ANDIR.", author: "MSÜ 2027" },
  { text: "BİR HEDEFİN VARSA, UYKUN BİLE ONA HİZMET ETMELİ.", author: "Askeri Disiplin" },
  { text: "DAHA İYİ OLABİLİRSİN. DAHA SERT ÇALIŞ.", author: "Gelişim" },
  { text: "SONUNA KADAR GİDENLER TARİH YAZAR, YARIDA BIRAKANLAR İZLER.", author: "Harbiye Geleneği" },
  { text: "VATANINA LAYIK OLMAK İSTİYORSAN, BUGÜN EN İYİNİ VER.", author: "MSÜ 2027" }
];
