// [English, Russian, Azerbaijani]
const videoStrings = {
    "label": ["Video", "Видео", "Video"],
    "drop_title": ["Choose a video or drop it here", "Выберите видео или перетащите его сюда", "Video seçin və ya bura sürüşdürün"],
    "replace_title": ["Replace the video", "Заменить видео", "Videonu dəyişin"],
    "drop_hint": ["MP4, MOV or WebM, up to 1 GB", "MP4, MOV или WebM, до 1 ГБ", "MP4, MOV və ya WebM, 1 GB-a qədər"],
    "use_as_cover": ["Show this video as the news cover", "Показывать это видео как обложку новости", "Bu videonu xəbərin örtüyü kimi göstər"],
    "cover_on_hint": [
        "People will see the video with a play button instead of the cover image, in the news list and at the top of the article.",
        "Вместо обложки в списке новостей и в начале статьи будет видео с кнопкой воспроизведения.",
        "Xəbər siyahısında və məqalənin yuxarısında üz şəklinin yerinə play düyməsi ilə video görünəcək."
    ],
    "cover_off_hint": [
        "The video will appear only inside the article, below the text. The cover image stays as it is.",
        "Видео будет только внутри статьи, под текстом. Обложка останется прежней.",
        "Video yalnız xəbərin içində, mətndən sonra görünəcək. Üz şəkli olduğu kimi qalır."
    ],
    "poster": ["Preview picture", "Картинка до воспроизведения", "Videonun önizləmə şəkli"],
    "poster_hint": [
        "People see this picture before they press play. Best size: 1280×720 (16:9), JPG, PNG or WebP, up to 10 MB.",
        "Эту картинку видят до нажатия на воспроизведение. Лучший размер: 1280×720 (16:9), JPG, PNG или WebP, до 10 МБ.",
        "Play basılana qədər bu şəkil görünür. Ən yaxşı ölçü: 1280×720 (16:9), JPG, PNG və ya WebP, 10 MB-a qədər."
    ],
    "poster_upload": ["Upload my own picture", "Загрузить свою картинку", "Öz şəklimi yüklə"],
    "poster_reset": ["Undo", "Отменить", "Geri qaytar"],
    "poster_none": ["No picture yet", "Картинки пока нет", "Hələ şəkil yoxdur"],
    "poster_source_auto": ["Taken from the video automatically", "Взято из видео автоматически", "Videodan avtomatik götürülüb"],
    "poster_source_frame": ["Taken from the video at {{time}}", "Кадр из видео: {{time}}", "Videonun {{time}} anından götürülüb"],
    "poster_source_own": ["Your picture: {{name}}", "Ваша картинка: {{name}}", "Sizin şəkil: {{name}}"],
    "poster_source_saved": ["Current picture", "Текущая картинка", "Hazırkı şəkil"],
    "poster_bad_file": [
        "Please choose a JPG, PNG or WebP picture up to 10 MB.",
        "Выберите картинку JPG, PNG или WebP до 10 МБ.",
        "10 MB-a qədər JPG, PNG və ya WebP şəkil seçin."
    ],
    "use_frame": ["Use the current moment as the preview picture", "Взять текущий момент для превью", "Videonun bu anını önizləmə şəkli et"],
    "use_frame_hint": [
        "Pause the video at the moment you like, then press the button.",
        "Остановите видео на нужном моменте и нажмите кнопку.",
        "Videonu istədiyiniz anda dayandırın, sonra düyməni basın."
    ],
    "frame_set": ["The preview picture below was changed", "Картинка ниже обновлена", "Aşağıdakı önizləmə şəkli dəyişdi"],
    "frame_failed": ["This frame could not be read", "Не удалось получить кадр", "Bu kadrı götürmək olmadı"],
    "pause": ["Pause", "Пауза", "Dayandır"],
    "resume": ["Continue", "Продолжить", "Davam et"],
    "remove": ["Remove video", "Удалить видео", "Videonu sil"],
    "undo_remove": ["Keep the video", "Оставить видео", "Videonu saxla"],
    "will_be_removed": ["The video will be removed when you save.", "Видео будет удалено после сохранения.", "Yadda saxladıqda video silinəcək."],
    "progress": ["{{loaded}} of {{total}}", "{{loaded}} из {{total}}", "{{loaded}} / {{total}}"],
    "time_left": ["{{time}} left", "осталось {{time}}", "{{time}} qalıb"],
    "reconnecting": [
        "Connection lost. Reconnecting… nothing already sent is lost.",
        "Связь прервана. Подключаемся снова… загруженное сохранено.",
        "Bağlantı kəsildi. Yenidən qoşulur… yüklənən hissə itmir."
    ],
    "paused": ["Paused", "Приостановлено", "Dayandırılıb"],
    "processing": ["Checking the video…", "Проверяем видео…", "Video yoxlanılır…"],
    "done": ["Uploaded. Save the news to publish the change.", "Загружено. Сохраните новость.", "Yükləndi. Xəbəri yadda saxlayın."],
    "error_network": [
        "The connection could not be restored. Press Continue to go on from the same place.",
        "Не удалось восстановить связь. Нажмите «Продолжить», чтобы продолжить с того же места.",
        "Bağlantını bərpa etmək olmadı. Eyni yerdən davam etmək üçün «Davam et» düyməsini basın."
    ],
    "error_auth": ["You are not allowed to upload videos, or your session has ended.", "Нет прав на загрузку видео или сеанс завершён.", "Video yükləmək icazəniz yoxdur və ya sessiya bitib."],
    "error_type": ["Please choose an MP4, MOV or WebM video.", "Выберите видео MP4, MOV или WebM.", "MP4, MOV və ya WebM formatında video seçin."],
    "error_too_large": ["This video is larger than the 1 GB limit.", "Видео больше допустимого 1 ГБ.", "Video 1 GB limitindən böyükdür."],
    "error_disk_full": ["The server does not have enough free space for this video.", "На сервере недостаточно места для этого видео.", "Serverdə bu video üçün kifayət qədər yer yoxdur."],
    "error_not_video": ["This file is damaged or is not a supported video.", "Файл повреждён или не является поддерживаемым видео.", "Fayl zədələnib və ya dəstəklənən video deyil."],
    "not_playable": [
        "This browser cannot play the video, so many visitors will not be able to either. Please convert it to MP4 (H.264).",
        "Браузер не может воспроизвести это видео, у многих посетителей оно тоже не откроется. Преобразуйте его в MP4 (H.264).",
        "Brauzer bu videonu oxuya bilmir, bir çox ziyarətçidə də açılmayacaq. Videonu MP4 (H.264) formatına çevirin."
    ],
    "limited_support": [
        "This format (for example iPhone HEVC) does not play in every browser. MP4 (H.264) works everywhere.",
        "Этот формат (например, HEVC с iPhone) открывается не во всех браузерах. MP4 (H.264) работает везде.",
        "Bu format (məsələn, iPhone HEVC) bütün brauzerlərdə açılmır. MP4 (H.264) hər yerdə işləyir."
    ],
    "wait_for_upload": [
        "The video is still uploading. Wait until it finishes or remove it.",
        "Видео ещё загружается. Дождитесь окончания или удалите его.",
        "Video hələ yüklənir. Bitməsini gözləyin və ya videonu silin."
    ],
    "close_title": ["Stop the upload?", "Остановить загрузку?", "Yükləmə dayandırılsın?"],
    "close_text": [
        "Choose the same file again within 48 hours and it will continue from where it stopped.",
        "Выберите тот же файл в течение 48 часов, и загрузка продолжится с того же места.",
        "48 saat ərzində eyni faylı yenidən seçsəniz, yükləmə qaldığı yerdən davam edəcək."
    ],
    "play": ["Play video", "Воспроизвести видео", "Videonu oxut"],
    "play_named": ["Play video: {{title}}", "Воспроизвести видео: {{title}}", "Videonu oxut: {{title}}"],
    "playback_error": ["This browser cannot play the video.", "Браузер не может воспроизвести это видео.", "Brauzer bu videonu oxuya bilmir."],
    "open_file": ["Open the video file", "Открыть файл", "Video faylını aç"],
};

export default videoStrings;
