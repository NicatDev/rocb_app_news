"""
Video for news articles.

Kept in its own app (and not as columns on dashboard.News) so that it ships with a
self-contained migration that applies cleanly whatever dashboard migrations a server has.
"""
import uuid

from django.conf import settings
from django.db import models

from dashboard.models import News


class NewsVideo(models.Model):
    news = models.OneToOneField(News, on_delete=models.CASCADE, related_name='video')
    file = models.FileField('Video file', upload_to='news_videos/', max_length=255)
    poster = models.ImageField(
        'Preview picture',
        upload_to='news_videos/posters/',
        blank=True,
        null=True,
        help_text='The still picture people see before pressing play. '
                  'Taken from the video automatically; choose your own file to replace it.',
    )
    use_as_cover = models.BooleanField(
        'Show this video as the news cover',
        default=False,
        help_text='On: people see the video with a play button instead of the cover image, '
                  'in the news list and at the top of the article. '
                  'Off: the video appears only inside the article, below the text.',
    )
    original_name = models.CharField(max_length=255, blank=True)
    content_type = models.CharField(max_length=50, blank=True)
    size = models.PositiveBigIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = 'News video'
        verbose_name_plural = 'News videos'

    def __str__(self):
        return self.original_name or self.file.name


class VideoUpload(models.Model):
    """One resumable upload. `offset` is how many bytes are safely on disk."""

    class Status(models.TextChoices):
        UPLOADING = 'uploading'
        COMPLETE = 'complete'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='+')
    original_name = models.CharField(max_length=255)
    # Identifies the same local file, so choosing it again continues the upload.
    fingerprint = models.CharField(max_length=400)
    size = models.PositiveBigIntegerField()
    offset = models.PositiveBigIntegerField(default=0)
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.UPLOADING)
    content_type = models.CharField(max_length=50, blank=True)
    file_name = models.CharField(max_length=255, blank=True)
    limited_support = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        indexes = [models.Index(fields=['user', 'fingerprint'])]

    def __str__(self):
        return f'{self.original_name} ({self.offset}/{self.size})'
