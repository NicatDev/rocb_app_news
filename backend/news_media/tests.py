import shutil
import struct
import tempfile
from datetime import timedelta
from io import BytesIO, StringIO
from pathlib import Path

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.test import TransactionTestCase, override_settings
from django.urls import reverse
from django.utils import timezone
from PIL import Image
from rest_framework.test import APIClient

from dashboard.models import News, RTCProfile

from .models import NewsVideo, VideoUpload


def box(kind, payload=b''):
    return struct.pack('>I4s', len(payload) + 8, kind) + payload


def mp4(codec=b'avc1', filler=5000):
    return (
        box(b'ftyp', b'isom\0\0\2\0isomiso2')
        + box(b'mdat', b'\1' * filler)
        + box(b'moov', b'hdlr' + b'vide' + codec)
    )


def png(name='poster.png'):
    buffer = BytesIO()
    Image.new('RGB', (4, 4), 'red').save(buffer, 'PNG')
    return SimpleUploadedFile(name, buffer.getvalue(), 'image/png')


class VideoTestCase(TransactionTestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.root, ignore_errors=True)
        overrides = override_settings(
            MEDIA_ROOT=self.root / 'media', NEWS_VIDEO_TMP_DIR=self.root / 'tmp',
            NEWS_VIDEO_MIN_FREE_BYTES=0, STATIC_URL='/static/',
        )
        overrides.enable()
        self.addCleanup(overrides.disable)

        users = get_user_model().objects
        self.owner = users.create_user('owner', password='x')
        self.stranger = users.create_user('stranger', password='x')
        self.staff = users.create_superuser('boss', 'boss@example.com', 'x')
        self.rtc = RTCProfile.objects.create(
            name='RTC', owner=self.owner, host_country='AZ', address='a', director_name='d',
            director_email='d@example.com', contact_person_name='c', phone_number='1',
            establishment_year=2000, mission_statement='m', overview_text='o',
            specialization_areas='s', status='PUBLIC',
        )
        self.api = self.client_for(self.owner)
        self.url = reverse('video-upload-start')

    def client_for(self, user):
        client = APIClient()
        client.force_authenticate(user)
        return client

    def start(self, data, name='clip.mp4', client=None, fingerprint='f1'):
        return (client or self.api).post(
            self.url, {'name': name, 'size': len(data), 'fingerprint': fingerprint}, format='json')

    def put(self, upload_id, offset, chunk):
        return self.api.put(
            f'{self.url}{upload_id}/?offset={offset}', chunk, content_type='application/octet-stream')

    def upload(self, data=None, name='clip.mp4', fingerprint='f1'):
        data = data or mp4()
        upload_id = self.start(data, name, fingerprint=fingerprint).data['id']
        for offset in range(0, len(data), 2000):
            self.assertEqual(self.put(upload_id, offset, data[offset:offset + 2000]).status_code, 200)
        return self.api.post(f'{self.url}{upload_id}/complete/')

    def create_news(self, **extra):
        return self.api.post(reverse('admin-news-list'), {
            'title': 'Hello', 'content': '<p>x</p>', 'status': 'PUBLIC', **extra}, format='multipart')

    def media_files(self):
        return sorted(p.name for p in (self.root / 'media').rglob('*') if p.is_file())


