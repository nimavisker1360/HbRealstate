import { useTranslation } from "react-i18next";
export const navigation = [
  "Overview",
  "Buyer Discovery",
  "Search Results",
  "Qualified Opportunities",
  "Property Matching",
  "Business Partners",
  "Search History",
  "AI Settings",
  "API Usage",
  "Activity Logs",
];
const dictionary = {
  tr: [
    "Genel bakış",
    "Alıcı keşfi",
    "Arama sonuçları",
    "Nitelikli fırsatlar",
    "Emlak eşleştirme",
    "İş ortakları",
    "Arama geçmişi",
    "Yapay zekâ ayarları",
    "API kullanımı",
    "Etkinlik kayıtları",
    "Ara",
    "Kayıt yok",
    "Kaydet",
    "Detaylar",
    "Bağlantıyı test et",
    "Yenile",
    "İptal",
    "Ara",
    "Doğrulandı",
    "Bekliyor",
    "Reddedildi",
    "Yinelenen",
    "Başlat",
    "Durdur",
    "Devam et",
    "Duraklat",
    "Orijinal gönderi",
    "Düzenle",
    "Sonuçlar",
    "Başarılı",
  ],
  ru: [
    "Обзор",
    "Поиск покупателей",
    "Результаты поиска",
    "Подходящие заявки",
    "Подбор объектов",
    "Бизнес-партнёры",
    "История поиска",
    "Настройки ИИ",
    "Использование API",
    "Журнал действий",
    "Поиск",
    "Нет записей",
    "Сохранить",
    "Подробнее",
    "Проверить подключение",
    "Обновить",
    "Отмена",
    "Искать",
    "Проверено",
    "На проверке",
    "Отклонено",
    "Повтор",
    "Начать",
    "Остановить",
    "Продолжить",
    "Приостановить",
    "Публикация",
    "Изменить",
    "Результаты",
    "Готово",
  ],
};
const keys = [
  ...navigation,
  "Search",
  "No records",
  "Save",
  "Details",
  "Test Connection",
  "Refresh",
  "Cancel",
  "Run",
  "Verified",
  "Pending",
  "Rejected",
  "Duplicate",
  "Start",
  "Stop",
  "Resume",
  "Pause",
  "Original post",
  "Edit",
  "Results",
  "Success",
];
const names = {
  Complete: ["Eksiksiz", "Заполнено"],
  "Missing information": ["Eksik bilgi", "Не хватает данных"],
  "Missing price": ["Fiyat eksik", "Нет цены"],
  "Awaiting confirmation": ["Onay bekliyor", "Ожидает подтверждения"],
  Available: ["Müsait", "Доступно"],
  Unavailable: ["Müsait değil", "Недоступно"],
  "Edit Property": ["İlanı düzenle", "Редактировать объект"],
  "Display Title": ["İlan başlığı", "Название объекта"],
  "Area Min": ["Alan (m²)", "Площадь (м²)"],
  "Public listings": ["Yayındaki ilanlar", "Публичные объекты"],
  "Explicitly published": ["Yayın durumu belirtilmiş", "Опубликованы явно"],
  "Public by default": ["Varsayılan olarak yayında", "Публичные по умолчанию"],
  Drafts: ["Taslaklar", "Черновики"],
  "All records": ["Tüm kayıtlar", "Все записи"],
  All: ["Tümü", "Все"],
  Searches: ["Aramalar", "Поиски"],
  Today: ["Bugün", "Сегодня"],
  Remaining: ["Kalan kredi", "Остаток"],
  Discovered: ["Bulunan sonuçlar", "Найдено"],
  Unique: ["Benzersiz", "Уникальные"],
  "Direct Buyers": ["Doğrudan alıcılar", "Покупатели"],
  Investors: ["Yatırımcılar", "Инвесторы"],
  "Agent Requests": ["Danışman arayanlar", "Запросы агента"],
  Duplicates: ["Tekrarlar", "Дубликаты"],
  "Owner Only": ["Sadece sahibinden", "Без посредников"],
  Unrelated: ["İlgisiz", "Нецелевые"],
  "Ai Cost": ["YZ maliyeti", "Расходы ИИ"],
  "Days Left": ["Kalan gün", "Осталось дней"],
  "Daily discovered results": ["Günlük sonuçlar", "Результаты по дням"],
  "Qualified by source": ["Kaynağa göre fırsatlar", "Заявки по источникам"],
  Language: ["Dil", "Язык"],
  Location: ["Konum", "Место"],
  "New results per search": [
    "Arama başına yeni sonuçlar",
    "Новые результаты на поиск",
  ],
  Classification: ["Sınıflandırma", "Категория"],
  Status: ["Durum", "Статус"],
  Title: ["Başlık", "Название"],
  Source: ["Kaynak", "Источник"],
  "Created At": ["Kayıt tarihi", "Создано"],
  Opportunity: ["Fırsat", "Заявка"],
  Budget: ["Bütçe", "Бюджет"],
  Description: ["Açıklama", "Описание"],
  Score: ["Puan", "Оценка"],
  Confidence: ["Güven", "Уверенность"],
  Rooms: ["Odalar", "Комнаты"],
  Currency: ["Para birimi", "Валюта"],
  Priority: ["Öncelik", "Приоритет"],
  Phrase: ["İfade", "Запрос"],
  Enabled: ["Etkin", "Включено"],
  "Date range": ["Tarih aralığı", "Период"],
  "Target location": ["Hedef konum", "Целевой регион"],
  "Match Count": ["Eşleşmeler", "Совпадения"],
  Idle: ["Başlatılmadı", "Не запущено"],
  Running: ["Çalışıyor", "Запущено"],
  Stopped: ["Durduruldu", "Остановлено"],
  Paused: ["Duraklatıldı", "Приостановлено"],
  Expired: ["Süresi doldu", "Завершено"],
  "Emergency stop": ["Acil durdurma", "Экстренная остановка"],
  "New query": ["Yeni sorgu", "Новый запрос"],
  "Run daily allocation": [
    "Günlük aramaları çalıştır",
    "Запустить дневной поиск",
  ],
  "Process AI queue": ["YZ kuyruğunu işle", "Обработать очередь ИИ"],
  "Find matches": ["Eşleştir", "Подобрать"],
  Verify: ["Doğrula", "Подтвердить"],
  Reject: ["Reddet", "Отклонить"],
  "Mark as Duplicate": ["Tekrar olarak işaretle", "Отметить дубликат"],
  "Mark as Verified": ["Doğrulandı olarak işaretle", "Подтвердить"],
  "Convert to CRM Lead": ["CRM'e aktar", "Добавить в CRM"],
  "Re-analyze": ["Tekrar analiz et", "Повторить анализ"],
};
export function useLabels() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language?.slice(0, 2);
  return (key) =>
    t("finder." + key, {
      defaultValue:
        dictionary[lang]?.[keys.indexOf(key)] ||
        names[key]?.[["tr", "ru"].indexOf(lang)] ||
        key,
    });
}
export const label = (k) =>
  k.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (c) => c.toUpperCase());
export const fmtDate = (v) =>
  v
    ? new Date(v).toLocaleString(undefined, {
        timeZone: "Europe/Istanbul",
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "—";
export const show = (v) =>
  v == null || v === ""
    ? "—"
    : Array.isArray(v)
      ? v.join(", ")
      : typeof v === "boolean"
        ? v
          ? "Yes"
          : "No"
        : String(v);
export const money = (n) => (n == null ? "—" : "$" + Number(n.toFixed(6)));
export const cols = (keys) =>
  Object.fromEntries(keys.split(" ").map((k) => [k, null]));
