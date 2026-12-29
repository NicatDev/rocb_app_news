"""Delete video and picture files from disk once nothing refers to them."""
from django.db import transaction
from django.db.models.signals import post_delete, post_save, pre_save
from django.dispatch import receiver

from .models import NewsVideo

_FILE_FIELDS = ('file', 'poster')


def _delete_later(storage, name):
    transaction.on_commit(lambda: storage.delete(name))


@receiver(pre_save, sender=NewsVideo)
def remember_old_files(sender, instance, **kwargs):
    instance._old_files = {}
    if instance.pk:
        instance._old_files = NewsVideo.objects.filter(pk=instance.pk).values(*_FILE_FIELDS).first() or {}


@receiver(post_save, sender=NewsVideo)
def delete_replaced_files(sender, instance, **kwargs):
    for field, old_name in getattr(instance, '_old_files', {}).items():
        current = getattr(instance, field)
        if old_name and old_name != current.name:
            _delete_later(current.storage, old_name)


@receiver(post_delete, sender=NewsVideo)
def delete_files(sender, instance, **kwargs):
    for field in _FILE_FIELDS:
        current = getattr(instance, field)
        if current:
            _delete_later(current.storage, current.name)
