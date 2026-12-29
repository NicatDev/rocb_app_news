from django.urls import path

from .views import VideoUploadCompleteView, VideoUploadDetailView, VideoUploadListView

urlpatterns = [
    path('', VideoUploadListView.as_view(), name='video-upload-start'),
    path('<uuid:pk>/', VideoUploadDetailView.as_view(), name='video-upload'),
    path('<uuid:pk>/complete/', VideoUploadCompleteView.as_view(), name='video-upload-complete'),
]
