import ipaddress
import logging
import math
import secrets
from datetime import timedelta
from urllib.parse import urlencode

from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.hashers import make_password
from django.contrib.auth.password_validation import validate_password
from django.contrib.auth.tokens import default_token_generator
from django.core.exceptions import ValidationError
from django.core.mail import send_mail
from django.db import IntegrityError, OperationalError, transaction
from django.db.models import F
from django.utils import timezone
from django.utils.crypto import constant_time_compare, salted_hmac
from django.utils.encoding import force_bytes
from django.utils.http import urlsafe_base64_decode, urlsafe_base64_encode
from rest_framework import serializers
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import AuthLimit, RegistrationChallenge

User = get_user_model()
logger = logging.getLogger(__name__)
CODE_MINUTES = 10
MAX_ATTEMPTS = 5


class AuthFlowError(Exception):
    def __init__(self, code, status=400, retry=0):
        self.code = code
        self.status = status
        self.retry = retry


def digest(value):
    return salted_hmac('rtc.email-auth', value, algorithm='sha256').hexdigest()


def request_ip(request):
    remote = request.META.get('REMOTE_ADDR') or 'unknown'
    forwarded = request.META.get('HTTP_X_FORWARDED_FOR', '')
    if not forwarded or len(forwarded) > 1024:
        return remote
    try:
        trusted = settings.AUTH_TRUSTED_PROXIES
        networks = [ipaddress.ip_network(value) for value in trusted if value != 'unix']
        address = None if remote == 'unknown' and 'unix' in trusted else ipaddress.ip_address(remote)
        for value in reversed(forwarded.split(',')):
            if address is not None and not any(address in network for network in networks):
                break
            address = ipaddress.ip_address(value.strip())
        return str(address)
    except ValueError:
        return remote


def limit(scope, identity, maximum, window=3600):
    now = timezone.now()
    bucket = int(now.timestamp()) // window
    expires = now + timedelta(seconds=window - now.timestamp() % window)
    key = digest(f'limit:{scope}:{identity}:{bucket}')
    AuthLimit.objects.get_or_create(key=key, defaults={'expires_at': expires})
    if not AuthLimit.objects.filter(pk=key, count__lt=maximum).update(count=F('count') + 1):
        raise AuthFlowError('rate_limited', 429, max(1, math.ceil((expires - now).total_seconds())))


def reserve_registration_mail(email):
    now = timezone.now()
    key = digest(f'cooldown:{email}')
    AuthLimit.objects.get_or_create(key=key, defaults={'expires_at': now})
    updated = AuthLimit.objects.filter(pk=key, expires_at__lte=now).update(
        expires_at=now + timedelta(seconds=60),
    )
    if not updated:
        wait = AuthLimit.objects.get(pk=key).expires_at - now
        raise AuthFlowError('rate_limited', 429, max(1, math.ceil(wait.total_seconds())))
    limit('registration-mail', email, 5)


def mail(recipient, subject, body):
    try:
        if send_mail(subject, body, settings.DEFAULT_FROM_EMAIL, [recipient]) == 1:
            return
    except Exception as exc:
        logger.warning('Account email delivery failed (%s)', type(exc).__name__)
    raise AuthFlowError('email_unavailable', 503)


def mail_language(request):
    value = request.META.get('HTTP_ACCEPT_LANGUAGE', '').split(',')[0].split('-')[0].lower()
    return value if value in ('ru', 'az') else 'en'


class RegistrationInput(serializers.Serializer):
    username = serializers.CharField(max_length=150, validators=User._meta.get_field('username').validators)
    email = serializers.EmailField(max_length=254)
    password = serializers.CharField(max_length=128, trim_whitespace=False, write_only=True)
    first_name = serializers.CharField(max_length=150)
    last_name = serializers.CharField(max_length=150)
    company = serializers.CharField(max_length=255, allow_blank=True, required=False)
    phone_number = serializers.CharField(max_length=20, allow_blank=True, required=False)
    field = serializers.CharField(max_length=255, allow_blank=True, required=False)

    def validate(self, attrs):
        attrs['email'] = attrs['email'].lower()
        attrs['username'] = User.normalize_username(attrs['username'])
        if len(attrs['username']) > 150:
            raise serializers.ValidationError({'username': 'Choose a shorter username.'})
        if User.objects.filter(username__iexact=attrs['username']).exists():
            raise serializers.ValidationError({'username': 'This username is already in use.'})
        if User.objects.filter(email__iexact=attrs['email']).exists():
            raise serializers.ValidationError({'email': 'This email is already in use.'})
        candidate = User(**{key: value for key, value in attrs.items() if key != 'password'})
        try:
            validate_password(attrs['password'], candidate)
        except ValidationError as exc:
            raise serializers.ValidationError({'password': exc.messages}) from exc
        return attrs


