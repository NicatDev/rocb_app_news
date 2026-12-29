from django.shortcuts import get_object_or_404
from rest_framework import serializers
from rest_framework.authentication import SessionAuthentication
from rest_framework.permissions import BasePermission
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.authentication import JWTAuthentication

from . import services
from .models import VideoUpload


class CanUploadVideo(BasePermission):
    def has_permission(self, request, view):
        return services.can_upload(request.user)


class StartUploadSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=1000)
    size = serializers.IntegerField()
    fingerprint = serializers.CharField(max_length=400)


def _describe(upload):
    return {
        'id': str(upload.pk),
        'name': upload.original_name,
        'size': upload.size,
        'offset': upload.offset,
        'status': upload.status,
        'limited_support': upload.limited_support,
    }


class UploadAPIView(APIView):
    """JWT for the app's admin page, session + CSRF for the Django admin."""

    authentication_classes = [JWTAuthentication, SessionAuthentication]
    permission_classes = [CanUploadVideo]

    def get_upload(self, pk):
        return get_object_or_404(VideoUpload, pk=pk, user=self.request.user)

    def handle_exception(self, exc):
        if isinstance(exc, services.UploadError):
            return Response(
                {'detail': exc.message, 'code': exc.code, **exc.extra}, status=exc.status
            )
        return super().handle_exception(exc)


class VideoUploadListView(UploadAPIView):
    def post(self, request):
        data = StartUploadSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        return Response(_describe(services.start_upload(request.user, **data.validated_data)))


class VideoUploadDetailView(UploadAPIView):
    def get(self, request, pk):
        return Response(_describe(self.get_upload(pk)))

    def put(self, request, pk):
        """Raw bytes of one chunk; ?offset= says where they belong."""
        upload = self.get_upload(pk)
        try:
            offset = int(request.query_params['offset'])
            length = int(request.META.get('CONTENT_LENGTH') or 0)
        except (KeyError, ValueError):
            raise services.UploadError('Invalid chunk.', code='chunk')
        # The underlying request is read as a stream, so a chunk is never held in memory whole.
        return Response({'offset': services.write_chunk(upload, offset, length, request._request)})

    def delete(self, request, pk):
        services.discard_upload(self.get_upload(pk))
        return Response(status=204)


class VideoUploadCompleteView(UploadAPIView):
    def post(self, request, pk):
        return Response(_describe(services.finish_upload(self.get_upload(pk))))
