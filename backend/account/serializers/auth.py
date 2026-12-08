from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers
from rest_framework.exceptions import AuthenticationFailed
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer, TokenRefreshSerializer
from rest_framework_simplejwt.settings import api_settings
from rest_framework_simplejwt.utils import get_md5_hash_password
from django.utils.crypto import constant_time_compare

from dashboard.models import RTCProfile

User = get_user_model()

class CustomTokenObtainPairSerializer(TokenObtainPairSerializer):
    def validate(self, attrs):
        identifier = attrs[self.username_field]
        if '@' in identifier and not User.objects.filter(username=identifier).exists():
            matches = list(User.objects.filter(email__iexact=identifier).values_list('username', flat=True)[:2])
            if len(matches) == 1:
                attrs[self.username_field] = matches[0]
        return super().validate(attrs)

    @classmethod
    def get_token(cls, user):
        token = super().get_token(user)

        # Add custom claims
        token['username'] = user.username
        token['email'] = user.email
        token['is_rtc_owner'] = RTCProfile.objects.filter(owner=user).exists()
        
        return token


class PasswordAwareRefreshSerializer(TokenRefreshSerializer):
    def validate(self, attrs):
        token = self.token_class(attrs['refresh'])
        user = User.objects.filter(**{api_settings.USER_ID_FIELD: token.get(api_settings.USER_ID_CLAIM)}).first()
        fingerprint = token.get(api_settings.REVOKE_TOKEN_CLAIM, '')
        if not user or not user.is_active or not constant_time_compare(fingerprint, get_md5_hash_password(user.password)):
            raise AuthenticationFailed('Please sign in again.', code='session_expired')
        return super().validate(attrs)


class UserRTCSerializer(serializers.ModelSerializer):
    class Meta:
        model = RTCProfile
        fields = ('id', 'name')


class ProfileSerializer(serializers.ModelSerializer):
    my_rtcs = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = (
            'id', 'username', 'email', 'first_name', 'last_name',
            'avatar', 'company', 'phone_number', 'field',
            'date_joined', 'my_rtcs'
        )
        read_only_fields = ('id', 'username', 'date_joined', 'my_rtcs')

    def get_my_rtcs(self, obj):
        from django.db.models import Q
        rtcs = RTCProfile.objects.filter(
            Q(owner=obj) | Q(members=obj)
        ).distinct().order_by('order', 'name').only('id', 'name')
        return UserRTCSerializer(rtcs, many=True).data


class ChangePasswordSerializer(serializers.Serializer):
    old_password = serializers.CharField(write_only=True, trim_whitespace=False)
    new_password = serializers.CharField(write_only=True, trim_whitespace=False)
    confirm_password = serializers.CharField(write_only=True, trim_whitespace=False)

    def validate_old_password(self, value):
        user = self.context['request'].user
        if not user.check_password(value):
            raise serializers.ValidationError('Current password is incorrect.')
        return value

    def validate(self, attrs):
        if attrs['new_password'] != attrs['confirm_password']:
            raise serializers.ValidationError(
                {'confirm_password': 'New passwords do not match.'}
            )
        if attrs['old_password'] == attrs['new_password']:
            raise serializers.ValidationError(
                {'new_password': 'New password must be different from the current password.'}
            )
        user = self.context['request'].user
        try:
            validate_password(attrs['new_password'], user)
        except DjangoValidationError as exc:
            raise serializers.ValidationError({'new_password': list(exc.messages)}) from exc
        return attrs

    def save(self, **kwargs):
        user = self.context['request'].user
        user.set_password(self.validated_data['new_password'])
        user.save(update_fields=['password'])
        return user