class ChallengeInput(serializers.Serializer):
    challenge = serializers.UUIDField()


class VerificationInput(ChallengeInput):
    code = serializers.RegexField(r'^[0-9]{6}\Z', max_length=6)


class ResetRequestInput(serializers.Serializer):
    email = serializers.EmailField(max_length=254)


class ResetConfirmInput(serializers.Serializer):
    uid = serializers.CharField(max_length=128)
    token = serializers.CharField(max_length=128)
    password = serializers.CharField(max_length=128, trim_whitespace=False, write_only=True)
    confirm_password = serializers.CharField(max_length=128, trim_whitespace=False, write_only=True)

    def validate(self, attrs):
        if attrs['password'] != attrs['confirm_password']:
            raise serializers.ValidationError({'confirm_password': 'Passwords do not match.'})
        return attrs


class PublicEmailView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response['Cache-Control'] = 'no-store, private'
        return response

    def post(self, request):
        try:
            limit(self.scope, request_ip(request), self.maximum)
            form = self.input_class(data=request.data)
            form.is_valid(raise_exception=True)
            return self.process(request, form.validated_data)
        except AuthFlowError as exc:
            headers = {'Retry-After': str(exc.retry)} if exc.retry else {}
            return Response({'code': exc.code, 'retry_after': exc.retry}, status=exc.status, headers=headers)
        except OperationalError:
            logger.warning('Account database temporarily unavailable')
            return Response({'code': 'service_busy'}, status=503)


def issue_code(challenge, language):
    now = timezone.now()
    for _ in range(8):
        code = f'{secrets.randbelow(1_000_000):06d}'
        code_digest = digest(f'{challenge.pk}:{code}')
        if code_digest != challenge.code_digest:
            break
    else:
        raise AuthFlowError('email_unavailable', 503)
    challenge.code_digest = code_digest
    challenge.resend_at = now + timedelta(seconds=60)
    challenge.code_expires_at = min(now + timedelta(minutes=CODE_MINUTES), challenge.expires_at)
    challenge.save()
    subject, body = {
        'en': ('Verify your RTC account', f'Your verification code is {code}. It expires in 10 minutes. Ignore this email if you did not request it.'),
        'ru': ('Подтвердите аккаунт RTC', f'Ваш код подтверждения: {code}. Он действителен 10 минут. Если вы не запрашивали код, проигнорируйте письмо.'),
        'az': ('RTC hesabınızı təsdiqləyin', f'Təsdiq kodunuz: {code}. Kod 10 dəqiqə etibarlıdır. Bu sorğunu siz etməmisinizsə, məktubu nəzərə almayın.'),
    }[language]
    mail(challenge.email, subject, body)


def challenge_response(challenge):
    now = timezone.now()
    return Response({
        'challenge': str(challenge.pk),
        'email': challenge.email,
        'expires_in': max(0, math.ceil((challenge.code_expires_at - now).total_seconds())),
        'retry_after': max(0, math.ceil((challenge.resend_at - now).total_seconds())),
    }, status=202)


def lock_challenge(pk):
    # A write before the read also serializes the transaction on SQLite.
    RegistrationChallenge.objects.filter(pk=pk).update(attempts=F('attempts'))
    challenge = RegistrationChallenge.objects.filter(pk=pk, expires_at__gt=timezone.now()).first()
    if not challenge:
        raise AuthFlowError('challenge_expired', 410)
    return challenge


class StartRegistration(PublicEmailView):
    scope = 'register'
    maximum = 30
    input_class = RegistrationInput

    @transaction.atomic
    def process(self, request, data):
        email = data.pop('email')
        reserve_registration_mail(email)
        data['password'] = make_password(data['password'])
        challenge = RegistrationChallenge(
            email=email, details=data, expires_at=timezone.now() + timedelta(hours=24),
        )
        issue_code(challenge, mail_language(request))
        return challenge_response(challenge)


class ResendRegistration(PublicEmailView):
    scope = 'resend'
    maximum = 30
    input_class = ChallengeInput

    @transaction.atomic
    def process(self, request, data):
        challenge = lock_challenge(data['challenge'])
        if challenge.completed:
            return Response({'verified': True})
        wait = math.ceil((challenge.resend_at - timezone.now()).total_seconds())
        if wait > 0:
            raise AuthFlowError('rate_limited', 429, wait)
        reserve_registration_mail(challenge.email)
        if challenge.attempts >= MAX_ATTEMPTS:
            challenge.attempts = 0
        issue_code(challenge, mail_language(request))
        return challenge_response(challenge)


