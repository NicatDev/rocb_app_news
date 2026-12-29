import os
import shutil
from datetime import timedelta
from pathlib import Path

from django.conf import settings
from django.core.files.storage import default_storage
from django.db import transaction
from django.http import UnreadablePostError
from django.utils import timezone

from .models import NewsVideo, VideoUpload
from .sniff import inspect_video

ALLOWED_EXTENSIONS = ('.mp4', '.m4v', '.mov', '.webm')
_COPY_BLOCK = 1024 * 1024


class UploadError(Exception):
    def __init__(self, message, status=400, code='invalid', **extra):
        super().__init__(message)
        self.message, self.status, self.code, self.extra = message, status, code, extra


def part_path(upload) -> Path:
    return Path(settings.NEWS_VIDEO_TMP_DIR) / f'{upload.pk}.part'


def can_upload(user) -> bool:
    from dashboard.models import RTCProfile

    if not user.is_authenticated:
        return False
    return user.is_staff or RTCProfile.objects.filter(owner=user).exists()


def start_upload(user, name, size, fingerprint) -> VideoUpload:
    """Create an upload, or return the user's unfinished upload of the same file."""
    name = os.path.basename(name.replace('\\', '/'))[:255]
    if os.path.splitext(name)[1].lower() not in ALLOWED_EXTENSIONS:
        raise UploadError('Please choose an MP4, MOV or WebM video.', code='type')
    if size <= 0:
        raise UploadError('This file is empty.', code='empty')
    if size > settings.NEWS_VIDEO_MAX_BYTES:
        limit = settings.NEWS_VIDEO_MAX_BYTES // (1024 * 1024)
        raise UploadError(f'This video is too large. The limit is {limit} MB.', 413, 'too_large')

    purge_stale_uploads()

    existing = (
        VideoUpload.objects.filter(user=user, fingerprint=fingerprint, size=size)
        .order_by('-updated_at')
        .first()
    )
    if existing and _is_on_disk(existing):
        return existing

    tmp_dir = Path(settings.NEWS_VIDEO_TMP_DIR)
    tmp_dir.mkdir(parents=True, exist_ok=True)
    if shutil.disk_usage(tmp_dir).free < size + settings.NEWS_VIDEO_MIN_FREE_BYTES:
        raise UploadError('The server does not have enough free space for this video.', 507, 'disk_full')

    upload = VideoUpload.objects.create(
        user=user, original_name=name, size=size, fingerprint=fingerprint
    )
    part_path(upload).touch()
    return upload


def _is_on_disk(upload) -> bool:
    if upload.status == VideoUpload.Status.COMPLETE:
        return default_storage.exists(upload.file_name)
    part = part_path(upload)
    return part.is_file() and part.stat().st_size >= upload.offset


def write_chunk(upload, offset, length, stream) -> int:
    """
    Store one chunk and return the new offset. A repeated or interrupted chunk is harmless:
    bytes go to a fixed position and the offset only advances once the chunk is complete.
    """
    if upload.status != VideoUpload.Status.UPLOADING or offset != upload.offset:
        raise UploadError('Upload position changed.', 409, 'offset', offset=upload.offset)
    if length <= 0 or offset + length > upload.size:
        raise UploadError('Invalid chunk size.', code='chunk')
    if length > settings.NEWS_VIDEO_MAX_CHUNK_BYTES:
        raise UploadError('Chunk is too large.', 413, 'chunk_too_large')

    try:
        fh = open(part_path(upload), 'r+b')
    except FileNotFoundError:
        raise UploadError('Upload not found.', 404, 'gone')
    with fh:
        fh.seek(offset)
        left = length
        while left:
            try:
                block = stream.read(min(_COPY_BLOCK, left))
            except UnreadablePostError:  # the connection dropped halfway through
                block = b''
            if not block:
                raise UploadError('The chunk was interrupted.', code='short_chunk', offset=offset)
            fh.write(block)
            left -= len(block)

    new_offset = offset + length
    advanced = VideoUpload.objects.filter(pk=upload.pk, offset=offset).update(
        offset=new_offset, updated_at=timezone.now()
    )
    if not advanced:
        upload.refresh_from_db()
        raise UploadError('Upload position changed.', 409, 'offset', offset=upload.offset)
    return new_offset


def finish_upload(upload) -> VideoUpload:
    """Check the assembled file and move it into media. Safe to call again."""
    if upload.status == VideoUpload.Status.COMPLETE:
        return upload
    if upload.offset != upload.size:
        raise UploadError('Upload is not finished.', 409, 'offset', offset=upload.offset)

    part = part_path(upload)
    if not part.is_file() or part.stat().st_size != upload.size:
        discard_upload(upload)
        raise UploadError('Upload not found.', 404, 'gone')
    info = inspect_video(part)
    if info is None:
        discard_upload(upload)
        raise UploadError('This file is damaged or is not a supported video.', code='not_video')

    name = f'news_videos/{upload.created_at:%Y/%m}/{upload.pk}{info["ext"]}'
    target = Path(default_storage.path(name))
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.move(part, target)
    os.chmod(target, 0o644)

    upload.status = VideoUpload.Status.COMPLETE
    upload.file_name = name
    upload.content_type = info['content_type']
    upload.limited_support = info['limited_support']
    upload.save()
    return upload


def discard_upload(upload) -> None:
    part_path(upload).unlink(missing_ok=True)
    if upload.file_name and not NewsVideo.objects.filter(file=upload.file_name).exists():
        default_storage.delete(upload.file_name)
    upload.delete()


def purge_stale_uploads(hours=None) -> int:
    """Remove uploads nobody continued or attached to a news article."""
    hours = settings.NEWS_VIDEO_UPLOAD_TTL_HOURS if hours is None else hours
    stale = VideoUpload.objects.filter(updated_at__lt=timezone.now() - timedelta(hours=hours))
    count = 0
    for upload in stale:
        discard_upload(upload)
        count += 1
    return count


def get_finished_upload(user, upload_id) -> VideoUpload | None:
    return VideoUpload.objects.filter(
        pk=upload_id, user=user, status=VideoUpload.Status.COMPLETE
    ).first()


def is_already_attached(news, upload_id) -> bool:
    """True when a form is submitted twice and the first submit already used the upload."""
    video = NewsVideo.objects.filter(news=news).first() if news and news.pk else None
    return bool(video and Path(video.file.name).stem == str(upload_id))


def fill_from_upload(video, upload) -> None:
    """Point a NewsVideo at a finished upload. The caller saves it, then deletes the upload row."""
    video.file.name = upload.file_name
    video.original_name = upload.original_name
    video.content_type = upload.content_type
    video.size = upload.size


@transaction.atomic
def save_news_video(news, *, upload=None, use_as_cover=None, poster=None, remove=False):
    """Apply the video part of a news form."""
    video = NewsVideo.objects.filter(news=news).first()
    if upload is None and remove:
        if video:
            video.delete()
        return None
    if video is None and upload is None:
        return None
    video = video or NewsVideo(news=news)
    if upload is not None:
        fill_from_upload(video, upload)
        video.poster = None  # the old picture belongs to the old video
    if poster is not None:
        video.poster = poster
    if use_as_cover is not None:
        video.use_as_cover = use_as_cover
    video.save()
    if upload is not None:
        upload.delete()
    return video
