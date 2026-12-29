import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Checkbox, Progress, Upload, message } from 'antd';
import { CameraOutlined, CloudUploadOutlined, PictureOutlined, UploadOutlined } from '@ant-design/icons';
import { useTranslation } from 'react-i18next';
import api from '../../../api/axios';
import {
    ResumableUpload, captureFrame, formatBytes, formatDuration, inspectVideo,
} from '../../../utils/resumableUpload';
import styles from './style.module.scss';

const MAX_BYTES = 1024 * 1024 * 1024;
const MAX_POSTER_BYTES = 10 * 1024 * 1024;
const POSTER_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const FATAL = ['type', 'too_large', 'disk_full', 'not_video', 'auth'];
const PROGRESS_STATUS = { done: 'success', error: 'exception', uploading: 'active' };

const formatTime = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

const createUpload = (file, handlers) => new ResumableUpload(file, {
    url: `${api.defaults.baseURL}news-video-uploads/`,
    headers: () => ({ Authorization: `Bearer ${localStorage.getItem('access_token')}` }),
    // Any request through axios renews an expired token.
    refreshAuth: () => api.get('admin/my-rtc/'),
    ...handlers,
});

/**
 * Video part of the news form. Uploading starts as soon as a file is chosen.
 * Reports { uploadId, poster, useAsCover, removed, busy } through onChange.
 * Mount it with a new `key` for every article.
 */
