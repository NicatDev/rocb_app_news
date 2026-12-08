from django.core.management.base import BaseCommand
from django.utils import timezone

from account.models import AuthLimit, RegistrationChallenge


class Command(BaseCommand):
    help = 'Remove expired registration drafts and account rate limit records.'

    def handle(self, *args, **options):
        now = timezone.now()
        challenges, _ = RegistrationChallenge.objects.filter(expires_at__lte=now).delete()
        limits, _ = AuthLimit.objects.filter(expires_at__lte=now).delete()
        self.stdout.write(f'Removed {challenges} registration drafts and {limits} rate limit records.')
