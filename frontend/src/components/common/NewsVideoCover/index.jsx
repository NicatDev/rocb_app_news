import { Suspense, lazy, useState } from 'react';
import { Modal, Spin } from 'antd';
import { CaretRightFilled } from '@ant-design/icons';
import { useTranslation } from 'react-i18next';
import styles from './style.module.scss';

// The player is downloaded only when somebody presses play.
const NewsVideoPlayer = lazy(() => import('../NewsVideoPlayer'));

const loading = <div className={styles.loading}><Spin size="large" /></div>;

/**
 * News cover made of a video: its picture with a play button.
 * In lists the video opens in a dialog; with `inline` it plays in place.
 */
export default function NewsVideoCover({ video, fallbackImage, title, inline = false }) {
    const { t } = useTranslation();
    const [open, setOpen] = useState(false);
    const poster = video.poster || fallbackImage;

    if (inline && open) {
        return <Suspense fallback={loading}><NewsVideoPlayer video={video} autoplay /></Suspense>;
    }

    return (
        <>
            <button
                type="button"
                className={`${styles.cover} ${inline ? styles.inline : ''}`}
                aria-label={t('video_play_named', { title })}
                onClick={() => setOpen(true)}
            >
                {poster
                    ? <img src={poster} alt="" />
                    : <video src={`${video.url}#t=0.5`} preload="metadata" muted playsInline tabIndex={-1} />}
                <span className={styles.play}><CaretRightFilled /></span>
            </button>

            {!inline && (
                <Modal
                    open={open}
                    onCancel={() => setOpen(false)}
                    title={title}
                    footer={null}
                    width={960}
                    centered
                    destroyOnHidden
                >
                    <Suspense fallback={loading}><NewsVideoPlayer video={video} autoplay /></Suspense>
                </Modal>
            )}
        </>
    );
}
