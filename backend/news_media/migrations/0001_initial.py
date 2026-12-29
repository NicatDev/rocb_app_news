import django.db.models.deletion
import uuid
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    initial = True

    dependencies = [
        # The oldest migration with the News table: every server has it, whatever came later.
        ('dashboard', '0005_news'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name='NewsVideo',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('file', models.FileField(max_length=255, upload_to='news_videos/', verbose_name='Video file')),
                ('poster', models.ImageField(blank=True, help_text='The still picture people see before pressing play. Taken from the video automatically; choose your own file to replace it.', null=True, upload_to='news_videos/posters/', verbose_name='Preview picture')),
                ('use_as_cover', models.BooleanField(default=False, help_text='On: people see the video with a play button instead of the cover image, in the news list and at the top of the article. Off: the video appears only inside the article, below the text.', verbose_name='Show this video as the news cover')),
                ('original_name', models.CharField(blank=True, max_length=255)),
                ('content_type', models.CharField(blank=True, max_length=50)),
                ('size', models.PositiveBigIntegerField(default=0)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('news', models.OneToOneField(on_delete=django.db.models.deletion.CASCADE, related_name='video', to='dashboard.news')),
            ],
            options={
                'verbose_name': 'News video',
                'verbose_name_plural': 'News videos',
            },
        ),
        migrations.CreateModel(
            name='VideoUpload',
            fields=[
                ('id', models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ('original_name', models.CharField(max_length=255)),
                ('fingerprint', models.CharField(max_length=400)),
                ('size', models.PositiveBigIntegerField()),
                ('offset', models.PositiveBigIntegerField(default=0)),
                ('status', models.CharField(choices=[('uploading', 'Uploading'), ('complete', 'Complete')], default='uploading', max_length=12)),
                ('content_type', models.CharField(blank=True, max_length=50)),
                ('file_name', models.CharField(blank=True, max_length=255)),
                ('limited_support', models.BooleanField(default=False)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('user', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='+', to=settings.AUTH_USER_MODEL)),
            ],
            options={
                'indexes': [models.Index(fields=['user', 'fingerprint'], name='news_media__user_id_b0d112_idx')],
            },
        ),
    ]
