import re
from datetime import timedelta
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from django.contrib.auth import get_user_model
from django.core import mail
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APITestCase

from account.models import RegistrationChallenge

User = get_user_model()
PASSWORD = 'River!9Clouds27'
NEW_PASSWORD = 'Sunrise!84Travel'


class EmailAuthTests(APITestCase):
    def post(self, name, **data):
        return self.client.post(reverse(name), data, format='json')

    def start(self):
        return self.post('auth_register', username='ayla', email='Ayla@example.com',
                         first_name='Ayla', last_name='Aliyeva', password=PASSWORD)

    def test_registration_requires_correct_code_and_is_idempotent(self):
        start = self.start()
        self.assertEqual(start.status_code, 202)
        self.assertFalse(User.objects.filter(username='ayla').exists())
        challenge = start.data['challenge']
        code = re.search(r'\b[0-9]{6}\b', mail.outbox[0].body)[0]
        wrong = '000000' if code != '000000' else '000001'
        self.assertEqual(self.post('auth_register_verify', challenge=challenge, code=wrong).data['code'], 'incorrect_code')
        self.assertEqual(self.post('auth_register_verify', challenge=challenge, code=code).status_code, 200)
        self.assertEqual(self.post('auth_register_verify', challenge=challenge, code=code).status_code, 200)
        self.assertEqual(User.objects.filter(email='ayla@example.com').count(), 1)
        self.assertEqual(self.post('token_obtain_pair', username='AYLA@example.com', password=PASSWORD).status_code, 200)
        self.assertEqual(self.post('token_obtain_pair', username='ayla', password=PASSWORD).status_code, 200)

    def test_resend_cooldown_and_expired_code(self):
        start = self.start()
        challenge = start.data['challenge']
        self.assertEqual(self.start().status_code, 429)
        self.assertEqual(self.post('auth_register_resend', challenge=challenge).status_code, 429)
        RegistrationChallenge.objects.filter(pk=challenge).update(code_expires_at=timezone.now() - timedelta(seconds=1))
        code = re.search(r'\b[0-9]{6}\b', mail.outbox[0].body)[0]
        self.assertEqual(self.post('auth_register_verify', challenge=challenge, code=code).data['code'], 'code_expired')
        self.assertFalse(User.objects.exists())

    def test_sending_failure_leaves_no_registration_draft(self):
        with patch('account.email_auth.send_mail', side_effect=OSError):
            self.assertEqual(self.start().status_code, 503)
        self.assertFalse(RegistrationChallenge.objects.exists())
        self.assertFalse(User.objects.exists())
        self.assertEqual(self.start().status_code, 202)

    def test_reset_link_is_one_time_and_revokes_old_tokens(self):
        user = User.objects.create_user(username='member', email='member@example.com', password=PASSWORD)
        tokens = self.post('token_obtain_pair', username=user.username, password=PASSWORD).data
        unknown = self.post('auth_password_reset', email='blank@example.com')
        known = self.post('auth_password_reset', email='MEMBER@example.com')
        self.assertEqual(known.data, unknown.data)
        self.assertEqual(len(mail.outbox), 1)
        fragment = urlsplit(mail.outbox[0].body.splitlines()[-1]).fragment
        link = {key: value[0] for key, value in parse_qs(fragment).items()}
        self.assertEqual(self.post('auth_password_reset_confirm', **link, password='123', confirm_password='123').status_code, 400)
        self.assertEqual(self.post('auth_password_reset_confirm', **link, password=NEW_PASSWORD, confirm_password=NEW_PASSWORD).status_code, 200)
        self.assertEqual(self.post('auth_password_reset_confirm', **link, password=NEW_PASSWORD, confirm_password=NEW_PASSWORD).data['code'], 'invalid_reset')
        self.assertEqual(self.post('token_refresh', refresh=tokens['refresh']).status_code, 401)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {tokens['access']}")
        self.assertEqual(self.client.get(reverse('user_profile')).status_code, 401)
        self.client.credentials()
        self.assertEqual(self.post('token_obtain_pair', username=user.username, password=PASSWORD).status_code, 401)
        self.assertEqual(self.post('token_obtain_pair', username=user.username, password=NEW_PASSWORD).status_code, 200)

    def test_shared_or_inactive_email_is_never_sent_a_reset_link(self):
        User.objects.create_user(username='first', email='shared@example.com', password=PASSWORD)
        User.objects.create_user(username='second', email='SHARED@example.com', password=PASSWORD)
        User.objects.create_user(username='inactive', email='inactive@example.com', password=PASSWORD, is_active=False)
        self.assertEqual(self.post('auth_password_reset', email='shared@example.com').status_code, 202)
        self.assertEqual(self.post('auth_password_reset', email='inactive@example.com').status_code, 202)
        self.assertEqual(len(mail.outbox), 0)
