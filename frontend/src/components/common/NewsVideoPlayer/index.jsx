import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import Plyr from 'plyr';
import 'plyr/dist/plyr.css';
import plyrIcons from '../../../assets/plyr.svg?url';
import styles from './style.module.scss';

const RU_CONTROLS = {
    play: 'Воспроизвести', pause: 'Пауза', mute: 'Выключить звук', unmute: 'Включить звук',
    settings: 'Настройки', speed: 'Скорость', normal: 'Обычная', pip: 'Картинка в картинке',
    enterFullscreen: 'Во весь экран', exitFullscreen: 'Выйти из полноэкранного режима',
    seek: 'Перемотка', volume: 'Громкость',
};

function Player({ video, autoplay }) {
    const holder = useRef(null);
    const { t, i18n } = useTranslation();
    const [failed, setFailed] = useState(false);
    const russian = i18n.language?.startsWith('ru');

    useEffect(() => {
        // Plyr moves the element around, so it is created outside React's own tree.
        const element = document.createElement('video');
        element.playsInline = true;
        element.controls = true;
        element.preload = 'metadata';
        if (video.poster) element.poster = video.poster;
        element.src = video.poster ? video.url : `${video.url}#t=0.5`;
        element.addEventListener('error', () => setFailed(true));
        holder.current.appendChild(element);

        const player = new Plyr(element, {
            iconUrl: plyrIcons,
            blankVideo: '',
            controls: ['play-large', 'play', 'progress', 'current-time', 'duration', 'mute', 'volume', 'settings', 'pip', 'fullscreen'],
            settings: ['speed'],
            speed: { selected: 1, options: [0.5, 0.75, 1, 1.25, 1.5, 2] },
            fullscreen: { iosNative: true },
            i18n: russian ? RU_CONTROLS : {},
        });
        if (autoplay) element.play().catch(() => {}); // blocked autoplay: the play button stays

        const container = holder.current;
        return () => {
            element.pause();
            player.destroy();
            element.removeAttribute('src');
            element.load(); // stops the download
            container.replaceChildren();
        };
    }, [video.url, video.poster, autoplay, russian]);

    return (
        <div className={styles.player}>
            <div ref={holder} hidden={failed} />
            {failed && (
                <div className={styles.error} role="alert">
                    <p>{t('video_playback_error')}</p>
                    <a href={video.url} target="_blank" rel="noreferrer">{t('video_open_file')}</a>
                </div>
            )}
        </div>
    );
}

/** Plyr (MIT) player. Everything is served by us, nothing is loaded from the Plyr CDN. */
export default function NewsVideoPlayer({ video, autoplay = false }) {
    return <Player key={video.url} video={video} autoplay={autoplay} />;
}
