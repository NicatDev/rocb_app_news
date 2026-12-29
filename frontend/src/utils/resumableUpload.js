/**
 * Resumable video upload (no dependencies).
 *
 * The same file is used by the Django admin (backend/news_media/static/news_media/) and the
 * React admin (frontend/src/utils/resumableUpload.js). Change both copies together.
 *
 * The file is sent in small chunks. The server remembers how much it has, so a dropped
 * connection, a server restart or even a closed tab costs at most one chunk: choosing the
 * same file again continues from where it stopped.
 */

const MB = 1024 * 1024;
const MIN_CHUNK = 512 * 1024;
const START_CHUNK = 2 * MB;
const MAX_CHUNK = 8 * MB;
const STALL_MS = 60000;
const MAX_RETRY_DELAY = 20000;
const GIVE_UP_AFTER_MS = 10 * 60000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** HTTP or network failure. status 0 means the connection was lost. */
export class UploadError extends Error {
    constructor(status, body) {
        super(body?.detail || 'Upload failed');
        this.status = status;
        this.code = body?.code || (status === 401 || status === 403 ? 'auth' : status ? 'server' : 'network');
        this.body = body;
    }
}

export class ResumableUpload {
    /**
     * @param {File} file
     * @param {object} options
     * @param {string} options.url            upload endpoint, with a trailing slash
     * @param {() => object} options.headers  authentication headers, read before every request
     * @param {() => Promise<void>} [options.refreshAuth]  renews an expired login
     * @param {(p: {percent, loaded, total, speed, eta}) => void} options.onProgress
     * @param {(state: string, detail?: any) => void} options.onState
     *        'uploading' | 'reconnecting' | 'paused' | 'processing' | 'done' | 'error'
     */
    constructor(file, options) {
        this.file = file;
        this.options = options;
        this.offset = 0;
        this.id = null;
        this.chunkSize = START_CHUNK;
        this.chunkCeiling = MAX_CHUNK;
        this.provenSize = 0; // largest chunk that has gone through
        this.goodChunks = 0;
        this.samples = [];
        this.run = 0; // pausing or cancelling starts a new "run", which ends the old loop
        this.xhr = null;
        this.state = 'idle';
    }

    async start() {
        const run = ++this.run;
        const alive = () => run === this.run;
        let failures = 0;
        let lastGood = Date.now();
        let authRetried = false;
        this.samples = [];
        this.setState('uploading');
        this.keepAwake();

        while (alive()) {
            const chunk = { size: 0 };
            try {
                if (!this.id) {
                    await this.open();
                } else if (failures) {
                    // After a failure only the server knows how much really arrived.
                    this.applyServer(await this.request('GET', `${this.id}/`));
                }
                if (!alive()) return;
                if (this.state !== 'uploading') this.setState('uploading');

                if (this.offset < this.file.size) {
                    const end = Math.min(this.offset + this.chunkSize, this.file.size);
                    chunk.size = end - this.offset;
                    const data = await this.request(
                        'PUT', `${this.id}/?offset=${this.offset}`, this.file.slice(this.offset, end), true,
                    );
                    if (!alive()) return;
                    this.offset = data.offset;
                    this.growChunk(chunk.size);
                    this.report(0);
                } else {
                    this.setState('processing');
                    const result = await this.request('POST', `${this.id}/complete/`);
                    if (!alive()) return;
                    this.finish('done', result);
                    return;
                }
                failures = 0;
                authRetried = false;
                lastGood = Date.now();
            } catch (error) {
                if (!alive()) return;
                if (!(error instanceof UploadError)) {
                    this.finish('error', error);
                    return;
                }
                if (error.status === 401 && this.options.refreshAuth && !authRetried) {
                    authRetried = true;
                    try {
                        await this.options.refreshAuth();
                        continue;
                    } catch {
                        this.finish('error', error);
                        return;
                    }
                }
                if (error.status === 409 && typeof error.body?.offset === 'number') {
                    this.offset = error.body.offset;
                    failures += 1;
                    if (failures < 5) continue;
                }
                if (error.status === 404) this.id = null; // removed on the server: open it again
                const temporary = !error.status || error.status >= 500 || [404, 408, 409, 413, 429].includes(error.status)
                    || error.code === 'short_chunk';
                const refused = ['too_large', 'disk_full'].includes(error.code);
                if (!temporary || refused || Date.now() - lastGood > GIVE_UP_AFTER_MS) {
                    this.finish('error', error);
                    return;
                }
                if (chunk.size) this.shrinkChunk(chunk.size);
                failures += 1;
                this.report(0);
                this.setState('reconnecting');
                await this.waitBeforeRetry(failures);
            }
        }
    }

    pause() {
        if (!['uploading', 'reconnecting'].includes(this.state)) return;
        this.stop();
        this.setState('paused');
    }

    /** Stop and delete what was uploaded. */
    async cancel() {
        this.stop();
        this.state = 'idle';
        const { id } = this;
        this.id = null;
        if (id) await this.request('DELETE', `${id}/`).catch(() => {});
    }

    /** Stop sending but keep the uploaded part on the server for later. */
    stop() {
        this.run += 1;
        this.xhr?.abort();
        this.releaseAwake();
    }

    async open() {
        const { name, size, lastModified } = this.file;
        const data = await this.request('POST', '', JSON.stringify({
            name, size, fingerprint: `${size}:${lastModified}:${name}`.slice(0, 400),
        }));
        this.id = data.id;
        this.applyServer(data);
    }

    applyServer(data) {
        this.offset = data.status === 'complete' ? this.file.size : data.offset;
        this.report(0);
    }

