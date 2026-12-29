from collections import defaultdict
from typing import List, Optional

from django.conf import settings
from rest_framework import serializers

from config.sanitize_html import rewrite_html_media_urls

from .models import RTCProfile, RTCResource, RTCEvent, RTCEventFile, RTCProject, GalleryImage, News, NewsImage


def _absolute_file_field_url(file_field) -> Optional[str]:
    if not file_field:
        return None
    url = file_field.url
    u = str(url)
    if u.startswith('http://') or u.startswith('https://'):
        return u
    base = getattr(settings, 'APP_PUBLIC_ORIGIN', '').rstrip('/')
    path = u if u.startswith('/') else f'/{u}'
    return f'{base}{path}' if base else path


def serialize_news_sections_ordered(news) -> List[dict]:
    """Depth-first order: roots first (by order, id), then each subtree."""
    qs = list(news.sections.all().order_by('order', 'id'))
    by_parent = defaultdict(list)
    for s in qs:
        by_parent[s.parent_id].append(s)
    for rows in by_parent.values():
        rows.sort(key=lambda x: (x.order, x.id))
    out: List[dict] = []

    def walk(parent_id, depth: int) -> None:
        for s in by_parent.get(parent_id, []):
            out.append(
                {
                    'id': s.id,
                    'title': s.title,
                    'content': s.content,
                    'image': _absolute_file_field_url(s.image) if s.image else None,
                    'depth': depth,
                    'parent': s.parent_id,
                }
            )
            walk(s.id, depth + 1)

    walk(None, 0)
    for row in out:
        if row.get('content'):
            row['content'] = rewrite_html_media_urls(row['content'], absolute=True)
    return out


class RTCProfileImportItemSerializer(serializers.Serializer):
    """Payload for bulk RTC profile import (matches external JSON shape)."""

    name = serializers.CharField(max_length=255)
    host_country = serializers.CharField(max_length=100)
    address = serializers.CharField()
    director_name = serializers.CharField(max_length=255)
    director_email = serializers.EmailField()
    director_bio = serializers.CharField(allow_null=True, required=False, allow_blank=True)
    contact_person_name = serializers.CharField(max_length=255)
    contact_person_email = serializers.EmailField(allow_null=True, required=False)
    phone_number = serializers.CharField(max_length=50)
    establishment_year = serializers.IntegerField(allow_null=True, required=False, min_value=1)
    mission_statement = serializers.CharField(allow_null=True, required=False, allow_blank=True)
    overview_text = serializers.CharField(allow_null=True, required=False, allow_blank=True)
    specialization_areas = serializers.CharField(allow_null=True, required=False, allow_blank=True)


class RTCProfileBulkImportSerializer(serializers.Serializer):
    rtc_profiles = RTCProfileImportItemSerializer(many=True)

class RTCResourceSerializer(serializers.ModelSerializer):
    preview_url = serializers.SerializerMethodField()

    class Meta:
        model = RTCResource
        fields = '__all__'
        read_only_fields = ['rtc']

    def get_preview_url(self, obj):
        if not obj.file:
            return None
        request = self.context.get('request')
        if not request:
            return None
        return request.build_absolute_uri(
            f'/api/v1/dashboard/rtc-resources/{obj.pk}/preview/'
        )

    def to_representation(self, instance):
        data = super().to_representation(instance)
        if instance.file:
            data['file'] = _absolute_file_field_url(instance.file)
        return data

class RTCEventFileSerializer(serializers.ModelSerializer):
    class Meta:
        model = RTCEventFile
        fields = ['id', 'file', 'uploaded_at']

class RTCEventSerializer(serializers.ModelSerializer):
    event_files = RTCEventFileSerializer(many=True, read_only=True)

    class Meta:
        model = RTCEvent
        fields = '__all__'
        read_only_fields = ['rtc']


class RTCProjectSerializer(serializers.ModelSerializer):
    class Meta:
        model = RTCProject
        fields = '__all__'
        read_only_fields = ['rtc']

class GalleryImageSerializer(serializers.ModelSerializer):
    class Meta:
        model = GalleryImage
        fields = '__all__'
        read_only_fields = ['rtc']


class NewsImageSerializer(serializers.ModelSerializer):
    image = serializers.SerializerMethodField()

    class Meta:
        model = NewsImage
        fields = ['id', 'image', 'order']

    def get_image(self, obj):
        return _absolute_file_field_url(obj.image) if obj.image else None


def serialize_news_video(news) -> Optional[dict]:
    """Video block shared by every news API, or None when the article has no video."""
    video = getattr(news, 'video', None)
    if video is None or not video.file:
        return None
    return {
        'url': _absolute_file_field_url(video.file),
        'poster': _absolute_file_field_url(video.poster),
        'content_type': video.content_type or 'video/mp4',
        'name': video.original_name,
        'size': video.size,
        'use_as_cover': video.use_as_cover,
    }


class NewsSerializer(serializers.ModelSerializer):
    video = serializers.SerializerMethodField()
    extra_images = NewsImageSerializer(many=True, read_only=True)
    rtc_name = serializers.CharField(source='rtc.name', read_only=True, allow_null=True)
    sections = serializers.SerializerMethodField()

    class Meta:
        model = News
        fields = [
            'id',
            'rtc',
            'rtc_name',
            'title',
            'slug',
            'summary',
            'content',
            'image',
            'video',
            'extra_images',
            'sections',
            'order',
            'news_date',
            'status',
            'created_at',
            'updated_at',
        ]
        read_only_fields = ['rtc']

    def get_video(self, obj):
        return serialize_news_video(obj)

    def get_sections(self, obj):
        return serialize_news_sections_ordered(obj)

    def to_representation(self, instance):
        data = super().to_representation(instance)
        if data.get('content'):
            data['content'] = rewrite_html_media_urls(data['content'], absolute=True)
        if instance.image:
            data['image'] = _absolute_file_field_url(instance.image)
        return data


class RTCProfileListSerializer(serializers.ModelSerializer):
    owner_username = serializers.CharField(source='owner.username', read_only=True)
    
    class Meta:
        model = RTCProfile
        # Only essential fields for the list view
        fields = [
            'id', 'name', 'slug', 'host_country', 'logo',
            'specialization_areas', 'mission_statement', 'overview_text', 'coordinates',
            'order', 'owner_username',
        ]

class RTCProfileDetailSerializer(serializers.ModelSerializer):
    resources = RTCResourceSerializer(many=True, read_only=True)
    events = RTCEventSerializer(many=True, read_only=True)
    projects = RTCProjectSerializer(many=True, read_only=True)
    gallery = GalleryImageSerializer(many=True, read_only=True)
    owner_username = serializers.CharField(source='owner.username', read_only=True)

    class Meta:
        model = RTCProfile
        fields = '__all__'
class NewsIntegrationSerializer(serializers.ModelSerializer):
    video = serializers.SerializerMethodField()
    extra_images = NewsImageSerializer(many=True, read_only=True)
    sections = serializers.SerializerMethodField()

    class Meta:
        model = News
        fields = [
            'id',
            'title',
            'slug',
            'summary',
            'content',
            'image',
            'video',
            'extra_images',
            'sections',
            'order',
            'news_date',
            'created_at',
            'updated_at',
        ]

    def get_video(self, obj):
        return serialize_news_video(obj)

    def get_sections(self, obj):
        return serialize_news_sections_ordered(obj)
