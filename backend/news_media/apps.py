from django.apps import AppConfig


class NewsMediaConfig(AppConfig):
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'news_media'
    verbose_name = 'News video'

    def ready(self):
        from . import signals  # noqa: F401
