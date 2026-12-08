from django.urls import path
from account.email_auth import ConfirmReset, RequestReset, ResendRegistration, StartRegistration, VerifyRegistration
from account.views.auth import CustomLoginView, CustomRefreshView, ProfileView, ChangePasswordView

urlpatterns = [
    path('auth/login/', CustomLoginView.as_view(), name='token_obtain_pair'),
    path('auth/login/refresh/', CustomRefreshView.as_view(), name='token_refresh'),
    path('auth/register/', StartRegistration.as_view(), name='auth_register'),
    path('auth/register/verify/', VerifyRegistration.as_view(), name='auth_register_verify'),
    path('auth/register/resend/', ResendRegistration.as_view(), name='auth_register_resend'),
    path('auth/password-reset/', RequestReset.as_view(), name='auth_password_reset'),
    path('auth/password-reset/confirm/', ConfirmReset.as_view(), name='auth_password_reset_confirm'),
    path('auth/profile/', ProfileView.as_view(), name='user_profile'),
    path('auth/change-password/', ChangePasswordView.as_view(), name='change_password'),
]