class UploadApiTests(VideoTestCase):
    def test_file_is_assembled_unchanged(self):
        data = mp4()
        response = self.upload(data)
        self.assertEqual(response.data['status'], 'complete')
        upload = VideoUpload.objects.get()
        self.assertEqual((self.root / 'media' / upload.file_name).read_bytes(), data)
        self.assertEqual(list((self.root / 'tmp').iterdir()), [])

    def test_same_file_continues_where_it_stopped(self):
        data = mp4()
        first = self.start(data).data
        self.put(first['id'], 0, data[:2000])
        again = self.start(data).data
        self.assertEqual((again['id'], again['offset']), (first['id'], 2000))

    def test_repeated_chunk_reports_real_offset(self):
        data = mp4()
        upload_id = self.start(data).data['id']
        self.put(upload_id, 0, data[:2000])
        response = self.put(upload_id, 0, data[:2000])
        self.assertEqual((response.status_code, response.data['offset']), (409, 2000))

    def test_chunk_cannot_exceed_declared_size(self):
        upload_id = self.start(b'x' * 10).data['id']
        self.assertEqual(self.put(upload_id, 0, b'x' * 11).status_code, 400)

    def test_complete_is_repeatable_and_needs_all_bytes(self):
        data = mp4()
        upload_id = self.start(data).data['id']
        self.put(upload_id, 0, data[:2000])
        self.assertEqual(self.api.post(f'{self.url}{upload_id}/complete/').status_code, 409)
        self.put(upload_id, 2000, data[2000:])
        for _ in range(2):
            self.assertEqual(self.api.post(f'{self.url}{upload_id}/complete/').status_code, 200)

    def test_rejects_wrong_files(self):
        self.assertEqual(self.start(b'x', 'virus.exe').status_code, 400)
        self.assertEqual(self.upload(b'<html>not a video</html>').data['code'], 'not_video')
        self.assertEqual(self.upload(mp4()[:3000], fingerprint='cut').data['code'], 'not_video')
        self.assertEqual(VideoUpload.objects.count(), 0)

    @override_settings(NEWS_VIDEO_MAX_BYTES=100)
    def test_size_limit(self):
        self.assertEqual(self.start(b'x' * 101).status_code, 413)

    def test_hevc_is_flagged(self):
        self.assertFalse(self.upload().data['limited_support'])
        self.assertTrue(self.upload(mp4(b'hvc1'), fingerprint='f2').data['limited_support'])

    def test_access(self):
        data = mp4()
        upload_id = self.start(data).data['id']
        self.assertEqual(self.start(data, client=self.client_for(self.stranger)).status_code, 403)
        self.assertEqual(self.start(data, client=APIClient()).status_code, 401)
        self.assertEqual(
            self.client_for(self.staff).get(f'{self.url}{upload_id}/').status_code, 404)

    def test_session_login_needs_csrf_token(self):
        client = APIClient(enforce_csrf_checks=True)
        client.force_login(self.staff)
        self.assertEqual(self.start(mp4(), client=client).status_code, 403)

    def test_cleanup_removes_only_abandoned_uploads(self):
        self.upload()
        self.create_news(video_upload=VideoUpload.objects.get().pk)
        self.upload(fingerprint='abandoned')
        self.start(mp4(), fingerprint='partial')
        VideoUpload.objects.update(updated_at=timezone.now() - timedelta(days=5))
        call_command('cleanup_video_uploads', stdout=StringIO())
        self.assertEqual(VideoUpload.objects.count(), 0)
        self.assertEqual(self.media_files(), [Path(NewsVideo.objects.get().file.name).name])