export default function NewsVideoField({ current, onChange }) {
    const { t } = useTranslation();
    const [file, setFile] = useState(null);
    const [state, setState] = useState('idle');
    const [progress, setProgress] = useState(null);
    const [errorCode, setErrorCode] = useState(null);
    const [warning, setWarning] = useState(null);
    const [playable, setPlayable] = useState(false);
    const [previewUrl, setPreviewUrl] = useState(null);
    // The new preview picture: { file, url, source: 'auto' | 'frame' | 'own', time?, name? }
    const [poster, setPoster] = useState(null);
    const [autoPoster, setAutoPoster] = useState(null);
    const [value, setValue] = useState({
        uploadId: null, useAsCover: Boolean(current?.use_as_cover), removed: false,
    });
    const upload = useRef(null);
    const preview = useRef(null);

    const busy = Boolean(file) && state !== 'done';
    const patch = (part) => setValue((old) => ({ ...old, ...part }));

    useEffect(() => {
        onChange({ ...value, poster: poster?.file ?? null, busy });
    }, [value, poster, busy, onChange]);

    // Closing the form keeps the uploaded part on the server, so it can be continued later.
    useEffect(() => () => upload.current?.stop(), []);
    useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, [previewUrl]);
    useEffect(() => () => { if (poster) URL.revokeObjectURL(poster.url); }, [poster]);

    useEffect(() => {
        if (!busy) return undefined;
        const warn = (event) => event.preventDefault();
        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
    }, [busy]);

    const makePoster = (image, details) => ({ file: image, url: URL.createObjectURL(image), ...details });

    const chooseOwnPoster = (image) => {
        if (!POSTER_TYPES.includes(image.type) || image.size > MAX_POSTER_BYTES) {
            message.error(t('video_poster_bad_file'));
            return;
        }
        setPoster(makePoster(image, { source: 'own', name: image.name }));
    };

    // Back to the automatic picture of a new video, or to the saved one.
    const resetPoster = () => setPoster(file && autoPoster ? makePoster(autoPoster, { source: 'auto' }) : null);

    const choose = async (nextFile) => {
        setErrorCode(null);
        setWarning(null);
        if (nextFile.size > MAX_BYTES) {
            setErrorCode('too_large');
            return;
        }
        setFile(nextFile);
        setProgress(null);
        setPlayable(false);
        setPreviewUrl(URL.createObjectURL(nextFile));
        patch({ uploadId: null, removed: false });
        setPoster(null);
        setAutoPoster(null);

        const thisUpload = createUpload(nextFile, {
            onProgress: setProgress,
            onState: (next, detail) => {
                setState(next);
                setErrorCode(next === 'error' ? detail.code || 'network' : null);
                if (next === 'done') {
                    patch({ uploadId: detail.id });
                    if (detail.limited_support) setWarning((old) => old || 'limited_support');
                }
            },
        });
        upload.current = thisUpload;
        thisUpload.start();

        const info = await inspectVideo(nextFile);
        if (upload.current !== thisUpload) return; // removed or closed meanwhile
        setPlayable(info.playable);
        if (!info.playable) setWarning('not_playable');
        if (info.poster) {
            setAutoPoster(info.poster);
            // Never replace a picture the editor has already chosen.
            setPoster((old) => old ?? makePoster(info.poster, { source: 'auto' }));
        }
    };

    const cancel = () => {
        upload.current?.cancel();
        upload.current = null;
        setFile(null);
        setState('idle');
        setErrorCode(null);
        setWarning(null);
        setPreviewUrl(null);
        setPoster(null);
        setAutoPoster(null);
        patch({ uploadId: null });
    };

    const takeFrame = async () => {
        const time = formatTime(preview.current.currentTime);
        const frame = await captureFrame(preview.current);
        if (!frame) {
            message.error(t('video_frame_failed'));
            return;
        }
        setPoster(makePoster(frame, { source: 'frame', time }));
        message.success(t('video_frame_set'));
    };

    const statusText = () => {
        if (state === 'uploading' && progress) {
            const parts = [t('video_progress', {
                loaded: formatBytes(progress.loaded), total: formatBytes(progress.total),
            })];
            if (progress.speed) {
                parts.push(`${formatBytes(progress.speed)}/s`);
                parts.push(t('video_time_left', { time: formatDuration(progress.eta) }));
            }
            return parts.join(' · ');
        }
        return ['reconnecting', 'paused', 'processing', 'done'].includes(state) ? t(`video_${state}`) : '';
    };

    const hasVideo = Boolean(file) || (current && !value.removed);
    const shownPoster = poster?.url || (file ? null : current?.poster);
    const posterText = poster
        ? t(`video_poster_source_${poster.source}`, { time: poster.time, name: poster.name })
        : t(shownPoster ? 'video_poster_source_saved' : 'video_poster_none');
    const errorText = errorCode && t(`video_error_${FATAL.includes(errorCode) ? errorCode : 'network'}`);
    const canContinue = state === 'paused' || (state === 'error' && !['type', 'too_large', 'not_video'].includes(errorCode));

    return (
        <div className={styles.field}>
            {!file && current && !value.removed && (
                <div className={styles.panel}>
                    <video className={styles.preview} src={current.url} poster={shownPoster || undefined} controls preload="metadata" playsInline />
                    <div className={styles.name}>{current.name} · {formatBytes(current.size)}</div>
                    <Button danger onClick={() => patch({ removed: true })}>{t('video_remove')}</Button>
                </div>
            )}

            {!file && value.removed && (
                <Alert
                    type="warning"
                    showIcon
                    title={t('video_will_be_removed')}
                    action={<Button size="small" onClick={() => patch({ removed: false })}>{t('video_undo_remove')}</Button>}
                />
            )}

            {!file && (
                <Upload.Dragger
                    accept=".mp4,.m4v,.mov,.webm"
                    showUploadList={false}
                    beforeUpload={(chosen) => { choose(chosen); return false; }}
                >
                    <CloudUploadOutlined className={styles.dropIcon} />
                    <div className={styles.dropTitle}>{t(current ? 'video_replace_title' : 'video_drop_title')}</div>
                    <div className={styles.hint}>{t('video_drop_hint')}</div>
                </Upload.Dragger>
            )}

            {file && (
                <div className={styles.panel}>
                    {playable && (
                        <>
                            <video ref={preview} className={styles.preview} src={previewUrl} controls muted playsInline />
                            <Button icon={<CameraOutlined />} onClick={takeFrame}>{t('video_use_frame')}</Button>
                            <div className={styles.hint}>{t('video_use_frame_hint')}</div>
                        </>
                    )}
                    <div className={styles.name}>{file.name}</div>
                    <Progress percent={state === 'done' ? 100 : progress?.percent ?? 0} status={PROGRESS_STATUS[state] || 'normal'} />
                    <div className={styles.status} role="status">{statusText()}</div>
                    <div className={styles.actions}>
                        {['uploading', 'reconnecting'].includes(state) && (
                            <Button onClick={() => upload.current.pause()}>{t('video_pause')}</Button>
                        )}
                        {canContinue && (
                            <Button type="primary" onClick={() => upload.current.start()}>{t('video_resume')}</Button>
                        )}
                        {state !== 'processing' && <Button danger onClick={cancel}>{t('video_remove')}</Button>}
                    </div>
                </div>
            )}

            {errorText && <Alert type="error" showIcon title={errorText} />}
            {warning && <Alert type="warning" showIcon title={t(`video_${warning}`)} />}

            {hasVideo && (
                <div className={styles.poster}>
                    <div className={styles.posterImage}>
                        {shownPoster ? <img src={shownPoster} alt="" /> : <PictureOutlined />}
                    </div>
                    <div className={styles.posterInfo}>
                        <strong>{t('video_poster')}</strong>
                        <div className={styles.name} role="status">{posterText}</div>
                        <div className={styles.actions}>
                            <Upload
                                accept={POSTER_TYPES.join(',')}
                                showUploadList={false}
                                beforeUpload={(image) => { chooseOwnPoster(image); return false; }}
                            >
                                <Button type="primary" ghost icon={<UploadOutlined />}>{t('video_poster_upload')}</Button>
                            </Upload>
                            {poster && poster.source !== 'auto' && (
                                <Button onClick={resetPoster}>{t('video_poster_reset')}</Button>
                            )}
                        </div>
                        <div className={styles.hint}>{t('video_poster_hint')}</div>
                    </div>
                </div>
            )}

            {hasVideo && (
                <div className={styles.cover}>
                    <Checkbox checked={value.useAsCover} onChange={(event) => patch({ useAsCover: event.target.checked })}>
                        <strong>{t('video_use_as_cover')}</strong>
                    </Checkbox>
                    <div className={styles.hint}>{t(value.useAsCover ? 'video_cover_on_hint' : 'video_cover_off_hint')}</div>
                </div>
            )}
        </div>
    );
}
