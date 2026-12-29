import {
    ResumableUpload, captureFrame, formatBytes, formatDuration, inspectVideo,
} from './resumable-upload.js';

const NOT_PLAYABLE = 'This browser cannot play the video, so many visitors will not be able to either. '
    + 'Please convert it to MP4 (H.264) for the best result.';
const LIMITED = 'This video uses a format (for example iPhone HEVC) that some browsers cannot play. '
    + 'Convert it to MP4 (H.264) if everyone must be able to watch it.';

const ERRORS = {
    auth: 'You are signed out. Sign in again in another tab, then press Continue.',
    network: 'The connection could not be restored. Press Continue to go on from the same place.',
    server: 'The server is not responding. Press Continue to go on from the same place.',
};

const uploads = [];

function setup(root) {
    const input = root.querySelector('input[type=hidden], input:not([type=file])');
    if (input.name.includes('__prefix__')) return;
    const $ = (name) => root.querySelector(`[data-nv-${name}]`);
    const form = root.closest('form');
    const prefix = input.name.replace(/video_upload$/, '');
    const posterInput = form.elements[`${prefix}poster`];
    const drop = root.querySelector('.nv-drop');
    const preview = $('preview');
    let upload = null;
    let state = 'idle';
    let previewUrl = null;

    const show = (element, visible) => { element.hidden = !visible; };
    const setStatus = (text) => { $('status').textContent = text; };

    function setBar(percent) {
        $('bar').style.width = `${percent}%`;
        $('bar').parentElement.setAttribute('aria-valuenow', percent);
        $('percent').textContent = `${percent}%`;
    }

    function setState(next) {
        state = next;
        root.dataset.state = next;
        show($('pause'), ['uploading', 'reconnecting'].includes(next));
        show($('resume'), ['paused', 'error'].includes(next) && Boolean(upload));
        show($('cancel'), next !== 'processing');
    }

    // Show the chosen preview picture next to its field; the saved one is there at the start.
    const savedPoster = root.dataset.poster;
    const posterImage = document.createElement('img');
    posterImage.className = 'nv-poster';
    posterImage.alt = '';
    posterInput?.closest('.form-row')?.append(posterImage);

    function showPoster() {
        const chosen = posterInput?.files[0];
        if (posterImage.src.startsWith('blob:')) URL.revokeObjectURL(posterImage.src);
        // A new video does not keep the picture of the old one.
        const url = chosen ? URL.createObjectURL(chosen) : (!upload && savedPoster) || '';
        posterImage.src = url;
        show(posterImage, Boolean(url));
    }

    function setPoster(file) {
        if (!file || !posterInput) return;
        const files = new DataTransfer();
        files.items.add(file);
        posterInput.files = files.files;
        showPoster();
    }

    function onState(next, detail) {
        if (next === 'reconnecting') setStatus('Connection lost. Reconnecting… nothing already sent is lost.');
        if (next === 'paused') setStatus('Paused.');
        if (next === 'processing') setStatus('Checking the video…');
        if (next === 'error') {
            setStatus(ERRORS[detail.code] || detail.message);
        }
        if (next === 'done') {
            input.value = detail.id;
            setBar(100);
            setStatus('Uploaded. Press Save to publish the change.');
            if (detail.limited_support) {
                $('warning').textContent = LIMITED;
                show($('warning'), true);
            }
        }
        setState(next);
    }

    function onProgress({ percent, loaded, total, speed, eta }) {
        setBar(percent);
        if (state !== 'uploading') return;
        const parts = [`${formatBytes(loaded)} of ${formatBytes(total)}`];
        if (speed) parts.push(`${formatBytes(speed)}/s`, `${formatDuration(eta)} left`);
        setStatus(parts.join(' · '));
    }

    async function reset() {
        const old = upload;
        upload = null;
        input.value = '';
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        previewUrl = null;
        preview.removeAttribute('src');
        preview.load();
        if (posterInput) posterInput.value = '';
        showPoster();
        show($('panel'), false);
        show($('warning'), false);
        show(drop, true);
        setState('idle');
        await old?.cancel();
    }

    async function choose(file) {
        if (!file) return;
        if (file.size > Number(root.dataset.maxBytes)) {
            show($('panel'), true);
            setState('error');
            setStatus(`This video is ${formatBytes(file.size)}. The limit is ${formatBytes(Number(root.dataset.maxBytes))}.`);
            return;
        }
        show(drop, false);
        show($('panel'), true);
        show($('warning'), false);
        $('name').textContent = file.name;
        setBar(0);

        const current = new ResumableUpload(file, {
            url: root.dataset.url,
            headers: () => ({ 'X-CSRFToken': form.elements.csrfmiddlewaretoken.value }),
            onProgress,
            onState,
        });
        upload = current;
        previewUrl = URL.createObjectURL(file);
        preview.src = previewUrl;
        current.start();

        const { playable, poster } = await inspectVideo(file);
        if (upload !== current) return; // removed meanwhile
        show(preview, playable);
        show(preview.nextElementSibling, playable);
        if (playable) {
            // Never replace a picture the editor has already chosen.
            if (!posterInput?.files.length) setPoster(poster);
        } else {
            $('warning').textContent = NOT_PLAYABLE;
            show($('warning'), true);
        }
    }

    $('file').addEventListener('change', (event) => {
        choose(event.target.files[0]);
        event.target.value = '';
    });
    ['dragover', 'dragleave', 'drop'].forEach((type) => drop.addEventListener(type, (event) => {
        event.preventDefault();
        drop.classList.toggle('is-over', type === 'dragover');
        if (type === 'drop') choose(event.dataTransfer.files[0]);
    }));
    $('pause').addEventListener('click', () => upload.pause());
    $('resume').addEventListener('click', () => upload.start());
    $('cancel').addEventListener('click', reset);
    root.querySelectorAll('[data-nv-frame]').forEach((button) => {
        const label = button.textContent;
        button.addEventListener('click', async () => {
            const frame = await captureFrame(button.previousElementSibling);
            setPoster(frame);
            button.textContent = frame ? 'The preview picture below was changed' : 'Could not read this frame';
            setTimeout(() => { button.textContent = label; }, 2500);
        });
    });
    posterInput?.addEventListener('change', showPoster);
    showPoster();

    const busy = () => root.isConnected && upload && !['idle', 'done'].includes(state);
    form.addEventListener('submit', (event) => {
        if (!busy()) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        root.scrollIntoView({ behavior: 'smooth', block: 'center' });
        window.alert('The video is still uploading. Wait until it reaches 100% or remove it, then save.');
    }, true);
    window.addEventListener('beforeunload', (event) => {
        if (busy()) event.preventDefault();
    });

    uploads.push(() => { if (!root.isConnected) upload?.stop(); });

    // The form came back with an error elsewhere: the finished upload is still valid.
    if (input.value) {
        show(drop, false);
        show($('panel'), true);
        $('name').textContent = 'New video';
        setBar(100);
        setStatus('Uploaded. Press Save to publish the change.');
        setState('done');
    }
}

document.querySelectorAll('[data-news-video]').forEach(setup);

// "Add another" after the empty video block was removed with its × button.
document.addEventListener('formset:added', (event) => {
    event.target.querySelectorAll('[data-news-video]').forEach(setup);
});
document.addEventListener('formset:removed', () => {
    uploads.forEach((stopIfRemoved) => stopIfRemoved());
});
