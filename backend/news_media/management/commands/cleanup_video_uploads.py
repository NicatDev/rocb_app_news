from django.core.management.base import BaseCommand

from news_media.services import purge_stale_uploads


class Command(BaseCommand):
    help = 'Delete video uploads that were started but never finished or saved.'

    def add_arguments(self, parser):
        parser.add_argument('--hours', type=int, default=None, help='Age in hours (default: settings).')

    def handle(self, *args, **options):
        self.stdout.write(f'Removed {purge_stale_uploads(options["hours"])} upload(s).')