    // Small chunks survive bad connections and strict proxies, large ones are faster.
    shrinkChunk(failedSize) {
        this.goodChunks = 0;
        // Larger than anything that worked: probably a size limit on the way, do not try it again.
        if (this.provenSize && failedSize > this.provenSize) this.chunkCeiling = this.provenSize;
        this.chunkSize = Math.max(MIN_CHUNK, Math.floor(failedSize / 2));
    }

    growChunk(sentSize) {
        this.provenSize = Math.max(this.provenSize, sentSize);
        this.goodChunks += 1;
        if (this.goodChunks >= 4 && this.chunkSize < this.chunkCeiling) {
            this.goodChunks = 0;
            this.chunkSize = Math.min(this.chunkSize * 2, this.chunkCeiling);
        }
    }

    waitBeforeRetry(failures) {
        const delay = Math.min(1000 * 2 ** (failures - 1), MAX_RETRY_DELAY);
        const backOnline = new Promise((resolve) => {
            window.addEventListener('online', resolve, { once: true });
        });
        return Promise.race([sleep(delay), backOnline]);
    }

    request(method, path, body, isChunk = false) {
        return new Promise((resolve, reject) => {
            const xhr = new XMLHttpRequest();
            let watchdog;
            const touch = () => {
                clearTimeout(watchdog);
                watchdog = setTimeout(() => xhr.abort(), STALL_MS);
            };
            if (method !== 'DELETE') this.xhr = xhr;
            xhr.open(method, this.options.url + path);
            Object.entries(this.options.headers()).forEach(([key, value]) => xhr.setRequestHeader(key, value));
            if (body) xhr.setRequestHeader('Content-Type', isChunk ? 'application/octet-stream' : 'application/json');
            if (isChunk) {
                xhr.upload.onprogress = (event) => {
                    touch();
                    this.report(Math.min(event.loaded, body.size));
                };
            }
            xhr.onload = () => {
                clearTimeout(watchdog);
                let data = null;
                try { data = xhr.responseText ? JSON.parse(xhr.responseText) : null; } catch { /* HTML error page */ }
                if (xhr.status >= 200 && xhr.status < 300) resolve(data);
                else reject(new UploadError(xhr.status, data));
            };
            xhr.onerror = xhr.onabort = () => {
                clearTimeout(watchdog);
                reject(new UploadError(0));
            };
            touch();
            xhr.send(body);
        });
    }

    report(inFlight) {
        const total = this.file.size;
        const loaded = Math.min(this.offset + inFlight, total);
        const now = Date.now();
        // Speed over the last ~10 seconds.
        this.samples = this.samples.filter((s) => now - s.at < 10000 && s.loaded <= loaded);
        this.samples.push({ at: now, loaded });
        const first = this.samples[0];
        const seconds = (now - first.at) / 1000;
        const speed = seconds >= 1 ? (loaded - first.loaded) / seconds : 0;
        this.options.onProgress({
            loaded,
            total,
            // 100% is reserved for a finished, checked file.
            percent: Math.min(99, Math.floor((loaded / total) * 100)),
            speed,
            eta: speed ? (total - loaded) / speed : null,
        });
    }

    setState(state, detail) {
        this.state = state;
        this.options.onState(state, detail);
    }

    finish(state, detail) {
        this.releaseAwake();
        this.setState(state, detail);
    }

    // A sleeping computer is the most common reason for a broken long upload.
    async keepAwake() {
        try {
            this.releaseAwake();
            this.wakeLock = await navigator.wakeLock?.request('screen');
        } catch { /* not supported or not allowed */ }
    }

    releaseAwake() {
        this.wakeLock?.release().catch(() => {});
        this.wakeLock = null;
    }
}

/** Draw the current frame of a <video> as a JPEG file, or null when it is not available. */
export function captureFrame(video) {
    const width = Math.min(1280, video.videoWidth);
    if (!width) return Promise.resolve(null);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = Math.round((video.videoHeight * width) / video.videoWidth);
    return new Promise((resolve) => {
        try {
            canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
            canvas.toBlob(
                (blob) => resolve(blob && new File([blob], 'preview.jpg', { type: 'image/jpeg' })),
                'image/jpeg', 0.85,
            );
        } catch {
            resolve(null);
        }
    });
}

/**
 * Open the local file in the browser to check that it plays and to take a preview picture.
 * @returns {Promise<{playable: boolean, poster: File|null}>}
 */
export function inspectVideo(file) {
    return new Promise((resolve) => {
        const url = URL.createObjectURL(file);
        const video = document.createElement('video');
        const finish = (result) => {
            clearTimeout(timer);
            video.onloadeddata = video.onseeked = video.onerror = null;
            video.removeAttribute('src');
            video.load();
            URL.revokeObjectURL(url);
            resolve(result);
        };
        const timer = setTimeout(() => finish({ playable: true, poster: null }), 20000);
        video.muted = true;
        video.playsInline = true;
        video.preload = 'auto';
        video.onerror = () => finish({ playable: false, poster: null });
        video.onloadeddata = () => {
            if (!video.videoWidth) {
                finish({ playable: false, poster: null }); // sound only: unsupported picture format
                return;
            }
            video.onseeked = async () => {
                video.onseeked = null;
                finish({ playable: true, poster: await captureFrame(video) });
            };
            // Skip the usual black opening frame.
            video.currentTime = Number.isFinite(video.duration) ? Math.min(3, video.duration * 0.1) : 0;
        };
        video.src = url;
    });
}

export function formatBytes(bytes) {
    if (bytes >= 1024 * MB) return `${(bytes / (1024 * MB)).toFixed(2)} GB`;
    if (bytes >= MB) return `${(bytes / MB).toFixed(1)} MB`;
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function formatDuration(seconds) {
    const s = Math.max(1, Math.round(seconds));
    const pad = (n) => String(n).padStart(2, '0');
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}