class NewsApiTests(VideoTestCase):
    def public(self, slug='hello'):
        return self.client.get(f'/api/v1/public/main-site/news/{slug}/').json()

    def test_video_reaches_every_public_api(self):
        response = self.create_news(
            video_upload=self.upload().data['id'], video_use_as_cover='true', video_poster=png())
        self.assertEqual(response.status_code, 201, response.data)
        self.assertTrue(response.data['video']['use_as_cover'])
        self.assertEqual(VideoUpload.objects.count(), 0)
        rows = [self.public()]
        for path in (
            'public/news/', 'public/main-site/news/', 'public/main-site/integration/news/all/',
            'public/main-site/integration/news/from-region/', 'dashboard/news/', 'dashboard/integration-news/',
        ):
            rows.append(self.client.get(f'/api/v1/{path}').json()['results'][0])
        for row in rows:
            self.assertTrue(row['video']['url'].startswith('https://app.rocbeurope.org/media/news_videos/'))
            self.assertTrue(row['video']['poster'].startswith('https://'))
            self.assertEqual(row['video']['content_type'], 'video/mp4')

    def test_news_without_video(self):
        self.assertEqual(self.create_news().status_code, 201)
        self.assertIsNone(self.public()['video'])

    def test_edit_switch_replace_and_remove(self):
        news_id = self.create_news(video_upload=self.upload().data['id'], video_poster=png()).data['id']
        url = reverse('admin-news-detail', args=[news_id])
        edit = lambda **data: self.api.patch(url, data, format='multipart')

        self.assertFalse(self.public()['video']['use_as_cover'])
        self.assertTrue(edit(video_use_as_cover='true').data['video']['use_as_cover'])
        self.assertTrue(edit(title='New').data['video']['use_as_cover'])

        # A new picture alone replaces the old one and leaves the video as it is.
        before = self.public()['video']
        after = edit(video_poster=png('own.png')).data['video']
        self.assertIn('own', after['poster'])
        self.assertEqual((after['url'], after['use_as_cover']), (before['url'], True))
        self.assertEqual(len(self.media_files()), 2)

        old_url = self.public()['video']['url']
        new = edit(video_upload=self.upload(fingerprint='f2').data['id']).data['video']
        self.assertNotEqual(new['url'], old_url)
        self.assertIsNone(new['poster'])
        self.assertTrue(new['use_as_cover'])
        self.assertEqual(len(self.media_files()), 1)

        self.assertIsNone(edit(video_remove='true').data['video'])
        self.assertEqual(self.media_files(), [])

    def test_deleting_news_deletes_files(self):
        news_id = self.create_news(video_upload=self.upload().data['id'], video_poster=png()).data['id']
        self.assertEqual(len(self.media_files()), 2)
        self.api.delete(reverse('admin-news-detail', args=[news_id]))
        self.assertEqual(self.media_files(), [])

    def test_someone_elses_upload_is_refused(self):
        upload_id = self.upload().data['id']
        VideoUpload.objects.update(user=self.staff)
        response = self.create_news(video_upload=upload_id)
        self.assertEqual(response.status_code, 400)
        self.assertEqual(News.objects.count(), 0)


class DjangoAdminTests(VideoTestCase):
    def setUp(self):
        super().setUp()
        self.api = self.client_for(self.staff)
        self.client.force_login(self.staff)

    def save(self, news=None, **video):
        video_id = NewsVideo.objects.filter(news=news).values_list('pk', flat=True).first() if news else None
        data = {
            'title': 'Admin', 'slug': 'admin', 'content': 'x', 'order': 1, 'status': 'PUBLIC',
            'video-TOTAL_FORMS': 1, 'video-INITIAL_FORMS': 1 if video_id else 0,
            'video-0-id': video_id or '', 'video-0-news': news.pk if news else '',
            'extra_images-TOTAL_FORMS': 0, 'extra_images-INITIAL_FORMS': 0,
            **{f'video-0-{key}': value for key, value in video.items()},
        }
        url = reverse('admin:dashboard_news_change', args=[news.pk]) if news else reverse('admin:dashboard_news_add')
        return self.client.post(url, data)

    def test_page_shows_uploader(self):
        self.assertContains(self.client.get(reverse('admin:dashboard_news_add')), 'data-news-video')

    def test_create_edit_replace_delete(self):
        response = self.save(video_upload=self.upload().data['id'], use_as_cover='on', poster=png())
        self.assertEqual(response.status_code, 302, getattr(response, 'context', None) and response.context['errors'])
        news = News.objects.get()
        self.assertTrue(news.video.use_as_cover and news.video.poster)
        self.assertEqual(VideoUpload.objects.count(), 0)
        self.assertContains(
            self.client.get(reverse('admin:dashboard_news_change', args=[news.pk])), news.video.file.url)

        self.assertEqual(self.save(news).status_code, 302)
        self.assertFalse(NewsVideo.objects.get().use_as_cover)

        self.assertEqual(
            self.save(news, video_upload=self.upload(fingerprint='f2').data['id']).status_code, 302)
        self.assertFalse(NewsVideo.objects.get().poster)
        self.assertEqual(len(self.media_files()), 1)

        self.assertEqual(self.save(news, DELETE='on').status_code, 302)
        self.assertEqual((NewsVideo.objects.count(), self.media_files()), (0, []))

    def test_news_without_video_can_be_saved(self):
        self.assertEqual(self.save().status_code, 302)
        self.assertEqual(NewsVideo.objects.count(), 0)

    def test_cover_checked_without_video_is_explained(self):
        self.assertContains(self.save(use_as_cover='on'), 'Please choose a video first.')
