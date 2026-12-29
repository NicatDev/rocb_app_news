import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Checkbox, Progress, Upload } from 'antd';
import { CloudUploadOutlined } from '@ant-design/icons';
import { useTranslation } from 'react-i18next';
import api from '../../../api/axios';
import {
    ResumableUpload, captureFrame, formatBytes, formatDuration, inspectVideo,
} from '../../../utils/resumableUpload';
import styles from './style.module.scss';

const MAX_BYTES = 1024 * 1024 * 1024;
const FATAL = ['type', 'too_large', 'disk_full', 'not_video', 'auth'];
const PROGRESS_STATUS = { done: 'success', error: 'exception', uploading: 'active' };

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
    const [posterUrl, setPosterUrl] = useState(null);
    const [frameNote, setFrameNote] = useState(null);
    const [value, setValue] = useState({
        uploadId: null, poster: null, useAsCover: Boolean(current?.use_as_cover), removed: false,
    });
    const upload = useRef(null);
    const preview = useRef(null);

    const busy = Boolean(file) && state !== 'done';
    const patch = (part) => setValue((old) => ({ ...old, ...part }));

    useEffect(() => {
        onChange({ ...value, busy });
    }, [value, busy, onChange]);

    // Closing the form keeps the uploaded part on the server, so it can be continued later.
    useEffect(() => () => upload.current?.stop(), []);
    useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, [previewUrl]);
    useEffect(() => () => { if (posterUrl) URL.revokeObjectURL(posterUrl); }, [posterUrl]);

    useEffect(() => {
        if (!busy) return undefined;
        const warn = (event) => event.preventDefault();
        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
    }, [busy]);

    const setPoster = (poster) => {
        patch({ poster });
        setPosterUrl(poster ? URL.createObjectURL(poster) : null);
    };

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
        if (info.playable) setPoster(info.poster);
        else setWarning('not_playable');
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
        patch({ uploadId: null });
    };

    const takeFrame = async () => {
        const frame = await captureFrame(preview.current);
        if (frame) setPoster(frame);
        setFrameNote(frame ? 'frame_set' : 'frame_failed');
        setTimeout(() => setFrameNote(null), 2000);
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
    const errorText = errorCode && t(`video_error_${FATAL.includes(errorCode) ? errorCode : 'network'}`);
    const canContinue = state === 'paused' || (state === 'error' && !['type', 'too_large', 'not_video'].includes(errorCode));

    return (
        <div className={styles.field}>
            {!file && current && !value.removed && (
                <div className={styles.panel}>
                    <video className={styles.preview} src={current.url} poster={current.poster || undefined} controls preload="metadata" playsInline />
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
                        <div className={styles.media}>
                            <video ref={preview} className={styles.preview} src={previewUrl} controls muted playsInline />
                            <div className={styles.poster}>
                                <span className={styles.hint}>{t('video_poster')}</span>
                                {posterUrl && <img src={posterUrl} alt="" />}
                                <Button size="small" onClick={takeFrame}>{t(`video_${frameNote || 'use_frame'}`)}</Button>
                            </div>
                        </div>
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
