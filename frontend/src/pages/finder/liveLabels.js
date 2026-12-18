// English keys are also the fallback for unsupported interface languages.
export const liveLabels = Object.fromEntries(
  `
Live Buyer Discovery|Canlı Alıcı Arama|Поиск покупателей в реальном времени
Discovery|Arama|Поиск
Opportunities|Fırsatlar|Возможности
Source Performance|Kaynak performansı|Эффективность источников
Search criteria|Arama ölçütleri|Параметры поиска
Country|Ülke|Страна
City|Şehir|Город
District|İlçe|Район
Neighborhood|Mahalle|Микрорайон
Property type|Mülk türü|Тип объекта
Buyer type|Alıcı türü|Тип покупателя
Minimum budget|Minimum bütçe|Бюджет от
Maximum budget|Maksimum bütçe|Бюджет до
Source platform|Kaynak platform|Платформа
Publication date range|Yayın tarihi aralığı|Период публикации
Maximum searches|Maksimum arama|Лимит поисков
Maximum AI cost (USD)|Maksimum YZ maliyeti (USD)|Лимит затрат на ИИ (USD)
All property types|Tüm mülk türleri|Все типы объектов
All|Tümü|Все
Template default|Şablondaki kaynak|По шаблону
Apartment|Daire|Квартира
Residence|Rezidans|Резиденция
Villa|Villa|Вилла
Commercial property|Ticari gayrimenkul|Коммерческая недвижимость
Office|Ofis|Офис
Land|Arsa|Земля
Investment project|Yatırım projesi|Инвестиционный проект
Hotel|Otel|Отель
Direct buyer|Doğrudan alıcı|Прямой покупатель
Investor|Yatırımcı|Инвестор
Commercial buyer|Ticari alıcı|Коммерческий покупатель
Land buyer|Arsa alıcısı|Покупатель земли
Buyer seeking an agent|Danışman arayan alıcı|Покупатель ищет агента
Turkey|Türkiye|Турция
Russia|Rusya|Россия
Germany|Almanya|Германия
UAE|BAE|ОАЭ
United Kingdom|Birleşik Krallık|Великобритания
Saudi Arabia|Suudi Arabistan|Саудовская Аравия
Qatar|Katar|Катар
Kuwait|Kuveyt|Кувейт
Public|Herkese açık|Открытые сайты
Forum|Forum|Форум
Last 24 hours|Son 24 saat|Последние 24 часа
Last 3 days|Son 3 gün|Последние 3 дня
Last 7 days|Son 7 gün|Последние 7 дней
Last 14 days|Son 14 gün|Последние 14 дней
Last 30 days|Son 30 gün|Последние 30 дней
Daily limit|Günlük sınır|Дневной лимит
Monthly AI budget|Aylık YZ bütçesi|Бюджет ИИ в месяц
Only indexed public excerpts. Search dates do not verify publication.|Yalnızca herkese açık, dizine eklenmiş özetler kullanılır. Arama tarihi yayın tarihini doğrulamaz.|Используются только открытые индексируемые фрагменты. Дата поиска не подтверждает дату публикации.
Preview Searches|Aramaları önizle|Предпросмотр запросов
Find Buyers Now|Şimdi alıcı bul|Найти покупателей
Stop Discovery|Aramayı durdur|Остановить поиск
Preview|Önizleme|Предпросмотр
No credits used|Kredi kullanılmadı|Без расхода кредитов
SerpApi credits left|Kalan SerpApi kredisi|Остаток кредитов SerpApi
Daily credits left|Kalan günlük kredi|Остаток на сегодня
Maximum credits|Kredi üst sınırı|Лимит кредитов
Maximum Luna requests|Luna istek sınırı|Лимит запросов Luna
Maximum Astra requests|Astra istek sınırı|Лимит запросов Astra
Maximum OpenAI cost|OpenAI harcama sınırı|Лимит расходов OpenAI
Monthly budget left|Kalan aylık bütçe|Остаток на месяц
Cost takes priority over request counts. Uncertain charges remain reserved.|Harcama sınırı istek sayısından önceliklidir. Belirsiz ücretler için ayrılan tutar korunur.|Лимит расходов важнее числа запросов. При неопределённом списании резерв сохраняется.
Confirm discovery|Aramayı onayla|Подтверждение запуска
Confirmation expires|Onay süresi sonu|Подтверждение действует до
I confirm source permissions and authorize these requests and spending limits.|Kaynak izinlerini, bu istekleri ve harcama sınırlarını onaylıyorum.|Подтверждаю разрешения источников, запросы и лимиты расходов.
Confirm and start|Onayla ve başlat|Подтвердить и начать
Run progress|İlerleme|Ход выполнения
Searches completed|Tamamlanan aramalar|Завершённые поиски
Searches remaining|Kalan aramalar|Осталось поисков
Results discovered|Bulunan sonuçlar|Найдено результатов
Ads filtered|Elenen ilanlar|Отсеяно объявлений
Luna analyses|Luna analizleri|Анализы Luna
Astra analyses|Astra analizleri|Анализы Astra
Potential direct buyers|Olası doğrudan alıcılar|Потенциальные прямые покупатели
Investors|Yatırımcılar|Инвесторы
Hot opportunities|Sıcak fırsatlar|Горячие заявки
Spent or reserved|Harcanan veya ayrılan|Потрачено или зарезервировано
Run budget left|Kalan işlem bütçesi|Остаток на запуск
Processing continues while this panel is open. Reopen to resume.|Bu panel açıkken işlem sürer. Devam etmek için yeniden açın.|Обработка идёт, пока открыта панель. Откройте её снова для продолжения.
Only the initiating administrator can resume|Yalnızca başlatan yönetici devam edebilir|Продолжить может только инициатор
Queued|Sırada|В очереди
Searching|Aranıyor|Идёт поиск
Filtering|Filtreleniyor|Фильтрация
AI Screening|YZ ön incelemesi|Первичный анализ ИИ
Advanced Analysis|İleri analiz|Углублённый анализ
Completed|Tamamlandı|Завершено
Partially Completed|Kısmen tamamlandı|Частично завершено
Cancelled|İptal edildi|Отменено
Failed|Başarısız|Ошибка
Budget Exhausted|Bütçe tükendi|Бюджет исчерпан
No capacity|Uygun sorgu veya yeterli kota yok. Limitleri ve şablonları kontrol edin.|Нет доступных запросов или квоты. Проверьте лимиты и шаблоны.
Budget requires currency|Bütçe için para birimi seçin|Укажите валюту бюджета
Invalid budget range|Geçersiz bütçe aralığı|Неверный диапазон бюджета
Invalid phrase|Geçersiz ifade|Недопустимая фраза
Invalid input|Geçersiz veri|Неверные данные
Plan changed|Plan değişti. Tekrar önizleyin.|План изменился. Проверьте его снова.
Search disabled|Arama kapalı|Поиск выключен
AI disabled|YZ devre dışı|ИИ выключен
Search failed|Arama başarısız|Ошибка поиска
Analysis failed|Analiz başarısız|Ошибка анализа
AI unavailable|YZ kullanılamıyor veya kota doldu|ИИ недоступен или квота исчерпана
Interrupted request|Kesilen istek|Запрос прерван
Confirmation expired|Onay süresi doldu|Срок подтверждения истёк
Refresh to resume|Devam etmek için yenileyin|Обновите для продолжения
Discovery in progress|Arama sürüyor|Поиск уже идёт
Another discovery job is running|Başka bir arama devam ediyor|Выполняется другой поиск
Discovery request failed|İstek başarısız|Ошибка запроса
SerpApi unavailable or timed out|SerpApi erişilemiyor veya süre doldu|SerpApi недоступен или время ожидания истекло
SerpApi key rejected|SerpApi anahtarı reddedildi|Ключ SerpApi отклонён
SerpApi unavailable|SerpApi erişilemiyor|SerpApi недоступен
SerpApi request failed|SerpApi isteği başarısız|Ошибка запроса SerpApi
No provider balance returned|Sağlayıcı bakiye döndürmedi|Нет данных об остатке
Rate limit reached|İstek sınırına ulaşıldı|Достигнут лимит запросов
Ineligible opportunity|Uygun olmayan fırsat|Заявка недоступна
Run history|Çalıştırma geçmişi|История запусков
Latest 140|Son 140 kayıt|Последние 140
Unscored|Puan yok|Без оценки
HOT|SICAK|ГОРЯЧАЯ
WARM|ILIK|ТЁПЛАЯ
REVIEW|İNCELE|ПРОВЕРИТЬ
LOW|DÜŞÜK|НИЗКАЯ
Persian|Farsça|Персидский
Turkish|Türkçe|Турецкий
Original language|Özgün dil|Исходный язык
Contact channel|İletişim kanalı|Канал связи
Public post only|Yalnızca açık gönderi|Только открытая публикация
Minimum m²|En az m²|Минимум м²
Units|Birim sayısı|Число объектов
Combined budget|Toplam bütçe|Общий бюджет
Per unit|Birim başına|За единицу
Purchase timeline|Alım zamanı|Срок покупки
Purpose|Amaç|Цель
Publication date|Yayın tarihi|Дата публикации
Date verification|Tarih doğrulaması|Проверка даты
Unverified|Doğrulanmadı|Не подтверждено
Intent score|Niyet puanı|Оценка намерения
Agency indicators|Aracı işaretleri|Признаки посредника
Confirmed|Onaylı|Подтверждено
Analysis cost|Analiz maliyeti|Стоимость анализа
AI explanation|YZ açıklaması|Объяснение ИИ
Insufficient evidence|Yetersiz kanıt|Недостаточно данных
Insufficient information|Yetersiz bilgi|Недостаточно сведений
Suspicious|Şüpheli|Подозрительно
Vehicle|Araç ilanı|Автообъявление
Employment|İş ilanı|Вакансия
Hidden broker|Gizli aracı|Скрытый посредник
Rental|Kiralama|Аренда
Repeated marketing|Tekrarlanan reklam|Повторная реклама
Agent request|Danışman talebi|Запрос агента
Property seller|Mülk satıcısı|Продавец объекта
Unrelated|İlgisiz|Не по теме
Unclassified|Sınıflandırılmadı|Без категории
Spam|Spam|Спам
Open Original Post|Özgün gönderiyi aç|Открыть публикацию
View Buyer Details|Alıcı ayrıntıları|Сведения о покупателе
Analyze with Astra|Astra ile analiz et|Анализ с Astra
View Matching Properties|Eşleşen mülkleri gör|Подходящие объекты
Generate Response Draft|Yanıt taslağı oluştur|Создать черновик ответа
Verify Buyer|Alıcıyı doğrula|Проверить покупателя
Add to CRM|CRM’e ekle|Добавить в CRM
Only reviewed requirements and a discovery reference are transferred.|Yalnızca incelenen gereksinimler ve fırsat referansı aktarılır.|Передаются только проверенные требования и ссылка на номер заявки.
Review failed|İşlem başarısız. İzinleri ve durumu kontrol edin.|Проверьте разрешения и статус заявки.
No matching inventory|Uygun mülk bulunamadı|Подходящих объектов нет
Internal only. Confirm availability and quantity before any proposal.|Yalnızca dahili kullanım. Tekliften önce uygunluğu ve adedi doğrulayın.|Только для внутреннего пользования. До предложения проверьте наличие и количество.
Confirmed until|Onay bitişi|Подтверждено до
Total|Toplam|Итого
Match explanation|Eşleşme açıklaması|Причины соответствия
Availability checked|Uygunluk doğrulandı|Наличие подтверждено
Quantity|Adet|Количество
Min Area|Minimum alan|Минимальная площадь
Awaiting confirmation|Onay bekliyor|Ожидает подтверждения
Excluded|Elenenler|Исключённые
Query|Sorgu|Запрос
Platform|Platform|Платформа
Top query by verified buyers per search|Arama başına en çok doğrulanmış alıcı getiren sorgu|Лучший запрос по числу проверенных покупателей на поиск
Platform totals count each targeted domain once per search. Costs are OpenAI only.|Her hedef alan adı arama başına bir kez sayılır. Maliyet yalnızca OpenAI içindir.|Каждый целевой домен учтён один раз за поиск. Расходы относятся только к OpenAI.
Searches consumed|Kullanılan arama|Использовано поисков
Unique candidates|Benzersiz adaylar|Уникальные кандидаты
Potential buyers|Potansiyel alıcılar|Потенциальные покупатели
Verified buyers|Doğrulanmış alıcılar|Проверенные покупатели
Duplicate rate|Tekrar oranı|Доля повторов
Advertisement rate|Reklam oranı|Доля рекламы
Cost per potential buyer|Potansiyel alıcı maliyeti|Стоимость за кандидата
Cost per verified buyer|Doğrulanmış alıcı maliyeti|Стоимость за проверенного покупателя
CRM conversion rate|CRM dönüşüm oranı|Конверсия в CRM
Enabled custom phrases take priority within each language allocation.|Her dilin kotasında etkin özel sorgular önceliklidir.|Активные пользовательские фразы имеют приоритет в квоте языка.
tr|Türkçe|Турецкий
en|İngilizce|Английский
fa|Farsça|Персидский
ar|Arapça|Арабский
ru|Rusça|Русский
unknown|Bilinmiyor|Неизвестно
Confirmed plan|Onaylanan plan|Подтверждённый план
Outside filters|Filtre dışında|Не соответствует фильтрам
In-flight requests may finish. No further requests will start.|Devam eden istekler tamamlanabilir. Yeni istek başlatılmaz.|Текущие запросы могут завершиться. Новых запросов не будет.
Matching properties|Eşleşen mülkler|Подходящие объекты
Area m²|Alan m²|Площадь м²
Availability|Uygunluk|Наличие
Sale|Satılık|Продажа
Exact search phrase|Tam arama ifadesi|Точная фраза поиска
Payment terms|Ödeme koşulları|Условия оплаты
Delivery status|Teslim durumu|Статус сдачи
`
    .trim()
    .split("\n")
    .map((row) => {
      const [key, ...translations] = row.split("|");
      return [key, translations];
    }),
);
