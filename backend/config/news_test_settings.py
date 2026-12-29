"""python manage.py test news_media --settings=config.news_test_settings"""
from .auth_test_settings import *  # noqa: F403,F401

# Dashboard and feed migrations in the repository are behind their models, so tables come from the models.
MIGRATION_MODULES = {app: None for app in ('account', 'dashboard', 'feed', 'news_media')}