def lock_identity(identity):
    key = digest(f'identity:{identity}')
    expires = timezone.now() + timedelta(hours=24)
    AuthLimit.objects.get_or_create(key=key, defaults={'expires_at': expires})
    AuthLimit.objects.filter(pk=key).update(expires_at=expires)


class VerifyRegistration(PublicEmailView):
    scope = 'verify'
    maximum = 40
    input_class = VerificationInput

    def process(self, request, data):
        try:
            return self.verify(data)
        except IntegrityError:
            raise AuthFlowError('account_conflict', 409)

    @transaction.atomic
    def verify(self, data):
        challenge = lock_challenge(data['challenge'])
        if challenge.completed:
            return Response({'verified': True})
        now = timezone.now()
        if challenge.attempts >= MAX_ATTEMPTS:
            wait = max(0, math.ceil((challenge.resend_at - now).total_seconds()))
            return Response({'code': 'too_many_codes', 'retry_after': wait}, status=429,
                            headers={'Retry-After': str(wait)} if wait else {})
        if challenge.code_expires_at <= now:
            raise AuthFlowError('code_expired')
        if not constant_time_compare(challenge.code_digest, digest(f'{challenge.pk}:{data["code"]}')):
            challenge.attempts += 1
            if challenge.attempts == MAX_ATTEMPTS:
                challenge.resend_at = now + timedelta(minutes=15)
                challenge.save(update_fields=['attempts', 'resend_at'])
                return Response({'code': 'too_many_codes', 'retry_after': 900}, status=429,
                                headers={'Retry-After': '900'})
            challenge.save(update_fields=['attempts'])
            return Response({'code': 'incorrect_code'}, status=400)
        username = challenge.details['username']
        for identity in sorted((f'username:{username.casefold()}', f'email:{challenge.email}')):
            lock_identity(identity)
        if (User.objects.filter(username__iexact=username).exists()
                or User.objects.filter(email__iexact=challenge.email).exists()):
            raise AuthFlowError('account_conflict', 409)
        User.objects.create(email=challenge.email, **challenge.details)
        challenge.details = {}
        challenge.code_digest = ''
        challenge.completed = True
        challenge.save(update_fields=['details', 'code_digest', 'completed'])
        return Response({'verified': True})


class RequestReset(PublicEmailView):
    scope = 'reset-request'
    maximum = 20
    input_class = ResetRequestInput

    def process(self, request, data):
        email = data['email'].lower()
        try:
            limit('reset-email', email, 3)
            users = list(User.objects.filter(email__iexact=email)[:2])
            if len(users) == 1 and users[0].is_active and users[0].has_usable_password():
                user = users[0]
                fragment = urlencode({
                    'uid': urlsafe_base64_encode(force_bytes(user.pk)),
                    'token': default_token_generator.make_token(user),
                })
                link = f"{settings.RTC_PUBLIC_APP_BASE_URL.rstrip('/')}/reset-password#{fragment}"
                subject, body = {
                    'en': ('Reset your RTC password', 'Open this link to choose a new password. It expires in 30 minutes.'),
                    'ru': ('Сброс пароля RTC', 'Откройте ссылку, чтобы задать новый пароль. Она действительна 30 минут.'),
                    'az': ('RTC şifrənizi yeniləyin', 'Yeni şifrə seçmək üçün keçidi açın. Keçid 30 dəqiqə etibarlıdır.'),
                }[mail_language(request)]
                mail(user.email, subject, f'{body}\n\n{link}')
        except AuthFlowError:
            # Keep the public result identical for delivery failure and unknown addresses.
            pass
        return Response({'accepted': True}, status=202)


class ConfirmReset(PublicEmailView):
    scope = 'reset-confirm'
    maximum = 30
    input_class = ResetConfirmInput

    @transaction.atomic
    def process(self, request, data):
        try:
            pk = int(urlsafe_base64_decode(data['uid']).decode())
            if not 0 < pk <= 2**63 - 1:
                raise ValueError
        except (UnicodeError, ValueError, OverflowError):
            raise AuthFlowError('invalid_reset')
        User.objects.filter(pk=pk).update(password=F('password'))
        user = User.objects.filter(pk=pk, is_active=True).first()
        if not user or not default_token_generator.check_token(user, data['token']):
            raise AuthFlowError('invalid_reset')
        try:
            validate_password(data['password'], user)
        except ValidationError as exc:
            raise serializers.ValidationError({'password': exc.messages}) from exc
        user.set_password(data['password'])
        user.save(update_fields=['password'])
        return Response({'updated': True})
