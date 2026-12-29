from django.db import transaction
from rest_framework import serializers

from dashboard.serializers import NewsSerializer

from . import services


class NewsWithVideoSerializer(NewsSerializer):
    """News form of the app's admin page: the news fields plus an optional video."""

    video_upload = serializers.UUIDField(write_only=True, required=False)
    video_use_as_cover = serializers.BooleanField(write_only=True, required=False, allow_null=True, default=None)
    video_poster = serializers.ImageField(write_only=True, required=False)
    video_remove = serializers.BooleanField(write_only=True, required=False, default=False)

    class Meta(NewsSerializer.Meta):
        fields = NewsSerializer.Meta.fields + [
            'video_upload', 'video_use_as_cover', 'video_poster', 'video_remove',
        ]

    def validate_video_upload(self, value):
        upload = services.get_finished_upload(self.context['request'].user, value)
        if upload is None and not services.is_already_attached(self.instance, value):
            raise serializers.ValidationError('The uploaded video was not found. Please upload it again.')
        return upload

    def _save(self, save_news, validated_data):
        video = {
            'upload': validated_data.pop('video_upload', None),
            'use_as_cover': validated_data.pop('video_use_as_cover', None),
            'poster': validated_data.pop('video_poster', None),
            'remove': validated_data.pop('video_remove', False),
        }
        with transaction.atomic():
            news = save_news(validated_data)
            services.save_news_video(news, **video)
        news._state.fields_cache.pop('video', None)
        return news

    def create(self, validated_data):
        return self._save(super().create, validated_data)

    def update(self, instance, validated_data):
        update = super().update
        return self._save(lambda data: update(instance, data), validated_data)
