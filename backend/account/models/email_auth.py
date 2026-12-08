import uuid

from django.db import models


class RegistrationChallenge(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    email = models.EmailField()
    details = models.JSONField(default=dict)
    code_digest = models.CharField(max_length=64)
    expires_at = models.DateTimeField(db_index=True)
    code_expires_at = models.DateTimeField()
    resend_at = models.DateTimeField()
    attempts = models.PositiveSmallIntegerField(default=0)
    completed = models.BooleanField(default=False)


class AuthLimit(models.Model):
    key = models.CharField(max_length=64, primary_key=True)
    count = models.PositiveIntegerField(default=0)
    expires_at = models.DateTimeField(db_index=True)
